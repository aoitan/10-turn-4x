import { describe, expect, it } from "vitest"
import { BOARD_PRESETS, buildCustomGraph, getBoardPreset, isMirrorSymmetric } from "../../src/core/map-graph.ts"
import type { MapGraph } from "../../src/core/map-graph.ts"
import { M3_RULE_CONFIG } from "../../src/core/ruleset.ts"
import {
  computeConnectedTiles,
  computeSupplyReach,
  countConnectedAndEnclave,
  isSupplyPassable,
  recomputeAllSupply,
} from "../../src/core/supply.ts"
import { BOARD_IDS, OFF_BOARD } from "../../src/core/types.ts"
import type { PlayerId, TileId, TileState, UnitId } from "../../src/core/types.ts"
import { createM3RuleConfig } from "./helpers/m3-config.ts"

describe("RuleConfig M3 パラメータ", () => {
  it("既定値", () => {
    expect(M3_RULE_CONFIG).toMatchObject({
      initialTreasury: 0,
      connectedIncome: 2,
      enclaveIncome: 1,
      firstArrivalIncome: 1,
      healAmount: 1,
      economicVictoryTiles: 8,
      economicVictoryTreasury: 36,
      vpPerConnectedTile: 4,
      vpPerEnclaveTile: 2,
      vpPerTreasury: 1,
      vpPerDefeat: 4,
    })
  })
  it("上書きできる", () => {
    const c = createM3RuleConfig({ connectedIncome: 0, economicVictoryTiles: 3, vpPerDefeat: 7 })
    expect(c.connectedIncome).toBe(0)
    expect(c.economicVictoryTiles).toBe(3)
    expect(c.vpPerDefeat).toBe(7)
  })
  it("0以上の整数キーは0を許し、負数・小数を拒否する", () => {
    for (const key of [
      "initialTreasury",
      "connectedIncome",
      "enclaveIncome",
      "firstArrivalIncome",
      "healAmount",
      "vpPerConnectedTile",
      "vpPerEnclaveTile",
      "vpPerTreasury",
      "vpPerDefeat",
    ] as const) {
      expect(createM3RuleConfig({ [key]: 0 })[key]).toBe(0)
      expect(() => createM3RuleConfig({ [key]: -1 })).toThrow(RangeError)
      expect(() => createM3RuleConfig({ [key]: 1.5 })).toThrow(RangeError)
    }
  })
  it("経済勝利の閾値は1以上", () => {
    for (const key of ["economicVictoryTiles", "economicVictoryTreasury"] as const) {
      expect(() => createM3RuleConfig({ [key]: 0 })).toThrow(RangeError)
      expect(createM3RuleConfig({ [key]: 1 })[key]).toBe(1)
    }
  })
})

function landReach(graph: MapGraph, from: TileId, blocked: ReadonlySet<TileId> = new Set()): Set<TileId> {
  const seen = new Set([from])
  const queue = [from]
  for (let i = 0; i < queue.length; i++) {
    for (const n of graph.neighbors(queue[i])) {
      if (!seen.has(n) && graph.getTerrain(n) === "Land" && !blocked.has(n)) {
        seen.add(n)
        queue.push(n)
      }
    }
  }
  return seen
}

describe("grid7x7_hex", () => {
  const board = getBoardPreset("grid7x7_hex")
  const { graph } = board

  it("BOARD_IDS に含まれ、49マス", () => {
    expect(BOARD_IDS).toContain("grid7x7_hex")
    expect(graph.tileIds).toHaveLength(49)
  })
  it("地形数: 山4・海7・陸38", () => {
    const count = (t: string) => graph.tileIds.filter((id) => graph.getTerrain(id) === t).length
    expect(count("Mountain")).toBe(4)
    expect(count("Sea")).toBe(7)
    expect(count("Land")).toBe(38)
  })
  it("isMirrorSymmetric が true で、写像は上下鏡映", () => {
    expect(isMirrorSymmetric(board)).toBe(true)
    for (const id of graph.tileIds) {
      expect(board.mirrorMap?.get(id)).toBe((6 - Math.floor(id / 7)) * 7 + (id % 7))
    }
  })
  it("辺・地形・首都・初期領有・初期部隊が鏡映一致", () => {
    const m = (id: TileId) => board.mirrorMap?.get(id) as TileId
    for (const [a, b] of graph.edges) expect(graph.isAdjacent(m(a), m(b))).toBe(true)
    for (const id of graph.tileIds) expect(graph.getTerrain(m(id))).toBe(graph.getTerrain(id))
    expect(board.capitals).toEqual({ A: 3, B: 45 })
    expect(m(board.capitals.A)).toBe(board.capitals.B)
    expect(m(board.initialUnits.A0)).toBe(board.initialUnits.B0)
    expect(m(board.initialUnits.A1)).toBe(board.initialUnits.B1)
    const swap = (o: PlayerId | null) => (o === null ? null : o === "A" ? "B" : "A")
    for (const id of graph.tileIds) expect(board.initialOwners.get(m(id))).toBe(swap(board.initialOwners.get(id) ?? null))
  })
  it("首都は陸のみで到達でき、迂回路もある（山・海に依存しない複数ルート）", () => {
    const reach = landReach(graph, board.capitals.A)
    expect(reach.has(board.capitals.B)).toBe(true)
    expect(reach.size).toBe(38)
    // 回廊の片側（左 col0 側）を塞いでも右回廊で到達できる
    const blockedLeft = new Set<TileId>([21, 14, 28])
    expect(landReach(graph, 3, blockedLeft).has(45)).toBe(true)
  })
  it("初期自領は連結しており、初期部隊は自領上にある", () => {
    for (const p of ["A", "B"] as const) {
      const owned = graph.tileIds.filter((id) => board.initialOwners.get(id) === p)
      expect(owned).toHaveLength(3)
      const reach = landReach(graph, board.capitals[p])
      for (const id of owned) expect(reach.has(id)).toBe(true)
    }
    expect(board.initialOwners.get(board.initialUnits.A1)).toBe("A")
    expect(board.initialOwners.get(board.initialUnits.B1)).toBe("B")
  })
  it("既存盤面の対称性は変わらない", () => {
    expect(isMirrorSymmetric(BOARD_PRESETS.grid2x4_hex)).toBe(true)
    expect(isMirrorSymmetric(BOARD_PRESETS.grid3x3_hex)).toBe(false)
    expect(isMirrorSymmetric(BOARD_PRESETS.grid4x5_hex)).toBe(true)
    expect(BOARD_PRESETS.grid4x5_hex.graph.tileIds).toHaveLength(20)
  })
})

// 一列グラフ 0-1-2-3-4-5-6。A首都=0。
const line = buildCustomGraph({
  terrain: Array.from({ length: 7 }, () => "Land" as const),
  edges: [0, 1, 2, 3, 4, 5].map((i) => [i, i + 1] as const),
})
const caps = { A: 0, B: 6 } as const

function mk(spec: string): Record<TileId, TileState> {
  // 文字: A/B=領有, .=中立, r=中立道路, s=海（中立）, w=海航路（中立・道路）
  const out: Record<TileId, TileState> = {}
  ;[...spec].forEach((ch, id) => {
    out[id] = {
      id,
      terrain: ch === "s" || ch === "w" ? "Sea" : "Land",
      owner: ch === "A" || ch === "B" ? ch : null,
      traffic: 0,
      hasRoad: ch === "r" || ch === "w",
      harvestedThisTurn: false,
      feature: "Plain", ruinsExplored: false, facilities: [],
    }
  })
  return out
}
type U = Record<UnitId, { owner: PlayerId; pos: TileId; hp: number }>
const noUnits = (): U => ({
  A0: { owner: "A", pos: 0, hp: 4 },
  A1: { owner: "A", pos: 0, hp: 4 },
  B0: { owner: "B", pos: OFF_BOARD, hp: 0 },
  B1: { owner: "B", pos: OFF_BOARD, hp: 0 },
})
const connA = (spec: string, units: U = noUnits()) => computeConnectedTiles(line, mk(spec), units, caps.A, "A")

describe("supply", () => {
  it("isSupplyPassable の4分岐", () => {
    const t = (owner: PlayerId | null, hasRoad: boolean): TileState => ({
      id: 0,
      terrain: "Land",
      owner,
      traffic: 0,
      hasRoad,
      harvestedThisTurn: false,
      feature: "Plain", ruinsExplored: false, facilities: [],
    })
    expect(isSupplyPassable(t("A", false), false, "A")).toBe(true)
    expect(isSupplyPassable(t("A", false), true, "A")).toBe(false)
    expect(isSupplyPassable(t(null, true), false, "A")).toBe(true)
    expect(isSupplyPassable(t(null, false), false, "A")).toBe(false)
    expect(isSupplyPassable(t("B", true), false, "A")).toBe(false)
  })
  it("首都のみ", () => {
    expect(connA("A......")).toEqual([0])
  })
  it("自領連続", () => {
    expect(connA("AAA...B")).toEqual([0, 1, 2])
  })
  it("途切れた自領は飛び地（接続に含まれない）", () => {
    expect(connA("AA.A..B")).toEqual([0, 1])
  })
  it("中立道路を経由して接続", () => {
    expect(connA("ArAA..B")).toEqual([0, 2, 3])
    expect(computeSupplyReach(line, mk("ArAA..B"), new Set(), 0, "A")).toEqual([0, 1, 2, 3])
  })
  it("海航路経由で接続。海タイル自体は connectedTiles に含まれない", () => {
    expect(connA("AwA...B")).toEqual([0, 2])
    expect(computeSupplyReach(line, mk("AwA...B"), new Set(), 0, "A")).toContain(1)
    expect(connA("AsA...B")).toEqual([0])
  })
  it("敵領が遮断する", () => {
    expect(connA("ABA...B")).toEqual([0])
  })
  it("中立道路上の敵部隊が遮断し、退去すると再接続", () => {
    const units = noUnits()
    units.B0 = { owner: "B", pos: 1, hp: 4 }
    expect(connA("ArAA..B", units)).toEqual([0])
    units.B0 = { owner: "B", pos: 5, hp: 4 }
    expect(connA("ArAA..B", units)).toEqual([0, 2, 3])
  })
  it("自領上の敵部隊が遮断する", () => {
    const units = noUnits()
    units.B0 = { owner: "B", pos: 2, hp: 4 }
    expect(connA("AAAA..B", units)).toEqual([0, 1])
  })
  it("首都上の敵部隊で全断。首都を奪われても全断", () => {
    const units = noUnits()
    units.B0 = { owner: "B", pos: 0, hp: 4 }
    expect(connA("AAA...B", units)).toEqual([])
    expect(connA("BAA...B")).toEqual([])
  })
  it("奪還すると再接続", () => {
    expect(connA("AAB A..".replace(" ", "."))).toEqual([0, 1])
    expect(connA("AAAA..B")).toEqual([0, 1, 2, 3])
  })
  it("消滅・HP0の敵部隊は遮断しない", () => {
    const units = noUnits()
    units.B0 = { owner: "B", pos: 1, hp: 0 }
    units.B1 = { owner: "B", pos: OFF_BOARD, hp: 4 }
    expect(connA("AAA...B", units)).toEqual([0, 1, 2])
  })
  it("味方部隊は遮断しない", () => {
    const units = noUnits()
    units.A1 = { owner: "A", pos: 1, hp: 4 }
    expect(connA("AAA...B", units)).toEqual([0, 1, 2])
  })
  it("recomputeAllSupply は両者を凍結して返す", () => {
    const units = noUnits()
    const r = recomputeAllSupply(line, mk("AAr.rBB"), units, caps)
    expect(r.A).toEqual([0, 1])
    expect(r.B).toEqual([5, 6])
    expect(Object.isFrozen(r)).toBe(true)
    expect(Object.isFrozen(r.A)).toBe(true)
  })
  it("countConnectedAndEnclave は接続と飛び地を分ける", () => {
    const tiles = mk("AA.A.AB")
    const c = countConnectedAndEnclave(tiles, [0, 1], "A")
    expect(c).toEqual({ connected: 2, enclave: 2, connectedIds: [0, 1], enclaveIds: [3, 5] })
    expect(countConnectedAndEnclave(tiles, [], "B")).toMatchObject({ connected: 0, enclave: 1, enclaveIds: [6] })
  })
  it("海は自領でも飛び地に数えない（陸のみ）", () => {
    const tiles = mk("AsA....")
    tiles[1] = { ...tiles[1], owner: "A" }
    expect(countConnectedAndEnclave(tiles, [0, 2], "A").enclave).toBe(0)
  })

  it("独立閉包検証: ランダム盤面で到達漏れゼロ・カット成立（7x7 実盤面）", () => {
    const { graph, capitals } = getBoardPreset("grid7x7_hex")
    let seed = 12345
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
    for (let trial = 0; trial < 200; trial++) {
      const tiles: Record<TileId, TileState> = {}
      for (const id of graph.tileIds) {
        const r = rnd()
        tiles[id] = {
          id,
          terrain: graph.getTerrain(id),
          owner: r < 0.4 ? "A" : r < 0.6 ? "B" : null,
          traffic: 0,
          hasRoad: rnd() < 0.3,
          harvestedThisTurn: false,
          feature: "Plain", ruinsExplored: false, facilities: [],
        }
      }
      const enemy = new Set<TileId>(graph.tileIds.filter(() => rnd() < 0.1))
      const reach = new Set(computeSupplyReach(graph, tiles, enemy, capitals.A, "A"))
      const pass = (id: TileId) => isSupplyPassable(tiles[id], enemy.has(id), "A")
      // 閉包: 到達集合の隣接で通過可能なものは全て到達集合に入る
      for (const id of reach) {
        expect(pass(id)).toBe(true)
        for (const n of graph.neighbors(id)) if (pass(n)) expect(reach.has(n)).toBe(true)
      }
      // 首都が通過不能なら空、そうでなければ首都を含む
      expect(reach.has(capitals.A)).toBe(pass(capitals.A))
    }
  })
})
