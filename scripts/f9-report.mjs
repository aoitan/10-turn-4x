// M14-WP2 F9 検証レポート docs/handoffs/reports/m14-f9-verification.md の生成（自動生成・手で編集しない）。
// 入力: artifacts/m14-f9-suite/summary.json（run-m14-f9-quint-suite.mjs）、artifacts/m14-f9-mutations/summary.json
// （m14-f9-mutations.mjs）、artifacts/m14-f9-traces/seed.json（generate-f9-traces.mjs）。ないものは「未実行」と書く。
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { ROOT, sha256 } from "./formal-checks.mjs"
import { F9, F9W } from "./f9-checks.mjs"

const REPORT = join(ROOT, "docs/handoffs/reports/m14-f9-verification.md")

/** @param {string} rel */
const readJson = (rel) => {
  const p = join(ROOT, rel)
  return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null
}
/** @param {number} n */
const ms = (n) => (n >= 60_000 ? `${(n / 60_000).toFixed(1)}分` : `${(n / 1000).toFixed(1)}秒`)
/** @param {unknown} s */
const cell = (s) => String(s ?? "—").replaceAll("|", "\\|").replaceAll("\n", " ")

export function renderF9Report() {
  const suite = readJson("artifacts/m14-f9-suite/summary.json")
  const mut = readJson("artifacts/m14-f9-mutations/summary.json")
  const seed = readJson("artifacts/m14-f9-traces/seed.json")
  /** @type {string[]} */
  const lines = [
    "# M14-WP2 F9 形式検証レポート（自動生成）",
    "",
    "`node scripts/run-m14-f9-quint-suite.mjs`（`npm run quint:verify:f9`）と `node scripts/m14-f9-mutations.mjs`（`npm run formal:mutation:f9`）の出力から",
    "`scripts/f9-report.mjs` が生成します。手で編集しません。仕様: `docs/spec/extension-architecture-and-effects.md` §5.1.1・§5.3。",
    "",
  ]

  if (suite === null) {
    lines.push("## TLC 全探索・Witness", "", "未実行（`npm run quint:verify:f9`）。", "")
  } else {
    const checks = /** @type {any[]} */ (suite.checks)
    const tlc = checks.filter((c) => c.kind === "tlc")
    const wit = checks.filter((c) => c.kind === "witness")
    const failed = checks.filter((c) => !c.ok).length
    const frozenBad = suite.frozen.filter((/** @type {any} */ f) => !f.same).length
    const sanyNew = suite.sany.added.length
    const allComplete = tlc.every((c) => c.tlc !== undefined && Number(c.tlc.queued) === 0)
    const pass = failed === 0 && frozenBad === 0 && sanyNew === 0 && allComplete
    lines.push(
      `- 実行: ${suite.startedAt} 〜 ${suite.finishedAt}${suite.filters.length > 0 ? `（絞り込み: ${suite.filters.join(" ")}）` : ""}`,
      `- 総合結果: **${pass ? "PASS" : "FAIL"}**（検査 ${checks.length - failed}/${checks.length}、TLC 全探索 ${tlc.length} 件すべて残りキュー 0: ${allComplete ? "はい" : "**いいえ**"}、OS の TMPDIR の SANY* 新規 ${sanyNew} 件、凍結ファイルの不一致 ${frozenBad} 件）`,
      `- バージョン: Node.js ${suite.versions.node}・Quint ${suite.versions.quint}・Java ${suite.versions.java}`,
      `- JVM: Apalache ${suite.jvm.apalache}、TLC tlc2.TLC（${suite.jvm.tlcHeap}・workers ${suite.jvm.tlcWorkers}・Witness は workers 1）`,
      `- OS の TMPDIR（${suite.osTmp}）の SANY*: 前 ${suite.sany.before} 件・後 ${suite.sany.after} 件・新規 ${sanyNew} 件`,
      "",
      "## TLC 全探索（正例・allInvariants）",
      "",
      "探索打ち切り（状態数・時間の上限）は不合格です。全件「残りキュー 0」で状態空間を全探索して終わっています。",
      "",
      "| ID | インスタンス | 有限モデル境界と性質 | 判定 | 生成状態 | 固有状態 | 深さ | 残りキュー | 所要 |",
      "|---|---|---|---|---|---|---|---|---|",
      ...tlc.map((c) => `| ${c.id} | ${c.main} | ${cell(c.property)} | ${c.ok ? "OK（違反なし）" : `**NG** ${cell(c.note)}`} | ${c.tlc?.generated ?? "—"} | ${c.tlc?.distinct ?? "—"} | ${c.tlc?.depth ?? "—"} | ${c.tlc?.queued ?? "—"} | ${ms(c.wallMs)} |`),
      "",
      `合計: 生成 ${tlc.reduce((s, c) => s + Number(c.tlc?.generated ?? 0), 0)}・固有 ${tlc.reduce((s, c) => s + Number(c.tlc?.distinct ?? 0), 0)} 状態。`,
      "",
      "## 到達必須 Witness（§5.3）",
      "",
      "否定の不変条件の最短反例を TLC で探し、ITF へ変換して独立チェッカー（scripts/f9-checks.mjs）が目標を再確認し、",
      "`tests/mbt/fixtures/m14-f9-witnesses/` に固定しています（`tests/mbt/f9-conformance.test.ts` が TS エンジンで完全再生）。",
      "",
      "| Witness | main | 判定 | 状態数 | 内容（独立チェッカー） | ITF SHA-256 |",
      "|---|---|---|---|---|---|",
      ...wit.map((c) => `| ${c.id.replace("f9-witness-", "")} | ${c.main} | ${c.ok ? "OK" : "**NG**"} | ${c.states ?? "—"} | ${cell(c.note)} | ${c.itfSha256 ?? "—"} |`),
      "",
      `## 凍結ファイルの SHA-256（基準コミット ${suite.frozen[0]?.baselineCommit ?? "ae66c0d"} の固定ハッシュ・ブロブと照合）`,
      "",
      "| ファイル | 固定ハッシュ | 基準ブロブ | 作業ツリー | 照合 |",
      "|---|---|---|---|---|",
      ...suite.frozen.map(
        (/** @type {any} */ f) => `| ${f.file} | ${f.pinnedSha ?? "—"} | ${f.baselineSha ?? f.headSha} | ${f.nowSha} | ${f.same ? "一致" : "**不一致**"} |`,
      ),
      "",
    )
  }

  lines.push(
    "## F9 モデル",
    "",
    "| ファイル | SHA-256 |",
    "|---|---|",
    ...[F9, F9W].map((f) => `| ${f} | ${existsSync(join(ROOT, f)) ? sha256(readFileSync(join(ROOT, f))) : "（なし）"} |`),
    "",
  )

  if (mut === null) {
    lines.push("## 意図的変異テスト", "", "未実行（`npm run formal:mutation:f9`）。", "")
  } else {
    const formal = /** @type {any[]} */ (mut.formal)
    const base = formal.filter((r) => r.kind === "baseline")
    const fm = formal.filter((r) => r.kind === "mutation")
    const ts = /** @type {any[]} */ (mut.ts)
    lines.push(
      "## 意図的変異テスト（`npm run formal:mutation:f9`）",
      "",
      `- 実行: ${mut.finishedAt}`,
      `- 結果: **変異 ${mut.caught}/${mut.mutationCount} 件を検出**（形式 ${fm.length} 件・TS ${ts.length} 件）、変異前の基準 ${base.filter((r) => r.ok).length}/${base.length} 件が成立、一時ディレクトリの残り ${mut.osTmpLeftovers.length} 件`,
      "",
      "### 形式側（formal/f9_extension_effects.qnt の一時コピーを1件ずつ書き換え、狙った不変条件を TLC 全探索）",
      "",
      "| ID | 変異 | インスタンス | 不変条件 | 変更行 | 判定 | 生成状態 | 深さ | 補足 |",
      "|---|---|---|---|---|---|---|---|---|",
      ...fm.map((r) => `| ${r.id} | ${cell(r.description)} | ${r.main} | ${r.invariant} | ${r.changedLines} | ${r.ok ? "検出" : "**未検出**"} | ${r.tlc?.generated ?? "—"} | ${r.tlc?.depth ?? "—"} | ${cell(r.note || "—")} |`),
      "",
      "変異前の基準（同じ不変条件が元のモデルで成立すること＝検出が空虚でないことの確認）:",
      "",
      "| ID | 判定 | 生成状態 | 固有状態 | 深さ | 残りキュー |",
      "|---|---|---|---|---|---|",
      ...base.map((r) => `| ${r.id} | ${r.ok ? "成立" : "**不成立**"} | ${r.tlc?.generated ?? "—"} | ${r.tlc?.distinct ?? "—"} | ${r.tlc?.depth ?? "—"} | ${r.tlc?.queued ?? "—"} |`),
      "",
      "### TS 側（tests/mbt/f9-replay-runner.ts の変異アダプターで固定 Witness を再生。src/core は変更しない）",
      "",
      "| ID | 変異 | Witness | 変異前 | 判定 | 最初の差分 |",
      "|---|---|---|---|---|---|",
      ...ts.map((r) => `| ${r.id} | ${cell(r.description)} | ${r.witness} | ${r.baselineOk ? "適合" : "**不適合**"} | ${r.ok ? `検出（step ${r.stepIndex}）` : "**未検出**"}${r.finalHpMatched === undefined ? "" : `・終端 HP 一致=${r.finalHpMatched}・段階イベントで検出=${r.stageDetected}`} | ${cell(r.detail)} |`),
      "",
      "回復順序の逆転（FM5・TS-M5）は上限付き非負加算のため終端 HP が一致し得ます。TS-M5 は終端 HP が一致したまま、",
      "段階別イベント（`UnitAutoHealed.sourceKind`・発火順・適用量）の差で検出しています（§4.3 回復順序の検出契約）。",
      "",
    )
  }

  lines.push(
    "## MBT トレース",
    "",
    seed === null
      ? "未生成（`npm run mbt:f9:traces`）。"
      : `- \`artifacts/m14-f9-traces/\`: ${seed.fresh ? "fresh" : "固定"}シード（baseSeed=${seed.baseSeed}）、${seed.runs.length} 実行・${seed.files} 本（生成 ${seed.generatedAt}）。再生は \`tests/mbt/f9-conformance.test.ts\`。`,
    "",
    "## 保証境界（§5.1.1）",
    "",
    "TLC が全探索で保証するのは上表の各インスタンスが定義する有限モデル（盤面・効果値域・同時キー数・競合数・キュー長）の状態空間だけです。",
    "MBT が保証するのは生成・固定したトレースに対する TypeScript 実装の1ステップ適合だけです。境界外の実島定義（6×6 盤面や任意の効果組合せ）は、",
    "F9 で検証した代数則（L2 可換 min・stackKey 全順序・L4 クランプ・0連鎖）との対応設計、`validateCoreIslandManifest`、fast-check、島別 Witness で担保し、一般証明は主張しません。",
    "",
  )
  return `${lines.join("\n")}\n`
}

export function writeF9Report() {
  writeFileSync(REPORT, renderF9Report())
  console.log(`レポートを書きました: ${REPORT}`)
}
