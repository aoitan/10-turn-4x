// src/core/ の純粋性（UI・IO・非決定性の排除）を、ソースの走査で確かめる。
import { readdirSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const CORE_DIR = new URL("../../src/core/", import.meta.url)

const FORBIDDEN: readonly [name: string, pattern: RegExp][] = [
  ["DOM: window", /\bwindow\b/],
  ["DOM: document", /\bdocument\b/],
  ["DOM: HTMLElement", /\bHTML\w*Element\b/],
  ["Node IO: fs", /from\s+["'](?:node:)?fs(?:\/promises)?["']/],
  ["Node IO: path/os/child_process", /from\s+["'](?:node:)?(?:path|os|child_process|process)["']/],
  ["時刻: Date.now / new Date", /\bDate\.now\b|\bnew\s+Date\b/],
  ["乱数: Math.random", /\bMath\.random\b/],
  ["乱数: crypto", /\bcrypto\./],
  ["src/web からの import", /from\s+["'][^"']*\/web\//],
  ["console 出力", /\bconsole\./],
]

const stripComments = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")

describe("src/core の純粋性", () => {
  const files = readdirSync(CORE_DIR).filter((name) => name.endsWith(".ts"))

  it("coreFilesExistTest: src/core に実装ファイルが存在する", () => {
    expect(files.length).toBeGreaterThan(0)
  })

  it("M3 の新モジュール supply.ts・economy.ts と M4a の rng.ts も走査対象に含まれる", () => {
    expect(files).toEqual(expect.arrayContaining(["rng.ts", "supply.ts", "economy.ts", "victory.ts", "resolver.ts"]))
  })

  it("M4b の技術・長距離・追加研究に関わるモジュールも走査対象に含まれ、決定論 PRNG（rng.ts）以外に乱数源がない", () => {
    expect(files).toEqual(expect.arrayContaining(["engine.ts", "events.ts", "ruleset.ts", "validation.ts", "resolver.ts", "rng.ts"]))
    const randomUsers = files.filter((file) => /\bMath\.random\b|\bcrypto\./.test(stripComments(readFileSync(new URL(file, CORE_DIR), "utf8"))))
    expect(randomUsers).toEqual([])
    const resolver = stripComments(readFileSync(new URL("resolver.ts", CORE_DIR), "utf8"))
    expect(resolver).toMatch(/rollPercent/)
  })

  it("M5a の観測モジュール observation.ts も走査対象に含まれ、全禁止 API がゼロ（乱数・時刻・DOM・IO・web 依存なし）", () => {
    expect(files).toContain("observation.ts")
    const code = stripComments(readFileSync(new URL("observation.ts", CORE_DIR), "utf8"))
    const hits = FORBIDDEN.filter(([, pattern]) => pattern.test(code)).map(([name]) => name)
    expect(hits).toEqual([])
  })

  it("M5b の AI モジュール ai.ts・ai-runner.ts も走査対象に含まれ、全禁止 API がゼロ（乱数・時刻・DOM・IO・web 依存なし）", () => {
    expect(files).toEqual(expect.arrayContaining(["ai.ts", "ai-runner.ts"]))
    for (const file of ["ai.ts", "ai-runner.ts"]) {
      const code = stripComments(readFileSync(new URL(file, CORE_DIR), "utf8"))
      const hits = FORBIDDEN.filter(([, pattern]) => pattern.test(code)).map(([name]) => `${file}: ${name}`)
      expect(hits).toEqual([])
    }
  })

  it("M5b の ai.ts は EngineState・MapGraph を参照せず、validation.ts・resolver.ts・map-graph.ts を import しない（非チート）", () => {
    const code = stripComments(readFileSync(new URL("ai.ts", CORE_DIR), "utf8"))
    expect(code).not.toMatch(/\bEngineState\b/)
    expect(code).not.toMatch(/\bMapGraph\b/)
    const imports = [...code.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1])
    expect(imports.filter((path) => /validation|resolver|map-graph|engine|ai-runner/.test(path))).toEqual([])
  })

  it("ruinsPurityTest: M5c の遺跡報酬モジュール ruins.ts も走査対象に含まれ、全禁止 API がゼロで、乱数は rng.ts の Mulberry32 だけ・状態本体や検証器・解決器・エンジンに依存しない", () => {
    expect(files).toContain("ruins.ts")
    const code = stripComments(readFileSync(new URL("ruins.ts", CORE_DIR), "utf8"))
    const hits = FORBIDDEN.filter(([, pattern]) => pattern.test(code)).map(([name]) => name)
    expect(hits).toEqual([])
    const imports = [...code.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]).sort()
    expect(imports).toEqual(["./rng.ts", "./ruleset.ts", "./types.ts"])
    expect(code).toMatch(/\bnextRngUint32\b/)
    expect(code).not.toMatch(/\bEngineState\b/)
  })

  it("aiRuinsNoCheatTest: M5c の ai.ts は真状態の選択待ちキュー・乱数状態・抽選を参照せず、観測の pendingRuinsChoice だけで遺跡報酬を選ぶ", () => {
    const code = stripComments(readFileSync(new URL("ai.ts", CORE_DIR), "utf8"))
    expect(code).not.toMatch(/\bpendingRuinsChoices\b/)
    expect(code).not.toMatch(/\brngState\b/)
    expect(code).not.toMatch(/\bdrawRuinsCandidates\b|\bgetRuinsRewardPool\b/)
    expect(code).toMatch(/observation\.pendingRuinsChoice\b|obs\.pendingRuinsChoice\b/)
    const imports = [...code.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1])
    expect(imports.filter((path) => /ruins|rng/.test(path))).toEqual([])
  })

  it("src/core 全体で Math.random・DOM・IO・時刻・src/web 依存がゼロ（rng.ts は決定論 PRNG のみ）", () => {
    const hits = files.flatMap((file) => {
      const code = stripComments(readFileSync(new URL(file, CORE_DIR), "utf8"))
      return FORBIDDEN.filter(([, pattern]) => pattern.test(code)).map(([name]) => `${file}: ${name}`)
    })
    expect(hits).toEqual([])
  })

  it("rng.ts は外部モジュールを import せず、乱数源は自前の Mulberry32 だけ", () => {
    const code = stripComments(readFileSync(new URL("rng.ts", CORE_DIR), "utf8"))
    expect(code).not.toMatch(/\bimport\b/)
    expect(code).toMatch(/Math\.imul/)
  })

  for (const file of files) {
    it(`noForbiddenApiTest: ${file} は DOM・IO・時刻・乱数・web に依存しない`, () => {
      const code = stripComments(readFileSync(new URL(file, CORE_DIR), "utf8"))
      const hits = FORBIDDEN.filter(([, pattern]) => pattern.test(code)).map(([name]) => name)
      expect(hits).toEqual([])
    })
  }
})
