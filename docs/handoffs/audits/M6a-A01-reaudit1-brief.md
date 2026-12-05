# M6a-A01 統合再監査ブリーフ（Re-audit 1: Codex Sol）

## 対象

- ブランチ: `m6a`
- 比較基準タグ: `v0.5-m5c-approved`
- 前回監査レポート:
  - Pass 1（Sol）: `docs/handoffs/audits/M6a-A01-sol-report.md`（`SOL-01` Minor 1件）
  - Pass 2（Luna）: `docs/handoffs/audits/M6a-A01-luna-report.md`（`LUNA-01` Minor 1件、`LUNA-02` Question 1件）
- 修正内容・報告: `docs/handoffs/tasks/M6a-fix1.md`、`docs/handoffs/tasks/M6a-fix1-report.md`

## 厳守事項（隔離手順と非接触証明: `LUNA-02` 完全解消）

1. **最初の1コマンド目から** 隔離コピー内でのみ検証コマンド（typecheck / vitest / build / ブラウザ確認）を実行すること。
   - 一時ディレクトリを作成し、`git archive HEAD` で展開する。
   - `node_modules`・`.tools` を参照しつつ、Vite / Vitest が元リポジトリの `node_modules/.vite` を絶対に書き換えないよう、隔離コピー内の `vite.config.ts` / `vitest.config.ts` で `cacheDir` を隔離コピー内パス（例: `.vite-cache`）に設定し、`--configLoader runner` を使用する。
   - 監査の開始前・終了後に、元リポジトリ側 `node_modules/.vite` の存在および `stat` mtime を記録し、前後の変化がゼロであることをレポートに明記して `LUNA-02` を解消する。
2. 既存のバックグラウンド Vite（PID `73394` / port `5173`）には絶対に触れない（ポート競合を避けるため別ポートまたは隔離起動を使う）。
3. 本ブリーフが指定する出力ファイル `docs/handoffs/audits/M6a-A01-audit-report.md` 以外の作業ツリーファイルは一切変更しない。

## 監査項目

### 1. 前回指摘の解消確認
- **SOL-01 / LUNA-01（記憶パレットの明度・彩度低下）**:
  - `src/web/board.ts` の `FEATURE_FILL`（8種）と `MEMORY_FEATURE_FILL` / `MEMORY_TERRAIN_FILL`（8種）の sRGB → CIELAB（`L*`, `C*`）を実測し、全8種で `memL < visL` かつ `memC < visC` であること、霧色 `#44403c` より十分明るいこと、8種が相互に識別可能であること、`#57534e` 文字の視認性を確認する。
  - `tests/unit/web-m6a-ui.test.ts` の `memoryPaletteTest` が実際に CIELAB `L*`/`C*` と霧色明度差を機械検証していることを確認する。
- **LUNA-02（Pass 2 隔離漏れ解消）**:
  - 最初のコマンドから隔離コピーのみで実行し、元 `node_modules/.vite` 前後非変更の証跡を残す。

### 2. 実ヘッドレス Chrome 3ビューポート再検証
隔離コピー上で別ポート起動したビルド／dev サーバを使い、実ヘッドレス Chrome で `390x844`、`768x1024`、`1440x900` の全3ビューポートを確認する：
- 地形・特徴の色分け（記憶タイルの明度・彩度低下後の見た目を含む）・所有ティント（A実線 / B破線）・凡例スウォッチと文字記号維持。
- `<= 900px` での `#turn-title` 盤面直下配置、`> 900px` での2カラム配置。
- `390x844` での 1タップ選択・移動・盤面スクロール位置（`scrollLeft`・`window.scrollY`）保持。
- 徴兵満杯時の `徴兵(cost)・満杯(不発還元)` 表記および M5b/M5c 基本操作回帰なし。
- SVG `getBBox()` 重なり/はみ出し 0、`<rect` 0、HTTP 404 / `console.error` / 未捕捉例外 0、インライン SVG favicon 正常表示。

### 3. Pass 2 不変条件・成果物統合確認
- `git diff --name-only v0.5-m5c-approved..HEAD` に `formal/`・`src/core/`・`tests/mbt/` の差分が 0件。
- `formal/*.qnt` および `formal/witnesses/*.qnt`（計20本）の SHA-256 が `v0.5-m5c-approved` と一致。
- M6b スコープ外機能（マップズーム・縮尺・フィット・パン、本番アート、BGM/SE）の混入なし。
- `rawStateBanTest`・`squareRemovedTest`・`PointerFocusGuard`・`docs/glossary.md` M6a 節の整合性。
- 隔離コピーでの `npm run typecheck`、`npx vitest run tests/unit`（全ユニットテスト）、`npm run build -- --configLoader runner` がすべて exit 0。
- `tests/regressions/itf/` が `.gitkeep` のみ。
- OS `TMPDIR` の `SANY*` 件数差分 `+0`、作成した一時ディレクトリの削除完了（残存 0）。

## 出力

- `docs/handoffs/audits/M6a-A01-audit-report.md` のみを日本語で新規作成する。
- `SOL-01`・`LUNA-01`・`LUNA-02` の個別解消判定、実 Chrome 3ビューポート検証表、隔離検証表、不変条件チェック結果、後片付け証跡、総合 Verdict（`APPROVE` または `REQUEST_CHANGES`）および Blocker/Major/Minor/Question 件数を明記する。
