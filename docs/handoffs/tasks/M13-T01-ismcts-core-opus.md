# M13-T01: 限定情報 MCTS コアアルゴリズム実装（Claude Code Opus 担当・A00事前監査反映版）

- **関連計画**: [設計調査文書](../../design/imperfect-info-mcts-design.md)・[事前設計レビュー A00](../audits/M13-A00-prereview-sol.md)
- **担当モデル**: Claude Code Opus（`opus`）
- **位置づけ**: 難度の高いコア設計・実装（目的関数直交化、非漏洩境界サニタイザ、Structured Determinization サンプラー、SO-ISMCTS 探索器）

---

## 1. 排他変更ファイル範囲（厳守）

作成・変更してよいのは以下の **3 ファイルのみ**：

1. `src/sim/objectives.ts`（新規）
2. `src/sim/determinize.ts`（新規）
3. `src/sim/ismcts.ts`（新規）

**絶対に触れてはならないファイル**:
- `src/core/**`、`formal/**`、`tests/**`、`src/web/**`、`index.html`、`scripts/**`
- `src/sim/` の既存ファイル（`types.ts`, `actions.ts`, `mcts.ts`, `policies.ts`, `sweep.ts`, `report.ts`, `cli.ts`, `experimental-boards.ts`）

---

## 2. 純粋性・モジュール境界規約（`tests/unit/sim-m7a.test.ts` 準拠）

上記 3 ファイルは以下を必ず満たすこと：
- `Math.random`、`Date.now`、`new Date`、`document`、`window`、`src/web/` への依存禁止。
- `node:*`、`process`、`console.*` の使用禁止。
- `enum`・コンストラクタ引数修飾子（`constructor(readonly x: ...)` 等）の使用禁止（Node 24 ネイティブ TS 実行互換）。
- `verbatimModuleSyntax` 準拠（型のみの import は必ず `import type`）、相対・`../core/` import には必ず `.ts` 拡張子を付与。
- **盤面プリセット非依存**: `src/core/map-graph.ts` から `buildCustomGraph` と型 `BoardPreset` のみ import 可。**`getBoardPreset` / `getSimBoardPreset` / `experimental-boards.ts` は絶対 import 禁止**。
- **限定情報入口境界の厳守**:
  - `sanitizeAiDecisionContext`, `sampleDeterminizedState`, `enumerateObservationLegalCommands`, `decideImperfectMctsCommand` は **真の `EngineState` を一切受け取らない**。
  - `objectives.ts` の仮想局面評価（探索内部の仮想状態のみに使う）および `assertObservationConsistency`（テスト／検証時に観測と仮想状態の整合を照合するチェッカー）のみが `EngineState` 型を受け取る。
- **時間予算の純粋性**: `timeBudgetMs` 停止判定には外部注入の `nowMs?: () => number` のみを使う。

---

## 3. モジュール別詳細仕様

### 3.1 `src/sim/objectives.ts`

全情報 MCTS と限定情報 MCTS の双方で、ヒューリスティック AI と同一の 4 プロファイル軸（`balanced` / `aggressive` / `science` / `economic`）を直交選択できるようにする純粋評価モジュール。

#### 契約方針（T01/T02 共通）
- **終局報酬の統一**: 決着済み（`state.status === "Finished"`）は全プロファイル共通：`WinnerA` → `0.95 + 0.05 * (1 - frac)`、`WinnerB` → `0.05 * frac`、`Draw` → `0.5`（ただし `frac = state.turn / (state.config.maxTurns + 1)`）。
- **ゼロ和・プロファイル解釈**: 木およびロールアウトは「A 視点価値 `valueForA ∈ [0, 1]`」で逆伝播する。`evaluateStateForA(state, profileA, profileB)` は、未決着打切り時に各陣営の目標達成度を `profileA`（A側）と `profileB`（B側）で評価し、`[0.12, 0.88]` に写像する。
- **後方互換性（厳守）**: `profileA === "balanced" && profileB === "balanced"` のとき、`evaluateStateForA` と `profileCommandPriority(..., "balanced")` は現行 `src/sim/mcts.ts` の `evaluateTerminalForA` および `commandPriority` と **数式・値が 100% 一致** すること。

#### 必須エクスポート
1. `evaluateStateForA(state: EngineState, profileA: AiProfile = "balanced", profileB: AiProfile = "balanced"): number`
   - `balanced` 両者時は既存の式をそのまま返す：
     `diff = vp.A.total - vp.B.total + (state.techs.A.length - state.techs.B.length) * 0.5 + (hpA - hpB) * 0.1`
     `return 0.5 + 0.38 * Math.tanh(diff / 25)`
   - それ以外の組合せは、陣営ごとのプロファイル評価スコア `sideScore(state, player, profile)`（`player` 側の VP 基盤＋戦略特化ボーナス−リスク）の差 `sideScore(state, "A", profileA) - sideScore(state, "B", profileB)` を `0.5 + 0.38 * Math.tanh(diff / 25)` で `[0.12, 0.88]` へ写像する（対称プロファイル時 `profileA === profileB` なら A/B 対称状態が厳密に `0.5` になること！）。
   - 各プロファイル特化項目：
     - `aggressive`: 撃破数、生存部隊数と合計 HP 優位、敵首都までの最短部隊距離の近さ、戦闘技術、防衛施設・前線接触圧力を重視（長期投資への重みを抑える）。
     - `science`: 現在科学値、`Medieval` までの残科学コスト達成率、解禁済み技術数・科学施設数、残ターン×推定科学収入を重視。
     - `economic`: 現在資金、`filterEconomicConnectedTiles`（`src/core/victory.ts`）による自力開拓接続マス数（`economicVictoryTiles` 達成率）、`getEconomicVictoryTreasury(config, player)` 達成率、経済施設数、次の行動枠閾値（`treasurySlotThresholds`）到達、残ターン×安定経済収入見込みを重視し、科学・過剰徴兵への無用な転換を評価しすぎない。
2. `evaluateStateForPlayer(state: EngineState, player: PlayerId, profile: AiProfile = "balanced"): number`
   - `player === "A" ? evaluateStateForA(state, profile, "balanced") : 1 - evaluateStateForA(state, "balanced", profile)`（決着済み時は A/B 反転で `WinnerB` が 0.95+ に、`Draw` が 0.5 になる）。
3. `profileCommandPriority(state: EngineState, cmd: AiCommand, profile: AiProfile = "balanced"): number`
   - `profile === "balanced"` 時は現行 `mcts.ts` の `commandPriority(state, cmd)` と完全一致。
   - `aggressive`: `MeleeAttack` / `RangedAttack` / 相手首都接近 `StepMove` / `Recruit` / `Combat` 解禁を優先。
   - `science`: `Medieval` は 100、科学前提技術・`Science` 施設・`AdditionalResearch`・科学報酬寄りの評価を上げる。
   - `economic`: `Economic` 施設（特に未建設資源・自領）、`economicConnectedTiles` を広げる隣接拡張移動、経済勝利に繋がる黒字維持を優先し、`AdditionalResearch` や不要な徴兵の優先度を下げる。

---

### 3.2 `src/sim/determinize.ts`（A00 Blocker 1・3・Major 全面反映）

#### 入力サニタイズ境界（Blocker 1 対応）
生の `AiDecisionContext` は `state.config`（`rngSeed` や未探索タイルの `resourceVariants` を含む）を持つため、**決定論化および探索の前に必ず以下のサニタイザを通す**こと：

```ts
export type MapPriorMode = "tile_distribution"

/**
 * Stage 0 の構造化履歴。GameEvent をそのまま渡すと glob seq 経由で相手非公開行動回数が漏洩するため、
 * 観測安全に射影された必要最小限の履歴のみを受け取る（Stage 1 粒子フィルタへ拡張可）。
 */
export interface ObservationHistory {
  /** 自軍が過去に試行して ImpassableTerrain で拒否された未探索タイル集合（手番内または航海未解禁中記憶）。 */
  readonly permanentlyBlockedTiles?: readonly TileId[]
  /** 自軍の今手番における最初の 1 歩移動（StepMove）を実行した部隊 ID（first_step_once 復元用）。 */
  readonly scoutFirstStepUnitId?: UnitId | null
  /** 自軍の RuinsRewardChoice 中に保持されている既知の保留遺跡キュー（同手番複数発見時用）。 */
  readonly pendingRuinsQueue?: readonly PendingRuinsChoice[]
}

/** 未探索の resourceVariants と rngSeed を完全に除去した安全な AI 決定コンテキスト。 */
export interface SanitizedAiDecisionContext {
  readonly player: PlayerId
  readonly observation: PlayerObservation
  readonly ownUnits: Readonly<Record<UnitId, AiOwnUnitDetail>>
  readonly topology: AiBoardTopology
  /** rngSeed=0, useBoardDefaultResourceVariants=false, 未探索マスの resourceVariants キー完全除去済み。 */
  readonly config: RuleConfig
  readonly blockedUnexploredTiles: readonly TileId[]
}
```

#### 必須エクスポート関数
1. `sanitizeAiDecisionContext(context: AiDecisionContext | SanitizedAiDecisionContext): SanitizedAiDecisionContext`
   - 観測 `context.observation.tiles[t].visibility !== "Unexplored"` なタイル `t` についてのみ `context.config.resourceVariants[t]` を残し（しかも `obs.tiles[t].feature === "Resource"` に限る）、**`Unexplored` タイルの `resourceVariants` エントリは一切読まずに破棄**する。
   - `config.rngSeed` は常に `0` に正規化、`useBoardDefaultResourceVariants` は常に `false` に正規化する。
   - `blockedUnexploredTiles` は重複除去して昇順コピーする。
   - 重要：**`decideImperfectMctsCommand` および `sampleDeterminizedState` の内部処理は、必ず先頭で `sanitizeAiDecisionContext(context)` を通した `sanitized` のみを参照し、生の `context.config` は二度と触らないこと！**

2. `buildDeterminizedConfig(sanitized: SanitizedAiDecisionContext, sampledUnexploredResourceVariants: Readonly<Record<TileId, ResourceVariant>>, sampledSeed: number): RuleConfig`
   - `sanitized.config` の既知 `resourceVariants` と、サンプラーが `feature === "Resource"` を振った未探索タイルの `sampledUnexploredResourceVariants`（**必ず `RESOURCE_VARIANTS` の有効値のみ、`"fish"`/`"livestock"` 等は禁止！**）を合成し、`rngSeed: sampledSeed`, `useBoardDefaultResourceVariants: false` で `createRuleConfig` を通して有効な凍結 `RuleConfig` を作る。

3. `sampleDeterminizedState(context: AiDecisionContext | SanitizedAiDecisionContext, rngState: number, options?: DeterminizeOptions): DeterminizeSample`
   - **前提**: 入力から `sanitizeAiDecisionContext(context)` を実行。`EngineState` は一切受け取らない。
   - **対象局面**: 進行中 `obs.status === "Playing"`（通常 `obs.activePlayer === context.player` を想定するが、汎用性も維持）。
   - **未探索地形・資源**:
     - `blocked = new Set([...sanitized.blockedUnexploredTiles, ...(options?.history?.permanentlyBlockedTiles ?? [])])`
     - `Unexplored` かつ `blocked.has(t)` のマスは必ず通行不能地形（航海技術未解禁かつ `!config.seaPassable` なら `"Mountain"` または `"Sea"`、海進入可なら `"Mountain"`）にする。
     - それ以外の `Unexplored` マスは事前分布（例: `Land` 約 82%, `Sea` 約 10%, `Mountain` 約 8%; `Land` の内訳 `Plain`/`Forest`/`Hill`/`Resource`/`Ruins`）からサンプリングし、`feature === "Resource"` の未探索マスにだけ `RESOURCE_VARIANTS` から探索 RNG で資源バリエーションを付与する（または `config.resourceVariants` が空の従来ルール時は空にする等、元のルール前提と矛盾しないように、例えば既知の資源マスにバリエーションが付いているか `useBoardDefaultResourceVariants` 的パターンかに関わらず `createRuleConfig` で許容される `RESOURCE_VARIANTS` のみを使う）。
   - **再暗転 (`Explored`)・敵部隊・補給の連立（A00 Major 対応）**:
     - `Visible` マスは `obs.tiles[t].snapshot` をそのまま `virtualTiles[t]` に設定。
     - `Explored` マスは `fog[player].snapshots[t]` を `obs.tiles[t].snapshot` で **100% 完全保存** する。一方、`virtualTiles[t]` については：
       - 「現在 `player` が領有する陸マスは必ず `Visible` に入る」ため、もし `snapshot.owner === player` で現在 `Explored` なマスがあれば、仮想世界の現在値では `owner` を `otherPlayer(player)` または `null` に変更して `visibleTiles` との整合性を守る。
       - 同様に `Unexplored` マスの `virtualTiles[t].owner` も絶対に `player` にしない（`null` または低確率で `otherPlayer(player)`）。
       - **補給の連立**: 通常の `PlayerTurn` 時は `recomputeAllSupply(graph, virtualTiles, virtualUnits, capitals)` の結果 `virtualConnected[player]` が `obs.economy[player].connectedTiles` と一致しなければならない。万一、隠蔽敵部隊や再暗転マスの塗り替えによって `virtualConnected[player]` が崩れた場合は、該当マスからの敵除去・非遮断配置へ調整（最大再試行回数つきフォールバック）し、必ず観測済みの補給集合と一致させる。
     - **見えている敵 (`obs.units` で `u.owner !== player`)**:
       - `id, owner, pos, hp` は厳密一致。`newlyRecruited` は観測値が非 `null` ならそのまま、`null`（1歩外リング）ならあり得る `boolean` をサンプル。
       - 敵ユニットの配置マスがもし `Unexplored` だった場合は（自軍隣接1歩外等では `Visible` 外の `Explored`/`Unexplored` になりうる！）、その敵が海に入れるなら `Land|Sea`、入れないなら必ず `Land` に地形を確定して正当なユニット配置にする。
     - **見えない敵 (`!unitSightTiles`)**:
       - 敵残存数の推定（初期数+ターン経過増援−撃破数−既視敵数）に基づき、`!unitSightTiles.has(pos)` かつ進入可能（敵航海有無考慮）かつ他ユニット非占有かつ **`player` の補給接続経路を勝手に遮断しない** マスへ配置する。
     - **`RuinsRewardChoice` の特別扱い（A00 Blocker 3 対応）**:
       - `obs.phase === "RuinsRewardChoice"` のとき、エンジンは「領有確定済みだが、全保留遺跡選択が終わるまで `recomputeAllSupply` を保留」している（`src/core/resolver.ts` L766）。
       - したがってこのときは **`recomputeAllSupply` で `virtualState.connectedTiles[player]` を上書きせず、観測値 `obs.economy[player].connectedTiles` をそのまま `connectedTiles[player]` に保持**する！
       - `pendingRuinsChoices`: `options?.history?.pendingRuinsQueue` があり、先頭が `obs.pendingRuinsChoice` と整合していればそれを使う；無ければ `obs.pendingRuinsChoice !== null ? [obs.pendingRuinsChoice] : []` とする。
     - **`scoutFirstStepUnitId` の厳密復元（A00 Major 対応）**:
       - `options?.history?.scoutFirstStepUnitId !== undefined` ならそれを最優先で使用（ただし `first_step_once` かつ `computeVisibleTiles` が一致することを検証）。
       - 未指定時は `obs.visibleTiles` に一致する候補を探索して決定する。
     - **`tileFirstOwner`（`economicExcludeCapturedTiles` 時）**:
       - `connectedTiles[player]` のうち `obs.economicConnectedCounts[player]` 個が `player`、残りが `otherPlayer(player)` になるよう、初期首都・初期領有を優先しつつ整合構築する（飛び地も含め整合）。
     - **敵の霧 `fog[other]` 初期化（A00 Major 対応）**:
       - 敵に全盤面を与えない！敵の `fog[other]` は公開情報（両首都＋敵視点の `computeVisibleTiles`）だけで初期化する。
     - **`roundEndLockedEconA`**:
       - 観測値が `true`/`false` ならその通り設定。B視点 `null` のとき、A手番末達成仮説に応じて整合的にサンプリング。
     - **PRNG 隔離**: `virtualState.rngState` は探索用 Mulberry32 で新しく 1 回以上進めた値に設定（真の `state.rngState` は一切未知）。

4. `assertObservationConsistency(context: AiDecisionContext | SanitizedAiDecisionContext, virtualState: EngineState, expectedConfig?: RuleConfig): void`
   - `const sanitized = sanitizeAiDecisionContext(context)`
   - `const projected = projectObservation(virtualState, sanitized.player)`
   - 以下を **すべて厳密検証**（不一致時はどの項目がどう違ったか具体的に `Error` を投げる）：
     - `PlayerObservation` 全般：`viewer`, `turn`, `activePlayer`, `phase`, `status`, `winner`, `victoryReason`, `vpBreakdown`, `fogEnabled`, `remainingSlots`, `maxSlotsThisTurn`
     - `visibleTiles`, `unitSightTiles`, `exploredTiles`
     - 全タイルの `visibility`, `terrain`, `feature`, `capitalOf`, `snapshot`
     - `units`（キー集合、`id`, `owner`, `pos`, `hp`, `newlyRecruited`）
     - `economy[A]`, `economy[B]`, `economicConnectedCounts[A]`, `economicConnectedCounts[B]`（`shown === false` の表現一致含む）
     - `techs`, `techFirstUnlockedTurn`, `defeatedEnemyCount`, `pendingRuinsChoice`, `roundEndLockedEconA`（`null` の場合も `projected.roundEndLockedEconA === null` を確認）
     - 構造整合性：
       - `ownUnits` の各詳細（`pos, hp, mp, actedThisTurn, hasMovedThisTurn, visitedThisTurn, stationedAtTurnStart, newlyRecruited`）が `virtualState.units` と一致
       - トポロジー一致（`tileIds`, 辺, `capitals`）
       - 既知マスの `config.resourceVariants` 一致
       - `virtualState.board.graph.getTerrain(t) === virtualState.tiles[t].terrain` と `feature` 一致
       - `fog[player].exploredTiles` と `Object.keys(fog[player].snapshots)` の一致、スナップショット値一致
       - `units` に同マス重複なし、`nextUnitSeq` が既存最大部隊番号より大きい
       - `pendingRuinsChoices` が `phase === "RuinsRewardChoice"` と整合（空なら PlayerTurn、非空なら RuinsRewardChoice）

---

### 3.3 `src/sim/ismcts.ts`（SO-ISMCTS ＋ 観測基盤木・ロールアウト）

#### 必須エクスポート型
```ts
export interface IsmctsOptions {
  readonly iterations?: number
  readonly maxIterations?: number
  readonly timeBudgetMs?: number
  readonly nowMs?: () => number
  readonly explorationC?: number
  readonly maxRolloutSteps?: number
  readonly rolloutEpsilon?: number
  readonly profile?: AiProfile
  readonly rngSeed: number
  readonly history?: ObservationHistory
  readonly mapPrior?: MapPriorMode
  readonly verifyDeterminization?: boolean
}

export interface IsmctsResult {
  readonly command: AiCommand
  readonly score: number
  readonly reason: string
  readonly profile: AiProfile
  readonly visits: number
  readonly rootVisits: number
  readonly valueForPlayer: number
  readonly valueForA: number
  readonly exploredNodes: number
  readonly simulations: number
  readonly determinizations: number
  readonly infoRegime: "imperfect_info_fog_on" | "observation_only_fog_off"
}
```
注: 必須のバリデーションとして、`iterations` / `maxIterations` が指定された際に 1 未満または非有限整数なら `RangeError` を投げること。`timeBudgetMs` 指定時に `nowMs` が未指定なら（無限ループや壁時計依存を防ぐため）`maxIterations ?? iterations ?? DEFAULT_MCTS_ITERATIONS` だけで安全に停止するか、明確なデフォルトで有限停止を保証すること。

#### 必須エクスポート関数
1. `enumerateObservationLegalCommands(context: AiDecisionContext | SanitizedAiDecisionContext, history?: ObservationHistory): readonly AiCommand[]`
   - 必ず先頭で `sanitizeAiDecisionContext(context)` を通す。`EngineState` 禁止。
   - **プロファイル非依存**で、観測上試行可能な全候補を確定昇順で列挙する（`src/core/validation.ts` の全境界条件と一致）：
     - `RuinsRewardChoice`: `pendingRuinsChoice?.candidates` が 1 件以上あれば各 `choiceIndex`（0件なら `[]` または例外/安全ハンドリング；`validation.ts` では空候補時の `ChooseRuinsReward` は `InvalidRuinsChoice` となるため、`pendingRuinsChoice === null` や空のときは空とし、呼び出し側で安全扱う）。
     - `PlayerTurn`（`obs.status === "Playing" && obs.activePlayer === sanitized.player`）:
       - `UnlockTech`
       - 生存自軍部隊（`sorted` 順、**`!unit.newlyRecruited` かつ `(!unit.actedThisTurn ? remainingSlots >= 1 : true)`** かつ `unit.mp >= 1` が `StepMove`/`MeleeAttack` の条件！すなわち **既に行動した部隊は残り行動枠 0 でも移動力 `mp >= 1` が残っていれば `StepMove` / `MeleeAttack` できる！** 逆に `BuildFacility` と `RangedAttack` は `!unit.actedThisTurn && !unit.hasMovedThisTurn && unit.mp >= config.moveLimit && remainingSlots >= 1` のときのみ！）：
         - `StepMove`: 隣接マス `n` で未訪問・味方/既視敵非占有・かつ「既知タイルなら進入可、`Unexplored` なら `blockedUnexploredTiles` と `permanentlyBlockedTiles`（ただし航海解禁済みのとき未探索 Sea ブロック扱いに注意：航海解禁時は永続ブロックから除外された前提）に含まれない」。
         - `MeleeAttack`: 隣接マスに観測敵（`obs.units` 上の敵）がおり、既知なら進入可または `Unexplored`（未ブロック）。
         - `RangedAttack`: 未行動・未移動・移動力満タン・枠あり・`rangedRequiresCombatTech` 充足、距離 2 に観測敵あり。
         - `BuildFacility`: 未行動・未移動・移動力満タン・枠あり・滞在マスが自領 `Land`・未建設・戦闘技術充足・コスト充足（**接続資源による割引 `getEffectiveFacilityCost` 相当を観測済み `connectedTiles[player]`＋`Visible` タイル＋`sanitized.config.resourceVariants` から計算すること！** 自領・接続タイルは常に `Visible` なので 100% 観測だけで計算できる！）。
       - `Recruit`: 残り枠 1 以上、資金 >= 実効徴兵コスト（接続資源割引込み！）、候補マスは首都または首都隣接の接続自領陸マスで非占有。候補があれば各 `targetTile`、0 件なら `{ kind: "Recruit" }`（`targetTile` 省略）1 件。
       - `AdditionalResearch`: 技術有効、残り枠 1 以上、資金充足。
       - `EndPlayerTurn`: 常に追加。

2. `decideImperfectMctsCommand(context: AiDecisionContext | SanitizedAiDecisionContext, options: IsmctsOptions): IsmctsResult`
   - 必ず先頭で `sanitizeAiDecisionContext` を実行。
   - **SO-ISMCTS アルゴリズム（Cowling et al. 2012 + A00 修正版）**:
     - `rootCandidates = enumerateObservationLegalCommands(sanitized, options.history)`。
     - `rootCandidates.length <= 1` なら探索不要で即返却（`visits: 0, simulations: 0, determinizations: 0`）。
     - **木ノード設計**:
       - 単一の情報集合木。各ノードは「現在手番プレイヤーが認識する情報集合の局面（少なくとも `player`, `turn`, `phase`, 観測分岐が必要な場合は遺跡候補識別子や未探索衝突フラグ等）」で分岐し、エッジを `cmdKey = commandKey(cmd)`（加えて `ChooseRuinsReward` 等、提示候補の内容が変わりうる場合は候補 ID `option.id` 等をキーに混ぜて別世界での別候補 0 番を混同しない！）で識別する。
     - **未探索試行失敗の正しい扱い（Blocker 2 対応）**:
       - 根または木内部で手番主体が選んだ手 `chosenCmd` について、`simState` へ `applyAiCommand(simState, chosenCmd)` を適用する。
       - もし `chosenCmd` が未探索タイル `t` への `StepMove` または `MeleeAttack` であり、`result.reason === "ImpassableTerrain"`（かつ仮想世界で `t` が未探索だった）なら：**仮想 `simState`（状態・残枠・`rngState`）は変えずにそのままにし、その仮想プレイアウト内でのローカルブロック集合 `simBlocked[activePlayer]` に `t` を追加する**！木上ではその「ブロック結果の観測トークン／子ノード」または選択失敗後の同手番継続として進み（同一手番内の再試行上限あり）、次の手を同じ手番内で選んで展開・ロールアウトを続ける！これにより、**未探索の山に突っ込むリスクとリカバリ後の価値がそのままその枝の平均報酬に反映される**！
     - **観測ベース行動・非透視ロールアウト（A00 Major 対応）**:
       - 木内部（自軍・相手ともに）で展開する手や優先順位付け、およびロールアウト中の手番選択は、仮想 `simState` の全情報を透視せず、**`simState` から手番側へ観測射影 (`projectObservation` + `sanitizeAiDecisionContext` 相当) した観測ベース候補・優先順位（または観測制限付き `commandPriority`）** を使う！これにより、ロールアウト中の自軍/相手が未探索の資源や霧外の敵位置を先読みして突撃する透視を防ぐ。
     - **`availabilityCount` の厳密更新**:
       - あるノードを訪問した決定論化 $d$ において、そのノードで現在選択可能な手集合 $A(node, simState)$（観測合法手集合）を求める。
       - 既存の子ノードのうち $A(node, simState)$ に該当する枝 **すべて** について `child.availabilityCount += 1` する。
       - まだ展開されていない手が $A$ にあれば 1 つ選んで `availabilityCount = 1` で新規子ノードを生成し Selection を終える。
       - 全手が展開済みなら、$A$ に該当する既存子の中から
         $$\text{meanFor}(child, activePlayer) + c \sqrt{\frac{\ln(\max(1, child.availabilityCount))}{\max(1, child.visits)}}$$
         が最大の子を選ぶ（タイブレークは `commandKey` 昇順）。
     - **逆伝播と最終選択**:
       - 葉での評価値 `rewardForA = evaluateStateForA(simState, player === "A" ? profile : "balanced", player === "B" ? profile : "balanced")` を計算（Rollout 上限 `maxRolloutSteps`、既定 48）。
       - パス上の全ノードへ `visits++`, `totalValueForA += rewardForA`（符号反転なし）。
       - 最終選択は根の子から `visits` 最大 → 手番プレイヤー平均値最大 → `commandKey` 昇順。`score`, `reason`, `profile` を埋めて返す。
       - `infoRegime`: `sanitized.observation.fogEnabled ? "imperfect_info_fog_on" : "observation_only_fog_off"`。

---

## 4. 自己確認・完了条件

1. `npm run typecheck` exit 0。
2. 3 ファイルすべてで `getBoardPreset` / `experimental-boards` / `Math.random` / `Date.now` / `node:` 等を使用していない。
3. 限定情報 API（`sanitizeAiDecisionContext`, `sampleDeterminizedState`, `enumerateObservationLegalCommands`, `decideImperfectMctsCommand`）が `EngineState` を引数に取らない。
4. 完了後、設計概要・API 一覧・A00 指摘への対応点・残存リスクを報告すること。
