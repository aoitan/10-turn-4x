# V3-T04-fix2 完了報告

- 対象: `docs/handoffs/tasks/V3-T04-fix2.md`（V3-A01-reaudit1 の残件 R1-M01 / R1-m01 / R1-m02）
- Part A: コミット `b4443c4`（Opus 5.5）／Part B: 本コミット（Sonnet 5.5）
- 結果: 指摘3件（Major 1、Minor 2）すべて修正済み。5コマンドはすべて exit 0。

## 修正一覧

| # | 指摘 | 担当 | 修正箇所 | 追加・更新したテスト |
|---|---|---|---|---|
| 1 | V3-A01-R1-M01（Major）: 生 ITF の厳格デコードと初期状態の検証が足りない | A | `scripts/f1-turn-witness.mjs`。汎用デコードを型ごとの厳格デコーダに置換。map の重複キーを `Object.fromEntries` の上書き前に拒否（units・tiles）。部隊キーは ITF 文字列、タイルキーは ITF 整数のみ。整数は余分なキーのない `#bigint` の10進文字列で安全な整数の範囲に限る。集合は余分なキーのない `#set` の配列で、要素の型が合い重複がないものに限る。phase・status・winner は許可タグのみ、タイル領有の Option は None（空の組）と Some（A / B）のみ。`checkTurnWitness` は状態0を `formal/f1_turn_movement.qnt` の init と全観測項目で照合する（部分列の `classifyTransitions` は照合しない）。初期状態から始まらない負例2件（W-01 到着マス自領、W-04 撃破進入）は初期状態からの状態列に組み直した | `tests/unit/f1-turn-witness.test.ts`: duplicateUnitKeyTest、duplicateUnitKeySameRowTest、duplicateTileKeyTest、tileStringKeyTest、unitNonStringKeyTest、unitIntKeyTest、unknownOptionTagTest、optionExtraKeyTest、unknownVariantTagTest、malformedIntTest、unsafeIntTest、malformedSetTest、setExtraKeyTest、setDuplicateElementTest、setElementTypeTest、空の組の両表現の受理、wrongInitialSlotsTest、wrongInitialHpTest、wrongInitialOwnerTest、wrongInitialTrafficTest、wrongInitialTurnTest、部分列は初期状態を要求しないテスト、正規 Witness（固定8・別経路2・生成8）の受理 |
| 2 | V3-A01-R1-m01（Minor）: P-11 単独の負例がない | A | `formal/f1_turn_movement.qnt`。`stayFinishedCorruptStationedWith`（決着後に生存部隊の `stationedAtTurnStart` だけを変える）を追加。MP を解凍する負例 `stayFinishedThawing` は P-02 と P-11 の両方を破ることをコメント・run テスト・検証レポートに明記 | `corruptStationedAfterFinishIsRejectedTest`（P-11 だけが破れ残る11個が成立）、`thawAfterFinishIsRejectedTest`（更新: P-02 と P-11 が破れ残る10個が成立） |
| 3 | V3-A01-R1-m02（Minor）: リスナー登録先の文言が実装と食い違う | B | `docs/spec/game-design-v0.3-draft.md` L21 の「`window` で継続して効き」を「`document` で継続して効き」に変更。`tests/unit/web-focus.test.ts` 冒頭コメントの「window のキー操作」を「document のキー操作」に変更。実装は `src/web/main.ts` の `document.addEventListener("keydown", handleKeyDown)`。`docs/glossary.md`・`src/web` に `window` の記述は残っていない（`grep` で確認） | （文書とコメントのみ） |

Part A で .qnt を変更したため、W-01・W-02・W-04 の経路が変わった。生成した W-01〜W-08 を `tests/mbt/fixtures/witnesses` に同期し、経路依存の期待値（`tests/mbt/replay-runner.test.ts`、`state-projection.test.ts`、`helpers/engine-mutations.ts`、`f1-conformance.test.ts`）を合わせた。別経路の W-01 は新しい固定版と同じ操作列になったため、以前の固定版に置き換えた。

## SHA-256 の一致状況

`docs/handoffs/reports/v3-verification.md`（35/35 PASS）の記載値と、現在の `formal/` の6ファイルを `shasum -a 256` で実測した値は6件すべて一致した。Part B では `.qnt` を変更していない。

| ファイル | SHA-256 | 一致 |
|---|---|---|
| formal/toolchain-smoke.qnt | 6fd611d340ec4a382fe92cc61111a380765f24fd42513afc3e36b36c28d74c7b | ○ |
| formal/poc_minimal.qnt | 10e027e01cf6eb43cc78b68b5387d355af7dee126cfaf6521e2db2b0f06a6f49 | ○ |
| formal/f1_turn_types.qnt | 2cd0167ff924354cebe52a555df65d3b94ac23976fe0e06e50949b00c4fca14c | ○ |
| formal/f1_turn_types_tests.qnt | cdd3c51b77de52a2bd6f6af501f0c1da2e6b6e2056fd3c5b75d73e585975277c | ○ |
| formal/f1_turn_movement.qnt | 3a99a517aa86bc6cda7dfe5e0aa526d8432212b64156976658710b7f4804d132 | ○ |
| formal/witnesses/f1_turn_witnesses.qnt | ebff27e665979623c380b3229c5bf688a841804b4f59c8750edd824e17a5264c | ○ |

Part B では形式検証スイート（`node scripts/run-v3-quint-suite.mjs`）は再実行していない。35/35 PASS は Part A の実測値を引き継いでいる。

## コマンド結果（Part B 反映後）

| コマンド | 終了コード | 補足 |
|---|---|---|
| `npm run typecheck` | 0 | |
| `npm run quint:check` | 0 | |
| `npm test` | 0 | 24 ファイル・605 テスト成功 |
| `npm run mbt:fresh` | 0 | 142 テスト成功 |
| `npm run build` | 0 | |

## 限界

- `tests/unit/web-focus.test.ts` はフェイク DOM での確認であり、実ブラウザーのフォーカス挙動は単体テストの対象外。
- `V3-T04-fix1-report.md` の「限界」節に旧文言（仕様草案では `window` と記した）が履歴として残る。過去の報告のため書き換えていない。
