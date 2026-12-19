# 拡張タッチポイント・効果システム・形式検証方針 仕様書（M14+ 次期設計）

> [!NOTE]
> **本書の位置づけ（ステータス区分）**
> 本書は 2026-12-13 の設計合意（[`decision-log.md`](../decisions/decision-log.md) §24 `M14-D03`・`M14-D04`）に基づく **採択済み次期設計仕様（未実装）** です。
> - **採択済み現行仕様**：[`src/core/`](../../src/core/)（`M10_RULE_CONFIG`）および [`formal/f0_mvp_integrated.qnt`](../../formal/f0_mvp_integrated.qnt)〜[`f8_round_end_balance.qnt`](../../formal/f8_round_end_balance.qnt)。
> - **採択済み次期設計（本書）**：5層＋`IslandManifest` の責務分離、拡張対象13項目の棚卸しと今回スコープ（D3 案A）、MtG流閉じた効果語彙＋4レイヤー解決（D4 案A＋代替ボーナス）、および形式検証 `F9` 拡張方針。
> - **未採択構想（スコープ外）**：任意コードプラグイン、複数ユニット種の徴兵時選択、第3通貨、維持費・破産、任意形状技術ツリー、島を跨ぐ混在対戦。

---

## 1. 責務分離とデータモデル（5層 ＋ `IslandManifest`）

### 1.1 基本方針
本作の拡張基盤は**任意コードを実行できる汎用プラグインシステムではない**。
現行の純粋コア（[`src/core/`](../../src/core/)）と表現層（[`src/web/`](../../src/web/)）の境界、および形式検証・シミュレータの独立性を保ちながら、**データ定義＋定義済み効果の組み合わせ**で複数の浮島を安全に駆動する。

### 1.2 5層＋`IslandManifest` の責務と依存方向

```mermaid
flowchart TD
    IM["IslandManifest<br/>島の識別子・対応シナリオ・メタ情報"]
    RS["RulesetDefinition<br/>[src/core] 純粋ルールデータ・効果参照"]
    SC["ScenarioDefinition<br/>[src/core] 盤面グラフ・地形・初期配置・資源/遺跡"]
    FL["FlavorDefinition<br/>[src/web] 名称・説明文・UIテーマ・音響プリセット"]
    AP["AssetPackManifest<br/>[src/web / public] 論理アセットID → 実画像・アンカー"]
    EN["Engine<br/>[src/core] 共通状態遷移・効果解決・静的検証・決定論"]
    SIM["Sim / AI<br/>[src/core/ai, src/sim] 観測射影・効果自己記述評価"]
    FM["Formal<br/>[formal/] F0–F8凍結 + F9拡張効果不変条件"]

    IM --> RS
    IM --> SC
    IM --> FL
    IM --> AP
    EN --> RS
    EN --> SC
    SIM --> EN
    FM -. 照合/MBT .-> EN
```

| 層 | 配置先 | 責務 | 依存禁止ルール |
|---|---|---|---|
| **Engine** | `src/core/` | 共通の状態機械、交互手番、行動枠、補給BFS、戦闘、霧射影、Mulberry32 PRNG、定義済み効果の実行、4レイヤー合成、`validateRuleset`/`validateScenario`、共通不変条件の保証 | 特定の島ID・文明ID・資源ID文字列への分岐を持たない。`Flavor`/`AssetPack` を import しない |
| **Ruleset** | `src/core/islands/`（またはJSONロード検証済みデータ） | 整数パラメータ、タイル/資源定義、ユニット定義（1島1アーキタイプ）、文明定義、三択プール（代替ボーナス含む）、技術データ（3+1枠）、勝利条件数値パラメータ、効果参照一覧 | DOM・画像パス・表示文言を持たない（翻訳/表示キーのみ、またはID対応） |
| **Scenario** | `src/core/islands/` | `MapGraph`（`odd-r` ヘクスまたはカスタムグラフ）、地形/特徴配置、初期道路、首都、初期領有、初期部隊位置、資源スロット/遺跡スロット配置、対称性メタデータ | ルール計算式や表示文言を持たない |
| **Flavor** | `src/web/flavors/` | 島名・世界観紹介・文明称号/紋章/伝承・技術/施設/資源/三択の名称と説明・ルールガイド・勝利エピローグ・CSSテーマトークン・BGM/SEプリセットID | ロジック・数値計算・乱数を一切持たない（純粋データ） |
| **AssetPack** | `public/assets/packs/<packId>/` + `art/<packId>/` | 論理アセットID（`terrain.*`, `feature.*`, `resource.*`, `facility.*`, `capital`, `unit.default`, `icon.*`）と画像パス・`anchor`・`bounds`・`civMask` 情報 | ゲーム状態や数値バランスに影響を与えない |
| **IslandManifest** | `src/core/islands/`（メタ）＋ `src/web/` 束ね | 上記4データ（`rulesetId`, `defaultScenarioId`, `flavorId`, `assetPackId`）を1つの「遊べる浮島」として束ねる | 島を跨ぐ混在マージは行わない |

### 1.3 主要データ型スケッチ（TypeScript 設計契約）
```ts
// Ruleset: コアロジックが受け取る純粋ルール定義
export interface RulesetDefinition {
  readonly id: string
  readonly schemaVersion: 1
  readonly baseConfig: RuleConfig // 数値パラメータ・フラグ・勝利閾値
  readonly unitArchetypes: Readonly<Record<string, UnitArchetypeDefinition>> // データ上は複数可、M14は既定1種解決
  readonly tileSpecs: Readonly<Record<string, TileSpecDefinition>>           // 地形/特徴/資源スロットごとの基礎産出+mod
  readonly civilizations: Readonly<Record<string, CivilizationDefinition>>   // 数値補正 + mod(最大2)
  readonly ruinsPool: readonly RuinsOptionDefinition[]                       // 三択プール(各候補mod最大2)
  // 永続紋章上限(3)到達時／同一紋章の重複取得時の代替ボーナス。非紋章即時効果（GrantTreasury/GrantScience/HealActorUnit）のみ1〜2件（B-02）
  readonly emblemOverflowFallback: readonly NonEmblemInstantEffectSpec[]
  readonly techOverrides: TechMetadataDefinition                             // 3+1枠の前提数/コスト/伝播遅延
  readonly revision: string // 内容ハッシュ。算出規則は下記「改訂ハッシュの入力規則」。ReplayRecord.rulesetRevision と照合する（B-03）
}

// タイル種ごとの定義。基礎産出（firstArrivalYield / stableYield）は資源固有効果2枠（effects）と分離し、Mod上限2を圧迫しない（B-01）
export interface TileSpecDefinition {
  readonly id: string
  readonly passable: boolean
  // 先着産出。未指定時は 0（デフォルト Resource は baseConfig の resourceFirstArrivalTreasury / resourceFirstArrivalScience を参照）
  readonly firstArrivalYield?: { readonly treasury?: number; readonly science?: number }
  // 手番末の安定産出（接続／飛び地別）。未指定時は 0
  readonly stableYield?: {
    readonly treasury: number
    readonly enclaveTreasury: number
    readonly science: number
    readonly enclaveScience: number
  }
  readonly effects: readonly EffectSpec[] // 上限: 2（基礎産出は含めない）
}

// 公開ルール射影（B-04）。RulesetDefinition から非公開・シード情報を型レベルで除いた射影。
// baseConfig.resourceVariants（未探索資源配置）・baseConfig.rngSeed 等は含めない。
// UI予測・限定情報AI・hasHiddenUncertainty の判定は PlayerObservation と PublicRulesetView のみを入力とする。
export type PublicRuleConfig = Omit<RuleConfig, "resourceVariants" | "rngSeed">
// 保存・照合用の revision（rulesetRevision）は非公開値（resourceVariants・rngSeed）を含む元定義から算出されるため、公開射影には含めない。
// これにより、非公開値だけが異なる2状態で PublicRulesetView と PlayerObservation が完全に同一になり、非公開値が予測/AI入力へ漏れない。
export interface PublicRulesetView extends Omit<RulesetDefinition, "baseConfig" | "revision"> {
  readonly baseConfig: PublicRuleConfig
}
// 生成関数：RulesetDefinition → PublicRulesetView。非公開フィールドを取り除くだけの純関数（副作用・乱数なし）
export declare function projectPublicRuleset(ruleset: RulesetDefinition): PublicRulesetView

// 改訂ハッシュの入力規則（B-03）：
//   入力：トップレベルの revision（rulesetRevision / scenarioRevision）フィールドを除外した値を、再帰的正規シリアライザ canonicalJson(value) に渡して得た文字列の UTF-8 バイト列（循環参照を避けるため自身を入力に含めない）。
//   canonicalJson(value)：純粋関数。オブジェクトは全キーを UTF-16 コード単位昇順（JS の a < b ? -1 : a > b ? 1 : 0）にソートし、
//         "{" + keys.map(k => JSON.stringify(k) + ":" + canonicalJson(obj[k])).join(",") + "}" で直接連結する。
//         配列は要素順を保ち、プリミティブは JSON.stringify(value) を用いる。
//         ※「キーを並べ替えたオブジェクトを JSON.stringify に丸ごと渡す」方式は禁止。"2" や "10" のような整数形式キーは
//           JavaScript が数値順に自動整列し、UTF-16 コード単位順と食い違うため（resourceVariants の TileId キー等が該当）。
//         ※ Unicode コードポイント順ではなく UTF-16 コード単位順で統一するため、サロゲートペア（例 U+10000）は U+E000 より前に並ぶ。
//   計算：32-bit FNV-1a（offset basis 0x811c9dc5、prime 0x01000193、各バイト b で h ^= b; h = Math.imul(h, 0x01000193) >>> 0）。
//   出力：8桁小文字16進文字列（ゼロ埋め）。
//   既知テストベクトル（Node UTF-8 バイト列で検証済み）："{}" → "5465b825"、'{"id":"test"}' → "9fddad40"。
//     数値キーを含むネスト：canonicalJson({ id: "probe", nested: { "10": "x", "2": "y" } }) → '{"id":"probe","nested":{"10":"x","2":"y"}}' → "0e2c6007"。
//     UTF-16 コード単位順検証：canonicalJson({ "\uE000": 1, "\u{10000}": 1 }) → '{"\u{10000}":1,"\uE000":1}'（UTF-8 FNV-1a → "361346d3"；コードポイント順の "ee08d599" と区別）。

// ScenarioDefinition も同様に内容ハッシュ `revision` を持つ（ReplayRecord.scenarioRevision と照合）。
// 初期道路は ScenarioDefinition.initialRoads: readonly { tileId: number; traffic: number }[] で宣言する（M-01、archipelago §5.3）。

// 1島1アーキタイプ運用（D3 案A）だが、将来複数種徴兵へ拡張可能なテーブル型
export interface UnitArchetypeDefinition {
  readonly id: string // 既定 "default"
  readonly maxHp: number
  readonly attackPower: number
  readonly moveLimit: number
  readonly rangedAttackPower: number
  readonly rangedCounterPower: number
  readonly recruitCost: number
  readonly effects: readonly EffectSpec[] // 上限: 2
}

// リプレイ用コマンド集合：手番終了は UnitCommand に含まれないため明示的に和型へ加える（B-03）
export type ReplayCommand = UnitCommand | { readonly kind: "EndPlayerTurn" }

// リプレイ完全再現用の最小レコード（Flavor/AssetPack に依存しない）
export interface ReplayRecord {
  readonly schemaVersion: 1
  readonly islandId: string
  readonly rulesetId: string
  readonly rulesetRevision: string   // RulesetDefinition.revision（内容ハッシュ）。WP-5 で定義が更新されても旧試合を再現可能にする
  readonly scenarioId: string
  readonly scenarioRevision: string  // ScenarioDefinition.revision（内容ハッシュ）
  readonly civA: string
  readonly civB: string
  readonly rngSeed: number           // 再生時の PRNG 初期シード。常に RulesetDefinition.baseConfig.rngSeed より優先（下記「シード優先順」）
  readonly commands: readonly ReplayCommand[]
}
```

- `ReplayCommand` の再生経路：`UnitCommand` は通常のコマンド適用APIへ、`EndPlayerTurn` は手番終了専用APIへ振り分ける（現行 `src/sim/actions.ts` と同じ構造をコア側に持つ）。パスのみの手番、領有確定から `RuinsRewardChoice` に入る手番、三択選択（選択コマンドは `UnitCommand` 側の既存選択コマンド）も同じ列で表現できなければならない。
- **シード優先順（B-03）**：`ReplayRecord.rngSeed` は常に `RulesetDefinition.baseConfig.rngSeed` を上書きし、再生・復元は `initRngState(record.rngSeed)` で初期化する。通常の新規対局では `createInitialState` のオプション `rngSeed ?? ruleset.baseConfig.rngSeed` を解決して `ReplayRecord.rngSeed` に記録するため、両者は常に同一値になる。
- 再生時は `rulesetRevision` / `scenarioRevision` が手元定義の内容ハッシュと一致しない場合、再生を拒否する（`RangeError`）。定義改訂は新しい `revision` として不変に保存し、旧 `revision` の定義も再生用に参照可能とする。

---

## 2. 互換性境界・保存・リプレイ・既存プリセット保護

- **島間互換性**：D1 案A に従い、島を跨いだ文明・三択・ルールの混在互換は**保証しない**。`validateIslandManifest` により `Scenario` が要求する資源スロットID・特徴IDが `Ruleset.tileSpecs` に存在することを起動時およびビルド時テストで検査する。
- **リプレイと保存**：`ReplayRecord` は `islandId`・`rulesetId`・`rulesetRevision`・`scenarioId`・`scenarioRevision`・`civA`・`civB`・`rngSeed`・`commands: readonly ReplayCommand[]`（`EndPlayerTurn` を含む）のみを記録し、旧M10互換を含む全島で決定論的に同一終局へ再生できなければならない（B-03）。
- **進行途中の保存復元（必須契約）**：進行途中の試合の復元は、ロードマップ §4.2 と同じく**必須契約**とする。復元は「初期状態＋コマンド列の接頭辞」の再生で行い、`pendingRuinsChoices`（保留中の遺跡三択キュー）・`factionEmblems`・`fog`（探索済み記憶スナップショット）・`rngState`（Mulberry32 内部状態）をすべて再生結果から再構成する。これらを `ReplayRecord` に別途直接保存しない（二重管理による不整合防止）。接頭辞再生結果と通しの再生結果で、同じ長さの位置の状態・観測・PRNG状態が一致することを、接頭辞コマンド列再生による完全再構成として検証する。さらに、元の対局でその位置に記録した `pendingRuinsChoices`・`factionEmblems`・`fog`・`rngState` と、接頭辞再生で再構成した値が完全一致することを照合する（元プレイの記録との照合契約）。
- **改訂ハッシュ**：`rulesetRevision` / `scenarioRevision` は §1.3 の規則（`revision` 除外・再帰的正規シリアライザ `canonicalJson`〔全キーを UTF-16 コード単位昇順 `a < b ? -1 : a > b ? 1 : 0` に整列し、`JSON.stringify` へオブジェクトを丸ごと渡さず直接連結〕の UTF-8 バイト列・32-bit FNV-1a・8桁小文字16進。既知ベクトル `"{}"`→`"5465b825"`、`'{"id":"test"}'`→`"9fddad40"`、数値キー含むネスト `canonicalJson({id:"probe",nested:{"10":"x","2":"y"}})`→`"0e2c6007"`、UTF-16 順検証 `{"\uE000":1,"\u{10000}":1}`→`"361346d3"`）で算出する。
- **リプレイ検証の対象（必須条件を分離。ロードマップ §4.2）**：
  - **全4定義（互換 `classic_mediterranean`・島1・島2・島3）で必須**：パスのみの手番、通常コマンド、遺跡三択選択（該当プールがある定義）、終局、および途中接頭辞再生による保存状態の再構成。
  - **島3専用フィクスチャで必須**：紋章上限3超過時の代替ボーナス変換、および同一紋章重複取得時の代替ボーナス変換（紋章を持たない他の3定義には要求しない）。
- **既存資産保護**：[`src/core/ruleset.ts`](../../src/core/ruleset.ts) の凍結プリセット（`M3_RULE_CONFIG`〜`M10_RULE_CONFIG`）および [`src/core/map-graph.ts`](../../src/core/map-graph.ts) の既存5盤面（`BOARD_IDS`）は既存の単体テスト・MBT・バランス研究スクリプトの再現性のため破壊せず維持し、M10 仕様は新基盤上の `classic_mediterranean` としても等価表現できる構造にする。

---

## 3. 拡張対象13項目の棚卸しと今回実装スコープ

D3 の合意（**案A：1島1アーキタイプ＋閉じた効果語彙＋2通貨・3+1技術枠固定**）に基づき、全13候補を11観点で棚卸しする。

| 対象 | ① 現在の実装箇所 | ② 変更可能にする理由 | ③ 入力と出力 | ④ 適用タイミング | ⑤ 宣言的データ表現 | ⑥ 既定効果組合せ | ⑦ エンジン新規機能 | ⑧ AI / UI / 保存・リプレイ影響 | ⑨ 形式検証影響 | ⑩ 壊してはいけない不変条件 | ⑪ 今回実装 vs 後回し |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **1. マップ** | [`map-graph.ts`](../../src/core/map-graph.ts) (`BOARD_PRESETS`), [`experimental-boards.ts`](../../src/sim/experimental-boards.ts) | 島2のチョークポイント橋梁等、盤面構造そのもので体験を変えるため | **入**: `ScenarioDefinition`（サイズ・地形・辺・初期道路・配置）<br>**出**: 凍結 `MapGraph`＋初期状態 | 試合開始時（`createInitialState`） | **可** | 該当なし（グラフデータ） | 不要（既存 `buildHexGrid`/`buildCustomGraph` を拡張し初期道路・特徴スロットを追加） | AI: `topology` 非依存継続<br>UI: `layoutMeta` 自動描画<br>保存: `scenarioId` | グラフ無向性・自己ループ禁止・対称性検査は静的検証＋`F9`前提に収める | 首都の陸固定、初期部隊非スタック、海/山上の初期配置禁止 | **今回実装** |
| **2. 地形** | [`types.ts`](../../src/core/types.ts) (`Terrain`, `LandFeature`), [`resolver.ts`](../../src/core/resolver.ts#L271), [`validation.ts`](../../src/core/validation.ts#L114) | 島ごとに森・丘・特殊地形の戦術的意味（例：島3の道路化1回）を変えるため | **入**: `TileSpecDefinition`（基礎通行可否＋最大2効果）<br>**出**: 戦闘修正・移動・道路閾値・回復 | 戦闘時・進入判定時・道路判定時・手番末 | **可** | **可**（`CombatAtkMod`, `CombatDefMod`, `RoadThresholdOverride`, `TerrainRegenerate`） | **小**（直書き `Forest`/`Hill` 分岐を効果参照へ置換） | AI: 地形効果メタ読み取り<br>UI: ツールチップ内訳表示<br>リプレイ: `rulesetId` で確定 | 道路閾値 `>=1`、山進入不可・海非領有の維持 | 海は絶対非領有・施設不可、通行履歴単調増加、ダメージ `>=1` | **今回実装** |
| **3. ユニット** | [`types.ts`](../../src/core/types.ts#L61-L74) (`TurnUnit`), [`ruleset.ts`](../../src/core/ruleset.ts#L27-L34) | 島2（重装鈍足）と島3（森再生・初領有回復）で駒の個性を出すため | **入**: `UnitArchetypeDefinition`（能力値＋最大2効果）<br>**出**: 部隊上限HP・火力・移動・能力効果 | 初期生成・徴兵・移動・戦闘・手番末 | **可** | **可**（`TerrainRegenerate`, `CaptureHeal`, `FirstStepScout` 等） | **中**（`TurnUnit` に `archetypeId` 保持＋効果フック評価。**複数種選択徴兵UI/コマンドは除外**） | AI: 能力値と再生/回復評価<br>UI: 選択ドックにキーワード表示<br>リプレイ: `rulesetId` で確定 | `F9` でHP範囲・MP上限・スタック禁止を維持 | 1マス1部隊、HP `0..maxHp`、消滅時 `OFF_BOARD(-1)`、行動後移動不可 | **今回実装（1島1種運用）**<br>※複数種選択徴兵は**後回し** |
| **4. 資源** | [`ruleset.ts`](../../src/core/ruleset.ts#L7-L20) (`RESOURCE_VARIANTS`), [`economy.ts`](../../src/core/economy.ts#L54-L195), [`ai.ts`](../../src/core/ai.ts#L309-L326) | 現行11種の直書き資源分岐を撤廃し、島ごとに3種等の資源効果を自由定義するため | **入**: `TileSpecDefinition`（資源スロットID＋産出/常在効果最大2個）<br>**出**: 先着/安定産出、接続割引・バフ | 初回領有時・手番末生産時・コスト/戦闘計算時 | **可** | **可**（`YieldMod`, `FirstArrivalYieldMod`, `ConnectedCostDiscount`, `AutoHealMod`, `CombatDefMod`） | **小**（`economy.ts` と `ai.ts` の文字列スイッチ撤去・共通効果評価器へ統一） | AI: 文字列依存排除<br>UI: `BreakdownEntry` 表示<br>霧: 未探索資源の効果/配置非漏洩 | 同一 `stackKey` 非累積、`harvestedThisTurn` 二重収穫防止 | 1マス1ターン1収穫、先着は施設除外（C-03）、コスト下限 `0` | **今回実装（タイル効果統合）**<br>※第3通貨追加は**後回し** |
| **5. 文明** | [`civilizations.ts`](../../src/core/civilizations.ts), [`ruleset.ts`](../../src/core/ruleset.ts#L139-L148) | 島ごとに世界観に沿った5文明と固有能力を持たせるため | **入**: `CivilizationDefinition`（名称キー＋数値補正＋効果最大2個）<br>**出**: 勢力別初期状態・常在効果 | 試合開始時・各計算フック時 | **可** | **可**（`InitialTech`, `VictoryThresholdMod`, `FirstStepScout`, `CombatAtkMod` 等） | **極小**（`civilizations.ts` の固定5IDを `Ruleset` 定義参照へ拡張） | AI: 文明効果考慮<br>UI: 島専用セットアップカード<br>リプレイ: `civA`/`civB` ID保持 | 初期技術は `techFirstUnlockedTurn=null`（伝播させない） | 文明差によるルール不変条件破壊禁止、霧非漏洩維持 | **今回実装** |
| **6. 経済** | [`economy.ts`](../../src/core/economy.ts), [`ruleset.ts`](../../src/core/ruleset.ts#L43-L92) | 島2（安価な施設・高価な徴兵・調整収入）のように経済テンポを変えるため | **入**: `baseConfig` 経済数値＋`YieldMod`/`ConnectedCostDiscount` 効果<br>**出**: 国庫/科学増減、実効建設/徴兵費 | 初領有・建設・徴兵・追加研究・手番末生産 | **可** | **可** | **不要**（既存の計算式を効果レイヤーに通すのみ） | AI: `EconomicSnapshot` 動的参照<br>UI: 実効コスト表示<br>保存: 変更なし | 国庫・コスト非負、二重収穫防止 | 非負整数国庫・コスト、接続 vs 飛び地単価の一貫性、維持費破産なし | **今回実装（既存枠調整）**<br>※維持費・破産は**後回し** |
| **7. 科学** | [`types.ts`](../../src/core/types.ts#L22-L25), [`resolver.ts`](../../src/core/resolver.ts#L407-L499) | 島ごとに技術コスト・前提数・伝播遅延・解禁時の表現を変えるため | **入**: `TechMetadataDefinition`（3先行+1終端のコスト・前提数・遅延・解禁効果参照）<br>**出**: 解禁可否・伝播・終端勝利 | 技術取得時・手番交代伝播判定時 | **可**（枠固定） | 一部可（数値＋定義済み解禁効果参照） | **極小**（終端条件・コスト・遅延のデータ参照整理） | AI: 動的コスト判定<br>UI: 技術オーバーレイ名称・効果同期<br>霧: 非漏洩維持 | 終端技術は伝播しない、前提数 `0..3` | `TECH_IDS` 順序・重複なし、終端技術非伝播、取得コスト非負 | **今回実装（3+1枠固定）**<br>※任意DAG技術ツリーは**後回し** |
| **8. 探索（遺跡）** | [`ruins.ts`](../../src/core/ruins.ts), [`resolver.ts`](../../src/core/resolver.ts#L649-L833) | 島2（工業三択）・島3（変異紋章三択）の報酬体験を作るため | **入**: `ruinsPool[]`（候補各効果最大2個）＋`emblemOverflowFallback`<br>**出**: 3候補抽選→即時効果／永続紋章適用 | 未踏破遺跡の初回領有時→`RuinsRewardChoice` | **可** | **可**（`GrantTreasury`, `GrantScience`, `HealActorUnit`, `GrantFactionEmblem`） | **中**（`EngineState` へ `factionEmblems[player]` 追加＋上限3超過時の代替ボーナス変換） | AI: `scoreRuinsRewardOption` が効果配列を評価<br>UI: 三択カード＋獲得紋章バッジ<br>霧: 相手フェーズ秘匿 | `F7`/`F8` の3候補提示・PRNG消費回数一定・手番独占防止を維持 | `RuinsRewardChoice` フェーズ排他性、PRNG消費条件、プール3件以下時非消費 | **今回実装** |
| **9. 勝利条件** | [`victory.ts`](../../src/core/victory.ts), [`resolver.ts`](../../src/core/resolver.ts#L847-L947) | D1追補のとおり、島2・島3のバランスに合わせて勝利閾値やVP係数を調整するため | **入**: `baseConfig` 勝利閾値/VP係数＋`VictoryThresholdMod` 効果<br>**出**: 即時/ラウンド末/10T VP勝敗 | 手番末（首都即時・B末経済/科学・10T末VP） | **可**（数値パラメータ） | **可**（`VictoryThresholdMod`） | **不要**（既存 `VictoryOutcome` 判定構造を維持） | AI: 閾値動的参照<br>UI: 上部勝利進捗バー同期<br>保存: 変更なし | 閾値 `>=1`、同時達成タイブレークと決着後状態凍結 | 同時成立の決定論処理、決着後操作全拒否（`invP11`）、10T有限停止 | **今回実装（数値調整）**<br>※別アルゴリズム勝利は**後回し** |
| **10. ターン進行** | [`resolver.ts`](../../src/core/resolver.ts#L762-L998) | 島3の「森上再生」「初領有回復」などを安全に発火させるため | **入**: 限定ライフサイクルフックへの効果登録<br>**出**: 8段階パイプライン内の決定論適用 | `Capture`, `Combat`, `EndTurnPostSupply`, `TurnStart` | **可** | **可** | **小**（8段階パイプラインの指定箇所で効果一覧を走査） | AI: 予測計算に反映<br>UI: 予定/イベント演出へ反映 | 0連鎖（他フック再発火禁止）により状態遷移段数を固定 | 8段階順序（領有→補給→首都→生産→回復→勝利→次手番）の不変性 | **今回実装（限定フックのみ）** |
| **11. アセット** | `public/assets/resources/`, [`board.ts`](../../src/web/board.ts) | 島1・2・3で画風・モチーフを全面差し替えし、未生成時もSVGで遊べるようにするため | **入**: `AssetPackManifest`（論理ID→PNG・`anchor`・`civMask`）<br>**出**: 盤面/UIへの描画要素 | 描画時（`renderBoardSvg` 等） | **可** | 該当なし | **不要**（`src/core/` 無関係、`src/web/` のみ） | AI/保存/リプレイ/形式検証に**影響ゼロ** | 影響なし | 未探索タイルへの画像非描画（霧漏洩ゼロ）、`public/` に中間ファイル非混入 | **今回実装** |
| **12. UI** | [`index.html`](../../index.html), [`flavor.ts`](../../src/web/flavor.ts), [`board.ts`](../../src/web/board.ts), [`main.ts`](../../src/web/main.ts) | 盤面主役UX（指標A `>= 82%`／指標B `>= 60%`、定義は UX仕様 §3.1）への刷新と、島ごとのテーマ・能力表示に対応するため | **入**: `FlavorDefinition` + `PlayerObservation` + `BreakdownEntry[]`<br>**出**: DOM/SVG表示 | 常時・選択時・ホバー/タップ・モーダル | **可**（テーマ＆文言） | 自己記述効果ラベル生成 | **不要**（`src/core/` 無関係、`src/web/` の刷新） | 保存/リプレイ/形式検証に**影響ゼロ** | 影響なし | `PlayerObservation` 以外の生 `EngineState` 直接参照禁止、霧非漏洩 | **今回実装** |
| **13. AI** | [`ai.ts`](../../src/core/ai.ts), [`src/sim/objectives.ts`](../../src/sim/objectives.ts), [`ismcts.ts`](../../src/sim/ismcts.ts) | 島2・島3でルールや資源効果が変わっても、ヒューリスティックとISMCTSが賢く動くため | **入**: `AiDecisionContext`（+`Ruleset` 効果メタデータ）<br>**出**: `AiCommand`＋スコア | AI手番（Webおよび `sim`） | 効果メタ参照へ変更 | 効果カテゴリ別に評価関数を対応 | **中**（`ai.ts` / `objectives.ts` / `determinize.ts` の資源直書き削除→共通効果評価化） | UI: AI計算時間は従来帯維持<br>保存/リプレイ: 変更なし | 形式検証対象外（ただし観測境界テストで非チート検証） | 霧外情報（未探索資源/地形/敵紋章）の完全非参照・非チート原則 | **今回実装** |

---

## 4. 効果システム仕様（D4 案A ＋ 紋章超過代替ボーナス）

### 4.1 閉じた効果語彙（全18プリミティブ・3カテゴリ）
すべての効果はエンジン側で型定義された**閉じた語彙（Union型）**のみで構成される。新規プリミティブを追加しない限り、各島はこれらの組み合わせのみで表現する。

#### (A) 常在修飾（Static Modifiers）
> **全10種の常在修飾プリミティブ（`CombatAtkMod` / `CombatDefMod` / `CounterAtkMod` / `IgnoreTerrainDefense` / `YieldMod` / `FirstArrivalYieldMod` / `ConnectedCostDiscount` / `VictoryThresholdMod` / `RoadThresholdOverride` / `AutoHealMod`）は `stackKey: string`（非空）を必須パラメータとして持つ**（B-02）。同一エンティティ内で `(kind, stackKey)` が重複する定義は `validateRuleset` が `RangeError` で拒否する。
| プリミティブID | パラメータ | 適用フック / 計算対象 | `stackKey` 規則 | 霧秘匿・AI扱い | 主な利用先 |
|---|---|---|---|---|---|
| `CombatAtkMod` | `delta: number`, `appliesTo: "melee_first" \| "melee_all" \| "ranged_first" \| "all_first"`, `condition?: "always" \| "stationedAtTurnStart" \| "stationedHill"`, `scope?: "tile" \| "connectedEmpire" \| "faction"`, `stackKey: string` | `appliesTo` で近接先制／近接先制＋近接反撃／遠距離先制／近接・遠距離先制を指定（**明示必須**、暗黙の既定フックは置かない）。`condition` は発火条件、`scope` は適用先 | 同一キー非累積 / 異種合算 | 視界内/攻撃予想のみ可視 | 丘(`appliesTo: "all_first", condition: "stationedHill", scope: "tile"`)、旧 `iron_atk`(`appliesTo: "melee_all", scope: "connectedEmpire"`＝近接先制と近接反撃に適用、遠距離非適用)、島3 棘牙紋章(`all_first, scope: "faction"`) |
| `CombatDefMod` | `delta: number`, `appliesTo?: "all" \| "first_and_ranged_counter"`, `scope?: "tile" \| "connectedEmpire" \| "faction"`, `stackKey: string` | 被ダメージ軽減。`appliesTo` 未指定は `"all"`（全戦闘）、`"first_and_ranged_counter"` は近接/遠距離の先制と遠距離反撃に効き近接反撃には効かない（現行の森・防衛施設の挙動）。`tile`＝部隊が当該タイル上にいる場合、`connectedEmpire`＝発生元（資源タイル等）が自軍首都へ補給接続している間、自軍の全防御部隊へ適用、`faction`＝勢力の全防御部隊へ無条件適用（紋章用） | 同一キー非累積 / 異種合算 | 記憶は最終観測値、未探索秘匿 | 森(-1)、防衛施設(-1)、島3 甲殻菌床(`spore_chitin_def`)/硬殻紋章(`emblem_shell`、`scope: "faction"`) |
| `CounterAtkMod` | `delta: number`, `stackKey: string` | 近接/遠距離 反撃威力 | 同一キー非累積 / 異種合算 | 視界内のみ可視 | 将来調整・島固有能力向け |
| `IgnoreTerrainDefense` | `amount: number`, `stackKey: string` | 防御側の**地形・特徴由来の `CombatDefMod` のみ**を最大 `amount` 相殺（上限は防御側の地形軽減分）。施設・資源・紋章由来の防御は相殺しない | 同一キー非累積 | AIダメージ計算式へ自動組込 | 島3 毒胞子氏族(`amount: 1, stackKey: "civ_venom_ignore_terrain"`) |
| `YieldMod` | `currency: "treasury" \| "science"`, `connected: number`, `enclave: number`, `scope: "tile" \| "capital" \| "connectedEmpire"`, `stackKey: string` | 手番末安定生産。`tile`＝そのタイルの産出（**タイル単位評価**：同種資源2マスなら各マスが産出し、`stackKey` 除重は同一タイル内の効果同士のみ）、`capital`＝自軍首都を1回、`connectedEmpire`＝接続中の勢力に1回 | 同一キー非累積（同一タイル内） / 異種合算 | 相手勢力の生産合計は秘匿 | 麦(`grain`)、鉱石(`ore1`/`ore2`/`ore_front`、`scope: "tile"`)、島3 蜜露茸(`tile`)・結晶胞子株紋章(`scope: "capital", connected: 1, enclave: 0`) |
| `FirstArrivalYieldMod` | `currency: "treasury" \| "science"`, `amount: number`, `scope?: "tile" \| "capital" \| "connectedEmpire"`, `stackKey: string` | **発動条件**：中立・敵領奪取を問わず、陸マスを新規領有した時点（`!harvestedThisTurn` 条件、施設は除外：C-03）。1T1回制約継承 | 同一キー非累積 / 異種合算 | 未探索タイルは秘匿 | 麦、鉱石(`ore_front`)、島3 光胞子嚢・貪食根系株 |
| `ConnectedCostDiscount` | `target: "recruit" \| "facility"`, `discount: number`, `stackKey: string` | 接続領有時に徴兵または全施設コスト割引（下限0） | 同一キー非累積 / 異種合算 | 自領接続時はUI実効コストへ即反映 | 鉄(`iron_recruit_0t`, `iron_fac_0t`)、島2 石炭坑/重鋼炉、島3 甲殻菌床 |
| `VictoryThresholdMod` | `target: "econTreasury" \| "finalTechCost"`, `delta: number`, `stackKey: string` | 経済勝利必要資金／終端技術解禁コスト変更 | 同一キー非累積 / 異種合算 | 相手文明値はセットアップ公開、紋章は霧準拠（または非公開） | 経済文明(`-6`)、科学文明(`-4`) |
| `RoadThresholdOverride` | `threshold: number` (`>=1`), `stackKey: string` | そのタイルの道路/航路化必要通行回数 | **L2上書き：`min`（最小値採用）。同一エンティティ内の `(kind, stackKey)` 重複は静的検証で拒否** | タイル種別が視界/記憶で見えれば表示 | 島3 胞子森(`RoadThresholdOverride(1)`) |
| `AutoHealMod` | `delta: number`, `scope?: "tile" \| "connectedEmpire" \| "faction"`, `stackKey: string` | 手番末の接続領上自動回復量加算（`connectedEmpire`＝発生元資源が接続している間、接続領上の自軍部隊全体） | 同一キー非累積 | 予測回復ラベル・AI生存評価に反映 | `iron_heal_0t`、島3 蜜露茸(`nectar_heal`)/速脈紋章 |

#### (B) キーワード能力（Keywords）
| キーワードID | パラメータ | 発火タイミング | 動作仕様 | 主な利用先 |
|---|---|---|---|---|
| `FirstStepScout` | `mode: "first_step" \| "first_step_once" \| "every_step" \| "range2"` | 移動直後の視界同期 | M9/M10偵察視界モードを汎用能力として保持 | 全島の偵察文明（`first_step_once`） |
| `TerrainRegenerate` | `feature: LandFeature`, `amount: number` | 手番末（自動回復段階） | 生存部隊が指定特徴のタイル上に滞在していれば、補給接続に関わらず `amount` 回復（上限 `maxHp`） | 島3 ユニット共通キーワード（`Forest`, 1） |
| `InitialTech` | `tech: TechId` | 試合開始時 | 初期技術として付与（`techFirstUnlockedTurn = null` のため自動伝播させない） | 全島の軍事文明（`Combat`） |
| `CaptureHeal` | `amount: number` | 手番末 ① `captureStations`（領有確定）段階 | 当該ターンにその部隊が新たに自軍領へ変えた陸マス（中立・敵領奪取を問わず `prev.owner !== activePlayer`）で発動し、`amount` 回復（上限 `maxHp`）。**1手番1部隊1回のみ**。遺跡選択保留時はこの段階で中断し再発火しない（§4.3 回復順序） | 島3 ユニット共通キーワード（1） |

#### (C) 即時効果（Instant Effects — 三択ボーナス・代替ボーナス用）
| プリミティブID | パラメータ | 動作仕様 |
|---|---|---|
| `GrantTreasury` | `amount: number` | 手番勢力の国庫に `amount` 加算 |
| `GrantScience` | `amount: number` | 手番勢力の科学に `amount` 加算 |
| `HealActorUnit` | `amount: number` | 遺跡を発見した部隊が生存中なら `amount` 回復（上限 `maxHp`） |
| `GrantFactionEmblem` | `emblemId: string`, `labelKey: string`, `effect: StaticModifierSpec` | 勢力の `factionEmblems[player]` に永続紋章を1つ追加（上限3個）。**評価時点で「所持紋章数 `>= 3` または 同一 `emblemId` を既に所持」の場合は紋章を追加せず、`Ruleset.emblemOverflowFallback`（非紋章即時効果の配列）を適用する**（§4.2 真理値表） |

### 4.2 Mod数上限・紋章上限・不変条件
1. **静的配置の上限（各対象最大2個）**：
   - `UnitArchetypeDefinition.effects.length <= 2`
   - `TileSpecDefinition.effects.length <= 2`
   - `CivilizationDefinition.effects.length <= 2`
   - `RuinsOptionDefinition.effects.length <= 2`
2. **試合中の永続紋章上限（1勢力最大3個）**：
   - `state.factionEmblems[player].length <= 3`
   - 4個目以降、または同一 `emblemId` の再取得となる `GrantFactionEmblem` を選んだ場合は **代替ボーナス（`emblemOverflowFallback`）** へ自動変換される。この仕様により、**候補プールから紋章カードを動的に削除する必要がなくなり、「プール数が5件なら常に重複なし3件を引き、Mulberry32を3回進める」不変条件とUI選択可能性が保たれる**。
3. **三択選択時の適用手順と真理値表（B-02）**：
   - `RulesetDefinition.emblemOverflowFallback` は **非紋章即時効果（`GrantTreasury` / `GrantScience` / `HealActorUnit`）の配列（1〜2件）**。`GrantFactionEmblem` を含めることは `validateRuleset` が拒否する（無限再帰防止）。島3は `[GrantTreasury(4), GrantScience(4)]`。
   - 選択されたカードの `effects` 配列を**宣言順に**適用する。非紋章即時効果（例：資金+2）は常に適用する。`GrantFactionEmblem` の評価時点で「所持紋章数 `>= 3` **または** 同一 `emblemId` を既に所持」なら紋章を追加せず `emblemOverflowFallback` を順に適用する。
   - 紋章処理は抽選・プール長・3候補提示・Mulberry32消費回数に**一切影響しない**（抽選後の適用段階のみ）。

   | 所持紋章数（選択前） | 同一 `emblemId` 所持 | カードの非紋章効果 | 紋章追加 | `emblemOverflowFallback` | 所持紋章数（選択後） |
   |---|---|---|---|---|---|
   | 0〜2 | なし | 適用 | **する** | 適用しない | +1 |
   | 0〜2 | あり | 適用 | しない | **適用** | 変化なし |
   | 3 | なし | 適用 | しない | **適用** | 3（上限維持） |
   | 3 | あり | 適用 | しない | **適用** | 3（上限維持） |

4. **プール長別の抽選契約**：`ruinsPool.length <= count`（`count`＝提示数、通常3）なら Mulberry32 を消費せず先頭 `count` 件を提示（旧M5cの1候補プールもこの経路）。`ruinsPool.length > count` なら Mulberry32 を `count` 回消費して重複なし `count` 件を抽選する（M10の5候補プール）。三択必須シナリオ（遺跡タイルあり かつ 三択運用島）の要件は、`RulesetDefinition` と `ScenarioDefinition` の両方を受け取る **`validateCoreIslandManifest(manifest)`** を唯一の入口として一括検証する（§4.4）。

### 4.3 4レイヤー適用順・競合解決・発生元追跡
複数の効果（地形＋施設＋資源＋文明＋勢力紋章）が同時に同じ数値へ作用する場合、配列の並び順によるバグを防ぐため、**MtGのレイヤー方式に倣った4段階の固定順**で解決する。

| レイヤー | 処理内容 | 競合解決規則 |
|---|---|---|
| **Layer 1：基礎値** | `Ruleset.baseConfig` または `UnitArchetypeDefinition` の基本値 | 単一基準値 |
| **Layer 2：上書き（Override）** | `RoadThresholdOverride` 等の置換型修飾 | **Override が0件なら L1 の値を維持**。1件以上あれば `Math.min(...overrides)` で L1 を**置換**する（例：基礎値1に上書き3が1件なら結果は3。`RoadThresholdOverride` も同様に最小値採用）。同値の Override が複数ある場合の代表は L3 と同じ全順序（`sourceKind` 優先順 → `sourceId` 辞書順 → `effectIndex`）。入力順に非依存 |
| **Layer 3：加減算の合算** | すべての `CombatAtkMod` / `CombatDefMod` / `YieldMod` / `ConnectedCostDiscount` 等 | 各効果インスタンスは一意な `stackKey` を持つ。<br>・**同一エンティティ内**：`(kind, stackKey)` 重複は `validateRuleset` が `RangeError` で拒否。<br>・**異なるエンティティ間で同一 `stackKey`**：非累積。代表値は次の**全順序**で一意に決定する：**① `Math.abs(delta)` 最大 → ② 符号付き `delta` 最大（正優先） → ③ `sourceKind` 固定優先順（`base < terrain < feature < resource < facility < unit < civ < emblem < tech`）で小さい側 → ④ `sourceId` 辞書順最小 → ⑤ `effectIndex` 昇順**。同じキー・同じ値が複数出ても全順序で一意に決まり非決定性にならない。**`sourceId` 規則（B-02）**：タイル由来効果は `tile:${tileId}:${specId}`（盤面上の別個の発生元を識別。同種資源2マスは `tileId` で区別）、ユニット／文明／紋章由来は `${entityKind}:${entityId}`（例：`civ:economic`、`emblem:emblem_shell`）。<br>・**異なる `stackKey`**：全加算（`stackKey` の比較範囲は §4.1 各プリミティブの `scope` 内。`YieldMod(scope: "tile")` はタイル単位） |
| **Layer 4：不変条件クランプ** | エンジン固定の安全境界へ丸め | ・戦闘ダメージ `>= 1`<br>・徴兵/施設/技術コスト `>= 0`<br>・**実行時割引後**の勝利閾値（`getTechCost` / `getEconomicVictoryTreasury` の結果）`>= 0`（既存 `costHelperClampZeroTest` と互換）<br>・部隊HP `0..maxHp`<br>・道路閾値 `>= 1`<br>・**基礎**勝利閾値（`economicVictoryTiles` / `economicVictoryTreasury` / `medievalTechCost` / `roadThreshold`）`>= 1`（`validateRuleset` が定義時に検証） |

- **手番末の回復順序と境界（M-02）**：手番末は次の順で各ステップ1回のみ実行する。① 領有確定（`CaptureHeal` はここで発動、上限 `maxHp`）→ **遺跡選択が保留される場合はここで中断**し（②〜⑤ は未実行）、全遺跡選択の完了後に再開 → ② 補給再計算 → ③ 首都陥落判定（**成立時は即時決着リターンし、④・⑤ は一切実行しない**。`core-m3c-rules.test.ts` 準拠） → ④ 安定生産 → ⑤ 自動回復（接続自領上の `baseConfig.healAmount + AutoHealMod` を先に適用し、続けて `TerrainRegenerate` を適用。いずれも上限 `maxHp`）。複数遺跡が同時に保留された場合は `sortedUnitIds` 昇順でキューを処理し、最後の選択後に ②〜⑤ を1回だけ走らせる（③ で決着した場合は ④・⑤ を実行しない）。
- **回復順序の検出契約**：各段階は上限付き非負加算のため、順序を逆転しても終端HPは一致し得る。したがって順序変異は終端HPではなく、**段階別イベント（`CaptureHeal` と ⑤ 段階の `UnitAutoHealed` の `sourceKind`・発火順・適用量）** の列で検出する。
- **下限境界の整理**：基礎閾値の `>= 1` は**定義検証**（`validateRuleset`）の責務、割引後の実行時値の `>= 0` は**L4クランプ**の責務であり、両者は矛盾しない（基礎 `>= 1` から割引で `0` まで下がり得る現行 M9/M10 の挙動を保つ）。
- **発生元追跡（`BreakdownEntry[]`）**：すべての数値計算関数（実効攻撃力・予測ダメージ・実効コスト・予測産出・道路閾値）は最終値とともに `{ layer, stackKey, sourceKind, sourceId, labelKey, delta, status }[]` を返す。`status` は `"applied"`（採用）／`"suppressed"`（同一 `stackKey` で代表に選ばれず不採用）／`"overridden"`（L2で置換された元値）／`"clamped"`（L4で丸められた実差分）。**L2 Override の出力**：採用された上書きは `status: "applied"`・`delta: overrideValue - l1BaseValue`、落選した上書きは `status: "suppressed"`・`delta: 0`（置換された L1 元値は `"overridden"`）。`BreakdownEntry[]` は **`(layer, sourceKindRank, sourceId, stackKey, effectIndex)` の完全全順序で決定論的に出力**する。UIのツールチップも AI のダメージ見積りもこの単一出力を参照し、計算ズレを根絶する。秘匿された効果は §4.4 のとおり観測可能な入力にそもそも含まれない（`suppressed` の形でも露出しない）。

### 4.4 連鎖禁止・決定論・静的検証・AI/霧の扱い
- **0連鎖・停止性**：効果は指定フック内で1回だけ評価され、他の効果フックを再発火させない（例：`CaptureHeal` でHPが増えた結果として別トリガーが連鎖することはない）。有限状態・有限ステップで必ず停止する。
- **乱数と決定論**：効果システム自体は Mulberry32 PRNG を一切消費しない。乱数消費は現行の3箇所（近接クリティカル・追加研究ファンブル・遺跡3候補抽選）のみに限定する。
- **島2橋梁タイルの地形規約（M-01）**：島2の中央橋梁2マスは海ではなく `terrain: "Land"` の狭隘な鉄橋陸路とし、`ScenarioDefinition.initialRoads`（`traffic: 1`、`hasRoad: true`）で開通済みとする。したがって `initialRoads` は `Land` のみという共通バリデータ規則、移動ルール（`Navigation` 取得前でも陸の鉄橋は渡河可能。左右の蒸気峡谷 `Sea` は `Navigation` 取得後にのみ航路化）、補給BFS のすべてと矛盾しない（archipelago §5.3）。
- **検証責務の3分離（M-03）**：
  1. **① 静的な定義検証（`validateRuleset` / `validateScenario` / `validateCoreIslandManifest`、定義を読むだけの同期純粋関数）**：起動時・ビルド時・テスト時に以下を `RangeError` で拒否する。
     - Mod数上限超過（>2）または未知の効果プリミティブID、効果の配置先・パラメータ不整合（例：`CaptureHeal` をタイルへ配置）
     - 安全な整数範囲外の数値、`stackKey` の空文字、負のコスト設定、基礎閾値（`economicVictoryTiles` / `economicVictoryTreasury` / `medievalTechCost` / `roadThreshold`）`< 1`
     - ID参照の不整合（存在しない `tileSpecs` / 資源スロット / 文明ID）、`ruinsPool` 候補IDの重複、三択必須シナリオ（遺跡タイルあり かつ 三択運用島）で `validateCoreIslandManifest(manifest)` の一括検証 `baseConfig.ruinsChoiceEnabled === true && baseConfig.ruinsCandidateCount === 3 && ruleset.ruinsPool.length >= 3` が偽（提示数は `>= 3` ではなく `=== 3` に厳密固定する。プール5件でも `ruinsCandidateCount: 1` なら1件、`4` なら現行抽選が4件・乱数4回となり三択契約を満たさないため）
     - **検証ゲート（必須テスト・M-03）**：`ruinsChoiceEnabled: true` かつ `ruinsCandidateCount: 4`（`ruinsPool` 長 5）の不正三択設定を、`validateCoreIslandManifest` が `RangeError` で拒否するケースを必須で含める（`ruinsCandidateCount: 1`・`2` も同様に拒否）。
     - `emblemOverflowFallback` が空・3件以上、または `GrantFactionEmblem` を含む（無限再帰防止）
     - `Scenario` の首都が `Land` でない、初期部隊が海/山/同一マスに配置されている、`initialRoads` が非陸（`Land` 以外）マス・範囲外・負の `traffic`・`roadThreshold` 矛盾を含む
     - 自明な勝利到達不能（例：盤面の陸マス数 < 必要接続数 `economicVictoryTiles`、または `medievalRequiredTechs > 3`）、要求スロットIDが `tileSpecs` に存在しない。ただしこれは**必要条件**の検査にすぎず、補給到達・敵の初領有で除外されるマス・10T内の資金調達を含む各勝ち筋の成立は ③ のWitnessトレース（成功Witness）で別途要求する。
     - 実行時の紋章上限3は ① では検出できず、② 実行時不変条件の責務とする。
  2. **② 実行時の不変条件（状態遷移で守る）**：永続紋章上限 `factionEmblems[player].length <= 3`、1T1収穫、HP範囲、決着後凍結などは遷移関数内で強制する。保存読込を設ける場合は読込時にも同じ不変条件を検査する（定義検証では実行中の4個目の紋章追加を検出できない）。
  3. **③ 小型シナリオの到達必須Witness・変異テスト（§5.3）**：通常プレイで到達保証のない分岐を専用シナリオで必ず通す。
- **AIの効果理解**：`src/core/ai.ts` および `src/sim/`（`objectives.ts`, `determinize.ts`, `ismcts.ts`）は資源/三択IDの文字列分岐を撤廃し、効果プリミティブの意味論（`discount` 価値、`yield` 回収ターン、`CombatDefMod` 生存評価、`GrantFactionEmblem` の残りターン価値）から汎用スコアリングを行う。
- **限定情報下（霧）での効果秘匿**：
  - 未探索タイルの資源・地形・効果は `PlayerObservation` に含めない（`BreakdownEntry[]` にも未探索/非視界由来の敵効果は出力しない）。
  - 相手勢力が獲得した `factionEmblems` のうち、相手の戦闘結果から推論できる範囲外（未遭遇ユニットの紋章一覧や三択選択内容）は `PlayerObservation` 上で非公開（または終局 `status === "Finished"`（`phase === "GameOver"`）で公開）とし、霧越しの情報漏洩を禁止する。

#### 4.4.1 霧下予測の非漏洩契約（B-04）
- **実行と予測の厳格分離**：
  - **実行（`resolver`）**：真状態（`EngineState`）を入力とし、すべての有効な効果を評価して戦闘を解決する。
  - **予測（UI プレビュー・限定情報AI）**：入力は **`PlayerObservation` ＋ `PublicRulesetView`（§1.3、`projectPublicRuleset(ruleset)` で生成）のみ**。`hasHiddenUncertainty` と予測範囲もこの2入力のみから決定する。未探索資源、霧内の資源接続状態、非公開の敵紋章は一切参照しない。結果が隠れた効果で変わり得る場合は、数値の代わりに `hasHiddenUncertainty: true` フラグ（および範囲または「不明」表示）のみを返してよい。
  - 両者は同一の計算式（`BreakdownEntry[]` を返す純関数）を共有するが、渡す入力が異なる。
- **可視性表**：

  | 情報 | 真状態の実行 | UI予測・限定情報AI | 公開タイミング |
  |---|---|---|---|
  | 視界内の自軍効果・自軍紋章 | 参照 | 参照 | 常時 |
  | 視界内の敵部隊・敵地形（観測済み） | 参照 | 参照 | 観測時 |
  | 視界外1マスの敵部隊（`computeUnitSightTiles` 範囲内、`Unexplored`/`Explored` タイル上） | 参照 | 位置・現在HP・陣営台座・ユニット種（`archetypeId`）のみ参照可（現行 `observation.ts` 互換）。**未公開の敵紋章・隠れた接続効果内訳は参照禁止** | 常時（範囲内のみ） |
  | 未探索資源配置・霧内の資源接続（例：敵の甲殻菌床） | 参照 | **参照禁止** | 探索・視認後 |
  | 敵の永続紋章 | 参照 | **参照禁止**（戦闘で実ダメージが公開された範囲の事後推論は可） | 終局（`status === "Finished"`／`phase === "GameOver"`）または実戦闘結果の公開分 |
  | 公開済みの実ダメージ・戦闘後HP・回復イベント | 参照 | 参照（事後観測として） | イベント公開時 |
  | 開発者視点（`God`） | 参照 | 参照（`unchecked`/開発者メニュー限定、通常プレイ経路と分離） | 開発者操作時のみ |

- **必須テスト（非干渉）**：**公開観測が同一の2状態**（例：霧内の甲殻菌床の接続／非接続、敵の紋章有無、非公開の `resourceVariants`・`rngSeed` のみが異なる）を構成し、`PublicRulesetView` と `PlayerObservation` 自体の完全一致を確認した上で、以下がすべて完全一致することを検査する：予測ダメージ・残HP・撃破バッジの数値、`BreakdownEntry[]`、SVG/DOM 属性、ログ、AI の決定（コマンドおよびスコア）。一致しなければ不合格とする。
- **AI入力のサニタイズ境界**：`buildAiDecisionContext` は未探索資源配置を含む生マップ（`state.config.resourceVariants` 等）を AI へ渡さない。AI へ渡す `AiDecisionContext` は観測由来のフィールドと `PublicRulesetView` のみで構成し、`state.config` を丸ごと渡す現行経路（`ai-runner.ts`）は WP-3 で観測由来の入力へ置換する。`ismcts` 側の資源サニタイズは新効果全体の保護として流用せず、サニタイズ境界の契約を新たに満たすことをテストで確認する。

### 4.5 既存 M3〜M10 効果の18効果語彙への完全写像表（B-01）

`classic_mediterranean` および島1（`M10_RULE_CONFIG` 等価）が旧実装と同一挙動となるよう、旧効果を新語彙へ以下のとおり写像する。**WP-1 の入口契約**であり、数値・条件は旧実装（`economy.ts` / `resolver.ts` / `civilizations.ts`）を正本とする。

#### 4.5.1 資源（`RESOURCE_VARIANTS` 全11種＋デフォルト `Resource`）
基礎産出（`firstArrivalYield` / `stableYield`）は `TileSpecDefinition`（§1.3）の専用フィールドで表現し、資源固有効果（`effects`、最大2）とは分離する。これにより Mod 上限2を圧迫せず全経路を2枠以内で表現できる。未指定の産出フィールドは `0`。`stableYield` は `treasury / enclaveTreasury / science / enclaveScience` の順。
| 旧バリアント | `firstArrivalYield` | `stableYield` | `effects`（最大2、タイル単位評価） |
|---|---|---|---|
| `grain` | `{ treasury: baseConfig.resourceFirstArrivalTreasury }`（固定値にしない。M3=`0`、M10=`1`） | `{ treasury: baseConfig.resourceBonusTreasury, enclaveTreasury: baseConfig.resourceEnclaveBonusTreasury, science: 0, enclaveScience: 0 }`（先着・接続安定・飛び地安定の順に M3=`0/0/0`、M10=`1/2/1`） | `[]` |
| `ore1` | `{ science: 1 }` | `0 / 0 / 1 / 1` | `[]` |
| `ore2` | `{ science: 1 }` | `0 / 0 / 2 / 1` | `[]` |
| `ore_front` | `{ science: 2 }` | `0 / 0 / 1 / 1`（接続のみ化しない） | `[]` |
| `iron_recruit` | `{ treasury: 1 }` | `1 / 0 / 0 / 0` | `[ConnectedCostDiscount(recruit, 2, stackKey: "m10_iron_recruit_discount")]` |
| `iron_heal` | `{ treasury: 1 }` | `1 / 0 / 0 / 0` | `[AutoHealMod(+1, scope: "connectedEmpire", stackKey: "m10_iron_heal_bonus")]` |
| `iron_recruit_0t` | なし | なし | `[ConnectedCostDiscount(recruit, 2, stackKey: "m10_iron_recruit_discount")]`（M10 既定盤面に配置） |
| `iron_heal_0t` | なし | なし | `[AutoHealMod(+1, scope: "connectedEmpire", stackKey: "m10_iron_heal_bonus")]` |
| `iron_fac_0t` | なし | なし | `[ConnectedCostDiscount(facility, 2, stackKey: "m10_iron_fac_discount")]` |
| `iron_atk` | なし | なし | `[CombatAtkMod(+1, appliesTo: "melee_all", scope: "connectedEmpire", stackKey: "m10_iron_atk_bonus")]`（**近接先制＋近接反撃に適用、遠距離非適用**。既定盤面に出ないため旧プリセット用フィクスチャで検証） |
| `iron_rec_sci` | なし | `0 / 0 / 1 / 0`（接続時のみ科学+1） | `[ConnectedCostDiscount(recruit, 2, stackKey: "m10_iron_recruit_discount")]` |
| **デフォルト `Resource`（バリアント未指定）** | `{ treasury: baseConfig.resourceFirstArrivalTreasury, science: baseConfig.resourceFirstArrivalScience }` | `baseConfig.resourceBonusTreasury / resourceEnclaveBonusTreasury / resourceScienceConnected / resourceScienceEnclave` | `[]` |

- **共有 `stackKey`（重複加算の防止）**：`iron_recruit` / `iron_recruit_0t` / `iron_rec_sci` は共通 `stackKey: "m10_iron_recruit_discount"`、`iron_heal` / `iron_heal_0t` は共通 `stackKey: "m10_iron_heal_bonus"` を共有する。現行実装は異種資源をいくつ接続しても徴兵割引 −2・回復 +1 であり、L3 が異なるキーを全加算して −4／+2 にならないための契約である。**異種資源同時接続の検証用フィクスチャ（例：`iron_recruit` ＋ `iron_rec_sci` ＋ `iron_recruit_0t` の同時接続で −2、`iron_heal` ＋ `iron_heal_0t` の同時接続で +1）を必須とする。**
- 同種資源2マスは各マスが産出する（タイル単位評価）。

- **`grain` の動的導出契約（B-01）**：`grain` の `firstArrivalYield` と `stableYield` は固定値（`1 / 2 / 1`）にせず、デフォルト `Resource` と同じく上表のとおり `baseConfig` から導出する。M3 に写像表を適用しても産出が増えない（M3=`0/0/0`）ことが旧実装との一致条件である。逐次比較ゲート（§4.5.3）には **M3 プリセット上の `grain` 比較ケース** を必須として含める。

#### 4.5.2 地形・防衛・文明・技術
（表記規約：`CombatDefMod.delta` は被ダメージ軽減量を表す正値。§4.1 の「森(-1)」は被ダメージ-1の意で `delta: +1` と同義。）

`delta` は固定値ではなく `baseConfig` の旧設定値をそのまま写像し、`M3`（`0`）〜`M10`（`1`）の凍結プリセットすべてで一致させる。
| 旧要素 | 新効果（写像元 `baseConfig`） | `stackKey` / `scope` / `appliesTo` |
|---|---|---|
| 森（`Forest`）の防御 | `CombatDefMod(delta: baseConfig.forestDefenseReduction, scope: "tile", appliesTo: "first_and_ranged_counter")`（M3=0 … M10=1。近接/遠距離の先制と遠距離反撃に効き、近接反撃には効かない） | `terrain_forest` |
| 丘（`Hill`）の攻撃 | `CombatAtkMod(delta: baseConfig.hillAttackBonus, appliesTo: "all_first", condition: "stationedHill", scope: "tile")`（M3=0 … M10=1。手番開始位置の条件。近接・遠距離の**先制のみ**、反撃には効かない） | `terrain_hill` |
| 防衛施設 | `CombatDefMod(delta: baseConfig.defenseFacilityReduction, scope: "tile", appliesTo: "first_and_ranged_counter")`（M3=0 … M10=1） | `facility_defense` |
| M10 `military` | `InitialTech("Combat")` | `civ_military` |
| M10 `economic` | `VictoryThresholdMod(econTreasury, -6)` | `civ_economic` |
| M10 `science` | `VictoryThresholdMod(finalTechCost, -4)` | `civ_science` |
| M10 `scout` | `FirstStepScout("first_step_once")` | `civ_scout` |
| M10 `none` | 補正なし | — |

#### 4.5.3 比較契約（旧実装との一致検証）
- **対象**：① **WP-1 の旧プリセット互換フィクスチャ**では、`M3_RULE_CONFIG` 互換構成における `grain` (`0/0/0`)・既定盤面に出ない資源バリアント（`iron_atk` 等）・下限0（割引で閾値0）を再現して旧実装と照合する。② **WP-4 の実定義比較**では、`classic_mediterranean` と島1の双方で、M10 の**全25文明組合せ（5×5）**、代表シード、既存5盤面（`BOARD_IDS`）を操作ごとに照合する（M3=`0/0/0` と M10=`1/2/1` の両端が互換維持されることを WP-1＋WP-4 で分担検証）。
- **比較単位**：同一コマンド列を旧実装と新実装に与え、**操作ごと**に 合法手集合・拒否理由・状態・イベント順・観測（各 `PlayerObservation`）・PRNG 内部状態 を照合する。
- **許容される表現差分**（これ以外の差分は不合格）：`BreakdownEntry[]` の追加フィールド、`labelKey`/表示文言、内部IDの命名（`stackKey` 等）、イベントペイロードへの内訳フィールド追加（既存フィールドの値・順序は不変）。
- **下限境界**：基礎閾値は `validateRuleset` で `>= 1`、割引後の実行時値は L4 で `>= 0`（上記 §4.3）。旧プリセット用フィクスチャで割引後 `0` が一致することを検証する。

---

## 5. 形式検証（Quint / TLC / MBT）の方針と保証境界

拡張可能性のために、現行の形式検証の保証を形骸化させない。検証責務を以下の **6区分** に明確分離する。

### 5.1 6つの検証区分

| 区分 | 対象 | 検証手段 | 具体的な保証内容 |
|---|---|---|---|
| **① 全Ruleset共通不変条件** | 全島共通コア | Quint `F0`〜`F8`（凍結）＋新規 **`F9`（拡張効果合成モデル）** の TLC 網羅検査 ＋ MBT | スタック禁止、行動枠/MP境界、到着マスのみ手番末領有、空の敵首都通過非陥落、往復禁止、海非領有、補給BFS閉包、`harvestedThisTurn` 1T1回、0連鎖停止性、L4クランプ（ダメ≥1・コスト≥0・HP範囲）、**霧秘匿（未探索効果・相手三択非漏洩）**、決着後完全凍結、10T有限停止。 |
| **② Rulesetごとに成立すべき条件** | 個別の島定義 | `validateRuleset` ＋ 個別パラメータ/効果束での **プロパティテスト（fast-check）** ＋ 必要時の小型 `Scenario` MBT | **検査した入力・トレース・フィクスチャの範囲において**共通不変条件を破らないこと（一般の全状態空間証明ではなく §5.1.1 の4手段による担保）、3種の勝ち筋それぞれの成立（到達トレース＝成功Witnessで確認。陸マス数の比較は必要条件にすぎない）、紋章上限3の実行時強制と超過時の代替ボーナス変換の正常動作。 |
| **③ パラメータ妥当性検査で保証できる条件** | 数値設定・Mod上限・グラフ整合 | `validateRuleset` / `validateScenario`（同期純粋バリデータ） | **定義の静的必要条件のみ**：2倍整数スケール境界、Mod数 `<=2`、代替ボーナスの非紋章性、道路閾値 `>=1`、基礎勝利閾値 `>=1`、盤面陸マス数 `>=` 必要接続数、要求スロットIDが `tileSpecs` に存在、グラフの対称性/連結性、自明な達成不能条件の事前拒否。実行時の紋章上限3は ① の実行時不変条件の責務、各勝ち筋の成立は到達トレース（成功Witness）で確認する。 |
| **④ 効果の組み合わせ検証** | 複数効果同時発動・`stackKey` | **`F9` Quint モデル**（複数効果の合成・同一/異種 `stackKey`・L2上書き結合・紋章上限超過を含む抽象構成での TLC 探索）＋ TS組み合わせ単体テスト | 同じ `stackKey` が重複しても2倍適用されないこと、異なる `stackKey` の合算順（配列順入替）で結果が変わらないこと、紋章3個保持状態での4個目選択がPRNGとプールを壊さないこと。 |
| **⑤ 新規効果プリミティブ追加時の必須検証ゲート** | 将来フェーズで第19番目以降の効果を追加する場合 | **開発規約上の必須ゲート**：①`F9` への意味論追加＋TLC正負例/Witness追加、②TS実装とのMBT照合、③`ai.ts`/`ismcts` 評価追加、④霧射影ルール定義 | 効果語彙を増やすときだけ形式モデル更新を要求する。TLC が全探索で保証するのは `F9` 有限モデルが定義する盤面・パラメータ値域・同時キー数上限内の状態空間であり、MBT が保証するのは生成トレースに対する TypeScript 実装の 1 ステップ適合である。`F9` 有限モデルの境界を超える実島定義（6×6 盤面や任意組合せ）は、§5.1.1 の4手段（代数則との対応設計・`validateCoreIslandManifest`・`fast-check`・島別 Witness）で担保し、一般証明は主張しない。 |
| **⑥ 実装と形式モデルの照合範囲** | Quint ↔ TypeScript エンジン | 既存 `tests/mbt/{f0,f4,f5,f6,f7,f8}-conformance.test.ts`（実ファイル計6本、凍結保護）＋新規 `tests/mbt/f9-conformance.test.ts` ＋ **意図的欠陥変異テスト** | 凍結 `F0`〜`F8` の `.qnt` **計20本**（`formal/` 直下11本＋`formal/witnesses/` 9本）のSHA-256不変性を維持したまま、`F9` が生成した ITF トレースと TS 新効果エンジンの全遷移・合法手集合・霧観測射影を1ステップ単位で照合する。補完モデル `tests/mbt/models/` の4本（`f4_combat_mbt` / `f5_ranged_mbt` / `f6_fog_mbt` / `f7_ruins_choice_mbt`）、ITFフィクスチャ、現存する適合テスト（上記実ファイル6本）も凍結台帳に含める（基準コミット `ae66c0d`：`.qnt` 20本＋補完モデル4本＋適合テスト）。ゲート入力は承認済みコミットに紐づくパスと SHA-256 とする。 |

### 5.1.1 `F9` の有限モデル境界（M-04）
`F9` の TLC 全探索が保証するのは、**列挙した有限盤面・入力範囲・初期条件・性質に対してのみ**である。ITF-MBT は再生した個別トレースの TypeScript 適合を確認するもので、任意の18効果組合せの一般証明ではない。したがって保証の記述は「`F9` の有界モデル上で性質が成立し、抽象化が保存する性質について実装がトレース適合する」に限定する。`validateRuleset` を通過したことは共通不変条件の証明を意味しない（静的な値域検査は、6×6 盤面やモデルの同時キー数・競合数を超える構成への保証を移せない）。

**保証境界の明記（M-04）**：TLC が全探索保証するのは `F9` 有限モデルの盤面・パラメータ集合に対してのみであり、MBT が保証するのは生成トレースに対する TS 適合のみである。TLC が全探索で保証するのは `F9` 有限モデルが定義する盤面・パラメータ値域・同時キー数上限内の状態空間であり、MBT が保証するのは生成トレースに対する TypeScript 実装の 1 ステップ適合である。`F9` 有限モデルの境界を超える実島定義（6×6 盤面や任意組合せ）については、① `F9` で検証した代数則（可換 `min`・`stackKey` 全順序・L4クランプ・0連鎖）との対応設計、② `validateCoreIslandManifest` による静的検証、③ `fast-check` プロパティテスト、④ 島別小型 Witness によって健全性を担保する（実島定義への一般証明は主張しない）。

| 項目 | 境界（初期案・WP-2 で確定し本書へ追記） |
|---|---|
| 盤面 | 小型グラフ（例：`2×4` 相当、陸マス8以下、初期部隊2、首都2） |
| 効果値（カテゴリ・フック別の値域） | ・戦闘/防御/移動補正：`CombatAtkMod` / `CombatDefMod` / `CounterAtkMod` / `IgnoreTerrainDefense` は `-2..+4`<br>・割引/閾値補正：`ConnectedCostDiscount` / `VictoryThresholdMod` は `-8..+4`（M10 の `-6`/`-4`、島2・島3 の `-8`・`-6`・`-4` を包含）<br>・産出/即時報酬：`YieldMod` / `FirstArrivalYieldMod` は `0..+4`、`GrantTreasury` / `GrantScience` は `0..+12`（M10・島2 の `+8` 報酬を包含）、`HealActorUnit` / `AutoHealMod` / `TerrainRegenerate` / `CaptureHeal` は `0..+6`<br>・`RoadThresholdOverride` は `1..3`、`factionEmblems` 上限は `0..3`<br>各カテゴリの値域外の定義は `validateRuleset` が拒否する |
| `stackKey` 数 | 同時に有効な異種キー最大4、同一キー競合最大3 |
| キュー長 | `pendingRuinsChoices` 最大3、紋章 `0..3` |
| ターン上限 | 最大2〜3手番（有限停止性は別性質で保証） |
| 探索打ち切り | TLC が状態数上限・時間上限で打ち切った場合は**不合格（保証なし）**として扱い、PASS と記録しない |
| ITF照合フィールド | 各ステップの `state` 全フィールド（部隊HP/位置、タイル所有/通行、国庫/科学、`factionEmblems`、`pendingRuinsChoices`、`rngState`）、合法手集合、観測射影 |

**WP-2 で確定した有限モデル境界（`formal/f9_extension_effects.qnt`、2026-12-14）**：上表の初期案を次のとおり確定する。全インスタンスを TLC が残りキュー 0 で全探索する（状態数・深さは [`m14-f9-verification.md`](../handoffs/reports/m14-f9-verification.md)）。

| 系統 | インスタンス | 確定した境界 |
|---|---|---|
| ① 効果合成 | `f9_compose_combat` | `CombatAtkMod` `-2..+4`、発生元4（丘・同種資源2マス `tile:2:ore`/`tile:5:ore`・紋章）、キー2、同時3、基礎 `{1,3}`、L4 `>= 1` |
| | `f9_compose_keys` | `CombatAtkMod` `-2..+4`、発生元2 × **異種キー4**、同時4、基礎1（異種キー最大4・同一キー競合2） |
| | `f9_compose_cost` / `f9_compose_threshold` | コスト差分・`VictoryThresholdMod` `-8..+4`、発生元3、キー2、**同一キー競合最大3**、基礎 `{2,8}`／`{1,6}`、L4 `>= 0` |
| | `f9_compose_yield` | `YieldMod(scope: "tile")` `0..+4`、同種資源2マス（別タイル）＋同タイルの施設、タイル単位評価（2タイル） |
| | `f9_compose_heal` | `AutoHealMod` `0..+6`、発生元3、キー2、同時3、HP `1..4`（`maxHp` 4）、回復量 L4 `>= 0`・HP `0..maxHp` |
| | `f9_compose_road` | `RoadThresholdOverride` `1..3`、上書き同時3（同値競合を含む）、基礎 `1..3`、L4 `>= 1` |
| ② 紋章・三択・PRNG | `f9_emblem` | 紋章 `0..3`、5枚プール（紋章4種＋非紋章1）、選択最大6回（真理値表 §4.2 の全4行に到達）、1選択あたり Mulberry32 3回・プール長5 |
| 手番末の段階順序 | `f9_turnend` | カスタム盤面11マス（陸10・海1、首都2、遺跡2、蜜露茸1、森1）、A 部隊3（A2 は徴兵済み部隊として配置）・B 部隊2（固定）、HP `1..4`、A の1手番末（① → 遺跡キュー最大2 → ②〜⑤）。三択プールは3件（提示数＝プール長のため PRNG 非消費） |
| ③ M9/M10 非対称 | `f9_civ` | 文明5種（なし・経済 -6・科学 -4・軍事 `InitialTech(Combat)`・偵察 `first_step_once`）× 2勢力、基礎（経済勝利資金 90・終端技術 36） |
| ④ 霧の非干渉 | `f9_fog` | 公開（防御側 HP `1..4`・自軍紋章 有無）× 非公開2状態（敵紋章 有無・霧内の接続資源 有無）の全組合せ |

初期案との差分：盤面は陸10マス（複数遺跡キューの首都陥落局で A 部隊3が必要なため、初期案の「陸マス8以下・初期部隊2」を超える）。ターン上限は「A の1手番末（遺跡選択を含む）」に絞り、10T 有限停止は凍結 `F0`〜`F8` の保証を引き継ぐ（`F9` では手番末の段数上限 `turnLog.length <= 20` と決着後凍結を不変条件で確認する）。移動・戦闘・行動枠/MP・補給 BFS の一般性は `F0`〜`F8` の保証範囲であり、`F9` は効果合成と手番末の段階順序だけを抽象化する。

`F9` の対象は次の4系統に分け、それぞれに**到達Witness**と**検出すべき変異**を登録する：①効果合成とL2/L3/L4クランプ、②紋章・三択・PRNG、③M9/M10の非対称補正と偵察、④公開観測が同一な2状態の非干渉（霧）。

### 5.2 保証される範囲 vs 保証されない範囲（明示表）

| 質問 | 保証の有無 | 担保する仕組み |
|---|---|---|
| 新規島（既定18効果の組合せ）でスタック・霧漏れ・無限ループ・不正コスト・決着後操作が起きないか？ | **§5.1.1 の有限モデル境界内で保証される**（境界外は `validateRuleset`・実行時不変条件・Witnessテストで担保し、任意の島への一般証明は主張しない） | `F9` TLC検査（有界）＋MBT照合＋`validateRuleset` ＋ §5.3 Witness |
| 既存 M3〜M8 ルールが新基盤で壊れていないか？ | **保証される** | 凍結 `F0`〜`F8` MBT ＆ 既存 Vitest 全スイート |
| 個別の島（例：島2・島3）で「A/B勝率が45–55%に収まるか」「3勝ち筋が極端に偏らないか」「楽しいか」？ | **形式検証では保証されない** | **`src/sim/` 二段階バランス検証**（霧あり `noisy-heuristic`／`ismcts` ＋ 全情報 `mcts-fullinfo`、未接触ホールドアウトシード検証）＋ 人間プレイテストで担保する |
| 新規効果プリミティブを追加したとき、既存証明が自動的にカバーするか？ | **保証されない** | ⑤のゲートにより `F9` 更新・TLC・MBT追加を義務化する |

### 5.3 小型シナリオの到達必須Witness・変異テスト（M-02）
3島の本番プレイだけでは通過保証のない分岐は、専用の小型シナリオで**到達を必須**にし、各項目に検出すべき変異を登録する。

| 分岐 | 必須Witness（小型シナリオで到達） | 検出すべき変異例 |
|---|---|---|
| 紋章上限 | 同一勢力が遺跡を4回以上選択（3→4個目、真理値表 §4.2 の全4行）。同一 `emblemId` 再取得 | 上限判定の削除、重複判定の削除、フォールバック二重適用 |
| 同種資源2マス | 接続・切断・片側のみ接続の各ケースで産出が各マス単位で評価される。同種資源2マス同時接続、および同一 `stackKey` 異発生元の同値競合で入力順を入れ替えても、代表と `BreakdownEntry[]` が完全一致する（`sourceId` は `tile:${tileId}:${specId}`） | 勢力単位 `stackKey` 除重（産出半減）、入力順依存の代表選択 |
| `stackKey` 競合 | 同一キー競合（符号混在・同値）／異種キー全加算／L2 Override 競合（0件・1件・複数件） | 代表値選択の逆転、Override 0件時の0置換 |
| `CaptureHeal` | 中立地の新規領有／敵領奪取（`prev.owner !== activePlayer`）／遺跡選択待ちからの再開で、それぞれ ① 領有確定段階で1回のみ回復が発火し、遺跡待ち中は ②〜⑤ が未実行であること。③ 首都陥落で決着した手番は ④・⑤ が未実行であること | 敵領奪取で未発火、遺跡待ち中の二重発火 |
| 複数遺跡キュー（①継続局） | 1手番で複数ユニットが別々の未探索遺跡へ同時到着し、`sortedUnitIds` 昇順でキューを処理する。最後の選択完了後、②〜⑤（③で首都陥落しない場合）が**1回だけ**走る | キュー順の入替、②〜⑤ の複数回実行、選択途中の補給・生産実行 |
| 複数遺跡キュー（②首都陥落局） | 同上のキューで、最後の選択完了後に ② 補給 → ③ 首都陥落が成立した場合、その時点で即時決着（`status: "Finished"`）となり、④ 安定生産・⑤ 自動回復・`TerrainRegenerate` は**一切走らない** | 決着後の ④・⑤・`TerrainRegenerate` 実行、決着後のキュー続行 |
| 回復順序 | 手番末 ⑤ 自動回復で、`baseConfig.healAmount + AutoHealMod` を先、続けて `TerrainRegenerate` の順に同一部隊へ適用（各1回、上限 `maxHp`）。`CaptureHeal` → ⑤ 接続回復 → ⑤ 森再生の段階別イベント列（`sourceKind`・発火順・適用量）を照合 | 順序入替（終端HPではなく段階別イベント列の `sourceKind`・発火順・適用量で検出）、`maxHp` 超過、③ 決着後の ④・⑤ 実行 |
| `IgnoreTerrainDefense` | 地形防御を相殺しつつ、施設・資源・紋章による防御が残るケース | 全防御の相殺、相殺量の上限超過 |
| 霧非干渉 | 公開観測が同一で隠れた状態のみ異なる2状態（§4.4.1）の予測一致 | 真状態からの予測計算への混入 |

これらは `tests/` の小型シナリオ Vitest と `F9` Witness（`formal/witnesses/f9_witnesses.qnt`）の双方に登録し、WP-2 の完了条件とする。

**WP-2 の登録内容（2026-12-14）**：

正例 Witness（TLC の最短反例として到達。`scripts/f9-checks.mjs` の独立チェッカーが ITF から目標を再確認し、`tests/mbt/fixtures/m14-f9-witnesses/` に固定して `tests/mbt/f9-conformance.test.ts` が TS エンジンで完全再生する）：

| ID | 分岐 | 到達する状態 |
|---|---|---|
| W9-01 | `stackKey` 競合（同値・符号混在） | 同一キーに `|delta|` 同値の3件（丘 -2・同種資源2マス +2/+2）。代表は正の delta → `sourceKind` → `sourceId` の全順序で `tile:2:ore`。TS 再生では発生元・効果の入力順を逆順・巡回に入れ替えても値と `BreakdownEntry[]` が完全一致 |
| W9-02 | 同種資源2マス | `tile:2:nectar` と `tile:5:nectar` が同じキー・同値で各タイル単位に産出（合計は2マス分） |
| W9-03 | L2 Override 競合 | 上書き3件・最小値の同値2件。代表は全順序で一意、残りは `suppressed` |
| W9-04 | L2 Override 1件 | 基礎1に上書き3が1件 → 3（L1 を置換） |
| W9-05 | L4 クランプ | 戦闘ダメージの生値 `<= 0` を 1 へ丸める |
| W9-06 | L4 クランプ（HP） | 回復で `maxHp` を超える分を切り詰める |
| W9-07 | 紋章上限 3→4 | 紋章3個所持で4個目（新規 ID）を選ぶ → 追加せず `emblemOverflowFallback`。PRNG 3回/選択・プール長5は不変 |
| W9-08 | 重複紋章 | 0〜2個で同一 `emblemId` を再取得 → `emblemOverflowFallback` |
| W9-09 | 真理値表 §4.2 | 全4行に到達（6回選択） |
| W9-10 | `CaptureHeal`（中立） | 中立地の新規領有で ① に1回発火 |
| W9-11 | `CaptureHeal`（敵領） | 敵領奪取（`prev.owner !== activePlayer`）で ① に1回発火 |
| W9-12 | 回復順序 | `CaptureHeal` → 遺跡保留から再開 → ④ 生産 → ⑤ 接続回復 → ⑤ `TerrainRegenerate` |
| W9-13 | ③ 首都陥落の即時打ち切り | 森の接続自領に要回復部隊がいても ④・⑤ を実行しない |
| W9-14 | 複数遺跡キュー（継続局） | `sortedUnitIds` 昇順に2件選択し、②〜⑤ は最後の選択後に1回だけ |
| W9-15 | 複数遺跡キュー（首都陥落局） | 2件選択の後 ③ で即時決着、④・⑤・`TerrainRegenerate` は走らない |
| W9-16 | M9/M10 非対称（経済・科学） | A 経済文明 90→84、B 科学文明 36→32、相手へ波及しない |
| W9-17 | M9/M10 非対称（初期技術・偵察） | A 軍事文明 `InitialTech(Combat)`、B 偵察文明 `first_step_once` |
| W9-18 | 霧非干渉 | 非公開の差で実ダメージは異なるが、`PlayerObservation` と予測（数値・撃破・反撃・不確実フラグ）が完全一致する2状態 |

負例・意図的変異（`npm run formal:mutation:f9` = `scripts/m14-f9-mutations.mjs`。形式側は `f9_extension_effects.qnt` の一時コピーを1件ずつ書き換えて狙った不変条件を TLC 全探索、TS 側は `tests/mbt/f9-replay-runner.ts` の変異アダプターで固定 Witness を再生。いずれもリポジトリの `formal/`・`src/core/` は書き換えない）：

| ID | 変異 | 検出手段 |
|---|---|---|
| FM1 / TS-M1 | `stackKey` 二重加算 | `invL3AtMostOnePerKey`／W9-01 再生 |
| FM2 / TS-M2 | 紋章4個目の許可 | `invEmblemCap`／W9-07 再生 |
| FM3 / TS-M3 | 霧漏洩（予測が真状態を読む） | `invFogNonInterference`／W9-18 再生 |
| FM4 / TS-M4 | L4 クランプ欠落 | `invL4Clamp`／W9-05 再生 |
| FM5 / TS-M5 | ⑤ 段階順序の逆転（`TerrainRegenerate` → 接続回復） | `invStageOrder`（段階別イベント列の順位）／W9-12 再生で**終端 HP は一致したまま** `UnitAutoHealed.sourceKind`・発火順・適用量の差で検出 |
| FM6 | ③ 首都陥落判定の欠落 | `invCapitalFallDecides` |
| FM7 | ③ 決着後の ④・⑤ 実行 | `invHaltAfterCapitalFall` |
| FM8 | 入力順依存の代表選択 | `invPermutationInvariant` |
| FM9 | L2 Override 0件時の0置換 | `invL2Override` |
| FM10 | 敵領奪取で `CaptureHeal` 未発火 | `invCaptureHealFires` |
| TS-M6 | 同種資源2マスの勢力単位除重（産出半減） | W9-02 再生 |

各変異の基準（変異前のモデルで同じ不変条件が成立すること）も同じスクリプトで TLC 全探索する。結果は [`m14-f9-verification.md`](../handoffs/reports/m14-f9-verification.md)。`IgnoreTerrainDefense` の行は WP-1 の TS 単体テスト（`tests/unit/core-m14-effects.test.ts`）が担い、`F9` の Witness には含めていない。
