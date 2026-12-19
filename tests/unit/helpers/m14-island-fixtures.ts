// M14-WP1 テスト用の小型浮島フィクスチャ（島3相当の効果束を持つ 4×4 ヘクス）。
// 盤面（odd-r、タイルID = row * 4 + col）:
//   行0:  0森 1森 2資源 3海
//   行1:   4A首都 5 6遺跡 7
//   行2:  8丘 9遺跡 10 11B首都
//   行3:   12山 13資源 14森 15
// A0=4・A1=5、B0=11・B1=10。A 初期領有 [0, 4]、B 初期領有 [11, 15]。マス 5 に初期道路（traffic 2 = 平地の実効道路閾値。M14-A1-M2）。
import { computeDefinitionRevision } from "../../../src/core/extension-types.ts"
import type {
  CoreIslandManifest,
  RulesetDefinition,
  ScenarioDefinition,
  TileSpecDefinition,
} from "../../../src/core/extension-types.ts"
import { M10_RULE_CONFIG, createRuleConfig } from "../../../src/core/ruleset.ts"
import type { RuleConfig } from "../../../src/core/ruleset.ts"

type WithoutRevision<T> = Omit<T, "revision">

/** revision を内容ハッシュで埋める。 */
export function withRevision<T extends { readonly revision: string }>(def: WithoutRevision<T>): T {
  return { ...def, revision: computeDefinitionRevision(def as unknown as Record<string, unknown>) } as unknown as T
}

export const ISLAND_BASE_CONFIG: RuleConfig = createRuleConfig({
  ...M10_RULE_CONFIG,
  useBoardDefaultResourceVariants: false,
  ruinsChoiceEnabled: true,
  ruinsCandidateCount: 3,
  ruinsTribePoolEnabled: false,
  roadThreshold: 2,
})

export const ISLAND_TILE_SPECS: Readonly<Record<string, TileSpecDefinition>> = {
  "feature:Forest": {
    id: "feature:Forest",
    passable: true,
    effects: [
      { kind: "CombatDefMod", delta: 1, scope: "tile", appliesTo: "first_and_ranged_counter", stackKey: "terrain_forest" },
      { kind: "RoadThresholdOverride", threshold: 1, stackKey: "spore_forest_road" },
    ],
  },
  "feature:Hill": {
    id: "feature:Hill",
    passable: true,
    effects: [
      { kind: "CombatAtkMod", delta: 1, appliesTo: "all_first", condition: "stationedHill", scope: "tile", stackKey: "terrain_hill" },
    ],
  },
  "feature:Ruins": { id: "feature:Ruins", passable: true, effects: [] },
  "feature:Resource": { id: "feature:Resource", passable: true, effects: [] },
  "facility:Defense": {
    id: "facility:Defense",
    passable: true,
    effects: [{ kind: "CombatDefMod", delta: 1, scope: "tile", appliesTo: "first_and_ranged_counter", stackKey: "facility_defense" }],
  },
  Resource: { id: "Resource", passable: true, firstArrivalYield: { treasury: 1 }, stableYield: { treasury: 2, enclaveTreasury: 1, science: 0, enclaveScience: 0 }, effects: [] },
  nectar: {
    id: "nectar",
    passable: true,
    firstArrivalYield: { treasury: 1 },
    stableYield: { treasury: 1, enclaveTreasury: 0, science: 0, enclaveScience: 0 },
    effects: [{ kind: "AutoHealMod", delta: 1, scope: "connectedEmpire", stackKey: "nectar_heal" }],
  },
  chitin: {
    id: "chitin",
    passable: true,
    effects: [{ kind: "CombatDefMod", delta: 1, scope: "connectedEmpire", appliesTo: "all", stackKey: "chitin_def" }],
  },
}

export function makeIslandRuleset(overrides: Partial<WithoutRevision<RulesetDefinition>> = {}): RulesetDefinition {
  const base: WithoutRevision<RulesetDefinition> = {
    id: "test_spore_isle",
    schemaVersion: 1,
    baseConfig: ISLAND_BASE_CONFIG,
    unitArchetypes: {
      default: {
        id: "default",
        maxHp: 4,
        attackPower: 3,
        moveLimit: 3,
        rangedAttackPower: 2,
        rangedCounterPower: 2,
        recruitCost: 8,
        effects: [
          { kind: "TerrainRegenerate", feature: "Forest", amount: 1 },
          { kind: "CaptureHeal", amount: 1 },
        ],
      },
    },
    tileSpecs: ISLAND_TILE_SPECS,
    civilizations: {
      none: { id: "none", labelKey: "civ.none", effects: [] },
      military: { id: "military", labelKey: "civ.military", effects: [{ kind: "InitialTech", tech: "Combat" }] },
      economic: {
        id: "economic",
        labelKey: "civ.economic",
        effects: [{ kind: "VictoryThresholdMod", target: "econTreasury", delta: -6, stackKey: "civ_economic" }],
      },
      venom: {
        id: "venom",
        labelKey: "civ.venom",
        effects: [{ kind: "IgnoreTerrainDefense", amount: 1, stackKey: "civ_venom_ignore_terrain" }],
      },
    },
    ruinsPool: [
      {
        id: "emblem_shell",
        labelKey: "ruins.emblem_shell",
        effects: [
          {
            kind: "GrantFactionEmblem",
            emblemId: "emblem_shell",
            labelKey: "emblem.shell",
            effect: { kind: "CombatDefMod", delta: 1, scope: "faction", appliesTo: "all", stackKey: "emblem_shell" },
          },
        ],
      },
      {
        id: "emblem_fang",
        labelKey: "ruins.emblem_fang",
        effects: [
          { kind: "GrantTreasury", amount: 2 },
          {
            kind: "GrantFactionEmblem",
            emblemId: "emblem_fang",
            labelKey: "emblem.fang",
            effect: { kind: "CombatAtkMod", delta: 1, appliesTo: "all_first", scope: "faction", stackKey: "emblem_fang" },
          },
        ],
      },
      {
        id: "emblem_crystal",
        labelKey: "ruins.emblem_crystal",
        effects: [
          {
            kind: "GrantFactionEmblem",
            emblemId: "emblem_crystal",
            labelKey: "emblem.crystal",
            effect: { kind: "YieldMod", currency: "science", connected: 1, enclave: 0, scope: "capital", stackKey: "emblem_crystal" },
          },
        ],
      },
      { id: "treasure", labelKey: "ruins.treasure", effects: [{ kind: "GrantTreasury", amount: 6 }] },
      { id: "sage", labelKey: "ruins.sage", effects: [{ kind: "GrantScience", amount: 6 }, { kind: "HealActorUnit", amount: 2 }] },
    ],
    emblemOverflowFallback: [
      { kind: "GrantTreasury", amount: 4 },
      { kind: "GrantScience", amount: 4 },
    ],
    techOverrides: {
      costs: { Combat: 6, Navigation: 6, Domestic: 6, Medieval: 36 },
      medievalRequiredTechs: 2,
      spreadDelayTurns: 2,
    },
  }
  return withRevision<RulesetDefinition>({ ...base, ...overrides })
}

const L = "Land" as const
const S = "Sea" as const
const M = "Mountain" as const

export function makeIslandScenario(overrides: Partial<WithoutRevision<ScenarioDefinition>> = {}): ScenarioDefinition {
  const base: WithoutRevision<ScenarioDefinition> = {
    id: "test_spore_scenario",
    schemaVersion: 1,
    graph: {
      kind: "hex",
      rows: 4,
      cols: 4,
      offset: "odd-r",
      terrain: [L, L, L, S, L, L, L, L, L, L, L, L, M, L, L, L],
      landFeatures: [
        "Forest", "Forest", "Resource", "Plain",
        "Plain", "Plain", "Ruins", "Plain",
        "Hill", "Ruins", "Plain", "Plain",
        "Plain", "Resource", "Forest", "Plain",
      ],
    },
    capitals: { A: 4, B: 11 },
    initialUnits: { A0: 4, A1: 5, B0: 11, B1: 10 },
    initialOwners: { A: [0, 4], B: [11, 15] },
    initialRoads: [{ tileId: 5, traffic: 2 }],
    resourceSlots: { 2: "nectar", 13: "nectar" },
  }
  return withRevision<ScenarioDefinition>({ ...base, ...overrides })
}

export function makeIslandManifest(
  overrides: { ruleset?: RulesetDefinition; scenario?: ScenarioDefinition; requireThreeChoiceRuins?: boolean } = {},
): CoreIslandManifest {
  return {
    islandId: "test_spore_island",
    ruleset: overrides.ruleset ?? makeIslandRuleset(),
    scenario: overrides.scenario ?? makeIslandScenario(),
    ...(overrides.requireThreeChoiceRuins !== undefined ? { requireThreeChoiceRuins: overrides.requireThreeChoiceRuins } : {}),
  }
}
