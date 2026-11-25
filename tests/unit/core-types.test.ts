import { describe, expect, expectTypeOf, it } from "vitest"
import {
  BOARD_IDS,
  OFF_BOARD,
  PLAYER_IDS,
  PLOT_REJECTION_REASONS,
  SKIP_REASONS,
  UNIT_IDS,
  otherPlayer,
  playerOf,
} from "../../src/core/types.ts"
import type {
  BoardId,
  GameState,
  GameStatus,
  LayoutCoord,
  Phase,
  PlayerId,
  PlotRejectionReason,
  SkipReason,
  SlotCommand,
  TileState,
  TurnPlot,
  UnitId,
  UnitState,
  Winner,
} from "../../src/core/types.ts"
import { coreTypesSource, f1Source, parseIntVal, parseVariantNames } from "./helpers/formal-source.ts"

describe("core/types: F1形式モデルとの整合", () => {
  it("skipReasonsMatchFormalTest: SkipReason は core_types.qnt と同じ6種を同じ順で持つ", () => {
    expect([...SKIP_REASONS]).toEqual(parseVariantNames(coreTypesSource(), "SkipReason"))
    expect(SKIP_REASONS).toHaveLength(6)
  })

  it("offBoardMatchesFormalTest: OFF_BOARD は f1_rules の OFF_BOARD（-1）と一致する", () => {
    expect(OFF_BOARD).toBe(parseIntVal(f1Source(), "OFF_BOARD"))
    expect(OFF_BOARD).toBe(-1)
  })

  it("playerAndUnitIdsMatchFormalTest: 勢力と部隊の識別子は f1_rules と一致する", () => {
    expect([...PLAYER_IDS]).toEqual(["A", "B"])
    expect([...UNIT_IDS]).toEqual(["A0", "A1", "B0", "B1"])
    const source = f1Source()
    expect(source).toContain('PLAYERS: Set[PlayerId] = Set("A", "B")')
    expect(source).toContain('UNIT_IDS: Set[UnitId] = Set("A0", "A1", "B0", "B1")')
  })

  it("phaseStatusWinnerMatchFormalTest: Phase / GameStatus / Winner の列挙子が core_types.qnt と一致する", () => {
    const source = coreTypesSource()
    expect(parseVariantNames(source, "Phase")).toEqual(["Plotting", "ResolvingSlot", "EndingTurn", "GameOver"])
    expect(parseVariantNames(source, "GameStatus")).toEqual(["Playing", "Finished"])
    expect(parseVariantNames(source, "Winner")).toEqual(["NoWinner", "WinnerA", "WinnerB", "Draw", "TimeUp"])
  })
})

describe("core/types: 補助関数", () => {
  it("playerOfTest: 部隊IDから所有勢力が決まる", () => {
    expect(playerOf("A0")).toBe("A")
    expect(playerOf("A1")).toBe("A")
    expect(playerOf("B0")).toBe("B")
    expect(playerOf("B1")).toBe("B")
  })

  it("otherPlayerTest: 相手勢力を返す", () => {
    expect(otherPlayer("A")).toBe("B")
    expect(otherPlayer("B")).toBe("A")
  })
})

describe("core/types: 理由コードと盤面IDの網羅", () => {
  it("plotRejectionReasonsAreExhaustiveTest: PlotRejectionReason は指示書の11種で重複がない", () => {
    expect([...PLOT_REJECTION_REASONS].sort()).toEqual(
      [
        "DuplicateUnitInTurn",
        "GameFinished",
        "ImpassableTerrain",
        "InvalidPathLength",
        "InvalidTileId",
        "NonAdjacentStep",
        "NotOwnUnit",
        "RoundTripPath",
        "UnitDead",
        "WrongPhase",
        "WrongSlotCount",
      ].sort(),
    )
    expect(new Set(PLOT_REJECTION_REASONS).size).toBe(PLOT_REJECTION_REASONS.length)
  })

  it("boardIdsAreExhaustiveTest: BoardId は6盤面で重複がない", () => {
    expect([...BOARD_IDS]).toEqual([
      "linear7",
      "grid2x4_square4",
      "grid2x4_hex",
      "grid3x3_square4",
      "grid3x3_hex",
      "cross5",
    ])
  })
})

describe("core/types: 型の形（コンパイル時）", () => {
  it("typeShapesTest: 指示書 3.1 の型が期待どおりの形を持つ", () => {
    expectTypeOf<PlayerId>().toEqualTypeOf<"A" | "B">()
    expectTypeOf<UnitId>().toEqualTypeOf<"A0" | "A1" | "B0" | "B1">()
    expectTypeOf<Phase>().toEqualTypeOf<"Plotting" | "ResolvingSlot" | "EndingTurn" | "GameOver">()
    expectTypeOf<GameStatus>().toEqualTypeOf<"Playing" | "Finished">()
    expectTypeOf<Winner>().toEqualTypeOf<"NoWinner" | "WinnerA" | "WinnerB" | "Draw" | "TimeUp">()
    expectTypeOf<SkipReason>().toEqualTypeOf<(typeof SKIP_REASONS)[number]>()
    expectTypeOf<PlotRejectionReason>().toEqualTypeOf<(typeof PLOT_REJECTION_REASONS)[number]>()
    expectTypeOf<BoardId>().toEqualTypeOf<(typeof BOARD_IDS)[number]>()
    expectTypeOf<UnitState>().toEqualTypeOf<{
      readonly id: UnitId
      readonly owner: PlayerId
      readonly pos: number
      readonly hp: number
    }>()
    expectTypeOf<TileState>().toEqualTypeOf<{
      readonly owner: PlayerId | null
      readonly traffic: number
      readonly hasRoad: boolean
    }>()
    expectTypeOf<SlotCommand>().toEqualTypeOf<
      { readonly type: "NoCommand" } | { readonly type: "Move"; readonly unitId: UnitId; readonly path: readonly number[] }
    >()
    expectTypeOf<TurnPlot>().toEqualTypeOf<Readonly<Record<PlayerId, readonly SlotCommand[]>>>()
    expectTypeOf<LayoutCoord["kind"]>().toEqualTypeOf<"square4" | "hex">()
    expectTypeOf<GameState["status"]>().toEqualTypeOf<GameStatus>()
  })

  it("gameStateIsImmutableShapeTest: GameState は F1 の状態変数（補助変数を除く）に対応する", () => {
    const keys: (keyof GameState)[] = ["turn", "phase", "slot", "status", "winner", "units", "tiles", "plots", "actedThisTurn"]
    expectTypeOf<keyof GameState>().toEqualTypeOf<(typeof keys)[number]>()
  })
})
