// M9: 勢力別文明ボーナスプリセット（非累積・小規模特化 4 系統 + 無印）。
import { createRuleConfig } from "./ruleset.ts"
import type { RuleConfig, ScoutVisionMode } from "./ruleset.ts"
import type { PlayerId, TechId } from "./types.ts"

export const CIVILIZATION_IDS = Object.freeze(["none", "military", "economic", "science", "scout"] as const)
export type CivilizationId = (typeof CIVILIZATION_IDS)[number]

export interface CivilizationSpec {
  readonly id: CivilizationId
  readonly name: string
  readonly shortEffect: string
  readonly description: string
  readonly initialTechs: readonly TechId[]
  readonly economicTreasuryDiscount: number
  readonly medievalCostDiscount: number
  readonly scoutVisionMode: ScoutVisionMode
}

const MILITARY_TECHS: readonly TechId[] = Object.freeze(["Combat"])
const NO_TECHS: readonly TechId[] = Object.freeze([])

export const CIVILIZATION_SPECS: Readonly<Record<CivilizationId, CivilizationSpec>> = Object.freeze({
  none: Object.freeze({
    id: "none",
    name: "無印（標準）",
    shortEffect: "補正なし",
    description: "文明ボーナスなし（標準ルール）。",
    initialTechs: NO_TECHS,
    economicTreasuryDiscount: 0,
    medievalCostDiscount: 0,
    scoutVisionMode: "standard",
  }),
  military: Object.freeze({
    id: "military",
    name: "軍事文明",
    shortEffect: "初期:戦闘技術",
    description: "初期技術として「戦闘」を所持（長距離攻撃・防衛施設可、首都自動防衛なし、相手へ自動伝播なし）。",
    initialTechs: MILITARY_TECHS,
    economicTreasuryDiscount: 0,
    medievalCostDiscount: 0,
    scoutVisionMode: "standard",
  }),
  economic: Object.freeze({
    id: "economic",
    name: "経済文明",
    shortEffect: "経済必要資金-6",
    description: "経済勝利の必要資金を -6 軽減（標準 90→84）。",
    initialTechs: NO_TECHS,
    economicTreasuryDiscount: 6,
    medievalCostDiscount: 0,
    scoutVisionMode: "standard",
  }),
  science: Object.freeze({
    id: "science",
    name: "科学文明",
    shortEffect: "中世コスト-4",
    description: "中世技術の解禁コストを -4 軽減（標準 36→32）。",
    initialTechs: NO_TECHS,
    economicTreasuryDiscount: 0,
    medievalCostDiscount: 4,
    scoutVisionMode: "standard",
  }),
  scout: Object.freeze({
    id: "scout",
    name: "偵察文明",
    shortEffect: "初回1歩周囲視界",
    description: "手番の最初の1歩目（1体のみ）で、到着マスの隣接マスまで霧が晴れる。",
    initialTechs: NO_TECHS,
    economicTreasuryDiscount: 0,
    medievalCostDiscount: 0,
    scoutVisionMode: "first_step_once",
  }),
})

export function getCivilizationSpec(id: CivilizationId): CivilizationSpec {
  return CIVILIZATION_SPECS[id]
}

/** RuleConfig の勢力別フィールドから該当する文明 ID を逆引きする。一致しなければ "none"。 */
export function civilizationOfConfig(config: RuleConfig, player: PlayerId): CivilizationId {
  const initialTechs = config.playerInitialTechs[player]
  const econDisc = config.playerEconomicTreasuryDiscount[player]
  const sciDisc = config.playerMedievalCostDiscount[player]
  const vision = config.playerScoutVisionMode[player]
  return (
    CIVILIZATION_IDS.find((id) => {
      if (id === "none") return false
      const spec = CIVILIZATION_SPECS[id]
      return (
        spec.economicTreasuryDiscount === econDisc &&
        spec.medievalCostDiscount === sciDisc &&
        spec.scoutVisionMode === vision &&
        spec.initialTechs.length === initialTechs.length &&
        spec.initialTechs.every((t, i) => initialTechs[i] === t)
      )
    }) ?? "none"
  )
}

function baseHasNeutralCivFields(base: RuleConfig): boolean {
  return (
    base.playerInitialTechs.A.length === 0 &&
    base.playerInitialTechs.B.length === 0 &&
    base.playerEconomicTreasuryDiscount.A === 0 &&
    base.playerEconomicTreasuryDiscount.B === 0 &&
    base.playerMedievalCostDiscount.A === 0 &&
    base.playerMedievalCostDiscount.B === 0 &&
    base.playerScoutVisionMode.A === "standard" &&
    base.playerScoutVisionMode.B === "standard"
  )
}

/** 勢力 A / B の選択文明を RuleConfig へ反映する。両者無印かつ base が無印なら同一参照を返す。 */
export function applyCivilizationsToConfig(
  base: RuleConfig,
  civilizations: Readonly<Record<PlayerId, CivilizationId>>,
): RuleConfig {
  if (civilizations.A === "none" && civilizations.B === "none" && baseHasNeutralCivFields(base)) {
    return base
  }
  const specA = CIVILIZATION_SPECS[civilizations.A]
  const specB = CIVILIZATION_SPECS[civilizations.B]
  return createRuleConfig({
    ...base,
    playerInitialTechs: Object.freeze({ A: specA.initialTechs, B: specB.initialTechs }),
    playerEconomicTreasuryDiscount: Object.freeze({ A: specA.economicTreasuryDiscount, B: specB.economicTreasuryDiscount }),
    playerMedievalCostDiscount: Object.freeze({ A: specA.medievalCostDiscount, B: specB.medievalCostDiscount }),
    playerScoutVisionMode: Object.freeze({ A: specA.scoutVisionMode, B: specB.scoutVisionMode }),
  })
}
