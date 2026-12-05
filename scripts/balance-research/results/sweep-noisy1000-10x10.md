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

- 盤面: grid10x10_hex
- 条件グループ: all（baseline, resource-bonus-1, resource-bonus-0, ruins-treasury-only, ruins-science-only, ruins-none, econ-treasury-48, econ-treasury-60, econ-tiles-12, econ-tiles-16）
- シード群: 20261205 から連番（mcts-fullinfo 0 局・noisy-heuristic 1000 局）
- MCTS: 1 手あたり 40 イテレーション・ロールアウト最大 48 手
- 所要時間: 43.0 秒

## 比較表: resource — 観測のみ（霧あり遵守・非チート）（fogEnabled=true）

情報前提 (infoRegime): observation_only_fog_on ／ 霧設定: fogEnabled=true。先頭行が基準。

| 情報前提 (infoRegime) | 霧設定 (fogEnabled) | 条件 | 局数 | A勝率 | B勝率 | 分 | 勝利理由内訳 | 平均ターン(最短) | 平均VP A/B(差A−B) | 中世解禁率 | 戦闘/航海/内政解禁率 | 施設 | 徴兵 | 不発 | 追加研究 | 遺跡探索 |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | baseline（基準（現行 DEFAULT_RULE_CONFIG）） | 1000 | 67%（669） | 33%（331） | 0 | ScienceVictory:888 / EconomicVictory:112 | 6.0（4） | 95.4 / 88.6（+6.8） | 44% | 94% / 83% / 88% | 10.1 | 4.0 | 0.0 | 4.5 | 0.1 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | resource-bonus-1（資源資金ボーナス +1） | 1000 | 68%（684） | 32%（316） | 0 | ScienceVictory:892 / EconomicVictory:108 | 6.0（4） | 95.2 / 88.5（+6.7） | 45% | 93% / 84% / 88% | 10.1 | 4.0 | 0.0 | 4.5 | 0.1 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | resource-bonus-0（資源資金ボーナス 0） | 1000 | 68%（682） | 32%（318） | 0 | ScienceVictory:900 / EconomicVictory:100 | 6.1（4） | 94.8 / 88.0（+6.8） | 45% | 94% / 85% / 89% | 10.0 | 4.0 | 0.0 | 4.5 | 0.1 |

## 比較表: ruins — 観測のみ（霧あり遵守・非チート）（fogEnabled=true）

情報前提 (infoRegime): observation_only_fog_on ／ 霧設定: fogEnabled=true。先頭行が基準。

| 情報前提 (infoRegime) | 霧設定 (fogEnabled) | 条件 | 局数 | A勝率 | B勝率 | 分 | 勝利理由内訳 | 平均ターン(最短) | 平均VP A/B(差A−B) | 中世解禁率 | 戦闘/航海/内政解禁率 | 施設 | 徴兵 | 不発 | 追加研究 | 遺跡探索 |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | baseline（基準（現行 DEFAULT_RULE_CONFIG）） | 1000 | 67%（669） | 33%（331） | 0 | ScienceVictory:888 / EconomicVictory:112 | 6.0（4） | 95.4 / 88.6（+6.8） | 44% | 94% / 83% / 88% | 10.1 | 4.0 | 0.0 | 4.5 | 0.1 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | ruins-treasury-only（遺跡 資金のみ） | 1000 | 67%（667） | 33%（333） | 0 | ScienceVictory:882 / EconomicVictory:118 | 6.0（4） | 96.0 / 89.4（+6.6） | 44% | 94% / 83% / 88% | 10.2 | 4.0 | 0.0 | 4.6 | 0.2 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | ruins-science-only（遺跡 科学のみ） | 1000 | 68%（676） | 32%（324） | 0 | ScienceVictory:880 / EconomicVictory:120 | 6.0（4） | 95.1 / 88.4（+6.7） | 44% | 93% / 82% / 88% | 10.0 | 4.0 | 0.0 | 4.5 | 0.1 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | ruins-none（遺跡 報酬なし） | 1000 | 67%（672） | 33%（328） | 0 | ScienceVictory:879 / EconomicVictory:121 | 6.0（4） | 95.9 / 89.0（+7.0） | 44% | 94% / 84% / 88% | 10.2 | 4.0 | 0.0 | 4.6 | 0.1 |

## 比較表: econ-treasury — 観測のみ（霧あり遵守・非チート）（fogEnabled=true）

情報前提 (infoRegime): observation_only_fog_on ／ 霧設定: fogEnabled=true。先頭行が基準。

| 情報前提 (infoRegime) | 霧設定 (fogEnabled) | 条件 | 局数 | A勝率 | B勝率 | 分 | 勝利理由内訳 | 平均ターン(最短) | 平均VP A/B(差A−B) | 中世解禁率 | 戦闘/航海/内政解禁率 | 施設 | 徴兵 | 不発 | 追加研究 | 遺跡探索 |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | baseline（基準（現行 DEFAULT_RULE_CONFIG）） | 1000 | 67%（669） | 33%（331） | 0 | ScienceVictory:888 / EconomicVictory:112 | 6.0（4） | 95.4 / 88.6（+6.8） | 44% | 94% / 83% / 88% | 10.1 | 4.0 | 0.0 | 4.5 | 0.1 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | econ-treasury-48（経済勝利 資金 48） | 1000 | 67%（665） | 34%（335） | 0 | ScienceVictory:970 / EconomicVictory:30 | 6.1（4） | 96.0 / 89.6（+6.4） | 49% | 94% / 84% / 89% | 10.3 | 4.0 | 0.0 | 4.6 | 0.2 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | econ-treasury-60（経済勝利 資金 60） | 1000 | 67%（666） | 33%（334） | 0 | ScienceVictory:989 / EconomicVictory:11 | 6.1（4） | 96.0 / 89.9（+6.2） | 49% | 95% / 84% / 90% | 10.3 | 4.0 | 0.0 | 4.6 | 0.2 |

## 比較表: econ-tiles — 観測のみ（霧あり遵守・非チート）（fogEnabled=true）

情報前提 (infoRegime): observation_only_fog_on ／ 霧設定: fogEnabled=true。先頭行が基準。

| 情報前提 (infoRegime) | 霧設定 (fogEnabled) | 条件 | 局数 | A勝率 | B勝率 | 分 | 勝利理由内訳 | 平均ターン(最短) | 平均VP A/B(差A−B) | 中世解禁率 | 戦闘/航海/内政解禁率 | 施設 | 徴兵 | 不発 | 追加研究 | 遺跡探索 |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | baseline（基準（現行 DEFAULT_RULE_CONFIG）） | 1000 | 67%（669） | 33%（331） | 0 | ScienceVictory:888 / EconomicVictory:112 | 6.0（4） | 95.4 / 88.6（+6.8） | 44% | 94% / 83% / 88% | 10.1 | 4.0 | 0.0 | 4.5 | 0.1 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | econ-tiles-12（経済勝利 接続 12 マス（陸 32%）） | 1000 | 67%（668） | 33%（332） | 0 | ScienceVictory:993 / EconomicVictory:7 | 6.1（4） | 96.0 / 90.0（+6.1） | 50% | 95% / 84% / 90% | 10.3 | 4.1 | 0.0 | 4.6 | 0.2 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | econ-tiles-16（経済勝利 接続 16 マス（陸 42%）） | 1000 | 67%（667） | 33%（333） | 0 | ScienceVictory:999 / EconomicVictory:1 | 6.1（4） | 96.1 / 90.1（+6.0） | 50% | 95% / 85% / 90% | 10.3 | 4.1 | 0.0 | 4.6 | 0.2 |

## 比較表（基準との差分）— 観測のみ（霧あり遵守・非チート）（fogEnabled=true）

情報前提 (infoRegime): observation_only_fog_on ／ 霧設定: fogEnabled=true。差は「条件 − 基準」。

| 情報前提 (infoRegime) | 霧設定 (fogEnabled) | 条件 | A勝率差(pt) | 引分率差(pt) | 平均ターン差 | 平均VP差(A−B)の差 | 不発差 |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | resource-bonus-1 | +1.5 | +0.0 | +0.0 | -0.1 | +0.0 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | resource-bonus-0 | +1.3 | +0.0 | +0.1 | +0.0 | -0.0 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | ruins-treasury-only | -0.2 | +0.0 | +0.0 | -0.2 | +0.0 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | ruins-science-only | +0.7 | +0.0 | -0.0 | -0.1 | +0.0 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | ruins-none | +0.3 | +0.0 | +0.0 | +0.2 | +0.0 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | econ-treasury-48 | -0.4 | +0.0 | +0.1 | -0.4 | +0.0 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | econ-treasury-60 | -0.3 | +0.0 | +0.1 | -0.7 | +0.0 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | econ-tiles-12 | -0.1 | +0.0 | +0.1 | -0.7 | +0.0 |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | econ-tiles-16 | -0.2 | +0.0 | +0.1 | -0.8 | +0.0 |

## 注目リプレイ

各条件・各情報前提の最短勝利局・最大 VP 差局・少数勝利種別局。すべてに情報前提（全情報 MCTS（霧無視・EngineState 直接探索） / 観測のみ（霧あり遵守・非チート））と fogEnabled を併記する。

### baseline — 最短勝利局（4 ターン）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `baseline`
- configOverrides: `{}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261227（盤面 grid10x10_hex）
- 結果: winner=WinnerB / victoryReason=EconomicVictory / 4 ターン / VP A 57 : B 94
- コマンド列抜粋（先頭 12 / 全 45 件）: A1→12 → A1→23 → A0→5 → A0→15 → 手番終了 → B1→87 → B1→88 → B0→86 → B0→87 → 手番終了 → A1建設:Economic → A0→25 → …
- 再現コマンド: `npm run sim:balance -- --board grid10x10_hex --variant baseline --seed 20261227 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### baseline — 最大 VP 差局（|A−B| = 95）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `baseline`
- configOverrides: `{}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20262129（盤面 grid10x10_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 7 ターン / VP A 192 : B 97
- コマンド列抜粋（先頭 12 / 全 84 件）: A1→12 → A1→11 → A0→5 → A0→15 → 手番終了 → B1→87 → B1→77 → B0→94 → B0→93 → 手番終了 → A0建設:Economic → A1→22 → …
- 再現コマンド: `npm run sim:balance -- --board grid10x10_hex --variant baseline --seed 20262129 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### baseline — 少数勝利種別局（EconomicVictory・112 局）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `baseline`
- configOverrides: `{}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261227（盤面 grid10x10_hex）
- 結果: winner=WinnerB / victoryReason=EconomicVictory / 4 ターン / VP A 57 : B 94
- コマンド列抜粋（先頭 12 / 全 45 件）: A1→12 → A1→23 → A0→5 → A0→15 → 手番終了 → B1→87 → B1→88 → B0→86 → B0→87 → 手番終了 → A1建設:Economic → A0→25 → …
- 再現コマンド: `npm run sim:balance -- --board grid10x10_hex --variant baseline --seed 20261227 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### resource-bonus-1 — 最短勝利局（4 ターン）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `resource-bonus-1`
- configOverrides: `{"resourceBonusTreasury":1,"resourceEnclaveBonusTreasury":1}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261232（盤面 grid10x10_hex）
- 結果: winner=WinnerB / victoryReason=ScienceVictory / 4 ターン / VP A 61 : B 49
- コマンド列抜粋（先頭 12 / 全 38 件）: A1→12 → A1→22 → A0→5 → A0→15 → 手番終了 → B1→87 → B1→77 → B0→86 → B0→75 → 手番終了 → A1建設:Economic → A0→16 → …
- 再現コマンド: `npm run sim:balance -- --board grid10x10_hex --variant resource-bonus-1 --seed 20261232 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### resource-bonus-1 — 最大 VP 差局（|A−B| = 94）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `resource-bonus-1`
- configOverrides: `{"resourceBonusTreasury":1,"resourceEnclaveBonusTreasury":1}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20262129（盤面 grid10x10_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 7 ターン / VP A 191 : B 97
- コマンド列抜粋（先頭 12 / 全 84 件）: A1→12 → A1→11 → A0→5 → A0→15 → 手番終了 → B1→87 → B1→77 → B0→94 → B0→93 → 手番終了 → A0建設:Economic → A1→22 → …
- 再現コマンド: `npm run sim:balance -- --board grid10x10_hex --variant resource-bonus-1 --seed 20262129 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### resource-bonus-1 — 少数勝利種別局（EconomicVictory・108 局）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `resource-bonus-1`
- configOverrides: `{"resourceBonusTreasury":1,"resourceEnclaveBonusTreasury":1}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261207（盤面 grid10x10_hex）
- 結果: winner=WinnerB / victoryReason=EconomicVictory / 5 ターン / VP A 91 : B 124
- コマンド列抜粋（先頭 12 / 全 60 件）: A1→12 → A1→22 → A0→5 → A0→6 → 手番終了 → B1→87 → B1→77 → B0→94 → B0→84 → 手番終了 → A0→16 → 徴兵(配置先自動) → …
- 再現コマンド: `npm run sim:balance -- --board grid10x10_hex --variant resource-bonus-1 --seed 20261207 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### resource-bonus-0 — 最短勝利局（4 ターン）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `resource-bonus-0`
- configOverrides: `{"resourceBonusTreasury":0,"resourceEnclaveBonusTreasury":0}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261692（盤面 grid10x10_hex）
- 結果: winner=WinnerA / victoryReason=ScienceVictory / 4 ターン / VP A 45 : B 42
- コマンド列抜粋（先頭 12 / 全 34 件）: A1→13 → A1→24 → A0→5 → A0→6 → 手番終了 → B1→87 → B1→77 → B0→94 → B0→84 → 手番終了 → 追加研究 → 技術:Navigation → …
- 再現コマンド: `npm run sim:balance -- --board grid10x10_hex --variant resource-bonus-0 --seed 20261692 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### resource-bonus-0 — 最大 VP 差局（|A−B| = 91）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `resource-bonus-0`
- configOverrides: `{"resourceBonusTreasury":0,"resourceEnclaveBonusTreasury":0}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20262129（盤面 grid10x10_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 7 ターン / VP A 188 : B 97
- コマンド列抜粋（先頭 12 / 全 84 件）: A1→12 → A1→11 → A0→5 → A0→15 → 手番終了 → B1→87 → B1→77 → B0→94 → B0→93 → 手番終了 → A0建設:Economic → A1→22 → …
- 再現コマンド: `npm run sim:balance -- --board grid10x10_hex --variant resource-bonus-0 --seed 20262129 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### resource-bonus-0 — 少数勝利種別局（EconomicVictory・100 局）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `resource-bonus-0`
- configOverrides: `{"resourceBonusTreasury":0,"resourceEnclaveBonusTreasury":0}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261299（盤面 grid10x10_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 5 ターン / VP A 113 : B 73
- コマンド列抜粋（先頭 12 / 全 52 件）: A1→12 → A1→22 → A0→5 → A0→6 → 手番終了 → B0→94 → B1→86 → B0→84 → B1→75 → 手番終了 → A0建設:Economic → A1→32 → …
- 再現コマンド: `npm run sim:balance -- --board grid10x10_hex --variant resource-bonus-0 --seed 20261299 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### ruins-treasury-only — 最短勝利局（4 ターン）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `ruins-treasury-only`
- configOverrides: `{"ruinsExploreTreasury":4,"ruinsExploreScience":0}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261227（盤面 grid10x10_hex）
- 結果: winner=WinnerB / victoryReason=EconomicVictory / 4 ターン / VP A 57 : B 94
- コマンド列抜粋（先頭 12 / 全 45 件）: A1→12 → A1→23 → A0→5 → A0→15 → 手番終了 → B1→87 → B1→88 → B0→86 → B0→87 → 手番終了 → A1建設:Economic → A0→25 → …
- 再現コマンド: `npm run sim:balance -- --board grid10x10_hex --variant ruins-treasury-only --seed 20261227 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### ruins-treasury-only — 最大 VP 差局（|A−B| = 95）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `ruins-treasury-only`
- configOverrides: `{"ruinsExploreTreasury":4,"ruinsExploreScience":0}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20262129（盤面 grid10x10_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 7 ターン / VP A 192 : B 97
- コマンド列抜粋（先頭 12 / 全 84 件）: A1→12 → A1→11 → A0→5 → A0→15 → 手番終了 → B1→87 → B1→77 → B0→94 → B0→93 → 手番終了 → A0建設:Economic → A1→22 → …
- 再現コマンド: `npm run sim:balance -- --board grid10x10_hex --variant ruins-treasury-only --seed 20262129 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### ruins-treasury-only — 少数勝利種別局（EconomicVictory・118 局）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `ruins-treasury-only`
- configOverrides: `{"ruinsExploreTreasury":4,"ruinsExploreScience":0}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261227（盤面 grid10x10_hex）
- 結果: winner=WinnerB / victoryReason=EconomicVictory / 4 ターン / VP A 57 : B 94
- コマンド列抜粋（先頭 12 / 全 45 件）: A1→12 → A1→23 → A0→5 → A0→15 → 手番終了 → B1→87 → B1→88 → B0→86 → B0→87 → 手番終了 → A1建設:Economic → A0→25 → …
- 再現コマンド: `npm run sim:balance -- --board grid10x10_hex --variant ruins-treasury-only --seed 20261227 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### ruins-science-only — 最短勝利局（4 ターン）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `ruins-science-only`
- configOverrides: `{"ruinsExploreTreasury":0,"ruinsExploreScience":4}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261227（盤面 grid10x10_hex）
- 結果: winner=WinnerB / victoryReason=EconomicVictory / 4 ターン / VP A 57 : B 94
- コマンド列抜粋（先頭 12 / 全 45 件）: A1→12 → A1→23 → A0→5 → A0→15 → 手番終了 → B1→87 → B1→88 → B0→86 → B0→87 → 手番終了 → A1建設:Economic → A0→25 → …
- 再現コマンド: `npm run sim:balance -- --board grid10x10_hex --variant ruins-science-only --seed 20261227 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### ruins-science-only — 最大 VP 差局（|A−B| = 95）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `ruins-science-only`
- configOverrides: `{"ruinsExploreTreasury":0,"ruinsExploreScience":4}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20262129（盤面 grid10x10_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 7 ターン / VP A 192 : B 97
- コマンド列抜粋（先頭 12 / 全 84 件）: A1→12 → A1→11 → A0→5 → A0→15 → 手番終了 → B1→87 → B1→77 → B0→94 → B0→93 → 手番終了 → A0建設:Economic → A1→22 → …
- 再現コマンド: `npm run sim:balance -- --board grid10x10_hex --variant ruins-science-only --seed 20262129 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### ruins-science-only — 少数勝利種別局（EconomicVictory・120 局）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `ruins-science-only`
- configOverrides: `{"ruinsExploreTreasury":0,"ruinsExploreScience":4}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261227（盤面 grid10x10_hex）
- 結果: winner=WinnerB / victoryReason=EconomicVictory / 4 ターン / VP A 57 : B 94
- コマンド列抜粋（先頭 12 / 全 45 件）: A1→12 → A1→23 → A0→5 → A0→15 → 手番終了 → B1→87 → B1→88 → B0→86 → B0→87 → 手番終了 → A1建設:Economic → A0→25 → …
- 再現コマンド: `npm run sim:balance -- --board grid10x10_hex --variant ruins-science-only --seed 20261227 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### ruins-none — 最短勝利局（4 ターン）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `ruins-none`
- configOverrides: `{"ruinsExploreTreasury":0,"ruinsExploreScience":0}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261227（盤面 grid10x10_hex）
- 結果: winner=WinnerB / victoryReason=EconomicVictory / 4 ターン / VP A 57 : B 94
- コマンド列抜粋（先頭 12 / 全 45 件）: A1→12 → A1→23 → A0→5 → A0→15 → 手番終了 → B1→87 → B1→88 → B0→86 → B0→87 → 手番終了 → A1建設:Economic → A0→25 → …
- 再現コマンド: `npm run sim:balance -- --board grid10x10_hex --variant ruins-none --seed 20261227 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### ruins-none — 最大 VP 差局（|A−B| = 95）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `ruins-none`
- configOverrides: `{"ruinsExploreTreasury":0,"ruinsExploreScience":0}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20262129（盤面 grid10x10_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 7 ターン / VP A 192 : B 97
- コマンド列抜粋（先頭 12 / 全 84 件）: A1→12 → A1→11 → A0→5 → A0→15 → 手番終了 → B1→87 → B1→77 → B0→94 → B0→93 → 手番終了 → A0建設:Economic → A1→22 → …
- 再現コマンド: `npm run sim:balance -- --board grid10x10_hex --variant ruins-none --seed 20262129 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### ruins-none — 少数勝利種別局（EconomicVictory・121 局）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `ruins-none`
- configOverrides: `{"ruinsExploreTreasury":0,"ruinsExploreScience":0}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261227（盤面 grid10x10_hex）
- 結果: winner=WinnerB / victoryReason=EconomicVictory / 4 ターン / VP A 57 : B 94
- コマンド列抜粋（先頭 12 / 全 45 件）: A1→12 → A1→23 → A0→5 → A0→15 → 手番終了 → B1→87 → B1→88 → B0→86 → B0→87 → 手番終了 → A1建設:Economic → A0→25 → …
- 再現コマンド: `npm run sim:balance -- --board grid10x10_hex --variant ruins-none --seed 20261227 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-treasury-48 — 最短勝利局（4 ターン）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-treasury-48`
- configOverrides: `{"economicVictoryTreasury":48}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261243（盤面 grid10x10_hex）
- 結果: winner=WinnerA / victoryReason=ScienceVictory / 4 ターン / VP A 60 : B 50
- コマンド列抜粋（先頭 12 / 全 39 件）: A0→13 → A0→24 → A1→12 → A1→11 → 手番終了 → B1→87 → B1→77 → B0→94 → B0→84 → 手番終了 → 追加研究 → 技術:Combat → …
- 再現コマンド: `npm run sim:balance -- --board grid10x10_hex --variant econ-treasury-48 --seed 20261243 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-treasury-48 — 最大 VP 差局（|A−B| = 95）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-treasury-48`
- configOverrides: `{"economicVictoryTreasury":48}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20262129（盤面 grid10x10_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 7 ターン / VP A 192 : B 97
- コマンド列抜粋（先頭 12 / 全 84 件）: A1→12 → A1→11 → A0→5 → A0→15 → 手番終了 → B1→87 → B1→77 → B0→94 → B0→93 → 手番終了 → A0建設:Economic → A1→22 → …
- 再現コマンド: `npm run sim:balance -- --board grid10x10_hex --variant econ-treasury-48 --seed 20262129 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-treasury-48 — 少数勝利種別局（EconomicVictory・30 局）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-treasury-48`
- configOverrides: `{"economicVictoryTreasury":48}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20262112（盤面 grid10x10_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 5 ターン / VP A 127 : B 67
- コマンド列抜粋（先頭 12 / 全 52 件）: A1→12 → A1→23 → A0→13 → A0→24 → 手番終了 → B1→87 → B1→76 → B0→94 → B0→84 → 手番終了 → A1建設:Economic → A0→34 → …
- 再現コマンド: `npm run sim:balance -- --board grid10x10_hex --variant econ-treasury-48 --seed 20262112 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-treasury-60 — 最短勝利局（4 ターン）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-treasury-60`
- configOverrides: `{"economicVictoryTreasury":60}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261243（盤面 grid10x10_hex）
- 結果: winner=WinnerA / victoryReason=ScienceVictory / 4 ターン / VP A 60 : B 50
- コマンド列抜粋（先頭 12 / 全 39 件）: A0→13 → A0→24 → A1→12 → A1→11 → 手番終了 → B1→87 → B1→77 → B0→94 → B0→84 → 手番終了 → 追加研究 → 技術:Combat → …
- 再現コマンド: `npm run sim:balance -- --board grid10x10_hex --variant econ-treasury-60 --seed 20261243 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-treasury-60 — 最大 VP 差局（|A−B| = 95）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-treasury-60`
- configOverrides: `{"economicVictoryTreasury":60}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20262129（盤面 grid10x10_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 7 ターン / VP A 192 : B 97
- コマンド列抜粋（先頭 12 / 全 84 件）: A1→12 → A1→11 → A0→5 → A0→15 → 手番終了 → B1→87 → B1→77 → B0→94 → B0→93 → 手番終了 → A0建設:Economic → A1→22 → …
- 再現コマンド: `npm run sim:balance -- --board grid10x10_hex --variant econ-treasury-60 --seed 20262129 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-treasury-60 — 少数勝利種別局（EconomicVictory・11 局）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-treasury-60`
- configOverrides: `{"economicVictoryTreasury":60}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261725（盤面 grid10x10_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 6 ターン / VP A 173 : B 101
- コマンド列抜粋（先頭 12 / 全 69 件）: A1→12 → A1→22 → A0→5 → A0→15 → 手番終了 → B0→94 → B0→84 → B1→87 → B1→77 → 手番終了 → 徴兵(配置先自動) → A0→16 → …
- 再現コマンド: `npm run sim:balance -- --board grid10x10_hex --variant econ-treasury-60 --seed 20261725 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-tiles-12 — 最短勝利局（4 ターン）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-tiles-12`
- configOverrides: `{"economicVictoryTiles":12}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261243（盤面 grid10x10_hex）
- 結果: winner=WinnerA / victoryReason=ScienceVictory / 4 ターン / VP A 60 : B 50
- コマンド列抜粋（先頭 12 / 全 39 件）: A0→13 → A0→24 → A1→12 → A1→11 → 手番終了 → B1→87 → B1→77 → B0→94 → B0→84 → 手番終了 → 追加研究 → 技術:Combat → …
- 再現コマンド: `npm run sim:balance -- --board grid10x10_hex --variant econ-tiles-12 --seed 20261243 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-tiles-12 — 最大 VP 差局（|A−B| = 95）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-tiles-12`
- configOverrides: `{"economicVictoryTiles":12}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20262129（盤面 grid10x10_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 7 ターン / VP A 192 : B 97
- コマンド列抜粋（先頭 12 / 全 84 件）: A1→12 → A1→11 → A0→5 → A0→15 → 手番終了 → B1→87 → B1→77 → B0→94 → B0→93 → 手番終了 → A0建設:Economic → A1→22 → …
- 再現コマンド: `npm run sim:balance -- --board grid10x10_hex --variant econ-tiles-12 --seed 20262129 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-tiles-12 — 少数勝利種別局（EconomicVictory・7 局）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-tiles-12`
- configOverrides: `{"economicVictoryTiles":12}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261301（盤面 grid10x10_hex）
- 結果: winner=WinnerB / victoryReason=EconomicVictory / 6 ターン / VP A 86 : B 147
- コマンド列抜粋（先頭 12 / 全 73 件）: A0→5 → A0→15 → A1→12 → A1→22 → 手番終了 → B1→87 → B1→77 → B0→94 → B0→84 → 手番終了 → A1建設:Economic → A0→16 → …
- 再現コマンド: `npm run sim:balance -- --board grid10x10_hex --variant econ-tiles-12 --seed 20261301 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-tiles-16 — 最短勝利局（4 ターン）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-tiles-16`
- configOverrides: `{"economicVictoryTiles":16}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261243（盤面 grid10x10_hex）
- 結果: winner=WinnerA / victoryReason=ScienceVictory / 4 ターン / VP A 60 : B 50
- コマンド列抜粋（先頭 12 / 全 39 件）: A0→13 → A0→24 → A1→12 → A1→11 → 手番終了 → B1→87 → B1→77 → B0→94 → B0→84 → 手番終了 → 追加研究 → 技術:Combat → …
- 再現コマンド: `npm run sim:balance -- --board grid10x10_hex --variant econ-tiles-16 --seed 20261243 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-tiles-16 — 最大 VP 差局（|A−B| = 95）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-tiles-16`
- configOverrides: `{"economicVictoryTiles":16}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20262129（盤面 grid10x10_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 7 ターン / VP A 192 : B 97
- コマンド列抜粋（先頭 12 / 全 84 件）: A1→12 → A1→11 → A0→5 → A0→15 → 手番終了 → B1→87 → B1→77 → B0→94 → B0→93 → 手番終了 → A0建設:Economic → A1→22 → …
- 再現コマンド: `npm run sim:balance -- --board grid10x10_hex --variant econ-tiles-16 --seed 20262129 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### econ-tiles-16 — 少数勝利種別局（EconomicVictory・1 局）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `econ-tiles-16`
- configOverrides: `{"economicVictoryTiles":16}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20262129（盤面 grid10x10_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 7 ターン / VP A 192 : B 97
- コマンド列抜粋（先頭 12 / 全 84 件）: A1→12 → A1→11 → A0→5 → A0→15 → 手番終了 → B1→87 → B1→77 → B0→94 → B0→93 → 手番終了 → A0建設:Economic → A1→22 → …
- 再現コマンド: `npm run sim:balance -- --board grid10x10_hex --variant econ-tiles-16 --seed 20262129 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`
