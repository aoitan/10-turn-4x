import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import fc from "fast-check"
import { describe, expect, it } from "vitest"
import {
  asInt,
  asRecord,
  asSet,
  asStr,
  asStrMap,
  asTup,
  asVariant,
  decodeItfValue,
  field,
  ItfDecodeError,
  parseItfTrace,
  parseItfTraceText,
  type ItfValue,
} from "./itf-parser.ts"

const int = (value: bigint): ItfValue => ({ kind: "int", value })
const str = (value: string): ItfValue => ({ kind: "str", value })
const UNIT: ItfValue = { kind: "tup", items: [] }

describe("decodeItfValue: 基本の値", () => {
  it("真偽値と文字列を読む", () => {
    expect(decodeItfValue(true)).toEqual({ kind: "bool", value: true })
    expect(decodeItfValue("P1")).toEqual(str("P1"))
  })

  it("配列を list として読む", () => {
    expect(decodeItfValue([{ "#bigint": "1" }, "a"])).toEqual({
      kind: "list",
      items: [int(1n), str("a")],
    })
  })

  it("tup・set・map・record を区別して読む", () => {
    expect(decodeItfValue({ "#tup": [{ "#bigint": "1" }, true] })).toEqual({
      kind: "tup",
      items: [int(1n), { kind: "bool", value: true }],
    })
    expect(decodeItfValue({ "#set": ["a"] })).toEqual({ kind: "set", items: [str("a")] })
    expect(decodeItfValue({ "#map": [["a", { "#bigint": "1" }]] })).toEqual({
      kind: "map",
      entries: [[str("a"), int(1n)]],
    })
    expect(decodeItfValue({ hp: { "#bigint": "4" } })).toEqual({
      kind: "record",
      fields: new Map([["hp", int(4n)]]),
    })
  })

  it("tag と value だけを持つ値を variant として読む", () => {
    expect(decodeItfValue({ tag: "Some", value: { "#bigint": "4" } })).toEqual({
      kind: "variant",
      tag: "Some",
      value: int(4n),
    })
  })

  it("Rust評価器とApalacheの引数なしvariantを同じ値として読む", () => {
    const fromRust = decodeItfValue({ tag: "Hold", value: { "#tup": [] } })
    const fromApalache = decodeItfValue({ tag: "Hold", value: { tag: "UNIT" } })
    expect(fromRust).toEqual({ kind: "variant", tag: "Hold", value: UNIT })
    expect(fromApalache).toEqual(fromRust)
  })

  it("tag と value 以外のフィールドもあれば record として読む", () => {
    expect(decodeItfValue({ tag: "a", value: "b", extra: "c" }).kind).toBe("record")
  })
})

describe("decodeItfValue: 境界値", () => {
  it.each([["-1", -1n], ["0", 0n], ["-9007199254740993", -9007199254740993n]])(
    "負数とゼロを読む: %s",
    (raw, expected) => {
      expect(asInt(decodeItfValue({ "#bigint": raw }))).toBe(expected)
    },
  )

  it("Number で丸められる大きな整数を正確に読む", () => {
    const raw = "123456789012345678901234567890"
    expect(asInt(decodeItfValue({ "#bigint": raw }))).toBe(123456789012345678901234567890n)
    expect(asInt(decodeItfValue({ "#bigint": "9007199254740993" }))).toBe(9007199254740993n)
  })

  it("空集合・空map・空tupを読む", () => {
    expect(asSet(decodeItfValue({ "#set": [] }))).toEqual([])
    expect(asStrMap(decodeItfValue({ "#map": [] })).size).toBe(0)
    expect(asTup(decodeItfValue({ "#tup": [] }))).toEqual([])
  })

  it("入れ子のmapと、文字列以外のキーを持つmapを読む", () => {
    const decoded = decodeItfValue({
      "#map": [["outer", { "#map": [[{ "#tup": [{ "#bigint": "0" }, { "#bigint": "1" }] }, { "#set": ["x"] }]] }]],
    })
    const inner = asStrMap(decoded).get("outer")
    expect(inner).toEqual({
      kind: "map",
      entries: [[{ kind: "tup", items: [int(0n), int(1n)] }, { kind: "set", items: [str("x")] }]],
    })
  })

  it("古い形式の数値は安全な整数だけ受け入れる", () => {
    expect(asInt(decodeItfValue(-3))).toBe(-3n)
    expect(() => decodeItfValue(1.5)).toThrow(ItfDecodeError)
    expect(() => decodeItfValue(Number.MAX_SAFE_INTEGER + 1)).toThrow(ItfDecodeError)
  })
})

describe("decodeItfValue: 不正な入力", () => {
  it.each([
    ["null", null],
    ["undefined", undefined],
    ["空のbigint", { "#bigint": "" }],
    ["小数のbigint", { "#bigint": "1.5" }],
    ["16進のbigint", { "#bigint": "0x10" }],
    ["数値型のbigint", { "#bigint": 1 }],
    ["配列でないset", { "#set": "a" }],
    ["組が2要素でないmap", { "#map": [["a"]] }],
    ["未対応の#キー", { "#unserializable": "Int" }],
    ["余分なキーを持つ#tup", { "#tup": [], extra: 1 }],
    ["文字列でないtag", { tag: 1, value: "a" }],
  ])("拒否する: %s", (_label, raw) => {
    expect(() => decodeItfValue(raw)).toThrow(ItfDecodeError)
  })

  it("エラーに問題の場所を含める", () => {
    expect(() => decodeItfValue({ units: { "#map": [["P1", { hp: { "#bigint": "x" } }]] } })).toThrow(
      /\$\.units\[0\]\.value\.hp/,
    )
  })
})

describe("型付きの取り出し", () => {
  it("種類が違う値の取り出しを拒否する", () => {
    expect(() => asInt(str("1"))).toThrow(/int/)
    expect(() => asStr(int(1n))).toThrow(/str/)
    expect(() => asRecord(UNIT)).toThrow(/record/)
    expect(() => asVariant(UNIT)).toThrow(/variant/)
    expect(() => asSet(UNIT)).toThrow(/set/)
  })

  it("存在しないフィールドを拒否する", () => {
    expect(() => field(decodeItfValue({ hp: { "#bigint": "1" } }), "pos")).toThrow(/pos/)
  })

  it("重複キーを持つmapを黙って上書きしない", () => {
    const duplicated = decodeItfValue({ "#map": [["a", true], ["a", false]] })
    expect(() => asStrMap(duplicated)).toThrow(/a/)
  })
})

describe("parseItfTrace", () => {
  const state = (extra: Record<string, unknown>) => ({ "#meta": { index: 0 }, x: { "#bigint": "1" }, ...extra })
  const picks = { hp: { tag: "Some", value: { "#bigint": "4" } }, cmd: { tag: "None", value: { "#tup": [] } } }
  const mbt = { "mbt::actionTaken": "init", "mbt::nondetPicks": picks }

  it("actionTaken と nondetPicks を状態変数から分けて読む", () => {
    const trace = parseItfTrace({ vars: ["x"], states: [state(mbt)] })
    const [first] = trace.states
    expect([...first!.variables.keys()]).toEqual(["x"])
    expect(first!.mbt?.actionTaken).toBe("init")
    expect(first!.mbt?.nondetPicks.get("hp")).toEqual(int(4n))
    expect(first!.mbt?.nondetPicks.has("cmd")).toBe(false)
  })

  it("Someが値として引数なしvariantを持つ場合も読む", () => {
    const raw = { cmd: { tag: "Some", value: { tag: "None", value: { "#tup": [] } } } }
    const trace = parseItfTrace({ vars: ["x"], states: [state({ ...mbt, "mbt::nondetPicks": raw })] })
    expect(trace.states[0]!.mbt?.nondetPicks.get("cmd")).toEqual({ kind: "variant", tag: "None", value: UNIT })
  })

  it("MBT情報のないトレース（Apalacheの反例）を読む", () => {
    expect(parseItfTrace({ vars: ["x"], states: [state({})] }).states[0]!.mbt).toBeUndefined()
  })

  it("varsの重複とMBTの名前を取り除く", () => {
    const vars = ["x", "mbt::actionTaken", "mbt::nondetPicks", "mbt::actionTaken", "x"]
    expect(parseItfTrace({ vars, states: [state(mbt)] }).vars).toEqual(["x"])
  })

  it.each([
    ["statesがない", { vars: ["x"] }],
    ["statesが空", { vars: ["x"], states: [] }],
    ["varsがない", { states: [state({})] }],
    ["宣言した変数が状態にない", { vars: ["x", "y"], states: [state({})] }],
    ["宣言のない変数が状態にある", { vars: ["x"], states: [state({ y: true })] }],
    ["actionTakenが文字列でない", { vars: ["x"], states: [state({ ...mbt, "mbt::actionTaken": 1 })] }],
    ["nondetPicksだけがある", { vars: ["x"], states: [state({ "mbt::nondetPicks": picks })] }],
    ["nondetPicksがOptionでない", { vars: ["x"], states: [state({ ...mbt, "mbt::nondetPicks": { a: true } })] }],
    ["nondetPicksのtagが未知", { vars: ["x"], states: [state({ ...mbt, "mbt::nondetPicks": { a: { tag: "Maybe", value: true } } })] }],
  ])("拒否する: %s", (_label, raw) => {
    expect(() => parseItfTrace(raw)).toThrow(ItfDecodeError)
  })
})

describe("poc_minimal の生成トレース", () => {
  const path = fileURLToPath(new URL("../../artifacts/poc.itf.json", import.meta.url))
  const load = () => parseItfTraceText(readFileSync(path, "utf8"), "poc.itf.json")

  it("状態変数と全状態のMBT情報を読む", () => {
    const trace = load()
    expect([...trace.vars].sort()).toEqual(["conflictNodes", "lastOutcome", "units"])
    expect(trace.states.length).toBeGreaterThanOrEqual(2)
    expect(trace.states[0]!.mbt?.actionTaken).toBe("init")
    for (const state of trace.states.slice(1)) {
      expect(["resolveSlot", "stayFinished"]).toContain(state.mbt?.actionTaken)
    }
  })

  it("initのnondetPicksが初期HPと一致する", () => {
    const [first] = load().states
    const units = asStrMap(first!.variables.get("units")!)
    for (const [unitId, pick] of [["P1", "hp1"], ["P2", "hp2"]] as const) {
      const picked = first!.mbt!.nondetPicks.get(pick)
      expect(asInt(field(units.get(unitId)!, "hp"))).toBe(asInt(picked!))
    }
  })

  it("双方が前進を選んだ枠でだけ、新しい競合または競合の結果になる", () => {
    const { states } = load()
    const slots = states.filter((state) => state.mbt?.actionTaken === "resolveSlot")
    expect(slots.length).toBeGreaterThan(0)
    for (const slot of slots) {
      const picks = slot.mbt!.nondetPicks
      const commands = ["cmd1", "cmd2"].map((name) => asVariant(picks.get(name)!).tag)
      const bothAdvance = commands.every((tag) => tag === "Advance")
      const outcome = asVariant(slot.variables.get("lastOutcome")!).tag
      expect(["PushedBack", "SoleSurvivor", "MutualKill"].includes(outcome)).toBe(bothAdvance)
      if (bothAdvance) expect(asSet(slot.variables.get("conflictNodes")!).map(asInt)).toContain(1n)
    }
  })
})

describe("fast-check", () => {
  const { value: arbitraryValue } = fc.letrec<{ value: ItfValue }>((tie) => ({
    value: fc.oneof(
      { depthSize: "small", withCrossShrink: true },
      fc.boolean().map((value): ItfValue => ({ kind: "bool", value })),
      fc.bigInt().map(int),
      fc.string().map(str),
      fc.array(tie("value"), { maxLength: 4 }).map((items): ItfValue => ({ kind: "list", items })),
      fc.array(tie("value"), { maxLength: 4 }).map((items): ItfValue => ({ kind: "tup", items })),
      fc.array(tie("value"), { maxLength: 4 }).map((items): ItfValue => ({ kind: "set", items })),
      fc
        .array(fc.tuple(tie("value"), tie("value")), { maxLength: 4 })
        .map((entries): ItfValue => ({ kind: "map", entries })),
      // Quintの識別子に合わせる。tag/valueを含む record は variant と区別できないため除く。
      fc
        .uniqueArray(
          fc.tuple(
            fc.stringMatching(/^[a-zA-Z_][a-zA-Z0-9_]{0,8}$/).filter((name) => name !== "tag" && name !== "value"),
            tie("value"),
          ),
          { minLength: 1, maxLength: 4, selector: ([name]) => name },
        )
        .map((fields): ItfValue => ({ kind: "record", fields: new Map(fields) })),
      fc
        .tuple(fc.string({ minLength: 1 }), tie("value"))
        .map(([tag, value]): ItfValue => ({ kind: "variant", tag, value })),
    ),
  }))

  function encode(value: ItfValue): unknown {
    switch (value.kind) {
      case "bool":
      case "str":
        return value.value
      case "int":
        return { "#bigint": value.value.toString() }
      case "list":
        return value.items.map(encode)
      case "tup":
        return { "#tup": value.items.map(encode) }
      case "set":
        return { "#set": value.items.map(encode) }
      case "map":
        return { "#map": value.entries.map(([key, item]) => [encode(key), encode(item)]) }
      case "record":
        return Object.fromEntries([...value.fields].map(([name, item]) => [name, encode(item)]))
      case "variant":
        return { tag: value.tag, value: encode(value.value) }
    }
  }

  it("任意のITF値をJSON経由で往復しても値が変わらない", () => {
    fc.assert(
      fc.property(arbitraryValue, (value) => {
        expect(decodeItfValue(JSON.parse(JSON.stringify(encode(value))))).toEqual(value)
      }),
      { numRuns: 300 },
    )
  })
})
