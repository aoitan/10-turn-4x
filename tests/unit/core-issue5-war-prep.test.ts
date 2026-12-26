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
  projectEventsForPlayer,
  projectObservation,
  rangedAttackUnit,
  rankAiCandidates,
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
  })

  // M16-A01-M01: 攻撃元が非視界の実戦闘イベントは、戦支度あり（平地）と戦支度なし（丘に駐留）の二世界で
  // 与ダメージを揃えたうえで、相手視点の射影のキー集合・補正内訳が完全一致し、warPrepBonus キーを持たない。
  describe("M16-A01-M01: 攻撃元が非視界の実戦闘イベントは warPrepBonus キーを持たない", () => {
    const fogCfg = (extra: Parameters<typeof createRuleConfig>[0] = {}) =>
      createRuleConfig({ critRatePercent: 0, warPrepAttackBonus: 1, fogEnabled: true, initialHp: 7, ...extra })

    // B0 は移動済み（visitedThisTurn = 自マスのみ）で、B の視界は自マスと領有地の周囲だけ。攻撃元のマスは見えない。
    function world(kind: "melee" | "ranged", withWarPrep: boolean): EngineState {
      const cfg = fogCfg(kind === "ranged" ? { playerInitialTechs: { A: ["Combat"], B: [] } } : {})
      const base = createInitialState("grid6x6_hex", cfg)
      const from = kind === "melee" ? 8 : 2
      const target = kind === "melee" ? 7 : 14
      return freezeState({
        ...base,
        tiles: {
          ...base.tiles,
          [from]: { ...base.tiles[from], terrain: "Land", feature: withWarPrep ? "Plain" : "Hill" },
          [target]: { ...base.tiles[target], terrain: "Land", feature: "Plain" },
        },
        units: {
          ...base.units,
          A0: {
            ...base.units.A0,
            pos: from,
            hp: 7,
            mp: 3,
            actedThisTurn: false,
            hasMovedThisTurn: false,
            stationedAtTurnStart: from,
            ...(withWarPrep ? { warPrepBonus: 1 } : {}),
          },
          B0: {
            ...base.units.B0,
            pos: target,
            hp: 7,
            mp: 0,
            hasMovedThisTurn: true,
            visitedThisTurn: [target],
            stationedAtTurnStart: target,
          },
        },
      })
    }

    function projectedCombat(kind: "melee" | "ranged", withWarPrep: boolean) {
      const before = world(kind, withWarPrep)
      const res = kind === "melee" ? attackUnit(before, "A0", 7) : rangedAttackUnit(before, "A0", 14)
      expect(res.ok).toBe(true)
      if (!res.ok) throw new Error("attack failed")
      const evKind = kind === "melee" ? "MeleeCombatResolved" : "RangedCombatResolved"
      const real = res.events.find((e) => e.kind === evKind)!
      const projected = projectEventsForPlayer(res.events, "B", before, res.state).find((e) => e.kind === evKind)
      return { before, after: res.state, real, projected }
    }

    for (const kind of ["melee", "ranged"] as const) {
      it(`${kind}: 二世界の射影が完全一致し、warPrepBonus を含まない`, () => {
        const withWp = projectedCombat(kind, true)
        const without = projectedCombat(kind, false)
        // 前提: 攻撃元は B から見えない、実イベントは戦支度ありだけ warPrepBonus を持ち、与ダメージは揃っている
        const fromTile = kind === "melee" ? 8 : 2
        expect(projectObservation(withWp.before, "B").visibleTiles).not.toContain(fromTile)
        expect("warPrepBonus" in withWp.real).toBe(true)
        expect("warPrepBonus" in without.real).toBe(false)
        const dealt = (e: (typeof withWp)["real"]) =>
          e.kind === "MeleeCombatResolved" || e.kind === "RangedCombatResolved" ? e.attackerDamageDealt : Number.NaN
        // 近接: 基礎3+1、長距離: 基礎2+1（戦支度ありは平地の+1、なしは丘の+1）
        expect(dealt(withWp.real)).toBe(kind === "melee" ? 4 : 3)
        expect(dealt(without.real)).toBe(dealt(withWp.real))

        expect(withWp.projected).toBeDefined()
        expect(without.projected).toBeDefined()
        expect("warPrepBonus" in (withWp.projected as object)).toBe(false)
        expect("warPrepBonus" in (without.projected as object)).toBe(false)
        expect(Object.keys(withWp.projected as object).sort()).toEqual(Object.keys(without.projected as object).sort())
        expect(withWp.projected).toEqual(without.projected)
        // 単体の projectEventForViewer でも同じ
        const single = projectEventForViewer(withWp.real, "B", withWp.before, withWp.after)
        expect("warPrepBonus" in single).toBe(false)
        // 攻撃側本人には内訳が残る
        const own = projectEventsForPlayer([withWp.real], "A", withWp.before, withWp.after)[0]
        expect(own.kind === evKindOf(kind) && "warPrepBonus" in own).toBe(true)
      })
    }

    function evKindOf(kind: "melee" | "ranged") {
      return kind === "melee" ? "MeleeCombatResolved" : "RangedCombatResolved"
    }
  })

  it("M16-A01-m01: 通常 AI の従来評価経路は自軍の戦支度を近接・長距離の先制ダメージに含める", () => {
    // 近接: A0 HP3 が平地 #8、B0 HP4 が平地 #7。戦支度なしなら先制3で生き残った B0 の反撃3で A0 が死ぬ。戦支度ありなら先制4で撃破。
    const cfg = createRuleConfig({ critRatePercent: 0, warPrepAttackBonus: 1 })
    const base = createInitialState("grid6x6_hex", cfg)
    const melee = (withWarPrep: boolean): EngineState =>
      freezeState({
        ...base,
        tiles: {
          ...base.tiles,
          8: { ...base.tiles[8], feature: "Plain" },
          7: { ...base.tiles[7], feature: "Plain" },
        },
        units: {
          ...base.units,
          A0: { ...base.units.A0, pos: 8, hp: 3, mp: 3, stationedAtTurnStart: 8, ...(withWarPrep ? { warPrepBonus: 1 } : {}) },
          A1: base.units.A1 === undefined ? base.units.A1 : { ...base.units.A1, mp: 0, actedThisTurn: true },
          B0: { ...base.units.B0, pos: 7, hp: 4, mp: 0, stationedAtTurnStart: 7 },
        },
      })
    const meleeOf = (s: EngineState) =>
      rankAiCandidates(buildAiDecisionContext(s, "A"), "aggressive").find(
        (d) => d.command.kind === "MeleeAttack" && d.command.unitId === "A0" && d.command.targetTile === 7,
      )
    // 実エンジンの境界を前提として確認する
    const realWith = attackUnit(melee(true), "A0", 7)
    const realWithout = attackUnit(melee(false), "A0", 7)
    expect(realWith.ok && realWith.state.units.B0.hp <= 0).toBe(true)
    expect(realWithout.ok && realWithout.events.some((e) => e.kind === "MeleeCombatResolved" && e.attackerDied)).toBe(true)
    // 戦支度ありなら撃破候補、なしなら反撃死として除外
    expect(meleeOf(melee(true))?.reason).toContain("撃破")
    expect(meleeOf(melee(false))).toBeUndefined()

    // 長距離: 基礎2。B0 HP3 なら戦支度ありで撃破、なしでは残る。
    const rcfg = createRuleConfig({ critRatePercent: 0, warPrepAttackBonus: 1, playerInitialTechs: { A: ["Combat"], B: [] } })
    const rbase = createInitialState("grid6x6_hex", rcfg)
    const ranged = (withWarPrep: boolean): EngineState =>
      freezeState({
        ...rbase,
        tiles: {
          ...rbase.tiles,
          2: { ...rbase.tiles[2], feature: "Plain" },
          14: { ...rbase.tiles[14], terrain: "Land", feature: "Plain" },
        },
        units: {
          ...rbase.units,
          A0: { ...rbase.units.A0, pos: 2, hp: 4, mp: 3, stationedAtTurnStart: 2, ...(withWarPrep ? { warPrepBonus: 1 } : {}) },
          B0: { ...rbase.units.B0, pos: 14, hp: 3, mp: 0, stationedAtTurnStart: 14 },
        },
      })
    const rangedOf = (s: EngineState) =>
      rankAiCandidates(buildAiDecisionContext(s, "A"), "aggressive").find(
        (d) => d.command.kind === "RangedAttack" && d.command.unitId === "A0" && d.command.targetTile === 14,
      )
    const rWith = rangedAttackUnit(ranged(true), "A0", 14)
    const rWithout = rangedAttackUnit(ranged(false), "A0", 14)
    expect(rWith.ok && rWith.state.units.B0.hp <= 0).toBe(true)
    expect(rWithout.ok && rWithout.state.units.B0.hp).toBe(1)
    expect(rangedOf(ranged(true))?.reason).toContain("撃破")
    expect(rangedOf(ranged(false))?.reason).not.toContain("撃破")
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
