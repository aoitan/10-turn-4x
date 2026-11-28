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
