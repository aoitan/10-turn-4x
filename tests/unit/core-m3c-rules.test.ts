// M3-T02c: grid7x7_hex 上の M3 実践シーケンス（根拠: decision-log §7 M3-02〜M3-05、docs/m3-supply-economy-plan.md）。
// 盤面（odd-r、id = 行*7+列）: 行0 全陸（3=A首都）/ 行1 海10 / 行2 山15・19 / 行3 内海22-26（両端 21・27 が陸）/ 行4〜6 は鏡映（45=B首都）。
// 初期: A 領 2・3・9、B 領 37・44・45、A0:3 A1:2 B0:45 B1:44。9 の隣は 2・3・8・10(海)・16・17。17 は 9 とだけ陸でつながる半島の先。
import { describe, expect, it } from "vitest"
import { attackUnit, createInitialState, endPlayerTurn, stepUnit } from "../../src/core/engine.ts"
import type { CommandResult, EngineState } from "../../src/core/engine.ts"
import { eventsOfKind } from "../../src/core/events.ts"
import type { GameEvent } from "../../src/core/events.ts"

import type { RuleConfig } from "../../src/core/ruleset.ts"
import { recomputeAllSupply } from "../../src/core/supply.ts"
import type { PlayerId, TileId, UnitId } from "../../src/core/types.ts"
import { withRemoved, withTile, withUnit } from "./helpers/t02b-state.ts"
import { createM3RuleConfig } from "./helpers/m3-config.ts"

const init = (overrides: Partial<RuleConfig> = {}): EngineState => createInitialState("grid7x7_hex", createM3RuleConfig(overrides))

function next(result: CommandResult): EngineState {
  if (!result.ok) throw new Error(`拒否された: ${result.reason} ${result.detail ?? ""}`)
  return result.state
}
const step = (s: EngineState, unit: UnitId, to: TileId): EngineState => next(stepUnit(s, unit, to))
const end = (s: EngineState): EngineState => next(endPlayerTurn(s))
const endBoth = (s: EngineState): EngineState => end(end(s))
const resupplied = (s: EngineState): EngineState => ({
  ...s,
  connectedTiles: recomputeAllSupply(s.board.graph, s.tiles, s.units, s.board.capitals),
})
/** 領有を書き換え、補給接続を計算し直す。 */
function own(s: EngineState, owners: Readonly<Record<TileId, PlayerId | null>>, harvested: readonly TileId[] = []): EngineState {
  let t = s
  for (const [id, owner] of Object.entries(owners)) t = withTile(t, Number(id), { owner })
  for (const id of harvested) t = withTile(t, id, { harvestedThisTurn: true })
  return resupplied(t)
}
const kinds = (events: readonly GameEvent[]) => events.map((e) => e.kind)

describe("7×7: 半島経由の接続と収入", () => {
  it("A1 が 2→9→17 と半島の先へ進み、手番末に 17 を先着領有して接続のまま精算される", () => {
    let s = step(step(init(), "A1", 9), "A1", 17)
    const r = endPlayerTurn(s)
    s = next(r)
    expect(s.tiles[17]).toMatchObject({ owner: "A", harvestedThisTurn: true })
    expect(s.connectedTiles.A).toEqual([2, 3, 9, 17])
    // 先着 +1（17）＋ 安定生産 2・3・9 の接続3マス ×2 = 6。
    expect(eventsOfKind(r.events, "FirstArrivalIncomeGranted")).toEqual([expect.objectContaining({ tileId: 17, amount: 1 })])
    expect(eventsOfKind(r.events, "StableProductionCollected")).toEqual([
      expect.objectContaining({ connectedTileIds: [2, 3, 9], enclaveTileIds: [], totalAmount: 6 }),
    ])
    expect(s.treasury).toEqual({ A: 7, B: 0 })
  })
  it("手番末のイベント順は 領有 → 先着 → 安定生産 → 手番終了 → 手番交代", () => {
    const r = endPlayerTurn(step(step(init(), "A1", 9), "A1", 17))
    expect(kinds(r.events)).toEqual([
      "TilesCapturedAtTurnEnd",
      "FirstArrivalIncomeGranted",
      "StableProductionCollected",
      "PlayerTurnEnded",
      "TurnAdvanced",
    ])
  })
})

describe("7×7: 敵部隊による遮断と退去による再接続", () => {
  const cut = (): EngineState => {
    let s = endBoth(step(step(init(), "A1", 9), "A1", 17)) // A: 2・3・9・17 が接続。B の手番を経て A の手番。
    s = end(s) // A の手番を終えて B の手番へ（A の収穫済みは B の終了で解除）
    return s
  }
  it("B の部隊が 9 に居座ると、9 は通れず 17 は飛び地になる（首都 3 と 2 は接続のまま）", () => {
    let s = cut()
    expect(s.activePlayer).toBe("B")
    s = withUnit(s, "B0", { pos: 9, visitedThisTurn: [9], stationedAtTurnStart: 9 })
    s = resupplied(withUnit(s, "B1", { pos: 16, visitedThisTurn: [16], stationedAtTurnStart: 16 }))
    expect(s.connectedTiles.A).toEqual([2, 3])
  })
  it("B の部隊が 9 から退くと、その1歩で 9・17 が再接続される", () => {
    let s = cut()
    s = resupplied(withUnit(s, "B0", { pos: 9, visitedThisTurn: [9], stationedAtTurnStart: 9 }))
    expect(s.connectedTiles.A).toEqual([2, 3])
    s = step(s, "B0", 8)
    expect(s.connectedTiles.A).toEqual([2, 3, 9, 17])
  })
  it("遮断中は A の安定生産が飛び地（+1）になり、接続中は +2 のまま", () => {
    let s = endBoth(step(step(init(), "A1", 9), "A1", 17))
    // A の手番。A0 を除いて首都を空けずに、B0 を 9 に置いて遮断した状態で手番を終える。
    s = resupplied(withUnit(s, "B0", { pos: 9, visitedThisTurn: [], stationedAtTurnStart: 9 }))
    const r = endPlayerTurn(s)
    // 2・3 が接続(+2 ×2)、9 は B 部隊が居るが自領のまま・17 は飛び地(+1)。9 は接続外なので飛び地(+1)。
    expect(eventsOfKind(r.events, "StableProductionCollected")).toEqual([
      expect.objectContaining({ connectedTileIds: [2, 3], enclaveTileIds: [9, 17], totalAmount: 4 + 2 }),
    ])
  })
})

describe("7×7: 海航路（seaPassable = true）と海の非領有・非生産・非回復", () => {
  /** A1 が 17⇄24（内海）を往復して 24 を道路（航路）にし、31 へ上陸する。 */
  function sailTo31(): EngineState {
    let s = init({ seaPassable: true })
    s = endBoth(step(step(s, "A1", 9), "A1", 17)) // 1T: 17 先着
    s = endBoth(step(s, "A1", 24)) //                 2T: 24 通行1
    s = endBoth(step(s, "A1", 17)) //                 3T: 17 通行2（道路）
    s = endBoth(step(s, "A1", 24)) //                 4T: 24 通行2（航路化）
    return s
  }
  it("海マス 24 は通行2回で航路になるが、領有されず、収穫も回復もされない", () => {
    let s = sailTo31()
    expect(s.tiles[24]).toMatchObject({ terrain: "Sea", traffic: 2, hasRoad: true, owner: null, harvestedThisTurn: false })
    // A1 が海上で傷ついていても、海は接続自国領ではないので回復しない。
    s = withUnit(s, "A1", { hp: 2 })
    const r = endPlayerTurn(s)
    expect(r.state.units.A1.hp).toBe(2)
    expect(eventsOfKind(r.events, "UnitAutoHealed")).toEqual([])
    expect(r.state.tiles[24]).toMatchObject({ owner: null, harvestedThisTurn: false })
    const collected = eventsOfKind(r.events, "StableProductionCollected")[0]
    expect([...collected.connectedTileIds, ...collected.enclaveTileIds]).not.toContain(24)
  })
  it("航路を通って内海の対岸 31 へ上陸すると、31 が接続領土になる（航路が補給を運ぶ）", () => {
    let s = sailTo31()
    s = end(end(s)) // 4T を締めて 5T の A の手番へ（A1 は 24 に滞在）
    expect(s.connectedTiles.A).not.toContain(31)
    s = step(s, "A1", 31)
    const r = endPlayerTurn(s)
    expect(r.state.tiles[31].owner).toBe("A")
    expect(r.state.connectedTiles.A).toContain(31)
    expect(eventsOfKind(r.events, "FirstArrivalIncomeGranted")).toEqual([expect.objectContaining({ tileId: 31 })])
  })
  it("航路があっても seaPassable = false の盤では内海へ入れない（既定）", () => {
    const s = step(step(init(), "A1", 9), "A1", 17)
    expect(stepUnit(endBoth(s), "A1", 24)).toMatchObject({ ok: false, reason: "ImpassableTerrain" })
  })
})

describe("7×7: 同ターン奪取は収入0（先着後の再収穫なし）", () => {
  /** A が 17 を先着領有した直後の B の手番。B0 が 17 に入り、A1 は 9 にいる。 */
  const afterArrival = (harvested: boolean): EngineState => {
    let s = end(step(step(init(), "A1", 9), "A1", 17))
    s = withUnit(s, "A1", { pos: 9 })
    s = withUnit(s, "B0", { pos: 17, visitedThisTurn: [17], stationedAtTurnStart: 17 })
    s = withTile(s, 17, { harvestedThisTurn: harvested })
    return resupplied(s)
  }
  it("収穫済みの 17 を B が奪っても、先着も安定生産も 0（B の収入は自分の 37・44・45 の分だけ）", () => {
    const r = endPlayerTurn(afterArrival(true))
    expect(r.state.tiles[17].owner).toBe("B")
    expect(eventsOfKind(r.events, "FirstArrivalIncomeGranted")).toEqual([])
    const collected = eventsOfKind(r.events, "StableProductionCollected")[0]
    expect(collected.connectedTileIds).toEqual([37, 44, 45])
    expect([...collected.connectedTileIds, ...collected.enclaveTileIds]).not.toContain(17)
    expect(r.state.treasury.B).toBe(6)
  })
  it("対照: 未収穫なら B は 17 の先着ボーナス +1 を得る（差は収穫済みフラグだけ）", () => {
    const r = endPlayerTurn(afterArrival(false))
    expect(eventsOfKind(r.events, "FirstArrivalIncomeGranted")).toEqual([expect.objectContaining({ tileId: 17, amount: 1 })])
    expect(r.state.treasury.B).toBe(7)
  })
  it("B の手番終了で次ターンへ進むと収穫済みが解除される", () => {
    const s = end(afterArrival(true))
    expect(Object.values(s.tiles).some((t) => t.harvestedThisTurn)).toBe(false)
    expect(s).toMatchObject({ turn: 2, activePlayer: "A" })
  })
})

describe("7×7: 首都陥落時は生産・回復をしない", () => {
  it("A0 が B 首都 45 に停まって手番を終えると、先着の +1 だけで安定生産も自動回復も起きない", () => {
    let s = withRemoved(withRemoved(init(), "B0"), "B1")
    s = withUnit(s, "A0", { pos: 45, hp: 2, visitedThisTurn: [45], stationedAtTurnStart: 45 })
    s = resupplied(s)
    const r = endPlayerTurn(s)
    expect(r.state).toMatchObject({ status: "Finished", winner: "WinnerA", victoryReason: "CapitalFall" })
    expect(eventsOfKind(r.events, "StableProductionCollected")).toEqual([])
    expect(eventsOfKind(r.events, "UnitAutoHealed")).toEqual([])
    expect(r.state.units.A0.hp).toBe(2)
    expect(r.state.treasury.A).toBe(1)
    expect(r.state.tiles[2].harvestedThisTurn).toBe(false)
    expect(kinds(r.events).at(-1)).toBe("GameEnded")
  })
  it("対照: 首都が無事なら同じ盤・同じ手番末に安定生産と回復が起きる", () => {
    const s = withUnit(init(), "A0", { hp: 2 })
    const r = endPlayerTurn(s)
    expect(eventsOfKind(r.events, "StableProductionCollected")).toHaveLength(1)
    expect(r.state.units.A0.hp).toBe(3)
  })
})

describe("7×7: 経済勝利と同時達成の Draw", () => {
  const A_TILES = [0, 1, 2, 3, 4, 5, 6, 7] // 行0 全7マス＋7（接続8マス）
  const B_TILES = [41, 42, 43, 44, 45, 46, 47, 48]
  const aSide = (treasury: number): EngineState => {
    const owners: Record<TileId, PlayerId | null> = { 9: null, ...Object.fromEntries(A_TILES.map((id): [TileId, PlayerId] => [id, "A"])) }
    return { ...own(init(), owners), treasury: { A: treasury, B: 0 } }
  }
  it("接続8マスで、手番末の安定生産 +16 を足して国庫がちょうど36なら EconomicVictory", () => {
    const r = endPlayerTurn(aSide(20))
    expect(r.state.treasury.A).toBe(36)
    expect(r.state).toMatchObject({ status: "Finished", winner: "WinnerA", victoryReason: "EconomicVictory" })
    expect(eventsOfKind(r.events, "GameEnded")[0]).toMatchObject({ winner: "WinnerA", victoryReason: "EconomicVictory" })
  })
  it("国庫が1足りなければ続行する（35）", () => {
    expect(endPlayerTurn(aSide(19)).state).toMatchObject({ status: "Playing", winner: "NoWinner" })
  })
  it("接続が7マスなら国庫が足りていても続行する", () => {
    let s = aSide(40)
    s = own(s, { 7: null })
    const r = endPlayerTurn(s)
    expect(r.state.connectedTiles.A).toHaveLength(7)
    expect(r.state.status).toBe("Playing")
  })
  it("同じ手番末に両者が条件を満たすなら Draw（B は 41〜48 の接続8マスと国庫36）", () => {
    const owners: Record<TileId, PlayerId | null> = { 37: null, ...Object.fromEntries(B_TILES.map((id): [TileId, PlayerId] => [id, "B"])) }
    const s = { ...own(aSide(20), owners), treasury: { A: 20, B: 36 } }
    expect(s.connectedTiles.B).toHaveLength(8)
    const r = endPlayerTurn(s)
    expect(r.state).toMatchObject({ status: "Finished", winner: "Draw", victoryReason: "Draw" })
  })
  it("経済勝利が決まった手番では、10T 末でも VP 判定より経済勝利が優先される", () => {
    let s = aSide(20)
    s = { ...s, turn: 10, activePlayer: "B" } // 10T の B の手番終了で、B 側が経済勝利を満たす
    const owners: Record<TileId, PlayerId | null> = { 37: null, ...Object.fromEntries(B_TILES.map((id): [TileId, PlayerId] => [id, "B"])) }
    s = { ...own(s, owners), treasury: { A: 0, B: 20 }, units: { ...s.units } }
    const r = endPlayerTurn(s)
    expect(r.state).toMatchObject({ winner: "WinnerB", victoryReason: "EconomicVictory" })
  })
})

describe("7×7: 10T の正式 VP 決着と3段タイブレーク", () => {
  /**
   * 10T 目の B の手番終了。収入・先着・回復は出ないようにして、勢力ごとの領有と国庫・撃破数を指定する。
   * A の自領 = A_OWN（部隊は 3・2）、B の自領 = B_OWN（部隊は 45・44）。
   */
  function finalTurn(spec: {
    aOwn?: TileId[]
    bOwn?: TileId[]
    treasury: [number, number]
    defeated?: [number, number]
    turn?: number
  }): EngineState {
    const aOwn = spec.aOwn ?? [2, 3, 9]
    const bOwn = spec.bOwn ?? [37, 44, 45]
    let s = init({ connectedIncome: 0, enclaveIncome: 0, firstArrivalIncome: 0, healAmount: 0 })
    s = end(endBoth(s)) // 2T の B の手番へ回す（B の部隊は手番開始の形）。以降の領有・国庫・撃破数を書き換える
    const owners: Record<TileId, PlayerId | null> = {}
    for (const id of Object.keys(s.tiles).map(Number)) owners[id] = null
    for (const id of aOwn) owners[id] = "A"
    for (const id of bOwn) owners[id] = "B"
    s = own(s, owners)
    return {
      ...s,
      turn: spec.turn ?? 10,
      treasury: { A: spec.treasury[0], B: spec.treasury[1] },
      defeatedEnemyCount: { A: spec.defeated?.[0] ?? 0, B: spec.defeated?.[1] ?? 0 },
    }
  }
  const outcome = (s: EngineState) => {
    const r = endPlayerTurn(s)
    if (!r.ok) throw new Error(r.reason)
    return r.state
  }

  it("前提: 組み立てた局面は B の手番で、VP 決着前は進行中", () => {
    const s = finalTurn({ treasury: [0, 0], turn: 9 })
    expect(s).toMatchObject({ activePlayer: "B", status: "Playing" })
    expect(outcome(s)).toMatchObject({ status: "Playing", turn: 10, activePlayer: "A" })
  })
  it("10T 目の A の手番終了では VP 決着しない", () => {
    let s = finalTurn({ treasury: [0, 0] })
    s = { ...s, activePlayer: "A" }
    expect(outcome(resupplied(s)).status).toBe("Playing")
  })
  it("第1段: VP 合計が多い側が勝つ（A: 接続3×4＋資金5 = 17、B: 接続3×4 = 12）", () => {
    const f = outcome(finalTurn({ treasury: [5, 0] }))
    expect(f).toMatchObject({ status: "Finished", winner: "WinnerA", victoryReason: "VpVictory", turn: 10 })
    expect(f.vpBreakdown?.A.total).toBe(17)
    expect(f.vpBreakdown?.B.total).toBe(12)
  })
  it("撃破数は1体4点: B の撃破2体（8点）が A の資金5を上回って B が勝つ", () => {
    const f = outcome(finalTurn({ treasury: [5, 0], defeated: [0, 2] }))
    expect(f).toMatchObject({ winner: "WinnerB", victoryReason: "VpVictory" })
    expect(f.vpBreakdown?.B.defeatedEnemies).toBe(8)
  })
  it("第2段: VP が同点なら接続領土数が多い側（A: 接続3＝12、B: 接続2＝8＋資金4＝12）", () => {
    const f = outcome(finalTurn({ bOwn: [44, 45], treasury: [0, 4] }))
    expect(f.vpBreakdown?.A.total).toBe(12)
    expect(f.vpBreakdown?.B.total).toBe(12)
    expect(f).toMatchObject({ winner: "WinnerA", victoryReason: "VpVictory" })
  })
  it("第3段: VP も接続領土数も同じなら所持資金が多い側（A: 資金4、B: 撃破1＝4点）", () => {
    const a = outcome(finalTurn({ treasury: [4, 0], defeated: [0, 1] }))
    expect(a.vpBreakdown?.A.total).toBe(a.vpBreakdown?.B.total)
    expect(a).toMatchObject({ winner: "WinnerA", victoryReason: "VpVictory" })
    const b = outcome(finalTurn({ treasury: [0, 4], defeated: [1, 0] }))
    expect(b).toMatchObject({ winner: "WinnerB", victoryReason: "VpVictory" })
  })
  it("完全同点は Draw（理由も Draw）", () => {
    const f = outcome(finalTurn({ treasury: [3, 3] }))
    expect(f).toMatchObject({ status: "Finished", winner: "Draw", victoryReason: "Draw" })
  })
  it("決着後は VP 内訳が残り、GameEnded の内訳・資金・接続数と一致し、以後の操作は拒否される", () => {
    const r = endPlayerTurn(finalTurn({ treasury: [5, 0] }))
    const ended = eventsOfKind(r.events, "GameEnded")[0]
    expect(ended).toMatchObject({ connectedCounts: { A: 3, B: 3 }, treasury: { A: 5, B: 0 } })
    expect(ended.vpBreakdown).toEqual(r.state.vpBreakdown)
    expect(endPlayerTurn(r.state)).toMatchObject({ ok: false, reason: "GameFinished", events: [] })
    expect(attackUnit(r.state, "A0", 4)).toMatchObject({ ok: false, reason: "GameFinished" })
  })
})
