# M7a-T01 実施報告: ルール値比較つきモンテカルロ探索シミュレータ

- 指示書: [`M7a-T01-mc-balance-sim.md`](M7a-T01-mc-balance-sim.md)
- 仕様根拠: `docs/decisions/decision-log.md` §15（`M7a-01`〜`M7a-06`）、`docs/m7a-mc-balance-sim-plan.md`
- 実測レポート: [`docs/reports/M7a-balance-sweep.md`](../../reports/M7a-balance-sweep.md)

## 1. 作ったもの

| 成果物 | 内容 |
|---|---|
| `tests/unit/sim-m7a.test.ts` | 43 テスト。合法手列挙（遺跡選択・満杯徴兵）、MCTS の決定論と A 視点価値、観測のみ方針の情報非干渉、全試合のリプレイ再現、3 箇所明記、静的境界走査 |
| `src/sim/types.ts` | `InfoRegime`・日本語ラベル・掃引/試合/リプレイの型 |
| `src/sim/actions.ts` | 確定昇順の合法手列挙、`commandKey`、`formatCommandShort`、`applyAiCommand`、`replayMatchCommands`、`createVariantConfig` |
| `src/sim/mcts.ts` | UCT-MCTS（`valueForA` 統一保持）、ガイド付きロールアウト、`evaluateTerminalForA` |
| `src/sim/policies.ts` | `resolvePolicyInfoRegime`、`decideNoisyHeuristicCommand`、`playSimMatch`（上限 320 手後は手番終了・遺跡 0 番だけで強制決着） |
| `src/sim/sweep.ts` | 10 条件の `BALANCE_SWEEP_VARIANTS`、集計、注目局抽出、`runBalanceSweep` |
| `src/sim/report.ts` | Markdown 生成（冒頭・全比較表の各行と見出し・全リプレイに情報前提と `fogEnabled`） |
| `src/sim/cli.ts` | `npm run sim:balance`（IO はここだけ）。指示書の引数に加え、再現用の `--variant <id>` を追加 |
| `package.json` | `"sim:balance": "node src/sim/cli.ts"` |
| `docs/glossary.md` | 「探索シミュレータ・ルール値掃引（M7a）」節 |

## 2. 手順と結果

1. **Red**: テストを先に作り、`src/sim/` 未実装でモジュール読み込みに失敗することを確認した。
2. **Green**: 実装後 43/43 通過。途中で 2 件が失敗した。
   - 原因: 「中世解禁で即勝利」の局面で `UnlockTech Medieval` が選ばれず `StepMove` になった。技術解禁は行動枠 0 のため、他の手の後でも同じ手番内に中世を解禁でき、どの手も勝ちに繋がる（探索の不具合ではなくテストの期待が誤り）。
   - 対応: 手の同一性ではなく「手番終了で勝ちを捨てない」「A 視点の `valueForA` が A 手番で 0.9 超、B 手番で 0.1 未満」を検証する形に直した。符号反転があれば B 手番の値が高く出るため、符号の検出力は保てる。
3. **ベンチマーク**: 基準 1 条件（MCTS 1 局＋noisy 4 局）で 0.7 秒、noisy 24 局で 0.1 秒。MCTS 1 局は約 0.7 秒なので、既定予算（`--mcts-games 4 --iterations 40 --rollout-steps 48`）のまま調整不要と判断した。
4. **本番掃引**: `npm run sim:balance -- --out docs/reports/M7a-balance-sweep.md` を実行し、**39.2 秒**で完了（10 条件 × 2 エンジン）。レポート記載の再現コマンドで同一結果になることを 1 件確認した。

## 3. 検証

| 項目 | 結果 |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm run build` | 成功 |
| `npx vitest run`（sim-m7a・core-purity・web-boundary・web-m6b-zoom） | 4 ファイル 119 テスト通過 |
| 禁止領域の差分 | `formal/`・`src/core/`・`src/web/`・`index.html`・`tests/mbt/` に変更なし。`tests/regressions/itf/` は `.gitkeep` のみ |
| Vite（PID 73394 / port 5173） | 触れていない（終了後も稼働を確認） |

`npm test`（pretest の形式検証を含む全体）と Quint 系は実行していない。今回の変更は `src/sim/` の追加だけで、`src/core/` は変更していない。

## 4. 実測から分かったこと（`docs/reports/M7a-balance-sweep.md` より）

局数が少ない（全情報 MCTS は 4 局、観測のみは 24 局）ため、下の数字は傾向であり有意差ではない。両エンジンとも A・B 同方針のミラー対戦で、A 勝率には先手の有利が含まれる。

- **科学勝利が支配的**: 基準条件で、観測のみ（霧あり遵守）は 24 局中 20 局、全情報 MCTS は 4 局中 3 局が科学勝利（`ScienceVictory`）。最短は 4 ターンで、10 ターンの VP 決着まで進んだ局は掃引全体でほぼ出なかった。引き分けは 0 件。
- **経済勝利の閾値はほぼ効かない**: 観測のみで、接続マスを 12・16 にすると 24 局すべてが科学勝利になった（基準は経済勝利 4 局）。資金 48・60 でも経済勝利は 2 局・1 局に減っただけで、勝ち筋が科学に集中している。経済勝利を意味のある選択肢にするには、閾値を上げるより先に科学勝利側（中世の費用・前提、科学の収入）を調べる必要がある。
- **先手の偏り**: 観測のみの基準は A 63%（15/24）。条件による A 勝率の差は小さく、いちばん動いた「遺跡報酬なし」で 83%（20/24）。
- **遺跡報酬なしは先手に寄る傾向**: 観測のみで +20.8pt、全情報 MCTS でも +25pt（4 局）。ただし局数が少なく、断定できない。
- **資源ボーナス**: 観測のみでは勝率・ターン数ともほぼ変わらなかった（63→67%・63%）。
- **徴兵の不発は 0 件**: 全条件・両エンジンで、満杯による不発還元は一度も起きなかった。

## 5. 制約・未確認

- 全情報 MCTS は霧を無視して `EngineState` を探索するため、ここで見えた勝ち筋が霧ありの観測探索で再現するかは未確認。比較できる条件は観測のみ側の結果。
- MCTS は 1 手 40 イテレーションで、合法手が多い局面では根の子ノードを展開しきれない弱い探索である。ロールアウトの優先度（中世解禁を最優先など）は手作りの仮定で、科学勝利への偏りの一因になっている可能性がある。この偏りの切り分けは未実施。
- 観測のみの方針は `rankAiCandidates` の上位 5 手の確率選択で、既存の決定論ヒューリスティックの枠を超える戦略は見つけない。
- 次回確認すること: 局数を増やした再測定（例 `--mcts-games 16 --noisy-games 100`）、科学勝利の費用・前提を変えた条件の追加、ロールアウト優先度を変えた場合に科学勝利の比率が変わるか。
- 独立品質監査 `M7a-A01`（Sol + Luna）は未実施（計画書 Step 4）。
