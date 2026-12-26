// package.json の「全部」を名乗る検証コマンドに、モデルの入れ忘れがないことを確かめる。
import { readFileSync, readdirSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { QUINT_SUITES, runSuites, selectSuites } from "../../scripts/run-all-quint-suites.mjs"

const ROOT = new URL("../../", import.meta.url)
const { scripts } = JSON.parse(readFileSync(new URL("package.json", ROOT), "utf8")) as { scripts: Record<string, string> }
const commandsOf = (name: string): string[] => (scripts[name] ?? "").split(" && ")
const named = (pattern: RegExp): string[] => Object.keys(scripts).filter((name) => pattern.test(name)).map((name) => `npm run ${name}`)

describe("検証コマンドの網羅", () => {
  it("quint:check は formal:typecheck・formal:test・formal:simulate の全モデルを含む", () => {
    expect(commandsOf("quint:check").sort()).toEqual(named(/^formal:(typecheck|test|simulate)(:|$)/).sort())
  })

  it("pretest は全モデルの MBT トレースを生成する", () => {
    expect(commandsOf("pretest")).toEqual(expect.arrayContaining(named(/^mbt:(\w+:)?traces$/)))
  })

  it("quint:verify:all は scripts/ の全スイートを実行する", () => {
    expect(scripts["quint:verify:all"]).toBe("node scripts/run-all-quint-suites.mjs")
    const files = readdirSync(new URL("scripts/", ROOT)).filter((name) => /^run-.+-quint-suite\.mjs$/.test(name))
    expect(Object.values(QUINT_SUITES).sort()).toEqual(files.sort())
  })

  it("スイートは名前で絞れ、不明な名前は拒否する", () => {
    expect(selectSuites([])).toEqual(Object.keys(QUINT_SUITES))
    expect(selectSuites(["f9"])).toEqual(["f9"])
    expect(selectSuites(["f10"])).toEqual(["f10"])
    expect(selectSuites(["f11"])).toEqual(["f11"])
    expect(() => selectSuites(["f99"])).toThrow(RangeError)
  })

  it("途中のスイートが不合格・異常終了でも残りを続け、結果を残す", () => {
    const codes: (number | null)[] = [0, 1, null, 0]
    const results = runSuites(["m3", "m4a", "m8a", "f9"], () => codes.shift() ?? null)
    expect(results.map((r) => [r.name, r.ok])).toEqual([["m3", true], ["m4a", false], ["m8a", false], ["f9", true]])
  })
})
