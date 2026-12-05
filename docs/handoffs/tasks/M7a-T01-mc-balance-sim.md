# M7a-T01: ルール値比較つきモンテカルロ探索シミュレータ実装と実測レポート

## 目的

[`docs/decisions/decision-log.md`](../../decisions/decision-log.md) §15（`M7a-01`〜`M7a-06`）および [`docs/m7a-mc-balance-sim-plan.md`](../../m7a-mc-balance-sim-plan.md) に基づき、`src/sim/` オフライン探索シミュレータ（UCT-MCTS・観測のみ確率探索・ルール値掃引・Markdown レポート生成・CLI）を TDD で実装し、`grid7x7_hex` での実測比較レポート `docs/reports/M7a-balance-sweep.md` を作成する。

## 厳守制約（重要）

1. **`formal/` 全 20 本の `.qnt`、`src/core/`、`src/web/`、`index.html`、`tests/mbt/` は一切変更しない。**
2. **`tests/regressions/itf/` は `.gitkeep` のみ維持する。**
3. **`src/sim/` の純粋性・境界**：
   - `src/sim/` は `src/web/` を一切 `import` しない。
   - `Math.random()`・`Date.now`・`new Date`・DOM API（`document`, `window`）を一切使わない。乱数は `src/core/rng.ts` の `nextRngUint32`（Mulberry32）のみを使用する。
   - CLI エントリ `src/sim/cli.ts` 以外のモジュール（`types.ts`, `actions.ts`, `mcts.ts`, `policies.ts`, `sweep.ts`, `report.ts`）は `node:fs` / `node:path` / `process` に依存しない純粋 TypeScript とする。
   - **Node 24 ネイティブ実行互換**：`package.json` の `"sim:balance": "node src/sim/cli.ts"` が `node` 直実行で動くよう、`src/sim/` 内では `enum` やコンストラクタ引数修飾子（parameter properties）を使わず、`import type`（`verbatimModuleSyntax` 準拠）および `.ts` 拡張子つき相対/core import を使うこと。
4. **情報前提の 3 箇所必須明記（`M7a-01`）**：
   - すべての試合結果・掃引サマリ・抽出リプレイは `fogEnabled: boolean` と `infoRegime: InfoRegime` を保持する。
   - Markdown レポートでは **①冒頭前提ブロック、②全比較テーブルの各行／見出し、③全抽出リプレイ** の 3 箇所すべてに `全情報 MCTS（霧無視・EngineState 直接探索）` / `観測のみ（霧あり遵守・非チート）` / `観測のみ（霧なし公開盤面）` および `fogEnabled`（霧 ON/OFF）を必ず明記する。
5. **既存のバックグラウンド Vite サーバ（PID `73394` / port `5173`）には絶対に触れない。**
6. **日本語コミット（コミットメッセージにバッククォートを使わない）。**

---

## モジュール設計

### 1. `src/sim/types.ts`（`M7a-01`）
- `export const INFO_REGIMES = ["full_info_ignores_fog", "observation_only_fog_on", "observation_only_fog_off"] as const`
- `export type InfoRegime = (typeof INFO_REGIMES)[number]`
- `export function formatInfoRegimeJa(regime: InfoRegime): string`
  - `"full_info_ignores_fog"` → `"全情報 MCTS（霧無視・EngineState 直接探索）"`
  - `"observation_only_fog_on"` → `"観測のみ（霧あり遵守・非チート）"`
  - `"observation_only_fog_off"` → `"観測のみ（霧なし公開盤面）"`
- `export const SIM_POLICY_NAMES = ["heuristic", "noisy-heuristic", "mcts-fullinfo"] as const`
- `export type SimPolicyName = (typeof SIM_POLICY_NAMES)[number]`
- `SweepGroupId = "baseline" | "resource" | "ruins" | "econ-treasury" | "econ-tiles"`
- `RuleSweepVariant`: `{ id, group, label, description, fogEnabled, configOverrides: Partial<RuleConfig> }`
- `SimMatchResult`: `{ seed, boardId, variantId, configOverrides, fogEnabled, infoRegime, policyA, policyB, winner, victoryReason, turns, totalCommands, vpA, vpB, techsUnlocked, facilitiesBuilt, recruitCount, recruitMisfireCount, researchCount, ruinsExplored, commands }`
- `VariantSweepSummary`: `{ variant, infoRegime, fogEnabled, games, winsA, winsB, draws, winRateA, winRateB, drawRate, victoryReasons, avgTurns, minTurns, avgVpA, avgVpB, avgVpDiffA, techUnlockRates, avgFacilitiesBuilt, avgRecruits, avgRecruitMisfires, avgResearches, avgRuinsExplored, replays: ExtractedReplay[] }`
- `ExtractedReplay`: `{ kind: "shortest-win" | "largest-vp-gap" | "notable-win-reason", title, seed, boardId, variantId, configOverrides, fogEnabled, infoRegime, winner, victoryReason, turns, vpA, vpB, commands }`

### 2. `src/sim/actions.ts`（`M7a-02`）
- `enumerateLegalCommands(state: EngineState): readonly AiCommand[]`
  - 決着済み（`state.status === "Finished"`）は `[]`。
  - `state.phase === "RuinsRewardChoice"`：先頭保留候補 `state.pendingRuinsChoices[0]?.candidates` の各添字 `0..len-1` の `{ kind: "ChooseRuinsReward", choiceIndex }` を返す。
  - `state.phase === "PlayerTurn"`：公開ファサード／検証器だけを使い確定的昇順で列挙する：
    1. `UnlockTech`: `TECH_IDS` 順で `validateUnlockTech(state, tech).ok`
    2. 各生存自軍部隊（`sortedUnitIds(state.units)` のうち `u.owner === state.activePlayer && u.hp > 0`）：
       - `StepMove`: `[...getAvailableMoves(state, u.id)].sort((a,b) => a-b)`
       - `MeleeAttack`: `[...getAvailableAttacks(state, u.id)].sort((a,b) => a-b)`
       - `RangedAttack`: `[...getAvailableRangedTargets(state, u.id)].sort((a,b) => a-b)`
       - `BuildFacility`: `FACILITY_TYPES` 順で `canBuildFacility(state, u.id, f)`
    3. `Recruit`:
       - `const candidates = [...getAvailableRecruitTiles(state)].sort((a,b) => a-b)`
       - `candidates.length > 0` なら `validateRecruitUnit(state, t).ok` を満たす各 `t` について `{ kind: "Recruit", targetTile: t }`
       - **`candidates.length === 0` のとき、`validateRecruitUnit(state, undefined).ok` が真なら `{ kind: "Recruit" }`（`targetTile` 省略）を 1 件だけ追加する**（`validation.ts` は満杯不発時に `targetTile` があると拒否するため必須！）。
    4. `AdditionalResearch`: `validateAdditionalResearch(state).ok`
    5. `EndPlayerTurn`: `validateEndPlayerTurn(state).ok`
- `commandKey(cmd: AiCommand): string`（決定論的な文字列表現・タイブレーク用）
- `formatCommandShort(cmd: AiCommand): string`（人間が読める短縮表記）
- `applyAiCommand(state: EngineState, cmd: AiCommand)`（`EndPlayerTurn` は `endPlayerTurn`、その他は `applyCommand`）
- `replayMatchCommands(boardId: BoardId, config: RuleConfig, commands: readonly AiCommand[])`: 初期状態から全コマンドを順次適用し、途中で不正手が出ないことと最終状態を返す。

### 3. `src/sim/mcts.ts`（`M7a-03`）
- `MctsOptions`: `{ iterations?: number; explorationC?: number; maxRolloutSteps?: number; rolloutEpsilon?: number; maxMatchSteps?: number; rngSeed: number }`
- `MctsResult`: `{ command: AiCommand; visits: number; valueForA: number; exploredNodes: number; infoRegime: "full_info_ignores_fog" }`
- `evaluateTerminalForA(state: EngineState): number`:
  - `WinnerA`: `0.95 + 0.05 * (1 - state.turn / (state.config.maxTurns + 1))`
  - `WinnerB`: `0.05 * (state.turn / (state.config.maxTurns + 1))`
  - `Draw`: `0.5`
  - 未決着打ち切り時：`computeVpBreakdown(...)` の `vp.A.total - vp.B.total` に技術差や部隊 HP 差をごく小さく足し、`0.5 + 0.38 * Math.tanh(diff / 25)` で `[0.12, 0.88]` に写像。
- **複数行動手番の価値管理（`M7a-03`）**：
  - 全ノードが `visits` と `totalValueForA` を保持する。
  - **選択（Select）**: 親ノードの `node.state.activePlayer` が `"A"` なら活用項 `q = child.totalValueForA / child.visits`、`"B"` なら `q = 1 - child.totalValueForA / child.visits`。`UCT = q + c * Math.sqrt(Math.log(parent.visits) / child.visits)` を最大化する（同点は `commandKey` 昇順）。
  - **展開（Expand）**: 未展開手は先頭から順次展開するか、ロールアウト用の軽量優先順位（または Mulberry32 シャッフル順）で展開する（決定論的）。
  - **ロールアウト（Rollout）**: `rolloutEpsilon`（既定 `0.25`）でランダム合法手、残りで軽量ヒューリスティック上位候補（`EndPlayerTurn` は残り枠 0 かつ有効行動なし以外では後回し）を選び、最大 `maxRolloutSteps`（既定 `48`）または終局まで進めて `evaluateTerminalForA` を返す。
  - **逆伝播（Backpropagate）**: パス上のすべてのノードに同じ `rewardForA` を加算（A 視点共通価値なので符号反転しない！）。
  - `legal.length === 1` の場合はイテレーションを回さず即時返す高速パス。
  - 根の最終選択：最多訪問数 → 親プレイヤー視点期待値降順 → `commandKey` 昇順。

### 4. `src/sim/policies.ts`（`M7a-04`）
- `resolvePolicyInfoRegime(policy: SimPolicyName, fogEnabled: boolean): InfoRegime`
  - `mcts-fullinfo` → `"full_info_ignores_fog"`
  - `heuristic` / `noisy-heuristic` → `fogEnabled ? "observation_only_fog_on" : "observation_only_fog_off"`
- `decideNoisyHeuristicCommand(context: AiDecisionContext, profile: AiProfile, rngState: number, options?: { topK?: number; temperature?: number }): { decision: AiDecision; nextRngState: number }`
  - **`buildAiDecisionContext` 由来の観測コンテキストだけを入力とし、`rankAiCandidates(context, profile)` の上位 `topK`（既定 `5`）から `nextRngUint32`（Mulberry32）で Softmax 温度サンプリング** する。
  - 既存の非チート境界を完全遵守するため、`EngineState` を直接参照してはならない（情報非干渉テストで検証する）。
- `playSimMatch(options)`:
  - 指定 `boardId`、`config`、`policyA`、`policyB`、`seed`、`profileA`、`profileB`、`mctsOptions` で 1 局を最後まで実行し、統計と全実行コマンド列を含む `SimMatchResult` を返す（ゲーム内の決定論 PRNG `rngSeed` には毎局 `seed` を設定し、AI の探索乱数は `seed ^ 0x9e3779b9` 等の別ストリームから Mulberry32 で生成する）。
  - 注意：`RuinsRewardChoice` フェーズも含めて正しく進行させ、`MAX_TOTAL_STEPS`（例 `320`）で必ず停止保証する。

### 5. `src/sim/sweep.ts`・`src/sim/report.ts`・`src/sim/cli.ts`・`package.json`（`M7a-04`）
- 掃引バリアント定義 `BALANCE_SWEEP_VARIANTS`（基準＋4 軸、計 10 条件、`boardId = "grid7x7_hex"`, `DEFAULT_RULE_CONFIG` ベースで `fogEnabled: true`）：
  1. `baseline`: 基準（現行 `DEFAULT_RULE_CONFIG`：資源ボーナス `2` / 飛び地 `1`、遺跡 `+4・+4`、経済資金 `36`、経済接続 `8`）
  2. `resource-bonus-1`: 資源資金ボーナス `+1`（`resourceBonusTreasury: 1, resourceEnclaveBonusTreasury: 1`）
  3. `resource-bonus-0`: 資源資金ボーナス `0`（`resourceBonusTreasury: 0, resourceEnclaveBonusTreasury: 0`）
  4. `ruins-treasury-only`: 遺跡 資金のみ（`ruinsExploreTreasury: 4, ruinsExploreScience: 0`）
  5. `ruins-science-only`: 遺跡 科学のみ（`ruinsExploreTreasury: 0, ruinsExploreScience: 4`）
  6. `ruins-none`: 遺跡 報酬なし（`ruinsExploreTreasury: 0, ruinsExploreScience: 0`）
  7. `econ-treasury-48`: 経済勝利 資金 `48`（`economicVictoryTreasury: 48`）
  8. `econ-treasury-60`: 経済勝利 資金 `60`（`economicVictoryTreasury: 60`）
  9. `econ-tiles-12`: 経済勝利 接続 `12` マス（陸 32%、`economicVictoryTiles: 12`）
  10. `econ-tiles-16`: 経済勝利 接続 `16` マス（陸 42%、`economicVictoryTiles: 16`）
  （各比較軸 `resource` / `ruins` / `econ-treasury` / `econ-tiles` のテーブルには必ず `baseline` を先頭行として並べて比較しやすくする。）
- CLI（`src/sim/cli.ts`）引数：
  - `--group <all|baseline|resource|ruins|econ-treasury|econ-tiles>`（既定 `all`）
  - `--board <BoardId>`（既定 `grid7x7_hex`）
  - `--mcts-games <n>`（既定 `4`）
  - `--noisy-games <n>`（既定 `24`）
  - `--iterations <n>`（既定 `40`）
  - `--rollout-steps <n>`（既定 `48`）
  - `--seed <n>`（既定 `20261205`）
  - `--out <path>`（省略時は stdout、指定時はファイルへ保存）
  - 先に 1 条件ベンチマーク計測し、全 10 バリアント ×（`mcts-fullinfo` + `noisy-heuristic`）の実測実行が 1〜2 分前後で完了する実用予算を確認・記録すること。もし既定 `--mcts-games 4 --iterations 40 --rollout-steps 48` で 3 分を超えるようなら、CLI 既定予算を現実的な範囲（例 `--mcts-games 4 --iterations 32 --rollout-steps 40`）に調整してもよい。
- Markdown レポート `formatBalanceSweepMarkdown(suite)`（`src/sim/report.ts`）：
  1. **冒頭前提セクション**：探索エンジンごとの情報前提（`全情報 MCTS（霧無視・EngineState 直接探索）` と `観測のみ（霧あり遵守・非チート）`）、`fogEnabled`、盤面サイズ（`grid7x7_hex`: 49 マス・陸 38・資源 6・遺跡 3）、シード群・イテレーション数を明記。さらに「霧無視 MCTS で見つかった勝ち筋が霧あり観測探索でも再現するかの注意点」を明記。
  2. **軸別横並び比較表（情報前提ごとに別節または明示列付き）**：各テーブルの見出しおよび各行に **`情報前提 (infoRegime)`** と **`霧設定 (fogEnabled)`** を必ず列として含める。指標：A勝率 / B勝率 / 分、勝利理由内訳、平均ターン（最短）、平均VP（A/B・差）、中世解禁率、戦闘/航海/内政率、施設・徴兵・不発・追加研究・遺跡探索の 1 局平均。
  3. **注目リプレイ抽出セクション**：各比較グループ／注目条件から最短勝利局・最大 VP 差局・少数勝利種別局を抽出し、それぞれに `variantId`, `configOverrides`, `fogEnabled`, `infoRegime`（日本語ラベル）, `seed`, `winner`, `victoryReason`, コマンド列抜粋および再現コマンドを明記する。

---

## TDD 手順・実測・報告

1. **Red**：先に `tests/unit/sim-m7a.test.ts` を作成し、未実装状態で全テスト失敗（Red）を確認する：
   - `enumerateLegalCommands`: `RuinsRewardChoice` 列挙、満杯徴兵で `{ kind: "Recruit" }`（`targetTile` なし）が列挙され適用できること。
   - 決定論 & `Math.random` 不使用：同一シードで `decideMctsCommand`・`decideNoisyHeuristicCommand`・`playSimMatch` が完全一致、`src/sim/` 全ファイル静的走査で `Math.random` / `src/web` / DOM 不使用、`cli.ts` 以外の Node IO 不使用。
   - **複数行動手番価値テスト（`M7a-03`）**：盤面途中で先手 A が勝利目前（次の一手で首都陥落や科学勝利、または複数コマンド連続で B が負ける局面）で、MCTS が符号反転バグを起こさず正しい手を選び、`valueForA` が `[0, 1]` で一貫していること。
   - **情報非干渉テスト（`M7a-04`）**：`noisy-heuristic` に `fogEnabled: true` の `EngineState` から構築した `AiDecisionContext` を渡し、相手側の非公開・霧外タイル/資源を変更しても同じシードで決定が完全一致すること。
   - **リプレイ完全再現**：`replayMatchCommands` が全生成ゲームの全コマンドを 0 拒否で再生し、最終状態の勝者・VP が一致すること。
   - **3 箇所明記テスト（`M7a-01`）**：`formatBalanceSweepMarkdown` の出力に、冒頭・比較表・抽出リプレイの 3 箇所それぞれで `全情報 MCTS（霧無視` または `観測のみ（霧あり遵守` と `fogEnabled` 記載が含まれること。
2. **Green**：`src/sim/` と `package.json` を実装し、`npx vitest run tests/unit/sim-m7a.test.ts` 全通過（Green）を確認。
3. **用語集**：`docs/glossary.md` に `## 探索シミュレータ・ルール値掃引（M7a）` 節を追記。
4. **実測掃引実行**：`npm run sim:balance -- --out docs/reports/M7a-balance-sweep.md` を実行し、全 10 バリアント＋基準について `mcts-fullinfo`（霧無視）と `noisy-heuristic`（霧あり遵守）の両方の実測データを `docs/reports/M7a-balance-sweep.md` に生成する（所要時間と発見された知見を確認）。
5. **検証・報告・コミット**：
   - `npm run typecheck && npm run build && npx vitest run tests/unit/sim-m7a.test.ts tests/unit/core-purity.test.ts tests/unit/web-boundary.test.ts tests/unit/web-m6b-zoom.test.ts` が全て exit 0。
   - `git diff --name-only v0.6-m6b-approved..HEAD` に `formal/`・`src/core/`・`src/web/`・`index.html`・`tests/mbt/` が含まれないこと、`tests/regressions/itf/` が `.gitkeep` のみであることを確認。
   - `docs/handoffs/tasks/M7a-T01-report.md` を作成し、すべて日本語（バッククォートなしコミットメッセージ）でコミットする。
