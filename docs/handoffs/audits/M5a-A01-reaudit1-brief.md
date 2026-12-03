# 統合再監査指示書：M5a-A01（Round 1 修正確認・最終判定）

- **対象プロジェクト**: `/Users/aoitan/workspace/100apps/10-turn-4x`
- **監査対象**: `M5a-T04-fix1` 完了状態（最新コミット `bc67c53`）
- **参照資料**:
  - [`docs/handoffs/audits/M5a-A01-audit-brief.md`](./M5a-A01-audit-brief.md)
  - [`docs/handoffs/audits/M5a-A01-sol-report.md`](./M5a-A01-sol-report.md)（Pass 1: `S01`〜`S04`）
  - [`docs/handoffs/audits/M5a-A01-luna-report.md`](./M5a-A01-luna-report.md)（Pass 2: `Q01`）
  - [`docs/handoffs/tasks/M5a-T04-fix1-report.md`](../tasks/M5a-T04-fix1-report.md)
  - [`docs/decisions/decision-log.md`](../../decisions/decision-log.md)（§10 `M5a-01`〜`M5a-06`）・[`docs/glossary.md`](../../glossary.md)
- **出力**: `docs/handoffs/audits/M5a-A01-audit-report.md`（Pass 1・Pass 2 と Round 1 修正の再検証を統合し、`APPROVE` または `REQUEST_CHANGES` を確定する）

---

## 0. 再監査の厳守ルール
1. **隔離コピーでの実測**: リポジトリ外に `git archive HEAD` で隔離コピーを作成して検証し、完了後は一時ディレクトリと今回起動した背景プロセス（Chrome / Vite / Java 等）を削除すること（監査前から動いている既存プロセスには触れない）。
2. **元リポジトリ無変更**: `docs/handoffs/audits/M5a-A01-audit-report.md` 以外のファイル変更・未追跡ファイルを残さず、`tests/regressions/itf/` を `.gitkeep` のみに保つ。
3. **18 本 `.qnt` 不変確認**: `formal/` 配下全 18 本の SHA-256 が従来どおり一致すること。

---

## 1. 統合再監査の確認項目

### A. 指摘解消（`S01`〜`S04`・`Q01`）の実証
1. **`S01`（視界外敵ユニットの `newlyRecruited` 秘匿）**:
   - `src/core/observation.ts` で視界外（`Unexplored` / `Explored`）敵ユニットの `newlyRecruited` が `null` になること、および位置・HP 同一で `newlyRecruited` を反転しても観測 JSON が一致すること。
   - 実 Chrome の未探索 1 歩外敵新兵で「新・行動済」SVG 表示・タイル詳細「今ターン徴兵」が一切出ないこと（`God` / `Visible` / 決着後は表示されること）。
   - `tests/mbt/f6-state-projection.ts` が視界外の非 `null` を拒否すること。
2. **`S02`（390×844 タッチ入力の初回タップ解消）**:
   - `src/web/focus.ts`（`TOUCH_RELEASE_FALLBACK_MS`・`pointerType`）および `src/web/main.ts`（`mousedown` の `pointerDown` 抑止）の実装・単体テスト確認。
   - **実 Chrome（390×844・タッチ有効化）** で初期カーソル `#5` から、非カーソルマス `#10` を 1 回タップして A1 を選択し、続く 1 回タップで `#11` へ移動できること（盤外リリース・キーボード Tab/Enter 操作も引き続き正常）。
3. **`S03`（視界外との戦闘ログの補正マスク）**:
   - `projectEventForViewer` / `projectEventsForPlayer` / `LogEntry.textByViewer` が霧 ON・進行中・視界外マスの補正値（森・防衛施設・丘）を 0 にマスクし、進行中の A/B ログ文言に「防衛施設-」「森-」「丘+」が出ないこと。
   - 実 Chrome で未探索平地 vs 未探索森+防衛施設への射撃を行い、進行中 A 視点のログで施設・地形名が露出せず、決着後または `God` で完全文言が出ること。
   - `decision-log.md` §10 `M5a-05`・`glossary.md` と一致すること。
4. **`S04`（決着後の過去秘匿ログ全公開）**:
   - `visibleLog` が `status === "Finished" || viewer === "God"` で過去ログ全件（完全文言）を返すこと。実 Chrome で科学勝利後に B が過去に建てた施設ログが A 視点から読めること。
5. **`Q01`（未探索隣接マスへの移動拒否シグナルの明文化）**:
   - `decision-log.md` §10 `M5a-05` と `glossary.md` に仕様受容（`ImpassableTerrain` の非詳細表示・非手番非公開維持）が明記されていること。

### B. 回帰確認・3 ビューポート・全コマンド再実行
1. 実 Chrome 3 ビューポート（`1440×1000`, `1280×720`, `390×844`）で SVG `getBBox()` 重なり 0・ヘクス外はみ出し 0・404 / `console.error` / `pageerror` 0、インライン SVG favicon 維持。
2. `P2-UI-LAYOUT`・`M5b`・本番素材・BGM/SE が混入していないこと。
3. 隔離コピー上で全コマンド終了コード 0:
   - `npm run typecheck`
   - `npm run quint:check`
   - `npm test`
   - `npm run mbt:fresh`
   - `npm run mbt:f4:fresh`
   - `npm run mbt:f5:fresh`
   - `npm run mbt:f6:fresh`
   - `npm run build`
   - `tests/regressions/itf/` が `.gitkeep` のみ。
