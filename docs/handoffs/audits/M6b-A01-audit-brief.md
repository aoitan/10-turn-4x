# M6b-A01 独立品質監査ブリーフ

## 対象と基準

- **作業ブランチ**: `m6b`
- **比較基準タグ**: `v0.6-m6a-approved`（`f6e3e8a`）
- **参照仕様・報告**:
  - `docs/decisions/decision-log.md` §14（`M6b-01`〜`M6b-05`）
  - `docs/decisions/open-questions.md`（`M6b-ZOOM`）
  - `docs/m6b-board-zoom-plan.md`
  - `docs/glossary.md`（M6b 節）
  - `docs/handoffs/tasks/M6b-T01-board-zoom.md`
  - `docs/handoffs/tasks/M6b-T01-report.md`

---

## 厳守手順（両パス共通・最初の 1 コマンド目から隔離）

1. **初回コマンドから** 隔離コピー（`git archive HEAD` で一時ディレクトリへ展開）内でのみ typecheck / vitest / build / Vite 起動を実行すること。
2. Vite / Vitest が元リポジトリの `node_modules/.vite` を書き換えないよう、隔離コピー内の `vite.config.ts` / `vitest.config.ts` の `cacheDir` を隔離コピー内パスに設定し、`--configLoader runner` を使うこと（元リポジトリの `node_modules` を参照・コピーする場合も元側キャッシュを一切書き換えない）。
3. 監査の開始前・終了後に元リポジトリ `node_modules/.vite` の存在・`stat`（inode / mtime / size）を記録し、差分ゼロを証明すること。
4. 既存のバックグラウンド Vite（PID `73394` / port `5173`）には絶対に触れない（ポート競合を避けるため隔離別ポートを使用）。
5. 終了時に作成した一時ディレクトリ・プロファイルをすべて削除し、OS `TMPDIR` の `SANY*` 件数差分が `+0` であることを確認する。
6. 各パスは **指定された監査報告書 1 ファイルのみ** を新規作成し、他の作業ツリーファイルは一切変更しない。

---

## Pass 1（Codex Sol: `gpt-6.2-sol`）監査項目

**出力先**: `docs/handoffs/audits/M6b-A01-sol-report.md`

隔離コピー＋別ポート一時 Vite＋実ヘッドレス Chrome の **3 ビューポート（`390×844` モバイルタッチ、`768×1024` タブレット、`1440×900` デスクトップ）** で以下を検証する：

1. **既定 `100%` の M6a 互換性**：初期状態が `100%`（`data-zoom="100"`、`style="min-width:...px"`、M6a の 5 セクション・スマホ盤面直下配置・地形色・領有ティント・凡例）を保っていること。
2. **全 4 盤面の段階倍率単調性**：`grid4x5_hex`, `grid2x4_hex`, `grid3x3_hex`, `grid7x7_hex` すべてで実測 SVG 表示幅が `50% < 75% < 100% < 125% < 150%` と厳密に単調増加すること（`grid3x3_hex` の狭い盤面でも `1440×900` で全段階が識別・拡縮すること）。
3. **全体フィットの横スクロール 0**：全 4 盤面・全 3 ビューポートで `#zoom-fit` 選択時に `#board.scrollWidth <= #board.clientWidth`（横スクロール 0）であり、`#zoom-status` に実効倍率（例：`縮尺: 全体フィット（約N%）`）が出ること。ウィンドウリサイズ時に `"fit"` の実効倍率と `−`／`＋` 活性状態が再同期されること。
4. **`"fit"` からの段階遷移整合**：`"fit"` の状態から `−`・`＋` を押した際、現在の実効倍率に対して逆方向へ拡大／縮小しないこと（例：実効 29% の 7×7 on 390px では `−` が disabled、`＋` は `50%` へ進むなど）。
5. **ズーム時の中心維持・タップ保持・フォーカス退避**：
   - `7×7` を遠方へスクロールした状態で拡大・縮小してもビューポート中心比率がおおむね維持されること。
   - `390×844` タッチで `"fit"` / `75%` / `125%` それぞれにおいて 1 タップ選択・移動が成立し、不要な左上スクロール戻りが起きないこと。
   - キーボード操作で `50%` / `150%` 端に到達しボタンが `disabled` になっても、`document.activeElement` が `BODY` に落ちず `pickFocusFallback` に従い別ボタン等へ移ること。
6. **非プレイ中のカメラ操作可能性（遺跡選択中を含む！）**：
   - `M6b-T01-report.md` で未確認となっていた **遺跡報酬選択フェーズ（`RuinsRewardChoice`：`7×7` で A1 を `#2→#1→#8→#7` 等で進入し手番終了）** を含め、AI 手番中・読み取り専用視点（B 視点）・決着後でも `#zoom-fit` / `#zoom-out` / `#zoom-reset` / `#zoom-in` が操作でき、かつ通常操作のロック・観測境界を壊さないこと。
7. **描画・配信健全性**：SVG `getBBox()` テキスト重なり 0・はみ出し 0、`<rect` 0、HTTP 404 / `console.error` / 未捕捉例外 0、インライン SVG favicon 正常表示。

---

## Pass 2（Codex Luna: `gpt-6-luna`）監査項目

**出力先**: `docs/handoffs/audits/M6b-A01-luna-report.md`

Pass 1 のレポートを一切見ずに独立して以下を検証する（最初のコマンドから隔離コピー＋元 `node_modules/.vite` 前後 `stat` 記録）：

1. **禁止領域・不変条件**：
   - `git diff --name-only v0.6-m6a-approved..HEAD` に `formal/`・`src/core/`・`tests/mbt/` の差分が 0 件であること。
   - `formal/*.qnt` と `formal/witnesses/*.qnt`（計 20 本）の SHA-256 が基準タグ `v0.6-m6a-approved` と一致すること。
   - `src/web/` 配下が 6 ファイル（`board.ts`, `controller.ts`, `focus.ts`, `keyboard.ts`, `main.ts`, `messages.ts`）のみで新規 `.ts` ファイルがないこと。
   - `tests/regressions/itf/` が `.gitkeep` のみであること。
2. **スコープ外・境界整合**：
   - M6b-05 スコープ外機能（ピンチズーム／ドラッグパン／本番アート／BGM・SE）の混入がないこと。
   - `rawStateBanTest`、`squareRemovedTest`、`webFilesExistTest`、`minWidthTest`、`focusOrderTest`、`scrollPreserveTest`、`fiveSectionsTest`、`faviconAndIdsTest`、および `docs/glossary.md` M6b 節がコード・設計決定と整合していること。
   - `board.ts` の `--board-svg-width` 連動や `controller.ts` の `boardZoom` 引き継ぎ、`focus.ts` のゼロ割・負値クランプのエッジケースに欠陥がないこと。
3. **隔離検証とクリーンアップ**：
   - 隔離コピー内で `npm run typecheck`、`npx --no-install vitest run tests/unit --configLoader runner`（全ユニットテスト）、`npm run build -- --configLoader runner` がすべて exit 0 であること。
   - 監査前後で元リポジトリ `node_modules/.vite` の `stat` が一致すること。
   - OS `TMPDIR` の `SANY*` 差分 `+0`、作成した一時ディレクトリ残存 `0`。
