// 公開ファサード engine.ts。ターン進行・決着後の凍結・勢力の入れ替え。
import { describe, expect, it } from "vitest"
import {
  WrongPhaseError,
  createInitialState,
  endTurn,
  resolveFullTurn,
  resolveNextSlot,
  submitPlotsUnchecked,
  submitTurnPlots,
  swapPlayersState,
} from "../../src/core/engine.ts"
import type { EngineState, EngineStep, PlotSubmission } from "../../src/core/engine.ts"
import { eventsOfKind } from "../../src/core/events.ts"
import type { GameEvent } from "../../src/core/events.ts"
import { buildCustomGraph, getBoardPreset } from "../../src/core/map-graph.ts"
import { DEFAULT_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import { BOARD_IDS } from "../../src/core/types.ts"
import type { SlotCommand, TileId, TurnPlot } from "../../src/core/types.ts"
import { GameFinishedError } from "../../src/core/victory.ts"
import {
  GONE,
  HOLD,
  NO,
  contextOf,
  deadUnit,
  deepFreeze,
  go,
  initialTiles,
  initialUnitsOf,
  placed,
  plan,
  plottingState,
  slot1,
  tilesFor,
  unitAt,
} from "./helpers/core-fixtures.ts"

type Accepted = Extract<PlotSubmission, { ok: true }>
function accepted(result: PlotSubmission): Accepted {
  if (!result.ok) throw new Error(`拒否された: ${JSON.stringify(result.rejections)}`)
  return result
}
const submit = (state: EngineState, plots: TurnPlot): EngineState => accepted(submitTurnPlots(state, plots)).state
const next = (state: EngineState): EngineState => resolveNextSlot(state).state
const playTurn = (state: EngineState, plots: TurnPlot = HOLD): Accepted => accepted(resolveFullTurn(state, plots))
const holdTurns = (state: EngineState, count: number): EngineState => {
  let current = state
  for (let i = 0; i < count; i++) current = playTurn(current).state
  return current
}
const startWith = (...units: Parameters<typeof placed>): EngineState => plottingState(contextOf("linear7"), placed(...units))

const line = getBoardPreset("linear7")
const init = createInitialState("linear7")
const NEAR_WIN: Parameters<typeof placed> = [[4, 4], [2, 4], GONE, GONE]

describe("core/engine: createInitialState", () => {
  it("initialStateTest: 1ターン目の予約フェーズから始まり、配置と領有が盤面どおり", () => {
    expect(init).toEqual({
      turn: 1,
      phase: "Plotting",
      slot: 0,
      status: "Playing",
      winner: "NoWinner",
      units: initialUnitsOf(line),
      tiles: initialTiles(line),
      plots: HOLD,
      actedThisTurn: [],
      context: { board: line, config: DEFAULT_RULE_CONFIG },
      nextSeq: 0,
    })
  })

  it("initialStateOnEveryPresetTest: 全プリセットを、IDでもプリセットそのものでも初期化できる", () => {
    for (const id of BOARD_IDS) {
      const state = createInitialState(id)
      expect(state).toEqual(createInitialState(getBoardPreset(id)))
      expect(state.units).toEqual(initialUnitsOf(getBoardPreset(id)))
      expect(state.tiles).toEqual(initialTiles(getBoardPreset(id)))
    }
  })

  it("initialStateUsesConfigTest: HPと枠数は設定に従う", () => {
    const state = createInitialState("linear7", createRuleConfig({ initialHp: 6, slotsPerTurn: 3 }))
    expect(state.units.B1.hp).toBe(6)
    expect(state.plots).toEqual({ A: [NO, NO, NO], B: [NO, NO, NO] })
  })

  it("initialStateRejectsBadBoardTest: 部隊が重なる・進入できないマスにいる・首都がない盤面は拒否する", () => {
    const { initialUnits } = line
    expect(() => createInitialState({ ...line, initialUnits: { ...initialUnits, A1: 1 } })).toThrow(/重な/)
    expect(() => createInitialState({ ...line, initialUnits: { ...initialUnits, A1: 0 } })).toThrow(/進入できない/)
    expect(() => createInitialState({ ...line, initialUnits: { ...initialUnits, A1: 99 } })).toThrow(/進入できない/)
    expect(() => createInitialState({ ...line, capitals: { A: 1, B: 99 } })).toThrow(/首都/)
  })
})

describe("core/engine: 予約の提出", () => {
  it("submitTest: 予約を受け付けると枠1の解決へ進み、盤面は変えない", () => {
    const plots = slot1(go("A1", [3]), go("B1", [3]))
    const result = accepted(submitTurnPlots(init, plots))
    expect(result.state).toEqual({ ...init, phase: "ResolvingSlot", slot: 1, plots })
    expect(result.events).toEqual([])
  })

  it("submitRejectsTest: 不備があれば勢力ごとの理由を返し、状態を進めない", () => {
    const one = submitTurnPlots(init, slot1(go("A1", [3, 2]), go("B1", [3])))
    expect(one).toMatchObject({ ok: false, rejections: [{ player: "A", reason: "RoundTripPath" }] })
    const both = submitTurnPlots(init, plan([go("A0", [0]), NO], [NO]))
    expect(both).toMatchObject({
      ok: false,
      rejections: [
        { player: "A", reason: "ImpassableTerrain" },
        { player: "B", reason: "WrongSlotCount" },
      ],
    })
    expect(submitTurnPlots(init, plan([go("A1", [3]), go("A1", [3])], [NO, NO]))).toMatchObject({
      ok: false,
      rejections: [{ player: "A", reason: "DuplicateUnitInTurn" }],
    })
  })

  it("submitTwiceTest: 2度目の提出は WrongPhase", () => {
    expect(submitTurnPlots(submit(init, HOLD), HOLD)).toMatchObject({
      ok: false,
      rejections: [{ player: "A", reason: "WrongPhase" }, { player: "B", reason: "WrongPhase" }],
    })
  })

  it("submitCopiesPlotsTest: 提出後に呼び出し側の配列を書き換えても、状態は変わらない", () => {
    const path = [3]
    const commands: SlotCommand[] = [go("A1", path), NO]
    const state = submit(init, plan(commands, [NO, NO]))
    path[0] = 1
    commands[1] = go("A0", [2])
    expect(state.plots.A).toEqual([go("A1", [3]), NO])
  })

  it("uncheckedSkipsValidationTest: 未検証の提出は不正な予約も通し、枠の解決で失効する（P-02・#6）", () => {
    const first = submitPlotsUnchecked(init, plan([go("A1", [3]), go("A1", [3, 4])], [go("B1", [3, 4]), NO]))
    expect(first.state).toMatchObject({ phase: "ResolvingSlot", slot: 1 })
    const s1 = resolveNextSlot(first.state)
    expect(s1.state.units.A1.pos).toBe(3)
    expect(eventsOfKind(s1.events, "CommandSkipped").map((e) => [e.unitId, e.reason])).toEqual([["B1", "InvalidPath"]])
    const s2 = resolveNextSlot(s1.state)
    expect(s2.state.units.A1.pos).toBe(3)
    expect(eventsOfKind(s2.events, "CommandSkipped").map((e) => [e.unitId, e.reason])).toEqual([["A1", "AlreadyActed"]])
  })

  it("uncheckedStillChecksPhaseTest: 未検証でも、フェーズ・決着・枠数の違反は例外にする", () => {
    expect(() => submitPlotsUnchecked(submit(init, HOLD), HOLD)).toThrow(WrongPhaseError)
    const finished = next(submit(startWith(...NEAR_WIN), slot1(go("A0", [5]))))
    expect(() => submitPlotsUnchecked(finished, HOLD)).toThrow(GameFinishedError)
    expect(() => submitPlotsUnchecked(init, plan([NO], [NO, NO]))).toThrow(RangeError)
  })
})

describe("core/engine: ターン進行", () => {
  it("oneTurnIsFourStepsTest: 予約→枠1→枠2→ターン終了で次のターンへ進む", () => {
    const plotted = submit(init, HOLD)
    expect(plotted).toMatchObject({ phase: "ResolvingSlot", slot: 1, turn: 1 })
    const s1 = next(plotted)
    expect(s1).toMatchObject({ phase: "ResolvingSlot", slot: 2 })
    const s2 = next(s1)
    expect(s2).toMatchObject({ phase: "EndingTurn", slot: 0, status: "Playing" })
    const ended = endTurn(s2)
    expect(ended.state).toMatchObject({ phase: "Plotting", turn: 2, slot: 0, actedThisTurn: [] })
    expect(ended.events).toMatchObject([{ kind: "TurnEnded", turn: 1, nextTurn: 2, timedOut: false }])
  })

  it("wrongPhaseTest: フェーズに合わない操作は WrongPhaseError", () => {
    expect(() => resolveNextSlot(init)).toThrow(WrongPhaseError)
    expect(() => endTurn(init)).toThrow(WrongPhaseError)
    const s1 = next(submit(init, HOLD))
    expect(() => endTurn(s1)).toThrow(WrongPhaseError)
    expect(() => resolveNextSlot(next(s1))).toThrow(WrongPhaseError)
  })

  it("resolvedPlotsAreClearedTest: 解決した枠の予約だけを NoCommand に戻す", () => {
    const plots = plan([go("A1", [3]), go("A0", [2])], [NO, go("B1", [5])])
    const s1 = next(submit(init, plots))
    expect(s1.plots).toEqual(plan([NO, go("A0", [2])], [NO, go("B1", [5])]))
    expect(next(s1).plots).toEqual(HOLD)
  })

  it("twoUnitsMoveInOneTurnTest: 2枠で2部隊が動き、行動済みはターン終了で消える", () => {
    const s2 = next(next(submit(init, plan([go("A1", [3]), go("A0", [2])], [NO, NO]))))
    expect([s2.units.A1.pos, s2.units.A0.pos]).toEqual([3, 2])
    expect(s2.actedThisTurn).toEqual(["A0", "A1"])
    expect(endTurn(s2).state.actedThisTurn).toEqual([])
  })

  it("laterSlotSkippedWhenFriendPushedBackTest: 枠1で押し戻された味方が残り、枠2の予約が失効する（D-02）", () => {
    const s1 = next(submit(init, plan([go("A1", [3]), go("A0", [2])], [go("B1", [3]), NO])))
    expect(s1.units.A1).toEqual(unitAt("A1", 2, 2))
    const s2 = resolveNextSlot(s1)
    expect(s2.state.units.A0).toEqual(unitAt("A0", 1, 4))
    expect(eventsOfKind(s2.events, "CommandSkipped")[0]).toMatchObject({ unitId: "A0", reason: "FriendAtDestination" })
  })

  it("laterSlotSkippedWhenUnitDiedTest: 枠1で消滅した部隊の枠2の予約は失効する（D-02）", () => {
    const state = startWith([2, 2], [1, 4], [5, 4], [3, 4])
    const s1 = next(submit(state, plan([NO, go("A0", [3])], [go("B1", [2]), NO])))
    expect(s1.units.A0).toEqual(deadUnit("A0"))
    const s2 = resolveNextSlot(s1)
    expect(eventsOfKind(s2.events, "CommandSkipped")[0]).toMatchObject({ unitId: "A0", reason: "UnitDead" })
    expect(s2.state.status).toBe("Playing")
  })

  it("roadAfterTwoPassagesTest: 失効した予約は通行回数に入らず、2回目の通行で道路になる", () => {
    const t1 = playTurn(init, plan([go("A1", [3]), go("A0", [2, 3])], [NO, NO])).state
    expect(t1.tiles[3]).toEqual({ owner: "A", traffic: 1, hasRoad: false })
    expect(t1.tiles[2].traffic).toBe(0)
    const t2 = playTurn(t1, slot1(go("A1", [2]))).state
    const s1 = next(submit(t2, slot1(go("A0", [2, 3]))))
    expect(s1.tiles[2]).toEqual({ owner: "A", traffic: 2, hasRoad: true })
    expect(s1.tiles[3]).toEqual({ owner: "A", traffic: 2, hasRoad: true })
  })

  it("threeSlotsTest: 枠数の設定を変えても、最後の枠のあとにターン終了へ進む", () => {
    let state = submit(
      createInitialState("linear7", createRuleConfig({ slotsPerTurn: 3 })),
      plan([NO, NO, go("A1", [3])], [NO, NO, NO]),
    )
    for (const slot of [1, 2, 3]) {
      expect(state).toMatchObject({ phase: "ResolvingSlot", slot })
      state = next(state)
    }
    expect(state).toMatchObject({ phase: "EndingTurn", slot: 0 })
    expect(state.units.A1.pos).toBe(3)
  })

  it("fullTurnMatchesStepsTest: resolveFullTurn は段階ごとの実行と同じ状態・イベントになる", () => {
    const plots = plan([go("A1", [3]), go("A0", [2])], [go("B1", [3]), go("B0", [4])])
    const steps: EngineStep[] = [accepted(submitTurnPlots(init, plots))]
    const push = (step: EngineStep): void => void steps.push(step)
    push(resolveNextSlot(steps[0].state))
    push(resolveNextSlot(steps[1].state))
    push(endTurn(steps[2].state))
    const full = playTurn(init, plots)
    expect(full.state).toEqual(steps[3].state)
    expect(full.events).toEqual(steps.flatMap((s) => s.events))
  })

  it("fullTurnRejectsTest: resolveFullTurn も不正な予約を拒否する", () => {
    expect(resolveFullTurn(init, slot1(go("A1", [4])))).toMatchObject({
      ok: false,
      rejections: [{ player: "A", reason: "NonAdjacentStep" }],
    })
  })

  it("eventSeqIsContinuousTest: イベントの通し番号は、ゲーム開始からターンをまたいで連番", () => {
    const events: GameEvent[] = []
    let state = init
    for (const plots of [slot1(go("A1", [3]), go("B1", [3])), HOLD, slot1(go("A0", [2, 3]))]) {
      const turn = playTurn(state, plots)
      events.push(...turn.events)
      state = turn.state
    }
    expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i))
    expect(state.nextSeq).toBe(events.length)
  })

  it("engineDoesNotMutateTest: 凍結した状態と予約を渡しても書き換えない", () => {
    const frozen = deepFreeze({ ...createInitialState("linear7") })
    const plots = deepFreeze(plan([go("A1", [3]), go("A0", [2])], [go("B1", [3]), go("B0", [4])]))
    const plotted = deepFreeze(submit(frozen, plots))
    const s1 = deepFreeze(next(plotted))
    const s2 = deepFreeze(next(s1))
    expect(() => endTurn(s2)).not.toThrow()
    expect(frozen).toEqual(createInitialState("linear7"))
  })
})

describe("core/engine: 決着と時間切れ（P-11・D-12）", () => {
  const plots = plan([go("A0", [5]), go("A1", [3])], [NO, NO])

  it("remainingSlotsAreSkippedTest: 枠1で決着したら枠2は解決せず、予約を消す（D-02）", () => {
    const s1 = resolveNextSlot(submit(startWith(...NEAR_WIN), plots))
    expect(s1.state).toMatchObject({ status: "Finished", winner: "WinnerA", phase: "GameOver", slot: 0, plots: HOLD })
    expect(s1.state.units.A1.pos).toBe(2)
    const full = playTurn(startWith(...NEAR_WIN), plots)
    expect(full.state).toEqual(s1.state)
    expect(eventsOfKind(full.events, "SlotResolved")).toHaveLength(1)
    expect(eventsOfKind(full.events, "TurnEnded")).toEqual([])
    expect(eventsOfKind(full.events, "GameFinished")).toHaveLength(1)
  })

  it("finishedInLastSlotTest: 最終枠で決着した場合もターン終了へ進まない", () => {
    const s2 = next(next(submit(startWith(...NEAR_WIN), plan([NO, go("A0", [5])], [NO, NO]))))
    expect(s2).toMatchObject({ status: "Finished", phase: "GameOver", slot: 0, turn: 1 })
  })

  it("finishedRejectsOperationsTest: 決着後はすべての操作を拒否し、状態を変えない（P-11）", () => {
    const finished = deepFreeze(next(submit(startWith(...NEAR_WIN), plots)))
    expect(submitTurnPlots(finished, HOLD)).toMatchObject({
      ok: false,
      rejections: [{ player: "A", reason: "GameFinished" }, { player: "B", reason: "GameFinished" }],
    })
    expect(resolveFullTurn(finished, HOLD).ok).toBe(false)
    expect(() => resolveNextSlot(finished)).toThrow(GameFinishedError)
    expect(() => endTurn(finished)).toThrow(GameFinishedError)
  })

  it("timeUpAtTurnTenTest: 10ターン目の終わりに、勝敗なしの時間切れで止まる（D-12）", () => {
    const t10 = holdTurns(init, 9)
    expect(t10).toMatchObject({ turn: 10, status: "Playing", phase: "Plotting" })
    const last = playTurn(t10)
    expect(last.state).toMatchObject({ status: "Finished", winner: "TimeUp", turn: 10, phase: "GameOver", slot: 0 })
    expect(last.state.units).toEqual(init.units)
    expect(last.state.tiles).toEqual(init.tiles)
    expect(last.events.slice(-2)).toMatchObject([
      { kind: "TurnEnded", turn: 10, nextTurn: null, timedOut: true },
      { kind: "GameFinished", turn: 10, slot: 0, winner: "TimeUp", territoryCounts: { A: 2, B: 2 } },
    ])
  })

  it("timeUpClearsActedTest: 時間切れでも行動済みを消す（T01 §9-10）", () => {
    const state = playTurn(createInitialState("linear7", createRuleConfig({ maxTurns: 1 })), slot1(go("A1", [3]))).state
    expect(state).toMatchObject({ winner: "TimeUp", actedThisTurn: [], plots: HOLD })
  })

  it("timeUpRejectsOperationsTest: 時間切れのあとも操作を受け付けない（D-12・P-11）", () => {
    const finished = deepFreeze(holdTurns(init, 10))
    expect(submitTurnPlots(finished, HOLD)).toMatchObject({ ok: false, rejections: [{ reason: "GameFinished" }, {}] })
    expect(() => submitPlotsUnchecked(finished, HOLD)).toThrow(GameFinishedError)
    expect(() => resolveNextSlot(finished)).toThrow(GameFinishedError)
    expect(() => endTurn(finished)).toThrow(GameFinishedError)
  })

  it("capitalFallOnLastTurnTest: 10ターン目の枠で首都が陥落すれば、時間切れではなく陥落で決着する", () => {
    const t10 = holdTurns(startWith([4, 4], GONE, GONE, GONE), 9)
    expect(playTurn(t10, slot1(go("A0", [5]))).state).toMatchObject({ status: "Finished", winner: "WinnerA", turn: 10 })
  })
})

describe("core/engine: swapPlayersState（P-08、対称盤面向け）", () => {
  const SYMMETRIC = ["linear7", "grid2x4_square4", "grid2x4_hex", "grid3x3_square4"] as const
  const mirrorOf = (id: (typeof BOARD_IDS)[number]) => getBoardPreset(id).mirrorMap

  it("swapFixesInitialStateTest: 対称盤面の初期状態は、入れ替えても変わらない", () => {
    for (const id of SYMMETRIC) {
      const state = createInitialState(id)
      expect(swapPlayersState(state, mirrorOf(id)), id).toEqual(state)
    }
  })

  it("swapRelabelsEverythingTest: 部隊・領有・予約・行動済み・勝者を、鏡像の位置へ入れ替える", () => {
    const state: EngineState = {
      ...startWith([1, 2], [3, 4], GONE, [4, 4]),
      phase: "ResolvingSlot",
      slot: 2,
      plots: plan([NO, go("A0", [2, 3])], [NO, go("B1", [5])]),
      actedThisTurn: ["A1", "B0"],
      nextSeq: 7,
    }
    const tiles = { ...state.tiles, 2: { owner: "A", traffic: 3, hasRoad: true } as const }
    const swapped = swapPlayersState({ ...state, tiles }, line.mirrorMap)
    expect(swapped.units).toEqual({
      A0: deadUnit("A0"),
      A1: unitAt("A1", 2, 4),
      B0: unitAt("B0", 5, 2),
      B1: unitAt("B1", 3, 4),
    })
    expect(swapped.tiles[4]).toEqual({ owner: "B", traffic: 3, hasRoad: true })
    expect(swapped.tiles[3].owner).toBe("B")
    expect(swapped.plots).toEqual(plan([NO, go("A1", [1])], [NO, go("B0", [4, 3])]))
    expect(swapped.actedThisTurn).toEqual(["A0", "B1"])
    expect(swapped).toMatchObject({ phase: "ResolvingSlot", slot: 2, turn: 1, winner: "NoWinner", nextSeq: 7 })
    expect(swapped.context).toBe(state.context)
  })

  it("swapWinnerTest: 勝者は WinnerA と WinnerB だけが入れ替わる", () => {
    const winners = (["NoWinner", "WinnerA", "WinnerB", "Draw", "TimeUp"] as const).map(
      (winner) => swapPlayersState({ ...init, winner }, line.mirrorMap).winner,
    )
    expect(winners).toEqual(["NoWinner", "WinnerB", "WinnerA", "Draw", "TimeUp"])
  })

  it("swapIsInvolutionTest: 2回入れ替えると元に戻り、入力は書き換えない", () => {
    const state = deepFreeze(submit(startWith([1, 2], [3, 4], GONE, [4, 4]), plan([go("A0", [2]), NO], [go("B1", [5]), NO])))
    const once = swapPlayersState(state, line.mirrorMap)
    expect(once).not.toEqual(state)
    expect(swapPlayersState(once, line.mirrorMap)).toEqual(state)
  })

  it("swapCommutesWithTurnTest: 入れ替えてから解決しても、解決してから入れ替えても同じ（P-08）", () => {
    const cases: [(typeof SYMMETRIC)[number], TurnPlot[]][] = [
      ["linear7", [plan([go("A1", [3]), go("A0", [2])], [NO, go("B1", [3])]), slot1(go("A1", [4]), go("B0", [4]))]],
      ["grid2x4_square4", [plan([go("A1", [6]), go("A0", [2])], [go("B1", [6]), go("B0", [5, 1])])]],
      ["grid2x4_hex", [plan([go("A1", [1]), go("A0", [2])], [go("B1", [1]), NO])]],
      ["grid3x3_square4", [plan([go("A1", [4]), go("A0", [5])], [go("B1", [4]), NO]), slot1(go("A1", [4, 3]))]],
    ]
    for (const [id, turns] of cases) {
      const mirror = mirrorOf(id)
      let state = createInitialState(id)
      for (const plots of turns) {
        let original = submitPlotsUnchecked(state, plots).state
        let swapped = swapPlayersState(original, mirror)
        expect(swapped, id).not.toEqual(original)
        while (original.phase === "ResolvingSlot") {
          original = next(original)
          swapped = next(swapped)
          expect(swapPlayersState(swapped, mirror), id).toEqual(original)
        }
        if (original.phase !== "EndingTurn") break
        original = endTurn(original).state
        swapped = endTurn(swapped).state
        expect(swapPlayersState(swapped, mirror), id).toEqual(original)
        state = original
      }
    }
  })

  it("swapRejectsNullMirrorTest: 対称写像のない盤面（3x3ヘクス・十字）は、明示的なエラーにする", () => {
    for (const id of ["grid3x3_hex", "cross5"] as const) {
      expect(mirrorOf(id)).toBeNull()
      expect(() => swapPlayersState(createInitialState(id), mirrorOf(id))).toThrow(/対称写像がない/)
    }
  })

  it("swapRejectsWrongMirrorTest: 盤面の対称写像になっていない写像を拒否する", () => {
    const asMap = (image: readonly TileId[]) => new Map(image.map((to, from) => [from, to]))
    const reflect = (n: number) => asMap(Array.from({ length: n }, (_, i) => n - 1 - i))
    // 恒等写像は首都が入れ替わらない。
    expect(() => swapPlayersState(init, asMap([0, 1, 2, 3, 4, 5, 6]))).toThrow(/首都/)
    // 写像の欠け・重複。
    expect(() => swapPlayersState(init, asMap([6, 5, 4, 3, 2, 1]))).toThrow(/全単射/)
    expect(() => swapPlayersState(init, asMap([6, 5, 4, 3, 2, 1, 1]))).toThrow(/全単射/)
    // 辺を保たない（3x3ヘクスの点対称）。
    expect(() => swapPlayersState(createInitialState("grid3x3_hex"), reflect(9))).toThrow(/隣接/)
    // 地形を保たない。
    const uneven = {
      graph: buildCustomGraph({ terrain: ["Sea", "Land", "Land", "Land"], edges: [[0, 1], [1, 2], [2, 3]] }),
      capitals: { A: 1, B: 2 },
      initialOwners: new Map<TileId, null>(),
      initialUnits: { A0: 1, A1: 2, B0: 3, B1: 3 },
    }
    const state = { ...init, context: { board: uneven, config: DEFAULT_RULE_CONFIG } }
    expect(() => swapPlayersState(state, reflect(4))).toThrow(/地形/)
  })
})

describe("core/engine: 配置ヘルパーとの整合", () => {
  it("fixtureMatchesEngineTest: テスト用の plottingState は createInitialState と同じ形", () => {
    const state = plottingState(contextOf("linear7"), initialUnitsOf(line))
    expect(state).toEqual(init)
    expect(tilesFor(line, init.units)).toEqual(init.tiles)
  })
})
