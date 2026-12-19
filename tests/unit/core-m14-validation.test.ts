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
import { createInitialStateFromIsland } from "../../src/core/engine.ts"
import { buildRulesetFromRuleConfig } from "../../src/core/islands/classic-compat.ts"
import { sealScenario } from "../../src/core/islands/classic-mediterranean.ts"
import { CORE_ISLAND_MANIFESTS, ISLAND_IDS } from "../../src/core/islands/index.ts"
import type { ScenarioDefinition } from "../../src/core/extension-types.ts"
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
        // 環では海 3・山 12 に挟まれた 13〜2 へ首都から移動規則で届かないので、初期領有は届くマスだけにする（M14-A1-M3）。
        initialOwners: { A: [4], B: [11] },
      })
    const ring: Record<number, number[]> = {}
    for (let i = 0; i < 16; i++) ring[i] = [(i + 15) % 16, (i + 1) % 16].sort((a, b) => a - b)
    expect(() => validateScenario(custom(ring), ruleset)).not.toThrow()
    expect(() => validateScenario(custom({ ...ring, 0: [1, 15, 0] }), ruleset)).toThrow(RangeError)
    expect(() => validateScenario(custom({ ...ring, 0: [1, 15, 7] }), ruleset)).toThrow(RangeError)
  })
})

/** revision を除いた本体を書き換えて封印し直す。 */
const reseal = (sc: ScenarioDefinition, patch: Partial<Omit<ScenarioDefinition, "revision">>): ScenarioDefinition => {
  const { revision: _r, ...body } = sc
  return sealScenario({ ...body, ...patch })
}

describe("M14-A1-M2: 初期道路は実効道路閾値以上（traffic >= max(1, 実効閾値)）", () => {
  const ruleset = makeIslandRuleset()

  it("traffic: 0 の初期道路は RangeError（基礎閾値2の平地・閾値上書き1の森の両方）", () => {
    expect(() => validateScenario(makeIslandScenario({ initialRoads: [{ tileId: 5, traffic: 0 }] }), ruleset)).toThrow(RangeError)
    expect(() => validateScenario(makeIslandScenario({ initialRoads: [{ tileId: 14, traffic: 0 }] }), ruleset)).toThrow(RangeError)
  })

  it("平地（基礎閾値2）は traffic 1 で RangeError・2 で通過、森（RoadThresholdOverride 1）は traffic 1 で通過", () => {
    expect(() => validateScenario(makeIslandScenario({ initialRoads: [{ tileId: 5, traffic: 1 }] }), ruleset)).toThrow(/実効道路閾値 2/)
    expect(() => validateScenario(makeIslandScenario({ initialRoads: [{ tileId: 5, traffic: 2 }] }), ruleset)).not.toThrow()
    expect(() => validateScenario(makeIslandScenario({ initialRoads: [{ tileId: 14, traffic: 1 }] }), ruleset)).not.toThrow()
  })

  it("ferro_cogs の鉄橋を traffic: 0 にした改訂は検証・初期化とも RangeError（hasRoad: true で開通させない）", () => {
    const m = CORE_ISLAND_MANIFESTS.ferro_cogs
    const zero = reseal(m.scenario, { initialRoads: m.scenario.initialRoads.map((r) => ({ ...r, traffic: 0 })) })
    expect(() => validateScenario(zero, m.ruleset)).toThrow(RangeError)
    expect(() => createInitialStateFromIsland({ ...m, scenario: zero }, { civA: Object.keys(m.ruleset.civilizations)[0], civB: Object.keys(m.ruleset.civilizations)[0] })).toThrow(RangeError)
  })

  it("初期化した hasRoad は実効閾値の判定と一致する（本番4島）", () => {
    for (const id of ISLAND_IDS) {
      const m = CORE_ISLAND_MANIFESTS[id]
      const civ = Object.keys(m.ruleset.civilizations)[0]
      const s = createInitialStateFromIsland(m, { civA: civ, civB: civ })
      for (const r of m.scenario.initialRoads) {
        expect(s.tiles[r.tileId].hasRoad, `${id} ${r.tileId}`).toBe(true)
        expect(s.tiles[r.tileId].traffic).toBe(r.traffic)
      }
    }
  })
})

describe("M14-A1-M3: 分断グラフ（首都の連結成分が勝利に届かない・両首都が非連結）は RangeError", () => {
  it("classic_mediterranean の36マスを辺のないカスタムグラフにすると、検証・初期化とも RangeError", () => {
    const m = CORE_ISLAND_MANIFESTS.classic_mediterranean
    const g = m.scenario.graph
    const adjacency: Record<number, number[]> = {}
    for (let t = 0; t < g.terrain.length; t++) adjacency[t] = []
    const edgeless = reseal(m.scenario, { graph: { kind: "custom", terrain: g.terrain, landFeatures: g.landFeatures, adjacency } })
    expect(() => validateScenario(edgeless, m.ruleset)).toThrow(RangeError)
    expect(() => validateCoreIslandManifest({ ...m, scenario: edgeless })).toThrow(RangeError)
    const civ = Object.keys(m.ruleset.civilizations)[0]
    expect(() => createInitialStateFromIsland({ ...m, scenario: edgeless }, { civA: civ, civB: civ })).toThrow(RangeError)
  })

  it("両首都が別々の連結成分にある（どちらの成分も勝利必要数以上）なら RangeError", () => {
    // 16マスの環を 0-7 と 8-15 の2つの環に分ける。A 首都 4・B 首都 11。
    const sc = makeIslandScenario()
    const terrain = sc.graph.terrain.map(() => "Land" as const)
    const landFeatures = (sc.graph.landFeatures ?? []).map((f) => f)
    const twoRings: Record<number, number[]> = {}
    for (let i = 0; i < 8; i++) {
      twoRings[i] = [(i + 7) % 8, (i + 1) % 8].sort((a, b) => a - b)
      twoRings[i + 8] = [((i + 7) % 8) + 8, ((i + 1) % 8) + 8].sort((a, b) => a - b)
    }
    const ruleset = makeIslandRuleset({ baseConfig: { ...ISLAND_BASE_CONFIG, economicVictoryTiles: 4 } })
    const split = makeIslandScenario({ graph: { kind: "custom", terrain, landFeatures, adjacency: twoRings }, initialUnits: { A0: 4, A1: 5, B0: 11, B1: 10 } })
    expect(() => validateScenario(split, ruleset)).toThrow(/連結していない/)
    // 0-15 の1つの環なら同じ条件で通過する。
    const ring: Record<number, number[]> = {}
    for (let i = 0; i < 16; i++) ring[i] = [(i + 15) % 16, (i + 1) % 16].sort((a, b) => a - b)
    expect(() => validateScenario(makeIslandScenario({ graph: { kind: "custom", terrain, landFeatures, adjacency: ring } }), ruleset)).not.toThrow()
  })

  it("首都を含む連結成分が economicVictoryTiles 未満なら RangeError（陸マス総数は足りていても）", () => {
    // 陸マスは 14 あるが、海で区切って首都を含む成分を小さくする: 列3（3,7,11,15）のうち 11 を除く海 + 行2の 8,9,10 を海。
    const ruleset = makeIslandRuleset({ baseConfig: { ...ISLAND_BASE_CONFIG, economicVictoryTiles: 8 } })
    const base = makeIslandScenario()
    expect(() => validateScenario(base, ruleset)).not.toThrow()
    const ring: Record<number, number[]> = {}
    for (let i = 0; i < 16; i++) ring[i] = [(i + 15) % 16, (i + 1) % 16].sort((a, b) => a - b)
    // 環 0..15 で、A 首都 4 と B 首都 11 の間の弧 5..10 だけを陸、他を海にする（成分 4..11 = 8 マス、陸以外のマスの特徴は Plain）。
    const land = new Set([4, 5, 6, 7, 8, 9, 10, 11])
    const terrain = base.graph.terrain.map((_, t) => (land.has(t) ? ("Land" as const) : ("Sea" as const)))
    const landFeatures = (base.graph.landFeatures ?? []).map((f, t) => (land.has(t) ? f : "Plain"))
    const narrow = (economicVictoryTiles: number) =>
      validateScenario(
        makeIslandScenario({
          graph: { kind: "custom", terrain, landFeatures, adjacency: ring },
          initialOwners: { A: [4], B: [11] },
          initialRoads: [],
          resourceSlots: {},
        }),
        makeIslandRuleset({ baseConfig: { ...ISLAND_BASE_CONFIG, economicVictoryTiles } }),
      )
    expect(() => narrow(8)).not.toThrow()
    expect(() => narrow(9)).toThrow(RangeError)
    expect(ruleset.baseConfig.economicVictoryTiles).toBe(8)
  })

  it("本番4島はすべて連結性の検査を通過する", () => {
    for (const id of ISLAND_IDS) expect(() => validateCoreIslandManifest(CORE_ISLAND_MANIFESTS[id]), id).not.toThrow()
  })
})

describe("M14-A1-M3（再監査）: グラフ全体の連結性・移動規則の到達性・首都ごとの経済勝利の陸を個別に検証する", () => {
  // 4×4 odd-r の6近傍（フィクスチャの hex と同じ）を隣接リストにする。
  const hexAdjacency = (): Record<number, number[]> => {
    const adj: Record<number, number[]> = {}
    for (let t = 0; t < 16; t++) {
      const r = Math.floor(t / 4)
      const c = t % 4
      const deltas = r % 2 === 1
        ? [[-1, 0], [-1, 1], [0, -1], [0, 1], [1, 0], [1, 1]]
        : [[-1, -1], [-1, 0], [0, -1], [0, 1], [1, -1], [1, 0]]
      adj[t] = deltas
        .map(([dr, dc]) => [r + dr, c + dc])
        .filter(([nr, nc]) => nr >= 0 && nr < 4 && nc >= 0 && nc < 4)
        .map(([nr, nc]) => nr * 4 + nc)
        .sort((x, y) => x - y)
    }
    return adj
  }
  const withEdges = (adj: Record<number, number[]>, t: number, next: readonly number[]): Record<number, number[]> => {
    const out: Record<number, number[]> = {}
    for (const [k, list] of Object.entries(adj)) out[Number(k)] = list.filter((n) => n !== t)
    out[t] = [...next].sort((x, y) => x - y)
    for (const n of next) out[n] = [...out[n], t].sort((x, y) => x - y)
    return out
  }
  const ring16 = (): Record<number, number[]> => {
    const ring: Record<number, number[]> = {}
    for (let i = 0; i < 16; i++) ring[i] = [(i + 15) % 16, (i + 1) % 16].sort((a, b) => a - b)
    return ring
  }
  const base = makeIslandScenario()
  const featuresFor = (terrain: readonly ("Land" | "Sea" | "Mountain")[]) => (base.graph.landFeatures ?? []).map((f, t) => (terrain[t] === "Land" ? f : "Plain"))
  const civs = { civA: "none", civB: "none" }

  it("16マス盤で B の初期領有地 15 をグラフから孤立させると RangeError（検証・初期化とも）", () => {
    const hexAsCustom = makeIslandScenario({ graph: { kind: "custom", terrain: base.graph.terrain, landFeatures: base.graph.landFeatures, adjacency: hexAdjacency() } })
    expect(() => validateScenario(hexAsCustom, makeIslandRuleset())).not.toThrow()
    // 15 の辺をすべて外す（首都・初期部隊はすべて主成分にある）。
    const isolated = makeIslandScenario({ graph: { kind: "custom", terrain: base.graph.terrain, landFeatures: base.graph.landFeatures, adjacency: withEdges(hexAdjacency(), 15, []) } })
    expect(isolated.initialOwners?.B).toContain(15)
    expect(() => validateScenario(isolated, makeIslandRuleset())).toThrow(/盤面グラフ全体が連結していない/)
    expect(() => validateCoreIslandManifest(makeIslandManifest({ scenario: isolated }))).toThrow(RangeError)
    expect(() => createInitialStateFromIsland(makeIslandManifest({ scenario: isolated }), civs)).toThrow(RangeError)
    // グラフは連結でも、15 が山 12 にしか接しなければ首都から移動規則で届かないので RangeError。
    const behindMountain = makeIslandScenario({ graph: { kind: "custom", terrain: base.graph.terrain, landFeatures: base.graph.landFeatures, adjacency: withEdges(hexAdjacency(), 15, [12]) } })
    expect(() => validateScenario(behindMountain, makeIslandRuleset())).toThrow(/初期領有 15 に首都から移動規則で到達できない/)
  })

  // 環 0..15: A 側の陸 0..6（首都 4）、海 7・8・15、B 側の陸 9..14（首都 11）。両首都は海路でだけつながる。
  const seaTerrain = Array.from({ length: 16 }, (_, t) => ([7, 8, 15].includes(t) ? ("Sea" as const) : ("Land" as const)))
  const seaRoute = makeIslandScenario({
    graph: { kind: "custom", terrain: seaTerrain, landFeatures: featuresFor(seaTerrain), adjacency: ring16() },
    initialOwners: { A: [4], B: [11] },
    initialRoads: [],
    resourceSlots: {},
  })
  const sea = (seaPassable: boolean) => makeIslandRuleset({ baseConfig: createRuleConfig({ ...ISLAND_BASE_CONFIG, seaPassable }) })

  it("両首都を海路で結び各首都側に経済勝利の必要陸マス数を確保した seaPassable: true の盤面は検証・初期化を通過する", () => {
    expect(ISLAND_BASE_CONFIG.economicVictoryTiles).toBe(8)
    expect(() => validateScenario(seaRoute, sea(true))).not.toThrow()
    expect(() => validateCoreIslandManifest(makeIslandManifest({ ruleset: sea(true), scenario: seaRoute }))).not.toThrow()
    const s = createInitialStateFromIsland(makeIslandManifest({ ruleset: sea(true), scenario: seaRoute }), civs)
    expect(s.board.capitals).toEqual({ A: 4, B: 11 })
    expect(s.config.seaPassable).toBe(true)
    // 同じ盤でも海へ進めなければ、首都間が移動規則で連結しないので RangeError。
    expect(() => validateScenario(seaRoute, sea(false))).toThrow(/連結していない/)
  })

  it("seaPassable: true でも山で隔てられ、首都から届く通行可能な陸が economicVictoryTiles 未満なら RangeError", () => {
    // 環 0..15: 首都側の陸 4・5・6・10・11（5マス）と海 3・7・8・9、山 2・12 の向こうの陸 13・14・15・0・1（5マス、到達不能）。
    const terrain = Array.from({ length: 16 }, (_, t) =>
      [3, 7, 8, 9].includes(t) ? ("Sea" as const) : [2, 12].includes(t) ? ("Mountain" as const) : ("Land" as const))
    expect(terrain.filter((t) => t === "Land")).toHaveLength(10)
    const split = makeIslandScenario({
      graph: { kind: "custom", terrain, landFeatures: featuresFor(terrain), adjacency: ring16() },
      initialOwners: { A: [4], B: [11] },
      initialRoads: [],
      resourceSlots: {},
    })
    expect(() => validateScenario(split, sea(true))).toThrow(/移動規則で届く通行可能な陸 5 マスが経済勝利の必要接続数 8 に届かない/)
    expect(() => createInitialStateFromIsland(makeIslandManifest({ ruleset: sea(true), scenario: split }), civs)).toThrow(RangeError)
    // 必要数を 5 に下げれば通過する（陸マスの総数 10 を合算していない）。
    const low = makeIslandRuleset({ baseConfig: createRuleConfig({ ...ISLAND_BASE_CONFIG, seaPassable: true, economicVictoryTiles: 5 }) })
    expect(() => validateScenario(split, low)).not.toThrow()
    const six = makeIslandRuleset({ baseConfig: createRuleConfig({ ...ISLAND_BASE_CONFIG, seaPassable: true, economicVictoryTiles: 6 }) })
    expect(() => validateScenario(split, six)).toThrow(RangeError)
  })
})

describe("M14-A1-M4: tileSpecs の passable: false を連結性・初期配置の検証に含める", () => {
  const blocking = (ids: readonly string[]) =>
    makeIslandRuleset({
      tileSpecs: Object.fromEntries(Object.entries(ISLAND_TILE_SPECS).map(([k, v]) => [k, ids.includes(k) ? { ...v, passable: false } : v])),
    })

  it("初期部隊・首都が passable: false の特徴の上なら RangeError", () => {
    // 森（0・1・14）を通行不能にし、A1 を森 14 へ置く。
    expect(() =>
      validateScenario(makeIslandScenario({ initialUnits: { A0: 4, A1: 14, B0: 11, B1: 10 } }), blocking(["feature:Forest"])),
    ).toThrow(/通行不能/)
    // 初期領有も通行可能な陸でなければならない（森 0 を A の初期領有から外せば通過。M14-A1-M3）。
    expect(() => validateScenario(makeIslandScenario(), blocking(["feature:Forest"]))).toThrow(/初期領有 0 が通行不能/)
    expect(() => validateScenario(makeIslandScenario({ initialOwners: { A: [4], B: [11, 15] } }), blocking(["feature:Forest"]))).not.toThrow()
  })

  it("passable: false の帯が両首都を分断するなら RangeError（同じ盤で通行可なら通過）", () => {
    // 1 本の経路 4-5-6-7-8-9-10-11 の環で、遺跡 6 を通行不能にすると両首都が分断される。
    const sc = makeIslandScenario()
    const ring: Record<number, number[]> = {}
    for (let i = 0; i < 16; i++) ring[i] = [(i + 15) % 16, (i + 1) % 16].sort((a, b) => a - b)
    const land = new Set([4, 5, 6, 7, 8, 9, 10, 11])
    const terrain = sc.graph.terrain.map((_, t) => (land.has(t) ? ("Land" as const) : ("Sea" as const)))
    const landFeatures = (sc.graph.landFeatures ?? []).map((f, t) => (land.has(t) ? f : "Plain"))
    const path = makeIslandScenario({
      graph: { kind: "custom", terrain, landFeatures, adjacency: ring },
      initialOwners: { A: [4], B: [11] },
      initialRoads: [],
      resourceSlots: {},
    })
    const lowVictory = (ids: readonly string[]) => {
      const r = blocking(ids)
      const { revision: _rev, ...body } = r
      return { ...body, baseConfig: { ...r.baseConfig, economicVictoryTiles: 2 }, revision: computeDefinitionRevision({ ...body, baseConfig: { ...r.baseConfig, economicVictoryTiles: 2 } }) } as RulesetDefinition
    }
    expect(() => validateScenario(path, lowVictory([]))).not.toThrow()
    expect(() => validateScenario(path, lowVictory(["feature:Ruins"]))).toThrow(/連結していない/)
    expect(() => validateCoreIslandManifest(makeIslandManifest({ ruleset: lowVictory(["feature:Ruins"]), scenario: path }))).toThrow(RangeError)
  })

  it("資源スロットの passable: false も分断・成分の大きさに数える", () => {
    // 4×4 盤（economicVictoryTiles 8）で、資源 2・13 を通行不能にしても成分は十分大きい → 通過。
    const r = makeIslandRuleset({
      tileSpecs: { ...ISLAND_TILE_SPECS, nectar: { ...ISLAND_TILE_SPECS.nectar, passable: false } },
    })
    expect(() => validateScenario(makeIslandScenario(), r)).not.toThrow()
    // 首都 4 の上を資源（nectar・通行不能）にすると RangeError。
    const sc = makeIslandScenario()
    const landFeatures = (sc.graph.landFeatures ?? []).map((f, t) => (t === 4 ? ("Resource" as const) : f))
    const onCapital = makeIslandScenario({ graph: { ...(sc.graph as Extract<typeof sc.graph, { kind: "hex" }>), landFeatures }, resourceSlots: { 2: "nectar", 4: "nectar", 13: "nectar" } })
    expect(() => validateScenario(onCapital, r)).toThrow(/通行不能/)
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
