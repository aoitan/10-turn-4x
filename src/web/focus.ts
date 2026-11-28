// キー操作後の DOM フォーカスの扱い（V3-T04-fix1）。DOM 型に依存せず、blur / closest だけを持つ最小の型で扱う。
import type { BoardKeyAction } from "./keyboard.ts"

/** document.activeElement のうち、ここで使う部分。 */
export interface FocusHost {
  closest(selector: string): unknown
  blur(): void
}

const TILE_SELECTOR = "[data-tile-id]"

/** data-tile-id を読める要素の最小の型。 */
export interface TileHost {
  closest(selector: string): { getAttribute(name: string): string | null } | null | unknown
}

/** DOM フォーカスのある盤面マスの ID。盤面のマスにフォーカスがなければ null。 */
export function focusedTileIdOf(active: TileHost | null | undefined): number | null {
  if (active === null || active === undefined) return null
  const found = active.closest?.(TILE_SELECTOR) as { getAttribute(name: string): string | null } | null | undefined
  const raw = found?.getAttribute("data-tile-id")
  return raw === null || raw === undefined ? null : Number(raw)
}

/** フォーカスが盤面のマスにあるか。 */
export function isBoardFocus(active: FocusHost | null | undefined): boolean {
  return active !== null && active !== undefined && active.closest?.(TILE_SELECTOR) != null
}

/**
 * 処理したキーのあとにフォーカスを整える。
 * Esc: 盤面のマスにあるフォーカスを blur() で手放す（盤面外の要素のフォーカスは奪わない）。
 * それ以外: カーソルのマスへフォーカスを移す。
 */
export function handleBoardKeyFocus(action: BoardKeyAction | null, active: FocusHost | null | undefined, focusCursor: () => void): void {
  if (action?.kind === "Deselect") {
    if (isBoardFocus(active)) active!.blur()
    return
  }
  focusCursor()
}
