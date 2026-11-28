// F4 Witness 反例 ITF 一式（W4-01〜W4-08）の受入条件（F0 の witness-set.ts と同じ方針）。
//   1. ファイルが W4-01〜W4-08 の8本ちょうど
//   2. 各反例で scripts/f4-domestic-witness.mjs が Witness の事象を状態差から確認できる（補助変数は読まない）
//   3. 各反例を TS コアで再生し、全ステップが状態射影・イベント要約・許可される操作の集合で一致する（TLC の Witness インスタンスとして）
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { basename, join } from "node:path"
import { checkF4WitnessText, F4_WITNESS_INSTANCE, F4_WITNESS_NAMES } from "../../scripts/f4-domestic-witness.mjs"
import { parseF4Text, replayF4Trace } from "./f4-replay-runner.ts"

export interface F4WitnessEntry {
  readonly name: string
  readonly text: string
}

/** ディレクトリ内の W4-*.itf.json を名前順に読む（なければ空）。 */
export function readF4WitnessDir(dir: string): F4WitnessEntry[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((file) => file.endsWith(".itf.json") && file.startsWith("W4-"))
    .sort()
    .map((file) => ({ name: basename(file, ".itf.json"), text: readFileSync(join(dir, file), "utf8") }))
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** 1本の反例の問題点（なければ空）。不一致でも回帰ファイルは保存しない。 */
function witnessProblems({ name, text }: F4WitnessEntry): string[] {
  const problems: string[] = []
  try {
    checkF4WitnessText(name, text)
  } catch (error) {
    problems.push(`${name}: Witness の事象を確認できません（${message(error)}）`)
  }
  try {
    const result = replayF4Trace(parseF4Text(name, text), { regressionDir: null })
    const instance = (F4_WITNESS_INSTANCE as Readonly<Record<string, string>>)[name]
    if (result.source !== "tlc" || result.instance !== instance) {
      problems.push(`${name}: TLC の ${instance ?? "?"} の反例ではありません（${result.source}/${result.instance}）`)
    }
    if (!result.ok || result.comparedSteps !== result.totalSteps) {
      const { mismatch } = result
      const detail = mismatch?.error ?? JSON.stringify(mismatch?.differences ?? [])
      problems.push(`${name}: TS コアとステップ${mismatch?.stepIndex ?? "?"}で一致しません（${detail}）`)
    }
  } catch (error) {
    problems.push(`${name}: TS コアで再生できません（${message(error)}）`)
  }
  return problems
}

/** Witness 一式の問題点（なければ空）。 */
export function f4WitnessSetProblems(entries: readonly F4WitnessEntry[]): string[] {
  const names = entries.map((entry) => entry.name).sort()
  const setProblem =
    JSON.stringify(names) === JSON.stringify([...F4_WITNESS_NAMES])
      ? []
      : [`Witness のファイル ${JSON.stringify(names)} が W4-01〜W4-08 の8本と一致しません`]
  return [...setProblem, ...entries.flatMap(witnessProblems)]
}
