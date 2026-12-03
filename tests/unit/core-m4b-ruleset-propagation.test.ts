// M4b-T02c: M4b で追加した RuleConfig の全17キーを上書きし、それぞれが期待どおりに挙動を変えることを個別に確かめる。
// 各ケースは「既定値での観測値」と「上書き後の観測値」を同じシナリオで測り、差が設定どおりであることを検証する。
import { describe, expect, it } from "vitest"
import {
  additionalResearch,
  buildFacility,
  endPlayerTurn,
  rangedAttackUnit,
  unlockTech,
} from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { eventsOfKind } from "../../src/core/events.ts"
import { rollPercent } from "../../src/core/rng.ts"
import { M4B_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import { craftB, init7b, ok, reasonOf } from "./helpers/m4b-craft.ts"
import type { PatchB } from "./helpers/m4b-craft.ts"

/** 試験で固定する M4b の全キー。M4B_RULE_CONFIG の M4b キーと一致することを最後に確かめる。 */
const covered = new Set<string>()
const cover = (...keys: (keyof RuleConfig)[]): void => keys.forEach((k) => covered.add(k))

const COMBAT = { techs: { A: ["Combat"] } } as const
const duel = { ...COMBAT, units: { A1: { pos: 9 }, B1: { pos: 18 } } } as const

/** 長距離攻撃のイベント（A1 が 9 から森 18 の B1 を撃つ。防衛施設なし）。 */
const shot = (overrides: Partial<RuleConfig>, patch: PatchB = {}) =>
  eventsOfKind(ok(rangedAttackUnit(craftB(init7b(overrides), { ...duel, ...patch }), "A1", 18)).events, "RangedCombatResolved")[0]

const unlockEvent = (overrides: Partial<RuleConfig>, tech: Parameters<typeof unlockTech>[1], patch: PatchB) =>
  eventsOfKind(ok(unlockTech(craftB(init7b(overrides), patch), tech)).events, "TechUnlocked")[0]

describe("技術のルール切替と費用の伝播", () => {
  it("techEnabled: false なら技術と追加研究が TechDisabled になる", () => {
    cover("techEnabled")
    const s = (techEnabled: boolean) => craftB(init7b({ techEnabled }), { science: { A: 20 }, treasury: { A: 20 } })
    expect(reasonOf(unlockTech(s(true), "Combat"))).toBeNull()
    expect(reasonOf(unlockTech(s(false), "Combat"))).toBe("TechDisabled")
    expect(reasonOf(additionalResearch(s(true)))).toBeNull()
    expect(reasonOf(additionalResearch(s(false)))).toBe("TechDisabled")
  })

  it("defenseRequiresCombatTech: 防衛施設の建設に戦闘技術が要るかが変わる", () => {
    cover("defenseRequiresCombatTech")
    const s = (defenseRequiresCombatTech: boolean) => craftB(init7b({ defenseRequiresCombatTech }), { treasury: { A: 20 } })
    expect(reasonOf(buildFacility(s(true), "A1", "Defense"))).toBe("DefenseTechRequired")
    expect(reasonOf(buildFacility(s(false), "A1", "Defense"))).toBeNull()
  })

  it("rangedRequiresCombatTech: 長距離攻撃に戦闘技術が要るかが変わる", () => {
    cover("rangedRequiresCombatTech")
    const s = (rangedRequiresCombatTech: boolean) =>
      craftB(init7b({ rangedRequiresCombatTech }), { units: { A1: { pos: 9 }, B1: { pos: 18 } } })
    expect(reasonOf(rangedAttackUnit(s(true), "A1", 18))).toBe("RangedTechRequired")
    expect(reasonOf(rangedAttackUnit(s(false), "A1", 18))).toBeNull()
  })

  it("combatTechCost: Combat の科学費用が変わる", () => {
    cover("combatTechCost")
    const patch = { science: { A: 10 } }
    expect(unlockEvent({}, "Combat", patch)).toMatchObject({ cost: 6, newScience: 4 })
    expect(unlockEvent({ combatTechCost: 9 }, "Combat", patch)).toMatchObject({ cost: 9, newScience: 1 })
    expect(reasonOf(unlockTech(craftB(init7b({ combatTechCost: 11 }), patch), "Combat"))).toBe("InsufficientScience")
  })

  it("navigationTechCost: Navigation の科学費用が変わる", () => {
    cover("navigationTechCost")
    const patch = { science: { A: 10 } }
    expect(unlockEvent({}, "Navigation", patch)).toMatchObject({ cost: 6, newScience: 4 })
    expect(unlockEvent({ navigationTechCost: 2 }, "Navigation", patch)).toMatchObject({ cost: 2, newScience: 8 })
    expect(reasonOf(unlockTech(craftB(init7b({ navigationTechCost: 11 }), patch), "Navigation"))).toBe("InsufficientScience")
  })

  it("domesticTechCost: Domestic の科学費用が変わる", () => {
    cover("domesticTechCost")
    const patch = { science: { A: 10 } }
    expect(unlockEvent({}, "Domestic", patch)).toMatchObject({ cost: 6, newScience: 4 })
    expect(unlockEvent({ domesticTechCost: 1 }, "Domestic", patch)).toMatchObject({ cost: 1, newScience: 9 })
    expect(reasonOf(unlockTech(craftB(init7b({ domesticTechCost: 11 }), patch), "Domestic"))).toBe("InsufficientScience")
  })

  it("medievalTechCost: Medieval の科学費用が変わる", () => {
    cover("medievalTechCost")
    const patch = { science: { A: 12 }, techs: { A: ["Combat", "Domestic"] } } as const
    expect(unlockEvent({}, "Medieval", patch)).toMatchObject({ cost: 10, newScience: 2 })
    expect(unlockEvent({ medievalTechCost: 3 }, "Medieval", patch)).toMatchObject({ cost: 3, newScience: 9 })
    expect(reasonOf(unlockTech(craftB(init7b({ medievalTechCost: 13 }), patch), "Medieval"))).toBe("InsufficientScience")
  })

  it("medievalRequiredTechs: Medieval の前提となる取得済み技術数が変わる", () => {
    cover("medievalRequiredTechs")
    const two = { science: { A: 20 }, techs: { A: ["Combat", "Domestic"] } } as const
    const none = { science: { A: 20 } }
    expect(reasonOf(unlockTech(craftB(init7b(), none), "Medieval"))).toBe("TechPrerequisiteNotMet")
    expect(reasonOf(unlockTech(craftB(init7b({ medievalRequiredTechs: 0 }), none), "Medieval"))).toBeNull()
    expect(reasonOf(unlockTech(craftB(init7b({ medievalRequiredTechs: 3 }), two), "Medieval"))).toBe("TechPrerequisiteNotMet")
    expect(reasonOf(unlockTech(craftB(init7b({ medievalRequiredTechs: 3 }), { ...two, techs: { A: ["Combat", "Navigation", "Domestic"] } }), "Medieval"))).toBeNull()
  })

  it("techSpreadDelayTurns: 伝播が起きる手番開始のターンが変わる", () => {
    cover("techSpreadDelayTurns")
    /** B が技術を受け取るまでに終えた手番終了の回数（最大 12）。 */
    const endsUntilSpread = (techSpreadDelayTurns: number): number => {
      let s = ok(unlockTech(craftB(init7b({ techSpreadDelayTurns }), { science: { A: 6 } }), "Navigation")).state
      for (let n = 1; n <= 12; n++) {
        s = ok(endPlayerTurn(s)).state
        if (s.techs.B.includes("Navigation")) return n
      }
      return -1
    }
    expect(endsUntilSpread(0)).toBe(1)
    expect(endsUntilSpread(2)).toBe(5)
    expect(endsUntilSpread(4)).toBe(9)
  })
})

describe("内政・追加研究・長距離攻撃・技術 VP の設定の伝播", () => {
  it("domesticFacilityBonus: 経済・科学施設の安定産出の加算値が変わる", () => {
    cover("domesticFacilityBonus")
    const end = (domesticFacilityBonus: number) =>
      ok(
        endPlayerTurn(
          craftB(init7b({ domesticFacilityBonus }), {
            facilities: { 9: ["Economic"], 2: ["Science"] },
            techs: { A: ["Domestic"] },
            units: { A1: { pos: 4 } },
          }),
        ),
      ).state
    const base = end(0)
    expect(end(1).treasury.A - base.treasury.A).toBe(1)
    expect(end(1).science.A - base.science.A).toBe(1)
    expect(end(4).treasury.A - base.treasury.A).toBe(4)
    expect(end(4).science.A - base.science.A).toBe(4)
  })

  it("additionalResearchCost: 追加研究の資金費用が変わる", () => {
    cover("additionalResearchCost")
    const s = (additionalResearchCost: number) => craftB(init7b({ additionalResearchCost, researchFumbleRatePercent: 0 }), { treasury: { A: 10 } })
    expect(ok(additionalResearch(s(4))).state.treasury.A).toBe(6)
    expect(ok(additionalResearch(s(9))).state.treasury.A).toBe(1)
    expect(reasonOf(additionalResearch(s(11)))).toBe("InsufficientTreasury")
  })

  it("additionalResearchSuccessScience: 通常成功の科学が変わる", () => {
    cover("additionalResearchSuccessScience")
    const s = (additionalResearchSuccessScience: number) =>
      craftB(init7b({ additionalResearchSuccessScience, researchFumbleRatePercent: 0 }), { treasury: { A: 10 } })
    expect(ok(additionalResearch(s(4))).state.science.A).toBe(4)
    expect(ok(additionalResearch(s(7))).state.science.A).toBe(7)
  })

  it("additionalResearchFumbleScience: ファンブル時の科学が変わる", () => {
    cover("additionalResearchFumbleScience")
    const s = (additionalResearchFumbleScience: number) =>
      craftB(init7b({ additionalResearchFumbleScience, researchFumbleRatePercent: 100 }), { treasury: { A: 10 } })
    expect(ok(additionalResearch(s(2))).state.science.A).toBe(2)
    expect(ok(additionalResearch(s(0))).state.science.A).toBe(0)
    expect(ok(additionalResearch(s(3))).state.science.A).toBe(3)
  })

  it("researchFumbleRatePercent: 0 なら常に通常、100 なら常にファンブル、中間は rollPercent の判定と一致", () => {
    cover("researchFumbleRatePercent")
    const fumble = (researchFumbleRatePercent: number, rngSeed = 20261129) =>
      eventsOfKind(ok(additionalResearch(craftB(init7b({ researchFumbleRatePercent, rngSeed }), { treasury: { A: 10 } }))).events, "AdditionalResearchCompleted")[0]
        .isFumble
    expect(fumble(0)).toBe(false)
    expect(fumble(100)).toBe(true)
    for (let seed = 0; seed < 30; seed++) {
      const state = init7b({ rngSeed: seed })
      expect(fumble(40, seed)).toBe(rollPercent(state.rngState, 40).hit)
    }
    const hits = Array.from({ length: 30 }, (_, seed) => fumble(40, seed))
    expect(hits.some(Boolean) && hits.some((h) => !h)).toBe(true)
  })

  it("rangedAttackPower: 長距離攻撃の先制ダメージが変わる（森で -1）", () => {
    cover("rangedAttackPower")
    expect(shot({}).attackerDamageDealt).toBe(1)
    expect(shot({ rangedAttackPower: 3 }).attackerDamageDealt).toBe(2)
    expect(shot({ rangedAttackPower: 5 }).attackerDamageDealt).toBe(4)
  })

  it("rangedCounterPower: 防衛施設の長距離反撃ダメージが変わる", () => {
    cover("rangedCounterPower")
    const fort = { facilities: { 18: ["Defense"] } } as const
    expect(shot({}, fort).defenderCounterDamage).toBe(2)
    expect(shot({ rangedCounterPower: 1 }, fort).defenderCounterDamage).toBe(1)
    expect(shot({ rangedCounterPower: 3 }, fort).defenderCounterDamage).toBe(3)
  })

  it("vpPerTech: 技術 VP の単価が変わる", () => {
    cover("vpPerTech")
    const finish = (vpPerTech: number) => {
      const s = craftB(init7b({ vpPerTech, maxTurns: 1 }), { techs: { A: ["Combat", "Navigation"] } })
      return ok(endPlayerTurn(ok(endPlayerTurn(s)).state)).state.vpBreakdown?.A
    }
    expect(finish(5)?.techs).toBe(10)
    expect(finish(0)?.techs).toBe(0)
    expect(finish(7)?.techs).toBe(14)
    expect((finish(7)?.total ?? 0) - (finish(0)?.total ?? 0)).toBe(14)
  })
})

describe("設定の網羅と検証", () => {
  it("M4B_RULE_CONFIG の M4b 追加キー 17 個をすべて個別に確かめている（M5a の fogEnabled は含めない）", () => {
    const keys = Object.keys(M4B_RULE_CONFIG)
    const m4bKeys = keys.slice(keys.indexOf("techEnabled"), keys.indexOf("fogEnabled"))
    expect(m4bKeys).toHaveLength(17)
    expect(m4bKeys.filter((k) => !covered.has(k))).toEqual([])
    expect([...covered].filter((k) => !m4bKeys.includes(k))).toEqual([])
    expect(covered.size).toBe(17)
  })

  it("不正な M4b の値は createRuleConfig が RangeError で拒否する", () => {
    expect(() => createRuleConfig({ researchFumbleRatePercent: 101 })).toThrow(RangeError)
    expect(() => createRuleConfig({ researchFumbleRatePercent: -1 })).toThrow(RangeError)
    expect(() => createRuleConfig({ medievalRequiredTechs: 4 })).toThrow(RangeError)
    expect(() => createRuleConfig({ combatTechCost: -1 })).toThrow(RangeError)
    expect(() => createRuleConfig({ rangedAttackPower: 0 })).toThrow(RangeError)
    expect(() => createRuleConfig({ techEnabled: 1 as unknown as boolean })).toThrow(RangeError)
    expect(createRuleConfig({ techSpreadDelayTurns: 0 }).techSpreadDelayTurns).toBe(0)
  })
})

// 型の利用（EngineState を import した目的: 将来の拡張時に状態型を明示する）。
export type { EngineState }
