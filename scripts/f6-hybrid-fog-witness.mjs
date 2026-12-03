// M5a F6（ハイブリッド霧・観測射影・情報漏洩ゼロ、BOARD_2X6_F5）の Witness 反例 ITF を、Quint の式を使わずに確かめる。
//
// 生 ITF を scripts/itf-strict.mjs で厳格にデコードし（重複キー・異型キー・未知タグ・余分な項目を拒否）、各状態の
// 観測18項目（F5 と同じ）と霧の1次変数3つ（explored・snapshots・observation）を欠けなく読む。
//   1. コア: 観測18項目の状態列を F5 の独立チェッカー（scripts/f5-tech-ranged-witness.mjs の classifyF5Transitions、全操作の f5_mbt）で
//      1状態ごとの整合と規則どおりの遷移として分類し、F6 のインスタンスで許される操作（PLOTTABLE・徴兵・解禁・追加研究・会心）だけで
//      あることを確かめる。状態0は F5 の init と一致すること。
//   2. 霧: 各状態の霧を、このファイルの同期規則（M5a-02〜M5a-05）で前の状態の霧とコアから計算し直し、1ビットでも違えば拒否する
//      （通過中の周囲公開・視界外のスナップショット更新・1歩外より遠い敵や相手の経済の観測への漏れ・決着後の秘匿のまま・探索済みの減少）。
//   3. Witness: 計算し直した視界と観測した霧から、W6-01〜W6-06 の事象を確かめる。
// モデルの検査用の補助変数（lastAction・frozen・history）は、あることだけを確かめ、中身は判定に使わない。

import { classifyF5Transitions, f5Successors, F5_BOARD, F5_OBSERVED_VARIABLES, initialF5State } from "./f5-tech-ranged-witness.mjs"
import { exactObject, expectKeys, isPlainObject, itfBool, itfEnum, itfInt, itfMap, itfOwner, itfSet, itfStr, itfTagged, itfUnit, mapValues, parseStrictItfJson, variable } from "./itf-strict.mjs"

/**
 * @typedef {{ owner: string | null, traffic: number, hasRoad: boolean, harvestedThisTurn: boolean, ruinsExplored: boolean,
 *   economicFacility: boolean, scienceFacility: boolean, defenseFacility: boolean }} TileView
 * @typedef {{ visibility: string, tile: TileView }} ObservedTile
 * @typedef {{ seen: boolean, pos: number, hp: number }} ObservedUnit
 * @typedef {{ shown: boolean, treasury: number, science: number, connectedTiles: number[], exploredRuinsCount: number }} EconomyView
 * @typedef {{ tiles: Record<string, ObservedTile>, units: Record<string, ObservedUnit>, economy: Record<string, EconomyView>, vp: Record<string, any> | null }} Observation
 * @typedef {{ explored: Record<string, number[]>, snapshots: Record<string, Record<string, TileView>>, observation: Record<string, Observation> }} Fog
 * @typedef {{ core: any, fog: Fog }} F6State
 * @typedef {{ name: string, maxTurns: number, plottable: string[], recruiters: string[], unlockers: string[], unlockable: string[],
 *   researchers: string[], allowCrit: boolean, allowFumble: boolean, fogEnabled: boolean }} F6Instance
 */

const PLAYERS = ["A", "B"]
const UNIT_IDS = ["A0", "A1", "A2", "B0", "B1", "B2"]
const TECH_IDS = ["Combat", "Domestic", "Medieval", "Navigation"]
const OFF_BOARD = -1
const BOARD = F5_BOARD
const ALL_TILES = [...BOARD.tileIds]
const VISIBILITIES = ["Unexplored", "Explored", "Visible"]
const UNIT_FIELDS = ["actedThisTurn", "deployed", "hasMovedThisTurn", "hp", "mp", "newlyRecruited", "owner", "pos", "stationedAtTurnStart", "visitedThisTurn"]
const TILE_FIELDS = ["defenseFacility", "economicFacility", "harvestedThisTurn", "hasRoad", "owner", "ruinsExplored", "scienceFacility", "traffic"]
const VP_FIELDS = ["connectedTiles", "defeatedEnemies", "enclaveTiles", "facilities", "ruins", "science", "techs", "total", "treasury"]
const PHASES = ["PlayerTurn", "GameOver"]
const STATUSES = ["Playing", "Finished"]
const WINNERS = ["NoWinner", "WinnerA", "WinnerB", "Draw"]
const REASONS = ["NoReason", "CapitalFall", "EconomicVictory", "VpVictory", "ScienceVictory", "DrawResult"]
/** コアの遷移の分類に使う F5 のインスタンス（全6部隊・全操作・3ターン）。F6 のインスタンスの制限はこのファイルで確かめる。 */
const CORE_INSTANCE = "f5_mbt"

/** 観測18項目（F5 と同じ）。 */
export const F6_OBSERVED_VARIABLES = Object.freeze([...F5_OBSERVED_VARIABLES])
/** 霧の1次変数。 */
export const F6_FOG_VARIABLES = Object.freeze(["explored", "snapshots", "observation"])
/** 検査用の補助変数（あることだけを確かめ、読まない）。 */
export const F6_AUXILIARY_VARIABLES = Object.freeze(["lastAction", "frozen", "history"])
export const F6_BOARD = BOARD

const WITNESS_BASE = { maxTurns: 3, plottable: ["A1", "B1"], recruiters: [], unlockers: PLAYERS, unlockable: TECH_IDS, researchers: PLAYERS, allowCrit: false, allowFumble: false }
const MBT_BASE = { maxTurns: 3, plottable: UNIT_IDS, recruiters: PLAYERS, unlockers: PLAYERS, unlockable: TECH_IDS, researchers: PLAYERS, allowCrit: true, allowFumble: true }
/** F6 の Witness と MBT のインスタンス（formal/witnesses/f6_witnesses.qnt の f6_machine の定数と同じ。単体テストで照合する）。 @type {Readonly<Record<string, F6Instance>>} */
export const F6_INSTANCES = Object.freeze({
  f6_witnesses_fog: { name: "f6_witnesses_fog", ...WITNESS_BASE, fogEnabled: true },
  f6_witnesses_nofog: { name: "f6_witnesses_nofog", ...WITNESS_BASE, fogEnabled: false },
  // M5a-T03 の MBT 照合（formal/f6_hybrid_fog.qnt の f6_mbt と、補完モデル tests/mbt/models/f6_fog_mbt.qnt）。F5 の f5_ranged_mbt と同じ扱い。
  f6_mbt: { name: "f6_mbt", ...MBT_BASE, fogEnabled: true },
  f6_fog_mbt: { name: "f6_fog_mbt", ...MBT_BASE, fogEnabled: true },
  f6_fog_mbt_nofog: { name: "f6_fog_mbt_nofog", ...MBT_BASE, fogEnabled: false },
})

export const F6_WITNESS_NAMES = Object.freeze(["W6-01", "W6-02", "W6-03", "W6-04", "W6-05", "W6-06"])

/** Witness ごとのインスタンス。 @type {Readonly<Record<string, string>>} */
export const F6_WITNESS_INSTANCE = Object.freeze({
  "W6-01": "f6_witnesses_fog", "W6-02": "f6_witnesses_fog", "W6-03": "f6_witnesses_fog", "W6-04": "f6_witnesses_fog",
  "W6-05": "f6_witnesses_fog", "W6-06": "f6_witnesses_nofog",
})

/** @param {string} key */
function instanceOf(key) {
  const inst = F6_INSTANCES[key]
  if (!inst) throw new Error(`インスタンス ${key} は定義されていません`)
  return inst
}

// ---- 盤面と小道具 ----

/** @param {number} x @param {number} y */
const isAdjacent = (x, y) => BOARD.edges.some(([s, t]) => (s === x && t === y) || (s === y && t === x))
/** @param {number} t */
const neighborsOf = (t) => BOARD.tileIds.filter((u) => isAdjacent(t, u))
/** @param {number[]} xs */
const sortedUnique = (xs) => [...new Set(xs)].sort((a, b) => a - b)
/** マスの集合とその隣接1マス。 @param {number[]} ts */
const neighborhood = (ts) => sortedUnique([...ts, ...ts.flatMap(neighborsOf)])
/** @param {string} id */
const playerOf = (id) => id.slice(0, 1)
/** @param {string} p */
const opponent = (p) => (p === "A" ? "B" : "A")
/** @param {any} u */
const isAlive = (u) => u.hp > 0
/** @param {number} a @param {number} b */
const atRange2 = (a, b) => a !== b && !isAdjacent(a, b) && neighborsOf(a).some((m) => isAdjacent(m, b))
/** キーを並べた正規化（比較用）。 @param {unknown} x @returns {unknown} */
function canon(x) {
  if (Array.isArray(x)) return x.map(canon)
  if (isPlainObject(x)) return Object.fromEntries(Object.keys(x).sort().map((k) => [k, canon(x[k])]))
  return x
}
/** @param {unknown} a @param {unknown} b */
const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b))

// ---- 霧の規則（M5a-02〜M5a-05） ----

/**
 * visibleTiles(state, p)（M5a-03）: 霧なしか決着後は全マス。進行中かつ霧ありなら、自領の陸マスと未移動の自軍生存部隊の位置の周囲1マス、
 * 移動済みの自軍生存部隊の通過マス visitedThisTurn 自身。
 * @param {any} core @param {string} p @param {boolean} fogEnabled @returns {number[]}
 */
export function f6VisibleTiles(core, p, fogEnabled) {
  if (!fogEnabled || core.status === "Finished") return [...ALL_TILES]
  const alive = UNIT_IDS.filter((id) => playerOf(id) === p && isAlive(core.units[id]))
  const around = [
    ...BOARD.land.filter((t) => core.tiles[t].owner === p),
    ...alive.filter((id) => !core.units[id].hasMovedThisTurn).map((id) => core.units[id].pos),
  ]
  const passed = alive.filter((id) => core.units[id].hasMovedThisTurn).flatMap((id) => core.units[id].visitedThisTurn)
  return sortedUnique([...neighborhood(around), ...passed])
}

/** unitSightTiles(state, p) = visibleTiles(p) とその隣接1マス（1歩外）。 @param {any} core @param {string} p @param {boolean} fogEnabled */
export function f6UnitSightTiles(core, p, fogEnabled) {
  return neighborhood(f6VisibleTiles(core, p, fogEnabled))
}

/** @param {any} tile @returns {TileView} */
const tileCopy = (tile) => ({ ...tile })
/** @type {TileView} */
const HIDDEN_TILE = { owner: null, traffic: 0, hasRoad: false, harvestedThisTurn: false, ruinsExplored: false, economicFacility: false, scienceFacility: false, defenseFacility: false }
/** @type {ObservedUnit} */
const HIDDEN_UNIT = { seen: false, pos: OFF_BOARD, hp: 0 }
/** @type {EconomyView} */
const HIDDEN_ECONOMY = { shown: false, treasury: 0, science: 0, connectedTiles: [], exploredRuinsCount: 0 }

/**
 * 観測射影 observe(p)（M5a-05）。
 * @param {any} core @param {number[]} vis @param {number[]} explored @param {Record<string, TileView>} snaps @param {string} p @param {boolean} fogEnabled
 * @returns {Observation}
 */
function observationOf(core, vis, explored, snaps, p, fogEnabled) {
  const pub = !fogEnabled || core.status === "Finished"
  const sight = neighborhood(vis)
  return {
    tiles: Object.fromEntries(ALL_TILES.map((t) => [t,
      vis.includes(t) ? { visibility: "Visible", tile: tileCopy(core.tiles[t]) }
        : explored.includes(t) ? { visibility: "Explored", tile: tileCopy(/** @type {TileView} */ (snaps[t])) }
        : { visibility: "Unexplored", tile: { ...HIDDEN_TILE } }])),
    units: Object.fromEntries(UNIT_IDS.map((id) => {
      const u = core.units[id]
      const see = isAlive(u) && (u.owner === p || pub || sight.includes(u.pos))
      return [id, see ? { seen: true, pos: u.pos, hp: u.hp } : { ...HIDDEN_UNIT }]
    })),
    economy: Object.fromEntries(PLAYERS.map((q) => [q, q === p || pub
      ? { shown: true, treasury: core.treasury[q], science: core.science[q], connectedTiles: [...core.connectedTiles[q]], exploredRuinsCount: core.exploredRuinsCount[q] }
      : { ...HIDDEN_ECONOMY, connectedTiles: [] }])),
    vp: pub ? core.vpBreakdown : null,
  }
}

/**
 * syncFog: visibleTiles(p) を explored(p) へ加え、そのマスのスナップショットを真の値で上書きし、視界外の探索済みマスは前の
 * スナップショットを保つ（再暗転）。観測射影も作り直す。
 * @param {{ explored: Record<string, number[]>, snapshots: Record<string, Record<string, TileView>> }} prev @param {any} core @param {boolean} fogEnabled
 * @returns {Fog}
 */
export function syncF6Fog(prev, core, fogEnabled) {
  /** @type {Fog} */
  const out = { explored: {}, snapshots: {}, observation: {} }
  for (const p of PLAYERS) {
    const vis = f6VisibleTiles(core, p, fogEnabled)
    const explored = sortedUnique([...(prev.explored[p] ?? []), ...vis])
    /** @type {Record<string, TileView>} */
    const snaps = Object.fromEntries(explored.map((t) => [t, vis.includes(t) ? tileCopy(core.tiles[t]) : tileCopy(/** @type {TileView} */ (prev.snapshots[p]?.[t]))]))
    out.explored[p] = explored
    out.snapshots[p] = snaps
    out.observation[p] = observationOf(core, vis, explored, snaps, p, fogEnabled)
  }
  return out
}

/** 初期の霧（M5a-04）: 両首都を探索済みの起点（初期スナップショット）にして同期する。 @param {any} core @param {boolean} fogEnabled */
export function initialF6Fog(core, fogEnabled) {
  const caps = sortedUnique(PLAYERS.map((p) => /** @type {number} */ (BOARD.capitals[p])))
  const base = {
    explored: Object.fromEntries(PLAYERS.map((p) => [p, caps])),
    snapshots: Object.fromEntries(PLAYERS.map((p) => [p, Object.fromEntries(caps.map((t) => [t, tileCopy(core.tiles[t])]))])),
  }
  return syncF6Fog(base, core, fogEnabled)
}

/** formal/f6_hybrid_fog.qnt の init と同じ状態（コアは F5 の init）。 @param {string} instanceKey @returns {F6State} */
export function initialF6State(instanceKey) {
  const inst = instanceOf(instanceKey)
  const core = initialF5State(CORE_INSTANCE)
  return { core, fog: initialF6Fog(core, inst.fogEnabled) }
}

/**
 * 遷移がインスタンスで許される操作か（F6 の f6_machine の PLOTTABLE・RECRUITERS・UNLOCKERS・UNLOCKABLE・RESEARCHERS・会心・ファンブル）。
 * @param {F6Instance} inst @param {any} t
 */
function allowed(inst, t) {
  if (t.kind === "move" || t.kind === "build" || t.kind === "ranged") return inst.plottable.includes(t.unit)
  if (t.kind === "attack") return inst.plottable.includes(t.unit) && (inst.allowCrit || t.crit !== true)
  if (t.kind === "recruit") return inst.recruiters.includes(t.player)
  if (t.kind === "unlock") return inst.unlockers.includes(t.player) && inst.unlockable.includes(t.tech)
  if (t.kind === "research") return inst.researchers.includes(t.player) && (inst.allowFumble || !t.fumble)
  return true
}

/**
 * 規則どおりの次の状態をすべて作る（単体テストの状態列作りに使う）。コアは F5 チェッカーの後続、霧は同期規則。
 * @param {string} instanceKey @param {F6State} prev @returns {{ transition: any, next: F6State }[]}
 */
export function f6Successors(instanceKey, prev) {
  const inst = instanceOf(instanceKey)
  return f5Successors(CORE_INSTANCE, prev.core)
    .filter(({ transition }) => allowed(inst, transition))
    .map(({ transition, next }) => ({ transition, next: { core: next, fog: syncF6Fog(prev.fog, next, inst.fogEnabled) } }))
}

// ---- デコード ----

/** 状態の変数名（末尾名）が観測18項目・霧3変数・補助3変数ちょうどであることを確かめる。 @param {Record<string, any>} state @param {string} where */
function checkVariableSet(state, where) {
  if (!isPlainObject(state)) throw new Error(`${where} がオブジェクトではありません`)
  const locals = Object.keys(state).filter((k) => k !== "#meta" && !k.startsWith("mbt::")).map((k) => k.split("::").at(-1))
  const want = [...F6_OBSERVED_VARIABLES, ...F6_FOG_VARIABLES, ...F6_AUXILIARY_VARIABLES].sort()
  if (JSON.stringify([...locals].sort()) !== JSON.stringify(want)) {
    throw new Error(`${where} の変数 ${JSON.stringify([...locals].sort())} が F6 の24変数 ${JSON.stringify(want)} と一致しません`)
  }
}

/** @param {unknown} raw @param {string} at @returns {TileView} */
function decodeTile(raw, at) {
  const t = exactObject(raw, TILE_FIELDS, at)
  return {
    owner: itfOwner(t.owner, `${at}.owner`), traffic: itfInt(t.traffic, `${at}.traffic`), hasRoad: itfBool(t.hasRoad, `${at}.hasRoad`),
    harvestedThisTurn: itfBool(t.harvestedThisTurn, `${at}.harvestedThisTurn`), ruinsExplored: itfBool(t.ruinsExplored, `${at}.ruinsExplored`),
    economicFacility: itfBool(t.economicFacility, `${at}.economicFacility`), scienceFacility: itfBool(t.scienceFacility, `${at}.scienceFacility`),
    defenseFacility: itfBool(t.defenseFacility, `${at}.defenseFacility`),
  }
}

/** @param {unknown} raw @param {string} at */
function decodeUnit(raw, at) {
  const u = exactObject(raw, UNIT_FIELDS, at)
  return {
    owner: itfStr(u.owner, `${at}.owner`), pos: itfInt(u.pos, `${at}.pos`), hp: itfInt(u.hp, `${at}.hp`), mp: itfInt(u.mp, `${at}.mp`),
    actedThisTurn: itfBool(u.actedThisTurn, `${at}.actedThisTurn`), hasMovedThisTurn: itfBool(u.hasMovedThisTurn, `${at}.hasMovedThisTurn`),
    visitedThisTurn: sortedUnique(itfSet(u.visitedThisTurn, itfInt, `${at}.visitedThisTurn`)),
    stationedAtTurnStart: itfInt(u.stationedAtTurnStart, `${at}.stationedAtTurnStart`),
    newlyRecruited: itfBool(u.newlyRecruited, `${at}.newlyRecruited`), deployed: itfBool(u.deployed, `${at}.deployed`),
  }
}

/** @param {unknown} raw @param {string} at @returns {Record<string, any> | null} */
function decodeVp(raw, at) {
  const { tag, value } = itfTagged(raw, at)
  if (tag === "NoVp") { itfUnit(value, `${at}.value`); return null }
  if (tag !== "VpOf") throw new Error(`${at} のタグ ${tag} が NoVp / VpOf ではありません`)
  const byPlayer = itfMap(value, itfStr, `${at}.value`)
  expectKeys(byPlayer, PLAYERS, `${at}.value`)
  return mapValues(byPlayer, (r, p) => {
    const rec = exactObject(r, VP_FIELDS, `${at}.${p}`)
    return Object.fromEntries(VP_FIELDS.map((f) => [f, itfInt(rec[f], `${at}.${p}.${f}`)]))
  })
}

/** @param {Record<string, any>} state @param {string} name */
function byPlayerOf(state, name) {
  const m = itfMap(variable(state, name), itfStr, name)
  expectKeys(m, PLAYERS, name)
  return m
}

/** 観測18項目（F5 チェッカーと同じ表現）。 @param {Record<string, any>} state */
function decodeCore(state) {
  const units = itfMap(variable(state, "units"), itfStr, "units")
  const tiles = itfMap(variable(state, "tiles"), itfInt, "tiles")
  expectKeys(units, UNIT_IDS, "units")
  expectKeys(tiles, ALL_TILES.map(String), "tiles")
  const first = itfMap(variable(state, "techFirstUnlockedTurn"), itfStr, "techFirstUnlockedTurn")
  expectKeys(first, TECH_IDS, "techFirstUnlockedTurn")
  const ints = (/** @type {string} */ name) => mapValues(byPlayerOf(state, name), (raw, p) => itfInt(raw, `${name}.${p}`))
  return {
    turn: itfInt(variable(state, "turn"), "turn"),
    activePlayer: itfStr(variable(state, "activePlayer"), "activePlayer"),
    phase: itfEnum(variable(state, "phase"), PHASES, "phase"),
    remainingSlots: itfInt(variable(state, "remainingSlots"), "remainingSlots"),
    maxSlotsThisTurn: itfInt(variable(state, "maxSlotsThisTurn"), "maxSlotsThisTurn"),
    status: itfEnum(variable(state, "status"), STATUSES, "status"),
    winner: itfEnum(variable(state, "winner"), WINNERS, "winner"),
    victoryReason: itfEnum(variable(state, "victoryReason"), REASONS, "victoryReason"),
    units: mapValues(units, (raw, id) => decodeUnit(raw, `units.${id}`)),
    tiles: mapValues(tiles, (raw, id) => decodeTile(raw, `tiles.${id}`)),
    treasury: ints("treasury"),
    science: ints("science"),
    exploredRuinsCount: ints("exploredRuinsCount"),
    connectedTiles: mapValues(byPlayerOf(state, "connectedTiles"), (raw, p) => sortedUnique(itfSet(raw, itfInt, `connectedTiles.${p}`))),
    defeatedEnemyCount: ints("defeatedEnemyCount"),
    vpBreakdown: decodeVp(variable(state, "vpBreakdown"), "vpBreakdown"),
    techs: mapValues(byPlayerOf(state, "techs"), (raw, p) => [...itfSet(raw, itfStr, `techs.${p}`)].sort()),
    techFirstUnlockedTurn: mapValues(first, (raw, t) => itfInt(raw, `techFirstUnlockedTurn.${t}`)),
  }
}

/** @param {unknown} raw @param {string} at @returns {Observation} */
function decodeObservation(raw, at) {
  const o = exactObject(raw, ["economy", "tiles", "units", "vp"], at)
  const tiles = itfMap(o.tiles, itfInt, `${at}.tiles`)
  expectKeys(tiles, ALL_TILES.map(String), `${at}.tiles`)
  const units = itfMap(o.units, itfStr, `${at}.units`)
  expectKeys(units, UNIT_IDS, `${at}.units`)
  const economy = itfMap(o.economy, itfStr, `${at}.economy`)
  expectKeys(economy, PLAYERS, `${at}.economy`)
  return {
    tiles: mapValues(tiles, (r, t) => {
      const w = `${at}.tiles.${t}`
      const ot = exactObject(r, ["tile", "visibility"], w)
      return { visibility: itfEnum(ot.visibility, VISIBILITIES, `${w}.visibility`), tile: decodeTile(ot.tile, `${w}.tile`) }
    }),
    units: mapValues(units, (r, id) => {
      const w = `${at}.units.${id}`
      const ou = exactObject(r, ["hp", "pos", "seen"], w)
      return { seen: itfBool(ou.seen, `${w}.seen`), pos: itfInt(ou.pos, `${w}.pos`), hp: itfInt(ou.hp, `${w}.hp`) }
    }),
    economy: mapValues(economy, (r, q) => {
      const w = `${at}.economy.${q}`
      const e = exactObject(r, ["connectedTiles", "exploredRuinsCount", "science", "shown", "treasury"], w)
      return {
        shown: itfBool(e.shown, `${w}.shown`), treasury: itfInt(e.treasury, `${w}.treasury`), science: itfInt(e.science, `${w}.science`),
        connectedTiles: sortedUnique(itfSet(e.connectedTiles, itfInt, `${w}.connectedTiles`)), exploredRuinsCount: itfInt(e.exploredRuinsCount, `${w}.exploredRuinsCount`),
      }
    }),
    vp: decodeVp(o.vp, `${at}.vp`),
  }
}

/** 霧の1次変数。 @param {Record<string, any>} state @returns {Fog} */
function decodeFog(state) {
  return {
    explored: mapValues(byPlayerOf(state, "explored"), (raw, p) => sortedUnique(itfSet(raw, itfInt, `explored.${p}`))),
    snapshots: mapValues(byPlayerOf(state, "snapshots"), (raw, p) => mapValues(itfMap(raw, itfInt, `snapshots.${p}`), (r, t) => decodeTile(r, `snapshots.${p}.${t}`))),
    observation: mapValues(byPlayerOf(state, "observation"), (raw, p) => decodeObservation(raw, `observation.${p}`)),
  }
}

/** @param {Record<string, any>} state @param {number} index @returns {F6State} */
function decodeState(state, index) {
  checkVariableSet(state, `状態${index}`)
  return { core: decodeCore(state), fog: decodeFog(state) }
}

/** F5 チェッカーへ渡す形（観測18項目＋補助3変数の名前だけ）に写す。 @param {Record<string, any>} state */
function asF5State(state) {
  /** @type {Record<string, any>} */
  const out = {}
  for (const name of F6_OBSERVED_VARIABLES) out[`f6::f5_machine::${name}`] = variable(state, name)
  for (const name of F6_AUXILIARY_VARIABLES) out[`f6::f5_machine::${name}`] = null
  return out
}

/** 霧の各変数を、計算し直した値と比べる（explored → snapshots → observation の順）。 @param {Fog} got @param {Fog} want @param {string} where */
function compareFog(got, want, where) {
  for (const name of /** @type {const} */ (["explored", "snapshots", "observation"])) {
    for (const p of PLAYERS) {
      if (!same(got[name][p], want[name][p])) {
        throw new Error(`${where}: ${name}（${p}）が霧の同期規則（M5a-02〜M5a-05）と一致しません: ${JSON.stringify(canon(got[name][p]))} ≠ ${JSON.stringify(canon(want[name][p]))}`)
      }
    }
  }
}

/**
 * 状態列を確かめ、コアの遷移（F5 チェッカーの分類）を返す。状態0は初期状態（コアと霧）と一致すること。
 * @param {F6Instance} inst @param {Record<string, any>[]} states @returns {{ decoded: F6State[], transitions: any[] }}
 */
function verifyTrace(inst, states) {
  const decoded = states.map((s, i) => decodeState(s, i))
  /** @type {any[]} */
  const transitions = classifyF5Transitions(states.map(asF5State), CORE_INSTANCE)
  transitions.forEach((t, i) => {
    if (!allowed(inst, t)) throw new Error(`状態${i}→${i + 1}: ${t.kind}（${t.unit ?? t.player}${t.tech ? ` ${t.tech}` : ""}）はインスタンス ${inst.name} で許されない操作です`)
  })
  const first = /** @type {F6State} */ (decoded[0])
  const init = initialF6State(inst.name)
  if (!same(first.core, init.core)) throw new Error("状態0のコアが F6 の初期状態と一致しません")
  compareFog(first.fog, init.fog, "状態0（初期の霧 M5a-04）")
  decoded.slice(1).forEach((s, i) => compareFog(s.fog, syncF6Fog(/** @type {F6State} */ (decoded[i]).fog, s.core, inst.fogEnabled), `状態${i + 1}`))
  return { decoded, transitions }
}

/** 連続する状態どうしの差から各ステップを分類し、霧を確かめる（状態0の初期一致も求める）。 @param {Record<string, any>[]} states @param {string} instanceKey */
export function classifyF6Transitions(states, instanceKey) {
  return verifyTrace(instanceOf(instanceKey), states).transitions
}

// ---- Witness の判定（計算し直した視界と、確かめた霧・遷移だけを使う） ----

/** @typedef {{ inst: F6Instance, states: F6State[], transitions: any[] }} Ctx */

/** @param {Ctx} ctx @param {number} i @param {string} p */
const visAt = (ctx, i, p) => f6VisibleTiles(/** @type {F6State} */ (ctx.states[i]).core, p, ctx.inst.fogEnabled)
/** @param {Ctx} ctx @param {number} i @param {string} p @returns {Observation} */
const obsAt = (ctx, i, p) => /** @type {Observation} */ (/** @type {F6State} */ (ctx.states[i]).fog.observation[p])
/** @param {Ctx} ctx @param {number} i @param {string} p @returns {number[]} */
const exploredAt = (ctx, i, p) => /** @type {number[]} */ (/** @type {F6State} */ (ctx.states[i]).fog.explored[p])
/** 観測に見えている敵の部隊が、その時点で未探索マスの上にいる。 @param {Ctx} ctx @param {number} i @param {string} p */
const seesOnUnexplored = (ctx, i, p) => UNIT_IDS.some((id) => {
  const o = obsAt(ctx, i, p)
  const u = /** @type {ObservedUnit} */ (o.units[id])
  return playerOf(id) !== p && u.seen && o.tiles[u.pos]?.visibility === "Unexplored"
})
/** 勢力 q の経済（資金・科学）が遷移 i で変わった。 @param {Ctx} ctx @param {number} i @param {string} q */
const economyChanged = (ctx, i, q) => {
  const b = /** @type {F6State} */ (ctx.states[i]).core
  const a = /** @type {F6State} */ (ctx.states[i + 1]).core
  return b.treasury[q] !== a.treasury[q] || b.science[q] !== a.science[q]
}
/** 遷移 i の間、p の観測が1ビットも変わらず、相手の経済が秘匿されたまま。 @param {Ctx} ctx @param {number} i @param {string} p */
const hiddenAcross = (ctx, i, p) => same(obsAt(ctx, i, p), obsAt(ctx, i + 1, p)) && !(/** @type {EconomyView} */ (obsAt(ctx, i + 1, p).economy[opponent(p)])).shown

/** @type {Record<string, (ctx: Ctx) => boolean>} */
const WITNESSES = {
  // 移動で新しく Visible になった通過マスの周囲に未探索のマスが残り（通過中は開かない）、その勢力の手番終了でそのマスが初めて探索済みになる。
  "W6-01": (ctx) => ctx.transitions.some((m, i) => {
    if (m.kind !== "move" || visAt(ctx, i, m.player).includes(m.to) || !visAt(ctx, i + 1, m.player).includes(m.to)) return false
    const hidden = neighborsOf(m.to).filter((n) => !exploredAt(ctx, i + 1, m.player).includes(n) && obsAt(ctx, i + 1, m.player).tiles[n]?.visibility === "Unexplored")
    if (hidden.length === 0) return false
    return ctx.transitions.some((e, j) => j > i && e.kind === "end" && e.player === m.player &&
      hidden.some((n) => !exploredAt(ctx, j, m.player).includes(n) && exploredAt(ctx, j + 1, m.player).includes(n) && visAt(ctx, j + 1, m.player).includes(n)))
  }),
  // 一度 Visible だったマスが再暗転し、その間に真の値が変わってもスナップショット（観測）は旧値のまま、のちに再び Visible になって最新へ更新される。
  "W6-02": (ctx) => PLAYERS.some((p) => ALL_TILES.some((t) => ctx.states.some((s, i) => {
    if (visAt(ctx, i, p).includes(t) || !s.fog.explored[p]?.includes(t)) return false
    const shown = /** @type {ObservedTile} */ (obsAt(ctx, i, p).tiles[t])
    const stale = shown.visibility === "Explored" && !same(shown.tile, s.core.tiles[t])
    if (!stale) return false
    const seenBefore = ctx.states.some((_, h) => h < i && visAt(ctx, h, p).includes(t))
    const refreshed = ctx.states.some((x, j) => j > i && visAt(ctx, j, p).includes(t) && same(obsAt(ctx, j, p).tiles[t]?.tile, x.core.tiles[t]))
    return seenBefore && refreshed
  }))),
  // 1歩外の視認で未探索マスの上の敵部隊を見て、見えている敵部隊を長距離攻撃し、敵部隊が生きたまま見えなくなる。
  "W6-03": (ctx) => PLAYERS.some((p) => {
    const seen = ctx.states.some((_, i) => seesOnUnexplored(ctx, i, p))
    const ranged = ctx.transitions.some((r, i) => r.kind === "ranged" && r.player === p && UNIT_IDS.some((id) => {
      const u = /** @type {any} */ (ctx.states[i]).core.units[id]
      return playerOf(id) !== p && isAlive(u) && u.pos === r.to && obsAt(ctx, i, p).units[id]?.seen === true &&
        atRange2(r.from, r.to) && f6UnitSightTiles(/** @type {any} */ (ctx.states[i]).core, p, ctx.inst.fogEnabled).includes(r.to)
    }))
    const lost = ctx.transitions.some((_, i) => UNIT_IDS.some((id) => playerOf(id) !== p && obsAt(ctx, i, p).units[id]?.seen === true &&
      isAlive(/** @type {any} */ (ctx.states[i + 1]).core.units[id]) && obsAt(ctx, i + 1, p).units[id]?.seen === false))
    return seen && ranged && lost
  }),
  // 相手の追加研究（資金・科学の変化）と技術の解禁の間、相手の経済が秘匿されたまま観測が1ビットも変わらない。
  "W6-04": (ctx) => PLAYERS.some((p) => {
    const q = opponent(p)
    const research = ctx.transitions.some((r, i) => r.kind === "research" && r.player === q && economyChanged(ctx, i, q) && hiddenAcross(ctx, i, p))
    const unlock = ctx.transitions.some((u, i) => u.kind === "unlock" && u.player === q && /** @type {any} */ (ctx.states[i + 1]).core.status === "Playing" && hiddenAcross(ctx, i, p))
    return research && unlock
  }),
  // 首都陥落か科学勝利で決着した瞬間に、直前まで霧があった両勢力の観測が、全マス Visible（真の値）・全生存部隊・両勢力の経済と VP の公開になる。
  "W6-05": (ctx) => ctx.transitions.some((_, i) => {
    const b = /** @type {F6State} */ (ctx.states[i])
    const a = /** @type {F6State} */ (ctx.states[i + 1])
    if (b.core.status !== "Playing" || a.core.status !== "Finished" || !["CapitalFall", "ScienceVictory"].includes(a.core.victoryReason)) return false
    const fogBefore = PLAYERS.some((p) => ALL_TILES.some((t) => obsAt(ctx, i, p).tiles[t]?.visibility !== "Visible") || !obsAt(ctx, i, p).economy[opponent(p)]?.shown)
    const allOpen = PLAYERS.every((p) => {
      const o = obsAt(ctx, i + 1, p)
      return ALL_TILES.every((t) => o.tiles[t]?.visibility === "Visible" && same(o.tiles[t]?.tile, a.core.tiles[t])) &&
        PLAYERS.every((q) => o.economy[q]?.shown && o.economy[q]?.treasury === a.core.treasury[q] && o.economy[q]?.science === a.core.science[q]) &&
        a.core.vpBreakdown !== null && same(o.vp, a.core.vpBreakdown) &&
        UNIT_IDS.every((id) => !isAlive(a.core.units[id]) || o.units[id]?.seen === true)
    })
    return fogBefore && allOpen
  }),
  // 霧なし（fogEnabled = false）では、進行中も全マス Visible・全生存部隊・両勢力の経済が公開され、変わった経済がそのまま相手の観測に載る。
  "W6-06": (ctx) => !ctx.inst.fogEnabled && ctx.states.every((s, i) => PLAYERS.every((p) => ALL_TILES.every((t) => obsAt(ctx, i, p).tiles[t]?.visibility === "Visible") &&
    UNIT_IDS.every((id) => !isAlive(s.core.units[id]) || obsAt(ctx, i, p).units[id]?.seen === true))) &&
    ctx.transitions.some((_, i) => PLAYERS.some((q) => {
      const a = /** @type {F6State} */ (ctx.states[i + 1])
      return a.core.status === "Playing" && economyChanged(ctx, i, q) &&
        PLAYERS.every((p) => obsAt(ctx, i + 1, p).economy[q]?.shown === true && obsAt(ctx, i + 1, p).economy[q]?.treasury === a.core.treasury[q] && obsAt(ctx, i + 1, p).economy[q]?.science === a.core.science[q])
    })),
}

/**
 * 反例で Witness の事象が起きていなければ例外にする。成功時は状態列の説明を返す。
 * @param {string} name @param {Record<string, any>[]} states
 */
export function checkF6Witness(name, states) {
  const check = WITNESSES[name]
  const key = F6_WITNESS_INSTANCE[name]
  if (!check || !key) throw new Error(`${name} は定義されていません`)
  if (!Array.isArray(states) || states.length === 0) throw new Error("状態がありません")
  const inst = instanceOf(key)
  const { decoded, transitions } = verifyTrace(inst, states)
  if (!check({ inst, states: decoded, transitions })) throw new Error(`${name} の事象が反例の状態遷移で確認できません`)
  return describe(inst, decoded, transitions)
}

/** 生 ITF テキスト版（重複メンバーを JSON.parse の上書きより前に拒否してから確かめる）。 @param {string} name @param {string} text */
export function checkF6WitnessText(name, text) {
  return checkF6Witness(name, parseStrictItfJson(text, name).states)
}

/** 状態列で起きたことを1行で書く。 @param {Record<string, any>[]} states @param {string} instanceKey */
export function describeF6Trace(states, instanceKey) {
  const inst = instanceOf(instanceKey)
  const { decoded, transitions } = verifyTrace(inst, states)
  return describe(inst, decoded, transitions)
}

/** @param {F6Instance} inst @param {F6State[]} decoded @param {any[]} transitions */
function describe(inst, decoded, transitions) {
  const last = /** @type {F6State} */ (decoded.at(-1))
  const steps = transitions.map((t) => {
    if (t.kind === "move") return `${t.unit} ${t.from}→${t.to}`
    if (t.kind === "attack") return `攻撃 ${t.unit}→${t.to}（${t.dealt}${t.killed ? "・撃破" : ""}）`
    if (t.kind === "ranged") return `射撃 ${t.unit}@${t.from}→${t.to}（${t.dealt}${t.killed ? "・撃破" : ""}）`
    if (t.kind === "build") return `建設 ${t.unit}@${t.tile} ${t.facility}`
    if (t.kind === "recruit") return t.outcome === "placed" ? `徴兵 ${t.unit}@${t.tile}` : "徴兵不発"
    if (t.kind === "unlock") return `解禁(${t.player}) ${t.tech}${t.victory ? "・科学勝利" : ""}`
    if (t.kind === "research") return `追加研究(${t.player}) +${t.gained}`
    if (t.kind === "end") return `手番終了(${t.player})`
    return `決着後(${t.player})`
  })
  const explored = PLAYERS.map((p) => `${p}[${(last.fog.explored[p] ?? []).join(",")}]`).join("・")
  return `反例${decoded.length}状態（${inst.name}・${inst.fogEnabled ? "霧あり" : "霧なし"}）、T${last.core.turn} ${last.core.status}/${last.core.victoryReason}、` +
    `探索済み ${explored}、${steps.join(" / ") || "遷移なし"}`
}
