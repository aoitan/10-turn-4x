// 経済志向ヒューリスティック AI（"economic"）の単体テスト（TDD）。
// 資産・生産能力・収入・投資回収期間・残りターン数、科学/軍事転換との区別、既存プロファイル非干渉、シミュレータ連携を検証する。
import { describe, expect, it } from "vitest"
import {
  AI_PROFILES,
  buildAiDecisionContext,
  createInitialState,
  decideAiCommand,
  projectObservation,
  rankAiCandidates,
  scoreRuinsRewardOption,
  stepAiPlayer,
} from "../../src/core/engine.ts"
import type { AiProfile, EngineState, RuinsRewardOption } from "../../src/core/engine.ts"
import { getRuinsRewardPool } from "../../src/core/ruins.ts"
import { M10_RULE_CONFIG, M5A_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import { playSimMatch } from "../../src/sim/policies.ts"
import { BALANCE_SWEEP_VARIANTS, runBalanceSweep } from "../../src/sim/sweep.ts"
import { createAppState, setAiProfile } from "../../src/web/controller.ts"
import { craftB } from "./helpers/m4b-craft.ts"
import type { PatchB } from "./helpers/m4b-craft.ts"

const open7 = (patch: PatchB = {}, overrides: Partial<RuleConfig> = {}): EngineState =>
  craftB(createInitialState("grid7x7_hex", createRuleConfig({ ...M5A_RULE_CONFIG, fogEnabled: false, ...overrides })), patch)

const TRIBE_POOL = getRuinsRewardPool(M10_RULE_CONFIG)
const optionOf = (id: string): RuinsRewardOption => {
  const found = TRIBE_POOL.find((o) => o.id === id)
  if (found === undefined) throw new Error(`missing ruins option: ${id}`)
  return found
}

describe("経済志向ヒューリスティック（economic）の基本仕様と投資回収判断", () => {
  it("AI_PROFILES に economic が含まれ、既存3プロファイルの代表局面判断は変わらない", () => {
    expect(AI_PROFILES).toContain("economic")

    const mid7 = open7({ treasury: { A: 12 } })
    const balancedCmd = decideAiCommand(buildAiDecisionContext(mid7), "balanced").command
    const aggCmd = decideAiCommand(buildAiDecisionContext(mid7), "aggressive").command
    const sciCmd = decideAiCommand(buildAiDecisionContext(mid7), "science").command
    const econCmd = decideAiCommand(buildAiDecisionContext(mid7), "economic" as AiProfile).command

    expect(new Set([JSON.stringify(balancedCmd), JSON.stringify(aggCmd), JSON.stringify(sciCmd)]).size).toBe(3)
    expect(["StepMove", "MeleeAttack", "RangedAttack", "Recruit"]).toContain(aggCmd.kind)
    expect(sciCmd.kind === "BuildFacility" && sciCmd.facility === "Science").toBe(true)
    expect(
      (econCmd.kind === "BuildFacility" && econCmd.facility === "Economic") ||
        (econCmd.kind === "StepMove" && econCmd.toTile === 1),
    ).toBe(true)
  })

  it("序盤・中盤（残りターン十分）では回収期間を満たす経済施設を優先建設し、科学施設へ投資しない", () => {
    const early = open7({ turn: 2, treasury: { A: 8 }, units: { A1: { hp: 0 } } })
    const ctx = buildAiDecisionContext(early, "A")
    const econDecision = decideAiCommand(ctx, "economic" as AiProfile)
    expect(econDecision.command).toEqual({ kind: "BuildFacility", unitId: "A0", facility: "Economic" })

    const ranked = rankAiCandidates(ctx, "economic" as AiProfile)
    expect(ranked.some((d) => d.command.kind === "BuildFacility" && d.command.facility === "Science")).toBe(false)
    expect(ranked.some((d) => d.command.kind === "AdditionalResearch")).toBe(false)

    // science は同局面で科学施設を選ぶ（明確な行動差）
    expect(decideAiCommand(ctx, "science").command).toEqual({ kind: "BuildFacility", unitId: "A0", facility: "Science" })
  })

  it("終盤（残りターンが少なく投資回収できない）は経済施設を建てず資産を温存する", () => {
    // 接続経済施設の収益 +2/T、コスト 6。残り1〜2ターン（turn=9 or 10）かつ首都 harvestedThisTurn=false でも
    // turn=10（残り1T）なら 2*1 - 6 = -4 < 0、turn=9 で harvestedThisTurn=true なら回収 1T のため赤字。
    const lateHarvested = open7({ turn: 9, treasury: { A: 12 }, units: { A1: { hp: 0 } } })
    const harvestedTiles = {
      ...lateHarvested.tiles,
      [lateHarvested.units.A0.pos]: { ...lateHarvested.tiles[lateHarvested.units.A0.pos], harvestedThisTurn: true },
    }
    const ctxLate = buildAiDecisionContext({ ...lateHarvested, tiles: harvestedTiles }, "A")
    const rankedLate = rankAiCandidates(ctxLate, "economic" as AiProfile)
    expect(rankedLate.some((d) => d.command.kind === "BuildFacility" && d.command.facility === "Economic")).toBe(false)
    expect(rankedLate.some((d) => d.command.kind === "AdditionalResearch")).toBe(false)
  })

  it("経済勝利条件をすでに満たしている場合は勝利維持を妨げる投資・徴兵を行わない", () => {
    const base = createInitialState("grid6x6_hex", { ...M10_RULE_CONFIG, fogEnabled: false })
    const connected = [...base.connectedTiles.A]
    for (const t of base.board.graph.tileIds) {
      if (connected.length >= base.config.economicVictoryTiles) break
      if (!connected.includes(t) && base.board.graph.getTerrain(t) === "Land") connected.push(t)
    }
    const tiles = { ...base.tiles }
    const tileFirstOwner: Record<number, "A" | "B"> = { ...base.tileFirstOwner }
    for (const t of connected) {
      tiles[t] = { ...tiles[t], owner: "A" }
      tileFirstOwner[t] = "A"
    }
    const ready: EngineState = {
      ...base,
      turn: 5,
      tiles,
      tileFirstOwner,
      connectedTiles: { ...base.connectedTiles, A: connected },
      treasury: { A: base.config.economicVictoryTreasury + 2, B: 0 },
      remainingSlots: 3,
      maxSlotsThisTurn: 3,
    }
    const ctx = buildAiDecisionContext(ready, "A")
    const ranked = rankAiCandidates(ctx, "economic" as AiProfile)
    for (const d of ranked) {
      expect(d.command.kind).not.toBe("BuildFacility")
      expect(d.command.kind).not.toBe("Recruit")
      expect(d.command.kind).not.toBe("AdditionalResearch")
    }
  })

  it("部隊が十分にいる平時は資金温存を優先して不必要な徴兵を控える一方、序盤の部隊不足や防衛危機時は徴兵を許容する", () => {
    const withUnits = (s: EngineState, extra: Record<string, Partial<EngineState["units"][string]>>): EngineState => {
      const units = { ...s.units }
      for (const [id, patch] of Object.entries(extra)) {
        units[id] = { ...(units[id] ?? s.units.A0), id, ...patch }
      }
      return { ...s, units }
    }
    const withThree = withUnits(open7({ turn: 4, treasury: { A: 14 }, owners: { 10: "A" } }), {
      A0: { pos: 3, mp: 0, actedThisTurn: true, hasMovedThisTurn: true },
      A1: { pos: 2, mp: 0, actedThisTurn: true, hasMovedThisTurn: true },
      A2: { pos: 10, mp: 0, actedThisTurn: true, hasMovedThisTurn: true },
    })
    const ctxThree = buildAiDecisionContext(withThree, "A")
    expect(rankAiCandidates(ctxThree, "economic" as AiProfile).some((d) => d.command.kind === "Recruit")).toBe(false)
    expect(rankAiCandidates(ctxThree, "aggressive").some((d) => d.command.kind === "Recruit")).toBe(true)

    const endangered = withUnits(
      open7({
        turn: 4,
        treasury: { A: 14 },
        units: { B0: { pos: 10 } },
      }),
      {
        A0: { pos: 3, mp: 0, actedThisTurn: true, hasMovedThisTurn: true },
        A1: { pos: 2, mp: 0, actedThisTurn: true, hasMovedThisTurn: true },
      },
    )
    const ctxDanger = buildAiDecisionContext(endangered, "A")
    expect(rankAiCandidates(ctxDanger, "economic" as AiProfile).some((d) => d.command.kind === "Recruit")).toBe(true)
  })

  it("遺跡選択では科学より商人部族（資金・経済勝利到達）を優先する", () => {
    const base = createInitialState("grid6x6_hex", M10_RULE_CONFIG)
    const pending: EngineState = {
      ...base,
      phase: "RuinsRewardChoice",
      remainingSlots: 0,
      treasury: { A: 18, B: 0 },
      science: { A: 0, B: 0 },
      pendingRuinsChoices: [
        {
          unitId: "A0",
          tileId: 6,
          candidates: [optionOf("tribe_scholars"), optionOf("tribe_merchant"), optionOf("tribe_vanguard")],
        },
      ],
    }
    const ctx = buildAiDecisionContext(pending, "A")
    const merchant = scoreRuinsRewardOption(optionOf("tribe_merchant"), ctx, "economic" as AiProfile)
    const scholars = scoreRuinsRewardOption(optionOf("tribe_scholars"), ctx, "economic" as AiProfile)
    expect(merchant.score).toBeGreaterThan(scholars.score)
    expect(decideAiCommand(ctx, "economic" as AiProfile).command).toEqual({ kind: "ChooseRuinsReward", choiceIndex: 1 })
  })

  it("即時勝利（中世・敵首都占領）・決定論・霧非干渉の不変条件を守る", () => {
    const medievalReady = open7({ techs: { A: ["Combat", "Navigation"] }, science: { A: 10 }, remainingSlots: 0 })
    expect(decideAiCommand(buildAiDecisionContext(medievalReady, "A"), "economic" as AiProfile).command).toEqual({
      kind: "UnlockTech",
      tech: "Medieval",
    })

    const base = createInitialState("grid6x6_hex", { ...M10_RULE_CONFIG, fogEnabled: true })
    const bTurn: EngineState = { ...base, activePlayer: "B", treasury: { A: 88, B: 10 }, remainingSlots: 3, maxSlotsThisTurn: 3 }
    const tampered: EngineState = {
      ...bTurn,
      roundEndLockedEconA: true,
      tileFirstOwner: { ...bTurn.tileFirstOwner, 0: "A", 7: "A", 8: "A", 9: "A" },
    }
    expect(JSON.stringify(projectObservation(tampered, "B"))).toBe(JSON.stringify(projectObservation(bTurn, "B")))
    expect(decideAiCommand(buildAiDecisionContext(tampered, "B"), "economic" as AiProfile)).toEqual(
      decideAiCommand(buildAiDecisionContext(bTurn, "B"), "economic" as AiProfile),
    )

    // 決定論 & 霧下での完走
    const stepA = stepAiPlayer(base, { profile: "economic" as AiProfile })
    const stepB = stepAiPlayer(base, { profile: "economic" as AiProfile })
    expect(JSON.stringify(stepA)).toBe(JSON.stringify(stepB))
  })
})

describe("経済志向・科学志向・攻撃志向の行動傾向比較と基盤統合", () => {
  it("M10 6x6 環境で economic / science / aggressive が明確に異なる建設・研究・攻撃傾向を示す", () => {
    const baseline = { ...BALANCE_SWEEP_VARIANTS[0], configOverrides: {} }
    const stats = (profile: AiProfile) => {
      let econFac = 0
      let sciFac = 0
      let researches = 0
      let attacks = 0
      for (let i = 0; i < 6; i++) {
        const res = playSimMatch({
          boardId: "grid6x6_hex",
          variant: baseline,
          seed: 20261500 + i,
          policyA: "noisy-heuristic",
          policyB: "noisy-heuristic",
          profileA: profile,
          profileB: profile,
        })
        for (const cmd of res.commands) {
          if (cmd.kind === "BuildFacility" && cmd.facility === "Economic") econFac += 1
          if (cmd.kind === "BuildFacility" && cmd.facility === "Science") sciFac += 1
          if (cmd.kind === "AdditionalResearch") researches += 1
          if (cmd.kind === "MeleeAttack" || cmd.kind === "RangedAttack") attacks += 1
        }
      }
      return { econFac, sciFac, researches, attacks }
    }

    const econ = stats("economic" as AiProfile)
    const sci = stats("science")
    const agg = stats("aggressive")

    expect(econ.econFac).toBeGreaterThan(sci.econFac)
    expect(econ.researches).toBe(0)
    expect(sci.sciFac).toBeGreaterThan(econ.sciFac)
    expect(agg.attacks).toBeGreaterThan(econ.attacks)
  })

  it("runBalanceSweep と Web controller が economic プロファイルを指定できる", () => {
    const suite = runBalanceSweep({
      boardId: "grid6x6_hex",
      group: "baseline",
      mctsGames: 0,
      noisyGames: 2,
      iterations: 10,
      rolloutSteps: 10,
      baseSeed: 20261600,
      profileA: "economic" as AiProfile,
      profileB: "balanced",
    })
    expect(suite.summaries[0].games).toBe(2)

    const app = setAiProfile(createAppState("grid6x6_hex"), "economic" as AiProfile)
    expect(app.aiProfile).toBe("economic")
  })
})
