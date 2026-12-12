# M13-A01 再監査ブリーフ（Pass 1 Re-audit 2）

## 対象
- 前回再監査報告: `docs/handoffs/audits/M13-A01-reaudit1-sol-report.md`（Verdict: `REQUEST_CHANGES` / Blocker 1, Major 3, Minor 0）
- 修正仕様: `docs/handoffs/tasks/M13-A01-fix2.md`
- 重点再検証項目（残り 4 件の完全解消＋既存への回帰なし確認）:
  1. **B1（対局シードと探索シードの完全分離）**:
     - `policies.ts`: `ismcts` を含む対局で `searchSeed` を省略した場合でも、`seed`（対局シード 1→2）を変えて探索入力・初手が一致するか。
     - `sweep.ts` / `cli.ts` / `report.ts`: `--ismcts-games 1` 掃引が対局シード非依存の探索シードを使い、`--search-seed` を再現コマンドへ出力し実行一致するか。
     - `compare-ai-worker.ts`: `deriveSearchSeed` に `matchSeed` 依存・衝突判定が残っていないか。
     - 従来の `ismcts` 未使用・`searchSeed` 未指定の対局（M2 HEAD 互換）と Markdown が崩れていないか。
  2. **M4（意思決定時間の計測境界統一）**:
     - `policies.ts` の `mcts-fullinfo` と `ismcts` がともに「意思決定開始〜実局適用〜`record` まで」の同じ境界で計測されているか（`record` 内のみ時計を進めるプローブで両方が `5` ms 等で一致するか）。
  3. **M5（テストの退行検知穴 2 箇所の完全塞ぎ）**:
     - `unexploredMountainBranchTest` が `blocked:<tile>` → `ok` 変異を検出できるか、`blockedOutcomeNodes` / `blockedOutcomeTiles` と拒否後別手選択を確認。
     - `stepMoveRetryBudgetTest` が再試行の `minIterations: 0` → `1` 変異を確実に検出できるか（`sim-ismcts.test.ts` のテスト検証）。
  4. **N1（全情報 MCTS 掃引の明示プロファイル反映）**:
     - `npm run sim:balance -- --group baseline --mcts-games 1 --noisy-games 0 --ismcts-games 0 --iterations 2 --rollout-steps 3 --profile economic` vs `--profile science` で結果・掲載コマンドが分岐し、掲載コマンド再実行で一致するか。プロファイル未指定時は HEAD 互換か。
