// M14-WP1: 正規シリアライザ・改訂ハッシュ（FNV-1a）と静的バリデータ（validateRuleset / validateScenario / validateCoreIslandManifest）。
import { describe, expect, it } from "vitest"
import {
  canonicalJson,
  computeDefinitionRevision,
  computeFnv1a32Hex,
} from "../../src/core/extension-types.ts"
import type { EffectSpec } from "../../src/core/effects.ts"
import type { RulesetDefinition } from "../../src/core/extension-types.ts"
import { validateCoreIslandManifest, validateRuleset, validateScenario } from "../../src/core/island-validator.ts"
import { buildRulesetFromRuleConfig } from "../../src/core/islands/classic-compat.ts"
import { M10_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import {
  ISLAND_BASE_CONFIG,
  ISLAND_TILE_SPECS,
  makeIslandManifest,
  makeIslandRuleset,
  makeIslandScenario,
} from "./helpers/m14-island-fixtures.ts"

const atk = (stackKey: string, delta = 1): EffectSpec => ({ kind: "CombatAtkMod", delta, appliesTo: "melee_first", stackKey })
const def = (stackKey: string, delta = 1): EffectSpec => ({ kind: "CombatDefMod", delta, stackKey })

describe("canonicalJson と FNV-1a 改訂ハッシュ", () => {
  it("既知ベクトル: \"{}\" → 5465b825、'{\"id\":\"test\"}' → 9fddad40", () => {
    expect(computeFnv1a32Hex("{}")).toBe("5465b825")
    expect(computeFnv1a32Hex('{"id":"test"}')).toBe("9fddad40")
  })

  it("数値キーを含むネストもコードポイント順で直接連結し、0e2c6007 になる", () => {
    const value = { id: "probe", nested: { "10": "x", "2": "y" } }
    expect(canonicalJson(value)).toBe('{"id":"probe","nested":{"10":"x","2":"y"}}')
    expect(computeFnv1a32Hex(canonicalJson(value))).toBe("0e2c6007")
    // JSON.stringify は整数形式キーを数値順に並べるため一致しない（禁止方式との差の確認）。
    expect(JSON.stringify(value)).not.toBe(canonicalJson(value))
  })

  it("既知ベクトル（オブジェクト入力）: {} → 5465b825、{id:\"test\"} → 9fddad40、ネスト数値キー → 0e2c6007", () => {
    expect(computeDefinitionRevision({})).toBe("5465b825")
    expect(computeFnv1a32Hex(canonicalJson({}))).toBe("5465b825")
    expect(computeDefinitionRevision({ id: "test" })).toBe("9fddad40")
    expect(computeFnv1a32Hex(canonicalJson({ id: "test" }))).toBe("9fddad40")
    expect(computeDefinitionRevision({ id: "probe", nested: { "10": "x", "2": "y" } })).toBe("0e2c6007")
  })

  it("キー整列は UTF-16 コード単位順（U+10000 のサロゲート 0xD800 が U+E000 より前）で、UTF-8 4 バイトにハッシュし 361346d3", () => {
    const value = { "\uE000": 1, "\u{10000}": 1 }
    expect(canonicalJson(value)).toBe('{"\u{10000}":1,"\uE000":1}')
    expect(computeFnv1a32Hex(canonicalJson(value))).toBe("361346d3")
    expect(computeDefinitionRevision(value)).toBe("361346d3")
    // コードポイント順（U+E000 が先）なら別の値になる。
    expect(computeFnv1a32Hex('{"\uE000":1,"\u{10000}":1}')).toBe("ee08d599")
  })

  it("配列は順序を保ち、プリミティブは JSON.stringify、キーの挿入順に依存しない", () => {
    expect(canonicalJson([3, "a", true, null, { b: 1, a: [2, 1] }])).toBe('[3,"a",true,null,{"a":[2,1],"b":1}]')
    expect(canonicalJson({ b: 1, a: 2 })).toBe(canonicalJson({ a: 2, b: 1 }))
    expect(canonicalJson("日本")).toBe('"日本"')
  })

  it("UTF-8 のバイト列にハッシュを掛ける（多バイト文字）", () => {
    // "é" は UTF-8 で 0xc3 0xa9。
    let h = 0x811c9dc5
    for (const b of [0xc3, 0xa9]) {
      h ^= b
      h = Math.imul(h, 0x01000193) >>> 0
    }
    expect(computeFnv1a32Hex("é")).toBe(h.toString(16).padStart(8, "0"))
  })

  it("computeDefinitionRevision はトップレベルの revision を除外した canonicalJson をハッシュする", () => {
    const a = computeDefinitionRevision({ id: "x", revision: "aaaa", n: 1 })
    const b = computeDefinitionRevision({ n: 1, revision: "zzzz", id: "x" })
    expect(a).toBe(b)
    expect(a).toBe(computeFnv1a32Hex('{"id":"x","n":1}'))
    expect(a).toMatch(/^[0-9a-f]{8}$/)
  })
})

describe("validateRuleset", () => {
  it("正常な島定義と M3〜M10 互換定義は通過する", () => {
    expect(() => validateRuleset(makeIslandRuleset())).not.toThrow()
    expect(() => validateRuleset(buildRulesetFromRuleConfig(M10_RULE_CONFIG))).not.toThrow()
  })

  it("各エンティティの効果数が 2 を超えると RangeError", () => {
    const three = [atk("a"), atk("b"), atk("c")]
    const r = makeIslandRuleset()
    expect(() => validateRuleset(makeIslandRuleset({ tileSpecs: { ...ISLAND_TILE_SPECS, extra: { id: "extra", passable: true, effects: three } } }))).toThrow(RangeError)
    expect(() => validateRuleset(makeIslandRuleset({ unitArchetypes: { default: { ...r.unitArchetypes.default, effects: three } } }))).toThrow(RangeError)
    expect(() => validateRuleset(makeIslandRuleset({ civilizations: { ...r.civilizations, x: { id: "x", labelKey: "x", effects: three } } }))).toThrow(RangeError)
    expect(() =>
      validateRuleset(
        makeIslandRuleset({
          ruinsPool: [
            ...r.ruinsPool,
            { id: "big", labelKey: "big", effects: [{ kind: "GrantTreasury", amount: 1 }, { kind: "GrantScience", amount: 1 }, { kind: "HealActorUnit", amount: 1 }] },
          ],
        }),
      ),
    ).toThrow(RangeError)
  })

  it("未知の効果・同一エンティティ内の (kind, stackKey) 重複・空 stackKey を拒否する", () => {
    const civ = (effects: unknown[]) =>
      makeIslandRuleset({ civilizations: { none: { id: "none", labelKey: "civ.none", effects: effects as EffectSpec[] } } })
    expect(() => validateRuleset(civ([{ kind: "Teleport", amount: 1 }]))).toThrow(RangeError)
    expect(() => validateRuleset(civ([atk("dup"), atk("dup", 2)]))).toThrow(RangeError)
    expect(() => validateRuleset(civ([atk(""), def("ok")]))).toThrow(RangeError)
    // 異種 kind なら同じ stackKey でも可。
    expect(() => validateRuleset(civ([atk("same"), def("same")]))).not.toThrow()
  })

  it("配置先の不整合（タイルの CaptureHeal・タイルの即時効果・三択の常在修飾）を拒否する", () => {
    const tile = (effects: EffectSpec[]) =>
      makeIslandRuleset({ tileSpecs: { ...ISLAND_TILE_SPECS, bad: { id: "bad", passable: true, effects } } })
    expect(() => validateRuleset(tile([{ kind: "CaptureHeal", amount: 1 }]))).toThrow(RangeError)
    expect(() => validateRuleset(tile([{ kind: "GrantTreasury", amount: 1 }]))).toThrow(RangeError)
    const r = makeIslandRuleset()
    expect(() =>
      validateRuleset(makeIslandRuleset({ ruinsPool: [...r.ruinsPool, { id: "mod", labelKey: "m", effects: [atk("x")] as never }] })),
    ).toThrow(RangeError)
  })

  it("RoadThresholdOverride.threshold < 1・値域外の効果値・非整数を拒否する", () => {
    const tile = (effects: EffectSpec[]) =>
      makeIslandRuleset({ tileSpecs: { ...ISLAND_TILE_SPECS, bad: { id: "bad", passable: true, effects } } })
    expect(() => validateRuleset(tile([{ kind: "RoadThresholdOverride", threshold: 0, stackKey: "r" }]))).toThrow(RangeError)
    expect(() => validateRuleset(tile([{ kind: "CombatAtkMod", delta: 9, appliesTo: "melee_first", stackKey: "x" }]))).toThrow(RangeError)
    expect(() => validateRuleset(tile([{ kind: "CombatAtkMod", delta: 0.5, appliesTo: "melee_first", stackKey: "x" }]))).toThrow(RangeError)
    expect(() => validateRuleset(tile([{ kind: "YieldMod", currency: "gold" as never, connected: 1, enclave: 0, scope: "tile", stackKey: "y" }]))).toThrow(RangeError)
  })

  it("負のコスト・基礎勝利閾値 < 1・medievalRequiredTechs 範囲外を拒否する", () => {
    const r = makeIslandRuleset()
    expect(() => validateRuleset(makeIslandRuleset({ unitArchetypes: { default: { ...r.unitArchetypes.default, recruitCost: -1 } } }))).toThrow(RangeError)
    expect(() => validateRuleset(makeIslandRuleset({ baseConfig: { ...ISLAND_BASE_CONFIG, medievalTechCost: 0 } }))).toThrow(RangeError)
    expect(() => validateRuleset(makeIslandRuleset({ baseConfig: { ...ISLAND_BASE_CONFIG, economicVictoryTreasury: 0 } }))).toThrow(RangeError)
    expect(() => validateRuleset(makeIslandRuleset({ baseConfig: { ...ISLAND_BASE_CONFIG, economicVictoryTiles: 0 } }))).toThrow(RangeError)
    expect(() => validateRuleset(makeIslandRuleset({ baseConfig: { ...ISLAND_BASE_CONFIG, roadThreshold: 0 } }))).toThrow(RangeError)
    expect(() => validateRuleset(makeIslandRuleset({ techOverrides: { ...r.techOverrides, medievalRequiredTechs: 4 } }))).toThrow(RangeError)
    expect(() => validateRuleset(makeIslandRuleset({ techOverrides: { ...r.techOverrides, costs: { ...r.techOverrides.costs, Combat: -1 } } }))).toThrow(RangeError)
  })

  it("emblemOverflowFallback は 1〜2 件の非紋章即時効果（空・3件・紋章の再帰は拒否）", () => {
    expect(() => validateRuleset(makeIslandRuleset({ emblemOverflowFallback: [] }))).toThrow(RangeError)
    expect(() =>
      validateRuleset(
        makeIslandRuleset({
          emblemOverflowFallback: [
            { kind: "GrantTreasury", amount: 1 },
            { kind: "GrantScience", amount: 1 },
            { kind: "HealActorUnit", amount: 1 },
          ],
        }),
      ),
    ).toThrow(RangeError)
    const recursive = [
      { kind: "GrantFactionEmblem", emblemId: "e", labelKey: "e", effect: def("e") },
    ] as unknown as RulesetDefinition["emblemOverflowFallback"]
    expect(() => validateRuleset(makeIslandRuleset({ emblemOverflowFallback: recursive }))).toThrow(RangeError)
  })

  it("ruinsPool の候補 ID 重複・revision の不一致を拒否する", () => {
    const r = makeIslandRuleset()
    expect(() => validateRuleset(makeIslandRuleset({ ruinsPool: [...r.ruinsPool, r.ruinsPool[0]] }))).toThrow(RangeError)
    expect(() => validateRuleset({ ...r, revision: "00000000" })).toThrow(RangeError)
  })
})

describe("validateScenario", () => {
  const ruleset = makeIslandRuleset()
  const terrain = makeIslandScenario().graph.terrain

  it("正常なシナリオは通過する", () => {
    expect(() => validateScenario(makeIslandScenario(), ruleset)).not.toThrow()
  })

  it("首都が陸でない・初期部隊が海/山/同一マスなら RangeError", () => {
    expect(() => validateScenario(makeIslandScenario({ capitals: { A: 3, B: 11 } }), ruleset)).toThrow(RangeError)
    expect(() => validateScenario(makeIslandScenario({ initialUnits: { A0: 4, A1: 12, B0: 11, B1: 10 } }), ruleset)).toThrow(RangeError)
    expect(() => validateScenario(makeIslandScenario({ initialUnits: { A0: 4, A1: 3, B0: 11, B1: 10 } }), ruleset)).toThrow(RangeError)
    expect(() => validateScenario(makeIslandScenario({ initialUnits: { A0: 4, A1: 4, B0: 11, B1: 10 } }), ruleset)).toThrow(RangeError)
  })

  it("initialRoads が非陸・範囲外・負の traffic なら RangeError", () => {
    expect(() => validateScenario(makeIslandScenario({ initialRoads: [{ tileId: 3, traffic: 1 }] }), ruleset)).toThrow(RangeError)
    expect(() => validateScenario(makeIslandScenario({ initialRoads: [{ tileId: 12, traffic: 1 }] }), ruleset)).toThrow(RangeError)
    expect(() => validateScenario(makeIslandScenario({ initialRoads: [{ tileId: 99, traffic: 1 }] }), ruleset)).toThrow(RangeError)
    expect(() => validateScenario(makeIslandScenario({ initialRoads: [{ tileId: 5, traffic: -1 }] }), ruleset)).toThrow(RangeError)
  })

  it("陸マス数が economicVictoryTiles 未満なら到達不能として RangeError", () => {
    const tight = makeIslandRuleset({ baseConfig: { ...ISLAND_BASE_CONFIG, economicVictoryTiles: 15 } })
    expect(() => validateScenario(makeIslandScenario(), tight)).toThrow(RangeError)
  })

  it("カスタムグラフは無向対称・自己ループなしでなければならない", () => {
    const custom = (adjacency: Record<number, number[]>) =>
      makeIslandScenario({
        graph: { kind: "custom", terrain, landFeatures: makeIslandScenario().graph.landFeatures, adjacency },
      })
    const ring: Record<number, number[]> = {}
    for (let i = 0; i < 16; i++) ring[i] = [(i + 15) % 16, (i + 1) % 16].sort((a, b) => a - b)
    expect(() => validateScenario(custom(ring), ruleset)).not.toThrow()
    expect(() => validateScenario(custom({ ...ring, 0: [1, 15, 0] }), ruleset)).toThrow(RangeError)
    expect(() => validateScenario(custom({ ...ring, 0: [1, 15, 7] }), ruleset)).toThrow(RangeError)
  })
})

describe("validateCoreIslandManifest", () => {
  it("正常なマニフェストは通過する", () => {
    expect(() => validateCoreIslandManifest(makeIslandManifest())).not.toThrow()
  })

  it("シナリオが参照する資源スロット・特徴 ID が tileSpecs に無ければ RangeError", () => {
    expect(() => validateCoreIslandManifest(makeIslandManifest({ scenario: makeIslandScenario({ resourceSlots: { 2: "unknown_slot" } }) }))).toThrow(RangeError)
    const { ["feature:Hill"]: _hill, ...noHill } = ISLAND_TILE_SPECS
    expect(() => validateCoreIslandManifest(makeIslandManifest({ ruleset: makeIslandRuleset({ tileSpecs: noHill }) }))).toThrow(RangeError)
  })

  it("三択必須シナリオで ruinsCandidateCount が 3 でない（4・2・1）なら RangeError（プール長5でも）", () => {
    for (const count of [4, 2, 1]) {
      const ruleset = makeIslandRuleset({ baseConfig: createRuleConfig({ ...ISLAND_BASE_CONFIG, ruinsCandidateCount: count }) })
      expect(ruleset.ruinsPool).toHaveLength(5)
      expect(() => validateCoreIslandManifest(makeIslandManifest({ ruleset })), `count=${count}`).toThrow(RangeError)
    }
  })

  it("三択必須シナリオでプール長が 3 未満・ruinsChoiceEnabled=false なら RangeError", () => {
    const short = makeIslandRuleset({ ruinsPool: makeIslandRuleset().ruinsPool.slice(0, 2) })
    expect(() => validateCoreIslandManifest(makeIslandManifest({ ruleset: short }))).toThrow(RangeError)
    const off = makeIslandRuleset({ baseConfig: createRuleConfig({ ...ISLAND_BASE_CONFIG, ruinsChoiceEnabled: false }) })
    expect(() => validateCoreIslandManifest(makeIslandManifest({ ruleset: off, requireThreeChoiceRuins: true }))).toThrow(RangeError)
  })

  it("三択運用でない島（requireThreeChoiceRuins: false）は候補数 1 を許す", () => {
    const one = makeIslandRuleset({ baseConfig: createRuleConfig({ ...ISLAND_BASE_CONFIG, ruinsCandidateCount: 1 }) })
    expect(() => validateCoreIslandManifest(makeIslandManifest({ ruleset: one, requireThreeChoiceRuins: false }))).not.toThrow()
  })
})
