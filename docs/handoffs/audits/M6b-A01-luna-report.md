# M6b-A01 Pass 2 独立監査（Luna）

## Verdict: APPROVE

**Blocker 0 / Major 0 / Minor 0 / Question 0**

監査対象は `v0.6-m6a-approved..HEAD`。Pass 1 の監査報告書は参照していない。

## 禁止領域・不変条件

- `git diff --name-only v0.6-m6a-approved..HEAD` の `formal/`・`src/core/`・`tests/mbt/` 配下の変更は **0件**。
- `formal/*.qnt` と `formal/witnesses/*.qnt` の **20ファイルすべて**で、基準タグとの SHA-256 不一致は **0件**。
- `src/web/` は `board.ts`、`controller.ts`、`focus.ts`、`keyboard.ts`、`main.ts`、`messages.ts` の6ファイルのみ。
- `tests/regressions/itf/` は `.gitkeep` のみ。
- 実装差分にピンチズーム、ドラッグパン、本番アート、BGM/SE の混入はない。M6b-05 の除外事項は決定ログと用語集にも明記されている。

## 境界・回帰・仕様整合

- `rawStateBanTest`、`squareRemovedTest`、`webFilesExistTest`、`minWidthTest`、`focusOrderTest`、`scrollPreserveTest`、`fiveSectionsTest`、`faviconAndIdsTest` を含む全 unit テストが成功。観測射影の境界、SVG の `<rect>` 不使用、ファイル数、最小幅、フォーカス順、スクロール保持、5セクション、favicon と ID 一意性が回帰していない。
- `board.ts` は100%基準幅を `ceil(layoutWidth × MIN_TEXT_SCALE)` で計算し、全体フィットでは `width:100%;min-width:0`、段階倍率では幅と最小幅を同期する。`data-zoom` も状態と一致する。
- `controller.ts` は縮尺を `AppState.boardZoom` に保持し、再初期化経路へ引き継ぐ。`EngineState` は変更しない。`"fit"` からの段階遷移は実効倍率を基準に逆方向へ飛ばない。
- `focus.ts` の `computeScrollForZoom` は viewport が0以下または変更前コンテンツ寸法が0以下の場合に0を返し、中心比率を `[0,1]` にクランプし、負のスクロール値を返さない。表示後コンテンツがviewport内に収まる場合も0を返す。ゼロ除算を起こす経路はない。
- `decision-log.md` §14 と `docs/glossary.md` の M6b 節は、カメラ状態、倍率、全体フィット、フォーカス退避、対象外機能を実装と一致して記述している。

## 隔離検証・クリーンアップ

最初の typecheck/test/build はすべて `git archive HEAD` から展開した一時コピー内で実行した。コピー内の Vite/Vitest `cacheDir` を `.audit-cache/vite`、`.audit-cache/vitest` に指定し、Vitest と build に `--configLoader runner` を使用した。依存 `node_modules` は参照したが、元リポジトリの `.vite` は変更されていない。

| コマンド（隔離コピー内） | 結果 |
|---|---|
| `npm run typecheck` | exit 0 |
| `npx --no-install vitest run tests/unit --configLoader runner` | exit 0、62 files / 1,777 tests passed |
| `npm run build -- --configLoader runner` | exit 0 |

- 元 `node_modules/.vite`：監査前後で `inode=101535181`、`mtime=1796453394`、`size=128` と一致。
- OS `TMPDIR` の `SANY*` 件数：監査前 **1,134**、監査後 **1,134**（差分 **+0**）。
- 作成した監査用一時ディレクトリ：削除済み、残存 **0**。
- 既存 Vite PID 73394 / port 5173：使用・操作していない。
