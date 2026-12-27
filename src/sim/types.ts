// M7a: オフライン探索シミュレータの共通型（docs/decisions/decision-log.md §15 M7a-01）。
// 情報前提（InfoRegime）と霧設定（fogEnabled）を、試合結果・掃引サマリ・抽出リプレイのすべてに持たせる。
// 純粋な型と定数だけ。IO・時刻・乱数に依存しない。
import type { AiCommand, AiProfile } from "../core/ai.ts"
import type { CivAbilityId } from "../core/civ-abilities.ts"
import type { CoreIslandManifest, ReplayRecord } from "../core/extension-types.ts"
import type { RuleConfig } from "../core/ruleset.ts"
import type { ObjectiveId, PlayerId, TechId, VictoryReason, Winner } from "../core/types.ts"
import type { SimBoardId } from "./experimental-boards.ts"

export const INFO_REGIMES = ["full_info_ignores_fog", "observation_only_fog_on", "observation_only_fog_off", "imperfect_info_fog_on"] as const
export type InfoRegime = (typeof INFO_REGIMES)[number]

const INFO_REGIME_LABELS_JA: Readonly<Record<InfoRegime, string>> = Object.freeze({
  full_info_ignores_fog: "全情報 MCTS（霧無視・EngineState 直接探索）",
  observation_only_fog_on: "観測のみ（霧あり遵守・非チート）",
  observation_only_fog_off: "観測のみ（霧なし公開盤面）",
  imperfect_info_fog_on: "限定情報 MCTS（霧あり遵守・観測のみ探索）",
})

export function formatInfoRegimeJa(regime: InfoRegime): string {
  return INFO_REGIME_LABELS_JA[regime]
}

export const SIM_POLICY_NAMES = ["heuristic", "noisy-heuristic", "mcts-fullinfo", "ismcts"] as const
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

/** 探索方針の意思決定ごとの計測統計（collectStats 指定時のみ）。A/B は勢力。 */
export interface SimMatchDecisionStats {
  readonly decisionsA: number
  readonly decisionsB: number
  readonly totalNodesA: number
  readonly totalNodesB: number
  readonly totalSimulationsA: number
  readonly totalSimulationsB: number
  /** 意思決定ごとの合計エンジン適用回数 = 仮想適用（探索内部）＋実適用（実局）。互換のため残す。 */
  readonly totalEngineApplyCallsA: number
  readonly totalEngineApplyCallsB: number
  /** 探索内部（木の展開・ロールアウト）の仮想適用回数。探索しない方針は 0。 */
  readonly totalVirtualApplyCallsA: number
  readonly totalVirtualApplyCallsB: number
  /** 実局の applyCommand 呼び出し回数（地形拒否などの再試行を含む）。 */
  readonly totalRealApplyCallsA: number
  readonly totalRealApplyCallsB: number
  /** 観測と矛盾したため棄却した決定論化粒子の数（ismcts のみ）。 */
  readonly inconsistentDeterminizationsA: number
  readonly inconsistentDeterminizationsB: number
  readonly unexploredTerrainRetriesA: number
  readonly unexploredTerrainRetriesB: number
  readonly unexpectedRejectionsA: number
  readonly unexpectedRejectionsB: number
  readonly totalElapsedMsA: number
  readonly totalElapsedMsB: number
}

/** M14: 島マニフェストで始める対局の指定（boardId・variant の設定より優先）。 */
export interface SimIslandSpec {
  readonly manifest: CoreIslandManifest
  readonly civA: string
  readonly civB: string
  /** M16（Issue #5）: 勢力 A/B の装備文明能力 ID（最大3）。 */
  readonly abilitiesA?: readonly CivAbilityId[]
  readonly abilitiesB?: readonly CivAbilityId[]
  /** Issue #12: manifest.scenario が生成盤面なら、その参照（ReplayRecord.generatedBoard へ写す）。 */
  readonly generatedBoard?: ReplayRecord["generatedBoard"]
}

export interface SimMatchResult {
  readonly seed: number
  readonly boardId: SimBoardId
  /** M14: 島マニフェストで始めた対局のみ（ReplayRecord の復元用）。 */
  readonly islandId?: string
  readonly civA?: string
  readonly civB?: string
  /** M16（Issue #5）: 勢力 A/B の装備文明能力 ID（指定時のみ）。 */
  readonly abilitiesA?: readonly CivAbilityId[]
  readonly abilitiesB?: readonly CivAbilityId[]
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
  /** 明示指定された席ごとのプロファイル（未指定なら省略。再現コマンド用）。 */
  readonly profileA?: AiProfile
  readonly profileB?: AiProfile
  /** 明示指定された探索シード（未指定なら省略。再現コマンド用）。 */
  readonly searchSeed?: number
  /** 席ごとの情報前提（collectStats 指定時のみ）。infoRegime は両席が違うときの代表値。 */
  readonly seatInfoRegimes?: Readonly<Record<PlayerId, InfoRegime>>
  /** 強制終了ループで打った手の数（collectStats 指定時のみ）。 */
  readonly forcedClosingSteps?: number
  readonly decisionStats?: SimMatchDecisionStats
  /** M15: お題システム有効時のみ、勢力ごとの選んだお題・達成有無・加算 VP。 */
  readonly objectivesSummary?: Readonly<
    Record<
      PlayerId,
      {
        readonly chosenId: ObjectiveId | null
        readonly completed: boolean
        readonly vp: number
      }
    >
  >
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
  /** 実際に使った探索方針（再現コマンドの復元用）。 */
  readonly policyA?: SimPolicyName
  readonly policyB?: SimPolicyName
  /** 明示指定されたプロファイル（再現コマンドの復元用）。 */
  readonly profileA?: AiProfile
  readonly profileB?: AiProfile
  /** 実際に使った探索シード（再現コマンドの復元用。ismcts または明示指定時のみ）。 */
  readonly searchSeed?: number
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
