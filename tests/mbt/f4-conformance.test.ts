// M4a F4 の形式モデル formal/f4_domestic_combat.qnt・formal/witnesses/f4_witnesses.qnt と TS エンジンの照合。
// - シミュレータの --mbt トレース（npm test の pretest / npm run mbt:f4:traces が生成する）
//   - 固定シード 20261129 の f4_mbt 50本（artifacts/m4a-traces）
//   - 戦闘・決着の補完（artifacts/m4a-combat-traces。tests/mbt/models/f4_combat_mbt.qnt のガイド付き step、固定シード）
// - npm run mbt:f4:fresh（F4_FRESH=1）のときだけ、毎回変わるシードの f4_mbt 50本（artifacts/m4a-fresh-traces）
// - TLC の Witness 反例8本（固定フィクスチャ tests/mbt/fixtures/m4a-witnesses と、あれば artifacts/m4a-witnesses の生成版）
// - 故意に壊したエンジン（M4a の規則を中心に18種以上）の検出と、回帰ITF・差分JSONの保存
// 毎ステップ、観測16項目（未配置の予備は TS の units に無いことを含む）・イベントから組み立てた要約・許可される操作の集合を完全一致で比べる。
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { checkF4Witness, F4_WITNESS_NAMES } from "../../scripts/f4-domestic-witness.mjs"
import { parseStrictItfJson } from "../../scripts/itf-strict.mjs"
import { F4_ENGINE_MUTATIONS } from "./helpers/f4-engine-mutations.ts"
import { DEFAULT_REGRESSION_DIR } from "./replay-runner.ts"
import { loadF4Trace, replayF4Trace } from "./f4-replay-runner.ts"
import type { F4ReplayResult, LoadedF4Trace } from "./f4-replay-runner.ts"
import { f4CoverageOf } from "./f4-coverage.ts"
import { f4WitnessSetProblems, readF4WitnessDir } from "./f4-witness-set.ts"
import type { F4WitnessEntry } from "./f4-witness-set.ts"

const root = (path: string): string => fileURLToPath(new URL(`../../${path}`, import.meta.url))
const itfFiles = (dir: string, prefix = ""): string[] =>
  existsSync(dir)
    ? readdirSync(dir).filter((file) => file.endsWith(".itf.json") && file.startsWith(prefix)).sort().map((file) => join(dir, file))
    : []
const rawStates = (file: string): Record<string, any>[] => parseStrictItfJson(readFileSync(file, "utf8"), basename(file)).states

const PINNED_SEED = 20261129
const TRACE_COUNT = 50
const MAX_STEPS = 40
const MODEL = "formal/f4_domestic_combat.qnt"

function expectConformance(result: F4ReplayResult): void {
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

const PINNED: TraceSet = { label: "固定シード", dir: root("artifacts/m4a-traces"), seed: PINNED_SEED }
const COMBAT_DIR = root("artifacts/m4a-combat-traces")
const FRESH_SETS: readonly TraceSet[] =
  process.env["F4_FRESH"] === "1" ? [{ label: "新規シード", dir: root("artifacts/m4a-fresh-traces") }] : []

describe.each([PINNED, ...FRESH_SETS])("F4 の --mbt トレース（f4_mbt）: $label", (set) => {
  const files = itfFiles(set.dir)

  it("f4TraceSetTest: 50本あり、重複は2割未満で、すべて --max-steps=40 まで届き、seed.json が設定を記録している", () => {
    expect(files).toHaveLength(TRACE_COUNT)
    const contents = files.map((file) => JSON.stringify(rawStates(file)))
    expect(new Set(contents).size).toBeGreaterThan(TRACE_COUNT * 0.8)
    for (const file of files) expect(rawStates(file), file).toHaveLength(MAX_STEPS + 1)
    const seed = JSON.parse(readFileSync(join(set.dir, "seed.json"), "utf8"))
    expect(seed).toMatchObject({ model: MODEL, main: "f4_mbt", maxSteps: MAX_STEPS, traces: TRACE_COUNT })
    if (set.seed !== undefined) expect(seed.seed).toBe(set.seed)
  })

  it.each(files.map((file) => [basename(file), file]))("f4MbtConformanceTest: %s の全ステップが一致", (_name, file) => {
    const result = replayF4Trace(loadF4Trace(file))
    expectConformance(result)
    expect(result).toMatchObject({ source: "mbt", instance: "f4_mbt" })
  })
})

describe("F4 の戦闘・決着の補完トレース（f4_combat_mbt のガイド付き step）", () => {
  const files = itfFiles(COMBAT_DIR)

  it("f4CombatTraceSetTest: seed.json の3系統（combat・rush・idle）の本数どおりにあり、すべて --max-steps=40 まで届く", () => {
    const seed = JSON.parse(readFileSync(join(COMBAT_DIR, "seed.json"), "utf8"))
    expect(seed.runs.map((r: { step: string }) => r.step)).toEqual(["combatStep", "rushStep", "idleStep"])
    for (const run of seed.runs) {
      expect(run).toMatchObject({ model: "tests/mbt/models/f4_combat_mbt.qnt", main: "f4_combat_mbt", maxSteps: MAX_STEPS })
      expect(itfFiles(COMBAT_DIR, `${run.prefix}_`), run.prefix).toHaveLength(run.traces)
    }
    expect(files).toHaveLength(seed.runs.reduce((n: number, r: { traces: number }) => n + r.traces, 0))
    for (const file of files) expect(rawStates(file), file).toHaveLength(MAX_STEPS + 1)
  })

  it.each(files.map((file) => [basename(file), file]))("f4CombatConformanceTest: %s の全ステップが一致", (_name, file) => {
    const result = replayF4Trace(loadF4Trace(file))
    expectConformance(result)
    expect(result).toMatchObject({ source: "mbt", instance: "f4_combat_mbt" })
  })
})

const WITNESS_FIXTURES = root("tests/mbt/fixtures/m4a-witnesses")
const WITNESS_GENERATED = root("artifacts/m4a-witnesses")

describe("F4 の Witness 反例（W4-01〜W4-08）", () => {
  const fixtureFiles = itfFiles(WITNESS_FIXTURES)
  const generatedFiles = itfFiles(WITNESS_GENERATED, "W4-")

  it("f4WitnessFixtureSetTest: 固定フィクスチャは W4-01〜W4-08 の8本だけ", () => {
    expect(fixtureFiles.map((file) => basename(file, ".itf.json"))).toEqual([...F4_WITNESS_NAMES])
  })

  it("f4WitnessSetAcceptanceTest: 固定フィクスチャと生成版（あれば）は、8本が揃い、事象が成立し、TS コアと全ステップ一致する", () => {
    expect(f4WitnessSetProblems(readF4WitnessDir(WITNESS_FIXTURES)), "固定").toEqual([])
    if (generatedFiles.length > 0) expect(f4WitnessSetProblems(readF4WitnessDir(WITNESS_GENERATED)), "生成").toEqual([])
  })

  it("f4WitnessGeneratedSyncTest: 生成版があれば、固定フィクスチャと同じ状態列", () => {
    for (const file of generatedFiles) {
      expect(JSON.stringify(rawStates(file)), basename(file)).toBe(JSON.stringify(rawStates(join(WITNESS_FIXTURES, basename(file)))))
    }
  })

  describe("受入条件", () => {
    const fixtures = (): F4WitnessEntry[] => readF4WitnessDir(WITNESS_FIXTURES)
    const replace = (entries: F4WitnessEntry[], name: string, fn: (itf: any) => void): F4WitnessEntry[] =>
      entries.map((entry) => {
        if (entry.name !== name) return entry
        const itf = JSON.parse(entry.text)
        fn(itf)
        return { name, text: JSON.stringify(itf) }
      })
    const variable = (state: Record<string, any>, name: string): any => state[Object.keys(state).find((k) => k.endsWith(`::${name}`)) as string]

    it("f4WitnessMissingTest: 8本が揃っていなければ不合格", () => {
      expect(f4WitnessSetProblems(fixtures().filter((e) => e.name !== "W4-08")).join("\n")).toContain("W4-01〜W4-08")
    })

    it("f4WitnessEventMissingTest: 事象の起きない反例（W4-05 の中身を W4-01 として置いた）は不合格", () => {
      const w05 = fixtures().find((e) => e.name === "W4-05") as F4WitnessEntry
      const forged = replace(fixtures(), "W4-01", (itf) => { itf.states = JSON.parse(w05.text).states })
      expect(f4WitnessSetProblems(forged).join("\n")).toContain("W4-01: Witness の事象を確認できません")
    })

    it("f4WitnessSummaryForgedTest: 状態差では分からない要約の偽装（W4-08 の lastAction.crit を false）も TS コアとの照合で不合格", () => {
      const forged = replace(fixtures(), "W4-08", (itf) => {
        for (const s of itf.states) {
          const la = variable(s, "lastAction")
          if (la.kind.tag === "MeleeAttackAction") la.crit = false
        }
      })
      expect(f4WitnessSetProblems(forged).join("\n")).toContain("W4-08: TS コアとステップ")
    })
  })

  const all = [
    ...fixtureFiles.map((file) => [`固定 ${basename(file)}`, file, basename(file, ".itf.json")] as const),
    ...generatedFiles.map((file) => [`生成 ${basename(file)}`, file, basename(file, ".itf.json")] as const),
  ]
  it.each(all)("f4WitnessConformanceTest: %s の全ステップが一致し、Witness の事象が独立チェッカーで確認できる", (_label, file, name) => {
    const result = replayF4Trace(loadF4Trace(file))
    expectConformance(result)
    expect(result.source).toBe("tlc")
    expect(checkF4Witness(name, rawStates(file))).toContain("反例")
  })
})

describe("固定セット（トレース＋Witness）で起きた事象（空振りの防止）", () => {
  const sources = (): string[] => [...itfFiles(PINNED.dir), ...itfFiles(COMBAT_DIR), ...itfFiles(WITNESS_FIXTURES)]

  it("f4CoverageTest: 移動・攻撃・会心あり/なし・地形バフ・防衛施設・施設の生産・徴兵と不発・行動枠の増加・遺跡・資源・各決着が起きている", () => {
    const counts: Record<string, number> = {}
    for (const file of sources()) {
      for (const event of f4CoverageOf(replayF4Trace(loadF4Trace(file), { regressionDir: null }))) counts[event] = (counts[event] ?? 0) + 1
    }
    const required = [
      "StepMove", "MeleeAttack", "BuildFacility", "Recruit", "EndPlayerTurn", "stayFinished",
      "会心あり", "会心なし", "丘+1", "森-1", "防衛施設-1", "防衛施設で最低1", "撃破進入", "反撃撃破", "防衛施設の破壊",
      "経済施設の生産", "科学施設の生産", "首都の科学", "徴兵の出現", "徴兵の不発", "行動枠の閾値増加", "遺跡の探索", "資源の資金", "資源の科学",
      "先着", "接続の安定生産", "自動回復",
      "決着:CapitalFall", "決着:EconomicVictory", "決着:VpVictory", "決着:DrawResult",
    ]
    const missing = required.filter((key) => !((counts[key] ?? 0) > 0))
    expect(missing, JSON.stringify(counts)).toEqual([])
  })

  it("f4PinnedCoverageTest: 固定シードの f4_mbt 50本と補完トレースだけでも、移動・攻撃・会心・建設・徴兵・不発・遺跡・主要決着が起きている", () => {
    const counts: Record<string, number> = {}
    for (const file of [...itfFiles(PINNED.dir), ...itfFiles(COMBAT_DIR)]) {
      for (const event of f4CoverageOf(replayF4Trace(loadF4Trace(file), { regressionDir: null }))) counts[event] = (counts[event] ?? 0) + 1
    }
    const required = [
      "StepMove", "MeleeAttack", "会心あり", "会心なし", "BuildFacility", "徴兵の出現", "徴兵の不発", "遺跡の探索",
      "決着:CapitalFall", "決着:EconomicVictory", "決着:VpVictory", "決着:DrawResult",
    ]
    expect(required.filter((key) => !((counts[key] ?? 0) > 0)), JSON.stringify(counts)).toEqual([])
  })
})

describe("故意に壊した F4 エンジンの検出（偽陰性の防止）", () => {
  let dir: string
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "f4-itf-mutation-"))
  })
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  // Witness（短く事象が濃い）→ 補完トレース → f4_mbt の順に探す。
  const candidates = (): LoadedF4Trace[] => [
    ...itfFiles(WITNESS_FIXTURES).map((file) => loadF4Trace(file)),
    ...itfFiles(COMBAT_DIR).map((file) => loadF4Trace(file)),
    ...itfFiles(PINNED.dir).map((file) => loadF4Trace(file)),
  ]
  const evidenceOf = (result: F4ReplayResult): string =>
    [result.mismatch?.error ?? "", ...(result.mismatch?.differences.map((d) => d.path) ?? [])].join(" ")

  it("f4MutationCountTest: ミュータントは18種以上で、ID が重複しない", () => {
    expect(F4_ENGINE_MUTATIONS.length).toBeGreaterThanOrEqual(18)
    expect(new Set(F4_ENGINE_MUTATIONS.map((m) => m.id)).size).toBe(F4_ENGINE_MUTATIONS.length)
  })

  it.each(F4_ENGINE_MUTATIONS.map((m) => [m.id, m] as const))("f4MutationDetectedTest: %s を検出し、回帰ITFと差分JSONを保存する", (_id, mutation) => {
    const sub = join(dir, mutation.id)
    let detected: F4ReplayResult | undefined
    for (const loaded of candidates()) {
      const result = replayF4Trace(loaded, { engine: mutation.engine, regressionDir: sub })
      if (!result.ok) {
        detected = result
        break
      }
    }
    expect(detected, `${mutation.label} を検出できません`).toBeDefined()
    const result = detected as F4ReplayResult
    expect(evidenceOf(result)).toContain(mutation.evidence)
    const { itfPath, diffPath } = result.regression ?? { itfPath: "", diffPath: "" }
    expect(existsSync(itfPath) && existsSync(diffPath)).toBe(true)
    expect(JSON.parse(readFileSync(diffPath, "utf8"))).toMatchObject({ trace: result.name, stepIndex: result.mismatch?.stepIndex })
  })

  it("f4RegressionDirCleanTest: クリーンなテスト実行後の tests/regressions/itf は .gitkeep だけ", () => {
    expect(readdirSync(DEFAULT_REGRESSION_DIR)).toEqual([".gitkeep"])
  })
})
