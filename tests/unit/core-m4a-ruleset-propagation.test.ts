// M4a-T02c: M4a で追加した RuleConfig の全キーを上書きし、それぞれが期待どおりに挙動を変えることを個別に確かめる。
// 各ケースは「既定値での観測値」と「上書き後の観測値」を同じシナリオで測り、差が設定どおりであることを検証する。
import { describe, expect, it } from "vitest"
import { attackUnit, buildFacility, createInitialState, endPlayerTurn, recruitUnit } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { eventsOfKind } from "../../src/core/events.ts"
import { initRngState } from "../../src/core/rng.ts"
import { DEFAULT_RULE_CONFIG, M3_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import { craft, init7, ok } from "./helpers/m4a-craft.ts"
import type { Patch } from "./helpers/m4a-craft.ts"

const noCrit = { critRatePercent: 0 } as const

/** 先制ダメージ（A1 が攻撃側、B1 が防衛側）。 */
const strike = (overrides: Partial<RuleConfig>, patch: Patch, target: number): number => {
  const s = craft(init7({ ...noCrit, ...overrides }), patch)
  const { events } = ok(attackUnit(s, "A1", target))
  return eventsOfKind(events, "MeleeCombatResolved")[0].attackerDamageDealt
}

/** A の手番終了時のイベントと状態。 */
const endA = (overrides: Partial<RuleConfig>, patch: Patch) => ok(endPlayerTurn(craft(init7(overrides), patch)))

/** 試験で固定する M4a の全キー。DEFAULT_RULE_CONFIG の追加キーと一致することを最後に確かめる。 */
const covered = new Set<string>()
const cover = (...keys: (keyof RuleConfig)[]): void => keys.forEach((k) => covered.add(k))

describe("戦闘・行動枠・初期値の設定の伝播", () => {
  it("treasurySlotThresholds: 初期資金に対する行動枠の増え方が変わる", () => {
    cover("treasurySlotThresholds")
    expect(init7({ initialTreasury: 6 }).maxSlotsThisTurn).toBe(3)
    expect(init7({ initialTreasury: 6, treasurySlotThresholds: [5] }).maxSlotsThisTurn).toBe(4)
    expect(init7({ initialTreasury: 6, treasurySlotThresholds: [1, 2, 6] }).maxSlotsThisTurn).toBe(6)
    expect(init7({ initialTreasury: 30, treasurySlotThresholds: [] }).maxSlotsThisTurn).toBe(3)
  })

  it("initialScience: 両勢力の初期科学になる", () => {
    cover("initialScience")
    expect(init7().science).toEqual({ A: 0, B: 0 })
    expect(init7({ initialScience: 7 }).science).toEqual({ A: 7, B: 7 })
  })

  it("capitalScienceIncome: 接続中の首都の手番末科学になる", () => {
    cover("capitalScienceIncome")
    expect(endA({}, {}).state.science.A).toBe(1)
    expect(endA({ capitalScienceIncome: 4 }, {}).state.science.A).toBe(4)
    expect(endA({ capitalScienceIncome: 0 }, {}).state.science.A).toBe(0)
  })

  it("forestDefenseReduction: 森の防衛側へのダメージ減が変わる", () => {
    cover("forestDefenseReduction")
    const duel = { units: { A1: { pos: 2 }, B1: { pos: 8 } } }
    expect(strike({}, duel, 8)).toBe(1)
    expect(strike({ forestDefenseReduction: 0 }, duel, 8)).toBe(2)
    expect(strike({ forestDefenseReduction: 5 }, duel, 8)).toBe(1)
  })

  it("hillAttackBonus: 丘に留まる攻撃側の加算が変わる", () => {
    cover("hillAttackBonus")
    const hill = { units: { A1: { pos: 16 }, B1: { pos: 17 } } }
    expect(strike({}, hill, 17)).toBe(3)
    expect(strike({ hillAttackBonus: 0 }, hill, 17)).toBe(2)
    expect(strike({ hillAttackBonus: 2 }, hill, 17)).toBe(4)
  })

  it("defenseFacilityReduction: 防衛施設のあるマスの防衛側へのダメージ減が変わる", () => {
    cover("defenseFacilityReduction")
    const fort = { facilities: { 9: ["Defense"] as const }, units: { A1: { pos: 3 }, B1: { pos: 9 } } }
    expect(strike({}, fort, 9)).toBe(1)
    expect(strike({ defenseFacilityReduction: 0 }, fort, 9)).toBe(2)
  })

  it("critRatePercent と critBonusDamage: 確率100なら加算値だけ先制ダメージが増える", () => {
    cover("critRatePercent", "critBonusDamage")
    const duel = { units: { A1: { pos: 3 }, B1: { pos: 9 } } }
    const dmg = (o: Partial<RuleConfig>) => strike(o, duel, 9)
    expect(dmg({ critRatePercent: 0 })).toBe(2)
    expect(dmg({ critRatePercent: 100 })).toBe(3)
    expect(dmg({ critRatePercent: 100, critBonusDamage: 2 })).toBe(4)
    expect(dmg({ critRatePercent: 100, critBonusDamage: 0 })).toBe(2)
  })

  it("rngSeed: 初期 RNG 状態になり、シードによってクリティカルの出方が変わる", () => {
    cover("rngSeed")
    expect(init7({ rngSeed: 5 }).rngState).toBe(initRngState(5))
    const crit = (seed: number) => {
      const s = craft(init7({ critRatePercent: 50, rngSeed: seed }), { units: { A1: { pos: 3 }, B1: { pos: 9 } } })
      return eventsOfKind(ok(attackUnit(s, "A1", 9)).events, "MeleeCombatResolved")[0].isCritical
    }
    expect(new Set([0, 1, 2, 3, 4, 5, 6, 7].map(crit))).toEqual(new Set([true, false]))
  })
})

describe("資源・遺跡・施設産出の設定の伝播", () => {
  const arrivalAt = (overrides: Partial<RuleConfig>, tile: number) => {
    const { events } = endA(overrides, { units: { A1: { pos: tile } } })
    return eventsOfKind(events, "FirstArrivalIncomeGranted")[0]
  }

  it("resourceFirstArrivalTreasury / resourceFirstArrivalScience: 資源マスの先着の資金と科学", () => {
    cover("resourceFirstArrivalTreasury", "resourceFirstArrivalScience")
    expect(arrivalAt({}, 1)).toMatchObject({ amount: 2, scienceAmount: 1 })
    expect(arrivalAt({ resourceFirstArrivalTreasury: 5 }, 1)).toMatchObject({ amount: 6, scienceAmount: 1 })
    expect(arrivalAt({ resourceFirstArrivalScience: 4 }, 1)).toMatchObject({ amount: 2, scienceAmount: 4 })
    expect(arrivalAt({ resourceFirstArrivalTreasury: 5, resourceFirstArrivalScience: 4 }, 4)).toMatchObject({ amount: 1, scienceAmount: 0 })
  })

  const stable = (overrides: Partial<RuleConfig>, patch: Patch) => eventsOfKind(endA(overrides, patch).events, "StableProductionCollected")[0]

  it("resourceBonusTreasury / resourceScienceConnected: 接続した資源マスの安定生産", () => {
    cover("resourceBonusTreasury", "resourceScienceConnected")
    const owned = { owners: { 1: "A" as const } }
    expect(stable({}, owned)).toMatchObject({ totalAmount: 10, scienceAmount: 3 })
    expect(stable({ resourceBonusTreasury: 5 }, owned)).toMatchObject({ totalAmount: 13, scienceAmount: 3 })
    expect(stable({ resourceScienceConnected: 6 }, owned)).toMatchObject({ totalAmount: 10, scienceAmount: 7 })
  })

  it("resourceEnclaveBonusTreasury / resourceScienceEnclave: 飛び地の資源マスの安定生産", () => {
    cover("resourceEnclaveBonusTreasury", "resourceScienceEnclave")
    const enclave = { owners: { 12: "A" as const } }
    expect(stable({}, enclave)).toMatchObject({ connectedCount: 3, enclaveCount: 1, totalAmount: 8, scienceAmount: 2 })
    expect(stable({ resourceEnclaveBonusTreasury: 4 }, enclave)).toMatchObject({ totalAmount: 11, scienceAmount: 2 })
    expect(stable({ resourceScienceEnclave: 5 }, enclave)).toMatchObject({ totalAmount: 8, scienceAmount: 6 })
  })

  it("ruinsExploreTreasury / ruinsExploreScience: 遺跡の探索ボーナス", () => {
    cover("ruinsExploreTreasury", "ruinsExploreScience")
    const explore = (o: Partial<RuleConfig>) => eventsOfKind(endA(o, { units: { A1: { pos: 7 } } }).events, "RuinsExplored")[0]
    expect(explore({})).toMatchObject({ treasuryBonus: 4, scienceBonus: 4 })
    expect(explore({ ruinsExploreTreasury: 9 })).toMatchObject({ treasuryBonus: 9, scienceBonus: 4 })
    expect(explore({ ruinsExploreScience: 0 })).toMatchObject({ treasuryBonus: 4, scienceBonus: 0 })
  })

  it("economicFacilityIncome / economicFacilityEnclaveIncome: 接続と飛び地で経済施設の収入が分かれる", () => {
    cover("economicFacilityIncome", "economicFacilityEnclaveIncome")
    const connected = { facilities: { 3: ["Economic" as const] } }
    const enclave = { owners: { 13: "A" as const }, facilities: { 13: ["Economic" as const] } }
    expect(stable({}, connected).totalAmount).toBe(8)
    expect(stable({ economicFacilityIncome: 7 }, connected).totalAmount).toBe(13)
    expect(stable({}, enclave).totalAmount).toBe(8)
    expect(stable({ economicFacilityEnclaveIncome: 5 }, enclave).totalAmount).toBe(12)
    expect(stable({ economicFacilityIncome: 7 }, enclave).totalAmount).toBe(8)
  })

  it("scienceFacilityOutput / scienceFacilityEnclaveOutput: 接続と飛び地で科学施設の産出が分かれる", () => {
    cover("scienceFacilityOutput", "scienceFacilityEnclaveOutput")
    const connected = { facilities: { 3: ["Science" as const] } }
    const enclave = { owners: { 13: "A" as const }, facilities: { 13: ["Science" as const] } }
    expect(stable({}, connected).scienceAmount).toBe(3)
    expect(stable({ scienceFacilityOutput: 6 }, connected).scienceAmount).toBe(7)
    expect(stable({}, enclave).scienceAmount).toBe(2)
    expect(stable({ scienceFacilityEnclaveOutput: 5 }, enclave).scienceAmount).toBe(6)
    expect(stable({ scienceFacilityOutput: 6 }, enclave).scienceAmount).toBe(2)
  })
})

describe("建設・徴兵・VP の設定の伝播", () => {
  it("economicFacilityCost / scienceFacilityCost / defenseFacilityCost: 種類ごとの建設費", () => {
    cover("economicFacilityCost", "scienceFacilityCost", "defenseFacilityCost")
    const spent = (facility: "Economic" | "Science" | "Defense", o: Partial<RuleConfig>) => {
      const s = init7({ initialTreasury: 10, ...o })
      return s.treasury.A - ok(buildFacility(s, "A0", facility)).state.treasury.A
    }
    expect(spent("Economic", {})).toBe(6)
    expect(spent("Economic", { economicFacilityCost: 2 })).toBe(2)
    expect(spent("Science", { scienceFacilityCost: 9 })).toBe(9)
    expect(spent("Defense", { defenseFacilityCost: 1 })).toBe(1)
    expect(spent("Science", { economicFacilityCost: 2, defenseFacilityCost: 1 })).toBe(6)
    expect(buildFacility(init7({ initialTreasury: 3 }), "A0", "Economic").ok).toBe(false)
    expect(buildFacility(init7({ initialTreasury: 3, economicFacilityCost: 3 }), "A0", "Economic").ok).toBe(true)
  })

  it("recruitCost: 徴兵費と徴兵可能な最低資金が変わる", () => {
    cover("recruitCost")
    const base = (o: Partial<RuleConfig>) => craft(init7(o), { units: { A0: { pos: 16 } } })
    expect(recruitUnit(base({ initialTreasury: 3 })).ok).toBe(false)
    const cheap = ok(recruitUnit(base({ initialTreasury: 3, recruitCost: 3 }))).state
    expect(cheap.treasury.A).toBe(0)
    expect(cheap.units.A2).toBeDefined()
    expect(ok(recruitUnit(base({ initialTreasury: 20, recruitCost: 11 }))).state.treasury.A).toBe(9)
  })

  it("recruitMisfireTreasuryBonus / recruitMisfireScienceBonus: 満杯の不発で得る小ボーナス", () => {
    cover("recruitMisfireTreasuryBonus", "recruitMisfireScienceBonus")
    const full = { units: { B1: { pos: 9 } } }
    const misfire = (o: Partial<RuleConfig>) => ok(recruitUnit(craft(init7({ initialTreasury: 8, ...o }), full))).state
    expect(misfire({})).toMatchObject({ treasury: { A: 10 }, science: { A: 2 } })
    expect(misfire({ recruitMisfireTreasuryBonus: 5 })).toMatchObject({ treasury: { A: 13 }, science: { A: 2 } })
    expect(misfire({ recruitMisfireScienceBonus: 0 })).toMatchObject({ treasury: { A: 10 }, science: { A: 0 } })
  })

  it("vpPerFacility / vpPerScience / vpPerRuins: 決着時の VP 内訳が設定の倍率になる", () => {
    cover("vpPerFacility", "vpPerScience", "vpPerRuins")
    const breakdown = (o: Partial<RuleConfig>): EngineState["vpBreakdown"] => {
      const bTurn = ok(endPlayerTurn(init7({ maxTurns: 1, ...o }))).state
      const patched = craft(bTurn, { facilities: { 3: ["Economic", "Defense"] }, science: { A: 5 }, exploredRuinsCount: { A: 2 } })
      return ok(endPlayerTurn(patched)).state.vpBreakdown
    }
    expect(breakdown({})?.A).toMatchObject({ facilities: 6, science: 5, ruinsExplored: 6 })
    expect(breakdown({ vpPerFacility: 10 })?.A).toMatchObject({ facilities: 20, science: 5, ruinsExplored: 6 })
    expect(breakdown({ vpPerScience: 3 })?.A).toMatchObject({ facilities: 6, science: 15, ruinsExplored: 6 })
    expect(breakdown({ vpPerRuins: 0 })?.A).toMatchObject({ facilities: 6, science: 5, ruinsExplored: 0 })
  })
})

describe("設定の網羅と検証", () => {
  it("DEFAULT_RULE_CONFIG の M4a 追加キーをすべて個別に確かめている", () => {
    const keys = Object.keys(DEFAULT_RULE_CONFIG)
    const m4aKeys = keys.slice(keys.indexOf("vpPerDefeat") + 1, keys.indexOf("techEnabled"))
    expect(m4aKeys.length).toBeGreaterThanOrEqual(30)
    expect(m4aKeys.filter((k) => !covered.has(k))).toEqual([])
  })

  it("M3_RULE_CONFIG は M4a の追加効果を無効にし、既定とは戦闘結果が変わる", () => {
    const duel = { units: { A1: { pos: 2 }, B1: { pos: 8 } } }
    const m3 = craft(createInitialState("grid7x7_hex", M3_RULE_CONFIG), duel)
    expect(eventsOfKind(ok(attackUnit(m3, "A1", 8)).events, "MeleeCombatResolved")[0]).toMatchObject({
      attackerDamageDealt: 2,
      forestReduction: 0,
      isCritical: false,
    })
    expect(m3.maxSlotsThisTurn).toBe(2)
  })

  it("不正な M4a の値は createRuleConfig が RangeError で拒否する", () => {
    expect(() => createRuleConfig({ critRatePercent: 101 })).toThrow(RangeError)
    expect(() => createRuleConfig({ critRatePercent: -1 })).toThrow(RangeError)
    expect(() => createRuleConfig({ rngSeed: -1 })).toThrow(RangeError)
    expect(() => createRuleConfig({ recruitCost: 1.5 })).toThrow(RangeError)
    expect(() => createRuleConfig({ treasurySlotThresholds: [12, 12] })).toThrow(RangeError)
    expect(() => createRuleConfig({ treasurySlotThresholds: [24, 12] })).toThrow(RangeError)
    expect(createRuleConfig({ treasurySlotThresholds: [] }).treasurySlotThresholds).toEqual([])
  })
})
