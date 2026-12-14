// M14-WP1: 霧下予測の非漏洩（B-04）。公開観測が同一で、霧内の資源（甲殻菌床相当の接続防御）・敵紋章・resourceVariants・rngSeed
// だけが異なる2状態で、projectPublicRuleset・PlayerObservation・predictObserved* が完全一致することを確かめる。
import { describe, expect, it } from "vitest"
import type { FactionEmblem } from "../../src/core/effects.ts"
import { createInitialState, createInitialStateFromIsland, endPlayerTurn, projectEventsForPlayer, projectObservation } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { projectPublicRuleset } from "../../src/core/extension-types.ts"
import type { GameEvent } from "../../src/core/events.ts"
import { buildRulesetFromRuleConfig } from "../../src/core/islands/classic-compat.ts"
import { sealScenario } from "../../src/core/islands/classic-mediterranean.ts"
import { SPORE_VEINS_MANIFEST } from "../../src/core/islands/spore-veins.ts"
import {
  observedResourceSlotIdOf,
  predictObservedMeleeCombat,
  projectEventBatchForViewer,
  predictObservedRangedCombat,
} from "../../src/core/observation.ts"
import { freezeState } from "../../src/core/resolver.ts"
import { M10_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import { advanceAiTurn, createAppState, endCurrentTurn, setViewMode, visibleLog, visibleRecentEvents } from "../../src/web/controller.ts"
import type { AppState } from "../../src/web/controller.ts"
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

// M14-A1-M1: 手番終了の自動回復（UnitAutoHealed）が、観測側にとって未探索のマスの地形（森の TerrainRegenerate）や
// 回復の段階・発生元を漏らさないこと。
describe("島3（spore_veins）: 未探索マス23の森・平地と、その秘匿された接続だけが違う2状態の手番終了", () => {
  const featureVariant = (feature: "Forest" | "Plain") => {
    const sc = SPORE_VEINS_MANIFEST.scenario
    const landFeatures = sc.graph.kind === "hex" ? (sc.graph.landFeatures ?? []).map((f, t) => (t === 23 ? feature : f)) : []
    const { revision: _r, ...body } = sc
    return {
      ...SPORE_VEINS_MANIFEST,
      scenario: sealScenario({ ...body, graph: { ...(sc.graph as Extract<typeof sc.graph, { kind: "hex" }>), landFeatures } }),
    }
  }
  // A の手番。A1 を B の1歩外にある未探索マス23（A 領）へ HP 3 で置く。森では接続を切り（飛び地）、平地では 2-3-4-10-17-23 を
  // A 領にして接続する。どちらも回復は1段階・+1 で HP 4 になる（森は地形再生、平地は接続回復）。
  const setup = (feature: "Forest" | "Plain"): EngineState => {
    let s = createInitialStateFromIsland(featureVariant(feature), { civA: "spore_none", civB: "spore_none" })
    const path = feature === "Plain" ? [3, 4, 10, 17, 23] : [23]
    const tiles = { ...s.tiles }
    for (const t of path) tiles[t] = { ...tiles[t], owner: "A" }
    s = craft(s, { tiles })
    s = withUnit(s, "A1", { pos: 23, stationedAtTurnStart: 23, hp: 3, hasMovedThisTurn: true, visitedThisTurn: [23] })
    return s
  }

  it("前提: B にとってマス23は手番終了の前後とも未探索で、A1 は1歩外に見えている", () => {
    for (const f of ["Forest", "Plain"] as const) {
      const s = setup(f)
      const o = projectObservation(s, "B")
      expect(o.tiles[23].visibility).toBe("Unexplored")
      expect(o.units.A1?.hp).toBe(3)
    }
    expect(projectObservation(setup("Forest"), "B")).toEqual(projectObservation(setup("Plain"), "B"))
  })

  it("真のイベントは段階（terrain_regenerate / connected_heal）が違うが、B の観測イベント・観測は完全一致する", () => {
    const run = (f: "Forest" | "Plain") => {
      const before = setup(f)
      const r = endPlayerTurn(before)
      if (!r.ok) throw new Error(r.reason)
      return { before, after: r.state, events: r.events }
    }
    const forest = run("Forest")
    const plain = run("Plain")
    const heal = (events: readonly GameEvent[]) => events.find((e) => e.kind === "UnitAutoHealed" && e.unitId === "A1")
    expect(heal(forest.events)).toMatchObject({ sourceKind: "terrain_regenerate", newHp: 4 })
    expect(heal(plain.events)).toMatchObject({ sourceKind: "connected_heal", newHp: 4 })

    const observedB = (x: typeof forest) => projectEventsForPlayer(x.events, "B", x.before, x.after)
    expect(observedB(forest)).toEqual(observedB(plain))
    expect(projectObservation(forest.after, "B")).toEqual(projectObservation(plain.after, "B"))
    const shown = observedB(forest).filter((e) => e.kind === "UnitAutoHealed")
    expect(shown).toEqual([expect.objectContaining({ unitId: "A1", tileId: 23, amount: 1, newHp: 4 })])
    expect(shown.every((e) => !("sourceKind" in e))).toBe(true)
    expect(projectObservation(forest.after, "B").tiles[23].visibility).toBe("Unexplored")
    // 1件ずつの API（UI の観測ログ）でも同じ結論になる。
    const perEvent = (x: typeof forest) => projectEventBatchForViewer(x.events, "B", x.before, x.after)
    expect(perEvent(forest)).toHaveLength(perEvent(plain).length)
    expect(perEvent(forest)).toEqual(perEvent(plain))
    // 自軍 A と God には段階が見える。
    expect(projectEventsForPlayer(forest.events, "A", forest.before, forest.after).some((e) => e.kind === "UnitAutoHealed" && e.sourceKind === "terrain_regenerate")).toBe(true)
  })

  it("森で接続回復と地形再生の2段階が起きても、B には部隊ごとの合計1件（段階なし）だけが届く", () => {
    let before = setup("Forest")
    const tiles = { ...before.tiles }
    for (const t of [3, 4, 10, 17]) tiles[t] = { ...tiles[t], owner: "A" }
    // 接続回復は healAmount 1 + 蜜露茸（マス1）の AutoHealMod 1 = 2、地形再生 1。
    before = withUnit(craft(before, { tiles }), "A1", { hp: 1 })
    const r = endPlayerTurn(before)
    if (!r.ok) throw new Error(r.reason)
    expect(r.events.filter((e) => e.kind === "UnitAutoHealed").map((e) => (e.kind === "UnitAutoHealed" ? e.sourceKind : null))).toEqual([
      "connected_heal",
      "terrain_regenerate",
    ])
    const shown = projectEventsForPlayer(r.events, "B", before, r.state).filter((e) => e.kind === "UnitAutoHealed")
    expect(shown).toHaveLength(1)
    expect(shown[0]).toMatchObject({ unitId: "A1", amount: 3, newHp: 4 })
    expect("sourceKind" in shown[0]).toBe(false)
  })

  // M14-A1-M2（Sol 再監査 M14-A1-M1）: 森は接続回復（基本1＋蜜露茸1）＋地形再生1の2段階、平地は接続回復（基本1＋蜜露茸1＋
  // 霧で見えない A の紋章 emblem_pulse 1）の1段階。どちらも A1 は HP 1 → 4（+3）。生の seq は段階数だけずれるが、B の公開
  // イベント列（seq を含む）・UI の直近イベント・ログは配列全体で一致しなければならない。
  const pulse: FactionEmblem = {
    emblemId: "emblem_pulse",
    labelKey: "spore.emblem.pulse",
    effect: { kind: "AutoHealMod", delta: 1, scope: "faction", stackKey: "emblem_pulse" },
  }
  const stagePair = (feature: "Forest" | "Plain"): EngineState => {
    const base = setup(feature)
    const tiles = { ...base.tiles }
    for (const t of [3, 4, 10, 17, 23]) tiles[t] = { ...tiles[t], owner: "A" }
    const s = withUnit(craft(base, { tiles }), "A1", { hp: 1 })
    return feature === "Plain" ? craft(s, { factionEmblems: { A: [pulse], B: [] } }) : s
  }

  it("回復段階数が違う（森2段階・平地1段階）ペアで、B の公開 seq・projectEventsForPlayer・visibleRecentEvents・visibleLog が配列全体で一致する", () => {
    const run = (f: "Forest" | "Plain") => {
      const before = stagePair(f)
      const r = endPlayerTurn(before)
      if (!r.ok) throw new Error(r.reason)
      return { before, after: r.state, events: r.events }
    }
    const forest = run("Forest")
    const plain = run("Plain")
    const stages = (events: readonly GameEvent[]) =>
      events.flatMap((e) => (e.kind === "UnitAutoHealed" && e.unitId === "A1" ? [[e.sourceKind, e.amount, e.newHp]] : []))
    expect(stages(forest.events)).toEqual([["connected_heal", 2, 3], ["terrain_regenerate", 1, 4]])
    expect(stages(plain.events)).toEqual([["connected_heal", 3, 4]])
    // 前提: 操作の前後とも B の観測は完全一致し、生のイベントは件数と seq の段差が違う。
    expect(projectObservation(forest.before, "B")).toEqual(projectObservation(plain.before, "B"))
    expect(projectObservation(forest.after, "B")).toEqual(projectObservation(plain.after, "B"))
    expect(forest.events.length).toBe(plain.events.length + 1)

    const observedB = (x: typeof forest) => projectEventsForPlayer(x.events, "B", x.before, x.after)
    expect(observedB(forest).map((e) => e.seq)).toEqual([0, 1, 2])
    expect(observedB(forest).map((e) => e.kind)).toEqual(["UnitAutoHealed", "PlayerTurnEnded", "TurnAdvanced"])
    expect(observedB(forest)[0]).toMatchObject({ unitId: "A1", amount: 3, newHp: 4 })
    expect(observedB(forest)).toEqual(observedB(plain))
    expect(JSON.stringify(observedB(forest))).toBe(JSON.stringify(observedB(plain)))
    // M14-A1-M1: バッチは可視イベントだけのコンパクトな列（null 埋め・元の添字・生の件数を含まない）で、配列全体が一致する。
    const batch = (x: typeof forest) => projectEventBatchForViewer(x.events, "B", x.before, x.after)
    expect(batch(forest)).toHaveLength(3)
    expect(batch(plain)).toHaveLength(3)
    expect(batch(forest)).not.toContain(null)
    expect(batch(forest).map((e) => e.seq)).toEqual([0, 1, 2])
    expect(batch(forest)).toEqual(batch(plain))
    expect(batch(forest)).toEqual(observedB(forest))
    for (const i of [0, 1, 2]) expect(JSON.stringify(batch(forest)[i])).toBe(JSON.stringify(batch(plain)[i]))
    expect(JSON.stringify(batch(forest))).toBe(JSON.stringify(batch(plain)))
    // 入力の生イベントは書き換えない。
    expect(forest.events.map((e) => e.seq)).toEqual(forest.events.map((_, i) => forest.events[0].seq + i))

    // UI（controller）: 人間 vs 人間で A が手番終了し、視点は B（手番の勢力）に移る。
    const app = (f: "Forest" | "Plain"): AppState => {
      const start = createAppState({ fogEnabled: true })
      expect(start.lastObservedEvents).toEqual([])
      return endCurrentTurn({ ...start, game: stagePair(f), log: [] })
    }
    const fa = app("Forest")
    const pa = app("Plain")
    expect(fa.game.activePlayer).toBe("B")
    expect(fa.lastObservedEvents.length).toBe(pa.lastObservedEvents.length + 1)
    expect(visibleRecentEvents(fa).map((e) => e.seq)).toEqual([0, 1, 2])
    expect(visibleRecentEvents(fa)).toEqual(visibleRecentEvents(pa))
    expect(JSON.stringify(visibleRecentEvents(fa))).toBe(JSON.stringify(visibleRecentEvents(pa)))
    expect(visibleRecentEvents(fa)).toEqual(observedB(forest))
    // observeEvents は勢力ごとのカーソルで可視列を順に割り当てる: B に見える各記録の閲覧者向けイベントは同じ種別・同じ部隊で、
    // 件数は可視列と一致する（null 埋め・元の添字に依らない対応づけ。M14-A1-M1）。
    for (const x of [fa, pa]) {
      const forB = x.lastObservedEvents.filter((o) => o.visibleTo.includes("B"))
      expect(forB).toHaveLength(3)
      for (const o of forB) {
        expect(o.eventByViewer.B?.kind).toBe(o.event.kind)
        if (o.event.kind === "UnitAutoHealed") expect(o.eventByViewer.B).toMatchObject({ unitId: o.event.unitId, newHp: o.event.newHp })
      }
    }
    expect(visibleLog(fa)).toEqual(visibleLog(pa))
    expect(JSON.stringify(visibleLog(fa))).toBe(JSON.stringify(visibleLog(pa)))
    expect(visibleLog(fa)).toHaveLength(3)
  })

  it("AI の複数手を結合した直近イベントも、霧ありの進行中は可視イベント列の先頭から 0, 1, 2, ... に付け直す（God は生の seq）", () => {
    const start = createAppState({ fogEnabled: true, matchMode: "ai-vs-human", aiAutoPlay: false })
    const app = advanceAiTurn({ ...start, game: stagePair("Forest"), log: [] })
    expect(app.game.activePlayer).toBe("B")
    const raw = app.lastObservedEvents.map((e) => e.event.seq)
    const shown = visibleRecentEvents(app)
    expect(shown.length).toBeGreaterThan(0)
    expect(shown.length).toBeLessThan(raw.length)
    expect(shown.map((e) => e.seq)).toEqual(shown.map((_, i) => i))
    expect(shown.some((e) => e.kind === "UnitAutoHealed" && "sourceKind" in e)).toBe(false)
    expect(visibleRecentEvents(setViewMode(app, "God")).map((e) => e.seq)).toEqual(raw)
  })
})
