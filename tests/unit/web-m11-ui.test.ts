// M11: 古代地中海ビジュアル・UI・フレーバーテキスト（flavor.ts・カスタムSVG・タイトル/ガイド/リザルト・開発者機能折りたたみ）の検証。
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { CIVILIZATION_IDS, createInitialState } from "../../src/core/engine.ts"
import { FACILITY_TYPES, TECH_IDS } from "../../src/core/types.ts"
import { CLASSIC_RUINS_OPTION_ID, getRuinsRewardPool } from "../../src/core/ruins.ts"
import { M8_RULE_CONFIG } from "../../src/core/ruleset.ts"
import { buildBoardView, renderBoardSvg, renderEconomyHudHtml, renderRuinsChoiceOptionsHtml } from "../../src/web/board.ts"
import { buildEconomyHud, createAppState, setCivilization } from "../../src/web/controller.ts"
import {
  CIVILIZATION_FLAVOR,
  FACILITY_FLAVOR,
  RUINS_FLAVOR,
  RULE_GUIDE_SECTIONS,
  TECH_FLAVOR,
  formatVictoryEpilogue,
} from "../../src/web/flavor.ts"

const htmlText = (): string => readFileSync(new URL("../../index.html", import.meta.url), "utf8")

describe("M11 フレーバーテキスト（flavor.ts 純粋モジュール）", () => {
  it("全5文明・5部族+古典遺跡・4技術・3施設・ルールガイドの定義が漏れなく非空", () => {
    for (const civ of CIVILIZATION_IDS) {
      const f = CIVILIZATION_FLAVOR[civ]
      expect(f, civ).toBeDefined()
      expect(f.title.length, civ).toBeGreaterThan(0)
      expect(f.emblem.length, civ).toBeGreaterThan(0)
      expect(f.tagline.length, civ).toBeGreaterThan(0)
      expect(f.lore.length, civ).toBeGreaterThan(0)
      expect(f.strategyHint.length, civ).toBeGreaterThan(0)
    }

    const tribeIds = [CLASSIC_RUINS_OPTION_ID, ...getRuinsRewardPool(M8_RULE_CONFIG).map((o) => o.id)]
    for (const id of tribeIds) {
      const r = RUINS_FLAVOR[id]
      expect(r, id).toBeDefined()
      expect(r.emblem.length, id).toBeGreaterThan(0)
      expect(r.tribeTitle.length, id).toBeGreaterThan(0)
      expect(r.story.length, id).toBeGreaterThan(0)
    }

    for (const tech of TECH_IDS) {
      const t = TECH_FLAVOR[tech]
      expect(t, tech).toBeDefined()
      expect(t.epithet.length, tech).toBeGreaterThan(0)
      expect(t.lore.length, tech).toBeGreaterThan(0)
      expect(t.tacticalNote.length, tech).toBeGreaterThan(0)
    }

    for (const fac of FACILITY_TYPES) {
      const info = FACILITY_FLAVOR[fac]
      expect(info, fac).toBeDefined()
      expect(info.title.length, fac).toBeGreaterThan(0)
      expect(info.tacticalNote.length, fac).toBeGreaterThan(0)
    }

    expect(RULE_GUIDE_SECTIONS.length).toBeGreaterThanOrEqual(4)
    for (const sec of RULE_GUIDE_SECTIONS) {
      expect(sec.title.length).toBeGreaterThan(0)
      expect(sec.items.length).toBeGreaterThan(0)
    }
  })

  it("formatVictoryEpilogue が全勝敗×勝利理由で文明称号入りのエピローグを返す", () => {
    const civs = { A: "economic", B: "military" } as const
    for (const [winner, reason] of [
      ["WinnerA", "CapitalFall"],
      ["WinnerA", "ScienceVictory"],
      ["WinnerA", "EconomicVictory"],
      ["WinnerA", "VpVictory"],
      ["WinnerB", "CapitalFall"],
      ["WinnerB", "ScienceVictory"],
      ["WinnerB", "EconomicVictory"],
      ["WinnerB", "VpVictory"],
      ["Draw", "Draw"],
    ] as const) {
      const ep = formatVictoryEpilogue(winner, reason, civs)
      expect(ep.title.length).toBeGreaterThan(0)
      expect(ep.subtitle.length).toBeGreaterThan(0)
      expect(ep.body.length).toBeGreaterThan(0)
    }
    const econWin = formatVictoryEpilogue("WinnerA", "EconomicVictory", civs)
    expect(econWin.body).toContain(CIVILIZATION_FLAVOR.economic.title)
  })
})

describe("M11 カスタムSVGアート・ユニット状態・HUDプログレスバー", () => {
  it("renderBoardSvg が地形・資源・遺跡・首都・部隊HPバー・霧雲にカスタムベクターアートを描きつつ <rect と霧漏洩を出さない", () => {
    const app = { ...createAppState("grid6x6_hex"), viewMode: "God" as const }
    const svg = renderBoardSvg(buildBoardView(app))
    expect(svg).not.toContain("<rect")
    expect(svg).toContain("<path ")
    expect(svg).toContain('data-unit-hp="4/4"')
    expect(svg).toContain('data-unit-ready="true"')

    // 霧あり A 視点では Unexplored に地形情報や敵行動可能情報が出ない
    const fogApp = createAppState("grid6x6_hex")
    const fogSvg = renderBoardSvg(buildBoardView(fogApp))
    expect(fogSvg).not.toContain("<rect")
    const unexploredIdx = fogSvg.indexOf('data-visibility="Unexplored"')
    expect(unexploredIdx).toBeGreaterThan(-1)
    const gStart = fogSvg.lastIndexOf("<g ", unexploredIdx)
    const gEnd = fogSvg.indexOf("</g>", unexploredIdx)
    const fogGroup = fogSvg.slice(gStart, gEnd + 4)
    expect(fogGroup).not.toContain("fill-opacity")
    expect(fogGroup).not.toContain("data-terrain-art")
  })

  it("renderEconomyHudHtml が進行バーと古代称号を含み、相手秘匿時は進行値を漏らさない", () => {
    const app = setCivilization(createAppState("grid6x6_hex"), "A", "economic")
    const html = renderEconomyHudHtml(buildEconomyHud(app.game, "A"))
    expect(html).toContain(CIVILIZATION_FLAVOR.economic.title)
    expect(html).toContain("hud-progress-fill")
    // B は秘匿状態のため B カードには progress bar が入らない
    const cardBStart = html.indexOf('data-player="B"')
    const cardB = html.slice(cardBStart)
    expect(cardB).toContain('data-economy-shown="false"')
    expect(cardB).not.toContain("hud-progress-fill")
  })

  it("renderRuinsChoiceOptionsHtml が部族物語フレーバーと報酬効果を表示する", () => {
    const state = createInitialState("grid6x6_hex", M8_RULE_CONFIG)
    const pool = getRuinsRewardPool(state.config).slice(0, 3)
    const html = renderRuinsChoiceOptionsHtml({ unitId: "A0", tileId: 10, candidates: pool })
    expect(html).toContain(RUINS_FLAVOR[pool[0]!.id]!.tribeTitle)
    expect(html).toContain("ruins-card")
  })
})

describe("M11 → M14-WP6 index.html: 2ステップ導入・モーダル群・開発者折りたたみ（旧 title-overlay / rules-modal 構造は廃止）", () => {
  it("必要な画面・モーダル・開発者折りたたみ要素を持ち、全 ID が一意で外部URLを含まない", () => {
    const html = htmlText()
    for (const id of [
      "archipelago-screen",
      "island-setup-screen",
      "game-screen",
      "island-back",
      "island-start",
      "island-civ-a",
      "island-civ-b",
      "setup-modes",
      "setup-ai-profile",
      "open-rules",
      "open-result",
      "guide-modal",
      "guide-body",
      "guide-close",
      "tech-modal",
      "economy-modal",
      "ruins-modal",
      "result-modal",
      "result-title",
      "result-epilogue",
      "result-scores",
      "result-rematch",
      "result-setup",
      "result-close",
      "export-replay",
      "log-drawer",
      "dev-drawer",
      "back-to-archipelago",
    ]) {
      expect(html, `#${id}`).toContain(`id="${id}"`)
    }
    // 旧タイトル・旧ルールガイドの構造は残さない。
    for (const id of ["title-overlay", "start-game", "open-setup", "rules-modal", "close-rules", "rules-body"]) expect(html, `#${id}`).not.toContain(`id="${id}"`)
    expect(html).toContain("<details id=\"dev-drawer\"")
    expect(html).toContain("--parchment")
    for (const island of ["classic_mediterranean", "astral_sanctuary", "ferro_cogs", "spore_veins"]) expect(html, island).toContain(`data-island="${island}"`)
    const ids = html.match(/id="([^"]+)"/g) ?? []
    expect(ids.length).toBe(new Set(ids).size)
    expect(html).not.toMatch(/https?:\/\/(?!www\.w3\.org)/)
  })

  it("ガイド・凡例・キー操作・拒否理由の言及を保ち、reduced-motion とフィードバックアニメのクラスがある", () => {
    const html = htmlText()
    for (const id of ["key-guide", "legend"]) expect(html, id).toContain(`id="${id}"`)
    expect(html).toContain("29種の拒否理由")
    expect(html).toContain("prefers-reduced-motion: reduce")
    for (const cls of [".fx-blink", ".fx-pulse", ".unit-halo", ".plan-ring", ".heal-seg"]) expect(html, cls).toContain(cls)
  })
})
