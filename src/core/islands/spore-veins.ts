// M14-WP4: 島3『胞子回廊の菌糸島』(`spore_veins`)。docs/spec/archipelago-flavor-and-islands.md §6。
// 検証役割: 定義済みキーワード・常在効果の組み合わせと、永続紋章を伴う変異三択。数値は【仮・要シム検証】。
import type {
  CivilizationDefinition,
  CoreIslandManifest,
  RuinsOptionDefinition,
  TileSpecDefinition,
  UnitArchetypeDefinition,
} from "../extension-types.ts"
import { DEFAULT_UNIT_ARCHETYPE_ID, facilitySpecId, featureSpecId } from "../extension-types.ts"
import { M10_RULE_CONFIG, createRuleConfig } from "../ruleset.ts"
import { buildLegacyTileSpecs, buildRulesetFromRuleConfig } from "./classic-compat.ts"
import {
  GRID6X6_CAPITALS,
  GRID6X6_EXTRA_RESOURCE_PAIR,
  GRID6X6_INITIAL_OWNERS,
  GRID6X6_INITIAL_UNITS,
  GRID6X6_TERRAIN,
  sealRuleset,
  sealScenario,
  withResourceTiles,
} from "./classic-mediterranean.ts"

export const SPORE_VEINS_ISLAND_ID = "spore_veins"
export const SPORE_VEINS_RULESET_ID = "spore_veins_v1"
export const SPORE_VEINS_SCENARIO_ID = "spore_veins_6x6"

const baseConfig = createRuleConfig({ ...M10_RULE_CONFIG, useBoardDefaultResourceVariants: false })

const legacyTiles = buildLegacyTileSpecs(baseConfig)

const tileSpecs: Readonly<Record<string, TileSpecDefinition>> = Object.freeze({
  // 胞子森: 従来の防御軽減に加え、1回通るだけで菌糸脈（道路）になる
  [featureSpecId("Forest")]: {
    id: featureSpecId("Forest"),
    passable: true,
    effects: [
      { kind: "CombatDefMod", delta: 1, appliesTo: "first_and_ranged_counter", scope: "tile", stackKey: "spore_forest_def" },
      { kind: "RoadThresholdOverride", threshold: 1, stackKey: "spore_forest_road" },
    ],
  },
  [featureSpecId("Hill")]: legacyTiles[featureSpecId("Hill")],
  [featureSpecId("Ruins")]: legacyTiles[featureSpecId("Ruins")],
  [featureSpecId("Resource")]: legacyTiles[featureSpecId("Resource")],
  [facilitySpecId("Defense")]: legacyTiles[facilitySpecId("Defense")],
  // 蜜露茸（資金＋回復強化系。初着回復は持たない）
  spore_nectar: {
    id: "spore_nectar",
    passable: true,
    effects: [
      { kind: "YieldMod", currency: "treasury", connected: 2, enclave: 1, scope: "tile", stackKey: "nectar_yield" },
      { kind: "AutoHealMod", delta: 1, scope: "connectedEmpire", stackKey: "nectar_heal" },
    ],
  },
  // 光胞子嚢（科学系）
  spore_sac: {
    id: "spore_sac",
    passable: true,
    effects: [
      { kind: "FirstArrivalYieldMod", currency: "science", amount: 2, scope: "tile", stackKey: "spore_sac_first" },
      { kind: "YieldMod", currency: "science", connected: 1, enclave: 0, scope: "tile", stackKey: "spore_sac_yield" },
    ],
  },
  // 甲殻菌床（軍事・防御軽減系。資源が自軍首都へ接続している間、自軍の全防御部隊に効く）
  spore_chitin: {
    id: "spore_chitin",
    passable: true,
    effects: [
      { kind: "ConnectedCostDiscount", target: "recruit", discount: 2, stackKey: "spore_chitin_recruit" },
      { kind: "CombatDefMod", delta: 1, scope: "connectedEmpire", stackKey: "spore_chitin_def" },
    ],
  },
})

const unitArchetypes: Readonly<Record<string, UnitArchetypeDefinition>> = Object.freeze({
  [DEFAULT_UNIT_ARCHETYPE_ID]: {
    id: DEFAULT_UNIT_ARCHETYPE_ID,
    maxHp: baseConfig.initialHp,
    attackPower: baseConfig.attackPower,
    moveLimit: baseConfig.moveLimit,
    rangedAttackPower: baseConfig.rangedAttackPower,
    rangedCounterPower: baseConfig.rangedCounterPower,
    recruitCost: baseConfig.recruitCost,
    // ユニット共通キーワード（Mod 上限 2 を使い切る）
    effects: [
      { kind: "TerrainRegenerate", feature: "Forest", amount: 1 },
      { kind: "CaptureHeal", amount: 1 },
    ],
  },
})

/** 5 文明（§6.1）。 */
export const SPORE_CIVILIZATIONS: Readonly<Record<string, CivilizationDefinition>> = Object.freeze({
  spore_none: { id: "spore_none", labelKey: "spore.civ.none", effects: [] },
  spore_military: {
    id: "spore_military",
    labelKey: "spore.civ.military",
    effects: [{ kind: "InitialTech", tech: "Combat" }, { kind: "IgnoreTerrainDefense", amount: 1, stackKey: "civ_venom_ignore_terrain" }],
  },
  spore_economic: {
    id: "spore_economic",
    labelKey: "spore.civ.economic",
    effects: [{ kind: "VictoryThresholdMod", target: "econTreasury", delta: -6, stackKey: "civ_econ_threshold" }],
  },
  spore_science: {
    id: "spore_science",
    labelKey: "spore.civ.science",
    effects: [{ kind: "VictoryThresholdMod", target: "finalTechCost", delta: -4, stackKey: "civ_sci_threshold" }],
  },
  spore_scout: { id: "spore_scout", labelKey: "spore.civ.scout", effects: [{ kind: "FirstStepScout", mode: "first_step_once" }] },
})

/** 変異三択 5 種（宣言順。§6.3）。すべて GrantFactionEmblem を持ち、上限3・重複時は emblemOverflowFallback へ変換される。 */
export const SPORE_RUINS_POOL: readonly RuinsOptionDefinition[] = Object.freeze([
  {
    id: "spore_shell",
    labelKey: "spore.ruins.shell",
    effects: [
      { kind: "GrantTreasury", amount: 2 },
      {
        kind: "GrantFactionEmblem",
        emblemId: "emblem_shell",
        labelKey: "spore.emblem.shell",
        effect: { kind: "CombatDefMod", delta: 1, scope: "faction", stackKey: "emblem_shell" },
      },
    ],
    tags: ["combat"],
    tier: 1,
  },
  {
    id: "spore_pulse",
    labelKey: "spore.ruins.pulse",
    effects: [
      { kind: "GrantTreasury", amount: 4 },
      {
        kind: "GrantFactionEmblem",
        emblemId: "emblem_pulse",
        labelKey: "spore.emblem.pulse",
        effect: { kind: "AutoHealMod", delta: 1, scope: "faction", stackKey: "emblem_pulse" },
      },
    ],
    tags: ["economy", "combat"],
    tier: 1,
  },
  {
    id: "spore_crystal",
    labelKey: "spore.ruins.crystal",
    effects: [
      { kind: "GrantScience", amount: 3 },
      {
        kind: "GrantFactionEmblem",
        emblemId: "emblem_spore_sci",
        labelKey: "spore.emblem.spore_sci",
        effect: { kind: "YieldMod", currency: "science", connected: 1, enclave: 0, scope: "capital", stackKey: "emblem_spore_sci" },
      },
    ],
    tags: ["science"],
    tier: 1,
  },
  {
    id: "spore_root",
    labelKey: "spore.ruins.root",
    effects: [
      { kind: "GrantTreasury", amount: 4 },
      {
        kind: "GrantFactionEmblem",
        emblemId: "emblem_root",
        labelKey: "spore.emblem.root",
        effect: { kind: "FirstArrivalYieldMod", currency: "treasury", amount: 1, scope: "tile", stackKey: "emblem_root" },
      },
    ],
    tags: ["economy"],
    tier: 1,
  },
  {
    id: "spore_fang",
    labelKey: "spore.ruins.fang",
    effects: [
      { kind: "HealActorUnit", amount: 2 },
      {
        kind: "GrantFactionEmblem",
        emblemId: "emblem_fang",
        labelKey: "spore.emblem.fang",
        effect: { kind: "CombatAtkMod", delta: 1, appliesTo: "all_first", condition: "always", scope: "faction", stackKey: "emblem_fang" },
      },
    ],
    tags: ["combat"],
    tier: 1,
  },
])

export const SPORE_EMBLEM_OVERFLOW_FALLBACK = Object.freeze([
  { kind: "GrantTreasury", amount: 4 },
  { kind: "GrantScience", amount: 4 },
] as const)

export const SPORE_VEINS_RULESET = sealRuleset({
  id: SPORE_VEINS_RULESET_ID,
  schemaVersion: 1,
  baseConfig,
  unitArchetypes,
  tileSpecs,
  civilizations: SPORE_CIVILIZATIONS,
  ruinsPool: SPORE_RUINS_POOL,
  emblemOverflowFallback: SPORE_EMBLEM_OVERFLOW_FALLBACK,
  techOverrides: buildRulesetFromRuleConfig(baseConfig).techOverrides,
})

const scenario = sealScenario({
  id: SPORE_VEINS_SCENARIO_ID,
  schemaVersion: 1,
  boardLabel: "grid6x6_hex",
  graph: {
    kind: "hex",
    rows: 6,
    cols: 6,
    offset: "odd-r",
    terrain: GRID6X6_TERRAIN,
    landFeatures: withResourceTiles(GRID6X6_EXTRA_RESOURCE_PAIR),
  },
  capitals: GRID6X6_CAPITALS,
  initialUnits: GRID6X6_INITIAL_UNITS,
  initialOwners: GRID6X6_INITIAL_OWNERS,
  initialRoads: [],
  resourceSlots: { 1: "spore_nectar", 34: "spore_nectar", 11: "spore_chitin", 24: "spore_chitin", 4: "spore_sac", 31: "spore_sac" },
})

export const SPORE_VEINS_MANIFEST: CoreIslandManifest = Object.freeze({
  islandId: SPORE_VEINS_ISLAND_ID,
  ruleset: SPORE_VEINS_RULESET,
  scenario,
})
