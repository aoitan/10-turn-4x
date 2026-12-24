// M15 F10 の形式検証（TLC 全探索・Witness）を直列実行し、artifacts/f10-suite/summary.json を書く。
// 凍結 24 本（F0〜F8 の .qnt 20 本＋補完モデル 4 本）が 1 バイトも変わっていないことも検査する。
import { spawnSync } from "node:child_process"
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { APALACHE_JVM_ARGS, FORMAL_ENV, JAVA_EXE, QUINT, ROOT, runChecksSerially, selectChecks, sha256, TLC_HEAP, TLC_WORKERS } from "./formal-checks.mjs"
import { FROZEN_MBT_MODELS, FROZEN_QNT_FILES } from "./f9-checks.mjs"
import { F10_CHECKS } from "./f10-checks.mjs"

const LOG_DIR = join(ROOT, "artifacts/f10-suite")
const TIMEOUT_MS = 1_800_000
const FROZEN_BASELINE_COMMIT = "ae66c0d"

/** @param {string} file */
function frozenStatus(file) {
  const base = spawnSync("git", ["show", `${FROZEN_BASELINE_COMMIT}:${file}`], { cwd: ROOT, encoding: "buffer", maxBuffer: 64 * 1024 * 1024 })
  const baselineSha = base.status === 0 ? sha256(base.stdout) : `（${FROZEN_BASELINE_COMMIT} にない）`
  const nowSha = sha256(readFileSync(join(ROOT, file)))
  return { file, baselineCommit: FROZEN_BASELINE_COMMIT, baselineSha, nowSha, same: baselineSha === nowSha }
}

const osTmp = tmpdir()
const sanyNames = () => readdirSync(osTmp).filter((n) => n.startsWith("SANY")).sort()
const versionOf = (/** @type {string} */ command, /** @type {string[]} */ args) => {
  const proc = spawnSync(command, args, { cwd: ROOT, encoding: "utf8", env: FORMAL_ENV })
  return `${proc.stdout ?? ""}${proc.stderr ?? ""}`.trim().split("\n").filter(Boolean)[0] ?? "不明"
}

const filters = process.argv.slice(2)
const selected = selectChecks(filters, F10_CHECKS)
const sanyBefore = sanyNames()
const startedAt = new Date()
const results = await runChecksSerially(selected, { logDir: LOG_DIR, tmpPrefix: ".tmp-f10-suite-", timeoutMs: TIMEOUT_MS })
const finishedAt = new Date()
const sanyAfter = sanyNames()
const sanyAdded = sanyAfter.filter((n) => !sanyBefore.includes(n))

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
console.log(`凍結 ${frozen.length} 本の SHA-256: 基準 ${FROZEN_BASELINE_COMMIT} との不一致 ${frozenMismatch.length} 件`)
process.exit(failed === 0 && sanyAdded.length === 0 && frozenMismatch.length === 0 ? 0 : 1)
