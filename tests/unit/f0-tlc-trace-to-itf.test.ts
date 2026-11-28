import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { duplicateFirstTurn } from "./helpers/duplicate-json.ts"
import { checkF0Witness } from "../../scripts/f0-mvp-witness.mjs"
import { convertF0TlcTraceToItf, convertTlcTraceText } from "../../scripts/tlc-trace-to-itf.mjs"
import { parseItfText, replayItfTrace } from "../mbt/replay-runner.ts"

// M3 F0（f0_mvp_machine の16変数）の TLC `-dumpTrace json` → 厳格 ITF 変換（M3-T03 / ADR-M3-01）。
// フィクスチャは formal/witnesses/f0_witnesses.qnt の not_W0_06_economicVictory を tlc2.TLC（-workers 1）で検査した実際の最短反例。

const raw = () => JSON.parse(readFileSync(join(import.meta.dirname, "helpers/f0-w0-06.tlc-trace.json"), "utf8"))
const P = "f0_witnesses_main_f0_mvp_machine_"
const V = "f0_witnesses_main::f0_mvp_machine::"
const stateOf = (trace: any, i: number) => trace.counterexample.state[i][1]

describe("f0 tlc-trace-to-itf", () => {
  it("16変数を厳格 ITF へ変換し、独立チェッカーが W0-06 を確認し、TS コアと全ステップ一致する", () => {
    const itf = convertF0TlcTraceToItf(raw())
    expect(itf.vars).toHaveLength(16)
    const last = itf.states.at(-1) as Record<string, any>
    expect(last[`${V}victoryReason`]).toEqual({ tag: "EconomicVictory", value: { tag: "UNIT" } })
    expect(last[`${V}vpBreakdown`].tag).toBe("VpOf")
    expect(last[`${V}vpBreakdown`].value["#map"].map(([p]: [string]) => p)).toEqual(["A", "B"])
    expect(last[`${V}tiles`]["#map"][0]).toEqual([
      { "#bigint": "0" },
      { harvestedThisTurn: false, hasRoad: false, owner: { tag: "None", value: { tag: "UNIT" } }, traffic: { "#bigint": "0" } },
    ])
    expect(itf.states[0]?.[`${V}vpBreakdown`]).toEqual({ tag: "NoVp", value: { tag: "UNIT" } })
    expect(checkF0Witness("W0-06", itf.states)).toMatch(/^反例\d+状態/)
    const replay = replayItfTrace(parseItfText("W0-06", JSON.stringify(itf)), { regressionDir: null })
    expect(replay).toMatchObject({ ok: true, source: "tlc", instance: "f0_witnesses_main" })
    expect(replay.comparedSteps).toBe(itf.states.length)
  })

  it("要約・決着時の写し・履歴の入れ子も変換する", () => {
    const last = convertF0TlcTraceToItf(raw()).states.at(-1) as Record<string, any>
    const la = last[`${V}lastAction`]
    expect(la.kind).toEqual({ tag: "EndPlayerTurnAction", value: { tag: "UNIT" } })
    expect(la.firstArrival["#set"].length).toBeGreaterThan(0)
    expect(la.healed).toEqual({ "#set": [] })
    expect(la.preUnits["#map"]).toHaveLength(4)
    const frozen = last[`${V}frozen`]["#set"]
    expect(frozen).toHaveLength(1)
    expect(frozen[0].status).toEqual({ tag: "Finished", value: { tag: "UNIT" } })
    expect(last[`${V}history`]).toMatchObject({ endedAfterKill: false, killEnter: { "#set": [] } })
  })

  it("余分な項目・欠けた変数・未知のタグ・文字列の整数・重複要素を拒否する", () => {
    const extra = raw()
    stateOf(extra, 0)[`${P}units`].A0.acted = false
    expect(() => convertF0TlcTraceToItf(extra)).toThrow(/一致しません/)
    const missing = raw()
    missing.vars = missing.vars.filter((v: string) => !v.endsWith("_vpBreakdown"))
    expect(() => convertF0TlcTraceToItf(missing)).toThrow(/必須変数 vpBreakdown/)
    const badTag = raw()
    stateOf(badTag, 0)[`${P}victoryReason`] = { Surrender: { tag: "UNIT" } }
    expect(() => convertF0TlcTraceToItf(badTag)).toThrow(/想定外/)
    const strInt = raw()
    stateOf(strInt, 0)[`${P}treasury`].A = "0"
    expect(() => convertF0TlcTraceToItf(strInt)).toThrow(/整数/)
    const dup = raw()
    stateOf(dup, 0)[`${P}connectedTiles`].A = [2, 2, 3]
    expect(() => convertF0TlcTraceToItf(dup)).toThrow(/重複/)
  })

  it("F3 の変数名は受け付けない", () => {
    const other = raw()
    other.vars = other.vars.map((v: string) => v.replace("f0_mvp_machine", "f3_economy_machine"))
    expect(() => convertF0TlcTraceToItf(other)).toThrow(/f0_mvp_machine の変数ではありません/)
  })
})

// M3-A01-S03: TLC -dumpTrace json の生テキストも、JSON.parse の上書きより前に重複メンバーを拒否する。
describe("convertF0TlcTraceToItf: TLC JSON テキストの重複メンバー", () => {
  const text = () => readFileSync(join(import.meta.dirname, "helpers/f0-w0-06.tlc-trace.json"), "utf8")
  it("tlcTextAcceptTest: 重複のないテキストはオブジェクト版と同じ ITF に変換する", () => {
    expect(convertTlcTraceText(convertF0TlcTraceToItf, text())).toEqual(convertF0TlcTraceToItf(JSON.parse(text())))
  })
  it("tlcTextDuplicateTurnTest: 状態0の turn を重複させた TLC JSON テキストを拒否する（JSON.parse では元と同じ値になる）", () => {
    const forged = duplicateFirstTurn(text(), "999")
    expect(JSON.parse(forged)).toEqual(JSON.parse(text()))
    expect(() => convertTlcTraceText(convertF0TlcTraceToItf, forged)).toThrow(/重複/)
  })
})
