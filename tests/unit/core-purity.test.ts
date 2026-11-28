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

  it("M3 の新モジュール supply.ts・economy.ts も走査対象に含まれる", () => {
    expect(files).toEqual(expect.arrayContaining(["supply.ts", "economy.ts", "victory.ts", "resolver.ts"]))
  })

  for (const file of files) {
    it(`noForbiddenApiTest: ${file} は DOM・IO・時刻・乱数・web に依存しない`, () => {
      const code = stripComments(readFileSync(new URL(file, CORE_DIR), "utf8"))
      const hits = FORBIDDEN.filter(([, pattern]) => pattern.test(code)).map(([name]) => name)
      expect(hits).toEqual([])
    })
  }
})
