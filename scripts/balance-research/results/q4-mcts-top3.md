# Stage 2 MCTS ストレス検証（Q4 + Q1 上位 3 候補 N=100）

- 実行日時: 2026-12-06T02:56:11.801Z
- 情報前提: **全情報 MCTS（霧無視・EngineState 直接探索 / `infoRegime=full_info_ignores_fog`）** / `fogEnabled=true`
- 設定: grid6x6_hex / 40 iterations / rollout 48 / balanced ミラー / シード 20261205〜20261304 / 所要 433.9 秒

| ID | AI | A勝率 | B勝率 | 分 | 完全決着 | 制覇(A/B) | 科学(A/B) | 経済(A/B) | VP(A/B) | 平均T | 追加研究/局 | 施設/局 |
|---|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| t8-tr80-exclCap-lockin-refund | mcts-fullinfo (balanced) | 42% (42) | 58% (58) | 0 | 100% | 15% (11/4) | 21% (1/20) | 64% (30/34) | 0% (0/0) | 6.5 | 5.5 | 9.3 |
| t9-tr80-lockin-refund | mcts-fullinfo (balanced) | 40% (40) | 59% (59) | 1 | 99% | 22% (14/8) | 20% (2/18) | 57% (24/33) | 0% (0/0) | 6.5 | 5.7 | 9.4 |
| t8-tr72-exclCap-lockin-simdraw | mcts-fullinfo (balanced) | 46% (46) | 32% (32) | 22 | 78% | 21% (16/5) | 5% (2/3) | 52% (28/24) | 0% (0/0) | 6.1 | 4.6 | 8.0 |
