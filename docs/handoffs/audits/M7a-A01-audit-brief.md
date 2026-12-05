# M7a-A01 独立品質監査ブリーフ

## 対象と基準

- **作業ブランチ**: `m7a`
- **比較基準タグ**: `v0.6-m6b-approved`（`45d74d8`）
- **参照仕様・報告**:
  - `docs/decisions/decision-log.md` §15（`M7a-01`〜`M7a-06`）
  - `docs/m7a-mc-balance-sim-plan.md`
  - `docs/glossary.md`（M7a 節）
  - `docs/handoffs/tasks/M7a-T01-mc-balance-sim.md`
  - `docs/handoffs/tasks/M7a-T01-report.md`
  - `docs/reports/M7a-balance-sweep.md`

---

## 厳守手順（両パス共通・最初の 1 コマンド目から隔離）

1. **初回コマンドから** 隔離コピー（`git archive HEAD` で一時ディレクトリへ展開）内でのみ typecheck / vitest / build / `sim:balance` を実行すること。
2. Vite / Vitest が元リポジトリの `node_modules/.vite` を書き換えないよう、隔離コピー内の `vite.config.ts` / `vitest.config.ts` の `cacheDir` を隔離コピー内パスに設定し、`--configLoader runner` を使うこと。
3. 監査の開始前・終了後に元リポジトリ `node_modules/.vite` の存在・`stat`（inode / mtime / size）を記録し、差分ゼロを証明すること。
4. 既存のバックグラウンド Vite（PID `73394` / port `5173`）には絶対に触れない。
5. 終了時に作成した一時ディレクトリをすべて削除し、OS `TMPDIR` の `SANY*` 件数差分が `+0` であることを確認する。
6. 各パスは **指定された監査報告書 1 ファイルのみ** を新規作成し、他の作業ツリーファイルは一切変更しない。

---

## Pass 1（Codex Sol: `gpt-6.2-sol`）監査項目

**出力先**: `docs/handoffs/audits/M7a-A01-sol-report.md`

隔離コピー内で実装検査・テスト・CLI 実実行を行い、以下を厳格に検証する：

1. **MCTS アルゴリズム健全性（`src/sim/mcts.ts` / `src/sim/actions.ts`）**：
   - `valueForA` の一貫性（複数コマンド手番で同一勢力の手が続いても符号反転しない、相手番 `"B"` は `1 - meanForA` で最大化していること）。
   - 満杯徴兵（`getAvailableRecruitTiles(state).length === 0`）で `{ kind: "Recruit" }`（`targetTile` 省略）が正しく列挙され、`InvalidRecruitTile` にならず不発還元まで探索できること。
   - `RuinsRewardChoice` フェーズ中の合法手列挙とロールアウト／バックプロパゲーションの整合性。
   - 乱数が Mulberry32（`nextRngUint32`）のみで完全決定論、`Math.random()` ゼロ。
   - 終局スコアの勝 > 分 > 敗 の厳密順位と、最大ステップ打ち切り時の極端局面（320 手強制終了等を含む）の停止性・無例外性。
2. **観測のみポリシーの非チート・情報非干渉（`src/sim/policies.ts`）**：
   - `noisy-heuristic` が `AiDecisionContext`（観測射影）のみを参照し、`EngineState` の秘匿値・霧外タイルに依存しないこと。
3. **情報前提（`infoRegime`）と `fogEnabled` の 3 箇所明記（`src/sim/report.ts` / `docs/reports/M7a-balance-sweep.md`）**：
   - レポートの ①冒頭前提ブロック、②全比較テーブル（見出し・各行）、③全抽出リプレイの 3 箇所すべてに `全情報 MCTS（霧無視・EngineState 直接探索）` / `観測のみ（霧あり遵守・非チート）` と `fogEnabled` が欠落なく書かれていること。
4. **CLI 実実行・リプレイ完全一致・レポート整合**：
   - 隔離コピー内で `npm run sim:balance -- --group resource --mcts-games 2 --noisy-games 4 --iterations 25`（または `--variant baseline`）を実行して exit 0 を確認する。
   - `docs/reports/M7a-balance-sweep.md` に掲載された再現コマンド（またはリプレイ例）を隔離環境で実際に再生し、`winner`・`victoryReason`・`turns`・`vpA`/`vpB` およびレポート上の主要数値と食い違い・虚偽がないことを照合する。
5. **隔離検証**：隔離コピー内で `npm run typecheck`、`npx --no-install vitest run tests/unit/sim-m7a.test.ts --configLoader runner`、`npm run build -- --configLoader runner` がすべて exit 0。

---

## Pass 2（Codex Luna: `gpt-6-luna`）監査項目

**出力先**: `docs/handoffs/audits/M7a-A01-luna-report.md`

Pass 1 のレポートを一切見ずに独立して以下を検証する（最初のコマンドから隔離コピー＋元 `node_modules/.vite` 前後 `stat` 記録）：

1. **禁止領域・不変条件**：
   - `git diff --name-only v0.6-m6b-approved..HEAD` に `formal/`・`src/core/`・`src/web/`・`index.html`・`tests/mbt/` の差分が **0 件** であること。
   - `formal/*.qnt` と `formal/witnesses/*.qnt`（計 20 本）の SHA-256 が基準タグ `v0.6-m6b-approved` と一致すること。
   - `src/web/` は既存 6 ファイルのみで、`tests/regressions/itf/` は `.gitkeep` のみであること。
2. **境界・純粋性・スコープ外検証**：
   - `src/sim/` に `src/web/` の import、`Math.random`、`Date.now` / `new Date`、DOM API がゼロであること。
   - `src/sim/cli.ts` 以外の `src/sim/*.ts`（6 本）が `node:fs` / `node:path` / `process` などの Node IO に依存しない純粋 TS であること。
   - Node 24 ネイティブ TS 実行（`node src/sim/cli.ts`）に支障のある `enum` や parameter property が使われていないこと。
   - M7a-06 スコープ外（Web UI への MCTS 搭載・`DEFAULT_RULE_CONFIG` の本番数値変更・強化学習・IS-MCTS）の混入がないこと。
   - `docs/glossary.md` M7a 節と決定ログ §15・計画書の用語整合、`core-purity.test.ts`・`web-boundary.test.ts` を含む全ユニットテスト（`npx --no-install vitest run tests/unit --configLoader runner`）・`npm run typecheck`・`npm run build -- --configLoader runner` がすべて exit 0 であること。
3. **隔離検証・後片付け**：
   - 監査前後で元リポジトリ `node_modules/.vite` の `stat` が一致すること。
   - OS `TMPDIR` の `SANY*` 差分 `+0`、一時ディレクトリ残存 `0`。
