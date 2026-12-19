import { chmodSync, existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { ROOT } from "../../scripts/formal-checks.mjs"
import { apalacheServerJavaArgs, realJvmDeps, runWithSessionTmp, sessionTmpEnv } from "../../scripts/formal-jvm.mjs"

// M4a-A01-S06: apalache-mc は mktemp -d -t SANYXXXXXXXXXX で java.io.tmpdir を作り、終了後も消さない。macOS の mktemp は -t のとき
// TMPDIR を渡しても OS の一時領域（confstr の利用者用一時ディレクトリ）に作る（本作業の実測）。そこでランナーは apalache-mc を経由せず、
// 同じ JVM 引数で java を直接起動して java.io.tmpdir にセッション管理下のディレクトリを渡し、JVM の停止確認後に成功・失敗を問わず削除する。

const sanyIn = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir).filter((n) => n.startsWith("SANY")) : [])

/** 偽の java。互換性の確認には失敗で答え、本体の起動では java.io.tmpdir を出してそこに SANY… を作り、準備完了の行を出す。 */
function fakeJavaDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "fix1a-fake-java-"))
  const java = join(dir, "java")
  writeFileSync(java, [
    "#!/usr/bin/env bash",
    "trap 'exit 143' TERM",
    "if [ \"${1:-}\" = \"--sun-misc-unsafe-memory-access=allow\" ]; then exit 1; fi",
    "for a in \"$@\"; do case \"$a\" in -Djava.io.tmpdir=*) t=\"${a#-Djava.io.tmpdir=}\"; echo \"tmpdir=$t\"; mkdir \"$t/SANYfake\";; esac; done",
    "echo \"args=$*\"",
    "echo 'The Apalache server is running on port 8822. Press Ctrl-C to stop.'",
    // exec で sleep に入れ替わる瞬間の SIGTERM は失われるので、trap を持つ bash のまま待つ
    "while :; do sleep 0.1; done",
    "",
  ].join("\n"))
  chmodSync(java, 0o755)
  return dir
}

describe("formal-jvm: Apalache の一時ディレクトリ（M4a-A01-S06）", () => {
  it("sessionTmpEnvTest: TMPDIR だけをセッションの一時ディレクトリに置き換え、元の env は変えない", () => {
    const env = { PATH: "/bin", TMPDIR: "/var/os-tmp", JVM_ARGS: "-Xmx8G" }
    const next = sessionTmpEnv(env, "/repo/.tmp-x/os-tmp")
    expect(next).toEqual({ PATH: "/bin", TMPDIR: "/repo/.tmp-x/os-tmp", JVM_ARGS: "-Xmx8G" })
    expect(env.TMPDIR).toBe("/var/os-tmp")
  })

  it("serverJavaArgsTest: apalache-mc と同じ JVM 引数（既定ヒープ・G1・互換オプション）に、java.io.tmpdir だけをセッションの一時ディレクトリにする", () => {
    const g1 = ["-XX:+UseG1GC", "-XX:G1PeriodicGCInterval=600000", "-XX:+G1PeriodicGCInvokesConcurrent"]
    expect(apalacheServerJavaArgs({ jar: "/a.jar", jvmArgs: "-Xmx8G", compat: false, tmpDir: "/s/os-tmp", port: 8822 }))
      .toEqual(["-Xmx8G", ...g1, "-Djava.io.tmpdir=/s/os-tmp", "-jar", "/a.jar", "server", "--port=8822"])
    expect(apalacheServerJavaArgs({ jar: "/a.jar", jvmArgs: "", compat: true, tmpDir: "/s/os-tmp", port: 8822 }))
      .toEqual(["--sun-misc-unsafe-memory-access=allow", "-Xmx4096m", ...g1, "-Djava.io.tmpdir=/s/os-tmp", "-jar", "/a.jar", "server", "--port=8822"])
  })

  it("cleanupOnSuccessTest: セッションの一時ディレクトリの中身は、成功して戻った後に親ディレクトリごと残らない", async () => {
    const parent = mkdtempSync(join(tmpdir(), "fix1a-parent-"))
    let made = ""
    try {
      const value = await runWithSessionTmp({ parent, prefix: ".tmp-test-", env: process.env, stopLeftovers: () => {} }, async ({ tmp, osTmp, env }) => {
        expect(osTmp.startsWith(tmp)).toBe(true)
        expect(env.TMPDIR).toBe(osTmp)
        made = mkdtempSync(join(osTmp, "SANY"))
        expect(existsSync(made)).toBe(true)
        return 7
      })
      expect(value).toBe(7)
      expect(existsSync(made)).toBe(false)
      expect(readdirSync(parent)).toEqual([])
    } finally {
      rmSync(parent, { recursive: true, force: true })
    }
  })

  it("cleanupOnFailureTest: 途中で失敗しても、残った JVM を止める処理を呼んでから一時ディレクトリを消し、例外はそのまま投げる", async () => {
    const parent = mkdtempSync(join(tmpdir(), "fix1a-parent-"))
    const order: string[] = []
    let seen = ""
    try {
      await expect(runWithSessionTmp({
        parent, prefix: ".tmp-test-", env: process.env,
        stopLeftovers: () => { order.push(`stop:${existsSync(seen)}`) },
      }, async ({ osTmp }) => {
        seen = osTmp
        writeFileSync(join(osTmp, "x"), "")
        throw new Error("失敗")
      })).rejects.toThrow("失敗")
      order.push(`after:${existsSync(seen)}`)
      expect(order).toEqual(["stop:true", "after:false"])
      expect(readdirSync(parent)).toEqual([])
    } finally {
      rmSync(parent, { recursive: true, force: true })
    }
  })

  it("apalacheServerUsesSessionTmpTest: 実プロセス用の依存で起動した Apalache サーバーの java.io.tmpdir はセッション管理下で、停止・削除後に OS の TMPDIR へ SANY を残さない", async () => {
    const fake = fakeJavaDir()
    const osBefore = sanyIn(tmpdir())
    let javaTmp = ""
    try {
      await runWithSessionTmp({ parent: fake, prefix: ".tmp-test-", env: process.env, stopLeftovers: () => {} }, async ({ osTmp, env }) => {
        const deps = realJvmDeps({ root: ROOT, quint: "quint", java: join(fake, "java"), apalacheJar: "/none/apalache.jar", apalacheTmp: osTmp, env: { ...env, JVM_ARGS: "-Xmx8G" }, timeoutMs: 10_000 })
        const server = await deps.startServer()
        const out = server.output?.() ?? ""
        javaTmp = /tmpdir=(\S+)/.exec(out)?.[1] ?? ""
        expect(javaTmp).toBe(osTmp)
        expect(out).toContain("-Xmx8G")
        expect(out).toContain("-jar /none/apalache.jar server --port=8822")
        expect(sanyIn(osTmp)).toEqual(["SANYfake"])
        const stopped = await deps.stopServer(server)
        expect(stopped.code === 143 || stopped.signal === "SIGTERM").toBe(true)
      })
      expect(javaTmp).not.toBe("")
      expect(existsSync(javaTmp)).toBe(false)
      expect(sanyIn(tmpdir()).filter((n) => !osBefore.includes(n))).toEqual([])
    } finally {
      rmSync(fake, { recursive: true, force: true })
    }
  }, 15_000)
})
