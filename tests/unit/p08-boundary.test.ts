// A01-04・A01-05: 検証の前提境界と、未確定の契約が、文書とソースに書かれていることを確かめる。
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { createInitialState, endTurn, resolveNextSlot, submitTurnPlots } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { createRuleConfig } from "../../src/core/ruleset.ts"
import type { TileId, TurnPlot } from "../../src/core/types.ts"
import { go, NO, plan } from "./helpers/core-fixtures.ts"
import { f1Source, parseIntVal } from "./helpers/formal-source.ts"
import { measureTrafficReach } from "./helpers/traffic-reach.ts"

const read = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8")
const symmetrySource = (): string => read("formal/f1_symmetry.qnt")
const suiteSource = (): string => read("scripts/run-quint-suite.mjs")
const decisionLog = (): string => read("docs/decisions/decision-log.md")
const report = (): string => read("docs/handoffs/reports/latest-verification.md")

/** 2つの枠を解決した後の、マスの通行回数。予約は検証つきで入れる。 */
function playTurn(state: EngineState, plots: TurnPlot, tile: TileId): { state: EngineState; traffic: readonly number[] } {
  const submitted = submitTurnPlots(state, plots)
  if (!submitted.ok) throw new Error(JSON.stringify(submitted.rejections))
  const first = resolveNextSlot(submitted.state)
  const second = resolveNextSlot(first.state)
  expect(second.state.status).toBe("Playing")
  return { state: second.state, traffic: [first.state.tiles[tile].traffic, second.state.tiles[tile].traffic] }
}

describe("P-08 任意入力検査の前提（通行回数 0..12）", () => {
  // 3番を毎ターン3部隊が通る。1ターン目だけ B の2部隊で始める。
  const opening = plan([NO, NO], [go("B0", [4, 3]), go("B1", [3, 2])])
  const even = plan([go("A0", [2, 3]), go("A1", [3, 4])], [go("B0", [4, 5]), NO])
  const odd = plan([go("A1", [3, 2]), go("A0", [2, 1])], [NO, go("B0", [4, 3])])

  it("trafficBeyondRangeTest: 4部隊全予約の通常10T LINE7 では、正規の予約だけで通行回数が12を超える", () => {
    let state = createInitialState("linear7", createRuleConfig({ maxTurns: 10 }))
    const traffic: (readonly number[])[] = []
    for (let turn = 1; turn <= 10; turn += 1) {
      const played = playTurn(state, turn === 1 ? opening : turn % 2 === 0 ? even : odd, 3)
      traffic.push(played.traffic)
      state = endTurn(played.state).state
    }
    const max = parseIntVal(f1Source(), "P08_MAX_TRAFFIC")
    expect(max).toBe(12)
    // 3ターンまでは範囲内。この予約では T7 枠2後に初めて範囲を出る。
    expect(Math.max(...traffic.slice(0, 3).flat())).toBeLessThanOrEqual(max)
    expect(traffic.findIndex((slots) => Math.max(...slots) > max) + 1).toBe(7)
    expect(traffic[6]).toEqual([12, 13])
    expect(traffic[9]).toEqual([18, 19])
  })

  it("rangeSharedTest: 範囲の上限は1か所で定義し、任意入力検査と TLC の不変条件が同じ値を使う", () => {
    expect(symmetrySource()).toContain("LAND.setOfMaps(0.to(P08_MAX_TRAFFIC))")
    expect(f1Source()).toMatch(/val invP08_TrafficWithinRange =\s[^\n]*<= P08_MAX_TRAFFIC/)
    expect(suiteSource()).toContain('"invP08_TrafficWithinRange"')
  })

  // R1-03: 12 は許容上限（検査上限）で、到達最大値ではない。到達最大値は全合法予約の列挙で求める。
  const reaches: [string, Parameters<typeof measureTrafficReach>, number, number][] = [
    ["一列3T", ["linear7", 3], 5, 179_856],
    ["2×4 2T", ["grid2x4_square4", 2], 4, 942_491],
    ["10T縮約（A0・B0のみ予約可）", ["linear7", 10, ["A0", "B0"]], 10, 21_033],
  ]
  it.each(reaches)("trafficReachMaxTest: %s の単一マスの到達最大値は %i で、許容上限12より小さい", (_name, args, reach, transitions) => {
    const result = measureTrafficReach(...args)
    expect(result.max).toBe(reach)
    expect(result.transitions).toBe(transitions)
    expect(result.max).toBeLessThan(parseIntVal(f1Source(), "P08_MAX_TRAFFIC"))
  }, 120_000)

  it("rangeCheckedTest: 検証記録で、一列3T・2×4 2T・10T縮約の TLC が通行回数の範囲を調べて成功している", () => {
    for (const id of ["f1-tlc-line7", "f1-tlc-2x4", "f1-tlc-ten-turns"]) {
      const row = report().split("\n").find((line) => line.startsWith(`| ${id} |`) && line.includes("invP01"))
      expect(row, id).toContain("invP08_TrafficWithinRange")
      expect(row, id).toContain("| OK |")
    }
  })
})

describe("P-08 任意入力検査の前提境界の明記（A01-04）", () => {
  const sources: [string, () => string][] = [
    ["formal/f1_symmetry.qnt", symmetrySource],
    ["decision-log.md の ADR-M1-01", () => decisionLog().split("\n").find((line) => line.startsWith("| **ADR-M1-01**")) ?? ""],
    ["latest-verification.md", report],
    ["run-quint-suite.mjs", suiteSource],
  ]
  it.each(sources)("boundaryDocTest: %s に、盤面・部隊・通行回数・比較対象・拡大時の再確認が書かれている", (_name, source) => {
    const text = source()
    for (const phrase of [
      "invP08_AnyBoard", "--max-steps=0", "LINE7", "BOARD_2X4", "4部隊", "0..12", "状態射影", "invP08_EventSymmetry",
      "f1_ten_turns", "T10 枠1後に13", "枠2後に14", "T7 枠2後に13", "再確認",
    ]) expect(text, phrase).toContain(phrase)
  })

  // R1-03: 12 を到達最大値と読める書き方をせず、許容上限と到達最大値の実測を分けて書く。
  it.each(sources)("trafficBoundWordingTest: %s で、12 が許容上限であり到達最大値ではないことと、到達最大値の実測が区別されている", (_name, source) => {
    const text = source()
    for (const phrase of [
      "P08_MAX_TRAFFIC", "安全な許容上限", "到達最大値ではない", "invP08_TrafficWithinRange",
      "一列3T: 5", "2×4 2T: 4", "10T縮約: 10", "tests/unit/p08-boundary.test.ts",
    ]) expect(text, phrase).toContain(phrase)
    for (const phrase of ["最大12", "最大8", "（最大"]) expect(text, phrase).not.toContain(phrase)
  })
})

describe("勝者のない正面すれ違いの targetTile（A01-05）", () => {
  it("targetTileQuestionTest: open-questions.md に、現在の未参照と、将来の契約候補が書かれている", () => {
    const row = read("docs/decisions/open-questions.md").split("\n").find((line) => line.includes("A01-05")) ?? ""
    for (const phrase of ["HeadOn", "ConflictResolved.targetTile", "M2", "F1", "M3+", "衝突辺（両端座標）", "双方の到着先"]) {
      expect(row, phrase).toContain(phrase)
    }
  })
})
