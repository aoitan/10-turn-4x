// T02b のエンジンテスト用の小さな状態操作ヘルパー。
import type { EngineState } from "../../../src/core/engine.ts"
import type { TileId, TileState, TurnUnit, UnitId } from "../../../src/core/types.ts"

/** 部隊の一部の項目を書き換えた状態を返す（テストで局面を作るためだけに使う）。 */
export function withUnit(state: EngineState, id: UnitId, patch: Partial<TurnUnit>): EngineState {
  return { ...state, units: { ...state.units, [id]: { ...state.units[id], ...patch } } }
}

/** 部隊を消滅状態にする。 */
export function withRemoved(state: EngineState, id: UnitId): EngineState {
  return withUnit(state, id, {
    pos: -1, hp: 0, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [], stationedAtTurnStart: -1,
  })
}

export function withTile(state: EngineState, id: TileId, patch: Partial<TileState>): EngineState {
  return { ...state, tiles: { ...state.tiles, [id]: { ...state.tiles[id], ...patch } } }
}

/** 成功した操作の状態を取り出す。拒否なら理由つきで失敗させる。 */
export function ok<T extends { ok: boolean; state: EngineState }>(result: T): EngineState {
  if (!result.ok) throw new Error(`操作が拒否された: ${JSON.stringify((result as { reason?: unknown }).reason)}`)
  return result.state
}
