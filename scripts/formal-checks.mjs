// M3 の形式検査1件（TLC 全探索・TLC 負例・Apalache 有界検査・Witness）の定義と実行（M3-A01-S01）。
// run-m3-quint-suite.mjs・run-f2-checks.mjs・run-f3-checks.mjs が共有する。JVM の起動順は scripts/formal-jvm.mjs の
// セッションが守る（TLA+ 変換とサーバー停止の完了 → Apalache JVM なしの確認 → tlc2.TLC の直接起動）。
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { createHash } from "node:crypto"
import { checkStaleJava, createJvmSession, realJvmDeps, runWithSessionTmp, tlcConfig, tlcJavaArgs } from "./formal-jvm.mjs"
import { parseStrictItfJson } from "./itf-strict.mjs"
import { classifyResult, classifyTlcDirectResult, parseApalacheDepth, parseTlcStats } from "./quint-output.mjs"
import { convertTlcTraceText } from "./tlc-trace-to-itf.mjs"

/** @typedef {"F1" | "F2" | "F3" | "F0"} Family */
/** @typedef {{ file: string, main: string, step?: string, invariants: string[], temporal: string[] }} TlcSpec */
/**
 * @typedef {{ name: string, file: string, main: string, invariant: string, path: string, workers: number,
 *   convert: (raw: unknown) => { states: Record<string, any>[] }, check: (name: string, text: string) => string,
 *   fixture?: string, step?: string }} WitnessSpec
 * @typedef {{ id: string, family: Family, kind: "tlc" | "apalache" | "witness", expected: "pass" | "violation",
 *   property: string, tlc?: TlcSpec, args?: string[], witness?: WitnessSpec }} Check
 * @typedef {{ ok: boolean, status: number | null, ms: number, log: string, tlc?: ReturnType<typeof parseTlcStats>,
 *   note: string, itfSha?: string, states?: number }} CheckResult
 * @typedef {{ session: ReturnType<typeof import("./formal-jvm.mjs").createJvmSession>, tmp: string,
 *   compiled: Map<string, { tlaPath: string, ms: number }>, jar: string, workers: number, heap: string, root?: string }} CheckContext
 */

/** @param {Family} family @param {string} id @param {string} property @param {"pass" | "violation"} expected @param {TlcSpec} spec @returns {Check} */
export const tlcCheck = (family, id, property, expected, spec) => ({ id, family, kind: "tlc", expected, property, tlc: spec })

/** @param {Family} family @param {string} id @param {string} property @param {string[]} args @returns {Check} */
export const apalacheCheck = (family, id, property, args) => ({ id, family, kind: "apalache", expected: "pass", property, args })

/**
 * @param {Family} family @param {string} prefix @param {string} file @param {WitnessSpec["convert"]} convert
 * @param {WitnessSpec["check"]} check @param {number} workers @param {string | undefined} fixtureDir
 * @returns {(name: string, main: string, invariant: string) => Check}
 */
export const witnessCheck = (family, prefix, file, convert, check, workers, fixtureDir) => (name, main, invariant) => ({
  id: `${prefix}-witness-${name}`, family, kind: "witness", expected: "violation", property: invariant,
  witness: {
    name, file, main, invariant, workers, convert, check,
    path: `artifacts/${family === "F1" ? "v3-witnesses" : "m3-witnesses"}/${name}.itf.json`,
    ...(fixtureDir === undefined ? {} : { fixture: join(fixtureDir, `${name}.itf.json`) }),
  },
})

/** @param {string | Buffer} data */
export const sha256 = (data) => createHash("sha256").update(data).digest("hex")

/**
 * 1件を実行する。TLC は TLA+ 変換（自前の Apalache サーバー経由、終了待ちまで）の後に直接起動する。
 * @param {Check} check @param {CheckContext} ctx @returns {Promise<CheckResult>}
 */
export async function executeCheck(check, ctx) {
  /** @type {string[]} */
  const log = []
  try {
    if (check.kind === "apalache") return await runApalache(check, ctx, log)
    if (check.kind === "witness") return await runWitness(check, ctx, log)
    return await runTlc(check, ctx, log)
  } catch (error) {
    const note = `実行エラー: ${error instanceof Error ? error.message : String(error)}`
    return { ok: false, status: null, ms: 0, log: `${log.join("\n")}\n${note}\n`, note }
  }
}

/** @param {Check} check @param {CheckContext} ctx @param {string[]} log @returns {Promise<CheckResult>} */
async function runApalache(check, ctx, log) {
  const result = await ctx.session.verifyApalache(/** @type {string[]} */ (check.args), log)
  const ok = classifyResult("apalache", result.status, result.out) === "pass"
  const depth = parseApalacheDepth(result.out)
  return { ok, status: result.status, ms: result.ms, log: `${log.join("\n")}\n${result.out}\nexit=${result.status} wall=${result.ms}ms\n`, note: depth === undefined ? "" : `Apalache 深さ ${depth}` }
}

/** @param {Check} check @param {CheckContext} ctx @param {string[]} log @returns {Promise<CheckResult>} */
async function runTlc(check, ctx, log) {
  const spec = /** @type {TlcSpec} */ (check.tlc)
  const dir = join(ctx.tmp, "tlc", check.id)
  mkdirSync(join(dir, "meta"), { recursive: true })
  const { tla, ms: compileMs } = await ctx.session.compileTla(spec, log, join(dir, "_raw.tla"))
  const tlaPath = join(dir, `${spec.main}.tla`)
  const cfgPath = join(dir, `${spec.main}.cfg`)
  writeFileSync(tlaPath, tla)
  const cfg = tlcConfig(spec)
  writeFileSync(cfgPath, cfg)
  log.push(`# ${cfgPath}\n${cfg.trimEnd()}`)
  const result = await ctx.session.runTlc(tlcJavaArgs({ jar: ctx.jar, tla: tlaPath, cfg: cfgPath, dir, workers: ctx.workers, heap: ctx.heap }), log)
  const actual = classifyTlcDirectResult(result.status, result.out)
  const tlc = parseTlcStats(result.out)
  const ok = actual === check.expected && tlc !== undefined
  return {
    ok, status: result.status, ms: result.ms + compileMs, tlc,
    log: `${log.join("\n")}\n${result.out}\nexit=${result.status} wall=${result.ms}ms（TLA+ 変換 ${compileMs}ms）\n`,
    note: ok ? "" : `TLC の結果が ${actual} でした`,
  }
}

/**
 * Witness: 否定の不変条件の最短反例を TLC で探し、-dumpTrace json を厳格 ITF へ変換して独立チェッカーで確かめる。
 * 同じ main（と step）の Witness は TLA+ 変換を共有する（変換後の TLA+ には main の否定の不変条件がすべて残る）。
 * step を指定した Witness（M4a-T01）は、その action を遷移関係として最短反例を探す（step の部分関係なので反例は元のモデルでも到達可能）。
 * @param {Check} check @param {CheckContext} ctx @param {string[]} log @returns {Promise<CheckResult>}
 */
async function runWitness(check, ctx, log) {
  const w = /** @type {WitnessSpec} */ (check.witness)
  const root = ctx.root ?? process.cwd()
  const dest = join(root, w.path)
  mkdirSync(dirname(dest), { recursive: true })
  rmSync(dest, { force: true })
  let compileMs = 0
  const key = w.step === undefined ? `${w.file}#${w.main}` : `${w.file}#${w.main}#${w.step}`
  if (!ctx.compiled.has(key)) {
    const dir = join(ctx.tmp, "compiled", w.step === undefined ? w.main : `${w.main}-${w.step}`)
    mkdirSync(dir, { recursive: true })
    const { tla, ms } = await ctx.session.compileTla({ file: w.file, main: w.main, ...(w.step === undefined ? {} : { step: w.step }), invariants: [w.invariant], temporal: [] }, log, join(dir, "_raw.tla"))
    const tlaPath = join(dir, `${w.main}.tla`)
    writeFileSync(tlaPath, tla)
    ctx.compiled.set(key, { tlaPath, ms })
    compileMs = ms
  } else {
    log.push(`# TLA+ 変換は ${w.main}${w.step === undefined ? "" : `（${w.step}）`} の既存の結果を使う（Apalache サーバーは起動しない）`)
  }
  const { tlaPath } = /** @type {{ tlaPath: string }} */ (ctx.compiled.get(key))
  if (!readFileSync(tlaPath, "utf8").includes(`\n${w.invariant} ==`)) throw new Error(`${tlaPath} に ${w.invariant} がありません`)
  const dir = join(ctx.tmp, "runs", check.id)
  mkdirSync(join(dir, "meta"), { recursive: true })
  const cfgPath = join(dir, `${check.id}.cfg`)
  writeFileSync(cfgPath, tlcConfig({ invariants: [], temporal: [], rawInvariant: w.invariant }))
  const tracePath = join(dir, "trace.json")
  const result = await ctx.session.runTlc(tlcJavaArgs({ jar: ctx.jar, tla: tlaPath, cfg: cfgPath, dir, workers: w.workers, heap: ctx.heap, dumpTrace: tracePath }), log)
  const actual = classifyTlcDirectResult(result.status, result.out)
  const tlc = parseTlcStats(result.out)
  let ok = actual === "violation"
  let note = ""
  let extra = ""
  if (ok) {
    try {
      if (!existsSync(tracePath)) throw new Error("TLC -dumpTrace json が出力されませんでした")
      const traceText = readFileSync(tracePath, "utf8")
      // M3_KEEP_TLC_TRACES=<dir> なら、変換前の TLC JSON を残す（変換器の単体テストのフィクスチャ作り用）。
      const keep = process.env["M3_KEEP_TLC_TRACES"]
      if (keep) {
        mkdirSync(keep, { recursive: true })
        copyFileSync(tracePath, join(keep, `${w.name}.tlc-trace.json`))
      }
      const text = JSON.stringify(convertTlcTraceText(w.convert, traceText, `${w.name} の TLC JSON`))
      writeFileSync(dest, text)
      // 書き出した ITF をファイルから読み直して確かめる（重複メンバーの拒否を含む厳格な入口）。
      note = w.check(w.name, readFileSync(dest, "utf8"))
      if (w.fixture !== undefined) {
        const fixture = join(root, w.fixture)
        const changed = !existsSync(fixture) || readFileSync(fixture, "utf8") !== text
        if (changed) {
          mkdirSync(dirname(fixture), { recursive: true })
          copyFileSync(dest, fixture)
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
  const states = ok ? parseStrictItfJson(readFileSync(dest, "utf8"), w.name).states.length : undefined
  return {
    ok, status: result.status, ms: result.ms + compileMs, tlc, note,
    log: `${log.join("\n")}\n${result.out}${extra}\nexit=${result.status} wall=${result.ms}ms（TLA+ 変換 ${compileMs}ms）\n`,
    itfSha: ok ? sha256(readFileSync(dest)) : undefined, states,
  }
}

// ===== 実行環境と直列ランナー（run-m3-quint-suite.mjs・run-f2-checks.mjs・run-f3-checks.mjs） =====

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
const JAVA_HOME = join(ROOT, ".tools/java/Contents/Home")
export const JAVA_EXE = join(JAVA_HOME, "bin/java")
export const QUINT = join(ROOT, "scripts/quint")
export const APALACHE_HOME = join(ROOT, ".tools/quint/apalache-dist-0.62.4/apalache")
export const APALACHE_JAR = join(APALACHE_HOME, "lib/apalache.jar")
/** Apalache サーバー（apalache.jar server を java で直接起動、apalache-mc と同じ引数）の JVM。TLC は formal/tlc-f1.json と同じ -Xmx4G・workers 8。 */
export const APALACHE_JVM_ARGS = "-Xmx8G"
export const TLC_HEAP = "-Xmx4G"
export const TLC_WORKERS = 8

export const FORMAL_ENV = {
  ...process.env,
  JAVA_HOME,
  PATH: `${join(JAVA_HOME, "bin")}:${process.env["PATH"] ?? ""}`,
  QUINT_HOME: join(ROOT, ".tools/quint"),
  JVM_ARGS: APALACHE_JVM_ARGS,
}

/** @param {ReturnType<typeof parseTlcStats>} t */
export const tlcText = (t) => (t ? `生成 ${t.generated}・distinct ${t.distinct}・待ち ${t.queued}${t.depth === undefined ? "" : `・深さ ${t.depth}`}` : "")

/**
 * 検査を1本ずつ直列に実行する（Apalache を使う操作と TLC は同時に動かさない。scripts/formal-jvm.mjs）。
 * 生ログは logDir/<ID>.log。開始前に残っている Apalache の JVM を止めて終了を確かめ、tlc2.TLC が動いていれば始めない。
 * @param {Check[]} checks @param {{ logDir: string, tmpPrefix: string, timeoutMs: number }} opts
 * @returns {Promise<(CheckResult & { check: Check })[]>}
 */
export async function runChecksSerially(checks, { logDir, tmpPrefix, timeoutMs }) {
  mkdirSync(logDir, { recursive: true })
  checkStaleJava()
  // Apalache サーバーの java.io.tmpdir と子プロセス（Quint・Apalache・TLC）の TMPDIR をセッション管理下の tmp/os-tmp にし、OS の TMPDIR に
  // SANY… を残さない。終了時は Apalache の JVM がないことを確かめて（残っていれば止めて終了を待って）から tmp ごと削除する（M4a-A01-S06）。
  return runWithSessionTmp({ parent: ROOT, prefix: tmpPrefix, env: FORMAL_ENV, stopLeftovers: checkStaleJava }, async ({ tmp, osTmp, env }) => {
    const session = createJvmSession(realJvmDeps({ root: ROOT, quint: QUINT, java: JAVA_EXE, apalacheJar: APALACHE_JAR, apalacheTmp: osTmp, env, timeoutMs }))
    /** @type {CheckContext} */
    const ctx = { session, tmp, compiled: new Map(), jar: APALACHE_JAR, workers: TLC_WORKERS, heap: TLC_HEAP, root: ROOT }
    /** @type {(CheckResult & { check: Check })[]} */
    const results = []
    for (const check of checks) {
      const result = await executeCheck(check, ctx)
      writeFileSync(join(logDir, `${check.id}.log`), result.log)
      results.push({ check, ...result })
      const detail = [tlcText(result.tlc), result.note].filter(Boolean).join(" ")
      console.log(`${result.ok ? "OK" : "NG"} ${check.id} 期待=${check.expected} exit=${result.status} ${result.ms}ms ${detail}`)
    }
    return results
  })
}

/** @param {string[]} argv @param {Check[]} checks ID の接頭辞で絞る（指定なしは全件） */
export const selectChecks = (argv, checks) => checks.filter((c) => argv.length === 0 || argv.some((f) => c.id.startsWith(f)))

/** node で直接実行されたモジュールか（テストから import したときは実行しない）。 @param {string} url import.meta.url */
export const isMain = (url) => process.argv[1] !== undefined && fileURLToPath(url) === process.argv[1]
