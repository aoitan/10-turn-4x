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

- 盤面: grid4x5_hex
- 条件グループ: baseline（baseline）
- シード群: 20261205 から連番（mcts-fullinfo 0 局・noisy-heuristic 1000 局）
- MCTS: 1 手あたり 40 イテレーション・ロールアウト最大 48 手
- 所要時間: 1.5 秒

## 比較表: baseline — 観測のみ（霧あり遵守・非チート）（fogEnabled=true）

情報前提 (infoRegime): observation_only_fog_on ／ 霧設定: fogEnabled=true。先頭行が基準。

| 情報前提 (infoRegime) | 霧設定 (fogEnabled) | 条件 | 局数 | A勝率 | B勝率 | 分 | 勝利理由内訳 | 平均ターン(最短) | 平均VP A/B(差A−B) | 中世解禁率 | 戦闘/航海/内政解禁率 | 施設 | 徴兵 | 不発 | 追加研究 | 遺跡探索 |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | baseline（基準（現行 DEFAULT_RULE_CONFIG）） | 1000 | 85%（850） | 15%（150） | 0 | ScienceVictory:738 / EconomicVictory:195 / CapitalFall:67 | 6.5（3） | 97.9 / 68.7（+29.2） | 37% | 87% / 70% / 76% | 8.3 | 5.6 | 0.0 | 4.4 | 0.0 |

## 注目リプレイ

各条件・各情報前提の最短勝利局・最大 VP 差局・少数勝利種別局。すべてに情報前提（全情報 MCTS（霧無視・EngineState 直接探索） / 観測のみ（霧あり遵守・非チート））と fogEnabled を併記する。

### baseline — 最短勝利局（3 ターン）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `baseline`
- configOverrides: `{}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261377（盤面 grid4x5_hex）
- 結果: winner=WinnerB / victoryReason=CapitalFall / 3 ターン / VP A 33 : B 37
- コマンド列抜粋（先頭 12 / 全 23 件）: 手番終了 → B0→8 → B0→7 → B1→8 → B1→3 → 手番終了 → A1建設:Science → 手番終了 → 徴兵(配置先自動) → B0→12 → B0→11 → B1→2 → …
- 再現コマンド: `npm run sim:balance -- --board grid4x5_hex --variant baseline --seed 20261377 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### baseline — 最大 VP 差局（|A−B| = 131）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `baseline`
- configOverrides: `{}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261359（盤面 grid4x5_hex）
- 結果: winner=WinnerA / victoryReason=EconomicVictory / 8 ターン / VP A 181 : B 50
- コマンド列抜粋（先頭 12 / 全 74 件）: A1→11 → A1→12 → A0→11 → A0→16 → 手番終了 → B1→8 → B1→7 → 手番終了 → A1建設:Economic → A0→11 → A0→5 → 手番終了 → …
- 再現コマンド: `npm run sim:balance -- --board grid4x5_hex --variant baseline --seed 20261359 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`

### baseline — 少数勝利種別局（CapitalFall・67 局）［観測のみ（霧あり遵守・非チート）・fogEnabled=true］

- variantId: `baseline`
- configOverrides: `{}`
- fogEnabled: true
- infoRegime: 観測のみ（霧あり遵守・非チート）（observation_only_fog_on）
- seed: 20261377（盤面 grid4x5_hex）
- 結果: winner=WinnerB / victoryReason=CapitalFall / 3 ターン / VP A 33 : B 37
- コマンド列抜粋（先頭 12 / 全 23 件）: 手番終了 → B0→8 → B0→7 → B1→8 → B1→3 → 手番終了 → A1建設:Science → 手番終了 → 徴兵(配置先自動) → B0→12 → B0→11 → B1→2 → …
- 再現コマンド: `npm run sim:balance -- --board grid4x5_hex --variant baseline --seed 20261377 --mcts-games 0 --noisy-games 1 --iterations 40 --rollout-steps 48`
