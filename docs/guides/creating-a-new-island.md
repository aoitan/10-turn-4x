# 新しい島（第4島以降）制作ガイド

10ターン4X の共通ゲームエンジン上で、新しい世界観・アセット・ルールセットを持つ島を追加・検証するための開発者ガイドです。

---

## 1. 全体アーキテクチャ（5層＋島マニフェスト）

| 層 | 責務 | 配置 | エンジン (`src/core/`) 改変 |
|---|---|---|---|
| **Engine** | 状態遷移・4レイヤー解決・限定情報射影・AI | `src/core/{engine,resolver,effects,observation,ai}.ts` | 既存18効果の範囲では **不要** |
| **Ruleset** | 数値設定・ユニット基本値・タイル/資源・5文明・遺跡三択 | `src/core/islands/<id>.ts` | データ追加のみ |
| **Scenario** | 盤面グラフ・地形・初期領有・首都・初期道路・資源配置 | `src/core/islands/<id>.ts` | データ追加のみ |
| **Flavor** | UI表示名・世界観配色 (`ThemeTokens`)・盤面色・日本語文言・BGM傾向 | `src/web/flavors/<id>.ts` | UIレジストリ登録のみ |
| **Asset Pack** | 13必須スロット＋任意地形PNG・`anchor`/`bounds`/`camera` | `public/assets/packs/<id>/` + `src/web/asset-pack.ts` | 静的マップ登録のみ |

正本仕様：
- 現行ルール：`docs/spec/current-rules.md`（島を追加・変更したら §10 と §11 も更新する。`tests/unit/current-rules-doc.test.ts` が版の一致を確かめる）
- 拡張アーキテクチャと18効果一覧：`docs/spec/extension-architecture-and-effects.md`
- アセット仕様：`docs/spec/asset-production-spec.md`
- 盤面主役 UX 仕様：`docs/spec/ux-redesign-and-wireframes.md`

---

## 2. データ定義のみで完結する変更 vs コード／形式モデル改変が必要な変更

Phase 7 拡張プローブ（`tests/unit/m14-phase7-extension-probes.test.ts`）で実証済みの境界は次のとおりです。

### A. 共通エンジン (`src/core/`) 無改変・データ定義のみで実現できる変更
- `RuleConfig` の各種パラメータ変更（HP・攻撃力・移動力・射撃/反撃力・徴兵コスト・建設コスト/産出・勝利条件閾値・技術コスト・道路閾値 `roadThreshold`・初期資金/視界等）
- **既存18種 `EffectSpec`**（`CombatAtkMod`, `CombatDefMod`, `CounterAtkMod`, `IgnoreTerrainDefense`, `YieldMod`, `FirstArrivalYieldMod`, `ConnectedCostDiscount`, `RoadThresholdOverride`, `AutoHealMod`, `TerrainRegenerate`, `CaptureHeal`, `InitialTech`, `FirstStepScout`, `VictoryThresholdMod`, `GrantTreasury`, `GrantScience`, `HealActorUnit`, `GrantFactionEmblem`）の任意組み合わせによる：
  - 新しい地形特徴ルール（1エンティティ効果上限 2、許容整数範囲内で検証通過）
  - 新しい資源スロットの追加と効果付与（`validateRuleset` が静的検証、`ai.ts` が公開情報のみで自動評価）
  - 新しい5文明・独自の遺跡三択プール・紋章上限3超過フォールバック
  - 新しい盤面グラフ・地形配置・初期道路・首都配置の `ScenarioDefinition`
- 日本語 UI 文言・配色・盤面パレット・音階傾向（`IslandFlavorDefinition`）と `AssetPackManifest` の差し替え・未登録フォールバック（ベクター SVG へ安全縮退）

### B. コア／UI／形式モデルのコード変更が必要な変更
1. **新規 `Effect` プリミティブの追加**（§4 参照）
2. **新規ユニット種別（複数 `UnitArchetype` 混在編成・生産選択）や新規アクション種別（例：海上輸送・特殊スキル）の追加**：状態スキーマ・コマンド・UI 操作導線・Quint モデルの拡張が必要
3. **`island-validator.ts` の静的上限（例：1エンティティ効果上限2や `VictoryThresholdMod.delta` `-8..4`）の緩和**：形式モデル `F9` の状態空間と検証上限の同期更新が必要

---

## 3. 新しい島を追加する標準手順

1. **Core マニフェスト作成 (`src/core/islands/<id>.ts`)**:
   - `sealRuleset(...)` と `sealScenario(...)` で改訂ハッシュ `revision` を確定させる（手書きハッシュは検証で拒否される）。
   - `validateCoreIslandManifest(manifest)` が `RangeError` を投げないことを確認する（1エンティティ効果 `<= 2`、規定範囲内の数値、存在しないタイル/資源/効果種の参照禁止）。
2. **Core レジストリ登録 (`src/core/islands/index.ts`)**:
   - `ISLAND_IDS` と `ISLAND_MANIFESTS` へ追加し、`getCoreIslandManifest(id)` と `replayRecord(...)` から解決できるようにする。
3. **Web フレーバー定義・登録 (`src/web/flavors/<id>.ts`, `src/web/flavors/index.ts`, `index.html`)**:
   - `ThemeTokens`（テキストコントラスト・`primaryFg` を含む）、`boardPalette`（`terrain` / `memoryFill`）、日本語ラベル、エピローグ雛形を定義する。
   - `src/web/flavors/index.ts` で、`FlavorIslandId` 型ユニオン（`src/web/flavors/types.ts`）へ新 ID を追加し、`ISLAND_FLAVORS` マップへフレーバー定義を登録し、`ARCHIPELAGO_ISLAND_IDS`（またはアーカイブ枠）へ新 ID を加える（`ISLAND_FLAVORS` は `Record<FlavorIslandId, …>` のため、型ユニオンの追加漏れ・登録漏れは型エラーになる）。`index.html` の `[data-island="<id>"]` 初期スタイルを同期する。
4. **アセット制作・加工・登録（§5 参照）**:
   - 原本 13 必須スロットを `art/<id>/` へ保管（`public/` へ直置き禁止）し、`scripts/assets/process-pack.mjs` で加工、`src/web/asset-pack.ts` に静的登録する（画像未登録でも SVG フォールバックで動作可能）。
5. **AI 対局・二段階バランス検証**:
   - `npm run sim:balance -- --island <id> --noisy-games 40 --seed <未使用帯>` で 4 勝利軸・異常連鎖有無・完走を確認し、本番導入前に `scripts/balance-research/` 準拠の探索→未使用シード帯ホールドアウト（全セル席交換、`forcedCloseCount === 0`）を実施する。
6. **統合テスト・衛生検査**:
   - `node scripts/assets/verify-packs.mjs`（第4島以降は個別に `node scripts/assets/verify-packs.mjs --pack <id>`。`--all` で `pack.json` を持つ全パック）
   - `npm run typecheck && npm run build && npx vitest run`

---

## 4. 新規効果（`Effect`）プリミティブを追加する手順

既存18効果で表現できない新メカニズムを導入する場合は、以下の順に更新する（個別島 ID の `if` 分岐は禁止）：

1. **型と定義検証**: `src/core/effects.ts` に型・タグ（即時／常在／キーワード）・上限を追加し、`src/core/island-validator.ts` の `validateRuleset` に値域・不変条件チェックを追加する。
2. **解決とエンジン**: `src/core/effect-sources.ts`（効力源収集）・`src/core/resolver.ts`（4レイヤー順・決定的解決）・`src/core/engine.ts`（イベント発行・状態遷移）を実装する。
3. **限定情報・非漏洩保証 (`B-04`)**:
   - `src/core/observation.ts` の `PlayerObservation` および `PublicRulesetView` のみで予測・描画できるようにし、`src/web/controller.ts`（`predictCombatFromObservation`・`firstStrikeUncertain`/`counterUncertain`）で未探索・非公開由来の不確定は `?` 化する。
4. **COM AI 対応**: `src/core/ai.ts` で新規効果を自己記述メタデータとして評価へ組み込む（霧境界・決定論維持）。
5. **形式モデル (`formal/f9_extension_effects.qnt`, `formal/witnesses/f9_witnesses.qnt`)**:
   - 凍結済み `F0`〜`F8`（20本）は一切編集せず、`F9` に新規プリミティブの遷移・不変条件・Witness を追加する。
   - `npm run quint:verify:f9`・`npm run mbt:f9:fresh`・`npm run formal:mutation:f9`（新規スクリプト更新含む）をすべて通過させる。

---

## 5. アセットの追加・加工・再生成手順

1. **原本制作（`art/<packId>/<slot>/`）**:
   - アセットファクトリー（MCP `asset_*`）を用いて、13必須スロット（`terrain_mountain`, `feature_{forest,hill,ruins}`, `resource_slot_{1,2,3}`, `facility_{economic,science,defense}`, `capital`, `unit_default`, `icon_island_badge`）を生成する。
   - **`civ_color: true` の `capital` / `unit_default` は `civ_mask.png` と赤基調箇所を備えること。**
   - 原本・`manifest.json`・`request.json`・`sheet.png`・`civ_mask.png` は `art/` 配下のみに置き、**`public/` や Git リポジトリへ直接入れない**（`public/` 衛生原則）。
   - `manifest.json` 内の全モデルライセンスが `Apache-2.0` であることを確認する。
2. **決定論的加工とコンタクトシート確認**:
   - **前提条件**: `process-pack.mjs` は内部で Python 3 + Pillow (`PIL`) を呼ぶため、これらが必要（`pip install Pillow`）。`python3` に Pillow が無い場合は `PYTHON=/path/to/python3 node scripts/assets/process-pack.mjs` で実行する Python を指定できる。一方 `verify-packs.mjs` は純 Node（`node:zlib` で PNG を直接解析）で、Python・画像ライブラリは不要。
   - `scripts/assets/process-pack.py` に `<packId>`（背景色・暗色ライトアウトライン有無）を登録し、以下を実行する：
     - `node scripts/assets/process-pack.mjs`
   - `art/<packId>/contact-sheet.png` および `contact-sheet-gray.png` を目視確認し、透過・明度・陣営A（青）/B（赤）分離・暗色テーマ視認性を検査する。
3. **登録・衛生検査**:
   - 生成された `public/assets/packs/<packId>/pack.json` の実寸 (`width`, `height`) に合わせ、`src/web/asset-pack.ts` に静的登録する（`fetch(` 禁止、`anchor`/`bounds`/`camera` 設定）。
   - `node scripts/assets/verify-packs.mjs --pack <packId>` を実行し（引数なしは既定3島のみが対象）、`ASSET_PACKS` の実オブジェクトを動的 import して 13 必須スロットの登録・実ファイル・IHDR 寸法（`pack.json` と一致）を検証する。あわせて全必須スロット・RGBA 透過・PNG 80KB 以下・Apache-2.0・`public/` 禁止ファイル/文字列 0 件を確認する。
4. **WP-7 外部ブロッカーと将来 `top_down` 再生成手順**:
   - 現行アセットファクトリーは `oblique_35` 固定出力であり、真上/高俯瞰 `top_down` と自由 `style` 拡張が未対応（`M14-Q03`）。このため現時点の全スロットは `camera: "oblique_35"` として登録している。
   - **現行スクリプトは全対象パック一括移行が前提**：`scripts/assets/process-pack.py` は `PACKS` 内の全パックを一括処理して `pack.json` に共通の `camera` 値を書き出し、`scripts/assets/verify-packs.mjs` は引数なしで既定3島のみ、`--all` で `public/assets/packs/` 配下の `pack.json` を持つ全パックを契約検証する（`meta.camera === "oblique_35"` 検査を含む）。1島だけ段階移行する場合は、先に `process-pack.py` をパック別 `camera` 設定／単一パック処理に対応させ、`verify-packs.mjs` もパック別または複数許可カメラ集合の検証へ拡張する必要がある。
   - ファクトリー側が `top_down` カメラに対応し、全対象パックを一括で移行する際は、次の順序で決定論的に差し替える（途中で `verify-packs.mjs` を実行すると、更新前の `camera` や寸法との不一致で失敗するため、検証は最後に行う）：
     1. **原本再生成**：全対象パック（`PACKS` 登録全島）の `art/<packId>/<slot>/request.json` のパラメータ（プロンプト・シード・サイズ）をベースに `top_down` 原本を再生成する。
     2. **加工スクリプト更新・一括再生成**：`scripts/assets/process-pack.py` の `camera` 出力値（`entry["camera"]` と `pack.json` の `"camera"`）・`SLOT_BOUNDS`・必要ならリサイズ長辺とコンタクトシートの `camera` 表記を更新し、`node scripts/assets/process-pack.mjs` を実行して `PACKS` 全パックの配布物と `pack.json` を一括再生成する。
     3. **静的登録と検証スクリプトの同期更新**：`src/web/asset-pack.ts` 内の全対象パック・スロットの `camera` / `width` / `height` / `anchor`（必要なら `bounds`）を新しい実寸に合わせ、あわせて `scripts/assets/verify-packs.mjs` の `meta.camera` 検査を同期更新する。
     4. **全体検証実行**：次の2系統で確認する。
        - `node scripts/assets/verify-packs.mjs --all` が確認する項目（検査対象範囲ごと）：
          - **`public/` 全体の衛生検査**（`public/` 配下全ファイルが対象）：拡張子ホワイトリスト（`.png`/`.json`）・禁止ファイル名・各 PNG の 80KB 以下・RGBA 透過（アルファ範囲）・補助テキストチャンク禁止文字列・JSON の禁止文字列。
          - **`ASSET_PACKS` 全登録参照先の照合**（`src/web/asset-pack.ts` に登録された全パック・全スロットの `spritePath`/`memorySpritePath`/`civVariants.A`/`civVariants.B` が対象）：実ファイル存在と PNG の `IHDR` 寸法が登録 `width`/`height` と一致すること。
          - **対象パックの必須契約検査**（`--all` で `pack.json` を持つ第4島以降を含む全パック、引数なしは既定3島のみ、個別確認は `--pack <packId>`）：`pack.json` の `license`/`camera`（`meta.camera`）・必須13スロットおよび対応バリアントの実在・`ASSET_PACKS`/`pack.json` との `IHDR` 寸法一致・`civ_a !== civ_b`・原本 `manifest.json` の `Apache-2.0`。
        - 別途確認が必要な項目：現行 CLI は `asset-pack.ts` 各スロットの `camera` フィールド値自体、および衛生検査を通る未登録の余剰 PNG ファイルの有無までは照合しない。そのため `asset-pack.ts` 登録スロットの `camera` 一致は手順 3 の変更差分と `tests/unit/web-m14-assets.test.ts`（`entry.camera` の期待値を更新したうえでの実行）で確認し、未登録の余剰 PNG の有無は `git status` 等で別途確認する。

---

## 6. 今回の対象外とした構想（継続開発バックログ）

- **`M14-Q03`**：外部アセットファクトリーの `style` / `top_down` カメラ対応と、対応後の全39アセット再生成（WP-7 外部ブロッカー）
- **`M14-Q04`**：M13 ISMCTS の Web 対戦 AI への昇格判断（現行 Web は M10/M14 準拠 heuristic / noisy-heuristic 互換を維持）
- **複数ユニット種・新アクション種別**：1島1標準ユニット＋共通4手番骨格を越える拡張（海戦専用艦・複数建築/特殊能力等）
- **`terrain.plain` / `terrain.sea` 用フルタイルテクスチャ常時描画**：Option 1 UX の視認性・ヘクス境界判別を優先し、現状は任意スロット（コード描画＋強調色パレット）としている
- **UI 補助アイコンのテーマ別画像化**：視認性・色覚・`< 44px` タップ保証を優先し、当面フラット SVG 共通アイコンで維持
