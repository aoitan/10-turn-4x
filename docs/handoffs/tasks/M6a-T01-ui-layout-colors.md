# タスク定義書: M6a-T01 — スマホ操作性・レイアウト改善・地形色分け・徴兵満杯表記（TDD 厳守）

- **親ベースライン**: `m6a` Step 0 完了コミット（`2225aaf`）
- **担当**: Claude Code（Sonnet 5.5 / `--model sonnet`）
- **主参照資料**:
  - `docs/m6a-ui-layout-plan.md`
  - `docs/decisions/decision-log.md`（§13 `M6a-01`〜`M6a-05`）・`docs/decisions/open-questions.md`（`P2-UI-LAYOUT` / `M6b-ZOOM`）
  - `index.html`, `src/web/{board,main,messages,controller,focus}.ts`
  - `docs/glossary.md`
  - `tests/unit/web-{board,boundary,controller,focus,m5a-fog,m5b-ai,m5c-ruins-choice}.test.ts`, `tests/unit/messages.test.ts`

---

## 0. 絶対に守る制約
1. **変更許可範囲**:
   - `index.html`
   - `src/web/board.ts`, `src/web/main.ts`, `src/web/messages.ts`（必要に応じて `src/web/focus.ts`, `src/web/controller.ts` も可だが不必要な変更は避ける）
   - `docs/glossary.md`
   - `tests/unit/web-m6a-ui.test.ts`（新規）＋整合が必要な `tests/unit/{messages,web-board,web-boundary,web-focus,web-m4b-messages}.test.ts`
   - `docs/handoffs/tasks/M6a-T01-report.md`
2. **変更禁止範囲**:
   - `formal/` 配下全 20 本の `.qnt`、`src/core/`、`tests/mbt/` は一切変更しない。
   - **マップの縮尺変更（ズーム・全体フィット・パン）**は `M6b` へ分離済みのため実装しない。本番イラストアート・BGM/SE も非混入。
   - `index.html` のインライン SVG favicon と `390×844` タッチ 1 タップ選択/移動（`PointerFocusGuard`）を維持する。
   - SVG に `<rect` を入れない（`squareRemovedTest` 厳守）。`board.ts` / `main.ts` / `messages.ts` は `game.pendingRuinsChoices` / `game.treasury` 等の生状態を読まない（`rawStateBanTest` 厳守）。
   - `tests/regressions/itf/` に `.gitkeep` 以外のファイルを残さない。
3. **TDD（Red → Green → Refactor）厳守**:
   - 先に `tests/unit/web-m6a-ui.test.ts` を書いて Red を確認してから本体実装に入ること。
4. **非バッククォート原則・日本語コミット**:
   - コミットメッセージは日本語、バッククォート禁止、追加・更新したテスト名一覧を記載する。

---

## 1. 実装仕様

### 1-1. 地形・特徴の色分けと領有表現の両立（`src/web/board.ts` / `M6a-01`）
1. **特徴・地形別カラーパレット**（色覚にも文字・記号併用で読めるコントラストを保つこと）:
   - 視界内（`Visible`）のベース塗り（`fill`）:
     - 陸 `Plain`（平地）: `#d9f0b8`（明るい黄緑）
     - 陸 `Forest`（森）: `#8fd19e`（緑）
     - 陸 `Hill`（丘）: `#deb887`（明るい茶色）
     - 陸 `Resource`（資源）: `#f4e285`（薄金）
     - 陸 `Ruins`（未探索遺跡）: `#dfd3f2`（薄紫）
     - 陸 `Ruins`（探索済遺跡）: `#dcd8cc`（石色）
     - 海 `Sea`: `#bae6fd`（水色）
     - 山 `Mountain`: `#cbd5e1`（岩グレー）
   - 探索済み・記憶（`Explored`）は明度と彩度を落とした専用記憶パレット（`MEMORY_FEATURE_FILL`・`MEMORY_TERRAIN_FILL`）を使い、視界内色とも未探索の濃い霧（`COLOR.fogFill = "#44403c"`）とも明確に分ける。
2. **領有済みマスでも地形色を潰さない表現**:
   - 領有済み（`owner === "A"` / `"B"`）でも下地の `<polygon>` は地形・特徴色（視界内または記憶）をそのまま使い、さらに内側に薄い勢力ティント `<polygon>`（`points="${buildHexPolygonPoints(cx, cy, shape.radius - 3)}"`、`fill` に A 青 / B 赤系、`fill-opacity="0.22"`（記憶時は `"0.14"`）、`stroke="none"`）を重ね、外周太枠（A 実線 `#1d4ed8` / B 破線 `#b91c1c`）と組み合わせる。
   - **霧秘匿注意**: `visibility === "Unexplored"` のタイルには地形・特徴色・ティント・`data-feature`・`data-owner` 等を一切描かず、従来どおり暗い霧 `#44403c` だけを描く（1 歩外の敵マーカー重ねのみ維持）。
3. **凡例の色見本スウォッチ（`renderLegendHtml` & `index.html` CSS）**:
   - `LegendEntry` に任意の `swatchColor?: string` / `swatchBorder?: string` 等を持たせ、`renderLegendHtml()` が平地（黄緑）・森（緑）・丘（茶）・資源（金）・遺跡（紫/石）・海（水色）・山（灰）・霧（暗色）・勢力 A/B 枠の色見本スウォッチ `<span class="legend-swatch" ...>` を記号と一緒に描画する（`legendTest` の文字列検証と互換を維持）。

### 1-2. スマホ操作レイアウト改善（`index.html` / `M6a-02`）
1. `<main>` の HTML 構造を 5 つの直接の子 `<section>` に整理する（ID と中身はすべて維持）:
   1. `<section class="board-section" aria-labelledby="board-title">`（`#board`）
   2. `<section class="turn-section" aria-labelledby="turn-title">`（`#turn-title`, `#ruins-choice-panel`, `#end-turn`, 建設・徴兵・`#recruit-note`, 技術・追加研究, AI 操作等）
   3. `<section class="detail-section" aria-labelledby="tile-detail-title">`（`#tile-detail`）
   4. `<section class="economy-section" aria-labelledby="economy-title">`（`#economy-hud`）
   5. `<section class="legend-section" aria-labelledby="legend-title">`（`#legend`）
2. CSS Grid 配置:
   - デスクトップ（`> 900px`）: 2 カラム（左列 `grid-column: 1` に盤面・詳細・状況・凡例、右列 `grid-column: 2; grid-row: 1 / span 4;` に手番操作パネル）を維持。
   - スマホ（`@media (max-width: 900px)`）: 1 カラム化し、`grid-row: auto;` として **盤面（`#board`）のすぐ直下に手番操作パネル（`#turn-title`, `#ruins-choice-panel`, `#end-turn`, 建設・徴兵など）が並ぶ**ようにする。
   - `.legend-swatch` の CSS（サイズ・角丸・枠線・`aria-hidden="true"`）を定義する。
   - ヘッダー見出しを M6a 表記へ更新し、重複 ID を出さない。

### 1-3. タップ時の左上スクロール戻り解消（`src/web/main.ts` / `M6a-03`）
1. `render()` の `boardEl.innerHTML = renderBoardSvg(buildBoardView(app))` 前後で `const prevScrollLeft = boardEl.scrollLeft; const prevScrollTop = boardEl.scrollTop;` を記録し、差し替え直後に `boardEl.scrollLeft = prevScrollLeft; boardEl.scrollTop = prevScrollTop;` で必ず復元する。
2. `boardEl.addEventListener("click", ...)`:
   - `setApp(clickOrActivateTile(app, tile), false)` を呼び、タップ／クリック時の `focusAndRevealTile(app.cursorTile)`（`scrollIntoView` を含む）を抑止する。
   - これにより、`390×844` 等で `#board` をスクロールさせた状態で遠くのマスをタップしても、左上の `#0` 方向や画面上部へスクロールが戻らない。
3. **キーボード・非ポインタ追従は維持**:
   - `handleKeyDown` 経由の矢印/WASD/QEZC/Enter/Space と、`pointerGuard.active === false` な `focusin`（Tab 移動）では従来どおり `focusAndRevealTile` を維持する（`web-focus.test.ts` の全テストがそのままパスすること）。

### 1-4. 徴兵満杯時のボタン表記・案内改善（`src/web/messages.ts` / `index.html` / `src/web/main.ts` / `M6a-04`）
1. `src/web/messages.ts`:
   - `formatRecruitButtonLabel(cost, candidates, misfireReady)`:
     - `candidates.length >= 2` → `徴兵(${cost})・候補${candidates.length}マス`
     - `misfireReady === true` → **`徴兵(${cost})・満杯(不発還元)`**
     - それ以外 → `徴兵(${cost})`
   - 新設 `formatRecruitMisfireNote(misfireReady: boolean, treasuryBonus: number, scienceBonus: number): string`:
     - `misfireReady` が `true` なら `"配置先が満杯です（押すと費用0・行動枠1で資金+" + treasuryBonus + "・科学+" + scienceBonus + "の不発還元を得ます）"`、そうでなければ `""`。
2. `index.html` & `src/web/main.ts`:
   - `#recruit` ボタンの近くに `<p id="recruit-note" class="note" role="status" aria-live="polite" hidden></p>` を追加する。
   - `render()` で `actions.recruitMisfireReady` に応じて `#recruit` の `title` 属性と `#recruit-note` の `hidden` / `textContent` を同期する（`rawStateBanTest` を破らないため `app.game.config.recruitMisfireTreasuryBonus` / `recruitMisfireScienceBonus` の設定値だけを参照し、`game.treasury` 等の秘匿状態には触れないこと）。
3. `tests/unit/messages.test.ts` の `buttonLabelsTest` を新表記「`徴兵(8)・満杯(不発還元)`」へ更新し、`formatRecruitMisfireNote` テストも追加する。

### 1-5. 用語集（`docs/glossary.md`）と新規 TDD テスト（`tests/unit/web-m6a-ui.test.ts`）
1. `docs/glossary.md` 末尾に **`## UI・視認性改善（M6a）`** 節を追加し、地形・特徴ごとの色分けと領有表現の両立、スマホ幅の盤面直下操作パネル配置、タップ時のスクロール位置保持、徴兵満杯時の「満杯(不発還元)」表記と `M6b`（マップ縮尺分離）を記載する。
2. **`tests/unit/web-m6a-ui.test.ts`（TDD 先行作成）**:
   - 視界内における陸 5 特徴（平地/森/丘/資源/遺跡未・済）＋海・山の `fill` 色が互いに異なり、`Unexplored` では特徴色や `data-fill-kind` を一切出さないこと
   - 領有 A/B マスでも下地の特徴色を保持しつつ勢力ティント `<polygon fill-opacity=...>` と外周枠（A 実線 / B 破線）で両立すること、記憶（`Explored`）でも特徴ごとに色分けされ視界内とは別色になること、`<rect` が 0 件であること
   - 凡例 HTML に色見本スウォッチが含まれること
   - `index.html` の `<main>` で 5 セクションが直下に並び、`.board-section` 直後に `.turn-section`（`#turn-title`, `#end-turn`, `#recruit`, `#recruit-note`）があり、デスクトップ 2 カラム・900px 以下 1 カラムの CSS が存在すること、インライン SVG favicon と重複 ID なしを維持すること
   - `main.ts` で SVG 再描画前後の `boardEl.scrollLeft` / `boardEl.scrollTop` 保存復元と盤面クリック時 `setApp(..., false)` 呼び出しが行われていること
   - `formatRecruitButtonLabel`（`徴兵(8)・満杯(不発還元)`）と `formatRecruitMisfireNote` の動作、およびコントローラ連携（移動済み満杯状態で `recruitMisfireReady === true` になる場面）
   - `docs/glossary.md` の M6a 節記載確認

---

## 2. 検証要件・報告
1. `shasum -a 256 formal/*.qnt formal/witnesses/*.qnt`（全 20 本完全一致）
2. `git diff --name-only v0.5-m5c-approved..HEAD` で `formal/`・`src/core/`・`tests/mbt/` 無変更を確認
3. `npm run typecheck`
4. `npx vitest run tests/unit/web-*.test.ts tests/unit/messages.test.ts` および `npm test`（全体パス）
5. `npm run build`
6. **実ヘッドレス Chrome 検証（3 ビューポート: `1440×1000`, `1280×720`, `390×844` タッチ）**:
   - 今回起動した一時ポート Vite と専用プロファイル Chrome を使用し、既存のポート 5173 Vite には触れない。
   - **スマホ配置（`390×844`）**: `#board` の下端直後に `#turn-title`（`#end-turn`, `#recruit`）が配置され、間に詳細・経済・凡例が挟まらないこと（直下距離を実測）。デスクトップ `1440×1000` では右列上部に `#turn-title` が並ぶこと。
   - **スクロール保持＆1 タップ（`390×844` タッチ）**: `#board` を `scrollLeft > 0`（および縦スクロールあり）の状態にして右側マスをタッチしたとき、`boardEl.scrollLeft` / `boardEl.scrollTop` および `window.scrollY` が 0 に巻き戻らず、かつ 1 タップ選択→1 タップ移動が成立すること。
   - **地形色分け＆領有＆満杯表記（7×7 霧 ON）**: 平地（黄緑）・森（緑）・丘（茶）・資源（金）・遺跡（紫/石）・海（水色）・山（灰）が視認でき、領有マスにティント＋枠が重なり、満杯徴兵時のボタン文言「`徴兵(8)・満杯(不発還元)`」と `#recruit-note` が表示され、押下で還元イベントが出ること。
   - **品質 0/0**: 全 3 ビューポートで SVG `getBBox()` 重なり 0・はみ出し 0・404 / `console.error` / `pageerror` 0、インライン SVG favicon 維持。検証後 Chrome / Vite / 一時ファイルを完全削除。
7. `tests/regressions/itf/` が `.gitkeep` のみ確認。
8. `docs/handoffs/tasks/M6a-T01-report.md` を作成し、日本語（バッククォート禁止・追加/更新テスト名一覧記載）でコミットする。
