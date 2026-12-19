// M14-WP2 F9 の形式検証（TLC 全探索・Witness）を1本ずつ直列実行し、artifacts/m14-f9-suite/summary.json と
// docs/handoffs/reports/m14-f9-verification.md（scripts/f9-report.mjs）を書く。
//
// 合格条件（すべて満たすときだけ exit 0）:
//   - 全検査が期待どおり（正例は違反なし、Witness は否定の不変条件の反例が見つかり独立チェッカーが目標を再確認）
//   - 正例の TLC が状態空間を全探索して終わる（統計あり・残りキュー 0。状態数・時間の打ち切りは不合格）
//   - OS の TMPDIR に SANY* が1件も増えない（scripts/formal-jvm.mjs のセッション tmp）
//   - 凍結 20 本（F0〜F8）と補完モデル 4 本の SHA-256 が、承認済み基準コミット ae66c0d の固定ハッシュ（下の表）・同コミットの
//     ブロブ（git show ae66c0d:<file>）・作業ツリーの3者で一致（1 バイトも変更しない。M14-A1-m1: 移動する HEAD は基準にしない）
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

/** 凍結資産の承認済み基準コミット（M14-A1-m1）。 */
const FROZEN_BASELINE_COMMIT = "ae66c0d"
/** 基準コミット ae66c0d における凍結 24 本の SHA-256（固定値。git の履歴が書き換わっても検出できるよう二重に持つ）。 */
const FROZEN_BASELINE_SHA256 = Object.freeze({
  "formal/f0_mvp_integrated.qnt": "e5fea21894d009c6bc4eb270d18798346fd265033d49e3ae592770089ae54ef1",
  "formal/f1_turn_movement.qnt": "3a99a517aa86bc6cda7dfe5e0aa526d8432212b64156976658710b7f4804d132",
  "formal/f1_turn_types.qnt": "2cd0167ff924354cebe52a555df65d3b94ac23976fe0e06e50949b00c4fca14c",
  "formal/f1_turn_types_tests.qnt": "cdd3c51b77de52a2bd6f6af501f0c1da2e6b6e2056fd3c5b75d73e585975277c",
  "formal/f2_road_supply.qnt": "8eb25f2d0f5df53bf65c1c75caceef62d5925d362371fa458b605f904a4cd9db",
  "formal/f3_economy_turn.qnt": "eebccb550846f54b2d41d60d4daf36a0fbce215dba7d694484457e27bf015c6e",
  "formal/f4_domestic_combat.qnt": "cd5d43dcb1fed61fbdc0d6ab7404ca2f537791b2b3159b17483f7af748cea836",
  "formal/f5_tech_ranged.qnt": "7e5c0e5b35d87788a023716808d2a470f92ad061f7cc6684a5dd3be9b33551fe",
  "formal/f6_hybrid_fog.qnt": "9b64e2902814bc71e8003ca43b16f87b7d08dab7b5e4bc53d2dd4a0fc9a1563f",
  "formal/f7_ruins_choice.qnt": "441445d0acfc02d4d1fc2b27b29a5b0e1e4046e6dbb28489c7d83ca9f5e45762",
  "formal/f8_round_end_balance.qnt": "e15b860f56ea8b19c56837c1444f75f38a7ed5ebc1e941e2a9ec6657ba81efb7",
  "formal/witnesses/f0_witnesses.qnt": "9157bca3184bef5efbec3c3df1bdc2fad63ed17cb22a4865456be8a0d7c8c008",
  "formal/witnesses/f1_turn_witnesses.qnt": "ebff27e665979623c380b3229c5bf688a841804b4f59c8750edd824e17a5264c",
  "formal/witnesses/f2_witnesses.qnt": "484d85100946849baa75daf85f777603ea0be48e26605e7ddcee01e39d97de6a",
  "formal/witnesses/f3_witnesses.qnt": "cbe259c758e13d034652559be49299c8ac101cf58013bfbabc5111ea781677fb",
  "formal/witnesses/f4_witnesses.qnt": "0270fb760e0307590921872db11c8b8f74d3e808046004b184da502f7eccd5ff",
  "formal/witnesses/f5_witnesses.qnt": "dd966f50c0f2a1ce355dbaf61fd1fc679f9bc78d2cb57b1adf092b4be212df95",
  "formal/witnesses/f6_witnesses.qnt": "76f7f7395c0531f09d3a55c7700e4d44c1336f991fcd71c713c9c677ebebe909",
  "formal/witnesses/f7_witnesses.qnt": "91d5ad9cf8da358a3e2889d3c815b7a60ae62c25e25db4347ddff03027453f0a",
  "formal/witnesses/f8_witnesses.qnt": "e43f311a58cffb2c308afb63f536b659b6fd0836030add9734cf2117febd7eb1",
  "tests/mbt/models/f4_combat_mbt.qnt": "26d7e36a695ea5887a9828a9c4d4f26444593d8420fb793a4a1c1102f5380ff8",
  "tests/mbt/models/f5_ranged_mbt.qnt": "1967944c9c0cc51778a9535cffe6a6f8da4b36e1175a4d4f0ac24d356465ede5",
  "tests/mbt/models/f6_fog_mbt.qnt": "f3484c6756a26615750bb363eecc326954e8de715ba69118f2067b438e609810",
  "tests/mbt/models/f7_ruins_choice_mbt.qnt": "b7d5d326f0beea659fc52d384056b7b0ff1fa9cdc1f14fb1f945f08ae804f2a7",
})

/** 固定ハッシュ・基準コミットのブロブ・作業ツリーの SHA-256 を比べる。 @param {string} file */
function frozenStatus(file) {
  const pinnedSha = /** @type {Record<string, string>} */ (FROZEN_BASELINE_SHA256)[file] ?? "（固定ハッシュなし）"
  const base = spawnSync("git", ["show", `${FROZEN_BASELINE_COMMIT}:${file}`], { cwd: ROOT, encoding: "buffer", maxBuffer: 64 * 1024 * 1024 })
  const baselineSha = base.status === 0 ? sha256(base.stdout) : `（${FROZEN_BASELINE_COMMIT} にない）`
  const nowSha = sha256(readFileSync(join(ROOT, file)))
  return { file, baselineCommit: FROZEN_BASELINE_COMMIT, pinnedSha, baselineSha, nowSha, same: pinnedSha === baselineSha && baselineSha === nowSha }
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
console.log(
  `凍結 ${frozen.length} 本（F0〜F8 の .qnt 20 本＋補完モデル 4 本）の SHA-256: 基準 ${FROZEN_BASELINE_COMMIT}（固定ハッシュ・ブロブ）との不一致 ${frozenMismatch.length} 件`,
)
if (Object.keys(FROZEN_BASELINE_SHA256).length !== frozen.length) {
  console.log(`固定ハッシュ表の件数 ${Object.keys(FROZEN_BASELINE_SHA256).length} が凍結ファイル数 ${frozen.length} と一致しません`)
}

const ok =
  failed === 0 && sanyAdded.length === 0 && frozenMismatch.length === 0 && Object.keys(FROZEN_BASELINE_SHA256).length === frozen.length
if (filters.length === 0) writeF9Report()
process.exit(ok ? 0 : 1)
