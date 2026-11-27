// v0.3（逐次ターン・ヘクス）F1 の Witness 反例ITFを、Quintの式を使わずに確かめる。
//
// 生 ITF の整数・集合・map・列挙・Option の表現を正規化の前に厳格に検査し（重複キー・異型キー・未知タグを拒否）、
// 各状態を部隊8項目・タイル3項目まで欠けなくデコードし、盤面・部隊のキー集合と状態の整合（枠・MP・訪問履歴・
// 撃破後の位置など）を確かめる。連続する状態 states[i] → states[i+1] は、states[i] から規則どおりに作れる
// 次の状態（移動・攻撃・手番終了、決着後は無変化）を列挙し、観測8変数が完全に一致する操作がちょうど1つのときだけ
// その操作として分類する。その列から事象が実際に起きたかを判定する。完全な Witness（checkTurnWitness）では、
// 先頭状態が formal/f1_turn_movement.qnt の init と一致することも求める（部分列の classifyTransitions は求めない）。
// モデルの検査用の補助変数（lastAction・frozen・postFinishSteps）は判定に使わない。
//
// 盤面は formal/f1_turn_types.qnt の BOARD_2X4_HEX（odd-r、2行×4列）、ターン上限は
// formal/witnesses/f1_turn_witnesses.qnt と f1_turn_movement の MAX_TURNS = 2 に固定する。

/**
 * @typedef {{ owner: string, pos: number, hp: number, mp: number, actedThisTurn: boolean, hasMovedThisTurn: boolean,
 *   visitedThisTurn: number[], stationedAtTurnStart: number }} UnitView
 */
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
const SLOTS_PER_TURN = 2
const MOVE_LIMIT = 2
const MAX_TURNS = 2
const OFF_BOARD = -1
/** @type {Record<string, number>} */
const CAPITALS = { A: 3, B: 4 }
const TILE_IDS = [0, 1, 2, 3, 4, 5, 6, 7]
const LAND = new Set([1, 2, 3, 4, 5, 6])
const UNIT_IDS = ["A0", "A1", "B0", "B1"]
const UNIT_FIELDS = ["actedThisTurn", "hasMovedThisTurn", "hp", "mp", "owner", "pos", "stationedAtTurnStart", "visitedThisTurn"]
const TILE_FIELDS = ["hasRoad", "owner", "traffic"]
const EDGES = [[0, 1], [1, 2], [2, 3], [4, 5], [5, 6], [6, 7], [0, 4], [1, 4], [1, 5], [2, 5], [2, 6], [3, 6], [3, 7]]
/** @param {number} a @param {number} b */
const isAdjacent = (a, b) => EDGES.some(([x, y]) => (x === a && y === b) || (x === b && y === a))
/** @param {string} p */
const opponent = (p) => (p === "A" ? "B" : "A")
/** @param {string} id */
const playerOf = (id) => id.slice(0, 1)

export const TURN_WITNESS_NAMES = ["W-01", "W-02", "W-03", "W-04", "W-05", "W-06", "W-07", "W-08"]

// ---- 生 ITF の厳格デコード（V3-A01-R1-M01） ----
// 正規化（キーの文字列化・Object.fromEntries）の前に、許可した ITF 表現だけを受け入れる。
// 整数は { "#bigint": "<10進整数>" } だけ、集合は { "#set": [...] } で要素の型が合い重複がないもの、
// map は { "#map": [[キー, 値], ...] } でキーの型が合い重複がないもの、列挙・Option は余分なキーのないタグだけを許す。

const INTEGER = /^-?\d+$/
const PHASES = ["PlayerTurn", "GameOver"]
const STATUSES = ["Playing", "Finished"]
const WINNERS = ["NoWinner", "WinnerA", "WinnerB", "Draw", "TimeUp"]
const PLAYERS = ["A", "B"]

/** @param {unknown} raw @returns {raw is Record<string, unknown>} */
const isPlainObject = (raw) => raw !== null && typeof raw === "object" && !Array.isArray(raw)

/** 余分なキーのないオブジェクトか。 @param {unknown} raw @param {string[]} keys @param {string} where @returns {Record<string, any>} */
function exactObject(raw, keys, where) {
  if (!isPlainObject(raw)) throw new Error(`${where} がオブジェクトではありません: ${JSON.stringify(raw)}`)
  expectKeys(raw, keys, where)
  return raw
}

/** ITF の整数 { "#bigint": "<10進整数>" }（安全な整数の範囲）だけを許す。 @param {unknown} raw @param {string} where */
function itfInt(raw, where) {
  const text = exactObject(raw, ["#bigint"], where)["#bigint"]
  if (typeof text !== "string" || !INTEGER.test(text)) throw new Error(`${where} の #bigint が10進整数の文字列ではありません: ${JSON.stringify(text)}`)
  const value = Number(text)
  if (!Number.isSafeInteger(value)) throw new Error(`${where} の #bigint が安全な整数の範囲外です: ${text}`)
  return value
}

/** @param {unknown} raw @param {string} where */
function itfStr(raw, where) {
  if (typeof raw !== "string") throw new Error(`${where} が文字列ではありません: ${JSON.stringify(raw)}`)
  return raw
}

/** @param {unknown} raw @param {string} where */
function itfBool(raw, where) {
  if (typeof raw !== "boolean") throw new Error(`${where} が真偽値ではありません: ${JSON.stringify(raw)}`)
  return raw
}

/** 空の組。Quint は { "#tup": [] }、Apalache は { tag: "UNIT" } と書く（tests/mbt/itf-parser.ts と同じ）。 @param {unknown} raw @param {string} where */
function itfUnit(raw, where) {
  if (isPlainObject(raw) && "#tup" in raw) {
    const items = exactObject(raw, ["#tup"], where)["#tup"]
    if (Array.isArray(items) && items.length === 0) return
  } else if (isPlainObject(raw) && "tag" in raw && exactObject(raw, ["tag"], where)["tag"] === "UNIT") {
    return
  }
  throw new Error(`${where} が空の組ではありません: ${JSON.stringify(raw)}`)
}

/** { tag, value } だけのタグ。 @param {unknown} raw @param {string} where @returns {{ tag: string, value: unknown }} */
function itfTagged(raw, where) {
  const { tag, value } = exactObject(raw, ["tag", "value"], where)
  return { tag: itfStr(tag, `${where}.tag`), value }
}

/** 引数なしの列挙値。許可したタグだけを受け入れる。 @param {unknown} raw @param {string[]} allowed @param {string} where */
function itfEnum(raw, allowed, where) {
  const { tag, value } = itfTagged(raw, where)
  if (!allowed.includes(tag)) throw new Error(`${where} のタグ ${tag} が ${allowed.join(" / ")} のいずれでもありません`)
  itfUnit(value, `${where}.value`)
  return tag
}

/** タイルの領有 Option: None（空の組）か Some(勢力)。 @param {unknown} raw @param {string} where @returns {string | null} */
function itfOwner(raw, where) {
  const { tag, value } = itfTagged(raw, where)
  if (tag === "None") { itfUnit(value, `${where}.value`); return null }
  if (tag === "Some") {
    const player = itfStr(value, `${where}.value`)
    if (!PLAYERS.includes(player)) throw new Error(`${where}.value の勢力 ${player} が A / B ではありません`)
    return player
  }
  throw new Error(`${where} のタグ ${tag} が None / Some ではありません`)
}

/** 集合。要素を decodeItem で読み、重複を拒否する。 @template T @param {unknown} raw @param {(item: unknown, where: string) => T} decodeItem @param {string} where @returns {T[]} */
function itfSet(raw, decodeItem, where) {
  const items = exactObject(raw, ["#set"], where)["#set"]
  if (!Array.isArray(items)) throw new Error(`${where} の #set が配列ではありません`)
  const values = items.map((item, i) => decodeItem(item, `${where}[${i}]`))
  if (new Set(values.map((v) => JSON.stringify(v))).size !== values.length) throw new Error(`${where} の #set に重複した要素があります`)
  return values
}

/**
 * map。キーを decodeKey で読み、重複キーを正規化（上書き）の前に拒否する。値は生のまま返す。
 * @param {unknown} raw @param {(key: unknown, where: string) => string | number} decodeKey @param {string} where @returns {Record<string, unknown>}
 */
function itfMap(raw, decodeKey, where) {
  const entries = exactObject(raw, ["#map"], where)["#map"]
  if (!Array.isArray(entries)) throw new Error(`${where} の #map が配列ではありません`)
  /** @type {Map<string, unknown>} */
  const out = new Map()
  entries.forEach((entry, i) => {
    if (!Array.isArray(entry) || entry.length !== 2) throw new Error(`${where}[${i}] がキーと値の2要素ではありません`)
    const key = String(decodeKey(entry[0], `${where}[${i}] のキー`))
    if (out.has(key)) throw new Error(`${where} のキー ${key} が重複しています`)
    out.set(key, entry[1])
  })
  return Object.fromEntries(out)
}

/** 状態から変数を名前（または接頭辞つきの末尾名）でちょうど1つ引く。 @param {Record<string, any>} state @param {string} name @returns {unknown} */
function variable(state, name) {
  const keys = Object.keys(state).filter((candidate) => candidate === name || candidate.endsWith(`::${name}`))
  if (keys.length === 0) throw new Error(`変数 ${name} がありません`)
  if (keys.length > 1) throw new Error(`変数 ${name} が複数あります: ${keys.join(", ")}`)
  return state[/** @type {string} */ (keys[0])]
}

/** @template T, U @param {Record<string, T>} record @param {(value: T, key: string) => U} fn @returns {Record<string, U>} */
const mapValues = (record, fn) => Object.fromEntries(Object.entries(record).map(([key, value]) => [key, fn(value, key)]))

/** @param {unknown} value @param {string[]} expected @param {string} where */
function expectKeys(value, expected, where) {
  if (value === null || typeof value !== "object") throw new Error(`${where} が record / map ではありません`)
  const keys = Object.keys(value).sort()
  const want = [...expected].sort()
  if (JSON.stringify(keys) !== JSON.stringify(want)) throw new Error(`${where} のキー ${JSON.stringify(keys)} が ${JSON.stringify(want)} と一致しません`)
}

/** 部隊8項目・タイル3項目を欠けなく読む。キー集合・表現が盤面・部隊一覧・ITF の型と違えば例外。 @param {Record<string, any>} state @returns {TurnState} */
function decodeState(state) {
  // 部隊のキーは ITF の文字列、タイルのキーは ITF の整数だけを許す（異型キーで同名に化けるのを防ぐ）。
  const units = itfMap(variable(state, "units"), itfStr, "units")
  const tiles = itfMap(variable(state, "tiles"), itfInt, "tiles")
  expectKeys(units, UNIT_IDS, "units")
  expectKeys(tiles, TILE_IDS.map(String), "tiles")
  return {
    turn: itfInt(variable(state, "turn"), "turn"),
    activePlayer: itfStr(variable(state, "activePlayer"), "activePlayer"),
    phase: itfEnum(variable(state, "phase"), PHASES, "phase"),
    remainingSlots: itfInt(variable(state, "remainingSlots"), "remainingSlots"),
    status: itfEnum(variable(state, "status"), STATUSES, "status"),
    winner: itfEnum(variable(state, "winner"), WINNERS, "winner"),
    units: mapValues(units, (raw, id) => {
      const at = `units.${id}`
      const u = exactObject(raw, UNIT_FIELDS, at)
      return {
        owner: itfStr(u.owner, `${at}.owner`), pos: itfInt(u.pos, `${at}.pos`), hp: itfInt(u.hp, `${at}.hp`), mp: itfInt(u.mp, `${at}.mp`),
        actedThisTurn: itfBool(u.actedThisTurn, `${at}.actedThisTurn`), hasMovedThisTurn: itfBool(u.hasMovedThisTurn, `${at}.hasMovedThisTurn`),
        visitedThisTurn: itfSet(u.visitedThisTurn, itfInt, `${at}.visitedThisTurn`).sort((a, b) => a - b),
        stationedAtTurnStart: itfInt(u.stationedAtTurnStart, `${at}.stationedAtTurnStart`),
      }
    }),
    tiles: mapValues(tiles, (raw, id) => {
      const at = `tiles.${id}`
      const t = exactObject(raw, TILE_FIELDS, at)
      return { owner: itfOwner(t.owner, `${at}.owner`), traffic: itfInt(t.traffic, `${at}.traffic`), hasRoad: itfBool(t.hasRoad, `${at}.hasRoad`) }
    }),
  }
}

/** @param {UnitView | undefined} u */
const alive = (u) => u !== undefined && u.hp > 0

/** @param {TurnState} s @param {number} t */
const occupant = (s, t) => Object.keys(s.units).find((id) => alive(s.units[id]) && s.units[id]?.pos === t)

/**
 * 1つの状態だけで分かる整合。到達可能な状態はすべて満たす（formal/f1_turn_movement.qnt の P-01・P-02・P-06・P-10・P-11・invHpRange に対応）。
 * @param {TurnState} s @param {number} index
 */
function validateState(s, index) {
  const where = `状態${index}`
  /** @param {boolean} cond @param {string} message */
  const need = (cond, message) => { if (!cond) throw new Error(`${where}: ${message}`) }
  need(["A", "B"].includes(s.activePlayer), `activePlayer ${s.activePlayer} が A / B ではありません`)
  need(1 <= s.turn && s.turn <= MAX_TURNS, `turn ${s.turn} が 1〜${MAX_TURNS} の外です`)
  const playing = s.status === "Playing"
  need(playing ? s.phase === "PlayerTurn" && s.winner === "NoWinner" : s.status === "Finished" && s.phase === "GameOver" && s.winner !== "NoWinner",
    `status ${s.status}・phase ${s.phase}・winner ${s.winner} が整合しません`)
  need(0 <= s.remainingSlots && s.remainingSlots <= SLOTS_PER_TURN && (playing || s.remainingSlots === 0), `remainingSlots ${s.remainingSlots} が範囲外です`)
  for (const id of UNIT_IDS) {
    const u = /** @type {UnitView} */ (s.units[id])
    const at = `units.${id}`
    need(u.owner === playerOf(id), `${at}.owner が ${playerOf(id)} ではありません`)
    if (!alive(u)) {
      need(u.hp === 0 && u.pos === OFF_BOARD && u.mp === 0 && !u.actedThisTurn && !u.hasMovedThisTurn && u.visitedThisTurn.length === 0 &&
        u.stationedAtTurnStart === OFF_BOARD, `撃破された ${id} が盤外（pos ${OFF_BOARD}）の最小値になっていません`)
      continue
    }
    need([2, 4].includes(u.hp) && LAND.has(u.pos), `${at} の hp ${u.hp} / pos ${u.pos} が範囲外です`)
    need(occupant(s, u.pos) === id, `${at} のマス ${u.pos} に別の生存部隊がいます`)
    if (!playing || u.owner !== s.activePlayer) {
      need(u.mp === 0 && !u.actedThisTurn && !u.hasMovedThisTurn && u.visitedThisTurn.length === 0, `手番外の ${id} の手番中の項目が最小値ではありません`)
    } else {
      need(0 <= u.mp && u.mp <= MOVE_LIMIT, `${at}.mp ${u.mp} が 0〜${MOVE_LIMIT} の外です`)
      need(u.actedThisTurn === (u.mp < MOVE_LIMIT), `${at} の actedThisTurn と mp が整合しません`)
      need(u.hasMovedThisTurn === (u.pos !== u.stationedAtTurnStart), `${at} の hasMovedThisTurn と手番開始位置が整合しません`)
      need(u.visitedThisTurn.includes(u.pos) && u.visitedThisTurn.includes(u.stationedAtTurnStart), `${at}.visitedThisTurn が現在地・開始位置を含みません`)
      need(u.visitedThisTurn.length + u.mp <= 1 + MOVE_LIMIT, `${at} の訪問数と mp が整合しません`)
    }
  }
  if (playing) {
    const acted = UNIT_IDS.filter((id) => s.units[id]?.owner === s.activePlayer && s.units[id]?.actedThisTurn).length
    need(acted <= SLOTS_PER_TURN - s.remainingSlots, `行動済み ${acted} 体に対して remainingSlots ${s.remainingSlots} が多すぎます`)
  }
  for (const t of TILE_IDS) {
    const tile = /** @type {TileView} */ (s.tiles[t])
    need(tile.traffic >= 0 && tile.hasRoad === tile.traffic >= ROAD_THRESHOLD, `マス${t} の通行回数と道路フラグが整合しません`)
    need(LAND.has(t) || (tile.owner === null && tile.traffic === 0), `海のマス${t} が中立・通行0ではありません`)
  }
}

/** @param {TurnState} s @returns {TurnState} */
const copyState = (s) => structuredClone(s)

/** @param {UnitView} u @returns {UnitView} */
const removed = (u) => ({ ...u, pos: OFF_BOARD, hp: 0, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [], stationedAtTurnStart: OFF_BOARD })
/** @param {UnitView} u @returns {UnitView} */
const restUnit = (u) => (alive(u) ? { ...u, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [] } : u)
/** @param {UnitView} u @returns {UnitView} */
const startUnit = (u) => (alive(u) ? { ...u, mp: MOVE_LIMIT, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [u.pos], stationedAtTurnStart: u.pos } : u)
/** @param {number[]} visited @param {number} t */
const visit = (visited, t) => [...new Set([...visited, t])].sort((a, b) => a - b)

/** 進入したマスの通行回数を +1 し、道路フラグを通行回数から決める。 @param {TurnState} s @param {number} t */
function enter(s, t) {
  const tile = /** @type {TileView} */ (s.tiles[t])
  tile.traffic += 1
  tile.hasRoad = tile.traffic >= ROAD_THRESHOLD
}

/** 手番の勢力の生存部隊で、MPが残り、初めて行動するなら行動枠が残っている（V3-04・V3-Q1）。 @param {TurnState} s @param {string} id */
function canCommand(s, id) {
  const u = /** @type {UnitView} */ (s.units[id])
  return u.owner === s.activePlayer && alive(u) && u.mp >= 1 && (u.actedThisTurn || s.remainingSlots >= 1)
}

/** 行動枠を最初の行動のときだけ1つ消費する（V3-Q1）。 @param {TurnState} prev @param {TurnState} next @param {string} id */
function consumeSlot(prev, next, id) {
  if (!prev.units[id]?.actedThisTurn) next.remainingSlots -= 1
}

/**
 * 手番中の合法な操作（移動・攻撃）と、その結果の状態をすべて作る。
 * @param {TurnState} prev @param {number} index @returns {{ transition: Transition, next: TurnState }[]}
 */
function inTurnSuccessors(prev, index) {
  /** @type {{ transition: Transition, next: TurnState }[]} */
  const out = []
  const player = prev.activePlayer
  for (const id of UNIT_IDS.filter((unit) => canCommand(prev, unit))) {
    const u = /** @type {UnitView} */ (prev.units[id])
    for (const to of TILE_IDS.filter((t) => isAdjacent(u.pos, t))) {
      const enemy = UNIT_IDS.find((d) => playerOf(d) !== player && alive(prev.units[d]) && prev.units[d]?.pos === to)
      if (enemy === undefined) {
        // 移動: 隣接する陸・非占有・この手番で未訪問のマス（V3-Q3）。到着マスの通行だけ +1、領有は変えない（V3-05）。
        if (!LAND.has(to) || occupant(prev, to) !== undefined || u.visitedThisTurn.includes(to)) continue
        const next = copyState(prev)
        consumeSlot(prev, next, id)
        next.units[id] = { ...u, pos: to, mp: u.mp - 1, actedThisTurn: true, hasMovedThisTurn: true, visitedThisTurn: visit(u.visitedThisTurn, to) }
        enter(next, to)
        out.push({ transition: { kind: "move", index, player, unit: id, from: u.pos, to }, next })
        continue
      }
      // 攻撃（#2・V3-Q2）: 先制 ATK。防御側が生き残れば反撃 ATK、攻撃側は今のマスに留まり MP0。撃破したときだけ進入する。
      const d = /** @type {UnitView} */ (prev.units[enemy])
      const killed = d.hp <= ATK
      const next = copyState(prev)
      consumeSlot(prev, next, id)
      if (killed) {
        next.units[enemy] = removed(d)
        next.units[id] = { ...u, pos: to, mp: 0, actedThisTurn: true, hasMovedThisTurn: true, visitedThisTurn: visit(u.visitedThisTurn, to) }
        enter(next, to)
      } else {
        next.units[enemy] = { ...d, hp: d.hp - ATK }
        next.units[id] = u.hp - ATK <= 0 ? removed(u) : { ...u, hp: u.hp - ATK, mp: 0, actedThisTurn: true }
      }
      out.push({ transition: { kind: "attack", index, player, unit: id, defender: enemy, from: u.pos, target: to, killed }, next })
    }
  }
  return out
}

/**
 * 手番終了の結果: 滞在マスの領有確定 → 首都による決着（両首都陥落は引き分け）→ 時間切れ（D-12）→ 相手の手番開始。
 * @param {TurnState} prev @returns {TurnState}
 */
function endSuccessor(prev) {
  const p = prev.activePlayer
  const next = copyState(prev)
  for (const u of Object.values(prev.units)) if (alive(u) && u.owner === p && LAND.has(u.pos)) /** @type {TileView} */ (next.tiles[u.pos]).owner = p
  const aFell = next.tiles[/** @type {number} */ (CAPITALS["A"])]?.owner === "B"
  const bFell = next.tiles[/** @type {number} */ (CAPITALS["B"])]?.owner === "A"
  const decided = aFell && bFell ? "Draw" : bFell ? "WinnerA" : aFell ? "WinnerB" : "NoWinner"
  const timeUp = decided === "NoWinner" && p === "B" && prev.turn >= MAX_TURNS
  if (decided !== "NoWinner" || timeUp) {
    return { ...next, phase: "GameOver", remainingSlots: 0, status: "Finished", winner: timeUp ? "TimeUp" : decided, units: mapValues(prev.units, restUnit) }
  }
  const nextPlayer = opponent(p)
  return {
    ...next, turn: p === "B" ? prev.turn + 1 : prev.turn, activePlayer: nextPlayer, remainingSlots: SLOTS_PER_TURN,
    units: mapValues(prev.units, (u) => (u.owner === nextPlayer ? startUnit(u) : restUnit(u))),
  }
}

/** 決着後に変わってはならない、観測できる状態のすべて（部隊8項目・タイル3項目を含む）。 @param {TurnState} s */
const observable = (s) => JSON.stringify([s.turn, s.activePlayer, s.phase, s.remainingSlots, s.status, s.winner,
  UNIT_IDS.map((id) => { const u = /** @type {UnitView} */ (s.units[id]); return UNIT_FIELDS.map((f) => /** @type {any} */ (u)[f]) }),
  TILE_IDS.map((t) => { const tile = /** @type {TileView} */ (s.tiles[t]); return [tile.owner, tile.traffic, tile.hasRoad] })])

/** 2つの状態の違う項目のパス（診断用）。 @param {TurnState} a @param {TurnState} b */
function differences(a, b) {
  const scalars = /** @type {const} */ (["turn", "activePlayer", "phase", "remainingSlots", "status", "winner"])
  return [
    ...scalars.filter((key) => a[key] !== b[key]),
    ...UNIT_IDS.flatMap((id) => UNIT_FIELDS.filter((f) => JSON.stringify(/** @type {any} */ (a.units[id])[f]) !== JSON.stringify(/** @type {any} */ (b.units[id])[f])).map((f) => `units.${id}.${f}`)),
    ...TILE_IDS.flatMap((t) => TILE_FIELDS.filter((f) => /** @type {any} */ (a.tiles[t])[f] !== /** @type {any} */ (b.tiles[t])[f]).map((f) => `tiles.${t}.${f}`)),
  ]
}

/** 候補のうち curr と完全一致するものがちょうど1つならそれを返す。 @param {{ transition: Transition, next: TurnState }[]} candidates @param {TurnState} curr @param {string} where @param {string} label */
function pickExact(candidates, curr, where, label) {
  const target = observable(curr)
  const hits = candidates.filter(({ next }) => observable(next) === target)
  if (hits.length === 1) return /** @type {Transition} */ (hits[0]?.transition)
  if (hits.length > 1) throw new Error(`${where}: ${label}として一致する操作が ${hits.length} 個あり、決められません`)
  const nearest = candidates.map(({ transition, next }) => ({ transition, diff: differences(next, curr) })).sort((x, y) => x.diff.length - y.diff.length)[0]
  const hint = nearest === undefined ? "合法な操作がありません" : `最も近い ${JSON.stringify(nearest.transition)} とも ${nearest.diff.join(", ")} が違います`
  throw new Error(`${where}: 規則どおりの${label}で説明できません（${hint}）`)
}

/**
 * 手番中の1ステップ（移動か攻撃）を、合法な操作の結果との完全一致で決める。
 * @param {TurnState} prev @param {TurnState} curr @param {number} index @returns {Transition}
 */
function classifyAction(prev, curr, index) {
  return pickExact(inTurnSuccessors(prev, index), curr, `状態${index}→${index + 1}`, "移動・攻撃")
}

/**
 * 手番終了: 規則どおりの手番終了の結果（領有・決着・ターン・手番の交替・部隊の開始/休止）と完全一致する。
 * @param {TurnState} prev @param {TurnState} curr @param {number} index @returns {Transition}
 */
function classifyEnd(prev, curr, index) {
  return pickExact([{ transition: { kind: "end", index, player: prev.activePlayer }, next: endSuccessor(prev) }], curr, `状態${index}→${index + 1}`, "手番終了")
}

/** formal/f1_turn_types.qnt の BOARD_2X4_HEX の初期配置と初期領有。 */
const PLACEMENT = { A0: 3, A1: 2, B0: 4, B1: 5 }
/** @type {Record<number, string | null>} */
const TERRITORY = { 0: null, 1: null, 2: "A", 3: "A", 4: "B", 5: "B", 6: null, 7: null }
const INITIAL_HP = 4

/**
 * formal/f1_turn_movement.qnt の init（initialUnits・initialTiles）と同じ状態。先手 A の部隊だけが手番開始済み。
 * @returns {TurnState}
 */
function initialState() {
  /** @type {Record<string, UnitView>} */
  const units = Object.fromEntries(UNIT_IDS.map((id) => {
    const pos = /** @type {number} */ (PLACEMENT[/** @type {keyof typeof PLACEMENT} */ (id)])
    /** @type {UnitView} */
    const resting = { owner: playerOf(id), pos, hp: INITIAL_HP, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [], stationedAtTurnStart: pos }
    return [id, playerOf(id) === "A" ? startUnit(resting) : resting]
  }))
  return {
    turn: 1, activePlayer: "A", phase: "PlayerTurn", remainingSlots: SLOTS_PER_TURN, status: "Playing", winner: "NoWinner", units,
    tiles: Object.fromEntries(TILE_IDS.map((t) => [t, { owner: TERRITORY[t] ?? null, traffic: 0, hasRoad: false }])),
  }
}

/** 完全な Witness の先頭状態が F1 の init と観測項目のすべてで一致する（V3-A01-R1-M01）。 @param {TurnState} first */
function validateInitial(first) {
  const want = initialState()
  if (observable(first) !== observable(want)) throw new Error(`状態0が F1 の初期状態と一致しません（${differences(first, want).join(", ")}）`)
}

/** @param {Record<string, any>[]} states @returns {TurnState[]} */
function decodeAll(states) {
  const decoded = states.map(decodeState)
  decoded.forEach(validateState)
  return decoded
}

/** 連続する状態どうしの差から、各ステップを分類する。 @param {Record<string, any>[]} states @returns {Transition[]} */
export function classifyTransitions(states) {
  return classifyDecoded(decodeAll(states))
}

/** @param {TurnState[]} decoded @returns {Transition[]} */
function classifyDecoded(decoded) {
  return decoded.slice(1).map((curr, i) => {
    const prev = /** @type {TurnState} */ (decoded[i])
    if (prev.status === "Finished") {
      // 決着後（P-11）: 観測項目は部隊8項目・タイル3項目まで1つも変わらない。
      return pickExact([{ transition: { kind: "stay", index: i, player: prev.activePlayer }, next: prev }], curr, `状態${i}→${i + 1}`, "決着後の無変化")
    }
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
  // 2歩移動して手番終了し、途中の中立マスは中立のまま（通行+1）、もとは自領でない到着マスだけを領有した。
  "W-02": ({ states, transitions }) => segments(transitions).some((seg) => seg.end !== null && Object.keys(states[0]?.units ?? {}).some((unit) => {
    const acts = actionsOf(seg, unit)
    const [first, second] = acts
    if (acts.length !== 2 || first?.kind !== "move" || second?.kind !== "move" || first.to !== second.from) return false
    const mid = first.to
    const endIndex = /** @type {Transition} */ (seg.end).index + 1
    const after = /** @type {TurnState} */ (states[endIndex])
    const midNeutral = states.slice(seg.start, endIndex + 1).every((s) => s.tiles[mid]?.owner === null)
    const midTraffic = /** @type {number} */ (states[first.index + 1]?.tiles[mid]?.traffic) === /** @type {number} */ (states[first.index]?.tiles[mid]?.traffic) + 1
    // 2歩目の到着マスは移動前に手番の勢力の領有ではなく、手番終了で手番の勢力の領有に変わった（Sol Minor 2）。
    const arrivalBefore = states[second.index]?.tiles[second.to]?.owner
    return midNeutral && midTraffic && after.units[unit]?.pos === second.to && arrivalBefore !== seg.player &&
      after.tiles[second.to]?.owner === seg.player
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
  const decoded = decodeAll(states)
  validateInitial(/** @type {TurnState} */ (decoded[0]))
  const transitions = classifyDecoded(decoded)
  if (!check({ states: decoded, transitions })) throw new Error(`${name} の事象が反例の状態遷移で確認できません`)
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
