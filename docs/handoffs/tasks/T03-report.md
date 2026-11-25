# T03 完了報告：F1 の ITF リプレイ照合

- 実施日: 2026-11-25
- 担当: Claude Code (Opus 5.5)
- ブランチ: `task/T03-f1-itf-mbt`（`main` への統合・push はしていない）
- 結果: **受け入れ条件1〜6を満たした。F1 の ITF とエンジンの不一致は0件**。`src/core/`・`formal/`・既存テストは変更していない
- 生ログ: `artifacts/acceptance-t03/`（Git管理対象外。このマシンにだけ残る）

確認してほしい点（詳細は7節）:

1. **Witness 12本は、T01 報告 §5 に書かれた反例とは別の反例だった**（T01 報告のあとに作り直されている）。
2. **`quint:verify:all` を実行すると、次の `npm test` が落ちる見込み**。指示どおり入れた「artifacts/witnesses とフィクスチャの内容一致」が、反例の作り直しで崩れるため。
3. トレース生成は約3秒で、指示の目安（1〜2秒）を超えたが `pretest` に入れた。

## 1. 受け入れ条件

| # | 条件 | 結果 |
|---|---|---|
| 1 | `npm run typecheck` | 終了コード0 |
| 2 | `rm -rf artifacts/f1-traces` 後の `npm test` | 終了コード0。23ファイル・646件すべて成功（既存370件＋新規276件） |
| 2 | 補足: `artifacts/` のない別クローンでの `npm test` | 終了コード0。621件成功・25件スキップ（手元の `artifacts/witnesses` を見るテストだけ） |
| 3 | `npm run mbt:fresh` | 終了コード0。一列100本・2×4 40本（固定シードと新規シード、各50本・20本）を生成し全ステップ一致、235件成功。新規シードは5種で確認（833653627、1783842742、1、2、3） |
| 4 | Witness 12本 | フィクスチャ・`artifacts/witnesses` とも12本すべて全ステップ一致。内容も一致 |
| 5 | ミューテーションの検出と保存 | 33種すべて検出。検出した全件で元ITFと差分JSONが保存され、保存したITFだけから同じ不一致を再現 |
| 6 | 報告と作業ツリー | 本書。`tests/regressions/itf/` は `.gitkeep` だけ |

## 2. 変更・追加ファイル

| ファイル | 内容 |
|---|---|
| `tests/mbt/itf-parser.ts` | `asList`・`asIntMap`・`localVariables`（最後の `::` より後ろで引く。名前の衝突とモジュールの混在は例外）を追加 |
| `tests/mbt/state-projection.ts`（新規） | エンジンと ITF を同じ正規化表現へ写す。差分の列挙 |
| `tests/mbt/replay-runner.ts`（新規） | 2種類のトレースの再生、不一致の保存 |
| `tests/mbt/helpers/engine-mutations.ts`（新規） | 故意に壊したエンジン33種 |
| `tests/mbt/{itf-parser,state-projection,replay-runner,f1-conformance}.test.ts`（新規） | 7・51・55・163件 |
| `tests/mbt/fixtures/witnesses/`（新規） | Witness 反例12本 |
| `tests/regressions/itf/.gitkeep`（新規） | 不一致の保存先 |
| `scripts/generate-f1-traces.mjs`（新規） | トレース生成。2〜4本の `quint run` を並列に実行し、本数が違えば失敗する |
| `package.json` | `mbt:traces`・`mbt:fresh` を追加、`pretest` に `mbt:traces` を追加 |
| `README.md` | コマンドの行と、照合の説明（指示書の成果物には明記なし） |

コミット（TDD は Red → Green の組。すべて日本語・バッククォートなし・追加テストを列挙）:

- `1cb1bc1` T01で検証済みのWitness反例ITF12本を固定フィクスチャとして配置（T03）
- `b0f6904` ITFの変数名解決と状態射影の失敗テストを追加（Red、T03）
- `a316f0e` ITFの変数名解決と状態射影を実装（Green、T03）
- `4fd80f4` ITF再生ランナーの失敗テストを追加（Red、T03）
- `7836ce5` ITF再生ランナーを実装（Green、T03）
- `0647fb9` F1照合の失敗テストを追加（Red、T03）
- `51e18e1` F1のトレース生成と照合を整備（Green、T03）
- `f8fbf15` Witnessの予約も検証に通す失敗テストを追加（Red、T03）
- `7bf5659` Witnessの予約も検証に通す（Green、T03）

射影とパーサーの補助は1組、ランナーが1組、照合が1組、Witness の予約の検証（4節）が1組。

## 3. 再生した ITF

| トレース | 本数 | 状態数 | 一致 | 生成 |
|---|---|---|---|---|
| 一列 `f1_slot_movement` | 50 | 650（各13） | 50 | `--seed=20261125 --max-samples=1000 --max-steps=12 --n-traces=50` |
| 2×4 `f1_board_2x4` | 20 | 200（各10） | 20 | 同シード、`--max-steps=9`（2ターン＋決着後1ステップ） |
| Witness | 12 | 55 | 12 | Apalache の反例 |
| 合計（固定分） | 82 | 905 | 82 | 毎回の `npm test` で再生 |

同じシードからは、スレッド数1・4・10で同じ50本が出ることを確認した（状態のハッシュが一致）。

比べたもの: 状態9項目、枠の要約16項目（指示の12項目に加え、解決前の写し `lastPreSlot*` の4項目も）。枠の解決でないステップも、slot 0 の空の要約として比べる。比べないのはエンジンの `context`・`nextSeq` と、モデルの補助変数 `movedThisTurn`・`frozen`・`postFinishSteps` だけで、それ以外の知らない項目・変数があれば例外にする。

### 起きた事象（固定シード。枠の数、道路と決着はトレースの数）

| 事象 | 一列50本 | 2×4 20本 | Witness 12本 |
|---|---|---|---|
| ResolveSlot / PlotTurn / EndTurn / stayFinished | 299 / 150 / 149 / 2 | 79 / 40 / 39 / 22 | 24 / 15 / 3 / 1 |
| 同着競合 | 9 | 3 | 5 |
| 正面すれ違い | 19 | 10 | 4 |
| 相打ち | 3 | 0 | 1 |
| 近接 | 87 | 20 | 9 |
| #3 成功 / 失敗（近接） | 6 / **0** | 3 / 1 | 0 / 2 |
| D-11 / D-13 | **0 / 0** | **0** / 1 | 1 / 2 |
| 2マス進入 | 74 | 27 | 8 |
| 失効 FriendAtDestination / EnemyOnWaypoint / UnitDead（件数） | 149 / 39 / 10 | 29 / 9 / 1 | 6 / 0 / 0 |
| 消滅した部隊（体） | 54 | 13 | 9 |
| 道路化したトレース | 42 | 10 | 0 |
| 首都陥落 / 時間切れ | **1** / 49 | 1 / 19 | 1 / 0 |

主な事象が0件になったら落ちるテスト（`coverageLinear7Test`・`coverage2x4Test`・`witnessCoverageTest`）を置いた。D-11 は W-D11 の1本だけ、首都陥落は各1本と薄い。同時陥落（Draw）と B の勝ちは固定分では起きていない。

### Apalache のダミー部隊 None

除いたのは5件だけ（`witnessDummyTest` で固定）: W-03 の2件（NotOwnUnit、InvalidPath）、W-11 の2件（InvalidPath、NotOwnUnit）、W-D13 の1件（NotOwnUnit）。

除く条件は「mbt 情報のない枠の解決で、その枠の NoCommand の勢力の数まで」に限った。実在する部隊、`None` 以外の未知の名前、`--mbt` トレース、両勢力が命令した枠の `None` は残して不一致にする。`--mbt` トレースに `None` は0件。

## 4. 見つかったこと

- **エンジンのバグは見つからなかった**。
- **照合の盲点を1つ見つけて直した**：Witness の予約を指示どおり `submitPlotsUnchecked` だけで入れると、エンジンの予約の検証を一度も通らない。T01 の破壊モデル（P-02 の検査を外したもの）の反例が「一致」になることで気づいた。投入は `submitPlotsUnchecked` のまま、同じ予約を `submitTurnPlots` も受け付けることを確かめるようにした（`witnessPlotsAreValidTest`）。
- `--mbt` では、状態の前後から特定した遷移と `actionTaken` の一致も確かめる（Witness で使う推定の検算になる）。

### 補足の照合（リポジトリには入れていない。`_apalache-out/` に残っていた反例）

- T01 の最終スイート（20:14〜20:21）の反例12本: 12本とも全ステップ一致。
- T01 の破壊モデルの反例: P-01・P-02・P-03・P-09・P-10・P-11 は不一致を検出。P-08 は「一致」だが、その反例の遷移自体は正しい規則と同じ（入れ替えた世界との比較で初めて違反になる性質）なので、再生で検出できないのが正しい。

## 5. ミューテーション

### 5.1 テストに入れたもの（33種、すべて検出）

エンジンの操作の結果・設定・要約・受け付けを1か所だけ壊す。数は不一致になったトレースの本数。壊していないエンジンでは0件（`controlTest`）。多くは、どの Witness のどのステップで最初に食い違うかまで固定している。

| ID | 壊した点 | 一列/50 | 2×4/20 | Witness/12 |
|---|---|---|---|---|
| passThroughCaptures | 通過マスも領有する（P-03） | 12 | 7 | 4 |
| asymmetricConflictDamage | 同着・すれ違いでAだけダメージを受けない（P-08） | 18 | 10 | 8 |
| d11WinnerEnters | D-11の勝者を、第三の部隊がいる行き先へ進入させる | 0 | 0 | 1 |
| failedMoveAddsTraffic | 失敗した移動でも通行回数を加算する（#7） | 49 | 19 | 11 |
| trafficOnArrivalOnly | 通過マスの通行回数を加算しない（#7） | 44 | 17 | 6 |
| headOnPassesThrough | 正面すれ違いで戦わずに入れ替わる（#1） | 14 | 8 | 4 |
| meleeWithoutCounter | 近接の反撃がない（#2） | 40 | 10 | 6 |
| dependentMoveFails | 空くマスへの移動を失敗させる（#3） | 6 | 3 | 0 |
| d13UsesFullHp | D-13の第2戦闘を残HPでなく枠開始時のHPで解決する | 0 | 1 | 2 |
| deadUnitKeepsTile | 消滅した部隊の位置を -1 にせず残す | 37 | 11 | 7 |
| skippedNotActed | 失効したコマンドを行動済みに数えない | 49 | 19 | 5 |
| actedDuplicated | 行動済みに同じ部隊を2回入れる | 50 | 20 | 12 |
| plotsNotCleared | 解決した枠の予約を NoCommand に戻さない | 50 | 20 | 12 |
| roadFlagLost | 道路を次の枠で失う | 36 | 6 | 0 |
| capitalFallIgnored | 首都が陥落しても続ける | 1 | 1 | 1 |
| capitalFallWinnerSwapped | 首都陥落の勝者を取り違える | 1 | 1 | 1 |
| actedNotClearedOnEndTurn | ターン終了で行動済みを消さない | 50 | 20 | 3 |
| timeUpDecidesWinner | 時間切れで勝者を決める（D-12） | 49 | 19 | 0 |
| roadThreshold3 | 道路化の閾値を3にする | 42 | 10 | 0 |
| attackPower1 | 攻撃力を1にする | 49 | 19 | 11 |
| oneMoreTurn | ターン上限を1つ延ばす（D-12） | 49 | 19 | 0 |
| summaryMeleeCount | 要約の近接回数を1つ少なく数える | 46 | 15 | 6 |
| summarySkipDropped | 要約から実在する部隊の失効を落とす | 49 | 19 | 5 |
| summarySkipReason | 要約の失効理由を取り違える | 49 | 19 | 5 |
| summaryConflictTypeSwapped | 要約の同着とすれ違いを取り違える | 18 | 10 | 8 |
| summaryMutualKillDropped | 要約から相打ちを落とす | 3 | 0 | 1 |
| summaryD11Dropped | 要約からD-11の件数を落とす | 0 | 0 | 1 |
| summaryD13Dropped | 要約からD-13の発生を落とす | 0 | 1 | 2 |
| summaryDependentFailedDropped | 要約から#3の失敗（近接）を落とす | 0 | 1 | 2 |
| summarySettledDropped | 要約から進入した移動を落とす | 50 | 20 | 8 |
| summaryPreSlotFromResult | 要約の解決前の写しを解決後の値にする | 50 | 20 | 12 |
| validatorRejectsTwoSteps | 予約の検証が2マス移動を拒否する | 50 | 20 | 10 |
| finishedAcceptsEndTurn | 決着後のターン終了を受け付ける（P-11） | 1 | 20 | 1 |

### 5.2 `src/core` のソースを壊したもの（コピーで実行、34種）

`/tmp` のコピーで1か所ずつ書き換え、固定分の82本を再生した（`5b-source-mutation.log`）。**28種を検出、6種は検出できなかった**。6種はいずれも既存の単体テスト（`tests/unit`）が検出する（`5c-source-mutation-unit.log`）。

| 検出できなかった破壊 | 理由 |
|---|---|
| #1 途中マスの共有も競合にする | 一列でも2×4でも起こせない（T01 §9 #3）。十字盤面の単体テストが必要 |
| 予約の重複を検査しない（P-02）、往復経路を許す（#6）、海を通行可にする（P-10） | トレースには有効な予約しか現れない。**検証が緩い側の誤りは ITF 再生では見えない** |
| 実行時の `AlreadyActed` を外す（P-02） | 有効な予約では起きない |
| 同時陥落を引き分けにしない | 固定分に同時陥落がない |

このうち、D-11（W-D11 の1本だけ）と、失効理由の判定順（2×4 の1本だけ）は、検出が1本に頼っている。

## 6. 追加テスト（276件）

- `itf-parser`（7件）: `listReadTest`、`intMapReadTest`、`localNameTest`×2、`localNameWithoutPrefixTest`、`ambiguousLocalNameTest`、`mixedModuleTest`
- `state-projection`（51件）: `projectInitialTest`、`projectKeysTest`、`projectPlotsTest`、`noRoundingDeadUnitTest`、`noRoundingActedTest`、`noSilentDropUnitsTest`、`unknownFieldTest`×7、`summaryProjectionTest`、`summarySettledMovesTest`、`emptySummaryTest`、`duplicateSummaryTest`、`summaryNoRoundingTest`×2、`decodeInitialTest`×12、`decodeW03Test`、`decodeUnknownVariableTest`、`decodeMissingVariableTest`、`decodeRejectTest`×3、`dummyCountTest`、`realSkipKeptTest`、`mixedDummyTest`、`unknownUnitKeptTest`×4、`dummyMoreThanNoCommandTest`、`dummyWithoutNoCommandTest`、`dummyInNonSlotStepTest`、`dummyInMbtTraceTest`、`diffEqualTest`、`diffPathTest`、`diffTypeTest`
- `replay-runner`（55件）: `instanceMatchesFormalTest`、`detectInstanceTest`×2、`unknownInstanceTest`、`wrongInstanceTest`、`inferActionsTest`、`witnessUsesUncheckedTest`、`witnessPlotsAreValidTest`、`dummySkipMetaTest`、`impossibleTransitionTest`×4、`inferLastCommandsTest`、`mbtReplayTest`、`mbtPicksAreUsedTest`、`malformedMbtTest`×6、`rejectedPlotTest`、`initialMismatchTest`、`fieldMismatchTest`×10、`stopAtFirstMismatchTest`、`engineExceptionTest`、`unprojectableStateTest`、`missingSummaryTest`、`stayFinishedCallsTest`、`stayFinishedViolationTest`×6、`stayFinishedInPlaceMutationTest`、`defaultDirTest`、`saveTest`、`savedTraceReplaysTest`、`saveNameTest`、`saveNameSafeTest`、`saveCreatesDirTest`、`saveEngineExceptionTest`、`noSaveTest`、`saveHelperTest`
- `f1-conformance`（163件）: `traceSetTest`×2、`mbtConformanceTest`×70、`coverageLinear7Test`、`coverage2x4Test`、`witnessSetTest`、`witnessConformanceTest`×12、`witnessEventTest`×12、`witnessDummyTest`、`witnessCoverageTest`、`artifactSetTest`、`artifactWitnessTest`×12、`artifactSameContentTest`×12、`regressionDirTest`、`controlTest`、`mutationIdsTest`、`mutationTest`×33、`defaultDirSaveTest`（ほかに、保存済みの回帰ITFごとの `regressionReplayTest` と、`mbt:fresh` のときの72件）

## 7. 確認してほしいこと

1. **Witness の出自**：手元の `artifacts/witnesses/` は、T01 のスイート（20:21 終了）と報告のコミット（22:23）のあと、22:31〜22:37 に作り直されていた。指示書の言う `None` の所在（W-03・W-11・W-D13）はこの新しいほうと一致するので、これをフィクスチャにした。`scripts/f1-witness.mjs` の検査は12本とも通る。T01 報告 §5 の説明は古い反例のもので、たとえば W-D11 の勝者は、説明では B0、現物では A0。フィクスチャを置いたコミットの「T01で検証済み」という文言は不正確で、`mbt:fresh` を整備したコミットで訂正した。
2. **`artifactSameContentTest` が落ちる条件**：Apalache の反例は実行ごとに変わる（上の2回で実際に違った）。`quint:verify:all` のあとの `npm test` は、エンジンが正しくてもこのテストで落ちる見込み（未実行）。再生の一致（`artifactWitnessTest`）とは分け、落ちたときの対処をメッセージに出す。常時の検査としては外し、再生の一致だけにすることを勧める。
3. **`pretest` の所要時間**：`quint run` は起動だけで約2秒かかり、2本並列でも約3.1秒。「1〜2秒以内なら組み込む」には届かないが、条件2（クリーン状態からの `npm test`）に必要なので組み込んだ。`npm test` 全体は約3秒から約8秒になった。
4. `100apps/AGENTS.md` は個別タスクを `luna_worker` に委譲するよう定めるが、この環境にはないため直接実装した（T01 と同じ）。

## 8. T04 への申し送り

1. UI は `submitTurnPlots`・`resolveNextSlot`・`endTurn` の3操作で、F1 の1ステップと1対1に対応することを確認済み。`submitPlotsUnchecked` は照合用で、UI からは使わない。
2. 決着後は、`submitTurnPlots` が両勢力の `GameFinished` 拒否、ほかの3操作が `GameFinishedError`。UI は操作を止めるか、両方を扱うこと。
3. 検証つきの予約で実際に出た失効理由は `FriendAtDestination`・`EnemyOnWaypoint`・`UnitDead` の3種だけ（固定分82本）。T02 報告 §5 #2 の推論と合うが、網羅ではない。
4. 照合したのは状態と枠の要約まで。個別のイベント（`ConflictResolved`・`MeleeResolved` の内訳、順序、`seq`）は F1 に対応するものがなく、**文言の材料は照合の対象外**。T02 の単体テストだけが守っている。
5. 照合した盤面は `linear7` と `grid2x4_square4` だけ。ヘクス・3×3 は F1 に対応するインスタンスがない。
6. 規則を変えて不一致が出たら、`tests/regressions/itf/` の `*.diff.json` に最初の食い違いが出る。モデルと実装のどちらを直すか決めてから、`*.itf.json` を回帰として残すか消す（残した分は `npm test` が再生する）。エンジンだけでなく Quint のシミュレータも疑うこと（T01 §9 #11）。
7. M3 で状態の項目を増やすと、射影が例外を出して照合が止まる。F0 の変数と対応づけてから `state-projection.ts` に足す。

## 9. 作業の学び

- 作ったもの：F1 と TSエンジンの照合、トレースの生成、故意に壊したエンジンでの検出テスト。
- ペイン：
  - 報告書の文章からテストの期待値を書いたら、現物の反例が別物で4件落ちた（7節1）。
  - 指示どおりの投入方法（検証なし）に従うと、検証が照合から漏れていた。
- 試した改善：
  - 期待値を直す前に、生成日時とログで現物の出自を確かめた。
  - 以前のタスクで壊したモデルの反例を、今回の照合に流用した。盲点はこれで見つかった。
- 結果：人間の介入はなかった。次回確認すること：再生成で変わる成果物を報告に書くとき、ハッシュを添えれば取り違えを防げるか（下にフィクスチャの SHA-256 の先頭12桁を添えた）。F0 の照合でも、壊したモデルの反例を使い回せるか。

| フィクスチャ | SHA-256（先頭12桁） |
|---|---|
| W-01a.itf.json | `b2841ac4651d` |
| W-01b.itf.json | `2bfcd3efbba6` |
| W-01c.itf.json | `55afffb99d43` |
| W-02.itf.json | `c1baf6beee4b` |
| W-03.itf.json | `c0660ea13beb` |
| W-08.itf.json | `d8eea7d6a540` |
| W-08h.itf.json | `44172e0b429c` |
| W-08s.itf.json | `7e426cc90447` |
| W-09.itf.json | `a0fb498e9359` |
| W-11.itf.json | `6086625e0f23` |
| W-D11.itf.json | `0a178cab50a3` |
| W-D13.itf.json | `6ecaa4fc73d6` |
