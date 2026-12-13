// M14-WP2 F9 の形式検証（TLC 全探索・Witness）を1本ずつ直列実行し、artifacts/m14-f9-suite/summary.json と
// docs/handoffs/reports/m14-f9-verification.md（scripts/f9-report.mjs）を書く。
//
// 合格条件（すべて満たすときだけ exit 0）:
//   - 全検査が期待どおり（正例は違反なし、Witness は否定の不変条件の反例が見つかり独立チェッカーが目標を再確認）
//   - 正例の TLC が状態空間を全探索して終わる（統計あり・残りキュー 0。状態数・時間の打ち切りは不合格）
//   - OS の TMPDIR に SANY* が1件も増えない（scripts/formal-jvm.mjs のセッション tmp）
//   - 凍結 20 本（F0〜F8）と補完モデル 4 本の SHA-256 が HEAD のブロブと一致（1 バイトも変更しない）
// 使い方: node scripts/run-m14-f9-quint-suite.mjs [ID の接頭辞 ...]
import { spawnSync } from "node:child_process"
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { APALACHE_JVM_ARGS, FORMAL_ENV, JAVA_EXE, QUINT, ROOT, runChecksSerially, selectChecks, sha256, TLC_HEAP, TLC_WORKERS } from "./formal-checks.mjs"
import { F9_CHECKS, FROZEN_MBT_MODELS, FROZEN_QNT_FILES } from "./f9-checks.mjs"
import { writeF9Report } from "./f9-report.mjs"

const LOG_DIR = join(ROOT, "artifacts/m14-f9-suite")
const TIMEOUT_MS = 3_600_000

/** @param {string} command @param {string[]} args */
const versionOf = (command, args) => {
  const proc = spawnSync(command, args, { cwd: ROOT, encoding: "utf8", env: FORMAL_ENV })
  return `${proc.stdout ?? ""}${proc.stderr ?? ""}`.trim().split("\n").filter(Boolean)[0] ?? "不明"
}

const osTmp = tmpdir()
const sanyNames = () => readdirSync(osTmp).filter((n) => n.startsWith("SANY")).sort()

/** HEAD のブロブと作業ツリーの SHA-256 を比べる。 @param {string} file */
function frozenStatus(file) {
  const head = spawnSync("git", ["show", `HEAD:${file}`], { cwd: ROOT, encoding: "buffer", maxBuffer: 64 * 1024 * 1024 })
  const headSha = head.status === 0 ? sha256(head.stdout) : "（HEAD にない）"
  const nowSha = sha256(readFileSync(join(ROOT, file)))
  return { file, headSha, nowSha, same: headSha === nowSha }
}

const filters = process.argv.slice(2)
const selected = selectChecks(filters, F9_CHECKS)
const sanyBefore = sanyNames()
const startedAt = new Date()
const results = await runChecksSerially(selected, { logDir: LOG_DIR, tmpPrefix: ".tmp-m14-f9-suite-", timeoutMs: TIMEOUT_MS })
const finishedAt = new Date()
const sanyAfter = sanyNames()
const sanyAdded = sanyAfter.filter((n) => !sanyBefore.includes(n))

// 正例の TLC は「全探索で完了」していること（統計あり・残りキュー 0）を追加で要求する。
const graded = results.map((r) => {
  if (r.check.kind !== "tlc" || r.check.expected !== "pass") return r
  const complete = r.tlc !== undefined && Number(r.tlc.queued) === 0 && r.tlc.distinct !== undefined
  return complete ? r : { ...r, ok: false, note: `${r.note} TLC が全探索を完了していません（queued=${r.tlc?.queued ?? "—"}）`.trim() }
})
const failed = graded.filter((r) => !r.ok).length
const frozen = [...FROZEN_QNT_FILES, ...FROZEN_MBT_MODELS].map(frozenStatus)
const frozenMismatch = frozen.filter((f) => !f.same)

const summary = {
  startedAt: startedAt.toISOString(),
  finishedAt: finishedAt.toISOString(),
  filters,
  versions: {
    node: process.version,
    quint: versionOf(QUINT, ["--version"]),
    java: versionOf(JAVA_EXE, ["-version"]),
  },
  jvm: { apalache: APALACHE_JVM_ARGS, tlcHeap: TLC_HEAP, tlcWorkers: TLC_WORKERS },
  osTmp,
  sany: { before: sanyBefore.length, after: sanyAfter.length, added: sanyAdded },
  frozen,
  checks: graded.map((r) => ({
    id: r.check.id,
    kind: r.check.kind,
    expected: r.check.expected,
    property: r.check.property,
    main: r.check.tlc?.main ?? r.check.witness?.main,
    ok: r.ok,
    exit: r.status,
    wallMs: r.ms,
    tlc: r.tlc,
    note: r.note,
    itfSha256: r.itfSha,
    states: r.states,
    path: r.check.witness?.path,
  })),
}
mkdirSync(LOG_DIR, { recursive: true })
writeFileSync(join(LOG_DIR, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`)

console.log(`${selected.length - failed}/${selected.length} 件が期待どおり`)
console.log(`OS の TMPDIR（${osTmp}）の SANY*: 前 ${sanyBefore.length}・後 ${sanyAfter.length}・新規 ${sanyAdded.length}`)
console.log(`凍結 ${frozen.length} 本（F0〜F8 の .qnt 20 本＋補完モデル 4 本）の SHA-256: HEAD との不一致 ${frozenMismatch.length} 件`)

const ok = failed === 0 && sanyAdded.length === 0 && frozenMismatch.length === 0
if (filters.length === 0) writeF9Report()
process.exit(ok ? 0 : 1)
