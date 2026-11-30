// 故意に M4b（F5）の規則を壊したエンジン（ミューテーション）。照合が不一致を検出できることを確かめるためだけに使う。
// src/core は変えず、公開 API の結果か入力か設定を1か所だけ壊す（拒否すべき操作の受け付けには、検証を飛ばして resolver を直接呼ぶ）。
// - 結果を壊すもの: 状態・要約の比較で見つかる（evidence は差分の経路）。
// - 拒否すべき操作を受け付けるもの（戦闘技術なしの長距離・移動後の長距離など）: 受け付けた操作だけを再生しても現れないので、
//   許可される操作の集合の照合で見つかる（evidence は「許可される操作の集合」）。
//
// タスク定義書 §1-3 の例のうち、次の2つは BOARD_2X6_F5 の到達可能な状態では起こり得ないので、等価ミュータントとして外し、近い誤りに置き換えた。
// - 「敵が首都を占領中でも Combat 解禁/伝播時に防衛施設を付与する」: 首都を占領した手番終了の③で必ず CapitalFall の決着になるので、
//   首都が自領でない進行中の状態に到達しない → 付与条件の別の誤り（Combat 以外の解禁・伝播でも首都に防衛施設を付与する）に置き換えた。
// - 「伝播対象外の Medieval が伝播する」: 中世の解禁は即時に決着するので、中世の伝播の判定に到達しない（M4b-T01-report.md §8）
//   → 伝播の誤り（伝播しても Combat の首都防衛を付与しない・2ターン経っても伝播しない）で置き換えた。
import type { CommandResult, EngineState } from "../../../src/core/engine.ts"
import type { GameEvent } from "../../../src/core/events.ts"
import { eventsOfKind } from "../../../src/core/events.ts"
import { resolveBuildFacility, resolveRangedAttack, resolveStepMove } from "../../../src/core/resolver.ts"
import { createRuleConfig, getTechCost } from "../../../src/core/ruleset.ts"
import type { RuleConfig } from "../../../src/core/ruleset.ts"
import type { PlayerId, TechId, TileId, TileState, TurnUnit, UnitId } from "../../../src/core/types.ts"
import { otherPlayer } from "../../../src/core/types.ts"
import { CORE_F5_ENGINE, withTemporaryConfig } from "../f5-replay-runner.ts"
import type { F5EngineAdapter } from "../f5-replay-runner.ts"

export interface F5EngineMutation {
  readonly id: string
  readonly label: string
  readonly engine: F5EngineAdapter
  /** 差分の経路（または不一致の理由）に現れなければならない文字列。 */
  readonly evidence: string
}

const PERMISSION = "許可される操作の集合"
const E = CORE_F5_ENGINE

type Edit = (after: EngineState, before: EngineState, events: readonly GameEvent[]) => EngineState

const patchUnit = (state: EngineState, id: UnitId, patch: Partial<TurnUnit>): EngineState => ({
  ...state,
  units: { ...state.units, [id]: { ...(state.units[id] as TurnUnit), ...patch } },
})
const patchTile = (state: EngineState, id: TileId, patch: Partial<TileState>): EngineState => ({
  ...state,
  tiles: { ...state.tiles, [id]: { ...(state.tiles[id] as TileState), ...patch } },
})
const addTreasury = (state: EngineState, player: PlayerId, amount: number): EngineState =>
  amount === 0 ? state : { ...state, treasury: { ...state.treasury, [player]: state.treasury[player] + amount } }
const addScience = (state: EngineState, player: PlayerId, amount: number): EngineState =>
  amount === 0 ? state : { ...state, science: { ...state.science, [player]: state.science[player] + amount } }
const withFacility = (state: EngineState, tile: TileId, on: boolean): EngineState => {
  const t = state.tiles[tile] as TileState
  const rest = t.facilities.filter((f) => f !== "Defense")
  return patchTile(state, tile, { facilities: on ? [...rest, "Defense"] : rest })
}

function edited(result: CommandResult, before: EngineState, edit: Edit): CommandResult {
  return result.ok ? { ...result, state: edit(result.state, before, result.events) } : result
}

const afterRanged = (edit: Edit): F5EngineAdapter => ({
  ...E,
  rangedAttackUnit: (state, unitId, target) => edited(E.rangedAttackUnit(state, unitId, target), state, edit),
})
const afterUnlock = (edit: Edit): F5EngineAdapter => ({
  ...E,
  unlockTech: (state, tech) => edited(E.unlockTech(state, tech), state, edit),
})
const afterResearch = (edit: Edit): F5EngineAdapter => ({
  ...E,
  additionalResearch: (state) => edited(E.additionalResearch(state), state, edit),
})
const afterEnd = (edit: Edit): F5EngineAdapter => ({
  ...E,
  endPlayerTurn: (state) => edited(E.endPlayerTurn(state), state, edit),
})
const withConfig = (overrides: (config: RuleConfig) => Partial<RuleConfig>): F5EngineAdapter => ({
  ...E,
  createInitialState: (config) => E.createInitialState(createRuleConfig({ ...config, ...overrides(config) })),
})
/** 長距離攻撃の1回だけ設定を差し替える（近接など他の規則は正しいまま）。 */
const rangedWithConfig = (overrides: Partial<RuleConfig>): F5EngineAdapter => ({
  ...E,
  rangedAttackUnit: (state, unitId, target) => withTemporaryConfig(state, overrides, (s) => E.rangedAttackUnit(s, unitId, target)),
})
/** 拒否理由が reason のときだけ、検証を飛ばして resolver を直接呼んで受け付けてしまう。 */
function forceWhen(
  reason: string,
  original: CommandResult,
  allowed: boolean,
  resolve: () => { readonly state: EngineState; readonly events: readonly GameEvent[] },
): CommandResult {
  if (original.ok || original.reason !== reason || !allowed) return original
  const { state, events } = resolve()
  return { ok: true, state, events }
}

const unitAt = (state: EngineState, tile: TileId): TurnUnit | undefined =>
  Object.values(state.units).find((u) => u.hp > 0 && u.pos === tile)
const enemyAt = (state: EngineState, unitId: UnitId, tile: TileId): boolean => {
  const target = unitAt(state, tile)
  return target !== undefined && target.owner !== state.units[unitId]?.owner
}
const spreadOf = (events: readonly GameEvent[]) => eventsOfKind(events, "TechSpread")

export const F5_ENGINE_MUTATIONS: readonly F5EngineMutation[] = [
  // ---- 技術の解禁（M4b-01・M4b-02） ----
  {
    id: "unlockConsumesSlot",
    label: "技術の解禁で行動枠を1消費する（M4b-01 違反: 行動枠0）",
    engine: afterUnlock((after) => (after.status === "Playing" && after.remainingSlots > 0 ? { ...after, remainingSlots: after.remainingSlots - 1 } : after)),
    evidence: "remainingSlots",
  },
  {
    id: "unlockScienceNotCharged",
    label: "技術の解禁で科学を引かない（M4b-01 違反）",
    engine: afterUnlock((after, before, events) => {
      const u = eventsOfKind(events, "TechUnlocked")[0]
      return u === undefined ? after : addScience(after, before.activePlayer, getTechCost(after.config, u.tech))
    }),
    evidence: "science",
  },
  {
    id: "combatTechCostWrong",
    label: "戦闘技術のコストを定数違い（3 ではなく 2）で引く（M4b-01 違反）",
    engine: withConfig(() => ({ combatTechCost: 2 })),
    evidence: "science",
  },
  {
    id: "combatNoCapitalDefense",
    label: "戦闘技術の解禁で自軍首都に防衛施設を自動付与しない（M4b-02 違反）",
    engine: afterUnlock((after, before, events) => {
      const u = eventsOfKind(events, "TechUnlocked")[0]
      return u?.capitalDefenseGranted === true ? withFacility(after, after.board.capitals[before.activePlayer], false) : after
    }),
    evidence: "defenseFacility",
  },
  {
    id: "nonCombatUnlockGrantsDefense",
    label: "戦闘技術以外（航海・内政）の解禁でも首都に防衛施設を付与する（M4b-02 の付与条件違反。首都占領中の付与の代替）",
    engine: afterUnlock((after, before, events) => {
      const u = eventsOfKind(events, "TechUnlocked")[0]
      if (u === undefined || u.tech === "Combat" || u.tech === "Medieval") return after
      const cap = after.board.capitals[before.activePlayer]
      return after.tiles[cap]?.owner === before.activePlayer ? withFacility(after, cap, true) : after
    }),
    evidence: "defenseFacility",
  },
  // ---- 戦闘技術による建設・長距離の解禁（M4b-02・M4b-05） ----
  {
    id: "defenseWithoutCombat",
    label: "戦闘技術がなくても防衛施設を建てられる（M4b-02 違反）",
    engine: {
      ...E,
      buildFacility: (state, unitId, facility) =>
        forceWhen("DefenseTechRequired", E.buildFacility(state, unitId, facility), state.treasury[state.activePlayer] >= state.config.defenseFacilityCost,
          () => resolveBuildFacility(state, unitId, facility)),
    },
    evidence: PERMISSION,
  },
  {
    id: "rangedWithoutCombat",
    label: "戦闘技術がなくても長距離攻撃できる（M4b-05 違反）",
    engine: {
      ...E,
      rangedAttackUnit: (state, unitId, target) =>
        forceWhen("RangedTechRequired", E.rangedAttackUnit(state, unitId, target),
          state.board.graph.isDistanceTwo(state.units[unitId]?.pos as TileId, target) && enemyAt(state, unitId, target),
          () => resolveRangedAttack(state, unitId, target)),
    },
    evidence: PERMISSION,
  },
  {
    id: "rangedAfterMove",
    label: "移動・行動した後（歩く前でない）でも長距離攻撃できる（M4b-05 違反）",
    engine: {
      ...E,
      rangedAttackUnit: (state, unitId, target) => {
        const u = state.units[unitId]
        const usable = u !== undefined && u.mp >= 1 && (u.actedThisTurn || state.remainingSlots >= 1) &&
          (state.techs[state.activePlayer] ?? []).includes("Combat")
        return forceWhen("MovedBeforeRangedAttack", E.rangedAttackUnit(state, unitId, target),
          usable && state.board.graph.isDistanceTwo(u.pos, target) && enemyAt(state, unitId, target),
          () => resolveRangedAttack(state, unitId, target))
      },
    },
    evidence: PERMISSION,
  },
  {
    id: "rangedAnyDistance",
    label: "距離2以外（距離1・3）の敵にも長距離攻撃できる（M4b-05 違反）",
    engine: {
      ...E,
      rangedAttackUnit: (state, unitId, target) =>
        forceWhen("NotInRangedRange", E.rangedAttackUnit(state, unitId, target), state.board.graph.hasTile(target) && enemyAt(state, unitId, target),
          () => resolveRangedAttack(state, unitId, target)),
    },
    evidence: PERMISSION,
  },
  // ---- 長距離攻撃の解決（M4b-05） ----
  {
    id: "rangedCrit",
    label: "長距離攻撃にも会心のボーナスを乗せる（M4b-05 違反: 会心なし）",
    engine: afterRanged((after, _before, events) => {
      const r = eventsOfKind(events, "RangedCombatResolved")[0]
      const d = r === undefined || r.defenderDied ? undefined : after.units[r.defenderId]
      return d === undefined || d.hp <= after.config.critBonusDamage ? after : patchUnit(after, d.id, { hp: d.hp - after.config.critBonusDamage })
    }),
    evidence: ".hp",
  },
  {
    id: "rangedKillEnters",
    label: "長距離攻撃で撃破すると攻撃側が目標マスへ進入し、通行回数を増やす（M4b-05 違反: 進入なし）",
    engine: afterRanged((after, _before, events) => {
      const r = eventsOfKind(events, "RangedCombatResolved")[0]
      if (r === undefined || !r.defenderDied || r.attackerDied) return after
      const a = after.units[r.attackerId] as TurnUnit
      const moved = patchUnit(after, a.id, { pos: r.targetTile, visitedThisTurn: [...new Set([...a.visitedThisTurn, r.targetTile])] })
      const tile = moved.tiles[r.targetTile] as TileState
      return patchTile(moved, r.targetTile, { traffic: tile.traffic + 1, hasRoad: tile.traffic + 1 >= moved.config.roadThreshold })
    }),
    evidence: ".pos",
  },
  {
    id: "rangedHillIgnored",
    label: "長距離攻撃に丘のボーナス（手番開始から丘）を乗せない（M4b-05 違反）",
    engine: rangedWithConfig({ hillAttackBonus: 0 }),
    evidence: ".hp",
  },
  {
    id: "rangedDefenseIgnored",
    label: "長距離攻撃の目標の防衛施設による軽減がない（M4b-05 違反）",
    engine: rangedWithConfig({ defenseFacilityReduction: 0 }),
    evidence: ".hp",
  },
  {
    id: "rangedForestIgnored",
    label: "長距離攻撃の目標の森による軽減がない（M4b-05 違反）",
    engine: rangedWithConfig({ forestDefenseReduction: 0 }),
    evidence: ".hp",
  },
  {
    id: "rangedMinDamageBroken",
    label: "長距離攻撃・長距離反撃の最低1ダメージの保証がない（軽減で 0 になり得る、M4b-05 違反）",
    engine: afterRanged((after, before, events) => {
      const r = eventsOfKind(events, "RangedCombatResolved")[0]
      if (r === undefined) return after
      const c = before.config
      let s = after
      const raw = c.rangedAttackPower + r.hillBonus - r.forestReduction - r.defenseReduction
      if (raw < 1 && !r.defenderDied) s = patchUnit(s, r.defenderId, { hp: (before.units[r.defenderId] as TurnUnit).hp })
      const counterRaw = c.rangedCounterPower - r.attackerForestReduction - r.attackerDefenseReduction
      if (r.defenderCounterDamage > 0 && counterRaw < 1 && !r.attackerDied) s = patchUnit(s, r.attackerId, { hp: (before.units[r.attackerId] as TurnUnit).hp })
      return s
    }),
    evidence: ".hp",
  },
  {
    id: "rangedCounterSkipped",
    label: "目標が生き残り防衛施設があるのに、長距離反撃をしない（M4b-05 違反）",
    engine: afterRanged((after, before, events) => {
      const r = eventsOfKind(events, "RangedCombatResolved")[0]
      if (r === undefined || r.defenderCounterDamage === 0 || r.attackerDied) return after
      return patchUnit(after, r.attackerId, { hp: (before.units[r.attackerId] as TurnUnit).hp })
    }),
    evidence: ".hp",
  },
  {
    id: "rangedCounterWithoutDefense",
    label: "防衛施設のない目標からも長距離反撃を受ける（M4b-05 違反）",
    engine: afterRanged((after, _before, events) => {
      const r = eventsOfKind(events, "RangedCombatResolved")[0]
      if (r === undefined || r.defenderDied || r.defenderCounterDamage > 0) return after
      const a = after.units[r.attackerId] as TurnUnit
      return a.hp > after.config.rangedCounterPower ? patchUnit(after, a.id, { hp: a.hp - after.config.rangedCounterPower }) : after
    }),
    evidence: ".hp",
  },
  {
    id: "lethalRangedCounterSurvives",
    label: "致死の長距離反撃でも攻撃側が HP1 で生き残る（M4a-A01-S03 の長距離版）",
    engine: afterRanged((after, before, events) => {
      const r = eventsOfKind(events, "RangedCombatResolved")[0]
      if (r === undefined || !r.attackerDied) return after
      const a = before.units[r.attackerId] as TurnUnit
      const survived = patchUnit(after, a.id, { ...a, hp: 1, mp: 0, actedThisTurn: true })
      const winner = otherPlayer(a.owner)
      return { ...survived, defeatedEnemyCount: { ...survived.defeatedEnemyCount, [winner]: survived.defeatedEnemyCount[winner] - 1 } }
    }),
    evidence: ".hp",
  },
  {
    id: "lethalRangedCounterNoDefeatCount",
    label: "致死の長距離反撃で攻撃側が消えても、防衛側の撃破数を増やさない（M4b-05 違反）",
    engine: afterRanged((after, before, events) => {
      const r = eventsOfKind(events, "RangedCombatResolved")[0]
      if (r === undefined || !r.attackerDied) return after
      const winner = otherPlayer((before.units[r.attackerId] as TurnUnit).owner)
      return { ...after, defeatedEnemyCount: { ...after.defeatedEnemyCount, [winner]: after.defeatedEnemyCount[winner] - 1 } }
    }),
    evidence: "defeatedEnemyCount",
  },
  // ---- 航海（M4b-02） ----
  {
    id: "seaWithoutNavigation",
    label: "航海技術がなくても海マスへ進入できる（M4b-02 違反）",
    engine: {
      ...E,
      stepUnit: (state, unitId, toTile) => {
        const u = state.units[unitId]
        const { graph } = state.board
        const ok = u !== undefined && graph.hasTile(toTile) && graph.getTerrain(toTile) === "Sea" && graph.isAdjacent(u.pos, toTile) &&
          unitAt(state, toTile) === undefined && !u.visitedThisTurn.includes(toTile)
        return forceWhen("ImpassableTerrain", E.stepUnit(state, unitId, toTile), ok, () => resolveStepMove(state, unitId, toTile))
      },
    },
    evidence: PERMISSION,
  },
  // ---- 内政（M4b-02） ----
  {
    id: "domesticBonusMissing",
    label: "内政技術を解禁しても経済・科学施設の安定生産に +1 しない（M4b-02 違反）",
    engine: withConfig(() => ({ domesticFacilityBonus: 0 })),
    evidence: "science",
  },
  {
    id: "domesticBonusWithoutTech",
    label: "内政技術がなくても経済施設の安定生産に +1 する（M4b-02 違反）",
    engine: afterEnd((after, before, events) => {
      const p = before.activePlayer
      if ((before.techs[p] ?? []).includes("Domestic")) return after
      const stable = eventsOfKind(events, "StableProductionCollected")[0]
      if (stable === undefined) return after
      const eco = [...stable.connectedTileIds, ...stable.enclaveTileIds].filter((t) => before.tiles[t]?.facilities.includes("Economic"))
      return addTreasury(after, p, eco.length * before.config.domesticFacilityBonus)
    }),
    evidence: "treasury",
  },
  // ---- 技術伝播（M4b-03） ----
  {
    id: "spreadEarly",
    label: "技術伝播が世界初解禁から1ターン後に早発火する（M4b-03 違反: 2ターン後）",
    engine: withConfig(() => ({ techSpreadDelayTurns: 1 })),
    evidence: "techs",
  },
  {
    id: "spreadNever",
    label: "2ターン経っても技術が伝播しない（M4b-03 違反）",
    engine: afterEnd((after, _before, events) => {
      const spread = spreadOf(events)
      if (spread.length === 0) return after
      let s = after
      for (const e of spread) {
        s = { ...s, techs: { ...s.techs, [e.player]: s.techs[e.player].filter((t: TechId) => t !== e.tech) } }
        if (e.capitalDefenseGranted) s = withFacility(s, s.board.capitals[e.player], false)
      }
      return s
    }),
    evidence: "techs",
  },
  {
    id: "spreadNoCapitalDefense",
    label: "戦闘技術が伝播しても首都に防衛施設を自動付与しない（M4b-02・M4b-03 違反）",
    engine: afterEnd((after, _before, events) => {
      const e = spreadOf(events).find((x) => x.tech === "Combat" && x.capitalDefenseGranted)
      return e === undefined ? after : withFacility(after, after.board.capitals[e.player], false)
    }),
    evidence: "defenseFacility",
  },
  {
    id: "nonCombatSpreadGrantsDefense",
    label: "戦闘技術以外（航海・内政）の伝播でも首都に防衛施設を付与する（M4b-03 の付与条件違反）",
    engine: afterEnd((after, _before, events) => {
      const e = spreadOf(events).find((x) => x.tech !== "Combat")
      if (e === undefined || spreadOf(events).some((x) => x.tech === "Combat")) return after
      const cap = after.board.capitals[e.player]
      return after.tiles[cap]?.owner === e.player ? withFacility(after, cap, true) : after
    }),
    evidence: "defenseFacility",
  },
  // ---- 追加研究（M4b-04） ----
  {
    id: "researchFumbleNotHalved",
    label: "追加研究のファンブルでも半減せず通常の +4 にする（M4b-04 違反）",
    engine: afterResearch((after, before, events) => {
      const r = eventsOfKind(events, "AdditionalResearchCompleted")[0]
      return r?.isFumble === true
        ? addScience(after, before.activePlayer, after.config.additionalResearchSuccessScience - after.config.additionalResearchFumbleScience)
        : after
    }),
    evidence: "science",
  },
  {
    id: "researchNoCost",
    label: "追加研究で資金を消費しない（M4b-04 違反）",
    engine: afterResearch((after, before) => addTreasury(after, before.activePlayer, after.config.additionalResearchCost)),
    evidence: "treasury",
  },
  {
    id: "researchNoSlot",
    label: "追加研究で行動枠を消費しない（M4b-04 違反: 行動枠1）",
    engine: afterResearch((after) => ({ ...after, remainingSlots: after.remainingSlots + 1 })),
    evidence: "remainingSlots",
  },
  // ---- 中世技術と科学勝利（M4b-01・M4b-02・M4b-06） ----
  {
    id: "medievalOnePrereq",
    label: "中世技術を先行技術1系統で解禁できる（M4b-01 違反: 前提2系統）",
    engine: withConfig(() => ({ medievalRequiredTechs: 1 })),
    evidence: PERMISSION,
  },
  {
    id: "medievalNoVictory",
    label: "中世技術を解禁しても ScienceVictory で即時に決着・凍結しない（M4b-02・M4b-06 違反）",
    engine: afterUnlock((after, before, events) => {
      const u = eventsOfKind(events, "TechUnlocked")[0]
      if (u?.tech !== "Medieval") return after
      return { ...before, techs: after.techs, science: after.science, techFirstUnlockedTurn: after.techFirstUnlockedTurn, nextSeq: after.nextSeq }
    }),
    evidence: "status",
  },
  // ---- 技術 VP（M4b-06） ----
  {
    id: "vpIgnoresTechs",
    label: "10T・科学勝利の VP に解禁技術の VP を合算しない（M4b-06 違反）",
    engine: withConfig(() => ({ vpPerTech: 0 })),
    evidence: "vpBreakdown",
  },
  {
    id: "vpExcludesMedieval",
    label: "技術 VP に中世技術を数えない（M4b-06 違反: 中世を含む）",
    engine: afterUnlock((after, before, events) => {
      const u = eventsOfKind(events, "TechUnlocked")[0]
      if (u?.tech !== "Medieval" || after.vpBreakdown === null) return after
      const p = before.activePlayer
      const vp = after.vpBreakdown[p]
      const per = after.config.vpPerTech
      return { ...after, vpBreakdown: { ...after.vpBreakdown, [p]: { ...vp, techs: vp.techs - per, total: vp.total - per } } }
    }),
    evidence: "vpBreakdown",
  },
]
