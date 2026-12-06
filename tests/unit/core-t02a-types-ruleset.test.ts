import { describe, expect, it } from "vitest"
import { M3_RULE_CONFIG } from "../../src/core/ruleset.ts"
import { BOARD_IDS, COMMAND_REJECTION_REASONS, OFF_BOARD, PLAYER_IDS, UNIT_IDS, otherPlayer, playerOf } from "../../src/core/types.ts"
import { GAME_EVENT_KINDS, eventsOfKind, isEventOfKind } from "../../src/core/events.ts"
import type { GameEvent } from "../../src/core/events.ts"
import { createM3RuleConfig } from "./helpers/m3-config.ts"

describe("core/types (v0.3)", () => {
  it("識別子・盤面ID・OFF_BOARD が仕様どおり", () => {
    expect([...PLAYER_IDS]).toEqual(["A", "B"])
    expect([...UNIT_IDS]).toEqual(["A0", "A1", "B0", "B1"])
    expect([...BOARD_IDS]).toEqual(["grid2x4_hex", "grid3x3_hex", "grid4x5_hex", "grid6x6_hex", "grid7x7_hex"])
    expect(OFF_BOARD).toBe(-1)
    expect(playerOf("B1")).toBe("B")
    expect(otherPlayer("A")).toBe("B")
  })
  it("拒否理由は重複せず、再訪問拒否を含む", () => {
    expect(new Set(COMMAND_REJECTION_REASONS).size).toBe(COMMAND_REJECTION_REASONS.length)
    expect(COMMAND_REJECTION_REASONS).toContain("RevisitInSameTurn")
  })
})

describe("core/ruleset (v0.3)", () => {
  it("既定値は形式モデルの定数と一致し凍結されている", () => {
    expect(M3_RULE_CONFIG).toMatchObject({ initialHp: 4, attackPower: 2, slotsPerTurn: 2, moveLimit: 2, maxTurns: 10, roadThreshold: 2, seaPassable: false, offBoardTileId: -1 })
    expect(Object.isFrozen(createM3RuleConfig())).toBe(true)
  })
  it("上書きできる", () => {
    expect(createM3RuleConfig({ moveLimit: 3, seaPassable: true }).moveLimit).toBe(3)
  })
  it.each(["initialHp", "attackPower", "slotsPerTurn", "moveLimit", "maxTurns", "roadThreshold"] as const)("%s は0を拒否", (key) => {
    expect(() => createM3RuleConfig({ [key]: 0 })).toThrow(RangeError)
  })
  it("offBoardTileId は負でなければならない", () => {
    expect(() => createM3RuleConfig({ offBoardTileId: 0 })).toThrow(RangeError)
  })
})

describe("core/events (v0.3)", () => {
  const events: GameEvent[] = [
    { kind: "UnitStepped", seq: 0, turn: 1, unitId: "A0", owner: "A", from: 3, to: 6, newTraffic: 1 },
    { kind: "PlayerTurnEnded", seq: 1, turn: 1, player: "A" },
  ]
  it("kind 一覧と型ガード", () => {
    expect(GAME_EVENT_KINDS).toHaveLength(21)
    expect(isEventOfKind(events[0], "UnitStepped")).toBe(true)
    expect(eventsOfKind(events, "PlayerTurnEnded")).toHaveLength(1)
  })
})
