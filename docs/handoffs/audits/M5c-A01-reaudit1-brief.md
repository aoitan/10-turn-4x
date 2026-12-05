# 独立品質監査 統合再監査指示書：M5c-A01 Round 1（GPT-6.2 Sol）

- **対象プロジェクト**: `/Users/aoitan/workspace/100apps/10-turn-4x`
- **監査対象**: M5c-fix1 完了状態（最新コミット `cb9aca3`）
- **正本仕様**:
  - [`docs/decisions/decision-log.md`](../../decisions/decision-log.md) §11 `M5b-04`・§12 `M5c-01`〜`M5c-06`（`M5c-T04-web-ui.md` §1-2 より `M5c-06` を優先）
  - [`docs/glossary.md`](../../glossary.md)（M5b・M5c 節）
- **参照資料**:
  - [`docs/handoffs/audits/M5c-A01-audit-brief.md`](./M5c-A01-audit-brief.md)
  - [`docs/handoffs/audits/M5c-A01-sol-report.md`](./M5c-A01-sol-report.md)（`SOL-01`, `SOL-02`, `SOL-03`）
  - [`docs/handoffs/audits/M5c-A01-luna-report.md`](./M5c-A01-luna-report.md)（`LUNA-01`）
  - [`docs/handoffs/tasks/M5c-fix1-report.md`](../tasks/M5c-fix1-report.md)
- **出力**: `docs/handoffs/audits/M5c-A01-audit-report.md`（Pass 1 Sol と Pass 2 Luna を統合し、`APPROVE` または `REQUEST_CHANGES` と残件数 `Blocker / Major / Minor / Question` を確定する）

---

## 0. 独立品質監査の厳守ルール
1. **隔離環境での一次実測**: `git archive HEAD` でリポジトリ外の隔離一時ディレクトリを作成し、`node_modules` と `.tools` を参照リンクしたうえで **Vite / Vitest のキャッシュ（`cacheDir` 等）も必ず隔離先へ設定** して実行すること（元リポジトリの `node_modules/.vite` や作業前から稼働中の既存 Vite プロセスには絶対に触れない）。
2. **後片付けと無変更保証**: 完了後は隔離ディレクトリと今回自分で起動した Chrome・Vite・Java プロセスを削除し、元リポジトリには `docs/handoffs/audits/M5c-A01-audit-report.md` のみを残すこと（`tests/regressions/itf/` は `.gitkeep` のみ、OS `TMPDIR` の `SANY*` 件数増加 0）。
3. **既存 18 本 `.qnt` 不変**: M1〜M5a の 18 本の SHA-256 が `docs/handoffs/reports/m5a-verification.md` と完全一致すること。

---

## 1. Round 1 是正確認項目（Pass 1 + Pass 2 全指摘の統合確認）

1. **`Minor SOL-02` / `LUNA-01` 解消確認（`src/core/ai.ts`）**:
   - `scoreRuinsRewardOption` が `Object.hasOwn(w.tags, tag)` により評価重み表の自前プロパティのみ参照し、`toString`・`constructor`・`__proto__`・`valueOf`・`hasOwnProperty` の未知タグをすべて `+0` 扱い（有限スコア・候補順位不変）にするか、隔離コピー上で直接関数呼び出し＋`aiScoreRuinsOptionPrototypeTagsTest` で実測確認する。
   - `src/core/ai.ts` の `EngineState` / `MapGraph` 非依存・純粋性に回帰がないか再確認する。
2. **`Major SOL-01` 解消確認（人間固定視点と明示視点例外の整合）**:
   - 正本仕様（`decision-log.md` §12 `M5c-06`・`glossary.md` M5c 節）が `M5b-04` と整合して定義され、AI が実際に `RuinsRewardChoice` 待機中の `human-vs-ai`（霧 ON）状態において：
     - 既定 `#view-mode === "active"` および明示 A 視点では `#ruins-choice-panel`・候補・`RuinsRewardOffered` / `RuinsExplored` ログ・思考理由が完全秘匿（0 件）かつ操作不可であること。
     - 明示 `B視点` / `God` 視点の観戦例外ではログ閲覧可能だが、AI 手番中のため全視点で `#ruins-choice-panel` 非表示（`inRuinsChoice: false`・`pendingRuinsChoice: null`）かつ選択・手番終了・盤面操作不可であること。
     - AI 選択後の人間手番帰還時も A 視点へ直前の AI 思考理由や秘匿遺跡ログが漏れないこと。
   - 以上を `m5cAiPendingChoiceViewBoundaryTest` および隔離コピー上の確認で実測する。
3. **`Question SOL-03` 解消確認（`God` 視点の操作境界）**:
   - 人間手番中の `God` 視点は `isReadOnlyView` 規定どおり操作代行可（`m5cGodCanChooseTest`）、AI 手番中の `God` 視点は読み取り専用（`m5cAiPendingChoiceViewBoundaryTest`）として、正本仕様（`M5c-06`・`glossary.md`）・実装・テストが一致していることを確認する。
4. **修正後の回帰確認（隔離コピー・隔離キャッシュ）**:
   - `npm run typecheck`、`npm run formal:typecheck:f7`、`npm run formal:test:f7`、`npm run mbt:f7:fresh`、`npm test`、`npm run build` の全終了コード 0（および `src/core/ai.ts` 変更後の実ブラウザ回帰確認を隔離 Chrome で実施し SVG `getBBox` 0/0・404/console エラー 0 を確認する）。

---

## 2. 統合判定基準
- Pass 1（Sol）・Pass 2（Luna）の全指摘が解消され、新たな不具合が 0 件であれば **`APPROVE`**（`Blocker 0` / `Major 0` / `Minor 0` / `Question 0`）を確定する。
- 1 件でも残件・新規不具合があれば **`REQUEST_CHANGES`** を返し、再現手順と最小修正案を明記する。
