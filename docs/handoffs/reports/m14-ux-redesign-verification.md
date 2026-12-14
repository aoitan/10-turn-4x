# M14 WP-6 Option 1 UX刷新 実ブラウザ検証レポート（最終版・Sol 第2回再監査是正後）

- **検証日**: 2026-12-15
- **対象ブランチ / コミット**: `m14` — `0de2f1d` ＋ 中間幅下端ドック高さ予約是正（対象テスト `106 files / 3,563 tests` ＋ 実ブラウザ `73696976` 実測後コミット）
  - 補足：Mobile 基本3状態・Desktop `State A/B`・3系統キーボード/連打は `3594b7b`（`1280×800`・`390×844`）、Desktop `>= 1260px` 右ドック下限・Mobile 全6モーダルは `0de2f1d`（`e1f830f8`・`7fa568ec`）、中間幅 `901–1259px` 下端ドック高さ予約・2段HUD非重なり・`1260×800` 境界回帰は最新コード（`73696976`）で実測した。
- **参照仕様**: `docs/spec/ux-redesign-and-wireframes.md`（§3.1・§3.2・§4.2・§4.3 `B-04`・`M14-D10`・`M14-D11` 反映済み）/ `docs/decisions/decision-log.md` / `docs/handoffs/reports/m14-ux-baseline.md`
- **コンソール / ページ / ネットワークエラー**: 全実ブラウザ検証を通じて **0件**

---

## 1. 同一条件ベースライン比較表（`classic_mediterranean` / `grid6x6_hex` / `http://localhost:5174/` / 既定 `fit`）

※ 指標の分母はビューポート面積（`1280×800 = 1,024,000 px²`、`1260×800 = 1,008,000 px²`、`390×844 = 329,160 px²`）。
※ **指標 A（非遮蔽ステージ占有率）**: `#board-stage` の可視面積から表示中フローティングHUD/バー/ドック/トーストの 2D 幾何和集合を引いた割合。
※ **指標 B（仕様 §3.1 定義：非クリップ `#board > svg` 外接矩形面積率）**: 厳密に **`#board > svg` 要素自体の外接矩形のビューポート内非クリップ面積** ÷ ビューポート面積。参考として UI 重なりも引いた **UI非遮蔽正味面積率** を並記する（Desktop `>= 60%`、Mobile `>= 35%` に対して両数値とも基準達成）。

| 画面サイズ | 版 / 状態 | 指標 A（目標） | 指標 B 仕様定義: 非クリップ `#board > svg`（目標） | 参考: UI非遮蔽 `#board > svg` 正味 | 全36ヘクス可視 | オーバーフロー / `< 44px` |
|---|---|---:|---:|---:|---|---|
| **Desktop `1280×800`** | 刷新前 `100%` 既定 | 44.44% | 42.99% | — | **不可**（右267・下236クリップ） | `scrollHeight=4283px` |
| **Desktop `1280×800`** | 刷新前 `#zoom-fit` (`約73%`) | 44.44% | 41.61% | — | 0/36クリップ（下半分偏り） | `scrollHeight=4283px` |
| **Desktop `1280×800`** | **State A: 未選択・トースト表示中** (`3594b7b`) | **89.96%**（`>=82%`） | **65.49%**（`670,572 px²`, `>=60%`） | **65.36%** | **36/36 非クリップ・36/36 非遮蔽** | **縦/横 0px** |
| **Desktop `1280×800`** | **State B: 通常・未選択・トースト非表示** (`3594b7b`) | **91.07%**（`>=82%`） | **65.49%**（`>=60%`） | **65.36%** | **36/36 非クリップ・36/36 非遮蔽** | **縦/横 0px** |
| **Desktop `1280×800`** | **State C: 選択時・トースト非表示** (`3594b7b`) | **82.77%**（`>=75%`） | **65.49%**（`>=60%`） | **64.59%** | **36/36 非クリップ・36/36 非遮蔽** | **縦/横 0px** |
| **Desktop `1280×800`** | **State C+: 選択時＋トースト表示中** (`0de2f1d`) | **81.71%**（`>=75%`） | **65.49%**（`670,572.05 px²`, `>=60%`） | **64.46%** | **36/36 非クリップ・36/36 非遮蔽** | **縦/横 0px・両端+15.38px離間** |
| **Desktop `1260×800`** | **適用下限 State C+: 選択時＋トースト** (`0de2f1d`) | **81.51%**（`>=75%`） | **66.53%**（`670,572 / 1,008,000`, `>=60%`） | **64.96%** | **36/36 非クリップ・36/36 非遮蔽** | **縦/横 0px・両端+5.38px離間** |
| **Mobile `390×844`** | 刷新前 `100%` 既定 | 52.52% | 49.70% / 51.43% | — | **不可**（33〜36クリップ） | `+417px`溢出・2件 `<44px` |
| **Mobile `390×844`** | 刷新前 `#zoom-fit` (`約33%`) | 27.84% | 23.93% | — | 0/36クリップ | ヘッダ縦積で下押し |
| **Mobile `390×844`** | **State A: 未選択・トースト表示中** (`3594b7b`) | **77.28%**（`>=75%`） | **39.34%**（`390×332`, `>=35%`） | **39.34%** | **36/36 非クリップ・36/36 非遮蔽** | **縦/横 0px** |
| **Mobile `390×844`** | **State B: 通常・未選択・トースト非表示** (`3594b7b`) | **82.28%**（`>=75%`） | **39.34%**（`390×332`, `>=35%`） | **39.34%** | **36/36 非クリップ・36/36 非遮蔽** | **縦/横 0px・0/11 `<44px`** |
| **Mobile `390×844`** | **State C: 選択時・ボトムドック展開** (`3594b7b`) | **67.59%**（`>=60%`） | **39.34%**（`390×332`, `>=35%`） | **39.34%** | **36/36 非クリップ・36/36 非遮蔽** | **縦/横 0px・0/15 `<44px`** |

補足：中間幅 `901–1259px`（`1100×800` / `1259×800`）では、`data-dock-open="true"` 時に `fitAvailableHeight()` が `ch - 192px`・`padding-bottom: 192px` を予約して全36ヘクスを上側へ逃がす（下端ドック展開時は **`36/36` 非クリップ・`36/36` 非遮蔽**）。詳細矩形は §2 を参照。

---

## 2. 要素別実測矩形（`0de2f1d`・`classic_mediterranean` / `grid6x6_hex`）

### Desktop `1280×800` & `1260×800`（`0de2f1d` State C+ 選択時＋トースト表示中）
- **`1280×800`**:
  - `#board-stage`: `{x: 0, y: 44, w: 1280, h: 756}` ／ `#board > svg`: `{x: 146.56, y: 44, w: 887, h: 756}`
  - `#stage-top`: `{x: 12, y: 54, w: 148, h: 48.89}` ／ `#toast-log`: `{x: 12, y: 637.25, w: 148, h: 74.75}`（最左ヘクス `#0/#12/#24` `minX=175.38` と **`+15.38px` 離間**）
  - `#context-dock`: `{x: 1020, y: 108, w: 248, h: 342.44}`（`.bar-panels` `maxY=98` から `10px` 下方、最右ヘクス `#11/#23/#35` `maxX=1004.62` と **`+15.38px` 離間**）
  - `#zoom-status`: `{x: 12, y: 719.5, w: 166.89, h: 20.5}` ／ `.bar-zoom`: `{x: 12, y: 744, w: 214.70, h: 44}` ／ `.bar-turn`: `{x: 1101.52, y: 744, w: 166.48, h: 44}`
- **`1260×800`（右ドック適用下限、`e1f830f8` & 回帰 `73696976`）**:
  - `#board-stage`: `{x: 0, y: 44, w: 1260, h: 756}` ／ `#board > svg`: `{x: 136.56, y: 44, w: 887, h: 756}`（`73696976`: `{136.5, 44, 887, 756}`、`.bar-panels` `{1077, 54}` と `#goal-strip` `{640.92, 0..44}` は `+10px` 離間）
  - `#stage-top` / `#toast-log`: `maxX=160`（最左ヘクス `minX=165.38` と **`+5.38px` 離間**）
  - `#context-dock`: `{x: 1000, y: 108, w: 248, h: 342.44}`（最右ヘクス `#11/#23/#35` `maxX=994.62` と **`+5.38px` 離間**、`36/36` 非クリップ・`36/36` 非遮蔽）

### 中間幅 `901–1259px` 下端ドック高さ予約（`73696976`・`spore_veins` / `grid6x6_hex`）
- **`1100×800`（2段HUD＋下端ドック下限側）**:
  - **State B（未選択・`約86%`）**: `#hud` `{0, 0, 1100, 72}`、`#goal-strip` `{0, 44, 1100, 28}`、`.bar-panels` `{917, 82, 171, 44}`（`#goal-strip` 下端 `72` と **`+10px` 離間**）、`#board > svg` `{123, 72, 854, 728}`、`36/36` 非クリップ、`0px` オーバーフロー。
  - **State C（A0選択・#8移動＋`#toast-log` 表示中・`約63%`）**: `#board > svg` `{236, 72, 628, 536}`（面積率 指標 A `91.00%` / ドック除き正味 `84.75%`、指標 B `#board > svg` `38.25%`）、`#context-dock` `{230, 650, 640, 86}`、最下段 `#30..#35`（`#33` `{574.54, 486.38..587.14}`）と **`+62.86px` 垂直離間**（`dock.top - svg.bottom = +42px`）、`#stage-top` `{12, 82, 210, 22.5}`・`#toast-log` `{12, 688, 210, 44}`（`maxX=222` で `#context-dock` 左端 `230`・`.bar-zoom` 上端 `744` と非重なり）、**`36/36` 非クリップ・`36/36` 非遮蔽**（移動先 `#3`/`#7` 含む）、縦横オーバーフロー `0px`。
- **`1259×800`（下端ドック上側境界）**:
  - **State B（未選択・`約89%`）**: `#board > svg` `{186, 44, 887, 756}`、`.bar-panels` `{1076, 54, 171, 44}`（`+10px` 下方）、`36/36` 非クリップ、`0px` オーバーフロー。
  - **State C（選択時・`約66%`）**: `#board > svg` `{299, 44, 661, 564}`、`#context-dock` `{309.5, 650, 640, 86}`、最下段 `#33`（`480.07..586.13`）と **`+63.87px` 垂直離間**（`dock.top - svg.bottom = +42px`）、**`36/36` 非クリップ・`36/36` 非遮蔽**、縦横オーバーフロー `0px`。

### Mobile `390×844`
- `#board-stage`: `{x: 0, y: 72, w: 390, h: 716}` ／ `#board > svg`: `{x: 0, y: 264, w: 390, h: 332}`（36ヘクス `<polygon>` 外接 `{x: 12.9, y: 276.69, w: 364.21, h: 306.63}`）
- `#top-bar`: `{x: 0, y: 0, w: 390, h: 44}` ／ `#goal-strip`: `{x: 0, y: 44, w: 390, h: 28}` ／ `#stage-top`: `{x: 8, y: 80, w: 374, h: 22.5}`
- `#toast-log`: `{x: 8, y: 162, w: 374, h: 44}` ／ `#context-dock`: `{x: 0, y: 664, w: 390, h: 124}` ／ `#bottom-action-bar`: `{x: 0, y: 788, w: 390, h: 56}`

---

## 3. Mobile `390×844` 全開示UI要素タップ寸法・操作耐性・アクセシビリティ検証

- **全画面・全ドロワー・全6モーダル（`< 44×44px` 件数 = 0件）**:
  - `#archipelago-screen`: **0 / 5件**（`#archipelago-rules` `106.47×44`、3島カード `356×471.38`、アーカイブ `356×280`）
  - `#island-setup-screen`: **0 / 18件**（`#island-back` `111.5×44`、対戦モードピル `h=44`、文明カード10枚 `173×138.34..141.14`、`#setup-ai-profile` `136.56×44`、`#setup-rules` `106.47×48`、`#island-start` `125.2×48`）
  - 本編（通常 / 選択時）: **0 / 11件**・**0 / 15件**（上端3icon・下端ズーム3・パネル3・`#recruit` `46.44×44`・`#end-turn` `54×44`・ドック4ボタン `88.5×44`・36ヘクス `54.12×62.51`）
  - `#settings-menu`＋`#audio-menu` 展開時: **0 / 8件**（`294×44`, `44×44`, `120×44`, `59.08×44`）
  - `#dev-drawer`＋「プレイメモ（開発・検証用）」`<details>` 展開時: **0 / 21件**（外側見出し `338×44`, `#dev-close` `58×44`, select群 `h=44`, checkbox群 `44×44`, `#ai-step` `106.86×44`, `#ai-run-turn` `97.98×44`, 内側「プレイメモ」`<summary>` `338×44`, textarea 4件 `338×58.5`, `#memo-copy` `202.23×44`）
  - **全6モーダル/ドロワー (`0de2f1d` 実測・横オーバーフロー `0px`)**: **0 / 17件**
    - `#tech-modal`: `#tech-close` (`66.5×44`)、技術4種＋追加研究 (`160×52` ×5) → **0 / 6件**
    - `#economy-modal`: `#economy-close` (`66.5×44`) → **0 / 1件**
    - `#guide-modal`: `#guide-close` (`66.5×44`) → **0 / 1件**
    - `#log-drawer`: `#log-close` (`66.5×44`) → **0 / 1件**
    - `#ruins-modal`（`spore_veins` 遺跡踏破で展開）: 報酬候補3カード（`328×81.25` ×3）→ **0 / 3件**
    - `#result-modal`（AI対AI T9科学決着で展開）: `#result-close` (`120.5×44`), `#export-replay` (`176.5×44`), `#result-archipelago` (`107×44`), `#result-setup` (`146.42×44`), `#result-rematch` (`153.58×44`) → **0 / 5件**
- **キーボード全系統（Desktop `05c74bf9`）**:
  - `ArrowRight`/`Down`/`Left`/`Up`、`WASD`（`w`/`a`/`s`/`d`）、`QEZC`（`q`/`e`/`z`/`c`）の全3系統、および `Space` / `Enter` 選択、`Escape` による選択解除・矢印再開・`#tech-modal` → `#open-tech` フォーカス復帰を確認。
- **連打耐性**: Desktop `#end-turn` 3連打および Mobile 選択解除トグル / `#end-turn` 連打で即座に `disabled` 化され1ターンだけ進行・例外0を確認。
- **視点切替トースト消去（`b15f576b`）**: `#toast-log` 表示中から `#view-mode` `"active" -> "God" -> "A"` へ切り替えても即座に `hidden=""` / `isVisible() === false` / 空文字となり `#fx-layer > * === 0` を確認。
- **`prefers-reduced-motion: reduce`**: 使用した `webview_browser` ハーネスは `page.emulateMedia()` API をサポートしていないためブラウザ側の動的トグル実測は未実施（制約として明記）。`index.html` の `@media (prefers-reduced-motion: reduce)` 規則、静的契約テスト（`tests/unit/web-m14-ux.test.ts`）、および `main.ts` `isReducedMotion()` 分岐にて停止制御を検証している。

---

## 4. 意図的な軽微仕様差異（採用仕様書 `ux-redesign-and-wireframes.md` 整合済み）

1. **Desktop `>= 1260px` 選択時コンテキストドック右余白配置（`M14-D10`）**: `ux-redesign-and-wireframes.md` §§3.2・4.2 および `decision-log.md` `M14-D10` に正式反映済み（`applyFitSize` 幅予約＋`-50px` シフトで `1260×800` から `36/36` 非遮蔽を両立、`<= 1259px` は下端ドック維持）。
2. **`#restart` / `#back-to-archipelago` の ⚙ 設定メニュー内配置**: 保護テスト `tests/unit/web-m5b-ai.test.ts` が `#restart` のHTML順を `#zoom-fit` より前と要求するため。
3. **`#hint` / `#rejection` の `#stage-top` 常時可視維持・`#fog-enabled` ID 維持**: 無効操作理由のプレイヤー視認性確保および保護テスト `tests/unit/web-m5a-fog.test.ts` / `web-m5b-ai.test.ts` の DOM 契約維持（島対戦時は `disabled=true` ＋固定理由ツールチップ付与）。

---

## 5. 自動テスト・監査証拠リンク

- **自動テスト（Sol 第2回再監査是正後最新）**:
  - 保護パス (`src/core/`, `src/sim/`, `formal/`, `tests/mbt/`, `web-m5a-fog.test.ts`, `web-m5b-ai.test.ts`, `web-m5c-ruins-choice.test.ts`, `web-controller.test.ts`, `public/`): `git diff --quiet` 変更 0
  - `npm run typecheck` exit 0 / `npm run build` exit 0 (46 modules, 50ms)
  - `npx vitest run --maxWorkers=2 --testTimeout=15000 --reporter=dot`: **Test Files 106 passed (106) / Tests 3,563 passed (3,563)**
- **`BROWSER_HOST_FACTS` 検証済みスクリーンショット**:
  - 中間幅 `1100×800`（State C 下端ドック＋`#toast-log`・`spore_veins`、`73696976`）: `/Users/aoitan/.gemini/antigravity/brain/b9911f2e-dd03-4cc9-8f56-4d1225369df8/browser_evidence/73696976-6e2e-4394-b2e3-64b0dcdb69ae/final_step_20.png`
  - Desktop `1280×800` (`0de2f1d` State C+ `#toast-log`＋右ドック・`classic_mediterranean`): `/Users/aoitan/.gemini/antigravity/brain/b9911f2e-dd03-4cc9-8f56-4d1225369df8/browser_evidence/e1f830f8-c152-4bfc-a7f3-8bd93d5a70c2/final_step_22.png`
  - Desktop `1280×800` (`3594b7b` State C+ `#toast-log`＋右ドック・`spore_veins`): `/Users/aoitan/.gemini/antigravity/brain/b9911f2e-dd03-4cc9-8f56-4d1225369df8/browser_evidence/05c74bf9-650c-4705-b805-9dde8f3a7d17/final_step_43.png`
  - Desktop `1280×800` (`8d5e419` `#view-mode` 切替後トースト消去): `/Users/aoitan/.gemini/antigravity/brain/b9911f2e-dd03-4cc9-8f56-4d1225369df8/browser_evidence/b15f576b-1bcc-45b0-810c-2c87eb6159a9/final_step_20.png`
  - Mobile `390×844` (`0de2f1d` 全6モーダル実測・遺跡閉じる後 `spore_veins`): `/Users/aoitan/.gemini/antigravity/brain/b9911f2e-dd03-4cc9-8f56-4d1225369df8/browser_evidence/7fa568ec-f7ae-4ffd-bf9a-629d14e8deb8/final_step_28.png`
  - Mobile `390×844` (`3594b7b` State C 選択時・`spore_veins`): `/Users/aoitan/.gemini/antigravity/brain/b9911f2e-dd03-4cc9-8f56-4d1225369df8/browser_evidence/ab95b153-9a29-44ed-b0eb-8857cddbf781/final_step_20.png`
