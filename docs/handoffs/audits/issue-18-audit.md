**判定 `CHANGES_REQUIRED`**  
対象は `autonomous/issues-2026-12-27` の `46b2c3b` からの作業ツリー差分です。コードは変更していません。

**Blocker 0件**

**Major 1件**

- **旧版の定義で再生しても、M17の報酬連動が有効になります。** 旧4島の定義を復元し、当時の版番号と一致することを確認しました。旧定義には `objectivesByRuinsReward` がないため、再生時に `createRuleConfig` が現行既定値の `true` を補います。シード `20440000` の星冠の白亜神域では、同じ手順・乱数状態で、T3のAの候補が旧規則の「撃破・奪取」から「到達・奪取」に変わりました。古典地中海と胞子回廊でも差を確認しました。旧版の再生時は欠落したフラグを `false` として扱う必要があります。[engine.ts](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/engine.ts:583) · [ruleset.ts](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/ruleset.ts:613) · [リプレイ仕様](/Users/aoitan/workspace/100apps/10-turn-4x/docs/spec/extension-architecture-and-effects.md:145)

**Minor 2件**

- §12の「決着すると、すべてを公開します」は、直前の報酬履歴の秘匿規則と矛盾します。決着後も秘匿する履歴と、決着手で公開される `RuinsExplored` の報酬IDを明記してください。[current-rules.md](/Users/aoitan/workspace/100apps/10-turn-4x/docs/spec/current-rules.md:397)
- 抽選関数のコメントは「どの場合も乱数はちょうど count 回」としていますが、プール枚数が候補数以下なら消費は0回です。現行の4枚から2枚を引く設定では2回です。[objectives.ts](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/objectives.ts:377)

**確認済み事項**

- 型検査と対象3ファイルの23テストが通過。M3〜M16の全プリセットは `false`、M17と既定値は `true` です。未探索・連動無効時は旧抽選をそのまま呼び、候補と乱数状態が一致しました。
- 対応表の報酬IDは全件実在し、戦支度の付与時は戦闘系が連動します。`chosenRuinsRewards` は進行中・決着後ともに、Godを含む全視点の `PlayerObservation` に含まれません。
- 霧あり・観測のみで従来案と案Aの計800局を再実行し、報告書の集計値と一致しました。案Bの実装は `src/`・スクリプトに残っていません。数値表・4島の版番号・M17-D04の採択内容は実装と一致し、`formal/` に差分はありません。

**未確認事項**

案Bの実測値はコード削除済みのため再実行できませんでした。ビルド・全テスト・形式検証・MBTは今回の監査では未実施です。