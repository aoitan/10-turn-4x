## Findings

1. **[medium] 標準効果の数値変更や基準 TileSpec の欠落を拡張扱いできません**  
   [ai.ts](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/ai.ts:503) は、資源スロットの標準効果を種類だけで判定するため、`ConnectedCostDiscount` の割引額や `AutoHealMod` の値を変更しても `false` になります。また、Forest/Hill/Defense は存在する spec だけを走査するため、いずれかの spec を削除した場合も検出されません。Forest/Hill/Defense の効果値は実行時 `config` と比較しているため、設定値と効果値を同時に変更した場合にも `false` になります。  
   テストは個別の値変更などを確認していますが、この種の境界は未確認です（[core-m14-ai-effects.test.ts](/Users/aoitan/workspace/100apps/10-turn-4x/tests/unit/core-m14-ai-effects.test.ts:734)）。互換対象を M10 の期待値・必須 spec と照合し、そこから外れた定義を拡張扱いにする必要があります。

2. **[medium] 集計結果の seed 重複がセルの合否に反映されません**  
   [m14-balance-stats.ts](/Users/aoitan/workspace/100apps/10-turn-4x/scripts/balance-research/lib/m14-balance-stats.ts:116) はユニーク seed 数を記録しますが、[checksFor](/Users/aoitan/workspace/100apps/10-turn-4x/scripts/balance-research/lib/m14-balance-stats.ts:132) は検査しません。重複した局で `N`・席数・スコア条件を満たすと、seed の重複があっても通過し得ます。派生 seed の衝突検査と範囲重複検査はありますが（同ファイル:207–232）、実際のセル記録の重複検査とは別です。  
   テストも範囲・派生 seed の衝突は扱いますが、ゲーム記録に重複 seed があるとセル検査が FAIL になることは確認していません（[m14-balance-stats.test.ts](/Users/aoitan/workspace/100apps/10-turn-4x/tests/unit/m14-balance-stats.test.ts:221)）。

## 確認できた点

- `opponentEmblems` は非公開時に観測側で `null` となり、判定も null-safe なので、未公開紋章による false→true のリークは見当たりません（[observation.ts](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/observation.ts:420)、[ai.ts](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/ai.ts:516)）。
- `ctx.ruleset` が未指定の従来経路は引き続き `ruleset: null` です（[ai.ts](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/ai.ts:577)）。
- `swapSearchStreams` は `true` かつ独立ストリーム時だけマスクを交換し、省略・`false` と単一ストリームでは既存割当を保っています（[policies.ts](/Users/aoitan/workspace/100apps/10-turn-4x/src/sim/policies.ts:224)）。
- 空標本の統計は有限値を返し、forced 局の分離、5分類の明示合算、45–55% と 35–65% の境界はコード上いずれも包含比較です（[m14-balance-stats.ts](/Users/aoitan/workspace/100apps/10-turn-4x/scripts/balance-research/lib/m14-balance-stats.ts:68)、同:149–174）。

Vitest と `:5174` は指定制約に従って使用していません。過去のリポジトリ検証状況は今回の合否根拠に使っていません。



Verdict: CHANGES_REQUIRED