# M4a-T04 完了報告：M4a Web UI 拡張・海進入トグル・用語集・単体テスト

- 実施日: 2026-11-29
- 担当: Claude Code（Sonnet 5.5）
- ブランチ: `main`（push はしていない）
- 結果: **完了**。`npm run typecheck`・`npm test`（pretest の形式モデル実行を含む）・`npm run build` はすべて成功（46ファイル・1468テスト）。
  `formal/` と `src/core/` は変更なし（`git diff` が空）。`tests/regressions/itf/` は `.gitkeep` のみ。

## 1. 作ったもの・変えたもの

| ファイル | 内容 |
|---|---|
| `src/web/controller.ts` | `AppState` に `seaPassable`・`recruiting`。`configForState`、`toggleSeaPassable`、`buildFacilityForSelection`、`triggerRecruit` を追加。`createAppState(boardId, seaPassable)`、`selectBoard`、`restartGame` は海設定を引き継ぐ。`firstUnitTile` は `sortedUnitIds` ベースで、動的ユニットにも対応。`availableActions` に `canBuild`・`canRecruit`・`recruitCandidates`・`recruitMisfireReady`。`EconomyHud` に `activePlayer`、`EconomyHudRow` に科学・施設数・遺跡探索数・行動枠・シードを追加 |
| `src/web/board.ts` | 7地形の記号表示、施設バッジ、徴兵候補の「募」、新部隊の「新・行動済」、予測先制ダメージ `攻(n)`（`predictFirstStrikeDamage`）、`data-*`・`aria-label` の拡張、凡例、HUD の拡張、末尾に乱数シード |
| `src/web/messages.ts` | `formatVpBreakdown`（施設・科学・遺跡は非ゼロのときだけ追記）、`formatVpBreakdownFull`（7項目）、`formatBuildButtonLabel`、`formatRecruitButtonLabel`、会心・丘・森・防衛施設の追記、科学増分の追記、`SeaModeChanged`、建設・徴兵のヒント4種、状況要約に `行動枠 残り/上限` と科学 |
| `src/web/main.ts`・`index.html` | 海進入チェックボックス、建設3ボタン、徴兵ボタンを配線。ボタンの文言は設定の費用と候補数から作り、活性は `availableActions` で決める。既存の要素 ID 19個はすべて保持。拒否理由の表記を14種から20種へ訂正 |
| `docs/glossary.md` | M4a 完全版（7地形・施設3種・徴兵と不発・行動枠拡張・科学・会心・決定論シード・拡張 VP・海トグル・動的ユニット・画面記号）。「M4 以降（未実装）」を「M4b 以降（未実装）」へ更新し、実装済みの項目を外した |

## 2. 設計上の判断

- 徴兵の選択待ち（`recruiting`）は、候補が2マス以上のときだけ入る。0または1マスは即実行（0マスは不発）。選択待ちでもう一度押すと先頭候補（首都優先）へ配置する。Esc・選択解除・手番終了・無制限モード切替・盤面切替で解除する。
- 建設の対象部隊は、選択中の部隊。無制限モードに限り、未選択ならカーソル上の部隊、それもなければ手番の先頭の生存部隊を使う。建設の可否判定はエンジンの `buildFacility` に任せ、画面は結果を取り込むだけ。
- 予測先制ダメージは、表示用に式（攻撃力＋丘−森−防衛施設、最低1）を `board.ts` に持つ。会心は含めない。エンジンの先制ダメージと一致することを、丘・森・防衛施設の組み合わせでテストした。式がエンジンと食い違えば、そのテストが落ちる。
- 施設・科学・遺跡の VP 内訳は、非ゼロのときだけ短い表記に追記する。M3 互換の既存テスト（`VP合計29（接続16・飛地2・資金7・撃破4）`）を壊さないため。状態パネルの「VP内訳」は7項目すべてを常に出す。
- `RuleConfig` の変更は `createRuleConfig({ seaPassable: true })` だけ。M4a の既定値は保つ。
- 7×7 の視認性は、1マスの行ごとの配置を固定して確保した。施設バッジは左、領有予定・回復予定は右（片方だけなら中央）、「募」は上段中央。

## 3. 追加したテスト

### `tests/unit/web-controller.test.ts`（27件）

`configForStateTest`・`defaultsTest`・`toggleTest`・`carryOverTest`・`seaRouteTest`（海進入 ON/OFF で海マスへの移動可否が変わる）・`buildNeedUnitTest`・`buildTest`（3種）・`buildRejectTest`・`uncheckedBuildTest`・`uncheckedFallbackTest`・`uncheckedRejectionsTest`・`buildLockedTest`・`singleCandidateTest`・`misfireTest`・`poorRecruitTest`・`multiCandidateTest`・`secondPressTest`・`notCandidateTest`・`escCancelsTest`・`enterRecruitsTest`・`recruitedUnitCannotActTest`・`firstUnitTileDynamicTest`・`recruitedSelectableTest`・`canBuildTest`・`canBuildUncheckedTest`・`canRecruitTest`・`hudM4aTest`

### `tests/unit/web-board.test.ts`（16件）

`terrainSymbolsTest`・`ruinsTest`・`dataAttrsTest`・`facilityBadgeTest`・`recruitCandidateTest`・`newUnitTest`・`dynamicUnitsTest`・`predictMatchesEngineTest`・`predictForestTest`・`predictHillTest`・`critInSelectionTest`・`legendM4aTest`・`hudM4aTest`・`hudValuesTest`・`noOverlapNoOverflowTest`（全部入りのマスで文字が重ならず六角形から出ない）・`allTilesFitTest`（7×7 の海進入 ON/OFF の全49マス）

### `tests/unit/messages.test.ts`（11件）

`vpExtrasTest`・`vpBreakdownFullTest`・`statusSlotsAndScienceTest`・`meleeM4aTest`・`scienceIncomeTest`・`seaModeMessageTest`・`buildRecruitHintTest`・`buttonLabelsTest`・`allRejectionReasonsTest`（全20種が異なる日本語）・`allEvents16Test`（全16種）・`m4aGlossaryTest`（用語・全拒否理由・全イベントが用語集にある）

### `tests/unit/web-boundary.test.ts`（7件。範囲の整理を含む）

`m4bNoUiTest`（旧 `m3NoM4UiTest` の置き換え）・`m4aWebUsesCoreTest`・`m4aNoCoreMutationTest`・`m4aIndexControlsTest`（既存 ID 19個の保持と ID の重複なし）・`m4aMainWiringTest`・`m4aButtonLabelsTest`。`outOfScopeTest` は M4b 以降（研究・技術ツリー・長距離攻撃・霧・AI・音）だけを禁止するよう整理し、M4a で入った施設・徴兵・会心の禁止を外した。

### 既存テストの変更

- `web-controller.test.ts` の `availableActions` の比較3箇所を `toEqual` から `toMatchObject` に変えた。戻り値にフィールドが増えたため。
- `web-boundary.test.ts` の `M4A_KIND_NAMES` による許可リストを廃止した。

## 4. 検証

| コマンド | 結果 |
|---|---|
| `npm run typecheck` | 成功 |
| `npm test`（pretest を含む） | 46ファイル・1468テスト成功（着手前は1409） |
| `npm run build` | 成功 |
| `git diff -- formal src/core` | 空 |
| `ls -A tests/regressions/itf` | `.gitkeep` のみ |

## 5. Red 先行について（正直な記録）

- `web-controller` と `web-board` は、テストを先に書いて失敗（Red）を確認してから実装した（27件・13件の失敗を確認）。
- `messages` は、テストと実装を同じ工程で書いてから初めて実行した。実行時に落ちていたのは用語集のテストだけで、Red 先行は厳密には守れていない。
- `web-boundary` の M4a 追加分は、実装の前に Red（4件失敗）を確認した。

## 6. 次回確認すること（未検証）

- ブラウザでの実機確認はしていない。7×7 の視認性は、文字幅の見積もり（全角を1em、半角を0.62em）を使った単体テストで確かめただけ。縮尺した実表示での読みやすさは目視が必要。
- 実際の Tab → Enter / Space / Esc の DOM 操作はブラウザでは試していない。`applyBoardKey` 経由の状態遷移（選択待ちの徴兵を含む）は単体テストで確認した。
- 建設ボタンを押すと、ボタンが無効になってフォーカスが外れる場合がある。キーボード利用時の使い勝手は次回見る。
