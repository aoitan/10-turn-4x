// 勝敗判定。M2は首都陥落と10ターン時間切れだけ。VP計算とVP勝敗はM3（D-12）。
import type { GameState, GameStatus, PlayerId, TileId, TileState, Winner } from "./types.ts"

type TileTable = Readonly<Record<TileId, TileState>>

/**
 * 首都陥落の判定（F1 の checkSlotVictory）。
 * 自分の首都が相手に領有されたら陥落。両方が同時に陥落していれば引き分け。
 */
export function evaluateCapitalVictory(tiles: TileTable, capitals: Readonly<Record<PlayerId, TileId>>): Winner {
  const aFell = tiles[capitals.A]?.owner === "B"
  const bFell = tiles[capitals.B]?.owner === "A"
  if (aFell && bFell) return "Draw"
  if (bFell) return "WinnerA"
  if (aFell) return "WinnerB"
  return "NoWinner"
}

export interface TimeUpOutcome {
  readonly status: Extract<GameStatus, "Finished">
  readonly winner: Extract<Winner, "TimeUp">
}

/**
 * 時間切れの判定（D-12）。進行中で turn が maxTurns に達していれば Finished / TimeUp。
 * 勝敗は出さない（VP勝敗はM3）。該当しなければ null。
 */
export function evaluateTimeUpVictory(
  turn: number,
  maxTurns: number,
  currentStatus: GameStatus,
): TimeUpOutcome | null {
  if (currentStatus === "Playing" && turn >= maxTurns) return { status: "Finished", winner: "TimeUp" }
  return null
}

/** 勢力ごとの領土数。時間切れの表示用。 */
export function countTerritory(tiles: TileTable): Record<PlayerId, number> {
  const counts: Record<PlayerId, number> = { A: 0, B: 0 }
  for (const tile of Object.values(tiles)) {
    if (tile.owner !== null) counts[tile.owner] += 1
  }
  return counts
}

export function isFinished(state: Pick<GameState, "status">): boolean {
  return state.status === "Finished"
}

/** 決着済みの状態に操作しようとしたときのエラー（P-11）。 */
export class GameFinishedError extends Error {
  readonly winner: Winner
  readonly turn: number

  constructor(state: Pick<GameState, "winner" | "turn">) {
    super(`ゲームは決着済み（${state.winner}、ターン${state.turn}）のため操作できない`)
    this.name = "GameFinishedError"
    this.winner = state.winner
    this.turn = state.turn
  }
}

/** 決着後の操作を拒否する。進行中なら何もしない。状態は書き換えない。 */
export function assertNotFinished(state: Pick<GameState, "status" | "winner" | "turn">): void {
  if (isFinished(state)) throw new GameFinishedError(state)
}
