# Issue #6 他人の文明（ビルド共有）と、ブラウザ用 ISMCTS（M17-D05）

## 結論（1行）

**このままでよい。ISMCTS 40 反復を `DEFAULT_BROWSER_ISMCTS_ITERATIONS` に採った。1 手は平均 114〜118ms・p95 153〜159ms（逐次計測）。ただし胞子の脈では heuristic と互角どまり（47.5%［31.8, 63.2］）で、反復数を増やしても強くならない。胞子の脈で強くするなら、反復数ではなく評価（首都の守り）を別 Issue で見直す。**

## 作ったもの

- `src/core/build-code.ts`: 共有文字列 `10X1-<島>-<勝ち方>-<能力>-<チェック>`（例 `10X1-A-K-PG-I`）。
  - 島 `A/F/S/C`、勝ち方 `K/S/E/V/N`（共有文字列に入れるだけで、試合には使わない）、能力 `P F G A L` は正規順で 0〜3 個（0 個のときは `0`）。
  - 前後の空白は除き、小文字は大文字に直す。旧版 `10X0` は「旧版」、`10X9`・`10X01` などは「未知の版」として、理由を付けて弾く。重複・4 個以上・正規順でない並び・未知のコード・不正な文字も弾く。
  - チェック文字は、各文字の順位（0-9A-Z-）に位置の重みを掛けて足し、31 で割った余りを base36 で表したもの。FNV-1a を 36 で割る案は、有効なビルドどうしの 1 文字の書き換え（520 ビルド × 全置換）を 98 件見逃したので採らなかった。現行の方式では総当たりで見逃し 0 件だった（テスト `singleCharEditExhaustiveTest`）。
- ISMCTS の移設: `src/sim/{ismcts,determinize,objectives}.ts` を `src/core/ismcts/` に移した。中身は import のパスを変えただけ。`src/sim/` 側には再エクスポートを残したので、既存のテストとスクリプトはそのまま動く。
- `src/core/ismcts-ai.ts`: 公開ファサード `stepIsmctsAiPlayer`。手の適用、再試行、フォールバックは `stepAiPlayer` と同じ。探索に渡すのは、`buildAiDecisionContext` の値を `sanitizeAiDecisionContext` でさらに削ったものだけ。履歴として渡すのは自軍の情報（今手番で最初に 1 歩動いた部隊、遺跡を選んでいる最中の自軍の保留キュー）だけ。探索の種は、対局の元シード・勢力・ターン・手数をハッシュして作る。
- `src/web/controller.ts`: `aiEngine: "heuristic" | "ismcts"` を追加した（既定は heuristic なので、従来の対局と棋譜は変わらない）。他にも次を追加した。
  - `setAiEngine` は対局中でも切り替えられる。
  - `prepareOpponentBuildMatch` は、ビルドの島へ移って ISMCTS を既定にする。
  - `applyCustomCivToApp(..., opponentEquipped)` は、読み込んだ能力を相手側に装備する。
- UI（島セットアップ）: 次の 3 つを追加した。
  - 自分のビルドコードの表示、コピーボタン、狙う勝ち方の選択。
  - 「他人の文明と対戦」の入力欄、読み込み・外すボタン、エラー表示。
  - 相手 AI の方式の切り替え（Heuristic / ISMCTS）。セットアップ画面と、本編の開発者ドロワー（`ai-engine`）の両方に置いた。
- 境界:
  - `web-boundary.test.ts` で web から import できる core のファイルに `ismcts-ai.ts` と `build-code.ts` を加えた。`\bmcts\b` の禁止はそのまま残した。次も新たに禁止した: 全情報 MCTS の名前（`decideMctsCommand`・`mcts-fullinfo`・`full_info` など）、外部通信 API（`XMLHttpRequest`・`WebSocket`・`EventSource`・`sendBeacon`）。
  - ISMCTS という語を使ってよいファイルを `controller.ts`・`main.ts`・`messages.ts` に限った。import してよいのは `controller.ts`・`main.ts` だけで、import 先は `../core/ismcts-ai.ts` だけ。
  - `main.ts` から import をたどった先に `src/sim/` が入らないことを確かめた。ビルド成果物にも `decideMctsCommand` は含まれない（0 件）。
  - `core-purity.test.ts` で、`src/core`（`ismcts/` を含む）が `sim`・`web`・`scripts`・`tests` を import しないことを確かめた。

## 計測の前提

| 項目 | 値 |
|---|---|
| 基点 | `d449b0c` に、この Issue の未コミット差分を載せた作業ツリー |
| 情報前提 | ISMCTS 席は **`imperfect_info_fog_on`**（霧あり。観測射影と決定論化だけを使う）。相手は **`heuristic`（`balanced`）・`observation_only_fog_on`**。全情報 MCTS は使っていない |
| 対局ループ | ブラウザの `advanceAiStep` と同じ。ISMCTS 席は `stepIsmctsAiPlayer`。heuristic 席は `stepAiPlayer`＋`aiTieBreakSaltOf(rngSeed, 勢力)` の塩。1 手番 64 手、総 400 手で打ち切る |
| 島・文明 | `astral_sanctuary`（`astral_none`）・`spore_veins`（`spore_none`）。どちらも能力なし |
| シード・席 | `20450000`〜`20450019`（20 seed）。同じ seed で ISMCTS を A と B の両方に置く（各セル N=40）。時間の再計測は `20450000`〜`20450002`（各 N=6） |
| 時間 | ISMCTS 席の 1 手（`stepIsmctsAiPlayer` 1 回。再試行を含む）を `performance.now()` で測った。Apple Silicon（10 コア）上の Node 24 での値。スマホ実機では測っていない |
| 採択基準（実行前に固定） | 両島で、1 手平均 ≤ 250ms・p95 ≤ 600ms・対 heuristic スコア ≥ 45% を満たす最大の反復数。最大反復でも平均が 1000ms を超えたら止めて計画し直す |

注: M17-D02 は、勝率の計測に heuristic を使わず noisy-heuristic を使うよう定めている。今回は「ブラウザで実際に相手にする heuristic（塩あり）に弱すぎないか」を見るため、依頼どおり heuristic を相手にした。

## 結果

### 強さ（N=40、`--jobs 4` 並列。時間の列は並列実行の影響を受けている）

| 島 | 反復 | N | 1手平均ms | p95ms | スコア% | 95%CI | A席% | B席% |
|---|---:|---:|---:|---:|---:|---|---:|---:|
| 星冠の白亜神域 | 16 | 40 | 61.7 | 87.7 | 72.5 | [58.5, 86.5] | 90.0 | 55.0 |
| 星冠の白亜神域 | 24 | 40 | 91.6 | 131.6 | 82.5 | [70.6, 94.4] | 85.0 | 80.0 |
| 星冠の白亜神域 | 32 | 40 | 133.8 | 192.7 | 77.5 | [64.4, 90.6] | 90.0 | 65.0 |
| 星冠の白亜神域 | 40 | 40 | 182.7 | 288.8 | 67.5 | [52.8, 82.2] | 65.0 | 70.0 |
| 胞子の脈 | 16 | 40 | 73.4 | 109.8 | 42.5 | [27.0, 58.0] | 60.0 | 25.0 |
| 胞子の脈 | 24 | 40 | 139.2 | 198.5 | 40.0 | [24.6, 55.4] | 45.0 | 35.0 |
| 胞子の脈 | 32 | 40 | 174.1 | 250.2 | 35.0 | [20.0, 50.0] | 45.0 | 25.0 |
| 胞子の脈 | 40 | 40 | 191.4 | 306.4 | 47.5 | [31.8, 63.2] | 75.0 | 20.0 |

決着の内訳（全セル）は [`issue-6-ismcts-browser-bench.md`](../../scripts/balance-research/results/issue-6-ismcts-browser-bench.md) にある。星冠では ISMCTS の勝ちの大半が科学勝利だった。胞子の脈では、ISMCTS の負けの多くが首都陥落（12〜18 局）だった。この強さの計測の後半は、同じマシンで `npm test` を同時に走らせていた。そのため時間の列は高めに出ており、時間は下の逐次計測を正とする。

### 時間（逐次 `--jobs 1`、各 N=6。この表の勝率は判断に使わない）

| 島 | 反復 | ISMCTS手数 | 1手平均ms | p95ms | 最大ms |
|---|---:|---:|---:|---:|---:|
| 星冠の白亜神域 | 16 | 350 | 49.1 | 65.2 | 128.0 |
| 星冠の白亜神域 | 24 | 307 | 69.1 | 94.7 | 264.5 |
| 星冠の白亜神域 | 32 | 310 | 91.7 | 128.1 | 247.0 |
| 星冠の白亜神域 | 40 | 323 | 113.6 | 152.7 | 280.9 |
| 胞子の脈 | 16 | 233 | 47.8 | 66.1 | 120.0 |
| 胞子の脈 | 24 | 266 | 66.6 | 95.0 | 184.2 |
| 胞子の脈 | 32 | 248 | 88.4 | 122.3 | 206.4 |
| 胞子の脈 | 40 | 245 | 117.6 | 158.8 | 268.4 |

### 判定

- 時間: 4 段階すべてで基準（平均 250ms・p95 600ms）を大きく下回った。1 手の時間は反復数にほぼ比例し、1 反復あたり約 3ms。
- 強さ: 星冠は全段階で 45% 以上。胞子の脈で 45% 以上だったのは 40 反復（47.5%）だけ。基準に従い **40 反復を採った**。
- ただし胞子の脈の 4 段階は 35.0〜47.5% に収まり、95%CI はすべて重なっている。反復数による強さの差は検出できていない。40 反復の 95%CI の下限も 45% を割っている。胞子の脈で heuristic に勝ち越すには、反復数ではなく評価（首都の守り）か島側の手当てが要る。これは別 Issue とする。
- 止める条件（平均 1000ms 超）には当たらなかった。

## 残る制約・未確認

- スマホ実機での時間は測っていない。端末が 3〜5 倍遅いと仮定すると、40 反復で 1 手 0.35〜0.6 秒、p95 で 0.8 秒前後になる見込み（推測）。探索は main スレッドで同期的に走るため、AI の手番中は操作が止まる。遅すぎる場合は、Web Worker 化か反復数を下げることを検討する。
- 探索の種には対局の元シード（`config.rngSeed`）をハッシュして混ぜている。ブラウザで AI の手を決定論にするためで、heuristic の同点崩しの塩と同じ扱い。探索には sanitize 済みのコンテキストしか渡らないため、隠れた情報が判断に入る経路はない。
- 狙う勝ち方は共有文字列に入れるだけで、試合と AI には渡さない。
- 相手に能力を装備した状態での強さは測っていない（計測は能力なし）。

## 再現

```sh
node scripts/balance-research/issue6-ismcts-browser-bench.ts --jobs 4 --out scripts/balance-research/results/issue-6-ismcts-browser-bench.md
node scripts/balance-research/issue6-ismcts-browser-bench.ts --jobs 1 --seeds 3 --out scripts/balance-research/results/issue-6-ismcts-browser-timing-jobs1.md
```
