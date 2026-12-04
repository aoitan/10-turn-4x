// M5c F7 の形式モデル formal/f7_ruins_choice.qnt・formal/witnesses/f7_witnesses.qnt と TS エンジン（遺跡の選択式報酬・霧・観測射影）の照合。
// - シミュレータの --mbt トレース（npm test の pretest / npm run mbt:f7:traces が生成する）
//   - 固定シードの f7_mbt 50本（artifacts/m5c-traces）
//   - 選択フェーズの事象の補完（artifacts/m5c-choice-traces。tests/mbt/models/f7_ruins_choice_mbt.qnt の台本 step・探索 step・
//     霧なし・選択なしの比較インスタンス、固定シード）
// - npm run mbt:f7:fresh（F7_FRESH=1）のときだけ、毎回変わるシードの f7_mbt 50本（artifacts/m5c-fresh-traces）
// - TLC の Witness 反例5本（固定フィクスチャ tests/mbt/fixtures/m5c-witnesses と、あれば artifacts/m5c-witnesses の生成版）
// - 故意に壊した選択フェーズ・観測・イベントフィルタ（15種以上）の検出と、一時ディレクトリへの回帰ITF・差分JSONの保存
// 毎ステップ、観測18項目・霧の記憶・両勢力の観測射影（選択フェーズの部分を含む）・f7Phase・pendingRuinsChoices・要約・許可される操作の集合を
// 完全一致で比べ、TS の拡張（相手側の phase・保留の秘匿、イベントフィルタの非漏洩と決着時の全公開）も確かめる。
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { checkF7Witness, F7_WITNESS_NAMES } from "../../scripts/f7-ruins-choice-witness.mjs"
import { parseStrictItfJson } from "../../scripts/itf-strict.mjs"
import { F7_ENGINE_MUTATIONS } from "./helpers/f7-engine-mutations.ts"
import { DEFAULT_REGRESSION_DIR } from "./replay-runner.ts"
import { loadF7Trace, replayF7Trace } from "./f7-replay-runner.ts"
import type { F7ReplayResult, LoadedF7Trace } from "./f7-replay-runner.ts"
import { F7_PINNED_REQUIRED_EVENTS, F7_REQUIRED_EVENTS, f7CoverageOf } from "./f7-coverage.ts"
import { f7WitnessSetProblems, readF7WitnessDir } from "./f7-witness-set.ts"
import type { F7WitnessEntry } from "./f7-witness-set.ts"

const root = (path: string): string => fileURLToPath(new URL(`../../${path}`, import.meta.url))
const itfFiles = (dir: string, prefix = ""): string[] =>
  existsSync(dir)
    ? readdirSync(dir).filter((file) => file.endsWith(".itf.json") && file.startsWith(prefix)).sort().map((file) => join(dir, file))
    : []
const rawStates = (file: string): Record<string, any>[] => parseStrictItfJson(readFileSync(file, "utf8"), basename(file)).states

const PINNED_SEED = 20261205
const TRACE_COUNT = 50
const MAX_STEPS = 50
const MODEL = "formal/f7_ruins_choice.qnt"
const CHOICE_MODEL = "tests/mbt/models/f7_ruins_choice_mbt.qnt"
const SCRIPTED_STEPS = ["multiStep", "recaptureStep", "mixedStep"]

function expectConformance(result: F7ReplayResult): void {
  const { mismatch, regression } = result
  const report =
    mismatch === undefined
      ? "一致"
      : `${result.instance}/${result.name} ステップ${mismatch.stepIndex}（${JSON.stringify(mismatch.step)}）: ` +
        `${mismatch.error ?? JSON.stringify(mismatch.differences.slice(0, 8))} 保存先: ${regression?.diffPath ?? "なし"}`
  expect(report).toBe("一致")
  expect(result.comparedSteps).toBe(result.totalSteps)
}

interface TraceSet {
  readonly label: string
  readonly dir: string
  readonly seed?: number
}

const PINNED: TraceSet = { label: "固定シード", dir: root("artifacts/m5c-traces"), seed: PINNED_SEED }
const CHOICE_DIR = root("artifacts/m5c-choice-traces")
const FRESH_SETS: readonly TraceSet[] =
  process.env["F7_FRESH"] === "1" ? [{ label: "新規シード", dir: root("artifacts/m5c-fresh-traces") }] : []

describe.each([PINNED, ...FRESH_SETS])("F7 の --mbt トレース（f7_mbt）: $label", (set) => {
  const files = itfFiles(set.dir)

  it("f7TraceSetTest: 50本あり、重複は2割未満で、すべて --max-steps=50 まで届き、seed.json が設定を記録している", () => {
    expect(files).toHaveLength(TRACE_COUNT)
    const stateLists = files.map((file) => rawStates(file))
    const contents = stateLists.map((states) => JSON.stringify(states))
    expect(new Set(contents).size).toBeGreaterThan(TRACE_COUNT * 0.8)
    stateLists.forEach((states, i) => expect(states, files[i]).toHaveLength(MAX_STEPS + 1))
    const seed = JSON.parse(readFileSync(join(set.dir, "seed.json"), "utf8"))
    expect(seed).toMatchObject({ model: MODEL, main: "f7_mbt", maxSteps: MAX_STEPS, traces: TRACE_COUNT })
    if (set.seed !== undefined) expect(seed.seed).toBe(set.seed)
  }, 30_000)

  it.each(files.map((file) => [basename(file), file]))("f7MbtConformanceTest: %s の全ステップが選択フェーズ・霧・両勢力の観測まで一致", (_name, file) => {
    const result = replayF7Trace(loadF7Trace(file))
    expectConformance(result)
    expect(result).toMatchObject({ source: "mbt", instance: "f7_mbt" })
  })
})

describe("F7 の選択フェーズの事象の補完トレース（f7_choice_mbt のガイド付き step と霧なし・選択なしの比較）", () => {
  const files = itfFiles(CHOICE_DIR)

  it("f7ChoiceTraceSetTest: seed.json の台本3系統・探索 step・霧なし・選択なしの本数どおりにあり、すべて --max-steps=50 まで届く", () => {
    const seed = JSON.parse(readFileSync(join(CHOICE_DIR, "seed.json"), "utf8"))
    const runs = seed.runs as { main: string; step: string; prefix: string; traces: number; model: string; maxSteps: number }[]
    expect(runs.map((r) => `${r.main}/${r.step}`)).toEqual([
      ...SCRIPTED_STEPS.map((s) => `f7_choice_mbt/${s}`), "f7_choice_mbt/skirmishStep",
      "f7_choice_mbt_nofog/publicStep", "f7_choice_mbt_nofog/step", "f7_choice_mbt_nochoice/immediateStep", "f7_choice_mbt_nochoice/step",
    ])
    for (const run of runs) {
      expect(run).toMatchObject({ model: CHOICE_MODEL, maxSteps: MAX_STEPS })
      expect(itfFiles(CHOICE_DIR, `${run.prefix}_`), run.prefix).toHaveLength(run.traces)
    }
    expect(runs.find((r) => r.step === "skirmishStep")?.traces).toBeGreaterThanOrEqual(20)
    expect(files).toHaveLength(runs.reduce((n, r) => n + r.traces, 0))
    for (const file of files) expect(rawStates(file), file).toHaveLength(MAX_STEPS + 1)
  }, 30_000)

  it.each(files.map((file) => [basename(file), file]))("f7ChoiceConformanceTest: %s の全ステップが一致", (_name, file) => {
    const result = replayF7Trace(loadF7Trace(file))
    expectConformance(result)
    expect(result.source).toBe("mbt")
    expect(["f7_choice_mbt", "f7_choice_mbt_nofog", "f7_choice_mbt_nochoice"]).toContain(result.instance)
  })
})

const WITNESS_FIXTURES = root("tests/mbt/fixtures/m5c-witnesses")
const WITNESS_GENERATED = root("artifacts/m5c-witnesses")

describe("F7 の Witness 反例（W7-01〜W7-05）", () => {
  const fixtureFiles = itfFiles(WITNESS_FIXTURES)
  const generatedFiles = itfFiles(WITNESS_GENERATED, "W7-")

  it("f7WitnessFixtureSetTest: 固定フィクスチャは W7-01〜W7-05 の5本だけ", () => {
    expect(fixtureFiles.map((file) => basename(file, ".itf.json"))).toEqual([...F7_WITNESS_NAMES])
  })

  it("f7WitnessSetAcceptanceTest: 固定フィクスチャと生成版（あれば）は、5本が揃い、事象が成立し、TS コアと全ステップ一致する", () => {
    expect(f7WitnessSetProblems(readF7WitnessDir(WITNESS_FIXTURES)), "固定").toEqual([])
    if (generatedFiles.length > 0) expect(f7WitnessSetProblems(readF7WitnessDir(WITNESS_GENERATED)), "生成").toEqual([])
  })

  it("f7WitnessGeneratedSyncTest: 生成版があれば、固定フィクスチャと同じ状態列", () => {
    for (const file of generatedFiles) {
      expect(JSON.stringify(rawStates(file)), basename(file)).toBe(JSON.stringify(rawStates(join(WITNESS_FIXTURES, basename(file)))))
    }
  })

  describe("受入条件", () => {
    const fixtures = (): F7WitnessEntry[] => readF7WitnessDir(WITNESS_FIXTURES)
    const replace = (entries: F7WitnessEntry[], name: string, fn: (itf: any) => void): F7WitnessEntry[] =>
      entries.map((entry) => {
        if (entry.name !== name) return entry
        const itf = JSON.parse(entry.text)
        fn(itf)
        return { name, text: JSON.stringify(itf) }
      })

    it("f7WitnessMissingTest: 5本が揃っていなければ不合格", () => {
      expect(f7WitnessSetProblems(fixtures().filter((e) => e.name !== "W7-05")).join("\n")).toContain("W7-01〜W7-05")
    })

    it("f7WitnessEventMissingTest: 事象の起きない反例（W7-03 の中身を W7-02 として置いた）は不合格", () => {
      const w03 = fixtures().find((e) => e.name === "W7-03") as F7WitnessEntry
      const forged = replace(fixtures(), "W7-02", (itf) => { itf.states = JSON.parse(w03.text).states })
      expect(f7WitnessSetProblems(forged).join("\n")).toContain("W7-02: Witness の事象を確認できません")
    })

    it("f7WitnessStepCountTest: 各反例のステップ数と到達状態（W7-01 は行動枠0・W7-02 はキュー2件・W7-04 は CapitalFall）が受入条件を満たす", () => {
      const byName = Object.fromEntries(fixtures().map((e) => [e.name, replayF7Trace(loadF7Trace(join(WITNESS_FIXTURES, `${e.name}.itf.json`)), { regressionDir: null })]))
      for (const result of Object.values(byName)) expect(result.ok).toBe(true)
      const states = (n: string) => byName[n]!.steps.map((s) => s.state)
      expect(states("W7-01").some((s) => s.f7Phase === "F7RuinsRewardChoice" && s.remainingSlots === 0)).toBe(true)
      expect(states("W7-02").some((s) => s.pendingRuinsChoices.length === 2)).toBe(true)
      expect(states("W7-03").some((s) => s.f7Phase === "F7RuinsRewardChoice" && s.observation[s.activePlayer === "A" ? "B" : "A"]?.phase === "F7PlayerTurn")).toBe(true)
      expect(states("W7-04").at(-1)).toMatchObject({ status: "Finished", victoryReason: "CapitalFall", f7Phase: "F7GameOver" })
      expect(states("W7-05").every((s) => s.f7Phase !== "F7RuinsRewardChoice")).toBe(true)
      expect(byName["W7-04"]!.instance).toBe("f7_witnesses_fall")
      for (const n of F7_WITNESS_NAMES) expect(byName[n]!.totalSteps, n).toBeGreaterThanOrEqual(3)
    })
  })

  const all = [
    ...fixtureFiles.map((file) => [`固定 ${basename(file)}`, file, basename(file, ".itf.json")] as const),
    ...generatedFiles.map((file) => [`生成 ${basename(file)}`, file, basename(file, ".itf.json")] as const),
  ]
  it.each(all)("f7WitnessConformanceTest: %s の全ステップが選択フェーズ・霧・観測まで一致し、Witness の事象が独立チェッカーで確認できる", (_label, file, name) => {
    const result = replayF7Trace(loadF7Trace(file))
    expectConformance(result)
    expect(result.source).toBe("tlc")
    expect(checkF7Witness(name, rawStates(file))).toContain("反例")
  })
})

describe("固定セット（トレース＋Witness）で起きた選択フェーズの事象（空振りの防止）", () => {
  const coverageByFile = new Map<string, string[]>()
  const countsOf = (files: readonly string[]): Record<string, number> => {
    const counts: Record<string, number> = {}
    for (const file of files) {
      let covered = coverageByFile.get(file)
      if (covered === undefined) {
        const result = replayF7Trace(loadF7Trace(file), { regressionDir: null })
        expect(result.ok, `${basename(file)} が一致しない`).toBe(true)
        covered = f7CoverageOf(result)
        coverageByFile.set(file, covered)
      }
      for (const event of covered) counts[event] = (counts[event] ?? 0) + 1
    }
    return counts
  }

  it("f7CoverageTest: M5c の必須事象（提示・選択・選択フェーズ中の他操作の拒否・2遺跡の連続選択・行動枠0・相手側の秘匿・再領有・決着後の公開・選択なしの即時経路・霧なしの公開）がすべて起きている", () => {
    const counts = countsOf([...itfFiles(PINNED.dir), ...itfFiles(CHOICE_DIR), ...itfFiles(WITNESS_FIXTURES)])
    const missing = F7_REQUIRED_EVENTS.filter((key) => !((counts[key] ?? 0) > 0))
    expect(missing, JSON.stringify(counts)).toEqual([])
  }, 60_000)

  it("f7PinnedCoverageTest: Witness を除いた固定シードの f7_mbt 50本と補完トレースだけでも、必須事象がすべて起きている", () => {
    const counts = countsOf([...itfFiles(PINNED.dir), ...itfFiles(CHOICE_DIR)])
    const missing = F7_PINNED_REQUIRED_EVENTS.filter((key) => !((counts[key] ?? 0) > 0))
    expect(missing, JSON.stringify(counts)).toEqual([])
  }, 60_000)
})

describe("故意に壊した選択フェーズ・観測・イベントフィルタの検出（偽陰性の防止）", () => {
  let dir: string
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "f7-itf-mutation-"))
  })
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  // Witness（短く事象が濃い）→ 補完トレース（台本・探索・霧なし・選択なし）→ f7_mbt の順に探す。
  const candidates = (): LoadedF7Trace[] => [
    ...itfFiles(WITNESS_FIXTURES).map((file) => loadF7Trace(file)),
    ...itfFiles(CHOICE_DIR).map((file) => loadF7Trace(file)),
    ...itfFiles(PINNED.dir).map((file) => loadF7Trace(file)),
  ]
  const evidenceOf = (result: F7ReplayResult): string =>
    [result.mismatch?.error ?? "", ...(result.mismatch?.differences.map((d) => d.path) ?? [])].join(" ")

  it("f7MutationCountTest: 選択フェーズのミュータントは15種以上で、ID が重複せず、タスク定義書の16種をすべて含む", () => {
    expect(F7_ENGINE_MUTATIONS.length).toBeGreaterThanOrEqual(15)
    expect(new Set(F7_ENGINE_MUTATIONS.map((m) => m.id)).size).toBe(F7_ENGINE_MUTATIONS.length)
    const ids = F7_ENGINE_MUTATIONS.map((m) => m.id)
    for (const id of [
      "leaksPhaseToOpponent", "leaksPendingChoiceToOpponent", "hidesChoiceFromActivePlayer", "activePhaseMaskedAsPlayerTurn",
      "consumesSlotOnChoice", "rejectsZeroSlotChoice", "allowsEndTurnInChoice", "allowsStepMoveInChoice", "immediateRewardInsteadOfChoice",
      "doubleRuinsReward", "wrongMultiQueueOrder", "earlyTurnEndBeforeQueueEmpty", "recaptureOffersRuinsAgain", "eventsLeakRuinsOffered",
      "finishHidesChoiceOrRuinsLog", "noChoiceConfigStillEntersPhase",
    ]) expect(ids, id).toContain(id)
  })

  it.each(F7_ENGINE_MUTATIONS.map((m) => [m.id, m] as const))("f7MutationDetectedTest: %s を検出し、想定の evidence を含む回帰ITFと差分JSONを一時ディレクトリへ保存する", (_id, mutation) => {
    const sub = join(dir, mutation.id)
    let detected: F7ReplayResult | undefined
    for (const loaded of candidates()) {
      const result = replayF7Trace(loaded, { engine: mutation.engine, regressionDir: sub })
      if (!result.ok) {
        detected = result
        break
      }
    }
    expect(detected, `${mutation.label} を検出できません`).toBeDefined()
    const result = detected as F7ReplayResult
    expect(evidenceOf(result)).toContain(mutation.evidence)
    const { itfPath, diffPath } = result.regression ?? { itfPath: "", diffPath: "" }
    expect(itfPath.startsWith(sub) && diffPath.startsWith(sub)).toBe(true)
    expect(existsSync(itfPath) && existsSync(diffPath)).toBe(true)
    expect(JSON.parse(readFileSync(diffPath, "utf8"))).toMatchObject({ trace: result.name, stepIndex: result.mismatch?.stepIndex })
  }, 60_000)

  it("f7RegressionDirCleanTest: クリーンなテスト実行後の tests/regressions/itf は .gitkeep だけ", () => {
    expect(readdirSync(DEFAULT_REGRESSION_DIR)).toEqual([".gitkeep"])
  })
})
