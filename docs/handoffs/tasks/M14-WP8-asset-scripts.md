# タスク仕様書: M14-WP8-SCRIPTS — 決定論的画像加工・品質検査スクリプト・39素材登録

- **タスクID**: `M14-WP8-SCRIPTS`
- **目的**: `art/<packId>/<slot>/` に保存済みの全39必須スロット原本（3島×13種）を決定論的に加工・品質検査して `public/assets/packs/<packId>/` へ配布配置し、`src/web/asset-pack.ts` へ登録する。
- **参照正式仕様**: `docs/spec/asset-production-spec.md`（§§2.1, 3 Stage 3〜4, 4）
- **依存タスク**: `M14-WP6`（および39素材の `art/` 保存完了）
- **実装担当モデル**: Claude Sonnet 5.5 (`--model sonnet`)
- **変更対象**:
  - `scripts/assets/process-pack.mjs`（または Python Pillow 呼び出しラッパー。macOS 環境の `python3` PIL / `sips` 等を確認して利用可能な決定論画像加工を使用）
  - `scripts/assets/verify-packs.mjs`
  - `public/assets/packs/{astral_sanctuary,ferro_cogs,spore_veins}/`（`pack.json`, `*.png`）
  - `src/web/asset-pack.ts`

## スクリプト仕様
1. **`scripts/assets/process-pack.mjs`**:
   - 各スロットの `image.png`（約1000px RGBA）を、表示 `size_px` の **3〜4倍**（`unit`/`facility` は `144px` 前後、`terrain` は **長辺 `200px`**、`icon` は `112px` 前後）へ高品質縮小 → `sprite.png`。
   - **terrain を `200px` とした実測理由**: 当初想定の `320px` / `288px` では RGBA PNG が `87〜145KB` となり `<= 80KB` 上限を超過した。`200px` なら SVG 表示 `110x98` に対し約 1.8 倍の解像度を保ちつつ、最大 `74.5KB`（`<= 80KB`）に収まったため採用した。
   - 記憶マス用 `memory.png` を決定論的に生成（彩度 30%、明度 68%）。
   - 暗色テーマ視認性向上のため、必要スロット（島2・島3ユニットや暗い資源）へ 1〜2px 半透明ライトアウトラインを任意付与可能。
   - `civ_color: true` スロット（`unit_default`, `capital`）について、`civ_mask.png` と赤色ピクセル判定を組み合わせた正確なマスクで `civ_a.png`（青 `[59, 130, 246]`）と `civ_b.png`（赤 `[217, 72, 72]`）を生成し、`v = max(r,g,b)/215; new = civ_rgb * v` で陰影を保持。
   - 各島ごとに **コンタクトシート（A: `bounds` 準拠の均一倍率ボード比例行 / B: モバイル最小縮尺 `0.38x` 帯と拡大 / C: 全バリアント詳細グリッド）＋グレースケール版** を `art/<packId>/contact-sheet.png` および `art/<packId>/contact-sheet-gray.png` へ出力（配布 `public/` には入れない！）。
2. **`scripts/assets/verify-packs.mjs`**:
   - 全3島 × 13必須スロット（計39スロット）の `sprite.png`（および `civ_color` の `civ_a.png` / `civ_b.png`）の存在・RGBA 透過・ファイルサイズ（`<= 80KB`）・`art/<packId>/<slot>/manifest.json` 内の Apache-2.0 ライセンス存在を自動検証。
   - `public/` 配下全体を再帰走査し、`image.png`, `image_small.png`, `sheet.png`, `on_tile.png`, `civ_mask.png`, `manifest.json`, `request.json`, ダウンロードURL（`https://`）、トークン文字列が **0件** であることを強制検査（1件でもあれば exit 1）。
3. **`src/web/asset-pack.ts` 更新**:
   - 全39必須スロットの `spritePath`, `memorySpritePath`, `civVariants`, `width`, `height`, `anchor`, `bounds`, `camera: "oblique_35"` を静的登録（`fetch(` なし）。
   - 未対応の `style`/`camera: "top_down"` 制約（`WP-7` 外部ブロッカー）をドキュメント記録。
