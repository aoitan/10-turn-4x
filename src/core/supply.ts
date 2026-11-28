// 補給接続の純粋計算（M3-04 / formal/f2_road_supply.qnt と一致）。
// 首都から「自領 または 道路のある中立マス」を敵部隊のいないところだけ辿る。
import type { MapGraph } from "./map-graph.ts"
import type { PlayerId, TileId, TileState, TurnUnit, UnitId } from "./types.ts"
import { OFF_BOARD, PLAYER_IDS, otherPlayer } from "./types.ts"

type Tiles = Readonly<Record<TileId, TileState>>
type SupplyUnits = Readonly<Record<UnitId, Pick<TurnUnit, "owner" | "pos" | "hp">>>

export function isSupplyPassable(tile: TileState, hasEnemyUnit: boolean, player: PlayerId): boolean {
  return !hasEnemyUnit && (tile.owner === player || (tile.owner === null && tile.hasRoad))
}

/** 首都から到達できる全マス（中立道路・航路を含む）を昇順で返す。 */
export function computeSupplyReach(
  graph: MapGraph,
  tiles: Tiles,
  enemyPositions: ReadonlySet<TileId>,
  capital: TileId,
  player: PlayerId,
): readonly TileId[] {
  const passable = (id: TileId): boolean => {
    const tile = tiles[id]
    return tile !== undefined && isSupplyPassable(tile, enemyPositions.has(id), player)
  }
  if (!graph.hasTile(capital) || !passable(capital)) return Object.freeze([])
  const seen = new Set<TileId>([capital])
  const queue: TileId[] = [capital]
  for (let head = 0; head < queue.length; head++) {
    for (const next of graph.neighbors(queue[head])) {
      if (!seen.has(next) && passable(next)) {
        seen.add(next)
        queue.push(next)
      }
    }
  }
  return Object.freeze([...seen].sort((a, b) => a - b))
}

function enemyPositionsOf(units: SupplyUnits, player: PlayerId): ReadonlySet<TileId> {
  const enemy = otherPlayer(player)
  const set = new Set<TileId>()
  for (const unit of Object.values(units)) {
    if (unit.owner === enemy && unit.hp > 0 && unit.pos !== OFF_BOARD && unit.pos >= 0) set.add(unit.pos)
  }
  return set
}

/** 補給接続した自領マス（昇順）。 */
export function computeConnectedTiles(
  graph: MapGraph,
  tiles: Tiles,
  units: SupplyUnits,
  capital: TileId,
  player: PlayerId,
): readonly TileId[] {
  const reach = computeSupplyReach(graph, tiles, enemyPositionsOf(units, player), capital, player)
  return Object.freeze(reach.filter((id) => tiles[id].owner === player))
}

export function recomputeAllSupply(
  graph: MapGraph,
  tiles: Tiles,
  units: SupplyUnits,
  capitals: Readonly<Record<PlayerId, TileId>>,
): Readonly<Record<PlayerId, readonly TileId[]>> {
  const result = {} as Record<PlayerId, readonly TileId[]>
  for (const player of PLAYER_IDS) result[player] = computeConnectedTiles(graph, tiles, units, capitals[player], player)
  return Object.freeze(result)
}

/** 自領（陸）を接続分と飛び地に分ける。 */
export function countConnectedAndEnclave(
  tiles: Tiles,
  connectedTiles: readonly TileId[],
  player: PlayerId,
): {
  readonly connected: number
  readonly enclave: number
  readonly connectedIds: readonly TileId[]
  readonly enclaveIds: readonly TileId[]
} {
  const connectedSet = new Set(connectedTiles)
  const connectedIds: TileId[] = []
  const enclaveIds: TileId[] = []
  const ids = Object.keys(tiles).map(Number).sort((a, b) => a - b)
  for (const id of ids) {
    const tile = tiles[id]
    if (tile.owner !== player || tile.terrain !== "Land") continue
    ;(connectedSet.has(id) ? connectedIds : enclaveIds).push(id)
  }
  return {
    connected: connectedIds.length,
    enclave: enclaveIds.length,
    connectedIds: Object.freeze(connectedIds),
    enclaveIds: Object.freeze(enclaveIds),
  }
}
