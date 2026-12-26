# Issue #7 席の偏り（seat-bias-study）

- 情報前提: `observation_only_fog_on`（全局で実測値を検査）／文明: 両席とも無印／プロファイル: balanced
- 実行コミット: d390805（src/ は HEAD と同一。scripts/ に未コミットの変更あり）／所要: 92.6 秒
- 決着内訳: 陥=首都陥落 科=科学 経=経済 VP=VP判定 分=引分

| # | 島 | 方針 | 盤面 | N | A席スコア | 95%CI | 決着内訳 | 平均ターン | ユニーク棋譜数 | 探索乱数・塩 | シード | 情報前提 | コミット |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | astral_sanctuary | heuristic | 通常 | 40 | 37.5% | [22.3, 52.7] | 科1 経39 | 8.97 | 39/40 | 共有乱数 | 20410000〜20410039 | `observation_only_fog_on` | d390805 |
| 1 | spore_veins | heuristic | 通常 | 40 | 97.5% | [92.6, 102.4] | 陥22 経9 VP9 | 7.25 | 36/40 | 共有乱数 | 20410000〜20410039 | `observation_only_fog_on` | d390805 |
| 2 | astral_sanctuary | heuristic | 通常 | 200 | 37.5% | [30.8, 44.2] | 科4 経190 VP6 | 9.19 | 176/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| 2 | spore_veins | heuristic | 通常 | 200 | 97.0% | [94.6, 99.4] | 陥87 科3 経85 VP25 | 7.60 | 168/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| 2 | ferro_cogs | heuristic | 通常 | 200 | 26.0% | [19.9, 32.1] | 科129 経5 VP66 | 10.00 | 190/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| 3 | astral_sanctuary | noisy-heuristic | 通常 | 200 | 66.8% | [60.2, 73.3] | 陥25 科96 経63 VP15 分1 | 8.70 | 200/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| 3 | astral_sanctuary | noisy-heuristic | 通常 | 400 | 61.8% | [57.0, 66.5] | 陥56 科193 経122 VP27 分2 | 8.66 | 400/400 | 共有乱数 | 20411000〜20411399 | `observation_only_fog_on` | d390805 |
| 3 | astral_sanctuary | noisy-heuristic | 通常 | 400 | 56.5% | [51.6, 61.4] | 陥67 科194 経102 VP37 | 8.54 | 400/400 | 席交換対（M14型） | 20412000〜20412199（×2局） | `observation_only_fog_on` | d390805 |
| 3 | spore_veins | noisy-heuristic | 通常 | 200 | 65.0% | [58.4, 71.6] | 陥61 科69 経49 VP21 | 7.89 | 200/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| 3 | spore_veins | noisy-heuristic | 通常 | 400 | 60.3% | [55.4, 65.1] | 陥129 科132 経95 VP44 | 7.78 | 400/400 | 共有乱数 | 20411000〜20411399 | `observation_only_fog_on` | d390805 |
| 3 | spore_veins | noisy-heuristic | 通常 | 400 | 57.5% | [52.6, 62.4] | 陥133 科156 経69 VP42 | 7.74 | 400/400 | 席交換対（M14型） | 20412000〜20412199（×2局） | `observation_only_fog_on` | d390805 |
| 3 | ferro_cogs | noisy-heuristic | 通常 | 200 | 48.5% | [41.6, 55.4] | 陥22 科81 経12 VP85 | 9.20 | 200/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| 3 | ferro_cogs | noisy-heuristic | 通常 | 400 | 47.3% | [42.4, 52.1] | 陥46 科172 経26 VP156 | 9.17 | 400/400 | 共有乱数 | 20411000〜20411399 | `observation_only_fog_on` | d390805 |
| 3 | ferro_cogs | noisy-heuristic | 通常 | 400 | 48.8% | [43.8, 53.7] | 陥33 科196 経39 VP132 | 9.39 | 400/400 | 席交換対（M14型） | 20412000〜20412199（×2局） | `observation_only_fog_on` | d390805 |
| 4 | astral_sanctuary | heuristic | 初期位置入替 | 200 | 30.5% | [24.1, 36.9] | 科54 経129 VP17 | 8.99 | 157/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| 4 | astral_sanctuary | noisy-heuristic | 初期位置入替 | 200 | 59.0% | [52.2, 65.8] | 陥44 科91 経52 VP13 | 8.21 | 200/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| 4 | spore_veins | heuristic | 初期位置入替 | 200 | 47.5% | [40.6, 54.4] | 陥9 科14 経111 VP66 | 9.28 | 185/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| 4 | spore_veins | noisy-heuristic | 初期位置入替 | 200 | 63.5% | [56.8, 70.2] | 陥66 科63 経43 VP28 | 7.80 | 200/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| 4 | ferro_cogs | heuristic | 初期位置入替 | 200 | 69.5% | [63.1, 75.9] | 科48 経3 VP149 | 10.00 | 176/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| 4 | ferro_cogs | noisy-heuristic | 初期位置入替 | 200 | 52.5% | [45.6, 59.4] | 陥24 科93 経11 VP72 | 9.10 | 200/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| 5 | astral_sanctuary | heuristic | 通常 | 200 | 37.5% | [30.8, 44.2] | 科45 経135 VP20 | 9.10 | 195/200 | 共有乱数・塩あり | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| 5 | astral_sanctuary | noisy-heuristic | 通常 | 200 | 64.0% | [57.3, 70.7] | 陥34 科104 経49 VP13 | 8.44 | 200/200 | 共有乱数・塩あり | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| 5 | astral_sanctuary | heuristic | 初期位置入替 | 200 | 39.5% | [32.7, 46.3] | 科40 経142 VP18 | 9.12 | 200/200 | 共有乱数・塩あり | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| 5 | astral_sanctuary | noisy-heuristic | 初期位置入替 | 200 | 59.5% | [52.7, 66.3] | 陥37 科83 経63 VP17 | 8.45 | 200/200 | 共有乱数・塩あり | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| 5 | spore_veins | heuristic | 通常 | 200 | 70.0% | [63.6, 76.4] | 陥30 科33 経87 VP50 | 8.89 | 197/200 | 共有乱数・塩あり | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| 5 | spore_veins | noisy-heuristic | 通常 | 200 | 65.0% | [58.4, 71.6] | 陥65 科69 経41 VP25 | 7.79 | 200/200 | 共有乱数・塩あり | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| 5 | spore_veins | heuristic | 初期位置入替 | 200 | 70.5% | [64.2, 76.8] | 陥26 科33 経80 VP61 | 8.95 | 198/200 | 共有乱数・塩あり | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| 5 | spore_veins | noisy-heuristic | 初期位置入替 | 200 | 61.0% | [54.2, 67.8] | 陥75 科76 経30 VP19 | 7.58 | 200/200 | 共有乱数・塩あり | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| 5 | ferro_cogs | heuristic | 通常 | 200 | 38.0% | [31.3, 44.7] | 科98 経6 VP96 | 9.87 | 199/200 | 共有乱数・塩あり | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| 5 | ferro_cogs | noisy-heuristic | 通常 | 200 | 50.0% | [43.1, 56.9] | 陥24 科80 経22 VP74 | 9.15 | 200/200 | 共有乱数・塩あり | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| 5 | ferro_cogs | heuristic | 初期位置入替 | 200 | 34.5% | [27.9, 41.1] | 陥1 科90 経3 VP106 | 9.89 | 200/200 | 共有乱数・塩あり | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| 5 | ferro_cogs | noisy-heuristic | 初期位置入替 | 200 | 52.5% | [45.6, 59.4] | 陥27 科95 経11 VP67 | 9.01 | 200/200 | 共有乱数・塩あり | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| 6 | astral_sanctuary | noisy-heuristic | 通常（戦支度0） | 400 | 55.5% | [50.6, 60.4] | 陥56 科199 経111 VP34 | 8.65 | 400/400 | 共有乱数 | 20411000〜20411399 | `observation_only_fog_on` | d390805 |
| 6 | astral_sanctuary | noisy-heuristic | 通常（お題なし） | 400 | 58.5% | [53.7, 63.3] | 陥64 科200 経104 VP32 | 8.52 | 400/400 | 共有乱数 | 20411000〜20411399 | `observation_only_fog_on` | d390805 |
| 6 | astral_sanctuary | noisy-heuristic | 通常（戦支度0・お題なし） | 400 | 56.6% | [51.8, 61.5] | 陥59 科217 経91 VP32 分1 | 8.65 | 400/400 | 共有乱数 | 20411000〜20411399 | `observation_only_fog_on` | d390805 |
| 6 | spore_veins | noisy-heuristic | 通常（戦支度0） | 400 | 46.8% | [41.9, 51.6] | 陥51 科182 経126 VP41 | 8.84 | 400/400 | 共有乱数 | 20411000〜20411399 | `observation_only_fog_on` | d390805 |
| 6 | spore_veins | noisy-heuristic | 通常（お題なし） | 400 | 58.3% | [53.4, 63.1] | 陥129 科143 経78 VP50 | 7.83 | 400/400 | 共有乱数 | 20411000〜20411399 | `observation_only_fog_on` | d390805 |
| 6 | spore_veins | noisy-heuristic | 通常（戦支度0・お題なし） | 400 | 48.3% | [43.3, 53.2] | 陥57 科185 経101 VP57 | 8.69 | 400/400 | 共有乱数 | 20411000〜20411399 | `observation_only_fog_on` | d390805 |
| 6 | ferro_cogs | noisy-heuristic | 通常（戦支度0） | 400 | 45.5% | [40.6, 50.4] | 陥45 科183 経18 VP154 | 9.15 | 400/400 | 共有乱数 | 20411000〜20411399 | `observation_only_fog_on` | d390805 |
| 6 | ferro_cogs | noisy-heuristic | 通常（お題なし） | 400 | 46.4% | [41.5, 51.3] | 陥50 科187 経34 VP128 分1 | 9.14 | 400/400 | 共有乱数 | 20411000〜20411399 | `observation_only_fog_on` | d390805 |
| 6 | ferro_cogs | noisy-heuristic | 通常（戦支度0・お題なし） | 400 | 47.6% | [42.7, 52.5] | 陥35 科205 経37 VP122 分1 | 9.31 | 400/400 | 共有乱数 | 20411000〜20411399 | `observation_only_fog_on` | d390805 |
