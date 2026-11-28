// M3 F2（formal/f2_road_supply.qnt・formal/witnesses/f2_witnesses.qnt）のモデル検査を1本ずつ直列に実行する（ADR-M3-01）。
//
// - TLC 全探索 2件（f2_road_supply_land / f2_road_supply_sea）: P-04・P-05（冪集合カット版と距離 witness 版の両方）・P-10・部隊整合
// - Apalache 有界 SMT 検査（--backend=apalache）は実施しない。BFS の foldl（8段）と距離 witness の foldl が記号展開され、
//   -Xmx8G でも f2_road_supply_land の --max-steps=2 が 698 秒で heap OOM、修正後も 15 分超停滞した（ADR-M3-01 改定）。
//   Apalache は Quint の型検査（Snowcat）と、TLC の前段の TLA+ 変換にだけ使う。
// - TLC 負例 3件・Witness 4件は scripts/m3-checks.mjs の M3 スイートと同じ定義
//
// TLC は quint compile --target=tlaplus → Apalache サーバーの終了（close）待ち → Apalache JVM なしの確認 → tlc2.TLC の直接起動、
// の順で実行する（quint verify --backend=tlc は使わない。M3-A01-S01、scripts/formal-jvm.mjs）。並列・ポーリングなし。
// 生ログは artifacts/m3-suite/<ID>.log、集計は artifacts/m3-suite/summary.json。
// 使い方: node scripts/run-f2-checks.mjs [ID の接頭辞 ...]（省略時は全9件）
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { APALACHE_JVM_ARGS, isMain, ROOT, runChecksSerially, selectChecks, tlcCheck } from "./formal-checks.mjs"
import { F2, F2_NEGATIVE_CHECKS, F2_WITNESS_CHECKS } from "./m3-checks.mjs"

// sea の TLC 全探索は P-05 を2本とも検査すると2時間超かかるので、1本あたり3時間まで待つ。
const TIMEOUT_MS = 10_800_000

// TLC 全探索で冪集合カット版と距離 witness 版の P-05 を両方検査する（ADR-M3-01）。
export const F2_TLC_INVARIANTS = [
  "invP04_RoadMatchesEntryHistory", "invP05_SupplyMatchesClosure", "invP05_SupplyClosureNoPowerset",
  "invP10_SeaUnownedAndRoutes", "invUnitsConsistent",
]

/** @type {import("./formal-checks.mjs").Check[]} */
export const F2_CHECKS = [
  ...["land", "sea"].map((m) => tlcCheck("F2", `f2-tlc-${m}`, `${F2_TLC_INVARIANTS.join("、")}（P-05 は両版）`, "pass",
    { file: F2, main: `f2_road_supply_${m}`, invariants: F2_TLC_INVARIANTS, temporal: [] })),
  // f2-apalache-land / f2-apalache-sea は ADR-M3-01 改定により外した（-Xmx8G でも OOM・15 分超。冒頭コメント参照）。
  ...F2_NEGATIVE_CHECKS,
  ...F2_WITNESS_CHECKS,
]

if (isMain(import.meta.url)) {
  const logDir = join(ROOT, "artifacts/m3-suite")
  mkdirSync(join(ROOT, "artifacts/m3-witnesses"), { recursive: true })
  const selected = selectChecks(process.argv.slice(2), F2_CHECKS)
  const results = await runChecksSerially(selected, { logDir, tmpPrefix: ".tmp-f2-checks-", timeoutMs: TIMEOUT_MS })
  const failed = results.filter((r) => !r.ok).length
  writeFileSync(join(logDir, "summary.json"), `${JSON.stringify({
    finishedAt: new Date().toISOString(), jvmArgs: APALACHE_JVM_ARGS,
    checks: results.map((r) => ({ id: r.check.id, kind: r.check.kind, expected: r.check.expected, ok: r.ok, exit: r.status, wallMs: r.ms, tlc: r.tlc, note: r.note })),
  }, null, 2)}\n`)
  console.log(`${selected.length - failed}/${selected.length} 件が期待どおり`)
  process.exit(failed === 0 ? 0 : 1)
}
