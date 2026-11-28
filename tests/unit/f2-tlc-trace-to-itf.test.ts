import { describe, expect, it } from "vitest"
import { duplicateFirstTurn } from "./helpers/duplicate-json.ts"
import { checkSupplyWitness } from "../../scripts/f2-supply-witness.mjs"
import { convertF2TlcTraceToItf, convertTlcTraceText } from "../../scripts/tlc-trace-to-itf.mjs"

// M3 F2（f2_supply_machine の12変数）の TLC `-dumpTrace json` → 厳格 ITF 変換（ADR-M3-01）。
// TLC の生の形（整数は数値、集合は配列、map と record はオブジェクト、Variant は { タグ: 値 }）で
// W2-02（A が 1 を領有後、B1 が 2 へ進入して 1 が飛び地になる）の4状態を組み立て、変換結果を独立チェッカーへ渡す。

const P = "f2_witnesses_land_f2_supply_machine_"
const NONE = { None: { tag: "UNIT" } }
const UNIT = { tag: "UNIT" }

type RawUnit = { owner: string; pos: number; mp: number; actedThisTurn: boolean; visitedThisTurn: number[] }
type RawTile = { owner: unknown; traffic: number; hasRoad: boolean }

const rest = (owner: string, pos: number): RawUnit => ({ owner, pos, mp: 0, actedThisTurn: false, visitedThisTurn: [] })
const fresh = (owner: string, pos: number): RawUnit => ({ owner, pos, mp: 2, actedThisTurn: false, visitedThisTurn: [pos] })
const tile = (owner: string | null, traffic = 0): RawTile => ({ owner: owner === null ? NONE : { Some: owner }, traffic, hasRoad: traffic >= 2 })

const T0: Record<string, RawTile> = {
  "0": tile(null), "1": tile(null), "2": tile("A"), "3": tile("A"), "4": tile("B"), "5": tile("B"), "6": tile(null), "7": tile(null),
}
const T1 = { ...T0, "1": tile(null, 1) }
const T2 = { ...T1, "1": tile("A", 1) }
const T3 = { ...T2, "2": tile("A", 1) }
const entries = (ones: number[]) => Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7].map((t) => [String(t), ones.includes(t) ? 1 : 0]))
const conn = (a: number[], b: number[]) => ({ A: a, B: b })

function state(o: {
  turn?: number; active: string; slots: number; units: Record<string, RawUnit>; tiles: Record<string, RawTile>
  connected: { A: number[]; B: number[] }; entries: number[]; prevTiles: Record<string, RawTile>
  prevConnected: { A: number[]; B: number[] }; cut: { A: number[]; B: number[] }
}): Record<string, unknown> {
  return {
    [`${P}turn`]: o.turn ?? 1,
    [`${P}activePlayer`]: o.active,
    [`${P}remainingSlots`]: o.slots,
    [`${P}status`]: { Playing: UNIT },
    [`${P}winner`]: { NoWinner: UNIT },
    [`${P}units`]: o.units,
    [`${P}tiles`]: o.tiles,
    [`${P}connected`]: o.connected,
    [`${P}supplyReach`]: o.connected,
    [`${P}actualEntries`]: entries(o.entries),
    [`${P}prevTiles`]: o.prevTiles,
    [`${P}prevConnected`]: o.prevConnected,
    [`${P}cutTiles`]: o.cut,
  }
}

function sampleW202TlcTrace() {
  const c0 = conn([2, 3], [4, 5])
  const c2 = conn([1, 2, 3], [4, 5])
  const none = conn([], [])
  const states: [number, Record<string, any>][] = [
    [1, state({
      active: "A", slots: 2, units: { A0: fresh("A", 3), A1: fresh("A", 2), B0: rest("B", 4), B1: rest("B", 5) },
      tiles: T0, connected: c0, entries: [], prevTiles: T0, prevConnected: c0, cut: none,
    })],
    [2, state({
      active: "A", slots: 1,
      units: { A0: fresh("A", 3), A1: { owner: "A", pos: 1, mp: 1, actedThisTurn: true, visitedThisTurn: [2, 1] }, B0: rest("B", 4), B1: rest("B", 5) },
      tiles: T1, connected: c0, entries: [1], prevTiles: T0, prevConnected: c0, cut: none,
    })],
    [3, state({
      active: "B", slots: 2, units: { A0: rest("A", 3), A1: rest("A", 1), B0: fresh("B", 4), B1: fresh("B", 5) },
      tiles: T2, connected: c2, entries: [1], prevTiles: T1, prevConnected: c0, cut: none,
    })],
    [4, state({
      active: "B", slots: 1,
      units: { A0: rest("A", 3), A1: rest("A", 1), B0: fresh("B", 4), B1: { owner: "B", pos: 2, mp: 1, actedThisTurn: true, visitedThisTurn: [5, 2] } },
      tiles: T3, connected: conn([3], [4, 5]), entries: [1, 2], prevTiles: T2, prevConnected: c2, cut: conn([1, 2], []),
    })],
  ]
  const vars = [
    "status", "units", "tiles", "connected", "prevTiles", "prevConnected", "cutTiles",
    "turn", "activePlayer", "remainingSlots", "winner", "supplyReach", "actualEntries",
  ].map((name) => `${P}${name}`)
  return { vars, counterexample: { action: [], state: states } }
}

const V = (name: string) => `f2_witnesses_land::f2_supply_machine::${name}`

describe("convertF2TlcTraceToItf", () => {
  it("F2 の TLC JSON トレースを厳格な ITF へ変換し、独立チェッカー（W2-02）を通過する", () => {
    const itf = convertF2TlcTraceToItf(sampleW202TlcTrace())
    expect(itf["#meta"].format).toBe("ITF")
    expect(itf.vars).toHaveLength(13)
    expect(itf.vars).toContain(V("supplyReach"))
    expect(itf.states).toHaveLength(4)

    const s1 = itf.states[1]!
    expect(s1[V("turn")]).toEqual({ "#bigint": "1" })
    expect(s1[V("status")]).toEqual({ tag: "Playing", value: { tag: "UNIT" } })
    // 集合は整数昇順に正規化する。
    expect(s1[V("units")]["#map"][1]).toEqual([
      "A1",
      { actedThisTurn: true, mp: { "#bigint": "1" }, owner: "A", pos: { "#bigint": "1" }, visitedThisTurn: { "#set": [{ "#bigint": "1" }, { "#bigint": "2" }] } },
    ])
    expect(s1[V("tiles")]["#map"][1]).toEqual([
      { "#bigint": "1" },
      { hasRoad: false, owner: { tag: "None", value: { tag: "UNIT" } }, traffic: { "#bigint": "1" } },
    ])
    expect(s1[V("connected")]).toEqual({ "#map": [["A", { "#set": [{ "#bigint": "2" }, { "#bigint": "3" }] }], ["B", { "#set": [{ "#bigint": "4" }, { "#bigint": "5" }] }]] })
    expect(s1[V("actualEntries")]["#map"][1]).toEqual([{ "#bigint": "1" }, { "#bigint": "1" }])

    expect(checkSupplyWitness("W2-02", itf.states)).toContain("反例4状態（BOARD_2X4_HEX）")
  })

  it("変数名の接頭辞（main モジュール名）を問わず f2_supply_machine の変数を読む", () => {
    const raw = JSON.parse(JSON.stringify(sampleW202TlcTrace()).replaceAll("f2_witnesses_land_", "f2_witnesses_sea_"))
    const itf = convertF2TlcTraceToItf(raw)
    expect(itf.vars).toContain("f2_witnesses_sea::f2_supply_machine::cutTiles")
  })

  it("必須変数の欠損・未知の変数・F1 の変数名を拒否する", () => {
    const missing = sampleW202TlcTrace()
    missing.vars = missing.vars.filter((v) => !v.endsWith("_actualEntries"))
    expect(() => convertF2TlcTraceToItf(missing)).toThrow(/actualEntries/)

    const unknown = sampleW202TlcTrace()
    unknown.vars.push(`${P}lastAction`)
    expect(() => convertF2TlcTraceToItf(unknown)).toThrow(/lastAction/)

    const f1 = sampleW202TlcTrace()
    f1.vars = f1.vars.map((v) => v.replace("f2_supply_machine", "f1_turn_machine"))
    expect(() => convertF2TlcTraceToItf(f1)).toThrow(/変数名/)

    const absent = sampleW202TlcTrace()
    delete absent.counterexample.state[2]![1][`${P}cutTiles`]
    expect(() => convertF2TlcTraceToItf(absent)).toThrow(/状態2.*cutTiles/)
  })

  it("部隊・タイルの余分な項目、欠けた項目、型違い、未知のタグを拒否する", () => {
    const mutate = (fn: (s: Record<string, any>) => void) => {
      const raw = sampleW202TlcTrace()
      fn(raw.counterexample.state[1]![1])
      return () => convertF2TlcTraceToItf(raw)
    }
    expect(mutate((s) => { s[`${P}units`] = { ...s[`${P}units`], A0: { ...s[`${P}units`].A0, hp: 4 } } })).toThrow(/hp/)
    expect(mutate((s) => { const { mp: _, ...a0 } = s[`${P}units`].A0; s[`${P}units`] = { ...s[`${P}units`], A0: a0 } })).toThrow(/mp/)
    expect(mutate((s) => { s[`${P}tiles`] = { ...s[`${P}tiles`], "3": { ...s[`${P}tiles`]["3"], traffic: "1" } } })).toThrow(/traffic/)
    expect(mutate((s) => { s[`${P}tiles`] = { ...s[`${P}tiles`], "3": { ...s[`${P}tiles`]["3"], owner: { Maybe: "A" } } } })).toThrow(/Owner/)
    expect(mutate((s) => { s[`${P}status`] = { Paused: UNIT } })).toThrow(/Paused/)
    expect(mutate((s) => { s[`${P}winner`] = { NoWinner: UNIT, Draw: UNIT } })).toThrow(/単一タグ/)
  })

  it("整数キー map の不正なキー・配列形式、集合の重複・非配列を拒否する", () => {
    const mutate = (fn: (s: Record<string, any>) => void) => {
      const raw = sampleW202TlcTrace()
      fn(raw.counterexample.state[0]![1])
      return () => convertF2TlcTraceToItf(raw)
    }
    expect(mutate((s) => { s[`${P}actualEntries`] = { ...s[`${P}actualEntries`], x: 0 } })).toThrow(/整数/)
    expect(mutate((s) => { s[`${P}actualEntries`] = [0, 0, 0, 0, 0, 0, 0, 0] })).toThrow(/オブジェクト/)
    expect(mutate((s) => { s[`${P}connected`] = { A: [2, 3, 3], B: [4, 5] } })).toThrow(/重複/)
    expect(mutate((s) => { s[`${P}cutTiles`] = { A: {}, B: [] } })).toThrow(/配列/)
  })
})

// M3-A01-S03: TLC -dumpTrace json の生テキストも、JSON.parse の上書きより前に重複メンバーを拒否する。
describe("convertF2TlcTraceToItf: TLC JSON テキストの重複メンバー", () => {
  const text = () => JSON.stringify(sampleW202TlcTrace())
  it("tlcTextAcceptTest: 重複のないテキストはオブジェクト版と同じ ITF に変換する", () => {
    expect(convertTlcTraceText(convertF2TlcTraceToItf, text())).toEqual(convertF2TlcTraceToItf(JSON.parse(text())))
  })
  it("tlcTextDuplicateTurnTest: 状態0の turn を重複させた TLC JSON テキストを拒否する（JSON.parse では元と同じ値になる）", () => {
    const forged = duplicateFirstTurn(text(), "999")
    expect(JSON.parse(forged)).toEqual(JSON.parse(text()))
    expect(() => convertTlcTraceText(convertF2TlcTraceToItf, forged)).toThrow(/重複/)
  })
})
