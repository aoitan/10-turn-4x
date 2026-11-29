// M3-T02c: M3 で増えた RuleConfig の11個のパラメータが、既定と違う値でエンジンの計算へ伝播すること（マジックナンバー直書きの検出）。
// 盤面は grid2x4_hex（行0: 0海 1陸 2A 3A首都 / 行1: 4B首都 5B 6陸 7海、A0:3 A1:2 B0:4 B1:5）。
import { describe, expect, it } from "vitest"
import { createInitialState, endPlayerTurn, stepUnit } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { eventsOfKind } from "../../src/core/events.ts"
import { M3_RULE_CONFIG } from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import { recomputeAllSupply } from "../../src/core/supply.ts"
import { ok, withRemoved, withTile, withUnit } from "./helpers/t02b-state.ts"
import { createM3RuleConfig } from "./helpers/m3-config.ts"

const initial = (overrides: Partial<RuleConfig> = {}) => createInitialState("grid2x4_hex", createM3RuleConfig(overrides))

/** 補給接続を盤面から計算し直した状態（テストで局面を作ったあとに使う）。 */
const resupplied = (s: EngineState): EngineState => ({
  ...s,
  connectedTiles: recomputeAllSupply(s.board.graph, s.tiles, s.units, s.board.capitals),
})

/** A の手番で、1 は自領の飛び地（2 は中立で切れている）、3（首都）だけが接続。A1 は除く。 */
const enclaveSetup = (overrides: Partial<RuleConfig> = {}): EngineState => {
  let s = withRemoved(initial(overrides), "A1")
  s = withTile(s, 2, { owner: null })
  s = withTile(s, 1, { owner: "A" })
  return resupplied(s)
}

describe("M3 の11パラメータは既定値と違えば結果が変わる", () => {
  it("前提: 11個の既定値は計画の表どおり", () => {
    expect(M3_RULE_CONFIG).toMatchObject({
      initialTreasury: 0, connectedIncome: 2, enclaveIncome: 1, firstArrivalIncome: 1, healAmount: 1,
      economicVictoryTiles: 8, economicVictoryTreasury: 36,
      vpPerConnectedTile: 4, vpPerEnclaveTile: 2, vpPerTreasury: 1, vpPerDefeat: 4,
    })
  })
})

describe("initialTreasury", () => {
  it("両勢力の初期国庫に反映され、手番末の収入はそこへ加算される", () => {
    const s = initial({ initialTreasury: 7 })
    expect(s.treasury).toEqual({ A: 7, B: 7 })
    expect(ok(endPlayerTurn(s)).treasury).toEqual({ A: 7 + 2 * 2, B: 7 })
  })
  it("既定では0", () => {
    expect(initial().treasury).toEqual({ A: 0, B: 0 })
  })
})

describe("connectedIncome", () => {
  it("接続自国陸マス（2・3）の数だけ、設定値が手番末に入る", () => {
    for (const income of [0, 1, 2, 5]) {
      const r = endPlayerTurn(initial({ connectedIncome: income }))
      expect(r.state.treasury.A).toBe(2 * income)
      const events = eventsOfKind(r.events, "StableProductionCollected")
      if (income === 0) expect(events).toHaveLength(0)
      else expect(events[0]).toMatchObject({ connectedCount: 2, enclaveCount: 0, totalAmount: 2 * income })
    }
  })
})

describe("enclaveIncome", () => {
  it("飛び地1マスの収入だけが設定値になる（接続分は connectedIncome）", () => {
    for (const income of [0, 1, 4]) {
      const r = endPlayerTurn(enclaveSetup({ enclaveIncome: income, connectedIncome: 3 }))
      expect(r.state.treasury.A).toBe(3 + income) // 3 は接続 1 マス（首都）
      if (income > 0) {
        expect(eventsOfKind(r.events, "StableProductionCollected")[0]).toMatchObject({
          connectedTileIds: [3], enclaveTileIds: [1], totalAmount: 3 + income,
        })
      }
    }
  })
})

describe("firstArrivalIncome", () => {
  it("新規領有した陸マス 6 の先着ボーナスが設定値になる", () => {
    for (const bonus of [0, 1, 3]) {
      const s = ok(stepUnit(initial({ firstArrivalIncome: bonus, connectedIncome: 0, enclaveIncome: 0 }), "A0", 6))
      const r = endPlayerTurn(s)
      expect(r.state.treasury.A).toBe(bonus)
      expect(eventsOfKind(r.events, "FirstArrivalIncomeGranted")).toEqual([
        expect.objectContaining({ tileId: 6, amount: bonus, newTreasury: bonus }),
      ])
    }
  })
})

describe("healAmount", () => {
  const hurt = (healAmount: number): EngineState => withUnit(initial({ healAmount }), "A0", { hp: 1 })
  it("接続自国領にいる部隊の回復量になる（0 なら回復しない）", () => {
    expect(ok(endPlayerTurn(hurt(0))).units.A0.hp).toBe(1)
    expect(ok(endPlayerTurn(hurt(1))).units.A0.hp).toBe(2)
    expect(ok(endPlayerTurn(hurt(2))).units.A0.hp).toBe(3)
  })
  it("回復イベントの amount・newHp も設定値に従い、上限は initialHp", () => {
    const r2 = endPlayerTurn(hurt(2))
    expect(eventsOfKind(r2.events, "UnitAutoHealed")).toEqual([expect.objectContaining({ unitId: "A0", amount: 2, newHp: 3 })])
    const r9 = endPlayerTurn(hurt(9))
    expect(r9.state.units.A0.hp).toBe(4)
    expect(eventsOfKind(r9.events, "UnitAutoHealed")).toEqual([expect.objectContaining({ amount: 3, newHp: 4 })])
  })
})

describe("economicVictoryTiles / economicVictoryTreasury", () => {
  // A は手番末に 2・3 の接続2マスから 2×2 = 4 を得る。
  const end = (overrides: Partial<RuleConfig>) => endPlayerTurn(initial(overrides)).state
  it("接続2マス・国庫4で達成する設定なら経済勝利になる", () => {
    expect(end({ economicVictoryTiles: 2, economicVictoryTreasury: 4 })).toMatchObject({
      status: "Finished", winner: "WinnerA", victoryReason: "EconomicVictory",
    })
  })
  it("必要接続数を1つ上げると達成しない（economicVictoryTiles）", () => {
    expect(end({ economicVictoryTiles: 3, economicVictoryTreasury: 4 }).status).toBe("Playing")
  })
  it("必要国庫を1つ上げると達成しない（economicVictoryTreasury）", () => {
    expect(end({ economicVictoryTiles: 2, economicVictoryTreasury: 5 }).status).toBe("Playing")
  })
  it("既定値（8・36）では初手では達成しない", () => {
    expect(end({}).status).toBe("Playing")
  })
})

describe("vpPerConnectedTile / vpPerEnclaveTile / vpPerTreasury / vpPerDefeat", () => {
  /** B の手番で maxTurns = 1 の最終手番。A は 3 が接続、1 が飛び地、国庫3、撃破2。B は 4・5 が接続。収入と回復は止める。 */
  const finalTurn = (overrides: Partial<RuleConfig>): EngineState => {
    const config = { maxTurns: 1, connectedIncome: 0, enclaveIncome: 0, firstArrivalIncome: 0, ...overrides }
    let s = ok(endPlayerTurn(initial(config)))
    s = withTile(s, 2, { owner: null })
    s = withTile(s, 1, { owner: "A" })
    return resupplied({ ...s, treasury: { A: 3, B: 0 }, defeatedEnemyCount: { A: 2, B: 0 } })
  }
  const vpA = (overrides: Partial<RuleConfig>) => {
    const r = endPlayerTurn(finalTurn(overrides))
    expect(r.ok).toBe(true)
    return r.state.vpBreakdown?.A
  }
  it("既定の係数では 接続4＋飛び地2＋国庫3＋撃破8 = 17", () => {
    expect(vpA({})).toEqual({ connectedTiles: 4, enclaveTiles: 2, treasury: 3, defeatedEnemies: 8, facilities: 0, science: 0, ruinsExplored: 0, techs: 0, total: 17 })
  })
  it("vpPerConnectedTile は接続領土の項だけを変える", () => {
    expect(vpA({ vpPerConnectedTile: 9 })).toEqual({ connectedTiles: 9, enclaveTiles: 2, treasury: 3, defeatedEnemies: 8, facilities: 0, science: 0, ruinsExplored: 0, techs: 0, total: 22 })
  })
  it("vpPerEnclaveTile は飛び地の項だけを変える", () => {
    expect(vpA({ vpPerEnclaveTile: 5 })).toEqual({ connectedTiles: 4, enclaveTiles: 5, treasury: 3, defeatedEnemies: 8, facilities: 0, science: 0, ruinsExplored: 0, techs: 0, total: 20 })
  })
  it("vpPerTreasury は所持資金の項だけを変える", () => {
    expect(vpA({ vpPerTreasury: 3 })).toEqual({ connectedTiles: 4, enclaveTiles: 2, treasury: 9, defeatedEnemies: 8, facilities: 0, science: 0, ruinsExplored: 0, techs: 0, total: 23 })
  })
  it("vpPerDefeat は撃破数の項だけを変える", () => {
    expect(vpA({ vpPerDefeat: 7 })).toEqual({ connectedTiles: 4, enclaveTiles: 2, treasury: 3, defeatedEnemies: 14, facilities: 0, science: 0, ruinsExplored: 0, techs: 0, total: 23 })
  })
  it("4つを同時に変えても各項に正しく掛かり、GameEnded の VP 内訳と一致する", () => {
    const overrides = { vpPerConnectedTile: 3, vpPerEnclaveTile: 5, vpPerTreasury: 2, vpPerDefeat: 7 }
    const r = endPlayerTurn(finalTurn(overrides))
    expect(r.state.vpBreakdown?.A).toEqual({ connectedTiles: 3, enclaveTiles: 5, treasury: 6, defeatedEnemies: 14, facilities: 0, science: 0, ruinsExplored: 0, techs: 0, total: 28 })
    expect(r.state.vpBreakdown?.B).toMatchObject({ connectedTiles: 6, total: 6 })
    expect(r.state).toMatchObject({ status: "Finished", winner: "WinnerA", victoryReason: "VpVictory" })
    const ended = eventsOfKind(r.events, "GameEnded")[0]
    expect(ended.vpBreakdown).toEqual(r.state.vpBreakdown)
  })
  it("係数を変えると勝者も変わる（B の接続2マスが A の合計を上回る）", () => {
    const r = endPlayerTurn(finalTurn({ vpPerConnectedTile: 100, vpPerDefeat: 0, vpPerTreasury: 0, vpPerEnclaveTile: 0 }))
    expect(r.state).toMatchObject({ winner: "WinnerB", victoryReason: "VpVictory" })
  })
})
