// v0.3（逐次ターン・ヘクス）F1 の Witness 反例ITFを、Quintの式を使わずに確かめる。
//
// 連続する状態 states[i] → states[i+1] の部隊の位置・HPとタイルの領有・通行回数・道路フラグの差だけから、
// 1ステップを「移動」「攻撃」「手番終了」「決着後」に分類し、その列から事象が実際に起きたかを判定する。
// モデルの検査用の補助変数（lastAction・frozen・postFinishSteps）は判定に使わない。
// 1ステップとして説明できない差（2体が同時に動く、隣接しないマスへ飛ぶ、進入なしに通行回数が増える、
// 手番中に領有が変わる など）は例外にする。
//
// 盤面は formal/f1_turn_types.qnt の BOARD_2X4_HEX（odd-r、2行×4列）に固定する。

/** @typedef {{ owner: string, pos: number, hp: number }} UnitView */
/** @typedef {{ owner: string | null, traffic: number, hasRoad: boolean }} TileView */
/**
 * @typedef {object} TurnState
 * @property {number} turn
 * @property {string} activePlayer
 * @property {string} phase
 * @property {number} remainingSlots
 * @property {string} status
 * @property {string} winner
 * @property {Record<string, UnitView>} units
 * @property {Record<string, TileView>} tiles
 */
/**
 * @typedef {{ kind: "move", index: number, player: string, unit: string, from: number, to: number }
 *   | { kind: "attack", index: number, player: string, unit: string, defender: string, from: number, target: number, killed: boolean }
 *   | { kind: "end", index: number, player: string }
 *   | { kind: "stay", index: number, player: string }} Transition
 */

const ATK = 2
const ROAD_THRESHOLD = 2
/** @type {Record<string, number>} */
const CAPITALS = { A: 3, B: 4 }
const LAND = new Set([1, 2, 3, 4, 5, 6])
const EDGES = [[0, 1], [1, 2], [2, 3], [4, 5], [5, 6], [6, 7], [0, 4], [1, 4], [1, 5], [2, 5], [2, 6], [3, 6], [3, 7]]
/** @param {number} a @param {number} b */
const isAdjacent = (a, b) => EDGES.some(([x, y]) => (x === a && y === b) || (x === b && y === a))
/** @param {string} p */
const opponent = (p) => (p === "A" ? "B" : "A")

export const TURN_WITNESS_NAMES = ["W-01", "W-02", "W-03", "W-04", "W-05", "W-06", "W-07", "W-08"]

/** @param {any} raw @returns {any} */
function decode(raw) {
  if (raw === null || typeof raw !== "object") return raw
  if (Array.isArray(raw)) return raw.map(decode)
  if ("#bigint" in raw) return Number(raw["#bigint"])
  if ("#set" in raw) return raw["#set"].map(decode)
  if ("#tup" in raw) return raw["#tup"].map(decode)
  if ("#map" in raw) {
    // ITFのmapは状態ごとに並びが違い得るので、キーでそろえる。
    /** @type {[string, any][]} */
    const entries = raw["#map"].map((/** @type {any[]} */ [key, value]) => [String(decode(key)), decode(value)])
    return Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : 1)))
  }
  return Object.fromEntries(Object.entries(raw).map(([key, value]) => [key, decode(value)]))
}

/** @param {Record<string, any>} state @param {string} name */
function variable(state, name) {
  const key = Object.keys(state).find((candidate) => candidate === name || candidate.endsWith(`::${name}`))
  if (key === undefined) throw new Error(`変数 ${name} がありません`)
  return decode(state[key])
}

/** @template T, U @param {Record<string, T>} record @param {(value: T) => U} fn @returns {Record<string, U>} */
const mapValues = (record, fn) => Object.fromEntries(Object.entries(record).map(([key, value]) => [key, fn(value)]))

/** @param {Record<string, any>} state @returns {TurnState} */
function decodeState(state) {
  return {
    turn: variable(state, "turn"),
    activePlayer: variable(state, "activePlayer"),
    phase: variable(state, "phase").tag,
    remainingSlots: variable(state, "remainingSlots"),
    status: variable(state, "status").tag,
    winner: variable(state, "winner").tag,
    units: mapValues(variable(state, "units"), (/** @type {any} */ u) => ({ owner: u.owner, pos: u.pos, hp: u.hp })),
    tiles: mapValues(variable(state, "tiles"), (/** @type {any} */ t) => ({
      owner: t.owner.tag === "Some" ? t.owner.value : null, traffic: t.traffic, hasRoad: t.hasRoad,
    })),
  }
}

/** @param {UnitView | undefined} u */
const alive = (u) => u !== undefined && u.hp > 0

/** @param {TurnState} s @param {number} t */
const occupant = (s, t) => Object.keys(s.units).find((id) => alive(s.units[id]) && s.units[id]?.pos === t)

/** @param {TurnState} s */
const tileIds = (s) => Object.keys(s.tiles).map(Number)

/** 通行回数が増えたマスと増分。 @param {TurnState} prev @param {TurnState} curr */
const trafficDelta = (prev, curr) =>
  tileIds(curr).filter((t) => curr.tiles[t]?.traffic !== prev.tiles[t]?.traffic)
    .map((t) => ({ tile: t, delta: /** @type {number} */ (curr.tiles[t]?.traffic) - /** @type {number} */ (prev.tiles[t]?.traffic) }))

/** @param {TurnState} prev @param {TurnState} curr */
const ownersSame = (prev, curr) => tileIds(curr).every((t) => curr.tiles[t]?.owner === prev.tiles[t]?.owner)

/** 道路フラグは通行回数だけで決まる。 @param {TurnState} s */
const roadsConsistent = (s) => Object.values(s.tiles).every((tile) => tile.hasRoad === tile.traffic >= ROAD_THRESHOLD)

/** 進入したマスだけが通行 +1 になり、ほかは変わらない。 @param {TurnState} prev @param {TurnState} curr @param {number[]} entered @param {string} where */
function expectTraffic(prev, curr, entered, where) {
  const delta = trafficDelta(prev, curr)
  const okDelta = delta.length === entered.length && delta.every(({ tile, delta: d }) => d === 1 && entered.includes(tile))
  if (!okDelta) throw new Error(`${where}: 通行回数の変化 ${JSON.stringify(delta)} が進入 ${JSON.stringify(entered)} と一致しません`)
}

/**
 * 手番中の1ステップ（移動か攻撃）を、前後の部隊とタイルの差だけから決める。
 * @param {TurnState} prev @param {TurnState} curr @param {number} index @returns {Transition}
 */
function classifyAction(prev, curr, index) {
  const where = `状態${index}→${index + 1}`
  const player = prev.activePlayer
  const ids = Object.keys(curr.units)
  const changed = ids.filter((id) => curr.units[id]?.pos !== prev.units[id]?.pos || curr.units[id]?.hp !== prev.units[id]?.hp)
  if (!ownersSame(prev, curr)) throw new Error(`${where}: 手番の途中で領有が変わりました（V3-05）`)
  if (!roadsConsistent(curr)) throw new Error(`${where}: 道路フラグが通行回数と一致しません`)
  const hpChanged = changed.filter((id) => curr.units[id]?.hp !== prev.units[id]?.hp)
  if (hpChanged.length === 0) {
    if (changed.length !== 1) throw new Error(`${where}: 位置が変わった部隊が ${changed.length} 体です`)
    const unit = /** @type {string} */ (changed[0])
    const before = /** @type {UnitView} */ (prev.units[unit])
    const after = /** @type {UnitView} */ (curr.units[unit])
    if (before.owner !== player || !alive(before)) throw new Error(`${where}: 手番の勢力の生存部隊でない ${unit} が動きました`)
    if (!isAdjacent(before.pos, after.pos) || !LAND.has(after.pos)) throw new Error(`${where}: ${unit} が ${before.pos}→${after.pos} へ動きました（隣接する陸でない）`)
    if (occupant(prev, after.pos) !== undefined) throw new Error(`${where}: ${unit} が占有されたマス ${after.pos} へ動きました`)
    expectTraffic(prev, curr, [after.pos], where)
    return { kind: "move", index, player, unit, from: before.pos, to: after.pos }
  }
  // 攻撃: HPが ATK だけ減った敵がちょうど1体（防御側）。
  const defenders = hpChanged.filter((id) => prev.units[id]?.owner !== player)
  if (defenders.length !== 1) throw new Error(`${where}: HPが減った敵が ${defenders.length} 体です`)
  const defender = /** @type {string} */ (defenders[0])
  const dBefore = /** @type {UnitView} */ (prev.units[defender])
  const dAfter = /** @type {UnitView} */ (curr.units[defender])
  if (!alive(dBefore) || dBefore.hp - dAfter.hp !== Math.min(ATK, dBefore.hp)) throw new Error(`${where}: 防御側 ${defender} のHPの減り方が攻撃と一致しません`)
  const killed = !alive(dAfter)
  const attackers = changed.filter((id) => id !== defender)
  if (attackers.length !== 1) throw new Error(`${where}: 攻撃側を1体に決められません`)
  const unit = /** @type {string} */ (attackers[0])
  const aBefore = /** @type {UnitView} */ (prev.units[unit])
  const aAfter = /** @type {UnitView} */ (curr.units[unit])
  if (aBefore.owner !== player || !alive(aBefore)) throw new Error(`${where}: 攻撃側 ${unit} が手番の勢力の生存部隊ではありません`)
  if (!isAdjacent(aBefore.pos, dBefore.pos)) throw new Error(`${where}: 攻撃側 ${unit} と防御側 ${defender} が隣接していません`)
  if (killed) {
    // 撃破: 攻撃側は無傷で防御側のマスへ進入し、そのマスの通行回数だけが +1。
    if (aAfter.hp !== aBefore.hp || aAfter.pos !== dBefore.pos) throw new Error(`${where}: 撃破したのに ${unit} が進入していません`)
    expectTraffic(prev, curr, [dBefore.pos], where)
  } else {
    // 不発: 防御側が反撃し、攻撃側は今いるマスに留まる（V3-Q2）。通行回数は変わらない。
    const counter = aBefore.hp - aAfter.hp
    const stayed = alive(aAfter) ? aAfter.pos === aBefore.pos : true
    if (counter !== Math.min(ATK, aBefore.hp) || !stayed || dAfter.pos !== dBefore.pos) throw new Error(`${where}: 不発の攻撃で ${unit} が反撃を受けて留まっていません`)
    expectTraffic(prev, curr, [], where)
  }
  return { kind: "attack", index, player, unit, defender, from: aBefore.pos, target: dBefore.pos, killed }
}

/**
 * 手番終了: 部隊は変わらず、領有は手番の勢力の生存部隊がいるマスだけが手番の勢力になる。
 * @param {TurnState} prev @param {TurnState} curr @param {number} index @returns {Transition}
 */
function classifyEnd(prev, curr, index) {
  const where = `状態${index}→${index + 1}`
  const player = prev.activePlayer
  for (const id of Object.keys(curr.units)) {
    const a = prev.units[id]
    const b = curr.units[id]
    if (a?.pos !== b?.pos || a?.hp !== b?.hp) throw new Error(`${where}: 手番終了で部隊 ${id} が変わりました`)
  }
  if (trafficDelta(prev, curr).length > 0) throw new Error(`${where}: 手番終了で通行回数が変わりました`)
  const stood = new Set(Object.values(prev.units).filter((u) => alive(u) && u.owner === player).map((u) => u.pos))
  for (const t of tileIds(curr)) {
    const expected = stood.has(t) && LAND.has(t) ? player : prev.tiles[t]?.owner
    if (curr.tiles[t]?.owner !== expected) throw new Error(`${where}: 手番終了後のマス${t}の領有が滞在部隊と一致しません`)
  }
  return { kind: "end", index, player }
}

/** 連続する状態どうしの差から、各ステップを分類する。 @param {Record<string, any>[]} states @returns {Transition[]} */
export function classifyTransitions(states) {
  const decoded = states.map(decodeState)
  return decoded.slice(1).map((curr, i) => {
    const prev = /** @type {TurnState} */ (decoded[i])
    if (prev.status === "Finished") return { kind: "stay", index: i, player: prev.activePlayer }
    const sameTurn = curr.status === "Playing" && curr.activePlayer === prev.activePlayer && curr.turn === prev.turn
    return sameTurn ? classifyAction(prev, curr, i) : classifyEnd(prev, curr, i)
  })
}

/**
 * 手番ごとに区切る。end は手番終了のステップ（なければ null）。
 * @param {Transition[]} transitions
 * @returns {{ player: string, start: number, actions: Transition[], end: Transition | null }[]}
 */
function segments(transitions) {
  /** @typedef {{ player: string, start: number, actions: Transition[], end: Transition | null }} Segment */
  /** @type {Segment[]} */
  const out = []
  /** @type {Segment | null} */
  let current = null
  for (const t of transitions) {
    if (t.kind === "stay") { current = null; continue }
    if (current === null) { current = { player: t.player, start: t.index, actions: [], end: null }; out.push(current) }
    if (t.kind === "end") { current.end = t; current = null } else current.actions.push(t)
  }
  return out
}

/** @param {{ actions: Transition[] }} seg @param {string} unit */
const actionsOf = (seg, unit) => seg.actions.filter((a) => (a.kind === "move" || a.kind === "attack") && a.unit === unit)

/** 決着後に変わってはならない、観測できる状態のすべて。 @param {TurnState} s */
const observable = (s) => JSON.stringify([s.turn, s.activePlayer, s.phase, s.remainingSlots, s.status, s.winner, s.units, s.tiles])

/** @type {Record<string, (ctx: { states: TurnState[], transitions: Transition[] }) => boolean>} */
const WITNESSES = {
  // 1歩移動で止めて手番終了し、到着マス（もとは自領でない）を領有した。
  "W-01": ({ states, transitions }) => segments(transitions).some((seg) => seg.end !== null && Object.keys(states[0]?.units ?? {}).some((unit) => {
    const acts = actionsOf(seg, unit)
    const [m] = acts
    if (acts.length !== 1 || m?.kind !== "move") return false
    const startOwner = states[seg.start]?.tiles[m.to]?.owner
    const after = /** @type {TurnState} */ (states[/** @type {Transition} */ (seg.end).index + 1])
    return startOwner !== seg.player && after.units[unit]?.pos === m.to && after.tiles[m.to]?.owner === seg.player
  })),
  // 2歩移動して手番終了し、途中の中立マスは中立のまま（通行+1）、到着マスだけを領有した。
  "W-02": ({ states, transitions }) => segments(transitions).some((seg) => seg.end !== null && Object.keys(states[0]?.units ?? {}).some((unit) => {
    const acts = actionsOf(seg, unit)
    const [first, second] = acts
    if (acts.length !== 2 || first?.kind !== "move" || second?.kind !== "move" || first.to !== second.from) return false
    const mid = first.to
    const endIndex = /** @type {Transition} */ (seg.end).index + 1
    const after = /** @type {TurnState} */ (states[endIndex])
    const midNeutral = states.slice(seg.start, endIndex + 1).every((s) => s.tiles[mid]?.owner === null)
    const midTraffic = /** @type {number} */ (states[first.index + 1]?.tiles[mid]?.traffic) === /** @type {number} */ (states[first.index]?.tiles[mid]?.traffic) + 1
    return midNeutral && midTraffic && after.units[unit]?.pos === second.to && after.tiles[second.to]?.owner === seg.player
  })),
  // 1手番の中で、同じ勢力の別々の2部隊が実際に位置を変えた（行動枠2）。
  "W-03": ({ transitions }) => segments(transitions).some((seg) =>
    new Set(seg.actions.filter((a) => a.kind === "move").map((a) => /** @type {any} */ (a).unit)).size >= 2),
  // 1歩移動の後、2歩目に敵を攻撃して撃破できず、1歩目のマスに留まった（1歩目+1、攻撃先+0）。
  "W-04": ({ states, transitions }) => segments(transitions).some((seg) => Object.keys(states[0]?.units ?? {}).some((unit) => {
    const acts = actionsOf(seg, unit)
    return acts.some((a, i) => {
      const prevAct = acts[i - 1]
      if (a.kind !== "attack" || a.killed || prevAct?.kind !== "move" || prevAct.to !== a.from || i !== 1) return false
      const before = /** @type {TurnState} */ (states[a.index])
      const after = /** @type {TurnState} */ (states[a.index + 1])
      return after.units[unit]?.pos === prevAct.to && alive(after.units[a.defender]) &&
        after.tiles[a.target]?.traffic === before.tiles[a.target]?.traffic &&
        states[prevAct.index + 1]?.tiles[prevAct.to]?.traffic === /** @type {number} */ (states[prevAct.index]?.tiles[prevAct.to]?.traffic) + 1
    })
  })),
  // 近接攻撃で敵を撃破して進入し、手番終了時に進入先を領有した。
  "W-05": ({ states, transitions }) => segments(transitions).some((seg) => seg.end !== null && seg.actions.some((a) => {
    if (a.kind !== "attack" || !a.killed) return false
    const after = /** @type {TurnState} */ (states[/** @type {Transition} */ (seg.end).index + 1])
    return states[seg.start]?.tiles[a.target]?.owner !== seg.player && after.units[a.unit]?.pos === a.target &&
      after.tiles[a.target]?.owner === seg.player
  })),
  // 空の敵首都を1歩目で通過し、2歩目で別のマスへ抜けて手番終了しても、決着せず首都も領有しない。
  "W-06": ({ states, transitions }) => segments(transitions).some((seg) => seg.end !== null && Object.keys(states[0]?.units ?? {}).some((unit) => {
    const cap = /** @type {number} */ (CAPITALS[opponent(seg.player)])
    const acts = actionsOf(seg, unit)
    const passed = acts.some((a, i) => {
      const next = acts[i + 1]
      return a.kind === "move" && a.to === cap && next?.kind === "move" && next.from === cap && next.to !== cap
    })
    const after = /** @type {TurnState} */ (states[/** @type {Transition} */ (seg.end).index + 1])
    return passed && after.status === "Playing" && after.winner === "NoWinner" && after.tiles[cap]?.owner !== seg.player &&
      occupant(after, cap) === undefined
  })),
  // 敵首都に留まって手番終了し首都陥落で決着した後、さらに1ステップ以上進めても観測項目がすべて変わらない。
  "W-07": ({ states, transitions }) => {
    const f = states.findIndex((s) => s.status === "Finished")
    if (f <= 0 || transitions[f - 1]?.kind !== "end") return false
    const decided = /** @type {TurnState} */ (states[f])
    const player = transitions[f - 1]?.player ?? ""
    const cap = /** @type {number} */ (CAPITALS[opponent(player)])
    const holder = occupant(decided, cap)
    const later = states.slice(f + 1)
    return decided.winner === (player === "A" ? "WinnerA" : "WinnerB") && decided.phase === "GameOver" && decided.remainingSlots === 0 &&
      holder !== undefined && decided.units[holder]?.owner === player && decided.tiles[cap]?.owner === player &&
      states[f - 1]?.tiles[cap]?.owner !== player &&
      later.length > 0 && later.every((s) => observable(s) === observable(decided))
  },
  // 同じマスへの2回目の進入で通行回数が閾値に達し、道路フラグが立った。
  "W-08": ({ states, transitions }) => transitions.some((t, i) => {
    const entered = t.kind === "move" ? t.to : t.kind === "attack" && t.killed ? t.target : undefined
    if (entered === undefined) return false
    const before = states[t.index]?.tiles[entered]
    const after = states[t.index + 1]?.tiles[entered]
    const entries = transitions.slice(0, i + 1).filter((u) =>
      (u.kind === "move" && u.to === entered) || (u.kind === "attack" && u.killed && u.target === entered)).length
    return before?.hasRoad === false && after?.hasRoad === true && after.traffic === ROAD_THRESHOLD && entries === ROAD_THRESHOLD &&
      states[0]?.tiles[entered]?.traffic === 0
  }),
}

/**
 * 反例でWitnessの事象が起きていなければ例外にする。成功時は状態列の説明を返す。
 * @param {string} name @param {Record<string, any>[]} states
 */
export function checkTurnWitness(name, states) {
  const check = WITNESSES[name]
  if (!check) throw new Error(`${name} は定義されていません`)
  if (states.length === 0) throw new Error("状態がありません")
  const transitions = classifyTransitions(states)
  if (!check({ states: states.map(decodeState), transitions })) throw new Error(`${name} の事象が反例の状態遷移で確認できません`)
  return describeTurnTrace(states)
}

/** @type {Record<Transition["kind"], string>} */
const KIND_LABEL = { move: "移動", attack: "攻撃", end: "手番終了", stay: "決着後" }

/** 状態列で起きたことを1行で書く。 @param {Record<string, any>[]} states */
export function describeTurnTrace(states) {
  const last = decodeState(/** @type {Record<string, any>} */ (states.at(-1)))
  const steps = classifyTransitions(states).map((t) => {
    if (t.kind === "move") return `${KIND_LABEL.move} ${t.unit} ${t.from}→${t.to}`
    if (t.kind === "attack") return `${KIND_LABEL.attack} ${t.unit}@${t.from}→${t.target}${t.killed ? "（撃破・進入）" : "（不発）"}`
    return `${KIND_LABEL[t.kind]}(${t.player})`
  })
  return `反例${states.length}状態、T${last.turn} ${last.status}/${last.winner}、${steps.join(" / ") || "遷移なし"}`
}
