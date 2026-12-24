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

export type FocusTargetId =
  | "build-economic"
  | "build-science"
  | "build-defense"
  | "recruit"
  | "deselect"
  | "end-turn"
  | "ruins-choice-options"
  | "objective-choice-options"
  | "tile"
  | "restart"
  | "zoom-fit"
  | "zoom-out"
  | "zoom-reset"
  | "zoom-in"
  | "tech-combat"
  | "tech-navigation"
  | "tech-domestic"
  | "tech-medieval"
  | "additional-research"
  | "fog-enabled"
  | "view-mode"
  | "match-mode"
  | "ai-profile"
  | "ai-auto"
  | "ai-step"
  | "ai-run-turn"
  // M14-WP6: 2ステップ導入・ボトムドック・モーダル・開発者メニュー
  | "island-select"
  | "island-back"
  | "island-start"
  | "island-civ-a"
  | "island-civ-b"
  | "dev-menu"
  | "modal-close"
  | "modal-primary"

/**
 * 画面の操作要素のフォーカス順（index.html のソース上の並び）。M14-WP6 の案1で「設定メニュー（やり直す）→ 縮尺 → 下端バーの徴兵・手番終了 →
 * 盤面 → 選択時ドック（選択解除・建設）→ 技術モーダル → 遺跡三択モーダル → 開発者ドロワー（AI・霧・視点）」の並びに更新した。
 * web-m5a / m5b / m5c は「この配列の各 ID が index.html に存在し、出現位置が昇順」であることを検査する。
 */
export const FOCUS_ORDER = [
  "restart",
  "zoom-fit",
  "zoom-out",
  "zoom-reset",
  "zoom-in",
  "recruit",
  "end-turn",
  "tile",
  "build-economic",
  "build-science",
  "build-defense",
  "deselect",
  "tech-combat",
  "tech-navigation",
  "tech-domestic",
  "tech-medieval",
  "additional-research",
  "ruins-choice-options",
  "objective-choice-options",
  "match-mode",
  "ai-profile",
  "view-mode",
  "ai-auto",
  "fog-enabled",
  "ai-step",
  "ai-run-turn",
] as const satisfies readonly FocusTargetId[]

const BUILD_IDS = ["build-economic", "build-science", "build-defense"] as const
const TECH_FOCUS_IDS = ["tech-combat", "tech-navigation", "tech-domestic", "tech-medieval"] as const
const isAiOrigin = (id: FocusTargetId): boolean => id === "ai-step" || id === "ai-run-turn"
const isResearchOrigin = (id: FocusTargetId): boolean => id === "additional-research" || (TECH_FOCUS_IDS as readonly string[]).includes(id)

/**
 * ボタン操作の後にそのボタンが無効になったとき、フォーカスを移す先を決定論的に決める。
 * 優先順: 手番終了は、遺跡報酬の選択に入ったなら「最初の候補ボタン」→盤面のカーソルマス→手番終了。遺跡の候補を選び終えたときは「盤面のカーソルマス→手番終了」。選択解除は「盤面のカーソルマス」→手番終了、それ以外は「他の施設ボタン→徴兵→手番終了→カーソルマス」。
 * 技術・追加研究は「他の技術→追加研究→手番終了→カーソルマス」。AI の1手・手番完了は「もう一方の AI ボタン→手番終了→カーソルマス」。
 * 最後は常に有効な「最初からやり直す」なので、BODY に落ちない。
 */
export function pickFocusFallback(origin: FocusTargetId, isEnabled: (id: FocusTargetId) => boolean, tileAvailable: boolean): FocusTargetId {
  const order: readonly FocusTargetId[] = origin === "zoom-out"
    ? ["zoom-reset", "zoom-in", "zoom-fit", "tile", "restart"]
    : origin === "zoom-in"
    ? ["zoom-reset", "zoom-out", "zoom-fit", "tile", "restart"]
    : isAiOrigin(origin)
    ? ["ai-step", "ai-run-turn", "end-turn", "tile", "restart"]
    : isResearchOrigin(origin)
    ? [...TECH_FOCUS_IDS, "additional-research", "end-turn", "tile", "restart"]
    : origin === "end-turn"
      ? ["ruins-choice-options", "objective-choice-options", "tile", "end-turn", "restart"]
      : origin === "deselect" || origin === "ruins-choice-options" || origin === "objective-choice-options"
      ? ["tile", "end-turn", "restart"]
      : [...BUILD_IDS, "recruit", "end-turn", "tile", "restart"]
  const found = order.find((id) => id !== origin && (id === "tile" ? tileAvailable : id === "restart" || isEnabled(id)))
  return found ?? "restart"
}

/** タッチ・ペンの pointerup の後、click が来なかったときに抑止を解除するまでの待ち時間（ミリ秒）。 */
export const TOUCH_RELEASE_FALLBACK_MS = 500

const defaultTouchFallback = (fn: () => void): void => {
  setTimeout(fn, TOUCH_RELEASE_FALLBACK_MS)
}

/**
 * ポインター操作中の focusin 抑止フラグの状態遷移（M4a-A01-S01 a）。
 * pointerdown（と盤面の互換 mousedown）で立て、click・pointercancel・window blur・keydown で解除する。
 * 盤面外で離すと click が来ないので、pointerup でも後で解除する。
 *   - マウス: マイクロタスク後（通常クリックの pointerdown → mousedown → focusin → pointerup → click の間は抑止を保つ）。
 *   - タッチ・ペン: 互換マウスイベントが pointerup の後に来る（pointerup → touchend → mousedown → focusin → mouseup → click）ので、
 *     短時間のマクロタスク（TOUCH_RELEASE_FALLBACK_MS）後にする。マイクロタスクで解除すると focusin が盤面を描き直し、click が届かない（M5a-T04-fix1 S02）。
 */
export class PointerFocusGuard {
  private on = false
  private generation = 0

  get active(): boolean {
    return this.on
  }

  pointerDown(): void {
    this.on = true
    this.generation += 1
  }

  /**
   * enqueue にはマイクロタスクのキュー（queueMicrotask）を渡す。pointerType が "touch" / "pen" のときは enqueue の代わりに
   * touchFallback（既定は TOUCH_RELEASE_FALLBACK_MS の setTimeout）で解除する。省略や "mouse" は従来どおりマイクロタスク。
   * 解除の前に新しい pointerdown（互換 mousedown を含む）があれば解除しない。
   */
  pointerUp(enqueue: (fn: () => void) => void, pointerType?: string, touchFallback: (fn: () => void) => void = defaultTouchFallback): void {
    const at = this.generation
    const release = (): void => {
      if (this.generation === at) this.on = false
    }
    if (pointerType === "touch" || pointerType === "pen") touchFallback(release)
    else enqueue(release)
  }

  click(): void {
    this.on = false
  }

  pointerCancel(): void {
    this.on = false
  }

  windowBlur(): void {
    this.on = false
  }

  keyDown(): void {
    this.on = false
  }
}

/** ビューポート座標の矩形。 */
export interface RectLike {
  left: number
  top: number
  right: number
  bottom: number
}

/**
 * 対象がコンテナの可視範囲に入る最小のスクロール位置を返す。すでに完全に可視なら現在位置のまま。
 * container は可視矩形と現在のスクロール量、target は同じ座標系の対象矩形。
 */
export function computeScrollToReveal(
  container: RectLike & { scrollLeft: number; scrollTop: number },
  target: RectLike,
): { scrollLeft: number; scrollTop: number } {
  const delta = (cLow: number, cHigh: number, tLow: number, tHigh: number): number =>
    tLow < cLow ? tLow - cLow : tHigh > cHigh ? Math.min(tHigh - cHigh, tLow - cLow) : 0
  return {
    scrollLeft: Math.max(0, container.scrollLeft + delta(container.left, container.right, target.left, target.right)),
    scrollTop: Math.max(0, container.scrollTop + delta(container.top, container.bottom, target.top, target.bottom)),
  }
}

export interface ZoomScrollBefore {
  readonly viewportWidth: number
  readonly viewportHeight: number
  readonly contentWidth: number
  readonly contentHeight: number
  readonly scrollLeft: number
  readonly scrollTop: number
}

export interface ZoomScrollAfter {
  readonly contentWidth: number
  readonly contentHeight: number
}

/** 縮尺変更の前後で、ビューポート中心が指す盤面の比率を保つスクロール位置（M6b-03）。 */
export function computeScrollForZoom(before: ZoomScrollBefore, after: ZoomScrollAfter): { readonly scrollLeft: number; readonly scrollTop: number } {
  const axis = (viewport: number, beforeSize: number, afterSize: number, scroll: number): number => {
    if (afterSize <= viewport || viewport <= 0 || beforeSize <= 0) return 0
    const ratio = Math.min(1, Math.max(0, (scroll + viewport / 2) / beforeSize))
    return Math.min(afterSize - viewport, Math.max(0, Math.round(ratio * afterSize - viewport / 2)))
  }
  return {
    scrollLeft: axis(before.viewportWidth, before.contentWidth, after.contentWidth, before.scrollLeft),
    scrollTop: axis(before.viewportHeight, before.contentHeight, after.contentHeight, before.scrollTop),
  }
}

// ---- M14-WP6: 新UI（群島セレクト・島セットアップ・ボトムドック・モーダル）のフォーカス定義 ----
// FOCUS_ORDER（本編の固定コントロール）は index.html の並びと一致させる契約。段階ごとの順序はここで別に持つ。

/** Step 1（群島セレクト）の操作順。島カードを矢印的に巡回し、アーカイブへ。 */
export const ARCHIPELAGO_FOCUS_ORDER = ["island-select"] as const satisfies readonly FocusTargetId[]

/** Step 2（島セットアップ）の操作順。1クリックで戻れる「島を変える」を先頭に置く。 */
export const ISLAND_SETUP_FOCUS_ORDER = [
  "island-back",
  "island-civ-a",
  "island-civ-b",
  "match-mode",
  "ai-profile",
  "island-start",
] as const satisfies readonly FocusTargetId[]

/** ボトムドック内の操作順（建設3種→選択解除）。 */
export const DOCK_FOCUS_ORDER = ["build-economic", "build-science", "build-defense", "deselect"] as const satisfies readonly FocusTargetId[]

/** モーダル内のフォーカストラップの巡回順（閉じる→主操作）。 */
export const MODAL_FOCUS_ORDER = ["modal-close", "modal-primary"] as const satisfies readonly FocusTargetId[]

/**
 * 巡回順 order の中で current の次（backwards なら前）の有効な要素を返す。モーダルのフォーカストラップや島カード間の移動に使う。
 * current が order にないときは先頭（backwards なら末尾）の有効な要素。有効な要素がなければ null。
 */
export function cycleFocus<T extends FocusTargetId>(order: readonly T[], current: FocusTargetId | null, backwards: boolean, isEnabled: (id: T) => boolean = () => true): T | null {
  const n = order.length
  if (n === 0) return null
  const start = current === null ? -1 : order.indexOf(current as T)
  for (let step = 1; step <= n; step++) {
    const index = start === -1 ? (backwards ? n - step : step - 1) : (((start + (backwards ? -step : step)) % n) + n) % n
    const candidate = order[index] as T
    if (isEnabled(candidate)) return candidate
  }
  return null
}
