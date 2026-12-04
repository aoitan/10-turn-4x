// M3 F0（formal/f0_mvp_integrated.qnt の f0_mvp_machine）の ITF 状態と、TS エンジン（src/core）の状態・イベントを、
// 同じ正規化表現へ写す。
//
// 差異を丸めない・隠さないための約束（ダミー除外ゼロ、M3-T03）:
// - モデルの観測13変数（turn・activePlayer・phase・remainingSlots・status・winner・victoryReason・units・tiles・treasury・
//   connectedTiles・defeatedEnemyCount・vpBreakdown）を1対1で写し、部隊の8項目とタイルの4項目
//   （owner・traffic・hasRoad・harvestedThisTurn）もすべて比べる。比べない変数は MODEL_AUXILIARY_KEYS の検査用だけ
//   （lastAction は要約と遷移前の写しとして別に比べる。frozen・history は Witness・不変条件専用）。
// - エンジン側で落とすのは ENGINE_ONLY_KEYS（盤面・設定・イベント通し番号）だけ。設定はインスタンスの設定と完全一致することを
//   replay-runner が確かめる。知らない項目が増えたら例外にする。
// - 勝敗理由の名前だけは表記が違う（モデル NoReason / DrawResult ⇔ エンジン None / Draw）。対応は1対1で、ほかの値は写さない。
// - 消滅した部隊の位置・HP も生の値のまま写す（-1・0 に整えない）。集合にあたる値は並べ替えるだけで、重複を取り除かない。
import type { EngineState } from "../../src/core/engine.ts"
import type { GameEvent } from "../../src/core/events.ts"
import { eventsOfKind } from "../../src/core/events.ts"
import type { TileState, TurnUnit, VictoryReason } from "../../src/core/types.ts"
import { OFF_BOARD, PLAYER_IDS, UNIT_IDS, playerOf } from "../../src/core/types.ts"
import { asBool, asInt, asIntMap, asRecord, asSet, asStr, asStrMap, asVariant, localVariables } from "./itf-parser.ts"
import type { ItfState, ItfValue } from "./itf-parser.ts"

export class ProjectionError extends Error {
  override readonly name = "ProjectionError"
}

// ---- 正規化表現（JSON にそのまま書ける値だけで組み立てる） ----

export type CanonicalUnit = {
  readonly owner: string
  readonly pos: number
  readonly hp: number
  readonly mp: number
  readonly actedThisTurn: boolean
  readonly hasMovedThisTurn: boolean
  readonly visitedThisTurn: readonly number[]
  readonly stationedAtTurnStart: number
}
export type CanonicalTile = {
  readonly owner: string | null
  readonly traffic: number
  readonly hasRoad: boolean
  readonly harvestedThisTurn: boolean
}
export type CanonicalVp = {
  readonly connectedTiles: number
  readonly enclaveTiles: number
  readonly treasury: number
  readonly defeatedEnemies: number
  readonly total: number
}
type ByPlayer<T> = Readonly<Record<string, T>>

export type CanonicalState = {
  readonly turn: number
  readonly activePlayer: string
  readonly phase: string
  readonly remainingSlots: number
  readonly status: string
  readonly winner: string
  readonly victoryReason: string
  readonly units: Readonly<Record<string, CanonicalUnit>>
  readonly tiles: Readonly<Record<string, CanonicalTile>>
  readonly treasury: ByPlayer<number>
  readonly connectedTiles: ByPlayer<readonly number[]>
  readonly defeatedEnemyCount: ByPlayer<number>
  /** 決着するまでは null（モデルの NoVp）。 */
  readonly vpBreakdown: ByPlayer<CanonicalVp> | null
}

/** lastAction の遷移前の写し（pre*）。 */
export type CanonicalPre = Pick<CanonicalState, "turn" | "activePlayer" | "remainingSlots" | "units" | "tiles" | "treasury"> & {
  readonly defeatedEnemyCount: ByPlayer<number>
}

/** 1ステップの要約（lastAction のうち遷移前の写しを除いたもの）。手番終了の精算もイベントから組み立てて比べる。 */
export type CanonicalSummary = {
  readonly kind: string
  readonly player: string
  readonly unit: string
  readonly fromTile: number
  readonly toTile: number
  readonly dealt: number
  readonly taken: number
  readonly killed: boolean
  readonly roadBuilt: readonly number[]
  readonly captured: readonly number[]
  readonly firstArrival: readonly number[]
  readonly stableConnected: readonly number[]
  readonly stableEnclave: readonly number[]
  readonly healed: readonly string[]
}

export type CanonicalDifference = { readonly path: string; readonly expected: unknown; readonly actual: unknown }

/** モデルの操作名（mbt::actionTaken）。init は初期状態。 */
export type ModelAction = "init" | "StepMove" | "MeleeAttack" | "EndPlayerTurn" | "stayFinished"

/** formal/f0_mvp_integrated.qnt の観測13変数（TS の EngineState と1対1）。 */
export const MODEL_STATE_KEYS = [
  "turn",
  "activePlayer",
  "phase",
  "remainingSlots",
  "status",
  "winner",
  "victoryReason",
  "units",
  "tiles",
  "treasury",
  "connectedTiles",
  "defeatedEnemyCount",
  "vpBreakdown",
] as const satisfies readonly (keyof CanonicalState & keyof EngineState)[]

/** 検査用の補助変数。lastAction は要約と遷移前の写しとして別に比べる。 */
export const MODEL_AUXILIARY_KEYS = ["lastAction", "frozen", "history"] as const

/**
 * F0 に対応する変数のない、エンジン内部専用の項目（盤面・設定は replay-runner がインスタンスと照合する）。
 * fog（M5a の霧の記憶）は F0 に対応する変数がないので落とすが、霧ありの設定（config.fogEnabled = true）の状態は射影せずに例外にする。
 * pendingRuinsChoices（M5c の遺跡報酬の選択待ち）も対応する変数がないので落とすが、選択フェーズ・選択待ちのある状態は例外にする。
 */
export const ENGINE_ONLY_KEYS = ["boardId", "board", "config", "nextSeq", "fog", "pendingRuinsChoices"] as const

export const UNIT_FIELDS = [
  "owner",
  "pos",
  "hp",
  "mp",
  "actedThisTurn",
  "hasMovedThisTurn",
  "visitedThisTurn",
  "stationedAtTurnStart",
] as const satisfies readonly (keyof CanonicalUnit & keyof TurnUnit)[]
/** M4a で足した項目。F0（M3 形式）の射影には含めず、キー検査だけ許容する。F4 の射影は M4a-T03 で足す。 */
const M4A_UNIT_KEYS = ["newlyRecruited"] as const
const M4A_TILE_KEYS = ["feature", "ruinsExplored", "facilities"] as const
const M4A_VP_KEYS = ["facilities", "science", "ruinsExplored", "techs"] as const
const M4A_STATE_KEYS = ["maxSlotsThisTurn", "science", "exploredRuinsCount", "nextUnitSeq", "rngState"] as const
/** M4b で足した技術の項目。F0 には技術がないので、未取得・未解禁（空）であることだけを確かめて射影には含めない。 */
const M4B_STATE_KEYS = ["techs", "techFirstUnlockedTurn"] as const
const ENGINE_UNIT_KEYS = [...UNIT_FIELDS, "id", ...M4A_UNIT_KEYS] as const

export const TILE_FIELDS = ["owner", "traffic", "hasRoad", "harvestedThisTurn"] as const satisfies readonly (keyof CanonicalTile & keyof TileState)[]
const ENGINE_TILE_KEYS = [...TILE_FIELDS, "id", "terrain", ...M4A_TILE_KEYS] as const

export const VP_FIELDS = ["connectedTiles", "enclaveTiles", "treasury", "defeatedEnemies", "total"] as const satisfies readonly (keyof CanonicalVp)[]

const SUMMARY_KEYS = [
  "kind", "player", "unit", "fromTile", "toTile", "dealt", "taken", "killed",
  "roadBuilt", "captured", "firstArrival", "stableConnected", "stableEnclave", "healed",
] as const satisfies readonly (keyof CanonicalSummary)[]
const PRE_KEYS = ["preTurn", "preActivePlayer", "preRemainingSlots", "preUnits", "preTiles", "preTreasury", "preDefeated"] as const

/** モデルとエンジンの勝敗理由の表記の対応（1対1）。 */
export const VICTORY_REASON_TO_MODEL: Readonly<Record<VictoryReason, string>> = {
  None: "NoReason",
  CapitalFall: "CapitalFall",
  EconomicVictory: "EconomicVictory",
  VpVictory: "VpVictory",
  ScienceVictory: "ScienceVictory",
  Draw: "DrawResult",
}

// ---- 共通 ----

function requireExactKeys(keys: Iterable<string>, expected: readonly string[], where: string): void {
  const actual = [...keys]
  const missing = expected.filter((key) => !actual.includes(key))
  const unknown = actual.filter((key) => !expected.includes(key))
  if (missing.length > 0 || unknown.length > 0) {
    throw new ProjectionError(`${where}: 欠けている項目 [${missing.join(", ")}]、知らない項目 [${unknown.join(", ")}]`)
  }
}

function toNumber(value: bigint, where: string): number {
  const result = Number(value)
  if (!Number.isSafeInteger(result)) throw new ProjectionError(`${where}: 安全な整数ではありません: ${value}`)
  return result
}

const sortedNumbers = (values: readonly number[]): number[] => [...values].sort((a, b) => a - b)
const sortedStrings = (values: readonly string[]): string[] => [...values].sort()
const byKey = <T>(entries: [string, T][]): [string, T][] => entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))

/** 値の差分を、"units.A0.pos" のような経路つきで列挙する。配列は長さと要素ごとに比べる。 */
export function diffCanonical(expected: unknown, actual: unknown, path = ""): CanonicalDifference[] {
  if (Object.is(expected, actual)) return []
  const bothObjects =
    typeof expected === "object" && expected !== null && typeof actual === "object" && actual !== null &&
    Array.isArray(expected) === Array.isArray(actual)
  if (!bothObjects) return [{ path: path || "$", expected, actual }]
  if (Array.isArray(expected) && Array.isArray(actual) && expected.length !== actual.length) {
    return [{ path: path || "$", expected, actual }]
  }
  const e = expected as Record<string, unknown>
  const a = actual as Record<string, unknown>
  const keys = [...new Set([...Object.keys(e), ...Object.keys(a)])]
  return keys.flatMap((key) => diffCanonical(e[key], a[key], path === "" ? key : `${path}.${key}`))
}

// ---- モデル（ITF）側 ----

const int = (value: ItfValue, where: string): number => toNumber(asInt(value), where)
const tagOf = (value: ItfValue): string => asVariant(value).tag
const intSetOf = (value: ItfValue, where: string): number[] => sortedNumbers(asSet(value).map((t) => int(t, where)))

function modelUnit(value: ItfValue, where: string): CanonicalUnit {
  const fields = asRecord(value)
  requireExactKeys(fields.keys(), UNIT_FIELDS, where)
  const get = (key: (typeof UNIT_FIELDS)[number]): ItfValue => fields.get(key) as ItfValue
  return {
    owner: asStr(get("owner")),
    pos: int(get("pos"), `${where}.pos`),
    hp: int(get("hp"), `${where}.hp`),
    mp: int(get("mp"), `${where}.mp`),
    actedThisTurn: asBool(get("actedThisTurn")),
    hasMovedThisTurn: asBool(get("hasMovedThisTurn")),
    visitedThisTurn: intSetOf(get("visitedThisTurn"), `${where}.visitedThisTurn`),
    stationedAtTurnStart: int(get("stationedAtTurnStart"), `${where}.stationedAtTurnStart`),
  }
}

function modelOwner(value: ItfValue): string | null {
  const owner = asVariant(value)
  if (owner.tag === "None") return null
  if (owner.tag === "Some") return asStr(owner.value)
  throw new ProjectionError(`領有が None / Some ではありません: ${owner.tag}`)
}

function modelTile(value: ItfValue, where: string): CanonicalTile {
  const fields = asRecord(value)
  requireExactKeys(fields.keys(), TILE_FIELDS, where)
  return {
    owner: modelOwner(fields.get("owner") as ItfValue),
    traffic: int(fields.get("traffic") as ItfValue, `${where}.traffic`),
    hasRoad: asBool(fields.get("hasRoad") as ItfValue),
    harvestedThisTurn: asBool(fields.get("harvestedThisTurn") as ItfValue),
  }
}

function modelUnits(value: ItfValue, where: string): Record<string, CanonicalUnit> {
  return Object.fromEntries(byKey([...asStrMap(value)]).map(([id, unit]) => [id, modelUnit(unit, `${where}.${id}`)]))
}

function modelTiles(value: ItfValue, where: string): Record<string, CanonicalTile> {
  const entries = [...asIntMap(value)].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return Object.fromEntries(entries.map(([id, tile]) => [String(id), modelTile(tile, `${where}.${id}`)]))
}

function modelByPlayer<T>(value: ItfValue, where: string, decode: (v: ItfValue, at: string) => T): Record<string, T> {
  const map = asStrMap(value)
  requireExactKeys(map.keys(), PLAYER_IDS, where)
  return Object.fromEntries(PLAYER_IDS.map((p) => [p, decode(map.get(p) as ItfValue, `${where}.${p}`)]))
}

function modelVp(value: ItfValue): Record<string, CanonicalVp> | null {
  const { tag, value: payload } = asVariant(value)
  if (tag === "NoVp") return null
  if (tag !== "VpOf") throw new ProjectionError(`vpBreakdown が NoVp / VpOf ではありません: ${tag}`)
  return modelByPlayer(payload, "vpBreakdown", (v, at) => {
    const fields = asRecord(v)
    requireExactKeys(fields.keys(), VP_FIELDS, at)
    return Object.fromEntries(VP_FIELDS.map((f) => [f, int(fields.get(f) as ItfValue, `${at}.${f}`)])) as CanonicalVp
  })
}

function modelVariables(state: ItfState): ReadonlyMap<string, ItfValue> {
  const { values } = localVariables(state)
  requireExactKeys(values.keys(), [...MODEL_STATE_KEYS, ...MODEL_AUXILIARY_KEYS], "モデルの状態変数")
  return values
}

/** ITF の1状態の、観測13変数を正規化表現にする。 */
export function decodeModelState(state: ItfState): CanonicalState {
  const values = modelVariables(state)
  const get = (key: (typeof MODEL_STATE_KEYS)[number]): ItfValue => values.get(key) as ItfValue
  return {
    turn: int(get("turn"), "turn"),
    activePlayer: asStr(get("activePlayer")),
    phase: tagOf(get("phase")),
    remainingSlots: int(get("remainingSlots"), "remainingSlots"),
    status: tagOf(get("status")),
    winner: tagOf(get("winner")),
    victoryReason: tagOf(get("victoryReason")),
    units: modelUnits(get("units"), "units"),
    tiles: modelTiles(get("tiles"), "tiles"),
    treasury: modelByPlayer(get("treasury"), "treasury", int),
    connectedTiles: modelByPlayer(get("connectedTiles"), "connectedTiles", intSetOf),
    defeatedEnemyCount: modelByPlayer(get("defeatedEnemyCount"), "defeatedEnemyCount", int),
    vpBreakdown: modelVp(get("vpBreakdown")),
  }
}

function lastActionFields(state: ItfState): ReadonlyMap<string, ItfValue> {
  const fields = asRecord(modelVariables(state).get("lastAction") as ItfValue)
  requireExactKeys(fields.keys(), [...SUMMARY_KEYS, ...PRE_KEYS], "lastAction")
  return fields
}

/** lastAction の要約部分。 */
export function decodeModelSummary(state: ItfState): CanonicalSummary {
  const fields = lastActionFields(state)
  const get = (key: (typeof SUMMARY_KEYS)[number]): ItfValue => fields.get(key) as ItfValue
  return {
    kind: tagOf(get("kind")),
    player: asStr(get("player")),
    unit: asStr(get("unit")),
    fromTile: int(get("fromTile"), "lastAction.fromTile"),
    toTile: int(get("toTile"), "lastAction.toTile"),
    dealt: int(get("dealt"), "lastAction.dealt"),
    taken: int(get("taken"), "lastAction.taken"),
    killed: asBool(get("killed")),
    roadBuilt: intSetOf(get("roadBuilt"), "lastAction.roadBuilt"),
    captured: intSetOf(get("captured"), "lastAction.captured"),
    firstArrival: intSetOf(get("firstArrival"), "lastAction.firstArrival"),
    stableConnected: intSetOf(get("stableConnected"), "lastAction.stableConnected"),
    stableEnclave: intSetOf(get("stableEnclave"), "lastAction.stableEnclave"),
    healed: sortedStrings(asSet(get("healed")).map(asStr)),
  }
}

/** lastAction の遷移前の写し。 */
export function decodeModelPre(state: ItfState): CanonicalPre {
  const fields = lastActionFields(state)
  const get = (key: (typeof PRE_KEYS)[number]): ItfValue => fields.get(key) as ItfValue
  return {
    turn: int(get("preTurn"), "lastAction.preTurn"),
    activePlayer: asStr(get("preActivePlayer")),
    remainingSlots: int(get("preRemainingSlots"), "lastAction.preRemainingSlots"),
    units: modelUnits(get("preUnits"), "lastAction.preUnits"),
    tiles: modelTiles(get("preTiles"), "lastAction.preTiles"),
    treasury: modelByPlayer(get("preTreasury"), "lastAction.preTreasury", int),
    defeatedEnemyCount: modelByPlayer(get("preDefeated"), "lastAction.preDefeated", int),
  }
}

// ---- エンジン側 ----

function engineUnit(id: string, unit: TurnUnit): CanonicalUnit {
  const where = `units.${id}`
  requireExactKeys(Object.keys(unit), ENGINE_UNIT_KEYS, where)
  if (unit.id !== id) throw new ProjectionError(`${where}: 部隊ID ${unit.id} が表のキーと一致しません`)
  if (unit.owner !== playerOf(unit.id)) throw new ProjectionError(`${where}: 勢力 ${unit.owner} が部隊IDと一致しません`)
  return {
    owner: unit.owner,
    pos: unit.pos,
    hp: unit.hp,
    mp: unit.mp,
    actedThisTurn: unit.actedThisTurn,
    hasMovedThisTurn: unit.hasMovedThisTurn,
    visitedThisTurn: sortedNumbers(unit.visitedThisTurn),
    stationedAtTurnStart: unit.stationedAtTurnStart,
  }
}

function engineTile(state: EngineState, key: string, tile: TileState): CanonicalTile {
  const where = `tiles.${key}`
  requireExactKeys(Object.keys(tile), ENGINE_TILE_KEYS, where)
  if (String(tile.id) !== key) throw new ProjectionError(`${where}: タイルID ${tile.id} が表のキーと一致しません`)
  if (!state.board.graph.hasTile(tile.id) || state.board.graph.getTerrain(tile.id) !== tile.terrain) {
    throw new ProjectionError(`${where}: 地形 ${tile.terrain} が盤面と一致しません`)
  }
  return { owner: tile.owner, traffic: tile.traffic, hasRoad: tile.hasRoad, harvestedThisTurn: tile.harvestedThisTurn }
}

function engineByPlayer<T, U>(table: Readonly<Record<string, T>>, where: string, f: (value: T) => U): Record<string, U> {
  requireExactKeys(Object.keys(table), PLAYER_IDS, where)
  return Object.fromEntries(PLAYER_IDS.map((p) => [p, f(table[p] as T)]))
}

function engineVp(state: EngineState): Record<string, CanonicalVp> | null {
  if (state.vpBreakdown === null) return null
  return engineByPlayer(state.vpBreakdown, "vpBreakdown", (r) => {
    requireExactKeys(Object.keys(r), [...VP_FIELDS, ...M4A_VP_KEYS], "vpBreakdown.*")
    return Object.fromEntries(VP_FIELDS.map((f) => [f, r[f]])) as CanonicalVp
  })
}

function engineReason(reason: VictoryReason): string {
  const mapped = VICTORY_REASON_TO_MODEL[reason]
  if (mapped === undefined) throw new ProjectionError(`知らない勝敗理由です: ${String(reason)}`)
  return mapped
}

/** エンジンの状態を、モデルの観測13変数と同じ正規化表現にする。 */
export function projectEngineState(state: EngineState): CanonicalState {
  requireExactKeys(Object.keys(state), [...MODEL_STATE_KEYS, ...ENGINE_ONLY_KEYS, ...M4A_STATE_KEYS, ...M4B_STATE_KEYS], "EngineState")
  if (state.config.fogEnabled) {
    throw new ProjectionError("EngineState.config.fogEnabled: 霧ありの状態は M4b 以前の形式モデルに写せない（M4B_RULE_CONFIG などの霧なし設定で照合する）")
  }
  if (state.phase === "RuinsRewardChoice" || state.pendingRuinsChoices.length > 0) {
    throw new ProjectionError("EngineState.phase: 遺跡報酬の選択フェーズ（RuinsRewardChoice、M5c）は F0 の形式モデルにない不正状態（ruinsChoiceEnabled = false の設定で照合する）")
  }
  if (Object.values(state.techs).some((owned) => owned.length > 0) || Object.values(state.techFirstUnlockedTurn).some((t) => t !== null)) {
    throw new ProjectionError("EngineState.techs: F0 に技術はないが、取得・解禁の記録がある")
  }
  requireExactKeys(Object.keys(state.units), UNIT_IDS, "EngineState.units")
  const expectedTiles = state.board.graph.tileIds.map(String)
  requireExactKeys(Object.keys(state.tiles), expectedTiles, "EngineState.tiles")
  return {
    turn: state.turn,
    activePlayer: state.activePlayer,
    phase: state.phase,
    remainingSlots: state.remainingSlots,
    status: state.status,
    winner: state.winner,
    victoryReason: engineReason(state.victoryReason),
    units: Object.fromEntries(UNIT_IDS.map((id) => [id, engineUnit(id, state.units[id])])),
    tiles: Object.fromEntries(expectedTiles.map((key) => [key, engineTile(state, key, state.tiles[Number(key)] as TileState)])),
    treasury: engineByPlayer(state.treasury, "treasury", (n) => n),
    connectedTiles: engineByPlayer(state.connectedTiles, "connectedTiles", sortedNumbers),
    defeatedEnemyCount: engineByPlayer(state.defeatedEnemyCount, "defeatedEnemyCount", (n) => n),
    vpBreakdown: engineVp(state),
  }
}

/** formal の NO_UNIT（f1_turn_types.qnt）。 */
export const NO_UNIT = "-"
const blankSummary = (kind: string, player: string): CanonicalSummary => ({
  kind, player, unit: NO_UNIT, fromTile: OFF_BOARD, toTile: OFF_BOARD, dealt: 0, taken: 0, killed: false,
  roadBuilt: [], captured: [], firstArrival: [], stableConnected: [], stableEnclave: [], healed: [],
})

function single<T>(items: readonly T[], what: string): T {
  if (items.length !== 1) throw new ProjectionError(`${what} のイベントが ${items.length} 件です`)
  return items[0] as T
}

const roadsOf = (events: readonly GameEvent[]): number[] => sortedNumbers(eventsOfKind(events, "RoadBuilt").map((e) => e.tileId))

/**
 * エンジンの1操作のイベントから、モデルの lastAction と同じ要約を組み立てる。
 * before は操作前の状態（init では undefined）。攻撃前の位置はイベントに無いので before から取る。
 */
export function projectEngineSummary(
  action: ModelAction,
  before: EngineState | undefined,
  events: readonly GameEvent[],
): CanonicalSummary {
  const player = before?.activePlayer ?? "A"
  switch (action) {
    case "init":
      return blankSummary("NoAction", player)
    case "EndPlayerTurn": {
      single(eventsOfKind(events, "PlayerTurnEnded"), "PlayerTurnEnded")
      const stable = eventsOfKind(events, "StableProductionCollected")
      if (stable.length > 1) throw new ProjectionError(`StableProductionCollected のイベントが ${stable.length} 件です`)
      return {
        ...blankSummary("EndPlayerTurnAction", player),
        captured: sortedNumbers(eventsOfKind(events, "TilesCapturedAtTurnEnd").map((e) => e.tileId)),
        firstArrival: sortedNumbers(eventsOfKind(events, "FirstArrivalIncomeGranted").map((e) => e.tileId)),
        stableConnected: sortedNumbers(stable[0]?.connectedTileIds ?? []),
        stableEnclave: sortedNumbers(stable[0]?.enclaveTileIds ?? []),
        healed: sortedStrings(eventsOfKind(events, "UnitAutoHealed").map((e) => e.unitId)),
      }
    }
    case "stayFinished":
      if (events.length > 0) throw new ProjectionError(`決着後の操作でイベントが ${events.length} 件出ました`)
      return blankSummary("StayFinishedAction", player)
    case "StepMove": {
      const stepped = single(eventsOfKind(events, "UnitStepped"), "UnitStepped")
      return {
        ...blankSummary("StepMoveAction", player), unit: stepped.unitId, fromTile: stepped.from, toTile: stepped.to, roadBuilt: roadsOf(events),
      }
    }
    case "MeleeAttack": {
      const combat = single(eventsOfKind(events, "MeleeCombatResolved"), "MeleeCombatResolved")
      if (before === undefined) throw new ProjectionError("攻撃の前の状態がありません")
      return {
        ...blankSummary("MeleeAttackAction", player),
        unit: combat.attackerId,
        fromTile: before.units[combat.attackerId].pos,
        toTile: combat.targetTile,
        dealt: combat.attackerDamageDealt,
        taken: combat.defenderCounterDamage,
        killed: combat.defenderDied,
        roadBuilt: roadsOf(events),
      }
    }
  }
}
