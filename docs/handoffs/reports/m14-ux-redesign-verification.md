# M14 WP-6 Option 1 UX刷新 実ブラウザ検証レポート（M14-A3 Stage 1 是正反映版）

- **検証日**: 2026-12-15
- **対象ブランチ / コミット**: `m14`
  - 計測・全要素寸法対象（CSS・DOM最終版）: `3594b7b`（Sol #1〜#7・Luna #1 是正）
  - 論理1行追加後の最新ヘッド: `8d5e419`（`main.ts` `#view-mode` 切替時 `clearToastUi()` 修正のみ、CSS/HTML/レイアウト変更なし、`b15f576b` で `#view-mode` トースト消去・`#board > svg` 外接・36/36非遮蔽・エラー0を再確認）
- **参照仕様**: `docs/spec/ux-redesign-and-wireframes.md`（§3.2・§4.2・`M14-D10` 反映済み）/ `docs/decisions/decision-log.md` / `docs/handoffs/reports/m14-ux-baseline.md`
- **コンソールエラー / ページ例外**: 全実ブラウザ検証を通じて **0件**

---

## 1. 同一条件ベースライン比較表（`classic_mediterranean` / `grid6x6_hex` / `http://localhost:5174/` / 既定 `fit`）

※ 指標の分母はビューポート面積（Desktop `1280×800 = 1,024,000 px²`、Mobile `390×844 = 329,160 px²`）。  
※ **指標 A（非遮蔽ステージ占有率）**: `#board-stage` の可視面積から `#stage-top`・`.bar-panels`・`.bar-zoom`・`#zoom-status`・`.bar-turn`・`#context-dock`・`#toast-log` 等の表示中フローティング要素の 2D 幾何和集合を引いた非遮蔽面積 ÷ ビューポート面積（= `100% - 全UI遮蔽和集合率`）。  
※ **指標 B（実効非クリップSVG面積率）**: 厳密に **`#board > svg` 要素自体の外接矩形**（Mobile でもラッパー `#board` `390×716` ではなく `#board > svg` `390×332`）の非クリップ・非遮蔽面積 ÷ ビューポート面積。

| 画面サイズ | 状態 | 指標 A（目標） | 指標 B `#board > svg`（目標） | 全36ヘクス可視 | オーバーフロー / `< 44px` |
|---|---|---:|---:|---|---|
| **Desktop `1280×800`** | 刷新前 `100%` 既定 | 44.44% | 42.99% | **不可**（右267・下236クリップ） | `scrollHeight=4283px` |
| **Desktop `1280×800`** | 刷新前 `#zoom-fit` (`約73%`) | 44.44% | 41.61% | 0/36クリップ（下半分偏り） | `scrollHeight=4283px` |
| **Desktop `1280×800`** | **State A: 未選択・トースト表示中** (`3594b7b`) | **89.96%**（`>=82%`） | **65.36%**（`>=60%`, 生65.49%） | **36/36 非クリップ・36/36 非遮蔽** | **縦/横 0px** |
| **Desktop `1280×800`** | **State B: 通常・未選択・トースト非表示** (`3594b7b`) | **91.07%**（`>=82%`） | **65.36%**（`>=60%`） | **36/36 非クリップ・36/36 非遮蔽** | **縦/横 0px** |
| **Desktop `1280×800`** | **State C: 選択時・トースト非表示** (`3594b7b` / `8d5e419`) | **82.77%**（`>=75%`） | **64.59%**（`>=60%`） | **36/36 非クリップ・36/36 非遮蔽** | **縦/横 0px** |
| **Desktop `1280×800`** | **State C+: 選択時＋トースト表示中** (`3594b7b`) | **81.66%**（`>=75%`） | **64.44%**（`>=60%`） | **36/36 非クリップ・36/36 非遮蔽** | **縦/横 0px・`#30`/`#31`非重複** |
| **Mobile `390×844`** | 刷新前 `100%` 既定 | 52.52% | 49.70% / 51.43% | **不可**（33〜36クリップ） | `+417px`溢出・2件 `<44px` |
| **Mobile `390×844`** | 刷新前 `#zoom-fit` (`約33%`) | 27.84% | 23.93% | 0/36クリップ | ヘッダ縦積で下押し |
| **Mobile `390×844`** | **State A: 未選択・トースト表示中** (`3594b7b`) | **77.28%**（`>=75%`） | **39.34%**（`>=35%`, `390×332`） | **36/36 非クリップ・36/36 非遮蔽** | **縦/横 0px** |
| **Mobile `390×844`** | **State B: 通常・未選択・トースト非表示** (`3594b7b`) | **82.28%**（`>=75%`） | **39.34%**（`>=35%`） | **36/36 非クリップ・36/36 非遮蔽** | **縦/横 0px・0/11 `<44px`** |
| **Mobile `390×844`** | **State C: 選択時・ボトムドック展開** (`3594b7b`) | **67.59%**（`>=60%`） | **39.34%**（`>=35%`） | **36/36 非クリップ・36/36 非遮蔽** | **縦/横 0px・0/15 `<44px`** |

---

## 2. 要素別実測矩形（`3594b7b`・`classic_mediterranean` / `grid6x6_hex`）

### Desktop `1280×800`
- `#board-stage`: `{x: 0, y: 44, width: 1280, height: 756}`
- `#board > svg`: 未選択 `{x: 196.5, y: 44, width: 887, height: 756}` ／ 選択時 `{x: 144.5, y: 44, width: 887, height: 756}`（`8d5e419` 再確認時は `{x: 145.33, y: 44, width: 887, height: 756}`）
- `#top-bar`: `{x: 0, y: 0, width: 1280, height: 44}`（内包 `#goal-strip`: `{x: 705.47, y: 0, width: 424.53, height: 44}`）
- `#stage-top`: `{x: 12, y: 54, width: 152, height: 48.89}`
- `.bar-panels`: `{x: 1097, y: 54, width: 171, height: 44}`
- `#context-dock`（選択時のみ）: `{x: 1020, y: 108, width: 248, height: 342.44}`（`.bar-panels` 下端 `y=98` から `10px` 下方、最右ヘクスとも非重複）
- `#toast-log`（表示時）: `{x: 12, y: 637.25, width: 152, height: 74.75}`（`#30` 左端 `x=237.56` と `73.56px` 離間、`#zoom-status` `y=719.5` と `7.5px` 離間、`.bar-zoom` `y=744` と `32px` 離間）
- `#zoom-status`: `{x: 12, y: 719.5, width: 166.89, height: 20.5}`／`.bar-zoom`: `{x: 12, y: 744, width: 214.70, height: 44}`／`.bar-turn`: `{x: 1101.52, y: 744, width: 166.48, height: 44}`

### Mobile `390×844`
- `#board-stage`: `{x: 0, y: 72, width: 390, height: 716}`
- `#board > svg`: `{x: 0, y: 264, width: 390, height: 332}`（面積 `129,480 px² = 39.34%`、36ヘクス `<polygon>` 外接 `{x: 12.9, y: 276.69, width: 364.21, height: 306.63}`）
- `#top-bar`: `{x: 0, y: 0, width: 390, height: 44}`／`#goal-strip`: `{x: 0, y: 44, width: 390, height: 28}`／`#stage-top`: `{x: 8, y: 80, width: 374, height: 22.5}`
- `#toast-log`（State A 表示時）: `{x: 8, y: 162, width: 374, height: 44}`（下端 `y=206 < 264` で `#board > svg` と非重複）
- `#context-dock`（State C 選択時）: `{x: 0, y: 664, width: 390, height: 124}`（ヘクス下端 `y=583.31` と `80.69px` 離間）
- `#bottom-action-bar`: `{x: 0, y: 788, width: 390, height: 56}`

---

## 3. Mobile `390×844` 全露出要素タップ寸法・操作耐性・アクセシビリティ検証

- **全画面・全ドロワーのタップ領域（`< 44×44px` 件数 = 0件）**:
  - `#archipelago-screen`: **0 / 5件**（`#archipelago-rules` `106.47×44`、3島カード `356×471.38`、アーカイブ `356×280`）
  - `#island-setup-screen`: **0 / 18件**（`#island-back` `111.5×44`、対戦モードピル `h=44`、文明カード10枚 `173×138.34..141.14`、`#setup-ai-profile` `136.56×44`、`#setup-rules` `106.47×48`、`#island-start` `125.2×48`）
  - 本編（通常 / 選択時）: **0 / 11件**・**0 / 15件**（上端3icon・下端ズーム3・パネル3・`#recruit` `46.44×44`・`#end-turn` `54×44`・ドック4ボタン `88.5×44`・36ヘクス `54.12×62.51`）
  - `#settings-menu`＋`#audio-menu` 展開時: **0 / 8件**（`294×44`, `44×44`, `120×44`, `59.08×44`）
  - **`#dev-drawer`＋「プレイメモ（開発・検証用）」`<details>` 展開時**: **0 / 21件**（外側見出し `338×44`, `#dev-close` `58×44`, select群 `h=44`, checkbox群 `44×44`, `#ai-step` `106.86×44`, `#ai-run-turn` `97.98×44`, **内側の「プレイメモ」`<summary>` `338×44`**, `#memo-fields` textarea 4件 `338×58.5`, `#memo-copy` `202.23×44`）
- **キーボード全系統（Desktop `05c74bf9`）**:
  - `ArrowRight`/`Down`/`Left`/`Up`、`WASD`（`w`/`a`/`s`/`d`）、`QEZC`（`q`/`e`/`z`/`c`）の3系統すべてでフォーカス中タイルと `#tile-detail h3` が正しく移動。
  - `Space` / `Enter` で自軍ユニット選択、`Escape` で選択解除・ドック収納・矢印移動再開、および `#open-tech` → `#tech-modal` 開 → `Escape` 閉じ時に `#open-tech` へフォーカス復帰（`#open-tech:focus`）を確認。
- **連打耐性**: Desktop で `#end-turn` をマウス高速3連打しても、即座に `disabled` 化されて1ターン（`T2 -> T3`）だけ正規進行し二重スキップ・例外ゼロ。Mobile でも選択・解除トグルと `#end-turn` 連打で1ターンのみ進行・例外ゼロ。
- **視点切替トースト消去（`8d5e419`・`b15f576b`）**: 開始直後に `#toast-log`（`"ターン1 島「古典地中海（M10基準）」で出陣した。最初から始める"`）が表示された状態から `#view-mode` を `"active" -> "God"` および `"God" -> "A"` へ切り替えると、両方とも即座に `hidden=""` / `isVisible() === false` / `textContent === ""` となり `#fx-layer > * === 0` を実ブラウザで確認。
- **`prefers-reduced-motion: reduce`**: 使用した `webview_browser` ハーネスは `page.emulateMedia()` API をサポートしていないためブラウザ側の動的エミュレーション測定は未実施（制約として明記）。ただし `index.html` の `@media (prefers-reduced-motion: reduce)` で `.fx-ripple`/`.fx-clash`/`.fx-defeat`/`.fx-float`/`.fx-line`（`0.01ms`）、`.fx-blink`/`.fx-pulse`/`.unit-halo`/`.plan-ring`/`.heal-seg`/`button.fx-pulse`（`animation: none`）、`.turn-banner`/`button`/`#board > svg`（`transition: none`）を直接定義し、`tests/unit/web-m14-ux.test.ts` の契約テストおよび `main.ts` `isReducedMotion()` 分岐で確認している。

---

## 4. 意図的な軽微仕様差異（採用仕様書 `ux-redesign-and-wireframes.md` 整合済み）

1. **Desktop `>= 1100px` 選択時コンテキストドック右余白配置（`M14-D10`）**: `ux-redesign-and-wireframes.md` §§3.2・4.2 および `decision-log.md` `M14-D10` に正式反映済み（下端中央ドックでは最下段ヘクス `#30..#35` 遮蔽と縦クリップを避けられないため、`>= 1100px` のみ盤面 `-52px` シフト＋右余白縦ドックとし `<= 1099px` は下端配置を維持）。
2. **`#restart` / `#back-to-archipelago` の ⚙ 設定メニュー内配置**: 保護テスト `tests/unit/web-m5b-ai.test.ts` が `#restart` のHTML順を `#zoom-fit` より前と要求するため。
3. **`#hint` / `#rejection` の `#stage-top` 常時可視維持・`#fog-enabled` ID 維持**: 無効操作理由のプレイヤー視認性確保および保護テスト `tests/unit/web-m5a-fog.test.ts` / `web-m5b-ai.test.ts` の DOM 契約維持（島対戦時は `disabled=true` ＋固定理由ツールチップ付与）。

---

## 5. 自動テスト・監査証拠リンク

- **自動テスト (`8d5e419`)**:
  - 保護パス (`src/core/`, `src/sim/`, `formal/`, `tests/mbt/`, `web-m5a-fog.test.ts`, `web-m5b-ai.test.ts`, `web-m5c-ruins-choice.test.ts`, `web-controller.test.ts`): `git diff --quiet` 変更 0
  - `npm run typecheck` exit 0 / `npm run build` exit 0 (46 modules, 50ms)
  - `npx vitest run --maxWorkers=2 --testTimeout=15000 --reporter=dot`: **Test Files 106 passed (106) / Tests 3,562 passed (3,562)**
- **`BROWSER_HOST_FACTS` 検証済みスクリーンショット**:
  - Desktop `1280×800` (`3594b7b` `spore_veins` 選択時＋`#toast-log`表示): `/Users/aoitan/.gemini/antigravity/brain/b9911f2e-dd03-4cc9-8f56-4d1225369df8/browser_evidence/05c74bf9-650c-4705-b805-9dde8f3a7d17/final_step_43.png`
  - Desktop `1280×800` (`8d5e419` `#view-mode` 切替後トースト消去・選択時): `/Users/aoitan/.gemini/antigravity/brain/b9911f2e-dd03-4cc9-8f56-4d1225369df8/browser_evidence/b15f576b-1bcc-45b0-810c-2c87eb6159a9/final_step_20.png`
  - Mobile `390×844` (`3594b7b` `spore_veins` 選択時): `/Users/aoitan/.gemini/antigravity/brain/b9911f2e-dd03-4cc9-8f56-4d1225369df8/browser_evidence/ab95b153-9a29-44ed-b0eb-8857cddbf781/final_step_20.png`
