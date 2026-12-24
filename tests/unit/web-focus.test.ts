// src/web/focus.ts の単体テスト（V3-T04-fix1 Luna Minor 2）。
// Esc で選択解除と DOM フォーカス解放が起き、その後も document のキー操作が続くことを、フェイク DOM で確かめる。
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { applyBoardKey, chooseObjectiveAction, clickOrActivateTile, createAppState, endCurrentTurn, selectBoard, setCursorTile } from "../../src/web/controller.ts"
import type { AppState } from "../../src/web/controller.ts"
import { PointerFocusGuard, TOUCH_RELEASE_FALLBACK_MS, computeScrollToReveal, cursorTileForFocusIn, focusedTileIdOf, handleBoardKeyFocus, isBoardFocus, pickFocusFallback } from "../../src/web/focus.ts"
import type { FocusHost, FocusTargetId } from "../../src/web/focus.ts"
import { parseBoardKey } from "../../src/web/keyboard.ts"

/** document.activeElement を模したフェイク。盤面タイルなら closest が一致する。 */
function fakeDom() {
  const board: FocusHost = {
    closest: (selector) => (selector === "[data-tile-id]" ? board : null),
    blur: () => {
      if (dom.active === board) dom.active = null
      dom.blurCalls += 1
    },
  }
  const other: FocusHost = { closest: () => null, blur: () => { dom.blurCalls += 1 } }
  const dom = { active: board as FocusHost | null, blurCalls: 0, focusCursorCalls: 0, board, other }
  return dom
}

/** main.ts の handleKeyDown と同じ手順を、フェイク DOM に対して行う。 */
function press(dom: ReturnType<typeof fakeDom>, state: AppState, key: string): AppState {
  const result = applyBoardKey(state, key, "BODY")
  if (!result.handled) return result.state
  handleBoardKeyFocus(parseBoardKey(key), dom.active, () => {
    dom.focusCursorCalls += 1
    dom.active = dom.board
  })
  return result.state
}

describe("Esc のフォーカス解放", () => {
  it("escapeBlurTest: Esc で選択を解除し、盤面タイルの DOM フォーカスを手放す", () => {
    const dom = fakeDom()
    const unit = createAppState().game.units.A0
    let state = clickOrActivateTile(createAppState(), unit.pos)
    expect(state.selectedUnitId).not.toBeNull()
    state = press(dom, state, "Escape")
    expect(state.selectedUnitId).toBeNull()
    expect(dom.active).toBeNull()
    expect(isBoardFocus(dom.active)).toBe(false)
    expect(dom.blurCalls).toBe(1)
    expect(dom.focusCursorCalls).toBe(0)
  })

  it("escapeKeepsCursorTest: Esc はカーソル位置を保つ", () => {
    const dom = fakeDom()
    let state = createAppState()
    state = press(dom, state, "ArrowRight")
    const cursor = state.cursorTile
    state = press(dom, state, "Escape")
    expect(state.cursorTile).toBe(cursor)
  })

  it("escapeOtherElementTest: 盤面外の要素（button など）のフォーカスは奪わない", () => {
    const dom = fakeDom()
    dom.active = dom.other
    press(dom, createAppState(), "Escape")
    expect(dom.blurCalls).toBe(0)
  })

  it("escapeNullActiveTest: フォーカスがなくても Esc は例外にならない", () => {
    const dom = fakeDom()
    dom.active = null
    expect(() => press(dom, createAppState(), "Escape")).not.toThrow()
  })

  it("afterEscapeMoveTest: フォーカス解放後も矢印/WASD/QEZC でカーソルが動き、盤面へフォーカスが戻る", () => {
    const dom = fakeDom()
    let state = press(dom, createAppState(), "Escape")
    expect(dom.active).toBeNull()
    const start = state.cursorTile
    let moved = 0
    for (const key of ["ArrowRight", "d", "ArrowDown", "s", "q", "e", "z", "c", "ArrowLeft", "a", "ArrowUp", "w"]) {
      const before = state.cursorTile
      state = press(dom, state, key)
      if (state.cursorTile !== before) moved += 1
    }
    expect(moved).toBeGreaterThan(0)
    expect(dom.focusCursorCalls).toBe(12)
    expect(dom.active).toBe(dom.board)
    expect(start).toBeDefined()
  })

  it("afterEscapeReselectTest: フォーカス解放後も Enter / Space で再選択できる", () => {
    const dom = fakeDom()
    const unit = createAppState().game.units.A0
    let state: AppState = { ...createAppState(), cursorTile: unit.pos }
    state = press(dom, state, "Enter")
    expect(state.selectedUnitId).toBe(unit.id)
    state = press(dom, state, "Escape")
    expect(state.selectedUnitId).toBeNull()
    expect(dom.active).toBeNull()
    state = press(dom, state, " ")
    expect(state.selectedUnitId).toBe(unit.id)
  })
})

describe("7×7 盤面でのフォーカス解放（M3-T04）", () => {
  it("sevenEscapeBlurTest: 7×7 でも Esc は選択を解除して DOM フォーカスを手放し、その後キーが効く", () => {
    const dom = fakeDom()
    let state = selectBoard(createAppState(), "grid7x7_hex")
    state = press(dom, state, "Enter")
    expect(state.selectedUnitId).toBe("A0")
    state = press(dom, state, "Escape")
    expect(state.selectedUnitId).toBeNull()
    expect(dom.active).toBeNull()
    expect(dom.blurCalls).toBe(1)
    expect(state.cursorTile).toBe(3)
    state = press(dom, state, "ArrowRight")
    expect(state.cursorTile).toBe(4)
    expect(dom.active).toBe(dom.board)
  })

  it("sevenEscapeAfterFinishTest: 決着後も Esc と移動キーは例外にならずカーソルだけ動く", () => {
    const dom = fakeDom()
    let state = selectBoard(createAppState(), "grid7x7_hex")
    for (let i = 0; i < 24 && state.game.status === "Playing"; i++) {
      state = state.game.phase === "ObjectiveChoice" ? chooseObjectiveAction(state, 0) : endCurrentTurn(state)
    }
    expect(state.game.status).toBe("Finished")
    expect(() => press(dom, state, "Escape")).not.toThrow()
    expect(press(dom, state, "Enter").selectedUnitId).toBeNull()
  })
})

/** main.ts の focusin / keydown / render の流れを模した、再描画でタイル要素が差し替わるフェイク DOM。 */
function fakeBoard(initial: AppState) {
  interface El extends FocusHost { tile: number; gen: number; getAttribute(n: string): string | null }
  const dom = {
    app: initial,
    gen: 0,
    active: null as El | null,
    els: new Map<number, El>(),
    renders: 0,
    pointerDriven: false,
    render() {
      dom.renders += 1
      dom.gen += 1
      const old = dom.active
      dom.els = new Map(
        dom.app.game.board.graph.tileIds.map((tile) => {
          const el: El = {
            tile,
            gen: dom.gen,
            getAttribute: (n) => (n === "data-tile-id" ? String(tile) : null),
            closest: (sel) => (sel === "[data-tile-id]" ? el : null),
            blur: () => {
              if (dom.active === el) dom.active = null
            },
          }
          return [tile, el]
        }),
      )
      // 差し替えられた要素はフォーカスを失う（本物のブラウザと同じ）。
      if (old !== null) dom.active = null
    },
    focus(tile: number) {
      const el = dom.els.get(tile)!
      dom.active = el
      dom.focusIn(el)
    },
    focusIn(el: El) {
      const tile = cursorTileForFocusIn(el, dom.app.cursorTile, dom.pointerDriven)
      if (tile === null) return
      dom.app = setCursorTile(dom.app, tile)
      dom.render()
      dom.active = dom.els.get(dom.app.cursorTile)!
    },
    key(key: string) {
      const result = applyBoardKey(dom.app, key, "BODY", focusedTileIdOf(dom.active))
      if (!result.handled) return
      const active = dom.active
      dom.app = result.state
      dom.render()
      handleBoardKeyFocus(parseBoardKey(key), active, () => {
        dom.active = dom.els.get(dom.app.cursorTile)!
      })
    },
  }
  dom.render()
  return dom
}

describe("Tab フォーカスとカーソルの同期（M4a-T04-fix1b S01）", () => {
  const unitTile = (): number => createAppState("grid7x7_hex").game.units.A0.pos

  it("focusSyncCursorTest: マスへのフォーカスでカーソルがそのマスへ同期し、再描画後も同じマスにフォーカスが残る", () => {
    const dom = fakeBoard(createAppState("grid7x7_hex"))
    const target = unitTile() === 10 ? 11 : 10
    dom.focus(target)
    expect(dom.app.cursorTile).toBe(target)
    expect(dom.renders).toBeGreaterThan(1)
    expect(focusedTileIdOf(dom.active)).toBe(target)
    expect(dom.active).toBe(dom.els.get(target))
    expect(dom.active!.gen).toBe(dom.gen)
  })

  it("focusEnterActsOnFocusedTest: Tab で動かしたフォーカスのマスに Enter / Space が作用する", () => {
    const dom = fakeBoard(createAppState("grid7x7_hex"))
    const start = unitTile()
    dom.focus(start === 10 ? 11 : 10)
    dom.focus(start)
    dom.key("Enter")
    expect(dom.app.selectedUnitId).toBe("A0")
    dom.key("Escape")
    expect(dom.app.selectedUnitId).toBeNull()
    dom.focus(start)
    dom.key(" ")
    expect(dom.app.selectedUnitId).toBe("A0")
  })

  it("focusSameTileNoRenderTest: すでにカーソルのあるマスへのフォーカスは再描画しない", () => {
    const dom = fakeBoard(createAppState("grid7x7_hex"))
    const before = dom.renders
    dom.focus(dom.app.cursorTile)
    expect(dom.renders).toBe(before)
  })

  it("focusPointerSkipTest: クリック由来のフォーカスはカーソルを同期せず再描画もしない（クリック要素を保つ）", () => {
    const dom = fakeBoard(createAppState("grid7x7_hex"))
    const before = dom.renders
    dom.pointerDriven = true
    dom.focus(dom.app.cursorTile === 10 ? 11 : 10)
    expect(dom.renders).toBe(before)
    expect(cursorTileForFocusIn(null, 3, false)).toBeNull()
  })

  it("escapeKeepsCursorThenTabResyncTest: Esc でフォーカスを手放してもカーソルは保たれ、次の Tab フォーカスで再同期する", () => {
    const dom = fakeBoard(createAppState("grid7x7_hex"))
    const first = dom.app.cursorTile
    dom.focus(first)
    dom.key("ArrowRight")
    const cursor = dom.app.cursorTile
    expect(cursor).not.toBe(first)
    dom.key("Escape")
    expect(dom.active).toBeNull()
    expect(dom.app.cursorTile).toBe(cursor)
    const other = cursor === 20 ? 21 : 20
    dom.focus(other)
    expect(dom.app.cursorTile).toBe(other)
    expect(focusedTileIdOf(dom.active)).toBe(other)
  })
})

describe("ボタン無効化時のフォーカス退避（M4a-T04-fix1b S04）", () => {
  const enabledOnly = (...ids: FocusTargetId[]) => (id: FocusTargetId) => ids.includes(id)

  it("focusFallbackBuildTest: 施設ボタンが無効になったら、他の有効な施設ボタン→徴兵→手番終了→カーソルマスの順に移る", () => {
    expect(pickFocusFallback("build-economic", enabledOnly("build-science", "recruit", "end-turn"), true)).toBe("build-science")
    expect(pickFocusFallback("build-defense", enabledOnly("recruit", "end-turn"), true)).toBe("recruit")
    expect(pickFocusFallback("build-science", enabledOnly("end-turn"), true)).toBe("end-turn")
    expect(pickFocusFallback("build-science", enabledOnly(), true)).toBe("tile")
  })

  it("focusFallbackRecruitTest: 徴兵ボタンが無効になったら、有効な施設ボタンか手番終了へ移る", () => {
    expect(pickFocusFallback("recruit", enabledOnly("build-defense", "end-turn"), true)).toBe("build-defense")
    expect(pickFocusFallback("recruit", enabledOnly("end-turn"), true)).toBe("end-turn")
  })

  it("focusFallbackDeselectTest: 選択解除が無効になったらカーソルマスへ、マスがなければ手番終了へ移る", () => {
    expect(pickFocusFallback("deselect", enabledOnly("end-turn", "recruit"), true)).toBe("tile")
    expect(pickFocusFallback("deselect", enabledOnly("end-turn"), false)).toBe("end-turn")
  })

  it("focusFallbackNeverBodyTest: 何も有効でなくても、常に有効な「最初からやり直す」へ移り BODY に落ちない", () => {
    const origins: FocusTargetId[] = ["build-economic", "build-science", "build-defense", "recruit", "deselect", "end-turn"]
    for (const origin of origins) {
      const target = pickFocusFallback(origin, enabledOnly(), false)
      expect(target).toBe("restart")
    }
  })

  it("focusFallbackStateTest: 実際の状態遷移で施設を建てて徴兵ボタンが無効になる場面でも、移動先が決まる", () => {
    const app = clickOrActivateTile(createAppState("grid7x7_hex"), createAppState("grid7x7_hex").game.units.A0.pos)
    const enabledAfter = (id: FocusTargetId): boolean => id === "end-turn" || id === "deselect"
    expect(["end-turn", "tile"]).toContain(pickFocusFallback("recruit", enabledAfter, app.game.status === "Playing"))
  })
})

describe("ポインターガード（M4a-A01-S01 a）", () => {
  const tileHost = (id: number) => ({ closest: () => ({ getAttribute: () => String(id) }) })
  const queue = () => {
    const tasks: Array<() => void> = []
    return { enqueue: (fn: () => void) => void tasks.push(fn), flush: () => tasks.splice(0).forEach((fn) => fn()) }
  }

  it("pointerClickGuardTest: 通常クリックでは pointerup 後もマイクロタスクまで focusin を抑止し、その後に解除される", () => {
    const guard = new PointerFocusGuard()
    const q = queue()
    guard.pointerDown()
    expect(cursorTileForFocusIn(tileHost(3), 0, guard.active)).toBeNull()
    guard.pointerUp(q.enqueue)
    expect(guard.active).toBe(true) // click が来るまでは抑止を保つ
    q.flush()
    expect(guard.active).toBe(false)
  })

  it("pointerOutsideReleaseTest: 盤面外 pointerup → Esc → Tab の focusin は即座に同期される", () => {
    const guard = new PointerFocusGuard()
    const q = queue()
    guard.pointerDown()
    guard.pointerUp(q.enqueue) // 盤面外で離した（click なし）
    q.flush()
    guard.keyDown() // Esc
    expect(cursorTileForFocusIn(tileHost(5), 0, guard.active)).toBe(5) // Tab
  })

  it("pointerCancelBlurKeyDownTest: pointercancel / window blur / keydown のそれぞれで解除される", () => {
    for (const release of ["pointerCancel", "windowBlur", "keyDown", "click"] as const) {
      const guard = new PointerFocusGuard()
      guard.pointerDown()
      expect(guard.active).toBe(true)
      guard[release]()
      expect(guard.active).toBe(false)
    }
  })

  it("pointerNewDownTest: マイクロタスク待ちの解除は、その間に始まった新しい pointerdown を解除しない", () => {
    const guard = new PointerFocusGuard()
    const q = queue()
    guard.pointerDown()
    guard.pointerUp(q.enqueue)
    guard.pointerDown()
    q.flush()
    expect(guard.active).toBe(true)
  })
})

describe("computeScrollToReveal（M4a-A01-S01 b / S04）", () => {
  const container = { left: 100, top: 100, right: 300, bottom: 300, scrollLeft: 50, scrollTop: 40 }
  it("すでに可視なら現在位置のまま", () => {
    expect(computeScrollToReveal(container, { left: 150, top: 150, right: 200, bottom: 200 })).toEqual({ scrollLeft: 50, scrollTop: 40 })
  })
  it("左にはみ出したら左へ最小限", () => {
    expect(computeScrollToReveal(container, { left: 80, top: 150, right: 130, bottom: 200 })).toEqual({ scrollLeft: 30, scrollTop: 40 })
  })
  it("右にはみ出したら右へ最小限", () => {
    expect(computeScrollToReveal(container, { left: 280, top: 150, right: 330, bottom: 200 })).toEqual({ scrollLeft: 80, scrollTop: 40 })
  })
  it("上にはみ出したら上へ最小限", () => {
    expect(computeScrollToReveal(container, { left: 150, top: 70, right: 200, bottom: 120 })).toEqual({ scrollLeft: 50, scrollTop: 10 })
  })
  it("下にはみ出したら下へ最小限", () => {
    expect(computeScrollToReveal(container, { left: 150, top: 270, right: 200, bottom: 340 })).toEqual({ scrollLeft: 50, scrollTop: 80 })
  })
  it("スクロール位置は負にならない", () => {
    expect(computeScrollToReveal(container, { left: 0, top: 0, right: 50, bottom: 50 })).toEqual({ scrollLeft: 0, scrollTop: 0 })
  })
})

describe("技術・追加研究ボタンのフォーカス移動（M4b-T04）", () => {
  const only = (...ids: FocusTargetId[]) => (id: FocusTargetId) => ids.includes(id)

  it("techFocusFallbackTest: 解禁で無効になったら他の技術→追加研究→手番終了→盤面→やり直しの順", () => {
    expect(pickFocusFallback("tech-combat", only("tech-navigation", "end-turn"), true)).toBe("tech-navigation")
    expect(pickFocusFallback("tech-medieval", only("additional-research", "end-turn"), true)).toBe("additional-research")
    expect(pickFocusFallback("tech-domestic", only("end-turn"), true)).toBe("end-turn")
    expect(pickFocusFallback("tech-combat", only(), true)).toBe("tile")
    expect(pickFocusFallback("tech-combat", only(), false)).toBe("restart")
  })

  it("additionalResearchFocusFallbackTest: 追加研究が無効になったら技術→手番終了→盤面", () => {
    expect(pickFocusFallback("additional-research", only("tech-domestic", "end-turn"), true)).toBe("tech-domestic")
    expect(pickFocusFallback("additional-research", only("end-turn"), true)).toBe("end-turn")
    expect(pickFocusFallback("additional-research", only(), true)).toBe("tile")
  })

  it("techFocusNeverBodyTest: どの組合せでも自分自身や無効な要素は選ばない", () => {
    const ids: FocusTargetId[] = ["tech-combat", "tech-navigation", "tech-domestic", "tech-medieval", "additional-research", "build-economic", "recruit", "end-turn"]
    for (const origin of ids) {
      for (let mask = 0; mask < 256; mask++) {
        const enabled = ids.filter((_, i) => (mask >> i) & 1)
        const picked = pickFocusFallback(origin, (id) => enabled.includes(id), mask % 2 === 0)
        expect(picked).not.toBe(origin)
        if (picked !== "tile" && picked !== "restart") expect(enabled).toContain(picked)
      }
    }
  })

  it("existingFocusOrderKeptTest: 既存の建設ボタンの順序は変わらない", () => {
    expect(pickFocusFallback("build-economic", only("tech-combat", "recruit"), true)).toBe("recruit")
  })
})

// M5a-T04-fix1 S02: 実 Chrome のタッチ入力のイベント順 pointerdown → pointerup → touchend → mousedown → focusin → mouseup → click で、
// pointerup のマイクロタスク解除が先に走って focusin が盤面を差し替え、click が届かなかった。
describe("タッチ入力のポインターガード（M5a-T04-fix1 S02）", () => {
  const tileHost = (id: number) => ({ closest: () => ({ getAttribute: () => String(id) }) })
  const queue = () => {
    const tasks: Array<() => void> = []
    return { enqueue: (fn: () => void) => void tasks.push(fn), flush: () => tasks.splice(0).forEach((fn) => fn()), get size() { return tasks.length } }
  }

  it("touchTapSequenceTest: タッチの pointerup 後のマイクロタスクでは解除せず、互換 mousedown → focusin を抑止し、click で選択が1タップで決まる", () => {
    const guard = new PointerFocusGuard()
    const micro = queue()
    const timer = queue()
    let app = createAppState("grid4x5_hex")
    expect(app.cursorTile).toBe(5)
    guard.pointerDown() // pointerdown(touch)
    guard.pointerUp(micro.enqueue, "touch", timer.enqueue) // pointerup(touch)
    expect(micro.size).toBe(0)
    micro.flush() // touchend までのマイクロタスク
    expect(guard.active).toBe(true)
    guard.pointerDown() // 互換 mousedown
    expect(cursorTileForFocusIn(tileHost(10), app.cursorTile, guard.active)).toBeNull() // focusin は再描画しない
    guard.click()
    app = clickOrActivateTile(app, 10)
    expect(guard.active).toBe(false)
    expect(app.selectedUnitId).toBe("A1")
    // 続く1タップで #11 へ移動する。
    guard.pointerDown()
    guard.pointerUp(micro.enqueue, "touch", timer.enqueue)
    micro.flush()
    guard.pointerDown()
    expect(cursorTileForFocusIn(tileHost(11), app.cursorTile, guard.active)).toBeNull()
    guard.click()
    app = clickOrActivateTile(app, 11)
    expect(app.game.units.A1.pos).toBe(11)
    timer.flush() // 古いフォールバックは新しい操作に影響しない
    expect(guard.active).toBe(false)
  })

  it("touchOutsideReleaseTest: 盤面外で離した（click なし）タッチは、フォールバックタイマーで解除され、その後の Tab は同期される", () => {
    const guard = new PointerFocusGuard()
    const micro = queue()
    const timer = queue()
    guard.pointerDown()
    guard.pointerUp(micro.enqueue, "touch", timer.enqueue)
    micro.flush()
    expect(guard.active).toBe(true)
    expect(timer.size).toBe(1)
    timer.flush()
    expect(guard.active).toBe(false)
    expect(cursorTileForFocusIn(tileHost(5), 0, guard.active)).toBe(5)
  })

  it("penUsesFallbackTimerTest: ペンもタッチと同じくフォールバックタイマーで解除する", () => {
    const guard = new PointerFocusGuard()
    const micro = queue()
    const timer = queue()
    guard.pointerDown()
    guard.pointerUp(micro.enqueue, "pen", timer.enqueue)
    micro.flush()
    expect(guard.active).toBe(true)
    timer.flush()
    expect(guard.active).toBe(false)
  })

  it("touchNewDownKeepsGuardTest: フォールバック待ちの間に始まった新しい pointerdown は、古いタイマーで解除しない", () => {
    const guard = new PointerFocusGuard()
    const timer = queue()
    guard.pointerDown()
    guard.pointerUp(() => undefined, "touch", timer.enqueue)
    guard.pointerDown()
    timer.flush()
    expect(guard.active).toBe(true)
  })

  it("touchCancelKeyBlurTest: タッチのフォールバック待ちでも pointercancel・window blur・keydown・click では即時に解除する", () => {
    for (const release of ["pointerCancel", "windowBlur", "keyDown", "click"] as const) {
      const guard = new PointerFocusGuard()
      guard.pointerDown()
      guard.pointerUp(() => undefined, "touch", () => undefined)
      expect(guard.active).toBe(true)
      guard[release]()
      expect(guard.active, release).toBe(false)
    }
  })

  it("mouseKeepsMicrotaskTest: マウスは従来どおりマイクロタスクで解除し、フォールバックタイマーは使わない（種別省略もマウス扱い）", () => {
    for (const type of ["mouse", undefined] as const) {
      const guard = new PointerFocusGuard()
      const micro = queue()
      const timer = queue()
      guard.pointerDown() // pointerdown
      guard.pointerDown() // mousedown
      expect(cursorTileForFocusIn(tileHost(3), 0, guard.active)).toBeNull() // focusin
      guard.pointerUp(micro.enqueue, type, timer.enqueue)
      expect(timer.size).toBe(0)
      expect(guard.active).toBe(true)
      micro.flush()
      expect(guard.active).toBe(false)
    }
    expect(TOUCH_RELEASE_FALLBACK_MS).toBe(500)
  })

  it("mainWiresTouchGuardTest: main.ts は盤面の mousedown でも抑止を立て、pointerup に pointerType を渡す", () => {
    const main = readFileSync(new URL("../../src/web/main.ts", import.meta.url), "utf8")
    expect(main).toMatch(/boardEl\.addEventListener\("mousedown", \(\) => pointerGuard\.pointerDown\(\)\)/)
    expect(main).toMatch(/addEventListener\("pointerup", \(event\) => pointerGuard\.pointerUp\(queueMicrotask, event\.pointerType\)\)/)
  })
})
