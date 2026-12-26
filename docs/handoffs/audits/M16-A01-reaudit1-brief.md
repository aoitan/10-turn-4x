# M16-A01 独立再監査ブリーフ（Pass 2 / 全8指摘解消確認）

- **対象ブランチ**: `m16`（基準コミット `cbb1f64` + 作業ツリー F11・監査修正一式）
- **元監査報告**: `docs/handoffs/audits/M16-A01-sol-report.md`（`REQUEST_CHANGES`：Blocker 0 / Major 4 / Minor 4 / Question 0）
- **監査担当**: Codex `gpt-6-luna`（局所・再監査、`read-only`）
- **報告先**: `docs/handoffs/audits/M16-A01-reaudit1-luna-report.md`
- **対象外（外部差分）**: `.mcp.json`、`AGENTS.md`、`GEMINI.md`

## 必須確認項目（全8指摘）

1. **`M16-A01-M01`（Major）**: `src/core/observation.ts` で攻撃元が非視界のとき `warPrepBonus` キー自体が省略され、近接・長距離の実戦闘イベントで戦支度あり/なしのキー集合・補正内訳が完全一致すること（`tests/unit/core-issue5-war-prep.test.ts`）。
2. **`M16-A01-M02`（Major）**: `formal/f11_war_prep_and_abilities.qnt` の `f11_war_prep_machine` が撃破を終端として全実行遷移に生存条件・手番交代・1手番1攻撃を課し、`tests/mbt/f11-conformance.test.ts` が移動力書戻しや撃破後キュー挿入を排除し、拒否ケース・終端 `Idle` を照合していること。
3. **`M16-A01-M03`（Major）**: `f11_fog_machine` で `enemyUnitPresent`・`attackerSeen`・`ruinsActor`・`projectedEnemyAttackWarPrepKeyPresent`・`forest_breaker` 有無差の第3世界がモデル化され、`tests/mbt/f11-conformance.test.ts` が人工イベントではなく実 `attackUnit` / `chooseRuinsReward` の前後状態と `projectEventsForPlayer` を照合していること（なお「キー有無が `(isFinished or attackerSeen) and warPrep > 0`」という実イベント仕様との整合確認も含む）。
4. **`M16-A01-M04`（Major）**: `src/web/controller.ts` の `setPlayerAbilities(..., { resetCivToNone: true })` / `applyCustomCivToApp` と `src/web/main.ts` により、A・B 両側で固定文明から装備 0 の「育てる文明」へ戻した際に文明 ID・初期技術・視界・リプレイの文明 ID が無印へ戻ること（`tests/unit/web-issue5-abilities-ui.test.ts`）。
5. **`M16-A01-m01`（Minor）**: `src/core/ai.ts` の従来評価経路が近接・長距離で自軍 `warPrepBonus` を反映し、撃破・反撃死境界の回帰テストがあること。
6. **`M16-A01-m02`（Minor）**: `src/core/civ-abilities.ts` の `nextItemSeq` および UID 数値部分が安全整数境界で復旧され、重複 UID が出ない回帰テストがあること。
7. **`M16-A01-m03`（Minor）**: `src/web/main.ts`・`src/web/screens.ts` で満杯保留ドロップが結果画面を閉じても保持・再表示され、選択完了まで出陣/再戦/やり直しをブロックすること（開発者ドロワー経路の残課題を未確認または Minor として扱う妥当性確認含む）。
8. **`M16-A01-m04`（Minor）**: `src/sim/ismcts.ts` が `s.playerAbilities` を費用計算へ渡し、`arcane_archive` / `field_logistics` の軽減後ちょうどと 1 不足の回帰テストがあること。

## 必須チェック（Neon 側で修正後に実行済みの実測値）
- `npm run typecheck`: PASS
- `npm run build`: PASS
- `npm test`（`pretest` 全トレース再生成含む）: PASS（121/121 ファイル、3,817/3,817 テスト）
- `npm run formal:typecheck:f11` / `formal:test:f11`（7+1=8件） / `formal:simulate:f11`: PASS
- `npm run quint:verify:f11`: PASS（7/7、`f11-tlc-war-prep` 2,459生成/1,743重複除外/深さ8、`f11-tlc-fog` 1,536生成/1,024重複除外/深さ2、全 `queued=0`、5証人固定フィクスチャ一致、凍結 24 本不一致 0、`SANY*` 新規 0）
- `npm run mbt:f11:fresh`: PASS（6/6、5証人+fresh 48トレース再生）
- `npm run mbt:f9:fresh`: PASS（37/37、480トレース再生）

## 出力形式
日本語 Markdown で、全 8 指摘ごとの判定（解消 / 未解消 / 一部解消）と根拠（ファイル・行番号）、新規回帰や残存指摘（`Blocker` / `Major` / `Minor` / `Question`）、未確認項目、最終件数（Blocker / Major / Minor / Question）、総合判定（`APPROVE` または `REQUEST_CHANGES`）を返すこと。
