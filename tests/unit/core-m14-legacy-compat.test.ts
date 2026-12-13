// M14-WP1: 旧 M3〜M10 実装との互換（資源 11 種＋既定 Resource の写像、grain の動的導出、異種鉄の非累積、下限 0、
// 既存プリセット・5盤面・25文明組合せ・資源バリアントの AI 対戦ダイジェスト一致）。
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  CIVILIZATION_IDS,
  applyCivilizationsToConfig,
  applyCommand,
  createInitialState,
  firstArrivalScienceOf,
  firstArrivalTreasuryOf,
  getEffectiveFacilityCost,
  getEffectiveMeleeAttackPower,
  getEffectiveRecruitCost,
  projectObservation,
  simulateAiMatch,
  stableScienceOf,
  stableTreasuryOf,
} from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { applyAutoHeal } from "../../src/core/economy.ts"
import type { GameEventBody } from "../../src/core/events.ts"
import { validateRuleset } from "../../src/core/island-validator.ts"
import { buildRulesetFromRuleConfig } from "../../src/core/islands/classic-compat.ts"
import * as Rules from "../../src/core/ruleset.ts"
import {
  M3_RULE_CONFIG,
  M10_RULE_CONFIG,
  RESOURCE_VARIANTS,
  createRuleConfig,
  getFacilityCost,
} from "../../src/core/ruleset.ts"
import type { ResourceVariant, RuleConfig } from "../../src/core/ruleset.ts"
import { BOARD_IDS, FACILITY_TYPES } from "../../src/core/types.ts"
import type { FacilityType, TileState } from "../../src/core/types.ts"

const PRESET_NAMES = [
  "M3_RULE_CONFIG",
  "M4A_RULE_CONFIG",
  "M4B_RULE_CONFIG",
  "M5A_RULE_CONFIG",
  "M5C_RULE_CONFIG",
  "M8_RULE_CONFIG",
  "M9_RULE_CONFIG",
  "M10_RULE_CONFIG",
] as const
const PRESETS: Readonly<Record<string, RuleConfig>> = Object.fromEntries(
  PRESET_NAMES.map((name) => [name, (Rules as unknown as Record<string, RuleConfig>)[name]]),
)

// ---- 旧実装（WP-1 直前の economy.ts）のオラクル。比較専用に凍結コピーする。 ----
type Variant = ResourceVariant | null
const variantOf = (tile: TileState, config: RuleConfig): Variant =>
  tile.feature !== "Resource" ? null : (config.resourceVariants[tile.id] ?? null)
const legacy = {
  firstTreasury(tile: TileState, c: RuleConfig): number {
    const v = variantOf(tile, c)
    if (v === "grain") return c.firstArrivalIncome + c.resourceFirstArrivalTreasury
    if (v === "iron_recruit" || v === "iron_heal") return c.firstArrivalIncome + 1
    if (v !== null) return c.firstArrivalIncome
    return c.firstArrivalIncome + (tile.feature === "Resource" ? c.resourceFirstArrivalTreasury : 0)
  },
  firstScience(tile: TileState, c: RuleConfig): number {
    const v = variantOf(tile, c)
    if (v === "ore_front") return 2
    if (v === "ore1" || v === "ore2") return 1
    if (v !== null) return 0
    return tile.feature === "Resource" ? c.resourceFirstArrivalScience : 0
  },
  stableTreasury(tile: TileState, connected: boolean, c: RuleConfig, dom: boolean): number {
    const v = variantOf(tile, c)
    let resource = 0
    if (v === "grain" || (v === null && tile.feature === "Resource")) resource = connected ? c.resourceBonusTreasury : c.resourceEnclaveBonusTreasury
    else if (v === "iron_recruit" || v === "iron_heal") resource = connected ? 1 : 0
    const facility = tile.facilities.includes("Economic") ? (connected ? c.economicFacilityIncome : c.economicFacilityEnclaveIncome) : 0
    const domestic = dom && tile.terrain === "Land" && tile.facilities.includes("Economic") ? c.domesticFacilityBonus : 0
    return (connected ? c.connectedIncome : c.enclaveIncome) + resource + facility + domestic
  },
  stableScience(tile: TileState, connected: boolean, isCapital: boolean, c: RuleConfig, dom: boolean): number {
    const capital = isCapital && connected ? c.capitalScienceIncome : 0
    const v = variantOf(tile, c)
    let resource = 0
    if (v === "ore1" || v === "ore_front") resource = 1
    else if (v === "ore2") resource = connected ? 2 : 1
    else if (v === "iron_rec_sci") resource = connected ? 1 : 0
    else if (v === null && tile.feature === "Resource") resource = connected ? c.resourceScienceConnected : c.resourceScienceEnclave
    const facility = tile.facilities.includes("Science") ? (connected ? c.scienceFacilityOutput : c.scienceFacilityEnclaveOutput) : 0
    const domestic = dom && tile.terrain === "Land" && tile.facilities.includes("Science") ? c.domesticFacilityBonus : 0
    return capital + resource + facility + domestic
  },
}

const tileOf = (id: number, feature: TileState["feature"], facilities: readonly FacilityType[] = []): TileState => ({
  id,
  terrain: "Land",
  owner: "A",
  traffic: 0,
  hasRoad: false,
  harvestedThisTurn: false,
  feature,
  ruinsExplored: false,
  facilities,
})

describe("互換 Ruleset（buildRulesetFromRuleConfig）", () => {
  it("M3〜M10 の全プリセットで静的検証を通り、資源 11 種＋既定 Resource の tileSpecs を持つ", () => {
    for (const [name, config] of Object.entries(PRESETS)) {
      const ruleset = buildRulesetFromRuleConfig(config)
      expect(() => validateRuleset(ruleset), name).not.toThrow()
      for (const v of RESOURCE_VARIANTS) expect(ruleset.tileSpecs[v], `${name}:${v}`).toBeDefined()
      expect(ruleset.tileSpecs.Resource).toBeDefined()
      expect(Object.values(ruleset.tileSpecs).every((spec) => spec.effects.length <= 2)).toBe(true)
    }
  })

  it("共有 stackKey と appliesTo の写像（iron_recruit 系3種・iron_heal 系2種・iron_atk は melee_all）", () => {
    const specs = buildRulesetFromRuleConfig(M10_RULE_CONFIG).tileSpecs
    for (const v of ["iron_recruit", "iron_recruit_0t", "iron_rec_sci"]) {
      expect(specs[v].effects).toContainEqual(expect.objectContaining({ kind: "ConnectedCostDiscount", target: "recruit", discount: 2, stackKey: "m10_iron_recruit_discount" }))
    }
    for (const v of ["iron_heal", "iron_heal_0t"]) {
      expect(specs[v].effects).toContainEqual(expect.objectContaining({ kind: "AutoHealMod", delta: 1, stackKey: "m10_iron_heal_bonus" }))
    }
    expect(specs.iron_atk.effects).toEqual([
      { kind: "CombatAtkMod", delta: 1, appliesTo: "melee_all", scope: "connectedEmpire", stackKey: "m10_iron_atk_bonus" },
    ])
    expect(specs.iron_fac_0t.effects).toContainEqual(expect.objectContaining({ kind: "ConnectedCostDiscount", target: "facility", stackKey: "m10_iron_fac_discount" }))
  })

  it("grain の先着・安定産出は baseConfig から導出（M3 = 0/0/0、M10 = 1/2/1）", () => {
    const m3 = buildRulesetFromRuleConfig(M3_RULE_CONFIG).tileSpecs.grain
    expect([m3.firstArrivalYield?.treasury ?? 0, m3.stableYield?.treasury ?? 0, m3.stableYield?.enclaveTreasury ?? 0]).toEqual([0, 0, 0])
    const m10 = buildRulesetFromRuleConfig(M10_RULE_CONFIG).tileSpecs.grain
    expect([m10.firstArrivalYield?.treasury ?? 0, m10.stableYield?.treasury ?? 0, m10.stableYield?.enclaveTreasury ?? 0]).toEqual([1, 2, 1])
  })

  it("M3 プリセット上の grain 比較ケース: 先着・接続・飛び地の産出が旧実装と一致し増えない", () => {
    const config = createRuleConfig({ ...M3_RULE_CONFIG, resourceVariants: { 7: "grain" } })
    const tile = tileOf(7, "Resource")
    expect(firstArrivalTreasuryOf(tile, config)).toBe(config.firstArrivalIncome)
    expect(stableTreasuryOf(tile, true, config)).toBe(config.connectedIncome)
    expect(stableTreasuryOf(tile, false, config)).toBe(config.enclaveIncome)
    const m10 = createRuleConfig({ ...M10_RULE_CONFIG, resourceVariants: { 7: "grain" } })
    expect(firstArrivalTreasuryOf(tile, m10)).toBe(m10.firstArrivalIncome + 1)
    expect(stableTreasuryOf(tile, true, m10)).toBe(m10.connectedIncome + 2)
    expect(stableTreasuryOf(tile, false, m10)).toBe(m10.enclaveIncome + 1)
  })
})

describe("経済の計算関数: 全 11 資源バリアント＋既定 Resource × 全プリセットで旧実装と一致", () => {
  const variants: (ResourceVariant | null)[] = [null, ...RESOURCE_VARIANTS]
  const facilitySets: (readonly FacilityType[])[] = [[], ["Economic"], ["Science"], ["Economic", "Science", "Defense"]]
  it("先着（資金・科学）・安定（資金・科学、接続/飛び地、首都、内政、施設）", () => {
    let checked = 0
    for (const [name, preset] of Object.entries(PRESETS)) {
      for (const variant of variants) {
        const config = createRuleConfig({ ...preset, resourceVariants: variant === null ? {} : { 3: variant } })
        for (const feature of ["Resource", "Plain", "Forest"] as const) {
          for (const facilities of facilitySets) {
            const tile = tileOf(3, feature, facilities)
            const tag = `${name}/${variant}/${feature}/${facilities.join("+")}`
            expect(firstArrivalTreasuryOf(tile, config), tag).toBe(legacy.firstTreasury(tile, config))
            expect(firstArrivalScienceOf(tile, config), tag).toBe(legacy.firstScience(tile, config))
            for (const connected of [true, false]) {
              for (const dom of [true, false]) {
                expect(stableTreasuryOf(tile, connected, config, dom), tag).toBe(legacy.stableTreasury(tile, connected, config, dom))
                for (const cap of [true, false]) {
                  expect(stableScienceOf(tile, connected, cap, config, dom), tag).toBe(legacy.stableScience(tile, connected, cap, config, dom))
                  checked++
                }
              }
            }
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(1000)
  })
})

describe("接続効果の非累積（共有 stackKey）と下限 0", () => {
  const stateWith = (variants: Record<number, ResourceVariant>, config: Partial<RuleConfig> = {}) => {
    const cfg = createRuleConfig({ ...M10_RULE_CONFIG, ...config, resourceVariants: variants })
    const ids = Object.keys(variants).map(Number)
    const tiles = Object.fromEntries(ids.map((id) => [id, tileOf(id, "Resource")]))
    return { tiles, connectedTiles: { A: ids, B: [] }, config: cfg }
  }

  it("異種鉄資源の同時接続: iron_recruit + iron_rec_sci + iron_recruit_0t でも徴兵費 -2（-6 にならない）", () => {
    const s = stateWith({ 1: "iron_recruit", 2: "iron_rec_sci", 3: "iron_recruit_0t" })
    expect(getEffectiveRecruitCost(s, "A")).toBe(s.config.recruitCost - 2)
    expect(getEffectiveRecruitCost(s, "B")).toBe(s.config.recruitCost)
  })

  it("異種鉄資源の同時接続: iron_heal + iron_heal_0t でも自動回復 +1（+2 にならない）", () => {
    const s = stateWith({ 1: "iron_heal", 2: "iron_heal_0t" })
    const unit = {
      id: "A0", owner: "A" as const, pos: 1, hp: 1, mp: 0, actedThisTurn: false, hasMovedThisTurn: false,
      visitedThisTurn: [], stationedAtTurnStart: 1, newlyRecruited: false,
    }
    const events: GameEventBody[] = []
    const healed = applyAutoHeal({ A0: unit }, s.connectedTiles, "A", s.config, { push: (e) => events.push(e) }, s.tiles)
    expect(healed.A0.hp).toBe(1 + s.config.healAmount + 1)
    expect(events).toEqual([{ kind: "UnitAutoHealed", unitId: "A0", owner: "A", tileId: 1, amount: s.config.healAmount + 1, newHp: healed.A0.hp }])
  })

  it("iron_fac_0t は全施設 -2、iron_atk は近接攻撃力 +1（非累積）", () => {
    const s = stateWith({ 1: "iron_fac_0t", 2: "iron_atk", 3: "iron_atk" })
    for (const f of FACILITY_TYPES) expect(getEffectiveFacilityCost(s, "A", f)).toBe(getFacilityCost(s.config, f) - 2)
    expect(getEffectiveMeleeAttackPower(s, "A")).toBe(s.config.attackPower + 1)
    expect(getEffectiveMeleeAttackPower(s, "B")).toBe(s.config.attackPower)
  })

  it("costHelperClampZeroTest 互換: 割引で徴兵費・施設費が負にならず 0 に丸める", () => {
    const s = stateWith({ 1: "iron_recruit", 2: "iron_fac_0t" }, { recruitCost: 1, economicFacilityCost: 1 })
    expect(getEffectiveRecruitCost(s, "A")).toBe(0)
    expect(getEffectiveFacilityCost(s, "A", "Economic")).toBe(0)
  })
})

describe("勝利閾値の下限 0（VictoryThresholdMod 経路）が旧 Math.max(0, base - discount) と一致", () => {
  it("M3 / M10 × 割引 0〜閾値超過 × 両勢力で経済勝利資金・中世コストが旧式と一致し、負にならない", () => {
    for (const preset of [M3_RULE_CONFIG, M10_RULE_CONFIG]) {
      const econ = preset.economicVictoryTreasury
      const med = preset.medievalTechCost
      for (const discount of [0, 1, econ - 1, econ, econ + 1, econ + 50, med, med + 7]) {
        if (discount < 0) continue
        const config = createRuleConfig({
          ...preset,
          playerEconomicTreasuryDiscount: { A: discount, B: 0 },
          playerMedievalCostDiscount: { A: 0, B: discount },
        })
        const tag = `${preset === M3_RULE_CONFIG ? "M3" : "M10"}/discount=${discount}`
        expect(Rules.getEconomicVictoryTreasury(config, "A"), tag).toBe(Math.max(0, econ - discount))
        expect(Rules.getEconomicVictoryTreasury(config, "B"), tag).toBe(econ)
        expect(Rules.getTechCost(config, "Medieval", "B"), tag).toBe(Math.max(0, med - discount))
        expect(Rules.getTechCost(config, "Medieval", "A"), tag).toBe(med)
        expect(Rules.getTechCost(config, "Medieval"), tag).toBe(med)
      }
    }
  })

  it("閾値 0 へクランプされた内訳は clamped を記録し、値は 0", () => {
    const config = createRuleConfig({ ...M10_RULE_CONFIG, playerEconomicTreasuryDiscount: { A: M10_RULE_CONFIG.economicVictoryTreasury + 5, B: 0 } })
    const r = Rules.getEconomicVictoryTreasuryBreakdown(config, "A")
    expect(r.value).toBe(0)
    expect(r.breakdown.some((e) => e.status === "clamped")).toBe(true)
  })
})

describe("M3〜M10 既存振る舞いの一致（WP-1 直前の実装で採取した AI 対戦ダイジェスト）", () => {
  const golden = JSON.parse(readFileSync(new URL("./fixtures/m14-legacy-golden.json", import.meta.url), "utf8")) as Record<string, string>
  const fnv = (s: string): string => {
    let h = 0x811c9dc5
    for (const b of new TextEncoder().encode(s)) {
      h ^= b
      h = Math.imul(h, 0x01000193) >>> 0
    }
    return h.toString(16).padStart(8, "0")
  }
  // WP-1 で観測射影に追加したフィールド（新規・任意）は旧ダイジェストに含まれないため除外して比較する。
  const NEW_OBSERVATION_KEYS = new Set(["ownEmblems", "opponentEmblems", "resourceSlotId"])
  const replacer = (key: string, value: unknown) => (NEW_OBSERVATION_KEYS.has(key) ? undefined : value)
  const strip = (st: EngineState) => {
    const { board: _b, config: _c, ...rest } = st
    return rest
  }
  const digest = (r: ReturnType<typeof simulateAiMatch>): string =>
    fnv(
      JSON.stringify(
        {
          e: r.events,
          s: strip(r.state),
          d: r.decisions.map((d) => [d.command, d.score]),
          oa: projectObservation(r.state, "A"),
          ob: projectObservation(r.state, "B"),
        },
        replacer,
      ),
    )

  it("8 プリセット × 既存 5 盤面（BOARD_IDS）", () => {
    for (const [name, config] of Object.entries(PRESETS)) {
      for (const b of BOARD_IDS) expect(digest(simulateAiMatch({ boardId: b, config })), `${name}/${b}`).toBe(golden[`${name}/${b}`])
    }
  })

  it("8 プリセット × 5 盤面 × 3 シード（攻撃的プロファイル、近接・長距離・クリティカルを含む）", () => {
    for (const [name, cfg] of Object.entries(PRESETS)) {
      for (const b of BOARD_IDS) {
        for (const seed of [1, 7, 42]) {
          const config = createRuleConfig({ ...cfg, rngSeed: seed })
          const r = simulateAiMatch({ boardId: b, config, profiles: { A: "aggressive", B: "aggressive" } })
          expect(digest(r), `${name}/${b}/aggr/${seed}`).toBe(golden[`${name}/${b}/aggr/${seed}`])
        }
      }
    }
  })

  it("M10 の全 25 文明組合せ（5×5）", () => {
    for (const a of CIVILIZATION_IDS) {
      for (const b of CIVILIZATION_IDS) {
        const config = applyCivilizationsToConfig(M10_RULE_CONFIG, { A: a, B: b })
        expect(digest(simulateAiMatch({ boardId: "grid6x6_hex", config })), `${a}-${b}`).toBe(golden[`M10civ/${a}-${b}`])
      }
    }
  })

  it("既定盤面に出ない資源バリアント（iron_atk 等）を含む全 11 種 × M3/M10", () => {
    for (const v of RESOURCE_VARIANTS) {
      const variants = { 1: v, 34: v, 11: v, 24: v, 13: v, 22: v }
      const m10 = createRuleConfig({ ...M10_RULE_CONFIG, resourceVariants: variants })
      expect(digest(simulateAiMatch({ boardId: "grid6x6_hex", config: m10 })), `M10/${v}`).toBe(golden[`M10var/${v}`])
      const m3 = createRuleConfig({ ...M3_RULE_CONFIG, resourceVariants: variants })
      expect(digest(simulateAiMatch({ boardId: "grid6x6_hex", config: m3 })), `M3/${v}`).toBe(golden[`M3var/${v}`])
    }
  })

  it("互換経路の状態に M14 の新規フィールド（紋章・Ruleset・島 ID・アーキタイプ）を追加しない", () => {
    const s = createInitialState("grid6x6_hex", M10_RULE_CONFIG)
    expect(s.factionEmblems).toBeUndefined()
    expect(s.rulesetDef).toBeUndefined()
    expect(s.islandId).toBeUndefined()
    expect(Object.values(s.units).every((u) => u.archetypeId === undefined)).toBe(true)
    const r = applyCommand(s, { kind: "StepMove", unitId: "A0", toTile: s.board.graph.neighbors(s.units.A0.pos)[0] })
    expect(r.state.factionEmblems).toBeUndefined()
  })
})
