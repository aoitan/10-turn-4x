# バランス研究の試算スクリプト

[`docs/balance-research-plan.md`](../../docs/balance-research-plan.md) の「わかっていること」は、ここにあるスクリプトで測った。2026-12-05〜06 に試作の worktree で書いた使い捨てのもので、M7b-T01 でこのリポジトリへ取り込んだ（decision-log §16 M7b-03）。結果ファイル（`results/`）は取り込み前の実測値で、取り込み時に全件の再実行はしていない（シードと局の割り振りは固定なので、再現できる設計）。

## 前提

M7b で、試作変更を本番の盤面一覧・形式モデルから分離して取り込んだ。

- 実験盤面：`grid5x5_hex`・`grid6x6_hex`・`grid10x10_hex` は `src/sim/experimental-boards.ts`（`SIM_BOARD_IDS` / `getSimBoardPreset`）にある。本番の `BOARD_IDS`（4 盤面）・`BOARD_PRESETS` には入っていない。
- 実験用フラグ：`roundEndVictory`・`roundEndCapitalFall`（`src/core/ruleset.ts`・`src/core/resolver.ts`。既定はオフで、既定ルール・形式モデル・MBT の挙動は変わらない）。
- 初期状態の差し込み口：`transformInitialState`（`playSimMatch` と `replayMatchCommands` の両方）。
- `boards-symmetry.ts` は盤面の構造検査専用（AI・対戦・霧探索なし）のため、先頭に `情報前提: 該当なし（盤面の幾何・距離検査のみで AI・対戦・霧探索を実行しない）` を出力する。
- `sim:balance` は `--board` に実験盤面を、`--variants <json>` にカスタム条件を渡せる。

## 実行

このディレクトリのスクリプトは、すべてリポジトリの根から実行する（Node 24）。

```bash
node scripts/balance-research/<スクリプト> [局数] [追加引数]
```

## 情報前提（`infoRegime`）と霧設定

スクリプトによって、AI が使える情報が違う。結果を読むときは混ぜない。シードは `20261205` からの連番に固定している。

| 情報前提 | `infoRegime` | 霧設定 | 対象スクリプト |
|---|---|---|---|
| 観測のみ（霧あり遵守・非チート） | `observation_only_fog_on` | `fogEnabled=true` | `noisy-heuristic` 同士を使う全スクリプト（`civ-mcts.ts` と `--mcts` 指定時以外。`boards-symmetry.ts` は AI を使わない） |
| 全情報 MCTS（霧無視・EngineState 直接探索） | `full_info_ignores_fog` | ルール上は `fogEnabled=true` だが、AI の探索は霧を無視する | `civ-mcts.ts` および各検証スクリプトの `--mcts` 実行 |

- `noisy` 群は観測射影だけで判断する。霧ありのルールを守っているので、実戦に近い。
- `civ-mcts.ts` の MCTS は相手の位置・経済も見える。霧ありの実戦で同じ結果になるとは限らない。各スクリプトは結果の先頭に情報前提を 1 行出力する。

### 並列化（`lib/`）

`boards-symmetry.ts`・`econ-tiles-reach.ts` 以外は、`lib/` の共通部品で worker スレッドを使って並列に回す。

- `lib/cell.ts`：1条件ぶんの試合を回し、1局ごとの記録（勝者・勝ち方・ターン・攻撃回数・撃破数など）を返す。文明ボーナスも名前で定義している。
- `lib/parallel.ts`・`lib/cell-worker.ts`：各条件を50局ずつの塊に分けて worker に配り、局の順につなぎ直す。
- 環境変数 `JOBS` で並列数を指定する。既定は論理コア数 − 2。`CHUNK` で塊の大きさを指定する（既定50）。
- 局ごとのシードと「混合戦でどちらを攻撃型にするか」は局の番号で決まる。並列数や塊の大きさを変えても結果は変わらない。逐次版で作った結果ファイルと、全スクリプトで1文字単位で一致することを確認した。
- この10コア機（高性能4＋高効率6）では、8並列で逐次の約3倍速だった。

## スクリプトと結果

| スクリプト | 何を測るか | 結果（`results/`） | 計画の問い |
|---|---|---|---|
| `boards-symmetry.ts` | 各盤面の対称性・地形の内訳・首都間の陸路の距離 | `boards-symmetry.md` | Q2 |
| `econ-tiles-reach.ts` | 7×7 で各局の最大接続マス数・国庫を計測（econ-tiles-12/16 が同じ結果になる原因） | `econ-tiles-reach.md` | Q4 |
| `science-cost.ts` | 中世の解禁コスト・前提技術数 × 盤面（4×5・7×7） | `science-cost.md` | Q3 |
| `science-econ-tighten.ts` | 科学と経済を同時に締めた場合と、両方を切った参考条件 | `science-econ-tighten.md` | Q1・Q3 |
| `combat-sweep.ts` | 戦闘値と AI の性格の掃引。第2引数 `raceoff`（科学・経済勝利なし）か `current` | `combat-sweep-raceoff.md`・`combat-sweep-current.md` | Q2 |
| `midboard-sweep.ts` | 盤面4種 × 移動3・勝利条件の締め付け・攻撃力3、AI はバランス型・攻撃型・混合 | `midboard-sweep.md` | Q2 |
| `midboard-resource-science.ts` | 上に、資源から入る科学を0にする条件を足したもの | `midboard-resource-science.md` | Q3 |
| `round-end-capital.ts` | 判定のタイミング3通り（即時 / 科学・経済をラウンド末 / 首都陥落もラウンド末）。第2引数 `victory` で首都陥落の行を省く | `round-end-capital.md`・`round-end-victory.md`（`victory` 指定） | Q1 |
| `q1-mcts-asymmetry.ts` | 6×6 候補ルールの MCTS（全情報・各100局）と noisy（霧あり/なし・各1000局）で 3 仮説（同時達成 VP 非対称・B 手番妨害・霧有無）を切り分け計測 | `q1-mcts-asymmetry.md` | Q1 |
| `q3-science-levers.ts` | 科学抑制 3 レバー単体/組合せ・Q2 盤面距離比較（Stage 1: noisy 各1000局）および `--mcts` 上位候補検証（Stage 2: 全情報 MCTS 各100局） | `q3-science-levers.md`・`q3-mcts-top2.md` | Q3・Q2 |
| `q4-econ-and-lockin.ts` | Q4 経済条件（接続8〜11・資金72〜100・占領敵地除外）＋ Q1 仕上げ（経済ロックイン・科学VP返還・同時Draw）比較および `--mcts` 上位3候補検証 | `q4-econ-and-lockin.md`・`q4-mcts-top3.md` | Q4・Q1 |
| `q5-ruins-and-civs.ts` | Q5 三択報酬（5種プール）の導入影響・選択率/勝率検証と勝ち筋特化型5文明総当たり（noisy）、および `--mcts` 無印ミラー＋代表2文明検証 | `q5-ruins-and-civs.md`・`q5-mcts-check.md` | Q5 |
| `m9-civ-study.ts` | M9 フェーズ1（非累積・小規模4系統文明）の Stage 1 キャリブレーション・`--roundrobin` 5×5総当たり・`--scout` 偵察3案比較（noisy）、および Stage 2 `--mcts` 検証 | `m9-civ-calibration.md`・`m9-civ-roundrobin.md`・`m9-civ-mcts.md`・`m9-scout-study.md`・`m9-scout-roundrobin.md` | M9-1 |
| `m9-resource-study.ts` | M9 フェーズ2（4資源固定・資金上乗せ0特化資源バリエーション）の Stage 1（noisy）、Stage 2 `--mcts` 検証、および `--civ-synergy` 4文明相互作用チェック | `m9-resource-stage1.md`・`m9-resource-mcts.md`・`m9-resource-civ-synergy.md` | M9-2 |
| `m9-econ-tighten.ts` | M9 経済勝利締め付け先行試算（接続8〜10×資金80〜110・割引幅4〜10） | `m9-econ-tighten-stage1.md`・`m9-econ-tighten-mcts.md`・`m9-econ-tighten-civs.md` | M10準備 |
| `m10-phase-a.ts` | M10 Phase A バランス仕上げ（探索 `20261208` `--explore`/`--explore2`、未接触ホールドアウト `20261400` `--decide`/`--finalize` による `t8-tr90`・`econ_d6`・`scout_first_step_once` 最終検証） | `m10-phase-a-exploration.md`・`m10-phase-a-exploration2.md`・`m10-phase-a-decide.md`・`m10-phase-a-validation-final.md` | M10 |
| `naval-hybrid-ab.ts` | 3島（`astral_sanctuary`・`spore_veins`・`ferro_cogs`）で `naval` と `naval_hybrid` を席交換の対で A/B 比較（対 `economic`・`balanced`・直接対決、霧あり観測専用）。既定は Issue #8 の標準（`20420000`〜、N=400、M14 型席交換、`balanced` 基準ミラー付き）で、決着の内訳・首都陥落の海路／陸路・航海術の獲得ターンも出す。`--stream shared --seed 20261220 --seeds 40 --no-mirror` で 12/20 の条件 | `naval-hybrid-ab.md`（12/20）・`issue-8-naval-hybrid.md`・`.json` | 海路AI・Issue #8 |
| `issue27-ai-scoring-ab.ts` | M10 互換島（`astral_sanctuary`・`classic_mediterranean`、無印）で AI の旧式採点経路と汎用評価経路を比較（heuristic ミラーの判断一致率・noisy ミラー・直接対決、霧あり観測専用、`--verify` で比べ方を確認） | `issue27-ai-scoring-ab.md` | Issue #27 |
| `objective-vp-study.ts` | Issue #9: `astral_sanctuary`（無印）で、お題を狙う AI（`pursueObjective: true`）と拡張だけの AI を同じシード・M14 型の席交換対で比べる。T3 で評価対象に出る候補を対象のお題1枚に差し替え（対局ループはスクリプト内。差し替えなしで `playSimMatch` と棋譜一致を毎回確認）、4お題 × 加算VP 8/12/16/20 を測って自動決定する。`ferro_cogs`・`spore_veins` の現行値の参考表付き。既定は `20430000`〜、N=200。霧あり観測専用。`--verify` でループの一致だけ確認 | `issue-9-objective-vp.md`・`.json` | Issue #9 |
| `seat-bias-study.ts` | Issue #7: 3島（`astral_sanctuary`・`spore_veins`・`ferro_cogs`、無印）の席の偏りを切り分ける。`heuristic`・`noisy-heuristic` ミラーを N=40／200／400 で回し、首都・初期部隊・初期領有を入れ替えた盤面と比べて先手と初期位置を分ける。ほかに同点崩しの塩、M14 型の席交換対、戦支度とお題を切った場合も測り、ユニーク棋譜数も数える。霧あり観測専用。`--verify` で前提を確かめ、`--legacy-root` で過去コミットのコードでも回せる。逐次実行 | `seat-bias-study.md`・`.json`・`seat-bias-study-legacy-5a8acca.md`・`seat-bias-study-verify.txt` | Issue #7 |
| `issue6-ismcts-browser-bench.ts` | Issue #6: ブラウザ用 ISMCTS（`src/core/ismcts-ai.ts`、霧を守る限定情報 MCTS）の 1 手の時間（平均・p95）と対 `heuristic`（`balanced`、塩あり）のスコアを、反復 16/24/32/40 × `astral_sanctuary`・`spore_veins`（無印）で測る。対局ループはブラウザの `advanceAiStep` と同じ。既定は `20450000`〜、20 seed × 2席 = 各 N=40、`--jobs 4` の子プロセス。ISMCTS 席は `imperfect_info_fog_on`、相手は `observation_only_fog_on`。全情報 MCTS は使わない | `issue-6-ismcts-browser-bench.md`・`.json`・`issue-6-ismcts-browser-timing-jobs1.md`（逐次の時間計測） | Issue #6 |
| `issue12-board-screening.ts` | Issue #12: 生成盤面（`src/core/board-generator.ts`）の検品。盤面シード `20460000`〜 の100盤面で構造制約と `validateCoreIslandManifest` を確かめ、各盤面を `astral_sanctuary` 無印ミラー・`noisy-heuristic`（`balanced`）・M17-D02 の席交換対で 40局（対局シード `20461000`〜 の 20 seed × 2席）回して、A席 40.0〜60.0% の合格率・不合格理由・特徴別の内訳・シード例を出す。既定は主型 `chokepoint_archipelago`、`--archetype all` で3型。霧あり観測専用（`observation_only_fog_on`）。全情報 MCTS は使わない | `issue-12-board-screening.md` | Issue #12 |
| `meta-evolution.ts` | Issue #19: 仮5能力から3つを装備する全10ビルドを `astral_sanctuary`（無印）で総当たりし（両席とも霧を守る ISMCTS 16反復、M14 型の席交換対、既定 `20470000`〜 の 4 seed × 2席 = 各組 8局・計 360局）、10×10 相性表を作る。その表で 15世代のメタ進化（均等スタート、直近3世代平均の相手、softmax 乗算更新 η=4、決定論）を回し、シェア推移・上位1/3位占有率・1位の入れ替わり回数から「一つに固まる／回り続ける／共存で止まる」を判定する。η・窓・抽選の感度付き。`--matrix <json>` で Stage 2 だけ再計算。情報前提は `imperfect_info_fog_on`。全情報 MCTS は使わない | `issue-19-meta-evolution.md`・`.json` | Issue #19 |
| `systemone-bench.ts` | Issue #10: 意思決定モデル（systemone API、`SYSTEMONE_URL`・`SYSTEMONE_MODEL` で接続先とモデル名を渡す）を `heuristic`（`balanced`）と `astral_sanctuary`（6×6・無印）で対戦させ、粒度 a（1行動ごと、24件超は主体→手の2段）・b（手番ごとに heuristic プロファイルの方針を選ぶ）の勝率・決着の内訳・敵首都を狙った局・1手の平均時間・並び替え（元順＋逆順）で同じ手を選ぶ割合を出す。アダプタは `lib/systemone-adapter.ts`（`sanitizeAiDecisionContext` 済みの観測だけを送る）。既定 `20480000`〜 の 10 seed × 2席 = 各 20局、直列。`--mock` はサーバーなしの配線確認。情報前提は `observation_only_fog_on`。全情報 MCTS は使わない | 未計測（`issue-10-systemone-<モデル>.md` に出す想定。状況は `docs/reports/issue-10-systemone-status.md`） | Issue #10 |
| `civ-roundrobin.ts` | 初期値に一律のボーナスを足す4文明の総当たり（noisy） | `civ-roundrobin.md` | Q5 |
| `civ-mcts.ts` | 文明と無印の対戦を MCTS 同士で（6×6 の候補ルール） | `civ-mcts.md` | Q5 |

`results/` には、ほかに `sim:balance` 本体の出力もある。

- `initial-sweep-mcts10-noisy100.log`：最初の実行（MCTS 10局・noisy 100局）
- `sweep-noisy1000-7x7.md`・`sweep-noisy1000-10x10.md`：noisy 1000局の掃引
- `baseline-noisy1000-4x5.md`・`baseline-noisy1000-7x7.md`：基準条件だけの盤面比較

## 所要時間の目安

いずれも逐次の場合。並列にすると、この機械で約3分の1になる。

- noisy：1000局あたり約3秒（7×7、決着の早い条件）。科学・経済勝利を切って10ターン戦わせると数倍かかる。
- MCTS：1局あたり約0.7秒（40回の読み・7×7）。
