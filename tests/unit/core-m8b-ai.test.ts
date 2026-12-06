// M8b: 決定論 AI の M8 ルール適合（経済到達/1撃脱出回復の遺跡重み、資源科学0・中立開拓・中世後追加研究抑止、霧非干渉、6×6完走）テスト。
import { describe, expect, it } from "vitest"
import {
  AI_PROFILES,
  buildAiDecisionContext,
  createInitialState,
  decideAiCommand,
  projectObservation,
  rankAiCandidates,
  scoreRuinsRewardOption,
  simulateAiMatch,
} from "../../src/core/engine.ts"
import { getRuinsRewardPool } from "../../src/core/ruins.ts"
import { M5C_RULE_CONFIG, M8_RULE_CONFIG } from "../../src/core/ruleset.ts"
import type { EngineState, RuinsRewardOption } from "../../src/core/engine.ts"
import { PLAYER_IDS } from "../../src/core/types.ts"
import { craftB } from "./helpers/m4b-craft.ts"

const TRIBE_POOL = getRuinsRewardPool(M8_RULE_CONFIG)
const optionOf = (id: string): RuinsRewardOption => {
  const found = TRIBE_POOL.find((o) => o.id === id)
  if (found === undefined) throw new Error(`missing option ${id}`)
  return found
}

function makeRuinsPendingState(overrides: Partial<EngineState> = {}): EngineState {
  const base = createInitialState("grid6x6_hex", M8_RULE_CONFIG)
  return {
    ...base,
    phase: "RuinsRewardChoice",
    remainingSlots: 0,
    pendingRuinsChoices: [
      {
        unitId: "A0",
        tileId: 13,
        candidates: [optionOf("tribe_merchant"), optionOf("tribe_scholars"), optionOf("tribe_vanguard")],
      },
    ],
    ...overrides,
  }
}

describe("M8b AI: 遺跡報酬の重みとルール適合", () => {
  it("aiScoreEconomicReachRuinsTest: 自力接続8以上・資金74で経済勝利に届くとき tribe_merchant を最優先する", () => {
    const base = createInitialState("grid6x6_hex", M8_RULE_CONFIG)
    const connectedA = [...base.connectedTiles.A]
    for (const t of base.board.graph.tileIds) {
      if (connectedA.length >= 8) break
      if (!connectedA.includes(t) && base.board.graph.getTerrain(t) === "Land" && base.tiles[t].owner === null) connectedA.push(t)
    }
    const tiles = { ...base.tiles }
    const tileFirstOwner: Record<number, "A" | "B"> = { ...base.tileFirstOwner }
    for (const t of connectedA) {
      tiles[t] = { ...tiles[t], owner: "A" }
      tileFirstOwner[t] = "A"
    }
    const state = makeRuinsPendingState({
      tiles,
      tileFirstOwner,
      connectedTiles: { ...base.connectedTiles, A: connectedA },
      treasury: { A: 74, B: 0 },
    })
    const ctx = buildAiDecisionContext(state, "A")
    for (const profile of AI_PROFILES) {
      const merchant = scoreRuinsRewardOption(optionOf("tribe_merchant"), ctx, profile)
      const vanguard = scoreRuinsRewardOption(optionOf("tribe_vanguard"), ctx, profile)
      expect(merchant.reason, profile).toContain("経済勝利の資金に届く")
      expect(merchant.score, profile).toBeGreaterThan(vanguard.score)
      if (profile !== "science") {
        expect(decideAiCommand(ctx, profile).command).toEqual({ kind: "ChooseRuinsReward", choiceIndex: 0 })
      }
    }
  })

  it("aiScoreHealEscapeOneHitTest: 攻撃力3下で HP2 の部隊は tribe_vanguard で1撃圏内脱出ボーナスを得る", () => {
    const wounded = makeRuinsPendingState({
      treasury: { A: 0, B: 0 },
      units: {
        ...createInitialState("grid6x6_hex", M8_RULE_CONFIG).units,
        A0: {
          ...createInitialState("grid6x6_hex", M8_RULE_CONFIG).units.A0,
          hp: 2,
        },
      },
    })
    const full = makeRuinsPendingState({ treasury: { A: 0, B: 0 } })
    const ctxWounded = buildAiDecisionContext(wounded, "A")
    const ctxFull = buildAiDecisionContext(full, "A")
    const scoreWounded = scoreRuinsRewardOption(optionOf("tribe_vanguard"), ctxWounded, "balanced")
    const scoreFull = scoreRuinsRewardOption(optionOf("tribe_vanguard"), ctxFull, "balanced")
    expect(scoreWounded.reason).toContain("1撃圏内から回復")
    expect(scoreWounded.score).toBeGreaterThan(scoreFull.score + 4)
  })

  it("aiMoveZeroScienceResourceAndNeutralExpandTest: M8では science が資源を過大評価せず、自力接続詰め時に中立陸マスへ加点する", () => {
    // 隣接マスに同距離・未所有の Resource と Ruins がある状況を作り、M5c と M8 の差を見る。
    const base8 = createInitialState("grid6x6_hex", { ...M8_RULE_CONFIG, fogEnabled: false })
    const neighbors = base8.board.graph.neighbors(base8.units.A0.pos).filter((t) => base8.board.graph.getTerrain(t) === "Land" && base8.tiles[t].owner === null)
    expect(neighbors.length).toBeGreaterThanOrEqual(2)
    const [resTile, ruinsTile] = neighbors
    const tiles = { ...base8.tiles }
    tiles[resTile] = { ...tiles[resTile], feature: "Resource" }
    tiles[ruinsTile] = { ...tiles[ruinsTile], feature: "Ruins", ruinsExplored: false }
    const s8: EngineState = { ...base8, tiles, remainingSlots: 3, maxSlotsThisTurn: 3 }
    const ranked8 = rankAiCandidates(buildAiDecisionContext(s8, "A"), "science")
    const resMove = ranked8.find((d) => d.command.kind === "StepMove" && d.command.unitId === "A0" && d.command.toTile === resTile)
    const ruinsMove = ranked8.find((d) => d.command.kind === "StepMove" && d.command.unitId === "A0" && d.command.toTile === ruinsTile)
    expect(resMove).toBeDefined()
    expect(ruinsMove).toBeDefined()
    expect(ruinsMove!.score).toBeGreaterThan(resMove!.score)

    // M5c では資源科学があるため science の資源評価点が M8 より高い。
    const s5c: EngineState = { ...s8, config: { ...M5C_RULE_CONFIG, fogEnabled: false } }
    const ranked5c = rankAiCandidates(buildAiDecisionContext(s5c, "A"), "science")
    const resMove5c = ranked5c.find((d) => d.command.kind === "StepMove" && d.command.unitId === "A0" && d.command.toTile === resTile)
    expect(resMove5c!.score).toBeGreaterThan(resMove!.score)

    // 自力接続 6/8 かつ資金 50 では、economicExcludeCapturedTiles 時に中立開拓へ追加点が入る。
    const econReady: EngineState = {
      ...s8,
      connectedTiles: { ...s8.connectedTiles, A: [0, 1, 2, 7, 8, 9] },
      tileFirstOwner: { 0: "A", 1: "A", 2: "A", 7: "A", 8: "A", 9: "A" },
      treasury: { A: 50, B: 0 },
    }
    const neutralNormal = rankAiCandidates(buildAiDecisionContext(s8, "A"), "balanced").find(
      (d) => d.command.kind === "StepMove" && d.command.unitId === "A0" && d.command.toTile === resTile,
    )
    const neutralClosing = rankAiCandidates(buildAiDecisionContext(econReady, "A"), "balanced").find(
      (d) => d.command.kind === "StepMove" && d.command.unitId === "A0" && d.command.toTile === resTile,
    )
    expect(neutralClosing!.score).toBeGreaterThan(neutralNormal!.score)
  })

  it("aiSkipsAdditionalResearchAfterMedievalTest: roundEndVictory 下で中世解禁済みなら AdditionalResearch を候補に出さない", () => {
    const base = createInitialState("grid6x6_hex", M8_RULE_CONFIG)
    const unlocked = craftB(base, {
      techs: { A: ["Combat", "Domestic", "Medieval"] },
      treasury: { A: 20, B: 0 },
    })
    for (const profile of AI_PROFILES) {
      const candidates = rankAiCandidates(buildAiDecisionContext(unlocked, "A"), profile)
      expect(candidates.some((d) => d.command.kind === "AdditionalResearch"), profile).toBe(false)
    }
  })

  it("aiFogNonInterferenceM8FieldsTest: 霧あり進行中、相手ロックイン・未探索初回領有を改変しても B の観測と AI 判断は不変", () => {
    const base = createInitialState("grid6x6_hex", { ...M8_RULE_CONFIG, fogEnabled: true })
    const bTurn = { ...base, activePlayer: "B" as const, treasury: { A: 80, B: 10 }, remainingSlots: 3, maxSlotsThisTurn: 3 }
    const tampered: EngineState = {
      ...bTurn,
      roundEndLockedEconA: true,
      tileFirstOwner: { ...bTurn.tileFirstOwner, 0: "A", 7: "A", 9: "A", 13: "A", 14: "A" },
    }
    expect(JSON.stringify(projectObservation(tampered, "B"))).toBe(JSON.stringify(projectObservation(bTurn, "B")))
    for (const profile of AI_PROFILES) {
      expect(decideAiCommand(buildAiDecisionContext(tampered, "B"), profile)).toEqual(
        decideAiCommand(buildAiDecisionContext(bTurn, "B"), profile),
      )
    }
  })

  it("aiFullMatchGrid6x6AllProfilesTest: grid6x6_hex + M8_RULE_CONFIG で全3プロファイル対局が例外なし・10T以内・決定論で完走する", () => {
    for (const aProfile of AI_PROFILES) {
      for (const bProfile of AI_PROFILES) {
        const res1 = simulateAiMatch({ boardId: "grid6x6_hex", config: M8_RULE_CONFIG, profiles: { A: aProfile, B: bProfile } })
        const res2 = simulateAiMatch({ boardId: "grid6x6_hex", config: M8_RULE_CONFIG, profiles: { A: aProfile, B: bProfile } })
        expect(res1.finished, `${aProfile} vs ${bProfile}`).toBe(true)
        expect(res1.fallbacks, `${aProfile} vs ${bProfile}`).toBe(0)
        expect(res1.state.status, `${aProfile} vs ${bProfile}`).toBe("Finished")
        expect(res1.state.turn, `${aProfile} vs ${bProfile}`).toBeLessThanOrEqual(M8_RULE_CONFIG.maxTurns)
        expect(res1.state, `${aProfile} vs ${bProfile}`).toEqual(res2.state)
        expect(PLAYER_IDS.includes("A")).toBe(true)
      }
    }
  })
})
