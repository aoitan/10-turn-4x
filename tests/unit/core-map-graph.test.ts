import { describe, expect, it } from "vitest"
import {
  BOARD_PRESETS,
  buildCustomGraph,
  buildHexGrid,
  buildSquare4Grid,
  getBoardPreset,
  isMirrorSymmetric,
} from "../../src/core/map-graph.ts"
import type { BoardPreset, MapGraph } from "../../src/core/map-graph.ts"
import { DEFAULT_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import { BOARD_IDS, UNIT_IDS } from "../../src/core/types.ts"
import type { BoardId, Terrain, TileId } from "../../src/core/types.ts"
import { f1Source, parseFormalBoard } from "./helpers/formal-source.ts"

const L: Terrain = "Land"
const S: Terrain = "Sea"
const M: Terrain = "Mountain"

const edgeKeys = (graph: MapGraph): string[] => graph.edges.map(([a, b]) => `${a}-${b}`).sort()
const terrainOf = (graph: MapGraph): Terrain[] => graph.tileIds.map((id) => graph.getTerrain(id))
const ownersOf = (preset: BoardPreset): (string | null)[] =>
  preset.graph.tileIds.map((id) => preset.initialOwners.get(id) ?? null)
const sortedNeighbors = (graph: MapGraph, id: TileId): TileId[] => [...graph.neighbors(id)].sort((a, b) => a - b)

describe("core/map-graph: buildCustomGraph", () => {
  const path4 = buildCustomGraph({ terrain: [L, L, S, M], edges: [[1, 0], [1, 2], [2, 3]] })

  it("customGraphBasicsTest: タイル・辺・地形・隣接を座標なしで持つ", () => {
    expect(path4.tileIds).toEqual([0, 1, 2, 3])
    expect(path4.terrain.get(2)).toBe("Sea")
    expect(sortedNeighbors(path4, 1)).toEqual([0, 2])
    expect(path4.isAdjacent(0, 1)).toBe(true)
    expect(path4.isAdjacent(1, 0)).toBe(true)
    expect(path4.isAdjacent(0, 2)).toBe(false)
    expect(path4.isAdjacent(0, 0)).toBe(false)
  })

  it("customGraphNormalizesEdgesTest: 辺は小さい方を先頭にそろえ、重複を除く", () => {
    const graph = buildCustomGraph({ terrain: [L, L, L], edges: [[1, 0], [0, 1], [2, 1]] })
    expect(graph.edges).toEqual([[0, 1], [1, 2]])
  })

  it("customGraphNeighborsAreSortedTest: neighbors は昇順で返り、呼び出しごとに同じ", () => {
    const star = buildCustomGraph({ terrain: [L, L, L, L, L], edges: [[0, 4], [0, 2], [0, 1], [0, 3]] })
    expect(star.neighbors(0)).toEqual([1, 2, 3, 4])
    expect(star.neighbors(0)).toEqual(star.neighbors(0))
  })

  it("customGraphGetTerrainRejectsUnknownTileTest: 存在しないタイルの地形は RangeError、hasTile で確かめられる", () => {
    expect(() => path4.getTerrain(9)).toThrow(RangeError)
    expect(() => path4.getTerrain(-1)).toThrow(RangeError)
    expect(path4.hasTile(3)).toBe(true)
    expect(path4.hasTile(4)).toBe(false)
    expect(path4.hasTile(-1)).toBe(false)
    expect(path4.hasTile(1.5)).toBe(false)
  })

  it("customGraphUnknownTileQueriesTest: 存在しないタイルは隣接なし・通行不可として扱う", () => {
    expect(path4.neighbors(9)).toEqual([])
    expect(path4.isAdjacent(0, 9)).toBe(false)
    expect(path4.isPassable(9, DEFAULT_RULE_CONFIG)).toBe(false)
    expect(path4.isPassable(-1, DEFAULT_RULE_CONFIG)).toBe(false)
  })

  it("customGraphRejectsBadEdgesTest: 存在しないタイルへの辺と自己ループは拒否する", () => {
    expect(() => buildCustomGraph({ terrain: [L, L], edges: [[0, 5]] })).toThrow(RangeError)
    expect(() => buildCustomGraph({ terrain: [L, L], edges: [[1, 1]] })).toThrow(RangeError)
  })

  it("customGraphIsImmutableTest: 公開配列は凍結されている", () => {
    expect(Object.isFrozen(path4.tileIds)).toBe(true)
    expect(Object.isFrozen(path4.edges)).toBe(true)
    expect(Object.isFrozen(path4.neighbors(1))).toBe(true)
  })

  it("customGraphDefaultLayoutTest: layout を省略すると一列に並べる（square4 メタデータ）", () => {
    expect(path4.layoutMeta.get(2)).toEqual({ x: 2, y: 0, kind: "square4", col: 2, row: 0 })
  })

  it("customGraphLayoutTest: layout を渡すと col・row がそのまま x・y になる", () => {
    const graph = buildCustomGraph({ terrain: [L, L], edges: [[0, 1]], layout: [{ col: 1, row: 1 }, { col: 0, row: 1 }] })
    expect(graph.layoutMeta.get(0)).toEqual({ x: 1, y: 1, kind: "square4", col: 1, row: 1 })
    expect(graph.layoutMeta.get(1)).toEqual({ x: 0, y: 1, kind: "square4", col: 0, row: 1 })
  })
})

describe("core/map-graph: isPassable（地形と RuleConfig）", () => {
  const graph = buildCustomGraph({ terrain: [L, S, M], edges: [[0, 1], [1, 2]] })
  const seaOpen = createRuleConfig({ seaPassable: true })

  it("passableLandOnlyByDefaultTest: 既定では陸だけが通行可能（海・山は不可）", () => {
    expect(graph.isPassable(0, DEFAULT_RULE_CONFIG)).toBe(true)
    expect(graph.isPassable(1, DEFAULT_RULE_CONFIG)).toBe(false)
    expect(graph.isPassable(2, DEFAULT_RULE_CONFIG)).toBe(false)
  })

  it("passableSeaWhenEnabledTest: seaPassable で海だけが通行可能になり、山は不可のまま", () => {
    expect(graph.isPassable(0, seaOpen)).toBe(true)
    expect(graph.isPassable(1, seaOpen)).toBe(true)
    expect(graph.isPassable(2, seaOpen)).toBe(false)
  })
})

describe("core/map-graph: buildSquare4Grid", () => {
  // 2行×3列:  0 1 2 / 3 4 5
  const grid = buildSquare4Grid({ rows: 2, cols: 3, terrain: [L, L, L, L, L, L] })

  it("square4NeighborsTest: 4近傍（斜めは隣接しない）", () => {
    expect(sortedNeighbors(grid, 0)).toEqual([1, 3])
    expect(sortedNeighbors(grid, 1)).toEqual([0, 2, 4])
    expect(sortedNeighbors(grid, 4)).toEqual([1, 3, 5])
    expect(grid.isAdjacent(0, 4)).toBe(false)
    expect(grid.edges).toHaveLength(7)
  })

  it("square4LayoutTest: layoutMeta は row-major の col・row と x・y を持つ", () => {
    expect(grid.layoutMeta.get(4)).toEqual({ x: 1, y: 1, kind: "square4", col: 1, row: 1 })
    expect([...grid.layoutMeta.values()].every((c) => c.kind === "square4")).toBe(true)
  })

  it("square4RejectsSizeMismatchTest: 地形配列の長さが行×列と違えば RangeError", () => {
    expect(() => buildSquare4Grid({ rows: 2, cols: 3, terrain: [L, L] })).toThrow(RangeError)
    expect(() => buildSquare4Grid({ rows: 0, cols: 3, terrain: [] })).toThrow(RangeError)
  })

  it("square4TerrainTest: 地形は配列の添字がタイルIDになる", () => {
    const g = buildSquare4Grid({ rows: 1, cols: 3, terrain: [S, L, M] })
    expect(terrainOf(g)).toEqual(["Sea", "Land", "Mountain"])
  })
})

describe("core/map-graph: buildHexGrid", () => {
  const all = (n: number): Terrain[] => Array.from({ length: n }, () => L)
  const odd = buildHexGrid({ rows: 3, cols: 3, terrain: all(9), offset: "odd-r" })
  const even = buildHexGrid({ rows: 3, cols: 3, terrain: all(9), offset: "even-r" })

  it("hexOddRNeighborsTest: odd-r は奇数行を右へずらした6近傍", () => {
    expect(sortedNeighbors(odd, 4)).toEqual([1, 2, 3, 5, 7, 8])
    expect(sortedNeighbors(odd, 2)).toEqual([1, 4, 5])
    expect(sortedNeighbors(odd, 6)).toEqual([3, 7])
  })

  it("hexEvenRNeighborsTest: even-r は偶数行を右へずらした6近傍", () => {
    expect(sortedNeighbors(even, 4)).toEqual([0, 1, 3, 5, 6, 7])
    expect(sortedNeighbors(even, 2)).toEqual([1, 5])
    expect(sortedNeighbors(even, 6)).toEqual([3, 4, 7])
  })

  it("hexAdjacencyIsSymmetricTest: 隣接は双方向で、自分自身とは隣接しない", () => {
    for (const graph of [odd, even]) {
      for (const a of graph.tileIds) {
        expect(graph.isAdjacent(a, a)).toBe(false)
        for (const b of graph.neighbors(a)) expect(graph.neighbors(b)).toContain(a)
      }
    }
  })

  it("hexLayoutTest: layoutMeta は kind=hex で、ずらした行の x を半マス進める", () => {
    expect(odd.layoutMeta.get(0)).toMatchObject({ kind: "hex", col: 0, row: 0, x: 0, y: 0 })
    const shifted = odd.layoutMeta.get(3)
    expect(shifted).toMatchObject({ kind: "hex", col: 0, row: 1, x: 0.5 })
    expect(shifted?.y).toBeCloseTo(Math.sqrt(3) / 2, 10)
    expect(even.layoutMeta.get(0)).toMatchObject({ x: 0.5, y: 0 })
    expect(even.layoutMeta.get(3)).toMatchObject({ x: 0 })
  })

  it("hexRejectsBadSpecTest: 地形配列の長さの不一致と未知のオフセットは RangeError", () => {
    expect(() => buildHexGrid({ rows: 3, cols: 3, terrain: all(8), offset: "odd-r" })).toThrow(RangeError)
    expect(() => buildHexGrid({ rows: 3, cols: 3, terrain: all(9), offset: "odd-q" as "odd-r" })).toThrow(RangeError)
  })

  it("hexIsSupersetOfSquare4Test: 同じ盤面ではヘクスの辺は正方形4近傍の辺を含み、より多い", () => {
    const terrain = all(9)
    const square = buildSquare4Grid({ rows: 3, cols: 3, terrain })
    const hex = buildHexGrid({ rows: 3, cols: 3, terrain, offset: "odd-r" })
    const hexEdges = new Set(edgeKeys(hex))
    for (const key of edgeKeys(square)) expect(hexEdges.has(key)).toBe(true)
    expect(hex.edges.length).toBeGreaterThan(square.edges.length)
  })
})

describe("core/map-graph: 固定盤面プリセット（形式モデルとの一致）", () => {
  const source = f1Source()
  const cases: readonly [BoardId, string][] = [
    ["linear7", "LINE7"],
    ["grid2x4_square4", "BOARD_2X4"],
    ["cross5", "CROSS"],
  ]

  for (const [boardId, formalName] of cases) {
    it(`presetMatchesFormalTest: ${boardId} は ${formalName} とタイルID・辺・地形・首都・領有・初期部隊が一致する`, () => {
      const formal = parseFormalBoard(source, formalName)
      const preset = getBoardPreset(boardId)
      expect(preset.graph.tileIds).toEqual(formal.tiles)
      expect(edgeKeys(preset.graph)).toEqual(
        formal.edges.map(([a, b]) => `${Math.min(a, b)}-${Math.max(a, b)}`).sort(),
      )
      expect(terrainOf(preset.graph)).toEqual(formal.terrain)
      expect(preset.capitals).toEqual(formal.capitals)
      expect(ownersOf(preset)).toEqual(formal.territory)
      expect(preset.initialUnits).toEqual(formal.placement)
    })
  }

  it("presetMirrorMatchesFormalTest: linear7 と grid2x4_square4 の mirrorMap は形式モデルの mirror と一致する", () => {
    for (const [boardId, formalName] of [["linear7", "LINE7"], ["grid2x4_square4", "BOARD_2X4"]] as const) {
      const formal = parseFormalBoard(source, formalName)
      const mirror = getBoardPreset(boardId).mirrorMap
      expect(mirror).not.toBeNull()
      expect(formal.tiles.map((t) => mirror?.get(t))).toEqual(formal.mirror)
    }
  })
})

describe("core/map-graph: 固定盤面プリセット（盤面の中身）", () => {
  it("presetCatalogTest: BOARD_PRESETS は BoardId の全6盤面を boardId どおりに持つ", () => {
    expect(Object.keys(BOARD_PRESETS).sort()).toEqual([...BOARD_IDS].sort())
    for (const id of BOARD_IDS) {
      expect(getBoardPreset(id)).toBe(BOARD_PRESETS[id])
      expect(getBoardPreset(id).boardId).toBe(id)
      expect(getBoardPreset(id).label.length).toBeGreaterThan(0)
    }
  })

  it("linear7LayoutTest: linear7 は 海 A 陸 陸 陸 B 海 で、中央だけが空き地", () => {
    const p = getBoardPreset("linear7")
    expect(terrainOf(p.graph)).toEqual([S, L, L, L, L, L, S])
    expect(p.capitals).toEqual({ A: 1, B: 5 })
    expect(ownersOf(p)).toEqual([null, "A", "A", null, "B", "B", null])
    expect(p.initialUnits).toEqual({ A0: 1, A1: 2, B0: 5, B1: 4 })
  })

  it("grid2x4SquareLayoutTest: grid2x4_square4 は 上段 海 陸 A領 A首都 / 下段 B首都 B領 陸 海", () => {
    const p = getBoardPreset("grid2x4_square4")
    expect(terrainOf(p.graph)).toEqual([S, L, L, L, L, L, L, S])
    expect(p.capitals).toEqual({ A: 3, B: 4 })
    expect(ownersOf(p)).toEqual([null, null, "A", "A", "B", "B", null, null])
    expect(p.initialUnits).toEqual({ A0: 3, A1: 2, B0: 4, B1: 5 })
    expect(sortedNeighbors(p.graph, 1)).toEqual([0, 2, 5])
    expect(p.graph.isAdjacent(3, 6)).toBe(false)
  })

  it("grid2x4HexSharesSetupTest: grid2x4_hex は正方形版と地形・首都・領有・初期部隊が同じで、隣接だけが6近傍", () => {
    const sq = getBoardPreset("grid2x4_square4")
    const hex = getBoardPreset("grid2x4_hex")
    expect(hex.graph.tileIds).toEqual(sq.graph.tileIds)
    expect(terrainOf(hex.graph)).toEqual(terrainOf(sq.graph))
    expect(hex.capitals).toEqual(sq.capitals)
    expect(ownersOf(hex)).toEqual(ownersOf(sq))
    expect(hex.initialUnits).toEqual(sq.initialUnits)
    expect([...hex.graph.layoutMeta.values()].every((c) => c.kind === "hex")).toBe(true)
    const hexEdges = new Set(edgeKeys(hex.graph))
    for (const key of edgeKeys(sq.graph)) expect(hexEdges.has(key)).toBe(true)
    expect(hex.graph.edges.length).toBeGreaterThan(sq.graph.edges.length)
    // 斜めの隣接が増える（正方形4近傍では 1-4 は隣接しない）。
    expect(sq.graph.isAdjacent(1, 4)).toBe(false)
    expect(hex.graph.isAdjacent(1, 4)).toBe(true)
  })

  it("grid3x3SquareLayoutTest: grid3x3_square4 は 山 海 A首都 / A領は5・B領は3 / B首都 海 山 の配置で、初期部隊は首都とその隣の自国領", () => {
    const p = getBoardPreset("grid3x3_square4")
    expect(terrainOf(p.graph)).toEqual([M, S, L, L, L, L, L, S, M])
    expect(p.capitals).toEqual({ A: 2, B: 6 })
    expect(ownersOf(p)).toEqual([null, null, "A", "B", null, "A", "B", null, null])
    expect(p.initialUnits).toEqual({ A0: 2, A1: 5, B0: 6, B1: 3 })
    expect(p.graph.isAdjacent(2, 5)).toBe(true)
    expect(p.graph.isAdjacent(6, 3)).toBe(true)
    expect(sortedNeighbors(p.graph, 4)).toEqual([1, 3, 5, 7])
  })

  it("grid3x3HexLayoutTest: grid3x3_hex は 3x3 の地形・首都・領有・初期部隊が正方形版と同じで、A0@2 は隣の 5 を通って動ける", () => {
    const sq = getBoardPreset("grid3x3_square4")
    const hex = getBoardPreset("grid3x3_hex")
    expect(terrainOf(hex.graph)).toEqual(terrainOf(sq.graph))
    expect(hex.capitals).toEqual(sq.capitals)
    expect(ownersOf(hex)).toEqual(ownersOf(sq))
    expect(hex.initialUnits).toEqual(sq.initialUnits)
    expect(hex.graph.isAdjacent(2, 5)).toBe(true)
    expect(hex.graph.isAdjacent(5, 4)).toBe(true)
    // 5 は通行可能な陸なので、2 → 5 → 4 の2マス経路が組める。
    expect(hex.graph.isPassable(5, DEFAULT_RULE_CONFIG)).toBe(true)
    expect(hex.graph.isPassable(4, DEFAULT_RULE_CONFIG)).toBe(true)
    expect(hex.graph.isAdjacent(2, 4)).toBe(true)
  })

  it("grid3x3SeaMountainTest: 3x3 の山は常に通行不可、海は seaPassable のときだけ通行可能", () => {
    const sea = createRuleConfig({ seaPassable: true })
    for (const id of ["grid3x3_square4", "grid3x3_hex"] as const) {
      const { graph } = getBoardPreset(id)
      for (const mountain of [0, 8]) {
        expect(graph.isPassable(mountain, DEFAULT_RULE_CONFIG)).toBe(false)
        expect(graph.isPassable(mountain, sea)).toBe(false)
      }
      for (const water of [1, 7]) {
        expect(graph.isPassable(water, DEFAULT_RULE_CONFIG)).toBe(false)
        expect(graph.isPassable(water, sea)).toBe(true)
      }
    }
  })

  it("cross5LayoutTest: cross5 は中心0にだけ1〜4がつながる十字で、中心がBの首都", () => {
    const p = getBoardPreset("cross5")
    expect(sortedNeighbors(p.graph, 0)).toEqual([1, 2, 3, 4])
    for (const id of [1, 2, 3, 4]) expect(sortedNeighbors(p.graph, id)).toEqual([0])
    expect(p.capitals).toEqual({ A: 1, B: 0 })
    expect(p.initialUnits).toEqual({ A0: 1, A1: 2, B0: 0, B1: 4 })
    // 十字の画面配置: 中心(1,1)、1=左、2=上、3=右、4=下。
    expect(p.graph.layoutMeta.get(0)).toMatchObject({ col: 1, row: 1 })
    expect(p.graph.layoutMeta.get(1)).toMatchObject({ col: 0, row: 1 })
    expect(p.graph.layoutMeta.get(2)).toMatchObject({ col: 1, row: 0 })
    expect(p.graph.layoutMeta.get(3)).toMatchObject({ col: 2, row: 1 })
    expect(p.graph.layoutMeta.get(4)).toMatchObject({ col: 1, row: 2 })
  })

  it("presetsAreConsistentTest: どの盤面も、部隊は通行可能な陸にいて、自国領か首都の上にいる（海は領有されない P-10）", () => {
    for (const id of BOARD_IDS) {
      const p = getBoardPreset(id)
      for (const unitId of UNIT_IDS) {
        const pos = p.initialUnits[unitId]
        expect(p.graph.hasTile(pos)).toBe(true)
        expect(p.graph.isPassable(pos, DEFAULT_RULE_CONFIG)).toBe(true)
      }
      for (const player of ["A", "B"] as const) {
        const cap = p.capitals[player]
        expect(p.graph.getTerrain(cap)).toBe("Land")
        expect(p.initialOwners.get(cap)).toBe(player)
      }
      for (const [tile, owner] of p.initialOwners) {
        if (owner !== null) expect(p.graph.getTerrain(tile)).toBe("Land")
      }
      // 初期部隊が同じマスに重ならない（P-01）。
      expect(new Set(UNIT_IDS.map((u) => p.initialUnits[u])).size).toBe(UNIT_IDS.length)
    }
  })

  it("presetsAreImmutableTest: プリセットと辺の配列は凍結されている", () => {
    for (const id of BOARD_IDS) {
      const p = getBoardPreset(id)
      expect(Object.isFrozen(p)).toBe(true)
      expect(Object.isFrozen(p.initialUnits)).toBe(true)
      expect(Object.isFrozen(p.capitals)).toBe(true)
      expect(Object.isFrozen(p.graph.edges)).toBe(true)
    }
  })
})

describe("core/map-graph: 盤面の対称写像（P-08 の前提）", () => {
  it("mirrorSymmetricBoardsTest: 対称な盤面は mirrorMap が辺・地形・首都・領有・初期部隊を A と B で入れ替える", () => {
    for (const id of ["linear7", "grid2x4_square4", "grid2x4_hex", "grid3x3_square4"] as const) {
      const p = getBoardPreset(id)
      expect(p.mirrorMap).not.toBeNull()
      expect(isMirrorSymmetric(p)).toBe(true)
    }
    const l7 = getBoardPreset("linear7").mirrorMap
    expect(l7?.get(1)).toBe(5)
    expect(l7?.get(3)).toBe(3)
    expect(getBoardPreset("grid3x3_square4").mirrorMap?.get(2)).toBe(6)
  })

  it("mirrorAsymmetricBoardsTest: 6近傍の3x3と十字は、勢力を入れ替える対称写像が存在しないので mirrorMap は null", () => {
    // 3x3 のヘクスは首都2の隣接数と首都6の隣接数が違う（odd-r: 3と2、even-r: 2と3）。
    expect(getBoardPreset("grid3x3_hex").mirrorMap).toBeNull()
    expect(getBoardPreset("cross5").mirrorMap).toBeNull()
    expect(isMirrorSymmetric(getBoardPreset("grid3x3_hex"))).toBe(false)
    expect(isMirrorSymmetric(getBoardPreset("cross5"))).toBe(false)
  })

  it("mirrorCheckRejectsBrokenMapTest: 写像が壊れていれば isMirrorSymmetric は false を返す", () => {
    const base = getBoardPreset("linear7")
    const broken: BoardPreset = { ...base, mirrorMap: new Map([...(base.mirrorMap ?? [])].map(([k, v]) => [k, k === 3 ? 2 : v])) }
    expect(isMirrorSymmetric(broken)).toBe(false)
  })
})
