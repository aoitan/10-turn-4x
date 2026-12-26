// ハイブリッド霧（M5a）とプレイヤー別観測射影 PlayerObservation。formal/f6_hybrid_fog.qnt の f6_types
// （visibleFromMaps・unitSightOf・observationOf）と f6_machine の fogInit・fogSync を正準参照とする純粋関数。
// DOM・IO・時刻・乱数に依存しない。入力の状態は書き換えない。
//
// 霧の規則（docs/decisions/decision-log.md §10 M5a-02〜M5a-05）:
//   visibleTiles(p): 霧なしか決着後は全マス。進行中かつ霧ありなら ① p が領有する陸マスとその隣接1マス
//     ② p の生存部隊のうち未移動の部隊の位置とその隣接1マス ③ 移動済みの部隊の通過マス visitedThisTurn 自身だけ、の和集合。
//   unitSightTiles(p) = visibleTiles(p) とその隣接1マス。この上の敵の生存部隊だけ位置・HP を観測できる。
//   初期探索: 両首都と初期 visibleTiles を探索済みにし、初期スナップショットを持つ（M5a-04）。
//   同期: 毎操作の後に visibleTiles(p) を探索済みへ加え、そのマスのスナップショットを真の値で上書きする。視界外の探索済みマスは
//     前のスナップショットを保つ（再暗転）。
import { CIV_ABILITY_BY_ID } from "./civ-abilities.ts"
import type { CivAbilityId } from "./civ-abilities.ts"
import { connectedEmpireSources, factionSourcesWithScope, ownTileSources, resourceSlotIdOf, scopeOf } from "./effect-sources.ts"
import type { EffectTile } from "./effect-sources.ts"
import { resolveCombatDamageBreakdown } from "./effects.ts"
import type { CombatDamageResolution, CombatSide, CombatStrike, EffectSource, EffectSpec, FactionEmblem } from "./effects.ts"
import type { GameEvent } from "./events.ts"
import { resolveDefaultArchetype } from "./extension-types.ts"
import type { PublicRulesetView } from "./extension-types.ts"
import { evaluateObjectiveCardProgress } from "./objectives.ts"
import type { BoardPreset, MapGraph } from "./map-graph.ts"
import type { RuleConfig } from "./ruleset.ts"
import type {
  FacilityType,
  GameStatus,
  LandFeature,
  ObjectiveCard,
  ObjectiveProgress,
  PendingObjectiveChoice,
  PendingRuinsChoice,
  Phase,
  PlayerId,
  PlayerObjectiveState,
  TechId,
  Terrain,
  TileId,
  TileState,
  TurnUnit,
  UnitId,
  VictoryReason,
  VpBreakdown,
  Winner,
} from "./types.ts"
import { PLAYER_IDS, otherPlayer, sortedUnitIds } from "./types.ts"
import type { EngineState } from "./validation.ts"
import { filterEconomicConnectedTiles } from "./victory.ts"

// ---- 型（f6_types と1対1） ----

/** 3段階の可視性（M5a-02）。 */
export const TILE_VISIBILITIES = ["Unexplored", "Explored", "Visible"] as const
export type TileVisibility = (typeof TILE_VISIBILITIES)[number]

/** 最後に視界内だった時点のマスの可変部分（F6TileSnapshot）。地形・特徴は静的なので持たない。 */
export interface TileSnapshot {
  readonly owner: PlayerId | null
  readonly traffic: number
  readonly hasRoad: boolean
  readonly harvestedThisTurn: boolean
  readonly ruinsExplored: boolean
  readonly facilities: readonly FacilityType[]
}

/** 勢力ごとの霧の記憶（formal の explored・snapshots）。exploredTiles は昇順、snapshots のキーは exploredTiles と一致する。 */
export interface FogPlayerMemory {
  readonly exploredTiles: readonly TileId[]
  readonly snapshots: Readonly<Record<TileId, TileSnapshot>>
}

export type FogState = Readonly<Record<PlayerId, FogPlayerMemory>>

/** 観測者。God は全公開（デバッグ・リプレイ・決着後の確認用）。 */
export type ObservationViewer = PlayerId | "God"

/**
 * 観測射影の1マス。Unexplored は一切の情報を返さない（地形・特徴・首都・スナップショットはすべて null）。
 * Explored は静的情報と、記憶したスナップショット（真の状態は参照しない）。Visible は静的情報と最新のスナップショット。
 */
export interface ObservedTile {
  readonly id: TileId
  readonly visibility: TileVisibility
  readonly terrain: Terrain | null
  readonly feature: LandFeature | null
  readonly capitalOf: PlayerId | null
  readonly snapshot: TileSnapshot | null
  /**
   * M14: 資源スロット ID（静的情報）。Explored・Visible の資源マスだけが持ち、Unexplored と資源のないマスでは省略する
   * （省略は null と同義。従来の観測リテラルとの互換のため値 null は入れない）。読み出しは observedResourceSlotIdOf を使う。
   */
  readonly resourceSlotId?: string | null
}

/** 観測マスの資源スロット ID（未探索・資源なしは null）。 */
export function observedResourceSlotIdOf(tile: ObservedTile | undefined): string | null {
  if (tile === undefined || tile.visibility === "Unexplored") return null
  return tile.resourceSlotId ?? null
}

/** 観測射影の1部隊（見えている部隊だけ載る）。 */
export interface ObservedUnit {
  readonly id: UnitId
  readonly owner: PlayerId
  readonly pos: TileId
  readonly hp: number
  /**
   * 徴兵直後か。霧ありの進行中に視界外（Unexplored / Explored）の1歩外にいる敵部隊は位置・HP だけを開示するので null（M5a-03、M5a-T04-fix1 S01）。
   * 自軍・視界内・全公開（God・霧なし・決着後）は真値。
   */
  readonly newlyRecruited: boolean | null
  /** M16（Issue #5）: 戦支度ボーナス。自軍と全公開時のみ開示（霧あり進行中の敵部隊には一切載せない）。 */
  readonly warPrepBonus?: number
}

/** 公開されている勢力の経済。 */
export interface ObservedEconomy {
  readonly shown: true
  readonly treasury: number
  readonly science: number
  readonly connectedTiles: readonly TileId[]
  readonly exploredRuinsCount: number
}

/** 秘匿されている勢力の経済（formal の HIDDEN_ECONOMY）。 */
export interface HiddenEconomy {
  readonly shown: false
  readonly treasury: null
  readonly science: null
  readonly connectedTiles: readonly []
  readonly exploredRuinsCount: null
}

export type ObservedEconomyView = ObservedEconomy | HiddenEconomy

/** 観測射影上のお題状態。discarded は選んだ本人（および God）にのみ開示し、相手には常に null。 */
export interface ObservedObjectiveState {
  readonly drawn: boolean
  readonly chosen: ObjectiveCard | null
  readonly discarded: ObjectiveCard | null
  readonly completed: boolean
  readonly completedTurn: number | null
  readonly vpBonusAwarded: number
  readonly progress: ObjectiveProgress | null
}

/** 勢力 viewer の観測射影（M5b の AI と UI が参照してよい情報）。 */
export interface PlayerObservation {
  readonly viewer: ObservationViewer
  readonly turn: number
  readonly activePlayer: PlayerId
  readonly phase: Phase
  readonly status: GameStatus
  readonly winner: Winner
  readonly victoryReason: VictoryReason
  /** 行動枠は手番開始時の資金から決まるので、霧ありの進行中は相手手番の値を秘匿する（null）。 */
  readonly remainingSlots: number | null
  readonly maxSlotsThisTurn: number | null
  readonly fogEnabled: boolean
  /** 昇順。 */
  readonly visibleTiles: readonly TileId[]
  /** 昇順。visibleTiles とその隣接1マス。 */
  readonly unitSightTiles: readonly TileId[]
  /** 昇順。 */
  readonly exploredTiles: readonly TileId[]
  readonly tiles: Readonly<Record<TileId, ObservedTile>>
  /** 観測できる部隊だけ（見えない敵部隊はキーごと含めない）。 */
  readonly units: Readonly<Record<UnitId, ObservedUnit>>
  readonly economy: Readonly<Record<PlayerId, ObservedEconomyView>>
  /** 全公開（霧なし・決着後・God）のときだけ状態の値。霧ありの進行中は null。 */
  readonly vpBreakdown: Readonly<Record<PlayerId, VpBreakdown>> | null
  readonly techs: Readonly<Record<PlayerId, readonly TechId[]>>
  readonly techFirstUnlockedTurn: Readonly<Record<TechId, number | null>>
  readonly defeatedEnemyCount: Readonly<Record<PlayerId, number>>
  /**
   * 経済勝利条件の計算に使う自力開拓接続マス数（M8: economicExcludeCapturedTiles 時は占領敵地を除外）。
   * 経済が公開されている勢力（自軍・全公開）のみ数値を入れ、霧あり進行中の相手勢力は null（秘匿）。
   */
  readonly economicConnectedCounts: Readonly<Record<PlayerId, number | null>>
  /**
   * roundEndVictory 下で、勢力 A が同ラウンド B 手番末までの経済勝利達成をロックイン済みか。
   * 霧あり進行中の B 視点では秘匿（null）。A 視点・全公開では真偽値。
   */
  readonly roundEndLockedEconA: boolean | null
  /**
   * 選択待ちの遺跡の先頭（M5c-01・M5c-03）。全公開か手番側のときだけ真値で、霧ありの進行中の相手には null
   * （このとき phase も PlayerTurn に正規化し、相手が選択フェーズにいること自体を秘匿する）。
   */
  readonly pendingRuinsChoice: PendingRuinsChoice | null
  /** M14: 自勢力の永続紋章（God 視点は勢力 A）。紋章を持たない状態では空。 */
  readonly ownEmblems: readonly FactionEmblem[]
  /** M14: 相手勢力の永続紋章。霧ありの進行中は秘匿（null）、霧なし・God・決着後は公開（God 視点は勢力 B）。 */
  readonly opponentEmblems: readonly FactionEmblem[] | null
  /** M15: T3 手番開始時のお題選択待ち。本人（および God）だけ真値、相手には常に null（フェーズも PlayerTurn へ正規化）。 */
  readonly pendingObjectiveChoice?: PendingObjectiveChoice | null
  /** M15: 自勢力のお題状態（God 視点は勢力 A）。お題無効時は省略。 */
  readonly ownObjective?: ObservedObjectiveState | null
  /** M15: 相手勢力のお題状態。霧ありの進行中は null（秘匿）。公開時も相手プレイヤー視点では discarded は常に null。お題無効時は省略。 */
  readonly opponentObjective?: ObservedObjectiveState | null
}

const HIDDEN_ECONOMY: HiddenEconomy = Object.freeze({
  shown: false,
  treasury: null,
  science: null,
  connectedTiles: Object.freeze([]) as readonly [],
  exploredRuinsCount: null,
})

// ---- 視界（visibleFromMaps・unitSightOf） ----

const ascending = (ts: Iterable<TileId>): TileId[] => [...new Set(ts)].sort((a, b) => a - b)

/** マスの集合とその隣接1マス（formal の neighborhoodOf）。 */
function neighborhoodOf(graph: MapGraph, ts: Iterable<TileId>): Set<TileId> {
  const out = new Set<TileId>()
  for (const t of ts) {
    out.add(t)
    for (const n of graph.neighbors(t)) out.add(n)
  }
  return out
}

const alive = (unit: TurnUnit): boolean => unit.hp > 0

/** マスの可変部分を写す（formal の F6TileSnapshot = F5Tile）。 */
export function snapshotOfTile(tile: TileState): TileSnapshot {
  return {
    owner: tile.owner,
    traffic: tile.traffic,
    hasRoad: tile.hasRoad,
    harvestedThisTurn: tile.harvestedThisTurn,
    ruinsExplored: tile.ruinsExplored,
    facilities: [...tile.facilities],
  }
}

/** visibleTiles(state, p)（M5a-03、formal visibleTilesOf）。昇順。 */
export function computeVisibleTiles(
  board: BoardPreset,
  tiles: Readonly<Record<TileId, TileState>>,
  units: Readonly<Record<UnitId, TurnUnit>>,
  status: GameStatus,
  config: RuleConfig,
  player: PlayerId,
  scoutFirstStepUnitId?: UnitId | null,
): readonly TileId[] {
  const graph = board.graph
  if (status === "Finished" || !config.fogEnabled) return ascending(graph.tileIds)
  const mode = config.playerScoutVisionMode?.[player] ?? "standard"
  const around: TileId[] = graph.tileIds.filter((t) => graph.getTerrain(t) === "Land" && tiles[t]?.owner === player)
  const range2Centers: TileId[] = []
  const passed: TileId[] = []
  for (const unit of Object.values(units)) {
    if (unit.owner !== player || !alive(unit)) continue
    if (unit.hasMovedThisTurn) {
      passed.push(...unit.visitedThisTurn)
      const firstStepSingleMatch =
        mode === "first_step_once" && unit.visitedThisTurn.length <= 2 && unit.id === scoutFirstStepUnitId
      if (mode === "every_step" || (mode === "first_step" && unit.visitedThisTurn.length <= 2) || firstStepSingleMatch) {
        around.push(unit.pos)
      }
    } else {
      around.push(unit.pos)
      if (mode === "range2") range2Centers.push(unit.pos)
    }
  }
  const extraRange2 = range2Centers.length === 0 ? [] : [...neighborhoodOf(graph, neighborhoodOf(graph, range2Centers))]
  return ascending([...neighborhoodOf(graph, around), ...extraRange2, ...passed])
}

/** unitSightTiles(state, p) = visibleTiles(p) とその隣接1マス（formal unitSightOf）。昇順。 */
export function computeUnitSightTiles(graph: MapGraph, visibleTiles: readonly TileId[]): readonly TileId[] {
  return ascending(neighborhoodOf(graph, visibleTiles))
}

// ---- 霧の記憶（fogInit・fogSync） ----

function memoryOf(
  explored: Iterable<TileId>,
  snapshotOf: (t: TileId) => TileSnapshot,
): FogPlayerMemory {
  const exploredTiles = ascending(explored)
  const snapshots: Record<TileId, TileSnapshot> = {}
  for (const t of exploredTiles) snapshots[t] = snapshotOf(t)
  return { exploredTiles, snapshots }
}

/** 初期状態の霧（M5a-04）: 両首都と初期視界を探索済みにし、そのスナップショットを持つ。 */
export function createInitialFogState(
  board: BoardPreset,
  tiles: Readonly<Record<TileId, TileState>>,
  units: Readonly<Record<UnitId, TurnUnit>>,
  status: GameStatus,
  config: RuleConfig,
): FogState {
  const capitals = PLAYER_IDS.map((p) => board.capitals[p])
  const fog = {} as Record<PlayerId, FogPlayerMemory>
  for (const p of PLAYER_IDS) {
    const vis = computeVisibleTiles(board, tiles, units, status, config, p)
    fog[p] = memoryOf([...vis, ...capitals], (t) => snapshotOfTile(tiles[t]))
  }
  return fog
}

/** 毎操作・手番終了・決着の後の同期（syncFog）。視界のマスは真の値で上書きし、視界外の探索済みマスは前の値を保つ。 */
export function syncFogState(
  prevFog: FogState,
  board: BoardPreset,
  tiles: Readonly<Record<TileId, TileState>>,
  units: Readonly<Record<UnitId, TurnUnit>>,
  status: GameStatus,
  config: RuleConfig,
  scoutFirstStepUnitId?: UnitId | null,
): FogState {
  const fog = {} as Record<PlayerId, FogPlayerMemory>
  for (const p of PLAYER_IDS) {
    const prev = prevFog[p]
    const vis = new Set(computeVisibleTiles(board, tiles, units, status, config, p, scoutFirstStepUnitId))
    fog[p] = memoryOf([...prev.exploredTiles, ...vis], (t) => {
      const kept = prev.snapshots[t]
      return vis.has(t) || kept === undefined ? snapshotOfTile(tiles[t]) : kept
    })
  }
  return fog
}

// ---- 観測射影（observationOf） ----

/** 霧ありの進行中に、viewer から見て秘匿があるか（God・霧なし・決着後は全公開）。 */
function isPublicFor(state: EngineState, viewer: ObservationViewer): boolean {
  return viewer === "God" || !state.config.fogEnabled || state.status === "Finished"
}

function visibleOf(state: EngineState, player: PlayerId): readonly TileId[] {
  return computeVisibleTiles(state.board, state.tiles, state.units, state.status, state.config, player, state.scoutFirstStepUnitId)
}

/** 勢力 viewer の観測射影 observe(p)（M5a-05）。 */
export function projectObservation(state: EngineState, viewer: ObservationViewer): PlayerObservation {
  const graph = state.board.graph
  const allTiles = ascending(graph.tileIds)
  // 全公開（God・霧なし・決着後）なら記憶は使わない。
  const memory = viewer === "God" || isPublicFor(state, viewer) ? null : state.fog[viewer]
  const isPublic = memory === null
  const visibleTiles = isPublic || viewer === "God" ? allTiles : visibleOf(state, viewer)
  const unitSightTiles = computeUnitSightTiles(graph, visibleTiles)
  const exploredTiles = memory === null ? allTiles : memory.exploredTiles
  const visible = new Set(visibleTiles)
  const explored = new Set(exploredTiles)
  const sight = new Set(unitSightTiles)
  const capitalOf = (t: TileId): PlayerId | null => PLAYER_IDS.find((p) => state.board.capitals[p] === t) ?? null

  const tiles: Record<TileId, ObservedTile> = {}
  const slotOf = (tile: TileState): { readonly resourceSlotId?: string } => {
    const slot = tile.terrain === "Land" ? resourceSlotIdOf(tile, state.config) : null
    return slot === null ? {} : { resourceSlotId: slot }
  }
  for (const t of allTiles) {
    const tile = state.tiles[t]
    if (visible.has(t)) {
      tiles[t] = {
        id: t,
        visibility: "Visible",
        terrain: tile.terrain,
        feature: tile.feature,
        capitalOf: capitalOf(t),
        snapshot: snapshotOfTile(tile),
        ...slotOf(tile),
      }
    } else if (memory !== null && explored.has(t)) {
      tiles[t] = {
        id: t,
        visibility: "Explored",
        terrain: tile.terrain,
        feature: tile.feature,
        capitalOf: capitalOf(t),
        snapshot: memory.snapshots[t] ?? null,
        ...slotOf(tile),
      }
    } else {
      tiles[t] = { id: t, visibility: "Unexplored", terrain: null, feature: null, capitalOf: null, snapshot: null }
    }
  }

  const units: Record<UnitId, ObservedUnit> = {}
  for (const id of sortedUnitIds(state.units)) {
    const u = state.units[id]
    if (!alive(u)) continue
    if (isPublic || u.owner === viewer || sight.has(u.pos)) {
      const flagShown = isPublic || u.owner === viewer || visible.has(u.pos)
      const warPrepShown = isPublic || u.owner === viewer
      units[id] = {
        id,
        owner: u.owner,
        pos: u.pos,
        hp: u.hp,
        newlyRecruited: flagShown ? u.newlyRecruited : null,
        ...(warPrepShown && (u.warPrepBonus ?? 0) > 0 ? { warPrepBonus: u.warPrepBonus } : {}),
      }
    }
  }

  const economy = {} as Record<PlayerId, ObservedEconomyView>
  const economicConnectedCounts = {} as Record<PlayerId, number | null>
  for (const q of PLAYER_IDS) {
    const shown = isPublic || q === viewer
    economy[q] = shown
      ? {
          shown: true,
          treasury: state.treasury[q],
          science: state.science[q],
          connectedTiles: [...state.connectedTiles[q]],
          exploredRuinsCount: state.exploredRuinsCount[q],
        }
      : HIDDEN_ECONOMY
    economicConnectedCounts[q] = shown
      ? filterEconomicConnectedTiles(state.connectedTiles[q], q, state.config, state.tileFirstOwner).length
      : null
  }

  const lockInShown = isPublic || viewer === "A"
  const roundEndLockedEconA = lockInShown
    ? state.config.roundEndVictory && state.config.roundEndEconomicLockIn && state.roundEndLockedEconA === true
    : null

  const slotsShown = isPublic || state.activePlayer === viewer
  // M5c-03: 霧ありの進行中、相手の選択フェーズ・候補・キューは秘匿する（手番中と区別できないよう PlayerTurn に正規化）。
  const choiceShown = isPublic || state.activePlayer === viewer
  // M15: お題候補（未選択1枚は本人のみ閲覧）は God と手番本人以外には一切開示しない。
  const objectiveChoiceShown = viewer === "God" || state.activePlayer === viewer
  const phase: Phase =
    state.phase === "RuinsRewardChoice"
      ? choiceShown
        ? state.phase
        : "PlayerTurn"
      : state.phase === "ObjectiveChoice"
        ? objectiveChoiceShown
          ? state.phase
          : "PlayerTurn"
        : state.phase
  const objectivesActive = state.config.objectivesEnabled || state.objectives !== undefined
  const objectiveFields = objectivesActive ? projectObjectivesForViewer(state, viewer, isPublic) : {}
  return {
    viewer,
    turn: state.turn,
    activePlayer: state.activePlayer,
    phase,
    status: state.status,
    winner: state.winner,
    victoryReason: state.victoryReason,
    remainingSlots: slotsShown ? state.remainingSlots : null,
    maxSlotsThisTurn: slotsShown ? state.maxSlotsThisTurn : null,
    fogEnabled: state.config.fogEnabled,
    visibleTiles,
    unitSightTiles,
    exploredTiles,
    tiles,
    units,
    economy,
    vpBreakdown: isPublic ? state.vpBreakdown : null,
    techs: state.techs,
    techFirstUnlockedTurn: state.techFirstUnlockedTurn,
    defeatedEnemyCount: state.defeatedEnemyCount,
    economicConnectedCounts,
    roundEndLockedEconA,
    pendingRuinsChoice: choiceShown ? (state.pendingRuinsChoices[0] ?? null) : null,
    ownEmblems: state.factionEmblems?.[viewer === "God" ? "A" : viewer] ?? NO_EMBLEMS,
    opponentEmblems: isPublic ? (state.factionEmblems?.[viewer === "God" ? "B" : otherPlayer(viewer)] ?? NO_EMBLEMS) : null,
    ...objectiveFields,
  }
}

function projectObjectiveEntry(
  state: EngineState,
  player: PlayerId,
  entry: PlayerObjectiveState | undefined,
  includeDiscarded: boolean,
): ObservedObjectiveState | null {
  if (entry === undefined) return null
  const progress =
    entry.chosen === null
      ? null
      : evaluateObjectiveCardProgress(
          entry.chosen,
          {
            tiles: state.tiles,
            connectedTiles: state.connectedTiles,
            defeatedEnemyCount: state.defeatedEnemyCount,
            capitals: state.board.capitals,
          },
          player,
        )
  return {
    drawn: entry.drawn,
    chosen: entry.chosen,
    discarded: includeDiscarded ? entry.discarded : null,
    completed: entry.completed,
    completedTurn: entry.completedTurn,
    vpBonusAwarded: entry.vpBonusAwarded,
    progress,
  }
}

function projectObjectivesForViewer(
  state: EngineState,
  viewer: ObservationViewer,
  isPublic: boolean,
): {
  readonly pendingObjectiveChoice: PendingObjectiveChoice | null
  readonly ownObjective: ObservedObjectiveState | null
  readonly opponentObjective: ObservedObjectiveState | null
} {
  const isGod = viewer === "God"
  const ownPlayer: PlayerId = isGod ? "A" : viewer
  const oppPlayer: PlayerId = isGod ? "B" : otherPlayer(viewer)
  const pending = isGod || state.activePlayer === viewer ? (state.pendingObjectiveChoice ?? null) : null
  const ownObjective = projectObjectiveEntry(state, ownPlayer, state.objectives?.[ownPlayer], true)
  const opponentObjective = isPublic
    ? projectObjectiveEntry(state, oppPlayer, state.objectives?.[oppPlayer], isGod)
    : null
  return {
    pendingObjectiveChoice: pending,
    ownObjective,
    opponentObjective,
  }
}

const NO_EMBLEMS: readonly FactionEmblem[] = Object.freeze([])

// ---- イベントフィルタ（M5a-05） ----

/**
 * イベント event を観測者 viewer が知ってよいか。beforeState はその操作の前、afterState は後の状態。
 * 原則: 残したイベントのどのフィールドからも、1歩外の外の敵の位置・視界外のマスの変化・相手の秘匿経済の数値を推論できない。
 *   - God・霧なし・決着後（全公開）は常に true。
 *   - 自軍の行為・自軍が関わる戦闘・公開情報（手番終了・ターン進行・決着）は true。
 *   - 相手の経済の数値（資金・科学・コスト・ボーナス）を含むイベント（先着収入・安定生産・追加研究・不発・建設・徴兵・遺跡探索・
 *     技術解禁）は false。結果のマスの変化（施設・新部隊・遺跡の探索済み）は観測射影のスナップショット・部隊で見える。
 *   - 相手の移動は、移動先が観測側の視界内のときだけ true（移動先の通行量 newTraffic を含むため、1歩外の環では見せない）。
 *   - 相手の道路化・領有確定・施設破壊は、そのマスが観測側の視界内のときだけ true。
 *   - 相手の部隊の撃破は、そのマスが観測側の1歩外の範囲内のときだけ true。相手の部隊の回復は、そのマスが操作後の1歩外の範囲内で、
 *     かつ部隊ごとの最後の回復（newHp が操作後の HP と一致）だけ true（projectEventForViewer で合計量へ集約し段階を伏せる。M14-A1-M1）。
 *   - 相手への技術伝播は true（技術は公開情報）。ただし相手首都への自動防衛の付与は、相手首都が視界内のときだけ true。
 *   - 遺跡報酬の提示（RuinsRewardOffered、M5c-03）は、提示を受けた勢力だけ true（候補・選択フェーズの存在を相手に秘匿する）。
 */
export function isEventObservableBy(
  event: GameEvent,
  viewer: ObservationViewer,
  beforeState: EngineState,
  afterState: EngineState,
): boolean {
  if (viewer === "God") return true
  // M15: 候補提示と選択（捨てた1枚を含む）は選んだ本人にのみ見せる（霧オフ・決着後でも相手には渡さない）。
  if (event.kind === "ObjectiveOffered" || event.kind === "ObjectiveChosen") {
    return event.player === viewer
  }
  if (!beforeState.config.fogEnabled && !afterState.config.fogEnabled) return true
  if (afterState.status === "Finished") return true
  const p = viewer
  const visibleAfter = (): ReadonlySet<TileId> => new Set(visibleOf(afterState, p))
  const sightOf = (s: EngineState): ReadonlySet<TileId> => new Set(computeUnitSightTiles(s.board.graph, visibleOf(s, p)))
  const inSight = (t: TileId): boolean => sightOf(beforeState).has(t) || sightOf(afterState).has(t)
  const ownerOfUnit = (id: UnitId): PlayerId | undefined => (beforeState.units[id] ?? afterState.units[id])?.owner

  switch (event.kind) {
    case "PlayerTurnEnded":
    case "TurnAdvanced":
    case "GameEnded":
      return true
    case "MeleeCombatResolved":
    case "RangedCombatResolved":
      return ownerOfUnit(event.attackerId) === p || ownerOfUnit(event.defenderId) === p || inSight(event.targetTile)
    case "UnitStepped":
      return event.owner === p || visibleAfter().has(event.to)
    case "UnitDefeated":
      return event.owner === p || inSight(event.atTile)
    case "UnitAutoHealed":
      // M14-A1-M1: 相手の回復は段階（capture_heal・connected_heal・terrain_regenerate）ごとの件数・順序から未探索マスの地形や
      // 秘匿効果（紋章・接続資源）を推論できるので、部隊ごとに最後の1件（回復後 HP が操作後の HP と一致するもの）だけを残す。
      if (event.owner === p) return true
      return sightOf(afterState).has(event.tileId) && afterState.units[event.unitId]?.hp === event.newHp
    case "RoadBuilt":
      return visibleAfter().has(event.tileId)
    case "TilesCapturedAtTurnEnd":
      return event.player === p || visibleAfter().has(event.tileId)
    case "FacilityDestroyed":
      return event.newOwner === p || event.previousOwner === p || visibleAfter().has(event.tileId)
    case "TechSpread":
      return event.player === p || !event.capitalDefenseGranted || visibleAfter().has(afterState.board.capitals[otherPlayer(p)])
    case "FirstArrivalIncomeGranted":
    case "StableProductionCollected":
    case "AdditionalResearchCompleted":
    case "RecruitMisfired":
    case "FacilityBuilt":
    case "UnitRecruited":
    case "RuinsExplored":
    case "RuinsRewardOffered":
    case "TechUnlocked":
    case "ObjectiveCompleted":
      return event.player === p
  }
}

/**
 * 観測者 viewer に見せるイベントの中身（M5a-05、M5a-T04-fix1 S03）。isEventObservableBy で残したイベントに適用する。
 *   - God・霧なし・決着後（全公開）と、戦闘以外のイベントは同じオブジェクトをそのまま返す。
 *   - 霧ありの進行中の戦闘（近接・長距離）は、与ダメ・反撃ダメ・撃破・進入の戦闘結果を保ち、視界外のマスの補正内訳だけを 0 にする。
 *     標的のマスが操作の前後どちらでも viewer の visibleTiles にないなら、森・防衛施設の軽減（forestReduction・defenseReduction）を 0。
 *     攻撃元のマス（近接は操作前の攻撃側の位置、長距離は fromTile）が前後どちらでも visibleTiles にないなら、丘の加算 hillBonus を 0
 *     （長距離は反撃に対する攻撃側の森・防衛施設の軽減 attackerForestReduction・attackerDefenseReduction も 0）。
 *     攻撃元が見えないときは戦支度の加算 warPrepBonus をキーごと省く（M16-A01-M01。戦支度なしの実イベントと同じキー集合にする）。
 *   入力のイベントは書き換えない。
 */
export function projectEventForViewer(
  event: GameEvent,
  viewer: ObservationViewer,
  beforeState: EngineState,
  afterState: EngineState,
): GameEvent {
  if (viewer === "God" || afterState.status === "Finished") return event
  if (!beforeState.config.fogEnabled && !afterState.config.fogEnabled) return event
  if (event.kind === "UnitAutoHealed") return event.owner === viewer ? event : aggregatedHealOf(event, beforeState)
  if (event.kind !== "MeleeCombatResolved" && event.kind !== "RangedCombatResolved") return event
  const visBefore = new Set(visibleOf(beforeState, viewer))
  const visAfter = new Set(visibleOf(afterState, viewer))
  const seen = (t: TileId | undefined): boolean => t !== undefined && (visBefore.has(t) || visAfter.has(t))
  const targetSeen = seen(event.targetTile)
  if (event.kind === "MeleeCombatResolved") {
    const fromSeen = seen(beforeState.units[event.attackerId]?.pos)
    if (targetSeen && fromSeen) return event
    const { warPrepBonus: _hiddenWarPrep, ...withoutWarPrep } = event
    return {
      ...(fromSeen ? event : withoutWarPrep),
      ...(targetSeen ? {} : { forestReduction: 0, defenseReduction: 0 }),
      ...(fromSeen ? {} : { hillBonus: 0 }),
    }
  }
  const fromSeen = seen(event.fromTile)
  if (targetSeen && fromSeen) return event
  const { warPrepBonus: _hiddenWarPrep, ...withoutWarPrep } = event
  return {
    ...(fromSeen ? event : withoutWarPrep),
    ...(targetSeen ? {} : { forestReduction: 0, defenseReduction: 0 }),
    ...(fromSeen ? {} : { hillBonus: 0, attackerForestReduction: 0, attackerDefenseReduction: 0 }),
  }
}

/**
 * 相手部隊の回復イベントを、霧ありの進行中の観測者向けに部隊ごとの合計へ集約する（M14-A1-M1）。段階 sourceKind を除き、
 * 回復量は操作前の HP から最終 HP までの差（観測の HP から導ける値）にする。
 */
function aggregatedHealOf(event: Extract<GameEvent, { kind: "UnitAutoHealed" }>, beforeState: EngineState): GameEvent {
  const beforeHp = beforeState.units[event.unitId]?.hp ?? event.newHp - event.amount
  const amount = event.newHp - beforeHp
  // 段階を持たず回復量も変わらない（従来盤面の1段階の接続回復）なら、元のイベントをそのまま返す（F6 の同一性契約）。
  if (event.sourceKind === undefined && amount === event.amount) return event
  const { sourceKind: _hidden, ...rest } = event
  return { ...rest, amount }
}

/**
 * events のうち viewer が知ってよいイベントだけを、閲覧者向けにした可視イベント列（コンパクトな配列）で返す
 * （UI の観測ログと projectEventsForPlayer の正準）。isEventObservableBy で残したイベントに projectEventForViewer を適用し、
 * 霧ありの進行中は相手部隊の集約済み回復イベントを、それらが占める位置の中で部隊 ID 順に並べ替える（段階の順序から未探索マスの
 * 地形や秘匿効果を推論させない。M14-A1-M1）。さらに可視イベントだけから 0 始まりの seq を付け直す。
 * 非可視イベントの位置（null 埋め）や元イベントの添字・件数は返さない（バッチ長・欠番から伏せた回復段階数を数えさせない。M14-A1-M1）。
 * 戻り値の k 番目は、events のうち isEventObservableBy が true の要素の k 番目の位置に対応する（件数は常に一致）。
 */
export function projectEventBatchForViewer(
  events: readonly GameEvent[],
  viewer: ObservationViewer,
  beforeState: EngineState,
  afterState: EngineState,
): readonly GameEvent[] {
  const out = events
    .filter((event) => isEventObservableBy(event, viewer, beforeState, afterState))
    .map((event) => projectEventForViewer(event, viewer, beforeState, afterState))
  if (!isFogMaskedView(viewer, beforeState, afterState)) return out
  const slots: number[] = []
  for (let i = 0; i < out.length; i++) {
    const e = out[i]
    if (e.kind === "UnitAutoHealed" && e.owner !== viewer) slots.push(i)
  }
  if (slots.length > 1) {
    const heals = slots.map((i) => out[i] as Extract<GameEvent, { kind: "UnitAutoHealed" }>)
    const order = sortedUnitIds(Object.fromEntries(heals.map((e) => [e.unitId, afterState.units[e.unitId]])) as Record<UnitId, TurnUnit>)
    heals.sort((a, b) => order.indexOf(a.unitId) - order.indexOf(b.unitId))
    slots.forEach((slot, k) => (out[slot] = heals[k]))
  }
  // M14-A1-M1: 生の seq は不可視イベント（回復の段階など）の件数を数えられるので、可視イベントだけから 0 始まりで付け直す。
  return renumberVisibleSeq(out)
}

/**
 * 霧ありの進行中に勢力の視点で見ているか（M14-A1-M1）。このときだけ閲覧者向けイベントの補正マスク・回復集約・
 * 可視イベントのみからの seq 付け直しを行う。God・決着後・霧なしは全イベントを元の seq のまま見せる。
 */
export function isFogMaskedView(viewer: ObservationViewer, beforeState: EngineState, afterState: EngineState): boolean {
  return viewer !== "God" && afterState.status !== "Finished" && (beforeState.config.fogEnabled || afterState.config.fogEnabled)
}

/**
 * 可視イベント列に、並び順どおり 0, 1, 2, ... の seq を付けた凍結コピーを返す（入力は書き換えない。M14-A1-M1）。
 * 霧ありの進行中の閲覧者向けイベント列の公開連番の正準。複数の操作分を結合した列にも使う。
 */
export function renumberVisibleSeq(events: readonly GameEvent[]): GameEvent[] {
  return events.map((e, i) => Object.freeze({ ...e, seq: i }) as GameEvent)
}

/** events のうち viewer が知ってよいものだけを、閲覧者向けにして返す（projectEventBatchForViewer と同一の可視イベント列）。 */
export function projectEventsForPlayer(
  events: readonly GameEvent[],
  viewer: ObservationViewer,
  beforeState: EngineState,
  afterState: EngineState,
): readonly GameEvent[] {
  return projectEventBatchForViewer(events, viewer, beforeState, afterState)
}

// ---- 霧下の戦闘予測（M14、B-04: PlayerObservation と PublicRulesetView だけを入力にする） ----

export interface ObservedCombatPrediction {
  /** 先制ダメージ（クリティカルは含めない）。 */
  readonly firstStrike: CombatDamageResolution
  /** 反撃ダメージ（撃破予測・反撃なしなら null）。 */
  readonly counter: CombatDamageResolution | null
  readonly defenderKilled: boolean
  /** 観測に含まれない効果（霧内の接続資源・非公開の敵紋章・未探索の地形）で結果が変わり得るか。 */
  readonly hasHiddenUncertainty: boolean
}

export interface ObservedCombatOptions {
  /** 攻撃側が手番開始位置に留まっているか（丘など stationed 条件。観測に無い自軍の手番情報。省略時 true）。 */
  readonly attackerStationedAtTurnStart?: boolean
  /** 公開済みの文明 ID（セットアップ時に公開）。 */
  readonly civilizationIds?: Readonly<Record<PlayerId, string>>
  /** 公開済みの装備文明能力 ID（M16 / Issue #5）。 */
  readonly playerAbilities?: Readonly<Record<PlayerId, readonly CivAbilityId[]>>
}

const COMBAT_KINDS: ReadonlySet<string> = new Set(["CombatAtkMod", "CombatDefMod", "CounterAtkMod", "IgnoreTerrainDefense"])
const isCombatEffect = (e: EffectSpec): boolean => COMBAT_KINDS.has(e.kind)

function observedEffectTile(tile: ObservedTile): EffectTile {
  return {
    id: tile.id,
    terrain: tile.terrain,
    feature: tile.feature,
    facilities: tile.snapshot?.facilities ?? [],
    resourceSlotId: observedResourceSlotIdOf(tile),
  }
}

interface ObservedSide {
  readonly side: CombatSide
  readonly hidden: boolean
}

function observedCombatSide(
  obs: PlayerObservation,
  ruleset: PublicRulesetView,
  unit: ObservedUnit,
  stationed: boolean,
  options: ObservedCombatOptions,
): ObservedSide {
  const ctx = { config: ruleset.baseConfig, rulesetDef: ruleset }
  const tile = obs.tiles[unit.pos]
  let hidden = tile === undefined || tile.visibility === "Unexplored"
  const sources: EffectSource[] = []
  if (tile !== undefined && tile.visibility !== "Unexplored") sources.push(...ownTileSources(observedEffectTile(tile), ctx))
  // 接続領の資源効果: 経済が公開されている勢力だけ観測から組み立てる。秘匿なら、公開 Ruleset に接続領の戦闘効果があれば不確実。
  const economy = obs.economy[unit.owner]
  if (economy.shown) {
    const tiles: Record<TileId, EffectTile> = {}
    for (const t of economy.connectedTiles) {
      const observed = obs.tiles[t]
      if (observed !== undefined && observed.visibility !== "Unexplored") tiles[t] = observedEffectTile(observed)
    }
    sources.push(...connectedEmpireSources(tiles, Object.keys(tiles).map(Number), ctx))
  } else if (
    Object.values(ruleset.tileSpecs).some((spec) => spec.effects.some((e) => isCombatEffect(e) && scopeOf(e, "tile") === "connectedEmpire"))
  ) {
    hidden = true
  }
  // 勢力: 公開済みの文明と、観測できる紋章（自軍は常に、相手は公開時のみ）。
  const faction: EffectSource[] = []
  const civId = options.civilizationIds?.[unit.owner]
  const civ = civId === undefined ? undefined : ruleset.civilizations[civId]
  if (civ !== undefined && civ.effects.length > 0) faction.push({ sourceKind: "civ", sourceId: `civ:${civ.id}`, labelKey: civ.labelKey, effects: civ.effects })
  for (const abilityId of options.playerAbilities?.[unit.owner] ?? []) {
    const ability = CIV_ABILITY_BY_ID[abilityId]
    if (ability !== undefined && ability.effects.length > 0) {
      faction.push({ sourceKind: "civ", sourceId: `ability:${ability.id}`, labelKey: ability.labelKey, effects: ability.effects })
    }
  }
  const own = obs.viewer === "God" ? unit.owner === "A" : unit.owner === obs.viewer
  const emblems = own ? obs.ownEmblems : obs.opponentEmblems
  if (emblems === null) {
    if (ruleset.ruinsPool.some((o) => o.effects.some((e) => e.kind === "GrantFactionEmblem" && isCombatEffect(e.effect)))) hidden = true
  } else {
    for (const emblem of emblems) {
      faction.push({ sourceKind: "emblem", sourceId: `emblem:${emblem.emblemId}`, labelKey: emblem.labelKey, effects: [emblem.effect] })
    }
  }
  sources.push(...factionSourcesWithScope(faction, ["faction", "connectedEmpire"]))
  const archetype = resolveDefaultArchetype(ruleset)
  if (archetype.effects.length > 0) {
    sources.push({ sourceKind: "unit", sourceId: `unit:${archetype.id}`, labelKey: `unit.${archetype.id}`, effects: archetype.effects })
  }
  if ((unit.warPrepBonus ?? 0) > 0) {
    sources.push({
      sourceKind: "unit",
      sourceId: `unit:${unit.id}:war_prep`,
      labelKey: "unit.war_prep",
      effects: [
        {
          kind: "CombatAtkMod",
          delta: unit.warPrepBonus as number,
          appliesTo: "all_first",
          condition: "always",
          stackKey: "unit_war_prep",
        },
      ],
    })
  }
  return {
    side: { sources, stationedAtTurnStart: stationed, standingFeature: tile?.terrain === "Land" ? tile.feature : null },
    hidden,
  }
}

function predictObservedCombat(
  obs: PlayerObservation,
  ruleset: PublicRulesetView,
  attackerId: UnitId,
  targetTile: TileId,
  kind: "melee" | "ranged",
  options: ObservedCombatOptions,
): ObservedCombatPrediction | null {
  const attacker = obs.units[attackerId]
  const defender = Object.values(obs.units).find((u) => u.pos === targetTile && u.hp > 0)
  if (attacker === undefined || defender === undefined || attacker.owner === defender.owner) return null
  const archetype = resolveDefaultArchetype(ruleset)
  const a = observedCombatSide(obs, ruleset, attacker, options.attackerStationedAtTurnStart ?? true, options)
  // 防御側の stationed は先制の計算に使わない（反撃は *_first 修飾の対象外）。
  const d = observedCombatSide(obs, ruleset, defender, true, options)
  const firstKind: CombatStrike = kind === "melee" ? "melee_first" : "ranged_first"
  const firstStrike = resolveCombatDamageBreakdown({
    strike: firstKind,
    basePower: kind === "melee" ? archetype.attackPower : archetype.rangedAttackPower,
    attacker: a.side,
    defender: d.side,
  })
  const defenderKilled = defender.hp <= firstStrike.value
  const targetObserved = obs.tiles[targetTile]
  const countered =
    !defenderKilled && (kind === "melee" || (targetObserved?.snapshot?.facilities.includes("Defense") ?? false))
  const counter = countered
    ? resolveCombatDamageBreakdown({
        strike: kind === "melee" ? "melee_counter" : "ranged_counter",
        basePower: kind === "melee" ? archetype.attackPower : archetype.rangedCounterPower,
        attacker: d.side,
        defender: a.side,
      })
    : null
  return { firstStrike, counter, defenderKilled, hasHiddenUncertainty: a.hidden || d.hidden }
}

/** 観測と公開 Ruleset だけから近接戦闘を予測する（真状態・未探索資源・非公開紋章を入力に取らない）。 */
export function predictObservedMeleeCombat(
  obs: PlayerObservation,
  publicRuleset: PublicRulesetView,
  attackerId: UnitId,
  targetTile: TileId,
  options: ObservedCombatOptions = {},
): ObservedCombatPrediction | null {
  return predictObservedCombat(obs, publicRuleset, attackerId, targetTile, "melee", options)
}

/** 観測と公開 Ruleset だけから長距離戦闘を予測する（射程の検証はしない）。 */
export function predictObservedRangedCombat(
  obs: PlayerObservation,
  publicRuleset: PublicRulesetView,
  attackerId: UnitId,
  targetTile: TileId,
  options: ObservedCombatOptions = {},
): ObservedCombatPrediction | null {
  return predictObservedCombat(obs, publicRuleset, attackerId, targetTile, "ranged", options)
}
