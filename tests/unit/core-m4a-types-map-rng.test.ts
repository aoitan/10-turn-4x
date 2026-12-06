// M4a-T02a: コア型・RuleConfig・純粋 RNG・イベント・7地形マップの単体テスト。
import { describe, expect, it } from "vitest"
import { GAME_EVENT_KINDS } from "../../src/core/events.ts"
import type { MeleeCombatResolvedEvent } from "../../src/core/events.ts"
import {
  BOARD_PRESETS,
  buildCustomGraph,
  buildHexGrid,
  getBoardPreset,
  isMirrorSymmetric,
} from "../../src/core/map-graph.ts"
import { initRngState, nextRngUint32, rollPercent } from "../../src/core/rng.ts"
import {
  DEFAULT_RULE_CONFIG,
  M3_RULE_CONFIG,
  M4A_RULE_CONFIG,
  createRuleConfig,
  getFacilityCost,
} from "../../src/core/ruleset.ts"
import {
  BOARD_IDS,
  COMMAND_REJECTION_REASONS,
  FACILITY_TYPES,
  INITIAL_UNIT_IDS,
  LAND_FEATURES,
  UNIT_IDS,
  sortedUnitIds,
} from "../../src/core/types.ts"
import type { LandFeature, TurnUnit, VpBreakdown } from "../../src/core/types.ts"

function unit(id: string): TurnUnit {
  return {
    id,
    owner: id.startsWith("A") ? "A" : "B",
    pos: 0,
    hp: 4,
    mp: 0,
    actedThisTurn: false,
    hasMovedThisTurn: false,
    visitedThisTurn: [],
    stationedAtTurnStart: 0,
    newlyRecruited: false,
  }
}

describe("types: 定数と UnitId", () => {
  it("LAND_FEATURES は5種、FACILITY_TYPES は3種", () => {
    expect(LAND_FEATURES).toEqual(["Plain", "Forest", "Hill", "Resource", "Ruins"])
    expect(FACILITY_TYPES).toEqual(["Economic", "Science", "Defense"])
  })

  it("BOARD_IDS は5要素（6×6追加）、UNIT_IDS は INITIAL_UNIT_IDS と同一で値が不変", () => {
    expect(BOARD_IDS).toHaveLength(5)
    expect(INITIAL_UNIT_IDS).toEqual(["A0", "A1", "B0", "B1"])
    expect(UNIT_IDS).toBe(INITIAL_UNIT_IDS)
  })

  it("sortedUnitIds は勢力 A→B、添字の数値順で安定して並べる", () => {
    const units = Object.fromEntries(["B1", "A10", "A2", "B0", "A0", "A1"].map((id) => [id, unit(id)]))
    expect(sortedUnitIds(units)).toEqual(["A0", "A1", "A2", "A10", "B0", "B1"])
  })

  it("COMMAND_REJECTION_REASONS は29種（M4a 20種＋M4b 8種＋M5c 1種）で、M4a の6種を含む", () => {
    expect(COMMAND_REJECTION_REASONS).toHaveLength(29)
    expect(new Set(COMMAND_REJECTION_REASONS).size).toBe(29)
    for (const reason of [
      "MovedBeforeBuild",
      "NotOwnedLandForBuild",
      "FacilityAlreadyBuilt",
      "InsufficientTreasury",
      "InvalidRecruitTile",
      "NewlyRecruited",
    ]) {
      expect(COMMAND_REJECTION_REASONS).toContain(reason)
    }
  })

  it("VpBreakdown は新内訳を持てる（型検査）", () => {
    const vp: VpBreakdown = { connectedTiles: 0, enclaveTiles: 0, treasury: 0, defeatedEnemies: 0, facilities: 3, science: 1, ruinsExplored: 3, techs: 0, total: 7 }
    expect(vp.facilities + vp.science + vp.ruinsExplored).toBe(7)
  })
})

describe("ruleset: M4a 既定値と M3 互換プリセット", () => {
  it("M4A_RULE_CONFIG は plan §2 の M4a 既定値", () => {
    const c = M4A_RULE_CONFIG
    expect(c.slotsPerTurn).toBe(3)
    expect(c.treasurySlotThresholds).toEqual([12, 24])
    expect(Object.isFrozen(c.treasurySlotThresholds)).toBe(true)
    expect([c.initialScience, c.capitalScienceIncome]).toEqual([0, 1])
    expect([c.forestDefenseReduction, c.hillAttackBonus, c.defenseFacilityReduction]).toEqual([1, 1, 1])
    expect([c.critRatePercent, c.critBonusDamage, c.rngSeed]).toEqual([15, 1, 20261129])
    expect([c.resourceFirstArrivalTreasury, c.resourceBonusTreasury, c.resourceEnclaveBonusTreasury]).toEqual([1, 2, 1])
    expect([c.resourceFirstArrivalScience, c.resourceScienceConnected, c.resourceScienceEnclave]).toEqual([1, 2, 1])
    expect([c.ruinsExploreTreasury, c.ruinsExploreScience]).toEqual([4, 4])
    expect([c.economicFacilityCost, c.scienceFacilityCost, c.defenseFacilityCost]).toEqual([6, 6, 6])
    expect([c.economicFacilityIncome, c.economicFacilityEnclaveIncome]).toEqual([2, 1])
    expect([c.scienceFacilityOutput, c.scienceFacilityEnclaveOutput]).toEqual([2, 1])
    expect([c.recruitCost, c.recruitMisfireTreasuryBonus, c.recruitMisfireScienceBonus]).toEqual([8, 2, 2])
    expect([c.vpPerFacility, c.vpPerScience, c.vpPerRuins]).toEqual([3, 1, 3])
    expect(Object.isFrozen(c)).toBe(true)
  })

  it("M3_RULE_CONFIG は M3 の値に戻り、追加項目はすべて0", () => {
    const c = M3_RULE_CONFIG
    expect(c.slotsPerTurn).toBe(2)
    expect(c.treasurySlotThresholds).toEqual([])
    expect(Object.isFrozen(c)).toBe(true)
    expect(Object.isFrozen(c.treasurySlotThresholds)).toBe(true)
    for (const key of [
      "initialScience", "capitalScienceIncome", "forestDefenseReduction", "hillAttackBonus", "defenseFacilityReduction",
      "critRatePercent", "critBonusDamage", "resourceFirstArrivalTreasury", "resourceBonusTreasury",
      "resourceEnclaveBonusTreasury", "resourceFirstArrivalScience", "resourceScienceConnected", "resourceScienceEnclave",
      "ruinsExploreTreasury", "ruinsExploreScience", "economicFacilityIncome", "economicFacilityEnclaveIncome",
      "scienceFacilityOutput", "scienceFacilityEnclaveOutput", "recruitMisfireTreasuryBonus", "recruitMisfireScienceBonus",
      "vpPerFacility", "vpPerScience", "vpPerRuins",
    ] as const) {
      expect(c[key], key).toBe(0)
    }
    expect(c.rngSeed).toBe(20261129)
    expect(c.recruitCost).toBe(8)
    expect([c.economicFacilityCost, c.scienceFacilityCost, c.defenseFacilityCost]).toEqual([6, 6, 6])
    expect(c.initialHp).toBe(DEFAULT_RULE_CONFIG.initialHp)
    expect(c.economicVictoryTreasury).toBe(36)
  })

  it("createRuleConfig は追加キーの不正値を RangeError にする", () => {
    expect(() => createRuleConfig({ critRatePercent: 101 })).toThrow(RangeError)
    expect(() => createRuleConfig({ critRatePercent: -1 })).toThrow(RangeError)
    expect(() => createRuleConfig({ critRatePercent: 1.5 })).toThrow(RangeError)
    expect(() => createRuleConfig({ rngSeed: -1 })).toThrow(RangeError)
    expect(() => createRuleConfig({ rngSeed: 0.5 })).toThrow(RangeError)
    expect(() => createRuleConfig({ recruitCost: -1 })).toThrow(RangeError)
    expect(() => createRuleConfig({ vpPerRuins: 1.2 })).toThrow(RangeError)
    expect(() => createRuleConfig({ treasurySlotThresholds: [24, 12] })).toThrow(RangeError)
    expect(() => createRuleConfig({ treasurySlotThresholds: [12, 12] })).toThrow(RangeError)
    expect(() => createRuleConfig({ treasurySlotThresholds: [-1] })).toThrow(RangeError)
    expect(() => createRuleConfig({ treasurySlotThresholds: [1.5] })).toThrow(RangeError)
  })

  it("createRuleConfig は有効な上書きを受け付け、閾値配列も凍結する", () => {
    const config = createRuleConfig({ critRatePercent: 100, rngSeed: 0, treasurySlotThresholds: [5, 10, 15] })
    expect(config.critRatePercent).toBe(100)
    expect(config.rngSeed).toBe(0)
    expect(config.treasurySlotThresholds).toEqual([5, 10, 15])
    expect(Object.isFrozen(config.treasurySlotThresholds)).toBe(true)
    expect(createRuleConfig({ treasurySlotThresholds: [] }).treasurySlotThresholds).toEqual([])
    expect(createRuleConfig({ ...M3_RULE_CONFIG })).toEqual(M3_RULE_CONFIG)
  })

  it("getFacilityCost は施設種別ごとのコストを返す", () => {
    const config = createRuleConfig({ economicFacilityCost: 5, scienceFacilityCost: 7, defenseFacilityCost: 9 })
    expect(getFacilityCost(config, "Economic")).toBe(5)
    expect(getFacilityCost(config, "Science")).toBe(7)
    expect(getFacilityCost(config, "Defense")).toBe(9)
  })
})

describe("rng: 純粋な32bit PRNG", () => {
  it("initRngState は uint32 を返し、同じシードで同じ", () => {
    const s = initRngState(20261129)
    expect(Number.isInteger(s)).toBe(true)
    expect(s).toBeGreaterThanOrEqual(0)
    expect(s).toBeLessThanOrEqual(0xffffffff)
    expect(initRngState(20261129)).toBe(s)
  })

  it("nextRngUint32 は決定論的で、値と次状態が uint32", () => {
    const a = nextRngUint32(initRngState(1))
    const b = nextRngUint32(initRngState(1))
    expect(a).toEqual(b)
    expect(a.value).toBeGreaterThanOrEqual(0)
    expect(a.value).toBeLessThanOrEqual(0xffffffff)
    expect(a.nextState).toBeGreaterThanOrEqual(0)
    expect(a.nextState).toBeLessThanOrEqual(0xffffffff)
    expect(a.nextState).not.toBe(initRngState(1))
  })

  it("入力状態を変更せず、連続呼び出しで系列が進む", () => {
    let state = initRngState(7)
    const values: number[] = []
    for (let i = 0; i < 20; i++) {
      const r = nextRngUint32(state)
      values.push(r.value)
      state = r.nextState
    }
    expect(new Set(values).size).toBeGreaterThan(15)
    const replay: number[] = []
    state = initRngState(7)
    for (let i = 0; i < 20; i++) {
      const r = nextRngUint32(state)
      replay.push(r.value)
      state = r.nextState
    }
    expect(replay).toEqual(values)
  })

  it("Mulberry32 の既知ベクトル（seed 0）に一致する", () => {
    // 参照実装: a += 0x6D2B79F5; t = imul(a ^ a>>>15, 1|a); t = t + imul(t ^ t>>>7, 61|t) ^ t; (t ^ t>>>14)>>>0
    const ref = (seed: number): number => {
      const a = (seed + 0x6d2b79f5) >>> 0
      let t = Math.imul(a ^ (a >>> 15), 1 | a)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return (t ^ (t >>> 14)) >>> 0
    }
    expect(nextRngUint32(initRngState(0)).value).toBe(ref(initRngState(0)))
    expect(nextRngUint32(initRngState(12345)).value).toBe(ref(initRngState(12345)))
  })

  it("rollPercent: 0以下は常に外れ、100以上は常に当たり。どちらも状態を1回進める", () => {
    let state = initRngState(3)
    for (let i = 0; i < 50; i++) {
      const miss = rollPercent(state, 0)
      expect(miss.hit).toBe(false)
      expect(miss.nextState).toBe(nextRngUint32(state).nextState)
      const hit = rollPercent(state, 100)
      expect(hit.hit).toBe(true)
      expect(hit.nextState).toBe(nextRngUint32(state).nextState)
      state = miss.nextState
    }
  })

  it("rollPercent: 通常は (value % 100) < ratePercent", () => {
    let state = initRngState(99)
    for (let i = 0; i < 100; i++) {
      const next = nextRngUint32(state)
      const rolled = rollPercent(state, 15)
      expect(rolled.hit).toBe(next.value % 100 < 15)
      expect(rolled.nextState).toBe(next.nextState)
      state = next.nextState
    }
  })

  it("rollPercent: 15% の的中率はおよそ15%（固定シード・1万回）", () => {
    let state = initRngState(20261129)
    let hits = 0
    for (let i = 0; i < 10000; i++) {
      const r = rollPercent(state, 15)
      if (r.hit) hits++
      state = r.nextState
    }
    expect(hits).toBeGreaterThan(1300)
    expect(hits).toBeLessThan(1700)
  })
})

describe("events: M4a のイベント", () => {
  it("GAME_EVENT_KINDS は21種（M4b 追加4種・M5c 追加1種込み）で、M4a の新5種を含む", () => {
    expect(GAME_EVENT_KINDS).toHaveLength(21)
    expect(new Set(GAME_EVENT_KINDS).size).toBe(21)
    for (const kind of ["FacilityBuilt", "FacilityDestroyed", "UnitRecruited", "RecruitMisfired", "RuinsExplored"]) {
      expect(GAME_EVENT_KINDS).toContain(kind)
    }
  })

  it("既存イベントの拡張フィールドは省略できる（M3 互換）", () => {
    const base: MeleeCombatResolvedEvent = {
      seq: 0, turn: 1, kind: "MeleeCombatResolved", attackerId: "A0", defenderId: "B0", targetTile: 1,
      attackerDamageDealt: 2, defenderCounterDamage: 0, attackerDied: false, defenderDied: false, attackerEntered: false,
    }
    const extended: MeleeCombatResolvedEvent = { ...base, isCritical: true, hillBonus: 1, forestReduction: 0, defenseReduction: 1 }
    expect(base.isCritical).toBeUndefined()
    expect(extended.hillBonus).toBe(1)
  })
})

describe("map-graph: 7地形", () => {
  const board = getBoardPreset("grid7x7_hex")
  const row = (r: number): LandFeature[] => Array.from({ length: 7 }, (_, c) => board.graph.getLandFeature(r * 7 + c))

  it("grid7x7_hex の地形配置は plan §3 と一致する", () => {
    expect(row(0)).toEqual(["Plain", "Resource", "Plain", "Plain", "Forest", "Plain", "Hill"])
    expect(row(1)).toEqual(["Ruins", "Forest", "Plain", "Plain", "Hill", "Resource", "Plain"])
    expect(row(2)).toEqual(["Forest", "Plain", "Hill", "Plain", "Forest", "Plain", "Resource"])
    expect(row(3)).toEqual(["Ruins", "Plain", "Plain", "Plain", "Plain", "Plain", "Hill"])
    expect(row(4)).toEqual(row(2))
    expect(row(5)).toEqual(row(1))
    expect(row(6)).toEqual(row(0))
  })

  it("全5種の特徴が配置され、海・山は Plain 扱い", () => {
    const used = new Set(board.graph.tileIds.map((id) => board.graph.getLandFeature(id)))
    expect([...used].sort()).toEqual([...LAND_FEATURES].sort())
    for (const id of board.graph.tileIds) {
      if (board.graph.getTerrain(id) !== "Land") expect(board.graph.getLandFeature(id)).toBe("Plain")
    }
    expect(board.graph.landFeatures.size).toBe(49)
  })

  it("首都と初期領は Plain のまま", () => {
    for (const id of [3, 45, 2, 9, 37, 44]) expect(board.graph.getLandFeature(id)).toBe("Plain")
  })

  it("既存の首都・山・海・初期配置は不変", () => {
    expect(board.capitals).toEqual({ A: 3, B: 45 })
    for (const id of [15, 19, 29, 33]) expect(board.graph.getTerrain(id)).toBe("Mountain")
    for (const id of [10, 22, 23, 24, 25, 26, 38]) expect(board.graph.getTerrain(id)).toBe("Sea")
    expect(board.initialUnits).toEqual({ A0: 3, A1: 2, B0: 45, B1: 44 })
  })

  it("grid7x7_hex は landFeatures を含めて上下鏡映対称", () => {
    expect(isMirrorSymmetric(board)).toBe(true)
  })

  it("landFeatures が非対称なら isMirrorSymmetric は false", () => {
    const features = board.graph.tileIds.map((id) => board.graph.getLandFeature(id))
    features[1] = "Plain" // 鏡映先 43 は Resource のまま
    const broken = {
      ...board,
      graph: buildHexGrid({
        rows: 7,
        cols: 7,
        offset: "odd-r",
        terrain: board.graph.tileIds.map((id) => board.graph.getTerrain(id)),
        landFeatures: features,
      }),
    }
    expect(isMirrorSymmetric(broken)).toBe(false)
  })

  it("他の盤面（6×6・7×7以外）は全陸マスが Plain", () => {
    for (const boardId of BOARD_IDS) {
      if (boardId === "grid6x6_hex" || boardId === "grid7x7_hex") continue
      const g = BOARD_PRESETS[boardId].graph
      for (const id of g.tileIds) expect(g.getLandFeature(id)).toBe("Plain")
    }
  })

  it("getLandFeature は範囲外で RangeError", () => {
    expect(() => board.graph.getLandFeature(49)).toThrow(RangeError)
    expect(() => board.graph.getLandFeature(-1)).toThrow(RangeError)
  })

  it("buildHexGrid / buildCustomGraph の landFeatures は省略可で、長さ不一致と非陸の特徴は RangeError", () => {
    const t = ["Land", "Land", "Sea"] as const
    const custom = buildCustomGraph({ terrain: t, edges: [[0, 1]], landFeatures: ["Forest", "Hill", "Plain"] })
    expect(custom.getLandFeature(0)).toBe("Forest")
    expect(custom.getLandFeature(1)).toBe("Hill")
    expect(buildCustomGraph({ terrain: t, edges: [[0, 1]] }).getLandFeature(0)).toBe("Plain")
    expect(() => buildCustomGraph({ terrain: t, edges: [[0, 1]], landFeatures: ["Plain"] })).toThrow(RangeError)
    expect(() => buildCustomGraph({ terrain: t, edges: [[0, 1]], landFeatures: ["Plain", "Plain", "Forest"] })).toThrow(RangeError)
    expect(buildHexGrid({ rows: 1, cols: 3, terrain: t, offset: "odd-r" }).getLandFeature(1)).toBe("Plain")
  })
})
