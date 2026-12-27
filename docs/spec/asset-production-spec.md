# アセット制作仕様 ＆ 3島必要素材一覧（M14+ 次期設計）

> [!NOTE]
> **本書の位置づけ（ステータス区分）**
> 本書は 2026-12-13 の設計合意（[`decision-log.md`](../decisions/decision-log.md) §24 `M14-D05`）および稼働中アセットファクトリーの実測仕様に基づく **採択済み次期設計仕様（未実装）** です。
> - **稼働中ファクトリーの実績**：2026-12-13時点で資源3種（`grain`・`iron`・`ore`）の試作生成および `accepted` 判定を取得済み（手元未コミット [`public/assets/resources/`](../../public/assets/resources/)）。
> - **外部ブロッカー（ファクトリー未対応領域）**：現行ファクトリーは単一スタイル（中世装飾写本）・正面35°俯瞰固定のため、3島の画風分岐とトップビュー表現を本番量産するにはファクトリー側の `style`／`camera` 拡張が必要（D5 案A：独立ブロッカー工程として分離し、ゲーム本体は SVG フォールバックで先行実装する）。

---

## 1. 稼働中アセットファクトリーの機能と制約（2026-12-13 実測）

MCP `assets` サーバー（[`.mcp.json`](../../.mcp.json)・`asset_kinds` レスポンス）および [`SKILL.md`](../../.claude/skills/asset-request/SKILL.md) の実測に基づく機能・制約整理。

### 1.1 現在対応済みの機能
- **生成種別（`kind`）**：透過静止PNGのみ4種別
  - `terrain`（基準 `size_px: 96`、六角島タイル全体）
  - `facility`（基準 `size_px: 40`、背景なしの建物/資源オブジェクト）
  - `unit`（基準 `size_px: 40`、背景なしの人物/部隊駒）
  - `icon`（基準 `size_px: 32`、フラットなシンボル）
- **3D形状ガイド（`shape`）**：7種プリミティブ（`box`, `cylinder`, `cone`, `ball`, `dome`, `roof`, `rod`）による配置・向き・個数固定。無料・1–2秒の `asset_preview` でブロック構図を事前確認可能。
- **陣営再着色（`civ_color`）**：赤色指定箇所の `civ_mask.png` を出力し、`asset_fetch(civ_rgb=[r,g,b])` または式 `v = max(r,g,b)/215; new = civ_rgb * v` で陣営色バリエーションを1素材から派生可能。
- **自動品質検査**：`background`（縁滲み強度）、`not_cut_off`（見切れ0%）、`recognizable`（VLM認識文）、`must_have`（必須要素・個数チェック）、`no_text`、`no_smoke` を検査し、`sheet.png`・`on_tile.png`・`manifest.json`（`anchor`・`anchor_small`・ライセンス記録）を返却。
- **モデルとライセンス**：すべてローカル実行・Apache-2.0（`Z-Image Turbo INT8` / `Z-Image-Turbo-Fun-Controlnet-Union-2.1-lite` / `FLUX.2 klein 4B fp8`）。
- **運用制限**：同時未完了ジョブ上限 `8` 件、Submit/Revise 上限 `30` 回/時間、ダウンロードURL有効期限 `30` 分。
- **実測済み実績**：手元で `resource_grain`（`1213-021909-f066`）・`resource_iron`（`1213-022714-372e`）・`resource_ore`（`1213-021912-8748`）がいずれも `verdict: accepted` で生成完了。

### 1.2 現在未対応・制約事項（計画上「対応済み」と誤認しない）
1. **アートスタイル固定**：`style: "medieval illuminated manuscript"` 単一固定。API上に `style`・モデル・LoRA・ワークフローを切り替えるパラメータが存在しない。
2. **カメラ角度固定**：`terrain`/`facility`/`unit` は **正面35°俯瞰** 固定（`top_down` 真上見下ろし指定パラメータが存在しない）。
3. **非対応形式**：アニメーション、3Dモデル、音声/BGM、動画、画面背景イラストや大型UI装飾パネルは生成不可（`cannot: ["animation", "3d model", "sound", "video"]`）。
4. **後処理・配布分離が手動**：記憶マス（`Explored`）用の減彩処理、3–4×リサイズ（例：`sprite.png`）、原本（`art/`）と配布物（`public/`）の仕分けはゲーム側スクリプト工程で担う必要がある。
   - *現行の整理課題*：手元の `public/assets/resources/{grain,iron,ore}/` には `image.png`・`sheet.png`・`on_tile.png`・`manifest.json` が配布ディレクトリ内に混在しているため、[`SKILL.md:L20`](../../.claude/skills/asset-request/SKILL.md#L20) に沿って原本は `art/<packId>/` へ分離する。

---

## 2. 共通化インタフェース vs 島ごとの自由度（D5 案A ＋ トップビュー方針）

### 2.1 全島共通化する部分（可読性・操作性・投影非依存契約）
ゲーム描画エンジン（[`src/web/board.ts`](../../src/web/board.ts)）はアセットのカメラ角度や画風に密結合させず、以下の共通契約のみに依存する。

1. **初期標準のカメラ投影と投影非依存アンカー**：
   - 初期標準表現は **ボドゲ寄せトップビュー**（真上〜軽俯瞰のボードゲーム盤面：3D回転や複雑ズームは追わない）。
   - レンダラーは画像ごとの `{ href, width, height, anchor: [ax, ay], bounds: { w, h } }` メタデータのみを参照して配置するため、将来 `camera: 35deg` 等へ差し替えてもコード変更不要。
2. **グリッド占有範囲と5層描画階層（Z-order）**：
   - pointy-top ヘクス座標系。
   - Z-order：①地形ベース＆特徴（`terrain`/`feature`） → ②領有ティント＆境界線＆道路パス（**コード描画**） → ③資源・施設・遺跡（`resource`/`facility`） → ④ユニット陣営台座（**コード描画**）＋駒（`unit`）＋HPバー/未行動ハロー（**コード描画**） → ⑤霧/記憶オーバーレイ＆移動/攻撃/予定インジケーター（**コード描画**）。
3. **陣営識別・選択・行動可能・操作フィードバック（すべてコード描画で統一）**：
   - **陣営識別**：画像内の `civ_mask` 再着色に加え、**コード描画の陣営台座形状（A＝実線円、B＝破線菱形）** とタイル境界線パターン（A実線／B破線）を必ず併用し、色覚特性や縮小表示でも誤認させない。
   - **選択状態**：外周強調リング＋下部コンテキストドック展開。
   - **行動可能状態**：`obs.remainingSlots > 0 && !actedThisTurn` の自軍ユニットに対するコード描画の未行動ハロー。
   - **霧と未探索領域**：`Unexplored` はタイル画像を一切描画せず、コード描画の霧テクスチャ＋`?`（1歩外敵部隊のみシルエット/台座＋HP）。`Explored`（記憶）は決定論減彩版（または透明度・彩度フィルタ）＋「記憶」印で識別。
   - **操作フィードバック**：移動先/攻撃先/射撃先/予測残HP/撃破バッジ・`#fx-layer` 演出はすべてコード描画。
4. **最小表示サイズでの視認性基準**：
   - `390×844` モバイル画面の全体フィット表示時（1ヘクス約 `52–60px` 幅）およびグレースケール変換時に、地形3種・資源3種・施設3種・遺跡・首都・ユニットが相互にシルエットで判別可能であること（細部線画に頼らず 4–6 の明瞭な面と太い輪郭で構成）。
5. **論理アセットIDと `AssetPackManifest` 契約**：
   - コア層は論理IDのみを持ち、`AssetPackManifest` が実ファイルへ解決する。未生成スロットは自動的に既存ベクターSVGフォールバックへ退避するため、**画像が1枚もない状態でもゲームは完全に動作する**。

```ts
export interface AssetSlotEntry {
  readonly spritePath: string          // public/assets/packs/<packId>/...
  readonly memorySpritePath?: string   // 記憶マス用減彩PNG（省略時はSVGフィルタ）
  readonly civVariants?: Readonly<Record<"A" | "B", string>> // civ_color有効時
  readonly width: number
  readonly height: number
  readonly anchor: readonly [number, number] // 単位: スプライト画像のピクセル座標（左上原点、width/height 基準）。ヘクス中心または足元基準点をこの座標で指す
  readonly bounds: { readonly w: number; readonly h: number } // 単位: ヘクス中心を原点とした描画占有範囲（SVG viewBox 単位＝論理px）。配置・クリップ検査・最小視認性検査の基準
  readonly camera: "top_down" | "oblique_35"
}
```

### 2.2 島（`AssetPack`）ごとに自由度を持たせる部分
- **画風（Style）**：島1＝白亜・星図彩色写本、島2＝銅版画・工業設計図ペイント、島3＝暗色生物発光・幻想博物画。
- **色彩パレット＆UIテーマ**：各島の背景・カード枠・強調色・BGM音色（ただし陣営A青/B赤と敵攻撃橙/移動緑のシステム認識色は衝突させない）。
- **モチーフ・材質・建築様式・ユニット造形**：各島の文化・生態系に即した自由な造形（例：神殿柱 vs 装甲トーチカ vs 棘壁菌膜）。
- **生成モデル・LoRA・ワークフロー**：`AssetPackManifest` の出力契約（透過PNG・アンカー・実寸視認性・ライセンス明記）を満たす限り、ファクトリー内の別モデル/LoRA/ワークフローへ自由に差し替え可能。

---

## 3. 4ステージ制作・検品・登録パイプライン（工程分離）

稼働中ファクトリーの未対応機能を補うため、素材制作を以下の **4つの独立工程** に分離する。

### Stage 1：アセットファクトリー拡張要件（外部ブロッカー工程）
*注：ゲーム本体のコード実装・SVGプレイアブル化（`WP-1`〜`WP-6`）はこの工程の完了を待たずに並行完了できる。本番PNG量産（`WP-8`）のみ本工程に依存する。*
1. **`style` パラメータの追加**：リクエストJSONへ `style`（例：`"chalk_illuminated"` / `"industrial_etching"` / `"bioluminescent_botanical"`、既定値は後方互換の `"medieval_illuminated"`）を追加し、プロンプト＋LoRA/モデル切替を行う。
2. **`camera` パラメータの追加**：`camera: "top_down" | "oblique_35"` をサポートし、ボドゲ寄せの真上〜軽俯瞰構図を安定生成できるようにする。
3. **（任意・あると望ましい）一括 `tile_rgb` サンプル背景の島別カラー指定**：各島の平地色上での `on_tile.png` 検品を容易にするため。

### Stage 2：生成・トライ＆エラー工程（1素材 5回 / 15分上限）
1. 必要リストから実表示 `size_px` を計測してJSONリクエストを定義。
2. 構図・個数・向きが重要な施設/ユニットは `shape`（3–14パーツ）＋ `asset_preview`（無料2秒）で形状先行確認（単一自然物・アイコンは `shape: null`）。
3. `candidates: 2` でバッチ `asset_submit` → `asset_wait` → `asset_fetch(tile_rgb, civ_rgb)`。
4. **必ず目視確認**（`accepted` でも `image_small.png` / `on_tile.png` が実寸で潰れていれば不合格）。1回1箇所修正の `asset_revise` を最大5回まで回す。

### Stage 3：決定論的画像加工 ＆ 品質検査（ゲーム側ローカルスクリプト）
生成AIに再生成させる領域とスクリプトで決定論的に直す領域を厳格に分離する：
- **決定論的画像加工（スクリプト化）**：
  - 表示用リサイズ（表示実寸の 3–4× へ Lanczos 縮小 → `sprite.png`）
  - 記憶マス（`Explored`）用の決定論減彩・明度調整版（`memory.png`）生成
  - 暗い背景に沈む輪郭に対する極薄ライトアウトライン付与
  - `civ_mask.png` の漏洩ピクセル（肌や石が赤に含まれた箇所）補正後の `civ_rgb` 再着色焼き込み
- **品質検査ゲート（自動＋目視）**：
  - 自動：PNG RGBA透過チェック、寸法・アスペクト比・ファイルサイズ上限（1アセット `<= 80KB` 目安）、背景色残存ピクセル閾値検査、`manifest.json` の `license`（Apache-2.0等）確認。
  - 目視（コンタクトシート）：実寸縮小一覧・**グレースケール一覧**で隣接地形/他種別との識別性を確認。崩れが「構造・抽出・背景・枠線」ならスクリプト修正、「意味・同一性」なら Stage 2 へ戻す。

### Stage 4：アセット登録（原本と配布物の厳格分離）
- **原本・検証記録（配布対象外）**：`art/<packId>/<logicalId>/` に元の `image.png`, `image_small.png`, `civ_mask.png`, `sheet.png`, `on_tile.png`, `manifest.json`, `request.json` を保管する。
- **ゲーム配布用（Vite `public/`）**：`public/assets/packs/<packId>/` には実描画に必要な縮小済み `sprite.png`（＋必要に応じ `memory.png` / `civ_a.png` / `civ_b.png`）と軽量 `pack.json` のみを配置する（**ダウンロードURL・トークン・`sheet.png`・`manifest.json` 原本は絶対に `public/` に置かない**）。
- *(移行タスク)*：現在 `public/assets/resources/{grain,iron,ore}/` に混在している原本ファイル群も `art/classic_mediterranean/` へ退避整理する。
- **配布衛生検査の範囲（m-02）**：検査は `public/assets/packs/` 内だけでなく **`public/` 全体**（既存 `public/assets/resources/` を含む）を対象とし、`image.png` / `sheet.png` / `on_tile.png` / `manifest.json` 原本 / ダウンロードURL・トークンの混入が0であることを WP-0 と WP-8 の双方で確認する。

### Step 1（群島セレクト）のキービジュアル
ファクトリーは大型背景イラストを生成できないため、Step 1 の島カードのキービジュアルは**既存論理スロット（地形・資源・施設・首都・`icon.island_badge`）をコードで合成した盤面縮図**とする。大型背景は要求せず、追加の外部アセット依存を作らない。

---

## 4. 3島分の必要アセット完全一覧表

全島共通で **論理ID 16種（必須15＋任意1）× 3島 ＝ 計48スロット（うち必須は 15×3 ＝ 45）** を定義する。任意1種は `feature.ruins_explored`（減彩代替で代用可）。`terrain.plain`・`terrain.sea`（Issue #21）は必須で、原本の浮島六角タイル（35°俯瞰・台座付き）から `process-pack.py` が上面の六角だけを切り出し、縦を補正した pointy-top 正六角形の透過 RGBA PNG（192〜144px 幅、80KB 以下）と減彩版 `_memory.png` を出力する。盤面ではマスの下地としてヘクス全体に敷く（地物の等比 meet 配置とは別）。受け入れ基準（ロードマップ §4.5）の「全必須スロット」は**この必須45**を指す。未生成の間はすべてコード内ベクターSVGフォールバックで代替し、島単位で順次本番アセットへ差し替える。

| 論理アセットID | 種別 (`kind`) | 基準 `size_px` | `civ_color` | 必須度 | 島1『星冠の白亜神域』モチーフ | 島2『黒煙の歯車要塞島』モチーフ | 島3『胞子回廊の菌糸島』モチーフ |
|---|---|---|---|---|---|---|---|
| `terrain.plain` | `terrain` | 96 | false | 必須（上面六角を下地として敷く） | 白亜石畳と淡草の浮島六角盤 | 鉄板とリベット舗装の鋼鉄盤 | 暗い黒苔と細かな胞子脈の盤 |
| `terrain.sea` | `terrain` | 96 | false | 必須（上面六角を下地として敷く） | 雲海と星屑の渦 | 深淵の蒸気裂け目・暗黒溝 | 発光する粘液胞子の淵 |
| `terrain.mountain` | `terrain` | 96 | false | 必須 | 白亜の大理石尖峰 | 鉄骨と石炭岩の巨大絶壁 | 巨傘を連ねた硬質菌岩峰 |
| `feature.forest` | `facility` | 40 | false | 必須 | 銀葉の月桂樹叢 | 煤けた鉄樹と煙突林 | 青緑に発光する胞子樹林 |
| `feature.hill` | `facility` | 40 | false | 必須 | 白亜の段丘と観測石碑 | 鉱滓と鉄鉱石のボタ山丘 | 琥珀色に光る菌核丘陵 |
| `feature.ruins` | `facility` | 40 | false | 必須 | 崩れた星辰神殿の柱列 | 放棄された旧世代歯車工房 | 脈動する古菌核の繭 |
| `feature.ruins_explored` | `facility` | 40 | false | 任意（減彩代替可） | 鎮まった神殿跡 | 開かれた旧工房跡 | 開殻した空の菌核 |
| `resource.slot_1` | `facility` | 40 | false | 必須 | 黄金の星麦束（経済系） | 積まれた黒炭籠（施設割引） | 金色の蜜露茸群（経済＋回復） |
| `resource.slot_2` | `facility` | 40 | false | 必須 | 青銅と星鉄の金床（徴兵割引） | 火花の散る重鋼炉（徴兵割引） | 硬殻の甲殻菌床（徴兵＋防御） |
| `resource.slot_3` | `facility` | 40 | false | 必須 | 青白く輝く星晶鉱脈（科学系） | 圧力計付き高圧鉱脈（科学系） | 紫光する光胞子嚢（科学系） |
| `facility.economic` | `facility` | 40 | false | 必須 | 天秤を掲げた白亜市場 | 蒸気配管付き鉄骨銀行 | 黄金色の養分貯蔵嚢 |
| `facility.science` | `facility` | 40 | false | 必須 | 天球儀と星盤書庫 | ボイラー観測実験棟 | 網目状に光る神経菌節 |
| `facility.defense` | `facility` | 40 | false | 必須 | 白亜の星堡・石造胸壁 | 装甲砲塔トーチカ | 鋭い棘を並べた菌膜壁 |
| `capital` | `facility` | 44 | **true** | 必須 | 星冠を戴く白亜神殿（旗にciv色） | 歯車時計塔の要塞本部（旗/屋根civ色） | 母菌株の王座冠（発光傘にciv色） |
| `unit.default` | `unit` | 40 | **true** | 必須 | 星槍と青銅盾の天空歩兵（マント/盾civ色） | 蒸気式重装歩兵（肩当て/紋章civ色） | 発光甲殻の共生兵（背甲/旗印civ色） |
| `icon.island_badge` | `icon` | 32 | false | 必須（Step1用） | 星冠と白亜ヘクスの紋章 | 噛み合う真鍮歯車の紋章 | 発光する三葉胞子の紋章 |

*(注：`icon.*` の補助UI記号［資金・科学・行動枠・攻撃・盾等］は当面全島共通の明瞭なフラットSVGアイコンとしてコード管理し、視認性と色覚対応を優先する。)*
