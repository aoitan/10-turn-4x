# M5b-T02 完了報告：Web UI の AI 対戦モード・自動進行・思考秘匿・用語集更新

- 実施日: 2026-12-04
- 担当: Claude Code（Sonnet 5.5）
- ブランチ: main（push はしていない）
- 親ベースライン: 3c3d523（タスク定義書）
- 結果: **完了**
  - TDD で進めた。先に tests/unit/web-m5b-ai.test.ts（26件）を書いて Red（26件すべて失敗）を確認した。そのあと本体を実装して Green にし、整理した。
  - formal/ 配下 18 本の .qnt は変えていない。shasum -a 256 の値は作業前後で 18 本とも一致した。
  - src/core/・tests/mbt/ は変えていない（git diff --name-only で確認）。P2-UI-LAYOUT（手番終了・徴兵まわりの配置）も変えていない。AI 用の操作は、既存の操作群より後ろ（技術パネルの後）に足した。
  - index.html のインライン SVG favicon を維持した。
  - tests/regressions/itf/ は .gitkeep のみ。
  - 終了コード 0 を確認したもの: npm run typecheck、npm test（pretest を含む。vitest 68 ファイル・2350 件）、npm run build。

## 1. 変えたもの

| ファイル | 内容 |
|---|---|
| src/web/controller.ts | MATCH_MODES・MatchMode・AI_AUTO_INTERVAL_MS を追加。AppState に matchMode・aiProfile・aiAutoPlay・aiBlockedUnexplored・lastAiDecision を追加。playerIsAi・isAiTurn・shouldScheduleAiTimer・setMatchMode・setAiProfile・toggleAiAutoPlay・advanceAiStep・advanceAiTurn・visibleAiStatus を追加。effectiveViewer は、手番視点で human-vs-ai なら常に A、ai-vs-human なら常に B。isReadOnlyView に isAiTurn を統合し、AI 手番は視点を God や B に変えても人間の操作を受け付けない |
| src/web/messages.ts | 対戦モードの文言、formatAiStatusText、MatchModeChanged の記録文言を追加 |
| src/web/focus.ts | FocusTargetId と FOCUS_ORDER に match-mode・ai-profile・ai-auto・ai-step・ai-run-turn を登録。pickFocusFallback は AI ボタン起点なら、もう一方の AI ボタン、手番終了、盤面、やり直しの順 |
| src/web/main.ts | 新コントロールの配線。AI タイマーは単一ハンドル aiTimerId と clearAiTimer だけで持ち、setApp の先頭で止め、render の末尾で shouldScheduleAiTimer のときだけ約250msの setTimeout を1本予約する。pagehide と beforeunload でも止める。手動の ai-step と ai-run-turn は止めてから実行する |
| index.html | #match-mode・#ai-profile・#ai-auto をヘッダーに、#ai-step・#ai-run-turn・#ai-status を手番操作の末尾に追加 |
| docs/glossary.md | M5b の用語節を追加（決定論ヒューリスティック AI、AiDecisionContext、非チート、プロファイル3種、対戦モード4種、AI 手番中の固定視点、思考理由の秘匿、未探索障害マスの記憶） |
| tests/unit/web-boundary.test.ts | AI を一律に範囲外とする検査を、強化学習・探索 AI・外部呼び出しだけを範囲外とする検査へ更新。M5b の検査を1件追加 |
| tests/unit/web-m5b-ai.test.ts | 新規 |

## 2. 設計上の判断

- setMatchMode は、盤面を最初からやり直さず、現在の対局のまま途中で切り替える。AI の記憶・直前判断・選択をクリアし、画面の操作として記録を1件残す。同じモードなら何もしない。やり直し・盤面変更・霧の切替・海進入の切替は、モード・プロファイル・自動進行の設定を保ち、AI の記憶と直前判断は初期化する。
- 思考理由は、決着後・霧なし・God・直前に動いた AI の勢力の視点のときだけ出す。それ以外は AI（勢力X）思考・行動中だけ。人間の手番へ戻った後も、直前の理由は隠す。ai-vs-ai で手番視点なら、動いた勢力の視点にだけ出る。
- 視点を A / B / God に明示した場合は、その視点に従う（固定は手番視点のときだけ）。human-vs-ai で B 視点を選ぶと B の理由が見えるが、これは B 視点の選択そのものが B の観測を開く操作であるため、仕様どおりとした。
- AI の手はすべて stepAiPlayer が決める。web 側に候補生成・評価は再実装していない（境界テストで検査）。拒否された AI の手はログに積まない（core が選び直す）。
- ログは人間の通常コマンドと同じ eventEntries を使うので、visibleTo・textByViewer・S03 の補正マスク・S04 の決着後全公開がそのまま効く。

## 3. 追加・更新したテスト名

### 追加: tests/unit/web-m5b-ai.test.ts（26件）
- 既定値と対戦モード: defaultsTest、playerIsAiTest、setMatchModeTest、restartKeepsSettingsTest
- 人間固定視点と非漏洩: humanVsAiViewerTest、aiVsHumanViewerTest、explicitViewModeTest、noLeakDuringAiTurnTest、godSeesReasonTest、aiVsAiSpectateTest、humanVsHumanStatusTest
- AI 手番中の操作ガード: guardDuringAiTurnTest、guardCoversGodAndBViewTest、humanTurnStillWorksTest
- AI の進行とログ: advanceAiTurnMatchesCoreTest、advanceAiStepOneStepTest、hiddenLogDuringFogTest、noAdvanceAfterFinishTest、profilesTest、aiVsAiFinishesWithinTenTurnsTest
- 単一タイマー: shouldScheduleAiTimerTest、mainTimerSourceTest
- フォーカス・index.html・用語集: focusOrderTest、focusFallbackTest、indexHtmlAiControlsTest、glossaryM5bTest

### 追加・更新: tests/unit/web-boundary.test.ts
- 追加: m5bWebUsesCoreAiTest
- 更新: m4bNoUiTest（AI の語を禁止対象から外し、音と強化学習だけにした）
- 更新: outOfScopeTest（各ファイルごと。範囲外の対象を、音・強化学習・探索 AI に変えた）

## 4. 検証結果

| 確認 | 結果 |
|---|---|
| shasum -a 256 formal/*.qnt formal/witnesses/*.qnt | 18 本とも作業前後で一致 |
| git diff --name-only | src/core・formal・tests/mbt に差分なし |
| npm run typecheck | 終了 0 |
| npm test | 終了 0。68 ファイル・2350 件が合格 |
| npm run build | 終了 0 |
| tests/regressions/itf/ | .gitkeep のみ |

### 実ヘッドレス Chrome（Google Chrome、CDP 直接操作）
- Vite をループバックの一時ポートで起動し、通常の / を開いて確認した。3 ビューポート（1440×1000 / 1280×720 / 390×844）で、各 22 項目、合計 66 項目すべて合格。
- 既定（人間 vs 人間・自動進行ON・霧ON・手番視点）では、800ms 待ってもログが増えない（タイマーが勝手に走らない）。
- 390×844 はタッチエミュレーションを有効にし、#10 を1回タップで A1 を選択、#11 を1回タップで移動できた（1440・1280 はマウスの1クリック）。
- human-vs-ai で、人間（A）が手番終了すると AI（B）が自動で手番を完遂し、ターン2の A の手番へ戻った。その間の26サンプルで、ai-status に直前の AI の理由は出ず、B の経済カードは秘匿のまま、AI 思考・行動中の表示は確認できた。God 視点へ切り替えると理由が出た（対照）。その理由の文字列は、A 視点のサンプル（ai-status・ログ・HUD・盤面・詳細・状況）のどこにも現れなかった。
- 自動進行OFFでは AI が進まず、#ai-step で1手、#ai-run-turn で手番完了して A へ戻る。AI ボタンが無効になってもフォーカスは BODY に落ちず、手番終了へ移った。
- ai-vs-ai の自動進行で、全ビューポートとも 7 ターンで決着（B の科学勝利）。決着後はログが増えず（タイマー停止）、AI ボタンは無効、全経済と理由が出る。
- 対戦モードとプロファイルを連打で切り替えても、1秒あたり4件の単一ペースで、二重タイマーの兆候はない。人間 vs 人間へ戻すと停止する。
- SVG getBBox は、初期・移動後・決着後の各場面で、テキストと部隊マーカーの重なり 0、六角形からのはみ出し 0（許容 0.08 SVG 単位）。404・console.error・pageerror・requestfailed は 0。
- 後片付け: 検証用の Vite（一時ポート）、Chrome とそのプロファイル、スクリプト・ログを含む一時フォルダを削除した。作業開始前から動いていた別の Vite（このリポジトリの開発サーバー）は、本タスクで起動したものではないため停止していない。

## 5. 残る制約・確認事項

- 実機の端末でのタッチ確認は行っていない（Chrome のエミュレーションによる）。
- 実機の AI 手番では、自動進行の1手ごとに盤面を描き直す。長い手番（上限 64 手）の描画負荷は確認していない。通常の手番は数手で終わる。
- human-vs-ai で人間が B 視点を明示すると B の観測と理由が見える。仕様に沿った動作だが、対人戦で使うときは視点を手番視点のままにする。
- AI の強さ・バランスの評価は M5b-T01 の範囲。この報告は画面連携の確認だけ。
