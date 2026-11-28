// 生 ITF の厳格デコード用プリミティブ（F1・F2 の独立 Witness チェッカーが共有する。V3-A01-R1-M01 由来）。
//
// 正規化（キーの文字列化・Object.fromEntries）の前に、許可した ITF 表現だけを受け入れる。
// 整数は { "#bigint": "<10進整数>" } だけ、集合は { "#set": [...] } で要素の型が合い重複がないもの、
// map は { "#map": [[キー, 値], ...] } でキーの型が合い重複がないもの、列挙・Option は余分なキーのないタグだけを許す。

/** itfOwner の既定の勢力一覧。 */
export const PLAYERS = Object.freeze(["A", "B"])

const INTEGER = /^-?\d+$/

/** @param {unknown} raw @returns {raw is Record<string, unknown>} */
export const isPlainObject = (raw) => raw !== null && typeof raw === "object" && !Array.isArray(raw)

/** 余分なキーのないオブジェクトか。 @param {unknown} raw @param {string[]} keys @param {string} where @returns {Record<string, any>} */
export function exactObject(raw, keys, where) {
  if (!isPlainObject(raw)) throw new Error(`${where} がオブジェクトではありません: ${JSON.stringify(raw)}`)
  expectKeys(raw, keys, where)
  return raw
}

/** ITF の整数 { "#bigint": "<10進整数>" }（安全な整数の範囲）だけを許す。 @param {unknown} raw @param {string} where */
export function itfInt(raw, where) {
  const text = exactObject(raw, ["#bigint"], where)["#bigint"]
  if (typeof text !== "string" || !INTEGER.test(text)) throw new Error(`${where} の #bigint が10進整数の文字列ではありません: ${JSON.stringify(text)}`)
  const value = Number(text)
  if (!Number.isSafeInteger(value)) throw new Error(`${where} の #bigint が安全な整数の範囲外です: ${text}`)
  return value
}

/** @param {unknown} raw @param {string} where */
export function itfStr(raw, where) {
  if (typeof raw !== "string") throw new Error(`${where} が文字列ではありません: ${JSON.stringify(raw)}`)
  return raw
}

/** @param {unknown} raw @param {string} where */
export function itfBool(raw, where) {
  if (typeof raw !== "boolean") throw new Error(`${where} が真偽値ではありません: ${JSON.stringify(raw)}`)
  return raw
}

/** 空の組。Quint は { "#tup": [] }、Apalache は { tag: "UNIT" } と書く（tests/mbt/itf-parser.ts と同じ）。 @param {unknown} raw @param {string} where */
export function itfUnit(raw, where) {
  if (isPlainObject(raw) && "#tup" in raw) {
    const items = exactObject(raw, ["#tup"], where)["#tup"]
    if (Array.isArray(items) && items.length === 0) return
  } else if (isPlainObject(raw) && "tag" in raw && exactObject(raw, ["tag"], where)["tag"] === "UNIT") {
    return
  }
  throw new Error(`${where} が空の組ではありません: ${JSON.stringify(raw)}`)
}

/** { tag, value } だけのタグ。 @param {unknown} raw @param {string} where @returns {{ tag: string, value: unknown }} */
export function itfTagged(raw, where) {
  const { tag, value } = exactObject(raw, ["tag", "value"], where)
  return { tag: itfStr(tag, `${where}.tag`), value }
}

/** 引数なしの列挙値。許可したタグだけを受け入れる。 @param {unknown} raw @param {string[]} allowed @param {string} where */
export function itfEnum(raw, allowed, where) {
  const { tag, value } = itfTagged(raw, where)
  if (!allowed.includes(tag)) throw new Error(`${where} のタグ ${tag} が ${allowed.join(" / ")} のいずれでもありません`)
  itfUnit(value, `${where}.value`)
  return tag
}

/**
 * タイルの領有 Option: None（空の組）か Some(勢力)。勢力は players の一覧だけを許す。
 * @param {unknown} raw @param {string} where @param {readonly string[]} [players] @returns {string | null}
 */
export function itfOwner(raw, where, players = PLAYERS) {
  const { tag, value } = itfTagged(raw, where)
  if (tag === "None") { itfUnit(value, `${where}.value`); return null }
  if (tag === "Some") {
    const player = itfStr(value, `${where}.value`)
    if (!players.includes(player)) throw new Error(`${where}.value の勢力 ${player} が ${players.join(" / ")} ではありません`)
    return player
  }
  throw new Error(`${where} のタグ ${tag} が None / Some ではありません`)
}

/** 集合。要素を decodeItem で読み、重複を拒否する。 @template T @param {unknown} raw @param {(item: unknown, where: string) => T} decodeItem @param {string} where @returns {T[]} */
export function itfSet(raw, decodeItem, where) {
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
export function itfMap(raw, decodeKey, where) {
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
export function variable(state, name) {
  const keys = Object.keys(state).filter((candidate) => candidate === name || candidate.endsWith(`::${name}`))
  if (keys.length === 0) throw new Error(`変数 ${name} がありません`)
  if (keys.length > 1) throw new Error(`変数 ${name} が複数あります: ${keys.join(", ")}`)
  return state[/** @type {string} */ (keys[0])]
}

/** @template T, U @param {Record<string, T>} record @param {(value: T, key: string) => U} fn @returns {Record<string, U>} */
export const mapValues = (record, fn) => Object.fromEntries(Object.entries(record).map(([key, value]) => [key, fn(value, key)]))

/** @param {unknown} value @param {string[]} expected @param {string} where */
export function expectKeys(value, expected, where) {
  if (value === null || typeof value !== "object") throw new Error(`${where} が record / map ではありません`)
  const keys = Object.keys(value).sort()
  const want = [...expected].sort()
  if (JSON.stringify(keys) !== JSON.stringify(want)) throw new Error(`${where} のキー ${JSON.stringify(keys)} が ${JSON.stringify(want)} と一致しません`)
}
