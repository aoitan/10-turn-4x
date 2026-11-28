// M3 F3（経済・自動回復・経済勝利・10T VP 決着）の Witness 反例 ITF を、Quint の式を使わずに確かめる。
//
// 生 ITF を scripts/itf-strict.mjs で厳格にデコードし（重複キー・異型キー・未知タグ・余分な項目を拒否）、各状態の
// 観測10変数（turn・activePlayer・status・winner・victoryReason・units・tiles・treasury・defeats・connected）を欠けなく読む。
// 1状態ごとの整合（HP・移動力・消滅・海の非領有・決着の整合）に加え、connected が盤面と部隊位置から独立に再計算した
// 補給接続（首都からの幅優先探索。モデルの閉形式の経路表とは別の方法）と一致することを確かめる。
// 連続する状態 states[i] → states[i+1] は、states[i] から規則どおりに作れる次の状態（1歩移動・近接攻撃・手番終了、決着後は無変化）を
// 列挙し、観測10変数が完全に一致する操作がちょうど1つのときだけその操作として分類する。手番終了では M3-05 の①〜⑧を
// この中で計算し直し、精算（先着・安定生産・回復）を遷移に付ける。完全な Witness（checkEconomyWitness）では、
// 状態0が formal/f3_economy_turn.qnt の init と一致することも求める。
// モデルの検査用の補助変数（firstArrivalCountThisTurn・turnIncomeLedger・turnStartTreasury・frozen・lastSettlement）は判定に使わない。

import { exactObject, expectKeys, itfBool, itfEnum, itfInt, itfMap, itfOwner, itfSet, itfStr, mapValues, parseStrictItfJson, variable } from "./itf-strict.mjs"

/** @typedef {{ owner: string, pos: number, hp: number, mp: number, turnStartPos: number }} UnitView */
/** @typedef {{ owner: string | null, harvested: boolean }} TileView */
/**
 * @typedef {object} EconomyState
 * @property {number} turn
 * @property {string} activePlayer
 * @property {string} status
 * @property {string} winner
 * @property {string} victoryReason
 * @property {Record<string, UnitView>} units
 * @property {Record<string, TileView>} tiles
 * @property {Record<string, number>} treasury
 * @property {Record<string, number>} defeats
 * @property {Record<string, number[]>} connected
 */
/**
 * 手番終了の精算（チェッカーが計算し直したもの）。first・stable は 0 でないマスだけ、heal は回復した部隊だけを持つ。
 * @typedef {{ player: string, prevOwner: Record<number, string | null>, captured: number[],
 *   first: Record<number, number>, stable: Record<number, number>, heal: Record<string, number> }} Settlement
 */
/**
 * @typedef {{ kind: "move", index: number, player: string, unit: string, from: number, to: number }
 *   | { kind: "attack", index: number, player: string, unit: string, from: number, to: number, killed: boolean }
 *   | { kind: "end", index: number, player: string, turn: number, settlement: Settlement }
 *   | { kind: "stay", index: number, player: string }} Transition
 */
/**
 * @typedef {object} EconomyBoard
 * @property {string} name
 * @property {number[]} tileIds
 * @property {Record<number, "Land" | "Sea">} terrain
 * @property {number[][]} edges
 * @property {number[]} roads
 * @property {Record<string, number>} capitals
 * @property {Record<number, string | null>} territory
 * @property {Record<string, number>} placement
 * @property {number} maxTurns
 * @property {number} ecoTiles
 * @property {number} ecoTreasury
 */

// RuleConfig（M3-03）と F1 の戦闘・移動の定数。
const CONNECTED_INCOME = 2
const ENCLAVE_INCOME = 1
const FIRST_ARRIVAL_INCOME = 1
const HEAL_AMOUNT = 1
const INITIAL_HP = 4
const ATK = 2
const MOVE_LIMIT = 2
const VP_CONNECTED = 4
const VP_ENCLAVE = 2
const VP_TREASURY = 1
const VP_DEFEAT = 4
const OFF_BOARD = -1
const PLAYERS = ["A", "B"]
const UNIT_FIELDS = ["hp", "mp", "owner", "pos", "turnStartPos"]
const TILE_FIELDS = ["harvested", "owner"]
const STATUSES = ["Playing", "Finished"]
const WINNERS = ["NoWinner", "WinnerA", "WinnerB", "Draw"]
const REASONS = ["NoReason", "CapitalFall", "EconomicVictory", "VpVictory"]

/** @type {Record<string, EconomyBoard>} */
export const ECONOMY_BOARDS = {
  // formal/f3_economy_turn.qnt の ECO_TREE7: 6 - 0(A首都) - 1 - 2(海・航路) - 3(B) - 4(B首都)、2 - 5(B)。4部隊・3ターン。
  main: {
    name: "ECO_TREE7",
    tileIds: [0, 1, 2, 3, 4, 5, 6],
    terrain: { 0: "Land", 1: "Land", 2: "Sea", 3: "Land", 4: "Land", 5: "Land", 6: "Land" },
    edges: [[0, 6], [0, 1], [1, 2], [2, 3], [3, 4], [2, 5]],
    roads: [2],
    capitals: { A: 0, B: 4 },
    territory: { 0: "A", 1: null, 2: null, 3: "B", 4: "B", 5: "B", 6: null },
    placement: { A0: 0, A1: 1, B0: 4, B1: 3 },
    maxTurns: 3, ecoTiles: 3, ecoTreasury: 8,
  },
  // ECO_LINE4: 0(A首都) - 1 - 2 - 3(B首都)。2部隊・10ターン。
  ten: {
    name: "ECO_LINE4",
    tileIds: [0, 1, 2, 3],
    terrain: { 0: "Land", 1: "Land", 2: "Land", 3: "Land" },
    edges: [[0, 1], [1, 2], [2, 3]],
    roads: [],
    capitals: { A: 0, B: 3 },
    territory: { 0: "A", 1: null, 2: null, 3: "B" },
    placement: { A0: 0, B0: 3 },
    maxTurns: 10, ecoTiles: 3, ecoTreasury: 30,
  },
}

export const ECONOMY_WITNESS_NAMES = ["W3-01", "W3-02", "W3-03", "W3-04", "W3-05", "W3-06"]

/** Witness ごとの盤面。 @type {Record<string, string>} */
export const ECONOMY_WITNESS_BOARD = { "W3-01": "main", "W3-02": "main", "W3-03": "main", "W3-04": "main", "W3-05": "main", "W3-06": "ten" }

/** @param {string} key */
function boardOf(key) {
  const board = ECONOMY_BOARDS[key]
  if (!board) throw new Error(`盤面 ${key} は定義されていません`)
  return board
}

/** @param {EconomyBoard} b */
const unitIdsOf = (b) => Object.keys(b.placement).sort()
/** @param {EconomyBoard} b @param {number} x @param {number} y */
const isAdjacent = (b, x, y) => b.edges.some(([s, t]) => (s === x && t === y) || (s === y && t === x))
/** @param {EconomyBoard} b @param {number} t */
const neighborsOf = (b, t) => b.tileIds.filter((u) => isAdjacent(b, t, u))
/** @param {EconomyBoard} b @param {number} t */
const isLand = (b, t) => b.terrain[t] === "Land"
/** @param {string} p */
const opponent = (p) => (p === "A" ? "B" : "A")
/** @param {string} id */
const playerOf = (id) => id.slice(0, 1)
/** @param {UnitView} u */
const isAlive = (u) => u.pos !== OFF_BOARD

// ---- デコード ----

/** @param {EconomyBoard} b @param {Record<string, any>} state @returns {EconomyState} */
function decodeState(b, state) {
  const ids = unitIdsOf(b)
  const units = itfMap(variable(state, "units"), itfStr, "units")
  const tiles = itfMap(variable(state, "tiles"), itfInt, "tiles")
  const treasury = itfMap(variable(state, "treasury"), itfStr, "treasury")
  const defeats = itfMap(variable(state, "defeats"), itfStr, "defeats")
  const connected = itfMap(variable(state, "connected"), itfStr, "connected")
  expectKeys(units, ids, "units")
  expectKeys(tiles, b.tileIds.map(String), "tiles")
  for (const [m, name] of [[treasury, "treasury"], [defeats, "defeats"], [connected, "connected"]]) expectKeys(m, PLAYERS, /** @type {string} */ (name))
  return {
    turn: itfInt(variable(state, "turn"), "turn"),
    activePlayer: itfStr(variable(state, "activePlayer"), "activePlayer"),
    status: itfEnum(variable(state, "status"), STATUSES, "status"),
    winner: itfEnum(variable(state, "winner"), WINNERS, "winner"),
    victoryReason: itfEnum(variable(state, "victoryReason"), REASONS, "victoryReason"),
    units: mapValues(units, (raw, id) => {
      const at = `units.${id}`
      const u = exactObject(raw, UNIT_FIELDS, at)
      return {
        owner: itfStr(u.owner, `${at}.owner`), pos: itfInt(u.pos, `${at}.pos`), hp: itfInt(u.hp, `${at}.hp`),
        mp: itfInt(u.mp, `${at}.mp`), turnStartPos: itfInt(u.turnStartPos, `${at}.turnStartPos`),
      }
    }),
    tiles: mapValues(tiles, (raw, id) => {
      const at = `tiles.${id}`
      const t = exactObject(raw, TILE_FIELDS, at)
      return { owner: itfOwner(t.owner, `${at}.owner`), harvested: itfBool(t.harvested, `${at}.harvested`) }
    }),
    treasury: mapValues(treasury, (raw, p) => itfInt(raw, `treasury.${p}`)),
    defeats: mapValues(defeats, (raw, p) => itfInt(raw, `defeats.${p}`)),
    connected: mapValues(connected, (raw, p) => itfSet(raw, itfInt, `connected.${p}`).sort((x, y) => x - y)),
  }
}

// ---- 補給接続（M3-04 / C-01）の独立な再計算 ----

/** 勢力 p の補給が通れるマス: 敵部隊がいない、かつ自領か、中立の道路・航路。 @param {EconomyBoard} b @param {EconomyState} s @param {string} p @param {number} t */
function supplyPassable(b, s, p, t) {
  const tile = /** @type {TileView} */ (s.tiles[t])
  const enemy = Object.values(s.units).some((u) => u.owner !== p && u.pos === t)
  return !enemy && (tile.owner === p || (tile.owner === null && b.roads.includes(t)))
}

/** 首都からの幅優先探索で、補給が届く自領を求める（昇順）。 @param {EconomyBoard} b @param {EconomyState} s @param {string} p */
export function connectedTilesOf(b, s, p) {
  const cap = /** @type {number} */ (b.capitals[p])
  if (!supplyPassable(b, s, p, cap)) return []
  const seen = new Set([cap])
  const queue = [cap]
  while (queue.length > 0) {
    const t = /** @type {number} */ (queue.shift())
    for (const u of neighborsOf(b, t)) if (!seen.has(u) && supplyPassable(b, s, p, u)) { seen.add(u); queue.push(u) }
  }
  return [...seen].filter((t) => s.tiles[t]?.owner === p).sort((x, y) => x - y)
}

/** @param {EconomyBoard} b @param {EconomyState} s */
const recomputeConnected = (b, s) => Object.fromEntries(PLAYERS.map((p) => [p, connectedTilesOf(b, s, p)]))

// ---- 1状態の整合 ----

/** @param {EconomyBoard} b @param {EconomyState} s @param {number} index */
function validateState(b, s, index) {
  /** @param {boolean} cond @param {string} message */
  const need = (cond, message) => { if (!cond) throw new Error(`状態${index}: ${message}`) }
  need(PLAYERS.includes(s.activePlayer), `activePlayer ${s.activePlayer} が A / B ではありません`)
  need(1 <= s.turn && s.turn <= b.maxTurns, `turn ${s.turn} が 1〜${b.maxTurns} の外です`)
  const playing = s.status === "Playing"
  need(playing === (s.winner === "NoWinner") && playing === (s.victoryReason === "NoReason"),
    `status ${s.status}・winner ${s.winner}・victoryReason ${s.victoryReason} が整合しません`)
  for (const id of unitIdsOf(b)) {
    const u = /** @type {UnitView} */ (s.units[id])
    const at = `units.${id}`
    need(u.owner === playerOf(id), `${at}.owner が ${playerOf(id)} ではありません`)
    if (isAlive(u)) {
      need(b.tileIds.includes(u.pos), `${at}.pos ${u.pos} が盤面にありません`)
      need(1 <= u.hp && u.hp <= INITIAL_HP, `${at}.hp ${u.hp} が 1〜${INITIAL_HP} の外です`)
      need(Object.entries(s.units).every(([other, v]) => other === id || v.pos !== u.pos), `${at} のマス ${u.pos} に別の部隊がいます`)
    } else {
      need(u.hp === 0 && u.mp === 0 && u.turnStartPos === OFF_BOARD, `消滅した ${id} の項目が最小値ではありません`)
    }
    if (playing && u.owner === s.activePlayer && isAlive(u)) need(0 <= u.mp && u.mp <= MOVE_LIMIT, `${at}.mp ${u.mp} が 0〜${MOVE_LIMIT} の外です`)
    else need(u.mp === 0 && u.turnStartPos === u.pos, `手番外の ${id} の mp・turnStartPos が休止の値ではありません`)
  }
  for (const t of b.tileIds) need(isLand(b, t) || s.tiles[t]?.owner === null, `陸でないマス${t} が領有されています（C-02）`)
  for (const p of PLAYERS) need((s.treasury[p] ?? -1) >= 0 && (s.defeats[p] ?? -1) >= 0, `treasury.${p} または defeats.${p} が負です`)
  const want = recomputeConnected(b, s)
  for (const p of PLAYERS) {
    need(JSON.stringify(s.connected[p]) === JSON.stringify(want[p]),
      `connected.${p} ${JSON.stringify(s.connected[p])} が独立に再計算した補給接続 ${JSON.stringify(want[p])} と一致しません`)
  }
}

// ---- 遷移 ----

/** @param {EconomyState} s @returns {EconomyState} */
const copyState = (s) => structuredClone(s)
/** @param {UnitView} u @returns {UnitView} */
const removed = (u) => ({ ...u, pos: OFF_BOARD, hp: 0, mp: 0, turnStartPos: OFF_BOARD })
/** @param {UnitView} u @returns {UnitView} */
const rest = (u) => ({ ...u, mp: 0, turnStartPos: u.pos })

/**
 * 規則どおりの次の状態をすべて作る。
 * @param {EconomyBoard} b @param {EconomyState} prev @param {number} index @returns {{ transition: Transition, next: EconomyState }[]}
 */
function successors(b, prev, index) {
  const player = prev.activePlayer
  if (prev.status === "Finished") return [{ transition: { kind: "stay", index, player }, next: prev }]
  /** @type {{ transition: Transition, next: EconomyState }[]} */
  const out = []
  for (const id of unitIdsOf(b)) {
    const u = /** @type {UnitView} */ (prev.units[id])
    if (u.owner !== player || !isAlive(u) || u.mp < 1) continue
    for (const to of neighborsOf(b, u.pos)) {
      const occupantId = Object.keys(prev.units).find((other) => prev.units[other]?.pos === to)
      const next = copyState(prev)
      if (occupantId === undefined) {
        // 1歩の移動（F1）: 隣接・非占有・手番開始のマスへ戻らない。F3 の盤面は陸と海（航路）だけで、どちらにも進入できる。
        if (to === u.turnStartPos) continue
        next.units[id] = { ...u, pos: to, mp: u.mp - 1 }
        next.connected = recomputeConnected(b, next)
        out.push({ transition: { kind: "move", index, player, unit: id, from: u.pos, to }, next })
        continue
      }
      const d = /** @type {UnitView} */ (prev.units[occupantId])
      if (d.owner === player) continue
      // 近接攻撃（F1）: 先制 ATK。撃破なら進入、残れば反撃 ATK。攻撃で移動力を使い切る。
      const killed = d.hp <= ATK
      if (killed) {
        next.units[occupantId] = removed(d)
        next.units[id] = { ...u, pos: to, mp: 0 }
        next.defeats[player] = /** @type {number} */ (prev.defeats[player]) + 1
      } else {
        next.units[occupantId] = { ...d, hp: d.hp - ATK }
        if (u.hp <= ATK) {
          next.units[id] = removed(u)
          next.defeats[opponent(player)] = /** @type {number} */ (prev.defeats[opponent(player)]) + 1
        } else {
          next.units[id] = { ...u, hp: u.hp - ATK, mp: 0 }
        }
      }
      next.connected = recomputeConnected(b, next)
      out.push({ transition: { kind: "attack", index, player, unit: id, from: u.pos, to, killed }, next })
    }
  }
  const { next, settlement } = endSuccessor(b, prev)
  out.push({ transition: { kind: "end", index, player, turn: prev.turn, settlement }, next })
  return out
}

/** 10T の正式 VP（接続×4 ＋ 飛び地×2 ＋ 資金×1 ＋ 撃破×4）。 @param {EconomyBoard} b @param {EconomyState} s @param {string} p */
export function victoryPoints(b, s, p) {
  const owned = b.tileIds.filter((t) => isLand(b, t) && s.tiles[t]?.owner === p).length
  const c = (s.connected[p] ?? []).length
  return VP_CONNECTED * c + VP_ENCLAVE * (owned - c) + VP_TREASURY * (s.treasury[p] ?? 0) + VP_DEFEAT * (s.defeats[p] ?? 0)
}

/**
 * 手番終了（M3-05）: ①領有確定＋先着 → ②補給再計算 → ③首都陥落 → ④安定生産 → ⑤自動回復 → ⑥経済勝利 → ⑦10T VP → ⑧手番交代。
 * @param {EconomyBoard} b @param {EconomyState} prev @returns {{ next: EconomyState, settlement: Settlement }}
 */
function endSuccessor(b, prev) {
  const p = prev.activePlayer
  const s = copyState(prev)
  /** @type {Settlement} */
  const settlement = {
    player: p, prevOwner: Object.fromEntries(b.tileIds.map((t) => [t, prev.tiles[t]?.owner ?? null])), captured: [], first: {}, stable: {}, heal: {},
  }
  const finish = (/** @type {string} */ winner, /** @type {string} */ reason) => {
    Object.assign(s, { status: "Finished", winner, victoryReason: reason, units: mapValues(s.units, rest) })
    s.connected = recomputeConnected(b, s)
    return { next: s, settlement }
  }
  // ① 滞在する陸マスの領有確定。新規領有かつ未収穫なら先着 +1 と収穫済み。
  for (const u of Object.values(prev.units)) {
    if (u.owner !== p || !isAlive(u) || !isLand(b, u.pos)) continue
    const tile = /** @type {TileView} */ (s.tiles[u.pos])
    if (tile.owner === p) continue
    tile.owner = p
    settlement.captured.push(u.pos)
    if (!tile.harvested) {
      tile.harvested = true
      settlement.first[u.pos] = FIRST_ARRIVAL_INCOME
      s.treasury[p] = /** @type {number} */ (s.treasury[p]) + FIRST_ARRIVAL_INCOME
    }
  }
  settlement.captured.sort((x, y) => x - y)
  // ②
  s.connected = recomputeConnected(b, s)
  // ③ 首都陥落（決着ならここで終了）
  const aFell = s.tiles[/** @type {number} */ (b.capitals["A"])]?.owner === "B"
  const bFell = s.tiles[/** @type {number} */ (b.capitals["B"])]?.owner === "A"
  if (aFell || bFell) return finish(aFell && bFell ? "Draw" : bFell ? "WinnerA" : "WinnerB", "CapitalFall")
  // ④ 未収穫の自国陸マスの安定生産（接続 +2 / 飛び地 +1）。収穫済みにする。
  for (const t of b.tileIds) {
    const tile = /** @type {TileView} */ (s.tiles[t])
    if (!isLand(b, t) || tile.owner !== p || tile.harvested) continue
    const income = (s.connected[p] ?? []).includes(t) ? CONNECTED_INCOME : ENCLAVE_INCOME
    settlement.stable[t] = income
    s.treasury[p] = /** @type {number} */ (s.treasury[p]) + income
    tile.harvested = true
  }
  // ⑤ 接続自国領の負傷部隊の回復
  for (const [id, u] of Object.entries(s.units)) {
    if (u.owner !== p || !isAlive(u) || !(s.connected[p] ?? []).includes(u.pos) || u.hp >= INITIAL_HP) continue
    const healed = Math.min(u.hp + HEAL_AMOUNT, INITIAL_HP)
    settlement.heal[id] = healed - u.hp
    u.hp = healed
  }
  // ⑥ 経済勝利（両勢力を判定し、同時達成は Draw）
  const eco = (/** @type {string} */ q) => (s.connected[q] ?? []).length >= b.ecoTiles && (s.treasury[q] ?? 0) >= b.ecoTreasury
  if (eco("A") || eco("B")) return finish(eco("A") && eco("B") ? "Draw" : eco("A") ? "WinnerA" : "WinnerB", "EconomicVictory")
  // ⑦ B の手番かつ MAX_TURNS 以降なら正式 VP 決着（VP → 接続領土数 → 資金 → Draw）
  if (p === "B" && prev.turn >= b.maxTurns) {
    const keys = [[victoryPoints(b, s, "A"), victoryPoints(b, s, "B")],
      [(s.connected["A"] ?? []).length, (s.connected["B"] ?? []).length], [s.treasury["A"] ?? 0, s.treasury["B"] ?? 0]]
    const decisive = keys.find(([x, y]) => x !== y)
    return finish(decisive === undefined ? "Draw" : /** @type {number} */ (decisive[0]) > /** @type {number} */ (decisive[1]) ? "WinnerA" : "WinnerB", "VpVictory")
  }
  // ⑧ 手番交代。B の後は turn + 1 と全マスの収穫済みの解除。
  const nextPlayer = opponent(p)
  s.units = mapValues(s.units, (u) => (u.owner === nextPlayer && isAlive(u) ? { ...u, mp: MOVE_LIMIT, turnStartPos: u.pos } : rest(u)))
  if (p === "B") {
    s.turn = prev.turn + 1
    for (const tile of Object.values(s.tiles)) tile.harvested = false
  }
  s.activePlayer = nextPlayer
  s.connected = recomputeConnected(b, s)
  return { next: s, settlement }
}

/** @param {EconomyState} s */
const observable = (s) => JSON.stringify([s.turn, s.activePlayer, s.status, s.winner, s.victoryReason,
  Object.keys(s.units).sort().map((id) => { const u = /** @type {UnitView} */ (s.units[id]); return [u.owner, u.pos, u.hp, u.mp, u.turnStartPos] }),
  Object.keys(s.tiles).sort((x, y) => Number(x) - Number(y)).map((t) => { const tile = /** @type {TileView} */ (s.tiles[t]); return [tile.owner, tile.harvested] }),
  PLAYERS.map((p) => [s.treasury[p], s.defeats[p], s.connected[p]])])

/** @param {EconomyState} a @param {EconomyState} b */
function differences(a, b) {
  const scalars = /** @type {const} */ (["turn", "activePlayer", "status", "winner", "victoryReason"])
  return [
    ...scalars.filter((key) => a[key] !== b[key]),
    ...Object.keys(a.units).flatMap((id) => UNIT_FIELDS.filter((f) => /** @type {any} */ (a.units[id])[f] !== /** @type {any} */ (b.units[id])?.[f]).map((f) => `units.${id}.${f}`)),
    ...Object.keys(a.tiles).flatMap((t) => TILE_FIELDS.filter((f) => /** @type {any} */ (a.tiles[t])[f] !== /** @type {any} */ (b.tiles[t])?.[f]).map((f) => `tiles.${t}.${f}`)),
    ...PLAYERS.flatMap((p) => [
      ...(a.treasury[p] !== b.treasury[p] ? [`treasury.${p}`] : []),
      ...(a.defeats[p] !== b.defeats[p] ? [`defeats.${p}`] : []),
      ...(JSON.stringify(a.connected[p]) !== JSON.stringify(b.connected[p]) ? [`connected.${p}`] : []),
    ]),
  ]
}

/** @param {{ transition: Transition, next: EconomyState }[]} candidates @param {EconomyState} curr @param {string} where */
function pickExact(candidates, curr, where) {
  const target = observable(curr)
  const hits = candidates.filter(({ next }) => observable(next) === target)
  if (hits.length === 1) return /** @type {Transition} */ (hits[0]?.transition)
  if (hits.length > 1) throw new Error(`${where}: 一致する操作が ${hits.length} 個あり、決められません`)
  const nearest = candidates.map(({ transition, next }) => ({ transition, diff: differences(next, curr) })).sort((x, y) => x.diff.length - y.diff.length)[0]
  const hint = nearest === undefined ? "合法な操作がありません" : `最も近い ${nearest.transition.kind}（${nearest.transition.player}）とも ${nearest.diff.join(", ")} が違います`
  throw new Error(`${where}: 規則どおりの操作で説明できません（${hint}）`)
}

/** formal/f3_economy_turn.qnt の init と同じ状態。先手 A の部隊だけが手番開始済み。 @param {string} boardKey @returns {EconomyState} */
export function initialEconomyState(boardKey) {
  const b = boardOf(boardKey)
  /** @type {EconomyState} */
  const s = {
    turn: 1, activePlayer: "A", status: "Playing", winner: "NoWinner", victoryReason: "NoReason",
    units: Object.fromEntries(unitIdsOf(b).map((id) => {
      const pos = /** @type {number} */ (b.placement[id])
      return [id, { owner: playerOf(id), pos, hp: INITIAL_HP, mp: playerOf(id) === "A" ? MOVE_LIMIT : 0, turnStartPos: pos }]
    })),
    tiles: Object.fromEntries(b.tileIds.map((t) => [t, { owner: b.territory[t] ?? null, harvested: false }])),
    treasury: { A: 0, B: 0 }, defeats: { A: 0, B: 0 }, connected: {},
  }
  s.connected = recomputeConnected(b, s)
  return s
}

/** 探索・診断用: 規則どおりの次の状態。 @param {string} boardKey @param {EconomyState} s */
export const economySuccessors = (boardKey, s) => successors(boardOf(boardKey), s, 0)

/** @param {EconomyBoard} b @param {Record<string, any>[]} states @returns {EconomyState[]} */
function decodeAll(b, states) {
  const decoded = states.map((s) => decodeState(b, s))
  decoded.forEach((s, i) => validateState(b, s, i))
  return decoded
}

/** @param {EconomyBoard} b @param {EconomyState[]} decoded @returns {Transition[]} */
const classifyDecoded = (b, decoded) =>
  decoded.slice(1).map((curr, i) => pickExact(successors(b, /** @type {EconomyState} */ (decoded[i]), i), curr, `状態${i}→${i + 1}`))

/** 連続する状態どうしの差から、各ステップを分類する。 @param {Record<string, any>[]} states @param {string} boardKey @returns {Transition[]} */
export function classifyEconomyTransitions(states, boardKey) {
  const b = boardOf(boardKey)
  return classifyDecoded(b, decodeAll(b, states))
}

// ---- Witness の判定（観測した状態と、チェッカーが計算し直した精算だけを使う） ----

/** @typedef {{ board: EconomyBoard, states: EconomyState[], transitions: Transition[] }} Ctx */
/** @param {Transition[]} transitions @returns {Extract<Transition, { kind: "end" }>[]} */
const endsOf = (transitions) => /** @type {any} */ (transitions.filter((t) => t.kind === "end"))
/** @param {Record<number, number>} m @param {number} t */
const amount = (m, t) => m[t] ?? 0

/** 決着した最後の状態。 @param {Ctx} ctx */
const finalOf = (ctx) => /** @type {EconomyState} */ (ctx.states.at(-1))
/** 状態 s で勢力 q が経済勝利条件を満たす。 @param {Ctx} ctx @param {EconomyState} s @param {string} q */
const meetsEconomic = (ctx, s, q) => (s.connected[q] ?? []).length >= ctx.board.ecoTiles && (s.treasury[q] ?? 0) >= ctx.board.ecoTreasury

/** @type {Record<string, (ctx: Ctx) => boolean>} */
const WITNESSES = {
  // 同じターンの A 手番末に A が中立マス x を先着収穫（+1）し、同じターンの B 手番末に B が x を奪い返して、先着も安定生産も 0。
  "W3-01": ({ transitions }) => endsOf(transitions).some((bEnd) => {
    if (bEnd.player !== "B") return false
    const aEnd = endsOf(transitions).find((e) => e.player === "A" && e.turn === bEnd.turn && e.index < bEnd.index)
    if (aEnd === undefined) return false
    return bEnd.settlement.captured.some((x) => bEnd.settlement.prevOwner[x] === "A" && aEnd.settlement.prevOwner[x] === null &&
      amount(aEnd.settlement.first, x) === FIRST_ARRIVAL_INCOME && amount(bEnd.settlement.first, x) === 0 && amount(bEnd.settlement.stable, x) === 0)
  }),
  // 同じ手番末に、新規領有（先着 +1・安定 0）・既存の接続領土（+2）・既存の飛び地（+1）を精算し、観測した資金の増分が合計と一致する。
  "W3-02": ({ board, states, transitions }) => endsOf(transitions).some((e) => {
    const st = e.settlement
    const total = board.tileIds.reduce((acc, t) => acc + amount(st.first, t) + amount(st.stable, t), 0)
    const delta = /** @type {number} */ (states[e.index + 1]?.treasury[e.player]) - /** @type {number} */ (states[e.index]?.treasury[e.player])
    return board.tileIds.some((t) => amount(st.first, t) === FIRST_ARRIVAL_INCOME && st.captured.includes(t) && amount(st.stable, t) === 0) &&
      board.tileIds.some((t) => amount(st.stable, t) === CONNECTED_INCOME && !st.captured.includes(t)) &&
      board.tileIds.some((t) => amount(st.stable, t) === ENCLAVE_INCOME && !st.captured.includes(t)) &&
      delta === total
  }),
  // 同じ手番末に、接続自国領の負傷部隊が +1 回復し、飛び地の自国陸マスにいる負傷部隊は回復しない（観測した HP の差で確かめる）。
  "W3-03": ({ board, states, transitions }) => endsOf(transitions).some((e) => {
    const before = /** @type {EconomyState} */ (states[e.index])
    const after = /** @type {EconomyState} */ (states[e.index + 1])
    const p = e.player
    const mine = Object.keys(after.units).filter((id) => after.units[id]?.owner === p && isAlive(/** @type {UnitView} */ (after.units[id])))
    const healedOnConnected = mine.some((id) => {
      const u = /** @type {UnitView} */ (after.units[id])
      return (before.units[id]?.hp ?? 0) < INITIAL_HP && u.hp === (before.units[id]?.hp ?? 0) + HEAL_AMOUNT && (after.connected[p] ?? []).includes(u.pos)
    })
    const woundedOnEnclave = mine.some((id) => {
      const u = /** @type {UnitView} */ (after.units[id])
      return u.hp < INITIAL_HP && u.hp === before.units[id]?.hp && isLand(board, u.pos) && after.tiles[u.pos]?.owner === p &&
        !(after.connected[p] ?? []).includes(u.pos)
    })
    return after.status === "Playing" && healedOnConnected && woundedOnEnclave
  }),
  // 最後の手番終了で、片方だけが経済勝利条件を満たして決着する。
  "W3-04": (ctx) => {
    const last = finalOf(ctx)
    const lastEnd = ctx.transitions.at(-1)
    return lastEnd?.kind === "end" && last.status === "Finished" && last.victoryReason === "EconomicVictory" &&
      (last.winner === "WinnerA" || last.winner === "WinnerB") && meetsEconomic(ctx, last, last.winner.slice(-1)) &&
      !meetsEconomic(ctx, last, opponent(last.winner.slice(-1)))
  },
  // 最後の手番終了で、両者が同時に経済勝利条件を満たして Draw（D-06）。
  "W3-05": (ctx) => {
    const last = finalOf(ctx)
    const lastEnd = ctx.transitions.at(-1)
    return lastEnd?.kind === "end" && last.status === "Finished" && last.victoryReason === "EconomicVictory" && last.winner === "Draw" &&
      PLAYERS.every((q) => meetsEconomic(ctx, last, q))
  },
  // 首都陥落も経済勝利もなく、MAX_TURNS の B 手番末に正式 VP で決着する。
  "W3-06": (ctx) => {
    const last = finalOf(ctx)
    const lastEnd = ctx.transitions.at(-1)
    return lastEnd?.kind === "end" && lastEnd.player === "B" && last.turn === ctx.board.maxTurns && last.status === "Finished" &&
      last.victoryReason === "VpVictory" && !PLAYERS.some((q) => meetsEconomic(ctx, last, q))
  },
}

/**
 * 反例で Witness の事象が起きていなければ例外にする。成功時は状態列の説明を返す。
 * @param {string} name @param {Record<string, any>[]} states
 */
export function checkEconomyWitness(name, states) {
  const check = WITNESSES[name]
  const boardKey = ECONOMY_WITNESS_BOARD[name]
  if (!check || !boardKey) throw new Error(`${name} は定義されていません`)
  if (states.length === 0) throw new Error("状態がありません")
  const board = boardOf(boardKey)
  const decoded = decodeAll(board, states)
  const want = initialEconomyState(boardKey)
  const first = /** @type {EconomyState} */ (decoded[0])
  if (observable(first) !== observable(want)) throw new Error(`状態0が F3 の初期状態と一致しません（${differences(first, want).join(", ")}）`)
  const transitions = classifyDecoded(board, decoded)
  if (!check({ board, states: decoded, transitions })) throw new Error(`${name} の事象が反例の状態遷移で確認できません`)
  return describeEconomyTrace(states, boardKey)
}

/**
 * 生 ITF テキスト版（ファイル・TLC 変換結果の読み込み入口）。scripts/itf-strict.mjs の parseStrictItfJson で JSON メンバーの重複を
 * JSON.parse の上書きより前に拒否してから checkEconomyWitness で確かめる（M3-A01-S03）。 @param {string} name @param {string} text
 */
export function checkEconomyWitnessText(name, text) {
  return checkEconomyWitness(name, parseStrictItfJson(text, name).states)
}

/** 状態列で起きたことを1行で書く。 @param {Record<string, any>[]} states @param {string} boardKey */
export function describeEconomyTrace(states, boardKey) {
  const b = boardOf(boardKey)
  const decoded = decodeAll(b, states)
  const last = /** @type {EconomyState} */ (decoded.at(-1))
  const steps = classifyDecoded(b, decoded).map((t) => {
    if (t.kind === "move") return `移動 ${t.unit} ${t.from}→${t.to}`
    if (t.kind === "attack") return `攻撃 ${t.unit} ${t.from}→${t.to}${t.killed ? "（撃破）" : ""}`
    return `${t.kind === "end" ? "手番終了" : "決着後"}(${t.player})`
  })
  return `反例${states.length}状態（${b.name}）、T${last.turn} ${last.status}/${last.winner}/${last.victoryReason}、` +
    `資金 A${last.treasury["A"]}・B${last.treasury["B"]}、${steps.join(" / ") || "遷移なし"}`
}
