# Issue #27 AI 採点式 A/B（legacy＝M10 互換評価式 / generic＝汎用評価経路）

- 情報前提: `observation_only_fog_on`（霧あり・観測射影のみ）
- 島: astral_sanctuary, classic_mediterranean／文明: 両席とも無印／プロファイル: balanced
- 局数: heuristic ミラー N=40（各案）、noisy ミラー N=200（各案）、直接対決 N=200（100 seed × 2席）
- シード: heuristic 20400000〜20400039、noisy ミラー 20401000〜20401199、直接対決 20402000〜20402099
- 所要: 10.4 秒

## 1. heuristic(balanced) ミラー（判断一致率）

| 島 | 判断一致率（legacy 軌跡） | 判断一致率（generic 軌跡） | 最終結果一致率 | 全手一致局 | legacy A席 | generic A席 |
|---|---|---|---|---|---|---|
| astral_sanctuary | 96.7%（5130判断） | 97.0%（3456判断） | 27.5% | 0/40 | 37.5% | 40.0% |
| classic_mediterranean | 96.7%（5130判断） | 97.0%（3456判断） | 27.5% | 0/40 | 37.5% | 40.0% |

## 2. noisy-heuristic(balanced) ミラー

決着内訳は 首都陥落 / 科学 / 経済 / VP / 引分。

| 島 | 案 | N | A席スコア | 95%CI | 決着内訳 | 平均ターン | 強制終了局 |
|---|---|---|---|---|---|---|---|
| astral_sanctuary | legacy | 200 | 61.0% | [54.2, 67.8] | 40 / 102 / 41 / 17 / 0 | 8.38 | 0 |
| astral_sanctuary | generic | 200 | 59.5% | [52.7, 66.3] | 51 / 101 / 35 / 13 / 0 | 8.13 | 0 |
| classic_mediterranean | legacy | 200 | 61.0% | [54.2, 67.8] | 40 / 102 / 41 / 17 / 0 | 8.38 | 0 |
| classic_mediterranean | generic | 200 | 59.5% | [52.7, 66.3] | 51 / 101 / 35 / 13 / 0 | 8.13 | 0 |

## 3. 直接対決（generic vs legacy、noisy-heuristic(balanced)、席交換）

| 島 | N | generic 勝率 | generic スコア | 95%CI（席交換ペア平均） | 95%CI（独立N局・参考） | generic 勝（A席/B席） | 決着内訳 | 平均ターン |
|---|---|---|---|---|---|---|---|---|
| astral_sanctuary | 200 | 49.5% | 49.5% | [43.5, 55.5]（100組） | [42.6, 56.4] | 54/45 | 30 / 110 / 49 / 11 / 0 | 8.58 |
| classic_mediterranean | 200 | 49.5% | 49.5% | [43.5, 55.5]（100組） | [42.6, 56.4] | 54/45 | 30 / 110 / 49 / 11 / 0 | 8.58 |

## 採択: 旧式残置

- FAIL astral_sanctuary: generic ミラー A席 59.5% ∈ [45.0, 55.0]
- PASS astral_sanctuary: 決着多様性 種類数 4≥4・最大占有率 50.5%≤66.0%
- PASS astral_sanctuary: 直接対決 generic 49.5% ≥ 47.0
- FAIL classic_mediterranean: generic ミラー A席 59.5% ∈ [45.0, 55.0]
- PASS classic_mediterranean: 決着多様性 種類数 4≥4・最大占有率 50.5%≤66.0%
- PASS classic_mediterranean: 直接対決 generic 49.5% ≥ 47.0
