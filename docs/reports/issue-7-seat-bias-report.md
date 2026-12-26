# Issue #7 席の偏りの確認（M17-D02）

## 結論（1行）

**偏りは小さいNのせいではない。12/18 の大きな偏り（20.0%／72.5%）と同様の傾向は、別シードで当時のコード（`5a8acca`）でも再現し（astral 15.5%／spore 71.0%、首都陥落 0）、主因は小さいNではなく、決定論の `heuristic` がタイル番号順で同点を崩すことによる初期位置依存と整合する（12/18 の元シードは未記録のため、当日の値そのものの原因とは断定しない）。`noisy-heuristic` に残る A席優勢（astral・spore で約57〜62%）は先手によるもので、spore では M16 の戦支度 +1 が先手の有利を大きくしている。**

- 小さいN: 否定。N=40 と N=200 で向きも大きさも変わらない（astral 37.5%→37.5%、spore 97.5%→97.0%。12/18 時点のコードでは 10.0%→15.5%、85.0%→71.0%）。
- 方針: 決定論の `heuristic` は、初期位置と席の両方の偏りを大きく増幅する。勝率を測る道具には使えない。
- 初期位置: `heuristic`（塩なし）では入替盤面で向きが反転する（spore 97.0%→47.5%、ferro 26.0%→69.5%）。同点崩しに塩を入れると通常盤面と入替盤面が一致するので、原因はタイル番号の向きだと分かる。`noisy-heuristic` ではこの効果がほぼ消える。
- 先手: `noisy-heuristic` は通常盤面と入替盤面がほぼ同じ値になり、A席（先手）が優勢になる。M14 型の席交換対でも astral 56.5%［51.6, 61.4］、spore 57.5%［52.6, 62.4］と 50% を上回る。spore の偏りは戦支度を 0 にすると 46.8% まで下がる（同じシードで 60.3%）。

## 前提

| 項目 | 値 |
|---|---|
| 実行コミット | `d390805`（ブランチ `autonomous/issues-2026-12-27`）。`src/` は HEAD と同じで、未コミットなのは計測スクリプトだけ。12/18 の再現は `5a8acca` のコードを `git archive` で `/tmp` に展開して実行した（作業ツリーは変えていない） |
| 情報前提 | **`observation_only_fog_on`**（`fogEnabled=true`、AI は観測射影 `buildAiDecisionContext` だけで判断）。全局で `infoRegime` と席別の `seatInfoRegimes` を実測値で検査した |
| 島 | `astral_sanctuary`・`spore_veins`・`ferro_cogs`（いずれも 6×6 で、点対称 t ↔ 35−t） |
| 文明・AI | 両席とも無印（`*_none`）で能力なし。プロファイルは `balanced`。`noisy-heuristic` は上位5手から温度0.25で選ぶ |
| 盤面 | 通常は島の Scenario のまま（A の首都 2 が上側、B の首都 33 が下側、A が先手）。初期位置入替は首都・初期部隊（A0↔B0・A1↔B1）・初期領有を A と B で入れ替えたもので、初期領有を入れ替えると `tileFirstOwner` の初期値も入れ替わる。先手は A のまま |
| 探索乱数 | 共有乱数は `playSimMatch` の既定で、`seed ^ 0x9e3779b9` の単一ストリームを両席で共有する（12/18・#27 と同じ）。席交換対（M14 型）は各シードを2局回し、`searchSeed = deriveSearchSeed(0x5ea7b1a5, seed)`、2局目は `swapSearchStreams` にする |
| 同点崩しの塩 | `heuristic` には `heuristicTieBreakSalt: true`（`aiTieBreakSaltOf(seed, 席)`）を渡す。`noisy-heuristic` は自前のループで同じ `aiTieBreakSaltOf` を `stepAiPlayer` に渡す |
| シード | ① `20410000`〜`20410039`。②〜⑥は `20411000`〜`20411199`（N=400 の行は〜`20411399`）。席交換対は `20412000`〜`20412199` で、各シード2局。M10 の `20261400` 帯、M14 の各帯、#27 の `20400000`〜`20402099` とは重ならない。②〜⑥は同じシードを使う、対応のある比較 |
| スコア | A席スコアは勝ちを1、引き分けを0.5、負けを0として平均したもの。95%CI は正規近似 |
| 所要 | 現行コードの全条件が 92.6 秒、過去コードが 22.1 秒（逐次） |

### 前提の確認（`--verify`、各島20シード）

| 確認項目 | astral | spore | ferro |
|---|---|---|---|
| 点対称の不一致（地形・特徴・資源スロット・初期道路・隣接） | 0 | 0 | 0 |
| 入替盤面の開始条件が、通常盤面の点対称像になっている（首都・部隊・初期領有） | true | true | true |
| `tileFirstOwner` が点対称像になっている | true | true | true |
| 自前ループ（塩なし）が `playSimMatch` と同じ棋譜になる | 20/20 | 20/20 | 20/20 |
| `noisy-heuristic` に塩を渡すと棋譜が変わる | 20/20 | 20/20 | 20/20 |
| `playSimMatch` の `heuristicTieBreakSalt` は noisy の席に効かない（棋譜が同一） | 20/20 | 20/20 | 20/20 |
| `heuristic` に塩を渡した自前ループが `playSimMatch(heuristicTieBreakSalt)` と同じ棋譜になる | 20/20 | 20/20 | 20/20 |

入替盤面は、通常盤面を180°回した局面と同じになる。違うのは、どちらの席がタイル番号の小さい側にいるかだけである。このため、入替で向きが反転した偏りは「タイル番号の向き」に由来する。

`aiTieBreakSaltOf` の整合は、上の表の最後の行で確かめた。自前ループの塩（`ai-runner.ts` の `aiTieBreakSaltOf(seed, player)`）と、`policies.ts` の `heuristicTieBreakSalt` が使う塩は同じで、棋譜が全件一致した。

## 集計表

決着内訳の略記: 陥=首都陥落、科=科学、経=経済、VP=VP判定、分=引き分け。全行とも情報前提は `observation_only_fog_on`、文明は無印、`balanced`。

### 現行コード（`d390805`）

| # | 島 | 方針 | 盤面 | N | A席スコア | 95%CI | 決着内訳 | 平均ターン | ユニーク棋譜数 | 探索乱数・塩 | シード | 情報前提 | コミット |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| ① | astral_sanctuary | heuristic | 通常 | 40 | 37.5% | [22.3, 52.7] | 科1 経39 | 8.97 | 39/40 | 共有乱数 | 20410000〜20410039 | `observation_only_fog_on` | d390805 |
| ① | spore_veins | heuristic | 通常 | 40 | 97.5% | [92.6, 102.4] | 陥22 経9 VP9 | 7.25 | 36/40 | 共有乱数 | 20410000〜20410039 | `observation_only_fog_on` | d390805 |
| ② | astral_sanctuary | heuristic | 通常 | 200 | 37.5% | [30.8, 44.2] | 科4 経190 VP6 | 9.19 | 176/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| ② | spore_veins | heuristic | 通常 | 200 | 97.0% | [94.6, 99.4] | 陥87 科3 経85 VP25 | 7.60 | 168/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| ② | ferro_cogs | heuristic | 通常 | 200 | 26.0% | [19.9, 32.1] | 科129 経5 VP66 | 10.00 | 190/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| ③ | astral_sanctuary | noisy-heuristic | 通常 | 200 | 66.8% | [60.2, 73.3] | 陥25 科96 経63 VP15 分1 | 8.70 | 200/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| ③ | astral_sanctuary | noisy-heuristic | 通常 | 400 | 61.8% | [57.0, 66.5] | 陥56 科193 経122 VP27 分2 | 8.66 | 400/400 | 共有乱数 | 20411000〜20411399 | `observation_only_fog_on` | d390805 |
| ③ | astral_sanctuary | noisy-heuristic | 通常 | 400 | 56.5% | [51.6, 61.4] | 陥67 科194 経102 VP37 | 8.54 | 400/400 | 席交換対（M14型） | 20412000〜20412199（×2局） | `observation_only_fog_on` | d390805 |
| ③ | spore_veins | noisy-heuristic | 通常 | 200 | 65.0% | [58.4, 71.6] | 陥61 科69 経49 VP21 | 7.89 | 200/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| ③ | spore_veins | noisy-heuristic | 通常 | 400 | 60.3% | [55.4, 65.1] | 陥129 科132 経95 VP44 | 7.78 | 400/400 | 共有乱数 | 20411000〜20411399 | `observation_only_fog_on` | d390805 |
| ③ | spore_veins | noisy-heuristic | 通常 | 400 | 57.5% | [52.6, 62.4] | 陥133 科156 経69 VP42 | 7.74 | 400/400 | 席交換対（M14型） | 20412000〜20412199（×2局） | `observation_only_fog_on` | d390805 |
| ③ | ferro_cogs | noisy-heuristic | 通常 | 200 | 48.5% | [41.6, 55.4] | 陥22 科81 経12 VP85 | 9.20 | 200/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| ③ | ferro_cogs | noisy-heuristic | 通常 | 400 | 47.3% | [42.4, 52.1] | 陥46 科172 経26 VP156 | 9.17 | 400/400 | 共有乱数 | 20411000〜20411399 | `observation_only_fog_on` | d390805 |
| ③ | ferro_cogs | noisy-heuristic | 通常 | 400 | 48.8% | [43.8, 53.7] | 陥33 科196 経39 VP132 | 9.39 | 400/400 | 席交換対（M14型） | 20412000〜20412199（×2局） | `observation_only_fog_on` | d390805 |
| ④ | astral_sanctuary | heuristic | 初期位置入替 | 200 | 30.5% | [24.1, 36.9] | 科54 経129 VP17 | 8.99 | 157/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| ④ | astral_sanctuary | noisy-heuristic | 初期位置入替 | 200 | 59.0% | [52.2, 65.8] | 陥44 科91 経52 VP13 | 8.21 | 200/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| ④ | spore_veins | heuristic | 初期位置入替 | 200 | 47.5% | [40.6, 54.4] | 陥9 科14 経111 VP66 | 9.28 | 185/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| ④ | spore_veins | noisy-heuristic | 初期位置入替 | 200 | 63.5% | [56.8, 70.2] | 陥66 科63 経43 VP28 | 7.80 | 200/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| ④ | ferro_cogs | heuristic | 初期位置入替 | 200 | 69.5% | [63.1, 75.9] | 科48 経3 VP149 | 10.00 | 176/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| ④ | ferro_cogs | noisy-heuristic | 初期位置入替 | 200 | 52.5% | [45.6, 59.4] | 陥24 科93 経11 VP72 | 9.10 | 200/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| ⑤ | astral_sanctuary | heuristic | 通常 | 200 | 37.5% | [30.8, 44.2] | 科45 経135 VP20 | 9.10 | 195/200 | 共有乱数・塩あり | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| ⑤ | astral_sanctuary | heuristic | 初期位置入替 | 200 | 39.5% | [32.7, 46.3] | 科40 経142 VP18 | 9.12 | 200/200 | 共有乱数・塩あり | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| ⑤ | astral_sanctuary | noisy-heuristic | 通常 | 200 | 64.0% | [57.3, 70.7] | 陥34 科104 経49 VP13 | 8.44 | 200/200 | 共有乱数・塩あり | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| ⑤ | astral_sanctuary | noisy-heuristic | 初期位置入替 | 200 | 59.5% | [52.7, 66.3] | 陥37 科83 経63 VP17 | 8.45 | 200/200 | 共有乱数・塩あり | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| ⑤ | spore_veins | heuristic | 通常 | 200 | 70.0% | [63.6, 76.4] | 陥30 科33 経87 VP50 | 8.89 | 197/200 | 共有乱数・塩あり | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| ⑤ | spore_veins | heuristic | 初期位置入替 | 200 | 70.5% | [64.2, 76.8] | 陥26 科33 経80 VP61 | 8.95 | 198/200 | 共有乱数・塩あり | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| ⑤ | spore_veins | noisy-heuristic | 通常 | 200 | 65.0% | [58.4, 71.6] | 陥65 科69 経41 VP25 | 7.79 | 200/200 | 共有乱数・塩あり | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| ⑤ | spore_veins | noisy-heuristic | 初期位置入替 | 200 | 61.0% | [54.2, 67.8] | 陥75 科76 経30 VP19 | 7.58 | 200/200 | 共有乱数・塩あり | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| ⑤ | ferro_cogs | heuristic | 通常 | 200 | 38.0% | [31.3, 44.7] | 科98 経6 VP96 | 9.87 | 199/200 | 共有乱数・塩あり | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| ⑤ | ferro_cogs | heuristic | 初期位置入替 | 200 | 34.5% | [27.9, 41.1] | 陥1 科90 経3 VP106 | 9.89 | 200/200 | 共有乱数・塩あり | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| ⑤ | ferro_cogs | noisy-heuristic | 通常 | 200 | 50.0% | [43.1, 56.9] | 陥24 科80 経22 VP74 | 9.15 | 200/200 | 共有乱数・塩あり | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| ⑤ | ferro_cogs | noisy-heuristic | 初期位置入替 | 200 | 52.5% | [45.6, 59.4] | 陥27 科95 経11 VP67 | 9.01 | 200/200 | 共有乱数・塩あり | 20411000〜20411199 | `observation_only_fog_on` | d390805 |
| ⑥ | astral_sanctuary | noisy-heuristic | 通常（戦支度0） | 400 | 55.5% | [50.6, 60.4] | 陥56 科199 経111 VP34 | 8.65 | 400/400 | 共有乱数 | 20411000〜20411399 | `observation_only_fog_on` | d390805 |
| ⑥ | astral_sanctuary | noisy-heuristic | 通常（お題なし） | 400 | 58.5% | [53.7, 63.3] | 陥64 科200 経104 VP32 | 8.52 | 400/400 | 共有乱数 | 20411000〜20411399 | `observation_only_fog_on` | d390805 |
| ⑥ | astral_sanctuary | noisy-heuristic | 通常（戦支度0・お題なし） | 400 | 56.6% | [51.8, 61.5] | 陥59 科217 経91 VP32 分1 | 8.65 | 400/400 | 共有乱数 | 20411000〜20411399 | `observation_only_fog_on` | d390805 |
| ⑥ | spore_veins | noisy-heuristic | 通常（戦支度0） | 400 | 46.8% | [41.9, 51.6] | 陥51 科182 経126 VP41 | 8.84 | 400/400 | 共有乱数 | 20411000〜20411399 | `observation_only_fog_on` | d390805 |
| ⑥ | spore_veins | noisy-heuristic | 通常（お題なし） | 400 | 58.3% | [53.4, 63.1] | 陥129 科143 経78 VP50 | 7.83 | 400/400 | 共有乱数 | 20411000〜20411399 | `observation_only_fog_on` | d390805 |
| ⑥ | spore_veins | noisy-heuristic | 通常（戦支度0・お題なし） | 400 | 48.3% | [43.3, 53.2] | 陥57 科185 経101 VP57 | 8.69 | 400/400 | 共有乱数 | 20411000〜20411399 | `observation_only_fog_on` | d390805 |
| ⑥ | ferro_cogs | noisy-heuristic | 通常（戦支度0） | 400 | 45.5% | [40.6, 50.4] | 陥45 科183 経18 VP154 | 9.15 | 400/400 | 共有乱数 | 20411000〜20411399 | `observation_only_fog_on` | d390805 |
| ⑥ | ferro_cogs | noisy-heuristic | 通常（お題なし） | 400 | 46.4% | [41.5, 51.3] | 陥50 科187 経34 VP128 分1 | 9.14 | 400/400 | 共有乱数 | 20411000〜20411399 | `observation_only_fog_on` | d390805 |
| ⑥ | ferro_cogs | noisy-heuristic | 通常（戦支度0・お題なし） | 400 | 47.6% | [42.7, 52.5] | 陥35 科205 経37 VP122 分1 | 9.31 | 400/400 | 共有乱数 | 20411000〜20411399 | `observation_only_fog_on` | d390805 |

⑥は、現行の島の Ruleset の `baseConfig` だけを差し替えて回した要因の切り分けである（`warPrepAttackBonus: 1→0` は M16 の戦支度、`objectivesEnabled: true→false` は M15 のお題）。島の正式な値ではない。

### 12/18 当時のコード（`5a8acca`。M15 のお題・M16 の戦支度より前）

| # | 島 | 方針 | 盤面 | N | A席スコア | 95%CI | 決着内訳 | 平均ターン | ユニーク棋譜数 | 探索乱数・塩 | シード | 情報前提 | コミット |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| ①' | astral_sanctuary | heuristic | 通常 | 40 | 10.0% | [0.6, 19.4] | 科4 経33 VP3 | 9.95 | 34/40 | 共有乱数 | 20410000〜20410039 | `observation_only_fog_on` | 5a8acca |
| ①' | spore_veins | heuristic | 通常 | 40 | 85.0% | [73.8, 96.2] | 科2 経30 VP8 | 9.40 | 37/40 | 共有乱数 | 20410000〜20410039 | `observation_only_fog_on` | 5a8acca |
| ②' | astral_sanctuary | heuristic | 通常 | 200 | 15.5% | [10.5, 20.5] | 科10 経172 VP18 | 9.84 | 123/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | 5a8acca |
| ②' | spore_veins | heuristic | 通常 | 200 | 71.0% | [64.7, 77.3] | 科11 経135 VP54 | 9.38 | 169/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | 5a8acca |
| ②' | ferro_cogs | heuristic | 通常 | 200 | 8.0% | [4.3, 11.7] | 科182 経4 VP12 分2 | 9.89 | 177/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | 5a8acca |
| ④' | astral_sanctuary | heuristic | 初期位置入替 | 200 | 4.0% | [1.3, 6.7] | 科52 経99 VP49 | 9.12 | 99/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | 5a8acca |
| ④' | spore_veins | heuristic | 初期位置入替 | 200 | 36.5% | [29.8, 43.2] | 陥5 科40 経147 VP8 | 9.21 | 166/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | 5a8acca |
| ④' | ferro_cogs | heuristic | 初期位置入替 | 200 | 97.5% | [95.3, 99.7] | 科52 VP148 | 9.99 | 148/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | 5a8acca |
| ③' | astral_sanctuary | noisy-heuristic | 通常 | 200 | 57.0% | [50.1, 63.9] | 陥24 科112 経46 VP18 | 8.81 | 200/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | 5a8acca |
| ③' | spore_veins | noisy-heuristic | 通常 | 200 | 47.0% | [40.1, 53.9] | 陥29 科93 経50 VP28 | 8.71 | 200/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | 5a8acca |
| ③' | ferro_cogs | noisy-heuristic | 通常 | 200 | 48.0% | [41.1, 54.9] | 陥15 科99 経17 VP69 | 9.41 | 200/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | 5a8acca |
| ④' | astral_sanctuary | noisy-heuristic | 初期位置入替 | 200 | 58.5% | [51.7, 65.3] | 陥34 科103 経46 VP17 | 8.60 | 200/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | 5a8acca |
| ④' | spore_veins | noisy-heuristic | 初期位置入替 | 200 | 45.5% | [38.6, 52.4] | 陥19 科92 経65 VP24 | 8.98 | 200/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | 5a8acca |
| ④' | ferro_cogs | noisy-heuristic | 初期位置入替 | 200 | 52.0% | [45.1, 58.9] | 陥16 科99 経11 VP74 | 9.33 | 200/200 | 共有乱数 | 20411000〜20411199 | `observation_only_fog_on` | 5a8acca |

12/18 の計測（astral 20.0%、spore 72.5%、首都陥落はどちらも 0/40）の元シードは記録が無いため、新しい帯のシードで当時のコードを回し、同様の傾向（N=200 で astral 15.5%、spore 71.0%、首都陥落 0）を再現した。当日の値そのものの原因を特定したわけではなく、小さいNではなく `heuristic` のタイル番号順の同点崩しによる初期位置依存と整合する、という確認である。現行コードで①の spore が 97.5% になり、首都陥落が 22/40 あるのは、12/18 以降に入った M16 の戦支度（12/25）のためである。現行コードで戦支度だけを 0 にすると、①と同じシードで astral 37.5%→12.5%、spore 97.5%→77.5%、首都陥落 0 になり、12/18 の値に近づく（調査用の一時スクリプトで確認。結果ファイルには含めていない）。

## 読み取り

1. **小さいN（否定）**: N=40→200 で、現行コードの astral は 37.5%→37.5%、spore は 97.5%→97.0%、12/18 のコードでも 10.0%→15.5%、85.0%→71.0%で、向きも大きさも保たれた。N=200 の 95%CI は 50% を含まない。
2. **展開の重複（主因ではない）**: 塩なしの `heuristic` では、ユニーク棋譜数が現行 157〜190/200、12/18 のコード 99〜177/200 と、同じ試合が繰り返されている。ただし塩を入れるとユニーク棋譜数は 195〜200/200 に増えるのに、偏りは残る（spore 70.0%、astral 37.5%）。重複は実効的なNを小さくするが、偏りの原因ではない。
3. **初期位置（`heuristic` の大きな偏りの原因）**: 塩なしの `heuristic` では、入替盤面で偏りの向きが反転する。現行コードで spore 97.0%→47.5%、ferro 26.0%→69.5%、12/18 のコードで spore 71.0%→36.5%、ferro 8.0%→97.5%。入替盤面は 180° 回した同じ局面なので、違いはタイル番号の向きだけである。塩ありでは通常盤面と入替盤面が一致する（astral 37.5%/39.5%、spore 70.0%/70.5%、ferro 38.0%/34.5%）。このことから、原因は同点の手をタイル番号の昇順で選ぶ処理（と徴兵の出現マス）だと分かる。
4. **方針（`heuristic` は道具として不適）**: 塩ありで初期位置の効果を除いても、`heuristic` ミラーには島ごとに向きの違う席の偏りが残る（spore は A 有利で 70%、astral・ferro は B 有利で 34.5〜39.5%）。決定論の方針は、わずかな構造差を毎局同じ結果に固定する。勝率の計測には使わない。
5. **先手（`noisy-heuristic` に残る偏りの原因）**: `noisy-heuristic` は通常盤面と入替盤面で差が小さい（同じシードで astral 66.8%/59.0%、spore 65.0%/63.5%、ferro 48.5%/52.5%）。12/18 のコードでも astral 57.0%/58.5% と変わらない。偏りは初期位置ではなく、席（先手）に付いている。共有乱数でなく席交換対（M14 型）にしても astral 56.5%［51.6, 61.4］、spore 57.5%［52.6, 62.4］で、50% を上回ったままだった。noisy に塩を入れても変わらない（astral 64.0%、spore 65.0%、ferro 50.0%。同じシードの塩なしは 66.8%、65.0%、48.5%）。
6. **spore の先手有利は M16 の戦支度で大きくなった**: 同じシード（N=400）で比べると、戦支度ありが 60.3%［55.4, 65.1］、戦支度0 が 46.8%［41.9, 51.6］で、CI が重ならない。首都陥落も 129→51 に減る。お題を切っても 58.3% でほとんど変わらない。12/18 のコードでも spore は 47.0% だった。**M14 の島バランス検証の spore 51.1%（N=2000）は M16 より前の値で、現行の spore には当てはまらない。**
7. **astral の先手有利は前からある**: 戦支度とお題を切っても 55.5〜58.5% で、12/18 のコードでも 57.0% だった。#27 の noisy ミラー（61.0%、別シード）とも合う。M10 互換の Ruleset が持つ先手の有利と考えられるが、仕組みは確かめていない。ferro は 45.5〜52.5% で、偏りは見えない。

## 標準の対戦条件（#8・#9・#12・#19 で使う）

| 項目 | 標準 |
|---|---|
| 方針 | `noisy-heuristic` 同士（上位5手・温度0.25）、プロファイルは `balanced`。比べる腕だけを変える。決定論の `heuristic` ミラーは勝率の計測に使わず、判断の一致など診断用に限る。診断で使うときも `heuristicTieBreakSalt: true` にする |
| 霧・情報前提 | `observation_only_fog_on`（`fogEnabled=true`、観測射影のみ）。全情報 MCTS の結果とは混ぜない |
| 席交換 | **あり**（M14 型）。同じシードで2局回し、`searchSeed = deriveSearchSeed(<Issue ごとのソルト>, seed)`、2局目は `swapSearchStreams: true` にする。文明・能力・お題を狙うかどうか・メタなど片側だけの条件は、対象を x=A と x=B の両方に置き、**x のスコア**で判定する。`swapSearchStreams` は A/B の探索乱数ストリームを入れ替えるだけで、A が先手のままである。**ミラー対戦**では席交換対でも先手優位は打ち消されず（打ち消されるのは探索乱数ストリームの非対称性だけ）、ミラーの A席スコアは先手優位を含むベースラインとしてそのまま報告する。**非ミラー対戦**（プロファイル・文明・能力などの比較）では、評価対象を A席と B席の両方に置くので先手優位が打ち消され、評価対象の優劣を公平に測れる。比較対象の優劣は、非ミラーの席交換で測る |
| 局数 | 標準は 200 シード × 2席 = **N=400**（95%CI の半幅は約 ±5pt）。判定値が基準の帯の端から 3pt 以内なら、1000 シード × 2 = N=2000（半幅は約 ±2.2pt）で確かめる |
| 偏りなしの基準 | 道具・ルールの確認（#7・#8・#9）は、スコアが **45〜55%** で、95%CI が **35〜65%** に収まること。メタ・生成盤面の検品（#12・#19）は許容幅を **40〜60%** にする（CI の条件は 35〜65% のまま） |
| 基準線 | 同じ条件の無印ミラーの A席スコア（席交換対）を毎回1行添える。現行の基準線は astral 56.5%、spore 57.5%、ferro 48.8%（N=400）。**astral と spore は無印ミラーの時点で 45〜55% の外にある**。これらの島でミラーの「偏りなし」を判定するときは、この基準線から切り出して報告する |
| シード | Issue ごとに新しい帯を取り、既存の帯（M10 `20261400`〜、M14 の各帯、#27 `20400000`〜`20402099`、#7 `20410000`〜`20412199`）と重ねない |
| 記録 | 各行に、情報前提・シードの範囲・実行コミット・局数・席交換の有無を書く |

## 未確認・残る制約

- astral の先手有利（約56%）がどの仕組みから来るかは確かめていない。spore の戦支度で先手が有利になる経路（最初に仕掛けた側の先制+1が首都陥落に効く、という推測）も、局ごとの追跡はしていない。
- 共有乱数と席交換対の差（astral 61.8% と 56.5%）はシードが別で CI も重なるため、差があるとは結論しない。
- 塩ありの `heuristic` に残る席の偏りが、島ごとに向きを変える理由は確かめていない。
- 12/18 に使ったシードは不明で、12/18 の値は 12/18 時点のコードで傾向が一致することを確かめただけである。
- N=2000 の確認と全情報 MCTS での比較はしていない。`src/` を変えていないので、Quint・MBT は対象外。
- spore の先手有利（戦支度との組み合わせ）を島のバランスとして直すかは、この Issue の範囲外。別の Issue で扱う候補である。

## 再現コマンド

```bash
# 前提の確認（入替盤面の対称性・自前ループ ≡ playSimMatch・塩の整合）
node scripts/balance-research/seat-bias-study.ts --verify --seeds 20

# 現行コードの本計測（①〜⑥、逐次で約90秒）
node scripts/balance-research/seat-bias-study.ts \
  --out scripts/balance-research/results/seat-bias-study.md \
  --json scripts/balance-research/results/seat-bias-study.json

# 12/18 当時のコード（5a8acca）での再現。作業ツリーは変えない
mkdir -p /tmp/issue7-legacy && git archive 5a8acca src | tar -x -C /tmp/issue7-legacy
node scripts/balance-research/seat-bias-study.ts --legacy-root /tmp/issue7-legacy --legacy-commit 5a8acca \
  --out scripts/balance-research/results/seat-bias-study-legacy-5a8acca.md
```

結果ファイル: `scripts/balance-research/results/seat-bias-study.md`（`.json`）、`seat-bias-study-legacy-5a8acca.md`、`seat-bias-study-verify.txt`。
