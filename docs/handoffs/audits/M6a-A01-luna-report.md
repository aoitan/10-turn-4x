# M6a-A01 Pass 2 独立監査（Luna）

## Verdict: REQUEST_CHANGES

記憶パレットの「明度・彩度低下」が3種で成立せず、さらに初回の隔離環境作成ミスにより `node_modules/.vite` の非接触を厳密には証明できない。Minor 1件、Question 1件。

## 監査結果

### LUNA-01 — Minor: 記憶色の明度が8種中6種で下がっていない

- **対象**: [src/web/board.ts](../../../src/web/board.ts#L41) の `FEATURE_FILL` / `MEMORY_FEATURE_FILL` / `MEMORY_TERRAIN_FILL`。記憶色要件は [docs/m6a-ui-layout-plan.md](../../m6a-ui-layout-plan.md#L14) と [docs/glossary.md](../../glossary.md) の M6a「記憶パレット」記述。
- **方法**: 各色を sRGB → CIELAB (D65) に変換し、明度 L* と彩度相当の CIELAB chroma C* を比較。差分は「記憶 − 視界内」。

| 種別 | 視界内 → 記憶 | ΔL* | ΔC* | 判定 |
|---|---|---:|---:|---|
| 平地 | `#d9f0b8` → `#e6ecd8` | +0.55 | -19.42 | 明るい |
| 森 | `#8fd19e` → `#b9cfbd` | +2.67 | -23.93 | 明るい |
| 丘 | `#deb887` → `#d4c3ae` | +2.64 | -17.86 | 明るい |
| 資源 | `#f4e285` → `#e3dcb6` | -2.11 | -27.96 | 暗い |
| 遺跡（未探索） | `#dfd3f2` → `#d9d3e3` | -0.90 | -8.15 | 暗い |
| 遺跡（探索済） | `#dcd8cc` → `#d6d4cd` | -1.46 | -2.69 | 暗い |
| 海 | `#bae6fd` → `#d3dfe6` | -0.85 | -12.74 | 暗い |
| 山 | `#cbd5e1` → `#cfd2d6` | -0.78 | -4.79 | 暗い |

C* は全8種で低下した。L* は平地・森・丘の3種で視界内より高く、資源・遺跡2種・海・山の5種では低い。したがって「明度・彩度低下」は8種中5種で成立し、3種（平地・森・丘）で明度要件を満たさない。

  提案: 各記憶色を調整し、8ペアすべてで L* と C* が視界内より低いことを確認する。色だけで識別させず、現状の記号・文字・形状も維持する。

### LUNA-02 — Question: 初回実行の作業ディレクトリ誤りにより `.vite` 非接触を証明できない

- **根拠**: 初回の隔離スクリプト起動時、シェル変数展開に失敗して一時ディレクトリへ移動できず、リポジトリ直下で `npm run typecheck` を実行し、Vitest を起動して直後に停止した。以降は `git archive HEAD` の隔離コピーで再実行した。
- **影響**: 初回の Vitest 起動が `node_modules/.vite` を読み書きしたか、実行前後の記録がないため証明できない。隔離コピー内の最終 Vitest / build は `--configLoader runner` を使い、キャッシュをコピー内 `.vite-cache` に設定して成功したが、初回起動について「元キャッシュに触れていない」とは断定しない。
- **確認依頼**: 厳密な非接触を必須とする監査条件を満たした記録として扱うには、元環境のキャッシュ状態確認または別の隔離環境で再監査が必要。

## 個別チェック

- `git diff --name-only v0.5-m5c-approved..HEAD` は14ファイル。`formal/`・`src/core/`・`tests/mbt/` 配下の変更は0件。
- `formal/` の `.qnt` は基準・HEADとも20本。基準タグ `v0.5-m5c-approved` の各ファイルを `git show` で読み、SHA-256を比較した結果、20本すべて一致（不一致0）。
- M6b のズーム・縮尺・フィット・パン、本番アート、BGM/SEを追加した差分は見つからなかった。`index.html` の既存 `auto-fit` は凡例等の CSS Grid 配置で、マップ操作機能ではない。
- `rawStateBanTest` と `squareRemovedTest` を含む全ユニットテストが成功。盤面クリックは `setApp(clickOrActivateTile(app, tile), false)` でフォーカス追従を抑え、`PointerFocusGuard` はポインタ由来 focusin を抑止する。`pointerClickGuardTest`、タッチ互換イベント、キー/Tab解除のテストも成功。実ブラウザでのタップ操作はこのPass 2では実施していない。
- `docs/glossary.md` の M6a 節は色分け・領有ティント・記憶色・盤面直下配置・スクロール保持・満杯(不発還元)・M6b分離を記載し、decision-log §13と計画書に整合する。彩度全8種低下・明度一部未達は LUNA-01 を参照。
- `tests/regressions/itf/` は `.gitkeep` のみ。

## 隔離検証

隔離コピーは `git archive HEAD` から作成。`node_modules` は読み取り専用コピー、`.tools` は参照リンク。`vite.config.ts` と `vitest.config.ts` の `cacheDir` を隔離コピー内 `.vite-cache` に設定した。

| 実行 | 結果 |
|---|---|
| `npm run typecheck` | exit 0 |
| 全ユニット `vitest run tests/unit` | exit 0、61 files / 1,762 tests passed |
| `npm run build -- --configLoader runner` | exit 0 |
| 全 `vitest run`（追加確認） | exit 1、69 files passed / 7 failed、2,170 passed / 39 failed。生成済みの無視対象 ITF artifacts がarchiveに含まれず、`artifacts/poc.itf.json` 等の ENOENT とMBT mutation検証失敗を含む。受入判定には全ユニットスイートの成功を使用。 |

`npm test` は `pretest` で形式シミュレーションとITF生成を起動するため実行せず、依頼にある代替として全ユニットスイートを実行した。

## 後片付け

- 作成した `/private/tmp/m6a-luna.oYaRX3` は削除済み（残存0）。
- OS `TMPDIR` の `SANY*` 件数は監査前 1,134、監査後 1,134（差分 +0）。この監査では形式シミュレーションを実行していない。
- 作業ツリーの監査レポート作成前状態は clean。最終的な差分対象は本レポートだけ。
