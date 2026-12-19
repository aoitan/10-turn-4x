# タスク仕様書: M14-WP1 — Core 5層型・18効果基盤・4レイヤー解決・静的検証器・互換統合

- **タスクID**: `M14-WP1`
- **目的**: 採択済み拡張基盤仕様（[`docs/spec/extension-architecture-and-effects.md`](../../spec/extension-architecture-and-effects.md) および [`docs/decisions/decision-log.md`](../../decisions/decision-log.md) §24）に基づき、共通エンジン・効果システム・4レイヤー解決・静的検証器・公開観測射影・決定論リプレイ基盤を TDD で実装する。
- **参照正式仕様**:
  - `docs/spec/extension-architecture-and-effects.md`（§§1.3, 2, 4.1〜4.5）
  - `docs/decisions/decision-log.md`（§24 第1〜4回追補含む）
- **依存タスク**: `M14-WP0`
- **実装担当モデル**: Claude Opus 5.5 (`--model opus`)
- **監査担当モデル**: GPT-6 Luna（局所レビュー）、GPT-6.2 Sol（`M14-A1`、Codex復旧後に正式実施）
- **絶対禁止事項**:
  - `formal/f0_*`〜`f8_*` および `formal/witnesses/f0_*`〜`f8_*`（20本）を 1 バイトも変更しないこと。
  - `src/core/ruleset.ts` の凍結プリセット `M3_RULE_CONFIG`〜`M10_RULE_CONFIG` および `src/core/map-graph.ts` の `BOARD_IDS` / `BOARD_PRESETS` を壊さないこと。
  - `src/core/ai.ts` の禁止 import（`validation|resolver|map-graph|engine|ai-runner|ruins|rng`）を増やさないこと。
  - 既存の `tests/mbt/f*-conformance.test.ts` や既存単体テスト 3,149 件を壊さないこと（`EngineState` への新規フィールドはオプショナルまたは `createInitialState` での安全初期化により既存テストリテラル・MBT 射影と 100% 互換に保つ）。

---

## 1. 実装対象と詳細設計

### 1.1 `src/core/effects.ts`（新設・純粋モジュール）
1. **閉じた 18 効果プリミティブ（Discriminated Union）**:
   - **StaticModifiers（10種、すべて `readonly stackKey: string` 必須）**:
     - `CombatAtkMod`: `{ kind: "CombatAtkMod"; delta: number; appliesTo: "melee_first" | "melee_all" | "ranged_first" | "all_first"; condition?: "always" | "stationedAtTurnStart" | "stationedHill"; scope?: "tile" | "connectedEmpire" | "faction"; stackKey: string }`
     - `CombatDefMod`: `{ kind: "CombatDefMod"; delta: number; appliesTo?: "all" | "first_and_ranged_counter"; scope?: "tile" | "connectedEmpire" | "faction"; stackKey: string }`
     - `CounterAtkMod`: `{ kind: "CounterAtkMod"; delta: number; stackKey: string }`
     - `IgnoreTerrainDefense`: `{ kind: "IgnoreTerrainDefense"; amount: number; stackKey: string }`
     - `YieldMod`: `{ kind: "YieldMod"; currency: "treasury" | "science"; connected: number; enclave: number; scope: "tile" | "capital" | "connectedEmpire"; stackKey: string }`
     - `FirstArrivalYieldMod`: `{ kind: "FirstArrivalYieldMod"; currency: "treasury" | "science"; amount: number; scope?: "tile" | "capital" | "connectedEmpire"; stackKey: string }`
     - `ConnectedCostDiscount`: `{ kind: "ConnectedCostDiscount"; target: "recruit" | "facility"; discount: number; stackKey: string }`
     - `VictoryThresholdMod`: `{ kind: "VictoryThresholdMod"; target: "econTreasury" | "finalTechCost"; delta: number; stackKey: string }`
     - `RoadThresholdOverride`: `{ kind: "RoadThresholdOverride"; threshold: number; stackKey: string }`
     - `AutoHealMod`: `{ kind: "AutoHealMod"; delta: number; scope?: "tile" | "connectedEmpire" | "faction"; stackKey: string }`
   - **Keywords（4種）**:
     - `FirstStepScout`: `{ kind: "FirstStepScout"; mode: "first_step" | "first_step_once" | "every_step" | "range2" }`
     - `TerrainRegenerate`: `{ kind: "TerrainRegenerate"; feature: LandFeature; amount: number }`
     - `InitialTech`: `{ kind: "InitialTech"; tech: TechId }`
     - `CaptureHeal`: `{ kind: "CaptureHeal"; amount: number }`
   - **InstantEffects（4種）**:
     - `GrantTreasury`: `{ kind: "GrantTreasury"; amount: number }`
     - `GrantScience`: `{ kind: "GrantScience"; amount: number }`
     - `HealActorUnit`: `{ kind: "HealActorUnit"; amount: number }`
     - `GrantFactionEmblem`: `{ kind: "GrantFactionEmblem"; emblemId: string; labelKey: string; effect: StaticModifierSpec }`
   - `NonEmblemInstantEffectSpec = Exclude<InstantEffectSpec, { kind: "GrantFactionEmblem" }>`
   - 定数：`MAX_MODS_PER_ENTITY = 2`, `MAX_FACTION_EMBLEMS = 3`
2. **型 `BreakdownEntry` & `FactionEmblem`**:
   - `sourceKind`: `"base" | "terrain" | "feature" | "resource" | "facility" | "unit" | "civ" | "emblem" | "tech" | "clamp"`
   - `{ readonly layer: 1 | 2 | 3 | 4; readonly sourceKind: SourceKind; readonly sourceId: string; readonly labelKey: string; readonly delta: number; readonly stackKey?: string; readonly status?: "applied" | "suppressed" }`
   - `FactionEmblem`: `{ readonly emblemId: string; readonly labelKey: string; readonly effect: StaticModifierSpec }`
3. **4レイヤー決定論解決関数（0連鎖・Mulberry32非消費）**:
   - L1: 基礎値
   - L2（Override）: 0件なら L1 維持。1件以上なら `Math.min(...overrides)` で置換（同値時は `sourceId` 辞書順最小を採用 `status: "applied"`, `delta: minVal - baseVal`、落選は `status: "suppressed"`, `delta: 0`）。
   - L3（加減算 & `stackKey`）: 同一 `stackKey` 内の代表選択は **`Math.abs(delta)` 最大 → 符号付き `delta` 最大（正優先） → `sourceKind` 優先順（`base < terrain < feature < resource < facility < unit < civ < emblem < tech`） → `sourceId` 辞書順最小 → `effectIndex` 昇順**。異種 `stackKey` は全加算。出力順は `(layer, sourceKindRank, sourceId, stackKey, effectIndex)` の完全全順序。
   - L4（クランプ）: ダメージ `>= 1`、コスト/実行時割引閾値 `>= 0`、HP `0..maxHp`、道路閾値 `>= 1`、基礎勝利閾値 `>= 1`。クランプ発生時は `sourceKind: "clamp"` エントリを付与。
   - 提供関数：`resolveNumericWithLayers`, `resolveCombatDamageBreakdown`, `resolveRoadThreshold`, `resolveRecruitCostBreakdown`, `resolveFacilityCostBreakdown`, `resolveStableYieldBreakdown`, `resolveFirstArrivalYieldBreakdown`, `resolveVictoryThresholdBreakdown`, `resolveAutoHealBreakdown` 等。

### 1.2 `src/core/extension-types.ts`（新設・純粋型＋正規ハッシュ）
- `RulesetDefinition`, `UnitArchetypeDefinition`, `TileSpecDefinition`（`firstArrivalYield?: { treasury?: number; science?: number }`, `stableYield?: { treasury: number; enclaveTreasury: number; science: number; enclaveScience: number }`, `effects: readonly EffectSpec[]`）, `CivilizationDefinition`, `RuinsOptionDefinition`, `TechMetadataDefinition`, `ScenarioDefinition`, `CoreIslandManifest`
- `PublicRulesetView` & `projectPublicRuleset(ruleset: RulesetDefinition): PublicRulesetView`:
  - `baseConfig` から `resourceVariants`・`rngSeed` を除外し、`rulesetRevision` も含めない（非公開値差分で一切変化しない純粋射影）。
- `ReplayCommand = UnitCommand | { readonly kind: "EndPlayerTurn" }`
- `ReplayRecord` (`schemaVersion: 1`, `islandId`, `rulesetId`, `rulesetRevision`, `scenarioId`, `scenarioRevision`, `civA`, `civB`, `rngSeed`, `commands: readonly ReplayCommand[]`)
- `canonicalJson(value)`：再帰的にオブジェクトキーを Unicode コードポイント順 (`a < b ? -1 : a > b ? 1 : 0`) に整列し、`JSON.stringify` へオブジェクト丸ごと渡さず `"{" + keys.map(...).join(",") + "}"` で直接連結する純粋関数。
- `computeFnv1a32Hex(input: string): string` & `computeDefinitionRevision(def, excludeField)`: UTF-8 バイト列に対する 32-bit FNV-1a（`0x811c9dc5`, `0x01000193`）、8桁小文字16進。`"{}"`→`"5465b825"`, `'{"id":"test"}'`→`"9fddad40"`, `{id:"probe",nested:{"10":"x","2":"y"}}`→`"0e2c6007"` をテスト検証。

### 1.3 `src/core/island-validator.ts`（新設・静的バリデータ）
- `validateRuleset(ruleset)`:
  - `unitArchetypes`, `tileSpecs`, `civilizations`, `ruinsPool` 各定義の `effects.length <= 2`、未知効果拒否、同一エンティティ内 `(kind, stackKey)` 重複拒否、空 `stackKey` 拒否。
  - `RoadThresholdOverride.threshold >= 1`、非負コスト、`medievalRequiredTechs` `0..3`、`economicVictoryTiles >= 1` / `economicVictoryTreasury >= 1` / `medievalTechCost >= 1` / `roadThreshold >= 1`。
  - `emblemOverflowFallback` 長さ `1..2`（空配列拒否）かつ `GrantFactionEmblem` を含まないこと。
  - すべて違反時は `RangeError` を投げる。
- `validateScenario(scenario, ruleset)`:
  - 首都が `Land`、初期部隊が `Land`（海・山不可）かつ非スタック、`initialRoads` がすべて `Land`（非陸は `RangeError`）、全陸マス数 `>= ruleset.baseConfig.economicVictoryTiles`、無向グラフ対称性・自己ループ禁止。
- `validateCoreIslandManifest(manifest)`:
  - `validateRuleset` + `validateScenario` 実行。
  - `Scenario` が参照する全 `resourceSlotId` / 特徴 ID が `Ruleset.tileSpecs` に存在すること。
  - 三択必須シナリオ（遺跡タイルあり かつ `requiresThreeChoiceRuins !== false` 相当、または `ruinsChoiceEnabled === true` のときプール長条件：`ruinsChoiceEnabled === true && ruinsCandidateCount >= 3` の島、あるいは `manifest.requireThreeChoiceRuins === true` では `ruinsChoiceEnabled === true && ruinsCandidateCount === 3 && ruleset.ruinsPool.length >= 3` を厳密検証し、`ruinsCandidateCount === 4` 等を `RangeError` で拒否）。

### 1.4 既存コアモジュールとの統合
1. **`src/core/types.ts` & `src/core/validation.ts` & `src/core/ruleset.ts`**:
   - `TurnUnit` に `readonly archetypeId?: string`（省略時 `"default"`）、`TileState` に `readonly resourceSlotId?: string | null`（省略時は従来の `feature: "Resource"` と `config.resourceVariants` から解決）。
   - `EngineState` に `readonly factionEmblems?: Readonly<Record<PlayerId, readonly FactionEmblem[]>>`, `readonly rulesetDef?: RulesetDefinition`, `readonly islandId?: string`, `readonly scenarioId?: string`。
   - 互換ヘルパ `buildRulesetFromRuleConfig(config)` を整備し、`rulesetDef` 未指定の従来テストや MBT 状態でも同一の 4レイヤー効果解決経路で 100% 同一挙動になるようにする。
2. **`src/core/economy.ts` & `src/core/ruins.ts` & `src/core/civilizations.ts`**:
   - `economy.ts` 本体の計算関数（`getEffectiveRecruitCost`, `getEffectiveFacilityCost`, `getEffectiveMeleeAttackPower`, `firstArrivalTreasuryOf`, `firstArrivalScienceOf`, `stableTreasuryOf`, `stableScienceOf`, `applyAutoHeal`）から直接の文字列 `switch`/`if (variant === ...)` を撤廃し、`effects.ts` の効果評価へ統一（`RESOURCE_VARIANTS` は互換 `TileSpecDefinition` テーブルとして定義）。
   - `grain` の `firstArrivalYield` / `stableYield` は固定値ではなく `baseConfig`（`resourceFirstArrivalTreasury`, `resourceBonusTreasury`, `resourceEnclaveBonusTreasury`）から導出し、M3 (`0/0/0`) と M10 (`1/2/1`) の両方に一致させる。
   - `iron_recruit` / `iron_recruit_0t` / `iron_rec_sci` は `stackKey: "m10_iron_recruit_discount"`、`iron_heal` / `iron_heal_0t` は `stackKey: "m10_iron_heal_bonus"`、`iron_atk` は `appliesTo: "melee_all"`。
   - `ruins.ts`: `applyRuinsRewardOption` が `RuinsOptionDefinition.effects`（`InstantEffectSpec[]`）と互換 `RuinsRewardEffects` の双方を処理し、非紋章即時効果を先適用後、`GrantFactionEmblem` で「所持数 `>= 3` または 同一 `emblemId` 既所持」なら `emblemOverflowFallback` を適用（PRNG消費・抽選契約不変）。
3. **`src/core/resolver.ts` & `src/core/victory.ts` & `src/core/engine.ts`**:
   - 通行道路判定は `resolveRoadThreshold`（L2 `RoadThresholdOverride` 考慮）を使用。
   - 戦闘計算（近接・遠距離）は `resolveCombatDamageBreakdown`（丘 `stationedHill`・森/防衛施設 `first_and_ranged_counter`・`IgnoreTerrainDefense`・`CombatAtkMod`・`CombatDefMod`・`CounterAtkMod`・L4 クランプ `>= 1`）を使用。
   - 手番末パイプライン：① 領有確定（`CaptureHeal` 発動：中立・敵領奪取問わず当該ターン新規領有の部隊へ1手番1回上限 `maxHp` 回復、イベントに `sourceKind: "capture_heal"` を記録）→ 遺跡選択保留ならここで中断 → ② 補給再計算 → ③ 首都陥落（成立時は即時決着リターン、④・⑤・`TerrainRegenerate` は一切実行しない）→ ④ 安定生産 → ⑤ 自動回復（接続回復 `healAmount + AutoHealMod` を先適用 `sourceKind: "connected_heal"` → 続けて `TerrainRegenerate` を適用 `sourceKind: "terrain_regenerate"`、各上限 `maxHp`）→ ⑥⑦⑧ 勝利・手番交代。
   - `engine.ts`: `createInitialStateFromIsland(manifest, options)`（`InitialTech` 等を `techFirstUnlockedTurn = null` として付与）、`replayRecord(record, resolveIsland)`（`record.rngSeed` が `baseConfig.rngSeed` を上書き、`EndPlayerTurn` 含む `ReplayCommand[]` 再生、接頭辞列からの途中状態再構成対応）。
4. **`src/core/observation.ts`**:
   - `ObservedTile` に `readonly resourceSlotId: string | null`（`Unexplored` 時は `null`、`Explored` は記憶スナップショット、`Visible` は最新）、`PlayerObservation` に `readonly ownEmblems: readonly FactionEmblem[]` と `readonly opponentEmblems: readonly FactionEmblem[] | null`（霧ON進行中は `null`、霧OFF/`God`/`status === "Finished"` 時公開）。
   - `predictObservedMeleeCombat(obs, publicRuleset, attackerId, targetTile)` および `predictObservedRangedCombat(...)` を実装し、**`PlayerObservation` と `PublicRulesetView` のみ**を入力として計算（未探索資源や非公開敵紋章を絶対に入力せず、秘匿要因が影響し得る場合は `hasHiddenUncertainty: true` を返す）。
5. **TDD テスト＆純粋性・ハードコード禁止検査**:
   - `tests/unit/core-m14-effects.test.ts`: 18プリミティブ、4レイヤー順位、L2 `applied`/`suppressed`、L3 同値/異種/入力順入替、`sourceId` 規則、L4 クランプ、0連鎖、紋章上限3＆重複時代替ボーナス＋PRNG不変、段階別回復イベント順序、首都陥落③打ち切り。
   - `tests/unit/core-m14-validation.test.ts`: 全 `RangeError` 異常系（Mod>2、重複 `stackKey`、`ruinsCandidateCount: 4`、非陸 `initialRoads`、紋章再帰 fallback 等）＋ `canonicalJson`/FNV-1a ベクトル検証。
   - `tests/unit/core-m14-legacy-compat.test.ts`: `M3` プリセット上の `grain` (`0/0/0`) 比較、全11資源バリアント、異種鉄資源同時接続（割引-2・回復+1 非累積）、`costHelperClampZeroTest` 互換、`M3`〜`M10` 既存振る舞い一致。
   - `tests/unit/core-m14-fog-preview.test.ts`: 公開観測が同一で霧内の甲殻菌床・敵紋章・`resourceVariants`・`rngSeed` のみ異なる2状態ペアで、`projectPublicRuleset`・`PlayerObservation`・`predictObserved*` が完全一致する非干渉テスト。
   - `tests/unit/core-purity.test.ts`: `src/core/`（`islands/` 含む）の再帰走査純粋性チェック、および `src/core/islands/`・互換テーブル以外の本体ロジック（`economy.ts`, `resolver.ts`, `ai.ts`, `victory.ts`, `validation.ts`, `observation.ts`）に特定島IDや資源バリアント文字列分岐が存在しないことを静的検査。

## 2. 完了条件
- `npm run typecheck && npm run build && npx vitest run` がエラー・スキップ・緩和なしで全通過。
- 凍結 `F0`〜`F8`（20本）の SHA-256 ハッシュがベースラインと 100% 一致。
