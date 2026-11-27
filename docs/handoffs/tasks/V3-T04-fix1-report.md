# V3-T04-fix1 完了報告

- 対象: `docs/handoffs/tasks/V3-T04-fix1.md`（V3-A01 の Sol Pass 1 と Luna Pass 2 の指摘修正）
- Part A: コミット `e5491cd`（Opus 5.5）／Part B: 本コミット（Sonnet 5.5）
- 結果: 指摘7件（Sol Major 3、Sol Minor 2、Luna Minor 2）すべて修正済み。5コマンドはすべて exit 0。

## 修正一覧

| # | 指摘 | 担当 | 修正箇所 | 追加・更新したテスト |
|---|---|---|---|---|
| 1 | Sol Major 1: Witness チェッカーの状態デコード・遷移検証が緩い | A | `scripts/f1-turn-witness.mjs`。部隊8項目・タイル3項目とキー集合を欠けなく読み、1状態の整合（枠・MP・訪問履歴・撃破部隊の盤外化・海・道路）を検査。各遷移を「規則どおりに作れる次の状態」との完全一致で分類（枠の消費、MP の消費とリセット、再訪禁止、手番の交替、ターン進行） | `tests/unit/f1-turn-witness.test.ts`: 監査の偽造8種（remainingSlotsExhaustedTest, remainingSlotsNotConsumedTest, mpZeroAttackTest, revisitTest, thirdStepTest, turnJumpTest, deadUnitOnBoardTest, tileKeyRemovedTest）、追加観点（activePlayerNotSwitchedTest, activePlayerChangedInTurnTest, tileKeyAddedTest, unitFieldMissingTest（5項目）, unitKeyRemovedTest, mpNotDecrementedTest, visitedNotUpdatedTest, mpNotResetTest, stutterInTurnTest、偽造前の状態列を受理する対照） |
| 2 | Sol Major 2: 決着後の凍結チェックが部隊の一部項目しか見ない | A | 決着後ステップで部隊8項目を含む観測項目の完全一致を強制 | frozenMpTest, frozenActedTest, frozenMovedTest, frozenVisitedTest, frozenStationedTest, frozenStayClassifyTest |
| 3 | Sol Major 3: Witness フィクスチャをバイト一致で照合し、別の合法な反例で `npm test` が壊れる | A | `tests/mbt/f1-conformance.test.ts` の `witnessFixtureBytesTest` を削除し、`witnessSetAcceptanceTest`（8本の揃い・事象の成立・TS コアとの全ステップ一致）に置換。`tests/mbt/witness-set.ts` を追加。経路の違う合法な W-01・W-07 を `tests/mbt/fixtures/witness-alternates/` に置いた | witnessSetAcceptanceTest, witnessAlternativePathTest, witnessMissingTest, witnessExtraTest, witnessEventMissingTest, witnessFrozenBrokenTest, witnessReplayMismatchTest |
| 4 | Sol Minor 1: 負例アクションが他の性質まで変える | A | `formal/f1_turn_movement.qnt`。`stepMoveRevisiting` は再訪ガードだけを外し訪問記録の更新は保つ。決着後の MP 解凍は通行回数に触れず、生存部隊1体の MP だけを戻す | revisitIsRejectedTest（初回は P-06 を満たし、再訪で違反）、thawAfterFinishIsRejectedTest（P-11 だけが違反） |
| 5 | Sol Minor 2: W-02 が到着マスの領有変化を見ない | A | `formal/witnesses/f1_turn_witnesses.qnt` と `scripts/f1-turn-witness.mjs`。2歩目の到着マスが移動前に自領でなく、手番終了で自領になったことを要求 | w02Test、w02OwnArrivalNegativeTest、w07ThawNegativeTest（更新）、`f1-turn-witness.test.ts` の W-02 正例変更と、もともと自領のマスに着地した負例 |
| 6 | Luna Minor 1: `stationedAtTurnStart` の説明が往復禁止に結びついている | B | `docs/glossary.md`。`stationedAtTurnStart`（`V3-08` / `D-07`、M3 の地形バフ用スナップショット、手番中は不変、往復禁止には使わない）と `visitedThisTurn`（`V3-Q3` / `#6`、手番開始時に現在地のみ、1歩ごとに到着マスを追加、往復・再訪の禁止判定）を別の行に分けた。末尾の「M2-v0.3 では未実装」の注記も両方に揃えた | （文書のみ） |
| 7 | Luna Minor 2: Esc 後も DOM フォーカスが盤面に残る | B | 新規 `src/web/focus.ts`（`isBoardFocus`, `handleBoardKeyFocus`）。`src/web/main.ts` の `handleKeyDown` は再描画後の自動復元をやめ、フォーカスの扱いを `handleBoardKeyFocus` に一本化。Esc は盤面のマスにあるフォーカスを `blur()` で手放し（盤面外の要素のフォーカスは奪わない）、カーソル位置は保つ。それ以外の処理済みキーはカーソルのマスへフォーカスを移す。`docs/spec/game-design-v0.3-draft.md` の Esc の記述2箇所と `docs/glossary.md` のキー操作表を実装と一致させた | `tests/unit/web-focus.test.ts` 6件（下記） |

### 項目7の追加テスト（`tests/unit/web-focus.test.ts`）

実行環境は node で jsdom を使わないため、`document.activeElement` を模したフェイク（`closest` と `blur` だけを持つ）で、`main.ts` と同じ手順（`applyBoardKey` → `handleBoardKeyFocus`）を確かめた。

- escapeBlurTest: Esc で選択を解除し、盤面タイルのフォーカスを手放す（blur 1回、カーソルへのフォーカス移動なし）
- escapeKeepsCursorTest: Esc はカーソル位置を保つ
- escapeOtherElementTest: 盤面外の要素のフォーカスは奪わない
- escapeNullActiveTest: フォーカスがなくても例外にならない
- afterEscapeMoveTest: 解放後も矢印・WASD・QEZC の12キーでカーソルが動き、盤面へフォーカスが戻る
- afterEscapeReselectTest: 解放後も Enter / Space で再選択できる

あわせて `tests/unit/web-boundary.test.ts` の `webFilesExistTest` の想定ファイルに `focus.ts` を加えた（5ファイル → 6ファイル）。

### 限界

- フェイク DOM での確認であり、実ブラウザーでのフォーカス挙動とスクリーンリーダーは未確認。`main.ts` の `document.activeElement` の取得と `blur()` 呼び出しの配線そのものは単体テストの対象外。
- Esc 後の矢印キーは `document` の keydown で受けるため、フォーカスがなくても動く。仕様草案では `window` と記したが、実装は `document` リスナー（`window` へバブリングする）である。

## SHA-256 の一致状況

`docs/handoffs/reports/v3-verification.md`（35/35 PASS）の記載値と、現在の `formal/*.qnt` を `shasum -a 256` で実測した値は6件すべて一致した。Part B では `.qnt` を変更しておらず、`git diff e5491cd -- formal docs/handoffs/reports/v3-verification.md` も差分なし。

| ファイル | SHA-256 | 一致 |
|---|---|---|
| formal/toolchain-smoke.qnt | 6fd611d340ec4a382fe92cc61111a380765f24fd42513afc3e36b36c28d74c7b | ○ |
| formal/poc_minimal.qnt | 10e027e01cf6eb43cc78b68b5387d355af7dee126cfaf6521e2db2b0f06a6f49 | ○ |
| formal/f1_turn_types.qnt | 2cd0167ff924354cebe52a555df65d3b94ac23976fe0e06e50949b00c4fca14c | ○ |
| formal/f1_turn_types_tests.qnt | cdd3c51b77de52a2bd6f6af501f0c1da2e6b6e2056fd3c5b75d73e585975277c | ○ |
| formal/f1_turn_movement.qnt | 8c4ce34d211df36ffadec20a08901009d417fb771020338a33b3582b4be07ebe | ○ |
| formal/witnesses/f1_turn_witnesses.qnt | ebff27e665979623c380b3229c5bf688a841804b4f59c8750edd824e17a5264c | ○ |

Part B では形式検証スイート（`node scripts/run-v3-quint-suite.mjs`）は再実行していない。35/35 PASS は Part A の実測値を引き継いでいる。

## コマンド結果（Part B 反映後）

| コマンド | 終了コード | 補足 |
|---|---|---|
| `npm run typecheck` | 0 | |
| `npm run quint:check` | 0 | |
| `npm test` | 0 | 24 ファイル・558 テスト成功（Part A コミット時の記録は 549 件。今回の追加は `web-focus` 6 件） |
| `npm run mbt:fresh` | 0 | 142 テスト成功 |
| `npm run build` | 0 | |

途中経過: `focus.ts` を追加した直後の `npm test` は `web-boundary.test.ts` の `webFilesExistTest` が失敗した（ファイル一覧の期待値が古かったため）。期待値を更新して解消した。

## スコープ

`v0.2-m2-approved` と `docs/spec/game-design-v0.2.md` には触れていない。経済・施設・補給・募集・VP・霧・AI・BGM/SE は追加していない。
