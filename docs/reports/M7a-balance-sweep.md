# M7a ルール値比較つきモンテカルロ探索 掃引レポート

## 前提

このレポートは `src/sim/` のオフライン探索シミュレータ（M7a）が実測した、ルール値掃引の比較である。`DEFAULT_RULE_CONFIG` は変更していない。

### 探索エンジンと情報前提（InfoRegime）

| 探索エンジン | 情報前提 (infoRegime) | 霧設定 (fogEnabled) | 局数/条件 |
| --- | --- | --- | ---: |
| mcts-fullinfo（UCT-MCTS、A・B とも） | 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog） | fogEnabled=true | 4 |
| noisy-heuristic（観測射影の上位 5 手を Softmax サンプリング、A・B とも） | 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | 24 |

- 全情報 MCTS（霧無視・EngineState 直接探索）: 霧設定（fogEnabled）に関わらず EngineState をそのまま探索する。相手の位置・経済も見えるため、霧の下では実際のプレイヤーが使えない情報を使う。
- 観測のみ（霧あり遵守・非チート）: fogEnabled=true のとき観測射影だけで判断する。
- 観測のみ（霧なし公開盤面）: fogEnabled=false の公開盤面で観測射影を使う（今回の掃引条件はすべて fogEnabled=true なので該当しない）。

### 注意

- 霧無視の MCTS（全情報 MCTS（霧無視・EngineState 直接探索））で見つかった勝ち筋が、霧あり観測探索（観測のみ（霧あり遵守・非チート））でも再現するとは限らない。両者の差は「霧がなければ使える情報」の差を含むので、全情報側の結果をそのまま霧ありのバランス根拠にしない。
- 局数が少ないため、勝率差は統計的に有意とは言えない。傾向の確認と注目局の抽出に使う。
- 各エンジンは A・B とも同じ方針（ミラー）で、A 勝率は先手有利とルール値の影響が混ざる。同一シード群を全条件で共有する。

### 実行条件

- 盤面: grid7x7_hex（49 マス・陸 38・資源 6・遺跡 3）
- 条件グループ: all（baseline, resource-bonus-1, resource-bonus-0, ruins-treasury-only, ruins-science-only, ruins-none, econ-treasury-48, econ-treasury-60, econ-tiles-12, econ-tiles-16）
- シード群: 20261205 から連番（mcts-fullinfo 4 局・noisy-heuristic 24 局）
- MCTS: 1 手あたり 40 イテレーション・ロールアウト最大 48 手
- 所要時間: 39.9 秒

## 比較表: resource — 全情報 MCTS（霧無視・EngineState 直接探索）（fogEnabled=true）

情報前提 (infoRegime): full_info_ignores_fog ／ 霧設定: fogEnabled=true。先頭行が基準。

| 情報前提 (infoRegime) | 霧設定 (fogEnabled) | 条件 | 局数 | A勝率 | B勝率 | 分 | 勝利理由内訳 | 平均ターン(最短) | 平均VP A/B(差A−B) | 中世解禁率 | 戦闘/航海/内政解禁率 | 施設 | 徴兵 | 不発 | 追加研究 | 遺跡探索 |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog） | fogEnabled=true | baseline（基準（現行 DEFAULT_RULE_CONFIG）） | 4 | 75%（3） | 25%（1） | 0 | ScienceVictory:3 / EconomicVictory:1 | 4.0（4） | 68.5 / 56.8（+11.8） | 38% | 38% / 13% / 38% | 3.3 | 0.8 | 0.0 | 4.5 | 0.5 |
| 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog） | fogEnabled=true | resource-bonus-1（資源資金ボーナス +1） | 4 | 50%（2） | 50%（2） | 0 | ScienceVictory:4 | 4.0（4） | 71.5 / 61.0（+10.5） | 50% | 75% / 13% / 75% | 4.8 | 1.5 | 0.0 | 4.0 | 1.3 |
| 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog） | fogEnabled=true | resource-bonus-0（資源資金ボーナス 0） | 4 | 100%（4） | 0%（0） | 0 | ScienceVictory:4 | 4.5（4） | 59.5 / 60.8（-1.3） | 50% | 38% / 13% / 50% | 3.0 | 1.0 | 0.0 | 3.8 | 0.8 |

## 比較表: ruins — 全情報 MCTS（霧無視・EngineState 直接探索）（fogEnabled=true）

情報前提 (infoRegime): full_info_ignores_fog ／ 霧設定: fogEnabled=true。先頭行が基準。

| 情報前提 (infoRegime) | 霧設定 (fogEnabled) | 条件 | 局数 | A勝率 | B勝率 | 分 | 勝利理由内訳 | 平均ターン(最短) | 平均VP A/B(差A−B) | 中世解禁率 | 戦闘/航海/内政解禁率 | 施設 | 徴兵 | 不発 | 追加研究 | 遺跡探索 |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog） | fogEnabled=true | baseline（基準（現行 DEFAULT_RULE_CONFIG）） | 4 | 75%（3） | 25%（1） | 0 | ScienceVictory:3 / EconomicVictory:1 | 4.0（4） | 68.5 / 56.8（+11.8） | 38% | 38% / 13% / 38% | 3.3 | 0.8 | 0.0 | 4.5 | 0.5 |
| 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog） | fogEnabled=true | ruins-treasury-only（遺跡 資金のみ） | 4 | 75%（3） | 25%（1） | 0 | EconomicVictory:2 / ScienceVictory:2 | 4.0（4） | 82.8 / 54.0（+28.8） | 25% | 38% / 50% / 13% | 3.3 | 0.8 | 0.0 | 3.3 | 0.5 |
| 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog） | fogEnabled=true | ruins-science-only（遺跡 科学のみ） | 4 | 75%（3） | 25%（1） | 0 | ScienceVictory:3 / EconomicVictory:1 | 4.0（4） | 71.0 / 56.5（+14.5） | 38% | 38% / 25% / 50% | 3.0 | 1.5 | 0.0 | 3.5 | 1.5 |
| 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog） | fogEnabled=true | ruins-none（遺跡 報酬なし） | 4 | 100%（4） | 0%（0） | 0 | ScienceVictory:3 / EconomicVictory:1 | 4.3（3） | 65.3 / 62.3（+3.0） | 38% | 50% / 13% / 38% | 3.5 | 1.8 | 0.0 | 3.3 | 0.5 |

## 比較表: econ-treasury — 全情報 MCTS（霧無視・EngineState 直接探索）（fogEnabled=true）

情報前提 (infoRegime): full_info_ignores_fog ／ 霧設定: fogEnabled=true。先頭行が基準。

| 情報前提 (infoRegime) | 霧設定 (fogEnabled) | 条件 | 局数 | A勝率 | B勝率 | 分 | 勝利理由内訳 | 平均ターン(最短) | 平均VP A/B(差A−B) | 中世解禁率 | 戦闘/航海/内政解禁率 | 施設 | 徴兵 | 不発 | 追加研究 | 遺跡探索 |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog） | fogEnabled=true | baseline（基準（現行 DEFAULT_RULE_CONFIG）） | 4 | 75%（3） | 25%（1） | 0 | ScienceVictory:3 / EconomicVictory:1 | 4.0（4） | 68.5 / 56.8（+11.8） | 38% | 38% / 13% / 38% | 3.3 | 0.8 | 0.0 | 4.5 | 0.5 |
| 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog） | fogEnabled=true | econ-treasury-48（経済勝利 資金 48） | 4 | 75%（3） | 25%（1） | 0 | ScienceVictory:4 | 4.5（4） | 73.5 / 70.3（+3.3） | 50% | 88% / 38% / 63% | 5.5 | 1.0 | 0.0 | 5.0 | 1.3 |
| 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog） | fogEnabled=true | econ-treasury-60（経済勝利 資金 60） | 4 | 50%（2） | 50%（2） | 0 | ScienceVictory:4 | 4.5（4） | 72.5 / 76.5（-4.0） | 50% | 75% / 38% / 38% | 4.8 | 1.5 | 0.0 | 5.8 | 1.3 |

## 比較表: econ-tiles — 全情報 MCTS（霧無視・EngineState 直接探索）（fogEnabled=true）

情報前提 (infoRegime): full_info_ignores_fog ／ 霧設定: fogEnabled=true。先頭行が基準。

| 情報前提 (infoRegime) | 霧設定 (fogEnabled) | 条件 | 局数 | A勝率 | B勝率 | 分 | 勝利理由内訳 | 平均ターン(最短) | 平均VP A/B(差A−B) | 中世解禁率 | 戦闘/航海/内政解禁率 | 施設 | 徴兵 | 不発 | 追加研究 | 遺跡探索 |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog） | fogEnabled=true | baseline（基準（現行 DEFAULT_RULE_CONFIG）） | 4 | 75%（3） | 25%（1） | 0 | ScienceVictory:3 / EconomicVictory:1 | 4.0（4） | 68.5 / 56.8（+11.8） | 38% | 38% / 13% / 38% | 3.3 | 0.8 | 0.0 | 4.5 | 0.5 |
| 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog） | fogEnabled=true | econ-tiles-12（経済勝利 接続 12 マス（陸 32%）） | 4 | 50%（2） | 50%（2） | 0 | ScienceVictory:4 | 4.3（4） | 69.0 / 66.0（+3.0） | 50% | 88% / 25% / 50% | 3.8 | 1.3 | 0.0 | 5.5 | 1.0 |
| 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog） | fogEnabled=true | econ-tiles-16（経済勝利 接続 16 マス（陸 42%）） | 4 | 50%（2） | 50%（2） | 0 | ScienceVictory:4 | 4.3（4） | 69.0 / 66.0（+3.0） | 50% | 88% / 25% / 50% | 3.8 | 1.3 | 0.0 | 5.5 | 1.0 |

## 比較表: resource — 観測のみ（霧あり遵守・非チート）（fogEnabled=true）

情報前提 (infoRegime): observation_only_fog_on ／ 霧設定: fogEnabled=true。先頭行が基準。

| 情報前提 (infoRegime) | 霧設定 (fogEnabled) | 条件 | 局数 | A勝率 | B勝率 | 分 | 勝利理由内訳 | 平均ターン(最短) | 平均VP A/B(差A−B) | 中世解禁率 | 戦闘/航海/内政解禁率 | 施設 | 徴兵 | 不発 | 追加研究 | 遺跡探索 |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | baseline（基準（現行 DEFAULT_RULE_CONFIG）） | 24 | 63%（15） | 38%（9） | 0 | ScienceVictory:20 / EconomicVictory:4 | 5.5（4） | 96.4 / 87.9（+8.5） | 42% | 98% / 88% / 90% | 8.5 | 4.2 | 0.0 | 5.1 | 1.6 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | resource-bonus-1（資源資金ボーナス +1） | 24 | 67%（16） | 33%（8） | 0 | ScienceVictory:19 / EconomicVictory:5 | 5.6（4） | 96.7 / 87.1（+9.6） | 40% | 100% / 90% / 88% | 8.4 | 4.3 | 0.0 | 5.0 | 1.6 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | resource-bonus-0（資源資金ボーナス 0） | 24 | 63%（15） | 38%（9） | 0 | ScienceVictory:19 / EconomicVictory:5 | 5.5（4） | 96.7 / 86.8（+9.9） | 40% | 100% / 90% / 85% | 8.7 | 3.9 | 0.0 | 4.8 | 1.5 |

## 比較表: ruins — 観測のみ（霧あり遵守・非チート）（fogEnabled=true）

情報前提 (infoRegime): observation_only_fog_on ／ 霧設定: fogEnabled=true。先頭行が基準。

| 情報前提 (infoRegime) | 霧設定 (fogEnabled) | 条件 | 局数 | A勝率 | B勝率 | 分 | 勝利理由内訳 | 平均ターン(最短) | 平均VP A/B(差A−B) | 中世解禁率 | 戦闘/航海/内政解禁率 | 施設 | 徴兵 | 不発 | 追加研究 | 遺跡探索 |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | baseline（基準（現行 DEFAULT_RULE_CONFIG）） | 24 | 63%（15） | 38%（9） | 0 | ScienceVictory:20 / EconomicVictory:4 | 5.5（4） | 96.4 / 87.9（+8.5） | 42% | 98% / 88% / 90% | 8.5 | 4.2 | 0.0 | 5.1 | 1.6 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | ruins-treasury-only（遺跡 資金のみ） | 24 | 67%（16） | 33%（8） | 0 | ScienceVictory:18 / EconomicVictory:6 | 6.1（5） | 108.0 / 96.7（+11.3） | 38% | 94% / 81% / 79% | 11.3 | 4.8 | 0.0 | 4.6 | 1.9 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | ruins-science-only（遺跡 科学のみ） | 24 | 54%（13） | 46%（11） | 0 | ScienceVictory:21 / EconomicVictory:3 | 5.8（4） | 103.4 / 89.4（+14.0） | 44% | 100% / 81% / 96% | 9.0 | 4.5 | 0.0 | 4.5 | 1.8 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | ruins-none（遺跡 報酬なし） | 24 | 83%（20） | 17%（4） | 0 | ScienceVictory:19 / EconomicVictory:5 | 6.2（5） | 103.6 / 96.2（+7.4） | 40% | 96% / 79% / 90% | 10.8 | 4.7 | 0.0 | 5.1 | 1.7 |

## 比較表: econ-treasury — 観測のみ（霧あり遵守・非チート）（fogEnabled=true）

情報前提 (infoRegime): observation_only_fog_on ／ 霧設定: fogEnabled=true。先頭行が基準。

| 情報前提 (infoRegime) | 霧設定 (fogEnabled) | 条件 | 局数 | A勝率 | B勝率 | 分 | 勝利理由内訳 | 平均ターン(最短) | 平均VP A/B(差A−B) | 中世解禁率 | 戦闘/航海/内政解禁率 | 施設 | 徴兵 | 不発 | 追加研究 | 遺跡探索 |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | baseline（基準（現行 DEFAULT_RULE_CONFIG）） | 24 | 63%（15） | 38%（9） | 0 | ScienceVictory:20 / EconomicVictory:4 | 5.5（4） | 96.4 / 87.9（+8.5） | 42% | 98% / 88% / 90% | 8.5 | 4.2 | 0.0 | 5.1 | 1.6 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | econ-treasury-48（経済勝利 資金 48） | 24 | 71%（17） | 29%（7） | 0 | ScienceVictory:22 / EconomicVictory:2 | 5.6（4） | 96.0 / 87.9（+8.0） | 46% | 98% / 88% / 90% | 8.5 | 4.2 | 0.0 | 5.1 | 1.6 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | econ-treasury-60（経済勝利 資金 60） | 24 | 71%（17） | 29%（7） | 0 | ScienceVictory:23 / EconomicVictory:1 | 5.7（4） | 95.8 / 88.6（+7.2） | 48% | 98% / 88% / 90% | 8.5 | 4.2 | 0.0 | 5.2 | 1.6 |

## 比較表: econ-tiles — 観測のみ（霧あり遵守・非チート）（fogEnabled=true）

情報前提 (infoRegime): observation_only_fog_on ／ 霧設定: fogEnabled=true。先頭行が基準。

| 情報前提 (infoRegime) | 霧設定 (fogEnabled) | 条件 | 局数 | A勝率 | B勝率 | 分 | 勝利理由内訳 | 平均ターン(最短) | 平均VP A/B(差A−B) | 中世解禁率 | 戦闘/航海/内政解禁率 | 施設 | 徴兵 | 不発 | 追加研究 | 遺跡探索 |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | baseline（基準（現行 DEFAULT_RULE_CONFIG）） | 24 | 63%（15） | 38%（9） | 0 | ScienceVictory:20 / EconomicVictory:4 | 5.5（4） | 96.4 / 87.9（+8.5） | 42% | 98% / 88% / 90% | 8.5 | 4.2 | 0.0 | 5.1 | 1.6 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | econ-tiles-12（経済勝利 接続 12 マス（陸 32%）） | 24 | 67%（16） | 33%（8） | 0 | ScienceVictory:24 | 5.7（4） | 95.8 / 88.5（+7.2） | 50% | 98% / 88% / 90% | 8.5 | 4.2 | 0.0 | 5.2 | 1.6 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | econ-tiles-16（経済勝利 接続 16 マス（陸 42%）） | 24 | 67%（16） | 33%（8） | 0 | ScienceVictory:24 | 5.7（4） | 95.8 / 88.5（+7.2） | 50% | 98% / 88% / 90% | 8.5 | 4.2 | 0.0 | 5.2 | 1.6 |

## 比較表（基準との差分）— 全情報 MCTS（霧無視・EngineState 直接探索）（fogEnabled=true）

情報前提 (infoRegime): full_info_ignores_fog ／ 霧設定: fogEnabled=true。差は「条件 − 基準」。

| 情報前提 (infoRegime) | 霧設定 (fogEnabled) | 条件 | A勝率差(pt) | 引分率差(pt) | 平均ターン差 | 平均VP差(A−B)の差 | 不発差 |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog） | fogEnabled=true | resource-bonus-1 | -25.0 | +0.0 | +0.0 | -1.3 | +0.0 |
| 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog） | fogEnabled=true | resource-bonus-0 | +25.0 | +0.0 | +0.5 | -13.0 | +0.0 |
| 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog） | fogEnabled=true | ruins-treasury-only | +0.0 | +0.0 | +0.0 | +17.0 | +0.0 |
| 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog） | fogEnabled=true | ruins-science-only | +0.0 | +0.0 | +0.0 | +2.8 | +0.0 |
| 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog） | fogEnabled=true | ruins-none | +25.0 | +0.0 | +0.3 | -8.8 | +0.0 |
| 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog） | fogEnabled=true | econ-treasury-48 | +0.0 | +0.0 | +0.5 | -8.5 | +0.0 |
| 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog） | fogEnabled=true | econ-treasury-60 | -25.0 | +0.0 | +0.5 | -15.8 | +0.0 |
| 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog） | fogEnabled=true | econ-tiles-12 | -25.0 | +0.0 | +0.3 | -8.8 | +0.0 |
| 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog） | fogEnabled=true | econ-tiles-16 | -25.0 | +0.0 | +0.3 | -8.8 | +0.0 |

## 比較表（基準との差分）— 観測のみ（霧あり遵守・非チート）（fogEnabled=true）

情報前提 (infoRegime): observation_only_fog_on ／ 霧設定: fogEnabled=true。差は「条件 − 基準」。

| 情報前提 (infoRegime) | 霧設定 (fogEnabled) | 条件 | A勝率差(pt) | 引分率差(pt) | 平均ターン差 | 平均VP差(A−B)の差 | 不発差 |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | resource-bonus-1 | +4.2 | +0.0 | +0.0 | +1.1 | +0.0 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | resource-bonus-0 | +0.0 | +0.0 | +0.0 | +1.5 | +0.0 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | ruins-treasury-only | +4.2 | +0.0 | +0.5 | +2.8 | +0.0 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | ruins-science-only | -8.3 | +0.0 | +0.3 | +5.5 | +0.0 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | ruins-none | +20.8 | +0.0 | +0.7 | -1.0 | +0.0 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | econ-treasury-48 | +8.3 | +0.0 | +0.1 | -0.4 | +0.0 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | econ-treasury-60 | +8.3 | +0.0 | +0.1 | -1.3 | +0.0 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | econ-tiles-12 | +4.2 | +0.0 | +0.1 | -1.3 | +0.0 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | econ-tiles-16 | +4.2 | +0.0 | +0.1 | -1.3 | +0.0 |

## 注目リプレイ

各条件・各情報前提の最短勝利局・最大 VP 差局・少数勝利種別局。すべてに情報前提（全情報 MCTS（霧無視・EngineState 直接探索） / 観測のみ（霧あり遵守・非チート））と fogEnabled を併記する。

### baseline — 最短勝利局（4 ターン）［全情報 MCTS（霧無視・EngineState 直接探索）・fogEnabled=true］

- variantId: `baseline`
- configOverrides: `{}`
- fogEnabled: true
- infoRegime: 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog）
- seed: 20261205（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=ScienceVictory / 4 ターン / VP A 64 : B 53
- コマンド列抜粋（先頭 12 / 全 26 件）: A1→1 → 手番終了 → B1→43 → 手番終了 → 追加研究 → 技術:Navigation → A0→2 → A1→8 → A1→7 → 手番終了 → 遺跡報酬#0 → B1→44 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant baseline --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 40 --rollout-steps 48`

### baseline — 最大 VP 差局（|A−B| = 40）［全情報 MCTS（霧無視・EngineState 直接探索）・fogEnabled=true］

- variantId: `baseline`
- configOverrides: `{}`
- fogEnabled: true
- infoRegime: 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog）
- seed: 20261208（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 4 ターン / VP A 90 : B 50
- コマンド列抜粋（先頭 12 / 全 21 件）: A0→4 → A1→9 → A1→8 → 手番終了 → B1→43 → 手番終了 → A1建設:Economic → A0→5 → A0→12 → 手番終了 → 手番終了 → 追加研究 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant baseline --seed 20261208 --mcts-games 1 --noisy-games 0 --iterations 40 --rollout-steps 48`

### baseline — 少数勝利種別局（EconomicVictory・1 局）［全情報 MCTS（霧無視・EngineState 直接探索）・fogEnabled=true］

- variantId: `baseline`
- configOverrides: `{}`
- fogEnabled: true
- infoRegime: 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog）
- seed: 20261208（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 4 ターン / VP A 90 : B 50
- コマンド列抜粋（先頭 12 / 全 21 件）: A0→4 → A1→9 → A1→8 → 手番終了 → B1→43 → 手番終了 → A1建設:Economic → A0→5 → A0→12 → 手番終了 → 手番終了 → 追加研究 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant baseline --seed 20261208 --mcts-games 1 --noisy-games 0 --iterations 40 --rollout-steps 48`

### resource-bonus-1 — 最短勝利局（4 ターン）［全情報 MCTS（霧無視・EngineState 直接探索）・fogEnabled=true］

- variantId: `resource-bonus-1`
- configOverrides: `{"resourceBonusTreasury":1,"resourceEnclaveBonusTreasury":1}`
- fogEnabled: true
- infoRegime: 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog）
- seed: 20261205（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=ScienceVictory / 4 ターン / VP A 59 : B 52
- コマンド列抜粋（先頭 12 / 全 27 件）: A1→1 → A0→9 → 手番終了 → B1→43 → 手番終了 → A0→2 → A1建設:Science → A0→3 → 手番終了 → B0建設:Science → 手番終了 → A0建設:Science → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant resource-bonus-1 --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 40 --rollout-steps 48`

### resource-bonus-1 — 最大 VP 差局（|A−B| = 21）［全情報 MCTS（霧無視・EngineState 直接探索）・fogEnabled=true］

- variantId: `resource-bonus-1`
- configOverrides: `{"resourceBonusTreasury":1,"resourceEnclaveBonusTreasury":1}`
- fogEnabled: true
- infoRegime: 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog）
- seed: 20261208（盤面 grid7x7_hex）
- 結果: winner=WinnerB / victoryReason=ScienceVictory / 4 ターン / VP A 82 : B 61
- コマンド列抜粋（先頭 12 / 全 37 件）: A0→4 → A1→9 → A1→17 → 手番終了 → B1→43 → 手番終了 → A1→18 → A0→11 → 徴兵@2 → 手番終了 → B1→42 → B0建設:Science → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant resource-bonus-1 --seed 20261208 --mcts-games 1 --noisy-games 0 --iterations 40 --rollout-steps 48`

### resource-bonus-0 — 最短勝利局（4 ターン）［全情報 MCTS（霧無視・EngineState 直接探索）・fogEnabled=true］

- variantId: `resource-bonus-0`
- configOverrides: `{"resourceBonusTreasury":0,"resourceEnclaveBonusTreasury":0}`
- fogEnabled: true
- infoRegime: 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog）
- seed: 20261207（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=ScienceVictory / 4 ターン / VP A 63 : B 46
- コマンド列抜粋（先頭 12 / 全 36 件）: A1→1 → A0→2 → A0→8 → A1→7 → 手番終了 → 遺跡報酬#0 → B0→37 → B1→43 → B0→44 → 手番終了 → A1建設:Science → A0→9 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant resource-bonus-0 --seed 20261207 --mcts-games 1 --noisy-games 0 --iterations 40 --rollout-steps 48`

### resource-bonus-0 — 最大 VP 差局（|A−B| = 26）［全情報 MCTS（霧無視・EngineState 直接探索）・fogEnabled=true］

- variantId: `resource-bonus-0`
- configOverrides: `{"resourceBonusTreasury":0,"resourceEnclaveBonusTreasury":0}`
- fogEnabled: true
- infoRegime: 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog）
- seed: 20261206（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=ScienceVictory / 5 ターン / VP A 56 : B 82
- コマンド列抜粋（先頭 12 / 全 36 件）: 手番終了 → B0→37 → B0→36 → B1→37 → B1→30 → 手番終了 → A1→1 → 手番終了 → 徴兵@37 → B0→44 → B1→31 → B0→43 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant resource-bonus-0 --seed 20261206 --mcts-games 1 --noisy-games 0 --iterations 40 --rollout-steps 48`

### ruins-treasury-only — 最短勝利局（4 ターン）［全情報 MCTS（霧無視・EngineState 直接探索）・fogEnabled=true］

- variantId: `ruins-treasury-only`
- configOverrides: `{"ruinsExploreTreasury":4,"ruinsExploreScience":0}`
- fogEnabled: true
- infoRegime: 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog）
- seed: 20261205（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=ScienceVictory / 4 ターン / VP A 63 : B 57
- コマンド列抜粋（先頭 12 / 全 28 件）: A0→4 → A0→5 → A1→8 → A1→1 → 手番終了 → B0→37 → B1→43 → 手番終了 → A0→11 → A1建設:Economic → A0→4 → 手番終了 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant ruins-treasury-only --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 40 --rollout-steps 48`

### ruins-treasury-only — 最大 VP 差局（|A−B| = 40）［全情報 MCTS（霧無視・EngineState 直接探索）・fogEnabled=true］

- variantId: `ruins-treasury-only`
- configOverrides: `{"ruinsExploreTreasury":4,"ruinsExploreScience":0}`
- fogEnabled: true
- infoRegime: 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog）
- seed: 20261207（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 4 ターン / VP A 87 : B 47
- コマンド列抜粋（先頭 12 / 全 23 件）: A1→9 → A0→4 → A1→17 → 手番終了 → B0→37 → B0→30 → B1→37 → 手番終了 → 徴兵@2 → A0→11 → A1→18 → A0→5 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant ruins-treasury-only --seed 20261207 --mcts-games 1 --noisy-games 0 --iterations 40 --rollout-steps 48`

### ruins-treasury-only — 少数勝利種別局（EconomicVictory・2 局）［全情報 MCTS（霧無視・EngineState 直接探索）・fogEnabled=true］

- variantId: `ruins-treasury-only`
- configOverrides: `{"ruinsExploreTreasury":4,"ruinsExploreScience":0}`
- fogEnabled: true
- infoRegime: 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog）
- seed: 20261206（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 4 ターン / VP A 99 : B 64
- コマンド列抜粋（先頭 12 / 全 36 件）: A0→9 → A1→3 → A0→8 → A1→4 → 手番終了 → B0→37 → B1→45 → B1→46 → B0→36 → 手番終了 → A0建設:Science → A1→11 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant ruins-treasury-only --seed 20261206 --mcts-games 1 --noisy-games 0 --iterations 40 --rollout-steps 48`

### ruins-science-only — 最短勝利局（4 ターン）［全情報 MCTS（霧無視・EngineState 直接探索）・fogEnabled=true］

- variantId: `ruins-science-only`
- configOverrides: `{"ruinsExploreTreasury":0,"ruinsExploreScience":4}`
- fogEnabled: true
- infoRegime: 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog）
- seed: 20261205（盤面 grid7x7_hex）
- 結果: winner=WinnerB / victoryReason=ScienceVictory / 4 ターン / VP A 69 : B 60
- コマンド列抜粋（先頭 12 / 全 33 件）: 手番終了 → B1→36 → B1→43 → B0→44 → B0→36 → 手番終了 → A0建設:Science → A1→1 → 手番終了 → B0建設:Science → B1→35 → 手番終了 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant ruins-science-only --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 40 --rollout-steps 48`

### ruins-science-only — 最大 VP 差局（|A−B| = 59）［全情報 MCTS（霧無視・EngineState 直接探索）・fogEnabled=true］

- variantId: `ruins-science-only`
- configOverrides: `{"ruinsExploreTreasury":0,"ruinsExploreScience":4}`
- fogEnabled: true
- infoRegime: 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog）
- seed: 20261206（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 4 ターン / VP A 101 : B 42
- コマンド列抜粋（先頭 12 / 全 28 件）: A0→9 → A1→1 → A0→17 → 手番終了 → 手番終了 → A0→9 → 徴兵@3 → A1→0 → A0→8 → A1→7 → 手番終了 → 遺跡報酬#0 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant ruins-science-only --seed 20261206 --mcts-games 1 --noisy-games 0 --iterations 40 --rollout-steps 48`

### ruins-science-only — 少数勝利種別局（EconomicVictory・1 局）［全情報 MCTS（霧無視・EngineState 直接探索）・fogEnabled=true］

- variantId: `ruins-science-only`
- configOverrides: `{"ruinsExploreTreasury":0,"ruinsExploreScience":4}`
- fogEnabled: true
- infoRegime: 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog）
- seed: 20261206（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 4 ターン / VP A 101 : B 42
- コマンド列抜粋（先頭 12 / 全 28 件）: A0→9 → A1→1 → A0→17 → 手番終了 → 手番終了 → A0→9 → 徴兵@3 → A1→0 → A0→8 → A1→7 → 手番終了 → 遺跡報酬#0 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant ruins-science-only --seed 20261206 --mcts-games 1 --noisy-games 0 --iterations 40 --rollout-steps 48`

### ruins-none — 最短勝利局（3 ターン）［全情報 MCTS（霧無視・EngineState 直接探索）・fogEnabled=true］

- variantId: `ruins-none`
- configOverrides: `{"ruinsExploreTreasury":0,"ruinsExploreScience":0}`
- fogEnabled: true
- infoRegime: 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog）
- seed: 20261208（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 3 ターン / VP A 78 : B 53
- コマンド列抜粋（先頭 12 / 全 22 件）: A1→1 → A1→8 → A0→9 → A0→16 → 手番終了 → B0→37 → B0→30 → B1→36 → B1→43 → 手番終了 → A1→7 → A0→9 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant ruins-none --seed 20261208 --mcts-games 1 --noisy-games 0 --iterations 40 --rollout-steps 48`

### ruins-none — 最大 VP 差局（|A−B| = 25）［全情報 MCTS（霧無視・EngineState 直接探索）・fogEnabled=true］

- variantId: `ruins-none`
- configOverrides: `{"ruinsExploreTreasury":0,"ruinsExploreScience":0}`
- fogEnabled: true
- infoRegime: 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog）
- seed: 20261208（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 3 ターン / VP A 78 : B 53
- コマンド列抜粋（先頭 12 / 全 22 件）: A1→1 → A1→8 → A0→9 → A0→16 → 手番終了 → B0→37 → B0→30 → B1→36 → B1→43 → 手番終了 → A1→7 → A0→9 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant ruins-none --seed 20261208 --mcts-games 1 --noisy-games 0 --iterations 40 --rollout-steps 48`

### ruins-none — 少数勝利種別局（EconomicVictory・1 局）［全情報 MCTS（霧無視・EngineState 直接探索）・fogEnabled=true］

- variantId: `ruins-none`
- configOverrides: `{"ruinsExploreTreasury":0,"ruinsExploreScience":0}`
- fogEnabled: true
- infoRegime: 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog）
- seed: 20261208（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 3 ターン / VP A 78 : B 53
- コマンド列抜粋（先頭 12 / 全 22 件）: A1→1 → A1→8 → A0→9 → A0→16 → 手番終了 → B0→37 → B0→30 → B1→36 → B1→43 → 手番終了 → A1→7 → A0→9 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant ruins-none --seed 20261208 --mcts-games 1 --noisy-games 0 --iterations 40 --rollout-steps 48`

### econ-treasury-48 — 最短勝利局（4 ターン）［全情報 MCTS（霧無視・EngineState 直接探索）・fogEnabled=true］

- variantId: `econ-treasury-48`
- configOverrides: `{"economicVictoryTreasury":48}`
- fogEnabled: true
- infoRegime: 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog）
- seed: 20261206（盤面 grid7x7_hex）
- 結果: winner=WinnerB / victoryReason=ScienceVictory / 4 ターン / VP A 80 : B 64
- コマンド列抜粋（先頭 12 / 全 39 件）: A1→1 → 手番終了 → B1→43 → 手番終了 → 徴兵@9 → A1→2 → A0→4 → A1→8 → A0→5 → 手番終了 → 徴兵@37 → B1→42 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant econ-treasury-48 --seed 20261206 --mcts-games 1 --noisy-games 0 --iterations 40 --rollout-steps 48`

### econ-treasury-48 — 最大 VP 差局（|A−B| = 32）［全情報 MCTS（霧無視・EngineState 直接探索）・fogEnabled=true］

- variantId: `econ-treasury-48`
- configOverrides: `{"economicVictoryTreasury":48}`
- fogEnabled: true
- infoRegime: 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog）
- seed: 20261207（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=ScienceVictory / 5 ターン / VP A 55 : B 87
- コマンド列抜粋（先頭 12 / 全 35 件）: 手番終了 → B1→43 → 手番終了 → A1→8 → A1→1 → 手番終了 → B1建設:Economic → 手番終了 → A1建設:Science → A0建設:Economic → 手番終了 → 追加研究 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant econ-treasury-48 --seed 20261207 --mcts-games 1 --noisy-games 0 --iterations 40 --rollout-steps 48`

### econ-treasury-60 — 最短勝利局（4 ターン）［全情報 MCTS（霧無視・EngineState 直接探索）・fogEnabled=true］

- variantId: `econ-treasury-60`
- configOverrides: `{"economicVictoryTreasury":60}`
- fogEnabled: true
- infoRegime: 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog）
- seed: 20261205（盤面 grid7x7_hex）
- 結果: winner=WinnerB / victoryReason=ScienceVictory / 4 ターン / VP A 79 : B 62
- コマンド列抜粋（先頭 12 / 全 29 件）: A1→1 → 手番終了 → B1→43 → 手番終了 → A1建設:Economic → A0→9 → A0→8 → 手番終了 → B1建設:Science → B0→44 → 手番終了 → 追加研究 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant econ-treasury-60 --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 40 --rollout-steps 48`

### econ-treasury-60 — 最大 VP 差局（|A−B| = 32）［全情報 MCTS（霧無視・EngineState 直接探索）・fogEnabled=true］

- variantId: `econ-treasury-60`
- configOverrides: `{"economicVictoryTreasury":60}`
- fogEnabled: true
- infoRegime: 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog）
- seed: 20261207（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=ScienceVictory / 5 ターン / VP A 55 : B 87
- コマンド列抜粋（先頭 12 / 全 35 件）: 手番終了 → B1→43 → 手番終了 → A1→8 → A1→1 → 手番終了 → B1建設:Economic → 手番終了 → A1建設:Science → A0建設:Economic → 手番終了 → 追加研究 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant econ-treasury-60 --seed 20261207 --mcts-games 1 --noisy-games 0 --iterations 40 --rollout-steps 48`

### econ-tiles-12 — 最短勝利局（4 ターン）［全情報 MCTS（霧無視・EngineState 直接探索）・fogEnabled=true］

- variantId: `econ-tiles-12`
- configOverrides: `{"economicVictoryTiles":12}`
- fogEnabled: true
- infoRegime: 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog）
- seed: 20261205（盤面 grid7x7_hex）
- 結果: winner=WinnerB / victoryReason=ScienceVictory / 4 ターン / VP A 79 : B 62
- コマンド列抜粋（先頭 12 / 全 29 件）: A1→1 → 手番終了 → B1→43 → 手番終了 → A1建設:Economic → A0→9 → A0→8 → 手番終了 → B1建設:Science → B0→44 → 手番終了 → 追加研究 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant econ-tiles-12 --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 40 --rollout-steps 48`

### econ-tiles-12 — 最大 VP 差局（|A−B| = 43）［全情報 MCTS（霧無視・EngineState 直接探索）・fogEnabled=true］

- variantId: `econ-tiles-12`
- configOverrides: `{"economicVictoryTiles":12}`
- fogEnabled: true
- infoRegime: 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog）
- seed: 20261206（盤面 grid7x7_hex）
- 結果: winner=WinnerB / victoryReason=ScienceVictory / 4 ターン / VP A 88 : B 45
- コマンド列抜粋（先頭 12 / 全 38 件）: A1→1 → 手番終了 → B1→43 → 手番終了 → 徴兵@9 → A1→2 → A0→4 → A0→5 → 手番終了 → B0→44 → B1建設:Science → 手番終了 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant econ-tiles-12 --seed 20261206 --mcts-games 1 --noisy-games 0 --iterations 40 --rollout-steps 48`

### econ-tiles-16 — 最短勝利局（4 ターン）［全情報 MCTS（霧無視・EngineState 直接探索）・fogEnabled=true］

- variantId: `econ-tiles-16`
- configOverrides: `{"economicVictoryTiles":16}`
- fogEnabled: true
- infoRegime: 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog）
- seed: 20261205（盤面 grid7x7_hex）
- 結果: winner=WinnerB / victoryReason=ScienceVictory / 4 ターン / VP A 79 : B 62
- コマンド列抜粋（先頭 12 / 全 29 件）: A1→1 → 手番終了 → B1→43 → 手番終了 → A1建設:Economic → A0→9 → A0→8 → 手番終了 → B1建設:Science → B0→44 → 手番終了 → 追加研究 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant econ-tiles-16 --seed 20261205 --mcts-games 1 --noisy-games 0 --iterations 40 --rollout-steps 48`

### econ-tiles-16 — 最大 VP 差局（|A−B| = 43）［全情報 MCTS（霧無視・EngineState 直接探索）・fogEnabled=true］

- variantId: `econ-tiles-16`
- configOverrides: `{"economicVictoryTiles":16}`
- fogEnabled: true
- infoRegime: 全情報 MCTS（霧無視・EngineState 直接探索）（full_info_ignores_fog）
- seed: 20261206（盤面 grid7x7_hex）
- 結果: winner=WinnerB / victoryReason=ScienceVictory / 4 ターン / VP A 88 : B 45
- コマンド列抜粋（先頭 12 / 全 38 件）: A1→1 → 手番終了 → B1→43 → 手番終了 → 徴兵@9 → A1→2 → A0→4 → A0→5 → 手番終了 → B0→44 → B1建設:Science → 手番終了 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant econ-tiles-16 --seed 20261206 --mcts-games 1 --noisy-games 0 --iterations 40 --rollout-steps 48`

### baseline — 最短勝利局（4 ターン）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `baseline`
- configOverrides: `{}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261226（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=ScienceVictory / 4 ターン / VP A 61 : B 60
- コマンド列抜粋（先頭 12 / 全 39 件）: A1→8 → A1→7 → A0→4 → A0→11 → 手番終了 → 遺跡報酬#0 → B1→43 → B0→37 → B1→36 → B0→31 → 手番終了 → A0建設:Science → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant baseline --seed 20261226 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### baseline — 最大 VP 差局（|A−B| = 50）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `baseline`
- configOverrides: `{}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261209（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 6 ターン / VP A 128 : B 78
- コマンド列抜粋（先頭 12 / 全 67 件）: A1→1 → A1→0 → A0→9 → A0→8 → 手番終了 → B1→43 → B1→35 → B0→46 → B0→39 → 手番終了 → 遺跡報酬#0 → A1建設:Economic → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant baseline --seed 20261209 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### baseline — 少数勝利種別局（EconomicVictory・4 局）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `baseline`
- configOverrides: `{}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261221（盤面 grid7x7_hex）
- 結果: winner=WinnerB / victoryReason=EconomicVictory / 5 ターン / VP A 111 : B 129
- コマンド列抜粋（先頭 12 / 全 63 件）: A1→1 → A1→0 → A0→4 → 手番終了 → B1→43 → B1→35 → B0→46 → B0→47 → 手番終了 → 遺跡報酬#0 → A1建設:Economic → A0→5 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant baseline --seed 20261221 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### resource-bonus-1 — 最短勝利局（4 ターン）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `resource-bonus-1`
- configOverrides: `{"resourceBonusTreasury":1,"resourceEnclaveBonusTreasury":1}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261226（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=ScienceVictory / 4 ターン / VP A 61 : B 60
- コマンド列抜粋（先頭 12 / 全 39 件）: A1→8 → A1→7 → A0→4 → A0→11 → 手番終了 → 遺跡報酬#0 → B1→43 → B0→37 → B1→36 → B0→31 → 手番終了 → A0建設:Science → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant resource-bonus-1 --seed 20261226 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### resource-bonus-1 — 最大 VP 差局（|A−B| = 47）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `resource-bonus-1`
- configOverrides: `{"resourceBonusTreasury":1,"resourceEnclaveBonusTreasury":1}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261209（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 6 ターン / VP A 125 : B 78
- コマンド列抜粋（先頭 12 / 全 67 件）: A1→1 → A1→0 → A0→9 → A0→8 → 手番終了 → B1→43 → B1→35 → B0→46 → B0→39 → 手番終了 → 遺跡報酬#0 → A1建設:Economic → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant resource-bonus-1 --seed 20261209 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### resource-bonus-1 — 少数勝利種別局（EconomicVictory・5 局）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `resource-bonus-1`
- configOverrides: `{"resourceBonusTreasury":1,"resourceEnclaveBonusTreasury":1}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261221（盤面 grid7x7_hex）
- 結果: winner=WinnerB / victoryReason=EconomicVictory / 5 ターン / VP A 109 : B 127
- コマンド列抜粋（先頭 12 / 全 63 件）: A1→1 → A1→0 → A0→4 → 手番終了 → B1→43 → B1→35 → B0→46 → B0→47 → 手番終了 → 遺跡報酬#0 → A1建設:Economic → A0→5 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant resource-bonus-1 --seed 20261221 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### resource-bonus-0 — 最短勝利局（4 ターン）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `resource-bonus-0`
- configOverrides: `{"resourceBonusTreasury":0,"resourceEnclaveBonusTreasury":0}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261226（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=ScienceVictory / 4 ターン / VP A 61 : B 60
- コマンド列抜粋（先頭 12 / 全 39 件）: A1→8 → A1→7 → A0→4 → A0→11 → 手番終了 → 遺跡報酬#0 → B1→43 → B0→37 → B1→36 → B0→31 → 手番終了 → A0建設:Science → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant resource-bonus-0 --seed 20261226 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### resource-bonus-0 — 最大 VP 差局（|A−B| = 49）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `resource-bonus-0`
- configOverrides: `{"resourceBonusTreasury":0,"resourceEnclaveBonusTreasury":0}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261205（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 6 ターン / VP A 149 : B 100
- コマンド列抜粋（先頭 12 / 全 66 件）: A1→1 → A1→7 → A0→4 → A0→11 → 手番終了 → 遺跡報酬#0 → B0→46 → B0→39 → B1→43 → B1→35 → 手番終了 → 遺跡報酬#0 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant resource-bonus-0 --seed 20261205 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### resource-bonus-0 — 少数勝利種別局（EconomicVictory・5 局）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `resource-bonus-0`
- configOverrides: `{"resourceBonusTreasury":0,"resourceEnclaveBonusTreasury":0}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261221（盤面 grid7x7_hex）
- 結果: winner=WinnerB / victoryReason=EconomicVictory / 5 ターン / VP A 104 : B 124
- コマンド列抜粋（先頭 12 / 全 62 件）: A1→1 → A1→0 → A0→4 → 手番終了 → B1→43 → B1→35 → B0→46 → B0→47 → 手番終了 → 遺跡報酬#0 → A1建設:Economic → A0→5 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant resource-bonus-0 --seed 20261221 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### ruins-treasury-only — 最短勝利局（5 ターン）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `ruins-treasury-only`
- configOverrides: `{"ruinsExploreTreasury":4,"ruinsExploreScience":0}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261206（盤面 grid7x7_hex）
- 結果: winner=WinnerB / victoryReason=ScienceVictory / 5 ターン / VP A 112 : B 57
- コマンド列抜粋（先頭 12 / 全 53 件）: A1→1 → A1→0 → A0→4 → A0→11 → 手番終了 → B1→43 → B1→35 → B0→46 → B0→47 → 手番終了 → 遺跡報酬#0 → A1建設:Economic → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant ruins-treasury-only --seed 20261206 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### ruins-treasury-only — 最大 VP 差局（|A−B| = 68）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `ruins-treasury-only`
- configOverrides: `{"ruinsExploreTreasury":4,"ruinsExploreScience":0}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261225（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 6 ターン / VP A 152 : B 84
- コマンド列抜粋（先頭 12 / 全 69 件）: A1→8 → A1→16 → A0→4 → A0→11 → 手番終了 → B1→43 → B1→35 → B0→46 → B0→39 → 手番終了 → 遺跡報酬#0 → 徴兵(配置先自動) → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant ruins-treasury-only --seed 20261225 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### ruins-treasury-only — 少数勝利種別局（EconomicVictory・6 局）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `ruins-treasury-only`
- configOverrides: `{"ruinsExploreTreasury":4,"ruinsExploreScience":0}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261209（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 5 ターン / VP A 109 : B 46
- コマンド列抜粋（先頭 12 / 全 53 件）: A1→1 → A1→0 → A0→9 → A0→8 → 手番終了 → B1→43 → B1→35 → B0→46 → B0→39 → 手番終了 → 遺跡報酬#0 → A1建設:Economic → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant ruins-treasury-only --seed 20261209 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### ruins-science-only — 最短勝利局（4 ターン）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `ruins-science-only`
- configOverrides: `{"ruinsExploreTreasury":0,"ruinsExploreScience":4}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261224（盤面 grid7x7_hex）
- 結果: winner=WinnerB / victoryReason=ScienceVictory / 4 ターン / VP A 82 : B 58
- コマンド列抜粋（先頭 12 / 全 45 件）: A1→8 → A1→7 → A0→4 → A0→11 → 手番終了 → 遺跡報酬#0 → B1→43 → B1→35 → B0→37 → B0→31 → 手番終了 → 遺跡報酬#0 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant ruins-science-only --seed 20261224 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### ruins-science-only — 最大 VP 差局（|A−B| = 43）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `ruins-science-only`
- configOverrides: `{"ruinsExploreTreasury":0,"ruinsExploreScience":4}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261207（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 6 ターン / VP A 128 : B 85
- コマンド列抜粋（先頭 12 / 全 64 件）: A1→1 → A1→7 → A0→4 → A0→5 → 手番終了 → 遺跡報酬#0 → B1→43 → B1→35 → B0→46 → B0→39 → 手番終了 → 遺跡報酬#0 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant ruins-science-only --seed 20261207 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### ruins-science-only — 少数勝利種別局（EconomicVictory・3 局）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `ruins-science-only`
- configOverrides: `{"ruinsExploreTreasury":0,"ruinsExploreScience":4}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261206（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 5 ターン / VP A 111 : B 83
- コマンド列抜粋（先頭 12 / 全 56 件）: A1→1 → A1→0 → A0→4 → A0→11 → 手番終了 → B1→43 → B1→35 → B0→46 → B0→47 → 手番終了 → 遺跡報酬#0 → A1建設:Economic → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant ruins-science-only --seed 20261206 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### ruins-none — 最短勝利局（5 ターン）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `ruins-none`
- configOverrides: `{"ruinsExploreTreasury":0,"ruinsExploreScience":0}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261206（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 5 ターン / VP A 115 : B 65
- コマンド列抜粋（先頭 12 / 全 54 件）: A1→1 → A1→0 → A0→4 → A0→11 → 手番終了 → B1→43 → B1→35 → B0→46 → B0→47 → 手番終了 → 遺跡報酬#0 → A1建設:Economic → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant ruins-none --seed 20261206 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### ruins-none — 最大 VP 差局（|A−B| = 50）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `ruins-none`
- configOverrides: `{"ruinsExploreTreasury":0,"ruinsExploreScience":0}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261206（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 5 ターン / VP A 115 : B 65
- コマンド列抜粋（先頭 12 / 全 54 件）: A1→1 → A1→0 → A0→4 → A0→11 → 手番終了 → B1→43 → B1→35 → B0→46 → B0→47 → 手番終了 → 遺跡報酬#0 → A1建設:Economic → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant ruins-none --seed 20261206 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### ruins-none — 少数勝利種別局（EconomicVictory・5 局）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `ruins-none`
- configOverrides: `{"ruinsExploreTreasury":0,"ruinsExploreScience":0}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261206（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 5 ターン / VP A 115 : B 65
- コマンド列抜粋（先頭 12 / 全 54 件）: A1→1 → A1→0 → A0→4 → A0→11 → 手番終了 → B1→43 → B1→35 → B0→46 → B0→47 → 手番終了 → 遺跡報酬#0 → A1建設:Economic → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant ruins-none --seed 20261206 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-treasury-48 — 最短勝利局（4 ターン）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-treasury-48`
- configOverrides: `{"economicVictoryTreasury":48}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261226（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=ScienceVictory / 4 ターン / VP A 61 : B 60
- コマンド列抜粋（先頭 12 / 全 39 件）: A1→8 → A1→7 → A0→4 → A0→11 → 手番終了 → 遺跡報酬#0 → B1→43 → B0→37 → B1→36 → B0→31 → 手番終了 → A0建設:Science → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant econ-treasury-48 --seed 20261226 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-treasury-48 — 最大 VP 差局（|A−B| = 50）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-treasury-48`
- configOverrides: `{"economicVictoryTreasury":48}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261209（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 6 ターン / VP A 128 : B 78
- コマンド列抜粋（先頭 12 / 全 67 件）: A1→1 → A1→0 → A0→9 → A0→8 → 手番終了 → B1→43 → B1→35 → B0→46 → B0→39 → 手番終了 → 遺跡報酬#0 → A1建設:Economic → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant econ-treasury-48 --seed 20261209 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-treasury-48 — 少数勝利種別局（EconomicVictory・2 局）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-treasury-48`
- configOverrides: `{"economicVictoryTreasury":48}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261205（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 6 ターン / VP A 148 : B 106
- コマンド列抜粋（先頭 12 / 全 67 件）: A1→1 → A1→7 → A0→4 → A0→11 → 手番終了 → 遺跡報酬#0 → B0→46 → B0→39 → B1→43 → B1→35 → 手番終了 → 遺跡報酬#0 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant econ-treasury-48 --seed 20261205 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-treasury-60 — 最短勝利局（4 ターン）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-treasury-60`
- configOverrides: `{"economicVictoryTreasury":60}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261226（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=ScienceVictory / 4 ターン / VP A 61 : B 60
- コマンド列抜粋（先頭 12 / 全 39 件）: A1→8 → A1→7 → A0→4 → A0→11 → 手番終了 → 遺跡報酬#0 → B1→43 → B0→37 → B1→36 → B0→31 → 手番終了 → A0建設:Science → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant econ-treasury-60 --seed 20261226 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-treasury-60 — 最大 VP 差局（|A−B| = 43）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-treasury-60`
- configOverrides: `{"economicVictoryTreasury":60}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261212（盤面 grid7x7_hex）
- 結果: winner=WinnerB / victoryReason=ScienceVictory / 5 ターン / VP A 108 : B 65
- コマンド列抜粋（先頭 12 / 全 53 件）: A1→8 → A1→7 → A0→9 → A0→16 → 手番終了 → 遺跡報酬#0 → B1→36 → B1→30 → B0→46 → B0→39 → 手番終了 → A1建設:Economic → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant econ-treasury-60 --seed 20261212 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-treasury-60 — 少数勝利種別局（EconomicVictory・1 局）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-treasury-60`
- configOverrides: `{"economicVictoryTreasury":60}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261205（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 6 ターン / VP A 148 : B 106
- コマンド列抜粋（先頭 12 / 全 67 件）: A1→1 → A1→7 → A0→4 → A0→11 → 手番終了 → 遺跡報酬#0 → B0→46 → B0→39 → B1→43 → B1→35 → 手番終了 → 遺跡報酬#0 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant econ-treasury-60 --seed 20261205 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-tiles-12 — 最短勝利局（4 ターン）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-tiles-12`
- configOverrides: `{"economicVictoryTiles":12}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261226（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=ScienceVictory / 4 ターン / VP A 61 : B 60
- コマンド列抜粋（先頭 12 / 全 39 件）: A1→8 → A1→7 → A0→4 → A0→11 → 手番終了 → 遺跡報酬#0 → B1→43 → B0→37 → B1→36 → B0→31 → 手番終了 → A0建設:Science → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant econ-tiles-12 --seed 20261226 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-tiles-12 — 最大 VP 差局（|A−B| = 43）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-tiles-12`
- configOverrides: `{"economicVictoryTiles":12}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261205（盤面 grid7x7_hex）
- 結果: winner=WinnerB / victoryReason=ScienceVictory / 6 ターン / VP A 148 : B 105
- コマンド列抜粋（先頭 12 / 全 70 件）: A1→1 → A1→7 → A0→4 → A0→11 → 手番終了 → 遺跡報酬#0 → B0→46 → B0→39 → B1→43 → B1→35 → 手番終了 → 遺跡報酬#0 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant econ-tiles-12 --seed 20261205 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-tiles-16 — 最短勝利局（4 ターン）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-tiles-16`
- configOverrides: `{"economicVictoryTiles":16}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261226（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=ScienceVictory / 4 ターン / VP A 61 : B 60
- コマンド列抜粋（先頭 12 / 全 39 件）: A1→8 → A1→7 → A0→4 → A0→11 → 手番終了 → 遺跡報酬#0 → B1→43 → B0→37 → B1→36 → B0→31 → 手番終了 → A0建設:Science → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant econ-tiles-16 --seed 20261226 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-tiles-16 — 最大 VP 差局（|A−B| = 43）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-tiles-16`
- configOverrides: `{"economicVictoryTiles":16}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261205（盤面 grid7x7_hex）
- 結果: winner=WinnerB / victoryReason=ScienceVictory / 6 ターン / VP A 148 : B 105
- コマンド列抜粋（先頭 12 / 全 70 件）: A1→1 → A1→7 → A0→4 → A0→11 → 手番終了 → 遺跡報酬#0 → B0→46 → B0→39 → B1→43 → B1→35 → 手番終了 → 遺跡報酬#0 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant econ-tiles-16 --seed 20261205 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`
