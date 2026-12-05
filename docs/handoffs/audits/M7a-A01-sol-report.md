# M7a-A01 Pass 1 独立品質監査報告書

- 監査担当 Sol
- 対象 `m7a` の `243eb6de1affca3bee8fc8b931a9a7768639cf17`。比較基準は `v0.6-m6b-approved`（`45d74d8`）
- **Verdict `REQUEST_CHANGES`**
- **Blocker 0 / Major 1 / Minor 1 / Question 0**

## 指摘

### Major 1 — 320 手到達後に未決着の局を返し、集計が引き分けに数える

[`playSimMatch`](../../../src/sim/policies.ts#L117) は上限到達後に手番終了と遺跡報酬 0 番で進めるが、その処理にも固定の 64 手枠がある。正規のルール設定として受理される `maxTurns: 100` では、勝利条件を満たさずに枠を使い切る。[`summarizeMatches`](../../../src/sim/sweep.ts#L149) は A・B の勝利以外を引き分けとして数えるため、未決着局が引分率を押し上げ、VP 平均にも 0 が入る。

隔離コピーで次の条件を実行した。例外は発生せず全コマンドを再生できたが、384 手、58 ターンで `Playing / NoWinner / None` のまま返り、VP は A/B ともに 0 だった。上書きの `maxTurns` だけを 30 にすると、同じ 320 手上限から 330 手で `Finished / WinnerB / VpVictory` に到達した。

```ts
playSimMatch({
  boardId: "grid7x7_hex",
  variant: {
    ...BALANCE_SWEEP_VARIANTS[0],
    configOverrides: {
      maxTurns: 100,
      economicVictoryTiles: 1000,
      initialHp: 10000,
      techEnabled: false,
    },
  },
  seed: 20261205,
  policyA: "noisy-heuristic",
  policyB: "noisy-heuristic",
  maxTotalSteps: 320,
})
```

強制終了の予算は残り手番数と遺跡報酬キューから算出し、決着を確認してから集計へ渡す。上記 2 条件と、上限到達時に報酬選択中の条件で検証できる。

### Minor 1 — リプレイ抜粋が通常の自動配置徴兵を満杯不発と表示する

[`formatCommandShort`](../../../src/sim/actions.ts#L102) は `targetTile` を省略した徴兵を一律に「徴兵(満杯不発)」と表示する。空きがある場合、エンジンは候補の先頭に配置する。保存済みレポートの [該当リプレイ](../../reports/M7a-balance-sweep.md#L532)（`ruins-treasury-only`、観測のみ、シード `20261225`）では 12 手目の候補が `[3, 2, 9]` で、実イベントは `UnitRecruited`（`A2`、タイル 3、費用 8）。この局の `recruitMisfireCount` は 0 で、表の集計と整合していた。

省略コマンドの表示を「徴兵(配置先自動)」など結果を断定しない文言に修正してレポートを再生成する。実行結果を表示する場合は `RecruitMisfired` イベントで判別できる。

## 実行・照合結果

| 検証 | 結果 |
| --- | --- |
| `npm run typecheck` | exit 0 |
| `npx --no-install vitest run tests/unit/sim-m7a.test.ts --configLoader runner` | exit 0、43/43 件 |
| `npm run build -- --configLoader runner` | exit 0 |
| `npm run sim:balance -- --group resource --mcts-games 2 --noisy-games 4 --iterations 25 --out .audit/smoke.md` | exit 0、3 条件 × 2 方針、計 18 局 |
| `npm run sim:balance -- --out .audit/full.md` | exit 0、10 条件、計 280 局。所要時間行を除いて保存済み Markdown と完全一致 |
| 掲載された再現コマンド | 52 件すべて実行して exit 0（固有コマンド 46 件）。全情報 24 件、観測のみ 28 件。勝者、勝利理由、ターン、両 VP、コマンド抜粋と総数、設定が保存済み Markdown と一致。抜粋の徴兵表記と実イベントの不一致は Minor 1 に記載 |
| 全コマンドのエンジン再生 | 抽出 52 件（固有 46 局）を `replayMatchCommands` で再生。拒否 0、全局が終局し、`winner`、`victoryReason`、`turns`、`vpA`、`vpB` が一致 |

## 実装確認

- **MCTS の A 視点価値**。[`mcts.ts`](../../../src/sim/mcts.ts#L174) は各ノードに A 視点の報酬をそのまま加算する。UCT の活用項と根の同訪問数時の比較は、親の手番が A なら平均値、B なら `1 - meanForA` を最大化する。遺跡報酬キューを 2 件用意し、1 件目の選択後も同じ勢力が続く局面を A/B で検証した。両者とも有利な候補 1 を選び、得られた `valueForA` は A 手番で 0.97356、B 手番で 0.05770。残りが候補 1 件のときは探索なしで候補 0 を返し、適用後に手番が交代した。
- **満杯徴兵**。配置候補 0 件で `targetTile` プロパティを持たない `{ kind: "Recruit" }` が 1 件だけ列挙され、実行すると `RecruitMisfired` と設定どおりの資金・科学還元が発生した。同じ状態で明示タイルを指定すると `InvalidRecruitTile`。満杯徴兵と手番終了だけが合法の別局面では、B の MCTS が満杯徴兵を選び、実行まで通過した。
- **決定論と終局順位**。探索・確率選択・ゲーム内乱数は `nextRngUint32`（Mulberry32）に到達する。対象コードに `Math.random` の呼び出しは 0 件。追加プローブでも `Math.random` を呼ぶと例外を投げるようにした上で、同一シードの MCTS 結果・観測方針の決定・全コマンドのエンジン再生を確認した。終局評価は合法ターンの全域で A 勝ちが `(0.95, 1]`、引き分けが `0.5`、B 勝ちが `[0, 0.05)`。極端な VP 差でも未決着評価は `[0.12, 0.88]`。報酬選択直前の上限到達でも候補 0 を適用して決着した。320 手後の長期局は Major 1 に記載した。
- **霧での情報非干渉**。[`decideNoisyHeuristicCommand`](../../../src/sim/policies.ts#L35) の入力は `AiDecisionContext`、方針、乱数状態、選択設定。候補ランクと重みはそのコンテキストに由来する。ランナーは未探索マスへの試行で通行不能が返ったときにだけ、その地形拒否を次の判断に引き継ぐ。A/B それぞれで未探索マスの地形・領有・通行量と相手の資金・科学を変えても、観測コンテキスト全体は同一で、各 64 シードの決定と次の乱数状態が一致した。
- **情報前提と霧設定の 3 箇所明記**。[`report.ts`](../../../src/sim/report.ts#L68) の冒頭・比較表・リプレイ各出力を確認し、保存済み Markdown の冒頭 2 方針、比較表 10 件の見出しと全 44 データ行、抽出リプレイ全 52 件を機械照合した。「全情報 MCTS（霧無視・EngineState 直接探索）」または「観測のみ（霧あり遵守・非チート）」、対応する `infoRegime`、`fogEnabled=true` の欠落は 0 件。

## 隔離と後片付け

最初の CLI 実行から、すべての型チェック・テスト・ビルド・シミュレーションと追加プローブを `git archive HEAD` から展開した OS `TMPDIR` 配下の一時コピーに限定した。Node v24.19.0、npm 12.0.2 で隔離側に `npm ci` し、npm キャッシュとプロセスの `TMPDIR` もコピー内に置いた。隔離側の `vite.config.ts` と `vitest.config.ts` にそれぞれ `.audit/vite-cache` と `.audit/vitest-cache` の絶対パスを設定し、ビルドとテストは `--configLoader runner` で実行した。Vite PID `73394` とポート `5173` への操作・接続は 0 件。

| 元リポジトリ・OS 側の確認 | 開始前 | 一時コピー削除後 |
| --- | --- | --- |
| `node_modules/.vite` | 存在 | 存在 |
| inode | `101535181` | `101535181` |
| mtime（Unix 秒） | `1796454050` | `1796454050` |
| size（バイト） | `128` | `128` |
| ctime（Unix 秒） | `1796454050` | `1796454050` |
| OS `TMPDIR` 直下の `SANY*` | 1,134 | 1,134（差分 `+0`） |

一時ディレクトリの残存は 0 件。監査報告書の作成直前に作業ツリーがクリーンであることを確認した。
