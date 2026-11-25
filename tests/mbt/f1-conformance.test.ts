// F1 の形式モデルと TSエンジンの照合（受け入れ条件2〜5）。
// - シミュレータの --mbt トレース（npm test の pretest が固定シードで生成する）
// - Apalache の Witness 反例12本（固定フィクスチャと、あれば artifacts/witnesses）
// - 保存済みの回帰ITF
// - 故意に壊したエンジンの検出と、回帰ITF・差分JSONの保存
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { checkWitness } from "../../scripts/f1-witness.mjs"
import { ENGINE_MUTATIONS } from "./helpers/engine-mutations.ts"
import { DEFAULT_REGRESSION_DIR, loadItfTrace, replayItfTrace } from "./replay-runner.ts"
import type { F1InstanceName, LoadedItfTrace, ReplayMismatch, ReplayResult } from "./replay-runner.ts"

const root = (path: string): string => fileURLToPath(new URL(`../../${path}`, import.meta.url))
const itfFiles = (dir: string): string[] =>
  existsSync(dir) ? readdirSync(dir).filter((file) => file.endsWith(".itf.json")).sort().map((file) => join(dir, file)) : []

/** 再生して、一致しなければ差分と保存先を示して失敗する。 */
function expectConformance(result: ReplayResult): void {
  const { mismatch, regression } = result
  const report =
    mismatch === undefined
      ? "一致"
      : `${result.instance}/${result.name} ステップ${mismatch.stepIndex}（${mismatch.action}）: ` +
        `${mismatch.error ?? JSON.stringify(mismatch.differences)} 保存先: ${regression?.diffPath ?? "なし"}`
  expect(report).toBe("一致")
  expect(result.comparedSteps).toBe(result.totalSteps)
}

/** 全トレースで起きた事象の数（枠の数。道路・決着はトレースの数）。 */
function countEvents(results: readonly ReplayResult[]): Record<string, number> {
  const counts: Record<string, number> = {}
  const add = (key: string, amount: number | boolean): void => {
    counts[key] = (counts[key] ?? 0) + Number(amount)
  }
  for (const { steps } of results) {
    for (const { action, summary } of steps) {
      add(action, 1)
      add("sameDestination", summary.sameDestConflicts.length > 0)
      add("headOn", summary.headOnConflicts.length > 0)
      add("mutualKill", summary.mutualKills.length > 0)
      add("melee", summary.meleeCount > 0)
      add("dependentSucceeded", summary.dependentMovesSucceeded.length > 0)
      add("dependentFailedToMelee", summary.dependentMovesFailedToMelee.length > 0)
      add("d11", summary.d11BlockedCount > 0)
      add("d13", summary.d13SecondCombatOccurred)
      add("twoStepEntry", summary.settledMoves.some((move) => move.path.length === 2))
      for (const { reason } of summary.skippedCommands) add(`skip:${reason}`, 1)
    }
    const last = steps[steps.length - 1]
    add("roadBuilt", last !== undefined && Object.values(last.state.tiles).some((tile) => tile.hasRoad))
    add("unitDefeated", last !== undefined && Object.values(last.state.units).some((unit) => unit.hp === 0))
    add("capitalFall", last !== undefined && ["WinnerA", "WinnerB", "Draw"].includes(last.state.winner))
    add("timeUp", last?.state.winner === "TimeUp")
  }
  return counts
}

const missingEvents = (counts: Record<string, number>, required: readonly string[]): string[] =>
  required.filter((key) => !(counts[key] > 0))

interface TraceSet {
  readonly label: string
  readonly dir: string
  readonly instance: F1InstanceName
  readonly minTraces: number
  readonly states: number
}

const LINEAR7 = { instance: "f1_slot_movement", minTraces: 50, states: 13 } as const
const BOARD_2X4 = { instance: "f1_board_2x4", minTraces: 20, states: 10 } as const
const PINNED_LINEAR7: TraceSet = { label: "linear7", dir: root("artifacts/f1-traces"), ...LINEAR7 }
const PINNED_2X4: TraceSet = { label: "2x4", dir: root("artifacts/f1-2x4-traces"), ...BOARD_2X4 }
// npm run mbt:fresh のときだけ、毎回変わるシードのトレースも照合する。
const FRESH_SETS: readonly TraceSet[] =
  process.env["F1_FRESH"] === "1"
    ? [
        { label: "linear7（新規シード）", dir: root("artifacts/f1-fresh-traces"), ...LINEAR7 },
        { label: "2x4（新規シード）", dir: root("artifacts/f1-2x4-fresh-traces"), ...BOARD_2X4 },
      ]
    : []

describe.each([PINNED_LINEAR7, PINNED_2X4, ...FRESH_SETS])("F1 の --mbt トレース: $label", (set) => {
  const files = itfFiles(set.dir)

  it("traceSetTest: 必要な本数があり、重複がなく、すべて --mbt の上限ステップまで届いている", () => {
    expect(files.length).toBeGreaterThanOrEqual(set.minTraces)
    const contents = files.map((file) => JSON.stringify(JSON.parse(readFileSync(file, "utf8")).states))
    expect(new Set(contents).size).toBe(files.length)
    for (const file of files) expect(loadItfTrace(file).trace.states, file).toHaveLength(set.states)
  })

  it.each(files.map((file) => [basename(file), file]))("mbtConformanceTest: %s の全ステップが一致", (_name, file) => {
    const result = replayItfTrace(loadItfTrace(file))
    expectConformance(result)
    expect(result).toMatchObject({ source: "mbt", instance: set.instance, excludedDummySkips: [] })
  })
})

describe("固定シードのトレースで起きた事象（空振りの防止）", () => {
  const countsOf = (set: TraceSet) =>
    countEvents(itfFiles(set.dir).map((file) => replayItfTrace(loadItfTrace(file), { regressionDir: null })))

  it("coverageLinear7Test: 一列で、同着・すれ違い・相打ち・近接・#3・2マス進入・道路化・首都陥落・時間切れ・失効が起きている", () => {
    const required = [
      "PlotTurn", "ResolveSlot", "EndTurn", "stayFinished",
      "sameDestination", "headOn", "mutualKill", "melee", "dependentSucceeded", "twoStepEntry",
      "roadBuilt", "unitDefeated", "capitalFall", "timeUp",
      "skip:FriendAtDestination", "skip:EnemyOnWaypoint", "skip:UnitDead",
    ]
    expect(missingEvents(countsOf(PINNED_LINEAR7), required)).toEqual([])
  })

  it("coverage2x4Test: 2×4で、一列では起きない#3の失敗とD-13も起きている", () => {
    const required = [
      "PlotTurn", "ResolveSlot", "EndTurn", "stayFinished",
      "sameDestination", "headOn", "melee", "dependentSucceeded", "dependentFailedToMelee", "d13", "twoStepEntry",
      "roadBuilt", "unitDefeated", "capitalFall", "timeUp",
    ]
    expect(missingEvents(countsOf(PINNED_2X4), required)).toEqual([])
  })
})

const WITNESS_IDS = [
  "W-01a", "W-01b", "W-01c", "W-02", "W-03", "W-08", "W-08s", "W-08h", "W-09", "W-11", "W-D11", "W-D13",
] as const
const FIXTURE_DIR = root("tests/mbt/fixtures/witnesses")
const ARTIFACT_WITNESS_DIR = root("artifacts/witnesses")
const witnessPath = (dir: string, id: string): string => join(dir, `${id}.itf.json`)

describe("Apalache の Witness 反例12本", () => {
  it("witnessSetTest: フィクスチャは必須の12本ちょうど", () => {
    expect(itfFiles(FIXTURE_DIR).map((file) => basename(file))).toEqual(WITNESS_IDS.map((id) => `${id}.itf.json`).sort())
  })

  it.each(WITNESS_IDS)("witnessConformanceTest: %s の全ステップが一致", (id) => {
    const result = replayItfTrace(loadItfTrace(witnessPath(FIXTURE_DIR, id)))
    expectConformance(result)
    const on2x4 = id === "W-01c" || id === "W-D13"
    expect(result).toMatchObject({ source: "apalache", boardId: on2x4 ? "grid2x4_square4" : "linear7" })
  })

  it.each(WITNESS_IDS)("witnessEventTest: %s の最終状態で、名前どおりの事象が起きている", (id) => {
    const { states } = JSON.parse(readFileSync(witnessPath(FIXTURE_DIR, id), "utf8"))
    expect(() => checkWitness(id, states)).not.toThrow()
  })

  it("witnessDummyTest: 比較から除いたダミー部隊 None は、全12本で5件だけ", () => {
    const excluded = WITNESS_IDS.map((id) => replayItfTrace(loadItfTrace(witnessPath(FIXTURE_DIR, id)), { regressionDir: null }))
      .flatMap((result) => result.excludedDummySkips.map((skip) => `${result.name}#${skip.stepIndex} ${skip.unit} ${skip.reason}`))
    expect(excluded).toEqual([
      "W-03#2 None NotOwnUnit", "W-03#3 None InvalidPath",
      "W-11#3 None InvalidPath", "W-11#7 None NotOwnUnit",
      "W-D13#2 None NotOwnUnit",
    ])
  })

  it("witnessCoverageTest: 12本を合わせて、D-11・D-13・#3の失敗・相打ち・首都陥落・決着後の停止が起きている", () => {
    const results = WITNESS_IDS.map((id) => replayItfTrace(loadItfTrace(witnessPath(FIXTURE_DIR, id)), { regressionDir: null }))
    const required = ["sameDestination", "headOn", "mutualKill", "dependentFailedToMelee", "d11", "d13", "capitalFall", "stayFinished"]
    expect(missingEvents(countEvents(results), required)).toEqual([])
  })

  describe.skipIf(!existsSync(ARTIFACT_WITNESS_DIR))("手元の artifacts/witnesses", () => {
    /** 生成日時を含む #meta を除いた中身。 */
    const contentOf = (path: string) => {
      const { vars, states } = JSON.parse(readFileSync(path, "utf8"))
      return { vars, states }
    }

    it("artifactSetTest: 12本がすべてそろっている", () => {
      expect(itfFiles(ARTIFACT_WITNESS_DIR).map((file) => basename(file))).toEqual(WITNESS_IDS.map((id) => `${id}.itf.json`).sort())
    })

    it.each(WITNESS_IDS)("artifactWitnessTest: %s の全ステップが一致", (id) => {
      expectConformance(replayItfTrace(loadItfTrace(witnessPath(ARTIFACT_WITNESS_DIR, id))))
    })

    // Apalache の反例は実行ごとに変わる。スイートで作り直すと、再生が一致していてもここだけ失敗する。
    it.each(WITNESS_IDS)("artifactSameContentTest: %s がフィクスチャと同じ内容", (id) => {
      const artifact = contentOf(witnessPath(ARTIFACT_WITNESS_DIR, id))
      const message = `${id}: artifacts/witnesses が作り直されている。採用するなら tests/mbt/fixtures/witnesses を更新する`
      expect(artifact, message).toEqual(contentOf(witnessPath(FIXTURE_DIR, id)))
    })
  })
})

// 収集時の一覧。このファイルのテスト自身が保存した不一致を、同じ実行では読まない。
const savedRegressions = itfFiles(DEFAULT_REGRESSION_DIR)

describe("保存済みの回帰ITF（tests/regressions/itf）", () => {
  it("regressionDirTest: 保存先がリポジトリにある", () => {
    expect(existsSync(join(DEFAULT_REGRESSION_DIR, ".gitkeep"))).toBe(true)
  })

  it.each(savedRegressions.map((file) => [basename(file), file]))("regressionReplayTest: %s の全ステップが一致", (_name, file) => {
    expectConformance(replayItfTrace(loadItfTrace(file), { regressionDir: null }))
  })
})

describe("故意に壊したエンジンの検出（テスト偽陰性の防止）", () => {
  let tempDir: string
  let corpus: readonly LoadedItfTrace[]
  let regressionDirBefore: readonly string[]

  beforeAll(() => {
    tempDir = mkdtempSync(join(tmpdir(), "f1-mutation-"))
    corpus = [
      ...WITNESS_IDS.map((id) => witnessPath(FIXTURE_DIR, id)),
      ...itfFiles(PINNED_LINEAR7.dir),
      ...itfFiles(PINNED_2X4.dir),
    ].map(loadItfTrace)
    regressionDirBefore = readdirSync(DEFAULT_REGRESSION_DIR)
  })

  afterAll(() => {
    rmSync(tempDir, { recursive: true, force: true })
    expect(readdirSync(DEFAULT_REGRESSION_DIR)).toEqual(regressionDirBefore)
  })

  const evidenceOf = (mismatch: ReplayMismatch): string =>
    [mismatch.error ?? "", ...mismatch.differences.map((difference) => difference.path)].join("\n")

  it("controlTest: 壊していないエンジンでは、同じトレース群から1件も検出しない", () => {
    const failed = corpus.filter((trace) => !replayItfTrace(trace, { regressionDir: null }).ok)
    expect(failed.map((trace) => trace.name)).toEqual([])
    expect(corpus.length).toBeGreaterThanOrEqual(82)
  })

  it("mutationIdsTest: ミューテーションの名前が重複していない", () => {
    expect(new Set(ENGINE_MUTATIONS.map((mutation) => mutation.id)).size).toBe(ENGINE_MUTATIONS.length)
  })

  it.each(ENGINE_MUTATIONS.map((mutation) => [mutation.id, mutation.label, mutation] as const))(
    "mutationTest: %s（%s）を検出し、回帰ITFと差分JSONを保存する",
    (id, _label, { engine, witness, action, evidence }) => {
      const dir = join(tempDir, id)
      const results = corpus.map((trace) => replayItfTrace(trace, { engine, regressionDir: dir }))
      const detected = results.filter((result) => !result.ok)
      expect(detected.length).toBeGreaterThan(0)

      // 壊した操作で、壊した場所の違いとして検出している（別の理由で落ちたのではない）。
      const onTarget = detected.filter(
        ({ mismatch }) => mismatch !== undefined && mismatch.action === action && evidenceOf(mismatch).includes(evidence),
      )
      expect(onTarget.length).toBeGreaterThan(0)
      if (witness !== undefined) {
        const found = results.find((result) => result.source === "apalache" && result.name === witness[0])
        expect(found?.mismatch).toMatchObject({ stepIndex: witness[1], action })
        expect(evidenceOf(found?.mismatch as ReplayMismatch)).toContain(evidence)
      }

      // 検出した全件の元ITFと差分JSONが残り、保存したITFだけから同じ不一致を再現できる。
      expect(readdirSync(dir)).toHaveLength(detected.length * 2)
      for (const result of detected) {
        const { itfPath, diffPath } = result.regression ?? { itfPath: "", diffPath: "" }
        const diff = JSON.parse(readFileSync(diffPath, "utf8"))
        expect(diff).toMatchObject({ trace: result.name, stepIndex: result.mismatch?.stepIndex, action: result.mismatch?.action })
        expect(diff.differences.length > 0 || diff.error !== null).toBe(true)
        const saved = loadItfTrace(itfPath)
        expect(replayItfTrace(saved, { engine, regressionDir: null }).mismatch?.stepIndex).toBe(result.mismatch?.stepIndex)
        expectConformance(replayItfTrace(saved, { regressionDir: null }))
      }
    },
  )

  it("defaultDirSaveTest: 保存先を省くと tests/regressions/itf に書き出す（後始末して残さない）", () => {
    const { engine } = ENGINE_MUTATIONS[0]
    const { regression } = replayItfTrace(loadItfTrace(witnessPath(FIXTURE_DIR, "W-03")), { engine })
    try {
      expect(regression).toBeDefined()
      const added = readdirSync(DEFAULT_REGRESSION_DIR).filter((file) => !regressionDirBefore.includes(file)).sort()
      expect(added).toEqual([regression?.diffPath, regression?.itfPath].map((path) => basename(path ?? "")).sort())
    } finally {
      for (const path of [regression?.itfPath, regression?.diffPath]) if (path !== undefined) rmSync(path, { force: true })
    }
  })
})
