# タスク指示書 M3-T02c: M3 コア包括テスト・`fast-check` プロパティ検証・完了報告

- 対象リポジトリ: `/Users/aoitan/workspace/100apps/10-turn-4x`
- ブランチ: `main`
- 担当モデル: **Claude Code（Sonnet 5.5）**
- 前提: `M3-T02a` および `M3-T02b` が `main` にコミット済みであること。
- 参照: `docs/m3-supply-economy-plan.md`, `src/core/*`, `tests/unit/core-t02c-*.test.ts`

---

## 開発規約（厳守）

1. **TDD 順守**・**日本語コミット規約（バッククォート禁止・追加テスト列挙）**・**M3 スコープ厳守**。

---

## 作業内容

1. **`tests/unit/core-m3c-ruleset-propagation.test.ts`**:
   - 新設した `RuleConfig` 全パラメータ（`initialTreasury`, `connectedIncome`, `enclaveIncome`, `firstArrivalIncome`, `healAmount`, `economicVictoryTiles`, `economicVictoryTreasury`, `vpPerConnectedTile`, `vpPerEnclaveTile`, `vpPerTreasury`, `vpPerDefeat`）を既定と異なる値へ変更したとき、すべて正しくエンジン計算へ伝播することをテストする（マジックナンバー直書き検出）。
2. **`tests/unit/core-m3c-rules.test.ts`**:
   - 7×7 ヘクス盤面（`grid7x7_hex`）上での実践シーケンス（半島経由接続、内海航路化 `seaPassable=true` かつ海非領有/非生産/非回復、敵部隊遮断・退去再接続、先着後同ターン奪還時の 0 収入、首都陥落時の生産・回復抑止、経済勝利・同時達成 `Draw`、10T VP と各タイブレーク段階）を網羅する。
3. **`tests/unit/core-m3c-property.test.ts`**（`fast-check` 使用）:
   - 全 4 盤面（`grid2x4_hex`, `grid3x3_hex`, `grid4x5_hex`, `grid7x7_hex`）のランダム操作列（各設定 100〜200 試行、海解禁有無、10T 完走含む）に対して以下を検査する：
     - `P-01`〜`P-12`（重なり禁止、行動枠/MP 上限、手番中領有不変、道路単調性、供給閉包とカット成立、1T内同一マス収入重複なし・総資金==初期資金＋累計台帳合計、海非領有、決着後完全凍結・参照同一性、10T到達時必ず `Finished`）。
     - 対称盤面（`grid2x4_hex`, `grid4x5_hex`, `grid7x7_hex`）の `mirrorMap` 交換対称性（`7x7` 上下鏡映対称を含む！）。
4. **`tests/unit/core-purity.test.ts`**:
   - 新モジュール `supply.ts`, `economy.ts` も含めて `src/core/` 全体に DOM・Web API・IO・乱数・時刻依存がないことを確認。
5. **レポート作成と全体検証**:
   - `docs/handoffs/tasks/M3-T02-report.md` を作成（`T02a` + `T02b` + `T02c` の全構成、変更ファイル、追加テスト、全コマンド結果）。
   - `npm run typecheck && npm run quint:check && npm test && npm run mbt:fresh && npm run build` のすべて exit 0 を確認し、日本語コミット（バッククォート禁止、追加テスト列挙）で `main` にコミットすること。
