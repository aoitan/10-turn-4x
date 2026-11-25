# T01 完了報告：F1_slot_movement と Witness

- 実施日: 2026-11-25
- 担当: Claude Code (Opus 5.5)
- ブランチ: `task/T01-f1-slot-movement`（`main` への統合・push はしていない）
- 結果: **受け入れ条件1・2・4・5・6は満たした。条件3は、TLCは全性質・全探索で満たし、Apalacheは P-08 だけ文言どおり（経路つき8ステップ以上）になっていない**（2節・8節）
- 生ログ: `artifacts/acceptance-t01/`（条件1・2・5・6）、`artifacts/suite/`（スイート）、`artifacts/t01/`（Red・計測・破壊テスト）。`artifacts/` はGit管理対象外で、このマシンにだけ残る

## 1. 変更・作成ファイル

| ファイル | 内容 |
|---|---|
| `formal/core_types.qnt` | 共通型と隣接グラフの純粋関数（状態変数なし。`tag` と `value` だけの record なし） |
| `formal/core_types_tests.qnt` | 上の run テスト |
| `formal/f1_slot_movement.qnt` | 規則（`f1_rules`）、盤面（`f1_boards`）、状態機械と不変条件（`f1_machine`）、3つのインスタンスと run テスト |
| `formal/f1_symmetry.qnt` | P-08を任意の盤面・任意の命令で調べるモデル（指示書にない追加。理由は2節） |
| `formal/witnesses/f1_witnesses.qnt` | Witness（一列・2×4） |
| `formal/tlc-f1.json` | F1用のTLC設定（ヒープ1GB、ワーカー8） |
| `scripts/f1-witness.mjs` | Witness反例の中身を、Quintの式を使わずに確かめる |
| `scripts/quint-output.mjs`、`scripts/run-quint-suite.mjs` | F1の検査、ステップ換算表、インスタンス設定の読み取り |
| `tests/unit/f1-witness.test.ts`、`tests/unit/quint-output.test.ts` | 上の単体テスト |
| `package.json` | `formal:typecheck:f1`、`formal:test:f1`、`formal:simulate:f1`、`quint:check`、`quint:verify:all` |
| `README.md` | 追加したコマンドの行（指示書の成果物には明記なし） |
| `docs/handoffs/reports/latest-verification.md` | スイートの自動出力 |
| `docs/handoffs/tasks/T01-f1-slot-movement.md` | 指示書（未登録だったものをそのまま登録） |

仕様スナップショットは無変更（SHA-256 `2e04c3a0…4d37`、T00と同じ）。計画書と2つの台帳も変更していない。

### インスタンス

| モジュール | 盤面 | ターン上限 | 予約できる部隊 |
|---|---|---|---|
| `f1_slot_movement` | 7マスの一列 | 3 | 全部隊 |
| `f1_board_2x4` | 2×4 | 2 | 全部隊 |
| `f1_ten_turns` | 7マスの一列 | 10 | A0・B0だけ（D-12の確認用の縮約） |

## 2. 受け入れ条件

条件1・2・5・6（typecheck・`npm test`）は個別コマンド、条件3・4・6（スイート）は `node scripts/run-quint-suite.mjs` の1回の実行から。ApalacheとTLCは常に1本ずつ実行した。

| # | 条件 | 結果 |
|---|---|---|
| 1 | typecheck 3ファイル | すべて終了コード0 |
| 2 | run テスト | `f1_slot_movement` 61件、`f1_board_2x4` 10件、`f1_ten_turns` 6件、`core_types_tests` 9件、失敗0 |
| 3 | TLC網羅 | 7性質とも違反なし（一列・2×4） |
| 3 | Apalache有界 | P-08以外の6性質は max-steps=8 で違反なし（一列・2×4）。**P-08は下記** |
| 4 | 必須Witness 10本 | すべて違反になり、反例ITFを出力。中身もJS側で確認 |
| 5 | `--mbt` の run | 終了コード0。ITF 3本（各13状態）の全状態に `mbt::actionTaken` |
| 6 | `npm run typecheck`、`npm test`、スイート | 0、0（80件成功）、0（42/42、68分） |

### 条件3のP-08（Apalache）

- **経路つき・max-steps=8**：既定の符号化では完了しなかった。2時間で打ち切った時点で、6ステップ目（2ターン目の枠1）までは成立（6ステップ目だけで44分）、7ステップ目（同枠2）の検査中だった。違反は出ていないが、PASSとは数えない（`artifacts/t01/apa-p08-8-retry.log`）
- **経路つき・max-steps=4**（1ターン）：違反なし（スイートに含む）。
- **`f1_symmetry`**：1マス1部隊を満たす任意の盤面（HP 2・4・消滅、任意の領有、通行回数0〜12、任意の行動済み集合）と任意の命令（失効するものを含む）から1枠を解決し、違反なし（一列・2×4、既定の符号化）。到達できる盤面はこの範囲に含まれるため（根拠はファイル冒頭のコメント）、深さに依存しない。
- 文言どおりの有界検査の代わりとして認めるかは、確認してほしい（8節）。

### 実装と独立な照合

- **状態数**：仕様から別に書いたJS模型で「区別される状態数」を数え、TLCと一致した。一列3ターン **1,047,745**、2×4・2ターン **2,470,788**。
- **遷移**：シミュレータのITF 4,000本（枠の解決 19,960回、rust と typescript の両バックエンド）を同じJS模型で再生し、盤面・勝敗・イベント要約の不一致0。
- 模型は使い捨てで `artifacts/t01/*.mjs` にある（リポジトリには入れていない）。

## 3. TLC

ヒープ1GB、ワーカー8（T00は1）。スイートの実測。

| 設定 | 全体(ms) | ツール(ms) | generated | distinct | 残り | 深さ |
|---|---|---|---|---|---|---|
| 一列 3ターン | 125,887 | 119,033 | 1,417,570 | 1,047,745 | 0 | 14 |
| 2×4 2ターン | 441,663 | 434,218 | 3,416,637 | 2,470,788 | 0 | 10 |
| 一列 10ターン（A0・B0だけ） | 79,412 | 72,368 | 753,548 | 574,119 | 0 | 42 |

- 検査した性質：必須7性質に加え、通行回数（#7）、失敗時に出発元（#7）、陸の部隊は自領にいる（C-01）、勝敗と首都・時間切れの一致（D-12）、HPの範囲、P-08のイベント要約、観察事項。
- 深さは「T×4ステップ＋初期状態＋決着後の1ステップ」と一致（3ターン: 12+1+1=14）。
- 予約の対称縮約は使っていない。なしで現実的な時間に収まったため、縮約ありの測定は省いた。
- 4ターン以上は全探索していない。

## 4. Apalache とステップ数

S=2 のとき1ターン=4ステップ（1T=4、2T=8、3T=12、10T=40）。決着後の停止まで見るには、さらに1ステップ。

| 検査 | 設定のターン数 | S | 必要 T×(S+2) | 指定 max-steps | 完走できるターン数 | 全体(ms) | 結果 |
|---|---|---|---|---|---|---|---|
| 一列 6性質 | 3 | 2 | 12 | 8 | 2（**不足**） | 1,348,589 | 違反なし |
| 2×4 6性質 | 2 | 2 | 8 | 8 | 2 | 1,071,437 | 違反なし |
| 一列 P-08 | 3 | 2 | 12 | 4 | 1（**不足**） | 151,645 | 違反なし |
| 任意の盤面 P-08（一列） | — | — | — | 0 | 深さに依存しない | 132,669 | 違反なし |
| 任意の盤面 P-08（2×4） | — | — | — | 0 | 深さに依存しない | 234,723 | 違反なし |
| Witness（一列・2×4） | 3・2 | 2 | 12・8 | 12・8 | 3・2 | 18,338〜146,120 | 期待どおり違反 |

- Apalacheの所要時間は実行ごとに大きく変わる（一列6性質は750秒と1,349秒、一列の任意の盤面は133秒と339秒）。ヒープは8GB。
- **`funArrays` 符号化は使わない**：P-08は21秒（4ステップ）まで速くなったが、12ステップで P-11 の違反を報告した。反例ITFの値を比べると P-11 は成り立っており、遷移もJS模型と一致する。関数を含む集合の等値を誤る、偽の反例と判断した。反例は `artifacts/t01/funarrays-spurious-p11.itf.json`。

## 5. Witness

ファイルはすべて `artifacts/witnesses/<ID>.itf.json`。「命令」は最後の枠のもの。スイートは反例ごとに、最終状態の解決前の写しと解決後の盤面を `scripts/f1-witness.mjs` で確かめる。

| ID | 性質 | 状態数 | 反例で起きたこと |
|---|---|---|---|
| W-01a | `not_W01_sameDestEntry` | 4 | T1枠1で B1 が A1 を攻撃し双方HP2。枠2で A1（2→3）と B0（5→4→3）が同着し、A1 だけ消滅、B0 が3へ進入 |
| W-01b | `not_W01_pushback` | 3 | A1（2→3）と B0（5→4→3）が同着し、双方HP2で元のマス |
| W-01c | `not_W01_dependentFailed` | 4 | 2×4。B1（5→6）が A0 に阻まれて5に残り、5が空くはずだった A1（2→1→5）は近接になる |
| W-02 | `not_W02_twoUnitsInTurn` | 4 | 枠1で B1 が4→3、枠2で B0 が5→4 |
| W-03 | `not_W03_passThroughNonCapture` | 4 | B1 が中立の3を通過して2へ（A1 を撃破して進入）。3は中立のまま通行回数+1 |
| W-08 | `not_W08_symmetricConflict` | 3 | 鏡写しの配置と命令（A1: 2→3、B1: 4→3）で同着し、結果も鏡写し |
| W-08s | `not_W08_symmetricSameDest` | 3 | 追加。同着だけの版（A0: 1→2→3、B0: 5→4→3） |
| W-08h | `not_W08_symmetricHeadOn` | 3 | 追加。すれ違いだけの版（A1: 2→3→4、B1: 4→3→2） |
| W-09 | `not_W09_mutualKill` | 7 | T1で A0 が B1 を攻撃し双方HP2。T2枠1で A0（1→2→3）と B1（3→2）がすれ違い、双方消滅。全マスの領有・通行回数は不変 |
| W-11 | `not_W11_finishedFrozen` | 9 | T2枠2で B0（3→2→1）が A0 を撃破してAの首都に入り、決着。次のステップ（`stayFinished`）でも盤面は同じ |
| W-D11 | `not_W_D11_thirdUnitBlocksWinner` | 7 | T2枠1で A1（2→3→4）と B0（5→4→3）がすれ違い、A1 が消滅。勝者 B0 は行き先3に A0 がいるため5に残る |
| W-D13 | `not_W_D13_secondCombatReducedHp` | 4 | 2×4。A1（2→1）が B0 を攻撃して反撃を受けHP2で2に残り、2へ向かった B1（5→6→2）の攻撃を残HPで受けて消滅（HP4から同じ枠で0） |

W-11は残余枠がない枠2での決着だった。枠1で決着して残余枠をとばす場合は、run テスト `remainingSlotsAreSkippedAfterFinishTest` で確認した。

## 6. 破壊テスト

モデルのコピー（`/tmp`）を壊して検査した。リポジトリのファイルは変更していないので復元は不要（作業ツリーの差分なしを確認）。

### 必須7性質（TLC・Apalacheの両方）

| 壊した点 | 性質 | TLC | Apalache |
|---|---|---|---|
| 同着で生き残った全員を進入させる | P-01 | 違反 | 違反 |
| 1部隊1コマンドの検査を予約・実行とも外す | P-02 | 違反 | 違反 |
| 通過マスも領有する | P-03 | 違反 | 違反 |
| Aを先に処理し、倒れたBの攻撃を無効にする | P-08 | 違反 | 違反（経路つき、任意の盤面とも） |
| 相打ちでAの行き先をAの領土にする | P-09 | 違反 | 違反 |
| 海に進入できる | P-10 | 違反 | 違反 |
| 決着後のステップで行動済みを消す | P-11 | 違反 | 違反 |

### 規則（run テストとシミュレーション、22種）

すべて run テストが検出した（`artifacts/t01/mutation.tsv`）。上の7種のほか、#1（辺の逆向き、途中マスの共有）、#2（反撃なし）、#3（常に失敗、相手の結果を待たない）、#4→#1、#6、#7（2種）、D-01、D-11、D-12、D-13、引き分け、失効したコマンドの行動済み。
**不変条件では落ちず、run テストだけが検出したもの**：#1の2種、#4、#3の2種、#6。また #2・D-01・D-13 は、不変条件ではなく観察事項 `obsFollowerAlwaysKills` だけが落ちた。規則の選び方そのものを変える破壊で、性質には反しないため。T02のエンジンでも、これらは単体テストで固定する必要がある。

## 7. 追加テスト

TDDの順序：run テスト（規則・時間切れ・経路表・共通型）と単体テスト（ステップ換算、Witnessの中身、W-08の命令の対称性）は、失敗テストのコミットを実装より先に置いた。F1のRedは仮実装で、ターン進行だけを見る5件を除いて失敗。
**Redを先に置いていないもの**：不変条件とWitness（破壊テストで代替）、`run-quint-suite.mjs` の実行部分（スイートの実行で確認）。

- `core_types_tests`（9件）: `adjacencyIsUndirectedTest`、`neighborsTest`、`seaAndMountainAreImpassableTest`、`pathAcceptsOneOrTwoStepsTest`、`pathRejectsWrongLengthTest`、`pathRejectsNonAdjacentStepTest`、`pathRejectsRoundTripTest`、`pathRejectsSeaAndMountainTest`、`validPathsEnumerationTest`
- `f1_board_2x4`（10件）: `d13SecondCombatUsesReducedHpTest`、`d13MirroredTest`、`dependentSucceedsAfterLeaderKillsTest`、`dependentSucceedsAfterLeaderDiesTest`、`swapPositionsByDifferentRoutesIsHeadOnTest`、`crossingAtMidTileIsNotConflictTest`、`passingEmptyCapitalDoesNotCaptureTest`、`symmetryOnBoard2x4Test`、`routesMatchValidPathsTest`、`initialPlacement2x4Test`
- `f1_ten_turns`（6件）: `d12TimeUpAtTurnTenTest`、`d12RejectsPlotAfterTimeUpTest`、`d12RejectsResolveAfterTimeUpTest`、`d12RejectsEndTurnAfterTimeUpTest`、`d12StaysFrozenAfterTimeUpTest`、`d12CapitalFallOnLastTurnTest`
- `f1_slot_movement`（61件）: `initialPlacementTest`、`oneTurnIsFourStepsTest`、`cannotResolveBeforePlotTest`、`cannotPlotTwiceTest`、`cannotEndTurnBeforeSlotsTest`、`plotRejectsRoundTripTest`、`plotRejectsSeaTest`、`plotRejectsNonAdjacentTest`、`plotRejectsThreeStepsTest`、`plotRejectsEmptyPathTest`、`plotRejectsEnemyUnitTest`、`plotRejectsSameUnitTwiceTest`、`plotRejectsWrongSlotCountTest`、`plotRejectsDeadUnitTest`、`commandOptionsMatchValidationTest`、`routesMatchValidPathsTest`、`uncontestedMoveCapturesTest`、`twoUnitsMoveInOneTurnTest`、`passThroughDoesNotCaptureTest`、`roadAfterTwoPassagesTest`、`roadFlagTest`、`friendOnWaypointIsPassableTest`、`friendAtDestinationIsSkippedTest`、`enemyOnWaypointIsSkippedTest`、`skippedMoveDoesNotCollideHeadOnTest`、`laterSlotSkippedWhenFriendPushedBackTest`、`laterSlotSkippedWhenUnitDiedTest`、`duplicateCommandIsSkippedAtRuntimeTest`、`invalidPathIsSkippedAtRuntimeTest`、`sameDestPushbackTest`、`sameDestSoleSurvivorEntersTest`、`sameDestSoleSurvivorMirroredTest`、`sameDestMutualKillTest`、`sameDestWithTwoStepPushbackTest`、`headOnSwapPushbackTest`、`headOnReverseEdgeTest`、`headOnReverseMiddleEdgeTest`、`headOnSoleSurvivorEntersTest`、`headOnMutualKillTest`、`d11WinnerStaysWhenThirdUnitRemainsTest`、`d11MirroredTest`、`d11DoesNotApplyWhenBothSurviveTest`、`meleeDefenderSurvivesAndCountersTest`、`meleeKillEntersWithoutCounterTest`、`meleeAttackerDiesByCounterTest`、`twoStepMeleeFailureKeepsTrafficTest`、`skippedEnemyIsMeleeTargetTest`、`simultaneousIndependentMeleesTest`、`dependentMoveEntersVacatedTileTest`、`dependentTwoStepMoveTest`、`capitalFallsOnArrivalTest`、`capitalFallsByMeleeTest`、`capitalFallsMirroredTest`、`simultaneousCapitalFallIsDrawTest`、`bothDeadIsNotFinishedTest`、`remainingSlotsAreSkippedAfterFinishTest`、`finishedRejectsResolveTest`、`finishedRejectsPlotTest`、`finishedRejectsEndTurnTest`、`timeUpAtMaxTurnsTest`、`symmetryOnLineTest`
- `tests/unit/f1-witness.test.ts`（11件）、`tests/unit/quint-output.test.ts` に6件
- 性質：`invP01_NoStacking`、`invP02_OneCommandPerUnitPerTurn`、`invP03_PassThroughDoesNotCapture`、`invP08_PlayerSymmetry`、`invP08_EventSymmetry`、`invP08_AnyBoard`、`invP09_MutualKillNoOwnerOrTrafficChange`、`invP10_SeaImpassableAndUnowned`、`invP11_FinishedIsFrozen`、`invTrafficOnlyFromEntry`、`invFailedMoveReturnsToStart`、`invUnitStandsOnOwnLand`、`invWinnerMatchesCapitals`、`invHpRange`、観察 `obsFollowerAlwaysKills`・`obsLineNeverFailsDependent`

| 決定 | 確認した run テスト |
|---|---|
| #1 | `headOnReverseEdgeTest`、`headOnReverseMiddleEdgeTest`、`headOnSwapPushbackTest`、`swapPositionsByDifferentRoutesIsHeadOnTest`、`crossingAtMidTileIsNotConflictTest` |
| #4→#1 | `skippedMoveDoesNotCollideHeadOnTest` |
| #3 | `dependentMoveEntersVacatedTileTest`、`dependentTwoStepMoveTest`、`dependentSucceedsAfterLeaderKillsTest`、`dependentSucceedsAfterLeaderDiesTest`、`d13SecondCombatUsesReducedHpTest` |
| #4 | `enemyOnWaypointIsSkippedTest`、`friendOnWaypointIsPassableTest` |
| #5 | `passingEmptyCapitalDoesNotCaptureTest` |
| #6 | `plotRejectsRoundTripTest`、`invalidPathIsSkippedAtRuntimeTest` |
| #7 | `sameDestWithTwoStepPushbackTest`、`headOnMutualKillTest`、`twoStepMeleeFailureKeepsTrafficTest`、`d11WinnerStaysWhenThirdUnitRemainsTest` |
| D-11 | `d11WinnerStaysWhenThirdUnitRemainsTest`、`d11MirroredTest`、`d11DoesNotApplyWhenBothSurviveTest` |
| D-12 | `f1_ten_turns` の6件、`timeUpAtMaxTurnsTest` |
| D-13 | `d13SecondCombatUsesReducedHpTest`、`d13MirroredTest` |

## 8. 確認してほしいこと

- **条件3のP-08（Apalache）**：任意の盤面の検査（`f1_symmetry`）を、経路つき8ステップの代わりとして認めるか。
- **一列の max-steps=8**：設定は3ターン（12ステップ必要）で、Apalacheが調べたのは2ターンまで。3ターン目はTLCの全探索だけ。
- **TLCのワーカー8**：指示の「1GBヒープ」は守り、ワーカー数だけ `formal/tlc-f1.json` で変えた。
- **スイートの所要時間は68分**。大半はApalacheの6性質（40分）。
- `100apps/AGENTS.md` は個別タスクを `luna_worker` に委譲するよう定めるが、この環境にはないため直接実装した。

## 9. T02・T03への申し送り

### T02（エンジン）

1. **#3の失敗は「進入できない」にはならない**。HP4・攻撃力2・1勢力1枠1コマンドでは、#3が近接になったとき、追従側は必ず撃破して進入する（`obsFollowerAlwaysKills`、TLC全探索）。クリティカルやHPを変えると成り立たない。
2. **一列では #3の失敗とD-13は起きない**（3ターンの全探索で確認）。2×4が必要。
3. **途中マスだけの交差と、空の敵首都の通過（#5）は、一列でも2×4でも作れない**。5マスの十字盤面で確認した。エンジンの単体テストでも別の盤面が要る。
4. 1枠に1勢力1コマンドなので、同じ枠に動くのは最大2部隊。モデルの「命中は高々1回」はこの前提に依存する。
5. 失効したコマンドも行動済みに数える。失効の理由は6種（`SkipReason`）で、判定順は `skipReasons` のとおり。
6. 消滅した部隊は位置 -1・HP0。予約の検査（`isValidPlot`）は形だけを見て、味方・敵の位置は枠の解決時に見る。

### T03（ITF照合）

7. 変数名は `<mainモジュール>::f1_machine::<変数>`。接頭辞がWitnessとrunで違うため、最後の `::` より後ろで照合する。
8. `mbt::nondetPicks` は `a1`・`a2`・`b1`・`b2`（勢力と枠番号）。`PlotTurn` のときだけ値が入る。
9. 状態の比較では `lastStepEvents`・`frozen`・`movedThisTurn`・`postFinishSteps` が検査用の補助。`stayFinished` は補助だけを変える。`plots` は未解決の予約だけを持ち、解決した枠は `NoCommand` に戻る。
10. 決着すると `slot`=0、`phase`=`GameOver`、`plots` は空。時間切れの `EndTurn` では `actedThisTurn` も空になる。
11. **Quint 0.34.0 のシミュレータの不具合**：ラムダを受け取る同じ演算子を、遅延評価の `val` を通じて入れ子に呼ぶと、引数のラムダが上書きされ、誤った値になる（rust・typescript とも。TLCは正しい）。最小例は `artifacts/t01/evaluator-bug/bug.qnt`。モデルでは使っていない。ITF照合で不一致が出たら、エンジンだけでなくシミュレータも疑うこと。
12. F2以降でも、次の書き方が検査時間を大きく左右する。Apalache：引数は使用箇所へ展開されるので `val` で束ねる。TLC：`mapBy` は参照のたびに計算し直されるので明示的な Map にする。状態の更新は解決結果を引数で受けるアクションに分ける。集合の要素数（`size`）は避ける。
13. 別の定義の中にある同名の局所定義があると、Apalacheは循環参照の構文エラーになる（例：外の `val direct` と中の `val direct`）。型検査は通る。

## 10. 作業の学び

- 作ったもの：F1の形式モデル、Witness、F1を含む検証スイート。
- ペイン：
  - 実装の書き方だけで検査時間が桁で変わった（Apalacheの1ステップ目が90秒→2秒）。
  - 速くするための書き換えで、TLCは正しいのにシミュレータだけが誤る不具合を踏んだ。runテストを確認せずにコミットし、後で内容を直した（未pushのコミットを修正）。
  - 速い符号化が偽の反例を出した。
- 試した改善：同じ規則を別の言語で書いた小さな模型で、状態数と遷移を突き合わせた。
- 結果：状態数の完全一致で、モデルと検査器の両方を確かめられた。偽の反例の切り分けにも使えた。T02のエンジンにも同じ照合が使えるかは次で確認する。
