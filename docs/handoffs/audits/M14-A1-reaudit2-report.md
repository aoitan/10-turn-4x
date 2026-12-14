## M14-A1 第2回再監査 · `m14` / `8c97c26`

**Blocker 0 / Major 3 / Minor 0**

| 項目 | 判定 | 確認結果 |
|---|---|---|
| M14-A1-M1 | 一部解消 | 森2段階と平地＋紋章1段階で、`projectEventsForPlayer`、`visibleRecentEvents`、`visibleLog` の全体が一致。複数手のAIターンでも一致し、公開 `seq` は0始まりで連続し、ログには相手向け文言が残らない。バッチの戻り値とF6の検査に残件あり。 |
| M14-A1-M3 | 解消 | グラフ全体の連結性、首都Aから両首都・全初期部隊・全初期領有地への移動到達性、首都ごとの到達可能な陸マス数を個別に検証。孤立タイル15の拒否、`seaPassable: true` の海路盤面の初期化、山で分断された必要陸数未満の盤面の拒否を直接確認。 |
| M14-A1-M4 | 一部解消 | 既探索の通行不能 `chitin` を使った再現では seed 1〜30 の全世界が整合し、生存部隊はすべて進入可能。未探索では公開スロットから `chitin` が抽選され、真の隠れたスロットだけを変えたペアの生成結果も同一。目撃済みの敵がいる未探索マスに残件あり。 |

### 残存指摘

1. **Major · M14-A1-M1 — バッチの長さと `null` の位置から回復段階数が分かる。** Bの操作前後の観測が同一でも、`projectEventBatchForViewer` の戻り値は森側で `[null, null, 0, 1, 2]`、平地側で `[null, 0, 1, 2]` になりました。数値は可視イベントの `seq` です。追加テストは `null` を除いてから比較しています。元の添字との対応を内部に閉じ、閲覧者向けバッチは可視イベント列だけを返してください。 [observation.ts:561](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/observation.ts:561) · [core-m14-fog-preview.test.ts:276](/Users/aoitan/workspace/100apps/10-turn-4x/tests/unit/core-m14-fog-preview.test.ts:276)
2. **Major · M14-A1-M1 — F6が回復段階の漏洩と可視回復の欠落を検出できない。** 森側のイベントで、段階名を消した中間回復の追加、合計 `+3` から最終段階の `+1` への差し替え、集約回復の削除をそれぞれ試しました。いずれも `seq` を振り直すと `f6EventLeaks` は `[]` を返しました。部隊ごとに最終HPと合計回復量から期待する1件を組み立て、可視列全体の件数・内容・順序を照合してください。 [f6-replay-runner.ts:366](/Users/aoitan/workspace/100apps/10-turn-4x/tests/mbt/f6-replay-runner.ts:366) · [f6-replay-runner.ts:421](/Users/aoitan/workspace/100apps/10-turn-4x/tests/mbt/f6-replay-runner.ts:421) · [f6-replay-runner.ts:464](/Users/aoitan/workspace/100apps/10-turn-4x/tests/mbt/f6-replay-runner.ts:464)
3. **Major · M14-A1-M4 — 目撃済みの敵に通行不能な `Plain` を割り当てる。** `Plain` と `Forest` を通行不能にし、全陸マスを通行可能な `Hill` にした有効な盤面で、Aから部隊だけ見える未探索タイル7にB1を初期配置しました。既定の再試行込みでも seed `6, 17, 27` でB1のマスが通行不能となり、`consistent: false` を返しました。整合検査は正しく拒否しています。敵が見えている陸マスでは、公開ルール上通行可能な特徴とスロットの組から抽選してください。 [determinize.ts:415](/Users/aoitan/workspace/100apps/10-turn-4x/src/sim/determinize.ts:415) · [determinize.ts:1013](/Users/aoitan/workspace/100apps/10-turn-4x/src/sim/determinize.ts:1013)

**回帰確認。** 読み取り専用で `tsc --noEmit`、`git diff --check`、F6既存トレース100/100、F6変異28/28の検出、F7固定Witness 5/5、凍結モデル24本のハッシュ一致を確認しました。第2回修正差分および作業ツリーの追跡済み `.qnt` に変更はありません。ビルド、Vitest 3,454件、F9型検査・形式テスト12件・fresh MBT 37/37（176トレース）・変異18/18（基準11/11、不一致0）はオーケストレーターの実行結果です。

Verdict: CHANGES_REQUIRED