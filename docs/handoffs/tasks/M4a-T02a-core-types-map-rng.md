# タスク指示書：M4a-T02a（TS コア型・RuleConfig・純粋 RNG・イベント・7地形マップ）

- **担当実装役**: Claude Code（**Sonnet 5.5**）
- **根拠**: [`docs/m4a-domestic-terrain-plan.md`](../../m4a-domestic-terrain-plan.md)、[`docs/decisions/decision-log.md`](../../decisions/decision-log.md) §8（`M4a-01`〜`M4a-09`、`ADR-M4a-01`）
- **対象ファイル**: `src/core/types.ts`, `src/core/ruleset.ts`, `src/core/rng.ts`, `src/core/events.ts`, `src/core/map-graph.ts`, `src/web/messages.ts`（最小文言追従）, `docs/glossary.md`（最小イベント名追従）, `tests/unit/core-m4a-types-map-rng.test.ts`（および既存テストの M3 互換追従）

---

## 0. 厳守事項（TDD・境界・後方互換）

1. **`src/core/` は完全純粋**（DOM・IO・時刻・`Math.random()` 禁止、`core-purity.test.ts` を維持）。
2. **`BOARD_IDS`（4要素）と `UNIT_IDS`（`["A0", "A1", "B0", "B1"]`）の定数値を壊さないこと**（`INITIAL_UNIT_IDS` として保持し `UNIT_IDS = INITIAL_UNIT_IDS` を維持。`UnitId = string` に拡張し、動的ユニット一覧取得用ヘルパー `sortedUnitIds` を追加する）。
3. **TDD（Red → Green）を厳守**し、`tests/unit/core-m4a-types-map-rng.test.ts` を先に書いて失敗を確認してから実装すること。
4. `M4a-T02a` 単体完了時点で `npm run typecheck && npm test` がすべて緑のまま通ること（`messages.test.ts` の網羅チェックに合わせ、`src/web/messages.ts`・`docs/glossary.md` へ新規理由/イベントの最小限の定義を先行補記して構わない。UI本実装と詳細用語整備は `M4a-T04` で行う）。
5. **コミット規約**: 日本語コミットメッセージ、バッククォート禁止、追加テスト列挙。

---

## 1. 実装仕様

### 1) `src/core/types.ts`

- `export const LAND_FEATURES = ["Plain", "Forest", "Hill", "Resource", "Ruins"] as const`
- `export type LandFeature = (typeof LAND_FEATURES)[number]`
- `export const FACILITY_TYPES = ["Economic", "Science", "Defense"] as const`
- `export type FacilityType = (typeof FACILITY_TYPES)[number]`
- `export const INITIAL_UNIT_IDS = ["A0", "A1", "B0", "B1"] as const`
- `export const UNIT_IDS = INITIAL_UNIT_IDS`（M3 後方互換維持）
- `export type UnitId = string`
- `export function sortedUnitIds(units: Readonly<Record<string, TurnUnit>>): UnitId[]`（例: 勢力 A→B・添字順または安定した辞書/番号順）
- `TurnUnit` に `readonly newlyRecruited: boolean` を追加。
- `TileState` に `readonly feature: LandFeature`, `readonly ruinsExplored: boolean`, `readonly facilities: readonly FacilityType[]` を追加。
- `VpBreakdown` に `readonly facilities: number`, `readonly science: number`, `readonly ruinsExplored: number` を追加。
- `UnitCommand` ユニオンに以下を追加（既存 `StepMove`・`MeleeAttack` は維持）：
  - `{ readonly kind: "BuildFacility"; readonly unitId: UnitId; readonly facility: FacilityType }`
  - `{ readonly kind: "Recruit"; readonly targetTile?: TileId }`
- `COMMAND_REJECTION_REASONS` に以下 6種を追加（計 20種）：
  - `"MovedBeforeBuild"`
  - `"NotOwnedLandForBuild"`
  - `"FacilityAlreadyBuilt"`
  - `"InsufficientTreasury"`
  - `"InvalidRecruitTile"`
  - `"NewlyRecruited"`

### 2) `src/core/ruleset.ts`

- `RuleConfig` に M4a 全パラメータを追加（[`docs/m4a-domestic-terrain-plan.md`](../../m4a-domestic-terrain-plan.md) §2 の表と一字一句一致させる）：
  - `treasurySlotThresholds: readonly number[]`
  - `initialScience: number`, `capitalScienceIncome: number`
  - `forestDefenseReduction: number`, `hillAttackBonus: number`, `defenseFacilityReduction: number`
  - `critRatePercent: number`, `critBonusDamage: number`, `rngSeed: number`
  - `resourceFirstArrivalTreasury: number`, `resourceBonusTreasury: number`, `resourceEnclaveBonusTreasury: number`
  - `resourceFirstArrivalScience: number`, `resourceScienceConnected: number`, `resourceScienceEnclave: number`
  - `ruinsExploreTreasury: number`, `ruinsExploreScience: number`
  - `economicFacilityCost: number`, `scienceFacilityCost: number`, `defenseFacilityCost: number`
  - `economicFacilityIncome: number`, `economicFacilityEnclaveIncome: number`
  - `scienceFacilityOutput: number`, `scienceFacilityEnclaveOutput: number`
  - `recruitCost: number`, `recruitMisfireTreasuryBonus: number`, `recruitMisfireScienceBonus: number`
  - `vpPerFacility: number`, `vpPerScience: number`, `vpPerRuins: number`
- **`DEFAULT_RULE_CONFIG`（M4a 既定値）**: plan §2 の M4a 既定値を凍結（`slotsPerTurn: 3`, `treasurySlotThresholds: Object.freeze([12, 24])`, `critRatePercent: 15` 等）。
- **`M3_RULE_CONFIG`（M3 後方互換用プリセット）**: `slotsPerTurn: 2`, `treasurySlotThresholds: Object.freeze([])`, 追加収入/バフ/クリティカル/VP 係数すべて `0` を凍結し、エクスポートする。
- `createRuleConfig(overrides)` で追加キーの整数・非負・範囲（例：`critRatePercent` は `0..100` の整数、`treasurySlotThresholds` は非負単調増加の整数配列、`rngSeed` は非負整数）を厳密検証し、`RangeError` を投げる。`treasurySlotThresholds` も `Object.freeze` すること。
- 補助関数 `getFacilityCost(config, facility): number` を用意してもよい。

### 3) `src/core/rng.ts`（新規）

- `Math.random()` を使わない純粋・決定論 32bit PRNG（例：Mulberry32 / Xorshift32、状態 `number` を uint32 `>>> 0` で保持）：
  - `initRngState(seed: number): number`
  - `nextRngUint32(rngState: number): { readonly value: number; readonly nextState: number }`
  - `rollPercent(rngState: number, ratePercent: number): { readonly hit: boolean; readonly nextState: number }`（`ratePercent <= 0` なら常に `hit: false` で状態進める／または進めないか明確化しテスト固定、`ratePercent >= 100` なら常に `hit: true`、通常は `(value % 100) < ratePercent`）

### 4) `src/core/events.ts`

- 新規イベント型を追加し `GameEvent`・`GAME_EVENT_KINDS` に含める（計 16種）：
  - `FacilityBuiltEvent` (`kind: "FacilityBuilt"`, `player`, `tileId`, `unitId`, `facility`, `cost`, `newTreasury`)
  - `FacilityDestroyedEvent` (`kind: "FacilityDestroyed"`, `tileId`, `facility`, `previousOwner`, `newOwner`)
  - `UnitRecruitedEvent` (`kind: "UnitRecruited"`, `player`, `unitId`, `tileId`, `cost`, `newTreasury`)
  - `RecruitMisfiredEvent` (`kind: "RecruitMisfired"`, `player`, `treasuryBonus`, `scienceBonus`, `newTreasury`, `newScience`)
  - `RuinsExploredEvent` (`kind: "RuinsExplored"`, `player`, `tileId`, `unitId`, `treasuryBonus`, `scienceBonus`, `newTreasury`, `newScience`)
- 既存イベントの拡張（既存フィールド互換を保ち、オプショナルで追加）：
  - `MeleeCombatResolvedEvent`: `isCritical?: boolean`, `hillBonus?: number`, `forestReduction?: number`, `defenseReduction?: number`
  - `FirstArrivalIncomeGrantedEvent`: `scienceAmount?: number`, `newScience?: number`
  - `StableProductionCollectedEvent`: `scienceAmount?: number`, `newScience?: number`
- `GameEndedEvent`: 既存どおり `vpBreakdown?: Readonly<Record<PlayerId, VpBreakdown>>` に新内訳が入る。

### 5) `src/core/map-graph.ts`

- `MapGraph` に `readonly landFeatures: ReadonlyMap<TileId, LandFeature>` と `getLandFeature(id: TileId): LandFeature`（範囲外は `RangeError`、非 `Land` は `"Plain"`）を追加。
- `GridSpec` / `CustomGraphSpec` に任意の `readonly landFeatures?: readonly LandFeature[]` を追加（省略時はすべて `"Plain"`）。
- `GRID7X7_HEX`（`grid7x7_hex`）に [`docs/m4a-domestic-terrain-plan.md`](../../m4a-domestic-terrain-plan.md) §3 の **7地形上下鏡映配置** を設定し、`isMirrorSymmetric` が `landFeatures` の対称性も検査するよう更新する（`grid7x7_hex` で `isMirrorSymmetric === true` になること！）。
- `grid2x4_hex`・`grid3x3_hex`・`grid4x5_hex` の陸マスは既定 `"Plain"` とする。

### 6) 既存テストとの整合（`M4a-T02a` 時点で `npm test` 緑を維持）

- `tests/unit/core-t02a-types-ruleset.test.ts`・`tests/unit/core-m3*.test.ts` などで、`DEFAULT_RULE_CONFIG` の旧値（`slotsPerTurn: 2` 等）や旧カウント（`COMMAND_REJECTION_REASONS` 14件、`GAME_EVENT_KINDS` 11件）を直接アサートしているテストは、`M3_RULE_CONFIG` 参照や新しい要素数のアサートに整合させること（ただし規則ロジックを変更するテストは `M4a-T02b` で対応し、`src/core/engine.ts` の M3 ロジックはこの段階では壊さないこと）。
- 注意：もし `DEFAULT_RULE_CONFIG` の `slotsPerTurn` を `3` にすると、引数なしで `createInitialState(...)` を呼ぶ M3 テストの前提が変わるため、`createInitialState` を引数なしで呼んでいる既存 M3/Web テストが `remainingSlots === 2` を期待している箇所があるか確認し、M3 固有の期待値を持つテストでは `M3_RULE_CONFIG` を渡すか、`M4a-T02b` と合わせて一貫させること（`npm test` が緑で終わること）。

---

## 2. 完了条件・検証コマンド

1. `npm run typecheck && npm test`（すべて exit 0、既存 M3 単体テスト・MBT・Web テスト含め全緑）
2. `git status` で不要ファイルなし、`formal/*.qnt` 無変更
3. 日本語コミットメッセージ（バッククォート禁止・追加テスト名列挙）でコミットすること
