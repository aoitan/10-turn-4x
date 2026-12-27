**判定 `CHANGES_REQUIRED`**  
対象は `autonomous/issues-2026-12-27` の `d449b0c` 以降の作業ツリー差分です。コードは変更していません。

### Blocker 0件

霧で隠れた情報を探索に渡す経路や、全情報 MCTS の Web への混入は確認されませんでした。

### Major 2件

1. **偵察能力のある AI が手番途中で ISMCTS に切り替わると、探索が成立しません。** Heuristic の移動を `aiScoutFirstStep` に記録せず、切替後に `null` を確定した履歴として渡しています。星冠で B が `pioneer_march` を装備し、B1 の初回移動直後に切り替えると、既定の40反復で候補を9回棄却し、探索0回で優先度による選択に移りました。B1 の履歴を渡すと同じ局面で40回探索できました。[controller.ts](/Users/aoitan/workspace/100apps/10-turn-4x/src/web/controller.ts:1257) · [ismcts-ai.ts](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/ismcts-ai.ts:65) · [determinize.ts](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/ismcts/determinize.ts:700)
2. **能力0個の共有コードで、相手の固定文明が残ります。** 星冠で B に `astral_military` を選び、`10X1-A-N-0-J` を読み込んで出陣すると、対局でも `astral_military` が残りました。同じコードでも読み込み前の設定によって相手の能力が変わります。共有ビルドの適用時に、装備0個でも相手を無印へ戻す必要があります。[controller.ts](/Users/aoitan/workspace/100apps/10-turn-4x/src/web/controller.ts:855)

### Minor 3件

1. **ASCII 外の文字を受理します。** 大文字化の後に文字種を検査するため、末尾がドットなしの `ı` の `10X1-A-K-PG-ı` が有効になりました。[build-code.ts](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/build-code.ts:109)
2. **エンコード時に未知の能力を黙って落とします。** `constructor`、`__proto__`、`toString` は継承プロパティを参照するため、いずれも能力0個のコードに変換されました。[build-code.ts](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/build-code.ts:94)
3. **セットアップの表示と出陣時の設定が食い違います。** 読み込み後に別の島を選んでも元の島のビルド表示と能力が残ります。また、能力付きビルドの読み込み後に相手の固定文明を選べますが、出陣時に無印へ戻ります。[main.ts](/Users/aoitan/workspace/100apps/10-turn-4x/src/web/main.ts:1553) · [main.ts](/Users/aoitan/workspace/100apps/10-turn-4x/src/web/main.ts:1672)

### 確認済み事項

- 型検査と対象5ファイルの **291テスト** が通過しました。全520ビルドの往復一致、位置重み mod 31 のチェックサム、旧版・未知版・不正順・重複・4個以上の拒否を確認しました。
- 探索入力は観測の射影と自軍の履歴です。元シードは探索乱数の生成に使われます。移設した3モジュールは import パスを除き基点と一致し、`src/sim/` の再エクスポートも確認しました。
- Vite のメモリ内ビルドは既存 `dist` と同じ JS ファイル名になりました。収録56モジュールに `src/sim/` と全情報 MCTS は含まれません。Web の外部通信・ML 禁止は維持され、共有コードとエラーは `textContent` で表示されます。
- 40反復は両島の採択基準を満たします。逐次計測の平均は113.6〜117.6ms、p95は152.7〜158.8ms、対 Heuristic スコアは星冠67.5%、胞子47.5%でした。`formal/` 全体に差分はありません。

### 未確認事項

ブラウザでの実操作、スマホ実機、ベンチマークの再計測、全テストスイートの実行は未確認です。速度とスコアは保存済みの Node 計測結果と照合しました。