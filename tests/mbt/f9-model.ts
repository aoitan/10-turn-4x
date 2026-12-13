// M14-WP2 F9（formal/f9_extension_effects.qnt・formal/witnesses/f9_witnesses.qnt）の定数・インスタンス・TS 側フィクスチャ。
// Quint 側の定数（発生元の表・三択プール・盤面・文明）と TS の定義がずれないよう、tests/mbt/f9-conformance.test.ts が
// .qnt のソースからも読み取って照合する。
import { computeDefinitionRevision } from "../../src/core/extension-types.ts"
import type { CoreIslandManifest, RuinsOptionDefinition, RulesetDefinition, ScenarioDefinition } from "../../src/core/extension-types.ts"
import type { NonEmblemInstantEffectSpec } from "../../src/core/effects.ts"
import { M10_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import { ISLAND_TILE_SPECS } from "../unit/helpers/m14-island-fixtures.ts"

export const F9_NONE = -99

// ===== ① 効果合成 =====

export type F9ComposeCategory = "combat" | "cost" | "threshold" | "yield" | "heal" | "road"
export type F9SourceKind = "base" | "terrain" | "feature" | "resource" | "facility" | "unit" | "civ" | "emblem" | "tech"

export interface F9Origin {
  readonly sourceKind: F9SourceKind
  readonly sourceId: string
  readonly kindRank: number
  readonly idRank: number
  readonly tile: number
}

export interface F9ComposeInstance {
  readonly category: F9ComposeCategory
  readonly origins: readonly F9Origin[]
  readonly keys: readonly string[]
  readonly tileCount: number
  readonly maxHp: number
  /** formal/f9_extension_effects.qnt の発生元の表の名前（ソース照合用）。 */
  readonly originsName: string
}

const o = (sourceKind: F9SourceKind, sourceId: string, kindRank: number, idRank: number, tile = 0): F9Origin =>
  Object.freeze({ sourceKind, sourceId, kindRank, idRank, tile })

export const F9_TWO_KEYS = Object.freeze(["key_a", "key_b"])

export const F9_ORIGIN_TABLES: Readonly<Record<string, readonly F9Origin[]>> = Object.freeze({
  COMBAT_ORIGINS: Object.freeze([
    o("feature", "tile:1:feature:Hill", 2, 1),
    o("resource", "tile:2:ore", 3, 2),
    o("resource", "tile:5:ore", 3, 3),
    o("emblem", "emblem:emblem_fang", 7, 0),
  ]),
  COST_ORIGINS: Object.freeze([o("resource", "tile:2:iron", 3, 1), o("resource", "tile:5:iron", 3, 2), o("civ", "civ:industrial", 6, 0)]),
  THRESHOLD_ORIGINS: Object.freeze([o("civ", "civ:economic", 6, 0), o("emblem", "emblem:emblem_gold", 7, 1), o("tech", "tech:Domestic", 8, 2)]),
  YIELD_ORIGINS: Object.freeze([
    o("resource", "tile:2:nectar", 3, 1, 0),
    o("facility", "tile:2:facility:Economic", 4, 0, 0),
    o("resource", "tile:5:nectar", 3, 2, 1),
  ]),
  HEAL_ORIGINS: Object.freeze([o("resource", "tile:2:nectar", 3, 1), o("unit", "unit:default", 5, 2), o("emblem", "emblem:emblem_pulse", 7, 0)]),
  KEYS_ORIGINS: Object.freeze([o("resource", "tile:2:ore", 3, 1), o("civ", "civ:military", 6, 0)]),
  ROAD_ORIGINS: Object.freeze([
    o("feature", "tile:3:feature:Forest", 2, 1),
    o("resource", "tile:3:spore", 3, 2),
    o("facility", "tile:3:facility:Economic", 4, 0),
  ]),
})

export const F9_FOUR_KEYS = Object.freeze(["key_a", "key_b", "key_c", "key_d"])

const compose = (category: F9ComposeCategory, originsName: string, tileCount = 1, keys: readonly string[] = F9_TWO_KEYS): F9ComposeInstance =>
  Object.freeze({ category, origins: F9_ORIGIN_TABLES[originsName]!, keys, tileCount, maxHp: 4, originsName })

export const F9_COMPOSE_INSTANCES: Readonly<Record<string, F9ComposeInstance>> = Object.freeze({
  f9_compose_combat: compose("combat", "COMBAT_ORIGINS"),
  f9_compose_keys: compose("combat", "KEYS_ORIGINS", 1, F9_FOUR_KEYS),
  f9_compose_cost: compose("cost", "COST_ORIGINS"),
  f9_compose_threshold: compose("threshold", "THRESHOLD_ORIGINS"),
  f9_compose_yield: compose("yield", "YIELD_ORIGINS", 2),
  f9_compose_heal: compose("heal", "HEAL_ORIGINS"),
  f9_compose_road: compose("road", "ROAD_ORIGINS"),
  f9_witnesses_combat: compose("combat", "COMBAT_ORIGINS"),
  f9_witnesses_yield: compose("yield", "YIELD_ORIGINS", 2),
  f9_witnesses_road: compose("road", "ROAD_ORIGINS"),
  f9_witnesses_heal: compose("heal", "HEAL_ORIGINS"),
})

// ===== 系統とインスタンス =====

export type F9Lane = "compose" | "emblem" | "turnend" | "civ" | "fog"

export const F9_INSTANCE_LANE: Readonly<Record<string, F9Lane>> = Object.freeze({
  ...Object.fromEntries(Object.keys(F9_COMPOSE_INSTANCES).map((k) => [k, "compose" as const])),
  f9_emblem: "emblem",
  f9_witnesses_emblem: "emblem",
  f9_turnend: "turnend",
  f9_witnesses_turnend: "turnend",
  f9_civ: "civ",
  f9_witnesses_civ: "civ",
  f9_fog: "fog",
  f9_witnesses_fog: "fog",
})

/** MBT トレースを生成する TLC 全探索インスタンス（scripts/generate-f9-traces.mjs と同じ並び）。 */
export const F9_MBT_INSTANCES = Object.freeze([
  "f9_compose_combat",
  "f9_compose_keys",
  "f9_compose_cost",
  "f9_compose_threshold",
  "f9_compose_yield",
  "f9_compose_heal",
  "f9_compose_road",
  "f9_emblem",
  "f9_turnend",
  "f9_civ",
  "f9_fog",
])

/** Witness → 生成元の main（scripts/f9-checks.mjs の F9_WITNESS_MAINS と同じ）。 */
export const F9_WITNESS_INSTANCE: Readonly<Record<string, string>> = Object.freeze({
  "W9-01": "f9_witnesses_combat",
  "W9-02": "f9_witnesses_yield",
  "W9-03": "f9_witnesses_road",
  "W9-04": "f9_witnesses_road",
  "W9-05": "f9_witnesses_combat",
  "W9-06": "f9_witnesses_heal",
  "W9-07": "f9_witnesses_emblem",
  "W9-08": "f9_witnesses_emblem",
  "W9-09": "f9_witnesses_emblem",
  "W9-10": "f9_witnesses_turnend",
  "W9-11": "f9_witnesses_turnend",
  "W9-12": "f9_witnesses_turnend",
  "W9-13": "f9_witnesses_turnend",
  "W9-14": "f9_witnesses_turnend",
  "W9-15": "f9_witnesses_turnend",
  "W9-16": "f9_witnesses_civ",
  "W9-17": "f9_witnesses_civ",
  "W9-18": "f9_witnesses_fog",
})

// ===== ② 紋章・三択 =====

export interface F9Card {
  readonly id: string
  readonly treasury: number
  readonly science: number
  readonly heal: number
  readonly emblem: string
}

const shellEffect = { kind: "CombatDefMod", delta: 1, scope: "faction", appliesTo: "all", stackKey: "emblem_shell" } as const

/** Quint の f9_emblem_machine.POOL（5件）と同じ内容の三択カード定義（宣言順の効果）。 */
export const F9_EMBLEM_POOL: readonly RuinsOptionDefinition[] = Object.freeze([
  { id: "emblem_shell", labelKey: "ruins.emblem_shell", effects: [{ kind: "GrantFactionEmblem", emblemId: "emblem_shell", labelKey: "emblem.shell", effect: shellEffect }] },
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
  {
    id: "emblem_spike",
    labelKey: "ruins.emblem_spike",
    effects: [
      { kind: "GrantScience", amount: 1 },
      {
        kind: "GrantFactionEmblem",
        emblemId: "emblem_spike",
        labelKey: "emblem.spike",
        effect: { kind: "CounterAtkMod", delta: 1, stackKey: "emblem_spike" },
      },
    ],
  },
  { id: "sage", labelKey: "ruins.sage", effects: [{ kind: "GrantScience", amount: 6 }, { kind: "HealActorUnit", amount: 2 }] },
])

export const F9_EMBLEM_MODEL_POOL: readonly F9Card[] = Object.freeze([
  { id: "emblem_shell", treasury: 0, science: 0, heal: 0, emblem: "emblem_shell" },
  { id: "emblem_fang", treasury: 2, science: 0, heal: 0, emblem: "emblem_fang" },
  { id: "emblem_crystal", treasury: 0, science: 0, heal: 0, emblem: "emblem_crystal" },
  { id: "emblem_spike", treasury: 0, science: 1, heal: 0, emblem: "emblem_spike" },
  { id: "sage", treasury: 0, science: 6, heal: 2, emblem: "" },
])

export const F9_FALLBACK: readonly NonEmblemInstantEffectSpec[] = Object.freeze([
  { kind: "GrantTreasury", amount: 4 },
  { kind: "GrantScience", amount: 4 },
])
export const F9_EMBLEM_INITIAL_HP = 1
export const F9_MAX_HP = 4
export const F9_EMBLEM_RNG_SEED = 20261214

// ===== 手番末の段階順序（f9_turnend_machine の盤面） =====

export const F9_TURNEND_CARDS: readonly RuinsOptionDefinition[] = Object.freeze([
  { id: "ruins_treasure", labelKey: "ruins.treasure", effects: [{ kind: "GrantTreasury", amount: 3 }] },
  { id: "ruins_sage", labelKey: "ruins.sage", effects: [{ kind: "GrantScience", amount: 1 }, { kind: "HealActorUnit", amount: 2 }] },
  { id: "ruins_shell", labelKey: "ruins.shell", effects: [{ kind: "GrantFactionEmblem", emblemId: "emblem_shell", labelKey: "emblem.shell", effect: shellEffect }] },
])
export const F9_TURNEND_MODEL_CARDS: readonly F9Card[] = Object.freeze([
  { id: "ruins_treasure", treasury: 3, science: 0, heal: 0, emblem: "" },
  { id: "ruins_sage", treasury: 0, science: 1, heal: 2, emblem: "" },
  { id: "ruins_shell", treasury: 0, science: 0, heal: 0, emblem: "emblem_shell" },
])

export const F9_TURNEND_BOARD = Object.freeze({
  ntiles: 11,
  sea: 10,
  forest: 1,
  capitalA: 0,
  capitalB: 7,
  nectarTile: 2,
  ruins: Object.freeze([4, 5]),
  adjacency: Object.freeze({
    0: [1, 2], 1: [0, 3], 2: [0, 3], 3: [1, 2, 4, 5, 10], 4: [3, 6], 5: [3, 6], 6: [4, 5, 7], 7: [6, 8, 9], 8: [7, 9], 9: [7, 8], 10: [3],
  } as Record<number, readonly number[]>),
  initialOwner: Object.freeze(["A", "A", "A", "N", "N", "N", "B", "B", "B", "B", "N"]),
  unitIds: Object.freeze(["A0", "A1", "A2"]),
})

type WithoutRevision<T> = Omit<T, "revision">
function withRevision<T extends { readonly revision: string }>(def: WithoutRevision<T>): T {
  return { ...def, revision: computeDefinitionRevision(def as unknown as Record<string, unknown>) } as unknown as T
}

/** F9 の文明（経済 -6・科学 -4・軍事の初期技術・偵察初回1歩）。f9_civ_machine と一致させる。 */
export const F9_CIVILIZATIONS: RulesetDefinition["civilizations"] = Object.freeze({
  none: { id: "none", labelKey: "civ.none", effects: [] },
  economic: { id: "economic", labelKey: "civ.economic", effects: [{ kind: "VictoryThresholdMod", target: "econTreasury", delta: -6, stackKey: "civ_economic" }] },
  science: { id: "science", labelKey: "civ.science", effects: [{ kind: "VictoryThresholdMod", target: "finalTechCost", delta: -4, stackKey: "civ_science" }] },
  military: { id: "military", labelKey: "civ.military", effects: [{ kind: "InitialTech", tech: "Combat" }] },
  scout: { id: "scout", labelKey: "civ.scout", effects: [{ kind: "FirstStepScout", mode: "first_step_once" }] },
})
export const F9_CIV_ECON_BASE = 90
export const F9_CIV_MEDIEVAL_BASE = 36

export const F9_RULESET: RulesetDefinition = withRevision<RulesetDefinition>({
  id: "f9_turnend_ruleset",
  schemaVersion: 1,
  baseConfig: createRuleConfig({
    ...M10_RULE_CONFIG,
    useBoardDefaultResourceVariants: false,
    ruinsChoiceEnabled: true,
    ruinsCandidateCount: 3,
    ruinsTribePoolEnabled: false,
    roundEndVictory: false,
    roundEndCapitalFall: false,
    roundEndEconomicLockIn: false,
    roundEndRefundScienceVp: false,
    roundEndSimultaneousDraw: false,
    fogEnabled: false,
    healAmount: 1,
    economicVictoryTreasury: F9_CIV_ECON_BASE,
    medievalTechCost: F9_CIV_MEDIEVAL_BASE,
    roadThreshold: 2,
  }),
  unitArchetypes: {
    default: {
      id: "default",
      maxHp: F9_MAX_HP,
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
  civilizations: F9_CIVILIZATIONS,
  ruinsPool: F9_TURNEND_CARDS,
  emblemOverflowFallback: F9_FALLBACK,
  techOverrides: {
    costs: { Combat: 6, Navigation: 6, Domestic: 6, Medieval: F9_CIV_MEDIEVAL_BASE },
    medievalRequiredTechs: 2,
    spreadDelayTurns: 2,
  },
})

const L = "Land" as const
const S = "Sea" as const

export const F9_SCENARIO: ScenarioDefinition = withRevision<ScenarioDefinition>({
  id: "f9_turnend_scenario",
  schemaVersion: 1,
  graph: {
    kind: "custom",
    terrain: [L, L, L, L, L, L, L, L, L, L, S],
    landFeatures: ["Plain", "Forest", "Resource", "Plain", "Ruins", "Ruins", "Plain", "Plain", "Plain", "Plain", "Plain"],
    adjacency: F9_TURNEND_BOARD.adjacency,
  },
  capitals: { A: 0, B: 7 },
  initialUnits: { A0: 0, A1: 1, B0: 8, B1: 9 },
  initialOwners: { A: [0, 1, 2], B: [6, 7, 8, 9] },
  initialRoads: [],
  resourceSlots: { 2: "nectar" },
})

export const F9_MANIFEST: CoreIslandManifest = Object.freeze({
  islandId: "f9_turnend_island",
  ruleset: F9_RULESET,
  scenario: F9_SCENARIO,
})

// ===== ④ 霧（小型浮島 tests/unit/helpers/m14-island-fixtures.ts） =====

export const F9_FOG = Object.freeze({ attacker: "A1", defender: "B1", defenderTile: 9, chitinTile: 13, attack: 3, counterAttack: 3 })
