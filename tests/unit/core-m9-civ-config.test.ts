// M9: 勢力別 opt-in 割引設定（playerEconomicTreasuryDiscount / playerMedievalCostDiscount）と検証ロジック・AI 参照の単体テスト。
import { describe, expect, it } from "vitest"
import {
  buildAiDecisionContext,
  createInitialState,
  endPlayerTurn,
  getEconomicVictoryTreasury,
  getTechCost,
  rankAiCandidates,
  scoreRuinsRewardOption,
  unlockTech,
} from "../../src/core/engine.ts"
import { getRuinsRewardPool } from "../../src/core/ruins.ts"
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
import type { EngineState } from "../../src/core/engine.ts"
import { craftB, ok } from "./helpers/m4b-craft.ts"

const PRESETS = {
  M3: M3_RULE_CONFIG,
  M4A: M4A_RULE_CONFIG,
  M4B: M4B_RULE_CONFIG,
  M5A: M5A_RULE_CONFIG,
  M5C: M5C_RULE_CONFIG,
  M8: M8_RULE_CONFIG,
} as const

describe("M9 勢力別割引 RuleConfig 境界・プリセット後方互換", () => {
  it("presetsDefaultZeroFrozenTest: 全プリセットで両割引マップが { A: 0, B: 0 } かつ凍結済み", () => {
    for (const [name, config] of Object.entries(PRESETS)) {
      expect(config.playerEconomicTreasuryDiscount, name).toEqual({ A: 0, B: 0 })
      expect(config.playerMedievalCostDiscount, name).toEqual({ A: 0, B: 0 })
      expect(Object.isFrozen(config.playerEconomicTreasuryDiscount), name).toBe(true)
      expect(Object.isFrozen(config.playerMedievalCostDiscount), name).toBe(true)
    }
    expect(DEFAULT_RULE_CONFIG.playerEconomicTreasuryDiscount).toEqual({ A: 0, B: 0 })
  })

  it("createRuleConfigValidationTest: 省略継承・片側補完・不正値の RangeError 拒否", () => {
    const inherited = createRuleConfig({
      playerEconomicTreasuryDiscount: undefined,
      playerMedievalCostDiscount: undefined,
    })
    expect(inherited.playerEconomicTreasuryDiscount).toEqual({ A: 0, B: 0 })
    expect(inherited.playerMedievalCostDiscount).toEqual({ A: 0, B: 0 })

    const partial = createRuleConfig({
      playerEconomicTreasuryDiscount: { A: 6 } as unknown as RuleConfig["playerEconomicTreasuryDiscount"],
      playerMedievalCostDiscount: { B: 4 } as unknown as RuleConfig["playerMedievalCostDiscount"],
    })
    expect(partial.playerEconomicTreasuryDiscount).toEqual({ A: 6, B: 0 })
    expect(partial.playerMedievalCostDiscount).toEqual({ A: 0, B: 4 })
    expect(Object.isFrozen(partial.playerEconomicTreasuryDiscount)).toBe(true)
    expect(Object.isFrozen(partial.playerMedievalCostDiscount)).toBe(true)

    for (const bad of [null, [], 1, "bad", { A: -1, B: 0 }, { A: 1.5, B: 0 }, { C: 1 }]) {
      expect(() =>
        createRuleConfig({ playerEconomicTreasuryDiscount: bad as unknown as RuleConfig["playerEconomicTreasuryDiscount"] }),
      ).toThrow(RangeError)
      expect(() =>
        createRuleConfig({ playerMedievalCostDiscount: bad as unknown as RuleConfig["playerMedievalCostDiscount"] }),
      ).toThrow(RangeError)
    }
  })

  it("costHelperClampZeroTest: getTechCost と getEconomicVictoryTreasury は割引を反映し下限 0 に丸める", () => {
    const config = createRuleConfig({
      medievalTechCost: 36,
      economicVictoryTreasury: 80,
      playerMedievalCostDiscount: { A: 4, B: 50 },
      playerEconomicTreasuryDiscount: { A: 6, B: 100 },
    })
    expect(getTechCost(config, "Medieval")).toBe(36)
    expect(getTechCost(config, "Medieval", "A")).toBe(32)
    expect(getTechCost(config, "Medieval", "B")).toBe(0)
    expect(getTechCost(config, "Combat", "A")).toBe(config.combatTechCost)
    expect(getEconomicVictoryTreasury(config, "A")).toBe(74)
    expect(getEconomicVictoryTreasury(config, "B")).toBe(0)
  })
})

describe("M9 勢力別割引のエンジン適用（中世解禁・同時還元・経済ロックイン）", () => {
  it("medievalDiscountAndRefundTest: A のみ割引後コスト 32 で解禁でき、同時達成 VP 還元も A=32・B=36 で計算される", () => {
    const config = createRuleConfig({
      ...M8_RULE_CONFIG,
      playerMedievalCostDiscount: { A: 4, B: 0 },
    })
    const base = createInitialState("grid6x6_hex", config)
    const preA = craftB(base, {
      techs: { A: ["Combat", "Domestic"], B: ["Combat", "Domestic"] },
      science: { A: 32, B: 36 },
      treasury: { A: 0, B: 0 },
    })
    const afterA = ok(unlockTech(preA, "Medieval"))
    expect(afterA.state.science.A).toBe(0)
    expect(afterA.events.find((e) => e.kind === "TechUnlocked")).toMatchObject({ cost: 32, newScience: 0 })

    // B は科学 32 では足りず（36 必要）、36 あれば同時解禁できる。
    const bTurnLow = craftB(ok(endPlayerTurn(afterA.state)).state, { science: { A: 0, B: 32 } })
    const bLowRes = unlockTech(bTurnLow, "Medieval")
    expect(bLowRes.ok).toBe(false)
    if (!bLowRes.ok) expect(bLowRes.reason).toBe("InsufficientScience")

    const bTurnOk = craftB(bTurnLow, { science: { A: 0, B: 36 } })
    const bUnlocked = ok(unlockTech(bTurnOk, "Medieval")).state
    expect(bUnlocked.science.B).toBe(0)

    // 安定生産ノイズを除くため全マス harvestedThisTurn=true、資金・接続を完全に対称に揃えて同時 VP 還元差 (A:+32 vs B:+36 = 4pt) を検証する。
    const harvestedTiles = Object.fromEntries(
      Object.entries(bUnlocked.tiles).map(([id, tile]) => [id, { ...tile, harvestedThisTurn: true }]),
    ) as EngineState["tiles"]
    const symmetric = {
      ...bUnlocked,
      tiles: harvestedTiles,
      treasury: { A: 0, B: 0 },
    }
    expect(ok(endPlayerTurn({ ...symmetric, science: { A: 4, B: 0 } })).state.winner).toBe("Draw")
    expect(ok(endPlayerTurn({ ...symmetric, science: { A: 3, B: 0 } })).state.winner).toBe("WinnerB")
    expect(ok(endPlayerTurn({ ...symmetric, science: { A: 5, B: 0 } })).state.winner).toBe("WinnerA")
  })

  it("economicDiscountAndLockInTest: A のみ割引後資金 74 でロックイン達成し、B は資金 74 で未達", () => {
    const config = createRuleConfig({
      ...M8_RULE_CONFIG,
      playerEconomicTreasuryDiscount: { A: 6, B: 0 },
    })
    const base = createInitialState("grid6x6_hex", config)
    const connectedA: number[] = []
    const queue = [base.board.capitals.A]
    const seen = new Set<number>(queue)
    while (queue.length > 0 && connectedA.length < 8) {
      const cur = queue.shift()!
      connectedA.push(cur)
      for (const next of base.board.graph.neighbors(cur)) {
        if (seen.has(next) || base.board.graph.getTerrain(next) !== "Land") continue
        seen.add(next)
        queue.push(next)
      }
    }
    const tiles = { ...base.tiles }
    const tileFirstOwner: Record<number, "A" | "B"> = { ...base.tileFirstOwner }
    for (const t of connectedA) {
      tiles[t] = { ...tiles[t], owner: "A" }
      tileFirstOwner[t] = "A"
    }
    const preEnd: EngineState = {
      ...base,
      tiles,
      tileFirstOwner,
      connectedTiles: { ...base.connectedTiles, A: connectedA },
      treasury: { A: 74, B: 0 },
    }
    const afterA = ok(endPlayerTurn(preEnd)).state
    expect(afterA.status).toBe("Playing")
    expect(afterA.roundEndLockedEconA).toBe(true)

    const finished = ok(endPlayerTurn(afterA)).state
    expect(finished.status).toBe("Finished")
    expect(finished.winner).toBe("WinnerA")
    expect(finished.victoryReason).toBe("EconomicVictory")

    // B に接続 8・資金 74 を持たせても（A は未達）、B は割引なし（80 必要）のため決着しない。
    const connectedB: number[] = []
    const qB = [base.board.capitals.B]
    const seenB = new Set<number>(qB)
    while (qB.length > 0 && connectedB.length < 8) {
      const cur = qB.shift()!
      connectedB.push(cur)
      for (const next of base.board.graph.neighbors(cur)) {
        if (seenB.has(next) || base.board.graph.getTerrain(next) !== "Land") continue
        seenB.add(next)
        qB.push(next)
      }
    }
    const bTiles = { ...base.tiles }
    const bFirst: Record<number, "A" | "B"> = { ...base.tileFirstOwner }
    for (const t of connectedB) {
      bTiles[t] = { ...bTiles[t], owner: "B" }
      bFirst[t] = "B"
    }
    const harvestedB = Object.fromEntries(
      Object.entries(bTiles).map(([id, tile]) => [id, { ...tile, harvestedThisTurn: true }]),
    ) as EngineState["tiles"]
    const bTurnNotEnough = ok(endPlayerTurn(base)).state
    const bEnd = ok(
      endPlayerTurn({
        ...bTurnNotEnough,
        tiles: harvestedB,
        tileFirstOwner: bFirst,
        connectedTiles: { ...bTurnNotEnough.connectedTiles, B: connectedB },
        treasury: { A: 0, B: 79 },
      }),
    ).state
    expect(bEnd.status).toBe("Playing")
    expect(bEnd.treasury.B).toBe(79)
  })
})

describe("M9 AI の割引後閾値参照", () => {
  it("aiRespectsPlayerDiscountsTest: 中世割引後 32 での解禁と経済割引後 74 到達の遺跡高評価が働く", () => {
    const config = createRuleConfig({
      ...M8_RULE_CONFIG,
      playerMedievalCostDiscount: { A: 4, B: 0 },
      playerEconomicTreasuryDiscount: { A: 6, B: 0 },
    })
    const base = createInitialState("grid6x6_hex", config)
    const canMed = craftB(base, {
      techs: { A: ["Combat", "Domestic"] },
      science: { A: 32, B: 0 },
    })
    const topCmd = rankAiCandidates(buildAiDecisionContext(canMed, "A"), "balanced")[0].command
    expect(topCmd).toEqual({ kind: "UnlockTech", tech: "Medieval" })

    const connectedA = [0, 1, 2, 6, 7, 8, 9, 13].filter((t) => base.board.graph.getTerrain(t) === "Land")
    while (connectedA.length < 8) {
      const next = base.board.graph.tileIds.find((t) => !connectedA.includes(t) && base.board.graph.getTerrain(t) === "Land")!
      connectedA.push(next)
    }
    const tiles = { ...base.tiles }
    const tileFirstOwner: Record<number, "A" | "B"> = { ...base.tileFirstOwner }
    for (const t of connectedA) {
      tiles[t] = { ...tiles[t], owner: "A" }
      tileFirstOwner[t] = "A"
    }
    const merchant = getRuinsRewardPool(M8_RULE_CONFIG).find((o) => o.id === "tribe_merchant")!
    const pendingState: EngineState = {
      ...base,
      tiles,
      tileFirstOwner,
      connectedTiles: { ...base.connectedTiles, A: connectedA },
      treasury: { A: 68, B: 0 },
      phase: "RuinsRewardChoice",
      remainingSlots: 0,
      pendingRuinsChoices: [{ unitId: "A0", tileId: 13, candidates: [merchant] }],
    }
    const res = scoreRuinsRewardOption(merchant, buildAiDecisionContext(pendingState, "A"), "balanced")
    expect(res.reason).toContain("経済勝利の資金に届く")
  })
})
