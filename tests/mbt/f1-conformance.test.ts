// v0.3（逐次ターン）F1 の形式モデル formal/f1_turn_movement.qnt と TSエンジンの照合。
// - シミュレータの --mbt トレース（固定シード 20261127 の50本。npm test の pretest / npm run mbt:traces が生成する）
// - npm run mbt:fresh（F1_FRESH=1）のときだけ、毎回変わるシードの50本
// - Apalache の Witness 反例8本（固定フィクスチャと、あれば artifacts/v3-witnesses の生成版）
// - 故意に壊したエンジンの検出と、回帰ITF・差分JSONの保存
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { checkTurnWitness, TURN_WITNESS_NAMES } from "../../scripts/f1-turn-witness.mjs"
import { ENGINE_MUTATIONS } from "./helpers/engine-mutations.ts"
import { loadItfTrace, replayItfTrace } from "./replay-runner.ts"
import type { LoadedItfTrace, ReplayResult } from "./replay-runner.ts"

const root = (path: string): string => fileURLToPath(new URL(`../../${path}`, import.meta.url))
const itfFiles = (dir: string): string[] =>
  existsSync(dir) ? readdirSync(dir).filter((file) => file.endsWith(".itf.json")).sort().map((file) => join(dir, file)) : []
const rawStates = (file: string): Record<string, any>[] => JSON.parse(readFileSync(file, "utf8")).states

const PINNED_SEED = 20261127
const TRACE_COUNT = 50
const MAX_STEPS = 24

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

/** 同じ部隊の1歩目と2歩目の間に、同じ手番の別の部隊が行動した（切替後の2歩目）。 */
function hasSwitchThenSecondStep(result: ReplayResult): boolean {
  let actions: string[] = []
  for (const { step } of result.steps) {
    if (step.action === "EndPlayerTurn" || step.action === "init" || step.action === "stayFinished") {
      actions = []
      continue
    }
    if (step.action === "StepMove") {
      const last = actions.lastIndexOf(step.unit)
      if (last >= 0 && actions.slice(last + 1).some((unit) => unit !== step.unit)) return true
    }
    actions.push(step.unit)
  }
  return false
}

/** 空の敵首都へ1歩で進入し、その時点では決着も領有の変化も起きていない。 */
function hasEmptyCapitalEntry(result: ReplayResult): boolean {
  const capitals: Record<string, string> = { A: "4", B: "3" }
  return result.steps.some(({ step, state }, i) => {
    const prev = result.steps[i - 1]?.state
    if (step.action !== "StepMove" || prev === undefined) return false
    const capital = capitals[prev.activePlayer] as string
    return String(step.to) === capital && state.status === "Playing" && state.tiles[capital]?.owner === prev.tiles[capital]?.owner
  })
}

/**
 * トレースで起きた主要事象。Witness の事象は scripts/f1-turn-witness.mjs の判定（状態差だけを使う）で数える。
 * W-06（空首都を通過して別のマスへ抜け、手番終了しても決着しない）の完全な形は、2ターン・24ステップのランダム実行では
 * ほぼ起きない（固定シードとシード1〜5の各50本で0本）。固定シードでは「空の敵首都へ進入しても決着しない」を求め、
 * 完全な形は固定 Witness W-06 の照合で確かめる。
 */
const EVENT_LABELS: Readonly<Record<string, string>> = {
  "W-01": "1歩止め領有",
  "W-02": "2歩通過非領有",
  "W-03": "同一手番2部隊",
  "W-04": "1歩後攻撃不発残留",
  "W-05": "撃破進入",
  capitalEnteredNoWin: "空首都通過非陥落（空の敵首都へ進入しても決着しない）",
  "W-07": "首都陥落（決着後の停止つき）",
  "W-08": "道路化",
  switchSecondStep: "切替後2歩目",
}

function eventsOf(file: string, result: ReplayResult): string[] {
  const states = rawStates(file)
  const witnesses = TURN_WITNESS_NAMES.filter((name) => {
    try {
      checkTurnWitness(name, states)
      return true
    } catch {
      return false
    }
  })
  const actions = [...new Set(result.steps.map(({ step }) => step.action))]
  const extra = [
    ...(hasSwitchThenSecondStep(result) ? ["switchSecondStep"] : []),
    ...(hasEmptyCapitalEntry(result) ? ["capitalEnteredNoWin"] : []),
  ]
  const last = result.steps.at(-1)?.state
  const timeUp = last?.winner === "TimeUp" ? ["timeUp"] : []
  return [...witnesses, ...extra, ...actions, ...timeUp]
}

interface TraceSet {
  readonly label: string
  readonly dir: string
  readonly seed?: number
}

const PINNED: TraceSet = { label: "固定シード", dir: root("artifacts/v3-traces"), seed: PINNED_SEED }
const FRESH_SETS: readonly TraceSet[] =
  process.env["F1_FRESH"] === "1" ? [{ label: "新規シード", dir: root("artifacts/v3-fresh-traces") }] : []

describe.each([PINNED, ...FRESH_SETS])("F1 の --mbt トレース: $label", (set) => {
  const files = itfFiles(set.dir)

  // quint run は同じ状態列を2回出すことがある（固定シードでは50本中49本が相異なる）。空振りを防ぐため1割未満に抑える。
  it("traceSetTest: 50本あり、重複は1割未満で、すべて --max-steps=24 まで届き、seed.json が設定を記録している", () => {
    expect(files).toHaveLength(TRACE_COUNT)
    const contents = files.map((file) => JSON.stringify(rawStates(file)))
    expect(new Set(contents).size).toBeGreaterThan(TRACE_COUNT * 0.9)
    for (const file of files) expect(rawStates(file), file).toHaveLength(MAX_STEPS + 1)
    const seed = JSON.parse(readFileSync(join(set.dir, "seed.json"), "utf8"))
    expect(seed).toMatchObject({ model: "formal/f1_turn_movement.qnt", main: "f1_turn_movement", maxSteps: MAX_STEPS, traces: TRACE_COUNT })
    if (set.seed !== undefined) expect(seed.seed).toBe(set.seed)
  })

  it.each(files.map((file) => [basename(file), file]))("mbtConformanceTest: %s の全ステップが一致", (_name, file) => {
    const result = replayItfTrace(loadItfTrace(file))
    expectConformance(result)
    expect(result).toMatchObject({ source: "mbt", instance: "f1_turn_movement", boardId: "grid2x4_hex" })
  })
})

describe("固定シードのトレースで起きた事象（空振りの防止）", () => {
  it("coverageTest: 4操作と主要事象（1歩止め領有・2歩通過非領有・同一手番2部隊・切替後2歩目・1歩後攻撃不発残留・撃破進入・空首都進入非陥落・首都陥落・道路化・時間切れ）が起きている", () => {
    const counts: Record<string, number> = {}
    for (const file of itfFiles(PINNED.dir)) {
      for (const event of eventsOf(file, replayItfTrace(loadItfTrace(file), { regressionDir: null }))) counts[event] = (counts[event] ?? 0) + 1
    }
    const required = ["StepMove", "MeleeAttack", "EndPlayerTurn", "stayFinished", "timeUp", ...Object.keys(EVENT_LABELS)]
    const missing = required.filter((key) => !((counts[key] ?? 0) > 0)).map((key) => EVENT_LABELS[key] ?? key)
    expect(missing, JSON.stringify(counts)).toEqual([])
  })
})

describe("Witness 反例", () => {
  const FIXTURES = root("tests/mbt/fixtures/witnesses")
  const GENERATED = root("artifacts/v3-witnesses")
  const fixtureFiles = itfFiles(FIXTURES)
  const generatedFiles = itfFiles(GENERATED)

  it("witnessFixtureSetTest: 固定フィクスチャは W-01〜W-08 の8本だけ", () => {
    expect(fixtureFiles.map((file) => basename(file, ".itf.json"))).toEqual([...TURN_WITNESS_NAMES])
  })

  it("witnessFixtureBytesTest: 生成版があれば、固定フィクスチャとバイト単位で一致する", () => {
    for (const file of generatedFiles) {
      expect(readFileSync(join(FIXTURES, basename(file))).equals(readFileSync(file)), basename(file)).toBe(true)
    }
  })

  const all = [
    ...fixtureFiles.map((file) => [`固定 ${basename(file)}`, file] as const),
    ...generatedFiles.map((file) => [`生成 ${basename(file)}`, file] as const),
  ]
  it.each(all)("witnessConformanceTest: %s の全ステップが一致し、Witness の事象が状態差から確認できる", (_label, file) => {
    const result = replayItfTrace(loadItfTrace(file))
    expectConformance(result)
    expect(result).toMatchObject({ source: "apalache", instance: "f1_turn_witnesses", boardId: "grid2x4_hex" })
    expect(checkTurnWitness(basename(file, ".itf.json"), rawStates(file))).toContain("反例")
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

  const witness = (id: string): LoadedItfTrace => loadItfTrace(root(`tests/mbt/fixtures/witnesses/${id}.itf.json`))
  const evidenceOf = (result: ReplayResult): string =>
    [result.mismatch?.error ?? "", ...(result.mismatch?.differences.map((d) => d.path) ?? [])].join(" ")

  it("mutationCountTest: ミュータントは10種以上で、ID が重複しない", () => {
    expect(ENGINE_MUTATIONS.length).toBeGreaterThanOrEqual(10)
    expect(new Set(ENGINE_MUTATIONS.map((m) => m.id)).size).toBe(ENGINE_MUTATIONS.length)
  })

  it("coreEngineTest: 壊していないエンジンは、ミュータントの検出に使う Witness で一致する", () => {
    for (const id of new Set(ENGINE_MUTATIONS.flatMap((m) => (m.witness === undefined ? [] : [m.witness])))) {
      expectConformance(replayItfTrace(witness(id), { regressionDir: null }))
    }
  })

  it.each(ENGINE_MUTATIONS.map((m) => [m.id, m] as const))("mutationDetectedTest: %s を検出し、回帰ITFと差分JSONを保存する", (_id, mutation) => {
    const sub = join(dir, mutation.id)
    const candidates =
      mutation.witness !== undefined ? [witness(mutation.witness)] : itfFiles(PINNED.dir).map((file) => loadItfTrace(file))
    const detected = candidates
      .map((loaded) => replayItfTrace(loaded, { engine: mutation.engine, regressionDir: sub }))
      .find((result) => !result.ok)
    expect(detected, `${mutation.label} を検出できません`).toBeDefined()
    const result = detected as ReplayResult
    expect(evidenceOf(result)).toContain(mutation.evidence)
    const { itfPath, diffPath } = result.regression ?? { itfPath: "", diffPath: "" }
    expect(existsSync(itfPath) && existsSync(diffPath)).toBe(true)
    expect(JSON.parse(readFileSync(diffPath, "utf8"))).toMatchObject({ trace: result.name, stepIndex: result.mismatch?.stepIndex })
  })
})
