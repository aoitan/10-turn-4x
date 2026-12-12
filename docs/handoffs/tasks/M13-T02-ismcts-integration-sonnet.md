# M13-T02: 限定情報 MCTS 統合・CLI・情報非漏洩テスト・比較実験基盤（Claude Code Sonnet 担当・A00反映版）

- **関連計画**: [設計調査文書](../../design/imperfect-info-mcts-design.md)・[M13-T01 コア仕様](M13-T01-ismcts-core-opus.md)・[事前設計レビュー A00](../audits/M13-A00-prereview-sol.md)
- **担当モデル**: Claude Code Sonnet（`sonnet`）
- **前提**: `M13-T01`（`src/sim/objectives.ts`, `src/sim/determinize.ts`, `src/sim/ismcts.ts`）が実装済みであること。

---

## 1. 排他変更ファイル範囲（厳守）

作成・変更してよいのは以下のファイルのみ：

1. `src/sim/types.ts`
2. `src/sim/mcts.ts`
3. `src/sim/policies.ts`
4. `src/sim/report.ts`
5. `src/sim/sweep.ts`
6. `src/sim/cli.ts`
7. `tests/unit/sim-m7a.test.ts`
8. `tests/unit/sim-ismcts.test.ts`（新規）
9. `scripts/balance-research/lib/cell.ts`
10. `scripts/balance-research/compare-ai-methods.ts`（新規）
11. `scripts/balance-research/compare-ai-worker.ts`（新規）

**絶対に触れてはならないファイル**:
- `src/core/**`、`formal/**`、`tests/regressions/itf/**`、`src/web/**`、`index.html`
- `src/sim/objectives.ts`, `src/sim/determinize.ts`, `src/sim/ismcts.ts`（Opus 担当ファイル。インターフェース不整合が見つかった場合は修正せず報告すること）

---

## 2. 純粋性・後方互換性制約

- `src/sim/` の純粋モジュール（`cli.ts` 以外）は引き続き `Math.random`、`Date.now`、`new Date`、`document`、`window`、`src/web/`、`node:*`、`process`、`console.*`、`enum`、parameter property を禁止。相対・`../core/` import は `.ts` 拡張子つき、`verbatimModuleSyntax` 準拠。
- **`src/sim/mcts.ts` の完全後方互換**: `profile` 未指定（または `balanced`）かつ `timeBudgetMs` 未指定で `decideMctsCommand(state, options)` を呼んだ場合、既存の決定木・訪問数・乱数消費・返却 `command` が 1 ビットも変わらないこと。
- **`npm run sim:balance` 互換**: `--ismcts-games` 既定値は `0` とし、未指定時の `runBalanceSweep` / `formatBalanceSweepMarkdown` の出力を変更しないこと。

---

## 3. 各ファイルの変更仕様

### 3.1 `src/sim/types.ts` & `src/sim/report.ts`
- `INFO_REGIMES`:
  `export const INFO_REGIMES = ["full_info_ignores_fog", "observation_only_fog_on", "observation_only_fog_off", "imperfect_info_fog_on"] as const`
  - ラベル: `imperfect_info_fog_on: "限定情報 MCTS（霧あり遵守・観測のみ探索）"`
- `SIM_POLICY_NAMES`:
  `export const SIM_POLICY_NAMES = ["heuristic", "noisy-heuristic", "mcts-fullinfo", "ismcts"] as const`
- `SimMatchResult` に任意の計測統計・両席情報前提フィールドを追加：
  ```ts
  export interface SimMatchDecisionStats {
    readonly decisionsA: number
    readonly decisionsB: number
    readonly totalNodesA: number
    readonly totalNodesB: number
    readonly totalSimulationsA: number
    readonly totalSimulationsB: number
    readonly totalEngineApplyCallsA: number
    readonly totalEngineApplyCallsB: number
    readonly unexploredTerrainRetriesA: number
    readonly unexploredTerrainRetriesB: number
    readonly unexpectedRejectionsA: number
    readonly unexpectedRejectionsB: number
    readonly totalElapsedMsA: number
    readonly totalElapsedMsB: number
  }
  ```
  - `readonly seatInfoRegimes?: Readonly<Record<PlayerId, InfoRegime>>`
  - `readonly forcedClosingSteps?: number`
  - `readonly decisionStats?: SimMatchDecisionStats`
- `src/sim/report.ts` の `REGIME_ORDER` に `"imperfect_info_fog_on"` を追加。

### 3.2 `src/sim/mcts.ts`
- `MctsOptions` に任意フィールドを追加：
  - `readonly profile?: AiProfile`
  - `readonly maxIterations?: number`
  - `readonly timeBudgetMs?: number`
  - `readonly nowMs?: () => number`
- `MctsResult` に `readonly simulations: number` を追加。
- `iterations` / `maxIterations` の無効値（整数でない、1未満）には `RangeError` を投げる。
- 評価とロールアウト：
  - `options.profile === undefined || options.profile === "balanced"` のときは既存の `evaluateTerminalForA` / `commandPriority` と完全同一に動くこと。
  - それ以外の `options.profile` 指定時は `src/sim/objectives.ts` の `evaluateStateForA(state, state.activePlayer === "A" ? options.profile : "balanced", state.activePlayer === "B" ? options.profile : "balanced")` と `profileCommandPriority(state, cmd, options.profile)` を使う。
- 停止条件：
  - `const limit = options.maxIterations ?? options.iterations ?? DEFAULT_MCTS_ITERATIONS`
  - `i > 0 && options.timeBudgetMs !== undefined && options.nowMs !== undefined && (options.nowMs() - startMs) >= options.timeBudgetMs` で break（最低 1 回は回す）。
  - `simulations` には実行したイテレーション数を返す（1手パスは `0`）。

### 3.3 `src/sim/policies.ts`（A00 乱数分離・履歴追跡・変換・統計対応）
- `resolvePolicyInfoRegime(policy: SimPolicyName, fogEnabled: boolean): InfoRegime`:
  - `"mcts-fullinfo"` → `"full_info_ignores_fog"`
  - `"ismcts"` → `fogEnabled ? "imperfect_info_fog_on" : "observation_only_fog_off"`
  - `"heuristic"` / `"noisy-heuristic"` → `fogEnabled ? "observation_only_fog_on" : "observation_only_fog_off"`
- **探索乱数ストリームの分離（A00 Blocker 1 対応）**:
  - A と B で **完全に独立した乱数ストリーム `aiRngA` / `aiRngB`** を初期化する（例: `initRngState((seed ^ AI_STREAM_MASK_A) >>> 0)`, `initRngState((seed ^ AI_STREAM_MASK_B) >>> 0)`）。一方の非公開行動・再試行が他方の探索乱数系列に一切影響しないようにする。
- **`ismcts` 実行と `ObservationHistory` 追跡（A00 Major 対応）**:
  - `playSimMatch` で `"ismcts"` 側は必ず **`stepAiPlayer`** を通し、コールバック `decide: (context, p)` 内で `sanitizeAiDecisionContext(context)` → `decideImperfectMctsCommand(sanitized, { ...options.ismctsOptions, profile: p, rngSeed: sideSeed, nowMs: options.nowMs, history })` を呼び出す。
  - `IsmctsResult` を `stepAiPlayer` が要求する `AiDecision`（`{ command: res.command, score: res.score, reason: res.reason, profile: res.profile }`）へ変換する。
  - 勢力別の `scoutFirstStepUnitId` を追跡：今手番に最初に受理された `StepMove` コマンドの `unitId` を記憶し、手番交代時に `null` へリセットする（近接撃破進入は初回 `StepMove` と混同しない）。
  - `Navigation` 解禁時や手番交代時の `blockedUnexploredTiles` を管理する。
  - `RuinsRewardChoice` 中は観測上の `obs.pendingRuinsChoice` を含む保有キューを安全に維持・消費する（消費した先頭は除去）。
- **時間・統計計測**:
  - `options.nowMs` が渡された場合、`"ismcts"` では `stepAiPlayer` 全体の再試行も含めた 1 意思決定単位の開始〜終了時刻を計測し、`timeBudgetMs` 設定時は残り予算を尊重して再試行時にも予算超過しないよう `ismctsOptions` へ渡す（ただし 1 イテレーション保証）。
  - `options.collectStats === true` なら `decisionStats`, `seatInfoRegimes`, `forcedClosingSteps` を返却値に含める。
- **`mcts-fullinfo` との直交性**:
  - `options.profileA` / `options.profileB` が明示されていれば `decideMctsCommand` に `{ profile }` を渡す（未指定なら `profile: undefined` で後方互換維持）。

### 3.4 `src/sim/sweep.ts` & `src/sim/cli.ts`
- `BalanceSweepOptions` に `readonly ismctsGames?: number`（既定 `0`）、`src/sim/cli.ts` に `--ismcts-games <n>` を追加。既定では既存 `sim:balance` 動作に影響を与えない。

### 3.5 `tests/unit/sim-m7a.test.ts` & `tests/unit/sim-ismcts.test.ts`
- `tests/unit/sim-m7a.test.ts`:
  - `INFO_REGIMES` / `SIM_POLICY_NAMES` / `resolvePolicyInfoRegime` の期待値を `"imperfect_info_fog_on"`・`"ismcts"` 追加に更新。
  - `src/sim の境界` の `names` 配列に `"objectives.ts"`, `"determinize.ts"`, `"ismcts.ts"` を追加。
- `tests/unit/sim-ismcts.test.ts`（新規・徹底検証テスト）:
  1. **静的境界・非漏洩テスト**:
     - `determinize.ts`・`ismcts.ts`・`objectives.ts` が `getBoardPreset` / `getSimBoardPreset` / `experimental-boards` / `Math.random` / `Date.now` / `node:` / `process` / `console.` を含まないこと。
     - `determinize.ts` / `ismcts.ts` の限定情報公開関数が引数型に `EngineState` を取らないこと（`assertObservationConsistency` は除く）。
  2. **真の未知状態改変不変テスト（Ground-Truth Tamper Invariance Test）**:
     - `sanitizeAiDecisionContext(buildAiDecisionContext(original, player))` と `sanitizeAiDecisionContext(buildAiDecisionContext(tampered, player))` が **完全一致** すること、さらに生の `buildAiDecisionContext` を `decideImperfectMctsCommand` へ直接渡しても結果（`command`, `visits`, `rootVisits`, `valueForA`, `exploredNodes`, `simulations`, `determinizations`）が **1 ビットも変わらないこと** を以下の **単体改変＋複合改変のすべて** で検証：
       1. `Unexplored` マスの地形・特徴改変（`Land` ↔ `Mountain`/`Sea`、`Plain` ↔ `Resource`/`Ruins`）
       2. `Unexplored` マスに対する `config.resourceVariants` 改変
       3. `state.rngState` および `config.rngSeed` 改変
       4. `unitSightTiles` 外の隠蔽敵部隊の移動・HP 変更・追加配置
       5. 敵の `treasury`, `science`, `exploredRuinsCount` 改変
       6. 再暗転 `Explored` マスの真の `tiles[t]` 改変（所有・施設・`ruinsExplored`；スナップショット不変）
       7. 霧あり B 視点進行中における `roundEndLockedEconA` 改変
       8. `state.nextSeq` のみの改変（イベント連番副経路の不在確認）
  3. **`assertObservationConsistency` 正常系＋異常検出（ネガティブ）テスト**:
     - 正常系：初期、中盤衝突・再暗転、偵察 `first_step_once`（自領と視界が重なるケース・他ユニット移動後・近接撃破進入）、`RuinsRewardChoice`（1件 & 2件連続キュー）、`economicExcludeCapturedTiles: true`、`fogEnabled: false` の各局面で複数シードの `sampleDeterminizedState` がすべて通過すること。
     - 異常検出テスト：サンプル状態の項目（`visibleTiles`, ユニット位置, `ownUnits` の `mp`, `connectedTiles`, `techs`, `tiles[t].owner`, `fog` スナップショット等）を 1 つずつ壊すと `assertObservationConsistency` が確実に例外を投げること。
  4. **観測合法性 & 境界照合 & 未探索衝突価値テスト**:
     - 隣接未探索マスが真に `Mountain` でも未ブロックなら `enumerateObservationLegalCommands` に含まれ、ブロック登録で除外されること。
     - 既に行動済み（`actedThisTurn: true`, `mp >= 1`）部隊は `remainingSlots === 0` でも `StepMove` が列挙され、`BuildFacility` / `RangedAttack` は列挙されないこと。
     - 接続資源割引があるときの施設・徴兵コスト境界が `validation.ts` と一致すること。
     - `stepAiPlayer` 経由で未探索山に当たった際も再試行で手番が続行・完結すること。
  5. **決定論 & 時間予算 & レンジチェックテスト**:
     - 固定 `iterations` でビット完全再現。
     - 擬似 `nowMs` + `timeBudgetMs` で安全停止。
     - 無効 `iterations`（`0`, `-1`, `1.5`）で `RangeError`。
  6. **4 プロファイル直交性テスト（`balanced`, `aggressive`, `science`, `economic`）**:
     - `ismcts` と `mcts-fullinfo` 双方で 4 プロファイルが動作し、A/B 入れ替え対称性・`balanced` と既存 `mcts.ts` のトレース完全一致、さらに経済特化局面で `economic` が `science`/`aggressive` と差別化された経済判断を行うことを検証。
  7. **実戦対局・完全リプレイ再現テスト**:
     - `playSimMatch` で `ismcts` vs `heuristic`（`economic` 等）、`ismcts` vs `mcts-fullinfo`、`ismcts` vs `ismcts` を完走させ、`replayMatchCommands` が `ok: true` かつ最終状態・`winner`・`victoryReason` が一致すること。

### 3.6 `scripts/balance-research/` 比較実験基盤
1. `scripts/balance-research/lib/cell.ts`: `policyA`/`policyB` に `"heuristic" | "noisy-heuristic" | "mcts-fullinfo" | "ismcts"` を追加（既存の `round-end-capital.ts`, `civ-mcts.ts` 等の互換性維持）。
2. `scripts/balance-research/compare-ai-worker.ts` & `scripts/balance-research/compare-ai-methods.ts`:
   - `worker_threads` + チャンク並列（`JOBS` / `--jobs <n>`、`CHUNK`）。
   - 比較軸（CLI オプションで条件指定可能、デフォルトは小規模・高速）：
     - **A. イテレーション揃え比較（Equal-Iteration）**: 例 `heuristic`, `mcts-fullinfo(iter=40)`, `ismcts(iter=40)`（同一シード対＋A/B 先後スワップ）
     - **B. 実行時間揃え比較（Equal-Time-Budget）**: 例 `mcts-fullinfo(time=10ms)`, `ismcts(time=10ms)`
     - **C. 探索予算スケーリング**: 例 `ismcts(iter=20 / 40 / 80)` および `time=5ms / 15ms`
     - **D. プロファイル比較**: `balanced` / `aggressive` / `science` / `economic`
   - 出力指標：両席の `infoRegime`、勝率（先後分離 + 合算）、勝利理由・目標達成指標、1 意思決定あたり平均 ms、平均探索ノード数、平均シミュレーション数、平均未探索再試行回数・強制終了回数、Wall-clock 秒、並列スピードアップ（`--out` Markdown / `--json` JSON 対応）。

---

## 4. 自己確認・完了条件

1. `npm run typecheck` exit 0。
2. `npx vitest run tests/unit/sim-m7a.test.ts tests/unit/sim-ismcts.test.ts` 全件 pass。
3. `git diff` が担当 11 ファイル（+ `docs/handoffs/` 無変更）のみに収まっていること。
4. 完了後、変更ファイル・テスト結果・気づいた点を報告すること。
