## 判定

**`CHANGES_REQUIRED`**。旧式残置の判定は再現できました。残置対策テストには、汎用経路の攻撃修飾が欠落しても通過するケースがあります。

## Blocker（0件）

なし。

## Major（1件）

- **汎用経路の射撃で `IgnoreTerrainDefense` が欠落しても検出できません。** 森裂きのシナリオは近接だけです。射撃予測から能力を除く変更をメモリ上で試したところ、両島の全シナリオが通過しました。また、森裂き装備時は `buildView` が汎用経路を選ぶため、テスト上の `legacy` と `generic` はどちらも汎用経路を通ります。森裂きの射撃ケースを追加し、能力装備時の経路切り替えを明示的に検証してください。 [テスト](/Users/aoitan/workspace/100apps/10-turn-4x/tests/unit/core-ai-scoring-parity.test.ts:58) [経路選択](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/ai.ts:789)

## Minor（3件）

- **直接対決の95%信頼区間が席交換の対応を無視しています。** 200局を独立として計算した報告値は `[42.6, 56.4]` です。同一シードの2局を平均し、100組で同じ正規近似を使うと `[43.5, 55.5]` でした。点推定49.5%と採択判定は一致します。 [集計処理](/Users/aoitan/workspace/100apps/10-turn-4x/scripts/balance-research/issue27-ai-scoring-ab.ts:190) [報告](/Users/aoitan/workspace/100apps/10-turn-4x/docs/reports/issue-27-ai-scoring-report.md:70)
- **先手有利という因果の断定は計測範囲を超えています。** noisy ミラーでは両経路ともA席優勢ですが、heuristic ミラーではA席が37.5%・40.0%です。報告と決定ログでは、観測した偏りを noisy ミラーに限定してください。 [報告](/Users/aoitan/workspace/100apps/10-turn-4x/docs/reports/issue-27-ai-scoring-report.md:81) [決定ログ](/Users/aoitan/workspace/100apps/10-turn-4x/docs/decisions/decision-log.md)
- **経路の確認が判定関数の戻り値に限られています。** 汎用の射撃候補生成を旧式に切り替えても全シナリオが通過しました。`CombatDefMod` も森・防衛施設だけで、接続領由来の防御修飾を除いても通過します。実際の候補生成経路と、地形・施設以外の防御修飾を検証する余地があります。 [テスト](/Users/aoitan/workspace/100apps/10-turn-4x/tests/unit/core-ai-scoring-parity.test.ts:181) [接続領の防御効果](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/islands/spore-veins.ts:78)

## 確認済み事項

- 対象ブランチと基点 `22a9a60` を確認しました。`src/core/ai.ts`、`formal/` に差分はなく、実験用の切り替えは観測コンテキスト内に限定されています。
- 両島とも霧あり。AI は `stepAiPlayer` が作る観測を受け取り、探針文明は装備されず、エンジンの効果解決・勝敗処理にも渡りません。各島100シードで既定と旧式の棋譜、自前ループと `playSimMatch` の棋譜がそれぞれ100/100一致しました。 [実験ループ](/Users/aoitan/workspace/100apps/10-turn-4x/scripts/balance-research/issue27-ai-scoring-ab.ts:110)
- 本計測を再実行し、所要時間を除く全集計値と判定が一致しました。報告に基点・情報前提・全シード範囲・各島の局数があり、決定ログは詳細を報告へ参照しています。汎用ミラー59.5%が採択帯45〜55%を外れ、旧式残置となります。 [結果](/Users/aoitan/workspace/100apps/10-turn-4x/scripts/balance-research/results/issue27-ai-scoring-ab.md)
- 型チェック成功。追加テストと既存AI効果テストは計79件通過しました。メモリ上で旧式の近接戦支度を外すと報告どおり4件が失敗し、丘・森・防衛施設・鉄の欠落も検出できました。コード変更はありません。

## 未確認事項

読み取り専用のため、成果物を書き出すビルドと全テストは実行していません。修飾の欠落確認は上記の変更に限定しました。