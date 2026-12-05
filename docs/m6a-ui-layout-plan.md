# M6a 実装・検証計画：スマホ操作性・レイアウト改善・地形色分け視認性向上（P2-UI-LAYOUT）

- **基準ベースライン**: `v0.5-m5c-approved`（`d87972d`）
- **仕様根拠**: [`docs/decisions/decision-log.md`](decisions/decision-log.md) §13（`M6a-01`〜`M6a-05`）、[`docs/decisions/open-questions.md`](decisions/open-questions.md)（`P2-UI-LAYOUT` / `M6b-ZOOM`）

---

## 1. M6a スコープ境界

### M6a に含めるもの
1. **地形・特徴の色分けと領有表現の両立（`M6a-01`）**:
   - 視界内（`Visible`）の陸マスを特徴別に色分けする（平地: 黄緑 `#d9f0b8`、森: 緑 `#8fd19e`、丘: 茶色 `#deb887`、資源: 薄金 `#f4e285`、遺跡未探索: 薄紫 `#dfd3f2`、遺跡探索済: 石色 `#dcd8cc`、海: 水色 `#bae6fd`、山: 岩グレー `#cbd5e1`）。
   - 領有済みマス（A・B）でも特徴の下地色を保ち、外周太枠（A 青実線 / B 赤破線）＋内側の薄い勢力ティント `<polygon fill-opacity="0.22">` によって地形と領有を同時に識別できるようにする。
   - 探索済み・記憶（`Explored`）は特徴ごとの記憶パレット（明度・彩度低下）を用い、未探索（`Unexplored`）は濃い霧（`#44403c`）のまま特徴を一切漏らさない。
   - 凡例（`renderLegendHtml`）に色見本スウォッチを追加し、記号・文字との併用を維持する。
2. **スマホ幅の操作レイアウト改善（`M6a-02`）**:
   - `index.html` の `<main>` をセクション単位の CSS Grid 配置へ改め、DOM 順を「盤面 → 手番操作 → カーソルマス詳細 → 状況（経済・VP） → 凡例」とする。
   - `> 900px` は左列（盤面・詳細・状況・凡例）＋右列（手番操作）の 2 カラム、`<= 900px` は盤面直下に手番操作が並ぶ 1 カラムとする。
3. **タップ時の左上スクロール戻り解消（`M6a-03`）**:
   - `main.ts` で盤面 SVG 差し替え前後の `#board` スクロール位置（`scrollLeft`・`scrollTop`）を保存・復元し、盤面クリック／タップ時は `restoreFocus = false` として `scrollIntoView` 等による左上巻き戻りを抑止する。キーボード操作・非ポインタ `focusin` 時の追従は維持する。
4. **徴兵満杯時のボタン表記・案内改善（`M6a-04`）**:
   - `formatRecruitButtonLabel` を満杯時 `"徴兵(8)・満杯(不発還元)"` へ改め、`#recruit` の `title` と `#recruit-note` に費用 0・還元内容を明示する。
5. **TDD 検証・実 Chrome 3 ビューポート・Codex 独立監査（`M6a-A01`）**:
   - `tests/unit/web-m6a-ui.test.ts` 先行 Red → 実装 → 実ヘッドレス Chrome 3 ビューポート（`1440×1000` / `1280×720` / `390×844` タッチ）検証（スマホ配置距離、スクロール保持、1 タップ選択/移動、色分け、SVG `getBBox()` 0/0、404/console エラー 0）→ Codex 独立監査 `APPROVE`。

### M6a に含めないもの（対象外・`M6b` 分離）
- **マップの縮尺変更（ズーム・全体フィット・パン）**: **`M6b`** として別途設計・実装する。
- `formal/` 全 20 本の `.qnt`、`src/core/`、`tests/mbt/` の変更
- 候補 3 択化・国家特性・数値バランス再設計・本番イラストアート・BGM/SE

---

## 2. タスク構成
- **Step 1**: `M5c` の `main` マージ・`v0.5-m5c-approved` タグ・push、`m6a` ブランチ作成
- **Step 2**: `M6a` Step 0 文書化（`decision-log.md` §13・`open-questions.md`・本計画書）
- **Step 3 (`M6a-T01` / Sonnet 5.5)**: Web UI・色分け・レイアウト・スクロール保持・徴兵満杯表記・`docs/glossary.md`・TDD・実 Chrome 3 ビューポート検証
- **Step 4 (`M6a-A01` / Codex Sol + Luna)**: 独立品質監査・必要時是正・統合再監査 **`APPROVE`**
- **Step 5**: 最終直接検証・Vite HTTP 200 確認・`origin/m6a` プッシュ・引き継ぎ
