// M4a F4（7地形・施設3種・徴兵・行動枠拡張・科学基礎・近接クリティカル、BOARD_2X6_F4）の Witness 反例 ITF を、Quint の式を使わずに確かめる。
//
// 生 ITF を scripts/itf-strict.mjs で厳格にデコードし（重複キー・異型キー・未知タグ・余分な項目を拒否）、各状態の観測16項目
// （turn・activePlayer・phase・remainingSlots・maxSlotsThisTurn・status・winner・victoryReason・units（10項目）・tiles（8項目）・
// treasury・science・exploredRuinsCount・connectedTiles・defeatedEnemyCount・vpBreakdown）を欠けなく読む。
// 1状態ごとの整合（部隊の手番中だけの項目・徴兵した部隊の行動不可・消滅・積み重ね・海の非領有と施設なし・遺跡の探索数・道路の閾値・
// 撃破数・行動枠の上限・決着と拡張 VP 内訳の整合）に加え、connectedTiles が盤面と部隊位置から独立に再計算した補給接続と一致することを確かめる。
// 連続する状態 states[i] → states[i+1] は、states[i] から規則どおりに作れる次の状態（1歩移動・近接攻撃（クリティカルの有無）・
// 施設建設・徴兵（出現／不発）・手番終了、決着後は無変化）を列挙し、観測16項目が完全に一致する操作がちょうど1つのときだけ
// その操作として分類する（クリティカルの有無だけが違い結果が同じ攻撃は1つにまとめ、crit を null にする）。
// 手番終了では①〜⑧（formal/f4_domestic_combat.qnt の冒頭）をこの中で計算し直し、精算（領有・先着・遺跡・防衛施設の破壊・
// 安定生産・回復）を遷移に付ける。完全な Witness（checkF4Witness）では、状態0が F4 の init と一致することも求める。
// モデルの検査用の補助変数（lastAction・frozen・history）は、あることだけを確かめ、中身は判定に使わない。

import { exactObject, expectKeys, isPlainObject, itfBool, itfEnum, itfInt, itfMap, itfOwner, itfSet, itfStr, itfTagged, itfUnit, mapValues, parseStrictItfJson, variable } from "./itf-strict.mjs"

/**
 * @typedef {{ owner: string, pos: number, hp: number, mp: number, actedThisTurn: boolean, hasMovedThisTurn: boolean,
 *   visitedThisTurn: number[], stationedAtTurnStart: number, newlyRecruited: boolean, deployed: boolean }} UnitView
 * @typedef {{ owner: string | null, traffic: number, hasRoad: boolean, harvestedThisTurn: boolean, ruinsExplored: boolean,
 *   economicFacility: boolean, scienceFacility: boolean, defenseFacility: boolean }} TileView
 * @typedef {{ connectedTiles: number, defeatedEnemies: number, enclaveTiles: number, facilities: number, ruins: number,
 *   science: number, total: number, treasury: number }} VpView
 * @typedef {object} F4State
 * @property {number} turn
 * @property {string} activePlayer
 * @property {string} phase
 * @property {number} remainingSlots
 * @property {number} maxSlotsThisTurn
 * @property {string} status
 * @property {string} winner
 * @property {string} victoryReason
 * @property {Record<string, UnitView>} units
 * @property {Record<string, TileView>} tiles
 * @property {Record<string, number>} treasury
 * @property {Record<string, number>} science
 * @property {Record<string, number>} exploredRuinsCount
 * @property {Record<string, number[]>} connectedTiles
 * @property {Record<string, number>} defeatedEnemyCount
 * @property {Record<string, VpView> | null} vpBreakdown
 */
/**
 * 手番終了の精算（チェッカーが計算し直したもの）。treasury・science は手番の勢力の増分。
 * @typedef {{ player: string, captured: number[], first: number[], ruins: number[], destroyed: number[], stableConnected: number[],
 *   stableEnclave: number[], healed: Record<string, number>, capitalFell: boolean, treasury: number, science: number }} Settlement
 * @typedef {{ kind: "move", index: number, player: string, unit: string, from: number, to: number }
 *   | { kind: "attack", index: number, player: string, unit: string, from: number, to: number, crit: boolean | null, dealt: number,
 *       taken: number, killed: boolean, attackerDied: boolean, hill: boolean, forest: boolean, defense: boolean, raw: number }
 *   | { kind: "build", index: number, player: string, unit: string, tile: number, facility: string }
 *   | { kind: "recruit", index: number, player: string, outcome: "placed" | "misfired", unit?: string, tile?: number }
 *   | { kind: "end", index: number, player: string, turn: number, settlement: Settlement }
 *   | { kind: "stay", index: number, player: string }} Transition
 * @typedef {{ name: string, maxTurns: number, plottable: string[], recruiters: string[], allowCrit: boolean }} F4Instance
 */

// F4_MODEL_CONFIG（formal/f4_domestic_combat.qnt と同じ値。2倍整数スケール）。
const CFG = Object.freeze({
  slotsPerTurn: 3, slotThresholds: [6, 12], initialTreasury: 4, initialScience: 0,
  connectedIncome: 2, enclaveIncome: 1, firstArrivalIncome: 1, healAmount: 1,
  capitalScience: 1, forestReduce: 1, hillBonus: 1, defenseReduce: 1, critBonus: 1,
  resFirstT: 1, resConnT: 2, resEncT: 1, resFirstS: 1, resConnS: 2, resEncS: 1, ruinsT: 4, ruinsS: 4,
  ecoCost: 4, sciCost: 4, defCost: 4, ecoConn: 2, ecoEnc: 1, sciConn: 2, sciEnc: 1,
  recruitCost: 4, misfireT: 2, misfireS: 2,
  vpConnected: 4, vpEnclave: 2, vpTreasury: 1, vpDefeat: 4, vpFacility: 3, vpScience: 1, vpRuins: 3,
  economicTiles: 5, economicTreasury: 20,
})
const INITIAL_HP = 4
const ATK = 2
const MOVE_LIMIT = 2
const ROAD_THRESHOLD = 2
const OFF_BOARD = -1
const MAX_UNITS_PER_PLAYER = 3
const PLAYERS = ["A", "B"]
const UNIT_IDS = ["A0", "A1", "A2", "B0", "B1", "B2"]
const PHASES = ["PlayerTurn", "GameOver"]
const STATUSES = ["Playing", "Finished"]
const WINNERS = ["NoWinner", "WinnerA", "WinnerB", "Draw"]
const REASONS = ["NoReason", "CapitalFall", "EconomicVictory", "VpVictory", "DrawResult"]
const UNIT_FIELDS = ["actedThisTurn", "deployed", "hasMovedThisTurn", "hp", "mp", "newlyRecruited", "owner", "pos", "stationedAtTurnStart", "visitedThisTurn"]
const TILE_FIELDS = ["defenseFacility", "economicFacility", "harvestedThisTurn", "hasRoad", "owner", "ruinsExplored", "scienceFacility", "traffic"]
const VP_FIELDS = ["connectedTiles", "defeatedEnemies", "enclaveTiles", "facilities", "ruins", "science", "total", "treasury"]
const FACILITIES = /** @type {const} */ ([["Economic", "economicFacility"], ["Science", "scienceFacility"], ["Defense", "defenseFacility"]])

/** 観測16項目。 */
export const F4_OBSERVED_VARIABLES = Object.freeze([
  "turn", "activePlayer", "phase", "remainingSlots", "maxSlotsThisTurn", "status", "winner", "victoryReason", "units", "tiles",
  "treasury", "science", "exploredRuinsCount", "connectedTiles", "defeatedEnemyCount", "vpBreakdown",
])
/** 検査用の補助変数（あることだけを確かめ、読まない）。 */
export const F4_AUXILIARY_VARIABLES = Object.freeze(["lastAction", "frozen", "history"])

// formal/f4_domestic_combat.qnt の BOARD_2X6_F4（odd-r 2行×6列）。5・6 は海、A 首都 0・B 首都 11。
export const F4_BOARD = Object.freeze({
  tileIds: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  land: [0, 1, 2, 3, 4, 7, 8, 9, 10, 11],
  edges: /** @type {[number, number][]} */ ([
    [0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [6, 7], [7, 8], [8, 9], [9, 10], [10, 11],
    [0, 6], [1, 6], [1, 7], [2, 7], [2, 8], [3, 8], [3, 9], [4, 9], [4, 10], [5, 10], [5, 11],
  ]),
  feature: /** @type {Record<number, string>} */ ({
    0: "Plain", 1: "Resource", 2: "Hill", 3: "Ruins", 4: "Forest", 5: "Plain", 6: "Plain", 7: "Forest", 8: "Ruins", 9: "Hill", 10: "Resource", 11: "Plain",
  }),
  capitals: /** @type {Record<string, number>} */ ({ A: 0, B: 11 }),
  territory: /** @type {Record<number, string | null>} */ ({ 0: "A", 1: "A", 10: "B", 11: "B" }),
  placement: /** @type {Record<string, number>} */ ({ A0: 0, A1: 1, B0: 11, B1: 10 }),
})
const BOARD = F4_BOARD

/** F4 のインスタンス（formal/f4_domestic_combat.qnt・formal/witnesses/f4_witnesses.qnt と同じ設定）。 @type {Record<string, F4Instance>} */
export const F4_INSTANCES = Object.freeze({
  f4_mbt: { name: "f4_mbt", maxTurns: 2, plottable: UNIT_IDS, recruiters: PLAYERS, allowCrit: true },
  f4_main: { name: "f4_main", maxTurns: 1, plottable: UNIT_IDS, recruiters: PLAYERS, allowCrit: true },
  f4_two_turns: { name: "f4_two_turns", maxTurns: 2, plottable: ["A1", "B1"], recruiters: [], allowCrit: true },
  f4_recruit: { name: "f4_recruit", maxTurns: 2, plottable: ["A1", "A2"], recruiters: ["A"], allowCrit: false },
  f4_witnesses_main: { name: "f4_witnesses_main", maxTurns: 3, plottable: ["A0", "A1", "A2", "B1"], recruiters: PLAYERS, allowCrit: false },
  f4_witnesses_facility: { name: "f4_witnesses_facility", maxTurns: 4, plottable: ["A1", "B1"], recruiters: [], allowCrit: false },
  f4_witnesses_crit: { name: "f4_witnesses_crit", maxTurns: 1, plottable: ["A1", "B1"], recruiters: [], allowCrit: true },
  // M4a-T03 の戦闘補完トレース（tests/mbt/models/f4_combat_mbt.qnt。f4_machine をこの定数で使い、step の値域だけを絞る）。
  f4_combat_mbt: { name: "f4_combat_mbt", maxTurns: 3, plottable: UNIT_IDS, recruiters: [], allowCrit: true },
})

export const F4_WITNESS_NAMES = Object.freeze(["W4-01", "W4-02", "W4-03", "W4-04", "W4-05", "W4-06", "W4-07", "W4-08"])

/** Witness ごとのインスタンス。 @type {Readonly<Record<string, string>>} */
export const F4_WITNESS_INSTANCE = Object.freeze({
  "W4-01": "f4_witnesses_main", "W4-02": "f4_witnesses_facility", "W4-03": "f4_witnesses_main", "W4-04": "f4_witnesses_main",
  "W4-05": "f4_witnesses_main", "W4-06": "f4_witnesses_main", "W4-07": "f4_witnesses_main", "W4-08": "f4_witnesses_crit",
})

/** @param {string} key */
function instanceOf(key) {
  const inst = F4_INSTANCES[key]
  if (!inst) throw new Error(`インスタンス ${key} は定義されていません`)
  return inst
}

/** @param {number} x @param {number} y */
const isAdjacent = (x, y) => BOARD.edges.some(([s, t]) => (s === x && t === y) || (s === y && t === x))
/** @param {number} t */
const neighborsOf = (t) => BOARD.tileIds.filter((u) => isAdjacent(t, u))
/** @param {number} t */
const isLand = (t) => BOARD.land.includes(t)
/** @param {string} p */
const opponent = (p) => (p === "A" ? "B" : "A")
/** @param {string} id */
const playerOf = (id) => id.slice(0, 1)
/** @param {UnitView} u */
const isAlive = (u) => u.hp > 0
/** @param {number[]} xs */
const sorted = (xs) => [...xs].sort((x, y) => x - y)
/** @param {string} w */
const winnerPlayer = (w) => (w === "WinnerA" ? "A" : w === "WinnerB" ? "B" : null)
/** 手番開始時の所持金による行動枠の上限（D-05）。 @param {number} tr */
const slotsFor = (tr) => CFG.slotsPerTurn + CFG.slotThresholds.filter((th) => tr >= th).length
/** @param {TileView} tile */
const facilityCount = (tile) => FACILITIES.filter(([, f]) => tile[f]).length
/** @param {string} kind */
const facilityCost = (kind) => (kind === "Economic" ? CFG.ecoCost : kind === "Science" ? CFG.sciCost : CFG.defCost)
const MAX_SLOTS = CFG.slotsPerTurn + CFG.slotThresholds.length

// ---- デコード ----

/** 状態の変数名（接頭辞を除いた末尾名）が観測16項目と補助3変数ちょうどであることを確かめる。 @param {Record<string, any>} state @param {string} where */
function checkVariableSet(state, where) {
  if (!isPlainObject(state)) throw new Error(`${where} がオブジェクトではありません`)
  const locals = Object.keys(state).filter((k) => k !== "#meta" && !k.startsWith("mbt::")).map((k) => k.split("::").at(-1))
  const want = [...F4_OBSERVED_VARIABLES, ...F4_AUXILIARY_VARIABLES].sort()
  if (JSON.stringify([...locals].sort()) !== JSON.stringify(want)) {
    throw new Error(`${where} の変数 ${JSON.stringify([...locals].sort())} が F4 の19変数 ${JSON.stringify(want)} と一致しません`)
  }
}

/** @param {unknown} raw @param {string} at @returns {UnitView} */
function decodeUnit(raw, at) {
  const u = exactObject(raw, UNIT_FIELDS, at)
  return {
    owner: itfStr(u.owner, `${at}.owner`), pos: itfInt(u.pos, `${at}.pos`), hp: itfInt(u.hp, `${at}.hp`), mp: itfInt(u.mp, `${at}.mp`),
    actedThisTurn: itfBool(u.actedThisTurn, `${at}.actedThisTurn`), hasMovedThisTurn: itfBool(u.hasMovedThisTurn, `${at}.hasMovedThisTurn`),
    visitedThisTurn: sorted(itfSet(u.visitedThisTurn, itfInt, `${at}.visitedThisTurn`)),
    stationedAtTurnStart: itfInt(u.stationedAtTurnStart, `${at}.stationedAtTurnStart`),
    newlyRecruited: itfBool(u.newlyRecruited, `${at}.newlyRecruited`), deployed: itfBool(u.deployed, `${at}.deployed`),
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

/** @param {unknown} raw @returns {Record<string, VpView> | null} */
function decodeVp(raw) {
  const { tag, value } = itfTagged(raw, "vpBreakdown")
  if (tag === "NoVp") { itfUnit(value, "vpBreakdown.value"); return null }
  if (tag !== "VpOf") throw new Error(`vpBreakdown のタグ ${tag} が NoVp / VpOf ではありません`)
  const byPlayer = itfMap(value, itfStr, "vpBreakdown.value")
  expectKeys(byPlayer, PLAYERS, "vpBreakdown.value")
  return mapValues(byPlayer, (r, p) => {
    const at = `vpBreakdown.${p}`
    const rec = exactObject(r, VP_FIELDS, at)
    return /** @type {VpView} */ (Object.fromEntries(VP_FIELDS.map((f) => [f, itfInt(rec[f], `${at}.${f}`)])))
  })
}

/** @param {Record<string, any>} state @param {string} name */
function byPlayerOf(state, name) {
  const m = itfMap(variable(state, name), itfStr, name)
  expectKeys(m, PLAYERS, name)
  return /** @type {Record<string, unknown>} */ (m)
}

/** @param {Record<string, any>} state @param {number} index @returns {F4State} */
function decodeState(state, index) {
  checkVariableSet(state, `状態${index}`)
  const units = itfMap(variable(state, "units"), itfStr, "units")
  const tiles = itfMap(variable(state, "tiles"), itfInt, "tiles")
  expectKeys(units, UNIT_IDS, "units")
  expectKeys(tiles, BOARD.tileIds.map(String), "tiles")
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
    connectedTiles: mapValues(byPlayerOf(state, "connectedTiles"), (raw, p) => sorted(itfSet(raw, itfInt, `connectedTiles.${p}`))),
    defeatedEnemyCount: ints("defeatedEnemyCount"),
    vpBreakdown: decodeVp(variable(state, "vpBreakdown")),
  }
}

// ---- 補給接続（M3-04 / C-01）と VP の独立な再計算 ----

/** @param {F4State} s @param {number} t */
const occupantOf = (s, t) => UNIT_IDS.find((id) => isAlive(/** @type {UnitView} */ (s.units[id])) && s.units[id]?.pos === t)
/** @param {F4State} s @param {number} t */
const tileOf = (s, t) => /** @type {TileView} */ (s.tiles[t])
/** @param {F4State} s @param {string} id */
const unitOf = (s, id) => /** @type {UnitView} */ (s.units[id])
/** @param {Record<string, number>} m @param {string} p */
const num = (m, p) => /** @type {number} */ (m[p])

/** 勢力 p の補給が通れるマス: 敵の生存部隊がいない、かつ自領か、道路のある中立マス。 @param {F4State} s @param {string} p @param {number} t */
function supplyPassable(s, p, t) {
  const tile = tileOf(s, t)
  const occ = occupantOf(s, t)
  const enemy = occ !== undefined && s.units[occ]?.owner !== p
  return !enemy && (tile.owner === p || (tile.owner === null && tile.hasRoad))
}

/** 首都からの幅優先探索で、補給が届く自領を求める（昇順）。 @param {F4State} s @param {string} p */
export function f4ConnectedTilesOf(s, p) {
  const cap = /** @type {number} */ (BOARD.capitals[p])
  if (!supplyPassable(s, p, cap)) return []
  const seen = new Set([cap])
  const queue = [cap]
  while (queue.length > 0) {
    const t = /** @type {number} */ (queue.shift())
    for (const u of neighborsOf(t)) if (!seen.has(u) && supplyPassable(s, p, u)) { seen.add(u); queue.push(u) }
  }
  return sorted([...seen].filter((t) => s.tiles[t]?.owner === p))
}

/** @param {F4State} s */
const recomputeConnected = (s) => Object.fromEntries(PLAYERS.map((p) => [p, f4ConnectedTilesOf(s, p)]))
/** @param {F4State} s @param {string} p */
const ownedLand = (s, p) => BOARD.land.filter((t) => s.tiles[t]?.owner === p)

/** 10T VP（M4a-07）: 接続×4＋飛地×2＋資金×1＋撃破×4＋施設数×3＋科学×1＋遺跡×3。 @param {F4State} s @param {string} p @returns {VpView} */
export function f4VpOf(s, p) {
  const c = (s.connectedTiles[p] ?? []).length
  const e = ownedLand(s, p).length - c
  const r = {
    connectedTiles: CFG.vpConnected * c, enclaveTiles: CFG.vpEnclave * e, treasury: CFG.vpTreasury * num(s.treasury, p),
    defeatedEnemies: CFG.vpDefeat * num(s.defeatedEnemyCount, p),
    facilities: CFG.vpFacility * ownedLand(s, p).reduce((acc, t) => acc + facilityCount(tileOf(s, t)), 0),
    science: CFG.vpScience * num(s.science, p), ruins: CFG.vpRuins * num(s.exploredRuinsCount, p),
  }
  const all = { ...r, total: r.connectedTiles + r.enclaveTiles + r.treasury + r.defeatedEnemies + r.facilities + r.science + r.ruins }
  return /** @type {VpView} */ (Object.fromEntries(VP_FIELDS.map((f) => [f, /** @type {any} */ (all)[f]])))
}

/** 徴兵の出現候補（D-09）: 自軍首都と、首都に隣接し補給接続している自国陸マスのうち空きのマス。 @param {F4State} s @param {string} p */
function recruitCandidates(s, p) {
  const cap = /** @type {number} */ (BOARD.capitals[p])
  return BOARD.land.filter((t) => s.tiles[t]?.owner === p && (t === cap || (isAdjacent(cap, t) && (s.connectedTiles[p] ?? []).includes(t))) && occupantOf(s, t) === undefined)
}

// ---- 1状態の整合 ----

/** @param {F4Instance} inst @param {F4State} s @param {number} index */
function validateState(inst, s, index) {
  /** @param {boolean} cond @param {string} message */
  const need = (cond, message) => { if (!cond) throw new Error(`状態${index}: ${message}`) }
  need(PLAYERS.includes(s.activePlayer), `activePlayer ${s.activePlayer} が A / B ではありません`)
  need(1 <= s.turn && s.turn <= inst.maxTurns, `turn ${s.turn} が 1〜${inst.maxTurns} の外です`)
  const playing = s.status === "Playing"
  need(playing === (s.winner === "NoWinner") && playing === (s.victoryReason === "NoReason"),
    `status ${s.status}・winner ${s.winner}・victoryReason ${s.victoryReason} が整合しません`)
  need((s.winner === "Draw") === (s.victoryReason === "DrawResult"), `winner ${s.winner} と victoryReason ${s.victoryReason} の引き分けが整合しません`)
  need(playing === (s.phase === "PlayerTurn"), `phase ${s.phase} が status ${s.status} と整合しません`)
  if (playing) {
    need(CFG.slotsPerTurn <= s.maxSlotsThisTurn && s.maxSlotsThisTurn <= MAX_SLOTS, `行動枠の上限 ${s.maxSlotsThisTurn} が範囲外です`)
    need(0 <= s.remainingSlots && s.remainingSlots <= s.maxSlotsThisTurn, `行動枠の残り ${s.remainingSlots} が範囲外です`)
  } else {
    need(s.remainingSlots === 0 && s.maxSlotsThisTurn === 0, `決着後の行動枠 ${s.remainingSlots}/${s.maxSlotsThisTurn} が 0 ではありません`)
  }
  const acted = UNIT_IDS.filter((id) => s.units[id]?.owner === s.activePlayer && s.units[id]?.actedThisTurn).length
  need(acted <= s.maxSlotsThisTurn - s.remainingSlots, `行動済みの部隊 ${acted} 体が使った行動枠 ${s.maxSlotsThisTurn - s.remainingSlots} を超えています`)
  for (const p of PLAYERS) need(UNIT_IDS.filter((id) => playerOf(id) === p && s.units[id]?.deployed).length <= MAX_UNITS_PER_PLAYER, `${p} の部隊が ${MAX_UNITS_PER_PLAYER} 体を超えています`)
  for (const id of UNIT_IDS) {
    const u = unitOf(s, id)
    const at = `units.${id}`
    need(u.owner === playerOf(id), `${at}.owner が ${playerOf(id)} ではありません`)
    const resting = !playing || u.owner !== s.activePlayer || !isAlive(u)
    if (isAlive(u)) {
      need(u.deployed, `${at} は盤上にいるのに deployed ではありません`)
      need(isLand(u.pos), `${at}.pos ${u.pos} が陸マスではありません`)
      need(u.hp <= INITIAL_HP, `${at}.hp ${u.hp} が初期 HP を超えています`)
      need(occupantOf(s, u.pos) === id, `${at} のマス ${u.pos} に別の部隊がいます`)
      need(isLand(u.stationedAtTurnStart), `${at}.stationedAtTurnStart ${u.stationedAtTurnStart} が陸マスではありません`)
    } else {
      need(u.hp === 0 && u.pos === OFF_BOARD && u.stationedAtTurnStart === OFF_BOARD && !u.newlyRecruited, `盤外の ${id} の位置・HP・newlyRecruited が最小値ではありません`)
      if (!u.deployed) need(!(id in BOARD.placement), `初期配置の ${id} が deployed ではありません`)
    }
    if (u.newlyRecruited && playing && u.owner === s.activePlayer) need(u.mp === 0 && u.actedThisTurn, `${at} は newlyRecruited なのに行動できる状態です`)
    if (resting) {
      need(u.mp === 0 && !u.actedThisTurn && !u.hasMovedThisTurn && u.visitedThisTurn.length === 0, `手番外の ${id} の一時項目が最小値ではありません`)
    } else {
      need(0 <= u.mp && u.mp <= MOVE_LIMIT, `${at}.mp ${u.mp} が 0〜${MOVE_LIMIT} の外です`)
      need(u.actedThisTurn === u.mp < MOVE_LIMIT, `${at}.actedThisTurn と mp が整合しません`)
      need(u.visitedThisTurn.includes(u.pos) && u.visitedThisTurn.includes(u.stationedAtTurnStart), `${at}.visitedThisTurn に現在地か手番開始地がありません`)
      need(u.hasMovedThisTurn === (u.pos !== u.stationedAtTurnStart), `${at}.hasMovedThisTurn と位置が整合しません`)
    }
  }
  for (const t of BOARD.tileIds) {
    const tile = tileOf(s, t)
    need(tile.traffic >= 0 && tile.hasRoad === (tile.traffic >= ROAD_THRESHOLD), `tiles.${t} の通行回数 ${tile.traffic} と道路が整合しません`)
    if (!isLand(t)) {
      need(tile.owner === null && tile.traffic === 0 && !tile.hasRoad && !tile.harvestedThisTurn && facilityCount(tile) === 0 && !tile.ruinsExplored,
        `海マス${t} が中立・通行0・施設なしではありません（P-10）`)
    }
    if (tile.harvestedThisTurn) need(tile.owner !== null, `中立マス${t} が収穫済みです`)
    if (facilityCount(tile) > 0) need(tile.owner !== null, `中立マス${t} に施設があります`)
    if (tile.ruinsExplored) need(BOARD.feature[t] === "Ruins" && tile.owner !== null, `マス${t} の遺跡の探索済みが不正です`)
  }
  const explored = BOARD.tileIds.filter((t) => tileOf(s, t).ruinsExplored).length
  need(num(s.exploredRuinsCount, "A") + num(s.exploredRuinsCount, "B") === explored, `遺跡の探索数 ${JSON.stringify(s.exploredRuinsCount)} が探索済みの遺跡 ${explored} と一致しません`)
  for (const p of PLAYERS) {
    need(num(s.treasury, p) >= 0 && num(s.science, p) >= 0, `treasury.${p} か science.${p} が負です`)
    const dead = UNIT_IDS.filter((id) => playerOf(id) !== p && s.units[id]?.deployed && !isAlive(unitOf(s, id))).length
    need(s.defeatedEnemyCount[p] === dead, `defeatedEnemyCount.${p} ${s.defeatedEnemyCount[p]} が倒れた相手の部隊数 ${dead} と一致しません`)
  }
  const want = recomputeConnected(s)
  for (const p of PLAYERS) {
    need(JSON.stringify(s.connectedTiles[p]) === JSON.stringify(want[p]),
      `connectedTiles.${p} ${JSON.stringify(s.connectedTiles[p])} が独立に再計算した補給接続 ${JSON.stringify(want[p])} と一致しません`)
  }
  if (playing) need(s.vpBreakdown === null, "進行中なのに VP 内訳があります")
  else {
    const vp = Object.fromEntries(PLAYERS.map((p) => [p, f4VpOf(s, p)]))
    need(JSON.stringify(s.vpBreakdown) === JSON.stringify(vp), `決着時の VP 内訳 ${JSON.stringify(s.vpBreakdown)} が再計算 ${JSON.stringify(vp)} と一致しません`)
  }
}

// ---- 遷移 ----

/** @param {F4State} s @returns {F4State} */
const copyState = (s) => structuredClone(s)
/** @param {UnitView} u @returns {UnitView} */
const removed = (u) => ({ ...u, pos: OFF_BOARD, hp: 0, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [], stationedAtTurnStart: OFF_BOARD, newlyRecruited: false })
/** @param {UnitView} u @returns {UnitView} */
const rest = (u) => (isAlive(u) ? { ...u, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [] } : u)
/** @param {UnitView} u @returns {UnitView} */
const start = (u) => (isAlive(u) ? { ...u, mp: MOVE_LIMIT, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [u.pos], stationedAtTurnStart: u.pos, newlyRecruited: false } : u)
/** @param {F4State} s @param {number} t */
function enter(s, t) {
  const tile = tileOf(s, t)
  tile.traffic += 1
  tile.hasRoad = tile.traffic >= ROAD_THRESHOLD
}

/**
 * 規則どおりの次の状態をすべて作る（単体テストの状態列作りにも使う）。
 * @param {string} instanceKey @param {F4State} prev @param {number} [index] @returns {{ transition: Transition, next: F4State }[]}
 */
export function f4Successors(instanceKey, prev, index = 0) {
  return successors(instanceOf(instanceKey), prev, index)
}

/** @param {F4Instance} inst @param {F4State} prev @param {number} index @returns {{ transition: Transition, next: F4State }[]} */
function successors(inst, prev, index) {
  const player = prev.activePlayer
  if (prev.status === "Finished") return [{ transition: { kind: "stay", index, player }, next: prev }]
  /** @type {{ transition: Transition, next: F4State }[]} */
  const out = []
  for (const id of inst.plottable) {
    const u = unitOf(prev, id)
    if (u.owner !== player || !isAlive(u)) continue
    // 施設の建設（D-08）: 歩く前の部隊が自国陸マスに、同カテゴリ未建設で資金があれば。資金を即時に引き、行動済み・移動力0・行動枠 -1。
    if (!u.actedThisTurn && !u.hasMovedThisTurn && u.mp === MOVE_LIMIT && prev.remainingSlots >= 1 && tileOf(prev, u.pos).owner === player) {
      for (const [kind, field] of FACILITIES) {
        if (tileOf(prev, u.pos)[field] || num(prev.treasury, player) < facilityCost(kind)) continue
        const next = copyState(prev)
        tileOf(next, u.pos)[field] = true
        next.treasury[player] = num(prev.treasury, player) - facilityCost(kind)
        next.units[id] = { ...u, mp: 0, actedThisTurn: true }
        next.remainingSlots = prev.remainingSlots - 1
        next.connectedTiles = recomputeConnected(next)
        out.push({ transition: { kind: "build", index, player, unit: id, tile: u.pos, facility: kind }, next })
      }
    }
    // 移動・攻撃: 移動力が残り、初めて行動するなら行動枠が残っている（V3-04・V3-Q1）。
    if (u.mp < 1 || !(u.actedThisTurn || prev.remainingSlots >= 1)) continue
    const slots = u.actedThisTurn ? prev.remainingSlots : prev.remainingSlots - 1
    for (const to of neighborsOf(u.pos)) {
      const occ = occupantOf(prev, to)
      if (occ === undefined) {
        if (!isLand(to) || u.visitedThisTurn.includes(to)) continue
        const next = copyState(prev)
        next.remainingSlots = slots
        next.units[id] = { ...u, pos: to, mp: u.mp - 1, actedThisTurn: true, hasMovedThisTurn: true, visitedThisTurn: sorted([...u.visitedThisTurn, to]) }
        enter(next, to)
        next.connectedTiles = recomputeConnected(next)
        out.push({ transition: { kind: "move", index, player, unit: id, from: u.pos, to }, next })
        continue
      }
      const d = unitOf(prev, occ)
      if (d.owner === player) continue
      // 近接攻撃（M4a-02・M4a-03・M4a-04）: 先制 = max(1, ATK ＋ 丘（手番開始から同じ丘）＋ クリティカル − 森 − 防衛施設)。反撃は ATK。
      const hill = BOARD.feature[u.pos] === "Hill" && u.pos === u.stationedAtTurnStart
      const forest = BOARD.feature[to] === "Forest"
      const defense = tileOf(prev, to).defenseFacility
      for (const crit of inst.allowCrit ? [false, true] : [false]) {
        const raw = ATK + (hill ? CFG.hillBonus : 0) + (crit ? CFG.critBonus : 0) - (forest ? CFG.forestReduce : 0) - (defense ? CFG.defenseReduce : 0)
        const dealt = Math.max(1, raw)
        const killed = d.hp <= dealt
        const attackerDied = !killed && u.hp <= ATK
        const next = copyState(prev)
        next.remainingSlots = slots
        if (killed) {
          next.units[occ] = removed(d)
          next.units[id] = { ...u, pos: to, mp: 0, actedThisTurn: true, hasMovedThisTurn: true, visitedThisTurn: sorted([...new Set([...u.visitedThisTurn, to])]) }
          enter(next, to)
          next.defeatedEnemyCount[player] = num(prev.defeatedEnemyCount, player) + 1
        } else {
          next.units[occ] = { ...d, hp: d.hp - dealt }
          if (attackerDied) {
            next.units[id] = removed(u)
            next.defeatedEnemyCount[opponent(player)] = num(prev.defeatedEnemyCount, opponent(player)) + 1
          } else {
            next.units[id] = { ...u, hp: u.hp - ATK, mp: 0, actedThisTurn: true }
          }
        }
        next.connectedTiles = recomputeConnected(next)
        out.push({
          transition: { kind: "attack", index, player, unit: id, from: u.pos, to, crit, dealt, taken: killed ? 0 : ATK, killed, attackerDied, hill, forest, defense, raw },
          next,
        })
      }
    }
  }
  // 徴兵（D-09）: 行動枠1と徴兵費が要る。空きがあれば首都優先・次いで最小 ID のマスへ予備を出す。空きがなければ不発（費用不消費・小ボーナス）。
  if (inst.recruiters.includes(player) && prev.remainingSlots >= 1 && num(prev.treasury, player) >= CFG.recruitCost) {
    const cands = recruitCandidates(prev, player)
    const reserve = UNIT_IDS.filter((id) => playerOf(id) === player && !prev.units[id]?.deployed)
    const next = copyState(prev)
    next.remainingSlots = prev.remainingSlots - 1
    if (cands.length === 0) {
      next.treasury[player] = num(prev.treasury, player) + CFG.misfireT
      next.science[player] = num(prev.science, player) + CFG.misfireS
      out.push({ transition: { kind: "recruit", index, player, outcome: "misfired" }, next })
    } else if (reserve.length > 0) {
      const cap = /** @type {number} */ (BOARD.capitals[player])
      const tile = cands.includes(cap) ? cap : Math.min(...cands)
      const rid = /** @type {string} */ (reserve[0])
      next.units[rid] = {
        owner: player, pos: tile, hp: INITIAL_HP, mp: 0, actedThisTurn: true, hasMovedThisTurn: false, visitedThisTurn: [tile],
        stationedAtTurnStart: tile, newlyRecruited: true, deployed: true,
      }
      next.treasury[player] = num(prev.treasury, player) - CFG.recruitCost
      next.connectedTiles = recomputeConnected(next)
      out.push({ transition: { kind: "recruit", index, player, outcome: "placed", unit: rid, tile }, next })
    }
  }
  const { next, settlement } = endSuccessor(inst, prev)
  out.push({ transition: { kind: "end", index, player, turn: prev.turn, settlement }, next })
  return out
}

/**
 * 手番終了: ①領有確定＋先着（地形基礎のみ）＋遺跡の初回探索＋防衛施設の占領破壊 → ②補給再計算 → ③首都陥落 → ④安定生産（施設込み、
 * 資金と科学）→ ⑤自動回復 → ⑥経済勝利 → ⑦10T VP → ⑧手番交代（次の勢力の行動枠の上限をその時点の所持金で固定）。
 * @param {F4Instance} inst @param {F4State} prev @returns {{ next: F4State, settlement: Settlement }}
 */
function endSuccessor(inst, prev) {
  const p = prev.activePlayer
  const s = copyState(prev)
  /** @type {Settlement} */
  const settlement = { player: p, captured: [], first: [], ruins: [], destroyed: [], stableConnected: [], stableEnclave: [], healed: {}, capitalFell: false, treasury: 0, science: 0 }
  /** @param {number} dt @param {number} ds */
  const earn = (dt, ds) => {
    s.treasury[p] = num(s.treasury, p) + dt
    s.science[p] = num(s.science, p) + ds
    settlement.treasury += dt
    settlement.science += ds
  }
  /** @param {string} winner @param {string} reason */
  const finish = (winner, reason) => {
    Object.assign(s, { status: "Finished", phase: "GameOver", remainingSlots: 0, maxSlotsThisTurn: 0, winner, victoryReason: winner === "Draw" ? "DrawResult" : reason })
    s.units = mapValues(s.units, rest)
    s.vpBreakdown = Object.fromEntries(PLAYERS.map((q) => [q, f4VpOf(s, q)]))
    return { next: s, settlement }
  }
  // ① 手番の勢力の生存部隊が滞在する陸マスを領有。
  for (const t of BOARD.land) {
    const occ = occupantOf(prev, t)
    if (occ === undefined || prev.units[occ]?.owner !== p) continue
    const tile = tileOf(s, t)
    if (tile.owner === p) continue
    if (tile.owner === opponent(p) && tile.defenseFacility) {
      tile.defenseFacility = false
      settlement.destroyed.push(t)
    }
    tile.owner = p
    settlement.captured.push(t)
    if (!tile.harvestedThisTurn) {
      tile.harvestedThisTurn = true
      settlement.first.push(t)
      const res = BOARD.feature[t] === "Resource"
      earn(CFG.firstArrivalIncome + (res ? CFG.resFirstT : 0), res ? CFG.resFirstS : 0)
    }
    if (BOARD.feature[t] === "Ruins" && !tile.ruinsExplored) {
      tile.ruinsExplored = true
      settlement.ruins.push(t)
      s.exploredRuinsCount[p] = num(s.exploredRuinsCount, p) + 1
      earn(CFG.ruinsT, CFG.ruinsS)
    }
  }
  // ②
  s.connectedTiles = recomputeConnected(s)
  // ③ 首都陥落（決着ならここで終了。安定生産・回復は行わない）。
  const aFell = s.tiles[/** @type {number} */ (BOARD.capitals["A"])]?.owner === "B"
  const bFell = s.tiles[/** @type {number} */ (BOARD.capitals["B"])]?.owner === "A"
  if (aFell || bFell) {
    settlement.capitalFell = true
    return finish(aFell && bFell ? "Draw" : bFell ? "WinnerA" : "WinnerB", "CapitalFall")
  }
  // ④ 未収穫の自国陸マスの安定生産（接続／飛び地で単価区分）。
  for (const t of BOARD.land) {
    const tile = tileOf(s, t)
    if (tile.owner !== p || tile.harvestedThisTurn) continue
    const c = (s.connectedTiles[p] ?? []).includes(t)
    ;(c ? settlement.stableConnected : settlement.stableEnclave).push(t)
    const res = BOARD.feature[t] === "Resource"
    const dt = (c ? CFG.connectedIncome : CFG.enclaveIncome) + (res ? (c ? CFG.resConnT : CFG.resEncT) : 0) + (tile.economicFacility ? (c ? CFG.ecoConn : CFG.ecoEnc) : 0)
    const ds = (c && t === BOARD.capitals[p] ? CFG.capitalScience : 0) + (res ? (c ? CFG.resConnS : CFG.resEncS) : 0) + (tile.scienceFacility ? (c ? CFG.sciConn : CFG.sciEnc) : 0)
    earn(dt, ds)
    tile.harvestedThisTurn = true
  }
  // ⑤ 接続自国領にいる手番の勢力の負傷部隊の回復。
  for (const id of UNIT_IDS) {
    const u = unitOf(s, id)
    if (u.owner !== p || !isAlive(u) || u.hp >= INITIAL_HP || !(s.connectedTiles[p] ?? []).includes(u.pos)) continue
    const healed = Math.min(u.hp + CFG.healAmount, INITIAL_HP)
    settlement.healed[id] = healed - u.hp
    u.hp = healed
  }
  // ⑥ 経済勝利。
  const eco = (/** @type {string} */ q) => (s.connectedTiles[q] ?? []).length >= CFG.economicTiles && num(s.treasury, q) >= CFG.economicTreasury
  if (eco("A") || eco("B")) return finish(eco("A") && eco("B") ? "Draw" : eco("A") ? "WinnerA" : "WinnerB", "EconomicVictory")
  // ⑦ B の手番かつ MAX_TURNS 以降なら正式 VP 決着（VP → 接続領土数 → 資金 → Draw）。
  if (p === "B" && prev.turn >= inst.maxTurns) {
    const keys = [[f4VpOf(s, "A").total, f4VpOf(s, "B").total],
      [(s.connectedTiles["A"] ?? []).length, (s.connectedTiles["B"] ?? []).length], [num(s.treasury, "A"), num(s.treasury, "B")]]
    const decisive = keys.find(([x, y]) => x !== y)
    return finish(decisive === undefined ? "Draw" : /** @type {number} */ (decisive[0]) > /** @type {number} */ (decisive[1]) ? "WinnerA" : "WinnerB", "VpVictory")
  }
  // ⑧ 手番交代。
  const nextPlayer = opponent(p)
  s.units = mapValues(s.units, (u) => (u.owner === nextPlayer ? start(u) : rest(u)))
  if (p === "B") {
    s.turn = prev.turn + 1
    for (const tile of Object.values(s.tiles)) tile.harvestedThisTurn = false
  }
  s.activePlayer = nextPlayer
  s.maxSlotsThisTurn = slotsFor(num(s.treasury, nextPlayer))
  s.remainingSlots = s.maxSlotsThisTurn
  return { next: s, settlement }
}

/** 観測16項目の正規化（比較用）。 @param {F4State} s */
const observable = (s) => JSON.stringify([
  s.turn, s.activePlayer, s.phase, s.remainingSlots, s.maxSlotsThisTurn, s.status, s.winner, s.victoryReason,
  UNIT_IDS.map((id) => UNIT_FIELDS.map((f) => /** @type {any} */ (unitOf(s, id))[f])),
  BOARD.tileIds.map((t) => TILE_FIELDS.map((f) => /** @type {any} */ (tileOf(s, t))[f])),
  PLAYERS.map((p) => [s.treasury[p], s.science[p], s.exploredRuinsCount[p], s.connectedTiles[p], s.defeatedEnemyCount[p]]),
  s.vpBreakdown === null ? null : PLAYERS.map((p) => VP_FIELDS.map((f) => /** @type {any} */ (s.vpBreakdown?.[p])?.[f])),
])

/** @param {F4State} a @param {F4State} b */
function differences(a, b) {
  const scalars = /** @type {const} */ (["turn", "activePlayer", "phase", "remainingSlots", "maxSlotsThisTurn", "status", "winner", "victoryReason"])
  const j = (/** @type {unknown} */ x) => JSON.stringify(x)
  return [
    ...scalars.filter((key) => a[key] !== b[key]),
    ...UNIT_IDS.flatMap((id) => UNIT_FIELDS.filter((f) => j(/** @type {any} */ (a.units[id])[f]) !== j(/** @type {any} */ (b.units[id])?.[f])).map((f) => `units.${id}.${f}`)),
    ...BOARD.tileIds.flatMap((t) => TILE_FIELDS.filter((f) => /** @type {any} */ (a.tiles[t])[f] !== /** @type {any} */ (b.tiles[t])?.[f]).map((f) => `tiles.${t}.${f}`)),
    ...PLAYERS.flatMap((p) => (/** @type {const} */ (["treasury", "science", "exploredRuinsCount", "defeatedEnemyCount", "connectedTiles"]))
      .filter((k) => j(a[k][p]) !== j(b[k][p])).map((k) => `${k}.${p}`)),
    ...(j(a.vpBreakdown) !== j(b.vpBreakdown) ? ["vpBreakdown"] : []),
  ]
}

/** @param {{ transition: Transition, next: F4State }[]} candidates @param {F4State} curr @param {string} where @returns {Transition} */
function pickExact(candidates, curr, where) {
  const target = observable(curr)
  const hits = candidates.filter(({ next }) => observable(next) === target)
  // クリティカルの有無だけが違い結果が同じ攻撃（どちらでも撃破など）は1つにまとめる（crit = null）。
  const first = hits[0]?.transition
  if (hits.length === 2 && first?.kind === "attack") {
    const second = /** @type {Extract<Transition, { kind: "attack" }>} */ (hits[1]?.transition)
    if (second.kind === "attack" && second.unit === first.unit && second.to === first.to) return { ...first, crit: null }
  }
  if (hits.length === 1) return /** @type {Transition} */ (first)
  if (hits.length > 1) throw new Error(`${where}: 一致する操作が ${hits.length} 個あり、決められません`)
  const nearest = candidates.map(({ transition, next }) => ({ transition, diff: differences(next, curr) })).sort((x, y) => x.diff.length - y.diff.length)[0]
  const hint = nearest === undefined ? "合法な操作がありません" : `最も近い ${nearest.transition.kind}（${nearest.transition.player}）とも ${nearest.diff.join(", ")} が違います`
  throw new Error(`${where}: 規則どおりの操作で説明できません（${hint}）`)
}

/** formal/f4_domestic_combat.qnt の init と同じ状態。先手 A の部隊だけが手番開始済み。 @param {string} [instanceKey] @returns {F4State} */
export function initialF4State(instanceKey = "f4_main") {
  instanceOf(instanceKey)
  /** @type {F4State} */
  const s = {
    turn: 1, activePlayer: "A", phase: "PlayerTurn", remainingSlots: slotsFor(CFG.initialTreasury), maxSlotsThisTurn: slotsFor(CFG.initialTreasury),
    status: "Playing", winner: "NoWinner", victoryReason: "NoReason",
    units: Object.fromEntries(UNIT_IDS.map((id) => {
      const pos = BOARD.placement[id]
      if (pos === undefined) {
        return [id, { owner: playerOf(id), pos: OFF_BOARD, hp: 0, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [], stationedAtTurnStart: OFF_BOARD, newlyRecruited: false, deployed: false }]
      }
      /** @type {UnitView} */
      const u = { owner: playerOf(id), pos, hp: INITIAL_HP, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [], stationedAtTurnStart: pos, newlyRecruited: false, deployed: true }
      return [id, playerOf(id) === "A" ? start(u) : u]
    })),
    tiles: Object.fromEntries(BOARD.tileIds.map((t) => [t, {
      owner: BOARD.territory[t] ?? null, traffic: 0, hasRoad: false, harvestedThisTurn: false, ruinsExplored: false,
      economicFacility: false, scienceFacility: false, defenseFacility: false,
    }])),
    treasury: { A: CFG.initialTreasury, B: CFG.initialTreasury }, science: { A: CFG.initialScience, B: CFG.initialScience },
    exploredRuinsCount: { A: 0, B: 0 }, connectedTiles: {}, defeatedEnemyCount: { A: 0, B: 0 }, vpBreakdown: null,
  }
  s.connectedTiles = recomputeConnected(s)
  return s
}

/** @param {F4Instance} inst @param {Record<string, any>[]} states @returns {F4State[]} */
function decodeAll(inst, states) {
  const decoded = states.map((s, i) => decodeState(s, i))
  decoded.forEach((s, i) => validateState(inst, s, i))
  return decoded
}

/** @param {F4Instance} inst @param {F4State[]} decoded @returns {Transition[]} */
const classifyDecoded = (inst, decoded) =>
  decoded.slice(1).map((curr, i) => pickExact(successors(inst, /** @type {F4State} */ (decoded[i]), i), curr, `状態${i}→${i + 1}`))

/** 連続する状態どうしの差から、各ステップを分類する（状態0の初期一致は問わない）。 @param {Record<string, any>[]} states @param {string} instanceKey @returns {Transition[]} */
export function classifyF4Transitions(states, instanceKey) {
  const inst = instanceOf(instanceKey)
  return classifyDecoded(inst, decodeAll(inst, states))
}

// ---- Witness の判定（観測した状態と、チェッカーが計算し直した遷移・精算だけを使う） ----

/** @typedef {{ inst: F4Instance, states: F4State[], transitions: Transition[] }} Ctx */
/** @template {Transition["kind"]} K @param {Transition[]} ts @param {K} kind @returns {Extract<Transition, { kind: K }>[]} */
const ofKind = (ts, kind) => /** @type {any} */ (ts.filter((t) => t.kind === kind))
/** 遷移 i の直前・直後の状態。 @param {Ctx} ctx @param {Transition} t */
const around = (ctx, t) => ({ before: /** @type {F4State} */ (ctx.states[t.index]), after: /** @type {F4State} */ (ctx.states[t.index + 1]) })
/** 攻撃の観測: 防衛側の HP が dealt だけ減ったか撃破、攻撃側は反撃 taken だけ減ったか撃破。 @param {Ctx} ctx @param {Extract<Transition, { kind: "attack" }>} a */
function observedAttack(ctx, a) {
  const { before, after } = around(ctx, a)
  const defId = /** @type {string} */ (occupantOf(before, a.to))
  const def = { b: unitOf(before, defId), a: unitOf(after, defId) }
  const att = { b: unitOf(before, a.unit), a: unitOf(after, a.unit) }
  const defOk = a.killed ? !isAlive(def.a) : def.b.hp - def.a.hp === a.dealt
  const attOk = a.killed ? att.a.pos === a.to : a.attackerDied ? !isAlive(att.a) : att.b.hp - att.a.hp === a.taken
  return defOk && attOk
}

/** @type {Record<string, (ctx: Ctx) => boolean>} */
const WITNESSES = {
  // 手番開始から同じ丘にいる攻撃側の先制 +1（森・防衛・クリティカルなし、ダメージ 3）と、森の防衛側への先制 -1（丘・防衛・クリティカルなし、1）。
  "W4-01": (ctx) => {
    const atk = ofKind(ctx.transitions, "attack").filter((a) => a.crit === false && !a.defense && observedAttack(ctx, a))
    const hill = atk.some((a) => {
      const u = unitOf(around(ctx, a).before, a.unit)
      return a.hill && !a.forest && BOARD.feature[u.pos] === "Hill" && u.pos === u.stationedAtTurnStart && a.dealt === ATK + CFG.hillBonus
    })
    const forest = atk.some((a) => a.forest && !a.hill && BOARD.feature[a.to] === "Forest" && a.dealt === Math.max(1, ATK - CFG.forestReduce))
    return hill && forest
  },
  // 防衛施設のマスへの先制が最低ダメージ 1 に切り上がり、のちの手番終了で防衛施設と経済か科学の施設があるマスが相手に占領されて、
  // 防衛だけが破壊され、経済・科学は占領側に残る。
  "W4-02": (ctx) => {
    const clamp = ofKind(ctx.transitions, "attack").find((a) => a.defense && a.raw < 1 && a.dealt === 1 && observedAttack(ctx, a))
    if (clamp === undefined) return false
    return ofKind(ctx.transitions, "end").some((e) => e.index > clamp.index && e.settlement.destroyed.some((t) => {
      const { before, after } = around(ctx, e)
      const b = tileOf(before, t)
      const a = tileOf(after, t)
      return b.defenseFacility && b.owner === opponent(e.player) && (b.economicFacility || b.scienceFacility) &&
        !a.defenseFacility && a.owner === e.player && a.economicFacility === b.economicFacility && a.scienceFacility === b.scienceFacility
    }))
  },
  // 歩く前の部隊が同じマスに経済・科学を重ねて建て（D-08）、そのマスが手番終了の安定生産で資金と科学の両方を施設込みで生む。
  "W4-03": (ctx) => ofKind(ctx.transitions, "end").some((e) => [...e.settlement.stableConnected, ...e.settlement.stableEnclave].some((t) => {
    const { before } = around(ctx, e)
    const tile = tileOf(before, t)
    const builds = ofKind(ctx.transitions, "build").filter((b) => b.tile === t && b.index < e.index)
    return tile.economicFacility && tile.scienceFacility && tile.owner === e.player &&
      ["Economic", "Science"].every((k) => builds.some((b) => b.facility === k && !unitOf(around(ctx, b).before, b.unit).hasMovedThisTurn))
  })),
  // 徴兵で出現した部隊が、その手番には行動せず、のちの自手番で行動する（移動・攻撃・建設）。
  "W4-04": (ctx) => ofKind(ctx.transitions, "recruit").some((r) => {
    if (r.outcome !== "placed") return false
    const { after } = around(ctx, r)
    const u = unitOf(after, /** @type {string} */ (r.unit))
    if (!(u.newlyRecruited && u.mp === 0 && u.actedThisTurn && u.pos === r.tile)) return false
    const endOfTurn = ofKind(ctx.transitions, "end").find((e) => e.index > r.index)
    if (endOfTurn === undefined) return false
    const acts = ctx.transitions.filter((t) => (t.kind === "move" || t.kind === "attack" || t.kind === "build") && t.unit === r.unit)
    return acts.every((t) => t.index > endOfTurn.index) && acts.some((t) => t.player === r.player)
  }),
  // 徴兵の候補がすべて埋まっていて不発: 行動枠1だけを使い、徴兵費を引かず、資金と科学が小ボーナスだけ増える。
  "W4-05": (ctx) => ofKind(ctx.transitions, "recruit").some((r) => {
    const { before, after } = around(ctx, r)
    return r.outcome === "misfired" && recruitCandidates(before, r.player).length === 0 &&
      num(after.treasury, r.player) === num(before.treasury, r.player) + CFG.misfireT && num(after.science, r.player) === num(before.science, r.player) + CFG.misfireS &&
      after.remainingSlots === before.remainingSlots - 1 && observable({ ...after, treasury: before.treasury, science: before.science, remainingSlots: before.remainingSlots }) === observable(before)
  }),
  // 不発ボーナスで手番中に行動枠の閾値を越えても上限は変わらず、その勢力の次の手番開始で上限が増える（D-05）。
  "W4-06": (ctx) => ofKind(ctx.transitions, "recruit").some((r) => {
    const { before, after } = around(ctx, r)
    if (r.outcome !== "misfired" || slotsFor(num(after.treasury, r.player)) <= slotsFor(num(before.treasury, r.player)) || after.maxSlotsThisTurn !== before.maxSlotsThisTurn) return false
    const nextStart = ofKind(ctx.transitions, "end").find((e) => e.index > r.index && e.player === opponent(r.player))
    if (nextStart === undefined) return false
    const s = around(ctx, nextStart).after
    return s.status === "Playing" && s.activePlayer === r.player && s.maxSlotsThisTurn > before.maxSlotsThisTurn
  }),
  // 資源マスが手番終了の先着か安定生産で科学を生み、探索済みの遺跡を新しく領有しても探索ボーナスが再発動しない。
  "W4-07": (ctx) => {
    const ends = ofKind(ctx.transitions, "end")
    const resource = ends.some((e) => e.settlement.science > 0 && [...e.settlement.first, ...e.settlement.stableConnected, ...e.settlement.stableEnclave].some((t) => BOARD.feature[t] === "Resource"))
    const again = ends.some((e) => {
      const { before, after } = around(ctx, e)
      return e.settlement.captured.some((t) => BOARD.feature[t] === "Ruins" && tileOf(before, t).ruinsExplored && !e.settlement.ruins.includes(t)) &&
        num(after.exploredRuinsCount, e.player) === num(before.exploredRuinsCount, e.player)
    })
    return resource && again
  },
  // 先制がクリティカル（+1）で、防衛側が生き残り、反撃はクリティカルなしの ATK。
  "W4-08": (ctx) => ofKind(ctx.transitions, "attack").some((a) =>
    a.crit === true && !a.killed && !a.attackerDied && a.dealt === Math.max(1, a.raw - CFG.critBonus) + CFG.critBonus && a.taken === ATK && observedAttack(ctx, a)),
}

/**
 * 反例で Witness の事象が起きていなければ例外にする。成功時は状態列の説明を返す。
 * @param {string} name @param {Record<string, any>[]} states
 */
export function checkF4Witness(name, states) {
  const check = WITNESSES[name]
  const key = F4_WITNESS_INSTANCE[name]
  if (!check || !key) throw new Error(`${name} は定義されていません`)
  if (!Array.isArray(states) || states.length === 0) throw new Error("状態がありません")
  const inst = instanceOf(key)
  const decoded = decodeAll(inst, states)
  const first = /** @type {F4State} */ (decoded[0])
  const want = initialF4State(key)
  if (observable(first) !== observable(want)) throw new Error(`状態0が F4 の初期状態と一致しません（${differences(first, want).join(", ")}）`)
  const transitions = classifyDecoded(inst, decoded)
  if (!check({ inst, states: decoded, transitions })) throw new Error(`${name} の事象が反例の状態遷移で確認できません`)
  return describeF4Trace(states, key)
}

/** 生 ITF テキスト版（重複メンバーを JSON.parse の上書きより前に拒否してから確かめる）。 @param {string} name @param {string} text */
export function checkF4WitnessText(name, text) {
  return checkF4Witness(name, parseStrictItfJson(text, name).states)
}

/** 状態列で起きたことを1行で書く。 @param {Record<string, any>[]} states @param {string} instanceKey */
export function describeF4Trace(states, instanceKey) {
  const inst = instanceOf(instanceKey)
  const decoded = decodeAll(inst, states)
  const last = /** @type {F4State} */ (decoded.at(-1))
  const steps = classifyDecoded(inst, decoded).map((t) => {
    if (t.kind === "move") return `${t.unit} ${t.from}→${t.to}`
    if (t.kind === "attack") return `攻撃 ${t.unit}→${t.to}（${t.dealt}${t.crit ? "・会心" : ""}${t.killed ? "・撃破" : ""}）`
    if (t.kind === "build") return `建設 ${t.unit}@${t.tile} ${t.facility}`
    if (t.kind === "recruit") return t.outcome === "placed" ? `徴兵 ${t.unit}@${t.tile}` : "徴兵不発"
    return `${t.kind === "end" ? "手番終了" : "決着後"}(${t.player})`
  })
  return `反例${states.length}状態（${inst.name}）、T${last.turn} ${last.status}/${last.winner}/${last.victoryReason}、` +
    `資金 A${last.treasury["A"]}・B${last.treasury["B"]}・科学 A${last.science["A"]}・B${last.science["B"]}、${steps.join(" / ") || "遷移なし"}`
}
