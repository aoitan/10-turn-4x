// docs/spec/current-rules.md の数値一覧と島の版が、実装の現行値と一致することを確かめる。
// 失敗したら、ルール変更に合わせて文書の本文と表を見直す。
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { CORE_ISLAND_MANIFESTS, ISLAND_IDS } from "../../src/core/islands/index.ts"
import { DEFAULT_RULE_CONFIG } from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"

const doc = readFileSync(new URL("../../docs/spec/current-rules.md", import.meta.url), "utf8")
const rows = doc
  .split("\n")
  .filter((line) => line.startsWith("|"))
  .map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim()))

/** 数値一覧の行: 項目・`設定キー`・基準・島2・島3。 */
const valueRows = rows.filter((r) => r.length === 5 && /^`\w+`$/.test(r[1])).map((r) => ({ key: r[1].slice(1, -1), values: r.slice(2) }))
/** 版の行: `島 ID`・`Ruleset`・`Scenario`。 */
const revisionRows = rows.filter((r) => r.length === 3 && r.every((c) => /^`\w+`$/.test(c))).map((r) => r.map((c) => c.slice(1, -1)))

const show = (config: RuleConfig, key: string): string => {
  const value = (config as unknown as Record<string, unknown>)[key]
  return Array.isArray(value) ? value.join(", ") : String(value)
}

/** ルールの数値ではない、または現行ルールで使わない設定。 */
const NOT_LISTED = ["offBoardTileId", "rngSeed", "resourceFirstArrivalScience", "resourceScienceConnected", "resourceScienceEnclave", "ruinsExploreTreasury", "ruinsExploreScience"]

describe("docs/spec/current-rules.md", () => {
  it("数値一覧が基準・島2・島3の設定と一致する", () => {
    const configs = [DEFAULT_RULE_CONFIG, CORE_ISLAND_MANIFESTS.ferro_cogs.ruleset.baseConfig, CORE_ISLAND_MANIFESTS.spore_veins.ruleset.baseConfig]
    const expected = valueRows.map(({ key }) => {
      const [base, ...islands] = configs.map((c) => show(c, key))
      return { key, values: [base, ...islands.map((v) => (v === base ? "—" : v))] }
    })
    expect(valueRows).toEqual(expected)
  })

  it("数値の設定をもれなく載せている", () => {
    const numeric = Object.entries(DEFAULT_RULE_CONFIG)
      .filter(([, v]) => typeof v === "number" || Array.isArray(v))
      .map(([k]) => k)
      .filter((k) => !NOT_LISTED.includes(k))
    expect(valueRows.map((r) => r.key).sort()).toEqual(numeric.sort())
  })

  it("古典地中海と島1の設定が基準ルールと同じ", () => {
    for (const id of ["classic_mediterranean", "astral_sanctuary"] as const) {
      expect(CORE_ISLAND_MANIFESTS[id].ruleset.baseConfig).toEqual(DEFAULT_RULE_CONFIG)
    }
  })

  it("説明している島の定義の版が現行と一致する", () => {
    expect(revisionRows).toEqual(ISLAND_IDS.map((id) => [id, CORE_ISLAND_MANIFESTS[id].ruleset.revision, CORE_ISLAND_MANIFESTS[id].scenario.revision]))
  })
})
