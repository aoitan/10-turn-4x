// M7a-04・M13-T02: 探索方針（heuristic / noisy-heuristic / mcts-fullinfo / ismcts）と 1 局の実行。
// 観測のみの方針は buildAiDecisionContext 由来の観測コンテキストだけを入力にする（EngineState を直接参照しない）。
// 探索乱数は src/core/rng.ts の Mulberry32 だけ。ゲーム内の決定論 PRNG（rngSeed）とは別ストリームにする。
// ismcts を含む対局か searchSeed 指定時は A/B 独立ストリーム。既存の対局（mcts-fullinfo / noisy-heuristic のみ・searchSeed なし）は
// HEAD と同じ単一ストリーム（seed ^ 0x9e3779b9）を維持し、既存の棋譜・掃引結果を変えない。
import type { AiCommand, AiDecision, AiDecisionContext, AiProfile } from "../core/ai.ts"
import { rankAiCandidates } from "../core/ai.ts"
import { aiTieBreakSaltOf, stepAiPlayer } from "../core/ai-runner.ts"
import { createInitialState, createInitialStateFromIsland } from "../core/engine.ts"
import type { EngineState } from "../core/engine.ts"
import { computeDefinitionRevision } from "../core/extension-types.ts"
import type { ReplayRecord } from "../core/extension-types.ts"
import { initRngState, nextRngUint32 } from "../core/rng.ts"
import type { BoardId, PlayerId, UnitId } from "../core/types.ts"
import { applyAiCommand, createVariantConfig } from "./actions.ts"
import { getSimBoardPreset } from "./experimental-boards.ts"
import type { SimBoardId } from "./experimental-boards.ts"
import { sanitizeAiDecisionContext } from "./determinize.ts"
import type { ObservationHistory } from "./determinize.ts"
import { decideImperfectMctsCommand } from "./ismcts.ts"
import type { IsmctsOptions } from "./ismcts.ts"
import { decideMctsCommand } from "./mcts.ts"
import type { MctsOptions } from "./mcts.ts"
import type { InfoRegime, RuleSweepVariant, SimIslandSpec, SimMatchDecisionStats, SimMatchResult, SimPolicyName } from "./types.ts"

/** 1 局の総コマンド数の上限。超えたら手番終了・遺跡報酬 0 番だけで決着まで進めて停止を保証する。 */
export const MAX_TOTAL_STEPS = 320
/** ismcts 対局で searchSeed 省略時に使う固定の探索マスター（対局 seed とは無関係）。 */
export const DEFAULT_ISMCTS_SEARCH_SEED = 0x517cc1b7
export const DEFAULT_NOISY_TOP_K = 5
export const DEFAULT_NOISY_TEMPERATURE = 0.25

export function resolvePolicyInfoRegime(policy: SimPolicyName, fogEnabled: boolean): InfoRegime {
  if (policy === "mcts-fullinfo") return "full_info_ignores_fog"
  if (policy === "ismcts") return fogEnabled ? "imperfect_info_fog_on" : "observation_only_fog_off"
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
  /** 盤面（island 指定時は省略可。省略時は島のシナリオの盤面ラベル）。 */
  readonly boardId?: SimBoardId
  /**
   * M14: 島マニフェストで始める（createInitialStateFromIsland、実局 rngSeed = seed）。指定時は variant.configOverrides・fogEnabled を
   * 使わず島の Ruleset の設定に従う（variant は結果の識別用）。未指定なら従来どおり boardId ＋ variant。
   */
  readonly island?: SimIslandSpec
  readonly variant: RuleSweepVariant
  /** 実局の rngSeed（ゲーム内の乱数）。探索乱数の元にはしない（ismcts は searchSeed か固定マスター）。 */
  readonly seed: number
  /**
   * 探索乱数の独立した元シード。指定すると seed を一切混ぜず、これだけから A/B の探索ストリームを初期化する
   * （実局 seed と探索の乱数を分離する比較実験用）。未指定なら ismcts 対局は固定の DEFAULT_ISMCTS_SEARCH_SEED、ismcts 無しなら seed から導出（HEAD 互換の単一ストリーム）。
   */
  readonly searchSeed?: number
  /**
   * M14-A2: true なら独立ストリーム時（ismcts 対局または searchSeed 指定時）に A/B の探索ストリームのマスクを入れ替える
   * （A 席が B 用マスク、B 席が A 用マスク）。同一 seed で席を交換した対局が、同じ席の対局と同一の乱数割当にならないようにする。
   * 省略時・false 時は従来と同一。単一ストリーム（independentStreams でない）時は効果を持たない。
   */
  readonly swapSearchStreams?: boolean
  readonly policyA: SimPolicyName
  readonly policyB: SimPolicyName
  readonly profileA?: AiProfile
  readonly profileB?: AiProfile
  readonly mctsOptions?: Partial<Omit<MctsOptions, "rngSeed">>
  /** ismcts 側の探索設定（profile・rngSeed・history・nowMs は playSimMatch が決める）。 */
  readonly ismctsOptions?: Partial<Omit<IsmctsOptions, "rngSeed" | "profile" | "history" | "nowMs">>
  /** 時刻（ms）の注入。時間予算つき探索と所要時間の計測にだけ使う。未指定なら時間は測らない。 */
  readonly nowMs?: () => number
  /** true なら decisionStats・seatInfoRegimes・forcedClosingSteps を結果に含める。 */
  readonly collectStats?: boolean
  readonly maxTotalSteps?: number
  /**
   * true なら heuristic 席に、対局 seed から作った勢力ごとの同点崩しの塩（aiTieBreakSaltOf）を渡す。同点の手のマスをタイル番号の昇順でなく
   * 塩で並べ、徴兵の出現マスを明示する。点対称の島で「盤のどちら側から始めたか」による偏りを除く（席の偏りを測るときは true にする）。
   * 省略時・false は従来と同一（既存の棋譜・掃引結果を変えない）。noisy-heuristic・ismcts・mcts-fullinfo の席には効かない。
   */
  readonly heuristicTieBreakSalt?: boolean
  /**
   * #9: 勢力ごとに、heuristic・noisy-heuristic の席をお題を狙う AI にする（AiDecisionContext.pursueObjective）。
   * 省略した勢力・false は従来どおりお題を選ぶだけ。ismcts・mcts-fullinfo の席には効かない。
   */
  readonly heuristicPursueObjective?: Partial<Record<PlayerId, boolean>>
  /** 実験: 初期状態を書き換える（文明ボーナスなど勢力ごとの初期差の試算用）。replayMatchCommands にも同じ関数を渡すと完全に再現できる。 */
  readonly transformInitialState?: (state: EngineState) => EngineState
}

/** 対局の初期状態（島指定なら createInitialStateFromIsland、そうでなければ従来の盤面＋条件）。 */
function createSimInitialState(boardId: SimBoardId | undefined, variant: RuleSweepVariant, seed: number, island: SimIslandSpec | undefined): EngineState {
  if (island !== undefined) {
    return createInitialStateFromIsland(island.manifest, {
      civA: island.civA,
      civB: island.civB,
      ...(island.abilitiesA !== undefined && island.abilitiesA.length > 0 ? { abilitiesA: island.abilitiesA } : {}),
      ...(island.abilitiesB !== undefined && island.abilitiesB.length > 0 ? { abilitiesB: island.abilitiesB } : {}),
      rngSeed: seed,
    })
  }
  if (boardId === undefined) throw new RangeError("boardId か island のどちらかが必要")
  const config = createVariantConfig(variant.configOverrides, variant.fogEnabled, seed)
  return createInitialState(boardId as BoardId, config, getSimBoardPreset(boardId))
}

/**
 * 島マニフェストで始めた対局の結果を ReplayRecord（B-03）にする。replayRecord(record, getCoreIslandManifest) で同じ終局状態を再生できる。
 * 島指定でない結果は RangeError。
 */
export function toSimReplayRecord(result: SimMatchResult, island: SimIslandSpec): ReplayRecord {
  if (result.islandId === undefined || result.islandId !== island.manifest.islandId) {
    throw new RangeError(`島の対局結果ではない、または islandId が一致しない: ${String(result.islandId)}`)
  }
  return {
    schemaVersion: 1,
    islandId: island.manifest.islandId,
    rulesetId: island.manifest.ruleset.id,
    rulesetRevision: computeDefinitionRevision(island.manifest.ruleset),
    scenarioId: island.manifest.scenario.id,
    scenarioRevision: computeDefinitionRevision(island.manifest.scenario),
    civA: island.civA,
    civB: island.civB,
    ...(island.abilitiesA !== undefined && island.abilitiesA.length > 0 ? { abilitiesA: [...island.abilitiesA] } : {}),
    ...(island.abilitiesB !== undefined && island.abilitiesB.length > 0 ? { abilitiesB: [...island.abilitiesB] } : {}),
    rngSeed: result.seed,
    ...(island.generatedBoard !== undefined ? { generatedBoard: island.generatedBoard } : {}),
    commands: [...result.commands],
  }
}

/** A/B の探索乱数ストリーム。互いに独立で、一方の再試行・非公開行動が他方の系列に影響しない。 */
const AI_STREAM_MASK_A = 0x9e3779b9
const AI_STREAM_MASK_B = 0x85ebca6b

interface SeatStats {
  decisions: number
  nodes: number
  simulations: number
  virtualApplies: number
  realApplies: number
  inconsistent: number
  terrainRetries: number
  unexpectedRejections: number
  elapsedMs: number
}

const newSeatStats = (): SeatStats => ({
  decisions: 0,
  nodes: 0,
  simulations: 0,
  virtualApplies: 0,
  realApplies: 0,
  inconsistent: 0,
  terrainRetries: 0, unexpectedRejections: 0,
  elapsedMs: 0,
})

/** 最後まで進める手: 選択フェーズなら候補 0 番、それ以外は手番終了。 */
function closingCommand(state: EngineState): AiCommand {
  if (state.phase === "RuinsRewardChoice") return { kind: "ChooseRuinsReward", choiceIndex: 0 }
  if (state.phase === "ObjectiveChoice") return { kind: "ChooseObjective", choiceIndex: 0 }
  return { kind: "EndPlayerTurn" }
}

/**
 * 1 局を決着（または上限後の強制終了）まで実行する。情報前提 infoRegime は、全情報 MCTS が一方でもいれば full_info_ignores_fog、
 * そうでなければ霧設定に従う観測のみ。
 */
export function playSimMatch(options: PlaySimMatchOptions): SimMatchResult {
  const { variant, seed, policyA, policyB, island } = options
  const maxTotal = options.maxTotalSteps ?? MAX_TOTAL_STEPS
  let state = createSimInitialState(options.boardId, variant, seed, island)
  const boardId: SimBoardId = options.boardId ?? (state.boardId as SimBoardId)
  const fogEnabled = island !== undefined ? state.config.fogEnabled : variant.fogEnabled
  if (options.transformInitialState) state = options.transformInitialState(state)
  const commands: AiCommand[] = []
  // 独立ストリーム: ismcts を含む対局、または searchSeed 指定時。それ以外は HEAD と同じ単一ストリーム（A 側を両席で共有）。
  const usesIsmcts = policyA === "ismcts" || policyB === "ismcts"
  const independentStreams = usesIsmcts || options.searchSeed !== undefined
  // ismcts を含む対局は searchSeed 省略時も対局 seed を混ぜず、固定の探索マスターを使う。
  const streamSeed = options.searchSeed ?? (usesIsmcts ? DEFAULT_ISMCTS_SEARCH_SEED : seed)
  const swapStreams = independentStreams && options.swapSearchStreams === true
  const aiRng: Record<PlayerId, number> = {
    A: initRngState((streamSeed ^ (swapStreams ? AI_STREAM_MASK_B : AI_STREAM_MASK_A)) >>> 0),
    B: independentStreams ? initRngState((streamSeed ^ (swapStreams ? AI_STREAM_MASK_A : AI_STREAM_MASK_B)) >>> 0) : 0,
  }
  const streamOf = (player: PlayerId): PlayerId => (independentStreams ? player : "A")
  const drawSeed = (player: PlayerId): number => {
    const key = streamOf(player)
    const draw = nextRngUint32(aiRng[key])
    aiRng[key] = draw.nextState
    return draw.value
  }
  // heuristic 席の同点崩しの塩（AI 自身の乱数。ゲーム内の乱数列・探索ストリームは消費しない）。heuristicTieBreakSalt のときだけ、
  // 対局 seed から勢力ごとに作って局単位で固定する。省略時は従来の棋譜（WP-3・M10 互換島の一致・HEAD 互換）と完全一致させるため渡さない。
  const tieBreakSaltOf = (player: PlayerId, policy: SimPolicyName): number | undefined =>
    options.heuristicTieBreakSalt === true && policy === "heuristic" ? aiTieBreakSaltOf(seed, player) : undefined
  const stats: Record<PlayerId, SeatStats> = { A: newSeatStats(), B: newSeatStats() }
  const nowMs = options.nowMs
  let forcedClosingSteps = 0
  // ismcts の観測履歴（勢力ごとの手番内の最初の StepMove 部隊）。手番が替わったら消す。
  const scoutFirstStep: Record<PlayerId, UnitId | null> = { A: null, B: null }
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

  const noisyDecide = (player: PlayerId) => (context: AiDecisionContext, profile: AiProfile): AiDecision => {
    const key = streamOf(player)
    const out = decideNoisyHeuristicCommand(context, profile, aiRng[key])
    aiRng[key] = out.nextRngState
    return out.decision
  }

  const closeStep = (): void => {
    const command = closingCommand(state)
    const result = applyAiCommand(state, command)
    if (!result.ok) throw new Error(`強制終了の手が拒否された: ${result.reason}`)
    record(result.events, command)
    state = result.state
    forcedClosingSteps++
  }

  // 通常の探索ループ。早期脱出しても未決着なら下の強制終了ループへ引き継ぐ。
  while (state.status === "Playing" && commands.length < maxTotal) {
    const player = state.activePlayer
    const policy = player === "A" ? policyA : policyB
    const profile: AiProfile = (player === "A" ? options.profileA : options.profileB) ?? "balanced"
    const seat = stats[player]
    if (policy === "mcts-fullinfo") {
      const explicitProfile = player === "A" ? options.profileA : options.profileB
      const mctsOptions = { ...options.mctsOptions, rngSeed: drawSeed(player), profile: explicitProfile }
      // 計測範囲は ismcts と同じ「1 意思決定の開始〜実局への適用・記録まで」。
      const startMs = nowMs?.() ?? 0
      const res = decideMctsCommand(
        state,
        mctsOptions.timeBudgetMs !== undefined && nowMs !== undefined ? { ...mctsOptions, nowMs } : mctsOptions,
      )
      const result = applyAiCommand(state, res.command)
      if (!result.ok) throw new Error(`MCTS の手が拒否された: ${result.reason}`)
      record(result.events, res.command)
      state = result.state
      seat.decisions++
      seat.nodes += res.exploredNodes
      seat.simulations += res.simulations
      seat.virtualApplies += res.engineApplyCalls
      seat.realApplies++
      if (nowMs !== undefined) seat.elapsedMs += nowMs() - startMs
      continue
    }
    const key = `${state.turn}${player}`
    if (key !== blockedKey) {
      blocked = []
      blockedKey = key
      scoutFirstStep[player] = null
    }
    // 遺跡報酬の選択中は自軍の保留キューを履歴として渡す（自軍の情報。消費済みの先頭は state 側で既に除かれている）。
    const pendingRuinsQueue = state.phase === "RuinsRewardChoice" ? state.pendingRuinsChoices : []
    const startMs = nowMs?.() ?? 0
    let decideNodes = 0
    let decideSims = 0
    let decideVirtual = 0
    let decideInconsistent = 0
    let ismctsCalls = 0
    const ismctsDecide = (context: AiDecisionContext, p: AiProfile): AiDecision => {
      const sanitized = sanitizeAiDecisionContext(context)
      const history: ObservationHistory = {
        scoutFirstStepUnitId: scoutFirstStep[player],
        pendingRuinsQueue,
      }
      const base = options.ismctsOptions ?? {}
      let budget = base.timeBudgetMs
      let minIterations = base.minIterations
      if (budget !== undefined && nowMs !== undefined) {
        budget = Math.max(0, budget - (nowMs() - startMs))
        // 未探索マス拒否などの再試行で残予算を使い切っていたら、最低反復も 0 にして観測ベースの代替手を即返す。
        if (ismctsCalls > 0 && budget <= 0) minIterations = 0
      }
      ismctsCalls++
      const res = decideImperfectMctsCommand(sanitized, {
        ...base,
        ...(budget !== undefined ? { timeBudgetMs: budget } : {}),
        ...(minIterations !== undefined ? { minIterations } : {}),
        profile: p,
        rngSeed: drawSeed(player),
        nowMs,
        history,
      })
      decideNodes += res.exploredNodes
      decideSims += res.simulations
      decideVirtual += res.engineApplyCalls
      decideInconsistent += res.inconsistentDeterminizations
      return { command: res.command, score: res.score, reason: res.reason, profile: res.profile }
    }
    const salt = tieBreakSaltOf(player, policy)
    const out = stepAiPlayer(state, {
      profile,
      blockedUnexploredTiles: blocked,
      decide: policy === "ismcts" ? ismctsDecide : policy === "noisy-heuristic" ? noisyDecide(player) : undefined,
      ...(salt !== undefined ? { tieBreakSalt: salt } : {}),
      ...(policy !== "ismcts" && options.heuristicPursueObjective?.[player] === true ? { pursueObjective: true } : {}),
    })
    seat.decisions++
    seat.nodes += decideNodes
    seat.simulations += decideSims
    seat.virtualApplies += decideVirtual
    seat.inconsistent += decideInconsistent
    seat.realApplies += out.rejections.length + (out.advanced ? 1 : 0)
    for (const r of out.rejections) {
      if (r.reason === "ImpassableTerrain") seat.terrainRetries++
      else seat.unexpectedRejections++
    }
    if (!out.advanced || out.decision === null) {
      if (nowMs !== undefined) seat.elapsedMs += nowMs() - startMs
      break
    }
    blocked = out.blockedUnexploredTiles
    const command = out.decision.command
    if (command.kind === "StepMove" && scoutFirstStep[player] === null) scoutFirstStep[player] = command.unitId
    record(out.events, command)
    state = out.state
    // mcts-fullinfo と同じ境界（決定〜実適用〜記録）で計測を終える。
    if (nowMs !== undefined) seat.elapsedMs += nowMs() - startMs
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
    ...(island !== undefined
      ? {
          islandId: island.manifest.islandId,
          civA: island.civA,
          civB: island.civB,
          ...(island.abilitiesA !== undefined && island.abilitiesA.length > 0 ? { abilitiesA: [...island.abilitiesA] } : {}),
          ...(island.abilitiesB !== undefined && island.abilitiesB.length > 0 ? { abilitiesB: [...island.abilitiesB] } : {}),
        }
      : {}),
    variantId: variant.id,
    configOverrides: variant.configOverrides,
    fogEnabled,
    infoRegime:
      policyA === "mcts-fullinfo" || policyB === "mcts-fullinfo"
        ? "full_info_ignores_fog"
        : policyB === "ismcts" && policyA !== "ismcts"
          ? resolvePolicyInfoRegime(policyB, fogEnabled)
          : resolvePolicyInfoRegime(policyA, fogEnabled),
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
    ...(options.profileA !== undefined ? { profileA: options.profileA } : {}),
    ...(options.profileB !== undefined ? { profileB: options.profileB } : {}),
    ...(options.searchSeed !== undefined ? { searchSeed: options.searchSeed } : {}),
    ...(options.collectStats === true
      ? {
          seatInfoRegimes: { A: resolvePolicyInfoRegime(policyA, fogEnabled), B: resolvePolicyInfoRegime(policyB, fogEnabled) },
          forcedClosingSteps,
          decisionStats: toDecisionStats(stats),
        }
      : {}),
    ...(state.config.objectivesEnabled && state.objectives !== undefined
      ? {
          objectivesSummary: {
            A: {
              chosenId: state.objectives.A.chosen?.id ?? null,
              completed: state.objectives.A.completed,
              vp: state.vpBreakdown?.A.objectives ?? 0,
            },
            B: {
              chosenId: state.objectives.B.chosen?.id ?? null,
              completed: state.objectives.B.completed,
              vp: state.vpBreakdown?.B.objectives ?? 0,
            },
          },
        }
      : {}),
  }
}

function toDecisionStats(stats: Readonly<Record<PlayerId, SeatStats>>): SimMatchDecisionStats {
  const { A, B } = stats
  return {
    decisionsA: A.decisions,
    decisionsB: B.decisions,
    totalNodesA: A.nodes,
    totalNodesB: B.nodes,
    totalSimulationsA: A.simulations,
    totalSimulationsB: B.simulations,
    totalEngineApplyCallsA: A.virtualApplies + A.realApplies,
    totalEngineApplyCallsB: B.virtualApplies + B.realApplies,
    totalVirtualApplyCallsA: A.virtualApplies,
    totalVirtualApplyCallsB: B.virtualApplies,
    totalRealApplyCallsA: A.realApplies,
    totalRealApplyCallsB: B.realApplies,
    inconsistentDeterminizationsA: A.inconsistent,
    inconsistentDeterminizationsB: B.inconsistent,
    unexploredTerrainRetriesA: A.terrainRetries,
    unexploredTerrainRetriesB: B.terrainRetries,
    unexpectedRejectionsA: A.unexpectedRejections,
    unexpectedRejectionsB: B.unexpectedRejections,
    totalElapsedMsA: A.elapsedMs,
    totalElapsedMsB: B.elapsedMs,
  }
}
