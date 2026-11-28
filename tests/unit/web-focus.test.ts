// src/web/focus.ts の単体テスト（V3-T04-fix1 Luna Minor 2）。
// Esc で選択解除と DOM フォーカス解放が起き、その後も document のキー操作が続くことを、フェイク DOM で確かめる。
import { describe, expect, it } from "vitest"
import { applyBoardKey, clickOrActivateTile, createAppState, endCurrentTurn, selectBoard } from "../../src/web/controller.ts"
import type { AppState } from "../../src/web/controller.ts"
import { handleBoardKeyFocus, isBoardFocus } from "../../src/web/focus.ts"
import type { FocusHost } from "../../src/web/focus.ts"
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
    for (let i = 0; i < 20; i++) state = endCurrentTurn(state)
    expect(state.game.status).toBe("Finished")
    expect(() => press(dom, state, "Escape")).not.toThrow()
    expect(press(dom, state, "Enter").selectedUnitId).toBeNull()
  })
})
