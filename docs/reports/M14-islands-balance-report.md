# M14 島バランス（phase=holdout）

- シード範囲: ホールドアウト 20291500〜20296499（探索 20271500〜20276499 とホールドアウト 20291500〜20296499 は互いに素）
- 探索乱数: 局 seed とフェーズ別ソルト（HOLDOUT）から導出した独立ストリーム。mcts-fullinfo iterations=40、ismcts 既定設定、プロファイル既定（balanced）
- 局数: セル1 N=400（ミラー連番）/ セル2 N=1000（ミラー連番）/ セル3 各 N=400（200 seed × 席交換）/ セル4 N=60（30 seed × 席交換）
- 所要 2685 秒・8 並列・パッチなし（ソースどおり）

## ferro_cogs（rulesetRevision 22ecad9b / scenarioRevision 80501872）

| セル | N | seed 範囲（件数） | InfoRegime（実測・局数） | x勝/分/y勝 | S（x）| 95%CI | A席スコア | 決着内訳 | 平均T | forced | 判定 |
| --- | ---: | --- | --- | --- | ---: | --- | ---: | --- | ---: | ---: | --- |
| セル1 mcts-fullinfo ミラー（無印） | 400 | 20291500〜20291899（400） | A=full_info_ignores_fog/B=full_info_ignores_fog/fog=true: 400 | 204/0/196 | 51.0% | [46.1%, 55.9%] | 51.0% | CapitalFall 152（38.0%・4.5T） / EconomicVictory 140（35.0%・8.6T） / ScienceVictory 98（24.5%・8.3T） / VpVictory 10（2.5%・10.0T） | 7.00 | 0 | PASS |
| セル2 noisy-heuristic ミラー（無印・霧ON） | 1000 | 20291500〜20292499（1000） | A=observation_only_fog_on/B=observation_only_fog_on/fog=true: 1000 | 489/0/511 | 48.9% | [45.8%, 52.0%] | 48.9% | CapitalFall 90（9.0%・4.1T） / EconomicVictory 76（7.6%・9.9T） / ScienceVictory 467（46.7%・9.6T） / VpVictory 367（36.7%・10.0T） | 9.28 | 0 | PASS |
| セル3 noisy-heuristic ferro_military vs ferro_none（霧ON） | 400 | 20291500〜20291699（200） | A=observation_only_fog_on/B=observation_only_fog_on/fog=true: 400 | 196/1/203 | 49.1% | [44.2%, 54.0%] | 48.6% | CapitalFall 23（5.8%・3.9T） / Draw 1（0.3%・10.0T） / EconomicVictory 26（6.5%・9.8T） / ScienceVictory 220（55.0%・9.6T） / VpVictory 130（32.5%・10.0T） | 9.39 | 0 | PASS |
| セル3 noisy-heuristic ferro_economic vs ferro_none（霧ON） | 400 | 20291500〜20291699（200） | A=observation_only_fog_on/B=observation_only_fog_on/fog=true: 400 | 203/0/197 | 50.7% | [45.8%, 55.7%] | 43.8% | CapitalFall 28（7.0%・4.3T） / EconomicVictory 43（10.8%・9.8T） / ScienceVictory 199（49.8%・9.6T） / VpVictory 130（32.5%・10.0T） | 9.40 | 0 | PASS |
| セル3 noisy-heuristic ferro_science vs ferro_none（霧ON） | 400 | 20291500〜20291699（200） | A=observation_only_fog_on/B=observation_only_fog_on/fog=true: 400 | 205/0/195 | 51.2% | [46.3%, 56.2%] | 44.3% | CapitalFall 28（7.0%・4.3T） / EconomicVictory 32（8.0%・9.9T） / ScienceVictory 215（53.8%・9.6T） / VpVictory 125（31.3%・10.0T） | 9.38 | 0 | PASS |
| セル3 noisy-heuristic ferro_scout vs ferro_none（霧ON） | 400 | 20291500〜20291699（200） | A=observation_only_fog_on/B=observation_only_fog_on/fog=true: 400 | 204/0/196 | 51.0% | [46.1%, 55.9%] | 49.5% | CapitalFall 47（11.8%・4.6T） / EconomicVictory 17（4.3%・9.6T） / ScienceVictory 219（54.8%・9.6T） / VpVictory 117（29.3%・10.0T） | 9.12 | 0 | PASS |
| セル4 ismcts vs noisy-heuristic（無印・霧ON） | 60 | 20291500〜20291529（30） | A=imperfect_info_fog_on/B=observation_only_fog_on/fog=true: 30; A=observation_only_fog_on/B=imperfect_info_fog_on/fog=true: 30 | 40/0/20 | 66.7% | [54.6%, 78.7%] | 53.3% | CapitalFall 18（30.0%・5.9T） / EconomicVictory 10（16.7%・9.3T） / ScienceVictory 25（41.7%・9.0T） / VpVictory 7（11.7%・10.0T） | 8.27 | 0 | PASS |

- セル1 mcts-fullinfo ミラー（無印）: ✓ InfoRegime・fogEnabled=true が全局で期待どおり = full_info_ignores_fog / full_info_ignores_fog、✓ forcedCloseCount === 0 = 0、✓ N >= 100 = 400、✓ S（A席スコア）45.0〜55.0% = 51.0%、✓ 95%CI ⊂ [35%, 65%] = [46.1%, 55.9%]、✓ CapitalFall >= 12%（全決着局分母） = 38.0%、✓ CapitalFall >= 15%（即時3種計分母） = 39.0%、✓ ScienceVictory >= 12%（全決着局分母） = 24.5%、✓ ScienceVictory >= 15%（即時3種計分母） = 25.1%、✓ EconomicVictory >= 12%（全決着局分母） = 35.0%、✓ EconomicVictory >= 15%（即時3種計分母） = 35.9%、✓ VpVictory + Draw <= 40% = 2.5%、✓ 平均決着ターン 6.5〜9.5T = 7.00、✓ 全決着局 = N（Draw 含む） = 400/400
- セル2 noisy-heuristic ミラー（無印・霧ON）: ✓ InfoRegime・fogEnabled=true が全局で期待どおり = observation_only_fog_on / observation_only_fog_on、✓ forcedCloseCount === 0 = 0、✓ N >= 500 = 1000、✓ S（A席スコア）45.0〜55.0% = 48.9%、✓ 95%CI ⊂ [35%, 65%] = [45.8%, 52.0%]
- セル3 noisy-heuristic ferro_military vs ferro_none（霧ON）: ✓ InfoRegime・fogEnabled=true が全局で期待どおり = observation_only_fog_on / observation_only_fog_on、✓ forcedCloseCount === 0 = 0、✓ N >= 100 = 400、✓ 特化文明スコア 45.0〜55.0%（点推定） = 49.1%
- セル3 noisy-heuristic ferro_economic vs ferro_none（霧ON）: ✓ InfoRegime・fogEnabled=true が全局で期待どおり = observation_only_fog_on / observation_only_fog_on、✓ forcedCloseCount === 0 = 0、✓ N >= 100 = 400、✓ 特化文明スコア 45.0〜55.0%（点推定） = 50.7%
- セル3 noisy-heuristic ferro_science vs ferro_none（霧ON）: ✓ InfoRegime・fogEnabled=true が全局で期待どおり = observation_only_fog_on / observation_only_fog_on、✓ forcedCloseCount === 0 = 0、✓ N >= 100 = 400、✓ 特化文明スコア 45.0〜55.0%（点推定） = 51.2%
- セル3 noisy-heuristic ferro_scout vs ferro_none（霧ON）: ✓ InfoRegime・fogEnabled=true が全局で期待どおり = observation_only_fog_on / observation_only_fog_on、✓ forcedCloseCount === 0 = 0、✓ N >= 100 = 400、✓ 特化文明スコア 45.0〜55.0%（点推定） = 51.0%
- セル4 ismcts vs noisy-heuristic（無印・霧ON）: ✓ InfoRegime・fogEnabled=true が全局で期待どおり = imperfect_info_fog_on / observation_only_fog_on、✓ forcedCloseCount === 0 = 0、✓ N >= 40 = 60、✓ ismcts スコア >= 50.0%（点推定） = 66.7%

### メカニズム計測（全セル合算・コマンド列の再生イベントから）

- 決着 3059/3060 局。勝者が鉄橋（15・20）へ進入した勝利 1813 局、終局時に鉄橋が勝者の補給接続領に含まれる勝利 1304 局、鉄橋進入 平均 2.58 回/局
- 例: cell1 seed 20291500（x=A席）: 勝者 A CapitalFall 2T

## spore_veins（rulesetRevision 0d43cae7 / scenarioRevision ef7e9c24）

| セル | N | seed 範囲（件数） | InfoRegime（実測・局数） | x勝/分/y勝 | S（x）| 95%CI | A席スコア | 決着内訳 | 平均T | forced | 判定 |
| --- | ---: | --- | --- | --- | ---: | --- | ---: | --- | ---: | ---: | --- |
| セル1 mcts-fullinfo ミラー（無印） | 400 | 20291500〜20291899（400） | A=full_info_ignores_fog/B=full_info_ignores_fog/fog=true: 400 | 189/0/211 | 47.3% | [42.4%, 52.1%] | 47.3% | CapitalFall 104（26.0%・5.4T） / EconomicVictory 181（45.3%・7.3T） / ScienceVictory 115（28.7%・7.5T） | 6.88 | 0 | PASS |
| セル2 noisy-heuristic ミラー（無印・霧ON） | 1000 | 20291500〜20292499（1000） | A=observation_only_fog_on/B=observation_only_fog_on/fog=true: 1000 | 493/0/507 | 49.3% | [46.2%, 52.4%] | 49.3% | CapitalFall 129（12.9%・4.9T） / EconomicVictory 295（29.5%・8.8T） / ScienceVictory 437（43.7%・9.5T） / VpVictory 139（13.9%・10.0T） | 8.76 | 0 | PASS |
| セル3 noisy-heuristic spore_military vs spore_none（霧ON） | 400 | 20291500〜20291699（200） | A=observation_only_fog_on/B=observation_only_fog_on/fog=true: 400 | 199/0/201 | 49.8% | [44.8%, 54.7%] | 53.3% | CapitalFall 45（11.3%・4.9T） / EconomicVictory 115（28.7%・8.9T） / ScienceVictory 183（45.8%・9.5T） / VpVictory 57（14.2%・10.0T） | 8.88 | 0 | PASS |
| セル3 noisy-heuristic spore_economic vs spore_none（霧ON） | 400 | 20291500〜20291699（200） | A=observation_only_fog_on/B=observation_only_fog_on/fog=true: 400 | 201/0/199 | 50.2% | [45.3%, 55.2%] | 53.3% | CapitalFall 48（12.0%・5.1T） / EconomicVictory 119（29.8%・8.8T） / ScienceVictory 176（44.0%・9.4T） / VpVictory 57（14.2%・10.0T） | 8.81 | 0 | PASS |
| セル3 noisy-heuristic spore_science vs spore_none（霧ON） | 400 | 20291500〜20291699（200） | A=observation_only_fog_on/B=observation_only_fog_on/fog=true: 400 | 209/0/191 | 52.3% | [47.3%, 57.2%] | 51.2% | CapitalFall 48（12.0%・5.1T） / EconomicVictory 95（23.8%・8.8T） / ScienceVictory 205（51.2%・9.4T） / VpVictory 52（13.0%・10.0T） | 8.80 | 0 | PASS |
| セル3 noisy-heuristic spore_scout vs spore_none（霧ON） | 400 | 20291500〜20291699（200） | A=observation_only_fog_on/B=observation_only_fog_on/fog=true: 400 | 209/0/191 | 52.3% | [47.3%, 57.2%] | 51.7% | CapitalFall 54（13.5%・4.9T） / EconomicVictory 129（32.3%・8.8T） / ScienceVictory 163（40.8%・9.5T） / VpVictory 54（13.5%・10.0T） | 8.71 | 0 | PASS |
| セル4 ismcts vs noisy-heuristic（無印・霧ON） | 60 | 20291500〜20291529（30） | A=imperfect_info_fog_on/B=observation_only_fog_on/fog=true: 30; A=observation_only_fog_on/B=imperfect_info_fog_on/fog=true: 30 | 39/0/21 | 65.0% | [52.8%, 77.2%] | 48.3% | CapitalFall 13（21.7%・4.9T） / EconomicVictory 18（30.0%・8.2T） / ScienceVictory 29（48.3%・7.9T） | 7.35 | 0 | PASS |

- セル1 mcts-fullinfo ミラー（無印）: ✓ InfoRegime・fogEnabled=true が全局で期待どおり = full_info_ignores_fog / full_info_ignores_fog、✓ forcedCloseCount === 0 = 0、✓ N >= 100 = 400、✓ S（A席スコア）45.0〜55.0% = 47.3%、✓ 95%CI ⊂ [35%, 65%] = [42.4%, 52.1%]、✓ CapitalFall >= 12%（全決着局分母） = 26.0%、✓ CapitalFall >= 15%（即時3種計分母） = 26.0%、✓ ScienceVictory >= 12%（全決着局分母） = 28.7%、✓ ScienceVictory >= 15%（即時3種計分母） = 28.7%、✓ EconomicVictory >= 12%（全決着局分母） = 45.3%、✓ EconomicVictory >= 15%（即時3種計分母） = 45.3%、✓ VpVictory + Draw <= 40% = 0.0%、✓ 平均決着ターン 6〜9T = 6.88、✓ 全決着局 = N（Draw 含む） = 400/400
- セル2 noisy-heuristic ミラー（無印・霧ON）: ✓ InfoRegime・fogEnabled=true が全局で期待どおり = observation_only_fog_on / observation_only_fog_on、✓ forcedCloseCount === 0 = 0、✓ N >= 500 = 1000、✓ S（A席スコア）45.0〜55.0% = 49.3%、✓ 95%CI ⊂ [35%, 65%] = [46.2%, 52.4%]
- セル3 noisy-heuristic spore_military vs spore_none（霧ON）: ✓ InfoRegime・fogEnabled=true が全局で期待どおり = observation_only_fog_on / observation_only_fog_on、✓ forcedCloseCount === 0 = 0、✓ N >= 100 = 400、✓ 特化文明スコア 45.0〜55.0%（点推定） = 49.8%
- セル3 noisy-heuristic spore_economic vs spore_none（霧ON）: ✓ InfoRegime・fogEnabled=true が全局で期待どおり = observation_only_fog_on / observation_only_fog_on、✓ forcedCloseCount === 0 = 0、✓ N >= 100 = 400、✓ 特化文明スコア 45.0〜55.0%（点推定） = 50.2%
- セル3 noisy-heuristic spore_science vs spore_none（霧ON）: ✓ InfoRegime・fogEnabled=true が全局で期待どおり = observation_only_fog_on / observation_only_fog_on、✓ forcedCloseCount === 0 = 0、✓ N >= 100 = 400、✓ 特化文明スコア 45.0〜55.0%（点推定） = 52.3%
- セル3 noisy-heuristic spore_scout vs spore_none（霧ON）: ✓ InfoRegime・fogEnabled=true が全局で期待どおり = observation_only_fog_on / observation_only_fog_on、✓ forcedCloseCount === 0 = 0、✓ N >= 100 = 400、✓ 特化文明スコア 45.0〜55.0%（点推定） = 52.3%
- セル4 ismcts vs noisy-heuristic（無印・霧ON）: ✓ InfoRegime・fogEnabled=true が全局で期待どおり = imperfect_info_fog_on / observation_only_fog_on、✓ forcedCloseCount === 0 = 0、✓ N >= 40 = 60、✓ ismcts スコア >= 50.0%（点推定） = 65.0%

### メカニズム計測（全セル合算・コマンド列の再生イベントから）

- 決着 3060/3060 局。CaptureHeal 発生局 2617、TerrainRegenerate 発生局 1130、勝者が CaptureHeal を得た勝利 2375、勝者が TerrainRegenerate を得た勝利 685
- 紋章獲得 6969 回、代替ボーナス変換 1407 回、紋章3個到達局 27（うち勝者が3個 12）
- 例（森再生＋初領有回復の勝利）: cell1 seed 20291531（x=A席）: 勝者 A CapitalFall 8T／紋章3個: cell1 seed 20291500（x=A席）: 勝者 B EconomicVictory 7T

---

## 判定まとめ（ホールドアウト 1 回実行・ロック済みソース・パッチなし）

| 島 | セル1 S（95%CI）・平均T・即時3種 | セル2 S（95%CI） | セル3 特化4文明（軍/経/科/偵） | セル4 ismcts | forced | 判定 |
| --- | --- | --- | --- | --- | ---: | --- |
| ferro_cogs（`22ecad9b`） | 51.0%（46.1–55.9）・7.00T・陥落38.0/経済35.0/科学24.5% | 48.9%（45.8–52.0） | 49.1 / 50.7 / 51.2 / 51.0% | 66.7% | 0 | PASS |
| spore_veins（`0d43cae7`） | 47.3%（42.4–52.1）・6.88T・陥落26.0/経済45.3/科学28.7% | 49.3%（46.2–52.4） | 49.8 / 50.2 / 52.3 / 52.3% | 65.0% | 0 | PASS |

## 方法（探索とホールドアウトの分離）

- **シード範囲**: 探索 `20271500〜20276499`、ホールドアウト `20291500〜20296499`、島1パリティ `20311500〜`。3 範囲は互いに素で、`m14-island-balance.ts` が起動時と各タスクで重なりを検査する（違反で終了コード 2）。探索乱数（MCTS・ISMCTS・noisy の手選択）は局 seed とフェーズ別ソルト（探索 `0x5ea4c401` / ホールドアウト `0x401d0e7`）から導出する独立ストリーム。
- **探索**: `--phase search --patch <json>` で、ソースを変えずに `RuleConfig` の調整可能キー（`TUNABLE_KEYS`、WP-5 で `treasurySlotThresholds` を追加）と文明 `effects` を差し替えて評価した。単一スライスへの過適合を避けるため `--seed-offset`（探索フェーズ専用）を追加し、最終候補は探索範囲内の互いに素な複数スライス（ferro: セル1 は seed +100〜+299 と +300〜+499、セル3 は +0 / +1000 / +2000、spore: セル1 は +1000〜+1199 と +2500〜+2699 の対比較、セル3 は +0 / +1000 / +2500）で確認した。
- **ロックとホールドアウト**: 確定値を `src/core/islands/{ferro-cogs,spore-veins}.ts` へ書き、探索パッチをロック後ソースに当てても ruleset revision が変わらない（`22ecad9b` / `0d43cae7` で一致）ことを確認してから、`--phase holdout`（`--patch` は拒否）を **1 回だけ** 実行した。ホールドアウトの結果を見て数値を変えていない。
- **局数の事前固定**: 点推定 45〜55% 判定の標本誤差（N=100 では標準誤差約 5pt）を抑えるため、ホールドアウト実行前にスクリプト既定値をセル1 `N=400`（下限 100）・セル3 各 `N=400`（下限 100）へ引き上げた。セル2 `N=1000`・セル4 `N=60` は従来どおり。

## 探索の経過（主要な観測）

### ferro_cogs

| 段階 | 構成（抜粋） | セル1 S・平均T | 観測 |
| --- | --- | --- | --- |
| 仮値 | 移動2・HP6・徴兵10・経済96/科学34 | 33.0%・6.54T（陥落10%） | 後手 B 有利、首都陥落 < 12% |
| 移動2 の 7 構成 | 経済・科学・HP・攻撃・徴兵を個別に変更 | 32.0〜38.8%・6.5〜7.1T | 後手有利が構造的。移動2 は採らない |
| 移動3（j5 系） | HP7・ATK4・施設 5/6/3・産出 1/1 | 51.0%・6.26T | 平均T 不足（首都陥落が 4T 前後に集中） |
| 首都陥落の再生確認 | — | — | 序盤陥落は戦闘ではなく、守備兵の離れた首都へ側道・鉄橋経由で 3 歩移動の部隊が入るもの。HP 増（8〜9）は効かない |
| 徴兵 7→6、経済 124〜136・科学 38〜44 | — | 46〜50%・6.5〜6.98T | 安い徴兵で陥落比率が下がり、経済・科学の決着が 8T 台へ |
| HP8〜9 系 | 科学産出 1〜2 | セル2 55.6〜59.6% | 霧遵守 AI の科学勝利が 60〜73%、A 有利。HP7・科学産出1（確定構成）で 48.5% / 50.8%（2 スライス） |
| 確定（t1） | 移動3・HP7・ATK4・徴兵6・施設5/6/3・産出1/1・接続7・資金136・大機関時代38 | 48.5% / 47.5%（2 スライス各 200）・6.98T / 7.16T | — |
| 文明 | 科学 -4 / 偵察 視界のみ | 科学 55.0%（2 スライス）、偵察 44.6〜47.5% | 科学 -2 で 52.8〜53.0%。偵察は視界モード（first_step / every_step / range2）を問わず 45〜47%、終端技術 -4 を足して 47.5〜51.9% |

### spore_veins

| 構成 | セル1 S（seed +1000〜 / +2500〜、各 200） | 観測 |
| --- | --- | --- |
| 接続8・資金90（M10） | 42.0%（+0〜、N=100） | 経済勝利が後手 B に偏る |
| 接続8・資金100 | 48.8% / 42.0% | 当初探索（+0〜、N=100）の 48.5% はスライス依存 |
| 資金110 / 120・ATK4・徴兵6・接続10・資金95＋接続9 | 42.5〜48.5% | 改善なし |
| **接続9・資金100（確定）** | **50.7% / 45.0%** | 同一 seed 対比較で接続8 比 +2〜3pt |
| 軍事文明 Combat＋地形無視1 | セル3 44.5〜47.9%（3 スライス） | 地形無視2 は不変（地形防御 1 で頭打ち）、戦闘技術コスト 8 / 10 も改善なし |
| **軍事文明 地形無視1 のみ（確定）** | セル3 51.2〜52.3%（3 スライス） | 初期 Combat は霧遵守 AI で約 -5pt に働いた |

## メカニズム実効トレース（ホールドアウト全セル合算、コマンド列の再生イベントから）

- **島2 鉄橋（`initialRoads` の陸路 15・20）**: 決着 3059 局中、勝者部隊が鉄橋へ進入した勝利 1813 局、終局時に鉄橋が勝者の補給接続領に含まれる勝利 1304 局（鉄橋進入 平均 2.58 回/局）。例: セル1 seed 20291500（A 席）勝者 A CapitalFall 2T。
- **島3 森再生・初領有回復・紋章**: CaptureHeal 発生 2617 局、TerrainRegenerate 発生 1130 局、勝者が両方を得た勝利の例 セル1 seed 20291531（A 席、勝者 A CapitalFall 8T）。紋章獲得 6969 回、代替ボーナス変換（上限超過・重複）1407 回、紋章3個到達 27 局（うち勝者 12 局。例 セル1 seed 20291500、勝者 B EconomicVictory 7T）。上限超過の決定論的到達は既存の専用小型フィクスチャ（`tests/unit/core-m14-islands.test.ts`）でも確認済み。

## 島1 astral_sanctuary の決定論一致（`--phase parity`）

```
- seed 20311500〜（探索・ホールドアウトと非重複）、25 文明組合せ全件
- (a) mcts-fullinfo 自己対局（iterations=20、各組合せ 1 seed）: 勝者・決着理由・ターン・VP・全コマンド列・終局技術・霧設定を比較 — 25 局（2387 手）中 不一致 0 局 → PASS（100% 一致）
- (b) noisy-heuristic 旧経路コマンド列の両エンジン再生（各組合せ 8 seed）: 各手の受理・イベント列・状態ダイジェスト・終局を比較（島経路のみの表現キー archetypeId・resourceSlotId・instantEffects・sourceKind は除外） — 200 局（23421 手）中 不一致 0 局 → PASS（100% 一致）
- 参考（合否外）: noisy-heuristic 自己対局を両経路で直接比べた一致 0/200 局。
- 総合: PASS
```

- **(b) を再生比較にした理由**: 旧版の `runParity` は noisy-heuristic 自己対局を両経路で直接比べ、225 局中 200 局（noisy 全局）で不一致になっていた。原因はエンジンではなく AI の観測入力の差である。島経路の `PublicRulesetView` は Ruleset の常在効果（島1 文明の `iron_atk` 等、`connectedEmpire`）を公開するため、`src/core/ai.ts:830` `islandMeleeCandidates` の `predictObservedMeleeCombat(...).hasHiddenUncertainty` が真になり、`uncertainty = 4 * v.w.caution`（例: 26 → 22）が近接攻撃候補から引かれる。最上位候補は同じため貪欲 heuristic の手は一致するが、noisy-heuristic の softmax では次点以下の抽選確率が変わり、seed 20311500 では 15 手目で分岐した。M14-A1 承認済みの `ai.ts` / `observation.ts` / `astral-sanctuary.ts` は変更せず、(a) 全情報探索の完全一致で AI 経路を、(b) 同一コマンド列の両エンジン再生でルール・エンジンの決定論一致を確認する構成に分けた。
- **除外キー**: (b) の比較から除いた 4 キーは島経路だけが付ける表現上の注記（ユニットの既定アーキタイプ ID、タイルの資源スロット参照、遺跡候補の効果プリミティブ列、自動回復の出所）。50 局の全手比較で、島経路と旧経路の差はこの 4 キーの有無だけで、値の食い違い・受理差・終局差は 0 件だった。

## 再現手順

```
node scripts/balance-research/m14-island-balance.ts --phase holdout --island both --out docs/reports/M14-islands-balance-report.md --json scripts/balance-research/results/m14-holdout.json
node scripts/balance-research/m14-island-balance.ts --phase parity
```
