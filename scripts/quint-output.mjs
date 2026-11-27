// Quint・Apalache・TLC・Java の出力を読む純粋関数と、レポートの整形。
// 値が出力になければ undefined を返し、既定値で補わない。

/** @typedef {"typecheck" | "test" | "run" | "apalache" | "tlc"} CheckKind */
/** @typedef {"pass" | "violation" | "error"} Outcome */
/** @typedef {{ generated: number, distinct: number, queued: number, depth: number | undefined }} TlcStats */
/** @typedef {{ passing: number, failed: number }} TestCounts */
/**
 * @typedef {object} CheckResult
 * @property {string} id
 * @property {string} model
 * @property {string} command
 * @property {string} property
 * @property {CheckKind} kind
 * @property {Outcome} expected
 * @property {Outcome} actual
 * @property {boolean} ok
 * @property {number | null} exitCode
 * @property {number} wallMs
 * @property {number | undefined} toolMs
 * @property {number | undefined} maxSteps 指定した --max-steps
 * @property {number | undefined} reached 出力から読んだ、実際に検査した最大ステップ
 * @property {TlcStats | undefined} tlc
 * @property {TestCounts | undefined} tests
 * @property {string[]} notes
 */
/** @typedef {{ name: string, value: string | undefined }} NamedValue */
/** @typedef {{ path: string, sha256: string, params: NamedValue[] }} ModelInfo */
/** @typedef {{ id: string, title: string, formula: string, apalache: string, tlcMain: string, tlcTenTurns: string, testOnlyScope: string }} PropertyRow */
/**
 * @typedef {object} Report
 * @property {string} startedAt
 * @property {NamedValue[]} versions
 * @property {ModelInfo[]} models
 * @property {CheckResult[]} results
 * @property {PropertyRow[]} [propertyMatrix]
 * @property {string[]} limits
 * @property {StepRow[]} [steps]
 * @property {string} [generator] レポートを出力したコマンド（省略時は run-quint-suite.mjs）
 */
/** @typedef {{ id: string, backend: string, turns: number, slots: number, maxSteps: number | undefined }} StepRow */

/** @param {string} text */
const toInt = (text) => Number.parseInt(text.replaceAll(",", ""), 10)

/** @param {string} out @param {RegExp} pattern */
function firstInt(out, pattern) {
  const match = out.match(pattern)
  return match?.[1] === undefined ? undefined : toInt(match[1])
}

/** @param {string} out */
export function parseApalacheVersion(out) {
  const match = out.match(/APALACHE version: (\S+) \| build: (\S+)/)
  return match ? `${match[1]} (build ${match[2]})` : undefined
}

/** @param {string} out */
export function parseTlcVersion(out) {
  return out.match(/^TLC2 Version (\S+)/m)?.[1]
}

/** @param {string} out */
export function parseJavaVersion(out) {
  return out.match(/version "([^"]+)"/)?.[1]
}

/** @param {string} out @returns {TlcStats | undefined} */
export function parseTlcStats(out) {
  // Progress行にも同じ文言があるため、最後に出た値を使う。
  const match = [
    ...out.matchAll(/([\d,]+) states generated, ([\d,]+) distinct states found, ([\d,]+) states left on queue/g),
  ].at(-1)
  if (!match) return undefined
  return {
    generated: toInt(/** @type {string} */ (match[1])),
    distinct: toInt(/** @type {string} */ (match[2])),
    queued: toInt(/** @type {string} */ (match[3])),
    depth: firstInt(out, /depth of the complete state graph search is ([\d,]+)/),
  }
}

/** @param {string} out */
export function parseApalacheDepth(out) {
  const steps = [...out.matchAll(/^State (\d+): Checking/gm)].map((match) => toInt(/** @type {string} */ (match[1])))
  return steps.length === 0 ? undefined : Math.max(...steps)
}

/** @param {string} out */
export const parseQuintMillis = (out) =>
  firstInt(out, /\[(?:ok|violation)\] (?:No violation found|Found an issue) \((\d+)ms/)

/** @param {string} out */
export const parseTraceLength = (out) => firstInt(out, /Trace length statistics: max=(\d+)/)

/** @param {string} out @returns {TestCounts | undefined} */
export function parseTestCounts(out) {
  const passing = firstInt(out, /^\s*(\d+) passing/m)
  if (passing === undefined) return undefined
  return { passing, failed: firstInt(out, /^\s*(\d+) failed/m) ?? 0 }
}

/**
 * 終了コードと出力の両方がそろったときだけ成功・違反と判定する。
 * 型エラーやTLCの異常終了も終了コード1になるため、終了コードだけでは違反と区別できない。
 * @param {CheckKind} kind @param {number | null} exitCode @param {string} out
 * @returns {Outcome}
 */
export function classifyResult(kind, exitCode, out) {
  if (kind === "typecheck") return exitCode === 0 ? "pass" : "error"
  if (kind === "test") {
    const counts = parseTestCounts(out)
    return exitCode === 0 && counts !== undefined && counts.passing > 0 && counts.failed === 0 ? "pass" : "error"
  }
  const reportedOk = /^\[ok\] No violation found/m.test(out)
  const reportedViolation = /^\[violation\] Found an issue/m.test(out)
  if (reportedOk === reportedViolation) return "error"
  if (kind === "run") {
    if (reportedOk) return exitCode === 0 ? "pass" : "error"
    return exitCode === 1 ? "violation" : "error"
  }
  const evidence =
    kind === "apalache"
      ? { ok: /The outcome is: NoError/, violation: /The outcome is: Error/ }
      : { ok: /Model checking completed\. No error has been found/, violation: /(?:Invariant|Temporal property|Action property) \S+ (?:is|was) violated/ }
  if (reportedOk) return exitCode === 0 && evidence.ok.test(out) ? "pass" : "error"
  return exitCode === 1 && evidence.violation.test(out) ? "violation" : "error"
}

/**
 * tlc2.TLC を直接起動したときの終了コードと出力から結果を判定する。
 * 終了コード 0 は成功、10〜14 は不変条件・時相・アクション性質の違反。
 * @param {number | null} exitCode @param {string} out
 * @returns {Outcome}
 */
export function classifyTlcDirectResult(exitCode, out) {
  if (exitCode === 0) {
    return /Model checking completed\. No error has been found/.test(out) ? "pass" : "error"
  }
  if (exitCode !== null && exitCode >= 10 && exitCode <= 14) {
    return /(?:Invariant|Temporal property|Action property) \S+ (?:is|was) violated/.test(out) ? "violation" : "error"
  }
  return "error"
}

/** 1ターン = PlotTurn + S回のResolveSlot + EndTurn。 @param {number} turns @param {number} slots */
export const requiredSteps = (turns, slots) => turns * (slots + 2)

/**
 * 指定した --max-steps で完走できるターン数。指定なし（TLCの網羅検査）は設定のターン数とする。
 * @param {{ turns: number, slots: number, maxSteps: number | undefined }} row
 */
export function stepCoverage({ turns, slots, maxSteps }) {
  const required = requiredSteps(turns, slots)
  if (maxSteps === undefined) return { required, fullTurns: turns, enough: true }
  return { required, fullTurns: Math.min(turns, Math.floor(maxSteps / (slots + 2))), enough: maxSteps >= required }
}

/** モジュールが f1_machine に渡した定数を読む。 @param {string} source @param {string} module */
export function parseInstance(source, module) {
  const body = source.split(/^module /m).find((part) => part.startsWith(`${module} `))
  const match = body?.match(/f1_machine\(BOARD = (\w+), MAX_TURNS = (\d+), PLOTTABLE = (\w+(?:\([^)]*\))?)\)/)
  if (!match) return undefined
  return {
    board: /** @type {string} */ (match[1]),
    maxTurns: toInt(/** @type {string} */ (match[2])),
    plottable: /** @type {string} */ (match[3]),
  }
}

/** @param {unknown} value */
const cell = (value) => (value === undefined || value === null ? "—" : String(value).replaceAll("|", "\\|"))

/** @param {unknown[]} cells */
const row = (cells) => `| ${cells.map(cell).join(" | ")} |`

/** @type {Record<Outcome, string>} */
const OUTCOME_LABEL = { pass: "成功", violation: "違反", error: "エラー" }

/** @param {StepRow[]} steps */
function renderSteps(steps) {
  return [
    "## ゲームターン数とQuintステップ数の対応",
    "",
    "必要ステップ数は T×(S+2)（初期状態を除く遷移数）。決着後の停止の確認には、さらに1ステップ要ります。「不足」の行は、設定のターン上限まで到達せず、完走できるターン数までしか調べていません。",
    "",
    "| ID | バックエンド | ゲームターン数 | 行動枠数(S) | 必要Quintステップ数 T×(S+2) | 指定--max-steps | 完走できるターン数 | 判定 |",
    "|---|---|---|---|---|---|---|---|",
    ...steps.map((step) => {
      const { required, fullTurns, enough } = stepCoverage(step)
      return row([step.id, step.backend, step.turns, step.slots, required, step.maxSteps ?? "指定なし（網羅）", fullTurns, enough ? "足りる" : "不足"])
    }),
    "",
  ]
}

/** @param {PropertyRow[]} rows */
function renderPropertyMatrix(rows) {
  return [
    "## 性質ごとの到達・検証マトリクス（P-01〜P-12）",
    "",
    "| 性質ID | 対象ルール | 形式定義 | Apalache 2手 | TLC 2T主設定 | TLC 10T縮約 | 形式探索外（テストのみの範囲） |",
    "|---|---|---|---|---|---|---|",
    ...rows.map((r) => row([r.id, r.title, r.formula, r.apalache, r.tlcMain, r.tlcTenTurns, r.testOnlyScope])),
    "",
  ]
}

/** @param {Report} report */
export function renderReport({ startedAt, versions, models, results, propertyMatrix, limits, steps, generator = "node scripts/run-quint-suite.mjs" }) {
  const okCount = results.filter((result) => result.ok).length
  const verdict = results.length > 0 && okCount === results.length ? "PASS" : "FAIL"
  return [
    "# 形式検証レポート（自動生成）",
    "",
    `\`${generator}\` の出力です。手で編集しません。`,
    "",
    `- 開始日時: ${startedAt}`,
    `- 総合結果: **${verdict}**（${okCount}/${results.length}）`,
    "",
    "## バージョン",
    "",
    "| ツール | 値 |",
    "|---|---|",
    ...versions.map(({ name, value }) => row([name, value ?? "取得できず"])),
    "",
    "## モデルの設定",
    "",
    ...models.flatMap(({ path, sha256, params }) => [
      `- ${path}（SHA-256: ${sha256}）`,
      ...params.map(({ name, value }) => `  - ${name}: ${value ?? "取得できず"}`),
    ]),
    "",
    "## 検査結果",
    "",
    "「違反」が期待の行は、反例が見つかることが正しい結果です。所要時間の全体はJVM起動などを含む実測、ツールはQuintの表示値です。",
    "",
    "| ID | モデル | 種類 | 対象 | 期待 | 結果 | 判定 | 終了コード | 全体(ms) | ツール(ms) | 指定max-steps | 検査した最大ステップ | TLC generated | TLC distinct | TLC深さ | TLC残り | テスト | 補足 |",
    "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|",
    ...results.map((r) =>
      row([
        r.id, r.model, r.kind, r.property, OUTCOME_LABEL[r.expected], OUTCOME_LABEL[r.actual], r.ok ? "OK" : "NG",
        r.exitCode, r.wallMs, r.toolMs, r.maxSteps, r.reached, r.tlc?.generated, r.tlc?.distinct, r.tlc?.depth,
        r.tlc?.queued, r.tests ? `${r.tests.passing}成功/${r.tests.failed}失敗` : undefined,
        r.notes.length > 0 ? r.notes.join("、") : undefined,
      ]),
    ),
    "",
    ...(propertyMatrix ? renderPropertyMatrix(propertyMatrix) : []),
    ...(steps ? renderSteps(steps) : []),
    "## 実行コマンド",
    "",
    ...results.map((result) => `- ${result.id}: \`${result.command}\``),
    "",
    "## 制約・未検証範囲",
    "",
    ...limits.map((limit) => `- ${limit}`),
    "",
  ].join("\n")
}
