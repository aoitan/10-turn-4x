// M13-T01: 限定情報 MCTS（SO-ISMCTS、Cowling et al. 2012 ＋ A00 修正版）。
//
// 入口（enumerateObservationLegalCommands / decideImperfectMctsCommand）は真の EngineState を受け取らず、先頭で必ず
// sanitizeAiDecisionContext を通した sanitized だけを参照する。探索は反復ごとに sampleDeterminizedState で仮想全状態を 1 つ引き、
// その仮想世界で単一の情報集合木をたどる。
//
//   - 木: 判断ノード（DecisionNode）→ 手の枝（EdgeNode、commandKey＋遺跡候補 ID で識別）→ 観測トークンごとの次の判断ノード。
//     観測トークンは「受理 / 未探索マスの地形拒否 / 予期しない拒否のフォールバック」と、遷移後の手番・フェーズ・提示された遺跡候補。
//   - 未探索マスへの StepMove / MeleeAttack が ImpassableTerrain で拒否されたら（A00 Blocker 2）、仮想状態（状態・残枠・rngState）を
//     据え置き、その仮想プレイアウト内の手番側のブロック記憶に加え、同じ手番で次の手を選ぶ。拒否のリスクと回復後の価値が枝の平均に入る。
//   - 木内部の候補列挙・展開順・ロールアウトの手選びは、両陣営とも仮想状態から手番側へ観測射影した情報だけで行う（透視しない）。
//   - availabilityCount: 判断ノードを訪れた回に観測上選べた既存の枝すべてに +1、新規の枝は 1 で始める。
//   - 価値は A 視点 valueForA で逆伝播し（符号反転なし）、選択時にそのノードの手番側で解釈する。
//   - 決定論化が観測と矛盾した粒子（consistent=false）は木の選択・展開・ロールアウト・逆伝播に一切使わず破棄して数える。
//     整合粒子が 1 つも得られなければ、矛盾した仮想世界では探索せず観測ベースの優先度で根の候補から選ぶ。
//   - Stage 0 の観測分岐の範囲: 子ノードは「結果の種類（受理 / 未探索地形の拒否 / フォールバック）・手番・フェーズ・状態・
//     手番側に提示された遺跡候補」だけで分ける。受理後に新しく見えた地形・資源・敵部隊・戦闘結果では分岐せず、同じ子に合流する
//     （一般の観測分岐は Stage 2 の範囲）。
//
// 乱数は src/core/rng.ts の Mulberry32 だけ。時間予算は外部注入の nowMs だけで判定する（壁時計に依存しない）。入力は書き換えない。
import { tilesAtTopologyDistanceTwo } from "../core/ai.ts"
import type { AiCommand, AiDecisionContext, AiOwnUnitDetail, AiProfile } from "../core/ai.ts"
import { getEffectiveFacilityCost, getEffectiveRecruitCost } from "../core/economy.ts"
import { factionSources, isTileSpecPassable } from "../core/effect-sources.ts"
import { applyCommand, endPlayerTurn } from "../core/engine.ts"
import type { CommandResult, EngineState } from "../core/engine.ts"
import { observedResourceSlotIdOf, projectObservation } from "../core/observation.ts"
import { initRngState, nextRngUint32 } from "../core/rng.ts"
import { getTechCost } from "../core/ruleset.ts"
import type { PlayerId, TileId, TileState, UnitId } from "../core/types.ts"
import { FACILITY_TYPES, SPREADABLE_TECHS, TECH_IDS, otherPlayer } from "../core/types.ts"
import { assertObservationConsistency, sampleDeterminizedState, sanitizeAiDecisionContext } from "./determinize.ts"
import type { MapPriorMode, ObservationHistory, SanitizedAiDecisionContext } from "./determinize.ts"
import { evaluateStateForA, observationCommandPriority } from "./objectives.ts"

// ---- 公開型 ----

export interface IsmctsOptions {
  readonly iterations?: number
  readonly maxIterations?: number
  readonly timeBudgetMs?: number
  readonly nowMs?: () => number
  readonly explorationC?: number
  readonly maxRolloutSteps?: number
  readonly rolloutEpsilon?: number
  readonly profile?: AiProfile
  readonly rngSeed: number
  readonly history?: ObservationHistory
  readonly mapPrior?: MapPriorMode
  readonly verifyDeterminization?: boolean
  /**
   * 時間予算モードで最低限行う反復数（既定 1、0 以上の整数）。0 なら開始時点で予算を使い切っていれば探索せず、
   * 観測ベースの優先度で返す（ランナーの再試行呼び出しで残予算 0 のとき用）。
   */
  readonly minIterations?: number
  /**
   * 相手席のプロファイル（既定 "balanced"）。評価は根の席に固定して割り当てる:
   * profileA = player==="A" ? profile : opponentProfile、profileB = player==="B" ? profile : opponentProfile
   * （ロールアウト打ち切り時の手番には依存しない）。木内部・ロールアウトの相手の手選びにも opponentProfile を使う。
   */
  readonly opponentProfile?: AiProfile
}

export interface IsmctsResult {
  readonly command: AiCommand
  readonly score: number
  readonly reason: string
  readonly profile: AiProfile
  readonly visits: number
  readonly rootVisits: number
  readonly valueForPlayer: number
  readonly valueForA: number
  readonly exploredNodes: number
  readonly simulations: number
  /** 木探索・逆伝播に採用した整合粒子の数（= simulations）。 */
  readonly determinizations: number
  /** 観測と矛盾したため破棄した決定論化サンプルの数。 */
  readonly inconsistentDeterminizations: number
  /** 木の展開・ロールアウト中に仮想世界へ適用したエンジン呼び出し（applyCommand / endPlayerTurn、フォールバック含む）の合計。 */
  readonly engineApplyCalls: number
  /** 情報集合木上で新規生成した地形拒否結果ノード（token が "blocked:" で始まる）の総数。 */
  readonly blockedOutcomeNodes: number
  /** 木中で "blocked:<tile>" 結果ノードが生成されたタイル ID（重複なし・昇順）。 */
  readonly blockedOutcomeTiles: readonly TileId[]
  /**
   * 木中で "blocked:<tile>" 結果（新規生成・既知ノードへの遷移の両方）を得た直後、同一反復・同一粒子・同一手番
   * （同じ勢力・同じターン）のまま、拒否タイル以外を対象とする次の手を仮想適用した回数（木の次手・ロールアウトの最初の手のどちらでも）。
   * 次の適用前に手番が替わっていた場合や反復が終わった場合は数えない。1 手パス・0 反復フォールバック時は 0。
   */
  readonly blockedContinuationSteps: number
  readonly infoRegime: "imperfect_info_fog_on" | "observation_only_fog_off"
}

/** mcts.ts と同じ既定値（mcts.ts は盤面プリセット取得を推移的に含むため値を複製する）。 */
export const DEFAULT_ISMCTS_ITERATIONS = 40
export const DEFAULT_ISMCTS_ROLLOUT_STEPS = 48
const DEFAULT_EXPLORATION_C = 0.9
const DEFAULT_ROLLOUT_EPSILON = 0.25
/** 時間予算モード（nowMs あり）で反復上限が未指定のときの安全上限。 */
const TIME_MODE_ITERATION_CAP = 100000
/** 1 反復で木をたどる最大の手数（同一手番の連続行動・地形拒否の再選択を含む）。 */
const MAX_TREE_DEPTH = 64
/** 1 反復で整合粒子を引き直す最大回数。 */
const MAX_SAMPLES_PER_ITERATION = 3
/** 整合粒子が 1 つも得られないまま矛盾粒子がこの数に達したら探索を打ち切る（総試行キャップ）。 */
const MAX_INCONSISTENT_BEFORE_FIRST = 9

// ---- コマンドキー（actions.ts commandKey と同一。actions.ts は盤面プリセット取得を含むため複製） ----

function commandKey(cmd: AiCommand): string {
  switch (cmd.kind) {
    case "StepMove":
      return `StepMove:${cmd.unitId}:${cmd.toTile}`
    case "MeleeAttack":
      return `MeleeAttack:${cmd.unitId}:${cmd.targetTile}`
    case "RangedAttack":
      return `RangedAttack:${cmd.unitId}:${cmd.targetTile}`
    case "BuildFacility":
      return `BuildFacility:${cmd.unitId}:${cmd.facility}`
    case "Recruit":
      return cmd.targetTile === undefined ? "Recruit:-" : `Recruit:${cmd.targetTile}`
    case "UnlockTech":
      return `UnlockTech:${cmd.tech}`
    case "AdditionalResearch":
      return "AdditionalResearch"
    case "ChooseRuinsReward":
      return `ChooseRuinsReward:${cmd.choiceIndex}`
    case "ChooseObjective":
      return `ChooseObjective:${cmd.choiceIndex}`
    case "EndPlayerTurn":
      return "EndPlayerTurn"
  }
}

/** 木の枝キー。遺跡報酬は提示候補の内容が世界ごとに変わりうるので、遺跡マスと候補 ID を混ぜて別世界の「0 番」を混同しない。 */
function edgeKeyOf(cmd: AiCommand, context: SanitizedAiDecisionContext): string {
  if (cmd.kind === "ChooseRuinsReward") {
    const head = context.observation.pendingRuinsChoice
    const option = head?.candidates[cmd.choiceIndex]
    return `${commandKey(cmd)}:${head?.tileId ?? "-"}:${option?.id ?? "-"}`
  }
  if (cmd.kind === "ChooseObjective") {
    const pending = context.observation.pendingObjectiveChoice
    const card = pending?.candidates[cmd.choiceIndex]
    return `${commandKey(cmd)}:${card?.id ?? "-"}`
  }
  return commandKey(cmd)
}

// ---- 観測上の合法手列挙 ----

const byNumber = (a: number, b: number): number => a - b

function unitIndex(id: UnitId): number {
  const n = Number.parseInt(id.slice(1), 10)
  return Number.isFinite(n) ? n : -1
}

function sortIds(ids: Iterable<UnitId>): UnitId[] {
  return [...ids].sort((x, y) => unitIndex(x) - unitIndex(y) || (x < y ? -1 : x > y ? 1 : 0))
}

/**
 * 観測上試行可能な全候補を確定昇順で列挙する（プロファイル非依存、validation.ts の境界条件と一致）。EngineState は受け取らない。
 * 手番側でない・決着済み・遺跡候補が空のときは空。未探索マスへの移動・攻撃は、ブロック記憶（今手番＋履歴）にないものだけ含める。
 */
export function enumerateObservationLegalCommands(
  context: AiDecisionContext | SanitizedAiDecisionContext,
  history?: ObservationHistory,
): readonly AiCommand[] {
  const s = sanitizeAiDecisionContext(context)
  const obs = s.observation
  const p = s.player
  const config = s.config
  if (obs.status !== "Playing" || obs.activePlayer !== p) return []
  if (obs.phase === "RuinsRewardChoice") {
    const candidates = obs.pendingRuinsChoice?.candidates ?? []
    return candidates.map((_, choiceIndex): AiCommand => ({ kind: "ChooseRuinsReward", choiceIndex }))
  }
  if (obs.phase === "ObjectiveChoice") {
    const candidates = obs.pendingObjectiveChoice?.candidates ?? []
    return candidates.map((_, choiceIndex): AiCommand => ({ kind: "ChooseObjective", choiceIndex }))
  }
  if (obs.phase !== "PlayerTurn") return []

  const economy = obs.economy[p]
  const treasury = economy.treasury ?? 0
  const science = economy.science ?? 0
  const slots = obs.remainingSlots ?? 0
  const techs = obs.techs[p]
  const hasTech = (t: (typeof TECH_IDS)[number]): boolean => techs.includes(t)
  const canSea = config.seaPassable || hasTech("Navigation")
  const blocked = new Set<TileId>([...s.blockedUnexploredTiles, ...(history?.permanentlyBlockedTiles ?? [])])
  const occupant = new Map<TileId, PlayerId>()
  for (const u of Object.values(obs.units)) if (u.hp > 0) occupant.set(u.pos, u.owner)
  const neighbors = (t: TileId): readonly TileId[] => [...(s.topology.neighborsByTile[t] ?? [])].sort(byNumber)
  /** 進入できる見込みがあるか: 既知なら陸か（航海で）海、未探索ならブロック記憶にない。 */
  const enterable = (t: TileId): boolean => {
    const tile = obs.tiles[t]
    if (tile === undefined) return false
    if (tile.visibility === "Unexplored" || tile.terrain === null) return !blocked.has(t)
    if (tile.terrain === "Sea") return canSea
    // M14-A1-M4: 観測済みの特徴・観測済み資源スロットのタイル種が passable: false なら入れない（公開 Ruleset だけで判定）。
    return (
      tile.terrain === "Land" &&
      isTileSpecPassable(
        { id: t, terrain: tile.terrain, feature: tile.feature, resourceSlotId: observedResourceSlotIdOf(tile) },
        { config, ...(s.ruleset !== undefined ? { rulesetDef: s.ruleset } : {}) },
      )
    )
  }

  // 接続資源の割引の計算用に、観測済みの視界内マスから TileState 相当を組む（自領・接続マスは常に視界内）。
  const knownTiles: Record<TileId, TileState> = {}
  for (const t of obs.visibleTiles) {
    const tile = obs.tiles[t]
    if (tile === undefined || tile.snapshot === null || tile.terrain === null || tile.feature === null) continue
    knownTiles[t] = {
      id: t,
      terrain: tile.terrain,
      owner: tile.snapshot.owner,
      traffic: tile.snapshot.traffic,
      hasRoad: tile.snapshot.hasRoad,
      harvestedThisTurn: tile.snapshot.harvestedThisTurn,
      feature: tile.feature,
      ruinsExplored: tile.snapshot.ruinsExplored,
      facilities: tile.snapshot.facilities,
      // M14: 島の状態は観測の資源スロット ID（従来盤面は省略し、サニタイズ済み設定の既知 resourceVariants で解決する）。
      ...(s.ruleset !== undefined ? { resourceSlotId: s.knownResourceSlots?.[t] ?? null } : {}),
    }
  }
  const connected = [...economy.connectedTiles]
  // M14: 島の状態は公開 Ruleset・公開文明 ID・自軍の紋章（観測）だけを効果の発生元にする（相手の紋章は使わない）。
  const islandEffects =
    s.ruleset !== undefined
      ? {
          rulesetDef: s.ruleset,
          ...(s.civilizationIds !== undefined ? { civilizationIds: s.civilizationIds } : {}),
          factionEmblems: { A: p === "A" ? (obs.ownEmblems ?? []) : [], B: p === "B" ? (obs.ownEmblems ?? []) : [] },
        }
      : {}
  // M16-A01-m04: 公開済みの装備能力（arcane_archive の中世 −4・field_logistics の施設 −1 など）も費用計算に含める。
  const abilityEffects = s.playerAbilities !== undefined ? { playerAbilities: s.playerAbilities } : {}
  const costState = {
    tiles: knownTiles,
    connectedTiles: { A: p === "A" ? connected : [], B: p === "B" ? connected : [] },
    config,
    ...islandEffects,
    ...abilityEffects,
  }
  const myFaction = factionSources(costState, p)

  const out: AiCommand[] = []
  if (config.techEnabled) {
    for (const tech of TECH_IDS) {
      if (hasTech(tech)) continue
      if (tech === "Medieval" && SPREADABLE_TECHS.filter((t) => hasTech(t)).length < config.medievalRequiredTechs) continue
      if (science < getTechCost(config, tech, p, myFaction)) continue
      out.push({ kind: "UnlockTech", tech })
    }
  }
  for (const id of sortIds(Object.keys(s.ownUnits))) {
    const unit = s.ownUnits[id]
    if (unit.hp <= 0 || unit.newlyRecruited) continue
    const commandable = (unit.actedThisTurn || slots >= 1) && unit.mp >= 1
    if (commandable) {
      for (const n of neighbors(unit.pos)) {
        if (occupant.has(n) || unit.visitedThisTurn.includes(n) || !enterable(n)) continue
        out.push({ kind: "StepMove", unitId: id, toTile: n })
      }
      for (const n of neighbors(unit.pos)) {
        if (occupant.get(n) !== otherPlayer(p) || !enterable(n)) continue
        out.push({ kind: "MeleeAttack", unitId: id, targetTile: n })
      }
    }
    const ready = !unit.actedThisTurn && !unit.hasMovedThisTurn && unit.mp >= config.moveLimit && slots >= 1
    if (!ready) continue
    if (!config.rangedRequiresCombatTech || hasTech("Combat")) {
      for (const t of tilesAtTopologyDistanceTwo(s.topology, unit.pos)) {
        if (occupant.get(t) === otherPlayer(p)) out.push({ kind: "RangedAttack", unitId: id, targetTile: t })
      }
    }
    const here = knownTiles[unit.pos]
    if (here !== undefined && here.terrain === "Land" && here.owner === p) {
      for (const facility of FACILITY_TYPES) {
        if (here.facilities.includes(facility)) continue
        if (facility === "Defense" && config.defenseRequiresCombatTech && !hasTech("Combat")) continue
        if (treasury < getEffectiveFacilityCost(costState, p, facility)) continue
        out.push({ kind: "BuildFacility", unitId: id, facility })
      }
    }
  }
  if (slots >= 1 && treasury >= getEffectiveRecruitCost(costState, p)) {
    const capital = s.topology.capitals[p]
    const connectedSet = new Set(connected)
    const capitalNeighbors = new Set(s.topology.neighborsByTile[capital] ?? [])
    const tiles = Object.keys(knownTiles)
      .map(Number)
      .filter((t) => {
        const tile = knownTiles[t]
        return (
          tile.terrain === "Land" &&
          enterable(t) &&
          tile.owner === p &&
          (t === capital || (capitalNeighbors.has(t) && connectedSet.has(t))) &&
          !occupant.has(t)
        )
      })
      .sort(byNumber)
    if (tiles.length > 0) for (const targetTile of tiles) out.push({ kind: "Recruit", targetTile })
    else out.push({ kind: "Recruit" })
  }
  if (config.techEnabled && slots >= 1 && treasury >= config.additionalResearchCost) out.push({ kind: "AdditionalResearch" })
  out.push({ kind: "EndPlayerTurn" })
  return out
}

// ---- 仮想世界での適用 ----

interface Rng {
  state: number
}

function nextU32(rng: Rng): number {
  const draw = nextRngUint32(rng.state)
  rng.state = draw.nextState
  return draw.value
}

interface ApplyCounter {
  calls: number
}

function applyAi(state: EngineState, cmd: AiCommand, counter: ApplyCounter): CommandResult {
  counter.calls++
  return cmd.kind === "EndPlayerTurn" ? endPlayerTurn(state) : applyCommand(state, cmd)
}

/** 仮想状態から手番側 actor の観測ベースの入力を作る（観測射影＋自軍詳細＋公開トポロジー、サニタイズ済み）。 */
function contextFromSim(sim: EngineState, actor: PlayerId, base: SanitizedAiDecisionContext, blocked: ReadonlySet<TileId>): SanitizedAiDecisionContext {
  const ownUnits: Record<UnitId, AiOwnUnitDetail> = {}
  for (const id of sortIds(Object.keys(sim.units))) {
    const u = sim.units[id]
    if (u.owner !== actor || u.hp <= 0) continue
    ownUnits[id] = {
      id,
      pos: u.pos,
      hp: u.hp,
      mp: u.mp,
      actedThisTurn: u.actedThisTurn,
      hasMovedThisTurn: u.hasMovedThisTurn,
      visitedThisTurn: u.visitedThisTurn,
      stationedAtTurnStart: u.stationedAtTurnStart,
      newlyRecruited: u.newlyRecruited,
    }
  }
  return sanitizeAiDecisionContext({
    player: actor,
    observation: projectObservation(sim, actor),
    ownUnits,
    topology: base.topology,
    config: sim.config,
    blockedUnexploredTiles: [...blocked],
    ...(base.ruleset !== undefined ? { ruleset: base.ruleset } : {}),
    ...(base.civilizationIds !== undefined ? { civilizationIds: base.civilizationIds } : {}),
  })
}

interface StepOutcome {
  readonly state: EngineState
  /** "ok" | "blocked:<tile>" | "fallback"。 */
  readonly token: string
  /** フォールバックも拒否され、局面を進められなかった。 */
  readonly stuck: boolean
}

/**
 * 1 手を仮想世界に適用する。未探索マスの地形拒否は状態を据え置いてブロック記憶に加え、それ以外の拒否は
 * ランナーと同じく手番終了（遺跡選択中は候補 0 番）へフォールバックする。手番が替わったらその勢力の手番内記憶を消す。
 */
function applyInSim(
  sim: EngineState,
  cmd: AiCommand,
  context: SanitizedAiDecisionContext,
  blocked: Record<PlayerId, Set<TileId>>,
  counter: ApplyCounter,
): StepOutcome {
  const actor = sim.activePlayer
  const result = applyAi(sim, cmd, counter)
  if (result.ok) {
    if ((cmd.kind === "UnlockTech" && cmd.tech === "Navigation") || result.state.activePlayer !== actor || result.state.turn !== sim.turn) {
      blocked[actor].clear()
    }
    return { state: result.state, token: "ok", stuck: false }
  }
  const target = cmd.kind === "StepMove" ? cmd.toTile : cmd.kind === "MeleeAttack" ? cmd.targetTile : null
  if (
    result.reason === "ImpassableTerrain" &&
    target !== null &&
    context.observation.tiles[target]?.visibility === "Unexplored" &&
    !blocked[actor].has(target)
  ) {
    blocked[actor].add(target)
    return { state: sim, token: `blocked:${target}`, stuck: false }
  }
  const closing: AiCommand =
    sim.phase === "RuinsRewardChoice"
      ? { kind: "ChooseRuinsReward", choiceIndex: 0 }
      : sim.phase === "ObjectiveChoice"
        ? { kind: "ChooseObjective", choiceIndex: 0 }
        : { kind: "EndPlayerTurn" }
  const fallback = applyAi(sim, closing, counter)
  if (!fallback.ok) return { state: sim, token: "fallback", stuck: true }
  if (fallback.state.activePlayer !== actor || fallback.state.turn !== sim.turn) blocked[actor].clear()
  return { state: fallback.state, token: "fallback", stuck: false }
}

/**
 * 遷移後の判断ノードを識別する観測トークン（結果の種類・手番・フェーズ・状態・手番側に提示された遺跡候補）。
 * Stage 0 の仕様: 受理後に得た新規の地形・資源・敵観測・戦闘結果はトークンに含めず、同じ子ノードに合流させる
 * （観測への適応・偵察価値を比較する一般の観測分岐は Stage 2 の範囲）。
 */
function outcomeKey(token: string, sim: EngineState): string {
  const head = sim.phase === "RuinsRewardChoice" ? sim.pendingRuinsChoices[0] : undefined
  const ruins = head === undefined ? "" : `|ruins:${head.tileId}:${head.candidates.map((o) => o.id).join(",")}`
  const objPending = sim.phase === "ObjectiveChoice" ? sim.pendingObjectiveChoice : undefined
  const obj = objPending == null ? "" : `|obj:${objPending.player}:${objPending.candidates.map((o) => o.id).join(",")}`
  return `${token}|${sim.turn}|${sim.activePlayer}|${sim.phase}|${sim.status}${ruins}${obj}`
}

// ---- 木 ----

interface DecisionNode {
  visits: number
  totalValueForA: number
  readonly edges: Map<string, EdgeNode>
}

interface EdgeNode {
  readonly key: string
  readonly command: AiCommand
  visits: number
  totalValueForA: number
  availability: number
  readonly outcomes: Map<string, DecisionNode>
}

interface Stats {
  visits: number
  totalValueForA: number
}

function newDecision(): DecisionNode {
  return { visits: 0, totalValueForA: 0, edges: new Map() }
}

function meanFor(stats: Stats, player: PlayerId): number {
  if (stats.visits === 0) return 0.5
  const mean = stats.totalValueForA / stats.visits
  return player === "A" ? mean : 1 - mean
}

function pickByPriority(
  candidates: readonly { readonly cmd: AiCommand; readonly key: string }[],
  context: SanitizedAiDecisionContext,
  profile: AiProfile,
): { readonly cmd: AiCommand; readonly key: string } {
  let best = candidates[0]
  let bestP = -Infinity
  for (const c of candidates) {
    const pr = observationCommandPriority(context, c.cmd, profile)
    if (pr > bestP || (pr === bestP && c.key < best.key)) {
      best = c
      bestP = pr
    }
  }
  return best
}

function assertCount(name: string, value: number | undefined): void {
  if (value !== undefined && (!Number.isInteger(value) || value < 1)) {
    throw new RangeError(`IsmctsOptions.${name} は 1 以上の有限整数でなければならない: ${String(value)}`)
  }
}

function validateOptions(options: IsmctsOptions): void {
  assertCount("iterations", options.iterations)
  assertCount("maxIterations", options.maxIterations)
  if (options.minIterations !== undefined && (!Number.isInteger(options.minIterations) || options.minIterations < 0)) {
    throw new RangeError(`IsmctsOptions.minIterations は 0 以上の整数でなければならない: ${String(options.minIterations)}`)
  }
  if (options.timeBudgetMs !== undefined && (!Number.isFinite(options.timeBudgetMs) || options.timeBudgetMs < 0)) {
    throw new RangeError(`IsmctsOptions.timeBudgetMs は 0 以上の有限値でなければならない: ${String(options.timeBudgetMs)}`)
  }
  if (options.maxRolloutSteps !== undefined && (!Number.isInteger(options.maxRolloutSteps) || options.maxRolloutSteps < 0)) {
    throw new RangeError(`IsmctsOptions.maxRolloutSteps は 0 以上の整数でなければならない: ${String(options.maxRolloutSteps)}`)
  }
  if (options.rolloutEpsilon !== undefined && !(options.rolloutEpsilon >= 0 && options.rolloutEpsilon <= 1)) {
    throw new RangeError(`IsmctsOptions.rolloutEpsilon は 0〜1 でなければならない: ${String(options.rolloutEpsilon)}`)
  }
  if (options.explorationC !== undefined && !(Number.isFinite(options.explorationC) && options.explorationC >= 0)) {
    throw new RangeError(`IsmctsOptions.explorationC は 0 以上の有限値でなければならない: ${String(options.explorationC)}`)
  }
  if (!Number.isFinite(options.rngSeed)) throw new RangeError(`IsmctsOptions.rngSeed は有限値でなければならない: ${String(options.rngSeed)}`)
}

/**
 * 限定情報 MCTS（SO-ISMCTS）で手番側の 1 手を選ぶ。真の EngineState は受け取らない。
 * 候補が 1 つ以下なら探索せず即返す（候補 0 なら RangeError）。反復数は maxIterations ?? iterations ?? 既定 40。
 * timeBudgetMs は nowMs があるときだけ有効（少なくとも minIterations ?? 1 反復）。nowMs がなければ反復上限だけで停止する。
 * 観測と矛盾した粒子は破棄し（inconsistentDeterminizations）、整合粒子が 0 なら観測ベースの優先度で選ぶ（visits 0・simulations 0）。
 */
export function decideImperfectMctsCommand(
  context: AiDecisionContext | SanitizedAiDecisionContext,
  options: IsmctsOptions,
): IsmctsResult {
  const sanitized = sanitizeAiDecisionContext(context)
  validateOptions(options)
  const profile: AiProfile = options.profile ?? "balanced"
  const p = sanitized.player
  const q = otherPlayer(p)
  const infoRegime = sanitized.observation.fogEnabled ? "imperfect_info_fog_on" : "observation_only_fog_off"
  const history = options.history
  const rootCandidates = enumerateObservationLegalCommands(sanitized, history)
  if (rootCandidates.length === 0) throw new RangeError("観測上の合法手がない（手番外・決着済み・遺跡候補なし）")
  if (rootCandidates.length === 1) {
    return {
      command: rootCandidates[0],
      score: 0.5,
      reason: "観測上の合法手が 1 つのため探索しない",
      profile,
      visits: 0,
      rootVisits: 0,
      valueForPlayer: 0.5,
      valueForA: 0.5,
      exploredNodes: 0,
      simulations: 0,
      determinizations: 0,
      inconsistentDeterminizations: 0,
      engineApplyCalls: 0,
      blockedOutcomeNodes: 0,
      blockedOutcomeTiles: [],
      blockedContinuationSteps: 0,
      infoRegime,
    }
  }

  const timed = options.timeBudgetMs !== undefined && options.nowMs !== undefined
  const limit = options.maxIterations ?? options.iterations ?? (timed ? TIME_MODE_ITERATION_CAP : DEFAULT_ISMCTS_ITERATIONS)
  const c = options.explorationC ?? DEFAULT_EXPLORATION_C
  const maxRollout = options.maxRolloutSteps ?? DEFAULT_ISMCTS_ROLLOUT_STEPS
  const epsilon = options.rolloutEpsilon ?? DEFAULT_ROLLOUT_EPSILON
  const verify = options.verifyDeterminization === true
  const minIterations = options.minIterations ?? 1
  const opponentProfile: AiProfile = options.opponentProfile ?? "balanced"
  const profileOf = (actor: PlayerId): AiProfile => (actor === p ? profile : opponentProfile)
  // 評価のプロファイルは根の席に固定（打ち切り時の手番に依存しない）。
  const profileA: AiProfile = p === "A" ? profile : opponentProfile
  const profileB: AiProfile = p === "B" ? profile : opponentProfile
  const rewardOf = (sim: EngineState): number => evaluateStateForA(sim, profileA, profileB)
  const rootBlocked = [...new Set<TileId>([...sanitized.blockedUnexploredTiles, ...(history?.permanentlyBlockedTiles ?? [])])]
  const rootKeyed = rootCandidates.map((cmd) => ({ cmd, key: edgeKeyOf(cmd, sanitized) }))

  const rng: Rng = { state: initRngState(options.rngSeed) }
  const root = newDecision()
  let nodes = 1
  let simulations = 0
  let determinizations = 0
  let inconsistentDeterminizations = 0
  let blockedOutcomeNodes = 0
  const blockedOutcomeTileSet = new Set<TileId>()
  let blockedContinuationSteps = 0
  const counter: ApplyCounter = { calls: 0 }
  const startMs = timed ? (options.nowMs as () => number)() : 0
  const budgetSpent = (): boolean => options.nowMs !== undefined && options.nowMs() - startMs >= (options.timeBudgetMs as number)
  const skipSearch = timed && minIterations === 0 && budgetSpent()

  for (let iter = 0; !skipSearch && iter < limit; iter++) {
    // 整合粒子だけを使う。矛盾粒子は破棄して数え、反復内で引き直す（上限つき）。
    let sample: ReturnType<typeof sampleDeterminizedState> | null = null
    for (let k = 0; k < MAX_SAMPLES_PER_ITERATION; k++) {
      const drawn = sampleDeterminizedState(sanitized, nextU32(rng), {
        ...(history !== undefined ? { history } : {}),
        ...(options.mapPrior !== undefined ? { mapPrior: options.mapPrior } : {}),
      })
      if (drawn.consistent) {
        sample = drawn
        break
      }
      inconsistentDeterminizations++
    }
    if (sample === null) {
      if (determinizations === 0 && inconsistentDeterminizations >= MAX_INCONSISTENT_BEFORE_FIRST) break
      if (timed && iter + 1 >= minIterations && budgetSpent()) break
      continue
    }
    determinizations++
    if (verify) assertObservationConsistency(sanitized, sample.state, sample.config, history)
    let sim = sample.state
    const blocked: Record<PlayerId, Set<TileId>> = { [p]: new Set(rootBlocked), [q]: new Set<TileId>() } as Record<
      PlayerId,
      Set<TileId>
    >
    const path: Stats[] = [root]
    let node = root
    let stuck = false
    // 木中の地形拒否直後の手番（計測専用。探索・乱数消費には影響しない）。
    let pendingBlocked: { actor: PlayerId; turn: number; tile: TileId } | null = null
    const notePendingContinuation = (cmd: AiCommand): void => {
      if (pendingBlocked === null) return
      const target = cmd.kind === "StepMove" ? cmd.toTile : cmd.kind === "MeleeAttack" ? cmd.targetTile : null
      if (sim.activePlayer === pendingBlocked.actor && sim.turn === pendingBlocked.turn && target !== pendingBlocked.tile) {
        blockedContinuationSteps++
      }
      pendingBlocked = null
    }

    // 選択・展開。
    for (let depth = 0; depth < MAX_TREE_DEPTH && sim.status === "Playing"; depth++) {
      const actor = sim.activePlayer
      const ctx = node === root ? sanitized : contextFromSim(sim, actor, sanitized, blocked[actor])
      const keyed =
        node === root
          ? rootKeyed
          : enumerateObservationLegalCommands(ctx).map((cmd) => ({ cmd, key: edgeKeyOf(cmd, ctx) }))
      if (keyed.length === 0) break
      for (const k of keyed) {
        const e = node.edges.get(k.key)
        if (e !== undefined) e.availability += 1
      }
      const untried = keyed.filter((k) => !node.edges.has(k.key))
      let edge: EdgeNode
      let expanded = false
      if (untried.length > 0) {
        const pick = pickByPriority(untried, ctx, profileOf(actor))
        edge = { key: pick.key, command: pick.cmd, visits: 0, totalValueForA: 0, availability: 1, outcomes: new Map() }
        node.edges.set(pick.key, edge)
        nodes++
        expanded = true
      } else {
        let best: EdgeNode | null = null
        let bestScore = -Infinity
        for (const k of keyed) {
          const e = node.edges.get(k.key) as EdgeNode
          const score = meanFor(e, actor) + c * Math.sqrt(Math.log(Math.max(1, e.availability)) / Math.max(1, e.visits))
          if (best === null || score > bestScore || (score === bestScore && e.key < best.key)) {
            best = e
            bestScore = score
          }
        }
        edge = best as EdgeNode
      }
      path.push(edge)
      notePendingContinuation(edge.command)
      const step = applyInSim(sim, edge.command, ctx, blocked, counter)
      sim = step.state
      if (step.token.startsWith("blocked:")) {
        pendingBlocked = { actor, turn: sim.turn, tile: Number(step.token.slice("blocked:".length)) }
      }
      const token = outcomeKey(step.token, sim)
      let child = edge.outcomes.get(token)
      if (child === undefined) {
        child = newDecision()
        edge.outcomes.set(token, child)
        nodes++
        if (step.token.startsWith("blocked:")) {
          blockedOutcomeNodes++
          blockedOutcomeTileSet.add(Number(step.token.slice("blocked:".length)))
        }
        expanded = true
      }
      path.push(child)
      node = child
      if (step.stuck) {
        stuck = true
        break
      }
      if (expanded) break
    }

    // ロールアウト（両陣営とも観測ベースの方策。epsilon でランダム、それ以外は優先度最大・同点は乱数）。
    for (let step = 0; !stuck && step < maxRollout && sim.status === "Playing"; step++) {
      const actor = sim.activePlayer
      const ctx = contextFromSim(sim, actor, sanitized, blocked[actor])
      const legal = enumerateObservationLegalCommands(ctx)
      if (legal.length === 0) break
      let chosen: AiCommand
      if (nextU32(rng) / 4294967296 < epsilon) {
        chosen = legal[nextU32(rng) % legal.length]
      } else {
        let bestP = -Infinity
        let ties: AiCommand[] = []
        for (const cmd of legal) {
          const pr = observationCommandPriority(ctx, cmd, profileOf(actor))
          if (pr > bestP) {
            bestP = pr
            ties = [cmd]
          } else if (pr === bestP) ties.push(cmd)
        }
        chosen = ties[nextU32(rng) % ties.length]
      }
      notePendingContinuation(chosen)
      const outcome = applyInSim(sim, chosen, ctx, blocked, counter)
      if (outcome.stuck) break
      sim = outcome.state
    }
    simulations++

    const reward = rewardOf(sim)
    for (const n of path) {
      n.visits++
      n.totalValueForA += reward
    }

    if (timed && iter + 1 >= minIterations && budgetSpent()) break
  }

  let best: EdgeNode | null = null
  for (const k of rootKeyed) {
    const e = root.edges.get(k.key)
    if (e === undefined) continue
    if (best === null) {
      best = e
      continue
    }
    const better =
      e.visits > best.visits ||
      (e.visits === best.visits &&
        (meanFor(e, p) > meanFor(best, p) || (meanFor(e, p) === meanFor(best, p) && e.key < best.key)))
    if (better) best = e
  }
  if (best === null || determinizations === 0) {
    // 整合粒子が 0（または枝が展開されなかった）: 矛盾した仮想世界の結果は使わず、観測ベースの優先度で選ぶ。
    const fallback = pickByPriority(rootKeyed, sanitized, profile)
    return {
      command: fallback.cmd,
      score: 0.5,
      reason:
        determinizations === 0
          ? `観測と整合する決定論化が得られなかった（棄却 ${inconsistentDeterminizations} 回）ため観測ベースの優先度で選ぶ`
          : "探索で枝が展開されなかったため観測ベースの優先度で選ぶ",
      profile,
      visits: 0,
      rootVisits: root.visits,
      valueForPlayer: 0.5,
      valueForA: 0.5,
      exploredNodes: determinizations === 0 ? 1 : nodes,
      simulations,
      determinizations,
      inconsistentDeterminizations,
      engineApplyCalls: counter.calls,
      blockedOutcomeNodes: 0,
      blockedOutcomeTiles: [],
      blockedContinuationSteps: 0,
      infoRegime,
    }
  }
  const valueForA = best.visits === 0 ? 0.5 : best.totalValueForA / best.visits
  const valueForPlayer = p === "A" ? valueForA : 1 - valueForA
  return {
    command: best.command,
    score: valueForPlayer,
    reason: `SO-ISMCTS（${profile}）: ${best.key} を ${best.visits}/${root.visits} 回訪問、${p} 視点の平均価値 ${valueForPlayer.toFixed(3)}、決定論化 ${determinizations} 回（棄却 ${inconsistentDeterminizations} 回）`,
    profile,
    visits: best.visits,
    rootVisits: root.visits,
    valueForPlayer,
    valueForA,
    exploredNodes: nodes,
    simulations,
    determinizations,
    inconsistentDeterminizations,
    engineApplyCalls: counter.calls,
    blockedOutcomeNodes,
    blockedOutcomeTiles: [...blockedOutcomeTileSet].sort((a, b) => a - b),
    blockedContinuationSteps,
    infoRegime,
  }
}
