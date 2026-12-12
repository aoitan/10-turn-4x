# M13 限定情報 MCTS（Stage 0）実装・監査・比較実験 完了報告書

- **作成日**: 2026-12-10（統合レポート記録: 2026-12-13）
- **位置づけ**: [設計調査文書](../design/imperfect-info-mcts-design.md) に基づく Stage 0（Structured Determinization ＋ SO-ISMCTS）の導入、4 プロファイル直交化、独立監査・再監査、比較実験の総括記録。
- **関連記録**:
  - 決定ログ §23: [`docs/decisions/decision-log.md`](../decisions/decision-log.md#23-m13-限定情報-mctsstage-0決定事項2026-12-10)
  - 比較実験生データ表: [`docs/reports/M13-imperfect-mcts-comparison.md`](M13-imperfect-mcts-comparison.md)
  - 経済志向ヒューリスティック設計メモ: [`docs/ai-economic-heuristic.md`](../ai-economic-heuristic.md)
  - 最終再監査判定: [`docs/handoffs/audits/M13-A01-reaudit3-sol-report.md`](../handoffs/audits/M13-A01-reaudit3-sol-report.md) — **Verdict: `APPROVE`（Blocker 0 / Major 0 / Minor 0）**

---

## 1. 実装内容と設計上の判断

### 1.1 Structured Determinization ＋境界サニタイズ
- 実装: [`src/sim/determinize.ts`](../../src/sim/determinize.ts)
- `sanitizeAiDecisionContext` を限定情報 API の入口に配置し、未探索タイルの `config.resourceVariants` を完全に破棄し、`config.rngSeed` を `0`、`useBoardDefaultResourceVariants` を `false` に正規化する。
- `mapPrior` は厳格ゼロ知識の `"tile_distribution"` のみを採用し、プリセット逆引き（`getBoardPreset` / `experimental-boards`）を全面禁止した。
- 再暗転（`Explored`）タイルの霧記憶スナップショットを完全保存したまま現在値側の所有変化・複数並列経路の補給遮断を累積修復し、`RuinsRewardChoice` フェーズ中の保留補給集合を維持する。
- 観測と矛盾する粒子（`consistent: false`）は木探索・逆伝播に一切採用せず破棄し、整合粒子を 1 つも得られない場合は観測ベース優先度へ安全にフォールバックする。

### 1.2 SO-ISMCTS 探索
- 実装: [`src/sim/ismcts.ts`](../../src/sim/ismcts.ts)
- 判断ノード → 手の枝 → 観測トークン別結果ノードの 3 層構造と Cowling 式 `availabilityCount` UCB1 を採用。複数行動手番のため `valueForA ∈ [0, 1]` で逆伝播し、B 手番選択時のみ `1 - mean` として解釈する。
- 未探索マスへの `StepMove` / `MeleeAttack` が仮想世界で `ImpassableTerrain` となった場合は、仮想状態・行動枠・乱数状態を据え置いてブロック記憶を更新し、同一手番内で別手へ継続する（受理・拒否の両方の結果を枝の期待値へ統合）。
- 木内部の候補列挙とロールアウトも、両陣営ともその局面の手番側への観測射影のみで実行し、仮想状態の未探索資源や霧外敵の透視を防止している。

### 1.3 4 プロファイル直交評価と後方互換性
- 実装: [`src/sim/objectives.ts`](../../src/sim/objectives.ts), [`src/sim/mcts.ts`](../../src/sim/mcts.ts), [`src/sim/policies.ts`](../../src/sim/policies.ts), [`src/sim/types.ts`](../../src/sim/types.ts), [`src/sim/report.ts`](../../src/sim/report.ts), [`src/sim/sweep.ts`](../../src/sim/sweep.ts), [`src/sim/cli.ts`](../../src/sim/cli.ts)
- `balanced` / `aggressive` / `science` / `economic` の評価関数・優先度関数を `heuristic`・`mcts-fullinfo`・`ismcts` のすべてで直交選択可能にした。評価のプロファイル割当はロールアウト打ち切り時の手番ではなく根の手番席で固定（`opponentProfile` 既定 `"balanced"`）している。
- `mcts-fullinfo` で `profile`・`timeBudgetMs` 未指定時、および `policies.ts` で `ismcts` / `searchSeed` 未使用時は従来の単一乱数ストリーム・数式・Markdown 書式を維持し、比較元 HEAD（`1acc610`）との完全一致を保持した。

---

## 2. 各エージェント・モデルの担当タスク

| エージェント / モデル | 担当タスク・成果物 |
|---|---|
| **Gemini（オーケストレーター・設計責任者）** | タスク分解・仕様策定（[`M13-T01`](../handoffs/tasks/M13-T01-ismcts-core-opus.md)・[`M13-T02`](../handoffs/tasks/M13-T02-ismcts-integration-sonnet.md)）、事前監査・本監査指摘のトリアージと修正指示（[`fix1-opus`](../handoffs/tasks/M13-A01-fix1-opus.md)・[`fix1-sonnet`](../handoffs/tasks/M13-A01-fix1-sonnet.md)・[`fix2`](../handoffs/tasks/M13-A01-fix2.md)）、全体品質ゲート検証、比較実験実行、記録更新（[`decision-log.md`](../decisions/decision-log.md)） |
| **Claude Code Opus（`opus`）** | コアアルゴリズムと厳格な情報境界の設計・実装：[`src/sim/objectives.ts`](../../src/sim/objectives.ts), [`src/sim/determinize.ts`](../../src/sim/determinize.ts), [`src/sim/ismcts.ts`](../../src/sim/ismcts.ts)（複数経路補給修復・矛盾粒子除外・継続メトリクス追加を含む） |
| **Claude Code Sonnet（`sonnet`）** | シミュレータ統合・CLI・自動テスト・比較基盤の実装：[`src/sim/types.ts`](../../src/sim/types.ts), [`src/sim/mcts.ts`](../../src/sim/mcts.ts), [`src/sim/policies.ts`](../../src/sim/policies.ts), [`src/sim/report.ts`](../../src/sim/report.ts), [`src/sim/sweep.ts`](../../src/sim/sweep.ts), [`src/sim/cli.ts`](../../src/sim/cli.ts), [`tests/unit/sim-m7a.test.ts`](../../tests/unit/sim-m7a.test.ts), [`tests/unit/sim-ismcts.test.ts`](../../tests/unit/sim-ismcts.test.ts), [`scripts/balance-research/lib/cell.ts`](../../scripts/balance-research/lib/cell.ts), [`scripts/balance-research/compare-ai-methods.ts`](../../scripts/balance-research/compare-ai-methods.ts), [`scripts/balance-research/compare-ai-worker.ts`](../../scripts/balance-research/compare-ai-worker.ts) |
| **Codex（`gpt-6.2-sol`）** | コード不変更（Read-Only）での事前設計レビュー（[`M13-A00`](../handoffs/audits/M13-A00-prereview-sol.md)）、独立本監査（[`M13-A01`](../handoffs/audits/M13-A01-sol-report.md)）、3回の再監査（[`Re-audit 1`](../handoffs/audits/M13-A01-reaudit1-sol-report.md), [`Re-audit 2`](../handoffs/audits/M13-A01-reaudit2-sol-report.md), [`Re-audit 3`](../handoffs/audits/M13-A01-reaudit3-sol-report.md)） |

---

## 3. タスク分配の理由

- **Opus / Sonnet の排他分離**: 探索木構造・再暗転と補給の連立制約・`availabilityCount`・`blocked:` 継続計測といったアルゴリズム核心 3 ファイルのみを **Opus** に集約し、型定義・ランナー接続・CLI 復元・網羅テスト・並列比較ワーカーなど境界が明確な 11 ファイルを **Sonnet** へ排他配分したことで、ファイル編集競合をゼロに抑えた。
- **Codex（`gpt-6.2-sol`）の独立監査**: 実装担当から完全に独立した Read-Only 監査役が、Node プローブと Vitest ワーカーのメモリ内ロードフック変異検証を用いて、情報漏洩経路およびテストの偽陰性を直接実証する体制とした。

---

## 4. 当初の計画から変更した点と理由

1. **`AiDecisionContext` 生受け取りから `sanitizeAiDecisionContext` 必須化へ変更**（A00 Blocker 1）: `buildAiDecisionContext` が返す `state.config` に対局 `rngSeed` と未探索タイルの `resourceVariants` が含まれるため、限定情報関数の入口で未探索 `resourceVariants` 除去・`rngSeed=0`・`useBoardDefaultResourceVariants=false` を行うサニタイズ境界を新設した。
2. **互換枝フィルタ（山マス除外）から「全試行＋失敗後同手番継続」へ変更**（A00 Blocker 2）: 決定論化で山のマスへの移動候補を事前除外すると「平地だった世界」だけの条件付き期待値に偏るため、未探索手は選択可能とし、`ImpassableTerrain` 発生時に仮想状態・残枠を据え置いて `blocked:<tile>` 枝へ分岐・継続する仕様へ改めた。
3. **`ObservationHistory` からの `GameEvent[]` 削除**（A00 Major）: 観測射影後のイベントでも `seq` 連番に相手非公開行動回数が残る副経路を遮断するため、構造化項目（`permanentlyBlockedTiles`, `scoutFirstStepUnitId`, `pendingRuinsQueue`）のみの型に変更した。
4. **`actions.ts` / `mcts.ts` の import 回避**（M13-T01 実装判断）: 既存 [`src/sim/actions.ts`](../../src/sim/actions.ts) が推移的に `experimental-boards.ts`（盤面プリセット参照）を読むため、コア 3 ファイルは `balanced` 評価式・`commandKey` を独立定義してプリセット依存を物理的にゼロ化した。
5. **独立 `searchSeed` と単一ストリーム互換の両立**（M13-A01 B1 / M2）: `ismcts` を含む対局・掃引では対局 `seed` 非依存の `DEFAULT_ISMCTS_SEARCH_SEED = 0x517cc1b7`（または `--search-seed`）と A/B 独立ストリームを用い、`ismcts` と `searchSeed` を使わない既存対局・掃引は従来の単一ストリームを維持して HEAD（`1acc610`）互換を守った。

---

## 5. 情報漏洩を防ぐ構造とテスト

### 構造的防御
- 限定情報公開 API（`sanitizeAiDecisionContext`, `sampleDeterminizedState`, `enumerateObservationLegalCommands`, `decideImperfectMctsCommand`）は `EngineState` を引数に取らず、盤面プリセット表（`getBoardPreset` / `experimental-boards`）を一切 import しない。
- `applyAiCommand` 時の `ImpassableTerrain`（未探索マス）のみ `blockedUnexploredTiles` で再試行し、根候補は観測のみ（`enumerateObservationLegalCommands`）で列挙するため、隠蔽された山・海を事前透視しない。
- サンプル状態ごとに `assertObservationConsistency` が全観測項目・`ownUnits`・相手補給・相手霧・`first_step_once` 履歴・複数遺跡キュー・首都初回領有・`roundEndLockedEconA` の `null` 保持を検査する。

### 自動テスト
- [`tests/unit/sim-ismcts.test.ts`](../../tests/unit/sim-ismcts.test.ts)（106 件）および [`tests/unit/sim-m7a.test.ts`](../../tests/unit/sim-m7a.test.ts)（62 件）:
  - **静的非漏洩・境界検査**: プリセット import・`EngineState` 引数・時刻・乱数・`node:*` 依存の不在。
  - **真の未知状態改変不変テスト（Ground-Truth Tamper Invariance）**: `Unexplored` 地形/特徴、未探索 `resourceVariants`、`rngState`/`config.rngSeed`、視界外敵ユニット配置/HP/数、敵資金/科学/遺跡数、`Explored` 再暗転タイルの真値、`roundEndLockedEconA`、`nextSeq` を単体および複合で改変しても、`decideImperfectMctsCommand` の返却値が完全に不変であることを検証。
  - **対局シード分離・独立乱数ストリーム**: `searchSeed` 指定時・省略時・`sim:balance` 掃引時ともに対局 `seed` を変えても探索入力・初手が一致すること、相手の消費乱数差後も 2 手番目以降の探索が乱れないことを検証。
  - **変異耐性テスト**: 固定山フィクスチャでの `blocked:<tile>` 分岐＋拒否後継続（`blockedContinuationSteps >= 1`）、予算 0 再試行時の反復/仮想適用増ゼロ（`totalVirtualApplyCallsA === firstRun.engineApplyCalls`）を検証。

---

## 6. 独立レビューの指摘事項・修正内容・再監査結果

| 回次 | 判定 | Blocker / Major / Minor | 主な指摘事項と是正内容 | 報告書 |
|---|---|---|---|---|
| **事前レビュー（`M13-A00`）** | 設計要修正 | 3 / 7 / 1 | 未探索資源/`rngSeed` の生受け取り（→ `sanitizeAiDecisionContext` 新設）、山除外による条件付き偏り（→ 拒否値込み分岐）、複数遺跡時の保留補給（→ 補給保持・履歴キュー）、`seq` 副経路と `RESOURCE_VARIANTS` 値域を事前是正 | [`M13-A00`](../handoffs/audits/M13-A00-prereview-sol.md) |
| **本監査（`M13-A01`）** | `REQUEST_CHANGES` | 2 / 5 / 2 | **B1** 対局シード依存（→ `searchSeed` 独立化）・**B2** 2経路遮断時の補給矛盾採用（→ 累積遮断修復＋`consistent: false` 除外＋観測フォールバック）・**M1** 履歴/破壊チェック不足（→ `assertObservationConsistency` 第4引数追加）・**M2** HEAD 非互換（→ 従来パス維持）・**M3** ISMCTS 再現コマンド誤り（→ `--ismcts-games`・プロファイル復元）・**M4** 計測統一・**M5** テスト穴・**m1/m2** 評価契約を修正 | [`M13-A01`](../handoffs/audits/M13-A01-sol-report.md) |
| **再監査 1（`Re-audit 1`）** | `REQUEST_CHANGES` | 1 / 3 / 0 | B2・M1・M2・M3・m1・m2 解消。残る通常掃引/`worker` の `searchSeed` 省略経路（**B1**）、`record` 前後時計境界（**M4**）、全情報 MCTS 掃引のプロファイル反映（**N1**）、テスト 2 箇所の変異通過（**M5**）を `Fix 2` で修正 | [`Re-audit 1`](../handoffs/audits/M13-A01-reaudit1-sol-report.md) |
| **再監査 2（`Re-audit 2`）** | `REQUEST_CHANGES` | 0 / 1 / 0 | B1・M4・N1 および HEAD 互換（27 局＆Markdown 3 条件バイト一致）を解消。M5 のみ「`blocked:` 直後打切り」「再試行時破棄仮想適用 1 回混入」の 2 変異未検出が残り、`blockedContinuationSteps` 追加と `totalVirtualApplyCallsA` 一致検証を実施 | [`Re-audit 2`](../handoffs/audits/M13-A01-reaudit2-sol-report.md) |
| **最終再監査（`Re-audit 3`）** | **`APPROVE`** | **0 / 0 / 0** | 上記 2 つのメモリ内変異（`blocked`・`extra`）が対象テストを確実に落とすことを実証し、回帰ゼロ・全件解消を確認 | [`Re-audit 3`](../handoffs/audits/M13-A01-reaudit3-sol-report.md) |

---

## 7. 比較実験の結果と品質ゲート

同一条件（盤面 `grid6x6_hex`、霧 `fogEnabled: true`、シード `20261210` から `n=2` × A/B 席入替 = 各カード 4 局、独立 `searchSeed` 由来）で [`compare-ai-methods.ts`](../../scripts/balance-research/compare-ai-methods.ts) を実行した実測結果（全表：[`M13-imperfect-mcts-comparison.md`](M13-imperfect-mcts-comparison.md)）。

### A. イテレーション揃え比較（`iter=20`, 4並列）
- `mcts-fullinfo(iter=20)` vs `heuristic`: 勝率 **100%**（4-0）、**35.67 ms/手**（18.8 sims/手、751.5 仮想適用/手）
- `ismcts(iter=20)` vs `heuristic`: 勝率 **75%**（3-1：A 100%, B 50%）、**59.06 ms/手**（18.4 sims/手、696.1 仮想適用/手、棄却粒子 `0.00`、未探索再試行 `0.75/局`）
- `ismcts(iter=20)` vs `mcts-fullinfo(iter=20)`: `ismcts` 勝率 **25%**（1-3：A 0%, B 50%）、平均決着 `7.5T`

### B. 実行時間揃え比較（`time=10ms`, 逐次 `--time-jobs 1` 主基準）
- `mcts-fullinfo(time=10ms)` vs `heuristic`: 勝率 **100%**、**10.00 ms/手**（**282.8 sims/手**）
- `ismcts(time=10ms)` vs `heuristic`: 勝率 **50%**、**10.22 ms/手**（**4.4 sims/手**）
- `ismcts(time=10ms)` vs `mcts-fullinfo(time=10ms)`: `ismcts` 勝率 **25%**、**10.11 ms/手**（4.3 sims）vs **9.88 ms/手**（244.6 sims）
- ※ `ismcts` は毎反復で決定論化＋グラフ再構成＋補給計算を走るため、同一実時間あたりの反復数は完全情報版の約 1/55 になる一方、時間予算制御・計測境界は一致した。

### C. 探索予算スケーリング（対 `heuristic`）
- 反復予算（4並列）：`iter=20` 勝率 **75%**（60.57 ms/手, VP 差 `-27.5`）→ `iter=40` 勝率 **100%**（138.69 ms/手, VP 差 `+41.3`）→ `iter=80` 勝率 **100%**（267.46 ms/手, VP 差 `+33.5`, 平均決着 `6.8T`）
- 時間予算（逐次）：`time=5ms` 勝率 **50%**（5.19 ms/手, 2.2 sims）→ `time=15ms` 勝率 **75%**（14.57 ms/手, 6.5 sims）

### D. 4 プロファイル比較（`ismcts`, `iter=20` vs `heuristic`）
- すべて勝率 **75%**（3-1）を維持しつつ勝ち筋が明確に分化：`balanced`（Science 3 / Econ 1）、`aggressive`（CapitalFall 1 / Science 1 / VP 1 / Econ 1, VP 差 `+15.0`）、`science`（Science 3 / CapitalFall 1, 平均 `7.0T` 最速）、**`economic`（`EconomicVictory` 3 / Science 1, VP 差 `+10.8`）**

### E. 並列化性能と品質ゲート
- 反復数揃え 10 カード（計 40 局）：`JOBS=1` **115.7 秒** → `JOBS=4` **44.4 秒**（**2.60 倍**スピードアップ、同一結果）。
- ソース/テスト最終編集後の品質ゲート：`npm run typecheck` exit 0、`npm run build` exit 0（`dist/` 28 モジュール 52ms）、`npm run formal:typecheck:f8` exit 0、`npm run formal:test:f8` exit 0、`npx vitest run --maxWorkers=4` **97 ファイル / 3,149 件すべて pass**（84.40s）、`formal/`・`tests/regressions/itf/` の差分 0。

---

## 8. 既知の制約と未解決事項

1. **決定論化の再サンプリングコスト**: 毎反復で `buildCustomGraph` と `recomputeAllSupply` を呼ぶため、`time=10ms` の短時間制限では 4〜5 反復しか回らない（実戦比較時は反復数または時間予算の差を前提に読む必要がある）。
2. **Stage 0 の近似範囲**: 相手資金・科学は自軍比ベースの仮説範囲（0.6〜1.4 倍等）、`roundEndLockedEconA`（B 視点時）や `tileFirstOwner` の飛び地来歴は現在観測からの整合仮説であり、過去ターンの完全再生ではない。
3. **一般の観測分岐の未導入**: `ismcts` の結果ノードキー（`outcomeKey`）は未探索地形拒否と提示遺跡候補で分岐するが、受理後に新たに視認した地形・資源・敵配置に応じた適応的木分岐は未実装である。
4. **比較スクリプトの制約と未コミット状態**: `compare-ai-worker.ts` は同種 MCTS 同士で設定値が異なるカード（例: `ismcts(40)` vs `ismcts(20)`）を未対応としている。また作業ツリー（先行の経済 AI 変更を含む）は本レポート作成時点で未コミット状態である。

---

## 9. 次段階で高度化する場合の候補

1. **Stage 1: 短ホライズン過去再生による粒子フィルタ（Belief State）**: 既報設計（[`docs/design/imperfect-info-mcts-design.md`](../design/imperfect-info-mcts-design.md) §4.2 Stage 1）どおり、初期状態から自軍確定手＋相手混合 `noisy-heuristic` の遷移粒子を保持・観測照合し、構造化サンプラーを退化補充用へ回すことで、相手資金・隠蔽部隊位置・経済ロックイン・初回領有の推定精度を高める。
2. **Graph キャッシュと軽量ロールアウト最適化**: 既知地形が不変な部分や供給判定の差分更新で 1 反復あたりコストを削減し、同時間予算あたりの反復数を底上げする。
3. **Stage 2: 選択的観測分岐（Value of Information）＆ 多人数 MO-ISMCTS**: 偵察 `first_step_once` や未探索遺跡周辺に限り新規観測トークンで分岐させ、同時に 3 勢力以上の多人数戦へ拡張する。
4. **席別の探索設定分離**: `PlaySimMatchOptions` で `mctsOptionsA/B`・`ismctsOptionsA/B` を席別に受け取れるようにし、同一エンジン異予算対決を直接実行可能にする。
