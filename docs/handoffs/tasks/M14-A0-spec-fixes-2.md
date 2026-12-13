# タスク仕様書: M14-A0-FIX-2 — `M14-A0-reaudit1-report.md` 残件12件の完全解消

- **担当**: Claude Code Sonnet (`--model sonnet`)
- **目的**: [`docs/handoffs/audits/M14-A0-reaudit1-report.md`](../audits/M14-A0-reaudit1-report.md) で要修正となった残件12件（`B-01`〜`B-05`, `M-01`〜`M-04`, `M-06`, `M-07`, `m-01`）を正本仕様書・ロードマップ・意思決定ログ §24 に完全に反映し、`Verdict: APPROVE` を達成する。
- **変更対象（ドキュメントのみ・`src/`, `formal/`, `tests/` は変更しない）**:
  - `docs/spec/extension-architecture-and-effects.md`
  - `docs/spec/archipelago-flavor-and-islands.md`
  - `docs/spec/ux-redesign-and-wireframes.md`
  - `docs/m14-extension-roadmap.md`
  - `docs/decisions/decision-log.md`

## 修正仕様（12件すべてを正確に反映すること）

1. **B-01（M3〜M10 互換写像の完全化）** — `extension-architecture-and-effects.md` §§1.3, 4.5:
   - `TileSpecDefinition` に基礎産出フィールドを明示する（資源固有効果2枠と分離し、Mod上限2を圧迫しない設計）：
     - `firstArrivalYield?: { readonly treasury?: number; readonly science?: number }`（未指定時はデフォルト `0` または `Resource` 基礎設定値）
     - `stableYield?: { readonly treasury: number; readonly enclaveTreasury: number; readonly science: number; readonly enclaveScience: number }`
   - これにより §4.5 の `RESOURCE_VARIANTS` 11種＋デフォルト `Resource` の写像表を更新：
     - `grain`: `firstArrivalYield`（`baseConfig.firstArrivalIncome + resourceFirstArrivalTreasury` の差分分として `treasury: 1`）、`stableYield`（`treasury: 2, enclaveTreasury: 1, science: 0, enclaveScience: 0`）、`effects: []`。
     - `ore1`: `firstArrivalYield: { science: 1 }`, `stableYield: { treasury: 0, enclaveTreasury: 0, science: 1, enclaveScience: 1 }`, `effects: []`。
     - `ore2`: `firstArrivalYield: { science: 1 }`, `stableYield: { treasury: 0, enclaveTreasury: 0, science: 2, enclaveScience: 1 }`, `effects: []`。
     - `ore_front`: `firstArrivalYield: { science: 2 }`, `stableYield: { treasury: 0, enclaveTreasury: 0, science: 1, enclaveScience: 1 }`, `effects: []`。
     - `iron_recruit`: `firstArrivalYield: { treasury: 1 }`, `stableYield: { treasury: 1, enclaveTreasury: 0, science: 0, enclaveScience: 0 }`, `effects: [ConnectedCostDiscount(recruit, 2, stackKey: "m10_iron_recruit_discount")]`。
     - `iron_heal`: `firstArrivalYield: { treasury: 1 }`, `stableYield: { treasury: 1, enclaveTreasury: 0, science: 0, enclaveScience: 0 }`, `effects: [AutoHealMod(+1, scope: "connectedEmpire", stackKey: "m10_iron_heal_bonus")]`。
     - `iron_recruit_0t`: `effects: [ConnectedCostDiscount(recruit, 2, stackKey: "m10_iron_recruit_discount")]`。
     - `iron_heal_0t`: `effects: [AutoHealMod(+1, scope: "connectedEmpire", stackKey: "m10_iron_heal_bonus")]`。
     - `iron_fac_0t`: `effects: [ConnectedCostDiscount(facility, 2, stackKey: "m10_iron_fac_discount")]`。
     - `iron_atk`: `effects: [CombatAtkMod(+1, appliesTo: "melee_all", scope: "connectedEmpire", stackKey: "m10_iron_atk_bonus")]`。
     - `iron_rec_sci`: `stableYield: { treasury: 0, enclaveTreasury: 0, science: 1, enclaveScience: 0 }`, `effects: [ConnectedCostDiscount(recruit, 2, stackKey: "m10_iron_recruit_discount")]`。
     - デフォルト `Resource`（バリアント未指定）: `firstArrivalYield` = `{ treasury: baseConfig.resourceFirstArrivalTreasury, science: baseConfig.resourceFirstArrivalScience }`, `stableYield` = `{ treasury: baseConfig.resourceBonusTreasury, enclaveTreasury: baseConfig.resourceEnclaveBonusTreasury, science: baseConfig.resourceScienceConnected, enclaveScience: baseConfig.resourceScienceEnclave }`。
   - **重要**：`iron_recruit` / `iron_recruit_0t` / `iron_rec_sci` は共通 `stackKey: "m10_iron_recruit_discount"` を共有し、`iron_heal` / `iron_heal_0t` は共通 `stackKey: "m10_iron_heal_bonus"` を共有するため、異種資源同時接続でも重複加算されない（検証用フィクスチャを必須化）。
   - `CombatDefMod` に `appliesTo?: "all" | "first_and_ranged_counter"` を追加し、現行の森（`baseConfig.forestDefenseReduction`）と防衛施設（`baseConfig.defenseFacilityReduction`）を `appliesTo: "first_and_ranged_counter"`（近接/遠距離の先制と遠距離反撃に効き、近接反撃には効かない）、`CombatAtkMod` の丘（`baseConfig.hillAttackBonus`）を `appliesTo: "all_first", condition: "stationedHill"` として、`M3`（0）〜`M10`（1）まで基礎設定値をそのまま写像することを明記する。

2. **B-02（全 StaticModifier への `stackKey` 必須化と完全全順序）** — `extension-architecture-and-effects.md` §§4.1, 4.3:
   - 10個すべての常在修飾プリミティブ（`ConnectedCostDiscount`, `CounterAtkMod`, `VictoryThresholdMod` を含む全10種）のパラメータ表へ **`stackKey: string`** を明記する。
   - 同一エンティティ内の `(kind, stackKey)` 重複は `validateRuleset` が `RangeError` で拒否し、異なるエンティティ間で同キー・同値となった場合のL3代表決定は全順序 **`Math.abs(delta)` 最大 → 符号付き `delta` 最大（正優先） → `sourceKind` 固定優先順（`base < terrain < feature < resource < facility < unit < civ < emblem < tech`） → `sourceId` 辞書順最小 → `effectIndex` 昇順** とし、同じキー・値が出ても非決定性にならないことを明記する。
   - `BreakdownEntry[]` は L2 Override について「採用された上書きには `status: "applied"`, `delta: overrideValue - l1BaseValue`、落選した上書きには `status: "suppressed"`, `delta: 0` を出力し、出力順は `(layer, sourceKindRank, sourceId, stackKey, effectIndex)` の完全全順序」に固定する。

3. **B-03（リプレイゲートの到達性・改訂ハッシュ入力規則・途中復元）** — `extension-architecture-and-effects.md` §2 & `m14-extension-roadmap.md` §4.2:
   - `rulesetRevision` / `scenarioRevision` は定義オブジェクトから `rulesetRevision` / `scenarioRevision` フィールド自身を除外した正規化 JSON の FNV-1a 内容ハッシュと明記する。
   - リプレイ検証の必須条件を分離して明記する：
     - 全4定義（互換・島1・島2・島3）で必須：パスのみ手番、通常コマンド、遺跡三択選択（該当プール）、終局、および途中接頭辞再生による保存状態再構成。
     - 島3専用フィクスチャで必須：紋章上限3超過時の代替ボーナス変換および同一紋章重複取得時の代替ボーナス変換。
   - `extension-architecture-and-effects.md` §2 の進行途中復元を「必須契約（接頭辞コマンド列再生による完全再構成）」としてロードマップ §4.2 と揃える。

4. **B-04（`PublicRulesetView` 型の分離と終局公開条件の統一）** — `extension-architecture-and-effects.md` §§1.3, 4.4.1 & `ux-redesign-and-wireframes.md` §4.3:
   - `PublicRulesetView`（`RulesetDefinition` から `baseConfig.resourceVariants`・`baseConfig.rngSeed` 等の非公開/シード情報を除外し、UI・限定情報AIに必要な公開ルール・効果定義のみを保持する射影型、生成関数 `projectPublicRuleset(ruleset)`）を定義する。
   - `hasHiddenUncertainty` および予測範囲は **`PlayerObservation` と `PublicRulesetView` のみ**から決定することを明記する。
   - 敵 `factionEmblems` や全盤面の公開条件を「`GameFinished`」ではなく現行型と一致する **`status === "Finished"`（`phase === "GameOver"`）** に統一する。

5. **B-05（刷新前比較の同一条件化）** — `ux-redesign-and-wireframes.md` §§1, 3.1, 3.5 & `m14-extension-roadmap.md` §4.4:
   - 刷新前データとして、①現行仕様上の左列表示見積（`715×609px` = **42.52%**, `100%`ズーム）と、②実ブラウザ実測ベースライン（`m14-ux-baseline.md`: `1280×800`・`100%`ズーム・手元濃色試作における実効非クリップ SVG 面積率 **40.84%**、`scrollHeight = 4283px`、モバイル `390×844` では `807px` 幅固定で `+417px` 横はみ出し）を区別して明記し、旧 UI の `.board-stage` 相当領域も含め同一計算式（指標A＝非遮蔽ステージ面積/ビューポート、指標B＝非クリップSVG面積/ビューポート＋全36ヘクス100%非クリップ可視性）での比較表に整理する。

6. **M-01（島2 橋梁タイルの地形・初期道路整合）** — `archipelago-flavor-and-islands.md` §5.3 & `extension-architecture-and-effects.md` §4.4:
   - 島2の中央の2本の橋梁候補マスは、海ではなく **「蒸気峡谷（進入不可の `Sea` タイル群）の間に架けられた2本の狭隘な鉄橋陸路（`terrain: "Land"`）に `ScenarioDefinition.initialRoads` で初期道路（`traffic: 1, hasRoad: true`）を敷設したチョークポイント」** として定義する。これにより `initialRoads` は `Land` のみという共通バリデータ規則、移動ルール（`Navigation` なしでも陸の鉄橋のみ渡河可能・左右の蒸気峡谷 `Sea` は `Navigation` 後のみ航路化）、および補給 BFS のすべてが1ミリも矛盾せず整合する！

7. **M-02（`CaptureHeal` 対象・回復順・複数遺跡キュー）** — `extension-architecture-and-effects.md` §§4.1, 4.3 & `archipelago-flavor-and-islands.md` §6.3:
   - `CaptureHeal(amount)` の発動条件を「手番末 ① `captureStations` にて、当該ターンにその部隊が新たに自軍領へ変えた陸マス（中立・敵領奪取を問わず `prev.owner !== activePlayer`）で発動。1手番1部隊1回のみ適用」と明記する。
   - 回復の順序と境界を固定：① 領有確定（`CaptureHeal` はここで発動、上限 `maxHp`）→ 遺跡選択保留時はここで中断し（②〜⑤は未実行）、全遺跡選択完了後に再開 → ② 補給再計算 → ③ 首都陥落 → ④ 安定生産 → ⑤ 自動回復（接続自領上の `baseConfig.healAmount + AutoHealMod` を先に適用し、続けて `TerrainRegenerate` を適用、いずれも上限 `maxHp`、各ステップ1回のみ）。
   - 複数遺跡キュー到達条件を Witness 表に明記（1手番で複数ユニットが別々の未探索遺跡へ同時到着し、`sortedUnitIds` 昇順でキュー処理後に②〜⑤が1回だけ走るケース）。

8. **M-03（§5.1 検証責務の整合）** — `extension-architecture-and-effects.md` §§4.4, 5.1:
   - §5.1 ③（`validateRuleset` / `validateScenario` / `validateCoreIslandManifest`）から「実行時の紋章上限3」を外し（それは ① 実行時不変条件の責務）、§5.1 ③ は「定義の静的必要条件（Mod上限2、非紋章代替ボーナス、道路閾値>=1、基礎勝利閾値>=1、盤面陸マス数>=必要接続数、要求スロットIDが `tileSpecs` に存在等）」のみと明記。各勝ち筋の成立性は到達トレース（成功Witness）で確認する構成に揃える。

9. **M-04（`F9` 有限モデル境界と一般性の整合）** — `extension-architecture-and-effects.md` §5.1 & `m14-extension-roadmap.md`:
   - §5.1 ⑤ と §5.1.1 の表現を統一し、`F9` の有限値域には実数値および抽象代表値（例：`VictoryThresholdMod` 等の数値補正は `M10` の `-6`/`-4` や島2/3の仮値を含む有界集合を包含するか、同値類分割された代表パラメータ境界）を明記し、「既存18プリミティブで定義した新規島は、`F9` の有限モデルが検証した代数法則（可換 L2、L3 `stackKey` 全順序、L4 クランプ、0連鎖、紋章上限3、霧非漏洩）の前提条件（`validateRuleset` 範囲内）を満たす限り共通不変条件を維持する」という正確な保証境界に改める。

10. **M-06（WP-5/WP-6/A3 依存と監査表・担当WPの整合）** — `m14-extension-roadmap.md` §§1, 4, 5:
    - §1 の DAG と §5 を整備：WP-6 は WP-4 の仮データで実装・SVG先行UX検証を進め、WP-5 の確定数値反映後に確定値再確認を経て `M14-A3` 本承認へ進むフロー（または `WP-5 --> WP-6` の最終再確認依存）を明記。
    - §4.2・§4.3・§4.4・§4.5 の全ゲートに担当 WP を明記。
    - §5 の「3つの監査ゲート」表記を「4つの独立監査ゲート（`M14-A0` 事前仕様監査 ＋ 本実装3ゲート `M14-A1`, `M14-A2`, `M14-A3`）」へ修正して表と完全に一致させる。

11. **M-07（バランスゲート母集団・分母・CI・決着ターン・島1無劣化の確定）** — `m14-extension-roadmap.md` §4.3 & `decision-log.md` §24:
    - 島1：`M10` 基準の無劣化維持（`M10_RULE_CONFIG` と全状態遷移完全一致 ＋ ホールドアウト比較での既存結果 `無印ミラー A45.0% / 制覇21.7% / 科学26.7% / 経済51.7%` の保持、保存実績の軍事 `55.7%` セルの経緯を明記）。
    - 島2・島3（探索シード群と完全分離したホールドアウトシード群で計測）：
      - **母集団**: ① 全情報 `mcts-fullinfo` 無印ミラー席交換 `N >= 100` 局（両席計100局以上）、② 霧あり `noisy-heuristic` 無印ミラー席交換 `N >= 500` 局、③ 霧あり各特化文明 vs 無印（席交換各文明 `N >= 100` 局、計 `400+` 局）、④ 霧あり `ismcts` スポット確認 `N >= 40` 局。
      - **合格基準**:
        - 先手 A 勝率（引き分けは 0.5 換算）：無印ミラーで点推定 **45〜55%**（かつ 95% Wilson CI が `[35%, 65%]` 内外に大きく逸脱せず片側偏り極端でないこと）。
        - 3種即時勝利割合：**全決着局（VP勝利除く即時勝利＋VP勝利の全体、または即時勝利総数に対する比率を明確化：全決着を分母とし、CapitalFall / ScienceVictory / EconomicVictory 各 `>= 12%` かつ即時勝利内の割合各 `>= 15%`、VP勝利割合 `<= 40%`、シム未決着打ち切り `0`）**。
        - 平均決着ターン：島2 `6.5〜9.5T`（重厚陣地戦）、島3 `6.0〜9.0T`（森再生シナジー）。
        - 5文明 vs 無印勝率偏差：各特化文明の対無印勝率と `50%` との差が **`±5pt` 以内**（例：`45%〜55%`、サンプル誤差注記付き）。
        - メカニズム動作実績トレース：島2で橋梁道路経由勝利、島3で `TerrainRegenerate`/`CaptureHeal`/紋章3+変換を含む実勝敗トレースを確認。
    - `decision-log.md` §24 の「固定」表現も「本追補およびロードマップ §4.3 に確定」と整合させる。

12. **m-01（凍結資産の実ファイル表記統一）** — `extension-architecture-and-effects.md` §5.1 ⑥:
    - `tests/mbt/f0..f8-conformance.test.ts` を実ファイル一覧（`tests/mbt/{f0,f4,f5,f6,f7,f8}-conformance.test.ts` 計6本）に差し替え、基準コミット `ae66c0d` と計20本（`.qnt` 11+9）＋補完4本の台帳と一致させる。

## 完了条件
- 上記12件すべてがドキュメント間で100%整合し、`src/`, `formal/`, `tests/` に一切変更がないこと。
