# M14-A3 独立品質監査ブリーフ（盤面主役UX・実ブラウザ・テスト移行・アセット配布衛生）

- **監査対象**: `index.html`, `src/web/**`, `public/assets/packs/**`, `art/**`, `scripts/assets/**`, `tests/unit/web-*.test.ts`, `docs/handoffs/reports/m14-ux-redesign-verification.md`, `docs/handoffs/reports/m14-asset-qa-report.md`
- **参照基準**: `docs/spec/ux-redesign-and-wireframes.md`, `docs/spec/asset-production-spec.md`, `docs/m14-extension-roadmap.md` §§4.4〜4.6
- **監査担当**: Pass 1 = GPT-6.2 Sol (`-m gpt-6.2-sol`), Pass 2 = GPT-6 Luna (`-m gpt-6-luna`)

## 必須監査観点
1. **UX計測・操作性**: `1280×800`・`390×844` で指標A（Desktop `>=82%/75%`, Mobile `>=75%/60%`）・指標B（Desktop `>=60%`, Mobile `>=35%`, 全36ヘクス100%非クリップ）・横はみ出し `0px`・全操作要素 `>= 44×44px`・2ステップ導入・連打耐性・キーボード操作・コンソールエラー 0 を確認。
2. **霧非漏洩・境界維持**: `web-m5a-fog.test.ts` と `web-boundary.test.ts`（`fetch(` 禁止・`sim` 非参照・音声隔離・`PlayerObservation` 経由描画・`predictObserved*` 非干渉）が弱体化・削除されていないこと。
3. **アセット配布衛生 & ライセンス**: `scripts/assets/verify-packs.mjs` 通過、全39必須スロット実在、`public/` 配下に `image.png`/`sheet.png`/`on_tile.png`/`civ_mask.png`/`manifest.json`/`request.json`/ダウンロードURL/トークンが 0 件、`art/` にライセンス来歴完備。
