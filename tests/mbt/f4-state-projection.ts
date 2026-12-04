// M4a F4（formal/f4_domestic_combat.qnt の f4_machine）の ITF 状態と、TS エンジン（src/core）の状態・イベントを同じ正規化表現へ写す。
//
// 差異を丸めない・隠さないための約束（F0 の state-projection.ts と同じ）:
// - モデルの観測16変数を1対1で写す。部隊は位置・HP・移動力・行動済み・移動済み・訪問・手番開始位置・newlyRecruited、
//   タイルは所有・通行回数・道路・収穫・遺跡探索済み・施設3種のすべてを比べる。比べない変数は補助の3変数だけ
//   （lastAction は要約として別に比べる。frozen・history は不変条件と Witness 専用）。
// - 部隊の deployed: 未配置の予備（deployed = false）は TS の units にまだ無い状態に写し、配置済み（deployed = true）は units[id] に写す。
//   未配置の部隊が初期値（盤外・HP 0・手番中の項目なし）でなければ射影できない（隠れた差を残さない）。
// - エンジン側で落とすのは盤面・設定・イベント通し番号・PRNG の状態だけ。次の徴兵の添字 nextUnitSeq は、配置済みの部隊と整合することを確かめる。
// - 勝敗理由の名前だけは表記が違う（モデル NoReason / DrawResult ⇔ エンジン None / Draw）。施設はモデルの3つの真偽値と TS の配列で表す。
import type { EngineState } from "../../src/core/engine.ts"
import type { GameEvent } from "../../src/core/events.ts"
import { eventsOfKind } from "../../src/core/events.ts"
import type { FacilityType, TileState, TurnUnit, VictoryReason, VpBreakdown } from "../../src/core/types.ts"
import { OFF_BOARD, PLAYER_IDS, playerOf } from "../../src/core/types.ts"
import { F4_BOARD, F4_UNIT_IDS } from "./f4-model.ts"
import { asBool, asInt, asIntMap, asRecord, asSet, asStr, asStrMap, asVariant, localVariables } from "./itf-parser.ts"
import type { ItfState, ItfValue } from "./itf-parser.ts"
import { VICTORY_REASON_TO_MODEL, diffCanonical } from "./state-projection.ts"
import type { CanonicalDifference } from "./state-projection.ts"

export class F4ProjectionError extends Error {
  override readonly name = "F4ProjectionError"
}

export type F4Unit = {
  readonly owner: string
  readonly pos: number
  readonly hp: number
  readonly mp: number
  readonly actedThisTurn: boolean
  readonly hasMovedThisTurn: boolean
  readonly visitedThisTurn: readonly number[]
  readonly stationedAtTurnStart: number
  readonly newlyRecruited: boolean
}
export type F4Tile = {
  readonly owner: string | null
  readonly traffic: number
  readonly hasRoad: boolean
  readonly harvestedThisTurn: boolean
  readonly ruinsExplored: boolean
  readonly economicFacility: boolean
  readonly scienceFacility: boolean
  readonly defenseFacility: boolean
}
export type F4Vp = {
  readonly connectedTiles: number
  readonly enclaveTiles: number
  readonly treasury: number
  readonly defeatedEnemies: number
  readonly facilities: number
  readonly science: number
  readonly ruins: number
  readonly total: number
}
type ByPlayer<T> = Readonly<Record<string, T>>

/** 観測16項目。units は配置済みの部隊だけ。 */
export type F4State = {
  readonly turn: number
  readonly activePlayer: string
  readonly phase: string
  readonly remainingSlots: number
  readonly maxSlotsThisTurn: number
  readonly status: string
  readonly winner: string
  readonly victoryReason: string
  readonly units: Readonly<Record<string, F4Unit>>
  readonly tiles: Readonly<Record<string, F4Tile>>
  readonly treasury: ByPlayer<number>
  readonly science: ByPlayer<number>
  readonly exploredRuinsCount: ByPlayer<number>
  readonly connectedTiles: ByPlayer<readonly number[]>
  readonly defeatedEnemyCount: ByPlayer<number>
  readonly vpBreakdown: ByPlayer<F4Vp> | null
}

/** lastAction の要約（攻撃前の写し preAttacker・preDefenderHp・preTargetDefense は replay-runner が前の状態と照合する）。 */
export type F4Summary = {
  readonly kind: string
  readonly player: string
  readonly unit: string
  readonly fromTile: number
  readonly toTile: number
  readonly facility: string
  readonly recruit: string
  readonly crit: boolean
  readonly dealt: number
  readonly taken: number
  readonly killed: boolean
  readonly captured: readonly number[]
  readonly firstArrival: readonly number[]
  readonly stableConnected: readonly number[]
  readonly stableEnclave: readonly number[]
  readonly healed: readonly string[]
  readonly ruinsExplored: readonly number[]
  readonly defenseDestroyed: readonly number[]
}

/** 攻撃前の写し。preAttacker は deployed を含むモデルの部隊（攻撃以外は BLANK_UNIT）。 */
export type F4Pre = {
  readonly preAttacker: F4Unit & { readonly deployed: boolean }
  readonly preDefenderHp: number
  readonly preTargetDefense: boolean
}

export type F4ModelAction = "init" | "StepMove" | "MeleeAttack" | "BuildFacility" | "Recruit" | "EndPlayerTurn" | "stayFinished"

export const F4_MODEL_STATE_KEYS = [
  "turn", "activePlayer", "phase", "remainingSlots", "maxSlotsThisTurn", "status", "winner", "victoryReason", "units", "tiles",
  "treasury", "science", "exploredRuinsCount", "connectedTiles", "defeatedEnemyCount", "vpBreakdown",
] as const satisfies readonly (keyof F4State & keyof EngineState)[]
export const F4_MODEL_AUXILIARY_KEYS = ["lastAction", "frozen", "history"] as const
/** モデルに対応する変数のない、エンジン内部専用の項目。 */
/** fog（M5a の霧の記憶）は F4 に対応する変数がないので落とすが、霧ありの設定（config.fogEnabled = true）の状態は射影せずに例外にする。 */
/** pendingRuinsChoices（M5c の遺跡報酬の選択待ち）も F4 に対応する変数がないので落とすが、選択フェーズ・選択待ちのある状態は例外にする。 */
export const F4_ENGINE_ONLY_KEYS = ["boardId", "board", "config", "nextSeq", "rngState", "nextUnitSeq", "fog", "pendingRuinsChoices"] as const
/** M4b で足した技術の項目。F4 には技術がないので、未取得・未解禁（空）であることだけを確かめて射影には含めない。 */
export const F4_M4B_STATE_KEYS = ["techs", "techFirstUnlockedTurn"] as const

const UNIT_FIELDS = [
  "owner", "pos", "hp", "mp", "actedThisTurn", "hasMovedThisTurn", "visitedThisTurn", "stationedAtTurnStart", "newlyRecruited",
] as const satisfies readonly (keyof F4Unit & keyof TurnUnit)[]
const MODEL_UNIT_KEYS = [...UNIT_FIELDS, "deployed"] as const
const ENGINE_UNIT_KEYS = [...UNIT_FIELDS, "id"] as const
const TILE_FIELDS = [
  "owner", "traffic", "hasRoad", "harvestedThisTurn", "ruinsExplored", "economicFacility", "scienceFacility", "defenseFacility",
] as const satisfies readonly (keyof F4Tile)[]
const ENGINE_TILE_KEYS = ["id", "terrain", "feature", "owner", "traffic", "hasRoad", "harvestedThisTurn", "ruinsExplored", "facilities"] as const
const VP_FIELDS = ["connectedTiles", "enclaveTiles", "treasury", "defeatedEnemies", "facilities", "science", "ruins", "total"] as const
const ENGINE_VP_KEYS = ["connectedTiles", "enclaveTiles", "treasury", "defeatedEnemies", "facilities", "science", "ruinsExplored", "techs", "total"] as const
const SUMMARY_KEYS = [
  "kind", "player", "unit", "fromTile", "toTile", "facility", "recruit", "crit", "dealt", "taken", "killed",
  "captured", "firstArrival", "stableConnected", "stableEnclave", "healed", "ruinsExplored", "defenseDestroyed",
] as const satisfies readonly (keyof F4Summary)[]
const PRE_KEYS = ["preAttacker", "preDefenderHp", "preTargetDefense"] as const

/** モデルの施設カテゴリ ⇔ TS の施設。 */
export const FACILITY_TO_MODEL: Readonly<Record<FacilityType, string>> = {
  Economic: "EconomicFacility",
  Science: "ScienceFacility",
  Defense: "DefenseFacility",
}
const FACILITY_FIELD: Readonly<Record<FacilityType, "economicFacility" | "scienceFacility" | "defenseFacility">> = {
  Economic: "economicFacility",
  Science: "scienceFacility",
  Defense: "defenseFacility",
}

// ---- 共通 ----

function requireExactKeys(keys: Iterable<string>, expected: readonly string[], where: string): void {
  const actual = [...keys]
  const missing = expected.filter((key) => !actual.includes(key))
  const unknown = actual.filter((key) => !expected.includes(key))
  if (missing.length > 0 || unknown.length > 0) {
    throw new F4ProjectionError(`${where}: 欠けている項目 [${missing.join(", ")}]、知らない項目 [${unknown.join(", ")}]`)
  }
}

const sortedNumbers = (values: readonly number[]): number[] => [...values].sort((a, b) => a - b)
const sortedStrings = (values: readonly string[]): string[] => [...values].sort()

export const diffF4 = (expected: unknown, actual: unknown): CanonicalDifference[] => diffCanonical(expected, actual)

// ---- モデル（ITF）側 ----

function int(value: ItfValue, where: string): number {
  const n = Number(asInt(value))
  if (!Number.isSafeInteger(n)) throw new F4ProjectionError(`${where}: 安全な整数ではありません`)
  return n
}
const tagOf = (value: ItfValue): string => asVariant(value).tag
const intSetOf = (value: ItfValue, where: string): number[] => sortedNumbers(asSet(value).map((t) => int(t, where)))

function modelUnitWithDeployed(value: ItfValue, where: string): F4Unit & { readonly deployed: boolean } {
  const fields = asRecord(value)
  requireExactKeys(fields.keys(), MODEL_UNIT_KEYS, where)
  const get = (key: (typeof MODEL_UNIT_KEYS)[number]): ItfValue => fields.get(key) as ItfValue
  return {
    owner: asStr(get("owner")),
    pos: int(get("pos"), `${where}.pos`),
    hp: int(get("hp"), `${where}.hp`),
    mp: int(get("mp"), `${where}.mp`),
    actedThisTurn: asBool(get("actedThisTurn")),
    hasMovedThisTurn: asBool(get("hasMovedThisTurn")),
    visitedThisTurn: intSetOf(get("visitedThisTurn"), `${where}.visitedThisTurn`),
    stationedAtTurnStart: int(get("stationedAtTurnStart"), `${where}.stationedAtTurnStart`),
    newlyRecruited: asBool(get("newlyRecruited")),
    deployed: asBool(get("deployed")),
  }
}

const withoutDeployed = ({ deployed: _deployed, ...unit }: F4Unit & { readonly deployed: boolean }): F4Unit => unit

/** 未配置の予備の初期値（formal initialF4Units の予備・BLANK_UNIT）。 */
const isBlankReserve = (u: F4Unit): boolean =>
  u.pos === OFF_BOARD && u.hp === 0 && u.mp === 0 && !u.actedThisTurn && !u.hasMovedThisTurn && u.visitedThisTurn.length === 0 &&
  u.stationedAtTurnStart === OFF_BOARD && !u.newlyRecruited

function modelUnits(value: ItfValue): Record<string, F4Unit> {
  const map = asStrMap(value)
  requireExactKeys(map.keys(), F4_UNIT_IDS, "units")
  const out: Record<string, F4Unit> = {}
  for (const id of F4_UNIT_IDS) {
    const unit = modelUnitWithDeployed(map.get(id) as ItfValue, `units.${id}`)
    if (unit.owner !== playerOf(id)) throw new F4ProjectionError(`units.${id}: 勢力 ${unit.owner} が部隊IDと一致しません`)
    if (unit.deployed) out[id] = withoutDeployed(unit)
    else if (!isBlankReserve(unit)) throw new F4ProjectionError(`units.${id}: 未配置なのに初期値ではありません: ${JSON.stringify(unit)}`)
  }
  return out
}

function modelOwner(value: ItfValue): string | null {
  const owner = asVariant(value)
  if (owner.tag === "None") return null
  if (owner.tag === "Some") return asStr(owner.value)
  throw new F4ProjectionError(`領有が None / Some ではありません: ${owner.tag}`)
}

function modelTile(value: ItfValue, where: string): F4Tile {
  const fields = asRecord(value)
  requireExactKeys(fields.keys(), TILE_FIELDS, where)
  const bool = (key: (typeof TILE_FIELDS)[number]): boolean => asBool(fields.get(key) as ItfValue)
  return {
    owner: modelOwner(fields.get("owner") as ItfValue),
    traffic: int(fields.get("traffic") as ItfValue, `${where}.traffic`),
    hasRoad: bool("hasRoad"),
    harvestedThisTurn: bool("harvestedThisTurn"),
    ruinsExplored: bool("ruinsExplored"),
    economicFacility: bool("economicFacility"),
    scienceFacility: bool("scienceFacility"),
    defenseFacility: bool("defenseFacility"),
  }
}

function modelTiles(value: ItfValue): Record<string, F4Tile> {
  const map = asIntMap(value)
  const expected = F4_BOARD.graph.tileIds.map(String)
  requireExactKeys([...map.keys()].map(String), expected, "tiles")
  return Object.fromEntries(expected.map((key) => [key, modelTile(map.get(BigInt(key)) as ItfValue, `tiles.${key}`)]))
}

function modelByPlayer<T>(value: ItfValue, where: string, decode: (v: ItfValue, at: string) => T): Record<string, T> {
  const map = asStrMap(value)
  requireExactKeys(map.keys(), PLAYER_IDS, where)
  return Object.fromEntries(PLAYER_IDS.map((p) => [p, decode(map.get(p) as ItfValue, `${where}.${p}`)]))
}

function modelVp(value: ItfValue): Record<string, F4Vp> | null {
  const { tag, value: payload } = asVariant(value)
  if (tag === "NoVp") return null
  if (tag !== "VpOf") throw new F4ProjectionError(`vpBreakdown が NoVp / VpOf ではありません: ${tag}`)
  return modelByPlayer(payload, "vpBreakdown", (v, at) => {
    const fields = asRecord(v)
    requireExactKeys(fields.keys(), VP_FIELDS, at)
    return Object.fromEntries(VP_FIELDS.map((f) => [f, int(fields.get(f) as ItfValue, `${at}.${f}`)])) as F4Vp
  })
}

function modelVariables(state: ItfState): ReadonlyMap<string, ItfValue> {
  const { values } = localVariables(state)
  requireExactKeys(values.keys(), [...F4_MODEL_STATE_KEYS, ...F4_MODEL_AUXILIARY_KEYS], "モデルの状態変数")
  return values
}

/** ITF の1状態の観測16変数を正規化表現にする。 */
export function decodeF4ModelState(state: ItfState): F4State {
  const values = modelVariables(state)
  const get = (key: (typeof F4_MODEL_STATE_KEYS)[number]): ItfValue => values.get(key) as ItfValue
  const ints = (key: "treasury" | "science" | "exploredRuinsCount" | "defeatedEnemyCount"): Record<string, number> =>
    modelByPlayer(get(key), key, int)
  return {
    turn: int(get("turn"), "turn"),
    activePlayer: asStr(get("activePlayer")),
    phase: tagOf(get("phase")),
    remainingSlots: int(get("remainingSlots"), "remainingSlots"),
    maxSlotsThisTurn: int(get("maxSlotsThisTurn"), "maxSlotsThisTurn"),
    status: tagOf(get("status")),
    winner: tagOf(get("winner")),
    victoryReason: tagOf(get("victoryReason")),
    units: modelUnits(get("units")),
    tiles: modelTiles(get("tiles")),
    treasury: ints("treasury"),
    science: ints("science"),
    exploredRuinsCount: ints("exploredRuinsCount"),
    connectedTiles: modelByPlayer(get("connectedTiles"), "connectedTiles", intSetOf),
    defeatedEnemyCount: ints("defeatedEnemyCount"),
    vpBreakdown: modelVp(get("vpBreakdown")),
  }
}

function lastActionFields(state: ItfState): ReadonlyMap<string, ItfValue> {
  const fields = asRecord(modelVariables(state).get("lastAction") as ItfValue)
  requireExactKeys(fields.keys(), [...SUMMARY_KEYS, ...PRE_KEYS], "lastAction")
  return fields
}

/** lastAction の要約部分。 */
export function decodeF4ModelSummary(state: ItfState): F4Summary {
  const fields = lastActionFields(state)
  const get = (key: (typeof SUMMARY_KEYS)[number]): ItfValue => fields.get(key) as ItfValue
  const tiles = (key: (typeof SUMMARY_KEYS)[number]): number[] => intSetOf(get(key), `lastAction.${key}`)
  return {
    kind: tagOf(get("kind")),
    player: asStr(get("player")),
    unit: asStr(get("unit")),
    fromTile: int(get("fromTile"), "lastAction.fromTile"),
    toTile: int(get("toTile"), "lastAction.toTile"),
    facility: tagOf(get("facility")),
    recruit: tagOf(get("recruit")),
    crit: asBool(get("crit")),
    dealt: int(get("dealt"), "lastAction.dealt"),
    taken: int(get("taken"), "lastAction.taken"),
    killed: asBool(get("killed")),
    captured: tiles("captured"),
    firstArrival: tiles("firstArrival"),
    stableConnected: tiles("stableConnected"),
    stableEnclave: tiles("stableEnclave"),
    healed: sortedStrings(asSet(get("healed")).map(asStr)),
    ruinsExplored: tiles("ruinsExplored"),
    defenseDestroyed: tiles("defenseDestroyed"),
  }
}

/** lastAction の攻撃前の写し。 */
export function decodeF4ModelPre(state: ItfState): F4Pre {
  const fields = lastActionFields(state)
  return {
    preAttacker: modelUnitWithDeployed(fields.get("preAttacker") as ItfValue, "lastAction.preAttacker"),
    preDefenderHp: int(fields.get("preDefenderHp") as ItfValue, "lastAction.preDefenderHp"),
    preTargetDefense: asBool(fields.get("preTargetDefense") as ItfValue),
  }
}

// ---- エンジン側 ----

function engineUnit(id: string, unit: TurnUnit): F4Unit {
  const where = `units.${id}`
  requireExactKeys(Object.keys(unit), ENGINE_UNIT_KEYS, where)
  if (unit.id !== id) throw new F4ProjectionError(`${where}: 部隊ID ${unit.id} が表のキーと一致しません`)
  if (unit.owner !== playerOf(id)) throw new F4ProjectionError(`${where}: 勢力 ${unit.owner} が部隊IDと一致しません`)
  return {
    owner: unit.owner,
    pos: unit.pos,
    hp: unit.hp,
    mp: unit.mp,
    actedThisTurn: unit.actedThisTurn,
    hasMovedThisTurn: unit.hasMovedThisTurn,
    visitedThisTurn: sortedNumbers(unit.visitedThisTurn),
    stationedAtTurnStart: unit.stationedAtTurnStart,
    newlyRecruited: unit.newlyRecruited,
  }
}

function engineTile(state: EngineState, key: string, tile: TileState): F4Tile {
  const where = `tiles.${key}`
  requireExactKeys(Object.keys(tile), ENGINE_TILE_KEYS, where)
  if (String(tile.id) !== key) throw new F4ProjectionError(`${where}: タイルID ${tile.id} が表のキーと一致しません`)
  const { graph } = state.board
  if (!graph.hasTile(tile.id) || graph.getTerrain(tile.id) !== tile.terrain || graph.getLandFeature(tile.id) !== tile.feature) {
    throw new F4ProjectionError(`${where}: 地形 ${tile.terrain}・特徴 ${tile.feature} が盤面と一致しません`)
  }
  if (new Set(tile.facilities).size !== tile.facilities.length) throw new F4ProjectionError(`${where}: 施設が重複しています: ${tile.facilities.join(", ")}`)
  const has = (kind: FacilityType): boolean => tile.facilities.includes(kind)
  for (const kind of tile.facilities) {
    if (!(kind in FACILITY_FIELD)) throw new F4ProjectionError(`${where}: 知らない施設です: ${String(kind)}`)
  }
  return {
    owner: tile.owner,
    traffic: tile.traffic,
    hasRoad: tile.hasRoad,
    harvestedThisTurn: tile.harvestedThisTurn,
    ruinsExplored: tile.ruinsExplored,
    economicFacility: has("Economic"),
    scienceFacility: has("Science"),
    defenseFacility: has("Defense"),
  }
}

function engineByPlayer<T, U>(table: Readonly<Record<string, T>>, where: string, f: (value: T) => U): Record<string, U> {
  requireExactKeys(Object.keys(table), PLAYER_IDS, where)
  return Object.fromEntries(PLAYER_IDS.map((p) => [p, f(table[p] as T)]))
}

function engineVp(state: EngineState): Record<string, F4Vp> | null {
  if (state.vpBreakdown === null) return null
  return engineByPlayer(state.vpBreakdown, "vpBreakdown", (r: VpBreakdown) => {
    requireExactKeys(Object.keys(r), ENGINE_VP_KEYS, "vpBreakdown.*")
    return {
      connectedTiles: r.connectedTiles, enclaveTiles: r.enclaveTiles, treasury: r.treasury, defeatedEnemies: r.defeatedEnemies,
      facilities: r.facilities, science: r.science, ruins: r.ruinsExplored, total: r.total,
    }
  })
}

function engineReason(reason: VictoryReason): string {
  const mapped = VICTORY_REASON_TO_MODEL[reason]
  if (mapped === undefined) throw new F4ProjectionError(`知らない勝敗理由です: ${String(reason)}`)
  return mapped
}

/** エンジンの状態を、モデルの観測16変数と同じ正規化表現にする。 */
export function projectF4EngineState(state: EngineState): F4State {
  requireExactKeys(Object.keys(state), [...F4_MODEL_STATE_KEYS, ...F4_ENGINE_ONLY_KEYS, ...F4_M4B_STATE_KEYS], "EngineState")
  if (state.config.fogEnabled) {
    throw new F4ProjectionError("EngineState.config.fogEnabled: 霧ありの状態は M4b 以前の形式モデルに写せない（M4B_RULE_CONFIG などの霧なし設定で照合する）")
  }
  if (state.phase === "RuinsRewardChoice" || state.pendingRuinsChoices.length > 0) {
    throw new F4ProjectionError("EngineState.phase: 遺跡報酬の選択フェーズ（RuinsRewardChoice、M5c）は F4 の形式モデルにない不正状態（ruinsChoiceEnabled = false の設定で照合する）")
  }
  if (Object.values(state.techs).some((owned) => owned.length > 0) || Object.values(state.techFirstUnlockedTurn).some((t) => t !== null)) {
    throw new F4ProjectionError("EngineState.techs: F4 に技術はないが、取得・解禁の記録がある")
  }
  const ids = Object.keys(state.units)
  const outside = ids.filter((id) => !(F4_UNIT_IDS as readonly string[]).includes(id))
  if (outside.length > 0) throw new F4ProjectionError(`EngineState.units: 形式モデルの部隊 ID 枠の外の部隊があります: ${outside.join(", ")}`)
  for (const p of PLAYER_IDS) {
    const deployed = ids.filter((id) => playerOf(id) === p).length
    if (state.nextUnitSeq[p] !== deployed) {
      throw new F4ProjectionError(`EngineState.nextUnitSeq.${p} = ${state.nextUnitSeq[p]} が配置済みの部隊数 ${deployed} と一致しません`)
    }
  }
  const expectedTiles = state.board.graph.tileIds.map(String)
  requireExactKeys(Object.keys(state.tiles), expectedTiles, "EngineState.tiles")
  return {
    turn: state.turn,
    activePlayer: state.activePlayer,
    phase: state.phase,
    remainingSlots: state.remainingSlots,
    maxSlotsThisTurn: state.maxSlotsThisTurn,
    status: state.status,
    winner: state.winner,
    victoryReason: engineReason(state.victoryReason),
    units: Object.fromEntries(F4_UNIT_IDS.filter((id) => ids.includes(id)).map((id) => [id, engineUnit(id, state.units[id] as TurnUnit)])),
    tiles: Object.fromEntries(expectedTiles.map((key) => [key, engineTile(state, key, state.tiles[Number(key)] as TileState)])),
    treasury: engineByPlayer(state.treasury, "treasury", (n) => n),
    science: engineByPlayer(state.science, "science", (n) => n),
    exploredRuinsCount: engineByPlayer(state.exploredRuinsCount, "exploredRuinsCount", (n) => n),
    connectedTiles: engineByPlayer(state.connectedTiles, "connectedTiles", sortedNumbers),
    defeatedEnemyCount: engineByPlayer(state.defeatedEnemyCount, "defeatedEnemyCount", (n) => n),
    vpBreakdown: engineVp(state),
  }
}

/** formal の NO_UNIT。 */
export const NO_UNIT = "-"
const blankSummary = (kind: string, player: string): F4Summary => ({
  kind, player, unit: NO_UNIT, fromTile: OFF_BOARD, toTile: OFF_BOARD, facility: "NoFacility", recruit: "NoRecruit", crit: false,
  dealt: 0, taken: 0, killed: false, captured: [], firstArrival: [], stableConnected: [], stableEnclave: [], healed: [],
  ruinsExplored: [], defenseDestroyed: [],
})

function single<T>(items: readonly T[], what: string): T {
  if (items.length !== 1) throw new F4ProjectionError(`${what} のイベントが ${items.length} 件です`)
  return items[0] as T
}

/**
 * エンジンの1操作のイベントから、モデルの lastAction と同じ要約を組み立てる。
 * before は操作前の状態（init では undefined）。攻撃前の位置はイベントに無いので before から取る。
 */
export function projectF4EngineSummary(
  action: F4ModelAction,
  before: EngineState | undefined,
  events: readonly GameEvent[],
): F4Summary {
  const player = before?.activePlayer ?? "A"
  switch (action) {
    case "init":
      return blankSummary("NoAction", player)
    case "stayFinished":
      if (events.length > 0) throw new F4ProjectionError(`決着後の操作でイベントが ${events.length} 件出ました`)
      return blankSummary("StayFinishedAction", player)
    case "StepMove": {
      const stepped = single(eventsOfKind(events, "UnitStepped"), "UnitStepped")
      return { ...blankSummary("StepMoveAction", player), unit: stepped.unitId, fromTile: stepped.from, toTile: stepped.to }
    }
    case "MeleeAttack": {
      const combat = single(eventsOfKind(events, "MeleeCombatResolved"), "MeleeCombatResolved")
      if (before === undefined) throw new F4ProjectionError("攻撃の前の状態がありません")
      return {
        ...blankSummary("MeleeAttackAction", player),
        unit: combat.attackerId,
        fromTile: (before.units[combat.attackerId] as TurnUnit).pos,
        toTile: combat.targetTile,
        crit: combat.isCritical ?? false,
        dealt: combat.attackerDamageDealt,
        taken: combat.defenderCounterDamage,
        killed: combat.defenderDied,
      }
    }
    case "BuildFacility": {
      const built = single(eventsOfKind(events, "FacilityBuilt"), "FacilityBuilt")
      return {
        ...blankSummary("BuildFacilityAction", player),
        unit: built.unitId, fromTile: built.tileId, toTile: built.tileId, facility: FACILITY_TO_MODEL[built.facility],
      }
    }
    case "Recruit": {
      const placed = eventsOfKind(events, "UnitRecruited")
      const misfired = eventsOfKind(events, "RecruitMisfired")
      if (placed.length + misfired.length !== 1) {
        throw new F4ProjectionError(`徴兵のイベントが出現 ${placed.length} 件・不発 ${misfired.length} 件です`)
      }
      const p = placed[0]
      return p === undefined
        ? { ...blankSummary("RecruitAction", player), recruit: "RecruitMisfired" }
        : { ...blankSummary("RecruitAction", player), unit: p.unitId, toTile: p.tileId, recruit: "RecruitPlaced" }
    }
    case "EndPlayerTurn": {
      single(eventsOfKind(events, "PlayerTurnEnded"), "PlayerTurnEnded")
      const stable = eventsOfKind(events, "StableProductionCollected")
      if (stable.length > 1) throw new F4ProjectionError(`StableProductionCollected のイベントが ${stable.length} 件です`)
      return {
        ...blankSummary("EndPlayerTurnAction", player),
        captured: sortedNumbers(eventsOfKind(events, "TilesCapturedAtTurnEnd").map((e) => e.tileId)),
        firstArrival: sortedNumbers(eventsOfKind(events, "FirstArrivalIncomeGranted").map((e) => e.tileId)),
        stableConnected: sortedNumbers(stable[0]?.connectedTileIds ?? []),
        stableEnclave: sortedNumbers(stable[0]?.enclaveTileIds ?? []),
        healed: sortedStrings(eventsOfKind(events, "UnitAutoHealed").map((e) => e.unitId)),
        ruinsExplored: sortedNumbers(eventsOfKind(events, "RuinsExplored").map((e) => e.tileId)),
        defenseDestroyed: sortedNumbers(eventsOfKind(events, "FacilityDestroyed").filter((e) => e.facility === "Defense").map((e) => e.tileId)),
      }
    }
  }
}
