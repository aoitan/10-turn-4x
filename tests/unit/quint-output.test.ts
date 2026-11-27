import { describe, expect, it } from "vitest"
import {
  classifyResult,
  classifyTlcDirectResult,
  parseApalacheDepth,
  parseApalacheVersion,
  parseInstance,
  parseJavaVersion,
  parseQuintMillis,
  parseTestCounts,
  parseTlcStats,
  parseTlcVersion,
  parseTraceLength,
  renderReport,
  requiredSteps,
  stepCoverage,
} from "../../scripts/quint-output.mjs"

const APALACHE_OK = `# APALACHE version: 0.62.4 | build: 7954daf                       I@12:54:30.310
State 4: Checking 1 state invariants                              I@12:54:33.900
State 4: state invariant 0 holds.                                 I@12:54:33.901
Step 4: picking a transition out of 2 transition(s)               I@12:54:33.902
State 5: Checking 1 state invariants                              I@12:54:33.912
State 5: state invariant 0 holds.                                 I@12:54:33.914
The outcome is: NoError                                           I@12:54:33.921
[ok] No violation found (3993ms).`

const APALACHE_VIOLATION = `State 1: state invariant 0 violated.                              I@12:54:41.1
The outcome is: Error                                             I@12:54:41.2
[violation] Found an issue (3583ms).
  ❌ witnessNoConflictYet
error: found a counterexample`

const TLC_OK = `TLC2 Version 2026.11.25.035436
Progress(3) at 2026-11-25 12:55:04: 1,057 states generated, 23 distinct states found, 4 states left on queue.
Model checking completed. No error has been found.
57 states generated, 23 distinct states found, 0 states left on queue.
The depth of the complete state graph search is 3.
[ok] No violation found (283ms).`

const TLC_VIOLATION = `Error: Invariant q_inv is violated.
8 states generated, 8 distinct states found, 6 states left on queue.
The depth of the complete state graph search is 2.
[violation] Found an issue (266ms).
error: found a counterexample`

const TLC_TEMPORAL = `Error: Temporal property q_temporalProps was violated.
84 states generated, 32 distinct states found, 0 states left on queue.
[violation] Found an issue (294ms).`

// [][A]_v の形の遷移性質（R1-01 の propHistoryPreserved）は、TLC では Action property として報告される。
const TLC_ACTION = `Error: Action property f1_slot_movement_f1_machine_propHistoryPreserved is violated.
8861 states generated, 8757 distinct states found, 5493 states left on queue.
[violation] Found an issue (1227ms).
error: found a counterexample`

describe("バージョンの抽出", () => {
  it("各ツールの出力から読む", () => {
    expect(parseApalacheVersion(APALACHE_OK)).toBe("0.62.4 (build 7954daf)")
    expect(parseTlcVersion(TLC_OK)).toBe("2026.11.25.035436")
    expect(parseJavaVersion('openjdk version "21.0.13.1" 2026-11-17 LTS\n')).toBe("21.0.13.1")
  })

  it("見つからなければ undefined を返し、値を補わない", () => {
    expect(parseApalacheVersion("")).toBeUndefined()
    expect(parseTlcVersion("")).toBeUndefined()
    expect(parseJavaVersion("java: command not found")).toBeUndefined()
  })
})

describe("計測値の抽出", () => {
  it("TLCは途中経過ではなく最後の状態数を読む", () => {
    expect(parseTlcStats(TLC_OK)).toEqual({ generated: 57, distinct: 23, queued: 0, depth: 3 })
  })

  it("桁区切りのある状態数と、深さのない出力を読む", () => {
    const out = "1,057 states generated, 1,023 distinct states found, 0 states left on queue."
    expect(parseTlcStats(out)).toEqual({ generated: 1057, distinct: 1023, queued: 0, depth: undefined })
  })

  it("状態数がなければ undefined を返す", () => {
    expect(parseTlcStats("TLC error")).toBeUndefined()
  })

  it("Apalacheが実際に検査した最大ステップを読む", () => {
    expect(parseApalacheDepth(APALACHE_OK)).toBe(5)
    expect(parseApalacheDepth("no states")).toBeUndefined()
  })

  it("所要時間・テスト件数・トレース長を読む", () => {
    expect(parseQuintMillis(APALACHE_OK)).toBe(3993)
    expect(parseTestCounts("  8 passing (61ms)\n")).toEqual({ passing: 8, failed: 0 })
    expect(parseTestCounts("  1 passing (65ms)\n  7 failed\n")).toEqual({ passing: 1, failed: 7 })
    expect(parseTestCounts("")).toBeUndefined()
    expect(parseTraceLength("Trace length statistics: max=6, min=6, average=6.00")).toBe(6)
  })
})

describe("classifyResult", () => {
  it("成功を判定する", () => {
    expect(classifyResult("apalache", 0, APALACHE_OK)).toBe("pass")
    expect(classifyResult("tlc", 0, TLC_OK)).toBe("pass")
    expect(classifyResult("typecheck", 0, "")).toBe("pass")
    expect(classifyResult("test", 0, "  8 passing (61ms)")).toBe("pass")
    expect(classifyResult("run", 0, "[ok] No violation found (13ms at 769 traces/second).")).toBe("pass")
  })

  it("反例が示された違反を判定する", () => {
    expect(classifyResult("apalache", 1, APALACHE_VIOLATION)).toBe("violation")
    expect(classifyResult("tlc", 1, TLC_VIOLATION)).toBe("violation")
    expect(classifyResult("tlc", 1, TLC_TEMPORAL)).toBe("violation")
    expect(classifyResult("tlc", 1, TLC_ACTION)).toBe("violation")
  })

  it("終了コード1でも、反例がないツールエラーは違反と数えない", () => {
    expect(classifyResult("tlc", 1, "error: TLC error (see output above)")).toBe("error")
    expect(classifyResult("apalache", 1, "error: typechecking failed")).toBe("error")
    expect(classifyResult("apalache", 1, "[violation] Found an issue (1ms).")).toBe("error")
  })

  it("終了コード0でも、成功の証拠がなければ成功と数えない", () => {
    expect(classifyResult("apalache", 0, "")).toBe("error")
    expect(classifyResult("tlc", 0, "[ok] No violation found (1ms).")).toBe("error")
    expect(classifyResult("test", 0, "  0 passing (1ms)")).toBe("error")
    expect(classifyResult("run", 0, "")).toBe("error")
  })

  it("終了コードと出力が食い違えばエラーにする", () => {
    expect(classifyResult("apalache", 1, APALACHE_OK)).toBe("error")
    expect(classifyResult("tlc", 0, TLC_VIOLATION)).toBe("error")
    expect(classifyResult("test", 1, "  8 passing (61ms)\n  1 failed")).toBe("error")
  })
})

describe("classifyTlcDirectResult", () => {
  it("直接起動した tlc2.TLC の成功と違反を判定する", () => {
    expect(classifyTlcDirectResult(0, "Model checking completed. No error has been found.")).toBe("pass")
    expect(classifyTlcDirectResult(12, "Error: Invariant not_W01_step1StopCapture is violated.")).toBe("violation")
    expect(classifyTlcDirectResult(12, "Error: Temporal property q_temporalProps was violated.")).toBe("violation")
  })

  it("終了コードと出力が合わない場合はエラーにする", () => {
    expect(classifyTlcDirectResult(0, "Error: Invariant q_inv is violated.")).toBe("error")
    expect(classifyTlcDirectResult(12, "Parsing or semantic analysis failed.")).toBe("error")
    expect(classifyTlcDirectResult(150, "Error: Invariant q_inv is violated.")).toBe("error")
  })
})

describe("renderReport", () => {
  const base = {
    startedAt: "2026-11-25T00:00:00.000Z",
    versions: [{ name: "Node.js", value: "v24.19.0" }, { name: "Apalache", value: undefined }],
    models: [{ path: "formal/poc_minimal.qnt", sha256: "abc", params: [{ name: "ノード数", value: "3" }] }],
    results: [
      {
        id: "poc-tlc", model: "formal/poc_minimal.qnt", command: "quint verify x", property: "invNoStacking",
        kind: "tlc" as const, expected: "pass" as const, actual: "pass" as const, ok: true,
        exitCode: 0, wallMs: 3000, toolMs: 283, maxSteps: undefined, reached: undefined,
        tlc: { generated: 57, distinct: 23, queued: 0, depth: 3 }, tests: undefined, notes: ["a|b"],
      },
    ],
    limits: ["未検証の範囲"],
  }

  it("成否・所要時間・状態数・制約を出力する", () => {
    const report = renderReport(base)
    expect(report).toContain("総合結果: **PASS**（1/1）")
    expect(report).toContain("| 57 | 23 |")
    expect(report).toContain("3000")
    expect(report).toContain("- 未検証の範囲")
  })

  it("取得できなかったバージョンを隠さない", () => {
    expect(renderReport(base)).toContain("| Apalache | 取得できず |")
  })

  it("1件でも期待と違えばFAILにする", () => {
    const results = [{ ...base.results[0]!, actual: "error" as const, ok: false }]
    expect(renderReport({ ...base, results })).toContain("総合結果: **FAIL**（0/1）")
  })

  it("表を壊す縦棒をエスケープする", () => {
    expect(renderReport(base)).toContain("a\\|b")
  })

  it("出力したコマンドを見出しに書く（省略時は v0.2 のスイート）", () => {
    expect(renderReport(base)).toContain("`node scripts/run-quint-suite.mjs` の出力です。")
    const v3 = renderReport({ ...base, generator: "node scripts/run-v3-quint-suite.mjs" })
    expect(v3).toContain("`node scripts/run-v3-quint-suite.mjs` の出力です。")
    expect(v3).not.toContain("run-quint-suite.mjs` の出力")
  })

  it("propertyMatrix を渡すと性質ごとの到達・検証マトリクスを出力し、省略時は出力しない", () => {
    expect(renderReport(base)).not.toContain("## 性質ごとの到達・検証マトリクス（P-01〜P-12）")
    const withMatrix = renderReport({
      ...base,
      propertyMatrix: [
        {
          id: "P-01",
          title: "重なり禁止",
          formula: "invP01_NoStacking",
          apalache: "前提到達",
          tlcMain: "前提到達",
          tlcTenTurns: "前提到達",
          testOnlyScope: "3T以降の全4体（TS単体・fast-check）",
        },
      ],
    })
    expect(withMatrix).toContain("## 性質ごとの到達・検証マトリクス（P-01〜P-12）")
    expect(withMatrix).toContain("| 性質ID | 対象ルール | 形式定義 | Apalache 2手 | TLC 2T主設定 | TLC 10T縮約 | 形式探索外（テストのみの範囲） |")
    expect(withMatrix).toContain("| P-01 | 重なり禁止 | invP01_NoStacking | 前提到達 | 前提到達 | 前提到達 | 3T以降の全4体（TS単体・fast-check） |")
  })
})

describe("ターン数とステップ数の対応", () => {
  it("S枠のTターンに必要なステップ数は T×(S+2)", () => {
    expect(requiredSteps(1, 2)).toBe(4)
    expect(requiredSteps(2, 2)).toBe(8)
    expect(requiredSteps(3, 2)).toBe(12)
    expect(requiredSteps(10, 2)).toBe(40)
    expect(requiredSteps(2, 3)).toBe(10)
  })

  it("指定したステップ数で完走できるターン数と不足を示す", () => {
    expect(stepCoverage({ turns: 3, slots: 2, maxSteps: 12 })).toEqual({ required: 12, fullTurns: 3, enough: true })
    expect(stepCoverage({ turns: 3, slots: 2, maxSteps: 11 })).toEqual({ required: 12, fullTurns: 2, enough: false })
    expect(stepCoverage({ turns: 3, slots: 2, maxSteps: 3 })).toEqual({ required: 12, fullTurns: 0, enough: false })
    expect(stepCoverage({ turns: 2, slots: 2, maxSteps: 9 })).toEqual({ required: 8, fullTurns: 2, enough: true })
  })

  it("網羅検査（指定なし）ではターン数を設定値とし、不足にしない", () => {
    expect(stepCoverage({ turns: 3, slots: 2, maxSteps: undefined })).toEqual({ required: 12, fullTurns: 3, enough: true })
  })

  it("レポートに4値を併記する", () => {
    const report = renderReport({
      startedAt: "2026-11-25T00:00:00.000Z", versions: [], models: [], results: [], limits: [],
      steps: [
        { id: "a", backend: "Apalache", turns: 3, slots: 2, maxSteps: 12 },
        { id: "b", backend: "Apalache", turns: 3, slots: 2, maxSteps: 8 },
        { id: "c", backend: "TLC", turns: 2, slots: 2, maxSteps: undefined },
      ],
    })
    expect(report).toContain("| a | Apalache | 3 | 2 | 12 | 12 | 3 | 足りる |")
    expect(report).toContain("| b | Apalache | 3 | 2 | 12 | 8 | 2 | 不足 |")
    expect(report).toContain("| c | TLC | 2 | 2 | 8 | 指定なし（網羅） | 2 | 足りる |")
  })
})

describe("インスタンス設定の読み取り", () => {
  const source = `module f1_a {
  import f1_machine(BOARD = LINE7, MAX_TURNS = 3, PLOTTABLE = UNIT_IDS).*
}
module f1_ab {
  import f1_machine(BOARD = BOARD_2X4, MAX_TURNS = 2, PLOTTABLE = Set("A0", "B0")).* from "../x"
}`

  it("モジュールごとの引数を読む", () => {
    expect(parseInstance(source, "f1_a")).toEqual({ board: "LINE7", maxTurns: 3, plottable: "UNIT_IDS" })
    expect(parseInstance(source, "f1_ab")).toEqual({ board: "BOARD_2X4", maxTurns: 2, plottable: 'Set("A0", "B0")' })
  })

  it("見つからなければ undefined を返す", () => {
    expect(parseInstance(source, "f1")).toBeUndefined()
    expect(parseInstance("module f1_a {\n}", "f1_a")).toBeUndefined()
  })
})
