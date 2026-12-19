# M14 WP-8 アセット制作・決定論加工・品質検査・3島比較レポート

- **作成日**: 2026-12-15
- **対象ブランチ / 対象範囲**: `m14`（WP-8 原本制作＋Stage 2 加工・検査・Web統合・3島同条件ブラウザ比較）
- **参照仕様**: `docs/spec/asset-production-spec.md` / `docs/handoffs/tasks/M14-WP8-asset-scripts.md`

---

## 1. 制作規模・配布構成・ライセンス来歴

- **対象パック（3島）**: `astral_sanctuary`, `ferro_cogs`, `spore_veins`
- **必須スロット数**: 3島 × 13種 ＝ **39 必須スロット**（＋ 踏破済み遺跡 `feature.ruins_explored` に減彩版 `feature_ruins_memory.png` を各島へ静的割当、合計 42 スロット登録）
- **生成・配布ファイル数 (`public/assets/packs/`)**:
  - 新3島合計: **84 ファイル**（1島あたり `pack.json` 1本 ＋ PNG 27本＝28ファイル：通常 13本、`_memory.png` 10本、`_civ_a.png` / `_civ_b.png` 各2本）
  - 互換 `classic_mediterranean`: 既存資源 PNG 3本（`resource_{grain,iron,ore}.png`）無変更維持
  - **`public/` 全体ファイル数**: **`87` ファイル**（`scripts/assets/verify-packs.mjs` 実測、最大 PNG **`74,447 bytes`** `<= 80KB`）
- **ライセンス監査（`art/<packId>/<slot>/manifest.json` 全39件）**:
  - 使用モデル（`Z-Image Turbo INT8`, `Z-Image-Turbo-Fun-Controlnet-Union-2.1-lite`, `FLUX.2 klein 4B fp8` 等）は **39/39 件すべて `Apache-2.0`**。
- **自動 VLM `verdict` 内訳と採択判断**:
  - `accepted`: **28 件**
  - `REJECTED - do not ship`（VLM `recognizable` 等の厳格ラベル不一致）: **11 件**（3島共通 `unit_default` ×3、`astral_sanctuary/facility_science`、`ferro_cogs/{feature_forest,feature_ruins,icon_island_badge}`、`spore_veins/{facility_economic,feature_forest,feature_hill,resource_slot_1}`）
  - これら 11 件はいずれも `no_text=ok`・`not_cut_off=ok`・`background=ok`・透過正常であり、`art/<packId>/contact-sheet{,-gray}.png` および実ブラウザ盤面（`1280×800`）での人手・視覚検査により意図モチーフ・可読性・透過品質を満たすことを確認して本番採用した。

---

## 2. 決定論的加工・品質検査・外部ブロッカー記録

1. **決定論的加工 (`scripts/assets/process-pack.py` / `scripts/assets/process-pack.mjs`)**:
   - 原本 `art/<packId>/<slot>/image.png` を透明余白トリム後、`LANCZOS` リサイズ（`terrain_mountain` 長辺 `200px`、`unit`/`capital`/`facility`/`feature`/`resource` 長辺 `144px`、`icon_island_badge` 長辺 `112px`、RGBA 維持）。`terrain_mountain` は当初目安の `320px`/`288px` では RGBA PNG が `87〜145KB` となり `<= 80KB` 上限を超過するため、`200px`（SVG 表示 `110×98` に対し約 1.8x 解像度・最大 `74,447 bytes <= 80KB`）へ調整した。
   - 暗色テーマ視認性強化：`ferro_cogs`・`spore_veins` の地形以外（`unit` / `facility` / `icon`）へ 1px 半透明ライト縁取り（`rgba(245, 248, 255, 115)`）を決定論適用。
   - 記憶マス差分（`*_memory.png`）：彩度 30%・明度 68% 変換（透過維持）。
   - 陣営別着色（`unit_default`, `capital`）：`civ_mask.png` 輝度マスクと赤系ピクセル判定を組み合わせ、陰影を保持した `civ_a`（青 `[59, 130, 246]`）・`civ_b`（赤 `[217, 72, 72]`）を生成。
   - 確認用一覧画像 `art/<packId>/contact-sheet.png` および `contact-sheet-gray.png` を 3 部構成（`bounds` 準拠 2x 盤面比例行・`0.38x` モバイル縮小＋3x 拡大帯・詳細バリアント一覧）で出力。`.gitignore` に `/art/` を追加し `git ls-files art` = 0 件を確認（既存 `public/assets/packs/classic_mediterranean/*.png` およびローカル `art/` 原本は無傷維持）。
2. **配布衛生・品質自動検査 (`scripts/assets/verify-packs.mjs`)**:
   - **純 Node 実装**（外部 Python/Pillow 不要、`node:zlib` で全 84 PNG の `IHDR` RGBA 判定・全スキャンラインフィルタ復元後のアルファ極値 `[aMin, aMax]` 検証・`tEXt`/`zTXt`/`iTXt` 補助チャンク内の禁止文字列検査・`civ_a !== civ_b` 検証を実施、`--pack <id>` / `--all` 対応）。
   - `public/` 配下全 87 ファイルについて `.png`/`.json` 拡張子ホワイトリスト、禁止ファイル（`image.png`, `image_small.png`, `sheet.png`, `on_tile.png`, `civ_mask.png`, `manifest.json`, `request.json`, `contact-sheet*.png`）、禁止文字列が **0 件** であること、`asset-pack.ts` の動的インポート全参照先実在・寸法一致・`Apache-2.0` を確認済み（exit 0）。
3. **`WP-7` 外部ブロッカー（`M14-Q03`）記録**:
   - 現行アセットファクトリーは `oblique_35` カメラ固定出力であり、真上/高俯瞰 `top_down` および拡張 `style` が未対応のため、本制作では全 39 スロット（＋既存 3 資源）を `camera: "oblique_35"` として統一統合した。
   - 将来 `top_down` 対応後に再生成する場合は `art/<packId>/<slot>/request.json` のパラメータをベースに再生成し、`node scripts/assets/process-pack.mjs && node scripts/assets/verify-packs.mjs` を再実行するだけで差し替えできる（`process-pack.py` / `verify-packs.mjs` / `asset-pack.ts` の `camera` / 寸法・`anchor` 同期手順を含め `docs/guides/creating-a-new-island.md` §5 に記載）。

---

## 3. 3島同条件 (`1280×800`) 比較・複数施設同時表示・モバイル (`390×844`) 実ブラウザ検証

同一条件（ビューポート `1280×800`・保存証拠 PNG 解像度 `1024×640` [ハーネス 0.8x 縮小仕様]・Step 1→Step 2 `出陣する`→`A0` を `#2`→`#8` へ 1 歩移動した State C 右ドック展開状態、`http://localhost:5174/`）で 3 島を検証した。全島とも `HTTP >= 400` 0件（各島 10 本の `/assets/packs/` PNG リクエストが全件 HTTP `200`）・コンソールエラー 0件・オーバーフロー 0px・SVG 内 `<image>` 8件描画・**`36/36` ヘクス非クリップ・`36/36` 非遮蔽**（`#board > svg` `{146.5, 44, 887, 756}` → **指標 B `65.49%`**、左右余白離間 `+15.38px`、`ferro_cogs` 実測指標 A **`83.18%`**）。

| 島 | 確認サブエージェント / 証跡スクリーンショット (`BROWSER_HOST_FACTS`) | TopBar バッジ / 盤面描画確認 | 目視ビジュアル評価 |
|---|---|---|---|
| **島1 `astral_sanctuary`**（星冠の白亜神域） | `6d195476` (`Step 1` 3島 `.island-badge-img` `26×26px` 全読込含む)<br>`/Users/aoitan/.gemini/antigravity/brain/b9911f2e-dd03-4cc9-8f56-4d1225369df8/browser_evidence/6d195476-e0f1-4eb6-989a-3aa9ca9d30b6/final_step_14.png` (`1024×640` PNG) | TopBar `22×22px` 表示 / SVG `<image>` 8件 (`unit_default_civ_a`, `capital_civ_a/b`, `resource_slot_2`, `feature_forest/ruins`)・HTTP `200`・`36/36` 非遮蔽 | 白亜大理石と金装飾の統一画風、青A円台座/赤B菱形記憶首都の識別が明瞭、HPバー・`歩`・`移:3` ラベルとの重なりなし |
| **島2 `ferro_cogs`**（黒煙の歯車要塞島） | `f9d62b14`<br>`/Users/aoitan/.gemini/antigravity/brain/b9911f2e-dd03-4cc9-8f56-4d1225369df8/browser_evidence/f9d62b14-89ec-4c64-8d28-8878fc53116a/final_step_14.png` (`1024×640` PNG) | TopBar `22×22px` 表示 / SVG `<image>` 8件・HTTP `200`・指標 A **`83.18%`** / 指標 B **`65.49%`**・`36/36` 非遮蔽 | 煤鉄・真鍮歯車・溶鋼炉・鉄樹の重工業画風、1px ライト縁取りにより暗色盤面でも輪郭鮮明、1回道路化の鉄橋線とも非干渉 |
| **島3 `spore_veins`**（胞子回廊の菌糸島） | `b410914e`<br>`/Users/aoitan/.gemini/antigravity/brain/b9911f2e-dd03-4cc9-8f56-4d1225369df8/browser_evidence/b410914e-dc86-4b83-a249-55e0aa0fa962/final_step_12.png` (`1024×640` PNG) | TopBar `22×22px` 表示 / SVG `<image>` 8件・HTTP `200`・`36/36` 非遮蔽 | 蛍光青緑・紫・金茸の発光有機画風で前2島と明確差別化、菌糸胞子森・菌核遺跡・記憶赤傘首都と文字/UIの視認性良好 |

### 追加実機確認（複数施設同時描画・未探索敵シルエット非漏洩・モバイル `390×844`）

| 検証項目 | 確認サブエージェント / 証跡 (`BROWSER_HOST_FACTS`) | 実測結果 |
|---|---|---|
| **施設3種同時表示＋未探索ユニット非漏洩 (`1280×800`)** (`ferro_cogs` Turn 4) | `f588aee1`<br>`/Users/aoitan/.gemini/antigravity/brain/b9911f2e-dd03-4cc9-8f56-4d1225369df8/browser_evidence/f588aee1-7335-4211-91e8-58c48888abd1/final_step_45.png` (`1024×640` PNG) | `#1` 経済施設・`#6` 科学施設・`#4` 防衛施設を含む SVG `<image>` 17件（12種ユニーク PNG）が同時描画・全件 HTTP `200`・`zeroSizedImages=0`。未探索 `#17` の敵部隊 `B1` は白抜き SVG シルエットのみ（`<image>` 非漏洩）。`36/36` ヘクス非クリップ、HTTP `>=400`・エラー各 0件 |
| **モバイル実機 PNG 表示 (`390×844`)** (`spore_veins` Turn 1) | `53ba8027`<br>`/Users/aoitan/.gemini/antigravity/brain/b9911f2e-dd03-4cc9-8f56-4d1225369df8/browser_evidence/53ba8027-a186-44c4-96f3-68a904748edc/final_step_12.png` (`390×844` 原寸 PNG) | Step 1 全3バッジ `.island-badge-img` `26×26px` 表示、Step 3 SVG `<image>` 8件描画・`36/36` ヘクス非クリップ、縦横オーバーフロー `0px`、`#bottom-action-bar` との重なり `0px`（`192px` 分離）、HTTP `>=400`・エラー各 0件 |

（付記：未探索霧タイルへの `<image>` 非出力は上記ブラウザ実機確認に加え、`tests/unit/web-m14-assets.test.ts` でも 3 島全件に対し自動回帰テスト化済み。）
