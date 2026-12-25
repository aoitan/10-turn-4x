// M5c-T02: 遺跡の選択式報酬フレームワーク（RuinsRewardChoice フェーズ・行動枠0・複数遺跡キュー・霧秘匿・AI フック）の TS コア。
// 根拠: docs/handoffs/tasks/M5c-T02-core-ai.md、docs/decisions/decision-log.md §12（M5c-01〜M5c-04）、
// formal/f7_ruins_choice.qnt、docs/handoffs/tasks/M5c-T01-report.md §5。
// 盤面は 7×7（grid7x7_hex）。遺跡は 7・21・35。A 首都 3（A0@3・A1@2）、B 首都 45（B0@45・B1@44）。
// B の初期視界は {37,44,45} とその隣接で、7・21 は B の視界外。
import { describe, expect, it } from "vitest"
import {
  AI_PROFILES,
  M5A_RULE_CONFIG as M5A_FROM_ENGINE,
  additionalResearch,
  applyCommand,
  attackUnit,
  buildAiDecisionContext,
  buildFacility,
  chooseRuinsReward,
  createInitialState,
  decideAiCommand,
  drawRuinsCandidates,
  endPlayerTurn,
  isEventObservableBy,
  projectEventsForPlayer,
  projectObservation,
  rangedAttackUnit,
  recruitUnit,
  runAiTurn,
  scoreRuinsRewardOption,
  simulateAiMatch,
  stepAiPlayer,
  stepUnit,
  unlockTech,
  validateChooseRuinsReward,
} from "../../src/core/engine.ts"
import type { AiDecisionContext, AiProfile, EngineState } from "../../src/core/engine.ts"
import { GAME_EVENT_KINDS, eventsOfKind } from "../../src/core/events.ts"
import type { GameEvent } from "../../src/core/events.ts"
import { nextRngUint32 } from "../../src/core/rng.ts"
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
import {
  CLASSIC_RUINS_OPTION_ID,
  applyRuinsRewardOption,
  getRuinsRewardPool,
} from "../../src/core/ruins.ts"
import { COMMAND_REJECTION_REASONS } from "../../src/core/types.ts"
import type { BoardId, RuinsRewardOption, TileId, UnitId } from "../../src/core/types.ts"
import { craft, ok, reasonOf } from "./helpers/m4a-craft.ts"
import type { Patch } from "./helpers/m4a-craft.ts"

const init = (overrides: Partial<RuleConfig> = {}): EngineState =>
  createInitialState("grid7x7_hex", createRuleConfig({ ...M5C_RULE_CONFIG, ...overrides }))

/** 遺跡の上に部隊を置いた A の手番（終了直前）。 */
const onRuins = (config: Partial<RuleConfig>, units: Readonly<Record<UnitId, { pos: TileId }>>, extra: Patch = {}): EngineState =>
  craft(init(config), { ...extra, units: { ...units, ...extra.units } })

/** A1 を遺跡 7 に置いて手番を終え、選択フェーズに入った状態。 */
function enterChoice(config: Partial<RuleConfig> = {}, extra: Patch = {}): { before: EngineState; state: EngineState; events: readonly GameEvent[] } {
  const before = onRuins(config, { A1: { pos: 7 } }, extra)
  const { state, events } = ok(endPlayerTurn(before))
  return { before, state, events }
}

const kinds = (events: readonly GameEvent[]): string[] => events.map((e) => e.kind)

const option = (id: string, effects: RuinsRewardOption["effects"], tags?: readonly string[]): RuinsRewardOption => ({
  id,
  label: id,
  effects,
  ...(tags === undefined ? {} : { tags }),
})

describe("M5c-T02: 型・設定・プール（M5c-02）", () => {
  it("ruinsConfigPresetTest: M3・M4A・M4B・M5A は選択なし、M5C は M5A に選択だけを重ねた値、DEFAULT は M10", () => {
    for (const config of [M3_RULE_CONFIG, M4A_RULE_CONFIG, M4B_RULE_CONFIG, M5A_RULE_CONFIG]) {
      expect(config.ruinsChoiceEnabled).toBe(false)
      expect(config.ruinsCandidateCount).toBe(1)
    }
    expect(M5A_RULE_CONFIG).toEqual({ ...M4B_RULE_CONFIG, fogEnabled: true, ruinsChoiceEnabled: false, ruinsCandidateCount: 1 })
    expect(M5C_RULE_CONFIG).toEqual({ ...M5A_RULE_CONFIG, ruinsChoiceEnabled: true, ruinsCandidateCount: 1 })
    expect(DEFAULT_RULE_CONFIG).toBe(M16_RULE_CONFIG)
    expect(M9_RULE_CONFIG.ruinsCandidateCount).toBe(3)
    expect(M8_RULE_CONFIG.ruinsCandidateCount).toBe(3)
    expect(Object.isFrozen(M5A_RULE_CONFIG)).toBe(true)
    expect(M5A_FROM_ENGINE).toBe(M5A_RULE_CONFIG)
  })

  it("ruinsConfigValidationTest: ruinsCandidateCount は1以上の整数、ruinsChoiceEnabled は真偽値でなければ RangeError", () => {
    expect(createRuleConfig().ruinsChoiceEnabled).toBe(true)
    expect(createRuleConfig({ ruinsCandidateCount: 3 }).ruinsCandidateCount).toBe(3)
    expect(() => createRuleConfig({ ruinsCandidateCount: 0 })).toThrow(RangeError)
    expect(() => createRuleConfig({ ruinsCandidateCount: 1.5 })).toThrow(RangeError)
    expect(() => createRuleConfig({ ruinsChoiceEnabled: 1 as unknown as boolean })).toThrow(RangeError)
  })

  it("ruinsTypesTest: 拒否理由 InvalidRuinsChoice とイベント RuinsRewardOffered が一覧にある", () => {
    expect(COMMAND_REJECTION_REASONS).toContain("InvalidRuinsChoice")
    expect(GAME_EVENT_KINDS).toContain("RuinsRewardOffered")
  })

  it("ruinsPoolTest: M5C 既定プールは classic_ruins_cache の1種で、効果は従来の遺跡報酬と同値", () => {
    expect(CLASSIC_RUINS_OPTION_ID).toBe("classic_ruins_cache")
    const pool = getRuinsRewardPool(M5C_RULE_CONFIG)
    expect(pool).toHaveLength(1)
    expect(pool[0]).toMatchObject({
      id: CLASSIC_RUINS_OPTION_ID,
      effects: { treasury: M5C_RULE_CONFIG.ruinsExploreTreasury, science: M5C_RULE_CONFIG.ruinsExploreScience },
      tags: ["economy", "science"],
      tier: 1,
    })
    expect(typeof pool[0].label).toBe("string")
    expect(getRuinsRewardPool({ ruinsExploreTreasury: 7, ruinsExploreScience: 2 })[0].effects).toEqual({ treasury: 7, science: 2 })
  })

  it("ruinsApplyOptionTest: 効果は資金・科学を加え、回復は生存部隊だけに上限 initialHp まで適用する", () => {
    const s = craft(init(), { units: { A1: { hp: 1 } } })
    const out = applyRuinsRewardOption(
      { treasury: s.treasury, science: s.science, units: s.units },
      "A",
      "A1",
      option("x", { treasury: 3, science: 5, heal: 10 }),
      s.config,
    )
    expect(out.treasury).toEqual({ A: s.treasury.A + 3, B: s.treasury.B })
    expect(out.science).toEqual({ A: s.science.A + 5, B: s.science.B })
    expect(out.units.A1.hp).toBe(s.config.initialHp)
    expect(out.applied).toEqual({ treasury: 3, science: 5, heal: s.config.initialHp - 1 })
    expect(s.units.A1.hp).toBe(1)
    const dead = craft(init(), { units: { A1: { hp: 0 } } })
    const none = applyRuinsRewardOption(
      { treasury: dead.treasury, science: dead.science, units: dead.units },
      "A",
      "A1",
      option("y", { heal: 2 }),
      dead.config,
    )
    expect(none.units.A1.hp).toBe(0)
    expect(none.applied).toEqual({ treasury: 0, science: 0, heal: 0 })
  })
})

describe("M5c-T02: 抽選（drawRuinsCandidates）", () => {
  const pool: readonly RuinsRewardOption[] = Object.freeze(
    ["a", "b", "c", "d", "e"].map((id, i) => Object.freeze(option(id, { treasury: i }))),
  )

  it("drawNoConsumeTest: pool.length <= count なら乱数を消費せず、プール先頭 count 件をそのまま返す", () => {
    for (const count of [5, 6, 10]) {
      const out = drawRuinsCandidates(pool, count, 12345)
      expect(out.nextRngState).toBe(12345)
      expect(out.candidates).toEqual(pool)
    }
    const single = getRuinsRewardPool(M5C_RULE_CONFIG)
    expect(drawRuinsCandidates(single, 1, 999)).toEqual({ candidates: single, nextRngState: 999 })
  })

  it("drawDeterministicTest: pool.length > count なら Mulberry32 を count 回だけ進め、同シードで同結果・重複なし・元配列不変", () => {
    const snapshot = JSON.stringify(pool)
    const x = drawRuinsCandidates(pool, 3, 20261129)
    const y = drawRuinsCandidates(pool, 3, 20261129)
    expect(y).toEqual(x)
    expect(x.candidates).toHaveLength(3)
    expect(new Set(x.candidates.map((c) => c.id)).size).toBe(3)
    for (const c of x.candidates) expect(pool).toContain(c)
    let expected = 20261129
    for (let i = 0; i < 3; i++) expected = nextRngUint32(expected).nextState
    expect(x.nextRngState).toBe(expected)
    expect(JSON.stringify(pool)).toBe(snapshot)
    const outcomes = new Set(Array.from({ length: 20 }, (_, seed) => drawRuinsCandidates(pool, 2, seed).candidates.map((c) => c.id).join()))
    expect(outcomes.size).toBeGreaterThan(1)
  })
})

describe("M5c-T02: 選択フェーズへの突入（M5c-01）", () => {
  it("ruinsChoiceEnterTest: 未探索遺跡の初回領有で RuinsRewardChoice へ入り、②〜⑧を保留する", () => {
    const { before, state, events } = enterChoice()
    expect(state.phase).toBe("RuinsRewardChoice")
    expect(state.status).toBe("Playing")
    expect(state.activePlayer).toBe("A")
    expect(state.turn).toBe(1)
    expect(state.remainingSlots).toBe(before.remainingSlots)
    expect(state.maxSlotsThisTurn).toBe(before.maxSlotsThisTurn)
    expect(state.connectedTiles).toEqual(before.connectedTiles)
    expect(state.tiles[7].owner).toBe("A")
    expect(state.tiles[7].ruinsExplored).toBe(false)
    expect(state.exploredRuinsCount).toEqual({ A: 0, B: 0 })
    expect(state.rngState).toBe(before.rngState)
    expect(state.pendingRuinsChoices).toEqual([{ unitId: "A1", tileId: 7, candidates: getRuinsRewardPool(state.config) }])
    expect(Object.isFrozen(state.pendingRuinsChoices)).toBe(true)
    expect(Object.isFrozen(state.pendingRuinsChoices[0].candidates)).toBe(true)
    expect(kinds(events)).toContain("TilesCapturedAtTurnEnd")
    expect(kinds(events)).toContain("RuinsRewardOffered")
    for (const k of ["RuinsExplored", "StableProductionCollected", "UnitAutoHealed", "PlayerTurnEnded", "TurnAdvanced", "GameEnded"]) {
      expect(kinds(events)).not.toContain(k)
    }
    expect(eventsOfKind(events, "RuinsRewardOffered")).toEqual([
      expect.objectContaining({ player: "A", tileId: 7, unitId: "A1", candidates: getRuinsRewardPool(state.config) }),
    ])
    // 先着収入は ① で加える（遺跡報酬は加えない）。
    const first = eventsOfKind(events, "FirstArrivalIncomeGranted").filter((e) => e.tileId === 7)
    expect(first).toHaveLength(1)
    expect(state.treasury.A).toBe(before.treasury.A + first[0].amount)
    expect(state.nextSeq).toBe(before.nextSeq + events.length)
  })

  it("ruinsChoiceZeroSlotTest: 行動枠0でも選択フェーズに入り、選択は行動枠を消費しない", () => {
    const { state } = enterChoice({}, { remainingSlots: 0 })
    expect(state.phase).toBe("RuinsRewardChoice")
    expect(state.remainingSlots).toBe(0)
    expect(validateChooseRuinsReward(state, 0)).toEqual({ ok: true })
    const two = ok(endPlayerTurn(onRuins({}, { A0: { pos: 21 }, A1: { pos: 7 } }, { remainingSlots: 2 }))).state
    const mid = ok(chooseRuinsReward(two, 0)).state
    expect(mid.remainingSlots).toBe(2)
  })

  it("ruinsChoiceRejectsOthersTest: 選択フェーズ中は ChooseRuinsReward 以外の全操作を WrongPhase で拒否する", () => {
    const { state } = enterChoice({ initialTreasury: 40, initialScience: 40 })
    const results = [
      stepUnit(state, "A0", 4),
      attackUnit(state, "A0", 4),
      rangedAttackUnit(state, "A0", 17),
      buildFacility(state, "A0", "Economic"),
      recruitUnit(state),
      unlockTech(state, "Combat"),
      additionalResearch(state),
      endPlayerTurn(state),
    ]
    for (const result of results) {
      expect(reasonOf(result)).toBe("WrongPhase")
      expect(result.state).toBe(state)
      expect(result.events).toEqual([])
    }
  })

  it("ruinsChoiceInvalidIndexTest: 範囲外・非整数は InvalidRuinsChoice、手番中は WrongPhase、決着後は GameFinished", () => {
    const { state } = enterChoice()
    for (const index of [1, -1, 0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(reasonOf(chooseRuinsReward(state, index))).toBe("InvalidRuinsChoice")
    }
    expect(reasonOf(chooseRuinsReward(init(), 0))).toBe("WrongPhase")
    expect(reasonOf(chooseRuinsReward({ ...state, status: "Finished" }, 0))).toBe("GameFinished")
    expect(reasonOf(chooseRuinsReward({ ...state, pendingRuinsChoices: [] }, 0))).toBe("InvalidRuinsChoice")
    expect(reasonOf(applyCommand(state, { kind: "ChooseRuinsReward", choiceIndex: 3 }))).toBe("InvalidRuinsChoice")
  })

  it("ruinsChooseCompletesTurnTest: 選択で報酬を確定し、②〜⑧を完遂して手番を交代する", () => {
    const { state } = enterChoice()
    const { state: after, events } = ok(applyCommand(state, { kind: "ChooseRuinsReward", choiceIndex: 0 }))
    expect(after.phase).toBe("PlayerTurn")
    expect(after.activePlayer).toBe("B")
    expect(after.pendingRuinsChoices).toEqual([])
    expect(after.tiles[7].ruinsExplored).toBe(true)
    expect(after.exploredRuinsCount.A).toBe(1)
    expect(eventsOfKind(events, "RuinsExplored")).toEqual([
      expect.objectContaining({
        player: "A",
        tileId: 7,
        unitId: "A1",
        rewardId: CLASSIC_RUINS_OPTION_ID,
        treasuryBonus: state.config.ruinsExploreTreasury,
        scienceBonus: state.config.ruinsExploreScience,
        newTreasury: state.treasury.A + state.config.ruinsExploreTreasury,
        newScience: state.science.A + state.config.ruinsExploreScience,
      }),
    ])
    const k = kinds(events)
    expect(k.indexOf("RuinsExplored")).toBeLessThan(k.indexOf("StableProductionCollected"))
    expect(k.indexOf("StableProductionCollected")).toBeLessThan(k.indexOf("PlayerTurnEnded"))
    expect(k.indexOf("PlayerTurnEnded")).toBeLessThan(k.indexOf("TurnAdvanced"))
    expect(events[0].seq).toBe(state.nextSeq)
    expect(after.nextSeq).toBe(state.nextSeq + events.length)
    expect(Object.isFrozen(after)).toBe(true)
  })

  it("ruinsChoiceEquivalenceTest: 選択後の最終状態は選択なし（即時適用）の手番終了と一致し、乱数も消費しない", () => {
    const withChoice = enterChoice()
    const finalChoice = ok(chooseRuinsReward(withChoice.state, 0)).state
    const immediate = ok(endPlayerTurn(onRuins({ ruinsChoiceEnabled: false }, { A1: { pos: 7 } }))).state
    const pick = (s: EngineState) => ({
      turn: s.turn,
      activePlayer: s.activePlayer,
      phase: s.phase,
      remainingSlots: s.remainingSlots,
      maxSlotsThisTurn: s.maxSlotsThisTurn,
      units: s.units,
      tiles: s.tiles,
      treasury: s.treasury,
      science: s.science,
      exploredRuinsCount: s.exploredRuinsCount,
      connectedTiles: s.connectedTiles,
      rngState: s.rngState,
      fog: s.fog,
      pendingRuinsChoices: s.pendingRuinsChoices,
    })
    expect(pick(finalChoice)).toEqual(pick(immediate))
    expect(finalChoice.rngState).toBe(withChoice.before.rngState)
  })

  it("ruinsMultiQueueTest: 同一手番の2遺跡は部隊 ID 順のキューになり、1件目の後も選択フェーズが続く", () => {
    const before = onRuins({}, { A0: { pos: 21 }, A1: { pos: 7 } })
    const entered = ok(endPlayerTurn(before))
    expect(entered.state.phase).toBe("RuinsRewardChoice")
    expect(entered.state.pendingRuinsChoices.map((p) => [p.unitId, p.tileId])).toEqual([
      ["A0", 21],
      ["A1", 7],
    ])
    expect(eventsOfKind(entered.events, "RuinsRewardOffered").map((e) => e.tileId)).toEqual([21, 7])
    const first = ok(chooseRuinsReward(entered.state, 0))
    expect(first.state.phase).toBe("RuinsRewardChoice")
    expect(first.state.activePlayer).toBe("A")
    expect(first.state.pendingRuinsChoices.map((p) => p.tileId)).toEqual([7])
    expect(first.state.tiles[21].ruinsExplored).toBe(true)
    expect(first.state.tiles[7].ruinsExplored).toBe(false)
    expect(first.state.exploredRuinsCount.A).toBe(1)
    expect(kinds(first.events)).toEqual(["RuinsExplored"])
    expect(reasonOf(endPlayerTurn(first.state))).toBe("WrongPhase")
    const second = ok(chooseRuinsReward(first.state, 0))
    expect(second.state.phase).toBe("PlayerTurn")
    expect(second.state.activePlayer).toBe("B")
    expect(second.state.exploredRuinsCount.A).toBe(2)
    expect(second.state.tiles[7].ruinsExplored).toBe(true)
    expect(kinds(second.events)[0]).toBe("RuinsExplored")
    expect(kinds(second.events)).toContain("TurnAdvanced")
  })

  it("ruinsRecaptureNoRewardTest: 探索済みの遺跡の再領有は再提示・再報酬しない", () => {
    const before = onRuins({}, { A1: { pos: 7 } }, { owners: { 7: "B" }, ruinsExplored: [7] })
    const { state, events } = ok(endPlayerTurn(before))
    expect(state.phase).toBe("PlayerTurn")
    expect(state.activePlayer).toBe("B")
    expect(state.pendingRuinsChoices).toEqual([])
    expect(kinds(events)).not.toContain("RuinsRewardOffered")
    expect(kinds(events)).not.toContain("RuinsExplored")
    expect(state.exploredRuinsCount.A).toBe(0)
  })

  it("ruinsChoiceDisabledTest: ruinsChoiceEnabled が false（M5A・M4B）なら従来どおり即時適用する", () => {
    for (const preset of [M5A_RULE_CONFIG, M4B_RULE_CONFIG]) {
      const before = craft(createInitialState("grid7x7_hex", preset), { units: { A1: { pos: 7 } } })
      const { state, events } = ok(endPlayerTurn(before))
      expect(state.phase).toBe("PlayerTurn")
      expect(state.activePlayer).toBe("B")
      expect(state.tiles[7].ruinsExplored).toBe(true)
      expect(state.exploredRuinsCount.A).toBe(1)
      expect(state.pendingRuinsChoices).toEqual([])
      expect(kinds(events)).not.toContain("RuinsRewardOffered")
      const explored = eventsOfKind(events, "RuinsExplored")
      expect(explored).toHaveLength(1)
      expect(explored[0].rewardId).toBeUndefined()
      expect(explored[0].treasuryBonus).toBe(preset.ruinsExploreTreasury)
    }
  })

  it("ruinsCapitalFallOrderTest: 首都陥落は選択フェーズ中は保留され、最後の選択の後に決着する", () => {
    const { state } = enterChoice({}, { units: { A0: { pos: 45 }, B0: { hp: 0 } } })
    expect(state.phase).toBe("RuinsRewardChoice")
    expect(state.status).toBe("Playing")
    expect(state.tiles[45].owner).toBe("A")
    expect(state.winner).toBe("NoWinner")
    const { state: done, events } = ok(chooseRuinsReward(state, 0))
    expect(done.phase).toBe("GameOver")
    expect(done.status).toBe("Finished")
    expect(done.victoryReason).toBe("CapitalFall")
    expect(done.winner).toBe("WinnerA")
    expect(done.exploredRuinsCount.A).toBe(1)
    expect(done.vpBreakdown?.A.ruinsExplored).toBe(done.config.vpPerRuins)
    expect(done.pendingRuinsChoices).toEqual([])
    const k = kinds(events)
    expect(k.indexOf("RuinsExplored")).toBeLessThan(k.indexOf("GameEnded"))
    expect(k).not.toContain("StableProductionCollected")
  })

  it("ruinsEconomicVictoryOrderTest: 経済勝利の判定は遺跡報酬の確定後に行う", () => {
    const { state } = enterChoice({ economicVictoryTiles: 1, economicVictoryTreasury: 1 })
    expect(state.status).toBe("Playing")
    const { state: done, events } = ok(chooseRuinsReward(state, 0))
    expect(done.victoryReason).toBe("EconomicVictory")
    expect(done.status).toBe("Finished")
    const k = kinds(events)
    expect(k.indexOf("RuinsExplored")).toBeLessThan(k.indexOf("StableProductionCollected"))
    expect(k.indexOf("StableProductionCollected")).toBeLessThan(k.indexOf("GameEnded"))
  })
})

describe("M5c-T02: 観測射影の秘匿（M5c-03）", () => {
  it("ruinsObservationActiveTest: 手番側と God には選択フェーズと先頭の保留を公開する", () => {
    const { state } = enterChoice()
    for (const viewer of ["A", "God"] as const) {
      const o = projectObservation(state, viewer)
      expect(o.phase).toBe("RuinsRewardChoice")
      expect(o.pendingRuinsChoice).toEqual(state.pendingRuinsChoices[0])
    }
    expect(projectObservation(init(), "A").pendingRuinsChoice).toBeNull()
  })

  it("ruinsObservationHiddenTest: 霧ありの進行中、相手には PlayerTurn・保留なしに正規化する", () => {
    const { state } = enterChoice()
    const o = projectObservation(state, "B")
    expect(o.phase).toBe("PlayerTurn")
    expect(o.pendingRuinsChoice).toBeNull()
    expect(o.tiles[7].visibility).not.toBe("Visible")
  })

  it("ruinsObservationNoFogTest: 霧なしなら相手にも選択フェーズと保留を公開する", () => {
    const { state } = enterChoice({ fogEnabled: false })
    const o = projectObservation(state, "B")
    expect(o.phase).toBe("RuinsRewardChoice")
    expect(o.pendingRuinsChoice).toEqual(state.pendingRuinsChoices[0])
  })

  it("ruinsEventSecrecyTest: RuinsRewardOffered と RuinsExplored は進行中の相手に見せず、決着後は全公開", () => {
    const { before, state, events } = enterChoice()
    const offered = eventsOfKind(events, "RuinsRewardOffered")[0]
    expect(isEventObservableBy(offered, "A", before, state)).toBe(true)
    expect(isEventObservableBy(offered, "God", before, state)).toBe(true)
    expect(isEventObservableBy(offered, "B", before, state)).toBe(false)
    expect(kinds(projectEventsForPlayer(events, "B", before, state))).not.toContain("RuinsRewardOffered")
    const chosen = ok(chooseRuinsReward(state, 0))
    const explored = eventsOfKind(chosen.events, "RuinsExplored")[0]
    expect(isEventObservableBy(explored, "B", state, chosen.state)).toBe(false)
    expect(isEventObservableBy(explored, "A", state, chosen.state)).toBe(true)
    // 霧なしは相手にも見える。
    const noFog = enterChoice({ fogEnabled: false })
    const offeredNoFog = eventsOfKind(noFog.events, "RuinsRewardOffered")[0]
    expect(isEventObservableBy(offeredNoFog, "B", noFog.before, noFog.state)).toBe(true)
  })

  it("ruinsFinishedDisclosureTest: 決着後は A・B・God に選択の過去ログを全公開する", () => {
    const { before, state, events } = enterChoice({}, { units: { A0: { pos: 45 }, B0: { hp: 0 } } })
    const done = ok(chooseRuinsReward(state, 0)).state
    const offered = eventsOfKind(events, "RuinsRewardOffered")[0]
    for (const viewer of ["A", "B", "God"] as const) {
      expect(isEventObservableBy(offered, viewer, before, done)).toBe(true)
      const o = projectObservation(done, viewer)
      expect(o.phase).toBe("GameOver")
      expect(o.pendingRuinsChoice).toBeNull()
    }
  })
})

/** 観測コンテキストの保留候補だけを差し替える。 */
function withCandidates(ctx: AiDecisionContext, candidates: readonly RuinsRewardOption[]): AiDecisionContext {
  const pending = ctx.observation.pendingRuinsChoice
  if (pending === null) throw new Error("保留がない")
  return { ...ctx, observation: { ...ctx.observation, pendingRuinsChoice: { ...pending, candidates } } }
}

describe("M5c-T02: AI の選択フック（M5c-04）", () => {
  it("aiScoreRuinsOptionTest: 全プロファイルで有限のスコアと理由を返し、効果が大きいほど高い", () => {
    const ctx = buildAiDecisionContext(enterChoice().state, "A")
    for (const profile of AI_PROFILES) {
      const small = scoreRuinsRewardOption(option("s", { treasury: 1 }), ctx, profile)
      const large = scoreRuinsRewardOption(option("l", { treasury: 6, science: 6 }), ctx, profile)
      expect(Number.isFinite(small.score)).toBe(true)
      expect(typeof small.reason).toBe("string")
      expect(large.score).toBeGreaterThan(small.score)
      // 未知のフィールドや空の効果も安全に扱う。
      const odd = { id: "odd", label: "odd", effects: {}, extra: 1 } as unknown as RuinsRewardOption
      expect(Number.isFinite(scoreRuinsRewardOption(odd, ctx, profile).score)).toBe(true)
    }
  })

  it("aiScoreProfileTest: science は科学を、aggressive は資金（行動枠閾値）を、それぞれ同量の他方より重く見る", () => {
    const ctx = buildAiDecisionContext(enterChoice({ initialTreasury: 10 }).state, "A")
    const sci = option("sci", { science: 4 })
    const gold = option("gold", { treasury: 4 })
    expect(scoreRuinsRewardOption(sci, ctx, "science").score).toBeGreaterThan(scoreRuinsRewardOption(gold, ctx, "science").score)
    expect(scoreRuinsRewardOption(gold, ctx, "aggressive").score).toBeGreaterThan(scoreRuinsRewardOption(sci, ctx, "aggressive").score)
    const pickedSci = decideAiCommand(withCandidates(ctx, [gold, sci]), "science").command
    expect(pickedSci).toEqual({ kind: "ChooseRuinsReward", choiceIndex: 1 })
    const pickedGold = decideAiCommand(withCandidates(ctx, [sci, gold]), "aggressive").command
    expect(pickedGold).toEqual({ kind: "ChooseRuinsReward", choiceIndex: 1 })
  })

  it("aiScoreRuinsOptionPrototypeTagsTest: 継承プロパティ名のタグ（toString・constructor・__proto__ 等）は +0 扱いで、スコアは有限・高得点候補が1位", () => {
    // M5c-A01 SOL-02 / LUNA-01: 評価表の自前プロパティだけを加点する。
    const ctx = buildAiDecisionContext(enterChoice().state, "A")
    const inheritedTags = ["toString", "constructor", "__proto__", "valueOf", "hasOwnProperty"]
    for (const profile of AI_PROFILES) {
      const plainLow = scoreRuinsRewardOption(option("low", { treasury: 1 }), ctx, profile).score
      const high = option("high", { treasury: 10 })
      const highScore = scoreRuinsRewardOption(high, ctx, profile).score
      expect(Number.isFinite(highScore)).toBe(true)
      for (const tag of inheritedTags) {
        const tagged = option("low", { treasury: 1 }, [tag])
        const score = scoreRuinsRewardOption(tagged, ctx, profile).score
        expect(Number.isFinite(score), `${profile}/${tag}`).toBe(true)
        // 既知タグ（economy・science）以外の継承タグは +0。
        expect(score, `${profile}/${tag}`).toBe(plainLow)
        expect(highScore).toBeGreaterThan(score)
        const decision = decideAiCommand(withCandidates(ctx, [tagged, high]), profile)
        expect(decision.command, `${profile}/${tag}`).toEqual({ kind: "ChooseRuinsReward", choiceIndex: 1 })
        expect(Number.isFinite(decision.score)).toBe(true)
      }
      // 全継承タグを同時に付けても同じ。
      const allTagged = option("low", { treasury: 1 }, inheritedTags)
      expect(scoreRuinsRewardOption(allTagged, ctx, profile).score).toBe(plainLow)
      expect(decideAiCommand(withCandidates(ctx, [allTagged, high]), profile).command).toEqual({
        kind: "ChooseRuinsReward",
        choiceIndex: 1,
      })
    }
    // 既知タグは従来どおり加点される（science プロファイルの science タグは +1）。
    const sciPlain = scoreRuinsRewardOption(option("s", { treasury: 1 }), ctx, "science").score
    expect(scoreRuinsRewardOption(option("s", { treasury: 1 }, ["science"]), ctx, "science").score).toBe(sciPlain + 1)
  })

  it("aiChooseRuinsDecisionTest: 選択フェーズでは全プロファイルが評価フック経由で ChooseRuinsReward を返す", () => {
    const { state } = enterChoice()
    const ctx = buildAiDecisionContext(state, "A")
    for (const profile of AI_PROFILES) {
      const decision = decideAiCommand(ctx, profile)
      expect(decision.command).toEqual({ kind: "ChooseRuinsReward", choiceIndex: 0 })
      expect(decision.score).toBe(scoreRuinsRewardOption(state.pendingRuinsChoices[0].candidates[0], ctx, profile).score)
      expect(decision.profile).toBe(profile)
    }
    // 相手から見ると自分の手番ではない。
    expect(decideAiCommand(buildAiDecisionContext(state, "B")).command).toEqual({ kind: "EndPlayerTurn" })
  })

  it("aiChooseRuinsTieBreakTest: 同点は option.id 昇順、さらに同じなら choiceIndex 昇順。候補0件は choiceIndex 0", () => {
    const ctx = buildAiDecisionContext(enterChoice().state, "A")
    const same = { treasury: 4, science: 4 }
    expect(decideAiCommand(withCandidates(ctx, [option("zeta", same), option("alpha", same)])).command).toEqual({
      kind: "ChooseRuinsReward",
      choiceIndex: 1,
    })
    expect(decideAiCommand(withCandidates(ctx, [option("dup", same), option("dup", same)])).command).toEqual({
      kind: "ChooseRuinsReward",
      choiceIndex: 0,
    })
    expect(decideAiCommand(withCandidates(ctx, [])).command).toEqual({ kind: "ChooseRuinsReward", choiceIndex: 0 })
  })

  it("aiStepChoosesRuinsTest: stepAiPlayer は選択フェーズで選択を適用し、不正な手は choiceIndex 0 へフォールバックする", () => {
    const { state } = enterChoice()
    const step = stepAiPlayer(state)
    expect(step.advanced).toBe(true)
    expect(step.decision?.command).toEqual({ kind: "ChooseRuinsReward", choiceIndex: 0 })
    expect(step.fallback).toBe(false)
    expect(step.state.activePlayer).toBe("B")
    for (const bad of [{ kind: "EndPlayerTurn" } as const, { kind: "ChooseRuinsReward", choiceIndex: 9 } as const]) {
      const fallback = stepAiPlayer(state, {
        decide: (_ctx: AiDecisionContext, profile: AiProfile) => ({ command: bad, score: 0, reason: "bad", profile }),
      })
      expect(fallback.advanced).toBe(true)
      expect(fallback.fallback).toBe(true)
      expect(fallback.decision?.command).toEqual({ kind: "ChooseRuinsReward", choiceIndex: 0 })
      expect(fallback.state.phase).toBe("PlayerTurn")
      expect(fallback.state.activePlayer).toBe("B")
    }
  })

  it("aiRunTurnThroughChoiceTest: runAiTurn は手番終了で選択フェーズに入っても同一手番として選択を完了する", () => {
    const before = onRuins({}, { A1: { pos: 7 } })
    const endFirst = (ctx: AiDecisionContext, profile: AiProfile) =>
      ctx.observation.phase === "PlayerTurn"
        ? { command: { kind: "EndPlayerTurn" } as const, score: 0, reason: "end", profile }
        : decideAiCommand(ctx, profile)
    const outcome = runAiTurn(before, { decide: endFirst })
    expect(outcome.state.activePlayer).toBe("B")
    expect(outcome.state.phase).toBe("PlayerTurn")
    expect(outcome.state.tiles[7].ruinsExplored).toBe(true)
    expect(outcome.steps.map((s) => s.decision?.command.kind)).toEqual(["EndPlayerTurn", "ChooseRuinsReward"])
    expect(outcome.forcedEnd).toBe(false)
    // 選択フェーズから始めても完了する。
    const fromChoice = runAiTurn(enterChoice().state)
    expect(fromChoice.state.activePlayer).toBe("B")
    expect(fromChoice.steps).toHaveLength(1)
  })

  it("aiRunTurnForcedEndThroughChoiceTest: 上限に達して選択フェーズが残っていても choiceIndex 0 で締めて手番を進める", () => {
    const before = onRuins({}, { A0: { pos: 21 }, A1: { pos: 7 } })
    const outcome = runAiTurn(before, {
      maxSteps: 1,
      decide: (_ctx, profile) => ({ command: { kind: "EndPlayerTurn" }, score: 0, reason: "end", profile }),
    })
    expect(outcome.steps).toHaveLength(1)
    expect(outcome.forcedEnd).toBe(true)
    expect(outcome.state.activePlayer).toBe("B")
    expect(outcome.state.exploredRuinsCount.A).toBe(2)
  })
})

describe("M5c-T02: AI 対 AI の完走（選択フェーズを含む、M5c-04）", () => {
  const boards: readonly BoardId[] = ["grid4x5_hex", "grid7x7_hex"]
  let chooses = 0
  for (const boardId of boards) {
    for (const a of AI_PROFILES) {
      for (const b of AI_PROFILES) {
        it(`aiMatchWithRuinsChoiceTest: ${boardId} A=${a} B=${b} が選択フェーズを挟んでも合法に完走する`, () => {
          const result = simulateAiMatch({ boardId, config: M5C_RULE_CONFIG, profiles: { A: a, B: b } })
          expect(result.finished).toBe(true)
          expect(result.state.status).toBe("Finished")
          expect(result.state.turn).toBeLessThanOrEqual(10)
          expect(result.state.pendingRuinsChoices).toEqual([])
          expect(result.fallbacks).toBe(0)
          for (const rejection of result.rejections) expect(rejection.reason).toBe("ImpassableTerrain")
          const choices = result.decisions.filter((d) => d.command.kind === "ChooseRuinsReward")
          for (const d of choices) expect(d.command).toEqual({ kind: "ChooseRuinsReward", choiceIndex: 0 })
          expect(choices.length).toBe(eventsOfKind(result.events, "RuinsRewardOffered").length)
          chooses += choices.length
        })
      }
    }
  }
  it("aiMatchRuinsChoiceObservedTest: 7×7 の対局のどこかで選択フェーズが実際に発生している", () => {
    expect(chooses).toBeGreaterThan(0)
  })
})
