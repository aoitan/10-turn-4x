// src/web/keyboard.ts の単体テスト（V3-T04）。ヘクス盤面のカーソル移動とキー解釈を DOM なしで確かめる。
import { describe, expect, it } from "vitest"
import { BOARD_PRESETS } from "../../src/core/map-graph.ts"
import { BOARD_IDS } from "../../src/core/types.ts"
import type { TileId } from "../../src/core/types.ts"
import { DIRECTIONS, interpretBoardKey, moveHexCursor, parseBoardKey, shouldIgnoreBoardKey } from "../../src/web/keyboard.ts"

const VECTOR = {
  Up: [0, -1],
  Down: [0, 1],
  Left: [-1, 0],
  Right: [1, 0],
  NW: [-0.5, -1],
  NE: [0.5, -1],
  SW: [-0.5, 1],
  SE: [0.5, 1],
} as const

describe("moveHexCursor（3盤面すべて）", () => {
  for (const boardId of BOARD_IDS) {
    const { graph } = BOARD_PRESETS[boardId]

    it(`cursorNeighborTest: ${boardId} の移動先は現在のマスか隣接マスで、視覚方向に沿う`, () => {
      for (const tile of graph.tileIds) {
        const here = graph.layoutMeta.get(tile)!
        for (const direction of DIRECTIONS) {
          const next = moveHexCursor(graph, tile, direction)
          if (next === tile) continue
          expect(graph.isAdjacent(tile, next), `${tile} ${direction} -> ${next}`).toBe(true)
          const there = graph.layoutMeta.get(next)!
          const [vx, vy] = VECTOR[direction]
          if (vx !== 0) expect(Math.sign(there.x - here.x)).toBe(Math.sign(vx))
          expect(Math.sign(there.y - here.y)).toBe(Math.sign(vy))
        }
      }
    })

    it(`cursorEdgeTest: ${boardId} の端で進めないときは現在のマスを保つ`, () => {
      const leftmost = graph.tileIds.reduce((a, b) => (graph.layoutMeta.get(b)!.x < graph.layoutMeta.get(a)!.x ? b : a))
      expect(moveHexCursor(graph, leftmost, "Left")).toBe(leftmost)
      const top = graph.tileIds.reduce((a, b) => (graph.layoutMeta.get(b)!.y < graph.layoutMeta.get(a)!.y ? b : a))
      expect(moveHexCursor(graph, top, "NW")).toBe(top)
      expect(moveHexCursor(graph, top, "NE")).toBe(top)
      expect(moveHexCursor(graph, top, "Up")).toBe(top)
    })

    it(`cursorReachAllTest: ${boardId} は6方向だけで全マスへカーソルを動かせる`, () => {
      const seen = new Set<TileId>([graph.tileIds[0]])
      const queue: TileId[] = [graph.tileIds[0]]
      while (queue.length > 0) {
        const tile = queue.shift()!
        for (const direction of DIRECTIONS) {
          const next = moveHexCursor(graph, tile, direction)
          if (!seen.has(next)) {
            seen.add(next)
            queue.push(next)
          }
        }
      }
      expect(seen.size).toBe(graph.tileIds.length)
    })

    it(`cursorDiagonalInverseTest: ${boardId} の斜め移動は逆向きで元のマスへ戻る`, () => {
      for (const tile of graph.tileIds) {
        for (const [d, back] of [["NW", "SE"], ["NE", "SW"]] as const) {
          const next = moveHexCursor(graph, tile, d)
          if (next !== tile) expect(moveHexCursor(graph, next, back)).toBe(tile)
        }
      }
    })
  }

  it("cursorGrid4x5Test: 4x5盤で #5 から Q/E/Z/C は 0/1/10/11、右は #6", () => {
    const { graph } = BOARD_PRESETS.grid4x5_hex
    expect(moveHexCursor(graph, 5, "NW")).toBe(0)
    expect(moveHexCursor(graph, 5, "NE")).toBe(1)
    expect(moveHexCursor(graph, 5, "SW")).toBe(10)
    expect(moveHexCursor(graph, 5, "SE")).toBe(11)
    expect(moveHexCursor(graph, 5, "Right")).toBe(6)
    expect(moveHexCursor(graph, 5, "Left")).toBe(5)
  })

  it("cursorUnknownTileTest: 盤面にないマスからは動かない", () => {
    const { graph } = BOARD_PRESETS.grid2x4_hex
    expect(moveHexCursor(graph, 99, "Right")).toBe(99)
  })
})

describe("parseBoardKey", () => {
  it("parseArrowTest: 矢印キー", () => {
    expect(parseBoardKey("ArrowUp")).toEqual({ kind: "Move", direction: "Up" })
    expect(parseBoardKey("ArrowDown")).toEqual({ kind: "Move", direction: "Down" })
    expect(parseBoardKey("ArrowLeft")).toEqual({ kind: "Move", direction: "Left" })
    expect(parseBoardKey("ArrowRight")).toEqual({ kind: "Move", direction: "Right" })
  })

  it("parseWasdTest: WASD は大文字小文字を問わない", () => {
    for (const [key, direction] of [["w", "Up"], ["S", "Down"], ["a", "Left"], ["D", "Right"]] as const) {
      expect(parseBoardKey(key)).toEqual({ kind: "Move", direction })
    }
  })

  it("parseQezcTest: QEZC は斜め4方向", () => {
    for (const [key, direction] of [["q", "NW"], ["E", "NE"], ["z", "SW"], ["C", "SE"]] as const) {
      expect(parseBoardKey(key)).toEqual({ kind: "Move", direction })
    }
  })

  it("parseActionTest: Enter / Space は選択、Escape は解除", () => {
    expect(parseBoardKey("Enter")).toEqual({ kind: "Activate" })
    expect(parseBoardKey(" ")).toEqual({ kind: "Activate" })
    expect(parseBoardKey("Escape")).toEqual({ kind: "Deselect" })
  })

  it("parseOtherTest: 他のキーは解釈しない", () => {
    for (const key of ["x", "Tab", "1", "Shift", ""]) expect(parseBoardKey(key)).toBeNull()
  })
})

describe("shouldIgnoreBoardKey / interpretBoardKey（フォーム要素の保護）", () => {
  it("ignoreTextFieldsTest: textarea / input / select ではすべてのキーを盤面に奪わない", () => {
    for (const tag of ["TEXTAREA", "input", "Select"]) {
      for (const key of ["a", "Enter", " ", "Escape", "ArrowLeft"]) {
        expect(shouldIgnoreBoardKey(tag, key), `${tag} ${key}`).toBe(true)
        expect(interpretBoardKey(tag, key)).toBeNull()
      }
    }
  })

  it("ignoreButtonTest: button では Enter / Space をブラウザ標準に譲り、Escape と移動キーは許す", () => {
    expect(shouldIgnoreBoardKey("BUTTON", "Enter")).toBe(true)
    expect(shouldIgnoreBoardKey("button", " ")).toBe(true)
    expect(shouldIgnoreBoardKey("button", "Escape")).toBe(false)
    expect(interpretBoardKey("button", "Escape")).toEqual({ kind: "Deselect" })
    expect(interpretBoardKey("button", "ArrowRight")).toEqual({ kind: "Move", direction: "Right" })
    expect(interpretBoardKey("button", "Enter")).toBeNull()
  })

  it("ignoreBoardTest: 盤面のマス（g）や body では盤面キーを受け付ける", () => {
    for (const tag of ["g", "BODY", "", undefined]) {
      expect(shouldIgnoreBoardKey(tag, "Enter")).toBe(false)
      expect(interpretBoardKey(tag, "Enter")).toEqual({ kind: "Activate" })
    }
  })
})

// ---- M3-T04: grid7x7_hex（49マス・7行×7列 odd-r） ----
describe("grid7x7_hex のカーソル移動", () => {
  const { graph } = BOARD_PRESETS.grid7x7_hex

  it("sevenSizeTest: 49マス・odd-r で奇数行が右へ半マスずれる", () => {
    expect(graph.tileIds).toHaveLength(49)
    expect(graph.layoutMeta.get(7)!.x - graph.layoutMeta.get(0)!.x).toBeCloseTo(0.5, 5)
    expect(graph.layoutMeta.get(14)!.x - graph.layoutMeta.get(0)!.x).toBeCloseTo(0, 5)
  })

  it("sevenNeighborsTest: 偶数行の中央マス17と奇数行の中央マス24で、QEZC が odd-r の隣接へ動く", () => {
    // 偶数行(r=2): 17=(2,3) の上は (1,2)=9・(1,3)=10、下は (3,2)=23・(3,3)=24。
    expect([moveHexCursor(graph, 17, "NW"), moveHexCursor(graph, 17, "NE")]).toEqual([9, 10])
    expect([moveHexCursor(graph, 17, "SW"), moveHexCursor(graph, 17, "SE")]).toEqual([23, 24])
    // 奇数行(r=3): 24=(3,3) の上は (2,3)=17・(2,4)=18、下は (4,3)=31・(4,4)=32。
    expect([moveHexCursor(graph, 24, "NW"), moveHexCursor(graph, 24, "NE")]).toEqual([17, 18])
    expect([moveHexCursor(graph, 24, "SW"), moveHexCursor(graph, 24, "SE")]).toEqual([31, 32])
    expect(moveHexCursor(graph, 24, "Left")).toBe(23)
    expect(moveHexCursor(graph, 24, "Right")).toBe(25)
  })

  it("sevenUpDownTest: 上下キーは斜め2方向のうち左側（タイルIDが小さい側）へ動く", () => {
    expect(moveHexCursor(graph, 24, "Up")).toBe(17)
    expect(moveHexCursor(graph, 24, "Down")).toBe(31)
    expect(moveHexCursor(graph, 17, "Up")).toBe(9)
    expect(moveHexCursor(graph, 17, "Down")).toBe(23)
  })

  it("sevenCornersTest: 7×7 の4隅と上下端で盤外へは出ず、現在のマスを保つ", () => {
    expect(moveHexCursor(graph, 0, "Left")).toBe(0)
    expect(moveHexCursor(graph, 0, "NW")).toBe(0)
    expect(moveHexCursor(graph, 6, "Right")).toBe(6)
    expect(moveHexCursor(graph, 48, "SE")).toBe(48)
    expect(moveHexCursor(graph, 48, "Down")).toBe(48)
  })

  it("sevenWasdQezcTest: WASD と QEZC は矢印・斜め方向と同じマスへ動く", () => {
    const via = (key: string, from: number): number => {
      const action = parseBoardKey(key)
      return action?.kind === "Move" ? moveHexCursor(graph, from, action.direction) : -1
    }
    expect(via("w", 24)).toBe(via("ArrowUp", 24))
    expect(via("s", 24)).toBe(via("ArrowDown", 24))
    expect(via("a", 24)).toBe(23)
    expect(via("d", 24)).toBe(25)
    expect([via("q", 24), via("e", 24), via("z", 24), via("c", 24)]).toEqual([17, 18, 31, 32])
  })
})
