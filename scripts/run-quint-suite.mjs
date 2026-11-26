// 形式検証を直列に実行し、docs/handoffs/reports/latest-verification.md に集計する。
// ApalacheとTLCは同じ検査サーバー（port 8822）を使うため、並列に実行しない。
// 生ログは artifacts/suite/<ID>.log に残す。
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { connect } from "node:net"
import { dirname, join } from "node:path"
import { performance } from "node:perf_hooks"
import { fileURLToPath } from "node:url"
import { checkWitness as checkF1Witness, describeScene } from "./f1-witness.mjs"
import {
  classifyResult,
  parseApalacheDepth,
  parseApalacheVersion,
  parseInstance,
  parseJavaVersion,
  parseQuintMillis,
  parseTestCounts,
  parseTlcStats,
  parseTlcVersion,
  parseTraceLength,
  renderReport,
} from "./quint-output.mjs"

/** @typedef {import("./quint-output.mjs").CheckKind} CheckKind */
/** @typedef {import("./quint-output.mjs").CheckResult} CheckResult */
/** @typedef {import("./quint-output.mjs").StepRow} StepRow */
/**
 * turns はモデルの設定のターン数（ステップ換算表に載せる検査だけ）。
 * @typedef {{ id: string, model: string, kind: CheckKind, property: string, expected: "pass" | "violation", args: string[], turns?: number, timeoutMs?: number, itf?: { paths: string[], check: (states: Record<string, any>[]) => string } }} Check
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
const REPORT = join(ROOT, "docs/handoffs/reports/latest-verification.md")
const LOG_DIR = join(ROOT, "artifacts/suite")
const SERVER_PORT = 8822
const TIMEOUT_MS = 600_000
const LONG_TIMEOUT_MS = 2 * 3_600_000
const SMOKE = "formal/toolchain-smoke.qnt"
const POC = "formal/poc_minimal.qnt"
const CORE_TYPES = "formal/core_types.qnt"
const CORE_TESTS = "formal/core_types_tests.qnt"
const F1 = "formal/f1_slot_movement.qnt"
const F1_WITNESS = "formal/witnesses/f1_witnesses.qnt"
const F1_SYMMETRY = "formal/f1_symmetry.qnt"
const F1_TLC_CONFIG = "formal/tlc-f1.json"
const TLC = ["--backend=tlc", "--tlc-config=formal/tlc.json"]
const F1_TLC = ["--backend=tlc", `--tlc-config=${F1_TLC_CONFIG}`]

/** @param {Record<string, any>[]} states */
function checkMbt(states) {
  if (!states.every((state) => "mbt::actionTaken" in state && "mbt::nondetPicks" in state)) {
    throw new Error("mbt::actionTaken または mbt::nondetPicks のない状態があります")
  }
  return `ITF ${states.length}状態、全状態にmbt情報あり`
}

/** @param {Record<string, any>[]} states */
function checkWitness(states) {
  const conflicts = states.at(-1)?.conflictNodes?.["#set"]
  if (!Array.isArray(conflicts) || conflicts.length === 0) throw new Error("反例の最終状態に競合がありません")
  return `反例ITF ${states.length}状態、最終状態で競合あり`
}

/** @param {string} path */
const read = (path) => readFileSync(join(ROOT, path), "utf8")

/** @param {string} source @param {string} name */
const pureVal = (source, name) => source.match(new RegExp(`^\\s*pure val ${name}(?:: [^=]+)? = (.+)$`, "m"))?.[1]

const f1Source = read(F1)
const f1Slots = Number(pureVal(f1Source, "SLOTS_PER_TURN"))

/** F1の設定をソースから読む。読めなければ検査を始めない。 @param {string} path @param {string} module */
function f1Instance(path, module) {
  const instance = parseInstance(read(path), module)
  if (!instance || !Number.isInteger(f1Slots)) throw new Error(`${path} の ${module} から設定を読めません`)
  return instance
}

const LINE7 = f1Instance(F1, "f1_slot_movement")
const BOARD_2X4 = f1Instance(F1, "f1_board_2x4")
const TEN_TURNS = f1Instance(F1, "f1_ten_turns")
const WITNESS_LINE7 = f1Instance(F1_WITNESS, "f1_witnesses")
const WITNESS_2X4 = f1Instance(F1_WITNESS, "f1_witnesses_2x4")

const F1_REQUIRED = [
  "invP01_NoStacking", "invP02_OneCommandPerUnitPerTurn", "invP03_PassThroughDoesNotCapture", "invP08_PlayerSymmetry",
  "invP09_MutualKillNoOwnerOrTrafficChange", "invP10_SeaImpassableAndUnowned", "invP11_FinishedIsFrozen",
]
const F1_EXTRA = [
  "invTrafficOnlyFromEntry", "invFailedMoveReturnsToStart", "invUnitStandsOnOwnLand", "invWinnerMatchesCapitals",
  "invHpRange", "invP08_EventSymmetry", "invP08_TrafficWithinRange", "invMovedThisTurnIsActual", "obsFollowerAlwaysKills",
]
// 過去の枠の記録を改変しないことの遷移性質（R1-01）。TLC で、不変条件と同じ実行で検査する。
const F1_HISTORY = "propHistoryPreserved"
// P-08 はApalacheに重いので、経路つきは短く、深さに依存しない検査を f1_symmetry で行う。
const F1_P08 = "invP08_PlayerSymmetry"
const F1_WITHOUT_P08 = F1_REQUIRED.filter((name) => name !== F1_P08)

/** @param {string} id @param {string} main @param {number} turns @param {string[]} invariants @returns {Check} */
const f1Tlc = (id, main, turns, invariants) => ({
  id, model: `${F1}（${main}）`, kind: "tlc", property: `${invariants.join("、")}、時相 ${F1_HISTORY}`, expected: "pass", turns,
  timeoutMs: LONG_TIMEOUT_MS,
  args: ["verify", F1, `--main=${main}`, ...F1_TLC, "--invariants", ...invariants, `--temporal=${F1_HISTORY}`],
})

/**
 * 遷移性質だけの TLC 検査（R1-01）。step を変えた負例にも使う。
 * @param {string} id @param {string} path @param {string} main @param {"pass" | "violation"} expected @param {string[]} extra
 * @returns {Check}
 */
const f1History = (id, path, main, expected, extra = []) => {
  const step = extra.find((arg) => arg.startsWith("--step="))?.split("=")[1]
  return {
    id, model: `${path}（${main}）`, kind: "tlc", property: `時相 ${F1_HISTORY}${step ? `（${step}）` : ""}`, expected,
    timeoutMs: LONG_TIMEOUT_MS,
    args: ["verify", path, `--main=${main}`, ...F1_TLC, "--no-invariant", ...extra, `--temporal=${F1_HISTORY}`],
  }
}

/** @param {string} id @param {string} main @param {number} turns @param {number} maxSteps @param {string[]} invariants @returns {Check} */
const f1Apalache = (id, main, turns, maxSteps, invariants) => ({
  id, model: `${F1}（${main}）`, kind: "apalache", property: invariants.join("、"), expected: "pass", turns, timeoutMs: LONG_TIMEOUT_MS,
  args: ["verify", F1, `--main=${main}`, "--backend=apalache", `--max-steps=${maxSteps}`, "--invariants", ...invariants],
})

/** 任意の盤面から1枠だけ解決するP-08の検査（経路の深さに依存しない）。 @param {string} id @param {string} main @returns {Check} */
const f1Symmetry = (id, main) => ({
  id, model: `${F1_SYMMETRY}（${main}）`, kind: "apalache", property: "invP08_AnyBoard", expected: "pass", timeoutMs: LONG_TIMEOUT_MS,
  args: ["verify", F1_SYMMETRY, `--main=${main}`, "--backend=apalache", "--max-steps=0", "--invariant=invP08_AnyBoard"],
})

/** @param {string} name @param {string} invariant @param {string} main @param {number} turns @param {number} maxSteps @returns {Check} */
const f1Witness = (name, invariant, main, turns, maxSteps) => {
  const path = `artifacts/witnesses/${name}.itf.json`
  return {
    id: `f1-witness-${name}`, model: `${F1_WITNESS}（${main}）`, kind: "apalache", property: invariant, expected: "violation",
    turns, timeoutMs: LONG_TIMEOUT_MS,
    args: [
      "verify", F1_WITNESS, `--main=${main}`, "--backend=apalache", `--max-steps=${maxSteps}`, `--invariant=${invariant}`, `--out-itf=${path}`,
    ],
    itf: { paths: [path], check: (states) => { checkF1Witness(name, states); return describeScene(states) } },
  }
}

/** @type {Check[]} */
const CHECKS = [
  { id: "smoke-typecheck", model: SMOKE, kind: "typecheck", property: "型・effect", expected: "pass", args: ["typecheck", SMOKE] },
  { id: "smoke-apalache", model: SMOKE, kind: "apalache", property: "bounded", expected: "pass", args: ["verify", SMOKE, "--backend=apalache", "--max-steps=8", "--invariant=bounded"] },
  { id: "smoke-tlc", model: SMOKE, kind: "tlc", property: "bounded", expected: "pass", args: ["verify", SMOKE, ...TLC, "--invariant=bounded"] },
  { id: "poc-typecheck", model: POC, kind: "typecheck", property: "型・effect", expected: "pass", args: ["typecheck", POC] },
  { id: "poc-test", model: POC, kind: "test", property: "runテスト", expected: "pass", args: ["test", POC] },
  {
    id: "poc-run-mbt", model: POC, kind: "run", property: "ITF生成（--mbt）", expected: "pass",
    args: ["run", POC, "--mbt", "--seed=1", "--max-samples=10", "--max-steps=5", "--out-itf=artifacts/poc.itf.json"],
    itf: { paths: ["artifacts/poc.itf.json"], check: checkMbt },
  },
  { id: "poc-apalache-stacking", model: POC, kind: "apalache", property: "invNoStacking", expected: "pass", args: ["verify", POC, "--backend=apalache", "--max-steps=5", "--invariant=invNoStacking"] },
  { id: "poc-tlc-stacking", model: POC, kind: "tlc", property: "invNoStacking", expected: "pass", args: ["verify", POC, ...TLC, "--invariant=invNoStacking"] },
  {
    id: "poc-apalache-witness", model: POC, kind: "apalache", property: "witnessNoConflictYet", expected: "violation",
    args: ["verify", POC, "--backend=apalache", "--max-steps=5", "--invariant=witnessNoConflictYet", "--out-itf=artifacts/poc-witness.itf.json"],
    itf: { paths: ["artifacts/poc-witness.itf.json"], check: checkWitness },
  },
  { id: "poc-tlc-witness", model: POC, kind: "tlc", property: "witnessNoConflictYet", expected: "violation", args: ["verify", POC, ...TLC, "--invariant=witnessNoConflictYet"] },
  { id: "poc-tlc-settled", model: POC, kind: "tlc", property: "eventuallySettled", expected: "pass", args: ["verify", POC, ...TLC, "--no-invariant", "--temporal=eventuallySettled"] },
  { id: "poc-tlc-settled-broken", model: POC, kind: "tlc", property: "eventuallySettledBroken（stepBroken）", expected: "violation", args: ["verify", POC, ...TLC, "--no-invariant", "--step=stepBroken", "--temporal=eventuallySettledBroken"] },
  { id: "poc-tlc-settled-unfair", model: POC, kind: "tlc", property: "eventuallySettledWithoutFairness", expected: "violation", args: ["verify", POC, ...TLC, "--no-invariant", "--temporal=eventuallySettledWithoutFairness"] },
  { id: "core-typecheck", model: CORE_TYPES, kind: "typecheck", property: "型・effect", expected: "pass", args: ["typecheck", CORE_TYPES] },
  { id: "core-test", model: CORE_TESTS, kind: "test", property: "runテスト", expected: "pass", args: ["test", CORE_TESTS] },
  { id: "f1-typecheck", model: F1, kind: "typecheck", property: "型・effect", expected: "pass", args: ["typecheck", F1] },
  { id: "f1-witness-typecheck", model: F1_WITNESS, kind: "typecheck", property: "型・effect", expected: "pass", args: ["typecheck", F1_WITNESS] },
  { id: "f1-test-line7", model: `${F1}（f1_slot_movement）`, kind: "test", property: "runテスト", expected: "pass", args: ["test", F1] },
  { id: "f1-test-2x4", model: `${F1}（f1_board_2x4）`, kind: "test", property: "runテスト", expected: "pass", args: ["test", F1, "--main=f1_board_2x4"] },
  { id: "f1-test-ten-turns", model: `${F1}（f1_ten_turns）`, kind: "test", property: "runテスト（D-12）", expected: "pass", args: ["test", F1, "--main=f1_ten_turns"] },
  {
    id: "f1-run-mbt", model: `${F1}（f1_slot_movement）`, kind: "run", property: "ITF生成（--mbt）", expected: "pass", turns: LINE7.maxTurns,
    args: ["run", F1, "--mbt", "--seed=1", "--max-samples=20", "--max-steps=12", "--n-traces=3", "--out-itf=artifacts/f1-smoke_{seq}.itf.json"],
    itf: { paths: [0, 1, 2].map((seq) => `artifacts/f1-smoke_${seq}.itf.json`), check: checkMbt },
  },
  { id: "f1-symmetry-typecheck", model: F1_SYMMETRY, kind: "typecheck", property: "型・effect", expected: "pass", args: ["typecheck", F1_SYMMETRY] },
  f1Apalache("f1-apalache-line7", "f1_slot_movement", LINE7.maxTurns, 8, F1_WITHOUT_P08),
  f1Apalache("f1-apalache-2x4", "f1_board_2x4", BOARD_2X4.maxTurns, 8, F1_WITHOUT_P08),
  f1Apalache("f1-apalache-line7-p08", "f1_slot_movement", LINE7.maxTurns, 4, [F1_P08]),
  f1Symmetry("f1-apalache-symmetry-line7", "f1_symmetry"),
  f1Symmetry("f1-apalache-symmetry-2x4", "f1_symmetry_2x4"),
  f1Tlc("f1-tlc-line7", "f1_slot_movement", LINE7.maxTurns, [...F1_REQUIRED, ...F1_EXTRA, "obsLineNeverFailsDependent"]),
  f1Tlc("f1-tlc-2x4", "f1_board_2x4", BOARD_2X4.maxTurns, [...F1_REQUIRED, ...F1_EXTRA]),
  f1Tlc("f1-tlc-ten-turns", "f1_ten_turns", TEN_TURNS.maxTurns, [...F1_REQUIRED, ...F1_EXTRA]),
  // Witness を生成する設定でも、実際の遷移が過去の枠の記録を改変しない。
  f1History("f1-tlc-history-witnesses", F1_WITNESS, "f1_witnesses", "pass"),
  f1History("f1-tlc-history-witnesses-2x4", F1_WITNESS, "f1_witnesses_2x4", "pass"),
  // 負例（A01-reaudit1 の R1-01）: 枠2で枠1の偽の進入を足す step。単一状態の検査は全探索でも通り、遷移性質だけが落ちる。
  {
    id: "f1-tlc-history-forged-invariants", model: `${F1}（f1_slot_movement）`, kind: "tlc",
    property: "invMovedThisTurnIsActual、invP02_OneCommandPerUnitPerTurn（stepForgedHistory）", expected: "pass",
    timeoutMs: LONG_TIMEOUT_MS,
    args: [
      "verify", F1, "--main=f1_slot_movement", ...F1_TLC, "--step=stepForgedHistory",
      "--invariants", "invMovedThisTurnIsActual", "invP02_OneCommandPerUnitPerTurn",
    ],
  },
  f1History("f1-tlc-history-forged", F1, "f1_slot_movement", "violation", ["--step=stepForgedHistory"]),
  f1Witness("W-01a", "not_W01_sameDestEntry", "f1_witnesses", WITNESS_LINE7.maxTurns, 12),
  f1Witness("W-01b", "not_W01_pushback", "f1_witnesses", WITNESS_LINE7.maxTurns, 12),
  f1Witness("W-01c", "not_W01_dependentFailed", "f1_witnesses_2x4", WITNESS_2X4.maxTurns, 8),
  f1Witness("W-02", "not_W02_twoUnitsInTurn", "f1_witnesses", WITNESS_LINE7.maxTurns, 12),
  f1Witness("W-03", "not_W03_passThroughNonCapture", "f1_witnesses", WITNESS_LINE7.maxTurns, 12),
  f1Witness("W-08", "not_W08_symmetricConflict", "f1_witnesses", WITNESS_LINE7.maxTurns, 12),
  f1Witness("W-08s", "not_W08_symmetricSameDest", "f1_witnesses", WITNESS_LINE7.maxTurns, 12),
  f1Witness("W-08h", "not_W08_symmetricHeadOn", "f1_witnesses", WITNESS_LINE7.maxTurns, 12),
  f1Witness("W-09", "not_W09_mutualKill", "f1_witnesses", WITNESS_LINE7.maxTurns, 12),
  f1Witness("W-11", "not_W11_finishedFrozen", "f1_witnesses", WITNESS_LINE7.maxTurns, 12),
  f1Witness("W-D11", "not_W_D11_thirdUnitBlocksWinner", "f1_witnesses", WITNESS_LINE7.maxTurns, 12),
  f1Witness("W-D13", "not_W_D13_secondCombatReducedHp", "f1_witnesses_2x4", WITNESS_2X4.maxTurns, 8),
]

// Apalacheの検査サーバーのヒープ。TLCのヒープは --tlc-config で別に指定する。
const ENV = { ...process.env, JVM_ARGS: process.env["JVM_ARGS"] ?? "-Xmx8G" }

/** @param {string} command @param {string[]} args */
function execute(command, args, timeout = TIMEOUT_MS) {
  const startedAt = performance.now()
  const proc = spawnSync(command, args, { cwd: ROOT, encoding: "utf8", timeout, maxBuffer: 64 * 1024 * 1024, env: ENV })
  return {
    exitCode: proc.status,
    out: `${proc.stdout ?? ""}${proc.stderr ?? ""}${proc.error ? `\n${proc.error.message}` : ""}`,
    wallMs: Math.round(performance.now() - startedAt),
  }
}

/** @param {Check} check @returns {{ result: CheckResult, out: string }} */
function runCheck(check) {
  // 前回の生成物を今回の結果と取り違えないよう、先に消す。
  for (const path of check.itf?.paths ?? []) {
    mkdirSync(dirname(join(ROOT, path)), { recursive: true })
    rmSync(join(ROOT, path), { force: true })
  }
  const { exitCode, out, wallMs } = execute("./scripts/quint", check.args, check.timeoutMs)
  writeFileSync(join(LOG_DIR, `${check.id}.log`), out)

  const actual = classifyResult(check.kind, exitCode, out)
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
      notes.push(/** @type {NonNullable<Check["itf"]>} */ (check.itf).check(JSON.parse(read(path)).states))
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
      command: `./scripts/quint ${check.args.join(" ")}`,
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

/**
 * モデルの設定はソースの pure val から読む。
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

/** @param {string} module @param {{ board: string, maxTurns: number, plottable: string }} instance */
const instanceParam = (module, { board, maxTurns, plottable }) => ({
  name: `インスタンス ${module}`,
  value: `BOARD=${board}、MAX_TURNS=${maxTurns}、PLOTTABLE=${plottable}`,
})

/** @returns {Promise<boolean>} */
function isServerRunning() {
  return new Promise((resolve) => {
    const socket = connect({ port: SERVER_PORT, host: "localhost" })
    socket.once("connect", () => { socket.destroy(); resolve(true) })
    socket.once("error", () => resolve(false))
  })
}

if (await isServerRunning()) {
  console.error(`port ${SERVER_PORT} が使用中です。ほかのApalache/TLC検査の終了後に実行してください。`)
  process.exit(2)
}

mkdirSync(LOG_DIR, { recursive: true })
mkdirSync(dirname(REPORT), { recursive: true })
const startedAt = new Date().toISOString()
const runs = CHECKS.map((check) => {
  const run = runCheck(check)
  const { result } = run
  console.log(`${result.ok ? "OK" : "NG"} ${result.id}: 期待=${result.expected} 結果=${result.actual} ${result.wallMs}ms`)
  return run
})

const quintVersion = execute("./scripts/quint", ["--version"])
const javaVersion = execute(".tools/java/Contents/Home/bin/java", ["-version"])
/** @param {CheckKind} kind @param {(out: string) => string | undefined} parse */
const versionFrom = (kind, parse) => {
  const found = new Set(runs.filter((run) => run.result.kind === kind).map((run) => parse(run.out)))
  return found.size === 1 ? [...found][0] : undefined
}
const apalacheVersion = versionFrom("apalache", parseApalacheVersion)
const tlcVersions = runs.filter((run) => run.result.kind === "tlc").map((run) => parseTlcVersion(run.out))
const versions = [
  { name: "Node.js", value: process.version },
  { name: "Quint", value: quintVersion.exitCode === 0 ? quintVersion.out.trim() : undefined },
  { name: "Java（.tools）", value: javaVersion.exitCode === 0 ? parseJavaVersion(javaVersion.out) : undefined },
  { name: "Apalache", value: apalacheVersion },
  {
    name: "TLC（Apalache同梱）",
    value: tlcVersions.every((version) => version === undefined)
      ? undefined
      : `表示値 ${tlcVersions.at(-1)}（実行ごとに変わる時刻形式のため、ビルド版の特定には使えない）`,
  },
]

const results = runs.map((run) => run.result)
/** @type {StepRow[]} */
const steps = CHECKS.flatMap((check) => {
  const { turns } = check
  if (turns === undefined) return []
  const backend = check.kind === "tlc" ? "TLC" : check.kind === "apalache" ? "Apalache" : "quint run"
  return [{ id: check.id, backend, turns, slots: f1Slots, maxSteps: results.find((result) => result.id === check.id)?.maxSteps }]
})
writeFileSync(REPORT, renderReport({
  startedAt,
  versions,
  models: [
    modelInfo(SMOKE, []),
    modelInfo(POC, [
      { label: "盤面のノード", name: "NODES" },
      { label: "部隊", name: "UNIT_IDS" },
      { label: "初期HPの候補", name: "INITIAL_HPS" },
      { label: "攻撃力", name: "ATK" },
    ]),
    modelInfo(CORE_TYPES, []),
    modelInfo(F1, [
        { label: "部隊", name: "UNIT_IDS" },
        { label: "初期HP", name: "INITIAL_HP" },
        { label: "攻撃力", name: "ATK" },
        { label: "1ターンの行動枠数", name: "SLOTS_PER_TURN" },
        { label: "道路化の通行回数", name: "ROAD_THRESHOLD" },
      ], [
        instanceParam("f1_slot_movement", LINE7),
        instanceParam("f1_board_2x4", BOARD_2X4),
        instanceParam("f1_ten_turns", TEN_TURNS),
        { name: `F1のTLC設定（${F1_TLC_CONFIG}）`, value: read(F1_TLC_CONFIG).replace(/\s+/g, " ").trim() },
        { name: "Apalacheのヒープ（JVM_ARGS）", value: ENV.JVM_ARGS },
      ]),
    modelInfo(F1_SYMMETRY, []),
    modelInfo(F1_WITNESS, [], [instanceParam("f1_witnesses", WITNESS_LINE7), instanceParam("f1_witnesses_2x4", WITNESS_2X4)]),
  ],
  results,
  steps,
  limits: [
    "poc_minimal にはターンがないため、ステップ換算表の対象外（1ステップ=1行動枠の解決）。",
    "Apalacheは指定max-stepsまでの有界検査。換算表で「不足」の行は、完走できるターン数までしか調べていない。TLCは各インスタンスの到達可能状態をターン上限まで網羅するが、違反を見つけた検査は反例発見時点で止まる。",
    "TLCは --max-steps を使わず、反例ITFも出力しない。反例ITFはApalacheで生成する。quintはTLCに -deadlock を渡すため、デッドロックは検査していない。",
    "P-08: 経路つきのApalache検査は4ステップ（1ターン）まで。それより深い範囲は、任意の盤面・任意の命令から1枠だけ解決する f1_symmetry（Apalache、深さに依存しない。通行回数は0〜12）と、TLCの全探索で調べる。",
    "P-08の前提の境界（A01-04）: invP08_AnyBoard（--max-steps=0）の盤面は LINE7 と BOARD_2X4、部隊は4部隊、陸マスの通行回数は 0..12。比較対象は状態射影（units・tiles・acted・status・winner）で、イベント要約の対称性はTLC側の invP08_EventSymmetry で調べる。",
    "P-08の通行回数 0..12 の上限12（P08_MAX_TRAFFIC）は、invP08_AnyBoard の入力定義と invP08_TrafficWithinRange（TLCの全探索）が用いる安全な許容上限（検査上限）で、単一マスの到達最大値ではない。LINE7 3T、BOARD_2X4 2T、10T縮約 f1_ten_turns の全到達状態が許容上限 0..12 に収まることを invP08_TrafficWithinRange で確認した。単一マスの到達最大値は、TSエンジンで全合法予約を列挙した実測で 一列3T: 5、2×4 2T: 4、10T縮約: 10（tests/unit/p08-boundary.test.ts）。4部隊全予約の通常10Tの LINE7 は許容上限を超え、T10 枠1後に13、枠2後に14 に到達し得る（A01監査の例。より早い予約では T7 枠2後に13、T10 枠2後に19）。通常10Tや新しい盤面へ広げるときは、枠前の入力の通行回数の上限を再確認する。",
    "過去の枠の記録の遷移性質 propHistoryPreserved（R1-01）は TLC だけで検査する（f1-tlc-line7・f1-tlc-2x4・f1-tlc-ten-turns は不変条件と同じ実行、Witness の2設定は遷移性質だけ）。Apalache の時相検査は実験的で、実行時に対話の確認を求めるため使わない。f1-tlc-history-forged-invariants と f1-tlc-history-forged は、枠2で枠1の偽の進入を足す stepForgedHistory で、単一状態の検査が全探索でも通り、遷移性質だけが反例を出すことを確かめる負例。",
    "Apalacheは既定の符号化だけを使う。funArrays は P-11 で偽の反例（値を比べると一致している）を出したため、採用しない。",
    "F1の網羅範囲: 7マスの一列は3ターン、2×4は2ターンまで。4ターン目以降の長い展開と、3×3・7×7・ヘクスは未検証（M2のエンジンとfast-checkで補う）。",
    "f1_ten_turns は予約できる部隊を A0・B0 に絞った縮約で、10ターンの時間切れ（D-12）と決着後の停止を調べる。10ターン全域の戦闘の網羅ではない。",
    "F1に含まないもの: 先着収入、安定生産、補給接続、道路の効果、施設、徴兵、研究、技術伝播、VP、AI、霧、クリティカル、長距離攻撃、海の解禁、3枠目。",
    "途中マスだけを共有する交差と、空の敵首都の通過（#5）は一列・2×4では作れないため、5マスの十字盤面の run テストだけで確認した。",
    "PlotTurn は不正な予約を生成しない。不正な予約の失効（#6、P-02の重複など）は run テストで確認した。",
    "TLCの深さは、ワーカーが複数のとき厳密でないことがある（状態数は変わらない）。",
    "poc_minimal の初期HP2は競合後の部隊に相当する検証用の設定で、正本の初期値ではない。eventuallySettled は step の弱公平性を前提とし、TLCだけで検査した。",
    "toolchain-smoke は導入確認用のカウンタで、ゲームのルールを表さない。",
    "TypeScriptの型検査・Vitest・fast-checkはこのスイートに含めない（npm run typecheck と npm test で確認する）。",
  ],
}))

const complete = versions.every(({ value }) => value !== undefined)
if (!complete) console.error("取得できなかったバージョンがあります。")
console.log(`レポート: ${REPORT}`)
process.exitCode = complete && results.every((result) => result.ok) ? 0 : 1
