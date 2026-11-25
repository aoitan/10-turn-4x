// T02c: 決定論的リプレイ。同じ入力列（予約の列）からは、何度やっても、どの操作粒度でも、同じ状態・同じイベント列になる。
// 予約の生成には、テスト内の固定シードの疑似乱数（線形合同法）を使う。src/core には乱数も時刻もない。
import { describe, expect, it } from "vitest"
import { createInitialState, endTurn, resolveFullTurn, resolveNextSlot, submitTurnPlots } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { eventsOfKind } from "../../src/core/events.ts"
import type { GameEvent } from "../../src/core/events.ts"
import { DEFAULT_RULE_CONFIG } from "../../src/core/ruleset.ts"
import { BOARD_IDS, OFF_BOARD, UNIT_IDS } from "../../src/core/types.ts"
import type { BoardId, PlayerId, SlotCommand, TurnPlot } from "../../src/core/types.ts"
import { GameFinishedError } from "../../src/core/victory.ts"
import { NO, candidateCommands, createLcg, deepFreeze, go, plan, slot1, HOLD } from "./helpers/core-fixtures.ts"

const MAX_PLAYED_TURNS = 12

/** 勢力ごと・枠ごとに、全コマンドから固定の疑似乱数で1つ選ぶ。1部隊は1ターンに1回まで。 */
function randomPlots(state: EngineState, next: () => number): TurnPlot {
  const choose = (player: PlayerId): SlotCommand[] => {
    const used = new Set<string>()
    return Array.from({ length: state.context.config.slotsPerTurn }, () => {
      const pool = candidateCommands(state.context, state.units, player).filter(
        (c) => c.type === "NoCommand" || !used.has(c.unitId),
      )
      const picked = pool[Math.floor(next() * pool.length)]
      if (picked.type === "Move") used.add(picked.unitId)
      return picked
    })
  }
  return plan(choose("A"), choose("B"))
}

interface Game {
  readonly plotsLog: readonly TurnPlot[]
  readonly states: readonly EngineState[]
  readonly events: readonly GameEvent[]
  readonly final: EngineState
}

/** 決着か上限のターンまで、疑似乱数の予約で1ターンずつ進める。 */
function playRandomGame(boardId: BoardId, seed: number): Game {
  const next = createLcg(seed)
  let state = createInitialState(boardId)
  const plotsLog: TurnPlot[] = []
  const states: EngineState[] = [state]
  const events: GameEvent[] = []
  while (state.status === "Playing" && plotsLog.length < MAX_PLAYED_TURNS) {
    const plots = randomPlots(state, next)
    const result = resolveFullTurn(state, plots)
    if (!result.ok) throw new Error(`${boardId} seed ${seed}: 生成した予約が拒否された ${JSON.stringify(result.rejections)}`)
    plotsLog.push(plots)
    state = result.state
    states.push(state)
    events.push(...result.events)
  }
  return { plotsLog, states, events, final: state }
}

/** 予約の列を、1操作ずつの API（提出→枠の解決→ターン終了）で再生する。 */
function replayStepwise(boardId: BoardId, plotsLog: readonly TurnPlot[]): Game {
  let state = createInitialState(boardId)
  const states: EngineState[] = [state]
  const events: GameEvent[] = []
  for (const plots of plotsLog) {
    const submitted = submitTurnPlots(state, plots)
    if (!submitted.ok) throw new Error(`再生で拒否された ${JSON.stringify(submitted.rejections)}`)
    state = submitted.state
    events.push(...submitted.events)
    while (state.phase === "ResolvingSlot") {
      const step = resolveNextSlot(state)
      state = step.state
      events.push(...step.events)
    }
    if (state.phase === "EndingTurn") {
      const step = endTurn(state)
      state = step.state
      events.push(...step.events)
    }
    states.push(state)
  }
  return { plotsLog, states, events, final: state }
}

const SEEDS = [1, 2, 3, 20261125, 987654321]

describe("core/replay: 同じ入力列からは同じ結果", () => {
  it("sameSeedSameGameTest: 全盤面・複数シードで、同じシードから2回遊ぶと予約の列・各ターン後の状態・イベント列・最終状態が一致する", () => {
    for (const boardId of BOARD_IDS) {
      for (const seed of SEEDS) {
        const first = playRandomGame(boardId, seed)
        const second = playRandomGame(boardId, seed)
        const label = `${boardId} seed ${seed}`
        expect(second.plotsLog, label).toEqual(first.plotsLog)
        expect(second.states, label).toEqual(first.states)
        expect(second.events, label).toEqual(first.events)
        expect(second.final, label).toEqual(first.final)
        expect(first.plotsLog.length, label).toBeGreaterThan(0)
      }
    }
  })

  it("stepwiseEqualsFullTurnTest: 記録した予約を1操作ずつ（提出・枠・ターン終了）再生しても、一括実行と同じ状態・イベント列になる", () => {
    for (const boardId of BOARD_IDS) {
      for (const seed of SEEDS) {
        const played = playRandomGame(boardId, seed)
        const replayed = replayStepwise(boardId, played.plotsLog)
        const label = `${boardId} seed ${seed}`
        expect(replayed.states, label).toEqual(played.states)
        expect(replayed.events, label).toEqual(played.events)
      }
    }
  })

  it("jsonRoundTripReplayTest: 予約の列とイベント列は JSON で往復でき、往復した予約の列から同じ結果を再現できる", () => {
    for (const boardId of BOARD_IDS) {
      for (const seed of SEEDS) {
        const played = playRandomGame(boardId, seed)
        const log = JSON.parse(JSON.stringify(played.plotsLog)) as TurnPlot[]
        const replayed = replayStepwise(boardId, log)
        const label = `${boardId} seed ${seed}`
        expect(JSON.parse(JSON.stringify(played.events)), label).toEqual(played.events)
        expect(replayed.events, label).toEqual(played.events)
        expect(replayed.final, label).toEqual(played.final)
      }
    }
  })

  it("seedsActuallyVaryTest: 対照。シードが違えば遊びも違う（比較が全シード同一の自明な結果で通っていない）", () => {
    for (const boardId of ["linear7", "grid2x4_square4", "grid3x3_hex"] as const) {
      const finals = new Set(SEEDS.map((seed) => JSON.stringify(playRandomGame(boardId, seed).events)))
      expect(finals.size, boardId).toBeGreaterThan(1)
    }
  })

  it("replayDoesNotMutateInputsTest: 凍結した初期状態と予約で再生しても、入力は変わらず、同じ結果になる", () => {
    for (const boardId of BOARD_IDS) {
      const played = playRandomGame(boardId, 5)
      const frozenLog = deepFreeze(JSON.parse(JSON.stringify(played.plotsLog)) as TurnPlot[])
      let state = deepFreeze(createInitialState(boardId))
      const snapshot = JSON.stringify({ ...state, context: undefined })
      const initial = state
      for (const plots of frozenLog) {
        const result = resolveFullTurn(state, plots)
        if (!result.ok) throw new Error("拒否された")
        state = deepFreeze(result.state)
      }
      expect(state, boardId).toEqual(played.final)
      expect(JSON.stringify({ ...initial, context: undefined }), boardId).toBe(snapshot)
      expect(frozenLog, boardId).toEqual(JSON.parse(JSON.stringify(played.plotsLog)))
    }
  })
})

describe("core/replay: リプレイ中の不変条件（P-01・P-03・P-10・D-12）", () => {
  it("invariantsAlongReplayTest: 各ターンの後で、重なりなし・消滅は盤外・海山は無所有・道路は通行回数の閾値・通行回数は減らない・ターンは1ずつ進む", () => {
    const { roadThreshold, initialHp } = DEFAULT_RULE_CONFIG
    for (const boardId of BOARD_IDS) {
      for (const seed of SEEDS) {
        const { states } = playRandomGame(boardId, seed)
        const label = `${boardId} seed ${seed}`
        const graph = states[0].context.board.graph
        states.forEach((state, index) => {
          const alive = UNIT_IDS.map((id) => state.units[id]).filter((u) => u.hp > 0)
          expect(new Set(alive.map((u) => u.pos)).size, label).toBe(alive.length)
          for (const id of UNIT_IDS) {
            const u = state.units[id]
            expect(u.hp, label).toBeLessThanOrEqual(initialHp)
            expect(u.hp, label).toBeGreaterThanOrEqual(0)
            if (u.hp === 0) expect(u.pos, label).toBe(OFF_BOARD)
            else expect(graph.isPassable(u.pos, state.context.config), label).toBe(true)
          }
          for (const tile of graph.tileIds) {
            const t = state.tiles[tile]
            expect(t.hasRoad, `${label} tile ${tile}`).toBe(t.traffic >= roadThreshold)
            if (graph.getTerrain(tile) !== "Land") {
              expect(t, label).toEqual({ owner: null, traffic: 0, hasRoad: false })
            }
            if (index > 0) expect(t.traffic, label).toBeGreaterThanOrEqual(states[index - 1].tiles[tile].traffic)
          }
          expect(state.turn, label).toBe(state.status === "Finished" ? Math.max(1, state.turn) : index + 1)
          if (state.status === "Playing") {
            expect([state.phase, state.slot, state.actedThisTurn, state.winner], label).toEqual(["Plotting", 0, [], "NoWinner"])
          }
        })
      }
    }
  })

  it("eventSeqContinuousTest: イベントの通し番号は0から途切れず連番で、ターンは単調に増える", () => {
    for (const boardId of BOARD_IDS) {
      for (const seed of SEEDS) {
        const { events } = playRandomGame(boardId, seed)
        const label = `${boardId} seed ${seed}`
        expect(events.map((e) => e.seq), label).toEqual(events.map((_, i) => i))
        const turns = events.map((e) => e.turn)
        expect(turns, label).toEqual([...turns].sort((a, b) => a - b))
      }
    }
  })

  it("finishedGameFreezesTest: 決着した対局は、以後どの操作も拒否し（提出は GameFinished の拒否結果、枠の解決とターン終了は GameFinishedError）、状態を変えない（P-11）", () => {
    let finished = 0
    for (const boardId of BOARD_IDS) {
      for (const seed of SEEDS) {
        const { final } = playRandomGame(boardId, seed)
        if (final.status !== "Finished") continue
        finished++
        const before = JSON.stringify({ ...final, context: undefined })
        expect(submitTurnPlots(final, HOLD), `${boardId} ${seed}`).toMatchObject({
          ok: false,
          rejections: [{ player: "A", reason: "GameFinished" }, { player: "B", reason: "GameFinished" }],
        })
        expect(resolveFullTurn(final, HOLD).ok, `${boardId} ${seed}`).toBe(false)
        expect(() => resolveNextSlot(final), `${boardId} ${seed}`).toThrow(GameFinishedError)
        expect(() => endTurn(final), `${boardId} ${seed}`).toThrow(GameFinishedError)
        expect(JSON.stringify({ ...final, context: undefined }), `${boardId} ${seed}`).toBe(before)
      }
    }
    // 疑似乱数の遊びのうち、決着まで進んだものが少なくとも1つはある（0件だと、この検査は何も確かめていない）。
    expect(finished).toBeGreaterThan(0)
  })
})

describe("core/replay: 時間切れ（D-12）と台本どおりの対局", () => {
  it("timeUpReplayTest: 全盤面で、何もしない10ターンは同じ時間切れ（TimeUp）になり、領土数が集計され、以後の操作は拒否される", () => {
    const { maxTurns } = DEFAULT_RULE_CONFIG
    for (const boardId of BOARD_IDS) {
      const run = (): { state: EngineState; events: GameEvent[] } => {
        let state = createInitialState(boardId)
        const events: GameEvent[] = []
        for (let turn = 1; turn <= maxTurns; turn++) {
          const result = resolveFullTurn(state, HOLD)
          if (!result.ok) throw new Error("拒否された")
          state = result.state
          events.push(...result.events)
        }
        return { state, events }
      }
      const a = run()
      const b = run()
      expect(b, boardId).toEqual(a)
      expect([a.state.status, a.state.winner, a.state.phase, a.state.turn], boardId).toEqual([
        "Finished",
        "TimeUp",
        "GameOver",
        maxTurns,
      ])
      const finishedEvents = eventsOfKind(a.events, "GameFinished")
      expect(finishedEvents, boardId).toHaveLength(1)
      const counts = finishedEvents[0].territoryCounts
      const initial = createInitialState(boardId)
      const owned = (state: EngineState, player: PlayerId): number =>
        Object.values(state.tiles).filter((t) => t.owner === player).length
      expect(counts, boardId).toEqual({ A: owned(initial, "A"), B: owned(initial, "B") })
      expect(eventsOfKind(a.events, "TurnEnded").filter((e) => e.timedOut), boardId).toHaveLength(1)
      expect(submitTurnPlots(a.state, HOLD).ok, boardId).toBe(false)
      expect(() => resolveNextSlot(a.state), boardId).toThrow(GameFinishedError)
      expect(() => endTurn(a.state), boardId).toThrow(GameFinishedError)
    }
  })

  it("scriptedGameTest: 台本どおりの対局（linear7）。A が近接で B 部隊を削り、3ターン目の枠2で B の首都に入って A の勝ち。手で追った値と一致する", () => {
    const script: TurnPlot[] = [
      // 1T 枠1: A1 が 2→3→4 で B1 に近接。B1 の HP 4→2、反撃で A1 の HP 4→2、A1 は 2 に留まる。
      // 1T 枠2: A0 が 1→2→3。途中の 2 は味方の A1 がいるが通過でき、3 は空いているので進入する。
      plan([go("A1", [3, 4]), go("A0", [2, 3])], [NO, NO]),
      // 2T 枠1: A0 が 3→4 で B1（HP 2）を倒して進入。枠2: A1 が 2→3（A0 が出て空いた）。
      plan([go("A0", [4]), go("A1", [3])], [NO, NO]),
      // 3T 枠1: A0 が 4→5 で B0 に近接。B0 の HP 4→2、反撃で A0 の HP 4→2。
      // 3T 枠2: A1 が 3→4→5。途中の 4 は味方の A0。B0（HP 2）を倒して首都 5 に進入し、陥落させる。
      plan([go("A0", [5]), go("A1", [4, 5])], [NO, NO]),
    ]
    let state = createInitialState("linear7")
    const afterTurn: EngineState[] = []
    const events: GameEvent[] = []
    for (const plots of script) {
      const result = resolveFullTurn(state, plots)
      if (!result.ok) throw new Error(`拒否された ${JSON.stringify(result.rejections)}`)
      state = result.state
      events.push(...result.events)
      afterTurn.push(state)
    }
    const [t1, t2, t3] = afterTurn

    expect([t1.turn, t1.status]).toEqual([2, "Playing"])
    expect(t1.units).toMatchObject({
      A0: { pos: 3, hp: 4 },
      A1: { pos: 2, hp: 2 },
      B0: { pos: 5, hp: 4 },
      B1: { pos: 4, hp: 2 },
    })
    expect(t1.tiles[3]).toEqual({ owner: "A", traffic: 1, hasRoad: false })
    expect(t1.tiles[2]).toEqual({ owner: "A", traffic: 1, hasRoad: false })

    expect([t2.turn, t2.status]).toEqual([3, "Playing"])
    expect(t2.units).toMatchObject({
      A0: { pos: 4, hp: 4 },
      A1: { pos: 3, hp: 2 },
      B0: { pos: 5, hp: 4 },
      B1: { pos: OFF_BOARD, hp: 0 },
    })
    expect(t2.tiles[4]).toEqual({ owner: "A", traffic: 1, hasRoad: false })
    expect(t2.tiles[3]).toEqual({ owner: "A", traffic: 2, hasRoad: true })

    expect([t3.turn, t3.status, t3.winner, t3.phase, t3.slot]).toEqual([3, "Finished", "WinnerA", "GameOver", 0])
    expect(t3.units).toMatchObject({
      A0: { pos: 4, hp: 2 },
      A1: { pos: 5, hp: 2 },
      B0: { pos: OFF_BOARD, hp: 0 },
      B1: { pos: OFF_BOARD, hp: 0 },
    })
    expect(t3.tiles[4]).toEqual({ owner: "A", traffic: 2, hasRoad: true })
    expect(t3.tiles[5]).toEqual({ owner: "A", traffic: 1, hasRoad: false })

    expect(eventsOfKind(events, "CapitalCaptured")).toMatchObject([
      { turn: 3, slot: 2, tileId: 5, capitalOf: "B", capturedBy: "A" },
    ])
    expect(eventsOfKind(events, "GameFinished")).toMatchObject([
      { turn: 3, slot: 2, winner: "WinnerA", territoryCounts: { A: 5, B: 0 } },
    ])
    expect(eventsOfKind(events, "UnitDefeated")).toMatchObject([
      { unitId: "B1", turn: 2, slot: 1, cause: "MeleeFirstStrike", atTile: 4 },
      { unitId: "B0", turn: 3, slot: 2, cause: "MeleeFirstStrike", atTile: 5 },
    ])
    expect(eventsOfKind(events, "MeleeResolved")).toHaveLength(4)
    expect(eventsOfKind(events, "TurnEnded").map((e) => e.turn)).toEqual([1, 2])
    // 決着後は何も受け付けない（P-11）。
    expect(submitTurnPlots(t3, HOLD).ok).toBe(false)
    expect(() => resolveNextSlot(t3)).toThrow(GameFinishedError)
  })
})
