// v0.3 逐次ターン・ヘクスの純粋型定義。formal/f1_turn_types.qnt を正準参照とする。
// DOM・IO・時刻・乱数に依存しない。

export const PLAYER_IDS = ["A", "B"] as const
export type PlayerId = (typeof PLAYER_IDS)[number]

export const UNIT_IDS = ["A0", "A1", "B0", "B1"] as const
export type UnitId = (typeof UNIT_IDS)[number]

export type TileId = number

/** 消滅した部隊の位置。f1_turn_types.qnt の OFF_BOARD と一致させる。 */
export const OFF_BOARD: TileId = -1

export const BOARD_IDS = ["grid2x4_hex", "grid3x3_hex", "grid4x5_hex", "grid7x7_hex"] as const
export type BoardId = (typeof BOARD_IDS)[number]

export type Terrain = "Land" | "Sea" | "Mountain"
export type GameStatus = "Playing" | "Finished"
export type Phase = "PlayerTurn" | "GameOver"
export type Winner = "NoWinner" | "WinnerA" | "WinnerB" | "Draw" | "TimeUp"
export type VictoryReason =
  | "None"
  | "CapitalFall"
  | "EconomicVictory"
  | "VpVictory"
  | "Draw"
  | "TimeUp"

/** VP の内訳（M3-04。値は2倍整数スケール設定の合算）。 */
export interface VpBreakdown {
  readonly connectedTiles: number
  readonly enclaveTiles: number
  readonly treasury: number
  readonly defeatedEnemies: number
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
}

export interface TileState {
  readonly id: TileId
  readonly terrain: Terrain
  readonly owner: PlayerId | null
  readonly traffic: number
  readonly hasRoad: boolean
  /** この手番サイクルで収穫済みか（M3-02）。 */
  readonly harvestedThisTurn: boolean
}

/** UI だけが描画位置に使うメタデータ。エンジンのロジックは参照しない。 */
export interface LayoutCoord {
  readonly x: number
  readonly y: number
  readonly kind: "hex"
  readonly col: number
  readonly row: number
}

/** 1歩の移動、または隣接マスへの近接攻撃。 */
export type UnitCommand =
  | { readonly kind: "StepMove"; readonly unitId: UnitId; readonly toTile: TileId }
  | { readonly kind: "MeleeAttack"; readonly unitId: UnitId; readonly targetTile: TileId }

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
] as const
export type CommandRejectionReason = (typeof COMMAND_REJECTION_REASONS)[number]

export function playerOf(unitId: UnitId): PlayerId {
  return unitId.startsWith("A") ? "A" : "B"
}

export function otherPlayer(player: PlayerId): PlayerId {
  return player === "A" ? "B" : "A"
}
