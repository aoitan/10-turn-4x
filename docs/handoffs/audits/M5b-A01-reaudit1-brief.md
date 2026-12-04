# 統合再監査指示書：M5b-A01（Round 1 修正確認・最終判定）

- **対象プロジェクト**: `/Users/aoitan/workspace/100apps/10-turn-4x`
- **監査対象**: `M5b-T02-fix1` 完了状態（最新コミット `0f0f4c1`）
- **参照資料**:
  - [`docs/handoffs/audits/M5b-A01-audit-brief.md`](./M5b-A01-audit-brief.md)
  - [`docs/handoffs/audits/M5b-A01-sol-report.md`](./M5b-A01-sol-report.md)（Pass 1: `S01`・`S02`）
  - [`docs/handoffs/audits/M5b-A01-luna-report.md`](./M5b-A01-luna-report.md)（Pass 2: 指摘 0 件）
  - [`docs/handoffs/tasks/M5b-T02-fix1-report.md`](../tasks/M5b-T02-fix1-report.md)
  - [`docs/decisions/decision-log.md`](../../decisions/decision-log.md)（§11 `M5b-01`〜`M5b-06`）・[`docs/glossary.md`](../../glossary.md)
- **出力**: `docs/handoffs/audits/M5b-A01-audit-report.md`（Pass 1・Pass 2 と Round 1 修正の再検証を統合し、`APPROVE` または `REQUEST_CHANGES` を確定する）

---

## 0. 再監査の厳守ルール
1. **隔離コピーでの一次実測**: リポジトリ外へ `git archive HEAD` で隔離コピーを作成し、完了後は一時ディレクトリと今回起動した背景プロセス（Chrome / Vite / Java 等）を完全削除すること（作業前から稼働している開発 Vite には触れない）。
2. **元リポジトリ無変更**: `docs/handoffs/audits/M5b-A01-audit-report.md` 以外の追跡・未追跡ファイルを残さず、`tests/regressions/itf/` を `.gitkeep` のみに保つ。
3. **18 本 `.qnt` 不変**: `formal/` 配下全 18 本の SHA-256 が従来値と一致し、OS `TMPDIR` の `SANY*` が新規リークしていないこと。

---

## 1. 統合再監査の確認項目

### A. 指摘解消（`S01`・`S02`）の実証
1. **`S01`（Major: 再暗転した海マスの「〜」と「記憶」の SVG ラベル重なり解消）**:
   - `src/web/board.ts` の配置（`〜` `cy - 19` / 18px、`記憶` `cy - 1`、`航路 通:n` `cy + 17`）を確認。
   - **実ヘッドレス Chrome 3 ビューポート（`1440×1000`, `1280×720`, `390×844`）** にて、Pass 1 と同じ再現条件（4×5、霧 ON、手番視点、バランス、自動進行 ON の `ai-vs-ai` 決着全フレーム＝ターン 6〜7 の再暗転海 `#4` 含む）および `海 Explored × 航路あり/なし × 部隊あり/なし × 歩マーク`・`Mountain Explored` の合成場面を含め、**SVG `getBBox()` 重なり 0・ヘクス外はみ出し 0** を直接確認する。
2. **`S02`（Minor: 既知マスの `ImpassableTerrain` が `blockedUnexploredTiles` に入らないよう修正）**:
   - `src/core/ai-runner.ts` の `stepAiPlayer` が、試行直前のコンテキスト観測で対象タイルが `Unexplored` の場合のみ記憶＋再試行し、`Visible` / `Explored` の山や未解禁海への不正候補は `blockedUnexploredTiles` に積まず即座に `fallback: true` で手番を終えることを隔離コピー上で独立検証する（従来の `Unexplored` リトライ＋`Navigation` クリア維持も同時確認）。

### B. 既存回帰・非漏洩・全コマンド再実行
1. 3 ビューポートとも 404 / `console.error` / `pageerror` 0、インライン SVG favicon 維持、390×844 タッチ 1 タップ選択/移動維持、`human-vs-ai` 霧 ON 中の秘匿・AI 思考理由非公開維持、タイマー二重予約なし、決着時全公開を確認する。
2. `formal/` 18 本、`src/core/observation.ts` の `PlayerObservation` 契約、`P2-UI-LAYOUT`、学習 AI・本番素材・BGM/SE が無改変・未混入であること。
3. 隔離コピー上で全 8 コマンド終了コード 0:
   - `npm run typecheck`
   - `npm run quint:check`
   - `npm test`
   - `npm run mbt:fresh`
   - `npm run mbt:f4:fresh`
   - `npm run mbt:f5:fresh`
   - `npm run mbt:f6:fresh`
   - `npm run build`
   - `tests/regressions/itf/` が `.gitkeep` のみ。
