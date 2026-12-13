// M5a F6（formal/f6_hybrid_fog.qnt の f6_machine）の ITF 状態と、TS エンジン（src/core）の状態・霧の記憶・観測射影を同じ正規化表現へ写す。
//
// 差異を丸めない・隠さないための約束（F5 の f5-state-projection.ts と同じ方針に、霧の3変数を足す）:
// - 観測18項目は F5 の射影をそのまま使う（霧ありの状態も、霧は下の3項目で別に比べるので allowFog で許す）。
// - explored・snapshots は TS の state.fog（exploredTiles・snapshots）を1対1で写す。exploredTiles の重複・知らない勢力は射影エラー。
//   スナップショットの施設は TS の配列をモデルの3つの真偽値にする。
// - observation は TS の projectObservation(state, "A" / "B") を写す。
//   - マス: Visible・Explored は snapshot をモデルの F5Tile に写す（地形・特徴・首都が盤面と食い違うか snapshot が null なら射影エラー）。
//     Unexplored はモデルの HIDDEN_TILE に写す。TS が Unexplored なのに terrain・feature・capitalOf・snapshot のどれかに null 以外を
//     返していたら、漏れを隠さないよう即座に射影エラーにする。
//   - 部隊: TS は見える部隊だけをキーに持つ。モデルの6部隊の枠で、キーがあれば { seen: true, pos, hp }（HP 0 でも丸めずにそのまま）、
//     なければ HIDDEN_UNIT。枠外の部隊・勢力の食い違い・newlyRecruited の食い違いは射影エラー。
//     霧ありの進行中、視界外（Visible でないマス）の敵部隊の newlyRecruited は null 必須（真偽値なら漏洩として射影エラー）。
//     それ以外（自軍・視界内・全公開）は状態の真値と一致しなければ射影エラー（M5a-T04-fix1 S01）。
//   - 経済: 公開（shown = true）は数値をそのまま、秘匿（shown = false）は HIDDEN_ECONOMY。秘匿なのに数値か接続マスが入っていたら射影エラー。
//   - vp: TS の vpBreakdown（null）⇔ モデルの NoVp。
// - TS だけにある観測項目（viewer・公開情報・行動枠・視界の配列）は checkF6ObservationExtensions で状態と突き合わせる
//   （相手手番の行動枠の秘匿 remainingSlots = maxSlotsThisTurn = null を含む）。
import type { EngineState } from "../../src/core/engine.ts"
import { projectObservation } from "../../src/core/engine.ts"
import { resourceSlotIdOf } from "../../src/core/effect-sources.ts"
import type { ObservationViewer, PlayerObservation, TileSnapshot } from "../../src/core/observation.ts"
import type { FacilityType, PlayerId, TileId } from "../../src/core/types.ts"
import { PLAYER_IDS, playerOf } from "../../src/core/types.ts"
import { F6_BOARD, F6_HIDDEN_ECONOMY, F6_HIDDEN_TILE, F6_HIDDEN_UNIT, F6_UNIT_IDS, F6_VISIBILITIES } from "./f6-model.ts"
import { asBool, asInt, asIntMap, asRecord, asSet, asStrMap, asVariant } from "./itf-parser.ts"
import type { ItfState, ItfValue } from "./itf-parser.ts"
import {
  decodeF5ModelState,
  decodeF5ModelTile,
  decodeF5ModelVp,
  diffF5,
  projectF5EngineState,
  projectF5Vp,
} from "./f5-state-projection.ts"
import type { F5State, F5Tile, F5Vp } from "./f5-state-projection.ts"
import { localVariables } from "./itf-parser.ts"
import type { CanonicalDifference } from "./state-projection.ts"

export class F6ProjectionError extends Error {
  override readonly name = "F6ProjectionError"
}

export type F6ObservedTile = { readonly visibility: string; readonly tile: F5Tile }
export type F6ObservedUnit = { readonly seen: boolean; readonly pos: number; readonly hp: number }
export type F6EconomyView = {
  readonly shown: boolean
  readonly treasury: number
  readonly science: number
  readonly connectedTiles: readonly number[]
  readonly exploredRuinsCount: number
}
/** 勢力ごとの観測射影（formal F6Observation）。 */
export type F6Observation = {
  readonly tiles: Readonly<Record<string, F6ObservedTile>>
  readonly units: Readonly<Record<string, F6ObservedUnit>>
  readonly economy: Readonly<Record<string, F6EconomyView>>
  readonly vp: Readonly<Record<string, F5Vp>> | null
}
/** 観測18項目＋霧の1次変数3つ。 */
export type F6State = F5State & {
  readonly explored: Readonly<Record<string, readonly number[]>>
  readonly snapshots: Readonly<Record<string, Readonly<Record<string, F5Tile>>>>
  readonly observation: Readonly<Record<string, F6Observation>>
}

export const F6_FOG_KEYS = ["explored", "snapshots", "observation"] as const

const sortedNumbers = (values: readonly number[]): number[] => [...values].sort((a, b) => a - b)
const ALL_TILES = sortedNumbers(F6_BOARD.graph.tileIds)

function requireExactKeys(keys: Iterable<string>, expected: readonly string[], where: string): void {
  const actual = [...keys]
  const missing = expected.filter((key) => !actual.includes(key))
  const unknown = actual.filter((key) => !expected.includes(key))
  if (missing.length > 0 || unknown.length > 0) {
    throw new F6ProjectionError(`${where}: 欠けている項目 [${missing.join(", ")}]、知らない項目 [${unknown.join(", ")}]`)
  }
}

export const diffF6 = (expected: unknown, actual: unknown): CanonicalDifference[] => diffF5(expected, actual)

// ---- モデル（ITF）側 ----

function int(value: ItfValue, where: string): number {
  const n = Number(asInt(value))
  if (!Number.isSafeInteger(n)) throw new F6ProjectionError(`${where}: 安全な整数ではありません`)
  return n
}
const intSetOf = (value: ItfValue, where: string): number[] => sortedNumbers(asSet(value).map((t) => int(t, where)))

function modelByPlayer<T>(value: ItfValue, where: string, decode: (v: ItfValue, at: string) => T): Record<string, T> {
  const map = asStrMap(value)
  requireExactKeys(map.keys(), PLAYER_IDS, where)
  return Object.fromEntries(PLAYER_IDS.map((p) => [p, decode(map.get(p) as ItfValue, `${where}.${p}`)]))
}

function modelObservation(value: ItfValue, where: string): F6Observation {
  const fields = asRecord(value)
  requireExactKeys(fields.keys(), ["tiles", "units", "economy", "vp"], where)
  const tiles = asIntMap(fields.get("tiles") as ItfValue)
  requireExactKeys([...tiles.keys()].map(String), ALL_TILES.map(String), `${where}.tiles`)
  const units = asStrMap(fields.get("units") as ItfValue)
  requireExactKeys(units.keys(), F6_UNIT_IDS, `${where}.units`)
  return {
    tiles: Object.fromEntries(ALL_TILES.map((t) => {
      const at = `${where}.tiles.${t}`
      const o = asRecord(tiles.get(BigInt(t)) as ItfValue)
      requireExactKeys(o.keys(), ["visibility", "tile"], at)
      const visibility = asVariant(o.get("visibility") as ItfValue).tag
      if (!(F6_VISIBILITIES as readonly string[]).includes(visibility)) throw new F6ProjectionError(`${at}: 知らない可視性 ${visibility}`)
      return [String(t), { visibility, tile: decodeF5ModelTile(o.get("tile") as ItfValue, `${at}.tile`) }]
    })),
    units: Object.fromEntries(F6_UNIT_IDS.map((id) => {
      const at = `${where}.units.${id}`
      const u = asRecord(units.get(id) as ItfValue)
      requireExactKeys(u.keys(), ["seen", "pos", "hp"], at)
      return [id, { seen: asBool(u.get("seen") as ItfValue), pos: int(u.get("pos") as ItfValue, `${at}.pos`), hp: int(u.get("hp") as ItfValue, `${at}.hp`) }]
    })),
    economy: modelByPlayer(fields.get("economy") as ItfValue, `${where}.economy`, (v, at) => {
      const e = asRecord(v)
      requireExactKeys(e.keys(), ["shown", "treasury", "science", "connectedTiles", "exploredRuinsCount"], at)
      return {
        shown: asBool(e.get("shown") as ItfValue),
        treasury: int(e.get("treasury") as ItfValue, `${at}.treasury`),
        science: int(e.get("science") as ItfValue, `${at}.science`),
        connectedTiles: intSetOf(e.get("connectedTiles") as ItfValue, `${at}.connectedTiles`),
        exploredRuinsCount: int(e.get("exploredRuinsCount") as ItfValue, `${at}.exploredRuinsCount`),
      }
    }),
    vp: decodeF5ModelVp(fields.get("vp") as ItfValue),
  }
}

/** ITF の1状態の観測18変数と霧の3変数を正規化表現にする。 */
export function decodeF6ModelState(state: ItfState): F6State {
  const core = decodeF5ModelState(state, F6_FOG_KEYS)
  const { values } = localVariables(state)
  const get = (key: (typeof F6_FOG_KEYS)[number]): ItfValue => values.get(key) as ItfValue
  return {
    ...core,
    explored: modelByPlayer(get("explored"), "explored", intSetOf),
    snapshots: modelByPlayer(get("snapshots"), "snapshots", (v, at) => {
      const map = asIntMap(v)
      return Object.fromEntries(sortedNumbers([...map.keys()].map(Number)).map((t) => [String(t), decodeF5ModelTile(map.get(BigInt(t)) as ItfValue, `${at}.${t}`)]))
    }),
    observation: modelByPlayer(get("observation"), "observation", modelObservation),
  }
}

// ---- エンジン側 ----

const FACILITIES: readonly FacilityType[] = ["Economic", "Science", "Defense"]

function snapshotTile(snapshot: TileSnapshot, where: string): F5Tile {
  requireExactKeys(Object.keys(snapshot), ["owner", "traffic", "hasRoad", "harvestedThisTurn", "ruinsExplored", "facilities"], where)
  if (new Set(snapshot.facilities).size !== snapshot.facilities.length) throw new F6ProjectionError(`${where}: 施設が重複しています`)
  for (const f of snapshot.facilities) if (!FACILITIES.includes(f)) throw new F6ProjectionError(`${where}: 知らない施設です: ${String(f)}`)
  return {
    owner: snapshot.owner,
    traffic: snapshot.traffic,
    hasRoad: snapshot.hasRoad,
    harvestedThisTurn: snapshot.harvestedThisTurn,
    ruinsExplored: snapshot.ruinsExplored,
    economicFacility: snapshot.facilities.includes("Economic"),
    scienceFacility: snapshot.facilities.includes("Science"),
    defenseFacility: snapshot.facilities.includes("Defense"),
  }
}

function strictAscending(values: readonly number[], where: string): number[] {
  if (new Set(values).size !== values.length) throw new F6ProjectionError(`${where}: マスが重複しています: ${values.join(", ")}`)
  return sortedNumbers(values)
}

function capitalOf(t: TileId): PlayerId | null {
  return PLAYER_IDS.find((p) => F6_BOARD.capitals[p] === t) ?? null
}

/** TS の観測射影（勢力 p）をモデルの F6Observation に写す。漏れは射影エラーにする（ファイル冒頭）。 */
export function projectF6Observation(state: EngineState, p: PlayerId, obs: PlayerObservation): F6Observation {
  const where = `observation.${p}`
  const { graph } = state.board
  requireExactKeys(Object.keys(obs.tiles), ALL_TILES.map(String), `${where}.tiles`)
  const tiles: Record<string, F6ObservedTile> = {}
  for (const t of ALL_TILES) {
    const at = `${where}.tiles.${t}`
    const o = obs.tiles[t]
    if (o === undefined) throw new F6ProjectionError(`${at}: ありません`)
    // M14: resourceSlotId は資源マスの静的情報（F6 の形式モデルに無いので射影では捨てる）。Visible / Explored の資源マスだけが持てる。
    const hasSlot = Object.prototype.hasOwnProperty.call(o, "resourceSlotId")
    requireExactKeys(Object.keys(o), ["id", "visibility", "terrain", "feature", "capitalOf", "snapshot", ...(hasSlot ? ["resourceSlotId"] : [])], at)
    if (o.id !== t) throw new F6ProjectionError(`${at}: タイルID ${o.id} が表のキーと一致しません`)
    if (o.visibility === "Unexplored") {
      if (hasSlot) throw new F6ProjectionError(`${at}: Unexplored なのに resourceSlotId があります（漏洩）: ${JSON.stringify(o.resourceSlotId)}`)
      for (const key of ["terrain", "feature", "capitalOf", "snapshot"] as const) {
        if (o[key] !== null) throw new F6ProjectionError(`${at}: Unexplored なのに ${key} が null ではありません（漏洩）: ${JSON.stringify(o[key])}`)
      }
      tiles[String(t)] = { visibility: "Unexplored", tile: F6_HIDDEN_TILE }
      continue
    }
    if (o.visibility !== "Visible" && o.visibility !== "Explored") throw new F6ProjectionError(`${at}: 知らない可視性 ${String(o.visibility)}`)
    if (o.terrain !== graph.getTerrain(t) || o.feature !== graph.getLandFeature(t) || o.capitalOf !== capitalOf(t)) {
      throw new F6ProjectionError(`${at}: 地形 ${o.terrain}・特徴 ${o.feature}・首都 ${o.capitalOf} が盤面と一致しません`)
    }
    if (hasSlot && o.feature !== "Resource") throw new F6ProjectionError(`${at}: 資源マスでないのに resourceSlotId があります: ${JSON.stringify(o.resourceSlotId)}`)
    // M14-A1-m2: 資源マスの resourceSlotId は、そのマスの既知スロット（状態のスロット ID、なければ resourceVariants / 既定）と一致しなければならない
    // （別マスのスロット ID を載せる回帰を検出する）。省略は情報を増やさないので許す（F6 の変異ヘルパーは観測マスを作り直す）。
    const knownSlot = o.terrain === "Land" ? resourceSlotIdOf(state.tiles[t], state.config) : null
    if (hasSlot && o.resourceSlotId !== knownSlot) {
      throw new F6ProjectionError(`${at}: resourceSlotId ${JSON.stringify(o.resourceSlotId)} がマスの既知スロット ${JSON.stringify(knownSlot)} と一致しません`)
    }
    if (o.snapshot === null) throw new F6ProjectionError(`${at}: ${o.visibility} なのに snapshot が null です`)
    tiles[String(t)] = { visibility: o.visibility, tile: snapshotTile(o.snapshot, `${at}.snapshot`) }
  }

  const ids = Object.keys(obs.units)
  const outside = ids.filter((id) => !(F6_UNIT_IDS as readonly string[]).includes(id))
  if (outside.length > 0) throw new F6ProjectionError(`${where}.units: 形式モデルの部隊 ID 枠の外の部隊があります: ${outside.join(", ")}`)
  const units: Record<string, F6ObservedUnit> = {}
  for (const id of F6_UNIT_IDS) {
    const u = obs.units[id]
    if (u === undefined) {
      units[id] = F6_HIDDEN_UNIT
      continue
    }
    const at = `${where}.units.${id}`
    requireExactKeys(Object.keys(u), ["id", "owner", "pos", "hp", "newlyRecruited"], at)
    if (u.id !== id || u.owner !== playerOf(id)) throw new F6ProjectionError(`${at}: 部隊ID ${u.id}・勢力 ${u.owner} が表のキーと一致しません`)
    const real = state.units[id]
    const flagHidden = state.config.fogEnabled && state.status === "Playing" && u.owner !== p && obs.tiles[u.pos]?.visibility !== "Visible"
    if (flagHidden) {
      if (u.newlyRecruited !== null) {
        throw new F6ProjectionError(`${at}: 視界外の敵部隊なのに newlyRecruited が null ではありません（漏洩）: ${JSON.stringify(u.newlyRecruited)}`)
      }
    } else if (real !== undefined && u.newlyRecruited !== real.newlyRecruited) {
      throw new F6ProjectionError(`${at}: newlyRecruited が状態と一致しません`)
    }
    units[id] = { seen: true, pos: u.pos, hp: u.hp }
  }

  requireExactKeys(Object.keys(obs.economy), PLAYER_IDS, `${where}.economy`)
  const economy: Record<string, F6EconomyView> = {}
  for (const q of PLAYER_IDS) {
    const at = `${where}.economy.${q}`
    const e = obs.economy[q]
    requireExactKeys(Object.keys(e), ["shown", "treasury", "science", "connectedTiles", "exploredRuinsCount"], at)
    if (e.shown) {
      economy[q] = {
        shown: true, treasury: e.treasury, science: e.science, connectedTiles: strictAscending(e.connectedTiles, `${at}.connectedTiles`),
        exploredRuinsCount: e.exploredRuinsCount,
      }
      continue
    }
    const raw = e as unknown as Record<string, unknown>
    for (const key of ["treasury", "science", "exploredRuinsCount"] as const) {
      if (raw[key] !== null) throw new F6ProjectionError(`${at}.${key}: 秘匿（shown = false）なのに値があります（漏洩）: ${JSON.stringify(raw[key])}`)
    }
    if (e.connectedTiles.length !== 0) throw new F6ProjectionError(`${at}.connectedTiles: 秘匿なのに接続マスがあります（漏洩）: ${e.connectedTiles.join(", ")}`)
    economy[q] = { ...F6_HIDDEN_ECONOMY, connectedTiles: [] }
  }

  return { tiles, units, economy, vp: projectF5Vp(obs.vpBreakdown, `${where}.vpBreakdown`) }
}

/** 観測射影の取得（ミューテーションテストでは壊した版に差し替える）。 */
export type ObserveFn = (state: EngineState, viewer: ObservationViewer) => PlayerObservation

/** エンジンの状態（霧の記憶と両勢力の観測射影を含む）を、モデルと同じ正規化表現にする。 */
export function projectF6EngineState(state: EngineState, observe: ObserveFn = projectObservation): F6State {
  if (state.phase === "RuinsRewardChoice" || state.pendingRuinsChoices.length > 0) {
    throw new F6ProjectionError("EngineState.phase: 遺跡報酬の選択フェーズ（RuinsRewardChoice、M5c）は F6 の形式モデルにない不正状態（M5A_RULE_CONFIG 基準の ruinsChoiceEnabled = false で照合する）")
  }
  const core = projectF5EngineState(state, { allowFog: true })
  requireExactKeys(Object.keys(state.fog), PLAYER_IDS, "EngineState.fog")
  const explored: Record<string, number[]> = {}
  const snapshots: Record<string, Record<string, F5Tile>> = {}
  const observation: Record<string, F6Observation> = {}
  for (const p of PLAYER_IDS) {
    const memory = state.fog[p]
    const where = `EngineState.fog.${p}`
    requireExactKeys(Object.keys(memory), ["exploredTiles", "snapshots"], where)
    explored[p] = strictAscending(memory.exploredTiles, `${where}.exploredTiles`)
    snapshots[p] = Object.fromEntries(
      sortedNumbers(Object.keys(memory.snapshots).map(Number)).map((t) => [String(t), snapshotTile(memory.snapshots[t] as TileSnapshot, `${where}.snapshots.${t}`)]),
    )
    observation[p] = projectF6Observation(state, p, observe(state, p))
  }
  return { ...core, explored, snapshots, observation }
}

// ---- TS だけにある観測項目の検査 ----

const sameList = (a: readonly unknown[], b: readonly unknown[]): boolean => JSON.stringify(a) === JSON.stringify(b)

/**
 * TS の PlayerObservation のうちモデルに対応する変数がない項目を、状態と突き合わせる（食い違えば F6ProjectionError）。
 * - viewer・ターン・手番・局面・状態・勝者・勝敗理由・fogEnabled・技術・世界初解禁ターン・撃破数は公開情報で、状態の値そのもの。
 * - 行動枠: 霧ありの進行中は、相手手番の remainingSlots・maxSlotsThisTurn を null にする（手番開始の資金帯が漏れるため）。それ以外は状態の値。
 * - visibleTiles は観測のマスのうち Visible、exploredTiles は Visible と Explored、unitSightTiles は visibleTiles とその隣接1マス（盤面から計算）。
 *   exploredTiles は霧ありの進行中なら state.fog の記憶と同じ。
 */
export function checkF6ObservationExtensions(state: EngineState, p: PlayerId, obs: PlayerObservation): void {
  const where = `observation.${p}`
  const fail = (key: string, detail: string): never => {
    throw new F6ProjectionError(`${where}.${key}: ${detail}`)
  }
  if (obs.viewer !== p) fail("viewer", `${String(obs.viewer)} ≠ ${p}`)
  for (const key of ["turn", "activePlayer", "phase", "status", "winner", "victoryReason"] as const) {
    if (obs[key] !== state[key]) fail(key, `状態の値 ${String(state[key])} と違う: ${String(obs[key])}`)
  }
  if (obs.fogEnabled !== state.config.fogEnabled) fail("fogEnabled", `設定 ${state.config.fogEnabled} と違う`)
  for (const key of ["techs", "techFirstUnlockedTurn", "defeatedEnemyCount"] as const) {
    if (JSON.stringify(obs[key]) !== JSON.stringify(state[key])) fail(key, "状態の値と違う")
  }
  const hidden = state.config.fogEnabled && state.status === "Playing" && state.activePlayer !== p
  for (const key of ["remainingSlots", "maxSlotsThisTurn"] as const) {
    const want = hidden ? null : state[key]
    if (obs[key] !== want) fail(key, `${hidden ? "相手手番の行動枠は秘匿（null）のはず" : "状態の値のはず"}: ${String(obs[key])} ≠ ${String(want)}`)
  }
  const tileIds = sortedNumbers(state.board.graph.tileIds)
  const visible = tileIds.filter((t) => obs.tiles[t]?.visibility === "Visible")
  const explored = tileIds.filter((t) => obs.tiles[t]?.visibility !== "Unexplored")
  const sight = sortedNumbers([...new Set([...visible, ...visible.flatMap((t) => state.board.graph.neighbors(t))])])
  if (!sameList(obs.visibleTiles, visible)) fail("visibleTiles", `[${obs.visibleTiles.join(",")}] がマスの Visible [${visible.join(",")}] と違う`)
  if (!sameList(obs.exploredTiles, explored)) fail("exploredTiles", `[${obs.exploredTiles.join(",")}] がマスの探索済み [${explored.join(",")}] と違う`)
  if (!sameList(obs.unitSightTiles, sight)) fail("unitSightTiles", `[${obs.unitSightTiles.join(",")}] が視界とその隣接 [${sight.join(",")}] と違う`)
  const publicView = !state.config.fogEnabled || state.status === "Finished"
  if (!publicView && !sameList(obs.exploredTiles, state.fog[p].exploredTiles)) fail("exploredTiles", "霧の記憶 state.fog の探索済みと違う")
}
