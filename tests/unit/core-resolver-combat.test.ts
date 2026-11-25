// resolver の Phase 3（applyMovementAndCombat）。配置と期待値は形式モデルの run テストに合わせる。
import { describe, expect, it } from "vitest"
import { eventsOfKind } from "../../src/core/events.ts"
import type { GameEvent } from "../../src/core/events.ts"
import { getBoardPreset } from "../../src/core/map-graph.ts"
import { applyMovementAndCombat, classifyMoveConflicts, collectSlotIntents } from "../../src/core/resolver.ts"
import type { ClassifiedMove, CombatResult } from "../../src/core/resolver.ts"
import { DEFAULT_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import type { BoardId, SlotCommand, UnitId, UnitState } from "../../src/core/types.ts"
import { UNIT_IDS } from "../../src/core/types.ts"
import type { At } from "./helpers/core-fixtures.ts"
import { GONE, NO, contextOf, deadUnit, deepFreeze, go, placed, tilesFor, unitAt } from "./helpers/core-fixtures.ts"

type Units = Record<UnitId, UnitState>

function fight(
  boardId: BoardId,
  units: Units,
  a: SlotCommand,
  b: SlotCommand = NO,
  config: RuleConfig = DEFAULT_RULE_CONFIG,
): CombatResult {
  const context = contextOf(boardId, config)
  const board = deepFreeze({ units, tiles: tilesFor(getBoardPreset(boardId), units), actedThisTurn: [] })
  const { intents } = collectSlotIntents(context, board, { A: a, B: b })
  return applyMovementAndCombat(context, board, deepFreeze([...classifyMoveConflicts(board, intents)]))
}

const entered = (r: CombatResult): UnitId[] => r.entered.map((m) => m.unitId)
// 通し番号を振る前のイベントを、kind で絞って読む。
const ofKind = <K extends GameEvent["kind"]>(r: CombatResult, kind: K) =>
  eventsOfKind(r.events as readonly GameEvent[], kind)
const kinds = (r: CombatResult): string[] => r.events.map((e) => e.kind)

describe("core/resolver Phase 3: 同着競合", () => {
  it("sameDestPushbackTest: 双方生存なら同時ダメージを受けて元のマスに残る（#7）", () => {
    const r = fight("linear7", placed([1, 4], [2, 4], [5, 4], [4, 4]), go("A1", [3]), go("B1", [3]))
    expect(r.units).toEqual(placed([1, 4], [2, 2], [5, 4], [4, 2]))
    expect(r.entered).toEqual([])
    expect(r.meleeCount).toBe(0)
    expect(r.events).toEqual([
      {
        kind: "ConflictResolved",
        conflictType: "SameDestination",
        unitIds: ["A1", "B1"],
        targetTile: 3,
        outcome: "BothPushedBack",
        winnerUnitId: null,
        damageDealt: { A0: 0, A1: 2, B0: 0, B1: 2 },
        blockedByUnitId: null,
      },
    ])
  })

  it("sameDestSoleSurvivorEntersTest: 1体だけ生き残れば進入する", () => {
    const r = fight("linear7", placed(GONE, [2, 4], GONE, [4, 2]), go("A1", [3]), go("B1", [3]))
    expect(r.units.A1).toEqual(unitAt("A1", 3, 2))
    expect(r.units.B1).toEqual(deadUnit("B1"))
    expect(entered(r)).toEqual(["A1"])
    expect(r.mutualKills).toEqual([])
    expect(ofKind(r, "ConflictResolved")[0]).toMatchObject({ outcome: "SoleSurvivorEntered", winnerUnitId: "A1" })
    expect(ofKind(r, "UnitDefeated")).toEqual([
      { kind: "UnitDefeated", unitId: "B1", owner: "B", atTile: 4, cause: "Conflict" },
    ])
  })

  it("sameDestSoleSurvivorMirroredTest: B側が生き残る場合も同じ（P-08）", () => {
    const r = fight("linear7", placed(GONE, [2, 2], GONE, [4, 4]), go("A1", [3]), go("B1", [3]))
    expect(r.units.A1).toEqual(deadUnit("A1"))
    expect(r.units.B1).toEqual(unitAt("B1", 3, 2))
    expect(ofKind(r, "ConflictResolved")[0]).toMatchObject({ outcome: "SoleSurvivorEntered", winnerUnitId: "B1" })
  })

  it("sameDestMutualKillTest: 相打ちでは双方が消滅し、誰も進入しない（P-09）", () => {
    const r = fight("linear7", placed(GONE, [2, 2], GONE, [4, 2]), go("A1", [3]), go("B1", [3]))
    expect(r.units.A1).toEqual(deadUnit("A1"))
    expect(r.units.B1).toEqual(deadUnit("B1"))
    expect(r.mutualKills).toEqual(["A1", "B1"])
    expect(r.entered).toEqual([])
    expect(ofKind(r, "ConflictResolved")[0]).toMatchObject({ outcome: "MutualKill", winnerUnitId: null })
    expect(ofKind(r, "UnitDefeated").map((e) => [e.unitId, e.atTile, e.cause])).toEqual([
      ["A1", 2, "Conflict"],
      ["B1", 4, "Conflict"],
    ])
  })

  it("conflictDamageDealtTest: damageDealt は、与えた側の部隊IDごとに相手のHPを実際に減らした量（過剰分は数えない）", () => {
    const config = createRuleConfig({ attackPower: 3 })
    const r = fight("linear7", placed(GONE, [2, 4], GONE, [4, 2]), go("A1", [3]), go("B1", [3]), config)
    // A1 は残HP2の B1 から2、B1 は残HP4の A1 から3を減らす。
    expect(ofKind(r, "ConflictResolved")[0].damageDealt).toEqual({ A0: 0, A1: 2, B0: 0, B1: 3 })
    expect(r.units.A1).toEqual(unitAt("A1", 3, 1))
  })
})

describe("core/resolver Phase 3: 正面すれ違い（#1）", () => {
  it("headOnPushbackTest: 双方生存なら元のマスに残る", () => {
    const r = fight("linear7", placed([2, 4], GONE, GONE, [4, 4]), go("A0", [3, 4]), go("B1", [3]))
    expect(r.units.A0).toEqual(unitAt("A0", 2, 2))
    expect(r.units.B1).toEqual(unitAt("B1", 4, 2))
    expect(r.entered).toEqual([])
    expect(ofKind(r, "ConflictResolved")[0]).toMatchObject({
      conflictType: "HeadOn",
      unitIds: ["A0", "B1"],
      outcome: "BothPushedBack",
    })
  })

  it("headOnSoleSurvivorEntersTest: 1体だけ生き残れば、その行き先へ進入する", () => {
    const r = fight("linear7", placed(GONE, [2, 4], GONE, [3, 2]), go("A1", [3]), go("B1", [2]))
    expect(r.units.A1).toEqual(unitAt("A1", 3, 2))
    expect(r.units.B1).toEqual(deadUnit("B1"))
    expect(ofKind(r, "ConflictResolved")[0]).toMatchObject({ targetTile: 3, winnerUnitId: "A1" })
  })

  it("headOnTargetTileTest: すれ違いの targetTile は、勝者がいれば勝者の行き先、いなければ unitIds の先頭の行き先", () => {
    const won = fight("linear7", placed(GONE, [2, 2], GONE, [3, 4]), go("A1", [3]), go("B1", [2]))
    expect(ofKind(won, "ConflictResolved")[0]).toMatchObject({ winnerUnitId: "B1", targetTile: 2 })
    const pushed = fight("linear7", placed(GONE, [2, 4], GONE, [3, 4]), go("A1", [3]), go("B1", [2]))
    expect(ofKind(pushed, "ConflictResolved")[0]).toMatchObject({ winnerUnitId: null, targetTile: 3 })
  })

  it("headOnMutualKillTest: 相打ちでは双方が消滅する（P-09）", () => {
    const r = fight("linear7", placed([2, 2], GONE, [4, 2], GONE), go("A0", [3, 4]), go("B0", [3, 2]))
    expect(r.mutualKills).toEqual(["A0", "B0"])
    expect(r.units).toEqual(placed(GONE, GONE, GONE, GONE))
  })
})

describe("core/resolver Phase 3: D-11", () => {
  it("d11WinnerStaysTest: 勝者の行き先に第三の部隊が残っていれば、勝者は出発元に残り、第三の部隊とは戦わない", () => {
    const r = fight("linear7", placed([1, 4], [2, 4], [3, 4], [4, 2]), go("A0", [2, 3]), go("B1", [3, 2]))
    expect(r.units).toEqual({
      A0: unitAt("A0", 1, 2),
      A1: unitAt("A1", 2, 4),
      B0: unitAt("B0", 3, 4),
      B1: deadUnit("B1"),
    })
    expect(r.d11Blocked).toEqual(["A0"])
    expect(r.entered).toEqual([])
    expect(r.meleeCount).toBe(0)
    expect(ofKind(r, "ConflictResolved")[0]).toMatchObject({
      outcome: "SoleSurvivorBlockedByD11",
      winnerUnitId: "A0",
      targetTile: 3,
      blockedByUnitId: "B0",
    })
  })

  it("d11MirroredTest: B側が勝つ場合も同じ（P-08）", () => {
    const r = fight("linear7", placed([1, 2], [2, 4], [3, 4], [4, 4]), go("A0", [2, 3]), go("B1", [3, 2]))
    expect(r.units.B1).toEqual(unitAt("B1", 4, 2))
    expect(r.units.A0).toEqual(deadUnit("A0"))
    expect(r.d11Blocked).toEqual(["B1"])
    expect(ofKind(r, "ConflictResolved")[0]).toMatchObject({ winnerUnitId: "B1", targetTile: 2, blockedByUnitId: "A1" })
  })

  it("d11NotWhenBothSurviveTest: 双方生存なら通常の押し戻し", () => {
    const r = fight("linear7", placed([1, 4], [2, 4], [3, 4], [4, 4]), go("A0", [2, 3]), go("B1", [3, 2]))
    expect(r.d11Blocked).toEqual([])
    expect(ofKind(r, "ConflictResolved")[0]).toMatchObject({ outcome: "BothPushedBack", blockedByUnitId: null })
  })
})

describe("core/resolver Phase 3: 近接（#2）", () => {
  it("meleeCounterTest: 防衛側が生き残れば反撃し、攻撃側は元のマスに残る", () => {
    const r = fight("linear7", placed(GONE, [2, 4], GONE, [3, 4]), go("A1", [3]))
    expect(r.units.A1).toEqual(unitAt("A1", 2, 2))
    expect(r.units.B1).toEqual(unitAt("B1", 3, 2))
    expect(r.meleeCount).toBe(1)
    expect(r.entered).toEqual([])
    expect(r.events).toEqual([
      {
        kind: "MeleeResolved",
        attackerId: "A1",
        defenderId: "B1",
        targetTile: 3,
        attackerDamageDealt: 2,
        defenderCounterDamage: 2,
        attackerDied: false,
        defenderDied: false,
        attackerEntered: false,
        isSecondCombatD13: false,
      },
    ])
  })

  it("meleeKillEntersTest: 先制で撃破すれば反撃を受けずに進入する", () => {
    const r = fight("linear7", placed(GONE, [2, 2], GONE, [3, 2]), go("A1", [3]))
    expect(r.units.A1).toEqual(unitAt("A1", 3, 2))
    expect(r.units.B1).toEqual(deadUnit("B1"))
    expect(entered(r)).toEqual(["A1"])
    expect(ofKind(r, "MeleeResolved")[0]).toMatchObject({
      attackerDamageDealt: 2,
      defenderCounterDamage: 0,
      defenderDied: true,
      attackerEntered: true,
    })
    expect(ofKind(r, "UnitDefeated")).toEqual([
      { kind: "UnitDefeated", unitId: "B1", owner: "B", atTile: 3, cause: "MeleeFirstStrike" },
    ])
    // 戦闘を伴う進入は MeleeResolved だけで表し、MoveResolved は出さない。
    expect(ofKind(r, "MoveResolved")).toEqual([])
  })

  it("meleeAttackerDiesTest: 反撃で攻撃側が消滅することがある", () => {
    const r = fight("linear7", placed(GONE, [2, 2], GONE, [3, 4]), go("A1", [3]))
    expect(r.units.A1).toEqual(deadUnit("A1"))
    expect(r.units.B1).toEqual(unitAt("B1", 3, 2))
    expect(r.entered).toEqual([])
    expect(ofKind(r, "UnitDefeated")).toEqual([
      { kind: "UnitDefeated", unitId: "A1", owner: "A", atTile: 2, cause: "MeleeCounter" },
    ])
  })

  it("meleeDamageIsActualTest: 近接のダメージも、HPを実際に減らした量で記録する", () => {
    const config = createRuleConfig({ attackPower: 3 })
    const kill = fight("linear7", placed(GONE, [2, 4], GONE, [3, 2]), go("A1", [3]), NO, config)
    expect(ofKind(kill, "MeleeResolved")[0]).toMatchObject({ attackerDamageDealt: 2, defenderCounterDamage: 0 })
    const counter = fight("linear7", placed(GONE, [2, 2], GONE, [3, 4]), go("A1", [3]), NO, config)
    expect(ofKind(counter, "MeleeResolved")[0]).toMatchObject({ attackerDamageDealt: 3, defenderCounterDamage: 2 })
  })

  it("meleeTwoStepFailureTest: 2マス先の敵を倒せなければ出発元に戻る（#7）", () => {
    const r = fight("linear7", placed(GONE, [2, 4], GONE, [4, 4]), go("A1", [3, 4]))
    expect(r.units.A1).toEqual(unitAt("A1", 2, 2))
    expect(r.entered).toEqual([])
  })

  it("meleeAgainstSkippedEnemyTest: 失効した敵への攻撃は近接になる（#4→#1）", () => {
    const r = fight("linear7", placed([2, 4], GONE, GONE, [3, 4]), go("A0", [3, 4]), go("B1", [2]))
    expect(r.meleeCount).toBe(1)
    expect(r.units.A0).toEqual(unitAt("A0", 2, 2))
    expect(r.units.B1).toEqual(unitAt("B1", 3, 2))
    expect(kinds(r)).toEqual(["MeleeResolved"])
  })

  it("meleeSimultaneousTest: 双方が別々の待機部隊を同時に攻撃する", () => {
    const r = fight("linear7", placed([1, 4], [3, 4], [2, 4], [4, 4]), go("A1", [4]), go("B0", [1]))
    expect(r.meleeCount).toBe(2)
    expect(r.units).toEqual(placed([1, 2], [3, 2], [2, 2], [4, 2]))
  })
})

describe("core/resolver Phase 3: 移動と空くマスへの進入（#3・D-13）", () => {
  it("uncontestedMoveTest: 空きマスへ進入する", () => {
    const r = fight("linear7", placed([1, 4], [2, 4], [5, 4], [4, 4]), go("A0", [2, 3]))
    expect(r.units.A0).toEqual(unitAt("A0", 3, 4))
    expect(r.entered).toEqual([{ unitId: "A0", owner: "A", start: 1, path: [2, 3], dst: 3 }])
    expect(r.events).toEqual([
      { kind: "MoveResolved", unitId: "A0", owner: "A", from: 1, path: [2, 3], to: 3, kindTag: "Uncontested" },
    ])
  })

  it("dependentEntersVacatedTest: 敵が実際に退けば通常の進入になる", () => {
    const r = fight("linear7", placed(GONE, [2, 4], GONE, [3, 4]), go("A1", [3]), go("B1", [4]))
    expect(r.units.A1).toEqual(unitAt("A1", 3, 4))
    expect(r.units.B1).toEqual(unitAt("B1", 4, 4))
    expect(r.dependentSucceeded).toEqual(["A1"])
    expect(r.dependentFailed).toEqual([])
    expect(ofKind(r, "MoveResolved").map((e) => [e.unitId, e.kindTag])).toEqual([
      ["B1", "Uncontested"],
      ["A1", "DependentVacated"],
    ])
  })

  it("dependentMirroredTest: B側が追う場合も同じ（P-08）", () => {
    const r = fight("linear7", placed([3, 4], GONE, [4, 4], GONE), go("A0", [2]), go("B0", [3]))
    expect(r.units.B0).toEqual(unitAt("B0", 3, 4))
    expect(r.dependentSucceeded).toEqual(["B0"])
  })

  it("dependentAfterLeaderKillsTest: 相手が待機部隊を撃破して出て行った場合も進入する", () => {
    const r = fight("grid2x4_square4", placed([6, 2], [1, 4], [4, 4], [5, 4]), go("A1", [5]), go("B1", [6]))
    expect(r.units.A0).toEqual(deadUnit("A0"))
    expect(r.units.B1).toEqual(unitAt("B1", 6, 4))
    expect(r.units.A1).toEqual(unitAt("A1", 5, 4))
    expect(r.dependentSucceeded).toEqual(["A1"])
    expect(r.secondCombat).toBe(false)
  })

  it("dependentAfterLeaderDiesTest: 相手が反撃で消滅した場合も、通常の進入になる", () => {
    const r = fight("grid2x4_square4", placed([6, 4], [1, 4], [4, 4], [5, 2]), go("A1", [5]), go("B1", [6]))
    expect(r.units.B1).toEqual(deadUnit("B1"))
    expect(r.units.A1).toEqual(unitAt("A1", 5, 4))
    expect(r.dependentSucceeded).toEqual(["A1"])
    expect(r.dependentFailed).toEqual([])
  })

  it("d13SecondCombatTest: 空かなかったマスでは、第1戦闘後の残HPに対して近接を解決する", () => {
    const r = fight("grid2x4_square4", placed([6, 4], [1, 4], [4, 4], [5, 4]), go("A1", [5]), go("B1", [6]))
    expect(r.units.A0).toEqual(unitAt("A0", 6, 2))
    expect(r.units.B1).toEqual(deadUnit("B1"))
    expect(r.units.A1).toEqual(unitAt("A1", 5, 4))
    expect(r.dependentFailed).toEqual(["A1"])
    expect(r.dependentSucceeded).toEqual([])
    expect(r.secondCombat).toBe(true)
    expect(r.meleeCount).toBe(2)
    expect(ofKind(r, "MeleeResolved").map((e) => [e.attackerId, e.defenderId, e.isSecondCombatD13])).toEqual([
      ["B1", "A0", false],
      ["A1", "B1", true],
    ])
  })

  it("d13MirroredTest: 勢力を入れ替えても同じ（P-08）", () => {
    const r = fight("grid2x4_square4", placed([3, 4], [2, 4], [1, 4], [6, 4]), go("A1", [1]), go("B1", [2]))
    expect(r.units.B0).toEqual(unitAt("B0", 1, 2))
    expect(r.units.A1).toEqual(deadUnit("A1"))
    expect(r.units.B1).toEqual(unitAt("B1", 2, 4))
    expect(r.dependentFailed).toEqual(["B1"])
    expect(r.secondCombat).toBe(true)
  })

  it("d13FollowerFailsToKillTest: 残HPでも倒せなければ、反撃を受けて元のマスに残る（#7）", () => {
    // 攻撃力1。B1 は A0 の反撃でHP3、続く A1 の攻撃でHP2、A1 は反撃でHP3。
    const r = fight(
      "grid2x4_square4",
      placed([6, 4], [1, 4], [4, 4], [5, 4]),
      go("A1", [5]),
      go("B1", [6]),
      createRuleConfig({ attackPower: 1 }),
    )
    expect(r.units).toEqual(placed([6, 3], [1, 3], [4, 4], [5, 2]))
    expect(r.entered).toEqual([])
    expect(r.dependentFailed).toEqual(["A1"])
    expect(r.secondCombat).toBe(true)
  })
})

describe("core/resolver Phase 3: 不変条件と順序", () => {
  it("p01SelfAssertTest: 生存部隊が同じマスに重なる結果になったら例外にする", () => {
    const context = contextOf("linear7")
    const units = placed([3, 4], GONE, [3, 4], GONE)
    const board = { units, tiles: tilesFor(context.board, units), actedThisTurn: [] }
    expect(() => applyMovementAndCombat(context, board, [])).toThrow(/P-01/)
  })

  it("p01DeadUnitsDoNotCountTest: 消滅した部隊同士が盤外で重なるのは違反ではない", () => {
    expect(() => fight("linear7", placed(GONE, GONE, GONE, GONE), NO)).not.toThrow()
  })

  it("deadUnitsAreNormalizedTest: 消滅した部隊は HP0・盤外にそろえる", () => {
    const r = fight("linear7", placed([1, 4], [2, 0], GONE, [4, 4]), NO)
    expect(r.units.A1).toEqual(deadUnit("A1"))
  })

  it("classifiedOrderDoesNotMatterTest: 分類結果の配列順を入れ替えても、結果もイベントも同じ（P-08）", () => {
    const context = contextOf("grid2x4_square4")
    const cases: [At, At, At, At, SlotCommand, SlotCommand][] = [
      [[6, 4], [1, 4], [4, 4], [5, 4], go("A1", [5]), go("B1", [6])],
      [[1, 4], [2, 2], [4, 4], [5, 4], go("A1", [6]), go("B1", [6])],
      [[1, 4], [3, 4], [6, 2], [4, 4], go("A0", [2, 6]), go("B0", [5, 1])],
    ]
    for (const [a0, a1, b0, b1, a, b] of cases) {
      const units = placed(a0, a1, b0, b1)
      const board = { units, tiles: tilesFor(context.board, units), actedThisTurn: [] }
      const { intents } = collectSlotIntents(context, board, { A: a, B: b })
      const classified: readonly ClassifiedMove[] = classifyMoveConflicts(board, intents)
      expect(classified).toHaveLength(2)
      expect(applyMovementAndCombat(context, board, [...classified].reverse())).toEqual(
        applyMovementAndCombat(context, board, classified),
      )
    }
  })

  it("unitKeysAreStableTest: 部隊表は常に UNIT_IDS の順に4部隊を持つ", () => {
    const r = fight("linear7", placed([1, 4], [2, 4], [5, 4], [4, 4]), go("A1", [3]))
    expect(Object.keys(r.units)).toEqual([...UNIT_IDS])
  })
})
