// M9 フェーズ2 資源バリエーション（資金上乗せ 0 の特化 5 種）の仕様検証:
// - iron_recruit_0t / iron_heal_0t / iron_fac_0t / ore_front / iron_rec_sci の産出・局所非累積ボーナス・AI 連携・後方互換を検証する。
import { describe, expect, it } from "vitest"
import {
  buildAiDecisionContext,
  buildFacility,
  endPlayerTurn,
  rankAiCandidates,
  recruitUnit,
  validateBuildFacility,
  validateRecruitUnit,
} from "../../src/core/engine.ts"
import {
  applyAutoHeal,
  firstArrivalScienceOf,
  firstArrivalTreasuryOf,
  getEffectiveFacilityCost,
  getEffectiveRecruitCost,
  stableScienceOf,
  stableTreasuryOf,
} from "../../src/core/economy.ts"
import type { EventSink } from "../../src/core/events.ts"
import {
  DEFAULT_RULE_CONFIG,
  M3_RULE_CONFIG,
  M4A_RULE_CONFIG,
  M4B_RULE_CONFIG,
  M5A_RULE_CONFIG,
  RESOURCE_VARIANTS,
  createRuleConfig,
} from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import type { FacilityType, PlayerId, TileId, TileState } from "../../src/core/types.ts"
import { craftB, init7b, ok } from "./helpers/m4b-craft.ts"

function findPathTo(state: ReturnType<typeof init7b>, start: TileId, goal: TileId): TileId[] {
  const queue: TileId[] = [start]
  const prev = new Map<TileId, TileId | null>([[start, null]])
  while (queue.length > 0) {
    const cur = queue.shift()!
    if (cur === goal) break
    for (const next of state.board.graph.neighbors(cur)) {
      if (prev.has(next)) continue
      if (state.board.graph.getTerrain(next) !== "Land") continue
      prev.set(next, cur)
      queue.push(next)
    }
  }
  const path: TileId[] = []
  for (let cur: TileId | null | undefined = goal; cur !== null && cur !== undefined; cur = prev.get(cur)) {
    path.push(cur)
  }
  return path.reverse()
}

function connectOwners(
  base: ReturnType<typeof init7b>,
  player: PlayerId,
  target: TileId,
  init: Record<TileId, PlayerId | null> = {},
): Record<TileId, PlayerId | null> {
  const out = { ...init }
  for (const t of findPathTo(base, base.board.capitals[player], target)) {
    out[t] = player
  }
  return out
}

const makeResourceTile = (id: TileId): TileState => ({
  id,
  terrain: "Land",
  feature: "Resource",
  owner: "A",
  traffic: 1,
  hasRoad: false,
  harvestedThisTurn: false,
  ruinsExplored: false,
  facilities: [],
})

describe("M9 資源バリエーション 5 種の産出・後方互換", () => {
  it("RESOURCE_VARIANTS が 11 種を含み、既定プリセットでは getEffectiveFacilityCost が getFacilityCost と一致する", () => {
    expect(RESOURCE_VARIANTS).toContain("iron_recruit_0t")
    expect(RESOURCE_VARIANTS).toContain("iron_heal_0t")
    expect(RESOURCE_VARIANTS).toContain("iron_fac_0t")
    expect(RESOURCE_VARIANTS).toContain("ore_front")
    expect(RESOURCE_VARIANTS).toContain("iron_rec_sci")

    const presets: readonly RuleConfig[] = [
      DEFAULT_RULE_CONFIG,
      M5A_RULE_CONFIG,
      M4B_RULE_CONFIG,
      M4A_RULE_CONFIG,
      M3_RULE_CONFIG,
    ]
    for (const config of presets) {
      expect(config.resourceVariants).toEqual({})
    }

    const base = init7b({ resourceVariants: {} })
    const facilities: readonly FacilityType[] = ["Economic", "Science", "Defense"]
    for (const facility of facilities) {
      expect(getEffectiveFacilityCost(base, "A", facility)).toBe(base.config[`${facility === "Economic" ? "economic" : facility === "Science" ? "science" : "defense"}FacilityCost`])
    }
  })

  it("iron_recruit_0t / iron_heal_0t / iron_fac_0t は資金上乗せ 0（基礎産出のみ）・科学 0", () => {
    const config = createRuleConfig({
      firstArrivalIncome: 1,
      connectedIncome: 2,
      enclaveIncome: 1,
      resourceFirstArrivalTreasury: 3,
      resourceBonusTreasury: 3,
      resourceEnclaveBonusTreasury: 1,
      resourceFirstArrivalScience: 1,
      resourceScienceConnected: 1,
      resourceScienceEnclave: 1,
      resourceVariants: { 10: "iron_recruit_0t", 11: "iron_heal_0t", 12: "iron_fac_0t" },
    })
    for (const tileId of [10, 11, 12] as const) {
      const tile = makeResourceTile(tileId)
      expect(firstArrivalTreasuryOf(tile, config)).toBe(1)
      expect(firstArrivalScienceOf(tile, config)).toBe(0)
      expect(stableTreasuryOf(tile, true, config)).toBe(2)
      expect(stableTreasuryOf(tile, false, config)).toBe(1)
      expect(stableScienceOf(tile, true, false, config)).toBe(0)
      expect(stableScienceOf(tile, false, false, config)).toBe(0)
    }
  })

  it("ore_front は資金上乗せ 0、先着科学 +2、安定科学 接続 +1 / 飛地 +1", () => {
    const config = createRuleConfig({
      firstArrivalIncome: 1,
      connectedIncome: 2,
      enclaveIncome: 1,
      resourceFirstArrivalTreasury: 3,
      resourceBonusTreasury: 3,
      resourceEnclaveBonusTreasury: 1,
      resourceVariants: { 10: "ore_front" },
    })
    const tile = makeResourceTile(10)
    expect(firstArrivalTreasuryOf(tile, config)).toBe(1)
    expect(stableTreasuryOf(tile, true, config)).toBe(2)
    expect(stableTreasuryOf(tile, false, config)).toBe(1)
    expect(firstArrivalScienceOf(tile, config)).toBe(2)
    expect(stableScienceOf(tile, true, false, config)).toBe(1)
    expect(stableScienceOf(tile, false, false, config)).toBe(1)
  })

  it("iron_rec_sci は資金上乗せ 0、先着科学 0、安定科学 接続 +1 / 飛地 0", () => {
    const config = createRuleConfig({
      firstArrivalIncome: 1,
      connectedIncome: 2,
      enclaveIncome: 1,
      resourceFirstArrivalTreasury: 3,
      resourceBonusTreasury: 3,
      resourceEnclaveBonusTreasury: 1,
      resourceVariants: { 10: "iron_rec_sci" },
    })
    const tile = makeResourceTile(10)
    expect(firstArrivalTreasuryOf(tile, config)).toBe(1)
    expect(stableTreasuryOf(tile, true, config)).toBe(2)
    expect(stableTreasuryOf(tile, false, config)).toBe(1)
    expect(firstArrivalScienceOf(tile, config)).toBe(0)
    expect(stableScienceOf(tile, true, false, config)).toBe(1)
    expect(stableScienceOf(tile, false, false, config)).toBe(0)
  })
})

describe("iron_recruit_0t / iron_rec_sci（徴兵コスト -2・非累積）と AI 連携", () => {
  it.each(["iron_recruit_0t", "iron_rec_sci"] as const)(
    "%s: 接続領有中のみ徴兵費が 6（2マスでも非累積・下限 0）、飛地は無効、AI 候補と整合",
    (variant) => {
      const probe = init7b()
      const resources = probe.board.graph.tileIds
        .filter((t) => probe.tiles[t]?.feature === "Resource")
        .sort((a, b) => findPathTo(probe, probe.board.capitals.A, a).length - findPathTo(probe, probe.board.capitals.A, b).length)
      const r0 = resources[0]!
      const r1 = resources[1]!
      const farResource = resources[resources.length - 1]!

      const baseConnected = init7b({
        fogEnabled: true,
        recruitCost: 8,
        resourceVariants: { [r0]: variant, [r1]: variant },
      })
      const oneIron = craftB(baseConnected, {
        treasury: { A: 6, B: 6 },
        owners: connectOwners(baseConnected, "A", r0),
        units: { A0: { pos: probe.board.capitals.A } },
      })
      expect(getEffectiveRecruitCost(oneIron, "A")).toBe(6)
      expect(getEffectiveRecruitCost(oneIron, "B")).toBe(8)
      expect(validateRecruitUnit(oneIron).ok).toBe(true)

      const recruited = ok(recruitUnit(oneIron))
      expect(recruited.state.treasury.A).toBe(0)
      expect(recruited.events).toContainEqual(expect.objectContaining({ kind: "UnitRecruited", cost: 6, newTreasury: 0 }))

      // 2 マス接続でも非累積
      const twoIrons = craftB(baseConnected, {
        treasury: { A: 6 },
        owners: connectOwners(baseConnected, "A", r1, connectOwners(baseConnected, "A", r0)),
      })
      expect(getEffectiveRecruitCost(twoIrons, "A")).toBe(6)

      // 徴兵基本費 1 のときも下限 0 にクランプ
      const lowCost = init7b({ recruitCost: 1, resourceVariants: { [r0]: variant } })
      const lowState = craftB(lowCost, { owners: connectOwners(lowCost, "A", r0) })
      expect(getEffectiveRecruitCost(lowState, "A")).toBe(0)

      // 霧あり AI も資金 6 で徴兵候補を出す
      const aiWithIron = rankAiCandidates(buildAiDecisionContext(oneIron, "A"), "balanced")
      expect(aiWithIron.some((c) => c.command.kind === "Recruit")).toBe(true)

      // 飛地は無効（徴兵費 8・資金 6 では拒否・AI も候補に出さない）
      const baseEnclave = init7b({
        fogEnabled: true,
        recruitCost: 8,
        resourceVariants: { [farResource]: variant },
      })
      const enclaveState = craftB(baseEnclave, {
        treasury: { A: 6 },
        owners: { [farResource]: "A" },
      })
      expect(enclaveState.connectedTiles.A.includes(farResource)).toBe(false)
      expect(getEffectiveRecruitCost(enclaveState, "A")).toBe(8)
      const validation = validateRecruitUnit(enclaveState)
      expect(validation.ok).toBe(false)
      if (!validation.ok) expect(validation.reason).toBe("InsufficientTreasury")
      const aiNoIron = rankAiCandidates(buildAiDecisionContext(enclaveState, "A"), "balanced")
      expect(aiNoIron.some((c) => c.command.kind === "Recruit")).toBe(false)
    },
  )
})

describe("iron_heal_0t（自動回復 +1・非累積）", () => {
  it("接続領有中の iron_heal_0t で自動回復量が healAmount + 1（非累積・上限 initialHp）、飛地は無効", () => {
    const probe = init7b()
    const resources = probe.board.graph.tileIds
      .filter((t) => probe.tiles[t]?.feature === "Resource")
      .sort((a, b) => findPathTo(probe, probe.board.capitals.A, a).length - findPathTo(probe, probe.board.capitals.A, b).length)
    const r0 = resources[0]!
    const r1 = resources[1]!
    const farResource = resources[resources.length - 1]!

    // applyAutoHeal 直接検証（2 マス接続でも +1 のみ、上限 initialHp）
    const twoIronConfig = createRuleConfig({
      initialHp: 4,
      healAmount: 1,
      resourceVariants: { [r0]: "iron_heal_0t", [r1]: "iron_heal_0t" },
    })
    const twoBase = init7b({ initialHp: 4, healAmount: 1, resourceVariants: twoIronConfig.resourceVariants })
    const healedState = craftB(twoBase, {
      owners: connectOwners(twoBase, "A", r1, connectOwners(twoBase, "A", r0)),
      units: { A0: { pos: probe.board.capitals.A, hp: 1 }, A1: { pos: probe.board.capitals.A + 1, hp: 3 } },
    })
    const sink: EventSink = { push() {} }
    const healedUnits = applyAutoHeal(healedState.units, healedState.connectedTiles, "A", twoIronConfig, sink, healedState.tiles)
    expect(healedUnits.A0.hp).toBe(3)
    expect(healedUnits.A1.hp).toBe(4)

    // endPlayerTurn 経由（1 マス接続）
    const base = init7b({ initialHp: 4, healAmount: 1, resourceVariants: { [r0]: "iron_heal_0t" } })
    const turnState = craftB(base, {
      owners: connectOwners(base, "A", r0),
      units: { A0: { pos: probe.board.capitals.A, hp: 1 } },
    })
    const ended = ok(endPlayerTurn(turnState))
    expect(ended.state.units.A0.hp).toBe(3)

    // 飛地の iron_heal_0t は回復増なし（+1 のみ）
    const enclaveBase = init7b({ initialHp: 4, healAmount: 1, resourceVariants: { [farResource]: "iron_heal_0t" } })
    const enclaveState = craftB(enclaveBase, {
      owners: { [farResource]: "A" },
      units: { A0: { pos: probe.board.capitals.A, hp: 1 } },
    })
    expect(enclaveState.connectedTiles.A.includes(farResource)).toBe(false)
    const enclaveEnded = ok(endPlayerTurn(enclaveState))
    expect(enclaveEnded.state.units.A0.hp).toBe(2)
  })
})

describe("iron_fac_0t（施設建設費 -2・非累積・全3施設種）と AI 連携", () => {
  it("接続領有中の iron_fac_0t で Economic/Science/Defense の建設費が -2（非累積・下限 0）、飛地・相手領有は無効、AI と整合する", () => {
    const probe = init7b()
    const resources = probe.board.graph.tileIds
      .filter((t) => probe.tiles[t]?.feature === "Resource")
      .sort((a, b) => findPathTo(probe, probe.board.capitals.A, a).length - findPathTo(probe, probe.board.capitals.A, b).length)
    const r0 = resources[0]!
    const r1 = resources[1]!
    const farResource = resources[resources.length - 1]!

    // 1) 接続 1 マス: Economic(6->4), Science(6->4), Defense(6->4) で建設可・B は 6
    const baseConnected = init7b({
      fogEnabled: true,
      economicFacilityCost: 6,
      scienceFacilityCost: 6,
      defenseFacilityCost: 6,
      defenseRequiresCombatTech: false,
      resourceVariants: { [r0]: "iron_fac_0t", [r1]: "iron_fac_0t" },
    })
    const oneIron = craftB(baseConnected, {
      treasury: { A: 4, B: 4 },
      owners: connectOwners(baseConnected, "A", r0),
      units: { A0: { pos: probe.board.capitals.A } },
    })
    expect(getEffectiveFacilityCost(oneIron, "A", "Economic")).toBe(4)
    expect(getEffectiveFacilityCost(oneIron, "A", "Science")).toBe(4)
    expect(getEffectiveFacilityCost(oneIron, "A", "Defense")).toBe(4)
    expect(getEffectiveFacilityCost(oneIron, "B", "Economic")).toBe(6)
    expect(validateBuildFacility(oneIron, "A0", "Economic").ok).toBe(true)
    expect(validateBuildFacility(oneIron, "A0", "Science").ok).toBe(true)
    expect(validateBuildFacility(oneIron, "A0", "Defense").ok).toBe(true)

    // AI も資金 4 で BuildFacility 候補を出す
    const aiWithIron = rankAiCandidates(buildAiDecisionContext(oneIron, "A"), "balanced")
    expect(aiWithIron.some((c) => c.command.kind === "BuildFacility" && c.command.facility === "Economic")).toBe(true)
    expect(aiWithIron.some((c) => c.command.kind === "BuildFacility" && c.command.facility === "Science")).toBe(true)

    const built = ok(buildFacility(oneIron, "A0", "Science"))
    expect(built.state.treasury.A).toBe(0)
    expect(built.events).toContainEqual(expect.objectContaining({ kind: "FacilityBuilt", facility: "Science", cost: 4, newTreasury: 0 }))

    // 2 マス接続でも非累積
    const twoIrons = craftB(baseConnected, {
      treasury: { A: 4 },
      owners: connectOwners(baseConnected, "A", r1, connectOwners(baseConnected, "A", r0)),
    })
    expect(getEffectiveFacilityCost(twoIrons, "A", "Economic")).toBe(4)

    // 施設コスト 1 でも下限 0
    const lowBase = init7b({ economicFacilityCost: 1, resourceVariants: { [r0]: "iron_fac_0t" } })
    const lowState = craftB(lowBase, { owners: connectOwners(lowBase, "A", r0) })
    expect(getEffectiveFacilityCost(lowState, "A", "Economic")).toBe(0)

    // 2) 飛地 iron_fac_0t は無効（コスト 6・資金 4 なら拒否・AI も建設候補に出さない）
    const baseEnclave = init7b({
      fogEnabled: true,
      economicFacilityCost: 6,
      scienceFacilityCost: 6,
      defenseFacilityCost: 6,
      defenseRequiresCombatTech: false,
      resourceVariants: { [farResource]: "iron_fac_0t" },
    })
    const enclaveState = craftB(baseEnclave, {
      treasury: { A: 4 },
      owners: { [farResource]: "A" },
      units: { A0: { pos: probe.board.capitals.A } },
    })
    expect(enclaveState.connectedTiles.A.includes(farResource)).toBe(false)
    expect(getEffectiveFacilityCost(enclaveState, "A", "Economic")).toBe(6)
    const validation = validateBuildFacility(enclaveState, "A0", "Economic")
    expect(validation.ok).toBe(false)
    if (!validation.ok) expect(validation.reason).toBe("InsufficientTreasury")
    const aiNoIron = rankAiCandidates(buildAiDecisionContext(enclaveState, "A"), "balanced")
    expect(aiNoIron.some((c) => c.command.kind === "BuildFacility")).toBe(false)
  })
})
