import { describe, expect, it } from "vitest"
import { replayRecord } from "../../src/core/engine.ts"
import { getCoreIslandManifest } from "../../src/core/islands/index.ts"
import { chooseRuinsReward, endPlayerTurn, stepUnit } from "../../src/core/engine.ts"
import { createInitialStateFromIsland } from "../../src/core/engine.ts"
import {
  advanceAiStep,
  advanceAiTurn,
  availableActions,
  buildFacilityForSelection,
  chooseRuinsRewardAction,
  clickOrActivateTile,
  createAppState,
  endCurrentTurn,
  exportReplayRecord,
  openIslandSetup,
  setAiProfile,
  setMatchMode,
  startIslandMatch,
} from "../../src/web/controller.ts"

const ISLANDS = ["astral_sanctuary", "ferro_cogs", "spore_veins", "classic_mediterranean"] as const

function finishMatchViaController(islandId: (typeof ISLANDS)[number]) {
  let app = startIslandMatch(setAiProfile(setMatchMode(openIslandSetup(createAppState({ screen: "archipelago", islandId }), islandId), "human-vs-ai"), "balanced"))
  // 1手番目: 人間操作（ユニット選択 → 隣接平地へ移動 → 可能なら施設建設 → 手番終了）
  const startPos = app.game.units.A0.pos
  app = clickOrActivateTile(app, startPos)
  expect(app.selectedUnitId).toBe("A0")
  const moveTarget = app.game.board.graph
    .neighbors(startPos)
    .find((t) => app.game.board.graph.getTerrain(t) === "Land" && !Object.values(app.game.units).some((u) => u.pos === t))
  expect(moveTarget).toBeDefined()
  if (moveTarget !== undefined) {
    app = clickOrActivateTile(app, moveTarget)
    expect(app.game.units.A0.pos).toBe(moveTarget)
  }
  const acts = availableActions(app)
  if (acts.canBuild.Economic) {
    app = buildFacilityForSelection(app, "Economic")
  }
  app = endCurrentTurn(app)
  if (app.game.pendingRuinsChoices.length > 0) {
    app = chooseRuinsRewardAction(app, 0)
  }
  app = advanceAiTurn(app)

  // 以降: AI対AI切替で決着まで完走させる（人間の毎ターン操作と同一コントローラ経路）
  app = setMatchMode(app, "ai-vs-ai")
  let guard = 0
  while (app.game.status === "Playing" && guard < 2000) {
    app = advanceAiStep(app)
    guard += 1
  }
  return { app, guard }
}

describe("M14 Phase 6: 3島＋互換枠 統合E2E・固有ルール発火・決定論リプレイ", () => {
  it("全4島構成（astral_sanctuary / ferro_cogs / spore_veins / classic_mediterranean）を開始から決着まで完走し、決定論リプレイが完全一致する", () => {
    for (const islandId of ISLANDS) {
      const r1 = finishMatchViaController(islandId)
      const r2 = finishMatchViaController(islandId)
      expect(r1.guard, islandId).toBeLessThan(2000)
      expect(r1.app.game.status, islandId).toBe("Finished")
      expect(r1.app.game.winner, islandId).not.toBeNull()
      expect(r1.app.game.victoryReason, islandId).not.toBeNull()

      const record1 = exportReplayRecord(r1.app)
      const record2 = exportReplayRecord(r2.app)
      expect(record1, islandId).not.toBeNull()
      expect(record2, islandId).not.toBeNull()
      expect(record1).toEqual(record2)

      if (record1 !== null) {
        const replayed = replayRecord(record1, getCoreIslandManifest)
        expect(replayed.state.status, islandId).toBe("Finished")
        expect(replayed.state.winner, islandId).toBe(r1.app.game.winner)
        expect(replayed.state.victoryReason, islandId).toBe(r1.app.game.victoryReason)
        expect(replayed.state.turn, islandId).toBe(r1.app.game.turn)
        expect(replayed.state.treasury, islandId).toEqual(r1.app.game.treasury)
        expect(replayed.state.science, islandId).toEqual(r1.app.game.science)
        expect(replayed.state.factionEmblems, islandId).toEqual(r1.app.game.factionEmblems)
        expect(replayed.state.units, islandId).toEqual(r1.app.game.units)
      }
    }
  })

  it("ferro_cogs: 重装パラメータ・鉄橋初期道路・roadThreshold=1・低コスト施設が実プレイで機能する", () => {
    const app = startIslandMatch(openIslandSetup(createAppState({ screen: "archipelago", islandId: "ferro_cogs" }), "ferro_cogs"))
    expect(app.game.config.initialHp).toBe(7)
    expect(app.game.config.attackPower).toBe(4)
    expect(app.game.config.moveLimit).toBe(3)
    expect(app.game.config.roadThreshold).toBe(1)
    expect(app.game.config.economicFacilityCost).toBe(5)
    expect(app.game.config.defenseFacilityCost).toBe(3)
    expect(app.game.tiles[15].hasRoad).toBe(true)
    expect(app.game.tiles[20].hasRoad).toBe(true)

    // 初期未道路の平地（例: #8）を1回踏むだけで道路が開通する（roadThreshold=1）。
    expect(app.game.tiles[8].hasRoad).toBe(false)
    let after = clickOrActivateTile(app, app.game.units.A0.pos)
    after = clickOrActivateTile(after, 8)
    expect(after.game.units.A0.pos).toBe(8)
    expect(after.game.tiles[8].hasRoad).toBe(true)
  })

  it("spore_veins: 森の1回道路化（ForestRoadOnePass）・森回復（TerrainRegenerate）・遺跡紋章と上限3超過フォールバックが機能する", () => {
    const manifest = getCoreIslandManifest("spore_veins")
    const civIds = Object.keys(manifest.ruleset.civilizations)
    let state = createInitialStateFromIsland(manifest, {
      civA: civIds[0],
      civB: civIds[0],
    })
    // #3 は森（Forest）。1回踏むと即 hasRoad=true になり、平地 #8 は1回では道路にならない。
    expect(state.board.graph.getLandFeature(3)).toBe("Forest")
    expect(state.tiles[3].hasRoad).toBe(false)
    const stepForest = stepUnit(state, "A0", 3)
    expect(stepForest.ok).toBe(true)
    expect(stepForest.state.tiles[3].hasRoad).toBe(true)

    const stepPlain = stepUnit(state, "A0", 8)
    expect(stepPlain.ok).toBe(true)
    expect(stepPlain.state.tiles[8].hasRoad).toBe(false)

    // 森でのターン末自動回復（TerrainRegenerate +1）: 接続済み #3（森）で手番終了すると、基礎回復(+1)＋森回復(+1)で 2→4 へ回復する。
    // 対照群 astral_sanctuary では同一条件の #3 で基礎回復(+1)のみの 2→3 に留まる。
    const damagedInSporeForest = {
      ...stepForest.state,
      units: {
        ...stepForest.state.units,
        A0: { ...stepForest.state.units.A0, pos: 3, hp: 2 },
      },
    }
    const sporeEnded = endPlayerTurn(damagedInSporeForest)
    expect(sporeEnded.ok).toBe(true)
    expect(sporeEnded.state.units.A0.hp).toBe(4)

    const astralBase = createInitialStateFromIsland(getCoreIslandManifest("astral_sanctuary"), {
      civA: "astral_none",
      civB: "astral_none",
    })
    const astralDamaged = {
      ...astralBase,
      units: {
        ...astralBase.units,
        A0: { ...astralBase.units.A0, pos: 3, hp: 2 },
      },
    }
    const astralEnded = endPlayerTurn(astralDamaged)
    expect(astralEnded.ok).toBe(true)
    expect(astralEnded.state.units.A0.hp).toBe(3)

    // 遺跡紋章: A0 で遺跡 #6（#2 → #7 → #6）へ進入して手番終了し、実プレイの RuinsRewardChoice から紋章獲得＋上限3超過フォールバックを検証。
    const stepToForest = stepUnit(state, "A0", 7)
    expect(stepToForest.ok).toBe(true)
    const stepToRuins = stepUnit(stepToForest.state, "A0", 6)
    expect(stepToRuins.ok).toBe(true)
    const awaitingRuins = endPlayerTurn(stepToRuins.state)
    expect(awaitingRuins.ok).toBe(true)
    expect(awaitingRuins.state.phase).toBe("RuinsRewardChoice")
    expect(awaitingRuins.state.pendingRuinsChoices.length).toBe(1)

    const firstReward = chooseRuinsReward(awaitingRuins.state, 0)
    expect(firstReward.ok).toBe(true)
    const gainedEmblems = firstReward.state.factionEmblems?.A ?? []
    expect(gainedEmblems.length).toBe(1)

    const sampleEmblem = gainedEmblems[0]
    const cappedEmblems = [
      sampleEmblem,
      { ...sampleEmblem, emblemId: "emblem_extra_2", effect: { ...sampleEmblem.effect, stackKey: "extra_2" } },
      { ...sampleEmblem, emblemId: "emblem_extra_3", effect: { ...sampleEmblem.effect, stackKey: "extra_3" } },
    ]
    const cappedState = {
      ...awaitingRuins.state,
      treasury: { ...awaitingRuins.state.treasury, A: 10 },
      science: { ...awaitingRuins.state.science, A: 5 },
      factionEmblems: { A: cappedEmblems, B: awaitingRuins.state.factionEmblems?.B ?? [] },
    }
    const normalTreasuryGain = firstReward.state.treasury.A - awaitingRuins.state.treasury.A
    const normalScienceGain = firstReward.state.science.A - awaitingRuins.state.science.A
    const chosen = chooseRuinsReward(cappedState, 0)
    expect(chosen.ok).toBe(true)
    expect(chosen.state.factionEmblems?.A).toEqual(cappedEmblems)
    expect(chosen.state.treasury.A).toBe(10 + normalTreasuryGain + 4)
    expect(chosen.state.science.A).toBe(5 + normalScienceGain + 4)
  })

  it("astral_sanctuary: M10基準値（HP4/ATK3/roadThreshold=2）と平地1回踏破時の非道路化が一致する", () => {
    const app = startIslandMatch(openIslandSetup(createAppState({ screen: "archipelago", islandId: "astral_sanctuary" }), "astral_sanctuary"))
    expect(app.game.config.initialHp).toBe(4)
    expect(app.game.config.attackPower).toBe(3)
    expect(app.game.config.roadThreshold).toBe(2)
    let after = clickOrActivateTile(app, app.game.units.A0.pos)
    after = clickOrActivateTile(after, 8)
    expect(after.game.tiles[8].hasRoad).toBe(false)
  })
})
