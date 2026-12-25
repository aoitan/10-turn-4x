// M14-WP4: 3島＋classic_mediterranean の Core データ定義。
//  1. 4 マニフェストの静的検証・点対称
//  2. classic_mediterranean / 島1 と M10_RULE_CONFIG + grid6x6_hex の全25文明組合せ × 固定シードの逐次完全一致
//  3. 旧5盤面（BOARD_IDS）の回帰（凍結ダイジェスト）
//  4. 全4島のリプレイ（パスのみ・通常コマンド・遺跡選択・終局・接頭辞復元）
//  5. 島3専用の小型フィクスチャ（紋章上限・重複・複数遺跡キュー・入力順入替不変性）
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  CIVILIZATION_IDS,
  applyCivilizationsToConfig,
  applyCommand,
  chooseRuinsReward,
  createInitialState,
  createInitialStateFromIsland,
  endPlayerTurn,
  getAvailableAttacks,
  getAvailableMoves,
  getAvailableRangedTargets,
  getAvailableRecruitTiles,
  projectObservation,
  replayRecord,
  simulateAiMatch,
  stepAiPlayer,
  stepUnit,
} from "../../src/core/engine.ts"
import type { AiProfile, EngineState } from "../../src/core/engine.ts"
import { getEffectiveRecruitCostBreakdown, stableTreasuryOf } from "../../src/core/economy.ts"
import { resolveStackGroups } from "../../src/core/effects.ts"
import type { ModifierInput } from "../../src/core/effects.ts"
import { connectedEmpireSources } from "../../src/core/effect-sources.ts"
import type { GameEvent } from "../../src/core/events.ts"
import { computeDefinitionRevision } from "../../src/core/extension-types.ts"
import type { CoreIslandManifest, ReplayCommand, ReplayRecord, ScenarioDefinition } from "../../src/core/extension-types.ts"
import { validateCoreIslandManifest } from "../../src/core/island-validator.ts"
import { ASTRAL_CIVILIZATION_OF_CLASSIC } from "../../src/core/islands/astral-sanctuary.ts"
import { sealScenario } from "../../src/core/islands/classic-mediterranean.ts"
import { CORE_ISLAND_MANIFESTS, ISLAND_IDS, getCoreIslandManifest } from "../../src/core/islands/index.ts"
import { SPORE_RUINS_POOL, SPORE_VEINS_RULESET } from "../../src/core/islands/spore-veins.ts"
import { getBoardPreset, isMirrorSymmetric } from "../../src/core/map-graph.ts"
import { computeSupplyReach, recomputeAllSupply } from "../../src/core/supply.ts"
import type { BoardPreset } from "../../src/core/map-graph.ts"
import { applyRuinsRewardOption as _unused, drawRuinsCandidates, ruinsOptionFromDefinition } from "../../src/core/ruins.ts"
import { freezeState } from "../../src/core/resolver.ts"
import { M10_RULE_CONFIG, M16_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import { BOARD_IDS, UNIT_IDS } from "../../src/core/types.ts"
import type { PlayerId, TileId, UnitCommand } from "../../src/core/types.ts"

void _unused

// ---------------------------------------------------------------------------------------------
// 共通ヘルパー
// ---------------------------------------------------------------------------------------------

const MANIFESTS: readonly CoreIslandManifest[] = ISLAND_IDS.map((id) => CORE_ISLAND_MANIFESTS[id])

/** 許容差分（島・Ruleset・Scenario ID、紋章・発生元種別・資源スロット/アーキタイプの追加フィールド）を落として比較用に正規化する。 */
const ADDITIVE_KEYS = new Set([
  "board",
  "config",
  "rulesetDef",
  "islandId",
  "scenarioId",
  "civilizationIds",
  "factionEmblems",
  "resourceSlotId",
  "archetypeId",
  "sourceKind",
  "instantEffects",
  "ownEmblems",
  "opponentEmblems",
])
const norm = (value: unknown): unknown => JSON.parse(JSON.stringify(value, (k, v: unknown) => (ADDITIVE_KEYS.has(k) ? undefined : v)) ?? "null")

const reflection36 = new Map<TileId, TileId>(Array.from({ length: 36 }, (_, t) => [t, 35 - t]))

const END: ReplayCommand = { kind: "EndPlayerTurn" }
const run = (state: EngineState, command: ReplayCommand) => (command.kind === "EndPlayerTurn" ? endPlayerTurn(state) : applyCommand(state, command))

function recordOf(
  manifest: CoreIslandManifest,
  civA: string,
  civB: string,
  rngSeed: number,
  commands: readonly ReplayCommand[],
): ReplayRecord {
  return {
    schemaVersion: 1,
    islandId: manifest.islandId,
    rulesetId: manifest.ruleset.id,
    rulesetRevision: computeDefinitionRevision(manifest.ruleset),
    scenarioId: manifest.scenario.id,
    scenarioRevision: computeDefinitionRevision(manifest.scenario),
    civA,
    civB,
    rngSeed,
    commands,
  }
}

/** コマンド列を実プレイ（エンジン直呼び）で進め、全接頭辞の状態を返す。拒否されたら失敗。 */
function playLive(manifest: CoreIslandManifest, civA: string, civB: string, seed: number, commands: readonly ReplayCommand[]) {
  let state = createInitialStateFromIsland(manifest, { civA, civB, rngSeed: seed })
  const states: EngineState[] = [state]
  const events: GameEvent[][] = []
  commands.forEach((c, i) => {
    const r = run(state, c)
    if (!r.ok) throw new Error(`live ${i} ${c.kind} 拒否: ${r.reason}`)
    state = r.state
    states.push(state)
    events.push([...r.events])
  })
  return { states, events, record: recordOf(manifest, civA, civB, seed, commands) }
}

/** AI の1手ずつで終局まで進め、コマンド列・状態列を記録する。 */
function playAiGame(manifest: CoreIslandManifest, civA: string, civB: string, seed: number, profile: AiProfile) {
  let state = createInitialStateFromIsland(manifest, { civA, civB, rngSeed: seed })
  const states: EngineState[] = [state]
  const commands: ReplayCommand[] = []
  for (let i = 0; i < 2000 && state.status === "Playing"; i++) {
    const out = stepAiPlayer(state, { profile })
    expect(out.advanced).toBe(true)
    commands.push((out.decision as NonNullable<typeof out.decision>).command)
    state = out.state
    states.push(state)
  }
  return { states, commands, record: recordOf(manifest, civA, civB, seed, commands) }
}

const civIdsOf = (m: CoreIslandManifest): string[] => Object.keys(m.ruleset.civilizations)

// ---------------------------------------------------------------------------------------------
// 1. 静的検証・点対称
// ---------------------------------------------------------------------------------------------

describe("M14-WP4 ①: 4 マニフェストの静的検証と点対称", () => {
  it("ISLAND_IDS・CORE_ISLAND_MANIFESTS・getCoreIslandManifest が4島を束ね、未知 ID は RangeError", () => {
    expect([...ISLAND_IDS]).toEqual(["classic_mediterranean", "astral_sanctuary", "ferro_cogs", "spore_veins"])
    expect(Object.keys(CORE_ISLAND_MANIFESTS).sort()).toEqual([...ISLAND_IDS].sort())
    for (const id of ISLAND_IDS) {
      expect(getCoreIslandManifest(id)).toBe(CORE_ISLAND_MANIFESTS[id])
      expect(CORE_ISLAND_MANIFESTS[id].islandId).toBe(id)
    }
    expect(() => getCoreIslandManifest("no_such_island")).toThrow(RangeError)
    expect(() => getCoreIslandManifest("toString")).toThrow(RangeError)
  })

  for (const manifest of MANIFESTS) {
    describe(manifest.islandId, () => {
      it("validateCoreIslandManifest を通り、revision が内容ハッシュと一致し、各文明5種を持つ", () => {
        expect(() => validateCoreIslandManifest(manifest)).not.toThrow()
        expect(manifest.ruleset.revision).toBe(computeDefinitionRevision(manifest.ruleset))
        expect(manifest.scenario.revision).toBe(computeDefinitionRevision(manifest.scenario))
        expect(civIdsOf(manifest)).toHaveLength(5)
        expect(manifest.ruleset.ruinsPool).toHaveLength(5)
        expect(manifest.ruleset.baseConfig.ruinsChoiceEnabled).toBe(true)
        expect(manifest.ruleset.baseConfig.ruinsCandidateCount).toBe(3)
      })

      it("isMirrorSymmetric（盤面・首都・領有・初期部隊）＋資源スロット・初期道路も点対称", () => {
        const state = createInitialStateFromIsland(manifest, { civA: civIdsOf(manifest)[0], civB: civIdsOf(manifest)[0] })
        const board: BoardPreset = { ...state.board, mirrorMap: reflection36 }
        expect(isMirrorSymmetric(board)).toBe(true)
        const slots = manifest.scenario.resourceSlots
        for (const [t, slot] of Object.entries(slots)) expect(slots[35 - Number(t)], `slot ${t}`).toBe(slot)
        const roads = new Map(manifest.scenario.initialRoads.map((r) => [r.tileId, r.traffic]))
        for (const [t, traffic] of roads) expect(roads.get(35 - t), `road ${t}`).toBe(traffic)
      })
    })
  }

  it("classic_mediterranean・島1の Scenario は grid6x6_hex 盤面プリセットと同一（地形・特徴・首都・領有・部隊・資源配置）", () => {
    const preset = getBoardPreset("grid6x6_hex")
    for (const id of ["classic_mediterranean", "astral_sanctuary"] as const) {
      const sc = CORE_ISLAND_MANIFESTS[id].scenario
      if (sc.graph.kind !== "hex") throw new Error("hex 盤面のはず")
      expect(sc.graph.terrain).toEqual(preset.graph.tileIds.map((t) => preset.graph.getTerrain(t)))
      expect(sc.graph.landFeatures).toEqual(preset.graph.tileIds.map((t) => preset.graph.getLandFeature(t)))
      expect(sc.capitals).toEqual(preset.capitals)
      expect(sc.initialUnits).toEqual(preset.initialUnits)
      expect(sc.initialRoads).toEqual([])
      const owned = (p: PlayerId): number[] => preset.graph.tileIds.filter((t) => preset.initialOwners.get(t) === p)
      expect(sc.initialOwners?.A).toEqual(owned("A"))
      expect(sc.initialOwners?.B).toEqual(owned("B"))
      expect(sc.resourceSlots).toEqual(preset.defaultResourceVariants)
    }
  })

  it("島1・classic は M10_RULE_CONFIG・M10 のユニット値と同一。島1の文明は島固有 ID・stackKey（econ -6 / sci -4）", () => {
    for (const id of ["classic_mediterranean", "astral_sanctuary"] as const) {
      const rs = CORE_ISLAND_MANIFESTS[id].ruleset
      expect(rs.baseConfig).toEqual(M16_RULE_CONFIG)
      expect(rs.unitArchetypes.default).toMatchObject({ maxHp: 4, attackPower: 3, moveLimit: 3, rangedAttackPower: 2, rangedCounterPower: 2, recruitCost: 8 })
    }
    const astral = CORE_ISLAND_MANIFESTS.astral_sanctuary.ruleset.civilizations
    expect(Object.keys(astral)).toEqual(["astral_none", "astral_military", "astral_economic", "astral_science", "astral_scout"])
    expect(astral.astral_economic.effects).toEqual([{ kind: "VictoryThresholdMod", target: "econTreasury", delta: -6, stackKey: "civ_econ_threshold" }])
    expect(astral.astral_science.effects).toEqual([{ kind: "VictoryThresholdMod", target: "finalTechCost", delta: -4, stackKey: "civ_sci_threshold" }])
  })

  it("島2: 鉄橋2マスは Land＋初期道路（traffic 1）、重装低機動の値・施設費・勝利閾値・工業三択5種・資源3種（明示 stackKey・各 Mod <= 2）", () => {
    const { ruleset, scenario } = CORE_ISLAND_MANIFESTS.ferro_cogs
    if (scenario.graph.kind !== "hex") throw new Error("hex 盤面のはず")
    expect([scenario.graph.terrain[15], scenario.graph.terrain[20]]).toEqual(["Land", "Land"])
    expect(scenario.initialRoads).toEqual([
      { tileId: 15, traffic: 1 },
      { tileId: 20, traffic: 1 },
    ])
    const state = createInitialStateFromIsland(CORE_ISLAND_MANIFESTS.ferro_cogs, { civA: "ferro_none", civB: "ferro_none" })
    expect([state.tiles[15].hasRoad, state.tiles[15].traffic, state.tiles[20].hasRoad, state.tiles[20].traffic]).toEqual([true, 1, true, 1])
    // WP-5 確定値（M14-Q01 / M14-Q02）。baseConfig と既定アーキタイプは同値。
    const unit = { maxHp: 7, attackPower: 4, moveLimit: 3, rangedAttackPower: 3, rangedCounterPower: 2, recruitCost: 6 }
    expect(ruleset.unitArchetypes.default).toMatchObject(unit)
    expect(ruleset.baseConfig).toMatchObject({
      initialHp: unit.maxHp,
      attackPower: unit.attackPower,
      moveLimit: unit.moveLimit,
      rangedAttackPower: unit.rangedAttackPower,
      rangedCounterPower: unit.rangedCounterPower,
      recruitCost: unit.recruitCost,
      roadThreshold: 1,
      economicFacilityCost: 5,
      scienceFacilityCost: 6,
      defenseFacilityCost: 3,
      economicFacilityIncome: 1,
      scienceFacilityOutput: 1,
      economicVictoryTiles: 7,
      economicVictoryTreasury: 136,
      medievalTechCost: 38,
    })
    expect(ruleset.techOverrides.costs.Medieval).toBe(38)
    expect(ruleset.civilizations.ferro_scout.effects).toEqual([
      { kind: "FirstStepScout", mode: "first_step_once" },
      { kind: "VictoryThresholdMod", target: "finalTechCost", delta: -4, stackKey: "civ_scout_signal" },
    ])
    expect(ruleset.ruinsPool.map((o) => o.effects)).toEqual([
      [{ kind: "GrantTreasury", amount: 8 }],
      [{ kind: "GrantScience", amount: 8 }],
      [{ kind: "GrantTreasury", amount: 4 }, { kind: "HealActorUnit", amount: 4 }],
      [{ kind: "GrantTreasury", amount: 4 }, { kind: "GrantScience", amount: 4 }],
      [{ kind: "GrantTreasury", amount: 6 }, { kind: "HealActorUnit", amount: 2 }],
    ])
    expect(ruleset.emblemOverflowFallback).toEqual([{ kind: "GrantTreasury", amount: 4 }, { kind: "GrantScience", amount: 4 }])
    const slots = [...new Set(Object.values(scenario.resourceSlots))].sort()
    expect(slots).toEqual(["coal_pit", "heavy_furnace", "pressure_vein"])
    for (const slot of slots) {
      const effects = ruleset.tileSpecs[slot].effects
      expect(effects.length).toBeGreaterThan(0)
      expect(effects.length).toBeLessThanOrEqual(2)
      for (const e of effects) expect((e as { stackKey?: string }).stackKey).toMatch(/\S/)
    }
    const civ = ruleset.civilizations
    expect(civ.ferro_economic.effects).toEqual([{ kind: "VictoryThresholdMod", target: "econTreasury", delta: -8, stackKey: "civ_econ_threshold" }])
    expect(civ.ferro_science.effects).toEqual([{ kind: "VictoryThresholdMod", target: "finalTechCost", delta: -2, stackKey: "civ_sci_threshold" }])
    for (const c of Object.values(civ)) expect(c.effects.length).toBeLessThanOrEqual(2)
  })

  it("島3: ユニット共通キーワード・胞子森・資源3種・変異紋章5種・5文明が仕様どおり", () => {
    const { ruleset, scenario } = CORE_ISLAND_MANIFESTS.spore_veins
    expect(ruleset.unitArchetypes.default.effects).toEqual([
      { kind: "TerrainRegenerate", feature: "Forest", amount: 1 },
      { kind: "CaptureHeal", amount: 1 },
    ])
    expect(ruleset.tileSpecs["feature:Forest"].effects).toEqual([
      { kind: "CombatDefMod", delta: 1, appliesTo: "first_and_ranged_counter", scope: "tile", stackKey: "spore_forest_def" },
      { kind: "RoadThresholdOverride", threshold: 1, stackKey: "spore_forest_road" },
    ])
    expect([...new Set(Object.values(scenario.resourceSlots))].sort()).toEqual(["spore_chitin", "spore_nectar", "spore_sac"])
    expect(ruleset.tileSpecs.spore_nectar.effects).toEqual([
      { kind: "YieldMod", currency: "treasury", connected: 2, enclave: 1, scope: "tile", stackKey: "nectar_yield" },
      { kind: "AutoHealMod", delta: 1, scope: "connectedEmpire", stackKey: "nectar_heal" },
    ])
    expect(ruleset.tileSpecs.spore_sac.effects).toEqual([
      { kind: "FirstArrivalYieldMod", currency: "science", amount: 2, scope: "tile", stackKey: "spore_sac_first" },
      { kind: "YieldMod", currency: "science", connected: 1, enclave: 0, scope: "tile", stackKey: "spore_sac_sci" },
    ])
    expect(ruleset.tileSpecs.spore_chitin.effects).toEqual([
      { kind: "ConnectedCostDiscount", target: "recruit", discount: 2, stackKey: "spore_chitin_recruit" },
      { kind: "CombatDefMod", delta: 1, scope: "connectedEmpire", stackKey: "spore_chitin_def" },
    ])
    expect(ruleset.ruinsPool.map((o) => o.id)).toEqual(["spore_shell", "spore_pulse", "spore_crystal", "spore_root", "spore_fang"])
    expect(ruleset.emblemOverflowFallback).toEqual([{ kind: "GrantTreasury", amount: 4 }, { kind: "GrantScience", amount: 4 }])
    expect(Object.keys(ruleset.civilizations)).toEqual(["spore_none", "spore_military", "spore_economic", "spore_science", "spore_scout"])
    // WP-5 確定値（M14-Q01 / M14-Q02）
    expect(ruleset.civilizations.spore_military.effects).toEqual([{ kind: "IgnoreTerrainDefense", amount: 1, stackKey: "civ_venom_ignore_terrain" }])
    expect(ruleset.baseConfig).toMatchObject({ economicVictoryTiles: 9, economicVictoryTreasury: 100 })
  })
})

// ---------------------------------------------------------------------------------------------
// 2. 旧実装（M10_RULE_CONFIG + grid6x6_hex）との逐次完全一致（全25文明組合せ × 固定シード）
// ---------------------------------------------------------------------------------------------

const PROBES: readonly UnitCommand[] = [
  { kind: "StepMove", unitId: "A0", toTile: 0 },
  { kind: "StepMove", unitId: "A1", toTile: 7 },
  { kind: "StepMove", unitId: "B1", toTile: 35 },
  { kind: "MeleeAttack", unitId: "A1", targetTile: 17 },
  { kind: "RangedAttack", unitId: "B0", targetTile: 0 },
  { kind: "Recruit", targetTile: 0 },
  { kind: "Recruit" },
  { kind: "UnlockTech", tech: "Medieval" },
  { kind: "UnlockTech", tech: "Combat" },
  { kind: "BuildFacility", unitId: "A0", facility: "Defense" },
  { kind: "AdditionalResearch" },
  { kind: "ChooseRuinsReward", choiceIndex: 0 },
  { kind: "ChooseRuinsReward", choiceIndex: 9 },
]

/** 旧状態 L と島状態 I が、許容差分を除いて完全一致することを検証する（状態・観測・合法手・拒否理由・探針の遷移）。 */
function expectSameState(L: EngineState, I: EngineState, tag: string): void {
  expect(norm(I), `${tag} state`).toEqual(norm(L))
  expect(I.rngState, `${tag} rng`).toBe(L.rngState)
  expect(norm(I.pendingRuinsChoices), `${tag} pending`).toEqual(norm(L.pendingRuinsChoices))
  for (const viewer of ["A", "B"] as const) {
    expect(norm(projectObservation(I, viewer)), `${tag} obs ${viewer}`).toEqual(norm(projectObservation(L, viewer)))
  }
  for (const id of UNIT_IDS) {
    expect(getAvailableMoves(I, id), `${tag} moves ${id}`).toEqual(getAvailableMoves(L, id))
    expect(getAvailableAttacks(I, id), `${tag} attacks ${id}`).toEqual(getAvailableAttacks(L, id))
    expect(getAvailableRangedTargets(I, id), `${tag} ranged ${id}`).toEqual(getAvailableRangedTargets(L, id))
  }
  expect(getAvailableRecruitTiles(I), `${tag} recruit`).toEqual(getAvailableRecruitTiles(L))
  for (const probe of PROBES) {
    const lr = applyCommand(L, probe)
    const ir = applyCommand(I, probe)
    expect(ir.ok, `${tag} probe ${JSON.stringify(probe)}`).toBe(lr.ok)
    if (!lr.ok && !ir.ok) {
      expect(ir.reason, `${tag} reason ${JSON.stringify(probe)}`).toBe(lr.reason)
      expect(ir.detail, `${tag} detail ${JSON.stringify(probe)}`).toBe(lr.detail)
      expect(ir.state).toBe(I)
    } else if (lr.ok && ir.ok) {
      expect(norm(ir.events), `${tag} probe events ${JSON.stringify(probe)}`).toEqual(norm(lr.events))
      expect(norm(ir.state), `${tag} probe state ${JSON.stringify(probe)}`).toEqual(norm(lr.state))
    }
  }
}

/**
 * §4.5.3 の比較単位: 旧状態 L の AI 決定（拒否された試行を含む）を同じコマンド列として島状態 I へ与え、操作ごとに照合する。
 * （AI の評価自体が文明効果を読むかは WP-3 の責務のため、ここでは AI を両側で独立に走らせない。）
 */
function lockstep(L0: EngineState, I0: EngineState, profile: AiProfile, tag: string): number {
  let L = L0
  let I = I0
  expectSameState(L, I, `${tag} init`)
  let steps = 0
  while (L.status === "Playing" && steps < 1500) {
    const lo = stepAiPlayer(L, { profile })
    const at = `${tag} #${steps}`
    // 拒否された試行は島側でも同じ理由で拒否され、状態は変わらない
    for (const rej of lo.rejections) {
      const r = run(I, rej.command)
      expect(r.ok, `${at} 拒否の再現 ${JSON.stringify(rej.command)}`).toBe(false)
      if (!r.ok) expect(r.reason, `${at} 拒否理由`).toBe(rej.reason)
      expect(r.state, `${at} 拒否で状態不変`).toBe(I)
    }
    const command =
      lo.decision?.command ??
      (L.phase === "RuinsRewardChoice"
        ? ({ kind: "ChooseRuinsReward", choiceIndex: 0 } as const)
        : L.phase === "ObjectiveChoice"
          ? ({ kind: "ChooseObjective", choiceIndex: 0 } as const)
          : END)
    const io = run(I, command)
    expect(io.ok, `${at} ok ${JSON.stringify(command)}`).toBe(lo.advanced)
    if (io.ok) expect(norm(io.events), `${at} events`).toEqual(norm(lo.events))
    L = lo.state
    I = io.state
    expectSameState(L, I, at)
    steps++
  }
  expect(I.status, `${tag} 終局`).toBe("Finished")
  expect(I.status).toBe(L.status)
  expectSameState(L, I, `${tag} final`)
  return steps
}

const PARITY_RUNS: readonly { readonly seed: number; readonly profile: AiProfile }[] = [
  { seed: M10_RULE_CONFIG.rngSeed, profile: "balanced" },
  { seed: 7, profile: "aggressive" },
]

// M14-A1-m3: 島2の鉄橋（初期道路）の開通前後を、同一の盤面・領有・部隊配置で比べる（initialRoads: [] の比較フィクスチャ）。
describe("M14-A1-m3: ferro_cogs の鉄橋 initialRoads あり／なし（同一盤面・領有・部隊）の補給 BFS と経済勝利", () => {
  const ferro = CORE_ISLAND_MANIFESTS.ferro_cogs
  const ironBridges = ferro.scenario.initialRoads
  const withRoads = (initialRoads: ScenarioDefinition["initialRoads"]): CoreIslandManifest => {
    const { revision: _r, ...body } = ferro.scenario
    return { ...ferro, scenario: sealScenario({ ...body, initialRoads }) }
  }
  // A は初期領有 1・2・8 に加えて 0 と橋の対岸 27・28・32 を領有し、資金を経済勝利の必要額以上にする（B の部隊は 33・34 のまま）。
  const setup = (initialRoads: ScenarioDefinition["initialRoads"]): EngineState => {
    const s = createInitialStateFromIsland(withRoads(initialRoads), { civA: "ferro_none", civB: "ferro_none" })
    const tiles = { ...s.tiles }
    for (const t of [0, 27, 28, 32]) tiles[t] = { ...tiles[t], owner: "A" }
    const connectedTiles = recomputeAllSupply(s.board.graph, tiles, s.units, s.board.capitals)
    // 島2は economicExcludeCapturedTiles なので、追加の領有は A の自力開拓（初回領有者 A）として記録する。
    const tileFirstOwner = { ...(s.tileFirstOwner ?? {}), 0: "A" as const, 27: "A" as const, 28: "A" as const, 32: "A" as const }
    return freezeState({ ...s, tiles, connectedTiles, tileFirstOwner, treasury: { ...s.treasury, A: 200 } })
  }

  it("前提: 両フィクスチャは初期道路だけが違い（同一の領有・部隊）、鉄橋 15・20 の開通状態が異なる", () => {
    expect(ironBridges.map((r) => r.tileId)).toEqual([15, 20])
    const bridged = setup(ironBridges)
    const bare = setup([])
    expect(bridged.units).toEqual(bare.units)
    expect(Object.values(bridged.tiles).map((t) => t.owner)).toEqual(Object.values(bare.tiles).map((t) => t.owner))
    expect([bridged.tiles[15].hasRoad, bridged.tiles[20].hasRoad]).toEqual([true, true])
    expect([bare.tiles[15].hasRoad, bare.tiles[20].hasRoad, bare.tiles[15].traffic, bare.tiles[20].traffic]).toEqual([false, false, 0, 0])
    expect(() => validateCoreIslandManifest(withRoads([]))).not.toThrow()
  })

  it("鉄橋の初期道路があると A の補給 BFS が 8→15→20→27 と対岸へ届き（接続自領 27・28・32）、なければ対岸は飛び地になる", () => {
    const bridged = setup(ironBridges)
    const bare = setup([])
    const enemyOfA = new Set([bridged.units.B0.pos, bridged.units.B1.pos])
    expect(computeSupplyReach(bridged.board.graph, bridged.tiles, enemyOfA, 2, "A")).toEqual([0, 1, 2, 8, 15, 20, 27, 28, 32])
    expect(computeSupplyReach(bare.board.graph, bare.tiles, enemyOfA, 2, "A")).toEqual([0, 1, 2, 8])
    expect(bridged.connectedTiles.A).toEqual([0, 1, 2, 8, 27, 28, 32])
    expect(bare.connectedTiles.A).toEqual([0, 1, 2, 8])
  })

  it("経済勝利の接続数（必要 7）: 鉄橋ありはラウンド末に A の経済勝利、なしは接続 4 で続行", () => {
    expect(ferro.ruleset.baseConfig.economicVictoryTiles).toBe(7)
    const bridged = setup(ironBridges)
    const bare = setup([])
    expect(projectObservation(bridged, "God").economicConnectedCounts.A).toBe(7)
    expect(projectObservation(bare, "God").economicConnectedCounts.A).toBe(4)
    expect(bridged.treasury.A).toBeGreaterThanOrEqual(ferro.ruleset.baseConfig.economicVictoryTreasury)
    // roundEndVictory（M10 系）では、A の手番末に経済勝利をロックインし、同ラウンドの B の手番末で決着する。
    const round = (s: EngineState): EngineState => {
      const a = endPlayerTurn(s)
      if (!a.ok) throw new Error(a.reason)
      const b = endPlayerTurn(a.state)
      if (!b.ok) throw new Error(b.reason)
      return b.state
    }
    expect(round(bridged)).toMatchObject({ status: "Finished", winner: "WinnerA", victoryReason: "EconomicVictory" })
    const after = round(bare)
    expect(after.status).toBe("Playing")
    expect(after.connectedTiles.A).toEqual([0, 1, 2, 8])
  })
})

describe("M14-WP4 ②: classic_mediterranean / 島1 と M10_RULE_CONFIG + grid6x6_hex の逐次完全一致（25文明組合せ × 固定シード）", () => {
  for (const islandId of ["classic_mediterranean", "astral_sanctuary"] as const) {
    describe(islandId, () => {
      const manifest = CORE_ISLAND_MANIFESTS[islandId]
      const civOf = (classicId: string): string => (islandId === "astral_sanctuary" ? ASTRAL_CIVILIZATION_OF_CLASSIC[classicId] : classicId)

      it("初期状態: 資源スロットが旧 defaultResourceVariants と一致し、初期道路なし・紋章空・島メタデータを持つ", () => {
        const I = createInitialStateFromIsland(manifest, { civA: civOf("none"), civB: civOf("none") })
        const L = createInitialState("grid6x6_hex", M16_RULE_CONFIG)
        for (const t of L.board.graph.tileIds) {
          if (L.tiles[t].feature !== "Resource") continue
          expect(I.tiles[t].resourceSlotId, `tile ${t}`).toBe(L.config.resourceVariants[t] ?? "Resource")
        }
        expect(I.factionEmblems).toEqual({ A: [], B: [] })
        expect(I.islandId).toBe(islandId)
        expectSameState(L, I, "initial")
      })

      for (const a of CIVILIZATION_IDS) {
        for (const b of CIVILIZATION_IDS) {
          it(`文明 ${a} × ${b}（${PARITY_RUNS.map((r) => `seed ${r.seed}/${r.profile}`).join("、")}）`, () => {
            for (const { seed, profile } of PARITY_RUNS) {
              const cfg = createRuleConfig({ ...applyCivilizationsToConfig(M16_RULE_CONFIG, { A: a, B: b }), rngSeed: seed })
              const L = createInitialState("grid6x6_hex", cfg)
              const I = createInitialStateFromIsland(manifest, { civA: civOf(a), civB: civOf(b), rngSeed: seed })
              const steps = lockstep(L, I, profile, `${islandId}/${a}-${b}/${seed}`)
              expect(steps).toBeGreaterThan(0)
            }
          })
        }
      }
    })
  }
})

// ---------------------------------------------------------------------------------------------
// 3. 旧5盤面（BOARD_IDS）回帰
// ---------------------------------------------------------------------------------------------

describe("M14-WP4 ③: 旧5盤面（BOARD_IDS）の回帰（WP-1 直前の凍結ダイジェストと一致）", () => {
  const golden = JSON.parse(readFileSync(new URL("./fixtures/m14-legacy-golden.json", import.meta.url), "utf8")) as Record<string, string>
  const fnv = (s: string): string => {
    let h = 0x811c9dc5
    for (const byte of new TextEncoder().encode(s)) {
      h ^= byte
      h = Math.imul(h, 0x01000193) >>> 0
    }
    return h.toString(16).padStart(8, "0")
  }
  const NEW_OBSERVATION_KEYS = new Set(["ownEmblems", "opponentEmblems", "resourceSlotId"])
  const digest = (r: ReturnType<typeof simulateAiMatch>): string => {
    const { board: _b, config: _c, ...rest } = r.state
    return fnv(
      JSON.stringify(
        {
          e: r.events,
          s: rest,
          d: r.decisions.map((d) => [d.command, d.score]),
          oa: projectObservation(r.state, "A"),
          ob: projectObservation(r.state, "B"),
        },
        (k, v: unknown) => (NEW_OBSERVATION_KEYS.has(k) ? undefined : v),
      ),
    )
  }

  it("5盤面 × M10_RULE_CONFIG の AI 対戦ダイジェストが一致し、島の追加後も5盤面の定義が増減しない", () => {
    expect([...BOARD_IDS]).toHaveLength(5)
    for (const b of BOARD_IDS) {
      expect(digest(simulateAiMatch({ boardId: b, config: M10_RULE_CONFIG })), b).toBe(golden[`M10_RULE_CONFIG/${b}`])
    }
  })

  it("旧経路の状態へ M14 の島フィールドを足さない（rulesetDef・islandId・紋章・アーキタイプなし）", () => {
    for (const b of BOARD_IDS) {
      const s = createInitialState(b, M10_RULE_CONFIG)
      expect(s.rulesetDef).toBeUndefined()
      expect(s.islandId).toBeUndefined()
      expect(s.factionEmblems).toBeUndefined()
    }
  })
})

// ---------------------------------------------------------------------------------------------
// 4. 全4島のリプレイ・接頭辞復元
// ---------------------------------------------------------------------------------------------

/** 接頭辞復元の契約: 同じ長さの位置の状態・観測・pendingRuinsChoices・factionEmblems・fog・rngState が元プレイの記録と一致。 */
function expectPrefixReconstruction(live: { states: readonly EngineState[]; record: ReplayRecord }, positions: readonly number[], tag: string): void {
  const full = replayRecord(live.record, getCoreIslandManifest)
  expect(full.states).toHaveLength(live.states.length)
  for (const k of positions) {
    const prefix = replayRecord({ ...live.record, commands: live.record.commands.slice(0, k) }, getCoreIslandManifest).state
    const original = live.states[k]
    const at = `${tag} @${k}`
    expect(prefix.pendingRuinsChoices, `${at} pendingRuinsChoices`).toEqual(original.pendingRuinsChoices)
    expect(prefix.factionEmblems, `${at} factionEmblems`).toEqual(original.factionEmblems)
    expect(prefix.fog, `${at} fog`).toEqual(original.fog)
    expect(prefix.rngState, `${at} rngState`).toBe(original.rngState)
    expect(norm(prefix), `${at} state`).toEqual(norm(original))
    expect(full.states[k].rngState, `${at} 通し再生の rngState`).toBe(original.rngState)
    expect(norm(full.states[k]), `${at} 通し再生`).toEqual(norm(original))
    for (const viewer of ["A", "B"] as const) {
      expect(projectObservation(prefix, viewer), `${at} obs ${viewer}`).toEqual(projectObservation(original, viewer))
    }
  }
  expect(norm(full.state)).toEqual(norm(live.states[live.states.length - 1]))
}

describe("M14-WP4 ④: 全4島のパスのみ・通常コマンド・遺跡選択・終局・リプレイ・接頭辞復元", () => {
  for (const manifest of MANIFESTS) {
    describe(manifest.islandId, () => {
      const ids = civIdsOf(manifest)
      const [none, military, economic, science, scout] = ids

      it("パスのみの手番: T3 のお題選択を含む22コマンドで10ターン完了し、VP 決着。全接頭辞が再構成できる", () => {
        const obj0: ReplayCommand = { kind: "ChooseObjective", choiceIndex: 0 }
        const commands: ReplayCommand[] = [END, END, END, END, obj0, END, obj0, ...Array.from({ length: 15 }, () => END)]
        const live = playLive(manifest, none, military, 1234, commands)
        const last = live.states[live.states.length - 1]
        expect(last.status).toBe("Finished")
        expect(last.phase).toBe("GameOver")
        expectPrefixReconstruction(live, [0, 1, 2, 10, 21, 22], "pass")
      })

      it("遺跡選択: 領有確定で RuinsRewardChoice に入り、選択後に手番が進む。接頭辞でも保留キュー・RNG・霧が再構成できる", () => {
        const obj0: ReplayCommand = { kind: "ChooseObjective", choiceIndex: 0 }
        const commands: ReplayCommand[] = [
          { kind: "StepMove", unitId: "A1", toTile: 6 },
          END,
          { kind: "ChooseRuinsReward", choiceIndex: 1 },
          END,
          END,
          END,
          obj0,
          END,
          obj0,
          ...Array.from({ length: 15 }, () => END),
        ]
        const live = playLive(manifest, economic, science, 99, commands)
        expect(live.states[2].phase).toBe("RuinsRewardChoice")
        expect(live.states[2].pendingRuinsChoices).toHaveLength(1)
        expect(live.states[2].pendingRuinsChoices[0].candidates).toHaveLength(3)
        expect(live.states[2].rngState).not.toBe(live.states[1].rngState)
        expect(live.states[3].phase).toBe("PlayerTurn")
        expect(live.states[3].activePlayer).toBe("B")
        expect(live.states[3].pendingRuinsChoices).toHaveLength(0)
        expect(live.states[3].tiles[6].ruinsExplored).toBe(true)
        expect(live.states[3].rngState).toBe(live.states[2].rngState)
        expect(live.states[live.states.length - 1].status).toBe("Finished")
        expectPrefixReconstruction(live, [0, 1, 2, 3, 4, 12, live.states.length - 1], "ruins")
      })

      for (const [seed, profile, civA, civB] of [
        [20261129, "balanced", none, scout],
        [31, "aggressive", military, economic],
      ] as const) {
        it(`通常コマンド（AI 全手）で終局し、ReplayRecord の通し再生・接頭辞再生が元プレイと完全一致（seed ${seed} / ${profile}）`, () => {
          const live = playAiGame(manifest, civA, civB, seed, profile)
          expect(live.states[live.states.length - 1].status).toBe("Finished")
          const n = live.commands.length
          const phaseChanged = live.states.flatMap((s, k) => (s.phase !== "PlayerTurn" ? [k] : []))
          const positions = [...new Set([0, 1, 2, 3, ...phaseChanged, ...Array.from({ length: Math.ceil(n / 9) }, (_, i) => i * 9), n - 1, n])]
          expectPrefixReconstruction(live, positions, `${manifest.islandId}/${seed}`)
        })
      }

      it("リプレイの照合: 改訂ハッシュ・ID 不一致、拒否されるコマンドは RangeError", () => {
        const base = recordOf(manifest, none, none, 5, [END])
        expect(() => replayRecord(base, getCoreIslandManifest)).not.toThrow()
        expect(() => replayRecord({ ...base, rulesetRevision: "00000000" }, getCoreIslandManifest)).toThrow(RangeError)
        expect(() => replayRecord({ ...base, scenarioRevision: "00000000" }, getCoreIslandManifest)).toThrow(RangeError)
        expect(() => replayRecord({ ...base, rulesetId: "other" }, getCoreIslandManifest)).toThrow(RangeError)
        expect(() => replayRecord({ ...base, commands: [{ kind: "ChooseRuinsReward", choiceIndex: 0 }] }, getCoreIslandManifest)).toThrow(RangeError)
        expect(() => replayRecord({ ...base, commands: Array.from({ length: 21 }, () => END) }, getCoreIslandManifest)).toThrow(RangeError)
      })
    })
  }
})

// ---------------------------------------------------------------------------------------------
// 5. 島3専用の小型フィクスチャ
// ---------------------------------------------------------------------------------------------
// 4×4 ヘクス（odd-r、タイルID = row * 4 + col）、全マス陸。A 首都 0・B 首都 15。
//   行0:  0A首都 1 2 3        行2:  8 9 10 11
//   行1:   4 5 6 7           行3:   12 13 14 15B首都
// 島3の Ruleset（SPORE_VEINS_RULESET）をそのまま使い、盤面だけを小型にする。

const L4 = Array.from({ length: 16 }, () => "Land" as const)
const plain = (over: Readonly<Record<number, "Ruins" | "Resource" | "Forest" | "Hill">>) =>
  Array.from({ length: 16 }, (_, t) => over[t] ?? ("Plain" as const))

function smallManifest(id: string, scenario: Omit<ScenarioDefinition, "revision" | "schemaVersion" | "graph" | "boardLabel"> & { features: Readonly<Record<number, "Ruins" | "Resource" | "Forest" | "Hill">> }): CoreIslandManifest {
  const { features, ...rest } = scenario
  return {
    islandId: `spore_small_${id}`,
    ruleset: SPORE_VEINS_RULESET,
    scenario: sealScenario({
      ...rest,
      schemaVersion: 1,
      boardLabel: "grid6x6_hex",
      graph: { kind: "hex", rows: 4, cols: 4, offset: "odd-r", terrain: L4, landFeatures: plain(features) },
    }),
  }
}

/** 連続6遺跡（A0/A1 が3ターンで2体ずつ取る）＋同種資源2マス×2種。B は動かない。 */
const QUEUE_MANIFEST = smallManifest("queue", {
  id: "spore_small_queue",
  capitals: { A: 0, B: 15 },
  initialUnits: { A0: 0, A1: 1, B0: 15, B1: 14 },
  initialOwners: { A: [0, 1], B: [14, 15] },
  initialRoads: [],
  features: { 4: "Ruins", 5: "Ruins", 8: "Ruins", 9: "Ruins", 10: "Ruins", 11: "Ruins", 2: "Resource", 3: "Resource", 12: "Resource", 13: "Resource" },
  resourceSlots: { 2: "spore_chitin", 3: "spore_chitin", 12: "spore_nectar", 13: "spore_nectar" },
})

/** B の首都（15）自体が遺跡。A0 を首都に、A1 を別の遺跡に同時到着させて、キュー消化後に首都陥落で決着させる。 */
const FALL_MANIFEST = smallManifest("fall", {
  id: "spore_small_fall",
  capitals: { A: 0, B: 15 },
  initialUnits: { A0: 11, A1: 1, B0: 12, B1: 13 },
  initialOwners: { A: [0, 1], B: [12, 13, 15] },
  initialRoads: [],
  features: { 4: "Ruins", 15: "Ruins" },
  resourceSlots: {},
})

const EMBLEM_OF_CARD: Readonly<Record<string, string>> = Object.fromEntries(
  SPORE_RUINS_POOL.map((o) => {
    const grant = o.effects.find((e) => e.kind === "GrantFactionEmblem")
    return [o.id, grant?.kind === "GrantFactionEmblem" ? grant.emblemId : ""]
  }),
)
const BASE_GRANT: Readonly<Record<string, { treasury: number; science: number }>> = {
  spore_shell: { treasury: 2, science: 0 },
  spore_pulse: { treasury: 4, science: 0 },
  spore_crystal: { treasury: 0, science: 3 },
  spore_root: { treasury: 4, science: 0 },
  spore_fang: { treasury: 0, science: 0 },
}

const mustOk = (r: ReturnType<typeof endPlayerTurn>, label: string) => {
  if (!r.ok) throw new Error(`${label} が拒否された: ${r.reason}`)
  return r
}

const damage = (state: EngineState, hp: Readonly<Partial<Record<"A0" | "A1", number>>>): EngineState =>
  freezeState({ ...state, units: { ...state.units, ...Object.fromEntries(Object.entries(hp).map(([id, v]) => [id, { ...state.units[id], hp: v }])) } })

type Strategy = "new" | "held"

describe("M14-WP4 ⑤: 島3専用小型フィクスチャ", () => {
  it("フィクスチャ自体が validateCoreIslandManifest を通る", () => {
    expect(() => validateCoreIslandManifest(QUEUE_MANIFEST)).not.toThrow()
    expect(() => validateCoreIslandManifest(FALL_MANIFEST)).not.toThrow()
  })

  /** 6遺跡を A が3ターンで取り、各選択を strategy で決める。満たせない種は null（別シードを試す）。 */
  function playEmblemRun(seed: number, strategies: readonly Strategy[]) {
    let s = createInitialStateFromIsland(QUEUE_MANIFEST, { civA: "spore_none", civB: "spore_none", rngSeed: seed })
    const picks: {
      readonly cardId: string
      readonly heldBefore: readonly string[]
      readonly heldAfter: readonly string[]
      readonly event: Extract<GameEvent, { kind: "RuinsExplored" }>
      readonly rngBefore: number
      readonly rngAfter: number
    }[] = []
    const rounds: readonly (readonly [UnitCommand, UnitCommand])[] = [
      [{ kind: "StepMove", unitId: "A0", toTile: 4 }, { kind: "StepMove", unitId: "A1", toTile: 5 }],
      [{ kind: "StepMove", unitId: "A0", toTile: 8 }, { kind: "StepMove", unitId: "A1", toTile: 10 }],
      [{ kind: "StepMove", unitId: "A0", toTile: 9 }, { kind: "StepMove", unitId: "A1", toTile: 11 }],
    ]
    let pickNo = 0
    for (const [m0, m1] of rounds) {
      if (s.phase === "ObjectiveChoice") {
        s = mustOk(applyCommand(s, { kind: "ChooseObjective", choiceIndex: 0 }) as ReturnType<typeof endPlayerTurn>, "objA").state
      }
      s = mustOk(applyCommand(s, m0) as ReturnType<typeof endPlayerTurn>, "move0").state
      s = mustOk(applyCommand(s, m1) as ReturnType<typeof endPlayerTurn>, "move1").state
      // 遺跡の抽選: 2遺跡 × 3候補。プールが5種（> 3）なので Mulberry32 を 3 回ずつ消費する。
      const beforeEnd = s
      s = mustOk(endPlayerTurn(s), "end").state
      expect(s.phase).toBe("RuinsRewardChoice")
      expect(s.pendingRuinsChoices.map((p) => p.unitId)).toEqual(["A0", "A1"])
      const pool = SPORE_VEINS_RULESET.ruinsPool.map(ruinsOptionFromDefinition)
      const d1 = drawRuinsCandidates(pool, 3, beforeEnd.rngState)
      const d2 = drawRuinsCandidates(pool, 3, d1.nextRngState)
      expect(s.rngState).toBe(d2.nextRngState)
      for (let q = 0; q < 2; q++) {
        const strategy = strategies[pickNo]
        const held = (s.factionEmblems?.A ?? []).map((e) => e.emblemId)
        const candidates = s.pendingRuinsChoices[0].candidates
        const wanted = candidates.findIndex((c) => (strategy === "held") === held.includes(EMBLEM_OF_CARD[c.id]))
        if (wanted < 0) return null
        const before = s
        const r = mustOk(chooseRuinsReward(s, wanted) as ReturnType<typeof endPlayerTurn>, "choose")
        s = r.state
        const event = r.events.find((e): e is Extract<GameEvent, { kind: "RuinsExplored" }> => e.kind === "RuinsExplored")
        if (event === undefined) throw new Error("RuinsExplored がない")
        picks.push({
          cardId: candidates[wanted].id,
          heldBefore: held,
          heldAfter: (s.factionEmblems?.A ?? []).map((e) => e.emblemId),
          event,
          rngBefore: before.rngState,
          rngAfter: s.rngState,
        })
        pickNo++
        expect((s.factionEmblems?.A ?? []).length).toBeLessThanOrEqual(3)
      }
      if (s.phase === "ObjectiveChoice") {
        s = mustOk(applyCommand(s, { kind: "ChooseObjective", choiceIndex: 0 }) as ReturnType<typeof endPlayerTurn>, "objB").state
      }
      expect(s.phase).toBe("PlayerTurn")
      expect(s.activePlayer).toBe("B")
      s = mustOk(endPlayerTurn(s), "B end").state
    }
    return { picks, final: s }
  }

  it("紋章上限3超過・同一紋章重複の代替ボーナス変換（真理値表4行すべて）と、PRNG・プール長・非紋章効果が不変", () => {
    const strategies: readonly Strategy[] = ["new", "held", "new", "new", "new", "held"]
    let run: ReturnType<typeof playEmblemRun> = null
    let usedSeed = -1
    for (let seed = 1; seed <= 200 && run === null; seed++) {
      run = playEmblemRun(seed, strategies)
      usedSeed = seed
    }
    expect(run, "戦略を満たすシードが見つかる").not.toBeNull()
    const { picks, final } = run as NonNullable<typeof run>
    expect(usedSeed).toBeGreaterThan(0)
    // 期待: [所持数(選択前), 同一所持, 紋章追加, 代替適用]
    const expected: readonly [number, boolean, boolean, boolean][] = [
      [0, false, true, false],
      [1, true, false, true],
      [1, false, true, false],
      [2, false, true, false],
      [3, false, false, true],
      [3, true, false, true],
    ]
    picks.forEach((p, i) => {
      const [count, dup, granted, fallback] = expected[i]
      const at = `pick ${i + 1} (${p.cardId})`
      expect(p.heldBefore.length, `${at} 所持数`).toBe(count)
      expect(p.heldBefore.includes(EMBLEM_OF_CARD[p.cardId]), `${at} 同一所持`).toBe(dup)
      expect(p.heldAfter.length, `${at} 選択後所持数`).toBe(granted ? count + 1 : count)
      expect(p.event.emblemGranted != null, `${at} 紋章追加`).toBe(granted)
      expect(p.event.fallbackApplied === true, `${at} 代替ボーナス`).toBe(fallback)
      // カードの非紋章効果は常に適用し、代替ボーナス（資金+4・科学+4）は変換時だけ加わる
      expect(p.event.treasuryBonus, `${at} 資金`).toBe(BASE_GRANT[p.cardId].treasury + (fallback ? 4 : 0))
      expect(p.event.scienceBonus, `${at} 科学`).toBe(BASE_GRANT[p.cardId].science + (fallback ? 4 : 0))
      // 選択（紋章処理）自体は Mulberry32 を消費しない（6件目直後のみ T3 B 開始のお題抽選で 2 回進む）。
      if (i === 5) expect(p.rngAfter, `${at} RNG`).not.toBe(p.rngBefore)
      else expect(p.rngAfter, `${at} RNG`).toBe(p.rngBefore)
    })
    expect(final.factionEmblems?.A).toHaveLength(3)
    expect(final.factionEmblems?.B).toHaveLength(0)
  })

  it("複数遺跡キュー（継続局）: 選択途中は ②〜⑤ を実行せず、最後の選択後に1回だけ走る（補給・生産・回復）", () => {
    let s = createInitialStateFromIsland(QUEUE_MANIFEST, { civA: "spore_none", civB: "spore_none", rngSeed: 3 })
    s = damage(s, { A0: 2, A1: 2 })
    s = mustOk(applyCommand(s, { kind: "StepMove", unitId: "A0", toTile: 4 }) as ReturnType<typeof endPlayerTurn>, "m0").state
    s = mustOk(applyCommand(s, { kind: "StepMove", unitId: "A1", toTile: 5 }) as ReturnType<typeof endPlayerTurn>, "m1").state
    const connectedBefore = s.connectedTiles
    const treasuryBefore = s.treasury.A
    const ended = mustOk(endPlayerTurn(s), "end")
    // ① 領有確定では CaptureHeal（+1）が発火し、それ以外の段階（生産・接続回復）は走らない
    const kinds = (events: readonly GameEvent[]) => events.map((e) => e.kind)
    expect(kinds(ended.events).filter((k) => k === "TilesCapturedAtTurnEnd")).toHaveLength(2)
    expect(kinds(ended.events)).not.toContain("StableProductionCollected")
    expect(ended.events.filter((e) => e.kind === "UnitAutoHealed").map((e) => (e as { sourceKind?: string }).sourceKind)).toEqual(["capture_heal", "capture_heal"])
    expect(ended.state.units.A0.hp).toBe(3)
    expect(ended.state.units.A1.hp).toBe(3)
    expect(ended.state.connectedTiles).toEqual(connectedBefore)
    // 1件目の選択: キューが1件残り、②〜⑤ は未実行
    const first = mustOk(chooseRuinsReward(ended.state, 0), "choose1")
    expect(first.state.phase).toBe("RuinsRewardChoice")
    expect(first.state.pendingRuinsChoices).toHaveLength(1)
    expect(first.state.pendingRuinsChoices[0].unitId).toBe("A1")
    expect(kinds(first.events)).not.toContain("StableProductionCollected")
    expect(kinds(first.events)).not.toContain("UnitAutoHealed")
    expect(first.state.activePlayer).toBe("A")
    expect(first.state.connectedTiles).toEqual(connectedBefore)
    // 最後の選択: ②〜⑤ が1回だけ走る
    const last = mustOk(chooseRuinsReward(first.state, 0), "choose2")
    expect(last.state.status).toBe("Playing")
    expect(last.state.activePlayer).toBe("B")
    expect(kinds(last.events).filter((k) => k === "StableProductionCollected").length).toBeGreaterThan(0)
    expect(kinds(last.events).filter((k) => k === "PlayerTurnEnded")).toHaveLength(1)
    expect(kinds(last.events).filter((k) => k === "TurnAdvanced")).toHaveLength(1)
    const healed = last.events.filter((e) => e.kind === "UnitAutoHealed")
    expect(healed.map((e) => (e as { sourceKind?: string }).sourceKind)).toEqual(["connected_heal", "connected_heal"])
    expect(last.state.units.A0.hp).toBeGreaterThan(3)
    expect(last.state.treasury.A).toBeGreaterThan(treasuryBefore)
  })

  it("複数遺跡キュー（首都陥落局）: 最後の選択後の ③ で即時決着し、④ 生産・⑤ 自動回復・TerrainRegenerate は一切走らない", () => {
    let s = createInitialStateFromIsland(FALL_MANIFEST, { civA: "spore_none", civB: "spore_none", rngSeed: 3 })
    s = damage(s, { A0: 2, A1: 2 })
    const treasuryStart = s.treasury.A
    s = mustOk(applyCommand(s, { kind: "StepMove", unitId: "A0", toTile: 15 }) as ReturnType<typeof endPlayerTurn>, "A0 → 敵首都").state
    s = mustOk(applyCommand(s, { kind: "StepMove", unitId: "A1", toTile: 4 }) as ReturnType<typeof endPlayerTurn>, "A1 → 遺跡").state
    expect(s.status).toBe("Playing") // 空の敵首都を通過・到着しただけでは手番中に陥落しない
    const ended = mustOk(endPlayerTurn(s), "end")
    expect(ended.state.phase).toBe("RuinsRewardChoice")
    expect(ended.state.pendingRuinsChoices.map((p) => [p.unitId, p.tileId])).toEqual([["A0", 15], ["A1", 4]])
    const connectedBefore = ended.state.connectedTiles
    const first = mustOk(chooseRuinsReward(ended.state, 0), "choose1")
    expect(first.state.status).toBe("Playing")
    expect(first.state.pendingRuinsChoices).toHaveLength(1)
    expect(first.state.connectedTiles).toEqual(connectedBefore)
    const hpBeforeLast = first.state.units.A1.hp
    const last = mustOk(chooseRuinsReward(first.state, 0), "choose2")
    expect(last.state.status).toBe("Finished")
    expect(last.state.phase).toBe("GameOver")
    expect(last.state.winner).toBe("WinnerA")
    expect(last.state.victoryReason).toBe("CapitalFall")
    expect(last.state.pendingRuinsChoices).toHaveLength(0)
    const kinds = last.events.map((e) => e.kind)
    expect(kinds).not.toContain("StableProductionCollected")
    expect(kinds).not.toContain("UnitAutoHealed")
    expect(kinds).not.toContain("TurnAdvanced")
    expect(kinds.filter((k) => k === "GameEnded")).toHaveLength(1)
    // ⑤ の回復（接続回復・TerrainRegenerate）が走っていれば HP が増えている
    expect(last.state.units.A1.hp).toBe(hpBeforeLast)
    // ④ の生産が走っていなければ、国庫は 初期値 ＋ ①の先着収入 ＋ 2件の三択ボーナスだけ
    const all = [ended, first, last].flatMap((r) => r.events)
    const bonus = all.filter((e): e is Extract<GameEvent, { kind: "RuinsExplored" }> => e.kind === "RuinsExplored")
    const arrival = all.filter((e): e is Extract<GameEvent, { kind: "FirstArrivalIncomeGranted" }> => e.kind === "FirstArrivalIncomeGranted")
    expect(bonus).toHaveLength(2)
    expect(arrival).toHaveLength(2)
    expect(last.state.treasury.A).toBe(treasuryStart + arrival.reduce((sum, e) => sum + e.amount, 0) + bonus.reduce((sum, e) => sum + e.treasuryBonus, 0))
    // 決着後は全操作を拒否（凍結）
    const after = endPlayerTurn(last.state)
    expect(after.ok).toBe(false)
  })

  it("同種資源2マス＋同値競合: 接続マス・発生元の入力順を入れ替えても、実効値と BreakdownEntry[] が完全一致する", () => {
    let s = createInitialStateFromIsland(QUEUE_MANIFEST, { civA: "spore_none", civB: "spore_none", rngSeed: 1 })
    // 資源タイル 2/3（甲殻菌床）・12/13（蜜露茸）を A の接続領にする
    const owned = [0, 1, 2, 3, 12, 13]
    s = freezeState({
      ...s,
      tiles: Object.fromEntries(Object.values(s.tiles).map((t) => [t.id, owned.includes(t.id) ? { ...t, owner: "A" as const } : t])),
      connectedTiles: { A: owned, B: s.connectedTiles.B },
    })
    const permutations = (xs: readonly number[]): number[][] =>
      xs.length <= 1 ? [[...xs]] : xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((rest) => [x, ...rest]))
    const ctx = { config: s.config, rulesetDef: SPORE_VEINS_RULESET }

    // (a) 同種資源2マス（甲殻菌床）: 徴兵割引は同一 stackKey で非累積（-2 のまま）、内訳は入力順に依存しない
    const breakdowns = permutations(owned).map((order) => {
      const st = freezeState({ ...s, connectedTiles: { A: order, B: s.connectedTiles.B } })
      return getEffectiveRecruitCostBreakdown(st, "A")
    })
    for (const r of breakdowns) {
      expect(r.value).toBe(s.config.recruitCost - 2)
      expect(r).toEqual(breakdowns[0])
    }
    expect(breakdowns[0].breakdown.filter((e) => e.stackKey === "spore_chitin_recruit").map((e) => [e.sourceId, e.status])).toEqual([
      ["tile:2:spore_chitin", "applied"],
      ["tile:3:spore_chitin", "suppressed"],
    ])
    const sourcesAsc = connectedEmpireSources(s.tiles, owned, ctx)
    const sourcesDesc = connectedEmpireSources(s.tiles, [...owned].reverse(), ctx)
    expect(sourcesDesc).toEqual(sourcesAsc)

    // (b) 同種資源2マス（蜜露茸）: scope "tile" の産出はタイル単位で評価され、勢力単位の除重で半減しない
    const effects = { rulesetDef: SPORE_VEINS_RULESET }
    const one = stableTreasuryOf(s.tiles[12], true, s.config, false, effects)
    const other = stableTreasuryOf(s.tiles[13], true, s.config, false, effects)
    expect(one).toBe(s.config.connectedIncome + 2)
    expect(other).toBe(one)
    expect(stableTreasuryOf(s.tiles[12], false, s.config, false, effects)).toBe(s.config.enclaveIncome + 1)

    // (c) 同値競合: 同一 stackKey・同じ |delta|（符号混在）・異発生元で、全順列が同一の代表と内訳になる
    const mod = (sourceId: string, delta: number, effectIndex = 0): ModifierInput => ({
      sourceKind: "resource",
      sourceId,
      labelKey: `label.${sourceId}`,
      stackKey: "spore_chitin_def",
      delta,
      effectIndex,
    })
    const mods = [mod("tile:2:spore_chitin", 1), mod("tile:3:spore_chitin", 1), mod("tile:9:spore_chitin", -1), mod("tile:12:spore_chitin", -1)]
    const idx = permutations([0, 1, 2, 3])
    const results = idx.map((p) => resolveStackGroups(p.map((i) => mods[i])))
    for (const r of results) expect(r).toEqual(results[0])
    expect(results[0].total).toBe(1)
    expect(results[0].entries.filter((e) => e.status === "applied").map((e) => e.sourceId)).toEqual(["tile:2:spore_chitin"])
  })
})
