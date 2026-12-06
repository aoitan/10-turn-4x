// M8a-2 F8 の定数・盤面・インスタンス定義（tests/mbt/f8-model.ts）が
// formal/f8_round_end_balance.qnt・formal/witnesses/f8_witnesses.qnt・src/core/ruleset.ts・src/core/ruins.ts と一致することを確かめる。
import { describe, expect, it } from "vitest"
import { M8_RULE_CONFIG } from "../../src/core/ruleset.ts"
import { getRuinsRewardPool } from "../../src/core/ruins.ts"
import {
  F8_INSTANCES as CHECKER_INSTANCES,
  TRIBE_POOL as CHECKER_TRIBE_POOL,
} from "../../scripts/f8-witness-checker.mjs"
import { readSource } from "./f4-model.ts"
import {
  BOARD_F8_ECON,
  BOARD_F8_FALL,
  F8_ATK,
  F8_BOARD,
  F8_INSTANCES,
  F8_MODEL_CONFIG,
  F8_MOVE_LIMIT,
  F8_PHASES,
  F8_TRIBE_POOL,
  f8BoardOf,
  f8MachineParamsOf,
  f8RuleConfig,
} from "./f8-model.ts"

const F8 = readSource("formal/f8_round_end_balance.qnt")

describe("F8 の定数・盤面・プールの照合", () => {
  it("f8CombatAndMoveConstantsTest: F8_ATK = 3, F8_MOVE_LIMIT = 3 がソースと M8_RULE_CONFIG に一致する", () => {
    expect(F8).toMatch(/pure val F8_ATK = 3/)
    expect(F8).toMatch(/pure val F8_MOVE_LIMIT = 3/)
    expect(F8_ATK).toBe(M8_RULE_CONFIG.attackPower)
    expect(F8_MOVE_LIMIT).toBe(M8_RULE_CONFIG.moveLimit)
    expect(F8_MODEL_CONFIG.attackPower).toBe(3)
    expect(F8_MODEL_CONFIG.moveLimit).toBe(3)
  })

  it("f8ConfigSourceTest: M8_RULE_CONFIG 固有値（資源科学0・追加研究6→2/1・ラウンド末勝利・ロックイン・還元・占領除外・部族三択）が一致する", () => {
    expect(M8_RULE_CONFIG.roundEndVictory).toBe(true)
    expect(M8_RULE_CONFIG.roundEndCapitalFall).toBe(false)
    expect(M8_RULE_CONFIG.roundEndEconomicLockIn).toBe(true)
    expect(M8_RULE_CONFIG.roundEndRefundScienceVp).toBe(true)
    expect(M8_RULE_CONFIG.economicExcludeCapturedTiles).toBe(true)
    expect(M8_RULE_CONFIG.ruinsTribePoolEnabled).toBe(true)
    expect(M8_RULE_CONFIG.ruinsCandidateCount).toBe(3)
    expect(M8_RULE_CONFIG.resourceFirstArrivalScience).toBe(0)
    expect(M8_RULE_CONFIG.resourceScienceConnected).toBe(0)
    expect(M8_RULE_CONFIG.resourceScienceEnclave).toBe(0)
    expect(M8_RULE_CONFIG.additionalResearchCost).toBe(6)
    expect(M8_RULE_CONFIG.additionalResearchSuccessScience).toBe(2)
    expect(M8_RULE_CONFIG.additionalResearchFumbleScience).toBe(1)
    expect(f8RuleConfig(2).maxTurns).toBe(2)
    expect(F8_MODEL_CONFIG.fogEnabled).toBe(false)
  })

  it("f8TribePoolSourceTest: 5種部族報酬プールがソース・getRuinsRewardPool(M8_RULE_CONFIG)・独立チェッカーと一致する", () => {
    const pool = getRuinsRewardPool(M8_RULE_CONFIG).map((o) => ({
      id: o.id,
      treasury: o.effects.treasury ?? 0,
      science: o.effects.science ?? 0,
      heal: o.effects.heal ?? 0,
    }))
    expect(pool).toEqual([...F8_TRIBE_POOL])
    expect([...CHECKER_TRIBE_POOL]).toEqual([...F8_TRIBE_POOL])
    for (const opt of F8_TRIBE_POOL) {
      expect(F8).toContain(`id: "${opt.id}", treasury: ${opt.treasury}, science: ${opt.science}, heal: ${opt.heal}`)
    }
  })

  it("f8PhaseAndBoardsSourceTest: F8Phase 宣言と BOARD_F8_ECON / BOARD_F8_FALL がソースと一致する", () => {
    expect(/type F8Phase = (\w+) \| (\w+) \| (\w+)/.exec(F8)?.slice(1)).toEqual([...F8_PHASES])
    for (const [name, board] of [["BOARD_F8_ECON", BOARD_F8_ECON], ["BOARD_F8_FALL", BOARD_F8_FALL]] as const) {
      const m = new RegExp(`pure val ${name}: F5Board = \\{(.*?)\\n  \\}`, "s").exec(F8)
      expect(m, name).not.toBeNull()
      const body = (m?.[1] ?? "").replace(/\s+/g, " ")
      const territory = Object.fromEntries([...body.matchAll(/(\d+) -> (None|Some\("(\w)"\))/g)].map((x) => [Number(x[1]), x[3] ?? null]))
      const placement = Object.fromEntries([...body.matchAll(/"(\w\d)" -> (\d+)/g)].map((x) => [x[1], Number(x[2])]))
      expect(Object.fromEntries([...board.initialOwners])).toEqual(territory)
      expect({ ...board.initialUnits }).toEqual(placement)
      expect(board.graph).toBe(F8_BOARD.graph)
      expect(board.capitals).toEqual(F8_BOARD.capitals)
    }
    expect(f8BoardOf("BOARD_2X6_F5")).toBe(F8_BOARD)
  })

  it.each(Object.entries(F8_INSTANCES))("f8InstanceSourceTest: %s の f8_machine パラメータがソース・独立チェッカーと一致する", (name, inst) => {
    const params = f8MachineParamsOf(readSource(inst.source), name)
    expect(params["BOARD"]).toBe(inst.board)
    expect(Number(params["MAX_TURNS"])).toBe(inst.maxTurns)
    expect(params["ALLOW_CRIT"]).toBe(String(inst.allowCrit))
    expect(params["ALLOW_FUMBLE"]).toBe(String(inst.allowFumble))
    expect(params["ROUND_END_VICTORY"]).toBe("true")
    expect(params["ROUND_END_ECONOMIC_LOCK_IN"]).toBe("true")
    expect(params["ROUND_END_REFUND_SCIENCE_VP"]).toBe("true")
    expect(params["ECONOMIC_EXCLUDE_CAPTURED_TILES"]).toBe("true")
    const c = (CHECKER_INSTANCES as Record<string, { board: string; maxTurns: number; allowCrit: boolean; allowFumble: boolean }>)[name]
    expect(c).toBeDefined()
    expect(c?.board).toBe(inst.board)
    expect(c?.maxTurns).toBe(inst.maxTurns)
    expect(c?.allowCrit).toBe(inst.allowCrit)
    expect(c?.allowFumble).toBe(inst.allowFumble)
  })
})
