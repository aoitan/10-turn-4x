// F1 の ITF 照合（T03）で足したパーサーの補助。基本の読み取りは itf-smoke.test.ts が確かめる。
import { describe, expect, it } from "vitest"
import { duplicateFirstTurn } from "../unit/helpers/duplicate-json.ts"
import { asIntMap, asList, decodeItfValue, ItfDecodeError, localVariables, parseItfTrace, parseItfTraceText, parseStrictJson } from "./itf-parser.ts"

const traceOf = (variables: Record<string, unknown>) =>
  parseItfTrace({ vars: Object.keys(variables), states: [variables] }).states[0]

describe("asList・asIntMap", () => {
  it("listReadTest: 配列を読み、集合や組は拒否する", () => {
    expect(asList(decodeItfValue(["a"]))).toEqual([{ kind: "str", value: "a" }])
    expect(() => asList(decodeItfValue({ "#set": [] }))).toThrow(ItfDecodeError)
    expect(() => asList(decodeItfValue({ "#tup": [] }))).toThrow(ItfDecodeError)
  })

  it("intMapReadTest: 整数キーの map を読み、重複キーと文字列キーは拒否する", () => {
    const one = [{ "#bigint": "1" }, "x"]
    expect(asIntMap(decodeItfValue({ "#map": [one] }))).toEqual(new Map([[1n, { kind: "str", value: "x" }]]))
    expect(() => asIntMap(decodeItfValue({ "#map": [one, one] }))).toThrow(ItfDecodeError)
    expect(() => asIntMap(decodeItfValue({ "#map": [["1", "x"]] }))).toThrow(ItfDecodeError)
  })
})

describe("localVariables: 接頭辞に依存しない変数名の解決（T01 §9 #7）", () => {
  it.each(["f1_turn_movement", "f1_turn_witnesses"])("localNameTest: %s の接頭辞を外して末尾の名前で引ける", (main) => {
    const found = localVariables(traceOf({ [`${main}::f1_machine::turn`]: { "#bigint": "3" } }))
    expect(found.module).toBe(main)
    expect(found.values.get("turn")).toEqual({ kind: "int", value: 3n })
  })

  it("localNameWithoutPrefixTest: 接頭辞のない変数は module が空文字になる", () => {
    const found = localVariables(traceOf({ turn: { "#bigint": "3" } }))
    expect(found.module).toBe("")
    expect([...found.values.keys()]).toEqual(["turn"])
  })

  it("ambiguousLocalNameTest: 末尾が同じ変数が2つあれば、黙って片方を選ばずに拒否する", () => {
    expect(() => localVariables(traceOf({ "m::a::turn": true, "m::b::turn": true }))).toThrow(ItfDecodeError)
  })

  it("mixedModuleTest: 接頭辞のモジュールが混ざっていれば拒否する", () => {
    expect(() => localVariables(traceOf({ "m::a::turn": true, "n::a::slot": true }))).toThrow(ItfDecodeError)
  })
})

// M3-A01-S03: MBT の生 ITF テキストも、JSON.parse の上書きより前に JSON メンバーの重複を拒否する。
describe("parseItfTraceText", () => {
  const text = JSON.stringify({ vars: ["m::turn"], states: [{ "#meta": { index: 0 }, "m::turn": { "#bigint": "1" } }] })
  it("itfTextAcceptTest: 重複のないテキストは parseItfTrace と同じ結果", () => {
    expect(parseItfTraceText(text, "t")).toEqual(parseItfTrace(JSON.parse(text)))
    expect(parseStrictJson('{"a":1}', "t")).toEqual({ a: 1 })
  })
  it("itfTextDuplicateTurnTest: 状態0の m::turn を重複させたテキストを ItfDecodeError で拒否する", () => {
    const forged = duplicateFirstTurn(text)
    expect(parseItfTrace(JSON.parse(forged))).toEqual(parseItfTrace(JSON.parse(text)))
    expect(() => parseItfTraceText(forged, "t")).toThrow(ItfDecodeError)
    expect(() => parseItfTraceText(forged, "t")).toThrow(/重複/)
  })
})
