# M5a-T02 総括報告：TS コアのハイブリッド霧（T02a〜T02b）

- 実施日: 2026-12-03
- 結果: **完了**。src/ は T02b で無変更（テスト中にバグは見つからなかった）。formal/ の .qnt 18 本も無変更。

## 1. 内訳

| タスク | コミット | 内容 |
|---|---|---|
| M5a-T02a | 5412988 | observation.ts、fogEnabled、M4B_RULE_CONFIG、Engine 統合、core-m5a-fog.test.ts（27 件） |
| M5a-T02b | 本コミット | 7×7 実戦シナリオ、性質検査（非干渉性・対称性）、純粋性テスト更新 |

## 2. T02b で追加・更新したテスト

### tests/unit/core-m5a-rules.test.ts（新規・14 件）
- m5aInitialViewTest / m5aSymmetricInitialViewTest
- m5aPassStepRevealsOnlyPassedTileTest / m5aStopOneStepVsPassTwoStepsTest / m5aOneStepOutsideEnemyTest
- m5aRedarkCenterNoLeakTest
- m5aRangedTargetsInObservationTest / m5aNavigationSeaStayRevealsTest
- m5aEconomyAndSlotsHiddenTest / m5aEnemyActionsFilteredTest / m5aTechSpreadCapitalDefenseHiddenTest / m5aFinishRevealsAllTest
- m5aFogDisabledConfigsTest / m5aFogEnabledValidationTest

### tests/unit/core-m5a-property.test.ts（新規・8 件、fast-check 60〜120 run）
- m5aFogInvariantsPropertyTest / m5aFogMonotoneAndStalePropertyTest
- m5aNonInterferencePropertyTest / m5aNonInterferenceNegativeControlTest / m5aRedarkTamperPropertyTest
- m5aMirrorObservationPropertyTest / m5aMirrorInitialSymmetryTest / m5aMirrorCommandKeepsFogTest

### tests/unit/core-purity.test.ts（更新・1 件追加）
- M5a の観測モジュール observation.ts も走査対象に含まれ、全禁止 API がゼロ

## 3. 実測

- npm run typecheck、npm test（62 ファイル・2029 件）、npm run build はすべて終了コード 0。
- git diff --name-only formal/ src/ は空。tests/regressions/itf/ は .gitkeep のみ。

## 4. 実装上の注意（テストで判明した点）

- 非干渉性の改変では、視界外マスの owner を観測者の領有にしてはいけない（領有陸マスは視界に入り、観測が変わるため）。中立と相手領だけを入れ替える。
- 鏡映の比較では、スナップショットの harvestedThisTurn を除く。B の手番終了だけが解除するため（core-mirror の withoutHarvest と同じ扱い）。
- core-mirror.ts の mirrorState は初期4部隊だけを写す。徴兵部隊を含む性質検査では、property テスト内で全部隊を写す版を使った（ヘルパー本体は未変更）。
- 技術伝播は firstUnlockedTurn + 2 ターン後の手番終了で届く。

## 5. M5a-T03 への引き継ぎ

- 観測 API は projectObservation / projectEventsForPlayer。UI・AI は PlayerObservation だけを参照する。
- core-mirror.ts の mirrorState に徴兵部隊の写像を取り込む整理は未実施（必要なら T03 で）。
- MBT（F6 の ITF 突合）は T02 の範囲外。
