# タスク指示書：M4b-T02a（M4b 型定義・ルール設定・イベント・距離2グラフ）

- 対象フェーズ: M4b Step 2a（TS コア基盤）
- 担当モデル: Claude Code（Sonnet 5.5）
- 根拠資料:
  - `docs/decisions/decision-log.md` §9（`M4b-01`〜`M4b-07`, `ADR-M4b-01`）
  - `docs/m4b-tech-ranged-plan.md` §2〜§3
  - `formal/f5_tech_ranged.qnt`（型・定数・距離2の定義参照）

---

## 0. 厳守事項

1. **`formal/` 配下（全 16 本の `.qnt`）および既存スイートは変更禁止**。
2. コア純粋性維持：`src/core/` 配下は `Math.random` / DOM / IO / 時刻 / `src/web` へ一切依存しないこと。
3. **既存テスト・ビルドの緑維持（M4b-T02b への安全な引き継ぎ）**:
   - 型・イベント・拒否理由の追加に伴い、既存の switch 網羅（`src/web/messages.ts`・`src/core/victory.ts`・`tests/mbt/f4-state-projection.ts` 等）や長さチェック（`tests/unit/core-t02a-types-ruleset.test.ts`、`tests/unit/messages.test.ts`、`docs/glossary.md` 等）で型エラー・失敗が出ないよう最小限の整合を行うこと。
   - **重要**: M4b のルール切替フラグ（`techEnabled`・`defenseRequiresCombatTech`・`rangedRequiresCombatTech`・`domesticFacilityBonus`・`researchFumbleRatePercent`・`vpPerTech`）を有効化する本体実装および M4a テストの `M4A_RULE_CONFIG` 切り替えは、後続の **`M4b-T02b`（Opus 5.5）** で行う。そのため `T02a` では：
     - `M4A_RULE_CONFIG` を新設・export し（M4a 値かつ上記 M4b フラグは `false` / `0`）、
     - `DEFAULT_RULE_CONFIG` は M4b の数値定数（コスト `6/6/6/10`・遅延 `2`・追加研究 `4/4/2`・長距離威力 `2/2`・前提 `2` 等）を追加しつつ、`techEnabled`・`defenseRequiresCombatTech`・`rangedRequiresCombatTech`・`domesticFacilityBonus`・`researchFumbleRatePercent`・`vpPerTech` だけは **`T02a` 暫定で `false` / `0` にしておく**こと（これにより `T02a` 単体でも既存 M4a/F4 テストがすべてパスする。`T02b` でこれらを `true` / 既定値へ切り替える）。
4. TDD（失敗テスト先行 → 最小実装 → リファクタ）に従い、日本語コミット（バッククォート禁止・追加テスト列挙）でコミットすること。

---

## 1. 実装対象

### 1.1 `src/core/types.ts`

1. 技術型・定数の追加:
   - `export const TECH_IDS = ["Combat", "Navigation", "Domestic", "Medieval"] as const`
   - `export type TechId = (typeof TECH_IDS)[number]`
   - `export const SPREADABLE_TECHS = ["Combat", "Navigation", "Domestic"] as const satisfies readonly TechId[]`
2. `VictoryReason` に `"ScienceVictory"` を追加。
3. `VpBreakdown` に `readonly techs: number` を追加（既存箇所の `VpBreakdown` リテラル・`victory.ts` の初期算出では `techs: 0` を返し、既存テストが通るように整合）。
4. `UnitCommand` に以下 3 種を追加:
   - `{ readonly kind: "RangedAttack"; readonly unitId: UnitId; readonly targetTile: TileId }`
   - `{ readonly kind: "UnlockTech"; readonly tech: TechId }`
   - `{ readonly kind: "AdditionalResearch" }`
5. `COMMAND_REJECTION_REASONS` に以下 8 種を追加（重複なし・計 28 種）:
   - `"TechDisabled"`
   - `"TechAlreadyUnlocked"`
   - `"TechPrerequisiteNotMet"`
   - `"InsufficientScience"`
   - `"DefenseTechRequired"`
   - `"RangedTechRequired"`
   - `"MovedBeforeRangedAttack"`
   - `"NotInRangedRange"`

### 1.2 `src/core/ruleset.ts`

1. `RuleConfig` に以下 17 キーを追加:
   - `readonly techEnabled: boolean`
   - `readonly defenseRequiresCombatTech: boolean`
   - `readonly rangedRequiresCombatTech: boolean`
   - `readonly combatTechCost: number`
   - `readonly navigationTechCost: number`
   - `readonly domesticTechCost: number`
   - `readonly medievalTechCost: number`
   - `readonly medievalRequiredTechs: number`
   - `readonly techSpreadDelayTurns: number`
   - `readonly domesticFacilityBonus: number`
   - `readonly additionalResearchCost: number`
   - `readonly additionalResearchSuccessScience: number`
   - `readonly additionalResearchFumbleScience: number`
   - `readonly researchFumbleRatePercent: number`
   - `readonly rangedAttackPower: number`
   - `readonly rangedCounterPower: number`
   - `readonly vpPerTech: number`
2. ヘルパー関数:
   - `export function getTechCost(config: RuleConfig, tech: TechId): number`
3. `M4A_RULE_CONFIG` と `M3_RULE_CONFIG` と `DEFAULT_RULE_CONFIG`:
   - `M4A_RULE_CONFIG`: `techEnabled: false`, `defenseRequiresCombatTech: false`, `rangedRequiresCombatTech: false`, `domesticFacilityBonus: 0`, `researchFumbleRatePercent: 0`, `vpPerTech: 0`（コスト等の定数は `6/6/6/10`, `2`, `4/4/2`, `2/2` を持ち M4a の全既存値と一致）。
   - `M3_RULE_CONFIG`: `...M4A_RULE_CONFIG` を基準に既存の M3 無効値を上書き（M3 値は一切変えない）。
   - `DEFAULT_RULE_CONFIG`: `T02a` 時点では `M4A_RULE_CONFIG` と同じ M4b フラグ `false / 0`（`T02b` で有効化する前提の TODO コメントを 1 行添えておく）。
4. `createRuleConfig` のバリデーション追加:
   - コスト・科学・遅延・ボーナス・配点は非負整数、`medievalRequiredTechs` は `0..3` の整数、`rangedAttackPower` / `rangedCounterPower` は 1 以上整数、`researchFumbleRatePercent` は `0..100` の整数。違反時は `RangeError`。

### 1.3 `src/core/events.ts`

1. 新規イベント 4 種を追加し `GameEvent` および `GAME_EVENT_KINDS`（計 20 種）へ登録:
   - `RangedCombatResolvedEvent`: `attackerId`, `defenderId`, `fromTile`, `targetTile`, `attackerDamageDealt`, `defenderCounterDamage`, `attackerDied`, `defenderDied`, `hillBonus`, `forestReduction`, `defenseReduction`, `attackerForestReduction`, `attackerDefenseReduction`
   - `TechUnlockedEvent`: `player`, `tech: TechId`, `cost`, `newScience`, `capitalDefenseGranted: boolean`
   - `TechSpreadEvent`: `player`, `tech: TechId`, `firstUnlockedTurn`, `capitalDefenseGranted: boolean`
   - `AdditionalResearchCompletedEvent`: `player`, `cost`, `scienceGained`, `isFumble: boolean`, `newTreasury`, `newScience`

### 1.4 `src/core/map-graph.ts`

1. `MapGraph` に以下を追加（既存 `neighbors` / `isAdjacent` / `isPassable` は維持）:
   - `isDistanceTwo(a: TileId, b: TileId): boolean`: `hasTile(a) && hasTile(b) && a !== b && !isAdjacent(a, b)` かつ `neighbors(a).some((mid) => isAdjacent(mid, b))`（山・海を含む全タイル辺を辿った最短距離ちょうど 2、すなわち山越し射撃と一致）。
   - `tilesAtDistanceTwo(id: TileId): readonly TileId[]`: 昇順で距離ちょうど 2 の全タイル ID を返す（`hasTile(id)` が false なら空配列）。
   - `isPassableFor(id: TileId, config: RuleConfig, canEnterSea: boolean): boolean`: `Land` は常に true、`Sea` は `config.seaPassable || canEnterSea` のとき true、`Mountain` や存在しないタイルは false。

### 1.5 型・文言・既存テストの最小整合（`npm test` 緑維持のため）

- `src/core/victory.ts` / `tests/mbt/f4-state-projection.ts` / 既存ユニットテスト: `VpBreakdown` の `techs: 0` を最小追加（計算ロジック本体は `T02b` で実装）。
- `src/web/messages.ts` & `docs/glossary.md` & `tests/unit/core-t02a-types-ruleset.test.ts` & `tests/unit/messages.test.ts`: 新 `VictoryReason` / 新 `COMMAND_REJECTION_REASONS` / 新 `GAME_EVENT_KINDS` に対する日本語表記・用語一覧・件数アサートを最小整合し（`M4b-T04` で UI と表現を仕上げる）、`tsc --noEmit` と `npm test` がすべてパスするようにすること。

---

## 2. 追加テスト・検証・レポート提出

1. 新規単体テスト `tests/unit/core-m4b-types-map-ruleset.test.ts` を TDD で作成（`TECH_IDS` / `SPREADABLE_TECHS`、`COMMAND_REJECTION_REASONS` 28 種、新 `UnitCommand` / `GameEvent` 20 種、`M4A_RULE_CONFIG` / `M3_RULE_CONFIG` / `getTechCost` / `createRuleConfig` バリデーション、`MapGraph.isDistanceTwo` & `tilesAtDistanceTwo` の距離1・2・3・山越し・対称性・`isPassableFor` 海進入判定）。
2. `npm run typecheck && npm test && npm run build` すべて exit 0。
3. `formal/` 配下 16 本が未変更かつ `tests/regressions/itf/` が `.gitkeep` のみ。
4. `docs/handoffs/tasks/M4b-T02a-report.md` を作成し、日本語コミット（バッククォートなし・追加テスト列挙）でコミットすること。
