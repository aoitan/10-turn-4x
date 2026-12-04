// M3-T02c: 対称盤面（mirrorMap あり）で、勢力を入れ替えてマスを鏡映した状態・操作を作る補助。
import type { EngineState, FogPlayerMemory, TileSnapshot } from "../../../src/core/engine.ts"
import { UNIT_IDS } from "../../../src/core/types.ts"
import type { PlayerId, TileState, TurnUnit, UnitId, Winner } from "../../../src/core/types.ts"
import type { PlayCommand } from "./core-play.ts"

const swapPlayer = (p: PlayerId): PlayerId => (p === "A" ? "B" : "A")
export const swapUnit = (id: UnitId): UnitId => `${swapPlayer(id[0] as PlayerId)}${id[1]}` as UnitId
const swapWinner = (w: Winner): Winner => (w === "WinnerA" ? "WinnerB" : w === "WinnerB" ? "WinnerA" : w)

/** 勢力を入れ替え、マスを mirrorMap で写した状態（M3・M4a の勢力別項目も写す）。 */
export function mirrorState(state: EngineState): EngineState {
  const mirror = state.board.mirrorMap as ReadonlyMap<number, number>
  const m = (t: number) => (t < 0 ? t : (mirror.get(t) as number))
  const units = Object.fromEntries(
    UNIT_IDS.map((id): [UnitId, TurnUnit] => {
      const src = state.units[swapUnit(id)]
      return [
        id,
        {
          ...src,
          id,
          owner: swapPlayer(src.owner),
          pos: m(src.pos),
          stationedAtTurnStart: m(src.stationedAtTurnStart),
          visitedThisTurn: src.visitedThisTurn.map(m),
        },
      ]
    }),
  ) as Record<UnitId, TurnUnit>
  const tiles: Record<number, TileState> = {}
  for (const t of state.board.graph.tileIds) {
    const src = state.tiles[t]
    tiles[m(t)] = { ...src, id: m(t), owner: src.owner === null ? null : swapPlayer(src.owner) }
  }
  const sorted = Object.fromEntries(Object.entries(tiles).sort(([x], [y]) => Number(x) - Number(y)))
  const swapped = <T,>(r: Readonly<Record<PlayerId, T>>, f: (v: T) => T = (v) => v): Record<PlayerId, T> => ({ A: f(r.B), B: f(r.A) })
  return {
    ...state,
    activePlayer: swapPlayer(state.activePlayer),
    winner: swapWinner(state.winner),
    units,
    tiles: sorted,
    treasury: swapped(state.treasury),
    connectedTiles: swapped(state.connectedTiles, (ids) => ids.map(m).sort((x, y) => x - y)),
    defeatedEnemyCount: swapped(state.defeatedEnemyCount),
    science: swapped(state.science),
    exploredRuinsCount: swapped(state.exploredRuinsCount),
    nextUnitSeq: swapped(state.nextUnitSeq),
    vpBreakdown: state.vpBreakdown === null ? null : swapped(state.vpBreakdown),
    // M5c: 遺跡報酬の選択待ちも部隊 ID を入れ替え、マスを鏡映する（候補は勢力に依らない）。
    pendingRuinsChoices: state.pendingRuinsChoices.map((p) => ({ ...p, unitId: swapUnit(p.unitId), tileId: m(p.tileId) })),
    fog: swapped(state.fog, (memory): FogPlayerMemory => {
      const exploredTiles = memory.exploredTiles.map(m).sort((x, y) => x - y)
      const snapshots: Record<number, TileSnapshot> = {}
      for (const t of exploredTiles) {
        const src = memory.snapshots[m(t)]
        snapshots[t] = { ...src, owner: src.owner === null ? null : swapPlayer(src.owner) }
      }
      return { exploredTiles, snapshots }
    }),
  }
}

/** 収穫済みを外した状態（B の手番終了だけが解除するので、手番終了の可換性では比べない）。霧のスナップショットの収穫済みも外す。 */
export const withoutHarvest = (state: EngineState): EngineState => ({
  ...state,
  tiles: Object.fromEntries(Object.entries(state.tiles).map(([k, t]) => [k, { ...t, harvestedThisTurn: false }])),
  fog: {
    A: withoutSnapshotHarvest(state.fog.A),
    B: withoutSnapshotHarvest(state.fog.B),
  },
})

function withoutSnapshotHarvest(memory: FogPlayerMemory): FogPlayerMemory {
  return {
    exploredTiles: memory.exploredTiles,
    snapshots: Object.fromEntries(Object.entries(memory.snapshots).map(([k, t]) => [k, { ...t, harvestedThisTurn: false }])),
  }
}

export function mirrorCommand(state: EngineState, command: PlayCommand): PlayCommand {
  const mirror = state.board.mirrorMap as ReadonlyMap<number, number>
  if (command.kind === "end") return command
  return { ...command, unitId: swapUnit(command.unitId), tile: mirror.get(command.tile) as number }
}
