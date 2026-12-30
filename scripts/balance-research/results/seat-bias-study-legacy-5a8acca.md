# Issue #7 席の偏り（seat-bias-study・過去コード）

- 情報前提: `observation_only_fog_on`（全局で実測値を検査）／文明: 両席とも無印／プロファイル: balanced
- 実行コミット: 5a8acca（/tmp/issue7-legacy に git archive で展開したコード。計測スクリプトは d390805（src/ は HEAD と同一。scripts/ に未コミットの変更あり））／所要: 22.1 秒
- 決着内訳: 陥=首都陥落 科=科学 経=経済 VP=VP判定 分=引分

| # | 島 | 方針 | 盤面 | N | A席スコア | 95%CI | 決着内訳 | 平均ターン | ユニーク棋譜数 | 探索乱数・塩 | シード | 情報前提 | コミット |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 0 | astral_sanctuary | heuristic | 通常 | 40 | 10.0% | [0.6, 19.4] | 科4 経33 VP3 | 9.95 | 34/40 | 共有乱数 | 20410000〜20410039 | `observation_only_fog_on` | 5a8acca |
| 0 | spore_veins | heuristic | 通常 | 40 | 85.0% | [73.8, 96.2] | 科2 経30 VP8 | 9.40 | 37/40 | 共有乱数 | 20410000〜20410039 | `observation_only_fog_on` | 5a8acca |
| 0 | astral_sanctuary | heuristic | 通常 | 200 | 15.5% | [10.5, 20.5] | 科10 経172 VP18 | 9.84 | 123/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | 5a8acca |
| 0 | spore_veins | heuristic | 通常 | 200 | 71.0% | [64.7, 77.3] | 科11 経135 VP54 | 9.38 | 169/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | 5a8acca |
| 0 | ferro_cogs | heuristic | 通常 | 200 | 8.0% | [4.3, 11.7] | 科182 経4 VP12 分2 | 9.89 | 177/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | 5a8acca |
| 0 | astral_sanctuary | heuristic | 初期位置入替 | 200 | 4.0% | [1.3, 6.7] | 科52 経99 VP49 | 9.12 | 99/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | 5a8acca |
| 0 | spore_veins | heuristic | 初期位置入替 | 200 | 36.5% | [29.8, 43.2] | 陥5 科40 経147 VP8 | 9.21 | 166/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | 5a8acca |
| 0 | ferro_cogs | heuristic | 初期位置入替 | 200 | 97.5% | [95.3, 99.7] | 科52 VP148 | 9.99 | 148/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | 5a8acca |
| 0 | astral_sanctuary | noisy-heuristic | 通常 | 200 | 57.0% | [50.1, 63.9] | 陥24 科112 経46 VP18 | 8.81 | 200/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | 5a8acca |
| 0 | spore_veins | noisy-heuristic | 通常 | 200 | 47.0% | [40.1, 53.9] | 陥29 科93 経50 VP28 | 8.71 | 200/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | 5a8acca |
| 0 | ferro_cogs | noisy-heuristic | 通常 | 200 | 48.0% | [41.1, 54.9] | 陥15 科99 経17 VP69 | 9.41 | 200/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | 5a8acca |
| 0 | astral_sanctuary | noisy-heuristic | 初期位置入替 | 200 | 58.5% | [51.7, 65.3] | 陥34 科103 経46 VP17 | 8.60 | 200/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | 5a8acca |
| 0 | spore_veins | noisy-heuristic | 初期位置入替 | 200 | 45.5% | [38.6, 52.4] | 陥19 科92 経65 VP24 | 8.98 | 200/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | 5a8acca |
| 0 | ferro_cogs | noisy-heuristic | 初期位置入替 | 200 | 52.0% | [45.1, 58.9] | 陥16 科99 経11 VP74 | 9.33 | 200/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | 5a8acca |
