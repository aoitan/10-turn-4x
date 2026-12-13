# タスク仕様書: M14-WP4 — 3島 + `classic_mediterranean` Core データ定義

- **タスクID**: `M14-WP4`
- **目的**: 採択済み 3 つの島（『星冠の白亜神域』『黒煙の歯車要塞島』『胞子回廊の菌糸島』）および互換ベースライン `classic_mediterranean` の `CoreIslandManifest`・`RulesetDefinition`・`ScenarioDefinition` を `src/core/islands/` にデータ定義し、静的検証・全遷移等価性・リプレイ再現を検証する。
- **参照正式仕様**:
  - `docs/spec/archipelago-flavor-and-islands.md`（§§4〜7）
  - `docs/spec/extension-architecture-and-effects.md`（§§1.3, 2, 4.1〜4.5）
  - `docs/m14-extension-roadmap.md`（§2 WP-4, §4.2）
- **依存タスク**: `M14-WP1` 完了
- **実装担当モデル**: Claude Sonnet 5.5 (`--model sonnet`)
- **変更対象**:
  - `src/core/islands/classic-mediterranean.ts`
  - `src/core/islands/astral-sanctuary.ts`
  - `src/core/islands/ferro-cogs.ts`
  - `src/core/islands/spore-veins.ts`
  - `src/core/islands/index.ts`（`ISLAND_IDS`, `CORE_ISLAND_MANIFESTS`, `getCoreIslandManifest`）
  - `tests/unit/core-m14-islands.test.ts`
  - `tests/unit/core-purity.test.ts`（`islands/` も純粋性走査対象に含まれていることを確認）

## 実装詳細

1. **`classic-mediterranean` (`classic_mediterranean`)**:
   - `M10_RULE_CONFIG` + `grid6x6_hex` と完全等価な `CoreIslandManifest`（+ `BOARD_IDS` 5 盤面との互換参照）。
   - `M10_RULE_CONFIG` の 5 文明と資源スロット（`defaultResourceVariants`）を `RulesetDefinition` + `ScenarioDefinition` で表現。
2. **島1『星冠の白亜神域』 (`astral_sanctuary`)**:
   - メカニズム・数値・6×6 点対称盤面・初期配置・資源スロット・5部族三択は `M10_RULE_CONFIG` + `grid6x6_hex` と完全一致（名称キー・ID は島1固有：`astral_none`, `astral_military`, `astral_economic` [`stackKey: "civ_econ_threshold"`, `-6`], `astral_science` [`stackKey: "civ_sci_threshold"`, `-4`], `astral_scout`）。
   - `rulesetRevision` / `scenarioRevision` は `computeDefinitionRevision` で算出し固定。
3. **島2『黒煙の歯車要塞島』 (`ferro_cogs`)**:
   - 6×6 点対称（`isMirrorSymmetric === true`）。中央蒸気峡谷（`Sea`）を挟む 2 本の鉄橋タイルを `terrain: "Land"` + `initialRoads`（`traffic: 1, hasRoad: true`）のチョークポイントとして配置。
   - 重装低機動ユニット（仮値：`maxHp: 6`, `attackPower: 4`, `moveLimit: 2`, `rangedAttackPower: 3`, `rangedCounterPower: 2`, `recruitCost: 10`）、`roadThreshold: 1`、施設費 `4/5/4`、`economicFacilityIncome: 2`、`scienceFacilityOutput: 2`、勝利閾値仮値（`economicVictoryTiles: 7`, `economicVictoryTreasury: 96`, `medievalTechCost: 34`）。
   - 資源3種（石炭坑・重鋼炉・高圧鉱脈）を `tileSpecs` 定義（すべて明示 `stackKey`、各Mod `<= 2`）。
   - 工業三択5種（旧式金庫 `+8金` / 設計図 `+8科` / 野戦整備 `+4金+4回復` / 合同組合 `+4金+4科` / 緊急貨物 `+6金+2回復`）、`emblemOverflowFallback: [GrantTreasury(4), GrantScience(4)]`。
   - 5 文明（`ferro_none`, `ferro_military`, `ferro_economic` [`stackKey: "civ_econ_threshold"`, `-8`], `ferro_science` [`stackKey: "civ_sci_threshold"`, `-4`], `ferro_scout`）。
4. **島3『胞子回廊の菌糸島』 (`spore_veins`)**:
   - 6×6 点対称（`isMirrorSymmetric === true`）。
   - ユニット共通キーワード：`TerrainRegenerate("Forest", 1)` + `CaptureHeal(1)`（Mod上限2）。
   - 胞子森（`Forest`）：`CombatDefMod(+1, appliesTo: "first_and_ranged_counter", stackKey: "spore_forest_def")` + `RoadThresholdOverride(1, stackKey: "spore_forest_road")`。
   - 資源3種：蜜露茸（`YieldMod(treasury, +2, +1, scope:"tile", stackKey:"nectar_yield")` + `AutoHealMod(+1, scope:"connectedEmpire", stackKey:"nectar_heal")`）、光胞子嚢（`FirstArrivalYieldMod(science, +2, scope:"tile", stackKey:"spore_sac_first")` + `YieldMod(science, +1, +0, scope:"tile", stackKey:"spore_sac_yield")`）、甲殻菌床（`ConnectedCostDiscount(recruit, 2, stackKey:"spore_chitin_recruit")` + `CombatDefMod(+1, scope:"connectedEmpire", stackKey:"spore_chitin_def")`）。
   - 変異紋章三択5種（硬殻 `+2金`+紋章 `CombatDefMod(+1, scope:"faction", stackKey:"emblem_shell")` / 速脈 `+4金`+紋章 `AutoHealMod(+1, scope:"connectedEmpire", stackKey:"emblem_pulse")` / 結晶胞子 `+3科`+紋章 `YieldMod(science, +1, +0, scope:"capital", stackKey:"emblem_spore_sci")` / 貪食根系 `+4金`+紋章 `FirstArrivalYieldMod(treasury, +1, scope:"tile", stackKey:"emblem_root")` / 棘牙 `+2回復`+紋章 `CombatAtkMod(+1, appliesTo:"melee_first", scope:"faction", stackKey:"emblem_fang")`）＋ `emblemOverflowFallback: [GrantTreasury(4), GrantScience(4)]`。
   - 5 文明（`spore_none`, `spore_military` [`InitialTech("Combat")`, `IgnoreTerrainDefense(1, stackKey:"civ_venom_ignore_terrain")`], `spore_economic` [`stackKey:"civ_econ_threshold"`, `-6`], `spore_science` [`stackKey:"civ_sci_threshold"`, `-4`], `spore_scout`）。
   - 全定義は `validateCoreIslandManifest` 通過必須。

## テスト要件 (`tests/unit/core-m14-islands.test.ts`)
1. 全4島が `validateCoreIslandManifest` および `isMirrorSymmetric` を通過すること。
2. 島1および `classic_mediterranean` が `M10_RULE_CONFIG` + `grid6x6_hex` と **全25文明組合せ × 固定シード** の逐次遷移・合法手・拒否理由・イベント・PRNG・観測で完全一致すること（許容差分は `islandId`/`rulesetId`/`scenarioId` のみ）。
3. 旧5盤面（`BOARD_IDS`）回帰テストが壊れていないこと。
4. 全4島でパスのみ手番・通常コマンド・遺跡選択・終局・`ReplayRecord` 再生・接頭辞復元（`pendingRuinsChoices` / `factionEmblems` / `fog` / `rngState` 照合）が完全一致すること。
5. 島3専用小型フィクスチャで：紋章上限3超過変換、同一紋章重複取得変換、複数遺跡キュー（継続局および首都陥落③打ち切り局）、同種資源2マス＋同値競合の入力順入替不変性を検証すること。
