# Issue #6 ブラウザ用 ISMCTS の速度と強さ

情報前提: ISMCTS 席 imperfect_info_fog_on（霧あり・観測射影のみ） / 相手 heuristic(balanced) observation_only_fog_on。全情報 MCTS は不使用。
シード: 20450000〜20450019（20 seed × 2席 = 各 N=40）。並列 4 プロセス。無印文明・能力なし。
採択基準（実行前に固定）: 両島で 1手平均 ≤ 250ms・p95 ≤ 600ms・対 heuristic スコア ≥ 45% を満たす最大の反復数。

| 島 | 反復 | N | ISMCTS手数 | 1手平均ms | p95ms | 最大ms | スコア% | 95%CI | A席% | B席% | 決着 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: | --- |
| 星冠の白亜神域 | 16 | 40 | 1994 | 61.7 | 87.7 | 176.9 | 72.5 | [58.5, 86.5] | 90.0 | 55.0 | 勝:CapitalFall 3 / 勝:EconomicVictory 3 / 勝:ScienceVictory 23 / 負:CapitalFall 4 / 負:EconomicVictory 5 / 負:VpVictory 2 |
| 星冠の白亜神域 | 24 | 40 | 1933 | 91.6 | 131.6 | 367.6 | 82.5 | [70.6, 94.4] | 85.0 | 80.0 | 勝:CapitalFall 3 / 勝:ScienceVictory 30 / 負:CapitalFall 2 / 負:EconomicVictory 4 / 負:ScienceVictory 1 |
| 星冠の白亜神域 | 32 | 40 | 1817 | 133.8 | 192.7 | 546.2 | 77.5 | [64.4, 90.6] | 90.0 | 65.0 | 勝:CapitalFall 2 / 勝:EconomicVictory 2 / 勝:ScienceVictory 27 / 負:CapitalFall 4 / 負:EconomicVictory 4 / 負:VpVictory 1 |
| 星冠の白亜神域 | 40 | 40 | 2017 | 182.7 | 288.8 | 659.6 | 67.5 | [52.8, 82.2] | 65.0 | 70.0 | 勝:CapitalFall 1 / 勝:EconomicVictory 3 / 勝:ScienceVictory 23 / 負:CapitalFall 2 / 負:EconomicVictory 6 / 負:ScienceVictory 2 / 負:VpVictory 3 |
| 胞子の脈 | 16 | 40 | 1518 | 73.4 | 109.8 | 225.8 | 42.5 | [27.0, 58.0] | 60.0 | 25.0 | 勝:CapitalFall 2 / 勝:EconomicVictory 1 / 勝:ScienceVictory 14 / 負:CapitalFall 17 / 負:EconomicVictory 5 / 負:ScienceVictory 1 |
| 胞子の脈 | 24 | 40 | 1650 | 139.2 | 198.5 | 366.8 | 40.0 | [24.6, 55.4] | 45.0 | 35.0 | 勝:CapitalFall 2 / 勝:EconomicVictory 1 / 勝:ScienceVictory 13 / 負:CapitalFall 15 / 負:EconomicVictory 3 / 負:ScienceVictory 3 / 負:VpVictory 3 |
| 胞子の脈 | 32 | 40 | 1656 | 174.1 | 250.2 | 473.6 | 35.0 | [20.0, 50.0] | 45.0 | 25.0 | 勝:EconomicVictory 2 / 勝:ScienceVictory 12 / 負:CapitalFall 12 / 負:EconomicVictory 5 / 負:ScienceVictory 3 / 負:VpVictory 6 |
| 胞子の脈 | 40 | 40 | 1538 | 191.4 | 306.4 | 579.8 | 47.5 | [31.8, 63.2] | 75.0 | 20.0 | 勝:CapitalFall 2 / 勝:EconomicVictory 3 / 勝:ScienceVictory 14 / 負:CapitalFall 18 / 負:EconomicVictory 2 / 負:ScienceVictory 1 |

結論: このままでよい: 40 反復を DEFAULT_BROWSER_ISMCTS_ITERATIONS に採択する。

再現: `node scripts/balance-research/issue6-ismcts-browser-bench.ts --jobs 4 --out scripts/balance-research/results/issue-6-ismcts-browser-bench.md`
