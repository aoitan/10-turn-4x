// M3 の形式検証（F1・F2・F3・F0）を1本ずつ直列に実行し、docs/handoffs/reports/m3-verification.md に集計する（M3-T03）。
//
// 検査の内訳（ADR-M3-01・ADR-V3-M1-01）:
// - F1（formal/f1_turn_movement.qnt・formal/witnesses/f1_turn_witnesses.qnt）: TLC 全探索2・TLC 負例3・Apalache 有界1（--max-steps=2）・Witness 8
// - F2（formal/f2_road_supply.qnt・formal/witnesses/f2_witnesses.qnt）: TLC 全探索2・TLC 負例3・Witness 4
//   TLC 全探索の P-05 は冪集合カット版 invP05_SupplyMatchesClosure だけを検査する。距離 witness 版 invP05_SupplyClosureNoPowerset を
//   併せて検査すると sea が 2時間26分かかった（M3-T01a 実測）ため。距離 witness 版は M3-T01a の全探索で通過済み（.qnt は変更なし）。
// - F3（formal/f3_economy_turn.qnt・formal/witnesses/f3_witnesses.qnt）: TLC 全探索2・TLC 負例3・Apalache 有界1（--max-steps=3）・Witness 6
// - F0（formal/f0_mvp_integrated.qnt・formal/witnesses/f0_witnesses.qnt）: TLC 全探索2・TLC 負例5・Witness 8（Apalache 有界 SMT は対象外）
// Witness は Quint → TLA+ 変換（quint compile が port 8822 の Apalache サーバーを起動・停止する）→ tlc2.TLC -dumpTrace json（最短反例）
// → scripts/tlc-trace-to-itf.mjs で厳格 ITF → 独立 JS チェッカー（scripts/itf-strict.mjs 使用、補助変数は読まない）で確かめる。
// F0 の Witness は -workers 1（決定的な最短反例）で探し、artifacts/m3-witnesses と固定フィクスチャ tests/mbt/fixtures/m3-witnesses を同期する。
//
// プロセス衛生: 開始前に残っている java（port 8822 の Apalache サーバー・tlc2.TLC）を確かめる。Apalache サーバーは止め、
// tlc2.TLC が残っていれば始めない。検査は spawnSync で1本ずつ実行し、並列・待ち合わせのポーリングはしない。
// 生ログは artifacts/m3-suite/<ID>.log、集計は artifacts/m3-suite/m3-summary.json。
// 使い方: node scripts/run-m3-quint-suite.mjs [ID の接頭辞 ...]（省略時は全件。接頭辞を指定したときはレポートを書かない）
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { dirname, join, relative } from "node:path"
import { performance } from "node:perf_hooks"
import { fileURLToPath } from "node:url"
import { checkF0Witness } from "./f0-mvp-witness.mjs"
import { checkTurnWitness } from "./f1-turn-witness.mjs"
import { checkSupplyWitness } from "./f2-supply-witness.mjs"
import { checkEconomyWitness } from "./f3-economy-witness.mjs"
import { classifyTlcDirectResult, parseApalacheDepth, parseTlcStats } from "./quint-output.mjs"
import { convertF0TlcTraceToItf, convertF2TlcTraceToItf, convertF3TlcTraceToItf, convertTlcTraceToItf } from "./tlc-trace-to-itf.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
const QUINT = join(ROOT, "scripts/quint")
const JAVA_HOME = join(ROOT, ".tools/java/Contents/Home")
const JAVA_EXE = join(JAVA_HOME, "bin/java")
const APALACHE_JAR = join(ROOT, ".tools/quint/apalache-dist-0.62.4/apalache/lib/apalache.jar")
const LOG_DIR = join(ROOT, "artifacts/m3-suite")
const REPORT = join(ROOT, "docs/handoffs/reports/m3-verification.md")
const F0_FIXTURES = join(ROOT, "tests/mbt/fixtures/m3-witnesses")
const TLC = ["--backend=tlc", "--tlc-config=formal/tlc-f1.json"]
const APALACHE_PORT = 8822
// 1本あたりの上限。最長は F2 sea の TLC 全探索（冪集合カット版 P-05 のみ）。
const TIMEOUT_MS = 3_600_000

const F1 = "formal/f1_turn_movement.qnt"
const F1W = "formal/witnesses/f1_turn_witnesses.qnt"
const F2 = "formal/f2_road_supply.qnt"
const F2W = "formal/witnesses/f2_witnesses.qnt"
const F3 = "formal/f3_economy_turn.qnt"
const F3W = "formal/witnesses/f3_witnesses.qnt"
const F0 = "formal/f0_mvp_integrated.qnt"
const F0W = "formal/witnesses/f0_witnesses.qnt"

const F1_INVARIANTS = [
  "invP01_NoStacking", "invP02_SlotAndMpBounds", "invP03_OwnerOnlyUpdatedAtTurnEnd", "invP05_EmptyCapitalPassDoesNotWin",
  "invP06_NoRevisitWithinTurn", "invP07_TrafficAndRoadConsistency", "invP10_SeaImpassableAndUnowned", "invP11_FinishedIsFrozen",
  "invWinnerMatchesCapitals", "invHpRange", "invTrafficNonNegative", "invUnitStandsOnOwnLand",
]
const F2_INVARIANTS = ["invP04_RoadMatchesEntryHistory", "invP05_SupplyMatchesClosure", "invP10_SeaUnownedAndRoutes", "invUnitsConsistent"]
const F3_INVARIANTS = [
  "invP06_FirstArrivalAtMostOncePerTurn", "invP07_LedgerMatchesTreasury", "invP11_FrozenAfterFinish", "invP12_TurnBounded", "invUnitsAndTilesConsistent",
]
const F0_INVARIANTS = [
  "invF0_P01_NoStacking", "invF0_P02_SlotsAndMp", "invF0_P03_OwnerOnlyAtTurnEnd", "invF0_P04_RoadConsistency", "invF0_P05_SupplyClosure",
  "invF0_P06_FirstArrivalOnce", "invF0_P07_LedgerMatchesTreasury", "invF0_P08_AutoHeal", "invF0_P09_VictoryAndVp", "invF0_P10_SeaUnowned",
  "invF0_P11_FinishedFrozen", "invF0_P12_TurnBounded",
]

const ENV = {
  ...process.env,
  JAVA_HOME,
  PATH: `${join(JAVA_HOME, "bin")}:${process.env["PATH"] ?? ""}`,
  QUINT_HOME: join(ROOT, ".tools/quint"),
  JVM_ARGS: "-Xmx8G",
}

/**
 * @typedef {{ name: string, file: string, main: string, invariant: string, path: string, workers: number,
 *   convert: (raw: unknown) => { states: Record<string, any>[] }, check: (name: string, states: Record<string, any>[]) => string,
 *   fixture?: string }} WitnessSpec
 * @typedef {{ id: string, family: "F1" | "F2" | "F3" | "F0", kind: "tlc" | "apalache" | "witness", expected: "pass" | "violation",
 *   property: string, args?: string[], witness?: WitnessSpec }} Check
 */

/** @param {"F1" | "F2" | "F3" | "F0"} family @param {string} id @param {string} property @param {"pass" | "violation"} expected @param {string[]} args @returns {Check} */
const tlc = (family, id, property, expected, args) => ({ id, family, kind: "tlc", expected, property, args: ["verify", ...args.slice(0, 2), ...TLC, ...args.slice(2)] })

/**
 * @param {"F1" | "F2" | "F3" | "F0"} family @param {string} prefix @param {string} file @param {(raw: unknown) => any} convert
 * @param {(name: string, states: Record<string, any>[]) => string} check @param {number} workers @param {string | undefined} fixtureDir
 * @returns {(name: string, main: string, invariant: string) => Check}
 */
const witnessOf = (family, prefix, file, convert, check, workers, fixtureDir) => (name, main, invariant) => ({
  id: `${prefix}-witness-${name}`, family, kind: "witness", expected: "violation", property: invariant,
  witness: {
    name, file, main, invariant, workers, convert, check,
    path: `artifacts/${family === "F1" ? "v3-witnesses" : "m3-witnesses"}/${name}.itf.json`,
    ...(fixtureDir === undefined ? {} : { fixture: join(fixtureDir, `${name}.itf.json`) }),
  },
})
const f1Witness = witnessOf("F1", "f1", F1W, convertTlcTraceToItf, checkTurnWitness, 2, undefined)
const f2Witness = witnessOf("F2", "f2", F2W, convertF2TlcTraceToItf, checkSupplyWitness, 4, undefined)
const f3Witness = witnessOf("F3", "f3", F3W, convertF3TlcTraceToItf, checkEconomyWitness, 4, undefined)
const f0Witness = witnessOf("F0", "f0", F0W, convertF0TlcTraceToItf, checkF0Witness, 1, F0_FIXTURES)

/** @type {Check[]} */
const CHECKS = [
  // ===== F1（v0.3 逐次ターン・移動・戦闘） =====
  tlc("F1", "f1-tlc-main", `${F1_INVARIANTS.length}不変条件＋時相 propTurnTransitions`, "pass",
    [F1, "--main=f1_turn_movement", "--invariants", ...F1_INVARIANTS, "--temporal=propTurnTransitions"]),
  tlc("F1", "f1-tlc-ten-turns", `${F1_INVARIANTS.length}不変条件＋時相 propTurnTransitions（Option A+B）`, "pass",
    [F1, "--main=f1_turn_ten_turns", "--invariants", ...F1_INVARIANTS, "--temporal=propTurnTransitions"]),
  tlc("F1", "f1-tlc-neg-capture-p03", "invP03（stepCaptureOnMove）", "violation", [F1, "--main=f1_turn_movement", "--step=stepCaptureOnMove", "--invariant=invP03_OwnerOnlyUpdatedAtTurnEnd"]),
  tlc("F1", "f1-tlc-neg-revisit-p06", "invP06（stepRevisit）", "violation", [F1, "--main=f1_turn_movement", "--step=stepRevisit", "--invariant=invP06_NoRevisitWithinTurn"]),
  tlc("F1", "f1-tlc-neg-thaw-p11", "invP11（stepThawFinished）", "violation", [F1, "--main=f1_turn_movement", "--step=stepThawFinished", "--invariant=invP11_FinishedIsFrozen"]),
  {
    id: "f1-apalache-main", family: "F1", kind: "apalache", expected: "pass", property: `${F1_INVARIANTS.length}不変条件（--max-steps=2）`,
    args: ["verify", F1, "--main=f1_turn_movement", "--backend=apalache", "--max-steps=2", "--invariants", ...F1_INVARIANTS],
  },
  f1Witness("W-01", "f1_turn_witnesses", "not_W01_step1StopCapture"),
  f1Witness("W-02", "f1_turn_witnesses", "not_W02_twoStepPassNonCapture"),
  f1Witness("W-03", "f1_turn_witnesses", "not_W03_twoUnitsSameTurn"),
  f1Witness("W-04", "f1_turn_witnesses", "not_W04_step1ThenAttackFailStaysOnMid"),
  f1Witness("W-05", "f1_turn_witnesses", "not_W05_attackKillAdvance"),
  f1Witness("W-06", "f1_turn_witnesses", "not_W06_emptyCapitalPassNonWin"),
  f1Witness("W-07", "f1_turn_witnesses", "not_W07_capitalFallFrozen"),
  f1Witness("W-08", "f1_turn_witnesses", "not_W08_roadBuilt"),

  // ===== F2（道路・補給接続） =====
  tlc("F2", "f2-tlc-land", `${F2_INVARIANTS.join("、")}（P-05 は冪集合カット版）`, "pass", [F2, "--main=f2_road_supply_land", "--invariants", ...F2_INVARIANTS]),
  tlc("F2", "f2-tlc-sea", `${F2_INVARIANTS.join("、")}（P-05 は冪集合カット版）`, "pass", [F2, "--main=f2_road_supply_sea", "--invariants", ...F2_INVARIANTS]),
  tlc("F2", "f2-tlc-neg-reset-road-p04", "invP04（stepResetRoadOnCapture）", "violation", [F2, "--main=f2_road_supply_land", "--step=stepResetRoadOnCapture", "--invariant=invP04_RoadMatchesEntryHistory"]),
  tlc("F2", "f2-tlc-neg-ignore-blockade-p05", "invP05（stepIgnoreEnemyBlockade）", "violation", [F2, "--main=f2_road_supply_land", "--step=stepIgnoreEnemyBlockade", "--invariant=invP05_SupplyMatchesClosure"]),
  tlc("F2", "f2-tlc-neg-capture-sea-p10", "invP10（stepCaptureSeaTile）", "violation", [F2, "--main=f2_road_supply_sea", "--step=stepCaptureSeaTile", "--invariant=invP10_SeaUnownedAndRoutes"]),
  f2Witness("W2-01", "f2_witnesses_land", "not_W2_01_neutralRoadConnects"),
  f2Witness("W2-02", "f2_witnesses_land", "not_W2_02_cutToEnclave"),
  f2Witness("W2-03", "f2_witnesses_land", "not_W2_03_enclaveReconnected"),
  f2Witness("W2-04", "f2_witnesses_sea", "not_W2_04_seaRouteConnects"),

  // ===== F3（経済・自動回復・経済勝利・10T VP） =====
  tlc("F3", "f3-tlc-main", `${F3_INVARIANTS.length}不変条件＋時相2本`, "pass",
    [F3, "--main=f3_economy_main", "--invariants", ...F3_INVARIANTS, "--temporal=propP12_EventuallyFinished,propP11P12_Transitions"]),
  tlc("F3", "f3-tlc-ten-turns", `${F3_INVARIANTS.length}不変条件＋時相2本`, "pass",
    [F3, "--main=f3_economy_ten_turns", "--invariants", ...F3_INVARIANTS, "--temporal=propP12_EventuallyFinished,propP11P12_Transitions"]),
  tlc("F3", "f3-tlc-neg-double-harvest-p06-p07", "P-06・P-07（stepDoubleHarvestInSameTurn）", "violation",
    [F3, "--main=f3_economy_main", "--step=stepDoubleHarvestInSameTurn", "--invariants", "invP06_FirstArrivalAtMostOncePerTurn", "invP07_LedgerMatchesTreasury"]),
  tlc("F3", "f3-tlc-neg-thaw-p11", "P-11（stepThawEconomicAfterFinish）", "violation", [F3, "--main=f3_economy_main", "--step=stepThawEconomicAfterFinish", "--invariant=invP11_FrozenAfterFinish"]),
  tlc("F3", "f3-tlc-neg-stall-p12", "時相 P-12（stepStallBeforeMaxTurns）", "violation", [F3, "--main=f3_economy_ten_turns", "--step=stepStallBeforeMaxTurns", "--temporal=propP12_EventuallyFinishedStall"]),
  {
    id: "f3-apalache-main", family: "F3", kind: "apalache", expected: "pass", property: "allInvariants（--max-steps=3）",
    args: ["verify", F3, "--main=f3_economy_main", "--backend=apalache", "--max-steps=3", "--invariant=allInvariants"],
  },
  f3Witness("W3-01", "f3_witnesses_main", "not_W3_01_sameTurnRecaptureNoHarvest"),
  f3Witness("W3-02", "f3_witnesses_main", "not_W3_02_mixedSettlement"),
  f3Witness("W3-03", "f3_witnesses_main", "not_W3_03_healConnectedNotEnclave"),
  f3Witness("W3-04", "f3_witnesses_main", "not_W3_04_economicVictory"),
  f3Witness("W3-05", "f3_witnesses_main", "not_W3_05_simultaneousEconomicDraw"),
  f3Witness("W3-06", "f3_witnesses_ten", "not_W3_06_turnLimitVpDecision"),

  // ===== F0（F1+F2+F3 統合、BOARD_2X4_HEX） =====
  tlc("F0", "f0-tlc-main", "P-01〜P-12 の12不変条件＋時相 propF0Transitions", "pass", [F0, "--main=f0_mvp_main", "--invariant=allInvariants", "--temporal=propF0Transitions"]),
  tlc("F0", "f0-tlc-ten-turns", "P-01〜P-12 の12不変条件＋時相 propF0Transitions・propF0_P12_EventuallyFinished（weakFair）", "pass",
    [F0, "--main=f0_mvp_ten_turns", "--invariant=allInvariants", "--temporal=propF0Transitions,propF0_P12_EventuallyFinished"]),
  tlc("F0", "f0-tlc-neg-capture-on-move-p03", "invF0_P03（stepCaptureOnMove: 即時領有）", "violation", [F0, "--main=f0_mvp_main", "--step=stepCaptureOnMove", "--invariant=invF0_P03_OwnerOnlyAtTurnEnd"]),
  tlc("F0", "f0-tlc-neg-double-harvest-p06-p07", "invF0_P06・invF0_P07（stepDoubleHarvest: 同ターン再収穫）", "violation",
    [F0, "--main=f0_mvp_main", "--step=stepDoubleHarvest", "--invariants", "invF0_P06_FirstArrivalOnce", "invF0_P07_LedgerMatchesTreasury"]),
  tlc("F0", "f0-tlc-neg-thaw-p11", "invF0_P11（stepThawFinished: 決着後状態変更）", "violation", [F0, "--main=f0_mvp_main", "--step=stepThawFinished", "--invariant=invF0_P11_FinishedFrozen"]),
  tlc("F0", "f0-tlc-neg-ignore-blockade-p05", "invF0_P05（stepIgnoreBlockade: 敵遮断の無視）", "violation", [F0, "--main=f0_mvp_main", "--step=stepIgnoreBlockade", "--invariant=invF0_P05_SupplyClosure"]),
  tlc("F0", "f0-tlc-neg-stall-p12", "時相 P-12（stepStallAtLimit: 10T で終わらない）", "violation", [F0, "--main=f0_mvp_ten_turns", "--step=stepStallAtLimit", "--temporal=propF0_P12_EventuallyFinishedStall"]),
  f0Witness("W0-01", "f0_witnesses_main", "not_W0_01_oneStepCaptureFirstArrivalConnected"),
  f0Witness("W0-02", "f0_witnesses_main", "not_W0_02_neutralRoadConnects"),
  f0Witness("W0-03", "f0_witnesses_main", "not_W0_03_cutEnclaveThenReconnect"),
  f0Witness("W0-04", "f0_witnesses_main", "not_W0_04_sameTurnRecaptureNoHarvest"),
  f0Witness("W0-05", "f0_witnesses_main", "not_W0_05_killEnterThenHeal"),
  f0Witness("W0-06", "f0_witnesses_main", "not_W0_06_economicVictory"),
  f0Witness("W0-07", "f0_witnesses_main", "not_W0_07_capitalFallFrozen"),
  f0Witness("W0-08", "f0_witnesses_ten", "not_W0_08_turnLimitVpDecision"),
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

/** 残っている java を確かめる。port 8822 の Apalache サーバーは止め、tlc2.TLC が動いていれば始めない。 */
function checkStaleJava() {
  const pids = (spawnSync("lsof", ["-t", `-iTCP:${APALACHE_PORT}`, "-sTCP:LISTEN"], { encoding: "utf8" }).stdout ?? "").split(/\s+/).filter(Boolean)
  for (const pid of pids) {
    const command = spawnSync("ps", ["-o", "command=", "-p", pid], { encoding: "utf8" }).stdout ?? ""
    if (!/apalache/i.test(command)) throw new Error(`port ${APALACHE_PORT} を Apalache 以外のプロセス ${pid} が使っています: ${command.trim()}`)
    process.kill(Number(pid), "SIGTERM")
    console.log(`残っていた Apalache サーバー（pid ${pid}）を止めました`)
  }
  // 実行ファイルが java のプロセスだけを見る（引数の文字列に tlc2.TLC を含む別のプロセスを誤検出しない）。
  const comm = spawnSync("ps", ["-axo", "pid=,comm="], { encoding: "utf8" }).stdout ?? ""
  const javaPids = comm.split("\n").map((line) => line.trim().split(/\s+/)).filter(([, exe]) => exe !== undefined && /(^|\/)java$/.test(exe)).map(([pid]) => String(pid))
  const tlcProcs = javaPids
    .map((pid) => `${pid} ${(spawnSync("ps", ["-o", "command=", "-p", pid], { encoding: "utf8" }).stdout ?? "").trim()}`)
    .filter((line) => /tlc2\.TLC/.test(line))
  if (tlcProcs.length > 0) throw new Error(`tlc2.TLC が動いています。終わってから実行してください:\n${tlcProcs.join("\n")}`)
}

/** quint 経由の検査（TLC 全探索・TLC 負例・Apalache 有界検査）。 @param {Check} check */
function runQuint(check) {
  const args = /** @type {string[]} */ (check.args)
  const { status, out, ms } = run(QUINT, args)
  const log = `$ JVM_ARGS=${ENV.JVM_ARGS} quint ${args.join(" ")}\n${out}\nexit=${status} wall=${ms}ms\n`
  const violated = status === 1 && /\[violation\]/.test(out) && /(?:Invariant|Temporal property) \S+ (?:is|was) violated/.test(out)
  const passed = status === 0 && /\[ok\]/.test(out) && (check.kind === "apalache" ? /The outcome is: NoError/.test(out) : /No error has been found/.test(out))
  const ok = check.expected === "pass" ? passed : violated
  const tlcStats = check.kind === "tlc" ? parseTlcStats(out) : undefined
  const depth = check.kind === "apalache" ? parseApalacheDepth(out) : undefined
  return { ok: ok && (check.kind !== "tlc" || tlcStats !== undefined), status, ms, log, tlc: tlcStats, note: depth === undefined ? "" : `Apalache 深さ ${depth}` }
}

/**
 * Witness モジュールを TLA+ へ変換する。変換後の TLA+ には main モジュールの否定の不変条件がすべて残るので、同じ main の
 * Witness は1回の変換を共有する。 @param {string} tmp @param {WitnessSpec} w
 */
function compileWitnessTla(tmp, w) {
  const dir = join(tmp, w.main)
  mkdirSync(dir, { recursive: true })
  const rawPath = join(dir, "_raw.tla")
  // 64KB 超の TLA+ をパイプ経由で受けると途切れることがあるので、標準出力をファイルへ書く（run-v3-quint-suite.mjs と同じ）。
  const { status, out, ms } = run(QUINT, ["compile", w.file, "--target=tlaplus", `--main=${w.main}`, `--invariant=${w.invariant}`], { stdoutFile: rawPath })
  const raw = existsSync(rawPath) ? readFileSync(rawPath, "utf8") : ""
  if (status !== 0) throw new Error(`TLA+ 変換に失敗しました（${w.main}）:\n${out}\n${raw.slice(0, 500)}`)
  const start = raw.search(/^-+ MODULE \S+ -+/m)
  if (start < 0) throw new Error(`TLA+ のヘッダが見つかりません（${w.main}）`)
  const tla = raw.slice(start)
  const module = tla.match(/^-+ MODULE (\S+) -+/m)?.[1]
  if (module !== w.main) throw new Error(`TLA+ のモジュール名 ${module} が ${w.main} ではありません`)
  const tlaPath = join(dir, `${w.main}.tla`)
  writeFileSync(tlaPath, tla)
  return { tlaPath, ms }
}

/**
 * Witness: TLC で否定の不変条件の最短反例を探し、-dumpTrace json を厳格 ITF へ変換して独立チェッカーで確かめる。
 * @param {Check} check @param {string} tmp @param {Map<string, { tlaPath: string, ms: number }>} compiled
 */
function runWitness(check, tmp, compiled) {
  const w = /** @type {WitnessSpec} */ (check.witness)
  const dest = join(ROOT, w.path)
  mkdirSync(dirname(dest), { recursive: true })
  rmSync(dest, { force: true })
  let compileMs = 0
  const key = `${w.file}#${w.main}`
  if (!compiled.has(key)) {
    const result = compileWitnessTla(tmp, w)
    compiled.set(key, result)
    compileMs = result.ms
  }
  const { tlaPath } = /** @type {{ tlaPath: string }} */ (compiled.get(key))
  if (!readFileSync(tlaPath, "utf8").includes(`\n${w.invariant} ==`)) throw new Error(`${tlaPath} に ${w.invariant} がありません`)
  const runDir = join(tmp, "runs", check.id)
  mkdirSync(join(runDir, "meta"), { recursive: true })
  const cfgPath = join(runDir, `${check.id}.cfg`)
  writeFileSync(cfgPath, `INIT q_init\nNEXT q_step\nINVARIANT ${w.invariant}\n`)
  const tracePath = join(runDir, "trace.json")
  const args = [
    "-Xmx4G", "-XX:+UseParallelGC", "-Xss515m", `-Djava.io.tmpdir=${runDir}`, "-cp", APALACHE_JAR, "tlc2.TLC",
    "-deadlock", "-nowarning", "-workers", String(w.workers), "-metadir", join(runDir, "meta"), "-config", cfgPath,
    "-dumpTrace", "json", tracePath, tlaPath,
  ]
  const { status, out, ms } = run(JAVA_EXE, args)
  const actual = classifyTlcDirectResult(status, out)
  const tlcStats = parseTlcStats(out)
  let ok = actual === "violation"
  let note = ""
  let extra = ""
  if (ok) {
    try {
      if (!existsSync(tracePath)) throw new Error("TLC -dumpTrace json が出力されませんでした")
      // M3_KEEP_TLC_TRACES=<dir> なら、変換前の TLC JSON を残す（変換器の単体テストのフィクスチャ作り用）。
      const keep = process.env["M3_KEEP_TLC_TRACES"]
      if (keep) {
        mkdirSync(keep, { recursive: true })
        copyFileSync(tracePath, join(keep, `${w.name}.tlc-trace.json`))
      }
      const itf = w.convert(JSON.parse(readFileSync(tracePath, "utf8")))
      const text = JSON.stringify(itf)
      writeFileSync(dest, text)
      note = w.check(w.name, itf.states)
      if (w.fixture !== undefined) {
        const changed = !existsSync(w.fixture) || readFileSync(w.fixture, "utf8") !== text
        if (changed) {
          mkdirSync(dirname(w.fixture), { recursive: true })
          copyFileSync(dest, w.fixture)
        }
        note += changed ? "（固定フィクスチャを更新）" : "（固定フィクスチャと同一）"
      }
    } catch (error) {
      ok = false
      note = `ITF 変換または独立チェッカーが拒否: ${error instanceof Error ? error.message : String(error)}`
      extra = `\n${note}\n`
    }
  } else {
    note = `TLC の結果が ${actual} でした`
  }
  const log = `$ java ${args.join(" ")}\n${out}${extra}\nexit=${status} wall=${ms}ms（TLA+ 変換 ${compileMs}ms）\n`
  return { ok, status, ms: ms + compileMs, log, tlc: tlcStats, note, itfSha: ok ? sha256(readFileSync(dest)) : undefined, states: ok ? stateCount(dest) : undefined }
}

/** @param {string | Buffer} data */
const sha256 = (data) => createHash("sha256").update(data).digest("hex")
/** @param {string} path */
const stateCount = (path) => JSON.parse(readFileSync(path, "utf8")).states.length

/** formal/ 以下の .qnt を再帰的に列挙する。 @param {string} dir @returns {string[]} */
function qntFiles(dir) {
  return readdirSync(dir).sort().flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return qntFiles(path)
    return name.endsWith(".qnt") ? [path] : []
  })
}

/** @param {string} command @param {string[]} args */
const versionOf = (command, args) => {
  const { out } = run(command, args)
  return out.trim().split("\n").filter(Boolean)[0] ?? "不明"
}

/** @param {ReturnType<typeof parseTlcStats>} t */
const tlcText = (t) => (t ? `生成 ${t.generated}・distinct ${t.distinct}・待ち ${t.queued}${t.depth === undefined ? "" : `・深さ ${t.depth}`}` : "")

// ===== 実行 =====

const filters = process.argv.slice(2)
const selected = CHECKS.filter((c) => filters.length === 0 || filters.some((f) => c.id.startsWith(f)))
mkdirSync(LOG_DIR, { recursive: true })
checkStaleJava()

const startedAt = new Date()
const tmp = mkdtempSync(join(ROOT, ".tmp-m3-suite-"))
/** @type {Map<string, { tlaPath: string, ms: number }>} */
const compiled = new Map()
/** @type {{ check: Check, ok: boolean, status: number | null, ms: number, tlc?: ReturnType<typeof parseTlcStats>, note: string, itfSha?: string, states?: number }[]} */
const results = []
try {
  for (const check of selected) {
    const result = check.kind === "witness" ? runWitness(check, tmp, compiled) : runQuint(check)
    writeFileSync(join(LOG_DIR, `${check.id}.log`), result.log)
    results.push({ check, ...result })
    const detail = [tlcText(result.tlc), result.note].filter(Boolean).join(" ")
    console.log(`${result.ok ? "OK" : "NG"} ${check.id} 期待=${check.expected} exit=${result.status} ${result.ms}ms ${detail}`)
  }
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
const finishedAt = new Date()
const failed = results.filter((r) => !r.ok).length
writeFileSync(join(LOG_DIR, "m3-summary.json"), `${JSON.stringify({
  startedAt: startedAt.toISOString(), finishedAt: finishedAt.toISOString(), jvmArgs: ENV.JVM_ARGS,
  checks: results.map((r) => ({ id: r.check.id, family: r.check.family, kind: r.check.kind, expected: r.check.expected, ok: r.ok, exit: r.status, wallMs: r.ms, tlc: r.tlc, note: r.note, itfSha256: r.itfSha })),
}, null, 2)}\n`)
console.log(`${selected.length - failed}/${selected.length} 件が期待どおり`)

if (filters.length === 0) writeFileSync(REPORT, renderReport())
process.exit(failed === 0 ? 0 : 1)

// ===== レポート =====

function renderReport() {
  const rel = (/** @type {string} */ p) => relative(ROOT, p)
  const ms = (/** @type {number} */ n) => (n >= 60_000 ? `${(n / 60_000).toFixed(1)}分（${n}ms）` : `${(n / 1000).toFixed(1)}秒（${n}ms）`)
  const total = results.reduce((acc, r) => acc + r.ms, 0)
  const lines = [
    "# M3 形式検証レポート（自動生成）",
    "",
    "`node scripts/run-m3-quint-suite.mjs` の出力です。手で編集しません。",
    "",
    `- 開始: ${startedAt.toISOString()}`,
    `- 終了: ${finishedAt.toISOString()}（検査の所要合計 ${ms(total)}、直列）`,
    `- 総合結果: **${failed === 0 ? "PASS" : "FAIL"}**（${results.length - failed}/${results.length}）`,
    `- Apalache の JVM: ${ENV.JVM_ARGS}、TLC（quint verify）の設定: formal/tlc-f1.json（-Xmx4G・workers 8）、Witness の TLC: -Xmx4G（F0 は -workers 1 で決定的な最短反例）`,
    "",
    "## バージョン",
    "",
    "| ツール | 値 |",
    "|---|---|",
    `| Node.js | ${process.version} |`,
    `| Quint | ${versionOf(QUINT, ["--version"])} |`,
    `| Java（.tools） | ${versionOf(JAVA_EXE, ["-version"])} |`,
    `| Apalache | ${rel(APALACHE_JAR)} |`,
    "",
    "## モデルの SHA-256（formal/ 以下の全 .qnt）",
    "",
    "| ファイル | SHA-256 |",
    "|---|---|",
    ...qntFiles(join(ROOT, "formal")).map((p) => `| ${rel(p)} | ${sha256(readFileSync(p))} |`),
    "",
    "## 検査結果",
    "",
    "「違反」が期待の行は、反例が見つかることが正しい結果です（TLC の不変条件違反は quint 経由で終了コード1、直接起動の Witness は12）。",
    "所要は JVM 起動・TLA+ 変換を含む実測です。",
    "",
    "| ID | 系 | 種類 | 対象 | 期待 | 判定 | 終了コード | 所要 | TLC generated | TLC distinct | TLC深さ | TLC残り | 補足 |",
    "|---|---|---|---|---|---|---|---|---|---|---|---|---|",
    ...results.map((r) => {
      const t = r.tlc
      return `| ${r.check.id} | ${r.check.family} | ${r.check.kind} | ${r.check.property.replaceAll("|", "\\|")} | ${r.check.expected === "pass" ? "成功" : "違反"} | ${r.ok ? "OK" : "NG"} | ${r.status} | ${ms(r.ms)} | ${t?.generated ?? "—"} | ${t?.distinct ?? "—"} | ${t?.depth ?? "—"} | ${t?.queued ?? "—"} | ${(r.note || "—").replaceAll("|", "\\|")} |`
    }),
    "",
    "## Witness ITF",
    "",
    "| Witness | 状態数 | SHA-256 | ファイル |",
    "|---|---|---|---|",
    ...results.filter((r) => r.check.witness && r.itfSha).map((r) => `| ${r.check.witness?.name} | ${r.states} | ${r.itfSha} | ${r.check.witness?.path} |`),
    "",
    "## ステップ換算表（--max-steps・反例の長さとゲームターン数）",
    "",
    "1 Quint ステップは1操作（1歩移動・近接攻撃・手番終了・決着後の無変化）。1部隊は1手番に最大2操作、手番終了が1操作。",
    "",
    "| 対象 | 部隊（操作できる） | 1手番の操作数 | 1ゲームターン（A＋B） | 設定ターン | 全ターン完走に要るステップ | 検査の深さ |",
    "|---|---|---|---|---|---|---|",
    "| F1 f1_turn_movement | 4（4） | 1〜5 | 2〜10 | 2 | 4〜20 | TLC 全探索（全到達状態）、Apalache --max-steps=2 |",
    "| F1 f1_turn_ten_turns | 4（A0・B0） | 1〜3 | 2〜6 | 10 | 20〜60 | TLC 全探索（Option A+B） |",
    "| F2 land / sea | 4 / 2（全部） | — | — | 3 | — | TLC 全探索（全到達状態） |",
    "| F3 main / ten | 4 / 2（全部） | 1〜5 / 1〜3 | 2〜10 / 2〜6 | 3 / 10 | 6〜30 / 20〜60 | TLC 全探索、Apalache --max-steps=3（main） |",
    `| F0 f0_mvp_main | 4（4） | 1〜5 | 2〜10 | 2 | 4〜20 | TLC 全探索（深さ ${depthOf("f0-tlc-main")}） |`,
    `| F0 f0_mvp_ten_turns | 4（A0） | A: 1〜3 / B: 1 | 2〜4 | 10 | 20〜40 | TLC 全探索（深さ ${depthOf("f0-tlc-ten-turns")}、weakFair 時相込み） |`,
    "| F0 MBT（scripts/generate-f0-traces.mjs） | 4（4） | 同上 | 同上 | 2 | 4〜20 | --max-steps=40（全トレースが決着し、残りは stayFinished）、固定シード 20261128 の50本 |",
    `| F0 Witness W0-01〜W0-07 | 4（4） | 同上 | 同上 | 3 | — | 反例の長さ ${witnessLengths(["W0-01", "W0-02", "W0-03", "W0-04", "W0-05", "W0-06", "W0-07"])} |`,
    `| F0 Witness W0-08 | 4（A0・B0） | 1〜3 | 2〜6 | 10 | 20〜60 | 反例の長さ ${witnessLengths(["W0-08"])} |`,
    "",
    "## 制約・未検証の範囲",
    "",
    "- F0・F2 は BFS（foldl）を含むので Apalache の有界 SMT 検査は行わない（ADR-M3-01）。Apalache は型検査と TLA+ 変換だけに使う。",
    "- F2 の TLC 全探索は冪集合カット版 P-05（invP05_SupplyMatchesClosure）だけを検査する。距離 witness 版（invP05_SupplyClosureNoPowerset）は M3-T01a の全探索（sea 2時間26分）で通過済み。",
    "- F0 f0_mvp_main は MAX_TURNS = 2。MAX_TURNS = 3 は3分で深さ16・待ち行列151万と増え続け10分以内に収まらなかった（M3-T03 実測）。3ターン目に届く事象（遮断→飛び地 +1→奪還→接続 +2）は Witness W0-03（MAX_TURNS = 3）で確かめる。",
    "- F0 f0_mvp_ten_turns は ADR-V3-M1-01 の Option A+B（写しなし・通行回数を閾値で頭打ち）に加え、操作できる部隊を A0 に絞る（B は毎手番すぐ手番終了。B の部隊は盤上に残り、攻撃・反撃・遮断の相手になる）。A0・B0 を操作する設定は、weakFair 時相込みで7分経っても深さ26・120万 distinct、時相なしでも4分で深さ28・240万 distinct、A0・A1 は weakFair 込みで2分で深さ18・55万 distinct と、どれも待ち行列が増え続けた（資金が経路ごとに違うため）。",
    "  写しを使う不変条件の部分（P-02〜P-08 の遷移前後の比較）はこの設定では検査せず、時相性質 propF0Transitions で遷移を検査する。10T の VP 決着の TS 照合は、A0・B0 を操作する Witness W0-08 で行う。",
    "- TS との照合（MBT）は通行回数を頭打ちしないインスタンス（f0_mvp_main・f0_witnesses_main・f0_witnesses_ten）だけで行う。",
    "- F1 の Witness・TLC は M2 の F1 モデルの検査で、M3 の経済・補給は含まない（F1 の TS 照合は F0 の MBT に置き換えた）。",
    "",
  ]
  return `${lines.join("\n")}`
}

/** @param {string} id */
function depthOf(id) {
  return results.find((r) => r.check.id === id)?.tlc?.depth ?? "—"
}

/** @param {string[]} names */
function witnessLengths(names) {
  return names.map((n) => {
    const r = results.find((x) => x.check.witness?.name === n)
    return `${n}: ${r?.states === undefined ? "—" : `${r.states - 1}ステップ`}`
  }).join("、")
}
