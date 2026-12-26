// M5b: AI の観測コンテキスト構築と手番実行ランナー（docs/decisions/decision-log.md §11 M5b-01・M5b-03）。
// 状態本体から AI へ渡すのは、観測射影・自軍の生存部隊の詳細・地形を持たない位相グラフ・公開設定・通行不能の記憶だけ。
// 選んだ手は公開ファサード（applyCommand / endPlayerTurn）で適用し、拒否されても必ず手番を進めて停止を保証する。
// 遺跡報酬の選択フェーズ（RuinsRewardChoice、M5c-04）は同じ手番の続きとして扱い、拒否時は候補 0 番の選択で必ず抜ける。
// DOM・IO・時刻・乱数に依存しない。入力の状態は書き換えない。
import { createAiBoardTopology, decideAiCommand, toPublicRuleConfig } from "./ai.ts"
import type { CivAbilityId } from "./civ-abilities.ts"
import type { AiBoardTopology, AiCommand, AiDecision, AiDecisionContext, AiOwnUnitDetail, AiProfile } from "./ai.ts"
import { applyCommand, createInitialState, createInitialStateFromIsland, endPlayerTurn } from "./engine.ts"
import type { CommandResult, EngineState } from "./engine.ts"
import type { GameEvent } from "./events.ts"
import { projectPublicRuleset } from "./extension-types.ts"
import type { CoreIslandManifest, PublicRuleConfig, PublicRulesetView, RulesetDefinition } from "./extension-types.ts"
import type { BoardPreset } from "./map-graph.ts"
import { projectObservation } from "./observation.ts"
import { createRuleConfig } from "./ruleset.ts"
import type { RuleConfig } from "./ruleset.ts"
import type { BoardId, CommandRejectionReason, PlayerId, TileId, UnitId } from "./types.ts"
import { sortedUnitIds } from "./types.ts"

/** 1 手番に AI が打つ手の上限（到達したら手番を強制的に締める）。 */
export const MAX_AI_STEPS_PER_TURN = 64

export type AiDecideFn = (context: AiDecisionContext, profile: AiProfile) => AiDecision

export interface AiStepOptions {
  readonly profile?: AiProfile
  readonly blockedUnexploredTiles?: readonly TileId[]
  /** 判断関数の差し替え（テスト用。既定は decideAiCommand）。 */
  readonly decide?: AiDecideFn
  /** 手番の勢力の同点崩しの塩（AiDecisionContext.tieBreakSalt。aiTieBreakSaltOf で作る）。省略時は従来のタイル番号順。 */
  readonly tieBreakSalt?: number
  /** true ならお題を狙う評価を使う（AiDecisionContext.pursueObjective）。省略時は従来どおり使わない。 */
  readonly pursueObjective?: boolean
}

/** 拒否された AI の手と理由。 */
export interface AiRejection {
  readonly command: AiCommand
  readonly reason: CommandRejectionReason
}

export interface AiStepOutcome {
  /** 状態を 1 操作進めたか（決着後は false）。 */
  readonly advanced: boolean
  readonly state: EngineState
  readonly events: readonly GameEvent[]
  /** 実際に適用した手（フォールバックの手番終了を含む）。進めなかったら null。 */
  readonly decision: AiDecision | null
  /** この手番に記憶した通行不能な未探索マス（次の stepAiPlayer に渡す）。 */
  readonly blockedUnexploredTiles: readonly TileId[]
  /** この 1 手を決めるまでに拒否された手。 */
  readonly rejections: readonly AiRejection[]
  /** 予期しない拒否のため手番終了（選択フェーズでは候補 0 番の選択）へフォールバックしたか。 */
  readonly fallback: boolean
}

export interface AiTurnOptions {
  readonly profile?: AiProfile
  readonly maxSteps?: number
  readonly decide?: AiDecideFn
  /** 手番の勢力の同点崩しの塩（AiStepOptions.tieBreakSalt）。 */
  readonly tieBreakSalt?: number
  /** お題を狙う評価を使うか（AiStepOptions.pursueObjective）。 */
  readonly pursueObjective?: boolean
}

export interface AiTurnOutcome {
  readonly state: EngineState
  readonly events: readonly GameEvent[]
  readonly steps: readonly AiStepOutcome[]
  /** 上限に達して手番を強制的に締めたか。 */
  readonly forcedEnd: boolean
}

/** M14: 島マニフェストから対局を始める指定（boardId・config より優先）。 */
export interface AiMatchIslandOptions {
  readonly manifest: CoreIslandManifest
  readonly civA: string
  readonly civB: string
  /** M16（Issue #5）: 勢力 A/B の装備文明能力 ID。 */
  readonly abilitiesA?: readonly CivAbilityId[]
  readonly abilitiesB?: readonly CivAbilityId[]
  /** 実局の rngSeed（省略時は manifest の baseConfig.rngSeed）。 */
  readonly rngSeed?: number
}

export interface AiMatchOptions {
  readonly boardId?: BoardId
  readonly config?: Partial<RuleConfig>
  readonly profiles?: Partial<Record<PlayerId, AiProfile>>
  readonly maxTotalSteps?: number
  /** M14: 指定すると createInitialStateFromIsland で初期化する（boardId・config は無視）。 */
  readonly island?: AiMatchIslandOptions
  /** 勢力ごとの判断関数の差し替え（既定は decideAiCommand）。 */
  readonly decide?: Partial<Record<PlayerId, AiDecideFn>>
  /** 勢力ごとの同点崩しの塩（AiStepOptions.tieBreakSalt）。省略した勢力は従来のタイル番号順。 */
  readonly tieBreakSalts?: Partial<Record<PlayerId, number>>
  /** 勢力ごとにお題を狙う評価を使うか（AiStepOptions.pursueObjective）。省略した勢力は使わない。 */
  readonly pursueObjective?: Partial<Record<PlayerId, boolean>>
}

export interface AiMatchResult {
  readonly state: EngineState
  /** 決着したか（maxTotalSteps で打ち切ったら false）。 */
  readonly finished: boolean
  readonly totalSteps: number
  readonly events: readonly GameEvent[]
  readonly decisions: readonly AiDecision[]
  readonly rejections: readonly AiRejection[]
  /** 予期しない拒否による手番終了フォールバックの回数。 */
  readonly fallbacks: number
}

// ---- コンテキスト ----

/**
 * 対局の元シードから勢力ごとの同点崩しの塩を作る（AI を動かす側の補助。AI 自身は rngSeed を読まない）。
 * 同じ対局・同じ勢力には常に同じ塩を返すので、局単位の決定性は保たれる。ゲーム内の乱数列（rngState）は消費しない。
 */
export function aiTieBreakSaltOf(matchSeed: number, player: PlayerId): number {
  let h = (matchSeed ^ (player === "A" ? 0x51ed270b : 0x2f9be6cd)) >>> 0
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0
  return (h ^ (h >>> 16)) >>> 0
}

const topologyCache = new WeakMap<BoardPreset, AiBoardTopology>()
const publicConfigCache = new WeakMap<RuleConfig, PublicRuleConfig>()
const publicRulesetCache = new WeakMap<RulesetDefinition, PublicRulesetView>()

/** 公開設定（resourceVariants・rngSeed を除く）。同じ設定オブジェクトには同じ射影を返す（効果表のキャッシュを効かせる）。 */
function publicConfigOf(config: RuleConfig): PublicRuleConfig {
  const cached = publicConfigCache.get(config)
  if (cached !== undefined) return cached
  const projected = Object.freeze(toPublicRuleConfig(config))
  publicConfigCache.set(config, projected)
  return projected
}

/** 公開 Ruleset 射影（projectPublicRuleset）。同じ定義には同じ射影を返す。 */
export function publicRulesetOf(ruleset: RulesetDefinition): PublicRulesetView {
  const cached = publicRulesetCache.get(ruleset)
  if (cached !== undefined) return cached
  const projected = Object.freeze(projectPublicRuleset(ruleset))
  publicRulesetCache.set(ruleset, projected)
  return projected
}

/** 盤面の静的位相グラフ（隣接と首都だけ。地形・特徴はコピーしない）。 */
export function buildTopology(board: BoardPreset): AiBoardTopology {
  const cached = topologyCache.get(board)
  if (cached !== undefined) return cached
  const { graph } = board
  const topology = createAiBoardTopology(board.boardId, graph.tileIds, (t) => graph.neighbors(t), board.capitals)
  topologyCache.set(board, topology)
  return topology
}

/**
 * 勢力 player の AI 入力。観測射影と、生存する自軍部隊の手番中の詳細だけを渡す。
 * M14-WP3: 設定は公開設定（未探索の resourceVariants・rngSeed を含めない）、効果定義は公開 Ruleset 射影（島の状態のみ）、
 * 文明 ID はセットアップ時に公開される値だけを渡す。紋章は観測（ownEmblems / opponentEmblems）経由でのみ見える。
 */
export function buildAiDecisionContext(
  state: EngineState,
  player: PlayerId = state.activePlayer,
  blockedUnexploredTiles: readonly TileId[] = [],
  tieBreakSalt?: number,
): AiDecisionContext {
  const ownUnits: Record<UnitId, AiOwnUnitDetail> = {}
  for (const id of sortedUnitIds(state.units)) {
    const u = state.units[id]
    if (u.owner !== player || u.hp <= 0) continue
    ownUnits[id] = {
      id,
      pos: u.pos,
      hp: u.hp,
      mp: u.mp,
      actedThisTurn: u.actedThisTurn,
      hasMovedThisTurn: u.hasMovedThisTurn,
      visitedThisTurn: [...u.visitedThisTurn],
      stationedAtTurnStart: u.stationedAtTurnStart,
      newlyRecruited: u.newlyRecruited,
      ...((u.warPrepBonus ?? 0) > 0 ? { warPrepBonus: u.warPrepBonus } : {}),
    }
  }
  return {
    player,
    observation: projectObservation(state, player),
    ownUnits,
    topology: buildTopology(state.board),
    config: publicConfigOf(state.config),
    ...(state.rulesetDef !== undefined ? { ruleset: publicRulesetOf(state.rulesetDef) } : {}),
    ...(state.civilizationIds !== undefined ? { civilizationIds: { A: state.civilizationIds.A, B: state.civilizationIds.B } } : {}),
    ...(state.playerAbilities !== undefined ? { playerAbilities: { A: state.playerAbilities.A, B: state.playerAbilities.B } } : {}),
    blockedUnexploredTiles: [...blockedUnexploredTiles],
    ...(tieBreakSalt !== undefined ? { tieBreakSalt } : {}),
  }
}

// ---- 1 手 ----

const NO_EVENTS: readonly GameEvent[] = Object.freeze([])

/** AI が手を打てる状態か（進行中の手番か、遺跡報酬・お題の選択フェーズ）。 */
function isPlaying(state: EngineState): boolean {
  return (
    state.status === "Playing" &&
    (state.phase === "PlayerTurn" || state.phase === "RuinsRewardChoice" || state.phase === "ObjectiveChoice")
  )
}

/** 手番を確実に進める既定の手: 選択フェーズなら候補 0 番の選択、手番中なら手番終了。 */
function closingCommand(state: EngineState): AiCommand {
  if (state.phase === "RuinsRewardChoice") return { kind: "ChooseRuinsReward", choiceIndex: 0 }
  if (state.phase === "ObjectiveChoice") return { kind: "ChooseObjective", choiceIndex: 0 }
  return { kind: "EndPlayerTurn" }
}

function applyAiCommand(state: EngineState, command: AiCommand): CommandResult {
  return command.kind === "EndPlayerTurn" ? endPlayerTurn(state) : applyCommand(state, command)
}

/**
 * 手番の勢力として AI の 1 手を打つ。未探索マスへの移動・攻撃が通行不能で拒否されたら、そのマスを記憶して選び直す
 * （マス数＋1 回まで）。既知（Visible・Explored）のマスでの通行不能を含め、それ以外の拒否は手番終了へフォールバックする。航海の解禁に成功したら記憶を消す。
 */
export function stepAiPlayer(state: EngineState, options: AiStepOptions = {}): AiStepOutcome {
  const blocked = [...(options.blockedUnexploredTiles ?? [])]
  if (!isPlaying(state)) {
    return { advanced: false, state, events: NO_EVENTS, decision: null, blockedUnexploredTiles: blocked, rejections: [], fallback: false }
  }
  const profile = options.profile ?? "balanced"
  const decide = options.decide ?? decideAiCommand
  const rejections: AiRejection[] = []
  const attempts = state.board.graph.tileIds.length + 1
  for (let i = 0; i < attempts; i++) {
    const built = buildAiDecisionContext(state, state.activePlayer, blocked, options.tieBreakSalt)
    const context: AiDecisionContext = options.pursueObjective === true ? { ...built, pursueObjective: true } : built
    const decision = decide(context, profile)
    const { command } = decision
    const result = applyAiCommand(state, command)
    if (result.ok) {
      const cleared = command.kind === "UnlockTech" && command.tech === "Navigation" ? [] : blocked
      return {
        advanced: true,
        state: result.state,
        events: result.events,
        decision,
        blockedUnexploredTiles: cleared,
        rejections,
        fallback: false,
      }
    }
    rejections.push({ command, reason: result.reason })
    if (command.kind !== "StepMove" && command.kind !== "MeleeAttack") break
    const retryTarget = command.kind === "StepMove" ? command.toTile : command.targetTile
    // 記憶して選び直すのは、試行直前の観測で未探索だったマスの地形拒否だけ。既知のマスでの拒否は不正な手として手番を終える（M5b-T02-fix1 S02）。
    const retryable =
      result.reason === "ImpassableTerrain" &&
      context.observation.tiles[retryTarget]?.visibility === "Unexplored" &&
      !blocked.includes(retryTarget)
    if (!retryable) break
    blocked.push(retryTarget)
  }
  return fallbackEnd(state, blocked, rejections, profile)
}

function fallbackEnd(state: EngineState, blocked: readonly TileId[], rejections: readonly AiRejection[], profile: AiProfile): AiStepOutcome {
  const command = closingCommand(state)
  const result = applyAiCommand(state, command)
  const decision: AiDecision = {
    command,
    score: 0,
    reason: command.kind === "EndPlayerTurn" ? "予期しない拒否のため手番を終える" : "予期しない拒否のため遺跡報酬の候補 0 番を選ぶ",
    profile,
  }
  return {
    advanced: result.ok,
    state: result.state,
    events: result.events,
    decision: result.ok ? decision : null,
    blockedUnexploredTiles: blocked,
    rejections,
    fallback: true,
  }
}

// ---- 1 手番 ----

/**
 * 手番が交代するか決着するまで AI の手を打つ。手番終了で遺跡報酬の選択フェーズに入っても同じ手番として続け、選択まで完了する。
 * 上限に達したら手番終了（選択フェーズなら候補 0 番の選択）で締める。
 */
export function runAiTurn(state: EngineState, options: AiTurnOptions = {}): AiTurnOutcome {
  const maxSteps = options.maxSteps ?? MAX_AI_STEPS_PER_TURN
  const steps: AiStepOutcome[] = []
  if (!isPlaying(state)) return { state, events: NO_EVENTS, steps, forcedEnd: false }
  const player = state.activePlayer
  const turn = state.turn
  const sameTurn = (s: EngineState): boolean => isPlaying(s) && s.activePlayer === player && s.turn === turn
  let current = state
  let blocked: readonly TileId[] = []
  while (sameTurn(current) && steps.length < maxSteps) {
    const outcome = stepAiPlayer(current, {
      profile: options.profile,
      blockedUnexploredTiles: blocked,
      decide: options.decide,
      ...(options.tieBreakSalt !== undefined ? { tieBreakSalt: options.tieBreakSalt } : {}),
      ...(options.pursueObjective === true ? { pursueObjective: true } : {}),
    })
    steps.push(outcome)
    if (!outcome.advanced) break
    current = outcome.state
    blocked = outcome.blockedUnexploredTiles
  }
  let forcedEnd = false
  const events = steps.flatMap((s) => s.events)
  // 締めの手は、手番終了で1回・選択フェーズでキューの長さ分だけ進む。拒否されたら（起こらない想定）打ち切って停止を保証する。
  while (sameTurn(current)) {
    const result = applyAiCommand(current, closingCommand(current))
    forcedEnd = true
    if (!result.ok) break
    current = result.state
    events.push(...result.events)
  }
  return { state: current, events, steps, forcedEnd }
}

// ---- 対局 ----

/** AI 対 AI の対局を決着（または maxTotalSteps）まで進める（テスト・バランス確認用）。1 手番の上限の強制終了も 1 手に数える。 */
export function simulateAiMatch(options: AiMatchOptions = {}): AiMatchResult {
  const boardId = options.boardId ?? "grid7x7_hex"
  const maxTotalSteps = options.maxTotalSteps ?? Number.POSITIVE_INFINITY
  const island = options.island
  let state =
    island !== undefined
      ? createInitialStateFromIsland(island.manifest, {
          civA: island.civA,
          civB: island.civB,
          ...(island.abilitiesA !== undefined && island.abilitiesA.length > 0 ? { abilitiesA: island.abilitiesA } : {}),
          ...(island.abilitiesB !== undefined && island.abilitiesB.length > 0 ? { abilitiesB: island.abilitiesB } : {}),
          ...(island.rngSeed !== undefined ? { rngSeed: island.rngSeed } : {}),
        })
      : createInitialState(boardId, createRuleConfig(options.config ?? {}))
  const events: GameEvent[] = []
  const decisions: AiDecision[] = []
  const rejections: AiRejection[] = []
  let fallbacks = 0
  let totalSteps = 0
  let stepsThisTurn = 0
  let blocked: readonly TileId[] = []
  while (isPlaying(state) && totalSteps < maxTotalSteps) {
    const player = state.activePlayer
    const turn = state.turn
    if (stepsThisTurn >= MAX_AI_STEPS_PER_TURN) {
      const result = applyAiCommand(state, closingCommand(state))
      if (!result.ok) break
      events.push(...result.events)
      state = result.state
    } else {
      const profile = options.profiles?.[player] ?? "balanced"
      const salt = options.tieBreakSalts?.[player]
      const step = stepAiPlayer(state, {
        profile,
        blockedUnexploredTiles: blocked,
        decide: options.decide?.[player],
        ...(salt !== undefined ? { tieBreakSalt: salt } : {}),
        ...(options.pursueObjective?.[player] === true ? { pursueObjective: true } : {}),
      })
      if (step.decision !== null) decisions.push(step.decision)
      rejections.push(...step.rejections)
      if (step.fallback) fallbacks += 1
      events.push(...step.events)
      blocked = step.blockedUnexploredTiles
      state = step.state
    }
    totalSteps += 1
    stepsThisTurn += 1
    if (state.activePlayer !== player || state.turn !== turn) {
      stepsThisTurn = 0
      blocked = []
    }
  }
  return { state, finished: state.status === "Finished", totalSteps, events, decisions, rejections, fallbacks }
}
