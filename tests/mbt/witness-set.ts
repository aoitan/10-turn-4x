// F0 Witness 反例 ITF 一式（W0-01〜W0-08）の受入条件。
//
// TLC は最短反例を返すが、モデルを直せば同じ長さの別の合法な反例を返し得るため、固定フィクスチャとのバイト一致は求めない
// （V3-A01 Sol Major 3 と同じ方針）。代わりに、次の3つをすべて満たすことを求める。
//   1. ファイルが W0-01〜W0-08 の8本ちょうど
//   2. 各反例で scripts/f0-mvp-witness.mjs が Witness の事象を状態差から確認できる（補助変数は読まない）
//   3. 各反例を TS コアで再生し、全ステップが状態射影・イベント要約の双方で一致する（TLC の Witness インスタンスとして）
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { basename, join } from "node:path"
import { checkF0Witness, F0_WITNESS_INSTANCE, F0_WITNESS_NAMES } from "../../scripts/f0-mvp-witness.mjs"
import { parseItfText, replayItfTrace } from "./replay-runner.ts"

export interface WitnessEntry {
  readonly name: string
  readonly text: string
}

/** ディレクトリ内の *.itf.json を名前順に読む（なければ空）。 */
export function readWitnessDir(dir: string): WitnessEntry[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((file) => file.endsWith(".itf.json"))
    .sort()
    .map((file) => ({ name: basename(file, ".itf.json"), text: readFileSync(join(dir, file), "utf8") }))
}

/** W0-* だけを読む（artifacts/m3-witnesses には F2・F3 の Witness も同居する）。 */
export function readF0WitnessDir(dir: string): WitnessEntry[] {
  return readWitnessDir(dir).filter((entry) => entry.name.startsWith("W0-"))
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** 1本の反例の問題点（なければ空）。不一致でも回帰ファイルは保存しない。 */
function witnessProblems({ name, text }: WitnessEntry): string[] {
  const problems: string[] = []
  try {
    checkF0Witness(name, JSON.parse(text).states)
  } catch (error) {
    problems.push(`${name}: Witness の事象を確認できません（${message(error)}）`)
  }
  try {
    const result = replayItfTrace(parseItfText(name, text), { regressionDir: null })
    const instance = F0_WITNESS_INSTANCE[name]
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
export function witnessSetProblems(entries: readonly WitnessEntry[]): string[] {
  const names = entries.map((entry) => entry.name).sort()
  const setProblem =
    JSON.stringify(names) === JSON.stringify([...F0_WITNESS_NAMES])
      ? []
      : [`Witness のファイル ${JSON.stringify(names)} が W0-01〜W0-08 の8本と一致しません`]
  return [...setProblem, ...entries.flatMap(witnessProblems)]
}
