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

/**
 * フォーカスが盤面のマスへ入ったとき、カーソルを合わせるマス。合わせる必要がなければ null。
 * ポインタ操作（クリック）由来のフォーカスは、クリック処理に任せるので無視する（再描画でクリックを失わないため）。
 */
export function cursorTileForFocusIn(target: TileHost | null | undefined, cursorTile: number, pointerDriven: boolean): number | null {
  if (pointerDriven) return null
  const id = focusedTileIdOf(target)
  return id === null || id === cursorTile ? null : id
}

export type FocusTargetId = "build-economic" | "build-science" | "build-defense" | "recruit" | "deselect" | "end-turn" | "tile" | "restart"

const BUILD_IDS = ["build-economic", "build-science", "build-defense"] as const

/**
 * ボタン操作の後にそのボタンが無効になったとき、フォーカスを移す先を決定論的に決める。
 * 優先順: 選択解除は「盤面のカーソルマス」→手番終了、それ以外は「他の施設ボタン→徴兵→手番終了→カーソルマス」。
 * 最後は常に有効な「最初からやり直す」なので、BODY に落ちない。
 */
export function pickFocusFallback(origin: FocusTargetId, isEnabled: (id: FocusTargetId) => boolean, tileAvailable: boolean): FocusTargetId {
  const order: readonly FocusTargetId[] =
    origin === "deselect" || origin === "end-turn"
      ? ["tile", "end-turn", "restart"]
      : [...BUILD_IDS, "recruit", "end-turn", "tile", "restart"]
  const found = order.find((id) => id !== origin && (id === "tile" ? tileAvailable : id === "restart" || isEnabled(id)))
  return found ?? "restart"
}
