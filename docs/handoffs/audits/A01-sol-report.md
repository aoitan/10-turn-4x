# A01 ルール縦切り独立監査 Pass 1

**判定 `REQUEST_CHANGES`**  
対象コミット `7dc7c4ec90e80c24f74bcb8662558c18f540d60a`  
実施日 2026-11-26 JST。対象は A01 監査ブリーフの Pass 1、項目1〜7。T00〜T04 の完了報告は参照せず、記載の結果はソース、保存 ITF、独立実行に基づく。

無変更の一時コピーでは `npm test` が30ファイル・882件通過した。保存 Witness 12本の事象も生の ITF から確認した。検査を壊したところ、実際に2体が移動していないトレースを W-02 として既存の Witness テストが受理した。新規 Apalache 成果物でも、確認済みのダミー失効とは異なる理由を MBT が見逃した。

## 指摘

| ID | Severity | 対象 | 根拠・反例 | 推奨修正 |
|---|---|---|---|---|
| SOL-01 | Major | [f1_witnesses.qnt:148](../../../formal/witnesses/f1_witnesses.qnt#L148)、[f1-witness.mjs:171](../../../scripts/f1-witness.mjs#L171)、[state-projection.ts:96](../../../tests/mbt/state-projection.ts#L96) | W-02 の生成述語と確認関数が、いずれも補助変数 `movedThisTurn` を信頼する。W-01b の3状態（枠1の同着押し戻し、誰も進入しない）を W-02 に置き、終状態の `movedThisTurn` だけを `Set("A0","A1")` にすると、固定 Witness の照合・事象チェック・ダミー集計・カバレッジの26件がすべて通る。現行の本物の W-02 は正しい。 | 同じターンの異なる2枠を横断し、予約と前後の位置から同勢力の別2体の進入を確認する。差し替えた負例もテストに追加する。 |
| SOL-02 | Major | [state-projection.ts:325](../../../tests/mbt/state-projection.ts#L325)、[f1-conformance.test.ts:156](../../../tests/mbt/f1-conformance.test.ts#L156) | 除外条件に失効理由と生成元の確認がない。生成物側 W-03 のステップ3の `None / InvalidPath` を `None / UnitDead` に置換しても、生成物の再生と事象確認、固定側の除外監査の計25件が通った。直接再生では未知の理由タグでも一致。実在 ID の失効は残る。正解が失効なしの枠で、モデルが `None` 付きの余分な失効を出しても差分が消える。 | まずモデルで該当ダミーを生成しない形を検討する。暫定除外を使うなら確認済みの理由と生成元に限定し、新規生成物の除外一覧も検査する。未知タグと実在 ID の負例を固定する。 |
| SOL-03 | Minor | [f1-witness.mjs:188](../../../scripts/f1-witness.mjs#L188)、[f1-witness.mjs:203](../../../scripts/f1-witness.mjs#L203) | 単独の事象チェッカーは W-11 の凍結後 `phase=Plotting` や W-D13 で第1戦闘の防衛側 B0 を HP4 に戻した偽トレースを受理する。両方とも TS との全状態照合では不一致になる。W-01c の生成述語も `dependentMovesFailedToMelee` の非空だけを要求する。 | 独立判定では W-11 の全観測状態、W-D13 の追従先・攻撃者・防衛者と各 HP、W-01c の退けなかった相手と追従側の近接を、隣り合う状態から確定する。 |
| SOL-04 | Minor | [formal/f1_symmetry.qnt:7](../../../formal/f1_symmetry.qnt#L7)、[decision-log.md:71](../../decisions/decision-log.md#L71) | 対称性検査は通行回数0..12の枠前状態を対象にする。通常の一列10Tでは、正規に予約して T10 枠1の直後にタイル2の値を13にできる。この時点で枠2は未解決。ADR の一列3T・2×4 2Tと、10T縮約の範囲については下記に詳述。 | 「任意盤面」の条件と対象インスタンスを ADR に明記し、通常10Tや盤面拡張に適用するときは通行回数上限の参照先も更新する。 |
| SOL-05 | Question | [resolver.ts:224](../../../src/core/resolver.ts#L224)、[state-projection.ts:187](../../../tests/mbt/state-projection.ts#L187) | 一列初期盤面で A1 が `2→3→4`、B1 が `4→3→2` と予約すると双方押し戻し。位置を固定して勢力名だけ交換する独立試行では状態は同じで、`ConflictResolved.targetTile` は4から2に変わった。勝者なしの場合に部隊 ID 順の先頭を選ぶ現在の定義どおりで、F1 の要約の比較範囲外で、現行の押し戻し表示でもこの値を参照しない。 | イベントを将来の演出入力とする際に、勝者なしの正面すれ違いで `targetTile` が何を表すか決める。地点を示す必要があれば衝突辺または両到着先を持たせる。 |

## 1・6. 破壊テストと検出層

`git archive HEAD` の `/tmp` コピーで、行ごとの変更を独立に適用した。各試行の直後に対象ソースを復元した。TS はコア単体テストと、`npm test` の事前処理が無変更モデルから生成した固定シード ITF（一列50本・正方形2×4 20本）および固定 Witness 12本に対する Vitest を実行した。ITF 欄は通常の再生アサーションで失敗した本数で、意図的なアダプター破壊テスト、手元の複製、カバレッジ集計、失敗時に保存された回帰 ITF の件数を含めていない。各 TS 試行の終了コードは1。F1 側は独立に `./scripts/quint test` と、該当する場合は不変条件検査を実行した。

| 規則 | 加えた変更 | F1で検出した検査 | TSで検出した検査・ITF（固定シード / Witness） |
|---|---|---|---|
| 同着 | 同着分類の分岐を無効にする | `sameDestPushbackTest` ほか | `classifySameDestinationTest`、11 / 5 |
| #1 逆向き辺 | 辺の比較を同じ向きにする。位置交換の分岐は維持 | `headOnReverseEdgeTest`、`headOnReverseMiddleEdgeTest` | `classifyReverseEdgeTest`、18 / 2 |
| #4→#1 | 途中マス敵で失効した記録は維持し、逆向き・同着候補だけを競合分類へ戻す | `skippedMoveDoesNotCollideHeadOnTest` | `slotSkippedMoveDoesNotCollideTest`、15 / 0 |
| P-02 予約時 | 同一部隊の重複予約を通す | `plotRejectsSameUnitTwiceTest`、`invP02_OneCommandPerUnitPerTurn` 違反 | `turnPlotRejectsDuplicateUnitTest`、0 / 0 |
| P-02 解決時 | 実行済み部隊の失効を外す | `duplicateCommandIsSkippedAtRuntimeTest`。有効予約だけのシミュレーションでは不変条件に違反なし | `uncheckedSkipsValidationTest`、0 / 0 |
| P-03 | 途中マスにも領有を適用する | `passThroughDoesNotCaptureTest`、`passingEmptyCapitalDoesNotCaptureTest`、`invP03_PassThroughDoesNotCapture` 違反 | `infraPassAndArriveTest`、19 / 4（W-03含む） |
| #3 空いた場合 | 空いたマスへの追従を実行しない | `dependentMoveEntersVacatedTileTest` | `dependentEntersVacatedTest`、9 / 0 |
| #3 空かなかった場合 | 敵が残った時の近接への切替を実行しない | 正方形2×4の `d13SecondCombatUsesReducedHpTest`。一列の61件は通過 | `d13SecondCombatTest`、1 / 2（W-01c、W-D13） |
| #4 途中マス敵 | 枠開始時の途中マス敵チェックを外す | `enemyOnWaypointIsSkippedTest` | `collectEnemyOnWaypointTest`、36 / 0 |
| #7 出発元復帰 | 近接で進入できなかった生存部隊を途中マスに残す | `twoStepMeleeFailureKeepsTrafficTest`、`invFailedMoveReturnsToStart` 違反 | 2マス移動後の近接失敗テスト、33 / 2 |
| #7 通行回数 | 近接で進入できなくても経路の通行を加算する | `twoStepMeleeFailureKeepsTrafficTest`、`invTrafficOnlyFromEntry` 違反 | `slotFailedMovesKeepTilesTest`、50 / 6 |
| D-11 | 第三部隊が残っていても競合勝者を進入させる | `d11WinnerStaysWhenThirdUnitRemainsTest`、`invP01_NoStacking` 違反 | `d11WinnerStaysTest`、0 / 1（W-D11、ステップ6で重複検出） |
| D-12 停止 | 上限との比較を `>=` から `>` に変える | `d12TimeUpAtTurnTenTest`、`invWinnerMatchesCapitals` 違反 | `timeUpAtTurnTenTest`、68 / 0。上限10の時だけ壊した対照は同単体で検出、0 / 0 |
| D-12 拒否 | 終了後も予約・枠実行・ターン末を受け付ける経路を個別に作る。TS は予約の拒否と共通フェーズガードを分けて変更 | `d12RejectsPlotAfterTimeUpTest`、`d12RejectsResolveAfterTimeUpTest`、`d12RejectsEndTurnAfterTimeUpTest` | `timeUpRejectsOperationsTest`。予約とフェーズガードの両試行で19 / 0 |
| D-13 | 追従先に残る相手を第1戦闘前のHPへ戻して第2戦闘する | 2×4の `d13SecondCombatUsesReducedHpTest` と鏡像 | `d13SecondCombatTest`、1 / 2（W-01c、W-D13、ステップ3） |
| #2 反撃 | 生存した防衛側の反撃ダメージを0にする | `meleeDefenderSurvivesAndCountersTest` | `meleeCounterTest`、50 / 6 |
| P-08 状態 | F1は片勢力だけ競合ダメージを受ける。TSは競合を部隊順に逐次処理し、先に倒された部隊の攻撃を取り消す | `invP08_PlayerSymmetry` 違反、任意盤面 `invP08_AnyBoard` の結果は下記 | `swapPlayersWholeTurnTest`、5 / 3。片勢力だけ被弾させた対照も同テストで失敗、28 / 8 |
| P-08 要約 | F1の正面すれ違い要約へ片勢力の部隊だけを記録する | `invP08_EventSymmetry` 違反 | 状態を変えないモデル要約の負例として実行 |

不変条件の破壊試行は `./scripts/quint run formal/f1_slot_movement.qnt --main=<module> --seed=20261126 --max-samples=800 --max-steps=<12または41> --verbosity=1 --invariants <property>`。ここでの違反はサンプルから発見した反例で、サンプルで違反が出ないことは証明を意味しない。表の `run` テストは `./scripts/quint test formal/f1_slot_movement.qnt --main=<module>` を用いた。D-12 の枠実行・ターン末の拒否は、対応するテストを `--match` で指定して実行した。型・構文エラーや打ち切りを検出実績には数えていない。

- P-02 の固定 ITF は有効な予約だけを生成する。重複予約の受理と、検証を迂回した呼び出しでの再実行は単体テストで区別して検出した。
- 短い ITF でも設定上限での `TimeUp` と、後続 `stayFinished` で試す操作拒否は検出できる。上限が10の時だけ停止を遅らせた対照では、短い ITF は通り、実際に10ターンを進める `timeUpAtTurnTenTest` 等が落ちた。
- 無変更の TS でも10ターン全待機を独立に実行した。T1〜T9 は進行中。T10 終了時に `Finished / GameOver / TimeUp`、領土数 A=2、B=2 の `GameFinished` を1件出し、以後の予約は両勢力とも `GameFinished` で拒否された。
- 完全なイベント列は MBT の観測範囲外。W-D13 の再生で `SlotResolved` 以外の生イベントをすべて落としても一致した。計画書 §6.2 の「重要遷移イベント要約」と整合する。生イベントの有無・順序・内容は単体テスト等で別に検査する必要がある。

## 2. Witness 12本の生 ITF 確認

両ディレクトリとも対象12本がすべて存在し、対応するファイルはバイト単位で一致した。独立の Python デコーダで、各枠の `lastPreSlot*` が実際の直前状態、`lastCommands` が直前の枠予約と一致することを全トレースで確かめた。以下は要約フラグだけに依存せず、座標、経路、HP、領有、通行回数を照合した結果。状態数は初期状態を含む。

| Witness | 状態数 / SHA-256先頭12桁 | 実際に起きた事象 |
|---|---|---|
| W-01a | 4 / `b2841ac4651d` | T1枠2で A0 が `1→2→3`、B1 が `4→3`。空きタイル3に同着。A0 は HP4→2 で進入し、B1 は HP2→0。3をAが領有、2・3の通行+1。 |
| W-01b | 3 / `2bfcd3efbba6` | T1枠1で `2→3` と `4→3` が同着。双方 HP4→2、出発元に残り、全タイル不変。 |
| W-01c | 4 / `55afffb99d43` | 2×4、T1枠2。A1 は `2→1` で B0 と近接、HPが双方4→2で A1 は2に残る。タイル2の空きを見込んだ B1 の `5→6→2` は通常進入できず、2戦目で残HP2の A1 を撃破して進入。 |
| W-02 | 4 / `c1baf6beee4b` | T1枠1で B1 `4→3`、枠2で B0 `5→4`。Bの別2体が実際に違う枠で進入。 |
| W-03 | 4 / `c0660ea13beb` | T1枠2。A1 `2→3→4` が HP2 の B1 を撃破して進入。途中3は中立を維持し通行+1、到着4はB領→A領で通行+1。 |
| W-08 | 3 / `d8eea7d6a540` | 左右鏡映・勢力交換で写り合う配置と予約 `1→2→3` / `5→4→3` の同着。A0・B0 は双方 HP4→2で元マス、盤面不変。 |
| W-08s | 3 / `7e426cc90447` | W-08 と同じ対称同着の具体例。 |
| W-08h | 3 / `44172e0b429c` | 対称な `2→3→4` / `4→3→2`。位置交換かつ逆向き辺の競合。A1・B1 が双方 HP4→2で元マス、盤面不変。 |
| W-09 | 7 / `a0fb498e9359` | T2枠1の `2→3` / `3→2`。双方 HP2→0、位置は -1。領有・通行・道路は不変。 |
| W-11 | 9 / `6086625e0f23` | T2枠2で A1 `4→5` が B0 を撃破し、首都5をAが領有、`Finished/WinnerA`。次の `stayFinished` では検査用要約と停止カウンタを除く全変数が不変。 |
| W-D11 | 7 / `0a178cab50a3` | T2枠1の `1→2→3` / `4→3→2` は位置交換なしの逆向き辺競合。A0 は HP4→2で勝つが、3には B0 が HP4で残る。A0 は1に留まり、B1 は消滅、全タイル不変。 |
| W-D13 | 4 / `6ecaa4fc73d6` | W-01c と同じ2×4終盤面。B0 は第1戦闘で HP4→2、A1 は第1戦闘を生存後に第2戦闘で消滅。B1 は HP4のまま `5→6→2`、6・2の通行+1、2をBが領有。 |

W-01c の「失敗」は空きマスとしての進入が失敗して近接に移ることを指す。最終的な進入まで失敗するトレースではない。W-D13 と同じ終局面であり、別種の到達例を増やすものでもない。W-08h は位置交換も成立するので、逆向きの辺だけの条件は W-D11 と `headOnReverseEdgeTest` で確認した。

## 3. オラクルの独立性

- P-01・P-10 は最終状態に直接制約をかける。P-03 と通行の不変条件は `lastPreSlot*`、実際の位置変化、枠予約から差分を復元し、`applyInfrastructure` が返す「成立した移動」の要約に依存しない。P-02 は残予約の重複と実行済みの扱いを直接検査する。TS コアの固定値アサーションと、モデルを固定したままの TS 破壊テストは相互写しでは出ない差を検出した。
- `invFailedMoveReturnsToStart` は動いた生存部隊の行き先が予約の終点かを検査する。誤って進入を許しても予約終点であればこの式だけでは通る。P-09 の独立側は「両勢力の予約部隊が死んだ」を前件にするので、競合そのものを消す欠陥を禁止できない。D-11、反撃、同着の意味は固有の期待値を持つ `run` テスト・Witness で補う必要がある。
- P-08 は同一関数を入力交換前後で評価するメタモルフィック検査。式の写しによる同値確認とは異なるが、両勢力に同じ誤りがあれば通る。イベントを含む F1 の `invP08_EventSymmetry` と、状態だけの `invP08_AnyBoard` は対象が異なる。
- W-02、W-11、W-D13 のオラクルの負例は SOL-01、SOL-03 のとおり。W-03 は独立チェッカーが実際の進入座標と通行増分も要求しており、単にモデルのイベントを読み返す形ではない。

## 4. PoC の公平性と生存性

すべて `./scripts/quint verify formal/poc_minimal.qnt --backend=tlc --tlc-config=formal/tlc.json --no-invariant` に表の指定を加え、順次実行した。弱公平性は `step.weakFair((units,lastOutcome,conflictNodes))` に対して置かれている。ここでの決着は中央進入または双方消滅。

| 指定 | 実測 |
|---|---|
| `--temporal=eventuallySettled` | 終了0。57生成 / 23 distinct / 残り0。時相性質成立。 |
| `--step=stepBroken --temporal=eventuallySettledBroken` | 終了1、時相反例。84生成 / 32 distinct / 残り0。ダメージ0では HP・位置を変えず `NoMove` と `PushedBack` の遷移を往復できる。 |
| `--temporal=eventuallySettledWithoutFairness` | 終了1、時相反例。57生成 / 23 distinct / 残り0。決着前の停留。 |

公平性は個々のプロットやプレイヤーの攻撃意欲に対する仮定ではない。実質的な状態変化を伴う `step` が有効なのに無期限で停留する振る舞いを除く。PoC の結論を本体の10T進行条件や P-12 の正式な決着処理に外挿しない。

## 5. ITF 射影の境界

- `projectEngineStateToModel` と `decodeModelState` は、座標・HP・ターン・枠・予約・所有者・通行回数・道路・行動済みを比較する。消滅後の位置・HPは生値、予約の経路と枠順は維持される。エンジン側は階層のキーを検査し、集合相当の配列は重複を消さずに並べ替える。ITF のキーと集合の重複、安全整数外、未知の構造も弾く。除外は `context`、`nextSeq` とモデルの補助項目3つ（`movedThisTurn`、`frozen`、`postFinishSteps`）。`lastStepEvents` は要約として別に比較する。
- 正規の保存トレースで除外されるダミーは W-03#2 `NotOwnUnit`、W-03#3 `InvalidPath`、W-11#3 `InvalidPath`、W-11#7 `NotOwnUnit`、W-D13#2 `NotOwnUnit` の5件。各ステップに `NoCommand` があり、別の部隊や状態は丸めていない。W-03#3で除外候補のIDを `A1` または `Ghost` に変更、あるいは `NoCommand` が1つのところにダミーを2つ置くと、実測で `summary.skippedCommands` の不一致となった。現行モデルの実在4 ID が直接除外される経路は見当たらない。
- 一方、`mbt` 情報が全状態にないことを Apalache 反例の判別に使うため、データの生成元を保証しない。 `None` の理由は照合の前に無条件で捨て得る。固定12本には除外リストの厳密なテストがあるが、生成物にはない。エンジン側は失効を除外しない。実在部隊の失効がエンジン側にある場合、モデル側の `None` を捨てても欠落が差分になる。SOL-02 で再現したのは、失効のない枠へのモデル側の余分な記録が隠れるケース。
- Apalache Witness の予約は `submitPlotsUnchecked` で再生し、別途 `submitTurnPlots` の受理を確認している。受理された検証経由の状態全体は同じトレース内では比較しない。現行コアでは受理時に同じ `submitPlotsUnchecked` を呼ぶ。MBT 付きのトレースは検証経由の返り値で再生する。

## 7. 正本・計画・判断ログ

正本のリポジトリ内スナップショットには初期3枠、10Tの正式決着、戦闘・経済の決定が残っている。配置時のコミット `8f43fa9` から対象 HEAD まで正本ファイルに差分はない。§2.0 の #1〜22、D-11・D-12・D-13、#4→#1・#3適用境界の計26行を抽出し、判断ログの対応行と逐語一致した。リポジトリの固定スナップショットを基準にした照合。

| 決定 | 縦切りでの対応 |
|---|---|
| #1〜4・#7、D-11・D-13、優先順 | `collectSlotIntents → classifyMoveConflicts → applyMovementAndCombat → applyInfrastructure` の順で適用。#3 は行き先だけを対象とし、失効した移動を外した上で分類する。#4の味方通過可・到着不可、D-11の出発元維持、D-13の残HPは固定テストと上記実測で確認。 |
| #5・#6、D-02 | 通過するだけで首都は陥落しない（十字の `passingEmptyCapitalDoesNotCaptureTest` 等）。往復は予約時に拒否、未検証入力も解決時に失効する。後続枠の失効と即決着後の残枠停止は F1 の `laterSlotSkippedWhen*`、`remainingSlotsAreSkippedAfterFinishTest` とコア単体テストに対応。 |
| #8〜12 | HP4・攻撃2・1勢力2体、縦切りは2枠、通常は海不可。TS既定値は `ruleset.ts:24`、盤面・海制約は `map-graph.ts:97` と各 preset、F1 の定数・盤面は `f1_slot_movement.qnt:19`、同:453以降。F1の経路探索は一列・正方形2×4、3×3とヘクスはエンジン側 preset。 |
| D-12、正本の勝利 | 首都陥落（同枠両方なら引き分け）を枠直後に扱い、最後の枠の首都陥落を時間切れより優先する。M2の10T終了は領土数付きの `TimeUp` と操作拒否。VPの正式決着、科学・経済勝利は後続範囲。 |
| #13〜18 | §3.3 のブラウザ確認版、両陣営の手動予約、事実文言・用語集・仮表示に対応する層は `src/web` と `docs/glossary.md`。コアのイベントは行動・要約・決着・領土数を渡す。接続表示は §3.3 に明記のとおりM3。UIの全項目網羅と操作確認は Pass 2 の範囲。 |
| #19〜22 | 履歴は PoC（`722560d`）、F1（`04569ce`）、TSコア（`7e730eb`）、ブラウザ（`e2c5838`）、縦切り監査（`7dc7c4e`）の順。計画のモデル名はF0〜F3。P-04〜P-07・P-12の正式検査、F2・F3、先着・安定生産・供給等のD-04・I-03、行動枠ボーナスD-05は後続範囲。 |

### ADR-M1-01〜03 の検証

- **01 の前提包含。** 3T一列は1T最大4部隊がそれぞれ高々1経路を成立させるので、枠前の各タイル通行回数は12以下。2T正方形2×4は8以下。D-13 の2戦闘でも、その部隊の同一枠の進入は最大1回。固定4 ID と所有者の対応は初期化・HP更新・移動で保持される。生存HPは2/4、HP0は位置 -1、重なりなし、海は中立・通行0・道路なし。陸は任意領有と `hasRoad == (traffic >= 2)`、`acted` は任意部分集合なので到達盤面を含む。モデルの予約候補は `BOARD.routes` から生成されるため、後続枠で失効する予約も `unit × route` の候補に残る。両盤面の経路表と `validPaths` の一致も `routesMatchValidPathsTest` で確認した。
- **01 の証明範囲。** `--max-steps=0` は任意に初期化した1枠入力の全域で、初期状態の式を検査する。到達盤面への適用には別途、入力域の包含が必要。枠番号は状態結果に影響せず、`invP08_AnyBoard` は盤面・行動済み・決着を比較する。イベント要約と状態機械の進行は別の検査で補う。10T縮約は A0/B0 だけが予約可能で、4部隊すべてが予約できる通常10Tとは別モデル。通常10Tの域外例は B が全待機し、T1に A1 `2→3`、以後の偶数Tで A0 `1→2` / A1 `3→2→1`、奇数Tで A1 `1→2→3` / A0 `2→1` と2枠に予約する。T9末でタイル2の通行回数12、T10枠1後13、枠2後14。SOL-04 は通常10Tへの外挿の制限を指す。
- **縮約設定の独立照合。** TSの正規のターン操作で A0/B0 各0〜1コマンドを両枠に全列挙し、各層で部隊の位置・HPと全領有が一致する状態を同値化した。本体M2の移動・戦闘・決着は通行数や道路を読まないため、タイルごとの最大通行回数は、その同値類の経路別最大値として伝播できる。21,033の集約ターン遷移を計算し、0〜6の各タイルの最大値は `[0,5,10,10,10,5,0]`。途中枠についても通行数は単調なので上限12に収まる。これはTS側の独立確認で、TLCの distinct states とは別の数。
- **02。** 一列3T・2枠は12遷移。suite の Apalache 6性質は8遷移、P-08単独の経路つき検査は4遷移。3T経路の主張には TLC の探索が必要。検査指示で停止・探索深さとゲームターンを区別している。
- **03。** `formal/tlc-f1.json` と suite の呼び出しで `maxHeap=-Xmx1G`、`workers=8` を確認。実測のワーカー・探索状態・残キューは下記。

| 独立再実行 | 実測 |
|---|---|
| `./scripts/quint test formal/f1_slot_movement.qnt --main=<module>` | 無変更の一列61件、正方形2×4 10件、10T縮約6件が通過。 |
| `./scripts/quint verify formal/f1_symmetry.qnt --main=<module> --backend=apalache --max-steps=0 --invariant=invP08_AnyBoard` | 無変更の `f1_symmetry` と `f1_symmetry_2x4` はともに State 0 成立・終了0。検査器時間はそれぞれ240.169秒と223.092秒。 |
| 同じ一列任意盤面検査、片側被弾の負例 | State 0 で反例、終了1、検査器時間10.731秒。A0 は位置1・HP2で `1→2`、B0 は位置3・HP4で `3→2→1`。辺 `1↔2` の競合で片側だけに適用されるダメージが勢力交換で反転する。 |
| `./scripts/quint verify formal/f1_slot_movement.qnt --main=f1_slot_movement --backend=apalache --max-steps=4 --invariant=invP08_PlayerSymmetry` | State 0〜4 成立、終了0。検査器時間135.607秒。 |
| `./scripts/quint verify formal/f1_slot_movement.qnt --main=f1_slot_movement --backend=tlc --tlc-config=formal/tlc-f1.json --invariants ...` | 終了0。1,417,570生成 / 1,047,745 distinct / 深さ14 / 残キュー0。8ワーカー・1024MBヒープ、検査器時間148.201秒。ADR-M1-02 の状態数と深さを再現。 |
| 10T縮約で `traffic ∈ 0..12` を検査 | 一時監査モジュールを `--backend=tlc --tlc-config=formal/tlc-f1.json` で実行。終了0。753,548生成 / 574,119 distinct / 深さ42 / 残キュー0。上限12、TimeUpの決着条件、P-08の状態・要約、HP・重なり・海・通行整合が成立。 |
| 一列通常10Tの前提外到達 | 通常の一列10T（予約可能4部隊）の一時監査モジュールで、上記の予約列を `./scripts/quint test` で実行。T10枠2の直前に当該タイルの通行回数13を得る期待値テストが1件通過。 |

一列 TLC には suite と同じ15性質を渡した。10T縮約 TLC の追加不変条件は全タイルの `0 <= traffic <= 12` と、首都陥落のない最終ターンの `GameOver` における `TimeUp` との対応。一列・正方形2×4の Apalache 8ステップ検査と、正方形2×4の TLC 全探索は、この再実行セットに含めていない。2×4の任意盤面に対する P-08 状態検査は上表のとおり。

## 独立実行の範囲と作業ツリー

- 破壊テストからの復元後にも `npm test` を実行し、30ファイル・882件の通過を再確認した。初回の事前処理では固定シード ITF を一時コピー内で再生成し、保存 Witness は固定側と手元の生成物側を照合した。Apalache Witness の全12本の再生成は行っていない。
- すべての Quint 呼び出しは `./scripts/quint` 経由。個別の検査と Apalache/TLC は直列で実行した。最初と復元直後の `npm test` では、事前処理の [generate-f1-traces.mjs:61](../../../scripts/generate-f1-traces.mjs#L61) が `Promise.all` により2件の Quint シミュレーションを並列起動し、監査の直列指定に反した。直列の再実行では一時コピーのみで `for (const job of jobs) await generate(job)` に変更した。再実行は30ファイル・882件すべて通過。固定シード70本の `vars` と `states` は先に生成したものとすべて一致した。
- 保存された検証報告の数値は実測として扱っていない。Pass 2 の網羅的順列探索、UI・実機、正本の外部コピーとの照合は今回の判定範囲外。
- M3 で重要になる追加イベントや補助履歴を W-02 と同様にモデル自身の集計だけで検査すると、モデルと実装の整合性を保ったまま取りこぼしが起きる。SOL-01・SOL-02 を直してから、補給・収穫等の Witness に同じ射影と事象確認を広げる。
- 監査開始時と報告書作成前の `git status --porcelain=v1 --untracked-files=all` は空。破壊テストはすべて一時コピーで行った。当初は依存ディレクトリを参照して実行したため、作業ツリー側の既存 Vitest キャッシュが更新された。以後は依存ディレクトリも一時コピー内に分離した。納品時に追跡済みファイルの差分と、未追跡パスを再確認した。
