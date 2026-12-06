# Stage 1 Q5 計測結果: 三択報酬導入＆5 文明総当たり（noisy 霧あり）

- 実行日時: 2026-12-06T03:26:41.955Z
- 情報前提: **観測のみ（霧あり遵守・非チート / `infoRegime=observation_only_fog_on`）** / `fogEnabled=true` / `noisy-heuristic` 同士
- ベース条件: Q4 本命 t8-tr80-exclCap-lockin-refund（grid6x6_hex / move=3, atk=3, med=36, addRes=6→2, resSci=0, roundEndVictory=true, lockIn=true, refund=true） / 所要 18.7 秒

## Part A: 三択報酬の導入影響（N=1000）

| 条件 | AI | A勝率 | 攻撃型勝率 | 完全決着 | 制覇 | 科学 | 経済 | VP | 分 | 平均T | 追加研究/局 |
|---|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| classic-1choice | balanced | 56% | – | 95% | 21% | 49% | 25% | 5% | 0% | 8.2 | 6.0 |
| classic-1choice | mix | 63% | 69% | 83% | 47% | 11% | 26% | 17% | 0% | 7.2 | 3.3 |
| tribe-3choice | balanced | 60% | – | 95% | 20% | 52% | 23% | 5% | 0% | 8.2 | 5.6 |
| tribe-3choice | mix | 62% | 82% | 89% | 43% | 5% | 41% | 11% | 0% | 7.1 | 2.4 |

#### 三択選択統計 (tribe-3choice / balanced)（対象 1000 局）

| 選択肢 ID | 提示回数 | 選択回数 | 選択率(選択/提示) | 選択側勝率 |
|---|--:|--:|--:|--:|
| tribe_merchant | 1459 | 366 | 25% | 58% (213/366) |
| tribe_scholars | 1465 | 1145 | 78% | 48% (546/1145) |
| tribe_vanguard | 1470 | 0 | 0% | - (0/0) |
| tribe_balanced | 1454 | 861 | 59% | 55% (471/861) |
| tribe_expedition | 1442 | 58 | 4% | 48% (28/58) |

#### 三択選択統計 (tribe-3choice / mix)（対象 1000 局）

| 選択肢 ID | 提示回数 | 選択回数 | 選択率(選択/提示) | 選択側勝率 |
|---|--:|--:|--:|--:|
| tribe_merchant | 1721 | 732 | 43% | 73% (531/732) |
| tribe_scholars | 1755 | 528 | 30% | 20% (107/528) |
| tribe_vanguard | 1732 | 144 | 8% | 74% (107/144) |
| tribe_balanced | 1732 | 422 | 24% | 31% (131/422) |
| tribe_expedition | 1748 | 1070 | 61% | 84% (901/1070) |

## Part B: 勝ち筋特化型 5 文明総当たり（tribe-3choice / balanced / N=500/組）

| A＼B | 無印 | 経済_商都 | 科学_学都 | 軍事_先鋒 | 軍事_1体HP1 |
|---|--:|--:|--:|--:|--:|
| 無印 | 63% | 39% | 38% | 59% | 58% |
| 経済_商都 | 72% | 56% | 55% | 74% | 68% |
| 科学_学都 | 73% | 56% | 57% | 75% | 69% |
| 軍事_先鋒 | 61% | 41% | 40% | 59% | 57% |
| 軍事_1体HP1 | 66% | 42% | 41% | 59% | 60% |

| 文明 | A席平均 | B席平均 | 座席平均 | 55%以下 | 勝ち方内訳 |
|---|--:|--:|--:|---|---|
| 無印 | 52% | 33% | 42% | OK | Science 53% / Economic 25% / CapitalFall 18% / Vp 4% |
| 経済_商都 | 65% | 53% | 59% | 超過 | Science 62% / Economic 24% / CapitalFall 13% / Vp 1% |
| 科学_学都 | 66% | 54% | 60% | 超過 | Science 75% / CapitalFall 14% / Economic 10% / Vp 0% |
| 軍事_先鋒 | 52% | 35% | 43% | OK | Science 58% / CapitalFall 21% / Economic 17% / Vp 4% |
| 軍事_1体HP1 | 54% | 37% | 46% | OK | Science 52% / Economic 24% / CapitalFall 19% / Vp 4% |
