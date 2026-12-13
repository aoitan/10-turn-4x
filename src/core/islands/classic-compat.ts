// M14: 旧 M3〜M10 実装の互換 Ruleset（docs/spec/extension-architecture-and-effects.md §4.5 の写像表）。
// RESOURCE_VARIANTS 11 種＋既定 Resource・森・丘・防衛施設・M10 の5文明を、閉じた効果語彙のデータとして表現する。
// 資源バリアント ID の文字列はこの互換テーブル（と ruleset.ts の列挙）だけに置き、本体ロジックは効果評価だけを行う。
// 数値は固定値にせず baseConfig から導出し、M3（0）〜M10（1）の凍結プリセットすべてで旧挙動と一致させる。
import { computeDefinitionRevision, facilitySpecId, featureSpecId, DEFAULT_RESOURCE_SLOT_ID, DEFAULT_UNIT_ARCHETYPE_ID } from "../extension-types.ts"
import type {
  CivilizationDefinition,
  RuinsOptionDefinition,
  RulesetDefinition,
  TileSpecDefinition,
} from "../extension-types.ts"
import type { InstantEffectSpec } from "../effects.ts"
import { getRuinsRewardPool } from "../ruins.ts"
import type { ResourceVariant, RuleConfig } from "../ruleset.ts"

export const CLASSIC_COMPAT_RULESET_ID = "classic_compat"

type LegacyYieldConfig = Partial<
  Pick<
    RuleConfig,
    | "resourceFirstArrivalTreasury"
    | "resourceFirstArrivalScience"
    | "resourceBonusTreasury"
    | "resourceEnclaveBonusTreasury"
    | "resourceScienceConnected"
    | "resourceScienceEnclave"
    | "forestDefenseReduction"
    | "hillAttackBonus"
    | "defenseFacilityReduction"
  >
>

const n = (v: number | undefined): number => v ?? 0

const spec = (id: string, rest: Omit<TileSpecDefinition, "id" | "passable">): TileSpecDefinition =>
  Object.freeze({ id, passable: true, ...rest })

const RECRUIT_DISCOUNT = Object.freeze({ kind: "ConnectedCostDiscount", target: "recruit", discount: 2, stackKey: "m10_iron_recruit_discount" } as const)
const HEAL_BONUS = Object.freeze({ kind: "AutoHealMod", delta: 1, scope: "connectedEmpire", stackKey: "m10_iron_heal_bonus" } as const)

function buildTileSpecs(c: LegacyYieldConfig): Readonly<Record<string, TileSpecDefinition>> {
  const variants: Record<ResourceVariant, TileSpecDefinition> = {
    grain: spec("grain", {
      firstArrivalYield: { treasury: n(c.resourceFirstArrivalTreasury) },
      stableYield: { treasury: n(c.resourceBonusTreasury), enclaveTreasury: n(c.resourceEnclaveBonusTreasury), science: 0, enclaveScience: 0 },
      effects: [],
    }),
    ore1: spec("ore1", { firstArrivalYield: { science: 1 }, stableYield: { treasury: 0, enclaveTreasury: 0, science: 1, enclaveScience: 1 }, effects: [] }),
    ore2: spec("ore2", { firstArrivalYield: { science: 1 }, stableYield: { treasury: 0, enclaveTreasury: 0, science: 2, enclaveScience: 1 }, effects: [] }),
    ore_front: spec("ore_front", { firstArrivalYield: { science: 2 }, stableYield: { treasury: 0, enclaveTreasury: 0, science: 1, enclaveScience: 1 }, effects: [] }),
    iron_recruit: spec("iron_recruit", {
      firstArrivalYield: { treasury: 1 },
      stableYield: { treasury: 1, enclaveTreasury: 0, science: 0, enclaveScience: 0 },
      effects: [RECRUIT_DISCOUNT],
    }),
    iron_heal: spec("iron_heal", {
      firstArrivalYield: { treasury: 1 },
      stableYield: { treasury: 1, enclaveTreasury: 0, science: 0, enclaveScience: 0 },
      effects: [HEAL_BONUS],
    }),
    iron_recruit_0t: spec("iron_recruit_0t", { effects: [RECRUIT_DISCOUNT] }),
    iron_heal_0t: spec("iron_heal_0t", { effects: [HEAL_BONUS] }),
    iron_fac_0t: spec("iron_fac_0t", {
      effects: [{ kind: "ConnectedCostDiscount", target: "facility", discount: 2, stackKey: "m10_iron_fac_discount" }],
    }),
    iron_atk: spec("iron_atk", {
      effects: [{ kind: "CombatAtkMod", delta: 1, appliesTo: "melee_all", scope: "connectedEmpire", stackKey: "m10_iron_atk_bonus" }],
    }),
    iron_rec_sci: spec("iron_rec_sci", {
      stableYield: { treasury: 0, enclaveTreasury: 0, science: 1, enclaveScience: 0 },
      effects: [RECRUIT_DISCOUNT],
    }),
  }
  return Object.freeze({
    [featureSpecId("Forest")]: spec(featureSpecId("Forest"), {
      effects: [{ kind: "CombatDefMod", delta: n(c.forestDefenseReduction), scope: "tile", appliesTo: "first_and_ranged_counter", stackKey: "terrain_forest" }],
    }),
    [featureSpecId("Hill")]: spec(featureSpecId("Hill"), {
      effects: [
        { kind: "CombatAtkMod", delta: n(c.hillAttackBonus), appliesTo: "all_first", condition: "stationedHill", scope: "tile", stackKey: "terrain_hill" },
      ],
    }),
    [featureSpecId("Ruins")]: spec(featureSpecId("Ruins"), { effects: [] }),
    [featureSpecId("Resource")]: spec(featureSpecId("Resource"), { effects: [] }),
    [facilitySpecId("Defense")]: spec(facilitySpecId("Defense"), {
      effects: [{ kind: "CombatDefMod", delta: n(c.defenseFacilityReduction), scope: "tile", appliesTo: "first_and_ranged_counter", stackKey: "facility_defense" }],
    }),
    [DEFAULT_RESOURCE_SLOT_ID]: spec(DEFAULT_RESOURCE_SLOT_ID, {
      firstArrivalYield: { treasury: n(c.resourceFirstArrivalTreasury), science: n(c.resourceFirstArrivalScience) },
      stableYield: {
        treasury: n(c.resourceBonusTreasury),
        enclaveTreasury: n(c.resourceEnclaveBonusTreasury),
        science: n(c.resourceScienceConnected),
        enclaveScience: n(c.resourceScienceEnclave),
      },
      effects: [],
    }),
    ...variants,
  })
}

const tileSpecCache = new WeakMap<object, Readonly<Record<string, TileSpecDefinition>>>()

/** 設定（部分設定も可、未指定は 0）から互換タイル種表を作る。同じ設定オブジェクトにはキャッシュを返す。 */
export function buildLegacyTileSpecs(config: LegacyYieldConfig): Readonly<Record<string, TileSpecDefinition>> {
  const cached = tileSpecCache.get(config)
  if (cached !== undefined) return cached
  const built = buildTileSpecs(config)
  tileSpecCache.set(config, built)
  return built
}

/** M10 の5文明（§4.5.2）。 */
export const CLASSIC_CIVILIZATION_DEFINITIONS: Readonly<Record<string, CivilizationDefinition>> = Object.freeze({
  none: { id: "none", labelKey: "civ.none", effects: [] },
  military: { id: "military", labelKey: "civ.military", effects: [{ kind: "InitialTech", tech: "Combat" }] },
  economic: {
    id: "economic",
    labelKey: "civ.economic",
    effects: [{ kind: "VictoryThresholdMod", target: "econTreasury", delta: -6, stackKey: "civ_economic" }],
  },
  science: {
    id: "science",
    labelKey: "civ.science",
    effects: [{ kind: "VictoryThresholdMod", target: "finalTechCost", delta: -4, stackKey: "civ_science" }],
  },
  scout: { id: "scout", labelKey: "civ.scout", effects: [{ kind: "FirstStepScout", mode: "first_step_once" }] },
})

function ruinsPoolOf(config: RuleConfig): RuinsOptionDefinition[] {
  return getRuinsRewardPool(config).map((option) => {
    const effects: InstantEffectSpec[] = []
    if ((option.effects.treasury ?? 0) > 0) effects.push({ kind: "GrantTreasury", amount: option.effects.treasury ?? 0 })
    if ((option.effects.science ?? 0) > 0) effects.push({ kind: "GrantScience", amount: option.effects.science ?? 0 })
    if ((option.effects.heal ?? 0) > 0) effects.push({ kind: "HealActorUnit", amount: option.effects.heal ?? 0 })
    return {
      id: option.id,
      labelKey: option.label,
      effects,
      ...(option.tags !== undefined ? { tags: option.tags } : {}),
      ...(option.tier !== undefined ? { tier: option.tier } : {}),
    }
  })
}

const rulesetCache = new WeakMap<RuleConfig, RulesetDefinition>()

/**
 * 旧 RuleConfig から互換 RulesetDefinition を作る（rulesetDef を持たない従来の状態・テスト・MBT も同じ効果解決経路を通す）。
 * 文明の補正は RuleConfig の勢力別フィールド（playerInitialTechs 等）に既に反映済みなので、文明表は参照用に持つ。
 */
export function buildRulesetFromRuleConfig(config: RuleConfig): RulesetDefinition {
  const cached = rulesetCache.get(config)
  if (cached !== undefined) return cached
  const body: Omit<RulesetDefinition, "revision"> = {
    id: CLASSIC_COMPAT_RULESET_ID,
    schemaVersion: 1,
    baseConfig: config,
    unitArchetypes: {
      [DEFAULT_UNIT_ARCHETYPE_ID]: {
        id: DEFAULT_UNIT_ARCHETYPE_ID,
        maxHp: config.initialHp,
        attackPower: config.attackPower,
        moveLimit: config.moveLimit,
        rangedAttackPower: config.rangedAttackPower,
        rangedCounterPower: config.rangedCounterPower,
        recruitCost: config.recruitCost,
        effects: [],
      },
    },
    tileSpecs: buildLegacyTileSpecs(config),
    civilizations: CLASSIC_CIVILIZATION_DEFINITIONS,
    ruinsPool: ruinsPoolOf(config),
    emblemOverflowFallback: [{ kind: "GrantTreasury", amount: 0 }],
    techOverrides: {
      costs: {
        Combat: config.combatTechCost,
        Navigation: config.navigationTechCost,
        Domestic: config.domesticTechCost,
        Medieval: config.medievalTechCost,
      },
      medievalRequiredTechs: config.medievalRequiredTechs,
      spreadDelayTurns: config.techSpreadDelayTurns,
    },
  }
  const ruleset: RulesetDefinition = Object.freeze({ ...body, revision: computeDefinitionRevision(body) })
  rulesetCache.set(config, ruleset)
  return ruleset
}
