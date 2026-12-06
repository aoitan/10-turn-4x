// M4b-T02b: 技術の解禁・伝播・追加研究・科学勝利・長距離攻撃・航海・内政・技術 VP の TS コア。
// 根拠: formal/f5_tech_ranged.qnt（f5_rules・f5_machine）、docs/handoffs/tasks/M4b-T02b-core-resolver-engine.md。
// 盤面は formal の BOARD_2X6_F5 と同じ 2×6 odd-r:
//   行0:  0A首都(資源)  1A(丘)  2山  3遺跡  4森  5海
//   行1:     6海  7森  8遺跡  9山  10B(丘)  11B首都(資源)
// 山越し距離2: 1↔3（間は山2だけ）、10↔8（間は山9だけ）。
import { describe, expect, it } from "vitest"
import {
  additionalResearch,
  applyCommand,
  attackUnit,
  buildFacility,
  createInitialState,
  endPlayerTurn,
  getAvailableAttacks,
  getAvailableMoves,
  getAvailableRangedTargets,
  rangedAttackUnit,
  stepUnit,
  unlockTech,
  validateAdditionalResearch,
  validateRangedAttack,
  validateUnlockTech,
} from "../../src/core/engine.ts"
import type { CommandResult, EngineState } from "../../src/core/engine.ts"
import { stableScienceOf, stableTreasuryOf } from "../../src/core/economy.ts"
import { eventsOfKind } from "../../src/core/events.ts"
import type { GameEvent } from "../../src/core/events.ts"
import { buildHexGrid } from "../../src/core/map-graph.ts"
import type { BoardPreset } from "../../src/core/map-graph.ts"
import { rollPercent } from "../../src/core/rng.ts"
import { DEFAULT_RULE_CONFIG, M3_RULE_CONFIG, M4A_RULE_CONFIG, M4B_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import { recomputeAllSupply } from "../../src/core/supply.ts"
import type { FacilityType, PlayerId, TechId, TileId, TileState, TurnUnit, UnitId } from "../../src/core/types.ts"
import { canEnterSea, hasTech } from "../../src/core/validation.ts"
import { computeVpBreakdown } from "../../src/core/victory.ts"

const BOARD_2X6_F5: BoardPreset = {
  boardId: "grid2x4_hex",
  label: "試験用 2×6（formal BOARD_2X6_F5）",
  graph: buildHexGrid({
    rows: 2,
    cols: 6,
    terrain: ["Land", "Land", "Mountain", "Land", "Land", "Sea", "Sea", "Land", "Land", "Mountain", "Land", "Land"],
    landFeatures: ["Resource", "Hill", "Plain", "Ruins", "Forest", "Plain", "Plain", "Forest", "Ruins", "Plain", "Hill", "Resource"],
    offset: "odd-r",
  }),
  capitals: { A: 0, B: 11 },
  initialOwners: new Map(
    Array.from({ length: 12 }, (_, id): [TileId, PlayerId | null] => [id, id <= 1 ? "A" : id >= 10 ? "B" : null]),
  ),
  initialUnits: { A0: 0, A1: 1, B0: 11, B1: 10 },
  mirrorMap: null,
}

const init = (overrides: Partial<RuleConfig> = {}): EngineState =>
  createInitialState("grid2x4_hex", createRuleConfig({ ...M4B_RULE_CONFIG, ...overrides }), BOARD_2X6_F5)
const initM4a = (overrides: Partial<RuleConfig> = {}): EngineState => init({ ...M4A_RULE_CONFIG, ...overrides })

interface UnitPatch {
  readonly pos?: TileId
  readonly hp?: number
  readonly stationedAtTurnStart?: TileId
  readonly newlyRecruited?: boolean
}
interface Patch {
  readonly owners?: Readonly<Record<TileId, PlayerId | null>>
  readonly facilities?: Readonly<Record<TileId, readonly FacilityType[]>>
  readonly units?: Readonly<Record<UnitId, UnitPatch>>
  readonly treasury?: Partial<Record<PlayerId, number>>
  readonly science?: Partial<Record<PlayerId, number>>
  readonly techs?: Partial<Record<PlayerId, readonly TechId[]>>
  readonly techFirstUnlockedTurn?: Partial<Record<TechId, number | null>>
  readonly remainingSlots?: number
  readonly turn?: number
  readonly activePlayer?: PlayerId
}

/** 書き換えた状態（凍結しない）。手番中の部隊は手番開始の形にそろえ、補給接続は再計算する。 */
function craft(base: EngineState, patch: Patch): EngineState {
  const active = patch.activePlayer ?? base.activePlayer
  const tiles: Record<TileId, TileState> = {}
  for (const tile of Object.values(base.tiles)) {
    const owner = patch.owners !== undefined && Object.hasOwn(patch.owners, tile.id) ? patch.owners[tile.id] : tile.owner
    tiles[tile.id] = { ...tile, owner: owner ?? null, facilities: patch.facilities?.[tile.id] ?? tile.facilities }
  }
  const units: Record<UnitId, TurnUnit> = {}
  for (const [id, prev] of Object.entries(base.units)) {
    const p = patch.units?.[id] ?? {}
    const pos = p.pos ?? prev.pos
    const hp = p.hp ?? prev.hp
    const mine = prev.owner === active && hp > 0
    units[id] = {
      ...prev,
      pos: hp > 0 ? pos : -1,
      hp,
      mp: mine && p.newlyRecruited !== true ? base.config.moveLimit : 0,
      actedThisTurn: p.newlyRecruited === true,
      hasMovedThisTurn: false,
      visitedThisTurn: mine ? [pos] : [],
      stationedAtTurnStart: p.stationedAtTurnStart ?? (hp > 0 ? pos : -1),
      newlyRecruited: p.newlyRecruited ?? false,
    }
  }
  return {
    ...base,
    turn: patch.turn ?? base.turn,
    activePlayer: active,
    tiles,
    units,
    treasury: { ...base.treasury, ...patch.treasury },
    science: { ...base.science, ...patch.science },
    techs: { ...base.techs, ...patch.techs },
    techFirstUnlockedTurn: { ...base.techFirstUnlockedTurn, ...patch.techFirstUnlockedTurn },
    remainingSlots: patch.remainingSlots ?? base.remainingSlots,
    connectedTiles: recomputeAllSupply(base.board.graph, tiles, units, base.board.capitals),
  }
}

function ok(result: CommandResult): { state: EngineState; events: readonly GameEvent[] } {
  if (!result.ok) throw new Error(`拒否された: ${result.reason} ${result.detail ?? ""}`)
  return result
}

function rejected(result: CommandResult): string {
  if (result.ok) throw new Error("受理されてしまった")
  expect(result.events).toEqual([])
  return result.reason
}

const withCombat = (patch: Patch = {}): EngineState => craft(init(), { techs: { A: ["Combat"] }, ...patch })

describe("M4b 既定値と M4a・M3 互換", () => {
  it("M4B_RULE_CONFIG は M4b の規定値を持つ", () => {
    expect(M4B_RULE_CONFIG).toMatchObject({
      techEnabled: true,
      defenseRequiresCombatTech: true,
      rangedRequiresCombatTech: true,
      combatTechCost: 6,
      navigationTechCost: 6,
      domesticTechCost: 6,
      medievalTechCost: 10,
      medievalRequiredTechs: 2,
      techSpreadDelayTurns: 2,
      domesticFacilityBonus: 1,
      additionalResearchCost: 4,
      additionalResearchSuccessScience: 4,
      additionalResearchFumbleScience: 2,
      researchFumbleRatePercent: 15,
      rangedAttackPower: 2,
      rangedCounterPower: 2,
      vpPerTech: 5,
    })
  })

  it("M4A_RULE_CONFIG と M3_RULE_CONFIG は M4b の切替をすべて無効のまま保つ", () => {
    for (const config of [M4A_RULE_CONFIG, M3_RULE_CONFIG]) {
      expect(config).toMatchObject({
        techEnabled: false,
        defenseRequiresCombatTech: false,
        rangedRequiresCombatTech: false,
        domesticFacilityBonus: 0,
        researchFumbleRatePercent: 0,
        vpPerTech: 0,
      })
    }
  })

  it("M4b 以外のキーは M4B と M4A で同値（M5a で DEFAULT は霧ありになったため M4B_RULE_CONFIG で固定する）", () => {
    const m4bKeys = new Set([
      "techEnabled",
      "defenseRequiresCombatTech",
      "rangedRequiresCombatTech",
      "domesticFacilityBonus",
      "researchFumbleRatePercent",
      "vpPerTech",
    ])
    for (const key of Object.keys(M4A_RULE_CONFIG) as (keyof RuleConfig)[]) {
      if (!m4bKeys.has(key)) expect(M4B_RULE_CONFIG[key]).toEqual(M4A_RULE_CONFIG[key])
    }
  })
})

describe("技術状態の初期化と凍結", () => {
  it("初期状態は両勢力とも技術なし・世界初解禁ターンは全技術 null", () => {
    const s = init()
    expect(s.techs).toEqual({ A: [], B: [] })
    expect(s.techFirstUnlockedTurn).toEqual({ Combat: null, Navigation: null, Domestic: null, Medieval: null })
  })

  it("techs の表・配列と techFirstUnlockedTurn を凍結する", () => {
    const s = ok(unlockTech(craft(init(), { science: { A: 6 } }), "Combat")).state
    expect(Object.isFrozen(s.techs)).toBe(true)
    expect(Object.isFrozen(s.techs.A)).toBe(true)
    expect(Object.isFrozen(s.techs.B)).toBe(true)
    expect(Object.isFrozen(s.techFirstUnlockedTurn)).toBe(true)
  })

  it("hasTech と canEnterSea（seaPassable は技術を足さない）", () => {
    const s = craft(init(), { techs: { A: ["Navigation"] } })
    expect(hasTech(s, "A", "Navigation")).toBe(true)
    expect(hasTech(s, "B", "Navigation")).toBe(false)
    expect(canEnterSea(s, "A")).toBe(true)
    expect(canEnterSea(s, "B")).toBe(false)
    const sea = init({ seaPassable: true })
    expect(canEnterSea(sea, "A")).toBe(true)
    expect(hasTech(sea, "A", "Navigation")).toBe(false)
    expect(sea.techs.A).toEqual([])
  })
})

describe("技術の解禁（UnlockTech）", () => {
  it("科学を消費し、行動枠は使わず、TechUnlocked と世界初解禁ターンを記録する", () => {
    const s0 = craft(init(), { science: { A: 7 } })
    const { state, events } = ok(unlockTech(s0, "Navigation"))
    expect(state.science.A).toBe(1)
    expect(state.remainingSlots).toBe(s0.remainingSlots)
    expect(state.techs.A).toEqual(["Navigation"])
    expect(state.techFirstUnlockedTurn.Navigation).toBe(1)
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      kind: "TechUnlocked",
      player: "A",
      tech: "Navigation",
      cost: 6,
      newScience: 1,
      capitalDefenseGranted: false,
      turn: 1,
      seq: s0.nextSeq,
    })
    expect(state.nextSeq).toBe(s0.nextSeq + 1)
  })

  it("行動枠が0でも解禁できる", () => {
    const s0 = craft(init(), { science: { A: 6 }, remainingSlots: 0 })
    expect(ok(unlockTech(s0, "Domestic")).state.remainingSlots).toBe(0)
  })

  it("取得技術は TECH_IDS の順に正規化する", () => {
    let s = craft(init(), { science: { A: 18 } })
    s = ok(unlockTech(s, "Domestic")).state
    s = ok(unlockTech(s, "Combat")).state
    s = ok(unlockTech(s, "Navigation")).state
    expect(s.techs.A).toEqual(["Combat", "Navigation", "Domestic"])
  })

  it("後から解禁した勢力は世界初解禁ターンを上書きしない", () => {
    const s0 = craft(init(), {
      activePlayer: "B",
      turn: 3,
      science: { B: 6 },
      techs: { A: ["Combat"] },
      techFirstUnlockedTurn: { Combat: 1 },
    })
    const s = ok(unlockTech(s0, "Combat")).state
    expect(s.techFirstUnlockedTurn.Combat).toBe(1)
    expect(s.techs.B).toEqual(["Combat"])
  })

  it("戦闘技術は自領で防衛施設のない首都に防衛施設を自動付与する（費用0）", () => {
    const s0 = craft(init(), { science: { A: 6 } })
    const { state, events } = ok(unlockTech(s0, "Combat"))
    expect(state.tiles[0].facilities).toEqual(["Defense"])
    expect(state.treasury.A).toBe(s0.treasury.A)
    expect(events[0]).toMatchObject({ kind: "TechUnlocked", tech: "Combat", capitalDefenseGranted: true })
  })

  it("自動防衛は施設の定義順を保つ", () => {
    const s0 = craft(init(), { science: { A: 6 }, facilities: { 0: ["Economic", "Science"] } })
    expect(ok(unlockTech(s0, "Combat")).state.tiles[0].facilities).toEqual(["Economic", "Science", "Defense"])
  })

  it("首都が敵領、または防衛施設が設置済みなら自動付与しない", () => {
    const enemy = ok(unlockTech(craft(init(), { science: { A: 6 }, owners: { 0: "B" } }), "Combat"))
    expect(enemy.state.tiles[0].facilities).toEqual([])
    expect(enemy.events[0]).toMatchObject({ capitalDefenseGranted: false })
    const built = ok(unlockTech(craft(init(), { science: { A: 6 }, facilities: { 0: ["Defense"] } }), "Combat"))
    expect(built.state.tiles[0].facilities).toEqual(["Defense"])
    expect(built.events[0]).toMatchObject({ capitalDefenseGranted: false })
  })

  it("拒否: TechDisabled・TechAlreadyUnlocked・InsufficientScience・TechPrerequisiteNotMet", () => {
    expect(rejected(unlockTech(craft(initM4a(), { science: { A: 99 } }), "Combat"))).toBe("TechDisabled")
    expect(rejected(unlockTech(craft(init(), { science: { A: 99 }, techs: { A: ["Combat"] } }), "Combat"))).toBe(
      "TechAlreadyUnlocked",
    )
    expect(rejected(unlockTech(craft(init(), { science: { A: 5 } }), "Combat"))).toBe("InsufficientScience")
    expect(rejected(unlockTech(craft(init(), { science: { A: 99 }, techs: { A: ["Combat"] } }), "Medieval"))).toBe(
      "TechPrerequisiteNotMet",
    )
    // 前提未達は科学不足より先に判定する。
    expect(rejected(unlockTech(craft(init(), { science: { A: 0 } }), "Medieval"))).toBe("TechPrerequisiteNotMet")
    expect(validateUnlockTech(craft(init(), { science: { A: 6 } }), "Combat")).toEqual({ ok: true })
  })

  it("medievalRequiredTechs = 0 なら先行技術なしで中世を解禁できる", () => {
    const s0 = craft(init({ medievalRequiredTechs: 0 }), { science: { A: 10 } })
    expect(ok(unlockTech(s0, "Medieval")).state.victoryReason).toBe("ScienceVictory")
  })
})

describe("中世技術による科学勝利", () => {
  const ready = (): EngineState =>
    craft(init(), { science: { A: 12 }, techs: { A: ["Combat", "Domestic"] }, techFirstUnlockedTurn: { Combat: 1, Domestic: 1 } })

  it("解禁と同時に ScienceVictory で決着し、TechUnlocked → GameEnded の順に発行する（PlayerTurnEnded なし）", () => {
    const s0 = ready()
    const { state, events } = ok(unlockTech(s0, "Medieval"))
    expect(events.map((e) => e.kind)).toEqual(["TechUnlocked", "GameEnded"])
    expect(state).toMatchObject({
      status: "Finished",
      phase: "GameOver",
      winner: "WinnerA",
      victoryReason: "ScienceVictory",
      remainingSlots: 0,
      maxSlotsThisTurn: 0,
      turn: s0.turn,
      activePlayer: "A",
    })
    expect(state.science.A).toBe(2)
    expect(state.techs.A).toEqual(["Combat", "Domestic", "Medieval"])
    expect(state.techFirstUnlockedTurn.Medieval).toBe(1)
    for (const unit of Object.values(state.units)) {
      expect(unit.mp).toBe(0)
      expect(unit.actedThisTurn).toBe(false)
      expect(unit.visitedThisTurn).toEqual([])
    }
  })

  it("決着時の VP 内訳は中世を含む取得技術数 × vpPerTech を持ち、GameEnded と一致する", () => {
    const { state, events } = ok(unlockTech(ready(), "Medieval"))
    expect(state.vpBreakdown?.A.techs).toBe(15)
    expect(state.vpBreakdown?.B.techs).toBe(0)
    const expected = computeVpBreakdown(state.tiles, state.connectedTiles, state.treasury, state.defeatedEnemyCount, state.config, {
      science: state.science,
      exploredRuinsCount: state.exploredRuinsCount,
      techs: state.techs,
    })
    expect(state.vpBreakdown).toEqual(expected)
    const ended = eventsOfKind(events, "GameEnded")[0]
    expect(ended).toMatchObject({ winner: "WinnerA", victoryReason: "ScienceVictory" })
    expect(ended.vpBreakdown).toEqual(expected)
  })

  it("B が解禁すれば WinnerB", () => {
    const s0 = craft(init(), { activePlayer: "B", science: { B: 10 }, techs: { B: ["Navigation", "Domestic"] } })
    expect(ok(unlockTech(s0, "Medieval")).state.winner).toBe("WinnerB")
  })

  it("決着後は一切の操作を GameFinished で拒否する", () => {
    const done = ok(unlockTech(ready(), "Medieval")).state
    expect(rejected(endPlayerTurn(done))).toBe("GameFinished")
    expect(rejected(unlockTech(done, "Navigation"))).toBe("GameFinished")
    expect(rejected(additionalResearch(done))).toBe("GameFinished")
    expect(rejected(rangedAttackUnit(done, "A1", 3))).toBe("GameFinished")
  })
})

describe("追加研究（AdditionalResearch）", () => {
  it("行動枠1と資金4を使い、通常は科学 +4 を得て PRNG を1回進める", () => {
    const s0 = craft(init({ researchFumbleRatePercent: 0 }), { treasury: { A: 5 }, science: { A: 1 } })
    const { state, events } = ok(additionalResearch(s0))
    expect(state.remainingSlots).toBe(s0.remainingSlots - 1)
    expect(state.maxSlotsThisTurn).toBe(s0.maxSlotsThisTurn)
    expect(state.treasury.A).toBe(1)
    expect(state.science.A).toBe(5)
    expect(state.rngState).toBe(rollPercent(s0.rngState, 0).nextState)
    expect(events).toEqual([
      expect.objectContaining({
        kind: "AdditionalResearchCompleted",
        player: "A",
        cost: 4,
        scienceGained: 4,
        isFumble: false,
        newTreasury: 1,
        newScience: 5,
      }),
    ])
  })

  it("ファンブルなら科学 +2", () => {
    const s0 = craft(init({ researchFumbleRatePercent: 100 }), { treasury: { A: 4 } })
    const { state, events } = ok(additionalResearch(s0))
    expect(state.science.A).toBe(2)
    expect(events[0]).toMatchObject({ isFumble: true, scienceGained: 2 })
  })

  it("既定 15% のファンブル判定は rngState の rollPercent と一致する", () => {
    let s = craft(init(), { treasury: { A: 40 }, remainingSlots: 3 })
    for (let i = 0; i < 3; i += 1) {
      const roll = rollPercent(s.rngState, 15)
      const { state, events } = ok(additionalResearch(s))
      expect(events[0]).toMatchObject({ isFumble: roll.hit })
      expect(state.rngState).toBe(roll.nextState)
      s = state
    }
  })

  it("拒否: TechDisabled・NoActionSlot・InsufficientTreasury", () => {
    expect(rejected(additionalResearch(craft(initM4a(), { treasury: { A: 10 } })))).toBe("TechDisabled")
    expect(rejected(additionalResearch(craft(init(), { treasury: { A: 10 }, remainingSlots: 0 })))).toBe("NoActionSlot")
    expect(rejected(additionalResearch(craft(init(), { treasury: { A: 3 } })))).toBe("InsufficientTreasury")
    expect(validateAdditionalResearch(craft(init(), { treasury: { A: 4 } }))).toEqual({ ok: true })
  })
})

describe("防衛施設の建設と戦闘技術", () => {
  it("戦闘技術なしの防衛施設は DefenseTechRequired（資金不足より先）", () => {
    expect(rejected(buildFacility(craft(init(), { treasury: { A: 6 } }), "A1", "Defense"))).toBe("DefenseTechRequired")
    expect(rejected(buildFacility(craft(init(), { treasury: { A: 0 } }), "A1", "Defense"))).toBe("DefenseTechRequired")
  })

  it("建設済みの判定は DefenseTechRequired より先", () => {
    expect(rejected(buildFacility(craft(init(), { treasury: { A: 6 }, facilities: { 1: ["Defense"] } }), "A1", "Defense"))).toBe(
      "FacilityAlreadyBuilt",
    )
  })

  it("戦闘技術があれば建てられ、経済・科学施設は技術なしで建てられる", () => {
    expect(ok(buildFacility(withCombat({ treasury: { A: 6 } }), "A1", "Defense")).state.tiles[1].facilities).toEqual(["Defense"])
    expect(ok(buildFacility(craft(init(), { treasury: { A: 6 } }), "A1", "Economic")).state.tiles[1].facilities).toEqual([
      "Economic",
    ])
  })

  it("defenseRequiresCombatTech = false（M4a 互換）なら技術なしで建てられる", () => {
    expect(ok(buildFacility(craft(initM4a(), { treasury: { A: 6 } }), "A1", "Defense")).state.tiles[1].facilities).toEqual([
      "Defense",
    ])
  })
})

describe("長距離攻撃（RangedAttack）", () => {
  // A1 は丘1に手番開始から滞在。B0 を遺跡3（山越し距離2）へ置く。
  const shot = (patch: Patch = {}): EngineState => withCombat({ units: { B0: { pos: 3 } }, ...patch })

  it("山越しの距離2: 先制 = 2 ＋ 丘1 = 3、反撃なし、PRNG は進めない", () => {
    const s0 = shot()
    const { state, events } = ok(rangedAttackUnit(s0, "A1", 3))
    expect(state.units.B0.hp).toBe(1)
    expect(state.units.A1).toMatchObject({ pos: 1, hp: 4, mp: 0, actedThisTurn: true, hasMovedThisTurn: false, visitedThisTurn: [1] })
    expect(state.remainingSlots).toBe(s0.remainingSlots - 1)
    expect(state.rngState).toBe(s0.rngState)
    expect(state.tiles[3].traffic).toBe(0)
    expect(events).toEqual([
      expect.objectContaining({
        kind: "RangedCombatResolved",
        attackerId: "A1",
        defenderId: "B0",
        fromTile: 1,
        targetTile: 3,
        attackerDamageDealt: 3,
        defenderCounterDamage: 0,
        attackerDied: false,
        defenderDied: false,
        hillBonus: 1,
        forestReduction: 0,
        defenseReduction: 0,
        attackerForestReduction: 0,
        attackerDefenseReduction: 0,
      }),
    ])
  })

  it("丘は手番開始から滞在しているときだけ +1", () => {
    const s0 = shot({ units: { B0: { pos: 3 }, A1: { stationedAtTurnStart: 0 } } })
    expect(ok(rangedAttackUnit(s0, "A1", 3)).state.units.B0.hp).toBe(2)
  })

  it("撃破しても進入せず、撃破数を数え、UnitDefeated の原因は RangedFirstStrike", () => {
    const s0 = shot({ units: { B0: { pos: 3, hp: 3 } } })
    const { state, events } = ok(rangedAttackUnit(s0, "A1", 3))
    expect(state.units.B0).toMatchObject({ pos: -1, hp: 0 })
    expect(state.units.A1.pos).toBe(1)
    expect(state.tiles[3].traffic).toBe(0)
    expect(state.defeatedEnemyCount).toEqual({ A: 1, B: 0 })
    expect(events.map((e) => e.kind)).toEqual(["RangedCombatResolved", "UnitDefeated"])
    expect(events[1]).toMatchObject({ unitId: "B0", owner: "B", atTile: 3, cause: "RangedFirstStrike" })
    expect(events[0]).toMatchObject({ defenderDied: true, defenderCounterDamage: 0 })
  })

  it("目標マスの防衛施設: 先制 −1、生き残れば長距離反撃 2", () => {
    const s0 = shot({ facilities: { 3: ["Defense"] } })
    const { state, events } = ok(rangedAttackUnit(s0, "A1", 3))
    expect(state.units.B0.hp).toBe(2)
    expect(state.units.A1.hp).toBe(2)
    expect(events[0]).toMatchObject({ attackerDamageDealt: 2, defenseReduction: 1, defenderCounterDamage: 2 })
  })

  it("長距離反撃で攻撃側が倒れれば消滅し、防衛側の撃破数・原因 RangedCounter", () => {
    const s0 = shot({ facilities: { 3: ["Defense"] }, units: { B0: { pos: 3 }, A1: { hp: 2 } } })
    const { state, events } = ok(rangedAttackUnit(s0, "A1", 3))
    expect(state.units.A1).toMatchObject({ pos: -1, hp: 0, mp: 0 })
    expect(state.defeatedEnemyCount).toEqual({ A: 0, B: 1 })
    expect(events.map((e) => e.kind)).toEqual(["RangedCombatResolved", "UnitDefeated"])
    expect(events[1]).toMatchObject({ unitId: "A1", owner: "A", atTile: 1, cause: "RangedCounter" })
    expect(events[0]).toMatchObject({ attackerDied: true })
  })

  it("撃破すれば防衛施設があっても反撃しない", () => {
    const s0 = shot({ facilities: { 3: ["Defense"] }, units: { B0: { pos: 3, hp: 2 } } })
    const { state, events } = ok(rangedAttackUnit(s0, "A1", 3))
    expect(state.units.A1.hp).toBe(4)
    expect(events[0]).toMatchObject({ defenderDied: true, defenderCounterDamage: 0 })
  })

  it("反撃は攻撃側の森・防衛施設で減り、最低1", () => {
    // A1 を森7（距離2で 3 を狙える）へ。7 に防衛施設も置く: 反撃 max(1, 2 − 1 − 1) = 1。
    const s0 = shot({ owners: { 7: "A" }, facilities: { 3: ["Defense"], 7: ["Defense"] }, units: { B0: { pos: 3 }, A1: { pos: 7 } } })
    const { state, events } = ok(rangedAttackUnit(s0, "A1", 3))
    expect(state.units.A1.hp).toBe(3)
    expect(events[0]).toMatchObject({
      attackerDamageDealt: 1,
      hillBonus: 0,
      defenderCounterDamage: 1,
      attackerForestReduction: 1,
      attackerDefenseReduction: 1,
    })
  })

  it("目標の森と防衛施設で先制は減るが最低1", () => {
    // A1 を遺跡8、B0 を森4（距離2）へ。先制 max(1, 2 − 1 − 1) = 1。
    const s0 = shot({ facilities: { 4: ["Defense"] }, units: { B0: { pos: 4 }, A1: { pos: 8 } } })
    const { events } = ok(rangedAttackUnit(s0, "A1", 4))
    expect(events[0]).toMatchObject({ attackerDamageDealt: 1, forestReduction: 1, defenseReduction: 1 })
  })

  it("撃破で補給線の遮断が解ける（補給を再計算する）", () => {
    // A の自領 7 に B0（HP1）がいて A の補給を遮る。A0（首都0）から森7は距離… 0 と 7 は距離2（間は 1・6）。
    const s0 = withCombat({ owners: { 7: "A" }, units: { B0: { pos: 7, hp: 1 } } })
    expect(s0.connectedTiles.A).not.toContain(7)
    const { state } = ok(rangedAttackUnit(s0, "A0", 7))
    expect(state.connectedTiles.A).toContain(7)
  })

  it("航海技術なしでも、距離2の海にいる敵を撃てる（進入しない）", () => {
    const s0 = withCombat({ techs: { A: ["Combat"], B: ["Navigation"] }, units: { B0: { pos: 6 }, A1: { pos: 8 } } })
    const { state } = ok(rangedAttackUnit(s0, "A1", 6))
    expect(state.units.B0.hp).toBe(2)
    expect(state.units.A1.pos).toBe(8)
  })

  it("拒否の理由と順序", () => {
    expect(rejected(rangedAttackUnit(shot(), "B0", 1))).toBe("NotOwnUnit")
    expect(rejected(rangedAttackUnit(shot(), "Z9", 3))).toBe("NotOwnUnit")
    expect(rejected(rangedAttackUnit(shot({ units: { B0: { pos: 3 }, A1: { hp: 0 } } }), "A1", 3))).toBe("UnitDefeated")
    expect(rejected(rangedAttackUnit(shot({ units: { B0: { pos: 3 }, A1: { newlyRecruited: true } } }), "A1", 3))).toBe(
      "NewlyRecruited",
    )
    expect(rejected(rangedAttackUnit(shot({ remainingSlots: 0 }), "A1", 3))).toBe("NoActionSlot")
    expect(rejected(rangedAttackUnit(craft(init(), { units: { B0: { pos: 3 } } }), "A1", 3))).toBe("RangedTechRequired")
    expect(rejected(rangedAttackUnit(shot(), "A1", 99))).toBe("InvalidTileId")
    expect(rejected(rangedAttackUnit(shot({ units: { B0: { pos: 7 } } }), "A1", 7))).toBe("NotInRangedRange")
    expect(rejected(rangedAttackUnit(shot({ units: { B0: { pos: 4 } } }), "A1", 4))).toBe("NotInRangedRange")
    expect(rejected(rangedAttackUnit(shot({ units: { B0: { pos: 11 } } }), "A1", 8))).toBe("NoEnemyAtTarget")
    expect(rejected(rangedAttackUnit(shot({ units: { B0: { pos: 11 }, A0: { pos: 8 } } }), "A1", 8))).toBe("FriendlyOccupied")
  })

  it("移動・行動の後は MovedBeforeRangedAttack（技術不足より先）", () => {
    const moved = ok(stepUnit(shot(), "A1", 7)).state
    expect(rejected(rangedAttackUnit(moved, "A1", 3))).toBe("MovedBeforeRangedAttack")
    const fired = ok(rangedAttackUnit(shot(), "A1", 3)).state
    expect(rejected(rangedAttackUnit(fired, "A1", 3))).toBe("MovedBeforeRangedAttack")
    const movedNoTech = ok(stepUnit(craft(init(), { units: { B0: { pos: 3 } } }), "A1", 7)).state
    expect(rejected(rangedAttackUnit(movedNoTech, "A1", 3))).toBe("MovedBeforeRangedAttack")
  })

  it("rangedRequiresCombatTech = false（M4a 互換）なら技術なしで撃てる", () => {
    const s0 = craft(initM4a(), { units: { B0: { pos: 3 } } })
    expect(validateRangedAttack(s0, "A1", 3)).toEqual({ ok: true })
  })

  it("getAvailableRangedTargets は距離2の敵マスを昇順で返す", () => {
    const s0 = withCombat({ units: { B0: { pos: 3 }, B1: { pos: 8 }, A1: { pos: 7 } } })
    expect(getAvailableRangedTargets(s0, "A1")).toEqual([3])
    const s1 = withCombat({ units: { B0: { pos: 3 }, B1: { pos: 8 } } })
    // A0（0）からは 7 と 2 が距離2。A1（1）からは 3・8 が距離2。
    expect(getAvailableRangedTargets(s1, "A1")).toEqual([3, 8])
    expect(getAvailableRangedTargets(s1, "A0")).toEqual([])
    expect(getAvailableRangedTargets(craft(init(), { units: { B0: { pos: 3 } } }), "A1")).toEqual([])
  })
})

describe("航海技術と海マス", () => {
  it("航海技術なしでは海へ進めず、あれば進める。山は進めない", () => {
    expect(rejected(stepUnit(init(), "A1", 6))).toBe("ImpassableTerrain")
    const nav = craft(init(), { techs: { A: ["Navigation"] } })
    expect(ok(stepUnit(nav, "A1", 6)).state.units.A1.pos).toBe(6)
    expect(rejected(stepUnit(nav, "A1", 2))).toBe("ImpassableTerrain")
    expect(getAvailableMoves(init(), "A1")).toEqual([7])
    expect(getAvailableMoves(nav, "A1")).toEqual([6, 7])
  })

  it("seaPassable = true は技術なしで海へ進めるが、技術・VP は増やさない", () => {
    const s = ok(stepUnit(init({ seaPassable: true }), "A1", 6)).state
    expect(s.units.A1.pos).toBe(6)
    expect(s.techs).toEqual({ A: [], B: [] })
  })

  it("海の敵への近接攻撃は航海技術が要る（空の海・山は従来どおり NoEnemyAtTarget）", () => {
    const enemyAtSea = craft(init(), { techs: { B: ["Navigation"] }, units: { B0: { pos: 6 } } })
    expect(rejected(attackUnit(enemyAtSea, "A1", 6))).toBe("ImpassableTerrain")
    expect(getAvailableAttacks(enemyAtSea, "A1")).toEqual([])
    const both = craft(enemyAtSea, { techs: { A: ["Navigation"], B: ["Navigation"] } })
    expect(attackUnit(both, "A1", 6).ok).toBe(true)
    expect(getAvailableAttacks(both, "A1")).toEqual([6])
    expect(rejected(attackUnit(init(), "A1", 6))).toBe("NoEnemyAtTarget")
    expect(rejected(attackUnit(init(), "A1", 2))).toBe("NoEnemyAtTarget")
  })
})

describe("内政技術の安定生産", () => {
  it("経済施設・科学施設に domesticFacilityBonus を接続・飛び地とも加算する", () => {
    const tile: TileState = {
      id: 0,
      terrain: "Land",
      owner: "A",
      traffic: 0,
      hasRoad: false,
      harvestedThisTurn: false,
      feature: "Plain",
      ruinsExplored: false,
      facilities: ["Economic", "Science"],
    }
    const c = M4B_RULE_CONFIG
    expect(stableTreasuryOf(tile, true, c, true) - stableTreasuryOf(tile, true, c)).toBe(1)
    expect(stableTreasuryOf(tile, false, c, true) - stableTreasuryOf(tile, false, c, false)).toBe(1)
    expect(stableScienceOf(tile, true, false, c, true) - stableScienceOf(tile, true, false, c)).toBe(1)
    expect(stableScienceOf(tile, false, false, c, true) - stableScienceOf(tile, false, false, c, false)).toBe(1)
    const plain = { ...tile, facilities: [] }
    expect(stableTreasuryOf(plain, true, c, true)).toBe(stableTreasuryOf(plain, true, c))
    expect(stableScienceOf(plain, true, true, c, true)).toBe(stableScienceOf(plain, true, true, c))
  })

  it("手番末の安定生産で、内政技術のある勢力だけが加算を得る", () => {
    // 1 は接続（経済・科学）、3 は飛び地（経済）。
    const patch: Patch = { owners: { 3: "A" }, facilities: { 1: ["Economic", "Science"], 3: ["Economic"] } }
    const base = eventsOfKind(ok(endPlayerTurn(craft(init(), patch))).events, "StableProductionCollected")[0]
    const dom = eventsOfKind(ok(endPlayerTurn(craft(init(), { ...patch, techs: { A: ["Domestic"] } }))).events, "StableProductionCollected")[0]
    expect(dom.totalAmount - base.totalAmount).toBe(2)
    expect((dom.scienceAmount ?? 0) - (base.scienceAmount ?? 0)).toBe(1)
  })

  it("先着収入には加算しない（C-03）", () => {
    // 中立の森7に経済施設。A1 が 7 へ入って手番を終えると先着だけが入る。
    const s0 = craft(init(), { techs: { A: ["Domestic"] }, facilities: { 7: ["Economic"] } })
    const moved = ok(stepUnit(s0, "A1", 7)).state
    const first = eventsOfKind(ok(endPlayerTurn(moved)).events, "FirstArrivalIncomeGranted")
    expect(first).toEqual([expect.objectContaining({ tileId: 7, amount: 1 })])
  })

  it("M4a 互換（domesticFacilityBonus 0）では内政技術があっても加算しない", () => {
    const patch: Patch = { facilities: { 1: ["Economic"] } }
    const base = eventsOfKind(ok(endPlayerTurn(craft(initM4a(), patch))).events, "StableProductionCollected")[0]
    const dom = eventsOfKind(ok(endPlayerTurn(craft(initM4a(), { ...patch, techs: { A: ["Domestic"] } }))).events, "StableProductionCollected")[0]
    expect(dom.totalAmount).toBe(base.totalAmount)
  })
})

describe("技術 VP", () => {
  it("computeVpBreakdown は取得技術数 × vpPerTech を techs と total に入れる", () => {
    const s = init()
    const extras = { science: s.science, exploredRuinsCount: s.exploredRuinsCount, techs: { A: ["Combat", "Navigation"], B: [] } }
    const withTechs = computeVpBreakdown(s.tiles, s.connectedTiles, s.treasury, s.defeatedEnemyCount, s.config, extras as never)
    const without = computeVpBreakdown(s.tiles, s.connectedTiles, s.treasury, s.defeatedEnemyCount, s.config, {
      science: s.science,
      exploredRuinsCount: s.exploredRuinsCount,
    })
    expect(withTechs.A.techs).toBe(10)
    expect(withTechs.A.total - without.A.total).toBe(10)
    expect(withTechs.B.techs).toBe(0)
  })

  it("10T の正式 VP 決着に技術 VP が入る", () => {
    const s0 = craft(init({ maxTurns: 1 }), { activePlayer: "B", techs: { B: ["Combat", "Navigation", "Domestic"] } })
    const { state } = ok(endPlayerTurn(s0))
    expect(state.status).toBe("Finished")
    expect(state.vpBreakdown?.B.techs).toBe(15)
    expect(state.vpBreakdown?.A.techs).toBe(0)
  })
})

describe("技術伝播（TechSpread）", () => {
  const endTurns = (s: EngineState, n: number): { state: EngineState; events: GameEvent[] } => {
    let state = s
    const events: GameEvent[] = []
    for (let i = 0; i < n; i += 1) {
      const r = ok(endPlayerTurn(state))
      state = r.state
      events.push(...r.events)
    }
    return { state, events }
  }

  it("世界初解禁 T0 から2ターン後（turn >= T0 + 2）の手番開始で伝播し、首都に防衛施設を自動付与する", () => {
    const unlocked = ok(unlockTech(craft(init(), { science: { A: 6 } }), "Combat")).state
    // A1終 → B1、B1終 → A2、A2終 → B2、B2終 → A3、A3終 → B3（ここで伝播）。
    const before = endTurns(unlocked, 4)
    expect(before.state.techs.B).toEqual([])
    expect(eventsOfKind(before.events, "TechSpread")).toEqual([])
    const r = ok(endPlayerTurn(before.state))
    expect(r.state).toMatchObject({ turn: 3, activePlayer: "B" })
    expect(r.state.techs.B).toEqual(["Combat"])
    expect(r.state.tiles[11].facilities).toEqual(["Defense"])
    const kinds = r.events.map((e) => e.kind)
    expect(kinds.slice(-3)).toEqual(["PlayerTurnEnded", "TurnAdvanced", "TechSpread"])
    expect(r.events.at(-1)).toMatchObject({
      kind: "TechSpread",
      player: "B",
      tech: "Combat",
      firstUnlockedTurn: 1,
      capitalDefenseGranted: true,
      turn: 3,
    })
    expect(r.state.nextSeq).toBe((r.events.at(-1)?.seq ?? 0) + 1)
  })

  it("ターンが進む手番交代でも、伝播で付与した防衛施設は収穫済み解除で消えない（イベントの turn は終了した手番のターン）", () => {
    const s0 = craft(init(), { activePlayer: "B", science: { B: 6 } })
    const unlocked = ok(unlockTech(s0, "Combat")).state
    // B1終 → A2、A2終 → B2、B2終 → A3（ここで伝播）。
    const before = endTurns(unlocked, 2)
    expect(before.state.techs.A).toEqual([])
    const r = ok(endPlayerTurn(before.state))
    expect(r.state).toMatchObject({ turn: 3, activePlayer: "A" })
    expect(r.state.techs.A).toEqual(["Combat"])
    expect(r.state.tiles[0].facilities).toEqual(["Defense"])
    for (const tile of Object.values(r.state.tiles)) expect(tile.harvestedThisTurn).toBe(false)
    const advanced = eventsOfKind(r.events, "TurnAdvanced")[0]
    const spread = eventsOfKind(r.events, "TechSpread")[0]
    expect(advanced).toMatchObject({ nextTurn: 3, turn: 2 })
    expect(spread).toMatchObject({ player: "A", tech: "Combat", turn: 2, capitalDefenseGranted: true })
    expect(spread.seq).toBe(advanced.seq + 1)
  })

  it("複数の技術は SPREADABLE_TECHS 順に伝播し、取得済み・中世は伝播しない", () => {
    const s0 = craft(init(), {
      turn: 3,
      techs: { B: ["Combat", "Navigation", "Domestic", "Medieval"], A: ["Navigation"] },
      techFirstUnlockedTurn: { Combat: 1, Navigation: 1, Domestic: 1, Medieval: 1 },
      activePlayer: "B",
    })
    const r = ok(endPlayerTurn(s0))
    expect(eventsOfKind(r.events, "TechSpread").map((e) => e.tech)).toEqual(["Combat", "Domestic"])
    expect(r.state.techs.A).toEqual(["Combat", "Navigation", "Domestic"])
  })

  it("首都が敵領なら戦闘技術の伝播で防衛施設を付与しない", () => {
    const s0 = craft(init(), {
      turn: 3,
      activePlayer: "B",
      owners: { 0: null },
      techs: { B: ["Combat"] },
      techFirstUnlockedTurn: { Combat: 1 },
    })
    const r = ok(endPlayerTurn(s0))
    expect(eventsOfKind(r.events, "TechSpread")[0]).toMatchObject({ tech: "Combat", capitalDefenseGranted: false })
    expect(r.state.tiles[0].facilities).toEqual([])
  })

  it("techEnabled = false なら伝播しない", () => {
    const s0 = craft(initM4a(), { turn: 3, activePlayer: "B", techs: { B: ["Combat"] }, techFirstUnlockedTurn: { Combat: 1 } })
    const r = ok(endPlayerTurn(s0))
    expect(eventsOfKind(r.events, "TechSpread")).toEqual([])
    expect(r.state.techs.A).toEqual([])
  })
})

describe("applyCommand の振り分け", () => {
  it("RangedAttack・UnlockTech・AdditionalResearch を実体へ接続する", () => {
    expect(applyCommand(withCombat({ units: { B0: { pos: 3 } } }), { kind: "RangedAttack", unitId: "A1", targetTile: 3 }).ok).toBe(true)
    expect(applyCommand(craft(init(), { science: { A: 6 } }), { kind: "UnlockTech", tech: "Domestic" }).ok).toBe(true)
    expect(applyCommand(craft(init(), { treasury: { A: 4 } }), { kind: "AdditionalResearch" }).ok).toBe(true)
  })
})
