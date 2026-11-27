// TLC の `-dumpTrace json` 出力を、厳格な ITF（Apalache ADR-015）形式へ変換する。
//
// `formal/witnesses/f1_turn_witnesses.qnt`（`f1_turn_machine` の 11 変数）のスキーマに基づき、
// 整数を `{ "#bigint": "..." }`、集合を `{ "#set": [...] }`、マップをキー型に応じて `{ "#map": [...] }`、
// Variant（`{ tagName: payload }`）を `{ tag, value }` へ損失なく変換する。

const INTEGER_TEXT = /^-?\d+$/

const MACHINE_VARS = [
  "turn",
  "activePlayer",
  "phase",
  "remainingSlots",
  "status",
  "winner",
  "units",
  "tiles",
  "lastAction",
  "frozen",
  "postFinishSteps",
]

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

const VAR_NAME_RE = new RegExp(`^([A-Za-z0-9_]+?)_(f1_turn_machine)_(${MACHINE_VARS.join("|")})$`)

/**
 * TLC のマングルされた変数名（`main_sub_var`）を ITF 変数名（`main::sub::var`）へ戻す。
 * @param {string} tlcName
 */
function parseTlcVarName(tlcName) {
  const match = tlcName.match(VAR_NAME_RE)
  if (!match) throw new Error(`未知の変数名形式です: ${tlcName}`)
  const [, mainMod, subMod, local] = match
  return { local: /** @type {string} */ (local), itfName: `${mainMod}::${subMod}::${local}` }
}

/**
 * TLC `-dumpTrace json` の生データを ITF JSON オブジェクトへ変換する。
 * @param {unknown} raw
 * @returns {{ "#meta": Record<string, string>, vars: string[], states: Record<string, any>[] }}
 */
export function convertTlcTraceToItf(raw) {
  const root = expectObject(raw, "TLC JSON")
  const rawVars = expectArray(root["vars"], "TLC JSON.vars").map((name, i) => toItfStr(name, `vars[${i}]`))
  const ce = expectObject(root["counterexample"], "TLC JSON.counterexample")
  const rawStates = expectArray(ce["state"], "TLC JSON.counterexample.state")
  if (rawStates.length === 0) throw new Error("TLC トレースに状態が1つもありません")

  const varMapping = rawVars.map((tlcName) => ({ tlcName, ...parseTlcVarName(tlcName) }))
  const presentLocals = new Set(varMapping.map((v) => v.local))
  for (const required of MACHINE_VARS) {
    if (!presentLocals.has(required)) throw new Error(`必須変数 ${required} が vars にありません`)
  }

  const states = rawStates.map((entry, idx) => {
    const pair = expectArray(entry, `counterexample.state[${idx}]`)
    if (pair.length !== 2) throw new Error(`counterexample.state[${idx}] が [番号, 状態] の2要素ではありません`)
    const stateObj = expectObject(pair[1], `counterexample.state[${idx}][1]`)
    /** @type {Record<string, any>} */
    const out = { "#meta": { index: idx } }
    for (const { tlcName, local, itfName } of varMapping) {
      if (!(tlcName in stateObj)) throw new Error(`状態${idx} に変数 ${local}（${tlcName}）がありません`)
      const convert = VAR_CONVERTERS[local]
      if (!convert) throw new Error(`変換器が未定義の変数です: ${local}`)
      out[itfName] = convert(stateObj[tlcName], `state[${idx}].${local}`)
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
