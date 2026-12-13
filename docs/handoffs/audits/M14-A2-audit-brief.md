# M14-A2 独立バランス監査ブリーフ（3島バランス＆非チートAI検証）

- **監査対象**: `scripts/balance-research/m14-island-balance.ts`、`src/core/islands/{ferro-cogs,spore-veins}.ts`、`docs/reports/M14-islands-balance-report.md`
- **参照基準**: `docs/m14-extension-roadmap.md` §4.3（4対戦セル表・合格基準）、`docs/decisions/decision-log.md` §24
- **監査担当**: GPT-6.2 Sol (`-m gpt-6.2-sol`)

## 必須監査観点
1. **シード分離**: 探索調整用シード群とホールドアウト検証用シード群が厳密に分離されていること。
2. **`InfoRegime` の正確性**: 全情報 MCTS（`full_info_ignores_fog`）と霧遵守（`fogEnabled: true`, `noisy-heuristic` / `ismcts`）が混同・誤記されていないこと。
3. **4対戦セルの統計的合格確認**:
   - セル1 (`mcts-fullinfo`, ミラー `N>=100`): スコア勝率 `S` 45.0–55.0%、正規近似 95%CI（`[35%, 65%]` 大幅逸脱なし）、`forcedCloseCount === 0`、全決着局分母で即時3種各 `>= 12%`・即時内各 `>= 15%`、`VpVictory + Draw <= 40%`、平均決着ターン（島2 `6.5〜9.5T` / 島3 `6.0〜9.0T`）。
   - セル2 (`noisy-heuristic`, 霧ON, ミラー `N>=500`): `S` 45.0–55.0%、正規近似 95%CI、`forcedCloseCount === 0`。
   - セル3 (`noisy-heuristic`, 霧ON, 特化4文明 vs 無印, 各 `N>=100` 計 `400+`): 各特化文明点推定 `45.0–55.0%` (`±5pt`)。
   - セル4 (`ismcts` vs `noisy-heuristic`, 霧ON, `N>=40`): `ismcts` 点推定 `>= 50.0%`、`forcedCloseCount === 0`。
4. **島1無劣化 & メカニズム実効トレース**: 島1の `M10_RULE_CONFIG` 決定論完全一致、島2橋梁・島3森再生/紋章トレース確認。
