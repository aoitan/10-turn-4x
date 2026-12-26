// M4b-T02a: 技術型・拒否理由・イベント・RuleConfig・距離2グラフの単体テスト。
import { describe, expect, it } from "vitest"
import { GAME_EVENT_KINDS } from "../../src/core/events.ts"
import type { GameEvent } from "../../src/core/events.ts"
import { BOARD_PRESETS, buildCustomGraph, buildHexGrid } from "../../src/core/map-graph.ts"
import {
  DEFAULT_RULE_CONFIG,
  M3_RULE_CONFIG,
  M4A_RULE_CONFIG,
  M4B_RULE_CONFIG,
  M5A_RULE_CONFIG,
  M5C_RULE_CONFIG,
  M8_RULE_CONFIG,
  M9_RULE_CONFIG,
  M10_RULE_CONFIG,
  M15_RULE_CONFIG,
  M16_RULE_CONFIG,
  createRuleConfig,
  getTechCost,
} from "../../src/core/ruleset.ts"
import { COMMAND_REJECTION_REASONS, SPREADABLE_TECHS, TECH_IDS } from "../../src/core/types.ts"
import type { TechId, UnitCommand, VictoryReason, VpBreakdown } from "../../src/core/types.ts"

describe("types: 技術と拒否理由", () => {
  it("TECH_IDS は4種、SPREADABLE_TECHS は Medieval を除く3種", () => {
    expect([...TECH_IDS]).toEqual(["Combat", "Navigation", "Domestic", "Medieval"])
    expect([...SPREADABLE_TECHS]).toEqual(["Combat", "Navigation", "Domestic"])
  })

  it("COMMAND_REJECTION_REASONS は重複なしの29種（M5c 込み）で、M4b の8種を含む", () => {
    expect(COMMAND_REJECTION_REASONS).toHaveLength(30)
    expect(new Set(COMMAND_REJECTION_REASONS).size).toBe(30)
    for (const reason of [
      "TechDisabled", "TechAlreadyUnlocked", "TechPrerequisiteNotMet", "InsufficientScience",
      "DefenseTechRequired", "RangedTechRequired", "MovedBeforeRangedAttack", "NotInRangedRange",
    ]) expect(COMMAND_REJECTION_REASONS).toContain(reason)
  })

  it("新 UnitCommand・ScienceVictory・VpBreakdown.techs が型として使える", () => {
    const commands: UnitCommand[] = [
      { kind: "RangedAttack", unitId: "A0", targetTile: 5 },
      { kind: "UnlockTech", tech: "Combat" satisfies TechId },
      { kind: "AdditionalResearch" },
    ]
    expect(commands.map((c) => c.kind)).toEqual(["RangedAttack", "UnlockTech", "AdditionalResearch"])
    const reason: VictoryReason = "ScienceVictory"
    const vp: VpBreakdown = { connectedTiles: 0, enclaveTiles: 0, treasury: 0, defeatedEnemies: 0, facilities: 0, science: 0, ruinsExplored: 0, techs: 0, total: 0 }
    expect([reason, vp.techs]).toEqual(["ScienceVictory", 0])
  })
})

describe("events: M4b のイベント", () => {
  it("GAME_EVENT_KINDS は21種（M5c 込み）で新4種を含む", () => {
    expect(GAME_EVENT_KINDS).toHaveLength(24)
    expect(new Set(GAME_EVENT_KINDS).size).toBe(24)
    for (const kind of ["RangedCombatResolved", "TechUnlocked", "TechSpread", "AdditionalResearchCompleted"]) {
      expect(GAME_EVENT_KINDS).toContain(kind)
    }
  })

  it("新イベントが GameEvent として組み立てられる", () => {
    const events: GameEvent[] = [
      { seq: 0, turn: 1, kind: "TechUnlocked", player: "A", tech: "Combat", cost: 6, newScience: 0, capitalDefenseGranted: true },
      { seq: 1, turn: 3, kind: "TechSpread", player: "B", tech: "Combat", firstUnlockedTurn: 1, capitalDefenseGranted: false },
      { seq: 2, turn: 3, kind: "AdditionalResearchCompleted", player: "A", cost: 4, scienceGained: 4, isFumble: false, newTreasury: 0, newScience: 4 },
    ]
    expect(events.map((e) => e.kind)).toEqual(["TechUnlocked", "TechSpread", "AdditionalResearchCompleted"])
  })
})

describe("ruleset: M4b 設定", () => {
  it("M4A_RULE_CONFIG は M4b フラグが無効で定数は仕様値", () => {
    expect(M4A_RULE_CONFIG).toMatchObject({
      techEnabled: false, defenseRequiresCombatTech: false, rangedRequiresCombatTech: false,
      domesticFacilityBonus: 0, researchFumbleRatePercent: 0, vpPerTech: 0,
      combatTechCost: 6, navigationTechCost: 6, domesticTechCost: 6, medievalTechCost: 10,
      medievalRequiredTechs: 2, techSpreadDelayTurns: 2,
      additionalResearchCost: 4, additionalResearchSuccessScience: 4, additionalResearchFumbleScience: 2,
      rangedAttackPower: 2, rangedCounterPower: 2,
    })
    expect(Object.isFrozen(M4A_RULE_CONFIG)).toBe(true)
  })

  it("M4B_RULE_CONFIG は M4a に M4b の6切替を重ねた値（T02b で有効化、M5a で DEFAULT から分離）、M3 は M4a 基準で M3 値を保つ", () => {
    expect(M4B_RULE_CONFIG).toEqual({
      ...M4A_RULE_CONFIG,
      techEnabled: true,
      defenseRequiresCombatTech: true,
      rangedRequiresCombatTech: true,
      domesticFacilityBonus: 1,
      researchFumbleRatePercent: 15,
      vpPerTech: 5,
    })
    expect(Object.isFrozen(M4B_RULE_CONFIG)).toBe(true)
    expect(M5A_RULE_CONFIG).toEqual({ ...M4B_RULE_CONFIG, fogEnabled: true })
    expect(M5C_RULE_CONFIG).toEqual({ ...M5A_RULE_CONFIG, ruinsChoiceEnabled: true })
    expect(DEFAULT_RULE_CONFIG).toBe(M16_RULE_CONFIG)
    expect(M9_RULE_CONFIG).not.toBe(M10_RULE_CONFIG)
    expect(M8_RULE_CONFIG).not.toBe(M9_RULE_CONFIG)
    expect(Object.isFrozen(DEFAULT_RULE_CONFIG)).toBe(true)
    expect(M3_RULE_CONFIG).toMatchObject({ slotsPerTurn: 2, techEnabled: false, combatTechCost: 6, vpPerScience: 0, critRatePercent: 0 })
  })

  it("getTechCost は技術ごとの費用を返し、設定の上書きに追従する", () => {
    expect(TECH_IDS.map((t) => getTechCost(M4A_RULE_CONFIG, t))).toEqual([6, 6, 6, 10])
    const cfg = createRuleConfig({ combatTechCost: 1, navigationTechCost: 2, domesticTechCost: 3, medievalTechCost: 4 })
    expect(TECH_IDS.map((t) => getTechCost(cfg, t))).toEqual([1, 2, 3, 4])
  })

  it("createRuleConfig は M4b 値を検証する", () => {
    expect(createRuleConfig({ techEnabled: true, researchFumbleRatePercent: 100, medievalRequiredTechs: 3, vpPerTech: 2 })).toMatchObject({ techEnabled: true })
    expect(() => createRuleConfig({ combatTechCost: -1 })).toThrow(RangeError)
    expect(() => createRuleConfig({ techSpreadDelayTurns: 1.5 })).toThrow(RangeError)
    expect(() => createRuleConfig({ vpPerTech: -1 })).toThrow(RangeError)
    expect(() => createRuleConfig({ medievalRequiredTechs: 4 })).toThrow(RangeError)
    expect(() => createRuleConfig({ medievalRequiredTechs: -1 })).toThrow(RangeError)
    expect(() => createRuleConfig({ rangedAttackPower: 0 })).toThrow(RangeError)
    expect(() => createRuleConfig({ rangedCounterPower: 0 })).toThrow(RangeError)
    expect(() => createRuleConfig({ researchFumbleRatePercent: 101 })).toThrow(RangeError)
    expect(() => createRuleConfig({ researchFumbleRatePercent: -1 })).toThrow(RangeError)
    expect(() => createRuleConfig({ techEnabled: 1 as unknown as boolean })).toThrow(RangeError)
  })
})

describe("map-graph: 距離2と海進入判定", () => {
  // 一列 0-1-2-3 と、0-1-2 の三角（1-2-4）を含む自作グラフ。
  const line = buildCustomGraph({ terrain: ["Land", "Mountain", "Land", "Land"], edges: [[0, 1], [1, 2], [2, 3]] })

  it("距離1・2・3を区別する（山越しの距離2を含む）", () => {
    expect(line.isDistanceTwo(0, 1)).toBe(false)
    expect(line.isDistanceTwo(0, 2)).toBe(true)
    expect(line.isDistanceTwo(0, 3)).toBe(false)
    expect(line.isDistanceTwo(1, 1)).toBe(false)
    expect(line.isDistanceTwo(0, 99)).toBe(false)
    expect(line.isDistanceTwo(-1, 0)).toBe(false)
  })

  it("tilesAtDistanceTwo は昇順で、存在しないタイルは空", () => {
    expect(line.tilesAtDistanceTwo(1)).toEqual([3])
    expect(line.tilesAtDistanceTwo(2)).toEqual([0])
    expect(line.tilesAtDistanceTwo(99)).toEqual([])
    const tri = buildCustomGraph({ terrain: ["Land", "Land", "Land", "Land"], edges: [[0, 1], [1, 2], [0, 2], [2, 3]] })
    expect(tri.isDistanceTwo(0, 3)).toBe(true)
    expect(tri.isDistanceTwo(1, 3)).toBe(true)
    expect(tri.tilesAtDistanceTwo(3)).toEqual([0, 1])
  })

  it("全盤面で対称・非隣接・昇順・自身を含まない", () => {
    for (const board of Object.values(BOARD_PRESETS)) {
      const g = board.graph
      for (const a of g.tileIds) {
        const list = g.tilesAtDistanceTwo(a)
        expect([...list].sort((x, y) => x - y)).toEqual([...list])
        for (const b of list) {
          expect(b).not.toBe(a)
          expect(g.isAdjacent(a, b)).toBe(false)
          expect(g.isDistanceTwo(b, a)).toBe(true)
          expect(g.tilesAtDistanceTwo(b)).toContain(a)
        }
        for (const b of g.tileIds) expect(g.isDistanceTwo(a, b)).toBe(list.includes(b))
      }
    }
  })

  it("ヘクス内側マスの距離2は12マス", () => {
    const g = buildHexGrid({ rows: 7, cols: 7, terrain: Array.from({ length: 49 }, () => "Land" as const), offset: "odd-r" })
    expect(g.tilesAtDistanceTwo(24)).toHaveLength(12)
  })

  it("isPassableFor は陸は常に可、海は設定か canEnterSea、山と存在しないタイルは不可", () => {
    const g = buildCustomGraph({ terrain: ["Land", "Sea", "Mountain"], edges: [[0, 1], [1, 2]] })
    const seaOpen = createRuleConfig({ seaPassable: true })
    expect(g.isPassableFor(0, M4A_RULE_CONFIG, false)).toBe(true)
    expect(g.isPassableFor(1, M4A_RULE_CONFIG, false)).toBe(false)
    expect(g.isPassableFor(1, M4A_RULE_CONFIG, true)).toBe(true)
    expect(g.isPassableFor(1, seaOpen, false)).toBe(true)
    expect(g.isPassableFor(2, seaOpen, true)).toBe(false)
    expect(g.isPassableFor(9, seaOpen, true)).toBe(false)
  })
})
