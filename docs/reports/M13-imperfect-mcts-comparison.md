# AI 手法比較（compare-ai-methods）

- 盤面 grid6x6_hex / fogEnabled=true / シード 20261210 から 2 個 × x が A 席・B 席の 2 通り（同一シード対）。探索乱数は独立の searchSeed（元 6202564、局の番号から導出）で、対局 seed とは切り離す
- 軸: A,B,C,D / iter=20 / time=10ms
- 実行: 反復数揃えのカードは 4 並列（wall-clock 44.4 秒）、時間予算カード（軸 B・軸 C の時間行）は 1 並列（wall-clock 10.3 秒）。時間予算カードは負荷干渉を避けるため既定で逐次（--time-jobs 1）を主基準にする
- 並列スピードアップ（反復数揃えのカード）: 2.60 倍（逐次 wall-clock 115.7 秒 ÷ 並列 wall-clock 44.4 秒、同一条件・同一定義）。局の実行時間の合計 173.4 秒は並行度の目安であり、逐次 wall-clock ではない
- 探索指標（ms / ノード / シム / 仮想適用 / 実適用）は、その探索席が打った全手数での加重平均（合計 ÷ 合計意思決定数）。heuristic 席は 0 を混ぜず「-」とする。
  - ms/手: 1 意思決定の開始〜実局への適用・記録まで（再試行を含む。mcts-fullinfo と ismcts で同じ範囲）。
  - ノード: mcts-fullinfo は探索木の状態ノード数、ismcts は判断ノード＋枝ノードの合計で定義が異なる（手法間の絶対比較はしない）。シム: 反復数。
  - 仮想適用: 探索内部（木・ロールアウト）のエンジン適用回数。実適用: 実局の applyCommand 回数（再試行を含む）。

| 軸 | x | y | 情報前提 x / y | 局 | x勝率(合算) | x勝率 A席 | x勝率 B席 | y勝 | 分 | 勝利理由 | VP差(x−y) | 平均T | x: ms/ノード/シム/仮想適用/実適用（1手あたり） | y: 同左 | x 棄却粒子/手 | x 未探索再試行/局 | x 予期せぬ拒否/局 | 強制終了/局 | 並列数 |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: | --- | --- | ---: | ---: | ---: | ---: | ---: |
| A | mcts-fullinfo(iter=20) | heuristic | full_info_ignores_fog / observation_only_fog_on | 4 | 100% | 100% | 100% | 0 | 0 | ScienceVictory:3 / EconomicVictory:1 | -12.8 | 8.5 | 35.67 / 19.6 / 18.8 / 751.5 / 1.0 | - | 0.00 | 0.00 | 0.00 | 0.00 | 4 |
| A | ismcts(iter=20) | heuristic | imperfect_info_fog_on / observation_only_fog_on | 4 | 75% | 100% | 50% | 1 | 0 | ScienceVictory:3 / EconomicVictory:1 | -27.5 | 8.3 | 59.06 / 37.0 / 18.4 / 696.1 / 1.0 | - | 0.00 | 0.75 | 0.00 | 0.00 | 4 |
| A | ismcts(iter=20) | mcts-fullinfo(iter=20) | imperfect_info_fog_on / full_info_ignores_fog | 4 | 25% | 0% | 50% | 3 | 0 | ScienceVictory:4 | -20.5 | 7.5 | 66.55 / 37.6 / 18.9 / 787.9 / 1.0 | 35.27 / 19.7 / 19.0 / 745.1 / 1.0 | 0.00 | 1.50 | 0.00 | 0.00 | 4 |
| B | mcts-fullinfo(time=10ms) | heuristic | full_info_ignores_fog / observation_only_fog_on | 4 | 100% | 100% | 100% | 0 | 0 | ScienceVictory:4 | -8.0 | 8.3 | 10.00 / 9.3 / 282.8 / 228.3 / 1.0 | - | 0.00 | 0.00 | 0.00 | 0.00 | 1 |
| B | ismcts(time=10ms) | heuristic | imperfect_info_fog_on / observation_only_fog_on | 4 | 50% | 100% | 0% | 2 | 0 | ScienceVictory:2 / EconomicVictory:2 | -33.0 | 8.8 | 10.22 / 9.7 / 4.4 / 139.6 / 1.0 | - | 0.00 | 1.25 | 0.00 | 0.00 | 1 |
| B | ismcts(time=10ms) | mcts-fullinfo(time=10ms) | imperfect_info_fog_on / full_info_ignores_fog | 4 | 25% | 50% | 0% | 3 | 0 | ScienceVictory:3 / CapitalFall:1 | -6.8 | 7.3 | 10.11 / 9.4 / 4.3 / 152.1 / 1.0 | 9.88 / 11.2 / 244.6 / 266.1 / 1.0 | 0.00 | 1.25 | 0.00 | 0.00 | 1 |
| C | ismcts(iter=20) | heuristic | imperfect_info_fog_on / observation_only_fog_on | 4 | 75% | 100% | 50% | 1 | 0 | ScienceVictory:3 / EconomicVictory:1 | -27.5 | 8.3 | 60.57 / 37.0 / 18.4 / 696.1 / 1.0 | - | 0.00 | 0.75 | 0.00 | 0.00 | 4 |
| C | ismcts(iter=40) | heuristic | imperfect_info_fog_on / observation_only_fog_on | 4 | 100% | 100% | 100% | 0 | 0 | EconomicVictory:2 / ScienceVictory:2 | 41.3 | 8.3 | 138.69 / 74.4 / 37.5 / 1494.4 / 1.0 | - | 0.00 | 0.50 | 0.00 | 0.00 | 4 |
| C | ismcts(iter=80) | heuristic | imperfect_info_fog_on / observation_only_fog_on | 4 | 100% | 100% | 100% | 0 | 0 | EconomicVictory:1 / CapitalFall:1 / ScienceVictory:2 | 33.5 | 6.8 | 267.46 / 143.0 / 74.4 / 2911.5 / 1.0 | - | 0.00 | 0.50 | 0.00 | 0.00 | 4 |
| C | ismcts(time=5ms) | heuristic | imperfect_info_fog_on / observation_only_fog_on | 4 | 50% | 100% | 0% | 2 | 0 | ScienceVictory:2 / EconomicVictory:2 | -53.5 | 8.8 | 5.19 / 5.3 / 2.2 / 77.4 / 1.0 | - | 0.00 | 1.50 | 0.00 | 0.00 | 1 |
| C | ismcts(time=15ms) | heuristic | imperfect_info_fog_on / observation_only_fog_on | 4 | 75% | 50% | 100% | 1 | 0 | CapitalFall:1 / ScienceVictory:3 | -16.5 | 7.3 | 14.57 / 13.6 / 6.5 / 213.7 / 1.0 | - | 0.00 | 0.75 | 0.00 | 0.00 | 1 |
| D | ismcts(balanced,iter=20) | heuristic | imperfect_info_fog_on / observation_only_fog_on | 4 | 75% | 100% | 50% | 1 | 0 | ScienceVictory:3 / EconomicVictory:1 | -27.5 | 8.3 | 65.52 / 37.0 / 18.4 / 696.1 / 1.0 | - | 0.00 | 0.75 | 0.00 | 0.00 | 4 |
| D | ismcts(aggressive,iter=20) | heuristic | imperfect_info_fog_on / observation_only_fog_on | 4 | 75% | 100% | 50% | 1 | 0 | CapitalFall:1 / ScienceVictory:1 / VpVictory:1 / EconomicVictory:1 | 15.0 | 7.5 | 74.60 / 38.4 / 19.0 / 760.5 / 1.0 | - | 0.00 | 0.75 | 0.00 | 0.00 | 4 |
| D | ismcts(science,iter=20) | heuristic | imperfect_info_fog_on / observation_only_fog_on | 4 | 75% | 50% | 100% | 1 | 0 | ScienceVictory:3 / CapitalFall:1 | -26.8 | 7.0 | 62.77 / 38.1 / 19.0 / 682.3 / 1.0 | - | 0.00 | 0.75 | 0.00 | 0.00 | 4 |
| D | ismcts(economic,iter=20) | heuristic | imperfect_info_fog_on / observation_only_fog_on | 4 | 75% | 100% | 50% | 1 | 0 | EconomicVictory:3 / ScienceVictory:1 | 10.8 | 9.3 | 62.81 / 38.5 / 19.1 / 781.2 / 1.0 | - | 0.00 | 1.25 | 0.00 | 0.00 | 4 |
