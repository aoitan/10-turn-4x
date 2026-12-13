// M14-WP1: 霧下予測の非漏洩（B-04）。公開観測が同一で、霧内の資源（甲殻菌床相当の接続防御）・敵紋章・resourceVariants・rngSeed
// だけが異なる2状態で、projectPublicRuleset・PlayerObservation・predictObserved* が完全一致することを確かめる。
import { describe, expect, it } from "vitest"
import type { FactionEmblem } from "../../src/core/effects.ts"
import { createInitialState, createInitialStateFromIsland, projectObservation } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { projectPublicRuleset } from "../../src/core/extension-types.ts"
import { buildRulesetFromRuleConfig } from "../../src/core/islands/classic-compat.ts"
import {
  observedResourceSlotIdOf,
  predictObservedMeleeCombat,
  predictObservedRangedCombat,
} from "../../src/core/observation.ts"
import { freezeState } from "../../src/core/resolver.ts"
import { M10_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import { makeIslandManifest, makeIslandRuleset, makeIslandScenario } from "./helpers/m14-island-fixtures.ts"

const shell: FactionEmblem = {
  emblemId: "emblem_shell",
  labelKey: "emblem.shell",
  effect: { kind: "CombatDefMod", delta: 1, scope: "faction", appliesTo: "all", stackKey: "emblem_shell" },
}
const craft = (s: EngineState, patch: Partial<EngineState>): EngineState => freezeState({ ...s, ...patch })
const withUnit = (s: EngineState, id: string, patch: Partial<EngineState["units"][string]>): EngineState =>
  craft(s, { units: { ...s.units, [id]: { ...s.units[id], ...patch } } })

describe("公開 Ruleset 射影 projectPublicRuleset", () => {
  it("resourceVariants・rngSeed・revision を含まず、非公開値だけが違う定義から同一の射影を作る", () => {
    const a = buildRulesetFromRuleConfig(createRuleConfig({ ...M10_RULE_CONFIG, rngSeed: 1, resourceVariants: { 1: "grain" } }))
    const b = buildRulesetFromRuleConfig(createRuleConfig({ ...M10_RULE_CONFIG, rngSeed: 999, resourceVariants: { 1: "iron_atk", 2: "ore2" } }))
    expect(a.revision).not.toBe(b.revision)
    const pa = projectPublicRuleset(a)
    const pb = projectPublicRuleset(b)
    expect(pa).toEqual(pb)
    expect("resourceVariants" in pa.baseConfig).toBe(false)
    expect("rngSeed" in pa.baseConfig).toBe(false)
    expect("revision" in pa).toBe(false)
  })
})

describe("互換盤面（M10・霧あり）: 霧内の資源バリアント・敵紋章・rngSeed だけが違う2状態", () => {
  const build = (config: RuleConfig, emblemsB: readonly FactionEmblem[]): EngineState => {
    let s = createInitialState("grid6x6_hex", config)
    // A0 の隣に B1 を置いて近接予測の対象にする（両状態で同一）。
    const target = s.board.graph.neighbors(s.units.A0.pos).find((t) => s.board.graph.getTerrain(t) === "Land" && !Object.values(s.units).some((u) => u.pos === t))!
    s = withUnit(s, "B1", { pos: target, stationedAtTurnStart: target, hp: 3 })
    return craft(s, { factionEmblems: { A: [], B: emblemsB } })
  }
  const base = createInitialState("grid6x6_hex", M10_RULE_CONFIG)
  const obs0 = projectObservation(base, "A")
  const hiddenResource = Object.values(obs0.tiles).find((t) => t.visibility === "Unexplored" && base.tiles[t.id].feature === "Resource")!
  const cfg1 = createRuleConfig({ ...M10_RULE_CONFIG, rngSeed: 11, resourceVariants: { ...base.config.resourceVariants, [hiddenResource.id]: "grain" } })
  const cfg2 = createRuleConfig({ ...M10_RULE_CONFIG, rngSeed: 98765, resourceVariants: { ...base.config.resourceVariants, [hiddenResource.id]: "iron_atk" } })
  const s1 = build(cfg1, [])
  const s2 = build(cfg2, [shell])

  it("前提: 真状態は異なる（rngState・resourceVariants・敵紋章）", () => {
    expect(s1.rngState).not.toBe(s2.rngState)
    expect(s1.config.resourceVariants).not.toEqual(s2.config.resourceVariants)
    expect(s1.factionEmblems?.B).not.toEqual(s2.factionEmblems?.B)
  })

  it("PlayerObservation（A 視点）と PublicRulesetView が完全一致し、敵紋章は霧の進行中 null", () => {
    const o1 = projectObservation(s1, "A")
    const o2 = projectObservation(s2, "A")
    expect(o1).toEqual(o2)
    expect(o1.opponentEmblems).toBeNull()
    expect(o1.ownEmblems).toEqual([])
    expect(observedResourceSlotIdOf(o1.tiles[hiddenResource.id])).toBeNull()
    expect(projectPublicRuleset(buildRulesetFromRuleConfig(s1.config))).toEqual(projectPublicRuleset(buildRulesetFromRuleConfig(s2.config)))
  })

  it("predictObservedMeleeCombat / RangedCombat の数値・内訳・hasHiddenUncertainty が完全一致する", () => {
    const pub1 = projectPublicRuleset(buildRulesetFromRuleConfig(s1.config))
    const pub2 = projectPublicRuleset(buildRulesetFromRuleConfig(s2.config))
    const o1 = projectObservation(s1, "A")
    const o2 = projectObservation(s2, "A")
    const target = s1.units.B1.pos
    const m1 = predictObservedMeleeCombat(o1, pub1, "A0", target)
    const m2 = predictObservedMeleeCombat(o2, pub2, "A0", target)
    expect(m1).not.toBeNull()
    expect(m1).toEqual(m2)
    // 敵の接続資源効果（iron_atk 等の connectedEmpire）が霧で見えないので不確実フラグを立てる。
    expect(m1?.hasHiddenUncertainty).toBe(true)
    expect(m1?.firstStrike.value).toBeGreaterThanOrEqual(1)
    const r1 = predictObservedRangedCombat(o1, pub1, "A0", target)
    expect(r1).toEqual(predictObservedRangedCombat(o2, pub2, "A0", target))
  })

  it("霧なし・決着後は敵紋章を公開し、資源スロットも見える", () => {
    const open = craft(s2, { config: createRuleConfig({ ...s2.config, fogEnabled: false }) })
    const o = projectObservation(open, "A")
    expect(o.opponentEmblems).toEqual([shell])
    expect(observedResourceSlotIdOf(o.tiles[hiddenResource.id])).toBe("iron_atk")
    const finished = craft(s2, { status: "Finished", phase: "GameOver", winner: "WinnerA", victoryReason: "CapitalFall" })
    expect(projectObservation(finished, "A").opponentEmblems).toEqual([shell])
  })
})

describe("小型浮島（島3相当）: 霧内の甲殻菌床（接続防御）と敵紋章だけが違う2状態", () => {
  const ruleset = makeIslandRuleset()
  const scenario = makeIslandScenario({ resourceSlots: { 2: "nectar", 13: "nectar" } })
  const hiddenScenario = makeIslandScenario({ resourceSlots: { 2: "nectar", 13: "chitin" } })
  const setup = (sc: typeof scenario, emblems: readonly FactionEmblem[], connectChitin: boolean): EngineState => {
    let s = createInitialStateFromIsland(makeIslandManifest({ ruleset, scenario: sc }), { civA: "none", civB: "none" })
    // B1 を A1 の隣（マス 9）へ、B が霧の奥のマス 13 を領有（接続）している状態を作る。
    s = withUnit(s, "B1", { pos: 9, stationedAtTurnStart: 9 })
    const owner13 = connectChitin ? ("B" as const) : null
    s = craft(s, { tiles: { ...s.tiles, 13: { ...s.tiles[13], owner: owner13 }, 14: { ...s.tiles[14], owner: owner13 } } })
    return craft(s, {
      factionEmblems: { A: [], B: emblems },
      connectedTiles: { A: s.connectedTiles.A, B: connectChitin ? [11, 13, 14, 15] : [11, 15] },
    })
  }

  it("A 視点で 13 が未探索なら、観測・予測（近接・遠距離）が完全一致し、不確実フラグが立つ", () => {
    const s1 = setup(scenario, [], false)
    const s2 = setup(hiddenScenario, [shell], true)
    const o1 = projectObservation(s1, "A")
    const o2 = projectObservation(s2, "A")
    expect(o1.tiles[13].visibility).toBe("Unexplored")
    expect(o1).toEqual(o2)
    const pub = projectPublicRuleset(ruleset)
    const m1 = predictObservedMeleeCombat(o1, pub, "A1", 9)
    const m2 = predictObservedMeleeCombat(o2, pub, "A1", 9)
    expect(m1).toEqual(m2)
    expect(m1?.hasHiddenUncertainty).toBe(true)
    expect(m1?.firstStrike.breakdown.some((e) => e.sourceKind === "emblem")).toBe(false)
    expect(predictObservedRangedCombat(o1, pub, "A0", 9)).toEqual(predictObservedRangedCombat(o2, pub, "A0", 9))
  })

  it("自軍の紋章は ownEmblems として常に見え、予測に反映される", () => {
    const fang: FactionEmblem = {
      emblemId: "emblem_fang",
      labelKey: "emblem.fang",
      effect: { kind: "CombatAtkMod", delta: 1, appliesTo: "all_first", scope: "faction", stackKey: "emblem_fang" },
    }
    const s = craft(setup(scenario, [], false), { factionEmblems: { A: [fang], B: [] } })
    const o = projectObservation(s, "A")
    expect(o.ownEmblems).toEqual([fang])
    const pub = projectPublicRuleset(ruleset)
    const withFang = predictObservedMeleeCombat(o, pub, "A1", 9)
    const without = predictObservedMeleeCombat(projectObservation(setup(scenario, [], false), "A"), pub, "A1", 9)
    expect((withFang?.firstStrike.value ?? 0) - (without?.firstStrike.value ?? 0)).toBe(1)
    expect(withFang?.firstStrike.breakdown.some((e) => e.sourceKind === "emblem" && e.status === "applied")).toBe(true)
  })
})
