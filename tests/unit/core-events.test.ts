import { describe, expect, expectTypeOf, it } from "vitest"
import {
  CONFLICT_OUTCOMES,
  CONFLICT_TYPES,
  DEFEAT_CAUSES,
  GAME_EVENT_KINDS,
  MOVE_KIND_TAGS,
  createEmptySlotSummary,
  eventsOfKind,
} from "../../src/core/events.ts"
import type {
  CapitalCapturedEvent,
  CommandSkippedEvent,
  ConflictResolvedEvent,
  GameEvent,
  GameFinishedEvent,
  MeleeResolvedEvent,
  MoveResolvedEvent,
  RoadBuiltEvent,
  SlotResolvedEvent,
  SlotStepSummary,
  TileClaimedEvent,
  TrafficIncrementedEvent,
  TurnEndedEvent,
  UnitDefeatedEvent,
} from "../../src/core/events.ts"
import { getBoardPreset } from "../../src/core/map-graph.ts"
import { SKIP_REASONS } from "../../src/core/types.ts"
import type { TileState, UnitState } from "../../src/core/types.ts"
import { coreTypesSource } from "./helpers/formal-source.ts"

// どの種類のイベントも1つずつ用意する。型が合わなければ typecheck で落ちる。
const samples = {
  CommandSkipped: {
    kind: "CommandSkipped", seq: 0, turn: 1, slot: 1, player: "A", unitId: "A0", reason: "EnemyOnWaypoint", path: [2, 3],
  } satisfies CommandSkippedEvent,
  ConflictResolved: {
    kind: "ConflictResolved", seq: 1, turn: 1, slot: 1, conflictType: "HeadOn", unitIds: ["A1", "B1"], targetTile: 3,
    outcome: "BothPushedBack", winnerUnitId: null, damageDealt: { A0: 0, A1: 2, B0: 0, B1: 2 }, blockedByUnitId: null,
  } satisfies ConflictResolvedEvent,
  MeleeResolved: {
    kind: "MeleeResolved", seq: 2, turn: 1, slot: 1, attackerId: "A0", defenderId: "B0", targetTile: 4,
    attackerDamageDealt: 2, defenderCounterDamage: 2, attackerDied: false, defenderDied: false, attackerEntered: false,
    isSecondCombatD13: false,
  } satisfies MeleeResolvedEvent,
  MoveResolved: {
    kind: "MoveResolved", seq: 3, turn: 1, slot: 1, unitId: "A0", owner: "A", from: 1, path: [2, 3], to: 3,
    kindTag: "Uncontested",
  } satisfies MoveResolvedEvent,
  TrafficIncremented: {
    kind: "TrafficIncremented", seq: 4, turn: 1, slot: 1, tileId: 2, newTraffic: 1, causedByUnitId: "A0",
  } satisfies TrafficIncrementedEvent,
  RoadBuilt: { kind: "RoadBuilt", seq: 5, turn: 1, slot: 2, tileId: 2, newTraffic: 2 } satisfies RoadBuiltEvent,
  TileClaimed: {
    kind: "TileClaimed", seq: 6, turn: 1, slot: 1, tileId: 3, previousOwner: null, newOwner: "A", captured: false,
  } satisfies TileClaimedEvent,
  UnitDefeated: {
    kind: "UnitDefeated", seq: 7, turn: 1, slot: 1, unitId: "B0", owner: "B", atTile: 4, cause: "MeleeFirstStrike",
  } satisfies UnitDefeatedEvent,
  CapitalCaptured: {
    kind: "CapitalCaptured", seq: 8, turn: 1, slot: 1, tileId: 5, capitalOf: "B", capturedBy: "A",
  } satisfies CapitalCapturedEvent,
  SlotResolved: {
    kind: "SlotResolved", seq: 9, turn: 1, slot: 1,
    summary: createEmptySlotSummary({ units: {} as never, tiles: {}, actedThisTurn: [] }),
  } satisfies SlotResolvedEvent,
  TurnEnded: { kind: "TurnEnded", seq: 10, turn: 1, nextTurn: 2, timedOut: false } satisfies TurnEndedEvent,
  GameFinished: {
    kind: "GameFinished", seq: 11, turn: 10, slot: 0, winner: "TimeUp", territoryCounts: { A: 3, B: 3 },
  } satisfies GameFinishedEvent,
} as const

/** 全 kind を網羅しなければ typecheck で落ちる。 */
function kindLabel(event: GameEvent): string {
  switch (event.kind) {
    case "CommandSkipped":
    case "ConflictResolved":
    case "MeleeResolved":
    case "MoveResolved":
    case "TrafficIncremented":
    case "RoadBuilt":
    case "TileClaimed":
    case "UnitDefeated":
    case "CapitalCaptured":
    case "SlotResolved":
    case "TurnEnded":
    case "GameFinished":
      return event.kind
    default: {
      const unreachable: never = event
      return unreachable
    }
  }
}

describe("core/events: イベントの網羅", () => {
  it("eventKindsAreExhaustiveTest: GAME_EVENT_KINDS は指示書 3.4 の12種で、サンプルと1対1に対応する", () => {
    expect([...GAME_EVENT_KINDS].sort()).toEqual(Object.keys(samples).sort())
    expect(GAME_EVENT_KINDS).toHaveLength(12)
    expect(new Set(GAME_EVENT_KINDS).size).toBe(12)
    expectTypeOf<GameEvent["kind"]>().toEqualTypeOf<(typeof GAME_EVENT_KINDS)[number]>()
  })

  it("eventUnionIsDiscriminatedTest: kind で絞り込め、全 kind を switch で網羅できる", () => {
    for (const sample of Object.values(samples)) {
      const event: GameEvent = sample
      expect(kindLabel(event)).toBe(sample.kind)
    }
  })

  it("everyEventHasOrderingFieldsTest: すべてのイベントが seq と turn を持つ（どの順にを復元できる）", () => {
    for (const sample of Object.values(samples)) {
      expect(Number.isInteger(sample.seq)).toBe(true)
      expect(Number.isInteger(sample.turn)).toBe(true)
    }
  })

  it("eventsArePlainDataTest: イベントは JSON で往復でき、演出用の関数や参照を持たない", () => {
    for (const sample of Object.values(samples)) {
      expect(JSON.parse(JSON.stringify(sample))).toEqual(sample)
    }
  })

  it("eventEnumConstantsTest: 衝突種別・結果・移動種別・撃破原因の列挙が指示書どおり", () => {
    expect([...CONFLICT_TYPES]).toEqual(["SameDestination", "HeadOn"])
    expect([...CONFLICT_OUTCOMES]).toEqual(["BothPushedBack", "SoleSurvivorEntered", "SoleSurvivorBlockedByD11", "MutualKill"])
    expect([...MOVE_KIND_TAGS]).toEqual(["Uncontested", "DependentVacated"])
    expect([...DEFEAT_CAUSES]).toEqual(["Conflict", "MeleeFirstStrike", "MeleeCounter"])
  })

  it("skippedEventUsesSkipReasonTest: 失効イベントの理由は F1 の SkipReason と同じ型", () => {
    expectTypeOf<CommandSkippedEvent["reason"]>().toEqualTypeOf<(typeof SKIP_REASONS)[number]>()
  })
})

describe("core/events: eventsOfKind", () => {
  it("eventsOfKindFiltersAndNarrowsTest: 指定した kind のイベントだけを、元の順序のまま型を絞って返す", () => {
    const events: readonly GameEvent[] = [samples.MoveResolved, samples.TileClaimed, { ...samples.MoveResolved, seq: 12, unitId: "A1" }]
    const moves = eventsOfKind(events, "MoveResolved")
    expectTypeOf(moves).toEqualTypeOf<readonly MoveResolvedEvent[]>()
    expect(moves.map((e) => e.unitId)).toEqual(["A0", "A1"])
    expect(eventsOfKind(events, "RoadBuilt")).toEqual([])
  })
})

describe("core/events: SlotStepSummary", () => {
  const preset = getBoardPreset("linear7")
  const units: Record<string, UnitState> = {
    A0: { id: "A0", owner: "A", pos: 1, hp: 4 },
    A1: { id: "A1", owner: "A", pos: 2, hp: 4 },
    B0: { id: "B0", owner: "B", pos: 5, hp: 4 },
    B1: { id: "B1", owner: "B", pos: 4, hp: 2 },
  }
  const tiles: Record<number, TileState> = {}
  for (const id of preset.graph.tileIds) {
    tiles[id] = { owner: preset.initialOwners.get(id) ?? null, traffic: id === 3 ? 1 : 0, hasRoad: false }
  }
  const input = { units: units as never, tiles, actedThisTurn: ["A0"] as const }

  it("summaryFieldsMatchFormalTest: SlotStepSummary のフィールド名は core_types.qnt の SlotOutcomeSummary と同じ（T03 の照合用）", () => {
    const source = coreTypesSource()
    const block = /type SlotOutcomeSummary = \{([\s\S]*?)\n\s*\}/.exec(source)?.[1] ?? ""
    const formalFields = [...block.matchAll(/^\s*(\w+):/gm)].map((m) => m[1])
    expect(formalFields.length).toBeGreaterThan(10)
    expect(Object.keys(createEmptySlotSummary(input)).sort()).toEqual([...formalFields].sort())
  })

  it("emptySummaryIsNotASlotTest: 枠の解決ではないステップの要約は slot=0 で、集合とカウントは空・0", () => {
    const summary: SlotStepSummary = createEmptySlotSummary(input)
    expect(summary.slot).toBe(0)
    expect(summary.lastCommands).toEqual({ A: { type: "NoCommand" }, B: { type: "NoCommand" } })
    expect(summary.skippedCommands).toEqual([])
    expect(summary.sameDestConflicts).toEqual([])
    expect(summary.headOnConflicts).toEqual([])
    expect(summary.mutualKills).toEqual([])
    expect(summary.dependentMovesSucceeded).toEqual([])
    expect(summary.dependentMovesFailedToMelee).toEqual([])
    expect(summary.settledMoves).toEqual([])
    expect(summary.meleeCount).toBe(0)
    expect(summary.d11BlockedCount).toBe(0)
    expect(summary.d13SecondCombatOccurred).toBe(false)
  })

  it("emptySummaryCopiesPreSlotStateTest: 解決前の部隊・領有・通行回数・行動済みを写し取る", () => {
    const summary = createEmptySlotSummary(input)
    expect(summary.lastPreSlotUnits).toEqual(units)
    expect(summary.lastPreSlotOwners[1]).toBe("A")
    expect(summary.lastPreSlotOwners[3]).toBeNull()
    expect(summary.lastPreSlotOwners[5]).toBe("B")
    expect(summary.lastPreSlotTraffic[3]).toBe(1)
    expect(summary.lastPreSlotTraffic[2]).toBe(0)
    expect(summary.lastPreSlotActed).toEqual(["A0"])
    expect(Object.keys(summary.lastPreSlotOwners)).toHaveLength(7)
  })

  it("emptySummaryIsDeterministicAndDetachedTest: 同じ入力から同じ要約が得られ、入力の配列を共有しない", () => {
    const acted: ("A0" | "B0")[] = ["A0"]
    const first = createEmptySlotSummary({ ...input, actedThisTurn: acted })
    const second = createEmptySlotSummary({ ...input, actedThisTurn: acted })
    expect(first).toEqual(second)
    acted.push("B0")
    expect(first.lastPreSlotActed).toEqual(["A0"])
  })
})
