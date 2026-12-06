// T02c: RuleConfig の全パラメータがエンジンの挙動へ伝播すること。
// 盤面は grid2x4_hex（行0: 0海 1陸 2A 3A首都 / 行1: 4B首都 5B 6陸 7海、A0:3 A1:2 B0:4 B1:5）。
import { describe, expect, it } from "vitest"
import {
  attackUnit,
  createInitialState,
  endPlayerTurn,
  getAvailableMoves,
  stepUnit,
} from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { eventsOfKind } from "../../src/core/events.ts"

import type { RuleConfig } from "../../src/core/ruleset.ts"
import type { UnitId } from "../../src/core/types.ts"
import { ok } from "./helpers/t02b-state.ts"
import { createM3RuleConfig } from "./helpers/m3-config.ts"

const initial = (overrides: Partial<RuleConfig> = {}) => createInitialState("grid2x4_hex", createM3RuleConfig(overrides))

/** A0 を 3 と 6 の間で往復させ、毎ターン A の手番末に終える。n 回進入したあとの状態を返す。 */
function oscillate(state: EngineState, times: number): EngineState {
  let s = state
  for (let i = 0; i < times; i++) {
    s = ok(stepUnit(s, "A0", s.units.A0.pos === 3 ? 6 : 3))
    if (i < times - 1) s = ok(endPlayerTurn(ok(endPlayerTurn(s))))
  }
  return s
}

describe("initialHp", () => {
  it("初期HPが全部隊に反映される", () => {
    const s = initial({ initialHp: 6 })
    for (const id of ["A0", "A1", "B0", "B1"] as UnitId[]) expect(s.units[id].hp).toBe(6)
  })
  it("initialHp = attackPower なら先制1撃で倒せる（反撃なし・進入）", () => {
    const r = attackUnit(initial({ initialHp: 2 }), "A1", 5)
    const s = ok(r)
    expect(s.units.B1.hp).toBe(0)
    expect(s.units.A1).toMatchObject({ hp: 2, pos: 5, hasMovedThisTurn: true })
  })
  it("initialHp = 6 では、攻撃力2で3回当てないと倒れない", () => {
    // 手番末の自動回復（M3-03）を止めて、HP の伝播だけを見る。
    let s = ok(attackUnit(initial({ initialHp: 6, healAmount: 0 }), "A1", 5)) // B1 4 / A1 4
    expect(s.units.B1.hp).toBe(4)
    s = ok(endPlayerTurn(s))
    s = ok(endPlayerTurn(s))
    s = ok(attackUnit(s, "A1", 5)) // B1 2 / A1 2
    expect(s.units.B1).toMatchObject({ hp: 2, pos: 5 })
    expect(s.units.A1.hp).toBe(2)
  })
})

describe("attackPower", () => {
  it("攻撃力1: 先制も反撃も1ダメージ", () => {
    const r = attackUnit(initial({ attackPower: 1 }), "A1", 5)
    const s = ok(r)
    expect(s.units.B1.hp).toBe(3)
    expect(s.units.A1.hp).toBe(3)
    expect(eventsOfKind(r.events, "MeleeCombatResolved")[0]).toMatchObject({
      attackerDamageDealt: 1, defenderCounterDamage: 1,
    })
  })
  it("攻撃力4（HP以上）: 先制で倒し、反撃を受けず進入する", () => {
    const r = attackUnit(initial({ attackPower: 4 }), "A1", 5)
    const s = ok(r)
    expect(s.units.B1.hp).toBe(0)
    expect(s.units.A1).toMatchObject({ hp: 4, pos: 5 })
    expect(eventsOfKind(r.events, "MeleeCombatResolved")[0]).toMatchObject({
      attackerDamageDealt: 4, defenderCounterDamage: 0, defenderDied: true,
    })
  })
  it("攻撃力が攻撃側のHP以上なら、反撃で攻撃側が倒れる", () => {
    // B1 を先に傷つけ、反撃で倒れる攻撃力にする: HP6・攻撃力4 → 先制で B1=2、反撃で A1=2（倒れない）。HP4・攻撃力3 なら先制 B1=1、反撃 A1=1。
    // 攻撃側HPを1にして反撃で倒す。
    const s0 = initial({ initialHp: 4, attackPower: 3 })
    const hurt: EngineState = { ...s0, units: { ...s0.units, A1: { ...s0.units.A1, hp: 3 } } }
    const r = attackUnit(hurt, "A1", 5)
    const s = ok(r)
    expect(s.units.A1).toMatchObject({ hp: 0, pos: -1 })
    expect(s.units.B1).toMatchObject({ hp: 1, pos: 5 })
    expect(eventsOfKind(r.events, "MeleeCombatResolved")[0]).toMatchObject({ attackerDied: true })
  })
})

describe("slotsPerTurn", () => {
  it("初期状態と手番開始の行動枠に反映される", () => {
    let s = initial({ slotsPerTurn: 3 })
    expect(s.remainingSlots).toBe(3)
    s = ok(endPlayerTurn(s))
    expect(s.remainingSlots).toBe(3)
  })
  it("slotsPerTurn = 1: 2部隊目は NoActionSlot、行動済みの部隊は続けて動ける", () => {
    let s = ok(stepUnit(initial({ slotsPerTurn: 1 }), "A0", 6))
    expect(s.remainingSlots).toBe(0)
    expect(stepUnit(s, "A1", 1)).toMatchObject({ ok: false, reason: "NoActionSlot" })
    s = ok(attackUnit(s, "A0", 5))
    expect(s.units.A0.mp).toBe(0)
  })
  it("slotsPerTurn = 3 でも部隊は2つなので、2部隊が動いた後も枠が1残る", () => {
    let s = ok(stepUnit(initial({ slotsPerTurn: 3 }), "A0", 6))
    s = ok(stepUnit(s, "A1", 1))
    expect(s.remainingSlots).toBe(1)
  })
})

describe("moveLimit", () => {
  it("初期の移動力と手番開始の移動力に反映される", () => {
    const s = initial({ moveLimit: 3 })
    expect(s.units.A0.mp).toBe(3)
    expect(ok(endPlayerTurn(s)).units.B0.mp).toBe(3)
  })
  it("moveLimit = 1: 1歩で動けなくなり、攻撃もできない（NoMovementPoints）", () => {
    const s = ok(stepUnit(initial({ moveLimit: 1 }), "A0", 6))
    expect(s.units.A0.mp).toBe(0)
    expect(stepUnit(s, "A0", 3)).toMatchObject({ ok: false, reason: "NoMovementPoints" })
    expect(attackUnit(s, "A0", 5)).toMatchObject({ ok: false, reason: "NoMovementPoints" })
  })
  it("moveLimit = 3: 3歩まで歩ける（4歩目は拒否）", () => {
    // 4×5 の A1（10）から、空いている隣接マスを順に辿る。
    let s = createInitialState("grid4x5_hex", createM3RuleConfig({ moveLimit: 3 }))
    for (let i = 0; i < 3; i++) {
      const next = getAvailableMoves(s, "A1")[0]
      expect(next).toBeDefined()
      s = ok(stepUnit(s, "A1", next))
    }
    expect(s.units.A1).toMatchObject({ mp: 0, visitedThisTurn: expect.any(Array) })
    expect(s.units.A1.visitedThisTurn).toHaveLength(4)
    expect(getAvailableMoves(s, "A1")).toEqual([])
    const back = s.units.A1.visitedThisTurn[2]
    expect(stepUnit(s, "A1", back)).toMatchObject({ ok: false, reason: "NoMovementPoints" })
  })
  it("既定の moveLimit = 2 では同じ経路の3歩目が拒否される", () => {
    let s = createInitialState("grid4x5_hex", createM3RuleConfig())
    for (let i = 0; i < 2; i++) s = ok(stepUnit(s, "A1", getAvailableMoves(s, "A1")[0]))
    expect(getAvailableMoves(s, "A1")).toEqual([])
  })
})

describe("maxTurns", () => {
  const endTimes = (s: EngineState, n: number) => {
    for (let i = 0; i < n; i++) s = ok(endPlayerTurn(s))
    return s
  }
  it("maxTurns = 1: B の最初の手番終了で正式 VP 決着", () => {
    const s = endTimes(initial({ maxTurns: 1 }), 1)
    expect(s).toMatchObject({ status: "Playing", activePlayer: "B", turn: 1 })
    expect(endTimes(s, 1)).toMatchObject({ status: "Finished", winner: "Draw", victoryReason: "Draw", turn: 1 })
  })
  it("maxTurns = 3: 6回目の手番終了で正式 VP 決着（5回目までは進行中）", () => {
    expect(endTimes(initial({ maxTurns: 3 }), 5)).toMatchObject({ status: "Playing", turn: 3, activePlayer: "B" })
    expect(endTimes(initial({ maxTurns: 3 }), 6)).toMatchObject({ status: "Finished", winner: "Draw", victoryReason: "Draw", turn: 3 })
  })
  it("maxTurns = 12: 既定の10を超えて続く", () => {
    expect(endTimes(initial({ maxTurns: 12 }), 20)).toMatchObject({ status: "Playing", turn: 11 })
  })
})

describe("roadThreshold", () => {
  it("roadThreshold = 1: 初回の進入で道路になる", () => {
    const s = ok(stepUnit(initial({ roadThreshold: 1 }), "A0", 6))
    expect(s.tiles[6]).toMatchObject({ traffic: 1, hasRoad: true })
  })
  it("既定の roadThreshold = 2: 2回目の進入で道路になり、RoadBuilt は1回だけ", () => {
    const s1 = oscillate(initial(), 1)
    expect(s1.tiles[6]).toMatchObject({ traffic: 1, hasRoad: false })
    const s2 = oscillate(initial(), 2)
    expect(s2.tiles[3]).toMatchObject({ traffic: 1, hasRoad: false })
    const s3 = oscillate(initial(), 3)
    expect(s3.tiles[6]).toMatchObject({ traffic: 2, hasRoad: true })
    // 3 への2回目の進入（道路化の瞬間）だけ RoadBuilt が出る。
    const toThree = stepUnit(ok(endPlayerTurn(ok(endPlayerTurn(s3)))), "A0", 3)
    expect(eventsOfKind(toThree.events, "RoadBuilt")).toEqual([
      expect.objectContaining({ tileId: 3, newTraffic: 2 }),
    ])
    // 道路化済みの 6 へ3回目に進入しても RoadBuilt は出ない。
    const again = stepUnit(ok(endPlayerTurn(ok(endPlayerTurn(toThree.state)))), "A0", 6)
    expect(again.state.tiles[6]).toMatchObject({ traffic: 3, hasRoad: true })
    expect(eventsOfKind(again.events, "RoadBuilt")).toHaveLength(0)
  })
  it("roadThreshold = 3: 3回目の進入で道路になる", () => {
    const config = createM3RuleConfig({ roadThreshold: 3 })
    const s5 = oscillate(createInitialState("grid2x4_hex", config), 5)
    expect(s5.tiles[6]).toMatchObject({ traffic: 3, hasRoad: true })
    const s3 = oscillate(createInitialState("grid2x4_hex", config), 3)
    expect(s3.tiles[6]).toMatchObject({ traffic: 2, hasRoad: false })
  })
})

describe("seaPassable", () => {
  it("既定では海へ進めない", () => {
    expect(getAvailableMoves(initial(), "A0")).toEqual([6])
    expect(stepUnit(initial(), "A0", 7)).toMatchObject({ ok: false, reason: "ImpassableTerrain" })
  })
  it("seaPassable = true: 海へ進入でき、通行回数も数える", () => {
    const s0 = initial({ seaPassable: true })
    expect(getAvailableMoves(s0, "A0")).toEqual([6, 7])
    const s = ok(stepUnit(s0, "A0", 7))
    expect(s.units.A0.pos).toBe(7)
    expect(s.tiles[7]).toMatchObject({ terrain: "Sea", traffic: 1 })
  })
  // 設計（W-10 / P-10 / v0.3 §2）: 海は通行可能設定でも中立のまま領有しない。
  it("seaPassable = true でも、海に滞在して手番を終えた海マスは領有されない（W-10）", () => {
    const s0 = initial({ seaPassable: true })
    const moved = ok(stepUnit(s0, "A0", 7))
    const ended = endPlayerTurn(moved)
    expect(ended.ok).toBe(true)
    expect(ended.state.tiles[7]).toMatchObject({ terrain: "Sea", owner: null, traffic: 1 })
    expect(eventsOfKind(ended.events, "TilesCapturedAtTurnEnd").some((e) => e.tileId === 7)).toBe(false)
  })
  it("seaPassable = true でも山は通行できない（3×3 の山 0）", () => {
    const s = createInitialState("grid3x3_hex", createM3RuleConfig({ seaPassable: true }))
    expect(s.board.graph.isPassable(0, s.config)).toBe(false)
    expect(s.board.graph.isPassable(1, s.config)).toBe(true)
  })
})
