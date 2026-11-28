# M3-T04 完了報告：Web UI の M3 拡張（補給・経済・VP・7×7ヘクス・用語集）

- 実施日: 2026-11-28
- 担当: Claude Code（Sonnet 5.5）
- ブランチ: `main`（push はしていない）
- 結果: **完了**。`npm run typecheck && npm run quint:check && npm test && npm run mbt:fresh && npm run build` はすべて終了コード0（vitest 37ファイル・1011件、mbt:fresh 163件）。テスト後の `tests/regressions/itf/` は `.gitkeep` だけ。
- `src/core/` は変更していない（読むだけ）。

## 1. 変えたもの

| ファイル | 内容 |
|---|---|
| `src/web/board.ts` | 7×7 を含む4盤面を `viewBox`＋`preserveAspectRatio` の可変 SVG で描画（幅・高さは持たせない）。セル間隔を110→120にして行を増やした。接続は `接続`＋太い実線枠、飛び地は `◇飛地`＋細枠と内側の破線、収穫済みは `★済`、未収穫は `未収`、海の道路は `航路`、手番末の回復予定は `回復+N`。いずれも `aria-label` と `data-*` にも出す。状態パネル `renderEconomyHudHtml` と凡例を追加 |
| `src/web/controller.ts` | `SELECTABLE_BOARDS` に `grid7x7_hex` を追加。`buildEconomyHud`（所持資金・接続数/飛び地数・経済勝利進捗・撃破数・VP 内訳。`countConnectedAndEnclave` と `computeVpBreakdown` を呼ぶだけで、決着後は `game.vpBreakdown` の確定値） |
| `src/web/messages.ts` | 先着ボーナス・安定生産・自動回復の文言、`GameEnded` に接続領土・所持資金・VP 内訳・決め手（VP合計 → 接続領土数 → 所持資金、完全同点）を追加。「国庫」は画面上「所持資金」に統一。`assertNever` は維持 |
| `src/web/main.ts`, `index.html` | 状態パネルの配線とスタイル |
| `docs/glossary.md` | M3 用語・イベント・勝敗理由・画面記号を追記。M2 の「未実装」節を「M4 以降」に差し替え。`TimeUp` は廃止と明記 |

## 2. 追加・更新したテスト

- `tests/unit/messages.test.ts`: firstArrivalTest, stableProductionTest, autoHealTest, vpBreakdownTest, economyProgressTest, vpVictoryTest, tieBreakTest, vpDrawTest, economicVictoryTest, capitalFallTest, glossaryM3TermsTest, glossaryEventsTest, glossaryBoundaryTest（gameEndedTest は「所持資金」に更新）
- `tests/unit/web-board.test.ts`: grid7x7Test, grid7x7SymbolsTest, responsiveViewBoxTest（4盤面）, connectedTest, enclaveTest, neutralNoSupplyTest, harvestedTest, seaRoadTest, healPlanTest, legendM3Test, hudHtmlTest, hudFinalTest, hudEscapeTest
- `tests/unit/web-keyboard.test.ts`: sevenSizeTest, sevenNeighborsTest, sevenUpDownTest, sevenCornersTest, sevenWasdQezcTest
- `tests/unit/web-controller.test.ts`: hudInitialTest, hudMatchesCoreTest, hudEnclaveTest, hudAchievedTest, hudFinalTest, sevenCreateTest, sevenKeysTest, sevenMoveTest, sevenFinishedLockTest（selectableBoardsTest は4盤面に更新）
- `tests/unit/web-focus.test.ts`: sevenEscapeBlurTest, sevenEscapeAfterFinishTest
- `tests/unit/web-boundary.test.ts`: m3WebUsesCoreTest, m3NoCoreMutationTest, m3NoM4UiTest, itfRegressionsEmptyTest。範囲外の禁止リストは M4 以降（長距離・クリティカル・地形バフ・施設建設・徴兵・技術ツリー・霧・AI・音）に更新

## 3. 判断・注意

- 海進入（`seaPassable`）の画面上の切替は任意のため入れていない。道路化した海マスは `航路` として表示でき、テストは状態を直接作って確認した。
- 実ブラウザでの目視確認はしていない（SVG 文字列と DOM なしのテストと build まで）。7×7 のタイル内の文字の重なりは、実機で一度見てほしい。
- 作業ツリーに私が作っていない未追跡ファイル `docs/handoffs/audits/M3-A01-audit-brief.md` があった。コミットには含めていない。
