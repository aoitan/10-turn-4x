// M3 F2（道路・航路と補給接続）の Witness 反例 ITF を、Quint の式を使わずに確かめる。
//
// 生 ITF を scripts/itf-strict.mjs で厳格にデコードし（重複キー・異型キー・未知タグを拒否）、各状態を
// 部隊5項目・タイル3項目・補給接続 connected まで欠けなく読む。1状態ごとの整合（行動枠・MP・訪問履歴・
// 道路フラグ・海/山の非領有）に加え、connected が盤面と部隊位置から独立に再計算した BFS と一致することを確かめる。
// 連続する状態 states[i] → states[i+1] は、states[i] から規則どおりに作れる次の状態（1歩移動・手番終了、
// 決着後は無変化）を列挙し、観測9変数が完全に一致する操作がちょうど1つのときだけその操作として分類する。
// 完全な Witness（checkSupplyWitness）では、状態0が formal/f2_road_supply.qnt の init と一致することも求める。
// モデルの検査用の補助変数（actualEntries・prevTiles・prevConnected・cutTiles・supplyReach）は判定に使わない。
//
// 盤面は formal/f1_turn_types.qnt の BOARD_2X4_HEX（海不可）と formal/f2_road_supply.qnt の BOARD_3X3_HEX
// （海解禁）、ターン上限は MAX_TURNS = 3、通行回数は ROAD_THRESHOLD で頭打ち（ADR-V3-M1-01）に固定する。

import { exactObject, expectKeys, itfBool, itfEnum, itfInt, itfMap, itfOwner, itfSet, itfStr, mapValues, parseStrictItfJson, variable } from "./itf-strict.mjs"

/** @typedef {{ owner: string, pos: number, mp: number, actedThisTurn: boolean, visitedThisTurn: number[] }} UnitView */
/** @typedef {{ owner: string | null, traffic: number, hasRoad: boolean }} TileView */
/**
 * @typedef {object} SupplyState
 * @property {number} turn
 * @property {string} activePlayer
 * @property {number} remainingSlots
 * @property {string} status
 * @property {string} winner
 * @property {Record<string, UnitView>} units
 * @property {Record<string, TileView>} tiles
 * @property {Record<string, number[]>} connected
 */
/**
 * @typedef {{ kind: "move", index: number, player: string, unit: string, from: number, to: number }
 *   | { kind: "end", index: number, player: string }
 *   | { kind: "stay", index: number, player: string }} Transition
 */
/**
 * @typedef {object} SupplyBoard
 * @property {string} name
 * @property {number[]} tileIds
 * @property {Record<number, "Land" | "Sea" | "Mountain">} terrain
 * @property {number[][]} edges
 * @property {Record<string, number>} capitals
 * @property {Record<number, string | null>} territory
 * @property {Record<string, number>} placement
 * @property {boolean} seaPassable
 */

const ROAD_THRESHOLD = 2
const SLOTS_PER_TURN = 2
const MOVE_LIMIT = 2
const MAX_TURNS = 3
const PLAYERS = ["A", "B"]
const UNIT_IDS = ["A0", "A1", "B0", "B1"]
const UNIT_FIELDS = ["actedThisTurn", "mp", "owner", "pos", "visitedThisTurn"]
const TILE_FIELDS = ["hasRoad", "owner", "traffic"]
const STATUSES = ["Playing", "Finished"]
const WINNERS = ["NoWinner", "WinnerA", "WinnerB", "Draw", "TimeUp"]

/** @type {Record<string, SupplyBoard>} */
export const SUPPLY_BOARDS = {
  // formal/f1_turn_types.qnt の BOARD_2X4_HEX（行0: 海 陸 A領 A首都 / 行1: B首都 B領 陸 海）。海は進入不可。
  land: {
    name: "BOARD_2X4_HEX",
    tileIds: [0, 1, 2, 3, 4, 5, 6, 7],
    terrain: { 0: "Sea", 1: "Land", 2: "Land", 3: "Land", 4: "Land", 5: "Land", 6: "Land", 7: "Sea" },
    edges: [[0, 1], [1, 2], [2, 3], [4, 5], [5, 6], [6, 7], [0, 4], [1, 4], [1, 5], [2, 5], [2, 6], [3, 6], [3, 7]],
    capitals: { A: 3, B: 4 },
    territory: { 0: null, 1: null, 2: "A", 3: "A", 4: "B", 5: "B", 6: null, 7: null },
    placement: { A0: 3, A1: 2, B0: 4, B1: 5 },
    seaPassable: false,
  },
  // formal/f2_road_supply.qnt の BOARD_3X3_HEX（src/core/map-graph.ts の GRID3X3_HEX と同じ）。海は進入可（航路）。
  sea: {
    name: "BOARD_3X3_HEX",
    tileIds: [0, 1, 2, 3, 4, 5, 6, 7, 8],
    terrain: { 0: "Mountain", 1: "Sea", 2: "Land", 3: "Land", 4: "Land", 5: "Land", 6: "Land", 7: "Sea", 8: "Mountain" },
    edges: [[0, 1], [1, 2], [0, 3], [1, 3], [1, 4], [2, 4], [2, 5], [3, 4], [4, 5], [3, 6], [3, 7], [4, 7], [4, 8], [5, 8], [6, 7], [7, 8]],
    capitals: { A: 2, B: 6 },
    territory: { 0: null, 1: null, 2: "A", 3: "B", 4: null, 5: "A", 6: "B", 7: null, 8: null },
    placement: { A0: 2, A1: 5, B0: 6, B1: 3 },
    seaPassable: true,
  },
}

export const SUPPLY_WITNESS_NAMES = ["W2-01", "W2-02", "W2-03", "W2-04"]

/** Witness ごとの盤面。 @type {Record<string, string>} */
export const SUPPLY_WITNESS_BOARD = { "W2-01": "land", "W2-02": "land", "W2-03": "land", "W2-04": "sea" }

/** @param {string} key */
function boardOf(key) {
  const board = SUPPLY_BOARDS[key]
  if (!board) throw new Error(`盤面 ${key} は定義されていません`)
  return board
}

/** @param {SupplyBoard} b @param {number} x @param {number} y */
const isAdjacent = (b, x, y) => b.edges.some(([s, t]) => (s === x && t === y) || (s === y && t === x))
/** @param {SupplyBoard} b @param {number} t */
const neighborsOf = (b, t) => b.tileIds.filter((u) => isAdjacent(b, t, u))
/** 部隊が進入・滞在できる地形（陸、海解禁なら海）。 @param {SupplyBoard} b @param {number} t */
const enterable = (b, t) => b.terrain[t] === "Land" || (b.seaPassable && b.terrain[t] === "Sea")
/** @param {string} p */
const opponent = (p) => (p === "A" ? "B" : "A")
/** @param {string} id */
const playerOf = (id) => id.slice(0, 1)
/** @param {number} n */
const capTraffic = (n) => Math.min(n, ROAD_THRESHOLD)

// ---- デコード ----

/** @param {SupplyBoard} b @param {Record<string, any>} state @returns {SupplyState} */
function decodeState(b, state) {
  const units = itfMap(variable(state, "units"), itfStr, "units")
  const tiles = itfMap(variable(state, "tiles"), itfInt, "tiles")
  const connected = itfMap(variable(state, "connected"), itfStr, "connected")
  expectKeys(units, UNIT_IDS, "units")
  expectKeys(tiles, b.tileIds.map(String), "tiles")
  expectKeys(connected, PLAYERS, "connected")
  return {
    turn: itfInt(variable(state, "turn"), "turn"),
    activePlayer: itfStr(variable(state, "activePlayer"), "activePlayer"),
    remainingSlots: itfInt(variable(state, "remainingSlots"), "remainingSlots"),
    status: itfEnum(variable(state, "status"), STATUSES, "status"),
    winner: itfEnum(variable(state, "winner"), WINNERS, "winner"),
    units: mapValues(units, (raw, id) => {
      const at = `units.${id}`
      const u = exactObject(raw, UNIT_FIELDS, at)
      return {
        owner: itfStr(u.owner, `${at}.owner`), pos: itfInt(u.pos, `${at}.pos`), mp: itfInt(u.mp, `${at}.mp`),
        actedThisTurn: itfBool(u.actedThisTurn, `${at}.actedThisTurn`),
        visitedThisTurn: itfSet(u.visitedThisTurn, itfInt, `${at}.visitedThisTurn`).sort((x, y) => x - y),
      }
    }),
    tiles: mapValues(tiles, (raw, id) => {
      const at = `tiles.${id}`
      const t = exactObject(raw, TILE_FIELDS, at)
      return { owner: itfOwner(t.owner, `${at}.owner`), traffic: itfInt(t.traffic, `${at}.traffic`), hasRoad: itfBool(t.hasRoad, `${at}.hasRoad`) }
    }),
    connected: mapValues(connected, (raw, p) => itfSet(raw, itfInt, `connected.${p}`).sort((x, y) => x - y)),
  }
}

// ---- 補給接続（M3-04 / C-01）の独立な再計算 ----

/** 勢力 p の部隊ではない部隊がマス t にいる。 @param {SupplyState} s @param {string} p @param {number} t */
const hasEnemyUnit = (s, p, t) => UNIT_IDS.some((id) => s.units[id]?.owner !== p && s.units[id]?.pos === t)

/**
 * 勢力 p の補給が通れるマス: 敵部隊がいない、かつ自領か、中立の道路・航路。blocked のマスは通れないものとして扱う（Witness の判定用）。
 * @param {SupplyState} s @param {string} p @param {number} t @param {number} [blocked]
 */
function supplyPassable(s, p, t, blocked) {
  const tile = /** @type {TileView} */ (s.tiles[t])
  return t !== blocked && !hasEnemyUnit(s, p, t) && (tile.owner === p || (tile.owner === null && tile.hasRoad))
}

/** 首都からの幅優先探索で、補給が届く自領を求める（昇順）。 @param {SupplyBoard} b @param {SupplyState} s @param {string} p @param {number} [blocked] */
export function connectedTilesOf(b, s, p, blocked) {
  const cap = /** @type {number} */ (b.capitals[p])
  if (!supplyPassable(s, p, cap, blocked)) return []
  const seen = new Set([cap])
  const queue = [cap]
  while (queue.length > 0) {
    const t = /** @type {number} */ (queue.shift())
    for (const u of neighborsOf(b, t)) {
      if (!seen.has(u) && supplyPassable(s, p, u, blocked)) { seen.add(u); queue.push(u) }
    }
  }
  return [...seen].filter((t) => s.tiles[t]?.owner === p).sort((x, y) => x - y)
}

/** @param {SupplyBoard} b @param {SupplyState} s */
const recomputeConnected = (b, s) => Object.fromEntries(PLAYERS.map((p) => [p, connectedTilesOf(b, s, p)]))

// ---- 1状態の整合 ----

/** @param {SupplyState} s @param {number} t */
const occupant = (s, t) => UNIT_IDS.find((id) => s.units[id]?.pos === t)

/**
 * 1つの状態だけで分かる整合（formal/f2_road_supply.qnt の不変条件と、M3-04 の接続定義）。
 * @param {SupplyBoard} b @param {SupplyState} s @param {number} index
 */
function validateState(b, s, index) {
  const where = `状態${index}`
  /** @param {boolean} cond @param {string} message */
  const need = (cond, message) => { if (!cond) throw new Error(`${where}: ${message}`) }
  need(PLAYERS.includes(s.activePlayer), `activePlayer ${s.activePlayer} が A / B ではありません`)
  need(1 <= s.turn && s.turn <= MAX_TURNS, `turn ${s.turn} が 1〜${MAX_TURNS} の外です`)
  const playing = s.status === "Playing"
  need(playing ? s.winner === "NoWinner" : s.winner !== "NoWinner", `status ${s.status} と winner ${s.winner} が整合しません`)
  need(0 <= s.remainingSlots && s.remainingSlots <= SLOTS_PER_TURN && (playing || s.remainingSlots === 0), `remainingSlots ${s.remainingSlots} が範囲外です`)
  for (const id of UNIT_IDS) {
    const u = /** @type {UnitView} */ (s.units[id])
    const at = `units.${id}`
    need(u.owner === playerOf(id), `${at}.owner が ${playerOf(id)} ではありません`)
    need(b.tileIds.includes(u.pos) && enterable(b, u.pos), `${at}.pos ${u.pos} が進入できるマスではありません`)
    need(occupant(s, u.pos) === id, `${at} のマス ${u.pos} に別の部隊がいます`)
    if (!playing || u.owner !== s.activePlayer) {
      need(u.mp === 0 && !u.actedThisTurn && u.visitedThisTurn.length === 0, `手番外の ${id} の手番中の項目が最小値ではありません`)
    } else {
      need(0 <= u.mp && u.mp <= MOVE_LIMIT, `${at}.mp ${u.mp} が 0〜${MOVE_LIMIT} の外です`)
      need(u.actedThisTurn === (u.mp < MOVE_LIMIT), `${at} の actedThisTurn と mp が整合しません`)
      need(u.visitedThisTurn.includes(u.pos) && u.visitedThisTurn.length + u.mp === 1 + MOVE_LIMIT, `${at}.visitedThisTurn と mp が整合しません`)
    }
  }
  if (playing) {
    const acted = UNIT_IDS.filter((id) => s.units[id]?.owner === s.activePlayer && s.units[id]?.actedThisTurn).length
    need(acted === SLOTS_PER_TURN - s.remainingSlots, `行動済み ${acted} 体と remainingSlots ${s.remainingSlots} が整合しません`)
  }
  for (const t of b.tileIds) {
    const tile = /** @type {TileView} */ (s.tiles[t])
    need(0 <= tile.traffic && tile.traffic <= ROAD_THRESHOLD && tile.hasRoad === tile.traffic >= ROAD_THRESHOLD, `マス${t} の通行回数と道路フラグが整合しません`)
    need(b.terrain[t] === "Land" || tile.owner === null, `陸でないマス${t} が領有されています（P-10）`)
    need(enterable(b, t) || tile.traffic === 0, `進入できないマス${t} に通行があります`)
  }
  const want = recomputeConnected(b, s)
  for (const p of PLAYERS) {
    need(JSON.stringify(s.connected[p]) === JSON.stringify(want[p]),
      `connected.${p} ${JSON.stringify(s.connected[p])} が独立に再計算した補給接続 ${JSON.stringify(want[p])} と一致しません`)
  }
}

// ---- 遷移 ----

/** @param {SupplyState} s @returns {SupplyState} */
const copyState = (s) => structuredClone(s)
/** @param {UnitView} u @returns {UnitView} */
const restUnit = (u) => ({ ...u, mp: 0, actedThisTurn: false, visitedThisTurn: [] })
/** @param {UnitView} u @returns {UnitView} */
const startUnit = (u) => ({ ...u, mp: MOVE_LIMIT, actedThisTurn: false, visitedThisTurn: [u.pos] })

/**
 * 規則どおりの次の状態をすべて作る（探索・診断にも使う）。
 * @param {SupplyBoard} b @param {SupplyState} prev @param {number} index @returns {{ transition: Transition, next: SupplyState }[]}
 */
function successors(b, prev, index) {
  const player = prev.activePlayer
  if (prev.status === "Finished") return [{ transition: { kind: "stay", index, player }, next: prev }]
  /** @type {{ transition: Transition, next: SupplyState }[]} */
  const out = []
  for (const id of UNIT_IDS) {
    const u = /** @type {UnitView} */ (prev.units[id])
    if (u.owner !== player || u.mp < 1 || (!u.actedThisTurn && prev.remainingSlots < 1)) continue
    for (const to of neighborsOf(b, u.pos)) {
      // 1歩の移動: 隣接・進入できる地形・非占有・この手番で未訪問（V3-Q3）。到着マスの通行だけ +1、領有は変えない（V3-05）。
      if (!enterable(b, to) || occupant(prev, to) !== undefined || u.visitedThisTurn.includes(to)) continue
      const next = copyState(prev)
      if (!u.actedThisTurn) next.remainingSlots -= 1
      next.units[id] = { ...u, pos: to, mp: u.mp - 1, actedThisTurn: true, visitedThisTurn: [...u.visitedThisTurn, to].sort((x, y) => x - y) }
      const tile = /** @type {TileView} */ (next.tiles[to])
      tile.traffic = capTraffic(tile.traffic + 1)
      tile.hasRoad = tile.traffic >= ROAD_THRESHOLD
      next.connected = recomputeConnected(b, next)
      out.push({ transition: { kind: "move", index, player, unit: id, from: u.pos, to }, next })
    }
  }
  out.push({ transition: { kind: "end", index, player }, next: endSuccessor(b, prev) })
  return out
}

/**
 * 手番終了: 陸の滞在マスの領有確定（海は領有しない、C-02）→ 首都による決着 → 時間切れ → 相手の手番開始 → 補給接続の再計算。
 * @param {SupplyBoard} b @param {SupplyState} prev @returns {SupplyState}
 */
function endSuccessor(b, prev) {
  const p = prev.activePlayer
  const next = copyState(prev)
  for (const u of Object.values(prev.units)) if (u.owner === p && b.terrain[u.pos] === "Land") /** @type {TileView} */ (next.tiles[u.pos]).owner = p
  const aFell = next.tiles[/** @type {number} */ (b.capitals["A"])]?.owner === "B"
  const bFell = next.tiles[/** @type {number} */ (b.capitals["B"])]?.owner === "A"
  const decided = aFell && bFell ? "Draw" : bFell ? "WinnerA" : aFell ? "WinnerB" : "NoWinner"
  const timeUp = decided === "NoWinner" && p === "B" && prev.turn >= MAX_TURNS
  if (decided !== "NoWinner" || timeUp) {
    Object.assign(next, { remainingSlots: 0, status: "Finished", winner: timeUp ? "TimeUp" : decided, units: mapValues(prev.units, restUnit) })
  } else {
    const nextPlayer = opponent(p)
    Object.assign(next, {
      turn: p === "B" ? prev.turn + 1 : prev.turn, activePlayer: nextPlayer, remainingSlots: SLOTS_PER_TURN,
      units: mapValues(prev.units, (u) => (u.owner === nextPlayer ? startUnit(u) : restUnit(u))),
    })
  }
  next.connected = recomputeConnected(b, next)
  return next
}

/** @param {SupplyState} s */
const observable = (s) => JSON.stringify([s.turn, s.activePlayer, s.remainingSlots, s.status, s.winner,
  UNIT_IDS.map((id) => { const u = /** @type {UnitView} */ (s.units[id]); return [u.owner, u.pos, u.mp, u.actedThisTurn, u.visitedThisTurn] }),
  Object.keys(s.tiles).sort((x, y) => Number(x) - Number(y)).map((t) => { const tile = /** @type {TileView} */ (s.tiles[t]); return [tile.owner, tile.traffic, tile.hasRoad] }),
  PLAYERS.map((p) => s.connected[p])])

/** @param {SupplyState} a @param {SupplyState} b */
function differences(a, b) {
  const scalars = /** @type {const} */ (["turn", "activePlayer", "remainingSlots", "status", "winner"])
  return [
    ...scalars.filter((key) => a[key] !== b[key]),
    ...UNIT_IDS.flatMap((id) => UNIT_FIELDS.filter((f) => JSON.stringify(/** @type {any} */ (a.units[id])[f]) !== JSON.stringify(/** @type {any} */ (b.units[id])[f])).map((f) => `units.${id}.${f}`)),
    ...Object.keys(a.tiles).flatMap((t) => TILE_FIELDS.filter((f) => /** @type {any} */ (a.tiles[t])[f] !== /** @type {any} */ (b.tiles[t])?.[f]).map((f) => `tiles.${t}.${f}`)),
    ...PLAYERS.filter((p) => JSON.stringify(a.connected[p]) !== JSON.stringify(b.connected[p])).map((p) => `connected.${p}`),
  ]
}

/** @param {{ transition: Transition, next: SupplyState }[]} candidates @param {SupplyState} curr @param {string} where */
function pickExact(candidates, curr, where) {
  const target = observable(curr)
  const hits = candidates.filter(({ next }) => observable(next) === target)
  if (hits.length === 1) return /** @type {Transition} */ (hits[0]?.transition)
  if (hits.length > 1) throw new Error(`${where}: 一致する操作が ${hits.length} 個あり、決められません`)
  const nearest = candidates.map(({ transition, next }) => ({ transition, diff: differences(next, curr) })).sort((x, y) => x.diff.length - y.diff.length)[0]
  const hint = nearest === undefined ? "合法な操作がありません" : `最も近い ${JSON.stringify(nearest.transition)} とも ${nearest.diff.join(", ")} が違います`
  throw new Error(`${where}: 規則どおりの操作で説明できません（${hint}）`)
}

/** formal/f2_road_supply.qnt の init と同じ状態。先手 A の部隊だけが手番開始済み。 @param {string} boardKey @returns {SupplyState} */
export function initialSupplyState(boardKey) {
  const b = boardOf(boardKey)
  /** @type {SupplyState} */
  const s = {
    turn: 1, activePlayer: "A", remainingSlots: SLOTS_PER_TURN, status: "Playing", winner: "NoWinner",
    units: Object.fromEntries(UNIT_IDS.map((id) => {
      const resting = { owner: playerOf(id), pos: /** @type {number} */ (b.placement[id]), mp: 0, actedThisTurn: false, visitedThisTurn: [] }
      return [id, playerOf(id) === "A" ? startUnit(resting) : resting]
    })),
    tiles: Object.fromEntries(b.tileIds.map((t) => [t, { owner: b.territory[t] ?? null, traffic: 0, hasRoad: false }])),
    connected: {},
  }
  s.connected = recomputeConnected(b, s)
  return s
}

/** 探索・診断用: 規則どおりの次の状態。 @param {string} boardKey @param {SupplyState} s */
export const supplySuccessors = (boardKey, s) => successors(boardOf(boardKey), s, 0)

/** @param {SupplyBoard} b @param {Record<string, any>[]} states @returns {SupplyState[]} */
function decodeAll(b, states) {
  const decoded = states.map((s) => decodeState(b, s))
  decoded.forEach((s, i) => validateState(b, s, i))
  return decoded
}

/** @param {SupplyBoard} b @param {SupplyState[]} decoded @returns {Transition[]} */
function classifyDecoded(b, decoded) {
  return decoded.slice(1).map((curr, i) => pickExact(successors(b, /** @type {SupplyState} */ (decoded[i]), i), curr, `状態${i}→${i + 1}`))
}

/** 連続する状態どうしの差から、各ステップを分類する。 @param {Record<string, any>[]} states @param {string} boardKey @returns {Transition[]} */
export function classifySupplyTransitions(states, boardKey) {
  const b = boardOf(boardKey)
  return classifyDecoded(b, decodeAll(b, states))
}

// ---- Witness の判定 ----

/** @param {SupplyState} s @param {string} p @param {number} t */
const ownedBy = (s, p, t) => s.tiles[t]?.owner === p
/** @param {SupplyState} s @param {string} p @param {number} t */
const isConnected = (s, p, t) => s.connected[p]?.includes(t) === true

/**
 * 状態 s で、マス t（中立の道路・航路）を通れないとすると補給が切れる自領 x がある（t が接続に不可欠）。
 * @param {SupplyBoard} b @param {SupplyState} s @param {number} t
 */
function essentialRoadFor(b, s, t) {
  const tile = /** @type {TileView} */ (s.tiles[t])
  if (tile.owner !== null || !tile.hasRoad) return false
  return PLAYERS.some((p) => {
    const without = connectedTilesOf(b, s, p, t)
    return (s.connected[p] ?? []).some((x) => !without.includes(x))
  })
}

/** マス t への移動の回数（状態 upTo まで）。 @param {Transition[]} transitions @param {number} t @param {number} upTo */
const entriesInto = (transitions, t, upTo) => transitions.filter((tr) => tr.kind === "move" && tr.to === t && tr.index < upTo).length

/** 同じ部隊が t へ入り、同じ手番のうちに t から出た（通過した）。 @param {Transition[]} transitions @param {number} t @param {number} upTo */
function passedThrough(transitions, t, upTo) {
  return transitions.some((tr, i) => {
    if (tr.kind !== "move" || tr.to !== t || tr.index >= upTo) return false
    for (const later of transitions.slice(i + 1)) {
      if (later.kind !== "move") return false
      if (later.unit === tr.unit) return later.from === t && later.index < upTo
    }
    return false
  })
}

/** @type {Record<string, (ctx: { board: SupplyBoard, states: SupplyState[], transitions: Transition[] }) => boolean>} */
const WITNESSES = {
  // 中立の陸マス t を2歩移動で通過して（領有せず）、累計2回の進入で中立のまま道路化し、t を通らないと切れる自領が接続している（進行中）。
  "W2-01": ({ board, states, transitions }) => states.some((s, i) => s.status === "Playing" && board.tileIds.some((t) =>
    board.terrain[t] === "Land" && essentialRoadFor(board, s, t) && entriesInto(transitions, t, i) >= ROAD_THRESHOLD &&
    passedThrough(transitions, t, i) && states.slice(0, i + 1).every((h) => h.tiles[t]?.owner === null))),
  // 接続していた自領（首都以外）が、敵部隊の進入または敵領化で、自領のまま非接続（飛び地）になった。
  "W2-02": ({ board, states }) => states.slice(1).some((curr, i) => {
    const prev = /** @type {SupplyState} */ (states[i])
    return curr.status === "Playing" && PLAYERS.some((p) => board.tileIds.some((x) =>
      x !== board.capitals[p] && isConnected(prev, p, x) && ownedBy(curr, p, x) && !isConnected(curr, p, x)))
  }),
  // 一度接続から切れて飛び地になった自領（首都以外）が、自領のまま、手番終了の領有確定（奪還・接続マスの再獲得）で再接続した。
  "W2-03": ({ board, states, transitions }) => transitions.some((tr) => {
    if (tr.kind !== "end") return false
    const i = tr.index
    const prev = /** @type {SupplyState} */ (states[i])
    const curr = /** @type {SupplyState} */ (states[i + 1])
    const p = tr.player
    const gained = board.tileIds.some((t) => !ownedBy(prev, p, t) && ownedBy(curr, p, t))
    return gained && board.tileIds.some((x) => {
      if (x === board.capitals[p] || isConnected(prev, p, x) || !isConnected(curr, p, x) || !ownedBy(prev, p, x)) return false
      // 状態 k-1 で接続・状態 k で非接続になり、k から i まで自領のまま。
      return states.slice(1, i + 1).some((sk, k0) => {
        const k = k0 + 1
        return isConnected(/** @type {SupplyState} */ (states[k - 1]), p, x) && !isConnected(sk, p, x) &&
          states.slice(k, i + 1).every((h) => ownedBy(h, p, x))
      })
    })
  }),
  // 海マス s への累計2回の進入で航路化（hasRoad）し、中立のまま、s を通らないと切れる自領が航路経由で接続している（進行中）。
  "W2-04": ({ board, states, transitions }) => states.some((s, i) => s.status === "Playing" && board.tileIds.some((t) =>
    board.terrain[t] === "Sea" && essentialRoadFor(board, s, t) && entriesInto(transitions, t, i) >= ROAD_THRESHOLD &&
    states.every((h) => h.tiles[t]?.owner === null))),
}

/**
 * 反例で Witness の事象が起きていなければ例外にする。成功時は状態列の説明を返す。
 * @param {string} name @param {Record<string, any>[]} states
 */
export function checkSupplyWitness(name, states) {
  const check = WITNESSES[name]
  const boardKey = SUPPLY_WITNESS_BOARD[name]
  if (!check || !boardKey) throw new Error(`${name} は定義されていません`)
  if (states.length === 0) throw new Error("状態がありません")
  const board = boardOf(boardKey)
  const decoded = decodeAll(board, states)
  const want = initialSupplyState(boardKey)
  const first = /** @type {SupplyState} */ (decoded[0])
  if (observable(first) !== observable(want)) throw new Error(`状態0が F2 の初期状態と一致しません（${differences(first, want).join(", ")}）`)
  const transitions = classifyDecoded(board, decoded)
  if (!check({ board, states: decoded, transitions })) throw new Error(`${name} の事象が反例の状態遷移で確認できません`)
  return describeSupplyTrace(states, boardKey)
}

/**
 * 生 ITF テキスト版（ファイル・TLC 変換結果の読み込み入口）。scripts/itf-strict.mjs の parseStrictItfJson で JSON メンバーの重複を
 * JSON.parse の上書きより前に拒否してから checkSupplyWitness で確かめる（M3-A01-S03）。 @param {string} name @param {string} text
 */
export function checkSupplyWitnessText(name, text) {
  return checkSupplyWitness(name, parseStrictItfJson(text, name).states)
}

/** 状態列で起きたことを1行で書く。 @param {Record<string, any>[]} states @param {string} boardKey */
export function describeSupplyTrace(states, boardKey) {
  const b = boardOf(boardKey)
  const decoded = decodeAll(b, states)
  const last = /** @type {SupplyState} */ (decoded.at(-1))
  const steps = classifyDecoded(b, decoded).map((t) => (t.kind === "move" ? `移動 ${t.unit} ${t.from}→${t.to}` : `${t.kind === "end" ? "手番終了" : "決着後"}(${t.player})`))
  return `反例${states.length}状態（${b.name}）、T${last.turn} ${last.status}/${last.winner}、${steps.join(" / ") || "遷移なし"}`
}
