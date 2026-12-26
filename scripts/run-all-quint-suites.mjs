// 全モデル（F0〜F9）の形式検証スイートを1つずつ直列に実行する（npm run quint:verify:all）。
// 各スイートは Apalache サーバーの port 8822 を共有し、開始時に残っている Apalache の JVM を止めるので、並列には実行しない。
// 途中で不合格になっても残りを続け、最後に一覧を出す。1つでも不合格なら終了コード 1。
// v3 は smoke・poc と F1 を含む（F1 は m3 でも検査する）。レポートは各スイートが docs/handoffs/reports/ に書く。
// 使い方: node scripts/run-all-quint-suites.mjs [スイート名 ...]（省略時は全件。例: npm run quint:verify:all -- m4a f9）
import { spawnSync } from "node:child_process"
import { join } from "node:path"
import { isMain, ROOT } from "./formal-checks.mjs"

/** スイート名 → scripts/ のファイル名。 @type {Readonly<Record<string, string>>} */
export const QUINT_SUITES = Object.freeze({
  v3: "run-v3-quint-suite.mjs",
  m3: "run-m3-quint-suite.mjs",
  m4a: "run-m4a-quint-suite.mjs",
  m4b: "run-m4b-quint-suite.mjs",
  m5a: "run-m5a-quint-suite.mjs",
  m5c: "run-m5c-quint-suite.mjs",
  m8a: "run-m8a-quint-suite.mjs",
  f9: "run-m14-f9-quint-suite.mjs",
  f10: "run-f10-quint-suite.mjs",
  f11: "run-f11-quint-suite.mjs",
})

/** @param {string[]} argv @returns {string[]} */
export function selectSuites(argv) {
  const unknown = argv.filter((name) => !Object.hasOwn(QUINT_SUITES, name))
  if (unknown.length > 0) throw new RangeError(`不明なスイート: ${unknown.join(", ")}（${Object.keys(QUINT_SUITES).join(", ")}）`)
  return argv.length === 0 ? Object.keys(QUINT_SUITES) : argv
}

/**
 * @param {string[]} names @param {(file: string) => number | null} run 終了コードを返す（シグナルで止まったときは null）
 * @returns {{ name: string, ok: boolean, status: number | null, ms: number }[]}
 */
export function runSuites(names, run) {
  return names.map((name) => {
    console.log(`\n===== ${name} =====`)
    const start = Date.now()
    const status = run(/** @type {string} */ (QUINT_SUITES[name]))
    return { name, ok: status === 0, status, ms: Date.now() - start }
  })
}

if (isMain(import.meta.url)) {
  /** @type {string[]} */
  let names
  try {
    names = selectSuites(process.argv.slice(2))
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(2)
  }
  const results = runSuites(names, (file) => spawnSync(process.execPath, [join(ROOT, "scripts", file)], { cwd: ROOT, stdio: "inherit" }).status)
  console.log("\n===== 集計 =====")
  for (const r of results) console.log(`${r.ok ? "OK" : "NG"} ${r.name} exit=${r.status} ${(r.ms / 60_000).toFixed(1)}分`)
  process.exit(results.every((r) => r.ok) ? 0 : 1)
}
