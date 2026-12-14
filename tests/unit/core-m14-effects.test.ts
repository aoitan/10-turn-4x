// M14-WP1: 18 効果プリミティブ・4 レイヤー解決・紋章上限・手番末パイプライン（CaptureHeal / 回復順序 / 首都陥落打ち切り）・リプレイ。
import { describe, expect, it } from "vitest"
import {
  EFFECT_KINDS,
  INSTANT_EFFECT_KINDS,
  KEYWORD_KINDS,
  MAX_FACTION_EMBLEMS,
  MAX_MODS_PER_ENTITY,
  SOURCE_KINDS,
  STATIC_MODIFIER_KINDS,
  resolveAutoHealBreakdown,
  resolveCombatDamageBreakdown,
  resolveFacilityCostBreakdown,
  resolveFirstArrivalYieldBreakdown,
  resolveNumericWithLayers,
  resolveRecruitCostBreakdown,
  resolveRoadThreshold,
  resolveStableYieldBreakdown,
  resolveVictoryThresholdBreakdown,
} from "../../src/core/effects.ts"
import type { BreakdownEntry, EffectSource, FactionEmblem, ModifierInput } from "../../src/core/effects.ts"
import {
  applyCommand,
  chooseRuinsReward,
  createInitialStateFromIsland,
  endPlayerTurn,
  replayRecord,
  resolveEconomicVictoryTreasuryFor,
  stepUnit,
} from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import type { GameEvent } from "../../src/core/events.ts"
import { computeDefinitionRevision } from "../../src/core/extension-types.ts"
import type { ReplayCommand, ReplayRecord } from "../../src/core/extension-types.ts"
import { freezeState } from "../../src/core/resolver.ts"
import { applyRuinsRewardOption, drawRuinsCandidates, ruinsOptionFromDefinition } from "../../src/core/ruins.ts"
import { makeIslandManifest, makeIslandRuleset, makeIslandScenario } from "./helpers/m14-island-fixtures.ts"
import { AI_PROFILES, rankAiCandidates } from "../../src/core/ai.ts"
import { buildAiDecisionContext, simulateAiMatch } from "../../src/core/ai-runner.ts"
import { featureSpecId } from "../../src/core/extension-types.ts"
import type { CoreIslandManifest } from "../../src/core/extension-types.ts"
import { sealRuleset, sealScenario } from "../../src/core/islands/classic-mediterranean.ts"
import { SPORE_VEINS_MANIFEST } from "../../src/core/islands/spore-veins.ts"
import type { TileId } from "../../src/core/types.ts"
import { canEnterTile, getAvailableMoves } from "../../src/core/validation.ts"
import { snapshotOfTile } from "../../src/core/observation.ts"
import { assertObservationConsistency, sampleDeterminizedState } from "../../src/sim/determinize.ts"
import { decideImperfectMctsCommand, enumerateObservationLegalCommands } from "../../src/sim/ismcts.ts"

const src = (sourceKind: EffectSource["sourceKind"], sourceId: string, effects: EffectSource["effects"]): EffectSource => ({
  sourceKind,
  sourceId,
  labelKey: `label.${sourceId}`,
  effects,
})
const mod = (sourceKind: ModifierInput["sourceKind"], sourceId: string, stackKey: string, delta: number, effectIndex = 0): ModifierInput => ({
  sourceKind,
  sourceId,
  labelKey: `label.${sourceId}`,
  stackKey,
  delta,
  effectIndex,
})
const sumDeltas = (entries: readonly BreakdownEntry[]): number => entries.reduce((s, e) => s + e.delta, 0)
const order = (entries: readonly BreakdownEntry[]): string[] => entries.map((e) => `${e.layer}:${e.sourceKind}:${e.sourceId}:${e.status ?? ""}`)

describe("18 効果プリミティブ（閉じた語彙）", () => {
  it("常在修飾10・キーワード4・即時効果4 の計 18 種で重複がない", () => {
    expect(STATIC_MODIFIER_KINDS).toHaveLength(10)
    expect(KEYWORD_KINDS).toHaveLength(4)
    expect(INSTANT_EFFECT_KINDS).toHaveLength(4)
    expect(EFFECT_KINDS).toHaveLength(18)
    expect(new Set(EFFECT_KINDS).size).toBe(18)
    expect([...STATIC_MODIFIER_KINDS].sort()).toEqual(
      [
        "AutoHealMod",
        "CombatAtkMod",
        "CombatDefMod",
        "ConnectedCostDiscount",
        "CounterAtkMod",
        "FirstArrivalYieldMod",
        "IgnoreTerrainDefense",
        "RoadThresholdOverride",
        "VictoryThresholdMod",
        "YieldMod",
      ].sort(),
    )
    expect([...KEYWORD_KINDS].sort()).toEqual(["CaptureHeal", "FirstStepScout", "InitialTech", "TerrainRegenerate"])
    expect([...INSTANT_EFFECT_KINDS].sort()).toEqual(["GrantFactionEmblem", "GrantScience", "GrantTreasury", "HealActorUnit"])
    expect(MAX_MODS_PER_ENTITY).toBe(2)
    expect(MAX_FACTION_EMBLEMS).toBe(3)
    expect(SOURCE_KINDS.slice(0, 9)).toEqual(["base", "terrain", "feature", "resource", "facility", "unit", "civ", "emblem", "tech"])
  })
})

describe("4 レイヤー解決 resolveNumericWithLayers", () => {
  const base = 1

  it("L2: Override 0 件なら L1 を維持し、1 件なら置換（基礎1・上書き3 → 3）", () => {
    expect(resolveNumericWithLayers({ base, overrides: [] }).value).toBe(1)
    const one = resolveNumericWithLayers({ base, overrides: [{ ...mod("feature", "tile:1:f", "k", 0), value: 3 }] })
    expect(one.value).toBe(3)
    const l2 = one.breakdown.filter((e) => e.layer === 2)
    expect(l2).toEqual([expect.objectContaining({ status: "applied", delta: 2 })])
    expect(one.breakdown.find((e) => e.layer === 1)?.status).toBe("overridden")
    expect(sumDeltas(one.breakdown)).toBe(3)
  })

  it("L2: 複数なら最小値で置換し、同値は sourceKind→sourceId 順の先頭を applied、残りは suppressed・delta 0", () => {
    const r = resolveNumericWithLayers({
      base: 2,
      overrides: [
        { ...mod("civ", "civ:x", "k", 0), value: 1 },
        { ...mod("feature", "tile:9:f", "k", 0), value: 1 },
        { ...mod("feature", "tile:1:f", "k", 0), value: 1 },
        { ...mod("resource", "tile:0:r", "k2", 0), value: 3 },
      ],
    })
    expect(r.value).toBe(1)
    const l2 = r.breakdown.filter((e) => e.layer === 2)
    expect(l2.map((e) => [e.sourceId, e.status, e.delta])).toEqual([
      ["tile:1:f", "applied", -1],
      ["tile:9:f", "suppressed", 0],
      ["tile:0:r", "suppressed", 0],
      ["civ:x", "suppressed", 0],
    ])
  })

  it("L3: 同一 stackKey は |delta| 最大 → 正優先 → sourceKind → sourceId → effectIndex の全順序で代表を1つだけ採る", () => {
    const pick = (mods: ModifierInput[]) =>
      resolveNumericWithLayers({ base: 10, modifiers: mods }).breakdown.filter((e) => e.status === "applied" && e.layer === 3)
    expect(pick([mod("civ", "civ:a", "k", 1), mod("resource", "tile:1:r", "k", -3)]).map((e) => e.delta)).toEqual([-3])
    expect(pick([mod("civ", "civ:a", "k", -2), mod("emblem", "emblem:e", "k", 2)]).map((e) => e.sourceId)).toEqual(["emblem:e"])
    expect(pick([mod("civ", "civ:a", "k", 2), mod("resource", "tile:5:r", "k", 2)]).map((e) => e.sourceId)).toEqual(["tile:5:r"])
    expect(pick([mod("resource", "tile:5:r", "k", 2), mod("resource", "tile:12:r", "k", 2)]).map((e) => e.sourceId)).toEqual(["tile:12:r"])
    expect(pick([mod("unit", "unit:u", "k", 2, 1), mod("unit", "unit:u", "k", 2, 0)]).map((e) => e.effectIndex)).toEqual([0])
  })

  it("L3: 異種 stackKey は全加算し、同一キーの落選は suppressed（delta 0）。入力順を入れ替えても結果と内訳が完全一致する", () => {
    const mods = [
      mod("resource", "tile:1:iron", "m10_iron_recruit_discount", -2),
      mod("resource", "tile:34:iron", "m10_iron_recruit_discount", -2),
      mod("resource", "tile:7:sci", "m10_iron_recruit_discount", -2),
      mod("civ", "civ:x", "civ_bonus", -1),
      mod("emblem", "emblem:y", "emblem_bonus", 1),
    ]
    const a = resolveNumericWithLayers({ base: 8, modifiers: mods })
    expect(a.value).toBe(6)
    expect(a.breakdown.filter((e) => e.status === "suppressed")).toHaveLength(2)
    expect(sumDeltas(a.breakdown)).toBe(a.value)
    for (const perm of [[4, 3, 2, 1, 0], [2, 0, 4, 1, 3], [1, 4, 0, 3, 2]]) {
      const b = resolveNumericWithLayers({ base: 8, modifiers: perm.map((i) => mods[i]) })
      expect(b).toEqual(a)
    }
    // 出力は (layer, sourceKindRank, sourceId, stackKey, effectIndex) の全順序。
    expect(order(a.breakdown)).toEqual([
      "1:base:base:applied",
      "3:resource:tile:1:iron:applied",
      "3:resource:tile:34:iron:suppressed",
      "3:resource:tile:7:sci:suppressed",
      "3:civ:civ:x:applied",
      "3:emblem:emblem:y:applied",
    ])
  })

  it("L4: クランプ発生時は sourceKind: clamp のエントリを付け、内訳の合計が最終値に一致する", () => {
    const r = resolveNumericWithLayers({ base: 1, modifiers: [mod("feature", "tile:1:f", "k", -3)], clamp: { min: 1 } })
    expect(r.value).toBe(1)
    const clamp = r.breakdown.at(-1)
    expect(clamp).toEqual(expect.objectContaining({ layer: 4, sourceKind: "clamp", delta: 3 }))
    expect(sumDeltas(r.breakdown)).toBe(1)
    expect(resolveNumericWithLayers({ base: 5, clamp: { min: 1 } }).breakdown.some((e) => e.layer === 4)).toBe(false)
    const hp = resolveNumericWithLayers({ base: 3, modifiers: [mod("unit", "unit:x", "h", 5)], clamp: { min: 0, max: 4 } })
    expect(hp.value).toBe(4)
  })

  it("各ドメイン解決関数の L4 境界: ダメージ >=1・コスト >=0・道路 >=1・勝利閾値(実行時) >=0・回復 >=0", () => {
    const disc = (target: "recruit" | "facility", discount: number) =>
      src("resource", "tile:1:iron", [{ kind: "ConnectedCostDiscount", target, discount, stackKey: `d_${target}` }])
    expect(resolveRecruitCostBreakdown(1, [disc("recruit", 2)]).value).toBe(0)
    expect(resolveFacilityCostBreakdown(6, [disc("facility", 2), disc("recruit", 2)]).value).toBe(4)
    expect(resolveRoadThreshold(2, [src("feature", "tile:1:feature:Forest", [{ kind: "RoadThresholdOverride", threshold: 1, stackKey: "r" }])]).value).toBe(1)
    expect(resolveRoadThreshold(2, []).value).toBe(2)
    expect(
      resolveVictoryThresholdBreakdown({
        target: "econTreasury",
        base: 4,
        sources: [src("civ", "civ:economic", [{ kind: "VictoryThresholdMod", target: "econTreasury", delta: -6, stackKey: "civ_economic" }])],
      }).value,
    ).toBe(0)
    expect(resolveAutoHealBreakdown(1, [src("resource", "tile:2:nectar", [{ kind: "AutoHealMod", delta: 1, stackKey: "h" }])]).value).toBe(2)
    const stable = resolveStableYieldBreakdown({
      currency: "science",
      connected: false,
      base: [{ sourceKind: "base", sourceId: "base", labelKey: "b", value: 0 }],
      sources: [src("emblem", "emblem:c", [{ kind: "YieldMod", currency: "science", connected: 1, enclave: 0, scope: "capital", stackKey: "c" }])],
    })
    expect(stable.value).toBe(0)
    const first = resolveFirstArrivalYieldBreakdown({
      currency: "treasury",
      base: [{ sourceKind: "base", sourceId: "base", labelKey: "b", value: 1 }],
      sources: [src("resource", "tile:2:x", [{ kind: "FirstArrivalYieldMod", currency: "treasury", amount: 2, stackKey: "f" }])],
    })
    expect(first.value).toBe(3)
  })
})

describe("戦闘解決 resolveCombatDamageBreakdown", () => {
  const forest = src("feature", "tile:9:feature:Forest", [
    { kind: "CombatDefMod", delta: 1, scope: "tile", appliesTo: "first_and_ranged_counter", stackKey: "terrain_forest" },
  ])
  const facility = src("facility", "tile:9:facility:Defense", [
    { kind: "CombatDefMod", delta: 1, scope: "tile", appliesTo: "first_and_ranged_counter", stackKey: "facility_defense" },
  ])
  const hill = src("feature", "tile:3:feature:Hill", [
    { kind: "CombatAtkMod", delta: 1, appliesTo: "all_first", condition: "stationedHill", scope: "tile", stackKey: "terrain_hill" },
  ])
  const ironAtk = src("resource", "tile:1:iron_atk", [
    { kind: "CombatAtkMod", delta: 1, appliesTo: "melee_all", scope: "connectedEmpire", stackKey: "m10_iron_atk_bonus" },
  ])
  const venom = src("civ", "civ:venom", [{ kind: "IgnoreTerrainDefense", amount: 1, stackKey: "civ_venom_ignore_terrain" }])
  const side = (sources: EffectSource[], stationed = true, standingFeature: "Hill" | "Forest" | null = null) => ({
    sources,
    stationedAtTurnStart: stationed,
    standingFeature,
  })

  it("近接先制: ATK＋丘(駐留時のみ)＋クリティカル − 森 − 防衛施設、最低 1", () => {
    const r = resolveCombatDamageBreakdown({
      strike: "melee_first",
      basePower: 3,
      attacker: side([hill], true, "Hill"),
      defender: side([forest, facility]),
      critBonus: 1,
    })
    expect(r.value).toBe(3)
    expect(r.terrainAttackBonus).toBe(1)
    expect(r.terrainDefenseReduction).toBe(1)
    expect(r.facilityDefenseReduction).toBe(1)
    const moved = resolveCombatDamageBreakdown({ strike: "melee_first", basePower: 3, attacker: side([hill], false, "Hill"), defender: side([]) })
    expect(moved.value).toBe(3)
    expect(moved.terrainAttackBonus).toBe(0)
    const clamped = resolveCombatDamageBreakdown({ strike: "melee_first", basePower: 1, attacker: side([]), defender: side([forest, facility]) })
    expect(clamped.value).toBe(1)
    expect(clamped.breakdown.at(-1)?.sourceKind).toBe("clamp")
  })

  it("森・防衛施設（first_and_ranged_counter）は近接反撃に効かず、遠距離反撃には効く", () => {
    expect(resolveCombatDamageBreakdown({ strike: "melee_counter", basePower: 3, attacker: side([]), defender: side([forest, facility]) }).value).toBe(3)
    expect(resolveCombatDamageBreakdown({ strike: "ranged_counter", basePower: 2, attacker: side([]), defender: side([forest]) }).value).toBe(1)
  })

  it("iron_atk 相当（melee_all）は近接先制・近接反撃に効き、遠距離には効かない", () => {
    expect(resolveCombatDamageBreakdown({ strike: "melee_first", basePower: 3, attacker: side([ironAtk]), defender: side([]) }).value).toBe(4)
    expect(resolveCombatDamageBreakdown({ strike: "melee_counter", basePower: 3, attacker: side([ironAtk]), defender: side([]) }).value).toBe(4)
    expect(resolveCombatDamageBreakdown({ strike: "ranged_first", basePower: 2, attacker: side([ironAtk]), defender: side([]) }).value).toBe(2)
  })

  it("IgnoreTerrainDefense は地形・特徴由来の防御だけを最大 amount 相殺し、施設・紋章由来は残す", () => {
    const shell = src("emblem", "emblem:emblem_shell", [{ kind: "CombatDefMod", delta: 1, scope: "faction", appliesTo: "all", stackKey: "emblem_shell" }])
    const r = resolveCombatDamageBreakdown({ strike: "melee_first", basePower: 4, attacker: side([venom]), defender: side([forest, facility, shell]) })
    expect(r.ignoredTerrainDefense).toBe(1)
    expect(r.value).toBe(4 - 1 - 1 - 1 + 1)
    const noTerrain = resolveCombatDamageBreakdown({ strike: "melee_first", basePower: 4, attacker: side([venom]), defender: side([facility]) })
    expect(noTerrain.ignoredTerrainDefense).toBe(0)
    expect(noTerrain.value).toBe(3)
  })

  it("CounterAtkMod は反撃だけに効く", () => {
    const counter = src("unit", "unit:default", [{ kind: "CounterAtkMod", delta: 1, stackKey: "c" }])
    expect(resolveCombatDamageBreakdown({ strike: "melee_counter", basePower: 3, attacker: side([counter]), defender: side([]) }).value).toBe(4)
    expect(resolveCombatDamageBreakdown({ strike: "melee_first", basePower: 3, attacker: side([counter]), defender: side([]) }).value).toBe(3)
  })
})

// ---- エンジン統合（小型浮島） ----

const ok = (r: ReturnType<typeof endPlayerTurn>) => {
  if (!r.ok) throw new Error(`rejected: ${r.reason} ${r.detail ?? ""}`)
  return r
}
const healEvents = (events: readonly GameEvent[]) =>
  events.filter((e) => e.kind === "UnitAutoHealed").map((e) => (e.kind === "UnitAutoHealed" ? [e.unitId, e.sourceKind, e.amount, e.newHp] : []))
const craft = (state: EngineState, patch: Partial<EngineState>): EngineState => freezeState({ ...state, ...patch })
const withUnit = (state: EngineState, id: string, patch: Partial<EngineState["units"][string]>): EngineState =>
  craft(state, { units: { ...state.units, [id]: { ...state.units[id], ...patch } } })

describe("島の初期状態 createInitialStateFromIsland", () => {
  it("初期道路・資源スロット・アーキタイプ・空の紋章・InitialTech（techFirstUnlockedTurn=null）を設定する", () => {
    const s = createInitialStateFromIsland(makeIslandManifest(), { civA: "military", civB: "none" })
    expect(s.tiles[5].hasRoad).toBe(true)
    expect(s.tiles[5].traffic).toBe(2)
    expect(s.tiles[2].resourceSlotId).toBe("nectar")
    expect(s.tiles[1].resourceSlotId).toBeNull()
    expect(s.units.A0.archetypeId).toBe("default")
    expect(s.factionEmblems).toEqual({ A: [], B: [] })
    expect(s.techs.A).toEqual(["Combat"])
    expect(s.techs.B).toEqual([])
    expect(s.techFirstUnlockedTurn.Combat).toBeNull()
    expect(s.islandId).toBe("test_spore_island")
    expect(s.scenarioId).toBe("test_spore_scenario")
    expect(s.rulesetDef?.id).toBe("test_spore_isle")
  })

  it("文明の VictoryThresholdMod は経済勝利の必要資金へ反映される（90 → 84）", () => {
    const s = createInitialStateFromIsland(makeIslandManifest(), { civA: "none", civB: "economic" })
    expect(resolveEconomicVictoryTreasuryFor(s, "A").value).toBe(90)
    expect(resolveEconomicVictoryTreasuryFor(s, "B").value).toBe(84)
  })

  it("未知の文明 ID は RangeError", () => {
    expect(() => createInitialStateFromIsland(makeIslandManifest(), { civA: "nope", civB: "none" })).toThrow(RangeError)
  })
})

describe("道路閾値の L2 上書き（RoadThresholdOverride）", () => {
  it("森（閾値上書き1）は1回の進入で道路化し、平地は基礎の閾値2のまま", () => {
    const s0 = createInitialStateFromIsland(makeIslandManifest(), { civA: "none", civB: "none" })
    const r = ok(stepUnit(s0, "A0", 0))
    expect(r.state.tiles[0].hasRoad).toBe(true)
    expect(r.events.some((e) => e.kind === "RoadBuilt" && e.tileId === 0)).toBe(true)
    const r2 = ok(stepUnit(s0, "A1", 6))
    expect(r2.state.tiles[6].hasRoad).toBe(false)
  })
})

describe("手番末パイプライン: CaptureHeal・回復順序・首都陥落の打ち切り", () => {
  const init = () => createInitialStateFromIsland(makeIslandManifest(), { civA: "none", civB: "none" })

  it("段階別イベント列: ① capture_heal → ⑤ connected_heal → ⑤ terrain_regenerate（各上限 maxHp）", () => {
    const s0 = withUnit(init(), "A1", { hp: 1 })
    const s1 = ok(stepUnit(s0, "A1", 1)).state
    const r = ok(endPlayerTurn(s1))
    expect(healEvents(r.events)).toEqual([
      ["A1", "capture_heal", 1, 2],
      ["A1", "connected_heal", 1, 3],
      ["A1", "terrain_regenerate", 1, 4],
    ])
    const kinds = r.events.map((e) => e.kind)
    expect(kinds.indexOf("TilesCapturedAtTurnEnd")).toBeLessThan(kinds.indexOf("UnitAutoHealed"))
    expect(r.state.units.A1.hp).toBe(4)
  })

  it("maxHp で頭打ちになった段階はイベントを出さない", () => {
    const s0 = withUnit(init(), "A1", { hp: 3 })
    const r = ok(endPlayerTurn(ok(stepUnit(s0, "A1", 1)).state))
    expect(healEvents(r.events)).toEqual([["A1", "capture_heal", 1, 4]])
  })

  it("CaptureHeal は敵領の奪取でも発火し、既に自領のマスでは発火しない", () => {
    const s0 = withUnit(withUnit(init(), "A1", { hp: 2 }), "B1", { pos: 14 })
    const s1 = ok(stepUnit(ok(stepUnit(s0, "A1", 9)).state, "A1", 10)).state
    const ownedByB = craft(s1, { tiles: { ...s1.tiles, 10: { ...s1.tiles[10], owner: "B" } } })
    const r = ok(endPlayerTurn(ownedByB))
    expect(healEvents(r.events)[0]).toEqual(["A1", "capture_heal", 1, 3])
    const stay = withUnit(init(), "A0", { hp: 2 })
    const r2 = ok(endPlayerTurn(stay))
    expect(healEvents(r2.events).filter((e) => e[1] === "capture_heal")).toEqual([])
  })

  it("遺跡選択待ちでは ①（capture_heal）で中断し、選択完了後の再開で再発火しない", () => {
    const s0 = withUnit(init(), "A1", { hp: 1 })
    const r1 = ok(endPlayerTurn(ok(stepUnit(s0, "A1", 6)).state))
    expect(r1.state.phase).toBe("RuinsRewardChoice")
    expect(healEvents(r1.events)).toEqual([["A1", "capture_heal", 1, 2]])
    expect(r1.events.some((e) => e.kind === "StableProductionCollected")).toBe(false)
    const plain = r1.state.pendingRuinsChoices[0].candidates.findIndex((c) => (c.effects.heal ?? 0) === 0)
    const r2 = ok(chooseRuinsReward(r1.state, plain))
    expect(healEvents(r2.events).every((e) => e[1] !== "capture_heal")).toBe(true)
    expect(healEvents(r2.events).filter((e) => e[1] === "connected_heal")).toHaveLength(1)
  })

  it("③ 首都陥落が成立したら即時決着し、④ 生産・⑤ 接続回復・TerrainRegenerate を一切実行しない", () => {
    let s = init()
    s = withUnit(s, "B0", { pos: 15, stationedAtTurnStart: 15 })
    s = withUnit(s, "A1", { pos: 11, hp: 1 })
    s = withUnit(s, "A0", { pos: 0, hp: 1 })
    const r = ok(endPlayerTurn(s))
    expect(r.state.status).toBe("Finished")
    expect(r.state.victoryReason).toBe("CapitalFall")
    expect(r.events.some((e) => e.kind === "StableProductionCollected")).toBe(false)
    expect(healEvents(r.events)).toEqual([["A1", "capture_heal", 1, 2]])
  })
})

describe("紋章上限 3・重複取得の代替ボーナス（真理値表）と PRNG 不変", () => {
  const ruleset = makeIslandRuleset()
  const option = (id: string) => ruinsOptionFromDefinition(ruleset.ruinsPool.find((o) => o.id === id)!)
  const emblem = (emblemId: string): FactionEmblem => ({
    emblemId,
    labelKey: emblemId,
    effect: { kind: "CombatDefMod", delta: 1, scope: "faction", appliesTo: "all", stackKey: emblemId },
  })
  const target = {
    treasury: { A: 10, B: 10 },
    science: { A: 10, B: 10 },
    units: {},
  }
  const apply = (owned: FactionEmblem[], id: string) =>
    applyRuinsRewardOption(target, "A", "A1", option(id), { initialHp: 4 }, {
      factionEmblems: { A: owned, B: [] },
      fallback: ruleset.emblemOverflowFallback,
    })

  it("所持 0〜2・同一なし → 紋章 +1、代替なし。非紋章効果は常に適用", () => {
    const r = apply([emblem("emblem_shell")], "emblem_fang")
    expect(r.factionEmblems?.A.map((e) => e.emblemId)).toEqual(["emblem_shell", "emblem_fang"])
    expect(r.treasury.A).toBe(12)
    expect(r.science.A).toBe(10)
    expect(r.applied.emblemGranted).toBe("emblem_fang")
    expect(r.applied.fallbackApplied).toBe(false)
  })

  it("所持 0〜2・同一あり → 紋章は増えず代替（資金+4・科学+4）", () => {
    const r = apply([emblem("emblem_fang")], "emblem_fang")
    expect(r.factionEmblems?.A).toHaveLength(1)
    expect(r.treasury.A).toBe(10 + 2 + 4)
    expect(r.science.A).toBe(14)
    expect(r.applied.fallbackApplied).toBe(true)
  })

  it("所持 3（同一なし／あり）→ 上限維持で代替", () => {
    const three = [emblem("e1"), emblem("e2"), emblem("e3")]
    const r = apply(three, "emblem_shell")
    expect(r.factionEmblems?.A).toHaveLength(3)
    expect(r.treasury.A).toBe(14)
    expect(r.science.A).toBe(14)
    const dup = apply([emblem("e1"), emblem("e2"), emblem("emblem_shell")], "emblem_shell")
    expect(dup.factionEmblems?.A).toHaveLength(3)
    expect(dup.applied.fallbackApplied).toBe(true)
  })

  it("紋章処理は抽選（プール5件→3件・Mulberry32 を3回）に影響しない", () => {
    const pool = ruleset.ruinsPool.map(ruinsOptionFromDefinition)
    const a = drawRuinsCandidates(pool, 3, 12345)
    const b = drawRuinsCandidates(pool, 3, 12345)
    expect(a).toEqual(b)
    expect(a.candidates).toHaveLength(3)
    expect(a.nextRngState).toBe((12345 + 3 * 0x6d2b79f5) >>> 0)
  })

  it("エンジン経由: 4 個目の紋章選択は代替へ変換され、選択で rngState は変わらない", () => {
    let s = createInitialStateFromIsland(makeIslandManifest(), { civA: "none", civB: "none" })
    s = craft(s, { factionEmblems: { A: [emblem("e1"), emblem("e2"), emblem("e3")], B: [] } })
    const r1 = ok(endPlayerTurn(ok(stepUnit(s, "A1", 6)).state))
    const head = r1.state.pendingRuinsChoices[0]
    const idx = head.candidates.findIndex((c) => c.instantEffects?.some((e) => e.kind === "GrantFactionEmblem"))
    expect(idx).toBeGreaterThanOrEqual(0)
    const before = r1.state
    const r2 = ok(chooseRuinsReward(before, idx))
    expect(r2.state.factionEmblems?.A).toHaveLength(3)
    expect(r2.state.rngState).toBe(before.rngState)
    const explored = r2.events.find((e) => e.kind === "RuinsExplored")
    expect(explored?.kind === "RuinsExplored" && explored.fallbackApplied).toBe(true)
    // 同じ乱数状態・同じ盤面で紋章0個なら、提示候補は同一（プールから除外しない）。
    const s0 = createInitialStateFromIsland(makeIslandManifest(), { civA: "none", civB: "none" })
    const r0 = ok(endPlayerTurn(ok(stepUnit(s0, "A1", 6)).state))
    expect(r0.state.pendingRuinsChoices[0].candidates.map((c) => c.id)).toEqual(head.candidates.map((c) => c.id))
    expect(r0.state.rngState).toBe(r1.state.rngState)
  })
})

describe("リプレイ replayRecord（ReplayCommand 列・接頭辞再生・改訂照合・シード優先）", () => {
  const manifest = makeIslandManifest()
  const commands: ReplayCommand[] = [
    { kind: "StepMove", unitId: "A1", toTile: 6 },
    { kind: "EndPlayerTurn" },
    { kind: "ChooseRuinsReward", choiceIndex: 0 },
    { kind: "StepMove", unitId: "B1", toTile: 9 },
    { kind: "EndPlayerTurn" },
    { kind: "ChooseRuinsReward", choiceIndex: 2 },
    { kind: "EndPlayerTurn" },
    { kind: "EndPlayerTurn" },
  ]
  const record: ReplayRecord = {
    schemaVersion: 1,
    islandId: manifest.islandId,
    rulesetId: manifest.ruleset.id,
    rulesetRevision: computeDefinitionRevision(manifest.ruleset),
    scenarioId: manifest.scenario.id,
    scenarioRevision: computeDefinitionRevision(manifest.scenario),
    civA: "none",
    civB: "military",
    rngSeed: 777,
    commands,
  }
  const resolve = (id: string) => {
    if (id !== manifest.islandId) throw new RangeError(id)
    return manifest
  }
  const view = (s: EngineState) => JSON.stringify({ ...s, board: undefined })

  it("元の対局（逐次適用）と同一の状態列を再生し、record.rngSeed が baseConfig.rngSeed を上書きする", () => {
    let s = createInitialStateFromIsland(manifest, { civA: "none", civB: "military", rngSeed: 777 })
    const original: EngineState[] = [s]
    for (const c of commands) {
      const r = c.kind === "EndPlayerTurn" ? endPlayerTurn(s) : applyCommand(s, c)
      if (!r.ok) throw new Error(r.reason)
      s = r.state
      original.push(s)
    }
    const full = replayRecord(record, resolve)
    expect(full.states.map(view)).toEqual(original.map(view))
    expect(full.state.config.rngSeed).toBe(777)
    // 途中接頭辞の再生で、保留キュー・紋章・霧・PRNG を含む状態を完全に再構成する。
    for (let k = 0; k <= commands.length; k++) {
      const prefix = replayRecord({ ...record, commands: commands.slice(0, k) }, resolve)
      expect(view(prefix.state), `prefix ${k}`).toBe(view(original[k]))
      expect(prefix.state.pendingRuinsChoices).toEqual(original[k].pendingRuinsChoices)
      expect(prefix.state.factionEmblems).toEqual(original[k].factionEmblems)
      expect(prefix.state.fog).toEqual(original[k].fog)
      expect(prefix.state.rngState).toBe(original[k].rngState)
    }
  })

  it("改訂ハッシュ・ID が手元定義と一致しなければ RangeError、拒否されるコマンドも RangeError", () => {
    expect(() => replayRecord({ ...record, rulesetRevision: "deadbeef" }, resolve)).toThrow(RangeError)
    expect(() => replayRecord({ ...record, scenarioRevision: "deadbeef" }, resolve)).toThrow(RangeError)
    expect(() => replayRecord({ ...record, rulesetId: "other" }, resolve)).toThrow(RangeError)
    expect(() => replayRecord({ ...record, commands: [{ kind: "StepMove", unitId: "B0", toTile: 10 }] }, resolve)).toThrow(RangeError)
  })
})

// M14-A1-M4: TileSpecDefinition.passable: false を、コアの進入判定（合法手・applyCommand）と観測ベースの AI・ISMCTS で一様に効かせる。
describe("タイル種の passable: false（spore_veins の feature:Forest を通行不能にした改訂）", () => {
  const variant = (passable: boolean): CoreIslandManifest => {
    const base = SPORE_VEINS_MANIFEST.ruleset
    const { revision: _r, ...body } = base
    const forest = base.tileSpecs[featureSpecId("Forest")]
    // 森 3・32（首都側の左右をつなぐ）と 12・23（上下をつなぐ）は唯一の陸路なので、通行不能にすると分断グラフとして検証で
    // 拒否される（M14-A1-M3）。森は 7・28 だけを残し、他は平地にする。
    const sc = SPORE_VEINS_MANIFEST.scenario
    const { revision: _sr, ...scBody } = sc
    const graph = sc.graph as Extract<typeof sc.graph, { kind: "hex" }>
    const landFeatures = (graph.landFeatures ?? []).map((f, t) => ([3, 12, 23, 32].includes(t) ? "Plain" : f))
    return {
      ...SPORE_VEINS_MANIFEST,
      ruleset: sealRuleset({ ...body, tileSpecs: { ...base.tileSpecs, [featureSpecId("Forest")]: { ...forest, passable } } }),
      scenario: sealScenario({ ...scBody, graph: { ...graph, landFeatures } }),
    }
  }
  const init = (passable: boolean): EngineState => createInitialStateFromIsland(variant(passable), { civA: "spore_none", civB: "spore_none" })
  const forestTiles = (s: EngineState): Set<TileId> =>
    new Set(s.board.graph.tileIds.filter((t) => s.tiles[t].terrain === "Land" && s.tiles[t].feature === "Forest"))
  const intoForest = (s: EngineState, cmd: { kind: string; toTile?: TileId; targetTile?: TileId }): boolean => {
    const t = cmd.kind === "StepMove" ? cmd.toTile : cmd.kind === "MeleeAttack" ? cmd.targetTile : undefined
    return t !== undefined && forestTiles(s).has(t)
  }

  it("改訂前の本番 spore_veins で森を通行不能にすると、両首都が分断されるので検証で RangeError", () => {
    const base = SPORE_VEINS_MANIFEST.ruleset
    const { revision: _r, ...body } = base
    const forest = base.tileSpecs[featureSpecId("Forest")]
    const blocked = sealRuleset({ ...body, tileSpecs: { ...base.tileSpecs, [featureSpecId("Forest")]: { ...forest, passable: false } } })
    expect(() => createInitialStateFromIsland({ ...SPORE_VEINS_MANIFEST, ruleset: blocked }, { civA: "spore_none", civB: "spore_none" })).toThrow(
      /連結していない/,
    )
  })

  it("前提: 森は 7・28 だけで、A0（首都2）の隣の森 7 は通行可の基準では合法手に含まれる", () => {
    const s = init(true)
    expect([...forestTiles(s)].sort((a, b) => a - b)).toEqual([7, 28])
    expect(getAvailableMoves(s, "A0")).toEqual(expect.arrayContaining([3, 7]))
    expect(applyCommand(s, { kind: "StepMove", unitId: "A0", toTile: 7 }).ok).toBe(true)
  })

  it("合法手から除外され、applyCommand（StepMove）も ImpassableTerrain で拒否され状態は変わらない", () => {
    const s = init(false)
    const moves = getAvailableMoves(s, "A0")
    expect(moves).not.toContain(7)
    expect(moves).toContain(3)
    const r = applyCommand(s, { kind: "StepMove", unitId: "A0", toTile: 7 })
    expect(r).toMatchObject({ ok: false, reason: "ImpassableTerrain" })
    // 森以外の陸への移動は従来どおり可能。
    expect(applyCommand(s, { kind: "StepMove", unitId: "A0", toTile: 3 }).ok).toBe(true)
  })

  it("観測上の合法手（ISMCTS 列挙）・ヒューリスティック AI の全候補・ISMCTS の決定が通行不能の森を選ばない", () => {
    const pass = init(true)
    const block = init(false)
    const cPass = buildAiDecisionContext(pass, "A")
    const cBlock = buildAiDecisionContext(block, "A")
    expect(enumerateObservationLegalCommands(cPass).some((c) => intoForest(pass, c))).toBe(true)
    const legal = enumerateObservationLegalCommands(cBlock)
    expect(legal.some((c) => intoForest(block, c))).toBe(false)
    expect(legal.some((c) => c.kind === "StepMove")).toBe(true)
    for (const profile of AI_PROFILES) {
      expect(rankAiCandidates(cBlock, profile).some((d) => intoForest(block, d.command)), profile).toBe(false)
      const r = decideImperfectMctsCommand(cBlock, { iterations: 12, maxRolloutSteps: 8, profile, rngSeed: 3 })
      expect(intoForest(block, r.command), profile).toBe(false)
    }
  })

  it("AI 同士の対局（heuristic）がフォールバックなしで決着し、森へは一度も進入しない", () => {
    const r = simulateAiMatch({ island: { manifest: variant(false), civA: "spore_none", civB: "spore_none", rngSeed: 7 } })
    expect(r.finished).toBe(true)
    expect(r.fallbacks).toBe(0)
    // 拒否は未探索マス（森かどうか観測で分からない）への試行の ImpassableTerrain だけ。
    expect(r.rejections.every((x) => x.reason === "ImpassableTerrain")).toBe(true)
    const forest = forestTiles(r.state)
    expect(Object.values(r.state.units).some((u) => u.hp > 0 && forest.has(u.pos))).toBe(false)
    expect(r.events.some((e) => e.kind === "UnitStepped" && forest.has(e.to))).toBe(false)
  })
})

describe("passable: false の隠れた資源スロットは霧の外へ漏れない（観測ベースの AI・ISMCTS 入力が一致）", () => {
  it("A にとって未探索のマス13の資源が nectar（通行可）か chitin（通行不能）かだけが違う2状態で、候補・順位が完全一致する", () => {
    const base = makeIslandRuleset()
    const ruleset = makeIslandRuleset({ tileSpecs: { ...base.tileSpecs, chitin: { ...base.tileSpecs.chitin, passable: false } } })
    const build = (slot13: string): EngineState =>
      createInitialStateFromIsland(
        makeIslandManifest({ ruleset, scenario: makeIslandScenario({ resourceSlots: { 2: "nectar", 13: slot13 } }) }),
        { civA: "none", civB: "none" },
      )
    const s1 = build("nectar")
    const s2 = build("chitin")
    const c1 = buildAiDecisionContext(s1, "A")
    const c2 = buildAiDecisionContext(s2, "A")
    expect(c1.observation.tiles[13].visibility).toBe("Unexplored")
    expect(c1.observation).toEqual(c2.observation)
    expect(enumerateObservationLegalCommands(c2)).toEqual(enumerateObservationLegalCommands(c1))
    for (const profile of AI_PROFILES) expect(rankAiCandidates(c2, profile), profile).toEqual(rankAiCandidates(c1, profile))
  })
})

// M14-A1-M4（Sol 再監査）: ISMCTS の仮想世界生成で、タイル種の passable: false をコアと同じ進入判定で扱う。
describe("仮想世界（sampleDeterminizedState）の passable: false 整合", () => {
  const base = makeIslandRuleset()
  const ruleset = makeIslandRuleset({ tileSpecs: { ...base.tileSpecs, chitin: { ...base.tileSpecs.chitin, passable: false } } })
  const civs = { civA: "none", civB: "none" }
  const advance = (s0: EngineState, n: number): EngineState => {
    let s = s0
    for (let i = 0; i < n; i++) {
      const r = endPlayerTurn(s)
      if (!r.ok) throw new Error(r.reason)
      s = r.state
    }
    return s
  }
  const impassableAlive = (state: EngineState): string[] =>
    Object.values(state.units).filter((u) => u.hp > 0 && !canEnterTile(state, u, u.pos)).map((u) => `${u.id}@${u.pos}`)

  /** A が手番3で、マス15（通行不能な資源 chitin）を Explored（部隊視認範囲外）に記憶し、他の全マスを視認している状態。 */
  const exploredChitin15 = (): EngineState => {
    const sc0 = makeIslandScenario()
    const landFeatures = (sc0.graph.landFeatures ?? []).map((f, t) => (t === 15 ? ("Resource" as const) : f))
    const scenario = makeIslandScenario({
      graph: { ...(sc0.graph as Extract<typeof sc0.graph, { kind: "hex" }>), landFeatures },
      initialOwners: { A: [0, 4], B: [11] },
      resourceSlots: { 2: "nectar", 13: "nectar", 15: "chitin" },
    })
    const s = advance(createInitialStateFromIsland(makeIslandManifest({ ruleset, scenario }), civs), 4)
    const fog = s.fog as NonNullable<EngineState["fog"]>
    const explored = [...new Set([...fog.A.exploredTiles, 15])].sort((a, b) => a - b)
    return freezeState({ ...s, fog: { ...fog, A: { exploredTiles: explored, snapshots: { ...fog.A.snapshots, 15: snapshotOfTile(s.tiles[15]) } } } })
  }

  it("Sol 再現: Explored で視認範囲外のマス15が chitin（通行不能）なら、seed 1〜30 のどれも B2 などの生存部隊を通行不能マスに置かない", () => {
    const s = exploredChitin15()
    const c = buildAiDecisionContext(s, "A")
    expect(c.observation.tiles[15]).toMatchObject({ visibility: "Explored", feature: "Resource", resourceSlotId: "chitin" })
    expect(c.observation.unitSightTiles).not.toContain(15)
    let hypothesizedB2 = 0
    for (let seed = 1; seed <= 30; seed++) {
      const d = sampleDeterminizedState(c, seed)
      expect(d.state.tiles[15].resourceSlotId, String(seed)).toBe("chitin")
      expect(impassableAlive(d.state), String(seed)).toEqual([])
      const b2 = d.state.units.B2
      if (b2 !== undefined) hypothesizedB2++
      expect(b2 === undefined || b2.hp <= 0 || b2.pos !== 15, `seed ${seed}: B2 が 15 にいる`).toBe(true)
      if (d.consistent) {
        for (const u of Object.values(d.state.units)) if (u.hp > 0) expect(canEnterTile(d.state, u, u.pos), `${seed}:${u.id}`).toBe(true)
      }
    }
    // 見えない徴兵（B2）の仮説自体は立つ（置ける通行可能なマスがないので生存させない）。
    expect(hypothesizedB2).toBeGreaterThan(0)
    expect(sampleDeterminizedState(c, 1).consistent).toBe(true)
  })

  it("整合検査は、生存部隊が通行不能マス（passable: false の資源）に立つ仮想世界を consistent にしない", () => {
    const s = exploredChitin15()
    const c = buildAiDecisionContext(s, "A")
    const d = sampleDeterminizedState(c, 1)
    expect(() => assertObservationConsistency(c, d.state, d.config)).not.toThrow()
    const b1 = d.state.units.B1
    const forged = freezeState({ ...d.state, units: { ...d.state.units, B2: { ...b1, id: "B2", pos: 15, newlyRecruited: false } } })
    expect(() => assertObservationConsistency(c, forged, d.config)).toThrow(/units\.B2 が通行不能なマス 15/)
  })

  it("未探索マスには公開 Ruleset の passable: false な資源スロット（chitin）も実際に抽選され、そのマスに敵部隊は置かれない", () => {
    const s = advance(createInitialStateFromIsland(makeIslandManifest({ ruleset }), civs), 4)
    const c = buildAiDecisionContext(s, "A")
    const unexplored = Object.values(c.observation.tiles).filter((t) => t.visibility === "Unexplored").map((t) => t.id)
    expect(unexplored).toContain(15)
    let chitinSamples = 0
    let chitinOnCandidate = 0
    let hiddenPlaced = 0
    for (let seed = 1; seed <= 200; seed++) {
      const d = sampleDeterminizedState(c, seed)
      const chitinTiles = unexplored.filter((t) => d.state.tiles[t].resourceSlotId === "chitin")
      if (chitinTiles.length > 0) chitinSamples++
      if (chitinTiles.includes(15)) chitinOnCandidate++
      if ((d.state.units.B2?.hp ?? 0) > 0) hiddenPlaced++
      for (const u of Object.values(d.state.units)) {
        if (u.hp > 0 && u.owner === "B") expect(chitinTiles, `seed ${seed}: ${u.id}@${u.pos}`).not.toContain(u.pos)
      }
      expect(impassableAlive(d.state), String(seed)).toEqual([])
    }
    expect(chitinSamples).toBeGreaterThan(0)
    // 視認範囲外の唯一の候補 15 が chitin の世界もあり、そこでは B2 を置かない（他の世界では置ける）。
    expect(chitinOnCandidate).toBeGreaterThan(0)
    expect(hiddenPlaced).toBeGreaterThan(0)
  })
})

// M14-A1-M4（Sol 第2回再監査）: Plain が passable: false の規則でも、目撃済みの敵が立つ未探索の陸マスには通行可能な特徴を振る。
describe("仮想世界（sampleDeterminizedState）: 目撃済みの敵が立つ未探索マスの通行可能特徴フォールバック", () => {
  const base = makeIslandRuleset()
  const ruleset = makeIslandRuleset({
    tileSpecs: {
      ...base.tileSpecs,
      "feature:Plain": { id: "feature:Plain", passable: false, effects: [] },
      "feature:Forest": { ...base.tileSpecs["feature:Forest"], passable: false },
    },
  })
  const civs = { civA: "none", civB: "none" }
  /** 全陸マスが Hill（通行可）、B1 をマス7に初期配置した盤面（Plain・Forest は通行不能）。 */
  const hillBoard = (): EngineState => {
    const sc0 = makeIslandScenario()
    const graph = sc0.graph as Extract<typeof sc0.graph, { kind: "hex" }>
    const scenario = makeIslandScenario({
      graph: { ...graph, landFeatures: (graph.landFeatures ?? []).map((f, t) => (graph.terrain[t] === "Land" ? ("Hill" as const) : f)) },
      initialUnits: { A0: 4, A1: 5, B0: 11, B1: 7 },
      resourceSlots: {},
    })
    return createInitialStateFromIsland(makeIslandManifest({ ruleset, scenario }), civs)
  }

  it("Sol 再現: A から部隊だけ見える未探索マス7の B1 に、seed 1〜30（6・17・27 を含む）のどれも通行不能な Plain を割り当てない", () => {
    const s = hillBoard()
    expect(Object.values(s.tiles).filter((t) => t.terrain === "Land").every((t) => t.feature === "Hill")).toBe(true)
    expect(canEnterTile(s, s.units.B1, 7)).toBe(true)
    const c = buildAiDecisionContext(s, "A")
    expect(c.observation.tiles[7].visibility).toBe("Unexplored")
    expect(c.observation.unitSightTiles).toContain(7)
    expect(c.observation.units.B1).toMatchObject({ owner: "B", pos: 7 })
    for (let seed = 1; seed <= 30; seed++) {
      const d = sampleDeterminizedState(c, seed)
      expect(d.consistent, `seed ${seed}`).toBe(true)
      const tile = d.state.tiles[7]
      expect(tile.terrain === "Land" ? tile.feature : tile.terrain, `seed ${seed}`).not.toBe("Plain")
      expect(tile.terrain === "Land" && ["Plain", "Forest"].includes(tile.feature as string), `seed ${seed}: ${tile.feature}`).toBe(false)
      expect(canEnterTile(d.state, d.state.units.B1, 7), `seed ${seed}`).toBe(true)
      expect(() => assertObservationConsistency(c, d.state, d.config), `seed ${seed}`).not.toThrow()
    }
  })
})

