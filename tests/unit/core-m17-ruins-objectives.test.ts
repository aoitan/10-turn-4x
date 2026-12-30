// M17-D04（Issue #18）: 報酬に応じたお題（遺跡報酬の秘匿履歴・連動枠1枚保証の抽選・霧非漏洩・リプレイ再現）。
import { describe, expect, it } from "vitest"
import { computeDefinitionRevision } from "../../src/core/extension-types.ts"
import { decideAiCommand } from "../../src/core/ai.ts"
import { buildAiDecisionContext } from "../../src/core/ai-runner.ts"
import {
  DEFAULT_OBJECTIVE_POOL,
  chooseRuinsReward,
  createInitialState,
  endPlayerTurn,
  projectEventsForPlayer,
  projectObservation,
  replayRecord,
} from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { CORE_ISLAND_MANIFESTS, getCoreIslandManifest } from "../../src/core/islands/index.ts"
import {
  RUINS_REWARD_TO_OBJECTIVES,
  chosenRuinsRewardsOf,
  drawObjectiveCandidates,
  drawObjectiveCandidatesForRewards,
  getObjectivePool,
  linkedObjectiveIdsOf,
} from "../../src/core/objectives.ts"
import { freezeState } from "../../src/core/resolver.ts"
import { getRuinsRewardPool } from "../../src/core/ruins.ts"
import { DEFAULT_RULE_CONFIG, M15_RULE_CONFIG, M16_RULE_CONFIG, M17_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import type { ChosenRuinsReward, RuinsRewardOption } from "../../src/core/types.ts"
import { playSimMatch, toSimReplayRecord } from "../../src/sim/policies.ts"
import type { RuleSweepVariant } from "../../src/sim/types.ts"

const SEEDS = Array.from({ length: 24 }, (_, i) => 20440500 + i)
const COMBAT = ["defeat", "capture"]
const ECONOMY = ["elite_few", "reach"]

function endTurns(state: EngineState, n: number): EngineState {
  let s = state
  for (let i = 0; i < n; i++) {
    const r = endPlayerTurn(s)
    if (!r.ok) throw new Error(`endPlayerTurn failed: ${r.reason}`)
    s = r.state
  }
  return s
}

function configOf(base: RuleConfig, seed: number): RuleConfig {
  return createRuleConfig({ ...base, rngSeed: seed, fogEnabled: true })
}

/** T2 の A 手番で、A0 が遺跡の報酬を選ぶ局面を作る（候補は options）。 */
function ruinsChoiceAtT2A(config: RuleConfig, options: readonly RuinsRewardOption[], hp?: number): EngineState {
  const t2a = endTurns(createInitialState("grid6x6_hex", config), 2)
  const unit = t2a.units.A0
  return freezeState({
    ...t2a,
    phase: "RuinsRewardChoice",
    units: { ...t2a.units, A0: { ...unit, hp: hp ?? config.initialHp } },
    pendingRuinsChoices: [{ unitId: "A0", tileId: unit.pos, candidates: options }],
  })
}

/** 報酬を選んで T2 A を終え、T2 B も終えて T3 A のお題抽選まで進める。 */
function chooseThenDrawT3A(state: EngineState, index: number): EngineState {
  const r = chooseRuinsReward(state, index)
  if (!r.ok) throw new Error(`chooseRuinsReward failed: ${r.reason}`)
  expect(r.state.activePlayer).toBe("B")
  const t3a = endTurns(r.state, 1)
  expect(t3a.turn).toBe(3)
  expect(t3a.activePlayer).toBe("A")
  expect(t3a.phase).toBe("ObjectiveChoice")
  return t3a
}

const tribeOption = (id: string): RuinsRewardOption => {
  const opt = getRuinsRewardPool(M17_RULE_CONFIG).find((o) => o.id === id)
  if (opt === undefined) throw new Error(`missing ruins option ${id}`)
  return opt
}

describe("M17-D04: プリセットと対応表", () => {
  it("M17 が既定で連動を有効にし、M15・M16 の凍結プリセットは無効のまま", () => {
    expect(DEFAULT_RULE_CONFIG).toBe(M17_RULE_CONFIG)
    expect(M17_RULE_CONFIG.objectivesByRuinsReward).toBe(true)
    expect(M16_RULE_CONFIG.objectivesByRuinsReward).toBe(false)
    expect(M15_RULE_CONFIG.objectivesByRuinsReward).toBe(false)
    expect({ ...M17_RULE_CONFIG, objectivesByRuinsReward: false }).toEqual(M16_RULE_CONFIG)
  })

  it("対応表のお題 ID はすべて現行プールにあり、島の遺跡報酬 ID だけを指す", () => {
    const poolIds = new Set(DEFAULT_OBJECTIVE_POOL.map((d) => d.id))
    for (const ids of Object.values(RUINS_REWARD_TO_OBJECTIVES)) for (const id of ids) expect(poolIds.has(id)).toBe(true)
    const rewardIds = new Set([
      ...getRuinsRewardPool(M17_RULE_CONFIG).map((o) => o.id),
      ...CORE_ISLAND_MANIFESTS.spore_veins.ruleset.ruinsPool.map((o) => o.id),
    ])
    for (const id of Object.keys(RUINS_REWARD_TO_OBJECTIVES)) expect(rewardIds.has(id)).toBe(true)
  })

  it("連動お題の集合: 未探索・未対応の報酬は空、戦支度は戦闘系を足す", () => {
    expect([...linkedObjectiveIdsOf([])]).toEqual([])
    expect([...linkedObjectiveIdsOf([{ rewardId: "ferro_old_vault", warPrepGranted: false }])]).toEqual([])
    expect([...linkedObjectiveIdsOf([{ rewardId: "ferro_field_repair", warPrepGranted: true }])].sort()).toEqual([...COMBAT].sort())
    expect([...linkedObjectiveIdsOf([{ rewardId: "tribe_merchant", warPrepGranted: false }])].sort()).toEqual([...ECONOMY].sort())
    expect(chosenRuinsRewardsOf(undefined, "A")).toEqual([])
  })
})

describe("M17-D04: 抽選（連動枠1枚保証＋自由枠）", () => {
  const board = createInitialState("grid6x6_hex", M17_RULE_CONFIG).board
  const pool = getObjectivePool(M17_RULE_CONFIG)

  it("連動なしは従来の抽選と同じ候補・同じ乱数消費", () => {
    for (const seed of SEEDS) {
      const legacy = drawObjectiveCandidates(pool, 2, seed, board, "A", M17_RULE_CONFIG)
      const linked = drawObjectiveCandidatesForRewards(pool, 2, seed, board, "A", M17_RULE_CONFIG, new Set())
      expect(linked).toEqual(legacy)
    }
  })

  it("連動ありは1枚目が必ず連動お題、重複なし、乱数はちょうど2回", () => {
    for (const seed of SEEDS) {
      const legacy = drawObjectiveCandidates(pool, 2, seed, board, "A", M17_RULE_CONFIG)
      const linked = drawObjectiveCandidatesForRewards(pool, 2, seed, board, "A", M17_RULE_CONFIG, new Set(COMBAT))
      expect(COMBAT).toContain(linked.candidates[0].id)
      expect(linked.candidates[1].id).not.toBe(linked.candidates[0].id)
      expect(linked.nextRngState).toBe(legacy.nextRngState)
    }
  })
})

describe("M17-D04: エンジン経由（遺跡報酬の記録 → T3 のお題候補）", () => {
  it("報酬の選び方で T3 に引けるお題候補が変わる（戦闘系 → 撃破・奪取、経済系 → 少数精鋭・到達）", () => {
    let differs = 0
    for (const seed of SEEDS) {
      const options = [tribeOption("tribe_expedition"), tribeOption("tribe_merchant")]
      // HP を減らして戦支度を付けない（純粋に報酬 ID の連動を見る）。
      const combat = chooseThenDrawT3A(ruinsChoiceAtT2A(configOf(M17_RULE_CONFIG, seed), options, 1), 0)
      const economy = chooseThenDrawT3A(ruinsChoiceAtT2A(configOf(M17_RULE_CONFIG, seed), options, 1), 1)
      expect(combat.chosenRuinsRewards?.A).toEqual([{ rewardId: "tribe_expedition", warPrepGranted: false }])
      expect(economy.chosenRuinsRewards?.A).toEqual([{ rewardId: "tribe_merchant", warPrepGranted: false }])
      expect(combat.chosenRuinsRewards?.B).toEqual([])
      expect(COMBAT).toContain(combat.pendingObjectiveChoice?.candidates[0].id)
      expect(ECONOMY).toContain(economy.pendingObjectiveChoice?.candidates[0].id)
      expect(combat.rngState).toBe(economy.rngState)
      if (JSON.stringify(combat.pendingObjectiveChoice) !== JSON.stringify(economy.pendingObjectiveChoice)) differs += 1
    }
    expect(differs).toBeGreaterThan(SEEDS.length / 2)
  })

  it("HP 満タンで回復付き報酬を取ると戦支度が記録され、未対応の報酬 ID でも戦闘系お題が優遇される", () => {
    const healOnly: RuinsRewardOption = { id: "test_unmapped_heal", label: "回復だけ", effects: { heal: 2 } }
    for (const seed of SEEDS) {
      const full = chooseThenDrawT3A(ruinsChoiceAtT2A(configOf(M17_RULE_CONFIG, seed), [healOnly]), 0)
      expect(full.chosenRuinsRewards?.A).toEqual([{ rewardId: "test_unmapped_heal", warPrepGranted: true }])
      expect(COMBAT).toContain(full.pendingObjectiveChoice?.candidates[0].id)
      // 傷ついた部隊なら回復になり戦支度は付かない → 連動なし（従来どおりの抽選）。
      const hurt = chooseThenDrawT3A(ruinsChoiceAtT2A(configOf(M17_RULE_CONFIG, seed), [healOnly], 1), 0)
      expect(hurt.chosenRuinsRewards?.A).toEqual([{ rewardId: "test_unmapped_heal", warPrepGranted: false }])
      const legacy = chooseThenDrawT3A(ruinsChoiceAtT2A(configOf(M16_RULE_CONFIG, seed), [healOnly], 1), 0)
      expect(hurt.pendingObjectiveChoice).toEqual(legacy.pendingObjectiveChoice)
      expect(hurt.rngState).toBe(legacy.rngState)
    }
  })

  it("未探索のとき、また凍結プリセット（M15・M16）では従来どおりの抽選・乱数消費で、履歴も記録しない", () => {
    for (const seed of SEEDS) {
      const m17 = endTurns(createInitialState("grid6x6_hex", configOf(M17_RULE_CONFIG, seed)), 4)
      const m16 = endTurns(createInitialState("grid6x6_hex", configOf(M16_RULE_CONFIG, seed)), 4)
      expect(m17.pendingObjectiveChoice).toEqual(m16.pendingObjectiveChoice)
      expect(m17.rngState).toBe(m16.rngState)
      expect(m17.chosenRuinsRewards).toBeUndefined()

      const options = [tribeOption("tribe_vanguard")]
      const m15 = chooseThenDrawT3A(ruinsChoiceAtT2A(configOf(M15_RULE_CONFIG, seed), options), 0)
      expect(m15.chosenRuinsRewards).toBeUndefined()
      const m15NoRuins = endTurns(createInitialState("grid6x6_hex", configOf(M15_RULE_CONFIG, seed)), 4)
      expect(m15.pendingObjectiveChoice).toEqual(m15NoRuins.pendingObjectiveChoice)
      expect(m15.rngState).toBe(m15NoRuins.rngState)
    }
  })
})

describe("M17-D04: 霧非漏洩", () => {
  const history = (rewards: readonly ChosenRuinsReward[]) => ({ A: [] as ChosenRuinsReward[], B: rewards })

  it("相手の報酬履歴だけが違う2状態で、観測・AI 判断が一致する（進行中・決着後）", () => {
    const base = endTurns(createInitialState("grid6x6_hex", configOf(M17_RULE_CONFIG, 20440600)), 3)
    const s1 = freezeState({ ...base, chosenRuinsRewards: history([{ rewardId: "tribe_vanguard", warPrepGranted: true }]) })
    const s2 = freezeState({ ...base, chosenRuinsRewards: history([{ rewardId: "tribe_scholars", warPrepGranted: false }]) })
    const s0 = freezeState({ ...base })
    for (const s of [s1, s2]) {
      expect(projectObservation(s, "A")).toEqual(projectObservation(s0, "A"))
      expect(JSON.stringify(projectObservation(s, "A"))).not.toMatch(/chosenRuinsRewards|tribe_vanguard|tribe_scholars/)
    }
    expect(decideAiCommand(buildAiDecisionContext(s1, "A"), "balanced")).toEqual(decideAiCommand(buildAiDecisionContext(s2, "A"), "balanced"))
    const fin1 = freezeState({ ...s1, status: "Finished", phase: "GameOver" })
    const fin2 = freezeState({ ...s2, status: "Finished", phase: "GameOver" })
    expect(projectObservation(fin1, "A")).toEqual(projectObservation(fin2, "A"))
    expect(JSON.stringify(projectObservation(fin1, "A"))).not.toMatch(/chosenRuinsRewards|tribe_vanguard/)
    // 本人の観測にも履歴そのものは載せない（RuinsExplored イベントで本人だけが知る）。
    expect(JSON.stringify(projectObservation(s1, "B"))).not.toMatch(/chosenRuinsRewards/)
  })

  it("連動した候補（ObjectiveOffered）と相手の RuinsExplored は進行中に相手へ見えない", () => {
    const seed = SEEDS[0]
    const state = ruinsChoiceAtT2A(configOf(M17_RULE_CONFIG, seed), [tribeOption("tribe_vanguard")])
    const chosen = chooseRuinsReward(state, 0)
    if (!chosen.ok) throw new Error("chooseRuinsReward failed")
    const seenByB = projectEventsForPlayer(chosen.events, "B", state, chosen.state)
    expect(seenByB.some((e) => e.kind === "RuinsExplored")).toBe(false)
    const drawn = endPlayerTurn(chosen.state)
    if (!drawn.ok) throw new Error("endPlayerTurn failed")
    const offered = drawn.events.filter((e) => e.kind === "ObjectiveOffered")
    expect(offered).toHaveLength(1)
    expect(projectEventsForPlayer(drawn.events, "B", chosen.state, drawn.state).some((e) => e.kind === "ObjectiveOffered")).toBe(false)
    const fin = freezeState({ ...drawn.state, status: "Finished", phase: "GameOver" })
    expect(projectEventsForPlayer(drawn.events, "B", chosen.state, fin).some((e) => e.kind === "ObjectiveOffered")).toBe(false)
    expect(projectObservation(drawn.state, "B").pendingObjectiveChoice).toBeNull()
  })
})

describe("M17-D04: 決定論リプレイ", () => {
  const variant: RuleSweepVariant = { id: "m17-d04", group: "custom", label: "m17-d04", description: "島の標準", fogEnabled: true, configOverrides: {} }

  it("島の対局を ReplayRecord から再生すると、報酬履歴・お題候補・最終状態が一致する", () => {
    let linkedDraws = 0
    for (const islandId of ["astral_sanctuary", "spore_veins"] as const) {
      const civ = islandId === "astral_sanctuary" ? "astral_none" : "spore_none"
      const island = { manifest: getCoreIslandManifest(islandId), civA: civ, civB: civ }
      for (const seed of SEEDS.slice(0, 6)) {
        const result = playSimMatch({ island, variant, seed, policyA: "noisy-heuristic", policyB: "noisy-heuristic" })
        const a = replayRecord(toSimReplayRecord(result, island), getCoreIslandManifest)
        const b = replayRecord(toSimReplayRecord(result, island), getCoreIslandManifest)
        const digest = (st: EngineState) =>
          JSON.stringify([st.rngState, st.chosenRuinsRewards, st.objectives, st.units, st.tiles, st.treasury, st.science, st.vpBreakdown])
        expect(a.states.map(digest)).toEqual(b.states.map(digest))
        expect(a.state.winner).toBe(result.winner)
        expect(a.state.objectives?.A.chosen?.id ?? null).toBe(result.objectivesSummary?.A.chosenId ?? null)
        for (const s of a.states) {
          if (s.phase !== "ObjectiveChoice" || s.pendingObjectiveChoice == null) continue
          const linked = linkedObjectiveIdsOf(chosenRuinsRewardsOf(s.chosenRuinsRewards, s.pendingObjectiveChoice.player))
          if (linked.size === 0) continue
          linkedDraws += 1
          expect([...linked]).toContain(s.pendingObjectiveChoice.candidates[0].id)
        }
      }
    }
    expect(linkedDraws).toBeGreaterThan(0)
  })
})

describe("M17-D04: 旧版定義のリプレイ互換", () => {
  it("objectivesByRuinsReward キーの無い旧版相当の定義は false として扱い、従来の T3 候補・乱数状態になる", () => {
    const current = getCoreIslandManifest("astral_sanctuary")
    expect(current.ruleset.baseConfig.objectivesByRuinsReward).toBe(true)
    const { objectivesByRuinsReward: _dropped, ...legacyBase } = current.ruleset.baseConfig
    const withBase = (baseConfig: object) => {
      const ruleset = { ...current.ruleset, baseConfig }
      return { ...current, ruleset: { ...ruleset, revision: computeDefinitionRevision(ruleset) } } as typeof current
    }
    const legacy = withBase(legacyBase)
    expect(Object.hasOwn(legacy.ruleset.baseConfig, "objectivesByRuinsReward")).toBe(false)
    const record = {
      schemaVersion: 1 as const,
      islandId: legacy.islandId,
      rulesetId: legacy.ruleset.id,
      rulesetRevision: computeDefinitionRevision(legacy.ruleset),
      scenarioId: legacy.scenario.id,
      scenarioRevision: computeDefinitionRevision(legacy.scenario),
      civA: "astral_none",
      civB: "astral_none",
      rngSeed: 20440501,
      commands: [{ kind: "EndPlayerTurn" as const }, { kind: "EndPlayerTurn" as const }, { kind: "EndPlayerTurn" as const }, { kind: "EndPlayerTurn" as const }],
    }
    const replayed = replayRecord(record as never, () => legacy)
    expect(replayed.state.config.objectivesByRuinsReward).toBe(false)
    // 連動なしの従来抽選: drawObjectiveCandidates と同じ候補・乱数状態になる。
    const explicitFalse = withBase({ ...legacyBase, objectivesByRuinsReward: false })
    const old = replayRecord({ ...record, rulesetRevision: explicitFalse.ruleset.revision } as never, () => explicitFalse)
    expect(JSON.stringify([replayed.state.rngState, replayed.state.pendingObjectiveChoice])).toBe(
      JSON.stringify([old.state.rngState, old.state.pendingObjectiveChoice]),
    )
  })
})
