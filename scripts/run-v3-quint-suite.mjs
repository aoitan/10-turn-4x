// v0.3（逐次ターン・ヘクス）の形式検証を直列に実行し、docs/handoffs/reports/v3-verification.md に集計する。
// smoke・poc の導入確認と、formal/f1_turn_*.qnt・formal/witnesses/f1_turn_witnesses.qnt の全検査を含む。
// ApalacheとTLCは同じ検査サーバー（port 8822）を使うため、並列に実行しない（1検査ずつ終了を待つ）。
// 生ログは artifacts/v3-suite/<ID>.log に残す。
// v0.2 の scripts/run-quint-suite.mjs と latest-verification.md は V3-T03 の切替まで残す。
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { connect } from "node:net"
import { dirname, join } from "node:path"
import { performance } from "node:perf_hooks"
import { fileURLToPath } from "node:url"
import { checkTurnWitness, classifyTransitions } from "./f1-turn-witness.mjs"
import {
  classifyResult,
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

/** @typedef {import("./quint-output.mjs").CheckKind} CheckKind */
/** @typedef {import("./quint-output.mjs").CheckResult} CheckResult */
/**
 * @typedef {{ id: string, model: string, kind: CheckKind, property: string, expected: "pass" | "violation", args: string[], timeoutMs?: number, itf?: { paths: string[], check: (states: Record<string, any>[]) => string } }} Check
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
const REPORT = join(ROOT, "docs/handoffs/reports/v3-verification.md")
const LOG_DIR = join(ROOT, "artifacts/v3-suite")
const SERVER_PORT = 8822
const TIMEOUT_MS = 600_000
const LONG_TIMEOUT_MS = 2 * 3_600_000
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

// Apalache の有界検査の深さ。1プレイヤー手番は最大 SLOTS×MOVE_LIMIT+1 = 5 ステップで、5 ならA手番を完走する。
// 6 ステップは84個の不変条件の検査に約1時間かかる見込み（V3-T01 実測で 5 ステップまで約12分）のため、5 にとどめる。
const APALACHE_MAX_STEPS = 5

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
const moveTlc = (id, main, extra, expected, property) => ({
  id, model: `${MOVE}（${main}）`, kind: "tlc", property, expected, timeoutMs: LONG_TIMEOUT_MS,
  args: ["verify", MOVE, `--main=${main}`, ...MOVE_TLC, ...extra],
})

/** @param {string} name @param {string} invariant @param {number} maxSteps @returns {Check} */
const turnWitness = (name, invariant, maxSteps) => {
  const path = `artifacts/v3-witnesses/${name}.itf.json`
  return {
    id: `v3-witness-${name}`, model: `${WITNESS}（f1_turn_witnesses）`, kind: "apalache", property: invariant, expected: "violation",
    timeoutMs: LONG_TIMEOUT_MS,
    args: ["verify", WITNESS, "--main=f1_turn_witnesses", "--backend=apalache", `--max-steps=${maxSteps}`, `--invariant=${invariant}`, `--out-itf=${path}`],
    itf: { paths: [path], check: (states) => checkTurnWitness(name, states) },
  }
}

const RUN_ITF = [0, 1, 2].map((seq) => `artifacts/v3-run_${seq}.itf.json`)

/** @type {Check[]} */
const CHECKS = [
  // ===== 導入確認（v0.2 スイートと同じ） =====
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
    itf: { paths: ["artifacts/poc-witness.itf.json"], check: checkPocWitness },
  },
  { id: "poc-tlc-witness", model: POC, kind: "tlc", property: "witnessNoConflictYet", expected: "violation", args: ["verify", POC, ...TLC, "--invariant=witnessNoConflictYet"] },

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

  // ===== Apalache 有界検査（主設定） =====
  {
    id: "v3-apalache-main", model: `${MOVE}（${MAIN}）`, kind: "apalache", property: INVARIANTS.join("、"), expected: "pass", timeoutMs: LONG_TIMEOUT_MS,
    args: ["verify", MOVE, `--main=${MAIN}`, "--backend=apalache", `--max-steps=${APALACHE_MAX_STEPS}`, "--invariants", ...INVARIANTS],
  },

  // ===== TLC 全探索 =====
  moveTlc("v3-tlc-main", MAIN, ["--invariants", ...INVARIANTS, `--temporal=${HISTORY}`], "pass", `${INVARIANTS.join("、")}、時相 ${HISTORY}`),
  moveTlc("v3-tlc-ten-turns", TEN, ["--invariants", ...INVARIANTS, `--temporal=${HISTORY}`], "pass", `${INVARIANTS.join("、")}、時相 ${HISTORY}（Option A+B）`),

  // ===== TLC 負例（壊れた step を検査が拒否する。検査が空虚でない） =====
  moveTlc("v3-tlc-neg-capture-p03", MAIN, ["--step=stepCaptureOnMove", "--invariant=invP03_OwnerOnlyUpdatedAtTurnEnd"], "violation", "invP03_OwnerOnlyUpdatedAtTurnEnd（stepCaptureOnMove）"),
  moveTlc("v3-tlc-neg-revisit-p06", MAIN, ["--step=stepRevisit", "--invariant=invP06_NoRevisitWithinTurn"], "violation", "invP06_NoRevisitWithinTurn（stepRevisit）"),
  moveTlc("v3-tlc-neg-thaw-p11", MAIN, ["--step=stepThawFinished", "--invariant=invP11_FinishedIsFrozen"], "violation", "invP11_FinishedIsFrozen（stepThawFinished）"),
  // 縮約設定は遷移前の写しを持たないため、壊れた遷移は時相 propTurnTransitions が拒否する。
  moveTlc("v3-tlc-neg-capture-ten", TEN, ["--step=stepCaptureOnMove", "--no-invariant", `--temporal=${HISTORY}`], "violation", `時相 ${HISTORY}（stepCaptureOnMove）`),
  moveTlc("v3-tlc-neg-revisit-ten", TEN, ["--step=stepRevisit", "--no-invariant", `--temporal=${HISTORY}`], "violation", `時相 ${HISTORY}（stepRevisit）`),
  moveTlc("v3-tlc-neg-thaw-ten", TEN, ["--step=stepThawFinished", "--no-invariant", `--temporal=${HISTORY}`], "violation", `時相 ${HISTORY}（stepThawFinished）`),

  // ===== Witness 8本（Apalache の反例 ITF を独立 JS チェッカーで確認） =====
  turnWitness("W-01", "not_W01_step1StopCapture", 3),
  turnWitness("W-02", "not_W02_twoStepPassNonCapture", 5),
  turnWitness("W-03", "not_W03_twoUnitsSameTurn", 3),
  turnWitness("W-04", "not_W04_step1ThenAttackFailStaysOnMid", 3),
  turnWitness("W-05", "not_W05_attackKillAdvance", 5),
  turnWitness("W-06", "not_W06_emptyCapitalPassNonWin", 9),
  turnWitness("W-07", "not_W07_capitalFallFrozen", 8),
  turnWitness("W-08", "not_W08_roadBuilt", 6),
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
// 1検査ずつ、終了を待ってから次を始める（直列）。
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
  limits: [
    "1 Quintステップ = 1操作（StepMove / MeleeAttack / EndPlayerTurn / 決着後の stayFinished）。1プレイヤー手番は1〜5ステップ（行動枠2×移動力2＋手番終了）、1ゲームターンはA手番＋B手番。",
    `Apalache の主設定の有界検査は --max-steps=${APALACHE_MAX_STEPS}（A手番の最大5ステップを完走。6ステップ目以降は不変条件84個の検査が1ステップ数十分かかるため、TLC に任せる）。2ターン全域（最大20ステップ＋決着後1）は TLC 全探索で網羅する。`,
    "f1_turn_ten_turns は ADR-V3-M1-01（Option A+B）の縮約: 操作できる部隊を絞り、TRACK_SNAPSHOT=false（lastAction に遷移前の写しと操作の詳細を残さない）、TRAFFIC_CAP=ROAD_THRESHOLD（通行回数を2で頭打ち）。写しを使う不変条件の部分（P-03 の領有差分、P-05 の通過判定、P-06 の訪問差分、P-07 の増分）はこの設定では検査せず、要約を使わない時相 propTurnTransitions で領有・通行（頭打ち込み）・往復禁止・決着後凍結を調べる。",
    "TRAFFIC_CAP=2 の頭打ちは、道路化判定（traffic >= 2）・移動・戦闘・領有・時間切れに影響しない。通行回数の実数（3以上）の網羅は主設定（頭打ちなし・2ターン）だけで行う。",
    "propTurnTransitions は TLC だけで検査する（Apalache の時相検査は実験的で、対話の確認を求めるため使わない）。TLC 負例6本は、壊れた step（移動時の領有・再訪ガードだけを外した往復・決着後に1部隊の MP だけが戻る）を不変条件または時相性質が拒否することを確かめる。決着後の MP 解凍は、P-02 も Finished で mp == 0 を求めるため P-02 と P-11 の両方を破る（run テスト thawAfterFinishIsRejectedTest で残る10個の成立を確認）。P-11 だけの分離は、決着後に手番開始位置だけを変える run テスト corruptStationedAfterFinishIsRejectedTest で、12個のうち P-11 だけが破れることを確かめる。",
    "TLCは --max-steps を使わず、反例ITFも出力しない。反例ITFはApalacheで生成する。quintはTLCに -deadlock を渡すため、デッドロックは検査していない。違反を見つけた検査は反例発見時点で止まる。",
    "Witness の ITF は scripts/f1-turn-witness.mjs が、lastAction・frozen・postFinishSteps を使わずに確かめる。正規化の前に ITF の表現を厳格に検査し（整数は #bigint の10進文字列、集合の重複要素・map の重複キー・部隊キーは文字列、タイルキーは整数以外・未知の列挙と Option のタグを拒否）、各状態の部隊8項目・タイル3項目とキー集合を欠けなく読み、連続する状態は規則どおりに作れる次の状態（移動・攻撃・手番終了・決着後の無変化）との完全一致で1操作に分類する（行動枠・MP・訪問履歴・手番の交替・ターン進行・撃破後の位置を含む）。完全な Witness では状態0が F1 の init と一致することも求める。盤面は BOARD_2X4_HEX、ターン上限は2に固定。",
    "Apalacheは既定の符号化だけを使う。",
    "F1（v0.3）に含まないもの: 収入、生産、補給、道路の効果、施設、徴兵、研究、地形バフ（V3-08 は stationedAtTurnStart の記録だけ）、VP、AI、霧、長距離攻撃、海の解禁。",
    "盤面は 2×4 odd-r ヘクスのみ。3ターン目以降の全部隊の展開と、ほかの盤面は未検証（V3-T02 以降の TS エンジンと fast-check で補う）。",
    "TLCの深さは、ワーカーが複数のとき厳密でないことがある（状態数は変わらない）。",
    "TypeScriptの型検査・Vitest はこのスイートに含めない（npm run typecheck と npm test で確認する）。",
  ],
}))

const complete = versions.every(({ value }) => value !== undefined)
if (!complete) console.error("取得できなかったバージョンがあります。")
console.log(`レポート: ${REPORT}`)
process.exitCode = complete && results.every((result) => result.ok) ? 0 : 1
