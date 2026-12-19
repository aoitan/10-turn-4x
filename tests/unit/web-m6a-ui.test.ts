// M6a-T01: スマホ操作性・レイアウト改善・地形色分け・徴兵満杯表記のテスト（TDD: 先に書く）。
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import type { EngineState } from "../../src/core/engine.ts"
import type { TileState } from "../../src/core/types.ts"
import { buildBoardView, renderBoardSvg, renderLegendHtml } from "../../src/web/board.ts"
import { availableActions, clickOrActivateTile, createAppState as createFogAppState } from "../../src/web/controller.ts"
import type { AppState } from "../../src/web/controller.ts"
import { formatRecruitButtonLabel, formatRecruitMisfireNote } from "../../src/web/messages.ts"

const read = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8")

/** 全マスが見える全公開（God）視点の 7×7。 */
const seven = (): AppState => ({ ...createFogAppState("grid7x7_hex"), viewMode: "God" })
const withTiles = (app: AppState, patch: Record<number, Partial<TileState>>): AppState => {
  const tiles = { ...app.game.tiles }
  for (const [id, change] of Object.entries(patch)) tiles[Number(id)] = { ...tiles[Number(id)], ...change }
  return { ...app, game: { ...app.game, tiles } as EngineState }
}
const svgOf = (app: AppState): string => renderBoardSvg(buildBoardView(app))
/** 指定マスを Explored（記憶）として描く。 */
const memorySvgOf = (app: AppState, ids: readonly number[]): string => {
  const view = buildBoardView(app)
  const tiles = { ...view.obs.tiles }
  for (const id of ids) tiles[id] = { ...tiles[id], visibility: "Explored" }
  return renderBoardSvg({ ...view, obs: { ...view.obs, tiles } })
}
const tileGroup = (svg: string, id: number): string => {
  const start = svg.indexOf(`<g data-tile-id="${id}"`)
  const end = svg.indexOf("</g>", start)
  return svg.slice(start, end)
}
const baseFill = (svg: string, id: number): string => tileGroup(svg, id).match(/<polygon points="[^"]+" fill="(#[0-9a-f]{6})"/)?.[1] ?? ""

const lab = (hex: string): { L: number; C: number } => {
  const lin = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  const [r, g, b] = lin
  const xyz = [(0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047, 0.2126729 * r + 0.7151522 * g + 0.072175 * b, (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883]
  const f = (t: number): number => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116)
  const [fx, fy, fz] = xyz.map(f)
  const a = 500 * (fx - fy)
  const bb = 200 * (fy - fz)
  return { L: 116 * fy - 16, C: Math.hypot(a, bb) }
}

describe("地形・特徴の色分け（M6a-01）", () => {
  const app = withTiles(seven(), { 5: { feature: "Ruins" }, 9: { feature: "Ruins", ruinsExplored: true } })
  const svg = svgOf(app)
  // 7×7: 0=平地 4=森 6=丘 1=資源 5=遺跡(未) 9=遺跡(済) 10=海 15=山
  const ids = { Plain: 0, Forest: 4, Hill: 6, Resource: 1, RuinsNew: 5, RuinsDone: 9, Sea: 10, Mountain: 15 }

  it("terrainFillDistinctTest: 視界内の平地・森・丘・資源・遺跡（未探索/探索済）・海・山の fill が仕様どおり互いに異なる", () => {
    const expected: Record<keyof typeof ids, string> = {
      Plain: "#d9f0b8", Forest: "#8fd19e", Hill: "#deb887", Resource: "#f4e285", RuinsNew: "#dfd3f2", RuinsDone: "#dcd8cc", Sea: "#bae6fd", Mountain: "#cbd5e1",
    }
    for (const [name, id] of Object.entries(ids)) expect(baseFill(svg, id), name).toBe(expected[name as keyof typeof ids])
    expect(new Set(Object.values(ids).map((id) => baseFill(svg, id))).size).toBe(8)
    expect(tileGroup(svg, 4)).toContain('data-fill-kind="Forest"')
  })

  it("unexploredSecrecyTest: Unexplored は暗い霧だけで、特徴色・data-fill-kind・ティント・data-feature・data-owner を一切出さない", () => {
    const fog = createFogAppState("grid7x7_hex")
    const fogSvg = renderBoardSvg(buildBoardView(fog))
    const unexplored = fog.game.board.graph.tileIds.filter((id) => buildBoardView(fog).obs.tiles[id].visibility === "Unexplored")
    expect(unexplored.length).toBeGreaterThan(5)
    for (const id of unexplored) {
      const g = tileGroup(fogSvg, id)
      expect(g, `#${id}`).toContain('fill="#44403c"')
      for (const banned of ["data-fill-kind", "data-feature", "data-owner", "data-tint", "fill-opacity", "#d9f0b8", "#8fd19e", "#deb887", "#f4e285", "#dfd3f2", "#bae6fd", "#cbd5e1", "#1d4ed8", "#b91c1c"]) {
        expect(g.includes(banned), `#${id}: ${banned}`).toBe(false)
      }
    }
  })

  it("ownedKeepsTerrainTest: 領有 A/B マスも下地は特徴色のまま、勢力ティント polygon（opacity 0.22）と外周枠（A 実線・B 破線）を重ねる", () => {
    const owned = withTiles(app, { 4: { owner: "A" }, 6: { owner: "B" } })
    const s = svgOf(owned)
    expect(baseFill(s, 4)).toBe("#8fd19e")
    expect(baseFill(s, 6)).toBe("#deb887")
    const a = tileGroup(s, 4)
    expect(a).toMatch(/<polygon points="[^"]+" fill="#[0-9a-f]{6}" fill-opacity="0.22" stroke="none"\/>/)
    expect(a).toMatch(/stroke="#1d4ed8"/)
    expect(a.match(/<polygon points="[^"]+" fill="#[0-9a-f]{6}" stroke="#1d4ed8" stroke-width="[\d.]+"\/>/)).not.toBeNull()
    const b = tileGroup(s, 6)
    expect(b).toContain('fill-opacity="0.22"')
    expect(b).toMatch(/stroke="#b91c1c" stroke-width="[\d.]+" stroke-dasharray="9 5"/)
    // ティントの色は A と B で異なる。
    const tint = (g: string): string => g.match(/fill="(#[0-9a-f]{6})" fill-opacity/)?.[1] ?? ""
    expect(tint(a)).not.toBe(tint(b))
    // 領有なしにはティントがない。
    expect(tileGroup(s, 0)).not.toContain("fill-opacity")
  })

  it("memoryPaletteTest: Explored（記憶）も特徴ごとに別色で、視界内の色とも霧色とも異なり、ティントは opacity 0.14", () => {
    const owned = withTiles(app, { 4: { owner: "A" } })
    const all = Object.values(ids)
    const mem = memorySvgOf(owned, all)
    const vis = svgOf(owned)
    const memFills = all.map((id) => baseFill(mem, id))
    expect(new Set(memFills).size).toBe(8)
    all.forEach((id, i) => {
      expect(memFills[i], `#${id}`).not.toBe(baseFill(vis, id))
      expect(memFills[i], `#${id}`).not.toBe("#44403c")
    })
    const fogL = lab("#44403c").L
    all.forEach((id, i) => {
      const v = lab(baseFill(vis, id))
      const m = lab(memFills[i])
      expect(m.L, `#${id} L*`).toBeLessThan(v.L)
      expect(m.L, `#${id} L* > fog+30`).toBeGreaterThan(fogL + 30)
      expect(m.C, `#${id} C*`).toBeLessThan(v.C)
    })
    expect(tileGroup(mem, 4)).toContain('fill-opacity="0.14"')
    expect(tileGroup(mem, 4)).toContain('data-visibility="Explored"')
  })

  it("noRectTest: SVG に rect を出さない（視界内・記憶・領有・霧すべて）", () => {
    expect(svg).not.toContain("<rect")
    expect(memorySvgOf(app, Object.values(ids))).not.toContain("<rect")
    expect(renderBoardSvg(buildBoardView(createFogAppState("grid7x7_hex")))).not.toContain("<rect")
    expect(read("src/web/board.ts")).not.toMatch(/<rect/)
  })

  it("legendSwatchTest: 凡例に平地・森・丘・資源・遺跡・海・山・霧・勢力 A/B 枠の色見本スウォッチがあり、記号文字も残る", () => {
    const html = renderLegendHtml()
    expect(html.match(/class="legend-swatch"/g)?.length).toBeGreaterThanOrEqual(10)
    for (const color of ["#d9f0b8", "#8fd19e", "#deb887", "#f4e285", "#dfd3f2", "#dcd8cc", "#bae6fd", "#cbd5e1", "#44403c", "#1d4ed8", "#b91c1c"]) {
      expect(html, color).toContain(color)
    }
    expect(html).toContain('aria-hidden="true"')
    for (const word of ["♣森", "△丘", "◆資源", "☆遺跡", "▲山", "[A]", "[B]"]) expect(html, word).toContain(word)
  })
})

describe("index.html のレイアウト（M6a-02 → M14-WP6 案1: 100dvh・ノーロール・フルキャンバス盤面）", () => {
  const html = read("index.html")
  const between = (from: string, to: string): string => html.slice(html.indexOf(from), html.indexOf(to, html.indexOf(from)))

  it("screensTest: 群島セレクト・島セットアップ・本編の3画面があり、旧5セクション縦積み（main/section）は廃止されている", () => {
    for (const id of ["archipelago-screen", "island-setup-screen", "game-screen"]) expect(html, id).toContain(`id="${id}"`)
    expect(html).not.toMatch(/<main\b/)
    expect(html).not.toMatch(/class="(board|turn|detail|economy|legend)-section"/)
    // 本編は HUD → 盤面ステージ → ドック → モーダル群の並び。
    const order = ["id=\"hud\"", "id=\"board-stage\"", "id=\"context-dock\"", "id=\"tech-modal\"", "id=\"result-modal\"", "id=\"dev-drawer\""].map((k) => html.indexOf(k))
    expect(order.every((p) => p >= 0)).toBe(true)
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })

  it("controlsLayoutTest: 常時バー（技術・両国・ログ・縮尺・徴兵・手番終了）とドック（建設・選択解除）の置き場が決まっている", () => {
    const bar = between('id="bottom-action-bar"', "</nav>")
    for (const id of ["zoom-fit", "zoom-out", "zoom-in", "zoom-status", "open-tech", "open-economy", "open-log", "recruit", "end-turn"]) expect(bar, id).toContain(`id="${id}"`)
    const dock = between('id="context-dock"', "</aside>")
    for (const id of ["selection", "tile-detail", "combat-preview", "build-economic", "build-science", "build-defense", "deselect"]) expect(dock, id).toContain(`id="${id}"`)
    expect(html).toMatch(/<aside id="context-dock"[^>]*\bhidden\b/)
    // 盤面ステージには盤面・演出レイヤー・トースト・紋章ピルが入り、ドックや建設ボタンは入らない。
    const stage = between('id="board-stage"', 'id="context-dock"')
    for (const id of ["board", "fx-layer", "turn-banner", "toast-log", "emblems-pill", "hint", "rejection"]) expect(stage, id).toContain(`id="${id}"`)
    expect(stage).not.toContain('id="build-economic"')
    expect(html).toMatch(/<p id="recruit-note" class="note" role="status" aria-live="polite" hidden><\/p>/)
  })

  it("noScrollCssTest: 本編は 100dvh・縦スクロールなし・盤面は fit で幅と高さの両方に収まる。モバイルは 56px の下端バーと 44px のタップ領域", () => {
    expect(html).toMatch(/#game-screen\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;[^}]*height:\s*100dvh;[^}]*overflow:\s*hidden/)
    expect(html).toMatch(/html,\s*body\s*\{[^}]*overflow:\s*hidden/)
    expect(html).toMatch(/#board\s*\{[^}]*flex:\s*1[^}]*width:\s*100%;[^}]*height:\s*100%;[^}]*display:\s*flex;[^}]*align-items:\s*center;[^}]*justify-content:\s*center;[^}]*overflow:\s*auto/)
    expect(html).toMatch(/\[data-zoom="fit"\]\s*>\s*svg\s*\{[^}]*max-width:\s*100%;[^}]*max-height:\s*100%/)
    expect(html).toMatch(/--top-bar-h:\s*44px/)
    expect(html).toMatch(/--bar-h:\s*56px/)
    const media = html.slice(html.indexOf("@media (max-width: 900px)"))
    expect(media).toMatch(/#bottom-action-bar\s*\{[^}]*position:\s*static;[^}]*height:\s*var\(--bar-h\)/)
    expect(media).toMatch(/#bottom-action-bar button\s*\{[^}]*min-width:\s*44px;[^}]*min-height:\s*44px/)
    expect(media).toMatch(/#context-dock\s*\{[^}]*max-height:\s*124px/)
    expect(html).toMatch(/\.legend-swatch\s*\{[^}]*width:[^}]*border-radius:[^}]*border:/)
  })

  it("faviconAndIdsTest: インライン SVG favicon と全 ID の一意性を維持し、ゲームタイトル（h1）を表示する", () => {
    expect(html).toMatch(/<link rel="icon" type="image\/svg\+xml" href="data:image\/svg\+xml,/)
    const ids = html.match(/\sid="([^"]+)"/g) ?? []
    expect(ids.length).toBe(new Set(ids).size)
    expect(html).toMatch(/<h1\b[^>]*>[^<]*10ターン4X[^<]*<\/h1>/)
    for (const id of ["board", "tile-detail", "economy-hud", "legend", "turn-label", "selection", "tech-panel", "ai-status", "key-guide", "log", "memo-fields", "goal-strip", "top-bar", "toast-log", "log-drawer", "guide-modal", "economy-modal", "ruins-modal", "result-modal", "dev-drawer"]) {
      expect(html, id).toContain(`id="${id}"`)
    }
  })
})

describe("main.ts のスクロール保持とタップ（M6a-03）", () => {
  const main = read("src/web/main.ts")

  it("scrollPreserveTest: 再描画の前後で boardEl の scrollLeft/scrollTop を保存・復元する", () => {
    const render = main.slice(main.indexOf("function render(): void"))
    const save = render.indexOf("const prevScrollLeft = boardEl.scrollLeft")
    const saveTop = render.indexOf("const prevScrollTop = boardEl.scrollTop")
    const swap = render.indexOf("boardEl.innerHTML = renderBoardSvg")
    const restoreLeft = render.indexOf("boardEl.scrollLeft = prevScrollLeft")
    const restoreTop = render.indexOf("boardEl.scrollTop = prevScrollTop")
    expect(save).toBeGreaterThan(-1)
    expect(saveTop).toBeGreaterThan(-1)
    expect(save).toBeLessThan(swap)
    expect(saveTop).toBeLessThan(swap)
    expect(restoreLeft).toBeGreaterThan(swap)
    expect(restoreTop).toBeGreaterThan(swap)
  })

  it("tapNoRevealTest: 盤面クリックは setApp(..., false) でフォーカス追従を抑止し、キーボード・Tab 追従は focusAndRevealTile のまま", () => {
    expect(main).toMatch(/setApp\(clickOrActivateTile\(app, tile\), false\)/)
    expect(main).not.toMatch(/setApp\(clickOrActivateTile\(app, tile\)\)/)
    expect(main).toMatch(/handleBoardKeyFocus\(action, active, \(\) => focusAndRevealTile\(app\.cursorTile\)\)/)
    expect(main).toMatch(/cursorTileForFocusIn\([^)]*pointerGuard\.active\)/)
  })

  it("recruitNoteWiringTest: main.ts は #recruit-note を同期し、秘匿状態ではなく config の設定値だけを参照する", () => {
    expect(main).toContain('element("recruit-note")')
    expect(main).toContain("formatRecruitMisfireNote")
    expect(main).toContain("recruitMisfireTreasuryBonus")
    expect(main).toContain("recruitMisfireScienceBonus")
    expect(main).not.toMatch(/game\.treasury|game\.science/)
  })
})

describe("徴兵満杯の表記（M6a-04）", () => {
  it("recruitLabelTest: 満杯は 満杯(不発還元)、候補2以上は候補数、それ以外は費用のみ", () => {
    expect(formatRecruitButtonLabel(8, [], true)).toBe("徴兵(8)・満杯(不発還元)")
    expect(formatRecruitButtonLabel(8, [5, 0], false)).toBe("徴兵(8)・候補2マス")
    expect(formatRecruitButtonLabel(8, [0], false)).toBe("徴兵(8)")
    expect(formatRecruitButtonLabel(8, [], false)).toBe("徴兵(8)")
  })

  it("recruitMisfireNoteTest: 満杯なら還元額つきの案内、そうでなければ空", () => {
    expect(formatRecruitMisfireNote(true, 2, 2)).toBe("配置先が満杯です（押すと費用0・行動枠1で資金+2・科学+2の不発還元を得ます）")
    expect(formatRecruitMisfireNote(true, 3, 1)).toContain("資金+3・科学+1")
    expect(formatRecruitMisfireNote(false, 2, 2)).toBe("")
  })

  it("recruitMisfireControllerTest: 徴兵で首都周辺が満杯（移動済み）になると recruitMisfireReady が true になり、ラベルも満杯表記になる", () => {
    // 3x3: 首都と隣接の接続自領に空きがない状況（既存の controller テストと同じ前提）。
    const rich = (s: AppState): AppState => ({ ...s, game: { ...s.game, treasury: { A: 30, B: 30 } } })
    const full = rich(createFogAppState("grid3x3_hex"))
    const actions = availableActions(full)
    expect(actions.recruitCandidates).toEqual([])
    expect(actions.recruitMisfireReady).toBe(true)
    expect(formatRecruitButtonLabel(full.game.config.recruitCost, actions.recruitCandidates, actions.recruitMisfireReady)).toContain("満杯(不発還元)")
    // 部隊を選んで移動しても（満杯でない盤へ動くだけ）状態は壊れない。
    const unitTile = Object.values(full.game.units).find((u) => u.owner === "A")?.pos
    expect(unitTile).toBeDefined()
    const moved = clickOrActivateTile(full, unitTile as number)
    expect(availableActions(moved).recruitMisfireReady).toBe(true)
  })
})

describe("用語集（M6a-05）", () => {
  it("glossaryM6aTest: UI・視認性改善（M6a）節に色分け・領有表現・盤面直下配置・スクロール保持・満杯(不発還元)・M6b が書かれている", () => {
    const glossary = read("docs/glossary.md")
    const start = glossary.indexOf("## UI・視認性改善（M6a）")
    expect(start).toBeGreaterThan(-1)
    const section = glossary.slice(start)
    for (const term of ["地形・特徴の色分け", "領有ティント", "記憶パレット", "盤面直下", "スクロール位置", "満杯(不発還元)", "recruit-note", "M6b", "縮尺"]) {
      expect(section, term).toContain(term)
    }
  })
})
