# T04-fix2 完了報告：A01-reaudit1 残指摘（R1-01〜R1-03）の修正

- 実施日: 2026-11-26
- 担当: Claude Code（Opus 5.5）
- ブランチ: `main`（push はしていない）
- 結果: **R1-01〜R1-03 をすべて修正**。最終確認コマンドはすべて終了コード0、形式検証は 46/46 が期待どおり（Apalache と TLC は1件ずつ直列）。`src/` と `docs/handoffs/audits/` は変更していない

確認してほしい点:

1. **遷移性質は `next(...)` を引数に渡す形では書けなかった**（1節）。Quint 0.34.0 の effect 検査は、`next(x)` を pure 関数の引数やフィールド参照に渡すことを拒否する。遷移前の状態から次の記録と盤面の期待値（`historyExpectation`）を計算し、`next(movedThisTurn) == 期待値`・`next(units) == 期待値` の形で比べている。指示書の `next(movedThisTurn).filter(...)` と同じ内容を、等式1本で表した。
2. **遷移性質は TLC だけで検査した**。Apalache 0.62.4 の時相検査は「experimental support … might give incorrect results」と警告し、対話の確認（y/N）を求めるため、スイートに組み込まなかった。
3. 1回目のスイート実行で `f1-tlc-history-forged` が「エラー」と判定された。TLC は反例を出していたが、判定器 `classifyResult` が `Action property … is violated` を違反の証拠として読めなかった。テストを追加して修正し、スイートを最初から再実行した（2節）。

## 1. 修正と Red の確認

| ID | 修正 | 修正前の失敗（Red） |
|---|---|---|
| R1-01 | `applySlot` の現在枠の記録を、`settledMoves` ではなく、枠のコマンド（`plots`）・前後の位置・生存から作る（`enteredEntries`）。遷移性質 `propHistoryPreserved` を追加。枠の解決では「過去枠の記録はそのまま、解決前に解決枠以降の記録なし、解決枠の記録は実進入と一致、次の盤面は解決結果と一致」を要求する。ターン終了では空になり、予約・決着後では変わらない（予約前は空）。TLC で一列3T・2×4 2T・10T縮約（不変条件と同じ実行）と Witness の2設定を検査する。負例用に、枠2で枠1の偽の進入を足す `stepForgedHistory` を置いた | Quint: 遷移検査をスタブ（常に真）にした状態で `historyForgedPastEntryTest`・`historyTamperedTest`・`w02PastEntryForgedTest` の3件が失敗。TLC: `--step=stepForgedHistory --temporal=propHistoryPreserved` がスタブでは「違反なし」（1,050,486 distinct）。修正後は深さ7で `Action property … propHistoryPreserved is violated` |
| R1-02 | 独立チェッカー: `decodeScene` が部隊の全項目（`owner`・`pos`・`hp`）とタイルの全項目（`owner`・`traffic`・`hasRoad`）を読む。W-11 は、最初の決着状態の `GameOver`・`slot === 0`・`Finished`・空の予約を求め、後続の全状態で `turn`・`phase`・`slot`・`status`・`winner`・`units`・`tiles`・`acted`・`plots` を厳密に比べる。モデル: `Snapshot` に `phase`・`slot`・`plots` を追加し、`applySlot`・`EndTurn` の写し、`invP11_FinishedIsFrozen`（`slot == 0` も要求）、`not_W11_finishedFrozen`（`slot == 0`・`plots == EMPTY_PLOTS` も要求）を更新 | JS: 6件失敗（`decodeAllFieldsTest`、`finishedChangedTest` の道路・所有者、`finishedFixtureMutationTest` の道路・所有者、全項目化に伴う既存の読み取りテスト1件）。`slot=1` の改変は修正前から JS が拒否していた。Quint: `finishedSlotMutationTest`・`w11SlotMutationTest`・`w11PlotsMutationTest` の3件が失敗 |
| R1-03 | 4か所（`f1_symmetry.qnt`、ADR-M1-01、`run-quint-suite.mjs` の制約欄、`latest-verification.md`）の表記を統一した。12（`P08_MAX_TRAFFIC`）は `invP08_AnyBoard` の入力定義と `invP08_TrafficWithinRange` が用いる安全な許容上限で、到達最大値ではない、と明記。到達最大値の実測（一列3T: 5、2×4 2T: 4、10T縮約: 10）は分けて書いた | `trafficBoundWordingTest` が4件とも失敗（「最大12」「最大8」が残り、許容上限・到達最大値の記載がない） |
| 判定器 | `classifyResult` が TLC の `Action property … is violated` を違反の証拠として読む | `quint-output.test.ts` の「反例が示された違反を判定する」が失敗 |

### R1-01 の負例（A01-reaudit1 の反例）

一列 T1 の枠1で、A1（2）と B1（4）が3へ同着して双方押し戻される。枠2では A0 だけが 1→2→3 へ進入する。この枠2の記録に `{ slot: 1, unit: "A1", start: 3, dst: 2 }` を足した。

| 検査 | 結果 |
|---|---|
| `invMovedThisTurnIsActual`・`invP02_OneCommandPerUnitPerTurn`（単一状態） | 通る（run テスト、TLC の全探索 `f1-tlc-history-forged-invariants` とも違反なし） |
| `w02`（W-02 の生成述語） | 成立してしまう（`w02PastEntryForgedTest`） |
| `historyStepOk`（`propHistoryPreserved` の1ステップ） | 拒否（`historyForgedPastEntryTest`・`w02PastEntryForgedTest`） |
| TLC `propHistoryPreserved`（`stepForgedHistory`） | 違反（`f1-tlc-history-forged`、PlotTurn → 枠1 → 偽造した枠2 の4状態） |

実際の遷移では、W-02 が通るのは本物の記録だけになる。W-02 は Apalache が実際の `step` で生成し、その `step` が過去の記録を変えないことは TLC の全探索で確かめた。なお `w02` の述語そのものは前の枠の記録を読むので、記録の正しさはこの遷移性質に依存する。

## 2. スイートの追加・変更

| ID | 内容 | 結果 |
|---|---|---|
| `f1-tlc-line7`・`f1-tlc-2x4`・`f1-tlc-ten-turns` | 既存の不変条件に `--temporal=propHistoryPreserved` を追加（同じ実行で検査） | 成功。状態数は修正前と同じ（1,051,835 ／ 2,478,648 ／ 582,877 distinct） |
| `f1-tlc-history-witnesses`・`f1-tlc-history-witnesses-2x4` | Witness の設定（`f1_witnesses`・`f1_witnesses_2x4`）で遷移性質だけ | 成功（1,051,835 ／ 2,478,648 distinct） |
| `f1-tlc-history-forged-invariants` | `stepForgedHistory` で単一状態の検査2件 | 成功（＝単一状態の検査では見逃す） |
| `f1-tlc-history-forged` | `stepForgedHistory` で遷移性質 | 違反（期待どおり） |

`f1_witnesses_2x4` の `action chain` は `initWith` を含み、TLC へ変換できない（QNT409）。このため `run chain` に変えた。テストの中身は同じ。

## 3. 変更ファイル

| ファイル | 内容 |
|---|---|
| `formal/f1_slot_movement.qnt` | `enteredEntries`、`applySlot` の記録生成、`Snapshot` の拡張、`currentSnapshot`、`invP11` の強化、`movedIsActual`、`historyExpectation`・`historyStepOk`・`propHistoryPreserved`。負例専用の `applySlotWith`・`resolveSlotForging`・`stayFinishedUnchecked`・`stepForgedHistory`。run テストの追加。`P08_MAX_TRAFFIC` のコメント |
| `formal/witnesses/f1_witnesses.qnt` | `not_W11_finishedFrozen` の強化、run テストの追加、`chain` を `run` に変更 |
| `formal/f1_symmetry.qnt` | R1-03 の表記（コメントだけ） |
| `scripts/f1-witness.mjs` | 全項目の読み取りと W-11 の厳密比較 |
| `scripts/quint-output.mjs` | TLC の Action property 違反の判定 |
| `scripts/run-quint-suite.mjs` | 遷移性質の TLC 検査の組み込み、負例2件、制約欄（R1-03・遷移性質） |
| `docs/decisions/decision-log.md` | ADR-M1-01 の表記（R1-03） |
| `docs/handoffs/reports/latest-verification.md` | スイートによる自動生成 |
| `tests/mbt/fixtures/witnesses/*.itf.json` | 再生成した12本（`artifacts/witnesses` とバイト一致） |
| `tests/mbt/helpers/engine-mutations.ts`、`tests/mbt/replay-runner.test.ts`、`tests/mbt/state-projection.test.ts` | 新しい反例の部隊・座標に合わせた期待値の更新（検出の仕組みは変えていない） |
| `tests/unit/helpers/traffic-reach.ts`（新規） | 全合法予約の列挙による、単一マスの通行回数の到達最大値 |
| `tests/unit/f1-witness.test.ts`、`tests/unit/p08-boundary.test.ts`、`tests/unit/quint-output.test.ts` | テストの追加 |

## 4. 追加テスト

Vitest は 981 件から 994 件。Quint の run テストは、一列 61→69、Witness（一列）4→10。

| ファイル | 追加テスト |
|---|---|
| `formal/f1_slot_movement.qnt`（`f1_slot_movement`） | `historyTwoMovesStepTest`、`historyForgedPastEntryTest`、`historyTamperedTest`（10種）、`historyPreconditionTest`、`finishedStaysFrozenTest`、`finishedSlotMutationTest`、`finishedPlotsMutationTest`、`finishedPhaseMutationTest` |
| `formal/witnesses/f1_witnesses.qnt`（`f1_witnesses`） | `w02PastEntryActualTest`、`w02PastEntryForgedTest`、`w11FrozenTest`、`w11SlotMutationTest`、`w11PlotsMutationTest`、`w11PhaseMutationTest` |
| `tests/unit/f1-witness.test.ts` | `decodeAllFieldsTest`、`finishedChangedTest` の「tiles の道路」「units の所有者」、`finishedFixtureMutationTest`（`tiles[3].hasRoad` 反転・`units.B0.owner` を A・`slot` を 1。最後と途中の両方） |
| `tests/unit/p08-boundary.test.ts` | `trafficReachMaxTest`（一列3T・2×4 2T・10T縮約）、`trafficBoundWordingTest`（4か所） |
| `tests/unit/quint-output.test.ts` | 「反例が示された違反を判定する」に Action property の例を追加 |

`boundaryDocTest` からは「最大12」「最大8」の要求を外した。代わりに `trafficBoundWordingTest` で、これらの語がないことを確かめる。

### R1-03 の到達最大値

`measureTrafficReach` は、各ターンで合法な長さ1・2の経路と待機を2枠に割り当て、同じ部隊の重複予約を除いて、両勢力の全組を TS エンジンで解決する。ターン境界では、部隊の位置・HPと領有が同じ状態を1つにまとめ、マスごとの最大値を伝播する。通行回数と道路は合法性・戦闘・決着に影響しないので、この集約で正確な値が出る。

| 設定 | 到達最大値 | 列挙した遷移 | 許容上限 |
|---|---:|---:|---:|
| 一列3T | 5 | 179,856 | 12 |
| 2×4 2T | 4 | 942,491 | 12 |
| 10T縮約（A0・B0のみ） | 10 | 21,033 | 12 |

A01-reaudit1 の値と一致した。テスト時間は合計約11秒。

## 5. 実行ログ

| コマンド | 結果 |
|---|---|
| `npm run typecheck` | 終了コード0 |
| `npm run quint:check` | 終了コード0（run テスト: smoke 1／PoC 8／共通型9／一列69／2×4 10／10T縮約6／Witness 10＋4） |
| `node scripts/run-quint-suite.mjs` | 終了コード0。46/46 が期待どおり。Apalache と TLC は1件ずつ直列 |
| `npm test` | 終了コード0。31ファイル・994件。固定シード 20261125 の一列50本・2×4 20本を再生成し、全ステップ一致 |
| `npm run mbt:fresh` | 終了コード0。273件（新規シード 1491466687） |
| `npm run build` | 終了コード0（17モジュール） |

| TLC | 性質 | generated | distinct | 深さ | 残り |
|---|---|---:|---:|---:|---:|
| 一列 3T | 17不変条件＋遷移性質 | 1,421,660 | 1,051,835 | 14 | 0 |
| 2×4 2T | 16不変条件＋遷移性質 | 3,424,497 | 2,478,648 | 10 | 0 |
| 10T縮約 | 16不変条件＋遷移性質 | 762,306 | 582,877 | 42 | 0 |
| Witness 一列 | 遷移性質 | 1,421,660 | 1,051,835 | 14 | 0 |
| Witness 2×4 | 遷移性質 | 3,424,497 | 2,478,648 | 10 | 0 |
| 負例（単一状態の検査） | 2不変条件 | 1,420,311 | 1,050,486 | 14 | 0 |
| 負例（遷移性質） | 遷移性質 | 9,070 | 8,988 | 7 | 5,515（反例で打ち切り） |

### SHA-256（レポートの値とファイルの一致を確認）

| ファイル | SHA-256 |
|---|---|
| `formal/toolchain-smoke.qnt` | `6fd611d340ec4a382fe92cc61111a380765f24fd42513afc3e36b36c28d74c7b`（変更なし） |
| `formal/poc_minimal.qnt` | `10e027e01cf6eb43cc78b68b5387d355af7dee126cfaf6521e2db2b0f06a6f49`（変更なし） |
| `formal/core_types.qnt` | `20c334329fed64c0a6f4a360f8a9ade59ddbc877379a4f3af11031c99bbc8905`（変更なし） |
| `formal/f1_slot_movement.qnt` | `e8bccbe37d065e48380b36fa6e73058fc52e5df7015ad3cbc1c290d8b94b04ca` |
| `formal/f1_symmetry.qnt` | `0302b8855578afb9bd17f1dc480bd8215c9f0a7b2bfe1d4a396ff24229b4aaf7` |
| `formal/witnesses/f1_witnesses.qnt` | `a4702b76cea05013c9f854304bfb5e371d45c1b6a5510e44f542f7df7ce2ba5d` |

### 再生成した Witness 12本

12本とも独立チェッカー（全項目化した W-11 を含む）と全ステップ再生が一致した。フィクスチャは `artifacts/witnesses` とバイト一致。

| ID | 最終状態 |
|---|---|
| W-01a | T1枠2、A0 1→2→3 と B1 4→3 が同着。A0 が3へ進入（HP2）、B1 消滅 |
| W-01b | T1枠1、A1 2→3 と B0 5→4→3 が同着。双方 HP2 で出発元 |
| W-01c | T1枠2、A1 2→1 と B1 5→6→2。A1 消滅、B0 1で HP2、B1 は2へ進入 |
| W-02 | T1枠1で A1 2→3、枠2で A0 1→2。それぞれ予約先に HP4 で進入（枠1の B1 4→5 は味方のいる首都へ向かい失効） |
| W-03 | T1枠2、A1 2→3→4。3は中立のまま通行回数1、4は A 領。B1 消滅 |
| W-08 | T1枠1、A1 2→3→4 と B1 4→3→2 が対称にすれ違い |
| W-08s | T1枠1、A1 2→3 と B1 4→3 が対称に同着 |
| W-08h | T1枠1、A1 2→3→4 と B1 4→3→2 が対称にすれ違い |
| W-09 | T2枠1、A1 と B0（ともに HP2）が相打ち |
| W-11 | T2 に B の首都陥落勝利、決着後1ステップ |
| W-D11 | T2枠1、A1 が B0 を破るが、行き先に第三の部隊がいて2に残る |
| W-D13 | T1枠2、B1 5→6 が A0 に反撃され HP2、A1 2→1→5 が撃破して進入 |

## 6. 残る制約

- `propHistoryPreserved` は TLC で検査する範囲（一列3T・2×4 2T・10T縮約）でだけ保証される。Apalache の有界検査には含まない。
- `w02` の述語は、前の枠の記録を読む。記録の正しさは遷移性質に依存し、Witness の ITF そのものは独立チェッカーが連続状態の差で確かめる。
- 負例の `stepForgedHistory` は一列の A1 に固定した偽造で、偽造の網羅ではない。網羅の役は遷移性質の等式が担う（過去枠の追加・改変・削除は、いずれも `next(movedThisTurn)` の不一致になる）。

## 7. 作業の学び

- 作ったもの: A01-reaudit1 の残指摘3件の修正と、過去の記録を守る遷移性質。
- ペイン: 指示書どおりの `next(...).filter(...)` は Quint の effect 検査で書けず、言い換えが必要だった。新しい判定の形（Action property）が出力判定器に未対応で、約85分のスイートを1回やり直した。
- 試した改善: 遷移前に期待値を計算し、`next(変数) == 期待値` で比べる。負例の step で「単一状態の検査は通る／遷移性質は落ちる」の対を、スイートで自動に確かめる。
- 次回確認すること: 新しい種類の検査をスイートへ入れる前に、小さなモデルで出力の判定（pass／violation）まで通しておく。
