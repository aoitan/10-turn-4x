// T02c: v0.3 ルールのシナリオテスト（V3-05 / #5 / V3-Q1〜Q3 / V3-07・D-06 / V3-08 / V3-09 / D-12 / P-11）。
// 盤面は grid2x4_hex（行0: 0海 1陸 2A 3A首都 / 行1: 4B首都 5B 6陸 7海、A0:3 A1:2 B0:4 B1:5）。
import { describe, expect, it } from "vitest"
import {
  attackUnit,
  createInitialState,
  endPlayerTurn,
  getAvailableAttacks,
  getAvailableMoves,
  stepUnit,
} from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { eventsOfKind } from "../../src/core/events.ts"

import type { RuleConfig } from "../../src/core/ruleset.ts"
import { ok, withRemoved, withTile, withUnit } from "./helpers/t02b-state.ts"
import { createM3RuleConfig } from "./helpers/m3-config.ts"

const initial = (overrides: Partial<RuleConfig> = {}) => createInitialState("grid2x4_hex", createM3RuleConfig(overrides))
const endBoth = (s: EngineState) => ok(endPlayerTurn(ok(endPlayerTurn(s))))
/** A1 を敵首都（4）の隣 1 に置き、B の部隊を除いた局面。 */
const emptyEnemy = () => {
  let s = withRemoved(withRemoved(initial(), "B0"), "B1")
  s = withUnit(s, "A1", { pos: 1, visitedThisTurn: [1], stationedAtTurnStart: 1 })
  return s
}

describe("V3-05: 通過非領有と手番末領有", () => {
  it("中立マスを通過しただけでは領有されず、最後に滞在したマスだけが領有になる", () => {
    // A1: 2 → 6（中立）→ 3 は A0 がいるので、A0 を先に 6 経由で動かす。A1: 2 → 1 → 2 は往復で不可。
    // A0: 3 → 6 → 2 は A1 がいる。そこで A1 を先に 1 へ出して A0 が 3 → 6 → 2 と通る。
    let s = ok(stepUnit(initial(), "A1", 1))
    s = ok(stepUnit(s, "A0", 6))
    s = ok(stepUnit(s, "A0", 2))
    expect(s.tiles[6].owner).toBeNull() // 通過しただけ
    expect(s.tiles[6].traffic).toBe(1) // 通行は数える（#7）
    s = ok(endPlayerTurn(s))
    expect(s.tiles[6].owner).toBeNull()
    expect(s.tiles[1].owner).toBe("A") // A1 の最終滞在
    expect(s.tiles[2].owner).toBe("A")
  })
  it("手番終了時に生存する全部隊の滞在マスが領有になる。敵領なら奪う", () => {
    let s = ok(attackUnit(initial(), "A1", 5)) // 戦闘だけ。領有は変わらない
    expect(s.tiles[5].owner).toBe("B")
    s = ok(stepUnit(s, "A0", 6))
    const r = endPlayerTurn(s)
    expect(r.state.tiles[6].owner).toBe("A")
    expect(eventsOfKind(r.events, "TilesCapturedAtTurnEnd").map((e) => e.tileId)).toEqual([6])
  })
  it("撃破して進入した敵領マスも、手番終了までは領有が変わらない", () => {
    let s = ok(attackUnit(initial(), "A1", 5))
    s = ok(stepUnit(s, "A0", 6))
    s = ok(attackUnit(s, "A0", 5)) // B1 撃破・進入
    expect(s.tiles[5].owner).toBe("B")
    s = ok(endPlayerTurn(s))
    expect(s.tiles[5].owner).toBe("A")
  })
  it("手番外の勢力の滞在マスは、相手の手番終了では領有が変わらない", () => {
    let s = ok(stepUnit(initial(), "A0", 6))
    s = ok(endPlayerTurn(s))
    // B の部隊が中立マスに居座っても A の手番終了では動かない: B0 を 1 へ、A の次手番終了。
    s = ok(stepUnit(s, "B0", 1))
    s = ok(endPlayerTurn(s))
    expect(s.tiles[1].owner).toBe("B")
    s = ok(endPlayerTurn(s)) // A の手番終了
    expect(s.tiles[1].owner).toBe("B")
  })
})

describe("#5: 空の敵首都の通過", () => {
  it("通過だけでは陥落せず、最終滞在が別マスなら首都は守られる", () => {
    let s = emptyEnemy()
    s = ok(stepUnit(s, "A1", 4))
    s = ok(stepUnit(s, "A1", 5))
    s = ok(endPlayerTurn(s))
    expect(s).toMatchObject({ status: "Playing", winner: "NoWinner" })
    expect(s.tiles[4].owner).toBe("B")
  })
  it("移動力1なら首都に停まるしかなく、停まれば陥落（moveLimit の伝播）", () => {
    let s = createInitialState("grid2x4_hex", createM3RuleConfig({ moveLimit: 1 }))
    s = withRemoved(withRemoved(s, "B0"), "B1")
    s = withUnit(s, "A1", { pos: 1, mp: 1, visitedThisTurn: [1], stationedAtTurnStart: 1 })
    s = ok(endPlayerTurn(ok(stepUnit(s, "A1", 4))))
    expect(s).toMatchObject({ status: "Finished", winner: "WinnerA", victoryReason: "CapitalFall" })
  })
})

describe("V3-Q1: 行動枠の消費と別部隊への切替", () => {
  it("1歩目で枠を消費し、別部隊に切り替えて枠が0になっても、再選択した部隊は2歩目を歩ける", () => {
    let s = ok(stepUnit(initial(), "A0", 6))
    expect(s.remainingSlots).toBe(1)
    s = ok(stepUnit(s, "A1", 1)) // 別部隊に切り替え
    expect(s.remainingSlots).toBe(0)
    s = ok(stepUnit(s, "A0", 2)) // A0 を再選択。2歩目は枠0でも可
    expect(s.remainingSlots).toBe(0)
    expect(s.units.A0).toMatchObject({ pos: 2, mp: 0, visitedThisTurn: [3, 6, 2], actedThisTurn: true })
    expect(s.units.A1).toMatchObject({ pos: 1, mp: 1, visitedThisTurn: [2, 1] })
  })
  it("枠0でも、行動済みの部隊だけが残りの移動力で動ける。未行動の部隊は NoActionSlot", () => {
    let s = initial({ slotsPerTurn: 1 })
    s = ok(stepUnit(s, "A1", 1))
    expect(getAvailableMoves(s, "A0")).toEqual([])
    expect(stepUnit(s, "A0", 6)).toMatchObject({ ok: false, reason: "NoActionSlot" })
    expect(attackUnit(s, "A1", 5)).toMatchObject({ ok: true })
  })
  it("攻撃した部隊は1手番の枠を1つだけ消費する", () => {
    const s = ok(attackUnit(initial(), "A1", 5))
    expect(s.remainingSlots).toBe(1)
    expect(s.units.A1.actedThisTurn).toBe(true)
  })
})

describe("V3-Q2: 1歩後の攻撃が不発のとき", () => {
  it("1歩目のマスに残り、1歩目の通行 +1・相手マス +0・mp 0・hasMoved true", () => {
    let s = ok(stepUnit(initial(), "A0", 6))
    const r = attackUnit(s, "A0", 5)
    s = ok(r)
    expect(s.units.A0).toMatchObject({ pos: 6, hp: 2, mp: 0, hasMovedThisTurn: true, visitedThisTurn: [3, 6] })
    expect(s.units.B1).toMatchObject({ pos: 5, hp: 2 })
    expect(s.tiles[6].traffic).toBe(1)
    expect(s.tiles[5].traffic).toBe(0)
    expect(eventsOfKind(r.events, "MeleeCombatResolved")[0]).toMatchObject({ attackerEntered: false })
    expect(eventsOfKind(r.events, "UnitStepped")).toHaveLength(0)
    // 手番終了で残留したマスだけが領有になる。
    s = ok(endPlayerTurn(s))
    expect(s.tiles[6].owner).toBe("A")
    expect(s.tiles[5].owner).toBe("B")
  })
  it("反撃で攻撃側が倒れても、1歩目の通行 +1 は残り、そのマスは領有されない", () => {
    let s = ok(stepUnit(withUnit(initial(), "A0", { hp: 2 }), "A0", 6))
    s = ok(attackUnit(s, "A0", 5)) // 先制 B1 4→2、反撃 A0 2→0
    expect(s.units.A0).toMatchObject({ hp: 0, pos: -1, hasMovedThisTurn: false, visitedThisTurn: [] })
    expect(s.tiles[6].traffic).toBe(1)
    expect(s.tiles[5].traffic).toBe(0)
    s = ok(endPlayerTurn(s))
    expect(s.tiles[6].owner).toBeNull()
  })
  it("移動せずの攻撃は hasMoved が false のまま。道路化の通行にも数えない", () => {
    const s = ok(attackUnit(initial({ roadThreshold: 1 }), "A1", 5))
    expect(s.units.A1.hasMovedThisTurn).toBe(false)
    expect(s.tiles[5]).toMatchObject({ traffic: 0, hasRoad: false })
  })
})

describe("V3-Q3: 往復禁止（#6）", () => {
  it("同じ手番に訪れたマスは移動先の候補から外れ、移動は RevisitInSameTurn で拒否される", () => {
    const s = ok(stepUnit(initial(), "A0", 6))
    expect(getAvailableMoves(s, "A0")).not.toContain(3)
    expect(stepUnit(s, "A0", 3)).toMatchObject({ ok: false, reason: "RevisitInSameTurn", events: [] })
  })
  it("別の部隊が空けたマスへの2歩目は可能だが、自分の開始マスへは戻れない", () => {
    let s = ok(stepUnit(initial(), "A1", 1))
    s = ok(stepUnit(s, "A0", 6))
    expect(getAvailableMoves(s, "A0")).toEqual([2]) // 2 は A1 が空けた（A0 は未訪問）
    expect(stepUnit(s, "A1", 2)).toMatchObject({ ok: false, reason: "RevisitInSameTurn" })
  })
  it("手番が替われば元のマスへ戻れる（制約は同一手番内だけ）", () => {
    const s = endBoth(ok(stepUnit(initial(), "A0", 6)))
    expect(stepUnit(s, "A0", 3)).toMatchObject({ ok: true })
  })
  it("撃破で進入したマスも訪問に数える", () => {
    let s = ok(attackUnit(initial({ initialHp: 2 }), "A1", 5)) // 先制で B1 を倒し 5 へ進入
    expect(s.units.A1.visitedThisTurn).toEqual([2, 5])
    s = withUnit(s, "A1", { mp: 1 })
    expect(stepUnit(s, "A1", 2)).toMatchObject({ ok: false, reason: "RevisitInSameTurn" })
  })
})

describe("V3-07 / D-06: 両首都陥落と首都陥落の決着", () => {
  const bothFell = () => {
    let s = withRemoved(initial(), "B0")
    s = withTile(s, 3, { owner: "B" })
    s = withUnit(s, "A0", { pos: 6, visitedThisTurn: [6], stationedAtTurnStart: 6 })
    s = withUnit(s, "A1", { pos: 1, visitedThisTurn: [1], stationedAtTurnStart: 1 })
    return ok(stepUnit(s, "A1", 4))
  }
  it("引き分けで決着し GameEnded に反映され、以後の操作は拒否される", () => {
    const r = endPlayerTurn(bothFell())
    const s = ok(r)
    expect(s).toMatchObject({ status: "Finished", phase: "GameOver", winner: "Draw", victoryReason: "Draw", activePlayer: "A", turn: 1 })
    expect(eventsOfKind(r.events, "GameEnded")[0]).toMatchObject({ winner: "Draw", victoryReason: "Draw" })
    expect(stepUnit(s, "A0", 3)).toMatchObject({ ok: false, reason: "GameFinished" })
    expect(endPlayerTurn(s)).toMatchObject({ ok: false, reason: "GameFinished" })
  })
  it("片方だけ陥落なら陥落していない側の勝ち（B が A の首都に滞在）", () => {
    let s = withRemoved(withRemoved(initial(), "A0"), "A1")
    s = ok(endPlayerTurn(s)) // B の手番へ
    s = withUnit(s, "B0", { pos: 6, visitedThisTurn: [6], stationedAtTurnStart: 6 })
    s = ok(stepUnit(s, "B0", 3))
    s = ok(endPlayerTurn(s))
    expect(s).toMatchObject({ status: "Finished", winner: "WinnerB", victoryReason: "CapitalFall", activePlayer: "B", turn: 1 })
  })
  it("首都陥落は時間切れより優先する（maxTurns の最終手番でも）", () => {
    let s = withRemoved(initial({ maxTurns: 1 }), "B0")
    s = ok(endPlayerTurn(s)) // B の手番へ
    s = withTile(s, 4, { owner: "A" })
    s = ok(endPlayerTurn(s)) // B の手番終了（maxTurns 到達）。A が B 首都を領有済み
    expect(s).toMatchObject({ winner: "WinnerA", victoryReason: "CapitalFall" })
  })
})

describe("V3-08: stationedAtTurnStart", () => {
  it("手番中は開始位置に固定され、移動しても攻撃しても変わらない", () => {
    let s = ok(stepUnit(initial(), "A0", 6))
    expect(s.units.A0.stationedAtTurnStart).toBe(3)
    s = ok(attackUnit(s, "A0", 5))
    expect(s.units.A0.stationedAtTurnStart).toBe(3)
    expect(s.units.A1.stationedAtTurnStart).toBe(2)
  })
  it("相手の手番中も維持され、自分の次の手番開始で現在位置に更新される", () => {
    let s = ok(stepUnit(initial(), "A0", 6))
    s = ok(endPlayerTurn(s)) // B の手番
    expect(s.units.A0).toMatchObject({ pos: 6, stationedAtTurnStart: 3 })
    expect(s.units.B0.stationedAtTurnStart).toBe(4)
    s = ok(stepUnit(s, "B0", 1))
    expect(s.units.B0.stationedAtTurnStart).toBe(4)
    s = ok(endPlayerTurn(s)) // 次ターンの A の手番開始
    expect(s.units.A0).toMatchObject({ pos: 6, stationedAtTurnStart: 6, visitedThisTurn: [6], mp: 2 })
    expect(s.units.B0).toMatchObject({ pos: 1, stationedAtTurnStart: 4, visitedThisTurn: [], mp: 0 })
  })
  it("B の手番開始では B の部隊だけが現在位置に更新される", () => {
    const s = ok(endPlayerTurn(withUnit(initial(), "B0", { stationedAtTurnStart: 0 })))
    expect(s.units.B0.stationedAtTurnStart).toBe(4)
  })
  it("消滅した部隊は -1 のまま", () => {
    const s = ok(endPlayerTurn(withRemoved(initial(), "A1")))
    expect(s.units.A1).toMatchObject({ pos: -1, stationedAtTurnStart: -1 })
  })
})

describe("V3-09: hasMovedThisTurn", () => {
  it("手番開始は false、移動で true、手番を終えると false に戻る", () => {
    let s = initial()
    expect(s.units.A0.hasMovedThisTurn).toBe(false)
    s = ok(stepUnit(s, "A0", 6))
    expect(s.units.A0.hasMovedThisTurn).toBe(true)
    expect(s.units.A1.hasMovedThisTurn).toBe(false)
    s = ok(endPlayerTurn(s))
    expect(s.units.A0.hasMovedThisTurn).toBe(false)
    s = ok(endPlayerTurn(s))
    expect(s.units.A0.hasMovedThisTurn).toBe(false)
  })
  it("攻撃が不発なら false のまま、撃破して進入したら true", () => {
    let s = ok(attackUnit(initial(), "A1", 5))
    expect(s.units.A1.hasMovedThisTurn).toBe(false)
    s = ok(attackUnit(initial({ attackPower: 4 }), "A1", 5))
    expect(s.units.A1.hasMovedThisTurn).toBe(true)
  })
  it("hasMovedThisTurn は『訪問が開始マス以外にもある』ことと一致する", () => {
    let s = ok(stepUnit(initial(), "A1", 1))
    expect(s.units.A1.visitedThisTurn.length > 1).toBe(s.units.A1.hasMovedThisTurn)
    s = ok(attackUnit(s, "A1", 5))
    expect(s.units.A1.visitedThisTurn.length > 1).toBe(s.units.A1.hasMovedThisTurn)
  })
})

describe("D-12 / M3-05: 10T の正式 VP 決着と決着後のロック（P-11）", () => {
  const timeUp = () => {
    let s = initial({ maxTurns: 1 })
    s = ok(endPlayerTurn(s))
    return endPlayerTurn(s)
  }
  it("対称な局面の 10T 決着は VP 完全同点の Draw で、領土数・国庫・VP 内訳をイベントに載せる", () => {
    const r = timeUp()
    expect(r.state).toMatchObject({ status: "Finished", phase: "GameOver", winner: "Draw", victoryReason: "Draw", remainingSlots: 0 })
    expect(eventsOfKind(r.events, "GameEnded")[0]).toMatchObject({
      winner: "Draw",
      territoryCounts: { A: 2, B: 2 },
      treasury: { A: 4, B: 4 },
      vpBreakdown: r.state.vpBreakdown,
    })
    expect(r.events.map((e) => e.kind)).toEqual(["StableProductionCollected", "PlayerTurnEnded", "GameEnded"])
  })
  it("10T 決着後はあらゆる操作が GameFinished で拒否され、状態は入力と同一", () => {
    const s = ok(timeUp())
    for (const after of [stepUnit(s, "A0", 6), stepUnit(s, "B0", 1), attackUnit(s, "A1", 5), endPlayerTurn(s)]) {
      expect(after).toMatchObject({ ok: false, reason: "GameFinished", events: [] })
      expect(after.state).toBe(s)
    }
    expect(getAvailableMoves(s, "A0")).toEqual([])
    expect(getAvailableAttacks(s, "A1")).toEqual([])
  })
  it("10T 決着の手番終了でも、B の最後の滞在マスは領有され（先着 +1）、VP に反映される", () => {
    let s = initial({ maxTurns: 1 })
    s = ok(endPlayerTurn(s))
    s = ok(stepUnit(s, "B1", 6))
    const r = endPlayerTurn(s)
    expect(r.state).toMatchObject({ winner: "WinnerB", victoryReason: "VpVictory" })
    expect(r.state.treasury).toEqual({ A: 4, B: 5 })
    expect(r.state.tiles[6].owner).toBe("B")
    expect(eventsOfKind(r.events, "GameEnded")[0].territoryCounts).toEqual({ A: 2, B: 3 })
  })
  it("決着時に全部隊の手番中状態が空になる", () => {
    const s = ok(timeUp())
    for (const u of Object.values(s.units)) {
      expect(u).toMatchObject({ mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [] })
    }
  })
})
