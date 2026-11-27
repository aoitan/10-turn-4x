# V3-T03 完了報告（v0.3 F1 の ITF リプレイ照合・v0.2 退役）

- 担当: Claude Code（Opus 5.5）
- 指示書: [V3-T03-f1-turn-mbt.md](./V3-T03-f1-turn-mbt.md)
- 結果: **完了**。指示書の検証コマンドはすべて終了コード0。`tests/regressions/itf/` に残っているのは `.gitkeep` だけ。

## 1. 結果の要約

| 項目 | 結果 |
|---|---|
| 固定シード 20261127 の `--mbt` トレース50本（`artifacts/v3-traces`） | 50本すべてで全25状態が一致 |
| 固定 Witness 8本（`tests/mbt/fixtures/witnesses/W-01〜W-08`）と生成版8本（`artifacts/v3-witnesses`） | 16本すべてで全ステップが一致し、`checkTurnWitness` も成功。固定版と生成版はバイト単位で一致 |
| `npm run mbt:fresh`（新規シード50本） | 2回実行し、どちらも50本すべて一致（seed=905964761、1510053567） |
| ミュータント（故意に壊したエンジン） | 13種すべてを検出し、回帰ITFと差分JSONを一時ディレクトリへ保存した |
| v0.2 同時プロット用ファイル | 指示書の一覧を削除（Git タグ `v0.2-m2-approved` に残っている） |
| 変更禁止ファイル | `formal/f1_turn_*.qnt`・`formal/witnesses/f1_turn_witnesses.qnt`・`scripts/run-v3-quint-suite.mjs`・`docs/handoffs/reports/v3-verification.md`・`src/core/**`・`src/web/**`・`tests/unit/web-*.test.ts`・`tests/unit/messages.test.ts` は変更なし |

## 2. 変更ファイル

### 新規・刷新

| ファイル | 内容 |
|---|---|
| `scripts/generate-f1-traces.mjs` | `formal/f1_turn_movement.qnt`（`--main=f1_turn_movement --mbt --max-steps=24`）からシード 20261127 で50本を `artifacts/v3-traces` に生成する。`--fresh` で `artifacts/v3-fresh-traces` にも生成する（`F1_SEED` で再現可能）。quint run は1回あたり約2秒なので直列に1回ずつ実行し、`seed.json`（model・main・seed・maxSamples・maxSteps・traces）を出力する |
| `tests/mbt/state-projection.ts` | `EngineState` とモデルの状態変数8つ（turn・activePlayer・phase・remainingSlots・status・winner・units・tiles）を1対1で正規化する。部隊は8項目、タイルは3項目をすべて比べる。比べない変数は検査用の `lastAction`・`frozen`・`postFinishSteps` の3つだけ（`lastAction` は要約と遷移前の写しとして別に照合する）。エンジン側で落とす `boardId`・`board`・`config`・`victoryReason`・`nextSeq` と、部隊ID・タイルID・地形は、落とす前にほかの項目との食い違いを確かめる。知らない項目があれば例外にする |
| `tests/mbt/replay-runner.ts` | ITF を TS エンジンで1ステップずつ再生する。`--mbt` トレースは `mbt::actionTaken`・`mbt::nondetPicks`（id・dst・target）から操作を決め、状態差から逆算した操作とも突き合わせる。Witness は、連続する状態の部隊の位置・HP・手番・決着から `stepUnit`・`attackUnit`・`endPlayerTurn`・決着後の停止を逆算する。決着後は全部隊×全マスの移動・攻撃と手番終了がすべて `GameFinished` で拒否され、状態もイベントも変わらないことを確かめる。`lastAction` の遷移前の写しが1つ前の状態と違えばトレースの不備（`ItfReplayError`）とする。不一致があれば、回帰ITFと差分JSONを保存先（既定は `tests/regressions/itf/`、テストでは一時ディレクトリ）に書き出す |
| `tests/mbt/helpers/engine-mutations.ts` | v0.3 規則のミュータント13種（§4） |
| `tests/mbt/f1-conformance.test.ts` | 固定シード50本・新規シード50本（`F1_FRESH=1`）・Witness 8本＋生成版の照合、主要事象のカバレッジ、ミュータントの検出 |
| `tests/mbt/state-projection.test.ts`・`tests/mbt/replay-runner.test.ts` | v0.3 用に書き直した単体テスト |
| `tests/mbt/fixtures/witnesses/W-01〜W-08.itf.json` | `artifacts/v3-witnesses` からそのままコピー（バイト一致はテストで確かめる） |

### 修正

| ファイル | 内容 |
|---|---|
| `package.json` | `formal:typecheck:f1`・`formal:test:f1`・`formal:simulate:f1` を削除。`quint:check` は smoke・poc・v3 だけを実行する。`quint:verify:all` は `node scripts/run-v3-quint-suite.mjs` を実行する |
| `README.md` | コマンド表を v0.3（v3 のスクリプト、50本、レポートの場所）に合わせた |
| `docs/handoffs/reports/latest-verification.md` | **`v3-verification.md` をそのまま正規レポートにする**方針を採った。このファイルは、正規レポートと v0.2 版の保存先（タグ）を示す案内だけにした。`v3-verification.md` 本体は編集していない |
| `tests/mbt/itf-parser.ts`・`tests/mbt/itf-parser.test.ts` | コメントとテストの例のモジュール名を v0.3 の名前にした（動作は変えていない。`itf-smoke.test.ts` との互換も保っている） |
| `tests/unit/helpers/core-play.ts`・`tests/unit/core-t02c-property.test.ts` | §5 の、V3-T02 由来の偽陽性の修正と回帰テスト |

### 削除（v0.2）

`formal/core_types.qnt`、`formal/core_types_tests.qnt`、`formal/f1_slot_movement.qnt`、`formal/f1_symmetry.qnt`、`formal/witnesses/f1_witnesses.qnt`、`scripts/f1-witness.mjs`、`scripts/run-quint-suite.mjs`、`tests/unit/f1-witness.test.ts`、`tests/unit/p08-boundary.test.ts`、`tests/unit/helpers/core-fixtures.ts`、`tests/unit/helpers/formal-source.ts`、`tests/unit/helpers/traffic-reach.ts`、v0.2 の Witness フィクスチャ12本（W-01a・W-01b・W-01c・W-02・W-03・W-08・W-08h・W-08s・W-09・W-11・W-D11・W-D13）。

`formal/tlc-f1.json` は `scripts/run-v3-quint-suite.mjs` も使うので残した。

## 3. 追加・刷新したテスト

TDD の順序: 各テストファイルを先に書き、旧実装（v0.2）のまま実行して Red を確認した（state-projection 26件、replay-runner 23件、f1-conformance はカバレッジと本数の2件）。その後に実装して Green にした。

- **tests/mbt/state-projection.test.ts（29件）**: projectInitialTest、initialMatchesModelTest、engineKeysTest、unknownEngineKeyTest、engineConsistencyTest、unitFieldDiffTest（部隊8項目それぞれ）、tileFieldDiffTest（タイル3項目それぞれ）、topFieldDiffTest（3件）、visitedSetTest、modelKeysTest、unknownModelVariableTest、missingModelVariableTest、unknownModelFieldTest、modelOwnerTest、summaryStepTest、summaryAttackTest、summaryEndTest、preSnapshotTest
- **tests/mbt/replay-runner.test.ts（30件）**: instanceMatchesFormalTest、instanceFromPrefixTest、defaultRegressionDirTest、inferMoveAndEndTest、inferAttackTest、inferFinishTest、inferAmbiguousTest、witnessReplayTest（8本）、witnessStepsTest、mbtReplayTest、mbtActionMismatchTest、mbtPickMismatchTest、mbtMissingPickTest、mbtPartialTest、forgedPreTest、summaryMismatchTest、stateMismatchTest、noSaveTest、saveWithoutMismatchTest、engineRejectionTest、engineExceptionTest、acceptAfterFinishTest、wrongBoardTest
- **tests/mbt/f1-conformance.test.ts（固定時85件、F1_FRESH=1 で136件）**: traceSetTest、mbtConformanceTest（50本。fresh 時はさらに50本）、coverageTest、witnessFixtureSetTest、witnessFixtureBytesTest、witnessConformanceTest（固定8本＋生成版8本）、mutationCountTest、coreEngineTest、mutationDetectedTest（13種）
- **tests/unit/core-t02c-property.test.ts（+1件）**: 反撃で消滅した部隊の V3-09 判定の回帰テスト（§5）

## 4. ミュータント（偽陰性の防止、13種）

すべて `src/core` を変えず、操作の結果か設定を1か所だけ壊す。各ミュータントについて、指定した Witness（時間切れだけは固定シードのトレース）で不一致になること、差分に該当する項目が現れること、回帰ITFと差分JSONが保存されることを確かめる。

| ID | 壊し方 | 検出元 | 差分に出る箇所 |
|---|---|---|---|
| captureOnMove | 移動した時点で到着マスを領有する | W-01 | state.tiles.1.owner |
| failedAttackReturnsHome | 1歩後の攻撃が不発なら出発元へ戻す | W-04 | state.units.A0.pos |
| revisitAllowed | 訪問済みマスを記録しない（往復を許す） | W-01 | state.units.A1.visitedThisTurn |
| secondUnitKeepsSlot | 2部隊目が行動しても行動枠を減らさない | W-03 | state.remainingSlots |
| failedAttackAddsTraffic | 撃破できなかった攻撃でも攻撃先の通行回数を +1 する | W-04 | state.tiles.5.traffic |
| killWithoutEntering | 撃破して相手のHPが0になっても進入しない | W-05 | state.units.B1.pos |
| enemyCapitalPassWins | 空の敵首都へ入った時点で勝利にする | W-06 | state.status |
| roadThreshold3 | 道路化の閾値を3にする | W-08 | hasRoad |
| attackPower1 | 攻撃力を1にする | W-04 | state.units.B1.hp |
| noCounterAttack | 撃破されなかった防衛側が反撃しない | W-04 | state.units.A0.hp |
| timeUpOneTurnLate | 時間切れを1ターン遅らせる（maxTurns+1。モデルは2T→3T、既定設定の10T→11Tに相当） | 固定シードのトレース | state.status |
| actionsAfterFinish | 決着後も手番終了を受け付ける | W-07 | 理由 GameFinished |
| stationedNotUpdated | 手番開始時に stationedAtTurnStart を更新しない | W-06 | stationedAtTurnStart |

## 5. 指示書との差と判断

1. **「空首都通過非陥落」のカバレッジ**: W-06 の完全な形（空の敵首都を1歩目で通過して別のマスへ抜け、手番終了しても決着しない）は、固定シードの50本に1本も現れなかった。シード1〜5でも各50本で0本だった。`f1_turn_movement` は MAX_TURNS=2・24ステップで、大半の状態が決着後の停止に使われるうえ、B の2部隊がどちらも首都を空ける必要があるため。シードとモデルは変更禁止なので、固定シードでは「空の敵首都へ1歩で進入しても、その時点で決着も領有の変化も起きない」（固定シードで1本）を必須にした。完全な形は固定 Witness W-06 の全ステップ照合と `checkTurnWitness` で確かめている。そのほかの主要事象（1歩止め領有31本、2歩通過非領有4本、同一手番2部隊15本、切替後2歩目6本、1歩後攻撃不発残留11本、撃破進入39本、首都陥落2本、道路化29本、時間切れ48本）は固定シードで起きている。
2. **トレースの重複**: `quint run --n-traces=50` は、固定シードで50本中1組の同じ状態列を出した（49本が相異なる）。本数50は守り、`traceSetTest` は「重複は1割未満」とした。
3. **V3-T02 のランダム性質テストの偽陽性**（`tests/unit/core-t02c-property.test.ts`）: 検証コマンドの実行中に一度だけ失敗した（fast-check の seed -490528384）。原因はエンジンではなくテスト補助 `tests/unit/helpers/core-play.ts` にあった。1歩後の攻撃が不発で、攻撃側が反撃を受けて消滅すると、`removedUnit` が（モデルの `removed` と同じく）`hasMovedThisTurn` を false にそろえる。補助はこれを「V3-09 撃破失敗で hasMoved が変わった」と誤って判定していた。反例を固定した回帰テストを先に追加して Red を確認し、生き残ったときだけ比べるように直した。修正後に5回連続で実行し、すべて成功した。`src/core` は変更していない。
4. **`scripts/quint-output.mjs` の `renderReport` の既定 generator**: 文字列 `node scripts/run-quint-suite.mjs` が既定値として残っている。`run-v3-quint-suite.mjs` は generator を明示して渡すので、出力には影響しない。`tests/unit/quint-output.test.ts` がこの既定値を検査しているので、今回は変えていない（次に触るときの整理候補）。
5. **範囲外の既存失敗**: `npx vitest run`（全体）では `tests/unit/web-*.test.ts`・`tests/unit/messages.test.ts` の32件が失敗する。変更前の HEAD（d17f91b）の別 worktree でも同じ32件が失敗することを確かめた。`src/web` が v0.2 の API のままで、V3-T04 で刷新する範囲のため。

## 6. 実行ログ（要約）

環境: Node.js v24.19.0、Quint 0.34.0。

```text
$ npx tsc --noEmit -p <一時設定: src/core, tests/mbt, tests/unit/core-*, tests/unit/helpers/{core-play,t02a-formal,t02b-state}.ts,
                       tests/unit/f1-turn-witness.test.ts, tests/unit/quint-output*, scripts/{f1-turn-witness,generate-f1-traces,quint-output}.mjs>
tsc exit 0（型エラー 0。一時設定は削除済み）

$ npm run quint:check
exit 0（runテスト 87件成功・0件失敗、simulate 3本とも No violation found）

$ npx vitest run tests/mbt tests/unit/core-*.test.ts tests/unit/f1-turn-witness.test.ts tests/unit/quint-output.test.ts
 Test Files  15 passed (15)
      Tests  401 passed (401)
  内訳: f1-conformance 85 / itf-parser 7 / itf-smoke 45 / replay-runner 30 / state-projection 29 /
        core-purity 9 / core-t02a-map-victory 10 / core-t02a-types-ruleset 12 / core-t02b-engine 19 /
        core-t02b-validation 15 / core-t02c-property 14 / core-t02c-rules 30 / core-t02c-ruleset-propagation 23 /
        f1-turn-witness 50 / quint-output 23

$ npm run mbt:fresh
artifacts/v3-traces: f1_turn_movement 50本（seed=20261127、max-steps=24）
artifacts/v3-fresh-traces: f1_turn_movement 50本（seed=1510053567、max-steps=24）
 Test Files  1 passed (1)
      Tests  136 passed (136)

$ ls -A tests/regressions/itf
.gitkeep
```
