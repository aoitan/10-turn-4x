# M6b 実装・検証計画：マップ縮尺・全体フィット／ズーム（M6b-ZOOM）

- **基準ベースライン**: `v0.6-m6a-approved`（`f6e3e8a`）
- **仕様根拠**: [`docs/decisions/decision-log.md`](decisions/decision-log.md) §14（`M6b-01`〜`M6b-05`）、[`docs/decisions/open-questions.md`](decisions/open-questions.md)（`M6b-ZOOM`）

---

## 1. M6b スコープ境界

### M6b に含めるもの
1. **縮尺状態・段階遷移（`M6b-01`）**:
   - `src/web/controller.ts` に `BOARD_ZOOM_PERCENTS = [50, 75, 100, 125, 150]`、`BoardZoom = "fit" | BoardZoomPercent`、`DEFAULT_BOARD_ZOOM = 100`、`setBoardZoom`、`canStepBoardZoom`、`stepBoardZoom` を追加。
   - `AppState.boardZoom` を保持し、盤面切替・やり直し・霧/海トグルでも維持する。
2. **SVG 表示幅・可読性・既存テスト両立（`M6b-02`）**:
   - `src/web/board.ts` に `BoardView.zoom`、`computeBoardBaseWidth`、`computeBoardDisplayWidth`、`computeEffectiveFitPercent` を追加。
   - 既定 `100%` は `style="min-width:${displayWidth}px"`・`data-zoom="100"`（`minWidthTest` 維持）、`"fit"` は `style="width:100%;min-width:0"`・`data-zoom="fit"`、他倍率は `style="width:${displayWidth}px;min-width:${displayWidth}px"`・`data-zoom="${zoom}"`。
   - `index.html` の `--board-svg-width` 連動で全4盤面が厳密単調増加（`50 < 75 < 100 < 125 < 150`）および `"fit"` 横スクロール 0 を満たす。
3. **ズーム中心維持・フォーカス順序・操作 UI（`M6b-03`）**:
   - `src/web/focus.ts` に `computeScrollForZoom`、および `FocusTargetId` / `FOCUS_ORDER` / `pickFocusFallback` への `zoom-fit` / `zoom-out` / `zoom-reset` / `zoom-in` 統合を追加。
   - `src/web/messages.ts` に `formatBoardZoomStatus(zoom, effectivePercent)` を追加。
   - `index.html` の `.board-section` 上部 `<div class="board-header">` に縮尺操作グループ `#zoom-fit` / `#zoom-out` / `#zoom-reset` / `#zoom-in` / `#zoom-status` を追加（`<main>` 直下 5 セクション構成と `<h1>` の `M6a` 表記を維持しつつ `M6b マップ縮尺` を追記）。
   - `src/web/main.ts` でカメラ操作（AI 手番・読み取り専用・遺跡選択・決着後も可）、中心維持スクロール、リサイズ時実効 `%` 同期、端無効化時のフォーカス退避、M6a-03 `scrollPreserveTest`・`tapNoRevealTest` 互換を維持。
4. **TDD 検証・実 Chrome 3 ビューポート・Codex 独立監査（`M6b-A01`）**:
   - `tests/unit/web-m6b-zoom.test.ts` 先行 Red → 実装 → `docs/glossary.md` M6b 節追記 → 実ヘッドレス Chrome 3 ビューポート（`390×844` タッチ / `768×1024` / `1440×900`）検証 → Codex Pass 1 (Sol) + Pass 2 (Luna) → 必要時修正 → `APPROVE`。

### M6b に含めないもの（対象外）
- ピンチジェスチャー／ドラッグパン、本番イラストアート、BGM/SE
- `formal/` 全 20 本の `.qnt`、`src/core/`、`tests/mbt/` の変更
- `src/web/` 6 ファイル構成の変更（新規 `.ts` ファイル追加禁止）

---

## 2. タスク構成
- **Step 1**: `m6b` ブランチ作成、Step 0 文書化（`decision-log.md` §14・`open-questions.md`・本計画書）
- **Step 2 (`M6b-T01` / Claude Sonnet)**: TDD 実装・`docs/glossary.md` 更新・単体テスト・直接検証
- **Step 3 (`M6b-A01` / Codex Sol + Luna)**: 独立品質監査（実 Chrome 3 ビューポート＋隔離コピー不変条件）→ 必要時是正 → `APPROVE`
- **Step 4**: 最終直接検証・一時 Vite HTTP 200 確認・`origin/m6b` プッシュ・完了報告
