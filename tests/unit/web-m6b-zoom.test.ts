// M6b-T01: マップ縮尺・全体フィット／ズームのテスト（TDD: 先に書く）。
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { MIN_TEXT_SCALE, buildBoardView, computeBoardBaseWidth, computeBoardDisplayWidth, computeBoardLayout, computeEffectiveFitPercent, renderBoardSvg } from "../../src/web/board.ts"
import {
  BOARD_ZOOM_PERCENTS,
  DEFAULT_BOARD_ZOOM,
  SELECTABLE_BOARDS,
  canStepBoardZoom,
  createAppState,
  restartGame,
  selectBoard,
  setBoardZoom,
  stepBoardZoom,
  toggleFogEnabled,
  toggleSeaPassable,
} from "../../src/web/controller.ts"
import { FOCUS_ORDER, computeScrollForZoom, pickFocusFallback } from "../../src/web/focus.ts"
import type { FocusTargetId } from "../../src/web/focus.ts"
import { formatBoardZoomStatus } from "../../src/web/messages.ts"

const read = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8")
const ZOOM_IDS = ["zoom-fit", "zoom-out", "zoom-reset", "zoom-in"] as const

describe("縮尺状態と段階遷移（M6b-01）", () => {
  it("既定値と段階（M14-WP6: デスクトップ・モバイルとも盤面全体フィット fit を既定にした）", () => {
    expect(DEFAULT_BOARD_ZOOM).toBe("fit")
    expect([...BOARD_ZOOM_PERCENTS]).toEqual([50, 75, 100, 125, 150])
    expect(createAppState().boardZoom).toBe("fit")
    expect(createAppState({ boardZoom: 100 }).boardZoom).toBe(100)
  })

  it("setBoardZoom は同一値で同一参照、変更時は game を変えない", () => {
    const app = createAppState()
    expect(setBoardZoom(app, "fit")).toBe(app)
    const next = setBoardZoom(app, 150)
    expect(next.boardZoom).toBe(150)
    expect(next.game).toBe(app.game)
  })

  it("盤面切替・やり直し・霧・海トグルで縮尺を保持する", () => {
    const app = setBoardZoom(createAppState(), "fit")
    expect(selectBoard(app, "grid7x7_hex").boardZoom).toBe("fit")
    expect(restartGame(app).boardZoom).toBe("fit")
    expect(toggleFogEnabled(app).boardZoom).toBe("fit")
    expect(toggleSeaPassable(setBoardZoom(app, 75)).boardZoom).toBe(75)
  })

  it("数値段階は1段ずつ動き、端でクランプする", () => {
    expect(stepBoardZoom(100, "in")).toBe(125)
    expect(stepBoardZoom(100, "out")).toBe(75)
    expect(stepBoardZoom(150, "in")).toBe(150)
    expect(stepBoardZoom(50, "out")).toBe(50)
    expect(canStepBoardZoom(150, "in")).toBe(false)
    expect(canStepBoardZoom(50, "out")).toBe(false)
    expect(canStepBoardZoom(50, "in")).toBe(true)
    expect(canStepBoardZoom(150, "out")).toBe(true)
  })

  it("fit からは実効倍率と逆方向へ飛ばない", () => {
    expect(stepBoardZoom("fit", "in", 75)).toBe(100)
    expect(stepBoardZoom("fit", "out", 75)).toBe(50)
    expect(stepBoardZoom("fit", "in")).toBe(100)
    expect(stepBoardZoom("fit", "out")).toBe(50)
    for (const eff of [30, 50, 75, 100, 150, 160]) {
      const inZ = stepBoardZoom("fit", "in", eff)
      if (canStepBoardZoom("fit", "in", eff)) expect(inZ as number).toBeGreaterThan(eff)
      else expect(inZ).toBe("fit")
      const outZ = stepBoardZoom("fit", "out", eff)
      if (canStepBoardZoom("fit", "out", eff)) expect(outZ as number).toBeLessThan(eff)
      else expect(outZ).toBe("fit")
    }
    expect(stepBoardZoom("fit", "in", 40)).toBe(50)
    expect(canStepBoardZoom("fit", "out", 40)).toBe(false)
    expect(canStepBoardZoom("fit", "in", 150)).toBe(false)
    expect(canStepBoardZoom("fit", "in", 160)).toBe(false)
    expect(canStepBoardZoom("fit", "out", 160)).toBe(true)
    expect(stepBoardZoom("fit", "out", 160)).toBe(150)
  })
})

describe("SVG 表示幅（M6b-02）", () => {
  it("全盤面で表示幅が厳密単調増加し、fit は null", () => {
    for (const boardId of SELECTABLE_BOARDS) {
      const { width } = computeBoardLayout(createAppState(boardId).game.board.graph)
      const widths = BOARD_ZOOM_PERCENTS.map((p) => computeBoardDisplayWidth(width, p) as number)
      for (let i = 1; i < widths.length; i++) expect(widths[i], boardId).toBeGreaterThan(widths[i - 1])
      expect(computeBoardDisplayWidth(width, "fit")).toBeNull()
      expect(computeBoardDisplayWidth(width, 100)).toBe(computeBoardBaseWidth(width))
      expect(computeBoardBaseWidth(width)).toBe(Math.ceil(width * MIN_TEXT_SCALE))
    }
  })

  it("renderBoardSvg の style と data-zoom", () => {
    const app = createAppState("grid3x3_hex")
    const { width } = computeBoardLayout(app.game.board.graph)
    const base = computeBoardBaseWidth(width)
    // 既定は fit。100% は明示したときだけ最小表示幅を持つ。
    expect(renderBoardSvg(buildBoardView(app))).toContain('data-zoom="fit"')
    const def = renderBoardSvg(buildBoardView(setBoardZoom(app, 100)))
    expect(def).toMatch(/style="min-width:(\d+)px"/)
    expect(def).toContain(`style="min-width:${base}px" `)
    expect(def).toContain('data-zoom="100"')
    const fit = renderBoardSvg(buildBoardView(setBoardZoom(app, "fit")))
    expect(fit).toContain('style="width:100%;min-width:0"')
    expect(fit).toContain('data-zoom="fit"')
    for (const p of [50, 75, 125, 150] as const) {
      const svg = renderBoardSvg(buildBoardView(setBoardZoom(app, p)))
      const w = Math.ceil((base * p) / 100)
      expect(svg).toContain(`style="width:${w}px;min-width:${w}px"`)
      expect(svg).toContain(`data-zoom="${p}"`)
    }
    for (const z of ["fit", ...BOARD_ZOOM_PERCENTS] as const) expect(renderBoardSvg(buildBoardView(setBoardZoom(app, z)))).not.toContain("<rect")
  })

  it("computeEffectiveFitPercent", () => {
    expect(computeEffectiveFitPercent(0, 1000)).toBeUndefined()
    expect(computeEffectiveFitPercent(500, 0)).toBeUndefined()
    expect(computeEffectiveFitPercent(-1, 100)).toBeUndefined()
    expect(computeEffectiveFitPercent(900, 1000)).toBe(100)
    expect(computeEffectiveFitPercent(450, 1000)).toBe(50)
    expect(computeEffectiveFitPercent(1, 100000)).toBe(1)
  })
})

describe("スクロール補正・フォーカス・文言（M6b-03）", () => {
  it("computeScrollForZoom: 収まれば0、中心比率を維持し範囲内", () => {
    const before = { viewportWidth: 400, viewportHeight: 400, contentWidth: 800, contentHeight: 800, scrollLeft: 200, scrollTop: 0 }
    expect(computeScrollForZoom(before, { contentWidth: 300, contentHeight: 300 })).toEqual({ scrollLeft: 0, scrollTop: 0 })
    // 中心比率 0.5 → 拡大後 1600 の中心 800 - 200 = 600
    expect(computeScrollForZoom(before, { contentWidth: 1600, contentHeight: 800 })).toEqual({ scrollLeft: 600, scrollTop: 0 })
    const edge = computeScrollForZoom({ ...before, scrollLeft: 400, scrollTop: 400 }, { contentWidth: 1200, contentHeight: 1200 })
    // 中心比率 600/800=0.75 → 1200*0.75 - 200 = 700
    expect(edge).toEqual({ scrollLeft: 700, scrollTop: 700 })
    // 右端（scroll=400 は max）では拡大後も右端: ratio=1 → max
    expect(computeScrollForZoom({ ...before, scrollLeft: 400 }, { contentWidth: 800, contentHeight: 800 }).scrollLeft).toBe(400)
    const bad = computeScrollForZoom({ ...before, viewportWidth: 0, contentWidth: 0 }, { contentWidth: 1000, contentHeight: 1000 })
    expect(bad.scrollLeft).toBe(0)
  })

  it("FOCUS_ORDER に縮尺ボタンが重複なく入り index.html の順と一致する（縮尺4ボタンは連続し、設定メニューの「やり直す」の直後）", () => {
    for (const id of ZOOM_IDS) expect(FOCUS_ORDER).toContain(id)
    expect(new Set(FOCUS_ORDER).size).toBe(FOCUS_ORDER.length)
    const order = [...FOCUS_ORDER]
    expect(order.indexOf("zoom-fit")).toBe(order.indexOf("restart") + 1)
    expect(order.slice(order.indexOf("zoom-fit"), order.indexOf("zoom-fit") + 4)).toEqual([...ZOOM_IDS])
    const html = read("index.html")
    const positions = FOCUS_ORDER.filter((id) => id !== "tile").map((id) => html.indexOf(`id="${id}"`))
    expect(positions.every((p) => p >= 0)).toBe(true)
    expect(positions).toEqual([...positions].sort((a, b) => a - b))
  })

  it("pickFocusFallback: zoom-out / zoom-in は BODY に落ちない", () => {
    const only = (...on: FocusTargetId[]) => (id: FocusTargetId) => on.includes(id)
    expect(pickFocusFallback("zoom-out", only("zoom-reset", "zoom-in"), true)).toBe("zoom-reset")
    expect(pickFocusFallback("zoom-out", only("zoom-in", "zoom-fit"), true)).toBe("zoom-in")
    expect(pickFocusFallback("zoom-out", only(), true)).toBe("tile")
    expect(pickFocusFallback("zoom-out", only(), false)).toBe("restart")
    expect(pickFocusFallback("zoom-in", only("zoom-reset", "zoom-out"), true)).toBe("zoom-reset")
    expect(pickFocusFallback("zoom-in", only("zoom-fit", "zoom-out"), true)).toBe("zoom-out")
    expect(pickFocusFallback("zoom-in", only("zoom-fit"), true)).toBe("zoom-fit")
    expect(pickFocusFallback("zoom-in", only(), false)).toBe("restart")
  })

  it("formatBoardZoomStatus", () => {
    expect(formatBoardZoomStatus("fit")).toBe("縮尺: 全体フィット")
    expect(formatBoardZoomStatus("fit", 62)).toBe("縮尺: 全体フィット（約62%）")
    expect(formatBoardZoomStatus(125)).toBe("縮尺: 125%")
    expect(formatBoardZoomStatus(50, 80)).toBe("縮尺: 50%")
  })
})

describe("index.html / main.ts 配線（M6b-03）", () => {
  const html = read("index.html")
  const main = read("src/web/main.ts")

  it("DOM とスタイル", () => {
    for (const id of [...ZOOM_IDS, "zoom-status"]) expect(html, id).toContain(`id="${id}"`)
    for (const s of ["board-zoom", "--board-svg-width", "--fit-w", "--fit-h"]) expect(html, s).toContain(s)
    // 縮尺ボタンは下端バー（デスクトップは盤面左下のフローティング）にあり、盤面ステージの前に置く。
    expect(html).toMatch(/<h1\b[^>]*>[^<]*10ターン4X[^<]*<\/h1>/)
    const bar = html.slice(html.indexOf('id="bottom-action-bar"'), html.indexOf("</nav>"))
    for (const id of [...ZOOM_IDS, "zoom-status"]) expect(bar, id).toContain(`id="${id}"`)
    expect(html).toMatch(/<div id="board" class="fit-mode" data-zoom="fit"><\/div>/)
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])
    expect(new Set(ids).size).toBe(ids.length)
    expect(html).toContain("data:image/svg+xml")
  })

  it("main.ts の配線と M6a スクロール保持", () => {
    expect(main).toContain("--board-svg-width")
    expect(main).toContain("computeScrollForZoom(")
    expect(main).toMatch(/window\.addEventListener\("resize"/)
    expect(main).toContain("syncZoomControls")
    const render = main.slice(main.indexOf("function render(): void"))
    const save = render.indexOf("const prevScrollLeft = boardEl.scrollLeft")
    const saveTop = render.indexOf("const prevScrollTop = boardEl.scrollTop")
    const swap = render.indexOf("boardEl.innerHTML = renderBoardSvg")
    expect(save).toBeGreaterThan(-1)
    expect(saveTop).toBeGreaterThan(save)
    expect(swap).toBeGreaterThan(saveTop)
    expect(render.indexOf("boardEl.scrollLeft = prevScrollLeft")).toBeGreaterThan(swap)
    expect(render.indexOf("boardEl.scrollTop = prevScrollTop")).toBeGreaterThan(swap)
  })

  it("用語集に M6b 節がある", () => {
    const glossary = read("docs/glossary.md")
    expect(glossary).toContain("## マップ縮尺・ズーム（M6b）")
  })
})
