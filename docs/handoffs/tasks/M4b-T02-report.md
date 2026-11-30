# M4b-T02 総括レポート（TS コア: 型・ルール・解決・テスト・純粋性）

M4b-T02a〜T02c の総括。各サブタスクの詳細は M4b-T02a-report.md と M4b-T02b-report.md を参照する。

## サブタスクの要約
- T02a: 技術型（TechId・TECH_IDS・SPREADABLE_TECHS）、M4b の RuleConfig 17 キー、イベント、距離 2 グラフを追加した。
- T02b: 技術解禁・伝播・追加研究・科学勝利・長距離攻撃の TS コア（Rules / Resolver / Engine）を実装した。既定設定を M4b にし、M4A・M3 プリセットは不変とした。
- T02c: 7×7 実戦シナリオ、17 キーの伝播検証、fast-check の性質検査、純粋性テストを追加した。src/ は変更していない。

## T02c で追加・更新したテスト
- tests/unit/core-m4b-rules.test.ts（新規 29 件）: combatUnlockTest、combatUnlockDefenseBuildTest、combatCapitalAlreadyDefendedTest、combatCapitalNotOwnedTest、rangedOverMountainTest、rangedKillNoEntryTest、rangedOverSeaWithoutNavigationTest、rangedWithoutCombatTest、rangedDefenseReductionMinOneTest、rangedCounterAttackerTerrainTest、rangedLethalCounterTest、navigationBeforeUnlockTest、navigationAfterUnlockTest、seaPassableToggleTest、domesticFacilityBonusTest、domesticFacilityBonusKeyTest、domesticFirstArrivalUnchangedTest、techSpreadTest、techSpreadCapitalLostTest、techSpreadNoMedievalTest、researchSuccessTest、researchFumbleTest、researchDeterministicTest、researchRejectTest、medievalPrerequisiteTest、medievalScienceVictoryTest、vpPerTechTest、m4aCompatTest、m3CompatTest。
- tests/unit/core-m4b-ruleset-propagation.test.ts（新規 19 件）: M4b の 17 キーを 1 キー 1 テストで確認（techEnabled から vpPerTech まで）。加えて、17 キーの網羅一致と、不正値の RangeError 拒否。
- tests/unit/core-m4b-property.test.ts（新規 7 件）: 既定設定の不変条件、無作為上書き設定の不変条件と決着後の全操作拒否、探索の非空虚性、対称盤面の確認、初期状態の鏡映一致、手番中操作の鏡映対称、Combat 解禁の鏡映一致。
- tests/unit/core-purity.test.ts（更新）: M4b 関連モジュールの走査対象確認と、乱数源が rng.ts の決定論 PRNG だけであることの明示アサートを追加。
- tests/unit/helpers/m4b-craft.ts（新規）: 技術・世界初解禁ターン・ターンを書き換える補助。

## 性質検査で調整した点（実装の不具合ではない）
- 科学勝利で決着した操作は maxSlotsThisTurn が手番中不変の対象外にした（決着後は値が正規化される）。
- 追加研究のイベント名は AdditionalResearchCompleted。

## 検証結果
- npm run typecheck、npm test、npm run build を実行した。typecheck は終了コード 0、npm test は 53 ファイル・1702 テスト緑で終了コード 0、build は終了コード 0。
- formal/ は無変更。tests/regressions/itf/ は .gitkeep のみ。
- 初回の npm test で m3-quint-suite の stopWaitsForCloseTest が 1 回だけ失敗した（子プロセス停止の時間下限 250ms を下回る、時間依存の不安定テスト）。今回の変更とは無関係で、再実行で確認した。

## M4b-T03 への引き継ぎ
- TS コアの公開面は engine.ts のみ。unlockTech / rangedAttackUnit / additionalResearch と検証関数が揃っている。
- TechSpread は PlayerTurnEnded → TurnAdvanced → TechSpread の順で、turn は終了した手番のターン。
- F5 の MBT 照合は M4b-T03 で行う。F4 MBT は M4A_RULE_CONFIG 基準のまま。
- 追加研究の PRNG は 1 回進む。長距離攻撃は進めない。
