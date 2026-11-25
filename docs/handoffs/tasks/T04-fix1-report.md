# T04-fix1 完了報告：A01 監査指摘の修正

- 実施日: 2026-11-26
- 担当: Claude Code（Opus 5.5）
- ブランチ: `main`（push はしていない）
- 結果: **A01-01〜A01-05 の5項目を修正**。最終確認コマンドはすべて終了コード0、形式検証は42/42 PASS。`src/` と `docs/handoffs/audits/` は変更していない

確認してほしい点:

1. **W-01c の判定は、指示書の「目的地に進入せず」を文字どおりには取っていない**（3節）。現在の HP4・攻撃力2 では、追従側は必ず撃破して進入する（`obsFollowerAlwaysKills`、TLC で成立）ため、文字どおりの事象は到達しない。
2. **通常10Tの通行回数は、監査と指示書の値より早く・大きく超える**（4節）。監査の例は T10 枠1後13・枠2後14。T7 枠2後に13、T10 枠2後に19 になる正規の予約を再現した。文書には両方を書いた。
3. TLC の状態数が少し増えた（補助変数の情報が増えたため。6節）。

## 1. 修正と Red の確認

| ID | 修正 | 修正前の失敗（Red） |
|---|---|---|
| A01-01 | 独立チェッカーは `movedThisTurn` を読まず、連続する2状態の位置の差と予約から進入を数える。モデルの `movedThisTurn` は枠・部隊・出発元・到達先の記録（`SettledEntry`）にし、不変条件 `invMovedThisTurnIsActual` で実進入と照合。生成述語 `w02` は、前の枠の到達先に生きていることと、後の枠の位置差・予約を要求 | W-01b の補助変数を差し替えた負例（部隊IDの集合／進入の記録の2形）が W-02 として通過。Quint の負例3件も失敗 |
| A01-02 | **モデル側で根絶**。失効要約を最後に `UNIT_IDS` で絞り、`splitDummySkips` と `excludedDummySkips` を撤廃。失効は1件も除かず比べる | 旧照合では、`None` のない反例に `None / UnitDead`・未知理由・`NotOwnUnit`・`InvalidPath` を足した4件が一致扱い |
| A01-03 | W-11 は最初の決着から最後まで、観測できる10項目の不変と `GameOver` を要求。W-01c・W-D13 は当事者3体を予約・位置・HPから特定（モデル・スクリプト両方）。`not_W11` も `phase == GameOver` を要求 | W-11 の変更11項目と `phase=Plotting`、第1戦闘の相手のHPを4に戻した固定反例など、単体テスト36件中の該当分が失敗 |
| A01-04 | `f1_symmetry.qnt`・ADR-M1-01・検証レポート（`run-quint-suite.mjs` の制約欄）に前提境界を明記。通行回数の上限を `P08_MAX_TRAFFIC` の1か所にし、TLC の不変条件 `invP08_TrafficWithinRange` で確認 | 文書・境界テスト7件が失敗 |
| A01-05 | `open-questions.md` §3 に行を追加。仕様とコードは変えない | 文書テスト1件が失敗 |

A01-01・A01-03 の `f1-witness.test.ts` は修正前に36件失敗、A01-02 の照合テストは17件失敗（旧フィクスチャでの実行）。

`invMovedThisTurnIsActual` は、記録の枠番号を1に固定する変異と、同着の部隊を進入と記録する変異の両方を、シミュレータで検出した。

## 2. A01-02 の原因と確かめ方

- `None` は Apalache の検査式の上では失効要約に**含まれない**。`skippedCommands.forall(s => s.unit != "None")` は4ステップで成立した。反例を書き出すときにだけ現れる。
- 書き方ごとに、`NoCommand` を含む反例で `None` の有無を比べた。

| 書き方 | `unit: "None"` の件数 |
|---|---|
| 変更前 | 補助の反例6種すべてで1〜2件。W-03 と W-11 でも2件ずつ |
| `PLAYERS` を `NoCommand` で絞る | W-03・W-D13 は0件、W-11 に1件残る |
| さらに `checked` を `UNIT_IDS` で絞る | 6種すべてに1〜2件残る |
| **失効要約を最後に `UNIT_IDS` で絞る（採用）** | 6種すべて0件。再生成した Witness 12本も0件 |

- 規則は変わらない。未知の部隊の命令は、絞り込みより前の `units.get` で評価できない。
- 検査器の内部仕様に依存するため、再発は `witnessSkipTest`・`artifactSkipTest`（失効は予約された実在の部隊だけ）と、除外のない再生照合が検出する。

## 3. W-01c・W-D13 の判定

| 役 | 条件 |
|---|---|
| blocker（追従側の味方） | leader の行き先にいる。第1戦闘で2減り、同じマスに残る |
| leader（先行する敵） | 追従側の行き先にいて、blocker のマスへの予約を持つ。反撃後も残HPがある |
| follower（追従側） | leader のマスへの予約を持ち、出発元から近接する。撃破すれば無傷で進入、残れば反撃を受けて出発元に残る |

W-D13 はさらに、leader が HP4 から始まり、残HP2で第2戦闘を受けて消滅し、follower が進入することと、第2戦闘の要約を求める。leader の途中の残HPは状態に出ないので、blocker が耐えて残ったこと（＝反撃した）から導く。

## 4. A01-04 の境界値

3番のマスを毎ターン3部隊が通る予約を、TS エンジンの検証つき予約で再現した（`trafficBeyondRangeTest`）。T3 までは12以下、T7 枠1後12・枠2後13、T10 枠1後18・枠2後19。

`LINE7` 3T・`BOARD_2X4` 2T・10T縮約は、TLC の全探索で `0..12` に収まる。現在の ADR の対象に影響はない。

## 5. 変更ファイル

| ファイル | 内容 |
|---|---|
| `formal/core_types.qnt` | `SettledEntry` を追加 |
| `formal/f1_slot_movement.qnt` | 失効要約の絞り込み、`movedThisTurn` の型、`invMovedThisTurnIsActual`、`invP08_TrafficWithinRange`、`P08_MAX_TRAFFIC` |
| `formal/f1_symmetry.qnt` | 前提境界のコメント、上限の共有 |
| `formal/witnesses/f1_witnesses.qnt` | `w02`・`w01c`・`wD13`・`not_W11` の強化、run テスト8件 |
| `scripts/f1-witness.mjs` | W-02・W-11・W-01c・W-D13 の判定。補助変数を判定に使わない。map の並びをそろえる |
| `scripts/run-quint-suite.mjs` | TLC の不変条件2件と、制約欄2件 |
| `package.json` | `formal:test:f1` に Witness 述語の run テスト2モジュールを追加 |
| `tests/mbt/state-projection.ts`、`replay-runner.ts` | 失効の除外を撤廃 |
| `tests/mbt/fixtures/witnesses/*.itf.json` | 再生成した12本に更新 |
| `tests/mbt/helpers/engine-mutations.ts`、`tests/mbt/*.test.ts`、`tests/unit/*.test.ts` | テスト。新しい反例の部隊・座標に合わせた期待値の更新を含む |
| `docs/decisions/decision-log.md` | ADR-M1-01 の前提境界、ADR-M1-02 の状態数 |
| `docs/decisions/open-questions.md` | A01-05 |
| `docs/handoffs/reports/latest-verification.md` | 自動生成 |

## 6. 追加テスト

Vitest は 882 件から 981 件。

| ファイル | 追加テスト |
|---|---|
| `tests/unit/f1-witness.test.ts` | W-02: `twoEntriesTest`、`auxiliaryIgnoredTest`、`forgedPushbackFixtureTest`、`forgedPushbackSceneTest`、`oneEntryTest`、`sameUnitTest`、`differentPlayersTest`、`differentTurnsTest`、`sameSlotTest`、`wrongDestinationTest`、`uncommandedTest`、`diedOnEntryTest`、`preSlotCopyIgnoredTest` |
| 同上 | W-11: `finishedFrozenTest`、`finishedNoStepTest`、`finishedMapOrderTest`、`finishedChangedTest`（11項目）、`finishedPhaseTest`、`finishedWinnerTest`、`finishedPhaseFixtureTest` |
| 同上 | W-01c・W-D13: `chainTest`、`chainNegativeTest`（15種）、`secondFlagTest`、`initialHpTest`、`survivingLeaderTest`、`chainFixtureTest` |
| `tests/mbt/f1-conformance.test.ts` | `witnessSkipTest`、`forgedSkipTest`（7種）、`forgedMovedTest`、`artifactSkipTest`、`artifactForgedSkipTest`（7種） |
| `tests/mbt/state-projection.test.ts` | `witnessNoDummyTest`、`skipKeptTest`（7種）、`manySkipsKeptTest` |
| `tests/mbt/replay-runner.test.ts` | `noExclusionTest` |
| `tests/unit/p08-boundary.test.ts`（新規） | `trafficBeyondRangeTest`、`rangeSharedTest`、`rangeCheckedTest`、`boundaryDocTest`（4種）、`targetTileQuestionTest` |
| `tests/unit/messages.test.ts` | `conflictHeadOnTargetTileUnusedTest` |
| `formal/witnesses/f1_witnesses.qnt` | `w02ActualEntriesTest`、`w02ForgedPushbackTest`、`w02ForgedTwoPushbacksTest`、`w02ForgedSecondEntryTest`、`chainIsWitnessTest`、`chainFirstCombatNegativeTest`、`chainSecondCombatNegativeTest`、`chainD13OnlyNegativeTest` |

ダミー除外の旧テスト（`witnessDummyTest`、`dummy*Test`、`mixedDummyTest`、`unknownUnitKeptTest`）は、除外がなくなったため上のテストに置き換えた。

## 7. 実行ログ

| コマンド | 結果 |
|---|---|
| `npm run typecheck` | 終了コード0 |
| `npm run quint:check` | 終了コード0（run テストは一列61・2×4 10・10T縮約6・共通型9・Witness 述語 4＋4 ほか） |
| `npm test` | 終了コード0。31ファイル・981件 |
| `npm run mbt:fresh` | 終了コード0。273件（新規シード 1083692824） |
| `npm run build` | 終了コード0 |
| `node scripts/run-quint-suite.mjs` | 終了コード0。42/42 PASS。Apalache と TLC は1件ずつ直列に実行 |

固定シード 20261125 のトレース（一列50本・2×4 20本）は再生成して全ステップ一致。

| TLC | generated | distinct | 深さ | 残り | 変更前の distinct |
|---|---|---|---|---|---|
| 一列 3T（17性質） | 1,421,660 | 1,051,835 | 14 | 0 | 1,047,745 |
| 2×4 2T（16性質） | 3,424,497 | 2,478,648 | 10 | 0 | 2,470,788 |
| 10T縮約（16性質） | 762,306 | 582,877 | 42 | 0 | 574,119 |

増えたのは、`movedThisTurn` が部隊だけでなく出発元・到達先も区別するようになったため。規則は変えていない。

### SHA-256（レポートの値とファイルの一致を確認）

| ファイル | SHA-256 |
|---|---|
| `formal/core_types.qnt` | `20c334329fed64c0a6f4a360f8a9ade59ddbc877379a4f3af11031c99bbc8905` |
| `formal/f1_slot_movement.qnt` | `d9fd83217e91a25c2b2132cd0c55e4c039310c83aaed549c833f71d070e3ffc1` |
| `formal/f1_symmetry.qnt` | `9c4bd14eeb488d13096ba652cd3fe3c0090b508e4bb67de89d586173141cc10f` |
| `formal/witnesses/f1_witnesses.qnt` | `05c65b5c382bfac6d2809293292e3880a814bcbb54e61d91781e623523cf959f` |

### 再生成した Witness 12本

12本とも、独立チェッカーと全ステップ再生が一致し、`None` の失効は0件。フィクスチャは `artifacts/witnesses` とバイト一致。W-01a・W-01b・W-02・W-03・W-D13 は全状態の位置・HP・予約を読んで確認した。残りは最終状態の要約と2つの検査で確認した。

| ID | 最終状態 |
|---|---|
| W-01a | T1枠2、A0 1→2→3 と B1 4→3 が同着。A0 が3へ進入（HP2）、B1 消滅 |
| W-01b | T1枠1、A0 1→2→3 と B1 4→3 が同着。双方 HP2 で出発元 |
| W-01c | T1枠2、A1 2→6 と B1 5→1→2。A1 消滅、B0 6で HP2、B1 は2へ進入 |
| W-02 | T1枠1で B0 5→4→3、枠2で B1 4→5 に進入 |
| W-03 | T1枠2、B1 4→3→2。3は中立のまま通行回数1、2は B 領 |
| W-08 | T1枠1、A1 2→3 と B1 4→3 が対称に同着 |
| W-08s | T1枠1、A0 1→2→3 と B0 5→4→3 が対称に同着 |
| W-08h | T1枠1、A1 2→3→4 と B1 4→3→2 が対称にすれ違い |
| W-09 | T2枠1、A0 と B0（ともに HP2）が3で相打ち |
| W-11 | T2 に B の首都陥落勝利、決着後1ステップ |
| W-D11 | T2枠1、A0 が B1 を破るが、行き先に第三の部隊がいて1に残る |
| W-D13 | T1枠2、B1 5→6 が A0 に反撃され HP2、A1 2→1→5 が撃破して進入 |

## 8. 残る制約

- `None` の消滅は、採用した書き方での実測による。Apalache の版を変えたときは再確認が要る（再発すれば照合テストが落ちる）。
- W-01c の「leader が残る」枝は、現在の HP・攻撃力では到達しない。合成した場面の単体テストだけで確認した。
- 通常10Tの `LINE7` を P-08 の対象にするには、`P08_MAX_TRAFFIC` の見直しと再検証が要る。

## 9. 作業の学び

- 作ったもの: A01 の差し戻し5項目の修正。
- ペイン: 検査側が、モデルの書いた補助変数を「実際に起きた証拠」として信用していた。指示書の境界値も、実測すると別の値が出た。
- 試した改善: 補助変数は不変条件で実状態と照合し、独立チェッカーからは読まない。文書の数値は、再現テストで固定する。
- 次回確認すること: M3 の収穫・生産の Witness を、最初から前後状態だけで判定できるか。
