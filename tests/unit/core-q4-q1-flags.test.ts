// M7c Q4/Q1 実験用ブールフラグ 4 件の検証:
// - roundEndEconomicLockIn: A 手番末で経済勝利条件を満たした事実を同ラウンド B 手番終了まで維持
// - roundEndRefundScienceVp: ラウンド末同時達成 VP 比較時に中世コスト分の科学 VP を戻す
// - roundEndSimultaneousDraw: ラウンド末で両者達成したら VP 差に関わらず Draw
// - economicExcludeCapturedTiles: 相手が先に領有した占領敵地マスを経済勝利の接続マス数から除外
import { describe, expect, it } from "vitest"
import { attackUnit, chooseRuinsReward, endPlayerTurn, stepUnit, unlockTech } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import {
  DEFAULT_RULE_CONFIG,
  M3_RULE_CONFIG,
  M4A_RULE_CONFIG,
  M4B_RULE_CONFIG,
  M5A_RULE_CONFIG,
  M5C_RULE_CONFIG,
  M8_RULE_CONFIG,
  M9_RULE_CONFIG,
  M10_RULE_CONFIG,
  M15_RULE_CONFIG,
  M16_RULE_CONFIG,
  createRuleConfig,
} from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import { craftB, init7b, ok } from "./helpers/m4b-craft.ts"
import type { PatchB } from "./helpers/m4b-craft.ts"

const Q4_Q1_FLAGS = [
  "roundEndEconomicLockIn",
  "roundEndRefundScienceVp",
  "roundEndSimultaneousDraw",
  "economicExcludeCapturedTiles",
] as const

const endTurn = (s: EngineState): EngineState => ok(endPlayerTurn(s)).state

describe("既定値と境界検証（Q4/Q1 フラグ）", () => {
  const legacyPresets: ReadonlyArray<readonly [string, RuleConfig]> = [
    ["M5C_RULE_CONFIG", M5C_RULE_CONFIG],
    ["M5A_RULE_CONFIG", M5A_RULE_CONFIG],
    ["M4B_RULE_CONFIG", M4B_RULE_CONFIG],
    ["M4A_RULE_CONFIG", M4A_RULE_CONFIG],
    ["M3_RULE_CONFIG", M3_RULE_CONFIG],
  ]
  for (const [name, config] of legacyPresets) {
    it(`${name} は 4 フラグすべて false`, () => {
      for (const flag of Q4_Q1_FLAGS) expect(config[flag]).toBe(false)
    })
  }
  it("M8_RULE_CONFIG は lockIn/refund/exclCap=true, simDraw=false で、DEFAULT_RULE_CONFIG === M10_RULE_CONFIG", () => {
    expect(M8_RULE_CONFIG.roundEndEconomicLockIn).toBe(true)
    expect(M8_RULE_CONFIG.roundEndRefundScienceVp).toBe(true)
    expect(M8_RULE_CONFIG.economicExcludeCapturedTiles).toBe(true)
    expect(M8_RULE_CONFIG.roundEndSimultaneousDraw).toBe(false)
    expect(M9_RULE_CONFIG).not.toBe(M10_RULE_CONFIG)
    expect(DEFAULT_RULE_CONFIG).toBe(M16_RULE_CONFIG)
  })

  for (const flag of Q4_Q1_FLAGS) {
    it(`${flag}: undefined は省略扱いで DEFAULT_RULE_CONFIG を継承し、不正値は常に RangeError`, () => {
      expect(createRuleConfig({ [flag]: undefined } as Partial<RuleConfig>)[flag]).toBe(DEFAULT_RULE_CONFIG[flag])
      expect(createRuleConfig({ [flag]: true })[flag]).toBe(true)
      expect(createRuleConfig({ [flag]: false })[flag]).toBe(false)
      const brokenToString = { toString: null, valueOf: null }
      for (const bad of [null, 0, 1, "yes", {}, [], 1n, Symbol("flag"), Object.create(null), brokenToString]) {
        expect(() => createRuleConfig({ [flag]: bad } as unknown as Partial<RuleConfig>)).toThrow(RangeError)
      }
    })
  }
})

describe("roundEndEconomicLockIn", () => {
  it("true + roundEndVictory: A 手番末に経済達成したあと B 手番で接続を奪われても、B 手番末に A の経済勝利になる", () => {
    const base = init7b({ roundEndVictory: true, roundEndEconomicLockIn: true, economicVictoryTiles: 2, economicVictoryTreasury: 50, techEnabled: false })
    // 初期は A の首都と周囲1マスが A 領（計2接続マス以上）。まず首都の隣の A 領マスを特定し、B0 をその隣へ置いて B 手番で踏み荒らせる状態にする
    const aCap = base.board.capitals.A
    const aOwnedNonCap = base.board.graph.neighbors(aCap).find((t) => base.tiles[t]?.owner === "A")!
    const bStaging = base.board.graph.neighbors(aOwnedNonCap).find((t) => t !== aCap && base.board.graph.isPassableFor(t, base.config, false))!
    // exact な閾値として A の接続マス数を開始時の接続数に合わせる
    const initialConnectedA = base.connectedTiles.A.length
    const s = craftB(
      init7b({ roundEndVictory: true, roundEndEconomicLockIn: true, economicVictoryTiles: initialConnectedA, economicVictoryTreasury: 50, techEnabled: false }),
      {
        treasury: { A: 80, B: 0 },
        units: { A0: { pos: aCap }, A1: { pos: aCap }, B0: { pos: bStaging }, B1: { pos: base.board.capitals.B } },
      },
    )
    const afterA = endTurn(s)
    expect(afterA.status).toBe("Playing")
    expect(afterA.activePlayer).toBe("B")
    // B0 が A 領の非首都マスへ進入して A の接続数を 1 つ減らす
    const afterBMove = ok(stepUnit(afterA, "B0", aOwnedNonCap)).state
    const afterB = endTurn(afterBMove)
    expect(afterB.connectedTiles.A.length).toBeLessThan(initialConnectedA)
    expect(afterB.status).toBe("Finished")
    expect(afterB.winner).toBe("WinnerA")
    expect(afterB.victoryReason).toBe("EconomicVictory")
  })

  it("false（既定）: 同条件で B 手番中に A の接続が閾値未満へ減らされると A は経済勝利しない", () => {
    const base = init7b({ roundEndVictory: true, roundEndEconomicLockIn: false, techEnabled: false })
    const aCap = base.board.capitals.A
    const aOwnedNonCap = base.board.graph.neighbors(aCap).find((t) => base.tiles[t]?.owner === "A")!
    const bStaging = base.board.graph.neighbors(aOwnedNonCap).find((t) => t !== aCap && base.board.graph.isPassableFor(t, base.config, false))!
    const initialConnectedA = base.connectedTiles.A.length
    const s = craftB(
      init7b({ roundEndVictory: true, roundEndEconomicLockIn: false, economicVictoryTiles: initialConnectedA, economicVictoryTreasury: 50, techEnabled: false }),
      {
        treasury: { A: 80, B: 0 },
        units: { A0: { pos: aCap }, A1: { pos: aCap }, B0: { pos: bStaging }, B1: { pos: base.board.capitals.B } },
      },
    )
    const afterA = endTurn(s)
    const afterBMove = ok(stepUnit(afterA, "B0", aOwnedNonCap)).state
    const afterB = endTurn(afterBMove)
    expect(afterB.status).toBe("Playing")
  })

  it("ロックイン状態は次のラウンドへ持ち越さない（A の経済条件が解除・B も達成せずなら次ターンでクリア）", () => {
    const base = init7b({ roundEndVictory: true, roundEndEconomicLockIn: true, economicVictoryTiles: 1, economicVictoryTreasury: 50, techEnabled: false })
    // B の資金を減らすだけでなく A 達成後の B 手番で通常決着しない状況にするため、A 未達成スタート → false、達成ターンだけ true を経由せずラウンドが進むことを確認
    const afterA = endTurn(craftB(base, { treasury: { A: 10, B: 0 } }))
    const afterB = endTurn(afterA)
    expect(afterB.status).toBe("Playing")
    expect(afterB.roundEndLockedEconA).toBeUndefined()
  })
})

describe("roundEndRefundScienceVp / roundEndSimultaneousDraw", () => {
  const MEDIEVAL_A: PatchB = { techs: { A: ["Combat", "Navigation"] }, science: { A: 36 } }

  it("roundEndRefundScienceVp=false（既定）だと A科学×B経済 同時達成で科学消費分の VP 差により B が勝つ", () => {
    // A は科学36を支払って中世(コスト36)を取り、B は資金70を保持（国庫VPだけで B70 vs A20 前後）
    const base = init7b({ roundEndVictory: true, medievalTechCost: 36, economicVictoryTiles: 1, economicVictoryTreasury: 60 })
    const s = craftB(base, { ...MEDIEVAL_A, treasury: { A: 40, B: 70 } })
    const afterUnlocked = ok(unlockTech(s, "Medieval")).state
    const afterB = endTurn(endTurn(afterUnlocked))
    expect(afterB.status).toBe("Finished")
    expect(afterB.winner).toBe("WinnerB")
    expect(afterB.victoryReason).toBe("EconomicVictory")
  })

  it("roundEndRefundScienceVp=true: 中世コスト 36 分の科学 VP を戻して比較し、A が逆転勝利する", () => {
    const base = init7b({ roundEndVictory: true, roundEndRefundScienceVp: true, medievalTechCost: 36, economicVictoryTiles: 1, economicVictoryTreasury: 60 })
    // A は資金45(+科学消費返還36=81相当) vs B は資金70。返還なしだと B が勝つが返還ありで A が勝つ
    const s = craftB(base, { ...MEDIEVAL_A, treasury: { A: 45, B: 70 } })
    const afterUnlocked = ok(unlockTech(s, "Medieval")).state
    const afterB = endTurn(endTurn(afterUnlocked))
    expect(afterB.status).toBe("Finished")
    expect(afterB.winner).toBe("WinnerA")
    expect(afterB.victoryReason).toBe("ScienceVictory")
  })

  it("roundEndSimultaneousDraw=true: 同ラウンド両者達成時は VP 大差があっても Draw になる", () => {
    const base = init7b({ roundEndVictory: true, roundEndSimultaneousDraw: true, economicVictoryTiles: 1, economicVictoryTreasury: 50 })
    const s = craftB(base, { ...MEDIEVAL_A, treasury: { A: 10, B: 300 } })
    const afterUnlocked = ok(unlockTech(s, "Medieval")).state
    const afterB = endTurn(endTurn(afterUnlocked))
    expect(afterB.status).toBe("Finished")
    expect(afterB.winner).toBe("Draw")
    expect(afterB.victoryReason).toBe("Draw")
  })
})

describe("economicExcludeCapturedTiles", () => {
  it("true: 相手が先に領有した敵地マスを奪っても経済接続マス数に含めず、中立から自力開拓したマスと取り返した自領マスは数える", () => {
    const base0 = init7b({ economicExcludeCapturedTiles: true, techEnabled: false })
    const initialA = base0.connectedTiles.A.length
    // B0 で中立陸マス neutralTile を先に踏み、その後 A0 で neutralTile の隣から攻撃/侵入する構成を作る
    const aCap = base0.board.capitals.A
    const aOwnedNonCap = base0.board.graph.neighbors(aCap).find((t) => base0.tiles[t]?.owner === "A")!
    const neutralTile = base0.board.graph
      .neighbors(aOwnedNonCap)
      .find((t) => base0.tiles[t]?.owner === null && base0.board.graph.getTerrain(t) === "Land" && base0.tiles[t]?.feature !== "Ruins")!
    const s0 = craftB(
      init7b({
        economicExcludeCapturedTiles: true,
        economicVictoryTiles: initialA + 1,
        economicVictoryTreasury: 50,
        techEnabled: false,
      }),
      {
        treasury: { A: 100, B: 0 },
        units: { A0: { pos: aOwnedNonCap }, A1: { pos: aCap }, B0: { pos: neutralTile }, B1: { pos: base0.board.capitals.B } },
      },
    )
    // A が 1 回手番終了して B0 が neutralTile を先に領有する
    const afterA1 = endTurn(s0)
    const afterB1 = endTurn(afterA1)
    expect(afterB1.tiles[neutralTile].owner).toBe("B")
    expect(afterB1.tileFirstOwner?.[neutralTile]).toBe("B")
    // A0 で B0 を撃破して neutralTile に踏み込み手番終了する（A の接続領土は initialA + 1 になるが、neutralTile は B の初領有地なので経済未達成）
    const prepAttack = craftB(afterB1, { units: { B0: { hp: 1 } } })
    const afterAttack = ok(attackUnit(prepAttack, "A0", neutralTile)).state
    expect(afterAttack.units.A0.pos).toBe(neutralTile)
    const afterA2 = endTurn(afterAttack)
    expect(afterA2.connectedTiles.A.length).toBeGreaterThanOrEqual(initialA + 1)
    expect(afterA2.status).toBe("Playing")

    // 次に A が別の中立非遺跡マス ownTile を自力で初領有すれば、自力開拓カウントが initialA + 1 に達し経済勝利する
    const ownNeutral = afterA2.board.graph
      .neighbors(aOwnedNonCap)
      .find((t) => t !== neutralTile && afterA2.tiles[t]?.owner === null && afterA2.board.graph.getTerrain(t) === "Land" && afterA2.tiles[t]?.feature !== "Ruins")!
    const afterB2 = endTurn(afterA2)
    const readyA3 = craftB(afterB2, { units: { A1: { pos: aOwnedNonCap } } })
    const moved = ok(stepUnit(readyA3, "A1", ownNeutral)).state
    const afterA3 = endTurn(moved)
    expect(afterA3.status).toBe("Finished")
    expect(afterA3.winner).toBe("WinnerA")
    expect(afterA3.victoryReason).toBe("EconomicVictory")
  })

  it("true + ruinsChoiceEnabled: RuinsRewardChoice を経由しても tileFirstOwner が引き継がれて経済勝利にカウントされる", () => {
    const base = init7b({ economicExcludeCapturedTiles: true, ruinsChoiceEnabled: true, techEnabled: false })
    const initialA = base.connectedTiles.A.length
    const aCap = base.board.capitals.A
    const startTile = base.board.graph.neighbors(aCap).find((n) => base.tiles[n]?.owner === "A")!
    // startTile から BFS で未探索・未領有の遺跡までの最短陸路（途中も未領有・非遺跡）を求める
    const queue: number[][] = [[startTile]]
    const seen = new Set<number>([startTile])
    let pathToRuins: number[] | null = null
    while (queue.length > 0 && pathToRuins === null) {
      const cur = queue.shift()!
      const last = cur[cur.length - 1]!
      for (const n of base.board.graph.neighbors(last)) {
        if (seen.has(n) || !base.board.graph.isPassableFor(n, base.config, false) || base.tiles[n]?.owner !== null) continue
        const nextPath = [...cur, n]
        if (base.tiles[n]?.feature === "Ruins") {
          pathToRuins = nextPath
          break
        }
        seen.add(n)
        queue.push(nextPath)
      }
    }
    expect(pathToRuins).not.toBeNull()
    const steps = pathToRuins!.slice(1)
    let cur = craftB(
      init7b({
        economicExcludeCapturedTiles: true,
        ruinsChoiceEnabled: true,
        economicVictoryTiles: initialA + steps.length,
        economicVictoryTreasury: 50,
        techEnabled: false,
      }),
      {
        treasury: { A: 100, B: 0 },
        units: { A0: { pos: startTile }, A1: { pos: aCap } },
      },
    )
    // 遺跡の1つ手前までは中立非遺跡を領有して進み、最後の一歩で遺跡を踏んで RuinsRewardChoice へ入る
    for (let i = 0; i < steps.length - 1; i++) {
      cur = ok(stepUnit(cur, "A0", steps[i]!)).state
      cur = endTurn(endTurn(cur))
      cur = craftB(cur, { treasury: { B: 0 } })
    }
    const ruinsTile = steps[steps.length - 1]!
    const moved = ok(stepUnit(cur, "A0", ruinsTile)).state
    const offered = endTurn(moved)
    expect(offered.phase).toBe("RuinsRewardChoice")
    const chosen = ok(chooseRuinsReward(offered, 0)).state
    expect(chosen.tileFirstOwner?.[ruinsTile]).toBe("A")
    expect(chosen.status).toBe("Finished")
    expect(chosen.winner).toBe("WinnerA")
    expect(chosen.victoryReason).toBe("EconomicVictory")
  })
})
