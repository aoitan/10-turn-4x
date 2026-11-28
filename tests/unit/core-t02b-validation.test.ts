// T02b: 逐次ターンの行動検証（validation.ts）。盤面は grid2x4_hex（formal BOARD_2X4_HEX）。
//   行0:  0海  1陸  2A   3A首都
//   行1:    4B首都 5B  6陸  7海
//   部隊 A0:3, A1:2, B0:4, B1:5
import { describe, expect, it } from "vitest"
import { attackUnit, createInitialState, endPlayerTurn, stepUnit } from "../../src/core/engine.ts"

import {
  getAvailableAttacks,
  getAvailableMoves,
  validateEndPlayerTurn,
  validateMeleeAttack,
  validateStepMove,
} from "../../src/core/validation.ts"
import { ok, withUnit } from "./helpers/t02b-state.ts"
import { createM3RuleConfig } from "./helpers/m3-config.ts"

const initial = () => createInitialState("grid2x4_hex", createM3RuleConfig())

const reasonOf = (r: { ok: boolean; reason?: string }) => (r.ok ? "OK" : r.reason)

describe("validateStepMove", () => {
  it("隣接する空きの陸マスへは移動できる", () => {
    expect(validateStepMove(initial(), "A0", 6)).toEqual({ ok: true })
  })
  it("盤外・非隣接・通行不可・味方占有・敵占有を理由つきで拒否する", () => {
    const s = initial()
    expect(reasonOf(validateStepMove(s, "A0", 99))).toBe("InvalidTileId")
    expect(reasonOf(validateStepMove(s, "A0", 4))).toBe("NotAdjacent")
    expect(reasonOf(validateStepMove(s, "A0", 7))).toBe("ImpassableTerrain")
    expect(reasonOf(validateStepMove(s, "A0", 2))).toBe("FriendlyOccupied")
    expect(reasonOf(validateStepMove(s, "A1", 5))).toBe("EnemyOccupied")
  })
  it("手番外の勢力の部隊・消滅した部隊は操作できない", () => {
    const s = initial()
    expect(reasonOf(validateStepMove(s, "B0", 1))).toBe("NotOwnUnit")
    const dead = withUnit(s, "A1", { hp: 0, pos: -1, mp: 0, visitedThisTurn: [] })
    expect(reasonOf(validateStepMove(dead, "A1", 1))).toBe("UnitDefeated")
  })
  it("V3-Q3: 同じ手番に訪問したマスへは戻れない（往復禁止 #6）", () => {
    const s = ok(stepUnit(initial(), "A0", 6))
    expect(reasonOf(validateStepMove(s, "A0", 3))).toBe("RevisitInSameTurn")
  })
  it("V3-Q1: 行動枠0でも、行動済みの部隊は残りの移動力で2歩目を歩ける", () => {
    let s = ok(stepUnit(initial(), "A0", 6))
    s = ok(stepUnit(s, "A1", 1))
    expect(s.remainingSlots).toBe(0)
    expect(validateStepMove(s, "A0", 2)).toEqual({ ok: true })
  })
  it("行動枠が尽きると未行動の部隊は動けない", () => {
    const s = ok(stepUnit(createInitialState("grid2x4_hex", createM3RuleConfig({ slotsPerTurn: 1 })), "A0", 6))
    expect(reasonOf(validateStepMove(s, "A1", 1))).toBe("NoActionSlot")
  })
})

describe("移動力と攻撃済みの拒否", () => {
  it("2歩歩いた部隊は NoMovementPoints", () => {
    let s = ok(stepUnit(initial(), "A1", 1))
    s = ok(stepUnit(s, "A0", 2))
    s = ok(stepUnit(s, "A0", 6))
    expect(s.units.A0.mp).toBe(0)
    expect(reasonOf(validateStepMove(s, "A0", 3))).toBe("NoMovementPoints")
  })
  it("攻撃した部隊は移動力0になり AlreadyAttacked", () => {
    const s = ok(attackUnit(initial(), "A1", 5))
    expect(s.units.A1.mp).toBe(0)
    expect(reasonOf(validateMeleeAttack(s, "A1", 5))).toBe("AlreadyAttacked")
    expect(reasonOf(validateStepMove(s, "A1", 1))).toBe("AlreadyAttacked")
  })
})

describe("validateMeleeAttack", () => {
  it("隣接する敵へは攻撃できる。空マス・味方・非隣接は拒否", () => {
    const s = initial()
    expect(validateMeleeAttack(s, "A1", 5)).toEqual({ ok: true })
    expect(reasonOf(validateMeleeAttack(s, "A1", 1))).toBe("NoEnemyAtTarget")
    expect(reasonOf(validateMeleeAttack(s, "A1", 3))).toBe("FriendlyOccupied")
    expect(reasonOf(validateMeleeAttack(s, "A1", 4))).toBe("NotAdjacent")
    expect(reasonOf(validateMeleeAttack(s, "A1", 99))).toBe("InvalidTileId")
    expect(reasonOf(validateMeleeAttack(s, "B1", 2))).toBe("NotOwnUnit")
  })
  it("V3-Q1: 1歩移動後、行動枠0でも同じ部隊は攻撃できる", () => {
    let s = ok(stepUnit(initial(), "A0", 6))
    s = ok(stepUnit(s, "A1", 1))
    expect(validateMeleeAttack(s, "A0", 5)).toEqual({ ok: true })
  })
})

describe("validateEndPlayerTurn と決着後", () => {
  it("進行中は手番終了できる", () => {
    expect(validateEndPlayerTurn(initial())).toEqual({ ok: true })
  })
  it("決着後はすべて GameFinished", () => {
    const s = { ...initial(), status: "Finished" as const, phase: "GameOver" as const, winner: "Draw" as const, victoryReason: "Draw" as const }
    expect(reasonOf(validateEndPlayerTurn(s))).toBe("GameFinished")
    expect(reasonOf(validateStepMove(s, "A0", 6))).toBe("GameFinished")
    expect(reasonOf(validateMeleeAttack(s, "A1", 5))).toBe("GameFinished")
  })
})

describe("getAvailableMoves / getAvailableAttacks", () => {
  it("初期局面の候補", () => {
    const s = initial()
    expect(getAvailableMoves(s, "A0")).toEqual([6])
    expect(getAvailableMoves(s, "A1")).toEqual([1, 6])
    expect(getAvailableAttacks(s, "A1")).toEqual([5])
    expect(getAvailableAttacks(s, "A0")).toEqual([])
    expect(getAvailableMoves(s, "B0")).toEqual([])
  })
  it("訪問済みマスは候補から外れる", () => {
    const s = ok(stepUnit(initial(), "A0", 6))
    expect(getAvailableMoves(s, "A0")).toEqual([])
    expect(getAvailableAttacks(s, "A0")).toEqual([5])
  })
  it("B の手番では B の部隊が候補を持つ", () => {
    const s = ok(endPlayerTurn(initial()))
    expect(getAvailableMoves(s, "B0")).toEqual([1])
    expect(getAvailableMoves(s, "A1")).toEqual([])
  })
})
