# Stage 2 MCTS ストレス検証（上位候補 N=100）

- 実行日時: 2026-12-05T21:32:32.440Z
- 情報前提: **全情報 MCTS（霧無視・EngineState 直接探索 / `infoRegime=full_info_ignores_fog`）** / `fogEnabled=true`（ルール上は霧ありだが MCTS は相手位置・経済を直接読む）
- 設定: 40 iterations / rollout 48 / balanced ミラー / シード 20261205〜20261304 / 所要 211.4 秒

| ID | 盤面 | AI | A勝率 | B勝率 | 分 | 完全決着 | 制覇(A/B) | 科学(A/B) | 経済(A/B) | VP(A/B) | 平均T | 追加研究/局 | 施設/局 |
|---|---|---|---|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| addres-8-3+scifac1+med30+econ72 | grid6x6_hex | mcts-fullinfo (balanced) | 31% (31) | 68% (68) | 1 | 99% | 20% (7/13) | 2% (0/2) | 77% (24/53) | 0% (0/0) | 6.2 | 3.4 | 8.4 |
| addres-6-2+med36+econ80 | grid6x6_hex | mcts-fullinfo (balanced) | 37% (37) | 63% (63) | 0 | 100% | 18% (8/10) | 22% (4/18) | 60% (25/35) | 0% (0/0) | 6.5 | 5.5 | 9.4 |
