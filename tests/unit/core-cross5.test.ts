// T02c: 5マスの十字 cross5 での #5（敵の空の首都を通過しても陥落しない）と、中間マスでの交差の非競合（#1）の拡充。
// cross5: 中心 0 が B の首都、腕 1 が A の首都、腕 2・3・4 は陸（4 は B 領）。辺は 0 と各腕だけで、腕どうしは中心を通ってしか行き来できない。
import { describe, expect, it } from "vitest"
import { createInitialState, resolveFullTurn } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { eventsOfKind } from "../../src/core/events.ts"
import type { GameEvent, SlotStepSummary } from "../../src/core/events.ts"
import { UNIT_IDS } from "../../src/core/types.ts"
import type { SlotCommand, TileId, TurnPlot, UnitId } from "../../src/core/types.ts"
import {
  GONE,
  NO,
  contextOf,
  go,
  initialUnitsOf,
  placed,
  plan,
  plottingState,
  slot1,
  swapCommand,
  swapContext,
  swapIds,
  swapTiles,
  swapUnits,
  swapWinner,
  unitAt,
} from "./helpers/core-fixtures.ts"
import type { At } from "./helpers/core-fixtures.ts"

const CENTER = 0
const ARMS: readonly TileId[] = [1, 2, 3, 4]
const context = contextOf("cross5")

/** B の部隊は A の首都（腕 1）から出発させない。出発の時点で A の首都が B 領になり、枠の前に決着してしまうため。 */
const B_STARTS: readonly TileId[] = [2, 3, 4]

const permutations = <T,>(items: readonly T[]): T[][] =>
  items.length <= 1
    ? [[...items]]
    : items.flatMap((item, i) => permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]))

/** A0 と B0 だけを置いた予約前の状態。A0 と B0 以外は消滅。 */
const duel = (a0: At, b0: At): EngineState => plottingState(context, placed(a0, GONE, b0, GONE))

function turn(state: EngineState, plots: TurnPlot): { state: EngineState; events: readonly GameEvent[] } {
  const result = resolveFullTurn(state, plots)
  if (!result.ok) throw new Error(`拒否された: ${JSON.stringify(result.rejections)}`)
  return result
}
const summaryOf = (events: readonly GameEvent[], slot = 1): SlotStepSummary => {
  const found = eventsOfKind(events, "SlotResolved").find((e) => e.slot === slot)
  if (found === undefined) throw new Error(`枠${slot}の SlotResolved がない`)
  return found.summary
}

describe("core/cross5: #5 敵の空の首都は通過しても陥落しない", () => {
  it("passEveryArmPairTest: A0 が任意の腕から中心を通って別の腕へ抜けても、中心は陥落せず B 領のまま、通行回数だけ1増える", () => {
    let checked = 0
    for (const s of ARMS) {
      for (const t of B_STARTS.filter((x) => x !== s)) {
        for (const d of ARMS.filter((x) => x !== s && x !== t)) {
          // B0 は腕 t にいて動かない（腕 t は経路に含まれない）。
          const r = turn(duel([s, 4], [t, 4]), slot1(go("A0", [CENTER, d])))
          const label = `A0 ${s}→0→${d}（B0@${t}）`
          expect(eventsOfKind(r.events, "CapitalCaptured"), label).toEqual([])
          expect(r.state.status, label).toBe("Playing")
          expect(r.state.units.A0, label).toEqual(unitAt("A0", d, 4))
          expect(r.state.tiles[CENTER], label).toEqual({ owner: "B", traffic: 1, hasRoad: false })
          expect(r.state.tiles[d].owner, label).toBe("A")
          checked++
        }
      }
    }
    expect(checked).toBe(18)
  })

  it("arriveAtCenterCapturesTest: 空の中心に到着すれば、どの腕からでも陥落して A の勝ち（首都は到着で陥落）", () => {
    for (const s of ARMS) {
      const t = B_STARTS.find((x) => x !== s)!
      const r = turn(duel([s, 4], [t, 4]), slot1(go("A0", [CENTER])))
      expect([r.state.status, r.state.winner, r.state.phase], `from ${s}`).toEqual(["Finished", "WinnerA", "GameOver"])
      expect(eventsOfKind(r.events, "CapitalCaptured"), `from ${s}`).toMatchObject([
        { tileId: CENTER, capitalOf: "B", capturedBy: "A" },
      ])
      expect(r.state.tiles[CENTER], `from ${s}`).toEqual({ owner: "A", traffic: 1, hasRoad: false })
    }
  })

  it("occupiedCenterBlocksPassTest: 枠開始時に敵が中心にいれば、通過は EnemyOnWaypoint で失効し、陥落も通行もない（#4・#5）", () => {
    for (const s of [1, 2, 3]) {
      const r = turn(duel([s, 4], [CENTER, 4]), slot1(go("A0", [CENTER, 4])))
      expect(summaryOf(r.events).skippedCommands, `from ${s}`).toEqual([{ unitId: "A0", reason: "EnemyOnWaypoint" }])
      expect(r.state.units.A0.pos, `from ${s}`).toBe(s)
      expect(r.state.tiles[CENTER].traffic, `from ${s}`).toBe(0)
      expect(r.state.status, `from ${s}`).toBe("Playing")
    }
  })

  it("occupiedCenterMeleeDoesNotCaptureTest: 敵のいる中心への到着は近接攻撃で、撃破できなければ進入も陥落もしない（HP4の守備側は2で倒れない）", () => {
    const r = turn(duel([2, 4], [CENTER, 4]), slot1(go("A0", [CENTER])))
    expect(summaryOf(r.events).meleeCount).toBe(1)
    expect(r.state.units.A0).toEqual(unitAt("A0", 2, 2))
    expect(r.state.units.B0).toEqual(unitAt("B0", CENTER, 2))
    expect(r.state.status).toBe("Playing")
    expect(r.state.tiles[CENTER].owner).toBe("B")
    // 守備側が瀕死なら撃破して進入し、陥落する。
    const kill = turn(duel([2, 4], [CENTER, 2]), slot1(go("A0", [CENTER])))
    expect([kill.state.status, kill.state.winner]).toEqual(["Finished", "WinnerA"])
  })

  it("enemyLeavingCenterStillBlocksTest: 同じ枠で中心の敵が出て行っても、枠開始時の敵が基準なので通過は失効し、次の枠で空になった中心へ到着すれば陥落する（#4・#5）", () => {
    const state = plottingState(context, placed([1, 4], [2, 4], [CENTER, 4], GONE))
    const r = turn(state, plan([go("A0", [CENTER, 3]), go("A1", [CENTER])], [go("B0", [4]), NO]))
    const first = summaryOf(r.events, 1)
    expect(first.skippedCommands).toEqual([{ unitId: "A0", reason: "EnemyOnWaypoint" }])
    expect(first.settledMoves).toMatchObject([{ unitId: "B0", dst: 4 }])
    // 枠2: 空になった中心への到着で陥落。
    expect(r.state.status).toBe("Finished")
    expect(r.state.winner).toBe("WinnerA")
    const captured = eventsOfKind(r.events, "CapitalCaptured")
    expect(captured).toMatchObject([{ slot: 2, tileId: CENTER, capitalOf: "B", capturedBy: "A" }])
    expect(r.state.units.A0.pos).toBe(1)
    expect(r.state.units.A1.pos).toBe(CENTER)
  })

  it("passThenArriveAcrossTurnsTest: 1ターン目の通過は陥落せず通行回数だけ数え、2回目の通行で道路になる。2ターン目の到着で陥落（#5）", () => {
    const state = plottingState(context, placed([1, 4], [4, 4], [3, 4], GONE))
    const first = turn(state, plan([go("A0", [CENTER, 2]), go("A1", [CENTER, 1])], [NO, NO]))
    expect(first.state.status).toBe("Playing")
    expect(first.state.tiles[CENTER]).toEqual({ owner: "B", traffic: 2, hasRoad: true })
    expect(eventsOfKind(first.events, "RoadBuilt")).toMatchObject([{ slot: 2, tileId: CENTER, newTraffic: 2 }])
    expect(eventsOfKind(first.events, "CapitalCaptured")).toEqual([])
    expect(first.state.turn).toBe(2)
    // A1 は枠1で動けず（A0 が 1→…→2、A1 は 4→0→1 で到着先 1 は A0 の出発元＝空く）。
    expect(first.state.units.A0.pos).toBe(2)
    expect(first.state.units.A1.pos).toBe(1)
    const second = turn(first.state, slot1(go("A0", [CENTER])))
    expect([second.state.status, second.state.winner]).toEqual(["Finished", "WinnerA"])
    expect(second.state.tiles[CENTER]).toEqual({ owner: "A", traffic: 3, hasRoad: true })
  })
})

describe("core/cross5: 中間マスでの交差（#1）", () => {
  it("midCrossingNoConflictTest: 4つの腕を A0・B0 の出発と到着にちょうど使う全18通り（B0 は腕 1 から出発しない）で、中心を共有しても競合せず、両者が到着して中心の通行は2回", () => {
    const outcomes = permutations(ARMS).filter(([, t]) => t !== 1)
    expect(outcomes).toHaveLength(18)
    for (const [s, t, d, e] of outcomes) {
      const label = `A0 ${s}→0→${d} / B0 ${t}→0→${e}`
      const r = turn(duel([s, 4], [t, 4]), slot1(go("A0", [CENTER, d]), go("B0", [CENTER, e])))
      const summary = summaryOf(r.events)
      expect(summary.sameDestConflicts, label).toEqual([])
      expect(summary.headOnConflicts, label).toEqual([])
      expect(summary.meleeCount, label).toBe(0)
      expect(eventsOfKind(r.events, "ConflictResolved"), label).toEqual([])
      expect(r.state.units.A0.pos, label).toBe(d)
      expect(r.state.units.B0.pos, label).toBe(e)
      expect(r.state.tiles[CENTER], label).toEqual({ owner: "B", traffic: 2, hasRoad: true })
      expect(eventsOfKind(r.events, "RoadBuilt"), label).toMatchObject([{ tileId: CENTER, newTraffic: 2 }])
      // B0 が A の首都（腕 1）に到着した場合だけ、B の勝ちで終わる。中心の通過では誰も陥落しない。
      expect(r.state.winner, label).toBe(e === 1 ? "WinnerB" : "NoWinner")
      expect(eventsOfKind(r.events, "CapitalCaptured").map((c) => c.tileId), label).toEqual(e === 1 ? [1] : [])
    }
  })

  it("sameOwnerCrossingTest: 同じ勢力の2部隊が中心で交差しても競合せず、通行は2回（A0 と A1 がともに B の首都を通過）", () => {
    const state = plottingState(context, placed([1, 4], [2, 4], GONE, [4, 4]))
    const r = turn(state, slot1(go("A0", [CENTER, 3])))
    expect(r.state.tiles[CENTER].traffic).toBe(1)
    const both = turn(
      plottingState(context, placed([1, 4], [2, 4], GONE, GONE)),
      plan([go("A0", [CENTER, 3]), go("A1", [CENTER, 4])], [NO, NO]),
    )
    // 枠1 と枠2 の通過で、中心の通行は2回、道路になる。
    expect(both.state.tiles[CENTER]).toEqual({ owner: "B", traffic: 2, hasRoad: true })
    expect(both.state.status).toBe("Playing")
  })

  it("swapThroughCenterIsHeadOnTest: 腕 s と腕 t の部隊が互いの出発マスを目指して中心を通れば、中間の共有ではなく正面すれ違い（出発元と到着先の交換）として競合する（#1）", () => {
    let checked = 0
    for (const s of ARMS) {
      for (const t of B_STARTS.filter((x) => x !== s)) {
        const label = `A0 ${s}→0→${t} / B0 ${t}→0→${s}`
        const r = turn(duel([s, 4], [t, 4]), slot1(go("A0", [CENTER, t]), go("B0", [CENTER, s])))
        const summary = summaryOf(r.events)
        expect(summary.headOnConflicts, label).toEqual(["A0", "B0"])
        expect(summary.sameDestConflicts, label).toEqual([])
        expect(r.state.units.A0, label).toEqual(unitAt("A0", s, 2))
        expect(r.state.units.B0, label).toEqual(unitAt("B0", t, 2))
        // 失敗した移動は通過マスにも通行回数を足さない（#7）。
        expect(r.state.tiles[CENTER].traffic, label).toBe(0)
        expect(eventsOfKind(r.events, "ConflictResolved"), label).toMatchObject([
          { conflictType: "HeadOn", outcome: "BothPushedBack" },
        ])
        checked++
      }
    }
    expect(checked).toBe(9)
  })

  it("sameDestinationViaCenterTest: 別の腕から中心を通って同じ腕へ向かえば同着競合になり、両者が元の腕に戻り、中心の通行は増えない（#7）", () => {
    let checked = 0
    for (const d of ARMS) {
      for (const [s, t] of permutations(ARMS.filter((x) => x !== d)).map((p) => [p[0], p[1]]).filter(([, t]) => t !== 1)) {
        const label = `A0 ${s}→0→${d} / B0 ${t}→0→${d}`
        const r = turn(duel([s, 4], [t, 4]), slot1(go("A0", [CENTER, d]), go("B0", [CENTER, d])))
        const summary = summaryOf(r.events)
        expect(summary.sameDestConflicts, label).toEqual(["A0", "B0"])
        expect(summary.headOnConflicts, label).toEqual([])
        expect(r.state.units.A0, label).toEqual(unitAt("A0", s, 2))
        expect(r.state.units.B0, label).toEqual(unitAt("B0", t, 2))
        expect(r.state.tiles[CENTER].traffic, label).toBe(0)
        expect(r.state.tiles[d].traffic, label).toBe(0)
        checked++
      }
    }
    expect(checked).toBe(18)
  })

  it("sharedEdgeHeadOnTest: 出発と到着が交換でなくても、同じ辺（中心と腕 t）を逆向きに通れば正面すれ違いとして競合する。後から入る側の進入（#3）にはならない（#1）", () => {
    let checked = 0
    for (const [s, t, e] of permutations(ARMS)
      .map((p) => p.slice(0, 3))
      .filter(([, t]) => t !== 1)) {
      // A0 は 0→t、B0 は t→0 を通る。B0 が出て行くように見えるが、同じ辺の逆向き通行なので 2 者は競合する。
      const label = `A0 ${s}→0→${t} / B0 ${t}→0→${e}`
      const r = turn(duel([s, 4], [t, 4]), slot1(go("A0", [CENTER, t]), go("B0", [CENTER, e])))
      const summary = summaryOf(r.events)
      expect(summary.headOnConflicts, label).toEqual(["A0", "B0"])
      expect(summary.dependentMovesSucceeded, label).toEqual([])
      expect(r.state.units.A0, label).toEqual(unitAt("A0", s, 2))
      expect(r.state.units.B0, label).toEqual(unitAt("B0", t, 2))
      expect(r.state.tiles[CENTER].traffic, label).toBe(0)
      expect(r.state.winner, label).toBe("NoWinner")
      checked++
    }
    expect(checked).toBe(18)
  })

  it("arriveWhileOtherPassesTest: 一方が中心へ到着し他方が中心を通過するのは競合ではない。到着した側が首都を陥落させ、通過する側が A の首都に着けば同時陥落の引き分け（#1・#5）", () => {
    let checked = 0
    for (const s of ARMS) {
      for (const t of B_STARTS.filter((x) => x !== s)) {
        for (const e of ARMS.filter((x) => x !== s && x !== t)) {
          const label = `A0 ${s}→0 / B0 ${t}→0→${e}`
          const r = turn(duel([s, 4], [t, 4]), slot1(go("A0", [CENTER]), go("B0", [CENTER, e])))
          const summary = summaryOf(r.events)
          expect(summary.headOnConflicts.concat(summary.sameDestConflicts), label).toEqual([])
          expect(r.state.units.A0.pos, label).toBe(CENTER)
          expect(r.state.units.B0.pos, label).toBe(e)
          expect(r.state.tiles[CENTER], label).toEqual({ owner: "A", traffic: 2, hasRoad: true })
          expect(r.state.winner, label).toBe(e === 1 ? "Draw" : "WinnerA")
          checked++
        }
      }
    }
    expect(checked).toBe(18)
  })

  it("centerOccupantBlocksBothTest: 中心に敵が残っていれば、通過しようとした側は失効するが、中心にいる側の移動は通る（#4 は通過する側だけの規則）", () => {
    // A0@1 は中心の B0 に阻まれて失効。B0 は A1@2 の腕へ向かい、近接になる。
    const state = plottingState(context, placed([1, 4], [2, 4], [CENTER, 4], GONE))
    const r = turn(state, slot1(go("A0", [CENTER, 3]), go("B0", [2])))
    const summary = summaryOf(r.events)
    expect(summary.skippedCommands).toEqual([{ unitId: "A0", reason: "EnemyOnWaypoint" }])
    expect(summary.meleeCount).toBe(1)
    expect(r.state.units.A0.pos).toBe(1)
    expect(r.state.tiles[CENTER].traffic).toBe(0)
  })
})

describe("core/cross5: 勢力の入れ替え（P-08・位置は変えず呼び名・首都・勝者を入れ替える）", () => {
  it("crossSwapTest: 通過・到着・交差・同着のいずれも、A と B の呼び名を入れ替えた世界で対称に解決される", () => {
    const base = plottingState(context, placed([1, 4], [2, 4], [3, 4], [4, 4]))
    const cases: TurnPlot[] = [
      slot1(go("A0", [CENTER, 2]), NO),
      slot1(go("A0", [CENTER]), NO),
      slot1(NO, go("B0", [CENTER, 1])),
      slot1(go("A0", [CENTER, 2]), go("B0", [CENTER, 1])),
      slot1(go("A0", [CENTER, 3]), go("B1", [CENTER, 3])),
      slot1(go("A0", [CENTER, 3]), go("B0", [CENTER, 1])),
      plan([go("A0", [CENTER, 3]), go("A1", [CENTER])], [go("B0", [CENTER, 2]), go("B1", [CENTER, 3])]),
    ]
    for (const [index, plots] of cases.entries()) {
      const swappedState: EngineState = {
        ...base,
        units: swapUnits(base.units),
        tiles: swapTiles(base.tiles) as EngineState["tiles"],
        context: swapContext(base.context),
      }
      const swappedPlots: TurnPlot = { A: plots.B.map(swapCommand), B: plots.A.map(swapCommand) }
      const r = turn(base, plots).state
      const s = turn(swappedState, swappedPlots).state
      const label = `case ${index}`
      expect(swapUnits(s.units), label).toEqual(r.units)
      expect(swapTiles(s.tiles), label).toEqual(r.tiles)
      expect(swapIds(s.actedThisTurn), label).toEqual(r.actedThisTurn)
      expect([s.status, swapWinner(s.winner), s.turn, s.phase], label).toEqual([r.status, r.winner, r.turn, r.phase])
    }
    // 対照: 交換前後で盤面の見え方（勝者の呼び名）が実際に入れ替わるケースを含む。
    expect(turn(base, slot1(go("A0", [CENTER]), NO)).state.winner).toBe("WinnerA")
    const swappedBase: EngineState = {
      ...base,
      units: swapUnits(base.units),
      tiles: swapTiles(base.tiles) as EngineState["tiles"],
      context: swapContext(base.context),
    }
    expect(turn(swappedBase, slot1(NO, go("B1", [CENTER]))).state.winner).toBe("WinnerB")
  })

  it("initialCrossTest: 既定の初期配置（A0@1・A1@2・B0@0・B1@4）の全部隊ID・初期HPを確認する", () => {
    const state = createInitialState("cross5")
    expect(UNIT_IDS.map((id: UnitId) => [id, state.units[id].pos, state.units[id].hp])).toEqual([
      ["A0", 1, 4],
      ["A1", 2, 4],
      ["B0", 0, 4],
      ["B1", 4, 4],
    ])
    expect(state.units).toEqual(initialUnitsOf(context.board))
    const cmd: SlotCommand = go("A1", [CENTER])
    // 初期配置では中心に B0 がいるので、A1 の到着は近接攻撃で陥落しない。
    const r = turn(state, slot1(cmd))
    expect(r.state.status).toBe("Playing")
  })
})
