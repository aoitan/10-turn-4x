// 座標に依存しない隣接グラフと、固定盤面プリセット（v0.3 はヘクス一本化）。
// エンジンのロジックは neighbors / isAdjacent / getTerrain / isPassable だけを使う。
// layoutMeta は UI の描画位置のためのメタデータで、ロジックは参照しない。
import type { ResourceVariant, RuleConfig } from "./ruleset.ts"
import type { BoardId, LandFeature, LayoutCoord, PlayerId, Terrain, TileId, UnitId } from "./types.ts"
import { UNIT_IDS } from "./types.ts"

export interface MapGraph {
  readonly tileIds: readonly TileId[]
  /** 無向辺。小さいIDを先頭にそろえ、重複を除いて昇順に並べる。 */
  readonly edges: readonly (readonly [TileId, TileId])[]
  readonly terrain: ReadonlyMap<TileId, Terrain>
  /** 陸マスの特徴。陸以外は Plain。 */
  readonly landFeatures: ReadonlyMap<TileId, LandFeature>
  /** UI専用。エンジンのロジックは参照しない。 */
  readonly layoutMeta: ReadonlyMap<TileId, LayoutCoord>
  hasTile(id: TileId): boolean
  /** 昇順。存在しないタイルは空。 */
  neighbors(id: TileId): readonly TileId[]
  isAdjacent(a: TileId, b: TileId): boolean
  /** 存在しないタイルは RangeError（先に hasTile で確かめる）。 */
  getTerrain(id: TileId): Terrain
  /** 陸マスの特徴。非陸は Plain。存在しないタイルは RangeError。 */
  getLandFeature(id: TileId): LandFeature
  /** 陸は通行可、山は不可、海は config.seaPassable。存在しないタイルは不可。 */
  isPassable(id: TileId, config: RuleConfig): boolean
  /** 全タイル辺を辿った最短距離がちょうど 2 か（山・海越しを含む）。 */
  isDistanceTwo(a: TileId, b: TileId): boolean
  /** 距離ちょうど 2 の全タイルを昇順で返す。存在しないタイルは空。 */
  tilesAtDistanceTwo(id: TileId): readonly TileId[]
  /** 陸は常に可、海は config.seaPassable か canEnterSea のとき可、山・存在しないタイルは不可。 */
  isPassableFor(id: TileId, config: RuleConfig, canEnterSea: boolean): boolean
}

export interface GridSpec {
  readonly rows: number
  readonly cols: number
  /** row-major。添字がそのままタイルID。 */
  readonly terrain: readonly Terrain[]
  /** 省略時はすべて Plain。陸以外のマスは Plain でなければならない。 */
  readonly landFeatures?: readonly LandFeature[]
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
  readonly landFeatures?: readonly LandFeature[]
  /** 省略すると一列（row 0）に並べる。 */
  readonly layout?: readonly { readonly col: number; readonly row: number }[]
}

function createGraph(
  terrainList: readonly Terrain[],
  rawEdges: readonly (readonly [TileId, TileId])[],
  layoutList: readonly LayoutCoord[],
  featureList: readonly LandFeature[] | undefined,
): MapGraph {
  const count = terrainList.length
  if (featureList !== undefined) {
    if (featureList.length !== count) {
      throw new RangeError(`landFeatures の長さ ${featureList.length} が地形配列の長さ ${count} と一致しない`)
    }
    featureList.forEach((feature, id) => {
      if (terrainList[id] !== "Land" && feature !== "Plain") {
        throw new RangeError(`陸以外のマス ${id} に特徴 ${feature} は置けない`)
      }
    })
  }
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
  const landFeatures = new Map<TileId, LandFeature>(tileIds.map((id) => [id, featureList?.[id] ?? "Plain"]))
  const layoutMeta = new Map<TileId, LayoutCoord>(tileIds.map((id) => [id, layoutList[id]]))
  const noNeighbors: readonly TileId[] = Object.freeze([])
  const isAdjacent = (a: TileId, b: TileId): boolean => edgeKeys.has(`${Math.min(a, b)},${Math.max(a, b)}`)
  const isDistanceTwo = (a: TileId, b: TileId): boolean =>
    hasTile(a) && hasTile(b) && a !== b && !isAdjacent(a, b) && neighborLists[a].some((mid) => isAdjacent(mid, b))
  const distanceTwoLists = tileIds.map((id) => Object.freeze(tileIds.filter((other) => isDistanceTwo(id, other))))

  return Object.freeze({
    tileIds,
    edges: Object.freeze(edges),
    terrain,
    landFeatures,
    layoutMeta,
    hasTile,
    neighbors: (id: TileId) => (hasTile(id) ? neighborLists[id] : noNeighbors),
    isAdjacent,
    isDistanceTwo,
    tilesAtDistanceTwo: (id: TileId) => (hasTile(id) ? distanceTwoLists[id] : noNeighbors),
    isPassableFor: (id: TileId, config: RuleConfig, canEnterSea: boolean) => {
      const found = terrain.get(id)
      if (found === undefined) return false
      return found === "Land" || (found === "Sea" && (config.seaPassable || canEnterSea))
    },
    getTerrain: (id: TileId) => {
      const found = terrain.get(id)
      if (found === undefined) throw new RangeError(`存在しないタイルの地形は取得できない: ${String(id)}`)
      return found
    },
    getLandFeature: (id: TileId) => {
      const found = landFeatures.get(id)
      if (found === undefined) throw new RangeError(`存在しないタイルの特徴は取得できない: ${String(id)}`)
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
  return createGraph(spec.terrain, edges, layout, spec.landFeatures)
}

/** 辺を明示した任意の隣接グラフ（テスト用）。layoutMeta の kind は常に hex。 */
export function buildCustomGraph(spec: CustomGraphSpec): MapGraph {
  if (spec.layout !== undefined && spec.layout.length !== spec.terrain.length) {
    throw new RangeError(`layout の長さ ${spec.layout.length} が地形配列の長さ ${spec.terrain.length} と一致しない`)
  }
  const layout: LayoutCoord[] = spec.terrain.map((_, id) => {
    const { col, row } = spec.layout?.[id] ?? { col: id, row: 0 }
    return { x: col, y: row, kind: "hex", col, row }
  })
  return createGraph(spec.terrain, spec.edges, layout, spec.landFeatures)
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
  /** 盤面既定の資源バリエーション（useBoardDefaultResourceVariants=true かつ明示指定が空のとき適用）。 */
  readonly defaultResourceVariants?: Readonly<Record<TileId, ResourceVariant>>
}

const L: Terrain = "Land"
const S: Terrain = "Sea"
const M: Terrain = "Mountain"

const P: LandFeature = "Plain"
const F: LandFeature = "Forest"
const H: LandFeature = "Hill"
const R: LandFeature = "Resource"
const U: LandFeature = "Ruins"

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

// 2×4: 行0 海 陸 A領 A首都 / 行1 B首都 B領 陸 海（formal BOARD_2X4_HEX）。
// odd-r の2行ヘクスは180度回転で自分に重なるので、点対称の写像がそのまま使える。
const GRID2X4_HEX = preset({
  boardId: "grid2x4_hex",
  label: "2×4 ヘクス6近傍",
  graph: buildHexGrid({ rows: 2, cols: 4, terrain: [S, L, L, L, L, L, L, S], offset: "odd-r" }),
  capitals: { A: 3, B: 4 },
  initialOwners: ownersFrom(8, { A: [2, 3], B: [4, 5] }),
  initialUnits: { A0: 3, A1: 2, B0: 4, B1: 5 },
  mirrorMap: reflection(8),
})

// 3×3: 山 海 A首都 / 陸 陸 陸 / B首都 海 山。
// 3行のヘクスは180度回転では重ならず、首都2と6の隣接数が違うので対称写像は存在しない。
const GRID3X3_HEX = preset({
  boardId: "grid3x3_hex",
  label: "3×3 ヘクス6近傍",
  graph: buildHexGrid({ rows: 3, cols: 3, terrain: [M, S, L, L, L, L, L, S, M], offset: "odd-r" }),
  capitals: { A: 2, B: 6 },
  initialOwners: ownersFrom(9, { A: [2, 5], B: [3, 6] }),
  initialUnits: { A0: 2, A1: 5, B0: 6, B1: 3 },
  mirrorMap: null,
})

// 4×5: 海2・山2を点対称に置いた20マス。両首都（5と14）の間に山6・13を挟み、複数ルートで進軍できる。
//   行0:  L L L L S      (0-4)
//   行1:   L M L L L     (5-9)   5=A首都
//   行2:  L L L M L      (10-14) 14=B首都
//   行3:   S L L L L     (15-19)
const GRID4X5_HEX = preset({
  boardId: "grid4x5_hex",
  label: "4×5 ヘクス6近傍",
  graph: buildHexGrid({
    rows: 4,
    cols: 5,
    terrain: [L, L, L, L, S, L, M, L, L, L, L, L, L, M, L, S, L, L, L, L],
    offset: "odd-r",
  }),
  capitals: { A: 5, B: 14 },
  initialOwners: ownersFrom(20, { A: [0, 5, 10], B: [9, 14, 19] }),
  initialUnits: { A0: 5, A1: 10, B0: 14, B1: 9 },
  mirrorMap: reflection(20),
})

/** 上下鏡映 (r, c) -> (rows-1-r, c)。odd-r の奇数行盤面ではこれがグラフ自己同型になる（M3-06）。 */
function verticalMirror(rows: number, cols: number): ReadonlyMap<TileId, TileId> {
  const map = new Map<TileId, TileId>()
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) map.set(r * cols + c, (rows - 1 - r) * cols + c)
  return map
}

// 7×7: 内海＋半島型。上下鏡映 (r,c)->(6-r,c) で A と B が重なる（49マス）。
//   行0:  L L L L L L L      (0-6)   3=A首都
//   行1:   L L L S L L L     (7-13)  海10
//   行2:  L M L L L M L      (14-20) 山15,19
//   行3:   L S S S S S L     (21-27) 内海22-26。両端の陸が回廊
//   行4〜6 は行2〜0 の鏡映。45=B首都
// 陸の特徴（森・丘・資源・遺跡）は docs/m4a-domestic-terrain-plan.md §3 の配置。
const GRID7X7_HEX = preset({
  boardId: "grid7x7_hex",
  label: "7×7 ヘクス6近傍（内海）",
  graph: buildHexGrid({
    rows: 7,
    cols: 7,
    terrain: [
      ...[L, L, L, L, L, L, L],
      ...[L, L, L, S, L, L, L],
      ...[L, M, L, L, L, M, L],
      ...[L, S, S, S, S, S, L],
      ...[L, M, L, L, L, M, L],
      ...[L, L, L, S, L, L, L],
      ...[L, L, L, L, L, L, L],
    ],
    landFeatures: [
      ...[P, R, P, P, F, P, H],
      ...[U, F, P, P, H, R, P],
      ...[F, P, H, P, F, P, R],
      ...[U, P, P, P, P, P, H],
      ...[F, P, H, P, F, P, R],
      ...[U, F, P, P, H, R, P],
      ...[P, R, P, P, F, P, H],
    ],
    offset: "odd-r",
  }),
  capitals: { A: 3, B: 45 },
  initialOwners: ownersFrom(49, { A: [2, 3, 9], B: [37, 44, 45] }),
  initialUnits: { A0: 3, A1: 2, B0: 45, B1: 44 },
  mirrorMap: verticalMirror(7, 7),
})

// 6×6: 中央 2 行は両端だけが陸路。点対称 t -> 35-t（36 マス、M8a で本番昇格）。
//   行0:  L L L L L L      (0-5)   2=A首都
//   行1:   L L L S L L     (6-11)  海9
//   行2:  L M S S M L      (12-17) 中央内海14-15・山13,16
//   行3〜5 は行2〜0 の点対称（33=B首都）。
const G6_TERRAIN_TOP: readonly Terrain[] = [...[L, L, L, L, L, L], ...[L, L, L, S, L, L], ...[L, M, S, S, M, L]]
const G6_FEATURE_TOP: readonly LandFeature[] = [...[P, R, P, F, P, H], ...[U, F, P, P, H, R], ...[F, P, P, P, P, U]]
const GRID6X6_HEX = preset({
  boardId: "grid6x6_hex",
  label: "6×6 ヘクス6近傍（内海・中規模）",
  graph: buildHexGrid({
    rows: 6,
    cols: 6,
    terrain: [...G6_TERRAIN_TOP, ...[...G6_TERRAIN_TOP].reverse()],
    landFeatures: [...G6_FEATURE_TOP, ...[...G6_FEATURE_TOP].reverse()],
    offset: "odd-r",
  }),
  capitals: { A: 2, B: 33 },
  initialOwners: ownersFrom(36, { A: [1, 2, 8], B: [27, 33, 34] }),
  initialUnits: { A0: 2, A1: 1, B0: 33, B1: 34 },
  mirrorMap: reflection(36),
  defaultResourceVariants: Object.freeze({
    1: "iron_recruit_0t",
    34: "iron_recruit_0t",
    11: "ore_front",
    24: "ore_front",
  }),
})

export const BOARD_PRESETS: Readonly<Record<BoardId, BoardPreset>> = Object.freeze({
  grid2x4_hex: GRID2X4_HEX,
  grid3x3_hex: GRID3X3_HEX,
  grid4x5_hex: GRID4X5_HEX,
  grid6x6_hex: GRID6X6_HEX,
  grid7x7_hex: GRID7X7_HEX,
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
  if (!graph.tileIds.every((id) => graph.getLandFeature(id) === graph.getLandFeature(m(id)))) return false
  const rv = board.defaultResourceVariants
  if (rv !== undefined && !graph.tileIds.every((id) => (rv[id] ?? null) === (rv[m(id)] ?? null))) return false
  if (m(board.capitals.A) !== board.capitals.B || m(board.capitals.B) !== board.capitals.A) return false
  if (!graph.tileIds.every((id) => board.initialOwners.get(m(id)) === swapped(board.initialOwners.get(id) ?? null))) {
    return false
  }
  return UNIT_IDS.every((unitId) => {
    const partner: UnitId = unitId.startsWith("A") ? (`B${unitId[1]}` as UnitId) : (`A${unitId[1]}` as UnitId)
    return m(board.initialUnits[unitId]) === board.initialUnits[partner]
  })
}
