// R1-03: 単一マスの通行回数の到達最大値を、TS エンジンの全合法予約の列挙で求める。
//
// 各ターンに、予約できる部隊ごとの合法な経路（長さ1・2）と待機を2枠に割り当て、同じ部隊の重複予約を除いて
// 両勢力の全組を解決する。通行回数と道路は合法性・戦闘・決着を変えず、枠ごとに単調に増えるので、
// ターン境界で「部隊の位置・HPと領有」が同じ状態を1つにまとめ、マスごとの最大値だけを伝播する。
import { createInitialState, endTurn, resolveNextSlot, submitPlotsUnchecked } from "../../../src/core/engine.ts"
import type { EngineState } from "../../../src/core/engine.ts"
import { createRuleConfig } from "../../../src/core/ruleset.ts"
import { UNIT_IDS, playerOf } from "../../../src/core/types.ts"
import type { BoardId, PlayerId, SlotCommand, TileId, UnitId } from "../../../src/core/types.ts"
import { isAlive, isValidPath, validateTurnPlot } from "../../../src/core/validation.ts"

const NO: SlotCommand = { type: "NoCommand" }

export interface TrafficReach {
  /** 到達した全状態（枠の途中を含む）での、マスごとの通行回数の最大値。 */
  readonly maxByTile: Readonly<Record<TileId, number>>
  readonly max: number
  /** 解決したターン（予約の組）の数。 */
  readonly transitions: number
}

/** 1枠に予約できるコマンド（待機と、合法な長さ1・2の経路）。 */
function commandOptions(state: EngineState, player: PlayerId, plottable: readonly UnitId[]): SlotCommand[] {
  const { graph } = state.context.board
  const options: SlotCommand[] = [NO]
  for (const unitId of plottable) {
    const unit = state.units[unitId]
    if (playerOf(unitId) !== player || !isAlive(unit)) continue
    for (const first of graph.neighbors(unit.pos)) {
      const paths = [[first], ...graph.neighbors(first).map((second) => [first, second])]
      for (const path of paths) {
        if (isValidPath(state.context, unit.pos, path)) options.push({ type: "Move", unitId, path })
      }
    }
  }
  return options
}

/** 1勢力の、検証を通る2枠の予約のすべて。 */
function turnPlots(state: EngineState, player: PlayerId, plottable: readonly UnitId[]): SlotCommand[][] {
  const options = commandOptions(state, player, plottable)
  return options.flatMap((a) => options.map((b) => [a, b])).filter((plot) => validateTurnPlot(state, player, plot).ok)
}

/** 通行回数・道路を除いた、規則の判定に効く状態のキー。 */
const keyOf = (state: EngineState): string => JSON.stringify([
  UNIT_IDS.map((id) => [state.units[id].pos, state.units[id].hp]),
  state.context.board.graph.tileIds.map((t) => state.tiles[t]?.owner ?? null),
])

export function measureTrafficReach(boardId: BoardId, turns: number, plottable: readonly UnitId[] = UNIT_IDS): TrafficReach {
  const initial = createInitialState(boardId, createRuleConfig({ maxTurns: turns }))
  const tileIds = initial.context.board.graph.tileIds
  const maxByTile: Record<TileId, number> = Object.fromEntries(tileIds.map((t) => [t, 0]))
  // 状態は代表1つで解決し、通行回数は代表の増分を、まとめた側の最大値に足す。
  type Entry = { state: EngineState; best: Record<TileId, number> }
  let frontier = new Map<string, Entry>([[keyOf(initial), { state: initial, best: { ...maxByTile } }]])
  let transitions = 0
  for (let turn = 1; turn <= turns && frontier.size > 0; turn += 1) {
    const next = new Map<string, Entry>()
    for (const { state, best } of frontier.values()) {
      const plotsA = turnPlots(state, "A", plottable)
      const plotsB = turnPlots(state, "B", plottable)
      for (const A of plotsA) {
        for (const B of plotsB) {
          transitions += 1
          let current = submitPlotsUnchecked(state, { A, B }).state
          const reached = { ...best }
          while (current.phase === "ResolvingSlot") {
            const before = current
            current = resolveNextSlot(current).state
            for (const t of tileIds) {
              reached[t] = (reached[t] ?? 0) + (current.tiles[t]?.traffic ?? 0) - (before.tiles[t]?.traffic ?? 0)
              maxByTile[t] = Math.max(maxByTile[t] ?? 0, reached[t] ?? 0)
            }
          }
          if (current.status !== "Playing") continue
          current = endTurn(current).state
          if (current.status !== "Playing") continue
          const key = keyOf(current)
          const seen = next.get(key)
          if (!seen) next.set(key, { state: current, best: reached })
          else for (const t of tileIds) seen.best[t] = Math.max(seen.best[t] ?? 0, reached[t] ?? 0)
        }
      }
    }
    frontier = next
  }
  return { maxByTile, max: Math.max(...Object.values(maxByTile)), transitions }
}
