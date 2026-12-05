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
- 条件グループ: baseline（baseline）
- シード群: 20261205 から連番（mcts-fullinfo 0 局・noisy-heuristic 1000 局）
- MCTS: 1 手あたり 40 イテレーション・ロールアウト最大 48 手
- 所要時間: 2.6 秒

## 比較表: baseline — 観測のみ（霧あり遵守・非チート）（fogEnabled=true）

情報前提 (infoRegime): observation_only_fog_on ／ 霧設定: fogEnabled=true。先頭行が基準。

| 情報前提 (infoRegime) | 霧設定 (fogEnabled) | 条件 | 局数 | A勝率 | B勝率 | 分 | 勝利理由内訳 | 平均ターン(最短) | 平均VP A/B(差A−B) | 中世解禁率 | 戦闘/航海/内政解禁率 | 施設 | 徴兵 | 不発 | 追加研究 | 遺跡探索 |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 観測のみ（霧あり遵守・非チート）（observation_only_fog_on） | fogEnabled=true | baseline（基準（現行 DEFAULT_RULE_CONFIG）） | 1000 | 69%（687） | 31%（313） | 0 | ScienceVictory:858 / EconomicVictory:142 | 5.7（4） | 95.7 / 88.6（+7.0） | 43% | 95% / 88% / 91% | 8.9 | 4.2 | 0.0 | 4.6 | 1.5 |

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
