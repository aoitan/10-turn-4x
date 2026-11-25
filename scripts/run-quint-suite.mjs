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
/** @typedef {{ id: string, model: string, kind: CheckKind, property: string, expected: "pass" | "violation", args: string[], itf?: { path: string, check: (states: Record<string, any>[]) => string } }} Check */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
const REPORT = join(ROOT, "docs/handoffs/reports/latest-verification.md")
const LOG_DIR = join(ROOT, "artifacts/suite")
const SERVER_PORT = 8822
const TIMEOUT_MS = 600_000
const SMOKE = "formal/toolchain-smoke.qnt"
const POC = "formal/poc_minimal.qnt"
const TLC = ["--backend=tlc", "--tlc-config=formal/tlc.json"]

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
    itf: { path: "artifacts/poc.itf.json", check: checkMbt },
  },
  { id: "poc-apalache-stacking", model: POC, kind: "apalache", property: "invNoStacking", expected: "pass", args: ["verify", POC, "--backend=apalache", "--max-steps=5", "--invariant=invNoStacking"] },
  { id: "poc-tlc-stacking", model: POC, kind: "tlc", property: "invNoStacking", expected: "pass", args: ["verify", POC, ...TLC, "--invariant=invNoStacking"] },
  {
    id: "poc-apalache-witness", model: POC, kind: "apalache", property: "witnessNoConflictYet", expected: "violation",
    args: ["verify", POC, "--backend=apalache", "--max-steps=5", "--invariant=witnessNoConflictYet", "--out-itf=artifacts/poc-witness.itf.json"],
    itf: { path: "artifacts/poc-witness.itf.json", check: checkWitness },
  },
  { id: "poc-tlc-witness", model: POC, kind: "tlc", property: "witnessNoConflictYet", expected: "violation", args: ["verify", POC, ...TLC, "--invariant=witnessNoConflictYet"] },
  { id: "poc-tlc-settled", model: POC, kind: "tlc", property: "eventuallySettled", expected: "pass", args: ["verify", POC, ...TLC, "--no-invariant", "--temporal=eventuallySettled"] },
  { id: "poc-tlc-settled-broken", model: POC, kind: "tlc", property: "eventuallySettledBroken（stepBroken）", expected: "violation", args: ["verify", POC, ...TLC, "--no-invariant", "--step=stepBroken", "--temporal=eventuallySettledBroken"] },
  { id: "poc-tlc-settled-unfair", model: POC, kind: "tlc", property: "eventuallySettledWithoutFairness", expected: "violation", args: ["verify", POC, ...TLC, "--no-invariant", "--temporal=eventuallySettledWithoutFairness"] },
]

/** @param {string} command @param {string[]} args */
function execute(command, args) {
  const startedAt = performance.now()
  const proc = spawnSync(command, args, { cwd: ROOT, encoding: "utf8", timeout: TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 })
  return {
    exitCode: proc.status,
    out: `${proc.stdout ?? ""}${proc.stderr ?? ""}${proc.error ? `\n${proc.error.message}` : ""}`,
    wallMs: Math.round(performance.now() - startedAt),
  }
}

/** @param {Check} check @returns {{ result: CheckResult, out: string }} */
function runCheck(check) {
  // 前回の生成物を今回の結果と取り違えないよう、先に消す。
  if (check.itf) rmSync(join(ROOT, check.itf.path), { force: true })
  const { exitCode, out, wallMs } = execute("./scripts/quint", check.args)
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
  if (check.itf) {
    try {
      const path = join(ROOT, check.itf.path)
      if (!existsSync(path)) throw new Error("ITFが生成されていません")
      notes.push(check.itf.check(JSON.parse(readFileSync(path, "utf8")).states))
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

/** モデルの設定はソースの pure val から読む。 @param {string} path @param {{ label: string, name: string }[]} names */
function modelInfo(path, names) {
  const source = readFileSync(join(ROOT, path), "utf8")
  return {
    path,
    sha256: createHash("sha256").update(source).digest("hex"),
    params: names.map(({ label, name }) => ({
      name: `${label}（${name}）`,
      value: source.match(new RegExp(`^\\s*pure val ${name} = (.+)$`, "m"))?.[1],
    })),
  }
}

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
  ],
  results,
  limits: [
    "ゲームターン数・1ターンの行動枠数・必要Quintステップ数 T×(S+2): poc_minimal にターンとPlotTurn/EndTurnがないため該当なし。1ステップ=1行動枠の解決。実際の--max-stepsは検査結果の表を参照。",
    "Apalacheは指定max-stepsまでの有界検査。TLCは各モデルの到達可能状態を網羅するが、時相性質の違反と不変条件の違反では反例発見時点で止まる。",
    "TLCは --max-steps を使わず、反例ITFも出力しない。反例ITFはApalacheで生成する。quintはTLCに -deadlock を渡すため、デッドロックは検査していない。",
    "poc_minimal は中央マスへの前進と同着だけを扱う。近接攻撃、すれ違い（辺の逆向き）、2マス移動、空くマスへの進入、領有、通行回数、道路、補給、経済、首都陥落、行動枠の予約、ターン進行は未検証（T01以降）。",
    "初期HP2は競合後の部隊に相当する検証用の設定で、正本の初期値ではない。",
    "eventuallySettled は step 全体の弱公平性を前提とする。プレイヤーが実際に前進を選ぶことの保証ではない。時相性質はTLCだけで検査した。",
    "toolchain-smoke は導入確認用のカウンタで、ゲームのルールを表さない。",
    "TypeScriptの型検査・Vitest・fast-checkはこのスイートに含めない（npm run typecheck と npm test で確認する）。",
  ],
}))

const complete = versions.every(({ value }) => value !== undefined)
if (!complete) console.error("取得できなかったバージョンがあります。")
console.log(`レポート: ${REPORT}`)
process.exitCode = complete && results.every((result) => result.ok) ? 0 : 1
