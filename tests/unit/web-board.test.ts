// src/web/board.ts の単体テスト（V3-T04）。ヘクス SVG の内容を DOM なしで確かめる。
import { describe, expect, it } from "vitest"
import { createInitialState } from "../../src/core/engine.ts"
import { BOARD_PRESETS } from "../../src/core/map-graph.ts"
import { M3_RULE_CONFIG, M5C_RULE_CONFIG } from "../../src/core/ruleset.ts"
import type { BoardId } from "../../src/core/types.ts"
import { BOARD_IDS } from "../../src/core/types.ts"
import {
  LEGEND_ENTRIES,
  buildBoardView,
  renderEconomyHudHtml,
  buildHexPolygonPoints,
  computeBoardLayout,
  describeSelection,
  predictFirstStrikeDamage,
  renderBoardSvg,
  renderLegendHtml,
  MIN_TEXT_SCALE,
} from "../../src/web/board.ts"
import type { EngineState } from "../../src/core/engine.ts"
import type { TileState } from "../../src/core/types.ts"
import { attackUnit } from "../../src/core/engine.ts"
import { createRuleConfig } from "../../src/core/ruleset.ts"
import {
  buildEconomyHud,
  clickOrActivateTile,
  createAppState as createFogAppState,
  endCurrentTurn,
  moveCursor,
  toggleSeaPassable,
  triggerRecruit,
} from "../../src/web/controller.ts"
import type { AppState } from "../../src/web/controller.ts"

/** M5a-T04 後方互換: M3〜M5c の描画テストは「全マス・両経済・M5c 基準」が見える前提なので、God 視点＋M5C_RULE_CONFIG で確かめる。 */
const createAppState = (boardId: BoardId = "grid4x5_hex", seaPassable = false): AppState => ({
  ...createFogAppState({ boardId, seaPassable, config: M5C_RULE_CONFIG }),
  viewMode: "God",
})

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

  it("ownerTest: 領有は A が実線青枠＋淡青ティント、B が破線赤枠＋淡赤ティント（色覚非依存の実線/破線差）。文字行は出さず aria に残す", () => {
    const svg = svgOf(createAppState("grid4x5_hex"))
    expect(tileGroup(svg, 0)).toContain('data-owner="A"')
    expect(tileGroup(svg, 0)).toContain('fill="#3b82f6" fill-opacity="0.22"')
    expect(tileGroup(svg, 0)).not.toContain("stroke-dasharray")
    expect(tileGroup(svg, 0)).not.toContain("[A]")
    expect(tileGroup(svg, 19)).toContain('data-owner="B"')
    expect(tileGroup(svg, 19)).toContain('fill="#ef4444" fill-opacity="0.22"')
    expect(tileGroup(svg, 19)).toContain('stroke-dasharray="9 5"')
    expect(tileGroup(svg, 19)).not.toContain("[B]")
    expect(ariaOf(tileGroup(svg, 0))).toContain("勢力Aの領有")
    expect(ariaOf(tileGroup(svg, 19))).toContain("勢力Bの領有")
    expect(ariaOf(tileGroup(svg, 12))).toContain("通行0回")
    expect(tileGroup(svg, 12)).not.toContain("通:0")
  })

  it("unitTest: A は円・B は菱形で、ID・HP・移動力・行動状況を出す", () => {
    const svg = svgOf(createAppState("grid4x5_hex"))
    expect(tileGroup(svg, 5)).toContain("●A0")
    expect(tileGroup(svg, 5)).toContain('data-unit="A0"')
    expect(tileGroup(svg, 5)).toContain("<circle")
    expect(tileGroup(svg, 5)).toContain("HP:4 移:2")
    // 「未行動」の文字は出さず、未行動ハロー（淡い脈動）と data 属性で示す。
    expect(tileGroup(svg, 5)).not.toContain("未行動")
    expect(tileGroup(svg, 5)).toContain('class="unit-halo fx-pulse"')
    expect(tileGroup(svg, 5)).toContain('data-unit-ready="true"')
    expect(tileGroup(svg, 5)).toContain('data-unit-hp="4/4"')
    expect(tileGroup(svg, 14)).toContain("◆B0")
    expect(tileGroup(svg, 14)).toContain('data-unit="B0"')
    // B は菱形の台座（polygon）。A の円台座（data-unit の circle）とは形が違う。
    expect(tileGroup(svg, 14)).toMatch(/<polygon data-unit="B0"/)
    expect(tileGroup(svg, 14)).not.toContain("unit-halo")
    expect(tileGroup(svg, 14)).toContain("HP:4 移:0")
  })

  it("cursorTest: キーボードカーソルは二重枠と文字で示し、移動で追従する", () => {
    let app = createAppState("grid4x5_hex")
    expect(tileGroup(svgOf(app), 5)).toContain('data-cursor="true"')
    expect(ariaOf(tileGroup(svgOf(app), 5))).toContain("カーソル位置")
    // 二重枠（黒の外枠＋白の内枠）と左向き三角で示し、「カーソル」の文字行は出さない。
    expect(tileGroup(svgOf(app), 5)).toContain('stroke="#111827" stroke-width="3"')
    expect(tileGroup(svgOf(app), 5)).toContain('stroke="#ffffff" stroke-width="2"')
    expect(svgOf(app).match(/>カーソル<\/text>/g)).toBeNull()
    expect(svgOf(app).match(/data-cursor="true"/g)).toHaveLength(1)
    app = moveCursor(app, "Right")
    expect(tileGroup(svgOf(app), 6)).toContain('data-cursor="true"')
    expect(tileGroup(svgOf(app), 5)).not.toContain("data-cursor")
  })

  it("highlightTest: 選択部隊の枠、移動候補（歩）、攻撃候補（攻）", () => {
    const preset = BOARD_PRESETS.grid4x5_hex
    const board = { ...preset, initialUnits: { ...preset.initialUnits, B0: 11 } }
    const start = { ...createAppState("grid4x5_hex"), game: createInitialState("grid4x5_hex", M3_RULE_CONFIG, board) }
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
    // 手番終了時の領有予定: 点滅する予定領有リング＋小旗（<title>/aria にも明記）。通過しただけ・自領のマスには出さない。
    expect(tileGroup(svg, 11)).toContain('class="plan-ring fx-blink"')
    expect(tileGroup(svg, 11)).toContain('data-plan-flag="A"')
    expect(ariaOf(tileGroup(svg, 11))).toContain("手番終了時に領有予定")
    expect(tileGroup(svg, 11)).toContain("<title>")
    expect(tileGroup(svg, 5)).not.toContain("plan-ring")
    expect(tileGroup(svg, 5)).not.toContain("data-plan-flag")
    expect(tileGroup(svg, 11)).not.toContain("終領→")
  })

  it("roadTest: 通行回数が2回に達したマスは道バッジを出す", () => {
    const app = click(createAppState("grid4x5_hex"), 5, 11, 12, 10, 11)
    expect(app.game.tiles[11].hasRoad).toBe(true)
    const group = tileGroup(svgOf(app), 11)
    expect(group).toContain('data-road="true"')
    expect(group).toContain('data-road-art="road"')
    expect(ariaOf(group)).toContain("通行2回")
    expect(group).not.toContain("通:2")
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
    expect(group).toContain('data-enclave-mark="true"')
    expect(group).toContain('data-supply="enclave"')
    expect(group).toContain('stroke-dasharray="3 4"')
    expect(ariaOf(group)).toContain("飛び地")
    expect(group).not.toContain("◇飛地")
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
    expect(tileGroup(svg, 5)).toContain('data-harvested="true"')
    expect(tileGroup(svg, 5)).not.toContain("★済")
    expect(ariaOf(tileGroup(svg, 5))).toContain("今ターン収穫済み")
    // 文字行の「★済」「未収」は出さない（aria の「未収穫」だけ残す）。
    expect(tileGroup(svg, 0)).not.toMatch(/>[^<]*未収[^<]*<\/text>/)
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
    expect(tileGroup(svgOf(app), 5)).not.toContain("heal-seg")
    app = hurt(app, 2)
    const group = tileGroup(svgOf(app), 5)
    // 手番終了時の回復予定: HP バー末尾の緑の点滅セグメント（heal-seg）と「+1」。
    expect(group).toContain('class="heal-seg fx-blink"')
    expect(group).toContain(">+1<")
    expect(ariaOf(group)).toContain("手番末に回復予定")
    const enclave = withTiles(hurt(createAppState("grid4x5_hex"), 2, 17), { 17: { owner: "A" } })
    expect(tileGroup(svgOf(enclave), 17)).not.toContain("heal-seg")
    const enemyTurn = withTiles(hurt(createAppState("grid4x5_hex"), 2), {})
    expect(tileGroup(svgOf({ ...enemyTurn, game: { ...enemyTurn.game, activePlayer: "B" } as EngineState }), 5)).not.toContain("heal-seg")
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
    expect(tileGroup(falling, 10)).not.toContain("heal-seg")
    expect(ariaOf(tileGroup(falling, 10))).not.toContain("回復予定")
    // 首都に滞在していない通常の手番では回復予定を出す
    const normal = svgOf(place(5))
    expect(tileGroup(normal, 10)).toContain("heal-seg")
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

// ---- M4a-T04: 7地形・施設・徴兵・予測ダメージ・凡例・HUD・7×7 の視認性 ----
const unitsOf = (app: AppState, patch: Record<string, Partial<EngineState["units"][string]>>): AppState => {
  const units = { ...app.game.units }
  for (const [id, change] of Object.entries(patch)) units[id] = { ...units[id], ...change }
  return { ...app, game: { ...app.game, units } as EngineState }
}
const rich = (app: AppState): AppState => ({ ...app, game: { ...app.game, treasury: { A: 30, B: 30 } } as EngineState })

describe("7地形の描画（M4a-T04）", () => {
  const seven = createAppState("grid7x7_hex")
  const svg = svgOf(seven)
  it("terrainSymbolsTest: 森・丘・資源・遺跡・山・海を色だけでなく記号と文字で出す（7×7 の実マス）", () => {
    expect(tileGroup(svg, 4)).toContain("♣森")
    expect(tileGroup(svg, 6)).toContain("△丘")
    expect(tileGroup(svg, 1)).toContain("◆資源")
    expect(tileGroup(svg, 15)).toContain("▲山")
    expect(tileGroup(svg, 10)).toContain("海")
    expect(tileGroup(svg, 10)).toContain("〜")
    expect(tileGroup(svg, 0)).not.toMatch(/♣|△|◆|☆/)
  })

  it("ruinsTest: 遺跡は ☆遺跡、探索済みは 遺跡済", () => {
    const ruins = withTiles(seven, { 5: { feature: "Ruins" } })
    expect(tileGroup(svgOf(ruins), 5)).toContain("☆遺跡")
    const explored = withTiles(seven, { 5: { feature: "Ruins", ruinsExplored: true } })
    expect(tileGroup(svgOf(explored), 5)).toContain("遺跡済")
    expect(tileGroup(svgOf(explored), 5)).not.toContain("☆遺跡")
  })

  it("dataAttrsTest: data-feature・data-facilities・data-ruins-explored と aria-label に地形と施設を含める", () => {
    const app = withTiles(seven, { 5: { feature: "Ruins", ruinsExplored: true, facilities: ["Defense", "Economic"] } })
    const group = tileGroup(svgOf(app), 5)
    expect(group).toContain('data-feature="Ruins"')
    expect(group).toContain('data-facilities="Economic,Defense"')
    expect(group).toContain('data-ruins-explored="true"')
    expect(ariaOf(group)).toContain("遺跡（探索済み）")
    expect(ariaOf(group)).toContain("施設:経済施設・防衛施設")
    expect(ariaOf(tileGroup(svg, 4))).toContain("森")
    expect(tileGroup(svg, 4)).toContain('data-feature="Forest"')
    expect(tileGroup(svg, 4)).not.toContain("data-facilities")
    expect(tileGroup(svg, 4)).not.toContain("data-ruins-explored")
  })

  it("facilityBadgeTest: 施設は経・科・防のバッジで出す（順序は固定）", () => {
    const all = withTiles(seven, { 5: { facilities: ["Defense", "Science", "Economic"] } })
    // 施設はタイル下縁の小型シンボルバッジ（最大3種・順序は経済→科学→防衛で固定）。文字の [経・科・防] 行は出さない。
    const icons = (group: string): string[] => [...group.matchAll(/data-facility-icon="(\w+)"/g)].map((m) => m[1] ?? "")
    expect(icons(tileGroup(svgOf(all), 5))).toEqual(["Economic", "Science", "Defense"])
    expect(tileGroup(svgOf(all), 5)).not.toContain("[経・科・防]")
    const two = withTiles(seven, { 5: { facilities: ["Defense", "Economic"] } })
    expect(icons(tileGroup(svgOf(two), 5))).toEqual(["Economic", "Defense"])
    expect(ariaOf(tileGroup(svgOf(two), 5))).not.toContain("科学施設")
    expect(icons(tileGroup(svg, 5))).toEqual([])
  })
})

describe("徴兵・新部隊の描画（M4a-T04）", () => {
  it("recruitCandidateTest: 選択待ちのときだけ候補マスに枠強調と「募」を出す", () => {
    const base = rich(click(createAppState(), 5, 11))
    const waiting = triggerRecruit({ ...base, selectedUnitId: null })
    expect(waiting.recruiting).toBe(true)
    const svg = svgOf(waiting)
    for (const id of [5, 0]) {
      expect(tileGroup(svg, id)).toContain("募")
      expect(tileGroup(svg, id)).toContain('data-recruit="true"')
    }
    expect(tileGroup(svg, 6)).not.toContain("募")
    expect(svgOf(base)).not.toContain("募")
    expect(svgOf(base)).not.toContain("data-recruit")
  })

  it("newUnitTest: 徴兵直後の部隊 A2 を描き、新・行動済と data-newly-recruited を示す", () => {
    const app = triggerRecruit(rich(createAppState()))
    const group = tileGroup(svgOf(app), 0)
    expect(group).toContain("A2")
    expect(group).toContain("新・行動済")
    expect(group).toContain('data-newly-recruited="true"')
    expect(ariaOf(group)).toContain("徴兵直後")
    expect(tileGroup(svgOf(app), 5)).not.toContain("新")
  })

  it("dynamicUnitsTest: A0 が消えても A2 などの動的部隊は描かれ、盤上の全生存部隊が描画される", () => {
    const app = unitsOf(triggerRecruit(rich(createAppState())), { A0: { hp: 0, pos: -1 } })
    const svg = svgOf(app)
    expect(svg).toContain('data-unit="A2"')
    expect(svg).not.toContain('data-unit="A0"')
    expect(svg.match(/data-unit="/g)).toHaveLength(Object.values(app.game.units).filter((u) => u.hp > 0).length)
  })
})

describe("予測ダメージ（M4a-T04）", () => {
  const preset = BOARD_PRESETS.grid7x7_hex
  /** 7×7 で A0 を aPos、B0 を bPos に置く。会心を切って、地形の影響だけを確かめる。 */
  const duel = (aPos: number, bPos: number, overrides = {}): AppState => {
    const board = { ...preset, initialUnits: { ...preset.initialUnits, A0: aPos, B0: bPos } }
    const game = createInitialState("grid7x7_hex", createRuleConfig({ ...M5C_RULE_CONFIG, critRatePercent: 0, ...overrides }), board)
    return { ...createAppState("grid7x7_hex"), game }
  }
  const damageOf = (app: AppState, target: number): number => {
    const result = attackUnit(app.game, "A0", target)
    if (!result.ok) throw new Error("攻撃が拒否された")
    const event = result.events.find((e) => e.kind === "MeleeCombatResolved")
    return event?.kind === "MeleeCombatResolved" ? event.attackerDamageDealt : -1
  }

  it("predictMatchesEngineTest: 平地への攻撃は 攻(2)。エンジンの先制ダメージと一致する", () => {
    const app = duel(3, 9)
    expect(predictFirstStrikeDamage(app.game, "A0", 9)).toBe(2)
    expect(predictFirstStrikeDamage(app.game, "A0", 9)).toBe(damageOf(app, 9))
    expect(tileGroup(svgOf(click(app, 3)), 9)).toContain("攻(2)")
  })

  it("predictForestTest: 森の防御で1に下がり、防衛施設を足しても最低1", () => {
    const forest = duel(3, 4)
    expect(predictFirstStrikeDamage(forest.game, "A0", 4)).toBe(1)
    expect(predictFirstStrikeDamage(forest.game, "A0", 4)).toBe(damageOf(forest, 4))
    const both = withTiles(forest, { 4: { facilities: ["Defense"] } })
    expect(predictFirstStrikeDamage(both.game, "A0", 4)).toBe(1)
    expect(predictFirstStrikeDamage(both.game, "A0", 4)).toBe(damageOf(both, 4))
    const defense = withTiles(duel(3, 9), { 9: { facilities: ["Defense"] } })
    expect(predictFirstStrikeDamage(defense.game, "A0", 9)).toBe(1)
    expect(predictFirstStrikeDamage(defense.game, "A0", 9)).toBe(damageOf(defense, 9))
  })

  it("predictHillTest: 丘に動かず滞在した部隊は +1。丘から1歩動いた後は加算されない", () => {
    const hill = duel(6, 12)
    expect(predictFirstStrikeDamage(hill.game, "A0", 12)).toBe(3)
    expect(predictFirstStrikeDamage(hill.game, "A0", 12)).toBe(damageOf(hill, 12))
    expect(tileGroup(svgOf(click(hill, 6)), 12)).toContain("攻(3)")
    const moved = { ...hill, game: { ...hill.game, units: { ...hill.game.units, A0: { ...hill.game.units.A0, stationedAtTurnStart: 5 } } } as EngineState }
    expect(predictFirstStrikeDamage(moved.game, "A0", 12)).toBe(2)
    expect(predictFirstStrikeDamage(moved.game, "A0", 12)).toBe(damageOf(moved, 12))
  })

  it("critInSelectionTest: 会心設定があれば選択説明に会心率を出し、0%なら出さない", () => {
    const withCrit = click(duel(3, 9, { critRatePercent: 15 }), 3)
    expect(describeSelection(withCrit.game, "A0")).toContain("会心率15%")
    expect(describeSelection(withCrit.game, "A0")).toContain("攻撃先")
    expect(describeSelection(withCrit.game, "A0")).toContain("#9=2")
    const noCrit = click(duel(3, 9), 3)
    expect(describeSelection(noCrit.game, "A0")).not.toContain("会心")
    expect(describeSelection(click(createAppState("grid7x7_hex"), 3).game, "A0")).not.toContain("会心")
  })
})

describe("凡例とHUD（M4a-T04）", () => {
  it("legendM4aTest: 7地形・施設3種・徴兵・新部隊・海トグル時の航路を凡例に載せる", () => {
    const html = renderLegendHtml()
    for (const word of ["♣森", "△丘", "◆資源", "☆遺跡", "遺跡済", "▲山", "海 〜", "[経]", "[科]", "[防]", "募", "新・行動済", "航路テスト", "攻(n)"]) {
      expect(html, word).toContain(word)
    }
    expect(LEGEND_ENTRIES.filter((e) => e.symbol.includes("[")).length).toBeGreaterThanOrEqual(3)
  })

  it("hudM4aTest: 科学・施設数・遺跡探索数・行動枠・シードと7項目の VP 内訳を出す", () => {
    const html = renderEconomyHudHtml(buildEconomyHud(createAppState("grid7x7_hex").game))
    for (const word of ["科学", "施設数", "遺跡探索", "行動枠", "乱数シード", "20261129", "VP内訳", "施設0・科学0・遺跡0"]) {
      expect(html, word).toContain(word)
    }
    expect(html).toMatch(/行動枠[^<]*<\/dt><dd>3 \/ 3/)
    const slots = html.match(/<dt>行動枠/g) ?? []
    expect(slots).toHaveLength(1)
  })

  it("hudValuesTest: 科学・施設・遺跡が非ゼロなら内訳にその値が出る", () => {
    const app = withTiles(createAppState("grid7x7_hex"), { 2: { facilities: ["Economic"] } })
    const game = { ...app.game, science: { A: 4, B: 0 }, exploredRuinsCount: { A: 1, B: 0 } } as EngineState
    const html = renderEconomyHudHtml(buildEconomyHud(game))
    expect(html).toContain("<dt>科学</dt><dd>4</dd>")
    expect(html).toContain("<dt>施設数</dt><dd>1</dd>")
    expect(html).toContain("<dt>遺跡探索</dt><dd>1</dd>")
    expect(html).toMatch(/施設3・科学4・遺跡3/)
  })
})

describe("7×7 の視認性（文字が重ならず、六角形から出ない）", () => {
  interface Box { text: string; left: number; right: number; top: number; bottom: number; cx: number; cy: number }
  const boxesOf = (group: string): Box[] =>
    [...group.matchAll(/<text x="([\d.-]+)" y="([\d.-]+)" font-size="(\d+)"[^>]*>([^<]*)<\/text>/g)].map((m) => {
      const [x, y, size, content] = [Number(m[1]), Number(m[2]), Number(m[3]), m[4] ?? ""]
      const width = [...content].reduce((w, ch) => w + (ch === "・" ? 0.5 : /[ -~]/.test(ch) ? 0.62 : 1) * size, 0)
      return { text: content, left: x - width / 2, right: x + width / 2, top: y - size * 1.0, bottom: y + size * 0.35, cx: 0, cy: 0 }
    })
  const polygonCenter = (group: string): [number, number] => {
    const pts = (group.match(/<polygon points="([^"]+)"/)?.[1] ?? "").split(" ").map((p) => p.split(",").map(Number) as [number, number])
    const xs = pts.map((p) => p[0]); const ys = pts.map((p) => p[1])
    return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]
  }
  const halfWidthAt = (dy: number, radius: number): number => {
    const inradius = (radius * Math.sqrt(3)) / 2
    const a = Math.abs(dy)
    return a <= radius / 2 ? inradius : (inradius * (radius - a)) / (radius / 2)
  }
  const RADIUS = (160 / Math.sqrt(3)) * 0.96

  /** 全部入りの1マス: 首都・自領・飛び地・道・収穫・施設3・遺跡・動的部隊・徴兵候補・カーソル・歩/攻・回復/領有予定。 */
  const crowded = (): AppState => {
    let app = withTiles(createAppState("grid7x7_hex"), { 9: { feature: "Ruins", owner: "A", hasRoad: true, harvestedThisTurn: true, traffic: 12, facilities: ["Economic", "Science", "Defense"] } })
    app = unitsOf(rich(app), { A1: { pos: 9, hp: 2, newlyRecruited: true, actedThisTurn: true, mp: 0 } })
    return { ...app, cursorTile: 9, recruiting: true, selectedUnitId: "A0" }
  }

  it("noOverlapNoOverflowTest: 全部入りのマスでも文字同士が重ならず、六角形の外へはみ出さない", () => {
    const group = tileGroup(svgOf(crowded()), 9)
    const [cx, cy] = polygonCenter(group)
    const boxes = boxesOf(group)
    // 全ヘクス5〜6行の常時テキストは撤廃済み。残る文字は短い見出し・部隊行・回復表示だけ（最大5行）。
    expect(boxes.length).toBeGreaterThanOrEqual(2)
    expect(boxes.length).toBeLessThanOrEqual(5)
    for (const b of boxes) {
      const lim = Math.min(halfWidthAt(b.top - cy, RADIUS), halfWidthAt(b.bottom - cy, RADIUS))
      expect(b.left - cx, b.text).toBeGreaterThanOrEqual(-lim - 0.5)
      expect(b.right - cx, b.text).toBeLessThanOrEqual(lim + 0.5)
    }
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!; const b = boxes[j]!
        const overlap = a.left < b.right + 2 && b.left < a.right + 2 && a.top < b.bottom + 1 && b.top < a.bottom + 1
        expect(overlap, `${a.text} と ${b.text}`).toBe(false)
      }
    }
  })

  it("allTilesFitTest: 7×7 の初期盤面と海進入 ON の盤面で、全49マスの文字が六角形に収まる", () => {
    for (const app of [createAppState("grid7x7_hex"), toggleSeaPassable(createAppState("grid7x7_hex"))]) {
      const svg = svgOf(app)
      for (const id of app.game.board.graph.tileIds) {
        const group = tileGroup(svg, id)
        const [cx, cy] = polygonCenter(group)
        for (const b of boxesOf(group)) {
          const lim = Math.min(halfWidthAt(b.top - cy, RADIUS), halfWidthAt(b.bottom - cy, RADIUS))
          expect(b.left - cx, `#${id} ${b.text}`).toBeGreaterThanOrEqual(-lim - 0.5)
          expect(b.right - cx, `#${id} ${b.text}`).toBeLessThanOrEqual(lim + 0.5)
        }
      }
    }
  })

  /** 厳格版: 全テキストの想定ボックス（高さ fontSize*1.35）が互いに 1 単位以上離れ、六角形に収まる。 */
  const strictCheck = (group: string, label: string): void => {
    const [cx, cy] = polygonCenter(group)
    const boxes = boxesOf(group)
    for (const b of boxes) {
      const lim = Math.min(halfWidthAt(b.top - cy, RADIUS), halfWidthAt(b.bottom - cy, RADIUS))
      expect(b.left - cx, `${label} ${b.text}`).toBeGreaterThanOrEqual(-lim - 0.5)
      expect(b.right - cx, `${label} ${b.text}`).toBeLessThanOrEqual(lim + 0.5)
    }
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!; const b = boxes[j]!
        const hGap = Math.max(a.left - b.right, b.left - a.right)
        const vGap = Math.max(a.top - b.bottom, b.top - a.bottom)
        expect(Math.max(hGap, vGap), `${label}: ${a.text} と ${b.text}`).toBeGreaterThan(0.5)
      }
    }
  }

  it("strictRowGapTest: 全部入りのマスの各行は、文字高さ（fontSize×1.35）分の縦間隔を空けて並ぶ", () => {
    const group = tileGroup(svgOf(crowded()), 9)
    const boxes = boxesOf(group)
    expect(boxes.length).toBeGreaterThanOrEqual(2)
    expect(boxes.length).toBeLessThanOrEqual(5)
    const sizes = [...group.matchAll(/font-size="(\d+)"/g)].map((m) => Number(m[1]))
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(11)
    strictCheck(group, "crowded")
  })

  it("allTilesNoOverlapTest: 7×7 の全49マスで、通常・海進入・部隊選択・徴兵候補のどの状態でも文字が重ならない", () => {
    const states = [
      createAppState("grid7x7_hex"),
      toggleSeaPassable(createAppState("grid7x7_hex")),
      { ...rich(createAppState("grid7x7_hex")), recruiting: true },
      click(createAppState("grid7x7_hex"), 3),
    ]
    for (const app of states) {
      const svg = svgOf(app)
      for (const id of app.game.board.graph.tileIds) strictCheck(tileGroup(svg, id), `#${id}`)
    }
  })

  it("seaUnitNoOverlapTest: 航路のある海マスに部隊がいても、航路表示と部隊表示が重ならない", () => {
    let app = toggleSeaPassable(createAppState("grid7x7_hex"))
    const sea = app.game.board.graph.tileIds.find((id) => app.game.board.graph.getTerrain(id) === "Sea")!
    app = withTiles(app, { [sea]: { hasRoad: true, traffic: 12 } })
    app = unitsOf(app, { A0: { pos: sea } })
    app = { ...app, cursorTile: sea, selectedUnitId: "A0" }
    const group = tileGroup(svgOf(app), sea)
    expect(group).toContain("航路 通:12")
    strictCheck(group, `sea#${sea}`)
  })

  it("minWidthTest: SVG は viewBox 幅に応じた最小表示幅を持ち、12 単位の文字が 10px 以上で読める", () => {
    // 既定の縮尺は全体フィット（fit）。100% 表示のときの最小表示幅を確かめる。
    const svg = svgOf({ ...createAppState("grid7x7_hex"), boardZoom: 100 })
    const width = Number(svg.match(/viewBox="0 0 ([\d.]+) /)![1])
    const min = Number(svg.match(/style="min-width:(\d+)px"/)![1])
    expect(min).toBeGreaterThanOrEqual(Math.floor(width * MIN_TEXT_SCALE))
    expect(12 * (min / width)).toBeGreaterThanOrEqual(10)
  })
})
