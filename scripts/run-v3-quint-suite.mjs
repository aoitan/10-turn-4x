// v0.3（逐次ターン・ヘクス）の形式検証を実行し、docs/handoffs/reports/v3-verification.md に集計する。
// smoke・poc の導入確認と、formal/f1_turn_*.qnt・formal/witnesses/f1_turn_witnesses.qnt の全35検査を含む。
//
// 高速化設計:
// - サーバー不要の typecheck / test / run（12件）は並列実行する。
// - Apalache 有界検査（4件）は port 8822 へ直列実行する（v3-apalache-main は --max-steps=2 でクロスチェックし、
//   2ターン全域は v3-tlc-main が完全網羅する）。
// - TLC 検査（11件）と Witness 反例探索（8件）は、専用 Apalache サーバー（1回起動）で TLA+ へ一括変換した後、
//   同梱の tlc2.TLC を直接起動（-Xmx4G / -XX:+UseParallelGC）して並列実行する。
// - Witness 反例は TLC の `-dumpTrace json` を scripts/tlc-trace-to-itf.mjs で厳格 ITF へ変換し、
//   無改変の独立 JS チェッカー（scripts/f1-turn-witness.mjs）で検証する。
// - 生ログは artifacts/v3-suite/<ID>.log に残す。
import { spawn, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { connect } from "node:net"
import { dirname, join } from "node:path"
import { performance } from "node:perf_hooks"
import { fileURLToPath } from "node:url"
import { checkTurnWitness, classifyTransitions } from "./f1-turn-witness.mjs"
import {
  classifyResult,
  classifyTlcDirectResult,
  parseApalacheDepth,
  parseApalacheVersion,
  parseJavaVersion,
  parseQuintMillis,
  parseTestCounts,
  parseTlcStats,
  parseTlcVersion,
  parseTraceLength,
  renderReport,
} from "./quint-output.mjs"
import { parseStrictItfJson, parseStrictJson } from "./itf-strict.mjs"
import { convertTlcTraceToItf } from "./tlc-trace-to-itf.mjs"

/** @typedef {import("./quint-output.mjs").CheckKind} CheckKind */
/** @typedef {import("./quint-output.mjs").CheckResult} CheckResult */
/** @typedef {import("./quint-output.mjs").Outcome} Outcome */
/**
 * @typedef {{
 *   id: string,
 *   model: string,
 *   kind: CheckKind,
 *   property: string,
 *   expected: "pass" | "violation",
 *   args: string[],
 *   timeoutMs?: number,
 *   itf?: { paths: string[], check: (states: Record<string, any>[]) => string },
 *   tlcDirect?: {
 *     compileKey: string,
 *     input: string,
 *     compileArgs: string[],
 *     cfgLines: string[],
 *     workers: number,
 *     maxHeap: string,
 *     wave: "heavy" | "light",
 *     witnessName?: string,
 *     outItfPath?: string,
 *   }
 * }} Check
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
const REPORT = join(ROOT, "docs/handoffs/reports/v3-verification.md")
const LOG_DIR = join(ROOT, "artifacts/v3-suite")
const JAVA_BIN_DIR = join(ROOT, ".tools/java/Contents/Home/bin")
const JAVA_EXE = join(JAVA_BIN_DIR, "java")
const APALACHE_DIR = join(ROOT, ".tools/quint/apalache-dist-0.62.4/apalache")
const APALACHE_JAR = join(APALACHE_DIR, "lib/apalache.jar")
const APALACHE_BIN = join(APALACHE_DIR, "bin/apalache-mc")

const APALACHE_SERVER_PORT = 8822
const COMPILE_SERVER_PORT = 18822
const TIMEOUT_MS = 600_000
const LONG_TIMEOUT_MS = 1_800_000
const SMOKE = "formal/toolchain-smoke.qnt"
const POC = "formal/poc_minimal.qnt"
const TYPES = "formal/f1_turn_types.qnt"
const TYPES_TESTS = "formal/f1_turn_types_tests.qnt"
const MOVE = "formal/f1_turn_movement.qnt"
const WITNESS = "formal/witnesses/f1_turn_witnesses.qnt"
const TLC_CONFIG = "formal/tlc-f1.json"
const TLC = ["--backend=tlc", "--tlc-config=formal/tlc.json"]
const MOVE_TLC = ["--backend=tlc", `--tlc-config=${TLC_CONFIG}`]
const MAIN = "f1_turn_movement"
const TEN = "f1_turn_ten_turns"
const HISTORY = "propTurnTransitions"

/** @param {string} path */
const read = (path) => readFileSync(join(ROOT, path), "utf8")

/** @param {string} source @param {string} name */
const pureVal = (source, name) => source.match(new RegExp(`^\\s*pure val ${name}(?:: [^=]+)? = (.+)$`, "m"))?.[1]

/**
 * モジュールが f1_turn_machine に渡した定数を読む。読めなければ検査を始めない。
 * @param {string} path @param {string} module @returns {Record<string, string>}
 */
function turnInstance(path, module) {
  const body = read(path).split(/^module /m).find((part) => part.startsWith(`${module} `))
  const args = body?.match(/import f1_turn_machine\(([^]*?)\)\.\*/)?.[1]
  if (!args) throw new Error(`${path} の ${module} から設定を読めません`)
  /** @type {Record<string, string>} */
  const params = {}
  // PLOTTABLE = Set("A0", "B0") のようにカンマを含む値があるので、定数名の前で区切る。
  for (const match of args.matchAll(/(\w+)\s*=\s*([^]*?)(?=,\s*\w+\s*=|$)/g)) params[/** @type {string} */ (match[1])] = /** @type {string} */ (match[2]).trim()
  for (const name of ["BOARD", "MAX_TURNS", "PLOTTABLE", "TRACK_SNAPSHOT", "TRAFFIC_CAP"]) {
    if (!(name in params)) throw new Error(`${path} の ${module} に ${name} がありません`)
  }
  return params
}

const MAIN_INSTANCE = turnInstance(MOVE, MAIN)
const TEN_INSTANCE = turnInstance(MOVE, TEN)
const WITNESS_INSTANCE = turnInstance(WITNESS, "f1_turn_witnesses")

const INVARIANTS = [
  "invP01_NoStacking", "invP02_SlotAndMpBounds", "invP03_OwnerOnlyUpdatedAtTurnEnd", "invP05_EmptyCapitalPassDoesNotWin",
  "invP06_NoRevisitWithinTurn", "invP07_TrafficAndRoadConsistency", "invP10_SeaImpassableAndUnowned", "invP11_FinishedIsFrozen",
  "invWinnerMatchesCapitals", "invHpRange", "invTrafficNonNegative", "invUnitStandsOnOwnLand",
]

// Apalache の有界検査は State 0〜2 のクロスチェックにとどめ、2ターン全域（最大20ステップ＋決着後1）は TLC 全探索で網羅する。
const APALACHE_MAX_STEPS = 2

/** @param {Record<string, any>[]} states */
function checkMbt(states) {
  if (!states.every((state) => "mbt::actionTaken" in state && "mbt::nondetPicks" in state)) {
    throw new Error("mbt::actionTaken または mbt::nondetPicks のない状態があります")
  }
  return `ITF ${states.length}状態、全状態にmbt情報あり`
}

/** ランダムな実行も、独立チェッカーが1ステップずつ説明できる。 @param {Record<string, any>[]} states */
function checkTurnRun(states) {
  checkMbt(states)
  const transitions = classifyTransitions(states)
  return `ITF ${states.length}状態、全状態にmbt情報あり、独立チェッカーで${transitions.length}遷移を分類`
}

/** @param {Record<string, any>[]} states */
function checkPocWitness(states) {
  const conflicts = states.at(-1)?.conflictNodes?.["#set"]
  if (!Array.isArray(conflicts) || conflicts.length === 0) throw new Error("反例の最終状態に競合がありません")
  return `反例ITF ${states.length}状態、最終状態で競合あり`
}

/** @param {string} id @param {string} main @param {string[]} extra @param {"pass" | "violation"} expected @param {string} property @returns {Check} */
function moveTlc(id, main, extra, expected, property) {
  const isFullRun = expected === "pass"
  const compileArgs = [`--main=${main}`]
  const cfgLines = ["INIT q_init", "NEXT q_step"]
  const stepArg = extra.find((arg) => arg.startsWith("--step="))
  if (stepArg) compileArgs.push(stepArg)

  if (extra.includes("--invariants")) {
    compileArgs.push(`--invariant=${INVARIANTS.join(",")}`)
    cfgLines.push("INVARIANT q_inv")
  } else {
    const invArg = extra.find((arg) => arg.startsWith("--invariant="))
    if (invArg) {
      compileArgs.push(invArg)
      cfgLines.push("INVARIANT q_inv")
    } else if (extra.includes("--no-invariant")) {
      compileArgs.push("--no-invariant")
    }
  }
  const temporalArg = extra.find((arg) => arg.startsWith("--temporal="))
  if (temporalArg) {
    compileArgs.push(temporalArg)
    cfgLines.push("PROPERTY q_temporalProps")
  }

  return {
    id,
    model: `${MOVE}（${main}）`,
    kind: "tlc",
    property,
    expected,
    timeoutMs: LONG_TIMEOUT_MS,
    args: ["verify", MOVE, `--main=${main}`, ...MOVE_TLC, ...extra],
    tlcDirect: {
      compileKey: id,
      input: MOVE,
      compileArgs,
      cfgLines,
      workers: isFullRun ? 5 : 2,
      maxHeap: isFullRun ? "-Xmx4G" : "-Xmx1G",
      wave: isFullRun ? "heavy" : "light",
    },
  }
}

/** @param {string} name @param {string} invariant @returns {Check} */
function turnWitness(name, invariant) {
  const path = `artifacts/v3-witnesses/${name}.itf.json`
  return {
    id: `v3-witness-${name}`,
    model: `${WITNESS}（f1_turn_witnesses）`,
    kind: "tlc",
    property: invariant,
    expected: "violation",
    timeoutMs: TIMEOUT_MS,
    args: [
      "verify", WITNESS, "--main=f1_turn_witnesses", "--backend=tlc",
      `--tlc-config=${TLC_CONFIG}`, `--invariant=${invariant}`,
    ],
    itf: { paths: [path], check: (states) => checkTurnWitness(name, states) },
    tlcDirect: {
      compileKey: "v3-witness-shared",
      input: WITNESS,
      compileArgs: ["--main=f1_turn_witnesses", "--invariant=not_W01_step1StopCapture"],
      cfgLines: ["INIT q_init", "NEXT q_step", `INVARIANT ${invariant}`],
      workers: 2,
      maxHeap: "-Xmx1G",
      wave: "light",
      witnessName: name,
      outItfPath: path,
    },
  }
}

const RUN_ITF = [0, 1, 2].map((seq) => `artifacts/v3-run_${seq}.itf.json`)

/** @type {Check[]} */
const CHECKS = [
  // ===== 導入確認 =====
  { id: "smoke-typecheck", model: SMOKE, kind: "typecheck", property: "型・effect", expected: "pass", args: ["typecheck", SMOKE] },
  { id: "smoke-apalache", model: SMOKE, kind: "apalache", property: "bounded", expected: "pass", args: ["verify", SMOKE, "--backend=apalache", "--max-steps=8", "--invariant=bounded"] },
  {
    id: "smoke-tlc", model: SMOKE, kind: "tlc", property: "bounded", expected: "pass",
    args: ["verify", SMOKE, ...TLC, "--invariant=bounded"],
    tlcDirect: {
      compileKey: "smoke-tlc", input: SMOKE, compileArgs: ["--invariant=bounded"],
      cfgLines: ["INIT q_init", "NEXT q_step", "INVARIANT q_inv"], workers: 1, maxHeap: "-Xmx1G", wave: "light",
    },
  },
  { id: "poc-typecheck", model: POC, kind: "typecheck", property: "型・effect", expected: "pass", args: ["typecheck", POC] },
  { id: "poc-test", model: POC, kind: "test", property: "runテスト", expected: "pass", args: ["test", POC] },
  {
    id: "poc-run-mbt", model: POC, kind: "run", property: "ITF生成（--mbt）", expected: "pass",
    args: ["run", POC, "--mbt", "--seed=1", "--max-samples=10", "--max-steps=5", "--out-itf=artifacts/poc.itf.json"],
    itf: { paths: ["artifacts/poc.itf.json"], check: checkMbt },
  },
  { id: "poc-apalache-stacking", model: POC, kind: "apalache", property: "invNoStacking", expected: "pass", args: ["verify", POC, "--backend=apalache", "--max-steps=5", "--invariant=invNoStacking"] },
  {
    id: "poc-tlc-stacking", model: POC, kind: "tlc", property: "invNoStacking", expected: "pass",
    args: ["verify", POC, ...TLC, "--invariant=invNoStacking"],
    tlcDirect: {
      compileKey: "poc-tlc-stacking", input: POC, compileArgs: ["--invariant=invNoStacking"],
      cfgLines: ["INIT q_init", "NEXT q_step", "INVARIANT q_inv"], workers: 1, maxHeap: "-Xmx1G", wave: "light",
    },
  },
  {
    id: "poc-apalache-witness", model: POC, kind: "apalache", property: "witnessNoConflictYet", expected: "violation",
    args: ["verify", POC, "--backend=apalache", "--max-steps=5", "--invariant=witnessNoConflictYet", "--out-itf=artifacts/poc-witness.itf.json"],
    itf: { paths: ["artifacts/poc-witness.itf.json"], check: checkPocWitness },
  },
  {
    id: "poc-tlc-witness", model: POC, kind: "tlc", property: "witnessNoConflictYet", expected: "violation",
    args: ["verify", POC, ...TLC, "--invariant=witnessNoConflictYet"],
    tlcDirect: {
      compileKey: "poc-tlc-witness", input: POC, compileArgs: ["--invariant=witnessNoConflictYet"],
      cfgLines: ["INIT q_init", "NEXT q_step", "INVARIANT q_inv"], workers: 1, maxHeap: "-Xmx1G", wave: "light",
    },
  },

  // ===== v0.3 型・runテスト =====
  { id: "v3-types-typecheck", model: TYPES, kind: "typecheck", property: "型・effect", expected: "pass", args: ["typecheck", TYPES] },
  { id: "v3-types-test", model: TYPES_TESTS, kind: "test", property: "runテスト", expected: "pass", args: ["test", TYPES_TESTS] },
  { id: "v3-move-typecheck", model: MOVE, kind: "typecheck", property: "型・effect", expected: "pass", args: ["typecheck", MOVE] },
  { id: "v3-move-test", model: `${MOVE}（${MAIN}）`, kind: "test", property: "runテスト", expected: "pass", args: ["test", MOVE, `--main=${MAIN}`] },
  { id: "v3-move-test-ten-turns", model: `${MOVE}（${TEN}）`, kind: "test", property: "runテスト（D-12・縮約）", expected: "pass", args: ["test", MOVE, `--main=${TEN}`] },
  { id: "v3-witness-typecheck", model: WITNESS, kind: "typecheck", property: "型・effect", expected: "pass", args: ["typecheck", WITNESS] },
  { id: "v3-witness-test", model: `${WITNESS}（f1_turn_witnesses）`, kind: "test", property: "runテスト（述語の正例・負例）", expected: "pass", args: ["test", WITNESS] },
  {
    id: "v3-run-mbt", model: `${MOVE}（${MAIN}）`, kind: "run", property: "ITF生成（--mbt）と独立チェッカーでの遷移分類", expected: "pass",
    args: ["run", MOVE, `--main=${MAIN}`, "--mbt", "--seed=1", "--max-samples=20", "--max-steps=24", "--n-traces=3", "--out-itf=artifacts/v3-run_{seq}.itf.json"],
    itf: { paths: RUN_ITF, check: checkTurnRun },
  },

  // ===== Apalache 有界検査（主設定・2ステップクロスチェック＋負例2本） =====
  {
    id: "v3-apalache-main", model: `${MOVE}（${MAIN}）`, kind: "apalache", property: INVARIANTS.join("、"), expected: "pass", timeoutMs: LONG_TIMEOUT_MS,
    args: ["verify", MOVE, `--main=${MAIN}`, "--backend=apalache", `--max-steps=${APALACHE_MAX_STEPS}`, "--invariants", ...INVARIANTS],
  },
  {
    id: "v3-apalache-neg-capture-p03", model: `${MOVE}（${MAIN}）`, kind: "apalache",
    property: "invP03_OwnerOnlyUpdatedAtTurnEnd（stepCaptureOnMove）", expected: "violation",
    args: ["verify", MOVE, `--main=${MAIN}`, "--backend=apalache", `--max-steps=${APALACHE_MAX_STEPS}`, "--step=stepCaptureOnMove", "--invariant=invP03_OwnerOnlyUpdatedAtTurnEnd"],
  },
  {
    id: "v3-apalache-neg-revisit-p06", model: `${MOVE}（${MAIN}）`, kind: "apalache",
    property: "invP06_NoRevisitWithinTurn（stepRevisit）", expected: "violation",
    args: ["verify", MOVE, `--main=${MAIN}`, "--backend=apalache", `--max-steps=${APALACHE_MAX_STEPS}`, "--step=stepRevisit", "--invariant=invP06_NoRevisitWithinTurn"],
  },

  // ===== TLC 全探索 =====
  moveTlc("v3-tlc-main", MAIN, ["--invariants", ...INVARIANTS, `--temporal=${HISTORY}`], "pass", `${INVARIANTS.join("、")}、時相 ${HISTORY}`),
  moveTlc("v3-tlc-ten-turns", TEN, ["--invariants", ...INVARIANTS, `--temporal=${HISTORY}`], "pass", `${INVARIANTS.join("、")}、時相 ${HISTORY}（Option A+B）`),

  // ===== TLC 負例（壊れた step を検査が拒否する。検査が空虚でない） =====
  moveTlc("v3-tlc-neg-capture-p03", MAIN, ["--step=stepCaptureOnMove", "--invariant=invP03_OwnerOnlyUpdatedAtTurnEnd"], "violation", "invP03_OwnerOnlyUpdatedAtTurnEnd（stepCaptureOnMove）"),
  moveTlc("v3-tlc-neg-revisit-p06", MAIN, ["--step=stepRevisit", "--invariant=invP06_NoRevisitWithinTurn"], "violation", "invP06_NoRevisitWithinTurn（stepRevisit）"),
  moveTlc("v3-tlc-neg-thaw-p11", MAIN, ["--step=stepThawFinished", "--invariant=invP11_FinishedIsFrozen"], "violation", "invP11_FinishedIsFrozen（stepThawFinished）"),
  moveTlc("v3-tlc-neg-capture-ten", TEN, ["--step=stepCaptureOnMove", "--no-invariant", `--temporal=${HISTORY}`], "violation", `時相 ${HISTORY}（stepCaptureOnMove）`),
  moveTlc("v3-tlc-neg-revisit-ten", TEN, ["--step=stepRevisit", "--no-invariant", `--temporal=${HISTORY}`], "violation", `時相 ${HISTORY}（stepRevisit）`),
  moveTlc("v3-tlc-neg-thaw-ten", TEN, ["--step=stepThawFinished", "--no-invariant", `--temporal=${HISTORY}`], "violation", `時相 ${HISTORY}（stepThawFinished）`),

  // ===== Witness 8本（TLC 反例 `-dumpTrace json` → ITF 変換 → 独立 JS チェッカーで確認） =====
  turnWitness("W-01", "not_W01_step1StopCapture"),
  turnWitness("W-02", "not_W02_twoStepPassNonCapture"),
  turnWitness("W-03", "not_W03_twoUnitsSameTurn"),
  turnWitness("W-04", "not_W04_step1ThenAttackFailStaysOnMid"),
  turnWitness("W-05", "not_W05_attackKillAdvance"),
  turnWitness("W-06", "not_W06_emptyCapitalPassNonWin"),
  turnWitness("W-07", "not_W07_capitalFallFrozen"),
  turnWitness("W-08", "not_W08_roadBuilt"),
]

const ENV = {
  ...process.env,
  JAVA_HOME: join(ROOT, ".tools/java/Contents/Home"),
  PATH: `${JAVA_BIN_DIR}:${process.env["PATH"] ?? ""}`,
  QUINT_HOME: join(ROOT, ".tools/quint"),
  JVM_ARGS: process.env["JVM_ARGS"] ?? "-Xmx8G",
}

/** @param {string} command @param {string[]} args @param {number} [timeout] @param {NodeJS.ProcessEnv} [env] */
function executeSync(command, args, timeout = TIMEOUT_MS, env = ENV) {
  const startedAt = performance.now()
  const proc = spawnSync(command, args, { cwd: ROOT, encoding: "utf8", timeout, maxBuffer: 64 * 1024 * 1024, env })
  return {
    exitCode: proc.status,
    out: `${proc.stdout ?? ""}${proc.stderr ?? ""}${proc.error ? `\n${proc.error.message}` : ""}`,
    wallMs: Math.round(performance.now() - startedAt),
  }
}

/** @param {string} command @param {string[]} args @param {{ timeout?: number, env?: NodeJS.ProcessEnv, stdoutFile?: string }} [opts] */
function executeAsync(command, args, { timeout = TIMEOUT_MS, env = ENV, stdoutFile } = {}) {
  return new Promise((resolve) => {
    const startedAt = performance.now()
    const stdoutFd = stdoutFile ? openSync(stdoutFile, "w") : undefined
    const child = spawn(command, args, { cwd: ROOT, env, stdio: ["ignore", stdoutFd ?? "pipe", "pipe"] })
    /** @type {string[]} */
    const chunks = []
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      child.kill("SIGKILL")
    }, timeout)

    if (child.stdout) child.stdout.on("data", (d) => chunks.push(d.toString()))
    if (child.stderr) child.stderr.on("data", (d) => chunks.push(d.toString()))
    child.on("error", (err) => {
      clearTimeout(timer)
      if (stdoutFd !== undefined) closeSync(stdoutFd)
      resolve({ exitCode: null, out: `${chunks.join("")}\n${err.message}`, wallMs: Math.round(performance.now() - startedAt) })
    })
    child.on("close", (code) => {
      clearTimeout(timer)
      if (stdoutFd !== undefined) closeSync(stdoutFd)
      const extra = timedOut ? `\nTimeout after ${timeout}ms` : ""
      resolve({ exitCode: timedOut ? null : code, out: `${chunks.join("")}${extra}`, wallMs: Math.round(performance.now() - startedAt) })
    })
  })
}

/** @template T, R @param {T[]} items @param {number} concurrency @param {(item: T) => Promise<R>} fn @returns {Promise<R[]>} */
async function mapPool(items, concurrency, fn) {
  /** @type {R[]} */
  const results = new Array(items.length)
  let next = 0
  async function worker() {
    while (next < items.length) {
      const idx = next++
      results[idx] = await fn(/** @type {T} */ (items[idx]))
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()))
  return results
}

/** @param {number} port @returns {Promise<boolean>} */
function isServerRunning(port) {
  return new Promise((resolve) => {
    const socket = connect({ port, host: "localhost" })
    socket.once("connect", () => { socket.destroy(); resolve(true) })
    socket.once("error", () => resolve(false))
  })
}

/** 複数回の `quint compile --target=tlaplus` 用に Apalache サーバーを 1 回起動する。 @param {number} port */
async function startCompileServer(port) {
  const proc = spawn(APALACHE_BIN, ["server", `--port=${port}`], {
    cwd: ROOT,
    env: { ...ENV, JVM_ARGS: "-Xmx2G" },
    stdio: ["ignore", "pipe", "pipe"],
  })
  /** @type {string[]} */
  const logs = []
  proc.stdout.on("data", (d) => logs.push(d.toString()))
  proc.stderr.on("data", (d) => logs.push(d.toString()))
  const deadline = Date.now() + 20_000
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) throw new Error(`Apalache コンパイルサーバーが起動直後に終了しました (${proc.exitCode}):\n${logs.join("")}`)
    if (await isServerRunning(port)) return proc
    await new Promise((r) => setTimeout(r, 100))
  }
  proc.kill("SIGKILL")
  throw new Error(`Apalache コンパイルサーバーが port ${port} で起動しませんでした:\n${logs.join("")}`)
}

/** @param {import("node:child_process").ChildProcess} proc */
async function stopServer(proc) {
  if (proc.exitCode !== null) return
  proc.kill("SIGTERM")
  const deadline = Date.now() + 3000
  while (proc.exitCode === null && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 50))
  }
  if (proc.exitCode === null) proc.kill("SIGKILL")
}

/**
 * Quint 仕様を TLA+ ファイルへコンパイルし、モジュール名一致の `.tla` パスを返す。
 * `quint compile` は 64KB 超の TLA+ をパイプ出力すると `process.exit(0)` で途切れることがあるため、通常ファイルへ直接書き出す。
 * @param {string} tmpRoot @param {string} key @param {string} input @param {string[]} compileArgs @param {number} port
 */
async function compileToTla(tmpRoot, key, input, compileArgs, port) {
  const dir = join(tmpRoot, "compiled", key)
  mkdirSync(dir, { recursive: true })
  const rawPath = join(dir, "_raw.tla")
  const out = await executeAsync("./scripts/quint", [
    "compile", input, "--target=tlaplus", `--server-endpoint=localhost:${port}`, ...compileArgs,
  ], { stdoutFile: rawPath })
  const rawText = existsSync(rawPath) ? readFileSync(rawPath, "utf8") : ""
  if (out.exitCode !== 0) throw new Error(`TLA+ コンパイル失敗 (${key}):\n${out.out}\n${rawText.slice(0, 500)}`)
  const start = rawText.search(/^-+ MODULE \S+ -+/m)
  if (start < 0) throw new Error(`TLA+ ヘッダが見つかりません (${key}):\n${out.out}\n${rawText.slice(0, 500)}`)
  const tlaCode = rawText.slice(start)
  const modName = tlaCode.match(/^-+ MODULE (\S+) -+/m)?.[1]
  if (!modName) throw new Error(`TLA+ モジュール名を読めません (${key})`)
  const tlaPath = join(dir, `${modName}.tla`)
  writeFileSync(tlaPath, tlaCode)
  return tlaPath
}

/** @param {Check} check @param {Outcome} actual @param {string} out @param {number} wallMs @param {number | null} exitCode @param {string} displayCmd @returns {{ out: string, result: CheckResult }} */
function finalizeCheck(check, actual, out, wallMs, exitCode, displayCmd) {
  writeFileSync(join(LOG_DIR, `${check.id}.log`), out)
  const tlc = check.kind === "tlc" ? parseTlcStats(out) : undefined
  /** @type {string[]} */
  const notes = []
  let ok = actual === check.expected

  if (check.kind === "tlc" && !tlc) {
    ok = false
    notes.push("TLCの状態数を読めませんでした")
  }
  if (check.kind === "tlc" && actual === "violation" && tlc) {
    notes.push(tlc.queued > 0 ? "反例発見時点で打ち切り（状態数は途中の値）" : "反例あり")
  }
  for (const path of check.itf?.paths ?? []) {
    try {
      if (!existsSync(join(ROOT, path))) throw new Error(`${path} が生成されていません`)
      notes.push(/** @type {NonNullable<Check["itf"]>} */ (check.itf).check(parseStrictItfJson(read(path), path).states))
    } catch (error) {
      ok = false
      notes.push(`ITFの確認に失敗: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  const specified = check.args.find((arg) => arg.startsWith("--max-steps="))?.split("=")[1]
  const traceLength = check.kind === "run" ? parseTraceLength(out) : undefined
  return {
    out,
    result: {
      id: check.id,
      model: check.model,
      command: displayCmd,
      property: check.property,
      kind: check.kind,
      expected: check.expected,
      actual,
      ok,
      exitCode,
      wallMs,
      toolMs: parseQuintMillis(out),
      maxSteps: specified === undefined ? undefined : Number(specified),
      reached:
        check.kind === "apalache" ? parseApalacheDepth(out) : traceLength === undefined ? undefined : traceLength - 1,
      tlc,
      tests: check.kind === "test" ? parseTestCounts(out) : undefined,
      notes,
    },
  }
}

/** @param {Check} check */
function clearItfOutputs(check) {
  for (const path of check.itf?.paths ?? []) {
    mkdirSync(dirname(join(ROOT, path)), { recursive: true })
    rmSync(join(ROOT, path), { force: true })
  }
}

/** @param {Check} check */
async function runQuintCheck(check) {
  clearItfOutputs(check)
  const { exitCode, out, wallMs } = await executeAsync("./scripts/quint", check.args, { timeout: check.timeoutMs })
  const actual = classifyResult(check.kind, exitCode, out)
  return finalizeCheck(check, actual, out, wallMs, exitCode, `./scripts/quint ${check.args.join(" ")}`)
}

/** @param {Check} check @param {string} tmpRoot @param {Map<string, string>} compiledTla */
async function runDirectTlcCheck(check, tmpRoot, compiledTla) {
  const spec = /** @type {NonNullable<Check["tlcDirect"]>} */ (check.tlcDirect)
  clearItfOutputs(check)
  const tlaPath = compiledTla.get(spec.compileKey)
  if (!tlaPath) throw new Error(`TLA+ が未コンパイルです: ${spec.compileKey}`)

  const runDir = join(tmpRoot, "runs", check.id)
  const metaDir = join(runDir, "meta")
  mkdirSync(metaDir, { recursive: true })
  const cfgPath = join(runDir, `${check.id}.cfg`)
  writeFileSync(cfgPath, `${spec.cfgLines.join("\n")}\n`)

  const rawTracePath = join(runDir, "trace.json")
  const tlcArgs = [
    spec.maxHeap, "-XX:+UseParallelGC", "-Xss515m", `-Djava.io.tmpdir=${runDir}`,
    "-cp", APALACHE_JAR, "tlc2.TLC", "-deadlock", "-nowarning",
    "-workers", String(spec.workers), "-metadir", metaDir, "-config", cfgPath,
    ...(spec.outItfPath ? ["-dumpTrace", "json", rawTracePath] : []),
    tlaPath,
  ]

  const { exitCode, out, wallMs } = await executeAsync(JAVA_EXE, tlcArgs, { timeout: check.timeoutMs })
  let actual = classifyTlcDirectResult(exitCode, out)
  let logOut = out

  if (spec.outItfPath && actual === "violation") {
    try {
      if (!existsSync(rawTracePath)) throw new Error("TLC -dumpTrace json が出力されませんでした")
      const itf = convertTlcTraceToItf(parseStrictJson(readFileSync(rawTracePath, "utf8"), rawTracePath))
      const dest = join(ROOT, spec.outItfPath)
      mkdirSync(dirname(dest), { recursive: true })
      writeFileSync(dest, JSON.stringify(itf))
    } catch (error) {
      actual = "error"
      logOut += `\nITF変換エラー: ${error instanceof Error ? error.message : String(error)}\n`
    }
  }

  const displayCmd = `java ${spec.maxHeap} -XX:+UseParallelGC -cp apalache.jar tlc2.TLC -deadlock -workers ${spec.workers} -config ${check.id}.cfg ${spec.outItfPath ? `-dumpTrace json ${spec.outItfPath} ` : ""}${check.id}.tla`
  return finalizeCheck(check, actual, logOut, wallMs, exitCode, displayCmd)
}

/**
 * @param {string} path @param {{ label: string, name: string }[]} names @param {import("./quint-output.mjs").NamedValue[]} extra
 */
function modelInfo(path, names, extra = []) {
  const source = read(path)
  return {
    path,
    sha256: createHash("sha256").update(source).digest("hex"),
    params: [...names.map(({ label, name }) => ({ name: `${label}（${name}）`, value: pureVal(source, name) })), ...extra],
  }
}

/** @param {string} module @param {Record<string, string>} params */
const instanceParam = (module, params) => ({
  name: `インスタンス ${module}`,
  value: Object.entries(params).map(([key, value]) => `${key}=${value}`).join("、"),
})

if (await isServerRunning(APALACHE_SERVER_PORT)) {
  console.error(`port ${APALACHE_SERVER_PORT} が使用中です。ほかのApalache/TLC検査の終了後に実行してください。`)
  process.exit(2)
}

const suiteStartMs = performance.now()
mkdirSync(LOG_DIR, { recursive: true })
mkdirSync(dirname(REPORT), { recursive: true })
const startedAt = new Date().toISOString()

const localChecks = CHECKS.filter((c) => c.kind === "typecheck" || c.kind === "test" || c.kind === "run")
const apalacheChecks = CHECKS.filter((c) => c.kind === "apalache")
const tlcChecks = CHECKS.filter((c) => c.tlcDirect !== undefined)

/** @type {Map<string, { result: CheckResult, out: string }>} */
const completed = new Map()
/** @param {string} id @param {{ result: CheckResult, out: string }} run */
const recordRun = (id, run) => {
  completed.set(id, run)
  const { result } = run
  console.log(`${result.ok ? "OK" : "NG"} ${result.id}: 期待=${result.expected} 結果=${result.actual} ${result.wallMs}ms`)
}

const tmpRoot = mkdtempSync(join(ROOT, ".tmp-v3-suite-"))
try {
  // Phase A: サーバー不要チェック（並列）＋ Apalache 検査（port 8822 直列）を同時進行
  const localPromise = mapPool(localChecks, 6, async (check) => {
    const run = await runQuintCheck(check)
    recordRun(check.id, run)
  })
  const apalachePromise = (async () => {
    for (const check of apalacheChecks) {
      const run = await runQuintCheck(check)
      recordRun(check.id, run)
    }
  })()

  // Phase B: コンパイル専用サーバー（port 18822）で TLA+ へ一括変換（Phase A の local/Apalache と干渉しない）
  const compilePromise = (async () => {
    /** @type {Map<string, { input: string, compileArgs: string[] }>} */
    const uniqueTargets = new Map()
    for (const check of tlcChecks) {
      const spec = /** @type {NonNullable<Check["tlcDirect"]>} */ (check.tlcDirect)
      if (!uniqueTargets.has(spec.compileKey)) {
        uniqueTargets.set(spec.compileKey, { input: spec.input, compileArgs: spec.compileArgs })
      }
    }
    const server = await startCompileServer(COMPILE_SERVER_PORT)
    /** @type {Map<string, string>} */
    const compiled = new Map()
    try {
      for (const [key, { input, compileArgs }] of uniqueTargets) {
        compiled.set(key, await compileToTla(tmpRoot, key, input, compileArgs, COMPILE_SERVER_PORT))
      }
    } finally {
      await stopServer(server)
    }
    return compiled
  })()

  const [, , compiledTla] = await Promise.all([localPromise, apalachePromise, compilePromise])

  // Phase C: TLC 本検査（重い2本を並列）→ 軽い TLC（負例・Witness 含む）を並列
  const heavyTlc = tlcChecks.filter((c) => c.tlcDirect?.wave === "heavy")
  const lightTlc = tlcChecks.filter((c) => c.tlcDirect?.wave === "light")

  await mapPool(heavyTlc, 2, async (check) => {
    const run = await runDirectTlcCheck(check, tmpRoot, compiledTla)
    recordRun(check.id, run)
  })
  await mapPool(lightTlc, 5, async (check) => {
    const run = await runDirectTlcCheck(check, tmpRoot, compiledTla)
    recordRun(check.id, run)
  })
} finally {
  rmSync(tmpRoot, { recursive: true, force: true })
}

const totalWallSec = ((performance.now() - suiteStartMs) / 1000).toFixed(1)
const runs = CHECKS.map((check) => {
  const run = completed.get(check.id)
  if (!run) throw new Error(`検査 ${check.id} の結果がありません`)
  return run
})

const quintVersion = executeSync("./scripts/quint", ["--version"])
const javaVersion = executeSync(JAVA_EXE, ["-version"])
/** @param {CheckKind} kind @param {(out: string) => string | undefined} parse */
const versionFrom = (kind, parse) => {
  const found = new Set(runs.filter((run) => run.result.kind === kind).map((run) => parse(run.out)))
  return found.size === 1 ? [...found][0] : undefined
}
const tlcVersions = runs.filter((run) => run.result.kind === "tlc").map((run) => parseTlcVersion(run.out))
const versions = [
  { name: "Node.js", value: process.version },
  { name: "Quint", value: quintVersion.exitCode === 0 ? quintVersion.out.trim() : undefined },
  { name: "Java（.tools）", value: javaVersion.exitCode === 0 ? parseJavaVersion(javaVersion.out) : undefined },
  { name: "Apalache", value: versionFrom("apalache", parseApalacheVersion) },
  {
    name: "TLC（Apalache同梱）",
    value: tlcVersions.every((version) => version === undefined)
      ? undefined
      : `表示値 ${tlcVersions.at(-1)}（実行ごとに変わる時刻形式のため、ビルド版の特定には使えない）`,
  },
]

/** @type {import("./quint-output.mjs").PropertyRow[]} */
const PROPERTY_MATRIX = [
  {
    id: "P-01", title: "重なり禁止（1マス最大1体）", formula: "invP01_NoStacking",
    apalache: "前提到達", tlcMain: "前提到達", tlcTenTurns: "前提到達",
    testOnlyScope: "3T以降の全4体、3×3・4×5盤面（TS単体・fast-check）",
  },
  {
    id: "P-02", title: "行動枠上限・MP=2・手番外最小化", formula: "invP02_SlotAndMpBounds",
    apalache: "前提到達", tlcMain: "前提到達", tlcTenTurns: "前提到達",
    testOnlyScope: "3T以降の全4体、枠数・MP変更設定（TS単体・fast-check・設定伝播）",
  },
  {
    id: "P-03", title: "手番中非領有・終了時滞在陸マスのみ領有（V3-05）", formula: "invP03_OwnerOnlyUpdatedAtTurnEnd / propTurnTransitions",
    apalache: "前提到達（負例1手で検出）", tlcMain: "前提到達（負例1手で検出）", tlcTenTurns: "前提到達（時相＋負例で検出、写し不変条件は空虚）",
    testOnlyScope: "3T以降の全4体、別盤面、seaPassable=true 時の海非領有（TS単体・fast-check）",
  },
  {
    id: "P-04", title: "M3送り：道路の所有勢力非依存・補給接続寄与", formula: "未定義（M3）",
    apalache: "未検査", tlcMain: "未検査", tlcTenTurns: "未検査",
    testOnlyScope: "M3（F2）対象。道路化フラグ整合のみ P-07・W-08 で検証",
  },
  {
    id: "P-05", title: "空の敵首都通過非陥落（#5・V3-05 ※補給遮断はM3）", formula: "invP05_EmptyCapitalPassDoesNotWin / propTurnTransitions",
    apalache: "空虚PASS（通過抜け終了は最短9手のため未到達）", tlcMain: "前提到達（W-06 で9手到達確認）", tlcTenTurns: "空虚PASS（写し分岐無効。手番中非領有は時相で間接保証）",
    testOnlyScope: "3T以降の全4体、別盤面（TS単体・fast-check・MBT破壊 M08）",
  },
  {
    id: "P-06", title: "同手番内の往復・再訪禁止（V3-Q3・#6 ※先着重複はM3）", formula: "invP06_NoRevisitWithinTurn / propTurnTransitions",
    apalache: "前提到達（負例2手で検出）", tlcMain: "前提到達（負例2手で検出）", tlcTenTurns: "前提到達（時相＋負例で検出）",
    testOnlyScope: "3T以降の全4体、別盤面、禁止コマンド拒否 RevisitInSameTurn（TS単体・fast-check）",
  },
  {
    id: "P-07", title: "実進入・撃破進入のみ通行+1・道路化整合（#7・V3-Q2 ※二重計上はM3）", formula: "invP07_TrafficAndRoadConsistency / propTurnTransitions",
    apalache: "一部前提到達／空虚PASS（移動+1・不発+0は到達、撃破進入・道路化は最短4手で未到達）", tlcMain: "前提到達（W-04・W-05・W-08 で全事象到達）", tlcTenTurns: "前提到達（通行上限2で時相検証、実数3以上は未検査）",
    testOnlyScope: "3T以降の通行実数3以上、道路閾値変更設定、別盤面（TS単体・fast-check・設定伝播）",
  },
  {
    id: "P-08", title: "前提解消：同時プロット処理順非依存", formula: "対象外（v0.3逐次制で消滅）",
    apalache: "未検査（対象外）", tlcMain: "未検査（対象外）", tlcTenTurns: "未検査（対象外）",
    testOnlyScope: "対称盤面（2×4・4×5）の勢力交換可換性（TS property テスト）",
  },
  {
    id: "P-09", title: "前提解消：同着相打ちの領有不変", formula: "対象外（v0.3逐次制で消滅）",
    apalache: "未検査（対象外）", tlcMain: "未検査（対象外）", tlcTenTurns: "未検査（対象外）",
    testOnlyScope: "近接の反撃死（攻撃側HP2→HP4敵）の盤面不変・枠非返還（Quint run テスト・TS単体・fast-check）",
  },
  {
    id: "P-10", title: "海進入不可・中立・通行0・道路なし（V3-01・#12）", formula: "invP10_SeaImpassableAndUnowned",
    apalache: "前提到達", tlcMain: "前提到達", tlcTenTurns: "前提到達",
    testOnlyScope: "seaPassable=true 時の海進入＋非領有維持、山進入不可（TS単体・fast-check・設定伝播）",
  },
  {
    id: "P-11", title: "決着後の全観測項目凍結・操作ロック（V3-07・D-12）", formula: "invP11_FinishedIsFrozen / propTurnTransitions",
    apalache: "空虚PASS（決着到達は最短4〜6手のため未到達）", tlcMain: "前提到達（W-07・負例 stepThawFinished で検出）", tlcTenTurns: "前提到達（時相＋負例 stepThawFinished で検出）",
    testOnlyScope: "3盤面・20手番終了後の全299操作拒否と参照同一性（TS単体・MBT）",
  },
  {
    id: "P-12", title: "10T終了時の規定決着（D-12 暫定 TimeUp、正式VPはM3）", formula: "invWinnerMatchesCapitals",
    apalache: "空虚PASS（MAX_TURNS=2 かつ2手でT1止まり）", tlcMain: "一部到達（2T上限の TimeUp のみ、10Tは未検査）", tlcTenTurns: "前提到達（A0/B0 縮約10Tで TimeUp 全探索、公平性つき活性は未検査）",
    testOnlyScope: "3盤面・全4部隊での10T時間切れ＋領土数表示（TS単体・fast-check）。正式VP決着はM3",
  },
]

const results = runs.map((run) => run.result)
writeFileSync(REPORT, renderReport({
  generator: "node scripts/run-v3-quint-suite.mjs",
  startedAt,
  versions,
  models: [
    modelInfo(SMOKE, []),
    modelInfo(POC, []),
    modelInfo(TYPES, [
      { label: "初期HP", name: "INITIAL_HP" },
      { label: "攻撃力", name: "ATK" },
      { label: "1手番の行動枠数", name: "SLOTS_PER_TURN" },
      { label: "移動力", name: "MOVE_LIMIT" },
      { label: "道路化の通行回数", name: "ROAD_THRESHOLD" },
      { label: "部隊", name: "UNIT_IDS" },
    ]),
    modelInfo(TYPES_TESTS, []),
    modelInfo(MOVE, [], [
      instanceParam(MAIN, MAIN_INSTANCE),
      instanceParam(TEN, TEN_INSTANCE),
      { name: `TLC設定（${TLC_CONFIG}）`, value: read(TLC_CONFIG).replace(/\s+/g, " ").trim() },
      { name: "Apalacheのヒープ（JVM_ARGS）", value: ENV.JVM_ARGS },
    ]),
    modelInfo(WITNESS, [], [instanceParam("f1_turn_witnesses", WITNESS_INSTANCE)]),
  ],
  results,
  propertyMatrix: PROPERTY_MATRIX,
  limits: [
    `スイート総経過時間（壁時計）: ${totalWallSec} 秒（並列実行・tlc2.TLC 直接起動）。`,
    "1 Quintステップ = 1操作（StepMove / MeleeAttack / EndPlayerTurn / 決着後の stayFinished）。1プレイヤー手番は1〜5ステップ（行動枠2×移動力2＋手番終了）、1ゲームターンはA手番＋B手番。",
    `Apalache の主設定の有界検査は --max-steps=${APALACHE_MAX_STEPS}（State 0〜2 の SMT クロスチェック）。2ターン全域（最大20ステップ＋決着後1）は直後の TLC 全探索（v3-tlc-main）で網羅するため、重複する深さ5の有界探索を省いている。あわせて Apalache 負例2本（stepCaptureOnMove・stepRevisit）を --max-steps=${APALACHE_MAX_STEPS} で実行し、1〜2手目の検査が空虚でないことを確認する。stepThawFinished（決着到達に最短6〜7手）は TLC 負例で担保する。`,
    "f1_turn_ten_turns は ADR-V3-M1-01（Option A+B）の縮約: 操作できる部隊を絞り、TRACK_SNAPSHOT=false（lastAction に遷移前の写しと操作の詳細を残さない）、TRAFFIC_CAP=ROAD_THRESHOLD（通行回数を2で頭打ち）。写しを使う不変条件の部分（P-03 の領有差分、P-05 の通過判定、P-06 の訪問差分、P-07 の増分）はこの設定では検査せず、要約を使わない時相 propTurnTransitions で領有・通行（頭打ち込み）・往復禁止・決着後凍結を調べる。",
    "TRAFFIC_CAP=2 の頭打ちは、道路化判定（traffic >= 2）・移動・戦闘・領有・時間切れに影響しない。通行回数の実数（3以上）の網羅は主設定（頭打ちなし・2ターン）だけで行う。",
    "propTurnTransitions は TLC だけで検査する（Apalache の時相検査は実験的で、対話の確認を求めるため使わない）。TLC 負例6本は、壊れた step（移動時の領有・再訪ガードだけを外した往復・決着後に1部隊の MP だけが戻る）を不変条件または時相性質が拒否することを確かめる。決着後の MP 解凍は、P-02 も Finished で mp == 0 を求めるため P-02 と P-11 の両方を破る（run テスト thawAfterFinishIsRejectedTest で残る10個の成立を確認）。P-11 だけの分離は、決着後に手番開始位置だけを変える run テスト corruptStationedAfterFinishIsRejectedTest で、12個のうち P-11 だけが破れることを確かめる。",
    "TLC 検査（11本）と Witness 反例（8本）は、quint compile --target=tlaplus で生成した TLA+ を同梱の tlc2.TLC（-Xmx4G / -XX:+UseParallelGC、重い2本は各5ワーカー並列）で直接実行している。quint が生成する設定と同様に -deadlock を渡すため、デッドロックは検査していない。違反を見つけた検査は反例発見時点で止まる。",
    "Witness 8本は TLC の `-dumpTrace json` を scripts/tlc-trace-to-itf.mjs で厳格 ITF へ変換して出力し、scripts/f1-turn-witness.mjs が lastAction・frozen・postFinishSteps を使わずに連続状態差から確かめ、さらに tests/mbt/f1-conformance.test.ts が TS コアで全ステップ再生する。Apalache 自身の反例 ITF 出力経路は poc-apalache-witness で引き続き確認している。",
    "Witness チェッカー（scripts/f1-turn-witness.mjs）は正規化の前に ITF の表現を厳格に検査し（整数は #bigint の10進文字列、集合の重複要素・map の重複キー・部隊キーは文字列、タイルキーは整数以外・未知の列挙と Option のタグを拒否）、各状態の部隊8項目・タイル3項目とキー集合を欠けなく読み、連続する状態は規則どおりに作れる次の状態（移動・攻撃・手番終了・決着後の無変化）との完全一致で1操作に分類する（行動枠・MP・訪問履歴・手番の交替・ターン進行・撃破後の位置を含む）。完全な Witness では状態0が F1 の init と一致することも求める。盤面は BOARD_2X4_HEX、ターン上限は2に固定。",
    "Apalacheは既定の符号化だけを使う。",
    "F1（v0.3）に含まないもの: 収入、生産、補給、道路の効果、施設、徴兵、研究、地形バフ（V3-08 は stationedAtTurnStart の記録だけ）、VP、AI、霧、長距離攻撃、海の解禁。",
    "盤面は 2×4 odd-r ヘクスのみ。3ターン目以降の全部隊の展開と、ほかの盤面は未検証（V3-T02 以降の TS エンジンと fast-check で補う）。",
    "TLCの深さは、ワーカーが複数のとき厳密でないことがある（状態数は変わらない）。",
    "TypeScriptの型検査・Vitest はこのスイートに含めない（npm run typecheck と npm test で確認する）。",
  ],
}))

const complete = versions.every(({ value }) => value !== undefined)
if (!complete) console.error("取得できなかったバージョンがあります。")
console.log(`合計経過時間: ${totalWallSec}s`)
console.log(`レポート: ${REPORT}`)
process.exitCode = complete && results.every((result) => result.ok) ? 0 : 1
