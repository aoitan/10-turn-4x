# V3-T04 完了報告（v0.3 ヘクス＋キーボード対応 Web ルール確認 UI・用語集刷新）

担当: Claude Code（Sonnet 5.5）／指示書: `docs/handoffs/tasks/V3-T04-web-hex-ui.md`

## 結果

TDD（失敗テスト先行 → 実装 → 全確認）で完了。`formal/**`・`src/core/**`・`tests/mbt/**`・`tests/unit/core-*`・`docs/handoffs/reports/v3-verification.md`・`scripts/**` は変更していない。

## 変更ファイル

- `docs/glossary.md`: v0.3 用語（ヘクス6近傍・交互逐次ターン・行動枠2・移動力2・手番終了時領有・通過非領有・敵首都通過非陥落・`V3-Q2` 不発残留・`Draw`・`TimeUp`/`D-12`・道路・拒否理由14種の表・キー操作・M3 以降の未実装リスト）へ全面刷新
- `src/web/messages.ts`: 8種イベントの網羅フォーマット（`assertNever`）、14種拒否理由の文言、決着・状態・ヒント・キー案内、作業後メモ（維持）
- `src/web/keyboard.ts`（新規）: `moveHexCursor`（`layoutMeta` の (x, y) による視覚方向移動）、`parseBoardKey`、`shouldIgnoreBoardKey`、`interpretBoardKey`
- `src/web/controller.ts`: `AppState` と操作関数（`createAppState` / `selectBoard` / `restartGame` / `clickOrActivateTile` / `deselectUnit` / `endCurrentTurn` / `moveCursor` / `toggleUncheckedMode` / `availableActions` / `applyBoardKey`）。`SELECTABLE_BOARDS` は `grid4x5_hex`（既定）・`grid2x4_hex`・`grid3x3_hex`
- `src/web/board.ts`: ヘクス専用 SVG（正方形セル描画は削除）。領有・地形・道路・部隊・歩/攻/カーソル/選択の各ハイライト、`終領→A` 予定、凡例（キー操作を含む）
- `src/web/main.ts` / `index.html`: 手番操作パネルへ刷新、キー入力ハンドラ配線（解釈は `applyBoardKey` に分離）、作業後メモ枠は維持
- 削除: `src/web/plot-input.ts`、`tests/unit/web-plot-input.test.ts`

## 追加・刷新したテスト

- `tests/unit/web-keyboard.test.ts`（新規）: 3盤面すべてでのカーソル移動（隣接・視覚方向・端で停止・全マス到達・斜め逆移動）、4x5 の具体値、矢印/WASD/QEZC/Enter/Space/Esc の解釈、textarea・input・select・button 上のキー保護
- `tests/unit/web-controller.test.ts`（刷新）: 選択・同部隊再クリック解除・選択切替、1歩移動と選択維持・解除、候補外ガイド、攻撃・撃破進入、無制限入力モードの拒否文言（`ImpassableTerrain`・`NotAdjacent`・`RevisitInSameTurn`・`NotOwnUnit`）、手番終了とカーソル移動、決着後ロック（時間切れ・首都陥落）、`applyBoardKey` による Enter/Space/Esc/WASD/QEZC 操作と textarea 保護
- `tests/unit/messages.test.ts`（刷新）: 8種イベント網羅、14種拒否理由、用語集の文言一致、決着・状態・ヒント・システム文言
- `tests/unit/web-board.test.ts`（刷新）: 六角形頂点、レイアウト、SVG の地形・領有・部隊・カーソル・歩/攻・終領・道路、3盤面描画、凡例
- `tests/unit/web-boundary.test.ts`（刷新）: 5ファイル構成、`plot-input.ts` 廃止、DOM 非依存、範囲外機能の混入なし、`src/core` の UI 非依存、正方形描画コードの不在
- `tests/unit/web-labels.test.ts`（刷新）: ログ見出し・キー案内
- `tests/unit/web-memo.test.ts`: 変更なし（維持）

## 実行ログ（最終確認、すべて終了コード 0）

- `npm run typecheck`: 0
- `npm run quint:check`: 0
- `npm test`: 0（23 ファイル・514 テスト合格）
- `npm run mbt:fresh`: 0（136 テスト合格）
- `npm run build`: 0
- `tests/regressions/itf/`: `.gitkeep` のみ（ゴミなし）

## 判断・残課題

- 上下キー（Up/Down/W/S）は斜め2方向が同距離のため、タイルIDが小さい側（左）へ移る。斜めを選びたいときは QEZC を使う。M3 前のプレイで違和感があれば作業後メモに記録する。
- 通常モードでは候補外クリックをエンジンへ渡さずガイド表示にとどめ、拒否文言は無制限入力テストモードで確認する。
- ブラウザ上の実機操作（フォーカス移動の体感）は未確認。ロジックはテスト済みだが、`main.ts` の DOM 配線は型検査とビルドの確認まで。
