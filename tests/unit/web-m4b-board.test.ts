// M4b-T04: 盤面 SVG・HUD・凡例・選択説明のテスト（TDD: 先に書く）。
import { describe, expect, it } from "vitest"
import {
  LEGEND_ENTRIES,
  buildBoardView,
  describeSelection,
  predictRangedDamage,
  renderBoardSvg,
  renderEconomyHudHtml,
  renderLegendHtml,
} from "../../src/web/board.ts"
import { buildEconomyHud, clickOrActivateTile, createAppState as createFogAppState } from "../../src/web/controller.ts"
import type { AppState } from "../../src/web/controller.ts"

/** M5a-T04 後方互換: M3〜M4b の描画テストは「全マス・両経済が見える」前提なので、全公開（God）視点で確かめる。霧の描画は web-m5a-fog.test.ts。 */
const createAppState = (...args: Parameters<typeof createFogAppState>): AppState => ({ ...createFogAppState(...args), viewMode: "God" })
import { craftB, init7b } from "./helpers/m4b-craft.ts"
import type { PatchB } from "./helpers/m4b-craft.ts"

function scene(patch: PatchB = {}, overrides: Parameters<typeof init7b>[0] = { critRatePercent: 0 }): AppState {
  const game = craftB(init7b(overrides), patch)
  return { ...createAppState("grid7x7_hex"), game, cursorTile: game.units.A0.pos }
}
const RANGED: PatchB = { techs: { A: ["Combat"] }, units: { A1: { pos: 16 }, B1: { pos: 14 } } }
const click = (app: AppState, ...tiles: number[]): AppState => tiles.reduce((s, t) => clickOrActivateTile(s, t), app)
const svgOf = (app: AppState): string => renderBoardSvg(buildBoardView(app))
const tileGroup = (svg: string, id: number): string => {
  const start = svg.indexOf(`<g data-tile-id="${id}"`)
  return svg.slice(start, svg.indexOf("</g>", start))
}

interface Box { readonly text: string; readonly x0: number; readonly x1: number; readonly y0: number; readonly y1: number }
/** タイル内の text 要素の概算の外接矩形（全角は 1em、半角は 0.6em）。 */
function textBoxes(group: string): Box[] {
  return [...group.matchAll(/<text x="([-\d.]+)" y="([-\d.]+)" font-size="(\d+)"[^>]*>([^<]*)<\/text>/g)].map((m) => {
    const x = Number(m[1]); const y = Number(m[2]); const size = Number(m[3]); const text = m[4]
    const width = [...text].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 255 ? size : size * 0.6), 0)
    return { text, x0: x - width / 2, x1: x + width / 2, y0: y - size * 0.85, y1: y + size * 0.2 }
  })
}
function overlaps(boxes: readonly Box[]): string[] {
  const found: string[] = []
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]; const b = boxes[j]
      if (a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1) found.push(`${a.text}×${b.text}`)
    }
  }
  return found
}

describe("長距離攻撃の盤面表示（M4b-T04）", () => {
  it("boardRangedTargetsTest: BoardView に長距離の標的が入り、選択がなければ空", () => {
    const app = click(scene(RANGED), 16)
    expect(buildBoardView(app).rangedTargets).toEqual([14])
    expect(buildBoardView(scene(RANGED)).rangedTargets).toEqual([])
  })

  it("boardRangedMarkerTest: 標的マスに 射(n) の文字・紫の枠・data 属性があり、色だけに頼らない", () => {
    const svg = svgOf(click(scene(RANGED), 16))
    const g = tileGroup(svg, 14)
    expect(g).toContain("射(2)")
    expect(g).toContain('data-ranged="true"')
    expect(g).toContain('data-predicted-ranged-damage="2"')
    expect(g).toContain("#7c3aed")
    expect(g).toContain("長距離攻撃できる")
    expect(g).not.toContain('data-attack="true"')
    expect(tileGroup(svg, 3)).not.toContain("射(")
  })

  it("boardRangedPredictTest: 予測は 射撃力＋丘−森−防衛施設（最低1）で、防衛施設の目標は反撃ありを示す", () => {
    const app = click(scene({ ...RANGED, facilities: { 14: ["Defense"] } }), 16)
    expect(predictRangedDamage(app.game, "A1", 14)).toBe(1)
    expect(tileGroup(svgOf(app), 14)).toContain("射(1)")
    expect(tileGroup(svgOf(app), 14)).toContain("反撃あり")
  })

  it("boardRangedSeaTargetTest: 海上の敵も射撃でき、海記号・航路・部隊バッジ・射が重ならない", () => {
    const patch: PatchB = { techs: { A: ["Combat"] }, units: { A1: { pos: 14 }, B1: { pos: 22 } }, owners: {} }
    for (const withCursor of [false, true]) {
      const base = click(scene(patch), 14)
      const app: AppState = { ...base, cursorTile: withCursor ? 22 : base.cursorTile }
      const g = tileGroup(svgOf(app), 22)
      expect(g).toContain("射(")
      expect(g).toContain("〜")
      expect(g).toContain("B1")
      expect(overlaps(textBoxes(g))).toEqual([])
    }
  })

  it("boardNoOverlapTest: 標的マス・選択部隊のマス・カーソルが重なっても文字が重ならない", () => {
    const base = click(scene(RANGED), 16)
    for (const cursor of [14, 16, 9]) {
      const svg = svgOf({ ...base, cursorTile: cursor })
      for (const id of [14, 16, cursor]) expect(overlaps(textBoxes(tileGroup(svg, id))), `タイル${id} カーソル${cursor}`).toEqual([])
    }
  })

  it("boardSeaRouteUnitTest: 航路化した海マスに部隊が乗っても 航路 と部隊バッジが重ならない", () => {
    const game = craftB(init7b(), { units: { B1: { pos: 22 } } })
    const tile = game.tiles[22]
    const app: AppState = { ...createAppState("grid7x7_hex"), game: { ...game, tiles: { ...game.tiles, 22: { ...tile, hasRoad: true, traffic: 3 } } } }
    const g = tileGroup(svgOf(app), 22)
    expect(g).toContain("航路 通:3")
    expect(overlaps(textBoxes(g))).toEqual([])
  })
})

describe("HUD・凡例・選択説明（M4b-T04）", () => {
  it("hudTechsTest: 解禁技術（日本語名と数）・技術VP・8項目のVP内訳を出す", () => {
    const app = scene({ techs: { A: ["Combat", "Navigation"] } })
    const html = renderEconomyHudHtml(buildEconomyHud(app.game))
    expect(html).toContain("解禁技術")
    expect(html).toContain("戦闘・航海 (2)")
    expect(html).toContain("なし")
    expect(html).toContain("技術10")
    expect(html).toMatch(/VP合計\d+（接続\d+・飛地\d+・資金\d+・撃破\d+・施設\d+・科学\d+・遺跡\d+・技術\d+）/)
  })

  it("legendM4bTest: 凡例に 技術・追加研究・射(n)・防衛施設の長距離反撃・海進入/航路・科学勝利 がある", () => {
    const text = LEGEND_ENTRIES.map((e) => `${e.symbol} ${e.label}`).join("\n")
    for (const word of ["射(n)", "技術", "追加研究", "長距離反撃", "航路", "科学勝利"]) expect(text, word).toContain(word)
    expect(renderLegendHtml()).toContain("射(n)")
  })

  it("selectionRangedTest: 選択説明に長距離の標的と予測ダメージ、未解禁なら戦闘技術の案内", () => {
    const app = click(scene(RANGED), 16)
    const text = describeSelection(app.game, app.selectedUnitId)
    expect(text).toContain("射撃先:#14")
    expect(text).toContain("予測長距離ダメージ:#14=2")
    const noTech = click(scene({ units: { A1: { pos: 16 }, B1: { pos: 14 } } }), 16)
    expect(describeSelection(noTech.game, noTech.selectedUnitId)).toContain("戦闘技術")
    expect(describeSelection(noTech.game, noTech.selectedUnitId)).toContain("射撃先:なし")
  })
})
