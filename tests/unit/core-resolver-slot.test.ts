// resolver の Phase 4（applyInfrastructure）・Phase 7（checkSlotVictory）・枠全体（resolveSlot）・ターン終了。
import { describe, expect, it } from "vitest"
import { createEmptySlotSummary, eventsOfKind } from "../../src/core/events.ts"
import { getBoardPreset } from "../../src/core/map-graph.ts"
import { applyInfrastructure, checkSlotVictory, resolveEndOfTurn, resolveSlot } from "../../src/core/resolver.ts"
import type { SlotBoardState, SlotResolution } from "../../src/core/resolver.ts"
import { createRuleConfig } from "../../src/core/ruleset.ts"
import { BOARD_IDS, UNIT_IDS, playerOf } from "../../src/core/types.ts"
import type { BoardId, MoveIntent, SlotCommand, TileState, UnitId, UnitState } from "../../src/core/types.ts"
import { isValidPath } from "../../src/core/validation.ts"
import type { RuleContext } from "../../src/core/validation.ts"
import { GameFinishedError } from "../../src/core/victory.ts"
import {
  GONE,
  NO,
  contextOf,
  deadUnit,
  deepFreeze,
  go,
  initialTiles,
  initialUnitsOf,
  placed,
  swapCommand,
  swapContext,
  swapIds,
  swapTiles,
  swapUnits,
  swapWinner,
  tilesFor,
  unitAt,
} from "./helpers/core-fixtures.ts"

type Units = Record<UnitId, UnitState>
const AT = { turn: 1, slot: 1, firstSeq: 0 }

const boardOf = (context: RuleContext, units: Units): SlotBoardState => ({
  units,
  tiles: tilesFor(context.board, units),
  actedThisTurn: [],
})
const solve = (boardId: BoardId, units: Units, a: SlotCommand, b: SlotCommand = NO): SlotResolution => {
  const context = contextOf(boardId)
  return resolveSlot(context, deepFreeze(boardOf(context, units)), AT, deepFreeze({ A: a, B: b }))
}
const move = (unitId: UnitId, start: number, path: readonly number[]): MoveIntent => ({
  unitId,
  owner: playerOf(unitId),
  start,
  path,
  dst: path[path.length - 1],
})
const totalTraffic = (tiles: Readonly<Record<number, TileState>>): number =>
  Object.values(tiles).reduce((sum, tile) => sum + tile.traffic, 0)

const line = getBoardPreset("linear7")
const initial = initialUnitsOf(line)

describe("core/resolver Phase 4: applyInfrastructure", () => {
  const context = contextOf("linear7")

  it("infraPassAndArriveTest: 通過マスと到着マスに通行回数+1、領有は到着した陸だけ（P-03）", () => {
    const tiles = deepFreeze(initialTiles(line))
    const r = applyInfrastructure(context, tiles, [move("A1", 2, [3, 4])])
    expect(r.tiles[3]).toEqual({ owner: null, traffic: 1, hasRoad: false })
    expect(r.tiles[4]).toEqual({ owner: "A", traffic: 1, hasRoad: false })
    expect(r.tiles[2]).toEqual({ owner: "A", traffic: 0, hasRoad: false })
    expect(r.events).toEqual([
      { kind: "TrafficIncremented", tileId: 3, newTraffic: 1, causedByUnitId: "A1" },
      { kind: "TrafficIncremented", tileId: 4, newTraffic: 1, causedByUnitId: "A1" },
      { kind: "TileClaimed", tileId: 4, previousOwner: "B", newOwner: "A", captured: true },
    ])
  })

  it("infraNoEntryTest: 進入がなければ何も変わらない（#7）", () => {
    const tiles = deepFreeze(initialTiles(line))
    expect(applyInfrastructure(context, tiles, [])).toEqual({ tiles, events: [] })
  })

  it("infraClaimNeutralTest: 中立の陸の領有は captured にしない。自領への到着では領有イベントを出さない", () => {
    const neutral = applyInfrastructure(context, initialTiles(line), [move("A1", 2, [3])])
    expect(eventsOfKindOf(neutral.events, "TileClaimed")).toEqual([
      { kind: "TileClaimed", tileId: 3, previousOwner: null, newOwner: "A", captured: false },
    ])
    const own = applyInfrastructure(context, initialTiles(line), [move("A1", 2, [1])])
    expect(eventsOfKindOf(own.events, "TileClaimed")).toEqual([])
  })

  it("infraRoadAtThresholdTest: 累計通行回数が閾値に達したマスが道路になり、RoadBuilt は一度だけ", () => {
    const worn = { ...initialTiles(line), 3: { owner: null, traffic: 1, hasRoad: false } }
    const built = applyInfrastructure(context, worn, [move("A0", 2, [3, 4])])
    expect(built.tiles[3]).toEqual({ owner: null, traffic: 2, hasRoad: true })
    expect(built.tiles[4]).toEqual({ owner: "A", traffic: 1, hasRoad: false })
    expect(eventsOfKindOf(built.events, "RoadBuilt")).toEqual([{ kind: "RoadBuilt", tileId: 3, newTraffic: 2 }])
    const again = applyInfrastructure(context, built.tiles, [move("A0", 2, [3])])
    expect(again.tiles[3]).toEqual({ owner: "A", traffic: 3, hasRoad: true })
    expect(eventsOfKindOf(again.events, "RoadBuilt")).toEqual([])
  })

  it("infraRoadThresholdFollowsConfigTest: 閾値は設定に従う", () => {
    const r = applyInfrastructure(contextOf("linear7", createRuleConfig({ roadThreshold: 1 })), initialTiles(line), [
      move("A1", 2, [3]),
    ])
    expect(r.tiles[3].hasRoad).toBe(true)
  })

  it("infraSharedWaypointTest: 同じ枠に両勢力が通ったマスは2回と数える。進入の配列順は結果に影響しない（P-08）", () => {
    const cross = contextOf("cross5")
    const tiles = initialTiles(cross.board)
    const entries = [move("A0", 1, [0, 2]), move("B0", 4, [0, 3])]
    const r = applyInfrastructure(cross, tiles, entries)
    expect(r.tiles[0]).toEqual({ owner: "B", traffic: 2, hasRoad: true })
    expect(applyInfrastructure(cross, tiles, [...entries].reverse())).toEqual(r)
  })

  it("infraSeaIsNotOwnedTest: 海解禁でも海は領有しない。通行回数と航路化は数える（P-10）", () => {
    const sea = contextOf("grid3x3_square4", createRuleConfig({ seaPassable: true }))
    const tiles = initialTiles(sea.board)
    const once = applyInfrastructure(sea, tiles, [move("A0", 2, [1])])
    expect(once.tiles[1]).toEqual({ owner: null, traffic: 1, hasRoad: false })
    expect(eventsOfKindOf(once.events, "TileClaimed")).toEqual([])
    const twice = applyInfrastructure(sea, once.tiles, [move("A0", 2, [1, 4])])
    expect(twice.tiles[1]).toEqual({ owner: null, traffic: 2, hasRoad: true })
  })
})

describe("core/resolver Phase 7: checkSlotVictory", () => {
  it("victoryTest: 首都の領有者から勝者を決める。同時陥落は引き分け", () => {
    const context = contextOf("linear7")
    const tiles = initialTiles(line)
    const a = { ...tiles, 5: { ...tiles[5], owner: "A" as const } }
    const b = { ...tiles, 1: { ...tiles[1], owner: "B" as const } }
    expect(checkSlotVictory(context, tiles)).toBe("NoWinner")
    expect(checkSlotVictory(context, a)).toBe("WinnerA")
    expect(checkSlotVictory(context, b)).toBe("WinnerB")
    expect(checkSlotVictory(context, { ...a, 1: b[1] })).toBe("Draw")
  })
})

describe("core/resolver: resolveSlot の規則", () => {
  it("slotMoveTest: 移動・領有・通行回数・行動済みを反映する", () => {
    const r = solve("linear7", initial, go("A1", [3]))
    expect(r.units.A1).toEqual(unitAt("A1", 3, 4))
    expect(r.tiles[3]).toEqual({ owner: "A", traffic: 1, hasRoad: false })
    expect(r.actedThisTurn).toEqual(["A1"])
    expect(r.status).toBe("Playing")
    expect(r.winner).toBe("NoWinner")
  })

  it("slotFailedMovesKeepTilesTest: 押し戻し・相打ち・近接の失敗・D-11・失効では、領有も通行回数も変わらない（#7・P-09）", () => {
    const cases: [string, Units, SlotCommand, SlotCommand][] = [
      ["2マス移動の同着の押し戻し", placed([1, 4], GONE, GONE, [4, 4]), go("A0", [2, 3]), go("B1", [3])],
      ["すれ違いの押し戻し", placed([2, 4], GONE, [5, 4], GONE), go("A0", [3, 4]), go("B0", [4, 3])],
      ["同着の相打ち", placed(GONE, [2, 2], GONE, [4, 2]), go("A1", [3]), go("B1", [3])],
      ["すれ違いの相打ち", placed([2, 2], GONE, [4, 2], GONE), go("A0", [3, 4]), go("B0", [3, 2])],
      ["2マス近接の失敗", placed(GONE, [2, 4], GONE, [4, 4]), go("A1", [3, 4]), NO],
      ["反撃で消滅", placed(GONE, [2, 2], GONE, [3, 4]), go("A1", [3]), NO],
      ["D-11", placed([1, 4], [2, 4], [3, 4], [4, 2]), go("A0", [2, 3]), go("B1", [3, 2])],
      ["途中マスの敵で失効", placed([2, 4], GONE, [5, 4], [3, 4]), go("A0", [3, 4]), NO],
    ]
    for (const [name, units, a, b] of cases) {
      const r = solve("linear7", units, a, b)
      expect(r.tiles, name).toEqual(tilesFor(line, units))
      expect(totalTraffic(r.tiles), name).toBe(0)
      expect(r.summary.settledMoves, name).toEqual([])
      for (const id of UNIT_IDS) if (r.units[id].hp > 0) expect(r.units[id].pos, name).toBe(units[id].pos)
    }
  })

  it("slotSkippedMoveDoesNotCollideTest: 途中マスの敵で失効した移動は競合に参加せず、相手は待機部隊への近接になる（#4→#1）", () => {
    const r = solve("linear7", placed([2, 4], GONE, GONE, [3, 4]), go("A0", [3, 4]), go("B1", [2]))
    expect(r.summary.skippedCommands).toEqual([{ unitId: "A0", reason: "EnemyOnWaypoint" }])
    expect(r.summary.headOnConflicts).toEqual([])
    expect(r.summary.meleeCount).toBe(1)
    expect(r.units.A0).toEqual(unitAt("A0", 2, 2))
    expect(r.units.B1).toEqual(unitAt("B1", 3, 2))
    expect(r.actedThisTurn).toEqual(["A0", "B1"])
  })

  it("slotCrossingAtMidTileTest: 途中マスの共有は競合せず、両者の通過を数える（#1）", () => {
    const r = solve("cross5", placed([1, 4], GONE, [4, 4], GONE), go("A0", [0, 2]), go("B0", [0, 3]))
    expect(r.units.A0).toEqual(unitAt("A0", 2, 4))
    expect(r.units.B0).toEqual(unitAt("B0", 3, 4))
    expect(r.tiles[0]).toEqual({ owner: "B", traffic: 2, hasRoad: true })
    expect(r.summary.headOnConflicts).toEqual([])
    expect(r.summary.sameDestConflicts).toEqual([])
  })

  it("slotPassingCapitalTest: 空の敵首都は通過では陥落せず、到着で陥落する（#5）", () => {
    const units = placed([1, 4], GONE, [4, 4], GONE)
    const passing = solve("cross5", units, go("A0", [0, 2]))
    expect(passing.status).toBe("Playing")
    expect(passing.tiles[0]).toEqual({ owner: "B", traffic: 1, hasRoad: false })
    expect(eventsOfKind(passing.events, "CapitalCaptured")).toEqual([])
    const arriving = solve("cross5", units, go("A0", [0]))
    expect(arriving.status).toBe("Finished")
    expect(arriving.winner).toBe("WinnerA")
  })

  it("slotCapitalFallTest: 到着・近接での撃破・B側・同時陥落で決着する", () => {
    expect(solve("linear7", placed([4, 4], GONE, GONE, [2, 4]), go("A0", [5])).winner).toBe("WinnerA")
    expect(solve("linear7", placed([4, 4], GONE, [5, 2], GONE), go("A0", [5])).winner).toBe("WinnerA")
    expect(solve("linear7", placed([4, 4], GONE, GONE, [2, 4]), NO, go("B1", [1])).winner).toBe("WinnerB")
    const draw = solve("linear7", placed([4, 4], GONE, GONE, [2, 4]), go("A0", [5]), go("B1", [1]))
    expect([draw.status, draw.winner]).toEqual(["Finished", "Draw"])
  })

  it("slotBothDeadIsNotFinishedTest: 全部隊が消滅しても、首都が陥落していなければ続く", () => {
    const r = solve("linear7", placed(GONE, [2, 2], GONE, [4, 2]), go("A1", [3]), go("B1", [3]))
    expect(r.units).toEqual({ A0: deadUnit("A0"), A1: deadUnit("A1"), B0: deadUnit("B0"), B1: deadUnit("B1") })
    expect([r.status, r.winner]).toEqual(["Playing", "NoWinner"])
  })

  it("slotNotOwnUnitIsNotActedTest: 相手の部隊への予約は、その部隊の行動にならない", () => {
    const r = solve("linear7", initial, go("B1", [3]))
    expect(r.actedThisTurn).toEqual([])
    expect(r.units).toEqual(initial)
  })
})

describe("core/resolver: resolveSlot の要約", () => {
  it("summaryCopiesPreSlotStateTest: 解決前の写しとコマンドを持ち、解決結果から計算しない", () => {
    const context = contextOf("linear7")
    const board: SlotBoardState = { ...boardOf(context, initial), actedThisTurn: ["A0"] }
    const commands = { A: go("A1", [3]), B: go("B1", [3]) }
    const r = resolveSlot(context, board, { turn: 2, slot: 2, firstSeq: 0 }, commands)
    const empty = createEmptySlotSummary(board)
    expect(r.summary).toMatchObject({
      slot: 2,
      lastCommands: commands,
      lastPreSlotUnits: empty.lastPreSlotUnits,
      lastPreSlotOwners: empty.lastPreSlotOwners,
      lastPreSlotTraffic: empty.lastPreSlotTraffic,
      lastPreSlotActed: ["A0"],
      sameDestConflicts: ["A1", "B1"],
      headOnConflicts: [],
    })
    expect(r.actedThisTurn).toEqual(["A0", "A1", "B1"])
  })

  it("summaryCountsTest: 各集合とカウントが形式モデルの run テストと一致する", () => {
    const headOn = solve("linear7", placed([1, 4], [2, 4], [3, 4], [4, 2]), go("A0", [2, 3]), go("B1", [3, 2]))
    expect(headOn.summary).toMatchObject({ headOnConflicts: ["A0", "B1"], d11BlockedCount: 1, meleeCount: 0, mutualKills: [] })
    const mutual = solve("linear7", placed(GONE, [2, 2], GONE, [4, 2]), go("A1", [3]), go("B1", [3]))
    expect(mutual.summary.mutualKills).toEqual(["A1", "B1"])
    const d13 = solve("grid2x4_square4", placed([6, 4], [1, 4], [4, 4], [5, 4]), go("A1", [5]), go("B1", [6]))
    expect(d13.summary).toMatchObject({
      meleeCount: 2,
      dependentMovesFailedToMelee: ["A1"],
      dependentMovesSucceeded: [],
      d13SecondCombatOccurred: true,
      settledMoves: [{ unitId: "A1", owner: "A", start: 1, path: [5], dst: 5 }],
    })
    const follow = solve("linear7", placed(GONE, [2, 4], GONE, [3, 4]), go("A1", [3]), go("B1", [4]))
    expect(follow.summary.dependentMovesSucceeded).toEqual(["A1"])
    expect(follow.summary.settledMoves.map((m) => m.unitId)).toEqual(["A1", "B1"])
  })
})

describe("core/resolver: resolveSlot のイベント", () => {
  it("eventsAreStampedTest: 通し番号は firstSeq から連番で、ターンと枠を持つ", () => {
    const context = contextOf("linear7")
    const r = resolveSlot(context, boardOf(context, initial), { turn: 3, slot: 2, firstSeq: 40 }, { A: go("A1", [3]), B: NO })
    expect(r.events.map((e) => e.seq)).toEqual(r.events.map((_, i) => 40 + i))
    for (const event of r.events) expect(event).toMatchObject({ turn: 3, slot: 2 })
  })

  it("eventOrderTest: 失効→競合→近接・移動→通行→道路→領有→首都→枠の要約→決着の順に並ぶ", () => {
    const context = contextOf("linear7")
    const base = boardOf(context, placed([4, 4], [1, 4], [5, 2], [2, 4]))
    const board = { ...base, tiles: { ...base.tiles, 5: { owner: "B", traffic: 1, hasRoad: false } as const } }
    const r = resolveSlot(context, board, AT, { A: go("A0", [5]), B: go("A1", [2]) })
    expect(r.events.map((e) => e.kind)).toEqual([
      "CommandSkipped",
      "MeleeResolved",
      "UnitDefeated",
      "TrafficIncremented",
      "RoadBuilt",
      "TileClaimed",
      "CapitalCaptured",
      "SlotResolved",
      "GameFinished",
    ])
    expect(eventsOfKind(r.events, "CommandSkipped")[0]).toMatchObject({
      player: "B", unitId: "A1", reason: "NotOwnUnit", path: [2],
    })
    expect(eventsOfKind(r.events, "CapitalCaptured")[0]).toMatchObject({ tileId: 5, capitalOf: "B", capturedBy: "A" })
    // A領は 1・2・4・5 のうち、2 に B1 が立っているので 1・4・5。
    expect(eventsOfKind(r.events, "GameFinished")[0]).toMatchObject({
      slot: 1, winner: "WinnerA", territoryCounts: { A: 3, B: 1 },
    })
  })

  it("slotResolvedCarriesSummaryTest: 何も起きない枠でも SlotResolved を1つ出す", () => {
    const r = solve("linear7", initial, NO, NO)
    expect(r.events.map((e) => e.kind)).toEqual(["SlotResolved"])
    expect(eventsOfKind(r.events, "SlotResolved")[0].summary).toEqual(r.summary)
  })

  it("eventsArePlainDataTest: イベントは JSON で往復できる", () => {
    const r = solve("grid2x4_square4", placed([6, 4], [1, 4], [4, 4], [5, 4]), go("A1", [5]), go("B1", [6]))
    expect(JSON.parse(JSON.stringify(r.events))).toEqual(r.events)
  })
})

describe("core/resolver: 勢力の入れ替えと不変条件（P-01・P-03・P-08・P-10）", () => {
  const commandsFor = (context: RuleContext, units: Units, player: "A" | "B"): SlotCommand[] => {
    const { tileIds } = context.board.graph
    const paths = [...tileIds.map((a) => [a]), ...tileIds.flatMap((a) => tileIds.map((b) => [a, b]))]
    return [
      NO,
      ...UNIT_IDS.filter((id) => playerOf(id) === player && units[id].hp > 0).flatMap((id) =>
        paths.filter((path) => isValidPath(context, units[id].pos, path)).map((path) => go(id, path)),
      ),
    ]
  }

  const assertSymmetric = (context: RuleContext, units: Units, a: SlotCommand, b: SlotCommand): void => {
    const board = boardOf(context, units)
    const r = resolveSlot(context, board, AT, { A: a, B: b })
    const swappedBoard = { units: swapUnits(units), tiles: swapTiles(board.tiles), actedThisTurn: [] }
    const s = resolveSlot(swapContext(context), swappedBoard, AT, { A: swapCommand(b), B: swapCommand(a) })
    expect(swapUnits(s.units)).toEqual(r.units)
    expect(swapTiles(s.tiles)).toEqual(r.tiles)
    expect(swapIds(s.actedThisTurn)).toEqual(r.actedThisTurn)
    expect([s.status, swapWinner(s.winner)]).toEqual([r.status, r.winner])
    expect(swapIds(s.summary.sameDestConflicts)).toEqual(r.summary.sameDestConflicts)
    expect(swapIds(s.summary.headOnConflicts)).toEqual(r.summary.headOnConflicts)
    expect(swapIds(s.summary.mutualKills)).toEqual(r.summary.mutualKills)
    expect(s.summary.meleeCount).toBe(r.summary.meleeCount)
    expect(s.summary.d11BlockedCount).toBe(r.summary.d11BlockedCount)
    expect(s.summary.d13SecondCombatOccurred).toBe(r.summary.d13SecondCombatOccurred)
    // 入れ替えが恒等写像になっていないこと。
    expect(swappedBoard.units).not.toEqual(units)
  }

  it("symmetryFormalCasesTest: 形式モデルの対称性テストと同じ配置で、入れ替えて解決しても結果が対称（P-08）", () => {
    const l = contextOf("linear7")
    const g = contextOf("grid2x4_square4")
    assertSymmetric(l, placed([1, 4], [2, 4], [5, 4], [4, 2]), go("A1", [3]), go("B1", [3]))
    assertSymmetric(l, placed([2, 4], GONE, GONE, [4, 4]), go("A0", [3, 4]), go("B1", [3]))
    assertSymmetric(l, placed([1, 4], [2, 4], [3, 4], [4, 2]), go("A0", [2, 3]), go("B1", [3, 2]))
    assertSymmetric(l, placed(GONE, [2, 2], GONE, [3, 4]), go("A1", [3]), NO)
    assertSymmetric(l, placed(GONE, [2, 4], GONE, [3, 4]), go("A1", [3]), go("B1", [4]))
    assertSymmetric(l, placed([4, 4], GONE, GONE, [2, 4]), go("A0", [5]), go("B1", [1]))
    assertSymmetric(l, placed([4, 4], GONE, GONE, [2, 4]), go("A0", [5]), NO)
    assertSymmetric(g, placed([6, 4], [1, 4], [4, 4], [5, 4]), go("A1", [5]), go("B1", [6]))
    assertSymmetric(g, placed([1, 4], [3, 2], [6, 2], [4, 4]), go("A0", [2, 6]), go("B0", [5, 1]))
    assertSymmetric(g, placed([3, 4], [2, 4], [4, 2], [5, 4]), go("A1", [6]), go("B1", [6]))
  })

  it("symmetryInitialAllCommandsTest: 全プリセットの初期配置で、全コマンド組が対称（P-08）", () => {
    for (const boardId of BOARD_IDS) {
      const context = contextOf(boardId)
      for (const hp of [2, 4]) {
        const units = initialUnitsOf(context.board, hp)
        for (const a of commandsFor(context, units, "A")) {
          for (const b of commandsFor(context, units, "B")) assertSymmetric(context, units, a, b)
        }
      }
    }
  })

  it("invariantsInitialAllCommandsTest: 全プリセットの初期配置の全コマンド組で、重なり・通過領有・海山の領有が起きない", () => {
    for (const boardId of BOARD_IDS) {
      const context = contextOf(boardId)
      const { graph } = context.board
      const units = initialUnitsOf(context.board)
      const before = tilesFor(context.board, units)
      for (const a of commandsFor(context, units, "A")) {
        for (const b of commandsFor(context, units, "B")) {
          const r = resolveSlot(context, boardOf(context, units), AT, { A: a, B: b })
          const alive = UNIT_IDS.filter((id) => r.units[id].hp > 0)
          expect(new Set(alive.map((id) => r.units[id].pos)).size).toBe(alive.length)
          for (const tile of graph.tileIds) {
            if (r.tiles[tile].owner !== before[tile].owner) {
              expect(alive.some((id) => r.units[id].pos === tile && playerOf(id) === r.tiles[tile].owner)).toBe(true)
            }
            if (graph.getTerrain(tile) !== "Land") {
              expect(r.tiles[tile]).toEqual({ owner: null, traffic: 0, hasRoad: false })
            }
          }
        }
      }
    }
  })

  it("slotDoesNotMutateTest: 凍結した入力を書き換えず、同じ入力から同じ結果を返す", () => {
    const units = placed([6, 4], [1, 4], [4, 4], [5, 4])
    expect(solve("grid2x4_square4", units, go("A1", [5]), go("B1", [6]))).toEqual(
      solve("grid2x4_square4", units, go("A1", [5]), go("B1", [6])),
    )
  })
})

describe("core/resolver: resolveEndOfTurn（D-12）", () => {
  const config = createRuleConfig()
  const playing = { turn: 1, status: "Playing", winner: "NoWinner" } as const

  it("endOfTurnAdvancesTest: 上限前なら次のターンの予約へ進み、行動済みを消す", () => {
    expect(resolveEndOfTurn(config, playing)).toEqual({
      turn: 2, phase: "Plotting", slot: 0, status: "Playing", winner: "NoWinner", actedThisTurn: [],
    })
  })

  it("endOfTurnTimeUpTest: 10ターン目の終わりは、勝敗を出さず時間切れで止まる", () => {
    expect(resolveEndOfTurn(config, { ...playing, turn: 9 })).toMatchObject({ turn: 10, status: "Playing" })
    expect(resolveEndOfTurn(config, { ...playing, turn: 10 })).toEqual({
      turn: 10, phase: "GameOver", slot: 0, status: "Finished", winner: "TimeUp", actedThisTurn: [],
    })
    expect(resolveEndOfTurn(createRuleConfig({ maxTurns: 3 }), { ...playing, turn: 3 }).winner).toBe("TimeUp")
  })

  it("endOfTurnRejectsFinishedTest: 決着済みなら拒否する（P-11）", () => {
    expect(() => resolveEndOfTurn(config, { turn: 4, status: "Finished", winner: "WinnerA" })).toThrow(GameFinishedError)
  })
})

function eventsOfKindOf<E extends { readonly kind: string }>(events: readonly E[], kind: E["kind"]): readonly E[] {
  return events.filter((event) => event.kind === kind)
}
