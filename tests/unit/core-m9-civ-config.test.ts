// M9: 勢力別 opt-in 割引設定（playerEconomicTreasuryDiscount / playerMedievalCostDiscount）と検証ロジック・AI 参照の単体テスト。
import { describe, expect, it } from "vitest"
import {
  SCOUT_VISION_MODES,
  buildAiDecisionContext,
  createInitialState,
  endPlayerTurn,
  getEconomicVictoryTreasury,
  getTechCost,
  projectObservation,
  rankAiCandidates,
  scoreRuinsRewardOption,
  stepUnit,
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

describe("M9 偵察・探索文明の霧視界拡張（playerScoutVisionMode）", () => {
  it("scoutVisionPresetAndValidationTest: 全プリセットの既定が { A: standard, B: standard } 凍結済み、部分補完と不正値 RangeError", () => {
    expect(SCOUT_VISION_MODES).toEqual(["standard", "first_step", "first_step_once", "every_step", "range2"])
    for (const [name, config] of Object.entries(PRESETS)) {
      expect(config.playerScoutVisionMode, name).toEqual({ A: "standard", B: "standard" })
      expect(Object.isFrozen(config.playerScoutVisionMode), name).toBe(true)
    }
    const partial = createRuleConfig({
      playerScoutVisionMode: { A: "first_step" } as unknown as RuleConfig["playerScoutVisionMode"],
    })
    expect(partial.playerScoutVisionMode).toEqual({ A: "first_step", B: "standard" })
    expect(Object.isFrozen(partial.playerScoutVisionMode)).toBe(true)

    for (const bad of [null, [], 1, "first_step", { A: "range3" }, { C: "range2" }]) {
      expect(() =>
        createRuleConfig({ playerScoutVisionMode: bad as unknown as RuleConfig["playerScoutVisionMode"] }),
      ).toThrow(RangeError)
    }
  })

  it("scoutFirstStepVisibilityTest: first_step は1歩目のみ隣接1マスが開き、2歩目は踏んだマスのみ（B視界へ非干渉）", () => {
    const baseCfg = createRuleConfig({ ...M8_RULE_CONFIG, fogEnabled: true, playerScoutVisionMode: { A: "first_step", B: "standard" } })
    const stdCfg = createRuleConfig({ ...M8_RULE_CONFIG, fogEnabled: true })
    const s0 = createInitialState("grid6x6_hex", baseCfg)
    const std0 = createInitialState("grid6x6_hex", stdCfg)
    const { graph } = s0.board
    // A0(#2) から 1歩目 #7（南西）→ 2歩目 #6（西）: #7 で初期視界外の #13 が開き、#6 で #12 は開かない。
    const step1 = 7
    const step2 = 6
    expect(graph.isAdjacent(s0.units.A0.pos, step1)).toBe(true)
    expect(graph.isAdjacent(step1, step2)).toBe(true)

    const obsInitA = projectObservation(s0, "A")
    const after1 = ok(stepUnit(s0, "A0", step1)).state
    const std1 = ok(stepUnit(std0, "A0", step1)).state
    const obsAfter1 = projectObservation(after1, "A")
    const stdObs1 = projectObservation(std1, "A")

    // step1 の隣接マスのうち初期視界外かつ step2 以外のマスが first_step のみ Visible になる。
    const newlyOpened1 = graph.neighbors(step1).filter((n) => obsInitA.tiles[n].visibility === "Unexplored" && n !== step2)
    expect(newlyOpened1.length).toBeGreaterThan(0)
    for (const t of newlyOpened1) {
      expect(obsAfter1.tiles[t].visibility).toBe("Visible")
      expect(after1.fog.A.exploredTiles).toContain(t)
      expect(stdObs1.tiles[t].visibility).toBe("Unexplored")
    }
    // B 側の初期視界には一切影響しない。
    expect(projectObservation(after1, "B").visibleTiles).toEqual(projectObservation(std1, "B").visibleTiles)

    // 2歩目では first_step は踏んだマス step2 のみで、step2 だけの新規隣接マスは開かない。
    const after2 = ok(stepUnit(after1, "A0", step2)).state
    const obsAfter2 = projectObservation(after2, "A")
    const step2OnlyNeighbor = graph
      .neighbors(step2)
      .find((n) => n !== step2 && obsAfter1.tiles[n].visibility === "Unexplored")
    expect(step2OnlyNeighbor).toBeDefined()
    expect(obsAfter2.tiles[step2].visibility).toBe("Visible")
    expect(obsAfter2.tiles[step2OnlyNeighbor!].visibility).toBe("Unexplored")
  })

  it("scoutEveryStepVisibilityTest: every_step は1歩目・2歩目とも現在位置の隣接1マスを開く", () => {
    const cfg = createRuleConfig({ ...M8_RULE_CONFIG, fogEnabled: true, playerScoutVisionMode: { A: "every_step", B: "standard" } })
    const s0 = createInitialState("grid6x6_hex", cfg)
    const after1 = ok(stepUnit(s0, "A0", 3)).state
    const obs1 = projectObservation(after1, "A")
    const after2 = ok(stepUnit(after1, "A0", 4)).state
    const obs2 = projectObservation(after2, "A")
    const step2OnlyNeighbor = s0.board.graph
      .neighbors(4)
      .find((n) => obs1.tiles[n].visibility === "Unexplored")
    expect(step2OnlyNeighbor).toBeDefined()
    expect(obs2.tiles[step2OnlyNeighbor!].visibility).toBe("Visible")
  })

  it("scoutRange2VisibilityTest: range2 は未移動の自軍部隊から距離2まで Visible になり、移動後は通常の踏んだマスのみ", () => {
    const cfg = createRuleConfig({ ...M8_RULE_CONFIG, fogEnabled: true, playerScoutVisionMode: { A: "range2", B: "standard" } })
    const s0 = createInitialState("grid6x6_hex", cfg)
    const std0 = createInitialState("grid6x6_hex", createRuleConfig({ ...M8_RULE_CONFIG, fogEnabled: true }))
    const obsRange2 = projectObservation(s0, "A")
    const obsStd = projectObservation(std0, "A")
    // A0(#2) から距離2の #4 が range2 では最初から Visible、standard では Unexplored。
    expect(obsStd.tiles[4].visibility).toBe("Unexplored")
    expect(obsRange2.tiles[4].visibility).toBe("Visible")
    expect(s0.fog.A.exploredTiles).toContain(4)

    // 移動した部隊自身の視界は踏んだマスのみになり、未移動なら保たれていた距離2マスが、他ユニット・自領範囲外なら記憶(Explored)へ移る。
    const after1 = ok(stepUnit(s0, "A0", 3)).state
    const obsAfter1 = projectObservation(after1, "A")
    const farFromA1AndOwned = s0.board.graph
      .neighbors(4)
      .find((n) => obsRange2.tiles[n]?.visibility === "Unexplored" && !s0.board.graph.neighbors(1).includes(n))
    if (farFromA1AndOwned !== undefined) {
      expect(obsAfter1.tiles[farFromA1AndOwned].visibility).toBe("Unexplored")
    }
    expect(obsAfter1.tiles[4].visibility).toBe("Explored")
  })
})

