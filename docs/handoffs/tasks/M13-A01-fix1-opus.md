# M13-A01 指摘修正指示（Pass 1 Fix — Claude Code Opus 担当）

- **関連監査**: [M13-A01 監査報告](../audits/M13-A01-sol-report.md)
- **担当モデル**: Claude Code Opus（`opus`）
- **排他変更ファイル範囲（厳守）**: `src/sim/determinize.ts`, `src/sim/ismcts.ts`, `src/sim/objectives.ts` のみ（既存 `policies.ts` / `mcts.ts` / `tests/` 等には触れない）

---

## 修正必須項目

### 1. B2 — 複数経路の補給遮断解決＋矛盾粒子の探索排除 (`determinize.ts` + `ismcts.ts`)
- **現状の問題**:
  1. `determinize.ts` の隠蔽敵配置が推定補給到達域を除外しているため、そもそも中立道路上の敵配置による補給遮断を作れない。
  2. 補給修復ループが 1 マスずつ変更して直ちに `extra.size` が減る変更しか採用しないため、2 本以上の並列ルート（例: `0-1-2-3-4-5-6` と `0-7-8-9-10-11-6` の両方に中立道路＋非視界敵部隊がいるケース）を同時に遮断できず、6 回すべて `consistent: false` になる。
  3. `ismcts.ts` が `sample.consistent === false` の粒子をそのまま木探索・逆伝播に使っていた。
- **修正仕様**:
  1. `determinize.ts`:
     - 隠蔽敵部隊を配置する候補空間から「自軍の推定補給到達域の過大な除外」をやめ、`!unitSightTiles` かつ進入可能かつ空きマスすべてを許可する（あるいは既に観測 `obs.economy[player].connectedTiles` と余分に接続してしまうルート上の非視界マスを優先候補とする）。
     - 補給修復ロジックを強化：観測上の `expectedConnected` に含まれない余分なタイル（`extra`）がある場合、`player` 視点で `expectedConnected`（特に非自領や飛び地接続の入口）から `extra` へ至る最短経路・最小カット上の **非視界 (`!unitSightTiles`) の通行可能／中立道路マス** を検出し、単一マスで即減少しなくても **複数ボトルネックを累積的に同時に遮断**（`hasRoad: false` や他領化、敵ユニット配置、Unexplored なら `Mountain` 化）して再判定する多段階修復を行うこと！
     - B2 の具体的反例（全陸 13 マス `0-1-2-3-4-5-6` & `0-7-8-9-10-11-6`、辺 `3-12`/`9-12`、首都 A=0/B=12、A 領・A 部隊 0・6、中立道路記憶あり、3・9 に視界外敵、観測 A 補給 `[0]`）で整合粒子（`consistent: true`）を生成できることを必ず確かめること。
  2. `ismcts.ts`:
     - `IsmctsResult` に以下を追加：
       - `readonly inconsistentDeterminizations: number`（矛盾したため棄却したサンプル数）
       - `readonly engineApplyCalls: number`（木展開＋ロールアウト中に呼んだ `applyAiCommand` の合計回数）
     - **矛盾粒子の完全排除**: `sampleDeterminizedState` の結果が `consistent === false` の場合、そのサンプルを **絶対に木選択・展開・ロールアウト・逆伝播に採用せず破棄** し、`inconsistentDeterminizations++` を加算する（各反復内で最大リトライ回数・総試行キャップ付き）。
     - もし目標反復／予算内に **1 つも整合粒子を得られなかった場合（`determinizations === 0`）** は、矛盾仮想状態での探索を行わず、観測ベース優先度 `observationCommandPriority`（`objectives.ts`）で `rootCandidates` から最善手を選ぶ安全フォールバックを返す（`visits: 0`, `exploredNodes: 1`, `simulations: 0`, `determinizations: 0`）。

### 2. M1 — `assertObservationConsistency` 強化・履歴照合・契約明文化 (`determinize.ts`)
- **現状の問題**:
  - 通常時に相手側 `connectedTiles[other]` や相手側 `fog[other]` を壊しても検知されず、存在しないユニット ID を指す `scoutFirstStepUnitId` も素通りする。
  - `history` を渡した場合のキュー全件や偵察 ID との照合も未実施。
- **修正仕様**:
  - `assertObservationConsistency(context, virtualState, expectedConfig?, history?)` に任意の第4引数 `history?: ObservationHistory` を追加し、以下を追加検証（例外を投げる）：
    1. **通常時（`obs.phase === "PlayerTurn"`）の相手補給・相手霧構造整合**:
       - `virtualState.connectedTiles[other]` が `recomputeAllSupply` 結果と完全一致（昇順・欠損なし）。
       - `virtualState.fog[other].exploredTiles` が昇順・重複なしで `Object.keys(virtualState.fog[other].snapshots)` と一致し、両首都を含む。
    2. **`scoutFirstStepUnitId` 妥当性**:
       - `virtualState.scoutFirstStepUnitId` が `string` なら、`virtualState.units` に存在し、かつ `player` の生存・移動済み部隊でなければならない（存在しない値や他勢力・未移動なら例外！）。
       - もし `history?.scoutFirstStepUnitId !== undefined`（`null` を含む）かつ `first_step_once` なら、`virtualState.scoutFirstStepUnitId === history.scoutFirstStepUnitId` を検証する（`null` の場合は `null` または `undefined`）。
    3. **`history.pendingRuinsQueue` 全件照合**:
       - `obs.phase === "RuinsRewardChoice"` かつ `history?.pendingRuinsQueue` が渡されたとき、`virtualState.pendingRuinsChoices` の長さと各要素（`unitId`, `tileId`, `candidates` の ID 順）が `history.pendingRuinsQueue` と完全一致することを検証する。
    4. **初回領有 `tileFirstOwner` の改善**:
       - `economicExcludeCapturedTiles` 時、飛び地や接続タイルで相手首都や相手側既知領域に由来するマスは安易に `player` にせず、自首都に近い自領優先＋相手領域には `other` を割り当て（非公開履歴は仮説である契約を JSDoc に明記）。
    5. **契約明記**: `sampleDeterminizedState` の JSDoc に「`RuinsRewardChoice` の 2 件目以降および `first_step_once` の厳密追跡には `history` を渡すこと（未指定時は現在観測と整合する仮説 1 つを選ぶ）」と明記。

### 3. M4 / m2 / m1 — `ismcts.ts` & `objectives.ts` の比較・契約整合
- **M4 (`ismcts.ts`)**:
  - `IsmctsResult` に `engineApplyCalls` と `inconsistentDeterminizations` を含める。
  - `timeBudgetMs` 指定時、もし `options.timeBudgetMs <= 0`（例: 再試行呼び出しで残予算が 0 になった場合）かつ `nowMs !== undefined` のとき、既定では `1` 反復ではなく **残予算 0 として即座に観測ベースフォールバックを返すオプションまたは明確仕様**（待って：`sim-ismcts.test.ts` L347 の `timeBudgetTest` は `decideImperfectMctsCommand(ctx, { rngSeed: 5, timeBudgetMs: 0, nowMs: () => t0++, maxRolloutSteps: 6 })` が `expect(zero.simulations).toBe(1)` を要求している！）。よって：
    - `decideImperfectMctsCommand` 単体の契約「少なくとも 1 反復保証（または `minIterations?: number` を導入し、既定 `1` で `timeBudgetTest` 互換、`policies.ts` の再試行呼び出しだけ `minIterations: 0` で残予算 0 時に探索をスキップして観測フォールバックする！）」にすれば両方完璧に満たせる！この `minIterations?: number`（既定 `1`）を `IsmctsOptions` に追加しよう！
- **m2 (`ismcts.ts`, `objectives.ts`)**:
  - `IsmctsOptions` に任意の `readonly opponentProfile?: AiProfile`（既定 `"balanced"`）を追加。
  - `evaluateStateForA` 呼び出しでは、常に根の A/B 固定割り当て：`profileA = player === "A" ? profile : opponentProfile`, `profileB = player === "B" ? profile : opponentProfile` を使う（現行 `ismcts.ts` はこれになっているので、契約としてコメント・型に明記する）。
- **m1 (`ismcts.ts`)**:
  - Stage 0 では受理後の新規地形/敵観測では木ノードを細分化せず、手番・フェーズ・未探索地形拒否・提示遺跡候補で分岐する仕様（一般観測分岐は Stage 2 範囲）である旨を明確なコメントとして記載する。

---

## 自己確認条件
1. `npm run typecheck` が exit 0（ただし一時的に `types.ts`/`policies.ts` 等が `IsmctsResult` の新フィールドをまだ読んでいなくても `IsmctsResult` への**フィールド追加のみ**なら既存呼び出しは壊れないはず！確認すること）。
2. B2 の 2経路遮断プローブを手元テスト（リポジトリ外 `/tmp` 等、終了時削除）で回し、`sampleDeterminizedState` で `consistent: true` が生成され `decideImperfectMctsCommand` が矛盾粒子を採用しないことを確認。
3. 指定 3 ファイル以外は一切変更しない。
