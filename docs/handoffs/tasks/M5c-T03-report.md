# M5c-T03 完了報告：F7 ITF-MBT 照合・Witness 再生・専用ミュータント

- 実施日: 2026-12-05
- 担当: Claude Code（Opus 5.5）
- ブランチ: m5c（push はしていない）
- 結果: **完了**。
- formal/ 配下 20 本の .qnt は変えていない。20 本すべてで、HEAD の内容と作業後のファイルの SHA-256 が一致した。
- src/core/・src/web/ は変えていない。照合で TS コアのバグは見つからなかった。
- tests/regressions/itf/ は .gitkeep のみ。ミュータント検査の回帰出力は mkdtempSync の一時ディレクトリに書き、afterAll で消す。
- 終了コード 0 を確認したもの:
  - npm run typecheck
  - npm run mbt:f7:fresh: 197 件（新規シード 235354249）
  - npm run mbt:f6:fresh: 196 件
  - npm test（pretest に mbt:f7:traces を連結済み）: 74 ファイル・2642 件
  - npm run build

## 1. 作ったもの・変えたもの

| ファイル | 内容 |
|---|---|
| tests/mbt/models/f7_ruins_choice_mbt.qnt | 新規。quint run --mbt 専用のガイド付きモデル（TLC・TLA+ 変換はしない）。f7_ruins_choice.qnt を import する。インスタンスは 3 つ: f7_choice_mbt（f7_mbt と同じ定数）、f7_choice_mbt_nofog（FOG_ENABLED = false）、f7_choice_mbt_nochoice（RUINS_CHOICE_ENABLED = false）。台本 step は multiStep（同一手番の 2 遺跡、行動枠を使い切り、昇順に連続選択し、経済勝利で決着）、recaptureStep（B 側の選択の秘匿と、探索済み遺跡の再領有）、mixedStep（徴兵の不発と戦闘技術の解禁を選択フェーズに混ぜ、行動枠 0 で選択）、publicStep、immediateStep。探索 step は skirmishStep |
| scripts/generate-f7-traces.mjs | 新規。固定シードで artifacts/m5c-traces（f7_mbt 50 本、seed 20261205）と artifacts/m5c-choice-traces（台本 5 本・探索 30 本・霧なし 10 本・選択なし 10 本、seed 20261206）を作る。--fresh では artifacts/m5c-fresh-traces を作り、F7_SEED に対応する。出力先は先に消す。本数と状態数（--max-steps=50）を確かめてから seed.json を書く |
| package.json | mbt:f7:traces と mbt:f7:fresh を追加。pretest の末尾に mbt:f7:traces を連結 |
| tests/mbt/f7-model.ts | 新規。F7_MODEL_CONFIG（F6 の照合設定に ruinsChoiceEnabled と候補数 1 を足したもの）、BOARD_F7_FALL（初期の領有と配置）、F7_INSTANCES（f7_mbt、Witness 3 つ、ガイド 3 つ）、HIDDEN_PHASE_VIEW、候補、f7MachineParamsOf |
| tests/mbt/f7-state-projection.ts | 新規。コア 18 項目、霧の 3 変数、f7Phase、pendingRuinsChoices、観測の選択フェーズの部分（phase・hasPendingChoice・pendingTile・candidateCount・candidates）を厳密に射影する。TS の RuinsRewardChoice は、モデルでは phase = PlayerTurn と f7Phase に分けて写す。checkF7ObservationExtensions は、霧ありの進行中なら相手側の phase が PlayerTurn で pendingRuinsChoice が null、手番側なら先頭の保留が部隊 ID と候補まで一致することを確かめる |
| tests/mbt/f7-replay-runner.ts | 新規。CORE_F7_ENGINE（chooseRuinsReward・applyCommand・endPlayerTurn・projectObservation・projectEventsForPlayer、盤面指定の createInitialState）。--mbt の操作名は F7_ACTION_ALIASES で読み替え、nondetPicks からは操作の引数だけを読む。TLC の反例は classifyF7Transitions で操作に変える（capture は手番終了、choose は報酬選択）。選択フェーズ中にモデルが許すのは ChooseRuinsReward(0) だけで、TS 側も他の全操作を拒否することを毎ステップ照合する。要約は、① だけのステップ、キューが残る選択、最後の選択に分けて組み立てる。f7EventLeaks は F6 の検査に、RuinsRewardOffered の相手への漏洩の検出を足したもの |
| tests/mbt/f7-coverage.ts | 新規。必須事象 25 種を、トレースごとに重複を除いて集計する |
| tests/mbt/f7-witness-set.ts | 新規。W7-01〜W7-05 が揃っていること、独立チェッカーで確認できること、TS で全ステップが一致することを確かめる。さらに反例ごとの到達状態と必須イベントを確かめる |
| tests/mbt/helpers/f7-engine-mutations.ts | 新規。専用ミュータント 19 種（タスク定義書の 16 種に noFogHidesPhase・pendingTileShowsQueueTail・choiceIgnoresRewardTreasury を加えた） |

## 2. TDD の経過

- **Red**: 先に f7-model.test.ts と f7-conformance.test.ts を書いた。実行すると、参照先のモジュール（f7-model.ts など）がないため 2 ファイルとも失敗した（Tests no tests）。
- **Green の途中で直したもの**:
  - ガイドモデルの引数名 to が Quint の組み込み名と衝突した。dest に改めた。
  - 操作名 PlanMelee の別名が漏れていた。
  - Witness の到達状態の判定で、null（合格）を ?? が不合格の文言に置き換えていた。
  - recaptureOffersRuinsAgain が選択なしのトレースで先に資金差として検出され、想定と違う evidence になった。選択ありの設定のときだけ壊すようにした。
- **Refactor**: itf-parser の import をまとめた。

## 3. 結果の要点

- 素の f7_mbt（固定シード 50 本）でも 19 本が選択フェーズに入った。行動枠 0 の選択と、技術・徴兵と選択フェーズの混在も起きた。
- 補完トレースで以下を補った。
  - 2 遺跡の昇順連続選択
  - 再領有
  - 選択の後の決着と全公開
  - 霧なしの公開
  - 選択なしの即時探索
- 選択の完遂時の自動回復は 4 回起きたので、必須事象に含めた。
- ミュータント 19 種はすべて検出された。どれも想定の evidence（.phase・hasPendingChoice・pendingTile・remainingSlots・許可操作の差・f7Phase・pendingRuinsChoices・treasury・RuinsRewardOffered・イベントフィルタ）を含む差分として捕まった。

## 4. 残る制約・次回確認すること

- 候補は 1 種・候補数 1 なので、choiceIndex は 0 だけを照合している。候補数 2 以上の抽選（乱数を消費する経路）は形式モデルにない。
- 自動回復が起きるのは探索 step だけ。台本では起こしていない。
- generate-f7-traces は約 80 秒かかり、pretest が同じだけ長くなった。

## 5. 追加・更新したテスト

### tests/mbt/f7-model.test.ts（新規・18 件。it.each の展開を含む）

f7BoardSourceTest、f7FallBoardSourceTest、f7ModelConfigSourceTest、f7CandidatesSourceTest、f7PhaseSourceTest、f7InstanceSourceTest（7 インスタンス）、f7GuidedInstancesTest、f7InitialProjectionTest、f7ChoicePhaseProjectionTest、f7ChoiceProjectionStrictTest、f7ObservationExtensionsTest、f7EventLeakCheckTest

### tests/mbt/f7-conformance.test.ts（新規・固定 146 件、F7_FRESH=1 で 197 件）

f7TraceSetTest、f7MbtConformanceTest、f7ChoiceTraceSetTest、f7ChoiceConformanceTest、f7WitnessFixtureSetTest、f7WitnessSetAcceptanceTest、f7WitnessGeneratedSyncTest、f7WitnessMissingTest、f7WitnessEventMissingTest、f7WitnessStepCountTest、f7WitnessConformanceTest、f7CoverageTest、f7PinnedCoverageTest、f7MutationCountTest、f7MutationDetectedTest（19 種）、f7RegressionDirCleanTest
