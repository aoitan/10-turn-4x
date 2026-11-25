// 純粋ゲームエンジンの共通型。formal/core_types.qnt と f1_slot_movement.qnt に対応する。
// DOM・IO・時刻・乱数に依存しない（T02 厳守ルール 1）。

export const PLAYER_IDS = ["A", "B"] as const
export type PlayerId = (typeof PLAYER_IDS)[number]

export const UNIT_IDS = ["A0", "A1", "B0", "B1"] as const
export type UnitId = (typeof UNIT_IDS)[number]

export type TileId = number

/** 消滅した部隊の位置。F1 の OFF_BOARD と一致させる。 */
export const OFF_BOARD: TileId = -1

export type Terrain = "Land" | "Sea" | "Mountain"
export type Phase = "Plotting" | "ResolvingSlot" | "EndingTurn" | "GameOver"
export type GameStatus = "Playing" | "Finished"
export type Winner = "NoWinner" | "WinnerA" | "WinnerB" | "Draw" | "TimeUp"

export interface UnitState {
  readonly id: UnitId
  readonly owner: PlayerId
  readonly pos: TileId
  readonly hp: number
}

export interface TileState {
  readonly owner: PlayerId | null
  readonly traffic: number
  readonly hasRoad: boolean
}

/** 1行動枠・1勢力あたりの予約。path は出発元を含まない経路（1〜2マス）。 */
export type SlotCommand =
  | { readonly type: "NoCommand" }
  | { readonly type: "Move"; readonly unitId: UnitId; readonly path: readonly TileId[] }

/** 片側の1ターン分の予約（枠数ぶんのコマンド）。 */
export type PlayerTurnPlot = readonly SlotCommand[]
export type TurnPlot = Readonly<Record<PlayerId, PlayerTurnPlot>>

/** 有効な移動意図。進入が確定した移動の記録にも使う（F1 の Intent）。 */
export interface MoveIntent {
  readonly unitId: UnitId
  readonly owner: PlayerId
  readonly start: TileId
  readonly path: readonly TileId[]
  readonly dst: TileId
}

/** 予約が枠の解決時に失効した理由（D-02）。判定順は F1 の skipReasons と同じ。 */
export const SKIP_REASONS = [
  "NotOwnUnit",
  "UnitDead",
  "AlreadyActed",
  "InvalidPath",
  "FriendAtDestination",
  "EnemyOnWaypoint",
] as const
export type SkipReason = (typeof SKIP_REASONS)[number]

/** 予約の検証（プロット時）で拒否する理由。T04 の文言網羅テストの基準になる。 */
export const PLOT_REJECTION_REASONS = [
  "GameFinished",
  "WrongPhase",
  "WrongSlotCount",
  "DuplicateUnitInTurn",
  "NotOwnUnit",
  "UnitDead",
  "InvalidPathLength",
  "NonAdjacentStep",
  "ImpassableTerrain",
  "RoundTripPath",
  "InvalidTileId",
] as const
export type PlotRejectionReason = (typeof PLOT_REJECTION_REASONS)[number]

/** UI だけが描画位置に使うメタデータ。エンジンのロジックは参照しない。 */
export interface LayoutCoord {
  readonly x: number
  readonly y: number
  readonly kind: "square4" | "hex"
  readonly col: number
  readonly row: number
}

export const BOARD_IDS = [
  "linear7",
  "grid2x4_square4",
  "grid2x4_hex",
  "grid3x3_square4",
  "grid3x3_hex",
  "cross5",
] as const
export type BoardId = (typeof BOARD_IDS)[number]

/** F1 の状態変数（検査用の補助変数を除く）に対応するゲーム状態。 */
export interface GameState {
  readonly turn: number
  readonly phase: Phase
  /** 次に解決する枠（1〜枠数）。枠の解決中でなければ 0。 */
  readonly slot: number
  readonly status: GameStatus
  readonly winner: Winner
  readonly units: Readonly<Record<UnitId, UnitState>>
  readonly tiles: Readonly<Record<TileId, TileState>>
  /** 未解決の予約。解決した枠は NoCommand に戻す。 */
  readonly plots: TurnPlot
  /** このターンに行動した（失効を含む）部隊。UNIT_IDS の順に並べる。 */
  readonly actedThisTurn: readonly UnitId[]
}

export function playerOf(unitId: UnitId): PlayerId {
  return unitId.startsWith("A") ? "A" : "B"
}

export function otherPlayer(player: PlayerId): PlayerId {
  return player === "A" ? "B" : "A"
}
