# Stage 1 M9 5文明総当たり（noisy 霧あり / N=400/組）

- 実行日時: 2026-12-07T01:47:14.763Z
- 情報前提: **観測のみ（霧あり遵守・非チート / `infoRegime=observation_only_fog_on`）** / `fogEnabled=true` / `noisy-heuristic (balanced)`
- ベース条件: M8 本番既定（grid6x6_hex / DEFAULT_RULE_CONFIG） / シード基準: `SEED_BASE=20261207` / 所要 12.1 秒
- 選出文明: mil_combat, econ_d8, sci_d4, scout_step1

## 対戦勝率表（行=A / 列=B の A 勝率）

| A＼B | none | mil_combat | econ_d8 | sci_d4 | scout_step1 |
|---|--:|--:|--:|--:|--:|
| none | 57.8% | 58.0% | 56.5% | 55.0% | 54.8% |
| mil_combat | 59.5% | 63.7% | 58.0% | 55.8% | 61.3% |
| econ_d8 | 58.8% | 58.3% | 57.3% | 56.8% | 56.8% |
| sci_d4 | 60.5% | 60.3% | 59.5% | 57.3% | 60.5% |
| scout_step1 | 60.8% | 60.8% | 58.5% | 57.0% | 57.3% |

## 座席平均と勝ち筋内訳

| 文明 | A席平均 | B席平均 | 座席平均 | 無印比 | 目標(±5pt以内) | 勝ち方内訳 |
|---|--:|--:|--:|--:|---|---|
| none | 56.4% | 40.5% | 48.5% | +0.0pt | OK | Science 43% / Economic 36% / CapitalFall 17% / Vp 4% |
| mil_combat | 59.7% | 39.8% | 49.7% | +1.3pt | OK | Science 50% / Economic 29% / CapitalFall 17% / Vp 5% |
| econ_d8 | 57.6% | 42.0% | 49.8% | +1.3pt | OK | Economic 43% / Science 37% / CapitalFall 17% / Vp 4% |
| sci_d4 | 59.6% | 43.6% | 51.6% | +3.2pt | OK | Science 50% / Economic 31% / CapitalFall 16% / Vp 3% |
| scout_step1 | 58.9% | 41.9% | 50.4% | +1.9pt | OK | Science 43% / Economic 35% / CapitalFall 16% / Vp 6% |
