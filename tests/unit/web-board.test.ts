// src/web/board.ts の単体テスト（T04）。盤面の配置と SVG の文字列を、DOM なしで確かめる。
import { describe, expect, it } from "vitest"
import { createInitialState } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { getBoardPreset } from "../../src/core/map-graph.ts"
import type { TileState } from "../../src/core/types.ts"
import { LEGEND_ENTRIES, buildBoardView, computeBoardLayout, renderBoardSvg, renderLegendHtml } from "../../src/web/board.ts"
import { SELECTABLE_BOARDS, confirmPlots, createApp, withInput } from "../../src/web/controller.ts"
import { clickTile, createPlotInput, selectSlot } from "../../src/web/plot-input.ts"
import type { PlotInput } from "../../src/web/plot-input.ts"

const render = (game: EngineState, input?: PlotInput): string =>
  renderBoardSvg(buildBoardView(game, input ?? createPlotInput(game.context.config)))

function enter(game: EngineState, input: PlotInput, player: "A" | "B", slot: number, unit: "A0" | "A1" | "B0" | "B1", path: readonly number[]): PlotInput {
  let next = clickTile(selectSlot(input, player, slot), game, game.units[unit].pos)
  for (const tile of path) next = clickTile(next, game, tile)
  return next
}

/** data-tile="N" の要素の SVG 断片（次の data-tile の手前まで）。 */
function tileFragment(svg: string, tile: number): string {
  const start = svg.indexOf(`data-tile="${tile}"`)
  expect(start).toBeGreaterThanOrEqual(0)
  const next = svg.indexOf('data-tile="', start + 1)
  return svg.slice(start, next < 0 ? undefined : next)
}

describe("computeBoardLayout（5盤面の配置）", () => {
  for (const boardId of SELECTABLE_BOARDS) {
    const graph = getBoardPreset(boardId).graph

    it(`layoutCountTest: ${boardId} は全マスに位置がある`, () => {
      const layout = computeBoardLayout(graph)
      expect(layout.tiles.map((tile) => tile.id)).toEqual([...graph.tileIds])
    })

    it(`layoutNoOverlapTest: ${boardId} のマスは重ならない（内接円が互いに離れている）`, () => {
      const { tiles } = computeBoardLayout(graph)
      for (const [i, a] of tiles.entries()) {
        for (const b of tiles.slice(i + 1)) {
          const distance = Math.hypot(a.cx - b.cx, a.cy - b.cy)
          expect(distance).toBeGreaterThanOrEqual(a.inradius + b.inradius - 1e-6)
        }
      }
    })

    it(`layoutInsideViewBoxTest: ${boardId} のマスはすべて描画領域に収まる`, () => {
      const layout = computeBoardLayout(graph)
      for (const tile of layout.tiles) {
        expect(tile.cx - tile.halfWidth).toBeGreaterThanOrEqual(0)
        expect(tile.cy - tile.halfHeight).toBeGreaterThanOrEqual(0)
        expect(tile.cx + tile.halfWidth).toBeLessThanOrEqual(layout.width)
        expect(tile.cy + tile.halfHeight).toBeLessThanOrEqual(layout.height)
      }
    })

    it(`layoutAdjacentTest: ${boardId} の隣接するマスは、離れすぎず近すぎない位置にある`, () => {
      const layout = computeBoardLayout(graph)
      const byId = new Map(layout.tiles.map((tile) => [tile.id, tile]))
      for (const [a, b] of graph.edges) {
        const p = byId.get(a)
        const q = byId.get(b)
        if (p === undefined || q === undefined) throw new Error("位置がない")
        const distance = Math.hypot(p.cx - q.cx, p.cy - q.cy)
        expect(distance).toBeLessThanOrEqual(layout.cell * 1.05)
      }
    })
  }

  it("layoutShapeTest: 正方形の盤面は square、ヘクスの盤面は hex の形になる", () => {
    expect(computeBoardLayout(getBoardPreset("grid3x3_square4").graph).tiles.every((tile) => tile.shape === "square")).toBe(true)
    expect(computeBoardLayout(getBoardPreset("grid3x3_hex").graph).tiles.every((tile) => tile.shape === "hex")).toBe(true)
    expect(computeBoardLayout(getBoardPreset("linear7").graph).tiles.every((tile) => tile.shape === "square")).toBe(true)
  })
})

describe("renderBoardSvg（仮アート：色＋形/記号）", () => {
  for (const boardId of SELECTABLE_BOARDS) {
    it(`svgAllTilesTest: ${boardId} は全マスと全部隊を描く`, () => {
      const game = createInitialState(boardId)
      const svg = render(game)
      expect(svg.startsWith("<svg")).toBe(true)
      expect(svg).toContain("viewBox=")
      for (const id of game.context.board.graph.tileIds) expect(svg).toContain(`data-tile="${id}"`)
      for (const unit of ["A0", "A1", "B0", "B1"]) expect(svg).toContain(`data-unit="${unit}"`)
      expect(svg).toContain("HP4")
    })
  }

  it("svgTerrainSymbolsTest: 海は〜、山は▲、首都は★の記号を持つ（3×3）", () => {
    const svg = render(createInitialState("grid3x3_square4"))
    // 0:山 1:海 2:A首都 7:海 8:山 6:B首都
    expect(tileFragment(svg, 0)).toContain("▲")
    expect(tileFragment(svg, 1)).toContain("〜")
    expect(tileFragment(svg, 7)).toContain("〜")
    expect(tileFragment(svg, 8)).toContain("▲")
    expect(tileFragment(svg, 2)).toContain("★")
    expect(tileFragment(svg, 6)).toContain("★")
    expect(tileFragment(svg, 4)).not.toContain("★")
    expect(tileFragment(svg, 4)).not.toContain("▲")
    expect(tileFragment(svg, 4)).not.toContain("〜")
  })

  it("svgTerrainNameTest: 地形は記号だけでなく名前も文字で書く", () => {
    const svg = render(createInitialState("grid3x3_square4"))
    expect(tileFragment(svg, 0)).toContain("山")
    expect(tileFragment(svg, 1)).toContain("海")
    expect(tileFragment(svg, 4)).toContain("陸")
    expect(tileFragment(svg, 2)).toContain("首都")
  })

  it("svgOwnerLabelTest: 領有は色だけでなく [A]・[B]・・ の文字でも分かる", () => {
    const svg = render(createInitialState("linear7"))
    // 1,2:A領 4,5:B領 3:中立
    expect(tileFragment(svg, 1)).toContain("[A]")
    expect(tileFragment(svg, 2)).toContain("[A]")
    expect(tileFragment(svg, 4)).toContain("[B]")
    expect(tileFragment(svg, 5)).toContain("[B]")
    expect(tileFragment(svg, 3)).toContain("・")
    expect(tileFragment(svg, 3)).not.toContain("[A]")
    expect(tileFragment(svg, 3)).not.toContain("[B]")
  })

  it("svgOwnerStrokeTest: 領有の枠線は A が実線、B が破線、中立は細い", () => {
    const svg = render(createInitialState("linear7"))
    expect(tileFragment(svg, 1)).toContain('data-owner="A"')
    expect(tileFragment(svg, 4)).toContain('data-owner="B"')
    expect(tileFragment(svg, 4)).toContain("stroke-dasharray")
    expect(tileFragment(svg, 1)).not.toContain("stroke-dasharray")
    expect(tileFragment(svg, 3)).toContain('data-owner="none"')
  })

  it("svgTrafficTest: 各陸マスに通行回数、道路化したマスには道を出す", () => {
    const game = createInitialState("linear7")
    const road: TileState = { owner: "A", traffic: 2, hasRoad: true }
    const paved: EngineState = { ...game, tiles: { ...game.tiles, 3: road, 2: { owner: "A", traffic: 1, hasRoad: false } } }
    const svg = render(paved)
    expect(tileFragment(svg, 1)).toContain("通0")
    expect(tileFragment(svg, 2)).toContain("通1")
    expect(tileFragment(svg, 3)).toContain("通2")
    expect(tileFragment(svg, 3)).toContain("道")
    expect(tileFragment(svg, 2)).not.toContain("道")
    expect(tileFragment(svg, 3)).toContain('data-road="true"')
    expect(tileFragment(svg, 0)).not.toContain("通")
  })

  it("svgUnitShapeTest: 部隊は勢力ごとに形と色が違う（A=青の丸、B=赤の菱形）", () => {
    const svg = render(createInitialState("linear7"))
    const a0 = tileFragment(svg, 1)
    const b0 = tileFragment(svg, 5)
    expect(a0).toContain("●A0 HP4")
    expect(b0).toContain("◆B0 HP4")
    expect(a0).toContain("<circle")
    expect(b0).toContain("<polygon")
    expect(a0).not.toContain("◆")
    expect(b0).not.toContain("●")
    const colorA = /data-unit="A0"[^>]*fill="(#[0-9a-f]{6})"/.exec(a0)?.[1]
    const colorB = /data-unit="B0"[^>]*fill="(#[0-9a-f]{6})"/.exec(b0)?.[1]
    expect(colorA).toBeDefined()
    expect(colorB).toBeDefined()
    expect(colorA).not.toBe(colorB)
  })

  it("svgDeadUnitTest: 消滅した部隊は描かない", () => {
    const game = createInitialState("linear7")
    const dead: EngineState = { ...game, units: { ...game.units, B1: { ...game.units.B1, pos: -1, hp: 0 } } }
    const svg = render(dead)
    expect(svg).not.toContain('data-unit="B1"')
    expect(svg).toContain('data-unit="B0"')
  })

  it("svgHpTest: HP は現在値を表示する", () => {
    const game = createInitialState("linear7")
    const hurt: EngineState = { ...game, units: { ...game.units, A1: { ...game.units.A1, hp: 2 } } }
    expect(tileFragment(render(hurt), 2)).toContain("●A1 HP2")
  })

  it("svgAriaTest: マスは読み上げ用のラベルを持つ", () => {
    const svg = render(createInitialState("linear7"))
    expect(tileFragment(svg, 1)).toMatch(/aria-label="[^"]*マス1[^"]*首都[^"]*"/)
    expect(tileFragment(svg, 0)).toMatch(/aria-label="[^"]*マス0[^"]*海[^"]*"/)
  })

  it("svgNoBgmSeTest: 描画に音の要素や世界観の装飾は入らない", () => {
    const svg = render(createInitialState("grid2x4_hex"))
    expect(svg).not.toMatch(/<audio|<video|<image|<script/)
  })
})

describe("予約経路の可視化", () => {
  it("plotArrowTest: プロット中の経路を矢印線と枠番号で描く", () => {
    const game = createInitialState("linear7")
    let input = createPlotInput(game.context.config)
    input = enter(game, input, "A", 1, "A1", [3, 4])
    input = enter(game, input, "A", 2, "A0", [2])
    const svg = render(game, input)
    expect(svg).toContain('data-plot="A-1"')
    expect(svg).toContain('data-plot="A-2"')
    expect(svg).not.toContain('data-plot="B-1"')
    const a1 = svg.slice(svg.indexOf('data-plot="A-1"'), svg.indexOf('data-plot="A-2"'))
    expect(a1).toContain("marker-end")
    expect(a1).toMatch(/>1</)
  })

  it("plotStyleTest: A と B は色と線種と枠番号の形をずらす（A=実線・丸、B=破線・四角）", () => {
    const game = createInitialState("linear7")
    let input = createPlotInput(game.context.config)
    input = enter(game, input, "A", 1, "A1", [3])
    input = enter(game, input, "B", 1, "B1", [3])
    const svg = render(game, input)
    const a = svg.slice(svg.indexOf('data-plot="A-1"'), svg.indexOf('data-plot="B-1"'))
    const b = svg.slice(svg.indexOf('data-plot="B-1"'))
    expect(a).not.toContain("stroke-dasharray")
    expect(b).toContain("stroke-dasharray")
    expect(a).toContain("<circle")
    expect(b).toContain("<rect")
    const strokeA = /stroke="(#[0-9a-f]{6})"/.exec(a)?.[1]
    const strokeB = /stroke="(#[0-9a-f]{6})"/.exec(b)?.[1]
    expect(strokeA).toBeDefined()
    expect(strokeB).toBeDefined()
    expect(strokeA).not.toBe(strokeB)
  })

  it("plotSameRouteOffsetTest: 同じ経路を通る A と B の線は位置をずらす", () => {
    const game = createInitialState("linear7")
    let input = createPlotInput(game.context.config)
    input = enter(game, input, "A", 1, "A1", [3])
    input = enter(game, input, "B", 1, "B1", [3])
    const svg = render(game, input)
    const points = (key: string): string => {
      const fragment = svg.slice(svg.indexOf(`data-plot="${key}"`))
      return /points="([^"]+)"/.exec(fragment)?.[1] ?? ""
    }
    expect(points("A-1")).not.toBe("")
    expect(points("B-1")).not.toBe("")
    expect(points("A-1")).not.toBe(points("B-1"))
  })

  it("plotDraftOnlyWhilePlottingTest: 確定後は、残りの枠の予約を game.plots から描く", () => {
    let app = createApp()
    let input = app.input
    input = enter(app.game, input, "A", 1, "A1", [3])
    input = enter(app.game, input, "A", 2, "A0", [2])
    app = confirmPlots(withInput(app, input))
    const view = buildBoardView(app.game, app.input)
    expect(view.plots.A[0]).toEqual({ type: "Move", unitId: "A1", path: [3] })
    expect(renderBoardSvg(view)).toContain('data-plot="A-1"')
    expect(renderBoardSvg(view)).toContain('data-plot="A-2"')
  })

  it("plotDeadUnitSkippedTest: 消滅した部隊の予約は描かない（例外にもしない）", () => {
    const game = createInitialState("linear7")
    const view = buildBoardView(game, createPlotInput(game.context.config))
    const dead: EngineState = { ...game, units: { ...game.units, A1: { ...game.units.A1, pos: -1, hp: 0 } } }
    const svg = renderBoardSvg({ ...view, game: dead, plots: { ...view.plots, A: [{ type: "Move", unitId: "A1", path: [3] }, { type: "NoCommand" }] } })
    expect(svg).not.toContain('data-plot="A-1"')
  })
})

describe("選択と予約可能マスのハイライト", () => {
  it("highlightSelectedTest: 選択中の部隊のマスを強調し、1歩と2歩の候補を示す", () => {
    const game = createInitialState("linear7")
    const input = clickTile(selectSlot(createPlotInput(game.context.config), "A", 1), game, 2)
    const svg = render(game, input)
    expect(tileFragment(svg, 2)).toContain('data-selected="true"')
    expect(tileFragment(svg, 1)).toContain('data-reach="1"')
    expect(tileFragment(svg, 3)).toContain('data-reach="1"')
    expect(tileFragment(svg, 4)).toContain('data-reach="2"')
    expect(tileFragment(svg, 3)).toContain("1歩")
    expect(tileFragment(svg, 4)).toContain("2歩")
    expect(tileFragment(svg, 5)).not.toContain("data-reach")
    expect(tileFragment(svg, 0)).not.toContain("data-reach")
  })

  it("highlightAfterFirstStepTest: 1歩目を入れたあとは、2歩目の候補だけを示す", () => {
    const game = createInitialState("linear7")
    const input = enter(game, createPlotInput(game.context.config), "A", 1, "A1", [3])
    const svg = render(game, input)
    expect(tileFragment(svg, 4)).toContain('data-reach="1"')
    expect(tileFragment(svg, 1)).not.toContain("data-reach")
  })

  it("highlightNoneTest: 部隊を選んでいなければ強調しない", () => {
    const svg = render(createInitialState("linear7"))
    expect(svg).not.toContain("data-selected")
    expect(svg).not.toContain("data-reach")
  })

  it("highlightNotPlottingTest: 予約入力でないフェーズでは候補を出さない", () => {
    const app = confirmPlots(createApp())
    const input = { ...app.input, active: { player: "A" as const, slot: 1 }, selectedUnit: "A1" as const }
    const svg = render(app.game, input)
    expect(svg).not.toContain("data-reach")
    expect(svg).not.toContain("data-selected")
  })
})

describe("凡例", () => {
  it("legendEntriesTest: 色＋形/記号の対応表に、地形・領有・道路・部隊・予約経路が揃う", () => {
    const symbols = LEGEND_ENTRIES.map((entry) => entry.symbol).join(" ")
    for (const symbol of ["〜", "▲", "★", "[A]", "[B]", "・", "通", "道", "●", "◆", "1"]) {
      expect(symbols).toContain(symbol)
    }
    for (const entry of LEGEND_ENTRIES) {
      expect(entry.symbol).not.toBe("")
      expect(entry.label).not.toBe("")
    }
  })

  it("legendHtmlTest: 凡例の HTML は全項目の記号と説明を含む", () => {
    const html = renderLegendHtml()
    for (const entry of LEGEND_ENTRIES) {
      expect(html).toContain(entry.symbol)
      expect(html).toContain(entry.label)
    }
  })
})
