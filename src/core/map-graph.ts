// 座標に依存しない隣接グラフと、固定盤面プリセット（計画書 §3.2 判断2、§3.3）。
// エンジンのロジックは neighbors / isAdjacent / getTerrain / isPassable だけを使う。
// layoutMeta は UI の描画位置のためのメタデータで、ロジックは参照しない。
import type { RuleConfig } from "./ruleset.ts"
import type { BoardId, LayoutCoord, PlayerId, Terrain, TileId, UnitId } from "./types.ts"
import { UNIT_IDS } from "./types.ts"

export interface MapGraph {
  readonly tileIds: readonly TileId[]
  /** 無向辺。小さいIDを先頭にそろえ、重複を除いて昇順に並べる。 */
  readonly edges: readonly (readonly [TileId, TileId])[]
  readonly terrain: ReadonlyMap<TileId, Terrain>
  /** UI専用。エンジンのロジックは参照しない。 */
  readonly layoutMeta: ReadonlyMap<TileId, LayoutCoord>
  hasTile(id: TileId): boolean
  /** 昇順。存在しないタイルは空。 */
  neighbors(id: TileId): readonly TileId[]
  isAdjacent(a: TileId, b: TileId): boolean
  /** 存在しないタイルは RangeError（先に hasTile で確かめる）。 */
  getTerrain(id: TileId): Terrain
  /** 陸は通行可、山は不可、海は config.seaPassable。存在しないタイルは不可。 */
  isPassable(id: TileId, config: RuleConfig): boolean
}

export interface GridSpec {
  readonly rows: number
  readonly cols: number
  /** row-major。添字がそのままタイルID。 */
  readonly terrain: readonly Terrain[]
}

export type HexOffset = "odd-r" | "even-r"

export interface HexGridSpec extends GridSpec {
  /** odd-r は奇数行、even-r は偶数行を右へ半マスずらす（pointy-top）。 */
  readonly offset: HexOffset
}

export interface CustomGraphSpec {
  /** 添字がタイルID。 */
  readonly terrain: readonly Terrain[]
  readonly edges: readonly (readonly [TileId, TileId])[]
  /** 省略すると一列（row 0）に並べる。 */
  readonly layout?: readonly { readonly col: number; readonly row: number }[]
}

function createGraph(
  terrainList: readonly Terrain[],
  rawEdges: readonly (readonly [TileId, TileId])[],
  layoutList: readonly LayoutCoord[],
): MapGraph {
  const count = terrainList.length
  const hasTile = (id: TileId): boolean => Number.isInteger(id) && id >= 0 && id < count

  const edgeKeys = new Set<string>()
  const edges: (readonly [TileId, TileId])[] = []
  for (const [p, q] of rawEdges) {
    if (!hasTile(p) || !hasTile(q)) throw new RangeError(`辺が存在しないタイルを指す: (${p}, ${q})`)
    if (p === q) throw new RangeError(`自己ループの辺は作れない: (${p}, ${q})`)
    const a = Math.min(p, q)
    const b = Math.max(p, q)
    const key = `${a},${b}`
    if (edgeKeys.has(key)) continue
    edgeKeys.add(key)
    edges.push(Object.freeze([a, b] as const))
  }
  edges.sort((x, y) => x[0] - y[0] || x[1] - y[1])

  const adjacency: TileId[][] = Array.from({ length: count }, () => [])
  for (const [a, b] of edges) {
    adjacency[a].push(b)
    adjacency[b].push(a)
  }
  const neighborLists = adjacency.map((list) => Object.freeze(list.sort((x, y) => x - y)))

  const tileIds = Object.freeze(Array.from({ length: count }, (_, i) => i))
  const terrain = new Map<TileId, Terrain>(tileIds.map((id) => [id, terrainList[id]]))
  const layoutMeta = new Map<TileId, LayoutCoord>(tileIds.map((id) => [id, layoutList[id]]))
  const noNeighbors: readonly TileId[] = Object.freeze([])

  return Object.freeze({
    tileIds,
    edges: Object.freeze(edges),
    terrain,
    layoutMeta,
    hasTile,
    neighbors: (id: TileId) => (hasTile(id) ? neighborLists[id] : noNeighbors),
    isAdjacent: (a: TileId, b: TileId) => edgeKeys.has(`${Math.min(a, b)},${Math.max(a, b)}`),
    getTerrain: (id: TileId) => {
      const found = terrain.get(id)
      if (found === undefined) throw new RangeError(`存在しないタイルの地形は取得できない: ${String(id)}`)
      return found
    },
    isPassable: (id: TileId, config: RuleConfig) => {
      const found = terrain.get(id)
      if (found === undefined) return false
      return found === "Land" || (found === "Sea" && config.seaPassable)
    },
  })
}

function assertGridSpec(spec: GridSpec): void {
  if (!Number.isInteger(spec.rows) || !Number.isInteger(spec.cols) || spec.rows < 1 || spec.cols < 1) {
    throw new RangeError(`行数と列数は1以上の整数でなければならない: ${spec.rows}x${spec.cols}`)
  }
  if (spec.terrain.length !== spec.rows * spec.cols) {
    throw new RangeError(`地形配列の長さ ${spec.terrain.length} が ${spec.rows}x${spec.cols} と一致しない`)
  }
}

/** 行×列の正方形4近傍グラフ。タイルID = row * cols + col。 */
export function buildSquare4Grid(spec: GridSpec): MapGraph {
  assertGridSpec(spec)
  const edges: [TileId, TileId][] = []
  const layout: LayoutCoord[] = []
  for (let row = 0; row < spec.rows; row++) {
    for (let col = 0; col < spec.cols; col++) {
      const id = row * spec.cols + col
      if (col + 1 < spec.cols) edges.push([id, id + 1])
      if (row + 1 < spec.rows) edges.push([id, id + spec.cols])
      layout.push({ x: col, y: row, kind: "square4", col, row })
    }
  }
  return createGraph(spec.terrain, edges, layout)
}

/** 行×列のヘクス6近傍グラフ（オフセット座標、pointy-top）。タイルID = row * cols + col。 */
export function buildHexGrid(spec: HexGridSpec): MapGraph {
  if (spec.offset !== "odd-r" && spec.offset !== "even-r") {
    throw new RangeError(`未知のオフセット方式: ${String(spec.offset)}`)
  }
  assertGridSpec(spec)
  const shiftedParity = spec.offset === "odd-r" ? 1 : 0
  const isShifted = (row: number): boolean => row % 2 === shiftedParity
  const edges: [TileId, TileId][] = []
  const layout: LayoutCoord[] = []
  for (let row = 0; row < spec.rows; row++) {
    for (let col = 0; col < spec.cols; col++) {
      const id = row * spec.cols + col
      if (col + 1 < spec.cols) edges.push([id, id + 1])
      if (row + 1 < spec.rows) {
        // ずらした行は下の行の col と col+1、ずらさない行は col-1 と col に接する。
        const below = isShifted(row) ? [col, col + 1] : [col - 1, col]
        for (const c of below) {
          if (c >= 0 && c < spec.cols) edges.push([id, (row + 1) * spec.cols + c])
        }
      }
      layout.push({
        x: col + (isShifted(row) ? 0.5 : 0),
        y: (row * Math.sqrt(3)) / 2,
        kind: "hex",
        col,
        row,
      })
    }
  }
  return createGraph(spec.terrain, edges, layout)
}

/** 辺を明示した任意の隣接グラフ（一列や十字など）。 */
export function buildCustomGraph(spec: CustomGraphSpec): MapGraph {
  if (spec.layout !== undefined && spec.layout.length !== spec.terrain.length) {
    throw new RangeError(`layout の長さ ${spec.layout.length} が地形配列の長さ ${spec.terrain.length} と一致しない`)
  }
  const layout: LayoutCoord[] = spec.terrain.map((_, id) => {
    const { col, row } = spec.layout?.[id] ?? { col: id, row: 0 }
    return { x: col, y: row, kind: "square4", col, row }
  })
  return createGraph(spec.terrain, spec.edges, layout)
}

export interface BoardPreset {
  readonly boardId: BoardId
  readonly label: string
  readonly graph: MapGraph
  readonly capitals: Readonly<Record<PlayerId, TileId>>
  /** 全タイルの初期領有。領有なしは null。 */
  readonly initialOwners: ReadonlyMap<TileId, PlayerId | null>
  /** 部隊IDごとの初期位置。 */
  readonly initialUnits: Readonly<Record<UnitId, TileId>>
  /**
   * 盤面の対称写像（A の初期配置を B の初期配置へ写す）。P-08 の勢力入れ替えに使う。
   * 勢力を入れ替える対称写像が存在しない盤面は null。
   */
  readonly mirrorMap: ReadonlyMap<TileId, TileId> | null
}

const L: Terrain = "Land"
const S: Terrain = "Sea"
const M: Terrain = "Mountain"

function ownersFrom(
  count: number,
  owned: Readonly<Partial<Record<PlayerId, readonly TileId[]>>>,
): ReadonlyMap<TileId, PlayerId | null> {
  const owners = new Map<TileId, PlayerId | null>(Array.from({ length: count }, (_, id) => [id, null]))
  for (const player of ["A", "B"] as const) {
    for (const id of owned[player] ?? []) owners.set(id, player)
  }
  return owners
}

/** 点対称（t → count-1-t）の写像。 */
function reflection(count: number): ReadonlyMap<TileId, TileId> {
  return new Map(Array.from({ length: count }, (_, id) => [id, count - 1 - id]))
}

function preset(p: BoardPreset): BoardPreset {
  Object.freeze(p.capitals)
  Object.freeze(p.initialUnits)
  return Object.freeze(p)
}

// 7マスの一列: 海 A 陸 陸 陸 B 海（formal LINE7）。
const LINEAR7 = preset({
  boardId: "linear7",
  label: "7マスの一列",
  graph: buildCustomGraph({
    terrain: [S, L, L, L, L, L, S],
    edges: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6]],
  }),
  capitals: { A: 1, B: 5 },
  initialOwners: ownersFrom(7, { A: [1, 2], B: [4, 5] }),
  initialUnits: { A0: 1, A1: 2, B0: 5, B1: 4 },
  mirrorMap: reflection(7),
})

// 2×4: 上段 海 陸 A領 A首都 / 下段 B首都 B領 陸 海（formal BOARD_2X4）。
const TERRAIN_2X4: readonly Terrain[] = [S, L, L, L, L, L, L, S]
const SETUP_2X4 = {
  capitals: { A: 3, B: 4 },
  initialOwners: ownersFrom(8, { A: [2, 3], B: [4, 5] }),
  initialUnits: { A0: 3, A1: 2, B0: 4, B1: 5 },
} as const

const GRID2X4_SQUARE4 = preset({
  boardId: "grid2x4_square4",
  label: "2×4 正方形4近傍",
  graph: buildSquare4Grid({ rows: 2, cols: 4, terrain: TERRAIN_2X4 }),
  ...SETUP_2X4,
  capitals: { ...SETUP_2X4.capitals },
  initialUnits: { ...SETUP_2X4.initialUnits },
  mirrorMap: reflection(8),
})

// odd-r の2行ヘクスは180度回転で自分に重なるので、点対称の写像がそのまま使える。
const GRID2X4_HEX = preset({
  boardId: "grid2x4_hex",
  label: "2×4 ヘクス6近傍",
  graph: buildHexGrid({ rows: 2, cols: 4, terrain: TERRAIN_2X4, offset: "odd-r" }),
  ...SETUP_2X4,
  capitals: { ...SETUP_2X4.capitals },
  initialUnits: { ...SETUP_2X4.initialUnits },
  mirrorMap: reflection(8),
})

// 3×3: 山 海 A首都 / 陸 陸 陸 / B首都 海 山。
// 初期部隊は首都とその隣の自国領（A: 2と5、B: 6と3）。A領は 2・5、B領は 3・6。
const TERRAIN_3X3: readonly Terrain[] = [M, S, L, L, L, L, L, S, M]
const SETUP_3X3 = {
  capitals: { A: 2, B: 6 },
  initialOwners: ownersFrom(9, { A: [2, 5], B: [3, 6] }),
  initialUnits: { A0: 2, A1: 5, B0: 6, B1: 3 },
} as const

const GRID3X3_SQUARE4 = preset({
  boardId: "grid3x3_square4",
  label: "3×3 正方形4近傍",
  graph: buildSquare4Grid({ rows: 3, cols: 3, terrain: TERRAIN_3X3 }),
  ...SETUP_3X3,
  capitals: { ...SETUP_3X3.capitals },
  initialUnits: { ...SETUP_3X3.initialUnits },
  mirrorMap: reflection(9),
})

// 3行のヘクスは奇数行（または偶数行）だけがずれるので180度回転では重ならず、
// 首都2と6の隣接数が違う（odd-r: 3と2）。勢力を入れ替える対称写像は存在しない。
const GRID3X3_HEX = preset({
  boardId: "grid3x3_hex",
  label: "3×3 ヘクス6近傍",
  graph: buildHexGrid({ rows: 3, cols: 3, terrain: TERRAIN_3X3, offset: "odd-r" }),
  ...SETUP_3X3,
  capitals: { ...SETUP_3X3.capitals },
  initialUnits: { ...SETUP_3X3.initialUnits },
  mirrorMap: null,
})

// 5マスの十字（formal CROSS）。単体テスト専用。中心0がBの首都で、途中マスだけの交差（#5）を作れる。
const CROSS5 = preset({
  boardId: "cross5",
  label: "5マスの十字（テスト用）",
  graph: buildCustomGraph({
    terrain: [L, L, L, L, L],
    edges: [[0, 1], [0, 2], [0, 3], [0, 4]],
    layout: [{ col: 1, row: 1 }, { col: 0, row: 1 }, { col: 1, row: 0 }, { col: 2, row: 1 }, { col: 1, row: 2 }],
  }),
  capitals: { A: 1, B: 0 },
  initialOwners: ownersFrom(5, { A: [1], B: [0, 4] }),
  initialUnits: { A0: 1, A1: 2, B0: 0, B1: 4 },
  mirrorMap: null,
})

export const BOARD_PRESETS: Readonly<Record<BoardId, BoardPreset>> = Object.freeze({
  linear7: LINEAR7,
  grid2x4_square4: GRID2X4_SQUARE4,
  grid2x4_hex: GRID2X4_HEX,
  grid3x3_square4: GRID3X3_SQUARE4,
  grid3x3_hex: GRID3X3_HEX,
  cross5: CROSS5,
})

export function getBoardPreset(boardId: BoardId): BoardPreset {
  return BOARD_PRESETS[boardId]
}

const swapped = (owner: PlayerId | null): PlayerId | null => (owner === null ? null : owner === "A" ? "B" : "A")

/**
 * mirrorMap が、辺・地形・首都・領有・初期部隊を A と B で入れ替える全単射かどうか。
 * mirrorMap が null の盤面は false。
 */
export function isMirrorSymmetric(board: BoardPreset): boolean {
  const mirror = board.mirrorMap
  if (mirror === null) return false
  const { graph } = board
  const image = graph.tileIds.map((id) => mirror.get(id))
  if (image.some((id) => id === undefined || !graph.hasTile(id))) return false
  if (new Set(image).size !== graph.tileIds.length) return false
  const m = (id: TileId): TileId => mirror.get(id) as TileId

  if (!graph.edges.every(([a, b]) => graph.isAdjacent(m(a), m(b)))) return false
  if (!graph.tileIds.every((id) => graph.getTerrain(id) === graph.getTerrain(m(id)))) return false
  if (m(board.capitals.A) !== board.capitals.B || m(board.capitals.B) !== board.capitals.A) return false
  if (!graph.tileIds.every((id) => board.initialOwners.get(m(id)) === swapped(board.initialOwners.get(id) ?? null))) {
    return false
  }
  return UNIT_IDS.every((unitId) => {
    const partner: UnitId = unitId.startsWith("A") ? (`B${unitId[1]}` as UnitId) : (`A${unitId[1]}` as UnitId)
    return m(board.initialUnits[unitId]) === board.initialUnits[partner]
  })
}
