// TLC の `-dumpTrace json` 出力を、厳格な ITF（Apalache ADR-015）形式へ変換する。
//
// 状態機械モジュールごとの変数スキーマ（createTlcTraceConverter）に基づき、
// 整数を `{ "#bigint": "..." }`、集合を `{ "#set": [...] }`、マップをキー型に応じて `{ "#map": [...] }`、
// Variant（`{ tagName: payload }`）を `{ tag, value }` へ損失なく変換する。
// - convertTlcTraceToItf: `formal/witnesses/f1_turn_witnesses.qnt`（`f1_turn_machine` の 11 変数）
// - convertF2TlcTraceToItf: `formal/witnesses/f2_witnesses.qnt`（`f2_supply_machine` の 13 変数、ADR-M3-01）
// - convertF3TlcTraceToItf: `formal/witnesses/f3_witnesses.qnt`（`f3_economy_machine` の 15 変数、ADR-M3-01）
// - convertF0TlcTraceToItf: `formal/witnesses/f0_witnesses.qnt`（`f0_mvp_machine` の 16 変数、M3-T03 / ADR-M3-01）
// - convertF4TlcTraceToItf: `formal/witnesses/f4_witnesses.qnt`（`f4_machine` の 19 変数、M4a-T01）
// - convertF5TlcTraceToItf: `formal/witnesses/f5_witnesses.qnt`（`f5_machine` の 21 変数、M4b-T01）
// - convertF6TlcTraceToItf: `formal/witnesses/f6_witnesses.qnt`（`f6_machine` の 24 変数、M5a-T01）
// - convertF7TlcTraceToItf: `formal/witnesses/f7_witnesses.qnt`（`f7_machine` の 27 変数、M5c-T01）
// 生テキストからの変換は convertTlcTraceText を使う（JSON メンバーの重複を JSON.parse の上書きより前に拒否する。M3-A01-S03）。

import { parseStrictJson } from "./itf-strict.mjs"

const INTEGER_TEXT = /^-?\d+$/

/** @param {unknown} value */
const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value)

/** @param {unknown} value @param {string} where @returns {Record<string, unknown>} */
function expectObject(value, where) {
  if (!isPlainObject(value)) throw new Error(`${where} がオブジェクトではありません`)
  return /** @type {Record<string, unknown>} */ (value)
}

/** @param {unknown} value @param {string} where @returns {unknown[]} */
function expectArray(value, where) {
  if (!Array.isArray(value)) throw new Error(`${where} が配列ではありません`)
  return value
}

/** @param {unknown} value @param {string} where */
function toItfInt(value, where) {
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new Error(`${where} が安全な整数ではありません: ${value}`)
    return { "#bigint": String(value) }
  }
  if (typeof value === "string" && INTEGER_TEXT.test(value)) {
    const n = Number(value)
    if (!Number.isSafeInteger(n)) throw new Error(`${where} が安全な整数の範囲外です: ${value}`)
    return { "#bigint": value }
  }
  throw new Error(`${where} が整数ではありません: ${JSON.stringify(value)}`)
}

/** @param {unknown} value @param {string} where */
function toItfStr(value, where) {
  if (typeof value !== "string") throw new Error(`${where} が文字列ではありません: ${JSON.stringify(value)}`)
  return value
}

/** @param {unknown} value @param {string} where */
function toItfBool(value, where) {
  if (typeof value !== "boolean") throw new Error(`${where} が真偽値ではありません: ${JSON.stringify(value)}`)
  return value
}

/** @param {unknown} value @param {string} where */
function toItfUnit(value, where) {
  const obj = expectObject(value, where)
  if (Object.keys(obj).length === 1 && obj["tag"] === "UNIT") return { tag: "UNIT" }
  throw new Error(`${where} が UNIT ではありません: ${JSON.stringify(value)}`)
}

/**
 * TLC JSON の Variant（`{ <tag>: <payload> }`）を ITF Variant（`{ tag, value }`）へ変換する。
 * @param {unknown} value @param {string[]} allowed @param {(payload: unknown, where: string) => unknown} convertPayload @param {string} where
 */
function toItfVariant(value, allowed, convertPayload, where) {
  const obj = expectObject(value, where)
  const keys = Object.keys(obj)
  if (keys.length !== 1) throw new Error(`${where} が単一タグの Variant ではありません: ${JSON.stringify(keys)}`)
  const tag = /** @type {string} */ (keys[0])
  if (!allowed.includes(tag)) throw new Error(`${where} のタグ ${tag} が想定外です（許可: ${allowed.join(", ")}）`)
  return { tag, value: convertPayload(obj[tag], `${where}.${tag}`) }
}

/** @param {unknown} value @param {string[]} allowed @param {string} where */
const toItfEnum = (value, allowed, where) => toItfVariant(value, allowed, toItfUnit, where)

/** @param {unknown} value @param {string} where */
function toItfOwner(value, where) {
  const obj = expectObject(value, where)
  const keys = Object.keys(obj)
  if (keys.length !== 1) throw new Error(`${where} が Owner Variant ではありません: ${JSON.stringify(keys)}`)
  const tag = /** @type {string} */ (keys[0])
  if (tag === "None") return { tag: "None", value: toItfUnit(obj[tag], `${where}.None`) }
  if (tag === "Some") return { tag: "Some", value: toItfStr(obj[tag], `${where}.Some`) }
  throw new Error(`${where} の Owner タグ ${tag} が不正です`)
}

/** @param {unknown} value @param {string} where */
function toItfUnitRecord(value, where) {
  const u = expectObject(value, where)
  const visited = expectArray(u["visitedThisTurn"], `${where}.visitedThisTurn`)
    .map((t, i) => toItfInt(t, `${where}.visitedThisTurn[${i}]`))
    .sort((a, b) => Number(a["#bigint"]) - Number(b["#bigint"]))
  return {
    actedThisTurn: toItfBool(u["actedThisTurn"], `${where}.actedThisTurn`),
    hasMovedThisTurn: toItfBool(u["hasMovedThisTurn"], `${where}.hasMovedThisTurn`),
    hp: toItfInt(u["hp"], `${where}.hp`),
    mp: toItfInt(u["mp"], `${where}.mp`),
    owner: toItfStr(u["owner"], `${where}.owner`),
    pos: toItfInt(u["pos"], `${where}.pos`),
    stationedAtTurnStart: toItfInt(u["stationedAtTurnStart"], `${where}.stationedAtTurnStart`),
    visitedThisTurn: { "#set": visited },
  }
}

/** @param {unknown} value @param {string} where */
function toItfTileRecord(value, where) {
  const t = expectObject(value, where)
  return {
    hasRoad: toItfBool(t["hasRoad"], `${where}.hasRoad`),
    owner: toItfOwner(t["owner"], `${where}.owner`),
    traffic: toItfInt(t["traffic"], `${where}.traffic`),
  }
}

/** @param {unknown} value @param {string} where */
function toItfUnitsMap(value, where) {
  const obj = expectObject(value, where)
  const entries = Object.keys(obj)
    .sort()
    .map((id) => [id, toItfUnitRecord(obj[id], `${where}.${id}`)])
  return { "#map": entries }
}

/** @param {unknown} value @param {string} where */
function toItfTilesMap(value, where) {
  const obj = expectObject(value, where)
  const entries = Object.keys(obj)
    .map((k) => {
      if (!INTEGER_TEXT.test(k)) throw new Error(`${where} のタイルキー ${JSON.stringify(k)} が整数ではありません`)
      return [Number(k), k, obj[k]]
    })
    .sort((a, b) => /** @type {number} */ (a[0]) - /** @type {number} */ (b[0]))
    .map(([, k, tile]) => [toItfInt(/** @type {string} */ (k), `${where}.key`), toItfTileRecord(tile, `${where}.${k}`)])
  return { "#map": entries }
}

const PHASES = ["PlayerTurn", "GameOver"]
const STATUSES = ["Playing", "Finished"]
const WINNERS = ["NoWinner", "WinnerA", "WinnerB", "Draw", "TimeUp"]
const ACTION_KINDS = ["NoAction", "StepMoveAction", "MeleeAttackAction", "EndPlayerTurnAction", "StayFinishedAction"]

/** @param {unknown} value @param {string} where */
function toItfLastAction(value, where) {
  const la = expectObject(value, where)
  return {
    dealt: toItfInt(la["dealt"], `${where}.dealt`),
    fromTile: toItfInt(la["fromTile"], `${where}.fromTile`),
    killed: toItfBool(la["killed"], `${where}.killed`),
    kind: toItfEnum(la["kind"], ACTION_KINDS, `${where}.kind`),
    player: toItfStr(la["player"], `${where}.player`),
    preActivePlayer: toItfStr(la["preActivePlayer"], `${where}.preActivePlayer`),
    preRemainingSlots: toItfInt(la["preRemainingSlots"], `${where}.preRemainingSlots`),
    preTiles: toItfTilesMap(la["preTiles"], `${where}.preTiles`),
    preTurn: toItfInt(la["preTurn"], `${where}.preTurn`),
    preUnits: toItfUnitsMap(la["preUnits"], `${where}.preUnits`),
    taken: toItfInt(la["taken"], `${where}.taken`),
    toTile: toItfInt(la["toTile"], `${where}.toTile`),
    unit: toItfStr(la["unit"], `${where}.unit`),
  }
}

/** @param {unknown} value @param {string} where */
function toItfSnapshot(value, where) {
  const snap = expectObject(value, where)
  return {
    activePlayer: toItfStr(snap["activePlayer"], `${where}.activePlayer`),
    phase: toItfEnum(snap["phase"], PHASES, `${where}.phase`),
    remainingSlots: toItfInt(snap["remainingSlots"], `${where}.remainingSlots`),
    status: toItfEnum(snap["status"], STATUSES, `${where}.status`),
    tiles: toItfTilesMap(snap["tiles"], `${where}.tiles`),
    turn: toItfInt(snap["turn"], `${where}.turn`),
    units: toItfUnitsMap(snap["units"], `${where}.units`),
    winner: toItfEnum(snap["winner"], WINNERS, `${where}.winner`),
  }
}

/** @type {Record<string, (value: unknown, where: string) => unknown>} */
const VAR_CONVERTERS = {
  turn: toItfInt,
  activePlayer: toItfStr,
  phase: (v, w) => toItfEnum(v, PHASES, w),
  remainingSlots: toItfInt,
  status: (v, w) => toItfEnum(v, STATUSES, w),
  winner: (v, w) => toItfEnum(v, WINNERS, w),
  units: toItfUnitsMap,
  tiles: toItfTilesMap,
  lastAction: toItfLastAction,
  frozen: (v, w) => ({ "#set": expectArray(v, w).map((item, i) => toItfSnapshot(item, `${w}[${i}]`)) }),
  postFinishSteps: toItfInt,
}

/**
 * 状態機械モジュール machine の変数スキーマから、TLC JSON → ITF 変換器を作る。
 * vars に挙げた変数がちょうど全部（過不足なく）あることを求める。
 * @param {{ machine: string, vars: Record<string, (value: unknown, where: string) => unknown> }} schema
 */
export function createTlcTraceConverter({ machine, vars }) {
  const names = Object.keys(vars)
  const nameRe = new RegExp(`^([A-Za-z0-9_]+?)_(${machine})_([A-Za-z0-9_]+)$`)

  /** TLC のマングルされた変数名（`main_sub_var`）を ITF 変数名（`main::sub::var`）へ戻す。 @param {string} tlcName */
  function parseTlcVarName(tlcName) {
    const match = tlcName.match(nameRe)
    if (!match) throw new Error(`未知の変数名形式です（${machine} の変数ではありません）: ${tlcName}`)
    const [, mainMod, subMod, local] = match
    if (!names.includes(/** @type {string} */ (local))) throw new Error(`${machine} に変換器が未定義の変数です: ${local}`)
    return { local: /** @type {string} */ (local), itfName: `${mainMod}::${subMod}::${local}` }
  }

  /**
   * TLC `-dumpTrace json` の生データを ITF JSON オブジェクトへ変換する。
   * @param {unknown} raw
   * @returns {{ "#meta": Record<string, string>, vars: string[], states: Record<string, any>[] }}
   */
  return function convert(raw) {
    const root = expectObject(raw, "TLC JSON")
    const rawVars = expectArray(root["vars"], "TLC JSON.vars").map((name, i) => toItfStr(name, `vars[${i}]`))
    const ce = expectObject(root["counterexample"], "TLC JSON.counterexample")
    const rawStates = expectArray(ce["state"], "TLC JSON.counterexample.state")
    if (rawStates.length === 0) throw new Error("TLC トレースに状態が1つもありません")

    const varMapping = rawVars.map((tlcName) => ({ tlcName, ...parseTlcVarName(tlcName) }))
    const presentLocals = varMapping.map((v) => v.local)
    if (new Set(presentLocals).size !== presentLocals.length) throw new Error(`vars に重複した変数があります: ${presentLocals.join(", ")}`)
    for (const required of names) {
      if (!presentLocals.includes(required)) throw new Error(`必須変数 ${required} が vars にありません`)
    }

    const states = rawStates.map((entry, idx) => {
      const pair = expectArray(entry, `counterexample.state[${idx}]`)
      if (pair.length !== 2) throw new Error(`counterexample.state[${idx}] が [番号, 状態] の2要素ではありません`)
      const stateObj = expectObject(pair[1], `counterexample.state[${idx}][1]`)
      /** @type {Record<string, any>} */
      const out = { "#meta": { index: idx } }
      for (const { tlcName, local, itfName } of varMapping) {
        if (!(tlcName in stateObj)) throw new Error(`状態${idx} に変数 ${local}（${tlcName}）がありません`)
        const convertVar = /** @type {(value: unknown, where: string) => unknown} */ (vars[local])
        out[itfName] = convertVar(stateObj[tlcName], `state[${idx}].${local}`)
      }
      return out
    })

    return {
      "#meta": {
        format: "ITF",
        "format-description": "https://apalache-mc.org/docs/adr/015adr-trace.html",
        description: "Converted from TLC counterexample trace",
      },
      vars: varMapping.map((v) => v.itfName),
      states,
    }
  }
}

/** F1（f1_turn_machine の 11 変数）。 */
export const convertTlcTraceToItf = createTlcTraceConverter({ machine: "f1_turn_machine", vars: VAR_CONVERTERS })

// ===== F2（f2_supply_machine、ADR-M3-01）: 余分・欠けた項目を拒否する厳格な組み立て部品 =====

/**
 * 項目がちょうど fields のキーだけの record。
 * @param {Record<string, (value: unknown, where: string) => unknown>} fields
 * @returns {(value: unknown, where: string) => Record<string, unknown>}
 */
export const strictRecord = (fields) => (value, where) => {
  const obj = expectObject(value, where)
  const want = Object.keys(fields).sort()
  const got = Object.keys(obj).sort()
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${where} の項目 ${JSON.stringify(got)} が ${JSON.stringify(want)} と一致しません`)
  return Object.fromEntries(want.map((key) => [key, /** @type {(value: unknown, where: string) => unknown} */ (fields[key])(obj[key], `${where}.${key}`)]))
}

/** TLC JSON の整数（JSON の数値だけ。文字列の数字は拒否）。 @param {unknown} value @param {string} where */
export function tlcInt(value, where) {
  if (typeof value !== "number") throw new Error(`${where} が整数（JSON の数値）ではありません: ${JSON.stringify(value)}`)
  return toItfInt(value, where)
}

/** 整数の集合（TLC の配列）。重複を拒否し、昇順にそろえる。 @param {unknown} value @param {string} where */
export function intSet(value, where) {
  const items = expectArray(value, where).map((t, i) => tlcInt(t, `${where}[${i}]`))
  const nums = items.map((item) => Number(item["#bigint"]))
  if (new Set(nums).size !== nums.length) throw new Error(`${where} に重複した要素があります`)
  return { "#set": items.sort((a, b) => Number(a["#bigint"]) - Number(b["#bigint"])) }
}

/** 文字列キーの map（TLC のオブジェクト）。キーは昇順。 @param {(value: unknown, where: string) => unknown} convertValue */
export const strKeyMap = (convertValue) => (/** @type {unknown} */ value, /** @type {string} */ where) => {
  const obj = expectObject(value, where)
  return { "#map": Object.keys(obj).sort().map((k) => [k, convertValue(obj[k], `${where}.${k}`)]) }
}

/** 整数キーの map（TLC のオブジェクト、キーは10進整数の文字列）。キーは数値の昇順。 @param {(value: unknown, where: string) => unknown} convertValue */
export const intKeyMap = (convertValue) => (/** @type {unknown} */ value, /** @type {string} */ where) => {
  const obj = expectObject(value, where)
  const keys = Object.keys(obj).map((k) => {
    if (!INTEGER_TEXT.test(k)) throw new Error(`${where} のキー ${JSON.stringify(k)} が整数ではありません`)
    return k
  })
  return { "#map": keys.sort((a, b) => Number(a) - Number(b)).map((k) => [toItfInt(k, `${where}.key`), convertValue(obj[k], `${where}.${k}`)]) }
}

const F2_SUPPLY_UNIT = strictRecord({
  actedThisTurn: toItfBool, mp: tlcInt, owner: toItfStr, pos: tlcInt, visitedThisTurn: intSet,
})
const F2_TILE = strictRecord({ hasRoad: toItfBool, owner: toItfOwner, traffic: tlcInt })
const F2_TILES = intKeyMap(F2_TILE)
const F2_BY_PLAYER = strKeyMap(intSet)

/** F2（f2_supply_machine の 13 変数）。 */
export const convertF2TlcTraceToItf = createTlcTraceConverter({
  machine: "f2_supply_machine",
  vars: {
    turn: tlcInt,
    activePlayer: toItfStr,
    remainingSlots: tlcInt,
    status: (v, w) => toItfEnum(v, STATUSES, w),
    winner: (v, w) => toItfEnum(v, WINNERS, w),
    units: strKeyMap(F2_SUPPLY_UNIT),
    tiles: F2_TILES,
    connected: F2_BY_PLAYER,
    supplyReach: F2_BY_PLAYER,
    actualEntries: intKeyMap(tlcInt),
    prevTiles: F2_TILES,
    prevConnected: F2_BY_PLAYER,
    cutTiles: F2_BY_PLAYER,
  },
})

// ===== F3（f3_economy_machine、ADR-M3-01） =====

const F3_WINNERS = ["NoWinner", "WinnerA", "WinnerB", "Draw", "TimeUp"]
const F3_REASONS = ["NoReason", "CapitalFall", "EconomicVictory", "VpVictory"]
const F3_UNIT = strictRecord({ hp: tlcInt, mp: tlcInt, owner: toItfStr, pos: tlcInt, turnStartPos: tlcInt })
const F3_UNITS = strKeyMap(F3_UNIT)
const F3_TILES = intKeyMap(strictRecord({ harvested: toItfBool, owner: toItfOwner }))
const F3_INT_BY_PLAYER = strKeyMap(tlcInt)
const F3_STATUS = (/** @type {unknown} */ v, /** @type {string} */ w) => toItfEnum(v, STATUSES, w)
const F3_WINNER = (/** @type {unknown} */ v, /** @type {string} */ w) => toItfEnum(v, F3_WINNERS, w)
const F3_REASON = (/** @type {unknown} */ v, /** @type {string} */ w) => toItfEnum(v, F3_REASONS, w)

/** F3（f3_economy_machine の 15 変数）。 */
export const convertF3TlcTraceToItf = createTlcTraceConverter({
  machine: "f3_economy_machine",
  vars: {
    turn: tlcInt,
    activePlayer: toItfStr,
    status: F3_STATUS,
    winner: F3_WINNER,
    victoryReason: F3_REASON,
    units: F3_UNITS,
    tiles: F3_TILES,
    treasury: F3_INT_BY_PLAYER,
    defeats: F3_INT_BY_PLAYER,
    connected: F2_BY_PLAYER,
    firstArrivalCountThisTurn: intKeyMap(tlcInt),
    turnIncomeLedger: strKeyMap(intKeyMap(strictRecord({ first: tlcInt, stable: tlcInt }))),
    turnStartTreasury: F3_INT_BY_PLAYER,
    frozen: strictRecord({
      turn: tlcInt, activePlayer: toItfStr, status: F3_STATUS, winner: F3_WINNER, victoryReason: F3_REASON,
      units: F3_UNITS, tiles: F3_TILES, treasury: F3_INT_BY_PLAYER, defeats: F3_INT_BY_PLAYER,
    }),
    lastSettlement: strictRecord({
      player: toItfStr, captured: intSet, priorFirst: intKeyMap(tlcInt), first: intKeyMap(tlcInt), stable: intKeyMap(tlcInt),
      heal: strKeyMap(tlcInt), treasuryBefore: tlcInt,
    }),
  },
})

// ===== F0（f0_mvp_machine、M3-T03 / ADR-M3-01） =====

/** 文字列の集合（TLC の配列）。重複を拒否し、昇順にそろえる。 @param {unknown} value @param {string} where */
export function strSet(value, where) {
  const items = expectArray(value, where).map((t, i) => toItfStr(t, `${where}[${i}]`))
  if (new Set(items).size !== items.length) throw new Error(`${where} に重複した要素があります`)
  return { "#set": items.sort() }
}

const F0_WINNERS = ["NoWinner", "WinnerA", "WinnerB", "Draw", "TimeUp"]
const F0_REASONS = ["NoReason", "CapitalFall", "EconomicVictory", "VpVictory", "DrawResult"]
const F0_UNIT = strictRecord({
  actedThisTurn: toItfBool, hasMovedThisTurn: toItfBool, hp: tlcInt, mp: tlcInt, owner: toItfStr, pos: tlcInt,
  stationedAtTurnStart: tlcInt, visitedThisTurn: intSet,
})
const F0_UNITS = strKeyMap(F0_UNIT)
const F0_TILES = intKeyMap(strictRecord({ harvestedThisTurn: toItfBool, hasRoad: toItfBool, owner: toItfOwner, traffic: tlcInt }))
const F0_INT_BY_PLAYER = strKeyMap(tlcInt)
const F0_SET_BY_PLAYER = strKeyMap(intSet)
const F0_PHASE = (/** @type {unknown} */ v, /** @type {string} */ w) => toItfEnum(v, PHASES, w)
const F0_STATUS = (/** @type {unknown} */ v, /** @type {string} */ w) => toItfEnum(v, STATUSES, w)
const F0_WINNER = (/** @type {unknown} */ v, /** @type {string} */ w) => toItfEnum(v, F0_WINNERS, w)
const F0_REASON = (/** @type {unknown} */ v, /** @type {string} */ w) => toItfEnum(v, F0_REASONS, w)
const F0_VP_RECORD = strictRecord({ connectedTiles: tlcInt, defeatedEnemies: tlcInt, enclaveTiles: tlcInt, total: tlcInt, treasury: tlcInt })
/** VpState（NoVp | VpOf(PlayerId -> VpRecord)）。 @param {unknown} v @param {string} w */
const F0_VP = (v, w) => toItfVariant(v, ["NoVp", "VpOf"], (payload, where) => (where.endsWith(".NoVp") ? toItfUnit(payload, where) : strKeyMap(F0_VP_RECORD)(payload, where)), w)
const F0_OBSERVED = {
  turn: tlcInt,
  activePlayer: toItfStr,
  phase: F0_PHASE,
  remainingSlots: tlcInt,
  status: F0_STATUS,
  winner: F0_WINNER,
  victoryReason: F0_REASON,
  units: F0_UNITS,
  tiles: F0_TILES,
  treasury: F0_INT_BY_PLAYER,
  connectedTiles: F0_SET_BY_PLAYER,
  defeatedEnemyCount: F0_INT_BY_PLAYER,
  vpBreakdown: F0_VP,
}

/** F0（f0_mvp_machine の 16 変数: 観測13＋lastAction・frozen・history）。 */
export const convertF0TlcTraceToItf = createTlcTraceConverter({
  machine: "f0_mvp_machine",
  vars: {
    ...F0_OBSERVED,
    lastAction: strictRecord({
      kind: (v, w) => toItfEnum(v, ACTION_KINDS, w), player: toItfStr, unit: toItfStr, fromTile: tlcInt, toTile: tlcInt,
      dealt: tlcInt, taken: tlcInt, killed: toItfBool, roadBuilt: intSet, captured: intSet, firstArrival: intSet,
      stableConnected: intSet, stableEnclave: intSet, healed: strSet, preTurn: tlcInt, preActivePlayer: toItfStr,
      preRemainingSlots: tlcInt, preUnits: F0_UNITS, preTiles: F0_TILES, preTreasury: F0_INT_BY_PLAYER, preDefeated: F0_INT_BY_PLAYER,
    }),
    frozen: (v, w) => ({ "#set": expectArray(v, w).map((item, i) => strictRecord(F0_OBSERVED)(item, `${w}[${i}]`)) }),
    history: strictRecord({ cut: F0_SET_BY_PLAYER, cutIncome: F0_SET_BY_PLAYER, killEnter: strSet, endedAfterKill: toItfBool }),
  },
})

// ===== F4（f4_machine、M4a-T01） =====

const F4_WINNERS = ["NoWinner", "WinnerA", "WinnerB", "Draw"]
const F4_ACTION_KINDS = [
  "NoAction", "StepMoveAction", "MeleeAttackAction", "BuildFacilityAction", "RecruitAction", "EndPlayerTurnAction", "StayFinishedAction",
]
const F4_FACILITY_KINDS = ["NoFacility", "EconomicFacility", "ScienceFacility", "DefenseFacility"]
const F4_RECRUIT_OUTCOMES = ["NoRecruit", "RecruitPlaced", "RecruitMisfired"]
const F4_UNIT = strictRecord({
  actedThisTurn: toItfBool, deployed: toItfBool, hasMovedThisTurn: toItfBool, hp: tlcInt, mp: tlcInt, newlyRecruited: toItfBool,
  owner: toItfStr, pos: tlcInt, stationedAtTurnStart: tlcInt, visitedThisTurn: intSet,
})
const F4_TILES = intKeyMap(strictRecord({
  defenseFacility: toItfBool, economicFacility: toItfBool, harvestedThisTurn: toItfBool, hasRoad: toItfBool, owner: toItfOwner,
  ruinsExplored: toItfBool, scienceFacility: toItfBool, traffic: tlcInt,
}))
const F4_VP_RECORD = strictRecord({
  connectedTiles: tlcInt, defeatedEnemies: tlcInt, enclaveTiles: tlcInt, facilities: tlcInt, ruins: tlcInt, science: tlcInt,
  total: tlcInt, treasury: tlcInt,
})
/** @param {unknown} v @param {string} w */
const F4_VP = (v, w) => toItfVariant(v, ["NoVp", "VpOf"], (payload, where) => (where.endsWith(".NoVp") ? toItfUnit(payload, where) : strKeyMap(F4_VP_RECORD)(payload, where)), w)
const F4_OBSERVED = {
  turn: tlcInt,
  activePlayer: toItfStr,
  phase: F0_PHASE,
  remainingSlots: tlcInt,
  maxSlotsThisTurn: tlcInt,
  status: F0_STATUS,
  winner: (/** @type {unknown} */ v, /** @type {string} */ w) => toItfEnum(v, F4_WINNERS, w),
  victoryReason: F0_REASON,
  units: strKeyMap(F4_UNIT),
  tiles: F4_TILES,
  treasury: F0_INT_BY_PLAYER,
  science: F0_INT_BY_PLAYER,
  exploredRuinsCount: F0_INT_BY_PLAYER,
  connectedTiles: F0_SET_BY_PLAYER,
  defeatedEnemyCount: F0_INT_BY_PLAYER,
  vpBreakdown: F4_VP,
}

/** F4（f4_machine の 19 変数: 観測16＋lastAction・frozen・history）。 */
export const convertF4TlcTraceToItf = createTlcTraceConverter({
  machine: "f4_machine",
  vars: {
    ...F4_OBSERVED,
    lastAction: strictRecord({
      kind: (v, w) => toItfEnum(v, F4_ACTION_KINDS, w), player: toItfStr, unit: toItfStr, fromTile: tlcInt, toTile: tlcInt,
      facility: (v, w) => toItfEnum(v, F4_FACILITY_KINDS, w), recruit: (v, w) => toItfEnum(v, F4_RECRUIT_OUTCOMES, w),
      crit: toItfBool, dealt: tlcInt, taken: tlcInt, killed: toItfBool, preAttacker: F4_UNIT, preDefenderHp: tlcInt,
      preTargetDefense: toItfBool, captured: intSet, firstArrival: intSet, stableConnected: intSet, stableEnclave: intSet,
      healed: strSet, ruinsExplored: intSet, defenseDestroyed: intSet,
    }),
    frozen: (v, w) => ({ "#set": expectArray(v, w).map((item, i) => strictRecord(F4_OBSERVED)(item, `${w}[${i}]`)) }),
    history: strictRecord({
      hillBonusAttack: toItfBool, forestReducedAttack: toItfBool, defenseClampAttack: toItfBool, recruited: strSet,
      recruitedActed: toItfBool, crossSlots: F0_INT_BY_PLAYER, resourceScience: toItfBool, ruinsRecapturedNoBonus: toItfBool,
    }),
  },
})

// ===== F5（f5_machine、M4b-T01） =====

const F5_REASONS = ["NoReason", "CapitalFall", "EconomicVictory", "VpVictory", "ScienceVictory", "DrawResult"]
const F5_ACTION_KINDS = [
  "NoAction", "StepMoveAction", "MeleeAttackAction", "RangedAttackAction", "BuildFacilityAction", "RecruitAction", "UnlockTechAction",
  "AdditionalResearchAction", "EndPlayerTurnAction", "StayFinishedAction",
]
const F5_VP_RECORD = strictRecord({
  connectedTiles: tlcInt, defeatedEnemies: tlcInt, enclaveTiles: tlcInt, facilities: tlcInt, ruins: tlcInt, science: tlcInt,
  techs: tlcInt, total: tlcInt, treasury: tlcInt,
})
/** @param {unknown} v @param {string} w */
const F5_VP = (v, w) => toItfVariant(v, ["NoVp", "VpOf"], (payload, where) => (where.endsWith(".NoVp") ? toItfUnit(payload, where) : strKeyMap(F5_VP_RECORD)(payload, where)), w)
const F5_OBSERVED = {
  ...F4_OBSERVED,
  victoryReason: (/** @type {unknown} */ v, /** @type {string} */ w) => toItfEnum(v, F5_REASONS, w),
  vpBreakdown: F5_VP,
  techs: strKeyMap(strSet),
  techFirstUnlockedTurn: strKeyMap(tlcInt),
}

/** F5（f5_machine の 21 変数: 観測18＋lastAction・frozen・history）。 */
export const convertF5TlcTraceToItf = createTlcTraceConverter({
  machine: "f5_machine",
  vars: {
    ...F5_OBSERVED,
    lastAction: strictRecord({
      kind: (v, w) => toItfEnum(v, F5_ACTION_KINDS, w), player: toItfStr, unit: toItfStr, fromTile: tlcInt, toTile: tlcInt,
      facility: (v, w) => toItfEnum(v, F4_FACILITY_KINDS, w), recruit: (v, w) => toItfEnum(v, F4_RECRUIT_OUTCOMES, w), tech: toItfStr,
      crit: toItfBool, fumble: toItfBool, dealt: tlcInt, taken: tlcInt, killed: toItfBool, preAttacker: F4_UNIT, preDefenderHp: tlcInt,
      preTargetDefense: toItfBool, captured: intSet, firstArrival: intSet, stableConnected: intSet, stableEnclave: intSet,
      healed: strSet, ruinsExplored: intSet, defenseDestroyed: intSet, spread: strSet, capitalDefenseGranted: toItfBool,
    }),
    frozen: (v, w) => ({ "#set": expectArray(v, w).map((item, i) => strictRecord(F5_OBSERVED)(item, `${w}[${i}]`)) }),
    history: strictRecord({
      unlockGrant: strSet, mountainShot: strSet, counterExchange: toItfBool, researchNormal: toItfBool, researchFumble: toItfBool,
      blockedDefense: strSet, blockedRanged: strSet, defenseAfterBlock: strSet, rangedAfterBlock: strSet,
    }),
  },
})

// ===== F6（f6_machine、M5a-T01） =====

const F6_VISIBILITY = ["Unexplored", "Explored", "Visible"]
const F6_TILE = strictRecord({
  defenseFacility: toItfBool, economicFacility: toItfBool, harvestedThisTurn: toItfBool, hasRoad: toItfBool, owner: toItfOwner,
  ruinsExplored: toItfBool, scienceFacility: toItfBool, traffic: tlcInt,
})
const F6_OBSERVATION = strictRecord({
  tiles: intKeyMap(strictRecord({ visibility: (v, w) => toItfEnum(v, F6_VISIBILITY, w), tile: F6_TILE })),
  units: strKeyMap(strictRecord({ seen: toItfBool, pos: tlcInt, hp: tlcInt })),
  economy: strKeyMap(strictRecord({
    shown: toItfBool, treasury: tlcInt, science: tlcInt, connectedTiles: intSet, exploredRuinsCount: tlcInt,
  })),
  vp: F5_VP,
})
const F6_TILES_BY_PLAYER = strKeyMap(intSet)

/** F6（f6_machine の 24 変数: 観測18＋霧3（explored・snapshots・observation）＋lastAction・frozen・history）。 */
export const convertF6TlcTraceToItf = createTlcTraceConverter({
  machine: "f6_machine",
  vars: {
    ...F5_OBSERVED,
    explored: F6_TILES_BY_PLAYER,
    snapshots: strKeyMap(intKeyMap(F6_TILE)),
    observation: strKeyMap(F6_OBSERVATION),
    lastAction: strictRecord({
      kind: (v, w) => toItfEnum(v, F5_ACTION_KINDS, w), player: toItfStr, unit: toItfStr, fromTile: tlcInt, toTile: tlcInt,
      facility: (v, w) => toItfEnum(v, F4_FACILITY_KINDS, w), recruit: (v, w) => toItfEnum(v, F4_RECRUIT_OUTCOMES, w), tech: toItfStr,
      crit: toItfBool, fumble: toItfBool, dealt: tlcInt, taken: tlcInt, killed: toItfBool, preAttacker: F4_UNIT, preDefenderHp: tlcInt,
      preTargetDefense: toItfBool, captured: intSet, firstArrival: intSet, stableConnected: intSet, stableEnclave: intSet,
      healed: strSet, ruinsExplored: intSet, defenseDestroyed: intSet, spread: strSet, capitalDefenseGranted: toItfBool,
    }),
    frozen: (v, w) => ({ "#set": expectArray(v, w).map((item, i) => strictRecord(F5_OBSERVED)(item, `${w}[${i}]`)) }),
    history: strictRecord({
      passHidden: F6_TILES_BY_PLAYER, endRevealed: strSet, darkened: F6_TILES_BY_PLAYER, stale: F6_TILES_BY_PLAYER, refreshed: strSet,
      seenOnUnexplored: strSet, lostSight: strSet, rangedSeen: strSet, researchHidden: strSet, unlockHidden: strSet,
    }),
  },
})

// ===== F7（f7_machine、M5c-T01） =====

const F7_PHASES = ["F7PlayerTurn", "F7RuinsRewardChoice", "F7GameOver"]
const F7_STEP_KINDS = ["F7InitStep", "F7CoreStep", "F7CaptureStep", "F7ChooseStep"]

/** Quint の List（TLA+ の列。TLC JSON では配列）を ITF の配列へ変換する。 @param {(value: unknown, where: string) => unknown} convertItem */
const tlcList = (convertItem) => (/** @type {unknown} */ value, /** @type {string} */ where) =>
  expectArray(value, where).map((item, i) => convertItem(item, `${where}[${i}]`))
/** @param {unknown} v @param {string} w */
const F7_PHASE = (v, w) => toItfEnum(v, F7_PHASES, w)
const F7_OPTION = strictRecord({ id: toItfStr, treasury: tlcInt, science: tlcInt, heal: tlcInt })
const F7_PENDING = tlcList(strictRecord({ unitId: toItfStr, tileId: tlcInt, candidates: tlcList(F7_OPTION) }))
const F7_OBSERVATION = strictRecord({
  tiles: intKeyMap(strictRecord({ visibility: (v, w) => toItfEnum(v, F6_VISIBILITY, w), tile: F6_TILE })),
  units: strKeyMap(strictRecord({ seen: toItfBool, pos: tlcInt, hp: tlcInt })),
  economy: strKeyMap(strictRecord({
    shown: toItfBool, treasury: tlcInt, science: tlcInt, connectedTiles: intSet, exploredRuinsCount: tlcInt,
  })),
  vp: F5_VP,
  phase: F7_PHASE,
  hasPendingChoice: toItfBool,
  pendingTile: tlcInt,
  candidateCount: tlcInt,
  candidates: tlcList(F7_OPTION),
})
const F7_RUN = strictRecord({
  player: toItfStr, entrySlots: tlcInt, units: tlcList(toItfStr), tiles: tlcList(tlcInt), chosen: tlcList(tlcInt), handedOver: toItfBool,
})

/** 単体テスト用: 保留キュー（pendingRuinsChoices）の変換器。 @param {unknown} value @param {string} where */
export const convertF7PendingForTest = (value, where) => F7_PENDING(value, where)

/** F7（f7_machine の 27 変数: 観測18＋霧3（explored・snapshots・observation）＋選択2（f7Phase・pendingRuinsChoices）＋lastAction・frozen・history・choiceLog）。 */
export const convertF7TlcTraceToItf = createTlcTraceConverter({
  machine: "f7_machine",
  vars: {
    ...F5_OBSERVED,
    explored: F6_TILES_BY_PLAYER,
    snapshots: strKeyMap(intKeyMap(F6_TILE)),
    observation: strKeyMap(F7_OBSERVATION),
    f7Phase: F7_PHASE,
    pendingRuinsChoices: F7_PENDING,
    lastAction: strictRecord({
      kind: (v, w) => toItfEnum(v, F5_ACTION_KINDS, w), player: toItfStr, unit: toItfStr, fromTile: tlcInt, toTile: tlcInt,
      facility: (v, w) => toItfEnum(v, F4_FACILITY_KINDS, w), recruit: (v, w) => toItfEnum(v, F4_RECRUIT_OUTCOMES, w), tech: toItfStr,
      crit: toItfBool, fumble: toItfBool, dealt: tlcInt, taken: tlcInt, killed: toItfBool, preAttacker: F4_UNIT, preDefenderHp: tlcInt,
      preTargetDefense: toItfBool, captured: intSet, firstArrival: intSet, stableConnected: intSet, stableEnclave: intSet,
      healed: strSet, ruinsExplored: intSet, defenseDestroyed: intSet, spread: strSet, capitalDefenseGranted: toItfBool,
    }),
    frozen: (v, w) => ({ "#set": expectArray(v, w).map((item, i) => strictRecord(F5_OBSERVED)(item, `${w}[${i}]`)) }),
    history: strictRecord({
      current: F7_RUN,
      completed: (v, w) => ({ "#set": expectArray(v, w).map((item, i) => F7_RUN(item, `${w}[${i}]`)) }),
    }),
    choiceLog: strictRecord({ step: (v, w) => toItfEnum(v, F7_STEP_KINDS, w), entrySlots: tlcInt }),
  },
})

// ===== F8（f8_machine、M8a-2） =====

const F8_PHASES = ["F8PlayerTurn", "F8RuinsRewardChoice", "F8GameOver"]
const F8_OPTION = strictRecord({ id: toItfStr, treasury: tlcInt, science: tlcInt, heal: tlcInt })
const F8_PENDING_CHOICE = strictRecord({ unitId: toItfStr, tileId: tlcInt, candidates: tlcList(F8_OPTION) })

/** F8（f8_machine の 23 変数: 観測18＋M8固有4（f8Phase・pendingRuinsChoices・tileFirstOwner・roundEndLockedEconA）＋history）。 */
export const convertF8TlcTraceToItf = createTlcTraceConverter({
  machine: "f8_machine",
  vars: {
    ...F5_OBSERVED,
    f8Phase: (v, w) => toItfEnum(v, F8_PHASES, w),
    pendingRuinsChoices: tlcList(F8_PENDING_CHOICE),
    tileFirstOwner: intKeyMap(toItfOwner),
    roundEndLockedEconA: toItfBool,
    history: strictRecord({
      delayedMedievalA: toItfBool,
      lockInAfterDisruption: toItfBool,
      simultaneousRefundWin: toItfBool,
      capturedExcludedCheck: toItfBool,
      tribeHealUsed: toItfBool,
    }),
  },
})

/**
 * TLC `-dumpTrace json` の生テキストを parseStrictJson（重複メンバーの拒否）で読み、convert で ITF へ変換する。
 * @template T @param {(raw: unknown) => T} convert @param {string} text @param {string} [where]
 */
export function convertTlcTraceText(convert, text, where = "TLC JSON") {
  return convert(parseStrictJson(text, where))
}
