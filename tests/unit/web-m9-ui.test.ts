// M9b: Web UI と観測射影の M9 本番仕様対応テスト（4 文明選択・実効徴兵/技術/経済コスト・鉄/鉱石表示・霧非漏洩・凡例/HTML）。
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { endPlayerTurn, projectObservation, stepUnit } from "../../src/core/engine.ts"
import { DEFAULT_RULE_CONFIG, M10_RULE_CONFIG, M15_RULE_CONFIG } from "../../src/core/ruleset.ts"
import type { EngineState } from "../../src/core/validation.ts"
import { LEGEND_ENTRIES, buildBoardView, renderBoardSvg, renderEconomyHudHtml, renderLegendHtml } from "../../src/web/board.ts"
import {
  availableActions,
  buildEconomyHud,
  createAppState,
  describeTileDetail,
  setCivilization,
} from "../../src/web/controller.ts"
import { ok } from "./helpers/m4b-craft.ts"

const htmlText = (): string => readFileSync(new URL("../../index.html", import.meta.url), "utf8")

function tileGroup(svg: string, tileId: number): string {
  const marker = `data-tile-id="${tileId}"`
  const idx = svg.indexOf(marker)
  if (idx < 0) throw new Error(`tile #${tileId} not found`)
  const start = svg.lastIndexOf("<g ", idx)
  const end = svg.indexOf("</g>", idx)
  return svg.slice(start, end + 4)
}

function pickConnectedLandTiles(base: EngineState, count: number, exclude: readonly number[] = []): number[] {
  const out: number[] = []
  const seen = new Set<number>()
  const queue = [base.board.capitals.A]
  seen.add(queue[0])
  while (queue.length > 0 && out.length < count) {
    const cur = queue.shift()!
    if (!exclude.includes(cur)) out.push(cur)
    for (const next of base.board.graph.neighbors(cur)) {
      if (seen.has(next) || base.board.graph.getTerrain(next) !== "Land" || exclude.includes(next)) continue
      seen.add(next)
      queue.push(next)
    }
  }
  return out
}

describe("M9b Web UI: 既定 M9 ルール・文明設定・コスト連動", () => {
  it("createAppState() は grid6x6_hex + M10_RULE_CONFIG + 無印文明で初期化され、マス1鉄による徴兵費6を反映する", () => {
    const app = createAppState()
    expect(app.boardId).toBe("grid6x6_hex")
    expect(app.baseConfig).toBe(DEFAULT_RULE_CONFIG)
    expect(app.baseConfig).toBe(M15_RULE_CONFIG)
    expect(app.civilizations).toEqual({ A: "none", B: "none" })
    expect(app.game.config.resourceVariants).toEqual({
      1: "iron_recruit_0t",
      34: "iron_recruit_0t",
      11: "ore_front",
      24: "ore_front",
    })

    // A はマス 1（iron_recruit_0t）を接続領有しているため徴兵費 6
    const actions5 = availableActions({ ...app, game: { ...app.game, treasury: { A: 5, B: 0 } } })
    expect(actions5.recruitCost).toBe(6)
    expect(actions5.canRecruit).toBe(false)

    const actions6 = availableActions({ ...app, game: { ...app.game, treasury: { A: 6, B: 0 } } })
    expect(actions6.recruitCost).toBe(6)
    expect(actions6.canRecruit).toBe(true)
  })

  it("setCivilization で軍事・科学・経済・偵察文明の選択とログ・効果・HUD が連動する", () => {
    const base = createAppState()

    // 軍事文明: T1 から Combat 所持・ログ記録
    const mil = setCivilization(base, "A", "military")
    expect(mil.civilizations).toEqual({ A: "military", B: "none" })
    expect(mil.game.techs.A).toEqual(["Combat"])
    expect(mil.game.techFirstUnlockedTurn.Combat).toBeNull()
    expect(mil.log.at(-1)?.text).toContain("軍事文明")

    // 科学文明: A 手番では中世コスト 32、B 手番では 36
    const sci = setCivilization(base, "A", "science")
    expect(availableActions(sci).techs.Medieval.cost).toBe(32)
    const sciBTurn = { ...sci, game: ok(endPlayerTurn(sci.game)).state }
    expect(availableActions(sciBTurn).techs.Medieval.cost).toBe(36)

    // 経済文明: M10 では A の経済勝利資金目標が 84(90-6) になり、自力接続 8・資金 84 で achieved
    const econ = setCivilization(base, "A", "economic")
    const selfTiles = pickConnectedLandTiles(econ.game, 8, [27, 33, 34])
    const tiles = { ...econ.game.tiles }
    const tileFirstOwner = { ...econ.game.tileFirstOwner }
    for (const t of selfTiles) {
      tiles[t] = { ...tiles[t], owner: "A" }
      tileFirstOwner[t] = "A"
    }
    const econReady: EngineState = {
      ...econ.game,
      tiles,
      tileFirstOwner,
      connectedTiles: { ...econ.game.connectedTiles, A: selfTiles },
      treasury: { A: 84, B: 0 },
    }
    const hud = buildEconomyHud(econReady, "A")
    expect(hud.rows.A.civilization).toBe("economic")
    expect(hud.rows.A.progress?.treasuryTarget).toBe(84)
    expect(hud.rows.A.progress?.achieved).toBe(true)
    expect(renderEconomyHudHtml(hud)).toContain("経済文明")

    // 偵察文明: 1 歩目の移動で隣接マス（マス 7 で マス 13）の霧が晴れる
    const scout = setCivilization(base, "A", "scout")
    const stdMoved = ok(stepUnit(base.game, "A1", 7)).state
    const scoutMoved = ok(stepUnit(scout.game, "A1", 7)).state
    expect(stdMoved.fog.A.exploredTiles).not.toContain(13)
    expect(scoutMoved.fog.A.exploredTiles).toContain(13)
  })
})

describe("M9b Web UI: 鉄・鉱石の描画・詳細・霧非漏洩・HTML/凡例", () => {
  it("視界内と God で ⚒鉄 / ◈鉱石 と効果を描画し、未探索マスでは種類や効果を一切漏らさない", () => {
    const app = createAppState()
    const svgA = renderBoardSvg(buildBoardView(app))

    // マス 1（A 初期接続の鉄）は SVG と詳細に鉄・徴兵費-2 が表示される
    const tile1Group = tileGroup(svgA, 1)
    expect(tile1Group).toContain("⚒鉄")
    const detail1 = describeTileDetail(app.game, 1, null, "A")
    const detail1Text = detail1.rows.map((r) => `${r.label}:${r.value}`).join("\n")
    expect(detail1Text).toContain("鉄")
    expect(detail1Text).toContain("徴兵費-2")

    // 未探索の外周鉱石（マス 11・24）は霧あり A 視点で一切情報を漏らさない
    expect(projectObservation(app.game, "A").tiles[11]?.visibility).toBe("Unexplored")
    for (const hiddenId of [11, 24]) {
      const hiddenGroup = tileGroup(svgA, hiddenId)
      expect(hiddenGroup).toContain('data-visibility="Unexplored"')
      for (const banned of ["◈鉱石", "⚒鉄", "鉱石", "鉄", "先着科学", "徴兵費"]) {
        expect(hiddenGroup, `#${hiddenId}`).not.toContain(banned)
      }
      const hiddenDetail = describeTileDetail(app.game, hiddenId, null, "A")
      const hiddenText = hiddenDetail.rows.map((r) => `${r.label}:${r.value}`).join("\n")
      expect(hiddenText).not.toMatch(/鉱石|鉄|先着科学|徴兵費/)
    }

    // God 視点ではマス 11 に ◈鉱石 と 先着科学+2・安定科学+1 が出る
    const godSvg = renderBoardSvg(buildBoardView({ ...app, viewMode: "God" }))
    expect(tileGroup(godSvg, 11)).toContain("◈鉱石")
    const detail11 = describeTileDetail(app.game, 11, null, "God")
    const detail11Text = detail11.rows.map((r) => `${r.label}:${r.value}`).join("\n")
    expect(detail11Text).toContain("鉱石")
    expect(detail11Text).toContain("先着科学+2")
  })

  it("index.html に #civ-a / #civ-b と資源・文明説明があり、凡例に ⚒鉄・◈鉱石・文明が含まれる", () => {
    const html = htmlText()
    expect(html).toContain('id="civ-a"')
    expect(html).toContain('id="civ-b"')
    expect(html).toContain("初期⚒鉄・外周◈鉱石配置")

    const legendText = LEGEND_ENTRIES.map((e) => `${e.symbol} ${e.label}`).join("\n")
    expect(legendText).toContain("⚒鉄")
    expect(legendText).toContain("◈鉱石")
    expect(legendText).toContain("文明")
    expect(renderLegendHtml()).toContain("◈鉱石")
  })
})
