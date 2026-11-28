// M3 の形式検証ランナー（run-m3-quint-suite.mjs・run-f2-checks.mjs・run-f3-checks.mjs）が共有する JVM のプロセス衛生（M3-A01-S01）。
//
// Quint 0.34.0 の quint verify --backend=tlc は、TLA+ 変換に使った Apalache サーバー（port 8822）を同じ CLI プロセスに残したまま
// TLC を起動する。quint compile も終了時にサーバーへ SIGTERM を送るだけで、JVM の終了を待たない。そこで次の順に固定する。
//   1. TLC（tlc2.TLC）が動いていないことを確かめ、Apalache サーバーをこのプロセスの子として自分で起動する（準備完了の行を待つ）
//   2. quint compile --target=tlaplus（または quint verify --backend=apalache）を --server-endpoint で自前のサーバーへ接続して実行する
//      （既存のサーバーへ接続した Quint は自分ではサーバーを起動しない）
//   3. サーバーへ SIGTERM を送り、子プロセスの close イベント（JVM の終了）まで待つ
//   4. Apalache の JVM（java … apalache.jar server、port 8822 の待ち受け）が1つも残っていないことを確かめてから tlc2.TLC を直接起動する。
//      残っていれば SIGTERM を送って OS の終了通知（macOS は caffeinate -w、Linux は tail --pid）で消えるまで待ち、消えなければ起動しない
// 待機はすべて子プロセスの close と OS の終了通知で行い、状態を繰り返し調べるポーリングはしない。
// apalache-mc は mktemp -d -t SANYXXXXXXXXXX で java.io.tmpdir を作り、終了後も消さない（M4a-A01-S06）。macOS の mktemp は -t のとき
// TMPDIR を渡しても OS の一時領域に作る（M4a-T04-fix1a の実測）ので、apalache-mc を経由せず、同じ JVM 引数（apalacheServerJavaArgs）で
// java を直接起動して java.io.tmpdir にランナー管理の一時ディレクトリを渡す。runWithSessionTmp がそのディレクトリを作って子プロセスの
// TMPDIR にもし、Apalache の JVM の停止確認後に成功・失敗を問わず削除する。
import { spawn, spawnSync } from "node:child_process"
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { performance } from "node:perf_hooks"

export const APALACHE_PORT = 8822
const READY = /The Apalache server is running on port \d+/
const TLC_STACK = "-Xss515m"

/** @typedef {{ pid: number, command: string }} JavaProcess */
/** @typedef {{ status: number | null, signal: NodeJS.Signals | null, out: string, ms: number, stdout?: string }} ExecResult */
/** @typedef {{ stdoutFile?: string }} ExecOptions */
/** @typedef {{ pid: number, child?: import("node:child_process").ChildProcess, closed?: Promise<{ code: number | null, signal: NodeJS.Signals | null }>, output?: () => string, command?: string }} ServerHandle */

// ===== 設定・引数（純粋関数） =====

/**
 * TLC の .cfg。quint verify --backend=tlc の generateCfg と同じく、不変条件は Quint が作る q_inv、時相性質は q_temporalProps で検査する。
 * Witness は否定の不変条件を名前で直接指定する（rawInvariant）。
 * @param {{ invariants: string[], temporal: string[], rawInvariant?: string }} spec
 */
export function tlcConfig({ invariants, temporal, rawInvariant }) {
  let cfg = "INIT q_init\nNEXT q_step\n"
  if (rawInvariant !== undefined) cfg += `INVARIANT ${rawInvariant}\n`
  if (invariants.length > 0) cfg += "INVARIANT q_inv\n"
  if (temporal.length > 0) cfg += "PROPERTY q_temporalProps\n"
  return cfg
}

/**
 * quint compile --target=tlaplus の引数。--invariant・--temporal は quint verify と同じ q_inv・q_temporalProps を TLA+ に足す。
 * @param {{ file: string, main: string, step?: string, invariants: string[], temporal: string[], port?: number }} spec
 */
export function quintCompileArgs({ file, main, step, invariants, temporal, port = APALACHE_PORT }) {
  return [
    "compile", file, "--target=tlaplus", `--main=${main}`,
    ...(step === undefined ? [] : [`--step=${step}`]),
    ...(invariants.length === 0 ? [] : [`--invariant=${invariants.join(",")}`]),
    ...(temporal.length === 0 ? [] : [`--temporal=${temporal.join(",")}`]),
    `--server-endpoint=localhost:${port}`,
  ]
}

/**
 * tlc2.TLC を直接起動する java の引数（quint の tlc.verify と同じ -deadlock・-Xss515m に、-config・-metadir を明示する）。
 * @param {{ jar: string, tla: string, cfg: string, dir: string, workers: number, heap: string, dumpTrace?: string }} spec
 */
export function tlcJavaArgs({ jar, tla, cfg, dir, workers, heap, dumpTrace }) {
  return [
    heap, TLC_STACK, `-Djava.io.tmpdir=${dir}`, "-cp", jar, "tlc2.TLC",
    "-deadlock", "-workers", String(workers), "-metadir", `${dir}/meta`, "-config", cfg,
    ...(dumpTrace === undefined ? [] : ["-dumpTrace", "json", dumpTrace]),
    tla,
  ]
}

/** apalache-mc 0.62.4 と同じ G1 の既定（JVM_GC_ARGS が空のとき）。 */
const APALACHE_GC_ARGS = ["-XX:+UseG1GC", "-XX:G1PeriodicGCInterval=600000", "-XX:+G1PeriodicGCInvokesConcurrent"]

/**
 * Apalache サーバーを java で直接起動する引数。apalache-mc 0.62.4 の exec 行（互換オプション・JVM_ARGS（-Xmx がなければ -Xmx4096m）・
 * G1 の既定・-Djava.io.tmpdir・-jar apalache.jar）と同じ並びで、java.io.tmpdir だけをセッション管理下の tmpDir にする（M4a-A01-S06）。
 * @param {{ jar: string, jvmArgs: string, compat: boolean, tmpDir: string, port: number }} spec
 */
export function apalacheServerJavaArgs({ jar, jvmArgs, compat, tmpDir, port }) {
  const jvm = jvmArgs.split(/\s+/).filter(Boolean)
  if (!jvm.some((a) => a.startsWith("-Xmx") || a.startsWith("-XX:MaxRAMPercentage"))) jvm.push("-Xmx4096m")
  return [
    ...(compat ? ["--sun-misc-unsafe-memory-access=allow"] : []), ...jvm, ...APALACHE_GC_ARGS,
    `-Djava.io.tmpdir=${tmpDir}`, "-jar", jar, "server", `--port=${port}`,
  ]
}

/** quint compile の標準出力から TLA+ のモジュールを切り出す。 @param {string} raw @param {string} main */
export function extractTlaModule(raw, main) {
  const start = raw.search(/^-+ MODULE \S+ -+/m)
  if (start < 0) throw new Error(`TLA+ のヘッダが見つかりません（${main}）`)
  const tla = raw.slice(start)
  const module = tla.match(/^-+ MODULE (\S+) -+/m)?.[1]
  if (module !== main) throw new Error(`TLA+ のモジュール名 ${module} が ${main} ではありません`)
  return tla
}

// ===== 一時ディレクトリ（M4a-A01-S06） =====

/** TMPDIR だけをセッションの一時ディレクトリに置き換えた env（元の env は変えない）。 @param {NodeJS.ProcessEnv} env @param {string} dir */
export const sessionTmpEnv = (env, dir) => ({ ...env, TMPDIR: dir })

/**
 * parent の下にセッションの一時ディレクトリ tmp と、子プロセスの TMPDIR にする osTmp（tmp/os-tmp）を作って fn を実行する。
 * 終了時は成功・失敗を問わず、stopLeftovers（残った Apalache の JVM を止めて終了を待つ）の後に tmp ごと削除する。
 * @template T
 * @param {{ parent: string, prefix: string, env: NodeJS.ProcessEnv, stopLeftovers: () => void }} spec
 * @param {(ctx: { tmp: string, osTmp: string, env: NodeJS.ProcessEnv }) => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function runWithSessionTmp({ parent, prefix, env, stopLeftovers }, fn) {
  const tmp = mkdtempSync(join(parent, prefix))
  const osTmp = join(tmp, "os-tmp")
  try {
    mkdirSync(osTmp)
    return await fn({ tmp, osTmp, env: sessionTmpEnv(env, osTmp) })
  } finally {
    try {
      stopLeftovers()
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }
}

// ===== プロセスの一覧 =====

/** ps -axo pid=,command= の出力から、実行ファイルが java のプロセスだけを拾う。 @param {string} text @returns {JavaProcess[]} */
export function parseJavaProcesses(text) {
  return text.split("\n").flatMap((line) => {
    const match = line.trim().match(/^(\d+)\s+(\S+)(.*)$/)
    if (!match || !/(^|\/)java$/.test(/** @type {string} */ (match[2]))) return []
    return [{ pid: Number(match[1]), command: `${match[2]}${match[3]}` }]
  })
}

/** Apalache サーバーの JVM か（-cp apalache.jar で起動する TLC は含めない）。 @param {string} command */
export const isApalacheServer = (command) => /apalache/i.test(command) && /\bserver\b/.test(command) && !/tlc2\.TLC/.test(command)
/** @param {string} command */
export const isTlc = (command) => /tlc2\.TLC/.test(command)

/** @returns {JavaProcess[]} */
function javaProcesses() {
  return parseJavaProcesses(spawnSync("ps", ["-axo", "pid=,command="], { encoding: "utf8" }).stdout ?? "")
}

/** Apalache サーバーの JVM と、port 8822 で待ち受けているプロセス。 @returns {JavaProcess[]} */
export function apalacheProcesses() {
  const found = javaProcesses().filter((p) => isApalacheServer(p.command))
  const listeners = (spawnSync("lsof", ["-t", `-iTCP:${APALACHE_PORT}`, "-sTCP:LISTEN"], { encoding: "utf8" }).stdout ?? "")
    .split(/\s+/).filter(Boolean).map(Number)
  for (const pid of listeners) {
    if (!found.some((p) => p.pid === pid)) {
      found.push({ pid, command: (spawnSync("ps", ["-o", "command=", "-p", String(pid)], { encoding: "utf8" }).stdout ?? "").trim() })
    }
  }
  return found
}

/** @returns {JavaProcess[]} */
export const tlcProcesses = () => javaProcesses().filter((p) => isTlc(p.command))

/**
 * このプロセスの子ではない Apalache の JVM を止め、OS の終了通知で消えるまで待つ（ポーリングしない）。
 * Apalache 以外のプロセスが port 8822 を使っていれば止めずに例外にする。 @param {JavaProcess[]} procs @param {number} [timeoutMs]
 */
export function stopForeignApalache(procs, timeoutMs = 60_000) {
  for (const p of procs) {
    if (!/apalache/i.test(p.command)) throw new Error(`port ${APALACHE_PORT} を Apalache 以外のプロセス ${p.pid} が使っています: ${p.command}`)
  }
  for (const p of procs) {
    try {
      process.kill(p.pid, "SIGTERM")
    } catch {
      continue // 既に終わっている
    }
    const waiter = process.platform === "darwin"
      ? spawnSync("caffeinate", ["-w", String(p.pid)], { timeout: timeoutMs })
      : spawnSync("tail", [`--pid=${p.pid}`, "-f", "/dev/null"], { timeout: timeoutMs })
    if (waiter.error) throw new Error(`Apalache（pid ${p.pid}）の終了を待てませんでした: ${waiter.error.message}`)
  }
}

// ===== 子プロセス =====

/**
 * 子プロセスを起動し、close まで待つ（標準出力・標準エラーを集める）。timeoutMs を過ぎたら SIGKILL して close を待つ。
 * stdoutFile を指定すると標準出力をパイプではなくファイルへ直接書かせ、close 後に読み直して stdout に入れる
 * （quint compile の 64KB 超の TLA+ がパイプ経由だと途切れることがあるため。run-v3-quint-suite.mjs と同じ対策）。
 * @param {string} command @param {string[]} args @param {{ cwd?: string, env?: NodeJS.ProcessEnv, timeoutMs?: number } & ExecOptions} [opts]
 * @returns {Promise<ExecResult>}
 */
export function execAsync(command, args, opts = {}) {
  const started = performance.now()
  return new Promise((resolve) => {
    const fd = opts.stdoutFile === undefined ? undefined : openSync(opts.stdoutFile, "w")
    const child = spawn(command, args, { cwd: opts.cwd, env: opts.env, stdio: ["ignore", fd ?? "pipe", "pipe"] })
    if (fd !== undefined) closeSync(fd)
    /** @type {Buffer[]} */
    const chunks = []
    child.stdout?.on("data", (d) => chunks.push(d))
    child.stderr?.on("data", (d) => chunks.push(d))
    let error = ""
    const timer = opts.timeoutMs === undefined ? undefined : setTimeout(() => {
      error = `\n${opts.timeoutMs}ms を超えたので止めました`
      child.kill("SIGKILL")
    }, opts.timeoutMs)
    child.on("error", (e) => { error += `\n${e.message}` })
    child.on("close", (status, signal) => {
      if (timer !== undefined) clearTimeout(timer)
      const stdout = opts.stdoutFile === undefined ? undefined : readFileSync(opts.stdoutFile, "utf8")
      resolve({ status, signal, out: `${Buffer.concat(chunks).toString("utf8")}${error}`, ms: Math.round(performance.now() - started), ...(stdout === undefined ? {} : { stdout }) })
    })
  })
}

/**
 * Apalache サーバーを子プロセスとして起動し、「The Apalache server is running on port …」の行が出るまで待つ。
 * @param {{ command: string, args: string[], cwd?: string, env?: NodeJS.ProcessEnv, timeoutMs?: number }} spec
 * @returns {Promise<Required<ServerHandle>>}
 */
export function startApalacheServer({ command, args, cwd, env, timeoutMs = 120_000 }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] })
    let text = ""
    let ready = false
    /** @type {Promise<{ code: number | null, signal: NodeJS.Signals | null }>} */
    const closed = new Promise((done) => child.on("close", (code, signal) => done({ code, signal })))
    const timer = setTimeout(() => {
      if (ready) return
      child.kill("SIGKILL")
      closed.then(() => reject(new Error(`Apalache サーバーが ${timeoutMs}ms 以内に準備完了になりませんでした:\n${text}`)))
    }, timeoutMs)
    /** @param {Buffer} d */
    const onData = (d) => {
      text += d.toString("utf8")
      if (!ready && READY.test(text)) {
        ready = true
        clearTimeout(timer)
        resolve({ pid: /** @type {number} */ (child.pid), child, closed, output: () => text, command: [command, ...args].join(" ") })
      }
    }
    child.stdout.on("data", onData)
    child.stderr.on("data", onData)
    child.on("error", (e) => { clearTimeout(timer); reject(new Error(`Apalache サーバーを起動できません: ${e.message}`)) })
    closed.then(({ code, signal }) => {
      if (!ready) {
        clearTimeout(timer)
        reject(new Error(`Apalache サーバーが準備完了の前に終了しました（code ${code}、signal ${signal}）:\n${text}`))
      }
    })
  })
}

/**
 * サーバーへ SIGTERM を送り、子プロセスの close（JVM の終了）まで待つ。timeoutMs を過ぎたら SIGKILL して close を待つ。
 * @param {ServerHandle} server @param {{ timeoutMs?: number }} [opts]
 */
export async function stopApalacheServer(server, { timeoutMs = 60_000 } = {}) {
  const started = performance.now()
  const child = /** @type {import("node:child_process").ChildProcess} */ (server.child)
  const closed = /** @type {Promise<{ code: number | null, signal: NodeJS.Signals | null }>} */ (server.closed)
  if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM")
  const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs)
  const { code, signal } = await closed
  clearTimeout(timer)
  return { code, signal, ms: Math.round(performance.now() - started) }
}

// ===== セッション（変換・Apalache 検査・TLC の直列化） =====

/**
 * @typedef {object} JvmDeps
 * @property {string} quint
 * @property {string} java
 * @property {() => Promise<ServerHandle>} startServer
 * @property {(server: ServerHandle) => Promise<{ code: number | null, signal: NodeJS.Signals | null, ms: number }>} stopServer
 * @property {() => JavaProcess[]} apalacheProcesses
 * @property {() => JavaProcess[]} tlcProcesses
 * @property {(pids: number[]) => void} stopForeign
 * @property {(command: string, args: string[], opts?: ExecOptions) => Promise<ExecResult>} exec
 */

/**
 * Apalache を使う操作（TLA+ 変換・Apalache 有界検査）と TLC を、同時に動かさない順序で実行する。
 * @param {JvmDeps} deps
 */
export function createJvmSession(deps) {
  /** 自前の Apalache サーバーを起動して fn を実行し、サーバーの終了まで待って残りがないことを確かめる。
   * fn にはサーバーの出力を読む関数を渡す（既存のサーバーへ接続した Quint は、Apalache の検査ログ・結果をサーバー側に出す）。
   * @template T @param {string[]} log @param {(serverOutput: () => string) => Promise<T>} fn @returns {Promise<T>} */
  async function withApalacheServer(log, fn) {
    const tlc = deps.tlcProcesses()
    if (tlc.length > 0) throw new Error(`tlc2.TLC が動いているので Apalache サーバーを起動しません:\n${tlc.map((p) => `${p.pid} ${p.command}`).join("\n")}`)
    const server = await deps.startServer()
    log.push(`# Apalache サーバー（pid ${server.pid}）を起動${server.command === undefined ? "" : `: ${server.command}`}`)
    try {
      return await fn(() => server.output?.() ?? "")
    } finally {
      const stopped = await deps.stopServer(server)
      log.push(`# Apalache サーバー（pid ${server.pid}）へ SIGTERM、close（code ${stopped.code}、signal ${stopped.signal}）まで ${stopped.ms}ms 待機`)
      const left = deps.apalacheProcesses()
      if (left.length > 0) throw new Error(`Apalache サーバーを止めた後も Apalache の JVM が残っています: ${left.map((p) => `${p.pid} ${p.command}`).join(", ")}`)
    }
  }

  return {
    /**
     * quint compile --target=tlaplus を自前のサーバー経由で実行する（サーバーの終了まで待ってから戻る）。
     * @param {Parameters<typeof quintCompileArgs>[0]} spec @param {string[]} log @param {string} [stdoutFile] 標準出力（TLA+）の書き出し先
     */
    async compileTla(spec, log, stdoutFile) {
      const args = quintCompileArgs(spec)
      log.push(`$ quint ${args.join(" ")}`)
      const result = await withApalacheServer(log, () => deps.exec(deps.quint, args, stdoutFile === undefined ? {} : { stdoutFile }))
      const raw = result.stdout ?? result.out
      if (result.status !== 0) throw new Error(`TLA+ 変換に失敗しました（${spec.main}、exit ${result.status}）:\n${result.out.slice(0, 2000)}\n${raw.slice(0, 500)}`)
      return { tla: extractTlaModule(raw, spec.main), ms: result.ms }
    },

    /**
     * quint verify --backend=apalache を自前のサーバー経由で実行する。Apalache の結果（The outcome is: …・深さ）はサーバー側の出力に
     * 出るので、Quint の出力の後ろにサーバーの出力を付けて返す。 @param {string[]} args @param {string[]} [log]
     */
    async verifyApalache(args, log = []) {
      const full = [...args, `--server-endpoint=localhost:${APALACHE_PORT}`]
      log.push(`$ quint ${full.join(" ")}`)
      return withApalacheServer(log, async (serverOutput) => {
        const result = await deps.exec(deps.quint, full)
        const server = serverOutput()
        return server === "" ? result : { ...result, out: `${result.out}\n# Apalache サーバーの出力\n${server}` }
      })
    },

    /**
     * Apalache の JVM が残っていないことを確かめてから tlc2.TLC を直接起動する。残っていれば止めて消えるのを待ち、消えなければ起動しない。
     * @param {string[]} javaArgs @param {string[]} log
     */
    async runTlc(javaArgs, log) {
      let left = deps.apalacheProcesses()
      if (left.length > 0) {
        log.push(`# TLC の前に Apalache の JVM が残っていたので止める: ${left.map((p) => p.pid).join(", ")}`)
        deps.stopForeign(left.map((p) => p.pid))
        left = deps.apalacheProcesses()
        if (left.length > 0) throw new Error(`Apalache JVM が残っているので TLC を起動しません: ${left.map((p) => `${p.pid} ${p.command}`).join(", ")}`)
      }
      log.push("# Apalache JVM なしを確認してから tlc2.TLC を起動")
      log.push(`$ java ${javaArgs.join(" ")}`)
      return deps.exec(deps.java, javaArgs)
    },
  }
}

/**
 * 実プロセス用の依存。Apalache サーバーは apalache-mc と同じ JVM 引数で java を直接子として起動し（pid は JVM）、java.io.tmpdir を
 * apalacheTmp（runWithSessionTmp の osTmp）にする（M4a-A01-S06）。互換オプションは apalache-mc と同じく java で受け付けるか確かめて付ける。
 * @param {{ root: string, quint: string, java: string, apalacheJar: string, apalacheTmp: string, env: NodeJS.ProcessEnv, timeoutMs: number }} spec
 * @returns {JvmDeps}
 */
export function realJvmDeps({ root, quint, java, apalacheJar, apalacheTmp, env, timeoutMs }) {
  return {
    quint,
    java,
    startServer: () => {
      const compat = spawnSync(java, ["--sun-misc-unsafe-memory-access=allow", "-version"], { cwd: root, env, stdio: "ignore" }).status === 0
      const args = apalacheServerJavaArgs({ jar: apalacheJar, jvmArgs: env["JVM_ARGS"] ?? "", compat, tmpDir: apalacheTmp, port: APALACHE_PORT })
      return startApalacheServer({ command: java, args, cwd: root, env })
    },
    stopServer: (server) => stopApalacheServer(server),
    apalacheProcesses,
    tlcProcesses,
    stopForeign: (pids) => stopForeignApalache(apalacheProcesses().filter((p) => pids.includes(p.pid))),
    exec: (command, args, opts = {}) => execAsync(command, args, { cwd: root, env, timeoutMs, ...opts }),
  }
}

/** 開始前の確認: 残っている Apalache の JVM は止めて終了を待ち、tlc2.TLC が動いていれば始めない。 */
export function checkStaleJava() {
  const stale = apalacheProcesses()
  if (stale.length > 0) {
    stopForeignApalache(stale)
    console.log(`残っていた Apalache の JVM（pid ${stale.map((p) => p.pid).join(", ")}）を止め、終了を確認しました`)
  }
  const left = apalacheProcesses()
  if (left.length > 0) throw new Error(`Apalache の JVM が止まりません: ${left.map((p) => p.pid).join(", ")}`)
  const tlc = tlcProcesses()
  if (tlc.length > 0) throw new Error(`tlc2.TLC が動いています。終わってから実行してください:\n${tlc.map((p) => `${p.pid} ${p.command}`).join("\n")}`)
}
