// Issue #5（M16）: 遺跡の回復枠を置き換える「戦支度（+1）」の検証。
import { describe, expect, it } from "vitest"
import {
  M15_RULE_CONFIG,
  applyCommand,
  applyRuinsRewardOption,
  attackUnit,
  buildAiDecisionContext,
  chooseRuinsReward,
  createInitialState,
  endPlayerTurn,
  getRuinsRewardPool,
  projectEventForViewer,
  projectObservation,
  rangedAttackUnit,
  scoreRuinsRewardOption,
} from "../../src/core/engine.ts"
import { predictCombatFromObservation, publicRulesetForGame } from "../../src/web/controller.ts"
import { createRuleConfig } from "../../src/core/ruleset.ts"
import { freezeState } from "../../src/core/resolver.ts"
import type { EngineState } from "../../src/core/engine.ts"
import type { RuinsRewardOption } from "../../src/core/types.ts"

const VANGUARD: RuinsRewardOption = getRuinsRewardPool({
  ruinsExploreTreasury: 0,
  ruinsExploreScience: 0,
  ruinsTribePoolEnabled: true,
}).find((o) => o.id === "tribe_vanguard")!

const FULL_STATE_CFG = createRuleConfig({ critRatePercent: 0, warPrepAttackBonus: 1 })

function makeRuinsPendingState(hp: number, warPrepAttackBonus = 1, existingWarPrep?: number): EngineState {
  const cfg = createRuleConfig({ critRatePercent: 0, warPrepAttackBonus, fogEnabled: true })
  const base = createInitialState("grid6x6_hex", cfg)
  return freezeState({
    ...base,
    phase: "RuinsRewardChoice",
    units: {
      ...base.units,
      A0: {
        ...base.units.A0,
        pos: 6,
        hp,
        ...(existingWarPrep !== undefined ? { warPrepBonus: existingWarPrep } : {}),
      },
    },
    pendingRuinsChoices: [{ unitId: "A0", tileId: 6, candidates: [VANGUARD] }],
  })
}

describe("Issue #5: 戦支度（warPrepAttackBonus）", () => {
  it("負傷している部隊で回復付き報酬を選ぶと従来どおり回復し、戦支度は付かない", () => {
    const state = makeRuinsPendingState(2, 1)
    const res = chooseRuinsReward(state, 0)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    // 手番末の接続回復前の値を直接確認するため applyRuinsRewardOption でも確認
    const applied = applyRuinsRewardOption(state, "A", "A0", VANGUARD, state.config)
    expect(applied.applied.heal).toBe(2)
    expect(applied.applied.warPrepGranted).toBeUndefined()
    expect(applied.units.A0.hp).toBe(4)
    expect(applied.units.A0.warPrepBonus).toBeUndefined()
    const ruinsEv = res.events.find((e) => e.kind === "RuinsExplored")
    expect(ruinsEv?.warPrepGranted).toBeUndefined()
  })

  it("HP満タンの部隊で回復付き報酬を選ぶと回復せず戦支度+1を付与し、非累積でターンをまたいでも残る", () => {
    const state = makeRuinsPendingState(4, 1)
    const res = chooseRuinsReward(state, 0)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.state.units.A0.hp).toBe(4)
    expect(res.state.units.A0.warPrepBonus).toBe(1)
    const ruinsEv = res.events.find((e) => e.kind === "RuinsExplored")
    expect(ruinsEv?.warPrepGranted).toBe(1)

    // 同じ部隊が重ねて取っても非累積（上限1）
    const appliedAgain = applyRuinsRewardOption(res.state, "A", "A0", VANGUARD, res.state.config)
    expect(appliedAgain.units.A0.warPrepBonus).toBe(1)

    // 相手手番終了後も消えない
    const afterB = endPlayerTurn(res.state)
    expect(afterB.ok).toBe(true)
    if (!afterB.ok) return
    expect(afterB.state.units.A0.warPrepBonus).toBe(1)
  })

  it("戦支度は近接攻撃の先制ダメージに+1して消費され、防御・反撃では発動も消費もしない", () => {
    const base = createInitialState("grid6x6_hex", FULL_STATE_CFG)
    // A0（戦支度+1）と B0（戦支度+1）を隣接する平地 #8 と #7（森以外）へ置く
    const setupBase = freezeState({
      ...base,
      tiles: {
        ...base.tiles,
        8: { ...base.tiles[8], feature: "Plain" },
        7: { ...base.tiles[7], feature: "Plain" },
      },
      units: {
        ...base.units,
        A0: { ...base.units.A0, pos: 8, hp: 4, mp: 3, stationedAtTurnStart: 8, warPrepBonus: 1 },
        B0: { ...base.units.B0, pos: 7, hp: 4, mp: 0, stationedAtTurnStart: 7, warPrepBonus: 1 },
      },
    })
    const atk = attackUnit(setupBase, "A0", 7)
    expect(atk.ok).toBe(true)
    if (!atk.ok) return
    const combatEv = atk.events.find((e) => e.kind === "MeleeCombatResolved")
    expect(combatEv).toBeDefined()
    // 基礎3 + 戦支度1 = 4 → 防御側 B0 が撃破される（反撃なし）
    expect(combatEv?.attackerDamageDealt).toBe(4)
    expect(combatEv?.warPrepBonus).toBe(1)
    expect(combatEv?.defenderDied).toBe(true)
    expect(atk.state.units.A0.warPrepBonus).toBeUndefined()

    // B0 が生存して反撃する場合も、防御側 B0 の戦支度は発動も消費もしない
    const highHpCfg = createRuleConfig({ initialHp: 7, critRatePercent: 0, warPrepAttackBonus: 1 })
    const defBase = freezeState({
      ...createInitialState("grid6x6_hex", highHpCfg),
      tiles: {
        ...base.tiles,
        8: { ...base.tiles[8], feature: "Plain" },
        7: { ...base.tiles[7], feature: "Plain" },
      },
      units: {
        ...base.units,
        A0: { ...base.units.A0, pos: 8, hp: 7, mp: 3, stationedAtTurnStart: 8 },
        B0: { ...base.units.B0, pos: 7, hp: 7, mp: 0, stationedAtTurnStart: 7, warPrepBonus: 1 },
      },
    })
    const defRes = applyCommand(defBase, { kind: "MeleeAttack", unitId: "A0", targetTile: 7 })
    expect(defRes.ok).toBe(true)
    if (!defRes.ok) return
    const defEv = defRes.events.find((e) => e.kind === "MeleeCombatResolved")
    expect(defEv?.defenderCounterDamage).toBe(3)
    expect(defEv?.warPrepBonus).toBeUndefined()
    expect(defRes.state.units.B0.warPrepBonus).toBe(1)
  })

  it("戦支度は長距離攻撃の先制ダメージにも+1して消費される", () => {
    const cfg = createRuleConfig({
      critRatePercent: 0,
      warPrepAttackBonus: 1,
      playerInitialTechs: { A: ["Combat"], B: [] },
    })
    const base = createInitialState("grid6x6_hex", cfg)
    // #2 から #14 への距離2（間に #8）
    const setup = freezeState({
      ...base,
      tiles: {
        ...base.tiles,
        2: { ...base.tiles[2], feature: "Plain" },
        14: { ...base.tiles[14], terrain: "Land", feature: "Plain" },
      },
      units: {
        ...base.units,
        A0: { ...base.units.A0, pos: 2, hp: 4, mp: 3, actedThisTurn: false, hasMovedThisTurn: false, stationedAtTurnStart: 2, warPrepBonus: 1 },
        B0: { ...base.units.B0, pos: 14, hp: 4, mp: 0, stationedAtTurnStart: 14 },
      },
    })
    const res = rangedAttackUnit(setup, "A0", 14)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    const ev = res.events.find((e) => e.kind === "RangedCombatResolved")
    // 長距離基礎2 + 戦支度1 = 3
    expect(ev?.attackerDamageDealt).toBe(3)
    expect(ev?.warPrepBonus).toBe(1)
    expect(res.state.units.A0.warPrepBonus).toBeUndefined()
  })

  it("霧あり進行中の相手視点では戦支度の有無・戦闘予測・非視界戦闘イベント内訳が秘匿される", () => {
    const state = makeRuinsPendingState(4, 1)
    const afterChoice = chooseRuinsReward(state, 0)
    expect(afterChoice.ok).toBe(true)
    if (!afterChoice.ok) return
    const next = freezeState({
      ...afterChoice.state,
      units: {
        ...afterChoice.state.units,
        B0: { ...afterChoice.state.units.B0, pos: 12, hp: 4 },
      },
    })
    const obsA = projectObservation(next, "A")
    const obsB = projectObservation(next, "B")
    const obsGod = projectObservation(next, "God")
    expect(obsA.units.A0.warPrepBonus).toBe(1)
    expect(obsB.units.A0.warPrepBonus).toBeUndefined()
    expect(obsGod.units.A0.warPrepBonus).toBe(1)

    // 戦闘予測にも自軍戦支度が反映される
    const visForA = freezeState({
      ...next,
      tiles: {
        ...next.tiles,
        6: { ...next.tiles[6], feature: "Plain" },
        12: { ...next.tiles[12], feature: "Plain" },
      },
    })
    const predA = predictCombatFromObservation(
      projectObservation(visForA, "A"),
      publicRulesetForGame(visForA),
      "melee",
      "A0",
      12,
      { attackerStationedAtTurnStart: 6, civilizationIds: { A: "none", B: "none" } },
    )
    expect(predA?.firstStrike).toBe(4)

    // 攻撃元マスが非視界なら projectEventForViewer が warPrepBonus を 0 にマスクする
    const fakeEvent = {
      seq: 1,
      turn: 1,
      kind: "MeleeCombatResolved" as const,
      attackerId: "A0",
      defenderId: "B0",
      targetTile: 12,
      attackerDamageDealt: 4,
      defenderCounterDamage: 0,
      attackerDied: false,
      defenderDied: true,
      attackerEntered: true,
      warPrepBonus: 1,
    }
    const hiddenBefore = freezeState({
      ...createInitialState("grid6x6_hex", createRuleConfig({ fogEnabled: true, warPrepAttackBonus: 1 })),
      units: {
        ...createInitialState("grid6x6_hex", createRuleConfig({ fogEnabled: true, warPrepAttackBonus: 1 })).units,
        A0: { ...next.units.A0, pos: 0 },
        B0: { ...next.units.B0, pos: 33 },
      },
    })
    const masked = projectEventForViewer(fakeEvent, "B", hiddenBefore, hiddenBefore)
    if (masked.kind === "MeleeCombatResolved") {
      expect(masked.warPrepBonus).toBe(0)
    }
  })

  it("AI は満タン部隊では戦支度を加点し、負傷時は回復を優先する", () => {
    const woundedState = makeRuinsPendingState(2, 1)
    const fullState = makeRuinsPendingState(4, 1)
    const wScore = scoreRuinsRewardOption(VANGUARD, buildAiDecisionContext(woundedState, "A"), "aggressive")
    const fScore = scoreRuinsRewardOption(VANGUARD, buildAiDecisionContext(fullState, "A"), "aggressive")
    expect(wScore.score).toBeGreaterThan(fScore.score)
    expect(fScore.reason).toContain("戦支度")

    const alreadyState = makeRuinsPendingState(4, 1, 1)
    const aScore = scoreRuinsRewardOption(VANGUARD, buildAiDecisionContext(alreadyState, "A"), "aggressive")
    expect(fScore.score).toBeGreaterThan(aScore.score)
  })

  it("M15 以前のプリセットは warPrepAttackBonus = 0 で旧挙動を維持する", () => {
    expect(M15_RULE_CONFIG.warPrepAttackBonus).toBe(0)
    const state = makeRuinsPendingState(4, 0)
    const res = chooseRuinsReward(state, 0)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.state.units.A0.warPrepBonus).toBeUndefined()
  })
})
