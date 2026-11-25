# T02 完了報告：TypeScript 純粋ゲームエンジン（M2縦切り）

- 実施日: 2026-11-25
- 担当: T02a・T02b は先行フェーズ、T02c（本報告の筆者）は Claude Code (Sonnet 5.5)
- ブランチ: `main`（push はしていない）
- 結果: **受け入れ条件1〜5を満たした**。`npm run typecheck` は終了コード0、`npm test` は19ファイル・370テストがすべてPASS（T02c の着手前は15ファイル・326テスト）。作業ツリーはクリーン
- T02c でコアのバグは見つからなかった。`src/core/` は一行も変えていない（変更はテストとテスト用ヘルパーだけ）

## 1. T02c の変更ファイル

| ファイル | 内容 |
|---|---|
| `tests/unit/core-permutation.test.ts`（新規・6件） | 入力の並べ方・同じ勢力の部隊の呼び名・勢力 A/B の入れ替えに対する不変 |
| `tests/unit/core-grid-compare.test.ts`（新規・13件） | 2×4・3×3 の正方形4近傍とヘクスの対比、ビルダー盤面（odd-r・even-r） |
| `tests/unit/core-cross5.test.ts`（新規・15件） | cross5 での #5 と、中間交差の非競合（#1）の全列挙 |
| `tests/unit/core-replay.test.ts`（新規・10件） | 決定論的リプレイ、不変条件、時間切れ、台本どおりの対局 |
| `tests/unit/helpers/core-fixtures.ts`（追記） | `moveCommandsOf`・`candidateCommands`（全コマンドの列挙）、`createLcg`（固定シードの疑似乱数。テスト内だけで使い、`src/core` には置かない） |
| `docs/handoffs/tasks/T02-report.md` | 本報告 |

コミット（すべて日本語・バッククォートなし・追加テストを列挙）:

- `5805439` 順列不変テスト
- `c6beb60` 正方形4近傍とヘクスの対比テスト
- `5550465` cross5 のテスト拡充
- `a8735a8` 決定論的リプレイのテスト

T02c はコアの実装を伴わない追加テストだけなので、Red→Green の組ではなく、テスト単独のコミットにした。各テストは追加時点で現行実装に対して通る（コアに不備がないことの確認を兼ねる）。

## 2. 追加テスト一覧（T02c・44件）

### core-permutation（6件）
- `keyOrderIndependentTest`: 予約のキー順（B→A）・部隊表のキー順・行動済みの並びを変えても、状態もイベント列も同じ（全6盤面、全コマンド組）
- `rejectionIndependentOfPlayerOrderTest`: 検証が勢力の処理順に依存しない（P-02）
- `unitRelabelTest`: 同じ勢力の2部隊の呼び名の入れ替え（A0↔A1、B0↔B1、両方）。結果は呼び名の入れ替えだけ違う
- `unitRelabelEventsAreNotVacuousTest`: 上の比較が空振りしない対照
- `swapPlayersWholeTurnTest`: 対称盤面4種で、入れ替えてから解決しても解決してから入れ替えても同じ（P-08、1ターン全体・全コマンド組）
- `swapPlayersNamesOnlyWholeTurnTest`: 対称写像のない3×3ヘクスと cross5 でも、呼び名・首都・勝者の入れ替えで1ターンの結果が対称（P-08）

### core-grid-compare（13件）
- `extraHexEdgesTest`（2×4・3×3の2件）: ヘクスの辺は正方形の辺に斜めの辺を足したもの（2×4は 1-4・2-5・3-6、3×3は 1-3・2-4・3-7・4-8）
- `startNeighborsTest`: 初期部隊の位置の隣接。3×3ヘクスは A0@2 だけが中央 4 へ1歩で届き、B0@6 は増えない
- `sameSetupTest`: 首都・領有・初期部隊・タイルIDが同じで、`layoutMeta` の種類だけ違う
- `hexOnlyMoveValidationTest`: 斜めの1歩は正方形で `NonAdjacentStep`、ヘクスで受理
- `hexOnlyMoveResolveTest`: 2×4ヘクスで 3→6 の1歩。正方形では未検証提出が `InvalidPath` で失効
- `hexOnly3x3AsymmetryTest`: 3×3ヘクスで中央 4 へ1歩で届く部隊の違い
- `headOnOverExtraEdgeTest`: 斜めの辺での正面すれ違い（#1・#7）
- `sharedEdgeEquivalenceTest`: 正方形で有効な全コマンド組の1ターンは、ヘクスでも同じ状態・同じイベント列
- `hexCommandSupersetTest`: ヘクスのコマンドは正方形のコマンドを含み、増分は斜めの辺を使うものだけ
- `builderEqualsPresetTest`: ビルダー（`buildSquare4Grid`・`buildHexGrid`）の盤面が固定プリセットと辺・地形で一致
- `builderBoardsPlayTest`: ビルダー盤面6種（2×4・3×3 × 正方形・odd-r・even-r）を初期化し、全コマンド組を解決して不変条件（P-01・P-03・P-10）を確認
- `evenRDiffersFromOddRTest`: even-r と odd-r で斜めの辺が違う

### core-cross5（15件）
- `passEveryArmPairTest`: 任意の腕から中心（B の首都）を通って別の腕へ抜けても陥落せず、通行回数だけ増える（18通り、#5）
- `arriveAtCenterCapturesTest`: 空の中心への到着で陥落して A の勝ち
- `occupiedCenterBlocksPassTest`: 枠開始時に敵が中心にいれば通過は `EnemyOnWaypoint` で失効（#4）
- `occupiedCenterMeleeDoesNotCaptureTest`: 敵のいる中心への到着は近接攻撃。撃破できなければ陥落しない
- `enemyLeavingCenterStillBlocksTest`: 同じ枠で敵が出て行っても通過は失効し、次の枠の到着で陥落
- `passThenArriveAcrossTurnsTest`: 通過では通行回数と道路化だけ。次のターンの到着で陥落
- `midCrossingNoConflictTest`: 4つの腕を A0・B0 の出発と到着にちょうど使う18通りで、中心を共有しても競合せず通行は2回（#1）
- `sameOwnerCrossingTest`: 同じ勢力の部隊の交差も競合しない
- `swapThroughCenterIsHeadOnTest`: 出発と到着の交換は正面すれ違い（9通り）
- `sameDestinationViaCenterTest`: 中心を通って同じ腕へ向かえば同着競合（18通り）
- `sharedEdgeHeadOnTest`: 同じ辺の逆向き通行は正面すれ違い（18通り。下の3節）
- `arriveWhileOtherPassesTest`: 一方の到着と他方の通過は競合せず、通過側が A の首都に着けば同時陥落の引き分け（18通り）
- `centerOccupantBlocksBothTest`: 中心にいる敵の規則は通過する側だけに効く
- `crossSwapTest`: 呼び名を入れ替えた世界で対称に解決される（7ケース）
- `initialCrossTest`: 初期配置と、中心に B がいる場合の到着

### core-replay（10件）
- `sameSeedSameGameTest`: 全6盤面・5シードで、同じシードから2回遊ぶと予約・各ターン後の状態・イベント列・最終状態が一致
- `stepwiseEqualsFullTurnTest`: 1操作ずつ（提出・枠・ターン終了）の再生と一括実行が同じ状態・イベント列
- `jsonRoundTripReplayTest`: 予約とイベントが JSON で往復でき、往復後の予約から同じ結果を再現
- `seedsActuallyVaryTest`: シードが違えば遊びも違う（自明な一致の対照）
- `replayDoesNotMutateInputsTest`: 凍結した入力で再生しても書き換えない
- `invariantsAlongReplayTest`: 各ターン後に、重なりなし・消滅は盤外・海山は無所有・道路は通行回数の閾値と一致・通行回数は減らない（P-01・P-03・P-10）
- `eventSeqContinuousTest`: イベントの通し番号は0から連番
- `finishedGameFreezesTest`: 決着後の提出は `GameFinished` で拒否、枠の解決とターン終了は `GameFinishedError`（P-11）
- `timeUpReplayTest`: 全盤面で何もしない10ターンは同じ `TimeUp` になり領土数を集計、以後は拒否（D-12）
- `scriptedGameTest`: 手で追った台本どおりの3ターンの対局（linear7：近接・味方通過・道路化・首都陥落）。手計算の値と実装が一致した

## 3. 発見と、仕様として明文化した挙動

- **T02a・T02b のコアにバグは見つからなかった**。以下はすべてテスト側の誤解で、実装は仕様どおりだった。
- **同じ辺の逆向き通行は、出発と到着の交換でなくても正面すれ違いになる**。cross5 で、A0 が `s→0→t`、B0 が `t→0→e`（e≠s）と動くと、A0 の最後の辺 `0→t` と B0 の最初の辺 `t→0` が同じ無向辺の逆向きなので競合する。「B0 が t から出て行くので A0 が入れる」という #3（後から入る側の進入）にはならない。2歩の経路で十字を通る限り、#3 は十字では作れない。`sharedEdgeHeadOnTest` が固定する。
- **決着後の操作の扱いは2種類**: `submitTurnPlots` は `{ ok: false, rejections: [{ reason: 'GameFinished' }...] }` を返し、`resolveNextSlot`・`endTurn` は `GameFinishedError` を投げる。T03 の `stayFinished` との対応づけで区別が要る（4節）。
- テスト用の配置で、**B の部隊を A の首都の上に置くと、枠を解決する前に A の首都が B 領になって決着する**（`plottingState` は部隊の足元を領有するため）。cross5 のテストでは B の出発を腕 2・3・4 に限った。実装の誤りではない。

## 4. T03（ITF 照合）への申し送り

1. 1操作 = 1ステップの対応: `submitPlotsUnchecked` ↔ `plotUnchecked`、`submitTurnPlots` ↔ `PlotTurn`、`resolveNextSlot` ↔ `ResolveSlot`、`endTurn` ↔ `EndTurn`。いずれも `{ state, events }` を返す（`submitTurnPlots` は拒否のとき `{ ok: false }`）。
2. 状態の比較は `GameState` の9項目（`turn`・`phase`・`slot`・`status`・`winner`・`units`・`tiles`・`plots`・`actedThisTurn`）。`EngineState` が足す `context`・`nextSeq` は F1 に対応する変数がないので除く。
3. `stayFinished` の対応: 決着後に `resolveNextSlot`・`endTurn` を呼ぶと例外、`submitTurnPlots` は拒否結果。**状態は変わらない**ことで照合する（`finishedGameFreezesTest` が同じ確認をしている）。`submitPlotsUnchecked` も決着後・フェーズ違い・枠数違いは例外（予約の中身は検査しない）。
4. `swapPlayersState` は対称写像（`mirrorMap`）のある盤面専用（linear7・2×4 の2種・3×3正方形）。3×3ヘクスと cross5 は `mirrorMap: null` で `RangeError`。P-08 の照合をこれらの盤面で行うなら、`tests/unit/helpers/core-fixtures.ts` の `swapContext`・`swapUnits`・`swapTiles`（位置を変えず呼び名・首都・勝者を入れ替える。F1 の `swapConfig` と同じ定義）を使う。
5. 乱数は T02c の `createLcg`（テスト内だけ）。ITF トレースの `mbt::nondetPicks`（`a1`・`a2`・`b1`・`b2`）をそのまま `plan([a1, a2], [b1, b2])` に渡せば再生できる。全コマンドの列挙は `candidateCommands`。
6. `tests/unit/core-replay.test.ts` の再生部分（`replayStepwise`）は、ITF を読み込む処理の骨組みに流用できる。

## 5. T04（文言）への申し送り

1. 予約の拒否理由は11種（`PlotRejectionReason`）。`detail` は開発者向けの事実の補足で、画面の文言は `reason` から組み立てる。勢力ごとに1件（`PlayerPlotRejection`）。
2. 枠の解決で失効する理由は6種（`SkipReason`）。検証を通した予約では、`FriendAtDestination`・`EnemyOnWaypoint`・`UnitDead`（枠1で消滅した部隊の枠2、D-02）が起きる。`NotOwnUnit`・`AlreadyActed`・`InvalidPath` は、検証を通した予約では起きないはず（検証と1部隊1ターン1コマンドで先に拒否されるため。**推論であり、網羅テストはしていない**）。ただし未検証の提出（`submitPlotsUnchecked`）では起きるので、`messages.ts` は6種すべてを持つこと。
3. イベントは12種で、すべて事実だけを持つ（演出情報なし）。`seq` はゲーム開始からの通し番号で、ターンをまたいで連番。時間切れの `GameFinished` は `slot: 0` で、`territoryCounts` を持つ。時間切れのときだけ `TurnEnded.nextTurn` が `null`・`timedOut: true`。
4. 同時陥落は `winner: 'Draw'`、時間切れは `winner: 'TimeUp'`。勝敗は出さない（D-12）。
5. 正面すれ違いの文言は、出発と到着の交換だけでなく**同じ辺の逆向き通行**（3節）も含めて考える。`ConflictResolvedEvent` の `conflictType: 'HeadOn'` は、交換と同じ辺の逆向き通行を区別しない。文言を分けるなら、`unitIds` と `targetTile` と、枠の要約の `settledMoves`・`lastCommands` の経路から導く。
6. 3×3 ヘクスは盤面が点対称でなく、A0 だけが中央 4 へ1歩で届く（`hexOnly3x3AsymmetryTest`）。盤面の有利不利は確かめていない（未検証）。

## 6. M2 スコープ

`src/core/` は DOM・IO・時刻・乱数・`src/web/` に依存しない（`core-purity.test.ts` が全ファイルを検査）。先着収入、安定生産、補給接続・飛び地計算、道路の経済・補給効果、施設建設、徴兵、追加研究、技術伝播、VP計算・VP勝敗、AI、霧、BGM/SE は含めていない。T02c ではこれらに触れる変更をしていない。

## 7. 作業の学び

- 作ったもの：T02c の単体テスト44件（順列不変・正方形とヘクスの対比・cross5・決定論的リプレイ）とこの報告。
- ペイン：
  - テストを書いて走らせたら、順列不変で1件、cross5 で5件、リプレイで3件が落ちた。原因はすべてテストの書き間違いで、実装は仕様どおりだった。
    - (1) cross5 の3件：B の部隊を A の首都の上に置いたため、枠を解決する前に A の首都が B 領になって決着していた（`plottingState` は部隊の足元を領有する）。
    - (2) cross5 の1件：十字では「出て行く敵に続いて入る」（#3）が作れず、同じ辺の逆向き通行（#1）になる（3節）。
    - (3) cross5 の1件：往復経路を予約してしまい、検証で拒否された。
    - (4) リプレイの3件：決着後の `submitTurnPlots` は例外でなく拒否結果を返す仕様（3節）の取り違え。
    - (5) 順列不変の1件：呼び名を入れ替えた側と元の側の比較の向きを取り違えた。
  - (1) は `plottingState` が足元を領有する仕様を知らないと気づきにくい。ヘルパーの説明にその一文はなかった。
- 試した改善：落ちたテストは、実装を疑う前に「テストの前提」と仕様（形式モデル・既存テスト）を先に突き合わせた。(2) は仕様どおりだったので、テスト名と期待を仕様に合わせた。
- 結果：実装の修正は不要で、人間の介入もなかった。次回確認すること：`plottingState` のような「結果を整えてくれるヘルパー」の前提を、使う前にヘルパー側の説明で読めるようにするか（今回は追記していない）。T03 で ITF と照合するときに、同じ全コマンド列挙が使えるか。
