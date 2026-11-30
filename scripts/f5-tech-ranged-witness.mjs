// M4b F5（技術ツリー・技術伝播・追加研究・科学勝利・長距離攻撃・航海・内政、BOARD_2X6_F5）の Witness 反例 ITF を、Quint の式を使わずに確かめる。
//
// 生 ITF を scripts/itf-strict.mjs で厳格にデコードし（重複キー・異型キー・未知タグ・未知の技術名・余分な項目を拒否）、各状態の観測18項目
// （F4 の16項目＋techs・techFirstUnlockedTurn）を欠けなく読む。
// 1状態ごとの整合（部隊の手番中だけの項目・徴兵した部隊の行動不可・消滅・積み重ね・山の非占有・海の非領有と施設なし・航海技術のない勢力の
// 海の部隊・遺跡の探索数・道路と航路の閾値・撃破数・行動枠の上限・技術の整合（世界初解禁ターン・中世の前提と勝者・伝播の期限・防衛施設と
// 戦闘技術・首都の自動防衛）・決着と拡張 VP 内訳（技術 VP を含む））に加え、connectedTiles が盤面と部隊位置から独立に再計算した補給接続と
// 一致することを確かめる。
// 連続する状態 states[i] → states[i+1] は、states[i] から規則どおりに作れる次の状態（1歩移動（海は航海技術）・近接攻撃（クリティカルの有無）・
// 長距離攻撃・施設建設（防衛は戦闘技術）・徴兵（出現／不発）・技術の解禁（首都の自動防衛・中世の科学勝利）・追加研究（通常／ファンブル）・
// 手番終了（内政技術の施設 +1・伝播・首都の自動防衛）、決着後は無変化）を列挙し、観測18項目が完全に一致する操作がちょうど1つのときだけ
// その操作として分類する（クリティカルの有無だけが違い結果が同じ近接攻撃は1つにまとめ、crit を null にする）。
// 完全な Witness（checkF5Witness）では、状態0が F5 の init と一致することも求める。
// モデルの検査用の補助変数（lastAction・frozen・history）は、あることだけを確かめ、中身は判定に使わない。

import { exactObject, expectKeys, isPlainObject, itfBool, itfEnum, itfInt, itfMap, itfOwner, itfSet, itfStr, itfTagged, itfUnit, mapValues, parseStrictItfJson, variable } from "./itf-strict.mjs"

/**
 * @typedef {{ owner: string, pos: number, hp: number, mp: number, actedThisTurn: boolean, hasMovedThisTurn: boolean,
 *   visitedThisTurn: number[], stationedAtTurnStart: number, newlyRecruited: boolean, deployed: boolean }} UnitView
 * @typedef {{ owner: string | null, traffic: number, hasRoad: boolean, harvestedThisTurn: boolean, ruinsExplored: boolean,
 *   economicFacility: boolean, scienceFacility: boolean, defenseFacility: boolean }} TileView
 * @typedef {{ connectedTiles: number, defeatedEnemies: number, enclaveTiles: number, facilities: number, ruins: number,
 *   science: number, techs: number, total: number, treasury: number }} VpView
 * @typedef {object} F5State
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
 * @property {Record<string, string[]>} techs
 * @property {Record<string, number>} techFirstUnlockedTurn
 */
/**
 * 手番終了の精算（チェッカーが計算し直したもの）。treasury・science は手番の勢力の増分。spread は次の勢力に伝播した技術。
 * @typedef {{ player: string, captured: number[], first: number[], ruins: number[], destroyed: number[], stableConnected: number[],
 *   stableEnclave: number[], healed: Record<string, number>, capitalFell: boolean, treasury: number, science: number, domestic: boolean,
 *   spread: string[], spreadDefenseGranted: boolean }} Settlement
 * @typedef {{ kind: "move", index: number, player: string, unit: string, from: number, to: number }
 *   | { kind: "attack", index: number, player: string, unit: string, from: number, to: number, crit: boolean | null, dealt: number,
 *       taken: number, killed: boolean, attackerDied: boolean, hill: boolean, forest: boolean, defense: boolean, raw: number }
 *   | { kind: "ranged", index: number, player: string, unit: string, from: number, to: number, dealt: number, taken: number,
 *       killed: boolean, attackerDied: boolean, hill: boolean, forest: boolean, defense: boolean, overMountain: boolean }
 *   | { kind: "build", index: number, player: string, unit: string, tile: number, facility: string }
 *   | { kind: "recruit", index: number, player: string, outcome: "placed" | "misfired", unit?: string, tile?: number }
 *   | { kind: "unlock", index: number, player: string, tech: string, cost: number, capitalDefenseGranted: boolean, victory: boolean }
 *   | { kind: "research", index: number, player: string, fumble: boolean, gained: number }
 *   | { kind: "end", index: number, player: string, turn: number, settlement: Settlement }
 *   | { kind: "stay", index: number, player: string }} Transition
 * @typedef {{ name: string, maxTurns: number, plottable: string[], recruiters: string[], unlockers: string[], unlockable: string[],
 *   researchers: string[], allowCrit: boolean, allowFumble: boolean, trafficCap: number }} F5Instance
 */

// F5_MODEL_CONFIG（formal/f5_tech_ranged.qnt と同じ値。2倍整数スケール）。
export const F5_CFG = Object.freeze({
  slotsPerTurn: 3, slotThresholds: [6, 12], initialTreasury: 4, initialScience: 3,
  connectedIncome: 2, enclaveIncome: 1, firstArrivalIncome: 1, healAmount: 1,
  capitalScience: 1, forestReduce: 1, hillBonus: 1, defenseReduce: 1, critBonus: 1,
  resFirstT: 1, resConnT: 2, resEncT: 1, resFirstS: 1, resConnS: 2, resEncS: 1, ruinsT: 4, ruinsS: 4,
  ecoCost: 4, sciCost: 4, defCost: 4, ecoConn: 2, ecoEnc: 1, sciConn: 2, sciEnc: 1,
  recruitCost: 4, misfireT: 2, misfireS: 2,
  vpConnected: 4, vpEnclave: 2, vpTreasury: 1, vpDefeat: 4, vpFacility: 3, vpScience: 1, vpRuins: 3,
  economicTiles: 5, economicTreasury: 20,
  techEnabled: true, defenseRequiresCombatTech: true, rangedRequiresCombatTech: true, seaPassable: false,
  combatTechCost: 3, navigationTechCost: 3, domesticTechCost: 3, medievalTechCost: 5, medievalRequiredTechs: 2,
  techSpreadDelayTurns: 2, domesticFacilityBonus: 1,
  additionalResearchCost: 4, additionalResearchSuccessScience: 4, additionalResearchFumbleScience: 2,
  rangedAttackPower: 2, rangedCounterPower: 2, vpPerTech: 5,
})
const CFG = F5_CFG
const INITIAL_HP = 4
const ATK = 2
const MOVE_LIMIT = 2
const ROAD_THRESHOLD = 2
const OFF_BOARD = -1
const NO_TURN = 0
const MAX_UNITS_PER_PLAYER = 3
const PLAYERS = ["A", "B"]
const UNIT_IDS = ["A0", "A1", "A2", "B0", "B1", "B2"]
const TECH_IDS = ["Combat", "Domestic", "Medieval", "Navigation"]
export const F5_TECH_IDS = Object.freeze([...TECH_IDS])
const EARLY_TECHS = ["Combat", "Domestic", "Navigation"]
const PHASES = ["PlayerTurn", "GameOver"]
const STATUSES = ["Playing", "Finished"]
const WINNERS = ["NoWinner", "WinnerA", "WinnerB", "Draw"]
const REASONS = ["NoReason", "CapitalFall", "EconomicVictory", "VpVictory", "ScienceVictory", "DrawResult"]
const UNIT_FIELDS = ["actedThisTurn", "deployed", "hasMovedThisTurn", "hp", "mp", "newlyRecruited", "owner", "pos", "stationedAtTurnStart", "visitedThisTurn"]
const TILE_FIELDS = ["defenseFacility", "economicFacility", "harvestedThisTurn", "hasRoad", "owner", "ruinsExplored", "scienceFacility", "traffic"]
const VP_FIELDS = ["connectedTiles", "defeatedEnemies", "enclaveTiles", "facilities", "ruins", "science", "techs", "total", "treasury"]
const FACILITIES = /** @type {const} */ ([["Economic", "economicFacility"], ["Science", "scienceFacility"], ["Defense", "defenseFacility"]])

/** 観測18項目。 */
export const F5_OBSERVED_VARIABLES = Object.freeze([
  "turn", "activePlayer", "phase", "remainingSlots", "maxSlotsThisTurn", "status", "winner", "victoryReason", "units", "tiles",
  "treasury", "science", "exploredRuinsCount", "connectedTiles", "defeatedEnemyCount", "vpBreakdown", "techs", "techFirstUnlockedTurn",
])
/** 検査用の補助変数（あることだけを確かめ、読まない）。 */
export const F5_AUXILIARY_VARIABLES = Object.freeze(["lastAction", "frozen", "history"])

// formal/f5_tech_ranged.qnt の BOARD_2X6_F5（odd-r 2行×6列）。2・9 は山、5・6 は海、A 首都 0・B 首都 11。
export const F5_BOARD = Object.freeze({
  tileIds: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  land: [0, 1, 3, 4, 7, 8, 10, 11],
  sea: [5, 6],
  mountain: [2, 9],
  terrain: /** @type {Record<number, string>} */ ({
    0: "Land", 1: "Land", 2: "Mountain", 3: "Land", 4: "Land", 5: "Sea", 6: "Sea", 7: "Land", 8: "Land", 9: "Mountain", 10: "Land", 11: "Land",
  }),
  edges: /** @type {[number, number][]} */ ([
    [0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [6, 7], [7, 8], [8, 9], [9, 10], [10, 11],
    [0, 6], [1, 6], [1, 7], [2, 7], [2, 8], [3, 8], [3, 9], [4, 9], [4, 10], [5, 10], [5, 11],
  ]),
  feature: /** @type {Record<number, string>} */ ({
    0: "Resource", 1: "Hill", 2: "Plain", 3: "Ruins", 4: "Forest", 5: "Plain", 6: "Plain", 7: "Forest", 8: "Ruins", 9: "Plain", 10: "Hill", 11: "Resource",
  }),
  capitals: /** @type {Record<string, number>} */ ({ A: 0, B: 11 }),
  territory: /** @type {Record<number, string | null>} */ ({ 0: "A", 1: "A", 10: "B", 11: "B" }),
  placement: /** @type {Record<string, number>} */ ({ A0: 0, A1: 1, B0: 11, B1: 10 }),
})
const BOARD = F5_BOARD

const ALL = { plottable: UNIT_IDS, recruiters: PLAYERS, unlockers: PLAYERS, unlockable: TECH_IDS, researchers: PLAYERS }
/** F5 のインスタンス（formal/f5_tech_ranged.qnt・formal/witnesses/f5_witnesses.qnt の f5_machine の定数と同じ。単体テストで照合する）。 @type {Record<string, F5Instance>} */
export const F5_INSTANCES = Object.freeze({
  f5_mbt: { name: "f5_mbt", maxTurns: 3, ...ALL, allowCrit: true, allowFumble: true, trafficCap: 0 },
  f5_ranged_combat: {
    name: "f5_ranged_combat", maxTurns: 2, plottable: ["A1", "B1"], recruiters: [], unlockers: PLAYERS, unlockable: ["Combat"],
    researchers: [], allowCrit: true, allowFumble: false, trafficCap: 0,
  },
  f5_tech_spread: {
    name: "f5_tech_spread", maxTurns: 3, plottable: [], recruiters: [], unlockers: PLAYERS, unlockable: TECH_IDS, researchers: ["A"],
    allowCrit: false, allowFumble: true, trafficCap: 0,
  },
  f5_domestic: {
    name: "f5_domestic", maxTurns: 2, plottable: ["A0", "A1"], recruiters: [], unlockers: ["A"], unlockable: ["Domestic"], researchers: [],
    allowCrit: false, allowFumble: false, trafficCap: 0,
  },
  f5_navigation: {
    name: "f5_navigation", maxTurns: 2, plottable: ["A0", "A1"], recruiters: [], unlockers: ["A"], unlockable: ["Navigation"], researchers: [],
    allowCrit: false, allowFumble: false, trafficCap: 0,
  },
  f5_medieval_victory: {
    name: "f5_medieval_victory", maxTurns: 2, plottable: [], recruiters: [], unlockers: PLAYERS, unlockable: TECH_IDS, researchers: PLAYERS,
    allowCrit: false, allowFumble: true, trafficCap: 0,
  },
  f5_ten_turns: {
    name: "f5_ten_turns", maxTurns: 10, plottable: [], recruiters: [], unlockers: PLAYERS, unlockable: ["Combat"], researchers: [],
    allowCrit: false, allowFumble: false, trafficCap: ROAD_THRESHOLD,
  },
  f5_witnesses_ranged: {
    name: "f5_witnesses_ranged", maxTurns: 3, plottable: ["A1", "B1"], recruiters: [], unlockers: PLAYERS, unlockable: ["Combat"],
    researchers: [], allowCrit: false, allowFumble: false, trafficCap: 0,
  },
  f5_witnesses_tech: {
    name: "f5_witnesses_tech", maxTurns: 3, plottable: ["A0", "A1"], recruiters: [], unlockers: PLAYERS, unlockable: TECH_IDS,
    researchers: PLAYERS, allowCrit: false, allowFumble: true, trafficCap: 0,
  },
  // M4b-T03 の補完トレース（tests/mbt/models/f5_ranged_mbt.qnt）。f5_mbt と同じ定数の f5_machine を import する。
  f5_ranged_mbt: { name: "f5_ranged_mbt", maxTurns: 3, ...ALL, allowCrit: true, allowFumble: true, trafficCap: 0 },
})

export const F5_WITNESS_NAMES = Object.freeze(["W5-01", "W5-02", "W5-03", "W5-04", "W5-05", "W5-06", "W5-07", "W5-08"])

/** Witness ごとのインスタンス。 @type {Readonly<Record<string, string>>} */
export const F5_WITNESS_INSTANCE = Object.freeze({
  "W5-01": "f5_witnesses_ranged", "W5-02": "f5_witnesses_ranged", "W5-03": "f5_witnesses_tech", "W5-04": "f5_witnesses_tech",
  "W5-05": "f5_witnesses_tech", "W5-06": "f5_witnesses_tech", "W5-07": "f5_witnesses_tech", "W5-08": "f5_witnesses_ranged",
})

/** @param {string} key */
function instanceOf(key) {
  const inst = F5_INSTANCES[key]
  if (!inst) throw new Error(`インスタンス ${key} は定義されていません`)
  return inst
}

/** @param {number} x @param {number} y */
const isAdjacent = (x, y) => BOARD.edges.some(([s, t]) => (s === x && t === y) || (s === y && t === x))
/** @param {number} t */
const neighborsOf = (t) => BOARD.tileIds.filter((u) => isAdjacent(t, u))
/** @param {number} t */
const isLand = (t) => BOARD.land.includes(t)
/** @param {number} t */
const isSea = (t) => BOARD.sea.includes(t)
/** グラフ最短距離ちょうど2（山・海を含むすべてのマスの隣接で数える）。 @param {number} a @param {number} b */
const atRange2 = (a, b) => a !== b && !isAdjacent(a, b) && neighborsOf(a).some((m) => isAdjacent(m, b))
/** 山越し: 距離2で、共通の隣接マスがすべて山。 @param {number} a @param {number} b */
const overMountainOnly = (a, b) => {
  const mids = neighborsOf(a).filter((m) => isAdjacent(m, b))
  return atRange2(a, b) && mids.length > 0 && mids.every((m) => BOARD.mountain.includes(m))
}
/** @param {string} p */
const opponent = (p) => (p === "A" ? "B" : "A")
/** @param {string} id */
const playerOf = (id) => id.slice(0, 1)
/** @param {UnitView} u */
const isAlive = (u) => u.hp > 0
/** @param {UnitView} u */
const isReady = (u) => isAlive(u) && !u.actedThisTurn && !u.hasMovedThisTurn && u.mp === MOVE_LIMIT
/** @param {number[]} xs */
const sorted = (xs) => [...xs].sort((x, y) => x - y)
/** @param {string} p */
const winnerOf = (p) => (p === "A" ? "WinnerA" : "WinnerB")
/** 手番開始時の所持金による行動枠の上限（D-05）。 @param {number} tr */
const slotsFor = (tr) => CFG.slotsPerTurn + CFG.slotThresholds.filter((th) => tr >= th).length
/** @param {TileView} tile */
const facilityCount = (tile) => FACILITIES.filter(([, f]) => tile[f]).length
/** @param {string} kind */
const facilityCost = (kind) => (kind === "Economic" ? CFG.ecoCost : kind === "Science" ? CFG.sciCost : CFG.defCost)
/** @param {string} tech */
const techCost = (tech) =>
  tech === "Combat" ? CFG.combatTechCost : tech === "Navigation" ? CFG.navigationTechCost : tech === "Domestic" ? CFG.domesticTechCost : CFG.medievalTechCost
/** @param {string[]} owned */
const prereqCount = (owned) => owned.filter((t) => EARLY_TECHS.includes(t)).length
const MAX_SLOTS = CFG.slotsPerTurn + CFG.slotThresholds.length

// ---- デコード ----

/** 状態の変数名（接頭辞を除いた末尾名）が観測18項目と補助3変数ちょうどであることを確かめる。 @param {Record<string, any>} state @param {string} where */
function checkVariableSet(state, where) {
  if (!isPlainObject(state)) throw new Error(`${where} がオブジェクトではありません`)
  const locals = Object.keys(state).filter((k) => k !== "#meta" && !k.startsWith("mbt::")).map((k) => k.split("::").at(-1))
  const want = [...F5_OBSERVED_VARIABLES, ...F5_AUXILIARY_VARIABLES].sort()
  if (JSON.stringify([...locals].sort()) !== JSON.stringify(want)) {
    throw new Error(`${where} の変数 ${JSON.stringify([...locals].sort())} が F5 の21変数 ${JSON.stringify(want)} と一致しません`)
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

/** 技術名（4技術のどれか）。 @param {unknown} raw @param {string} at */
function decodeTech(raw, at) {
  const t = itfStr(raw, at)
  if (!TECH_IDS.includes(t)) throw new Error(`${at} の技術 ${JSON.stringify(t)} は ${TECH_IDS.join(" / ")} のどれでもありません`)
  return t
}

/** @param {Record<string, any>} state @param {string} name */
function byPlayerOf(state, name) {
  const m = itfMap(variable(state, name), itfStr, name)
  expectKeys(m, PLAYERS, name)
  return /** @type {Record<string, unknown>} */ (m)
}

/** @param {Record<string, any>} state @param {number} index @returns {F5State} */
function decodeState(state, index) {
  checkVariableSet(state, `状態${index}`)
  const units = itfMap(variable(state, "units"), itfStr, "units")
  const tiles = itfMap(variable(state, "tiles"), itfInt, "tiles")
  expectKeys(units, UNIT_IDS, "units")
  expectKeys(tiles, BOARD.tileIds.map(String), "tiles")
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
    connectedTiles: mapValues(byPlayerOf(state, "connectedTiles"), (raw, p) => sorted(itfSet(raw, itfInt, `connectedTiles.${p}`))),
    defeatedEnemyCount: ints("defeatedEnemyCount"),
    vpBreakdown: decodeVp(variable(state, "vpBreakdown")),
    techs: mapValues(byPlayerOf(state, "techs"), (raw, p) => [...itfSet(raw, decodeTech, `techs.${p}`)].sort()),
    techFirstUnlockedTurn: mapValues(first, (raw, t) => itfInt(raw, `techFirstUnlockedTurn.${t}`)),
  }
}

// ---- 補給接続（M3-04 / C-01）と VP の独立な再計算 ----

/** @param {F5State} s @param {number} t */
const occupantOf = (s, t) => UNIT_IDS.find((id) => isAlive(/** @type {UnitView} */ (s.units[id])) && s.units[id]?.pos === t)
/** @param {F5State} s @param {number} t */
const tileOf = (s, t) => /** @type {TileView} */ (s.tiles[t])
/** @param {F5State} s @param {string} id */
const unitOf = (s, id) => /** @type {UnitView} */ (s.units[id])
/** @param {Record<string, number>} m @param {string} p */
const num = (m, p) => /** @type {number} */ (m[p])
/** @param {F5State} s @param {string} p @param {string} tech */
const hasTech = (s, p, tech) => (s.techs[p] ?? []).includes(tech)
/** 勢力 p が進入できるマス（陸、または航海技術の勢力の海）。 @param {F5State} s @param {string} p @param {number} t */
const canEnter = (s, p, t) => isLand(t) || (isSea(t) && (CFG.seaPassable || hasTech(s, p, "Navigation")))

/** 勢力 p の補給が通れるマス: 敵の生存部隊がいない、かつ自領か、道路・航路のある中立マス。 @param {F5State} s @param {string} p @param {number} t */
function supplyPassable(s, p, t) {
  const tile = tileOf(s, t)
  const occ = occupantOf(s, t)
  const enemy = occ !== undefined && s.units[occ]?.owner !== p
  return !enemy && (tile.owner === p || (tile.owner === null && tile.hasRoad))
}

/** 首都からの幅優先探索で、補給が届く自領を求める（昇順）。 @param {F5State} s @param {string} p */
export function f5ConnectedTilesOf(s, p) {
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

/** @param {F5State} s */
const recomputeConnected = (s) => Object.fromEntries(PLAYERS.map((p) => [p, f5ConnectedTilesOf(s, p)]))
/** @param {F5State} s @param {string} p */
const ownedLand = (s, p) => BOARD.land.filter((t) => s.tiles[t]?.owner === p)

/** 10T VP（M4a-07・M4b-06）: 接続×4＋飛地×2＋資金×1＋撃破×4＋施設数×3＋科学×1＋遺跡×3＋解禁技術数×5。 @param {F5State} s @param {string} p @returns {VpView} */
export function f5VpOf(s, p) {
  const c = (s.connectedTiles[p] ?? []).length
  const e = ownedLand(s, p).length - c
  const r = {
    connectedTiles: CFG.vpConnected * c, enclaveTiles: CFG.vpEnclave * e, treasury: CFG.vpTreasury * num(s.treasury, p),
    defeatedEnemies: CFG.vpDefeat * num(s.defeatedEnemyCount, p),
    facilities: CFG.vpFacility * ownedLand(s, p).reduce((acc, t) => acc + facilityCount(tileOf(s, t)), 0),
    science: CFG.vpScience * num(s.science, p), ruins: CFG.vpRuins * num(s.exploredRuinsCount, p),
    techs: CFG.vpPerTech * (s.techs[p] ?? []).length,
  }
  const all = { ...r, total: r.connectedTiles + r.enclaveTiles + r.treasury + r.defeatedEnemies + r.facilities + r.science + r.ruins + r.techs }
  return /** @type {VpView} */ (Object.fromEntries(VP_FIELDS.map((f) => [f, /** @type {any} */ (all)[f]])))
}

/** 徴兵の出現候補（D-09）。 @param {F5State} s @param {string} p */
function recruitCandidates(s, p) {
  const cap = /** @type {number} */ (BOARD.capitals[p])
  return BOARD.land.filter((t) => s.tiles[t]?.owner === p && (t === cap || (isAdjacent(cap, t) && (s.connectedTiles[p] ?? []).includes(t))) && occupantOf(s, t) === undefined)
}

// ---- 1状態の整合 ----

/** @param {F5Instance} inst @param {F5State} s @param {number} index */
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
  // 技術（M4b-01〜M4b-03）。
  for (const t of TECH_IDS) {
    const first = num(s.techFirstUnlockedTurn, t)
    const held = PLAYERS.some((p) => hasTech(s, p, t))
    need((first !== NO_TURN) === held, `技術 ${t} の世界初解禁ターン ${first} が解禁済みの勢力の有無（${held}）と整合しません`)
    if (first !== NO_TURN) need(1 <= first && first <= s.turn, `技術 ${t} の世界初解禁ターン ${first} が 1〜${s.turn} の外です`)
  }
  for (const p of PLAYERS) {
    if (!hasTech(s, p, "Medieval")) continue
    need(prereqCount(s.techs[p] ?? []) >= CFG.medievalRequiredTechs, `${p} は先行技術 ${CFG.medievalRequiredTechs} 系統未満で中世技術を持っています`)
    need(!playing && s.victoryReason === "ScienceVictory" && s.winner === winnerOf(p), `${p} が中世技術を持つのに ScienceVictory で決着していません`)
    need(!hasTech(s, opponent(p), "Medieval"), "中世技術を両勢力が持っています（中世は伝播しない）")
  }
  need((s.victoryReason === "ScienceVictory") === PLAYERS.some((p) => hasTech(s, p, "Medieval")), `victoryReason ${s.victoryReason} と中世技術の有無が整合しません`)
  if (playing && CFG.techEnabled) {
    for (const t of EARLY_TECHS) {
      const first = num(s.techFirstUnlockedTurn, t)
      if (first !== NO_TURN && s.turn >= first + CFG.techSpreadDelayTurns) {
        need(hasTech(s, s.activePlayer, t), `T${s.turn} の ${s.activePlayer} に、T${first} に世界初解禁された ${t} が伝播していません`)
      }
    }
  }
  for (const p of PLAYERS) {
    const cap = /** @type {number} */ (BOARD.capitals[p])
    if (hasTech(s, p, "Combat") && tileOf(s, cap).owner === p) need(tileOf(s, cap).defenseFacility, `戦闘技術を持つ ${p} の首都 ${cap} に防衛施設がありません`)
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
      need(isLand(u.pos) || isSea(u.pos), `${at}.pos ${u.pos} が陸マス・海マスではありません`)
      if (isSea(u.pos)) need(CFG.seaPassable || hasTech(s, u.owner, "Navigation"), `航海技術のない ${u.owner} の ${id} が海マス${u.pos} にいます（P5-10）`)
      need(u.hp <= INITIAL_HP, `${at}.hp ${u.hp} が初期 HP を超えています`)
      need(occupantOf(s, u.pos) === id, `${at} のマス ${u.pos} に別の部隊がいます`)
      need(isLand(u.stationedAtTurnStart) || isSea(u.stationedAtTurnStart), `${at}.stationedAtTurnStart ${u.stationedAtTurnStart} が陸マス・海マスではありません`)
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
    need(tile.traffic >= 0 && tile.hasRoad === (tile.traffic >= ROAD_THRESHOLD), `tiles.${t} の通行回数 ${tile.traffic} と道路・航路が整合しません`)
    if (BOARD.mountain.includes(t)) {
      need(tile.owner === null && tile.traffic === 0 && !tile.hasRoad && !tile.harvestedThisTurn && facilityCount(tile) === 0 && !tile.ruinsExplored,
        `山マス${t} が中立・通行0・施設なしではありません`)
    }
    if (isSea(t)) {
      need(tile.owner === null && !tile.harvestedThisTurn && facilityCount(tile) === 0 && !tile.ruinsExplored, `海マス${t} が中立・未収穫・施設なしではありません（P5-10）`)
    }
    if (tile.harvestedThisTurn) need(tile.owner !== null, `中立マス${t} が収穫済みです`)
    if (facilityCount(tile) > 0) need(tile.owner !== null, `中立マス${t} に施設があります`)
    if (tile.defenseFacility && CFG.defenseRequiresCombatTech) need(tile.owner !== null && hasTech(s, tile.owner, "Combat"), `マス${t} の防衛施設の所有者が戦闘技術を持っていません`)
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
    const vp = Object.fromEntries(PLAYERS.map((p) => [p, f5VpOf(s, p)]))
    need(JSON.stringify(s.vpBreakdown) === JSON.stringify(vp), `決着時の VP 内訳 ${JSON.stringify(s.vpBreakdown)} が再計算 ${JSON.stringify(vp)} と一致しません`)
  }
}

// ---- 遷移 ----

/** @param {F5State} s @returns {F5State} */
const copyState = (s) => structuredClone(s)
/** @param {UnitView} u @returns {UnitView} */
const removed = (u) => ({ ...u, pos: OFF_BOARD, hp: 0, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [], stationedAtTurnStart: OFF_BOARD, newlyRecruited: false })
/** @param {UnitView} u @returns {UnitView} */
const rest = (u) => (isAlive(u) ? { ...u, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [] } : u)
/** @param {UnitView} u @returns {UnitView} */
const start = (u) => (isAlive(u) ? { ...u, mp: MOVE_LIMIT, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [u.pos], stationedAtTurnStart: u.pos, newlyRecruited: false } : u)
/** @param {F5Instance} inst @param {F5State} s @param {number} t */
function enter(inst, s, t) {
  const tile = tileOf(s, t)
  tile.traffic = inst.trafficCap > 0 ? Math.min(tile.traffic + 1, inst.trafficCap) : tile.traffic + 1
  tile.hasRoad = tile.traffic >= ROAD_THRESHOLD
}

/** 決着（全部隊を手番外にし、VP 内訳を記録）。 @param {F5State} s @param {string} winner @param {string} reason */
function finishState(s, winner, reason) {
  Object.assign(s, { status: "Finished", phase: "GameOver", remainingSlots: 0, maxSlotsThisTurn: 0, winner, victoryReason: winner === "Draw" ? "DrawResult" : reason })
  s.units = mapValues(s.units, rest)
  s.vpBreakdown = Object.fromEntries(PLAYERS.map((q) => [q, f5VpOf(s, q)]))
}

/**
 * 規則どおりの次の状態をすべて作る（単体テストの状態列作りにも使う）。
 * @param {string} instanceKey @param {F5State} prev @param {number} [index] @returns {{ transition: Transition, next: F5State }[]}
 */
export function f5Successors(instanceKey, prev, index = 0) {
  return successors(instanceOf(instanceKey), prev, index)
}

/** @param {F5Instance} inst @param {F5State} prev @param {number} index @returns {{ transition: Transition, next: F5State }[]} */
function successors(inst, prev, index) {
  const player = prev.activePlayer
  if (prev.status === "Finished") return [{ transition: { kind: "stay", index, player }, next: prev }]
  /** @type {{ transition: Transition, next: F5State }[]} */
  const out = []
  for (const id of inst.plottable) {
    const u = unitOf(prev, id)
    if (u.owner !== player || !isAlive(u)) continue
    const ready = isReady(u) && prev.remainingSlots >= 1
    // 施設の建設（D-08・M4b-02）: 歩く前の部隊が自国陸マスに、同カテゴリ未建設で資金があれば。防衛施設は戦闘技術が要る。
    if (ready && isLand(u.pos) && tileOf(prev, u.pos).owner === player) {
      for (const [kind, field] of FACILITIES) {
        if (tileOf(prev, u.pos)[field] || num(prev.treasury, player) < facilityCost(kind)) continue
        if (kind === "Defense" && CFG.defenseRequiresCombatTech && !hasTech(prev, player, "Combat")) continue
        const next = copyState(prev)
        tileOf(next, u.pos)[field] = true
        next.treasury[player] = num(prev.treasury, player) - facilityCost(kind)
        next.units[id] = { ...u, mp: 0, actedThisTurn: true }
        next.remainingSlots = prev.remainingSlots - 1
        next.connectedTiles = recomputeConnected(next)
        out.push({ transition: { kind: "build", index, player, unit: id, tile: u.pos, facility: kind }, next })
      }
    }
    // 長距離攻撃（M4b-05）: 戦闘技術・歩く前・行動枠1・距離ちょうど2・敵の生存部隊がいるマス。会心なし、進入なし、通行回数も不変。
    if (ready && (!CFG.rangedRequiresCombatTech || hasTech(prev, player, "Combat"))) {
      for (const to of BOARD.tileIds) {
        if (!atRange2(u.pos, to)) continue
        const occ = occupantOf(prev, to)
        if (occ === undefined || unitOf(prev, occ).owner === player) continue
        const d = unitOf(prev, occ)
        const hill = BOARD.feature[u.pos] === "Hill" && u.pos === u.stationedAtTurnStart
        const forest = BOARD.feature[to] === "Forest"
        const defense = tileOf(prev, to).defenseFacility
        const dealt = Math.max(1, CFG.rangedAttackPower + (hill ? CFG.hillBonus : 0) - (forest ? CFG.forestReduce : 0) - (defense ? CFG.defenseReduce : 0))
        const killed = d.hp <= dealt
        const taken = !killed && defense
          ? Math.max(1, CFG.rangedCounterPower - (BOARD.feature[u.pos] === "Forest" ? CFG.forestReduce : 0) - (tileOf(prev, u.pos).defenseFacility ? CFG.defenseReduce : 0))
          : 0
        const attackerDied = taken > 0 && u.hp <= taken
        const next = copyState(prev)
        next.remainingSlots = prev.remainingSlots - 1
        next.units[occ] = killed ? removed(d) : { ...d, hp: d.hp - dealt }
        next.units[id] = attackerDied ? removed(u) : { ...u, hp: u.hp - taken, mp: 0, actedThisTurn: true }
        if (killed) next.defeatedEnemyCount[player] = num(prev.defeatedEnemyCount, player) + 1
        if (attackerDied) next.defeatedEnemyCount[opponent(player)] = num(prev.defeatedEnemyCount, opponent(player)) + 1
        next.connectedTiles = recomputeConnected(next)
        out.push({
          transition: { kind: "ranged", index, player, unit: id, from: u.pos, to, dealt, taken, killed, attackerDied, hill, forest, defense, overMountain: overMountainOnly(u.pos, to) },
          next,
        })
      }
    }
    // 移動・近接攻撃: 移動力が残り、初めて行動するなら行動枠が残っている（V3-04・V3-Q1）。
    if (u.mp < 1 || !(u.actedThisTurn || prev.remainingSlots >= 1)) continue
    const slots = u.actedThisTurn ? prev.remainingSlots : prev.remainingSlots - 1
    for (const to of neighborsOf(u.pos)) {
      if (!canEnter(prev, player, to)) continue
      const occ = occupantOf(prev, to)
      if (occ === undefined) {
        if (u.visitedThisTurn.includes(to)) continue
        const next = copyState(prev)
        next.remainingSlots = slots
        next.units[id] = { ...u, pos: to, mp: u.mp - 1, actedThisTurn: true, hasMovedThisTurn: true, visitedThisTurn: sorted([...u.visitedThisTurn, to]) }
        enter(inst, next, to)
        next.connectedTiles = recomputeConnected(next)
        out.push({ transition: { kind: "move", index, player, unit: id, from: u.pos, to }, next })
        continue
      }
      const d = unitOf(prev, occ)
      if (d.owner === player) continue
      // 近接攻撃（M4a-02・M4a-03・M4a-04）: 先制 = max(1, ATK ＋ 丘 ＋ クリティカル − 森 − 防衛施設)。反撃は ATK。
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
          enter(inst, next, to)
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
  // 徴兵（D-09）。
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
  // 技術の解禁（M4b-01・M4b-02）: 行動枠0・科学の即時消費。戦闘技術は首都の自動防衛。中世は先行2系統以上が前提で、即時に科学勝利。
  if (CFG.techEnabled && inst.unlockers.includes(player)) {
    for (const tech of inst.unlockable) {
      if (hasTech(prev, player, tech) || num(prev.science, player) < techCost(tech)) continue
      if (tech === "Medieval" && prereqCount(prev.techs[player] ?? []) < CFG.medievalRequiredTechs) continue
      const next = copyState(prev)
      next.techs[player] = [...(prev.techs[player] ?? []), tech].sort()
      if (num(prev.techFirstUnlockedTurn, tech) === NO_TURN) next.techFirstUnlockedTurn[tech] = prev.turn
      next.science[player] = num(prev.science, player) - techCost(tech)
      const cap = /** @type {number} */ (BOARD.capitals[player])
      const grant = tech === "Combat" && tileOf(prev, cap).owner === player && !tileOf(prev, cap).defenseFacility
      if (grant) tileOf(next, cap).defenseFacility = true
      const victory = tech === "Medieval"
      if (victory) finishState(next, winnerOf(player), "ScienceVictory")
      out.push({ transition: { kind: "unlock", index, player, tech, cost: techCost(tech), capitalDefenseGranted: grant, victory }, next })
    }
  }
  // 追加研究（M4b-04）: 行動枠1＋資金。通常は +success、ファンブルは +fumble。
  if (CFG.techEnabled && inst.researchers.includes(player) && prev.remainingSlots >= 1 && num(prev.treasury, player) >= CFG.additionalResearchCost) {
    for (const fumble of inst.allowFumble ? [false, true] : [false]) {
      const gained = fumble ? CFG.additionalResearchFumbleScience : CFG.additionalResearchSuccessScience
      const next = copyState(prev)
      next.remainingSlots = prev.remainingSlots - 1
      next.treasury[player] = num(prev.treasury, player) - CFG.additionalResearchCost
      next.science[player] = num(prev.science, player) + gained
      out.push({ transition: { kind: "research", index, player, fumble, gained }, next })
    }
  }
  const { next, settlement } = endSuccessor(inst, prev)
  out.push({ transition: { kind: "end", index, player, turn: prev.turn, settlement }, next })
  return out
}

/**
 * 手番終了: ①領有確定＋先着＋遺跡＋防衛施設の占領破壊 → ②補給再計算 → ③首都陥落 → ④安定生産（内政技術の施設 +1）→ ⑤自動回復
 * → ⑥経済勝利 → ⑦10T VP → ⑧手番交代と次の勢力への技術伝播（戦闘技術なら首都の自動防衛）。
 * @param {F5Instance} inst @param {F5State} prev @returns {{ next: F5State, settlement: Settlement }}
 */
function endSuccessor(inst, prev) {
  const p = prev.activePlayer
  const q = opponent(p)
  const s = copyState(prev)
  const domestic = hasTech(prev, p, "Domestic")
  const bonus = domestic ? CFG.domesticFacilityBonus : 0
  /** @type {Settlement} */
  const settlement = {
    player: p, captured: [], first: [], ruins: [], destroyed: [], stableConnected: [], stableEnclave: [], healed: {}, capitalFell: false,
    treasury: 0, science: 0, domestic, spread: [], spreadDefenseGranted: false,
  }
  /** @param {number} dt @param {number} ds */
  const earn = (dt, ds) => {
    s.treasury[p] = num(s.treasury, p) + dt
    s.science[p] = num(s.science, p) + ds
    settlement.treasury += dt
    settlement.science += ds
  }
  /** @param {string} winner @param {string} reason */
  const finish = (winner, reason) => {
    finishState(s, winner, reason)
    return { next: s, settlement }
  }
  // ① 手番の勢力の生存部隊が滞在する陸マスを領有（海は領有しない）。
  for (const t of BOARD.land) {
    const occ = occupantOf(prev, t)
    if (occ === undefined || prev.units[occ]?.owner !== p) continue
    const tile = tileOf(s, t)
    if (tile.owner === p) continue
    if (tile.owner === q && tile.defenseFacility) {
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
  // ③ 首都陥落。
  const aFell = s.tiles[/** @type {number} */ (BOARD.capitals["A"])]?.owner === "B"
  const bFell = s.tiles[/** @type {number} */ (BOARD.capitals["B"])]?.owner === "A"
  if (aFell || bFell) {
    settlement.capitalFell = true
    return finish(aFell && bFell ? "Draw" : bFell ? "WinnerA" : "WinnerB", "CapitalFall")
  }
  // ④ 未収穫の自国陸マスの安定生産（接続／飛び地で単価区分、内政技術なら経済・科学施設 +1）。
  for (const t of BOARD.land) {
    const tile = tileOf(s, t)
    if (tile.owner !== p || tile.harvestedThisTurn) continue
    const c = (s.connectedTiles[p] ?? []).includes(t)
    ;(c ? settlement.stableConnected : settlement.stableEnclave).push(t)
    const res = BOARD.feature[t] === "Resource"
    const dt = (c ? CFG.connectedIncome : CFG.enclaveIncome) + (res ? (c ? CFG.resConnT : CFG.resEncT) : 0) + (tile.economicFacility ? (c ? CFG.ecoConn : CFG.ecoEnc) + bonus : 0)
    const ds = (c && t === BOARD.capitals[p] ? CFG.capitalScience : 0) + (res ? (c ? CFG.resConnS : CFG.resEncS) : 0) + (tile.scienceFacility ? (c ? CFG.sciConn : CFG.sciEnc) + bonus : 0)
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
  const eco = (/** @type {string} */ r) => (s.connectedTiles[r] ?? []).length >= CFG.economicTiles && num(s.treasury, r) >= CFG.economicTreasury
  if (eco("A") || eco("B")) return finish(eco("A") && eco("B") ? "Draw" : eco("A") ? "WinnerA" : "WinnerB", "EconomicVictory")
  // ⑦ B の手番かつ MAX_TURNS 以降なら正式 VP 決着（VP → 接続領土数 → 資金 → Draw）。
  if (p === "B" && prev.turn >= inst.maxTurns) {
    const keys = [[f5VpOf(s, "A").total, f5VpOf(s, "B").total],
      [(s.connectedTiles["A"] ?? []).length, (s.connectedTiles["B"] ?? []).length], [num(s.treasury, "A"), num(s.treasury, "B")]]
    const decisive = keys.find(([x, y]) => x !== y)
    return finish(decisive === undefined ? "Draw" : /** @type {number} */ (decisive[0]) > /** @type {number} */ (decisive[1]) ? "WinnerA" : "WinnerB", "VpVictory")
  }
  // ⑧ 手番交代＋次の勢力の手番開始の技術伝播（先行3系統、世界初解禁 T0 から2ターン後。中世は伝播しない）。
  s.units = mapValues(s.units, (u) => (u.owner === q ? start(u) : rest(u)))
  if (p === "B") {
    s.turn = prev.turn + 1
    for (const tile of Object.values(s.tiles)) tile.harvestedThisTurn = false
  }
  if (CFG.techEnabled) {
    const spread = EARLY_TECHS.filter((t) => !hasTech(prev, q, t) && num(prev.techFirstUnlockedTurn, t) !== NO_TURN && s.turn >= num(prev.techFirstUnlockedTurn, t) + CFG.techSpreadDelayTurns)
    settlement.spread = spread
    s.techs[q] = [...(prev.techs[q] ?? []), ...spread].sort()
    const qCap = /** @type {number} */ (BOARD.capitals[q])
    if (spread.includes("Combat") && tileOf(s, qCap).owner === q && !tileOf(s, qCap).defenseFacility) {
      tileOf(s, qCap).defenseFacility = true
      settlement.spreadDefenseGranted = true
    }
  }
  s.activePlayer = q
  s.maxSlotsThisTurn = slotsFor(num(s.treasury, q))
  s.remainingSlots = s.maxSlotsThisTurn
  return { next: s, settlement }
}

/** 観測18項目の正規化（比較用）。 @param {F5State} s */
const observable = (s) => JSON.stringify([
  s.turn, s.activePlayer, s.phase, s.remainingSlots, s.maxSlotsThisTurn, s.status, s.winner, s.victoryReason,
  UNIT_IDS.map((id) => UNIT_FIELDS.map((f) => /** @type {any} */ (unitOf(s, id))[f])),
  BOARD.tileIds.map((t) => TILE_FIELDS.map((f) => /** @type {any} */ (tileOf(s, t))[f])),
  PLAYERS.map((p) => [s.treasury[p], s.science[p], s.exploredRuinsCount[p], s.connectedTiles[p], s.defeatedEnemyCount[p], s.techs[p]]),
  TECH_IDS.map((t) => s.techFirstUnlockedTurn[t]),
  s.vpBreakdown === null ? null : PLAYERS.map((p) => VP_FIELDS.map((f) => /** @type {any} */ (s.vpBreakdown?.[p])?.[f])),
])

/** @param {F5State} a @param {F5State} b */
function differences(a, b) {
  const scalars = /** @type {const} */ (["turn", "activePlayer", "phase", "remainingSlots", "maxSlotsThisTurn", "status", "winner", "victoryReason"])
  const j = (/** @type {unknown} */ x) => JSON.stringify(x)
  return [
    ...scalars.filter((key) => a[key] !== b[key]),
    ...UNIT_IDS.flatMap((id) => UNIT_FIELDS.filter((f) => j(/** @type {any} */ (a.units[id])[f]) !== j(/** @type {any} */ (b.units[id])?.[f])).map((f) => `units.${id}.${f}`)),
    ...BOARD.tileIds.flatMap((t) => TILE_FIELDS.filter((f) => /** @type {any} */ (a.tiles[t])[f] !== /** @type {any} */ (b.tiles[t])?.[f]).map((f) => `tiles.${t}.${f}`)),
    ...PLAYERS.flatMap((p) => (/** @type {const} */ (["treasury", "science", "exploredRuinsCount", "defeatedEnemyCount", "connectedTiles", "techs"]))
      .filter((k) => j(a[k][p]) !== j(b[k][p])).map((k) => `${k}.${p}`)),
    ...TECH_IDS.filter((t) => a.techFirstUnlockedTurn[t] !== b.techFirstUnlockedTurn[t]).map((t) => `techFirstUnlockedTurn.${t}`),
    ...(j(a.vpBreakdown) !== j(b.vpBreakdown) ? ["vpBreakdown"] : []),
  ]
}

/** @param {{ transition: Transition, next: F5State }[]} candidates @param {F5State} curr @param {string} where @returns {Transition} */
function pickExact(candidates, curr, where) {
  const target = observable(curr)
  const hits = candidates.filter(({ next }) => observable(next) === target)
  // クリティカルの有無だけが違い結果が同じ近接攻撃（どちらでも撃破など）は1つにまとめる（crit = null）。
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

/** formal/f5_tech_ranged.qnt の init と同じ状態。先手 A の部隊だけが手番開始済み。 @param {string} [instanceKey] @returns {F5State} */
export function initialF5State(instanceKey = "f5_mbt") {
  instanceOf(instanceKey)
  /** @type {F5State} */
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
    techs: { A: [], B: [] }, techFirstUnlockedTurn: Object.fromEntries(TECH_IDS.map((t) => [t, NO_TURN])),
  }
  s.connectedTiles = recomputeConnected(s)
  return s
}

/** @param {F5Instance} inst @param {Record<string, any>[]} states @returns {F5State[]} */
function decodeAll(inst, states) {
  const decoded = states.map((s, i) => decodeState(s, i))
  decoded.forEach((s, i) => validateState(inst, s, i))
  return decoded
}

/** @param {F5Instance} inst @param {F5State[]} decoded @returns {Transition[]} */
const classifyDecoded = (inst, decoded) =>
  decoded.slice(1).map((curr, i) => pickExact(successors(inst, /** @type {F5State} */ (decoded[i]), i), curr, `状態${i}→${i + 1}`))

/** 連続する状態どうしの差から、各ステップを分類する（状態0の初期一致は問わない）。 @param {Record<string, any>[]} states @param {string} instanceKey @returns {Transition[]} */
export function classifyF5Transitions(states, instanceKey) {
  const inst = instanceOf(instanceKey)
  return classifyDecoded(inst, decodeAll(inst, states))
}

// ---- Witness の判定（観測した状態と、チェッカーが計算し直した遷移・精算だけを使う） ----

/** @typedef {{ inst: F5Instance, states: F5State[], transitions: Transition[] }} Ctx */
/** @template {Transition["kind"]} K @param {Transition[]} ts @param {K} kind @returns {Extract<Transition, { kind: K }>[]} */
const ofKind = (ts, kind) => /** @type {any} */ (ts.filter((t) => t.kind === kind))
/** 遷移 i の直前・直後の状態。 @param {Ctx} ctx @param {Transition} t */
const around = (ctx, t) => ({ before: /** @type {F5State} */ (ctx.states[t.index]), after: /** @type {F5State} */ (ctx.states[t.index + 1]) })

/** 長距離の観測: 防衛側の HP が dealt だけ減ったか撃破、攻撃側は元のマスに残り反撃 taken だけ減ったか消滅、目標の通行回数は不変。 @param {Ctx} ctx @param {Extract<Transition, { kind: "ranged" }>} r */
function observedRanged(ctx, r) {
  const { before, after } = around(ctx, r)
  const defId = /** @type {string} */ (occupantOf(before, r.to))
  const db = unitOf(before, defId)
  const da = unitOf(after, defId)
  const ab = unitOf(before, r.unit)
  const aa = unitOf(after, r.unit)
  const defOk = r.killed ? !isAlive(da) : db.hp - da.hp === r.dealt
  const attOk = r.attackerDied ? !isAlive(aa) : aa.pos === ab.pos && ab.hp - aa.hp === r.taken
  return defOk && attOk && tileOf(after, r.to).traffic === tileOf(before, r.to).traffic
}

/**
 * W5-08 の拒否境界: 状態 s で勢力 p が戦闘技術を持たないために、防衛施設の建設（首都以外の自国陸マスにいる歩く前の部隊・資金・行動枠あり）か
 * 長距離攻撃（歩く前の部隊の距離2に敵）ができない。チェッカーの後続にその操作がないことも確かめる。
 * @param {F5Instance} inst @param {F5State} s @param {string} p @param {"defense" | "ranged"} what
 */
function blockedAt(inst, s, p, what) {
  if (s.status !== "Playing" || s.activePlayer !== p || hasTech(s, p, "Combat") || s.remainingSlots < 1) return false
  const ready = inst.plottable.filter((id) => unitOf(s, id).owner === p && isReady(unitOf(s, id)))
  const would = what === "defense"
    ? num(s.treasury, p) >= CFG.defCost && ready.some((id) => {
      const pos = unitOf(s, id).pos
      return isLand(pos) && pos !== BOARD.capitals[p] && tileOf(s, pos).owner === p && !tileOf(s, pos).defenseFacility
    })
    : ready.some((id) => BOARD.tileIds.some((t) => atRange2(unitOf(s, id).pos, t) && occupantOf(s, t) !== undefined && unitOf(s, /** @type {string} */ (occupantOf(s, t))).owner !== p))
  if (!would) return false
  const offered = successors(inst, s, 0).some(({ transition: t }) => (what === "defense" ? t.kind === "build" && t.facility === "Defense" : t.kind === "ranged"))
  return !offered
}

/** @type {Record<string, (ctx: Ctx) => boolean>} */
const WITNESSES = {
  // 戦闘技術の解禁で首都に防衛施設が自動付与され（費用0・行動枠0）、その勢力が山越し（共通の隣接がすべて山）の距離2の長距離攻撃をする。
  "W5-01": (ctx) => ofKind(ctx.transitions, "unlock").some((u) => {
    const { before, after } = around(ctx, u)
    const cap = /** @type {number} */ (BOARD.capitals[u.player])
    const granted = u.tech === "Combat" && u.capitalDefenseGranted && !tileOf(before, cap).defenseFacility && tileOf(after, cap).defenseFacility &&
      after.remainingSlots === before.remainingSlots && num(after.treasury, u.player) === num(before.treasury, u.player)
    return granted && ofKind(ctx.transitions, "ranged").some((r) => r.index > u.index && r.player === u.player && overMountainOnly(r.from, r.to) && observedRanged(ctx, r))
  }),
  // 防衛施設のある目標への長距離攻撃で、目標が生き残り、攻撃側が長距離反撃を受ける（双方の HP が減る）。
  "W5-02": (ctx) => ofKind(ctx.transitions, "ranged").some((r) => {
    const { before } = around(ctx, r)
    return tileOf(before, r.to).defenseFacility && !r.killed && r.dealt >= 1 && r.taken >= 1 && observedRanged(ctx, r)
  }),
  // 航海技術の解禁後、その勢力の部隊が海マスへ進入し、同じ海マスへの進入が累計2回になって航路（hasRoad）になる。
  "W5-03": (ctx) => BOARD.sea.some((t) => {
    const entries = ofKind(ctx.transitions, "move").filter((m) => m.to === t && hasTech(around(ctx, m).before, m.player, "Navigation"))
    const last = entries.at(-1)
    return entries.length >= ROAD_THRESHOLD && last !== undefined && tileOf(around(ctx, last).after, t).hasRoad && !tileOf(ctx.states[0] ?? around(ctx, last).before, t).hasRoad
  }),
  // 内政技術を持つ勢力の手番終了で、安定生産のマスに経済施設と科学施設があり、それぞれ +1 が乗る（精算は全規則で計算し直して一致）。
  "W5-04": (ctx) => ofKind(ctx.transitions, "end").some((e) => {
    if (!e.settlement.domestic) return false
    const { before } = around(ctx, e)
    const stable = [...e.settlement.stableConnected, ...e.settlement.stableEnclave]
    return stable.some((t) => tileOf(before, t).economicFacility) && stable.some((t) => tileOf(before, t).scienceFacility)
  }),
  // 先行技術が世界初解禁から2ターン後の相手の手番開始で伝播し、戦闘技術なら相手の首都に防衛施設が付く。
  "W5-05": (ctx) => ofKind(ctx.transitions, "end").some((e) => {
    const { before, after } = around(ctx, e)
    const q = opponent(e.player)
    const qCap = /** @type {number} */ (BOARD.capitals[q])
    return e.settlement.spread.includes("Combat") && e.settlement.spreadDefenseGranted && !hasTech(before, q, "Combat") && hasTech(after, q, "Combat") &&
      after.activePlayer === q && after.turn >= num(before.techFirstUnlockedTurn, "Combat") + CFG.techSpreadDelayTurns &&
      !tileOf(before, qCap).defenseFacility && tileOf(after, qCap).defenseFacility
  }),
  // 追加研究の通常成功（科学 +4）とファンブル（+2）の両方が起き、どちらも行動枠1と資金を使う。
  "W5-06": (ctx) => {
    const ok = (/** @type {boolean} */ fumble) => ofKind(ctx.transitions, "research").some((r) => {
      const { before, after } = around(ctx, r)
      return r.fumble === fumble && num(after.science, r.player) - num(before.science, r.player) === (fumble ? CFG.additionalResearchFumbleScience : CFG.additionalResearchSuccessScience) &&
        num(before.treasury, r.player) - num(after.treasury, r.player) === CFG.additionalResearchCost && before.remainingSlots - after.remainingSlots === 1
    })
    return ok(false) && ok(true)
  },
  // 先行2系統以上を解禁した勢力が中世技術を解禁し、即時に ScienceVictory で勝つ（相手は中世を持たない）。
  "W5-07": (ctx) => ofKind(ctx.transitions, "unlock").some((u) => {
    const { before, after } = around(ctx, u)
    return u.tech === "Medieval" && u.victory && prereqCount(before.techs[u.player] ?? []) >= CFG.medievalRequiredTechs &&
      after.status === "Finished" && after.victoryReason === "ScienceVictory" && after.winner === winnerOf(u.player) && !hasTech(after, opponent(u.player), "Medieval")
  }),
  // 戦闘技術がないために防衛施設の建設と長距離攻撃が拒否される状態を通った勢力が、のちに戦闘技術を解禁して長距離攻撃をし、
  // 首都以外の自国陸マスに防衛施設を建てる。
  "W5-08": (ctx) => PLAYERS.some((p) => {
    const defenseBlock = ctx.states.findIndex((s) => blockedAt(ctx.inst, s, p, "defense"))
    const rangedBlock = ctx.states.findIndex((s) => blockedAt(ctx.inst, s, p, "ranged"))
    if (defenseBlock < 0 || rangedBlock < 0) return false
    const built = ofKind(ctx.transitions, "build").some((b) => b.player === p && b.facility === "Defense" && b.tile !== BOARD.capitals[p] && b.index >= defenseBlock)
    const shot = ofKind(ctx.transitions, "ranged").some((r) => r.player === p && r.index >= rangedBlock && observedRanged(ctx, r))
    return built && shot
  }),
}

/**
 * 反例で Witness の事象が起きていなければ例外にする。成功時は状態列の説明を返す。
 * @param {string} name @param {Record<string, any>[]} states
 */
export function checkF5Witness(name, states) {
  const check = WITNESSES[name]
  const key = F5_WITNESS_INSTANCE[name]
  if (!check || !key) throw new Error(`${name} は定義されていません`)
  if (!Array.isArray(states) || states.length === 0) throw new Error("状態がありません")
  const inst = instanceOf(key)
  const decoded = decodeAll(inst, states)
  const first = /** @type {F5State} */ (decoded[0])
  const want = initialF5State(key)
  if (observable(first) !== observable(want)) throw new Error(`状態0が F5 の初期状態と一致しません（${differences(first, want).join(", ")}）`)
  const transitions = classifyDecoded(inst, decoded)
  if (!check({ inst, states: decoded, transitions })) throw new Error(`${name} の事象が反例の状態遷移で確認できません`)
  return describeF5Trace(states, key)
}

/** 生 ITF テキスト版（重複メンバーを JSON.parse の上書きより前に拒否してから確かめる）。 @param {string} name @param {string} text */
export function checkF5WitnessText(name, text) {
  return checkF5Witness(name, parseStrictItfJson(text, name).states)
}

/** 状態列で起きたことを1行で書く。 @param {Record<string, any>[]} states @param {string} instanceKey */
export function describeF5Trace(states, instanceKey) {
  const inst = instanceOf(instanceKey)
  const decoded = decodeAll(inst, states)
  const last = /** @type {F5State} */ (decoded.at(-1))
  const steps = classifyDecoded(inst, decoded).map((t) => {
    if (t.kind === "move") return `${t.unit} ${t.from}→${t.to}`
    if (t.kind === "attack") return `攻撃 ${t.unit}→${t.to}（${t.dealt}${t.crit ? "・会心" : ""}${t.killed ? "・撃破" : ""}）`
    if (t.kind === "ranged") return `射撃 ${t.unit}@${t.from}→${t.to}（${t.dealt}${t.taken > 0 ? `・反撃${t.taken}` : ""}${t.killed ? "・撃破" : ""}${t.overMountain ? "・山越し" : ""}）`
    if (t.kind === "build") return `建設 ${t.unit}@${t.tile} ${t.facility}`
    if (t.kind === "recruit") return t.outcome === "placed" ? `徴兵 ${t.unit}@${t.tile}` : "徴兵不発"
    if (t.kind === "unlock") return `解禁(${t.player}) ${t.tech}${t.capitalDefenseGranted ? "・首都防衛" : ""}${t.victory ? "・科学勝利" : ""}`
    if (t.kind === "research") return `追加研究(${t.player}) +${t.gained}${t.fumble ? "・ファンブル" : ""}`
    if (t.kind === "end") return `手番終了(${t.player})${t.settlement.spread.length > 0 ? `・伝播 ${t.settlement.spread.join("/")}` : ""}`
    return `決着後(${t.player})`
  })
  return `反例${states.length}状態（${inst.name}）、T${last.turn} ${last.status}/${last.winner}/${last.victoryReason}、` +
    `資金 A${last.treasury["A"]}・B${last.treasury["B"]}・科学 A${last.science["A"]}・B${last.science["B"]}、${steps.join(" / ") || "遷移なし"}`
}
