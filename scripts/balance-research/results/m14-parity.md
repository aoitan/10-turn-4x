# 島1 astral_sanctuary と M10 旧経路（grid6x6_hex + M10 の RuleConfig）の決定論一致（4 部構成）

- 比較キー: 勝者・決着理由・ターン・VP・全コマンド列・終局技術・霧設定（各局で旧経路と島1 の SimMatchResult を比較）
- seed: Part 1・2 は M10 保存実績の 20261400〜、Part 3・4 はパリティ専用 20311500〜（探索・ホールドアウト v1/v2/v3 と非重複）。Part 4 は各組合せ 8 seed
- 所要 685 秒・8 並列

| Part | 内容 | 局数 | 手数（旧経路） | 不一致 | 判定 |
| --- | --- | ---: | ---: | ---: | --- |
| 1 | M10 保存実績セル1: mcts-fullinfo 無印ミラー（seedBase 20261400・N=120・席交換なし・searchSeed なし・既定 iterations） | 120 | 9968 | 0 | PASS |
| 2 | M10 保存実績セル2: heuristic / rotate・mil_combat vs none（seedBase 20261400・N=600・席交換あり・ROTATE_PAIRS balanced/balanced・balanced/aggressive・aggressive/balanced・balanced/science・science/balanced・aggressive/science） | 600 | 53968 | 0 | PASS |
| 3 | 25 文明組合せ mcts-fullinfo 自己対局（seed 20311500・iterations=20・searchSeed あり） | 25 | 2387 | 0 | PASS |
| 4 | 25 文明組合せ noisy-heuristic 独立自己対局（各組合せ 8 seed、seed 20311500〜） | 200 | 23421 | 0 | PASS |

## Part 1

- M10 保存実績セル1: mcts-fullinfo 無印ミラー（seedBase 20261400・N=120・席交換なし・searchSeed なし・既定 iterations）
- 旧経路と島1 の対局比較: 120 局（9968 手）中 不一致 0 局

| 保存値との照合 | M10 保存値 | 旧経路（再実行） | 島1 | 判定 |
| --- | ---: | ---: | ---: | --- |
| A勝率 | 54/120（45.0%） | 54/120（45.0%） | 54/120（45.0%） | 一致 |
| 制覇（CapitalFall） | 26/120（21.7%） | 26/120（21.7%） | 26/120（21.7%） | 一致 |
| 科学（ScienceVictory） | 32/120（26.7%） | 32/120（26.7%） | 32/120（26.7%） | 一致 |
| 経済（EconomicVictory） | 62/120（51.7%） | 62/120（51.7%） | 62/120（51.7%） | 一致 |
| VP（VpVictory） | 0/120（0.0%） | 0/120（0.0%） | 0/120（0.0%） | 一致 |
| 分（Draw） | 0/120（0.0%） | 0/120（0.0%） | 0/120（0.0%） | 一致 |

- 判定: PASS

## Part 2

- M10 保存実績セル2: heuristic / rotate・mil_combat vs none（seedBase 20261400・N=600・席交換あり・ROTATE_PAIRS balanced/balanced・balanced/aggressive・aggressive/balanced・balanced/science・science/balanced・aggressive/science）
- 旧経路と島1 の対局比較: 600 局（53968 手）中 不一致 0 局

| 保存値との照合 | M10 保存値 | 旧経路（再実行） | 島1 | 判定 |
| --- | ---: | ---: | ---: | --- |
| 軍事文明の勝数 | 334/600（55.7%） | 334/600（55.7%） | 334/600（55.7%） | 一致 |
| A席（軍事文明が A） | 156/300（52.0%） | 156/300（52.0%） | 156/300（52.0%） | 一致 |
| B席（軍事文明が B） | 178/300（59.3%） | 178/300（59.3%） | 178/300（59.3%） | 一致 |

- 判定: PASS

## Part 3

- 25 文明組合せ mcts-fullinfo 自己対局（seed 20311500・iterations=20・searchSeed あり）
- 旧経路と島1 の対局比較: 25 局（2387 手）中 不一致 0 局
- 判定: PASS

## Part 4

- 25 文明組合せ noisy-heuristic 独立自己対局（各組合せ 8 seed、seed 20311500〜）
- 旧経路と島1 の対局比較: 200 局（23421 手）中 不一致 0 局
- 独立自己対局の直接比較 noisyDirectMatches = 200/200（全局一致）
- 旧経路コマンド列の両エンジン再生: 200 局（23421 手）中 不一致 0 局（島経路のみの表現キー archetypeId・resourceSlotId・instantEffects・sourceKind は除外）
- 判定: PASS

## 総合: PASS（全 4 部・0 不一致）

