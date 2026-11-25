// replay-runner.ts の単体テスト。遷移の特定、決着後の扱い、不一致の検出と保存を確かめる。
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { parseInstance } from "../../scripts/quint-output.mjs"
import { GameFinishedError } from "../../src/core/victory.ts"
import { parseItfTrace } from "./itf-parser.ts"
import {
  CORE_ENGINE,
  DEFAULT_REGRESSION_DIR,
  F1_INSTANCES,
  inferAction,
  ItfReplayError,
  loadItfTrace,
  parseItfText,
  replayItfTrace,
  saveRegressionArtifact,
} from "./replay-runner.ts"
import type { EngineAdapter, LoadedItfTrace, ReplayMismatch } from "./replay-runner.ts"
import { decodeModelState, decodeModelSummary } from "./state-projection.ts"

type Raw = { vars: string[]; states: Record<string, any>[]; "#meta"?: object }

const fixturePath = (id: string): string =>
  fileURLToPath(new URL(`./fixtures/witnesses/${id}.itf.json`, import.meta.url))
const readRaw = (id: string): Raw => JSON.parse(readFileSync(fixturePath(id), "utf8"))
const prefixOf = (raw: Raw): string => raw.vars[0].replace(/[^:]+$/, "")
const load = (id: string): LoadedItfTrace => loadItfTrace(fixturePath(id))
const fromRaw = (raw: Raw, name = "edited"): LoadedItfTrace => parseItfText(name, JSON.stringify(raw))
function edited(id: string, edit: (raw: Raw, prefix: string) => void): LoadedItfTrace {
  const raw = readRaw(id)
  edit(raw, prefixOf(raw))
  return fromRaw(raw, id)
}

const NONE = { tag: "None", value: { "#tup": [] } }
const some = (value: unknown) => ({ tag: "Some", value })
const noPicks = { a1: NONE, a2: NONE, b1: NONE, b2: NONE }

/** Witness に、シミュレータの --mbt と同じ形の情報を足す。 */
function withMbt(id: string, actions: readonly string[], edit: (raw: Raw) => void = () => {}): LoadedItfTrace {
  return edited(id, (raw, prefix) => {
    raw.states.forEach((state, i) => {
      const plots = new Map<string, unknown[]>(state[`${prefix}plots`]["#map"])
      const [a, b] = [plots.get("A") as unknown[], plots.get("B") as unknown[]]
      state["mbt::actionTaken"] = actions[i]
      state["mbt::nondetPicks"] =
        actions[i] === "PlotTurn" ? { a1: some(a[0]), a2: some(a[1]), b1: some(b[0]), b2: some(b[1]) } : noPicks
    })
    edit(raw)
  })
}

const W01B_ACTIONS = ["init", "PlotTurn", "ResolveSlot"]
const W11_ACTIONS = [
  "init", "PlotTurn", "ResolveSlot", "ResolveSlot", "EndTurn", "PlotTurn", "ResolveSlot", "ResolveSlot", "stayFinished",
]

/** 呼ばれた操作の名前を記録するエンジン。 */
function recording(calls: string[]): EngineAdapter {
  return {
    createInitialState: (...args) => (calls.push("createInitialState"), CORE_ENGINE.createInitialState(...args)),
    submitTurnPlots: (...args) => (calls.push("submitTurnPlots"), CORE_ENGINE.submitTurnPlots(...args)),
    submitPlotsUnchecked: (...args) => (calls.push("submitPlotsUnchecked"), CORE_ENGINE.submitPlotsUnchecked(...args)),
    resolveNextSlot: (...args) => (calls.push("resolveNextSlot"), CORE_ENGINE.resolveNextSlot(...args)),
    endTurn: (...args) => (calls.push("endTurn"), CORE_ENGINE.endTurn(...args)),
  }
}

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "itf-regression-"))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

/** 不一致になることを確かめ、その内容を返す。 */
function expectMismatch(loaded: LoadedItfTrace, engine: EngineAdapter = CORE_ENGINE): ReplayMismatch {
  const result = replayItfTrace(loaded, { engine, regressionDir: dir })
  expect(result.ok).toBe(false)
  if (result.mismatch === undefined) throw new Error("不一致がありません")
  return result.mismatch
}

describe("F1 インスタンスの判別", () => {
  it("instanceMatchesFormalTest: 盤面とターン上限が、Quintソースの f1_machine の引数と一致する", () => {
    const boards: Record<string, string> = { LINE7: "linear7", BOARD_2X4: "grid2x4_square4" }
    const sources = ["f1_slot_movement.qnt", "witnesses/f1_witnesses.qnt"].map((path) =>
      readFileSync(new URL(`../../formal/${path}`, import.meta.url), "utf8"),
    )
    const formal = sources.flatMap((source) =>
      [...source.matchAll(/^module (\w+)/gm)].flatMap(([, module]) => {
        const found = parseInstance(source, module)
        return found === undefined ? [] : [[module, { boardId: boards[found.board], maxTurns: found.maxTurns }]]
      }),
    )
    expect(F1_INSTANCES).toEqual(Object.fromEntries(formal))
    expect(formal).toHaveLength(5)
  })

  it.each([
    ["W-01b", "f1_witnesses", "linear7"],
    ["W-D13", "f1_witnesses_2x4", "grid2x4_square4"],
  ])("detectInstanceTest: %s は変数の接頭辞から %s（%s）と判別する", (id, instance, boardId) => {
    const result = replayItfTrace(load(id), { regressionDir: null })
    expect(result).toMatchObject({ ok: true, instance, boardId, source: "apalache" })
  })

  it("unknownInstanceTest: 知らないモジュールは、推測せずに拒否する。instance の指定で再生できる", () => {
    const renamed = parseItfText("renamed", JSON.stringify(readRaw("W-01b")).replaceAll("f1_witnesses::", "other::"))
    expect(() => replayItfTrace(renamed, { regressionDir: null })).toThrow(ItfReplayError)
    expect(replayItfTrace(renamed, { regressionDir: null, instance: "f1_witnesses" }).ok).toBe(true)
  })

  it("wrongInstanceTest: 盤面を取り違えれば、初期状態で不一致になる", () => {
    const result = replayItfTrace(load("W-01b"), { regressionDir: null, instance: "f1_board_2x4" })
    expect(result.mismatch?.stepIndex).toBe(0)
  })
})

describe("Apalache 反例（mbt 情報なし）の再生", () => {
  it("inferActionsTest: W-11 の全遷移を、状態の前後から特定する", () => {
    const calls: string[] = []
    const result = replayItfTrace(load("W-11"), { engine: recording(calls), regressionDir: null })
    expect(result.ok).toBe(true)
    expect(result.steps.map((step) => step.action)).toEqual(W11_ACTIONS)
    expect(result).toMatchObject({ totalSteps: 9, comparedSteps: 9, source: "apalache" })
  })

  it("witnessUsesUncheckedTest: 予約は plots から submitPlotsUnchecked で入れる", () => {
    const calls: string[] = []
    replayItfTrace(load("W-01b"), { engine: recording(calls), regressionDir: null })
    expect(calls.filter((call) => call !== "submitTurnPlots")).toEqual([
      "createInitialState",
      "submitPlotsUnchecked",
      "resolveNextSlot",
    ])
  })

  it("witnessPlotsAreValidTest: PlotTurn の予約は検証も受け付ける。モデルだけが受け付けた予約は不一致になる", () => {
    // T01 の破壊テスト M02（P-02 の検査を外したモデル）の反例と同じ形。同じ部隊を2枠に予約する。
    const trace = edited("W-01b", (raw, p) => {
      const a = raw.states[1][`${p}plots`]["#map"][0][1]
      a[1] = a[0]
      raw.states.length = 2
    })
    const mismatch = expectMismatch(trace)
    expect(mismatch).toMatchObject({ stepIndex: 1, action: "PlotTurn" })
    expect(mismatch.error).toContain("DuplicateUnitInTurn")
  })

  it("dummySkipMetaTest: 除いたダミー部隊の失効を、ステップ番号つきで返す", () => {
    expect(replayItfTrace(load("W-03"), { regressionDir: null }).excludedDummySkips).toEqual([
      { stepIndex: 2, unit: "None", reason: "NotOwnUnit" },
      { stepIndex: 3, unit: "None", reason: "InvalidPath" },
    ])
    expect(replayItfTrace(load("W-01a"), { regressionDir: null }).excludedDummySkips).toEqual([])
  })

  it.each<[string, number, number, string]>([
    ["PlotTurn を飛ばした遷移", 0, 2, "W-01a"],
    ["枠を飛ばした遷移", 1, 3, "W-01a"],
    ["ターンが戻る遷移", 4, 0, "W-11"],
    ["ターン終了を飛ばした遷移", 3, 5, "W-11"],
  ])("impossibleTransitionTest: %sは特定できず、例外にする", (_label, from, to, id) => {
    const { states } = parseItfTrace(readRaw(id))
    expect(() =>
      inferAction(decodeModelState(states[from]), decodeModelState(states[to]), decodeModelSummary(states[to]).summary),
    ).toThrow(ItfReplayError)
  })

  it("inferLastCommandsTest: 枠の命令が直前の予約と食い違えば、ResolveSlot と特定しない", () => {
    const { states } = parseItfTrace(readRaw("W-01a"))
    const summary = decodeModelSummary(states[2]).summary
    const broken = { ...summary, lastCommands: { ...summary.lastCommands, A: { type: "NoCommand" as const } } }
    expect(() => inferAction(decodeModelState(states[1]), decodeModelState(states[2]), broken)).toThrow(ItfReplayError)
  })
})

describe("--mbt トレースの再生", () => {
  it("mbtReplayTest: actionTaken と nondetPicks から再生し、予約は検証つきの submitTurnPlots で入れる", () => {
    const calls: string[] = []
    const result = replayItfTrace(withMbt("W-01b", W01B_ACTIONS), { engine: recording(calls), regressionDir: null })
    expect(result).toMatchObject({ ok: true, source: "mbt", totalSteps: 3, comparedSteps: 3 })
    expect(calls).toEqual(["createInitialState", "submitTurnPlots", "resolveNextSlot"])
  })

  it("mbtPicksAreUsedTest: 予約は plots ではなく nondetPicks から作り、食い違えば不一致になる", () => {
    const trace = withMbt("W-01b", W01B_ACTIONS, (raw) => {
      raw.states[1]["mbt::nondetPicks"].a1 = some({ tag: "NoCommand", value: { "#tup": [] } })
    })
    const mismatch = expectMismatch(trace)
    expect(mismatch).toMatchObject({ stepIndex: 1, action: "PlotTurn" })
    expect(mismatch.differences.map((d) => d.path)).toContain("state.plots.A[0].type")
  })

  it.each<[string, (raw: Raw) => void]>([
    ["nondetPicks の欠落", (raw) => (raw.states[1]["mbt::nondetPicks"] = noPicks)],
    ["未知の actionTaken", (raw) => (raw.states[1]["mbt::actionTaken"] = "Teleport")],
    ["状態の前後と食い違う actionTaken", (raw) => (raw.states[2]["mbt::actionTaken"] = "EndTurn")],
    ["init で始まらない", (raw) => (raw.states[0]["mbt::actionTaken"] = "EndTurn")],
    ["途中の init", (raw) => (raw.states[1]["mbt::actionTaken"] = "init")],
    [
      "mbt 情報が一部の状態にだけある",
      (raw) => {
        delete raw.states[2]["mbt::actionTaken"]
        delete raw.states[2]["mbt::nondetPicks"]
      },
    ],
  ])("malformedMbtTest: %sは、エンジンの不一致と混ぜずに例外にする", (_label, edit) => {
    expect(() => replayItfTrace(withMbt("W-01b", W01B_ACTIONS, edit), { regressionDir: dir })).toThrow(ItfReplayError)
    expect(readdirSync(dir)).toEqual([])
  })

  it("rejectedPlotTest: エンジンが予約を拒否したら、拒否の理由つきの不一致になる", () => {
    const engine: EngineAdapter = {
      ...CORE_ENGINE,
      submitTurnPlots: () => ({ ok: false, rejections: [{ player: "A", reason: "UnitDead" }] }),
    }
    const mismatch = expectMismatch(withMbt("W-01b", W01B_ACTIONS), engine)
    expect(mismatch).toMatchObject({ stepIndex: 1, action: "PlotTurn" })
    expect(mismatch.error).toContain("UnitDead")
  })
})

describe("不一致の検出", () => {
  it("initialMismatchTest: 初期状態の食い違いをステップ0で検出する", () => {
    const trace = edited("W-01b", (raw, p) => (raw.states[0][`${p}units`]["#map"][0][1].hp = { "#bigint": "3" }))
    expect(expectMismatch(trace)).toMatchObject({
      stepIndex: 0,
      action: "init",
      differences: [{ path: "state.units.A0.hp", expected: 3, actual: 4 }],
    })
  })

  it.each<[string, (state: Record<string, any>, p: string) => void, string]>([
    ["turn", (s, p) => (s[`${p}turn`] = { "#bigint": "2" }), "state.turn"],
    ["winner", (s, p) => (s[`${p}winner`] = { tag: "Draw", value: { tag: "UNIT" } }), "state.winner"],
    ["hasRoad", (s, p) => (s[`${p}tiles`]["#map"][3][1].hasRoad = true), "state.tiles.3.hasRoad"],
    ["traffic", (s, p) => (s[`${p}tiles`]["#map"][3][1].traffic = { "#bigint": "9" }), "state.tiles.3.traffic"],
    ["actedThisTurn", (s, p) => (s[`${p}actedThisTurn`] = { "#set": ["A1"] }), "state.actedThisTurn[1]"],
    ["meleeCount", (s, p) => (s[`${p}lastStepEvents`].meleeCount = { "#bigint": "1" }), "summary.meleeCount"],
    ["sameDestConflicts", (s, p) => (s[`${p}lastStepEvents`].sameDestConflicts = { "#set": [] }), "summary.sameDestConflicts[0]"],
    ["lastPreSlotTraffic", (s, p) => (s[`${p}lastStepEvents`].lastPreSlotTraffic["#map"][3][1] = { "#bigint": "7" }), "summary.lastPreSlotTraffic.3"],
    [
      "実在する部隊の失効",
      (s, p) =>
        (s[`${p}lastStepEvents`].skippedCommands = {
          "#set": [{ unit: "A0", reason: { tag: "UnitDead", value: { tag: "UNIT" } } }],
        }),
      "summary.skippedCommands[0]",
    ],
    [
      "None の混入（NoCommand のない枠）",
      (s, p) =>
        (s[`${p}lastStepEvents`].skippedCommands = {
          "#set": [{ unit: "None", reason: { tag: "InvalidPath", value: { tag: "UNIT" } } }],
        }),
      "summary.skippedCommands[0]",
    ],
  ])("fieldMismatchTest: %s の食い違いを、そのステップで検出する", (_label, edit, path) => {
    const mismatch = expectMismatch(edited("W-01b", (raw, p) => edit(raw.states[2], p)))
    expect(mismatch).toMatchObject({ stepIndex: 2, action: "ResolveSlot" })
    expect(mismatch.differences.map((d) => d.path)).toContain(path)
  })

  it("stopAtFirstMismatchTest: 最初の不一致で止め、一致したステップ数を返す", () => {
    const trace = edited("W-11", (raw, p) => (raw.states[4][`${p}tiles`]["#map"][3][1].traffic = { "#bigint": "9" }))
    const result = replayItfTrace(trace, { regressionDir: null })
    expect(result).toMatchObject({ ok: false, comparedSteps: 4, totalSteps: 9 })
    expect(result.mismatch).toMatchObject({ stepIndex: 4, action: "EndTurn" })
  })

  it("engineExceptionTest: エンジンの例外も、期待状態つきの不一致として扱う", () => {
    const engine: EngineAdapter = {
      ...CORE_ENGINE,
      resolveNextSlot: () => {
        throw new Error("壊れた解決")
      },
    }
    const mismatch = expectMismatch(load("W-01b"), engine)
    expect(mismatch).toMatchObject({ stepIndex: 2, action: "ResolveSlot", actual: null })
    expect(mismatch.error).toContain("壊れた解決")
    expect(mismatch.expected.state.phase).toBe("ResolvingSlot")
  })

  it("unprojectableStateTest: 射影できない状態（未知の項目）も不一致として扱う", () => {
    const engine: EngineAdapter = {
      ...CORE_ENGINE,
      resolveNextSlot: (state) => {
        const step = CORE_ENGINE.resolveNextSlot(state)
        return { ...step, state: { ...step.state, treasury: 1 } as typeof step.state }
      },
    }
    expect(expectMismatch(load("W-01b"), engine).error).toContain("treasury")
  })

  it("missingSummaryTest: 枠の解決で SlotResolved が出なければ不一致になる", () => {
    const engine: EngineAdapter = {
      ...CORE_ENGINE,
      resolveNextSlot: (state) => ({ ...CORE_ENGINE.resolveNextSlot(state), events: [] }),
    }
    expect(expectMismatch(load("W-01b"), engine).differences).toContainEqual({ path: "summary.slot", expected: 1, actual: 0 })
  })
})

describe("stayFinished（決着後の操作の拒否と状態不変）", () => {
  const trace = () => load("W-11")

  it("stayFinishedCallsTest: 提出の拒否と、枠の解決・ターン終了の例外を確かめる", () => {
    const calls: string[] = []
    const result = replayItfTrace(trace(), { engine: recording(calls), regressionDir: null })
    expect(result.ok).toBe(true)
    expect(calls.slice(-4)).toEqual(["submitTurnPlots", "submitPlotsUnchecked", "resolveNextSlot", "endTurn"])
  })

  const finished = (state: { status: string }): boolean => state.status === "Finished"
  it.each<[string, Partial<EngineAdapter>, string]>([
    [
      "提出を受け付ける",
      { submitTurnPlots: (s, p) => (finished(s) ? { ok: true, state: s, events: [] } : CORE_ENGINE.submitTurnPlots(s, p)) },
      "submitTurnPlots",
    ],
    [
      "拒否の理由が違う",
      {
        submitTurnPlots: (s, p) =>
          finished(s)
            ? { ok: false, rejections: [{ player: "A", reason: "WrongPhase" }, { player: "B", reason: "GameFinished" }] }
            : CORE_ENGINE.submitTurnPlots(s, p),
      },
      "submitTurnPlots",
    ],
    [
      "片方の勢力だけ拒否する",
      {
        submitTurnPlots: (s, p) =>
          finished(s) ? { ok: false, rejections: [{ player: "A", reason: "GameFinished" }] } : CORE_ENGINE.submitTurnPlots(s, p),
      },
      "submitTurnPlots",
    ],
    [
      "検証なしの提出を受け付ける",
      { submitPlotsUnchecked: (s, p) => (finished(s) ? { state: s, events: [] } : CORE_ENGINE.submitPlotsUnchecked(s, p)) },
      "submitPlotsUnchecked",
    ],
    [
      "枠の解決が例外にならない",
      { resolveNextSlot: (s) => (finished(s) ? { state: s, events: [] } : CORE_ENGINE.resolveNextSlot(s)) },
      "resolveNextSlot",
    ],
    [
      "ターン終了の例外の種類が違う",
      {
        endTurn: (s) => {
          if (finished(s)) throw new RangeError("別の理由")
          return CORE_ENGINE.endTurn(s)
        },
      },
      "endTurn",
    ],
  ])("stayFinishedViolationTest: %sエンジンを検出する", (_label, override, operation) => {
    const mismatch = expectMismatch(trace(), { ...CORE_ENGINE, ...override })
    expect(mismatch).toMatchObject({ stepIndex: 8, action: "stayFinished" })
    expect(mismatch.error).toContain(operation)
  })

  it("stayFinishedInPlaceMutationTest: 例外を投げながら状態を書き換えるエンジンを検出する", () => {
    const engine: EngineAdapter = {
      ...CORE_ENGINE,
      endTurn: (state) => {
        if (!finished(state)) return CORE_ENGINE.endTurn(state)
        Object.assign(state, { turn: state.turn + 1 })
        throw new GameFinishedError(state)
      },
    }
    const mismatch = expectMismatch(trace(), engine)
    expect(mismatch).toMatchObject({ stepIndex: 8, action: "stayFinished" })
    expect(mismatch.differences).toContainEqual({ path: "state.turn", expected: 2, actual: 3 })
  })
})

describe("回帰ITFの保存", () => {
  const broken = (edit: (raw: Raw) => void = () => {}, name = "W-01b") =>
    ({
      ...edited("W-01b", (raw, p) => {
        raw.states[2][`${p}turn`] = { "#bigint": "2" }
        edit(raw)
      }),
      name,
    }) satisfies LoadedItfTrace

  it("defaultDirTest: 既定の保存先は tests/regressions/itf", () => {
    expect(DEFAULT_REGRESSION_DIR).toBe(fileURLToPath(new URL("../regressions/itf", import.meta.url)))
  })

  it("saveTest: 元のITFをバイト単位で、差分JSONを期待・実際の両方つきで書き出す", () => {
    const trace = broken()
    const result = replayItfTrace(trace, { regressionDir: dir })
    const { itfPath, diffPath } = result.regression ?? { itfPath: "", diffPath: "" }
    expect(readdirSync(dir).sort()).toEqual([diffPath, itfPath].map((path) => path.slice(dir.length + 1)).sort())
    expect(readFileSync(itfPath, "utf8")).toBe(trace.text)
    const diff = JSON.parse(readFileSync(diffPath, "utf8"))
    expect(diff).toMatchObject({
      trace: "W-01b",
      source: "apalache",
      instance: "f1_witnesses",
      boardId: "linear7",
      maxTurns: 3,
      stepIndex: 2,
      action: "ResolveSlot",
      differences: [{ path: "state.turn", expected: 2, actual: 1 }],
      error: null,
    })
    expect(diff.expected.state.turn).toBe(2)
    expect(diff.actual.state.turn).toBe(1)
    expect(diff.actual.summary.sameDestConflicts).toEqual(["A1", "B1"])
    expect(diff.itfFile).toBe(itfPath.slice(dir.length + 1))
  })

  it("savedTraceReplaysTest: 保存したITFを読み直すと、同じステップで同じ不一致になる", () => {
    const first = replayItfTrace(broken(), { regressionDir: dir })
    const again = replayItfTrace(loadItfTrace(first.regression?.itfPath ?? ""), { regressionDir: null })
    expect(again.mismatch?.stepIndex).toBe(2)
    expect(again.mismatch?.differences).toEqual(first.mismatch?.differences)
  })

  it("saveNameTest: 生成日時だけ違う同じトレースは同じ名前、中身が違えば別の名前になる", () => {
    const path = (trace: LoadedItfTrace) => replayItfTrace(trace, { regressionDir: dir }).regression?.itfPath
    const first = path(broken())
    expect(path(broken((raw) => (raw["#meta"] = { timestamp: 1 })))).toBe(first)
    const other = path(broken((raw) => (raw.states[2][`${prefixOf(raw)}slot`] = { "#bigint": "1" })))
    expect(other).not.toBe(first)
  })

  it("saveNameSafeTest: トレース名にパス区切りがあっても、保存先の外へ書かない", () => {
    const result = replayItfTrace(broken(() => {}, "../../evil/trace 0"), { regressionDir: dir })
    expect(result.regression?.itfPath.startsWith(join(dir, ""))).toBe(true)
    expect(readdirSync(dir)).toHaveLength(2)
  })

  it("saveCreatesDirTest: 保存先がなければ作る", () => {
    const nested = join(dir, "a", "b")
    expect(replayItfTrace(broken(), { regressionDir: nested }).ok).toBe(false)
    expect(readdirSync(nested)).toHaveLength(2)
  })

  it("saveEngineExceptionTest: エンジンの例外でも保存し、実状態は null、例外の内容を残す", () => {
    const engine: EngineAdapter = {
      ...CORE_ENGINE,
      resolveNextSlot: () => {
        throw new Error("壊れた解決")
      },
    }
    const { regression } = replayItfTrace(load("W-01b"), { engine, regressionDir: dir })
    const diff = JSON.parse(readFileSync(regression?.diffPath ?? "", "utf8"))
    expect(diff.actual).toBeNull()
    expect(diff.error).toContain("壊れた解決")
  })

  it("noSaveTest: 一致したとき、または保存先が null のときは何も書かない", () => {
    const unused = join(dir, "unused")
    expect(replayItfTrace(load("W-01b"), { regressionDir: unused }).regression).toBeUndefined()
    expect(existsSync(unused)).toBe(false)
    expect(replayItfTrace(broken(), { regressionDir: null }).regression).toBeUndefined()
  })

  it("saveHelperTest: saveRegressionArtifact は単独でも使え、JSONにならない値（NaN・undefined）も読める形で残す", () => {
    const result = replayItfTrace(broken(), { regressionDir: null })
    if (result.mismatch === undefined) throw new Error("不一致がありません")
    const differences = [{ path: "state.units.A0.hp", expected: 4, actual: Number.NaN }, { path: "x", expected: 1, actual: undefined }]
    const saved = saveRegressionArtifact({
      dir,
      loaded: broken(),
      result: { ...result, mismatch: { ...result.mismatch, differences } },
    })
    expect(JSON.parse(readFileSync(saved.diffPath, "utf8")).differences).toEqual([
      { path: "state.units.A0.hp", expected: 4, actual: "<NaN>" },
      { path: "x", expected: 1, actual: "<undefined>" },
    ])
  })
})
