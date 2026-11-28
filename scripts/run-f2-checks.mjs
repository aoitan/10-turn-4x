// M3 F2（formal/f2_road_supply.qnt・formal/witnesses/f2_witnesses.qnt）のモデル検査を1本ずつ直列に実行する（ADR-M3-01）。
//
// - TLC 全探索 2件（f2_road_supply_land / f2_road_supply_sea）: P-04・P-05（冪集合カット版と距離 witness 版の両方）・P-10・部隊整合
// - Apalache 有界 SMT 検査（--backend=apalache）は実施しない。BFS の foldl（8段）と距離 witness の foldl が記号展開され、
//   -Xmx8G でも f2_road_supply_land の --max-steps=2 が 698 秒で heap OOM、修正後も 15 分超停滞した（ADR-M3-01 改定）。
//   Apalache は Quint の型検査（Snowcat）と、Witness 用の TLA+ 変換（TLC の前段）にだけ使う。
// - TLC 負例 3件（壊れた step で期待した不変条件が破れ、終了コード 1 になる）
// - Witness 4件: Quint → TLA+ 変換（Apalache サーバー経由）→ tlc2.TLC -dumpTrace json（最短反例）→
//   scripts/tlc-trace-to-itf.mjs の convertF2TlcTraceToItf で厳格 ITF（artifacts/m3-witnesses/W2-0x.itf.json）→
//   scripts/f2-supply-witness.mjs（scripts/itf-strict.mjs 使用）で独立に確認
//
// Apalache（port 8822）と TLC は同時に起動しない（spawnSync で1本ずつ、並列なし・ポーリングなし）。
// 開始前に port 8822 に残った Apalache サーバーを止める。生ログは artifacts/m3-suite/<ID>.log、集計は artifacts/m3-suite/summary.json。
// 使い方: node scripts/run-f2-checks.mjs [ID の接頭辞 ...]（省略時は全9件）
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { performance } from "node:perf_hooks"
import { fileURLToPath } from "node:url"
import { checkSupplyWitness } from "./f2-supply-witness.mjs"
import { classifyTlcDirectResult, parseTlcStats } from "./quint-output.mjs"
import { convertF2TlcTraceToItf } from "./tlc-trace-to-itf.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
const QUINT = join(ROOT, "scripts/quint")
const JAVA_HOME = join(ROOT, ".tools/java/Contents/Home")
const JAVA_EXE = join(JAVA_HOME, "bin/java")
const APALACHE_JAR = join(ROOT, ".tools/quint/apalache-dist-0.62.4/apalache/lib/apalache.jar")
const LOG_DIR = join(ROOT, "artifacts/m3-suite")
const WITNESS_DIR = join(ROOT, "artifacts/m3-witnesses")
const MODEL = "formal/f2_road_supply.qnt"
const WITNESSES = "formal/witnesses/f2_witnesses.qnt"
const TLC = ["--backend=tlc", "--tlc-config=formal/tlc-f1.json"]
const APALACHE_PORT = 8822
// sea の TLC 全探索は P-05 を2本とも検査すると約1時間かかるので、1本あたり3時間まで待つ。
const TIMEOUT_MS = 10_800_000

// TLC 全探索で冪集合カット版と距離 witness 版の P-05 を両方検査する（ADR-M3-01）。
const TLC_INVARIANTS = [
  "invP04_RoadMatchesEntryHistory", "invP05_SupplyMatchesClosure", "invP05_SupplyClosureNoPowerset",
  "invP10_SeaUnownedAndRoutes", "invUnitsConsistent",
]

const ENV = {
  ...process.env,
  JAVA_HOME,
  PATH: `${join(JAVA_HOME, "bin")}:${process.env["PATH"] ?? ""}`,
  QUINT_HOME: join(ROOT, ".tools/quint"),
  JVM_ARGS: "-Xmx8G",
}

/**
 * @typedef {{ id: string, kind: "tlc" | "witness", expected: "pass" | "violation", args?: string[],
 *   witness?: { name: string, main: string, invariant: string, path: string } }} Check
 */

/** @type {Check[]} */
const CHECKS = [
  ...["land", "sea"].map((m) => ({
    id: `f2-tlc-${m}`, kind: /** @type {const} */ ("tlc"), expected: /** @type {const} */ ("pass"),
    args: ["verify", MODEL, `--main=f2_road_supply_${m}`, ...TLC, "--invariants", ...TLC_INVARIANTS],
  })),
  // f2-apalache-land / f2-apalache-sea は ADR-M3-01 改定により外した（-Xmx8G でも OOM・15 分超。冒頭コメント参照）。
  {
    id: "f2-tlc-neg-reset-road-p04", kind: "tlc", expected: "violation",
    args: ["verify", MODEL, "--main=f2_road_supply_land", ...TLC, "--step=stepResetRoadOnCapture", "--invariant=invP04_RoadMatchesEntryHistory"],
  },
  {
    id: "f2-tlc-neg-ignore-blockade-p05", kind: "tlc", expected: "violation",
    args: ["verify", MODEL, "--main=f2_road_supply_land", ...TLC, "--step=stepIgnoreEnemyBlockade", "--invariant=invP05_SupplyMatchesClosure"],
  },
  {
    id: "f2-tlc-neg-capture-sea-p10", kind: "tlc", expected: "violation",
    args: ["verify", MODEL, "--main=f2_road_supply_sea", ...TLC, "--step=stepCaptureSeaTile", "--invariant=invP10_SeaUnownedAndRoutes"],
  },
  ...[
    ["W2-01", "land", "not_W2_01_neutralRoadConnects"],
    ["W2-02", "land", "not_W2_02_cutToEnclave"],
    ["W2-03", "land", "not_W2_03_enclaveReconnected"],
    ["W2-04", "sea", "not_W2_04_seaRouteConnects"],
  ].map(([name, m, invariant]) => ({
    id: `f2-witness-${name}`, kind: /** @type {const} */ ("witness"), expected: /** @type {const} */ ("violation"),
    witness: {
      name: String(name), main: `f2_witnesses_${m}`, invariant: String(invariant),
      path: `artifacts/m3-witnesses/${name}.itf.json`,
    },
  })),
]

/** @param {string} command @param {string[]} args @param {{ stdoutFile?: string }} [opts] */
function run(command, args, opts = {}) {
  const started = performance.now()
  const proc = spawnSync(command, args, { cwd: ROOT, encoding: "utf8", env: ENV, maxBuffer: 512 * 1024 * 1024, timeout: TIMEOUT_MS })
  if (opts.stdoutFile) writeFileSync(opts.stdoutFile, proc.stdout ?? "")
  return {
    status: proc.status,
    out: `${opts.stdoutFile ? "" : proc.stdout ?? ""}${proc.stderr ?? ""}${proc.error ? `\n${proc.error.message}` : ""}`,
    ms: Math.round(performance.now() - started),
  }
}

/** port 8822 に残った Apalache サーバー（別の検査の残り）を止める。Apalache 以外のプロセスには触れない。 */
function stopStaleApalache() {
  const pids = (spawnSync("lsof", ["-t", `-iTCP:${APALACHE_PORT}`, "-sTCP:LISTEN"], { encoding: "utf8" }).stdout ?? "").split(/\s+/).filter(Boolean)
  for (const pid of pids) {
    const command = spawnSync("ps", ["-o", "command=", "-p", pid], { encoding: "utf8" }).stdout ?? ""
    if (!/apalache/i.test(command)) throw new Error(`port ${APALACHE_PORT} を Apalache 以外のプロセス ${pid} が使っています: ${command.trim()}`)
    process.kill(Number(pid), "SIGTERM")
    console.log(`残っていた Apalache サーバー（pid ${pid}）を止めました`)
  }
}

/** quint 経由の検査（TLC 全探索・TLC 負例）。 @param {Check} check */
function runQuint(check) {
  const args = /** @type {string[]} */ (check.args)
  const { status, out, ms } = run(QUINT, args)
  const log = `$ JVM_ARGS=${ENV.JVM_ARGS} quint ${args.join(" ")}\n${out}\nexit=${status} wall=${ms}ms\n`
  const violated = status === 1 && /\[violation\]|Invariant .* violated|found an error|Error.*invariant/i.test(out)
  const ok = check.expected === "pass" ? status === 0 && /\[ok\]/.test(out) : violated
  const tlc = check.kind === "tlc" ? parseTlcStats(out) : undefined
  return { ok: ok && tlc !== undefined, status, ms, log, tlc, note: "" }
}

/**
 * F2 の Witness モジュールを TLA+ へ変換する（quint compile が port 8822 の Apalache サーバーを起動・停止する）。
 * 変換後の TLA+ には main モジュールの否定の不変条件がすべて残るので、同じ盤面の Witness は1回の変換を共有する。
 * @param {string} tmp @param {string} main @param {string} invariant
 */
function compileWitnessTla(tmp, main, invariant) {
  const dir = join(tmp, main)
  mkdirSync(dir, { recursive: true })
  const rawPath = join(dir, "_raw.tla")
  // 64KB 超の TLA+ をパイプ経由で受けると途切れることがあるので、標準出力をファイルへ書く（run-v3-quint-suite.mjs と同じ）。
  const { status, out, ms } = run(QUINT, ["compile", WITNESSES, "--target=tlaplus", `--main=${main}`, `--invariant=${invariant}`], { stdoutFile: rawPath })
  const raw = existsSync(rawPath) ? readFileSync(rawPath, "utf8") : ""
  if (status !== 0) throw new Error(`TLA+ 変換に失敗しました（${main}）:\n${out}\n${raw.slice(0, 500)}`)
  const start = raw.search(/^-+ MODULE \S+ -+/m)
  if (start < 0) throw new Error(`TLA+ のヘッダが見つかりません（${main}）`)
  const tla = raw.slice(start)
  const module = tla.match(/^-+ MODULE (\S+) -+/m)?.[1]
  if (module !== main) throw new Error(`TLA+ のモジュール名 ${module} が ${main} ではありません`)
  const tlaPath = join(dir, `${main}.tla`)
  writeFileSync(tlaPath, tla)
  return { tlaPath, ms }
}

/**
 * Witness: TLC で否定の不変条件の最短反例を探し、-dumpTrace json を厳格 ITF へ変換して独立チェッカーで確かめる。
 * @param {Check} check @param {string} tmp @param {Map<string, { tlaPath: string, ms: number }>} compiled
 */
function runWitness(check, tmp, compiled) {
  const w = /** @type {NonNullable<Check["witness"]>} */ (check.witness)
  const dest = join(ROOT, w.path)
  rmSync(dest, { force: true })
  let compileMs = 0
  if (!compiled.has(w.main)) {
    const result = compileWitnessTla(tmp, w.main, w.invariant)
    compiled.set(w.main, result)
    compileMs = result.ms
  }
  const { tlaPath } = /** @type {{ tlaPath: string }} */ (compiled.get(w.main))
  if (!readFileSync(tlaPath, "utf8").includes(`\n${w.invariant} ==`)) throw new Error(`${tlaPath} に ${w.invariant} がありません`)
  const runDir = join(tmp, "runs", check.id)
  mkdirSync(join(runDir, "meta"), { recursive: true })
  const cfgPath = join(runDir, `${check.id}.cfg`)
  writeFileSync(cfgPath, `INIT q_init\nNEXT q_step\nINVARIANT ${w.invariant}\n`)
  const tracePath = join(runDir, "trace.json")
  const args = [
    "-Xmx4G", "-XX:+UseParallelGC", "-Xss515m", `-Djava.io.tmpdir=${runDir}`, "-cp", APALACHE_JAR, "tlc2.TLC",
    "-deadlock", "-nowarning", "-workers", "4", "-metadir", join(runDir, "meta"), "-config", cfgPath,
    "-dumpTrace", "json", tracePath, tlaPath,
  ]
  const { status, out, ms } = run(JAVA_EXE, args)
  const actual = classifyTlcDirectResult(status, out)
  const tlc = parseTlcStats(out)
  let ok = actual === "violation"
  let note = ""
  let extra = ""
  if (ok) {
    try {
      if (!existsSync(tracePath)) throw new Error("TLC -dumpTrace json が出力されませんでした")
      const itf = convertF2TlcTraceToItf(JSON.parse(readFileSync(tracePath, "utf8")))
      writeFileSync(dest, JSON.stringify(itf))
      note = checkSupplyWitness(w.name, itf.states)
    } catch (error) {
      ok = false
      note = `ITF 変換または独立チェッカーが拒否: ${error instanceof Error ? error.message : String(error)}`
      extra = `\n${note}\n`
    }
  } else {
    note = `TLC の結果が ${actual} でした`
  }
  const log = `$ java ${args.join(" ")}\n${out}${extra}\nexit=${status} wall=${ms}ms（TLA+ 変換 ${compileMs}ms）\n`
  return { ok, status, ms: ms + compileMs, log, tlc, note }
}

/** @param {ReturnType<typeof parseTlcStats>} tlc */
const tlcText = (tlc) => (tlc ? `生成 ${tlc.generated}・distinct ${tlc.distinct}・待ち ${tlc.queued}${tlc.depth === undefined ? "" : `・深さ ${tlc.depth}`}` : "")

const filters = process.argv.slice(2)
const selected = CHECKS.filter((c) => filters.length === 0 || filters.some((f) => c.id.startsWith(f)))
mkdirSync(LOG_DIR, { recursive: true })
mkdirSync(WITNESS_DIR, { recursive: true })
stopStaleApalache()

const tmp = mkdtempSync(join(ROOT, ".tmp-f2-checks-"))
/** @type {Map<string, { tlaPath: string, ms: number }>} */
const compiled = new Map()
/** @type {Record<string, unknown>[]} */
const summary = []
let failed = 0
try {
  for (const check of selected) {
    const result = check.kind === "witness" ? runWitness(check, tmp, compiled) : runQuint(check)
    writeFileSync(join(LOG_DIR, `${check.id}.log`), result.log)
    if (!result.ok) failed += 1
    const detail = [tlcText(result.tlc), result.note].filter(Boolean).join(" ")
    console.log(`${result.ok ? "OK" : "NG"} ${check.id} 期待=${check.expected} exit=${result.status} ${result.ms}ms ${detail}`)
    summary.push({ id: check.id, kind: check.kind, expected: check.expected, ok: result.ok, exit: result.status, wallMs: result.ms, tlc: result.tlc, note: result.note })
  }
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
writeFileSync(join(LOG_DIR, "summary.json"), `${JSON.stringify({ finishedAt: new Date().toISOString(), jvmArgs: ENV.JVM_ARGS, checks: summary }, null, 2)}\n`)
console.log(`${selected.length - failed}/${selected.length} 件が期待どおり`)
process.exit(failed === 0 ? 0 : 1)
