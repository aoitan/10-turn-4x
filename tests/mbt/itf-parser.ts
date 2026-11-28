// ITF（Informal Trace Format, Apalache ADR-015）の薄いパーサー。
// Quint 0.34.0 の `quint run --mbt` と Apalache の反例ITFを読む。
//
// 生テキストは parseItfTraceText で読む（JSON メンバーの重複を JSON.parse の上書きより前に拒否する。M3-A01-S03）。
//
// 制約: ITFでは variant と「tag と value だけを持つ record」を区別できない。
// そのため、この2フィールドだけの record をモデルで使わないこと。

import { parseStrictJson } from "../../scripts/itf-strict.mjs"

export { parseStrictJson }

export type ItfValue =
  | { readonly kind: "bool"; readonly value: boolean }
  | { readonly kind: "int"; readonly value: bigint }
  | { readonly kind: "str"; readonly value: string }
  | { readonly kind: "list"; readonly items: readonly ItfValue[] }
  | { readonly kind: "tup"; readonly items: readonly ItfValue[] }
  | { readonly kind: "set"; readonly items: readonly ItfValue[] }
  | { readonly kind: "map"; readonly entries: ReadonlyArray<readonly [ItfValue, ItfValue]> }
  | { readonly kind: "record"; readonly fields: ReadonlyMap<string, ItfValue> }
  | { readonly kind: "variant"; readonly tag: string; readonly value: ItfValue }

type ItfKind = ItfValue["kind"]
type ItfOf<K extends ItfKind> = Extract<ItfValue, { kind: K }>

export type MbtInfo = {
  readonly actionTaken: string
  /** その遷移で選ばれた値だけを持つ（Noneは含めない）。 */
  readonly nondetPicks: ReadonlyMap<string, ItfValue>
}

export type ItfState = {
  readonly variables: ReadonlyMap<string, ItfValue>
  /** `--mbt` なしのトレースやApalacheの反例では undefined。 */
  readonly mbt: MbtInfo | undefined
}

export type ItfTrace = {
  readonly vars: readonly string[]
  readonly states: readonly ItfState[]
}

export class ItfDecodeError extends Error {
  override readonly name = "ItfDecodeError"

  constructor(path: string, message: string) {
    super(`${path}: ${message}`)
  }
}

const ACTION_TAKEN = "mbt::actionTaken"
const NONDET_PICKS = "mbt::nondetPicks"
const INTEGER = /^-?\d+$/

function isObject(raw: unknown): raw is Record<string, unknown> {
  return typeof raw === "object" && raw !== null && !Array.isArray(raw)
}

function requireArray(raw: unknown, path: string): readonly unknown[] {
  if (!Array.isArray(raw)) throw new ItfDecodeError(path, "配列ではありません")
  return raw
}

function decodeItems(raw: unknown, path: string): ItfValue[] {
  return requireArray(raw, path).map((item, index) => decodeItfValue(item, `${path}[${index}]`))
}

function decodeSpecial(key: string, raw: unknown, path: string): ItfValue {
  switch (key) {
    case "#bigint":
      if (typeof raw !== "string" || !INTEGER.test(raw)) {
        throw new ItfDecodeError(path, `#bigint が10進整数の文字列ではありません: ${JSON.stringify(raw)}`)
      }
      return { kind: "int", value: BigInt(raw) }
    case "#tup":
      return { kind: "tup", items: decodeItems(raw, path) }
    case "#set":
      return { kind: "set", items: decodeItems(raw, path) }
    case "#map":
      return {
        kind: "map",
        entries: requireArray(raw, path).map((entry, index) => {
          const entryPath = `${path}[${index}]`
          const pair = requireArray(entry, entryPath)
          if (pair.length !== 2) throw new ItfDecodeError(entryPath, "キーと値の2要素ではありません")
          return [decodeItfValue(pair[0], `${entryPath}.key`), decodeItfValue(pair[1], `${entryPath}.value`)] as const
        }),
      }
    default:
      throw new ItfDecodeError(path, `未対応のITF表現です: ${key}`)
  }
}

export function decodeItfValue(raw: unknown, path = "$"): ItfValue {
  if (typeof raw === "boolean") return { kind: "bool", value: raw }
  if (typeof raw === "string") return { kind: "str", value: raw }
  if (typeof raw === "number") {
    if (!Number.isSafeInteger(raw)) throw new ItfDecodeError(path, `安全な整数ではありません: ${raw}`)
    return { kind: "int", value: BigInt(raw) }
  }
  if (Array.isArray(raw)) return { kind: "list", items: decodeItems(raw, path) }
  if (!isObject(raw)) throw new ItfDecodeError(path, `ITFの値ではありません: ${String(raw)}`)

  const keys = Object.keys(raw)
  const special = keys.find((key) => key.startsWith("#"))
  if (special !== undefined) {
    if (keys.length !== 1) throw new ItfDecodeError(path, `${special} に余分なキーがあります: ${keys.join(", ")}`)
    return decodeSpecial(special, raw[special], path)
  }
  // Apalacheは引数なし（空の組）を { tag: "UNIT" } と書く。
  if (keys.length === 1 && raw["tag"] === "UNIT") return { kind: "tup", items: [] }
  if (keys.length === 2 && "tag" in raw && "value" in raw) {
    if (typeof raw["tag"] !== "string") throw new ItfDecodeError(`${path}.tag`, "文字列ではありません")
    return { kind: "variant", tag: raw["tag"], value: decodeItfValue(raw["value"], `${path}.value`) }
  }
  return {
    kind: "record",
    fields: new Map(keys.map((key) => [key, decodeItfValue(raw[key], `${path}.${key}`)])),
  }
}

function expectKind<K extends ItfKind>(value: ItfValue, kind: K): ItfOf<K> {
  if (value.kind !== kind) throw new ItfDecodeError("$", `${kind} を期待しましたが ${value.kind} でした`)
  return value as ItfOf<K>
}

export const asInt = (value: ItfValue): bigint => expectKind(value, "int").value
export const asStr = (value: ItfValue): string => expectKind(value, "str").value
export const asBool = (value: ItfValue): boolean => expectKind(value, "bool").value
export const asTup = (value: ItfValue): readonly ItfValue[] => expectKind(value, "tup").items
export const asSet = (value: ItfValue): readonly ItfValue[] => expectKind(value, "set").items
export const asRecord = (value: ItfValue): ReadonlyMap<string, ItfValue> => expectKind(value, "record").fields
export const asVariant = (value: ItfValue): ItfOf<"variant"> => expectKind(value, "variant")

export function asStrMap(value: ItfValue): ReadonlyMap<string, ItfValue> {
  const result = new Map<string, ItfValue>()
  for (const [rawKey, item] of expectKind(value, "map").entries) {
    const key = asStr(rawKey)
    if (result.has(key)) throw new ItfDecodeError("$", `mapのキーが重複しています: ${key}`)
    result.set(key, item)
  }
  return result
}

export const asList = (value: ItfValue): readonly ItfValue[] => expectKind(value, "list").items

export function asIntMap(value: ItfValue): ReadonlyMap<bigint, ItfValue> {
  const result = new Map<bigint, ItfValue>()
  for (const [rawKey, item] of expectKind(value, "map").entries) {
    const key = asInt(rawKey)
    if (result.has(key)) throw new ItfDecodeError("$", `mapのキーが重複しています: ${key}`)
    result.set(key, item)
  }
  return result
}

export type LocalVariables = {
  /** 先頭のモジュール名（例: f1_turn_witnesses）。接頭辞がなければ空文字。 */
  readonly module: string
  readonly values: ReadonlyMap<string, ItfValue>
}

/**
 * 変数を、最後の `::` より後ろの名前で引けるようにする（T01 §9 #7）。
 * 接頭辞は main モジュールで変わる。末尾の名前の衝突やモジュールの混在は、黙って選ばずに拒否する。
 */
export function localVariables(state: ItfState): LocalVariables {
  const modules = new Set<string>()
  const values = new Map<string, ItfValue>()
  for (const [name, value] of state.variables) {
    const parts = name.split("::")
    const local = parts[parts.length - 1]
    if (values.has(local)) throw new ItfDecodeError("$", `末尾の名前が同じ変数が複数あります: ${local}`)
    values.set(local, value)
    modules.add(parts.length > 1 ? parts[0] : "")
  }
  if (modules.size > 1) throw new ItfDecodeError("$", `変数のモジュールが混在しています: ${[...modules].join(", ")}`)
  return { module: [...modules][0] ?? "", values }
}

export function field(value: ItfValue, name: string): ItfValue {
  const found = asRecord(value).get(name)
  if (found === undefined) throw new ItfDecodeError("$", `フィールドがありません: ${name}`)
  return found
}

function parseMbt(raw: Record<string, unknown>, path: string): MbtInfo | undefined {
  const hasAction = ACTION_TAKEN in raw
  const hasPicks = NONDET_PICKS in raw
  if (!hasAction && !hasPicks) return undefined
  if (hasAction !== hasPicks) throw new ItfDecodeError(path, `${ACTION_TAKEN} と ${NONDET_PICKS} の片方だけがあります`)

  const actionTaken = raw[ACTION_TAKEN]
  if (typeof actionTaken !== "string") throw new ItfDecodeError(`${path}.${ACTION_TAKEN}`, "文字列ではありません")

  const picksPath = `${path}.${NONDET_PICKS}`
  const rawPicks = raw[NONDET_PICKS]
  if (!isObject(rawPicks)) throw new ItfDecodeError(picksPath, "recordではありません")
  const nondetPicks = new Map<string, ItfValue>()
  // record全体を decodeItfValue に渡すと、名前が tag と value だけのときに variant と誤読する。
  for (const [name, rawPick] of Object.entries(rawPicks)) {
    const option = decodeItfValue(rawPick, `${picksPath}.${name}`)
    if (option.kind !== "variant" || (option.tag !== "Some" && option.tag !== "None")) {
      throw new ItfDecodeError(`${picksPath}.${name}`, "Some または None ではありません")
    }
    if (option.tag === "Some") nondetPicks.set(name, option.value)
  }
  return { actionTaken, nondetPicks }
}

function parseState(raw: unknown, vars: readonly string[], path: string): ItfState {
  if (!isObject(raw)) throw new ItfDecodeError(path, "状態がオブジェクトではありません")
  const variables = new Map<string, ItfValue>()
  for (const [name, value] of Object.entries(raw)) {
    if (name === "#meta" || name === ACTION_TAKEN || name === NONDET_PICKS) continue
    if (!vars.includes(name)) throw new ItfDecodeError(`${path}.${name}`, "varsに宣言されていません")
    variables.set(name, decodeItfValue(value, `${path}.${name}`))
  }
  for (const name of vars) {
    if (!variables.has(name)) throw new ItfDecodeError(path, `変数がありません: ${name}`)
  }
  return { variables, mbt: parseMbt(raw, path) }
}

export function parseItfTrace(raw: unknown): ItfTrace {
  if (!isObject(raw)) throw new ItfDecodeError("$", "トレースがオブジェクトではありません")
  const names = requireArray(raw["vars"], "$.vars").map((name, index) => {
    if (typeof name !== "string") throw new ItfDecodeError(`$.vars[${index}]`, "文字列ではありません")
    return name
  })
  // Quint 0.34.0 は --mbt のとき mbt::* を vars に2回書く。
  const vars = [...new Set(names)].filter((name) => name !== ACTION_TAKEN && name !== NONDET_PICKS)
  const rawStates = requireArray(raw["states"], "$.states")
  if (rawStates.length === 0) throw new ItfDecodeError("$.states", "状態が1つもありません")
  return { vars, states: rawStates.map((state, index) => parseState(state, vars, `$.states[${index}]`)) }
}

/** ITF の生テキストを parseStrictJson（重複メンバーの拒否）で読んでから parseItfTrace で解釈する。 */
export function parseItfTraceText(text: string, where = "ITF"): ItfTrace {
  let raw: unknown
  try {
    raw = parseStrictJson(text, where)
  } catch (error) {
    throw new ItfDecodeError("$", error instanceof Error ? error.message : String(error))
  }
  return parseItfTrace(raw)
}
