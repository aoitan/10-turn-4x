# Stage 1 M9 5文明総当たり（noisy 霧あり / N=400/組）

- 実行日時: 2026-12-06T17:41:55.367Z
- 情報前提: **観測のみ（霧あり遵守・非チート / `infoRegime=observation_only_fog_on`）** / `fogEnabled=true` / `noisy-heuristic (balanced)`
- ベース条件: M8 本番既定（grid6x6_hex / DEFAULT_RULE_CONFIG） / シード基準: `SEED_BASE=20261207` / 所要 11.6 秒
- 選出文明: mil_combat, econ_d8, sci_d4, mar_nav

## 対戦勝率表（行=A / 列=B の A 勝率）

| A＼B | none | mil_combat | econ_d8 | sci_d4 | mar_nav |
|---|--:|--:|--:|--:|--:|
| none | 57.8% | 58.0% | 56.5% | 55.0% | 55.0% |
| mil_combat | 59.5% | 63.7% | 58.0% | 55.8% | 53.8% |
| econ_d8 | 58.8% | 58.3% | 57.3% | 56.8% | 57.3% |
| sci_d4 | 60.5% | 60.3% | 59.5% | 57.3% | 58.5% |
| mar_nav | 60.3% | 61.8% | 59.0% | 58.5% | 59.3% |

## 座席平均と勝ち筋内訳

| 文明 | A席平均 | B席平均 | 座席平均 | 無印比 | 目標(±5pt以内) | 勝ち方内訳 |
|---|--:|--:|--:|--:|---|---|
| none | 56.5% | 40.6% | 48.5% | +0.0pt | OK | Science 41% / Economic 39% / CapitalFall 15% / Vp 4% |
| mil_combat | 58.1% | 39.6% | 48.9% | +0.3pt | OK | Science 49% / Economic 30% / CapitalFall 16% / Vp 5% |
| econ_d8 | 57.6% | 42.0% | 49.8% | +1.3pt | OK | Economic 45% / Science 36% / CapitalFall 15% / Vp 3% |
| sci_d4 | 59.2% | 43.4% | 51.3% | +2.7pt | OK | Science 49% / Economic 34% / CapitalFall 14% / Vp 3% |
| mar_nav | 59.7% | 43.2% | 51.5% | +2.9pt | OK | Science 45% / CapitalFall 38% / Economic 15% / Vp 2% |
