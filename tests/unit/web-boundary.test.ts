// src/web の依存境界と M2 の範囲を、ソースの走査で確かめる（T04 厳守ルール1・2）。
// src/core から src/web への依存ゼロは core-purity.test.ts が見ている。
import { readdirSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const WEB_DIR = new URL("../../src/web/", import.meta.url)
const stripComments = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
const read = (name: string): string => stripComments(readFileSync(new URL(name, WEB_DIR), "utf8"))
const files = readdirSync(WEB_DIR).filter((name) => name.endsWith(".ts"))

/** DOM に触れてよいのは main.ts だけ。 */
const PURE_FILES = files.filter((name) => name !== "main.ts")

const DOM_API: readonly [string, RegExp][] = [
  ["document", /\bdocument\b/],
  ["window", /\bwindow\b/],
  ["navigator", /\bnavigator\b/],
  ["HTMLElement", /\bHTML\w*Element\b/],
  ["localStorage", /\blocalStorage\b/],
  ["addEventListener", /\baddEventListener\b/],
]

const NON_DETERMINISTIC: readonly [string, RegExp][] = [
  ["Date.now / new Date", /\bDate\.now\b|\bnew\s+Date\b/],
  ["Math.random", /\bMath\.random\b/],
]

// 範囲外（BGM・SE・M3 以降）が混ざっていないこと。
const OUT_OF_SCOPE: readonly [string, RegExp][] = [
  ["音（BGM・SE）", /\bAudioContext\b|\bnew\s+Audio\b|<audio|\.mp3|\.wav|\.ogg|speechSynthesis/],
  ["霧", /\bfog\b|fogOfWar/i],
  ["補給・接続", /\bsupply\b|connected(?:Territory)?\b|exclave/i],
  ["施設・徴兵・研究・技術伝播", /\bfacility\b|\bconscript|\bresearch\b|techSpread/i],
  ["VP", /\bvictoryPoints?\b|\bVP\b/],
  ["先着・安定生産", /firstArrival|stableProduction|firstComeBonus/i],
  ["AI", /\bAiPlayer\b|\bcomputerPlayer\b|\bminimax\b/i],
]

describe("src/web の境界", () => {
  it("webFilesExistTest: 想定する5ファイルがある", () => {
    expect([...files].sort()).toEqual(
      ["board.ts", "controller.ts", "main.ts", "messages.ts", "plot-input.ts"].sort(),
    )
  })

  for (const file of PURE_FILES) {
    it(`pureFileTest: ${file} は DOM・時刻・乱数に依存しない`, () => {
      const code = read(file)
      const hits = [...DOM_API, ...NON_DETERMINISTIC].filter(([, pattern]) => pattern.test(code)).map(([name]) => name)
      expect(hits).toEqual([])
    })
  }

  for (const file of files) {
    it(`coreImportTest: ${file} は src/core の公開 API だけを import し、テストや形式モデルは import しない`, () => {
      const imports = [...read(file).matchAll(/from\s+["']([^"']+)["']/g)].map((match) => match[1] ?? "")
      for (const path of imports) {
        const isRelative = path.startsWith(".")
        expect(isRelative, `${file} が外部パッケージ ${path} を import している`).toBe(true)
        expect(path).not.toMatch(/tests\/|formal\/|scripts\//)
        if (path.includes("core/")) expect(path).toMatch(/^\.\.\/core\/[a-z-]+\.ts$/)
      }
    })

    it(`outOfScopeTest: ${file} に BGM・SE・M3 以降の機能は含まれない`, () => {
      const code = read(file)
      const hits = OUT_OF_SCOPE.filter(([, pattern]) => pattern.test(code)).map(([name]) => name)
      expect(hits).toEqual([])
    })
  }

  it("coreIndependenceTest: src/core のどのファイルも src/web を import しない", () => {
    const coreDir = new URL("../../src/core/", import.meta.url)
    for (const name of readdirSync(coreDir).filter((file) => file.endsWith(".ts"))) {
      const code = stripComments(readFileSync(new URL(name, coreDir), "utf8"))
      expect(code, `${name} が src/web を import している`).not.toMatch(/from\s+["'][^"']*\/web\//)
    }
  })
})
