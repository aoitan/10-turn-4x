# タスク仕様書: M14-WP5 — 島2・島3 二段階バランス検証 ＆ パラメータ確定

- **タスクID**: `M14-WP5`
- **目的**: 島2『黒煙の歯車要塞島』・島3『胞子回廊の菌糸島』の【仮】数値パラメータ（`M14-Q01`, `M14-Q02`）を、`src/sim/` による探索シード群と完全分離した未接触ホールドアウトシード群での二段階バランス検証により確定する。
- **参照正式仕様**:
  - `docs/spec/archipelago-flavor-and-islands.md`（§§5〜6）
  - `docs/m14-extension-roadmap.md`（§4.3 4対戦セル表・合格基準）
- **依存タスク**: `M14-WP3`, `M14-WP4`
- **実装担当モデル**: Claude Opus 5.5 (`--model opus`)
- **監査担当モデル**: GPT-6.2 Sol（`M14-A2`、Codex復旧後に正式実施）

## 検証仕様（ロードマップ §4.3 準拠）
- `scripts/balance-research/m14-island-balance.ts` を作成（`searchSeedStart` と `holdoutSeedStart` を厳密分離）。
- **4対戦セル**（島2・島3それぞれで未接触ホールドアウト実行）：
  1. セル1：`mcts-fullinfo` vs `mcts-fullinfo`（無印ミラー、席交換 `N >= 100`）— スコア勝率 `S=(winsA+0.5*draws)/N` が `45.0%〜55.0%`（正規近似 95%CI 併記・`[35%, 65%]`逸脱なし）、`forcedCloseCount === 0`、全決着局（`Draw`含む）分母で即時3種各 `>= 12%`（かつ即時3種計分母で各 `>= 15%`）、`VpVictory + Draw <= 40%`、平均決着ターン 島2 `6.5〜9.5T` / 島3 `6.0〜9.0T`。
  2. セル2：`noisy-heuristic` vs `noisy-heuristic`（霧ON、無印ミラー、席交換 `N >= 500`）— `S` が `45.0%〜55.0%`（正規近似 95%CI 併記）、`forcedCloseCount === 0`、決着内訳記録。
  3. セル3：`noisy-heuristic` vs `noisy-heuristic`（霧ON、特化4文明各 vs 無印、席交換各 `N >= 100` 計 `400+`）— 各特化文明スコア勝率 `45.0%〜55.0%`（`±5pt` 以内）。
  4. セル4：`ismcts` vs `noisy-heuristic`（霧ON、席交換 `N >= 40`）— `ismcts` 側スコア勝率 `>= 50.0%`、`forcedCloseCount === 0`。
- **島1 決定論再現確認**：`astral_sanctuary` が `M10_RULE_CONFIG` と同条件・同シードで 100% 同一結果になることをスモーク確認。
- **メカニズム到達確認**：島2の橋梁初期道路経由勝利トレース、島3の `TerrainRegenerate` / `CaptureHeal` / 紋章獲得（上限超過は専用小型フィクスチャ可）の実勝敗トレースを確認。
- 確定値を `src/core/islands/{ferro-cogs,spore-veins}.ts` に反映し、`docs/reports/M14-islands-balance-report.md` と `docs/decisions/decision-log.md` に記録する。
