import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { checkEconomyWitness } from "../../scripts/f3-economy-witness.mjs"
import { convertF3TlcTraceToItf } from "../../scripts/tlc-trace-to-itf.mjs"

// M3 F3（f3_economy_machine の15変数）の TLC `-dumpTrace json` → 厳格 ITF 変換（ADR-M3-01）。
// フィクスチャは formal/witnesses/f3_witnesses.qnt の not_W3_04_economicVictory を tlc2.TLC で検査した実際の最短反例（5状態）。

const raw = () => JSON.parse(readFileSync(join(import.meta.dirname, "helpers/f3-w3-04.tlc-trace.json"), "utf8"))
const P = "f3_witnesses_main_f3_economy_machine_"
const stateOf = (trace: any, i: number) => trace.counterexample.state[i][1]

describe("f3 tlc-trace-to-itf", () => {
  it("15変数を厳格 ITF へ変換し、独立チェッカーが W3-04 を確認する", () => {
    const itf = convertF3TlcTraceToItf(raw())
    expect(itf.vars).toHaveLength(15)
    expect(itf.states).toHaveLength(5)
    const last = itf.states.at(-1) as Record<string, any>
    expect(last["f3_witnesses_main::f3_economy_machine::treasury"]).toEqual({ "#map": [["A", { "#bigint": "10" }], ["B", { "#bigint": "6" }]] })
    expect(last["f3_witnesses_main::f3_economy_machine::victoryReason"]).toEqual({ tag: "EconomicVictory", value: { tag: "UNIT" } })
    expect(last["f3_witnesses_main::f3_economy_machine::tiles"]["#map"][0]).toEqual([
      { "#bigint": "0" }, { harvested: true, owner: { tag: "Some", value: "A" } },
    ])
    expect(checkEconomyWitness("W3-04", itf.states)).toMatch(/^反例5状態/)
  })

  it("入れ子の台帳・精算記録・決着時の写しも変換する", () => {
    const last = convertF3TlcTraceToItf(raw()).states.at(-1) as Record<string, any>
    const ledger = last["f3_witnesses_main::f3_economy_machine::turnIncomeLedger"]["#map"]
    expect(ledger[0][0]).toBe("A")
    expect(ledger[0][1]["#map"][0]).toEqual([{ "#bigint": "0" }, { first: { "#bigint": "0" }, stable: { "#bigint": "2" } }])
    const st = last["f3_witnesses_main::f3_economy_machine::lastSettlement"]
    expect(st.player).toBe("A")
    expect(st.captured).toEqual({ "#set": [] })
    expect(last["f3_witnesses_main::f3_economy_machine::frozen"].winner).toEqual({ tag: "WinnerA", value: { tag: "UNIT" } })
  })

  it("余分な項目・欠けた変数・未知のタグ・文字列の整数を拒否する", () => {
    const extra = raw()
    stateOf(extra, 0)[`${P}units`].A0.acted = false
    expect(() => convertF3TlcTraceToItf(extra)).toThrow(/一致しません/)
    const missing = raw()
    missing.vars = missing.vars.filter((v: string) => !v.endsWith("_defeats"))
    expect(() => convertF3TlcTraceToItf(missing)).toThrow(/必須変数 defeats/)
    const badTag = raw()
    stateOf(badTag, 0)[`${P}victoryReason`] = { TimeUp: { tag: "UNIT" } }
    expect(() => convertF3TlcTraceToItf(badTag)).toThrow(/想定外/)
    const strInt = raw()
    stateOf(strInt, 0)[`${P}treasury`].A = "0"
    expect(() => convertF3TlcTraceToItf(strInt)).toThrow(/整数/)
  })

  it("F2 の変数名は受け付けない", () => {
    const other = raw()
    other.vars = other.vars.map((v: string) => v.replace("f3_economy_machine", "f2_supply_machine"))
    expect(() => convertF3TlcTraceToItf(other)).toThrow(/f3_economy_machine の変数ではありません/)
  })
})
