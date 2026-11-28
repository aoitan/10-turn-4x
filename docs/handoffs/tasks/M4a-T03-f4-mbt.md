# タスク指示書：M4a-T03（F4 MBT リプレイ照合・Witness 照合・ミューテーションテスト）

- **担当実装役**: Claude Code（**Opus 5.5**）
- **根拠**: [`docs/m4a-domestic-terrain-plan.md`](../../m4a-domestic-terrain-plan.md)、[`docs/handoffs/tasks/M4a-T01-report.md`](M4a-T01-report.md)（§6 換算表・§8 制約）
- **報告先**: [`docs/handoffs/tasks/M4a-T03-report.md`](M4a-T03-report.md)

---

## 0. 厳守事項（TDD・不変保護・回帰クリーン）

1. **`formal/` 配下の `.qnt` ファイルおよび `src/` 配下は原則変更しないこと**（もし照合の過程で `src/core/` の明確な不整合・バグが発見された場合は、`M4a-T03-report.md` に記録して是正し、関連単体テストも更新すること）。
2. **`src/core/` に MBT 専用のテストフックや条件分岐を混ぜないこと**。公開 API（`createInitialState`, `stepUnit`, `attackUnit`, `buildFacility`, `recruitUnit`, `endPlayerTurn`）だけを使う。
3. 既存の **M3 MBT（`npm run mbt:fresh` / `tests/mbt/f0-conformance.test.ts`）** を壊さずそのまま維持すること。
4. クリーンな `npm test` / `npm run mbt:f4:fresh` 完了後、`tests/regressions/itf/` には `.gitkeep` だけが残るようにすること（ミューテーション検出テストの検証時に作った回帰ファイルはテスト内で掃除、または一時確認）。
5. **コミット規約**: 日本語コミットメッセージ、バッククォート禁止、追加テスト列挙。

---

## 1. 実装対象

### 1) `scripts/generate-f4-traces.mjs`

- `scripts/generate-f0-traces.mjs` と同じ流儀で作成する：
  - `node scripts/generate-f4-traces.mjs`（`pretest` 用）：
    - 固定シード（例：`20261129`）で `formal/f4_domestic_combat.qnt` の `--main=f4_mbt --mbt --max-steps=40 --n-traces=50` を `artifacts/m4a-traces` へ生成（`seed.json` 記録）。
    - `M4a-T01-report.md` §8 の指摘どおり `f4_mbt` は接敵が少ないため、戦闘・地形バフ・防衛施設・会心のカバレッジを補う目的で `f4_two_turns`（または追加シード）の `--mbt` トレース群（例：20〜30本、`artifacts/m4a-combat-traces`）も固定シードで併せて生成し、固定セット全体で移動・攻撃・会心・建設・徴兵・不発・遺跡・主要決着が一通り起きることを確認すること。
  - `node scripts/generate-f4-traces.mjs --fresh`：
    - 上記に加えて毎回変わるシード（`F4_SEED` で指定可）の 50本を `artifacts/m4a-fresh-traces` へ生成（`seed.json` 記録）。

### 2) `tests/mbt/` の F4 リプレイ・射影・適合テスト

- 構成例：`tests/mbt/f4-state-projection.ts`, `tests/mbt/f4-replay-runner.ts`, `tests/mbt/f4-conformance.test.ts`（既存 `itf-parser.ts` を再利用・拡張可）。
- **`BOARD_2X6_F4` と `F4_MODEL_CONFIG` の照合**：
  - `formal/f4_domestic_combat.qnt` の `BOARD_2X6_F4` と `F4_MODEL_CONFIG`（`M4a-T01-report.md` §6 の換算表）を TS 側で定義し、ソースファイルの定数と一致することを単体テストで確かめること。
  - 単位は予備1体まで（`A0..A2`, `B0..B2`）とし、未配置（`!deployed`）は TS 側の `units` にまだ存在しない状態、配置済み（`deployed`）は TS 側の `units[id]` として射影して比較する。
- **非決定会心（`crit`）の整合**：
  - 形式モデルの `MeleeAttack` ステップにおける `crit`（`true` / `false`）選択は、`mbt::nondetPicks.crit`（または Witness のダメージ差分 `dealt`）から取得し、アダプター側でその 1 ステップの `config.critRatePercent` を `100` または `0`（`createRuleConfig({ ...baseConfig, critRatePercent: crit ? 100 : 0 })`）として通常エンジン `attackUnit` を呼ぶこと（`src/core/` にテスト用フラグを入れない）。
- **観測16項目の完全一致比較**：
  - `turn`, `activePlayer`, `phase`, `remainingSlots`, `maxSlotsThisTurn`, `status`, `winner`, `victoryReason`, `units`（位置・HP・MP・acted・hasMoved・visited・stationed・newlyRecruited・deployed）, `tiles`（所有・通行回数・道路・収穫・施設3種・遺跡探索済み）, `treasury`, `science`, `connectedTiles`, `defeatedEnemyCount`, `exploredRuinsCount`, `vpBreakdown` を毎ステップ完全一致で比較すること。
- **照合対象**：
  1. 固定シード `artifacts/m4a-traces` 50本 ＋ 戦闘補完 `artifacts/m4a-combat-traces`
  2. 新規シード `artifacts/m4a-fresh-traces` 50本（`F4_FRESH=1` で検証、通常 `npm test` でも存在する場合は実行可／`mbt:f4:fresh` で必ず実行）
  3. **Witness 8本（`W4-01`〜`W4-08`）** 全ステップ完全一致（`artifacts/m4a-witnesses` または固定フィクスチャ `tests/mbt/fixtures/m4a-witnesses`）
  4. **カバレッジ検査（空振り防止）**：再生したトレース＋Witness 群全体で、移動・近接攻撃・会心あり/なし・丘+1・森-1・防衛施設-1/最低1・防衛破壊・経済/科学施設生産・徴兵出現・徴兵不発・行動枠閾値増加・遺跡探索・資源・各決着事象が起きていること。
- **18種以上の M4a エンジンミュータント**：
  - M4a 新規規則を中心に 18種以上（例：`buildAfterMoveAllowed`, `buildOnNeutralLand`, `defenseSurvivesCapture`, `economicDestroyedOnCapture`, `doubleRuinsExplore`, `ruinsNoBonus`, `recruitActsSameTurn`, `recruitChargesOnMisfire`, `recruitAddsTraffic`, `slotsUpdateMidTurn`, `hillBonusOnMovedUnit`, `critOnCounterAttack`, `defenseAllowsZeroDamage`, `forestIgnored`, `firstArrivalIncludesFacility`, `capitalScienceMissing`, `vpIgnoresFacilities`, `enclaveResourceFullYield` 等）を用意し、すべてで不一致検出＆回帰ファイル保存ロジックが機能することを検証すること（ミューテーションテスト後に `tests/regressions/itf/` を掃除し `regressionDirCleanTest` で `.gitkeep` のみを確認）。

### 3) `package.json` 更新

- `"mbt:f4:traces": "node scripts/generate-f4-traces.mjs"`
- `"mbt:f4:fresh": "node scripts/generate-f4-traces.mjs --fresh && F4_FRESH=1 vitest run tests/mbt/f4-conformance.test.ts"`
- `"pretest"` に `npm run mbt:f4:traces` を連結する（`npm run formal:simulate && npm run formal:simulate:poc && npm run mbt:traces && npm run mbt:f4:traces`）。

---

## 2. 完了条件・検証コマンド

1. `npm run typecheck && npm run quint:check && npm test && npm run mbt:fresh && npm run mbt:f4:fresh && npm run build`（すべて exit 0）
2. `tests/regressions/itf/` は `.gitkeep` のみ、`formal/*.qnt` 無変更
3. [`docs/handoffs/tasks/M4a-T03-report.md`](M4a-T03-report.md) を作成し、日本語（バッククォート禁止・追加テスト列挙）でコミットすること
