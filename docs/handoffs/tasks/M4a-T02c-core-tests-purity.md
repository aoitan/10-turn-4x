# タスク指示書：M4a-T02c（M4a コア網羅・設定伝播・プロパティテスト・純粋性確認）

- **担当実装役**: Claude Code（**Sonnet 5.5**）
- **根拠**: [`docs/m4a-domestic-terrain-plan.md`](../../m4a-domestic-terrain-plan.md)、[`docs/decisions/decision-log.md`](../../decisions/decision-log.md) §8
- **報告先**: [`docs/handoffs/tasks/M4a-T02-report.md`](M4a-T02-report.md)（`M4a-T02a`〜`M4a-T02c` の統合完了報告として作成）

---

## 0. 厳守事項（TDD・変更境界）

1. **`src/` 配下と `formal/` 配下は原則触らない**（もしテストの過程で `src/core/` の明確なバグが見つかった場合は、`M4a-T02-report.md` に根拠を明記して最小限修正または報告すること）。
2. **`tests/unit/core-purity.test.ts` を含む既存テストがすべて通ること**。
3. **コミット規約**: 日本語コミットメッセージ、バッククォート禁止、追加テスト列挙。

---

## 1. 実装対象

### 1) `tests/unit/core-m4a-rules.test.ts`（7×7 ヘクス実戦シナリオ・境界テスト）

- `grid7x7_hex` を使った M4a 一連のシナリオ：
  - 森・丘の地形バフ（`stationedAtTurnStart` 一致時のみ丘 `+1`、移動後無効、森 `-1` と防衛 `-1` の合算下限 `1`、反撃不変）
  - 施設3種の重ね置き建設（`D-08` 歩く前制限・占領時の防衛破壊と経済/科学の存続・手番中資金の即時利用・先着非施設 `C-03`）
  - 徴兵（`D-09` 首都優先＋隣接接続昇順、`A2`→`A3` の複数体追加、通行回数不変、`newlyRecruited` の次T解除、徴兵部隊による敵補給遮断、満杯不発時のコスト不消費と小ボーナス）
  - 行動枠拡張（`D-05` 初期3枠・閾値 `[12, 24]` で4枠/5枠、手番中増減での不変、次手番開始時の更新）
  - 遺跡の1回限り探索（他勢力再占領でも再発動しない）、資源マスの資金・科学、接続首都の科学基礎、10T 拡張 VP のタイブレーク（合計VP → 接続領土 → 所持資金 → 引分）
  - 決定論シード RNG（同一操作列・同一シードで完全再現、異なるシードや `critRatePercent: 0` の挙動）

### 2) `tests/unit/core-m4a-ruleset-propagation.test.ts`（M4a `RuleConfig` 全キーの伝播検証）

- M4a で追加された全キー（`treasurySlotThresholds`, `initialScience`, `capitalScienceIncome`, `forestDefenseReduction`, `hillAttackBonus`, `defenseFacilityReduction`, `critRatePercent`, `critBonusDamage`, `rngSeed`, `resource*`, `ruinsExplore*`, `*FacilityCost`, `economicFacility*`, `scienceFacility*`, `recruitCost`, `recruitMisfire*`, `vpPerFacility`, `vpPerScience`, `vpPerRuins`）を上書きし、それぞれ期待どおり挙動が変化することを個別に確かめること。

### 3) `tests/unit/core-m4a-property.test.ts`（`fast-check` プロパティテスト）

- ランダム操作列（移動・攻撃・建設・徴兵・手番終了）に対して以下が常に成り立つことを検証：
  - 動的ユニットを含む補給接続・不スタッキング（1マス1生存部隊）・手番内 `maxSlotsThisTurn` 不変・`treasury >= 0`・`science >= 0`
  - 海/山マスには施設・領有・道路（未解禁海）が混入しない、`ruinsExplored` は一度 `true` になったら `false` に戻らない
  - 鏡映対称盤面（`grid7x7_hex` 等）における全 M4a 状態の対称性（操作の鏡映で `treasury`・`science`・`exploredRuinsCount`・`maxSlotsThisTurn`・`facilities`・`ruinsExplored`・`rngState` が一致）

### 4) `tests/unit/core-purity.test.ts` 更新

- `rng.ts` が走査対象に含まれること（`rng.ts`, `supply.ts`, `economy.ts`, `victory.ts`, `resolver.ts`）を明示アサートし、`src/core/*.ts` 全体で `Math.random`・DOM・IO・時刻・`src/web` 依存がゼロであることを確認する。

---

## 2. 完了条件・検証コマンド

1. `npm run typecheck && npm test && npm run build`（すべて exit 0）
2. `tests/regressions/itf/` が `.gitkeep` のみ、`formal/*.qnt` 無変更
3. [`docs/handoffs/tasks/M4a-T02-report.md`](M4a-T02-report.md) を作成し、日本語（バッククォート禁止・追加テスト列挙）でコミットすること
