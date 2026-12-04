# M5c-T04 完了報告：Web UI 遺跡報酬選択パネル・秘匿・ログ・用語集・実 Chrome 検証

- 実施日: 2026-12-05
- 担当: Claude Code（Sonnet 5.5）
- ブランチ: m5c（push はしていない）
- 結果: **完了**。
- formal/ 配下 20 本の .qnt は無変更（作業前に控えた SHA-256 と作業後が全 20 本で一致）。src/core/ と tests/mbt/ も無変更（作業ツリーと 7d47a47..HEAD の両方で 0 件）。
- P2-UI-LAYOUT は変えていない。インライン SVG favicon と 390×844 のタッチ 1 タップ選択・1 タップ移動は維持した。
- TDD: 先に tests/unit/web-m5c-ruins-choice.test.ts を書いて Red（26 件中 23 件失敗、3 件は favicon など維持確認で通過）を確認してから実装し、Green にした。

## 1. 変更内容

| ファイル | 内容 |
|---|---|
| index.html | 手番操作の節の手番終了・選択解除の直後に、遺跡選択パネル（#ruins-choice-panel、通常は hidden）を追加。タイトル、案内文（#ruins-choice-prompt）、候補ボタンの入れ物（#ruins-choice-options）を持つ。見出しと拒否理由の表記を M5c・29 種へ更新。パネルの枠と候補ボタンの高さ（44px）の CSS を追加 |
| src/web/controller.ts | 公開操作 chooseRuinsRewardAction、観測射影だけから作る visibleRuinsChoice、availableActions の新項目 inRuinsChoice・pendingRuinsChoice を追加。選択フェーズ中は通常操作（手番終了・建設・徴兵・技術・追加研究・盤面操作）を無効にした |
| src/web/board.ts | 候補ボタンの HTML を作る renderRuinsChoiceOptionsHtml を追加（data-choice-index、効果の文言つき） |
| src/web/messages.ts | 提示・探索ログの文言を整えた。効果の整形 formatRuinsOptionEffects、案内文 formatRuinsChoicePrompt、ヒント 2 種（選択中の操作の案内、候補の不正）を追加 |
| src/web/focus.ts | フォーカス対象に ruins-choice-options を追加し、FOCUS_ORDER と pickFocusFallback を整合 |
| src/web/main.ts | パネルの描画、候補ボタンのクリック配線（親要素への委譲）、選択後のフォーカス移動を追加 |
| docs/glossary.md | M5c の用語節を追加 |
| tests/unit/web-m5a-fog.test.ts | rawStateBanTest の禁止リストに game.pendingRuinsChoices と state.pendingRuinsChoices を追加 |
| tests/unit/web-boundary.test.ts | 拒否理由の表記を 28 種から 29 種へ更新。M5c 範囲のテストを追加 |

## 2. 設計上の判断（確認してほしい点）

- 選択の可否は isReadOnlyView を基準にした。このため God 視点は、既存の God 操作と同じく手番側として候補を選べる。タスク定義書の補足には「God 視点は操作を受け付けない」とも読める記述があるが、そうすると God 視点で通常操作も候補選択も止まり、視点を切り替えるまで進められなくなる。パネルの表示と選択は God も可とし、テスト m5cGodCanChooseTest で固定した。不要なら isReadOnlyView に God を加える形へ変えられる。
- 無制限入力テストモードでも、選択中の通常ボタンは無効のままにした。キー・クリック経路はエンジンへ渡るので、WrongPhase の拒否文言は確認できる。不正な候補番号も同様に InvalidRuinsChoice の拒否文言を確認できる。
- フォーカス対象の名前は、既存テストの規約（FOCUS_ORDER の項目は index.html の要素 ID）に合わせて ruins-choice-options とした。
- 提示ログの文言は「勢力Aの A1 がマス7の遺跡を見つけ、候補1件から選ぶ（古代の遺物 資金 +N・科学 +N）」の形。既存の messages.test.ts（候補1件、報酬 ID の部分文字列）との互換は保った。

## 3. 追加・更新したテスト名

追加（tests/unit/web-m5c-ruins-choice.test.ts、26 件）:
m5cIndexPanelTest / m5cIndexFaviconTest / m5cIndexOrderTest / m5cPanelShownOnEndTurnTest / m5cNormalButtonsLockedTest / m5cNormalButtonsLockedUncheckedTest / m5cBoardClickIgnoredTest / m5cChooseCompletesTurnTest / m5cChooseLogTest / m5cTwoRuinsQueueTest / m5cZeroSlotTest / m5cInvalidIndexTest / m5cInvalidIndexUncheckedTest / m5cNoLeakToOpponentViewTest / m5cGodAndActiveViewTest / m5cGodCanChooseTest / m5cFinishedRevealTest / m5cAiChoiceHiddenFromHumanTest / m5cHumanVsAiHumanSideTest / m5cAiVsHumanHumanSideTest / m5cAiStepChoosesTest / m5cMainWiringTest / m5cFocusFallbackTest / m5cMessagesTest / m5cBoundaryTest / m5cGlossaryTest

更新・追加（既存ファイル）:
- web-m5a-fog.test.ts の rawStateBanTest（禁止リストに生の pendingRuinsChoices を追加）
- web-boundary.test.ts の m4bIndexTechPanelTest（28 種 → 29 種）
- web-boundary.test.ts の m5cWebBoundaryTest（新規）

## 4. 検証結果

| 項目 | 結果 |
|---|---|
| .qnt 20 本の SHA-256 | 全 20 本一致 |
| src/core/・formal/・tests/mbt/ の差分 | 0 件 |
| npm run typecheck | 終了 0 |
| web 系テストと messages.test.ts | 14 ファイル・413 件合格 |
| npm test | 75 ファイル・2669 件合格 |
| npm run build | 終了 0 |
| tests/regressions/itf/ | .gitkeep のみ |

### 実ヘッドレス Chrome（Google Chrome、CDP 直接操作）
- 検証用の Vite をループバックの一時ポートで起動し、3 ビューポート（1440×1000 / 1280×720 / 390×844）で各 22 項目、合計 66 項目すべて合格。390×844 は Chrome のタッチエミュレーションで操作した。
- 人間 vs 人間（7×7、霧 ON）: A1 が 3 タップ（部隊選択、移動、遺跡マスへ移動。各 1 タップ）で遺跡マスへ着き、手番終了でパネルが表示された。案内文に A1 とマス7、候補ボタンに資金・科学の効果が出た。手番終了・建設・徴兵・技術・追加研究は無効、フォーカスは候補ボタンにあり BODY へ落ちなかった。B 視点ではパネルも提示ログも出ず、盤面タップは状態を進めなかった。候補を押すとパネルが消えて手番が B へ移り、A 視点のログに報酬（遺跡探索・古代の遺物・資金・科学）が出た。
- 人間(A) vs AI(B): 人間側が遺跡を踏むとパネルが出て、選択後に AI が手番を完遂して A へ戻った。AI 手番中は MutationObserver で監視し、パネルと B の遺跡ログが人間画面に一度も出なかった。
- SVG の getBBox（テキストと部隊マーカーの全矩形の組）: 各場面で重なり 0、所属ヘクスからのはみ出し 0（1 場面あたり 114〜116 矩形）。
- 404・console.error・pageerror・requestfailed は全ビューポートで 0。
- 後片付け: 今回起動した検証用 Vite と Chrome、プロファイル、スクリプトなどの一時ファイルをすべて削除した。作業開始前から動いていた開発用 Vite（ポート 5173）は今回起動したものではないため触れていない。

## 5. 残る制約・確認事項

- 候補が 1 枠のため、複数候補を並べた実表示（3 択など）は実ブラウザでは確認していない（範囲外）。ボタンは候補数だけ描く作りで、単体テストは 1 候補のみ。
- 複数遺跡の連続選択は単体テストで確認し、実ブラウザでは 1 遺跡のみ確認した。
- 実機端末でのタッチ確認はしていない（Chrome のエミュレーションによる）。
