# タスク仕様書: M14-WP1-FINISH — `src/core/engine.ts` 統合完了と WP-1 全検証

- **タスクID**: `M14-WP1-FINISH`
- **目的**: Claude 5時間制限直前に完了した `WP-1` の残り（`src/core/engine.ts` への `createInitialStateFromIsland`, `replayRecord`, `resolveEconomicVictoryTreasuryFor` 実装および re-export 整備）を完了し、WP-1 の全テスト・型検査・ビルド・`F0..F8` SHA-256 を通過させる。
- **変更対象**: `src/core/engine.ts`（および必要ならテスト微修正のみ）
- **実装担当モデル**: Claude Opus 5.5 (`--model opus`)
- **確認事項**:
  1. `tests/unit/core-m14-effects.test.ts`・`core-m14-fog-preview.test.ts`・`core-m14-legacy-compat.test.ts`・`core-m14-validation.test.ts` が期待するシグネチャ・振る舞いに合わせて `engine.ts` を実装・re-export する。
  2. `ReplayRecord` の `rngSeed` 優先上書き、`EndPlayerTurn` を含む `ReplayCommand[]` 再生、接頭辞コマンド列からの途中状態再構成（`pendingRuinsChoices` / `factionEmblems` / `fog` / `rngState`）を確認する。
  3. `npm run typecheck && npm run build && npx vitest run --maxWorkers=2 --testTimeout=15000 --reporter=dot` がすべてエラー・スキップなしで全通過すること。
  4. `formal/f0_*`〜`f8_*` および `formal/witnesses/f0_*`〜`f8_*`（20本）の SHA-256 が変更されていないこと。
