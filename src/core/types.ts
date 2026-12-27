// v0.3 逐次ターン・ヘクスの純粋型定義。formal/f1_turn_types.qnt を正準参照とする。
// DOM・IO・時刻・乱数に依存しない。
import type { InstantEffectSpec } from "./effects.ts"

// M14: 効果語彙の型と紋章上限（effects.ts が正本。ruins.ts などが types.ts 経由で参照できるよう再公開する）。
export type {
  EffectSpec,
  FactionEmblem,
  InstantEffectSpec,
  NonEmblemInstantEffectSpec,
  StaticModifierSpec,
} from "./effects.ts"
export { MAX_FACTION_EMBLEMS } from "./effects.ts"

export const PLAYER_IDS = ["A", "B"] as const
export type PlayerId = (typeof PLAYER_IDS)[number]

/** 初期配置の部隊ID。M3 互換のため値は不変。 */
export const INITIAL_UNIT_IDS = ["A0", "A1", "B0", "B1"] as const
export const UNIT_IDS = INITIAL_UNIT_IDS
/** 徴兵で動的に増えるため文字列。先頭文字が勢力、残りが添字（例: A2）。 */
export type UnitId = string

/** 陸マスの特徴（M4a の7地形のうち陸の5種）。 */
export const LAND_FEATURES = ["Plain", "Forest", "Hill", "Resource", "Ruins"] as const
export type LandFeature = (typeof LAND_FEATURES)[number]

/** 施設3種（M4a-04）。 */
export const FACILITY_TYPES = ["Economic", "Science", "Defense"] as const
export type FacilityType = (typeof FACILITY_TYPES)[number]

/** 技術4種（M4b）。Medieval は前提技術数で解禁する終端技術。 */
export const TECH_IDS = ["Combat", "Navigation", "Domestic", "Medieval"] as const
export type TechId = (typeof TECH_IDS)[number]
/** 他勢力へ伝播する技術（Medieval は伝播しない）。 */
export const SPREADABLE_TECHS = ["Combat", "Navigation", "Domestic"] as const satisfies readonly TechId[]

export type TileId = number

/** 消滅した部隊の位置。f1_turn_types.qnt の OFF_BOARD と一致させる。 */
export const OFF_BOARD: TileId = -1

export const BOARD_IDS = ["grid2x4_hex", "grid3x3_hex", "grid4x5_hex", "grid6x6_hex", "grid7x7_hex"] as const
export type BoardId = (typeof BOARD_IDS)[number]

export type Terrain = "Land" | "Sea" | "Mountain"
export type GameStatus = "Playing" | "Finished"
export type Phase = "PlayerTurn" | "RuinsRewardChoice" | "ObjectiveChoice" | "GameOver"
export type Winner = "NoWinner" | "WinnerA" | "WinnerB" | "Draw"
export type VictoryReason =
  | "None"
  | "CapitalFall"
  | "EconomicVictory"
  | "VpVictory"
  | "ScienceVictory"
  | "Draw"

/** VP の内訳（M3-04。値は2倍整数スケール設定の合算）。 */
export interface VpBreakdown {
  readonly connectedTiles: number
  readonly enclaveTiles: number
  readonly treasury: number
  readonly defeatedEnemies: number
  readonly facilities: number
  readonly science: number
  readonly ruinsExplored: number
  readonly techs: number
  /** お題達成の加算 VP（M15。objectivesEnabled=false の旧プリセット互換時は省略）。 */
  readonly objectives?: number
  readonly total: number
}

/** 1部隊の状態。mp 以降は手番中だけ意味を持ち、手番外・消滅後は 0・false・空にそろえる。 */
export interface TurnUnit {
  readonly id: UnitId
  readonly owner: PlayerId
  readonly pos: TileId
  readonly hp: number
  readonly mp: number
  readonly actedThisTurn: boolean
  readonly hasMovedThisTurn: boolean
  readonly visitedThisTurn: readonly TileId[]
  /** 自手番の開始時の位置（V3-08）。 */
  readonly stationedAtTurnStart: TileId
  /** 徴兵された手番か（M4a-05。この手番は行動できない）。 */
  readonly newlyRecruited: boolean
  /** M14: ユニット種 ID（省略時は "default"。島の状態だけが持つ）。 */
  readonly archetypeId?: string
  /** M16（Issue #5）: 戦支度ボーナス（満タンで遺跡の回復付き報酬を取ったときに付与。自分から仕掛ける最初の攻撃で発動・消費）。 */
  readonly warPrepBonus?: number
}

export interface TileState {
  readonly id: TileId
  readonly terrain: Terrain
  readonly owner: PlayerId | null
  readonly traffic: number
  readonly hasRoad: boolean
  /** この手番サイクルで収穫済みか（M3-02）。 */
  readonly harvestedThisTurn: boolean
  /** 陸マスの特徴。陸以外は Plain。 */
  readonly feature: LandFeature
  /** 遺跡の探索済みか（初回領有時に1回だけ）。 */
  readonly ruinsExplored: boolean
  /** 建設済みの施設（各種1基まで）。 */
  readonly facilities: readonly FacilityType[]
  /**
   * M14: 資源スロット ID（null はスロットなし）。省略時は従来どおり feature: "Resource" と config.resourceVariants から解決する。
   */
  readonly resourceSlotId?: string | null
}

/** 遺跡報酬の効果（M5c-02）。省略した項目は 0 として扱う。heal は探索した部隊の回復量（上限 initialHp）。 */
export interface RuinsRewardEffects {
  readonly treasury?: number
  readonly science?: number
  readonly heal?: number
}

/** 遺跡報酬の候補（M5c-02）。tags・tier は将来の候補拡張と AI 評価のための任意項目。 */
export interface RuinsRewardOption {
  readonly id: string
  readonly label: string
  readonly effects: RuinsRewardEffects
  readonly tags?: readonly string[]
  readonly tier?: number
  /**
   * M14: Ruleset の三択カード（RuinsOptionDefinition）由来の即時効果列。あれば適用はこちらを使い、effects は表示・AI 用の非紋章分の合計。
   */
  readonly instantEffects?: readonly InstantEffectSpec[]
}

/** 選択待ちの遺跡1件（M5c-01）。キューは部隊 ID の標準順。 */
export interface PendingRuinsChoice {
  readonly unitId: UnitId
  readonly tileId: TileId
  readonly candidates: readonly RuinsRewardOption[]
}

/** お題 ID（データ定義で拡張可能）。 */
export type ObjectiveId = string

/** お題の達成確定タイミング。once: 手番末で条件を満たした瞬間に確定 / atGameEnd: 決着時の手番末で判定。 */
export type ObjectiveEvaluationTiming = "once" | "atGameEnd"

/** 盤面に応じた指定マスの解決規則。 */
export type ObjectiveTargetSpec = {
  readonly kind: "playerTiles"
  /** 6×6 標準盤面などで使う勢力別の明示マス。 */
  readonly tiles: Readonly<Record<PlayerId, TileId>>
  /** 非標準盤面用の決定論フォールバック規則。 */
  readonly fallback: "enemyFrontLandmark" | "enemyResourceOrFront"
}

/** お題の達成条件（データ駆動）。 */
export type ObjectiveCondition =
  | { readonly kind: "defeatEnemies"; readonly count: number }
  | { readonly kind: "connectTargetTile"; readonly target: ObjectiveTargetSpec }
  | { readonly kind: "holdCapitalOrTargetTile"; readonly target: ObjectiveTargetSpec }
  | {
      readonly kind: "compactEmpire"
      readonly maxOwnedLandTiles: number
      readonly minFacilities: number
      readonly requireOwnCapital: boolean
    }

/** お題プールの1件（データ定義）。 */
export interface ObjectiveDefinition {
  readonly id: ObjectiveId
  readonly title: string
  readonly summary: string
  readonly timing: ObjectiveEvaluationTiming
  readonly condition: ObjectiveCondition
  /** 個別の上書き加算 VP。省略時は RuleConfig.objectiveVpBonus を使用。 */
  readonly vpBonus?: number
}

/** 対局内で解決済みのお題カード1枚（勢力ごとの指定マスと加算 VP を確定済み）。 */
export interface ObjectiveCard {
  readonly id: ObjectiveId
  readonly title: string
  readonly summary: string
  readonly timing: ObjectiveEvaluationTiming
  readonly condition: ObjectiveCondition
  /** 対象マスがある条件（到達・奪取）で解決されたマス ID。なければ null。 */
  readonly targetTile: TileId | null
  readonly vpBonus: number
}

/** お題の現在進捗（UI 表示用）。 */
export interface ObjectiveProgress {
  readonly satisfiedNow: boolean
  readonly current: number
  readonly target: number
  readonly detail: string
}

/** 勢力1者分のお題状態。選ばなかった1枚（discarded）は本人のみ参照し、相手には見せない。 */
export interface PlayerObjectiveState {
  readonly drawn: boolean
  readonly chosen: ObjectiveCard | null
  readonly discarded: ObjectiveCard | null
  readonly completed: boolean
  readonly completedTurn: number | null
  readonly vpBonusAwarded: number
}

/**
 * 遺跡で選んだ報酬1件の記録（M17-D04・Issue #18）。T3 のお題抽選で連動お題を決めるためだけに使う。
 * 本人の秘匿情報なので、観測射影（相手・決着後を含む）には載せない。
 */
export interface ChosenRuinsReward {
  readonly rewardId: string
  /** この報酬で戦支度（満タン時の次攻撃加算）が付いたか。 */
  readonly warPrepGranted: boolean
}

/** T3 手番開始時のお題選択待ち（行動枠0）。 */
export interface PendingObjectiveChoice {
  readonly player: PlayerId
  readonly candidates: readonly ObjectiveCard[]
}

/** UI だけが描画位置に使うメタデータ。エンジンのロジックは参照しない。 */
export interface LayoutCoord {
  readonly x: number
  readonly y: number
  readonly kind: "hex"
  readonly col: number
  readonly row: number
}

/** 1歩の移動、隣接マスへの近接攻撃、施設の建設、徴兵。 */
export type UnitCommand =
  | { readonly kind: "StepMove"; readonly unitId: UnitId; readonly toTile: TileId }
  | { readonly kind: "MeleeAttack"; readonly unitId: UnitId; readonly targetTile: TileId }
  | { readonly kind: "BuildFacility"; readonly unitId: UnitId; readonly facility: FacilityType }
  | { readonly kind: "Recruit"; readonly targetTile?: TileId }
  | { readonly kind: "RangedAttack"; readonly unitId: UnitId; readonly targetTile: TileId }
  | { readonly kind: "UnlockTech"; readonly tech: TechId }
  | { readonly kind: "AdditionalResearch" }
  | { readonly kind: "ChooseRuinsReward"; readonly choiceIndex: number }
  | { readonly kind: "ChooseObjective"; readonly choiceIndex: number }

/** コマンドを拒否する理由。T04 の文言網羅テストの基準になる。 */
export const COMMAND_REJECTION_REASONS = [
  "GameFinished",
  "WrongPhase",
  "NotOwnUnit",
  "UnitDefeated",
  "NoActionSlot",
  "NoMovementPoints",
  "AlreadyAttacked",
  "InvalidTileId",
  "NotAdjacent",
  "ImpassableTerrain",
  "FriendlyOccupied",
  "EnemyOccupied",
  "NoEnemyAtTarget",
  "RevisitInSameTurn",
  "MovedBeforeBuild",
  "NotOwnedLandForBuild",
  "FacilityAlreadyBuilt",
  "InsufficientTreasury",
  "InvalidRecruitTile",
  "NewlyRecruited",
  "TechDisabled",
  "TechAlreadyUnlocked",
  "TechPrerequisiteNotMet",
  "InsufficientScience",
  "DefenseTechRequired",
  "RangedTechRequired",
  "MovedBeforeRangedAttack",
  "NotInRangedRange",
  "InvalidRuinsChoice",
  "InvalidObjectiveChoice",
] as const
export type CommandRejectionReason = (typeof COMMAND_REJECTION_REASONS)[number]

export function playerOf(unitId: UnitId): PlayerId {
  return unitId.startsWith("A") ? "A" : "B"
}

export function otherPlayer(player: PlayerId): PlayerId {
  return player === "A" ? "B" : "A"
}

/** 部隊の一覧を、勢力 A→B、添字の数値順で返す（動的ユニット対応）。 */
export function sortedUnitIds(units: Readonly<Record<string, TurnUnit>>): UnitId[] {
  const index = (id: UnitId): number => Number.parseInt(id.slice(1), 10)
  return Object.keys(units).sort((x, y) => {
    const px = playerOf(x) === "A" ? 0 : 1
    const py = playerOf(y) === "A" ? 0 : 1
    return px - py || index(x) - index(y) || (x < y ? -1 : x > y ? 1 : 0)
  })
}
