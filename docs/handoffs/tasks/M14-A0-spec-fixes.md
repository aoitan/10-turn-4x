# タスク仕様書: M14-A0-FIX — Phase 0 監査指摘（Blocker 5 / Major 7 / Minor 2）の仕様書反映

- **担当**: Claude Code Sonnet (`--model sonnet`)
- **目的**: [`docs/handoffs/audits/M14-A0-spec-audit-report.md`](../audits/M14-A0-spec-audit-report.md) で検出された `B-01`〜`B-05`, `M-01`〜`M-07`, `m-01`〜`m-02` をすべて解消するよう、M14+ 設計仕様書群・ロードマップ・意思決定ログ §24 を整合更新する。
- **変更対象（ドキュメントのみ・プロダクトコード変更なし）**:
  - `docs/spec/extension-architecture-and-effects.md`
  - `docs/spec/archipelago-flavor-and-islands.md`
  - `docs/spec/ux-redesign-and-wireframes.md`
  - `docs/spec/asset-production-spec.md`
  - `docs/m14-extension-roadmap.md`
  - `docs/decisions/decision-log.md`（§24 に追補・明確化を追記）

## 反映すべき確定契約

1. **B-01（M10 互換と 18 効果写像表の確定）**
   - `extension-architecture-and-effects.md`:
     - `CombatAtkMod` に `appliesTo: "melee_first" | "melee_all" | "ranged_first" | "all_first"`、`condition?: "always" | "stationedAtTurnStart" | "stationedHill"`、`scope?: "tile" | "connectedEmpire" | "faction"`、`stackKey: string` を明示する。
       - 丘: `appliesTo: "all_first", condition: "stationedHill", scope: "tile"`
       - 旧 `iron_atk`: `appliesTo: "melee_all", scope: "connectedEmpire"`（近接先制と近接反撃に適用、遠距離非適用）
     - `FirstArrivalYieldMod` に `scope?: "tile" | "capital" | "connectedEmpire"` と発動条件「中立・敵領奪取を問わず、陸マスを新規領有した時点（`!harvestedThisTurn` 条件、施設除外 C-03）」を明記する。
     - `YieldMod` に `scope: "tile" | "capital" | "connectedEmpire"` を明示する。資源マス（`grain`, `ore1`, `ore2`, `ore_front`, 蜜露茸, 光胞子嚢）は `scope: "tile"` でタイル単位評価（同種資源2マスなら各マス産出、同一タイル内のみ `stackKey` 除重）。結晶胞子株紋章は `scope: "capital", connected: 1, enclave: 0`。
     - 下限境界: `validateRuleset` は基礎閾値（`economicVictoryTiles`, `economicVictoryTreasury`, `medievalTechCost`, `roadThreshold`）の `>= 1` を検証し、実行時割引関数（`getTechCost`, `getEconomicVictoryTreasury`）の L4 クランプは `>= 0`（既存 `costHelperClampZeroTest` と互換）と明記する。
     - 新節 **§4.5 既存 M3〜M10 効果の 18 効果語彙への完全写像表** を新設し、`RESOURCE_VARIANTS` 全11種・森・丘・防衛施設・M10 5文明のパラメータ・`stackKey`・`scope`・`appliesTo` と比較契約（旧実装との全25文明組合せ＋代表シード＋旧5盤面＋下限0フィクスチャの一致検証、許容表現差分）を明記する。

2. **B-02（島 3 効果・4 レイヤー決定順・紋章上限真理値表の確定）**
   - `archipelago-flavor-and-islands.md` §§5–6 & `extension-architecture-and-effects.md` §4:
     - 毒胞子氏族（`military`）: `InitialTech("Combat")` + `IgnoreTerrainDefense({ amount: 1, stackKey: "civ_venom_ignore_terrain" })`（地形/特徴由来の `CombatDefMod` のみ最大1相殺、施設/資源/紋章防御は残す）。
     - 甲殻菌床（`slot_2`）: `ConnectedCostDiscount({ target: "recruit", discount: 2, stackKey: "spore_chitin_recruit" })` + `CombatDefMod({ delta: 1, scope: "connectedEmpire", stackKey: "spore_chitin_def" })`（資源タイルが自軍首都へ補給接続している間、自軍の全防御部隊へ適用）。
     - 硬殻共生株紋章: `CombatDefMod({ delta: 1, scope: "faction", stackKey: "emblem_shell" })`（`spore_chitin_def` と別 `stackKey` かつ `scope: "faction"` として独立加算）。
     - 結晶胞子株紋章: `YieldMod({ currency: "science", connected: 1, enclave: 0, scope: "capital", stackKey: "emblem_spore_sci" })`。
     - 蜜露茸（`slot_1`）: 表・本文とも「資金＋回復強化系」に統一し、`YieldMod({ currency: "treasury", connected: 2, enclave: 1, scope: "tile", stackKey: "nectar_yield" })` + `AutoHealMod({ delta: 1, scope: "connectedEmpire", stackKey: "nectar_heal" })` で統一。
     - 4 レイヤー決定順の厳密化:
       - L1: 基礎値
       - L2: Override 0件なら L1 維持、1件以上あれば `Math.min(...overrides)` で L1 を置換（同値時は `sourceId` 辞書順最小）。
       - L3: 同一 `stackKey` 内の代表値選択は **`Math.abs(delta)` 最大 → 符号付き `delta` 最大（正優先） → `${sourceKind}:${sourceId}` 辞書順最小** で一意決定。異種キーは全加算。`BreakdownEntry[]` は `(layer, stackKey, sourceId)` 順で決定論出力し、`applied` / `suppressed` 等または採用差分（Override / Clamp 含む）の扱いを明記。
       - L4: ダメージ `>= 1`、コストおよび実行時割引後勝利閾値 `>= 0`、HP `0..maxHp`、道路閾値 `>= 1`、基礎勝利閾値 `>= 1`。
     - 紋章上限 3 ＆ 重複取得真理値表:
       - `RulesetDefinition.emblemOverflowFallback: readonly NonEmblemInstantEffectSpec[]`（1〜2件の非紋章即時効果配列、島3は `[GrantTreasury(4), GrantScience(4)]`）。
       - 三択選択時はカードの `effects` 配列を順に適用する。非紋章即時効果（例：資金+2）は常に適用し、`GrantFactionEmblem` 評価時点で「所持紋章数 `>= 3` **または** 同一 `emblemId` を既に所持」なら紋章を追加せず `emblemOverflowFallback` を適用する。プール長・3候補抽選・Mulberry32 消費回数は完全不変。
       - プール長別抽選契約（`pool.length <= count` なら非消費で先頭 `count` 件、`pool.length > count` なら Mulberry32 を `count` 回消費）と真理値表を明記。

3. **B-03（`ReplayRecord` コマンド型とリビジョン固定）**
   - `extension-architecture-and-effects.md` §§1.3–2:
     - `ReplayCommand = UnitCommand | { readonly kind: "EndPlayerTurn" }` を定義し、`ReplayRecord.commands` を `readonly ReplayCommand[]` に改める。
     - `ReplayRecord` に `islandId`, `rulesetId`, `rulesetRevision`, `scenarioId`, `scenarioRevision`（内容ハッシュ）を追加。
     - 進行途中復元時の接頭辞コマンド再生による `pendingRuinsChoices` / `factionEmblems` / `fog` / `rngState` 再構成契約を明記。

4. **B-04（霧下予測の非漏洩契約）**
   - `extension-architecture-and-effects.md` §4.4 および `ux-redesign-and-wireframes.md` §4.3:
     - 真状態での戦闘実行（`resolver`）と、UI プレビュー・限定情報 AI の予測計算（`PlayerObservation`＋公開 `RulesetDefinition` のみを入力、未探索資源・非公開敵紋章は一切参照せず、`hasHiddenUncertainty` フラグのみ許容）を厳格分離。
     - 公開観測が同一な2状態（霧内の隠れた甲殻菌床接続や敵紋章のみ異なる）で、予測数値・`BreakdownEntry[]`・SVG/DOM 属性・ログ・AI 決定が完全一致することを可視性表と必須テストとして明記。
     - `buildAiDecisionContext` が未探索資源配置を含む生マップ（`resourceVariants` 等）を AI へ渡さないサニタイズ境界を明記。

5. **B-05（盤面占有率の計測式統一）**
   - `ux-redesign-and-wireframes.md` §§3.1, 3.2, 3.5 および `m14-extension-roadmap.md` §4.4:
     - 比較表および受け入れ基準を同一計測式の **2指標** に統一：
       - **指標 A（非遮蔽盤面ステージ占有率＝`#board-stage` の他UI非遮蔽可視面積 / ビューポート面積）**: Desktop `1280×800` 通常時 `>= 82%` / 選択時 `>= 75%`（`scrollHeight <= innerHeight`）、Mobile `390×844` 通常時 `>= 75%` / 選択時 `>= 60%`（横はみ出し `0px`、全操作・開示要素 `>= 44×44px`）。
       - **指標 B（ビューポート内実効非クリップ SVG 面積率＆100% 全体可視性）**: 初期 `"fit"` 状態で全36ヘクスが100%クリップされずに収まり、Desktop `1280×800` 実効非クリップ SVG 面積率 **`>= 60%`**（刷新前実測 **40.84%** 比約1.5倍）、Mobile `390×844` 実効非クリップ SVG 面積率 **`>= 35%`**（等比全体フィット上限 39.4% に対し高効率フィット、横はみ出し0）。

6. **Major M-01〜M-07 & Minor m-01〜m-02**
   - **M-01**: `archipelago-flavor-and-islands.md` §5.3 で、島2の中央橋梁2マスは `ScenarioDefinition.initialRoads` による初期道路開通（`hasRoad: true, traffic: 1`）＋ `roadThreshold: 1` へ統一し、工業三択5種の仮効果束（旧式金庫: 資金+8 / 設計図: 科学+8 / 野戦整備: 資金+4・回復+4 / 合同組合: 資金+4・科学+4 / 緊急貨物: 資金+6・回復+2）を明記。
   - **M-02 / M-03 / M-04**: `extension-architecture-and-effects.md` §5 と `m14-extension-roadmap.md` に、①静的バリデータ（定義検証）vs ②実行時不変条件 vs ③小型シナリオ到達必須Witness・変異テスト、および `F9` の有限モデル境界（盤面・効果値・キー数・キュー長・探索打ち切り時扱い）を明記。
   - **M-05**: `m14-extension-roadmap.md` に `core-purity.test.ts`（`islands/` 再帰走査、`effects.ts` 許可）と `web-boundary.test.ts`（`flavors/` 再帰走査、静的 TS `AssetPackManifest` による `fetch(` 不使用、霧非漏洩厳格保護）の移行責務（WP-1 / WP-6）を明記。
   - **M-06**: `m14-extension-roadmap.md` §1 DAG に `WP-3 --> AUD1` を追加し、§4・§5 で A0→WP-1入口、A1（WP-1/2/3完了）、A3（SVG先行UX承認＋PNG統合追加承認）、`npm test` の `pretest` と `:f9` コマンドを整合。
   - **M-07**: `m14-extension-roadmap.md` §4.3 で、島1は M10 実績（無印ミラー45.0%・制覇21.7%・科学26.7%・経済51.7%、保存レポート上の軍事55.7%を含む既存基準の無劣化維持）を基準とし、島2・島3のホールドアウト母集団（席交換・文明組合せ・分母・引き分け・点推定＆95%CI・10T VP率/決着ターン範囲・橋梁/森再生トレース確認）を明記。
   - **m-01 / m-02**: `extension-architecture-and-effects.md`・`m14-extension-roadmap.md`・`asset-production-spec.md` の凍結 `.qnt` 本数を **20本**（`formal/` 11本＋`formal/witnesses/` 9本＋補完 `tests/mbt/models/` 4本）と実ファイルに合わせ、アセット必須数を **13必須＋3任意／島（計39必須）**、`AssetSlotEntry.bounds` 追加、Step 1 キービジュアルは既存スロット合成縮図、`public/` 全体配布衛生検査へ統一。
   - `decision-log.md` §24 末尾に `M14-A0 明確化追補（2026-12-13）` を追記して正本整合を記録。

## 完了条件
- 上記全項目が矛盾なく各ファイルに反映され、プロダクトコード（`src/`, `formal/`, `tests/`）は一切変更されていないこと。
