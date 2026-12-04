# M5c-T02 完了報告：TS コア・遺跡の選択式報酬フレームワーク・観測射影の秘匿・AI フック・非干渉検証

- 実施日: 2026-12-05
- 担当: Claude Code（Opus 5.5）
- ブランチ: m5c（push はしていない）
- 結果: **完了**。
- formal/ 配下 20 本の .qnt（既存 18 本と M5c-T01 の f7 2 本）は変えていない。作業前後の SHA-256 は 20 本すべて一致した。
- tests/regressions/itf/ は .gitkeep のみ。
  - 途中の失敗実行で生成された未追跡の回帰出力は削除した。
- 終了コード 0 を確認したもの:
  - npm run typecheck
  - npx vitest run（core-m5c・core-m5b・core-m5a・core-m4a・core-m4b の全ユニット、core-purity、messages）: 19 ファイル・501 件
  - npm run mbt:f6:fresh: 196 件
  - npm test（pretest の形式シミュレーションとトレース生成を含む）: 72 ファイル・2478 件
  - npm run build

## 1. 作ったもの・変えたもの

| ファイル | 内容 |
|---|---|
| src/core/types.ts・ruleset.ts・events.ts・validation.ts・resolver.ts | 前回の途中変更を引き継いだ。内容は Phase に RuinsRewardChoice、報酬の型、ChooseRuinsReward、InvalidRuinsChoice、M5A_RULE_CONFIG と DEFAULT_RULE_CONFIG の更新、RuinsRewardOffered、pendingRuinsChoices、validateChooseRuinsReward、手番終了の ① だけで選択フェーズへ入る処理、resolveChooseRuinsReward、②〜⑧ の共通化 finalizeEndPlayerTurn。今回は resolver の定数の位置だけを整えた |
| src/core/ruins.ts | 新規（前回の途中変更を引き継いだ）。候補プール getRuinsRewardPool、抽選 drawRuinsCandidates（プールが候補数以下なら乱数を消費しない）、効果の適用 applyRuinsRewardOption |
| src/core/engine.ts | 初期状態に空の pendingRuinsChoices を追加。chooseRuinsReward を追加し、applyCommand で ChooseRuinsReward を振り分ける。ruins.ts の公開型と関数、M5A_RULE_CONFIG、validateChooseRuinsReward、scoreRuinsRewardOption、報酬の型を re-export |
| src/core/observation.ts | PlayerObservation に pendingRuinsChoice を追加。全公開か手番側には phase と先頭の保留を真値で返す。霧ありの進行中の相手には phase を PlayerTurn にし、保留を null にする（M5c-03）。isEventObservableBy では、RuinsRewardOffered を提示を受けた勢力にだけ見せる（God・霧なし・決着後は全公開） |
| src/core/ai.ts | scoreRuinsRewardOption を追加（balanced・aggressive・science）。資金は行動枠閾値への到達、科学は次の技術と中世への到達、回復は探索部隊の不足 HP まで、タグは小さな加点として評価する。未知のフィールドと不正値は 0 として扱う。選択フェーズでは decideAiCommand が全候補を評価し、評価点の降順、option.id の昇順、choiceIndex の昇順で選ぶ。候補が 0 件なら choiceIndex 0 |
| src/core/ai-runner.ts | 選択フェーズも AI の手番に含める。拒否時のフォールバックと上限時の締めは、選択フェーズでは ChooseRuinsReward（choiceIndex 0）、手番中では EndPlayerTurn。runAiTurn と simulateAiMatch は、手番終了で入った選択フェーズを同じ手番として完了まで進める（M5c-04 の停止性） |
| src/web/messages.ts・docs/glossary.md | InvalidRuinsChoice の拒否文言と RuinsRewardOffered の仮文言を追加。RuinsExplored は rewardId があるときだけ「報酬」を添える。用語集の拒否理由表とイベント一覧を 29 種・21 種へ更新した。UI パネルは M5c-T04 で扱う |
| tests/mbt/state-projection.ts・f4-・f5-・f6-state-projection.ts | pendingRuinsChoices をエンジン専用の項目として落とす。選択フェーズの状態と保留の残る状態は、不正状態として明示的に拒否する |
| tests/mbt/f6-model.ts・f6-model.test.ts | F6 の照合設定を M5A_RULE_CONFIG 基準（ruinsChoiceEnabled = false）として検証するよう更新。DEFAULT は ruinsChoiceEnabled = true |

## 2. TDD の経過

- **Red**: 作業開始時の typecheck で以下が未実装だったことを確認した。
  - 新規テスト 2 本が参照する engine の export（chooseRuinsReward・drawRuinsCandidates・scoreRuinsRewardOption・validateChooseRuinsReward・M5A_RULE_CONFIG）
  - PlayerObservation.pendingRuinsChoice
  - messages の網羅
- **Green**: engine、observation、ai、ai-runner、messages の順に実装し、M5c の 55 件を通した。
- **非干渉テストの反例**: ruinsNonInterferenceTest で反例が 1 件出た。原因はテスト側の差し替え（視界外のマスの所有者を B にする）が、B 自身の領有を変えていたことだった。B の領有は B の視界を正当に広げる B の情報で、秘匿対象ではない。そこで差し替える所有者を A か中立に限定した。実装の漏れではない。
- **後から追加した項目の Red**: 次の項目は、実装を一時的に壊して Red を確認し、元に戻して Green を確認した。
  - core-purity の追加 2 件
  - messages の追加 1 件
  - MBT 射影ガードの 3 件
- **Refactor**: resolver の定数 NO_PENDING を型定義の後へ移した。

## 3. 既存テストの整合（意図の判断）

- **M5c 以前の挙動を検査するテスト**（M4b の操作列の性質、M5a の霧の単体テスト）は、設定を M5A_RULE_CONFIG に固定した。既定の遺跡選択によって検査の意図が変わらないようにするためである。
- **既定設定のまま M5c を含めて検査するテスト**（M5a の観測性質、M5b の AI 性質）は、合法手の生成が選択フェーズで ChooseRuinsReward を返すようにした。
  - これにより、M5a の観測不変条件と M5b の非干渉性を選択フェーズでも検査できる。
  - 鏡映補助の mirrorState は、選択待ちの部隊 ID とマスも鏡映する。
- 拒否理由とイベント種別の件数を検査するテストを、29 種・21 種へ更新した。

## 4. 確認した性質の要点

- 候補 1 件の既定設定では rngState を 1 ビットも消費しない。選択後の最終状態は、選択なしの即時適用と一致する（ruinsChoiceEquivalenceTest・ruinsChoiceRngInvariantPropertyTest）。
- 選択フェーズでは次のことを確認した。
  - 行動枠 0 でも入れて、行動枠を消費しない。
  - 他の 8 操作はすべて WrongPhase で拒否する。
  - 範囲外・非整数の choiceIndex は InvalidRuinsChoice で拒否する。
  - 2 遺跡は部隊 ID 順のキューで処理する。
  - 探索済みの遺跡は再提示しない。
  - 首都陥落と経済勝利は最後の選択の後に判定する。
- 霧ありの進行中は、非手番側の観測・AI 入力・AI 決定が、次の差し替えに対してバイト単位で同一だった。
  - 提示候補、保留キュー、視界外のマス、手番側の経済と遺跡数、乱数状態
  - 逆対照として、決着後と霧なしでは差が出る。
- AI 対 AI の対局は、4×5 と 7×7 の 9 組すべてで、選択フェーズを挟んでフォールバック 0 回のまま完走した。7×7 では選択フェーズが実際に発生した。

## 5. 追加・更新テスト一覧

- 新規 tests/unit/core-m5c-ruins-choice.test.ts（49 件）:
  - 設定・抽選: ruinsConfigPresetTest、ruinsConfigValidationTest、ruinsTypesTest、ruinsPoolTest、ruinsApplyOptionTest、drawNoConsumeTest、drawDeterministicTest
  - 選択フェーズ: ruinsChoiceEnterTest、ruinsChoiceZeroSlotTest、ruinsChoiceRejectsOthersTest、ruinsChoiceInvalidIndexTest、ruinsChooseCompletesTurnTest、ruinsChoiceEquivalenceTest、ruinsMultiQueueTest、ruinsRecaptureNoRewardTest、ruinsChoiceDisabledTest、ruinsCapitalFallOrderTest、ruinsEconomicVictoryOrderTest
  - 観測・秘匿: ruinsObservationActiveTest、ruinsObservationHiddenTest、ruinsObservationNoFogTest、ruinsEventSecrecyTest、ruinsFinishedDisclosureTest
  - AI: aiScoreRuinsOptionTest、aiScoreProfileTest、aiChooseRuinsDecisionTest、aiChooseRuinsTieBreakTest、aiStepChoosesRuinsTest、aiRunTurnThroughChoiceTest、aiRunTurnForcedEndThroughChoiceTest、aiMatchWithRuinsChoiceTest（18 組）、aiMatchRuinsChoiceObservedTest
- 新規 tests/unit/core-m5c-property.test.ts（6 件）: ruinsNonInterferenceTest、ruinsNonInterferenceFinishedControlTest、ruinsNonInterferenceNoFogControlTest、drawNoConsumePropertyTest、drawDeterministicPropertyTest、ruinsChoiceRngInvariantPropertyTest
- 新規 tests/mbt/m5c-projection-guard.test.ts（3 件）: ruinsChoiceProjectionRejectF0F4Test、ruinsChoiceProjectionRejectF5Test、ruinsChoiceProjectionRejectF6Test
- 追加 tests/unit/core-purity.test.ts: ruinsPurityTest、aiRuinsNoCheatTest
- 追加 tests/unit/messages.test.ts: ruinsRewardMessagesTest
- 更新 tests/unit/messages.test.ts: allReasonsTest（29 種）、allRejectionReasonsTest（29 種）、allEvents21Test（旧 allEvents20Test）、allEventKindsTest の EVENTS に RuinsRewardOffered を追加
- 更新 tests/unit/web-m4b-messages.test.ts: glossaryAllReasonsEventsTest（29 種・21 種）
- 更新 tests/unit/core-m4a-types-map-rng.test.ts・core-m4b-types-map-ruleset.test.ts・core-t02a-types-ruleset.test.ts: 拒否理由 29 種とイベント 21 種の件数、M5A_RULE_CONFIG と DEFAULT_RULE_CONFIG の関係
- 更新 tests/unit/core-m5a-fog.test.ts: fogConfigPresetTest（M5A 基準）。init を M5A_RULE_CONFIG 基準にした（endTurnRevealsArrivalNeighborsTest、newlyRecruitedHiddenOnExploredTest などが M5c 以前の意図で通る）
- 更新 tests/unit/core-m5b-ai.test.ts: aiRunTurnEndsTurnTest（手番終了の後、提示数と同じ回数の ChooseRuinsReward が続く）
- 更新 tests/unit/core-m4b-property.test.ts: M4b の 2 性質を M5A_RULE_CONFIG 基準にした。mirrorCommand は ChooseRuinsReward に対応した
- 更新 tests/unit/core-m4a-property.test.ts: mirrorCommand を ChooseRuinsReward に対応した
- 更新 tests/unit/core-m5a-property.test.ts・core-m5b-ai-property.test.ts: 合法手の生成と鏡映の操作を選択フェーズに対応した
- 更新 tests/unit/helpers/core-mirror.ts: mirrorState が pendingRuinsChoices を鏡映する
- 更新 tests/mbt/state-projection.test.ts: engineKeysTest（エンジン専用の項目に pendingRuinsChoices を追加）
- 更新 tests/mbt/f6-model.test.ts: f6ModelConfigSourceTest（M5A_RULE_CONFIG 基準・ruinsChoiceEnabled = false）

## 6. 残件・次回確認すること

- UI の報酬選択パネルは M5c-T04 で実装する。RuinsRewardOffered の文言は仮のもの。
- 候補プールは 1 種だけである。複数候補（pool.length > count）の抽選は単体テストと性質テストで決定論を確かめた。エンジンを通した対局では未検証なので、候補を追加するときに確認する。
- 選択フェーズ（F7）の MBT 照合（F7 の ITF と TS の照合）は、このタスクの範囲外。F0・F4・F5・F6 の射影は選択フェーズを不正状態として拒否するところまでにした。
