// M4b-T02c: grid7x7_hex（49マス・内海）での M4b 実戦シナリオ。複数手番にまたがる技術・長距離攻撃・航海・内政・伝播・追加研究・科学勝利。
// 盤面（odd-r、ID = 行*7+列）。海は 10・22〜26・38、山は 15・19・29・33。
//   A 首都 3（初期領有 2・3・9、部隊 A0=3・A1=2）。B 首都 45（初期領有 37・44・45、部隊 B0=45・B1=44）。
//   山越し距離2: 16↔14（間は山 15 だけ）、海越し距離2: 14↔22・21↔23（間は海 22 だけのもの）。
import { describe, expect, it } from "vitest"
import {
  additionalResearch,
  applyCommand,
  attackUnit,
  buildFacility,
  endPlayerTurn,
  rangedAttackUnit,
  stepUnit,
  unlockTech,
} from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { eventsOfKind } from "../../src/core/events.ts"
import { M3_RULE_CONFIG, M4A_RULE_CONFIG } from "../../src/core/ruleset.ts"
import { initRngState, rollPercent } from "../../src/core/rng.ts"
import { craftB, init7b, ok, reasonOf } from "./helpers/m4b-craft.ts"

const noCrit = { critRatePercent: 0 } as const
const rich = { science: { A: 20, B: 20 }, treasury: { A: 30, B: 30 } } as const

/** 手番終了を n 回続ける（途中で決着したら止める）。 */
function endTurns(state: EngineState, n: number): { state: EngineState; all: ReturnType<typeof ok>["events"][number][] } {
  let current = state
  const all: ReturnType<typeof ok>["events"][number][] = []
  for (let i = 0; i < n && current.status === "Playing"; i++) {
    const r = ok(endPlayerTurn(current))
    all.push(...r.events)
    current = r.state
  }
  return { state: current, all }
}

describe("Combat 解禁・首都自動防衛・防衛施設の解放（7×7）", () => {
  it("combatUnlockTest: 解禁で行動枠は減らず科学が6減り、自領の首都に防衛施設が自動で付く", () => {
    const s = craftB(init7b(), { science: { A: 8 } })
    const r = ok(unlockTech(s, "Combat"))
    expect(r.state.remainingSlots).toBe(s.remainingSlots)
    expect(r.state.science.A).toBe(2)
    expect(r.state.techs.A).toEqual(["Combat"])
    expect(r.state.techFirstUnlockedTurn.Combat).toBe(1)
    expect(r.state.tiles[3].facilities).toEqual(["Defense"])
    expect(eventsOfKind(r.events, "TechUnlocked")[0]).toMatchObject({ player: "A", tech: "Combat", cost: 6, newScience: 2, capitalDefenseGranted: true })
  })

  it("combatUnlockDefenseBuildTest: 解禁前の防衛施設は DefenseTechRequired、解禁後は建設できる", () => {
    const s = craftB(init7b(), { science: { A: 6 }, treasury: { A: 12 } })
    expect(reasonOf(buildFacility(s, "A1", "Defense"))).toBe("DefenseTechRequired")
    const unlocked = ok(unlockTech(s, "Combat")).state
    const built = ok(buildFacility(unlocked, "A1", "Defense"))
    expect(built.state.tiles[2].facilities).toEqual(["Defense"])
    expect(built.state.treasury.A).toBe(6)
  })

  it("combatCapitalAlreadyDefendedTest: 首都に防衛施設が既にあれば付与は起きず、重複もしない", () => {
    const s = craftB(init7b(), { science: { A: 6 }, facilities: { 3: ["Economic", "Defense"] } })
    const r = ok(unlockTech(s, "Combat"))
    expect(eventsOfKind(r.events, "TechUnlocked")[0].capitalDefenseGranted).toBe(false)
    expect(r.state.tiles[3].facilities).toEqual(["Economic", "Defense"])
  })

  it("combatCapitalNotOwnedTest: 首都が自領でなければ自動付与されない", () => {
    const s = craftB(init7b(), { science: { A: 6 }, owners: { 3: null } })
    const r = ok(unlockTech(s, "Combat"))
    expect(eventsOfKind(r.events, "TechUnlocked")[0].capitalDefenseGranted).toBe(false)
    expect(r.state.tiles[3].facilities).toEqual([])
  })
})

describe("長距離攻撃（山越し・海越し・反撃・致死反撃）", () => {
  const withCombat = { techs: { A: ["Combat"] } } as const

  it("rangedOverMountainTest: 山越しの距離2射撃。会心なし・進入なし・通行増加なし・PRNG 不変・枠1消費", () => {
    const s = craftB(init7b({ critRatePercent: 100 }), { ...withCombat, units: { A1: { pos: 16 }, B1: { pos: 14 } } })
    const r = ok(rangedAttackUnit(s, "A1", 14))
    const ev = eventsOfKind(r.events, "RangedCombatResolved")[0]
    // 丘（手番開始から滞在）+1、森の防衛側 -1: 2 + 1 - 1 = 2。
    expect(ev).toMatchObject({ attackerDamageDealt: 2, hillBonus: 1, forestReduction: 1, defenseReduction: 0, defenderCounterDamage: 0 })
    expect(r.state.units.B1.hp).toBe(2)
    expect(r.state.units.A1.pos).toBe(16)
    expect(r.state.units.A1.hp).toBe(4)
    expect(r.state.tiles[14].traffic).toBe(s.tiles[14].traffic)
    expect(r.state.rngState).toBe(s.rngState)
    expect(r.state.remainingSlots).toBe(s.remainingSlots - 1)
    expect(r.events.some((e) => e.kind === "UnitStepped")).toBe(false)
  })

  it("rangedKillNoEntryTest: 撃破しても進入せず、補給の遮断だけが再計算される", () => {
    const s = craftB(init7b(), { ...withCombat, units: { A1: { pos: 4 }, B1: { pos: 2, hp: 1 } } })
    expect(s.connectedTiles.A).not.toContain(2)
    const r = ok(rangedAttackUnit(s, "A1", 2))
    expect(r.state.units.B1.hp).toBe(0)
    expect(r.state.units.A1.pos).toBe(4)
    expect(r.state.tiles[2].traffic).toBe(s.tiles[2].traffic)
    expect(r.state.defeatedEnemyCount.A).toBe(1)
    expect(r.state.connectedTiles.A).toContain(2)
    expect(eventsOfKind(r.events, "UnitDefeated")[0]).toMatchObject({ unitId: "B1", cause: "RangedFirstStrike" })
  })

  it("rangedOverSeaWithoutNavigationTest: Navigation 未解禁でも海上の敵へ射撃できる（M4b-07①）", () => {
    const s = craftB(init7b(), { ...withCombat, units: { A1: { pos: 14 }, B1: { pos: 22 } } })
    expect(s.techs.A).not.toContain("Navigation")
    const r = ok(rangedAttackUnit(s, "A1", 22))
    expect(r.state.units.B1.hp).toBe(2)
    expect(r.state.units.A1.pos).toBe(14)
  })

  it("rangedWithoutCombatTest: 戦闘技術がなければ RangedTechRequired、歩いた後は MovedBeforeRangedAttack", () => {
    const s = craftB(init7b(), { units: { A1: { pos: 16 }, B1: { pos: 14 } } })
    expect(reasonOf(rangedAttackUnit(s, "A1", 14))).toBe("RangedTechRequired")
    const walked = ok(stepUnit(craftB(s, withCombat), "A1", 17)).state
    expect(reasonOf(rangedAttackUnit(walked, "A1", 14))).toBe("MovedBeforeRangedAttack")
  })

  it("rangedDefenseReductionMinOneTest: 森＋防衛施設の標的でも最低 1 ダメージ、反撃は防衛施設ありのときだけ", () => {
    const s = craftB(init7b(), { ...withCombat, facilities: { 18: ["Defense"] }, units: { A1: { pos: 9 }, B1: { pos: 18 } } })
    const r = ok(rangedAttackUnit(s, "A1", 18))
    expect(eventsOfKind(r.events, "RangedCombatResolved")[0]).toMatchObject({
      attackerDamageDealt: 1,
      forestReduction: 1,
      defenseReduction: 1,
      defenderCounterDamage: 2,
    })
    expect(r.state.units.B1.hp).toBe(3)
    expect(r.state.units.A1.hp).toBe(2)
    const noFort = craftB(init7b(), { ...withCombat, units: { A1: { pos: 9 }, B1: { pos: 18 } } })
    expect(eventsOfKind(ok(rangedAttackUnit(noFort, "A1", 18)).events, "RangedCombatResolved")[0].defenderCounterDamage).toBe(0)
  })

  it("rangedCounterAttackerTerrainTest: 反撃は攻撃側の森・防衛施設で軽減され、最低 1", () => {
    const base = { ...withCombat, facilities: { 16: ["Defense"] as const } }
    const plain = craftB(init7b(), { ...base, units: { A1: { pos: 21 }, B1: { pos: 16 } } })
    expect(eventsOfKind(ok(rangedAttackUnit(plain, "A1", 16)).events, "RangedCombatResolved")[0]).toMatchObject({ defenderCounterDamage: 2, attackerForestReduction: 0 })
    const forest = craftB(init7b(), { ...base, units: { A1: { pos: 14 }, B1: { pos: 16 } } })
    expect(eventsOfKind(ok(rangedAttackUnit(forest, "A1", 16)).events, "RangedCombatResolved")[0]).toMatchObject({
      defenderCounterDamage: 1,
      attackerForestReduction: 1,
    })
    const forestFort = craftB(init7b(), { ...base, facilities: { 16: ["Defense"], 14: ["Defense"] }, units: { A1: { pos: 14 }, B1: { pos: 16 } } })
    expect(eventsOfKind(ok(rangedAttackUnit(forestFort, "A1", 16)).events, "RangedCombatResolved")[0]).toMatchObject({
      defenderCounterDamage: 1,
      attackerForestReduction: 1,
      attackerDefenseReduction: 1,
    })
  })

  it("rangedLethalCounterTest: 反撃で攻撃側が消滅し、RangedCounter で防衛側の撃破数が +1", () => {
    const s = craftB(init7b(), { ...withCombat, facilities: { 18: ["Defense"] }, units: { A1: { pos: 16, hp: 2 }, B1: { pos: 18 } } })
    const r = ok(rangedAttackUnit(s, "A1", 18))
    expect(r.state.units.A1.hp).toBe(0)
    expect(r.state.units.A1.pos).toBe(-1)
    expect(r.state.defeatedEnemyCount).toEqual({ A: 0, B: 1 })
    expect(eventsOfKind(r.events, "UnitDefeated")[0]).toMatchObject({ unitId: "A1", cause: "RangedCounter" })
    expect(eventsOfKind(r.events, "RangedCombatResolved")[0]).toMatchObject({ attackerDied: true, defenderDied: false })
  })
})

describe("Navigation・海マス・航路化・seaPassable の分離", () => {
  it("navigationBeforeUnlockTest: 解禁前は海への移動も海上の敵への近接も ImpassableTerrain", () => {
    const s = craftB(init7b(), { units: { A0: { pos: 3 }, B1: { pos: 10 } } })
    expect(reasonOf(stepUnit(s, "A0", 10))).toBe("ImpassableTerrain")
    expect(reasonOf(attackUnit(s, "A0", 10))).toBe("ImpassableTerrain")
    const empty = craftB(init7b(), { units: { A0: { pos: 3 } } })
    expect(reasonOf(stepUnit(empty, "A0", 10))).toBe("ImpassableTerrain")
  })

  it("navigationAfterUnlockTest: 解禁後は海マス進入・海戦ができ、累計2回の進入で航路（RoadBuilt）になる", () => {
    const s = craftB(init7b(), { science: { A: 6 }, units: { A0: { pos: 3 }, A1: { pos: 9 } } })
    const unlocked = ok(unlockTech(s, "Navigation")).state
    const first = ok(stepUnit(unlocked, "A0", 10))
    expect(first.state.tiles[10].hasRoad).toBe(false)
    const moved = ok(stepUnit(first.state, "A0", 11)).state
    const second = ok(stepUnit(moved, "A1", 10))
    expect(second.state.tiles[10]).toMatchObject({ traffic: 2, hasRoad: true })
    expect(eventsOfKind(second.events, "RoadBuilt")[0]).toMatchObject({ tileId: 10, newTraffic: 2 })
    // 海戦: 海上の敵への近接攻撃も通る。
    const naval = craftB(unlocked, { units: { A0: { pos: 3 }, B1: { pos: 10 } } })
    expect(eventsOfKind(ok(attackUnit(naval, "A0", 10)).events, "MeleeCombatResolved")[0]).toBeDefined()
  })

  it("seaPassableToggleTest: seaPassable なら技術なしで海へ入れ、Navigation は state.techs に入らない（前提・VP 不変）", () => {
    const s = craftB(init7b({ seaPassable: true }), { units: { A0: { pos: 3 } } })
    const r = ok(stepUnit(s, "A0", 10))
    expect(r.state.units.A0.pos).toBe(10)
    expect(r.state.techs.A).toEqual([])
    expect(r.state.vpBreakdown).toBeNull()
    // Medieval の前提（取得技術数）にも数えられない。
    const sci = craftB(s, { science: { A: 30 } })
    expect(reasonOf(unlockTech(sci, "Medieval"))).toBe("TechPrerequisiteNotMet")
  })
})

describe("Domestic 解禁・施設の安定産出 +1・先着収入（C-03）", () => {
  const facilities = { 9: ["Economic"], 2: ["Science"], 31: ["Economic"], 32: ["Science"], 3: ["Defense"] } as const
  const owners = { 31: "A", 32: "A" } as const
  const endA = (techs: readonly ("Domestic")[]) =>
    ok(endPlayerTurn(craftB(init7b(), { facilities, owners, techs: { A: techs }, units: { A1: { pos: 4 } } })))

  it("domesticFacilityBonusTest: 接続・飛び地の経済施設と科学施設だけが +1 され、防衛施設は変わらない", () => {
    const without = endA([])
    const withDomestic = endA(["Domestic"])
    expect(withDomestic.state.treasury.A - without.state.treasury.A).toBe(2)
    expect(withDomestic.state.science.A - without.state.science.A).toBe(2)
  })

  it("domesticFacilityBonusKeyTest: domesticFacilityBonus の値どおりに加算され、0 なら変わらない", () => {
    const at = (bonus: number) =>
      ok(endPlayerTurn(craftB(init7b({ domesticFacilityBonus: bonus }), { facilities, owners, techs: { A: ["Domestic"] }, units: { A1: { pos: 4 } } })))
    expect(at(3).state.treasury.A - at(0).state.treasury.A).toBe(6)
    expect(at(0).state.treasury.A).toBe(endA([]).state.treasury.A)
  })

  it("domesticFirstArrivalUnchangedTest: 先着収入のイベントと額は Domestic の有無で変わらない", () => {
    const first = (techs: readonly "Domestic"[]) =>
      eventsOfKind(endA(techs).events, "FirstArrivalIncomeGranted")
    const a = first([])
    expect(a.length).toBeGreaterThan(0)
    expect(first(["Domestic"])).toEqual(a)
  })
})

describe("技術伝播（+2 ターン）と Combat 伝播の首都防衛", () => {
  it("techSpreadTest: 世界初解禁 T0 の +2 ターン後、未解禁勢力の手番開始で伝播し、B の首都に防衛が付く", () => {
    const s = craftB(init7b(), { science: { A: 6 } })
    const unlocked = ok(unlockTech(s, "Combat")).state
    // A T1 → B T1 → A T2 → B T2 → A T3 → B T3。B が伝播を受けるのは A の T3 終了後（nextTurn=3 = T0+2）。
    const early = endTurns(unlocked, 3)
    expect(early.all.some((e) => e.kind === "TechSpread")).toBe(false)
    expect(early.state.techs.B).toEqual([])
    expect(early.state.turn).toBe(2)
    const late = endTurns(early.state, 2)
    const spread = eventsOfKind(late.all, "TechSpread")
    expect(spread).toHaveLength(1)
    expect(spread[0]).toMatchObject({ player: "B", tech: "Combat", firstUnlockedTurn: 1, capitalDefenseGranted: true })
    expect(late.state.turn).toBe(3)
    expect(late.state.activePlayer).toBe("B")
    expect(late.state.techs.B).toEqual(["Combat"])
    expect(late.state.tiles[45].facilities).toEqual(["Defense"])
    // 世界初の記録は伝播では更新されない。
    expect(late.state.techFirstUnlockedTurn.Combat).toBe(1)
  })

  it("techSpreadCapitalLostTest: 相手の首都が自領でなければ伝播しても防衛は付かない（capitalDefenseGranted: false）", () => {
    // B の部隊は首都の外へ置く（首都にいると手番末の領有確定で取り戻してしまう）。
    const s = craftB(init7b(), { science: { A: 6 }, owners: { 45: null }, units: { B0: { pos: 37 } } })
    const unlocked = ok(unlockTech(s, "Combat")).state
    const { state, all } = endTurns(unlocked, 5)
    expect(eventsOfKind(all, "TechSpread")[0]).toMatchObject({ player: "B", tech: "Combat", capitalDefenseGranted: false })
    expect(state.techs.B).toEqual(["Combat"])
    expect(state.tiles[45].facilities).toEqual([])
  })

  it("techSpreadNoMedievalTest: Medieval は伝播せず、techSpreadDelayTurns で伝播時期が変わる", () => {
    const s = craftB(init7b({ techSpreadDelayTurns: 0 }), { science: { A: 6 } })
    const unlocked = ok(unlockTech(s, "Navigation")).state
    // delay 0: A の手番終了直後の B の手番開始（nextTurn=1 >= 1+0）で即伝播。
    const r = ok(endPlayerTurn(unlocked))
    expect(eventsOfKind(r.events, "TechSpread")[0]).toMatchObject({ player: "B", tech: "Navigation" })
    // Medieval は SPREADABLE_TECHS に入らない。
    const sp = craftB(init7b(), { techs: { A: ["Combat", "Navigation", "Medieval"] }, techFirstUnlockedTurn: { Medieval: 1, Combat: null, Navigation: null } })
    const after = endTurns(sp, 6)
    expect(after.state.techs.B).not.toContain("Medieval")
  })
})

describe("追加研究（決定論・ファンブル・固定スロット D-05）", () => {
  const research = (state: EngineState) => ok(additionalResearch(state))

  it("researchSuccessTest: 通常は科学 +4、資金 -4、枠 -1、上限は変わらない（D-05）", () => {
    const s = craftB(init7b({ researchFumbleRatePercent: 0 }), { treasury: { A: 10 } })
    const r = research(s)
    expect(eventsOfKind(r.events, "AdditionalResearchCompleted")[0]).toMatchObject({ scienceGained: 4, isFumble: false, newTreasury: 6, newScience: 4 })
    expect(r.state.remainingSlots).toBe(s.remainingSlots - 1)
    expect(r.state.maxSlotsThisTurn).toBe(s.maxSlotsThisTurn)
  })

  it("researchFumbleTest: 確率100%ならファンブルで科学 +2。判定は PRNG をちょうど1回進める", () => {
    const s = craftB(init7b({ researchFumbleRatePercent: 100 }), { treasury: { A: 10 } })
    const r = research(s)
    expect(eventsOfKind(r.events, "AdditionalResearchCompleted")[0]).toMatchObject({ scienceGained: 2, isFumble: true, newScience: 2 })
    expect(r.state.rngState).toBe(rollPercent(s.rngState, 100).nextState)
  })

  it("researchDeterministicTest: 同じ rngSeed・同じ操作列なら結果が完全一致し、15% のファンブルが現れる", () => {
    const run = (seed: number) => {
      let s = craftB(init7b({ rngSeed: seed, additionalResearchCost: 1 }), { treasury: { A: 60 }, remainingSlots: 1 })
      const fumbles: boolean[] = []
      for (let i = 0; i < 40; i++) {
        s = craftB(s, { remainingSlots: 1 })
        const r = research(s)
        fumbles.push(eventsOfKind(r.events, "AdditionalResearchCompleted")[0].isFumble)
        s = r.state
      }
      return { fumbles, science: s.science.A, rng: s.rngState }
    }
    expect(run(7)).toEqual(run(7))
    const a = run(7)
    expect(a.fumbles.some(Boolean)).toBe(true)
    expect(a.fumbles.some((f) => !f)).toBe(true)
    expect(a.science).toBe(a.fumbles.reduce((sum, f) => sum + (f ? 2 : 4), 0))
    // シード固定の期待値: 判定は rollPercent の列と一致する。
    let st = initRngState(7)
    const expected = a.fumbles.map(() => {
      const roll = rollPercent(st, 15)
      st = roll.nextState
      return roll.hit
    })
    expect(a.fumbles).toEqual(expected)
  })

  it("researchRejectTest: 資金不足は InsufficientTreasury、枠なしは NoActionSlot", () => {
    expect(reasonOf(additionalResearch(craftB(init7b(), { treasury: { A: 3 } })))).toBe("InsufficientTreasury")
    expect(reasonOf(additionalResearch(craftB(init7b(), { treasury: { A: 10 }, remainingSlots: 0 })))).toBe("NoActionSlot")
  })
})

describe("Medieval 解禁・科学勝利・技術 VP・後方互換", () => {
  it("medievalPrerequisiteTest: 先行 2 系統未満は TechPrerequisiteNotMet、2 系統で解禁できる", () => {
    const one = craftB(init7b(), { science: { A: 20 }, techs: { A: ["Combat"] } })
    expect(reasonOf(unlockTech(one, "Medieval"))).toBe("TechPrerequisiteNotMet")
    const two = craftB(init7b(), { science: { A: 20 }, techs: { A: ["Combat", "Domestic"] } })
    expect(reasonOf(unlockTech(two, "Medieval"))).toBeNull()
  })

  it("medievalScienceVictoryTest: 即時に ScienceVictory で決着し、VP 内訳に中世を数え、以降の操作は GameFinished", () => {
    const s = craftB(init7b(), { science: { A: 12 }, techs: { A: ["Combat", "Domestic"] } })
    const r = ok(unlockTech(s, "Medieval"))
    expect(r.events.map((e) => e.kind)).toEqual(["TechUnlocked", "GameEnded"])
    expect(eventsOfKind(r.events, "GameEnded")[0]).toMatchObject({ winner: "WinnerA", victoryReason: "ScienceVictory" })
    expect(r.state).toMatchObject({ status: "Finished", phase: "GameOver", winner: "WinnerA", victoryReason: "ScienceVictory" })
    expect(r.state.techs.A).toEqual(["Combat", "Domestic", "Medieval"])
    expect(r.state.vpBreakdown?.A.techs).toBe(15)
    expect(r.state.science.A).toBe(2)
    for (const c of [
      stepUnit(r.state, "A1", 8),
      attackUnit(r.state, "A1", 8),
      endPlayerTurn(r.state),
      unlockTech(r.state, "Navigation"),
      additionalResearch(r.state),
      rangedAttackUnit(r.state, "A1", 8),
    ]) {
      expect(reasonOf(c)).toBe("GameFinished")
    }
  })

  it("vpPerTechTest: 取得技術数 × vpPerTech が VP の技術内訳に入る（10 ターン決着）", () => {
    const s = craftB(init7b({ maxTurns: 1 }), { techs: { A: ["Combat", "Navigation"], B: ["Domestic"] } })
    const a = ok(endPlayerTurn(s))
    const b = ok(endPlayerTurn(a.state))
    expect(b.state.status).toBe("Finished")
    expect(b.state.vpBreakdown?.A.techs).toBe(10)
    expect(b.state.vpBreakdown?.B.techs).toBe(5)
  })

  it("m4aCompatTest: M4A_RULE_CONFIG では技術は TechDisabled・防衛は無条件に建設でき vpPerTech は 0", () => {
    const s = craftB(init7b({ ...M4A_RULE_CONFIG }), { science: { A: 20 }, treasury: { A: 20 } })
    expect(reasonOf(unlockTech(s, "Combat"))).toBe("TechDisabled")
    expect(reasonOf(additionalResearch(s))).toBe("TechDisabled")
    expect(reasonOf(buildFacility(s, "A1", "Defense"))).toBeNull()
    const ended = ok(endPlayerTurn(craftB(init7b({ ...M4A_RULE_CONFIG, maxTurns: 1 }), {}))).state
    expect(M4A_RULE_CONFIG.vpPerTech).toBe(0)
    expect(ended.techs).toEqual({ A: [], B: [] })
  })

  it("m3CompatTest: M3_RULE_CONFIG でも技術・長距離は無効で通常の手番が進む", () => {
    const s = craftB(init7b({ ...M3_RULE_CONFIG }), {})
    expect(reasonOf(unlockTech(s, "Combat"))).toBe("TechDisabled")
    expect(reasonOf(applyCommand(s, { kind: "UnlockTech", tech: "Combat" }))).toBe("TechDisabled")
    expect(ok(endPlayerTurn(s)).state.activePlayer).toBe("B")
  })
})
