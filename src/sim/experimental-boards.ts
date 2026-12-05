// M7b-01: 研究用の実験盤面（5×5・6×6・10×10）。本番の BOARD_IDS（4 盤面固定）・BOARD_PRESETS とは分離して、
// シミュレータ（SimBoardId）と scripts/balance-research/ だけから使う。src/core/types.ts・src/core/map-graph.ts は変更しない。
// 純粋な定数と関数だけ。IO・時刻・乱数に依存しない。
import { buildHexGrid, getBoardPreset } from "../core/map-graph.ts"
import type { BoardPreset } from "../core/map-graph.ts"
import { BOARD_IDS } from "../core/types.ts"
import type { BoardId, LandFeature, PlayerId, Terrain, TileId } from "../core/types.ts"

export const EXPERIMENTAL_BOARD_IDS = ["grid5x5_hex", "grid6x6_hex", "grid10x10_hex"] as const
export type ExperimentalBoardId = (typeof EXPERIMENTAL_BOARD_IDS)[number]
export type SimBoardId = BoardId | ExperimentalBoardId

export const SIM_BOARD_IDS: readonly SimBoardId[] = Object.freeze([...BOARD_IDS, ...EXPERIMENTAL_BOARD_IDS])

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

/** 上下鏡映 (r, c) -> (rows-1-r, c)。odd-r の奇数行盤面ではこれがグラフ自己同型になる（M3-06）。 */
function verticalMirror(rows: number, cols: number): ReadonlyMap<TileId, TileId> {
  const map = new Map<TileId, TileId>()
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) map.set(r * cols + c, (rows - 1 - r) * cols + c)
  return map
}

type ExperimentalPresetSpec = Omit<BoardPreset, "boardId"> & { readonly boardId: ExperimentalBoardId }

/** BoardPreset.boardId は本番 BoardId 型のため、実験盤面の識別子は型だけ通して持たせる（実行時の値は実験盤面 ID）。 */
function preset(p: ExperimentalPresetSpec): BoardPreset {
  const out = { ...p, boardId: p.boardId as unknown as BoardId }
  Object.freeze(out.capitals)
  Object.freeze(out.initialUnits)
  return Object.freeze(out)
}

// 10×10: 7×7 の内海型を広げた 100 マス。点対称 t -> 99-t（行数が偶数なので上下鏡映ではなく 180 度回転）。
//   上半分（行 0〜4）を定義し、下半分はその点対称。行 4・5 が内海で、両端（40↔50、49↔59）だけが陸路。
const G10_TERRAIN_TOP: readonly Terrain[] = [
  ...[L, L, L, L, L, L, L, L, L, L],
  ...[L, L, L, L, S, L, L, L, L, L],
  ...[L, M, L, L, L, L, L, M, L, L],
  ...[L, L, L, M, L, L, L, L, L, L],
  ...[L, S, S, S, S, S, S, S, S, L],
]
const G10_FEATURE_TOP: readonly LandFeature[] = [
  ...[P, R, P, F, P, H, P, F, R, P],
  ...[U, F, P, H, P, P, R, P, F, H],
  ...[F, P, H, P, R, P, F, P, P, U],
  ...[P, R, F, P, P, H, P, F, R, P],
  ...[U, P, P, P, P, P, P, P, P, H],
]
const GRID10X10_HEX = preset({
  boardId: "grid10x10_hex",
  label: "10×10 ヘクス6近傍（内海・実験）",
  graph: buildHexGrid({
    rows: 10,
    cols: 10,
    terrain: [...G10_TERRAIN_TOP, ...[...G10_TERRAIN_TOP].reverse()],
    landFeatures: [...G10_FEATURE_TOP, ...[...G10_FEATURE_TOP].reverse()],
    offset: "odd-r",
  }),
  capitals: { A: 4, B: 95 },
  initialOwners: ownersFrom(100, { A: [3, 4, 13], B: [86, 95, 96] }),
  initialUnits: { A0: 4, A1: 3, B0: 95, B1: 96 },
  mirrorMap: reflection(100),
})

// 5×5: 中央行は両端だけが陸路。上下鏡映 (r,c)->(4-r,c)。
const GRID5X5_HEX = preset({
  boardId: "grid5x5_hex",
  label: "5×5 ヘクス6近傍（実験）",
  graph: buildHexGrid({
    rows: 5,
    cols: 5,
    terrain: [
      ...[L, L, L, L, L],
      ...[L, L, L, S, L],
      ...[L, M, S, M, L],
      ...[L, L, L, S, L],
      ...[L, L, L, L, L],
    ],
    landFeatures: [
      ...[P, R, P, F, H],
      ...[U, F, P, P, R],
      ...[U, P, P, P, R],
      ...[U, F, P, P, R],
      ...[P, R, P, F, H],
    ],
    offset: "odd-r",
  }),
  capitals: { A: 2, B: 22 },
  initialOwners: ownersFrom(25, { A: [1, 2, 7], B: [21, 22, 17] }),
  initialUnits: { A0: 2, A1: 1, B0: 22, B1: 21 },
  mirrorMap: verticalMirror(5, 5),
})

// 6×6: 中央 2 行は両端だけが陸路。点対称 t -> 35-t。
const G6_TERRAIN_TOP: readonly Terrain[] = [...[L, L, L, L, L, L], ...[L, L, L, S, L, L], ...[L, M, S, S, M, L]]
const G6_FEATURE_TOP: readonly LandFeature[] = [...[P, R, P, F, P, H], ...[U, F, P, P, H, R], ...[F, P, P, P, P, U]]
const GRID6X6_HEX = preset({
  boardId: "grid6x6_hex",
  label: "6×6 ヘクス6近傍（実験）",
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
})

export const EXPERIMENTAL_BOARD_PRESETS: Readonly<Record<ExperimentalBoardId, BoardPreset>> = Object.freeze({
  grid5x5_hex: GRID5X5_HEX,
  grid6x6_hex: GRID6X6_HEX,
  grid10x10_hex: GRID10X10_HEX,
})

export function isExperimentalBoardId(boardId: string): boolean {
  return (EXPERIMENTAL_BOARD_IDS as readonly string[]).includes(boardId)
}

/** 本番盤面なら getBoardPreset、実験盤面なら EXPERIMENTAL_BOARD_PRESETS を返す。 */
export function getSimBoardPreset(boardId: SimBoardId): BoardPreset {
  if (isExperimentalBoardId(boardId)) return EXPERIMENTAL_BOARD_PRESETS[boardId as ExperimentalBoardId]
  return getBoardPreset(boardId as BoardId)
}
