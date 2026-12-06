// M8a-2 の形式検証（F8）を1本ずつ直列実行し、docs/handoffs/reports/m8a-verification.md を生成する。
import { spawnSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, relative } from "node:path"
import {
  APALACHE_JAR,
  APALACHE_JVM_ARGS,
  FORMAL_ENV,
  JAVA_EXE,
  QUINT,
  ROOT,
  runChecksSerially,
  selectChecks,
  sha256,
  TLC_HEAP,
  TLC_WORKERS,
} from "./formal-checks.mjs"
import { EXISTING_QNT_FILES, F8, F8W, M8A_CHECKS, parseF8Instances, renderF8StepTable } from "./f8-checks.mjs"

const LOG_DIR = join(ROOT, "artifacts/m8a-suite")
const REPORT = join(ROOT, "docs/handoffs/reports/m8a-verification.md")
const M5C_REPORT = join(ROOT, "docs/handoffs/reports/m5c-verification.md")
const REGRESSIONS = join(ROOT, "tests/regressions/itf")
const TIMEOUT_MS = 3_600_000

/** @param {string} dir @returns {string[]} */
function qntFiles(dir) {
  return readdirSync(dir).sort().flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return qntFiles(path)
    return name.endsWith(".qnt") ? [path] : []
  })
}

/** @param {string} command @param {string[]} args */
const versionOf = (command, args) => {
  const proc = spawnSync(command, args, { cwd: ROOT, encoding: "utf8", env: FORMAL_ENV })
  return `${proc.stdout ?? ""}${proc.stderr ?? ""}`.trim().split("\n").filter(Boolean)[0] ?? "不明"
}

const osTmp = tmpdir()
const sanyNames = () => readdirSync(osTmp).filter((n) => n.startsWith("SANY")).sort()

/** @returns {Map<string, string>} */
function m5cHashes() {
  const out = new Map()
  if (!existsSync(M5C_REPORT)) return out
  for (const line of readFileSync(M5C_REPORT, "utf8").split("\n")) {
    const m = /^\| (formal\/\S+\.qnt) \| ([0-9a-f]{64}) \|/.exec(line)
    if (m) out.set(/** @type {string} */ (m[1]), /** @type {string} */ (m[2]))
  }
  return out
}

const filters = process.argv.slice(2)
const selected = selectChecks(filters, M8A_CHECKS)
const sanyBefore = sanyNames()
const startedAt = new Date()
const results = await runChecksSerially(selected, { logDir: LOG_DIR, tmpPrefix: ".tmp-m8a-suite-", timeoutMs: TIMEOUT_MS })
const finishedAt = new Date()
const sanyAfter = sanyNames()
const sanyAdded = sanyAfter.filter((n) => !sanyBefore.includes(n))
const failed = results.filter((r) => !r.ok).length
const hashes = qntFiles(join(ROOT, "formal")).map((p) => ({ file: relative(ROOT, p), sha: sha256(readFileSync(p)) }))
const base = m5cHashes()
const hashMismatch = EXISTING_QNT_FILES.filter((f) => {
  const now = hashes.find((h) => h.file === f)
  return now === undefined || base.get(f) !== now.sha
})
const regressionFiles = readdirSync(REGRESSIONS).sort()
const regressionsOk = JSON.stringify(regressionFiles) === JSON.stringify([".gitkeep"])

writeFileSync(join(LOG_DIR, "m8a-summary.json"), `${JSON.stringify({
  startedAt: startedAt.toISOString(),
  finishedAt: finishedAt.toISOString(),
  jvmArgs: APALACHE_JVM_ARGS,
  osTmp,
  sanyBefore: sanyBefore.length,
  sanyAfter: sanyAfter.length,
  sanyAdded,
  hashMismatch,
  regressionFiles,
  checks: results.map((r) => ({
    id: r.check.id,
    family: r.check.family,
    kind: r.check.kind,
    expected: r.check.expected,
    ok: r.ok,
    exit: r.status,
    wallMs: r.ms,
    tlc: r.tlc,
    note: r.note,
    itfSha256: r.itfSha,
  })),
}, null, 2)}\n`)

console.log(`${selected.length - failed}/${selected.length} 件が期待どおり`)
console.log(`OS の TMPDIR（${osTmp}）の SANY*: 前 ${sanyBefore.length}・後 ${sanyAfter.length}・新規 ${sanyAdded.length}`)
console.log(`既存 ${EXISTING_QNT_FILES.length} 本（M1〜M5c）の .qnt の SHA-256: m5c-verification.md との不一致 ${hashMismatch.length} 件`)
console.log(`tests/regressions/itf/: ${regressionFiles.join(", ") || "（空）"}${regressionsOk ? "" : "（.gitkeep だけではありません）"}`)

const ok = failed === 0 && sanyAdded.length === 0 && hashMismatch.length === 0 && regressionsOk
if (filters.length === 0) writeFileSync(REPORT, renderReport())
process.exit(ok ? 0 : 1)

function renderReport() {
  const rel = (/** @type {string} */ p) => relative(ROOT, p)
  const ms = (/** @type {number} */ n) => (n >= 60_000 ? `${(n / 60_000).toFixed(1)}分（${n}ms）` : `${(n / 1000).toFixed(1)}秒（${n}ms）`)
  const total = results.reduce((acc, r) => acc + r.ms, 0)
  const tlcTotal = results.filter((r) => r.check.kind === "tlc").reduce((acc, r) => acc + r.ms, 0)
  const instances = { ...parseF8Instances(readFileSync(join(ROOT, F8), "utf8")), ...parseF8Instances(readFileSync(join(ROOT, F8W), "utf8")) }
  const depthOf = (/** @type {string} */ id) => results.find((r) => r.check.id === id)?.tlc?.depth ?? "—"
  const witnessLengths = (/** @type {string[]} */ names) => names.map((n) => {
    const r = results.find((x) => x.check.witness?.name === n)
    return `${n}: ${r?.states === undefined ? "—" : `${r.states - 1}ステップ`}`
  }).join("、")

  const lines = [
    "# M8a-2 F8 形式検証レポート（自動生成）",
    "",
    "`node scripts/run-m8a-quint-suite.mjs` の出力です。手で編集しません。",
    "",
    `- 開始: ${startedAt.toISOString()}`,
    `- 終了: ${finishedAt.toISOString()}（所要合計 ${ms(total)}、うち TLC 全探索・負例 ${ms(tlcTotal)}、直列）`,
    `- 総合結果: **${ok ? "PASS" : "FAIL"}**（検査 ${results.length - failed}/${results.length}、OS の TMPDIR の SANY* 増加 ${sanyAdded.length} 件、既存 20 本の .qnt ハッシュ不一致 ${hashMismatch.length} 件、tests/regressions/itf/ ${regressionsOk ? ".gitkeep のみ" : regressionFiles.join(", ")}）`,
    `- Apalache の JVM: ${APALACHE_JVM_ARGS}、TLC: tlc2.TLC（${TLC_HEAP}・workers ${TLC_WORKERS}・Witness は workers 1）`,
    `- OS の TMPDIR（${osTmp}）の SANY*: 前 ${sanyBefore.length} 件・後 ${sanyAfter.length} 件・新規 ${sanyAdded.length} 件`,
    "",
    "## バージョン",
    "",
    "| ツール | 値 |",
    "|---|---|",
    `| Node.js | ${process.version} |`,
    `| Quint | ${versionOf(QUINT, ["--version"])} |`,
    `| Java（.tools） | ${versionOf(JAVA_EXE, ["-version"])} |`,
    `| Apalache | ${rel(APALACHE_JAR)} |`,
    "",
    `## モデルの SHA-256（formal/ 以下の全 .qnt ${hashes.length} 本。既存 ${EXISTING_QNT_FILES.length} 本は m5c-verification.md と照合）`,
    "",
    "| ファイル | SHA-256 | m5c-verification.md との照合 |",
    "|---|---|---|",
    ...hashes.map((h) => `| ${h.file} | ${h.sha} | ${EXISTING_QNT_FILES.includes(h.file) ? (base.get(h.file) === h.sha ? "一致" : "**不一致**") : "M8a-2 で新規"} |`),
    "",
    "## 検査結果",
    "",
    "| ID | 系 | 種類 | 対象 | 期待 | 判定 | 終了コード | 所要 | TLC generated | TLC distinct | TLC深さ | TLC残り | 補足 |",
    "|---|---|---|---|---|---|---|---|---|---|---|---|---|",
    ...results.map((r) => {
      const t = r.tlc
      return `| ${r.check.id} | ${r.check.family} | ${r.check.kind} | ${r.check.property.replaceAll("|", "\\|")} | ${r.check.expected === "pass" ? "成功" : "違反"} | ${r.ok ? "OK" : "NG"} | ${r.status} | ${ms(r.ms)} | ${t?.generated ?? "—"} | ${t?.distinct ?? "—"} | ${t?.depth ?? "—"} | ${t?.queued ?? "—"} | ${(r.note || "—").replaceAll("|", "\\|")} |`
    }),
    "",
    "## Witness ITF",
    "",
    "| Witness | 状態数 | SHA-256 | ファイル |",
    "|---|---|---|---|",
    ...results.filter((r) => r.check.witness && r.itfSha).map((r) => `| ${r.check.witness?.name} | ${r.states} | ${r.itfSha} | ${r.check.witness?.path} |`),
    "",
    "## ステップ換算表",
    "",
    ...renderF8StepTable({ instances, depthOf, witnessLengths }),
    "",
  ]
  return `${lines.join("\n")}\n`
}
