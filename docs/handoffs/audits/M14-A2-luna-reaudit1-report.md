## 再監査結果

**指摘事項は解消されており、局所差分に新たな欠陥は見つかりませんでした。**

### AI の拡張効果判定

[ai.ts](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/ai.ts:499) は M10 設定から基準タイル種表を作り、[同:538](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/ai.ts:538) 以降で設定値、タイル種の欠落・余剰、通行可否、初到達/安定産出、効果を照合しています。効果比較は `stackKey` だけを無視し、scope（省略時は `tile`）とその他の定義値を比較するため、`ConnectedCostDiscount` / `AutoHealMod` の数値、対象、scope の変更や Forest / Hill / Defense の効果変更を拡張として拾います。config と tileSpecs の同時変更も、設定値が M10 基準から変われば拡張判定になります。

追加テストは数値変更、Forest / Hill / Defense の欠落、Forest の設定値と効果値の同時変更、産出変更、stackKey のみの変更を扱っています（[core-m14-ai-effects.test.ts](/Users/aoitan/workspace/100apps/10-turn-4x/tests/unit/core-m14-ai-effects.test.ts:736)）。既存テストでは classic_mediterranean / astral_sanctuary が `false`、ferro_cogs / spore_veins が `true` で、M10 互換経路の候補一致も確認対象です（[同:643](/Users/aoitan/workspace/100apps/10-turn-4x/tests/unit/core-m14-ai-effects.test.ts:643)、[同:654](/Users/aoitan/workspace/100apps/10-turn-4x/tests/unit/core-m14-ai-effects.test.ts:654)）。`ai.ts` に資源バリアントIDリテラルや禁止 import を加えていないことも、core-purity の静的基準に照らして確認しました（[core-purity.test.ts](/Users/aoitan/workspace/100apps/10-turn-4x/tests/unit/core-purity.test.ts:141)、[同:182](/Users/aoitan/workspace/100apps/10-turn-4x/tests/unit/core-purity.test.ts:182)）。

### Draw 整合性と seed 検査

[outcomeOf](/Users/aoitan/workspace/100apps/10-turn-4x/scripts/balance-research/lib/m14-balance-stats.ts:67) は勝者と理由がともに Draw の場合だけ Draw に分類します。Draw 勝者と非Draw理由、A/B勝者とDraw理由は分類外となり、セル1の5分類合算・分類チェックで落ちます。追加テストは有効な Draw と3通りの不整合を検査しています（[m14-balance-stats.test.ts](/Users/aoitan/workspace/100apps/10-turn-4x/tests/unit/m14-balance-stats.test.ts:149)、[同:162](/Users/aoitan/workspace/100apps/10-turn-4x/tests/unit/m14-balance-stats.test.ts:162)）。

[checksFor](/Users/aoitan/workspace/100apps/10-turn-4x/scripts/balance-research/lib/m14-balance-stats.ts:151) は paired セルで seed の重複がなく、A/B席の seed 集合が一致することを検査します。非対セルでは実局 seed 数を検査します。追加テストは paired / 非paired の正常系、席内重複、席間の集合不一致をカバーしています（[m14-balance-stats.test.ts](/Users/aoitan/workspace/100apps/10-turn-4x/tests/unit/m14-balance-stats.test.ts:184)）。

Vitest と `:5174` は使用していません。これはコードとテスト内容の静的再監査であり、今回の実行によるテスト合格確認はしていません。

Verdict: APPROVE