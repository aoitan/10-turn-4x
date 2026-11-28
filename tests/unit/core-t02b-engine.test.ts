// T02b: 逐次ターンの状態機械（resolver.ts / engine.ts）。formal/f1_turn_movement.qnt の
// stepMoveWith / meleeAttackWith / EndPlayerTurn と同じ遷移になることを局面ごとに確かめる。
// 盤面は grid2x4_hex（行0: 0海 1陸 2A 3A首都 / 行1: 4B首都 5B 6陸 7海、A0:3 A1:2 B0:4 B1:5）。
import { describe, expect, it } from "vitest"
import {
  applyCommand,
  assertPlaying,
  attackUnit,
  createInitialState,
  endPlayerTurn,
  stepUnit,
} from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { eventsOfKind } from "../../src/core/events.ts"

import { GameFinishedError } from "../../src/core/victory.ts"
import { ok, withRemoved, withTile, withUnit } from "./helpers/t02b-state.ts"
import { createM3RuleConfig } from "./helpers/m3-config.ts"

const initial = (overrides = {}) => createInitialState("grid2x4_hex", createM3RuleConfig(overrides))

describe("createInitialState", () => {
  it("formal initWith と同じ初期状態（A の部隊だけ手番開始済み）", () => {
    const s = initial()
    expect(s).toMatchObject({
      boardId: "grid2x4_hex",
      turn: 1,
      activePlayer: "A",
      phase: "PlayerTurn",
      remainingSlots: 2,
      status: "Playing",
      winner: "NoWinner",
      victoryReason: "None",
      nextSeq: 0,
    })
    expect(s.units.A0).toEqual({
      id: "A0", owner: "A", pos: 3, hp: 4, mp: 2, actedThisTurn: false, hasMovedThisTurn: false,
      visitedThisTurn: [3], stationedAtTurnStart: 3, newlyRecruited: false,
    })
    expect(s.units.B1).toEqual({
      id: "B1", owner: "B", pos: 5, hp: 4, mp: 0, actedThisTurn: false, hasMovedThisTurn: false,
      visitedThisTurn: [], stationedAtTurnStart: 5, newlyRecruited: false,
    })
    expect(s.tiles[3]).toEqual({ id: 3, terrain: "Land", owner: "A", traffic: 0, hasRoad: false, harvestedThisTurn: false, feature: "Plain", ruinsExplored: false, facilities: [] })
    expect(s.tiles[0]).toEqual({ id: 0, terrain: "Sea", owner: null, traffic: 0, hasRoad: false, harvestedThisTurn: false, feature: "Plain", ruinsExplored: false, facilities: [] })
    expect(Object.isFrozen(s)).toBe(true)
    expect(Object.isFrozen(s.units.A0)).toBe(true)
  })
  it("RuleConfig の initialHp・slotsPerTurn・moveLimit を使う", () => {
    const s = initial({ initialHp: 6, slotsPerTurn: 3, moveLimit: 1 })
    expect(s.units.A0.hp).toBe(6)
    expect(s.units.A0.mp).toBe(1)
    expect(s.remainingSlots).toBe(3)
  })
})

describe("stepUnit", () => {
  it("1歩: 位置・移動力・行動枠・訪問・通行回数を更新し、領有は変えない（V3-05）", () => {
    const before = initial()
    const r = stepUnit(before, "A0", 6)
    expect(r.ok).toBe(true)
    const s = ok(r)
    expect(s.units.A0).toMatchObject({
      pos: 6, mp: 1, actedThisTurn: true, hasMovedThisTurn: true, visitedThisTurn: [3, 6], stationedAtTurnStart: 3,
    })
    expect(s.remainingSlots).toBe(1)
    expect(s.tiles[6]).toMatchObject({ owner: null, traffic: 1, hasRoad: false })
    expect(s.tiles[3].traffic).toBe(0)
    expect(r.events).toEqual([
      { kind: "UnitStepped", seq: 0, turn: 1, unitId: "A0", owner: "A", from: 3, to: 6, newTraffic: 1 },
    ])
    expect(s.nextSeq).toBe(1)
    // 入力の状態は変わらない
    expect(before.units.A0.pos).toBe(3)
    expect(before.tiles[6].traffic).toBe(0)
  })
  it("V3-Q1: 2歩目は行動枠を消費しない", () => {
    let s = ok(stepUnit(initial(), "A1", 1))
    s = ok(stepUnit(s, "A0", 2))
    expect(s.remainingSlots).toBe(0)
    s = ok(stepUnit(s, "A0", 6))
    expect(s.remainingSlots).toBe(0)
    expect(s.units.A0).toMatchObject({ pos: 6, mp: 0, visitedThisTurn: [3, 2, 6] })
  })
  it("通行回数が roadThreshold に達すると道路になり RoadBuilt を出す", () => {
    const r = stepUnit(initial({ roadThreshold: 1 }), "A0", 6)
    expect(r.state.tiles[6].hasRoad).toBe(true)
    expect(r.events.map((e) => e.kind)).toEqual(["UnitStepped", "RoadBuilt"])
    expect(r.events[1]).toEqual({ kind: "RoadBuilt", seq: 1, turn: 1, tileId: 6, newTraffic: 1 })
  })
  it("拒否された操作は状態を変えず理由を返す", () => {
    const s = initial()
    const r = stepUnit(s, "A0", 7)
    expect(r).toMatchObject({ ok: false, reason: "ImpassableTerrain", events: [] })
    expect(r.state).toBe(s)
  })
})

describe("attackUnit", () => {
  it("防衛側が生き残れば反撃を受け、攻撃側は元のマスに残り移動力0（#2）", () => {
    const r = attackUnit(initial(), "A1", 5)
    const s = ok(r)
    expect(s.units.B1.hp).toBe(2)
    expect(s.units.A1).toMatchObject({ hp: 2, pos: 2, mp: 0, actedThisTurn: true, hasMovedThisTurn: false })
    expect(s.tiles[5]).toMatchObject({ owner: "B", traffic: 0 })
    expect(s.remainingSlots).toBe(1)
    expect(r.events).toEqual([
      {
        kind: "MeleeCombatResolved", seq: 0, turn: 1, attackerId: "A1", defenderId: "B1", targetTile: 5,
        attackerDamageDealt: 2, defenderCounterDamage: 2, attackerDied: false, defenderDied: false, attackerEntered: false,
        isCritical: false, hillBonus: 0, forestReduction: 0, defenseReduction: 0,
      },
    ])
  })
  it("V3-Q2: 1歩後の攻撃が不発なら1歩目のマスに残る。1歩目の通行+1、相手マス+0", () => {
    let s = ok(stepUnit(initial(), "A0", 6))
    s = ok(attackUnit(s, "A0", 5))
    expect(s.units.A0).toMatchObject({ pos: 6, mp: 0, hp: 2 })
    expect(s.tiles[6].traffic).toBe(1)
    expect(s.tiles[5].traffic).toBe(0)
    expect(s.remainingSlots).toBe(1)
  })
  it("撃破すると攻撃先へ進入する。進入は通行+1・訪問追記・hasMoved、領有は変えない（V3-05・V3-09）", () => {
    let s = ok(attackUnit(initial(), "A1", 5))
    s = ok(stepUnit(s, "A0", 6))
    const r = attackUnit(s, "A0", 5)
    s = ok(r)
    expect(s.units.A0).toMatchObject({
      pos: 5, hp: 4, mp: 0, actedThisTurn: true, hasMovedThisTurn: true, visitedThisTurn: [3, 6, 5],
    })
    expect(s.units.B1).toMatchObject({ pos: -1, hp: 0, mp: 0, visitedThisTurn: [], stationedAtTurnStart: -1 })
    expect(s.tiles[5]).toMatchObject({ owner: "B", traffic: 1 })
    expect(r.events.map((e) => e.kind)).toEqual(["MeleeCombatResolved", "UnitDefeated"])
    expect(eventsOfKind(r.events, "MeleeCombatResolved")[0]).toMatchObject({
      defenderCounterDamage: 0, defenderDied: true, attackerEntered: true,
    })
    expect(eventsOfKind(r.events, "UnitDefeated")[0]).toMatchObject({
      unitId: "B1", owner: "B", atTile: 5, cause: "MeleeFirstStrike",
    })
  })
  it("防衛側の反撃で攻撃側が倒れる", () => {
    let s = ok(stepUnit(initial(), "A0", 6))
    s = ok(attackUnit(s, "A1", 5)) // B1 hp2
    s = ok(endPlayerTurn(s))
    const r = attackUnit(s, "B1", 6) // B1(hp2) → A0(hp4): A0 は hp2 で生存、反撃で B1 消滅
    const t = ok(r)
    expect(t.units.A0.hp).toBe(2)
    expect(t.units.B1).toMatchObject({ hp: 0, pos: -1 })
    expect(t.remainingSlots).toBe(1)
    expect(eventsOfKind(r.events, "MeleeCombatResolved")[0]).toMatchObject({
      attackerDied: true, defenderDied: false, attackerEntered: false, defenderCounterDamage: 2,
    })
    expect(eventsOfKind(r.events, "UnitDefeated")[0]).toMatchObject({ unitId: "B1", atTile: 5, cause: "MeleeCounter" })
  })
})

describe("endPlayerTurn", () => {
  it("滞在マスを手番勢力の領有に確定し、B の手番を始める（V3-05・V3-08）", () => {
    const s0 = ok(stepUnit(initial(), "A0", 6))
    const r = endPlayerTurn(s0)
    const s = ok(r)
    expect(s.tiles[6].owner).toBe("A")
    expect(s).toMatchObject({ turn: 1, activePlayer: "B", remainingSlots: 2, phase: "PlayerTurn", status: "Playing" })
    expect(s.units.A0).toMatchObject({ pos: 6, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [] })
    expect(s.units.A0.stationedAtTurnStart).toBe(3)
    expect(s.units.B0).toMatchObject({ mp: 2, visitedThisTurn: [4], stationedAtTurnStart: 4 })
    // M3-05: ①領有＋先着 → ④安定生産 → 手番終了 → ⑧交代。
    expect(r.events.map((e) => e.kind)).toEqual([
      "TilesCapturedAtTurnEnd",
      "FirstArrivalIncomeGranted",
      "StableProductionCollected",
      "PlayerTurnEnded",
      "TurnAdvanced",
    ])
    expect(r.events[0]).toMatchObject({ player: "A", tileId: 6, unitId: "A0", previousOwner: null, captured: false })
    expect(r.events[4]).toMatchObject({ nextTurn: 1, nextPlayer: "B" })
  })
  it("B の手番終了で次のターンの A を始め、stationedAtTurnStart を更新する", () => {
    let s = ok(stepUnit(initial(), "A0", 6))
    s = ok(endPlayerTurn(s))
    s = ok(endPlayerTurn(s))
    expect(s).toMatchObject({ turn: 2, activePlayer: "A", remainingSlots: 2 })
    expect(s.units.A0).toMatchObject({ mp: 2, visitedThisTurn: [6], stationedAtTurnStart: 6 })
    expect(s.units.B0).toMatchObject({ mp: 0, visitedThisTurn: [] })
  })
  it("#5: 空の敵首都を通過しただけでは陥落しない。最後に滞在した敵マスは奪う", () => {
    let s = withRemoved(withRemoved(initial(), "B0"), "B1")
    s = withUnit(s, "A1", { pos: 1, visitedThisTurn: [1], stationedAtTurnStart: 1 })
    s = ok(stepUnit(s, "A1", 4))
    s = ok(stepUnit(s, "A1", 5))
    const r = endPlayerTurn(s)
    s = ok(r)
    expect(s.tiles[4].owner).toBe("B")
    expect(s.tiles[5].owner).toBe("A")
    expect(s.status).toBe("Playing")
    expect(eventsOfKind(r.events, "TilesCapturedAtTurnEnd").find((e) => e.tileId === 5)).toMatchObject({
      previousOwner: "B", captured: true,
    })
  })
  it("敵首都に滞在して手番を終えると首都陥落で決着し、以後の操作を拒否する（P-11）", () => {
    let s = withRemoved(initial(), "B0")
    s = withUnit(s, "A1", { pos: 1, visitedThisTurn: [1], stationedAtTurnStart: 1 })
    s = ok(stepUnit(s, "A1", 4))
    const r = endPlayerTurn(s)
    s = ok(r)
    expect(s).toMatchObject({
      status: "Finished", phase: "GameOver", winner: "WinnerA", victoryReason: "CapitalFall",
      remainingSlots: 0, activePlayer: "A", turn: 1,
    })
    expect(s.units.A1).toMatchObject({ mp: 0, visitedThisTurn: [] })
    // A0 の滞在マス3は既に A の領有なので記録しない。A1 が B首都4を奪う。
    // M3-05: ①の先着ボーナスは付くが、③で決着するので安定生産・回復はしない。
    expect(r.events.map((e) => e.kind)).toEqual(["TilesCapturedAtTurnEnd", "FirstArrivalIncomeGranted", "PlayerTurnEnded", "GameEnded"])
    expect(r.events[0]).toMatchObject({ tileId: 4, unitId: "A1", previousOwner: "B", captured: true })
    expect(eventsOfKind(r.events, "GameEnded")[0]).toMatchObject({ winner: "WinnerA", victoryReason: "CapitalFall" })
    for (const after of [stepUnit(s, "A0", 6), attackUnit(s, "A0", 6), endPlayerTurn(s)]) {
      expect(after).toMatchObject({ ok: false, reason: "GameFinished", events: [] })
      expect(after.state).toBe(s)
    }
    expect(() => assertPlaying(s)).toThrow(GameFinishedError)
  })
  it("V3-07 / D-06: 両首都が陥落していれば引き分け", () => {
    let s = withRemoved(initial(), "B0")
    s = withTile(s, 3, { owner: "B" })
    s = withUnit(s, "A0", { pos: 6, visitedThisTurn: [6], stationedAtTurnStart: 6 })
    s = withUnit(s, "A1", { pos: 1, visitedThisTurn: [1], stationedAtTurnStart: 1 })
    s = ok(stepUnit(s, "A1", 4))
    s = ok(endPlayerTurn(s))
    expect(s).toMatchObject({ status: "Finished", winner: "Draw", victoryReason: "Draw" })
  })
  it("D-12 / M3-05: B の手番終了で turn >= maxTurns なら正式 VP 決着（対称な盤面で動かなければ Draw）", () => {
    let s = initial({ maxTurns: 2 })
    s = ok(endPlayerTurn(s))
    s = ok(endPlayerTurn(s))
    s = ok(endPlayerTurn(s))
    expect(s.status).toBe("Playing")
    const r = endPlayerTurn(s)
    s = ok(r)
    expect(s).toMatchObject({ status: "Finished", phase: "GameOver", winner: "Draw", victoryReason: "Draw", turn: 2 })
    expect(s.vpBreakdown?.A).toEqual(s.vpBreakdown?.B)
    expect(eventsOfKind(r.events, "GameEnded")[0]).toMatchObject({ territoryCounts: { A: 2, B: 2 }, vpBreakdown: s.vpBreakdown })
  })
  it("既定の maxTurns=10 では 20 回の手番終了で正式 VP 決着", () => {
    let s = initial()
    for (let i = 0; i < 19; i++) s = ok(endPlayerTurn(s))
    expect(s).toMatchObject({ status: "Playing", turn: 10, activePlayer: "B" })
    s = ok(endPlayerTurn(s))
    expect(s).toMatchObject({ status: "Finished", winner: "Draw", victoryReason: "Draw", turn: 10 })
  })
  it("イベントの seq は操作をまたいで通し番号", () => {
    const r1 = stepUnit(initial(), "A0", 6)
    const r2 = endPlayerTurn(r1.state)
    expect([...r1.events, ...r2.events].map((e) => e.seq)).toEqual([0, 1, 2, 3, 4, 5])
    expect(r2.state.nextSeq).toBe(6)
  })
})

describe("applyCommand", () => {
  it("UnitCommand を stepUnit / attackUnit に振り分ける", () => {
    const s: EngineState = initial()
    expect(applyCommand(s, { kind: "StepMove", unitId: "A0", toTile: 6 }).state.units.A0.pos).toBe(6)
    expect(applyCommand(s, { kind: "MeleeAttack", unitId: "A1", targetTile: 5 }).state.units.B1.hp).toBe(2)
  })
})
