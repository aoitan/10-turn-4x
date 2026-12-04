// F7 Witness 反例 ITF 一式（W7-01〜W7-05）の受入条件（F6 の f6-witness-set.ts と同じ方針）。
//   1. ファイルが W7-01〜W7-05 の5本ちょうど
//   2. 各反例で scripts/f7-ruins-choice-witness.mjs が Witness の事象を、補助変数を読まずに状態差・霧の同期規則・選択フェーズの規則から確認できる
//   3. 各反例を TS コアで再生し、全ステップが観測18項目・霧・両勢力の観測（選択フェーズの部分を含む）・f7Phase・pendingRuinsChoices・要約・
//      許可される操作の集合で一致する（W7-04 は BOARD_F7_FALL の初期状態から）
//   4. 反例ごとの到達状態（W7-01: 行動枠0の選択フェーズ、W7-02: キュー2件、W7-03: 相手側の秘匿、W7-04: 選択の後の CapitalFall・F7GameOver、
//      W7-05: 選択フェーズに入らない即時の探索）と、必須のイベント（RuinsRewardOffered・RuinsExplored）が再生で起きている
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { basename, join } from "node:path"
import { checkF7WitnessText, F7_WITNESS_INSTANCE, F7_WITNESS_NAMES } from "../../scripts/f7-ruins-choice-witness.mjs"
import { parseF7Text, replayF7Trace } from "./f7-replay-runner.ts"
import type { F7ReplayResult } from "./f7-replay-runner.ts"

export interface F7WitnessEntry {
  readonly name: string
  readonly text: string
}

/** ディレクトリ内の W7-*.itf.json を名前順に読む（なければ空）。 */
export function readF7WitnessDir(dir: string): F7WitnessEntry[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((file) => file.endsWith(".itf.json") && file.startsWith("W7-"))
    .sort()
    .map((file) => ({ name: basename(file, ".itf.json"), text: readFileSync(join(dir, file), "utf8") }))
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error))
const CHOICE = "F7RuinsRewardChoice"
const kinds = (result: F7ReplayResult): Set<string> => new Set(result.steps.flatMap((s) => s.events.map((e) => e.kind)))

/** 反例ごとの到達状態と必須イベント（再生結果から確かめる）。満たさなければ説明を返す。 */
const REACHED: Readonly<Record<string, (r: F7ReplayResult) => string | null>> = {
  "W7-01": (r) => r.steps.some((s) => s.state.f7Phase === CHOICE && s.state.remainingSlots === 0) && kinds(r).has("RuinsRewardOffered")
    ? null : "残り行動枠0の選択フェーズ（RuinsRewardOffered）に届いていません",
  "W7-02": (r) => r.steps.some((s) => s.state.pendingRuinsChoices.length === 2) && r.steps.filter((s) => s.step.action === "ChooseRuinsReward").length >= 2
    ? null : "キュー2件の連続選択に届いていません",
  "W7-03": (r) => r.steps.some((s) => s.state.f7Phase === CHOICE && s.state.observation[s.state.activePlayer === "A" ? "B" : "A"]?.phase === "F7PlayerTurn")
    ? null : "相手側の観測が F7PlayerTurn のままの選択フェーズに届いていません",
  "W7-04": (r) => {
    const last = r.steps.at(-1)?.state
    return last?.status === "Finished" && last.victoryReason === "CapitalFall" && last.f7Phase === "F7GameOver" && kinds(r).has("RuinsExplored")
      ? null : "選択の後の CapitalFall・F7GameOver に届いていません"
  },
  "W7-05": (r) => r.steps.every((s) => s.state.f7Phase !== CHOICE) && kinds(r).has("RuinsExplored") && !kinds(r).has("RuinsRewardOffered")
    ? null : "選択フェーズに入らない即時の遺跡探索に届いていません",
}

/** 1本の反例の問題点（なければ空）。不一致でも回帰ファイルは保存しない。 */
function witnessProblems({ name, text }: F7WitnessEntry): string[] {
  const problems: string[] = []
  try {
    checkF7WitnessText(name, text)
  } catch (error) {
    problems.push(`${name}: Witness の事象を確認できません（${message(error)}）`)
  }
  try {
    const result = replayF7Trace(parseF7Text(name, text), { regressionDir: null })
    const instance = (F7_WITNESS_INSTANCE as Readonly<Record<string, string>>)[name]
    if (result.source !== "tlc" || result.instance !== instance) {
      problems.push(`${name}: TLC の ${instance ?? "?"} の反例ではありません（${result.source}/${result.instance}）`)
    }
    if (!result.ok || result.comparedSteps !== result.totalSteps) {
      const { mismatch } = result
      const detail = mismatch?.error ?? JSON.stringify(mismatch?.differences ?? [])
      problems.push(`${name}: TS コアとステップ${mismatch?.stepIndex ?? "?"}で一致しません（${detail}）`)
    } else {
      const check = REACHED[name]
      const reached = check === undefined ? "到達状態の条件が定義されていません" : check(result)
      if (reached !== null) problems.push(`${name}: ${reached}`)
    }
  } catch (error) {
    problems.push(`${name}: TS コアで再生できません（${message(error)}）`)
  }
  return problems
}

/** Witness 一式の問題点（なければ空）。 */
export function f7WitnessSetProblems(entries: readonly F7WitnessEntry[]): string[] {
  const names = entries.map((entry) => entry.name).sort()
  const setProblem =
    JSON.stringify(names) === JSON.stringify([...F7_WITNESS_NAMES])
      ? []
      : [`Witness のファイル ${JSON.stringify(names)} が W7-01〜W7-05 の5本と一致しません`]
  return [...setProblem, ...entries.flatMap(witnessProblems)]
}
