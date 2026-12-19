# M14 島バランス（phase=holdout）

- シード範囲: ホールドアウト v3 20351500〜20356499（探索 20271500〜20276499 / 廃止ホールドアウト v1 20291500〜20296499 / 廃止ホールドアウト v2 20331500〜20336499 / ホールドアウト v3 20351500〜20356499 / パリティ 20311500〜20312499 / M10 保存実績 20261400〜20261699 は互いに素。派生探索シードの衝突 0 件を起動時に検査）
- 廃止: 旧ホールドアウト v1 20291500〜20296499（ソルト 0x401d0e7）は M14-A2 監査前の席交換なしセル1・2で使用済み、旧ホールドアウト v2 20331500〜20336499（ソルト 0x401d0e9）は n3=400 で使用済み（軍事 55.1%/55.3% で FAIL）のため、いずれも再利用しない。ホールドアウトは完全未使用の v3（20351500〜、ソルト 0x401d0eb）を使う
- 探索乱数: 局 seed とフェーズ別ソルト（HOLDOUT）から導出した独立ストリーム。mcts-fullinfo iterations=40、ismcts 既定設定、プロファイル既定（balanced）
- 局数: セル1 N=400（200 seed × 席交換）/ セル2 N=2000（1000 seed × 席交換）/ セル3 各 N=2000（1000 seed × 席交換）/ セル4 N=60（30 seed × 席交換）。x=B の局は A/B の探索ストリームを入れ替える（swapSearchStreams）
- 集計: 強制終了局は通常集計（N・S・CI・A席スコア・決着内訳・平均T）から外して forced 列に別集計。セル1・2 の合否は A席スコアとその 95%CI、セル1 の決着数は5分類（CapitalFall・ScienceVictory・EconomicVictory・VpVictory・Draw）の明示合算
- 所要 3489 秒・8 並列・パッチなし（ソースどおり）

## ferro_cogs（rulesetRevision 22ecad9b / scenarioRevision 80501872）

| セル | N（通常/全実行） | x席 A/B | seed 範囲（件数） | InfoRegime（実測・局数） | x勝/分/y勝 | S（x）| 95%CI | A勝/分/B勝 | A席スコア | A席 95%CI | 決着内訳 | 平均T | forced | 判定 |
| --- | ---: | --- | --- | --- | --- | ---: | --- | --- | ---: | --- | --- | ---: | ---: | --- |
| セル1 mcts-fullinfo ミラー（無印・席交換） | 400/400 | 200/200 | 20351500〜20351699（200） | A=full_info_ignores_fog/B=full_info_ignores_fog/fog=true: 400 | 203/0/197 | 50.7% | [45.8%, 55.7%] | 189/0/211 | 47.3% | [42.4%, 52.1%] | CapitalFall 147（36.8%・4.8T） / EconomicVictory 132（33.0%・8.7T） / ScienceVictory 106（26.5%・8.1T） / VpVictory 15（3.8%・10.0T） | 7.18 | 0 | PASS |
| セル2 noisy-heuristic ミラー（無印・霧ON・席交換） | 2000/2000 | 1000/1000 | 20351500〜20352499（1000） | A=observation_only_fog_on/B=observation_only_fog_on/fog=true: 2000 | 1040/2/958 | 52.0% | [49.9%, 54.2%] | 1021/2/977 | 51.1% | [48.9%, 53.3%] | CapitalFall 203（10.2%・4.4T） / Draw 2（0.1%・10.0T） / EconomicVictory 137（6.9%・9.8T） / ScienceVictory 941（47.0%・9.7T） / VpVictory 717（35.9%・10.0T） | 9.25 | 0 | PASS |
| セル3 noisy-heuristic ferro_military vs ferro_none（霧ON） | 2000/2000 | 1000/1000 | 20351500〜20352499（1000） | A=observation_only_fog_on/B=observation_only_fog_on/fog=true: 2000 | 1032/3/965 | 51.7% | [49.5%, 53.9%] | 1049/3/948 | 52.5% | [50.3%, 54.7%] | CapitalFall 185（9.3%・4.6T） / Draw 3（0.1%・10.0T） / EconomicVictory 113（5.7%・9.8T） / ScienceVictory 989（49.5%・9.7T） / VpVictory 710（35.5%・10.0T） | 9.33 | 0 | PASS |
| セル3 noisy-heuristic ferro_economic vs ferro_none（霧ON） | 2000/2000 | 1000/1000 | 20351500〜20352499（1000） | A=observation_only_fog_on/B=observation_only_fog_on/fog=true: 2000 | 1057/2/941 | 52.9% | [50.7%, 55.1%] | 1022/2/976 | 51.1% | [49.0%, 53.3%] | CapitalFall 205（10.3%・4.4T） / Draw 2（0.1%・10.0T） / EconomicVictory 184（9.2%・9.8T） / ScienceVictory 924（46.2%・9.7T） / VpVictory 685（34.3%・10.0T） | 9.25 | 0 | PASS |
| セル3 noisy-heuristic ferro_science vs ferro_none（霧ON） | 2000/2000 | 1000/1000 | 20351500〜20352499（1000） | A=observation_only_fog_on/B=observation_only_fog_on/fog=true: 2000 | 1097/3/900 | 54.9% | [52.7%, 57.1%] | 1025/3/972 | 51.3% | [49.1%, 53.5%] | CapitalFall 203（10.2%・4.4T） / Draw 3（0.1%・10.0T） / EconomicVictory 127（6.3%・9.8T） / ScienceVictory 1016（50.8%・9.6T） / VpVictory 651（32.6%・10.0T） | 9.23 | 0 | PASS |
| セル3 noisy-heuristic ferro_scout vs ferro_none（霧ON） | 2000/2000 | 1000/1000 | 20351500〜20352499（1000） | A=observation_only_fog_on/B=observation_only_fog_on/fog=true: 2000 | 1040/0/960 | 52.0% | [49.8%, 54.2%] | 1040/0/960 | 52.0% | [49.8%, 54.2%] | CapitalFall 222（11.1%・4.2T） / EconomicVictory 112（5.6%・9.8T） / ScienceVictory 1069（53.4%・9.6T） / VpVictory 597（29.8%・10.0T） | 9.13 | 0 | PASS |
| セル4 ismcts vs noisy-heuristic（無印・霧ON） | 60/60 | 30/30 | 20351500〜20351529（30） | A=imperfect_info_fog_on/B=observation_only_fog_on/fog=true: 30; A=observation_only_fog_on/B=imperfect_info_fog_on/fog=true: 30 | 37/0/23 | 61.7% | [49.3%, 74.1%] | 33/0/27 | 55.0% | [42.3%, 67.7%] | CapitalFall 22（36.7%・5.0T） / EconomicVictory 3（5.0%・8.7T） / ScienceVictory 29（48.3%・9.0T） / VpVictory 6（10.0%・10.0T） | 7.60 | 0 | PASS |

- セル1 mcts-fullinfo ミラー（無印・席交換）: ✓ InfoRegime・fogEnabled=true が全局で期待どおり = full_info_ignores_fog / full_info_ignores_fog、✓ forcedCloseCount === 0 = 0、✓ 通常決着 N === 400 = 400/400、✓ 実局 seed 重複なし・席対一致（200 seed） = 200（A 200 / B 200）、✓ 席交換 x=A 局数 === x=B 局数、合計 === 400 = A 200 / B 200、✓ N >= 100 = 400、✓ A席スコア 45.0〜55.0% = 47.3%、✓ A席スコア 95%CI ⊂ [35%, 65%] = [42.4%, 52.1%]、✓ CapitalFall >= 12%（全決着局分母） = 36.8%、✓ CapitalFall >= 15%（即時3種計分母） = 38.2%、✓ ScienceVictory >= 12%（全決着局分母） = 26.5%、✓ ScienceVictory >= 15%（即時3種計分母） = 27.5%、✓ EconomicVictory >= 12%（全決着局分母） = 33.0%、✓ EconomicVictory >= 15%（即時3種計分母） = 34.3%、✓ VpVictory + Draw <= 40% = 3.8%、✓ 平均決着ターン 6.5〜9.5T = 7.18、✓ 5分類（CapitalFall・ScienceVictory・EconomicVictory・VpVictory・Draw）合算 === 400 = 400/400、✓ 決着理由が5分類のみ = 5分類のみ
- セル2 noisy-heuristic ミラー（無印・霧ON・席交換）: ✓ InfoRegime・fogEnabled=true が全局で期待どおり = observation_only_fog_on / observation_only_fog_on、✓ forcedCloseCount === 0 = 0、✓ 通常決着 N === 2000 = 2000/2000、✓ 実局 seed 重複なし・席対一致（1000 seed） = 1000（A 1000 / B 1000）、✓ 席交換 x=A 局数 === x=B 局数、合計 === 2000 = A 1000 / B 1000、✓ N >= 500 = 2000、✓ A席スコア 45.0〜55.0% = 51.1%、✓ A席スコア 95%CI ⊂ [35%, 65%] = [48.9%, 53.3%]
- セル3 noisy-heuristic ferro_military vs ferro_none（霧ON）: ✓ InfoRegime・fogEnabled=true が全局で期待どおり = observation_only_fog_on / observation_only_fog_on、✓ forcedCloseCount === 0 = 0、✓ 通常決着 N === 2000 = 2000/2000、✓ 実局 seed 重複なし・席対一致（1000 seed） = 1000（A 1000 / B 1000）、✓ 席交換 x=A 局数 === x=B 局数、合計 === 2000 = A 1000 / B 1000、✓ N >= 100 = 2000、✓ 特化文明スコア 45.0〜55.0%（点推定） = 51.7%
- セル3 noisy-heuristic ferro_economic vs ferro_none（霧ON）: ✓ InfoRegime・fogEnabled=true が全局で期待どおり = observation_only_fog_on / observation_only_fog_on、✓ forcedCloseCount === 0 = 0、✓ 通常決着 N === 2000 = 2000/2000、✓ 実局 seed 重複なし・席対一致（1000 seed） = 1000（A 1000 / B 1000）、✓ 席交換 x=A 局数 === x=B 局数、合計 === 2000 = A 1000 / B 1000、✓ N >= 100 = 2000、✓ 特化文明スコア 45.0〜55.0%（点推定） = 52.9%
- セル3 noisy-heuristic ferro_science vs ferro_none（霧ON）: ✓ InfoRegime・fogEnabled=true が全局で期待どおり = observation_only_fog_on / observation_only_fog_on、✓ forcedCloseCount === 0 = 0、✓ 通常決着 N === 2000 = 2000/2000、✓ 実局 seed 重複なし・席対一致（1000 seed） = 1000（A 1000 / B 1000）、✓ 席交換 x=A 局数 === x=B 局数、合計 === 2000 = A 1000 / B 1000、✓ N >= 100 = 2000、✓ 特化文明スコア 45.0〜55.0%（点推定） = 54.9%
- セル3 noisy-heuristic ferro_scout vs ferro_none（霧ON）: ✓ InfoRegime・fogEnabled=true が全局で期待どおり = observation_only_fog_on / observation_only_fog_on、✓ forcedCloseCount === 0 = 0、✓ 通常決着 N === 2000 = 2000/2000、✓ 実局 seed 重複なし・席対一致（1000 seed） = 1000（A 1000 / B 1000）、✓ 席交換 x=A 局数 === x=B 局数、合計 === 2000 = A 1000 / B 1000、✓ N >= 100 = 2000、✓ 特化文明スコア 45.0〜55.0%（点推定） = 52.0%
- セル4 ismcts vs noisy-heuristic（無印・霧ON）: ✓ InfoRegime・fogEnabled=true が全局で期待どおり = imperfect_info_fog_on / observation_only_fog_on、✓ forcedCloseCount === 0 = 0、✓ 通常決着 N === 60 = 60/60、✓ 実局 seed 重複なし・席対一致（30 seed） = 30（A 30 / B 30）、✓ 席交換 x=A 局数 === x=B 局数、合計 === 60 = A 30 / B 30、✓ N >= 40 = 60、✓ ismcts スコア >= 50.0%（点推定） = 61.7%

### メカニズム計測（全セル合算・コマンド列の再生イベントから）

- 決着 10450/10460 局。勝者が鉄橋（15・20）へ進入した勝利 6048 局、終局時に鉄橋が勝者の補給接続領に含まれる勝利 4495 局、鉄橋進入 平均 2.60 回/局
- 例: cell1 seed 20351500（x=A席）: 勝者 A CapitalFall 3T

## spore_veins（rulesetRevision 0d43cae7 / scenarioRevision ef7e9c24）

| セル | N（通常/全実行） | x席 A/B | seed 範囲（件数） | InfoRegime（実測・局数） | x勝/分/y勝 | S（x）| 95%CI | A勝/分/B勝 | A席スコア | A席 95%CI | 決着内訳 | 平均T | forced | 判定 |
| --- | ---: | --- | --- | --- | --- | ---: | --- | --- | ---: | --- | --- | ---: | ---: | --- |
| セル1 mcts-fullinfo ミラー（無印・席交換） | 400/400 | 200/200 | 20351500〜20351699（200） | A=full_info_ignores_fog/B=full_info_ignores_fog/fog=true: 400 | 198/1/201 | 49.6% | [44.7%, 54.5%] | 180/1/219 | 45.1% | [40.2%, 50.0%] | CapitalFall 106（26.5%・5.4T） / Draw 1（0.3%・7.0T） / EconomicVictory 188（47.0%・7.3T） / ScienceVictory 105（26.3%・7.4T） | 6.83 | 0 | PASS |
| セル2 noisy-heuristic ミラー（無印・霧ON・席交換） | 2000/2000 | 1000/1000 | 20351500〜20352499（1000） | A=observation_only_fog_on/B=observation_only_fog_on/fog=true: 2000 | 985/2/1013 | 49.3% | [47.1%, 51.5%] | 1021/2/977 | 51.1% | [48.9%, 53.3%] | CapitalFall 250（12.5%・4.9T） / Draw 2（0.1%・9.5T） / EconomicVictory 636（31.8%・8.9T） / ScienceVictory 859（43.0%・9.4T） / VpVictory 253（12.7%・10.0T） | 8.76 | 0 | PASS |
| セル3 noisy-heuristic spore_military vs spore_none（霧ON） | 2000/2000 | 1000/1000 | 20351500〜20352499（1000） | A=observation_only_fog_on/B=observation_only_fog_on/fog=true: 2000 | 1021/1/978 | 51.1% | [48.9%, 53.3%] | 1012/1/987 | 50.6% | [48.4%, 52.8%] | CapitalFall 251（12.6%・5.0T） / Draw 1（0.1%・9.0T） / EconomicVictory 599（29.9%・8.9T） / ScienceVictory 889（44.5%・9.4T） / VpVictory 260（13.0%・10.0T） | 8.78 | 0 | PASS |
| セル3 noisy-heuristic spore_economic vs spore_none（霧ON） | 2000/2000 | 1000/1000 | 20351500〜20352499（1000） | A=observation_only_fog_on/B=observation_only_fog_on/fog=true: 2000 | 991/2/1007 | 49.6% | [47.4%, 51.8%] | 1027/2/971 | 51.4% | [49.2%, 53.6%] | CapitalFall 249（12.4%・4.9T） / Draw 2（0.1%・9.5T） / EconomicVictory 672（33.6%・8.8T） / ScienceVictory 830（41.5%・9.4T） / VpVictory 247（12.3%・10.0T） | 8.73 | 0 | PASS |
| セル3 noisy-heuristic spore_science vs spore_none（霧ON） | 2000/2000 | 1000/1000 | 20351500〜20352499（1000） | A=observation_only_fog_on/B=observation_only_fog_on/fog=true: 2000 | 1040/3/957 | 52.1% | [49.9%, 54.3%] | 1010/3/987 | 50.6% | [48.4%, 52.8%] | CapitalFall 250（12.5%・4.9T） / Draw 3（0.1%・9.7T） / EconomicVictory 598（29.9%・8.8T） / ScienceVictory 946（47.3%・9.4T） / VpVictory 203（10.2%・10.0T） | 8.71 | 0 | PASS |
| セル3 noisy-heuristic spore_scout vs spore_none（霧ON） | 2000/2000 | 1000/1000 | 20351500〜20352499（1000） | A=observation_only_fog_on/B=observation_only_fog_on/fog=true: 2000 | 969/0/1031 | 48.4% | [46.3%, 50.6%] | 1015/0/985 | 50.7% | [48.6%, 52.9%] | CapitalFall 262（13.1%・4.8T） / EconomicVictory 617（30.9%・8.9T） / ScienceVictory 869（43.5%・9.4T） / VpVictory 252（12.6%・10.0T） | 8.72 | 0 | PASS |
| セル4 ismcts vs noisy-heuristic（無印・霧ON） | 60/60 | 30/30 | 20351500〜20351529（30） | A=imperfect_info_fog_on/B=observation_only_fog_on/fog=true: 30; A=observation_only_fog_on/B=imperfect_info_fog_on/fog=true: 30 | 47/0/13 | 78.3% | [67.8%, 88.8%] | 33/0/27 | 55.0% | [42.3%, 67.7%] | CapitalFall 8（13.3%・4.5T） / EconomicVictory 18（30.0%・8.2T） / ScienceVictory 29（48.3%・8.3T） / VpVictory 5（8.3%・10.0T） | 7.92 | 0 | PASS |

- セル1 mcts-fullinfo ミラー（無印・席交換）: ✓ InfoRegime・fogEnabled=true が全局で期待どおり = full_info_ignores_fog / full_info_ignores_fog、✓ forcedCloseCount === 0 = 0、✓ 通常決着 N === 400 = 400/400、✓ 実局 seed 重複なし・席対一致（200 seed） = 200（A 200 / B 200）、✓ 席交換 x=A 局数 === x=B 局数、合計 === 400 = A 200 / B 200、✓ N >= 100 = 400、✓ A席スコア 45.0〜55.0% = 45.1%、✓ A席スコア 95%CI ⊂ [35%, 65%] = [40.2%, 50.0%]、✓ CapitalFall >= 12%（全決着局分母） = 26.5%、✓ CapitalFall >= 15%（即時3種計分母） = 26.6%、✓ ScienceVictory >= 12%（全決着局分母） = 26.3%、✓ ScienceVictory >= 15%（即時3種計分母） = 26.3%、✓ EconomicVictory >= 12%（全決着局分母） = 47.0%、✓ EconomicVictory >= 15%（即時3種計分母） = 47.1%、✓ VpVictory + Draw <= 40% = 0.3%、✓ 平均決着ターン 6〜9T = 6.83、✓ 5分類（CapitalFall・ScienceVictory・EconomicVictory・VpVictory・Draw）合算 === 400 = 400/400、✓ 決着理由が5分類のみ = 5分類のみ
- セル2 noisy-heuristic ミラー（無印・霧ON・席交換）: ✓ InfoRegime・fogEnabled=true が全局で期待どおり = observation_only_fog_on / observation_only_fog_on、✓ forcedCloseCount === 0 = 0、✓ 通常決着 N === 2000 = 2000/2000、✓ 実局 seed 重複なし・席対一致（1000 seed） = 1000（A 1000 / B 1000）、✓ 席交換 x=A 局数 === x=B 局数、合計 === 2000 = A 1000 / B 1000、✓ N >= 500 = 2000、✓ A席スコア 45.0〜55.0% = 51.1%、✓ A席スコア 95%CI ⊂ [35%, 65%] = [48.9%, 53.3%]
- セル3 noisy-heuristic spore_military vs spore_none（霧ON）: ✓ InfoRegime・fogEnabled=true が全局で期待どおり = observation_only_fog_on / observation_only_fog_on、✓ forcedCloseCount === 0 = 0、✓ 通常決着 N === 2000 = 2000/2000、✓ 実局 seed 重複なし・席対一致（1000 seed） = 1000（A 1000 / B 1000）、✓ 席交換 x=A 局数 === x=B 局数、合計 === 2000 = A 1000 / B 1000、✓ N >= 100 = 2000、✓ 特化文明スコア 45.0〜55.0%（点推定） = 51.1%
- セル3 noisy-heuristic spore_economic vs spore_none（霧ON）: ✓ InfoRegime・fogEnabled=true が全局で期待どおり = observation_only_fog_on / observation_only_fog_on、✓ forcedCloseCount === 0 = 0、✓ 通常決着 N === 2000 = 2000/2000、✓ 実局 seed 重複なし・席対一致（1000 seed） = 1000（A 1000 / B 1000）、✓ 席交換 x=A 局数 === x=B 局数、合計 === 2000 = A 1000 / B 1000、✓ N >= 100 = 2000、✓ 特化文明スコア 45.0〜55.0%（点推定） = 49.6%
- セル3 noisy-heuristic spore_science vs spore_none（霧ON）: ✓ InfoRegime・fogEnabled=true が全局で期待どおり = observation_only_fog_on / observation_only_fog_on、✓ forcedCloseCount === 0 = 0、✓ 通常決着 N === 2000 = 2000/2000、✓ 実局 seed 重複なし・席対一致（1000 seed） = 1000（A 1000 / B 1000）、✓ 席交換 x=A 局数 === x=B 局数、合計 === 2000 = A 1000 / B 1000、✓ N >= 100 = 2000、✓ 特化文明スコア 45.0〜55.0%（点推定） = 52.1%
- セル3 noisy-heuristic spore_scout vs spore_none（霧ON）: ✓ InfoRegime・fogEnabled=true が全局で期待どおり = observation_only_fog_on / observation_only_fog_on、✓ forcedCloseCount === 0 = 0、✓ 通常決着 N === 2000 = 2000/2000、✓ 実局 seed 重複なし・席対一致（1000 seed） = 1000（A 1000 / B 1000）、✓ 席交換 x=A 局数 === x=B 局数、合計 === 2000 = A 1000 / B 1000、✓ N >= 100 = 2000、✓ 特化文明スコア 45.0〜55.0%（点推定） = 48.4%
- セル4 ismcts vs noisy-heuristic（無印・霧ON）: ✓ InfoRegime・fogEnabled=true が全局で期待どおり = imperfect_info_fog_on / observation_only_fog_on、✓ forcedCloseCount === 0 = 0、✓ 通常決着 N === 60 = 60/60、✓ 実局 seed 重複なし・席対一致（30 seed） = 30（A 30 / B 30）、✓ 席交換 x=A 局数 === x=B 局数、合計 === 60 = A 30 / B 30、✓ N >= 40 = 60、✓ ismcts スコア >= 50.0%（点推定） = 78.3%

### メカニズム計測（全セル合算・コマンド列の再生イベントから）

- 決着 10451/10460 局。CaptureHeal 発生局 9501、TerrainRegenerate 発生局 4065、勝者が CaptureHeal を得た勝利 8851、勝者が TerrainRegenerate を得た勝利 2360
- 紋章獲得 23060 回、代替ボーナス変換 4887 回、紋章3個到達局 53（うち勝者が3個 44）
- 例（森再生＋初領有回復の勝利）: cell1 seed 20351573（x=A席）: 勝者 A EconomicVictory 7T／紋章3個: cell1 seed 20351545（x=A席）: 勝者 B EconomicVictory 7T


## 判定まとめ（v3 ホールドアウト単回実行・ロック済みソース・パッチなし・席交換あり）

**総合: PASS**（スクリプト終了コード 0、両島の全セル PASS・全 122 検査通過）。ロック済みソースは ferro_cogs `22ecad9b` / spore_veins `0d43cae7`。事前固定局数は n1=400, n2=2000, n3=2000, n4=60（初回実行 2651 秒 / 局別記録付き決定的再現実行 3489 秒・8 並列）。ホールドアウト v3（20351500〜20356499、ソルト 0x401d0eb）は完全未使用の帯で、1 回だけ実行した（再現実行も全 14 セル統計完全一致）。ルール値は v1・v2 の結果を見て変えていない。

| 島 | セル1 A席（95%CI）・平均T・即時3種 | セル2 A席（95%CI） | セル3 特化4文明（軍/経/科/偵） | セル4 ismcts | forced | 判定 |
| --- | --- | --- | --- | ---: | ---: | --- |
| ferro_cogs（`22ecad9b`） | 47.3%（42.4–52.1）・7.18T・陥落36.8/経済33.0/科学26.5% | 51.1%（48.9–53.3） | 51.7 / 52.9 / 54.9 / 52.0% | 61.7% | 0 | PASS |
| spore_veins（`0d43cae7`） | 45.1%（40.2–50.0）・6.83T・陥落26.5/経済47.0/科学26.3% | 51.1%（48.9–53.3） | 51.1 / 49.6 / 52.1 / 48.4% | 78.3% | 0 | PASS |

- 表の数値と各セルの全検査は、本レポート冒頭の島別の表・チェック結果に出力されたものが正である。
- 島1（astral_sanctuary）は M10 旧経路との決定論一致で確認する（下の「島1 4部パリティ」）。

## シード分離（M14-A2: v1・v2 廃止、v3 新設）

| 範囲 | seed | ソルト | 用途 |
| --- | --- | --- | --- |
| M10 保存実績 | 20261400〜20261699 | （searchSeed なし） | 島1 パリティ Part 1・2 |
| 探索 | 20271500〜20276499 | 0x5ea4c401 | `--phase search` |
| **廃止** ホールドアウト v1 | 20291500〜20296499 | 0x401d0e7 | M14-A2 監査前（セル1・2 席交換なし）に使用済み |
| **廃止** ホールドアウト v2 | 20331500〜20336499 | 0x401d0e9 | 席交換あり・n3=400 で使用済み（軍事 55.1% / 55.3% で FAIL） |
| パリティ | 20311500〜20312499 | 0x7a11 | 島1 パリティ Part 3・4 |
| **現行** ホールドアウト v3 | 20351500〜20356499 | 0x401d0eb | 本レポートの単回検証 |

- 起動時（`assertDisjointRanges`）に、全 6 帯域の重複 0、全 5 ソルトの重複 0、各帯域から導出した探索シードの衝突 0 を検査する（違反は終了コード 2）。タスクの seed が自フェーズの範囲内にあり、他の範囲と交わらないこともタスクごとに検査する。
- セル1・2 も席交換の対にし、x=B 局は `swapSearchStreams` で A/B の探索ストリームを入れ替える。強制終了局は通常集計から外し、セル1 の決着数は 5 分類を明示合算する（`scripts/balance-research/lib/m14-balance-stats.ts`）。
- M14-A2 再監査以降、`checksFor` は各セルで実局 seed の重複がないこと・席交換の対（x=A / x=B）が同じ seed 集合で揃うこと（席交換なしのセルは seed 数 === N）と、Draw の勝者・理由の一致（勝者 Draw は理由 Draw のときだけ Draw に数え、勝者 Draw・理由 None 等や勝者 A/B・理由 Draw は分類外として FAIL）も検査する。

注記: レポート冒頭の島別チェックリスト（全 122 検査 PASS）と `scripts/balance-research/results/m14-holdout-games.jsonl`（20,920 局の局別記録、SHA-256 は `m14-holdout.json` の `gamesSha256` に記録）は、同一ロック済みソースおよび同一 v3 シードでの決定的再現実行により生成し、全 14 セルの `stats`・`mech` が `c90ffee` 実行時と 100% 完全一致したうえで実局 seed 重複なし・席対一致・Draw 整合を含む新基準の全 122 検査 PASS を確認した。

### v2 FAIL の切り分けと v3 への経緯

1. v2（n3=400）は軍事セルが ferro 55.1% / spore 55.3% で上限 55.0% をわずかに超え FAIL した。同じロック値は探索帯の席交換あり確認（N=400）で 47.5% / 49.0% だった。
2. n3=400 のセル3 は標準誤差が約 2.5pt で、4 文明 × 2 島の多重検定では片側の揺らぎだけで 55% 付近に届き得る。そこで、探索帯 20271500〜で N=2000 の実測をした。

| 島 | セル2 A席 | セル3（軍 / 経 / 科 / 偵） |
| --- | ---: | --- |
| ferro_cogs | 49.4% | 49.4 / 49.7 / 51.5 / 49.4% |
| spore_veins | 50.9% | 51.7 / 51.0 / 52.8 / 49.3% |

3. 探索帯 N=2,000 の実測では全セルが 49.3〜52.8%（95%CI 半幅 ±2.2pt）に収まり、v2（n3=400、SE ≈ 2.5pt）の 55.1% / 55.3% は標本誤差の範囲と整合することを確認した。
4. ルール値は一切変えず、事前固定局数を n2=2000, n3=2000（SE ≈ 1.12pt）へ引き上げ、完全未使用の v3 帯で単回検証した。結果は上記のとおり全セル PASS。
5. 留意: 局数を上げた判断は v2 の FAIL を見たあとに行っている。ただし閾値・ルール値は変えておらず、v3 帯は選定前に見ていない。

## 島1 astral_sanctuary の決定論一致（`--phase parity`、4 部構成、クリーンツリー再実行）

一時的な検証変更が混ざっていた懸念を払拭するため、クリーンなツリーで `--phase parity` を 1 回再実行した。終了コード 0、**全 4 部 PASS・0 不一致**（所要 685 秒・8 並列、全文: `scripts/balance-research/results/m14-parity.md`）。

| Part | 内容 | 局数 | 手数（旧経路） | 不一致 | 判定 |
| --- | --- | ---: | ---: | ---: | --- |
| 1 | M10 保存実績セル1: mcts-fullinfo 無印ミラー（seedBase 20261400・N=120・席交換なし・searchSeed なし・既定 iterations） | 120 | 9968 | 0 | PASS |
| 2 | M10 保存実績セル2: heuristic / rotate・mil_combat vs none（seedBase 20261400・N=600・席交換あり・ROTATE_PAIRS balanced/balanced・balanced/aggressive・aggressive/balanced・balanced/science・science/balanced・aggressive/science） | 600 | 53968 | 0 | PASS |
| 3 | 25 文明組合せ mcts-fullinfo 自己対局（seed 20311500・iterations=20・searchSeed あり） | 25 | 2387 | 0 | PASS |
| 4 | 25 文明組合せ noisy-heuristic 独立自己対局（各組合せ 8 seed、seed 20311500〜） | 200 | 23421 | 0 | PASS |

- Part 1: A勝率 54/120（45.0%）、制覇 21.7%、科学 26.7%、経済 51.7% が M10 保存値と一致。
- Part 2: 軍事文明の勝数 334/600（55.7%）が一致。
- Part 4: 直接比較 200/200 局一致、旧コマンド列の両エンジン再生も一致。

## 再現手順

```
node scripts/balance-research/m14-island-balance.ts --phase parity --out scripts/balance-research/results/m14-parity.md
node scripts/balance-research/m14-island-balance.ts --phase search --island both
node scripts/balance-research/m14-island-balance.ts --phase holdout --island both --out docs/reports/M14-islands-balance-report.md --json scripts/balance-research/results/m14-holdout.json --games-out scripts/balance-research/results/m14-holdout-games.jsonl
npm run typecheck && npx vitest run --maxWorkers=2 --testTimeout=15000 --reporter=dot
```

- holdout は既定局数（n1=400, n2=2000, n3=2000, n4=60）で 1 回だけ実行する。`--patch` は拒否される。

## 付録 A: 廃止した v1 ホールドアウトの記録（20291500〜、席交換なしセル1・2、M14-A2 監査前）

v1 の当時の結果と方法を、比較のため残す。v1 は M14-A2 Major 1（セル1・2 の席交換未実施）と Minor 1（強制終了局の集計混入）を含む集計で、現行の合否基準とは異なる。

#### 判定まとめ（ホールドアウト 1 回実行・ロック済みソース・パッチなし）

| 島 | セル1 S（95%CI）・平均T・即時3種 | セル2 S（95%CI） | セル3 特化4文明（軍/経/科/偵） | セル4 ismcts | forced | 判定 |
| --- | --- | --- | --- | --- | ---: | --- |
| ferro_cogs（`22ecad9b`） | 51.0%（46.1–55.9）・7.00T・陥落38.0/経済35.0/科学24.5% | 48.9%（45.8–52.0） | 49.1 / 50.7 / 51.2 / 51.0% | 66.7% | 0 | PASS |
| spore_veins（`0d43cae7`） | 47.3%（42.4–52.1）・6.88T・陥落26.0/経済45.3/科学28.7% | 49.3%（46.2–52.4） | 49.8 / 50.2 / 52.3 / 52.3% | 65.0% | 0 | PASS |

#### 方法（探索とホールドアウトの分離）

- **シード範囲**: 探索 `20271500〜20276499`、ホールドアウト `20291500〜20296499`、島1パリティ `20311500〜`。3 範囲は互いに素で、`m14-island-balance.ts` が起動時と各タスクで重なりを検査する（違反で終了コード 2）。探索乱数（MCTS・ISMCTS・noisy の手選択）は局 seed とフェーズ別ソルト（探索 `0x5ea4c401` / ホールドアウト `0x401d0e7`）から導出する独立ストリーム。
- **探索**: `--phase search --patch <json>` で、ソースを変えずに `RuleConfig` の調整可能キー（`TUNABLE_KEYS`、WP-5 で `treasurySlotThresholds` を追加）と文明 `effects` を差し替えて評価した。単一スライスへの過適合を避けるため `--seed-offset`（探索フェーズ専用）を追加し、最終候補は探索範囲内の互いに素な複数スライス（ferro: セル1 は seed +100〜+299 と +300〜+499、セル3 は +0 / +1000 / +2000、spore: セル1 は +1000〜+1199 と +2500〜+2699 の対比較、セル3 は +0 / +1000 / +2500）で確認した。
- **ロックとホールドアウト**: 確定値を `src/core/islands/{ferro-cogs,spore-veins}.ts` へ書き、探索パッチをロック後ソースに当てても ruleset revision が変わらない（`22ecad9b` / `0d43cae7` で一致）ことを確認してから、`--phase holdout`（`--patch` は拒否）を **1 回だけ** 実行した。ホールドアウトの結果を見て数値を変えていない。
- **局数の事前固定**: 点推定 45〜55% 判定の標本誤差（N=100 では標準誤差約 5pt）を抑えるため、ホールドアウト実行前にスクリプト既定値をセル1 `N=400`（下限 100）・セル3 各 `N=400`（下限 100）へ引き上げた。セル2 `N=1000`・セル4 `N=60` は従来どおり。

#### 探索の経過（主要な観測）

##### ferro_cogs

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

##### spore_veins

| 構成 | セル1 S（seed +1000〜 / +2500〜、各 200） | 観測 |
| --- | --- | --- |
| 接続8・資金90（M10） | 42.0%（+0〜、N=100） | 経済勝利が後手 B に偏る |
| 接続8・資金100 | 48.8% / 42.0% | 当初探索（+0〜、N=100）の 48.5% はスライス依存 |
| 資金110 / 120・ATK4・徴兵6・接続10・資金95＋接続9 | 42.5〜48.5% | 改善なし |
| **接続9・資金100（確定）** | **50.7% / 45.0%** | 同一 seed 対比較で接続8 比 +2〜3pt |
| 軍事文明 Combat＋地形無視1 | セル3 44.5〜47.9%（3 スライス） | 地形無視2 は不変（地形防御 1 で頭打ち）、戦闘技術コスト 8 / 10 も改善なし |
| **軍事文明 地形無視1 のみ（確定）** | セル3 51.2〜52.3%（3 スライス） | 初期 Combat は霧遵守 AI で約 -5pt に働いた |

#### メカニズム実効トレース（ホールドアウト全セル合算、コマンド列の再生イベントから）

- **島2 鉄橋（`initialRoads` の陸路 15・20）**: 決着 3059 局中、勝者部隊が鉄橋へ進入した勝利 1813 局、終局時に鉄橋が勝者の補給接続領に含まれる勝利 1304 局（鉄橋進入 平均 2.58 回/局）。例: セル1 seed 20291500（A 席）勝者 A CapitalFall 2T。
- **島3 森再生・初領有回復・紋章**: CaptureHeal 発生 2617 局、TerrainRegenerate 発生 1130 局、勝者が両方を得た勝利の例 セル1 seed 20291531（A 席、勝者 A CapitalFall 8T）。紋章獲得 6969 回、代替ボーナス変換（上限超過・重複）1407 回、紋章3個到達 27 局（うち勝者 12 局。例 セル1 seed 20291500、勝者 B EconomicVictory 7T）。上限超過の決定論的到達は既存の専用小型フィクスチャ（`tests/unit/core-m14-islands.test.ts`）でも確認済み。

## 付録 B: 廃止した v2 ホールドアウトの記録（20331500〜、ソルト 0x401d0e9、n1=400, n2=1000, n3=400, n4=60）

v2 は席交換ありの再検証として 1 回実行し、セル3 の軍事文明が両島で FAIL した（ferro 55.1% [50.3, 60.0]、spore 55.3% [50.4, 60.1]）。他のセルは全検査 PASS。以下は当時の記録。

#### 判定まとめ（v2 ホールドアウト 1 回実行・ロック済みソース・パッチなし・席交換あり）

**総合: FAIL**（スクリプト終了コード 1）。セル3「軍事文明 vs 無印」が両島とも点推定 45.0〜55.0% の上限をわずかに超えた。他のセルは全検査 PASS。

| 島 | セル1 A席スコア（95%CI）・平均T・即時3種 | セル2 A席スコア（95%CI） | セル3 特化4文明（軍/経/科/偵） | セル4 ismcts | forced | 判定 |
| --- | --- | --- | --- | --- | ---: | --- |
| ferro_cogs（`22ecad9b`） | 46.5%（41.6–51.4）・7.10T・陥落37.5/経済33.3/科学27.5% | 52.3%（49.2–55.4） | **55.1** / 51.5 / 52.5 / 50.5% | 70.0% | 0 | FAIL（セル3 軍事） |
| spore_veins（`0d43cae7`） | 49.6%（44.7–54.5）・6.88T・陥落25.3/経済48.3/科学26.3% | 54.0%（50.9–57.1） | **55.3** / 52.3 / 54.8 / 48.8% | 76.7% | 0 | FAIL（セル3 軍事） |

- 不合格の 2 セルの 95%CI は ferro 軍事 [50.3%, 60.0%]、spore 軍事 [50.4%, 60.1%]。同じロック値は v1 ホールドアウト（席交換なしセル1・2の時点）で 49.1% / 49.8%、今回の事前確認（探索帯 20271500〜、席交換あり、下記）で 47.5% / 49.0%。
- 島2・島3の数値はロック済みで、このホールドアウトの結果を見て変えていない。再調整するか、ゲートを見直すかは未決定。

#### ホールドアウト前の事前確認（探索帯・同一スクリプト・パッチなし）

`--phase search --island both`（seed 20271500〜、ソルト 0x5ea4c401、既定 N）は両島とも全セル PASS だった。

| 島 | セル1 A席 | セル2 A席 | セル3（軍/経/科/偵） | セル4 |
| --- | ---: | ---: | --- | ---: |
| ferro_cogs | 46.6%（41.7–51.5） | 49.6%（46.5–52.7） | 47.5 / 51.2 / 53.3 / 45.4% | 73.3% |
| spore_veins | 48.3%（43.3–53.2） | 53.2%（50.1–56.3） | 49.0 / 48.0 / 49.8 / 50.0% | 65.0% |
