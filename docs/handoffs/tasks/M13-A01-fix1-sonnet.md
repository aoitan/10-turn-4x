# M13-A01 指摘修正指示（Pass 1 Fix — Claude Code Sonnet 担当）

- **関連監査**: [M13-A01 監査報告](../audits/M13-A01-sol-report.md)・[Opus 修正指示](M13-A01-fix1-opus.md)
- **担当モデル**: Claude Code Sonnet（`sonnet`）
- **前提**: Opus による `M13-A01-fix1-opus.md` が完了済みであること。
- **排他変更ファイル範囲（厳守）**: `src/sim/types.ts`, `mcts.ts`, `policies.ts`, `report.ts`, `sweep.ts`, `cli.ts`, `tests/unit/sim-m7a.test.ts`, `tests/unit/sim-ismcts.test.ts`, `scripts/balance-research/lib/cell.ts`, `scripts/balance-research/compare-ai-methods.ts`, `scripts/balance-research/compare-ai-worker.ts` のみ。

---

## 修正必須項目

### 1. B1 & M2 — `searchSeed` 独立化＋既存対局の完全互換保持 (`policies.ts`, `types.ts`, `report.ts`, `compare-ai-worker.ts`)
- **B1（対局シードと探索シードの分離）**:
  - `PlaySimMatchOptions` に任意の `readonly searchSeed?: number` を追加。
  - `policies.ts`: `options.searchSeed !== undefined` のときは **`seed`（実局の `rngSeed`）を一切混ぜず `options.searchSeed` だけ** から `aiRngA` / `aiRngB` を初期化する（`initRngState((options.searchSeed ^ AI_STREAM_MASK_A) >>> 0)` 等）。
  - `compare-ai-worker.ts`: すべての対戦で明示的な独立 `searchSeed`（例: セル/局番号由来の定数導出、`seed` と同一でない、かつ対局シードとは切り離されたシード）を渡すか、CLI/テストから設定可能にする。
- **M2（既存対局・掃引のシード再現性と書式互換）**:
  - `policies.ts`: `policyA !== "ismcts" && policyB !== "ismcts" && options.searchSeed === undefined` のときは、**HEAD (`1acc610`) と同じ単一乱数ストリーム `aiRng = initRngState((seed ^ 0x9e3779b9) >>> 0)`** を使う！これにより既存の `mcts-fullinfo` と `noisy-heuristic` の全シード棋譜・掃引結果が HEAD と 100% 一致する！
  - `policyA === "ismcts" || policyB === "ismcts" || options.searchSeed !== undefined` のときのみ、A/B 独立乱数ストリームを使う。
  - `report.ts`: 冒頭前提ブロックに常に `"imperfect_info_fog_on"` を出さず、`suite.summaries` に `"imperfect_info_fog_on"` が含まれるときだけ（あるいは実際に使われた `activeRegimes` ベース＋従来3前提維持で、`--ismcts-games 0` のときは従来通り 3 前提のみ表示！）表示するように戻す。

### 2. M3 — ISMCTS の再現コマンド修正 (`types.ts`, `sweep.ts`, `report.ts`, `cli.ts`)
- **現状の問題**: `npm run sim:balance -- --ismcts-games 1 --profile economic ...` の出力に含まれる再現コマンドを実行すると `--noisy-games 1`（`noisy-heuristic`）になり、`--profile` も欠落する。
- **修正仕様**:
  - `ExtractedReplay`（`types.ts`）に以下の任意/明示メタデータを追加：
    - `readonly policyA?: SimPolicyName`
    - `readonly policyB?: SimPolicyName`
    - `readonly profileA?: AiProfile`
    - `readonly profileB?: AiProfile`
  - `BalanceSweepSuite` に `readonly ismctsGames?: number`、`readonly profileA?: AiProfile`、`readonly profileB?: AiProfile` を保持する。
  - `sweep.ts`: `toReplay` で `m.policyA`, `m.policyB`, `profileA`, `profileB` を格納し、サマリ作成時も渡す。
  - `report.ts`: 再現コマンド生成時に：
    - `replay.policyA === "ismcts" || replay.policyB === "ismcts" || replay.infoRegime === "imperfect_info_fog_on"` なら `--mcts-games 0 --noisy-games 0 --ismcts-games <n>` を出力する。
    - `mcts-fullinfo` なら `--mcts-games <n> --noisy-games 0`、それ以外は `--mcts-games 0 --noisy-games <n>`。
    - `profileA`/`profileB` が明示されていれば（同じなら `--profile <p>`、異なれば `--profile-a <pa> --profile-b <pb>`）必ずコマンドへ出力する。

### 3. M4 & m2 — `mcts.ts` / `policies.ts` / `compare-ai-*` の比較計測統一と評価契約整合
- **m2（全情報 MCTS と ISMCTS の非 `balanced` 評価契約統一）**:
  - `MctsOptions` に `readonly opponentProfile?: AiProfile`（既定 `"balanced"`）を追加。
  - `mcts.ts`: `options.profile !== undefined && options.profile !== "balanced"` のとき、打ち切り評価 `evaluateStateForA(state, ...)` には、**手番によって入れ替えるのではなく、根の手番プレイヤー `rootPlayer` を基準に固定**して割り当てる（`rootPlayer === "A" ? profile : opponentProfile`, `rootPlayer === "B" ? profile : opponentProfile`）。またロールアウト中の優先度も、自手番 (`state.activePlayer === rootPlayer`) なら `options.profile`、相手手番なら `opponentProfile` を使う！これで `ismcts` と `mcts-fullinfo` の非 `balanced` 実験条件が完全に揃う（`profile` 未指定または `"balanced"` のときは従来通り 100% 不変）。
- **M4（時間軸・仮想/実適用回数・比較表の精度改善）**:
  - `MctsResult`（`mcts.ts`）に `readonly engineApplyCalls: number`（探索木＋ロールアウト内の `applyAiCommand` 呼び出し総数）を追加。
  - `SimMatchDecisionStats`（`types.ts`）に明確な内訳を持たせる：
    - `totalVirtualApplyCallsA`, `totalVirtualApplyCallsB`（探索内部の仮想適用回数）
    - `totalRealApplyCallsA`, `totalRealApplyCallsB`（実局の `applyCommand` 呼び出し回数、再試行含む）
    - `inconsistentDeterminizationsA`, `inconsistentDeterminizationsB`（矛盾により棄却した粒子数）
    - 既存 `totalEngineApplyCallsA/B` は互換のため残すか明確定義。
  - `policies.ts`:
    - `mcts-fullinfo` でも `nowMs` による計測に **`decideMctsCommand` から実局 `applyAiCommand`・`record` まで**（つまり 1 意思決定〜実適用の範囲）を含め、ISMCTS の `stepAiPlayer` 計測範囲と揃える。
    - ISMCTS の未探索再試行時、直前までに残予算を使い切っていた（`budget <= 0`）場合は `minIterations: 0` を渡して無限再反復を防ぎ、観測フォールバックで即座に代替手を返す。
  - `compare-ai-methods.ts` / `compare-ai-worker.ts`:
    - `mcts-fullinfo` / `ismcts` 対 `heuristic` の比較行で、**対象 AI 席自身の指標**（A 席なら A の統計、B 席なら B の統計。全ゲーム平均では対象ポリシーがプレイした全手数の加重平均 `ms/decision`, `nodes/decision`, `sims/decision`, `virtualApplies/decision`, `realApplies/decision`）を正確に集計・表示すること！（heuristic 席の 0 を混ぜない）。
    - **軸 B（時間予算比較）** は、並列ワーカー負荷干渉を避けるため **既定または明示的に逐次 (`jobs=1`) を主基準（あるいは `--time-jobs 1` で逐次強制しつつ並列参考値を分離表記）** とし、並列スピードアップ計測時は「同一条件・同一定義の逐次 wall-clock 時間 ÷ 並列 wall-clock 時間」を明記すること。

### 4. M5（テストの穴の完全塞ぎ） + B1/B2/M1/M3 テスト追加 (`tests/unit/sim-ismcts.test.ts`, `tests/unit/sim-m7a.test.ts`)
`tests/unit/sim-ismcts.test.ts` を以下のように厳格化する：
1. **`unexploredMountainTest` の条件スキップ削除**: 隣接マスが確実に `Unexplored` かつ `Mountain` になる **固定カスタム構築または確定到達局面（シード探索なしで必ず `unexploredMountains.length > 0` を assert）** を使い、`expect(unexploredNeighbors.length).toBeGreaterThan(0)` を必須化！さらに同じ枝で「決定論化で平地なら受理、山なら拒否→同手番別手」が起きることを検証する。
2. **B1 統合テスト（対局シード非依存テスト）**: 固定 `transformInitialState` + 固定 `searchSeed` の下で、`playSimMatch` の `seed` だけを変えた 2 試合で `ismcts` の探索入力と初手が完全一致することを確認。
3. **B2 テスト（2経路遮断局面での矛盾検出・除外テスト）**: Sol 指摘の 13 マス 2経路遮断局面（または同様の複数経路遮断フィクスチャ）で、`sampleDeterminizedState` が補給整合を維持できるか（また強制的に矛盾粒子しか作れない低い `maxAttempts` 時に `consistent: false` を返し `decideImperfectMctsCommand` が矛盾粒子を採用せず `inconsistentDeterminizations > 0` またはフォールバックとなること）を検証。
4. **M1 テスト強化**:
   - **複数遺跡キュー（2件）**: `RuinsRewardChoice` キュー 2 件の固定局面で `history.pendingRuinsQueue` 付きなら 2 件維持＆整合、壊れたキューでは `assertObservationConsistency` が例外を投げること。
   - **`first_step_once` 近接撃破進入**: 隣接敵を近接撃破進入した後に `StepMove` した局面で `history.scoutFirstStepUnitId: null`（まだ StepMove 未消費） vs 誤 ID の差別化と、存在しない ID を `assertObservationConsistency` が拒否すること。
   - **相手補給・相手霧破壊検知**: `assertObservationConsistency` が通常時の相手補給破壊・相手霧破壊を確実に例外検出すること（ダミー分岐ではなく確実に壊して検証）。
   - **再暗転検査の純化**: `exploredDark === undefined` の場合のターン値差し替え誤魔化しを排除し、確実に `Explored`（非 `Visible`）のマスが存在する固定中盤局面でスナップショット破壊を必須検査する。
5. **M3 テスト（再現コマンド実行検証）**: `formatBalanceSweepMarkdown` が出力した ISMCTS リプレイの `npm run sim:balance` 再現コマンド文字列をパース（または同等引数で `runBalanceSweep` 実行）し、同じ勝者・勝利理由・VP・手数が再現されることを検証。
6. **`streamIndependenceTest` の強化**: 初回ターンだけでなく、B 側が複数手・未探索再試行で異なる回数の乱数を消費した後、**同じ状態/観測に戻した後の A 2手目以降** で A 側探索系列が乱れないことを検証。
7. **`policy=ismcts` の `StepMove` 再試行 + 予算0フォールバックテスト**、および **`balanced` 全情報 vs 限定情報の評価契約整合テスト**。

---

## 自己確認条件
1. `npm run typecheck` が exit 0。
2. `npx vitest run tests/unit/sim-m7a.test.ts tests/unit/sim-ismcts.test.ts` 全件 pass。
3. 既存の `node scripts/balance-research/compare-ai-methods.ts --n 1 --iter 2`（および `--axes A,B,C,D`）が壊れず動き、指標定義が一致していること。
4. 完了後に変更概要と検証結果を報告すること。
