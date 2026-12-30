// 公開ファサード（v0.3 逐次ターン）。UI と形式モデルの照合テストは、ここの関数だけで状態を進める。
// 1操作 = formal/f4_domestic_combat.qnt の1ステップ（StepMove / MeleeAttack / BuildFacility / Recruit / EndPlayerTurn）、
// M4b は formal/f5_tech_ranged.qnt の RangedAttack / UnlockTech / AdditionalResearch を加える。
// M5c は formal/f7_ruins_choice.qnt の chooseRuinsReward（遺跡報酬の選択。RuinsRewardChoice フェーズ・行動枠0）を加える。
//
// 結果の方針:
//   - stepUnit / attackUnit / buildFacility / recruitUnit / endPlayerTurn / applyCommand は例外を投げない。規則上の拒否（決着後を含む）は
//     { ok: false, state（入力そのもの）, reason, events: [] } で返す。UI と MBT はこれで分岐する。
//   - 「進行中であるはず」の前提を表明したい呼び出し側は assertPlaying を使う（決着後・手番外は例外）。
//   - 盤面プリセットの不整合など、プログラムの誤りは RangeError を投げる。
import { CIV_ABILITY_BY_ID, validatePlayerAbilities } from "./civ-abilities.ts"
import type { CivAbilityId } from "./civ-abilities.ts"
import { factionSources } from "./effect-sources.ts"
import type { FirstStepScoutSpec, LayeredResolution } from "./effects.ts"
import type { GameEvent } from "./events.ts"
import { DEFAULT_RESOURCE_SLOT_ID, computeDefinitionRevision, resolveDefaultArchetype } from "./extension-types.ts"
import type { CoreIslandManifest, InitialUnitId, ReplayRecord, ScenarioDefinition } from "./extension-types.ts"
import { scenarioRoadThreshold, validateCoreIslandManifest } from "./island-validator.ts"
import { isBoardArchetypeId, withGeneratedBoard } from "./board-generator.ts"
import { buildCustomGraph, buildHexGrid, getBoardPreset } from "./map-graph.ts"
import type { BoardPreset, MapGraph } from "./map-graph.ts"
import { createInitialFogState } from "./observation.ts"
import { createInitialObjectivesState, drawObjectiveCandidates, getObjectivePool } from "./objectives.ts"
import { initRngState } from "./rng.ts"
import { DEFAULT_RULE_CONFIG, createRuleConfig, getEconomicVictoryTreasuryBreakdown } from "./ruleset.ts"
import type { RuleConfig, ScoutVisionMode } from "./ruleset.ts"
import { recomputeAllSupply } from "./supply.ts"
import {
  freezeState,
  resolveAdditionalResearch,
  resolveBuildFacility,
  resolveChooseObjective,
  resolveChooseRuinsReward,
  resolveEndPlayerTurn,
  resolveMeleeAttack,
  resolveRangedAttack,
  resolveRecruitUnit,
  resolveStepMove,
  resolveUnlockTech,
  startUnit,
} from "./resolver.ts"
import type { Resolution } from "./resolver.ts"
import type {
  BoardId,
  CommandRejectionReason,
  FacilityType,
  Phase,
  PlayerId,
  TechId,
  TileId,
  TileState,
  TurnUnit,
  UnitCommand,
  UnitId,
} from "./types.ts"
import { PLAYER_IDS, TECH_IDS, UNIT_IDS, playerOf } from "./types.ts"
import {
  computeActionSlots,
  validateAdditionalResearch,
  validateBuildFacility,
  validateChooseObjective,
  validateChooseRuinsReward,
  validateEndPlayerTurn,
  validateMeleeAttack,
  validateRangedAttack,
  validateRecruitUnit,
  validateStepMove,
  validateUnlockTech,
} from "./validation.ts"
import type { CommandValidation, EngineState } from "./validation.ts"
import { assertNotFinished } from "./victory.ts"

export type { CommandRejection, CommandValidation, EngineState } from "./validation.ts"
export type {
  AiBoardTopology,
  AiCommand,
  AiDecision,
  AiDecisionContext,
  AiOwnUnitDetail,
  AiProfile,
} from "./ai.ts"
export {
  AI_PROFILES,
  createAiBoardTopology,
  decideAiCommand,
  rankAiCandidates,
  scoreRuinsRewardOption,
  tilesAtTopologyDistanceTwo,
} from "./ai.ts"
export {
  CIVILIZATION_IDS,
  CIVILIZATION_SPECS,
  applyCivilizationsToConfig,
  civilizationOfConfig,
  getCivilizationSpec,
} from "./civilizations.ts"
export type {
  AbilityCodexEntry,
  AbilityDropRecord,
  CivAbilityCategory,
  CivAbilityDefinition,
  CivAbilityId,
  CivilizationProgress,
  DropIslandId,
  DropRecordOutcome,
  DropTableEntry,
  DropVictoryReason,
  OwnedAbilityItem,
  PlayerProfile,
  ToggleEquipResult,
} from "./civ-abilities.ts"
export {
  ABILITY_DROP_TABLES,
  CIV_ABILITIES,
  CIV_ABILITY_BY_ID,
  CIV_ABILITY_IDS,
  DEFAULT_CIV_NAME,
  DROP_ISLAND_IDS,
  DROP_VICTORY_REASONS,
  MAX_CIV_NAME_LENGTH,
  MAX_EQUIPPED_ABILITIES,
  MAX_INVENTORY_ABILITIES,
  PROFILE_SCHEMA_VERSION,
  PROFILE_STORAGE_KEY,
  countDiscoveredCodex,
  createEmptyPlayerProfile,
  getCivAbility,
  getDropTable,
  getEquippedAbilityIds,
  getIslandDropBiasSummary,
  isCivAbilityId,
  isDropIslandId,
  isDropVictoryReason,
  parsePlayerProfile,
  recordDropToProfile,
  renameCivilization,
  resolveOverflowDiscardNew,
  resolveOverflowReplaceItem,
  rollAbilityDrop,
  sanitizeCivName,
  serializePlayerProfile,
  toggleEquipAbility,
  validatePlayerAbilities,
} from "./civ-abilities.ts"
export type { CivilizationId, CivilizationSpec } from "./civilizations.ts"
export {
  firstArrivalScienceOf,
  firstArrivalTreasuryOf,
  getEffectiveFacilityCost,
  getEffectiveMeleeAttackPower,
  getEffectiveRecruitCost,
  stableScienceOf,
  stableTreasuryOf,
} from "./economy.ts"
export type { RuinsRewardApplied, RuinsRewardTarget } from "./ruins.ts"
export { CLASSIC_RUINS_OPTION_ID, applyRuinsRewardOption, drawRuinsCandidates, getRuinsRewardPool } from "./ruins.ts"
export {
  DEFAULT_RULE_CONFIG,
  M5A_RULE_CONFIG,
  M8_RULE_CONFIG,
  M9_RULE_CONFIG,
  M10_RULE_CONFIG,
  M15_RULE_CONFIG,
  M16_RULE_CONFIG,
  M17_RULE_CONFIG,
  RESOURCE_VARIANTS,
  SCOUT_VISION_MODES,
  getEconomicVictoryTreasury,
  getTechCost,
} from "./ruleset.ts"
export type { ResourceVariant, ScoutVisionMode } from "./ruleset.ts"
export type {
  ObjectiveCard,
  ObjectiveCondition,
  ObjectiveDefinition,
  ObjectiveEvaluationTiming,
  ObjectiveId,
  ObjectiveProgress,
  PendingObjectiveChoice,
  PendingRuinsChoice,
  PlayerObjectiveState,
  RuinsRewardEffects,
  RuinsRewardOption,
} from "./types.ts"
export {
  DEFAULT_OBJECTIVE_POOL,
  EMPTY_PLAYER_OBJECTIVE_STATE,
  computeObjectiveVpByPlayer,
  createInitialObjectivesState,
  drawObjectiveCandidates,
  evaluateObjectiveCardProgress,
  getObjectivePool,
  isObjectiveConditionSatisfied,
} from "./objectives.ts"
export type {
  AiDecideFn,
  AiMatchOptions,
  AiMatchResult,
  AiRejection,
  AiStepOptions,
  AiStepOutcome,
  AiTurnOptions,
  AiTurnOutcome,
} from "./ai-runner.ts"
export {
  MAX_AI_STEPS_PER_TURN,
  aiTieBreakSaltOf,
  buildAiDecisionContext,
  buildTopology,
  runAiTurn,
  simulateAiMatch,
  stepAiPlayer,
} from "./ai-runner.ts"
export type {
  FogPlayerMemory,
  FogState,
  HiddenEconomy,
  ObservationViewer,
  ObservedEconomy,
  ObservedEconomyView,
  ObservedObjectiveState,
  ObservedTile,
  ObservedUnit,
  PlayerObservation,
  TileSnapshot,
  TileVisibility,
} from "./observation.ts"
export {
  TILE_VISIBILITIES,
  computeUnitSightTiles,
  computeVisibleTiles,
  createInitialFogState,
  isEventObservableBy,
  isFogMaskedView,
  projectEventBatchForViewer,
  projectEventForViewer,
  projectEventsForPlayer,
  projectObservation,
  renumberVisibleSeq,
  snapshotOfTile,
  syncFogState,
} from "./observation.ts"
export {
  canBuildFacility,
  canEnterSea,
  computeActionSlots,
  getAvailableAttacks,
  getAvailableMoves,
  getAvailableRangedTargets,
  getAvailableRecruitTiles,
  hasTech,
  validateAdditionalResearch,
  validateBuildFacility,
  validateChooseObjective,
  validateChooseRuinsReward,
  validateEndPlayerTurn,
  validateMeleeAttack,
  validateRangedAttack,
  validateRecruitUnit,
  validateStepMove,
  validateUnlockTech,
} from "./validation.ts"

export { assertNotFinished, filterEconomicConnectedTiles, isFinished } from "./victory.ts"

/** 1操作の結果。events はこの操作で起きたことだけを持つ。拒否なら state は入力そのもの。 */
export type CommandResult =
  | { readonly ok: true; readonly state: EngineState; readonly events: readonly GameEvent[] }
  | {
      readonly ok: false
      readonly state: EngineState
      readonly reason: CommandRejectionReason
      readonly detail?: string
      readonly events: readonly GameEvent[]
    }

/** フェーズに合わない操作をしたときのエラー（assertPlaying 用）。 */
export class WrongPhaseError extends Error {
  readonly expected: Phase
  readonly actual: Phase

  constructor(expected: Phase, actual: Phase) {
    super(`${expected} フェーズの操作だが、現在は ${actual} フェーズ`)
    this.name = "WrongPhaseError"
    this.expected = expected
    this.actual = actual
  }
}

/** 進行中の手番であることを表明する。決着後は GameFinishedError、それ以外のフェーズは WrongPhaseError。 */
export function assertPlaying(state: EngineState): void {
  assertNotFinished(state)
  if (state.phase !== "PlayerTurn") throw new WrongPhaseError("PlayerTurn", state.phase)
}

const NO_EVENTS: readonly GameEvent[] = Object.freeze([])

function run(state: EngineState, validation: CommandValidation, resolve: () => Resolution): CommandResult {
  if (!validation.ok) {
    return { ok: false, state, reason: validation.reason, detail: validation.detail, events: NO_EVENTS }
  }
  const { state: next, events } = resolve()
  return { ok: true, state: next, events }
}

function assertBoard(board: BoardPreset, config: RuleConfig): void {
  const { graph, capitals, initialUnits } = board
  for (const player of PLAYER_IDS) {
    if (!graph.hasTile(capitals[player])) throw new RangeError(`${player} の首都 ${capitals[player]} が盤面にない`)
  }
  const occupied = new Set<TileId>()
  for (const id of UNIT_IDS) {
    const pos = initialUnits[id]
    // 初期は技術なしなので、海へは seaPassable のときだけ置ける（isPassableFor と同じ判定）。
    if (!graph.isPassableFor(pos, config, false)) throw new RangeError(`${id} の初期位置 ${pos} は進入できないマス`)
    if (occupied.has(pos)) throw new RangeError(`${id} の初期位置 ${pos} が他の部隊と重なる`)
    occupied.add(pos)
  }
}

/**
 * 初期状態（formal initWith）。ターン1・A の手番で、A の部隊だけ手番開始済み。
 * board を渡すとプリセットの代わりに使う（テスト用の盤面。boardId はラベルとして残る）。
 */
export function createInitialState(
  boardId: BoardId,
  config: RuleConfig = DEFAULT_RULE_CONFIG,
  board: BoardPreset = getBoardPreset(boardId),
): EngineState {
  const effectiveConfig =
    config.useBoardDefaultResourceVariants &&
    Object.keys(config.resourceVariants).length === 0 &&
    board.defaultResourceVariants !== undefined
      ? createRuleConfig({ ...config, resourceVariants: board.defaultResourceVariants })
      : config
  assertBoard(board, effectiveConfig)
  const units = Object.fromEntries(
    UNIT_IDS.map((id): [UnitId, TurnUnit] => {
      const pos = board.initialUnits[id]
      const unit: TurnUnit = {
        id,
        owner: playerOf(id),
        pos,
        hp: effectiveConfig.initialHp,
        mp: 0,
        actedThisTurn: false,
        hasMovedThisTurn: false,
        visitedThisTurn: [],
        stationedAtTurnStart: pos,
        newlyRecruited: false,
      }
      return [id, unit.owner === "A" ? startUnit(unit, effectiveConfig) : unit]
    }),
  ) as Record<UnitId, TurnUnit>
  const tiles = Object.fromEntries(
    board.graph.tileIds.map((id): [TileId, TileState] => [
      id,
      {
        id,
        terrain: board.graph.getTerrain(id),
        owner: board.initialOwners.get(id) ?? null,
        traffic: 0,
        hasRoad: false,
        harvestedThisTurn: false,
        feature: board.graph.getLandFeature(id),
        ruinsExplored: false,
        facilities: Object.freeze([]),
      },
    ]),
  )
  const slots = computeActionSlots(effectiveConfig.initialTreasury, effectiveConfig)
  const status = "Playing"
  const tileFirstOwner: Record<TileId, PlayerId> | undefined = effectiveConfig.economicExcludeCapturedTiles
    ? Object.fromEntries([...board.initialOwners.entries()].filter((entry): entry is [TileId, PlayerId] => entry[1] !== null))
    : undefined
  let rngState = initRngState(effectiveConfig.rngSeed)
  let initialPhase: Phase = "PlayerTurn"
  let initialObjectives: EngineState["objectives"] = undefined
  let initialPendingObjectiveChoice: EngineState["pendingObjectiveChoice"] = undefined
  if (effectiveConfig.objectivesEnabled) {
    initialObjectives = createInitialObjectivesState()
    initialPendingObjectiveChoice = null
    if (effectiveConfig.objectiveDrawTurn === 1) {
      const drawn = drawObjectiveCandidates(
        getObjectivePool(effectiveConfig),
        effectiveConfig.objectiveCandidateCount,
        rngState,
        board,
        "A",
        effectiveConfig,
      )
      rngState = drawn.nextRngState
      initialPendingObjectiveChoice = { player: "A", candidates: drawn.candidates }
      initialPhase = "ObjectiveChoice"
    }
  }
  return freezeState({
    boardId,
    board,
    config: effectiveConfig,
    turn: 1,
    activePlayer: "A",
    phase: initialPhase,
    remainingSlots: slots,
    maxSlotsThisTurn: slots,
    status,
    winner: "NoWinner",
    victoryReason: "None",
    units,
    tiles,
    treasury: { A: effectiveConfig.initialTreasury, B: effectiveConfig.initialTreasury },
    science: { A: effectiveConfig.initialScience, B: effectiveConfig.initialScience },
    exploredRuinsCount: { A: 0, B: 0 },
    nextUnitSeq: { A: 2, B: 2 },
    rngState,
    connectedTiles: recomputeAllSupply(board.graph, tiles, units, board.capitals),
    defeatedEnemyCount: { A: 0, B: 0 },
    vpBreakdown: null,
    techs: {
      A: Object.freeze(TECH_IDS.filter((t) => effectiveConfig.playerInitialTechs.A.includes(t))),
      B: Object.freeze(TECH_IDS.filter((t) => effectiveConfig.playerInitialTechs.B.includes(t))),
    },
    techFirstUnlockedTurn: Object.fromEntries(TECH_IDS.map((t) => [t, null])) as Record<TechId, number | null>,
    nextSeq: 0,
    fog: createInitialFogState(board, tiles, units, status, effectiveConfig),
    pendingRuinsChoices: Object.freeze([]),
    ...(initialObjectives !== undefined ? { objectives: initialObjectives } : {}),
    ...(initialPendingObjectiveChoice !== undefined ? { pendingObjectiveChoice: initialPendingObjectiveChoice } : {}),
    ...(tileFirstOwner !== undefined ? { tileFirstOwner } : {}),
  })
}

/** 1歩の移動。 */
export function stepUnit(state: EngineState, unitId: UnitId, toTile: TileId): CommandResult {
  return run(state, validateStepMove(state, unitId, toTile), () => resolveStepMove(state, unitId, toTile))
}

/** 隣接マスの敵への近接攻撃。 */
export function attackUnit(state: EngineState, unitId: UnitId, targetTile: TileId): CommandResult {
  return run(state, validateMeleeAttack(state, unitId, targetTile), () => resolveMeleeAttack(state, unitId, targetTile))
}

/** 施設の建設（D-08 / M4a-04）。 */
export function buildFacility(state: EngineState, unitId: UnitId, facility: FacilityType): CommandResult {
  return run(state, validateBuildFacility(state, unitId, facility), () => resolveBuildFacility(state, unitId, facility))
}

/** 徴兵（D-09 / M4a-05）。候補がなければ不発。targetTile を省略すると首都優先・最小 ID のマスに出す。 */
export function recruitUnit(state: EngineState, targetTile?: TileId): CommandResult {
  return run(state, validateRecruitUnit(state, targetTile), () => resolveRecruitUnit(state, targetTile))
}

/** 手番終了。M3-05 の①〜⑧（領有確定・先着・補給・首都陥落・生産・回復・経済勝利・VP 決着・交代）。 */
export function endPlayerTurn(state: EngineState): CommandResult {
  return run(state, validateEndPlayerTurn(state), () => resolveEndPlayerTurn(state))
}

/** 距離2の敵への長距離攻撃（M4b-05）。 */
export function rangedAttackUnit(state: EngineState, unitId: UnitId, targetTile: TileId): CommandResult {
  return run(state, validateRangedAttack(state, unitId, targetTile), () => resolveRangedAttack(state, unitId, targetTile))
}

/** 技術の解禁（M4b-01。行動枠0、中世は即時の科学勝利）。 */
export function unlockTech(state: EngineState, tech: TechId): CommandResult {
  return run(state, validateUnlockTech(state, tech), () => resolveUnlockTech(state, tech))
}

/** 追加研究（M4b-04）。 */
export function additionalResearch(state: EngineState): CommandResult {
  return run(state, validateAdditionalResearch(state), () => resolveAdditionalResearch(state))
}

/** 遺跡報酬の選択（M5c-01、formal chooseRuinsReward。行動枠0）。キュー先頭の遺跡の候補 choiceIndex を確定する。 */
export function chooseRuinsReward(state: EngineState, choiceIndex: number): CommandResult {
  return run(state, validateChooseRuinsReward(state, choiceIndex), () => resolveChooseRuinsReward(state, choiceIndex))
}

/** お題の選択（M15。行動枠0）。T3 手番開始時の候補 choiceIndex を選び、残りの1枚を本人のみに見せて捨てる。 */
export function chooseObjective(state: EngineState, choiceIndex: number): CommandResult {
  return run(state, validateChooseObjective(state, choiceIndex), () => resolveChooseObjective(state, choiceIndex))
}

/** UnitCommand を各操作に振り分ける。 */
export function applyCommand(state: EngineState, command: UnitCommand): CommandResult {
  switch (command.kind) {
    case "StepMove":
      return stepUnit(state, command.unitId, command.toTile)
    case "MeleeAttack":
      return attackUnit(state, command.unitId, command.targetTile)
    case "BuildFacility":
      return buildFacility(state, command.unitId, command.facility)
    case "Recruit":
      return recruitUnit(state, command.targetTile)
    case "RangedAttack":
      return rangedAttackUnit(state, command.unitId, command.targetTile)
    case "UnlockTech":
      return unlockTech(state, command.tech)
    case "AdditionalResearch":
      return additionalResearch(state)
    case "ChooseRuinsReward":
      return chooseRuinsReward(state, command.choiceIndex)
    case "ChooseObjective":
      return chooseObjective(state, command.choiceIndex)
  }
}

// ---- M14: 島（CoreIslandManifest）からの初期状態・経済勝利閾値・リプレイ ----

/** 島の対局開始オプション。civA / civB は ruleset.civilizations のキー。rngSeed 省略時は baseConfig.rngSeed。 */
export interface IslandStartOptions {
  readonly civA: string
  readonly civB: string
  /** M16（Issue #5）: 勢力ごとの装備文明能力 ID（最大3・重複不可）。 */
  readonly abilitiesA?: readonly CivAbilityId[]
  readonly abilitiesB?: readonly CivAbilityId[]
  readonly rngSeed?: number
}

const ISLAND_DEFAULT_BOARD_LABEL: BoardId = "grid6x6_hex"

function buildScenarioGraph(scenario: ScenarioDefinition): MapGraph {
  const g = scenario.graph
  if (g.kind === "hex") {
    return buildHexGrid({
      rows: g.rows,
      cols: g.cols,
      offset: g.offset,
      terrain: g.terrain,
      ...(g.landFeatures !== undefined ? { landFeatures: g.landFeatures } : {}),
    })
  }
  const edges: (readonly [TileId, TileId])[] = []
  for (const [key, neighbors] of Object.entries(g.adjacency)) {
    const a = Number(key)
    for (const b of neighbors) if (a < b) edges.push([a, b])
  }
  return buildCustomGraph({
    terrain: g.terrain,
    edges,
    ...(g.landFeatures !== undefined ? { landFeatures: g.landFeatures } : {}),
    ...(g.layout !== undefined ? { layout: g.layout } : {}),
  })
}

function buildScenarioBoard(scenario: ScenarioDefinition, boardId: BoardId): BoardPreset {
  const graph = buildScenarioGraph(scenario)
  const owners = new Map<TileId, PlayerId>()
  for (const player of PLAYER_IDS) for (const t of scenario.initialOwners?.[player] ?? []) owners.set(t, player)
  const initialOwners = new Map<TileId, PlayerId | null>(graph.tileIds.map((t) => [t, owners.get(t) ?? null]))
  const initialUnits: Record<UnitId, TileId> = {}
  for (const id of UNIT_IDS) {
    const pos = scenario.initialUnits[id as InitialUnitId]
    if (pos === undefined) throw new RangeError(`Scenario ${scenario.id} に初期部隊 ${id} の位置がない`)
    initialUnits[id] = pos
  }
  return { boardId, label: scenario.id, graph, capitals: scenario.capitals, initialOwners, initialUnits, mirrorMap: null }
}

/**
 * 島マニフェストから初期状態を作る（M14-WP1）。マニフェストを検証し、Ruleset の既定アーキタイプ・技術メタデータ・
 * 文明の InitialTech を RuleConfig へ写して createInitialState を通したうえで、初期道路・資源スロット・アーキタイプ・
 * 空の紋章・島メタデータを載せ、補給と霧を再計算する。InitialTech は techFirstUnlockedTurn = null（伝播させない）。
 * 文明のその他の効果は civilizationIds 経由で効果解決時に参照する（config へは写さない）。
 */
export function createInitialStateFromIsland(manifest: CoreIslandManifest, options: IslandStartOptions): EngineState {
  validateCoreIslandManifest(manifest)
  const { ruleset, scenario } = manifest
  const civA = ruleset.civilizations[options.civA]
  const civB = ruleset.civilizations[options.civB]
  if (civA === undefined) throw new RangeError(`未知の文明 ID（A）: ${options.civA}`)
  if (civB === undefined) throw new RangeError(`未知の文明 ID（B）: ${options.civB}`)
  const abilitiesA = validatePlayerAbilities(options.abilitiesA ?? [])
  const abilitiesB = validatePlayerAbilities(options.abilitiesB ?? [])
  const abilityEffectsA = abilitiesA.flatMap((id) => CIV_ABILITY_BY_ID[id].effects)
  const abilityEffectsB = abilitiesB.flatMap((id) => CIV_ABILITY_BY_ID[id].effects)
  const combinedEffectsA = [...civA.effects, ...abilityEffectsA]
  const combinedEffectsB = [...civB.effects, ...abilityEffectsB]
  const initialTechsOf = (effects: typeof civA.effects): TechId[] =>
    TECH_IDS.filter((t) => effects.some((e) => e.kind === "InitialTech" && e.tech === t))
  // FirstStepScout は偵察視界モード（RuleConfig.playerScoutVisionMode）へ写す。視界計算はこのモードだけを参照する。
  const scoutModeOf = (effects: typeof civA.effects, fallback: ScoutVisionMode): ScoutVisionMode =>
    effects.find((e): e is FirstStepScoutSpec => e.kind === "FirstStepScout")?.mode ?? fallback
  const archetype = resolveDefaultArchetype(ruleset)
  const base = ruleset.baseConfig
  const config = createRuleConfig({
    ...base,
    // 旧版定義（キー自体が無い）は createRuleConfig の現行既定値 true に化けさせず false（連動なし）として再生する。
    ...(Object.hasOwn(base, "objectivesByRuinsReward") && base.objectivesByRuinsReward !== undefined ? {} : { objectivesByRuinsReward: false }),
    initialHp: archetype.maxHp,
    attackPower: archetype.attackPower,
    moveLimit: archetype.moveLimit,
    rangedAttackPower: archetype.rangedAttackPower,
    rangedCounterPower: archetype.rangedCounterPower,
    recruitCost: archetype.recruitCost,
    combatTechCost: ruleset.techOverrides.costs.Combat,
    navigationTechCost: ruleset.techOverrides.costs.Navigation,
    domesticTechCost: ruleset.techOverrides.costs.Domestic,
    medievalTechCost: ruleset.techOverrides.costs.Medieval,
    medievalRequiredTechs: ruleset.techOverrides.medievalRequiredTechs,
    techSpreadDelayTurns: ruleset.techOverrides.spreadDelayTurns,
    playerInitialTechs: {
      A: TECH_IDS.filter((t) => base.playerInitialTechs.A.includes(t) || initialTechsOf(combinedEffectsA).includes(t)),
      B: TECH_IDS.filter((t) => base.playerInitialTechs.B.includes(t) || initialTechsOf(combinedEffectsB).includes(t)),
    },
    playerScoutVisionMode: {
      A: scoutModeOf(combinedEffectsA, base.playerScoutVisionMode.A),
      B: scoutModeOf(combinedEffectsB, base.playerScoutVisionMode.B),
    },
    rngSeed: options.rngSeed ?? base.rngSeed,
  })
  const board = buildScenarioBoard(scenario, scenario.boardLabel ?? ISLAND_DEFAULT_BOARD_LABEL)
  const initial = createInitialState(board.boardId, config, board)

  const roads = new Map(scenario.initialRoads.map((r) => [r.tileId, r.traffic]))
  // M14-A1-M2: 初期道路の開通は、移動時と同じ実効道路閾値で判定する（検証済みなので常に true だが、不整合を構造的に作らない）。
  const roadOpen = (t: TileId, traffic: number): boolean => traffic >= scenarioRoadThreshold(scenario, ruleset, config, t)
  const tiles = Object.fromEntries(
    Object.values(initial.tiles).map((tile): [TileId, TileState] => {
      const resourceSlotId =
        tile.terrain === "Land" && tile.feature === "Resource" ? (scenario.resourceSlots[tile.id] ?? DEFAULT_RESOURCE_SLOT_ID) : null
      const traffic = roads.get(tile.id)
      return [tile.id, { ...tile, resourceSlotId, ...(traffic !== undefined ? { hasRoad: roadOpen(tile.id, traffic), traffic } : {}) }]
    }),
  ) as Record<TileId, TileState>
  const units = Object.fromEntries(
    Object.values(initial.units).map((u): [UnitId, TurnUnit] => [u.id, { ...u, archetypeId: archetype.id }]),
  ) as Record<UnitId, TurnUnit>
  return freezeState({
    ...initial,
    tiles,
    units,
    connectedTiles: recomputeAllSupply(board.graph, tiles, units, board.capitals),
    fog: createInitialFogState(board, tiles, units, initial.status, config),
    factionEmblems: { A: [], B: [] },
    rulesetDef: ruleset,
    islandId: manifest.islandId,
    scenarioId: scenario.id,
    civilizationIds: { A: civA.id, B: civB.id },
    ...(abilitiesA.length > 0 || abilitiesB.length > 0 ? { playerAbilities: { A: abilitiesA, B: abilitiesB } } : {}),
  })
}

/**
 * 勢力の経済勝利に必要な資金（VictoryThresholdMod の内訳つき、L4 >= 0）。
 * 手番末の判定（resolver）と同じ発生元（旧 RuleConfig の勢力別割引＋文明・紋章）を使う。
 */
export function resolveEconomicVictoryTreasuryFor(state: EngineState, player: PlayerId): LayeredResolution {
  return getEconomicVictoryTreasuryBreakdown(state.config, player, factionSources(state, player))
}

export interface ReplayResult {
  /** 最終状態（commands をすべて適用した後）。 */
  readonly state: EngineState
  /** 初期状態を含む状態列（長さ commands.length + 1）。 */
  readonly states: readonly EngineState[]
}

/**
 * ReplayRecord を再生する（B-03）。islandId から手元の島を引き、ID と改訂ハッシュ（内容から再計算）を照合し、
 * record.rngSeed を baseConfig.rngSeed より優先して初期化したうえで、EndPlayerTurn を含むコマンド列を順に適用する。
 * 不一致・拒否されるコマンドは RangeError。接頭辞だけを渡せば途中状態を再構成できる。
 */
export function replayRecord(record: ReplayRecord, resolveIsland: (islandId: string) => CoreIslandManifest): ReplayResult {
  if (record.schemaVersion !== 1) throw new RangeError(`未対応の ReplayRecord.schemaVersion: ${String(record.schemaVersion)}`)
  const baseManifest = resolveIsland(record.islandId)
  if (baseManifest.islandId !== record.islandId) throw new RangeError(`islandId 不一致: ${record.islandId} / ${baseManifest.islandId}`)
  // Issue #12: 生成盤面の対局は、(islandId, archetypeId, seed) から同じ Scenario を作り直す（以下の ID・改訂ハッシュ照合はそのまま）。
  const generated = record.generatedBoard
  if (generated !== undefined && !isBoardArchetypeId(generated.archetypeId)) {
    throw new RangeError(`未知の島の型: ${String(generated.archetypeId)}`)
  }
  const manifest = generated === undefined ? baseManifest : withGeneratedBoard(baseManifest, generated)
  const { ruleset, scenario } = manifest
  if (ruleset.id !== record.rulesetId) throw new RangeError(`rulesetId 不一致: ${record.rulesetId} / ${ruleset.id}`)
  if (scenario.id !== record.scenarioId) throw new RangeError(`scenarioId 不一致: ${record.scenarioId} / ${scenario.id}`)
  const rulesetRevision = computeDefinitionRevision(ruleset)
  if (rulesetRevision !== record.rulesetRevision) {
    throw new RangeError(`rulesetRevision 不一致: ${record.rulesetRevision} / ${rulesetRevision}`)
  }
  const scenarioRevision = computeDefinitionRevision(scenario)
  if (scenarioRevision !== record.scenarioRevision) {
    throw new RangeError(`scenarioRevision 不一致: ${record.scenarioRevision} / ${scenarioRevision}`)
  }
  let state = createInitialStateFromIsland(manifest, {
    civA: record.civA,
    civB: record.civB,
    ...(record.abilitiesA !== undefined && record.abilitiesA.length > 0 ? { abilitiesA: record.abilitiesA } : {}),
    ...(record.abilitiesB !== undefined && record.abilitiesB.length > 0 ? { abilitiesB: record.abilitiesB } : {}),
    rngSeed: record.rngSeed,
  })
  const states: EngineState[] = [state]
  record.commands.forEach((command, i) => {
    const r = command.kind === "EndPlayerTurn" ? endPlayerTurn(state) : applyCommand(state, command)
    if (!r.ok) throw new RangeError(`リプレイ ${i} 手目 ${command.kind} が拒否された: ${r.reason}${r.detail !== undefined ? `（${r.detail}）` : ""}`)
    state = r.state
    states.push(state)
  })
  return { state, states: Object.freeze(states) }
}
