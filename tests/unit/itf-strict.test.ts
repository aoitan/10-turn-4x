import { describe, expect, it } from "vitest"
import {
  exactObject,
  expectKeys,
  isPlainObject,
  itfBool,
  itfEnum,
  itfInt,
  itfMap,
  itfOwner,
  itfSet,
  itfStr,
  itfTagged,
  itfUnit,
  mapValues,
  parseStrictItfJson,
  parseStrictJson,
  variable,
} from "../../scripts/itf-strict.mjs"

// F1・F2 の独立チェッカーが共有する、生 ITF の厳格デコード用プリミティブの単体テスト。

const int = (n: number | string) => ({ "#bigint": String(n) })
const unit = { "#tup": [] }

describe("itf-strict: スカラー", () => {
  it("isPlainObject は配列と null を拒否する", () => {
    expect(isPlainObject({})).toBe(true)
    expect(isPlainObject([])).toBe(false)
    expect(isPlainObject(null)).toBe(false)
    expect(isPlainObject("x")).toBe(false)
  })

  it("exactObject は余分なキー・欠けたキーを拒否する", () => {
    expect(exactObject({ a: 1 }, ["a"], "x")).toEqual({ a: 1 })
    expect(() => exactObject({ a: 1, b: 2 }, ["a"], "x")).toThrow(/キー/)
    expect(() => exactObject({}, ["a"], "x")).toThrow(/キー/)
    expect(() => exactObject([], ["a"], "x")).toThrow(/オブジェクトではありません/)
  })

  it("itfInt は #bigint の10進整数文字列だけを許す", () => {
    expect(itfInt(int(-3), "n")).toBe(-3)
    expect(() => itfInt(3, "n")).toThrow()
    expect(() => itfInt({ "#bigint": "1.5" }, "n")).toThrow(/10進整数/)
    expect(() => itfInt({ "#bigint": 3 }, "n")).toThrow(/10進整数/)
    expect(() => itfInt({ "#bigint": "99999999999999999999" }, "n")).toThrow(/安全な整数/)
    expect(() => itfInt({ "#bigint": "1", extra: 1 }, "n")).toThrow(/キー/)
  })

  it("itfStr・itfBool は型の違う値を拒否する", () => {
    expect(itfStr("A", "s")).toBe("A")
    expect(() => itfStr(1, "s")).toThrow(/文字列/)
    expect(itfBool(false, "b")).toBe(false)
    expect(() => itfBool("false", "b")).toThrow(/真偽値/)
  })

  it("itfUnit は Quint と Apalache の空の組だけを許す", () => {
    expect(() => itfUnit(unit, "u")).not.toThrow()
    expect(() => itfUnit({ tag: "UNIT" }, "u")).not.toThrow()
    expect(() => itfUnit({ "#tup": [int(1)] }, "u")).toThrow(/空の組/)
    expect(() => itfUnit({ tag: "OTHER" }, "u")).toThrow(/空の組/)
    expect(() => itfUnit(null, "u")).toThrow(/空の組/)
  })
})

describe("itf-strict: タグ・列挙・Option", () => {
  it("itfTagged は tag と value だけを許す", () => {
    expect(itfTagged({ tag: "X", value: 1 }, "t")).toEqual({ tag: "X", value: 1 })
    expect(() => itfTagged({ tag: "X" }, "t")).toThrow(/キー/)
    expect(() => itfTagged({ tag: 1, value: unit }, "t")).toThrow(/文字列/)
  })

  it("itfEnum は許可したタグと空の組だけを許す", () => {
    expect(itfEnum({ tag: "Playing", value: unit }, ["Playing", "Finished"], "e")).toBe("Playing")
    expect(() => itfEnum({ tag: "Paused", value: unit }, ["Playing"], "e")).toThrow(/いずれでもありません/)
    expect(() => itfEnum({ tag: "Playing", value: int(1) }, ["Playing"], "e")).toThrow(/空の組/)
  })

  it("itfOwner は None と既定の勢力 A / B の Some だけを許す", () => {
    expect(itfOwner({ tag: "None", value: unit }, "o")).toBeNull()
    expect(itfOwner({ tag: "Some", value: "B" }, "o")).toBe("B")
    expect(() => itfOwner({ tag: "Some", value: "C" }, "o")).toThrow(/勢力/)
    expect(() => itfOwner({ tag: "None", value: "A" }, "o")).toThrow(/空の組/)
    expect(() => itfOwner({ tag: "Maybe", value: unit }, "o")).toThrow(/None \/ Some/)
  })

  it("itfOwner は勢力の一覧を引数で変えられる", () => {
    expect(itfOwner({ tag: "Some", value: "C" }, "o", ["C"])).toBe("C")
    expect(() => itfOwner({ tag: "Some", value: "A" }, "o", ["C"])).toThrow(/勢力/)
  })
})

describe("itf-strict: 集合・map・変数", () => {
  it("itfSet は要素を型どおりに読み、重複を拒否する", () => {
    expect(itfSet({ "#set": [int(1), int(2)] }, itfInt, "s")).toEqual([1, 2])
    expect(() => itfSet({ "#set": [int(1), int(1)] }, itfInt, "s")).toThrow(/重複/)
    expect(() => itfSet({ "#set": [1] }, itfInt, "s")).toThrow()
    expect(() => itfSet({ "#set": {} }, itfInt, "s")).toThrow(/配列/)
    expect(() => itfSet([int(1)], itfInt, "s")).toThrow()
  })

  it("itfMap は重複キー・異型キー・2要素でない項目を拒否する", () => {
    expect(itfMap({ "#map": [[int(0), "x"], [int(1), "y"]] }, itfInt, "m")).toEqual({ 0: "x", 1: "y" })
    expect(() => itfMap({ "#map": [[int(0), "x"], [int(0), "y"]] }, itfInt, "m")).toThrow(/重複/)
    expect(() => itfMap({ "#map": [["0", "x"]] }, itfInt, "m")).toThrow()
    expect(() => itfMap({ "#map": [[int(0)]] }, itfInt, "m")).toThrow(/2要素/)
    expect(() => itfMap({ "#map": {} }, itfInt, "m")).toThrow(/配列/)
  })

  it("variable は名前か接頭辞つきの末尾名でちょうど1つ引く", () => {
    expect(variable({ tiles: 1 }, "tiles")).toBe(1)
    expect(variable({ "m::tiles": 2 }, "tiles")).toBe(2)
    expect(() => variable({}, "tiles")).toThrow(/ありません/)
    expect(() => variable({ tiles: 1, "m::tiles": 2 }, "tiles")).toThrow(/複数/)
  })

  it("mapValues と expectKeys", () => {
    expect(mapValues({ a: 1, b: 2 }, (v, k) => `${k}${v}`)).toEqual({ a: "a1", b: "b2" })
    expect(() => expectKeys({ b: 1, a: 2 }, ["a", "b"], "r")).not.toThrow()
    expect(() => expectKeys({ a: 1 }, ["a", "b"], "r")).toThrow(/一致しません/)
    expect(() => expectKeys(null, ["a"], "r")).toThrow(/record/)
  })
})

// M3-A01-S03: 標準 JSON.parse は同じオブジェクトの重複メンバーを後勝ちで上書きするので、テキストの段階で拒否する。
describe("itf-strict: parseStrictJson（生 JSON の重複メンバー拒否）", () => {
  it("strictJsonAcceptTest: 重複のない JSON は JSON.parse と同じ値を返す", () => {
    const text = '{"a":1,"b":[{"a":2},{"a":3}],"c":{"d":true,"e":null,"f":-1.5e2}}'
    expect(parseStrictJson(text, "x")).toEqual(JSON.parse(text))
    expect(parseStrictJson("[1,2,3]", "x")).toEqual([1, 2, 3])
    expect(parseStrictJson('"s"', "x")).toBe("s")
  })

  it("strictJsonTopLevelDuplicateTest: トップレベルの重複キーを拒否する", () => {
    expect(() => parseStrictJson('{"a":1,"a":2}', "x")).toThrow(/重複/)
    expect(() => parseStrictJson('{"vars":[],"states":[],"states":[]}', "x")).toThrow(/states/)
  })

  it("strictJsonStateTurnDuplicateTest: 状態0の …::turn の重複を拒否する（上書きで元の ITF と同じになる形）", () => {
    const text = '{"vars":["m::turn"],"states":[{"#meta":{"index":0},"m::turn":{"#bigint":"999"},"m::turn":{"#bigint":"1"}}]}'
    expect(JSON.parse(text).states[0]["m::turn"]).toEqual({ "#bigint": "1" })
    expect(() => parseStrictJson(text, "W0-01")).toThrow(/W0-01.*\$\.states\[0\].*m::turn/)
  })

  it("strictJsonNestedDuplicateTest: 配列・オブジェクトの入れ子の中の重複キーを拒否する", () => {
    expect(() => parseStrictJson('{"a":[{"b":{"c":1,"c":1}}]}', "x")).toThrow(/\$\.a\[0\]\.b/)
    expect(() => parseStrictJson('[{"x":1},{"y":1,"y":2}]', "x")).toThrow(/\$\[1\]/)
  })

  it("strictJsonEscapedDuplicateTest: エスケープの違う同じキー（デコード後に一致）を拒否する", () => {
    expect(() => parseStrictJson('{"\\u0061":1,"a":2}', "x")).toThrow(/重複/)
    expect(() => parseStrictJson('{"\\/":1,"/":2}', "x")).toThrow(/重複/)
    expect(() => parseStrictJson('{"\\ud83d\\ude00":1,"\u{1F600}":2}', "x")).toThrow(/重複/)
  })

  it("strictJsonStringValueTest: 文字列値の中のオブジェクト風テキストや別オブジェクトの同名キーは受理する", () => {
    const text = JSON.stringify({ a: '{"a":1,"a":2}', b: { a: 1 }, c: [{ a: 1 }, { a: 2 }], "d\\\"": '\\"' })
    expect(parseStrictJson(text, "x")).toEqual(JSON.parse(text))
    expect(parseStrictJson('{"a":"x\\"y","b":1}', "x")).toEqual({ a: 'x"y', b: 1 })
  })

  it("strictJsonSyntaxErrorTest: JSON として不正なテキストと文字列以外を拒否する", () => {
    expect(() => parseStrictJson('{"a":1,', "x")).toThrow()
    expect(() => parseStrictJson('{"a":"unterminated}', "x")).toThrow()
    expect(() => parseStrictJson(undefined as unknown as string, "x")).toThrow(/文字列/)
  })

  it("strictItfJsonTest: parseStrictItfJson は states 配列を持つオブジェクトだけを受理する", () => {
    expect(parseStrictItfJson('{"vars":[],"states":[{}]}', "x").states).toEqual([{}])
    expect(() => parseStrictItfJson('{"vars":[]}', "x")).toThrow(/states/)
    expect(() => parseStrictItfJson("[]", "x")).toThrow(/オブジェクト/)
    expect(() => parseStrictItfJson('{"states":[{"a":1,"a":1}]}', "x")).toThrow(/重複/)
  })
})
