# タスク仕様書: M14-WP3 — COM AI & M13 SIM の効果自己記述対応（非チート厳守）

- **タスクID**: `M14-WP3`
- **目的**: `src/core/ai.ts` および `src/sim/{objectives,determinize,ismcts,policies,cli}.ts` から資源・遺跡文字列のハードコードを完全撤廃し、`PublicRulesetView` と定義済み効果メタデータに基づく汎用評価へ統一する。
- **参照正式仕様**:
  - `docs/spec/extension-architecture-and-effects.md`（§§1.3, 4.4, 4.4.1）
  - `docs/m14-extension-roadmap.md`（§2 WP-3, §4.2）
- **依存タスク**: `M14-WP1`（`WP-4` と連動検証）
- **実装担当モデル**: Claude Opus 5.5 (`--model opus`)
- **絶対禁止事項**:
  - `src/core/ai.ts` は `EngineState`・`MapGraph`・`validation`・`resolver`・`map-graph`・`engine`・`ai-runner`・`ruins`・`rng` を絶対に import / 参照しないこと。
  - 未探索タイルの資源・特徴・効果・相手紋章を AI / determinize / ISMCTS へ絶対に漏洩しないこと。

## 実装内容

1. **`src/core/ai.ts` ＆ `src/core/ai-runner.ts`**:
   - `buildAiDecisionContext` が `PublicRulesetView`（`projectPublicRuleset(ruleset)`）のみを渡し、`resourceVariants` や `rngSeed` を一切渡さないことを確認・固定する。
   - `ai.ts` のタイル評価・戦闘予測・建設/徴兵/技術/遺跡三択評価（`scoreRuinsRewardOption`）を完全効果メタベース化：
     - `YieldMod` / `FirstArrivalYieldMod` の通貨・産出量・残りターン価値
     - `ConnectedCostDiscount` の徴兵/施設割引価値
     - `CombatAtkMod` / `CombatDefMod` / `IgnoreTerrainDefense` / `AutoHealMod` / `TerrainRegenerate` / `CaptureHeal` / `RoadThresholdOverride` の戦術価値
     - `GrantFactionEmblem` の残りターン価値、および `ownEmblems.length >= 3` または重複 `emblemId` 時の `emblemOverflowFallback` 期待値評価
     - ダメージ見積りに `predictObservedMeleeCombat` / `predictObservedRangedCombat`（または観測効果ヘルパ）を使用し、未探索効果を参照しない。
2. **`src/sim/{objectives,determinize,ismcts,policies,cli,types}.ts`**:
   - `CoreIslandManifest` / `islandId` を引数に取れるよう拡張（既存 `--board` / `M10` 実験オプションとの後方互換は 100% 維持）。
   - `determinize.ts`：霧下粒子サンプリングで未探索タイルの資源スロットや相手紋章（非公開分）をサンプリング/整合させ、真の非公開状態を覗き見しない。
   - `objectives.ts` / `ismcts.ts`：資源文字列分岐（もし残っていれば）を撤去し、効果メタ評価へ統一。`policies.ts` で島1〜3の対局・リプレイが動作し、`ReplayRecord` の完全一致を確認。

## テスト要件 (`tests/unit/core-m14-ai-effects.test.ts`)
1. 3島（`astral_sanctuary`, `ferro_cogs`, `spore_veins`）すべてで `simulateAiMatch`（heuristic / noisy / ismcts）がエラー・進行不能なしで終局まで対局できること。
2. 公開観測と `PublicRulesetView` が同一で、霧内の隠れた甲殻菌床・敵紋章・`resourceVariants`・`rngSeed` だけが異なる 2 状態ペアで `decideAiCommand`・`rankAiCandidates`・`ismcts` 候補スコアが完全一致すること（非干渉テスト）。
3. 既存 `sim-m7a.test.ts`・`sim-ismcts.test.ts`・`core-m5b-ai*.test.ts`・`core-purity.test.ts` が 100% 通過すること。
