// 海路奇襲ヒューリスティック AI（"naval"）の単体テスト（TDD）。
// Navigation 早期解禁・追加研究優先と解禁後抑制・海路ショートカットと上陸・既存4プロファイル非干渉・決定論/霧非漏洩・シム完走を検証する。
import { describe, expect, it } from "vitest"
import {
  AI_PROFILES,
  buildAiDecisionContext,
  createInitialState,
  createInitialStateFromIsland,
  decideAiCommand,
  projectObservation,
  rankAiCandidates,
  stepAiPlayer,
} from "../../src/core/engine.ts"
import type { AiProfile, EngineState } from "../../src/core/engine.ts"
import { getCoreIslandManifest } from "../../src/core/islands/index.ts"
import { M10_RULE_CONFIG, M5A_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import { playSimMatch } from "../../src/sim/policies.ts"
import { BALANCE_SWEEP_VARIANTS } from "../../src/sim/sweep.ts"
import { createAppState, setAiProfile } from "../../src/web/controller.ts"
import { craftB } from "./helpers/m4b-craft.ts"
import type { PatchB } from "./helpers/m4b-craft.ts"

const open7 = (patch: PatchB = {}, overrides: Partial<RuleConfig> = {}): EngineState =>
  craftB(createInitialState("grid7x7_hex", createRuleConfig({ ...M5A_RULE_CONFIG, fogEnabled: false, ...overrides })), patch)

const open6 = (patch: PatchB = {}, overrides: Partial<RuleConfig> = {}): EngineState =>
  craftB(createInitialState("grid6x6_hex", createRuleConfig({ ...M10_RULE_CONFIG, fogEnabled: false, ...overrides })), patch)

describe("海路奇襲ヒューリスティック（naval）の基本仕様", () => {
  it("AI_PROFILES に naval が含まれ、既存4プロファイルの代表局面判断は変わらない", () => {
    expect(AI_PROFILES).toContain("naval" as AiProfile)

    const mid7 = open7({ treasury: { A: 12 } })
    const bal = decideAiCommand(buildAiDecisionContext(mid7), "balanced").command
    const agg = decideAiCommand(buildAiDecisionContext(mid7), "aggressive").command
    const sci = decideAiCommand(buildAiDecisionContext(mid7), "science").command
    const econ = decideAiCommand(buildAiDecisionContext(mid7), "economic").command

    expect(new Set([JSON.stringify(bal), JSON.stringify(agg), JSON.stringify(sci)]).size).toBe(3)
    expect(["StepMove", "MeleeAttack", "RangedAttack", "Recruit"]).toContain(agg.kind)
    expect(sci.kind === "BuildFacility" && sci.facility === "Science").toBe(true)
    expect(
      (econ.kind === "BuildFacility" && econ.facility === "Economic") || (econ.kind === "StepMove" && econ.toTile === 1),
    ).toBe(true)
  })

  it("Navigation を含む複数技術が解禁可能なとき、naval は Navigation を最優先で解禁する", () => {
    const ready = open6({
      turn: 3,
      science: { A: M10_RULE_CONFIG.navigationTechCost + M10_RULE_CONFIG.combatTechCost },
      treasury: { A: 10 },
    })
    const ctx = buildAiDecisionContext(ready, "A")
    const decision = decideAiCommand(ctx, "naval" as AiProfile)
    expect(decision.command).toEqual({ kind: "UnlockTech", tech: "Navigation" })
  })

  it("Navigation 未解禁かつ科学不足時は追加研究を高く評価し、解禁後は追加研究を抑える", () => {
    const preNav = open6({
      turn: 2,
      science: { A: 4 },
      treasury: { A: 20 },
      units: { A0: { pos: 8, stationedAtTurnStart: 8 }, A1: { hp: 0 } },
    })
    const preScore = rankAiCandidates(buildAiDecisionContext(preNav, "A"), "naval" as AiProfile).find(
      (d) => d.command.kind === "AdditionalResearch",
    )?.score

    const postNav = open6({
      turn: 2,
      techs: { A: ["Navigation"] },
      science: { A: 4 },
      treasury: { A: 20 },
      units: { A0: { pos: 8, stationedAtTurnStart: 8 }, A1: { hp: 0 } },
    })
    const postScore = rankAiCandidates(buildAiDecisionContext(postNav, "A"), "naval" as AiProfile).find(
      (d) => d.command.kind === "AdditionalResearch",
    )?.score

    expect(preScore).toBeDefined()
    expect(postScore).toBeDefined()
    expect(preScore!).toBeGreaterThan(postScore! * 2)
  })

  it("Navigation 解禁後は沿岸から海マスへの侵入と海上からの敵陣上陸を高く評価する", () => {
    // 6x6 マス8（沿岸陸）: 隣接に陸(2,3,7)と海(9,14,15)。敵首都は33
    const coastState = open6({
      turn: 4,
      techs: { A: ["Navigation"] },
      treasury: { A: 4 },
      units: { A0: { pos: 8, stationedAtTurnStart: 8 }, A1: { hp: 0 } },
    })
    const coastDecision = decideAiCommand(buildAiDecisionContext(coastState, "A"), "naval" as AiProfile)
    expect(coastDecision.command.kind).toBe("StepMove")
    if (coastDecision.command.kind === "StepMove") {
      expect([9, 14, 15]).toContain(coastDecision.command.toTile)
    }

    // 6x6 マス20（海上）: 隣接に陸27（敵首都33へ距離1）と海14,15,21,26
    const seaState = open6({
      turn: 5,
      techs: { A: ["Navigation"] },
      treasury: { A: 4 },
      units: { A0: { pos: 20, stationedAtTurnStart: 20 }, A1: { hp: 0 } },
    })
    const landingDecision = decideAiCommand(buildAiDecisionContext(seaState, "A"), "naval" as AiProfile)
    expect(landingDecision.command).toEqual({ kind: "StepMove", unitId: "A0", toTile: 27 })
  })

  it("即時勝利・決定論・霧非漏洩の不変条件を守る", () => {
    const medievalReady = open7({ techs: { A: ["Combat", "Navigation"] }, science: { A: 10 }, remainingSlots: 0 })
    expect(decideAiCommand(buildAiDecisionContext(medievalReady, "A"), "naval" as AiProfile).command).toEqual({
      kind: "UnlockTech",
      tech: "Medieval",
    })

    const manifest = getCoreIslandManifest("spore_veins")!
    const s1 = createInitialStateFromIsland(manifest, { civA: "spore_none", civB: "spore_military", rngSeed: 101 })
    const s2 = createInitialStateFromIsland(manifest, { civA: "spore_none", civB: "spore_science", rngSeed: 202 })
    expect(JSON.stringify(projectObservation(s1, "A"))).toBe(JSON.stringify(projectObservation(s2, "A")))
    expect(decideAiCommand(buildAiDecisionContext(s1, "A"), "naval" as AiProfile)).toEqual(
      decideAiCommand(buildAiDecisionContext(s2, "A"), "naval" as AiProfile),
    )

    const step1 = stepAiPlayer(s1, { profile: "naval" as AiProfile })
    const step2 = stepAiPlayer(s1, { profile: "naval" as AiProfile })
    expect(JSON.stringify(step1)).toBe(JSON.stringify(step2))
  })

  it("Web controller と sim (playSimMatch) で naval プロファイルが完走する", () => {
    const app = setAiProfile(createAppState("grid6x6_hex"), "naval" as AiProfile)
    expect(app.aiProfile).toBe("naval")

    const astral = getCoreIslandManifest("astral_sanctuary")!
    const res = playSimMatch({
      island: { manifest: astral, civA: "astral_none", civB: "astral_none" },
      variant: BALANCE_SWEEP_VARIANTS[0],
      seed: 20261901,
      policyA: "heuristic",
      policyB: "heuristic",
      profileA: "economic",
      profileB: "naval" as AiProfile,
    })
    expect(["WinnerA", "WinnerB", "Draw"]).toContain(res.winner)
    expect(res.victoryReason).not.toBe("None")
    expect(res.totalCommands).toBeGreaterThan(0)
  })
})
