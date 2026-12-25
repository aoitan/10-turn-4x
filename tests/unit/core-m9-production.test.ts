// M9a: 本番統合（4 文明＋無印プリセット・playerInitialTechs・useBoardDefaultResourceVariants・M9_RULE_CONFIG・grid6x6_hex 標準資源配置）の検証。
import { describe, expect, it } from "vitest"
import {
  CIVILIZATION_IDS,
  applyCivilizationsToConfig,
  buildFacility,
  createInitialState,
  endPlayerTurn,
  firstArrivalScienceOf,
  firstArrivalTreasuryOf,
  getEffectiveRecruitCost,
  getEconomicVictoryTreasury,
  getTechCost,
  rangedAttackUnit,
  simulateAiMatch,
  stableScienceOf,
  stableTreasuryOf,
  getCivilizationSpec,
} from "../../src/core/engine.ts"
import { getBoardPreset, isMirrorSymmetric } from "../../src/core/map-graph.ts"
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
} from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import { craftB, ok } from "./helpers/m4b-craft.ts"

describe("M9a 文明プリセット (civilizations.ts)", () => {
  it("CIVILIZATION_IDS が 5 種の凍結タプルで、getCivilizationSpec が全文明の日本語名・効果値を返す", () => {
    expect(CIVILIZATION_IDS).toEqual(["none", "military", "economic", "science", "scout"])
    expect(Object.isFrozen(CIVILIZATION_IDS)).toBe(true)

    expect(getCivilizationSpec("none")).toMatchObject({
      id: "none",
      initialTechs: [],
      economicTreasuryDiscount: 0,
      medievalCostDiscount: 0,
      scoutVisionMode: "standard",
    })
    expect(getCivilizationSpec("military")).toMatchObject({
      id: "military",
      initialTechs: ["Combat"],
      economicTreasuryDiscount: 0,
      medievalCostDiscount: 0,
      scoutVisionMode: "standard",
    })
    expect(getCivilizationSpec("economic")).toMatchObject({
      id: "economic",
      initialTechs: [],
      economicTreasuryDiscount: 6,
      medievalCostDiscount: 0,
      scoutVisionMode: "standard",
    })
    expect(getCivilizationSpec("science")).toMatchObject({
      id: "science",
      initialTechs: [],
      economicTreasuryDiscount: 0,
      medievalCostDiscount: 4,
      scoutVisionMode: "standard",
    })
    expect(getCivilizationSpec("scout")).toMatchObject({
      id: "scout",
      initialTechs: [],
      economicTreasuryDiscount: 0,
      medievalCostDiscount: 0,
      scoutVisionMode: "first_step_once",
    })
    for (const id of CIVILIZATION_IDS) {
      const spec = getCivilizationSpec(id)
      expect(spec.name.length).toBeGreaterThan(0)
      expect(spec.description.length).toBeGreaterThan(0)
    }
  })

  it("applyCivilizationsToConfig は無印同士で同一参照を返し、各文明の組み合わせを凍結 RuleConfig へ反映する", () => {
    const unchanged = applyCivilizationsToConfig(M9_RULE_CONFIG, { A: "none", B: "none" })
    expect(unchanged).toBe(M9_RULE_CONFIG)

    const mixed = applyCivilizationsToConfig(M9_RULE_CONFIG, { A: "military", B: "economic" })
    expect(Object.isFrozen(mixed)).toBe(true)
    expect(mixed.playerInitialTechs).toEqual({ A: ["Combat"], B: [] })
    expect(mixed.playerEconomicTreasuryDiscount).toEqual({ A: 0, B: 6 })
    expect(mixed.playerMedievalCostDiscount).toEqual({ A: 0, B: 0 })
    expect(mixed.playerScoutVisionMode).toEqual({ A: "standard", B: "standard" })
    expect(getEconomicVictoryTreasury(mixed, "B")).toBe(74)

    const sciScout = applyCivilizationsToConfig(M9_RULE_CONFIG, { A: "science", B: "scout" })
    expect(sciScout.playerMedievalCostDiscount).toEqual({ A: 4, B: 0 })
    expect(sciScout.playerScoutVisionMode).toEqual({ A: "standard", B: "first_step_once" })
    expect(getTechCost(sciScout, "Medieval", "A")).toBe(32)
    expect(getTechCost(sciScout, "Medieval", "B")).toBe(36)
  })
})

describe("M9a RuleConfig 拡張と M9_RULE_CONFIG / DEFAULT_RULE_CONFIG", () => {
  const HISTORY_PRESETS = {
    M3: M3_RULE_CONFIG,
    M4A: M4A_RULE_CONFIG,
    M4B: M4B_RULE_CONFIG,
    M5A: M5A_RULE_CONFIG,
    M5C: M5C_RULE_CONFIG,
    M8: M8_RULE_CONFIG,
  } as const

  it("M3〜M8 は playerInitialTechs 空・useBoardDefaultResourceVariants=false を維持し、DEFAULT_RULE_CONFIG === M10_RULE_CONFIG", () => {
    for (const [name, config] of Object.entries(HISTORY_PRESETS)) {
      expect(config.playerInitialTechs, name).toEqual({ A: [], B: [] })
      expect(Object.isFrozen(config.playerInitialTechs), name).toBe(true)
      expect(Object.isFrozen(config.playerInitialTechs.A), name).toBe(true)
      expect(config.useBoardDefaultResourceVariants, name).toBe(false)
    }

    expect(Object.isFrozen(M9_RULE_CONFIG)).toBe(true)
    expect(DEFAULT_RULE_CONFIG).toBe(M16_RULE_CONFIG)
    expect(M9_RULE_CONFIG).toEqual({
      ...M8_RULE_CONFIG,
      useBoardDefaultResourceVariants: true,
    })
    expect(M9_RULE_CONFIG.resourceVariants).toEqual({})
    expect(Object.isFrozen(M9_RULE_CONFIG.resourceVariants)).toBe(true)
  })

  it("createRuleConfig は playerInitialTechs と useBoardDefaultResourceVariants を正規化・凍結し不正値を RangeError で拒否する", () => {
    const normalized = createRuleConfig({
      playerInitialTechs: { A: ["Domestic", "Combat", "Combat"] } as unknown as RuleConfig["playerInitialTechs"],
      useBoardDefaultResourceVariants: false,
    })
    expect(normalized.playerInitialTechs).toEqual({ A: ["Combat", "Domestic"], B: [] })
    expect(Object.isFrozen(normalized.playerInitialTechs)).toBe(true)
    expect(Object.isFrozen(normalized.playerInitialTechs.A)).toBe(true)
    expect(Object.isFrozen(normalized.playerInitialTechs.B)).toBe(true)
    expect(normalized.useBoardDefaultResourceVariants).toBe(false)

    for (const bad of [null, [], "Combat", { A: "Combat" }, { A: ["UnknownTech"] }, { C: ["Combat"] }]) {
      expect(() =>
        createRuleConfig({ playerInitialTechs: bad as unknown as RuleConfig["playerInitialTechs"] }),
      ).toThrow(RangeError)
    }
    for (const badBool of ["true", 1, null]) {
      expect(() =>
        createRuleConfig({ useBoardDefaultResourceVariants: badBool as unknown as boolean }),
      ).toThrow(RangeError)
    }
  })
})

describe("M9a grid6x6_hex 既定資源バリエーションと対称性・後方互換", () => {
  it("GRID6X6_HEX.defaultResourceVariants が凍結された 4 マス定義を持ち isMirrorSymmetric が対称性・非対称を検出する", () => {
    const preset = getBoardPreset("grid6x6_hex")
    expect(preset.defaultResourceVariants).toEqual({
      1: "iron_recruit_0t",
      34: "iron_recruit_0t",
      11: "ore_front",
      24: "ore_front",
    })
    expect(Object.isFrozen(preset.defaultResourceVariants)).toBe(true)
    expect(isMirrorSymmetric(preset)).toBe(true)

    const asymmetric = {
      ...preset,
      defaultResourceVariants: Object.freeze({ 1: "iron_recruit_0t", 11: "ore_front" } as const),
    }
    expect(isMirrorSymmetric(asymmetric)).toBe(false)
  })

  it("createInitialState('grid6x6_hex') は既定で鉄/鉱石を反映し、M8_RULE_CONFIG・他盤面・明示 resourceVariants は上書きしない", () => {
    const m9State = createInitialState("grid6x6_hex")
    expect(m9State.config.resourceVariants).toEqual({
      1: "iron_recruit_0t",
      34: "iron_recruit_0t",
      11: "ore_front",
      24: "ore_front",
    })
    expect(getEffectiveRecruitCost(m9State, "A")).toBe(6)
    expect(getEffectiveRecruitCost(m9State, "B")).toBe(6)
    expect(firstArrivalScienceOf(m9State.tiles[11]!, m9State.config)).toBe(2)
    expect(stableScienceOf(m9State.tiles[11]!, true, false, m9State.config)).toBe(1)
    expect(firstArrivalTreasuryOf(m9State.tiles[11]!, m9State.config)).toBe(m9State.config.firstArrivalIncome)
    expect(stableTreasuryOf(m9State.tiles[11]!, true, m9State.config)).toBe(m9State.config.connectedIncome)

    // M8 後方互換
    const m8State = createInitialState("grid6x6_hex", M8_RULE_CONFIG)
    expect(m8State.config.resourceVariants).toEqual({})
    expect(getEffectiveRecruitCost(m8State, "A")).toBe(8)

    // 他盤面は defaultResourceVariants なし
    const board7 = createInitialState("grid7x7_hex")
    expect(board7.config.resourceVariants).toEqual({})

    // 明示 resourceVariants 指定を優先
    const explicit = createInitialState(
      "grid6x6_hex",
      createRuleConfig({ ...M9_RULE_CONFIG, resourceVariants: { 1: "grain" } }),
    )
    expect(explicit.config.resourceVariants).toEqual({ 1: "grain" })
  })
})

describe("M9a 初期技術（軍事文明）と全 4 文明の AI 完走検証", () => {
  it("軍事文明はターン 1 から Combat 所持で防衛施設建設・長距離攻撃ができ、首都自動防衛なし・B へ自動伝播しない", () => {
    const cfg = applyCivilizationsToConfig(M9_RULE_CONFIG, { A: "military", B: "none" })
    const s0 = createInitialState("grid6x6_hex", cfg)
    expect(s0.techs.A).toEqual(["Combat"])
    expect(s0.techs.B).toEqual([])
    expect(s0.techFirstUnlockedTurn.Combat).toBeNull()
    expect(s0.tiles[s0.board.capitals.A]!.facilities).toEqual([])

    // 資金 6 で首都に防衛施設を建てられる
    const withTreasury = craftB(s0, { treasury: { A: 6, B: 0 } })
    const built = ok(buildFacility(withTreasury, "A0", "Defense"))
    expect(built.state.tiles[s0.board.capitals.A]!.facilities).toContain("Defense")

    // 距離 2 の敵へターン 1 から長距離攻撃できる
    const d2Tile = s0.board.graph.tilesAtDistanceTwo(s0.board.capitals.A).find((t) => t !== s0.board.capitals.B)!
    const rangedReady = craftB(s0, { units: { A0: { pos: s0.board.capitals.A }, B0: { pos: d2Tile } } })
    const shot = ok(rangedAttackUnit(rangedReady, "A0", d2Tile))
    expect(shot.events).toContainEqual(expect.objectContaining({ kind: "RangedCombatResolved", attackerId: "A0" }))

    // ターン 4 まで進めても techFirstUnlockedTurn.Combat が null のため B へ自動伝播しない
    let cur = s0
    for (let i = 0; i < 6; i++) cur = ok(endPlayerTurn(cur)).state
    expect(cur.turn).toBe(4)
    expect(cur.techs.B).toEqual([])
  })

  it("全 4 文明＋無印が grid6x6_hex × M9_RULE_CONFIG で例外なし・決定論で完走する", () => {
    for (const civ of CIVILIZATION_IDS) {
      const cfg = applyCivilizationsToConfig(M9_RULE_CONFIG, { A: civ, B: "none" })
      const r1 = simulateAiMatch({ boardId: "grid6x6_hex", config: cfg, profiles: { A: "balanced", B: "balanced" } })
      const r2 = simulateAiMatch({ boardId: "grid6x6_hex", config: cfg, profiles: { A: "balanced", B: "balanced" } })
      expect(r1.finished, civ).toBe(true)
      expect(r1.fallbacks, civ).toBe(0)
      expect(r1.state.status, civ).toBe("Finished")
      expect(r1.state, civ).toEqual(r2.state)
    }
  })
})
