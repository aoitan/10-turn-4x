// M3-T02b: 経済（先着ボーナス・安定生産・二重収穫防止）・自動回復・経済勝利・10T VP 決着・解決パイプライン統合。
// 根拠: decision-log §7 M3-02〜M3-05、formal/f3_economy_turn.qnt の endWith（①〜⑧）。
import { describe, expect, it } from "vitest"
import { attackUnit, createInitialState, endPlayerTurn, stepUnit } from "../../src/core/engine.ts"
import type { CommandResult, EngineState } from "../../src/core/engine.ts"
import {
  applyAutoHeal,
  collectStableProduction,
  grantFirstArrivalIncome,
  resetHarvestedForNewTurn,
} from "../../src/core/economy.ts"
import type { GameEvent, GameEventBody } from "../../src/core/events.ts"
import { buildCustomGraph } from "../../src/core/map-graph.ts"
import type { BoardPreset } from "../../src/core/map-graph.ts"

import type { RuleConfig } from "../../src/core/ruleset.ts"
import {
  computeVpBreakdown,
  evaluateCapitalFall,
  evaluateEconomicVictory,
  evaluateTurnLimitVp,
} from "../../src/core/victory.ts"
import { OFF_BOARD } from "../../src/core/types.ts"
import type { PlayerId, Terrain, TileId, TileState, TurnUnit, UnitId } from "../../src/core/types.ts"
import { createM3RuleConfig } from "./helpers/m3-config.ts"

// ---- 試験盤面 ----
//   0(A首都) - 1 - 2 - 3 - 4 - 5 - 6 - 7(B首都)、8 は 3 に隣接する海。
const TERRAIN: readonly Terrain[] = ["Land", "Land", "Land", "Land", "Land", "Land", "Land", "Land", "Sea"]
const LINE: BoardPreset = {
  boardId: "grid2x4_hex",
  label: "試験用 8マス直線＋海",
  graph: buildCustomGraph({
    terrain: TERRAIN,
    edges: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [3, 8]],
  }),
  capitals: { A: 0, B: 7 },
  initialOwners: new Map(TERRAIN.map((_, id): [TileId, PlayerId | null] => [id, id <= 1 ? "A" : id === 6 || id === 7 ? "B" : null])),
  initialUnits: { A0: 0, A1: 1, B0: 7, B1: 6 },
  mirrorMap: null,
}

const init = (overrides: Partial<RuleConfig> = {}): EngineState =>
  createInitialState("grid2x4_hex", createM3RuleConfig(overrides), LINE)

type UnitPatch = Partial<Pick<TurnUnit, "pos" | "hp" | "mp">>
interface Patch {
  readonly owners?: Readonly<Record<TileId, PlayerId | null>>
  readonly harvested?: readonly TileId[]
  readonly units?: Partial<Record<UnitId, UnitPatch>>
  readonly treasury?: Partial<Record<PlayerId, number>>
  readonly defeated?: Partial<Record<PlayerId, number>>
  readonly activePlayer?: PlayerId
  readonly turn?: number
}

/** 指示どおりに書き換えた状態（凍結しない）。手番中の部隊は手番開始の形にそろえる。 */
function craft(base: EngineState, patch: Patch): EngineState {
  const activePlayer = patch.activePlayer ?? base.activePlayer
  const tiles: Record<TileId, TileState> = {}
  for (const tile of Object.values(base.tiles)) {
    const owner = patch.owners !== undefined && Object.hasOwn(patch.owners, tile.id) ? patch.owners[tile.id] : tile.owner
    tiles[tile.id] = { ...tile, owner: owner ?? null, harvestedThisTurn: patch.harvested?.includes(tile.id) ?? tile.harvestedThisTurn }
  }
  const units = {} as Record<UnitId, TurnUnit>
  for (const unit of Object.values(base.units)) {
    const p = patch.units?.[unit.id] ?? {}
    const pos = p.pos ?? unit.pos
    const hp = p.hp ?? unit.hp
    const mine = unit.owner === activePlayer && hp > 0
    units[unit.id] = {
      ...unit,
      pos: hp > 0 ? pos : OFF_BOARD,
      hp,
      mp: mine ? (p.mp ?? base.config.moveLimit) : 0,
      actedThisTurn: false,
      hasMovedThisTurn: false,
      visitedThisTurn: mine ? [pos] : [],
      stationedAtTurnStart: hp > 0 ? pos : OFF_BOARD,
    }
  }
  return {
    ...base,
    activePlayer,
    turn: patch.turn ?? base.turn,
    remainingSlots: base.config.slotsPerTurn,
    tiles,
    units,
    treasury: { ...base.treasury, ...patch.treasury },
    defeatedEnemyCount: { ...base.defeatedEnemyCount, ...patch.defeated },
  }
}

function ok(result: CommandResult): { state: EngineState; events: readonly GameEvent[] } {
  if (!result.ok) throw new Error(`拒否された: ${result.reason} ${result.detail ?? ""}`)
  return result
}

const kinds = (events: readonly GameEvent[]): string[] => events.map((e) => e.kind)
const harvestedIds = (s: EngineState): TileId[] =>
  Object.values(s.tiles).filter((t) => t.harvestedThisTurn).map((t) => t.id)

class Sink {
  readonly events: GameEventBody[] = []
  push(event: GameEventBody): void {
    this.events.push(event)
  }
}

// ---- 初期状態 ----

describe("初期状態の M3 項目", () => {
  it("国庫・補給接続・撃破数・VP内訳・収穫済みの初期値", () => {
    const s = init({ initialTreasury: 3 })
    expect(s.treasury).toEqual({ A: 3, B: 3 })
    expect(s.connectedTiles).toEqual({ A: [0, 1], B: [6, 7] })
    expect(s.defeatedEnemyCount).toEqual({ A: 0, B: 0 })
    expect(s.vpBreakdown).toBeNull()
    expect(harvestedIds(s)).toEqual([])
  })

  it("新しい項目まで凍結されている", () => {
    const s = init()
    expect(Object.isFrozen(s.treasury)).toBe(true)
    expect(Object.isFrozen(s.connectedTiles)).toBe(true)
    expect(Object.isFrozen(s.connectedTiles.A)).toBe(true)
    expect(Object.isFrozen(s.defeatedEnemyCount)).toBe(true)
  })
})

// ---- economy.ts 単体 ----

describe("economy.ts の純粋関数", () => {
  const base = init()

  it("grantFirstArrivalIncome: 未収穫の陸マスに +firstArrivalIncome、収穫済みにしてイベントを出す", () => {
    const sink = new Sink()
    const r = grantFirstArrivalIncome(base.tiles, 2, "A1", "A", base.treasury, base.config, sink)
    expect(r.treasury).toEqual({ A: 1, B: 0 })
    expect(r.tiles[2].harvestedThisTurn).toBe(true)
    expect(sink.events).toEqual([
      { kind: "FirstArrivalIncomeGranted", player: "A", tileId: 2, unitId: "A1", amount: 1, newTreasury: 1 },
    ])
    expect(base.tiles[2].harvestedThisTurn).toBe(false)
  })

  it("grantFirstArrivalIncome: 収穫済みのマスや陸でないマスには何も与えない（P-06）", () => {
    const harvested = craft(base, { harvested: [2] })
    const sink = new Sink()
    const r1 = grantFirstArrivalIncome(harvested.tiles, 2, "A1", "A", base.treasury, base.config, sink)
    const r2 = grantFirstArrivalIncome(base.tiles, 8, "A1", "A", base.treasury, base.config, sink)
    expect(r1.treasury).toEqual({ A: 0, B: 0 })
    expect(r2.treasury).toEqual({ A: 0, B: 0 })
    expect(r2.tiles[8].harvestedThisTurn).toBe(false)
    expect(sink.events).toEqual([])
  })

  it("collectStableProduction: 接続 +2 / 飛び地 +1 を昇順の内訳で記録し、受けたマスを収穫済みにする", () => {
    // A は 0〜3 を領有するが 2 に B の部隊がいるので、2・3 は飛び地。1 は収穫済み。
    const s = craft(base, { owners: { 2: "A", 3: "A" }, harvested: [1], units: { B1: { pos: 2 } } })
    const sink = new Sink()
    const connected = { A: [0, 1], B: [6, 7] }
    const r = collectStableProduction(s.tiles, connected, "A", { A: 5, B: 0 }, s.config, sink)
    expect(r.treasury).toEqual({ A: 5 + 2 + 1 + 1, B: 0 })
    expect(harvestedIds({ ...s, tiles: r.tiles })).toEqual([0, 1, 2, 3])
    expect(sink.events).toEqual([
      {
        kind: "StableProductionCollected",
        player: "A",
        connectedCount: 1,
        enclaveCount: 2,
        connectedTileIds: [0],
        enclaveTileIds: [2, 3],
        totalAmount: 4,
        newTreasury: 9,
      },
    ])
  })

  it("collectStableProduction: 対象マスがなく収入 0 ならイベントを出さない", () => {
    const s = craft(base, { harvested: [0, 1] })
    const sink = new Sink()
    const r = collectStableProduction(s.tiles, s.connectedTiles, "A", s.treasury, s.config, sink)
    expect(r.treasury).toEqual(s.treasury)
    expect(sink.events).toEqual([])
  })

  it("applyAutoHeal: 手番勢力の接続自領にいる負傷部隊だけ回復し、上限は initialHp", () => {
    const s = craft(base, { owners: { 3: "A" }, units: { A0: { hp: 2 }, A1: { pos: 3, hp: 3 }, B0: { hp: 1 } } })
    const sink = new Sink()
    // 3 は飛び地扱い（接続に含めない）。
    const units = applyAutoHeal(s.units, { A: [0, 1], B: [6, 7] }, "A", s.config, sink)
    expect(units.A0.hp).toBe(3)
    expect(units.A1.hp).toBe(3)
    expect(units.B0.hp).toBe(1)
    expect(sink.events).toEqual([{ kind: "UnitAutoHealed", unitId: "A0", owner: "A", tileId: 0, amount: 1, newHp: 3 }])

    const big = new Sink()
    const capped = applyAutoHeal(s.units, { A: [0, 1], B: [6, 7] }, "A", createM3RuleConfig({ healAmount: 3 }), big)
    expect(capped.A0.hp).toBe(4)
    expect(big.events[0]).toMatchObject({ unitId: "A0", amount: 2, newHp: 4 })
  })

  it("applyAutoHeal: healAmount 0 なら何も起きない（イベントも出さない）", () => {
    const s = craft(base, { units: { A0: { hp: 2 } } })
    const sink = new Sink()
    const units = applyAutoHeal(s.units, s.connectedTiles, "A", createM3RuleConfig({ healAmount: 0 }), sink)
    expect(units.A0.hp).toBe(2)
    expect(sink.events).toEqual([])
  })

  it("resetHarvestedForNewTurn: 全マスの収穫済みを解除する", () => {
    const s = craft(base, { harvested: [0, 1, 5] })
    expect(harvestedIds({ ...s, tiles: resetHarvestedForNewTurn(s.tiles) })).toEqual([])
  })
})

// ---- victory.ts 単体 ----

describe("victory.ts の判定", () => {
  const base = init()

  it("evaluateCapitalFall: 片方陥落は CapitalFall、両方陥落は Draw（D-06）", () => {
    expect(evaluateCapitalFall(craft(base, { owners: { 7: "A" } }).tiles, LINE.capitals)).toMatchObject({ winner: "WinnerA", victoryReason: "CapitalFall" })
    expect(evaluateCapitalFall(craft(base, { owners: { 0: "B" } }).tiles, LINE.capitals)).toMatchObject({ winner: "WinnerB", victoryReason: "CapitalFall" })
    expect(evaluateCapitalFall(craft(base, { owners: { 0: "B", 7: "A" } }).tiles, LINE.capitals)).toMatchObject({ winner: "Draw", victoryReason: "Draw" })
    expect(evaluateCapitalFall(base.tiles, LINE.capitals).status).toBe("Playing")
  })

  it("evaluateEconomicVictory: 接続マス数と国庫の両方が閾値以上で勝利。両方達成は Draw", () => {
    const config = createM3RuleConfig({ economicVictoryTiles: 2, economicVictoryTreasury: 10 })
    const conn = { A: [0, 1], B: [7] }
    expect(evaluateEconomicVictory(conn, { A: 10, B: 99 }, config)).toMatchObject({ status: "Finished", winner: "WinnerA", victoryReason: "EconomicVictory" })
    expect(evaluateEconomicVictory(conn, { A: 9, B: 99 }, config).status).toBe("Playing")
    expect(evaluateEconomicVictory({ A: [0, 1], B: [6, 7] }, { A: 10, B: 10 }, config)).toMatchObject({ winner: "Draw", victoryReason: "Draw" })
    expect(evaluateEconomicVictory({ A: [0], B: [6, 7] }, { A: 10, B: 10 }, config)).toMatchObject({ winner: "WinnerB", victoryReason: "EconomicVictory" })
  })

  it("computeVpBreakdown: 接続×4・飛び地×2・資金×1・撃破×4 の内訳と合計", () => {
    const s = craft(base, { owners: { 2: "A", 4: "A" } })
    const vp = computeVpBreakdown(s.tiles, { A: [0, 1, 2], B: [6, 7] }, { A: 5, B: 3 }, { A: 1, B: 2 }, s.config)
    expect(vp.A).toEqual({ connectedTiles: 12, enclaveTiles: 2, treasury: 5, defeatedEnemies: 4, facilities: 0, science: 0, ruinsExplored: 0, techs: 0, total: 23 })
    expect(vp.B).toEqual({ connectedTiles: 8, enclaveTiles: 0, treasury: 3, defeatedEnemies: 8, facilities: 0, science: 0, ruinsExplored: 0, techs: 0, total: 19 })
  })

  describe("evaluateTurnLimitVp（VP → 接続領土数 → 所持資金 → Draw）", () => {
    const config = createM3RuleConfig({ maxTurns: 10 })
    const judge = (
      owners: Readonly<Record<TileId, PlayerId | null>>,
      conn: Readonly<Record<PlayerId, readonly TileId[]>>,
      treasury: Readonly<Record<PlayerId, number>>,
      defeated: Readonly<Record<PlayerId, number>> = { A: 0, B: 0 },
    ) => evaluateTurnLimitVp(craft(base, { owners }).tiles, conn, treasury, defeated, "B", 10, config)

    it("B 手番かつ turn >= maxTurns のときだけ判定する", () => {
      const s = base
      expect(evaluateTurnLimitVp(s.tiles, s.connectedTiles, s.treasury, s.defeatedEnemyCount, "A", 10, config).status).toBe("Playing")
      expect(evaluateTurnLimitVp(s.tiles, s.connectedTiles, s.treasury, s.defeatedEnemyCount, "B", 9, config).status).toBe("Playing")
      expect(evaluateTurnLimitVp(s.tiles, s.connectedTiles, s.treasury, s.defeatedEnemyCount, "B", 10, config).status).toBe("Finished")
    })

    it("1段目: VP 合計が多い側の VpVictory", () => {
      expect(judge({}, { A: [0, 1], B: [6, 7] }, { A: 0, B: 0 }, { A: 1, B: 0 })).toMatchObject({ winner: "WinnerA", victoryReason: "VpVictory" })
      expect(judge({}, { A: [0, 1], B: [6, 7] }, { A: 0, B: 1 })).toMatchObject({ winner: "WinnerB", victoryReason: "VpVictory" })
    })

    it("2段目: VP 同点なら接続領土数が多い側（接続1＋飛び地2 対 接続2）", () => {
      // A は 0・1・2 を領有し接続は 0 だけ: 4 + 2*2 = 8、B: 2*4 = 8。接続数 A1 < B2。
      expect(judge({ 2: "A" }, { A: [0], B: [6, 7] }, { A: 0, B: 0 })).toMatchObject({ winner: "WinnerB", victoryReason: "VpVictory" })
      expect(judge({ 5: "B" }, { A: [0, 1], B: [7] }, { A: 0, B: 0 })).toMatchObject({ winner: "WinnerA", victoryReason: "VpVictory" })
    })

    it("3段目: VP・接続数とも同点なら所持資金が多い側（A は飛び地1、B は資金+2）", () => {
      // A: 8 + 2 + 0 = 10、B: 8 + 0 + 2 = 10。接続 2 対 2。資金 0 < 2。
      expect(judge({ 3: "A" }, { A: [0, 1], B: [6, 7] }, { A: 0, B: 2 })).toMatchObject({ winner: "WinnerB", victoryReason: "VpVictory" })
      expect(judge({ 4: "B" }, { A: [0, 1], B: [6, 7] }, { A: 2, B: 0 })).toMatchObject({ winner: "WinnerA", victoryReason: "VpVictory" })
    })

    it("完全同点は Draw", () => {
      expect(judge({}, { A: [0, 1], B: [6, 7] }, { A: 3, B: 3 }, { A: 1, B: 1 })).toMatchObject({ status: "Finished", winner: "Draw", victoryReason: "Draw" })
    })
  })
})

// ---- 手番終了の解決順序（M3-05 ①〜⑧） ----

describe("EndPlayerTurn の解決順序（M3-05）", () => {
  it("移動しなければ安定生産だけ（接続2マス × 2）。イベントは 安定生産 → 手番終了 → 交代", () => {
    const { state, events } = ok(endPlayerTurn(init()))
    expect(kinds(events)).toEqual(["StableProductionCollected", "PlayerTurnEnded", "TurnAdvanced"])
    expect(state.treasury).toEqual({ A: 4, B: 0 })
    expect(harvestedIds(state)).toEqual([0, 1])
    expect(state.vpBreakdown).toBeNull()
  })

  it("新規領有マスは先着 +1 だけを得て、同じ手番の安定生産からは外れる（P-07）", () => {
    const moved = ok(stepUnit(init(), "A1", 2)).state
    const { state, events } = ok(endPlayerTurn(moved))
    expect(kinds(events)).toEqual([
      "TilesCapturedAtTurnEnd",
      "FirstArrivalIncomeGranted",
      "StableProductionCollected",
      "PlayerTurnEnded",
      "TurnAdvanced",
    ])
    const stable = events.find((e) => e.kind === "StableProductionCollected")
    expect(stable).toMatchObject({ connectedTileIds: [0, 1], enclaveTileIds: [], totalAmount: 4, newTreasury: 5 })
    expect(state.treasury.A).toBe(5)
    expect(state.connectedTiles.A).toEqual([0, 1, 2])
    expect(harvestedIds(state)).toEqual([0, 1, 2])
  })

  it("B の手番終了で次ターンへ進むときに収穫済みを全解除する。A の手番終了では解除しない", () => {
    const afterA = ok(endPlayerTurn(init())).state
    expect(afterA.turn).toBe(1)
    expect(harvestedIds(afterA)).toEqual([0, 1])
    const afterB = ok(endPlayerTurn(afterA)).state
    expect(afterB.turn).toBe(2)
    expect(afterB.treasury).toEqual({ A: 4, B: 4 })
    expect(harvestedIds(afterB)).toEqual([])
  })

  it("同じターンに A が収穫したマスを B が奪っても、先着も安定生産も得ない（M3-02）", () => {
    // ターン1の B 手番。3 は A がこのターンに先着で収穫済み、B1 が滞在して奪う。
    const s = craft(init(), { activePlayer: "B", owners: { 3: "A" }, harvested: [0, 1, 3], units: { A1: { hp: 0 }, B1: { pos: 3 } } })
    const { state, events } = ok(endPlayerTurn(s))
    expect(state.tiles[3].owner).toBe("B")
    expect(events.filter((e) => e.kind === "FirstArrivalIncomeGranted")).toEqual([])
    const stable = events.find((e) => e.kind === "StableProductionCollected")
    expect(stable).toMatchObject({ connectedTileIds: [6, 7], enclaveTileIds: [], totalAmount: 4 })
    expect(state.treasury.B).toBe(4)
    // B 手番の後なので次ターンで解除される。
    expect(state.turn).toBe(2)
    expect(harvestedIds(state)).toEqual([])
  })

  it("飛び地は +1。敵部隊が経路を塞ぐと接続から外れる", () => {
    const s = craft(init(), { owners: { 2: "A", 3: "A" }, units: { B1: { pos: 2 } } })
    const { state, events } = ok(endPlayerTurn(s))
    expect(state.connectedTiles.A).toEqual([0, 1])
    expect(events.find((e) => e.kind === "StableProductionCollected")).toMatchObject({
      connectedTileIds: [0, 1],
      enclaveTileIds: [2, 3],
      totalAmount: 6,
    })
  })

  it("自動回復: 接続自領は +1、飛び地・海・満タンは回復しない。相手の部隊も回復しない", () => {
    const config = { seaPassable: true }
    // A0 は首都（接続）で HP2、A1 は海 8 で HP2。B0 は自首都で HP1（A の手番なので回復しない）。
    const sea = craft(init(config), { units: { A0: { hp: 2 }, A1: { pos: 8, hp: 2 }, B0: { hp: 1 } } })
    const r1 = ok(endPlayerTurn(sea))
    expect(r1.state.units.A0.hp).toBe(3)
    expect(r1.state.units.A1.hp).toBe(2)
    expect(r1.state.units.B0.hp).toBe(1)
    expect(r1.events.filter((e) => e.kind === "UnitAutoHealed")).toEqual([
      expect.objectContaining({ unitId: "A0", tileId: 0, amount: 1, newHp: 3 }),
    ])
    // 飛び地: A1 は A 領 3 にいるが、B1 が 2 を塞ぐ。
    const enclave = craft(init(), { owners: { 3: "A" }, units: { A1: { pos: 3, hp: 2 }, B1: { pos: 2 } } })
    const r2 = ok(endPlayerTurn(enclave))
    expect(r2.state.connectedTiles.A).not.toContain(3)
    expect(r2.state.units.A1.hp).toBe(2)
    // 満タンならイベントなし。
    expect(ok(endPlayerTurn(init())).events.some((e) => e.kind === "UnitAutoHealed")).toBe(false)
  })

  it("この手番に新規領有した接続マスでも回復する（②の再計算の後に⑤）", () => {
    const s = craft(init(), { units: { A1: { pos: 2, hp: 2 } } })
    const { state, events } = ok(endPlayerTurn(s))
    expect(state.connectedTiles.A).toEqual([0, 1, 2])
    expect(state.units.A1.hp).toBe(3)
    expect(kinds(events)).toEqual([
      "TilesCapturedAtTurnEnd",
      "FirstArrivalIncomeGranted",
      "StableProductionCollected",
      "UnitAutoHealed",
      "PlayerTurnEnded",
      "TurnAdvanced",
    ])
  })

  it("③首都陥落で決着したら安定生産・回復をしない（先着は①なので付く）", () => {
    const s = craft(init(), { units: { A0: { hp: 2 }, A1: { pos: 7, hp: 2 }, B0: { pos: 5 } } })
    const { state, events } = ok(endPlayerTurn(s))
    expect(kinds(events)).toEqual(["TilesCapturedAtTurnEnd", "FirstArrivalIncomeGranted", "PlayerTurnEnded", "GameEnded"])
    expect(state).toMatchObject({ status: "Finished", phase: "GameOver", winner: "WinnerA", victoryReason: "CapitalFall", remainingSlots: 0 })
    expect(state.treasury.A).toBe(1)
    expect(state.units.A0.hp).toBe(2)
    expect(state.units.A1.hp).toBe(2)
    expect(harvestedIds(state)).toEqual([7])
    expect(state.vpBreakdown).not.toBeNull()
  })

  it("両首都が陥落していれば Draw（D-06）", () => {
    const s = craft(init(), { owners: { 0: "B" }, units: { A0: { pos: 3 }, A1: { pos: 7 }, B0: { pos: 5 } } })
    const { state } = ok(endPlayerTurn(s))
    expect(state).toMatchObject({ status: "Finished", winner: "Draw", victoryReason: "Draw" })
  })

  it("⑥経済勝利は生産・回復の後に判定する", () => {
    const s = craft(init({ economicVictoryTiles: 2, economicVictoryTreasury: 4 }), { units: { A0: { hp: 2 } } })
    const { state, events } = ok(endPlayerTurn(s))
    expect(kinds(events)).toEqual(["StableProductionCollected", "UnitAutoHealed", "PlayerTurnEnded", "GameEnded"])
    expect(state).toMatchObject({ status: "Finished", winner: "WinnerA", victoryReason: "EconomicVictory", activePlayer: "A", turn: 1 })
    expect(state.units.A0.hp).toBe(3)
  })

  it("⑥A の手番末でも B の達成を判定し、両者同時は Draw", () => {
    const config = { economicVictoryTiles: 2, economicVictoryTreasury: 4 }
    expect(ok(endPlayerTurn(craft(init(config), { treasury: { B: 4 } }))).state).toMatchObject({ winner: "Draw", victoryReason: "Draw" })
    expect(ok(endPlayerTurn(craft(init(config), { treasury: { B: 4 }, harvested: [0, 1] }))).state).toMatchObject({
      winner: "WinnerB",
      victoryReason: "EconomicVictory",
    })
  })

  it("⑥B の手番末の経済勝利ではターンを進めず、収穫済みも解除しない", () => {
    const afterA = ok(endPlayerTurn(init({ economicVictoryTiles: 2, economicVictoryTreasury: 5 }))).state
    const s = craft(afterA, { treasury: { B: 1 } })
    const { state, events } = ok(endPlayerTurn(s))
    expect(state).toMatchObject({ winner: "WinnerB", victoryReason: "EconomicVictory", turn: 1, activePlayer: "B" })
    expect(harvestedIds(state)).toEqual([0, 1, 6, 7])
    expect(kinds(events).at(-1)).toBe("GameEnded")
  })

  it("⑦maxTurns の B 手番末で正式 VP 決着。対称なら Draw、内訳は状態と GameEnded に載る", () => {
    const afterA = ok(endPlayerTurn(init({ maxTurns: 1 }))).state
    expect(afterA.status).toBe("Playing")
    const { state, events } = ok(endPlayerTurn(afterA))
    expect(state).toMatchObject({ status: "Finished", phase: "GameOver", winner: "Draw", victoryReason: "Draw", turn: 1, activePlayer: "B" })
    const vp = { connectedTiles: 8, enclaveTiles: 0, treasury: 4, defeatedEnemies: 0, facilities: 0, science: 0, ruinsExplored: 0, techs: 0, total: 12 }
    expect(state.vpBreakdown).toEqual({ A: vp, B: vp })
    const ended = events.at(-1)
    expect(ended).toMatchObject({
      kind: "GameEnded",
      winner: "Draw",
      victoryReason: "Draw",
      territoryCounts: { A: 2, B: 2 },
      connectedCounts: { A: 2, B: 2 },
      treasury: { A: 4, B: 4 },
      vpBreakdown: { A: vp, B: vp },
    })
    expect(harvestedIds(state)).toEqual([0, 1, 6, 7])
  })

  it("⑦撃破数の差で VpVictory", () => {
    const afterA = ok(endPlayerTurn(init({ maxTurns: 1 }))).state
    const { state } = ok(endPlayerTurn(craft(afterA, { defeated: { B: 1 } })))
    expect(state).toMatchObject({ winner: "WinnerB", victoryReason: "VpVictory" })
    expect(state.vpBreakdown?.B.defeatedEnemies).toBe(4)
  })

  it("⑥経済勝利は⑦VP決着より優先する", () => {
    const afterA = ok(endPlayerTurn(init({ maxTurns: 1, economicVictoryTiles: 2, economicVictoryTreasury: 5 }))).state
    const { state } = ok(endPlayerTurn(craft(afterA, { treasury: { B: 1 }, defeated: { A: 5 } })))
    expect(state).toMatchObject({ winner: "WinnerB", victoryReason: "EconomicVictory" })
  })

  it("⑧未決着の交代で次手番の部隊を開始状態にし、connectedTiles は最終状態と一致する", () => {
    const { state } = ok(endPlayerTurn(ok(stepUnit(init(), "A1", 2)).state))
    expect(state.activePlayer).toBe("B")
    expect(state.units.B0.mp).toBe(state.config.moveLimit)
    expect(state.units.A1.mp).toBe(0)
    expect(state.connectedTiles).toEqual({ A: [0, 1, 2], B: [6, 7] })
  })
})

// ---- 手番中の操作 ----

describe("手番中の補給再計算と撃破数", () => {
  it("StepMove の後に補給接続を再計算する（敵部隊による遮断）", () => {
    const s = craft(init(), { activePlayer: "B", owners: { 2: "A", 3: "A" }, units: { B1: { pos: 4 } } })
    const r1 = ok(stepUnit(s, "B1", 3)).state
    expect(r1.connectedTiles.A).toEqual([0, 1, 2])
    const r2 = ok(stepUnit(r1, "B1", 2)).state
    expect(r2.connectedTiles.A).toEqual([0, 1])
  })

  it("先制撃破は攻撃側の撃破数 +1。進入で敵の補給を遮断する", () => {
    const s = craft(init(), { activePlayer: "B", owners: { 2: "A" }, units: { A1: { pos: 2, hp: 2 }, B1: { pos: 3 } } })
    const { state } = ok(attackUnit(s, "B1", 2))
    expect(state.defeatedEnemyCount).toEqual({ A: 0, B: 1 })
    expect(state.units.B1.pos).toBe(2)
    expect(state.connectedTiles.A).toEqual([0, 1])
  })

  it("先制撃破で遮断していた敵が消えると接続が戻る", () => {
    const s = craft(init(), { owners: { 2: "A", 3: "A" }, units: { B1: { pos: 2, hp: 2 } } })
    const { state } = ok(attackUnit(s, "A1", 2))
    expect(state.defeatedEnemyCount).toEqual({ A: 1, B: 0 })
    expect(state.connectedTiles.A).toEqual([0, 1, 2, 3])
  })

  it("反撃撃破は防衛側の撃破数 +1。攻撃側の消滅で遮断が解ける", () => {
    const s = craft(init(), { activePlayer: "B", owners: { 2: "A", 3: "A" }, units: { B1: { pos: 2, hp: 2 } } })
    const { state } = ok(attackUnit(s, "B1", 1))
    expect(state.units.B1.hp).toBe(0)
    expect(state.defeatedEnemyCount).toEqual({ A: 1, B: 0 })
    expect(state.connectedTiles.A).toEqual([0, 1, 2, 3])
  })

  it("撃破なしなら撃破数は変わらない", () => {
    const s = craft(init(), { units: { A1: { pos: 2 }, B1: { pos: 3 } } })
    const { state } = ok(attackUnit(s, "A1", 3))
    expect(state.defeatedEnemyCount).toEqual({ A: 0, B: 0 })
  })
})

// ---- 凍結と入力の不変 ----

describe("凍結と純粋性", () => {
  const deepFrozen = (value: unknown): boolean => {
    if (value === null || typeof value !== "object") return true
    if (!Object.isFrozen(value)) return false
    return Object.values(value).every(deepFrozen)
  }
  const mutable = (s: EngineState) => ({ ...s, board: null, config: null })
  const stateFrozen = (s: EngineState): boolean =>
    Object.isFrozen(s) && Object.entries(s).every(([key, value]) => key === "board" || key === "config" || deepFrozen(value))

  it("各操作の結果は M3 項目（VP 内訳を含む）まで深く凍結され、入力は書き換わらない", () => {
    const s0 = init({ maxTurns: 1 })
    const before = JSON.stringify(mutable(s0))
    const s1 = ok(stepUnit(s0, "A1", 2))
    const s2 = ok(endPlayerTurn(s1.state))
    const s3 = ok(endPlayerTurn(s2.state))
    expect(JSON.stringify(mutable(s0))).toBe(before)
    for (const r of [s1, s2, s3]) {
      expect(stateFrozen(r.state)).toBe(true)
      expect(deepFrozen(r.events)).toBe(true)
    }
    expect(s3.state.vpBreakdown).not.toBeNull()
  })

  it("決着後の操作は拒否され、状態は同じもの", () => {
    const s = ok(endPlayerTurn(craft(init(), { units: { A1: { pos: 7 }, B0: { pos: 5 } } }))).state
    const r = endPlayerTurn(s)
    expect(r.ok).toBe(false)
    expect(r.state).toBe(s)
  })
})
