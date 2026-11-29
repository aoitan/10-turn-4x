// M4a-T02b: 施設建設・徴兵と不発・行動枠拡張・地形バフ/防衛施設/決定論クリティカル・資源/遺跡/首都科学・拡張 VP。
// 根拠: formal/f4_domestic_combat.qnt（f4_rules・f4_machine）、docs/handoffs/tasks/M4a-T02b-core-resolver-engine.md。
// 盤面は formal の BOARD_2X6_F4 と同じ 2×6 odd-r:
//   行0:  0A首都(平地)  1A(資源)  2丘  3遺跡  4森  5海
//   行1:     6海  7森  8遺跡  9丘  10B(資源)  11B首都(平地)
import { describe, expect, it } from "vitest"
import {
  applyCommand,
  attackUnit,
  buildFacility,
  canBuildFacility,
  createInitialState,
  endPlayerTurn,
  getAvailableRecruitTiles,
  recruitUnit,
  stepUnit,
} from "../../src/core/engine.ts"
import type { CommandResult, EngineState } from "../../src/core/engine.ts"
import { eventsOfKind } from "../../src/core/events.ts"
import type { GameEvent } from "../../src/core/events.ts"
import { buildHexGrid, getBoardPreset } from "../../src/core/map-graph.ts"
import type { BoardPreset } from "../../src/core/map-graph.ts"
import { initRngState, nextRngUint32 } from "../../src/core/rng.ts"
import { DEFAULT_RULE_CONFIG, M3_RULE_CONFIG, M4A_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import { recomputeAllSupply } from "../../src/core/supply.ts"
import type { FacilityType, PlayerId, TileId, TileState, TurnUnit, UnitId } from "../../src/core/types.ts"
import { computeActionSlots } from "../../src/core/validation.ts"
import { computeVpBreakdown } from "../../src/core/victory.ts"

const BOARD_2X6: BoardPreset = {
  boardId: "grid2x4_hex",
  label: "試験用 2×6（formal BOARD_2X6_F4）",
  graph: buildHexGrid({
    rows: 2,
    cols: 6,
    terrain: ["Land", "Land", "Land", "Land", "Land", "Sea", "Sea", "Land", "Land", "Land", "Land", "Land"],
    landFeatures: ["Plain", "Resource", "Hill", "Ruins", "Forest", "Plain", "Plain", "Forest", "Ruins", "Hill", "Resource", "Plain"],
    offset: "odd-r",
  }),
  capitals: { A: 0, B: 11 },
  initialOwners: new Map(
    Array.from({ length: 12 }, (_, id): [TileId, PlayerId | null] => [id, id <= 1 ? "A" : id >= 10 ? "B" : null]),
  ),
  initialUnits: { A0: 0, A1: 1, B0: 11, B1: 10 },
  mirrorMap: null,
}

/** M4a の回帰として、M4A_RULE_CONFIG（M4b の切替をすべて無効）に上書きを重ねた設定で始める。 */
const init = (overrides: Partial<RuleConfig> = {}): EngineState =>
  createInitialState("grid2x4_hex", createRuleConfig({ ...M4A_RULE_CONFIG, ...overrides }), BOARD_2X6)

interface UnitPatch {
  readonly pos?: TileId
  readonly hp?: number
  readonly stationedAtTurnStart?: TileId
}
interface Patch {
  readonly owners?: Readonly<Record<TileId, PlayerId | null>>
  readonly facilities?: Readonly<Record<TileId, readonly FacilityType[]>>
  readonly ruinsExplored?: readonly TileId[]
  readonly units?: Readonly<Record<UnitId, UnitPatch>>
  readonly treasury?: Partial<Record<PlayerId, number>>
  readonly remainingSlots?: number
}

/** 書き換えた状態（凍結しない）。手番中の部隊は手番開始の形にそろえ、補給接続は再計算する。 */
function craft(base: EngineState, patch: Patch): EngineState {
  const tiles: Record<TileId, TileState> = {}
  for (const tile of Object.values(base.tiles)) {
    const owner = patch.owners !== undefined && Object.hasOwn(patch.owners, tile.id) ? patch.owners[tile.id] : tile.owner
    tiles[tile.id] = {
      ...tile,
      owner: owner ?? null,
      facilities: patch.facilities?.[tile.id] ?? tile.facilities,
      ruinsExplored: patch.ruinsExplored?.includes(tile.id) ?? tile.ruinsExplored,
    }
  }
  const units: Record<UnitId, TurnUnit> = {}
  const ids = new Set([...Object.keys(base.units), ...Object.keys(patch.units ?? {})])
  for (const id of ids) {
    const prev: TurnUnit = base.units[id] ?? {
      id,
      owner: id.startsWith("A") ? "A" : "B",
      pos: -1,
      hp: base.config.initialHp,
      mp: 0,
      actedThisTurn: false,
      hasMovedThisTurn: false,
      visitedThisTurn: [],
      stationedAtTurnStart: -1,
      newlyRecruited: false,
    }
    const p = patch.units?.[id] ?? {}
    const pos = p.pos ?? prev.pos
    const hp = p.hp ?? prev.hp
    const mine = prev.owner === base.activePlayer && hp > 0
    units[id] = {
      ...prev,
      pos: hp > 0 ? pos : -1,
      hp,
      mp: mine ? base.config.moveLimit : 0,
      actedThisTurn: false,
      hasMovedThisTurn: false,
      visitedThisTurn: mine ? [pos] : [],
      stationedAtTurnStart: p.stationedAtTurnStart ?? (hp > 0 ? pos : -1),
    }
  }
  return {
    ...base,
    tiles,
    units,
    treasury: { ...base.treasury, ...patch.treasury },
    remainingSlots: patch.remainingSlots ?? base.remainingSlots,
    connectedTiles: recomputeAllSupply(base.board.graph, tiles, units, base.board.capitals),
  }
}

function ok(result: CommandResult): { state: EngineState; events: readonly GameEvent[] } {
  if (!result.ok) throw new Error(`拒否された: ${result.reason} ${result.detail ?? ""}`)
  return result
}

const reasonOf = (result: CommandResult): string | null => (result.ok ? null : result.reason)

// ---- 初期状態と行動枠 ----

describe("初期状態（M4a 既定）", () => {
  it("既定の設定は DEFAULT_RULE_CONFIG で、M4a の項目を初期化する", () => {
    const s = createInitialState("grid7x7_hex")
    expect(s.config).toBe(DEFAULT_RULE_CONFIG)
    expect(s.remainingSlots).toBe(3)
    expect(s.maxSlotsThisTurn).toBe(3)
    expect(s.science).toEqual({ A: 0, B: 0 })
    expect(s.exploredRuinsCount).toEqual({ A: 0, B: 0 })
    expect(s.nextUnitSeq).toEqual({ A: 2, B: 2 })
    expect(s.rngState).toBe(initRngState(DEFAULT_RULE_CONFIG.rngSeed))
    expect(s.tiles[1].feature).toBe("Resource")
    expect(s.tiles[7].ruinsExplored).toBe(false)
    expect(s.tiles[7].facilities).toEqual([])
    expect(Object.isFrozen(s.science)).toBe(true)
    expect(Object.isFrozen(s.nextUnitSeq)).toBe(true)
    expect(Object.isFrozen(s.tiles[0].facilities)).toBe(true)
  })

  it("初期の行動枠は初期資金から算出する（D-05）", () => {
    const s = init({ initialTreasury: 24 })
    expect(s.remainingSlots).toBe(5)
    expect(s.maxSlotsThisTurn).toBe(5)
  })

  it("M3_RULE_CONFIG を渡せば M3 の2枠になる", () => {
    const s = createInitialState("grid2x4_hex", M3_RULE_CONFIG)
    expect(s.remainingSlots).toBe(2)
    expect(s.maxSlotsThisTurn).toBe(2)
  })
})

describe("computeActionSlots（D-05 / M4a-06）", () => {
  it("初期枠＋閾値以上の数", () => {
    const cfg = { slotsPerTurn: 3, treasurySlotThresholds: [12, 24] }
    expect(computeActionSlots(0, cfg)).toBe(3)
    expect(computeActionSlots(11, cfg)).toBe(3)
    expect(computeActionSlots(12, cfg)).toBe(4)
    expect(computeActionSlots(23, cfg)).toBe(4)
    expect(computeActionSlots(24, cfg)).toBe(5)
    expect(computeActionSlots(100, { slotsPerTurn: 2, treasurySlotThresholds: [] })).toBe(2)
  })

  it("手番交代時に次の勢力の現資金で行動枠を算出する", () => {
    const s = craft(init(), { treasury: { B: 12 } })
    const after = ok(endPlayerTurn(s)).state
    expect(after.activePlayer).toBe("B")
    expect(after.remainingSlots).toBe(4)
    expect(after.maxSlotsThisTurn).toBe(4)
  })

  it("決着時の行動枠は 0", () => {
    const s = craft(init(), { owners: { 11: "A" }, units: { A1: { pos: 11 }, B0: { pos: 9 } } })
    const after = ok(endPlayerTurn(s)).state
    expect(after.status).toBe("Finished")
    expect(after.remainingSlots).toBe(0)
    expect(after.maxSlotsThisTurn).toBe(0)
  })
})

// ---- 施設建設 ----

describe("BuildFacility（D-08 / M4a-04）", () => {
  it("費用を即時に引き、施設を正順で追加し、部隊は行動済み・移動力0、行動枠 -1", () => {
    const s = craft(init({ initialTreasury: 12 }), { facilities: { 0: ["Defense"] } })
    expect(canBuildFacility(s, "A0", "Economic")).toBe(true)
    const { state, events } = ok(buildFacility(s, "A0", "Economic"))
    expect(state.treasury.A).toBe(6)
    expect(state.tiles[0].facilities).toEqual(["Economic", "Defense"])
    expect(Object.isFrozen(state.tiles[0].facilities)).toBe(true)
    expect(state.units.A0).toMatchObject({ actedThisTurn: true, mp: 0 })
    expect(state.remainingSlots).toBe(s.remainingSlots - 1)
    expect(state.maxSlotsThisTurn).toBe(s.maxSlotsThisTurn)
    expect(events).toEqual([
      expect.objectContaining({ kind: "FacilityBuilt", player: "A", tileId: 0, unitId: "A0", facility: "Economic", cost: 6, newTreasury: 6 }),
    ])
  })

  it("applyCommand から建設できる", () => {
    const s = init({ initialTreasury: 6 })
    const r = ok(applyCommand(s, { kind: "BuildFacility", unitId: "A1", facility: "Science" }))
    expect(r.state.tiles[1].facilities).toEqual(["Science"])
  })

  it("移動した部隊は建設できない（MovedBeforeBuild）", () => {
    const s = ok(stepUnit(init({ initialTreasury: 6 }), "A1", 2)).state
    expect(reasonOf(buildFacility(s, "A1", "Economic"))).toBe("MovedBeforeBuild")
    expect(canBuildFacility(s, "A1", "Economic")).toBe(false)
  })

  it("自国陸マス以外では建設できない（NotOwnedLandForBuild）", () => {
    const s = craft(init({ initialTreasury: 6 }), { units: { A1: { pos: 2 } } })
    expect(reasonOf(buildFacility(s, "A1", "Economic"))).toBe("NotOwnedLandForBuild")
  })

  it("同じ種類は各マス1基まで（FacilityAlreadyBuilt）", () => {
    const s = craft(init({ initialTreasury: 6 }), { facilities: { 0: ["Economic"] } })
    expect(reasonOf(buildFacility(s, "A0", "Economic"))).toBe("FacilityAlreadyBuilt")
  })

  it("資金不足（InsufficientTreasury）", () => {
    expect(reasonOf(buildFacility(init({ initialTreasury: 5 }), "A0", "Defense"))).toBe("InsufficientTreasury")
  })

  it("行動枠がない（NoActionSlot）・相手の部隊（NotOwnUnit）", () => {
    const s = craft(init({ initialTreasury: 6 }), { remainingSlots: 0 })
    expect(reasonOf(buildFacility(s, "A0", "Economic"))).toBe("NoActionSlot")
    expect(reasonOf(buildFacility(init({ initialTreasury: 6 }), "B0", "Economic"))).toBe("NotOwnUnit")
  })
})

// ---- 徴兵 ----

describe("Recruit（D-09 / M4a-05）", () => {
  it("候補は首都優先・次いでタイル ID 昇順（自国・非占有・首都隣接で接続）", () => {
    const s = craft(init(), { units: { A0: { pos: 2 }, A1: { pos: 3 } } })
    expect(getAvailableRecruitTiles(s)).toEqual([0, 1])
    const occupiedCapital = ok(stepUnit(init(), "A1", 2)).state
    expect(getAvailableRecruitTiles(occupiedCapital)).toEqual([1])
    expect(getAvailableRecruitTiles(init())).toEqual([])
  })

  it("候補ありなら新部隊を newlyRecruited で出し、徴兵費を引く。通行回数は増えない", () => {
    const s = ok(stepUnit(init({ initialTreasury: 8 }), "A1", 2)).state
    const { state, events } = ok(recruitUnit(s))
    expect(state.units.A2).toEqual({
      id: "A2",
      owner: "A",
      pos: 1,
      hp: 4,
      mp: 0,
      actedThisTurn: true,
      hasMovedThisTurn: false,
      visitedThisTurn: [1],
      stationedAtTurnStart: 1,
      newlyRecruited: true,
    })
    expect(state.treasury.A).toBe(0)
    expect(state.remainingSlots).toBe(s.remainingSlots - 1)
    expect(state.nextUnitSeq).toEqual({ A: 3, B: 2 })
    expect(state.tiles[1].traffic).toBe(s.tiles[1].traffic)
    expect(events).toEqual([
      expect.objectContaining({ kind: "UnitRecruited", player: "A", unitId: "A2", tileId: 1, cost: 8, newTreasury: 0 }),
    ])
  })

  it("新部隊はその手番に行動できず（NewlyRecruited）、次の自手番で行動できる", () => {
    const s = ok(stepUnit(init({ initialTreasury: 8 }), "A1", 2)).state
    const recruited = ok(recruitUnit(s)).state
    expect(reasonOf(stepUnit(recruited, "A2", 7))).toBe("NewlyRecruited")
    expect(reasonOf(buildFacility(recruited, "A2", "Economic"))).toBe("NewlyRecruited")
    const bTurn = ok(endPlayerTurn(recruited)).state
    expect(bTurn.units.A2.newlyRecruited).toBe(true)
    const aTurn = ok(endPlayerTurn(bTurn)).state
    expect(aTurn.units.A2).toMatchObject({ newlyRecruited: false, mp: 2, stationedAtTurnStart: 1 })
    expect(ok(stepUnit(aTurn, "A2", 7)).state.units.A2.pos).toBe(7)
  })

  it("明示した出現マスが候補にないなら InvalidRecruitTile（候補が空でも）", () => {
    const s = ok(stepUnit(init({ initialTreasury: 8 }), "A1", 2)).state
    expect(reasonOf(recruitUnit(s, 2))).toBe("InvalidRecruitTile")
    expect(reasonOf(recruitUnit(init({ initialTreasury: 8 }), 0))).toBe("InvalidRecruitTile")
    expect(ok(applyCommand(s, { kind: "Recruit", targetTile: 1 })).state.units.A2.pos).toBe(1)
  })

  it("資金不足・行動枠なしは拒否", () => {
    expect(reasonOf(recruitUnit(init({ initialTreasury: 7 })))).toBe("InsufficientTreasury")
    expect(reasonOf(recruitUnit(craft(init({ initialTreasury: 8 }), { remainingSlots: 0 })))).toBe("NoActionSlot")
  })

  it("候補なしは不発: 行動枠1だけ使い、徴兵費は引かず小ボーナス。行動枠の上限は手番中に変えない", () => {
    const s = init({ initialTreasury: 10 })
    expect(s.maxSlotsThisTurn).toBe(3)
    const { state, events } = ok(recruitUnit(s))
    expect(state.treasury.A).toBe(12)
    expect(state.science.A).toBe(2)
    expect(state.remainingSlots).toBe(2)
    expect(state.maxSlotsThisTurn).toBe(3)
    expect(state.nextUnitSeq).toEqual({ A: 2, B: 2 })
    expect(Object.keys(state.units)).toHaveLength(4)
    expect(events).toEqual([
      expect.objectContaining({ kind: "RecruitMisfired", player: "A", treasuryBonus: 2, scienceBonus: 2, newTreasury: 12, newScience: 2 }),
    ])
  })

  it("徴兵した部隊も手番終了の回復の対象になる（動的ユニット）", () => {
    const s = craft(init(), { units: { A1: { pos: 2 }, A2: { pos: 1, hp: 2 } } })
    const { state, events } = ok(endPlayerTurn(s))
    expect(state.units.A2.hp).toBe(3)
    expect(eventsOfKind(events, "UnitAutoHealed").map((e) => e.unitId)).toEqual(["A2"])
  })
})

// ---- 近接戦闘 ----

describe("近接戦闘の地形バフ・防衛施設・クリティカル（M4a-02・M4a-03・M4a-04）", () => {
  const noCrit = { critRatePercent: 0 }
  const melee = (s: EngineState, id: UnitId, target: TileId) => {
    const { state, events } = ok(attackUnit(s, id, target))
    return { state, event: eventsOfKind(events, "MeleeCombatResolved")[0] }
  }

  it("丘に手番開始から留まる攻撃側は +1", () => {
    const s = craft(init(noCrit), { units: { A1: { pos: 2 }, B1: { pos: 3 } } })
    const { state, event } = melee(s, "A1", 3)
    expect(event).toMatchObject({ attackerDamageDealt: 3, defenderCounterDamage: 2, hillBonus: 1, forestReduction: 0, defenseReduction: 0, isCritical: false })
    expect(state.units.B1.hp).toBe(1)
    expect(state.units.A1.hp).toBe(2)
  })

  it("丘でも手番開始から動いていれば加算しない", () => {
    const s = craft(init(noCrit), { units: { A1: { pos: 2, stationedAtTurnStart: 7 }, B1: { pos: 3 } } })
    expect(melee(s, "A1", 3).event).toMatchObject({ attackerDamageDealt: 2, hillBonus: 0 })
  })

  it("森の防衛側は -1", () => {
    const s = craft(init(noCrit), { units: { A1: { pos: 3 }, B1: { pos: 4 } } })
    expect(melee(s, "A1", 4).event).toMatchObject({ attackerDamageDealt: 1, forestReduction: 1, hillBonus: 0 })
  })

  it("防衛施設は -1、軽減の合計が大きくても最低 1", () => {
    const s = craft(init(noCrit), { units: { A1: { pos: 3 }, B1: { pos: 4 } }, facilities: { 4: ["Defense"] } })
    const { state, event } = melee(s, "A1", 4)
    expect(event).toMatchObject({ attackerDamageDealt: 1, forestReduction: 1, defenseReduction: 1 })
    expect(state.units.B1.hp).toBe(3)
  })

  it("クリティカルは先制だけに +1 し、反撃はバフなし。RNG を1回進める", () => {
    const s = craft(init({ critRatePercent: 100, initialHp: 6 }), { units: { A1: { pos: 3 }, B1: { pos: 8 } } })
    const { state, event } = melee(s, "A1", 8)
    expect(event).toMatchObject({ attackerDamageDealt: 3, defenderCounterDamage: 2, isCritical: true })
    expect(state.rngState).toBe(nextRngUint32(s.rngState).nextState)
  })

  it("確率 0 でも RNG は1回進み、クリティカルしない", () => {
    const s = craft(init(noCrit), { units: { A1: { pos: 3 }, B1: { pos: 8 } } })
    const { state, event } = melee(s, "A1", 8)
    expect(event.isCritical).toBe(false)
    expect(state.rngState).toBe(nextRngUint32(s.rngState).nextState)
  })

  it("同じシード・同じ操作ならクリティカルの系列は同じ（決定論）", () => {
    const s = craft(init({ critRatePercent: 50 }), { units: { A1: { pos: 3 }, B1: { pos: 8 } } })
    expect(melee(s, "A1", 8).event).toEqual(melee(s, "A1", 8).event)
  })
})

// ---- 手番終了の経済・防衛破壊・遺跡 ----

describe("手番終了（M4a-04・M4a-07）", () => {
  it("安定生産: 資源の資金・科学と、接続中の首都の科学", () => {
    const { state, events } = ok(endPlayerTurn(init()))
    // 0: 基礎2、1: 基礎2＋資源2 → 資金6。科学は首都1＋資源2 = 3。
    expect(state.treasury.A).toBe(6)
    expect(state.science.A).toBe(3)
    expect(eventsOfKind(events, "StableProductionCollected")[0]).toMatchObject({ totalAmount: 6, newTreasury: 6, scienceAmount: 3, newScience: 3 })
  })

  it("経済施設・科学施設の出力を安定生産に加える（接続）", () => {
    const s = craft(init(), { facilities: { 0: ["Economic", "Science"] } })
    const { state } = ok(endPlayerTurn(s))
    expect(state.treasury.A).toBe(8)
    expect(state.science.A).toBe(5)
  })

  it("飛び地の資源・施設は飛び地の単価", () => {
    // 2 を A の飛び地（1 を B に取られ、0 からつながらない）にする。
    const s = craft(init(), {
      owners: { 1: "B", 2: "A", 3: "A" },
      facilities: { 3: ["Economic", "Science"] },
      units: { A1: { pos: 7 } },
    })
    const { state } = ok(endPlayerTurn(s))
    // 0（接続・首都）: 資金2・科学1。2・3（飛び地）: 基礎1ずつ＋経済施設1。7 は先着: 資金1。
    expect(state.treasury.A).toBe(2 + 1 + 1 + 1 + 1)
    expect(state.science.A).toBe(1 + 1)
  })

  it("資源マスの先着: 資金と科学（施設分は含めない）", () => {
    const s = craft(init(), { owners: { 10: null }, facilities: { 10: ["Economic"] }, units: { A1: { pos: 10 }, B1: { pos: 9 } } })
    const { state, events } = ok(endPlayerTurn(s))
    expect(eventsOfKind(events, "FirstArrivalIncomeGranted")[0]).toMatchObject({ tileId: 10, amount: 2, scienceAmount: 1 })
    // 先着2 ＋ 安定（0: 基礎2、1: 基礎2＋資源2）。科学は先着1＋首都1＋資源2。
    expect(state.treasury.A).toBe(2 + 2 + 4)
    expect(state.science.A).toBe(1 + 1 + 2)
  })

  it("相手の防衛施設は占領で破壊され、経済・科学施設は残る", () => {
    const s = craft(init(), { facilities: { 10: ["Economic", "Science", "Defense"] }, units: { A1: { pos: 10 }, B1: { pos: 9 } } })
    const { state, events } = ok(endPlayerTurn(s))
    expect(state.tiles[10].owner).toBe("A")
    expect(state.tiles[10].facilities).toEqual(["Economic", "Science"])
    expect(eventsOfKind(events, "FacilityDestroyed")).toEqual([
      expect.objectContaining({ tileId: 10, facility: "Defense", previousOwner: "B", newOwner: "A" }),
    ])
  })

  it("中立マスの防衛施設は壊さない", () => {
    const s = craft(init(), { facilities: { 2: ["Defense"] }, units: { A1: { pos: 2 } } })
    const { state, events } = ok(endPlayerTurn(s))
    expect(state.tiles[2].facilities).toEqual(["Defense"])
    expect(eventsOfKind(events, "FacilityDestroyed")).toEqual([])
  })

  it("遺跡は初回領有で1回だけ探索ボーナス", () => {
    const s = craft(init(), { units: { A1: { pos: 3 } } })
    const { state, events } = ok(endPlayerTurn(s))
    expect(state.tiles[3].ruinsExplored).toBe(true)
    expect(state.exploredRuinsCount.A).toBe(1)
    expect(eventsOfKind(events, "RuinsExplored")).toEqual([
      expect.objectContaining({ tileId: 3, unitId: "A1", treasuryBonus: 4, scienceBonus: 4, newTreasury: 4, newScience: 4 }),
    ])
    // 遺跡4＋先着1＋安定（0: 2、1: 2＋資源2）、科学は遺跡4＋首都1＋資源2。
    expect(state.treasury.A).toBe(4 + 1 + 2 + 4)
    expect(state.science.A).toBe(4 + 1 + 2)

    const again = craft(init(), { owners: { 3: "B" }, ruinsExplored: [3], units: { A1: { pos: 3 } } })
    const r = ok(endPlayerTurn(again))
    expect(eventsOfKind(r.events, "RuinsExplored")).toEqual([])
    expect(r.state.exploredRuinsCount.A).toBe(0)
  })
})

// ---- VP ----

describe("拡張 VP（M4a-07）", () => {
  it("施設数×3・科学×1・遺跡探索×3 を加える", () => {
    const s = craft(init(), { facilities: { 0: ["Economic", "Defense"], 10: ["Science"] } })
    const vp = computeVpBreakdown(s.tiles, s.connectedTiles, { A: 5, B: 0 }, { A: 1, B: 0 }, s.config, {
      science: { A: 7, B: 2 },
      exploredRuinsCount: { A: 2, B: 0 },
    })
    expect(vp.A).toEqual({
      connectedTiles: 8,
      enclaveTiles: 0,
      treasury: 5,
      defeatedEnemies: 4,
      facilities: 6,
      science: 7,
      ruinsExplored: 6,
      techs: 0,
      total: 8 + 5 + 4 + 6 + 7 + 6,
    })
    expect(vp.B).toMatchObject({ facilities: 3, science: 2, ruinsExplored: 0, techs: 0, total: 8 + 3 + 2 })
  })

  it("10T 決着の VP 内訳は科学・遺跡を含む", () => {
    let s = craft(init({ maxTurns: 1 }), { units: { A1: { pos: 3 } } })
    s = ok(endPlayerTurn(s)).state
    const { state } = ok(endPlayerTurn(s))
    expect(state.status).toBe("Finished")
    expect(state.vpBreakdown?.A.ruinsExplored).toBe(3)
    expect(state.vpBreakdown?.A.science).toBe(state.science.A)
    expect(state.vpBreakdown?.B.science).toBe(state.science.B)
  })
})

describe("初期盤面プリセットとの整合", () => {
  it("7×7 の既定状態から手番終了しても例外にならない", () => {
    const s = createInitialState("grid7x7_hex")
    expect(ok(endPlayerTurn(s)).state.activePlayer).toBe("B")
    expect(getBoardPreset("grid7x7_hex").capitals.A).toBe(3)
  })
})
