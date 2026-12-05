# M6b-T01: マップ縮尺・全体フィット／ズーム実装（TDD）

## 目的

[`docs/decisions/decision-log.md`](../../decisions/decision-log.md) §14（`M6b-01`〜`M6b-05`）および [`docs/m6b-board-zoom-plan.md`](../../m6b-board-zoom-plan.md) に基づき、盤面の段階縮尺切替（`全体フィット / − / 100% / ＋`）を実装する。

## 厳守制約（重要）

1. **`formal/` 全 20 本の `.qnt`、`src/core/`、`tests/mbt/` は一切変更しない。**
2. **`tests/regressions/itf/` は `.gitkeep` のみ維持する。**
3. **`src/web/` のファイル数は 6 本固定**（`board.ts`, `controller.ts`, `focus.ts`, `keyboard.ts`, `main.ts`, `messages.ts`）：新規 `.ts` ファイルを追加しない（`webFilesExistTest`）。
4. **既存テスト互換を壊さないこと**：
   - `tests/unit/web-board.test.ts` `minWidthTest`: `renderBoardSvg(buildBoardView(app))` の既定 `zoom === 100`（または `zoom` 省略）時は `style="min-width:${displayWidth}px"` を出力すること（正規表現 `/style="min-width:(\d+)px"/` が一致すること）。
   - `tests/unit/web-m6a-ui.test.ts` `fiveSectionsTest`: `<main>` 直下に 5 つの `<section>` のみを維持する（縮尺 UI は `<section class="board-section">` の内側に置く）。
   - `tests/unit/web-m6a-ui.test.ts` `faviconAndIdsTest`: `<h1>` の文言に `M6a` を残したまま末尾に `・M6b マップ縮尺` を追記し、インライン SVG favicon・全 `id` 一意性を保つ。
   - `tests/unit/web-m6a-ui.test.ts` `scrollPreserveTest`: `main.ts` の `render()` 内に `const prevScrollLeft = boardEl.scrollLeft` 〜 `boardEl.scrollTop = prevScrollTop` の 5 行・順序をそのまま残す。
   - `tests/unit/web-m5b-ai.test.ts` `focusOrderTest`: `FOCUS_ORDER`（`"tile"` を除く）の要素順と `index.html` の `id="..."` 登場順が一致すること。
   - SVG に `<rect` を一切出さない（`squareRemovedTest` / `noRectTest`）。
   - 描画・UI は観測射影のみ参照（`rawStateBanTest`）。
5. **既存のバックグラウンド Vite サーバ（PID `73394` / port `5173`）には絶対に触れない。**
6. **日本語コミット（コミットメッセージにバッククォートを使わない）。**

---

## 実装仕様

### 1. `src/web/controller.ts`（`M6b-01`）

以下を export・組み込みする：
- `export const BOARD_ZOOM_PERCENTS = [50, 75, 100, 125, 150] as const`
- `export type BoardZoomPercent = (typeof BOARD_ZOOM_PERCENTS)[number]`
- `export type BoardZoom = "fit" | BoardZoomPercent`
- `export const DEFAULT_BOARD_ZOOM: BoardZoom = 100`
- `AppState`・`StartOptions`・`CreateAppOptions` に `readonly boardZoom: BoardZoom`（`CreateAppOptions` では省略可能、既定 `DEFAULT_BOARD_ZOOM`）を追加。
  - `startGame`（`selectBoard`, `restartGame`, `toggleSeaPassable`, `toggleFogEnabled` など）は現在の `state.boardZoom` を引き継ぐ（カメラ設定を維持）。
  - 注意：`tests/unit/web-controller.test.ts` 等にある既存の `createAppState(...)` 呼び出し（位置引数またはオプションオブジェクト）がそのまま動くこと。
- 純粋関数を export する：
  - `export function setBoardZoom(state: AppState, boardZoom: BoardZoom): AppState` — 同じ縮尺なら `state` をそのまま返す。
  - `export function canStepBoardZoom(current: BoardZoom, direction: "in" | "out", effectivePercent?: number): boolean`
  - `export function stepBoardZoom(current: BoardZoom, direction: "in" | "out", effectivePercent?: number): BoardZoom`
    - `current` が数値 `%` のとき：`BOARD_ZOOM_PERCENTS` 内で `in` なら次の大きい段階、`out` なら次の小さい段階。端なら変わらない（`canStepBoardZoom` は `false`）。
    - `current === "fit"` のとき：`anchor = effectivePercent ?? 75`（`Finite` な正数想定）。
      - `direction === "in"`：`BOARD_ZOOM_PERCENTS` のうち `p > anchor` を満たす最小値（例：`anchor = 75` なら `100`、`anchor = 40` なら `50`）。該当がなければ `false` / `"fit"`（例：`anchor >= 150` なら不可）。
      - `direction === "out"`：`BOARD_ZOOM_PERCENTS` のうち `p < anchor` を満たす最大値（例：`anchor = 75` なら `50`、`anchor = 40` なら なし→`false` / `"fit"`）。
      - `"fit"` からボタンを押して **実効倍率と逆方向へ拡大／縮小しない** ことを単体テストで検証する。

### 2. `src/web/board.ts`（`M6b-02`）

- `controller.ts` から `type BoardZoom`, `DEFAULT_BOARD_ZOOM` を `import` する（既存の循環依存回避：`board.ts` は既に `controller.ts` から `effectiveViewer`, `isReadOnlyView`, `type AppState` 等を import している）。
- `BoardView` に任意フィールド `readonly zoom?: BoardZoom` を追加し、`buildBoardView(app)` の返り値に `zoom: app.boardZoom` を含める。
- 以下を export する：
  - `export function computeBoardBaseWidth(layoutWidth: number): number` → `Math.ceil(layoutWidth * MIN_TEXT_SCALE)`
  - `export function computeBoardDisplayWidth(layoutWidth: number, zoom: BoardZoom): number | null` → `zoom === "fit"` は `null`、`zoom === 100` は `computeBoardBaseWidth(layoutWidth)`、その他は `Math.ceil((computeBoardBaseWidth(layoutWidth) * zoom) / 100)`
  - `export function computeEffectiveFitPercent(containerWidth: number, layoutWidth: number): number | undefined` → `containerWidth <= 0 || layoutWidth <= 0` なら `undefined`、それ以外は `Math.max(1, Math.round((containerWidth / computeBoardBaseWidth(layoutWidth)) * 100))`
- `renderBoardSvg(view)`：
  - `const zoom = view.zoom ?? DEFAULT_BOARD_ZOOM`
  - `const displayWidth = computeBoardDisplayWidth(layout.width, zoom)`
  - `<svg>` の `style` と `data-zoom`：
    - `zoom === "fit"`（`displayWidth === null`）：`style="width:100%;min-width:0" data-zoom="fit"`
    - `zoom === 100`：`style="min-width:${displayWidth}px" data-zoom="100"`（既定値で既存 `minWidthTest` と一致！）
    - それ以外（`50`, `75`, `125`, `150`）：`style="width:${displayWidth}px;min-width:${displayWidth}px" data-zoom="${zoom}"`

### 3. `src/web/focus.ts`（`M6b-03`）

- 純粋関数を export する：
  ```ts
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
  export function computeScrollForZoom(before: ZoomScrollBefore, after: ZoomScrollAfter): { readonly scrollLeft: number; readonly scrollTop: number }
  ```
  - 軸ごと計算：
    - `afterSize <= viewportSize || viewportSize <= 0 || beforeSize <= 0` なら `0`。
    - それ以外は旧ビューポート中心比率 `centerRatio = clamp((scroll + viewportSize / 2) / beforeSize, 0, 1)` を求め、`target = Math.round(centerRatio * afterSize - viewportSize / 2)` を `[0, afterSize - viewportSize]` にクランプする。
- `FocusTargetId` と `FOCUS_ORDER`：
  - `"zoom-fit"`, `"zoom-out"`, `"zoom-reset"`, `"zoom-in"` を追加。
  - `FOCUS_ORDER` では `"restart"` の直後、`"tile"` の直前に並べる（`index.html` の出現順と完全一致）。
- `pickFocusFallback`：
  - `origin === "zoom-out"` のとき順序 `["zoom-reset", "zoom-in", "zoom-fit", "tile", "restart"]`
  - `origin === "zoom-in"` のとき順序 `["zoom-reset", "zoom-out", "zoom-fit", "tile", "restart"]`
  - （なお `"zoom-fit"` と `"zoom-reset"` は常時有効のため無効化フォールバック対象にならない）。

### 4. `src/web/messages.ts`

- `BoardZoom` を `controller.ts` から import（`type BoardZoom`）。
- `export function formatBoardZoomStatus(zoom: BoardZoom, effectivePercent?: number): string`：
  - `zoom === "fit"` のとき：`effectivePercent === undefined ? "縮尺: 全体フィット" : `縮尺: 全体フィット（約${effectivePercent}%）``
  - 数値のとき：``縮尺: ${zoom}%``

### 5. `index.html`

- `<h1>`：末尾に `・M6b マップ縮尺` を追記（`M6a スマホ操作性と地形色分け` は残す）。
- CSS：
  - `#board svg` を `{ display: block; width: var(--board-svg-width, 100%); height: auto; margin: 0 auto; }` とする（`grid3x3_hex` 等、基準幅がコンテナより狭い盤面でも `50% / 75% / 100% / 125% / 150%` で縮小・拡大が忠実に反映され、かつ `"fit"` 時は `100%` になる）。
  - `.board-header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }`
  - `.board-header h2 { margin: 0; }`
  - `.board-zoom { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }`
  - `.board-zoom button { min-height: 36px; min-width: 36px; }`
- DOM（`<section class="board-section" aria-labelledby="board-title">` 内）：
  ```html
  <section class="board-section" aria-labelledby="board-title">
    <div class="board-header">
      <h2 id="board-title">盤面</h2>
      <div class="board-zoom" role="group" aria-label="盤面の縮尺">
        <button id="zoom-fit" type="button" aria-pressed="false">全体フィット</button>
        <button id="zoom-out" type="button" aria-label="盤面を縮小">−</button>
        <button id="zoom-reset" type="button" aria-pressed="true">100%</button>
        <button id="zoom-in" type="button" aria-label="盤面を拡大">＋</button>
        <span id="zoom-status" class="note" role="status" aria-live="polite"></span>
      </div>
    </div>
    <div id="board"></div>
  </section>
  ```
  注：`#board-title` の `<main>` 内順位・`board-section` 直後が `turn-section` である構造は一切変えない。`FOCUS_ORDER` 上も `restart` の後、`end-turn` より前の位置になる。

### 6. `src/web/main.ts`

- DOM 要素取得：`zoomFitButton` (`zoom-fit`), `zoomOutButton` (`zoom-out`), `zoomResetButton` (`zoom-reset`), `zoomInButton` (`zoom-in`), `zoomStatusEl` (`zoom-status`)。
- `currentEffectiveFitPercent(): number | undefined`:
  - `computeEffectiveFitPercent(boardEl.clientWidth, computeBoardLayout(app.game.board.graph).width)` を返す（レイアウト算出用に `computeBoardLayout` を `board.ts` から import する。`main.ts` 既存インポート範囲内）。
- `syncZoomControls(): void`:
  - `const effectivePercent = app.boardZoom === "fit" ? currentEffectiveFitPercent() : undefined`
  - `zoomFitButton.setAttribute("aria-pressed", String(app.boardZoom === "fit"))`
  - `zoomResetButton.setAttribute("aria-pressed", String(app.boardZoom === 100))`
  - `zoomOutButton.disabled = !canStepBoardZoom(app.boardZoom, "out", effectivePercent)`
  - `zoomInButton.disabled = !canStepBoardZoom(app.boardZoom, "in", effectivePercent)`
  - `zoomStatusEl.textContent = formatBoardZoomStatus(app.boardZoom, effectivePercent)`
- `render()` 内：
  - `const layout = computeBoardLayout(app.game.board.graph)`
  - `const displayWidth = computeBoardDisplayWidth(layout.width, app.boardZoom)`
  - `boardEl.dataset.zoom = String(app.boardZoom)`
  - `boardEl.style.setProperty("--board-svg-width", displayWidth === null ? "100%" : `${displayWidth}px`)`
  - 既存の 5 行（`const prevScrollLeft = boardEl.scrollLeft` 〜 `boardEl.scrollTop = prevScrollTop`）を維持。
  - `syncZoomControls()` を呼ぶ。
- 縮尺操作ハンドラ `applyBoardZoom(nextZoom: BoardZoom, origin?: FocusTargetId, button?: HTMLButtonElement): void`:
  1. `const hadFocus = button !== undefined && document.activeElement === button`
  2. 変更前の `#board` 状態を計測：`before = { viewportWidth: boardEl.clientWidth, viewportHeight: boardEl.clientHeight, contentWidth: boardEl.scrollWidth, contentHeight: boardEl.scrollHeight, scrollLeft: boardEl.scrollLeft, scrollTop: boardEl.scrollTop }`
  3. `setApp(setBoardZoom(app, nextZoom), false)`（`render()` が SVG 再描画＋`--board-svg-width` 更新＋`syncZoomControls()` を行う）
  4. 変更後の `#board` 内容サイズ：`after = { contentWidth: boardEl.scrollWidth, contentHeight: boardEl.scrollHeight }`
  5. `const scrolled = computeScrollForZoom(before, after)` → `boardEl.scrollLeft = scrolled.scrollLeft; boardEl.scrollTop = scrolled.scrollTop`
  6. もし `hadFocus && button?.disabled === true && origin !== undefined` なら、`pickFocusFallback` と同様に有効な別ボタン／カーソルタイル／`restart` へ `focusAndRevealButton` / `focusAndRevealTile` で退避する。
- イベント配線：
  - `#zoom-fit`: `applyBoardZoom("fit", "zoom-fit", zoomFitButton)`
  - `#zoom-reset`: `applyBoardZoom(100, "zoom-reset", zoomResetButton)`
  - `#zoom-out`: `applyBoardZoom(stepBoardZoom(app.boardZoom, "out", currentEffectiveFitPercent()), "zoom-out", zoomOutButton)`
  - `#zoom-in`: `applyBoardZoom(stepBoardZoom(app.boardZoom, "in", currentEffectiveFitPercent()), "zoom-in", zoomInButton)`
  - `window.addEventListener("resize", () => syncZoomControls())`
  - 注意：`zoomFitButton` / `zoomOutButton` / `zoomResetButton` / `zoomInButton` は AI 手番中・読み取り専用視点・遺跡選択中・決着後でも操作できること（カメラ操作）。
  - また `PointerFocusGuard` と衝突しないこと：縮尺ボタンクリック後に盤面タイルを 1 タップしても従来通り 1 タップで選択・移動し、スクロール位置が飛ばないこと。

---

## TDD 手順（Red → Green）とドキュメント更新

### 1. Red: `tests/unit/web-m6b-zoom.test.ts` を先行作成
以下の観点を含むテストを書き、実装前に Red（失敗）を確認する：
1. `controller.ts`（`M6b-01`）：
   - `DEFAULT_BOARD_ZOOM === 100`、`BOARD_ZOOM_PERCENTS` が `[50, 75, 100, 125, 150]`。
   - `setBoardZoom` は同一値で同一参照、`selectBoard`・`restartGame`・`toggleFogEnabled`・`toggleSeaPassable` で `boardZoom` を保持する。
   - `stepBoardZoom` / `canStepBoardZoom`：数値間のステップ、50 / 150 端でのクランプと `false`、`"fit"` からの遷移が実効 `%`（例：`30`, `50`, `75`, `100`, `150`, `160`）に対して逆方向に飛ばないこと。
2. `board.ts`（`M6b-02`）：
   - 全4盤面（`grid4x5_hex`, `grid2x4_hex`, `grid3x3_hex`, `grid7x7_hex`）で `computeBoardDisplayWidth(width, p)` が `50 < 75 < 100 < 125 < 150` と厳密単調増加、`"fit"` で `null`。
   - `renderBoardSvg` が `100` では `style="min-width:..."` + `data-zoom="100"`（`minWidthTest` 互換）、`"fit"` では `style="width:100%;min-width:0"` + `data-zoom="fit"`、他倍率では `style="width:...px;min-width:...px"` + `data-zoom="..."` を出力し、`<rect` を含まない。
   - `computeEffectiveFitPercent` の正値・0ガード。
3. `focus.ts` & `messages.ts`（`M6b-03`）：
   - `computeScrollForZoom`：縮小して収まる場合は 0、拡大・縮小でビューポート中心比率を維持し `[0, max]` に収まること。
   - `FOCUS_ORDER` に `"zoom-fit"`, `"zoom-out"`, `"zoom-reset"`, `"zoom-in"` が含まれ、重複がなく、`index.html` の出現順と一致すること。
   - `pickFocusFallback("zoom-out", ...)` と `pickFocusFallback("zoom-in", ...)` が無効時に別ボタン・`tile`・`restart` へ退避し BODY に落ちないこと。
   - `formatBoardZoomStatus` の `"fit"`（実効 `%` あり／なし）および数値 `%` 表記。
4. `index.html` / `main.ts` 配線検査（`M6b-03` / 境界）：
   - `index.html` に `#zoom-fit`, `#zoom-out`, `#zoom-reset`, `#zoom-in`, `#zoom-status`, `.board-header`, `.board-zoom`, `--board-svg-width` があり、`<main>` 直下 5 `<section>` と `M6a`・`M6b` タイトルを維持していること。
   - `main.ts` で `--board-svg-width` 同期、`computeScrollForZoom` 呼び出し、`window.addEventListener("resize", ...)`、`M6a` の `scrollPreserveTest` 5 行が維持されていること。

### 2. Green: 実装と全テスト通過
- `src/web/controller.ts`, `src/web/board.ts`, `src/web/focus.ts`, `src/web/messages.ts`, `src/web/main.ts`, `index.html` を最小限・明確に実装する。
- `npx vitest run tests/unit/web-m6b-zoom.test.ts` が全て Green になることを確認する。

### 3. `docs/glossary.md` 更新
- `docs/glossary.md` 末尾に `## マップ縮尺・ズーム（M6b）` 節を追記し、決定ログ §14・計画書・UI 表記と用語を揃える。

### 4. 実ヘッドレス Chrome 3 ビューポート検証（ポート 5173 非接触）
- リポジトリの作業コピー上でポート `4174` 等別ポートで一時 Vite を起動し（既存 PID `73394` / port `5173` には絶対触れない、検証後必ず停止）、実ヘッドレス Chrome で `390×844`（モバイルタッチ）、`768×1024`（タブレット）、`1440×900`（デスクトップ）を検証する：
  - 初期 `100%` 表示と M6a 互換。
  - 各盤面（特に `7×7` と `3×3`）で `全体フィット`（横スクロール 0 `scrollWidth <= clientWidth`）・`−`・`100%`・`＋`（`50%〜150%` 厳密単調・端でボタン `disabled`＋フォーカス退避）。
  - 遠方位置にスクロールした状態での拡大・縮小で中心比率がおおむね維持されること。
  - `"fit"` 状態で `−` / `＋` を押しても逆方向へ飛ばないこと。
  - `"fit"` / `75%` / `125%` のそれぞれで `390×844` タップ 1 回選択・移動が成立し、不要な左上スクロール戻りが起きないこと。
  - AI 手番／読み取り専用視点／決着後／遺跡選択中でも縮尺ボタンが操作できること。
  - SVG `getBBox()` 重なり 0・はみ出し 0、`<rect` 0、HTTP 404 / `console.error` / 未捕捉例外 0、インライン SVG favicon 正常表示。

### 5. 作業完了検証・報告・コミット
- `npm run typecheck`、`npm run build`、`npx vitest run tests/unit/web-*.test.ts tests/unit/messages.test.ts` が全て exit 0。
- `git diff --name-only v0.6-m6a-approved..HEAD` に `formal/`・`src/core/`・`tests/mbt/` が含まれないこと、`ls src/web/` が 6 本のみであること、`tests/regressions/itf/` が `.gitkeep` のみであること、`TMPDIR` に不要なゴミを残さないこと。
- `docs/handoffs/tasks/M6b-T01-report.md` を作成し、変更ファイル・テスト・Chrome 検証結果をすべて日本語（バッククォートなしコミットメッセージ）でコミットする。
