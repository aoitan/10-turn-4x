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
import type { GameEvent } from "./events.ts"
import { getBoardPreset } from "./map-graph.ts"
import type { BoardPreset } from "./map-graph.ts"
import { createInitialFogState } from "./observation.ts"
import { initRngState } from "./rng.ts"
import { DEFAULT_RULE_CONFIG, createRuleConfig } from "./ruleset.ts"
import type { RuleConfig } from "./ruleset.ts"
import { recomputeAllSupply } from "./supply.ts"
import {
  freezeState,
  resolveAdditionalResearch,
  resolveBuildFacility,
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
  RESOURCE_VARIANTS,
  SCOUT_VISION_MODES,
  getEconomicVictoryTreasury,
  getTechCost,
} from "./ruleset.ts"
export type { ResourceVariant, ScoutVisionMode } from "./ruleset.ts"
export type { PendingRuinsChoice, RuinsRewardEffects, RuinsRewardOption } from "./types.ts"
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
  projectEventForViewer,
  projectEventsForPlayer,
  projectObservation,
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
  return freezeState({
    boardId,
    board,
    config: effectiveConfig,
    turn: 1,
    activePlayer: "A",
    phase: "PlayerTurn",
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
    rngState: initRngState(effectiveConfig.rngSeed),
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
  }
}
