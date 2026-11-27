# タスク指示書：V3-T03（v0.3 F1 の ITF リプレイ照合・v0.2 退役）

- 親仕様：[`formal/f1_turn_types.qnt`](../../formal/f1_turn_types.qnt)、[`formal/f1_turn_movement.qnt`](../../formal/f1_turn_movement.qnt)、[`formal/witnesses/f1_turn_witnesses.qnt`](../../formal/witnesses/f1_turn_witnesses.qnt)、[`scripts/f1-turn-witness.mjs`](../../scripts/f1-turn-witness.mjs)、`src/core/*.ts`
- 担当モデル：**Claude Code（Opus 5.5）**
- 作業手順：TDD（**先にミューテーション／不一致検出や射影の失敗テストを確認** → 実装 → 全テスト・fresh トレース・Quint 確認）および日本語コミット規約（**バッククォート禁止**、追加テスト列挙）を厳守すること。
- 完了報告：`docs/handoffs/tasks/V3-T03-report.md` に結果・変更ファイル・追加テスト・実行ログを記録すること。

---

## 絶対不変ファイル（変更禁止）

以下の v0.3 形式モデルと検証レポートの SHA-256 を維持するため、絶対に編集しないこと：
- `formal/f1_turn_types.qnt`、`formal/f1_turn_types_tests.qnt`、`formal/f1_turn_movement.qnt`、`formal/witnesses/f1_turn_witnesses.qnt`
- `scripts/run-v3-quint-suite.mjs`、`docs/handoffs/reports/v3-verification.md`
- `src/core/**`、`src/web/**`、`tests/unit/web-*.test.ts`、`tests/unit/messages.test.ts`（`src/web` とそのテストは次工程 `V3-T04` で刷新）

---

## 実装内容

### 1. v0.2 同時プロット用ファイルの退役（Git タグ `v0.2-m2-approved` に保存済み）
以下の v0.2 専用ファイルを削除し、`package.json` の `quint:check` から旧 `formal:*:f1` 系を外して `smoke + poc + v3` のみを実行するよう整理すること（`quint:verify:all` も `node scripts/run-v3-quint-suite.mjs` に向ける。`docs/handoffs/reports/latest-verification.md` は必要に応じ `v3-verification.md` の内容・参照または `run-v3-quint-suite` 説明へ整合させるか、`v3-verification.md` をそのまま正規レポートとし、どちらにするかレポートに明記すること。ただし `v3-verification.md` 本体は編集しない）：
- `formal/core_types.qnt`、`formal/core_types_tests.qnt`、`formal/f1_slot_movement.qnt`、`formal/f1_symmetry.qnt`、`formal/witnesses/f1_witnesses.qnt`
- `scripts/f1-witness.mjs`、`scripts/run-quint-suite.mjs`
- `tests/unit/f1-witness.test.ts`、`tests/unit/p08-boundary.test.ts`
- `tests/unit/helpers/core-fixtures.ts`、`tests/unit/helpers/formal-source.ts`、`tests/unit/helpers/traffic-reach.ts`
- 旧 `tests/mbt/fixtures/witnesses/*.itf.json`（v0.2 の 12本を削除し、下記の v0.3 Witness 8本へ入れ替え）

### 2. トレース生成スクリプト更新（`scripts/generate-f1-traces.mjs`）
- `formal/f1_turn_movement.qnt`（`--main=f1_turn_movement`, `--mbt`, `--max-steps=24`）から、固定シード `20261127` で 50本（`artifacts/v3-traces`、および `--fresh` で `artifacts/v3-fresh-traces`）を生成する。
- 生成処理はシンプルに直列または単発 `quint run` 実行とし、`seed.json` を出力すること。

### 3. MBT リプレイアダプター刷新（`tests/mbt/`）
1. **`tests/mbt/itf-parser.ts`**：ITF の `states`、`#bigint`/`#set`/`#map`/`#tup` および `mbt::actionTaken`・`mbt::nondetPicks` の復号（`poc_minimal` スモークテスト `itf-smoke.test.ts` との互換も維持すること）。
2. **`tests/mbt/state-projection.ts`**：
   - TS の `EngineState`（`boardId = "grid2x4_hex"`）と `f1_turn_movement` の状態変数（`turn`, `activePlayer`, `phase`, `remainingSlots`, `status`, `winner`, `units`, `tiles`）を **ダミー除外ゼロ・1対1で正規化比較** すること。
   - **重要**：モデルの `ActionSummary` (`lastAction`) に頼るだけでなく、前後状態差分も含めた観測状態（全部隊の `owner`, `pos`, `hp`, `mp`, `actedThisTurn`, `hasMovedThisTurn`, `visitedThisTurn`, `stationedAtTurnStart`、および全タイルの `owner`, `traffic`, `hasRoad`）が毎ステップ完全一致することを検証すること。
3. **`tests/mbt/replay-runner.ts`**：
   - シミュレーション ITF（`mbt::actionTaken` / `mbt::nondetPicks` あり）と Apalache Witness ITF（`mbt` なし：連続する状態のユニット位置・HP・手番・決着から実行操作 `stepUnit` / `attackUnit` / `endPlayerTurn` / `stayFinished` を逆算）の両方を TS エンジンでステップ再生できること。
   - 不一致時は回帰 ITF と差分 JSON を保存先（既定 `tests/regressions/itf/`、テストでは一時ディレクトリ指定可能）へ書き出す機能を維持すること。
4. **Witness フィクスチャ同期（`tests/mbt/fixtures/witnesses/`）**：
   - `V3-T01` で生成済みの `artifacts/v3-witnesses/W-01.itf.json`〜`W-08.itf.json`（全 8本）を `tests/mbt/fixtures/witnesses/` へコピーし、バイト一致を保って登録すること。
   - `f1-conformance.test.ts` において：
     - 固定シード 50本（`artifacts/v3-traces`）の全ステップ一致＋主要事象カバレッジ（1歩止め領有、2歩通過非領有、同一手番2部隊、切替後2歩目、1歩後攻撃不発残留、撃破進入、空首都通過非陥落、首都陥落、道路化）確認
     - 固定 Witness 8本（＋存在時は `artifacts/v3-witnesses` の生成版 8本）の全ステップ一致と `checkTurnWitness` 確認
     - `mbt:fresh` モード（`F1_FRESH=1`）で新規シード 50本も照合
5. **`tests/mbt/helpers/engine-mutations.ts` と偽陰性防止テスト（10種以上）**：
   - 故意に v0.3 ルールを壊したミュータント（例：移動時に即時領有、2歩後攻撃失敗で出発元へ戻す、往復移動許可、2部隊目でも行動枠を減らさない、撃破失敗でも敵マス通行+1、撃破時に相手HP0だが進入しない、敵首都通過時に即勝利、道路化閾値3、攻撃力1、時間切れ10T→11T、決着後操作許可、`stationedAtTurnStart` 未更新 等）がすべてリプレイ照合で確実に検出され、回帰保存されることをテストすること。

---

## 検証要件（厳守）

- `npx tsc --noEmit`（一時設定または直接指定で `src/core` + `tests/mbt` + `tests/unit/core-*` + `tests/unit/f1-turn-witness.test.ts` + `tests/unit/quint-output*` に型エラー 0、後片付け忘れず）
- `npm run quint:check`
- `npx vitest run tests/mbt tests/unit/core-*.test.ts tests/unit/f1-turn-witness.test.ts tests/unit/quint-output.test.ts`
- `npm run mbt:fresh`（`mbt:traces -- --fresh` + `F1_FRESH=1 vitest run tests/mbt/f1-conformance.test.ts`）
- 終了時、`tests/regressions/itf/` に `.gitkeep` 以外のゴミが残っていないこと。
- `docs/handoffs/tasks/V3-T03-report.md` を作成し、日本語コミットメッセージ（バッククォート禁止・追加テスト列挙）で `main` にコミットして終了すること。
