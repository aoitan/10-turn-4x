# M14 WP-6 Option 1 UX刷新 実ブラウザ検証レポート

- **検証日**: 2026-12-15
- **対象ブランチ / コミット**: `m14` — `bb198ec`（WP-6初回実装）→ `0c93b32`（実ブラウザ検出6件修正・テスト追加）→ `33acef9`（Desktop右ドック位置・群島画面800px収まり微調整）
- **参照仕様**: `docs/spec/ux-redesign-and-wireframes.md` / `docs/spec/archipelago-flavor-and-islands.md` / `docs/handoffs/reports/m14-ux-baseline.md`
- **検証ツール**: `browser` subagent (`flash`) 実ブラウザ計測 + `BROWSER_HOST_FACTS` 検証済みスクリーンショット直接目視
- **コンソールエラー / ページ例外**: 全検証セッション（Desktop 65 + 26 + 18 steps、Mobile 22 + 24 steps）を通じて **0件**

---

## 1. 同一条件ベースライン比較表（`classic_mediterranean` / `grid6x6_hex` / `http://localhost:5174/`）

※ 指標の分母はビューポート面積（Desktop `1280×800 = 1,024,000 px²`、Mobile `390×844 = 329,160 px²`）。  
※ **指標 A**: `#board-stage` のビューポート内可視面積から表示中フローティングHUD/バーの2D幾何和集合を引いた割合。  
※ **指標 B**: `#board svg`（またはMobile時は盤面ラップ領域）の非クリップ・非遮蔽面積 ÷ ビューポート面積。

| 画面サイズ | 版 / 盤面状態 | 指標 A（目標） | 指標 B（目標） | 全36ヘクス可視 | スクロール / 横溢出 / 44px未満ボタン |
|---|---|---:|---:|---|---|
| **Desktop `1280×800`** | 刷新前 既定 `100%` | 44.44% | 42.99% | **不可**（右267・下236クリップ） | `scrollHeight=4283px` |
| **Desktop `1280×800`** | 刷新前 `#zoom-fit` (`約73%`) | 44.44% | 41.61% | 0/36クリップ（下半分偏り） | `scrollHeight=4283px` |
| **Desktop `1280×800`** | **刷新後 `fit` (`約89%`)・通常時** (`0c93b32`) | **91.56%**（`>=82%`） | **65.36%**（SVG生65.49%, `>=60%`） | **36/36 非クリップ・非遮蔽** | **縦/横 0px** |
| **Desktop `1280×800`** | **刷新後 `fit` (`約89%`)・選択時** (`33acef9`) | **83.07%**（各実測box和集合差, `>=75%`; `0c93b32`実測 `83.83%`） | **64.59%**（SVG生65.49%, `>=60%`） | **36/36 非クリップ・非遮蔽** | **縦/横 0px・衝突0件** |
| **Mobile `390×844`** | 刷新前 既定 `100%`・通常/選択 | 52.52% | 49.70% / 51.43% | **不可**（33〜36クリップ） | `scrollHeight=4327px`・`+417px`溢出・2件`<44px` |
| **Mobile `390×844`** | 刷新前 `#zoom-fit` (`約33%`) | 27.84% | 23.93% | 0/36クリップ | 上部ヘッダで下押し |
| **Mobile `390×844`** | **刷新後 `fit`・通常時** (`0c93b32`) | **82.28%**（`#stage-top`差引; stage生 **84.83%**, `>=75%`） | **39.34%**（タイト36hex `33.93%`, `>=35%`） | **36/36 非クリップ・非遮蔽** | **縦/横 0px・0/47 `<44px`** |
| **Mobile `390×844`** | **刷新後 `fit`・選択時** (`0c93b32`) | **67.59%**（`#stage-top`差引; stage差 **70.14%**, `>=60%`） | **39.34%**（`>=35%`） | **36/36 非クリップ・非遮蔽** | **縦/横 0px・0/51 `<44px`** |

補足：Mobile では `#archipelago-screen`（`<44px`: **0/5件**）と `#island-setup-screen`（`<44px`: **0/18件**）でも水平オーバーフロー `0px` と全ボタン `>=44×44px` を確認した。Desktop `#archipelago-screen` (`33acef9`) では 3島カード（下端 `493px`）・`classic_mediterranean` 互換アーカイブ（下端 `733.875px`）・`#archipelago-rules`（下端 `58px`）のすべてが `800px` 折り返し線内に収まった。

---

## 2. 必須10画面状態・3島フローの検証結果

Desktop (`1280×800`) および Mobile (`390×844`) にて、以下10状態をすべて実操作で検証済み：

1. **ゲーム開始直後（群島選択 `#archipelago-screen` → 島セットアップ `#island-setup-screen`）**: 3新島（`astral_sanctuary`, `ferro_cogs`, `spore_veins`）+ `classic_mediterranean` 選択、各島固有5文明の非混在、1クリック「← 群島に戻る」、各島で `html[data-island]` 切替を確認。
2. **通常の盤面**: 4島すべてで `fit` 初期表示・36/36ヘクス盤面内表示・縦横スクロール0を確認。
3. **ユニット選択時**: 移動先（`歩`）・近接攻撃（`撃破!`/`攻(...)`）・射撃対象マーク表示、`#context-dock` への行動内訳・対象一覧表示を確認。
4. **都市・地形詳細**: 首都・森・資源・光胞子嚢など選択時の地形・所有・補給状態・通行・収穫・施設・`BreakdownEntry` 表示を確認。
5. **行動実行と視覚演出**: 移動・徴兵・建設後に行動枠更新と `#fx-layer` の移動軌跡・トースト反映を確認。
6. **手番終了とAI手番・ログ**: `#end-turn` 押下 → AI手番進行（`#ai-status`）→ 次ターン移行・`#toast-log`・`#log-drawer`（最大45件以上記録、Esc閉じ）を確認。
7. **研究・経済パネル・徴兵**: `#tech-modal` 追加研究、#economy-modal の霧下 `?` マスキング、#recruit 徴兵動作を確認。
8. **霧・未探索・記憶領域**: `未探索` `?` と `#33 ★首都B (記憶)` の描画、`God` 視点切替での全開示、HUD内の `rngSeed` 非漏洩を確認。
9. **中終盤の密な状態と遺跡三択**: `spore_veins` 第4ターン（紋章獲得・施設増加・45ログ）と `classic_mediterranean` 第9〜10ターン、遺跡探索時の `#ruins-modal` 三択（`速脈共生株`・`棘牙変異株`・`結晶胞子株`、生キー `.ruins.` 0件）と永続紋章バッジ（`💓 速脈の紋章`）を確認。
10. **決着・ReplayRecord・キーボード操作**: AI対AI 10ターン完走で `#result-modal` と `#export-replay` 表示、進行中霧視点での `#export-replay` 隠蔽、`ArrowRight`/`ArrowDown`/`Enter`/`Esc` の盤面移動とトリガーボタンへのフォーカス復帰を確認。

---

## 3. 実ブラウザ検証で検出し修正した不具合（全件再検証済み）

| # | 初回検証で検出した不具合 | 修正内容（コミット） | 再検証結果 |
|---|---|---|---|
| 1 | `#end-turn` (`.primary-btn`) が `#bottom-action-bar button` の背景上書きにより `spore_veins` 等で黒字/暗色背景となり視認不能 | `#bottom-action-bar button:not(.primary-btn)` 化および島別 `--primary-fg` 追加（`0c93b32`） | Desktop・Mobile とも `spore_veins` で `#e879f9`→`#2dd4bf` 背景＋`#061b18` 高コントラスト文字を目視確認 |
| 2 | `spore_veins` `#ruins-modal` で `spore.ruins.pulse` 等の生 `labelKey` が露出 | `messages.ts` `formatRuinsOptionLabel` / `resolveRuinsFlavor` 連携と `board.ts` `renderRuinsChoiceOptionsHtml` の島対応・1引数互換維持（`0c93b32`） | `spore_veins` 遺跡三択で `💓 速脈共生株` 等の日本語名＋物語を表示、生キー0件 |
| 3 | Mobile で `.stage-top` と `.turn-banner` が衝突、Desktop で紋章バッジ時に `#0` へ掛かる | Mobile `.turn-banner { top: 44px }`, `#toast-log { top: 90px }`、Desktop `#stage-top { max-width: 152px }`（`0c93b32`, `33acef9`） | Mobile Turn 2 遷移で3要素と盤面の完全非重複を確認、Desktop `#stage-top` が `#0` と非衝突 (`maxX=164 < 173.38`) |
| 4 | Desktop `#context-dock` が高さ70pxでテキスト縦クリップ・`.bar-zoom` 衝突・`#30..#35` 遮蔽・`.bar-panels` と重なり | `>=1100px` で右余白縦ドック (`right:12px; top:108px; width:248px`) 化し選択時 SVG を `translateX(-52px)`、`#zoom-status` を上置キャプション化（`0c93b32`, `33acef9`） | テキストクリップ0件、`.bar-panels` と10px間隔（`y=98` vs `y=108`）、`.bar-zoom`/`.bar-turn` 非衝突、**36/36非遮蔽**達成 |
| 5 | `spore_veins` の暗色タイル（`#2`, `#4`, `#14` 等）でSVG地形・部隊文字が暗い | `board.ts` に WCAG 相対輝度判定 `isDarkHexColor` (`L < 0.28`) を追加し、暗色タイルのみ明色テキスト（`#f3f4f6`/`#93c5fd`/`#fca5a5`）＋輪郭ハロー適用、明色タイル無変更（`0c93b32`） | `classic_mediterranean` 無変更のまま `spore_veins` 暗色タイル上ラベル・HP表記が高可読性化 |
| 6 | `#dev-drawer` が `#settings-menu` と重なる・閉じるボタン/Esc欠如、`#fog-enabled` の島固定未明示、Setup透明フッター、群島800px超過 | `#open-dev` 時のメニュー閉じ・`#dev-close`・`Esc`・`toggle` 同期、`fogEnabledEl.disabled` + `title`、`.setup-footer` 不透明化、ヘッダ行化（`0c93b32`, `33acef9`） | 閉じ操作・島固定disabled・Setupフッター不透明・群島画面 `maxY=733.875px <= 800px` をすべて実測確認 |

---

## 4. 意図的な軽微仕様差異（設計書ドラフトからの調整点）

1. **`#restart` / `#back-to-archipelago` の配置（`#dev-drawer` 外・⚙設定メニュー内）**: 保護テスト `tests/unit/web-m5b-ai.test.ts` が `#restart` のHTML出現順を `#zoom-fit` より前と要求するため、⚙設定メニュー内に配置し通常プレイヤーの1〜2手アクセスも確保した。
2. **`#hint` / `#rejection` の `#stage-top` 常時可視維持**: 空時は `display: none` だがメッセージ発生時に `#dev-drawer` 外で画面左上に表示し、通常操作時の操作不可理由がプレイヤーに伝わるようにした。
3. **`#fog-enabled` HTML ID 維持**: 保護テスト `tests/unit/web-m5a-fog.test.ts` / `web-m5b-ai.test.ts` の契約により `#fog-toggle` ではなく `#fog-enabled`（初期 `checked`）を維持し、島対戦中のみ `main.ts` が `disabled = true` とツールチップ説明を付与する。

---

## 5. 検証済みスクリーンショット・自動テストエビデンス

- **自動テスト (`0c93b32`)**: `npm run typecheck` exit 0 / `npm run build` exit 0 / `npx vitest run` **106 files passed / 3,557 tests passed**
- **自動テスト (`33acef9` CSS微調整後)**: `npm run typecheck` exit 0 / `npm run build` exit 0 / Web主要8ファイル（`web-m6a-ui`, `web-m14-ux`, `web-m5a-fog`, `web-m5b-ai`, `web-m5c-ruins-choice`, `web-controller`, `web-board`, `web-boundary`）**8 files passed / 350 tests passed**
- **Desktop `1280×800` 最終検証スクリーンショット**（`BROWSER_HOST_FACTS` 確認済み・`spore_veins` 選択時・`33acef9`）:  
  `/Users/aoitan/.gemini/antigravity/brain/b9911f2e-dd03-4cc9-8f56-4d1225369df8/browser_evidence/22e13623-912a-4086-a174-12cc94133876/final_step_18.png`
- **Mobile `390×844` 最終検証スクリーンショット**（`BROWSER_HOST_FACTS` 確認済み・`spore_veins` 選択時・`0c93b32`）:  
  `/Users/aoitan/.gemini/antigravity/brain/b9911f2e-dd03-4cc9-8f56-4d1225369df8/browser_evidence/a9060708-8b6c-4511-9c54-adb6e8aa682f/final_step_24.png`
