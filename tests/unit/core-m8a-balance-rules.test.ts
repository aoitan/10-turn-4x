// M8a: バランス研究（M7c Q1〜Q6）成果の本番仕様反映（grid6x6_hex 昇格・M8_RULE_CONFIG / DEFAULT_RULE_CONFIG）。
import { describe, expect, it } from "vitest"
import {
  additionalResearch,
  attackUnit,
  chooseRuinsReward,
  createInitialState,
  endPlayerTurn,
  stepUnit,
  unlockTech,
} from "../../src/core/engine.ts"
import { firstArrivalScienceOf, firstArrivalTreasuryOf, stableScienceOf, stableTreasuryOf } from "../../src/core/economy.ts"
import { BOARD_PRESETS, getBoardPreset, isMirrorSymmetric } from "../../src/core/map-graph.ts"
import {
  DEFAULT_RULE_CONFIG,
  M5A_RULE_CONFIG,
  M5C_RULE_CONFIG,
  M8_RULE_CONFIG,
  M9_RULE_CONFIG,
  M10_RULE_CONFIG,
  M15_RULE_CONFIG,
  M16_RULE_CONFIG,
  createRuleConfig,
} from "../../src/core/ruleset.ts"
import { BOARD_IDS } from "../../src/core/types.ts"
import type { BoardId, PlayerId, TileId } from "../../src/core/types.ts"
import { EXPERIMENTAL_BOARD_IDS, SIM_BOARD_IDS, getSimBoardPreset } from "../../src/sim/experimental-boards.ts"
import { craftB, ok } from "./helpers/m4b-craft.ts"

function bfsLandCluster(boardId: BoardId, start: TileId, count: number): TileId[] {
  const { graph } = getBoardPreset(boardId)
  const queue: TileId[] = [start]
  const seen = new Set<TileId>([start])
  const out: TileId[] = []
  while (queue.length > 0 && out.length < count) {
    const cur = queue.shift()!
    out.push(cur)
    for (const next of graph.neighbors(cur)) {
      if (seen.has(next) || graph.getTerrain(next) !== "Land") continue
      seen.add(next)
      queue.push(next)
    }
  }
  return out
}

describe("M8a: grid6x6_hex 本番盤面への昇格と実験盤面整理", () => {
  it("BOARD_IDS が 5 盤面になり、BOARD_PRESETS.grid6x6_hex が対称・36マス・既定初期配置を持つ", () => {
    expect(BOARD_IDS).toEqual(["grid2x4_hex", "grid3x3_hex", "grid4x5_hex", "grid6x6_hex", "grid7x7_hex"])
    expect(Object.keys(BOARD_PRESETS).sort()).toEqual([...BOARD_IDS].sort())

    const preset = getBoardPreset("grid6x6_hex")
    expect(preset.boardId).toBe("grid6x6_hex")
    expect(isMirrorSymmetric(preset)).toBe(true)
    expect(preset.graph.tileIds).toHaveLength(36)

    const terrainCounts = { Land: 0, Sea: 0, Mountain: 0 }
    let resourceCount = 0
    let ruinsCount = 0
    for (const id of preset.graph.tileIds) {
      const t = preset.graph.getTerrain(id)
      terrainCounts[t] += 1
      if (t === "Land") {
        const f = preset.graph.getLandFeature(id)
        if (f === "Resource") resourceCount += 1
        if (f === "Ruins") ruinsCount += 1
      }
    }
    expect(terrainCounts).toEqual({ Land: 26, Sea: 6, Mountain: 4 })
    expect(resourceCount).toBe(4)
    expect(ruinsCount).toBe(4)
    expect(preset.capitals).toEqual({ A: 2, B: 33 })
    expect(preset.initialUnits).toEqual({ A0: 2, A1: 1, B0: 33, B1: 34 })
    const ownedA = preset.graph.tileIds.filter((id) => preset.initialOwners.get(id) === "A")
    const ownedB = preset.graph.tileIds.filter((id) => preset.initialOwners.get(id) === "B")
    expect(ownedA).toEqual([1, 2, 8])
    expect(ownedB).toEqual([27, 33, 34])
  })

  it("EXPERIMENTAL_BOARD_IDS は 2 盤面に縮小され、SIM_BOARD_IDS は全 7 盤面、getSimBoardPreset('grid6x6_hex') は本番と同一", () => {
    expect(EXPERIMENTAL_BOARD_IDS).toEqual(["grid5x5_hex", "grid10x10_hex"])
    expect(SIM_BOARD_IDS).toHaveLength(7)
    expect(getSimBoardPreset("grid6x6_hex")).toBe(getBoardPreset("grid6x6_hex"))
  })
})

describe("M8a: M5C_RULE_CONFIG と M8_RULE_CONFIG / DEFAULT_RULE_CONFIG", () => {
  it("M5C_RULE_CONFIG は旧 DEFAULT_RULE_CONFIG（M5c 基準）を凍結保持する", () => {
    expect(Object.isFrozen(M5C_RULE_CONFIG)).toBe(true)
    expect(M5C_RULE_CONFIG).toEqual({ ...M5A_RULE_CONFIG, ruinsChoiceEnabled: true, ruinsCandidateCount: 1 })
  })

  it("M8_RULE_CONFIG（凍結済み）は M8 採択全項目と不採用フラグ既定オフを持ち、DEFAULT_RULE_CONFIG は M10_RULE_CONFIG", () => {
    expect(Object.isFrozen(M8_RULE_CONFIG)).toBe(true)
    expect(DEFAULT_RULE_CONFIG).toBe(M16_RULE_CONFIG)
    expect(M8_RULE_CONFIG).toMatchObject({
      moveLimit: 3,
      attackPower: 3,
      medievalTechCost: 36,
      economicVictoryTiles: 8,
      economicVictoryTreasury: 80,
      additionalResearchCost: 6,
      additionalResearchSuccessScience: 2,
      additionalResearchFumbleScience: 1,
      resourceFirstArrivalScience: 0,
      resourceScienceConnected: 0,
      resourceScienceEnclave: 0,
      ruinsChoiceEnabled: true,
      ruinsCandidateCount: 3,
      ruinsTribePoolEnabled: true,
      roundEndVictory: true,
      roundEndEconomicLockIn: true,
      roundEndRefundScienceVp: true,
      economicExcludeCapturedTiles: true,
      roundEndCapitalFall: false,
      roundEndSimultaneousDraw: false,
      resourceVariants: {},
    })
  })
})

describe("M8a: grid6x6_hex × M8_RULE_CONFIG 実動作検証", () => {
  it("移動力 3・近接攻撃力 3・資源の科学 0（資金ボーナス維持）で動く", () => {
    const s0 = createInitialState("grid6x6_hex", M8_RULE_CONFIG)
    expect(s0.units.A0.mp).toBe(3)
    expect(s0.units.A1.mp).toBe(3)

    // 近接攻撃力 3（攻撃側が丘以外・防御側が平地の隣接ペアでクリティカルなし時・先制/反撃とも 3）
    const noCrit = createInitialState("grid6x6_hex", createRuleConfig({ ...M8_RULE_CONFIG, critRatePercent: 0 }))
    const isNeutralTarget = (t: TileId): boolean =>
      t !== noCrit.board.capitals.A &&
      t !== noCrit.board.capitals.B &&
      noCrit.board.graph.getTerrain(t) === "Land" &&
      noCrit.board.graph.getLandFeature(t) === "Plain"
    const isNeutralAttacker = (t: TileId): boolean =>
      t !== noCrit.board.capitals.A &&
      t !== noCrit.board.capitals.B &&
      noCrit.board.graph.getTerrain(t) === "Land" &&
      noCrit.board.graph.getLandFeature(t) !== "Hill"
    const bPlain = noCrit.board.graph.tileIds.find(
      (t) => isNeutralTarget(t) && noCrit.board.graph.neighbors(t).some(isNeutralAttacker),
    )!
    const aAttacker = noCrit.board.graph.neighbors(bPlain).find(isNeutralAttacker)!
    const combat = craftB(noCrit, { units: { A0: { pos: aAttacker }, B0: { pos: bPlain } } })
    const atk = ok(attackUnit(combat, "A0", bPlain))
    expect(atk.events).toContainEqual(
      expect.objectContaining({ kind: "MeleeCombatResolved", attackerDamageDealt: 3, defenderCounterDamage: 3 }),
    )
    expect(atk.state.units.B0.hp).toBe(1)
    expect(atk.state.units.A0.hp).toBe(1)

    // 資源マス（マス1）の先着/接続/飛地の科学は 0、資金ボーナスは維持
    const resTile = s0.tiles[1]!
    expect(firstArrivalScienceOf(resTile, M8_RULE_CONFIG)).toBe(0)
    expect(stableScienceOf(resTile, true, false, M8_RULE_CONFIG)).toBe(0)
    expect(stableScienceOf(resTile, false, false, M8_RULE_CONFIG)).toBe(0)
    expect(firstArrivalTreasuryOf(resTile, M8_RULE_CONFIG)).toBe(
      M8_RULE_CONFIG.firstArrivalIncome + M8_RULE_CONFIG.resourceFirstArrivalTreasury,
    )
    expect(stableTreasuryOf(resTile, true, M8_RULE_CONFIG)).toBe(
      M8_RULE_CONFIG.connectedIncome + M8_RULE_CONFIG.resourceBonusTreasury,
    )
  })

  it("追加研究は費用 6 で成功 +2・ファンブル +1", () => {
    const sSuccess = craftB(createInitialState("grid6x6_hex", createRuleConfig({ researchFumbleRatePercent: 0 })), {
      treasury: { A: 6 },
      science: { A: 0 },
    })
    const resOk = ok(additionalResearch(sSuccess))
    expect(resOk.state.treasury.A).toBe(0)
    expect(resOk.state.science.A).toBe(2)

    const sFumble = craftB(createInitialState("grid6x6_hex", createRuleConfig({ researchFumbleRatePercent: 100 })), {
      treasury: { A: 6 },
      science: { A: 0 },
    })
    const resNg = ok(additionalResearch(sFumble))
    expect(resNg.state.treasury.A).toBe(0)
    expect(resNg.state.science.A).toBe(1)
  })

  it("遺跡踏破で部族 5 種プールから重複なし 3 候補が提示され選択できる", () => {
    const s0 = createInitialState("grid6x6_hex", DEFAULT_RULE_CONFIG)
    // マス6が A 近傍の Ruins
    const ruinsTile = 6
    expect(s0.tiles[ruinsTile]?.feature).toBe("Ruins")
    const sMove = craftB(s0, { units: { A0: { pos: 7 } } })
    const stepped = ok(stepUnit(sMove, "A0", ruinsTile)).state
    const ended = ok(endPlayerTurn(stepped)).state
    expect(ended.phase).toBe("RuinsRewardChoice")
    const candidates = ended.pendingRuinsChoices[0]?.candidates ?? []
    expect(candidates).toHaveLength(3)
    expect(new Set(candidates.map((c) => c.id)).size).toBe(3)
    for (const c of candidates) expect(c.id.startsWith("tribe_")).toBe(true)

    const chosen = ok(chooseRuinsReward(ended, 0)).state
    expect(chosen.phase).toBe("PlayerTurn")
    expect(chosen.activePlayer).toBe("B")
    expect(chosen.exploredRuinsCount.A).toBe(1)
  })

  it("既定設定でラウンド末判定・経済ロックイン・中世VP還元・占領敵地除外・首都陥落即時決着が有効", () => {
    const base = createInitialState("grid6x6_hex", DEFAULT_RULE_CONFIG)

    // 1) A の中世解禁は B 手番末まで即時決着しない
    const aMed = craftB(base, { techs: { A: ["Combat", "Navigation"] }, science: { A: 36 } })
    const afterUnlock = ok(unlockTech(aMed, "Medieval")).state
    expect(afterUnlock.status).toBe("Playing")
    const afterTurnA = ok(endPlayerTurn(afterUnlock)).state
    expect(afterTurnA.status).toBe("Playing")
    expect(afterTurnA.activePlayer).toBe("B")
    const afterTurnB = ok(endPlayerTurn(afterTurnA)).state
    expect(afterTurnB.status).toBe("Finished")
    expect(afterTurnB.winner).toBe("WinnerA")
    expect(afterTurnB.victoryReason).toBe("ScienceVictory")

    // 2) 経済勝利: 占領敵地（tileFirstOwner=B）は A の自力接続8マスに含めず、自力8+資金80でロックイン
    const self8 = bfsLandCluster("grid6x6_hex", base.board.capitals.A, 8)
    // 7マスだけ self、1マスは B 初領有にしてみる
    const enemyOwnedTile = self8[7]!
    const sevenPlusCapturedOwners: Record<TileId, PlayerId | null> = Object.fromEntries(self8.map((t) => [t, "A" as const]))
    const sExcl = {
      ...craftB(base, {
        owners: sevenPlusCapturedOwners,
        treasury: { A: 80 },
      }),
      tileFirstOwner: {
        ...base.tileFirstOwner,
        ...Object.fromEntries(self8.slice(0, 7).map((t) => [t, "A" as const])),
        [enemyOwnedTile]: "B" as const,
      },
    }
    const afterExclA = ok(endPlayerTurn(sExcl)).state
    expect(afterExclA.roundEndLockedEconA).toBe(false)
    const afterExclB = ok(endPlayerTurn(afterExclA)).state
    expect(afterExclB.status).toBe("Playing")

    // 自力 8 マス＋資金 80 なら A 手番末にロックインされ、B 手番終了で A 経済勝利
    const sLock = {
      ...craftB(base, {
        owners: Object.fromEntries(self8.map((t) => [t, "A" as const])),
        treasury: { A: 80 },
      }),
      tileFirstOwner: {
        ...base.tileFirstOwner,
        ...Object.fromEntries(self8.map((t) => [t, "A" as const])),
      },
    }
    const afterLockA = ok(endPlayerTurn(sLock)).state
    expect(afterLockA.roundEndLockedEconA).toBe(true)
    const afterLockB = ok(endPlayerTurn(afterLockA)).state
    expect(afterLockB.status).toBe("Finished")
    expect(afterLockB.winner).toBe("WinnerA")
    expect(afterLockB.victoryReason).toBe("EconomicVictory")

    // 3) 同時達成時の科学VP還元: Aが中世解禁(科学36消費) vs Bが経済達成、中世コスト36の還元でVP比較する
    const self8B = bfsLandCluster("grid6x6_hex", base.board.capitals.B, 8)
    const aMedSim = craftB(base, {
      techs: { A: ["Combat", "Navigation"], B: ["Combat", "Navigation"] },
      science: { A: 36, B: 0 },
      owners: Object.fromEntries(self8B.map((t) => [t, "B" as const])),
      treasury: { A: 0, B: 80 },
    })
    const aUnlocked = ok(unlockTech(aMedSim, "Medieval")).state
    const aDone = ok(endPlayerTurn(aUnlocked)).state
    const bDone = ok(endPlayerTurn({ ...aDone, tileFirstOwner: { ...aDone.tileFirstOwner, ...Object.fromEntries(self8B.map((t) => [t, "B" as const])) } })).state
    // 科学コスト36返還により A は科学VP分が戻って評価される（B が資金80を持っているため VP比較の結果が正常に決着する）
    expect(bDone.status).toBe("Finished")

    // 4) 首都陥落はラウンド末を待たず A 手番末で即決着
    const sCap = craftB(base, { units: { A0: { pos: base.board.capitals.B } } })
    const afterCap = ok(endPlayerTurn(sCap)).state
    expect(afterCap.status).toBe("Finished")
    expect(afterCap.winner).toBe("WinnerA")
    expect(afterCap.victoryReason).toBe("CapitalFall")
  })
})
