# M6b-T01 実装報告: マップ縮尺・全体フィット／ズーム

- 指示書: [`M6b-T01-board-zoom.md`](M6b-T01-board-zoom.md)
- 根拠: `docs/decisions/decision-log.md` §14（M6b-01〜05）、`docs/m6b-board-zoom-plan.md`
- ブランチ: `m6b`（基準 `v0.6-m6a-approved`）

## 進め方（TDD）

1. `tests/unit/web-m6b-zoom.test.ts`（15 件）を先に作成。実装を退避した状態で **15 件すべて失敗（Red）** を確認。
2. 実装後 **15 件すべて通過（Green）**。途中でテスト側の期待値の計算ミス（中心比率 0.75 → 700）を 1 件修正した（実装の不具合ではない）。

## 変更ファイル

| ファイル | 内容 |
|---|---|
| `src/web/controller.ts` | `BOARD_ZOOM_PERCENTS` / `BoardZoom` / `DEFAULT_BOARD_ZOOM`、`AppState.boardZoom`（`StartOptions`・`CreateAppOptions` にも追加し `startGame` で引き継ぎ）、`setBoardZoom` / `canStepBoardZoom` / `stepBoardZoom` |
| `src/web/board.ts` | `BoardView.zoom`、`computeBoardBaseWidth` / `computeBoardDisplayWidth` / `computeEffectiveFitPercent`、`renderBoardSvg` の style と `data-zoom` |
| `src/web/focus.ts` | `computeScrollForZoom`、`FocusTargetId` / `FOCUS_ORDER`（restart の直後・tile の直前）に縮尺 4 ボタン、`pickFocusFallback` の縮尺ボタン退避順 |
| `src/web/messages.ts` | `formatBoardZoomStatus` |
| `src/web/main.ts` | 縮尺ボタン配線、`syncZoomControls`、`applyBoardZoom`（中心維持・フォーカス退避）、`--board-svg-width` 同期、resize 同期。M6a のスクロール保存・復元 5 行は維持 |
| `index.html` | `.board-header` / `.board-zoom` と縮尺 UI、`#board svg` の幅を `--board-svg-width` 連動、h1 に `・M6b マップ縮尺` |
| `docs/glossary.md` | 「マップ縮尺・ズーム（M6b）」節を追記 |
| `tests/unit/web-m6b-zoom.test.ts` | 新規 |

## 検証結果

- `npm run typecheck`: exit 0
- `npm run build`: exit 0
- `npx vitest run tests/unit/web-*.test.ts tests/unit/messages.test.ts`: 16 ファイル・447 件すべて通過（M6b の 15 件を含む。既存の minWidthTest / fiveSectionsTest / faviconAndIdsTest / scrollPreserveTest / focusOrderTest などを含め回帰なし）
- 不変条件: `formal/`・`src/core/`・`tests/mbt/` の差分なし、`src/web/` は 6 ファイルのまま、`tests/regressions/itf/` は `.gitkeep` のみ。

## 実ヘッドレス Chrome 検証

Chrome 158 を CDP で直接操作（別ポート Vite 4174、Chrome デバッグ 9333）。3 ビューポート合計 **105 項目すべて OK / FAIL 0**。検証後に Vite と Chrome を停止し、一時ディレクトリも削除した。既存の Vite（PID 73394 / 5173）は触れず稼働中。

| 観点 | 結果 |
|---|---|
| 初期 100% と M6a 互換 | 3 ビューポートとも OK（`min-width`、5 セクション、favicon、h1） |
| 4 盤面で 50<75<100<125<150 の厳密単調増加 | OK（例: 7×7 は 570<855<1140<1425<1710px） |
| 全体フィットの横スクロール 0 | OK（`scrollWidth == clientWidth`。実効倍率は 390px の 7×7 で約 29%、1440px の 3×3 で約 143%） |
| 端で − / ＋ が無効、フォーカスが BODY に落ちない | OK（50% で − 無効 → `zoom-reset` へ退避） |
| fit からの − / ＋ が逆方向へ飛ばない | OK（7×7・3×3。実効 29% の − は無効、実効 62% で ＋ は 75%、− は 50% など） |
| 遠方スクロール位置での縮小で中心比率維持 | OK（例: x 0.74→0.74、y 0.50→0.50） |
| 390×844 タッチ 1 タップ（fit / 75% / 125%） | 選択成立・スクロール位置不変（OK） |
| AI 手番中・読み取り専用（B 視点）・決着後も縮尺操作可 | OK |
| SVG の bbox はみ出し 0、テキスト重なり 0、`<rect` 0 | OK |
| HTTP 404 / console.error / 未捕捉例外 | 0 件 |

## 未検証・注意点

- **遺跡報酬の選択中**の縮尺操作は、実ブラウザでは再現していない（遺跡を踏む局面を作る手順がないため）。縮尺ボタンのハンドラは `isReadOnlyView` や遺跡選択状態を参照しないので、コード上は他の状態と同じ扱い。独立監査（M6b-A01）での確認を推奨する。
- 実機のタッチは Chrome のタッチエミュレーション（`Input.dispatchTouchEvent`）での確認で、実端末ではない。
- bbox の「重なり」はテキスト要素同士で判定した。六角形タイルは隣接で bbox が重なるため対象外にした。
