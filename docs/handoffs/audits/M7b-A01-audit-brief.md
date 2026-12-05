# M7b-A01 独立品質監査ブリーフ

## 対象と基準

- **作業ブランチ**: `m7b`
- **比較基準タグ**: `v0.7-m7a-approved`（`d149b1b`）
- **参照仕様・報告**:
  - `docs/decisions/decision-log.md` §16（`M7b-01`〜`M7b-04`）
  - `docs/balance-research-plan.md`
  - `docs/glossary.md`（M7b 節）
  - `docs/handoffs/tasks/M7b-T01-research-import.md`
  - `docs/handoffs/tasks/M7b-T01-report.md`

---

## 厳守手順（両パス共通・最初の 1 コマンド目から隔離）

1. **初回コマンドから** 隔離コピー（`git archive HEAD` で一時ディレクトリへ展開）内でのみ typecheck / vitest / build / `sim:balance` / `scripts/balance-research` を実行すること。
2. Vite / Vitest が元リポジトリの `node_modules/.vite` を書き換えないよう、隔離コピー内の `vite.config.ts` / `vitest.config.ts` の `cacheDir` を隔離コピー内パスに設定し、`--configLoader runner` を使うこと。
3. 監査の開始前・終了後に元リポジトリ `node_modules/.vite` の存在・`stat`（inode / mtime / size）を記録し、差分ゼロを証明すること。
4. 既存のバックグラウンド Vite（PID `73394` / port `5173`）には絶対に触れない。また `../10-turn-4x-balance-research` worktree への変更・削除は一切行わない。
5. 終了時に作成した一時ディレクトリをすべて削除し、OS `TMPDIR` の `SANY*` 件数差分が `+0` であることを確認する。
6. 各パスは **指定された監査報告書 1 ファイルのみ** を新規作成し、他の作業ツリーファイルは一切変更しない。

---

## Pass 1（Codex Sol: `gpt-6.2-sol`）監査項目

**出力先**: `docs/handoffs/audits/M7b-A01-sol-report.md`

隔離コピー内で実装検査・プローブ・スクリプト実実行を行い、以下を検証する：

1. **実験フラグ（`roundEndVictory`・`roundEndCapitalFall`）の正確性と既定無影響**：
   - `DEFAULT_RULE_CONFIG`・`M5A_RULE_CONFIG`・`M4B_RULE_CONFIG`・`M4A_RULE_CONFIG`・`M3_RULE_CONFIG` すべてで両フラグが `false` であり、非 boolean 値は `createRuleConfig` が `RangeError` で拒否すること。
   - `roundEndVictory: true` のとき：A の `Medieval` 解禁および A 経済達成では即決着せず B 手番終了時にまとめて判定すること、単独達成は即勝利、同ラウンド同時達成は VP 総計が高い側が勝利（同点 Draw）になること（特に「A が科学 100 で中世解禁した反証／消費境界」を含むこと）。
   - `roundEndCapitalFall: true` のとき：A が B 首都を占領しても B に 1 手番残り、B が取り返せば続行、取り返せなければ B 手番末で WinnerA (`CapitalFall`) になること。
2. **実験 3 盤面の分離・対称性・`transformInitialState`・`--variants` JSON**：
   - 本番 `BOARD_IDS`（4 盤面）および `BOARD_PRESETS` が変更されていないこと。
   - `grid5x5_hex`・`grid6x6_hex`・`grid10x10_hex` が `isMirrorSymmetric === true` で、合法初期配置・遷移ができ、`playSimMatch` と `replayMatchCommands(..., transformInitialState)` が最終状態まで完全一致すること。
   - `npm run sim:balance -- --board grid6x6_hex --variants <隔離内tmp.json> --mcts-games 1 --noisy-games 4 --iterations 20` が exit 0 で、3 箇所（冒頭・比較表・リプレイ）の `infoRegime` と `fogEnabled` 明記および `--variants` の不正 JSON／未知キー／予約 `baseline` 拒否（exit 2）が正しく動くこと。
3. **`scripts/balance-research/` の動作確認と `infoRegime` 整合**：
   - 隔離コピー内で `node scripts/balance-research/boards-symmetry.ts`、`JOBS=2 node scripts/balance-research/round-end-capital.ts 4 victory`、`JOBS=2 node scripts/balance-research/civ-mcts.ts 1`（最小 1 局スモーク）を実行して exit 0 と出力内の `infoRegime` / `fogEnabled` 明記を確認すること。
   - `scripts/balance-research/README.md` と `docs/balance-research-plan.md` に矛盾や旧誤記（「AI はすべて霧あり」等）が残っていないこと。
4. **隔離検証**：隔離コピー内の `npm run typecheck`、`npx --no-install vitest run tests/unit/core-round-end-flags.test.ts tests/unit/sim-m7b-research-import.test.ts --configLoader runner`、`npm run build -- --configLoader runner` がすべて exit 0。

---

## Pass 2（Codex Luna: `gpt-6-luna`）監査項目

**出力先**: `docs/handoffs/audits/M7b-A01-luna-report.md`

Pass 1 のレポートを一切見ずに独立して以下を検証する（最初のコマンドから隔離コピー＋元 `node_modules/.vite` 前後 `stat` 記録）：

1. **禁止領域・不変条件**：
   - `git diff --name-only v0.7-m7a-approved..HEAD` に `formal/`・`src/core/types.ts`・`src/core/map-graph.ts`・`src/web/`・`index.html`・`tests/mbt/` の差分が **0 件** であること。
   - `formal/*.qnt` と `formal/witnesses/*.qnt`（計 20 本）の SHA-256 が基準タグ `v0.7-m7a-approved` と一致すること。
   - `src/web/` は既存 6 ファイルのみ、`tests/regressions/itf/` は `.gitkeep` のみ。
2. **境界・純粋性・テスト完全網羅**：
   - `src/sim/` 全体（`experimental-boards.ts` を含む）に `src/web/` import、`Math.random`、`Date.now`、`new Date`、DOM API が 0 件、IO は `src/sim/cli.ts` のみで、純粋 TS ファイル群に `enum` や parameter property がないこと。
   - 決定ログ §16・計画・用語集 M7b 節の整合、および既定ルール・UI 無変更。
   - 隔離コピー内で `npm run typecheck`、`npm run build -- --configLoader runner`、および **`npx --no-install vitest run tests/unit --configLoader runner`（全ユニットテスト、65 ファイル / 1,883 件以上すべて）** が exit 0 であること（`BOARD_IDS` 固定チェック 7 件や `core-purity`、`web-boundary` がすべて通ること）。
3. **隔離検証・後片付け**：
   - 監査前後で元リポジトリ `node_modules/.vite` の `stat` が一致すること。
   - OS `TMPDIR` の `SANY*` 差分 `+0`、作成した一時ディレクトリ残存 `0`。
