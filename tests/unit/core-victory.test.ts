import { describe, expect, it } from "vitest"
import {
  GameFinishedError,
  assertNotFinished,
  countTerritory,
  evaluateCapitalVictory,
  evaluateTimeUpVictory,
  isFinished,
} from "../../src/core/victory.ts"
import { getBoardPreset } from "../../src/core/map-graph.ts"
import type { GameState, PlayerId, TileId, TileState } from "../../src/core/types.ts"
import { f1Source } from "./helpers/formal-source.ts"

const tilesOf = (owners: Readonly<Record<TileId, PlayerId | null>>): Record<TileId, TileState> =>
  Object.fromEntries(Object.entries(owners).map(([id, owner]) => [Number(id), { owner, traffic: 0, hasRoad: false }]))

const stateWith = (overrides: Partial<GameState>): GameState => ({
  turn: 1,
  phase: "Plotting",
  slot: 0,
  status: "Playing",
  winner: "NoWinner",
  units: {} as GameState["units"],
  tiles: {},
  plots: { A: [], B: [] },
  actedThisTurn: [],
  ...overrides,
})

describe("core/victory: evaluateCapitalVictory（首都陥落）", () => {
  // linear7: A首都=1、B首都=5。
  const capitals = getBoardPreset("linear7").capitals
  const initial = { 0: null, 1: "A", 2: "A", 3: null, 4: "B", 5: "B", 6: null } as const

  it("capitalNoWinnerAtStartTest: 初期配置では決着しない", () => {
    expect(evaluateCapitalVictory(tilesOf(initial), capitals)).toBe("NoWinner")
  })

  it("capitalWinnerATest: Bの首都をAが領有したらAの勝ち", () => {
    expect(evaluateCapitalVictory(tilesOf({ ...initial, 5: "A" }), capitals)).toBe("WinnerA")
  })

  it("capitalWinnerBTest: Aの首都をBが領有したらBの勝ち", () => {
    expect(evaluateCapitalVictory(tilesOf({ ...initial, 1: "B" }), capitals)).toBe("WinnerB")
  })

  it("capitalSimultaneousFallIsDrawTest: 両首都が同時に陥落していれば引き分け（P-08の対称性）", () => {
    expect(evaluateCapitalVictory(tilesOf({ ...initial, 1: "B", 5: "A" }), capitals)).toBe("Draw")
  })

  it("capitalNeutralOrOwnIsNotFallenTest: 首都が領有なし（null）でも自国でも陥落ではない", () => {
    expect(evaluateCapitalVictory(tilesOf({ ...initial, 5: null }), capitals)).toBe("NoWinner")
    expect(evaluateCapitalVictory(tilesOf({ ...initial, 1: null, 5: null }), capitals)).toBe("NoWinner")
  })

  it("capitalFollowsFormalCheckSlotVictoryTest: 領有の全組合せで、F1 checkSlotVictory と同じ判定になる", () => {
    // formal: aFell = owner[capA]==B、bFell = owner[capB]==A。Draw=両方、WinnerA=bFellのみ、WinnerB=aFellのみ。
    expect(f1Source()).toContain("if (aFell and bFell) Draw")
    const owners: (PlayerId | null)[] = [null, "A", "B"]
    for (const a of owners) {
      for (const b of owners) {
        const aFell = a === "B"
        const bFell = b === "A"
        const expected = aFell && bFell ? "Draw" : bFell ? "WinnerA" : aFell ? "WinnerB" : "NoWinner"
        expect(evaluateCapitalVictory(tilesOf({ 1: a, 5: b }), capitals)).toBe(expected)
      }
    }
  })

  it("capitalDoesNotDependOnOtherTilesTest: 首都以外のタイルの領有は判定に影響しない", () => {
    expect(evaluateCapitalVictory(tilesOf({ ...initial, 3: "A", 4: "A", 2: "B" }), capitals)).toBe("NoWinner")
  })
})

describe("core/victory: evaluateTimeUpVictory（D-12）", () => {
  it("timeUpAtMaxTurnTest: Playing で turn が maxTurns に達したら Finished / TimeUp（勝敗は出さない）", () => {
    expect(evaluateTimeUpVictory(10, 10, "Playing")).toEqual({ status: "Finished", winner: "TimeUp" })
  })

  it("timeUpBeyondMaxTurnTest: maxTurns を超えていても Finished / TimeUp", () => {
    expect(evaluateTimeUpVictory(11, 10, "Playing")).toEqual({ status: "Finished", winner: "TimeUp" })
  })

  it("timeUpNotYetTest: maxTurns に達していなければ null", () => {
    expect(evaluateTimeUpVictory(9, 10, "Playing")).toBeNull()
    expect(evaluateTimeUpVictory(1, 10, "Playing")).toBeNull()
  })

  it("timeUpKeepsFinishedGameTest: 決着済みなら時間切れで上書きしない（null）", () => {
    expect(evaluateTimeUpVictory(10, 10, "Finished")).toBeNull()
  })

  it("timeUpMatchesFormalEndTurnTest: F1 EndTurn の isTimeUp = turn >= MAX_TURNS と同じ境界", () => {
    expect(f1Source()).toContain("val isTimeUp = turn >= MAX_TURNS")
    for (let turn = 1; turn <= 4; turn++) {
      expect(evaluateTimeUpVictory(turn, 3, "Playing") !== null).toBe(turn >= 3)
    }
  })
})

describe("core/victory: countTerritory", () => {
  it("countTerritoryTest: 勢力ごとの領土数を数える（領有なしは数えない）", () => {
    expect(countTerritory(tilesOf({ 0: null, 1: "A", 2: "A", 3: null, 4: "B", 5: "B", 6: null }))).toEqual({ A: 2, B: 2 })
    expect(countTerritory(tilesOf({ 0: "A", 1: "A", 2: "A", 3: "B" }))).toEqual({ A: 3, B: 1 })
  })

  it("countTerritoryEmptyTest: 領土がなければ両勢力とも 0", () => {
    expect(countTerritory({})).toEqual({ A: 0, B: 0 })
    expect(countTerritory(tilesOf({ 0: null, 1: null }))).toEqual({ A: 0, B: 0 })
  })

  it("countTerritoryOnPresetTest: 各プリセットの初期領土数は A と B で等しい", () => {
    for (const id of ["linear7", "grid2x4_square4", "grid2x4_hex", "grid3x3_square4", "grid3x3_hex"] as const) {
      const preset = getBoardPreset(id)
      const tiles = Object.fromEntries(
        [...preset.initialOwners].map(([tile, owner]) => [tile, { owner, traffic: 0, hasRoad: false }]),
      )
      const counts = countTerritory(tiles)
      expect(counts.A).toBe(counts.B)
      expect(counts.A).toBe(2)
    }
  })
})

describe("core/victory: 決着後の操作拒否（P-11）", () => {
  it("isFinishedTest: status が Finished のときだけ true", () => {
    expect(isFinished(stateWith({ status: "Playing" }))).toBe(false)
    expect(isFinished(stateWith({ status: "Finished", winner: "TimeUp", phase: "GameOver" }))).toBe(true)
  })

  it("assertNotFinishedPassesWhilePlayingTest: 進行中なら何も起きない", () => {
    expect(() => assertNotFinished(stateWith({}))).not.toThrow()
  })

  it("assertNotFinishedThrowsAfterFinishTest: 決着後は GameFinishedError を投げ、勝者と手番を持つ", () => {
    const finished = stateWith({ status: "Finished", winner: "WinnerA", phase: "GameOver", turn: 4 })
    expect(() => assertNotFinished(finished)).toThrow(GameFinishedError)
    try {
      assertNotFinished(finished)
    } catch (error) {
      expect(error).toBeInstanceOf(Error)
      expect((error as GameFinishedError).winner).toBe("WinnerA")
      expect((error as GameFinishedError).turn).toBe(4)
      expect((error as GameFinishedError).name).toBe("GameFinishedError")
    }
  })

  it("assertNotFinishedDoesNotMutateTest: 状態を書き換えない", () => {
    const finished = stateWith({ status: "Finished", winner: "TimeUp", phase: "GameOver" })
    const before = JSON.stringify(finished)
    expect(() => assertNotFinished(finished)).toThrow()
    expect(JSON.stringify(finished)).toBe(before)
  })
})
