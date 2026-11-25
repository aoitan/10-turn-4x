import { describe, expect, expectTypeOf, it } from "vitest"
import { buildCustomGraph, getBoardPreset } from "../../src/core/map-graph.ts"
import { createRuleConfig } from "../../src/core/ruleset.ts"
import { BOARD_IDS, PLOT_REJECTION_REASONS } from "../../src/core/types.ts"
import type { BoardId, PlotRejectionReason, SlotCommand, TileId } from "../../src/core/types.ts"
import { findPathRejection, isValidPath, validatePlotCommand, validateTurnPlot } from "../../src/core/validation.ts"
import type { PlotValidation } from "../../src/core/validation.ts"
import { GONE, NO, contextOf, deepFreeze, go, initialUnitsOf, placed, plottingState } from "./helpers/core-fixtures.ts"
import { f1Source, parseFormalRoutes } from "./helpers/formal-source.ts"

const stateOn = (boardId: BoardId) => plottingState(contextOf(boardId), initialUnitsOf(getBoardPreset(boardId)))
const line = stateOn("linear7")
const reasonOf = (result: PlotValidation): PlotRejectionReason | null => (result.ok ? null : result.reason)

/** 盤外を含む長さ0〜3の経路をすべて並べる。 */
function allPaths(tileIds: readonly TileId[]): TileId[][] {
  const ids = [...tileIds, -1, tileIds.length]
  const one = ids.map((a) => [a])
  const two = one.flatMap((p) => ids.map((b) => [...p, b]))
  const three = two.flatMap((p) => ids.map((c) => [...p, c]))
  return [[], ...one, ...two, ...three]
}

describe("core/validation: 経路の形（#6、P-10、D-01）", () => {
  it("routesMatchFormalTest: 有効な経路の集合が、形式モデルの経路表と3盤面で一致する", () => {
    for (const [boardId, name] of [
      ["linear7", "LINE7"],
      ["grid2x4_square4", "BOARD_2X4"],
      ["cross5", "CROSS"],
    ] as const) {
      const context = contextOf(boardId)
      const { graph } = context.board
      const derived = graph.tileIds
        .filter((start) => graph.isPassable(start, context.config))
        .flatMap((start) =>
          allPaths(graph.tileIds)
            .filter((path) => isValidPath(context, start, path))
            .map((path) => `${start}:${path.join(",")}`),
        )
      const formal = parseFormalRoutes(f1Source(), name).map((r) => `${r.start}:${r.path.join(",")}`)
      expect(formal.length).toBeGreaterThan(0)
      expect(derived.sort()).toEqual(formal.sort())
    }
  })

  it("pathRejectionReasonsTest: 経路の拒否理由を、長さ・存在・隣接・地形・往復の順で決める", () => {
    const context = contextOf("linear7")
    const reason = (start: TileId, path: readonly TileId[]) => findPathRejection(context, start, path)
    expect(reason(1, [2])).toBeNull()
    expect(reason(1, [2, 3])).toBeNull()
    expect(reason(1, [])).toBe("InvalidPathLength")
    expect(reason(1, [2, 3, 4])).toBe("InvalidPathLength")
    expect(reason(1, [99])).toBe("InvalidTileId")
    expect(reason(1, [2, 1.5])).toBe("InvalidTileId")
    expect(reason(1, [-1])).toBe("InvalidTileId")
    expect(reason(2, [4])).toBe("NonAdjacentStep")
    expect(reason(2, [3, 5])).toBe("NonAdjacentStep")
    expect(reason(2, [2])).toBe("NonAdjacentStep")
    expect(reason(1, [0])).toBe("ImpassableTerrain")
    expect(reason(2, [1, 0])).toBe("ImpassableTerrain")
    expect(reason(2, [3, 2])).toBe("RoundTripPath")
  })

  it("pathThroughMountainTest: 山は到着も通過もできない", () => {
    const context = contextOf("grid3x3_square4")
    expect(findPathRejection(context, 3, [0])).toBe("ImpassableTerrain")
    expect(findPathRejection(context, 3, [0, 1])).toBe("ImpassableTerrain")
  })

  it("pathOverSeaWhenUnlockedTest: 海解禁の設定では海を通れる。山は通れないまま", () => {
    const context = contextOf("grid3x3_square4", createRuleConfig({ seaPassable: true }))
    expect(findPathRejection(context, 2, [1])).toBeNull()
    expect(findPathRejection(context, 2, [1, 4])).toBeNull()
    expect(findPathRejection(context, 2, [1, 0])).toBe("ImpassableTerrain")
  })

  it("pathLengthFollowsConfigTest: 経路長の上限は設定に従い、途中で出発元へ戻る経路も往復として拒否する", () => {
    const ring = buildCustomGraph({ terrain: ["Land", "Land", "Land"], edges: [[0, 1], [1, 2], [0, 2]] })
    const board = { ...getBoardPreset("linear7"), graph: ring }
    expect(findPathRejection(contextOf(board, createRuleConfig({ maxMoveSteps: 1 })), 0, [1, 2])).toBe("InvalidPathLength")
    const long = contextOf(board, createRuleConfig({ maxMoveSteps: 3 }))
    expect(findPathRejection(long, 0, [1, 2, 1])).toBeNull()
    expect(findPathRejection(long, 0, [1, 2, 0])).toBe("RoundTripPath")
    expect(findPathRejection(long, 0, [1, 0, 2])).toBe("RoundTripPath")
  })

  it("hexAdjacencyIsUsedTest: ヘクスだけで隣接する斜めの移動は、ヘクス盤面でだけ通る", () => {
    const hexOnly = getBoardPreset("grid2x4_hex").graph.edges.filter(
      ([a, b]) => !getBoardPreset("grid2x4_square4").graph.isAdjacent(a, b),
    )
    const land = hexOnly.find(([a, b]) => [a, b].every((t) => getBoardPreset("grid2x4_hex").graph.getTerrain(t) === "Land"))
    expect(land).toBeDefined()
    const [a, b] = land as readonly [TileId, TileId]
    expect(findPathRejection(contextOf("grid2x4_hex"), a, [b])).toBeNull()
    expect(findPathRejection(contextOf("grid2x4_square4"), a, [b])).toBe("NonAdjacentStep")
  })
})

describe("core/validation: validatePlotCommand", () => {
  it("commandAcceptsNoCommandTest: NoCommand は常に通る", () => {
    expect(validatePlotCommand(line, "A", NO)).toEqual({ ok: true })
  })

  it("commandAcceptsValidMoveTest: 1マス・2マスの有効な移動を受け付ける", () => {
    expect(validatePlotCommand(line, "A", go("A1", [3]))).toEqual({ ok: true })
    expect(validatePlotCommand(line, "A", go("A0", [2, 3]))).toEqual({ ok: true })
    expect(validatePlotCommand(line, "B", go("B1", [3, 2]))).toEqual({ ok: true })
  })

  it("commandRejectsEnemyUnitTest: 相手の部隊と、存在しない部隊は NotOwnUnit", () => {
    expect(reasonOf(validatePlotCommand(line, "A", go("B1", [3])))).toBe("NotOwnUnit")
    expect(reasonOf(validatePlotCommand(line, "A", go("A9" as never, [3])))).toBe("NotOwnUnit")
    expect(reasonOf(validatePlotCommand(line, "A", go("toString" as never, [3])))).toBe("NotOwnUnit")
  })

  it("commandRejectsDeadUnitTest: 消滅した部隊は UnitDead", () => {
    const state = plottingState(contextOf("linear7"), placed([1, 4], GONE, [5, 4], [4, 4]))
    expect(reasonOf(validatePlotCommand(state, "A", go("A1", [3])))).toBe("UnitDead")
  })

  it("commandRejectsBadPathTest: 経路の不備を理由つきで拒否する（#6、P-10）", () => {
    expect(reasonOf(validatePlotCommand(line, "A", go("A1", [3, 2])))).toBe("RoundTripPath")
    expect(reasonOf(validatePlotCommand(line, "A", go("A0", [0])))).toBe("ImpassableTerrain")
    expect(reasonOf(validatePlotCommand(line, "A", go("A1", [4])))).toBe("NonAdjacentStep")
    expect(reasonOf(validatePlotCommand(line, "A", go("A0", [2, 3, 4])))).toBe("InvalidPathLength")
    expect(reasonOf(validatePlotCommand(line, "A", go("A0", [])))).toBe("InvalidPathLength")
    expect(reasonOf(validatePlotCommand(line, "A", go("A0", [42])))).toBe("InvalidTileId")
  })

  it("commandReasonOrderTest: 所有・生存・経路の順に判定する", () => {
    const state = plottingState(contextOf("linear7"), placed([1, 4], GONE, GONE, [4, 4]))
    expect(reasonOf(validatePlotCommand(state, "A", go("B0", [])))).toBe("NotOwnUnit")
    expect(reasonOf(validatePlotCommand(state, "A", go("A1", [])))).toBe("UnitDead")
  })

  it("commandIgnoresUnitPositionsTest: 味方・敵の位置は予約時に見ない（D-02）", () => {
    // 到着マスに味方（2）、途中マスに敵（4）、到着マスに敵（3→4）。いずれも枠の解決時に判定する。
    expect(validatePlotCommand(line, "A", go("A0", [2]))).toEqual({ ok: true })
    const blocked = plottingState(contextOf("linear7"), placed([2, 4], [1, 4], [5, 4], [3, 4]))
    expect(validatePlotCommand(blocked, "A", go("A0", [3, 4]))).toEqual({ ok: true })
    expect(validatePlotCommand(blocked, "A", go("A0", [3]))).toEqual({ ok: true })
  })

  it("commandDetailTest: 拒否には事実を書いた detail がつく", () => {
    const result = validatePlotCommand(line, "A", go("A1", [3, 2]))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.detail).toContain("A1")
  })
})

describe("core/validation: validateTurnPlot", () => {
  it("turnPlotAcceptsTest: 2枠の有効な予約を受け付ける", () => {
    expect(validateTurnPlot(line, "A", [go("A1", [3]), go("A0", [2])])).toEqual({ ok: true })
    expect(validateTurnPlot(line, "A", [NO, NO])).toEqual({ ok: true })
  })

  it("turnPlotRejectsFinishedTest: 決着済みなら GameFinished（P-11）", () => {
    const finished = { ...line, status: "Finished", phase: "GameOver", winner: "TimeUp" } as const
    expect(reasonOf(validateTurnPlot(finished, "A", [NO, NO]))).toBe("GameFinished")
  })

  it("turnPlotRejectsWrongPhaseTest: 予約フェーズでなければ WrongPhase", () => {
    for (const phase of ["ResolvingSlot", "EndingTurn"] as const) {
      expect(reasonOf(validateTurnPlot({ ...line, phase }, "A", [NO, NO]))).toBe("WrongPhase")
    }
  })

  it("turnPlotRejectsWrongSlotCountTest: 枠数が設定と違えば WrongSlotCount", () => {
    expect(reasonOf(validateTurnPlot(line, "A", [NO]))).toBe("WrongSlotCount")
    expect(reasonOf(validateTurnPlot(line, "A", [NO, NO, NO]))).toBe("WrongSlotCount")
    expect(reasonOf(validateTurnPlot(line, "A", []))).toBe("WrongSlotCount")
    const three = plottingState(contextOf("linear7", createRuleConfig({ slotsPerTurn: 3 })), line.units)
    expect(validateTurnPlot(three, "A", [NO, NO, NO])).toEqual({ ok: true })
    expect(reasonOf(validateTurnPlot(three, "A", [NO, NO]))).toBe("WrongSlotCount")
  })

  it("turnPlotRejectsDuplicateUnitTest: 同じ部隊を2枠に予約できない（P-02）", () => {
    expect(reasonOf(validateTurnPlot(line, "A", [go("A1", [3]), go("A1", [3])]))).toBe("DuplicateUnitInTurn")
    expect(reasonOf(validateTurnPlot(line, "A", [go("A1", [3]), go("A1", [1])]))).toBe("DuplicateUnitInTurn")
  })

  it("turnPlotRejectsAnyBadCommandTest: どの枠の不備も拒否し、detail に枠番号を含める", () => {
    const first = validateTurnPlot(line, "A", [go("A1", [3, 2]), NO])
    const second = validateTurnPlot(line, "A", [NO, go("A0", [0])])
    expect(reasonOf(first)).toBe("RoundTripPath")
    expect(reasonOf(second)).toBe("ImpassableTerrain")
    if (!first.ok) expect(first.detail).toContain("枠1")
    if (!second.ok) expect(second.detail).toContain("枠2")
  })

  it("turnPlotReasonOrderTest: 決着・フェーズ・枠数・重複・各コマンドの順に判定する", () => {
    const finished = { ...line, status: "Finished", phase: "GameOver" } as const
    const dup: SlotCommand[] = [go("A1", []), go("A1", [])]
    expect(reasonOf(validateTurnPlot(finished, "A", [NO]))).toBe("GameFinished")
    expect(reasonOf(validateTurnPlot({ ...line, phase: "EndingTurn" }, "A", [NO]))).toBe("WrongPhase")
    expect(reasonOf(validateTurnPlot(line, "A", [go("A1", []), go("A1", []), NO]))).toBe("WrongSlotCount")
    expect(reasonOf(validateTurnPlot(line, "A", dup))).toBe("DuplicateUnitInTurn")
  })

  it("turnPlotUsesInitialPositionsTest: 全プリセットの初期配置で、予約できる経路が両勢力にある", () => {
    for (const boardId of BOARD_IDS) {
      const state = stateOn(boardId)
      for (const [player, unitId] of [["A", "A0"], ["A", "A1"], ["B", "B0"], ["B", "B1"]] as const) {
        const { graph } = state.context.board
        const accepted = allPaths(graph.tileIds).filter((p) => validateTurnPlot(state, player, [go(unitId, p), NO]).ok)
        expect(accepted.length, `${boardId} ${unitId}`).toBeGreaterThan(0)
      }
    }
  })

  it("validationReachesEveryReasonTest: 11種の拒否理由がすべて実際に返る", () => {
    const dead = plottingState(contextOf("linear7"), placed([1, 4], GONE, [5, 4], [4, 4]))
    const seen = [
      validateTurnPlot({ ...line, status: "Finished" }, "A", [NO, NO]),
      validateTurnPlot({ ...line, phase: "EndingTurn" }, "A", [NO, NO]),
      validateTurnPlot(line, "A", [NO]),
      validateTurnPlot(line, "A", [go("A1", [3]), go("A1", [3])]),
      validateTurnPlot(line, "A", [go("B1", [3]), NO]),
      validateTurnPlot(dead, "A", [go("A1", [3]), NO]),
      validateTurnPlot(line, "A", [go("A1", []), NO]),
      validateTurnPlot(line, "A", [go("A1", [4]), NO]),
      validateTurnPlot(line, "A", [go("A0", [0]), NO]),
      validateTurnPlot(line, "A", [go("A1", [3, 2]), NO]),
      validateTurnPlot(line, "A", [go("A1", [42]), NO]),
    ].map(reasonOf)
    expect(seen).toEqual([...PLOT_REJECTION_REASONS])
  })

  it("validationDoesNotMutateTest: 状態も予約も書き換えない", () => {
    const state = deepFreeze(plottingState({ ...contextOf("linear7") }, placed([1, 4], [2, 4], [5, 4], [4, 4])))
    const plot = deepFreeze([go("A1", [3]), go("A0", [2])])
    expect(validateTurnPlot(state, "A", plot)).toEqual({ ok: true })
  })

  it("validationResultTypeTest: 拒否の理由は PlotRejectionReason に限る", () => {
    expectTypeOf<Extract<PlotValidation, { ok: false }>["reason"]>().toEqualTypeOf<PlotRejectionReason>()
  })
})
