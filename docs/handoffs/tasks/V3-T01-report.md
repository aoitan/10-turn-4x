# V3-T01 完了報告：v0.3 逐次ターン・ヘクス形式モデル F1_turn_movement と Witness

- 実施日: 2026-11-27
- 担当: Claude Code（Opus 5.5）
- ブランチ: `main`（push はしていない）
- 結果: **完了**。`npm run typecheck && npm run quint:check && npm test` と `node scripts/run-v3-quint-suite.mjs` はすべて終了コード0。v3 スイートは **PASS（35/35）**。
- v0.2 の `formal/core_types.qnt`・`formal/f1_slot_movement.qnt`・`formal/f1_symmetry.qnt`・`formal/witnesses/f1_witnesses.qnt`・`src/**`・`tests/mbt/**`・`tests/unit/p08-boundary.test.ts`・`scripts/run-quint-suite.mjs`・`docs/handoffs/reports/latest-verification.md` は変更していない。

## 1. 実施内容

1. 作業ツリーにあった6つの新規ファイル（型・runテスト・状態機械・Witness・JSチェッカー・その単体テスト）を引き継ぎ、すべての型検査・runテストが通ることを確認した。
2. **Option A+B（ADR-V3-M1-01）** を入れた。`f1_turn_machine` に const `TRACK_SNAPSHOT: bool` と `TRAFFIC_CAP: int` を追加した。
   - `TRACK_SNAPSHOT = false`：`lastAction` には種別と手番の勢力だけを残し、遷移前の写しと操作の詳細は固定値（`BLANK_UNITS`・`BLANK_TILES`）にする。写しを使う不変条件の部分（P-03・P-05・P-06・P-07）はこの設定では検査しない。代わりに、要約を使わない時相 `propTurnTransitions` で調べる。
   - `TRAFFIC_CAP`：`capTraffic` と `enteredTileUpTo` で通行回数を頭打ちにする。`attackResult` も cap を受け取る。`propTurnTransitions` の `plusEntries` にも同じ頭打ちを適用した。頭打ちしない値は `NO_TRAFFIC_CAP = 0`。
   - 主設定 `f1_turn_movement` と Witness は `TRACK_SNAPSHOT = true, TRAFFIC_CAP = NO_TRAFFIC_CAP` で、完全仕様のまま。
   - `f1_turn_ten_turns` は `PLOTTABLE = Set("A0", "B0"), TRACK_SNAPSHOT = false, TRAFFIC_CAP = ROAD_THRESHOLD`。10分以内に完走したため、`Set("A0")` には絞っていない。
3. `scripts/run-v3-quint-suite.mjs` を新規作成した。smoke・poc・v0.3 の全検査35本を1本ずつ直列に実行し、`docs/handoffs/reports/v3-verification.md` を出力する。生ログは `artifacts/v3-suite/`、Witness の ITF は `artifacts/v3-witnesses/` に出る。
4. `scripts/quint-output.mjs` の `renderReport` に省略可能な `generator` を追加した。v3 レポートの見出しに正しい生成コマンドを書くためで、省略時の出力は従来どおり。
5. `package.json` に次を追加した。
   - `formal:typecheck:v3`・`formal:test:v3`・`formal:simulate:v3`：`quint:check` に連結した。
   - `quint:verify:v3`
6. `docs/decisions/decision-log.md` の §6 末尾に **ADR-V3-M1-01** を追記した。既存の ADR-M1-01〜03 の行は変更していない。

## 2. Witness 述語の修正（検証中に見つけた不具合）

1回目のスイートで W-06 が、2回目で W-02 が NG になった。Apalache の反例を独立 JS チェッカーが拒否したためである。原因は Quint 側の述語にあった。2歩目が撃破進入の形まで受け入れていたが、指示書の定義は「2歩移動」「2歩目で別マスへ抜ける」で、JS チェッカーはこの定義どおり移動だけを数えていた。

- W-06 の反例: A1 が 1→4（空の首都）と進み、5 の B0 を撃破して進入する。
- W-02 の反例: A0 が 3→6 と動き、5 の B1 を撃破して進入する。

手番終了の写しだけでは、移動と撃破進入を区別できない。そこで `noneRemoved`（手番終了の直前に全部隊が生存）を W-02・W-06 に、全部隊の生存を W-03 に加えた（W-03 は同じ理由で緩かった）。JS チェッカーは緩めていない。W-01・W-04・W-05・W-07・W-08 は、mp・訪問数の条件で既に区別できていることを確認した。修正後の3回目の実行で 35/35 になった。

## 3. 変更ファイル

| ファイル | 変更 | SHA-256 |
|---|---|---|
| formal/f1_turn_types.qnt | 新規（型・盤面・隣接・経路判定） | 2cd0167ff924354cebe52a555df65d3b94ac23976fe0e06e50949b00c4fca14c |
| formal/f1_turn_types_tests.qnt | 新規（runテスト15） | cdd3c51b77de52a2bd6f6af501f0c1da2e6b6e2056fd3c5b75d73e585975277c |
| formal/f1_turn_movement.qnt | 新規（規則・状態機械・不変条件・時相・runテスト。Option A+B の const を追加） | 15a0c6fb23aeb82e37a3a3f9eaabf450a0be4f61ab86d33134997f0154da1647 |
| formal/witnesses/f1_turn_witnesses.qnt | 新規（Witness 8本・述語のrunテスト22。上記2の修正） | 0d8a859f5bcac66a0910bb2ed4412a9e15348ddd7e46e9606b92c9fd31ce0de5 |
| scripts/f1-turn-witness.mjs | 新規（独立 JS チェッカー） | 010fad19f9787c7b17dc9d58c75070bad17eadf8ed6b35ed44f427eb934b7d12 |
| scripts/run-v3-quint-suite.mjs | 新規（v3 スイート） | ba34c1bfded09baf7e4ebe2a07603cc1d183c0512f024f41d3a74200c23b3f0c |
| tests/unit/f1-turn-witness.test.ts | 新規（正例・負例50） | 79b05f9a6fef15eab753989053a69487cb8070093f81516f4d44978d91012efc |
| scripts/quint-output.mjs | renderReport に generator を追加 | 562c1e13722d9995ba910d063398d539b0f5f7f0cf8ecad89cd68657802b9582 |
| tests/unit/quint-output.test.ts | generator のテストを追加 | b9c4679d2e98cc25c547bae6955148f9af5dc9dac9ba6858df269ef5378c0865 |
| package.json | v3 スクリプト追加・quint:check に連結 | d1095752228bf416c88bb2479b807ca264560b50a01d483fcd7a8ddd11878d42 |
| docs/decisions/decision-log.md | ADR-V3-M1-01 を追記 | — |
| docs/handoffs/reports/v3-verification.md | 新規（スイートの自動生成） | aa2e274c5fd7e43df1479f1c50e4e38de0a4e2509c3398c5bc1965890f376940 |

v3-verification.md に載っている6つの .qnt の SHA-256 は、現在のファイルと一致することを確認した。

## 4. 追加テスト

- **formal/f1_turn_types_tests.qnt**（15）: boardShapeTest、hexEdgesMatchSpecTest、hexEdgesMatchOddRFormulaTest、neighborsTest、nonNeighborsTest、adjacencyIsUndirectedTest、landEdgesTest、seaIsImpassableTest、initialPlacementTest、parametersTest、validStepTest、invalidStepTest、validTurnPathTest、invalidTurnPathTest、turnPathsTest
- **formal/f1_turn_movement.qnt / f1_turn_movement**（32）
  - 正例: initialStateTest、stepMoveTest、stepStopCaptureTest、twoStepPassNonCaptureTest、switchUnitsTest、stepThenAttackFailTest、attackKillAdvanceTest、counterKillsAttackerTest、emptyCapitalPassTest、capitalFallFrozenTest、roadBuiltTest、drawWhenBothCapitalsFallTest
  - 不正操作の負例: cannotMoveIntoSeaTest、cannotMoveNonAdjacentTest、cannotStackOnFriendTest、cannotMoveOntoEnemyTest、cannotMoveOffBoardTest、cannotMoveOpponentUnitTest、cannotRevisitTest、cannotReturnToStartTest、cannotStepThirdTimeTest、cannotMoveAfterAttackTest、cannotAttackFriendTest、cannotAttackEmptyTest、cannotAttackNonAdjacentTest、cannotAttackInOpponentTurnTest、noSlotForThirdUnitTest
  - 壊れた遷移を不変条件が拒否する負例: captureOnMoveIsRejectedTest、revisitIsRejectedTest、thawAfterFinishIsRejectedTest、trafficWithoutEntryIsRejectedTest、passCaptureIsRejectedTest
- **formal/f1_turn_movement.qnt / f1_turn_ten_turns**（9）: timeUpAfterTenTurnsTest、noMoveAfterTimeUpTest、noEndAfterTimeUpTest、noTimeUpBeforeLastTurnTest、unplottableUnitCannotActTest、plottableUnitCanActTest、snapshotNotTrackedTest（Option A）、trafficCappedAtThresholdTest（Option B）、capTrafficTest（Option B の頭打ちが道路化判定を変えない）
- **formal/witnesses/f1_turn_witnesses.qnt**（22）
  - 各 Witness の正例・負例: w01Test、w01AttackedNegativeTest、w01OwnTileNegativeTest、w02Test、w02OwnMidNegativeTest、w03Test、w03OneUnitNegativeTest、w03AttackOnlyNegativeTest、w04Test、w04NoStepNegativeTest、w04KillNegativeTest、w05Test、w05FailNegativeTest、w06Test、w06StoppedNegativeTest、w07Test、w07TimeUpNegativeTest、w07ThawNegativeTest、w08Test
  - 上記2の回帰: w02KillAdvanceNegativeTest、w03KillAdvanceNegativeTest、w06KillAdvanceNegativeTest
- **tests/unit/f1-turn-witness.test.ts**（50）
  - 状態遷移の分類。lastAction を読まないこと、1ステップとして説明できない差を例外にすることも含む。
  - W-01〜W-08 の正例と負例。上記2の回帰として、W-02 と W-06 の「2歩目が撃破進入」、W-03 の「2部隊目の位置の変化が撃破進入」を含む。
- **tests/unit/quint-output.test.ts**（+1）: 出力したコマンドを見出しに書く（省略時は v0.2 のスイート）

## 5. TLC の状態数と時間（`-Xmx1G`・workers=8、formal/tlc-f1.json）

| 検査 | 設定 | generated | distinct | 深さ | キュー残り | 時間（Quint表示） |
|---|---|---|---|---|---|---|
| v3-tlc-main | f1_turn_movement（2T・全部隊・完全仕様） | 2,378,185 | 1,492,893 | 22 | 0 | 約93秒（単独実行では約73秒） |
| v3-tlc-ten-turns | f1_turn_ten_turns（10T・A0/B0・Option A+B） | 3,741,345 | 1,571,209 | 44 | 0 | 約109秒（単独実行では約79秒） |

- 参考: Option A+B を適用する前の10T縮約は約3分で 4,526,856 distinct・キュー約168万と増え続けていたため、打ち切った。
- 対象: 両方とも不変条件12個（P-01・02・03・05・06・07・10・11、勝者整合、HP範囲、通行回数の非負、自領滞在）と時相 `propTurnTransitions`。
- TLC 負例6本はすべて期待どおり違反になった。主設定の P-03・P-06・P-11 と、縮約設定の時相 `propTurnTransitions` の3本で、壊れた step（`stepCaptureOnMove`・`stepRevisit`・`stepThawFinished`）を拒否した。
- Apalache 有界検査（v3-apalache-main）は不変条件12個で `--max-steps=5`（A手番の最大長を完走）が成功した。約10.5分。
  - `--max-steps=6` も試した。0〜5ステップは成立を確認したが、6ステップ目は検査1個あたり十数秒（84個）で、全体で約1時間かかる見込みだったため、途中で止めた。2ターン全域は TLC が網羅する。
- Apalache と TLC は一度も並列に実行していない。計測の単独実行もスイートも1検査ずつ直列で、監視の while/until ループは使っていない。

## 6. Witness の目視確認（最終実行の反例 ITF）

いずれも `scripts/f1-turn-witness.mjs` が連続する状態の差から確認した。

| Witness | Apalache max-steps | 反例の状態遷移 | 目視 |
|---|---|---|---|
| W-01 | 3 | A1 2→1（中立）/ 手番終了 → 1 が A 領 | OK |
| W-02 | 5 | A1 2→1 / A0 3→6（中立）→2 / 手番終了 → 6 は中立・通行1、到着の 2 は A 領 | OK |
| W-03 | 3 | A0 3→6 / A1 2→3（別々の2部隊が移動、行動枠2） | OK |
| W-04 | 3 | A0 3→6 / A0 が 5 を攻撃して不発 → 6 に留まる、6 の通行+1、5 の通行+0 | OK |
| W-05 | 5 | A1 が 5 を攻撃して不発 / 手番終了 / B1 が 2 の A1 を撃破して進入 / 手番終了 → 2 が B 領 | OK |
| W-06 | 9 | B が首都4を空ける / A1 1→4（空の敵首都）→5 / 手番終了 → Playing・NoWinner・4 は B 領のまま | OK |
| W-07 | 8 | A1 が首都4の B0 を2回攻撃し、撃破して進入 / 手番終了 → WinnerA / 決着後1ステップで観測項目不変 | OK（首都へは撃破進入で入った。首都に留まって手番終了する条件は満たす） |
| W-08 | 6 | A0 3→6 / A1 2→3 / A0 6→2 / A1 3→6 → 6 の2回目の進入で通行2・道路化 | OK |

## 7. 最終確認コマンド

```
npm run typecheck && npm run quint:check && npm test   # 終了コード0（Vitest 32ファイル・1053テスト成功）
node scripts/run-v3-quint-suite.mjs                     # 終了コード0、PASS（35/35）
```

## 8. 残る制約・次回確認

- 縮約10T では、P-03・P-05・P-06・P-07 のうち遷移前の写しを使う部分を不変条件で検査していない。時相 `propTurnTransitions` が代わりに調べる。ただし P-05 の「通過だけで勝ちにならない」は、時相側では手番終了時の滞在マス領有の式として間接的に調べている。
- `propTurnTransitions` は TLC だけで検査する。Apalache の時相検査は使わない。
- スイート全体の所要時間は約25分。うち Apalache 主設定が約10.5分、W-06 が約7分。
