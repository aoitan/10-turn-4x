# M14-A0 Phase 0 仕様・実装計画 独立監査ブリーフ

- **監査対象**: M14+ 次期設計仕様書群および実装ロードマップ
  - `docs/spec/archipelago-flavor-and-islands.md`
  - `docs/spec/extension-architecture-and-effects.md`
  - `docs/spec/ux-redesign-and-wireframes.md`
  - `docs/spec/asset-production-spec.md`
  - `docs/m14-extension-roadmap.md`
  - `docs/decisions/decision-log.md`（§24 `M14-D01`〜`M14-D06`）
  - `docs/decisions/open-questions.md`（§6 `M14-Q01`〜`M14-Q06`）
- **照合対象の現行コード・テスト資産**:
  - `src/core/{types,ruleset,economy,ruins,civilizations,resolver,validation,observation,engine,ai}.ts`
  - `tests/unit/{core-purity,web-boundary,core-m9-civ-config,core-m9-resource-variants,core-m5a-fog,core-m5c-ruins-choice}.test.ts`
  - `formal/f0_*`〜`f8_*`
- **監査担当**: GPT-6.2 Sol (`-m gpt-6.2-sol`)
- **重要制約**: 読み取り専用で実施し、コードを直接編集しないこと。

## 監査観点（6項目）

1. **仕様間の矛盾有無**:
   - 5本の仕様書間で用語・パラメータ上限・適用タイミング・霧秘匿仕様・受け入れ条件に食い違いがないか。
2. **18効果プリミティブの過不足（3島要件の表現可能性）**:
   - 島1（M10無劣化再現）、島2（重装低機動・`roadThreshold: 1`・施設費・工業三択）、島3（森再生 `TerrainRegenerate("Forest", 1)`・初領有回復 `CaptureHeal(1)`・森 `RoadThresholdOverride(1)`・資源3種・毒胞子氏族の `IgnoreTerrainDefense(1)` or `CombatAtkMod`・変異紋章5種＋超過代替ボーナス）がすべて18語彙と4レイヤー解決・Mod上限2以内で矛盾なく表現できるか。
   - 例：島3の `YieldMod` を首都向け紋章（結晶胞子株）に使う場合や、`CombatDefMod(scope: "connectedEmpire")` を甲殻菌床に使う場合、`stackKey` 規則や `BreakdownEntry` に曖昧さがないか。
3. **既存アーキテクチャ・境界テストとの整合性**:
   - `core-purity.test.ts`（`ai.ts` の import 禁止、純粋性走査）および `web-boundary.test.ts`（`src/web/` ファイル一覧・`core/` import 規約・既存要素ID検査）と新設計がどう衝突し、どのテストを移行・維持すべきか。
   - `M3`〜`M10` 既存プリセットおよび `F0`〜`F8` 凍結モデル（20本）への影響がゼロに保てるか。
4. **実装タスクの依存関係と受け入れ条件の妥当性**:
   - `WP-0`〜`WP-8` の依存関係に循環や漏れがないか。受け入れ条件（§4）に検証不能または抜け道のある項目がないか。
5. **形式検証（`F9`）への影響と保証境界**:
   - `F0`〜`F8` を変更せず `F9` で効果合成・`stackKey`・紋章上限・霧秘匿を検証する方針が妥当か。
6. **3種類の島による拡張基盤の検証カバレッジ**:
   - 島1（表現差し替え＋互換）・島2（盤面・数値・三択差し替え）・島3（定義済み効果組み合わせ＋永続紋章）で拡張タッチポイントが十分に検証できるか。

## 出力形式
`Verdict: APPROVE` または `APPROVE_WITH_MINOR` または `CHANGES_REQUIRED` とし、所見を `Blocker` / `Major` / `Minor` に分類して具体的なファイルパス・行番号・改善案を報告すること。
