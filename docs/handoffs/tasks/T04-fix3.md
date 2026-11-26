# タスク指示書：T04-fix3（A01-reaudit2 残指摘 R2-01 修正）

- 親ドキュメント：`docs/handoffs/audits/A01-reaudit2-report.md`
- 担当モデル：**Claude Code（Opus 5.5）**（独立チェッカーの整合ロジックと回帰テストのため）
- 作業手順：TDD（**必ず先に失敗する回帰テストを追加して Red を確認** -> 最小修正 -> 確認）および日本語コミット規約（**バッククォート禁止**、追加テスト列挙）を厳守すること。
- 完了報告：`docs/handoffs/tasks/T04-fix3-report.md` に結果・変更ファイル・追加テスト・実行ログを記録すること。

---

## 修正対象（R2-01 Minor / A01-01 独立チェッカー残件）

- **対象**：`scripts/f1-witness.mjs`、`tests/unit/f1-witness.test.ts`
- **問題**：
  - `actualEntries`（`scripts/f1-witness.mjs:179`）が連続状態の位置差を読む一方、命令の根拠として後状態の解決要約 `curr.commands` だけを参照している。
  - 固定 `W-02.itf.json` の状態 `index 1`（T1枠1解決直前）で `plots.A[0]` だけを `Move(A1, [3])` から `NoCommand` に差し替え、後状態の `lastStepEvents.lastCommands` と位置を保ったままにすると、TS の再生は直前の予約との不一致を検出して拒否する一方、独立 JS チェッカー `checkWitness("W-02", states)` は受理してしまう。
- **要求仕様**：
  1. `scripts/f1-witness.mjs` の `actualEntries` において、直前状態 `prev.plots[player]?.[prev.nextSlot - 1]` を命令の一次根拠とし、さらに解決後要約 `curr.commands[player]` とも完全に一致すること（`command !== null`・`plotCmd !== null`・`plotCmd.unit === command.unit`・`plotCmd.path` 全要素一致）を必須条件にすること。いずれかが欠落または食い違う場合は実進入として数えないこと。
  2. **TDD 回帰テスト（`tests/unit/f1-witness.test.ts`）**：
     - 修正前にまず失敗（Red）することを確認するため、以下を含む負例テストを追加すること：
       1) 固定 `W-02.itf.json` の `index 1` で `plots.A[0]` のみを `NoCommand` に置換した負例（`A01-reaudit2` で実証された再現ケース）が `checkWitness("W-02", mutated)` で拒否されること。
       2) 同様に第2枠直前で `plots` 側を削除（`NoCommand` 化）した負例も拒否されること。
       3) 直前 `plots` と解決後 `lastCommands` の経路（または部隊）が食い違う負例も拒否されること。
     - なお既存の合成ユニットテスト（`tests/unit/f1-witness.test.ts` の `W-02` 用テスト等）でも、`prev.plots` に整合した `Move` が設定されているか確認すること（もし合成テスト側が `prev.plots` をダミー空欄にしていた箇所があれば、`prev.plots` も正しく組むよう検査テスト仕様に沿って整備すること）。

---

## 絶対制約（厳守）

- `formal/**/*.qnt`、`src/**`、`docs/handoffs/audits/**`、`docs/handoffs/reports/latest-verification.md`、および `tests/mbt/fixtures/witnesses/*.itf.json` は**一切変更しないこと**（SHA-256 及び既存の形式検証スイート 46/46 との完全一致を保つため、再実行は不要）。
- 最終確認として以下をすべて実行し終了コード 0 を確認すること：
  - `npm run typecheck && npm run quint:check && npm test && npm run mbt:fresh && npm run build`
- `git status` をクリーンにし、日本語コミットメッセージ（**バッククォート禁止**、追加テスト列挙）で `main` ブランチへコミットすること。
