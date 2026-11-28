// M3 F0（F1+F2+F3 統合、BOARD_2X4_HEX）の Witness 反例 ITF を、Quint の式を使わずに確かめる。
//
// 生 ITF を scripts/itf-strict.mjs で厳格にデコードし（重複キー・異型キー・未知タグ・余分な項目を拒否）、各状態の
// 観測13項目（turn・activePlayer・phase・remainingSlots・status・winner・victoryReason・units（8項目）・
// tiles（owner・traffic・hasRoad・harvestedThisTurn）・treasury・connectedTiles・defeatedEnemyCount・vpBreakdown）を欠けなく読む。
// 1状態ごとの整合（部隊の手番中だけの項目・消滅・積み重ね・海の非領有・道路の閾値・撃破数・決着と VP 内訳の整合）に加え、
// connectedTiles が盤面と部隊位置から独立に再計算した補給接続（首都からの幅優先探索）と一致することを確かめる。
// 連続する状態 states[i] → states[i+1] は、states[i] から規則どおりに作れる次の状態（1歩移動・近接攻撃・手番終了、
// 決着後は無変化）を列挙し、観測13項目が完全に一致する操作がちょうど1つのときだけその操作として分類する。
// 手番終了では M3-05 の①〜⑧をこの中で計算し直し、精算（領有・先着・安定生産・回復）を遷移に付ける。
// 完全な Witness（checkF0Witness）では、状態0が formal/f0_mvp_integrated.qnt の init と一致することも求める。
// モデルの検査用の補助変数（lastAction・frozen・history）は、あることだけを確かめ、中身は判定に使わない。

import { exactObject, expectKeys, isPlainObject, itfBool, itfEnum, itfInt, itfMap, itfOwner, itfSet, itfStr, itfTagged, itfUnit, mapValues, parseStrictItfJson, variable } from "./itf-strict.mjs"

/**
 * @typedef {{ owner: string, pos: number, hp: number, mp: number, actedThisTurn: boolean, hasMovedThisTurn: boolean,
 *   visitedThisTurn: number[], stationedAtTurnStart: number }} UnitView
 * @typedef {{ owner: string | null, traffic: number, hasRoad: boolean, harvestedThisTurn: boolean }} TileView
 * @typedef {{ connectedTiles: number, enclaveTiles: number, treasury: number, defeatedEnemies: number, total: number }} VpView
 * @typedef {object} F0State
 * @property {number} turn
 * @property {string} activePlayer
 * @property {string} phase
 * @property {number} remainingSlots
 * @property {string} status
 * @property {string} winner
 * @property {string} victoryReason
 * @property {Record<string, UnitView>} units
 * @property {Record<string, TileView>} tiles
 * @property {Record<string, number>} treasury
 * @property {Record<string, number[]>} connectedTiles
 * @property {Record<string, number>} defeatedEnemyCount
 * @property {Record<string, VpView> | null} vpBreakdown
 */
/**
 * 手番終了の精算（チェッカーが計算し直したもの）。
 * @typedef {{ player: string, captured: number[], first: number[], stableConnected: number[], stableEnclave: number[],
 *   healed: Record<string, number>, capitalFell: boolean }} Settlement
 * @typedef {{ kind: "move", index: number, player: string, unit: string, from: number, to: number }
 *   | { kind: "attack", index: number, player: string, unit: string, from: number, to: number, killed: boolean, attackerDied: boolean }
 *   | { kind: "end", index: number, player: string, turn: number, settlement: Settlement }
 *   | { kind: "stay", index: number, player: string }} Transition
 * @typedef {{ name: string, maxTurns: number, plottable: string[], ecoTiles: number, ecoTreasury: number }} F0Instance
 */

// RuleConfig（M3-03）と F1 の戦闘・移動の定数（formal/f1_turn_types.qnt・formal/f0_mvp_integrated.qnt と同じ値）。
const CONNECTED_INCOME = 2
const ENCLAVE_INCOME = 1
const FIRST_ARRIVAL_INCOME = 1
const HEAL_AMOUNT = 1
const INITIAL_HP = 4
const ATK = 2
const MOVE_LIMIT = 2
const SLOTS_PER_TURN = 2
const ROAD_THRESHOLD = 2
const VP_CONNECTED = 4
const VP_ENCLAVE = 2
const VP_TREASURY = 1
const VP_DEFEAT = 4
const OFF_BOARD = -1
const PLAYERS = ["A", "B"]
const UNIT_IDS = ["A0", "A1", "B0", "B1"]
const PHASES = ["PlayerTurn", "GameOver"]
const STATUSES = ["Playing", "Finished"]
const WINNERS = ["NoWinner", "WinnerA", "WinnerB", "Draw"]
const REASONS = ["NoReason", "CapitalFall", "EconomicVictory", "VpVictory", "DrawResult"]
const UNIT_FIELDS = ["actedThisTurn", "hasMovedThisTurn", "hp", "mp", "owner", "pos", "stationedAtTurnStart", "visitedThisTurn"]
const TILE_FIELDS = ["harvestedThisTurn", "hasRoad", "owner", "traffic"]
const VP_FIELDS = ["connectedTiles", "defeatedEnemies", "enclaveTiles", "total", "treasury"]

/** 観測13項目。 */
export const F0_OBSERVED_VARIABLES = Object.freeze([
  "turn", "activePlayer", "phase", "remainingSlots", "status", "winner", "victoryReason", "units", "tiles", "treasury",
  "connectedTiles", "defeatedEnemyCount", "vpBreakdown",
])
/** 検査用の補助変数（あることだけを確かめ、読まない）。 */
export const F0_AUXILIARY_VARIABLES = Object.freeze(["lastAction", "frozen", "history"])

// formal/f1_turn_types.qnt の BOARD_2X4_HEX（odd-r 2行×4列）。0・7 は海、A 首都 3・B 首都 4。
const BOARD = {
  tileIds: [0, 1, 2, 3, 4, 5, 6, 7],
  land: [1, 2, 3, 4, 5, 6],
  edges: [[0, 1], [1, 2], [2, 3], [4, 5], [5, 6], [6, 7], [0, 4], [1, 4], [1, 5], [2, 5], [2, 6], [3, 6], [3, 7]],
  capitals: /** @type {Record<string, number>} */ ({ A: 3, B: 4 }),
  territory: /** @type {Record<number, string | null>} */ ({ 0: null, 1: null, 2: "A", 3: "A", 4: "B", 5: "B", 6: null, 7: null }),
  placement: /** @type {Record<string, number>} */ ({ A0: 3, A1: 2, B0: 4, B1: 5 }),
}

/** F0 のインスタンス（formal/f0_mvp_integrated.qnt・formal/witnesses/f0_witnesses.qnt と同じ設定）。 @type {Record<string, F0Instance>} */
export const F0_INSTANCES = Object.freeze({
  f0_mvp_main: { name: "f0_mvp_main", maxTurns: 2, plottable: UNIT_IDS, ecoTiles: 4, ecoTreasury: 6 },
  f0_witnesses_main: { name: "f0_witnesses_main", maxTurns: 3, plottable: UNIT_IDS, ecoTiles: 4, ecoTreasury: 6 },
  f0_witnesses_ten: { name: "f0_witnesses_ten", maxTurns: 10, plottable: ["A0", "B0"], ecoTiles: 5, ecoTreasury: 40 },
})

export const F0_WITNESS_NAMES = Object.freeze(["W0-01", "W0-02", "W0-03", "W0-04", "W0-05", "W0-06", "W0-07", "W0-08"])

/** Witness ごとのインスタンス。 @type {Readonly<Record<string, string>>} */
export const F0_WITNESS_INSTANCE = Object.freeze({
  "W0-01": "f0_witnesses_main", "W0-02": "f0_witnesses_main", "W0-03": "f0_witnesses_main", "W0-04": "f0_witnesses_main",
  "W0-05": "f0_witnesses_main", "W0-06": "f0_witnesses_main", "W0-07": "f0_witnesses_main", "W0-08": "f0_witnesses_ten",
})

/** @param {string} key */
function instanceOf(key) {
  const inst = F0_INSTANCES[key]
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

// ---- デコード ----

/** 状態の変数名（接頭辞を除いた末尾名）が観測13項目と補助3変数ちょうどであることを確かめる。 @param {Record<string, any>} state @param {string} where */
function checkVariableSet(state, where) {
  if (!isPlainObject(state)) throw new Error(`${where} がオブジェクトではありません`)
  const locals = Object.keys(state).filter((k) => k !== "#meta" && !k.startsWith("mbt::")).map((k) => k.split("::").at(-1))
  const want = [...F0_OBSERVED_VARIABLES, ...F0_AUXILIARY_VARIABLES].sort()
  if (JSON.stringify([...locals].sort()) !== JSON.stringify(want)) {
    throw new Error(`${where} の変数 ${JSON.stringify([...locals].sort())} が F0 の16変数 ${JSON.stringify(want)} と一致しません`)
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
  }
}

/** @param {unknown} raw @param {string} at @returns {TileView} */
function decodeTile(raw, at) {
  const t = exactObject(raw, TILE_FIELDS, at)
  return {
    owner: itfOwner(t.owner, `${at}.owner`), traffic: itfInt(t.traffic, `${at}.traffic`), hasRoad: itfBool(t.hasRoad, `${at}.hasRoad`),
    harvestedThisTurn: itfBool(t.harvestedThisTurn, `${at}.harvestedThisTurn`),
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

/** @param {Record<string, any>} state @param {number} index @returns {F0State} */
function decodeState(state, index) {
  const where = `状態${index}`
  checkVariableSet(state, where)
  const units = itfMap(variable(state, "units"), itfStr, "units")
  const tiles = itfMap(variable(state, "tiles"), itfInt, "tiles")
  const byPlayer = /** @type {const} */ (["treasury", "connectedTiles", "defeatedEnemyCount"]).map((name) => {
    const m = itfMap(variable(state, name), itfStr, name)
    expectKeys(m, PLAYERS, name)
    return m
  })
  expectKeys(units, UNIT_IDS, "units")
  expectKeys(tiles, BOARD.tileIds.map(String), "tiles")
  return {
    turn: itfInt(variable(state, "turn"), "turn"),
    activePlayer: itfStr(variable(state, "activePlayer"), "activePlayer"),
    phase: itfEnum(variable(state, "phase"), PHASES, "phase"),
    remainingSlots: itfInt(variable(state, "remainingSlots"), "remainingSlots"),
    status: itfEnum(variable(state, "status"), STATUSES, "status"),
    winner: itfEnum(variable(state, "winner"), WINNERS, "winner"),
    victoryReason: itfEnum(variable(state, "victoryReason"), REASONS, "victoryReason"),
    units: mapValues(units, (raw, id) => decodeUnit(raw, `units.${id}`)),
    tiles: mapValues(tiles, (raw, id) => decodeTile(raw, `tiles.${id}`)),
    treasury: mapValues(/** @type {Record<string, unknown>} */ (byPlayer[0]), (raw, p) => itfInt(raw, `treasury.${p}`)),
    connectedTiles: mapValues(/** @type {Record<string, unknown>} */ (byPlayer[1]), (raw, p) => sorted(itfSet(raw, itfInt, `connectedTiles.${p}`))),
    defeatedEnemyCount: mapValues(/** @type {Record<string, unknown>} */ (byPlayer[2]), (raw, p) => itfInt(raw, `defeatedEnemyCount.${p}`)),
    vpBreakdown: decodeVp(variable(state, "vpBreakdown")),
  }
}

// ---- 補給接続（M3-04 / C-01）と VP の独立な再計算 ----

/** @param {F0State} s @param {number} t */
const occupantOf = (s, t) => UNIT_IDS.find((id) => isAlive(/** @type {UnitView} */ (s.units[id])) && s.units[id]?.pos === t)

/** 勢力 p の補給が通れるマス: 敵の生存部隊がいない、かつ自領か、道路のある中立マス。 @param {F0State} s @param {string} p @param {number} t */
function supplyPassable(s, p, t) {
  const tile = /** @type {TileView} */ (s.tiles[t])
  const occ = occupantOf(s, t)
  const enemy = occ !== undefined && s.units[occ]?.owner !== p
  return !enemy && (tile.owner === p || (tile.owner === null && tile.hasRoad))
}

/** 首都からの幅優先探索で、補給が届く自領を求める（昇順）。 @param {F0State} s @param {string} p */
export function f0ConnectedTilesOf(s, p) {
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

/** @param {F0State} s */
const recomputeConnected = (s) => Object.fromEntries(PLAYERS.map((p) => [p, f0ConnectedTilesOf(s, p)]))

/** @param {F0State} s @param {string} p */
const ownedLand = (s, p) => BOARD.land.filter((t) => s.tiles[t]?.owner === p)

/** 正式 VP の内訳（接続×4 ＋ 飛び地×2 ＋ 資金×1 ＋ 撃破×4）。 @param {F0State} s @param {string} p @returns {VpView} */
export function f0VpOf(s, p) {
  const c = (s.connectedTiles[p] ?? []).length
  const e = ownedLand(s, p).length - c
  const r = {
    connectedTiles: VP_CONNECTED * c, enclaveTiles: VP_ENCLAVE * e, treasury: VP_TREASURY * (s.treasury[p] ?? 0),
    defeatedEnemies: VP_DEFEAT * (s.defeatedEnemyCount[p] ?? 0),
  }
  const all = { ...r, total: r.connectedTiles + r.enclaveTiles + r.treasury + r.defeatedEnemies }
  // デコードした内訳と同じ項目順（VP_FIELDS）にそろえる（JSON で比べるため）。
  return /** @type {VpView} */ (Object.fromEntries(VP_FIELDS.map((f) => [f, /** @type {any} */ (all)[f]])))
}

// ---- 1状態の整合 ----

/** @param {F0Instance} inst @param {F0State} s @param {number} index */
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
  need(playing ? 0 <= s.remainingSlots && s.remainingSlots <= SLOTS_PER_TURN : s.remainingSlots === 0, `remainingSlots ${s.remainingSlots} が範囲外です`)
  const acted = UNIT_IDS.filter((id) => s.units[id]?.owner === s.activePlayer && s.units[id]?.actedThisTurn).length
  need(acted <= SLOTS_PER_TURN - s.remainingSlots, `行動済みの部隊 ${acted} 体が使った行動枠 ${SLOTS_PER_TURN - s.remainingSlots} を超えています`)
  for (const id of UNIT_IDS) {
    const u = /** @type {UnitView} */ (s.units[id])
    const at = `units.${id}`
    need(u.owner === playerOf(id), `${at}.owner が ${playerOf(id)} ではありません`)
    const resting = !playing || u.owner !== s.activePlayer || !isAlive(u)
    if (isAlive(u)) {
      need(isLand(u.pos), `${at}.pos ${u.pos} が陸マスではありません`)
      need(u.hp <= INITIAL_HP, `${at}.hp ${u.hp} が初期 HP を超えています`)
      need(occupantOf(s, u.pos) === id, `${at} のマス ${u.pos} に別の部隊がいます`)
      need(isLand(u.stationedAtTurnStart), `${at}.stationedAtTurnStart ${u.stationedAtTurnStart} が陸マスではありません`)
    } else {
      need(u.hp === 0 && u.pos === OFF_BOARD && u.stationedAtTurnStart === OFF_BOARD, `消滅した ${id} の位置・HP が最小値ではありません`)
    }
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
    const tile = /** @type {TileView} */ (s.tiles[t])
    need(tile.traffic >= 0 && tile.hasRoad === (tile.traffic >= ROAD_THRESHOLD), `tiles.${t} の通行回数 ${tile.traffic} と道路が整合しません`)
    if (!isLand(t)) need(tile.owner === null && tile.traffic === 0 && !tile.hasRoad && !tile.harvestedThisTurn, `海マス${t} が中立・通行0ではありません（P-10）`)
    if (tile.harvestedThisTurn) need(tile.owner !== null, `中立マス${t} が収穫済みです`)
  }
  for (const p of PLAYERS) {
    need((s.treasury[p] ?? -1) >= 0, `treasury.${p} が負です`)
    const dead = UNIT_IDS.filter((id) => playerOf(id) !== p && !isAlive(/** @type {UnitView} */ (s.units[id]))).length
    need(s.defeatedEnemyCount[p] === dead, `defeatedEnemyCount.${p} ${s.defeatedEnemyCount[p]} が倒れた相手の部隊数 ${dead} と一致しません`)
  }
  const want = recomputeConnected(s)
  for (const p of PLAYERS) {
    need(JSON.stringify(s.connectedTiles[p]) === JSON.stringify(want[p]),
      `connectedTiles.${p} ${JSON.stringify(s.connectedTiles[p])} が独立に再計算した補給接続 ${JSON.stringify(want[p])} と一致しません`)
  }
  if (playing) need(s.vpBreakdown === null, "進行中なのに VP 内訳があります")
  else {
    const vp = Object.fromEntries(PLAYERS.map((p) => [p, f0VpOf(s, p)]))
    need(JSON.stringify(s.vpBreakdown) === JSON.stringify(vp), `決着時の VP 内訳 ${JSON.stringify(s.vpBreakdown)} が再計算 ${JSON.stringify(vp)} と一致しません`)
  }
}

// ---- 遷移 ----

/** @param {F0State} s @returns {F0State} */
const copyState = (s) => structuredClone(s)
/** @param {UnitView} u @returns {UnitView} */
const removed = (u) => ({ ...u, pos: OFF_BOARD, hp: 0, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [], stationedAtTurnStart: OFF_BOARD })
/** @param {UnitView} u @returns {UnitView} */
const rest = (u) => (isAlive(u) ? { ...u, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [] } : u)
/** @param {UnitView} u @returns {UnitView} */
const start = (u) => (isAlive(u) ? { ...u, mp: MOVE_LIMIT, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [u.pos], stationedAtTurnStart: u.pos } : u)
/** @param {F0State} s @param {number} t */
function enter(s, t) {
  const tile = /** @type {TileView} */ (s.tiles[t])
  tile.traffic += 1
  tile.hasRoad = tile.traffic >= ROAD_THRESHOLD
}

/**
 * 規則どおりの次の状態をすべて作る。
 * @param {F0Instance} inst @param {F0State} prev @param {number} index @returns {{ transition: Transition, next: F0State }[]}
 */
function successors(inst, prev, index) {
  const player = prev.activePlayer
  if (prev.status === "Finished") return [{ transition: { kind: "stay", index, player }, next: prev }]
  /** @type {{ transition: Transition, next: F0State }[]} */
  const out = []
  for (const id of inst.plottable) {
    const u = /** @type {UnitView} */ (prev.units[id])
    // 手番の勢力の生存部隊で、移動力が残り、初めて行動するなら行動枠が残っている（V3-04・V3-Q1）。
    if (u.owner !== player || !isAlive(u) || u.mp < 1 || !(u.actedThisTurn || prev.remainingSlots >= 1)) continue
    const slots = u.actedThisTurn ? prev.remainingSlots : prev.remainingSlots - 1
    for (const to of neighborsOf(u.pos)) {
      const occ = occupantOf(prev, to)
      const next = copyState(prev)
      next.remainingSlots = slots
      if (occ === undefined) {
        // 1歩の移動: 隣接する陸・非占有・この手番に未訪問のマス（V3-Q3）。到着マスの通行回数だけ +1。領有は変えない（V3-05）。
        if (!isLand(to) || u.visitedThisTurn.includes(to)) continue
        next.units[id] = { ...u, pos: to, mp: u.mp - 1, actedThisTurn: true, hasMovedThisTurn: true, visitedThisTurn: sorted([...u.visitedThisTurn, to]) }
        enter(next, to)
        next.connectedTiles = recomputeConnected(next)
        out.push({ transition: { kind: "move", index, player, unit: id, from: u.pos, to }, next })
        continue
      }
      const d = /** @type {UnitView} */ (prev.units[occ])
      if (d.owner === player) continue
      // 近接攻撃（#2）: 先制 ATK。撃破なら進入（通行 +1）、残れば反撃 ATK。撃破数は倒した側に数える（M3-03）。
      const killed = d.hp <= ATK
      const attackerDied = !killed && u.hp <= ATK
      if (killed) {
        next.units[occ] = removed(d)
        next.units[id] = { ...u, pos: to, mp: 0, actedThisTurn: true, hasMovedThisTurn: true, visitedThisTurn: sorted([...new Set([...u.visitedThisTurn, to])]) }
        enter(next, to)
        next.defeatedEnemyCount[player] = /** @type {number} */ (prev.defeatedEnemyCount[player]) + 1
      } else {
        next.units[occ] = { ...d, hp: d.hp - ATK }
        if (attackerDied) {
          next.units[id] = removed(u)
          next.defeatedEnemyCount[opponent(player)] = /** @type {number} */ (prev.defeatedEnemyCount[opponent(player)]) + 1
        } else {
          next.units[id] = { ...u, hp: u.hp - ATK, mp: 0, actedThisTurn: true }
        }
      }
      next.connectedTiles = recomputeConnected(next)
      out.push({ transition: { kind: "attack", index, player, unit: id, from: u.pos, to, killed, attackerDied }, next })
    }
  }
  const { next, settlement } = endSuccessor(inst, prev)
  out.push({ transition: { kind: "end", index, player, turn: prev.turn, settlement }, next })
  return out
}

/**
 * 手番終了（M3-05）: ①領有確定＋先着 → ②補給再計算 → ③首都陥落 → ④安定生産 → ⑤自動回復 → ⑥経済勝利 → ⑦10T VP → ⑧手番交代。
 * @param {F0Instance} inst @param {F0State} prev @returns {{ next: F0State, settlement: Settlement }}
 */
function endSuccessor(inst, prev) {
  const p = prev.activePlayer
  const s = copyState(prev)
  /** @type {Settlement} */
  const settlement = { player: p, captured: [], first: [], stableConnected: [], stableEnclave: [], healed: {}, capitalFell: false }
  /** @param {string} winner @param {string} reason */
  const finish = (winner, reason) => {
    Object.assign(s, { status: "Finished", phase: "GameOver", remainingSlots: 0, winner, victoryReason: winner === "Draw" ? "DrawResult" : reason })
    s.units = mapValues(s.units, rest)
    s.vpBreakdown = Object.fromEntries(PLAYERS.map((q) => [q, f0VpOf(s, q)]))
    return { next: s, settlement }
  }
  // ① 手番の勢力の生存部隊が滞在する陸マスを領有。新規領有かつ未収穫なら先着 +1 と収穫済み。
  for (const t of BOARD.land) {
    const occ = occupantOf(prev, t)
    if (occ === undefined || prev.units[occ]?.owner !== p) continue
    const tile = /** @type {TileView} */ (s.tiles[t])
    if (tile.owner === p) continue
    tile.owner = p
    settlement.captured.push(t)
    if (!tile.harvestedThisTurn) {
      tile.harvestedThisTurn = true
      settlement.first.push(t)
      s.treasury[p] = /** @type {number} */ (s.treasury[p]) + FIRST_ARRIVAL_INCOME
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
  // ④ 未収穫の自国陸マスの安定生産（接続 +2 / 飛び地 +1）。収穫済みにする。
  for (const t of BOARD.land) {
    const tile = /** @type {TileView} */ (s.tiles[t])
    if (tile.owner !== p || tile.harvestedThisTurn) continue
    const connected = (s.connectedTiles[p] ?? []).includes(t)
    ;(connected ? settlement.stableConnected : settlement.stableEnclave).push(t)
    s.treasury[p] = /** @type {number} */ (s.treasury[p]) + (connected ? CONNECTED_INCOME : ENCLAVE_INCOME)
    tile.harvestedThisTurn = true
  }
  // ⑤ 接続自国領にいる手番の勢力の負傷部隊の回復（上限は初期 HP）。
  for (const id of UNIT_IDS) {
    const u = /** @type {UnitView} */ (s.units[id])
    if (u.owner !== p || !isAlive(u) || u.hp >= INITIAL_HP || !(s.connectedTiles[p] ?? []).includes(u.pos)) continue
    const healed = Math.min(u.hp + HEAL_AMOUNT, INITIAL_HP)
    settlement.healed[id] = healed - u.hp
    u.hp = healed
  }
  // ⑥ 経済勝利（両勢力を判定し、同時達成は Draw）。
  const eco = (/** @type {string} */ q) => (s.connectedTiles[q] ?? []).length >= inst.ecoTiles && (s.treasury[q] ?? 0) >= inst.ecoTreasury
  if (eco("A") || eco("B")) return finish(eco("A") && eco("B") ? "Draw" : eco("A") ? "WinnerA" : "WinnerB", "EconomicVictory")
  // ⑦ B の手番かつ MAX_TURNS 以降なら正式 VP 決着（VP → 接続領土数 → 資金 → Draw）。
  if (p === "B" && prev.turn >= inst.maxTurns) {
    const keys = [[f0VpOf(s, "A").total, f0VpOf(s, "B").total],
      [(s.connectedTiles["A"] ?? []).length, (s.connectedTiles["B"] ?? []).length], [s.treasury["A"] ?? 0, s.treasury["B"] ?? 0]]
    const decisive = keys.find(([x, y]) => x !== y)
    return finish(decisive === undefined ? "Draw" : /** @type {number} */ (decisive[0]) > /** @type {number} */ (decisive[1]) ? "WinnerA" : "WinnerB", "VpVictory")
  }
  // ⑧ 手番交代。B の後は turn + 1 と全マスの収穫済みの解除。
  const nextPlayer = opponent(p)
  s.units = mapValues(s.units, (u) => (u.owner === nextPlayer ? start(u) : rest(u)))
  if (p === "B") {
    s.turn = prev.turn + 1
    for (const tile of Object.values(s.tiles)) tile.harvestedThisTurn = false
  }
  s.activePlayer = nextPlayer
  s.remainingSlots = SLOTS_PER_TURN
  return { next: s, settlement }
}

/** 観測13項目の正規化（比較用）。 @param {F0State} s */
const observable = (s) => JSON.stringify([
  s.turn, s.activePlayer, s.phase, s.remainingSlots, s.status, s.winner, s.victoryReason,
  UNIT_IDS.map((id) => { const u = /** @type {UnitView} */ (s.units[id]); return UNIT_FIELDS.map((f) => /** @type {any} */ (u)[f]) }),
  BOARD.tileIds.map((t) => { const tile = /** @type {TileView} */ (s.tiles[t]); return TILE_FIELDS.map((f) => /** @type {any} */ (tile)[f]) }),
  PLAYERS.map((p) => [s.treasury[p], s.connectedTiles[p], s.defeatedEnemyCount[p]]),
  s.vpBreakdown === null ? null : PLAYERS.map((p) => VP_FIELDS.map((f) => /** @type {any} */ (s.vpBreakdown?.[p])?.[f])),
])

/** @param {F0State} a @param {F0State} b */
function differences(a, b) {
  const scalars = /** @type {const} */ (["turn", "activePlayer", "phase", "remainingSlots", "status", "winner", "victoryReason"])
  const j = (/** @type {unknown} */ x) => JSON.stringify(x)
  return [
    ...scalars.filter((key) => a[key] !== b[key]),
    ...UNIT_IDS.flatMap((id) => UNIT_FIELDS.filter((f) => j(/** @type {any} */ (a.units[id])[f]) !== j(/** @type {any} */ (b.units[id])?.[f])).map((f) => `units.${id}.${f}`)),
    ...BOARD.tileIds.flatMap((t) => TILE_FIELDS.filter((f) => /** @type {any} */ (a.tiles[t])[f] !== /** @type {any} */ (b.tiles[t])?.[f]).map((f) => `tiles.${t}.${f}`)),
    ...PLAYERS.flatMap((p) => [
      ...(a.treasury[p] !== b.treasury[p] ? [`treasury.${p}`] : []),
      ...(a.defeatedEnemyCount[p] !== b.defeatedEnemyCount[p] ? [`defeatedEnemyCount.${p}`] : []),
      ...(j(a.connectedTiles[p]) !== j(b.connectedTiles[p]) ? [`connectedTiles.${p}`] : []),
    ]),
    ...(j(a.vpBreakdown) !== j(b.vpBreakdown) ? ["vpBreakdown"] : []),
  ]
}

/** @param {{ transition: Transition, next: F0State }[]} candidates @param {F0State} curr @param {string} where */
function pickExact(candidates, curr, where) {
  const target = observable(curr)
  const hits = candidates.filter(({ next }) => observable(next) === target)
  if (hits.length === 1) return /** @type {Transition} */ (hits[0]?.transition)
  if (hits.length > 1) throw new Error(`${where}: 一致する操作が ${hits.length} 個あり、決められません`)
  const nearest = candidates.map(({ transition, next }) => ({ transition, diff: differences(next, curr) })).sort((x, y) => x.diff.length - y.diff.length)[0]
  const hint = nearest === undefined ? "合法な操作がありません" : `最も近い ${nearest.transition.kind}（${nearest.transition.player}）とも ${nearest.diff.join(", ")} が違います`
  throw new Error(`${where}: 規則どおりの操作で説明できません（${hint}）`)
}

/** formal/f0_mvp_integrated.qnt の init と同じ状態。先手 A の部隊だけが手番開始済み。 @returns {F0State} */
export function initialF0State() {
  /** @type {F0State} */
  const s = {
    turn: 1, activePlayer: "A", phase: "PlayerTurn", remainingSlots: SLOTS_PER_TURN, status: "Playing", winner: "NoWinner", victoryReason: "NoReason",
    units: Object.fromEntries(UNIT_IDS.map((id) => {
      const pos = /** @type {number} */ (BOARD.placement[id])
      /** @type {UnitView} */
      const u = { owner: playerOf(id), pos, hp: INITIAL_HP, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [], stationedAtTurnStart: pos }
      return [id, playerOf(id) === "A" ? start(u) : u]
    })),
    tiles: Object.fromEntries(BOARD.tileIds.map((t) => [t, { owner: BOARD.territory[t] ?? null, traffic: 0, hasRoad: false, harvestedThisTurn: false }])),
    treasury: { A: 0, B: 0 }, connectedTiles: {}, defeatedEnemyCount: { A: 0, B: 0 }, vpBreakdown: null,
  }
  s.connectedTiles = recomputeConnected(s)
  return s
}

/** @param {F0Instance} inst @param {Record<string, any>[]} states @returns {F0State[]} */
function decodeAll(inst, states) {
  const decoded = states.map((s, i) => decodeState(s, i))
  decoded.forEach((s, i) => validateState(inst, s, i))
  return decoded
}

/** @param {F0Instance} inst @param {F0State[]} decoded @returns {Transition[]} */
const classifyDecoded = (inst, decoded) =>
  decoded.slice(1).map((curr, i) => pickExact(successors(inst, /** @type {F0State} */ (decoded[i]), i), curr, `状態${i}→${i + 1}`))

/** 連続する状態どうしの差から、各ステップを分類する（状態0の初期一致は問わない）。 @param {Record<string, any>[]} states @param {string} instanceKey @returns {Transition[]} */
export function classifyF0Transitions(states, instanceKey) {
  const inst = instanceOf(instanceKey)
  return classifyDecoded(inst, decodeAll(inst, states))
}

// ---- Witness の判定（観測した状態と、チェッカーが計算し直した精算だけを使う） ----

/** @typedef {{ inst: F0Instance, states: F0State[], transitions: Transition[] }} Ctx */
/** @param {Transition[]} ts @returns {Extract<Transition, { kind: "end" }>[]} */
const endsOf = (ts) => /** @type {any} */ (ts.filter((t) => t.kind === "end"))
/** @param {Ctx} ctx @param {F0State} s @param {string} q */
const meetsEconomic = (ctx, s, q) => (s.connectedTiles[q] ?? []).length >= ctx.inst.ecoTiles && (s.treasury[q] ?? 0) >= ctx.inst.ecoTreasury
/** 遷移 i の直前・直後の状態。 @param {Ctx} ctx @param {Transition} t */
const around = (ctx, t) => ({ before: /** @type {F0State} */ (ctx.states[t.index]), after: /** @type {F0State} */ (ctx.states[t.index + 1]) })
/** 状態 from〜to のすべてで、マス t を勢力 p が持ち続けている。 @param {Ctx} ctx @param {number} t @param {string} p @param {number} from @param {number} to */
const heldThroughout = (ctx, t, p, from, to) => ctx.states.slice(from, to + 1).every((s) => s.tiles[t]?.owner === p)

/** @type {Record<string, (ctx: Ctx) => boolean>} */
const WITNESSES = {
  // 手番終了で、1歩だけ移動して止まった部隊のマスを新規領有して先着 +1 を得て、終了後もそのマスが補給接続している。
  "W0-01": (ctx) => endsOf(ctx.transitions).some((e) => {
    const { before, after } = around(ctx, e)
    return UNIT_IDS.some((id) => {
      const u = /** @type {UnitView} */ (before.units[id])
      return u.owner === e.player && isAlive(u) && u.hasMovedThisTurn && u.mp === MOVE_LIMIT - 1 && u.visitedThisTurn.length === 2 &&
        e.settlement.first.includes(u.pos) && (after.connectedTiles[e.player] ?? []).includes(u.pos)
    })
  }),
  // 進行中の状態で、一度も領有されずに通過だけで道路化した中立マスが、ある勢力の補給接続に欠かせない
  // （その道路を外すと接続から外れる自領がある）。
  "W0-02": (ctx) => ctx.states.some((s, i) => s.status === "Playing" && PLAYERS.some((p) => BOARD.land.some((t) => {
    const tile = /** @type {TileView} */ (s.tiles[t])
    if (!(tile.owner === null && tile.hasRoad) || !ctx.states.slice(0, i + 1).every((x) => x.tiles[t]?.owner === null)) return false
    const without = copyState(s)
    ;/** @type {TileView} */ (without.tiles[t]).hasRoad = false
    return JSON.stringify(f0ConnectedTilesOf(without, p)) !== JSON.stringify(s.connectedTiles[p])
  }))),
  // 相手の部隊の手番中の進入で接続から外れた自領 t が、手番終了で飛び地の安定生産 +1 を得て、のちの手番終了で接続の +2 を得る
  // （その間ずっと t を持ち続ける）。
  "W0-03": (ctx) => ctx.transitions.some((cut) => {
    if (cut.kind !== "move" && cut.kind !== "attack") return false
    const p = opponent(cut.player)
    const { before, after } = around(ctx, cut)
    return (before.connectedTiles[p] ?? []).filter((t) => !(after.connectedTiles[p] ?? []).includes(t) && after.tiles[t]?.owner === p).some((t) =>
      endsOf(ctx.transitions).some((enc) => enc.index > cut.index && enc.player === p && enc.settlement.stableEnclave.includes(t) &&
        endsOf(ctx.transitions).some((re) => re.index > enc.index && re.player === p && re.settlement.stableConnected.includes(t) &&
          heldThroughout(ctx, t, p, cut.index, re.index + 1))))
  }),
  // 同じターンに相手が手番終了で収穫（先着か安定生産）したマスを、手番終了で奪っても先着も安定生産も 0。
  "W0-04": (ctx) => endsOf(ctx.transitions).some((e) => {
    const { before } = around(ctx, e)
    return e.settlement.captured.some((t) => before.tiles[t]?.harvestedThisTurn && !e.settlement.first.includes(t) &&
      !e.settlement.stableConnected.includes(t) && !e.settlement.stableEnclave.includes(t) &&
      endsOf(ctx.transitions).some((o) => o.player === opponent(e.player) && o.turn === e.turn && o.index < e.index &&
        (o.settlement.first.includes(t) || o.settlement.stableConnected.includes(t) || o.settlement.stableEnclave.includes(t))))
  }),
  // 撃破進入（撃破数 +1）のあった手番の手番終了で、接続自国領にいる負傷部隊が +1 回復する。
  "W0-05": (ctx) => endsOf(ctx.transitions).some((e) => {
    const lastEnd = endsOf(ctx.transitions).filter((o) => o.index < e.index).at(-1)
    const kill = ctx.transitions.find((t) => t.kind === "attack" && t.killed && t.index > (lastEnd?.index ?? -1) && t.index < e.index)
    if (kill === undefined) return false
    const k = around(ctx, kill)
    const { before, after } = around(ctx, e)
    const counted = k.after.defeatedEnemyCount[e.player] === /** @type {number} */ (k.before.defeatedEnemyCount[e.player]) + 1
    const healed = Object.keys(e.settlement.healed).some((id) => {
      const u = /** @type {UnitView} */ (after.units[id])
      return u.hp === /** @type {number} */ (before.units[id]?.hp) + HEAL_AMOUNT && (after.connectedTiles[e.player] ?? []).includes(u.pos)
    })
    return counted && healed
  }),
  // 最後の手番終了で、片方だけが領土・経済の勝利条件を満たして決着する。
  "W0-06": (ctx) => {
    const last = /** @type {F0State} */ (ctx.states.at(-1))
    const w = winnerPlayer(last.winner)
    return ctx.transitions.at(-1)?.kind === "end" && last.victoryReason === "EconomicVictory" && w !== null &&
      meetsEconomic(ctx, last, w) && !meetsEconomic(ctx, last, opponent(w))
  },
  // 首都陥落で決着した手番終了は、未収穫の自国陸マスがあっても安定生産も回復も行わず（資金の増分は先着だけ）、
  // その後の決着後ステップでも観測項目が何も変わらない。
  "W0-07": (ctx) => ctx.transitions.some((e) => {
    if (e.kind !== "end" || !e.settlement.capitalFell) return false
    const { before, after } = around(ctx, e)
    const p = e.player
    const unharvested = BOARD.land.some((t) => before.tiles[t]?.owner === p && !before.tiles[t]?.harvestedThisTurn)
    const noEconomy = e.settlement.stableConnected.length === 0 && e.settlement.stableEnclave.length === 0 && Object.keys(e.settlement.healed).length === 0 &&
      after.treasury[p] === /** @type {number} */ (before.treasury[p]) + FIRST_ARRIVAL_INCOME * e.settlement.first.length &&
      UNIT_IDS.every((id) => after.units[id]?.hp === before.units[id]?.hp)
    const stays = ctx.transitions.slice(e.index + 1)
    return after.victoryReason === "CapitalFall" && unharvested && noEconomy && stays.length > 0 && stays.every((t) => t.kind === "stay") &&
      ctx.states.slice(e.index + 1).every((s) => observable(s) === observable(after))
  }),
  // 首都陥落も経済勝利もなく、MAX_TURNS の B 手番末に正式 VP（VP → 接続領土数 → 資金）で勝者が決まる。
  "W0-08": (ctx) => {
    const last = /** @type {F0State} */ (ctx.states.at(-1))
    const end = ctx.transitions.at(-1)
    return end?.kind === "end" && end.player === "B" && last.turn === ctx.inst.maxTurns && last.victoryReason === "VpVictory" &&
      winnerPlayer(last.winner) !== null && !end.settlement.capitalFell && !PLAYERS.some((q) => meetsEconomic(ctx, last, q))
  },
}

/**
 * 反例で Witness の事象が起きていなければ例外にする。成功時は状態列の説明を返す。
 * @param {string} name @param {Record<string, any>[]} states
 */
export function checkF0Witness(name, states) {
  const check = WITNESSES[name]
  const key = F0_WITNESS_INSTANCE[name]
  if (!check || !key) throw new Error(`${name} は定義されていません`)
  if (!Array.isArray(states) || states.length === 0) throw new Error("状態がありません")
  const inst = instanceOf(key)
  const decoded = decodeAll(inst, states)
  const first = /** @type {F0State} */ (decoded[0])
  const want = initialF0State()
  if (observable(first) !== observable(want)) throw new Error(`状態0が F0 の初期状態と一致しません（${differences(first, want).join(", ")}）`)
  const transitions = classifyDecoded(inst, decoded)
  if (!check({ inst, states: decoded, transitions })) throw new Error(`${name} の事象が反例の状態遷移で確認できません`)
  return describeF0Trace(states, key)
}

/**
 * 生 ITF テキスト版（ファイル・TLC 変換結果の読み込み入口）。scripts/itf-strict.mjs の parseStrictItfJson で JSON メンバーの重複を
 * JSON.parse の上書きより前に拒否してから checkF0Witness で確かめる（M3-A01-S03）。 @param {string} name @param {string} text
 */
export function checkF0WitnessText(name, text) {
  return checkF0Witness(name, parseStrictItfJson(text, name).states)
}

/** 状態列で起きたことを1行で書く。 @param {Record<string, any>[]} states @param {string} instanceKey */
export function describeF0Trace(states, instanceKey) {
  const inst = instanceOf(instanceKey)
  const decoded = decodeAll(inst, states)
  const last = /** @type {F0State} */ (decoded.at(-1))
  const steps = classifyDecoded(inst, decoded).map((t) => {
    if (t.kind === "move") return `${t.unit} ${t.from}→${t.to}`
    if (t.kind === "attack") return `攻撃 ${t.unit}→${t.to}${t.killed ? "（撃破）" : ""}`
    return `${t.kind === "end" ? "手番終了" : "決着後"}(${t.player})`
  })
  return `反例${states.length}状態（${inst.name}）、T${last.turn} ${last.status}/${last.winner}/${last.victoryReason}、` +
    `資金 A${last.treasury["A"]}・B${last.treasury["B"]}、${steps.join(" / ") || "遷移なし"}`
}
