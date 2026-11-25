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
import { DEFAULT_REGRESSION_DIR, loadItfTrace, parseItfText, replayItfTrace } from "./replay-runner.ts"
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
    expect(result).toMatchObject({ source: "mbt", instance: set.instance })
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

// 失効の要約は「失効した予約」の記録なので、どの枠でも、予約された実在の部隊に限られる。
function expectRealSkips(path: string): void {
  const { steps } = replayItfTrace(loadItfTrace(path), { regressionDir: null })
  for (const { index, summary } of steps) {
    const commanded = Object.values(summary.lastCommands).flatMap((command) => (command.type === "Move" ? [command.unit] : []))
    const unexpected = summary.skippedCommands.filter((skip) => !commanded.includes(skip.unit))
    expect(unexpected, `${basename(path)} ステップ${index}`).toEqual([])
  }
}

type Skip = readonly [unit: string, reason: string]
/** A01-02 の負例。かつて除外していた None / NotOwnUnit・InvalidPath も、許さない。 */
const FORGED_SKIPS: readonly (readonly [string, readonly Skip[]])[] = [
  ["ダミー None / NotOwnUnit", [["None", "NotOwnUnit"]]],
  ["ダミー None / InvalidPath", [["None", "InvalidPath"]]],
  ["未許可の理由 None / UnitDead", [["None", "UnitDead"]]],
  ["未知の理由 None / UnknownReason", [["None", "UnknownReason"]]],
  ["実在する部隊 A1 / InvalidPath", [["A1", "InvalidPath"]]],
  ["別の未知ID Ghost / InvalidPath", [["Ghost", "InvalidPath"]]],
  ["NoCommand 数を超える None 3件", [["None", "NotOwnUnit"], ["None", "InvalidPath"], ["None", "UnitDead"]]],
]

/** 各反例の枠の解決を1つずつ選び、失効を足して、そのステップの失効の違いとして検出されることを確かめる。 */
function expectForgedSkipsDetected(paths: readonly string[], forged: readonly Skip[]): void {
  let checked = 0
  for (const path of paths) {
    const text = readFileSync(path, "utf8")
    for (const index of JSON.parse(text).states.keys()) {
      const raw = JSON.parse(text)
      const state = raw.states[index]
      const events = state[Object.keys(state).find((name) => name.endsWith("::lastStepEvents")) as string]
      if (events.slot["#bigint"] === "0") continue
      events.skippedCommands["#set"].push(
        ...forged.map(([unit, reason]) => ({ unit, reason: { tag: reason, value: { "#tup": [] } } })),
      )
      const name = `${basename(path)} ステップ${index}`
      const { ok, mismatch } = replayItfTrace(parseItfText(basename(path), JSON.stringify(raw)), { regressionDir: null })
      expect(ok, name).toBe(false)
      expect(mismatch?.stepIndex, name).toBe(index)
      expect(mismatch?.differences.every((difference) => difference.path.startsWith("summary.skippedCommands")), name).toBe(true)
      expect(mismatch?.differences.length, name).toBeGreaterThan(0)
      checked += 1
    }
  }
  expect(checked).toBeGreaterThanOrEqual(paths.length)
}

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

  it.each(WITNESS_IDS)("witnessSkipTest: %s の失効は、その枠で予約された実在の部隊だけ（A01-02）", (id) => {
    expectRealSkips(witnessPath(FIXTURE_DIR, id))
  })

  it.each(FORGED_SKIPS)("forgedSkipTest: 固定反例に、実際には起きていない失効（%s）を足すと、どの枠でも不一致になる", (_label, forged) => {
    expectForgedSkipsDetected(WITNESS_IDS.map((id) => witnessPath(FIXTURE_DIR, id)), forged)
  })

  it("forgedMovedTest: W-01b の補助変数を W-02 らしく書き換えると、再生は一致しても W-02 の事象検査が落ちる（A01-01）", () => {
    const raw = JSON.parse(readFileSync(witnessPath(FIXTURE_DIR, "W-01b"), "utf8"))
    const last = raw.states.at(-1)
    const key = Object.keys(last).find((name) => name.endsWith("::movedThisTurn")) as string
    last[key] = { "#set": ["A0", "A1"] }
    // 補助変数は再生照合の対象外なので、独立した事象検査で落とす。
    expect(replayItfTrace(parseItfText("W-02", JSON.stringify(raw)), { regressionDir: null }).ok).toBe(true)
    expect(() => checkWitness("W-02", raw.states)).toThrow("W-02")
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

    it.each(WITNESS_IDS)("artifactSkipTest: %s の失効は、その枠で予約された実在の部隊だけ（A01-02）", (id) => {
      expectRealSkips(witnessPath(ARTIFACT_WITNESS_DIR, id))
    })

    it.each(FORGED_SKIPS)("artifactForgedSkipTest: 生成した反例に、実際には起きていない失効（%s）を足すと、どの枠でも不一致になる", (_label, forged) => {
      expectForgedSkipsDetected(WITNESS_IDS.map((id) => witnessPath(ARTIFACT_WITNESS_DIR, id)), forged)
    })

    // Apalache の反例は実行ごとに変わるため内容の完全一致ではなく、事象の妥当性と全ステップ再生一致を検証する。
    it.each(WITNESS_IDS)("artifactWitnessEventTest: %s の最終状態で、名前どおりの事象が起きている", (id) => {
      const { states } = JSON.parse(readFileSync(witnessPath(ARTIFACT_WITNESS_DIR, id), "utf8"))
      expect(() => checkWitness(id, states)).not.toThrow()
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
