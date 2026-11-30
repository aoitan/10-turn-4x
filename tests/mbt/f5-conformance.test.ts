// M4b F5 の形式モデル formal/f5_tech_ranged.qnt・formal/witnesses/f5_witnesses.qnt と TS エンジンの照合。
// - シミュレータの --mbt トレース（npm test の pretest / npm run mbt:f5:traces が生成する）
//   - 固定シード 20261201 の f5_mbt 50本（artifacts/m4b-traces）
//   - M4b 事象の補完（artifacts/m4b-ranged-traces。tests/mbt/models/f5_ranged_mbt.qnt の台本 step 7本と探索 step、固定シード）
// - npm run mbt:f5:fresh（F5_FRESH=1）のときだけ、毎回変わるシードの f5_mbt 50本（artifacts/m4b-fresh-traces）
// - TLC の Witness 反例8本（固定フィクスチャ tests/mbt/fixtures/m4b-witnesses と、あれば artifacts/m4b-witnesses の生成版）
// - 故意に壊したエンジン（M4b の規則を中心に20種以上）の検出と、一時ディレクトリへの回帰ITF・差分JSONの保存
// 毎ステップ、観測18項目（技術・世界初解禁ターンを含む）・イベントから組み立てた要約・許可される操作の集合を完全一致で比べる。
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { checkF5Witness, F5_WITNESS_NAMES } from "../../scripts/f5-tech-ranged-witness.mjs"
import { parseStrictItfJson } from "../../scripts/itf-strict.mjs"
import { F5_ENGINE_MUTATIONS } from "./helpers/f5-engine-mutations.ts"
import { DEFAULT_REGRESSION_DIR } from "./replay-runner.ts"
import { loadF5Trace, replayF5Trace } from "./f5-replay-runner.ts"
import type { F5ReplayResult, LoadedF5Trace } from "./f5-replay-runner.ts"
import { F5_REQUIRED_EVENTS, f5CoverageOf } from "./f5-coverage.ts"
import { f5WitnessSetProblems, readF5WitnessDir } from "./f5-witness-set.ts"
import type { F5WitnessEntry } from "./f5-witness-set.ts"

const root = (path: string): string => fileURLToPath(new URL(`../../${path}`, import.meta.url))
const itfFiles = (dir: string, prefix = ""): string[] =>
  existsSync(dir)
    ? readdirSync(dir).filter((file) => file.endsWith(".itf.json") && file.startsWith(prefix)).sort().map((file) => join(dir, file))
    : []
const rawStates = (file: string): Record<string, any>[] => parseStrictItfJson(readFileSync(file, "utf8"), basename(file)).states

const PINNED_SEED = 20261201
const TRACE_COUNT = 50
const MAX_STEPS = 50
const MODEL = "formal/f5_tech_ranged.qnt"
const RANGED_MODEL = "tests/mbt/models/f5_ranged_mbt.qnt"
const SCRIPTED_STEPS = ["lethalStep", "counterStep", "minDamageStep", "navigationStep", "domesticStep", "spreadStep", "medievalStep"]

function expectConformance(result: F5ReplayResult): void {
  const { mismatch, regression } = result
  const report =
    mismatch === undefined
      ? "一致"
      : `${result.instance}/${result.name} ステップ${mismatch.stepIndex}（${JSON.stringify(mismatch.step)}）: ` +
        `${mismatch.error ?? JSON.stringify(mismatch.differences)} 保存先: ${regression?.diffPath ?? "なし"}`
  expect(report).toBe("一致")
  expect(result.comparedSteps).toBe(result.totalSteps)
}

interface TraceSet {
  readonly label: string
  readonly dir: string
  readonly seed?: number
}

const PINNED: TraceSet = { label: "固定シード", dir: root("artifacts/m4b-traces"), seed: PINNED_SEED }
const RANGED_DIR = root("artifacts/m4b-ranged-traces")
const FRESH_SETS: readonly TraceSet[] =
  process.env["F5_FRESH"] === "1" ? [{ label: "新規シード", dir: root("artifacts/m4b-fresh-traces") }] : []

describe.each([PINNED, ...FRESH_SETS])("F5 の --mbt トレース（f5_mbt）: $label", (set) => {
  const files = itfFiles(set.dir)

  it("f5TraceSetTest: 50本あり、重複は2割未満で、すべて --max-steps=50 まで届き、seed.json が設定を記録している", () => {
    expect(files).toHaveLength(TRACE_COUNT)
    const contents = files.map((file) => JSON.stringify(rawStates(file)))
    expect(new Set(contents).size).toBeGreaterThan(TRACE_COUNT * 0.8)
    for (const file of files) expect(rawStates(file), file).toHaveLength(MAX_STEPS + 1)
    const seed = JSON.parse(readFileSync(join(set.dir, "seed.json"), "utf8"))
    expect(seed).toMatchObject({ model: MODEL, main: "f5_mbt", maxSteps: MAX_STEPS, traces: TRACE_COUNT })
    if (set.seed !== undefined) expect(seed.seed).toBe(set.seed)
  })

  it.each(files.map((file) => [basename(file), file]))("f5MbtConformanceTest: %s の全ステップが一致", (_name, file) => {
    const result = replayF5Trace(loadF5Trace(file))
    expectConformance(result)
    expect(result).toMatchObject({ source: "mbt", instance: "f5_mbt" })
  })
})

describe("F5 の M4b 事象の補完トレース（f5_ranged_mbt のガイド付き step）", () => {
  const files = itfFiles(RANGED_DIR)

  it("f5RangedTraceSetTest: seed.json の台本7系統と探索 step の本数どおりにあり、すべて --max-steps=50 まで届く", () => {
    const seed = JSON.parse(readFileSync(join(RANGED_DIR, "seed.json"), "utf8"))
    expect(seed.runs.map((r: { step: string }) => r.step)).toEqual([...SCRIPTED_STEPS, "skirmishStep"])
    for (const run of seed.runs) {
      expect(run).toMatchObject({ model: RANGED_MODEL, main: "f5_ranged_mbt", maxSteps: MAX_STEPS })
      expect(itfFiles(RANGED_DIR, `${run.prefix}_`), run.prefix).toHaveLength(run.traces)
    }
    expect(seed.runs.find((r: { step: string }) => r.step === "skirmishStep").traces).toBeGreaterThanOrEqual(20)
    expect(files).toHaveLength(seed.runs.reduce((n: number, r: { traces: number }) => n + r.traces, 0))
    for (const file of files) expect(rawStates(file), file).toHaveLength(MAX_STEPS + 1)
  })

  it.each(files.map((file) => [basename(file), file]))("f5RangedConformanceTest: %s の全ステップが一致", (_name, file) => {
    const result = replayF5Trace(loadF5Trace(file))
    expectConformance(result)
    expect(result).toMatchObject({ source: "mbt", instance: "f5_ranged_mbt" })
  })
})

const WITNESS_FIXTURES = root("tests/mbt/fixtures/m4b-witnesses")
const WITNESS_GENERATED = root("artifacts/m4b-witnesses")

describe("F5 の Witness 反例（W5-01〜W5-08）", () => {
  const fixtureFiles = itfFiles(WITNESS_FIXTURES)
  const generatedFiles = itfFiles(WITNESS_GENERATED, "W5-")

  it("f5WitnessFixtureSetTest: 固定フィクスチャは W5-01〜W5-08 の8本だけ", () => {
    expect(fixtureFiles.map((file) => basename(file, ".itf.json"))).toEqual([...F5_WITNESS_NAMES])
  })

  it("f5WitnessSetAcceptanceTest: 固定フィクスチャと生成版（あれば）は、8本が揃い、事象が成立し、TS コアと全ステップ一致する", () => {
    expect(f5WitnessSetProblems(readF5WitnessDir(WITNESS_FIXTURES)), "固定").toEqual([])
    if (generatedFiles.length > 0) expect(f5WitnessSetProblems(readF5WitnessDir(WITNESS_GENERATED)), "生成").toEqual([])
  })

  it("f5WitnessGeneratedSyncTest: 生成版があれば、固定フィクスチャと同じ状態列", () => {
    for (const file of generatedFiles) {
      expect(JSON.stringify(rawStates(file)), basename(file)).toBe(JSON.stringify(rawStates(join(WITNESS_FIXTURES, basename(file)))))
    }
  })

  describe("受入条件", () => {
    const fixtures = (): F5WitnessEntry[] => readF5WitnessDir(WITNESS_FIXTURES)
    const replace = (entries: F5WitnessEntry[], name: string, fn: (itf: any) => void): F5WitnessEntry[] =>
      entries.map((entry) => {
        if (entry.name !== name) return entry
        const itf = JSON.parse(entry.text)
        fn(itf)
        return { name, text: JSON.stringify(itf) }
      })
    const variable = (state: Record<string, any>, name: string): any => state[Object.keys(state).find((k) => k.endsWith(`::${name}`)) as string]

    it("f5WitnessMissingTest: 8本が揃っていなければ不合格", () => {
      expect(f5WitnessSetProblems(fixtures().filter((e) => e.name !== "W5-08")).join("\n")).toContain("W5-01〜W5-08")
    })

    it("f5WitnessEventMissingTest: 事象の起きない反例（W5-06 の中身を W5-07 として置いた）は不合格", () => {
      const w06 = fixtures().find((e) => e.name === "W5-06") as F5WitnessEntry
      const forged = replace(fixtures(), "W5-07", (itf) => { itf.states = JSON.parse(w06.text).states })
      expect(f5WitnessSetProblems(forged).join("\n")).toContain("W5-07: Witness の事象を確認できません")
    })

    it("f5WitnessSummaryForgedTest: 状態差では分からない要約の偽装（W5-01 の lastAction.capitalDefenseGranted を false）も TS コアとの照合で不合格", () => {
      const forged = replace(fixtures(), "W5-01", (itf) => {
        for (const s of itf.states) {
          const la = variable(s, "lastAction")
          if (la.kind.tag === "UnlockTechAction") la.capitalDefenseGranted = false
        }
      })
      expect(f5WitnessSetProblems(forged).join("\n")).toContain("W5-01: TS コアとステップ")
    })
  })

  const all = [
    ...fixtureFiles.map((file) => [`固定 ${basename(file)}`, file, basename(file, ".itf.json")] as const),
    ...generatedFiles.map((file) => [`生成 ${basename(file)}`, file, basename(file, ".itf.json")] as const),
  ]
  it.each(all)("f5WitnessConformanceTest: %s の全ステップが一致し、Witness の事象が独立チェッカーで確認できる", (_label, file, name) => {
    const result = replayF5Trace(loadF5Trace(file))
    expectConformance(result)
    expect(result.source).toBe("tlc")
    expect(checkF5Witness(name, rawStates(file))).toContain("反例")
  })
})

describe("固定セット（トレース＋Witness）で起きた事象（空振りの防止）", () => {
  const countsOf = (files: readonly string[]): Record<string, number> => {
    const counts: Record<string, number> = {}
    for (const file of files) {
      const result = replayF5Trace(loadF5Trace(file), { regressionDir: null })
      expect(result.ok, `${basename(file)} が一致しない`).toBe(true)
      for (const event of f5CoverageOf(result)) counts[event] = (counts[event] ?? 0) + 1
    }
    return counts
  }

  it("f5CoverageTest: M4b の主要事象（解禁・首都自動防衛・山越し長距離・防衛施設の長距離反撃・致死反撃・航海・航路化・内政 +1・伝播・追加研究・中世の科学勝利・技術 VP）がすべて起きている", () => {
    const counts = countsOf([...itfFiles(PINNED.dir), ...itfFiles(RANGED_DIR), ...itfFiles(WITNESS_FIXTURES)])
    const missing = F5_REQUIRED_EVENTS.filter((key) => !((counts[key] ?? 0) > 0))
    expect(missing, JSON.stringify(counts)).toEqual([])
  })

  it("f5PinnedCoverageTest: Witness を除いた固定シードの f5_mbt 50本と補完トレースだけでも、M4b の主要事象がすべて起きている", () => {
    const counts = countsOf([...itfFiles(PINNED.dir), ...itfFiles(RANGED_DIR)])
    const missing = F5_REQUIRED_EVENTS.filter((key) => !((counts[key] ?? 0) > 0))
    expect(missing, JSON.stringify(counts)).toEqual([])
  })
})

describe("故意に壊した F5 エンジンの検出（偽陰性の防止）", () => {
  let dir: string
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "f5-itf-mutation-"))
  })
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  // Witness（短く事象が濃い）→ 補完トレース（台本・探索）→ f5_mbt の順に探す。
  const candidates = (): LoadedF5Trace[] => [
    ...itfFiles(WITNESS_FIXTURES).map((file) => loadF5Trace(file)),
    ...itfFiles(RANGED_DIR).map((file) => loadF5Trace(file)),
    ...itfFiles(PINNED.dir).map((file) => loadF5Trace(file)),
  ]
  const evidenceOf = (result: F5ReplayResult): string =>
    [result.mismatch?.error ?? "", ...(result.mismatch?.differences.map((d) => d.path) ?? [])].join(" ")

  it("f5MutationCountTest: ミュータントは20種以上で、ID が重複しない", () => {
    expect(F5_ENGINE_MUTATIONS.length).toBeGreaterThanOrEqual(20)
    expect(new Set(F5_ENGINE_MUTATIONS.map((m) => m.id)).size).toBe(F5_ENGINE_MUTATIONS.length)
  })

  it.each(F5_ENGINE_MUTATIONS.map((m) => [m.id, m] as const))("f5MutationDetectedTest: %s を検出し、想定の evidence を含む回帰ITFと差分JSONを一時ディレクトリへ保存する", (_id, mutation) => {
    const sub = join(dir, mutation.id)
    let detected: F5ReplayResult | undefined
    for (const loaded of candidates()) {
      const result = replayF5Trace(loaded, { engine: mutation.engine, regressionDir: sub })
      if (!result.ok) {
        detected = result
        break
      }
    }
    expect(detected, `${mutation.label} を検出できません`).toBeDefined()
    const result = detected as F5ReplayResult
    expect(evidenceOf(result)).toContain(mutation.evidence)
    const { itfPath, diffPath } = result.regression ?? { itfPath: "", diffPath: "" }
    expect(itfPath.startsWith(sub) && diffPath.startsWith(sub)).toBe(true)
    expect(existsSync(itfPath) && existsSync(diffPath)).toBe(true)
    expect(JSON.parse(readFileSync(diffPath, "utf8"))).toMatchObject({ trace: result.name, stepIndex: result.mismatch?.stepIndex })
  })

  it("f5RegressionDirCleanTest: クリーンなテスト実行後の tests/regressions/itf は .gitkeep だけ", () => {
    expect(readdirSync(DEFAULT_REGRESSION_DIR)).toEqual([".gitkeep"])
  })
})
