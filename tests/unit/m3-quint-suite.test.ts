import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { apalacheCheck, executeCheck, tlcCheck, witnessCheck } from "../../scripts/formal-checks.mjs"
import {
  createJvmSession,
  execAsync,
  isApalacheServer,
  parseJavaProcesses,
  quintCompileArgs,
  startApalacheServer,
  stopApalacheServer,
  tlcConfig,
  tlcJavaArgs,
} from "../../scripts/formal-jvm.mjs"
import { F2_CHECKS } from "../../scripts/run-f2-checks.mjs"
import { F3_CHECKS } from "../../scripts/run-f3-checks.mjs"
import { M3_CHECKS } from "../../scripts/m3-checks.mjs"

// M3-A01-S01: Quint の TLC バックエンド（quint verify --backend=tlc）は Apalache サーバーを起動したまま TLC を動かすので使わない。
// quint compile --target=tlaplus（自前で起動した Apalache サーバーへ接続）→ サーバーへ SIGTERM・close まで待機 →
// Apalache JVM が残っていないことの確認 → tlc2.TLC の直接起動、の順を守ることを確かめる。

const TLA = "---- MODULE m ----\nq_init == TRUE\nq_step == TRUE\nq_inv == TRUE\nnot_W == TRUE\n====\n"

/** 外部プロセスの代わりに呼び出し順を記録する偽物。 */
function fakeDeps(opts: { leftover?: { pid: number; command: string }[]; tlcStatus?: number; tlcOut?: string; dumpText?: string; serverOut?: string } = {}) {
  const events: string[] = []
  let serverAlive = false
  let leftover = opts.leftover ?? []
  const deps = {
    quint: "quint",
    java: "java",
    startServer: async () => {
      events.push("server:start")
      serverAlive = true
      return { pid: 4242, output: () => (opts.serverOut ?? "") }
    },
    stopServer: async () => {
      events.push("server:stop")
      serverAlive = false
      return { code: 143, signal: null, ms: 1 }
    },
    apalacheProcesses: () => {
      events.push(`list:apalache=${serverAlive ? 1 : leftover.length}`)
      return serverAlive ? [{ pid: 4242, command: "java -jar apalache.jar server" }] : leftover
    },
    tlcProcesses: () => [],
    stopForeign: (pids: number[]) => {
      events.push(`stale:stop=${pids.join(",")}`)
      leftover = []
    },
    exec: async (command: string, args: string[]) => {
      const kind = command === "java" ? "tlc" : args[0]
      events.push(`exec:${kind}${serverAlive ? "(server-alive)" : ""}`)
      if (command === "java") {
        const dump = args.indexOf("-dumpTrace")
        if (dump >= 0) writeFileSync(args[dump + 2] as string, opts.dumpText ?? JSON.stringify({ vars: [], counterexample: { state: [[1, { turn: 1 }]] } }))
        return { status: opts.tlcStatus ?? 0, signal: null, out: opts.tlcOut ?? "Model checking completed. No error has been found.\n1 states generated, 1 distinct states found, 0 states left on queue.\n", ms: 1 }
      }
      return { status: 0, signal: null, out: args[0] === "compile" ? `banner\n${TLA}` : "[ok] No violation found (1ms).\n", ms: 1 }
    },
  }
  return { deps, events }
}

describe("formal-jvm: 設定と引数", () => {
  it("tlcConfigTest: 不変条件は q_inv、時相性質は q_temporalProps（quint verify --backend=tlc と同じ cfg）", () => {
    expect(tlcConfig({ invariants: ["a", "b"], temporal: [] })).toBe("INIT q_init\nNEXT q_step\nINVARIANT q_inv\n")
    expect(tlcConfig({ invariants: [], temporal: ["p"] })).toBe("INIT q_init\nNEXT q_step\nPROPERTY q_temporalProps\n")
    expect(tlcConfig({ invariants: ["a"], temporal: ["p", "q"] })).toBe("INIT q_init\nNEXT q_step\nINVARIANT q_inv\nPROPERTY q_temporalProps\n")
    expect(tlcConfig({ invariants: [], temporal: [], rawInvariant: "not_W" })).toBe("INIT q_init\nNEXT q_step\nINVARIANT not_W\n")
  })

  it("quintCompileArgsTest: step・不変条件・時相を quint compile の引数へ写し、自前のサーバーへ接続する", () => {
    expect(quintCompileArgs({ file: "f.qnt", main: "m", step: "s", invariants: ["a", "b"], temporal: ["p", "q"] })).toEqual([
      "compile", "f.qnt", "--target=tlaplus", "--main=m", "--step=s", "--invariant=a,b", "--temporal=p,q", "--server-endpoint=localhost:8822",
    ])
    expect(quintCompileArgs({ file: "f.qnt", main: "m", invariants: ["a"], temporal: [] })).toEqual([
      "compile", "f.qnt", "--target=tlaplus", "--main=m", "--invariant=a", "--server-endpoint=localhost:8822",
    ])
  })

  it("tlcJavaArgsTest: -deadlock・workers・-config を付けて tlc2.TLC を直接起動する", () => {
    const args = tlcJavaArgs({ jar: "a.jar", tla: "m.tla", cfg: "m.cfg", dir: "/d", workers: 8, heap: "-Xmx4G" })
    expect(args.slice(0, 6)).toEqual(["-Xmx4G", "-Xss515m", "-Djava.io.tmpdir=/d", "-cp", "a.jar", "tlc2.TLC"])
    expect(args).toEqual(expect.arrayContaining(["-deadlock", "-workers", "8", "-config", "m.cfg"]))
    expect(args.at(-1)).toBe("m.tla")
    expect(tlcJavaArgs({ jar: "a.jar", tla: "m.tla", cfg: "m.cfg", dir: "/d", workers: 1, heap: "-Xmx4G", dumpTrace: "/d/t.json" }))
      .toEqual(expect.arrayContaining(["-dumpTrace", "json", "/d/t.json"]))
  })

  it("processFilterTest: ps の出力から java の Apalache サーバーだけを拾い、TLC（-cp apalache.jar tlc2.TLC）は拾わない", () => {
    const ps = [
      "  101 /x/java -Xmx8G -jar /x/apalache.jar server --port=8822",
      "  102 /x/java -Xmx4G -cp /x/apalache.jar tlc2.TLC -deadlock m.tla",
      "  103 /bin/zsh -c grep apalache server",
      "  104 java -classpath /maestro/* maestro.cli.AppKt",
    ].join("\n")
    const procs = parseJavaProcesses(ps)
    expect(procs.map((p) => p.pid)).toEqual([101, 102, 104])
    expect(procs.filter((p) => isApalacheServer(p.command)).map((p) => p.pid)).toEqual([101])
  })
})

describe("formal-jvm: Apalache の終了待機と TLC の直列化（偽物で順序を記録）", () => {
  it("compileThenTlcOrderTest: 変換 → サーバー停止 → 残存確認 → TLC の順で、TLC の時点でサーバーは止まっている", async () => {
    const { deps, events } = fakeDeps()
    const session = createJvmSession(deps)
    const tmp = mkdtempSync(join(tmpdir(), "m3-suite-test-"))
    try {
      const check = tlcCheck("F0", "f0-x", "P", "pass", { file: "f.qnt", main: "m", invariants: ["a"], temporal: ["p"] })
      const result = await executeCheck(check, { session, tmp, compiled: new Map(), jar: "a.jar", workers: 8, heap: "-Xmx4G" })
      expect(result.ok).toBe(true)
      expect(events).toEqual(["server:start", "exec:compile(server-alive)", "server:stop", "list:apalache=0", "list:apalache=0", "exec:tlc"])
      expect(result.log).toMatch(/Apalache サーバー（pid 4242）.*close/)
      expect(result.log).toMatch(/Apalache JVM なしを確認してから tlc2\.TLC を起動/)
      expect(result.log).toContain("PROPERTY q_temporalProps")
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it("leftoverApalacheTest: TLC の直前に Apalache JVM が残っていれば止めて終了を待ち、消えてから TLC を起動する", async () => {
    const { deps, events } = fakeDeps({ leftover: [{ pid: 777, command: "java -jar apalache.jar server --port=8822" }] })
    const session = createJvmSession(deps)
    await session.runTlc(["-cp", "a.jar", "tlc2.TLC", "m.tla"], [])
    expect(events).toEqual(["list:apalache=1", "stale:stop=777", "list:apalache=0", "exec:tlc"])
  })

  it("leftoverNotGoneTest: 止めても残るなら TLC を起動しない", async () => {
    const { deps, events } = fakeDeps({ leftover: [{ pid: 777, command: "java -jar apalache.jar server" }] })
    deps.stopForeign = (pids: number[]) => { events.push(`stale:stop=${pids.join(",")}`) }
    const session = createJvmSession(deps)
    await expect(session.runTlc(["tlc2.TLC"], [])).rejects.toThrow(/Apalache JVM が残っている/)
    expect(events).not.toContain("exec:tlc")
  })

  it("tlcViolationTest: 負例は TLC の終了コード 12・13 と違反メッセージで違反と判定する", async () => {
    const { deps } = fakeDeps({ tlcStatus: 13, tlcOut: "Error: Temporal properties were violated.\nTemporal property q_temporalProps was violated.\n5 states generated, 4 distinct states found, 0 states left on queue.\n" })
    const tmp = mkdtempSync(join(tmpdir(), "m3-suite-test-"))
    try {
      const check = tlcCheck("F0", "f0-neg", "P-12", "violation", { file: "f.qnt", main: "m", step: "bad", invariants: [], temporal: ["stall"] })
      const result = await executeCheck(check, { session: createJvmSession(deps), tmp, compiled: new Map(), jar: "a.jar", workers: 8, heap: "-Xmx4G" })
      expect(result).toMatchObject({ ok: true, status: 13 })
      expect(result.log).toContain("--step=bad")
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it("witnessSharedCompileTest: Witness は同じ main の変換を共有し、2本目はサーバーを起動しない", async () => {
    const { deps, events } = fakeDeps({ tlcStatus: 12, tlcOut: "Error: Invariant not_W is violated.\n" })
    const session = createJvmSession(deps)
    const tmp = mkdtempSync(join(tmpdir(), "m3-suite-test-"))
    try {
      const make = (name: string) => witnessCheck("F0", "f0", "f.qnt", (raw: unknown) => raw as any, () => "ok", 1, undefined)(name, "m", "not_W")
      const ctx = { session, tmp, compiled: new Map(), jar: "a.jar", workers: 8, heap: "-Xmx4G", root: tmp }
      const checks = [make("W-a"), make("W-b")].map((c) => ({ ...c, witness: { ...c.witness!, convert: () => ({ states: [] }), check: () => "ok" } }))
      for (const c of checks) await executeCheck(c, ctx)
      expect(events.filter((e) => e === "server:start")).toHaveLength(1)
      expect(events.filter((e) => e === "exec:tlc")).toHaveLength(2)
      expect(events.indexOf("server:stop")).toBeLessThan(events.indexOf("exec:tlc"))
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it("witnessDuplicateTlcJsonTest: TLC -dumpTrace json の重複メンバーは変換前に拒否し、Witness を不合格にする（M3-A01-S03）", async () => {
    const dumpText = '{"vars":[],"counterexample":{"state":[[1,{"turn":999,"turn":1}]]}}'
    const { deps } = fakeDeps({ tlcStatus: 12, tlcOut: "Error: Invariant not_W is violated.\n", dumpText })
    const tmp = mkdtempSync(join(tmpdir(), "m3-suite-test-"))
    try {
      let converted = 0
      const base = witnessCheck("F0", "f0", "f.qnt", (raw: unknown) => raw as any, () => "ok", 1, undefined)("W-dup", "m", "not_W")
      const check = { ...base, witness: { ...base.witness!, convert: () => { converted += 1; return { states: [] } } } }
      const result = await executeCheck(check, { session: createJvmSession(deps), tmp, compiled: new Map(), jar: "a.jar", workers: 8, heap: "-Xmx4G", root: tmp })
      expect(result.ok).toBe(false)
      expect(result.note).toMatch(/W-dup の TLC JSON.*turn.*重複/)
      expect(converted).toBe(0)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it("apalacheServerOutputTest: Apalache の結果はサーバー側の出力から読み、有界検査を成功と判定して深さを記録する", async () => {
    const { deps } = fakeDeps({ serverOut: "Step 3: picking a transition out of 4 transition(s)\nThe outcome is: NoError\n" })
    const check = apalacheCheck("F3", "f3-apalache-x", "allInvariants", ["verify", "f.qnt", "--backend=apalache", "--max-steps=3"])
    const result = await executeCheck(check, { session: createJvmSession(deps), tmp: tmpdir(), compiled: new Map(), jar: "a.jar", workers: 8, heap: "-Xmx4G" })
    expect(result.ok).toBe(true)
    expect(result.log).toContain("The outcome is: NoError")
    const { deps: silent } = fakeDeps()
    const missing = await executeCheck(check, { session: createJvmSession(silent), tmp: tmpdir(), compiled: new Map(), jar: "a.jar", workers: 8, heap: "-Xmx4G" })
    expect(missing.ok).toBe(false)
  })

  it("apalacheCheckTest: Apalache 有界検査は自前のサーバーへ接続し、終わったらサーバーを止める", async () => {
    const { deps, events } = fakeDeps()
    const session = createJvmSession(deps)
    const result = await session.verifyApalache(["verify", "f.qnt", "--backend=apalache"])
    expect(result.status).toBe(0)
    expect(events).toEqual(["server:start", "exec:verify(server-alive)", "server:stop", "list:apalache=0"])
  })
})

describe("formal-jvm: 実プロセスでの停止待機", () => {
  // 準備完了の行を出し、SIGTERM を受けてから 300ms 後に終わる偽の Apalache サーバー。
  const FAKE = [
    // 準備完了の直後に届く SIGTERM を取りこぼさないよう、先にハンドラーを登録する
    "process.on('SIGTERM', () => setTimeout(() => process.exit(143), 300))",
    "console.log('The Apalache server is running on port 8822. Press Ctrl-C to stop.')",
    "setInterval(() => {}, 1000)",
  ].join(";")

  it("stopWaitsForCloseTest: stopApalacheServer は子プロセスの close まで待ち、戻った時点でプロセスは消えている", async () => {
    const server = await startApalacheServer({ command: process.execPath, args: ["-e", FAKE], env: process.env, timeoutMs: 10_000 })
    expect(() => process.kill(server.pid, 0)).not.toThrow()
    const stopped = await stopApalacheServer(server, { timeoutMs: 10_000 })
    expect(stopped.ms).toBeGreaterThanOrEqual(250)
    expect(stopped.code).toBe(143)
    expect(() => process.kill(server.pid, 0)).toThrow()
  })

  it("execStdoutFileTest: stdoutFile を指定すると標準出力はファイル経由で受け取り、標準エラーと混ぜない（64KB 超の TLA+ 対策）", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "m3-suite-test-"))
    try {
      const big = "x".repeat(200_000)
      const result = await execAsync(process.execPath, ["-e", `process.stdout.write("x".repeat(${big.length}));console.error("warn");process.exit(0)`], { stdoutFile: join(tmp, "out.txt") })
      expect(result.status).toBe(0)
      expect(result.stdout).toBe(big)
      expect(result.out).toContain("warn")
      expect(result.out).not.toContain("xxxx")
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it("startFailsTest: 準備完了の前に終わったサーバーは起動失敗にする", async () => {
    await expect(startApalacheServer({ command: process.execPath, args: ["-e", "process.exit(3)"], env: process.env, timeoutMs: 10_000 }))
      .rejects.toThrow(/Apalache サーバーが準備完了の前に終了/)
  })
})

describe("M3 スイートの検査一覧", () => {
  it("m3ChecksTest: 50件（F1 14・F2 9・F3 12・F0 15）で、quint verify --backend=tlc を1件も使わない", () => {
    const count = (family: string) => M3_CHECKS.filter((c) => c.family === family).length
    expect(M3_CHECKS).toHaveLength(50)
    expect([count("F1"), count("F2"), count("F3"), count("F0")]).toEqual([14, 9, 12, 15])
    expect(new Set(M3_CHECKS.map((c) => c.id)).size).toBe(50)
    for (const c of [...M3_CHECKS, ...F2_CHECKS, ...F3_CHECKS]) {
      expect(JSON.stringify(c), c.id).not.toContain("--backend=tlc")
      if (c.kind === "tlc") expect(c.tlc?.invariants.length! + c.tlc?.temporal.length!, c.id).toBeGreaterThan(0)
    }
  })

  it("m3TemporalChecksTest: 時相込みの全探索と停留の負例は時相性質を TLC の PROPERTY で検査する", () => {
    const byId = (id: string) => M3_CHECKS.find((c) => c.id === id)
    expect(byId("f0-tlc-ten-turns")?.tlc).toMatchObject({ main: "f0_mvp_ten_turns", invariants: ["allInvariants"], temporal: ["propF0Transitions", "propF0_P12_EventuallyFinished"] })
    expect(byId("f0-tlc-neg-stall-p12")?.tlc).toMatchObject({ step: "stepStallAtLimit", invariants: [], temporal: ["propF0_P12_EventuallyFinishedStall"] })
    expect(byId("f3-tlc-neg-stall-p12")?.tlc).toMatchObject({ step: "stepStallBeforeMaxTurns", temporal: ["propP12_EventuallyFinishedStall"] })
    expect(byId("f1-tlc-main")?.tlc?.temporal).toEqual(["propTurnTransitions"])
    expect(byId("f2-tlc-sea")?.tlc?.invariants).not.toContain("invP05_SupplyClosureNoPowerset")
    expect(F2_CHECKS.find((c) => c.id === "f2-tlc-sea")?.tlc?.invariants).toContain("invP05_SupplyClosureNoPowerset")
    expect(M3_CHECKS.filter((c) => c.expected === "violation" && c.kind === "tlc")).toHaveLength(14)
  })
})
