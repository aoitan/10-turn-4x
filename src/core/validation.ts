// 逐次ターンの行動の検証（v0.3）。formal/f1_turn_movement.qnt の canCommand / canStepMove / canMeleeAttack に、
// 拒否の理由を加えたもの。状態は読むだけで書き換えない。
import { getEffectiveFacilityCost, getEffectiveRecruitCost } from "./economy.ts"
import { factionSources, isTileSpecPassable } from "./effect-sources.ts"
import type { CivAbilityId } from "./civ-abilities.ts"
import type { FactionEmblem } from "./effects.ts"
import type { RulesetDefinition } from "./extension-types.ts"
import type { BoardPreset } from "./map-graph.ts"
import type { FogState } from "./observation.ts"
import { getTechCost } from "./ruleset.ts"
import type { RuleConfig } from "./ruleset.ts"
import type {
  BoardId,
  ChosenRuinsReward,
  CommandRejectionReason,
  FacilityType,
  GameStatus,
  PendingObjectiveChoice,
  PendingRuinsChoice,
  Phase,
  PlayerId,
  PlayerObjectiveState,
  TechId,
  TileId,
  TileState,
  TurnUnit,
  UnitId,
  VictoryReason,
  VpBreakdown,
  Winner,
} from "./types.ts"
import { SPREADABLE_TECHS } from "./types.ts"
import { isFinished } from "./victory.ts"

/** エンジンが扱う状態（formal の状態変数に、盤面・設定・イベント通し番号を加えたもの）。凍結して扱う。 */
export interface EngineState {
  readonly boardId: BoardId
  /** 規則が参照する盤面（隣接グラフ・首都・初期配置）。ゲーム中は変わらない。 */
  readonly board: BoardPreset
  readonly config: RuleConfig
  readonly turn: number
  readonly activePlayer: PlayerId
  readonly phase: Phase
  readonly remainingSlots: number
  /** この手番の行動枠の上限。手番交代時に、次の勢力のその時点の資金から固定する（D-05）。手番中は変えない。 */
  readonly maxSlotsThisTurn: number
  readonly status: GameStatus
  readonly winner: Winner
  readonly victoryReason: VictoryReason
  /** 部隊の表。徴兵で A2・B2… が増える（動的ユニット）。反復は sortedUnitIds で行う。 */
  readonly units: Readonly<Record<UnitId, TurnUnit>>
  readonly tiles: Readonly<Record<TileId, TileState>>
  /** 国庫（M3-03、2倍整数スケール）。 */
  readonly treasury: Readonly<Record<PlayerId, number>>
  /** 科学（M4a-07）。 */
  readonly science: Readonly<Record<PlayerId, number>>
  /** 勢力が探索した遺跡の数（M4a-07）。 */
  readonly exploredRuinsCount: Readonly<Record<PlayerId, number>>
  /** 次に徴兵する部隊の添字（初期 2。A2, A3, …）。 */
  readonly nextUnitSeq: Readonly<Record<PlayerId, number>>
  /** 決定論 PRNG の状態（近接攻撃・追加研究ごとに1回進める。長距離攻撃は進めない）。 */
  readonly rngState: number
  /** 補給接続した自領マス（昇順、M3-04）。初期状態と毎操作の後に再計算する。 */
  readonly connectedTiles: Readonly<Record<PlayerId, readonly TileId[]>>
  /** 勢力が撃破した敵部隊の数（先制撃破・反撃撃破の両方、M3-03）。 */
  readonly defeatedEnemyCount: Readonly<Record<PlayerId, number>>
  /** 決着時の VP 内訳。進行中は null。決着の理由によらず、決着した時点の値を必ず持ち、GameEnded と一致する。 */
  readonly vpBreakdown: Readonly<Record<PlayerId, VpBreakdown>> | null
  /** 勢力ごとの取得技術（M4b-01。TECH_IDS の順・重複なし）。 */
  readonly techs: Readonly<Record<PlayerId, readonly TechId[]>>
  /** 技術ごとの世界初解禁ターン（M4b-03）。未解禁は null。 */
  readonly techFirstUnlockedTurn: Readonly<Record<TechId, number | null>>
  /** 次に発行するイベントの seq。 */
  readonly nextSeq: number
  /** 勢力ごとの霧の記憶（M5a-02。探索済みマスと再暗転スナップショット）。毎操作の後に syncFogState で同期する。 */
  readonly fog: FogState
  /** 選択待ちの遺跡（M5c-01。部隊 ID の標準順のキュー）。RuinsRewardChoice のときだけ空でない。 */
  readonly pendingRuinsChoices: readonly PendingRuinsChoice[]
  /** 実験用: A 手番末に経済勝利条件を満たした事実のロックイン（roundEndEconomicLockIn 時のみ設定）。 */
  readonly roundEndLockedEconA?: boolean
  /** 実験用: 各マスの初回領有勢力（economicExcludeCapturedTiles 時のみ設定）。 */
  readonly tileFirstOwner?: Readonly<Record<TileId, PlayerId>>
  /** M10: first_step_once 有効時、この手番で最初に1歩移動した部隊ID。手番交代時にリセット。 */
  readonly scoutFirstStepUnitId?: UnitId | null
  // ---- M14（島の状態だけが持つ。従来の状態・MBT 射影は省略のまま互換） ----
  /** 勢力ごとの永続紋章（上限 MAX_FACTION_EMBLEMS）。 */
  readonly factionEmblems?: Readonly<Record<PlayerId, readonly FactionEmblem[]>>
  /** 効果解決に使う Ruleset。省略時は config から互換 Ruleset を作る（buildRulesetFromRuleConfig）。 */
  readonly rulesetDef?: RulesetDefinition
  readonly islandId?: string
  readonly scenarioId?: string
  /** 勢力ごとの文明 ID（rulesetDef.civilizations のキー）。 */
  readonly civilizationIds?: Readonly<Record<PlayerId, string>>
  /** M16（Issue #5）: 勢力ごとの装備文明能力 ID（最大3）。両者空なら省略。 */
  readonly playerAbilities?: Readonly<Record<PlayerId, readonly CivAbilityId[]>>
  // ---- M15（お題システム。objectivesEnabled=false の旧プリセット互換では省略） ----
  /** 勢力ごとのお題状態（選んだお題・捨てたお題・達成状態）。 */
  readonly objectives?: Readonly<Record<PlayerId, PlayerObjectiveState>>
  /** T3 手番開始時のお題選択待ち（ObjectiveChoice フェーズのときだけ非 null）。 */
  readonly pendingObjectiveChoice?: PendingObjectiveChoice | null
  /**
   * M17-D04（Issue #18）: 勢力ごとの選択済み遺跡報酬（選んだ順）。objectivesByRuinsReward=true のときだけ記録する。
   * 省略（旧リプレイ・旧プリセット）は両勢力とも空配列として扱う。観測射影には載せない（本人以外・決着後も非公開）。
   */
  readonly chosenRuinsRewards?: Readonly<Record<PlayerId, readonly ChosenRuinsReward[]>>
}

export interface CommandRejection {
  readonly ok: false
  readonly reason: CommandRejectionReason
  /** 開発者向けの事実の補足。画面の文言は reason から組み立てる。 */
  readonly detail?: string
}
export type CommandValidation = { readonly ok: true } | CommandRejection

const ACCEPTED: CommandValidation = Object.freeze({ ok: true })
const reject = (reason: CommandRejectionReason, detail: string): CommandRejection => ({ ok: false, reason, detail })

/** 手番開始時の所持資金から行動枠を算出する（D-05 / M4a-06）。 */
export function computeActionSlots(
  treasury: number,
  config: Pick<RuleConfig, "slotsPerTurn" | "treasurySlotThresholds">,
): number {
  return config.slotsPerTurn + config.treasurySlotThresholds.filter((t) => treasury >= t).length
}

export function isAlive(unit: TurnUnit): boolean {
  return unit.hp > 0
}

/** そのマスにいる生存部隊。いなければ undefined。 */
export function unitAt(state: EngineState, tile: TileId): TurnUnit | undefined {
  return Object.values(state.units).find((unit) => isAlive(unit) && unit.pos === tile)
}

/** 勢力がその技術を取得済みか。 */
export function hasTech(state: EngineState, player: PlayerId, tech: TechId): boolean {
  return state.techs[player].includes(tech)
}

/** 勢力が海へ進入できるか（航海技術、または確認用トグル seaPassable。トグルは技術を足さない、M4b-07）。 */
export function canEnterSea(state: EngineState, player: PlayerId): boolean {
  return state.config.seaPassable || hasTech(state, player, "Navigation")
}

/**
 * 部隊の勢力がそのマスへ進入できるか（陸、または航海技術のある勢力の海）。M14-A1-M4: 島の状態では、そのマスの特徴・資源スロットの
 * タイル種が passable: false なら陸でも進入できない（isTileSpecPassable。従来の状態は常に通行可）。
 */
export function canEnterTile(state: EngineState, unit: TurnUnit, tile: TileId): boolean {
  if (!state.board.graph.isPassableFor(tile, state.config, hasTech(state, unit.owner, "Navigation"))) return false
  const t = state.tiles[tile]
  return t === undefined || isTileSpecPassable(t, state)
}

function playingRejection(state: EngineState): CommandRejection | null {
  if (isFinished(state)) return reject("GameFinished", `決着済み（${state.winner}）`)
  if (state.phase !== "PlayerTurn") return reject("WrongPhase", `現在は ${state.phase}`)
  return null
}

/**
 * 部隊に指示できるか（canCommand）。手番の勢力の生存部隊で、移動力が残り、
 * 初めて行動するなら行動枠が残っている（V3-04・V3-Q1）。
 */
function commandRejection(state: EngineState, unitId: UnitId): CommandRejection | null {
  const playing = playingRejection(state)
  if (playing !== null) return playing
  const unit = Object.hasOwn(state.units, unitId) ? state.units[unitId] : undefined
  if (unit === undefined) return reject("NotOwnUnit", `部隊 ${unitId} は存在しない`)
  if (unit.owner !== state.activePlayer) return reject("NotOwnUnit", `${unitId} は ${state.activePlayer} の部隊ではない`)
  if (!isAlive(unit)) return reject("UnitDefeated", `${unitId} は消滅している`)
  if (unit.newlyRecruited) return reject("NewlyRecruited", `${unitId} は徴兵した手番なので行動できない`)
  if (!unit.actedThisTurn && state.remainingSlots < 1) return reject("NoActionSlot", "行動枠が残っていない")
  if (unit.mp < 1) {
    // 攻撃すると移動力は0になる。歩いた歩数（訪問マス数 - 1）が移動力の上限に満たなければ攻撃で使い切った。
    // 撃破して進入した場合も訪問に数えるため、1歩後に撃破した場合は NoMovementPoints になる。
    const stepped = unit.visitedThisTurn.length - 1
    return stepped < state.config.moveLimit
      ? reject("AlreadyAttacked", `${unitId} はこの手番に攻撃済み`)
      : reject("NoMovementPoints", `${unitId} の移動力が残っていない`)
  }
  return null
}

/**
 * 歩く前の部隊だけができる行動（建設・長距離攻撃）の共通の前提（formal isReady）。手番の勢力の生存部隊で、徴兵した手番でなく、
 * 行動枠が残り、未行動・未移動・移動力満タン。歩いた後・行動済みは movedReason で拒否する。
 */
function readyActorRejection(
  state: EngineState,
  unitId: UnitId,
  movedReason: "MovedBeforeBuild" | "MovedBeforeRangedAttack",
): CommandRejection | null {
  const playing = playingRejection(state)
  if (playing !== null) return playing
  const unit = Object.hasOwn(state.units, unitId) ? state.units[unitId] : undefined
  if (unit === undefined) return reject("NotOwnUnit", `部隊 ${unitId} は存在しない`)
  if (unit.owner !== state.activePlayer) return reject("NotOwnUnit", `${unitId} は ${state.activePlayer} の部隊ではない`)
  if (!isAlive(unit)) return reject("UnitDefeated", `${unitId} は消滅している`)
  if (unit.newlyRecruited) return reject("NewlyRecruited", `${unitId} は徴兵した手番なので行動できない`)
  if (!unit.actedThisTurn && state.remainingSlots < 1) return reject("NoActionSlot", "行動枠が残っていない")
  if (unit.actedThisTurn || unit.hasMovedThisTurn || unit.mp < state.config.moveLimit) {
    return reject(movedReason, `${unitId} はこの手番に行動済み`)
  }
  return null
}

/** 1歩の移動（canStepMove）。隣接する通行可能・非占有で、この手番に訪問していないマス（V3-Q3）。 */
export function validateStepMove(state: EngineState, unitId: UnitId, toTile: TileId): CommandValidation {
  const commandIssue = commandRejection(state, unitId)
  if (commandIssue !== null) return commandIssue
  const { graph } = state.board
  const unit = state.units[unitId]
  if (!graph.hasTile(toTile)) return reject("InvalidTileId", `マス ${toTile} は盤面にない`)
  if (!graph.isAdjacent(unit.pos, toTile)) return reject("NotAdjacent", `${unit.pos} と ${toTile} は隣接しない`)
  if (!canEnterTile(state, unit, toTile)) return reject("ImpassableTerrain", `マス ${toTile} は通行できない`)
  const occupant = unitAt(state, toTile)
  if (occupant !== undefined) {
    return occupant.owner === unit.owner
      ? reject("FriendlyOccupied", `マス ${toTile} に味方 ${occupant.id} がいる`)
      : reject("EnemyOccupied", `マス ${toTile} に敵 ${occupant.id} がいる`)
  }
  if (unit.visitedThisTurn.includes(toTile)) return reject("RevisitInSameTurn", `マス ${toTile} はこの手番に訪問済み`)
  return ACCEPTED
}

/**
 * 近接攻撃（canMeleeAttack）。隣接マスに敵の生存部隊がいて、撃破時に進入できるマス（海なら航海技術、M4b-07①）。
 * 進入の判定は敵の確認の後に行い、空の海・山は従来どおり NoEnemyAtTarget にする。
 */
export function validateMeleeAttack(state: EngineState, unitId: UnitId, targetTile: TileId): CommandValidation {
  const commandIssue = commandRejection(state, unitId)
  if (commandIssue !== null) return commandIssue
  const { graph } = state.board
  const unit = state.units[unitId]
  if (!graph.hasTile(targetTile)) return reject("InvalidTileId", `マス ${targetTile} は盤面にない`)
  if (!graph.isAdjacent(unit.pos, targetTile)) return reject("NotAdjacent", `${unit.pos} と ${targetTile} は隣接しない`)
  const occupant = unitAt(state, targetTile)
  if (occupant === undefined) return reject("NoEnemyAtTarget", `マス ${targetTile} に敵がいない`)
  if (occupant.owner === unit.owner) return reject("FriendlyOccupied", `マス ${targetTile} は味方 ${occupant.id}`)
  if (!canEnterTile(state, unit, targetTile)) return reject("ImpassableTerrain", `マス ${targetTile} へ進入できない`)
  return ACCEPTED
}

/**
 * 長距離攻撃（M4b-05、formal rangedFlags）。歩く前の部隊が、戦闘技術（rangedRequiresCombatTech）のもとで、
 * グラフ距離ちょうど2（山越し・海越し可）の敵の生存部隊を撃つ。進入しないので、海の敵も航海技術なしで撃てる。
 */
export function validateRangedAttack(state: EngineState, unitId: UnitId, targetTile: TileId): CommandValidation {
  const actorIssue = readyActorRejection(state, unitId, "MovedBeforeRangedAttack")
  if (actorIssue !== null) return actorIssue
  const unit = state.units[unitId]
  if (state.config.rangedRequiresCombatTech && !hasTech(state, unit.owner, "Combat")) {
    return reject("RangedTechRequired", `${unit.owner} は戦闘技術を解禁していない`)
  }
  const { graph } = state.board
  if (!graph.hasTile(targetTile)) return reject("InvalidTileId", `マス ${targetTile} は盤面にない`)
  if (!graph.isDistanceTwo(unit.pos, targetTile)) return reject("NotInRangedRange", `${unit.pos} と ${targetTile} は距離2でない`)
  const occupant = unitAt(state, targetTile)
  if (occupant === undefined) return reject("NoEnemyAtTarget", `マス ${targetTile} に敵がいない`)
  if (occupant.owner === unit.owner) return reject("FriendlyOccupied", `マス ${targetTile} は味方 ${occupant.id}`)
  return ACCEPTED
}

/**
 * 技術の解禁（M4b-01・M4b-02、formal unlockFlags）。行動枠は使わない。中世は先行3系統の取得数が medievalRequiredTechs 以上。
 */
export function validateUnlockTech(state: EngineState, tech: TechId): CommandValidation {
  const playing = playingRejection(state)
  if (playing !== null) return playing
  if (!state.config.techEnabled) return reject("TechDisabled", "技術が無効なルール設定")
  const p = state.activePlayer
  if (hasTech(state, p, tech)) return reject("TechAlreadyUnlocked", `${p} は ${tech} を解禁済み`)
  if (tech === "Medieval") {
    const owned = SPREADABLE_TECHS.filter((t) => hasTech(state, p, t)).length
    if (owned < state.config.medievalRequiredTechs) {
      return reject("TechPrerequisiteNotMet", `先行技術 ${owned} 系統が前提 ${state.config.medievalRequiredTechs} に足りない`)
    }
  }
  const cost = getTechCost(state.config, tech, p, factionSources(state, p))
  if (state.science[p] < cost) return reject("InsufficientScience", `科学 ${state.science[p]} が ${tech} の ${cost} に足りない`)
  return ACCEPTED
}

/** 追加研究（M4b-04、formal researchWith）。行動枠1と資金 additionalResearchCost。 */
export function validateAdditionalResearch(state: EngineState): CommandValidation {
  const playing = playingRejection(state)
  if (playing !== null) return playing
  if (!state.config.techEnabled) return reject("TechDisabled", "技術が無効なルール設定")
  if (state.remainingSlots < 1) return reject("NoActionSlot", "行動枠が残っていない")
  const treasury = state.treasury[state.activePlayer]
  if (treasury < state.config.additionalResearchCost) {
    return reject("InsufficientTreasury", `資金 ${treasury} が追加研究費 ${state.config.additionalResearchCost} に足りない`)
  }
  return ACCEPTED
}

/**
 * 施設の建設（D-08 / M4a-04、formal buildFacilityWith）。歩く前（未行動・未移動・移動力満タン）の部隊が、
 * 滞在する自国陸マスに、未建設の種類を、行動枠と資金があるときだけ建てられる。
 */
export function validateBuildFacility(state: EngineState, unitId: UnitId, facility: FacilityType): CommandValidation {
  const actorIssue = readyActorRejection(state, unitId, "MovedBeforeBuild")
  if (actorIssue !== null) return actorIssue
  const unit = state.units[unitId]
  const tile = state.tiles[unit.pos]
  if (tile === undefined || tile.terrain !== "Land" || tile.owner !== state.activePlayer) {
    return reject("NotOwnedLandForBuild", `マス ${unit.pos} は ${state.activePlayer} の陸マスではない`)
  }
  if (tile.facilities.includes(facility)) return reject("FacilityAlreadyBuilt", `マス ${unit.pos} に ${facility} は建設済み`)
  if (facility === "Defense" && state.config.defenseRequiresCombatTech && !hasTech(state, state.activePlayer, "Combat")) {
    return reject("DefenseTechRequired", `${state.activePlayer} は戦闘技術を解禁していない`)
  }
  const cost = getEffectiveFacilityCost(state, state.activePlayer, facility)
  if (state.treasury[state.activePlayer] < cost) {
    return reject("InsufficientTreasury", `資金 ${state.treasury[state.activePlayer]} が建設費 ${cost} に足りない`)
  }
  return ACCEPTED
}

export function canBuildFacility(state: EngineState, unitId: UnitId, facility: FacilityType): boolean {
  return validateBuildFacility(state, unitId, facility).ok
}

/**
 * 徴兵の出現候補（D-09 / M4a-05、formal recruitCandidates・recruitTileOf）。手番勢力の首都と、首都に隣接し補給接続している
 * 自国陸マスのうち、生存部隊がいないマスを、首都優先・次いでタイル ID 昇順で返す。
 */
export function getAvailableRecruitTiles(state: EngineState): TileId[] {
  const p = state.activePlayer
  const { graph, capitals } = state.board
  const capital = capitals[p]
  const connected = new Set(state.connectedTiles[p])
  const candidates = graph.tileIds.filter((t) => {
    const tile = state.tiles[t]
    return (
      tile !== undefined &&
      tile.terrain === "Land" &&
      graph.isPassable(t, state.config) &&
      isTileSpecPassable(tile, state) &&
      tile.owner === p &&
      (t === capital || (graph.isAdjacent(capital, t) && connected.has(t))) &&
      unitAt(state, t) === undefined
    )
  })
  return [...candidates].sort((a, b) => (a === capital ? -1 : b === capital ? 1 : a - b))
}

/** 徴兵（D-09 / M4a-05）。候補が空なら不発として受理する（明示した出現マスがあれば拒否）。 */
export function validateRecruitUnit(state: EngineState, targetTile?: TileId): CommandValidation {
  const playing = playingRejection(state)
  if (playing !== null) return playing
  if (state.remainingSlots < 1) return reject("NoActionSlot", "行動枠が残っていない")
  const treasury = state.treasury[state.activePlayer]
  const recruitCost = getEffectiveRecruitCost(state, state.activePlayer)
  if (treasury < recruitCost) {
    return reject("InsufficientTreasury", `資金 ${treasury} が徴兵費 ${recruitCost} に足りない`)
  }
  if (targetTile !== undefined && !getAvailableRecruitTiles(state).includes(targetTile)) {
    return reject("InvalidRecruitTile", `マス ${targetTile} には徴兵できない`)
  }
  return ACCEPTED
}

export function validateEndPlayerTurn(state: EngineState): CommandValidation {
  return playingRejection(state) ?? ACCEPTED
}

/**
 * 遺跡報酬の選択（M5c-01、formal chooseRuinsReward）。RuinsRewardChoice フェーズでだけ受け付け、行動枠は使わない。
 * キュー先頭の候補の添字（0 以上の整数・候補数未満）でなければ InvalidRuinsChoice。
 */
export function validateChooseRuinsReward(state: EngineState, choiceIndex: number): CommandValidation {
  if (isFinished(state)) return reject("GameFinished", `決着済み（${state.winner}）`)
  if (state.phase !== "RuinsRewardChoice") return reject("WrongPhase", `現在は ${state.phase}`)
  const head = state.pendingRuinsChoices[0]
  if (head === undefined) return reject("InvalidRuinsChoice", "選択待ちの遺跡がない")
  if (!Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex >= head.candidates.length) {
    return reject("InvalidRuinsChoice", `候補 ${String(choiceIndex)} は 0〜${head.candidates.length - 1} の範囲外`)
  }
  return ACCEPTED
}

/**
 * お題の選択（M15）。ObjectiveChoice フェーズでだけ受け付け、行動枠は使わない。
 * 提示された候補の添字（0 以上の整数・候補数未満）でなければ InvalidObjectiveChoice。
 */
export function validateChooseObjective(state: EngineState, choiceIndex: number): CommandValidation {
  if (isFinished(state)) return reject("GameFinished", `決着済み（${state.winner}）`)
  if (state.phase !== "ObjectiveChoice") return reject("WrongPhase", `現在は ${state.phase}`)
  const pending = state.pendingObjectiveChoice
  if (pending === undefined || pending === null || pending.player !== state.activePlayer) {
    return reject("InvalidObjectiveChoice", "選択待ちのお題がない")
  }
  if (!Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex >= pending.candidates.length) {
    return reject("InvalidObjectiveChoice", `候補 ${String(choiceIndex)} は 0〜${pending.candidates.length - 1} の範囲外`)
  }
  return ACCEPTED
}

/** UI のハイライト用: 1歩で移動できるマス（昇順）。 */
export function getAvailableMoves(state: EngineState, unitId: UnitId): readonly TileId[] {
  if (commandRejection(state, unitId) !== null) return []
  return state.board.graph.neighbors(state.units[unitId].pos).filter((t) => validateStepMove(state, unitId, t).ok)
}

/** UI のハイライト用: 近接攻撃できるマス（昇順）。 */
export function getAvailableAttacks(state: EngineState, unitId: UnitId): readonly TileId[] {
  if (commandRejection(state, unitId) !== null) return []
  return state.board.graph.neighbors(state.units[unitId].pos).filter((t) => validateMeleeAttack(state, unitId, t).ok)
}

/** UI のハイライト用: 長距離攻撃できるマス（昇順）。 */
export function getAvailableRangedTargets(state: EngineState, unitId: UnitId): readonly TileId[] {
  const unit = Object.hasOwn(state.units, unitId) ? state.units[unitId] : undefined
  if (unit === undefined || !isAlive(unit)) return []
  return state.board.graph.tilesAtDistanceTwo(unit.pos).filter((t) => validateRangedAttack(state, unitId, t).ok)
}
