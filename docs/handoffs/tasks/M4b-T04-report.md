# M4b-T04 完了報告：Web UI（技術パネル・追加研究・長距離「射」・HUD・文言・用語集）

- 実施日: 2026-11-30
- ブランチ: main（push はしていない）
- 結果: 完了。typecheck、npm test（58ファイル・1914テスト）、build はすべて終了コード0。
- formal/ 配下は変更なし、src/core/ も変更なし。tests/regressions/itf/ は .gitkeep のみ。

## 1. TDD の記録

1. テストを先に追加し、実装前に実行して 4 ファイルで 32 件が失敗することを確認した（Red）。
2. messages・controller・board・focus・index.html・main.ts・用語集を実装し、追加テストが通ることを確認した（Green）。
3. 旧境界（M4b 以降は src/web に入れない）や 7 項目前提の既存テスト 4 件が失敗したため、M4b の範囲に合わせて更新した（下記）。

## 2. 変更内容

- src/web/controller.ts: unlockTechForActivePlayer、triggerAdditionalResearch を追加。マスの操作で、隣接する敵は近接、距離2の敵は長距離攻撃にした。無制限モードでは隣接しない敵を長距離として試し、戦闘未解禁・移動後・射程外の拒否文言を確認できる。availableActions に techs（解禁可否・費用・前提・世界初ターン・伝播ターンと残り）と canAdditionalResearch を追加。HUD 行に unlockedTechs を追加。describeTileDetail は海上の部隊の行と、選択部隊からの長距離攻撃の行を出す。
- src/web/board.ts: BoardView に rangedTargets を追加。予測長距離ダメージ predictRangedDamage を追加。標的マスに紫の二重破線枠と「射(n)」を描く。防衛施設のある標的は data-ranged-counter と読み上げ文に反撃ありを入れた。SVG の文字は増やしていない。HUD に解禁技術と8項目の VP 内訳、凡例に技術・追加研究・射(n)・長距離反撃・航路・科学勝利、選択説明に射撃先と戦闘技術の案内を追加。
- src/web/messages.ts: 技術名、RangedCombatResolved・TechUnlocked・TechSpread・AdditionalResearchCompleted の事実ベースの文言、撃破原因4種、VP 内訳の技術項目、技術・追加研究ボタンの文言。
- src/web/focus.ts、main.ts、index.html: 技術4ボタンと追加研究ボタン、技術状況の一覧、フォーカス復帰先（他の技術、追加研究、手番終了、盤面、やり直しの順）。見出しと無制限モードの説明を M4b・28種に更新。
- docs/glossary.md: M4b 節（技術4種、伝播、追加研究、科学勝利、技術VP、長距離攻撃と反撃、射(n)、イベント4種、画面記号）を追加。拒否理由28種、イベント20種、VP 8項目に更新。旧「M4b 以降（未実装）」節は削除。
- P2-UI-LAYOUT（手番終了・徴兵ボタンの距離、スクロール戻り、不発ボタンの表現）には触れていない。

## 3. 追加・更新したテスト名

追加（tests/unit/web-m4b-controller.test.ts）:
webUnlockTechTest、webUnlockTechRejectionTest、webTechDisabledTest、webMedievalScienceVictoryTest、webAdditionalResearchTest、webAdditionalResearchRejectionTest、webTechSummaryTest、webSpreadTurnTest、webCanAdditionalResearchTest、webRangedClickTest、webRangedKeyTest、webRangedMatchesEngineTest、webRangedNotReachableTest、webRangedUncheckedRejectionTest、webMeleeStillWorksTest、webHudTechsTest、webTileDetailSeaUnitTest、webTileDetailRangedTest

追加（tests/unit/web-m4b-board.test.ts）:
boardRangedTargetsTest、boardRangedMarkerTest、boardRangedPredictTest、boardRangedSeaTargetTest、boardNoOverlapTest、boardSeaRouteUnitTest、hudTechsTest、legendM4bTest、selectionRangedTest

追加（tests/unit/web-m4b-messages.test.ts）:
techNameTest、rangedEventTest、techEventsTest、defeatCausesTest、scienceVictoryTest、vpTechTest、glossaryM4bTermsTest、glossaryAllReasonsEventsTest、glossaryNoStaleM4bTest

追加（tests/unit/web-focus.test.ts）:
techFocusFallbackTest、additionalResearchFocusFallbackTest、techFocusNeverBodyTest、existingFocusOrderKeptTest

追加（tests/unit/web-boundary.test.ts）:
m4bIndexTechPanelTest、m4bMainWiringTest、m4bWebUsesCoreTest、m4bNoCoreMutationTest

更新:
- web-boundary.test.ts の outOfScopeTest（霧・AI・音だけを禁止）と m4bNoUiTest（技術パネルを許可）
- messages.test.ts の vpBreakdownFullTest（8項目）と m4aGlossaryTest（M4b を確認）

なお、仕様に挙がっていた既存の M4a 互換 3 テストは変更していない。テストの置き場所は、既存ファイルが大きいため、新規は web-m4b-*.test.ts に分けた。

## 4. 実ブラウザ検証（Chrome headless、CDP）

Playwright は未導入のため、Google Chrome を headless で起動し、Vite の開発サーバーに CDP で接続して測定した。測定用の一時ページ（盤面の9場面）はリポジトリに残していない。

- 場面: 初期状態、丘から森の標的、標的とカーソル、海上の標的、防衛施設のある標的、航路化した海マス上の部隊、山越しの混在など。
- 検査: 全タイルで SVG の text の getBBox が六角形の外にはみ出さないこと、同じタイル内の text 同士が重ならないこと。
- 結果（1440x1000、1280x720、390x844 の3つとも）: 441タイル・1289文字で重なり0・はみ出し0。本体画面のコンソールエラー0。技術ボタン5個と技術状況の一覧が描画され、390幅でも横スクロールは出なかった。ボタン操作で拒否文言がログに出ることも確認した。
- 制約: 本体画面の盤面検査は既定の 4x5 盤。海上・長距離の場面は測定用ページの 7x7 で確認した。

## 5. 検証コマンド

- npm run typecheck: 終了コード0
- npm test: 終了コード0（58ファイル、1914テスト。pretest の形式モデル生成を含む）
- npm run build: 終了コード0
- git diff --name-only formal/ src/core/: 空
- tests/regressions/itf/: .gitkeep のみ
