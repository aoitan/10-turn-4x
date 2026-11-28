// M3 F3（formal/f3_economy_turn.qnt・formal/witnesses/f3_witnesses.qnt）のモデル検査を1本ずつ直列に実行する（ADR-M3-01）。
//
// - TLC 全探索 2件（f3_economy_main / f3_economy_ten_turns）: P-06・P-07・P-11・P-12・部隊/マス整合の不変条件と、
//   時相性質 propP12_EventuallyFinished（weakFair 付き eventually(status == Finished)）・propP11P12_Transitions
// - TLC 負例 3件（壊れた step で期待した性質が破れる）:
//   stepDoubleHarvestInSameTurn → P-06 / P-07、stepThawEconomicAfterFinish → P-11、stepStallBeforeMaxTurns → 時相 P-12
// - Apalache 有界クロスチェック 1件（f3_economy_main、--max-steps=3、JVM_ARGS=-Xmx8G）。F3 は補給接続を foldl の BFS ではなく
//   閉形式の経路表で書いているので、Apalache でも検査できる（ADR-M3-01 の 2）。
// - Witness 6件
// 検査の定義は scripts/m3-checks.mjs の M3 スイートと共有する。
//
// TLC は quint compile --target=tlaplus → Apalache サーバーの終了（close）待ち → Apalache JVM なしの確認 → tlc2.TLC の直接起動、
// の順で実行する（quint verify --backend=tlc は使わない。M3-A01-S01、scripts/formal-jvm.mjs）。並列・ポーリングなし。
// 生ログは artifacts/m3-suite/<ID>.log、集計は artifacts/m3-suite/f3-summary.json。
// 使い方: node scripts/run-f3-checks.mjs [ID の接頭辞 ...]（省略時は全12件）
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { APALACHE_JVM_ARGS, isMain, ROOT, runChecksSerially, selectChecks } from "./formal-checks.mjs"
import { F3_SUITE_CHECKS } from "./m3-checks.mjs"

// 実測は最長でも ten_turns の全探索（約1.5分）・Apalache（約2.5分）なので、1本あたり30分まで待つ。
const TIMEOUT_MS = 1_800_000

/** @type {import("./formal-checks.mjs").Check[]} */
export const F3_CHECKS = F3_SUITE_CHECKS

if (isMain(import.meta.url)) {
  const logDir = join(ROOT, "artifacts/m3-suite")
  mkdirSync(join(ROOT, "artifacts/m3-witnesses"), { recursive: true })
  const selected = selectChecks(process.argv.slice(2), F3_CHECKS)
  const results = await runChecksSerially(selected, { logDir, tmpPrefix: ".tmp-f3-checks-", timeoutMs: TIMEOUT_MS })
  const failed = results.filter((r) => !r.ok).length
  writeFileSync(join(logDir, "f3-summary.json"), `${JSON.stringify({
    finishedAt: new Date().toISOString(), jvmArgs: APALACHE_JVM_ARGS,
    checks: results.map((r) => ({ id: r.check.id, kind: r.check.kind, expected: r.check.expected, ok: r.ok, exit: r.status, wallMs: r.ms, tlc: r.tlc, note: r.note })),
  }, null, 2)}\n`)
  console.log(`${selected.length - failed}/${selected.length} 件が期待どおり`)
  process.exit(failed === 0 ? 0 : 1)
}
