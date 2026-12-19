// 案A「菌糸灯ジオラマ」UI 刷新の契約テスト（スタイルガイド §2・§4・§5・§6・§8）。
// 盤面描画（3島のみ。古典地中海・島なしは従来描画）・素材の多重占有レイアウト・色覚非依存（A実線/B破線）・霧の非漏洩・HUD 配線を固定する。
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { freezeState } from "../../src/core/resolver.ts"
import { renderBoardSvg, buildBoardView, renderGoalStripHtml } from "../../src/web/board.ts"
import { DIORAMA_THEMES, dioramaLayout, dioramaSpores, dioramaThemeOf } from "../../src/web/diorama.ts"
import { renderIslandPreviewSvg } from "../../src/web/asset-pack.ts"
import { advanceAiTurn, createAppState, openIslandSetup, setMatchMode, setViewMode, startIslandMatch } from "../../src/web/controller.ts"
import type { AppState } from "../../src/web/controller.ts"
import { getIslandFlavor } from "../../src/web/flavors/index.ts"
import { BOARD_TERRAIN_KEYS } from "../../src/web/flavors/types.ts"

const ISLANDS = ["astral_sanctuary", "ferro_cogs", "spore_veins"] as const
const read = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8")
const tileGroup = (svg: string, id: number): string => {
  const start = svg.indexOf(`<g data-tile-id="${id}"`)
  return svg.slice(start, svg.indexOf("</g>", start) + 4)
}
const playing = (islandId: (typeof ISLANDS)[number] | "classic_mediterranean", viewMode: "God" | "A" = "God"): AppState => createAppState({ islandId, screen: "playing", viewMode })

describe("§8.2 盤面パレット（3島の terrain / memoryFill が確定値）", () => {
  const expected = {
    spore_veins: { Plain: "#22463a", Forest: "#16574d", Hill: "#4b4230", Resource: "#2c4a37", Ruins: "#3a2b4a", RuinsExplored: "#243438", Sea: "#0d3a42", Mountain: "#352c48" },
    astral_sanctuary: { Plain: "#3b4a6a", Forest: "#2d4a5e", Hill: "#4c5368", Resource: "#3c4b6b", Ruins: "#454368", RuinsExplored: "#323d52", Sea: "#12285a", Mountain: "#323b54" },
    ferro_cogs: { Plain: "#6e685b", Forest: "#5a5e52", Hill: "#7a6650", Resource: "#696256", Ruins: "#6b605c", RuinsExplored: "#54524c", Sea: "#34424f", Mountain: "#51545c" },
  } as const
  for (const island of ISLANDS) {
    it(`${island}: 地形の塗りが §8.2 の値で、資源3種は同色・記憶色は視界内より暗い`, () => {
      const { terrain, memoryFill } = getIslandFlavor(island).boardPalette
      for (const [key, value] of Object.entries(expected[island])) expect(terrain[key as keyof typeof terrain], key).toBe(value)
      expect(terrain.ResourceIron).toBe(terrain.Resource)
      expect(terrain.ResourceOre).toBe(terrain.Resource)
      const lum = (hex: string): number => [1, 3, 5].reduce((sum, i) => sum + parseInt(hex.slice(i, i + 2), 16), 0)
      for (const key of BOARD_TERRAIN_KEYS) expect(lum(memoryFill[key]), `${island}/${key}`).toBeLessThan(lum(terrain[key]))
    })
  }

  it("背景トークンは 背景グラデーションの中・外（§8.1）", () => {
    expect(getIslandFlavor("spore_veins").themeTokens).toMatchObject({ bg: "#0b2026", bgDeep: "#050b10", accent: "#2dd4bf", accentBright: "#e879f9" })
    expect(getIslandFlavor("astral_sanctuary").themeTokens).toMatchObject({ bg: "#0b1936", bgDeep: "#050c1d", accentBright: "#eab308" })
    expect(getIslandFlavor("ferro_cogs").themeTokens).toMatchObject({ bg: "#16181d", bgDeep: "#0b0d10", accentBright: "#f97316" })
  })
})

describe("ジオラマ盤面 SVG（3島）", () => {
  for (const island of ISLANDS) {
    it(`${island}: <defs> に光沢・記憶ハッチ・落ち影があり、<g> は36個（defs 内に <g> を置かない）で、常時の #番号・? ラベルを描かない`, () => {
      const svg = renderBoardSvg(buildBoardView(playing(island, "A")))
      expect(svg).toContain('data-diorama="true"')
      for (const id of ["hex-top-light", "memory-hatch", "prop-shadow", "fog-glow"]) expect(svg, id).toContain(`id="${id}"`)
      const defs = svg.slice(svg.indexOf("<defs>"), svg.indexOf("</defs>"))
      expect(defs).not.toMatch(/<g\b/)
      expect(svg.match(/<g\b/g)).toHaveLength(36)
      expect(svg.match(/<\/g>/g)).toHaveLength(36)
      expect(svg.match(/<title>/g)).toHaveLength(36)
      expect(svg).not.toMatch(/>#\d+ /)
      expect(svg).not.toMatch(/>\?<\/text>/)
      expect(svg).not.toContain("未探索<")
      // 上部光沢が各マスに重なる。
      expect(tileGroup(svg, 0)).toContain('fill="url(#hex-top-light)"')
    })
  }

  it("spore_veins のみ素材の輪郭補いなし、ferro_cogs は暖色の極薄ライト縁取りのフィルターを持つ（§8.1）", () => {
    expect(renderBoardSvg(buildBoardView(playing("spore_veins")))).not.toContain('flood-color="#ffecc8"')
    expect(renderBoardSvg(buildBoardView(playing("ferro_cogs")))).toContain('flood-color="#ffecc8"')
    expect(DIORAMA_THEMES.ferro_cogs.rim).toBe(true)
  })

  it("勢力A=実線の円（島のA色）・勢力B=破線の菱形（島のB色）で、色だけに頼らず識別できる", () => {
    for (const island of ISLANDS) {
      const theme = DIORAMA_THEMES[island]
      const app = playing(island)
      const svg = renderBoardSvg(buildBoardView(app))
      const a = Object.values(app.game.units).find((u) => u.owner === "A")!
      const b = Object.values(app.game.units).find((u) => u.owner === "B")!
      const ga = tileGroup(svg, a.pos)
      const gb = tileGroup(svg, b.pos)
      expect(ga, island).toMatch(new RegExp(`<ellipse data-unit="${a.id}"[^>]*stroke="${theme.sideA}"`))
      expect(ga).not.toMatch(/data-unit="[^"]+"[^>]*stroke-dasharray/)
      expect(gb, island).toMatch(new RegExp(`<polygon data-unit="${b.id}"[^>]*stroke="${theme.sideB}"[^>]*stroke-dasharray="6 3"`))
      // 領有の内周輪郭: A は実線 / B は破線 6 3。
      expect(ga).toMatch(new RegExp(`data-owner-ring="A"[^>]*stroke="${theme.sideA}"`))
      expect(ga).not.toMatch(/data-owner-ring="A"[^>]*stroke-dasharray/)
      expect(gb).toMatch(/data-owner-ring="B"[^>]*stroke-dasharray="6 3"/)
      // HP 札は A=丸角（A の色の枠）/ B=角切り（polygon の枠）。
      expect(ga).toContain(">HP ")
      expect(gb).toMatch(new RegExp(`<polygon points="[^"]+" fill="#050c10"[^>]*stroke="${theme.sideB}"`))
    }
  })

  it("未探索マスは <image>・data-unit-art・新兵フラグを一切出さず、決定的な7つの胞子点だけを描く", () => {
    for (const island of ISLANDS) {
      const base = playing(island, "A")
      const view = buildBoardView(base)
      const unexplored = Object.values(view.obs.tiles).filter((t) => t.visibility === "Unexplored").map((t) => t.id)
      expect(unexplored.length).toBeGreaterThan(10)
      const svg = renderBoardSvg(view)
      for (const id of unexplored) {
        const group = tileGroup(svg, id)
        expect(group).not.toContain("<image")
        expect(group).not.toContain("data-unit-art")
        expect(group).not.toContain("新・行動済")
        expect(group.match(/class="diorama-spore"/g), `#${id}`).toHaveLength(7)
      }
      expect(renderBoardSvg(buildBoardView(base))).toBe(svg)
    }
  })

  it("記憶マスは斜線ハッチ・右上の「記憶」バッジ・減彩スプライト（不透明度0.7）で視界内と見分けられる", () => {
    const svg = renderBoardSvg(buildBoardView(playing("spore_veins", "A")))
    const memory = [...svg.matchAll(/<g data-tile-id="(\d+)" data-visibility="Explored"/g)].map((m) => Number(m[1]))
    expect(memory.length).toBeGreaterThan(0)
    for (const id of memory) {
      const group = tileGroup(svg, id)
      expect(group).toContain('fill="url(#memory-hatch)"')
      expect(group).toContain(">記憶<")
    }
    // 首都（陣営別スプライトで減彩版がない）は 不透明度0.7＋減彩フィルタ。
    expect(svg).toMatch(/capital_civ_b\.png"[^>]*opacity="0\.7" filter="url\(#prop-memory\)"/)
  })

  it("探索後に視界から外れた地物・資源は _memory.png（減彩スプライト）を不透明度0.7で描く", () => {
    let app = startIslandMatch(setMatchMode(openIslandSetup(createAppState({ screen: "archipelago", islandId: "spore_veins" }), "spore_veins"), "ai-vs-ai"))
    for (let i = 0; i < 8 && app.game.status === "Playing"; i++) app = advanceAiTurn(app)
    const svg = renderBoardSvg(buildBoardView(setViewMode(app, "A")))
    expect(svg).toMatch(/_memory\.png"[^>]*opacity="0\.7" filter="url\(#prop-shadow\)"/)
  })

  it("古典地中海（互換）は従来描画のまま: ジオラマの印・defs を出さず、タイルの #番号ラベルを描く", () => {
    const svg = renderBoardSvg(buildBoardView(playing("classic_mediterranean")))
    expect(svg).not.toContain("data-diorama")
    expect(svg).not.toContain("hex-top-light")
    expect(svg).toMatch(/>#\d+ /)
    expect(svg).toContain('stroke-dasharray="9 5"')
    expect(dioramaThemeOf("classic_mediterranean")).toBeNull()
    expect(dioramaThemeOf(null)).toBeNull()
  })

  it("Step 1 の島カード縮図は島の A/B 色で描き、古典地中海は従来色のまま", () => {
    expect(renderIslandPreviewSvg("spore_veins")).toContain(DIORAMA_THEMES.spore_veins.sideA)
    expect(renderIslandPreviewSvg("ferro_cogs")).toContain(DIORAMA_THEMES.ferro_cogs.sideB)
    expect(renderIslandPreviewSvg("classic_mediterranean")).toContain("#3b82f6")
  })
})

describe("1マス多重占有の自動レイアウト（§6.1）", () => {
  const W = 160
  const R = 92.4
  const layout = (main: "mountain" | "feature" | "capital" | null, facilityCount: number, hasUnit: boolean) => dioramaLayout({ w: W, r: R, main, facilityCount, hasUnit })

  it("単独占有: 主役サイズ（地物 0.66W・首都 0.86W・山 1.02W）で中央、下端は中心から 0.5R（山は 0.92R）", () => {
    expect(layout("feature", 0, false).main).toMatchObject({ x: 0, height: 0.66 * W, bottom: 0.5 * R })
    expect(layout("capital", 0, false).main?.height).toBeCloseTo(0.86 * W)
    expect(layout("mountain", 0, false).main).toMatchObject({ height: 1.02 * W, bottom: 0.92 * R })
  })

  it("主役＋施設1〜3種: 主役は上奥（0.26R・0.56W）へ引き、施設は手前に横並びで互いに重ならない", () => {
    for (const n of [1, 2, 3]) {
      const l = layout("feature", n, false)
      expect(l.main).toMatchObject({ bottom: 0.26 * R, height: 0.56 * W })
      expect(l.facilities).toHaveLength(n)
      expect(l.facilities.every((f) => f.height === (n === 1 ? 0.42 : 0.34) * W)).toBe(true)
      const xs = l.facilities.map((f) => f.x)
      expect(xs).toEqual([...xs].sort((a, b) => a - b))
      for (let i = 1; i < n; i++) expect(xs[i]! - xs[i - 1]!, `${n}件の間隔`).toBeGreaterThan(0.2 * W * 0.9)
      expect(Math.max(...l.facilities.map((f) => f.bottom))).toBeCloseTo(0.78 * R)
    }
  })

  it("ユニット同居: ユニットは前景左（-0.20W・0.64W）、背後の素材は右奥（+0.16W・0.85倍・不透明度0.92）", () => {
    const l = layout("feature", 2, true)
    expect(l.unit).toMatchObject({ x: -0.2 * W, height: 0.64 * W })
    expect(l.main?.x).toBeCloseTo(0.16 * W)
    expect(l.main?.opacity).toBe(0.92)
    expect(l.main?.height).toBeCloseTo(0.56 * W * 0.85)
    expect(l.facilities.every((f) => f.opacity === 0.92)).toBe(true)
    // 施設群全体も右奥へ寄る（ユニットの足元を覆わない）。
    expect(l.facilities.reduce((sum, f) => sum + f.x, 0) / l.facilities.length).toBeGreaterThan(0)
    // ユニット単独は中央に立つ。
    expect(layout(null, 0, true).unit?.x).toBe(0)
  })

  it("未探索の胞子は tileId から決まる決定的な7点（半径0.8〜2.3・不透明度0.25〜0.65）", () => {
    const a = dioramaSpores(5)
    expect(a).toHaveLength(7)
    expect(dioramaSpores(5)).toEqual(a)
    expect(dioramaSpores(6)).not.toEqual(a)
    for (const s of a) {
      expect(s.r).toBeGreaterThanOrEqual(0.8)
      expect(s.r).toBeLessThanOrEqual(2.3)
      expect(s.opacity).toBeGreaterThanOrEqual(0.25)
      expect(s.opacity).toBeLessThanOrEqual(0.65)
      expect(Math.hypot(s.dx, s.dy)).toBeLessThan(0.8)
    }
  })

  it("盤面の多重占有: 施設2種＋ユニット同居のマスに、ユニット・施設・地物の画像がすべて出る", () => {
    const base = playing("spore_veins")
    const a0 = base.game.units.A0
    const tile = base.game.tiles[a0.pos]
    const withFacilities: AppState = { ...base, game: freezeState({ ...base.game, tiles: { ...base.game.tiles, [a0.pos]: { ...tile, facilities: ["Economic", "Science"] as const } } }) }
    const group = tileGroup(renderBoardSvg(buildBoardView(withFacilities)), a0.pos)
    expect(group).toMatch(/data-unit-art="A0"/)
    expect(group).toMatch(/data-facility-icon="Economic"/)
    expect(group).toMatch(/data-facility-icon="Science"/)
    expect(group).toMatch(/data-capital-art="A"/)
    expect(group.match(/<image /g)!.length).toBeGreaterThanOrEqual(4)
  })
})

describe("ゴールストリップ（3勝利軸メーター）の相手進捗線は公開情報だけから描く", () => {
  it("God（全公開）で相手が進んでいれば B 色の目盛を出し、霧の自軍視点では相手経済が非公開なので出さない", () => {
    const base = playing("spore_veins")
    const advanced: AppState = { ...base, game: freezeState({ ...base.game, treasury: { ...base.game.treasury, B: 40 } }) }
    const god = renderGoalStripHtml(advanced)
    expect(god).toMatch(/data-goal="treasury"[\s\S]*?class="goal-opp" data-opp-value="40"/)
    for (const item of ["connected", "treasury", "tech"]) expect(god).toContain(`data-goal="${item}"`)
    const fog = renderGoalStripHtml({ ...advanced, viewMode: "A" })
    expect(fog).not.toContain("goal-opp")
    expect(fog).not.toContain("40")
  })

  it("各メーターは 現在/上限・補足・バーを持つ", () => {
    const html = renderGoalStripHtml(playing("astral_sanctuary"))
    expect(html.match(/class="goal-note"/g)).toHaveLength(3)
    expect(html.match(/class="goal-meter"/g)).toHaveLength(3)
    expect(html).toMatch(/class="goal-value">\d+\/\d+/)
  })
})

describe("index.html / main.ts の HUD 配線（案A）", () => {
  const html = read("index.html")
  const main = read("src/web/main.ts")

  it("3島は暗色ガラス HUD（.theme-diorama）、古典地中海は従来テーマ。島ごとのCTA・勢力色・背景グラデーションのトークンを持つ", () => {
    expect(html).toContain('class="theme-diorama"')
    expect(main).toContain('classList.toggle("theme-diorama", islandId !== "classic_mediterranean")')
    for (const token of ["--side-a:", "--side-b:", "--cta-hi:", "--cta-mid:", "--cta-lo:", "--panel:", "--panel-border:", "--stage-0:", "--stage-1:", "--stage-2:"]) {
      expect(html.split(token).length - 1, token).toBeGreaterThanOrEqual(3)
    }
    expect(html).toContain("radial-gradient(ellipse 60% 55% at 50% 56%, var(--stage-0) 0%, var(--stage-1) 45%, var(--stage-2) 100%)")
    expect(html).toContain("--stage-0: #14403c; --stage-1: #0b2026; --stage-2: #050b10;")
    expect(html).toContain("--stage-0: #162b56; --stage-1: #0b1936; --stage-2: #050c1d;")
    expect(html).toContain("--stage-0: #2b241d; --stage-1: #16181d; --stage-2: #0b0d10;")
    expect(html).toContain("--cta-hi: #fae8ff; --cta-mid: #e879f9; --cta-lo: #a21caf;")
  })

  it("新設アニメーション（菌糸脈の流れ・選択枠の明滅・胞子）は prefers-reduced-motion で止まる", () => {
    const style = html.slice(html.indexOf('<style id="diorama-style">'))
    const reduced = style.slice(style.indexOf("@media (prefers-reduced-motion: reduce)"))
    for (const cls of [".diorama-road-flow", ".diorama-select-pulse", ".diorama-spore"]) {
      expect(style, cls).toContain(`${cls} {`)
      expect(reduced, cls).toContain(cls)
    }
    expect(reduced).toMatch(/animation:\s*none\s*!important/)
  })

  it(">=1260px のドックは左下の浮遊カード（幅 min(380px)）、盤面は右余白へ寄せる。M14-D10 の 901–1259px 下端ドック契約は別ブロックで維持", () => {
    const desktop = html.slice(html.indexOf("@media (min-width: 1260px) {", html.indexOf('<style id="diorama-style">')))
    expect(desktop).toMatch(/#context-dock \{ left: 12px; right: auto;[^}]*bottom: 92px;[^}]*width: min\(380px, calc\(100% - 24px\)\)/)
    expect(desktop).toContain('#game-screen[data-dock-open="true"] #board[data-zoom="fit"] { padding: 56px 0 68px 392px; }')
    expect(main).toContain("function leftDockActive(): boolean")
    expect(main).toContain("Math.max(320, cw - 392)")
    expect(main).toContain("Math.max(160, ch - 124)")
    // 中間幅の契約（web-m14-ux）が残っている。
    expect(html).toContain('#game-screen[data-dock-open="true"] #board[data-zoom="fit"] { padding-bottom: 192px; }')
  })

  it("ターン札（TURN n/10＋過去/現在/未来の札）・ドック立ち絵・全 DOM ID が配線されている", () => {
    expect(html).toContain('id="turn-plates"')
    expect(html).toContain('id="dock-portrait"')
    expect(main).toContain('plate.dataset.state = t < obs.turn ? "past" : t === obs.turn ? "current" : "future"')
    expect(main).toContain("function renderDockPortrait")
    for (const id of ["top-bar", "island-name", "turn-label", "action-pips", "economy-hud", "goal-strip", "bottom-action-bar", "recruit", "end-turn", "context-dock", "selection", "tile-detail", "combat-preview", "build-economic", "build-science", "build-defense", "deselect", "zoom-fit", "zoom-out", "zoom-reset", "zoom-in", "toast-log", "stage-top", "dev-drawer", "dev-close"]) {
      expect(html, id).toContain(`id="${id}"`)
    }
  })

  it("モバイル・中間幅の保護済み契約（--primary-fg・#zoom-reset 非表示・44px）が残っている", () => {
    expect(html).toContain("--primary-fg:")
    expect(html).toMatch(/#zoom-reset\s*\{\s*display:\s*none;\s*\}/)
    expect(html).toMatch(/#bottom-action-bar button \{ padding: 0 2px;[^}]*min-height: 44px;/)
  })
})
