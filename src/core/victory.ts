// 勝敗判定（v0.3）。手番終了時に首都陥落と時間切れを判定する。
import type { RuleConfig } from "./ruleset.ts"
import type { GameStatus, PlayerId, TileId, TileState, VictoryReason, Winner } from "./types.ts"

type TileTable = Readonly<Record<TileId, TileState>>

export interface VictoryOutcome {
  readonly status: GameStatus
  readonly winner: Winner
  readonly victoryReason: VictoryReason
}

const ONGOING: VictoryOutcome = Object.freeze({ status: "Playing", winner: "NoWinner", victoryReason: "None" })

/**
 * 首都陥落の判定。自分の首都が相手に領有されたら陥落。
 * 両方が陥落していれば引き分け（V3-07 / D-06）。
 */
export function evaluateCapitalFall(
  tiles: TileTable,
  capitals: Readonly<Record<PlayerId, TileId>>,
): VictoryOutcome {
  const aFell = tiles[capitals.A]?.owner === "B"
  const bFell = tiles[capitals.B]?.owner === "A"
  if (aFell && bFell) return { status: "Finished", winner: "Draw", victoryReason: "Draw" }
  if (bFell) return { status: "Finished", winner: "WinnerA", victoryReason: "CapitalFall" }
  if (aFell) return { status: "Finished", winner: "WinnerB", victoryReason: "CapitalFall" }
  return ONGOING
}

/**
 * 手番終了時（領有確定の後）の勝敗判定。
 * 首都陥落を優先し、決着しておらず B の手番終了で turn >= maxTurns なら時間切れ（D-12）。
 */
export function evaluateVictoryAtTurnEnd(
  tiles: TileTable,
  capitals: Readonly<Record<PlayerId, TileId>>,
  activePlayer: PlayerId,
  turn: number,
  config: Pick<RuleConfig, "maxTurns">,
): VictoryOutcome {
  const capital = evaluateCapitalFall(tiles, capitals)
  if (capital.status === "Finished") return capital
  if (activePlayer === "B" && turn >= config.maxTurns) {
    return { status: "Finished", winner: "TimeUp", victoryReason: "TimeUp" }
  }
  return ONGOING
}

/** 勢力ごとの領有マス数。 */
export function countOwnedTiles(tiles: TileTable): Record<PlayerId, number> {
  const counts: Record<PlayerId, number> = { A: 0, B: 0 }
  for (const tile of Object.values(tiles)) {
    if (tile.owner !== null) counts[tile.owner] += 1
  }
  return counts
}

export function isFinished(state: { readonly status: GameStatus }): boolean {
  return state.status === "Finished"
}

/** 決着済みの状態に操作しようとしたときのエラー（P-11）。 */
export class GameFinishedError extends Error {
  readonly winner: Winner
  readonly turn: number

  constructor(state: { readonly winner: Winner; readonly turn: number }) {
    super(`ゲームは決着済み（${state.winner}、ターン${state.turn}）のため操作できない`)
    this.name = "GameFinishedError"
    this.winner = state.winner
    this.turn = state.turn
  }
}

/** 決着後の操作を拒否する。進行中なら何もしない。状態は書き換えない。 */
export function assertNotFinished(state: {
  readonly status: GameStatus
  readonly winner: Winner
  readonly turn: number
}): void {
  if (isFinished(state)) throw new GameFinishedError(state)
}
