# M5c-T01 完了報告：形式モデル F7（遺跡の選択式報酬フレームワーク）・Witness W7-01〜W7-05・M5c スイート

- 実施日: 2026-12-05
- 担当: Claude Code（Opus 5.5）
- ブランチ: m5c（push はしていない）
- 結果: **完了**。
  - npm run quint:verify:m5c は **19/19 件が期待どおり**（TLC 全探索6・TLC 負例8・Witness 5、直列で検査の所要合計 11.9 分、うち TLC 全探索・負例 8.8 分、実時間 12 分 19 秒）。
  - OS の TMPDIR の SANY* は前後とも 1131 件で、**新規 0 件**。
  - docs/handoffs/reports/m5c-verification.md を自動生成した。
- 既存 18 本（M1〜M5a）の .qnt は変えていない。
  - SHA-256 は docs/handoffs/reports/m5a-verification.md の表と 18 本すべて一致（スイートの照合と単体テスト existingQntHashTest の両方で確認）。
- tests/regressions/itf/ は .gitkeep のみ。
- 終了コード 0 を確認したもの: npm run typecheck、formal:typecheck:f7、formal:test:f7、formal:simulate:f7、quint:verify:m5c、quint:check、vitest（f7-ruins-choice-witness と tlc-trace-to-itf の2ファイル・65 件）、npm test、npm run build。

## 1. 作ったもの・変えたもの

| ファイル | 内容 |
|---|---|
| formal/f7_ruins_choice.qnt | 新規。f7_types（F6 の霧の型と純粋関数の写し、F7Phase・F7RuinsOption・F7PendingRuinsChoice・F7Observation・F7Bug、候補プールと drawRuinsCandidates、相手側の観測の正規化 phaseViewOf、キュー ruinsQueueOf、BOARD_F7_FALL、F7_MODEL_CONFIG）、f7_rules（状態を持たない型と遷移の検査: captureOk・chooseOk・endOk・transition7Ok・fogTransition7Ok など）、f7_machine（F6 の遷移に選択フェーズを加えた機械・P7-01〜P7-04・propF7Transitions・壊れたステップ stepF7…4種）、インスタンス7（f7_mbt と TLC 全探索6） |
| formal/witnesses/f7_witnesses.qnt | 新規。W7-01〜W7-05 の否定の不変条件とガイド付き step、正例・負例の run テスト。インスタンス f7_witnesses_main・f7_witnesses_fall・f7_witnesses_nochoice |
| scripts/f7-ruins-choice-witness.mjs | 新規。独立チェッカー。補助変数を読まず、1次変数（観測18・霧3・選択2）だけから遷移を分類し直し、W7-01〜W7-05 の正例を受理し偽造を拒否する |
| scripts/m5c-checks.mjs | 新規。検査一覧19件、parseF7Instances、換算表 renderM5cStepTable、既存 18 本の一覧 |
| scripts/run-m5c-quint-suite.mjs | 新規。formal-checks.mjs の runChecksSerially で直列実行し、レポートを生成。SANY* の増加・既存 18 本の SHA-256・tests/regressions/itf/ を確かめ、どれかが崩れれば終了コード1 |
| scripts/tlc-trace-to-itf.mjs | convertF7TlcTraceToItf（27変数。Quint の List は ITF の配列）と単体テスト用の convertF7PendingForTest を追記。既存の変換器は変えていない |
| tests/unit/f7-ruins-choice-witness.test.ts・tests/unit/helpers/f7-itf-builder.ts | 新規（§6） |
| tests/mbt/fixtures/m5c-witnesses/W7-01..05.itf.json | TLC の最短反例の固定フィクスチャ（スイートが artifacts/m5c-witnesses と同期） |
| docs/handoffs/reports/m5c-verification.md | スイートの自動生成レポート |
| package.json | formal:typecheck:f7・formal:test:f7・formal:simulate:f7・quint:verify:m5c を追加し、quint:check に f7 を連結 |

### F7_MODEL_CONFIG と機械の定数

- F7_MODEL_CONFIG は F6_MODEL_CONFIG（= F5_MODEL_CONFIG）と同じ値（初期資金4・施設と徴兵の費用4・行動枠の閾値 6 と 12・遺跡の報酬 資金4 と科学4 など）。
- 機械の定数に RUINS_CHOICE_ENABLED（既定 true）と RUINS_CANDIDATE_COUNT（既定 1）を加えた。候補は classic_ruins_cache（資金4・科学4・回復0）の1件だけ。
- 状態は 27 変数: 観測18項目、霧3（explored・snapshots・observation）、選択2（f7Phase・pendingRuinsChoices）、補助4（lastAction・frozen・history・choiceLog）。

### 選択フェーズの実装の要点

- 手番終了の ① で未探索の遺跡を初回領有し、選択ありなら、① だけの1ステップで F7RuinsRewardChoice に入る。遺跡は未探索のまま、報酬も探索数も加えず、行動枠・手番・補給接続は変えない。
- 報酬選択は行動枠0。キューが残れば先頭を外して待つ。最後の選択のステップで ② 補給再計算〜⑧ 手番交代を完遂する。
- 候補1種は従来の遺跡報酬と同じ値なので、「① → 選択 → ②〜⑧」の合成は F6 の手番終了と同じコアになる。
  - 独立チェッカーは、最後の選択の後の状態を、① の前の状態からの F5 の手番終了とも照合する。
  - 単体テスト noChoiceEquivalenceTest でも、選択なしの即時経路と結果が一致することを確かめた。
- 選択フェーズ中は ③ 首都陥落と ② 補給再計算を保留する。そのためコア規則の写しのうち次の2点だけを、選択フェーズ中は検査しない。
  - P5-09 の「進行中なら首都は落ちていない」
  - P5-05 の補給接続の閉包
  - どちらも最後の選択のステップで計算し直し、propF7Transitions の endOk が遷移として検査する。

## 2. ADR-M5c-01: TLA+ 変換の文字列長の上限と、モデルの分け方

### 背景（実測）

- 最初の F7 は、F6 の f6_types を f6_hybrid_fog.qnt から import し、負例を F6 と同じく専用のインスタンス4本に分けていた。
- この形では、quint compile の TLA+ 変換が「RangeError: Invalid string length」で失敗した。
- Quint は、読み込んだファイルの全モジュールの全式について型表を JSON にする。そのため F5 と F6 の全インスタンスも型表に入る。
  - F5 だけを import した空のモジュールで 138 MB。
  - F6 のスイートで通っている f6_fog_move で 393 MB。
  - F7 の Witness では 482 MB になり、Apalache へ送る JSON が JavaScript の文字列長の上限を超えた。
  - インスタンス1本あたり約 23 MB だった。

### 決定

1. 霧の型と純粋関数は f6_hybrid_fog.qnt を import せず、同じ名前・同じ中身で f7_types に写す。F6 のファイルは変えない。
2. 状態を持たない型と遷移の検査（時相性質の本体）は f7_rules に置き、インスタンスごとに複製しない。
3. 負例は専用のインスタンスを作らない。
   - 各操作に引数 bug（F7Bug）を通し、f7_machine に壊れたステップ stepF7LeaksPhaseToOpponent・stepF7AllowsOtherActionInChoice・stepF7DoubleRuinsReward・stepF7ConsumesSlotOnChoice を定義した。
   - 全探索と同じ設定（f7_choice_move・f7_choice_multi）に --step で渡す。
4. TLA+ 変換で、action の中の val は展開されて式が膨らむ。そこで、手番終了・報酬選択の中間値は F6 と同じく nondet x = Set(v).oneOf() で束縛する。

### 結果（実測）

- Witness の変換の JSON は 396 MB になった（F6 の Witness と同程度）。
- 19 本すべてが変換・実行できた。

### 制約

- F7 の Witness の変換は、F6 と同じく文字列長の上限に近い。インスタンスを1本足すごとに約 23 MB 増える。
- インスタンスを増やす後続（M5c-T03 の MBT モデルなど）は、別ファイルに置くこと。
  - 別ファイルにしても、import するファイルの全モジュールが型表に入る点は変わらない。
  - そのため、f7_ruins_choice.qnt を import したうえでインスタンスを足す場合は、合計の大きさに注意する。
- 負例の P7-01 の不変条件では、残り行動枠0で選べなくなること（デッドロック）は検出しない。
  - 不変条件は bug に依らない形にしたため。
  - 代わりに、2遺跡キューの1件目の選択で行動枠が減ることを、P7-01（行動枠が選択フェーズに入ったときと違う）と時相性質の両方で検出する。
  - 選べなくなることは run テスト consumesSlotStuckTest で確かめた。

## 3. 首都陥落の順序（BOARD_F7_FALL）

- BOARD_2X6_F5 で首都陥落と遺跡踏破を同じ手番終了に重ねるには、3 ターン以上・4 部隊以上の操作が要る。この規模では全探索の状態数が大きくなりすぎる。
- そこで BOARD_F7_FALL を用意した。グラフ・地形・遺跡は BOARD_2X6_F5 と同じで、初期の領有と配置だけを変えた盤面。
  - A: 首都 0・1・8・10（A0@10・A1@8）。
  - B: 首都 11・4・7（B0@4・B1@7）。
- この盤面では、B1 が 7→1→0、B0 が 4→3 と動けば1手番で重なる。
- 独立チェッカーは、同じ盤面で F5 チェッカーの遷移の分類を使う（初期状態だけ置き換える）。

## 4. 検証結果（TLC 状態数・深さ・所要。m5c-verification.md より）

| ID | 期待 | 結果 | distinct | 深さ | 所要 |
|---|---|---|---:|---:|---|
| f7-tlc-choice-move | 成功 | OK | 2288 | 16 | 32.1 秒 |
| f7-tlc-choice-multi | 成功 | OK | 5126 | 20 | 40.8 秒 |
| f7-tlc-capital-fall | 成功 | OK | 3341 | 15 | 37.2 秒 |
| f7-tlc-ruins-recapture | 成功 | OK | 59603 | 22 | 82.5 秒 |
| f7-tlc-no-choice | 成功 | OK | 2119 | 14 | 33.3 秒 |
| f7-tlc-no-fog | 成功 | OK | 2288 | 16 | 32.4 秒 |
| f7-tlc-neg-leaks-phase-p03 / -temporal | 違反 | OK（12 / 13） | 47 / 41 | 6 / 6 | 31.3 / 31.6 秒 |
| f7-tlc-neg-other-action-p01 / -temporal | 違反 | OK（12 / 13） | 501 / 34 | 10 / 7 | 32.5 / 31.5 秒 |
| f7-tlc-neg-double-reward-p02 / -temporal | 違反 | OK（12 / 13） | 59 / 38 | 6 / 6 | 37.2 / 33.0 秒 |
| f7-tlc-neg-consumes-slot-p01 / -temporal | 違反 | OK（12 / 13） | 3294 / 3025 | 12 / 12 | 35.2 / 35.3 秒 |
| f7-witness-W7-01 | 違反 | OK | 105 | 7 | 37.5 秒 |
| f7-witness-W7-02 | 違反 | OK | 754 | 12 | 38.8 秒 |
| f7-witness-W7-03 | 違反 | OK | 11 | 4 | 37.0 秒 |
| f7-witness-W7-04 | 違反 | OK | 34 | 7 | 38.1 秒 |
| f7-witness-W7-05 | 違反 | OK | 8 | 4 | 37.7 秒 |

- 所要には、TLA+ 変換と JVM 起動の約 30 秒が含まれる。
- 全探索6本はどれも queue 0 で完走した。
- 意図的バグ4種は、どれも時相 propF7Transitions 単独でも、対応する P7 の不変条件単独でも違反になった。
- W7-02 の最短反例は、2件目の選択で ②〜⑧ を完遂した時点で ⑥ の経済勝利（A: 接続5マス・資金29）になる。「経済勝利直結の報酬との順序整合」の例にもなっている。

## 5. M5c-T02・M5c-T03 への引き継ぎ事項

- TS コア（M5c-T02）は、f7_machine の遷移に合わせる。
  - 選択フェーズに入るステップは ① だけ。遺跡は未探索のまま、報酬は加えず、先着収入は加える。行動枠・手番・補給接続は変えない。
  - キューは部隊 ID の標準順。
  - 最後の選択で ②〜⑧ を完遂する。
  - 選択フェーズ中は、③ 首都陥落の判定も保留する。首都が落ちた状態のまま進行中であってよい。
- 相手側の観測は F7PlayerTurn・保留なし・pendingTile は盤外・候補0 に正規化する。ただし ① の領有の変化は、相手の視界内のマスなら見える（F7 でも同じ）。
- 固定フィクスチャ tests/mbt/fixtures/m5c-witnesses/W7-01〜05 は、TS 側の MBT 再生の入力に使える。
- M5c-T03 の MBT は f7_mbt（3T・全6部隊・全操作）を基準にする。
  - quint run --mbt の nondetPicks には、手番終了・報酬選択の中間値の束縛（nondet）も載る。
  - 照合では、操作の引数だけを読むこと。
- §2 の制約のとおり、インスタンスを足すと TLA+ 変換が文字列長の上限に近づく。
- 全探索していない組み合わせ: 3 部隊以上の移動、技術・徴兵と選択フェーズの同時発生、回復つきの候補。
  - これらは f7_mbt のシミュレーションと M5c-T03 で補う。

## 6. 追加・更新したテスト

### tests/unit/f7-ruins-choice-witness.test.ts（60件。うち it.each 展開を含む）

- 一覧と設定: witnessListTest、variableSetTest、candidatePoolTest、initialChoiceTest、fallBoardInitialTest、instanceMatchesModelTest、unknownWitnessTest
- 選択フェーズの規則: classifyCaptureChooseTest、queueOrderTest、zeroSlotChoiceTest、choiceRejectsOtherOpsTest、phaseSecrecyTest、noChoiceEquivalenceTest、instanceRestrictionTest
- 正例: positiveTest（W7-01〜W7-05、it.each）、auxiliaryIgnoredTest、mbtKeysAllowedTest
- 負例: w01SlotsLeftTest、w02SingleRuinTest、w03NoChoiceTest、w04NoFallTest、w05ChoiceEnabledTest
- 偽造の拒否: phaseLeakForgedTest、pendingLeakForgedTest、slotConsumedForgedTest、doubleRewardForgedTest、immediateRewardForgedTest、otherActionInChoiceForgedTest、queueOrderForgedTest、finishHiddenForgedTest、coreRuleForgedTest
- 厳格デコード: duplicateKeyTest、missingVariableTest、extraFieldTest、unknownPhaseTagTest、initialStateForgedTest
- フィクスチャ: fixtureTest（W7-01〜W7-05、it.each）、fixtureSyncTest
- 生テキストと変換器: rawTextAcceptTest、rawDuplicateTurnTest、convertRejectsUnknownVarTest、convertRejectsMissingChoiceVarTest、convertPendingListTest
- スイート一覧: suiteListTest、suiteWitnessTest、suiteTemporalAloneTest、suiteInvariantNegativeTest、suiteCountTest、existingQntListTest、existingQntHashTest、stepTableTest、packageScriptsTest

### formal/f7_ruins_choice.qnt の run テスト（18件）

- f7_mbt: candidatesTest、singleChoiceTest、otherActionsRejectedTest、onlyChooseAcceptedTest、zeroSlotChoiceTest、multiRuinsQueueTest、turnLimitTest
- f7_choice_move: bChoiceHiddenTest、leaksPhaseIsRejectedTest、otherActionIsRejectedTest、doubleRewardIsRejectedTest
- f7_choice_multi: multiSlotsKeptTest、consumesSlotIsRejectedTest、consumesSlotStuckTest
- f7_capital_fall: capitalFallAfterChoiceTest
- f7_ruins_recapture: recaptureNoRewardTest
- f7_no_choice: immediateRewardTest
- f7_no_fog: publicPhaseTest

### formal/witnesses/f7_witnesses.qnt の run テスト（10件）

- w01Test、w01SlotsLeftNegativeTest
- w02Test、w02SingleNegativeTest
- w03Test、w03NoChoiceNegativeTest
- w04Test、w04NoFallNegativeTest
- w05Test、w05NoRuinsNegativeTest

## 7. TDD の順序

1. tests/unit/f7-ruins-choice-witness.test.ts と helpers/f7-itf-builder.ts を先に書いた。
2. 赤を確認した: チェッカーのモジュールがなく、テストファイルの読み込みで失敗（Tests no tests・1 failed）。
3. モデル（run テストを含む）・チェッカー・変換器・スイートを実装した。
4. フィクスチャ以外の 54 件が緑になった。
5. スイートで TLC の反例からフィクスチャを生成し、60 件すべてが緑になった。
