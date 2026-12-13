# タスク仕様書: M14-WP6 — 盤面主役UX刷新（案1）・2ステップ導入・ボドゲ記号化・AssetPack統合

- **タスクID**: `M14-WP6`
- **目的**: [`docs/spec/ux-redesign-and-wireframes.md`](../../spec/ux-redesign-and-wireframes.md) に基づき、UI を「フルキャンバス盤面（100dvh 1画面）＋フローティングHUD＋選択時コンテキスト・ボトムドック型」へ刷新し、2ステップ導入（群島セレクト→選択島セットアップ）、5層 Z-order ボドゲ記号化、島ごとの `FlavorDefinition`、`AssetPackManifest`（SVG自動フォールバック）、霧非漏洩予測を実装する。
- **参照正式仕様**:
  - `docs/spec/ux-redesign-and-wireframes.md`（§§3〜4）
  - `docs/spec/archipelago-flavor-and-islands.md`（§§3〜7）
  - `docs/spec/asset-production-spec.md`（§2.1）
  - `docs/m14-extension-roadmap.md`（§§4.4, 4.6）
- **依存タスク**: `M14-WP0`, `M14-WP1`, `M14-WP4`（数値確定後に WP-5 反映も再確認）
- **実装担当モデル**: Claude Sonnet 5.5 (`--model sonnet`)
- **変更対象**:
  - `src/web/flavors/{classic-mediterranean,astral-sanctuary,ferro-cogs,spore-veins,index}.ts`（純粋フレーバーデータ：島名、世界観、文明称号/紋章/伝承、技術/施設/資源/三択文言、ルールガイド、エピローグ、CSSテーマトークン、BGMプリセット）
  - `src/web/asset-pack.ts`（静的 TS 定義の `AssetPackManifest` / `AssetSlotEntry` with `bounds`, `anchor`, `camera: "top_down" | "oblique_35"`、`fetch(` 不使用、未生成スロットの SVG フォールバック）
  - `src/web/{controller,board,main,audio,messages,effects,focus,keyboard}.ts` & `index.html`
  - `tests/unit/web-*.test.ts`

## 必須要件
1. **2ステップ導入フロー**：Step 1 群島セレクト画面 (`#archipelago-screen`：3島カード＋互換アーカイブ `classic_mediterranean` 切替) → Step 2 選択島セットアップ画面 (`#island-setup-screen`：選んだ島固有5文明＋モード＋AI傾向、他島文明混在不可、1クリックで Step 1 へ戻る) → 本編 100dvh 1画面。
2. **案1 レイアウト＆占有率目標**：
   - `1280×800`: 縦スクロールなし (`scrollHeight <= innerHeight`)、指標A 通常 `>= 82%` / 選択 `>= 75%`、指標B（`fit` 既定）`>= 60%` ＆ 全36ヘクス100%非クリップ。
   - `390×844`: 横はみ出し `0px`、指標A 通常 `>= 75%` / 選択 `>= 60%`、指標B（`fit` 既定）`>= 35%` ＆ 全36ヘクス100%非クリップ、全操作/開示要素 `>= 44×44px`。
3. **盤面記号化＆5層 Z-order**：全ヘクス5〜6行文字の常時描画を撤廃。①地形/特徴 → ②A実線青枠/B破線赤枠＋道路パス → ③資源・施設小型バッジ・首都 → ④陣営台座（A円/B菱形）＋駒画像(or SVG)＋HPセグメント＋未行動ハロー → ⑤霧/記憶（`Unexplored` は画像非描画・霧のみ、`Explored` は減彩＋小「記憶」印）＋予定領有リング＆小旗＋緑回復点滅＋攻撃プレビュー/撃破バッジ。
4. **霧非漏洩予測（B-04）**：盤面マーカーもボトムドック内訳（`BreakdownEntry[]`）もすべて `PlayerObservation`＋`PublicRulesetView` 経由の `predictObserved*` のみを使用し、真状態 `EngineState` の秘密フィールドへ直接触れないこと。`hasHiddenUncertainty` で「？」/範囲表記。
5. **折りたたみ開発者メニュー (`⚙`) & テスト移行**：
   - `tests/unit/web-m5a-fog.test.ts`（霧非漏洩・AI手番操作禁止・遺跡キュー秘匿）と `tests/unit/web-boundary.test.ts`（再帰走査純粋性・音声 `audio.ts` 隔離・`sim` 非参照・`fetch(` 禁止・`PlayerObservation` 境界）は厳格維持・強化する。
   - 旧5セクション固定や旧タイル内文字に依存していた UI テスト（`web-board.test.ts`, `web-m6a-ui.test.ts`, `web-m11-ui.test.ts` 等）は新UX契約テストへ計画更新する。
