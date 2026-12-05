// M7a: オフライン探索シミュレータの共通型（docs/decisions/decision-log.md §15 M7a-01）。
// 情報前提（InfoRegime）と霧設定（fogEnabled）を、試合結果・掃引サマリ・抽出リプレイのすべてに持たせる。
// 純粋な型と定数だけ。IO・時刻・乱数に依存しない。
import type { AiCommand } from "../core/ai.ts"
import type { RuleConfig } from "../core/ruleset.ts"
import type { PlayerId, TechId, VictoryReason, Winner } from "../core/types.ts"
import type { SimBoardId } from "./experimental-boards.ts"

export const INFO_REGIMES = ["full_info_ignores_fog", "observation_only_fog_on", "observation_only_fog_off"] as const
export type InfoRegime = (typeof INFO_REGIMES)[number]

const INFO_REGIME_LABELS_JA: Readonly<Record<InfoRegime, string>> = Object.freeze({
  full_info_ignores_fog: "全情報 MCTS（霧無視・EngineState 直接探索）",
  observation_only_fog_on: "観測のみ（霧あり遵守・非チート）",
  observation_only_fog_off: "観測のみ（霧なし公開盤面）",
})

export function formatInfoRegimeJa(regime: InfoRegime): string {
  return INFO_REGIME_LABELS_JA[regime]
}

export const SIM_POLICY_NAMES = ["heuristic", "noisy-heuristic", "mcts-fullinfo"] as const
export type SimPolicyName = (typeof SIM_POLICY_NAMES)[number]

export type SweepGroupId = "baseline" | "resource" | "ruins" | "econ-treasury" | "econ-tiles"

/** 既定の掃引は SweepGroupId、--variants で渡すカスタム条件は任意のグループ名（既定 "custom"）。 */
export const CUSTOM_GROUP_ID = "custom"

export interface RuleSweepVariant {
  readonly id: string
  readonly group: string
  readonly label: string
  readonly description: string
  readonly fogEnabled: boolean
  readonly configOverrides: Partial<RuleConfig>
}

export interface SimMatchResult {
  readonly seed: number
  readonly boardId: SimBoardId
  readonly variantId: string
  readonly configOverrides: Partial<RuleConfig>
  readonly fogEnabled: boolean
  readonly infoRegime: InfoRegime
  readonly policyA: SimPolicyName
  readonly policyB: SimPolicyName
  readonly winner: Winner
  readonly victoryReason: VictoryReason
  readonly turns: number
  readonly totalCommands: number
  readonly vpA: number
  readonly vpB: number
  /** 勢力ごとの終局時点の取得技術（中世を含む）。 */
  readonly techsUnlocked: Readonly<Record<PlayerId, readonly TechId[]>>
  readonly facilitiesBuilt: number
  readonly recruitCount: number
  readonly recruitMisfireCount: number
  readonly researchCount: number
  readonly ruinsExplored: number
  readonly commands: readonly AiCommand[]
}

export type ReplayKind = "shortest-win" | "largest-vp-gap" | "notable-win-reason"

export interface ExtractedReplay {
  readonly kind: ReplayKind
  readonly title: string
  readonly seed: number
  readonly boardId: SimBoardId
  readonly variantId: string
  readonly configOverrides: Partial<RuleConfig>
  readonly fogEnabled: boolean
  readonly infoRegime: InfoRegime
  readonly winner: Winner
  readonly victoryReason: VictoryReason
  readonly turns: number
  readonly vpA: number
  readonly vpB: number
  readonly commands: readonly AiCommand[]
}

export interface VariantSweepSummary {
  readonly variant: RuleSweepVariant
  readonly infoRegime: InfoRegime
  readonly fogEnabled: boolean
  readonly games: number
  readonly winsA: number
  readonly winsB: number
  readonly draws: number
  readonly winRateA: number
  readonly winRateB: number
  readonly drawRate: number
  readonly victoryReasons: Readonly<Partial<Record<VictoryReason, number>>>
  readonly avgTurns: number
  readonly minTurns: number
  readonly avgVpA: number
  readonly avgVpB: number
  readonly avgVpDiffA: number
  /** 技術ごとの解禁率（勢力×局あたり。局数×2 を分母にする）。 */
  readonly techUnlockRates: Readonly<Record<TechId, number>>
  readonly avgFacilitiesBuilt: number
  readonly avgRecruits: number
  readonly avgRecruitMisfires: number
  readonly avgResearches: number
  readonly avgRuinsExplored: number
  readonly replays: readonly ExtractedReplay[]
}
