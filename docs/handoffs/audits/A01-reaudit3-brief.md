# 再監査指示書：A01-reaudit3（T04-fix3 残指摘 R2-01 集中再監査）

あなたは独立監査役（**Codex / GPT-6.2 Sol**）として、`A01-reaudit2-report.md`（`REQUEST_CHANGES`: Blocker 0 / Major 0 / Minor 1 `R2-01`）に対する修正 `T04-fix3`（コミット `261062c`）を一次情報から独立に検証し、`docs/handoffs/audits/A01-reaudit3-report.md` を出力してください。

- 対象ディレクトリ：`/Users/aoitan/workspace/100apps/10-turn-4x`
- 参照する一次情報：
  - `docs/handoffs/audits/A01-reaudit2-report.md`
  - `scripts/f1-witness.mjs`
  - `tests/unit/f1-witness.test.ts`
  - `tests/mbt/fixtures/witnesses/*.itf.json`
  - `docs/handoffs/reports/latest-verification.md`
  - （参考のみ）`docs/handoffs/tasks/T04-fix3-report.md`

---

## 必須再監査項目（集中確認）

1. **R2-01（Minor / A01-01 独立チェッカー残件）の解消確認**：
   - `scripts/f1-witness.mjs` の `actualEntries` / `sameCommand` が、直前状態 `prev.plots[player]?.[prev.nextSlot - 1]` を命令の一次根拠とし、かつ解決後要約 `curr.commands[player]`（`lastCommands`）と部隊・経路長・全要素が一致することを厳密検証しているか。
   - 前回実証された再現ケース（固定 `W-02.itf.json` index 1 の `plots.A[0]` を `NoCommand` へ置換）を含め、枠2の予約欠落・部隊違い・経路違い・経路長違いをすべて拒否し、かつ正当な W-02 フィクスチャ1本および Witness 全12本を受理することを独立実行で確かめること。
2. **非変更・SHA-256整合確認（再実行範囲の限定）**：
   - `git diff 3e816df..261062c -- formal src docs/handoffs/reports/latest-verification.md tests/mbt/fixtures/witnesses` が空であり、`formal/**/*.qnt`・`src/`・`latest-verification.md`・固定 Witness 12本が `3e816df`（`A01-reaudit2` 検証済み状態）とビット単位で同一であることを確認すること。
   - **注意**：形式モデル（`formal/**/*.qnt`）に変更がないため、長時間の Apalache / TLC 全探索を重複再実行する必要はありません（`A01-reaudit2` の確認結果を前提に、SHA-256 一致と今回の `npm` 5コマンドで検証すること）。
3. **5コマンドの独立実行**：
   - 隔離コピーまたは非破壊実行で `npm run typecheck && npm run quint:check && npm test && npm run mbt:fresh && npm run build` がすべて終了コード 0 で通過することを確認すること。

---

## 出力フォーマット（厳守）

`docs/handoffs/audits/A01-reaudit3-report.md` に以下の章立てで記録すること：

1. **全体判定**：`**APPROVE**` または `**REQUEST_CHANGES**`（Blocker / Major / Minor / Question 件数を明記）
2. **R2-01（および A01-01〜A01-05 / R1-01〜R1-03 全体）の追跡結果**
3. **新規指摘一覧**（該当なしの場合は「なし」）
4. **独立実行ログサマリー**（コマンド・結果・非変更ツリー/SHA-256 確認・R2-01 負例再現確認）
5. **未検証範囲**

終了時、`docs/handoffs/audits/A01-reaudit3-report.md` 以外の作業ツリー差分や一時ファイルを絶対に残さないこと。
