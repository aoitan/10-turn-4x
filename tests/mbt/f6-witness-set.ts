// F6 Witness 反例 ITF 一式（W6-01〜W6-06）の受入条件（F5 の f5-witness-set.ts と同じ方針）。
//   1. ファイルが W6-01〜W6-06 の6本ちょうど
//   2. 各反例で scripts/f6-hybrid-fog-witness.mjs が Witness の事象を、補助変数を読まずに状態差と霧の同期規則から確認できる
//   3. 各反例を TS コアで再生し、全ステップが観測18項目・霧の記憶・両勢力の観測射影・要約・許可される操作の集合で一致する
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { basename, join } from "node:path"
import { checkF6WitnessText, F6_WITNESS_INSTANCE, F6_WITNESS_NAMES } from "../../scripts/f6-hybrid-fog-witness.mjs"
import { parseF6Text, replayF6Trace } from "./f6-replay-runner.ts"

export interface F6WitnessEntry {
  readonly name: string
  readonly text: string
}

/** ディレクトリ内の W6-*.itf.json を名前順に読む（なければ空）。 */
export function readF6WitnessDir(dir: string): F6WitnessEntry[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((file) => file.endsWith(".itf.json") && file.startsWith("W6-"))
    .sort()
    .map((file) => ({ name: basename(file, ".itf.json"), text: readFileSync(join(dir, file), "utf8") }))
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** 1本の反例の問題点（なければ空）。不一致でも回帰ファイルは保存しない。 */
function witnessProblems({ name, text }: F6WitnessEntry): string[] {
  const problems: string[] = []
  try {
    checkF6WitnessText(name, text)
  } catch (error) {
    problems.push(`${name}: Witness の事象を確認できません（${message(error)}）`)
  }
  try {
    const result = replayF6Trace(parseF6Text(name, text), { regressionDir: null })
    const instance = (F6_WITNESS_INSTANCE as Readonly<Record<string, string>>)[name]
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
export function f6WitnessSetProblems(entries: readonly F6WitnessEntry[]): string[] {
  const names = entries.map((entry) => entry.name).sort()
  const setProblem =
    JSON.stringify(names) === JSON.stringify([...F6_WITNESS_NAMES])
      ? []
      : [`Witness のファイル ${JSON.stringify(names)} が W6-01〜W6-06 の6本と一致しません`]
  return [...setProblem, ...entries.flatMap(witnessProblems)]
}
