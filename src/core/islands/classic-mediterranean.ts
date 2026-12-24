// M14-WP4: 互換・回帰ベースライン島 `classic_mediterranean`（docs/spec/archipelago-flavor-and-islands.md §7）。
// `M10_RULE_CONFIG` ＋ `grid6x6_hex` と完全に等価な Ruleset / Scenario をデータとして表す（§4.5 の写像表を使う）。
// 島1（astral-sanctuary.ts）・島2・島3 が共有する 6×6 点対称の骨格データと、改訂ハッシュ封印の補助もここに置く。
import { computeDefinitionRevision } from "../extension-types.ts"
import type { CivilizationDefinition, CoreIslandManifest, RulesetDefinition, ScenarioDefinition } from "../extension-types.ts"
import { DEFAULT_RULE_CONFIG } from "../ruleset.ts"
import type { LandFeature, Terrain, TileId } from "../types.ts"
import { CLASSIC_CIVILIZATION_DEFINITIONS, buildRulesetFromRuleConfig } from "./classic-compat.ts"

export const CLASSIC_MEDITERRANEAN_ISLAND_ID = "classic_mediterranean"
export const CLASSIC_MEDITERRANEAN_RULESET_ID = "classic_mediterranean_m10"
export const CLASSIC_MEDITERRANEAN_SCENARIO_ID = "classic_mediterranean_6x6"

// ---- 改訂ハッシュの封印（B-03: revision を除いた内容の canonicalJson → FNV-1a） ----

/** revision を除いた Ruleset 本体から、内容ハッシュを持つ凍結 Ruleset を作る。 */
export function sealRuleset(body: Omit<RulesetDefinition, "revision">): RulesetDefinition {
  return Object.freeze({ ...body, revision: computeDefinitionRevision(body) })
}

/** revision を除いた Scenario 本体から、内容ハッシュを持つ凍結 Scenario を作る。 */
export function sealScenario(body: Omit<ScenarioDefinition, "revision">): ScenarioDefinition {
  return Object.freeze({ ...body, revision: computeDefinitionRevision(body) })
}

// ---- 6×6 点対称骨格（grid6x6_hex と同一。上半 18 マスを反転して下半を作る） ----

const L: Terrain = "Land"
const S: Terrain = "Sea"
const M: Terrain = "Mountain"
const P: LandFeature = "Plain"
const F: LandFeature = "Forest"
const H: LandFeature = "Hill"
const R: LandFeature = "Resource"
const U: LandFeature = "Ruins"

const pointSymmetric = <T>(top: readonly T[]): readonly T[] => Object.freeze([...top, ...[...top].reverse()])

/** 中央 2 行は両端だけが陸路の内海。A 首都 2・B 首都 33。 */
export const GRID6X6_TERRAIN: readonly Terrain[] = pointSymmetric<Terrain>([
  ...[L, L, L, L, L, L],
  ...[L, L, L, S, L, L],
  ...[L, M, S, S, M, L],
])

export const GRID6X6_LAND_FEATURES: readonly LandFeature[] = pointSymmetric<LandFeature>([
  ...[P, R, P, F, P, H],
  ...[U, F, P, P, H, R],
  ...[F, P, P, P, P, U],
])

export const GRID6X6_CAPITALS = Object.freeze({ A: 2, B: 33 })
export const GRID6X6_INITIAL_UNITS = Object.freeze({ A0: 2, A1: 1, B0: 33, B1: 34 } as const)
export const GRID6X6_INITIAL_OWNERS = Object.freeze({ A: Object.freeze([1, 2, 8]), B: Object.freeze([27, 33, 34]) })

/** 6×6 骨格で新たに資源マスにする点対称ペア（島2・島3 の3種目の資源。M10 盤の資源は 1/34 と 11/24）。 */
export const GRID6X6_EXTRA_RESOURCE_PAIR: readonly [TileId, TileId] = Object.freeze([4, 31] as const)

/** 骨格の特徴配列の指定マスを Resource に置き換えた配列を返す。 */
export function withResourceTiles(tiles: readonly TileId[]): readonly LandFeature[] {
  return Object.freeze(GRID6X6_LAND_FEATURES.map((f, t) => (tiles.includes(t) ? R : f)))
}

/** `M10_RULE_CONFIG` の defaultResourceVariants と同じ配置を、資源スロット ID で表す。 */
export const CLASSIC_RESOURCE_SLOTS: Readonly<Record<TileId, string>> = Object.freeze({
  1: "iron_recruit_0t",
  34: "iron_recruit_0t",
  11: "ore_front",
  24: "ore_front",
})

/** grid6x6_hex と同じ盤面の Scenario を作る（ID だけを差し替える）。 */
export function buildGrid6x6EquivalentScenario(id: string): ScenarioDefinition {
  return sealScenario({
    id,
    schemaVersion: 1,
    boardLabel: "grid6x6_hex",
    graph: { kind: "hex", rows: 6, cols: 6, offset: "odd-r", terrain: GRID6X6_TERRAIN, landFeatures: GRID6X6_LAND_FEATURES },
    capitals: GRID6X6_CAPITALS,
    initialUnits: GRID6X6_INITIAL_UNITS,
    initialOwners: GRID6X6_INITIAL_OWNERS,
    initialRoads: [],
    resourceSlots: CLASSIC_RESOURCE_SLOTS,
  })
}

/**
 * `M10_RULE_CONFIG` と完全等価な Ruleset を作る（タイル種表・アーキタイプ・遺跡プール・技術メタ・基礎値は互換写像そのまま）。
 * 文明だけを差し替えられる（島1は ID と stackKey の命名を島固有にする）。
 */
export function buildM10EquivalentRuleset(
  id: string,
  civilizations: Readonly<Record<string, CivilizationDefinition>> = CLASSIC_CIVILIZATION_DEFINITIONS,
): RulesetDefinition {
  const { revision: _revision, ...body } = buildRulesetFromRuleConfig(DEFAULT_RULE_CONFIG)
  return sealRuleset({ ...body, id, civilizations })
}

export const CLASSIC_MEDITERRANEAN_MANIFEST: CoreIslandManifest = Object.freeze({
  islandId: CLASSIC_MEDITERRANEAN_ISLAND_ID,
  ruleset: buildM10EquivalentRuleset(CLASSIC_MEDITERRANEAN_RULESET_ID),
  scenario: buildGrid6x6EquivalentScenario(CLASSIC_MEDITERRANEAN_SCENARIO_ID),
})
