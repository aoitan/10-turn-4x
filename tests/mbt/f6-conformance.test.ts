// M5a F6 の形式モデル formal/f6_hybrid_fog.qnt・formal/witnesses/f6_witnesses.qnt と TS エンジン（霧・観測射影を含む）の照合。
// - シミュレータの --mbt トレース（npm test の pretest / npm run mbt:f6:traces が生成する）
//   - 固定シードの f6_mbt 50本（artifacts/m5a-traces）
//   - 霧の事象の補完（artifacts/m5a-fog-traces。tests/mbt/models/f6_fog_mbt.qnt の台本 step・探索 step・霧なしの比較、固定シード）
// - npm run mbt:f6:fresh（F6_FRESH=1）のときだけ、毎回変わるシードの f6_mbt 50本（artifacts/m5a-fresh-traces）
// - TLC の Witness 反例6本（固定フィクスチャ tests/mbt/fixtures/m5a-witnesses と、あれば artifacts/m5a-witnesses の生成版）
// - 故意に壊した霧・観測射影（20種以上）の検出と、一時ディレクトリへの回帰ITF・差分JSONの保存
// 毎ステップ、観測18項目・霧の記憶（explored・snapshots）・両勢力の観測射影（observation）・要約・許可される操作の集合を完全一致で比べ、
// TS の拡張（相手手番の行動枠の秘匿・公開情報・視界の配列・イベントフィルタの非漏洩）も確かめる。
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { checkF6Witness, F6_WITNESS_NAMES } from "../../scripts/f6-hybrid-fog-witness.mjs"
import { parseStrictItfJson } from "../../scripts/itf-strict.mjs"
import { F6_ENGINE_MUTATIONS } from "./helpers/f6-engine-mutations.ts"
import { DEFAULT_REGRESSION_DIR } from "./replay-runner.ts"
import { loadF6Trace, replayF6Trace } from "./f6-replay-runner.ts"
import type { F6ReplayResult, LoadedF6Trace } from "./f6-replay-runner.ts"
import { F6_PINNED_REQUIRED_EVENTS, F6_REQUIRED_EVENTS, f6CoverageOf } from "./f6-coverage.ts"
import { f6WitnessSetProblems, readF6WitnessDir } from "./f6-witness-set.ts"
import type { F6WitnessEntry } from "./f6-witness-set.ts"

const root = (path: string): string => fileURLToPath(new URL(`../../${path}`, import.meta.url))
const itfFiles = (dir: string, prefix = ""): string[] =>
  existsSync(dir)
    ? readdirSync(dir).filter((file) => file.endsWith(".itf.json") && file.startsWith(prefix)).sort().map((file) => join(dir, file))
    : []
const rawStates = (file: string): Record<string, any>[] => parseStrictItfJson(readFileSync(file, "utf8"), basename(file)).states

const PINNED_SEED = 20261203
const TRACE_COUNT = 50
const MAX_STEPS = 50
const MODEL = "formal/f6_hybrid_fog.qnt"
const FOG_MODEL = "tests/mbt/models/f6_fog_mbt.qnt"
const SCRIPTED_STEPS = ["redarkStep", "sightStep", "seaStep", "compositeStep"]

function expectConformance(result: F6ReplayResult): void {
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

const PINNED: TraceSet = { label: "固定シード", dir: root("artifacts/m5a-traces"), seed: PINNED_SEED }
const FOG_DIR = root("artifacts/m5a-fog-traces")
const FRESH_SETS: readonly TraceSet[] =
  process.env["F6_FRESH"] === "1" ? [{ label: "新規シード", dir: root("artifacts/m5a-fresh-traces") }] : []

describe.each([PINNED, ...FRESH_SETS])("F6 の --mbt トレース（f6_mbt）: $label", (set) => {
  const files = itfFiles(set.dir)

  it("f6TraceSetTest: 50本あり、重複は2割未満で、すべて --max-steps=50 まで届き、seed.json が設定を記録している", () => {
    expect(files).toHaveLength(TRACE_COUNT)
    const stateLists = files.map((file) => rawStates(file))
    const contents = stateLists.map((states) => JSON.stringify(states))
    expect(new Set(contents).size).toBeGreaterThan(TRACE_COUNT * 0.8)
    stateLists.forEach((states, i) => expect(states, files[i]).toHaveLength(MAX_STEPS + 1))
    const seed = JSON.parse(readFileSync(join(set.dir, "seed.json"), "utf8"))
    expect(seed).toMatchObject({ model: MODEL, main: "f6_mbt", maxSteps: MAX_STEPS, traces: TRACE_COUNT })
    if (set.seed !== undefined) expect(seed.seed).toBe(set.seed)
  }, 20_000)

  it.each(files.map((file) => [basename(file), file]))("f6MbtConformanceTest: %s の全ステップが霧・両勢力の観測まで一致", (_name, file) => {
    const result = replayF6Trace(loadF6Trace(file))
    expectConformance(result)
    expect(result).toMatchObject({ source: "mbt", instance: "f6_mbt" })
  })
})

describe("F6 の霧の事象の補完トレース（f6_fog_mbt のガイド付き step と霧なしの比較）", () => {
  const files = itfFiles(FOG_DIR)

  it("f6FogTraceSetTest: seed.json の台本4系統・探索 step・霧なしの本数どおりにあり、すべて --max-steps=50 まで届く", () => {
    const seed = JSON.parse(readFileSync(join(FOG_DIR, "seed.json"), "utf8"))
    expect(seed.runs.map((r: { step: string }) => r.step)).toEqual([...SCRIPTED_STEPS, "skirmishStep", "step"])
    expect(seed.runs.map((r: { main: string }) => r.main)).toEqual([
      "f6_fog_mbt", "f6_fog_mbt", "f6_fog_mbt", "f6_fog_mbt", "f6_fog_mbt", "f6_fog_mbt_nofog",
    ])
    for (const run of seed.runs) {
      expect(run).toMatchObject({ model: FOG_MODEL, maxSteps: MAX_STEPS })
      expect(itfFiles(FOG_DIR, `${run.prefix}_`), run.prefix).toHaveLength(run.traces)
    }
    expect(seed.runs.find((r: { step: string }) => r.step === "skirmishStep").traces).toBeGreaterThanOrEqual(20)
    expect(seed.runs.find((r: { step: string }) => r.step === "step").traces).toBeGreaterThanOrEqual(5)
    expect(files).toHaveLength(seed.runs.reduce((n: number, r: { traces: number }) => n + r.traces, 0))
    for (const file of files) expect(rawStates(file), file).toHaveLength(MAX_STEPS + 1)
  }, 20_000)

  it.each(files.map((file) => [basename(file), file]))("f6FogConformanceTest: %s の全ステップが一致", (_name, file) => {
    const result = replayF6Trace(loadF6Trace(file))
    expectConformance(result)
    expect(result.source).toBe("mbt")
    expect(["f6_fog_mbt", "f6_fog_mbt_nofog"]).toContain(result.instance)
  })
})

const WITNESS_FIXTURES = root("tests/mbt/fixtures/m5a-witnesses")
const WITNESS_GENERATED = root("artifacts/m5a-witnesses")

describe("F6 の Witness 反例（W6-01〜W6-06）", () => {
  const fixtureFiles = itfFiles(WITNESS_FIXTURES)
  const generatedFiles = itfFiles(WITNESS_GENERATED, "W6-")

  it("f6WitnessFixtureSetTest: 固定フィクスチャは W6-01〜W6-06 の6本だけ", () => {
    expect(fixtureFiles.map((file) => basename(file, ".itf.json"))).toEqual([...F6_WITNESS_NAMES])
  })

  it("f6WitnessSetAcceptanceTest: 固定フィクスチャと生成版（あれば）は、6本が揃い、事象が成立し、TS コアと全ステップ一致する", () => {
    expect(f6WitnessSetProblems(readF6WitnessDir(WITNESS_FIXTURES)), "固定").toEqual([])
    if (generatedFiles.length > 0) expect(f6WitnessSetProblems(readF6WitnessDir(WITNESS_GENERATED)), "生成").toEqual([])
  })

  it("f6WitnessGeneratedSyncTest: 生成版があれば、固定フィクスチャと同じ状態列", () => {
    for (const file of generatedFiles) {
      expect(JSON.stringify(rawStates(file)), basename(file)).toBe(JSON.stringify(rawStates(join(WITNESS_FIXTURES, basename(file)))))
    }
  })

  describe("受入条件", () => {
    const fixtures = (): F6WitnessEntry[] => readF6WitnessDir(WITNESS_FIXTURES)
    const replace = (entries: F6WitnessEntry[], name: string, fn: (itf: any) => void): F6WitnessEntry[] =>
      entries.map((entry) => {
        if (entry.name !== name) return entry
        const itf = JSON.parse(entry.text)
        fn(itf)
        return { name, text: JSON.stringify(itf) }
      })

    it("f6WitnessMissingTest: 6本が揃っていなければ不合格", () => {
      expect(f6WitnessSetProblems(fixtures().filter((e) => e.name !== "W6-06")).join("\n")).toContain("W6-01〜W6-06")
    })

    it("f6WitnessEventMissingTest: 事象の起きない反例（W6-04 の中身を W6-01 として置いた）は不合格", () => {
      const w04 = fixtures().find((e) => e.name === "W6-04") as F6WitnessEntry
      const forged = replace(fixtures(), "W6-01", (itf) => { itf.states = JSON.parse(w04.text).states })
      expect(f6WitnessSetProblems(forged).join("\n")).toContain("W6-01: Witness の事象を確認できません")
    })
  })

  const all = [
    ...fixtureFiles.map((file) => [`固定 ${basename(file)}`, file, basename(file, ".itf.json")] as const),
    ...generatedFiles.map((file) => [`生成 ${basename(file)}`, file, basename(file, ".itf.json")] as const),
  ]
  it.each(all)("f6WitnessConformanceTest: %s の全ステップが霧・観測まで一致し、Witness の事象が独立チェッカーで確認できる", (_label, file, name) => {
    const result = replayF6Trace(loadF6Trace(file))
    expectConformance(result)
    expect(result.source).toBe("tlc")
    expect(checkF6Witness(name, rawStates(file))).toContain("反例")
  })
})

describe("固定セット（トレース＋Witness）で起きた霧の事象（空振りの防止）", () => {
  const coverageByFile = new Map<string, string[]>()
  const countsOf = (files: readonly string[]): Record<string, number> => {
    const counts: Record<string, number> = {}
    for (const file of files) {
      let covered = coverageByFile.get(file)
      if (covered === undefined) {
        const result = replayF6Trace(loadF6Trace(file), { regressionDir: null })
        expect(result.ok, `${basename(file)} が一致しない`).toBe(true)
        covered = f6CoverageOf(result)
        coverageByFile.set(file, covered)
      }
      for (const event of covered) counts[event] = (counts[event] ?? 0) + 1
    }
    return counts
  }

  it("f6CoverageTest: M5a の必須事象（通過非周囲公開・手番終了公開・再暗転と旧スナップショット・再接近更新・未探索マス上の1歩外視認と離脱・歩行前長距離と視認・経済秘匿・ADR-M5a-01 の複合手番・科学勝利と VP 決着の全公開・霧なし境界）がすべて起きている", () => {
    const counts = countsOf([...itfFiles(PINNED.dir), ...itfFiles(FOG_DIR), ...itfFiles(WITNESS_FIXTURES)])
    const missing = F6_REQUIRED_EVENTS.filter((key) => !((counts[key] ?? 0) > 0))
    expect(missing, JSON.stringify(counts)).toEqual([])
  }, 30_000)

  it("f6PinnedCoverageTest: Witness を除いた固定シードの f6_mbt 50本と補完トレースだけでも、必須事象がすべて起きている", () => {
    const counts = countsOf([...itfFiles(PINNED.dir), ...itfFiles(FOG_DIR)])
    const missing = F6_PINNED_REQUIRED_EVENTS.filter((key) => !((counts[key] ?? 0) > 0))
    expect(missing, JSON.stringify(counts)).toEqual([])
  }, 30_000)

  it("f6CompositeEconomyTest: ADR-M5a-01 で全探索から外した同一手番の追加研究・徴兵不発・解禁の混在が両勢力で起き、その間の相手の観測は1ビットも変わらない", () => {
    const composite = itfFiles(FOG_DIR, "composite_")
    expect(composite.length).toBeGreaterThan(0)
    const counts = countsOf(composite)
    for (const key of ["ADR-M5a-01 複合手番:A", "ADR-M5a-01 複合手番:B", "複合手番中の相手観測不変:A", "複合手番中の相手観測不変:B", "科学勝利全公開"]) {
      expect(counts[key] ?? 0, key).toBeGreaterThan(0)
    }
  }, 20_000)
})

describe("故意に壊した霧・観測射影の検出（偽陰性の防止）", () => {
  let dir: string
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "f6-itf-mutation-"))
  })
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  // Witness（短く事象が濃い）→ 補完トレース（台本・探索・霧なし）→ f6_mbt の順に探す。
  const candidates = (): LoadedF6Trace[] => [
    ...itfFiles(WITNESS_FIXTURES).map((file) => loadF6Trace(file)),
    ...itfFiles(FOG_DIR).map((file) => loadF6Trace(file)),
    ...itfFiles(PINNED.dir).map((file) => loadF6Trace(file)),
  ]
  const evidenceOf = (result: F6ReplayResult): string =>
    [result.mismatch?.error ?? "", ...(result.mismatch?.differences.map((d) => d.path) ?? [])].join(" ")

  it("f6MutationCountTest: 霧・観測射影のミュータントは20種以上で、ID が重複しない", () => {
    expect(F6_ENGINE_MUTATIONS.length).toBeGreaterThanOrEqual(20)
    expect(new Set(F6_ENGINE_MUTATIONS.map((m) => m.id)).size).toBe(F6_ENGINE_MUTATIONS.length)
  })

  it.each(F6_ENGINE_MUTATIONS.map((m) => [m.id, m] as const))("f6MutationDetectedTest: %s を検出し、想定の evidence を含む回帰ITFと差分JSONを一時ディレクトリへ保存する", (_id, mutation) => {
    const sub = join(dir, mutation.id)
    let detected: F6ReplayResult | undefined
    for (const loaded of candidates()) {
      const result = replayF6Trace(loaded, { engine: mutation.engine, regressionDir: sub })
      if (!result.ok) {
        detected = result
        break
      }
    }
    expect(detected, `${mutation.label} を検出できません`).toBeDefined()
    const result = detected as F6ReplayResult
    expect(evidenceOf(result)).toContain(mutation.evidence)
    const { itfPath, diffPath } = result.regression ?? { itfPath: "", diffPath: "" }
    expect(itfPath.startsWith(sub) && diffPath.startsWith(sub)).toBe(true)
    expect(existsSync(itfPath) && existsSync(diffPath)).toBe(true)
    expect(JSON.parse(readFileSync(diffPath, "utf8"))).toMatchObject({ trace: result.name, stepIndex: result.mismatch?.stepIndex })
  }, 20_000)

  it("f6RegressionDirCleanTest: クリーンなテスト実行後の tests/regressions/itf は .gitkeep だけ", () => {
    expect(readdirSync(DEFAULT_REGRESSION_DIR)).toEqual([".gitkeep"])
  })
})
