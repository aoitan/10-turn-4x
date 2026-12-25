// M10: 偵察文明 first_step_once 視界モードおよび Phase A バランス調整仕様の単体テスト。
import { describe, expect, it } from "vitest"
import {
  CIVILIZATION_IDS,
  SCOUT_VISION_MODES,
  applyCivilizationsToConfig,
  attackUnit,
  civilizationOfConfig,
  createInitialState,
  endPlayerTurn,
  getCivilizationSpec,
  getEconomicVictoryTreasury,
  projectObservation,
  simulateAiMatch,
  stepUnit,
} from "../../src/core/engine.ts"
import { DEFAULT_RULE_CONFIG, M8_RULE_CONFIG, M9_RULE_CONFIG, M10_RULE_CONFIG, M15_RULE_CONFIG, M16_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import { craft, ok } from "./helpers/m4a-craft.ts"

describe("M10 偵察文明 first_step_once 視界モード", () => {
  it("scoutVisionModesIncludesFirstStepOnceTest: SCOUT_VISION_MODES に first_step_once が含まれる", () => {
    expect(SCOUT_VISION_MODES).toContain("first_step_once")
  })

  it("scoutFirstStepOnceSingleUsePerTurnTest: 最初の1体目の1歩目のみ周囲視界を開き、2歩目や別部隊の1歩目では開かない", () => {
    const cfg = createRuleConfig({
      ...M9_RULE_CONFIG,
      fogEnabled: true,
      playerScoutVisionMode: { A: "first_step_once", B: "standard" },
    })
    const s0 = createInitialState("grid6x6_hex", cfg)
    const { graph } = s0.board
    const obs0 = projectObservation(s0, "A")

    // 1体目 A0(#2) が 1歩目 #3 へ移動すると、#3 だけの新規隣接マス（#4, #10 等）が Visible になる。
    const stepA0_1 = 3
    const expectedOpenedByA0 = graph.neighbors(stepA0_1).filter((n) => obs0.tiles[n].visibility === "Unexplored")
    expect(expectedOpenedByA0.length).toBeGreaterThan(0)

    const s1 = ok(stepUnit(s0, "A0", stepA0_1)).state
    const obs1 = projectObservation(s1, "A")
    for (const tileId of expectedOpenedByA0) {
      expect(obs1.tiles[tileId].visibility).toBe("Visible")
      expect(s1.fog.A.exploredTiles).toContain(tileId)
    }

    // 同じ部隊 A0 の 2歩目(#3 -> #4)では、#4 自身は見えるが #4 の奥(#5 等)は開かない。
    const stepA0_2 = 4
    const closedNeighborOfStep2 = graph
      .neighbors(stepA0_2)
      .find((n) => n !== stepA0_2 && obs1.tiles[n].visibility === "Unexplored")
    expect(closedNeighborOfStep2).toBeDefined()

    const s2 = ok(stepUnit(s1, "A0", stepA0_2)).state
    const obs2 = projectObservation(s2, "A")
    expect(obs2.tiles[stepA0_2].visibility).toBe("Visible")
    expect(obs2.tiles[closedNeighborOfStep2!].visibility).toBe("Unexplored")

    // 同ターン内の 2体目 A1(#1 -> #6) の 1歩目では、#6 だけの新規隣接マス(#12 等)は開かない。
    const stepA1_1 = 6
    const closedNeighborOfA1 = graph
      .neighbors(stepA1_1)
      .find((n) => n !== stepA1_1 && obs2.tiles[n].visibility === "Unexplored")
    expect(closedNeighborOfA1).toBeDefined()

    const s3 = ok(stepUnit(s2, "A1", stepA1_1)).state
    const obs3 = projectObservation(s3, "A")
    expect(obs3.tiles[stepA1_1].visibility).toBe("Visible")
    expect(obs3.tiles[closedNeighborOfA1!].visibility).toBe("Unexplored")

    // B 側の観測には A の視界拡張も内部状態も漏洩しない。
    const obsB = projectObservation(s3, "B")
    const std3 = ok(
      stepUnit(
        ok(stepUnit(ok(stepUnit(createInitialState("grid6x6_hex", createRuleConfig({ ...M9_RULE_CONFIG, fogEnabled: true })), "A0", stepA0_1)).state, "A0", stepA0_2)).state,
        "A1",
        stepA1_1,
      ),
    ).state
    expect(obsB.visibleTiles).toEqual(projectObservation(std3, "B").visibleTiles)
    expect((obsB as unknown as Record<string, unknown>).scoutFirstStepUnitId).toBeUndefined()
  })

  it("scoutFirstStepOnceCounterDeathDoesNotResetAllowanceTest: 最初の1歩目を踏んだ部隊が反撃で消滅しても同ターン2体目は周囲視界を開かない", () => {
    const cfg = createRuleConfig({
      ...M9_RULE_CONFIG,
      fogEnabled: true,
      playerScoutVisionMode: { A: "first_step_once", B: "standard" },
    })
    const base = createInitialState("grid6x6_hex", cfg)
    // A0(#2) を低 HP=1 に、敵 B1 を #4 に配置して反撃死する状況を作る。
    const prepared = craft(base, {
      units: {
        A0: { hp: 1 },
        B1: { pos: 4, hp: 4, stationedAtTurnStart: 4 },
      },
    })
    const s1 = ok(stepUnit(prepared, "A0", 3)).state
    const obs1 = projectObservation(s1, "A")
    // #3(row0,col3) の隣接である #9 が first_step_once で開く。
    expect(obs1.tiles[9].visibility).toBe("Visible")

    // A0 が #4 を攻撃して反撃で消滅する。
    const afterAttack = ok(attackUnit(s1, "A0", 4)).state
    expect(afterAttack.units.A0.hp).toBe(0)

    // 同ターン内に A1 が #1 -> #6 へ 1歩移動しても、既に権利消費済みなので #12 は開かない。
    const obsBeforeA1 = projectObservation(afterAttack, "A")
    expect(obsBeforeA1.tiles[12].visibility).toBe("Unexplored")

    const afterA1 = ok(stepUnit(afterAttack, "A1", 6)).state
    const obsAfterA1 = projectObservation(afterA1, "A")
    expect(obsAfterA1.tiles[6].visibility).toBe("Visible")
    expect(obsAfterA1.tiles[12].visibility).toBe("Unexplored")
  })

  it("scoutFirstStepOnceResetsOnNextOwnTurnTest: 次の自手番になると再び最初の1歩目で周囲視界が開く", () => {
    const cfg = createRuleConfig({
      ...M9_RULE_CONFIG,
      fogEnabled: true,
      playerScoutVisionMode: { A: "first_step_once", B: "standard" },
    })
    const s0 = createInitialState("grid6x6_hex", cfg)
    // Turn 1 A: A0 を 2 -> 3（権利使用、#10 が開く）
    const t1A = ok(stepUnit(s0, "A0", 3)).state
    expect(projectObservation(t1A, "A").tiles[12].visibility).toBe("Unexplored")

    // Turn 1 B をそのまま手番終了して Turn 2 A へ進める。
    const t1B = ok(endPlayerTurn(t1A)).state
    const t2A = ok(endPlayerTurn(t1B)).state
    expect(t2A.turn).toBe(2)
    expect(t2A.activePlayer).toBe("A")

    // Turn 2 A で A1 が 1 -> 6 に 1歩動くと、新ターンなので #12 が周囲視界で開く。
    const t2AAfterA1 = ok(stepUnit(t2A, "A1", 6)).state
    expect(projectObservation(t2AAfterA1, "A").tiles[12].visibility).toBe("Visible")
  })

  it("legacyPresetsKeepStandardScoutBehaviorTest: M8/M9 の standard と first_step の決定論と互換性を維持する", () => {
    expect(M8_RULE_CONFIG.playerScoutVisionMode).toEqual({ A: "standard", B: "standard" })
    expect(M9_RULE_CONFIG.playerScoutVisionMode).toEqual({ A: "standard", B: "standard" })
  })
})

describe("M10 本番バランス設定と採択文明スペック", () => {
  it("m10RuleConfigAndDefaultTest: M10_RULE_CONFIG が凍結され DEFAULT_RULE_CONFIG と一致し、M9 から資金閾値のみ 90 へ更新される", () => {
    expect(Object.isFrozen(M10_RULE_CONFIG)).toBe(true)
    expect(DEFAULT_RULE_CONFIG).toBe(M16_RULE_CONFIG)
    expect(M9_RULE_CONFIG.economicVictoryTreasury).toBe(80)
    expect(M10_RULE_CONFIG).toEqual({ ...M9_RULE_CONFIG, economicVictoryTreasury: 90 })
    expect(M10_RULE_CONFIG.economicVictoryTiles).toBe(8)
    expect(M10_RULE_CONFIG.techSpreadDelayTurns).toBe(2)
    expect(M10_RULE_CONFIG.medievalTechCost).toBe(36)
  })

  it("m10CivilizationSpecsAndReverseLookupTest: 経済(-6: 90→84)と偵察(first_step_once)が反映され、civilizationOfConfig で往復一致する", () => {
    expect(getCivilizationSpec("economic")).toMatchObject({
      id: "economic",
      economicTreasuryDiscount: 6,
      shortEffect: "経済必要資金-6",
    })
    expect(getCivilizationSpec("scout")).toMatchObject({
      id: "scout",
      scoutVisionMode: "first_step_once",
      shortEffect: "初回1歩周囲視界",
    })

    const cfg = applyCivilizationsToConfig(M10_RULE_CONFIG, { A: "economic", B: "scout" })
    expect(getEconomicVictoryTreasury(cfg, "A")).toBe(84)
    expect(getEconomicVictoryTreasury(cfg, "B")).toBe(90)
    expect(cfg.playerScoutVisionMode).toEqual({ A: "standard", B: "first_step_once" })
    expect(civilizationOfConfig(cfg, "A")).toBe("economic")
    expect(civilizationOfConfig(cfg, "B")).toBe("scout")
  })

  it("m10AllCivilizationsDeterminismAndCompletionTest: 全 4 文明＋無印が M10_RULE_CONFIG で例外なし・決定論で完走する", () => {
    for (const civ of CIVILIZATION_IDS) {
      const cfg = applyCivilizationsToConfig(M10_RULE_CONFIG, { A: civ, B: "none" })
      const r1 = simulateAiMatch({ boardId: "grid6x6_hex", config: cfg, profiles: { A: "balanced", B: "balanced" } })
      const r2 = simulateAiMatch({ boardId: "grid6x6_hex", config: cfg, profiles: { A: "balanced", B: "balanced" } })
      expect(r1.finished, civ).toBe(true)
      expect(r1.fallbacks, civ).toBe(0)
      expect(r1.state.status, civ).toBe("Finished")
      expect(r1.state, civ).toEqual(r2.state)
    }
  })
})
