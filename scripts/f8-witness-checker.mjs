// M8a-2 F8（formal/f8_round_end_balance.qnt・formal/witnesses/f8_witnesses.qnt）の独立 Witness チェッカーと遷移分類器。
// Quint の式を使わず、生 ITF を厳格デコード（scripts/itf-strict.mjs）し、F8 規則（ATK=3, MOVE_LIMIT=3,
// ラウンド末勝利・経済ロックイン・同時達成科学VP還元・占領敵地除外・部族5種プール三択・首都陥落即時優先）を独立検証する。
import {
  exactObject,
  expectKeys,
  isPlainObject,
  itfBool,
  itfEnum,
  itfInt,
  itfMap,
  itfOwner,
  itfSet,
  itfStr,
  itfTagged,
  itfUnit,
  mapValues,
  parseStrictItfJson,
  variable,
} from "./itf-strict.mjs"

/** @typedef {{ owner: string, pos: number, hp: number, mp: number, actedThisTurn: boolean, hasMovedThisTurn: boolean, visitedThisTurn: number[], stationedAtTurnStart: number, newlyRecruited: boolean, deployed: boolean }} F8Unit */
/** @typedef {{ owner: string | null, traffic: number, hasRoad: boolean, harvestedThisTurn: boolean, ruinsExplored: boolean, economicFacility: boolean, scienceFacility: boolean, defenseFacility: boolean }} F8Tile */
/** @typedef {{ connectedTiles: number, defeatedEnemies: number, enclaveTiles: number, facilities: number, ruins: number, science: number, techs: number, total: number, treasury: number }} F8Vp */
/** @typedef {{ id: string, treasury: number, science: number, heal: number }} F8Option */
/** @typedef {{ unitId: string, tileId: number, candidates: F8Option[] }} F8PendingChoice */
/** @typedef {{ name: string, source: string, board: "BOARD_2X6_F5" | "BOARD_F8_ECON" | "BOARD_F8_FALL", maxTurns: number, plottable: string[], builders: string[], recruiters: string[], unlockers: string[], unlockable: string[], researchers: string[], trafficCap: number, allowCrit: boolean, allowFumble: boolean, roundEndVictory: boolean, lockIn: boolean, refundSci: boolean, exclCap: boolean }} F8CheckerInstance */

/** @typedef {object} F8DecodedState
 * @property {number} turn
 * @property {string} activePlayer
 * @property {string} phase
 * @property {number} remainingSlots
 * @property {number} maxSlotsThisTurn
 * @property {string} status
 * @property {string} winner
 * @property {string} victoryReason
 * @property {Record<string, F8Unit>} units
 * @property {Record<string, F8Tile>} tiles
 * @property {Record<string, number>} treasury
 * @property {Record<string, number>} science
 * @property {Record<string, number>} exploredRuinsCount
 * @property {Record<string, number[]>} connectedTiles
 * @property {Record<string, number>} defeatedEnemyCount
 * @property {Record<string, F8Vp> | null} vpBreakdown
 * @property {Record<string, string[]>} techs
 * @property {Record<string, number>} techFirstUnlockedTurn
 * @property {string} f8Phase
 * @property {F8PendingChoice[]} pendingRuinsChoices
 * @property {Record<string, string | null>} tileFirstOwner
 * @property {boolean} roundEndLockedEconA
 */

export const F8_ATK = 3
export const F8_MOVE_LIMIT = 3
export const F8_INITIAL_HP = 4
export const F8_ROAD_THRESHOLD = 2
export const F8_OFF_BOARD = -1
export const F8_NO_TURN = 0
export const F8_PLAYERS = Object.freeze(["A", "B"])
export const F8_UNIT_IDS = Object.freeze(["A0", "A1", "A2", "B0", "B1", "B2"])
export const F8_TECH_IDS = Object.freeze(["Combat", "Domestic", "Medieval", "Navigation"])
const EARLY_TECHS = ["Combat", "Domestic", "Navigation"]
const PHASES = ["PlayerTurn", "GameOver"]
const F8_PHASES = ["F8PlayerTurn", "F8RuinsRewardChoice", "F8GameOver"]
const STATUSES = ["Playing", "Finished"]
const WINNERS = ["NoWinner", "WinnerA", "WinnerB", "Draw"]
const REASONS = ["NoReason", "CapitalFall", "EconomicVictory", "VpVictory", "ScienceVictory", "DrawResult"]
const UNIT_FIELDS = ["actedThisTurn", "deployed", "hasMovedThisTurn", "hp", "mp", "newlyRecruited", "owner", "pos", "stationedAtTurnStart", "visitedThisTurn"]
const TILE_FIELDS = ["defenseFacility", "economicFacility", "harvestedThisTurn", "hasRoad", "owner", "ruinsExplored", "scienceFacility", "traffic"]
const VP_FIELDS = ["connectedTiles", "defeatedEnemies", "enclaveTiles", "facilities", "ruins", "science", "techs", "total", "treasury"]
const OPTION_FIELDS = ["heal", "id", "science", "treasury"]

export const F8_CFG = Object.freeze({
  slotsPerTurn: 3, slotThresholds: [8, 12], initialTreasury: 6, initialScience: 4,
  connectedIncome: 2, enclaveIncome: 1, firstArrivalIncome: 1, healAmount: 1,
  capitalScience: 1, forestReduce: 1, hillBonus: 1, defenseReduce: 1, critBonus: 1,
  resFirstT: 1, resConnT: 2, resEncT: 1, resFirstS: 0, resConnS: 0, resEncS: 0, ruinsT: 4, ruinsS: 4,
  ecoCost: 4, sciCost: 4, defCost: 4, ecoConn: 2, ecoEnc: 1, sciConn: 2, sciEnc: 1,
  recruitCost: 4, misfireT: 2, misfireS: 2,
  vpConnected: 4, vpEnclave: 2, vpTreasury: 1, vpDefeat: 4, vpFacility: 3, vpScience: 1, vpRuins: 3,
  economicTiles: 3, economicTreasury: 14,
  techEnabled: true, defenseRequiresCombatTech: true, rangedRequiresCombatTech: true, seaPassable: false,
  combatTechCost: 2, navigationTechCost: 2, domesticTechCost: 2, medievalTechCost: 8, medievalRequiredTechs: 2,
  techSpreadDelayTurns: 2, domesticFacilityBonus: 1,
  additionalResearchCost: 6, additionalResearchSuccessScience: 2, additionalResearchFumbleScience: 1,
  rangedAttackPower: 2, rangedCounterPower: 2, vpPerTech: 5,
})

export const TRIBE_POOL = Object.freeze([
  Object.freeze({ id: "tribe_merchant", treasury: 8, science: 0, heal: 0 }),
  Object.freeze({ id: "tribe_scholars", treasury: 0, science: 8, heal: 0 }),
  Object.freeze({ id: "tribe_vanguard", treasury: 4, science: 0, heal: 4 }),
  Object.freeze({ id: "tribe_balanced", treasury: 4, science: 4, heal: 0 }),
  Object.freeze({ id: "tribe_expedition", treasury: 6, science: 0, heal: 2 }),
])

const TERRAIN = ["Land", "Land", "Mountain", "Land", "Land", "Sea", "Sea", "Land", "Land", "Mountain", "Land", "Land"]
const FEATURE = ["Resource", "Hill", "Plain", "Ruins", "Forest", "Plain", "Plain", "Forest", "Ruins", "Plain", "Hill", "Resource"]
const ALL_TILES = Array.from({ length: 12 }, (_, i) => i)
const LANDS = ALL_TILES.filter((t) => TERRAIN[t] === "Land")

/** @type {Record<number, number[]>} */
const ADJ = (() => {
  /** @type {Record<number, number[]>} */
  const map = Object.fromEntries(ALL_TILES.map((t) => [t, []]))
  const cols = 6
  const rows = 2
  /** @param {number} r @param {number} c @returns {number} */
  const at = (r, c) => (r >= 0 && r < rows && c >= 0 && c < cols ? r * cols + c : -1)
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const u = r * cols + c
      const deltas = r % 2 === 1
        ? [[0, -1], [0, 1], [-1, 0], [-1, 1], [1, 0], [1, 1]]
        : [[0, -1], [0, 1], [-1, -1], [-1, 0], [1, -1], [1, 0]]
      const ns = deltas.map(([dr, dc]) => at(r + /** @type {number} */ (dr), c + /** @type {number} */ (dc))).filter((v) => v >= 0)
      map[u] = [...new Set(ns)].sort((a, b) => a - b)
    }
  }
  return map
})()

/** @type {Record<number, number[]>} */
const DIST2 = Object.fromEntries(ALL_TILES.map((a) => {
  /** @type {Set<number>} */
  const s = new Set()
  for (const m of ADJ[a] ?? []) for (const b of ADJ[m] ?? []) if (b !== a && !(ADJ[a] ?? []).includes(b)) s.add(b)
  return [a, [...s].sort((x, y) => x - y)]
}))

/** @typedef {{ capitals: Record<string, number>, territory: Record<number, string | null>, placement: Record<string, number> }} F8BoardSpec */

/** @type {F8BoardSpec} */
const BOARD_2X6_F5_SPEC = {
  capitals: { A: 0, B: 11 },
  territory: Object.fromEntries(ALL_TILES.map((t) => [t, t <= 1 ? "A" : t >= 10 ? "B" : null])),
  placement: { A0: 0, A1: 1, B0: 11, B1: 10 },
}
/** @type {F8BoardSpec} */
const BOARD_F8_ECON_SPEC = {
  capitals: { A: 0, B: 11 },
  territory: Object.fromEntries(ALL_TILES.map((t) => [t, t <= 1 ? "A" : t === 7 || t >= 10 ? "B" : null])),
  placement: { A0: 0, A1: 1, B0: 11, B1: 10 },
}
/** @type {F8BoardSpec} */
const BOARD_F8_FALL_SPEC = {
  capitals: { A: 0, B: 11 },
  territory: Object.fromEntries(ALL_TILES.map((t) => [t, t <= 1 || t === 10 ? "A" : t === 4 || t === 11 ? "B" : null])),
  placement: { A0: 10, A1: 1, B0: 4, B1: 7 },
}

/** @type {Record<string, F8BoardSpec>} */
const BOARDS = { BOARD_2X6_F5: BOARD_2X6_F5_SPEC, BOARD_F8_ECON: BOARD_F8_ECON_SPEC, BOARD_F8_FALL: BOARD_F8_FALL_SPEC }

/** @type {Readonly<Record<string, F8CheckerInstance>>} */
export const F8_INSTANCES = Object.freeze({
  f8_mbt: { name: "f8_mbt", source: "formal/f8_round_end_balance.qnt", board: "BOARD_2X6_F5", maxTurns: 3, plottable: [...F8_UNIT_IDS], builders: ["A", "B"], recruiters: ["A", "B"], unlockers: ["A", "B"], unlockable: [...F8_TECH_IDS], researchers: ["A", "B"], trafficCap: 1000, allowCrit: true, allowFumble: true, roundEndVictory: true, lockIn: true, refundSci: true, exclCap: true },
  f8_round_end_medieval: { name: "f8_round_end_medieval", source: "formal/f8_round_end_balance.qnt", board: "BOARD_2X6_F5", maxTurns: 2, plottable: ["A1", "B1"], builders: [], recruiters: [], unlockers: ["A"], unlockable: ["Combat", "Domestic", "Medieval"], researchers: [], trafficCap: 2, allowCrit: false, allowFumble: false, roundEndVictory: true, lockIn: true, refundSci: true, exclCap: true },
  f8_econ_lockin_excl: { name: "f8_econ_lockin_excl", source: "formal/f8_round_end_balance.qnt", board: "BOARD_F8_ECON", maxTurns: 2, plottable: ["A1", "B1"], builders: [], recruiters: [], unlockers: [], unlockable: [], researchers: [], trafficCap: 2, allowCrit: false, allowFumble: false, roundEndVictory: true, lockIn: true, refundSci: true, exclCap: true },
  f8_capital_fall_immediate: { name: "f8_capital_fall_immediate", source: "formal/f8_round_end_balance.qnt", board: "BOARD_F8_FALL", maxTurns: 2, plottable: ["A0", "B0"], builders: [], recruiters: [], unlockers: [], unlockable: [], researchers: [], trafficCap: 2, allowCrit: false, allowFumble: false, roundEndVictory: true, lockIn: true, refundSci: true, exclCap: true },
  f8_tribe_choice: { name: "f8_tribe_choice", source: "formal/f8_round_end_balance.qnt", board: "BOARD_2X6_F5", maxTurns: 1, plottable: ["A1", "B1"], builders: [], recruiters: [], unlockers: [], unlockable: [], researchers: [], trafficCap: 2, allowCrit: false, allowFumble: false, roundEndVictory: true, lockIn: true, refundSci: true, exclCap: true },
  f8_witnesses_main: { name: "f8_witnesses_main", source: "formal/witnesses/f8_witnesses.qnt", board: "BOARD_2X6_F5", maxTurns: 3, plottable: ["A0", "A1", "B0", "B1"], builders: ["A", "B"], recruiters: [], unlockers: ["A", "B"], unlockable: ["Combat", "Navigation", "Medieval"], researchers: ["A", "B"], trafficCap: 2, allowCrit: false, allowFumble: false, roundEndVictory: true, lockIn: true, refundSci: true, exclCap: true },
  f8_witnesses_econ: { name: "f8_witnesses_econ", source: "formal/witnesses/f8_witnesses.qnt", board: "BOARD_F8_ECON", maxTurns: 3, plottable: ["A1", "B1"], builders: [], recruiters: [], unlockers: [], unlockable: [], researchers: [], trafficCap: 2, allowCrit: false, allowFumble: false, roundEndVictory: true, lockIn: true, refundSci: true, exclCap: true },
})

/** @type {Readonly<Record<string, string>>} */
export const F8_WITNESS_INSTANCE = Object.freeze({
  "W8-01": "f8_witnesses_main",
  "W8-02": "f8_witnesses_main",
  "W8-03": "f8_witnesses_main",
  "W8-04": "f8_witnesses_econ",
  "W8-05": "f8_witnesses_main",
})

export const F8_OBSERVED_VARIABLES = Object.freeze([
  "turn", "activePlayer", "phase", "remainingSlots", "maxSlotsThisTurn", "status", "winner", "victoryReason",
  "units", "tiles", "treasury", "science", "exploredRuinsCount", "connectedTiles", "defeatedEnemyCount",
  "vpBreakdown", "techs", "techFirstUnlockedTurn",
])
export const F8_SPECIFIC_VARIABLES = Object.freeze(["f8Phase", "pendingRuinsChoices", "tileFirstOwner", "roundEndLockedEconA"])
export const F8_AUXILIARY_VARIABLES = Object.freeze(["history"])
export const F8_MODEL_VARIABLES = Object.freeze([...F8_OBSERVED_VARIABLES, ...F8_SPECIFIC_VARIABLES, ...F8_AUXILIARY_VARIABLES])

/** @param {string} p @returns {string} */
const opponent = (p) => (p === "A" ? "B" : "A")
/** @param {string} id @returns {string} */
const playerOf = (id) => (id.startsWith("A") ? "A" : "B")
/** @param {string} id @returns {number} */
const unitRank = (id) => F8_UNIT_IDS.indexOf(id)
/** @template T @param {T} v @returns {T} */
const clone = (v) => structuredClone(v)
/** @param {number[]} xs @returns {number[]} */
const sortedUnique = (xs) => [...new Set(xs)].sort((a, b) => a - b)

/** @param {unknown} value @returns {unknown} */
function canon(value) {
  if (Array.isArray(value)) return value.map(canon)
  if (value !== null && typeof value === "object") {
    const rec = /** @type {Record<string, unknown>} */ (value)
    return Object.fromEntries(Object.keys(rec).sort().map((k) => [k, canon(rec[k])]))
  }
  return value
}
/** @param {unknown} a @param {unknown} b @returns {boolean} */
const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b))
/** @param {F8Unit} u @returns {boolean} */
const isAlive = (u) => u.hp > 0
/** @param {Record<string, F8Unit>} us @param {string} p @param {number} t @returns {string | undefined} */
const enemyAt = (us, p, t) => F8_UNIT_IDS.find((id) => {
  const u = us[id]
  return u !== undefined && u.owner !== p && isAlive(u) && u.pos === t
})
/** @param {Record<string, F8Unit>} us @param {number} t @returns {boolean} */
const occupied = (us, t) => F8_UNIT_IDS.some((id) => {
  const u = us[id]
  return u !== undefined && isAlive(u) && u.pos === t
})
/** @param {string} p @param {Record<string, string[]>} tc @param {number} t @returns {boolean} */
const passableFor = (p, tc, t) => TERRAIN[t] === "Land" || (TERRAIN[t] === "Sea" && (tc[p] ?? []).includes("Navigation"))
/** @param {Record<number, F8Tile>} ts @param {number} t @param {number} cap @returns {boolean} */
const canEnterTile = (ts, t, cap) => TERRAIN[t] === "Sea" || (TERRAIN[t] === "Land" && (ts[t]?.traffic ?? 0) < cap)

/** @param {F8BoardSpec} board @param {Record<number, F8Tile>} ts @param {Record<string, F8Unit>} us @param {string} p @returns {number[]} */
function connectedOf(board, ts, us, p) {
  const cap = /** @type {number} */ (board.capitals[p])
  const pass = new Set(ALL_TILES.filter((t) => !enemyAt(us, p, t) && (ts[t]?.owner === p || (ts[t]?.owner === null && ts[t]?.hasRoad))))
  if (!pass.has(cap)) return []
  const seen = new Set([cap])
  const q = [cap]
  while (q.length > 0) {
    const cur = /** @type {number} */ (q.shift())
    for (const n of ADJ[cur] ?? []) if (pass.has(n) && !seen.has(n)) { seen.add(n); q.push(n) }
  }
  return [...seen].filter((t) => ts[t]?.owner === p).sort((a, b) => a - b)
}

/** @param {Record<string, number[]>} conn @param {Record<number, string | null>} firstOwner @param {boolean} excludeCaptured @returns {Record<string, number[]>} */
function economicConnectedOf(conn, firstOwner, excludeCaptured) {
  if (!excludeCaptured) return conn
  return Object.fromEntries(F8_PLAYERS.map((p) => [p, (conn[p] ?? []).filter((t) => firstOwner[t] === p)]))
}

/**
 * @param {F8BoardSpec} _board @param {Record<number, F8Tile>} ts @param {Record<string, number[]>} conn
 * @param {Record<string, number>} tr @param {Record<string, number>} sc @param {Record<string, number>} ru
 * @param {Record<string, number>} df @param {Record<string, string[]>} tc @param {string} p @returns {F8Vp}
 */
function vpRecord(_board, ts, conn, tr, sc, ru, df, tc, p) {
  const owned = LANDS.filter((t) => ts[t]?.owner === p)
  const c = (conn[p] ?? []).length
  const e = owned.length - c
  const fac = owned.reduce((acc, t) => {
    const tl = /** @type {F8Tile} */ (ts[t])
    return acc + (tl.economicFacility ? 1 : 0) + (tl.scienceFacility ? 1 : 0) + (tl.defenseFacility ? 1 : 0)
  }, 0)
  const r = {
    connectedTiles: F8_CFG.vpConnected * c,
    enclaveTiles: F8_CFG.vpEnclave * e,
    treasury: F8_CFG.vpTreasury * (tr[p] ?? 0),
    defeatedEnemies: F8_CFG.vpDefeat * (df[p] ?? 0),
    facilities: F8_CFG.vpFacility * fac,
    science: F8_CFG.vpScience * (sc[p] ?? 0),
    ruins: F8_CFG.vpRuins * (ru[p] ?? 0),
    techs: F8_CFG.vpPerTech * (tc[p] ?? []).length,
    total: 0,
  }
  r.total = r.connectedTiles + r.enclaveTiles + r.treasury + r.defeatedEnemies + r.facilities + r.science + r.ruins + r.techs
  return r
}

/**
 * @param {F8BoardSpec} board @param {Record<number, F8Tile>} ts @param {Record<string, number[]>} conn
 * @param {Record<number, string | null>} firstOwner @param {Record<string, number>} tr @param {Record<string, number>} sc
 * @param {Record<string, number>} ru @param {Record<string, number>} df @param {Record<string, string[]>} tc
 * @param {boolean} lockedEconA @param {boolean} lockIn @param {boolean} refundSci @param {boolean} excludeCap
 * @returns {{ winner: string, reason: string }}
 */
function roundEndOutcome(board, ts, conn, firstOwner, tr, sc, ru, df, tc, lockedEconA, lockIn, refundSci, excludeCap) {
  const eConn = economicConnectedOf(conn, firstOwner, excludeCap)
  const econA = (lockIn && lockedEconA) || ((eConn["A"] ?? []).length >= F8_CFG.economicTiles && (tr["A"] ?? 0) >= F8_CFG.economicTreasury)
  const econB = (eConn["B"] ?? []).length >= F8_CFG.economicTiles && (tr["B"] ?? 0) >= F8_CFG.economicTreasury
  const medA = (tc["A"] ?? []).includes("Medieval")
  const medB = (tc["B"] ?? []).includes("Medieval")
  const ra = medA ? "ScienceVictory" : econA ? "EconomicVictory" : "NoReason"
  const rb = medB ? "ScienceVictory" : econB ? "EconomicVictory" : "NoReason"
  if (ra === "NoReason" && rb === "NoReason") return { winner: "NoWinner", reason: "NoReason" }
  if (rb === "NoReason") return { winner: "WinnerA", reason: ra }
  if (ra === "NoReason") return { winner: "WinnerB", reason: rb }
  const scVp = refundSci
    ? { A: (sc["A"] ?? 0) + (medA ? F8_CFG.medievalTechCost : 0), B: (sc["B"] ?? 0) + (medB ? F8_CFG.medievalTechCost : 0) }
    : sc
  const va = vpRecord(board, ts, conn, tr, scVp, ru, df, tc, "A").total
  const vb = vpRecord(board, ts, conn, tr, scVp, ru, df, tc, "B").total
  if (va > vb) return { winner: "WinnerA", reason: ra }
  if (vb > va) return { winner: "WinnerB", reason: rb }
  return { winner: "Draw", reason: "DrawResult" }
}

/** @param {number} tr @returns {number} */
const bonusSlots = (tr) => F8_CFG.slotThresholds.filter((x) => tr >= x).length
/** @param {number} tr @returns {number} */
const slotsFor = (tr) => F8_CFG.slotsPerTurn + bonusSlots(tr)
/** @param {string} t @returns {number} */
const techCost = (t) => (t === "Medieval" ? F8_CFG.medievalTechCost : F8_CFG.combatTechCost)
/** @param {string[]} owned @returns {number} */
const prereqCount = (owned) => owned.filter((t) => EARLY_TECHS.includes(t)).length

/** @param {F8CheckerInstance} inst @returns {F8DecodedState} */
function initialF8State(inst) {
  const board = /** @type {F8BoardSpec} */ (BOARDS[inst.board])
  /** @type {Record<number, F8Tile>} */
  const tiles = Object.fromEntries(ALL_TILES.map((t) => [t, {
    owner: board.territory[t] ?? null, traffic: 0, hasRoad: false, harvestedThisTurn: false,
    ruinsExplored: false, economicFacility: false, scienceFacility: false, defenseFacility: false,
  }]))
  /** @type {Record<string, F8Unit>} */
  const units = Object.fromEntries(F8_UNIT_IDS.map((id) => {
    const pos = board.placement[id]
    if (pos !== undefined) {
      const p = playerOf(id)
      return [id, {
        owner: p, pos, hp: F8_INITIAL_HP, mp: p === "A" ? F8_MOVE_LIMIT : 0, actedThisTurn: false, hasMovedThisTurn: false,
        visitedThisTurn: p === "A" ? [pos] : [], stationedAtTurnStart: pos, newlyRecruited: false, deployed: true,
      }]
    }
    return [id, {
      owner: playerOf(id), pos: F8_OFF_BOARD, hp: 0, mp: 0, actedThisTurn: false, hasMovedThisTurn: false,
      visitedThisTurn: [], stationedAtTurnStart: F8_OFF_BOARD, newlyRecruited: false, deployed: false,
    }]
  }))
  const connectedTiles = Object.fromEntries(F8_PLAYERS.map((p) => [p, connectedOf(board, tiles, units, p)]))
  return {
    turn: 1, activePlayer: "A", phase: "PlayerTurn", remainingSlots: slotsFor(F8_CFG.initialTreasury), maxSlotsThisTurn: slotsFor(F8_CFG.initialTreasury),
    status: "Playing", winner: "NoWinner", victoryReason: "NoReason", units, tiles,
    treasury: { A: F8_CFG.initialTreasury, B: F8_CFG.initialTreasury }, science: { A: F8_CFG.initialScience, B: F8_CFG.initialScience },
    exploredRuinsCount: { A: 0, B: 0 }, connectedTiles, defeatedEnemyCount: { A: 0, B: 0 }, vpBreakdown: null,
    techs: { A: [], B: [] }, techFirstUnlockedTurn: Object.fromEntries(F8_TECH_IDS.map((t) => [t, F8_NO_TURN])),
    f8Phase: "F8PlayerTurn", pendingRuinsChoices: [], tileFirstOwner: { ...board.territory }, roundEndLockedEconA: false,
  }
}

/** @param {Record<string, F8Unit>} units @param {number} rem @param {string} uid @returns {number} */
function slotsAfter(units, rem, uid) {
  const u = /** @type {F8Unit} */ (units[uid])
  return u.actedThisTurn || u.hasMovedThisTurn ? rem : rem - 1
}
/** @param {F8Unit} u @param {number} dst @returns {F8Unit} */
function movedUnit(u, dst) {
  return { ...u, pos: dst, mp: u.mp - 1, actedThisTurn: true, hasMovedThisTurn: true, visitedThisTurn: sortedUnique([...u.visitedThisTurn, dst]) }
}
/** @param {Record<number, F8Tile>} tiles @param {number} dst @param {number} cap @returns {Record<number, F8Tile>} */
function enteredTile(tiles, dst, cap) {
  const prev = /** @type {F8Tile} */ (tiles[dst])
  if (TERRAIN[dst] !== "Land" || prev.traffic >= cap) return tiles
  const nt = prev.traffic + 1
  return { ...tiles, [dst]: { ...prev, traffic: nt, hasRoad: prev.hasRoad || nt >= F8_ROAD_THRESHOLD } }
}

/** @param {F8Unit} a @param {number} dst @param {boolean} targetDef @param {boolean} crit @returns {number} */
function meleeDmg(a, dst, targetDef, crit) {
  return Math.max(1, F8_ATK + (FEATURE[a.pos] === "Hill" ? F8_CFG.hillBonus : 0) + (crit ? F8_CFG.critBonus : 0)
    - (FEATURE[dst] === "Forest" ? F8_CFG.forestReduce : 0) - (targetDef ? F8_CFG.defenseReduce : 0))
}
/** @param {F8Unit} a @param {number} dst @param {boolean} targetDef @returns {number} */
function rangedDmg(a, dst, targetDef) {
  return Math.max(1, F8_CFG.rangedAttackPower + (FEATURE[a.pos] === "Hill" ? F8_CFG.hillBonus : 0)
    - (FEATURE[dst] === "Forest" ? F8_CFG.forestReduce : 0) - (targetDef ? F8_CFG.defenseReduce : 0))
}
/** @param {number} attackerPos @param {boolean} attackerDef @returns {number} */
function rangedCounterDmg(attackerPos, attackerDef) {
  return Math.max(1, F8_CFG.rangedCounterPower - (FEATURE[attackerPos] === "Forest" ? F8_CFG.forestReduce : 0) - (attackerDef ? F8_CFG.defenseReduce : 0))
}

/**
 * @param {F8BoardSpec} board @param {F8DecodedState} base @param {string} w @param {string} r
 * @param {Record<string, F8Unit>} us @param {Record<number, F8Tile>} ts @param {Record<string, number[]>} conn
 * @param {Record<string, number>} tr @param {Record<string, number>} sc @param {Record<string, number>} ru
 * @param {Record<number, string | null>} fOwn @param {Record<string, string[]>} [tc] @param {Record<string, number>} [firstTurn]
 * @returns {F8DecodedState}
 */
function finishGame(board, base, w, r, us, ts, conn, tr, sc, ru, fOwn, tc = base.techs, firstTurn = base.techFirstUnlockedTurn) {
  const nextUnits = mapValues(us, (u) => ({ ...u, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [], newlyRecruited: false }))
  const vpBreakdown = Object.fromEntries(F8_PLAYERS.map((q) => [q, vpRecord(board, ts, conn, tr, sc, ru, base.defeatedEnemyCount, tc, q)]))
  return {
    ...base, phase: "GameOver", remainingSlots: 0, maxSlotsThisTurn: 0, status: "Finished", winner: w, victoryReason: r,
    units: nextUnits, tiles: ts, treasury: tr, science: sc, exploredRuinsCount: ru, connectedTiles: conn,
    vpBreakdown, techs: tc, techFirstUnlockedTurn: firstTurn, f8Phase: "F8GameOver", pendingRuinsChoices: [], tileFirstOwner: fOwn, roundEndLockedEconA: false,
  }
}

/**
 * @param {F8CheckerInstance} inst @param {F8BoardSpec} board @param {F8DecodedState} base
 * @param {Record<string, F8Unit>} us0 @param {Record<number, F8Tile>} ts0 @param {Record<string, number>} tr0
 * @param {Record<string, number>} sc0 @param {Record<string, number>} ru0 @param {Record<number, string | null>} fOwn
 * @returns {F8DecodedState}
 */
function finalizeEndTurn(inst, board, base, us0, ts0, tr0, sc0, ru0, fOwn) {
  const p = base.activePlayer
  const np = opponent(p)
  const conn = Object.fromEntries(F8_PLAYERS.map((q) => [q, connectedOf(board, ts0, us0, q)]))
  const aCapFell = ts0[/** @type {number} */ (board.capitals["A"])]?.owner === "B"
  const bCapFell = ts0[/** @type {number} */ (board.capitals["B"])]?.owner === "A"
  if (aCapFell || bCapFell) {
    const w = aCapFell && bCapFell ? "Draw" : bCapFell ? "WinnerA" : "WinnerB"
    return finishGame(board, base, w, "CapitalFall", us0, ts0, conn, tr0, sc0, ru0, fOwn)
  }
  const domestic = (base.techs[p] ?? []).includes("Domestic")
  const cap = /** @type {number} */ (board.capitals[p])
  const targetLands = LANDS.filter((t) => ts0[t]?.owner === p && !ts0[t]?.harvestedThisTurn)
  let addT = 0
  let addS = 0
  const ts1 = clone(ts0)
  for (const t of targetLands) {
    const c = (conn[p] ?? []).includes(t)
    const tl = /** @type {F8Tile} */ (ts0[t])
    addT += (c ? F8_CFG.connectedIncome : F8_CFG.enclaveIncome) + (FEATURE[t] === "Resource" ? (c ? F8_CFG.resConnT : F8_CFG.resEncT) : 0)
      + (tl.economicFacility ? (c ? F8_CFG.ecoConn : F8_CFG.ecoEnc) + (domestic ? F8_CFG.domesticFacilityBonus : 0) : 0)
    addS += (c && t === cap ? F8_CFG.capitalScience : 0)
      + (tl.scienceFacility ? (c ? F8_CFG.sciConn : F8_CFG.sciEnc) + (domestic ? F8_CFG.domesticFacilityBonus : 0) : 0)
    ts1[t] = { ...tl, harvestedThisTurn: true }
  }
  const tr1 = { ...tr0, [p]: (tr0[p] ?? 0) + addT }
  const sc1 = { ...sc0, [p]: (sc0[p] ?? 0) + addS }
  const us1 = mapValues(us0, (u) => u.owner === p && isAlive(u) && u.hp < F8_INITIAL_HP && (conn[p] ?? []).includes(u.pos)
    ? { ...u, hp: Math.min(F8_INITIAL_HP, u.hp + F8_CFG.healAmount) } : u)
  const eConn = economicConnectedOf(conn, fOwn, inst.exclCap)
  const aEconNow = (eConn["A"] ?? []).length >= F8_CFG.economicTiles && (tr1["A"] ?? 0) >= F8_CFG.economicTreasury
  const nextLockInA = inst.roundEndVictory && inst.lockIn && p === "A" ? aEconNow : false
  let roundRes = { winner: "NoWinner", reason: "NoReason" }
  if (inst.roundEndVictory) {
    if (p === "B") {
      roundRes = roundEndOutcome(board, ts1, conn, fOwn, tr1, sc1, ru0, base.defeatedEnemyCount, base.techs, base.roundEndLockedEconA, inst.lockIn, inst.refundSci, inst.exclCap)
    }
  } else {
    const eB = (eConn["B"] ?? []).length >= F8_CFG.economicTiles && (tr1["B"] ?? 0) >= F8_CFG.economicTreasury
    if (aEconNow && eB) roundRes = { winner: "Draw", reason: "DrawResult" }
    else if (aEconNow) roundRes = { winner: "WinnerA", reason: "EconomicVictory" }
    else if (eB) roundRes = { winner: "WinnerB", reason: "EconomicVictory" }
  }
  if (roundRes.winner !== "NoWinner") return finishGame(board, base, roundRes.winner, roundRes.reason, us1, ts1, conn, tr1, sc1, ru0, fOwn)
  if (p === "B" && base.turn >= inst.maxTurns) {
    const fVp = Object.fromEntries(F8_PLAYERS.map((q) => [q, vpRecord(board, ts1, conn, tr1, sc1, ru0, base.defeatedEnemyCount, base.techs, q)]))
    const va = /** @type {F8Vp} */ (fVp["A"]).total
    const vb = /** @type {F8Vp} */ (fVp["B"]).total
    const ca = (conn["A"] ?? []).length
    const cb = (conn["B"] ?? []).length
    const w = va > vb ? "WinnerA" : vb > va ? "WinnerB" : ca > cb ? "WinnerA" : cb > ca ? "WinnerB" : (tr1["A"] ?? 0) > (tr1["B"] ?? 0) ? "WinnerA" : (tr1["B"] ?? 0) > (tr1["A"] ?? 0) ? "WinnerB" : "Draw"
    return finishGame(board, base, w, w === "Draw" ? "DrawResult" : "VpVictory", us1, ts1, conn, tr1, sc1, ru0, fOwn)
  }
  const turnAdvances = p === "B"
  const nextTurn = turnAdvances ? base.turn + 1 : base.turn
  const ts2 = turnAdvances ? mapValues(ts1, (t) => ({ ...t, harvestedThisTurn: false })) : ts1
  const spread = EARLY_TECHS.filter((t) => !(base.techs[np] ?? []).includes(t) && (base.techFirstUnlockedTurn[t] ?? F8_NO_TURN) !== F8_NO_TURN && nextTurn >= (base.techFirstUnlockedTurn[t] ?? 0) + F8_CFG.techSpreadDelayTurns)
  const tc1 = spread.length > 0 ? { ...base.techs, [np]: [...(base.techs[np] ?? []), ...spread].sort() } : base.techs
  const capNp = /** @type {number} */ (board.capitals[np])
  const ts3 = spread.includes("Combat") && ts2[capNp]?.owner === np && !ts2[capNp]?.defenseFacility
    ? { ...ts2, [capNp]: { .../** @type {F8Tile} */ (ts2[capNp]), defenseFacility: true } } : ts2
  const slots = slotsFor(tr1[np] ?? 0)
  const nextUnits = mapValues(us1, (u) => u.owner === np
    ? { ...u, mp: isAlive(u) ? F8_MOVE_LIMIT : 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: isAlive(u) ? [u.pos] : [], stationedAtTurnStart: isAlive(u) ? u.pos : F8_OFF_BOARD, newlyRecruited: false }
    : { ...u, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [], newlyRecruited: false })
  return {
    ...base, turn: nextTurn, activePlayer: np, phase: "PlayerTurn", remainingSlots: slots, maxSlotsThisTurn: slots,
    status: "Playing", winner: "NoWinner", victoryReason: "NoReason", units: nextUnits, tiles: ts3, treasury: tr1, science: sc1,
    exploredRuinsCount: ru0, connectedTiles: conn, vpBreakdown: null, techs: tc1, f8Phase: "F8PlayerTurn",
    pendingRuinsChoices: [], tileFirstOwner: fOwn, roundEndLockedEconA: nextLockInA,
  }
}

/** @param {string} instKey @param {F8DecodedState} s @param {F8Option[][] | null} [fixedTriples] @returns {{ transition: any, next: F8DecodedState }[]} */
export function f8Successors(instKey, s, fixedTriples = null) {
  const inst = F8_INSTANCES[instKey]
  if (!inst) throw new Error(`未知の F8 インスタンス: ${instKey}`)
  const board = /** @type {F8BoardSpec} */ (BOARDS[inst.board])
  if (s.status === "Finished") return [{ transition: { kind: "stay", player: s.activePlayer }, next: clone(s) }]

  if (s.f8Phase === "F8RuinsRewardChoice") {
    const hd = /** @type {F8PendingChoice} */ (s.pendingRuinsChoices[0])
    const rest = s.pendingRuinsChoices.slice(1)
    const p = s.activePlayer
    return hd.candidates.map((opt, choiceIndex) => {
      const tr = { ...s.treasury, [p]: (s.treasury[p] ?? 0) + opt.treasury }
      const sc = { ...s.science, [p]: (s.science[p] ?? 0) + opt.science }
      const u = /** @type {F8Unit} */ (s.units[hd.unitId])
      const us = isAlive(u) && opt.heal > 0 ? { ...s.units, [hd.unitId]: { ...u, hp: Math.min(F8_INITIAL_HP, u.hp + opt.heal) } } : s.units
      const ts = { ...s.tiles, [hd.tileId]: { .../** @type {F8Tile} */ (s.tiles[hd.tileId]), ruinsExplored: true } }
      const ru = { ...s.exploredRuinsCount, [p]: (s.exploredRuinsCount[p] ?? 0) + 1 }
      if (rest.length > 0) {
        return { transition: { kind: "choose", player: p, unit: hd.unitId, tile: hd.tileId, choiceIndex, optionId: opt.id, final: false }, next: { ...s, units: us, tiles: ts, treasury: tr, science: sc, exploredRuinsCount: ru, pendingRuinsChoices: clone(rest) } }
      }
      return { transition: { kind: "choose", player: p, unit: hd.unitId, tile: hd.tileId, choiceIndex, optionId: opt.id, final: true }, next: finalizeEndTurn(inst, board, s, us, ts, tr, sc, ru, s.tileFirstOwner) }
    })
  }

  /** @type {{ transition: any, next: F8DecodedState }[]} */
  const out = []
  const p = s.activePlayer
  const q = opponent(p)
  for (const id of inst.plottable) {
    const u = s.units[id]
    if (!u || u.owner !== p || !isAlive(u) || u.newlyRecruited) continue
    if (u.mp > 0 && (u.actedThisTurn || s.remainingSlots >= 1)) {
      for (const dst of ADJ[u.pos] ?? []) {
        if (passableFor(p, s.techs, dst) && canEnterTile(s.tiles, dst, inst.trafficCap) && !occupied(s.units, dst) && !u.visitedThisTurn.includes(dst)) {
          const us = { ...s.units, [id]: movedUnit(u, dst) }
          const ts = enteredTile(s.tiles, dst, inst.trafficCap)
          const conn = Object.fromEntries(F8_PLAYERS.map((r) => [r, connectedOf(board, ts, us, r)]))
          out.push({ transition: { kind: "move", player: p, unit: id, from: u.pos, to: dst }, next: { ...s, units: us, tiles: ts, connectedTiles: conn, remainingSlots: slotsAfter(s.units, s.remainingSlots, id) } })
        }
        const did = enemyAt(s.units, p, dst)
        if (did && passableFor(p, s.techs, dst) && canEnterTile(s.tiles, dst, inst.trafficCap)) {
          for (const crit of inst.allowCrit ? [false, true] : [false]) {
            const dealt = meleeDmg(u, dst, Boolean(s.tiles[dst]?.defenseFacility), crit)
            const def = /** @type {F8Unit} */ (s.units[did])
            const killed = def.hp <= dealt
            const aDies = !killed && u.hp <= F8_ATK
            const us = clone(s.units)
            us[id] = killed ? { ...u, pos: dst, mp: 0, actedThisTurn: true, hasMovedThisTurn: true, visitedThisTurn: sortedUnique([...u.visitedThisTurn, dst]) }
              : aDies ? { ...u, pos: F8_OFF_BOARD, hp: 0, mp: 0, actedThisTurn: true } : { ...u, hp: u.hp - F8_ATK, mp: 0, actedThisTurn: true }
            us[did] = killed ? { ...def, pos: F8_OFF_BOARD, hp: 0, mp: 0, actedThisTurn: true } : { ...def, hp: def.hp - dealt }
            const ts = killed ? enteredTile(s.tiles, dst, inst.trafficCap) : s.tiles
            const conn = Object.fromEntries(F8_PLAYERS.map((r) => [r, connectedOf(board, ts, us, r)]))
            const df = killed ? { ...s.defeatedEnemyCount, [p]: (s.defeatedEnemyCount[p] ?? 0) + 1 }
              : aDies ? { ...s.defeatedEnemyCount, [q]: (s.defeatedEnemyCount[q] ?? 0) + 1 } : s.defeatedEnemyCount
            out.push({ transition: { kind: "attack", player: p, unit: id, from: u.pos, to: dst, crit, dealt, killed }, next: { ...s, units: us, tiles: ts, connectedTiles: conn, defeatedEnemyCount: df, remainingSlots: slotsAfter(s.units, s.remainingSlots, id) } })
          }
        }
      }
    }
    if (!u.actedThisTurn && !u.hasMovedThisTurn && u.mp === F8_MOVE_LIMIT && (s.techs[p] ?? []).includes("Combat") && s.remainingSlots >= 1) {
      for (const dst of DIST2[u.pos] ?? []) {
        const did = enemyAt(s.units, p, dst)
        if (!did) continue
        const tDef = Boolean(s.tiles[dst]?.defenseFacility)
        const dealt = rangedDmg(u, dst, tDef)
        const def = /** @type {F8Unit} */ (s.units[did])
        const killed = def.hp <= dealt
        const canCounter = !killed && tDef
        const taken = canCounter ? rangedCounterDmg(u.pos, Boolean(s.tiles[u.pos]?.defenseFacility)) : 0
        const aDies = canCounter && u.hp <= taken
        const us = clone(s.units)
        us[id] = aDies ? { ...u, pos: F8_OFF_BOARD, hp: 0, mp: 0, actedThisTurn: true } : { ...u, hp: u.hp - taken, mp: 0, actedThisTurn: true }
        us[did] = killed ? { ...def, pos: F8_OFF_BOARD, hp: 0, mp: 0, actedThisTurn: true } : { ...def, hp: def.hp - dealt }
        const conn = Object.fromEntries(F8_PLAYERS.map((r) => [r, connectedOf(board, s.tiles, us, r)]))
        const df = killed ? { ...s.defeatedEnemyCount, [p]: (s.defeatedEnemyCount[p] ?? 0) + 1 }
          : aDies ? { ...s.defeatedEnemyCount, [q]: (s.defeatedEnemyCount[q] ?? 0) + 1 } : s.defeatedEnemyCount
        out.push({ transition: { kind: "ranged", player: p, unit: id, from: u.pos, to: dst, dealt, killed }, next: { ...s, units: us, connectedTiles: conn, defeatedEnemyCount: df, remainingSlots: slotsAfter(s.units, s.remainingSlots, id) } })
      }
    }
    if (inst.builders.includes(p) && !u.actedThisTurn && !u.hasMovedThisTurn && u.mp === F8_MOVE_LIMIT && s.remainingSlots >= 1 && TERRAIN[u.pos] === "Land" && s.tiles[u.pos]?.owner === p) {
      /** @type {readonly [string, "economicFacility" | "scienceFacility" | "defenseFacility"][]} */
      const facs = [["Economic", "economicFacility"], ["Science", "scienceFacility"], ["Defense", "defenseFacility"]]
      for (const [facKey, field] of facs) {
        const tl = /** @type {F8Tile} */ (s.tiles[u.pos])
        if (tl[field] || (s.treasury[p] ?? 0) < F8_CFG.ecoCost) continue
        if (facKey === "Defense" && !(s.techs[p] ?? []).includes("Combat")) continue
        const us = { ...s.units, [id]: { ...u, mp: 0, actedThisTurn: true } }
        const ts = { ...s.tiles, [u.pos]: { ...tl, [field]: true } }
        const conn = Object.fromEntries(F8_PLAYERS.map((r) => [r, connectedOf(board, ts, us, r)]))
        out.push({ transition: { kind: "build", player: p, unit: id, tile: u.pos, facility: facKey }, next: { ...s, units: us, tiles: ts, connectedTiles: conn, treasury: { ...s.treasury, [p]: (s.treasury[p] ?? 0) - F8_CFG.ecoCost }, remainingSlots: s.remainingSlots - 1 } })
      }
    }
  }
  if (inst.recruiters.includes(p) && s.remainingSlots >= 1 && (s.treasury[p] ?? 0) >= F8_CFG.recruitCost) {
    const cap = /** @type {number} */ (board.capitals[p])
    const cands = ALL_TILES.filter((t) => TERRAIN[t] !== "Mountain" && TERRAIN[t] !== "Sea" && s.tiles[t]?.owner === p && (t === cap || ((ADJ[cap] ?? []).includes(t) && (s.connectedTiles[p] ?? []).includes(t))) && !occupied(s.units, t))
    const reserve = F8_UNIT_IDS.filter((id) => playerOf(id) === p && !s.units[id]?.deployed)
    if (cands.length === 0) {
      out.push({ transition: { kind: "recruit", player: p, outcome: "misfired" }, next: { ...s, treasury: { ...s.treasury, [p]: (s.treasury[p] ?? 0) + F8_CFG.misfireT }, science: { ...s.science, [p]: (s.science[p] ?? 0) + F8_CFG.misfireS }, remainingSlots: s.remainingSlots - 1 } })
    } else {
      const tile = cands.includes(cap) ? cap : Math.min(...cands)
      for (const rid of reserve) {
        const us = { ...s.units, [rid]: { owner: p, pos: tile, hp: F8_INITIAL_HP, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [], stationedAtTurnStart: tile, newlyRecruited: true, deployed: true } }
        const ts = enteredTile(s.tiles, tile, inst.trafficCap)
        const conn = Object.fromEntries(F8_PLAYERS.map((r) => [r, connectedOf(board, ts, us, r)]))
        out.push({ transition: { kind: "recruit", player: p, outcome: "placed", unit: rid, tile }, next: { ...s, units: us, tiles: ts, connectedTiles: conn, treasury: { ...s.treasury, [p]: (s.treasury[p] ?? 0) - F8_CFG.recruitCost }, remainingSlots: s.remainingSlots - 1 } })
      }
    }
  }
  if (inst.unlockers.includes(p)) {
    for (const tech of inst.unlockable) {
      const cost = techCost(tech)
      if ((s.techs[p] ?? []).includes(tech) || (s.science[p] ?? 0) < cost) continue
      if (tech === "Medieval" && prereqCount(s.techs[p] ?? []) < F8_CFG.medievalRequiredTechs) continue
      const tc = { ...s.techs, [p]: [...(s.techs[p] ?? []), tech].sort() }
      const sc = { ...s.science, [p]: (s.science[p] ?? 0) - cost }
      const cap = /** @type {number} */ (board.capitals[p])
      const ts = tech === "Combat" && s.tiles[cap]?.owner === p && !s.tiles[cap]?.defenseFacility ? { ...s.tiles, [cap]: { .../** @type {F8Tile} */ (s.tiles[cap]), defenseFacility: true } } : s.tiles
      const first = (s.techFirstUnlockedTurn[tech] ?? F8_NO_TURN) === F8_NO_TURN ? { ...s.techFirstUnlockedTurn, [tech]: s.turn } : s.techFirstUnlockedTurn
      if (tech === "Medieval" && !inst.roundEndVictory) {
        out.push({ transition: { kind: "unlock", player: p, tech, victory: true }, next: finishGame(board, s, p === "A" ? "WinnerA" : "WinnerB", "ScienceVictory", s.units, ts, s.connectedTiles, s.treasury, sc, s.exploredRuinsCount, s.tileFirstOwner, tc, first) })
      } else {
        out.push({ transition: { kind: "unlock", player: p, tech, victory: false }, next: { ...s, tiles: ts, science: sc, techs: tc, techFirstUnlockedTurn: first, remainingSlots: s.remainingSlots } })
      }
    }
  }
  if (inst.researchers.includes(p) && s.remainingSlots >= 1 && (s.treasury[p] ?? 0) >= F8_CFG.additionalResearchCost) {
    for (const fumble of inst.allowFumble ? [false, true] : [false]) {
      const gained = fumble ? F8_CFG.additionalResearchFumbleScience : F8_CFG.additionalResearchSuccessScience
      out.push({ transition: { kind: "research", player: p, fumble, gained }, next: { ...s, treasury: { ...s.treasury, [p]: (s.treasury[p] ?? 0) - F8_CFG.additionalResearchCost }, science: { ...s.science, [p]: (s.science[p] ?? 0) + gained }, remainingSlots: s.remainingSlots - 1 } })
    }
  }

  const stationed = LANDS.filter((t) => F8_UNIT_IDS.some((id) => {
    const u = s.units[id]
    return u !== undefined && u.owner === p && isAlive(u) && u.pos === t
  }))
  const captured = stationed.filter((t) => s.tiles[t]?.owner !== p)
  const firstArr = captured.filter((t) => !s.tiles[t]?.harvestedThisTurn)
  const fOwn = Object.fromEntries(ALL_TILES.map((t) => [t, captured.includes(t) && s.tileFirstOwner[t] === null ? p : (s.tileFirstOwner[t] ?? null)]))
  const ts1 = clone(s.tiles)
  for (const t of captured) {
    const prev = /** @type {F8Tile} */ (s.tiles[t])
    ts1[t] = { ...prev, owner: p, harvestedThisTurn: prev.harvestedThisTurn || firstArr.includes(t), defenseFacility: prev.owner !== null ? false : prev.defenseFacility }
  }
  const addFirstT = firstArr.reduce((acc, t) => acc + F8_CFG.firstArrivalIncome + (FEATURE[t] === "Resource" ? F8_CFG.resFirstT : 0), 0)
  const addFirstS = firstArr.reduce((acc, t) => acc + (FEATURE[t] === "Resource" ? F8_CFG.resFirstS : 0), 0)
  const tr1 = { ...s.treasury, [p]: (s.treasury[p] ?? 0) + addFirstT }
  const sc1 = { ...s.science, [p]: (s.science[p] ?? 0) + addFirstS }
  const ruinsUnits = F8_UNIT_IDS.filter((id) => {
    const u = s.units[id]
    return u !== undefined && u.owner === p && isAlive(u) && TERRAIN[u.pos] === "Land" && FEATURE[u.pos] === "Ruins" && !s.tiles[u.pos]?.ruinsExplored
  })
  if (ruinsUnits.length > 0) {
    const triples = fixedTriples ?? [/** @type {F8Option[]} */ ([...TRIBE_POOL.slice(0, 3)])]
    for (const cand of triples) {
      const queue = ruinsUnits.map((uid) => ({ unitId: uid, tileId: /** @type {F8Unit} */ (s.units[uid]).pos, candidates: clone(cand) }))
      out.push({
        transition: { kind: "capture", player: p, tiles: queue.map((e) => e.tileId), units: queue.map((e) => e.unitId) },
        next: { ...s, tiles: ts1, treasury: tr1, science: sc1, f8Phase: "F8RuinsRewardChoice", pendingRuinsChoices: queue, tileFirstOwner: fOwn },
      })
    }
  } else {
    out.push({ transition: { kind: "end", player: p, turn: s.turn }, next: finalizeEndTurn(inst, board, s, s.units, ts1, tr1, sc1, s.exploredRuinsCount, fOwn) })
  }
  return out
}

// ---- ITF デコード・整合検査 ----

/** @param {unknown} raw @param {string} at @returns {F8Tile} */
const decodeTile = (raw, at) => {
  const t = exactObject(raw, TILE_FIELDS, at)
  return { owner: itfOwner(t["owner"], `${at}.owner`), traffic: itfInt(t["traffic"], `${at}.traffic`), hasRoad: itfBool(t["hasRoad"], `${at}.hasRoad`), harvestedThisTurn: itfBool(t["harvestedThisTurn"], `${at}.harvestedThisTurn`), ruinsExplored: itfBool(t["ruinsExplored"], `${at}.ruinsExplored`), economicFacility: itfBool(t["economicFacility"], `${at}.economicFacility`), scienceFacility: itfBool(t["scienceFacility"], `${at}.scienceFacility`), defenseFacility: itfBool(t["defenseFacility"], `${at}.defenseFacility`) }
}
/** @param {unknown} raw @param {string} at @returns {F8Unit} */
const decodeUnit = (raw, at) => {
  const u = exactObject(raw, UNIT_FIELDS, at)
  return { owner: itfStr(u["owner"], `${at}.owner`), pos: itfInt(u["pos"], `${at}.pos`), hp: itfInt(u["hp"], `${at}.hp`), mp: itfInt(u["mp"], `${at}.mp`), actedThisTurn: itfBool(u["actedThisTurn"], `${at}.actedThisTurn`), hasMovedThisTurn: itfBool(u["hasMovedThisTurn"], `${at}.hasMovedThisTurn`), visitedThisTurn: sortedUnique(itfSet(u["visitedThisTurn"], itfInt, `${at}.visitedThisTurn`)), stationedAtTurnStart: itfInt(u["stationedAtTurnStart"], `${at}.stationedAtTurnStart`), newlyRecruited: itfBool(u["newlyRecruited"], `${at}.newlyRecruited`), deployed: itfBool(u["deployed"], `${at}.deployed`) }
}
/** @param {unknown} raw @param {string} at @returns {F8Option} */
const decodeOption = (raw, at) => {
  const o = exactObject(raw, OPTION_FIELDS, at)
  return { id: itfStr(o["id"], `${at}.id`), treasury: itfInt(o["treasury"], `${at}.treasury`), science: itfInt(o["science"], `${at}.science`), heal: itfInt(o["heal"], `${at}.heal`) }
}
/** @param {unknown} raw @param {string} at @returns {Record<string, F8Vp> | null} */
function decodeVp(raw, at) {
  const { tag, value } = itfTagged(raw, at)
  if (tag === "NoVp") { itfUnit(value, `${at}.value`); return null }
  if (tag !== "VpOf") throw new Error(`${at} のタグ ${tag} が NoVp / VpOf ではありません`)
  const byP = itfMap(value, itfStr, `${at}.value`)
  expectKeys(byP, [...F8_PLAYERS], `${at}.value`)
  return mapValues(byP, (r, p) => {
    const rec = exactObject(r, VP_FIELDS, `${at}.${p}`)
    return /** @type {F8Vp} */ (Object.fromEntries(VP_FIELDS.map((f) => [f, itfInt(rec[f], `${at}.${p}.${f}`)])))
  })
}

/** @param {Record<string, any>} state @param {number} index @returns {F8DecodedState} */
export function decodeF8State(state, index) {
  if (!isPlainObject(state)) throw new Error(`状態${index} がオブジェクトではありません`)
  const locals = Object.keys(state).filter((k) => k !== "#meta" && !k.startsWith("mbt::")).map((k) => k.split("::").at(-1))
  if (JSON.stringify([...locals].sort()) !== JSON.stringify([...F8_MODEL_VARIABLES].sort())) {
    throw new Error(`状態${index} の変数一覧が F8 の23変数と一致しません`)
  }
  /** @param {string} n @returns {Record<string, unknown>} */
  const byP = (n) => { const m = itfMap(variable(state, n), itfStr, n); expectKeys(m, [...F8_PLAYERS], n); return m }
  /** @param {string} n @returns {Record<string, number>} */
  const ints = (n) => mapValues(byP(n), (r, p) => itfInt(r, `${n}.${p}`))
  const units = itfMap(variable(state, "units"), itfStr, "units")
  const tiles = itfMap(variable(state, "tiles"), itfInt, "tiles")
  const firstOwner = itfMap(variable(state, "tileFirstOwner"), itfInt, "tileFirstOwner")
  const firstTurn = itfMap(variable(state, "techFirstUnlockedTurn"), itfStr, "techFirstUnlockedTurn")
  expectKeys(units, [...F8_UNIT_IDS], "units")
  expectKeys(tiles, ALL_TILES.map(String), "tiles")
  expectKeys(firstOwner, ALL_TILES.map(String), "tileFirstOwner")
  expectKeys(firstTurn, [...F8_TECH_IDS], "techFirstUnlockedTurn")
  const pendingRaw = variable(state, "pendingRuinsChoices")
  if (!Array.isArray(pendingRaw)) throw new Error("pendingRuinsChoices が List ではありません")
  return {
    turn: itfInt(variable(state, "turn"), "turn"),
    activePlayer: itfStr(variable(state, "activePlayer"), "activePlayer"),
    phase: itfEnum(variable(state, "phase"), PHASES, "phase"),
    remainingSlots: itfInt(variable(state, "remainingSlots"), "remainingSlots"),
    maxSlotsThisTurn: itfInt(variable(state, "maxSlotsThisTurn"), "maxSlotsThisTurn"),
    status: itfEnum(variable(state, "status"), STATUSES, "status"),
    winner: itfEnum(variable(state, "winner"), WINNERS, "winner"),
    victoryReason: itfEnum(variable(state, "victoryReason"), REASONS, "victoryReason"),
    units: mapValues(units, (r, id) => decodeUnit(r, `units.${id}`)),
    tiles: /** @type {Record<number, F8Tile>} */ (mapValues(tiles, (r, t) => decodeTile(r, `tiles.${t}`))),
    treasury: ints("treasury"),
    science: ints("science"),
    exploredRuinsCount: ints("exploredRuinsCount"),
    connectedTiles: mapValues(byP("connectedTiles"), (r, p) => sortedUnique(itfSet(r, itfInt, `connectedTiles.${p}`))),
    defeatedEnemyCount: ints("defeatedEnemyCount"),
    vpBreakdown: decodeVp(variable(state, "vpBreakdown"), "vpBreakdown"),
    techs: mapValues(byP("techs"), (r, p) => [...itfSet(r, itfStr, `techs.${p}`)].sort()),
    techFirstUnlockedTurn: mapValues(firstTurn, (r, t) => itfInt(r, `techFirstUnlockedTurn.${t}`)),
    f8Phase: itfEnum(variable(state, "f8Phase"), F8_PHASES, "f8Phase"),
    pendingRuinsChoices: pendingRaw.map((e, i) => {
      const rec = exactObject(e, ["candidates", "tileId", "unitId"], `pendingRuinsChoices[${i}]`)
      if (!Array.isArray(rec["candidates"])) throw new Error(`pendingRuinsChoices[${i}].candidates が List ではありません`)
      return { unitId: itfStr(rec["unitId"], `unitId`), tileId: itfInt(rec["tileId"], `tileId`), candidates: rec["candidates"].map((/** @type {unknown} */ o, /** @type {number} */ j) => decodeOption(o, `cand[${j}]`)) }
    }),
    tileFirstOwner: /** @type {Record<number, string | null>} */ (mapValues(firstOwner, (r, t) => itfOwner(r, `tileFirstOwner.${t}`))),
    roundEndLockedEconA: itfBool(variable(state, "roundEndLockedEconA"), "roundEndLockedEconA"),
  }
}

/** @param {F8CheckerInstance} inst @param {F8DecodedState} s @param {string} where */
function validateF8State(inst, s, where) {
  const board = /** @type {F8BoardSpec} */ (BOARDS[inst.board])
  for (const t of ALL_TILES) {
    if (s.tiles[t]?.owner !== null && s.tileFirstOwner[t] === null) throw new Error(`${where}: tile ${t} は領有済みだが tileFirstOwner が null`)
    if (TERRAIN[t] !== "Land" && (s.tiles[t]?.owner !== null || s.tileFirstOwner[t] !== null)) throw new Error(`${where}: 非陸 ${t} に領有あり`)
  }
  if (s.roundEndLockedEconA && !(s.status === "Playing" && s.activePlayer === "B" && inst.roundEndVictory && inst.lockIn)) {
    throw new Error(`${where}: roundEndLockedEconA の状態条件違反`)
  }
  if (s.status === "Finished" && s.roundEndLockedEconA) throw new Error(`${where}: 決着後に roundEndLockedEconA が true`)
  if (s.status === "Playing" && s.f8Phase !== "F8RuinsRewardChoice") {
    if (s.tiles[/** @type {number} */ (board.capitals["A"])]?.owner === "B" || s.tiles[/** @type {number} */ (board.capitals["B"])]?.owner === "A") {
      throw new Error(`${where}: 選択フェーズ以外の進行中に首都が陥落している`)
    }
  }
  if (s.f8Phase === "F8RuinsRewardChoice") {
    if (s.status !== "Playing" || s.pendingRuinsChoices.length === 0) throw new Error(`${where}: 選択フェーズのキュー不整合`)
    s.pendingRuinsChoices.forEach((c, idx) => {
      if (FEATURE[c.tileId] !== "Ruins" || s.tiles[c.tileId]?.owner !== s.activePlayer || s.tiles[c.tileId]?.ruinsExplored) {
        throw new Error(`${where}: pendingRuinsChoices[${idx}] の遺跡条件違反`)
      }
      if (c.candidates.length !== 3 || new Set(c.candidates.map((o) => o.id)).size !== 3) {
        throw new Error(`${where}: pendingRuinsChoices[${idx}] は重複なし3択でなければならない`)
      }
      for (const opt of c.candidates) if (!TRIBE_POOL.some((p) => same(p, opt))) throw new Error(`${where}: 未知の部族候補 ${opt.id}`)
      const prevChoice = s.pendingRuinsChoices[idx - 1]
      if (idx > 0 && prevChoice && unitRank(prevChoice.unitId) >= unitRank(c.unitId)) {
        throw new Error(`${where}: pendingRuinsChoices の部隊 ID 順が標準順ではない`)
      }
    })
  } else if (s.pendingRuinsChoices.length !== 0) {
    throw new Error(`${where}: 選択フェーズ外で pendingRuinsChoices が空ではない`)
  }
}

/** @param {Record<string, any>[]} states @param {string} instKey @returns {{ decoded: F8DecodedState[], transitions: any[] }} */
export function classifyF8Transitions(states, instKey) {
  const inst = F8_INSTANCES[instKey]
  if (!inst) throw new Error(`未知の F8 インスタンス: ${instKey}`)
  const decoded = states.map((raw, i) => decodeF8State(raw, i))
  decoded.forEach((s, i) => validateF8State(inst, s, `状態${i}`))
  const init = initialF8State(inst)
  if (!same(decoded[0], init)) throw new Error("状態0が F8 の init と一致しません")
  /** @type {any[]} */
  const transitions = []
  for (let i = 0; i < decoded.length - 1; i++) {
    const pre = /** @type {F8DecodedState} */ (decoded[i])
    const post = /** @type {F8DecodedState} */ (decoded[i + 1])
    const fixedTriples = post.f8Phase === "F8RuinsRewardChoice" && pre.f8Phase !== "F8RuinsRewardChoice"
      ? [/** @type {F8PendingChoice} */ (post.pendingRuinsChoices[0]).candidates]
      : null
    const matches = f8Successors(instKey, pre, fixedTriples).filter((c) => same(c.next, post))
    if (matches.length === 0) throw new Error(`状態${i}→${i + 1} が F8 の正当な遷移規則で説明できません`)
    if (matches.length > 1 && matches.some((m) => m.transition.kind !== "attack")) {
      throw new Error(`状態${i}→${i + 1} が複数遷移に曖昧一致しました`)
    }
    const firstMatch = /** @type {{ transition: any }} */ (matches[0])
    const chosen = matches.length === 2 ? { ...firstMatch.transition, crit: null } : firstMatch.transition
    transitions.push({ ...chosen, index: i })
  }
  return { decoded, transitions }
}

/** @type {Record<string, (ctx: { states: F8DecodedState[], transitions: any[] }) => boolean>} */
const WITNESSES = {
  "W8-01": ({ states }) => {
    const last = /** @type {F8DecodedState} */ (states.at(-1))
    return last.status === "Finished" && last.winner === "WinnerA" && last.victoryReason === "ScienceVictory" &&
      last.activePlayer === "B" && states.some((s) => s.status === "Playing" && s.activePlayer === "A" && (s.techs["A"] ?? []).includes("Medieval"))
  },
  "W8-02": ({ states }) => {
    const last = /** @type {F8DecodedState} */ (states.at(-1))
    const lockedEarlier = states.some((s) => s.status === "Playing" && s.roundEndLockedEconA)
    const eConn = economicConnectedOf(last.connectedTiles, last.tileFirstOwner, true)
    return lockedEarlier && last.status === "Finished" && last.winner === "WinnerA" && last.victoryReason === "EconomicVictory" &&
      (eConn["A"] ?? []).length < F8_CFG.economicTiles
  },
  "W8-03": ({ states }) => {
    const last = /** @type {F8DecodedState} */ (states.at(-1))
    const eConn = economicConnectedOf(last.connectedTiles, last.tileFirstOwner, true)
    return last.status === "Finished" && last.winner === "WinnerA" && last.victoryReason === "ScienceVictory" &&
      (last.techs["A"] ?? []).includes("Medieval") && !(last.techs["B"] ?? []).includes("Medieval") &&
      (last.treasury["B"] ?? 0) >= F8_CFG.economicTreasury && (eConn["B"] ?? []).length >= F8_CFG.economicTiles
  },
  "W8-04": ({ states }) => states.some((s) => {
    const eConn = economicConnectedOf(s.connectedTiles, s.tileFirstOwner, true)
    return s.status === "Playing" && s.tiles[7]?.owner === "A" && s.tileFirstOwner[7] === "B" &&
      (s.connectedTiles["A"] ?? []).length >= F8_CFG.economicTiles && (s.treasury["A"] ?? 0) >= F8_CFG.economicTreasury &&
      (eConn["A"] ?? []).length < F8_CFG.economicTiles && !s.roundEndLockedEconA
  }),
  "W8-05": ({ states, transitions }) => transitions.some((t, i) => {
    if (t.kind !== "choose") return false
    const pre = /** @type {F8DecodedState} */ (states[i])
    const post = /** @type {F8DecodedState} */ (states[i + 1])
    const opt = pre.pendingRuinsChoices[0]?.candidates[t.choiceIndex]
    return Boolean(opt && opt.heal > 0 && (pre.units[t.unit]?.hp ?? 0) < F8_INITIAL_HP && (post.units[t.unit]?.hp ?? 0) > (pre.units[t.unit]?.hp ?? 0))
  }),
}

/** @param {string} instKey @param {F8DecodedState[]} decoded @param {any[]} transitions @returns {string} */
function summarize(instKey, decoded, transitions) {
  const last = /** @type {F8DecodedState} */ (decoded.at(-1))
  const steps = transitions.map((t) => {
    if (t.kind === "move") return `${t.unit} ${t.from}→${t.to}`
    if (t.kind === "attack") return `攻撃 ${t.unit}→${t.to}(${t.dealt})`
    if (t.kind === "ranged") return `射撃 ${t.unit}→${t.to}(${t.dealt})`
    if (t.kind === "build") return `建設 ${t.unit}@${t.tile} ${t.facility}`
    if (t.kind === "recruit") return `徴兵 ${t.unit ?? "不発"}`
    if (t.kind === "unlock") return `解禁(${t.player}) ${t.tech}`
    if (t.kind === "research") return `研究(${t.player}) +${t.gained}`
    if (t.kind === "capture") return `選択突入(${t.player}) [${t.units.map((/** @type {string} */ u, /** @type {number} */ k) => `${u}@${t.tiles[k]}`).join(",")}]`
    if (t.kind === "choose") return `部族選択(${t.player}) ${t.optionId}${t.final ? "・完遂" : ""}`
    if (t.kind === "end") return `手番終了(${t.player})`
    return `決着後(${t.player})`
  })
  return `反例${decoded.length}状態（${instKey}）、T${last.turn} ${last.status}/${last.victoryReason}、${steps.join(" / ")}`
}

/** @param {string} name @param {Record<string, any>[]} states @returns {string} */
export function checkF8Witness(name, states) {
  const fn = WITNESSES[name]
  const instKey = F8_WITNESS_INSTANCE[name]
  if (!fn || !instKey) throw new Error(`未知の F8 Witness: ${name}`)
  const { decoded, transitions } = classifyF8Transitions(states, instKey)
  if (!fn({ states: decoded, transitions })) throw new Error(`${name} の事象が状態遷移で確認できません`)
  return summarize(instKey, decoded, transitions)
}

/** @param {string} name @param {string} text @returns {string} */
export function checkF8WitnessText(name, text) {
  return checkF8Witness(name, parseStrictItfJson(text, name).states)
}

/** @param {Record<string, any>[]} states @param {string} instKey @returns {string} */
export function describeF8Trace(states, instKey) {
  const { decoded, transitions } = classifyF8Transitions(states, instKey)
  return summarize(instKey, decoded, transitions)
}
