# Issue #10 意思決定モデルを対戦相手に座らせる: 実装状況

作成: 2026-12-27。対象ブランチ `autonomous/issues-2026-12-27`。

## 結論

- systemone API に手を選ばせるアダプタ、対局ランナー、20局ベンチの CLI を作った。差し替え fetch（モック）で全経路を確かめた。
- **Laya での実機20局は未計測。** このローカル環境には `SYSTEMONE_URL` も Laya サーバーもない（環境・権限の都合で実行できない）。DSH なら下の1行で回せる。
- このため、Issue の完了条件のうち「表が埋まる」と「ブラウザAIの代わり／#19で使えるかの一言」は残っている。

## 実装したもの

| ファイル | 役割 |
| --- | --- |
| `scripts/balance-research/lib/systemone-adapter.ts` | 環境変数の読み込み、リクエストの組み立て（粒度 a・b）、並び替えて聞いた確率の平均、応答の検証とフォールバック、計数。EngineState は import しない |
| `scripts/balance-research/lib/systemone-match.ts` | 審判として真の状態を持つ非同期の対局ランナー。systemone 席には毎手 `buildAiDecisionContext` の観測だけを渡す。「敵首都を狙った局」の判定もここ |
| `scripts/balance-research/systemone-bench.ts` | 6×6（`astral_sanctuary`・無印）で heuristic(balanced) と席交換の 10 seed × 2席 = 20局を、粒度 a・b それぞれ回して表を出す CLI。`--mock` でサーバーなしの配線確認ができる |
| `tests/unit/sim-systemone-adapter.test.ts` | 霧を漏らさないこと、合法手だけを選ぶこと（a・2段・b）、並び替えの平均と一致率、環境変数のエラー、モックで完走する、の 21 件 |

### 粒度

- **a（1行動ごと）**: `enumerateObservationLegalCommands`（観測上の合法手）をそのまま `criteria` にする。24件を超えたら、①動かす主体（部隊ごと／部隊以外の全体行動）→②その主体の手、の2段で聞く。2段目でも24件を超えた主体は、手番終了を残して切り詰め、その回数を数える。
- **b（手番まとめ）**: 手番の最初に1回だけ聞く。候補は、観測だけで判断する heuristic の6プロファイル（balanced・aggressive・science・economic・naval・naval_hybrid）で手番の残りを進める方針と、すぐ手番を終える方針。説明には各プロファイルの上位3手（`rankAiCandidates`）を載せる。選んだ後は、そのプロファイルで `stepAiPlayer` を回す。
- 遺跡報酬・お題の選択フェーズは、どちらの粒度でも候補をそのまま1問で聞く。

### 反則が起きない仕組み

- 応答の `probabilities` は、こちらが渡したキーだけを取り出して正規化する。`probabilities` が使えないときは `choice`（渡したキーのときだけ）を使う。
- 全順で応答が壊れていたら（HTTP エラー・タイムアウト・形が違う・知らないキーだけ）、観測 heuristic（balanced）の手が合法手集合にあればそれを、なければ手番終了を打つ。粒度 b は balanced 方針にする。いずれも「無効応答」「フォールバック」として数える。
- 未探索マスへの手は、観測上は合法でも、実際には通れずに拒否されることがある。その場合は `stepAiPlayer` と同じく、そのマスを覚えて聞き直す（「未探索の聞き直し」として数え、反則には数えない）。それ以外の拒否は「エンジン拒否」として数え、手番を締める。

### 並び替え

- 同じ選択肢を、元順と逆順（`--permutations 3` 以上なら回転も足す）で別々に問い合わせる。順ごとに渡したキーへ正規化した確率を平均し、最大の手を選ぶ。同点なら元順で先のもの。
- 「並び替えで同じ手を選ぶ割合」は、2順以上で有効な応答が返った問いのうち、すべての順で最大の手が一致した割合。選択肢が1つの問いは数えない。

## 霧を漏らさないことの確認

- アダプタは入口で必ず `sanitizeAiDecisionContext` を通し、以後は sanitized だけを使う。EngineState もエンジン本体も import しない（テストでソースを検査）。
- `state` は観測から許可した項目だけで組み立てる。入れるのは、ターン、自軍の資金・科学・技術・残りの行動枠・接続マス数・撃破数・選んだお題、相手の公開情報（取得済み技術・撃破数）、既知マスの要約（未探索マスは数だけ）、自軍部隊、見えている敵部隊（ID・位置・HP のみ）。
- 未探索マスへの手の説明には、地形を書かず「未探索」とだけ書く。
- テスト（`sim-systemone-adapter.test.ts`）では、A から見えない項目だけを書き換えた盤面と元の盤面で、送る JSON がすべて1文字も変わらないことを確かめた。比べたのは、粒度 a・b、上限 24・3（2段目を含む）、3通りの並び順。書き換えた項目は次のとおり。
  - 相手の資金・科学・遺跡探索数
  - 相手のお題と捨てたお題、自軍の捨てたお題
  - 両軍の遺跡報酬の履歴、相手の紋章
  - 見えている敵・見えていない敵の戦支度
  - 見えない敵部隊の追加
  - 未探索マス2つの地形・特徴
- 加えて、書き換えた値や識別子（`987654`・`SECRET`・`B9`・`warPrep`・`discarded`・`rewardId`・`emblem` など）が JSON に出ないことも確かめた。

## モックでの確認

- ユニットテスト 21 件が通る。粒度 a・b × A席・B席の4通りで1局ずつ決着まで進み、エンジン拒否・無効応答・フォールバックはどれも 0 だった。ランダムな確率と存在しないキーを返すモックでも、合法手以外は選ばれなかった。
- CLI の配線確認（`node scripts/balance-research/systemone-bench.ts --mock`。内蔵の擬似応答で、提示順の先頭ほど確率が高い）。20局 × 2粒度が完走し、打ち切りとエンジン拒否は 0。粒度 a では2段フォールバックが 60 回、未探索の聞き直しが 13 回起きた。一致率が 0% なのは、擬似応答が位置だけで選ぶので、逆順では必ず別の手になるため（計測の向きの確認になっている）。勝率などはモデルの値ではないので載せない。

## 実機で計測しなかった理由

このローカル環境には systemone API（DSH の Laya、`POST /v1/systemone`）がなく、`SYSTEMONE_URL`・`SYSTEMONE_MODEL` も設定されていない。接続先は公開リポジトリに書かない決まりなので、ここからは呼べない（環境・権限の都合で実行できない）。

## DSH での実行

リポジトリの根で、Node 24 を使う。接続先とモデル名は環境変数で渡す（値はリポジトリに書かない）。

```bash
# 粒度 a（1行動ごと）20局
SYSTEMONE_URL=<ベースURL> SYSTEMONE_MODEL=<Layaのモデル名> node scripts/balance-research/systemone-bench.ts --granularity a --label Laya --out scripts/balance-research/results/issue-10-systemone-laya-a.md

# 粒度 b（手番まとめ）20局
SYSTEMONE_URL=<ベースURL> SYSTEMONE_MODEL=<Layaのモデル名> node scripts/balance-research/systemone-bench.ts --granularity b --label Laya --out scripts/balance-research/results/issue-10-systemone-laya-b.md

# 両方を1回で（既定は --granularity a,b）
SYSTEMONE_URL=<ベースURL> SYSTEMONE_MODEL=<Layaのモデル名> node scripts/balance-research/systemone-bench.ts --label Laya --out scripts/balance-research/results/issue-10-systemone-laya.md
```

- 試運転は `--seeds 1`（各粒度2局）。応答が遅いときは `--timeout-ms` を延ばす（既定 60000）。
- 環境変数が未設定なら、変数名を挙げたメッセージを出して終了コード 2 で止まる。
- 粒度 a は1局で数十回の判断があり、1回の判断で2回（2段なら4回）問い合わせる。モックの実績では20局で約1,700回になるので、1回の応答時間 × 1,700 が所要時間の目安になる。

## 結果表（未記入）

| モデル | 粒度 | 局数 | 勝率 | 決着の内訳 | 敵首都を狙った局 | 1手の平均時間 | 並び替えで同じ手を選ぶ割合 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Laya | 1行動ごと | 20 |  |  |  |  |  |
| Laya | 手番まとめ | 20 |  |  |  |  |  |

- ブラウザAIの代わりになりそうか: （計測後に記入）
- #19 のメタ自動対戦で使えそうか: （計測後に記入）

## 残っていること

- DSH で上の計測を行い、表と二つの一言を埋める。
- 粒度 b の候補は heuristic のプロファイルを使っている。モデルが選べるのは方針までで、個々の手は heuristic が決める。この点は結果を読むときに添える。
