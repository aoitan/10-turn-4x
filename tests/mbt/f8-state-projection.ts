// M8a-2 F8（formal/f8_round_end_balance.qnt の f8_machine）の ITF 状態と TS エンジン状態（src/core）を
// 同じ正規化表現へ射影する（f8Phase・pendingRuinsChoices・tileFirstOwner・roundEndLockedEconA を含む 22 変数＋history）。
import type { EngineState } from "../../src/core/engine.ts"
import type { FacilityType, TechId, TileState, TurnUnit, VictoryReason } from "../../src/core/types.ts"
import { OFF_BOARD, PLAYER_IDS, playerOf } from "../../src/core/types.ts"
import type { F5State, F5Tile, F5Unit, F5Vp } from "./f5-state-projection.ts"
import { F5_MODEL_STATE_KEYS, projectF5Vp } from "./f5-state-projection.ts"
import { asBool, asInt, asIntMap, asList, asRecord, asSet, asStr, asStrMap, asVariant, localVariables } from "./itf-parser.ts"
import type { ItfState, ItfValue } from "./itf-parser.ts"
import { VICTORY_REASON_TO_MODEL, diffCanonical } from "./state-projection.ts"
import type { CanonicalDifference } from "./state-projection.ts"
import { F8_BOARD, F8_NO_TURN, F8_PHASES, F8_PLAYERS, F8_TECH_IDS, F8_UNIT_IDS } from "./f8-model.ts"
import type { F8ModelOption } from "./f8-model.ts"

export class F8ProjectionError extends Error {
  override readonly name = "F8ProjectionError"
}

export interface F8PendingChoice {
  readonly unitId: string
  readonly tileId: number
  readonly candidates: readonly F8ModelOption[]
}

export interface F8State extends F5State {
  readonly f8Phase: string
  readonly pendingRuinsChoices: readonly F8PendingChoice[]
  readonly tileFirstOwner: Readonly<Record<string, string | null>>
  readonly roundEndLockedEconA: boolean
}

export const F8_SPECIFIC_KEYS = ["f8Phase", "pendingRuinsChoices", "tileFirstOwner", "roundEndLockedEconA"] as const
export const F8_MODEL_KEYS = [...F5_MODEL_STATE_KEYS, ...F8_SPECIFIC_KEYS, "history"] as const

const UNIT_FIELDS = [
  "owner", "pos", "hp", "mp", "actedThisTurn", "hasMovedThisTurn", "visitedThisTurn", "stationedAtTurnStart", "newlyRecruited",
] as const
const TILE_FIELDS = [
  "owner", "traffic", "hasRoad", "harvestedThisTurn", "ruinsExplored", "economicFacility", "scienceFacility", "defenseFacility",
] as const
const VP_FIELDS = ["connectedTiles", "enclaveTiles", "treasury", "defeatedEnemies", "facilities", "science", "ruins", "techs", "total"] as const

const intOf = (v: ItfValue, where: string): number => {
  const n = Number(asInt(v))
  if (!Number.isSafeInteger(n)) throw new F8ProjectionError(`${where}: 安全な整数ではありません`)
  return n
}
const tagOf = (v: ItfValue): string => asVariant(v).tag
const sortedNumbers = (xs: readonly number[]): number[] => [...xs].sort((a, b) => a - b)
const sortedStrings = (xs: readonly string[]): string[] => [...xs].sort()

function requireExactKeys(keys: Iterable<string>, expected: readonly string[], where: string): void {
  const actual = [...keys]
  const missing = expected.filter((k) => !actual.includes(k))
  const unknown = actual.filter((k) => !expected.includes(k))
  if (missing.length > 0 || unknown.length > 0) {
    throw new F8ProjectionError(`${where}: 欠け [${missing.join(", ")}]、余分 [${unknown.join(", ")}]`)
  }
}

function modelOwner(v: ItfValue): string | null {
  const o = asVariant(v)
  if (o.tag === "None") return null
  if (o.tag === "Some") return asStr(o.value)
  throw new F8ProjectionError(`領有タグ不正: ${o.tag}`)
}

function modelUnit(v: ItfValue, where: string): (F5Unit & { readonly deployed: boolean }) {
  const f = asRecord(v)
  requireExactKeys(f.keys(), [...UNIT_FIELDS, "deployed"], where)
  const get = (k: string): ItfValue => f.get(k) as ItfValue
  return {
    owner: asStr(get("owner")),
    pos: intOf(get("pos"), `${where}.pos`),
    hp: intOf(get("hp"), `${where}.hp`),
    mp: intOf(get("mp"), `${where}.mp`),
    actedThisTurn: asBool(get("actedThisTurn")),
    hasMovedThisTurn: asBool(get("hasMovedThisTurn")),
    visitedThisTurn: sortedNumbers(asSet(get("visitedThisTurn")).map((x) => intOf(x, `${where}.visitedThisTurn`))),
    stationedAtTurnStart: intOf(get("stationedAtTurnStart"), `${where}.stationedAtTurnStart`),
    newlyRecruited: asBool(get("newlyRecruited")),
    deployed: asBool(get("deployed")),
  }
}

function modelTile(v: ItfValue, where: string): F5Tile {
  const f = asRecord(v)
  requireExactKeys(f.keys(), TILE_FIELDS, where)
  const b = (k: (typeof TILE_FIELDS)[number]): boolean => asBool(f.get(k) as ItfValue)
  return {
    owner: modelOwner(f.get("owner") as ItfValue),
    traffic: intOf(f.get("traffic") as ItfValue, `${where}.traffic`),
    hasRoad: b("hasRoad"),
    harvestedThisTurn: b("harvestedThisTurn"),
    ruinsExplored: b("ruinsExplored"),
    economicFacility: b("economicFacility"),
    scienceFacility: b("scienceFacility"),
    defenseFacility: b("defenseFacility"),
  }
}

function modelByPlayer<T>(v: ItfValue, where: string, fn: (x: ItfValue, at: string) => T): Record<string, T> {
  const m = asStrMap(v)
  requireExactKeys(m.keys(), F8_PLAYERS, where)
  return Object.fromEntries(F8_PLAYERS.map((p) => [p, fn(m.get(p) as ItfValue, `${where}.${p}`)]))
}

function modelVp(v: ItfValue): Record<string, F5Vp> | null {
  const { tag, value } = asVariant(v)
  if (tag === "NoVp") return null
  if (tag !== "VpOf") throw new F8ProjectionError(`vpBreakdown タグ不正: ${tag}`)
  return modelByPlayer(value, "vpBreakdown", (rec, at) => {
    const f = asRecord(rec)
    requireExactKeys(f.keys(), VP_FIELDS, at)
    return Object.fromEntries(VP_FIELDS.map((k) => [k, intOf(f.get(k) as ItfValue, `${at}.${k}`)])) as F5Vp
  })
}

function modelOption(v: ItfValue, where: string): F8ModelOption {
  const f = asRecord(v)
  requireExactKeys(f.keys(), ["id", "treasury", "science", "heal"], where)
  return {
    id: asStr(f.get("id") as ItfValue),
    treasury: intOf(f.get("treasury") as ItfValue, `${where}.treasury`),
    science: intOf(f.get("science") as ItfValue, `${where}.science`),
    heal: intOf(f.get("heal") as ItfValue, `${where}.heal`),
  }
}

export function decodeF8ModelState(state: ItfState): F8State {
  const { values } = localVariables(state)
  requireExactKeys(values.keys(), F8_MODEL_KEYS, "F8 モデルの状態変数")
  const get = (k: (typeof F8_MODEL_KEYS)[number]): ItfValue => values.get(k) as ItfValue
  const tileKeys = F8_BOARD.graph.tileIds.map(String)

  const unitsMap = asStrMap(get("units"))
  requireExactKeys(unitsMap.keys(), F8_UNIT_IDS, "units")
  const units: Record<string, F5Unit> = {}
  for (const id of F8_UNIT_IDS) {
    const { deployed, ...u } = modelUnit(unitsMap.get(id) as ItfValue, `units.${id}`)
    if (deployed) units[id] = u
  }

  const tilesMap = asIntMap(get("tiles"))
  requireExactKeys([...tilesMap.keys()].map(String), tileKeys, "tiles")
  const firstOwnerMap = asIntMap(get("tileFirstOwner"))
  requireExactKeys([...firstOwnerMap.keys()].map(String), tileKeys, "tileFirstOwner")
  const firstTurnMap = asStrMap(get("techFirstUnlockedTurn"))
  requireExactKeys(firstTurnMap.keys(), F8_TECH_IDS, "techFirstUnlockedTurn")

  const f8Phase = tagOf(get("f8Phase"))
  if (!(F8_PHASES as readonly string[]).includes(f8Phase)) throw new F8ProjectionError(`f8Phase 不正: ${f8Phase}`)

  const pendingRuinsChoices: F8PendingChoice[] = asList(get("pendingRuinsChoices")).map((item, i) => {
    const f = asRecord(item)
    requireExactKeys(f.keys(), ["unitId", "tileId", "candidates"], `pendingRuinsChoices[${i}]`)
    return {
      unitId: asStr(f.get("unitId") as ItfValue),
      tileId: intOf(f.get("tileId") as ItfValue, `pendingRuinsChoices[${i}].tileId`),
      candidates: asList(f.get("candidates") as ItfValue).map((o, j) => modelOption(o, `pending[${i}].candidates[${j}]`)),
    }
  })

  return {
    turn: intOf(get("turn"), "turn"),
    activePlayer: asStr(get("activePlayer")),
    phase: tagOf(get("phase")),
    remainingSlots: intOf(get("remainingSlots"), "remainingSlots"),
    maxSlotsThisTurn: intOf(get("maxSlotsThisTurn"), "maxSlotsThisTurn"),
    status: tagOf(get("status")),
    winner: tagOf(get("winner")),
    victoryReason: tagOf(get("victoryReason")),
    units,
    tiles: Object.fromEntries(tileKeys.map((k) => [k, modelTile(tilesMap.get(BigInt(k)) as ItfValue, `tiles.${k}`)])),
    treasury: modelByPlayer(get("treasury"), "treasury", intOf),
    science: modelByPlayer(get("science"), "science", intOf),
    exploredRuinsCount: modelByPlayer(get("exploredRuinsCount"), "exploredRuinsCount", intOf),
    connectedTiles: modelByPlayer(get("connectedTiles"), "connectedTiles", (v, at) => sortedNumbers(asSet(v).map((x) => intOf(x, at)))),
    defeatedEnemyCount: modelByPlayer(get("defeatedEnemyCount"), "defeatedEnemyCount", intOf),
    vpBreakdown: modelVp(get("vpBreakdown")),
    techs: modelByPlayer(get("techs"), "techs", (v, at) => {
      const list = sortedStrings(asSet(v).map(asStr))
      if (new Set(list).size !== list.length) throw new F8ProjectionError(`${at}: 重複`)
      return list
    }),
    techFirstUnlockedTurn: Object.fromEntries([...F8_TECH_IDS].sort().map((t) => [t, intOf(firstTurnMap.get(t) as ItfValue, `first.${t}`)])),
    f8Phase,
    pendingRuinsChoices,
    tileFirstOwner: Object.fromEntries(tileKeys.map((k) => [k, modelOwner(firstOwnerMap.get(BigInt(k)) as ItfValue)])),
    roundEndLockedEconA: asBool(get("roundEndLockedEconA")),
  }
}

function projectEngineUnit(u: TurnUnit): F5Unit {
  return {
    owner: u.owner,
    pos: u.pos,
    hp: u.hp,
    mp: u.mp,
    actedThisTurn: u.actedThisTurn,
    hasMovedThisTurn: u.hasMovedThisTurn,
    visitedThisTurn: sortedNumbers(u.visitedThisTurn),
    stationedAtTurnStart: u.stationedAtTurnStart,
    newlyRecruited: u.newlyRecruited,
  }
}

function projectEngineTile(t: TileState): F5Tile {
  const has = (k: FacilityType): boolean => t.facilities.includes(k)
  return {
    owner: t.owner,
    traffic: t.traffic,
    hasRoad: t.hasRoad,
    harvestedThisTurn: t.harvestedThisTurn,
    ruinsExplored: t.ruinsExplored,
    economicFacility: has("Economic"),
    scienceFacility: has("Science"),
    defenseFacility: has("Defense"),
  }
}

export function projectF8EngineState(state: EngineState): F8State {
  const ids = Object.keys(state.units)
  const tileKeys = state.board.graph.tileIds.map(String)
  const phase = state.phase === "RuinsRewardChoice" ? "PlayerTurn" : state.phase
  const f8Phase =
    state.phase === "RuinsRewardChoice" ? "F8RuinsRewardChoice" : state.phase === "GameOver" ? "F8GameOver" : "F8PlayerTurn"
  const reason = VICTORY_REASON_TO_MODEL[state.victoryReason as VictoryReason]
  if (reason === undefined) throw new F8ProjectionError(`未知の勝敗理由: ${state.victoryReason}`)
  for (const u of Object.values(state.units)) {
    if (u.hp <= 0 && u.pos !== OFF_BOARD) throw new F8ProjectionError(`撃破済み部隊 ${u.id} の位置が ${u.pos}`)
  }
  const firstOwnerSrc = state.tileFirstOwner ?? {}
  return {
    turn: state.turn,
    activePlayer: state.activePlayer,
    phase,
    remainingSlots: state.remainingSlots,
    maxSlotsThisTurn: state.maxSlotsThisTurn,
    status: state.status,
    winner: state.winner,
    victoryReason: reason,
    units: Object.fromEntries(F8_UNIT_IDS.filter((id) => ids.includes(id) && playerOf(id) === state.units[id]?.owner).map((id) => [id, projectEngineUnit(state.units[id] as TurnUnit)])),
    tiles: Object.fromEntries(tileKeys.map((k) => [k, projectEngineTile(state.tiles[Number(k)] as TileState)])),
    treasury: { A: state.treasury.A, B: state.treasury.B },
    science: { A: state.science.A, B: state.science.B },
    exploredRuinsCount: { A: state.exploredRuinsCount.A, B: state.exploredRuinsCount.B },
    connectedTiles: { A: sortedNumbers(state.connectedTiles.A), B: sortedNumbers(state.connectedTiles.B) },
    defeatedEnemyCount: { A: state.defeatedEnemyCount.A, B: state.defeatedEnemyCount.B },
    vpBreakdown: projectF5Vp(state.vpBreakdown, "EngineState.vpBreakdown"),
    techs: { A: sortedStrings(state.techs.A), B: sortedStrings(state.techs.B) },
    techFirstUnlockedTurn: Object.fromEntries(
      [...F8_TECH_IDS].sort().map((t: TechId) => [t, state.techFirstUnlockedTurn[t] ?? F8_NO_TURN]),
    ),
    f8Phase,
    pendingRuinsChoices: state.pendingRuinsChoices.map((c) => ({
      unitId: c.unitId,
      tileId: c.tileId,
      candidates: c.candidates.map((o) => ({
        id: o.id,
        treasury: o.effects.treasury ?? 0,
        science: o.effects.science ?? 0,
        heal: o.effects.heal ?? 0,
      })),
    })),
    tileFirstOwner: Object.fromEntries(tileKeys.map((k) => [k, firstOwnerSrc[Number(k)] ?? null])),
    roundEndLockedEconA: Boolean(state.roundEndLockedEconA),
  }
}

export const diffF8 = (expected: unknown, actual: unknown): CanonicalDifference[] => diffCanonical(expected, actual)
