# Issue #6 ブラウザ用 ISMCTS の速度と強さ

> 時間計測専用（逐次 `--jobs 1`、3 seed × 2席 = 各 N=6）。スコアと下の「結論」行は N が小さすぎるため判断に使わない。強さは `issue-6-ismcts-browser-bench.md`（N=40）を見る。

情報前提: ISMCTS 席 imperfect_info_fog_on（霧あり・観測射影のみ） / 相手 heuristic(balanced) observation_only_fog_on。全情報 MCTS は不使用。
シード: 20450000〜20450002（3 seed × 2席 = 各 N=6）。並列 1 プロセス。無印文明・能力なし。
採択基準（実行前に固定）: 両島で 1手平均 ≤ 250ms・p95 ≤ 600ms・対 heuristic スコア ≥ 45% を満たす最大の反復数。

| 島 | 反復 | N | ISMCTS手数 | 1手平均ms | p95ms | 最大ms | スコア% | 95%CI | A席% | B席% | 決着 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: | --- |
| 星冠の白亜神域 | 16 | 6 | 350 | 49.1 | 65.2 | 128.0 | 66.7 | [25.3, 100.0] | 66.7 | 66.7 | 勝:CapitalFall 1 / 勝:ScienceVictory 3 / 負:VpVictory 2 |
| 星冠の白亜神域 | 24 | 6 | 307 | 69.1 | 94.7 | 264.5 | 100.0 | [100.0, 100.0] | 100.0 | 100.0 | 勝:ScienceVictory 6 |
| 星冠の白亜神域 | 32 | 6 | 310 | 91.7 | 128.1 | 247.0 | 83.3 | [50.7, 100.0] | 66.7 | 100.0 | 勝:EconomicVictory 1 / 勝:ScienceVictory 4 / 負:EconomicVictory 1 |
| 星冠の白亜神域 | 40 | 6 | 323 | 113.6 | 152.7 | 280.9 | 66.7 | [25.3, 100.0] | 66.7 | 66.7 | 勝:EconomicVictory 1 / 勝:ScienceVictory 3 / 負:VpVictory 2 |
| 胞子の脈 | 16 | 6 | 233 | 47.8 | 66.1 | 120.0 | 50.0 | [6.2, 93.8] | 66.7 | 33.3 | 勝:ScienceVictory 3 / 負:CapitalFall 3 |
| 胞子の脈 | 24 | 6 | 266 | 66.6 | 95.0 | 184.2 | 0.0 | [0.0, 0.0] | 0.0 | 0.0 | 負:CapitalFall 2 / 負:ScienceVictory 2 / 負:VpVictory 2 |
| 胞子の脈 | 32 | 6 | 248 | 88.4 | 122.3 | 206.4 | 33.3 | [0.0, 74.7] | 33.3 | 33.3 | 勝:ScienceVictory 2 / 負:CapitalFall 1 / 負:ScienceVictory 1 / 負:VpVictory 2 |
| 胞子の脈 | 40 | 6 | 245 | 117.6 | 158.8 | 268.4 | 16.7 | [0.0, 49.3] | 33.3 | 0.0 | 勝:ScienceVictory 1 / 負:CapitalFall 2 / 負:EconomicVictory 2 / 負:ScienceVictory 1 |

結論: このままでよい: 16 反復を DEFAULT_BROWSER_ISMCTS_ITERATIONS に採択する。

再現: `node scripts/balance-research/issue6-ismcts-browser-bench.ts --jobs 1 --seeds 3 --out scripts/balance-research/results/issue-6-ismcts-browser-timing-jobs1.md`
