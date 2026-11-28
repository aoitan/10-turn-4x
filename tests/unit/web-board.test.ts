// src/web/board.ts の単体テスト（V3-T04）。ヘクス SVG の内容を DOM なしで確かめる。
import { describe, expect, it } from "vitest"
import { createInitialState } from "../../src/core/engine.ts"
import { BOARD_PRESETS } from "../../src/core/map-graph.ts"
import { DEFAULT_RULE_CONFIG } from "../../src/core/ruleset.ts"
import { BOARD_IDS } from "../../src/core/types.ts"
import {
  LEGEND_ENTRIES,
  buildBoardView,
  renderEconomyHudHtml,
  buildHexPolygonPoints,
  computeBoardLayout,
  renderBoardSvg,
  renderLegendHtml,
} from "../../src/web/board.ts"
import type { EngineState } from "../../src/core/engine.ts"
import type { TileState } from "../../src/core/types.ts"
import { buildEconomyHud, clickOrActivateTile, createAppState, endCurrentTurn, moveCursor } from "../../src/web/controller.ts"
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

// ---- M3-T04: 7×7 と補給・経済の記号 ----
const withTiles = (app: AppState, patch: Record<number, Partial<TileState>>): AppState => {
  const tiles = { ...app.game.tiles }
  for (const [id, change] of Object.entries(patch)) tiles[Number(id)] = { ...tiles[Number(id)], ...change }
  return { ...app, game: { ...app.game, tiles } as EngineState }
}
const ariaOf = (group: string): string => group.match(/aria-label="([^"]*)"/)?.[1] ?? ""

describe("grid7x7_hex の描画", () => {
  it("grid7x7Test: 49マスがボタンとして描かれ、全マスが viewBox に収まる", () => {
    const svg = svgOf(createAppState("grid7x7_hex"))
    expect(svg.match(/data-tile-id="/g)).toHaveLength(49)
    expect(svg.match(/role="button"/g)).toHaveLength(49)
    expect(svg.match(/tabindex="0"/g)).toHaveLength(49)
    const box = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/)!
    const layout = computeBoardLayout(BOARD_PRESETS.grid7x7_hex.graph)
    expect(Number(box[1])).toBeCloseTo(layout.width, 0)
    expect(Number(box[2])).toBeCloseTo(layout.height, 0)
    expect(svg).toContain('preserveAspectRatio="xMidYMid meet"')
    expect(svg).not.toMatch(/<svg[^>]* (width|height)="/)
  })

  it("grid7x7SymbolsTest: 内海・山・両首都を記号と文字で示す", () => {
    const svg = svgOf(createAppState("grid7x7_hex"))
    expect(tileGroup(svg, 3)).toContain("★首都A")
    expect(tileGroup(svg, 45)).toContain("★首都B")
    expect(tileGroup(svg, 22)).toContain("〜")
    expect(tileGroup(svg, 15)).toContain("▲山")
  })

  for (const boardId of BOARD_IDS) {
    it(`responsiveViewBoxTest: ${boardId} は固定 width/height を持たない viewBox の SVG`, () => {
      const svg = svgOf(createAppState(boardId))
      expect(svg).toMatch(/viewBox="0 0 [\d.]+ [\d.]+"/)
      expect(svg).not.toMatch(/<svg[^>]* (width|height)="/)
    })
  }
})

describe("接続・飛び地・収穫済み・回復予定の表示（色に頼らない）", () => {
  it("connectedTest: 接続自領は「接続」と実線強調、aria-label にも含む", () => {
    const group = tileGroup(svgOf(createAppState("grid4x5_hex")), 5)
    expect(group).toContain("接続")
    expect(group).toContain('data-supply="connected"')
    expect(ariaOf(group)).toContain("接続領土")
    expect(group).not.toContain("◇飛地")
  })

  it("enclaveTest: 飛び地自領は「◇飛地」と破線の縁取り、aria-label にも含む", () => {
    const app = withTiles(createAppState("grid4x5_hex"), { 17: { owner: "A" } })
    const group = tileGroup(svgOf(app), 17)
    expect(group).toContain("◇飛地")
    expect(group).toContain('data-supply="enclave"')
    expect(group).toContain('stroke-dasharray="3 4"')
    expect(ariaOf(group)).toContain("飛び地")
    expect(group).not.toContain("接続")
  })

  it("neutralNoSupplyTest: 中立の陸マスには接続・飛地の表示を出さない", () => {
    const group = tileGroup(svgOf(createAppState("grid4x5_hex")), 12)
    expect(group).not.toContain("data-supply")
    expect(group).not.toContain("◇飛地")
  })

  it("harvestedTest: 収穫済みは「★済」、未収穫の陸は「未収」で区別し aria-label にも含む", () => {
    const app = withTiles(createAppState("grid4x5_hex"), { 5: { harvestedThisTurn: true } })
    const svg = svgOf(app)
    expect(tileGroup(svg, 5)).toContain("★済")
    expect(tileGroup(svg, 5)).toContain('data-harvested="true"')
    expect(ariaOf(tileGroup(svg, 5))).toContain("今ターン収穫済み")
    expect(tileGroup(svg, 0)).toContain("未収")
    expect(ariaOf(tileGroup(svg, 0))).toContain("未収穫")
    expect(tileGroup(svg, 0)).not.toContain("data-harvested")
  })

  it("seaRoadTest: 道路化した海マスは「航路」、陸は「道」と書き分ける", () => {
    const app = withTiles(createAppState("grid4x5_hex"), { 4: { hasRoad: true, traffic: 2 }, 12: { hasRoad: true, traffic: 2 } })
    const svg = svgOf(app)
    expect(tileGroup(svg, 4)).toContain("航路")
    expect(tileGroup(svg, 4)).toContain('data-road="true"')
    expect(ariaOf(tileGroup(svg, 4))).toContain("航路")
    expect(tileGroup(svg, 12)).toContain("道")
    expect(tileGroup(svg, 12)).not.toContain("航路")
    expect(tileGroup(svgOf(createAppState("grid4x5_hex")), 4)).not.toContain("航路")
  })

  it("healPlanTest: 接続自領にいる手番側の負傷部隊は「回復+1」、飛び地や満タンでは出さない", () => {
    let app = createAppState("grid4x5_hex")
    const hurt = (a: AppState, hp: number, pos = a.game.units.A0.pos): AppState => ({
      ...a,
      game: { ...a.game, units: { ...a.game.units, A0: { ...a.game.units.A0, hp, pos } } } as EngineState,
    })
    expect(tileGroup(svgOf(app), 5)).not.toContain("回復+")
    app = hurt(app, 2)
    const group = tileGroup(svgOf(app), 5)
    expect(group).toContain("回復+1")
    expect(ariaOf(group)).toContain("手番末に回復予定")
    const enclave = withTiles(hurt(createAppState("grid4x5_hex"), 2, 17), { 17: { owner: "A" } })
    expect(tileGroup(svgOf(enclave), 17)).not.toContain("回復+")
    const enemyTurn = withTiles(hurt(createAppState("grid4x5_hex"), 2), {})
    expect(tileGroup(svgOf({ ...enemyTurn, game: { ...enemyTurn.game, activePlayer: "B" } as EngineState }), 5)).not.toContain("回復+")
  })

  it("capitalFallNoHealTest: 手番終了で首都陥落する状態では、他マスの負傷部隊にも「回復+1」を出さない（M3-A01-R02）", () => {
    const base = createAppState("grid4x5_hex")
    const place = (a0pos: number): AppState => ({
      ...base,
      game: {
        ...base.game,
        units: {
          ...base.game.units,
          A0: { ...base.game.units.A0, pos: a0pos },
          A1: { ...base.game.units.A1, hp: 2 },
        },
      } as EngineState,
    })
    // A0 が相手首都（14）に滞在: 手番終了で首都陥落となり、回復は行われない
    const falling = svgOf(place(14))
    expect(tileGroup(falling, 10)).not.toContain("回復+")
    expect(ariaOf(tileGroup(falling, 10))).not.toContain("回復予定")
    // 首都に滞在していない通常の手番では回復予定を出す
    const normal = svgOf(place(5))
    expect(tileGroup(normal, 10)).toContain("回復+1")
    expect(ariaOf(tileGroup(normal, 10))).toContain("手番末に回復予定")
  })

  it("legendM3Test: 凡例に接続・飛地・済・未収・航路・回復予定がある", () => {
    const html = renderLegendHtml()
    for (const word of ["接続", "◇飛地", "★済", "未収", "航路", "回復+1"]) expect(html, word).toContain(word)
  })
})

describe("renderEconomyHudHtml", () => {
  it("hudHtmlTest: A・B それぞれの所持資金・接続/飛地・経済勝利進捗・撃破数・VP内訳を文字で出す", () => {
    const html = renderEconomyHudHtml(buildEconomyHud(createAppState("grid7x7_hex").game))
    for (const word of ["勢力A", "勢力B", "所持資金", "接続領土", "飛び地", "経済勝利", "接続 3 / 8・資金 0 / 36", "撃破数", "見込みVP", "VP合計12（接続12・飛地0・資金0・撃破0）"]) {
      expect(html, word).toContain(word)
    }
    expect(html).toContain('aria-label="勢力Aの状況"')
  })

  it("hudFinalTest: 決着後は「確定VP」と表示する", () => {
    let app = createAppState("grid4x5_hex")
    for (let i = 0; i < 20; i++) app = endCurrentTurn(app)
    expect(app.game.status).toBe("Finished")
    expect(renderEconomyHudHtml(buildEconomyHud(app.game))).toContain("確定VP")
  })

  it("hudEscapeTest: HUD に未エスケープの < > を出さない", () => {
    expect(renderEconomyHudHtml(buildEconomyHud(createAppState().game))).not.toMatch(/<script/)
  })
})
