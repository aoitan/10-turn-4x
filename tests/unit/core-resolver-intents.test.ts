// resolver の Phase 1（collectSlotIntents）と Phase 2（classifyMoveConflicts）。
import { describe, expect, it } from "vitest"
import { getBoardPreset } from "../../src/core/map-graph.ts"
import { classifyMoveConflicts, collectSlotIntents } from "../../src/core/resolver.ts"
import type { SlotBoardState } from "../../src/core/resolver.ts"
import { SKIP_REASONS } from "../../src/core/types.ts"
import type { BoardId, MoveIntent, SkipReason, SlotCommand, UnitId, UnitState } from "../../src/core/types.ts"
import { GONE, NO, contextOf, deepFreeze, go, initialUnitsOf, placed, tilesFor } from "./helpers/core-fixtures.ts"

type Units = Record<UnitId, UnitState>
const boardOf = (boardId: BoardId, units: Units, actedThisTurn: readonly UnitId[] = []): SlotBoardState => ({
  units,
  tiles: tilesFor(getBoardPreset(boardId), units),
  actedThisTurn,
})
const collect = (boardId: BoardId, units: Units, a: SlotCommand, b: SlotCommand = NO, acted: readonly UnitId[] = []) =>
  collectSlotIntents(contextOf(boardId), boardOf(boardId, units, acted), { A: a, B: b })
const reasons = (boardId: BoardId, units: Units, a: SlotCommand, b: SlotCommand = NO, acted: readonly UnitId[] = []) =>
  collect(boardId, units, a, b, acted).skipped.map((s) => [s.unitId, s.reason])
const classify = (boardId: BoardId, units: Units, a: SlotCommand, b: SlotCommand) => {
  const board = boardOf(boardId, units)
  const { intents } = collectSlotIntents(contextOf(boardId), board, { A: a, B: b })
  return Object.fromEntries(classifyMoveConflicts(board, intents).map((c) => [c.intent.unitId, c.kind]))
}

const initial = initialUnitsOf(getBoardPreset("linear7"))

describe("core/resolver Phase 1: collectSlotIntents", () => {
  it("collectBuildsIntentTest: 有効な予約から、出発元・経路・到着マスを持つ意図を作る", () => {
    const result = collect("linear7", initial, go("A0", [2, 3]), go("B1", [3]))
    expect(result.intents).toEqual([
      { unitId: "A0", owner: "A", start: 1, path: [2, 3], dst: 3 },
      { unitId: "B1", owner: "B", start: 4, path: [3], dst: 3 },
    ])
    expect(result.skipped).toEqual([])
    expect(result.commanded).toEqual(["A0", "B1"])
  })

  it("collectNoCommandTest: NoCommand は意図も失効も作らない", () => {
    expect(collect("linear7", initial, NO, NO)).toEqual({ intents: [], skipped: [], commanded: [] })
  })

  it("collectNotOwnUnitTest: 相手の部隊への予約は失効し、行動済みにも数えない", () => {
    const result = collect("linear7", initial, go("B1", [3]))
    expect(result.skipped).toEqual([{ player: "A", unitId: "B1", reason: "NotOwnUnit", path: [3] }])
    expect(result.intents).toEqual([])
    expect(result.commanded).toEqual([])
  })

  it("collectUnitDeadTest: 消滅した部隊の予約は失効し、行動済みに数える（D-02）", () => {
    const result = collect("linear7", placed(GONE, [2, 4], [5, 4], [4, 4]), go("A0", [2]))
    expect(result.skipped).toEqual([{ player: "A", unitId: "A0", reason: "UnitDead", path: [2] }])
    expect(result.commanded).toEqual(["A0"])
  })

  it("collectAlreadyActedTest: 行動済みの部隊の予約は失効する（P-02）", () => {
    expect(reasons("linear7", initial, go("A1", [3]), NO, ["A1"])).toEqual([["A1", "AlreadyActed"]])
  })

  it("collectInvalidPathTest: 検証を通らない経路も、枠の解決で失効する（#6、P-10）", () => {
    for (const path of [[3, 2], [4], [], [3, 4, 5], [42]]) {
      expect(reasons("linear7", initial, go("A1", path)), path.join(",")).toEqual([["A1", "InvalidPath"]])
    }
    expect(reasons("linear7", initial, go("A0", [0]))).toEqual([["A0", "InvalidPath"]])
  })

  it("collectFriendAtDestinationTest: 到着マスに味方がいれば失効する。失効しても行動は使う（D-01）", () => {
    const result = collect("linear7", initial, go("A0", [2]))
    expect(result.skipped).toEqual([{ player: "A", unitId: "A0", reason: "FriendAtDestination", path: [2] }])
    expect(result.commanded).toEqual(["A0"])
  })

  it("collectFriendOnWaypointTest: 途中マスの味方は通過できる（#4）", () => {
    expect(reasons("linear7", initial, go("A0", [2, 3]))).toEqual([])
  })

  it("collectEnemyOnWaypointTest: 枠開始時に途中マスへ敵がいれば、その敵が同じ枠で退いても失効する（#4）", () => {
    const units = placed([2, 4], GONE, [5, 2], [3, 4])
    const result = collect("linear7", units, go("A0", [3, 4]), go("B1", [4]))
    expect(result.skipped.map((s) => [s.unitId, s.reason])).toEqual([["A0", "EnemyOnWaypoint"]])
    expect(result.intents.map((i) => i.unitId)).toEqual(["B1"])
  })

  it("collectEnemyAtDestinationIsValidTest: 到着マスの敵は失効の理由にならない（#2・#3）", () => {
    expect(reasons("linear7", placed(GONE, [2, 4], GONE, [3, 4]), go("A1", [3]))).toEqual([])
  })

  it("collectDeadUnitsDoNotBlockTest: 消滅した部隊は到着も通過も妨げない", () => {
    // 位置が盤上に残っている不整合な値でも、HP0 なら数えない。
    const units = placed([1, 4], [3, 0], GONE, [2, 0])
    expect(reasons("linear7", units, go("A0", [2, 3]))).toEqual([])
  })

  it("collectReasonOrderTest: 判定順は F1 の skipReasons と同じで、理由は常に1つ", () => {
    // 後の理由をすべて同時に満たす状況から、先の条件を1つずつ外していく。
    const at = (units: Units, command: SlotCommand, acted: readonly UnitId[]) =>
      collect("linear7", units, command, NO, acted).skipped.map((s) => s.reason)
    const order: SkipReason[][] = [
      // 相手の部隊・消滅・行動済み・経路不正
      at(placed([1, 4], [2, 4], GONE, GONE), go("B0", []), ["B0"]),
      at(placed(GONE, [2, 4], [5, 4], [4, 4]), go("A0", []), ["A0"]),
      at(initial, go("A0", []), ["A0"]),
      at(initial, go("A0", [3]), []),
      // 到着マスに味方、途中マスに敵
      at(placed([1, 4], [3, 4], [2, 4], GONE), go("A0", [2, 3]), []),
      at(placed([1, 4], GONE, [2, 4], GONE), go("A0", [2, 3]), []),
    ]
    expect(order).toEqual(SKIP_REASONS.map((r) => [r]))
  })

  it("collectIgnoresKeyOrderTest: 予約と部隊表のキー順を変えても結果は同じ（P-08）", () => {
    const board = boardOf("linear7", initial)
    const reversed: SlotBoardState = {
      ...board,
      units: Object.fromEntries(Object.entries(initial).reverse()) as Units,
    }
    const a = go("A0", [2])
    const b = go("B1", [3])
    expect(collectSlotIntents(contextOf("linear7"), reversed, { B: b, A: a })).toEqual(
      collectSlotIntents(contextOf("linear7"), board, { A: a, B: b }),
    )
  })

  it("collectDoesNotMutateTest: 入力を書き換えない", () => {
    const board = deepFreeze(boardOf("linear7", placed([1, 4], [2, 4], [5, 4], [4, 4])))
    const commands = deepFreeze({ A: go("A0", [2, 3]), B: go("B0", [4]) })
    expect(() => collectSlotIntents(contextOf("linear7"), board, commands)).not.toThrow()
  })
})

describe("core/resolver Phase 2: classifyMoveConflicts", () => {
  it("classifySameDestinationTest: 敵同士の到着マスの一致は SameDestinationConflict", () => {
    expect(classify("linear7", initial, go("A1", [3]), go("B1", [3]))).toEqual({
      A1: "SameDestinationConflict",
      B1: "SameDestinationConflict",
    })
  })

  it("classifySwapTest: 位置の交換は HeadOnConflict（#1）", () => {
    const units = placed(GONE, [2, 4], GONE, [3, 4])
    expect(classify("linear7", units, go("A1", [3]), go("B1", [2]))).toEqual({ A1: "HeadOnConflict", B1: "HeadOnConflict" })
  })

  it("classifyReverseEdgeTest: 同じ辺の逆向き通行は HeadOnConflict（#1）", () => {
    expect(classify("linear7", placed([2, 4], GONE, GONE, [4, 4]), go("A0", [3, 4]), go("B1", [3]))).toEqual({
      A0: "HeadOnConflict",
      B1: "HeadOnConflict",
    })
    expect(classify("linear7", placed([2, 4], GONE, [5, 4], GONE), go("A0", [3, 4]), go("B0", [4, 3]))).toEqual({
      A0: "HeadOnConflict",
      B0: "HeadOnConflict",
    })
  })

  it("classifySwapByDifferentRoutesTest: 別の経路での位置交換も HeadOnConflict（#1）", () => {
    const units = placed([1, 4], GONE, [6, 4], GONE)
    expect(classify("grid2x4_square4", units, go("A0", [2, 6]), go("B0", [5, 1]))).toEqual({
      A0: "HeadOnConflict",
      B0: "HeadOnConflict",
    })
  })

  it("classifyCrossingAtMidTileTest: 途中マスを共有するだけの交差は競合しない（#1）", () => {
    const units = placed([1, 4], GONE, [4, 4], GONE)
    expect(classify("cross5", units, go("A0", [0, 2]), go("B0", [0, 3]))).toEqual({
      A0: "UncontestedMove",
      B0: "UncontestedMove",
    })
  })

  it("classifySameDirectionEdgeTest: 同じ辺を同じ向きに通るだけなら競合しない（#1）", () => {
    // 予約からは作れない（#4で失効する）ので、意図を直接与える。どちらも辺3-4を3→4の向きに通る。
    const board = boardOf("linear7", placed([2, 4], GONE, [3, 4], GONE))
    const intents: MoveIntent[] = [
      { unitId: "A0", owner: "A", start: 2, path: [3, 4], dst: 4 },
      { unitId: "B0", owner: "B", start: 3, path: [4, 5], dst: 5 },
    ]
    expect(classifyMoveConflicts(board, intents).map((c) => c.kind)).toEqual(["UncontestedMove", "UncontestedMove"])
  })

  it("classifySameDestinationPrecedesHeadOnTest: 到着マスの一致は正面すれ違いより優先する", () => {
    // 2・3・4が互いに隣り合う三角形で、辺2-4を逆向きに通って3に着く意図を直接与える。
    const board = boardOf("linear7", placed([2, 4], GONE, [4, 4], GONE))
    const intents: MoveIntent[] = [
      { unitId: "A0", owner: "A", start: 2, path: [4, 3], dst: 3 },
      { unitId: "B0", owner: "B", start: 4, path: [2, 3], dst: 3 },
    ]
    expect(classifyMoveConflicts(board, intents).map((c) => c.kind)).toEqual([
      "SameDestinationConflict",
      "SameDestinationConflict",
    ])
  })

  it("classifyDependentTest: 枠開始時に動く敵がいるマスへの移動は DependentMove（#3）", () => {
    const units = placed(GONE, [2, 4], GONE, [3, 4])
    expect(classify("linear7", units, go("A1", [3]), go("B1", [4]))).toEqual({ A1: "DependentMove", B1: "UncontestedMove" })
  })

  it("classifyMeleeTest: 動かない敵がいるマスへの移動は MeleeAttack（#2）", () => {
    expect(classify("linear7", placed(GONE, [2, 4], GONE, [3, 4]), go("A1", [3]), NO)).toEqual({ A1: "MeleeAttack" })
  })

  it("classifySkippedEnemyIsMeleeTest: 失効した敵は動かない敵として扱う（#4→#1）", () => {
    expect(classify("linear7", placed(GONE, [3, 4], [5, 4], [4, 4]), go("A1", [4]), go("B1", [5]))).toEqual({
      A1: "MeleeAttack",
    })
    // 途中マスの敵で失効した A0 は、B1 との位置交換の競合に参加しない。
    expect(classify("linear7", placed([2, 4], GONE, GONE, [3, 4]), go("A0", [3, 4]), go("B1", [2]))).toEqual({
      B1: "MeleeAttack",
    })
  })

  it("classifyUncontestedTest: 空きマスへの移動は UncontestedMove", () => {
    expect(classify("linear7", initial, go("A1", [3]), NO)).toEqual({ A1: "UncontestedMove" })
  })

  it("classifyFoesTest: 競合の相手を foes に持つ", () => {
    const board = boardOf("linear7", initial)
    const { intents } = collectSlotIntents(contextOf("linear7"), board, { A: go("A1", [3]), B: go("B1", [3]) })
    expect(classifyMoveConflicts(board, intents).map((c) => c.foes)).toEqual([["B1"], ["A1"]])
  })

  it("classifyIgnoresIntentOrderTest: 意図の配列順を入れ替えても分類は同じ（P-08）", () => {
    const board = boardOf("linear7", placed([1, 4], [2, 4], [3, 4], [4, 4]))
    const { intents } = collectSlotIntents(contextOf("linear7"), board, { A: go("A0", [2, 3]), B: go("B1", [3, 2]) })
    expect(intents.length).toBeGreaterThan(0)
    expect(classifyMoveConflicts(board, [...intents].reverse())).toEqual(classifyMoveConflicts(board, intents))
  })
})
