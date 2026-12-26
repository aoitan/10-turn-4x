// M15: お題システム（仮4枚・T3選択・独立抽選・非公開捨て札・霧非漏洩・科学/経済タイブレークVP・パラメータ化・シム完走）
import { describe, expect, it } from "vitest"
import { decideAiCommand } from "../../src/core/ai.ts"
import { buildAiDecisionContext } from "../../src/core/ai-runner.ts"
import {
  DEFAULT_OBJECTIVE_POOL,
  applyCommand,
  chooseObjective,
  computeObjectiveVpByPlayer,
  createInitialState,
  createInitialStateFromIsland,
  endPlayerTurn,
  evaluateObjectiveCardProgress,
  isObjectiveConditionSatisfied,
  projectEventsForPlayer,
  projectObservation,
  unlockTech,
} from "../../src/core/engine.ts"
import { CORE_ISLAND_MANIFESTS } from "../../src/core/islands/index.ts"
import { freezeState } from "../../src/core/resolver.ts"
import { DEFAULT_RULE_CONFIG, M10_RULE_CONFIG, M15_RULE_CONFIG, M16_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import type { ObjectiveCard, PlayerObjectiveState, TileId } from "../../src/core/types.ts"
import { computeVpBreakdown } from "../../src/core/victory.ts"
import { playSimMatch } from "../../src/sim/policies.ts"
import type { RuleSweepVariant } from "../../src/sim/types.ts"

const BASELINE_VARIANT: RuleSweepVariant = {
  id: "m15-baseline",
  group: "baseline",
  label: "M15 基準",
  description: "お題有効の基準設定",
  fogEnabled: true,
  configOverrides: {},
}

function cardById(id: ObjectiveCard["id"], player: "A" | "B" = "A", vpBonus = 12): ObjectiveCard {
  const def = DEFAULT_OBJECTIVE_POOL.find((d) => d.id === id)
  if (!def) throw new Error(`missing objective ${id}`)
  const targetTile =
    id === "reach" ? (player === "A" ? 18 : 17) : id === "capture" ? (player === "A" ? 24 : 11) : null
  return {
    id: def.id,
    title: def.title,
    summary: def.summary,
    timing: def.timing,
    condition: def.condition,
    targetTile,
    vpBonus,
  }
}

function advanceToTurn3Start(config = M15_RULE_CONFIG) {
  let state = createInitialState("grid6x6_hex", config)
  for (let i = 0; i < 4; i++) {
    const res = endPlayerTurn(state)
    expect(res.ok).toBe(true)
    if (!res.ok) throw new Error("endPlayerTurn failed")
    state = res.state
  }
  return state
}

describe("M15 お題システム: プリセットとデータ定義", () => {
  it("DEFAULT_RULE_CONFIG は M15_RULE_CONFIG で、M10_RULE_CONFIG はお題無効のまま凍結される", () => {
    expect(DEFAULT_RULE_CONFIG).toBe(M16_RULE_CONFIG)
    expect(M15_RULE_CONFIG.objectivesEnabled).toBe(true)
    expect(M15_RULE_CONFIG.objectiveDrawTurn).toBe(3)
    expect(M15_RULE_CONFIG.objectiveCandidateCount).toBe(2)
    expect(M15_RULE_CONFIG.objectiveVpBonus).toBe(12)
    expect(M10_RULE_CONFIG.objectivesEnabled).toBe(false)
    expect(DEFAULT_OBJECTIVE_POOL.map((d) => d.id)).toEqual(["defeat", "reach", "capture", "elite_few"])
  })

  it("仮4枚のお題条件とタイミング境界を正しく評価する", () => {
    const base = createInitialState("grid6x6_hex", M15_RULE_CONFIG)

    // 1. 撃破（defeat, once）: 2体以上撃破で達成
    const defeat = cardById("defeat", "A")
    expect(defeat.timing).toBe("once")
    expect(isObjectiveConditionSatisfied(defeat, { tiles: base.tiles, connectedTiles: base.connectedTiles, defeatedEnemyCount: { A: 1, B: 0 }, capitals: base.board.capitals }, "A")).toBe(false)
    expect(isObjectiveConditionSatisfied(defeat, { tiles: base.tiles, connectedTiles: base.connectedTiles, defeatedEnemyCount: { A: 2, B: 0 }, capitals: base.board.capitals }, "A")).toBe(true)

    // 2. 到達（reach, once）: 指定マスが接続領土にあれば達成
    const reachA = cardById("reach", "A")
    expect(reachA.timing).toBe("once")
    expect(reachA.targetTile).toBe(18)
    expect(isObjectiveConditionSatisfied(reachA, { tiles: base.tiles, connectedTiles: { A: [2, 18], B: [33] }, defeatedEnemyCount: { A: 0, B: 0 }, capitals: base.board.capitals }, "A")).toBe(true)
    expect(isObjectiveConditionSatisfied(reachA, { tiles: base.tiles, connectedTiles: { A: [2, 8], B: [33] }, defeatedEnemyCount: { A: 0, B: 0 }, capitals: base.board.capitals }, "A")).toBe(false)

    // 3. 奪取（capture, atGameEnd）: 敵首都または指定マスを領有
    const captureA = cardById("capture", "A")
    expect(captureA.timing).toBe("atGameEnd")
    expect(captureA.targetTile).toBe(24)
    const ownTarget = { ...base.tiles, 24: { ...base.tiles[24], owner: "A" as const } }
    expect(isObjectiveConditionSatisfied(captureA, { tiles: ownTarget, connectedTiles: base.connectedTiles, defeatedEnemyCount: { A: 0, B: 0 }, capitals: base.board.capitals }, "A")).toBe(true)
    const ownEnemyCap = { ...base.tiles, 33: { ...base.tiles[33], owner: "A" as const } }
    expect(isObjectiveConditionSatisfied(captureA, { tiles: ownEnemyCap, connectedTiles: base.connectedTiles, defeatedEnemyCount: { A: 0, B: 0 }, capitals: base.board.capitals }, "A")).toBe(true)
    expect(isObjectiveConditionSatisfied(captureA, { tiles: base.tiles, connectedTiles: base.connectedTiles, defeatedEnemyCount: { A: 0, B: 0 }, capitals: base.board.capitals }, "A")).toBe(false)

    // 4. 少数精鋭（elite_few, atGameEnd）: 陸<=6、施設>=3、自首都保持
    const elite = cardById("elite_few", "A")
    expect(elite.timing).toBe("atGameEnd")
    const makeEliteTiles = (landCount: number, facilities: number, holdCap: boolean) => {
      const tiles = { ...base.tiles }
      for (const id of Object.keys(tiles).map(Number) as TileId[]) {
        if (tiles[id].owner === "A") tiles[id] = { ...tiles[id], owner: null, facilities: [] }
      }
      const ownedIds: TileId[] = holdCap ? [2, 1, 8, 3, 4, 7, 10] : [1, 8, 3, 4, 7, 10, 11]
      for (let i = 0; i < landCount; i++) {
        const t = ownedIds[i]!
        tiles[t] = { ...tiles[t], owner: "A", facilities: i < facilities ? ["Economic"] : [] }
      }
      return tiles
    }
    expect(isObjectiveConditionSatisfied(elite, { tiles: makeEliteTiles(6, 3, true), connectedTiles: base.connectedTiles, defeatedEnemyCount: { A: 0, B: 0 }, capitals: base.board.capitals }, "A")).toBe(true)
    expect(isObjectiveConditionSatisfied(elite, { tiles: makeEliteTiles(7, 3, true), connectedTiles: base.connectedTiles, defeatedEnemyCount: { A: 0, B: 0 }, capitals: base.board.capitals }, "A")).toBe(false)
    expect(isObjectiveConditionSatisfied(elite, { tiles: makeEliteTiles(6, 2, true), connectedTiles: base.connectedTiles, defeatedEnemyCount: { A: 0, B: 0 }, capitals: base.board.capitals }, "A")).toBe(false)
    expect(isObjectiveConditionSatisfied(elite, { tiles: makeEliteTiles(6, 3, false), connectedTiles: base.connectedTiles, defeatedEnemyCount: { A: 0, B: 0 }, capitals: base.board.capitals }, "A")).toBe(false)
  })
})

describe("M15 お題システム: T3 選択・独立抽選・拒否理由", () => {
  it("T2 B終了→T3 A開始で ObjectiveChoice に入り、選択で行動枠0消費、T3 A終了→T3 B開始でも独立抽選される", () => {
    const t3a = advanceToTurn3Start()
    expect(t3a.turn).toBe(3)
    expect(t3a.activePlayer).toBe("A")
    expect(t3a.phase).toBe("ObjectiveChoice")
    expect(t3a.pendingObjectiveChoice?.candidates).toHaveLength(2)
    const slotsBeforeA = t3a.remainingSlots

    // 範囲外は拒否
    const invalid = applyCommand(t3a, { kind: "ChooseObjective", choiceIndex: 2 })
    expect(invalid.ok).toBe(false)
    if (!invalid.ok) expect(invalid.reason).toBe("InvalidObjectiveChoice")

    // A が 0 番を選ぶ
    const pickA = chooseObjective(t3a, 0)
    expect(pickA.ok).toBe(true)
    if (!pickA.ok) return
    expect(pickA.state.phase).toBe("PlayerTurn")
    expect(pickA.state.remainingSlots).toBe(slotsBeforeA)
    expect(pickA.state.objectives?.A.drawn).toBe(true)
    expect(pickA.state.objectives?.A.chosen?.id).toBe(t3a.pendingObjectiveChoice?.candidates[0]?.id)
    expect(pickA.state.objectives?.A.discarded?.id).toBe(t3a.pendingObjectiveChoice?.candidates[1]?.id)
    expect(pickA.events.some((e) => e.kind === "ObjectiveChosen")).toBe(true)

    // PlayerTurn 中の再選択は WrongPhase
    const wrongPhase = applyCommand(pickA.state, { kind: "ChooseObjective", choiceIndex: 0 })
    expect(wrongPhase.ok).toBe(false)
    if (!wrongPhase.ok) expect(wrongPhase.reason).toBe("WrongPhase")

    // A の手番終了 → T3 B 開始で B も ObjectiveChoice
    const t3b = endPlayerTurn(pickA.state)
    expect(t3b.ok).toBe(true)
    if (!t3b.ok) return
    expect(t3b.state.turn).toBe(3)
    expect(t3b.state.activePlayer).toBe("B")
    expect(t3b.state.phase).toBe("ObjectiveChoice")
    expect(t3b.state.pendingObjectiveChoice?.candidates).toHaveLength(2)

    const pickB = chooseObjective(t3b.state, 1)
    expect(pickB.ok).toBe(true)
    if (!pickB.ok) return
    expect(pickB.state.objectives?.B.drawn).toBe(true)

    // T4 以降は再抽選されない
    const t4a = endPlayerTurn(pickB.state)
    expect(t4a.ok).toBe(true)
    if (!t4a.ok) return
    expect(t4a.state.turn).toBe(4)
    expect(t4a.state.phase).toBe("PlayerTurn")
    expect(t4a.state.pendingObjectiveChoice).toBeNull()
  })

  it("非6x6盤面（4x5）でも到達・奪取の指定マスがフォールバック解決される", () => {
    const config = createRuleConfig({ ...M15_RULE_CONFIG, objectiveDrawTurn: 1 })
    const s = createInitialState("grid4x5_hex", config)
    expect(s.phase).toBe("ObjectiveChoice")
    expect(s.pendingObjectiveChoice?.candidates).toHaveLength(2)
    const reach = evaluateObjectiveCardProgress(cardById("reach", "A"), { tiles: s.tiles, connectedTiles: s.connectedTiles, defeatedEnemyCount: s.defeatedEnemyCount, capitals: s.board.capitals }, "A")
    expect(reach.target).toBe(1)
  })
})

describe("M15 お題システム: 霧非漏洩・決着後捨て札非公開・AI 決定非干渉", () => {
  it("相手のお題候補・選択・捨て札・進行中達成だけが異なる2状態で、観測・イベント・AI判断が完全一致する", () => {
    const base = createInitialState("grid6x6_hex", M15_RULE_CONFIG)
    const makeVariant = (chosen: ObjectiveCard["id"], discarded: ObjectiveCard["id"], completed: boolean) => {
      const bObj: PlayerObjectiveState = {
        drawn: true,
        chosen: cardById(chosen, "B"),
        discarded: cardById(discarded, "B"),
        completed,
        completedTurn: completed ? 3 : null,
        vpBonusAwarded: completed ? 12 : 0,
      }
      return freezeState({
        ...base,
        turn: 4,
        activePlayer: "A",
        phase: "PlayerTurn",
        objectives: {
          A: {
            drawn: true,
            chosen: cardById("defeat", "A"),
            discarded: cardById("reach", "A"),
            completed: false,
            completedTurn: null,
            vpBonusAwarded: 0,
          },
          B: bObj,
        },
      })
    }

    const s1 = makeVariant("capture", "elite_few", false)
    const s2 = makeVariant("defeat", "reach", true)
    expect(projectObservation(s1, "A")).toEqual(projectObservation(s2, "A"))
    expect(projectObservation(s1, "A").opponentObjective).toBeNull()
    expect(decideAiCommand(buildAiDecisionContext(s1, "A"), "balanced")).toEqual(
      decideAiCommand(buildAiDecisionContext(s2, "A"), "balanced"),
    )

    // 進行中: 相手の ObjectiveOffered / ObjectiveChosen / ObjectiveCompleted は見えない
    const ev = [
      { kind: "ObjectiveOffered" as const, seq: 1, turn: 3, player: "B" as const, candidates: [cardById("capture", "B"), cardById("elite_few", "B")] },
      { kind: "ObjectiveChosen" as const, seq: 2, turn: 3, player: "B" as const, chosen: cardById("capture", "B"), discarded: cardById("elite_few", "B") },
      { kind: "ObjectiveCompleted" as const, seq: 3, turn: 3, player: "B" as const, objectiveId: "capture" as const, title: "奪取", vpBonus: 12 },
    ]
    expect(projectEventsForPlayer(ev, "A", s1, s1)).toEqual([])
    expect(projectEventsForPlayer(ev, "B", s1, s1)).toHaveLength(3)

    // 決着後: chosen と completed は公開されるが、discarded は非公開のまま
    const fin1 = freezeState({ ...s1, status: "Finished", phase: "GameOver" })
    const fin2 = freezeState({
      ...s1,
      status: "Finished",
      phase: "GameOver",
      objectives: {
        ...s1.objectives!,
        B: { ...s1.objectives!.B, discarded: cardById("defeat", "B") },
      },
    })
    const obsFin1 = projectObservation(fin1, "A")
    const obsFin2 = projectObservation(fin2, "A")
    expect(obsFin1.opponentObjective?.chosen?.id).toBe("capture")
    expect(obsFin1.opponentObjective?.discarded).toBeNull()
    expect(obsFin2.opponentObjective?.discarded).toBeNull()
    expect(obsFin1).toEqual(obsFin2)
    // God 視点は discarded も見られる
    expect(projectObservation(fin1, "God").opponentObjective?.discarded?.id).toBe("elite_few")
    // 決着後でも ObjectiveOffered / ObjectiveChosen は相手に漏れない
    const finEvents = projectEventsForPlayer(ev, "A", s1, fin1)
    expect(finEvents.map((e) => e.kind)).toEqual(["ObjectiveCompleted"])
  })
})

describe("M15 お題システム: 科学・経済同時達成タイブレークと VP パラメータ化", () => {
  it("科学・経済同時達成の VP 比較にお題 VP が含まれ、劣勢側が逆転できる（once 型・パラメータ差し替え）", () => {
    const config = createRuleConfig({ ...M15_RULE_CONFIG, objectiveVpBonus: 20 })
    const base = createInitialState("grid6x6_hex", config)
    // A: 科学勝利（Medieval 解禁済み）、B: 経済勝利達成（B の手番末で同時達成）
    // A の手番末で once が確定する前に、まず A で Medieval を解禁する手順を確認する。
    const stateA = freezeState({
      ...base,
      turn: 5,
      activePlayer: "A",
      phase: "PlayerTurn",
      remainingSlots: 3,
      maxSlotsThisTurn: 3,
      treasury: { A: 20, B: 90 },
      science: { A: 36, B: 0 },
      techs: { A: ["Combat", "Navigation"], B: [] },
      connectedTiles: { A: [2, 1, 8], B: [33, 34, 27, 28, 32, 31, 25, 24] },
      tileFirstOwner: { 2: "A", 1: "A", 8: "A", 33: "B", 34: "B", 27: "B", 28: "B", 32: "B", 31: "B", 25: "B", 24: "B" },
      defeatedEnemyCount: { A: 2, B: 0 },
      objectives: {
        A: { drawn: true, chosen: cardById("defeat", "A", 20), discarded: cardById("reach", "A", 20), completed: false, completedTurn: null, vpBonusAwarded: 0 },
        B: { drawn: true, chosen: cardById("defeat", "B", 20), discarded: cardById("reach", "B", 20), completed: false, completedTurn: null, vpBonusAwarded: 0 },
      },
    })
    const med = unlockTech(stateA, "Medieval")
    expect(med.ok).toBe(true)
    if (!med.ok) return
    const afterA = endPlayerTurn(med.state)
    expect(afterA.ok).toBe(true)
    if (!afterA.ok) return
    // A の手番終了時に once お題（defeat, +20）が確定する
    expect(afterA.state.objectives?.A.completed).toBe(true)
    expect(afterA.state.objectives?.A.vpBonusAwarded).toBe(20)
    const state = stateA

    // A の手番末で once が確定済みの状態 → B が同時達成したときに A のお題 VP(+20) がタイブレークに反映される
    const tieTiles = { ...state.tiles }
    for (const id of [2, 1, 8, 7, 6] as const) tieTiles[id] = { ...tieTiles[id], owner: "A", harvestedThisTurn: true }
    for (const id of [33, 34, 27, 28, 32, 31, 25, 24] as const) tieTiles[id] = { ...tieTiles[id], owner: "B", harvestedThisTurn: true }
    const lockedA = freezeState({
      ...state,
      activePlayer: "B",
      tiles: tieTiles,
      treasury: { A: 35, B: 90 },
      techs: { A: ["Combat", "Navigation", "Medieval"], B: [] },
      science: { A: 0, B: 0 },
      connectedTiles: { A: [2, 1, 8, 7, 6], B: [33, 34, 27, 28, 32, 31, 25, 24] },
      tileFirstOwner: { 2: "A", 1: "A", 8: "A", 7: "A", 6: "A", 33: "B", 34: "B", 27: "B", 28: "B", 32: "B", 31: "B", 25: "B", 24: "B" },
      objectives: {
        A: { drawn: true, chosen: cardById("defeat", "A", 20), discarded: cardById("reach", "A", 20), completed: true, completedTurn: 4, vpBonusAwarded: 20 },
        B: { drawn: true, chosen: cardById("capture", "B", 20), discarded: cardById("reach", "B", 20), completed: false, completedTurn: null, vpBonusAwarded: 0 },
      },
    })
    // お題VPなしなら A と B の比較値を明示確認
    const vpNoObj = computeVpBreakdown(lockedA.tiles, lockedA.connectedTiles, lockedA.treasury, lockedA.defeatedEnemyCount, config, {
      science: { A: 36, B: 0 },
      exploredRuinsCount: { A: 0, B: 0 },
      techs: lockedA.techs,
      objectives: { A: 0, B: 0 },
    })
    const vpWithObj = computeVpBreakdown(lockedA.tiles, lockedA.connectedTiles, lockedA.treasury, lockedA.defeatedEnemyCount, config, {
      science: { A: 36, B: 0 },
      exploredRuinsCount: { A: 0, B: 0 },
      techs: lockedA.techs,
      objectives: computeObjectiveVpByPlayer(lockedA.objectives),
    })
    expect(vpWithObj.A.objectives).toBe(20)
    expect(vpWithObj.A.total - vpNoObj.A.total).toBe(20)
    expect(vpNoObj.A.total).toBeLessThan(vpNoObj.B.total)
    expect(vpWithObj.A.total).toBeGreaterThan(vpWithObj.B.total)

    const resolved = endPlayerTurn(lockedA)
    expect(resolved.ok).toBe(true)
    if (!resolved.ok) return
    expect(resolved.state.status).toBe("Finished")
    expect(resolved.state.winner).toBe("WinnerA")
    expect(resolved.state.vpBreakdown?.A.objectives).toBe(20)
  })
})

describe("M15 お題システム: シミュレーション完走", () => {
  it("heuristic / noisy-heuristic / mcts-fullinfo / ismcts でお題有効の対局が完走する", () => {
    const island = { manifest: CORE_ISLAND_MANIFESTS.astral_sanctuary, civA: "astral_none", civB: "astral_none" }
    for (const [policyA, policyB] of [
      ["heuristic", "heuristic"],
      ["noisy-heuristic", "heuristic"],
      ["mcts-fullinfo", "heuristic"],
      ["ismcts", "heuristic"],
    ] as const) {
      const res = playSimMatch({
        island,
        variant: BASELINE_VARIANT,
        seed: 42,
        policyA,
        policyB,
        mctsOptions: { iterations: 8 },
        ismctsOptions: { iterations: 6 },
      })
      expect(res.winner).not.toBe("NoWinner")
      expect(res.objectivesSummary).toBeDefined()
      if (res.turns >= 3) {
        expect(res.objectivesSummary?.A.chosenId).not.toBeNull()
        expect(res.objectivesSummary?.B.chosenId).not.toBeNull()
      }
    }
  })

  it("createInitialStateFromIsland でも objectivesEnabled が有効である", () => {
    const s = createInitialStateFromIsland(CORE_ISLAND_MANIFESTS.astral_sanctuary, { civA: "astral_none", civB: "astral_none", rngSeed: 7 })
    expect(s.config.objectivesEnabled).toBe(true)
    expect(s.objectives?.A.drawn).toBe(false)
    expect(s.objectives?.B.drawn).toBe(false)
  })
})
