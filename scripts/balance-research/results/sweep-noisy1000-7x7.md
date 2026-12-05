# M7a ルール値比較つきモンテカルロ探索 掃引レポート

## 前提

このレポートは `src/sim/` のオフライン探索シミュレータ（M7a）が実測した、ルール値掃引の比較である。`DEFAULT_RULE_CONFIG` は変更していない。

### 探索エンジンと情報前提（InfoRegime）

| 探索エンジン | 情報前提 (infoRegime) | 霧設定 (fogEnabled) | 局数/条件 |
| --- | --- | --- | ---: |
| noisy-heuristic（観測射影の上位 5 手を Softmax サンプリング、A・B とも） | 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | 1000 |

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
- シード群: 20261205 から連番（mcts-fullinfo 0 局・noisy-heuristic 1000 局）
- MCTS: 1 手あたり 40 イテレーション・ロールアウト最大 48 手
- 所要時間: 26.5 秒

## 比較表: resource — 観測のみ（霧あり遵守・非チート）（fogEnabled=true）

情報前提 (infoRegime): observation_only_fog_on ／ 霧設定: fogEnabled=true。先頭行が基準。

| 情報前提 (infoRegime) | 霧設定 (fogEnabled) | 条件 | 局数 | A勝率 | B勝率 | 分 | 勝利理由内訳 | 平均ターン(最短) | 平均VP A/B(差A−B) | 中世解禁率 | 戦闘/航海/内政解禁率 | 施設 | 徴兵 | 不発 | 追加研究 | 遺跡探索 |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | baseline（基準（現行 DEFAULT_RULE_CONFIG）） | 1000 | 69%（687） | 31%（313） | 0 | ScienceVictory:858 / EconomicVictory:142 | 5.7（4） | 95.7 / 88.6（+7.0） | 43% | 95% / 88% / 91% | 8.9 | 4.2 | 0.0 | 4.6 | 1.5 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | resource-bonus-1（資源資金ボーナス +1） | 1000 | 70%（701） | 30%（299） | 0 | ScienceVictory:875 / EconomicVictory:125 | 5.7（4） | 94.9 / 88.6（+6.3） | 44% | 96% / 88% / 91% | 8.9 | 4.2 | 0.0 | 4.6 | 1.5 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | resource-bonus-0（資源資金ボーナス 0） | 1000 | 69%（687） | 31%（313） | 0 | ScienceVictory:886 / EconomicVictory:114 | 5.7（4） | 94.6 / 88.5（+6.1） | 44% | 96% / 89% / 91% | 8.9 | 4.1 | 0.0 | 4.5 | 1.5 |

## 比較表: ruins — 観測のみ（霧あり遵守・非チート）（fogEnabled=true）

情報前提 (infoRegime): observation_only_fog_on ／ 霧設定: fogEnabled=true。先頭行が基準。

| 情報前提 (infoRegime) | 霧設定 (fogEnabled) | 条件 | 局数 | A勝率 | B勝率 | 分 | 勝利理由内訳 | 平均ターン(最短) | 平均VP A/B(差A−B) | 中世解禁率 | 戦闘/航海/内政解禁率 | 施設 | 徴兵 | 不発 | 追加研究 | 遺跡探索 |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | baseline（基準（現行 DEFAULT_RULE_CONFIG）） | 1000 | 69%（687） | 31%（313） | 0 | ScienceVictory:858 / EconomicVictory:142 | 5.7（4） | 95.7 / 88.6（+7.0） | 43% | 95% / 88% / 91% | 8.9 | 4.2 | 0.0 | 4.6 | 1.5 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | ruins-treasury-only（遺跡 資金のみ） | 1000 | 71%（713） | 29%（287） | 0 | ScienceVictory:781 / EconomicVictory:219 | 6.0（4） | 101.3 / 94.2（+7.1） | 39% | 94% / 84% / 87% | 10.3 | 4.5 | 0.0 | 4.9 | 1.6 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | ruins-science-only（遺跡 科学のみ） | 1000 | 72%（716） | 28%（284） | 0 | ScienceVictory:848 / EconomicVictory:152 | 5.8（3） | 95.3 / 89.3（+6.1） | 42% | 96% / 86% / 90% | 8.7 | 4.2 | 0.0 | 4.3 | 1.6 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | ruins-none（遺跡 報酬なし） | 1000 | 71%（714） | 29%（286） | 0 | ScienceVictory:802 / EconomicVictory:197 / CapitalFall:1 | 6.1（4） | 100.4 / 94.4（+6.0） | 40% | 95% / 83% / 87% | 9.8 | 4.6 | 0.0 | 4.9 | 1.6 |

## 比較表: econ-treasury — 観測のみ（霧あり遵守・非チート）（fogEnabled=true）

情報前提 (infoRegime): observation_only_fog_on ／ 霧設定: fogEnabled=true。先頭行が基準。

| 情報前提 (infoRegime) | 霧設定 (fogEnabled) | 条件 | 局数 | A勝率 | B勝率 | 分 | 勝利理由内訳 | 平均ターン(最短) | 平均VP A/B(差A−B) | 中世解禁率 | 戦闘/航海/内政解禁率 | 施設 | 徴兵 | 不発 | 追加研究 | 遺跡探索 |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | baseline（基準（現行 DEFAULT_RULE_CONFIG）） | 1000 | 69%（687） | 31%（313） | 0 | ScienceVictory:858 / EconomicVictory:142 | 5.7（4） | 95.7 / 88.6（+7.0） | 43% | 95% / 88% / 91% | 8.9 | 4.2 | 0.0 | 4.6 | 1.5 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | econ-treasury-48（経済勝利 資金 48） | 1000 | 68%（677） | 32%（323） | 0 | ScienceVictory:954 / EconomicVictory:46 | 5.8（4） | 96.2 / 89.6（+6.7） | 48% | 96% / 89% / 92% | 9.1 | 4.3 | 0.0 | 4.7 | 1.5 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | econ-treasury-60（経済勝利 資金 60） | 1000 | 68%（680） | 32%（320） | 0 | ScienceVictory:986 / EconomicVictory:14 | 5.8（4） | 96.3 / 89.8（+6.4） | 49% | 96% / 90% / 92% | 9.1 | 4.3 | 0.0 | 4.7 | 1.5 |

## 比較表: econ-tiles — 観測のみ（霧あり遵守・非チート）（fogEnabled=true）

情報前提 (infoRegime): observation_only_fog_on ／ 霧設定: fogEnabled=true。先頭行が基準。

| 情報前提 (infoRegime) | 霧設定 (fogEnabled) | 条件 | 局数 | A勝率 | B勝率 | 分 | 勝利理由内訳 | 平均ターン(最短) | 平均VP A/B(差A−B) | 中世解禁率 | 戦闘/航海/内政解禁率 | 施設 | 徴兵 | 不発 | 追加研究 | 遺跡探索 |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | baseline（基準（現行 DEFAULT_RULE_CONFIG）） | 1000 | 69%（687） | 31%（313） | 0 | ScienceVictory:858 / EconomicVictory:142 | 5.7（4） | 95.7 / 88.6（+7.0） | 43% | 95% / 88% / 91% | 8.9 | 4.2 | 0.0 | 4.6 | 1.5 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | econ-tiles-12（経済勝利 接続 12 マス（陸 32%）） | 1000 | 67%（673） | 33%（327） | 0 | ScienceVictory:999 / EconomicVictory:1 | 5.8（4） | 96.2 / 89.9（+6.3） | 50% | 96% / 90% / 92% | 9.1 | 4.3 | 0.0 | 4.7 | 1.5 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | econ-tiles-16（経済勝利 接続 16 マス（陸 42%）） | 1000 | 67%（673） | 33%（327） | 0 | ScienceVictory:1000 | 5.8（4） | 96.2 / 89.9（+6.4） | 50% | 96% / 90% / 92% | 9.1 | 4.3 | 0.0 | 4.7 | 1.5 |

## 比較表（基準との差分）— 観測のみ（霧あり遵守・非チート）（fogEnabled=true）

情報前提 (infoRegime): observation_only_fog_on ／ 霧設定: fogEnabled=true。差は「条件 − 基準」。

| 情報前提 (infoRegime) | 霧設定 (fogEnabled) | 条件 | A勝率差(pt) | 引分率差(pt) | 平均ターン差 | 平均VP差(A−B)の差 | 不発差 |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | resource-bonus-1 | +1.4 | +0.0 | +0.0 | -0.7 | +0.0 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | resource-bonus-0 | +0.0 | +0.0 | +0.0 | -0.9 | +0.0 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | ruins-treasury-only | +2.6 | +0.0 | +0.3 | +0.1 | -0.0 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | ruins-science-only | +2.9 | +0.0 | +0.1 | -1.0 | -0.0 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | ruins-none | +2.7 | +0.0 | +0.4 | -1.0 | -0.0 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | econ-treasury-48 | -1.0 | +0.0 | +0.1 | -0.4 | +0.0 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | econ-treasury-60 | -0.7 | +0.0 | +0.1 | -0.6 | +0.0 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | econ-tiles-12 | -1.4 | +0.0 | +0.1 | -0.7 | +0.0 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | econ-tiles-16 | -1.4 | +0.0 | +0.1 | -0.7 | +0.0 |

## 注目リプレイ

各条件・各情報前提の最短勝利局・最大 VP 差局・少数勝利種別局。すべてに情報前提（全情報 MCTS（霧無視・EngineState 直接探索） / 観測のみ（霧あり遵守・非チート））と fogEnabled を併記する。

### baseline — 最短勝利局（4 ターン）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `baseline`
- configOverrides: `{}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261226（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=ScienceVictory / 4 ターン / VP A 61 : B 60
- コマンド列抜粋（先頭 12 / 全 39 件）: A1→8 → A1→7 → A0→4 → A0→11 → 手番終了 → 遺跡報酬#0 → B1→43 → B0→37 → B1→36 → B0→31 → 手番終了 → A0建設:Science → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant baseline --seed 20261226 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### baseline — 最大 VP 差局（|A−B| = 97）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `baseline`
- configOverrides: `{}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261676（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 8 ターン / VP A 205 : B 108
- コマンド列抜粋（先頭 12 / 全 92 件）: A1→1 → A1→7 → A0→4 → A0→5 → 手番終了 → 遺跡報酬#0 → B1→43 → B1→42 → B0→46 → B0→39 → 手番終了 → A0建設:Economic → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant baseline --seed 20261676 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### baseline — 少数勝利種別局（EconomicVictory・142 局）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `baseline`
- configOverrides: `{}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261682（盤面 grid7x7_hex）
- 結果: winner=WinnerB / victoryReason=EconomicVictory / 4 ターン / VP A 63 : B 94
- コマンド列抜粋（先頭 12 / 全 47 件）: A1→1 → A1→7 → A0→4 → A0→11 → 手番終了 → 遺跡報酬#0 → B1→43 → B1→42 → B0→46 → B0→39 → 手番終了 → 徴兵(配置先自動) → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant baseline --seed 20261682 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### resource-bonus-1 — 最短勝利局（4 ターン）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `resource-bonus-1`
- configOverrides: `{"resourceBonusTreasury":1,"resourceEnclaveBonusTreasury":1}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261226（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=ScienceVictory / 4 ターン / VP A 61 : B 60
- コマンド列抜粋（先頭 12 / 全 39 件）: A1→8 → A1→7 → A0→4 → A0→11 → 手番終了 → 遺跡報酬#0 → B1→43 → B0→37 → B1→36 → B0→31 → 手番終了 → A0建設:Science → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant resource-bonus-1 --seed 20261226 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### resource-bonus-1 — 最大 VP 差局（|A−B| = 97）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `resource-bonus-1`
- configOverrides: `{"resourceBonusTreasury":1,"resourceEnclaveBonusTreasury":1}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261676（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 8 ターン / VP A 205 : B 108
- コマンド列抜粋（先頭 12 / 全 92 件）: A1→1 → A1→7 → A0→4 → A0→5 → 手番終了 → 遺跡報酬#0 → B1→43 → B1→42 → B0→46 → B0→39 → 手番終了 → A0建設:Economic → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant resource-bonus-1 --seed 20261676 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### resource-bonus-1 — 少数勝利種別局（EconomicVictory・125 局）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `resource-bonus-1`
- configOverrides: `{"resourceBonusTreasury":1,"resourceEnclaveBonusTreasury":1}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261247（盤面 grid7x7_hex）
- 結果: winner=WinnerB / victoryReason=EconomicVictory / 4 ターン / VP A 70 : B 99
- コマンド列抜粋（先頭 12 / 全 45 件）: A1→8 → A1→16 → A0→4 → A0→11 → 手番終了 → B1→36 → B1→43 → B0→46 → B0→39 → 手番終了 → A1建設:Economic → A0→12 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant resource-bonus-1 --seed 20261247 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### resource-bonus-0 — 最短勝利局（4 ターン）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `resource-bonus-0`
- configOverrides: `{"resourceBonusTreasury":0,"resourceEnclaveBonusTreasury":0}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261226（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=ScienceVictory / 4 ターン / VP A 61 : B 60
- コマンド列抜粋（先頭 12 / 全 39 件）: A1→8 → A1→7 → A0→4 → A0→11 → 手番終了 → 遺跡報酬#0 → B1→43 → B0→37 → B1→36 → B0→31 → 手番終了 → A0建設:Science → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant resource-bonus-0 --seed 20261226 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### resource-bonus-0 — 最大 VP 差局（|A−B| = 75）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `resource-bonus-0`
- configOverrides: `{"resourceBonusTreasury":0,"resourceEnclaveBonusTreasury":0}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261374（盤面 grid7x7_hex）
- 結果: winner=WinnerB / victoryReason=ScienceVictory / 7 ターン / VP A 161 : B 86
- コマンド列抜粋（先頭 12 / 全 77 件）: A1→1 → A1→7 → A0→4 → A0→11 → 手番終了 → 遺跡報酬#0 → B1→43 → B1→42 → B0→46 → B0→39 → 手番終了 → A1建設:Economic → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant resource-bonus-0 --seed 20261374 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### resource-bonus-0 — 少数勝利種別局（EconomicVictory・114 局）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `resource-bonus-0`
- configOverrides: `{"resourceBonusTreasury":0,"resourceEnclaveBonusTreasury":0}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261221（盤面 grid7x7_hex）
- 結果: winner=WinnerB / victoryReason=EconomicVictory / 5 ターン / VP A 104 : B 124
- コマンド列抜粋（先頭 12 / 全 62 件）: A1→1 → A1→0 → A0→4 → 手番終了 → B1→43 → B1→35 → B0→46 → B0→47 → 手番終了 → 遺跡報酬#0 → A1建設:Economic → A0→5 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant resource-bonus-0 --seed 20261221 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### ruins-treasury-only — 最短勝利局（4 ターン）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `ruins-treasury-only`
- configOverrides: `{"ruinsExploreTreasury":4,"ruinsExploreScience":0}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261279（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 4 ターン / VP A 104 : B 51
- コマンド列抜粋（先頭 12 / 全 40 件）: A1→1 → A1→7 → A0→4 → A0→11 → 手番終了 → 遺跡報酬#0 → B1→36 → B1→35 → B0→46 → B0→39 → 手番終了 → 遺跡報酬#0 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant ruins-treasury-only --seed 20261279 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### ruins-treasury-only — 最大 VP 差局（|A−B| = 77）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `ruins-treasury-only`
- configOverrides: `{"ruinsExploreTreasury":4,"ruinsExploreScience":0}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261755（盤面 grid7x7_hex）
- 結果: winner=WinnerB / victoryReason=ScienceVictory / 7 ターン / VP A 146 : B 69
- コマンド列抜粋（先頭 12 / 全 93 件）: A1→1 → A1→7 → A0→4 → A0→11 → 手番終了 → 遺跡報酬#0 → B1→43 → B1→42 → B0→46 → B0→39 → 手番終了 → 徴兵(配置先自動) → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant ruins-treasury-only --seed 20261755 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### ruins-treasury-only — 少数勝利種別局（EconomicVictory・219 局）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `ruins-treasury-only`
- configOverrides: `{"ruinsExploreTreasury":4,"ruinsExploreScience":0}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261279（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 4 ターン / VP A 104 : B 51
- コマンド列抜粋（先頭 12 / 全 40 件）: A1→1 → A1→7 → A0→4 → A0→11 → 手番終了 → 遺跡報酬#0 → B1→36 → B1→35 → B0→46 → B0→39 → 手番終了 → 遺跡報酬#0 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant ruins-treasury-only --seed 20261279 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### ruins-science-only — 最短勝利局（3 ターン）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `ruins-science-only`
- configOverrides: `{"ruinsExploreTreasury":0,"ruinsExploreScience":4}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261672（盤面 grid7x7_hex）
- 結果: winner=WinnerB / victoryReason=ScienceVictory / 3 ターン / VP A 58 : B 42
- コマンド列抜粋（先頭 12 / 全 35 件）: A1→1 → A1→7 → A0→4 → A0→11 → 手番終了 → 遺跡報酬#0 → B1→43 → B1→35 → B0→46 → B0→39 → 手番終了 → 遺跡報酬#0 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant ruins-science-only --seed 20261672 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### ruins-science-only — 最大 VP 差局（|A−B| = 74）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `ruins-science-only`
- configOverrides: `{"ruinsExploreTreasury":0,"ruinsExploreScience":4}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20262112（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 7 ターン / VP A 167 : B 93
- コマンド列抜粋（先頭 12 / 全 83 件）: A1→1 → A1→8 → A0→9 → A0→17 → 手番終了 → B1→43 → B1→36 → B0→46 → B0→39 → 手番終了 → A1建設:Economic → A0→18 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant ruins-science-only --seed 20262112 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### ruins-science-only — 少数勝利種別局（EconomicVictory・152 局）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `ruins-science-only`
- configOverrides: `{"ruinsExploreTreasury":0,"ruinsExploreScience":4}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261668（盤面 grid7x7_hex）
- 結果: winner=WinnerB / victoryReason=EconomicVictory / 4 ターン / VP A 66 : B 106
- コマンド列抜粋（先頭 12 / 全 48 件）: A1→1 → A1→7 → A0→4 → A0→11 → 手番終了 → 遺跡報酬#0 → B1→36 → B1→43 → B0→46 → B0→39 → 手番終了 → 追加研究 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant ruins-science-only --seed 20261668 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### ruins-none — 最短勝利局（4 ターン）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `ruins-none`
- configOverrides: `{"ruinsExploreTreasury":0,"ruinsExploreScience":0}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261271（盤面 grid7x7_hex）
- 結果: winner=WinnerB / victoryReason=EconomicVictory / 4 ターン / VP A 60 : B 105
- コマンド列抜粋（先頭 12 / 全 50 件）: A1→1 → A1→7 → A0→4 → A0→11 → 手番終了 → 遺跡報酬#0 → B1→43 → B1→42 → B0→46 → B0→39 → 手番終了 → A1建設:Economic → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant ruins-none --seed 20261271 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### ruins-none — 最大 VP 差局（|A−B| = 103）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `ruins-none`
- configOverrides: `{"ruinsExploreTreasury":0,"ruinsExploreScience":0}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20262073（盤面 grid7x7_hex）
- 結果: winner=WinnerB / victoryReason=ScienceVictory / 8 ターン / VP A 218 : B 115
- コマンド列抜粋（先頭 12 / 全 97 件）: A0→9 → A0→16 → A1→1 → A1→7 → 手番終了 → 遺跡報酬#0 → B1→43 → B1→35 → B0→37 → B0→30 → 手番終了 → 遺跡報酬#0 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant ruins-none --seed 20262073 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### ruins-none — 少数勝利種別局（CapitalFall・1 局）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `ruins-none`
- configOverrides: `{"ruinsExploreTreasury":0,"ruinsExploreScience":0}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261755（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=CapitalFall / 4 ターン / VP A 45 : B 34
- コマンド列抜粋（先頭 12 / 全 38 件）: A1→1 → A1→7 → A0→4 → A0→11 → 手番終了 → 遺跡報酬#0 → B1→43 → B1→42 → B0→46 → B0→39 → 手番終了 → 徴兵(配置先自動) → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant ruins-none --seed 20261755 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-treasury-48 — 最短勝利局（4 ターン）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-treasury-48`
- configOverrides: `{"economicVictoryTreasury":48}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261226（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=ScienceVictory / 4 ターン / VP A 61 : B 60
- コマンド列抜粋（先頭 12 / 全 39 件）: A1→8 → A1→7 → A0→4 → A0→11 → 手番終了 → 遺跡報酬#0 → B1→43 → B0→37 → B1→36 → B0→31 → 手番終了 → A0建設:Science → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant econ-treasury-48 --seed 20261226 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-treasury-48 — 最大 VP 差局（|A−B| = 97）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-treasury-48`
- configOverrides: `{"economicVictoryTreasury":48}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261676（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 8 ターン / VP A 205 : B 108
- コマンド列抜粋（先頭 12 / 全 92 件）: A1→1 → A1→7 → A0→4 → A0→5 → 手番終了 → 遺跡報酬#0 → B1→43 → B1→42 → B0→46 → B0→39 → 手番終了 → A0建設:Economic → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant econ-treasury-48 --seed 20261676 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-treasury-48 — 少数勝利種別局（EconomicVictory・46 局）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-treasury-48`
- configOverrides: `{"economicVictoryTreasury":48}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261508（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 5 ターン / VP A 122 : B 71
- コマンド列抜粋（先頭 12 / 全 56 件）: A1→1 → A1→7 → A0→4 → A0→5 → 手番終了 → 遺跡報酬#0 → B1→43 → B1→35 → B0→46 → B0→39 → 手番終了 → 遺跡報酬#0 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant econ-treasury-48 --seed 20261508 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-treasury-60 — 最短勝利局（4 ターン）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-treasury-60`
- configOverrides: `{"economicVictoryTreasury":60}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261226（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=ScienceVictory / 4 ターン / VP A 61 : B 60
- コマンド列抜粋（先頭 12 / 全 39 件）: A1→8 → A1→7 → A0→4 → A0→11 → 手番終了 → 遺跡報酬#0 → B1→43 → B0→37 → B1→36 → B0→31 → 手番終了 → A0建設:Science → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant econ-treasury-60 --seed 20261226 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-treasury-60 — 最大 VP 差局（|A−B| = 117）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-treasury-60`
- configOverrides: `{"economicVictoryTreasury":60}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261885（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 7 ターン / VP A 188 : B 71
- コマンド列抜粋（先頭 12 / 全 79 件）: A1→8 → A1→7 → A0→9 → A0→17 → 手番終了 → 遺跡報酬#0 → B1→43 → B1→35 → B0→46 → B0→47 → 手番終了 → 遺跡報酬#0 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant econ-treasury-60 --seed 20261885 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-treasury-60 — 少数勝利種別局（EconomicVictory・14 局）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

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

### econ-tiles-12 — 最大 VP 差局（|A−B| = 122）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-tiles-12`
- configOverrides: `{"economicVictoryTiles":12}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261885（盤面 grid7x7_hex）
- 結果: winner=WinnerB / victoryReason=ScienceVictory / 7 ターン / VP A 188 : B 66
- コマンド列抜粋（先頭 12 / 全 80 件）: A1→8 → A1→7 → A0→9 → A0→17 → 手番終了 → 遺跡報酬#0 → B1→43 → B1→35 → B0→46 → B0→47 → 手番終了 → 遺跡報酬#0 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant econ-tiles-12 --seed 20261885 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-tiles-12 — 少数勝利種別局（EconomicVictory・1 局）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-tiles-12`
- configOverrides: `{"economicVictoryTiles":12}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261506（盤面 grid7x7_hex）
- 結果: winner=WinnerB / victoryReason=EconomicVictory / 5 ターン / VP A 120 : B 134
- コマンド列抜粋（先頭 12 / 全 69 件）: A1→1 → A1→7 → A0→4 → A0→11 → 手番終了 → 遺跡報酬#0 → B1→43 → B1→35 → B0→46 → B0→39 → 手番終了 → 遺跡報酬#0 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant econ-tiles-12 --seed 20261506 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-tiles-16 — 最短勝利局（4 ターン）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-tiles-16`
- configOverrides: `{"economicVictoryTiles":16}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261226（盤面 grid7x7_hex）
- 結果: winner=WinnerA / victoryReason=ScienceVictory / 4 ターン / VP A 61 : B 60
- コマンド列抜粋（先頭 12 / 全 39 件）: A1→8 → A1→7 → A0→4 → A0→11 → 手番終了 → 遺跡報酬#0 → B1→43 → B0→37 → B1→36 → B0→31 → 手番終了 → A0建設:Science → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant econ-tiles-16 --seed 20261226 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-tiles-16 — 最大 VP 差局（|A−B| = 122）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-tiles-16`
- configOverrides: `{"economicVictoryTiles":16}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261885（盤面 grid7x7_hex）
- 結果: winner=WinnerB / victoryReason=ScienceVictory / 7 ターン / VP A 188 : B 66
- コマンド列抜粋（先頭 12 / 全 80 件）: A1→8 → A1→7 → A0→9 → A0→17 → 手番終了 → 遺跡報酬#0 → B1→43 → B1→35 → B0→46 → B0→47 → 手番終了 → 遺跡報酬#0 → …
- 再現コマンド: `npm run sim:balance -- --board grid7x7_hex --variant econ-tiles-16 --seed 20261885 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`
