// 故意に M4a（F4）の規則を壊したエンジン（ミューテーション）。照合が不一致を検出できることを確かめるためだけに使う。
// src/core は変えず、公開 API の結果か入力か設定を1か所だけ壊す。
// - 結果を壊すもの: 状態・要約の比較で見つかる（evidence は差分の経路）。
// - 拒否すべき操作を受け付けるもの（移動後建設など）: 受け付けた操作だけを再生しても現れないので、許可される操作の集合の照合で見つかる
//   （evidence は「許可される操作の集合」）。
import type { CommandResult, EngineState } from "../../../src/core/engine.ts"
import type { GameEvent } from "../../../src/core/events.ts"
import { eventsOfKind } from "../../../src/core/events.ts"
import type { RuleConfig } from "../../../src/core/ruleset.ts"
import { getFacilityCost } from "../../../src/core/ruleset.ts"
import type { FacilityType, PlayerId, TileId, TileState, TurnUnit, UnitId } from "../../../src/core/types.ts"
import { otherPlayer } from "../../../src/core/types.ts"
import { computeActionSlots } from "../../../src/core/validation.ts"
import { CORE_F4_ENGINE } from "../f4-replay-runner.ts"
import type { F4EngineAdapter } from "../f4-replay-runner.ts"

export interface F4EngineMutation {
  readonly id: string
  readonly label: string
  readonly engine: F4EngineAdapter
  /** 差分の経路（または不一致の理由）に現れなければならない文字列。 */
  readonly evidence: string
}

const PERMISSION = "許可される操作の集合"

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

function edited(result: CommandResult, before: EngineState, edit: Edit): CommandResult {
  return result.ok ? { ...result, state: edit(result.state, before, result.events) } : result
}

const afterAttack = (edit: Edit): F4EngineAdapter => ({
  ...CORE_F4_ENGINE,
  attackUnit: (state, unitId, target) => edited(CORE_F4_ENGINE.attackUnit(state, unitId, target), state, edit),
})
const afterBuild = (edit: Edit): F4EngineAdapter => ({
  ...CORE_F4_ENGINE,
  buildFacility: (state, unitId, facility) => edited(CORE_F4_ENGINE.buildFacility(state, unitId, facility), state, edit),
})
const afterRecruit = (edit: Edit): F4EngineAdapter => ({
  ...CORE_F4_ENGINE,
  recruitUnit: (state) => edited(CORE_F4_ENGINE.recruitUnit(state), state, edit),
})
const afterEnd = (edit: Edit): F4EngineAdapter => ({
  ...CORE_F4_ENGINE,
  endPlayerTurn: (state) => edited(CORE_F4_ENGINE.endPlayerTurn(state), state, edit),
})
const withConfig = (overrides: (config: RuleConfig) => Partial<RuleConfig>): F4EngineAdapter => ({
  ...CORE_F4_ENGINE,
  createInitialState: (config) => CORE_F4_ENGINE.createInitialState({ ...config, ...overrides(config) }),
})

/** 拒否された建設を、入力の状態を一時的に整えてから受け付けてしまう（結果は元の状態の一部を戻す）。 */
const permissiveBuild = (
  reason: string,
  prepare: (state: EngineState, unitId: UnitId) => EngineState | null,
  restore: (after: EngineState, before: EngineState, unitId: UnitId) => EngineState,
): F4EngineAdapter => ({
  ...CORE_F4_ENGINE,
  buildFacility: (state, unitId, facility) => {
    const result = CORE_F4_ENGINE.buildFacility(state, unitId, facility)
    if (result.ok || result.reason !== reason) return result
    const prepared = prepare(state, unitId)
    if (prepared === null) return result
    const forced = CORE_F4_ENGINE.buildFacility(prepared, unitId, facility)
    return forced.ok ? { ...forced, state: restore(forced.state, state, unitId) } : result
  },
})

const capturedFrom = (after: EngineState, before: EngineState, events: readonly GameEvent[]): TileId[] =>
  eventsOfKind(events, "TilesCapturedAtTurnEnd")
    .map((e) => e.tileId)
    .filter((t) => before.tiles[t]?.owner === otherPlayer(before.activePlayer) && after.tiles[t]?.owner === before.activePlayer)

const unitAt = (state: EngineState, tile: TileId): TurnUnit | undefined =>
  Object.values(state.units).find((u) => u.hp > 0 && u.pos === tile)

export const F4_ENGINE_MUTATIONS: readonly F4EngineMutation[] = [
  // ---- 施設（D-08・M4a-04） ----
  {
    id: "buildAfterMoveAllowed",
    label: "移動した部隊にも建設させる（D-08 違反）",
    engine: permissiveBuild(
      "MovedBeforeBuild",
      (s, id) => patchUnit(s, id, { actedThisTurn: false, hasMovedThisTurn: false, mp: s.config.moveLimit }),
      (after, before, id) => patchUnit(after, id, { hasMovedThisTurn: before.units[id]?.hasMovedThisTurn as boolean }),
    ),
    evidence: PERMISSION,
  },
  {
    id: "buildSameFacilityTwice",
    label: "同じカテゴリの施設を同じマスに重ねて建てられる（M4a-04 違反）",
    engine: permissiveBuild(
      "FacilityAlreadyBuilt",
      (s, id) => {
        const tile = s.tiles[s.units[id]?.pos as TileId] as TileState
        return patchTile(s, tile.id, { facilities: [] })
      },
      (after, before, id) => {
        const t = before.units[id]?.pos as TileId
        return patchTile(after, t, { facilities: (before.tiles[t] as TileState).facilities })
      },
    ),
    evidence: PERMISSION,
  },
  {
    id: "facilityCostNotCharged",
    label: "建設費を引かない（M4a-04 違反）",
    engine: afterBuild((after, before, events) => {
      const built = eventsOfKind(events, "FacilityBuilt")[0]
      return built === undefined ? after : addTreasury(after, before.activePlayer, getFacilityCost(after.config, built.facility as FacilityType))
    }),
    evidence: "treasury",
  },
  {
    id: "defenseSurvivesCapture",
    label: "占領しても防衛施設が残る（M4a-04 違反）",
    engine: afterEnd((after, _before, events) =>
      eventsOfKind(events, "FacilityDestroyed")
        .filter((e) => e.facility === "Defense")
        .reduce((s, e) => patchTile(s, e.tileId, { facilities: [...(s.tiles[e.tileId] as TileState).facilities, "Defense"] }), after)),
    evidence: "defenseFacility",
  },
  {
    id: "economicDestroyedOnCapture",
    label: "占領で経済施設も壊れる（M4a-04 違反）",
    engine: afterEnd((after, before, events) =>
      capturedFrom(after, before, events).reduce(
        (s, t) => patchTile(s, t, { facilities: (s.tiles[t] as TileState).facilities.filter((f) => f !== "Economic") }),
        after,
      )),
    evidence: "economicFacility",
  },
  {
    id: "vpIgnoresFacilities",
    label: "VP に施設数を数えない（M4a-07 違反）",
    engine: withConfig(() => ({ vpPerFacility: 0 })),
    evidence: "vpBreakdown",
  },
  // ---- 遺跡・資源・科学（M4a-07） ----
  {
    id: "doubleRuinsExplore",
    label: "探索済みの遺跡を再領有しても探索ボーナスを与える（M4a-07 違反）",
    engine: afterEnd((after, before, events) =>
      eventsOfKind(events, "TilesCapturedAtTurnEnd")
        .filter((e) => before.tiles[e.tileId]?.feature === "Ruins" && before.tiles[e.tileId]?.ruinsExplored)
        .reduce((s) => addScience(addTreasury(s, before.activePlayer, s.config.ruinsExploreTreasury), before.activePlayer, s.config.ruinsExploreScience), after)),
    evidence: "treasury",
  },
  {
    id: "ruinsNoBonus",
    label: "遺跡の初回探索でボーナスを与えない（M4a-07 違反）",
    engine: withConfig(() => ({ ruinsExploreTreasury: 0, ruinsExploreScience: 0 })),
    evidence: "treasury",
  },
  {
    id: "capitalScienceMissing",
    label: "首都の科学の基礎産出がない（M4a-07 違反）",
    engine: withConfig(() => ({ capitalScienceIncome: 0 })),
    evidence: "science",
  },
  {
    id: "enclaveFullIncome",
    label: "飛び地にも接続時と同じ基礎収入を与える（M3-03・M4a-07 違反）",
    engine: withConfig((c) => ({ enclaveIncome: c.connectedIncome })),
    evidence: "treasury",
  },
  {
    id: "resourceNoScience",
    label: "資源マスが科学を生まない（M4a-07 違反）",
    engine: withConfig(() => ({ resourceFirstArrivalScience: 0, resourceScienceConnected: 0, resourceScienceEnclave: 0 })),
    evidence: "science",
  },
  // ---- 徴兵（D-09・M4a-05） ----
  {
    id: "recruitActsSameTurn",
    label: "徴兵した部隊が同じ手番に動ける（D-09 違反）",
    engine: afterRecruit((after, _before, events) => {
      const r = eventsOfKind(events, "UnitRecruited")[0]
      return r === undefined ? after : patchUnit(after, r.unitId, { mp: after.config.moveLimit, actedThisTurn: false })
    }),
    evidence: ".mp",
  },
  {
    id: "recruitChargesOnMisfire",
    label: "不発でも徴兵費を引く（D-09 違反）",
    engine: afterRecruit((after, before, events) =>
      eventsOfKind(events, "RecruitMisfired").length > 0 ? addTreasury(after, before.activePlayer, -after.config.recruitCost) : after),
    evidence: "treasury",
  },
  {
    id: "recruitAddsTraffic",
    label: "徴兵の出現を進入として通行回数に数える（D-09 違反）",
    engine: afterRecruit((after, _before, events) => {
      const r = eventsOfKind(events, "UnitRecruited")[0]
      return r === undefined ? after : patchTile(after, r.tileId, { traffic: (after.tiles[r.tileId] as TileState).traffic + 1 })
    }),
    evidence: "traffic",
  },
  {
    id: "recruitedFlagNotCleared",
    label: "次の自手番の開始で newlyRecruited を解除しない（D-09 違反）",
    engine: afterEnd((after, before) =>
      Object.values(before.units)
        .filter((u) => u.newlyRecruited && u.hp > 0 && after.units[u.id]?.hp !== 0 && after.activePlayer === u.owner)
        .reduce((s, u) => patchUnit(s, u.id, { newlyRecruited: true }), after)),
    evidence: "newlyRecruited",
  },
  // ---- 行動枠（D-05・M4a-06） ----
  {
    id: "slotsUpdateMidTurn",
    label: "不発ボーナスで手番中に行動枠の上限を計算し直す（D-05 違反）",
    engine: afterRecruit((after, before) => {
      const slots = computeActionSlots(after.treasury[before.activePlayer], after.config)
      return slots <= after.maxSlotsThisTurn
        ? after
        : { ...after, remainingSlots: after.remainingSlots + slots - after.maxSlotsThisTurn, maxSlotsThisTurn: slots }
    }),
    evidence: "maxSlotsThisTurn",
  },
  {
    id: "slotBonusIgnored",
    label: "手番開始時の所持金による行動枠ボーナスがない（D-05 違反）",
    engine: withConfig(() => ({ treasurySlotThresholds: [] })),
    evidence: "SlotsThisTurn",
  },
  // ---- 戦闘（M4a-02・M4a-03・M4a-04） ----
  {
    id: "hillBonusOnMovedUnit",
    label: "丘へ移動した直後の攻撃にも丘のボーナスを乗せる（M4a-03 違反）",
    engine: {
      ...CORE_F4_ENGINE,
      attackUnit: (state, unitId, target) => {
        const u = state.units[unitId]
        if (u === undefined || u.pos === u.stationedAtTurnStart || state.tiles[u.pos]?.feature !== "Hill") {
          return CORE_F4_ENGINE.attackUnit(state, unitId, target)
        }
        const result = CORE_F4_ENGINE.attackUnit(patchUnit(state, unitId, { stationedAtTurnStart: u.pos }), unitId, target)
        if (!result.ok) return { ...result, state }
        const after = result.state.units[unitId]
        return after !== undefined && after.hp > 0 && after.stationedAtTurnStart === u.pos
          ? { ...result, state: patchUnit(result.state, unitId, { stationedAtTurnStart: u.stationedAtTurnStart }) }
          : result
      },
    },
    evidence: ".hp",
  },
  {
    id: "hillIgnored",
    label: "丘のボーナスがない（M4a-03 違反）",
    engine: withConfig(() => ({ hillAttackBonus: 0 })),
    evidence: ".hp",
  },
  {
    id: "forestIgnored",
    label: "森の軽減がない（M4a-03 違反）",
    engine: withConfig(() => ({ forestDefenseReduction: 0 })),
    evidence: ".hp",
  },
  {
    id: "defenseFacilityIgnored",
    label: "防衛施設の軽減がない（M4a-04 違反）",
    engine: withConfig(() => ({ defenseFacilityReduction: 0 })),
    evidence: ".hp",
  },
  {
    id: "defenseAllowsZeroDamage",
    label: "防衛施設の軽減で先制ダメージが 0 になり得る（最低 1 の保証がない、M4a-04 違反）",
    engine: afterAttack((after, before, events) => {
      const c = eventsOfKind(events, "MeleeCombatResolved")[0]
      if (c === undefined || c.defenderDied || (c.defenseReduction ?? 0) === 0) return after
      const raw = before.config.attackPower + (c.hillBonus ?? 0) + (c.isCritical ? before.config.critBonusDamage : 0) -
        (c.forestReduction ?? 0) - (c.defenseReduction ?? 0)
      if (raw >= 1) return after
      const defender = unitAt(before, c.targetTile) as TurnUnit
      return patchUnit(after, defender.id, { hp: defender.hp })
    }),
    evidence: ".hp",
  },
  {
    id: "critOnCounterAttack",
    label: "反撃にも会心を乗せる（M4a-02 違反）",
    engine: afterAttack((after, _before, events) => {
      const c = eventsOfKind(events, "MeleeCombatResolved")[0]
      if (c === undefined || c.isCritical !== true || c.defenderDied || c.attackerDied) return after
      const a = after.units[c.attackerId] as TurnUnit
      return patchUnit(after, c.attackerId, { hp: Math.max(0, a.hp - after.config.critBonusDamage) })
    }),
    evidence: ".hp",
  },
  {
    id: "critIgnored",
    label: "会心のボーナスがない（M4a-02 違反）",
    engine: withConfig(() => ({ critBonusDamage: 0 })),
    evidence: ".hp",
  },
]
