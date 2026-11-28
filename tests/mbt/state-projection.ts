// v0.3（逐次ターン）の TSエンジンの状態・イベントと、f1_turn_movement の ITF 状態を、同じ正規化表現へ写す。
//
// 差異を丸めない・隠さないための約束（ダミー除外ゼロ）:
// - モデルの状態変数8つ（turn・activePlayer・phase・remainingSlots・status・winner・units・tiles）を1対1で写し、
//   部隊の8項目とタイルの3項目もすべて比べる。比べない変数は MODEL_AUXILIARY_KEYS の検査用3変数だけ。
// - エンジン側で落とすのは ENGINE_ONLY_KEYS（盤面・設定・イベント通し番号など）だけ。知らない項目が増えたら例外にする。
//   勝敗理由・部隊ID・タイルID・地形は落とす前に、ほかの項目と食い違っていないかを確かめる。
// - 消滅した部隊の位置・HPも生の値のまま写す（-1・0 に整えない）。
// - 集合にあたる visitedThisTurn は並べ替えるだけで、重複を取り除かない。
import type { EngineState } from "../../src/core/engine.ts"
import type { GameEvent } from "../../src/core/events.ts"
import { eventsOfKind } from "../../src/core/events.ts"
import type { TileState, TurnUnit } from "../../src/core/types.ts"
import { OFF_BOARD, UNIT_IDS, playerOf } from "../../src/core/types.ts"
import { evaluateCapitalFall } from "../../src/core/victory.ts"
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
export type CanonicalTile = { readonly owner: string | null; readonly traffic: number; readonly hasRoad: boolean }

export type CanonicalState = {
  readonly turn: number
  readonly activePlayer: string
  readonly phase: string
  readonly remainingSlots: number
  readonly status: string
  readonly winner: string
  readonly units: Readonly<Record<string, CanonicalUnit>>
  readonly tiles: Readonly<Record<string, CanonicalTile>>
}

/** lastAction の遷移前の写し（pre*）。 */
export type CanonicalPre = Pick<CanonicalState, "turn" | "activePlayer" | "remainingSlots" | "units" | "tiles">

/** 1ステップの要約（lastAction のうち遷移前の写しを除いたもの）。 */
export type CanonicalSummary = {
  readonly kind: string
  readonly player: string
  readonly unit: string
  readonly fromTile: number
  readonly toTile: number
  readonly dealt: number
  readonly taken: number
  readonly killed: boolean
}

export type CanonicalDifference = { readonly path: string; readonly expected: unknown; readonly actual: unknown }

/** モデルの操作名（mbt::actionTaken）。init は初期状態。 */
export type ModelAction = "init" | "StepMove" | "MeleeAttack" | "EndPlayerTurn" | "stayFinished"

/** formal/f1_turn_movement.qnt の状態変数。 */
export const MODEL_STATE_KEYS = [
  "turn",
  "activePlayer",
  "phase",
  "remainingSlots",
  "status",
  "winner",
  "units",
  "tiles",
] as const satisfies readonly (keyof CanonicalState & keyof EngineState)[]

/** 検査用の補助変数。lastAction は要約と遷移前の写しとして別に比べる。 */
export const MODEL_AUXILIARY_KEYS = ["lastAction", "frozen", "postFinishSteps"] as const

/**
 * F1 に対応する変数のない、エンジン内部専用の項目。
 * treasury・connectedTiles・defeatedEnemyCount・vpBreakdown は M3 の経済・補給の項目で、F1 モデルには無い。
 * F0（M3-T03）で照合するまでは比べない（整合は tests/unit/helpers/core-play.ts の不変条件で確かめる）。
 */
export const ENGINE_ONLY_KEYS = [
  "boardId",
  "board",
  "config",
  "victoryReason",
  "nextSeq",
  "treasury",
  "connectedTiles",
  "defeatedEnemyCount",
  "vpBreakdown",
] as const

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
const ENGINE_UNIT_KEYS = [...UNIT_FIELDS, "id"] as const

export const TILE_FIELDS = ["owner", "traffic", "hasRoad"] as const satisfies readonly (keyof CanonicalTile & keyof TileState)[]
// harvestedThisTurn は M3 の収穫フラグ。F1 モデルには無いのでエンジン専用として落とす。
const ENGINE_TILE_KEYS = [...TILE_FIELDS, "id", "terrain", "harvestedThisTurn"] as const

const SUMMARY_KEYS = ["kind", "player", "unit", "fromTile", "toTile", "dealt", "taken", "killed"] as const
const PRE_KEYS = ["preTurn", "preActivePlayer", "preRemainingSlots", "preUnits", "preTiles"] as const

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
    visitedThisTurn: sortedNumbers(asSet(get("visitedThisTurn")).map((t) => int(t, `${where}.visitedThisTurn`))),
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
  }
}

function modelUnits(value: ItfValue, where: string): Record<string, CanonicalUnit> {
  const entries = [...asStrMap(value)].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return Object.fromEntries(entries.map(([id, unit]) => [id, modelUnit(unit, `${where}.${id}`)]))
}

function modelTiles(value: ItfValue, where: string): Record<string, CanonicalTile> {
  const entries = [...asIntMap(value)].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return Object.fromEntries(entries.map(([id, tile]) => [String(id), modelTile(tile, `${where}.${id}`)]))
}

function modelVariables(state: ItfState): ReadonlyMap<string, ItfValue> {
  const { values } = localVariables(state)
  requireExactKeys(values.keys(), [...MODEL_STATE_KEYS, ...MODEL_AUXILIARY_KEYS], "モデルの状態変数")
  return values
}

/** ITF の1状態の、状態変数8つを正規化表現にする。 */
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
    units: modelUnits(get("units"), "units"),
    tiles: modelTiles(get("tiles"), "tiles"),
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
  }
}

// ---- エンジン側 ----

/** F1 の時間切れ（D-12 の暫定決着）。M3 では 10T の正式 VP 決着に置き換わった。 */
export const F1_TIME_UP = "TimeUp"

/**
 * エンジンの勝敗を F1 の winner へ写す。勝者と勝敗理由の組み合わせが食い違えば射影できない。
 * 状態そのものの正しさ（首都の領有と決着の一致、決着の時点など）は射影では判定せず、F1 との差分として検出する。
 * - NoWinner ⇔ None、CapitalFall は WinnerA / WinnerB。
 * - VpVictory（WinnerA / WinnerB）は M3 の 10T 正式決着なので F1 の TimeUp に写す。
 * - Draw は理由 Draw。両首都が陥落していれば F1 の Draw（D-06）、そうでなければ VP 完全同点の 10T 決着なので TimeUp。
 * - EconomicVictory は F1 に無いので射影できない（再生では起きない設定にする: replay-runner の F1_RULE_OVERRIDES）。
 */
function f1Winner(state: EngineState): string {
  const { winner, victoryReason } = state
  const fail = (): never => {
    throw new ProjectionError(`勝敗理由 ${victoryReason} が勝者 ${winner} と一致しないか、F1 に対応する決着がありません`)
  }
  switch (victoryReason) {
    case "None":
      return winner === "NoWinner" ? winner : fail()
    case "CapitalFall":
      return winner === "WinnerA" || winner === "WinnerB" ? winner : fail()
    case "VpVictory":
      return winner === "WinnerA" || winner === "WinnerB" ? F1_TIME_UP : fail()
    case "Draw": {
      if (winner !== "Draw") return fail()
      return evaluateCapitalFall(state.tiles, state.board.capitals).winner === "Draw" ? winner : F1_TIME_UP
    }
    case "EconomicVictory":
      return fail()
  }
}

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
  return { owner: tile.owner, traffic: tile.traffic, hasRoad: tile.hasRoad }
}

/** エンジンの状態を、モデルの状態変数8つと同じ正規化表現にする。 */
export function projectEngineState(state: EngineState): CanonicalState {
  requireExactKeys(Object.keys(state), [...MODEL_STATE_KEYS, ...ENGINE_ONLY_KEYS], "EngineState")
  requireExactKeys(Object.keys(state.units), UNIT_IDS, "EngineState.units")
  const expectedTiles = state.board.graph.tileIds.map(String)
  requireExactKeys(Object.keys(state.tiles), expectedTiles, "EngineState.tiles")
  const winner = f1Winner(state)
  return {
    turn: state.turn,
    activePlayer: state.activePlayer,
    phase: state.phase,
    remainingSlots: state.remainingSlots,
    status: state.status,
    winner,
    units: Object.fromEntries(UNIT_IDS.map((id) => [id, engineUnit(id, state.units[id])])),
    tiles: Object.fromEntries(
      expectedTiles.map((key) => [key, engineTile(state, key, state.tiles[Number(key)] as TileState)]),
    ),
  }
}

const NO_UNIT = "-"
const blankSummary = (kind: string, player: string): CanonicalSummary => ({
  kind, player, unit: NO_UNIT, fromTile: OFF_BOARD, toTile: OFF_BOARD, dealt: 0, taken: 0, killed: false,
})

function single<T>(items: readonly T[], what: string): T {
  if (items.length !== 1) throw new ProjectionError(`${what} のイベントが ${items.length} 件です`)
  return items[0] as T
}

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
    case "EndPlayerTurn":
      single(eventsOfKind(events, "PlayerTurnEnded"), "PlayerTurnEnded")
      return blankSummary("EndPlayerTurnAction", player)
    case "stayFinished":
      if (events.length > 0) throw new ProjectionError(`決着後の操作でイベントが ${events.length} 件出ました`)
      return blankSummary("StayFinishedAction", player)
    case "StepMove": {
      const stepped = single(eventsOfKind(events, "UnitStepped"), "UnitStepped")
      return { ...blankSummary("StepMoveAction", player), unit: stepped.unitId, fromTile: stepped.from, toTile: stepped.to }
    }
    case "MeleeAttack": {
      const combat = single(eventsOfKind(events, "MeleeCombatResolved"), "MeleeCombatResolved")
      if (before === undefined) throw new ProjectionError("攻撃の前の状態がありません")
      return {
        kind: "MeleeAttackAction",
        player,
        unit: combat.attackerId,
        fromTile: before.units[combat.attackerId].pos,
        toTile: combat.targetTile,
        dealt: combat.attackerDamageDealt,
        taken: combat.defenderCounterDamage,
        killed: combat.defenderDied,
      }
    }
  }
}
