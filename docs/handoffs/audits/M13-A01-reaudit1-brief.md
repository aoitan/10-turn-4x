# M13-A01 再監査ブリーフ（Pass 1 Re-audit 1）

## 対象
- 前回監査報告: `docs/handoffs/audits/M13-A01-sol-report.md`（Verdict: `REQUEST_CHANGES` / Blocker 2, Major 5, Minor 2）
- 修正指示書:
  - `docs/handoffs/tasks/M13-A01-fix1-opus.md`
  - `docs/handoffs/tasks/M13-A01-fix1-sonnet.md`
- 対象ソース・テスト:
  - `src/sim/determinize.ts`, `src/sim/ismcts.ts`, `src/sim/objectives.ts`
  - `src/sim/types.ts`, `src/sim/mcts.ts`, `src/sim/policies.ts`, `src/sim/report.ts`, `src/sim/sweep.ts`, `src/sim/cli.ts`
  - `tests/unit/sim-m7a.test.ts`, `tests/unit/sim-ismcts.test.ts`
  - `scripts/balance-research/lib/cell.ts`, `compare-ai-methods.ts`, `compare-ai-worker.ts`

## 再監査重点項目（前回 Blocker/Major/Minor 全9件の是正検証＋回帰確認）
1. **B1（対局シードと探索シード分離）**: `searchSeed` 指定時に対局 `seed` を変えても探索入力・初手・棋譜が一致するか。
2. **B2（複数経路補給遮断＋矛盾粒子の探索除外）**: 13 マス 2 経路遮断の反例で整合粒子が得られるか。また整合しない構築（または強制矛盾ケース）で `consistent: false` の粒子が木・逆伝播に入らず観測フォールバックになるか。
3. **M1（観測整合チェック強化＋履歴照合＋契約）**: 相手補給・相手霧・存在しない/未移動 `scoutFirstStepUnitId`・`history` 複数遺跡キュー・`tileFirstOwner` が正しく検証・処理されるか。
4. **M2（既存対局・掃引の HEAD 再現性・書式互換）**: `ismcts` 不使用＆`searchSeed` 未指定の既存対局が HEAD (`1acc610`) の棋譜と一致し、`--ismcts-games 0` の掃引レポートに不要な ISMCTS 表記が出ないか。
5. **M3（ISMCTS 再現コマンド復元）**: `npm run sim:balance -- --ismcts-games 1 --profile ...` が出力した再現コマンドを実行すると同一勝者・勝利理由・VP・手数になるか。
6. **M4 / m2（計測統一・評価契約統一・比較表公平性）**: `policies.ts` の計測範囲一致、`totalVirtualApplyCalls` / `totalRealApplyCalls` / `inconsistentDeterminizations`、時間軸の既定逐次 (`--time-jobs 1`) と並列スピードアップ定義、両方式での `opponentProfile`＋根基準評価固定。
7. **M5 / m1（テストの穴塞ぎ＋Stage 0 観測分岐コメント）**: 固定山・複数遺跡・近接撃破進入・再暗転・相手消費後の次手番乱数独立テストが本当に退行を検知するか（スキップや偽陽性がないか）。
8. **禁止領域無変更**: `src/core/`（先行経済AI差分除く M13 混入有無）、`formal/`、`tests/regressions/itf/`、`src/web/`、`index.html` の安全確認。
