// M14-WP4: 島2『黒煙の歯車要塞島』(`ferro_cogs`)。docs/spec/archipelago-flavor-and-islands.md §5。
// 検証役割: 盤面・地形・ユニット基本性能・パラメータ・三択ボーナスの変更だけで別の戦略ゲームを作る（新規効果プリミティブなし）。
// 数値は【仮・要シム検証】（WP-5 で調整確定）。
import type {
  CivilizationDefinition,
  CoreIslandManifest,
  RuinsOptionDefinition,
  TileSpecDefinition,
  UnitArchetypeDefinition,
} from "../extension-types.ts"
import { DEFAULT_UNIT_ARCHETYPE_ID, facilitySpecId, featureSpecId } from "../extension-types.ts"
import { M10_RULE_CONFIG, createRuleConfig } from "../ruleset.ts"
import type { Terrain } from "../types.ts"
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

export const FERRO_COGS_ISLAND_ID = "ferro_cogs"
export const FERRO_COGS_RULESET_ID = "ferro_cogs_v1"
export const FERRO_COGS_SCENARIO_ID = "ferro_cogs_6x6"

/** 中央の蒸気峡谷に架かる 2 本の鉄橋（点対称ペア 15 ↔ 20）。海ではなく陸（Land）で、初期道路を敷く（M-01）。 */
export const FERRO_BRIDGE_TILES: readonly [number, number] = Object.freeze([15, 20] as const)

const baseConfig = createRuleConfig({
  ...M10_RULE_CONFIG,
  // 重装・低機動（アーキタイプと同値。createInitialStateFromIsland は既定アーキタイプを RuleConfig へ写す）
  initialHp: 6,
  attackPower: 4,
  moveLimit: 2,
  rangedAttackPower: 3,
  rangedCounterPower: 2,
  recruitCost: 10,
  // 高速インフラ・低コスト建設
  roadThreshold: 1,
  economicFacilityCost: 4,
  scienceFacilityCost: 5,
  defenseFacilityCost: 4,
  economicFacilityIncome: 2,
  scienceFacilityOutput: 2,
  // 勝利条件の数値（仮）
  economicVictoryTiles: 7,
  economicVictoryTreasury: 96,
  medievalTechCost: 34,
  // 資源配置は Scenario の資源スロットで表す
  useBoardDefaultResourceVariants: false,
})

const legacyTiles = buildLegacyTileSpecs(baseConfig)
const inherited = (id: string): TileSpecDefinition => legacyTiles[id]

const tileSpecs: Readonly<Record<string, TileSpecDefinition>> = Object.freeze({
  [featureSpecId("Forest")]: inherited(featureSpecId("Forest")),
  [featureSpecId("Hill")]: inherited(featureSpecId("Hill")),
  [featureSpecId("Ruins")]: inherited(featureSpecId("Ruins")),
  [featureSpecId("Resource")]: inherited(featureSpecId("Resource")),
  [facilitySpecId("Defense")]: inherited(facilitySpecId("Defense")),
  // 石炭坑（経済系）
  coal_pit: {
    id: "coal_pit",
    passable: true,
    firstArrivalYield: { treasury: 1 },
    stableYield: { treasury: 1, enclaveTreasury: 0, science: 0, enclaveScience: 0 },
    effects: [{ kind: "YieldMod", currency: "treasury", connected: 1, enclave: 0, scope: "tile", stackKey: "coal_yield" }],
  },
  // 重鋼炉（軍事・徴兵割引系）
  heavy_furnace: {
    id: "heavy_furnace",
    passable: true,
    firstArrivalYield: { treasury: 1 },
    effects: [{ kind: "ConnectedCostDiscount", target: "recruit", discount: 2, stackKey: "furnace_recruit_discount" }],
  },
  // 高圧鉱脈（科学系）
  pressure_vein: {
    id: "pressure_vein",
    passable: true,
    firstArrivalYield: { science: 1 },
    stableYield: { treasury: 0, enclaveTreasury: 0, science: 1, enclaveScience: 1 },
    effects: [{ kind: "YieldMod", currency: "science", connected: 1, enclave: 0, scope: "tile", stackKey: "vein_sci_yield" }],
  },
})

const unitArchetypes: Readonly<Record<string, UnitArchetypeDefinition>> = Object.freeze({
  [DEFAULT_UNIT_ARCHETYPE_ID]: {
    id: DEFAULT_UNIT_ARCHETYPE_ID,
    maxHp: 6,
    attackPower: 4,
    moveLimit: 2,
    rangedAttackPower: 3,
    rangedCounterPower: 2,
    recruitCost: 10,
    effects: [],
  },
})

/** 5 文明（§5.1）。 */
export const FERRO_CIVILIZATIONS: Readonly<Record<string, CivilizationDefinition>> = Object.freeze({
  ferro_none: { id: "ferro_none", labelKey: "ferro.civ.none", effects: [] },
  ferro_military: { id: "ferro_military", labelKey: "ferro.civ.military", effects: [{ kind: "InitialTech", tech: "Combat" }] },
  ferro_economic: {
    id: "ferro_economic",
    labelKey: "ferro.civ.economic",
    effects: [{ kind: "VictoryThresholdMod", target: "econTreasury", delta: -8, stackKey: "civ_econ_threshold" }],
  },
  ferro_science: {
    id: "ferro_science",
    labelKey: "ferro.civ.science",
    effects: [{ kind: "VictoryThresholdMod", target: "finalTechCost", delta: -4, stackKey: "civ_sci_threshold" }],
  },
  ferro_scout: { id: "ferro_scout", labelKey: "ferro.civ.scout", effects: [{ kind: "FirstStepScout", mode: "first_step_once" }] },
})

/** 工業三択 5 種（宣言順。§5.3 の表）。 */
const ruinsPool: readonly RuinsOptionDefinition[] = Object.freeze([
  { id: "ferro_old_vault", labelKey: "ferro.ruins.old_vault", effects: [{ kind: "GrantTreasury", amount: 8 }], tags: ["economy"], tier: 1 },
  { id: "ferro_blueprint", labelKey: "ferro.ruins.blueprint", effects: [{ kind: "GrantScience", amount: 8 }], tags: ["science"], tier: 1 },
  {
    id: "ferro_field_repair",
    labelKey: "ferro.ruins.field_repair",
    effects: [{ kind: "GrantTreasury", amount: 4 }, { kind: "HealActorUnit", amount: 4 }],
    tags: ["combat"],
    tier: 1,
  },
  {
    id: "ferro_guild_aid",
    labelKey: "ferro.ruins.guild_aid",
    effects: [{ kind: "GrantTreasury", amount: 4 }, { kind: "GrantScience", amount: 4 }],
    tags: ["economy", "science"],
    tier: 1,
  },
  {
    id: "ferro_emergency_freight",
    labelKey: "ferro.ruins.emergency_freight",
    effects: [{ kind: "GrantTreasury", amount: 6 }, { kind: "HealActorUnit", amount: 2 }],
    tags: ["economy", "combat"],
    tier: 1,
  },
])

const ruleset = sealRuleset({
  id: FERRO_COGS_RULESET_ID,
  schemaVersion: 1,
  baseConfig,
  unitArchetypes,
  tileSpecs,
  civilizations: FERRO_CIVILIZATIONS,
  ruinsPool,
  // 島2は紋章を持たないため実際には発動しない
  emblemOverflowFallback: [{ kind: "GrantTreasury", amount: 4 }, { kind: "GrantScience", amount: 4 }],
  techOverrides: buildRulesetFromRuleConfig(baseConfig).techOverrides,
})

const [BRIDGE_A, BRIDGE_B] = FERRO_BRIDGE_TILES
const terrain: readonly Terrain[] = Object.freeze(GRID6X6_TERRAIN.map((t, i): Terrain => (i === BRIDGE_A || i === BRIDGE_B ? "Land" : t)))

const scenario = sealScenario({
  id: FERRO_COGS_SCENARIO_ID,
  schemaVersion: 1,
  boardLabel: "grid6x6_hex",
  graph: {
    kind: "hex",
    rows: 6,
    cols: 6,
    offset: "odd-r",
    terrain,
    landFeatures: withResourceTiles(GRID6X6_EXTRA_RESOURCE_PAIR),
  },
  capitals: GRID6X6_CAPITALS,
  initialUnits: GRID6X6_INITIAL_UNITS,
  initialOwners: GRID6X6_INITIAL_OWNERS,
  initialRoads: [
    { tileId: BRIDGE_A, traffic: 1 },
    { tileId: BRIDGE_B, traffic: 1 },
  ],
  resourceSlots: { 1: "heavy_furnace", 34: "heavy_furnace", 11: "pressure_vein", 24: "pressure_vein", 4: "coal_pit", 31: "coal_pit" },
})

export const FERRO_COGS_MANIFEST: CoreIslandManifest = Object.freeze({
  islandId: FERRO_COGS_ISLAND_ID,
  ruleset,
  scenario,
})
