# タスク指示書：M4a-T04-fix2b（S01・S04 UI/フォーカス/スクロール修正 ＋ fakeJavaDir() レース解消）

- 対象フェーズ: M4a 独立監査対応（Reaudit 1 残件 fix2b）
- 担当モデル: Claude Code（Sonnet 5.5）
- 対象ファイル:
  - `src/web/focus.ts`
  - `src/web/main.ts`
  - `tests/unit/web-focus.test.ts`
  - `tests/unit/formal-jvm-tmpdir.test.ts`
  - （必要に応じ `index.html`）

## 0. 厳守事項

1. **`formal/` 配下、`scripts/` 配下、`src/core/` 配下、M1〜M3 の 12 本の `.qnt`、および `docs/handoffs/reports/m4a-verification.md` は変更禁止**。
2. TDD（失敗テスト先行 → 最小実装 → リファクタ）を徹底すること。
3. 日本語コミット規約を厳守し、**コミットメッセージにはバッククォートを含めず**、追加・更新テスト一覧を記載すること。
4. 既存の DOM ID（19 項目＋`#tile-detail`）および既存のクリック・キーボード操作仕様を壊さないこと。

---

## 1. 修正内容

### 1.1 `M4a-A01-S01 (a)`：盤面外 `pointerup` 後の Tab 同期停止修正

- **原因**: `src/web/main.ts` (L164–176) で `boardEl` の `pointerdown` 時に `pointerDriven = true` を設定しているが、`boardEl` 上の `click` / `pointercancel` でしか解除されない。そのため盤面内で左ボタンを押したまま盤面外へ移して離し（盤面外 `pointerup`・`click` なし）、続けて `Esc` → `Tab` すると `pointerDriven` が `true` のまま残り、以後の `focusin` 同期（`cursorTileForFocusIn`）がすべて抑止されてしまう。
- **要求仕様**:
  1. `window` に `pointerup`（`queueMicrotask(() => { ... })` により `click` イベント完了直後に解除して、通常クリック中の `pointerdown -> focusin -> pointerup -> click` の `focusin` 抑制は壊さないこと）、`pointercancel`、`blur` の各リスナーを追加し、`pointerDriven` を解除すること。
  2. さらに `document` の `keydown`（または `handleKeyDown` 入口）でも即座に `pointerDriven` を解除し、ポインター操作からキーボード操作（`Tab` / `Esc` 等）への切替時に絶対にフラグが残留しないようにすること。
  3. 上記ポインターガードの状態遷移を純粋ロジック（例: `PointerFocusGuard` または純粋状態関数）として `src/web/focus.ts` へ切り出し、以下のケースを `tests/unit/web-focus.test.ts` に TDD 追加すること：
     - 通常クリック（`pointerdown` → `focusin` 抑止確認 → `pointerup` → マイクロタスク後に解除 → `click`）
     - 盤面外離脱（`pointerdown` → 盤面外 `pointerup` → マイクロタスク経過 → `Esc` → `Tab` の `focusin` で即同期されること）
     - `pointercancel` / `window blur` / `keydown` のそれぞれで解除されること

### 1.2 `M4a-A01-S01 (b)` & `M4a-A01-S04`：フォーカス先・カーソルマスの可視領域スクロール追従

- **原因**:
  1. 7×7 盤面の拡張に伴い `#board` がスクロールコンテナとなったが、`main.ts` が `focus({ preventScroll: true })` のみを呼んでスクロール位置を補正しないため、矢印移動やフォーカス復帰で表示範囲外のマスに移動しても `#board.scrollLeft` / `scrollTop` が追従せず操作先が見えない（`S01`）。
  2. `runButtonAction` で `#deselect` や `#end-turn` 実行後に元ボタンが `disabled` になりカーソルタイルへフォールバックした際も、`1280×720` や `390×844` でフォーカス先タイルがウィンドウ／`#board` の可視領域外（画面上下・左右外）に隠れたままになる（`S04`）。
- **要求仕様**:
  1. `src/web/focus.ts` に、コンテナ（可視矩形＋現在スクロール量）と対象要素矩形から `#board` の最小限のスクロール補正量（左右・上下にはみ出た場合のみ移動し、すでに完全に可視なら `0`）を計算する純粋関数（例: `computeScrollToReveal` / `revealInContainer` 等）を実装し、`tests/unit/web-focus.test.ts` で TDD 単体テスト（左側・右側・上側・下側・すでに可視範囲内の 5 ケース等）を作成すること。
  2. `src/web/main.ts` に共通関数 `focusAndRevealTile(tileId)` と `focusAndRevealButton(button)` を用意すること：
     - `focusAndRevealTile(tileId)`: 対象タイル要素 `boardEl.querySelector<SVGElement>('[data-tile-id="..."]')` に対し `focus({ preventScroll: true })` を呼んだ上で、① `#board` コンテナ内の `scrollLeft` / `scrollTop` を対象タイルが可視範囲に収まるよう調整し、② さらに `el.scrollIntoView?.({ block: "nearest", inline: "nearest" })` でブラウザビューポート内にも見えるようにすること。
     - `focusAndRevealButton(button)`: `button.focus({ preventScroll: true })`＋`button.scrollIntoView?.({ block: "nearest", inline: "nearest" })` を行うこと。
  3. 以下の 4 箇所すべてでこれらを適用すること（`Esc` による意図的 `blur()` の仕様は維持）：
     - `handleKeyDown`: 矢印 / WASD 移動や `Enter` / `Space` 後のカーソルタイルフォーカス（`focusAndRevealTile`）
     - `runButtonAction`: ボタン無効化後のフォールバック先（`tile` なら `focusAndRevealTile`、ボタンなら `focusAndRevealButton`）
     - `focusin`: `Tab` 等でタイルへフォーカスが入った再描画後の復元（`focusAndRevealTile`）
     - `setApp`: `restoreFocus && focusedTile` による盤面フォーカス復元（`focusAndRevealTile`）

### 1.3 `tests/unit/formal-jvm-tmpdir.test.ts` の `fakeJavaDir()` 孤児プロセスレース解消

- **原因**: `tests/unit/formal-jvm-tmpdir.test.ts` L18–28 のテスト用偽 `java` スクリプトが READY 行（`The Apalache server is running on port 8822...`）を出力した後に `sleep 60 &` と `trap` を設置しているため、READY 検知直後に届いた `SIGTERM` が `trap` 設置前に到達すると bash だけが終了し、孤児になった `sleep 60` が stdout パイプを保持し続けて `close` が約 60 秒間ブロックする。
- **要求仕様**:
  - `tests/unit/formal-jvm-tmpdir.test.ts` L18–28 の `fakeJavaDir()` 内のスクリプトのみを修正し：
    1. READY 行出力**より前**に `trap 'exit 143' TERM` を配置する。
    2. バックグラウンドの `sleep 60 &` ＋ `wait` を廃止し、末尾を `exec sleep 60 >/dev/null 2>&1` に置き換える（`bash` プロセス自体が stdout を閉じて `sleep` へ `exec` 置換するため、子プロセス孤児化・パイプ保持レースが構造的に消滅し、テストの SIGTERM 期待条件 `stopped.code === 143 || stopped.signal === "SIGTERM"` もそのまま満たす）。
  - 注意：`15_000` タイムアウト設定自体はそのまま残して問題ない。
  - 修正後、`for i in 1 2 3 4 5; do npx vitest run tests/unit/formal-jvm-tmpdir.test.ts || exit 1; done` で 5 回連続高速パスすることを確認すること。

---

## 2. 完了チェックリストとレポート提出

1. 変更対象が指示通りであり、`formal/`・`scripts/`・`src/core/`・M1〜M3 の `.qnt`・`docs/handoffs/reports/m4a-verification.md` に変更がないこと。
2. `for i in 1 2 3 4 5; do npx vitest run tests/unit/formal-jvm-tmpdir.test.ts || exit 1; done`（5 回連続 PASS・実行時間記録）
3. `npm run typecheck`（exit 0）
4. `npm test`（全件 PASS・ファイル数とテスト件数記録）
5. `npm run build`（exit 0）
6. `ls -la tests/regressions/itf/`（`.gitkeep` のみ）
7. `docs/handoffs/tasks/M4a-T04-fix2b-report.md` を作成し、日本語コミットメッセージ（バッククォートなし・追加/更新テスト一覧付き）で `git commit` すること。
