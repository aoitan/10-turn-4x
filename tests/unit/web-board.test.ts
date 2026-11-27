// src/web/board.ts の単体テスト（V3-T04）。ヘクス SVG の内容を DOM なしで確かめる。
import { describe, expect, it } from "vitest"
import { createInitialState } from "../../src/core/engine.ts"
import { BOARD_PRESETS } from "../../src/core/map-graph.ts"
import { DEFAULT_RULE_CONFIG } from "../../src/core/ruleset.ts"
import { BOARD_IDS } from "../../src/core/types.ts"
import {
  LEGEND_ENTRIES,
  buildBoardView,
  buildHexPolygonPoints,
  computeBoardLayout,
  renderBoardSvg,
  renderLegendHtml,
} from "../../src/web/board.ts"
import { clickOrActivateTile, createAppState, moveCursor } from "../../src/web/controller.ts"
import type { AppState } from "../../src/web/controller.ts"

const svgOf = (app: AppState): string => renderBoardSvg(buildBoardView(app))
const click = (app: AppState, ...tiles: number[]): AppState => tiles.reduce((s, t) => clickOrActivateTile(s, t), app)
const tileGroup = (svg: string, id: number): string => {
  const start = svg.indexOf(`<g data-tile-id="${id}"`)
  const end = svg.indexOf("</g>", start)
  return svg.slice(start, end)
}

describe("buildHexPolygonPoints", () => {
  it("hexPointsTest: pointy-top の正六角形（頂点は真上から時計回り）", () => {
    const points = buildHexPolygonPoints(100, 100, 50)
      .split(" ")
      .map((p) => p.split(",").map(Number) as [number, number])
    expect(points).toHaveLength(6)
    expect(points[0][0]).toBeCloseTo(100, 1)
    expect(points[0][1]).toBeCloseTo(50, 1)
    for (const [x, y] of points) expect(Math.hypot(x - 100, y - 100)).toBeCloseTo(50, 0)
    const xs = points.map((p) => p[0])
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(50 * Math.sqrt(3), 0)
  })
})

describe("computeBoardLayout", () => {
  for (const boardId of BOARD_IDS) {
    it(`layoutTest: ${boardId} の全マスが盤面内にあり、隣接マスの中心間隔がそろう`, () => {
      const { graph } = BOARD_PRESETS[boardId]
      const layout = computeBoardLayout(graph)
      expect(layout.tiles).toHaveLength(graph.tileIds.length)
      for (const tile of layout.tiles) {
        expect(tile.cx - tile.halfWidth).toBeGreaterThanOrEqual(0)
        expect(tile.cx + tile.halfWidth).toBeLessThanOrEqual(layout.width)
        expect(tile.cy - tile.halfHeight).toBeGreaterThanOrEqual(0)
        expect(tile.cy + tile.halfHeight).toBeLessThanOrEqual(layout.height)
      }
      const byId = new Map(layout.tiles.map((t) => [t.id, t]))
      for (const [a, b] of graph.edges) {
        const d = Math.hypot(byId.get(a)!.cx - byId.get(b)!.cx, byId.get(a)!.cy - byId.get(b)!.cy)
        expect(d).toBeCloseTo(layout.cell, 3)
      }
    })
  }
})

describe("renderBoardSvg", () => {
  it("tilesTest: 4x5盤は20マスのボタンで、tabindex・aria-label・data-tile-id を持つ", () => {
    const svg = svgOf(createAppState("grid4x5_hex"))
    expect(svg.match(/data-tile-id="/g)).toHaveLength(20)
    expect(svg.match(/role="button"/g)).toHaveLength(20)
    expect(svg.match(/tabindex="0"/g)).toHaveLength(20)
    expect(svg.match(/aria-label="/g)?.length).toBeGreaterThanOrEqual(20)
    expect(svg).toContain("<polygon")
    expect(svg).not.toContain("<rect")
  })

  it("terrainSymbolTest: 地形は色だけでなく記号と文字でも示す", () => {
    const svg = svgOf(createAppState("grid4x5_hex"))
    expect(tileGroup(svg, 6)).toContain("▲山")
    expect(tileGroup(svg, 4)).toContain("海")
    expect(tileGroup(svg, 4)).toContain("〜")
    expect(tileGroup(svg, 5)).toContain("★首都A")
    expect(tileGroup(svg, 14)).toContain("★首都B")
  })

  it("ownerTest: 領有は A が実線・B が破線、文字でも [A] [B] を示す", () => {
    const svg = svgOf(createAppState("grid4x5_hex"))
    expect(tileGroup(svg, 0)).toContain("[A]")
    expect(tileGroup(svg, 0)).not.toContain("stroke-dasharray")
    expect(tileGroup(svg, 19)).toContain("[B]")
    expect(tileGroup(svg, 19)).toContain("stroke-dasharray")
    expect(tileGroup(svg, 12)).toContain("通:0")
  })

  it("unitTest: A は円・B は菱形で、ID・HP・移動力・行動状況を出す", () => {
    const svg = svgOf(createAppState("grid4x5_hex"))
    expect(tileGroup(svg, 5)).toContain("●A0")
    expect(tileGroup(svg, 5)).toContain("<circle")
    expect(tileGroup(svg, 5)).toContain("HP:4 移:2")
    expect(tileGroup(svg, 5)).toContain("未行動")
    expect(tileGroup(svg, 14)).toContain("◆B0")
    expect(tileGroup(svg, 14)).not.toContain("<circle")
    expect(tileGroup(svg, 14)).toContain("HP:4 移:0")
  })

  it("cursorTest: キーボードカーソルは二重枠と文字で示し、移動で追従する", () => {
    let app = createAppState("grid4x5_hex")
    expect(tileGroup(svgOf(app), 5)).toContain("カーソル")
    expect(svgOf(app).match(/>カーソル<\/text>/g)).toHaveLength(1)
    app = moveCursor(app, "Right")
    expect(tileGroup(svgOf(app), 6)).toContain("カーソル")
    expect(tileGroup(svgOf(app), 5)).not.toContain("カーソル")
  })

  it("highlightTest: 選択部隊の枠、移動候補（歩）、攻撃候補（攻）", () => {
    const preset = BOARD_PRESETS.grid4x5_hex
    const board = { ...preset, initialUnits: { ...preset.initialUnits, B0: 11 } }
    const start = { ...createAppState("grid4x5_hex"), game: createInitialState("grid4x5_hex", DEFAULT_RULE_CONFIG, board) }
    const svg = svgOf(click(start, 5))
    expect(tileGroup(svg, 5)).toContain('data-selected="true"')
    expect(tileGroup(svg, 0)).toContain("歩")
    expect(tileGroup(svg, 0)).toContain('data-move="true"')
    expect(tileGroup(svg, 11)).toContain("攻")
    expect(tileGroup(svg, 11)).toContain('data-attack="true"')
    expect(tileGroup(svg, 6)).not.toContain("歩")
    expect(svgOf(start)).not.toContain("data-selected")
  })

  it("plannedCaptureTest: 手番中の自軍部隊が滞在する非自領マスに終領予定を出す", () => {
    const svg = svgOf(click(createAppState("grid4x5_hex"), 5, 11))
    expect(tileGroup(svg, 11)).toContain("終領→A")
    expect(tileGroup(svg, 5)).not.toContain("終領")
    expect(tileGroup(svg, 11)).toContain("行動済")
  })

  it("roadTest: 通行回数が2回に達したマスは道バッジを出す", () => {
    const app = click(createAppState("grid4x5_hex"), 5, 11, 12, 10, 11)
    expect(app.game.tiles[11].hasRoad).toBe(true)
    const group = tileGroup(svgOf(app), 11)
    expect(group).toContain("道")
    expect(group).toContain("通:2")
    expect(group).toContain('data-road="true"')
  })

  for (const boardId of BOARD_IDS) {
    it(`allBoardsTest: ${boardId} をそのまま描ける`, () => {
      const svg = svgOf(createAppState(boardId))
      expect(svg.startsWith("<svg")).toBe(true)
      expect(svg.match(/data-tile-id="/g)).toHaveLength(BOARD_PRESETS[boardId].graph.tileIds.length)
    })
  }
})

describe("凡例", () => {
  it("legendTest: 記号・キー操作を網羅する", () => {
    const html = renderLegendHtml()
    for (const word of ["▲山", "★首都", "[A]", "[B]", "●A0", "◆B0", "歩", "攻", "カーソル", "道", "終領", "矢印", "WASD", "QEZC", "Enter", "Space", "Esc"]) {
      expect(html, word).toContain(word)
    }
    expect(LEGEND_ENTRIES.length).toBeGreaterThanOrEqual(10)
  })
})
