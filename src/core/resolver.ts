// 逐次ターンの行動解決（v0.3 + M3）。formal/f1_turn_movement.qnt の movedUnit / attackResult / captured と、
// formal/f3_economy_turn.qnt の commitInTurn（毎操作後の補給再計算・撃破数）/ endWith（M3-05 の①〜⑧）に対応する純粋関数。
// 検証は呼び出し側（engine.ts）が validation.ts で済ませている前提。
// 入力の状態は書き換えず、深く凍結した新しい状態とイベントを返す。
import {
  applyAutoHeal,
  collectStableProduction,
  getEffectiveFacilityCost,
  getEffectiveRecruitCost,
  grantFirstArrivalIncome,
  resetHarvestedForNewTurn,
} from "./economy.ts"
import type { EconomyEffects, Science, Treasury } from "./economy.ts"
import {
  archetypeOf,
  connectedEmpireSources,
  factionSources,
  factionSourcesWithScope,
  ownTileSources,
  unitSources,
} from "./effect-sources.ts"
import { resolveCombatDamageBreakdown, resolveRoadThreshold } from "./effects.ts"
import type { CombatSide, EffectSource } from "./effects.ts"
import { resolveDefaultArchetype } from "./extension-types.ts"
import type { EventSink, GameEvent, GameEventBody } from "./events.ts"
import { syncFogState } from "./observation.ts"
import {
  computeObjectiveVpByPlayer,
  createInitialObjectivesState,
  chosenRuinsRewardsOf,
  drawObjectiveCandidates,
  drawObjectiveCandidatesForRewards,
  getObjectivePool,
  linkedObjectiveIdsOf,
  isObjectiveConditionSatisfied,
} from "./objectives.ts"
import type { ObjectiveEvaluationSnapshot } from "./objectives.ts"
import { rollPercent } from "./rng.ts"
import { applyRuinsRewardOption, drawRuinsCandidates, getRuinsRewardPool, ruinsOptionFromDefinition } from "./ruins.ts"
import type { RuinsEmblemContext } from "./ruins.ts"
import { getEconomicVictoryTreasury, getTechCost } from "./ruleset.ts"
import type { RuleConfig } from "./ruleset.ts"
import { recomputeAllSupply } from "./supply.ts"
import type {
  FacilityType,
  PendingObjectiveChoice,
  PendingRuinsChoice,
  PlayerId,
  PlayerObjectiveState,
  RuinsRewardOption,
  TechId,
  TileId,
  TileState,
  TurnUnit,
  UnitId,
  VpBreakdown,
} from "./types.ts"
import { FACILITY_TYPES, PLAYER_IDS, SPREADABLE_TECHS, TECH_IDS, otherPlayer, sortedUnitIds } from "./types.ts"
import { computeActionSlots, getAvailableRecruitTiles, hasTech, isAlive, unitAt } from "./validation.ts"
import type { EngineState } from "./validation.ts"
import {
  computeVpBreakdown,
  countOwnedTiles,
  evaluateCapitalFall,
  evaluateEconomicVictory,
  evaluateTurnLimitVp,
  filterEconomicConnectedTiles,
} from "./victory.ts"
import type { VictoryOutcome } from "./victory.ts"

/** 1操作の解決結果。events はこの操作で起きたことだけを持つ。 */
export interface Resolution {
  readonly state: EngineState
  readonly events: readonly GameEvent[]
}

type UnitTable = Readonly<Record<UnitId, TurnUnit>>
type TileTable = Readonly<Record<TileId, TileState>>

/** 選択待ちのない状態（手番交代・決着で戻す値）。 */
const NO_PENDING: readonly PendingRuinsChoice[] = Object.freeze([])

// ---- 凍結 ----

export function freezeUnit(unit: TurnUnit): TurnUnit {
  Object.freeze(unit.visitedThisTurn)
  return Object.freeze(unit)
}

function freezeUnits(units: Record<UnitId, TurnUnit>): UnitTable {
  for (const unit of Object.values(units)) freezeUnit(unit)
  return Object.freeze(units)
}

function freezeTiles(tiles: Record<TileId, TileState>): TileTable {
  for (const tile of Object.values(tiles)) {
    Object.freeze(tile.facilities)
    Object.freeze(tile)
  }
  return Object.freeze(tiles)
}

/** 配列・入れ子のオブジェクトまで凍結する（イベント・M3 の表に使う）。 */
function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child)
    Object.freeze(value)
  }
  return value
}

/** 状態を凍結する。盤面・設定は作成時に凍結済みなので触らず、それ以外の可変になりうる項目はすべて凍結する。 */
export function freezeState(state: EngineState): EngineState {
  freezeUnits(state.units as Record<UnitId, TurnUnit>)
  freezeTiles(state.tiles as Record<TileId, TileState>)
  deepFreeze(state.treasury)
  deepFreeze(state.science)
  deepFreeze(state.exploredRuinsCount)
  deepFreeze(state.nextUnitSeq)
  deepFreeze(state.connectedTiles)
  deepFreeze(state.defeatedEnemyCount)
  deepFreeze(state.vpBreakdown)
  deepFreeze(state.techs)
  deepFreeze(state.techFirstUnlockedTurn)
  deepFreeze(state.fog)
  deepFreeze(state.pendingRuinsChoices)
  if (state.tileFirstOwner !== undefined) deepFreeze(state.tileFirstOwner)
  if (state.factionEmblems !== undefined) deepFreeze(state.factionEmblems)
  if (state.civilizationIds !== undefined) deepFreeze(state.civilizationIds)
  if (state.playerAbilities !== undefined) deepFreeze(state.playerAbilities)
  if (state.objectives !== undefined) deepFreeze(state.objectives)
  if (state.pendingObjectiveChoice !== undefined && state.pendingObjectiveChoice !== null) deepFreeze(state.pendingObjectiveChoice)
  if (state.chosenRuinsRewards !== undefined) deepFreeze(state.chosenRuinsRewards)
  return Object.freeze(state)
}

/**
 * 操作の結果を確定する: 遷移後の盤面・部隊・状態・設定で霧を同期し（formal fogSync）、深く凍結する。
 * next.fog は遷移前の霧（呼び出し側が ...state で引き継いだもの）でなければならない。
 */
function commitState(next: EngineState): EngineState {
  return freezeState({
    ...next,
    fog: syncFogState(next.fog, next.board, next.tiles, next.units, next.status, next.config, next.scoutFirstStepUnitId),
  })
}

// ---- 部隊の状態（formal の removed / restUnit / startUnit / movedUnit） ----

/** 消滅した部隊。全項目を最小値にする。 */
export function removedUnit(unit: TurnUnit, config: RuleConfig): TurnUnit {
  const { warPrepBonus: _spent, ...rest } = unit
  return {
    ...rest,
    pos: config.offBoardTileId,
    hp: 0,
    mp: 0,
    actedThisTurn: false,
    hasMovedThisTurn: false,
    visitedThisTurn: [],
    stationedAtTurnStart: config.offBoardTileId,
    newlyRecruited: false,
  }
}

/** 戦支度ボーナスを消費（未保持ならそのまま返す）。 */
function consumeWarPrep(unit: TurnUnit): TurnUnit {
  if (unit.warPrepBonus === undefined) return unit
  const { warPrepBonus: _spent, ...rest } = unit
  return rest
}

/** 手番外の部隊。手番中だけの項目を最小化し、stationedAtTurnStart と newlyRecruited は維持する。 */
export function restUnit(unit: TurnUnit): TurnUnit {
  if (!isAlive(unit)) return unit
  return { ...unit, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [] }
}

/** 自手番の開始（V3-08: stationedAtTurnStart をこの時点の位置にする。D-09: newlyRecruited を解除する）。 */
export function startUnit(unit: TurnUnit, config: RuleConfig): TurnUnit {
  if (!isAlive(unit)) return unit
  return {
    ...unit,
    mp: config.moveLimit,
    actedThisTurn: false,
    hasMovedThisTurn: false,
    visitedThisTurn: [unit.pos],
    stationedAtTurnStart: unit.pos,
    newlyRecruited: false,
  }
}

function enteredUnit(unit: TurnUnit, dst: TileId, mp: number): TurnUnit {
  return {
    ...unit,
    pos: dst,
    mp,
    actedThisTurn: true,
    hasMovedThisTurn: true,
    visitedThisTurn: [...unit.visitedThisTurn, dst],
  }
}

/** 行動枠は、その部隊が最初に行動したときだけ1つ消費する（V3-Q1）。 */
function slotsAfter(state: EngineState, unitId: UnitId): number {
  return state.units[unitId].actedThisTurn ? state.remainingSlots : state.remainingSlots - 1
}

// ---- イベント ----

class EventLog implements EventSink {
  readonly events: GameEvent[] = []
  private seq: number
  private readonly turn: number

  constructor(start: number, turn: number) {
    this.seq = start
    this.turn = turn
  }

  push(event: GameEventBody): void {
    this.events.push(deepFreeze({ ...event, seq: this.seq, turn: this.turn } as GameEvent))
    this.seq += 1
  }

  get nextSeq(): number {
    return this.seq
  }
}

/**
 * 実際の進入だけが通行回数を +1 する（#7）。閾値（基礎 roadThreshold を、そのマスのタイル種の RoadThresholdOverride で
 * L2 上書きしたもの、下限 1）に達したら道路にする。
 */
function entered(state: EngineState, tiles: TileTable, tileId: TileId, log: EventLog): Record<TileId, TileState> {
  const prev = tiles[tileId]
  const traffic = prev.traffic + 1
  const hasRoad = traffic >= resolveRoadThreshold(state.config.roadThreshold, ownTileSources(prev, state)).value
  if (hasRoad && !prev.hasRoad) log.push({ kind: "RoadBuilt", tileId, newTraffic: traffic })
  return { ...tiles, [tileId]: { ...prev, traffic, hasRoad } }
}

function supplyOf(state: EngineState, tiles: TileTable, units: UnitTable): EngineState["connectedTiles"] {
  return recomputeAllSupply(state.board.graph, tiles, units, state.board.capitals)
}

// ---- 効果の発生元（M14） ----

const NO_EFFECTS: EconomyEffects = Object.freeze({})

/** 経済計算へ渡す効果の文脈。従来の状態（rulesetDef・紋章・文明なし）は空で、旧挙動と同一の互換経路を通す。 */
function effectsFor(state: EngineState, player: PlayerId): EconomyEffects {
  if (
    state.rulesetDef === undefined &&
    state.factionEmblems === undefined &&
    state.civilizationIds === undefined &&
    state.playerAbilities === undefined
  ) {
    return NO_EFFECTS
  }
  return {
    ...(state.rulesetDef !== undefined ? { rulesetDef: state.rulesetDef } : {}),
    factionSources: factionSources(state, player),
    recordSourceKind: state.rulesetDef !== undefined,
  }
}

/** 勝利閾値（VictoryThresholdMod）に効く勢力の発生元。 */
const victorySources = (state: EngineState, player: PlayerId): readonly EffectSource[] => factionSources(state, player)

/** 戦闘の片側: 足元のタイル（scope tile）・接続領（connectedEmpire）・勢力・ユニット種・戦支度の発生元。 */
function combatSide(state: EngineState, unit: TurnUnit): CombatSide {
  const tile = state.tiles[unit.pos]
  const warPrepSources: EffectSource[] =
    (unit.warPrepBonus ?? 0) > 0
      ? [
          {
            sourceKind: "unit",
            sourceId: `unit:${unit.id}:war_prep`,
            labelKey: "unit.war_prep",
            effects: [
              {
                kind: "CombatAtkMod",
                delta: unit.warPrepBonus as number,
                appliesTo: "all_first",
                condition: "always",
                stackKey: "unit_war_prep",
              },
            ],
          },
        ]
      : []
  return {
    sources: [
      ...(tile === undefined ? [] : ownTileSources(tile, state)),
      ...connectedEmpireSources(state.tiles, state.connectedTiles[unit.owner], state),
      ...factionSourcesWithScope(factionSources(state, unit.owner), ["faction", "connectedEmpire"]),
      ...unitSources(state, unit.archetypeId),
      ...warPrepSources,
    ],
    stationedAtTurnStart: unit.pos === unit.stationedAtTurnStart,
    standingFeature: tile !== undefined && tile.terrain === "Land" ? tile.feature : null,
  }
}

// ---- 技術（M4b） ----

type TechTable = EngineState["techs"]

/** 技術を足した取得一覧（TECH_IDS の順・重複なし）。 */
function withTech(owned: readonly TechId[], tech: TechId): TechId[] {
  return TECH_IDS.filter((t) => t === tech || owned.includes(t))
}

/**
 * 戦闘技術の首都自動防衛（M4b-02・M4b-03）。首都が自領で防衛施設がなければ、費用0で防衛施設を FACILITY_TYPES の順に足す。
 * 首都が中立・敵領、または設置済みなら変えない。
 */
export function grantCapitalDefenseIfEligible(
  tiles: TileTable,
  player: PlayerId,
  capitalId: TileId,
): { readonly tiles: TileTable; readonly granted: boolean } {
  const capital = tiles[capitalId]
  if (capital === undefined || capital.owner !== player || capital.facilities.includes("Defense")) return { tiles, granted: false }
  const facilities = FACILITY_TYPES.filter((f) => f === "Defense" || capital.facilities.includes(f))
  return { tiles: { ...tiles, [capitalId]: { ...capital, facilities } }, granted: true }
}

// ---- 手番中の操作 ----

/** 1歩の移動（stepMoveWith）。到着マスの通行回数だけを +1 し、領有は変えない（V3-05）。 */
export function resolveStepMove(state: EngineState, unitId: UnitId, toTile: TileId): Resolution {
  const log = new EventLog(state.nextSeq, state.turn)
  const unit = state.units[unitId]
  const moved = enteredUnit(unit, toTile, unit.mp - 1)
  log.push({ kind: "UnitStepped", unitId, owner: unit.owner, from: unit.pos, to: toTile, newTraffic: state.tiles[toTile].traffic + 1 })
  const tiles = entered(state, state.tiles, toTile, log)
  const units = { ...state.units, [unitId]: moved }
  const nextScoutFirstStepUnitId =
    state.config.playerScoutVisionMode[unit.owner] === "first_step_once" && state.scoutFirstStepUnitId == null
      ? unitId
      : state.scoutFirstStepUnitId
  return {
    state: commitState({
      ...state,
      remainingSlots: slotsAfter(state, unitId),
      units,
      tiles,
      // 移動で敵の補給を塞ぐ・道路化で自分の補給がつながることがある（M3-04）。
      connectedTiles: supplyOf(state, tiles, units),
      ...(nextScoutFirstStepUnitId !== undefined ? { scoutFirstStepUnitId: nextScoutFirstStepUnitId } : {}),
      nextSeq: log.nextSeq,
    }),
    events: Object.freeze(log.events),
  }
}

/**
 * 近接攻撃（meleeAttackWith / attackResult、#2）。攻撃側が先制し、防衛側が生き残れば反撃する。
 * 撃破したときだけ攻撃側が攻撃先へ進入する。不発なら今のマス（1歩後なら1歩目のマス、V3-Q2）に留まり、
 * 攻撃先の通行回数は増えない。領有は変えない（V3-05）。
 */
export function resolveMeleeAttack(state: EngineState, unitId: UnitId, targetTile: TileId): Resolution {
  const { config } = state
  const log = new EventLog(state.nextSeq, state.turn)
  const attacker = state.units[unitId]
  const defender = unitAt(state, targetTile) as TurnUnit
  // 先制ダメージ（formal firstStrikeDamage）: 4 レイヤー解決（ATK ＋ 丘(駐留) ＋ 接続・勢力の攻撃修飾 ＋ クリティカル
  // − 森 − 防衛施設 − 防御修飾、最低 1）。反撃は ATK ＋ melee_all・CounterAtkMod − 全戦闘の防御修飾（森・防衛施設は効かない）。
  const critRoll = rollPercent(state.rngState, config.critRatePercent)
  const isCritical = critRoll.hit && config.critBonusDamage > 0
  const critBonus = isCritical ? config.critBonusDamage : 0
  const attackerWarPrep = Math.max(0, attacker.warPrepBonus ?? 0)
  const attackerSide = combatSide(state, attacker)
  const defenderSide = combatSide(state, defender)
  const first = resolveCombatDamageBreakdown({ strike: "melee_first", basePower: config.attackPower, attacker: attackerSide, defender: defenderSide, critBonus })
  const firstStrikeDamage = first.value
  const hillBonus = first.terrainAttackBonus
  const forestReduction = first.terrainDefenseReduction
  const defenseReduction = first.facilityDefenseReduction
  const killed = defender.hp <= firstStrikeDamage
  const defenderPower = killed
    ? 0
    : resolveCombatDamageBreakdown({ strike: "melee_counter", basePower: config.attackPower, attacker: defenderSide, defender: attackerSide }).value
  const attackerHp = killed ? attacker.hp : attacker.hp - defenderPower
  const attackerDied = attackerHp <= 0

  let nextAttacker: TurnUnit
  if (killed) nextAttacker = consumeWarPrep(enteredUnit(attacker, targetTile, 0))
  else if (attackerDied) nextAttacker = removedUnit(attacker, config)
  else nextAttacker = consumeWarPrep({ ...attacker, hp: attackerHp, mp: 0, actedThisTurn: true })
  const nextDefender = killed ? removedUnit(defender, config) : { ...defender, hp: defender.hp - firstStrikeDamage }

  log.push({
    kind: "MeleeCombatResolved",
    attackerId: unitId,
    defenderId: defender.id,
    targetTile,
    attackerDamageDealt: firstStrikeDamage,
    defenderCounterDamage: killed ? 0 : defenderPower,
    attackerDied,
    defenderDied: killed,
    attackerEntered: killed,
    isCritical,
    hillBonus,
    forestReduction,
    defenseReduction,
    ...(attackerWarPrep > 0 ? { warPrepBonus: attackerWarPrep } : {}),
  })
  if (killed) {
    log.push({ kind: "UnitDefeated", unitId: defender.id, owner: defender.owner, atTile: targetTile, cause: "MeleeFirstStrike" })
  } else if (attackerDied) {
    log.push({ kind: "UnitDefeated", unitId, owner: attacker.owner, atTile: attacker.pos, cause: "MeleeCounter" })
  }
  const tiles = killed ? entered(state, state.tiles, targetTile, log) : state.tiles
  const units = { ...state.units, [unitId]: nextAttacker, [defender.id]: nextDefender }
  // 撃破数は倒した側に数える（先制撃破は攻撃側、反撃撃破は防衛側、M3-03）。
  const victor = killed ? attacker.owner : attackerDied ? defender.owner : null
  const defeatedEnemyCount =
    victor === null ? state.defeatedEnemyCount : { ...state.defeatedEnemyCount, [victor]: state.defeatedEnemyCount[victor] + 1 }

  return {
    state: commitState({
      ...state,
      remainingSlots: slotsAfter(state, unitId),
      units,
      tiles,
      // 撃破進入による遮断・敵の消滅による遮断の解除を反映する（M3-04）。
      connectedTiles: supplyOf(state, tiles, units),
      defeatedEnemyCount,
      rngState: critRoll.nextState,
      nextSeq: log.nextSeq,
    }),
    events: Object.freeze(log.events),
  }
}

/**
 * 長距離攻撃（formal rangedFlags、M4b-05）。先制 = max(1, rangedAttackPower ＋ 丘 − 目標の森 − 目標の防衛施設)、クリティカルなし
 * （PRNG は進めない）。撃破しても進入せず、通行回数・訪問・移動済みは変えない。目標が生き残り、目標マスに防衛施設があるときだけ
 * 長距離反撃 max(1, rangedCounterPower − 攻撃側の森 − 攻撃側の防衛施設)。反撃で HP が尽きた攻撃側は消滅する。
 */
export function resolveRangedAttack(state: EngineState, unitId: UnitId, targetTile: TileId): Resolution {
  const { config } = state
  const log = new EventLog(state.nextSeq, state.turn)
  const attacker = state.units[unitId]
  const defender = unitAt(state, targetTile) as TurnUnit
  const attackerWarPrep = Math.max(0, attacker.warPrepBonus ?? 0)
  const attackerSide = combatSide(state, attacker)
  const defenderSide = combatSide(state, defender)
  const first = resolveCombatDamageBreakdown({ strike: "ranged_first", basePower: config.rangedAttackPower, attacker: attackerSide, defender: defenderSide })
  const firstStrikeDamage = first.value
  const hillBonus = first.terrainAttackBonus
  const forestReduction = first.terrainDefenseReduction
  const defenseReduction = first.facilityDefenseReduction
  const killed = defender.hp <= firstStrikeDamage
  // 長距離反撃は、目標が生き残り目標マスに防衛施設があるときだけ（M4b-05）。
  const countered = !killed && state.tiles[targetTile].facilities.includes("Defense")
  const counter = countered
    ? resolveCombatDamageBreakdown({ strike: "ranged_counter", basePower: config.rangedCounterPower, attacker: defenderSide, defender: attackerSide })
    : null
  const attackerForestReduction = counter?.terrainDefenseReduction ?? 0
  const attackerDefenseReduction = counter?.facilityDefenseReduction ?? 0
  const counterDamage = counter?.value ?? 0
  const attackerHp = attacker.hp - counterDamage
  const attackerDied = attackerHp <= 0

  const nextAttacker = attackerDied
    ? removedUnit(attacker, config)
    : consumeWarPrep({ ...attacker, hp: attackerHp, mp: 0, actedThisTurn: true })
  const nextDefender = killed ? removedUnit(defender, config) : { ...defender, hp: defender.hp - firstStrikeDamage }

  log.push({
    kind: "RangedCombatResolved",
    attackerId: unitId,
    defenderId: defender.id,
    fromTile: attacker.pos,
    targetTile,
    attackerDamageDealt: firstStrikeDamage,
    defenderCounterDamage: counterDamage,
    attackerDied,
    defenderDied: killed,
    hillBonus,
    forestReduction,
    defenseReduction,
    attackerForestReduction,
    attackerDefenseReduction,
    ...(attackerWarPrep > 0 ? { warPrepBonus: attackerWarPrep } : {}),
  })
  if (killed) {
    log.push({ kind: "UnitDefeated", unitId: defender.id, owner: defender.owner, atTile: targetTile, cause: "RangedFirstStrike" })
  } else if (attackerDied) {
    log.push({ kind: "UnitDefeated", unitId, owner: attacker.owner, atTile: attacker.pos, cause: "RangedCounter" })
  }
  const units = { ...state.units, [unitId]: nextAttacker, [defender.id]: nextDefender }
  const victor = killed ? attacker.owner : attackerDied ? defender.owner : null
  const defeatedEnemyCount =
    victor === null ? state.defeatedEnemyCount : { ...state.defeatedEnemyCount, [victor]: state.defeatedEnemyCount[victor] + 1 }

  return {
    state: commitState({
      ...state,
      remainingSlots: slotsAfter(state, unitId),
      units,
      // 撃破で補給の遮断が解ける・攻撃側の消滅で遮断が解けることがある（M3-04）。
      connectedTiles: supplyOf(state, state.tiles, units),
      defeatedEnemyCount,
      nextSeq: log.nextSeq,
    }),
    events: Object.freeze(log.events),
  }
}

/**
 * 技術の解禁（formal unlockFlags、M4b-01・M4b-02）。行動枠は使わず、科学を即時に引く。世界初解禁ターンが未記録なら今のターンを記録する。
 * 戦闘技術は首都の自動防衛を行う。中世は即時に ScienceVictory で決着する（PlayerTurnEnded は出さない）。
 */
export function resolveUnlockTech(state: EngineState, tech: TechId): Resolution {
  const { config } = state
  const log = new EventLog(state.nextSeq, state.turn)
  const p = state.activePlayer
  const cost = getTechCost(config, tech, p, victorySources(state, p))
  const newScience = state.science[p] - cost
  const science = { ...state.science, [p]: newScience }
  const techs: TechTable = { ...state.techs, [p]: withTech(state.techs[p], tech) }
  const techFirstUnlockedTurn =
    state.techFirstUnlockedTurn[tech] === null ? { ...state.techFirstUnlockedTurn, [tech]: state.turn } : state.techFirstUnlockedTurn
  const grant =
    tech === "Combat" ? grantCapitalDefenseIfEligible(state.tiles, p, state.board.capitals[p]) : { tiles: state.tiles, granted: false }
  const tiles = grant.tiles
  log.push({ kind: "TechUnlocked", player: p, tech, cost, newScience, capitalDefenseGranted: grant.granted })

  if (tech === "Medieval" && !config.roundEndVictory) {
    const finalObjectives = evaluateObjectivesAtTurnEnd(
      state.objectives,
      { tiles, connectedTiles: state.connectedTiles, defeatedEnemyCount: state.defeatedEnemyCount, capitals: state.board.capitals },
      state.turn,
      true,
      log,
      config.objectivesEnabled,
    )
    const vpBreakdown = computeVpBreakdown(tiles, state.connectedTiles, state.treasury, state.defeatedEnemyCount, config, {
      science,
      exploredRuinsCount: state.exploredRuinsCount,
      techs,
      ...(config.objectivesEnabled ? { objectives: computeObjectiveVpByPlayer(finalObjectives) } : {}),
    })
    const winner = p === "A" ? "WinnerA" : "WinnerB"
    log.push({
      kind: "GameEnded",
      winner,
      victoryReason: "ScienceVictory",
      territoryCounts: countOwnedTiles(tiles),
      connectedCounts: Object.fromEntries(PLAYER_IDS.map((q) => [q, state.connectedTiles[q].length])) as Record<PlayerId, number>,
      treasury: { ...state.treasury },
      vpBreakdown,
    })
    return {
      state: commitState({
        ...state,
        phase: "GameOver",
        remainingSlots: 0,
        maxSlotsThisTurn: 0,
        status: "Finished",
        winner,
        victoryReason: "ScienceVictory",
        units: mapUnits(state.units, restUnit),
        tiles,
        science,
        techs,
        techFirstUnlockedTurn,
        vpBreakdown,
        ...(finalObjectives !== undefined ? { objectives: finalObjectives, pendingObjectiveChoice: null } : {}),
        nextSeq: log.nextSeq,
      }),
      events: Object.freeze(log.events),
    }
  }
  return {
    state: commitState({
      ...state,
      tiles,
      science,
      techs,
      techFirstUnlockedTurn,
      // 自動防衛は補給に影響しないが、毎操作後の再計算の約束（M3-04）にそろえる。
      connectedTiles: supplyOf(state, tiles, state.units),
      nextSeq: log.nextSeq,
    }),
    events: Object.freeze(log.events),
  }
}

/**
 * 追加研究（formal researchWith、M4b-04）。行動枠1と資金を使い、決定論 PRNG を1回進めてファンブルを判定する。
 * 通常は additionalResearchSuccessScience、ファンブルは additionalResearchFumbleScience の科学を得る。上限 maxSlotsThisTurn は変えない。
 */
export function resolveAdditionalResearch(state: EngineState): Resolution {
  const { config } = state
  const log = new EventLog(state.nextSeq, state.turn)
  const p = state.activePlayer
  const cost = config.additionalResearchCost
  const newTreasury = state.treasury[p] - cost
  const roll = rollPercent(state.rngState, config.researchFumbleRatePercent)
  const isFumble = roll.hit
  const scienceGained = isFumble ? config.additionalResearchFumbleScience : config.additionalResearchSuccessScience
  const newScience = state.science[p] + scienceGained
  log.push({ kind: "AdditionalResearchCompleted", player: p, cost, scienceGained, isFumble, newTreasury, newScience })
  return {
    state: commitState({
      ...state,
      remainingSlots: state.remainingSlots - 1,
      treasury: { ...state.treasury, [p]: newTreasury },
      science: { ...state.science, [p]: newScience },
      rngState: roll.nextState,
      nextSeq: log.nextSeq,
    }),
    events: Object.freeze(log.events),
  }
}

/**
 * 施設の建設（formal buildFacilityWith）。費用を即時に引き、施設を FACILITY_TYPES の順で追加する。
 * 部隊は行動済み・移動力0になり、行動枠を1つ使う。領有・通行回数は変えない。
 */
export function resolveBuildFacility(state: EngineState, unitId: UnitId, facility: FacilityType): Resolution {
  const log = new EventLog(state.nextSeq, state.turn)
  const p = state.activePlayer
  const unit = state.units[unitId]
  const tile = state.tiles[unit.pos]
  const cost = getEffectiveFacilityCost(state, p, facility)
  const newTreasury = state.treasury[p] - cost
  const facilities = FACILITY_TYPES.filter((f) => f === facility || tile.facilities.includes(f))
  const tiles = { ...state.tiles, [tile.id]: { ...tile, facilities } }
  const units = { ...state.units, [unitId]: { ...unit, mp: 0, actedThisTurn: true } }
  log.push({ kind: "FacilityBuilt", player: p, tileId: tile.id, unitId, facility, cost, newTreasury })
  return {
    state: commitState({
      ...state,
      remainingSlots: slotsAfter(state, unitId),
      units,
      tiles,
      treasury: { ...state.treasury, [p]: newTreasury },
      connectedTiles: supplyOf(state, tiles, units),
      nextSeq: log.nextSeq,
    }),
    events: Object.freeze(log.events),
  }
}

/**
 * 徴兵（formal recruitWith / placeRecruitWith / misfireWith）。候補があれば出現マス（明示か、首都優先・最小 ID）へ
 * 新部隊を newlyRecruited（移動力0・行動済み）で出して徴兵費を引く。出現は進入ではないので通行回数は変えない。
 * 候補がなければ不発: 行動枠1だけを使い、徴兵費は引かず、資金と科学に小ボーナスを足す。
 * どちらでも行動枠の上限 maxSlotsThisTurn は変えない（D-05）。
 */
export function resolveRecruitUnit(state: EngineState, targetTile?: TileId): Resolution {
  const { config } = state
  const log = new EventLog(state.nextSeq, state.turn)
  const p = state.activePlayer
  const candidates = getAvailableRecruitTiles(state)
  if (candidates.length === 0) {
    const newTreasury = state.treasury[p] + config.recruitMisfireTreasuryBonus
    const newScience = state.science[p] + config.recruitMisfireScienceBonus
    log.push({
      kind: "RecruitMisfired",
      player: p,
      treasuryBonus: config.recruitMisfireTreasuryBonus,
      scienceBonus: config.recruitMisfireScienceBonus,
      newTreasury,
      newScience,
    })
    return {
      state: commitState({
        ...state,
        remainingSlots: state.remainingSlots - 1,
        treasury: { ...state.treasury, [p]: newTreasury },
        science: { ...state.science, [p]: newScience },
        nextSeq: log.nextSeq,
      }),
      events: Object.freeze(log.events),
    }
  }
  const spawnTile = targetTile ?? candidates[0]
  const unitId: UnitId = `${p}${state.nextUnitSeq[p]}`
  const fresh: TurnUnit = {
    id: unitId,
    owner: p,
    pos: spawnTile,
    hp: config.initialHp,
    mp: 0,
    actedThisTurn: true,
    hasMovedThisTurn: false,
    visitedThisTurn: [spawnTile],
    stationedAtTurnStart: spawnTile,
    newlyRecruited: true,
    ...(state.rulesetDef !== undefined ? { archetypeId: resolveDefaultArchetype(state.rulesetDef).id } : {}),
  }
  const units = { ...state.units, [unitId]: fresh }
  const cost = getEffectiveRecruitCost(state, p)
  const newTreasury = state.treasury[p] - cost
  log.push({ kind: "UnitRecruited", player: p, unitId, tileId: spawnTile, cost, newTreasury })
  return {
    state: commitState({
      ...state,
      remainingSlots: state.remainingSlots - 1,
      units,
      treasury: { ...state.treasury, [p]: newTreasury },
      nextUnitSeq: { ...state.nextUnitSeq, [p]: state.nextUnitSeq[p] + 1 },
      connectedTiles: supplyOf(state, state.tiles, units),
      nextSeq: log.nextSeq,
    }),
    events: Object.freeze(log.events),
  }
}

// ---- 手番終了 ----

interface Captured {
  readonly tiles: TileTable
  readonly units: UnitTable
  readonly treasury: Treasury
  readonly science: Science
  readonly exploredRuinsCount: EngineState["exploredRuinsCount"]
  readonly tileFirstOwner?: Readonly<Record<TileId, PlayerId>>
}

interface CaptureResult extends Captured {
  /** 選択式報酬のときに積んだ選択待ち（部隊 ID の標準順）。即時適用なら空。 */
  readonly pending: readonly PendingRuinsChoice[]
  readonly rngState: number
}

/**
 * ① 手番の勢力の生存部隊が滞在する陸マスを、その勢力の領有にする（captured、V3-05。海・山は領有不可）。
 * 相手から奪ったマスの防衛施設は破壊し（M4a-04）、未収穫の陸マスには先着ボーナス（地形の基礎産出のみ、C-03）を与える（M3-02）。
 * 未探索の遺跡は、選択式報酬（ruinsChoiceEnabled、M5c-01）なら未探索のまま候補を抽選して選択待ちに積み（RuinsRewardOffered）、
 * そうでなければ即時に探索してボーナスを与える（M4a-07）。
 */
function captureStations(state: EngineState, player: PlayerId, log: EventLog): CaptureResult {
  const { config } = state
  const effects = effectsFor(state, player)
  let pool: readonly RuinsRewardOption[] | null = null
  const ruinsPool = (): readonly RuinsRewardOption[] =>
    (pool ??= state.rulesetDef !== undefined ? state.rulesetDef.ruinsPool.map(ruinsOptionFromDefinition) : getRuinsRewardPool(config))
  let units: UnitTable = state.units
  let tiles: TileTable = state.tiles
  let treasury: Treasury = state.treasury
  let science: Science = state.science
  let exploredRuinsCount = state.exploredRuinsCount
  let rngState = state.rngState
  let tileFirstOwner: Record<TileId, PlayerId> | undefined = config.economicExcludeCapturedTiles
    ? { ...(state.tileFirstOwner ?? {}) }
    : undefined
  const pending: PendingRuinsChoice[] = []
  for (const id of sortedUnitIds(state.units)) {
    const unit = state.units[id]
    if (unit.owner !== player || !isAlive(unit)) continue
    if (state.board.graph.getTerrain(unit.pos) !== "Land") continue
    const prev = tiles[unit.pos] as TileState
    if (prev.owner === player) continue
    if (tileFirstOwner !== undefined && prev.owner === null && tileFirstOwner[unit.pos] === undefined) {
      tileFirstOwner[unit.pos] = player
    }
    log.push({
      kind: "TilesCapturedAtTurnEnd",
      player,
      tileId: unit.pos,
      unitId: id,
      previousOwner: prev.owner,
      captured: prev.owner !== null,
    })
    let next: TileState = { ...prev, owner: player }
    if (prev.owner !== null && prev.facilities.includes("Defense")) {
      next = { ...next, facilities: prev.facilities.filter((f) => f !== "Defense") }
      log.push({ kind: "FacilityDestroyed", tileId: unit.pos, facility: "Defense", previousOwner: prev.owner, newOwner: player })
    }
    if (prev.feature === "Ruins" && !prev.ruinsExplored) {
      if (config.ruinsChoiceEnabled) {
        const drawn = drawRuinsCandidates(ruinsPool(), config.ruinsCandidateCount, rngState)
        rngState = drawn.nextRngState
        const candidates = drawn.candidates
        pending.push({ unitId: id, tileId: unit.pos, candidates })
        log.push({ kind: "RuinsRewardOffered", player, tileId: unit.pos, unitId: id, candidates })
      } else {
        next = { ...next, ruinsExplored: true }
        exploredRuinsCount = { ...exploredRuinsCount, [player]: exploredRuinsCount[player] + 1 }
        treasury = { ...treasury, [player]: treasury[player] + config.ruinsExploreTreasury }
        science = { ...science, [player]: science[player] + config.ruinsExploreScience }
        log.push({
          kind: "RuinsExplored",
          player,
          tileId: unit.pos,
          unitId: id,
          treasuryBonus: config.ruinsExploreTreasury,
          scienceBonus: config.ruinsExploreScience,
          newTreasury: treasury[player],
          newScience: science[player],
        })
      }
    }
    tiles = { ...tiles, [unit.pos]: next }
    const granted = grantFirstArrivalIncome(tiles, unit.pos, id, player, treasury, config, log, science, effects)
    tiles = granted.tiles
    treasury = granted.treasury
    science = granted.science ?? science
    // M14 CaptureHeal: その部隊が新たに自軍領へ変えた陸マス（中立・敵領奪取を問わず）で1回だけ回復する（上限 maxHp、0連鎖）。
    const captureHeal = archetypeOf(state, unit.archetypeId)?.effects.reduce(
      (sum, e) => (e.kind === "CaptureHeal" ? sum + Math.max(0, e.amount) : sum),
      0,
    ) ?? 0
    const healed = Math.min(config.initialHp, unit.hp + captureHeal)
    if (healed > unit.hp) {
      units = { ...units, [id]: { ...unit, hp: healed } }
      log.push({ kind: "UnitAutoHealed", unitId: id, owner: unit.owner, tileId: unit.pos, amount: healed - unit.hp, newHp: healed, sourceKind: "capture_heal" })
    }
  }
  return {
    tiles,
    units,
    treasury,
    science,
    exploredRuinsCount,
    ...(tileFirstOwner !== undefined ? { tileFirstOwner } : {}),
    pending,
    rngState,
  }
}

function mapUnits(units: UnitTable, f: (unit: TurnUnit) => TurnUnit): Record<UnitId, TurnUnit> {
  return Object.fromEntries(sortedUnitIds(units).map((id) => [id, f(units[id])])) as Record<UnitId, TurnUnit>
}

/** 手番終了の途中経過。決着・交代のどちらの終わり方にも渡す。 */
interface Settled {
  readonly tiles: TileTable
  readonly units: UnitTable
  readonly treasury: Treasury
  readonly science: Science
  readonly exploredRuinsCount: EngineState["exploredRuinsCount"]
  readonly connectedTiles: EngineState["connectedTiles"]
  readonly tileFirstOwner?: Readonly<Record<TileId, PlayerId>>
  readonly objectives?: EngineState["objectives"]
}

/**
 * 手番終了時のお題達成判定（M15）。
 * includeAtGameEnd=false は timing==="once"（撃破・到達）のみ判定し、達成時にロックイン。
 * includeAtGameEnd=true は timing==="atGameEnd"（奪取・少数精鋭）も含めて確定する。
 */
function evaluateObjectivesAtTurnEnd(
  objectives: EngineState["objectives"],
  snapshot: ObjectiveEvaluationSnapshot,
  turn: number,
  includeAtGameEnd: boolean,
  log: EventLog,
  enabled: boolean,
): EngineState["objectives"] {
  if (!enabled || objectives === undefined) return objectives
  let next: Record<PlayerId, PlayerObjectiveState> | null = null
  for (const p of PLAYER_IDS) {
    const entry = objectives[p]
    if (entry.chosen === null || entry.completed) continue
    if (entry.chosen.timing === "atGameEnd" && !includeAtGameEnd) continue
    if (!isObjectiveConditionSatisfied(entry.chosen, snapshot, p)) continue
    if (next === null) next = { A: objectives.A, B: objectives.B }
    next[p] = {
      ...entry,
      completed: true,
      completedTurn: turn,
      vpBonusAwarded: entry.chosen.vpBonus,
    }
    log.push({
      kind: "ObjectiveCompleted",
      player: p,
      objectiveId: entry.chosen.id,
      title: entry.chosen.title,
      vpBonus: entry.chosen.vpBonus,
    })
  }
  return next ?? objectives
}

/** 決着: 手番・ターンは進めず、収穫済みも解除せず、全部隊を手番外の状態にそろえる。VP 内訳は決着時点で必ず算出する。 */
function finish(state: EngineState, settled: Settled, outcome: VictoryOutcome, log: EventLog): Resolution {
  const { tiles, treasury, science, exploredRuinsCount, connectedTiles } = settled
  const finalObjectives = settled.objectives ?? state.objectives
  const vpBreakdown: Readonly<Record<PlayerId, VpBreakdown>> = computeVpBreakdown(
    tiles,
    connectedTiles,
    treasury,
    state.defeatedEnemyCount,
    state.config,
    {
      science,
      exploredRuinsCount,
      techs: state.techs,
      ...(state.config.objectivesEnabled ? { objectives: computeObjectiveVpByPlayer(finalObjectives) } : {}),
    },
  )
  log.push({ kind: "PlayerTurnEnded", player: state.activePlayer })
  log.push({
    kind: "GameEnded",
    winner: outcome.winner,
    victoryReason: outcome.victoryReason,
    territoryCounts: countOwnedTiles(tiles),
    connectedCounts: Object.fromEntries(PLAYER_IDS.map((p) => [p, connectedTiles[p].length])) as Record<PlayerId, number>,
    treasury: { ...treasury },
    vpBreakdown,
  })
  return {
    state: commitState({
      ...state,
      phase: "GameOver",
      remainingSlots: 0,
      maxSlotsThisTurn: 0,
      status: outcome.status,
      winner: outcome.winner,
      victoryReason: outcome.victoryReason,
      units: mapUnits(settled.units, restUnit),
      tiles,
      treasury,
      science,
      exploredRuinsCount,
      connectedTiles,
      vpBreakdown,
      pendingRuinsChoices: NO_PENDING,
      ...(finalObjectives !== undefined ? { objectives: finalObjectives, pendingObjectiveChoice: null } : {}),
      ...(settled.tileFirstOwner !== undefined ? { tileFirstOwner: settled.tileFirstOwner } : {}),
      ...(state.roundEndLockedEconA !== undefined ? { roundEndLockedEconA: undefined } : {}),
      nextSeq: log.nextSeq,
    }),
    events: Object.freeze(log.events),
  }
}

/**
 * 手番終了（EndPlayerTurn、M3-05）:
 *   ① 領有確定＋先着ボーナス → ② 両勢力の補給接続の再計算 → ③ 首都陥落（決着ならここで終了。生産・回復しない）
 *   → ④ 安定生産 → ⑤ 接続自国領での自動回復 → ⑥ 経済勝利（同時達成は Draw）
 *   → ⑦ B 手番かつ turn >= maxTurns なら正式 VP 決着 → ⑧ 未決着なら手番交代（B の後は turn + 1・収穫済み解除）と
 *   次の勢力への技術伝播（M4b-03。戦闘技術なら首都の自動防衛）。④は内政技術の上乗せ、③⑥⑦の VP は技術 VP を含む。
 * イベントは 領有・先着 → 安定生産 → 自動回復 → PlayerTurnEnded → GameEnded か TurnAdvanced（→ TechSpread）の順。
 */
export function resolveEndPlayerTurn(state: EngineState): Resolution {
  const log = new EventLog(state.nextSeq, state.turn)
  // ①
  const captured = captureStations(state, state.activePlayer, log)
  if (captured.pending.length > 0) {
    // 選択式報酬（M5c-01）: ②〜⑧（首都陥落の判定を含む）を保留して選択フェーズへ。行動枠・手番・ターン・補給接続は変えない。
    return {
      state: commitState({
        ...state,
        phase: "RuinsRewardChoice",
        units: captured.units,
        tiles: captured.tiles,
        treasury: captured.treasury,
        science: captured.science,
        rngState: captured.rngState,
        pendingRuinsChoices: captured.pending,
        ...(captured.tileFirstOwner !== undefined ? { tileFirstOwner: captured.tileFirstOwner } : {}),
        nextSeq: log.nextSeq,
      }),
      events: Object.freeze(log.events),
    }
  }
  return finalizeEndPlayerTurn(state, captured, log)
}

/**
 * 遺跡報酬の選択（M5c-01、formal chooseRuinsReward）。行動枠は使わない。キュー先頭の遺跡を探索済みにし、勢力の探索数を +1、
 * 選んだ候補の効果を適用して RuinsExplored（rewardId つき）を出す。残りがあれば選択フェーズのまま、なければ ②〜⑧ を完遂する。
 */
export function resolveChooseRuinsReward(state: EngineState, choiceIndex: number): Resolution {
  const { config, activePlayer: p } = state
  const log = new EventLog(state.nextSeq, state.turn)
  const [head, ...rest] = state.pendingRuinsChoices
  const option = head.candidates[choiceIndex]
  const emblemContext: RuinsEmblemContext | undefined =
    state.factionEmblems !== undefined || state.rulesetDef !== undefined
      ? { factionEmblems: state.factionEmblems ?? { A: [], B: [] }, fallback: state.rulesetDef?.emblemOverflowFallback ?? [] }
      : undefined
  const applied = applyRuinsRewardOption(state, p, head.unitId, option, config, emblemContext)
  const factionEmblems = applied.factionEmblems !== undefined ? { factionEmblems: applied.factionEmblems } : {}
  const tiles: TileTable = { ...state.tiles, [head.tileId]: { ...state.tiles[head.tileId], ruinsExplored: true } }
  const exploredRuinsCount = { ...state.exploredRuinsCount, [p]: state.exploredRuinsCount[p] + 1 }
  // M17-D04: 報酬連動のお題抽選のため、選んだ報酬と戦支度の付与を本人の秘匿履歴に積む（無効時は記録しない）。
  const warPrepGranted = applied.applied.warPrepGranted !== undefined && applied.applied.warPrepGranted > 0
  const chosenRuinsRewards = config.objectivesByRuinsReward
    ? {
        chosenRuinsRewards: {
          A: chosenRuinsRewardsOf(state.chosenRuinsRewards, "A"),
          B: chosenRuinsRewardsOf(state.chosenRuinsRewards, "B"),
          [p]: [...chosenRuinsRewardsOf(state.chosenRuinsRewards, p), { rewardId: option.id, warPrepGranted }],
        },
      }
    : {}
  log.push({
    kind: "RuinsExplored",
    player: p,
    tileId: head.tileId,
    unitId: head.unitId,
    treasuryBonus: applied.applied.treasury,
    scienceBonus: applied.applied.science,
    newTreasury: applied.treasury[p],
    newScience: applied.science[p],
    rewardId: option.id,
    ...(applied.applied.emblemGranted != null ? { emblemGranted: applied.applied.emblemGranted } : {}),
    ...(applied.applied.fallbackApplied === true ? { fallbackApplied: true } : {}),
    ...(warPrepGranted ? { warPrepGranted: applied.applied.warPrepGranted } : {}),
  })
  if (rest.length > 0) {
    return {
      state: commitState({
        ...state,
        ...factionEmblems,
        ...chosenRuinsRewards,
        units: applied.units,
        tiles,
        treasury: applied.treasury,
        science: applied.science,
        exploredRuinsCount,
        pendingRuinsChoices: rest,
        nextSeq: log.nextSeq,
      }),
      events: Object.freeze(log.events),
    }
  }
  const captured: Captured = {
    tiles,
    units: applied.units,
    treasury: applied.treasury,
    science: applied.science,
    exploredRuinsCount,
    ...(state.tileFirstOwner !== undefined ? { tileFirstOwner: state.tileFirstOwner } : {}),
  }
  return finalizeEndPlayerTurn({ ...state, ...factionEmblems, ...chosenRuinsRewards }, captured, log)
}

/**
 * お題の選択（M15）。行動枠は使わない。2枚候補から1枚を選び、選ばなかった1枚を本人のみに見せて捨て札にし、
 * PlayerTurn へ戻る。
 */
export function resolveChooseObjective(state: EngineState, choiceIndex: number): Resolution {
  const p = state.activePlayer
  const log = new EventLog(state.nextSeq, state.turn)
  const pending = state.pendingObjectiveChoice as PendingObjectiveChoice
  const chosen = pending.candidates[choiceIndex]
  const discarded = pending.candidates.find((_, i) => i !== choiceIndex) ?? null
  const baseObjectives = state.objectives ?? createInitialObjectivesState()
  const objectives: Readonly<Record<PlayerId, PlayerObjectiveState>> = {
    ...baseObjectives,
    [p]: {
      drawn: true,
      chosen,
      discarded,
      completed: false,
      completedTurn: null,
      vpBonusAwarded: 0,
    },
  }
  log.push({
    kind: "ObjectiveChosen",
    player: p,
    chosen,
    discarded,
  })
  return {
    state: commitState({
      ...state,
      phase: "PlayerTurn",
      objectives,
      pendingObjectiveChoice: null,
      nextSeq: log.nextSeq,
    }),
    events: Object.freeze(log.events),
  }
}

function economicConnectedTiles(
  connectedTiles: Settled["connectedTiles"],
  config: RuleConfig,
  tileFirstOwner: Readonly<Record<TileId, PlayerId>> | undefined,
): Settled["connectedTiles"] {
  return {
    A: filterEconomicConnectedTiles(connectedTiles.A, "A", config, tileFirstOwner),
    B: filterEconomicConnectedTiles(connectedTiles.B, "B", config, tileFirstOwner),
  }
}

/** 実験 roundEndVictory: 両勢力の科学（中世取得）・経済の達成を見る。片方だけならその勝ち、両方なら VP（または同時 Draw / 科学戻し VP）、VP 同点は引き分け。 */
function evaluateRoundEndVictory(state: EngineState, s: Settled): ReturnType<typeof evaluateEconomicVictory> {
  const { config } = state
  const econTiles = economicConnectedTiles(s.connectedTiles, config, s.tileFirstOwner)
  const reasonOf = (p: PlayerId): "ScienceVictory" | "EconomicVictory" | null => {
    if (state.techs[p].includes("Medieval")) return "ScienceVictory"
    const lockMet = p === "A" && config.roundEndEconomicLockIn && state.roundEndLockedEconA === true
    if (lockMet || (econTiles[p].length >= config.economicVictoryTiles && s.treasury[p] >= getEconomicVictoryTreasury(config, p, victorySources(state, p)))) {
      return "EconomicVictory"
    }
    return null
  }
  const ra = reasonOf("A")
  const rb = reasonOf("B")
  if (ra === null && rb === null) return { status: "Playing", winner: "NoWinner", victoryReason: "None" }
  if (rb === null) return { status: "Finished", winner: "WinnerA", victoryReason: ra as "ScienceVictory" | "EconomicVictory" }
  if (ra === null) return { status: "Finished", winner: "WinnerB", victoryReason: rb }
  if (config.roundEndSimultaneousDraw) return { status: "Finished", winner: "Draw", victoryReason: "Draw" }
  const scienceForVp = config.roundEndRefundScienceVp
    ? {
        A: s.science.A + (state.techs.A.includes("Medieval") ? getTechCost(config, "Medieval", "A", victorySources(state, "A")) : 0),
        B: s.science.B + (state.techs.B.includes("Medieval") ? getTechCost(config, "Medieval", "B", victorySources(state, "B")) : 0),
      }
    : s.science
  const vp = computeVpBreakdown(s.tiles, s.connectedTiles, s.treasury, state.defeatedEnemyCount, config, {
    science: scienceForVp,
    exploredRuinsCount: s.exploredRuinsCount,
    techs: state.techs,
    ...(config.objectivesEnabled
      ? {
          objectives: computeObjectiveVpByPlayer(s.objectives, {
            tiles: s.tiles,
            connectedTiles: s.connectedTiles,
            defeatedEnemyCount: state.defeatedEnemyCount,
            capitals: state.board.capitals,
          }),
        }
      : {}),
  })
  if (vp.A.total > vp.B.total) return { status: "Finished", winner: "WinnerA", victoryReason: ra }
  if (vp.B.total > vp.A.total) return { status: "Finished", winner: "WinnerB", victoryReason: rb }
  return { status: "Finished", winner: "Draw", victoryReason: "Draw" }
}

/**
 * 試合終了時のお題最終判定（atGameEnd を含めて確定、M15）を行い、確定後のお題で決着する。
 * settled.objectives を判定前のお題として扱う。outcome に関数を渡すと、確定後のお題から決着を求める（ターン上限 VP 用）。
 * 決着しなかった場合は null（判定で積んだイベントは log に残る）。
 */
function finishWithFinalObjectives(
  state: EngineState,
  settled: Settled,
  snapshot: ObjectiveEvaluationSnapshot,
  outcome: VictoryOutcome | ((finalObjectives: EngineState["objectives"]) => VictoryOutcome),
  log: EventLog,
): Resolution | null {
  const finalObjectives = evaluateObjectivesAtTurnEnd(
    settled.objectives,
    snapshot,
    state.turn,
    true,
    log,
    state.config.objectivesEnabled,
  )
  const decided = typeof outcome === "function" ? outcome(finalObjectives) : outcome
  if (decided.status !== "Finished") return null
  return finish(state, { ...settled, objectives: finalObjectives }, decided, log)
}

type TurnEndVictory =
  | { readonly finished: true; readonly resolution: Resolution }
  | { readonly finished: false; readonly nextLockedEconA: boolean | undefined }

/**
 * ⑥ 科学・経済勝利（実験 roundEndVictory ならラウンド末判定と A の経済ロックイン）→ ⑦ ターン上限 VP。
 * 決着しなければ、次の状態に載せる roundEndLockedEconA を返す。
 */
function resolveVictoryAtTurnEnd(
  state: EngineState,
  settled: Settled,
  snapshot: ObjectiveEvaluationSnapshot,
  log: EventLog,
): TurnEndVictory {
  const { config, activePlayer, turn } = state
  const { connectedTiles, treasury, tileFirstOwner } = settled
  let nextLockedEconA: boolean | undefined = state.roundEndLockedEconA
  // ⑥（実験 roundEndVictory: B の手番終了でだけ、科学・経済をまとめて判定する）
  if (config.roundEndVictory) {
    if (activePlayer === "A") {
      if (config.roundEndEconomicLockIn) {
        const econTiles = economicConnectedTiles(connectedTiles, config, tileFirstOwner)
        nextLockedEconA =
          econTiles.A.length >= config.economicVictoryTiles && treasury.A >= getEconomicVictoryTreasury(config, "A", victorySources(state, "A"))
      }
    } else {
      const roundEnd = evaluateRoundEndVictory(state, settled)
      if (roundEnd.status === "Finished") {
        return { finished: true, resolution: finishWithFinalObjectives(state, settled, snapshot, roundEnd, log) as Resolution }
      }
      nextLockedEconA = undefined
    }
  } else {
    const economic = evaluateEconomicVictory(economicConnectedTiles(connectedTiles, config, tileFirstOwner), treasury, config, {
      A: victorySources(state, "A"),
      B: victorySources(state, "B"),
    })
    if (economic.status === "Finished") {
      return { finished: true, resolution: finishWithFinalObjectives(state, settled, snapshot, economic, log) as Resolution }
    }
  }
  // ⑦
  if (activePlayer === "B" && turn >= config.maxTurns) {
    const resolution = finishWithFinalObjectives(
      state,
      settled,
      snapshot,
      (finalObjectives) =>
        evaluateTurnLimitVp(settled.tiles, connectedTiles, treasury, state.defeatedEnemyCount, activePlayer, turn, config, {
          science: settled.science,
          exploredRuinsCount: settled.exploredRuinsCount,
          techs: state.techs,
          ...(config.objectivesEnabled ? { objectives: computeObjectiveVpByPlayer(finalObjectives) } : {}),
        }),
      log,
    )
    if (resolution !== null) return { finished: true, resolution }
  }
  return { finished: false, nextLockedEconA }
}

/**
 * ⑧ 次の勢力の手番開始の技術伝播（formal spreadOf、M4b-03）。Combat の伝播では首都に自動防衛を付与する。
 * イベントは TurnAdvanced の後、同じ log（終了した手番のターン）に積む。
 */
function spreadTechsForNextTurn(
  state: EngineState,
  tiles: TileTable,
  nextPlayer: PlayerId,
  nextTurn: number,
  log: EventLog,
): { readonly tiles: TileTable; readonly techs: EngineState["techs"][PlayerId] } {
  const { config } = state
  let nextTiles = tiles
  let nextTechs = state.techs[nextPlayer]
  if (!config.techEnabled) return { tiles: nextTiles, techs: nextTechs }
  for (const t of SPREADABLE_TECHS) {
    const firstTurn = state.techFirstUnlockedTurn[t]
    if (nextTechs.includes(t) || firstTurn === null || nextTurn < firstTurn + config.techSpreadDelayTurns) continue
    nextTechs = withTech(nextTechs, t)
    let capitalDefenseGranted = false
    if (t === "Combat") {
      const grant = grantCapitalDefenseIfEligible(nextTiles, nextPlayer, state.board.capitals[nextPlayer])
      nextTiles = grant.tiles
      capitalDefenseGranted = grant.granted
    }
    log.push({ kind: "TechSpread", player: nextPlayer, tech: t, firstUnlockedTurn: firstTurn, capitalDefenseGranted })
  }
  return { tiles: nextTiles, techs: nextTechs }
}

/**
 * ⑧ お題の抽選（M15、T3）。次のターンが objectiveDrawTurn で次の勢力が未抽選なら、勢力ごとに独立に候補を抽選して
 * ObjectiveChoice フェーズへ移し、ObjectiveOffered を積む。抽選しなければ PlayerTurn のまま乱数も消費しない。
 */
function maybeOfferTurnObjectives(
  state: EngineState,
  objectives: EngineState["objectives"],
  nextPlayer: PlayerId,
  nextTurn: number,
  log: EventLog,
): {
  readonly phase: EngineState["phase"]
  readonly rngState: number
  readonly pendingObjectiveChoice: PendingObjectiveChoice | null | undefined
  readonly objectives: EngineState["objectives"]
} {
  const { config } = state
  const pendingObjectiveChoice: PendingObjectiveChoice | null | undefined =
    state.objectives !== undefined || config.objectivesEnabled ? null : undefined
  const unchanged = { phase: "PlayerTurn" as const, rngState: state.rngState, pendingObjectiveChoice, objectives }
  if (!config.objectivesEnabled || nextTurn !== config.objectiveDrawTurn) return unchanged
  const ensured = objectives ?? createInitialObjectivesState()
  if (ensured[nextPlayer].drawn) return { ...unchanged, objectives: ensured }
  // M17-D04: 報酬連動が有効なら、それまでに選んだ遺跡報酬から連動お題を求める（無効・連動なしは M15 と同じ抽選）。
  const drawn = config.objectivesByRuinsReward
    ? drawObjectiveCandidatesForRewards(
        getObjectivePool(config),
        config.objectiveCandidateCount,
        state.rngState,
        state.board,
        nextPlayer,
        config,
        linkedObjectiveIdsOf(chosenRuinsRewardsOf(state.chosenRuinsRewards, nextPlayer)),
      )
    : drawObjectiveCandidates(
        getObjectivePool(config),
        config.objectiveCandidateCount,
        state.rngState,
        state.board,
        nextPlayer,
        config,
      )
  log.push({ kind: "ObjectiveOffered", player: nextPlayer, candidates: drawn.candidates })
  return {
    phase: "ObjectiveChoice",
    rngState: drawn.nextRngState,
    pendingObjectiveChoice: { player: nextPlayer, candidates: drawn.candidates },
    objectives: ensured,
  }
}

/**
 * 手番終了の ②〜⑧（①の結果 captured を受け取る）。手番終了と最後の遺跡報酬の選択の両方から呼ぶ。
 * phase は PlayerTurn（交代・または T3 お題抽選時は ObjectiveChoice）か GameOver（決着）に戻り、選択待ちは空になる。
 */
function finalizeEndPlayerTurn(state: EngineState, captured: Captured, log: EventLog): Resolution {
  const { config, activePlayer, turn } = state
  // ②（手番終了で部隊は動かないので、この接続が最終状態の接続と一致する）
  const connectedTiles = supplyOf(state, captured.tiles, captured.units)
  // ③ 首都陥落（決着なら生産・回復しない）
  const deferCapital = config.roundEndCapitalFall && activePlayer === "A"
  const capital = deferCapital ? { status: "Playing" as const } : evaluateCapitalFall(captured.tiles, state.board.capitals)
  if (capital.status === "Finished") {
    return finishWithFinalObjectives(
      state,
      { ...captured, connectedTiles, objectives: state.objectives },
      { tiles: captured.tiles, connectedTiles, defeatedEnemyCount: state.defeatedEnemyCount, capitals: state.board.capitals },
      capital,
      log,
    ) as Resolution
  }
  // ④ 安定生産
  const produced = collectStableProduction(
    captured.tiles,
    connectedTiles,
    activePlayer,
    captured.treasury,
    config,
    log,
    captured.science,
    state.board.capitals[activePlayer],
    hasTech(state, activePlayer, "Domestic"),
    effectsFor(state, activePlayer),
  )
  const science = produced.science ?? captured.science
  // ⑤ 自動回復
  const units = applyAutoHeal(captured.units, connectedTiles, activePlayer, config, log, produced.tiles, effectsFor(state, activePlayer))
  const objectiveSnapshot: ObjectiveEvaluationSnapshot = {
    tiles: produced.tiles,
    connectedTiles,
    defeatedEnemyCount: state.defeatedEnemyCount,
    capitals: state.board.capitals,
  }
  // ⑤.5（M15: 手番終了時のお題達成判定・途中達成型 once を確定）
  const objectivesAfterOnce = evaluateObjectivesAtTurnEnd(
    state.objectives,
    objectiveSnapshot,
    turn,
    false,
    log,
    config.objectivesEnabled,
  )
  const settled: Settled = {
    tiles: produced.tiles,
    treasury: produced.treasury,
    science,
    exploredRuinsCount: captured.exploredRuinsCount,
    units,
    connectedTiles,
    objectives: objectivesAfterOnce,
    ...(captured.tileFirstOwner !== undefined ? { tileFirstOwner: captured.tileFirstOwner } : {}),
  }
  // ⑥ 科学・経済勝利 → ⑦ ターン上限 VP
  const victory = resolveVictoryAtTurnEnd(state, settled, objectiveSnapshot, log)
  if (victory.finished) return victory.resolution
  const { nextLockedEconA } = victory

  // ⑧ 手番交代 → 技術伝播 → お題抽選
  log.push({ kind: "PlayerTurnEnded", player: activePlayer })
  const nextPlayer = otherPlayer(activePlayer)
  const turnAdvances = activePlayer === "B"
  const nextTurn = turnAdvances ? turn + 1 : turn
  log.push({ kind: "TurnAdvanced", nextTurn, nextPlayer })
  // 収穫済みの解除を先に行い、その上に伝播の自動防衛を重ねる（付与した防衛施設を消さない）。
  const spread = spreadTechsForNextTurn(
    state,
    turnAdvances ? resetHarvestedForNewTurn(produced.tiles) : produced.tiles,
    nextPlayer,
    nextTurn,
    log,
  )
  // 次の勢力の行動枠上限は、その時点の所持金から固定する（D-05）。
  const nextSlots = computeActionSlots(produced.treasury[nextPlayer], config)
  const offer = maybeOfferTurnObjectives(state, objectivesAfterOnce, nextPlayer, nextTurn, log)
  const nextBase = { ...state }
  delete (nextBase as { scoutFirstStepUnitId?: UnitId | null }).scoutFirstStepUnitId
  return {
    state: commitState({
      ...nextBase,
      turn: nextTurn,
      activePlayer: nextPlayer,
      phase: offer.phase,
      remainingSlots: nextSlots,
      maxSlotsThisTurn: nextSlots,
      rngState: offer.rngState,
      units: mapUnits(units, (unit) => (unit.owner === nextPlayer ? startUnit(unit, config) : restUnit(unit))),
      tiles: spread.tiles,
      treasury: produced.treasury,
      techs: spread.techs === state.techs[nextPlayer] ? state.techs : { ...state.techs, [nextPlayer]: spread.techs },
      science,
      exploredRuinsCount: captured.exploredRuinsCount,
      connectedTiles,
      pendingRuinsChoices: NO_PENDING,
      ...(offer.objectives !== undefined ? { objectives: offer.objectives } : {}),
      ...(offer.pendingObjectiveChoice !== undefined ? { pendingObjectiveChoice: offer.pendingObjectiveChoice } : {}),
      ...(captured.tileFirstOwner !== undefined ? { tileFirstOwner: captured.tileFirstOwner } : {}),
      ...(nextLockedEconA !== undefined ? { roundEndLockedEconA: nextLockedEconA } : state.roundEndLockedEconA !== undefined ? { roundEndLockedEconA: undefined } : {}),
      nextSeq: log.nextSeq,
    }),
    events: Object.freeze(log.events),
  }
}
