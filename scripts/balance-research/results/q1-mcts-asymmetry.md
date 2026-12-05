# Q1 計測結果: 6×6 候補ルールにおける先手有利・MCTS 31% 後手逆転の 3 仮説切り分け

- 実行日時: 2026-12-05T20:55:48.894Z
- 盤面・ルール基準: grid6x6_hex / moveLimit=3, attackPower=3, medievalTechCost=24, economicVictoryTreasury=60, resourceScience=0
- シード群: 20261205 連番（実験A MCTS N=100、実験B noisy N=1000、両者とも profile=balanced ミラー）
- 所要時間: 339.7 秒

## 情報前提の明記（実験別）
- 実験 A (`mcts-fullinfo`): **全情報 MCTS（霧無視・EngineState 直接探索）** / `infoRegime=full_info_ignores_fog` / `fogEnabled=true`（ルール設定は霧ありだが MCTS は相手経済・位置を直接読む）。
- 実験 B (`noisy-heuristic`): **観測のみ（霧あり遵守 `observation_only_fog_on` / `fogEnabled=true`）** と **観測のみ（霧なし公開盤面 `observation_only_fog_off` / `fogEnabled=false`）** の 2 条件を分離測定。

## 全体結果（実験 A + 実験 B）

| 実験 | 情報前提 (infoRegime) | fogEnabled | 判定タイミング | 局数 | A勝率 | B勝率 | 分 | 制覇(A/B) | 科学(A/B) | 経済(A/B) | VP(A/B) | 平均T |
|---|---|---|---:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| 実験A (mcts-fullinfo) | full_info_ignores_fog | true | 即時 | 100 | 65% (65) | 35% (35) | 0 | 4/10 | 37/10 | 24/15 | 0/0 | 5.1 |
| 実験A (mcts-fullinfo) | full_info_ignores_fog | true | ラウンド末(科学・経済) | 100 | 41% (41) | 59% (59) | 0 | 10/5 | 10/22 | 21/32 | 0/0 | 5.4 |
| 実験A (mcts-fullinfo) | full_info_ignores_fog | true | ラウンド末(首都も) | 100 | 31% (31) | 68% (68) | 1 | 0/9 | 13/22 | 18/37 | 0/0 | 5.4 |
| 実験B (noisy-heuristic) | observation_only_fog_on | true | 即時 | 1000 | 66% (663) | 34% (337) | 0 | 126/55 | 429/237 | 108/45 | 0/0 | 6.9 |
| 実験B (noisy-heuristic) | observation_only_fog_on | true | ラウンド末(科学・経済) | 1000 | 55% (547) | 45% (453) | 0 | 126/60 | 322/321 | 99/72 | 0/0 | 6.9 |
| 実験B (noisy-heuristic) | observation_only_fog_on | true | ラウンド末(首都も) | 1000 | 52% (521) | 48% (479) | 0 | 35/60 | 383/346 | 103/73 | 0/0 | 7.2 |
| 実験B (noisy-heuristic) | observation_only_fog_off | false | 即時 | 1000 | 68% (679) | 32% (321) | 0 | 137/65 | 398/204 | 144/52 | 0/0 | 6.7 |
| 実験B (noisy-heuristic) | observation_only_fog_off | false | ラウンド末(科学・経済) | 1000 | 55% (553) | 44% (444) | 3 | 139/66 | 283/291 | 131/87 | 0/0 | 6.7 |
| 実験B (noisy-heuristic) | observation_only_fog_off | false | ラウンド末(首都も) | 1000 | 52% (523) | 47% (474) | 3 | 37/67 | 343/314 | 143/93 | 0/0 | 7.0 |

### 仮説①: ラウンド末同時達成（ra !== null && rb !== null）時の VP 非対称と科学消費24の寄与

| 情報前提 (infoRegime) | fogEnabled | 判定タイミング | 同時達成局数 | 現行A勝 | 現行B勝 | 引分 | 平均VP差(A−B) | VP非消費化後のA勝 | 反転(B→A / A→B) |
|---|---|---|--:|--:|--:|--:|--:|--:|--:|
| full_info_ignores_fog | true | ラウンド末(科学・経済) | 21 (21%) | 0 | 21 | 0 | -11.8 | 3 | 3 / 0 |
| full_info_ignores_fog | true | ラウンド末(首都も) | 21 (21%) | 0 | 20 | 1 | -11.8 | 1 | 1 / 0 |
| observation_only_fog_on | true | ラウンド末(科学・経済) | 246 (25%) | 138 | 108 | 0 | +6.8 | 141 | 6 / 3 |
| observation_only_fog_on | true | ラウンド末(首都も) | 270 (27%) | 154 | 116 | 0 | +8.9 | 157 | 6 / 3 |
| observation_only_fog_off | false | ラウンド末(科学・経済) | 243 (24%) | 121 | 119 | 3 | +2.2 | 124 | 6 / 4 |
| observation_only_fog_off | false | ラウンド末(首都も) | 265 (27%) | 135 | 127 | 3 | +4.6 | 138 | 7 / 5 |

#### 同時達成ペア別内訳（MCTS + noisy 全ラウンド末セル）

| 情報前提 (infoRegime) | 判定タイミング | ペア | 件数 | 現行A勝 | 現行B勝 | 平均VP差(A−B) | 非消費後A勝 | 非消費後B勝 |
|---|---|---|--:|--:|--:|--:|--:|--:|
| full_info_ignores_fog | ラウンド末(科学・経済) | A科学 × B科学 | 5 | 0 | 5 | -7.4 | 0 | 5 |
| full_info_ignores_fog | ラウンド末(科学・経済) | A経済 × B経済 | 10 | 0 | 10 | -9.1 | 0 | 10 |
| full_info_ignores_fog | ラウンド末(科学・経済) | A科学 × B経済 | 5 | 0 | 5 | -22.4 | 3 | 2 |
| full_info_ignores_fog | ラウンド末(科学・経済) | A経済 × B科学 | 1 | 0 | 1 | -7.0 | 0 | 1 |
| full_info_ignores_fog | ラウンド末(首都も) | A科学 × B科学 | 8 | 0 | 7 | -6.0 | 0 | 7 |
| full_info_ignores_fog | ラウンド末(首都も) | A経済 × B経済 | 8 | 0 | 8 | -13.0 | 0 | 8 |
| full_info_ignores_fog | ラウンド末(首都も) | A科学 × B経済 | 3 | 0 | 3 | -29.7 | 1 | 2 |
| full_info_ignores_fog | ラウンド末(首都も) | A経済 × B科学 | 2 | 0 | 2 | -3.0 | 0 | 2 |
| observation_only_fog_on | ラウンド末(科学・経済) | A科学 × B科学 | 187 | 109 | 78 | +8.1 | 109 | 78 |
| observation_only_fog_on | ラウンド末(科学・経済) | A経済 × B経済 | 5 | 3 | 2 | -1.4 | 3 | 2 |
| observation_only_fog_on | ラウンド末(科学・経済) | A科学 × B経済 | 26 | 1 | 25 | -44.6 | 7 | 19 |
| observation_only_fog_on | ラウンド末(科学・経済) | A経済 × B科学 | 28 | 25 | 3 | +47.2 | 22 | 6 |
| observation_only_fog_on | ラウンド末(首都も) | A科学 × B科学 | 208 | 123 | 85 | +10.6 | 123 | 85 |
| observation_only_fog_on | ラウンド末(首都も) | A経済 × B経済 | 5 | 3 | 2 | -1.4 | 3 | 2 |
| observation_only_fog_on | ラウンド末(首都も) | A科学 × B経済 | 27 | 1 | 26 | -44.7 | 7 | 20 |
| observation_only_fog_on | ラウンド末(首都も) | A経済 × B科学 | 30 | 27 | 3 | +47.7 | 24 | 6 |
| observation_only_fog_off | ラウンド末(科学・経済) | A科学 × B科学 | 158 | 76 | 81 | -1.5 | 76 | 81 |
| observation_only_fog_off | ラウンド末(科学・経済) | A経済 × B経済 | 9 | 4 | 5 | +1.4 | 4 | 5 |
| observation_only_fog_off | ラウンド末(科学・経済) | A科学 × B経済 | 33 | 2 | 30 | -44.4 | 9 | 24 |
| observation_only_fog_off | ラウンド末(科学・経済) | A経済 × B科学 | 43 | 39 | 3 | +51.5 | 35 | 8 |
| observation_only_fog_off | ラウンド末(首都も) | A科学 × B科学 | 175 | 87 | 87 | +2.3 | 87 | 87 |
| observation_only_fog_off | ラウンド末(首都も) | A経済 × B経済 | 9 | 4 | 5 | +1.4 | 4 | 5 |
| observation_only_fog_off | ラウンド末(首都も) | A科学 × B経済 | 35 | 2 | 32 | -44.3 | 10 | 25 |
| observation_only_fog_off | ラウンド末(首都も) | A経済 × B科学 | 46 | 42 | 3 | +51.1 | 37 | 9 |

### 仮説②: A 手番末達成に対する直後 B 手番の妨害・首都奪還・同ラウンド追いつき

| 情報前提 (infoRegime) | fogEnabled | 判定タイミング | A経済達成@A末 (妨害B発 / 最終B勝) | A首都占領@A末 (奪還B発 / 最終B勝) | A達成あり局 | B同ラウンド追いつき (最終B勝) |
|---|---|---|--:|--:|--:|--:|
| full_info_ignores_fog | true | 即時 | 0 (0 / 0) | 0 (0 / 0) | 0 | 0 (0) |
| full_info_ignores_fog | true | ラウンド末(科学・経済) | 41 (12 / 10) | 0 (0 / 0) | 61 | 30 (30) |
| full_info_ignores_fog | true | ラウンド末(首都も) | 32 (7 / 7) | 1 (1 / 1) | 59 | 26 (25) |
| observation_only_fog_on | true | 即時 | 0 (0 / 0) | 0 (0 / 0) | 0 | 0 (0) |
| observation_only_fog_on | true | ラウンド末(科学・経済) | 149 (4 / 4) | 0 (0 / 0) | 537 | 253 (115) |
| observation_only_fog_on | true | ラウンド末(首都も) | 168 (4 / 4) | 126 (92 / 26) | 663 | 278 (123) |
| observation_only_fog_off | false | 即時 | 0 (0 / 0) | 0 (0 / 0) | 0 | 0 (0) |
| observation_only_fog_off | false | ラウンド末(科学・経済) | 206 (5 / 4) | 0 (0 / 0) | 540 | 247 (123) |
| observation_only_fog_off | false | ラウンド末(首都も) | 233 (5 / 4) | 139 (107 / 30) | 679 | 270 (131) |
