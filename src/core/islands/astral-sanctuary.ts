// M14-WP4: 島1『星冠の白亜神域』(`astral_sanctuary`)。docs/spec/archipelago-flavor-and-islands.md §4。
// 検証役割: 表現（名称・ID・アセット）の全面差し替えと、`M10_RULE_CONFIG` ＋ `grid6x6_hex` の無劣化再現。
// 数値・盤面・初期配置・資源スロット・5部族三択は classic_mediterranean と完全一致させ、文明の ID・stackKey・名称キーだけを島固有にする。
import type { CivilizationDefinition, CoreIslandManifest } from "../extension-types.ts"
import { buildGrid6x6EquivalentScenario, buildM10EquivalentRuleset } from "./classic-mediterranean.ts"

export const ASTRAL_SANCTUARY_ISLAND_ID = "astral_sanctuary"
export const ASTRAL_SANCTUARY_RULESET_ID = "astral_sanctuary_m10"
export const ASTRAL_SANCTUARY_SCENARIO_ID = "astral_sanctuary_6x6"

/** 島1の5文明（メカニズムは M10 文明と同一。§4.1）。 */
export const ASTRAL_CIVILIZATIONS: Readonly<Record<string, CivilizationDefinition>> = Object.freeze({
  astral_none: { id: "astral_none", labelKey: "astral.civ.none", effects: [] },
  astral_military: { id: "astral_military", labelKey: "astral.civ.military", effects: [{ kind: "InitialTech", tech: "Combat" }] },
  astral_economic: {
    id: "astral_economic",
    labelKey: "astral.civ.economic",
    effects: [{ kind: "VictoryThresholdMod", target: "econTreasury", delta: -6, stackKey: "civ_econ_threshold" }],
  },
  astral_science: {
    id: "astral_science",
    labelKey: "astral.civ.science",
    effects: [{ kind: "VictoryThresholdMod", target: "finalTechCost", delta: -4, stackKey: "civ_sci_threshold" }],
  },
  astral_scout: { id: "astral_scout", labelKey: "astral.civ.scout", effects: [{ kind: "FirstStepScout", mode: "first_step_once" }] },
})

/** classic の文明 ID → 島1の文明 ID（等価性テスト用の対応表）。 */
export const ASTRAL_CIVILIZATION_OF_CLASSIC: Readonly<Record<string, string>> = Object.freeze({
  none: "astral_none",
  military: "astral_military",
  economic: "astral_economic",
  science: "astral_science",
  scout: "astral_scout",
})

export const ASTRAL_SANCTUARY_MANIFEST: CoreIslandManifest = Object.freeze({
  islandId: ASTRAL_SANCTUARY_ISLAND_ID,
  ruleset: buildM10EquivalentRuleset(ASTRAL_SANCTUARY_RULESET_ID, ASTRAL_CIVILIZATIONS),
  scenario: buildGrid6x6EquivalentScenario(ASTRAL_SANCTUARY_SCENARIO_ID),
})
