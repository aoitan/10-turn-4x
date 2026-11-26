# 再監査指示書：A01-reaudit2（T04-fix2 残指摘 R1-01〜R1-03 独立再監査）

あなたは独立監査役（**Codex / GPT-6.2 Sol**）として、`A01-reaudit1-report.md`（`REQUEST_CHANGES`）に対する修正 `T04-fix2`（`docs/handoffs/tasks/T04-fix2-report.md` 及びコミット `3e816df`）を一次情報から独立に検証し、`docs/handoffs/audits/A01-reaudit2-report.md` を出力してください。

- 対象ディレクトリ：`/Users/aoitan/workspace/100apps/10-turn-4x`
- 参照する一次情報：
  - `docs/handoffs/audits/A01-reaudit1-report.md`
  - `docs/decisions/decision-log.md`
  - `formal/f1_slot_movement.qnt`、`formal/f1_symmetry.qnt`、`formal/witnesses/f1_witnesses.qnt`
  - `scripts/f1-witness.mjs`、`scripts/quint-output.mjs`、`scripts/run-quint-suite.mjs`
  - `tests/unit/f1-witness.test.ts`、`tests/unit/p08-boundary.test.ts`、`tests/unit/quint-output.test.ts`、`tests/unit/helpers/traffic-reach.ts`
  - `tests/mbt/fixtures/witnesses/*.itf.json`
  - `docs/handoffs/reports/latest-verification.md`
  - （参考のみ・無条件信用禁止）`docs/handoffs/tasks/T04-fix2-report.md`

---

## 必須再監査項目

1. **R1-01（Major / A01-01）の解消確認**：
   - `formal/f1_slot_movement.qnt` の `enteredEntries`・`applySlot`・`historyExpectation`・`historyStepOk`・`propHistoryPreserved` が、過去の枠履歴の追加・改変・消失を全遷移で確実に禁止し、かつ正準の `step` で不変・遷移性質が成立するか（`step` と `stepForgedHistory` の差を含め一次確認）。
   - `propHistoryPreserved` が `f1_slot_movement` / `f1_board_2x4` / `f1_ten_turns` / `f1_witnesses` / `f1_witnesses_2x4` で TLC 全探索により検証されていること、および `stepForgedHistory` に対する遷移性質違反が `Action property ... violated` として正しく検出されることを直列で独立実行確認すること。
   - `propHistoryPreserved` が Apalache 有界検査に含まれない点について、TLC 全探索 + 独立 JS チェッカーとの関係に論理的抜け穴（`w02` の生成根拠と独立検証）が残っていないか確認すること。
2. **R1-02（Minor / A01-03）の解消確認**：
   - `scripts/f1-witness.mjs` の W-11 検査が部隊・タイルの全フィールド（`hasRoad`, 部隊 `owner` 等）・`slot`・`plots` を最初の決着状態から最終状態まで厳密比較し、`tiles[3].hasRoad` 反転・`units.B0.owner` 変更・`slot = 1`・`plots` 変更をすべて拒否できるか。
   - `formal/f1_slot_movement.qnt` の `Snapshot`・`invP11_FinishedIsFrozen`・`formal/witnesses/f1_witnesses.qnt` の `not_W11_finishedFrozen` が `phase`, `slot == 0`, `plots == EMPTY_PLOTS` を含み、`stayFinished` での `slot' = 1` や `plots` 改変を拒否できるか。
3. **R1-03（Minor / A01-04）の解消確認**：
   - `formal/f1_symmetry.qnt`、`docs/decisions/decision-log.md`、`scripts/run-quint-suite.mjs`、`docs/handoffs/reports/latest-verification.md`、`tests/unit/p08-boundary.test.ts` の表記が「12 は `invP08_AnyBoard` / `invP08_TrafficWithinRange` の許容上限（到達最大値ではない）」と正確に記載され、到達最大値（`5 / 4 / 10`）と混同されていないか。
4. **非破壊・整合性・再現性確認**：
   - `src/` の Git ツリーが変更されていないこと。
   - `npm run typecheck && npm run quint:check && npm test && npm run mbt:fresh && npm run build` がすべてパスすること。
   - `docs/handoffs/reports/latest-verification.md`（46/46）と `formal/**/*.qnt` 6ファイルの SHA-256、および `artifacts/suite/*.log`（存在する場合）と再生成 Witness 12本の生 ITF がすべて整合していること（`None` 失効 0件含む）。
   - Apalache と TLC は絶対に並列実行せず直列で必要項目を再検証すること。

---

## 出力フォーマット（厳守）

`docs/handoffs/audits/A01-reaudit2-report.md` に以下の章立てで記録すること：

1. **全体判定**：`**APPROVE**` または `**REQUEST_CHANGES**`（Blocker / Major / Minor / Question 件数を明記）
2. **R1-01〜R1-03（および A01-01〜A01-05 全項目）の追跡結果テーブル**
3. **新規指摘一覧**（該当なしの場合は「なし」）
4. **独立実行ログサマリー**（コマンド・結果・SHA-256・負例/破壊テスト再現と復元確認）
5. **未検証範囲**

終了時、`docs/handoffs/audits/A01-reaudit2-report.md` 以外の作業ツリー差分や一時ファイルを絶対に残さないこと。
