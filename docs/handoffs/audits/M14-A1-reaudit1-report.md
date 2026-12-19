## M14-A1 第1回再監査 · `m14` / `cf938d0`

**Blocker 0 / Major 3 / Minor 0。** 8件中5件を解消確認しました。公開イベントの霧漏洩、カスタム盤面の連結性判定、ISMCTSの仮想世界生成に未解消箇所があります。

### 残存指摘

1. **Major · M14-A1-M1** — 回復を部隊ごとに集約してID順に並べても、元の `seq` が残ります。未探索のタイル23で、森側は接続回復＋地形再生、平地側は接続回復のみとし、Bの操作前後の `PlayerObservation` がそれぞれ一致することを確認しました。両方とも公開回復は `+3 HP` の1件ですが、回復・手番終了・手番交代の `seq` は森側で `[2,3,4]`、平地側で `[1,2,3]` になりました。`visibleRecentEvents` でも再現し、内部の `ObservedGameEvent[]` には元イベントと件数が残ります。公開用の順序と識別子を可視イベントだけから作り、回復段階数が異なるペアでイベント列全体の一致を検査してください。 [observation.ts:541](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/observation.ts:541) · [observation.ts:561](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/observation.ts:561) · [controller.ts:629](/Users/aoitan/workspace/100apps/10-turn-4x/src/web/controller.ts:629) · [controller.ts:654](/Users/aoitan/workspace/100apps/10-turn-4x/src/web/controller.ts:654)
2. **Major · M14-A1-M3** — 首都と初期部隊だけが主成分にあれば、分断されたカスタムグラフが通ります。16マス盤でBの初期領有地15を孤立させた定義が検証を通過しました。一方、両首都を海路で結び、各首都側に経済勝利の必要陸マス数を確保した `seaPassable: true` の盤面は `RangeError` になりました。グラフ全体の連結性、移動規則に沿う首都間到達性、首都ごとの経済勝利に必要な陸の接続数を個別に検証してください。 [island-validator.ts:281](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/island-validator.ts:281) · [island-validator.ts:329](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/island-validator.ts:329) · [map-graph.ts:121](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/map-graph.ts:121)
3. **Major · M14-A1-M4** — 仮想世界の敵配置はタイル定義の通行可否を判定しません。`Explored` で部隊視認範囲外のタイル15を通行不能な資源 `chitin` とすると、seed `1` で `B2` をそこに置いた世界が `consistent: true` になりました。また、未探索マスの抽選から通行不能スロットを一律に外すため、そのスロットが存在する世界を探索できません。公開ルールと観測履歴から通行不能マスも抽選し、部隊の配置候補にはコアと同じ進入判定を適用してください。 [determinize.ts:120](/Users/aoitan/workspace/100apps/10-turn-4x/src/sim/determinize.ts:120) · [determinize.ts:424](/Users/aoitan/workspace/100apps/10-turn-4x/src/sim/determinize.ts:424) · [determinize.ts:560](/Users/aoitan/workspace/100apps/10-turn-4x/src/sim/determinize.ts:560)

### 解消マトリクス

| ID | 判定 | 確認結果 |
|---|---|---|
| M14-A1-M1 | 未解消 | 部隊別集約、ID順、`sourceKind` 除去を確認。F6の従来イベント同一性とF7の相手三択フィルタは維持。公開 `seq` に段階数の差が残る。 |
| M14-A1-M2 | 解消 | 検証・初期化・移動で同じL2上書きとL4下限を使用。`traffic: 0` は `RangeError`。本番4島の初期道路は `hasRoad` と通行量が一致。 |
| M14-A1-M3 | 未解消 | 首都分断・通行不能な初期配置は拒否。本番4島と旧5プリセットは初期化成功。孤立した領有地の見逃しと有効な海路の誤拒否が残る。 |
| M14-A1-M4 | 未解消 | コア移動・徴兵と、観測済みマスのAI・ISMCTS合法手では通行不能を反映。未探索の真の資源スロットを観測経路に渡さない。仮想世界の生成に不整合が残る。 |
| M14-A1-M5 | 解消 | `finishedSnapshot` と `invFrozenAfterFinish` が決着時のモデル状態を照合。FM11の検出証跡を確認し、TS-M7と決着後の `GameFinished` 拒否を直接再生。W9-10〜W9-15は追加スナップショット以外の内容が一致し、SHA-256も検証報告と一致。 |
| M14-A1-m1 | 解消 | 固定ハッシュ、`ae66c0d`、`cf938d0`、作業ツリーの凍結24本がすべて一致。 |
| M14-A1-m2 | 解消 | 可視・既探索の資源スロットを実値と照合。未探索・非資源への挿入拒否を維持。 |
| M14-A1-m3 | 解消 | 同じ領有・部隊配置で鉄橋の初期道路だけを変え、補給BFS、経済接続数7対4、経済勝利の成否を検査。 |

独立確認では `tsc --noEmit`、`git diff --check`、固定Witness 18本の直接再生が通過しました。オーケストレーターの報告では、ビルドと3,444テスト、F9の型検査と12テスト、形式スイート29/29（TLC残キュー全件0）、変異18/18（基準11/11）、fresh MBT 37/37（176トレース）が通過。先行seed `706238` では `terrain_regenerate` が0件で、別seedで再実行済みです。監査中はVitestを起動せず、5174番ポートへのアクセスとファイル変更も行っていません。 [F9検証報告](/Users/aoitan/workspace/100apps/10-turn-4x/docs/handoffs/reports/m14-f9-verification.md)

Verdict: CHANGES_REQUIRED