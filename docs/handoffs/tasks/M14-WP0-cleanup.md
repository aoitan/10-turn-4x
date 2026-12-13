# タスク仕様書: M14-WP0 — 手元試作の整理と配布衛生確立

- **タスクID**: `M14-WP0`
- **目的**: 手元に存在する未コミット試作（`public/assets/resources/` 内の原本混在）を [`docs/spec/asset-production-spec.md`](../../spec/asset-production-spec.md) §3 Stage 4 の配布衛生規約に従って整理し、クリーンなベースラインコミットを作る。
- **参照正式仕様**: `docs/spec/asset-production-spec.md` §§1.2, 3 Stage 4、`docs/decisions/open-questions.md` `M14-Q05`
- **依存タスク**: なし（`M14-A0` 第4次仕様修正反映済み、Codex復旧待ちのため案A先行実施）
- **実装担当モデル**: Claude Sonnet 5.5 (`--model sonnet`)
- **変更対象**:
  - `public/assets/resources/{grain,iron,ore}/*` → `art/classic_mediterranean/resource_{grain,iron,ore}/` へ原本移動
  - 縮小済み `sprite.png` → `public/assets/packs/classic_mediterranean/resource_{grain,iron,ore}.png` へ移動
  - `public/assets/resources/` ディレクトリ削除
  - `src/web/board.ts` の `RESOURCE_SPRITE_HREF` を `./assets/packs/classic_mediterranean/resource_{grain,iron,ore}.png` へ更新（WP-6 で `AssetPackManifest` 統合するまでの暫定整合）
- **禁止事項**:
  - `src/core/`, `formal/`, `tests/` は変更しないこと。
  - `public/` 配下に `image.png`, `image_small.png`, `sheet.png`, `on_tile.png`, `manifest.json`, `civ_mask.png`, ダウンロード URL, トークンを一切残さないこと。
- **完了条件 & 検証**:
  1. `public/` 内の全ファイルが `public/assets/packs/classic_mediterranean/resource_{grain,iron,ore}.png` のみであること。
  2. `art/classic_mediterranean/resource_{grain,iron,ore}/` に原本一式（`image.png`, `image_small.png`, `manifest.json`, `sheet.png`, および存在するなら `on_tile.png`）が保管されていること。
  3. `npm run typecheck && npm run build && npx vitest run` がエラー・スキップなしで全通過すること。
