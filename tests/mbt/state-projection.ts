// TSエンジンの状態とイベント要約、F1 の ITF の状態を、同じ正規化表現へ写す。
//
// 差異を丸めない・隠さないための約束:
// - エンジン側で落とすのは context と nextSeq だけ。知らない項目が増えたら例外にする。
// - 位置・HP・予約は生の値のまま写す（消滅した部隊を -1・0 に整えない）。
// - 集合にあたる配列は並べ替えるだけで、重複を取り除かない。
// - モデル側で比べない変数は MODEL_AUXILIARY_KEYS に列挙したものだけ。知らない変数は例外にする。
import type { EngineState } from "../../src/core/engine.ts"
import { createEmptySlotSummary, eventsOfKind } from "../../src/core/events.ts"
import type { GameEvent, SlotStepSummary } from "../../src/core/events.ts"
import { UNIT_IDS } from "../../src/core/types.ts"
import type { GameState, MoveIntent, SlotCommand, TileState, UnitState } from "../../src/core/types.ts"
import {
  asBool,
  asInt,
  asIntMap,
  asList,
  asRecord,
  asSet,
  asStr,
  asStrMap,
  asVariant,
  localVariables,
} from "./itf-parser.ts"
import type { ItfState, ItfValue } from "./itf-parser.ts"

export class ProjectionError extends Error {
  override readonly name = "ProjectionError"
}

// ---- 正規化表現（JSON にそのまま書ける値だけで組み立てる） ----

export type CanonicalCommand =
  | { readonly type: "NoCommand" }
  | { readonly type: "Move"; readonly unit: string; readonly path: readonly number[] }
export type CanonicalUnit = { readonly owner: string; readonly pos: number; readonly hp: number }
export type CanonicalTile = { readonly owner: string | null; readonly traffic: number; readonly hasRoad: boolean }
export type CanonicalSkip = { readonly unit: string; readonly reason: string }
export type CanonicalMove = {
  readonly unit: string
  readonly owner: string
  readonly start: number
  readonly path: readonly number[]
  readonly dst: number
}

export type CanonicalModelState = {
  readonly turn: number
  readonly phase: string
  readonly slot: number
  readonly status: string
  readonly winner: string
  readonly units: Readonly<Record<string, CanonicalUnit>>
  readonly tiles: Readonly<Record<string, CanonicalTile>>
  readonly plots: Readonly<Record<string, readonly CanonicalCommand[]>>
  readonly actedThisTurn: readonly string[]
}

export type CanonicalSlotSummary = {
  readonly slot: number
  readonly lastCommands: Readonly<Record<string, CanonicalCommand>>
  readonly lastPreSlotUnits: Readonly<Record<string, CanonicalUnit>>
  readonly lastPreSlotOwners: Readonly<Record<string, string | null>>
  readonly lastPreSlotTraffic: Readonly<Record<string, number>>
  readonly lastPreSlotActed: readonly string[]
  readonly skippedCommands: readonly CanonicalSkip[]
  readonly sameDestConflicts: readonly string[]
  readonly headOnConflicts: readonly string[]
  readonly mutualKills: readonly string[]
  readonly meleeCount: number
  readonly dependentMovesSucceeded: readonly string[]
  readonly dependentMovesFailedToMelee: readonly string[]
  readonly d11BlockedCount: number
  readonly d13SecondCombatOccurred: boolean
  readonly settledMoves: readonly CanonicalMove[]
}

/** GameState の全項目。項目が増減すると型エラーになる。 */
const MODEL_STATE_FIELDS: Readonly<Record<keyof GameState, true>> = {
  turn: true,
  phase: true,
  slot: true,
  status: true,
  winner: true,
  units: true,
  tiles: true,
  plots: true,
  actedThisTurn: true,
}
export const MODEL_STATE_KEYS = Object.keys(MODEL_STATE_FIELDS) as readonly (keyof GameState)[]

/** F1 に対応する変数のない、エンジン内部専用の項目。 */
const ENGINE_ONLY_KEYS = ["context", "nextSeq"] as const

/** 検査用の補助変数（T01 §9 #9）。lastStepEvents は要約として別に比べる。 */
const MODEL_AUXILIARY_KEYS = ["lastStepEvents", "movedThisTurn", "frozen", "postFinishSteps"] as const

const SUMMARY_FIELDS: Readonly<Record<keyof SlotStepSummary, true>> = {
  slot: true,
  lastCommands: true,
  lastPreSlotUnits: true,
  lastPreSlotOwners: true,
  lastPreSlotTraffic: true,
  lastPreSlotActed: true,
  skippedCommands: true,
  sameDestConflicts: true,
  headOnConflicts: true,
  mutualKills: true,
  meleeCount: true,
  dependentMovesSucceeded: true,
  dependentMovesFailedToMelee: true,
  d11BlockedCount: true,
  d13SecondCombatOccurred: true,
  settledMoves: true,
}
const SUMMARY_KEYS = Object.keys(SUMMARY_FIELDS)

// ---- 共通 ----

function requireExactKeys(keys: Iterable<string>, expected: readonly string[], where: string): void {
  const actual = [...keys]
  const unknown = actual.filter((key) => !expected.includes(key))
  const missing = expected.filter((key) => !actual.includes(key))
  if (unknown.length > 0) throw new ProjectionError(`${where}: 比較対象にない項目があります: ${unknown.join(", ")}`)
  if (missing.length > 0) throw new ProjectionError(`${where}: 項目がありません: ${missing.join(", ")}`)
}

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)
/** 並べ替えるだけで、重複は残す。 */
const sortedIds = (ids: readonly string[]): string[] => [...ids].sort(compareText)
const sortedByJson = <T>(items: readonly T[]): T[] =>
  [...items].sort((a, b) => compareText(JSON.stringify(a), JSON.stringify(b)))
const mapRecord = <T, U>(record: Readonly<Record<string, T>>, fn: (value: T, key: string) => U): Record<string, U> =>
  Object.fromEntries(Object.entries(record).map(([key, value]) => [key, fn(value, key)]))

// ---- エンジン → 正規化表現 ----

function projectUnit(unit: UnitState, key: string): CanonicalUnit {
  requireExactKeys(Object.keys(unit), ["id", "owner", "pos", "hp"], `units.${key}`)
  if (unit.id !== key) throw new ProjectionError(`units.${key}: 部隊のIDが ${unit.id} になっています`)
  return { owner: unit.owner, pos: unit.pos, hp: unit.hp }
}

function projectTile(tile: TileState, key: string): CanonicalTile {
  requireExactKeys(Object.keys(tile), ["owner", "traffic", "hasRoad"], `tiles.${key}`)
  return { owner: tile.owner, traffic: tile.traffic, hasRoad: tile.hasRoad }
}

function projectCommand(command: SlotCommand): CanonicalCommand {
  switch (command.type) {
    case "NoCommand":
      requireExactKeys(Object.keys(command), ["type"], "NoCommand")
      return { type: "NoCommand" }
    case "Move":
      requireExactKeys(Object.keys(command), ["type", "unitId", "path"], "Move")
      return { type: "Move", unit: command.unitId, path: [...command.path] }
    default:
      throw new ProjectionError(`未知のコマンドです: ${JSON.stringify(command)}`)
  }
}

function projectMove(move: MoveIntent): CanonicalMove {
  requireExactKeys(Object.keys(move), ["unitId", "owner", "start", "path", "dst"], "settledMoves")
  return { unit: move.unitId, owner: move.owner, start: move.start, path: [...move.path], dst: move.dst }
}

/** EngineState を F1 の状態変数9項目へ写す。 */
export function projectEngineStateToModel(state: EngineState): CanonicalModelState {
  requireExactKeys(Object.keys(state), [...MODEL_STATE_KEYS, ...ENGINE_ONLY_KEYS], "EngineState")
  return {
    turn: state.turn,
    phase: state.phase,
    slot: state.slot,
    status: state.status,
    winner: state.winner,
    units: mapRecord(state.units, projectUnit),
    tiles: mapRecord(state.tiles, projectTile),
    plots: mapRecord(state.plots, (commands) => commands.map(projectCommand)),
    actedThisTurn: sortedIds(state.actedThisTurn),
  }
}

/**
 * 1操作で起きたイベントから、枠の要約を写す。
 * 枠の解決でない操作は、F1 の emptyEvents にあたる slot 0 の要約になる（stateAfter の写しを持つ）。
 */
export function projectSlotSummary(events: readonly GameEvent[], stateAfter: EngineState): CanonicalSlotSummary {
  const resolved = eventsOfKind(events, "SlotResolved")
  if (resolved.length > 1) throw new ProjectionError(`1操作に SlotResolved が ${resolved.length} 件あります`)
  const summary: SlotStepSummary = resolved[0]?.summary ?? createEmptySlotSummary(stateAfter)
  requireExactKeys(Object.keys(summary), SUMMARY_KEYS, "SlotStepSummary")
  return {
    slot: summary.slot,
    lastCommands: mapRecord(summary.lastCommands, projectCommand),
    lastPreSlotUnits: mapRecord(summary.lastPreSlotUnits, projectUnit),
    lastPreSlotOwners: { ...summary.lastPreSlotOwners },
    lastPreSlotTraffic: { ...summary.lastPreSlotTraffic },
    lastPreSlotActed: sortedIds(summary.lastPreSlotActed),
    skippedCommands: sortedByJson(
      summary.skippedCommands.map((skip) => {
        requireExactKeys(Object.keys(skip), ["unitId", "reason"], "skippedCommands")
        return { unit: skip.unitId, reason: skip.reason }
      }),
    ),
    sameDestConflicts: sortedIds(summary.sameDestConflicts),
    headOnConflicts: sortedIds(summary.headOnConflicts),
    mutualKills: sortedIds(summary.mutualKills),
    meleeCount: summary.meleeCount,
    dependentMovesSucceeded: sortedIds(summary.dependentMovesSucceeded),
    dependentMovesFailedToMelee: sortedIds(summary.dependentMovesFailedToMelee),
    d11BlockedCount: summary.d11BlockedCount,
    d13SecondCombatOccurred: summary.d13SecondCombatOccurred,
    settledMoves: sortedByJson(summary.settledMoves.map(projectMove)),
  }
}

// ---- ITF → 正規化表現 ----

function decodeNumber(value: ItfValue): number {
  const result = Number(asInt(value))
  if (!Number.isSafeInteger(result)) throw new ProjectionError(`安全な整数ではありません: ${asInt(value)}`)
  return result
}

/** 引数のない variant の名前。 */
function decodeTag(value: ItfValue): string {
  const { tag, value: payload } = asVariant(value)
  if (payload.kind !== "tup" || payload.items.length > 0) throw new ProjectionError(`${tag} に引数があります`)
  return tag
}

function decodeRecord(value: ItfValue, keys: readonly string[], where: string): (key: string) => ItfValue {
  const fields = asRecord(value)
  requireExactKeys(fields.keys(), keys, where)
  return (key) => fields.get(key) as ItfValue
}

function decodeSet<T>(value: ItfValue, decode: (item: ItfValue) => T): T[] {
  const items = sortedByJson(asSet(value).map(decode))
  const keys = items.map((item) => JSON.stringify(item))
  if (new Set(keys).size !== keys.length) throw new ProjectionError(`集合の要素が重複しています: ${keys.join(", ")}`)
  return items
}

const decodeIds = (value: ItfValue): string[] => decodeSet(value, asStr)
const decodePath = (value: ItfValue): number[] => asList(value).map(decodeNumber)
const decodeByPlayer = <T>(value: ItfValue, decode: (item: ItfValue) => T): Record<string, T> =>
  Object.fromEntries([...asStrMap(value)].map(([key, item]) => [key, decode(item)]))
const decodeByTile = <T>(value: ItfValue, decode: (item: ItfValue) => T): Record<string, T> =>
  Object.fromEntries([...asIntMap(value)].map(([key, item]) => [String(key), decode(item)]))

function decodeOwner(value: ItfValue): string | null {
  const variant = asVariant(value)
  if (variant.tag === "Some") return asStr(variant.value)
  if (variant.tag !== "None") throw new ProjectionError(`Owner ではありません: ${variant.tag}`)
  decodeTag(value)
  return null
}

function decodeUnit(value: ItfValue): CanonicalUnit {
  const get = decodeRecord(value, ["owner", "pos", "hp"], "units")
  return { owner: asStr(get("owner")), pos: decodeNumber(get("pos")), hp: decodeNumber(get("hp")) }
}

function decodeTile(value: ItfValue): CanonicalTile {
  const get = decodeRecord(value, ["owner", "traffic", "hasRoad"], "tiles")
  return { owner: decodeOwner(get("owner")), traffic: decodeNumber(get("traffic")), hasRoad: asBool(get("hasRoad")) }
}

export function decodeModelCommand(value: ItfValue): CanonicalCommand {
  const variant = asVariant(value)
  if (variant.tag === "Move") {
    const get = decodeRecord(variant.value, ["unit", "path"], "Move")
    return { type: "Move", unit: asStr(get("unit")), path: decodePath(get("path")) }
  }
  if (variant.tag !== "NoCommand") throw new ProjectionError(`未知のコマンドです: ${variant.tag}`)
  decodeTag(value)
  return { type: "NoCommand" }
}

function decodeMove(value: ItfValue): CanonicalMove {
  const get = decodeRecord(value, ["unit", "owner", "start", "path", "dst"], "settledMoves")
  return {
    unit: asStr(get("unit")),
    owner: asStr(get("owner")),
    start: decodeNumber(get("start")),
    path: decodePath(get("path")),
    dst: decodeNumber(get("dst")),
  }
}

function decodeSkip(value: ItfValue): CanonicalSkip {
  const get = decodeRecord(value, ["unit", "reason"], "skippedCommands")
  return { unit: asStr(get("unit")), reason: decodeTag(get("reason")) }
}

/** 状態変数を末尾の名前で引く。比べる変数と補助変数がちょうど揃っていることを確かめる。 */
function modelVariables(state: ItfState): (key: string) => ItfValue {
  const { values } = localVariables(state)
  requireExactKeys(values.keys(), [...MODEL_STATE_KEYS, ...MODEL_AUXILIARY_KEYS], "ITF の状態変数")
  return (key) => values.get(key) as ItfValue
}

export function decodeModelState(state: ItfState): CanonicalModelState {
  const get = modelVariables(state)
  return {
    turn: decodeNumber(get("turn")),
    phase: decodeTag(get("phase")),
    slot: decodeNumber(get("slot")),
    status: decodeTag(get("status")),
    winner: decodeTag(get("winner")),
    units: decodeByPlayer(get("units"), decodeUnit),
    tiles: decodeByTile(get("tiles"), decodeTile),
    plots: decodeByPlayer(get("plots"), (list) => asList(list).map(decodeModelCommand)),
    actedThisTurn: decodeIds(get("actedThisTurn")),
  }
}

export type DecodedSummary = {
  readonly summary: CanonicalSlotSummary
  /** 比較から除いた、Apalache のダミー部隊の失効。 */
  readonly excludedDummySkips: readonly CanonicalSkip[]
}

/**
 * Apalache が NoCommand の枠を符号化するときに混ぜる、実在しない部隊の名前（T02b の申し送り）。
 * match の Move 側が、選ばれない枝のダミー値で評価されて失効の集合に残る。
 */
const APALACHE_DUMMY_UNIT = "None"

/**
 * 除くのは、Apalache の反例（mbt 情報なし）の枠の解決で、NoCommand の勢力の数まで現れる "None" だけ。
 * それ以外（実在する部隊、別の未知の名前、--mbt トレース、数が合わないもの）は残して不一致にする。
 */
function splitDummySkips(
  state: ItfState,
  slot: number,
  lastCommands: Readonly<Record<string, CanonicalCommand>>,
  skips: readonly CanonicalSkip[],
): { kept: readonly CanonicalSkip[]; excluded: readonly CanonicalSkip[] } {
  const isDummy = (skip: CanonicalSkip): boolean =>
    skip.unit === APALACHE_DUMMY_UNIT && !UNIT_IDS.some((id) => id === skip.unit)
  const excluded = skips.filter(isDummy)
  const noCommands = Object.values(lastCommands).filter((command) => command.type === "NoCommand").length
  const isKnownArtifact = state.mbt === undefined && slot > 0 && excluded.length <= noCommands
  if (!isKnownArtifact) return { kept: skips, excluded: [] }
  return { kept: skips.filter((skip) => !isDummy(skip)), excluded }
}

export function decodeModelSummary(state: ItfState): DecodedSummary {
  const get = decodeRecord(modelVariables(state)("lastStepEvents"), SUMMARY_KEYS, "lastStepEvents")
  const slot = decodeNumber(get("slot"))
  const lastCommands = decodeByPlayer(get("lastCommands"), decodeModelCommand)
  const { kept, excluded } = splitDummySkips(state, slot, lastCommands, decodeSet(get("skippedCommands"), decodeSkip))
  return {
    summary: {
      slot,
      lastCommands,
      lastPreSlotUnits: decodeByPlayer(get("lastPreSlotUnits"), decodeUnit),
      lastPreSlotOwners: decodeByTile(get("lastPreSlotOwners"), decodeOwner),
      lastPreSlotTraffic: decodeByTile(get("lastPreSlotTraffic"), decodeNumber),
      lastPreSlotActed: decodeIds(get("lastPreSlotActed")),
      skippedCommands: kept,
      sameDestConflicts: decodeIds(get("sameDestConflicts")),
      headOnConflicts: decodeIds(get("headOnConflicts")),
      mutualKills: decodeIds(get("mutualKills")),
      meleeCount: decodeNumber(get("meleeCount")),
      dependentMovesSucceeded: decodeIds(get("dependentMovesSucceeded")),
      dependentMovesFailedToMelee: decodeIds(get("dependentMovesFailedToMelee")),
      d11BlockedCount: decodeNumber(get("d11BlockedCount")),
      d13SecondCombatOccurred: asBool(get("d13SecondCombatOccurred")),
      settledMoves: decodeSet(get("settledMoves"), decodeMove),
    },
    excludedDummySkips: excluded,
  }
}

// ---- 差分 ----

export type CanonicalDifference = { readonly path: string; readonly expected: unknown; readonly actual: unknown }

const MISSING = "<なし>"

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** 正規化表現の違いを、場所と両方の値で挙げる。空配列なら完全一致。 */
export function diffCanonical(expected: unknown, actual: unknown, path = ""): CanonicalDifference[] {
  if (Array.isArray(expected) && Array.isArray(actual)) {
    return Array.from({ length: Math.max(expected.length, actual.length) }, (_, i) => i).flatMap((i) =>
      diffCanonical(
        i < expected.length ? expected[i] : MISSING,
        i < actual.length ? actual[i] : MISSING,
        `${path}[${i}]`,
      ),
    )
  }
  if (isPlainObject(expected) && isPlainObject(actual)) {
    return [...new Set([...Object.keys(expected), ...Object.keys(actual)])].flatMap((key) =>
      diffCanonical(
        Object.hasOwn(expected, key) ? expected[key] : MISSING,
        Object.hasOwn(actual, key) ? actual[key] : MISSING,
        path === "" ? key : `${path}.${key}`,
      ),
    )
  }
  return Object.is(expected, actual) ? [] : [{ path, expected, actual }]
}
