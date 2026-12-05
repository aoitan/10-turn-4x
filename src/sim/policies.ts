// M7a-04: 探索方針（heuristic / noisy-heuristic / mcts-fullinfo）と 1 局の実行。
// 観測のみの方針は buildAiDecisionContext 由来の観測コンテキストだけを入力にする（EngineState を直接参照しない）。
// 探索乱数は src/core/rng.ts の Mulberry32 だけ。ゲーム内の決定論 PRNG（rngSeed）とは別ストリームにする。
import type { AiCommand, AiDecision, AiDecisionContext, AiProfile } from "../core/ai.ts"
import { rankAiCandidates } from "../core/ai.ts"
import { stepAiPlayer } from "../core/ai-runner.ts"
import { createInitialState } from "../core/engine.ts"
import type { EngineState } from "../core/engine.ts"
import { initRngState, nextRngUint32 } from "../core/rng.ts"
import type { BoardId } from "../core/types.ts"
import { applyAiCommand, createVariantConfig } from "./actions.ts"
import { getSimBoardPreset } from "./experimental-boards.ts"
import type { SimBoardId } from "./experimental-boards.ts"
import { decideMctsCommand } from "./mcts.ts"
import type { MctsOptions } from "./mcts.ts"
import type { InfoRegime, RuleSweepVariant, SimMatchResult, SimPolicyName } from "./types.ts"

/** 1 局の総コマンド数の上限。超えたら手番終了・遺跡報酬 0 番だけで決着まで進めて停止を保証する。 */
export const MAX_TOTAL_STEPS = 320
export const DEFAULT_NOISY_TOP_K = 5
export const DEFAULT_NOISY_TEMPERATURE = 0.25

export function resolvePolicyInfoRegime(policy: SimPolicyName, fogEnabled: boolean): InfoRegime {
  if (policy === "mcts-fullinfo") return "full_info_ignores_fog"
  return fogEnabled ? "observation_only_fog_on" : "observation_only_fog_off"
}

export interface NoisyOptions {
  readonly topK?: number
  readonly temperature?: number
}

/**
 * 観測コンテキストだけから、rankAiCandidates の上位 topK を Softmax 温度サンプリングで 1 手選ぶ。
 * スコア差は最大スコアの大きさで正規化するので、temperature は相対値（小さいほど先頭に偏る）。乱数は常に 1 回だけ進める。
 */
export function decideNoisyHeuristicCommand(
  context: AiDecisionContext,
  profile: AiProfile,
  rngState: number,
  options: NoisyOptions = {},
): { decision: AiDecision; nextRngState: number } {
  const topK = Math.max(1, Math.floor(options.topK ?? DEFAULT_NOISY_TOP_K))
  const temperature = Math.max(1e-6, options.temperature ?? DEFAULT_NOISY_TEMPERATURE)
  const top = rankAiCandidates(context, profile).slice(0, topK)
  const draw = nextRngUint32(rngState)
  if (top.length === 1) return { decision: top[0], nextRngState: draw.nextState }
  const max = top[0].score
  const scale = Math.max(1, Math.abs(max)) * temperature
  const weights = top.map((d) => Math.exp((d.score - max) / scale))
  const total = weights.reduce((sum, w) => sum + w, 0)
  let target = (draw.value / 4294967296) * total
  let index = top.length - 1
  for (let i = 0; i < weights.length; i++) {
    target -= weights[i]
    if (target < 0) {
      index = i
      break
    }
  }
  return { decision: top[index], nextRngState: draw.nextState }
}

export interface PlaySimMatchOptions {
  readonly boardId: SimBoardId
  readonly variant: RuleSweepVariant
  readonly seed: number
  readonly policyA: SimPolicyName
  readonly policyB: SimPolicyName
  readonly profileA?: AiProfile
  readonly profileB?: AiProfile
  readonly mctsOptions?: Partial<Omit<MctsOptions, "rngSeed">>
  readonly maxTotalSteps?: number
  /** 実験: 初期状態を書き換える（文明ボーナスなど勢力ごとの初期差の試算用）。replayMatchCommands にも同じ関数を渡すと完全に再現できる。 */
  readonly transformInitialState?: (state: EngineState) => EngineState
}

const AI_STREAM_MASK = 0x9e3779b9

/** 最後まで進める手: 遺跡報酬の選択なら候補 0 番、それ以外は手番終了。 */
function closingCommand(state: EngineState): AiCommand {
  return state.phase === "RuinsRewardChoice" ? { kind: "ChooseRuinsReward", choiceIndex: 0 } : { kind: "EndPlayerTurn" }
}

/**
 * 1 局を決着（または上限後の強制終了）まで実行する。情報前提 infoRegime は、全情報 MCTS が一方でもいれば full_info_ignores_fog、
 * そうでなければ霧設定に従う観測のみ。
 */
export function playSimMatch(options: PlaySimMatchOptions): SimMatchResult {
  const { boardId, variant, seed, policyA, policyB } = options
  const config = createVariantConfig(variant.configOverrides, variant.fogEnabled, seed)
  const maxTotal = options.maxTotalSteps ?? MAX_TOTAL_STEPS
  let state = createInitialState(boardId as BoardId, config, getSimBoardPreset(boardId))
  if (options.transformInitialState) state = options.transformInitialState(state)
  const commands: AiCommand[] = []
  let aiRng = initRngState((seed ^ AI_STREAM_MASK) >>> 0)
  let blocked: readonly number[] = []
  let blockedKey = ""
  let facilitiesBuilt = 0
  let recruitCount = 0
  let recruitMisfireCount = 0
  let researchCount = 0

  const record = (events: readonly { readonly kind: string }[], command: AiCommand): void => {
    commands.push(command)
    if (command.kind === "BuildFacility") facilitiesBuilt++
    else if (command.kind === "AdditionalResearch") researchCount++
    else if (command.kind === "Recruit") {
      recruitCount++
      if (events.some((e) => e.kind === "RecruitMisfired")) recruitMisfireCount++
    }
  }

  const noisyDecide = (context: AiDecisionContext, profile: AiProfile): AiDecision => {
    const out = decideNoisyHeuristicCommand(context, profile, aiRng)
    aiRng = out.nextRngState
    return out.decision
  }

  const closeStep = (): void => {
    const command = closingCommand(state)
    const result = applyAiCommand(state, command)
    if (!result.ok) throw new Error(`強制終了の手が拒否された: ${result.reason}`)
    record(result.events, command)
    state = result.state
  }

  // 通常の探索ループ。早期脱出しても未決着なら下の強制終了ループへ引き継ぐ。
  while (state.status === "Playing" && commands.length < maxTotal) {
    const player = state.activePlayer
    const policy = player === "A" ? policyA : policyB
    const profile: AiProfile = (player === "A" ? options.profileA : options.profileB) ?? "balanced"
    if (policy === "mcts-fullinfo") {
      const draw = nextRngUint32(aiRng)
      aiRng = draw.nextState
      const { command } = decideMctsCommand(state, { ...options.mctsOptions, rngSeed: draw.value })
      const result = applyAiCommand(state, command)
      if (!result.ok) throw new Error(`MCTS の手が拒否された: ${result.reason}`)
      record(result.events, command)
      state = result.state
      continue
    }
    const key = `${state.turn}${player}`
    if (key !== blockedKey) {
      blocked = []
      blockedKey = key
    }
    const out = stepAiPlayer(state, {
      profile,
      blockedUnexploredTiles: blocked,
      decide: policy === "noisy-heuristic" ? noisyDecide : undefined,
    })
    if (!out.advanced || out.decision === null) break
    blocked = out.blockedUnexploredTiles
    record(out.events, out.decision.command)
    state = out.state
  }

  // 強制終了ループ: 残り手番数と保留遺跡キューから有限かつ十分な予算を算出し、必ず決着まで進める。
  if (state.status === "Playing") {
    const remainingTurns = Math.max(1, state.config.maxTurns - state.turn + 1)
    const closingBudget = remainingTurns * 2 + state.pendingRuinsChoices.length + 16
    const hardLimit = commands.length + Math.max(64, closingBudget)
    while (state.status === "Playing" && commands.length < hardLimit) closeStep()
  }
  if (state.status !== "Finished") throw new Error("強制終了後も未決着の局が残った（引き分け集計に混ぜない）")

  const vpA = state.vpBreakdown?.A.total ?? 0
  const vpB = state.vpBreakdown?.B.total ?? 0
  return {
    seed,
    boardId,
    variantId: variant.id,
    configOverrides: variant.configOverrides,
    fogEnabled: variant.fogEnabled,
    infoRegime: policyA === "mcts-fullinfo" || policyB === "mcts-fullinfo" ? "full_info_ignores_fog" : resolvePolicyInfoRegime(policyA, variant.fogEnabled),
    policyA,
    policyB,
    winner: state.winner,
    victoryReason: state.victoryReason,
    turns: state.turn,
    totalCommands: commands.length,
    vpA,
    vpB,
    techsUnlocked: { A: [...state.techs.A], B: [...state.techs.B] },
    facilitiesBuilt,
    recruitCount,
    recruitMisfireCount,
    researchCount,
    ruinsExplored: state.exploredRuinsCount.A + state.exploredRuinsCount.B,
    commands,
  }
}
