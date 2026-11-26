# タスク指示書：T04-fix2（A01-reaudit1 残指摘修正）

- 親ドキュメント：`docs/handoffs/audits/A01-reaudit1-report.md`
- 担当モデル：**Claude Code（Opus 5.5）**（形式モデル不変条件・時相遷移検査・独立チェッカー修正のため）
- 作業手順：TDD（**必ず先に失敗する回帰テストを作成して Red を確認** -> 最小修正 -> リファクタ -> 全テスト・型・Quint検証）および日本語コミット規約（**バッククォート禁止**、追加テスト列挙）を厳守すること。
- 完了報告：`docs/handoffs/tasks/T04-fix2-report.md` に結果・変更ファイル・追加テスト・実行ログ・SHA-256（形式モデル変更時）を記録すること。

---

## 修正対象（R1-01〜R1-03）

### 1. [R1-01 Major / A01-01 OPEN] W-02 の過去枠履歴改変（第2枠で第1枠の偽進入を追加・改変・削除）の検出

- **対象**：`formal/f1_slot_movement.qnt`、`formal/witnesses/f1_witnesses.qnt`、`scripts/run-quint-suite.mjs`、`tests/`
- **問題**：
  - `invMovedThisTurnIsActual` が単一状態の不変条件であるため、第2枠の解決時に `movedThisTurn'` へ過去の偽の第1枠進入（例：一列T1枠1で `A1`（2）と `B1`（4）が3へ予約して双方押し戻し、枠2で `A0` の `1→2→3` だけ進入したトレースに `{ slot: 1, unit: "A1", start: 3, dst: 2 }` を注入）を追加しても、第1枠で `A1` が行動済みかつ現在 `2` で生存しているため `invMovedThisTurnIsActual` が真、`not_W02_twoUnitsInTurn` が偽になりすり抜ける。
- **要求仕様**：
  1. **前枠の記録生成と遷移検査（時間論理／2状態関係）による過去分改変の禁止**：
     - `formal/f1_slot_movement.qnt` において、`applySlot` で記録する `movedThisTurn'` の現在枠エントリを（`settledMoves` だけでなく）実際の枠コマンド・前後位置・生存結果から生成し、かつ**全ステップ（`PlotTurn`, `ResolveSlot`, `EndTurn`, `stayFinished`）で過去の枠履歴の追加・改変・消失を禁止する遷移性質（`temporal` または `next(...)` を用いた遷移不変性）**を定義すること。
     - 具体的には、`ResolveSlot` 時には `next(movedThisTurn).filter(m => m.slot != next(lastStepEvents).slot) == movedThisTurn`（かつ `m.slot < next(lastStepEvents).slot`）および `next(movedThisTurn).filter(m => m.slot == next(lastStepEvents).slot)` が実進入と一致すること、`PlotTurn` / `stayFinished` 時には `next(movedThisTurn) == movedThisTurn`（あるいはターン開始時空集合維持）、`EndTurn` 時には `next(movedThisTurn) == Set()` となることを遷移検査で強制すること。
     - `scripts/run-quint-suite.mjs` に当該遷移性質の **TLC 検査（および必要なら Apalache 検査、すべて直列実行）** を組み込み、`f1_slot_movement` / `f1_board_2x4` / `f1_ten_turns`（および `f1_witnesses` の設定）で実状態遷移が過去枠を改変・追加・削除しないことを検証すること。
     - ※注意：Quint CLI の仕様（`--temporal` と `--invariants` の併用可否等）を `formal/poc_minimal.qnt` の例や `./scripts/quint verify --help` で一次確認し、必ず実際にツールが検査してパスする形式で組み込むこと（TLC で `--no-invariant --temporal=...` が必要なら個別チェックとして追加）。
  2. **W-02 生成と負例回帰テスト**：
     - `A01-reaudit1` が実証した **「T1枠1: A1・B1 が3へ同着押し戻し、T1枠2: A0 だけ `1→2→3` 実進入し、枠2の `movedThisTurn'` に `{ slot: 1, unit: "A1", start: 3, dst: 2 }` を追加した負例」** を Quint およびユニット/MBT テスト（あるいはスクリプト自動検証・Quint `run` / `--step` 負例テスト）で再現し、**修正前の単一状態検査だけでは通ってしまうところ、新しい遷移検査で確実に検出・拒否されること**を確認・記録すること。

### 2. [R1-02 Minor / A01-03 OPEN] W-11 決着後凍結チェックの見逃し（`hasRoad`・部隊 `owner`・モデル側 `slot` / `plots`）

- **対象**：`scripts/f1-witness.mjs`、`formal/f1_slot_movement.qnt`、`formal/witnesses/f1_witnesses.qnt`、`tests/unit/f1-witness.test.ts`（および関連 Quint テスト）
- **問題**：
  - `scripts/f1-witness.mjs` の `decodeFinalScene` と `"W-11"` チェックが、タイルの `hasRoad`、部隊の `owner`、`slot`、`plots` を比較対象に含めていなかったため、W-11 最終状態で `tiles[3].hasRoad` 反転や `units.B0.owner = "A"` 改変を行っても JS チェッカーを通過する。
  - `formal/f1_slot_movement.qnt` の `frozen`（`invP11_FinishedIsFrozen`）と `formal/witnesses/f1_witnesses.qnt` の `not_W11_finishedFrozen` が `slot` と `plots` を凍結記録に含めていなかったため、`stayFinished` を `slot' = 1` に変異しても両方を通過する。
- **要求仕様**：
  1. `scripts/f1-witness.mjs`：`decodeFinalScene` に部隊の全項目（`owner`, `pos`, `hp`）・タイルの全項目（`owner`, `traffic`, `hasRoad`）・`slot`・`plots` をすべて含め、`"W-11"` 判定で最初の `Finished` 状態から最終状態までの全項目（`turn`, `phase === "GameOver"`, `slot === 0`, `status === "Finished"`, `winner`, `plots`, `acted`, `units` 全項目, `tiles` 全項目）を厳密比較すること。
  2. `formal/f1_slot_movement.qnt` & `formal/witnesses/f1_witnesses.qnt`：`frozen` のレコード型・生成箇所（`applySlot`・`EndTurn`）・`invP11_FinishedIsFrozen`・`not_W11_finishedFrozen` のすべてに `phase`・`slot`・`plots` を含めること（決着後は `slot == 0` かつ `plots == EMPTY_PLOTS` かつ `phase == GameOver` かつ `frozen` 完全一致）。
  3. **回帰テスト（Red -> Green）**：
     - W-11 の最終状態（および途中の決着後状態）で `tiles[3].hasRoad` 反転、`units.B0.owner = "A"`、`slot = 1` への改変が独立 JS チェッカーで落ちるテストを追加。
     - Quint 側でも決着後状態または `stayFinished` の `slot = 1`・`plots` 変更が `invP11_FinishedIsFrozen` / `not_W11_finishedFrozen` で落ちる負例テストを追加。

### 3. [R1-03 Minor / A01-04 OPEN] P-08 通行回数上限 `12` と到達最大値（`5 / 4 / 10`）の表記明確化

- **対象**：`formal/f1_symmetry.qnt`、`docs/decisions/decision-log.md`、`scripts/run-quint-suite.mjs`、`docs/handoffs/reports/latest-verification.md`、`tests/unit/p08-boundary.test.ts`
- **問題**：
  - 「LINE7 3T（最大12）」「BOARD_2X4 2T（最大8）」「TLCの全探索により…10T縮約 f1_ten_turns（最大12）」などの表記が、単一マスの到達可能な最大通行回数であるかのように読める。
  - `P08_MAX_TRAFFIC = 12` は `invP08_AnyBoard` の入力許容上限および `invP08_TrafficWithinRange` が全到達状態で検査する安全上限であり、TS エンジンの全合法予約列挙による単一マス到達最大値は一列 3T = 5、2×4 2T = 4、10T 縮約 = 10。
- **要求仕様**：
  - 上記全箇所の表現を統一・修正し、`12`（および `0..12`）は「`invP08_TrafficWithinRange`（TLC 全探索）および `invP08_AnyBoard` 入力定義が用いる安全な許容上限（理論上界・検査上限）」であることを明確に記述する。
  - 既存の表現（「最大12」「最大8」「TLCの全探索により…（最大12）」等、到達最大値と誤読される書き方）を排除し、必要なら TS 列挙等に基づく単一マス到達実測（一列3T: 5、2×4 2T: 4、10T縮約: 10）と許容上限 `0..12` を区別して記載する。
  - `tests/unit/p08-boundary.test.ts` の `boundaryDocTest` 等も新表記・整合性を検証するよう更新すること。

---

## 実行・検証要件（厳守）

1. **TDD**: まず各修正の失敗テスト・負例テストを作成し、修正前に失敗する（Red）ことを必ず確認してから実装修正を進めること。
2. **形式モデル変更に伴う全検証**：
   - `npm run typecheck`
   - `npm run quint:check`
   - **`node scripts/run-quint-suite.mjs`**（Apalache と TLC を直列で全項目実行し、`docs/handoffs/reports/latest-verification.md` を更新）
   - 再生成した Witness `.itf.json` を確認の上、`tests/mbt/fixtures/witnesses/*.itf.json` と `artifacts/witnesses/*.itf.json` の整合、`scripts/generate-f1-traces.mjs` の固定シード整合を確認
   - `npm test`
   - `npm run mbt:fresh`
   - `npm run build`
3. **コミット・報告**：
   - `docs/handoffs/audits/` 配下のファイルは変更しないこと。
   - 一時ファイルを残さず、`docs/handoffs/tasks/T04-fix2-report.md` を作成し、日本語コミットメッセージ（**バッククォート禁止**、追加テスト列挙）で `main` にクリーンにコミットすること。
