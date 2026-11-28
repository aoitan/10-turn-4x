// M4a-T02c: grid7x7_hex（49マス・内海）での M4a 実戦シナリオと境界。
// 盤面（odd-r、ID = 行*7+列）:
//   行0: 0平 1資 2平 3首(A) 4森 5平 6丘      行1: 7遺 8森 9平 10海 11丘 12資 13平
//   行2: 14森 15山 16丘 17平 18森 19山 20資    行3: 21遺 22-26海 27丘
//   A の初期領有 2・3・9、部隊 A0=3・A1=2。B は上下鏡映（首都 45、部隊 B0=45・B1=44）。
import { describe, expect, it } from "vitest"
import {
  attackUnit,
  buildFacility,
  endPlayerTurn,
  getAvailableRecruitTiles,
  recruitUnit,
  stepUnit,
} from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { eventsOfKind } from "../../src/core/events.ts"
import { initRngState, nextRngUint32, rollPercent } from "../../src/core/rng.ts"
import { computeActionSlots } from "../../src/core/validation.ts"
import { craft, init7, ok, reasonOf } from "./helpers/m4a-craft.ts"

const noCrit = { critRatePercent: 0 }

/** 近接攻撃を1回行い、状態と戦闘イベントを返す。 */
function melee(state: EngineState, unitId: string, target: number) {
  const { state: next, events } = ok(attackUnit(state, unitId, target))
  return { state: next, event: eventsOfKind(events, "MeleeCombatResolved")[0] }
}

describe("森・丘の地形バフ（7×7）", () => {
  it("手番開始から丘に留まる攻撃側だけ +1 され、反撃は変わらない", () => {
    const s = craft(init7(noCrit), { units: { A1: { pos: 16 }, B1: { pos: 17 } } })
    const { state, event } = melee(s, "A1", 17)
    expect(event).toMatchObject({ hillBonus: 1, forestReduction: 0, defenseReduction: 0, attackerDamageDealt: 3, defenderCounterDamage: 2 })
    expect(state.units.B1.hp).toBe(1)
    expect(state.units.A1.hp).toBe(2)
  })

  it("丘へ移動してから攻撃しても丘の補正は付かない（stationedAtTurnStart が一致しない）", () => {
    const s = craft(init7(noCrit), { units: { A1: { pos: 17 }, B1: { pos: 9 } } })
    const moved = ok(stepUnit(s, "A1", 16)).state
    expect(moved.units.A1.stationedAtTurnStart).toBe(17)
    const { event } = melee(moved, "A1", 9)
    expect(event).toMatchObject({ hillBonus: 0, attackerDamageDealt: 2 })
  })

  it("森の防衛側は -1、防衛施設と合算しても最低 1 に切り上がり、反撃は ATK のまま", () => {
    const base = craft(init7(noCrit), { units: { A1: { pos: 2 }, B1: { pos: 8 } } })
    expect(melee(base, "A1", 8).event).toMatchObject({ forestReduction: 1, attackerDamageDealt: 1, defenderCounterDamage: 2 })
    const fortified = craft(base, { owners: { 8: "B" }, facilities: { 8: ["Defense"] } })
    const { state, event } = melee(fortified, "A1", 8)
    expect(event).toMatchObject({ forestReduction: 1, defenseReduction: 1, attackerDamageDealt: 1, defenderCounterDamage: 2 })
    expect(state.units.B1.hp).toBe(3)
    expect(state.units.A1.hp).toBe(2)
  })

  it("丘の +1 と森の -1 は相殺され、平地では補正なし（M3 互換の ATK のみ）", () => {
    const s = craft(init7(noCrit), { units: { A1: { pos: 16, stationedAtTurnStart: 16 }, B1: { pos: 8 } } })
    expect(melee(s, "A1", 8).event).toMatchObject({ hillBonus: 1, forestReduction: 1, attackerDamageDealt: 2 })
    const plain = craft(init7(noCrit), { units: { A1: { pos: 3 }, B1: { pos: 9 } } })
    expect(melee(plain, "A1", 9).event).toMatchObject({ hillBonus: 0, forestReduction: 0, defenseReduction: 0, attackerDamageDealt: 2 })
  })
})

describe("施設3種の建設（D-08 / M4a-04）", () => {
  it("同じマスに3種を重ね置きでき、順序は経済・科学・防衛に正規化される", () => {
    let s = init7({ initialTreasury: 18 })
    for (const facility of ["Defense", "Science", "Economic"] as const) {
      s = ok(buildFacility(s, "A0", facility)).state
      s = ok(endPlayerTurn(s)).state
      s = ok(endPlayerTurn(s)).state
    }
    expect(s.tiles[3].facilities).toEqual(["Economic", "Science", "Defense"])
    expect(reasonOf(buildFacility(s, "A0", "Economic"))).toBe("FacilityAlreadyBuilt")
  })

  it("歩いた後は建設できず（MovedBeforeBuild）、建設した部隊はその手番に歩けない", () => {
    const s = init7({ initialTreasury: 6 })
    const walked = ok(stepUnit(s, "A0", 9)).state
    expect(reasonOf(buildFacility(walked, "A0", "Economic"))).toBe("MovedBeforeBuild")
    const built = ok(buildFacility(s, "A0", "Economic")).state
    expect(stepUnit(built, "A0", 9).ok).toBe(false)
    expect(reasonOf(buildFacility(built, "A0", "Science"))).toBe("MovedBeforeBuild")
  })

  it("建設費は即時に引かれ、その手番中の別部隊の建設に残りの資金を使える", () => {
    const s = init7({ initialTreasury: 12 })
    expect(s.maxSlotsThisTurn).toBe(4)
    const first = ok(buildFacility(s, "A0", "Economic")).state
    expect(first.treasury.A).toBe(6)
    const second = ok(buildFacility(first, "A1", "Defense")).state
    expect(second.treasury.A).toBe(0)
    expect(second.maxSlotsThisTurn).toBe(4)
    expect(second.remainingSlots).toBe(2)
    expect(reasonOf(buildFacility(craft(second, {}), "A0", "Science"))).not.toBeNull()
  })

  it("占領されると防衛施設だけ破壊し、経済・科学は残る。先着ボーナスに施設の収入は含まない（C-03）", () => {
    const s = craft(init7(), {
      owners: { 9: "B" },
      facilities: { 9: ["Economic", "Science", "Defense"] },
      units: { A1: { pos: 9 } },
    })
    const { state, events } = ok(endPlayerTurn(s))
    expect(state.tiles[9].owner).toBe("A")
    expect(state.tiles[9].facilities).toEqual(["Economic", "Science"])
    expect(eventsOfKind(events, "FacilityDestroyed")).toEqual([
      expect.objectContaining({ tileId: 9, facility: "Defense", previousOwner: "B", newOwner: "A" }),
    ])
    expect(eventsOfKind(events, "FirstArrivalIncomeGranted")[0]).toMatchObject({ tileId: 9, amount: 1 })
  })

  it("中立マスの防衛施設は破壊されない（相手の領有からの占領だけが対象）", () => {
    const s = craft(init7(), { facilities: { 8: ["Defense"] }, units: { A1: { pos: 8 } } })
    const { state, events } = ok(endPlayerTurn(s))
    expect(state.tiles[8].owner).toBe("A")
    expect(state.tiles[8].facilities).toEqual(["Defense"])
    expect(eventsOfKind(events, "FacilityDestroyed")).toEqual([])
  })
})

describe("徴兵（D-09 / M4a-05）", () => {
  it("首都優先・隣接接続の昇順に A2・A3・A4 が出現し、満杯の不発はコストを引かず小ボーナスを得る", () => {
    let s = craft(init7({ initialTreasury: 40 }), { units: { A0: { pos: 16 }, A1: { pos: 17 } } })
    expect(s.maxSlotsThisTurn).toBe(5)
    expect(getAvailableRecruitTiles(s)).toEqual([3, 2, 9])
    const traffic = s.tiles[3].traffic
    const spawned: [string, number][] = []
    for (let i = 0; i < 3; i++) {
      s = ok(recruitUnit(s)).state
      spawned.push([`A${i + 2}`, s.units[`A${i + 2}`].pos])
    }
    expect(spawned).toEqual([["A2", 3], ["A3", 2], ["A4", 9]])
    expect(s.treasury.A).toBe(16)
    expect(s.nextUnitSeq.A).toBe(5)
    expect(s.tiles[3].traffic).toBe(traffic)
    expect(getAvailableRecruitTiles(s)).toEqual([])
    const misfire = ok(recruitUnit(s))
    expect(misfire.state.treasury.A).toBe(18)
    expect(misfire.state.science.A).toBe(2)
    expect(misfire.state.nextUnitSeq.A).toBe(5)
    expect(Object.keys(misfire.state.units)).toHaveLength(7)
    expect(eventsOfKind(misfire.events, "RecruitMisfired")).toHaveLength(1)
    expect(misfire.state.maxSlotsThisTurn).toBe(5)
  })

  it("徴兵した部隊は newlyRecruited で、次の自手番の開始で解除される", () => {
    const s = craft(init7({ initialTreasury: 8 }), { units: { A0: { pos: 16 } } })
    const recruited = ok(recruitUnit(s)).state
    expect(recruited.units.A2).toMatchObject({ pos: 3, newlyRecruited: true, actedThisTurn: true, mp: 0 })
    expect(reasonOf(stepUnit(recruited, "A2", 9))).toBe("NewlyRecruited")
    const afterB = ok(endPlayerTurn(ok(endPlayerTurn(recruited)).state)).state
    expect(afterB.units.A2).toMatchObject({ newlyRecruited: false, mp: 2, stationedAtTurnStart: 3 })
  })

  it("徴兵した部隊も敵の補給接続を遮断する対象になる（動的ユニットを補給計算に含む）", () => {
    const recruited = ok(recruitUnit(craft(init7({ initialTreasury: 8 }), { units: { A0: { pos: 16 } } }))).state
    expect(recruited.connectedTiles.B).toContain(44)
    const onEnemyTile = craft(recruited, { units: { A2: { pos: 44 } } })
    expect(onEnemyTile.connectedTiles.B).not.toContain(44)
    expect(onEnemyTile.connectedTiles.B).toContain(45)
  })
})

describe("行動枠の拡張（D-05 / M4a-06）", () => {
  it("初期3枠。所持資金12で4枠・24で5枠、11と23では上がらない", () => {
    expect(init7().maxSlotsThisTurn).toBe(3)
    expect([0, 11, 12, 23, 24, 100].map((t) => computeActionSlots(t, init7().config))).toEqual([3, 3, 4, 4, 5, 5])
    expect(init7({ initialTreasury: 12 }).remainingSlots).toBe(4)
    expect(init7({ initialTreasury: 24 }).remainingSlots).toBe(5)
  })

  it("手番中に資金が増減しても枠の上限は変わらず、次の手番開始で再計算される", () => {
    const s = craft(init7({ initialTreasury: 24 }), { units: { A0: { pos: 16 } } })
    const spent = ok(recruitUnit(s)).state
    expect(spent.treasury.A).toBe(16)
    expect(spent.maxSlotsThisTurn).toBe(5)
    const nextB = ok(endPlayerTurn(spent)).state
    expect(nextB.maxSlotsThisTurn).toBe(computeActionSlots(nextB.treasury.B, nextB.config))
    const nextA = ok(endPlayerTurn(nextB)).state
    expect(nextA.treasury.A).toBeGreaterThanOrEqual(12)
    expect(nextA.treasury.A).toBeLessThan(24)
    expect(nextA.maxSlotsThisTurn).toBe(4)
    expect(nextA.remainingSlots).toBe(4)
  })
})

describe("遺跡・資源・科学（M4a-07）", () => {
  it("遺跡は初回の領有で1回だけ探索され、別勢力の再占領では再発動しない", () => {
    const s = craft(init7(), { units: { A1: { pos: 7 } } })
    const first = ok(endPlayerTurn(s))
    expect(eventsOfKind(first.events, "RuinsExplored")).toEqual([
      expect.objectContaining({ player: "A", tileId: 7, treasuryBonus: 4, scienceBonus: 4 }),
    ])
    expect(first.state.tiles[7]).toMatchObject({ owner: "A", ruinsExplored: true })
    expect(first.state.exploredRuinsCount).toEqual({ A: 1, B: 0 })
    const bTurn = craft(first.state, { units: { B1: { pos: 7 } } })
    const second = ok(endPlayerTurn(bTurn))
    expect(second.state.tiles[7].owner).toBe("B")
    expect(eventsOfKind(second.events, "RuinsExplored")).toEqual([])
    expect(second.state.exploredRuinsCount).toEqual({ A: 1, B: 0 })
  })

  it("資源マスの初到達は資金+科学、翌ターンの安定生産は接続の資源ボーナスを加える", () => {
    const s = craft(init7(), { units: { A1: { pos: 1 } } })
    const first = ok(endPlayerTurn(s))
    expect(eventsOfKind(first.events, "FirstArrivalIncomeGranted")[0]).toMatchObject({ tileId: 1, amount: 2, scienceAmount: 1 })
    expect(first.state.treasury.A).toBe(8)
    expect(first.state.science.A).toBe(2)
    const second = ok(endPlayerTurn(ok(endPlayerTurn(first.state)).state))
    expect(eventsOfKind(second.events, "StableProductionCollected")[0]).toMatchObject({ totalAmount: 10, scienceAmount: 3 })
    expect(second.state.treasury.A).toBe(18)
    expect(second.state.science.A).toBe(5)
  })

  it("首都の科学基礎は接続中だけ産出する（敵部隊が首都に立つと 0）", () => {
    const connected = ok(endPlayerTurn(init7()))
    expect(connected.state.science.A).toBe(1)
    const blocked = ok(endPlayerTurn(craft(init7(), { units: { B0: { pos: 3 } } })))
    expect(blocked.state.science.A).toBe(0)
  })
})

describe("10T 拡張 VP とタイブレーク（合計VP → 接続領土 → 資金 → 引分）", () => {
  /** maxTurns=1 で A の手番を終え、B の手番の状態を patch で整えてから B の手番終了で決着させる。 */
  const finishAt = (overrides: Parameters<typeof init7>[0], patch: Parameters<typeof craft>[1]) => {
    const bTurn = ok(endPlayerTurn(init7({ maxTurns: 1, ...overrides }))).state
    return ok(endPlayerTurn(craft(bTurn, patch))).state
  }
  const zeroVp = { vpPerConnectedTile: 0, vpPerEnclaveTile: 0, vpPerTreasury: 0, vpPerDefeat: 0, vpPerFacility: 0, vpPerScience: 0, vpPerRuins: 0 }

  it("完全に対称なら引き分け", () => {
    expect(finishAt({}, {})).toMatchObject({ status: "Finished", winner: "Draw", victoryReason: "Draw" })
  })

  it("拡張 VP（施設・科学・遺跡）が合計に入り、多い側が VpVictory", () => {
    const s = finishAt({}, { facilities: { 3: ["Economic", "Defense"] }, science: { A: 5 }, exploredRuinsCount: { A: 2 } })
    expect(s).toMatchObject({ winner: "WinnerA", victoryReason: "VpVictory" })
    expect(s.vpBreakdown?.A).toMatchObject({ facilities: 6, ruinsExplored: 6 })
    expect(s.vpBreakdown?.A.science).toBe(s.science.A)
    expect(s.vpBreakdown?.B).toMatchObject({ facilities: 0, science: s.science.B, ruinsExplored: 0 })
  })

  it("合計VPが同点なら接続領土、次に所持資金で決まり、すべて同じなら引き分け", () => {
    expect(finishAt(zeroVp, {})).toMatchObject({ winner: "Draw", victoryReason: "Draw" })
    const byTiles = finishAt(zeroVp, { owners: { 8: "A" } })
    expect(byTiles.vpBreakdown?.A.total).toBe(byTiles.vpBreakdown?.B.total)
    expect(byTiles).toMatchObject({ winner: "WinnerA", victoryReason: "VpVictory" })
    const byTreasuryA = finishAt(zeroVp, { treasury: { A: 99 } })
    expect(byTreasuryA.connectedTiles.A).toHaveLength(byTreasuryA.connectedTiles.B.length)
    expect(byTreasuryA).toMatchObject({ winner: "WinnerA", victoryReason: "VpVictory" })
    const byTreasuryB = finishAt(zeroVp, { treasury: { B: 99 } })
    expect(byTreasuryB).toMatchObject({ winner: "WinnerB", victoryReason: "VpVictory" })
  })
})

describe("決定論シード RNG", () => {
  const duel = (overrides: Parameters<typeof init7>[0]) =>
    craft(init7(overrides), { units: { A1: { pos: 2 }, B1: { pos: 8 } } })

  it("同一シード・同一操作列は、状態もイベントも完全に再現する", () => {
    const run = () => {
      let s = duel({ critRatePercent: 50, rngSeed: 7 })
      const log: unknown[] = []
      for (const unit of ["A1", "A1"]) {
        const r = attackUnit(s, unit, 8)
        if (!r.ok) break
        log.push(r.events)
        s = r.state
      }
      return JSON.stringify({ log, rngState: s.rngState, hp: [s.units.A1.hp, s.units.B1.hp] })
    }
    expect(run()).toBe(run())
  })

  it("攻撃ごとに状態をちょうど1回進める（外れ・確率0でも同じ）", () => {
    for (const rate of [0, 50, 100]) {
      const s = duel({ critRatePercent: rate, rngSeed: 123 })
      const { state } = ok(attackUnit(s, "A1", 8))
      expect(state.rngState).toBe(nextRngUint32(initRngState(123)).nextState)
      expect(state.rngState).toBe(rollPercent(initRngState(123), rate).nextState)
    }
  })

  it("critRatePercent が 0 なら常に非クリティカル、100 なら常にクリティカル（+bonus）", () => {
    for (let seed = 0; seed < 20; seed++) {
      expect(melee(duel({ critRatePercent: 0, rngSeed: seed }), "A1", 8).event.isCritical).toBe(false)
    }
    for (let seed = 0; seed < 20; seed++) {
      const { event } = melee(duel({ critRatePercent: 100, rngSeed: seed }), "A1", 8)
      expect(event).toMatchObject({ isCritical: true, attackerDamageDealt: 2 })
    }
  })

  it("確率50%ではシードによってクリティカルの有無が分かれる", () => {
    const outcomes = new Set<boolean>()
    for (let seed = 0; seed < 40; seed++) outcomes.add(melee(duel({ critRatePercent: 50, rngSeed: seed }), "A1", 8).event.isCritical === true)
    expect(outcomes).toEqual(new Set([true, false]))
  })
})
