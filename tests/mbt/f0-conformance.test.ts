// M3 F0 の形式モデル formal/f0_mvp_integrated.qnt（f0_mvp_main）・formal/witnesses/f0_witnesses.qnt と TS エンジンの照合。
// - シミュレータの --mbt トレース（固定シード 20261128 の50本。npm test の pretest / npm run mbt:traces が生成する）
// - npm run mbt:fresh（F0_FRESH=1）のときだけ、毎回変わるシードの50本
// - TLC の Witness 反例8本（固定フィクスチャ tests/mbt/fixtures/m3-witnesses と、あれば artifacts/m3-witnesses の生成版）
//   と、固定版と経路の違う別経路 Witness（tests/mbt/fixtures/m3-witness-alternates）
// - 故意に壊したエンジン（18種以上）の検出と、回帰ITF・差分JSONの保存
// 毎ステップ、観測13項目（ダミー除外ゼロ）と、イベントから組み立てた要約（手番終了の精算を含む）の双方を完全一致で比べる。
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { duplicateFirstTurn } from "../unit/helpers/duplicate-json.ts"
import { checkF0Witness, classifyF0Transitions, F0_WITNESS_NAMES } from "../../scripts/f0-mvp-witness.mjs"
import { parseStrictItfJson } from "../../scripts/itf-strict.mjs"
import { ENGINE_MUTATIONS } from "./helpers/engine-mutations.ts"
import { DEFAULT_REGRESSION_DIR, loadItfTrace, replayItfTrace } from "./replay-runner.ts"
import type { LoadedItfTrace, ReplayResult } from "./replay-runner.ts"
import { readF0WitnessDir, readWitnessDir, witnessSetProblems } from "./witness-set.ts"
import type { WitnessEntry } from "./witness-set.ts"

const root = (path: string): string => fileURLToPath(new URL(`../../${path}`, import.meta.url))
const itfFiles = (dir: string, prefix = ""): string[] =>
  existsSync(dir)
    ? readdirSync(dir).filter((file) => file.endsWith(".itf.json") && file.startsWith(prefix)).sort().map((file) => join(dir, file))
    : []
const rawStates = (file: string): Record<string, any>[] => parseStrictItfJson(readFileSync(file, "utf8"), basename(file)).states

const PINNED_SEED = 20261128
const TRACE_COUNT = 50
const MAX_STEPS = 40

/** 再生して、一致しなければ差分と保存先を示して失敗する。 */
function expectConformance(result: ReplayResult): void {
  const { mismatch, regression } = result
  const report =
    mismatch === undefined
      ? "一致"
      : `${result.instance}/${result.name} ステップ${mismatch.stepIndex}（${JSON.stringify(mismatch.step)}）: ` +
        `${mismatch.error ?? JSON.stringify(mismatch.differences)} 保存先: ${regression?.diffPath ?? "なし"}`
  expect(report).toBe("一致")
  expect(result.comparedSteps).toBe(result.totalSteps)
}

/**
 * トレースで起きた主要事象。状態と要約の差（モデルの観測値）と、独立チェッカーの遷移分類（精算の再計算）から数える。
 * どれも0本なら、その規則の照合が空振りしていることになる。
 */
function eventsOf(file: string, result: ReplayResult): string[] {
  const events = new Set<string>()
  for (const { step } of result.steps) events.add(step.action)
  const steps = result.steps
  steps.forEach(({ step, state, summary }, i) => {
    const prev = steps[i - 1]?.state
    if (summary.roadBuilt.length > 0) events.add("道路化")
    if (summary.firstArrival.length > 0) events.add("先着")
    if (summary.stableConnected.length > 0) events.add("接続の安定生産")
    if (summary.stableEnclave.length > 0) events.add("飛び地の安定生産")
    if (summary.healed.length > 0) events.add("自動回復")
    if (summary.captured.some((t) => !summary.firstArrival.includes(t))) events.add("同ターン収穫済みの奪取")
    if (step.action === "MeleeAttack" && summary.killed) events.add("撃破進入")
    if (step.action === "MeleeAttack" && prev !== undefined && (state.units[summary.unit]?.hp ?? 0) === 0) events.add("反撃撃破")
    if (prev !== undefined && step.action !== "EndPlayerTurn" && step.action !== "stayFinished") {
      const cut = (["A", "B"] as const).some((p) => (prev.connectedTiles[p] ?? []).some((t) => !(state.connectedTiles[p] ?? []).includes(t)))
      if (cut) events.add("敵進入による遮断")
    }
    if (prev?.status === "Playing" && state.status === "Finished") events.add(`決着:${state.victoryReason}`)
  })
  if (classifyF0Transitions(rawStates(file), "f0_mvp_main").some((t) => t.kind === "end" && t.settlement.stableConnected.length > 0)) {
    events.add("チェッカーの精算")
  }
  return [...events]
}

interface TraceSet {
  readonly label: string
  readonly dir: string
  readonly seed?: number
}

const PINNED: TraceSet = { label: "固定シード", dir: root("artifacts/m3-traces"), seed: PINNED_SEED }
const FRESH_SETS: readonly TraceSet[] =
  process.env["F0_FRESH"] === "1" ? [{ label: "新規シード", dir: root("artifacts/m3-fresh-traces") }] : []

describe.each([PINNED, ...FRESH_SETS])("F0 の --mbt トレース: $label", (set) => {
  const files = itfFiles(set.dir)

  // quint run は同じ状態列を複数回出すことがある。空振りを防ぐため、相異なるトレースを8割より多く求める。
  it("traceSetTest: 50本あり、重複は2割未満で、すべて --max-steps=40 まで届き、seed.json が設定を記録している", () => {
    expect(files).toHaveLength(TRACE_COUNT)
    const contents = files.map((file) => JSON.stringify(rawStates(file)))
    expect(new Set(contents).size).toBeGreaterThan(TRACE_COUNT * 0.8)
    for (const file of files) expect(rawStates(file), file).toHaveLength(MAX_STEPS + 1)
    const seed = JSON.parse(readFileSync(join(set.dir, "seed.json"), "utf8"))
    expect(seed).toMatchObject({ model: "formal/f0_mvp_integrated.qnt", main: "f0_mvp_main", maxSteps: MAX_STEPS, traces: TRACE_COUNT })
    if (set.seed !== undefined) expect(seed.seed).toBe(set.seed)
  })

  it.each(files.map((file) => [basename(file), file]))("mbtConformanceTest: %s の全ステップが一致", (_name, file) => {
    const result = replayItfTrace(loadItfTrace(file))
    expectConformance(result)
    expect(result).toMatchObject({ source: "mbt", instance: "f0_mvp_main", boardId: "grid2x4_hex" })
  })
})

describe("固定シードのトレースで起きた事象（空振りの防止）", () => {
  it("coverageTest: 4操作と、移動・戦闘・道路・補給・経済・回復・3種の決着の主要事象が起きている", () => {
    const counts: Record<string, number> = {}
    for (const file of itfFiles(PINNED.dir)) {
      for (const event of eventsOf(file, replayItfTrace(loadItfTrace(file), { regressionDir: null }))) counts[event] = (counts[event] ?? 0) + 1
    }
    const required = [
      "StepMove", "MeleeAttack", "EndPlayerTurn", "stayFinished", "道路化", "先着", "接続の安定生産", "自動回復", "同ターン収穫済みの奪取",
      "撃破進入", "反撃撃破", "敵進入による遮断", "決着:CapitalFall", "決着:EconomicVictory", "チェッカーの精算",
    ]
    const missing = required.filter((key) => !((counts[key] ?? 0) > 0))
    expect(missing, JSON.stringify(counts)).toEqual([])
    // 2T の正式 VP 決着（勝者あり・完全同点）のどちらかが起きている。
    expect((counts["決着:VpVictory"] ?? 0) + (counts["決着:DrawResult"] ?? 0), JSON.stringify(counts)).toBeGreaterThan(0)
  })
})

describe("固定 Witness で補う事象", () => {
  // 飛び地の安定生産（+1）は、遮断されたまま相手の手番末を越えて自分の手番末を迎える必要があり、2ターンのランダム実行では
  // 起きにくい（固定シード 20261128 の50本で0本）。固定 Witness W0-03（遮断→飛び地 +1→奪還→接続 +2）の TS 照合で確かめる。
  it("enclaveCoverageTest: W0-03 の TS 照合に飛び地の安定生産と、その後の接続の安定生産が含まれる", () => {
    const result = replayItfTrace(loadItfTrace(root("tests/mbt/fixtures/m3-witnesses/W0-03.itf.json")), { regressionDir: null })
    expectConformance(result)
    const enclave = result.steps.findIndex(({ summary }) => summary.stableEnclave.length > 0)
    expect(enclave).toBeGreaterThan(0)
    const tile = result.steps[enclave]?.summary.stableEnclave[0] as number
    expect(result.steps.slice(enclave + 1).some(({ summary }) => summary.stableConnected.includes(tile))).toBe(true)
  })
})

describe("Witness 反例", () => {
  const FIXTURES = root("tests/mbt/fixtures/m3-witnesses")
  const ALTERNATES = root("tests/mbt/fixtures/m3-witness-alternates")
  const GENERATED = root("artifacts/m3-witnesses")
  const fixtureFiles = itfFiles(FIXTURES)
  const generatedFiles = itfFiles(GENERATED, "W0-")

  it("witnessFixtureSetTest: 固定フィクスチャは W0-01〜W0-08 の8本だけ", () => {
    expect(fixtureFiles.map((file) => basename(file, ".itf.json"))).toEqual([...F0_WITNESS_NAMES])
  })

  it("witnessSetAcceptanceTest: 固定フィクスチャと生成版（あれば）は、8本が揃い、事象が成立し、TS コアと全ステップ一致する", () => {
    expect(witnessSetProblems(readWitnessDir(FIXTURES)), "固定").toEqual([])
    if (generatedFiles.length > 0) expect(witnessSetProblems(readF0WitnessDir(GENERATED)), "生成").toEqual([])
  })

  it("witnessGeneratedSyncTest: 生成版があれば、固定フィクスチャと同じ状態列（再生成で同期済み）", () => {
    for (const file of generatedFiles) {
      const fixture = join(FIXTURES, basename(file))
      expect(JSON.stringify(rawStates(file)), basename(file)).toBe(JSON.stringify(rawStates(fixture)))
    }
  })

  describe("受入条件", () => {
    const fixtures = (): WitnessEntry[] => readWitnessDir(FIXTURES)
    const replace = (entries: WitnessEntry[], name: string, fn: (itf: any) => void): WitnessEntry[] =>
      entries.map((entry) => {
        if (entry.name !== name) return entry
        const itf = JSON.parse(entry.text)
        fn(itf)
        return { name, text: JSON.stringify(itf) }
      })
    const variable = (state: Record<string, any>, name: string): any =>
      state[Object.keys(state).find((k) => k.endsWith(`::${name}`)) as string]

    it("witnessAlternativePathTest: 固定版と経路もバイト列も違う合法な反例（別経路 Witness）を受け入れる", () => {
      const alternates = readWitnessDir(ALTERNATES)
      expect(alternates.length).toBeGreaterThan(0)
      for (const alt of alternates) {
        expect(alt.text, alt.name).not.toBe(fixtures().find((entry) => entry.name === alt.name)?.text)
        const set = fixtures().map((entry) => (entry.name === alt.name ? alt : entry))
        expect(witnessSetProblems(set), alt.name).toEqual([])
      }
    })

    it("witnessDuplicateMemberTest: 状態0の …::turn を重複させた生 JSON の W0-01 は不合格（JSON.parse では元と同じ値）", () => {
      const forged = fixtures().map((entry) => (entry.name === "W0-01" ? { ...entry, text: duplicateFirstTurn(entry.text) } : entry))
      const w01 = forged.find((entry) => entry.name === "W0-01") as WitnessEntry
      expect(JSON.parse(w01.text)).toEqual(JSON.parse(fixtures().find((entry) => entry.name === "W0-01")?.text as string))
      const problems = witnessSetProblems(forged).join("\n")
      expect(problems).toContain("W0-01: Witness の事象を確認できません")
      expect(problems).toContain("W0-01: TS コアで再生できません")
      expect(problems).toMatch(/重複/)
    })

    it("witnessMissingTest: 8本が揃っていなければ不合格", () => {
      expect(witnessSetProblems(fixtures().filter((entry) => entry.name !== "W0-08")).join("\n")).toContain("W0-01〜W0-08")
    })

    it("witnessExtraTest: 余分なファイルがあれば不合格", () => {
      const extra = fixtures().find((entry) => entry.name === "W0-01") as WitnessEntry
      expect(witnessSetProblems([...fixtures(), { ...extra, name: "W0-09" }]).join("\n")).toContain("W0-01〜W0-08")
    })

    it("witnessEventMissingTest: 事象の起きない反例（W0-01 の中身を W0-06 として置いた）は不合格", () => {
      const w01 = fixtures().find((entry) => entry.name === "W0-01") as WitnessEntry
      const forged = replace(fixtures(), "W0-06", (itf) => { itf.states = JSON.parse(w01.text).states })
      expect(witnessSetProblems(forged).join("\n")).toContain("W0-06")
    })

    it("witnessFrozenBrokenTest: 決着後に資金が変わった W0-07 は不合格", () => {
      const forged = replace(fixtures(), "W0-07", (itf) => {
        const t = variable(itf.states.at(-1), "treasury")["#map"] as [string, any][]
        ;(t[0] as [string, any])[1] = { "#bigint": "99" }
      })
      expect(witnessSetProblems(forged).join("\n")).toContain("W0-07")
    })

    it("witnessSummaryForgedTest: 状態差では分からない要約の偽装（lastAction.firstArrival）も TS コアとの照合で不合格", () => {
      const forged = replace(fixtures(), "W0-01", (itf) => {
        const la = variable(itf.states.at(-1), "lastAction")
        la.firstArrival = { "#set": [] }
      })
      expect(witnessSetProblems(forged).join("\n")).toContain("W0-01")
    })
  })

  const all = [
    ...fixtureFiles.map((file) => [`固定 ${basename(file)}`, file, basename(file, ".itf.json")] as const),
    ...generatedFiles.map((file) => [`生成 ${basename(file)}`, file, basename(file, ".itf.json")] as const),
    ...itfFiles(ALTERNATES).map((file) => [`別経路 ${basename(file)}`, file, basename(file, ".itf.json")] as const),
  ]
  it.each(all)("witnessConformanceTest: %s の全ステップが一致し、Witness の事象が状態差から確認できる", (_label, file, name) => {
    const result = replayItfTrace(loadItfTrace(file))
    expectConformance(result)
    expect(result.source).toBe("tlc")
    expect(checkF0Witness(name, rawStates(file))).toContain("反例")
  })
})

describe("故意に壊したエンジンの検出（偽陰性の防止）", () => {
  let dir: string
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "itf-mutation-"))
  })
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  const candidates = (): LoadedItfTrace[] => [
    ...itfFiles(root("tests/mbt/fixtures/m3-witnesses")).map((file) => loadItfTrace(file)),
    ...itfFiles(PINNED.dir).map((file) => loadItfTrace(file)),
  ]
  const evidenceOf = (result: ReplayResult): string =>
    [result.mismatch?.error ?? "", ...(result.mismatch?.differences.map((d) => d.path) ?? [])].join(" ")

  it("mutationCountTest: ミュータントは18種以上で、ID が重複しない", () => {
    expect(ENGINE_MUTATIONS.length).toBeGreaterThanOrEqual(18)
    expect(new Set(ENGINE_MUTATIONS.map((m) => m.id)).size).toBe(ENGINE_MUTATIONS.length)
  })

  it("coreEngineTest: 壊していないエンジンは、検出に使う Witness・トレースのすべてで一致する", () => {
    for (const loaded of candidates()) expectConformance(replayItfTrace(loaded, { regressionDir: null }))
  })

  it.each(ENGINE_MUTATIONS.map((m) => [m.id, m] as const))("mutationDetectedTest: %s を検出し、回帰ITFと差分JSONを保存する", (_id, mutation) => {
    const sub = join(dir, mutation.id)
    let detected: ReplayResult | undefined
    for (const loaded of candidates()) {
      const result = replayItfTrace(loaded, { engine: mutation.engine, regressionDir: sub })
      if (!result.ok) {
        detected = result
        break
      }
    }
    expect(detected, `${mutation.label} を検出できません`).toBeDefined()
    const result = detected as ReplayResult
    expect(evidenceOf(result)).toContain(mutation.evidence)
    const { itfPath, diffPath } = result.regression ?? { itfPath: "", diffPath: "" }
    expect(existsSync(itfPath) && existsSync(diffPath)).toBe(true)
    expect(JSON.parse(readFileSync(diffPath, "utf8"))).toMatchObject({ trace: result.name, stepIndex: result.mismatch?.stepIndex })
  })

  it("regressionDirCleanTest: クリーンなテスト実行後の tests/regressions/itf は .gitkeep だけ", () => {
    expect(readdirSync(DEFAULT_REGRESSION_DIR)).toEqual([".gitkeep"])
  })
})
