// state-projection.ts の単体テスト。射影が差異を隠さないこと、モデル側の読み取りが空振りしないことを確かめる。
import { readFileSync, readdirSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { createInitialState, resolveNextSlot, submitPlotsUnchecked } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { eventsOfKind } from "../../src/core/events.ts"
import type { GameEvent } from "../../src/core/events.ts"
import { createRuleConfig } from "../../src/core/ruleset.ts"
import type { UnitId } from "../../src/core/types.ts"
import { go, NO, plan, slot1 } from "../unit/helpers/core-fixtures.ts"
import { parseItfTrace } from "./itf-parser.ts"
import type { ItfState, ItfTrace } from "./itf-parser.ts"
import {
  decodeModelState,
  decodeModelSummary,
  diffCanonical,
  MODEL_STATE_KEYS,
  ProjectionError,
  projectEngineStateToModel,
  projectSlotSummary,
} from "./state-projection.ts"

const FIXTURES = new URL("./fixtures/witnesses/", import.meta.url)
const rawWitness = (id: string) => JSON.parse(readFileSync(new URL(`${id}.itf.json`, FIXTURES), "utf8"))
const witness = (id: string): ItfTrace => parseItfTrace(rawWitness(id))
const WITNESS_IDS = readdirSync(FIXTURES).map((file) => file.replace(".itf.json", ""))

const initial = (): EngineState => createInitialState("linear7", createRuleConfig({ maxTurns: 3 }))
const withUnit = (state: EngineState, id: UnitId, patch: object): EngineState => ({
  ...state,
  units: { ...state.units, [id]: { ...state.units[id], ...patch } },
})

/** 生のITF状態を書き換えてから読む。 */
function edited(id: string, index: number, edit: (state: Record<string, any>, prefix: string) => void): ItfState {
  const raw = rawWitness(id)
  const prefix = raw.vars[0].replace(/[^:]+$/, "")
  edit(raw.states[index], prefix)
  raw.vars = Object.keys(raw.states[index]).filter((key) => key !== "#meta")
  return parseItfTrace({ vars: raw.vars, states: [raw.states[index]] }).states[0]
}

describe("projectEngineStateToModel", () => {
  it("projectInitialTest: 一列の初期状態を、手で書いた正規化表現へ写す", () => {
    const none = { owner: null, traffic: 0, hasRoad: false }
    const a = { ...none, owner: "A" }
    const b = { ...none, owner: "B" }
    expect(projectEngineStateToModel(initial())).toEqual({
      turn: 1,
      phase: "Plotting",
      slot: 0,
      status: "Playing",
      winner: "NoWinner",
      units: {
        A0: { owner: "A", pos: 1, hp: 4 },
        A1: { owner: "A", pos: 2, hp: 4 },
        B0: { owner: "B", pos: 5, hp: 4 },
        B1: { owner: "B", pos: 4, hp: 4 },
      },
      tiles: { 0: none, 1: a, 2: a, 3: none, 4: b, 5: b, 6: none },
      plots: { A: [{ type: "NoCommand" }, { type: "NoCommand" }], B: [{ type: "NoCommand" }, { type: "NoCommand" }] },
      actedThisTurn: [],
    })
  })

  it("projectKeysTest: 射影は9項目ちょうどで、落とすのは context と nextSeq だけ", () => {
    const state = initial()
    expect(Object.keys(projectEngineStateToModel(state)).sort()).toEqual([...MODEL_STATE_KEYS].sort())
    expect(MODEL_STATE_KEYS).toHaveLength(9)
    expect(Object.keys(state).filter((key) => !MODEL_STATE_KEYS.some((k) => k === key)).sort()).toEqual([
      "context",
      "nextSeq",
    ])
    expect(projectEngineStateToModel({ ...state, nextSeq: 99 })).toEqual(projectEngineStateToModel(state))
  })

  it("projectPlotsTest: 予約を枠の順のまま写し、解決済みの枠は NoCommand になる", () => {
    const plotted = submitPlotsUnchecked(initial(), plan([go("A1", [3]), go("A0", [2])], [NO, go("B1", [3, 2])])).state
    expect(projectEngineStateToModel(plotted).plots).toEqual({
      A: [{ type: "Move", unit: "A1", path: [3] }, { type: "Move", unit: "A0", path: [2] }],
      B: [{ type: "NoCommand" }, { type: "Move", unit: "B1", path: [3, 2] }],
    })
    const resolved = projectEngineStateToModel(resolveNextSlot(plotted).state)
    expect(resolved.plots.A).toEqual([{ type: "NoCommand" }, { type: "Move", unit: "A0", path: [2] }])
    expect(resolved.actedThisTurn).toEqual(["A1"])
  })

  it("noRoundingDeadUnitTest: 消滅した部隊の位置やHPが崩れていても、-1 や 0 に整えない", () => {
    expect(projectEngineStateToModel(withUnit(initial(), "A0", { hp: 0 })).units.A0).toEqual({ owner: "A", pos: 1, hp: 0 })
    expect(projectEngineStateToModel(withUnit(initial(), "A0", { hp: -2, pos: -1 })).units.A0.hp).toBe(-2)
  })

  it("noRoundingActedTest: 行動済みは並べ替えるだけで、重複を取り除かない", () => {
    const state: EngineState = { ...initial(), actedThisTurn: ["B1", "A0", "B1"] }
    expect(projectEngineStateToModel(state).actedThisTurn).toEqual(["A0", "B1", "B1"])
  })

  it("noSilentDropUnitsTest: 部隊やマスが増減していれば、射影にもそのまま現れる", () => {
    const { A0, A1, B0 } = initial().units
    const missing = { ...initial(), units: { A0, A1, B0 } } as unknown as EngineState
    expect(Object.keys(projectEngineStateToModel(missing).units)).toEqual(["A0", "A1", "B0"])
    const extra: EngineState = { ...initial(), tiles: { ...initial().tiles, 7: { owner: null, traffic: 0, hasRoad: false } } }
    expect(projectEngineStateToModel(extra).tiles[7]).toEqual({ owner: null, traffic: 0, hasRoad: false })
  })

  it.each<[string, (state: EngineState) => object]>([
    ["状態", (s) => ({ ...s, treasury: 1 })],
    ["部隊", (s) => withUnit(s, "A0", { morale: 1 })],
    ["部隊のIDと表のキーの食い違い", (s) => withUnit(s, "A0", { id: "A1" })],
    ["マス", (s) => ({ ...s, tiles: { ...s.tiles, 1: { ...s.tiles[1], harvested: true } } })],
    ["予約", (s) => ({ ...s, plots: { ...s.plots, A: [{ type: "Move", unitId: "A0", path: [2], fast: true }, NO] } })],
    ["予約の種類", (s) => ({ ...s, plots: { ...s.plots, A: [{ type: "Build" }, NO] } })],
    ["状態の欠落", ({ winner: _winner, ...rest }) => rest],
  ])("unknownFieldTest: 比較対象にない項目（%s）を黙って落とさず、例外にする", (_label, break_) => {
    expect(() => projectEngineStateToModel(break_(initial()) as EngineState)).toThrow(ProjectionError)
  })
})

describe("projectSlotSummary", () => {
  const plotted = () => submitPlotsUnchecked(initial(), slot1(go("A1", [3]), go("B1", [3]))).state

  it("summaryProjectionTest: SlotResolved の要約を、解決前の写しも含めて全項目写す", () => {
    const before = plotted()
    const { state, events } = resolveNextSlot(before)
    const summary = projectSlotSummary(events, state)
    expect(summary).toMatchObject({
      slot: 1,
      lastCommands: { A: { type: "Move", unit: "A1", path: [3] }, B: { type: "Move", unit: "B1", path: [3] } },
      skippedCommands: [],
      sameDestConflicts: ["A1", "B1"],
      headOnConflicts: [],
      mutualKills: [],
      meleeCount: 0,
      dependentMovesSucceeded: [],
      dependentMovesFailedToMelee: [],
      d11BlockedCount: 0,
      d13SecondCombatOccurred: false,
      settledMoves: [],
      lastPreSlotActed: [],
    })
    expect(summary.lastPreSlotUnits).toEqual(projectEngineStateToModel(before).units)
    expect(summary.lastPreSlotTraffic[3]).toBe(0)
    expect(summary.lastPreSlotOwners[1]).toBe("A")
    const [resolved] = eventsOfKind(events, "SlotResolved")
    expect(Object.keys(summary).sort()).toEqual(Object.keys(resolved.summary).sort())
  })

  it("summarySettledMovesTest: 進入した移動と失効を写す", () => {
    const step = resolveNextSlot(submitPlotsUnchecked(initial(), slot1(go("A1", [3]), go("B0", [4]))).state)
    const summary = projectSlotSummary(step.events, step.state)
    expect(summary.settledMoves).toEqual([{ unit: "A1", owner: "A", start: 2, path: [3], dst: 3 }])
    expect(summary.skippedCommands).toEqual([{ unit: "B0", reason: "FriendAtDestination" }])
  })

  it("emptySummaryTest: 枠の解決でないステップは、F1 の emptyEvents と同じ slot 0 の要約になる", () => {
    const summary = projectSlotSummary([], initial())
    expect(summary.slot).toBe(0)
    expect(summary.lastPreSlotUnits).toEqual(projectEngineStateToModel(initial()).units)
    expect(summary.lastCommands).toEqual({ A: { type: "NoCommand" }, B: { type: "NoCommand" } })
  })

  it("duplicateSummaryTest: 1ステップに SlotResolved が2つあれば例外にする", () => {
    const { state, events } = resolveNextSlot(plotted())
    expect(() => projectSlotSummary([...events, ...events], state)).toThrow(ProjectionError)
  })

  it.each<[string, object]>([
    ["未知の項目", { morale: 1 }],
    ["集合の重複", { mutualKills: ["A0", "A0"] }],
  ])("summaryNoRoundingTest: 要約の%sを黙って落とさない", (label, patch) => {
    const { state, events } = resolveNextSlot(plotted())
    const broken = events.map((event) =>
      event.kind === "SlotResolved" ? { ...event, summary: { ...event.summary, ...patch } } : event,
    ) as GameEvent[]
    if (label === "未知の項目") expect(() => projectSlotSummary(broken, state)).toThrow(ProjectionError)
    else expect(projectSlotSummary(broken, state).mutualKills).toEqual(["A0", "A0"])
  })
})

describe("decodeModelState・decodeModelSummary", () => {
  it.each(WITNESS_IDS)("decodeInitialTest: %s の初期状態は、エンジンの初期状態の射影と一致する", (id) => {
    const { states, vars } = witness(id)
    const board = vars[0].startsWith("f1_witnesses_2x4::") ? "grid2x4_square4" : "linear7"
    const engine = createInitialState(board)
    expect(decodeModelState(states[0])).toEqual(projectEngineStateToModel(engine))
    expect(decodeModelSummary(states[0]).summary).toEqual(projectSlotSummary([], engine))
  })

  it("decodeW03Test: W-03 の最終状態を、手で書いた値と照らす", () => {
    const model = decodeModelState(witness("W-03").states[3])
    expect(model).toMatchObject({ turn: 1, phase: "EndingTurn", slot: 0, status: "Playing", winner: "NoWinner" })
    expect(model.units).toEqual({
      A0: { owner: "A", pos: 1, hp: 4 },
      A1: { owner: "A", pos: 4, hp: 2 },
      B0: { owner: "B", pos: 5, hp: 4 },
      B1: { owner: "B", pos: -1, hp: 0 },
    })
    expect(model.tiles[3]).toEqual({ owner: null, traffic: 1, hasRoad: false })
    expect(model.tiles[4]).toEqual({ owner: "A", traffic: 1, hasRoad: false })
    expect(model.actedThisTurn).toEqual(["A1", "B1"])
  })

  it("decodeUnknownVariableTest: 知らない状態変数があれば、比較から漏らさず例外にする", () => {
    const state = edited("W-03", 3, (raw, prefix) => (raw[`${prefix}treasury`] = { "#bigint": "1" }))
    expect(() => decodeModelState(state)).toThrow(ProjectionError)
  })

  it("decodeMissingVariableTest: 状態変数が足りなければ例外にする", () => {
    const state = edited("W-03", 3, (raw, prefix) => delete raw[`${prefix}winner`])
    expect(() => decodeModelState(state)).toThrow(ProjectionError)
  })

  it.each<[string, (raw: Record<string, any>, prefix: string) => void]>([
    ["部隊の未知の項目", (raw, p) => (raw[`${p}units`]["#map"][0][1].morale = { "#bigint": "1" })],
    ["集合の重複", (raw, p) => (raw[`${p}actedThisTurn`] = { "#set": ["A0", "A0"] })],
    ["安全でない整数", (raw, p) => (raw[`${p}turn`] = { "#bigint": "9007199254740993" })],
  ])("decodeRejectTest: %sは例外にする", (_label, edit) => {
    expect(() => decodeModelState(edited("W-03", 3, edit))).toThrow()
  })
})

describe("Apalache の NoCommand 由来のダミー部隊 None の除外", () => {
  const dummies = (id: string) =>
    witness(id).states.flatMap((state, step) =>
      decodeModelSummary(state).excludedDummySkips.map((skip) => `${step}:${skip.unit}:${skip.reason}`),
    )

  it("dummyCountTest: 除外は W-03 の2件、W-11 の2件、W-D13 の1件だけで、ほかの9本は0件", () => {
    const found = Object.fromEntries(WITNESS_IDS.map((id) => [id, dummies(id)]).filter(([, list]) => list.length > 0))
    expect(found).toEqual({
      "W-03": ["2:None:NotOwnUnit", "3:None:InvalidPath"],
      "W-11": ["3:None:InvalidPath", "7:None:NotOwnUnit"],
      "W-D13": ["2:None:NotOwnUnit"],
    })
  })

  it("realSkipKeptTest: 実在する部隊の失効は残す", () => {
    const { summary, excludedDummySkips } = decodeModelSummary(witness("W-01a").states[2])
    expect(summary.skippedCommands).toEqual([{ unit: "B0", reason: "FriendAtDestination" }])
    expect(excludedDummySkips).toEqual([])
  })

  const skips = (...list: [string, string][]) => ({
    "#set": list.map(([unit, reason]) => ({ unit, reason: { tag: reason, value: { tag: "UNIT" } } })),
  })
  const setSkips = (index: number, value: object) =>
    decodeModelSummary(edited("W-03", index, (raw, p) => (raw[`${p}lastStepEvents`].skippedCommands = value)))

  it("mixedDummyTest: ダミーと実在する部隊が混ざっていれば、ダミーだけを除く", () => {
    const { summary, excludedDummySkips } = setSkips(2, skips(["None", "NotOwnUnit"], ["A0", "UnitDead"]))
    expect(summary.skippedCommands).toEqual([{ unit: "A0", reason: "UnitDead" }])
    expect(excludedDummySkips).toEqual([{ unit: "None", reason: "NotOwnUnit" }])
  })

  it.each(["", "none", "C0", "A2"])("unknownUnitKeptTest: None 以外の未知の部隊 %j は除かない", (unit) => {
    const { summary, excludedDummySkips } = setSkips(2, skips([unit, "NotOwnUnit"]))
    expect(summary.skippedCommands).toEqual([{ unit, reason: "NotOwnUnit" }])
    expect(excludedDummySkips).toEqual([])
  })

  it("dummyMoreThanNoCommandTest: NoCommand の勢力の数を超えるダミーは、既知の混入ではないので除かない", () => {
    const { summary, excludedDummySkips } = setSkips(2, skips(["None", "NotOwnUnit"], ["None", "InvalidPath"]))
    expect(summary.skippedCommands).toHaveLength(2)
    expect(excludedDummySkips).toEqual([])
  })

  it("dummyWithoutNoCommandTest: 両勢力が命令しているステップの None は除かない", () => {
    const state = edited("W-01a", 2, (raw, p) => {
      raw[`${p}lastStepEvents`].skippedCommands = skips(["None", "NotOwnUnit"])
    })
    expect(decodeModelSummary(state).summary.skippedCommands).toEqual([{ unit: "None", reason: "NotOwnUnit" }])
  })

  it("dummyInNonSlotStepTest: 枠の解決でないステップ（slot 0）の None は除かない", () => {
    const { summary } = setSkips(1, skips(["None", "NotOwnUnit"]))
    expect(summary.skippedCommands).toEqual([{ unit: "None", reason: "NotOwnUnit" }])
  })

  it("dummyInMbtTraceTest: シミュレータの --mbt トレースの None は除かない", () => {
    const state = edited("W-03", 2, (raw) => {
      raw["mbt::actionTaken"] = "ResolveSlot"
      raw["mbt::nondetPicks"] = {}
    })
    const { summary, excludedDummySkips } = decodeModelSummary(state)
    expect(summary.skippedCommands).toEqual([{ unit: "None", reason: "NotOwnUnit" }])
    expect(excludedDummySkips).toEqual([])
  })
})

describe("diffCanonical", () => {
  it("diffEqualTest: 同じ値なら空", () => {
    expect(diffCanonical({ a: [1, null, { b: "x" }] }, { a: [1, null, { b: "x" }] })).toEqual([])
  })

  it("diffPathTest: 違いの場所と両方の値を、すべて挙げる", () => {
    expect(
      diffCanonical({ units: { A0: { hp: 4, pos: 1 } }, acted: ["A0"] }, { units: { A0: { hp: 2, pos: 3 } }, acted: [] }),
    ).toEqual([
      { path: "units.A0.hp", expected: 4, actual: 2 },
      { path: "units.A0.pos", expected: 1, actual: 3 },
      { path: "acted[0]", expected: "A0", actual: "<なし>" },
    ])
  })

  it("diffTypeTest: 型の違い・余分な項目・null と欠落・NaN を区別する", () => {
    expect(diffCanonical({ a: 1 }, { a: "1" })).toEqual([{ path: "a", expected: 1, actual: "1" }])
    expect(diffCanonical({}, { a: null })).toEqual([{ path: "a", expected: "<なし>", actual: null }])
    expect(diffCanonical({ a: null }, {})).toHaveLength(1)
    expect(diffCanonical({ a: [] }, { a: {} })).toHaveLength(1)
    expect(diffCanonical({ a: Number.NaN }, { a: Number.NaN })).toEqual([])
    expect(diffCanonical({ a: 0 }, { a: Number.NaN })).toHaveLength(1)
  })
})
