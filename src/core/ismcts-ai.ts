// Issue #6 / M17-D05（M14-Q04 の解決）: ブラウザから呼べる、霧を守る限定情報 MCTS（SO-ISMCTS）の公開ファサード。
//
// - 探索本体は ./ismcts/（src/sim/ から移設した純粋モジュール）。ここでは stepAiPlayer の判断関数として差し込むだけ。
// - 判断に渡すのは stepAiPlayer が作る観測コンテキスト（buildAiDecisionContext）を sanitizeAiDecisionContext で
//   さらに削った値だけ（未探索マスの資源バリアント・rngSeed を含まない）。真の EngineState は探索に渡さない。
// - 履歴として渡すのは自軍の情報だけ: 今手番の最初の 1 歩の部隊（呼び出し側が記録）と、遺跡報酬の選択中の自軍の保留キュー。
// - 全情報 MCTS（src/sim/mcts.ts）はここから参照しない。
// - 探索乱数は、対局の元シード・勢力・ターン・何手目かをハッシュして作る（同じ対局・同じ手順なら同じ手。ゲーム内の乱数列は消費しない）。
// 純粋モジュール: DOM・IO・時刻・Math.random に依存しない。
import { stepAiPlayer } from "./ai-runner.ts"
import type { AiDecideFn, AiStepOutcome } from "./ai-runner.ts"
import type { AiProfile } from "./ai.ts"
import type { EngineState } from "./engine.ts"
import { sanitizeAiDecisionContext } from "./ismcts/determinize.ts"
import type { ObservationHistory } from "./ismcts/determinize.ts"
import { decideImperfectMctsCommand } from "./ismcts/ismcts.ts"
import type { PlayerId, TileId, UnitId } from "./types.ts"

/** 対戦相手 AI の方式。heuristic = 決定論ヒューリスティック（従来）、ismcts = 霧を守る限定情報 MCTS。 */
export const AI_ENGINES = Object.freeze(["heuristic", "ismcts"] as const)
export type AiEngine = (typeof AI_ENGINES)[number]

/**
 * ブラウザの ISMCTS の 1 手あたりの反復数（M17-D05）。
 * scripts/balance-research/issue6-ismcts-browser-bench.ts の計測（docs/reports/issue-6-build-share-report.md）で、
 * 実行前に固定した基準（両島で 1 手平均 ≤ 250ms・p95 ≤ 600ms・対 heuristic スコア ≥ 45%）を満たした最大の反復数 40 を採った。
 * 16〜32 反復は胞子の脈でスコアが 45% を下回った。計測はデスクトップ（Node）での値で、スマホ実機は未計測。
 */
export const DEFAULT_BROWSER_ISMCTS_ITERATIONS = 40

/** ブラウザの ISMCTS のロールアウト上限（src/sim の既定 48 と同じ）。 */
export const BROWSER_ISMCTS_ROLLOUT_STEPS = 48

/** 対局の元シード・勢力・ターン・手数から探索乱数の種を作る（32bit）。 */
export function ismctsSearchSeedOf(matchSeed: number, player: PlayerId, turn: number, decisionIndex: number): number {
  let h = (matchSeed ^ (player === "A" ? 0x6a09e667 : 0xbb67ae85)) >>> 0
  h = Math.imul(h ^ (turn * 0x9e3779b1), 0x85ebca6b) >>> 0
  h = Math.imul(h ^ (h >>> 13) ^ (decisionIndex * 0xc2b2ae35), 0xc2b2ae35) >>> 0
  return (h ^ (h >>> 16)) >>> 0
}

export interface IsmctsStepOptions {
  readonly profile?: AiProfile
  /** 1 手の反復数（既定 DEFAULT_BROWSER_ISMCTS_ITERATIONS）。 */
  readonly iterations?: number
  readonly blockedUnexploredTiles?: readonly TileId[]
  /** 今手番で最初に StepMove した自軍の部隊（なければ null）。手番が替わったら呼び出し側で null に戻す。 */
  readonly scoutFirstStepUnitId?: UnitId | null
  /** 対局開始からの手数（探索乱数の種に混ぜる）。 */
  readonly decisionIndex: number
}

export interface IsmctsStepOutcome extends AiStepOutcome {
  /** 次の呼び出しに渡す scoutFirstStepUnitId（手番が替わったかは呼び出し側が判定する）。 */
  readonly scoutFirstStepUnitId: UnitId | null
}

/**
 * 手番の勢力として ISMCTS の 1 手を打つ（stepAiPlayer と同じ適用・再試行・フォールバック規則）。
 * 探索には観測コンテキスト（sanitize 済み）だけを渡す。
 */
export function stepIsmctsAiPlayer(state: EngineState, options: IsmctsStepOptions): IsmctsStepOutcome {
  const player = state.activePlayer
  const seedBase = ismctsSearchSeedOf(state.config.rngSeed, player, state.turn, options.decisionIndex)
  const scout = options.scoutFirstStepUnitId ?? null
  // 遺跡報酬の選択中だけ、自軍の保留キュー（自分が発見した遺跡の候補。相手には見えないが自軍には既知）を渡す。
  const pendingRuinsQueue = state.phase === "RuinsRewardChoice" ? state.pendingRuinsChoices : []
  const history: ObservationHistory = { scoutFirstStepUnitId: scout, pendingRuinsQueue }
  const iterations = options.iterations ?? DEFAULT_BROWSER_ISMCTS_ITERATIONS
  let calls = 0
  const decide: AiDecideFn = (context, profile) => {
    const sanitized = sanitizeAiDecisionContext(context)
    const res = decideImperfectMctsCommand(sanitized, {
      iterations,
      maxRolloutSteps: BROWSER_ISMCTS_ROLLOUT_STEPS,
      profile,
      rngSeed: (seedBase + Math.imul(calls++, 0x27d4eb2f)) >>> 0,
      history,
    })
    return { command: res.command, score: res.score, reason: `ISMCTS ${iterations}反復: ${res.reason}`, profile: res.profile }
  }
  const out = stepAiPlayer(state, {
    profile: options.profile ?? "balanced",
    blockedUnexploredTiles: options.blockedUnexploredTiles ?? [],
    decide,
  })
  const command = out.decision?.command
  const nextScout = scout === null && command?.kind === "StepMove" && out.advanced ? command.unitId : scout
  return { ...out, scoutFirstStepUnitId: nextScout }
}
