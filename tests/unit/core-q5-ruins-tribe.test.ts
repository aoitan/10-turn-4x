// M7c Q5 実験用三択部族プールフラグ（ruinsTribePoolEnabled）の検証:
// - 既定は false で全 5 プリセット共通。getRuinsRewardPool は false 時は従来の classic_ruins_cache 1件のみ。
// - true 時は凍結済み 5 種プールを返し、ruinsChoiceEnabled: true + ruinsCandidateCount: 3 で重複なし 3 候補を抽選・適用する。
import { describe, expect, it } from "vitest"
import { chooseRuinsReward, endPlayerTurn, stepUnit } from "../../src/core/engine.ts"
import { CLASSIC_RUINS_OPTION_ID, getRuinsRewardPool } from "../../src/core/ruins.ts"
import {
  DEFAULT_RULE_CONFIG,
  M3_RULE_CONFIG,
  M4A_RULE_CONFIG,
  M4B_RULE_CONFIG,
  M5A_RULE_CONFIG,
  M5C_RULE_CONFIG,
  M8_RULE_CONFIG,
  createRuleConfig,
} from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import { craftB, init7b, ok } from "./helpers/m4b-craft.ts"

describe("ruinsTribePoolEnabled 既定値と境界検証", () => {
  const legacyPresets: ReadonlyArray<readonly [string, RuleConfig]> = [
    ["M5C_RULE_CONFIG", M5C_RULE_CONFIG],
    ["M5A_RULE_CONFIG", M5A_RULE_CONFIG],
    ["M4B_RULE_CONFIG", M4B_RULE_CONFIG],
    ["M4A_RULE_CONFIG", M4A_RULE_CONFIG],
    ["M3_RULE_CONFIG", M3_RULE_CONFIG],
  ]
  for (const [name, config] of legacyPresets) {
    it(`${name} は ruinsTribePoolEnabled が false`, () => {
      expect(config.ruinsTribePoolEnabled).toBe(false)
    })
  }
  it("M8_RULE_CONFIG（DEFAULT_RULE_CONFIG）は ruinsTribePoolEnabled が true", () => {
    expect(M8_RULE_CONFIG.ruinsTribePoolEnabled).toBe(true)
    expect(DEFAULT_RULE_CONFIG.ruinsTribePoolEnabled).toBe(true)
  })

  it("undefined は省略扱いで DEFAULT_RULE_CONFIG を継承し、不正値は常に RangeError", () => {
    expect(createRuleConfig({ ruinsTribePoolEnabled: undefined }).ruinsTribePoolEnabled).toBe(DEFAULT_RULE_CONFIG.ruinsTribePoolEnabled)
    expect(createRuleConfig({ ruinsTribePoolEnabled: true }).ruinsTribePoolEnabled).toBe(true)
    expect(createRuleConfig({ ruinsTribePoolEnabled: false }).ruinsTribePoolEnabled).toBe(false)
    const brokenToString = { toString: null, valueOf: null }
    for (const bad of [null, 0, 1, "yes", {}, [], 1n, Symbol("flag"), Object.create(null), brokenToString]) {
      expect(() => createRuleConfig({ ruinsTribePoolEnabled: bad } as unknown as Partial<RuleConfig>)).toThrow(RangeError)
    }
  })
})

describe("getRuinsRewardPool と三択抽選（ruinsTribePoolEnabled）", () => {
  it("false（または未指定）では従来の classic_ruins_cache 1 件のみ返す", () => {
    const p1 = getRuinsRewardPool(M5C_RULE_CONFIG)
    const p2 = getRuinsRewardPool({ ruinsExploreTreasury: 4, ruinsExploreScience: 4 })
    expect(p1).toHaveLength(1)
    expect(p1[0]?.id).toBe(CLASSIC_RUINS_OPTION_ID)
    expect(p2).toHaveLength(1)
    expect(p2[0]?.id).toBe(CLASSIC_RUINS_OPTION_ID)
  })

  it("true では凍結済みの 5 種（部族報酬プール）を返す", () => {
    const pool = getRuinsRewardPool(createRuleConfig({ ruinsTribePoolEnabled: true }))
    expect(Object.isFrozen(pool)).toBe(true)
    expect(pool.map((o) => o.id)).toEqual([
      "tribe_merchant",
      "tribe_scholars",
      "tribe_vanguard",
      "tribe_balanced",
      "tribe_expedition",
    ])
    for (const opt of pool) expect(Object.isFrozen(opt)).toBe(true)
  })

  it("ruinsChoiceEnabled=true, ruinsCandidateCount=3, ruinsTribePoolEnabled=true で重複なし 3 候補が抽選・決定論再現・適用される", () => {
    const run = (seed: number) => {
      const base = init7b({
        ruinsChoiceEnabled: true,
        ruinsCandidateCount: 3,
        ruinsTribePoolEnabled: true,
        rngSeed: seed,
        techEnabled: false,
      })
      const ruinsTile = base.board.graph.tileIds.find((t) => base.tiles[t]?.feature === "Ruins" && base.tiles[t]?.owner === null)!
      const adj = base.board.graph.neighbors(ruinsTile).find((n) => base.board.graph.isPassableFor(n, base.config, false))!
      const s = craftB(base, { units: { A0: { pos: adj, hp: 1 } } })
      const moved = ok(stepUnit(s, "A0", ruinsTile)).state
      return ok(endPlayerTurn(moved)).state
    }
    const offered1 = run(12345)
    const offered2 = run(12345)
    expect(offered1.phase).toBe("RuinsRewardChoice")
    const candidates = offered1.pendingRuinsChoices[0]?.candidates ?? []
    expect(candidates).toHaveLength(3)
    expect(new Set(candidates.map((c) => c.id)).size).toBe(3)
    expect(candidates.map((c) => c.id)).toEqual(offered2.pendingRuinsChoices[0]?.candidates.map((c) => c.id))

    const idx = candidates.findIndex((c) => c.id === candidates[0]?.id)
    const picked = candidates[idx]!
    const prevTreasury = offered1.treasury.A
    const prevScience = offered1.science.A
    const prevHp = offered1.units.A0.hp
    const after = ok(chooseRuinsReward(offered1, idx)).state
    expect(after.treasury.A).toBeGreaterThanOrEqual(prevTreasury + (picked.effects.treasury ?? 0))
    expect(after.science.A).toBeGreaterThanOrEqual(prevScience + (picked.effects.science ?? 0))
    if ((picked.effects.heal ?? 0) > 0) {
      expect(after.units.A0.hp).toBeGreaterThan(prevHp)
    }
  })
})
