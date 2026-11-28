import { describe, expect, it } from "vitest"
import * as mapGraph from "../../src/core/map-graph.ts"
import { BOARD_PRESETS, buildCustomGraph, buildHexGrid, isMirrorSymmetric } from "../../src/core/map-graph.ts"

import { countOwnedTiles, evaluateCapitalFall, evaluateTurnLimitVp } from "../../src/core/victory.ts"
import { BOARD_IDS } from "../../src/core/types.ts"
import type { PlayerId, TileId, TileState } from "../../src/core/types.ts"
import { f1TurnTypesSource } from "./helpers/t02a-formal.ts"
import { createM3RuleConfig } from "./helpers/m3-config.ts"

const config = createM3RuleConfig()

describe("map-graph (hex only)", () => {
  it("正方形ビルダーは存在しない", () => {
    expect("buildSquare4Grid" in mapGraph).toBe(false)
  })
  it("プリセットは3種で全て hex、陸が連結", () => {
    expect(Object.keys(BOARD_PRESETS).sort()).toEqual([...BOARD_IDS].sort())
    for (const board of Object.values(BOARD_PRESETS)) {
      const land = board.graph.tileIds.filter((t) => board.graph.getTerrain(t) === "Land")
      const seen = new Set<TileId>([land[0]])
      const queue = [land[0]]
      while (queue.length > 0) {
        for (const n of board.graph.neighbors(queue.pop() as TileId)) {
          if (board.graph.getTerrain(n) === "Land" && !seen.has(n)) { seen.add(n); queue.push(n) }
        }
      }
      expect(seen.size).toBe(land.length)
      expect(board.graph.layoutMeta.get(0)?.kind).toBe("hex")
      for (const u of Object.values(board.initialUnits)) expect(board.graph.getTerrain(u)).toBe("Land")
    }
  })
  it("海・山は通行不可、seaPassable で海だけ解禁", () => {
    const g = BOARD_PRESETS.grid2x4_hex.graph
    expect(g.isPassable(0, config)).toBe(false)
    expect(g.isPassable(0, createM3RuleConfig({ seaPassable: true }))).toBe(true)
    expect(BOARD_PRESETS.grid3x3_hex.graph.isPassable(0, createM3RuleConfig({ seaPassable: true }))).toBe(false)
  })
  it("対称盤面は isMirrorSymmetric、3x3 は非対称", () => {
    expect(isMirrorSymmetric(BOARD_PRESETS.grid2x4_hex)).toBe(true)
    expect(isMirrorSymmetric(BOARD_PRESETS.grid4x5_hex)).toBe(true)
    expect(isMirrorSymmetric(BOARD_PRESETS.grid3x3_hex)).toBe(false)
  })
  it("grid2x4_hex は formal の BOARD_2X4_HEX の辺・地形・配置と一致", () => {
    const src = f1TurnTypesSource()
    const edgeText = /edges: Set\(([\s\S]*?)\n\s*\),\n\s*terrain/.exec(src)?.[1] ?? ""
    const formalEdges = [...edgeText.matchAll(/\((\d+), (\d+)\)/g)].map((m) => [Number(m[1]), Number(m[2])])
    const board = BOARD_PRESETS.grid2x4_hex
    expect(board.graph.edges.map((e) => [...e])).toEqual(formalEdges.map(([a, b]) => [Math.min(a, b), Math.max(a, b)]).sort((x, y) => x[0] - y[0] || x[1] - y[1]))
    expect(board.capitals).toEqual({ A: 3, B: 4 })
    expect(board.initialUnits).toEqual({ A0: 3, A1: 2, B0: 4, B1: 5 })
    expect([0, 7].map((t) => board.graph.getTerrain(t))).toEqual(["Sea", "Sea"])
  })
  it("odd-r / even-r で隣接が変わり、カスタムグラフも hex", () => {
    const terrain = Array.from({ length: 6 }, () => "Land" as const)
    expect(buildHexGrid({ rows: 2, cols: 3, terrain, offset: "odd-r" }).isAdjacent(0, 4)).toBe(false)
    expect(buildHexGrid({ rows: 2, cols: 3, terrain, offset: "even-r" }).isAdjacent(0, 4)).toBe(true)
    expect(buildCustomGraph({ terrain: ["Land", "Land"], edges: [[0, 1]] }).layoutMeta.get(1)?.kind).toBe("hex")
  })
})

function tiles(owners: Record<number, PlayerId | null>): Record<number, TileState> {
  const out: Record<number, TileState> = {}
  for (const [id, owner] of Object.entries(owners)) out[Number(id)] = { id: Number(id), terrain: "Land", owner, traffic: 0, hasRoad: false, harvestedThisTurn: false, feature: "Plain", ruinsExplored: false, facilities: [] }
  return out
}
const caps = { A: 0, B: 1 } as const

describe("victory", () => {
  it("首都陥落: 片方なら勝者、両方なら Draw（V3-07）", () => {
    expect(evaluateCapitalFall(tiles({ 0: "A", 1: "A" }), caps)).toEqual({ status: "Finished", winner: "WinnerA", victoryReason: "CapitalFall" })
    expect(evaluateCapitalFall(tiles({ 0: "B", 1: "B" }), caps).winner).toBe("WinnerB")
    expect(evaluateCapitalFall(tiles({ 0: "B", 1: "A" }), caps)).toEqual({ status: "Finished", winner: "Draw", victoryReason: "Draw" })
  })
  it("10T の正式決着は B の手番終了かつ turn>=maxTurns のみ（D-12 / M3-05。暫定の TimeUp は廃止）", () => {
    const t = tiles({ 0: "A", 1: "B" })
    const conn = { A: [0], B: [1] }
    const zero = { A: 0, B: 0 }
    expect(evaluateTurnLimitVp(t, conn, zero, zero, "A", 10, config).status).toBe("Playing")
    expect(evaluateTurnLimitVp(t, conn, zero, zero, "B", 9, config).status).toBe("Playing")
    expect(evaluateTurnLimitVp(t, conn, zero, zero, "B", 10, config)).toEqual({ status: "Finished", winner: "Draw", victoryReason: "Draw" })
    expect(evaluateTurnLimitVp(t, conn, { A: 1, B: 0 }, zero, "B", 3, createM3RuleConfig({ maxTurns: 3 }))).toEqual({
      status: "Finished",
      winner: "WinnerA",
      victoryReason: "VpVictory",
    })
  })
  it("countOwnedTiles", () => {
    expect(countOwnedTiles(tiles({ 0: "A", 1: "A", 2: "B", 3: null }))).toEqual({ A: 2, B: 1 })
  })
})
