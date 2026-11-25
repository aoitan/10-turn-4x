# 実装タスク指示書 T02：TypeScript 純粋ゲームエンジン（M2縦切り）

- **マイルストーン**: M2
- **作業ディレクトリ**: /Users/aoitan/workspace/100apps/10-turn-4x
- **参照すべき正本・形式仕様**:
  - `docs/spec/game-design-v0.2.md`（読取専用）
  - `docs/initial-implementation-plan.md`（特に §2.0, §3.1, §3.2, §3.3）
  - `docs/decisions/decision-log.md` / `docs/decisions/open-questions.md`
  - `formal/core_types.qnt` / `formal/f1_slot_movement.qnt`
  - `docs/handoffs/tasks/T01-report.md`（特に §9 の T02・T03 向け申し送り）

## 1. 体制とフェーズ分割（厳守）

本タスクは 3 段階で実行する。各段階の担当モデルは以下とし、自分の担当フェーズのみを実施すること。

- **Phase T02a（担当: Claude Code / Sonnet 5.5）**:
  - `src/core/types.ts`, `src/core/ruleset.ts`, `src/core/map-graph.ts`, `src/core/events.ts`, `src/core/victory.ts` とそれぞれの TDD 単体テスト（`tests/unit/`）
- **Phase T02b（担当: Claude Code / Opus 5.5）**:
  - `src/core/validation.ts`, `src/core/resolver.ts`, `src/core/engine.ts` とコア規則の TDD 単体テスト（`tests/unit/`）
- **Phase T02c（担当: Claude Code / Sonnet 5.5）**:
  - 単体テスト拡充（配置/配列/プロット順の順列不変、正方形4近傍/ヘクス対比、決定論的リプレイ、5マス十字 `CROSS` での `#5` と中間交差非競合）および `docs/handoffs/tasks/T02-report.md` の作成

## 2. 厳守ルール（全フェーズ共通）

1. **UI・IO・非決定性の完全排除**:
   - `src/core/` 配下では DOM API（`window`, `document`, `HTMLElement` 等）、Node IO（`fs` 等）、時刻（`Date.now`）、`Math.random()`、`src/web/` からの import を一切禁止する。すべて純粋関数と不変（immutable）データ更新で実装する。
2. **M2 スコープ厳守（M3以降の混入禁止）**:
   - 含めるもの：同時プロット（2枠）、1T1コマンド原則、最大2マス移動（経路明示）、通過非領有、同着競合、正面すれ違い（同じ辺の逆向き通行を含む）、近接攻撃（先制・生存時反撃・撃破時進入、クリティカルなし）、空くマスへの進入/失敗、枠開始時途中マス敵遮断、往復禁止、失敗時の元マス復帰と通行回数不変、通行回数カウントと `hasRoad` フラグ記録、首都陥落（同時陥落引き分け）、10ターン時間切れ（D-12: 勝敗を出さず `status: 'Finished', winner: 'TimeUp'`、領土数を集計可能・以後の操作拒否）、D-11、D-13。
   - 含めないもの：先着収入、安定生産、補給接続・飛び地計算（BFS）、道路の経済・補給効果、施設建設、徴兵、追加研究、技術伝播、VP計算・VP勝敗、AI、霧、BGM/SE。
3. **TDD（失敗テスト先行）と Git コミット規約**:
   - テスト対象ごとに失敗テスト（Red）を先にコミットしてから実装（Green）へ進む。
   - コミットメッセージは日本語で書き、**バッククォートを含めないこと**。また追加したテストケースをコミットメッセージに列挙すること。

## 3. F1 形式モデルとの完全整合仕様（最重要）

T03 で F1 の ITF トレース（`plotUnchecked` / `PlotTurn` / `ResolveSlot` / `EndTurn` / `stayFinished`）と 1 ステップごとに完全一致照合するため、以下の契約を厳守すること。

### 3.1 `src/core/types.ts`（T02a）
- `PlayerId = 'A' | 'B'`
- `UnitId = 'A0' | 'A1' | 'B0' | 'B1'`（または拡張可能な型エイリアス `string` との互換を保ちつつ F1 と一致）
- `TileId = number`
- `Terrain = 'Land' | 'Sea' | 'Mountain'`
- `Phase = 'Plotting' | 'ResolvingSlot' | 'EndingTurn' | 'GameOver'`
- `GameStatus = 'Playing' | 'Finished'`
- `Winner = 'NoWinner' | 'WinnerA' | 'WinnerB' | 'Draw' | 'TimeUp'`
- `UnitState`: `{ readonly id: UnitId; readonly owner: PlayerId; readonly pos: TileId; readonly hp: number }`
  - 消滅（HP <= 0）時は `hp: 0` かつ `pos: -1`（`OFF_BOARD = -1`、F1 と一致）
- `TileState`: `{ readonly owner: PlayerId | null; readonly traffic: number; readonly hasRoad: boolean }`
- `SlotCommand`: `{ readonly type: 'NoCommand' } | { readonly type: 'Move'; readonly unitId: UnitId; readonly path: readonly TileId[] }`
- `TurnPlot`: `Record<PlayerId, readonly SlotCommand[]>`（または片側ずつの `PlayerTurnPlot = readonly SlotCommand[]`）
- `SkipReason`（F1 `core_types.qnt` と同じ 6 種・同じ意味）:
  - `'NotOwnUnit' | 'UnitDead' | 'AlreadyActed' | 'InvalidPath' | 'FriendAtDestination' | 'EnemyOnWaypoint'`
- `PlotRejectionReason`（予約検証での拒否理由 — T04 `messages.ts` が網羅テストするため網羅的Union型にする）:
  - `'GameFinished' | 'WrongPhase' | 'WrongSlotCount' | 'DuplicateUnitInTurn' | 'NotOwnUnit' | 'UnitDead' | 'InvalidPathLength' | 'NonAdjacentStep' | 'ImpassableTerrain' | 'RoundTripPath' | 'InvalidTileId'`
- `LayoutCoord`: `{ readonly x: number; readonly y: number; readonly kind: 'square4' | 'hex'; readonly col: number; readonly row: number }`（UI側のみが描画位置に使うメタデータ）
- `BoardId = 'linear7' | 'grid2x4_square4' | 'grid2x4_hex' | 'grid3x3_square4' | 'grid3x3_hex' | 'cross5'`

### 3.2 `src/core/ruleset.ts`（T02a）
- `RuleConfig` 型および既定値 `DEFAULT_RULE_CONFIG`（すべて試作パラメータとして外出しし、ロジック内にマジックナンバーを直書きしない）:
  - `initialHp: 4`（2倍整数スケール、表示2相当、#8）
  - `attackPower: 2`（2倍整数スケール、表示1相当、#8）
  - `slotsPerTurn: 2`（#11 ルール確認版設定）
  - `maxTurns: 10`（1時代10ターン、D-12）
  - `roadThreshold: 2`（累計2回通行で道路化）
  - `seaPassable: false`（#12 通常は海進入不可；`RuleConfig` のオプションで切替可）
  - `maxMoveSteps: 2`（通常行動最大2マス移動）
  - `offBoardTileId: -1`
- `DEFAULT_RULE_CONFIG` の凍結（`Object.freeze`）と `createRuleConfig(overrides?)` ヘルパー。

### 3.3 `src/core/map-graph.ts`（T02a）
- 座標非依存の `MapGraph` インターフェース／データ型：
  - `tileIds: readonly TileId[]`
  - `edges: readonly (readonly [TileId, TileId])[]`
  - `terrain: ReadonlyMap<TileId, Terrain>`（または `Record<TileId, Terrain>`）
  - `neighbors(id: TileId): readonly TileId[]`
  - `isAdjacent(a: TileId, b: TileId): boolean`
  - `getTerrain(id: TileId): Terrain`
  - `isPassable(id: TileId, config: RuleConfig): boolean`（`Land` は true、`Mountain` は false、`Sea` は `config.seaPassable`）
  - `layoutMeta: ReadonlyMap<TileId, LayoutCoord>`（UI専用メタデータ。エンジンロジックは参照しない）
- ビルダー関数：
  - `buildSquare4Grid(spec)`: 行×列と各地形配列から 4近傍 `MapGraph` を生成（`layoutMeta.kind === 'square4'`）
  - `buildHexGrid(spec)`: even-r または odd-r オフセット座標から 6近傍ヘクス `MapGraph` を生成（`layoutMeta.kind === 'hex'`）。UI描画用 `x, y` も計算
  - `buildCustomGraph(spec)`: `edges` 明示から任意の隣接グラフ（`linear7` や 5マス十字 `cross5`）を生成
- 固定盤面プリセット（`BoardPreset`: `boardId`, `label`, `graph`, `capitals`, `initialOwners`, `initialUnits`, `mirrorMap`）：
  1. `linear7`（7マスの一列、`formal/f1_slot_movement.qnt` `LINE7` と TileId `0..6` 完全一致）:
     - `0:Sea, 1:CapA(A), 2:LandA(A), 3:Land(None), 4:LandB(B), 5:CapB(B), 6:Sea`
     - 初期部隊: `A0@1, A1@2, B0@5, B1@4`
  2. `grid2x4_square4`（§3.3 2×4正方形4近傍、`formal/f1_slot_movement.qnt` `BOARD_2X4` と TileId `0..7` 完全一致）:
     - 上段 `0:Sea, 1:Land, 2:LandA(A), 3:CapA(A)` / 下段 `4:CapB(B), 5:LandB(B), 6:Land, 7:Sea`
     - 初期部隊: `A0@3, A1@2, B0@4, B1@5`
  3. `grid2x4_hex`（同じ 2×4 配置のヘクス 6近傍版。`0..7` の TileId・地形・首都・初期配置は `grid2x4_square4` と揃え、隣接辺のみヘクス6近傍）
  4. `grid3x3_square4`（§3.3 3×3正方形4近傍）:
     - `0:Mountain, 1:Sea, 2:CapA(A)` / `3:LandA(A), 4:Land, 5:Land` / `6:LandB(B), 7:Sea, 8:CapB(B)`?
     - **注意**: §3.3 の表のとおり「`山 海 A / 陸 陸 陸 / B 海 山`」を正確に配置し、初期部隊は「首都とその隣の自国領（例: `A0@2(CapA), A1@5(LandA)` および `B0@6(CapB), B1@3(LandB)`）」に置くこと！どのタイルに首都と自国領・初期部隊があるか明確に記述・テストすること。
  5. `grid3x3_hex`（同じ 3×3 配置のヘクス 6近傍版。なお、この配置でも A0@2 から隣 5 を通って移動できること）
  6. `cross5`（単体テスト・#5・中間交差確認用：`formal/f1_slot_movement.qnt` `CROSS` と TileId `0..4` 一致）

### 3.4 `src/core/events.ts`（T02a）
- すべてのドメインイベントは「誰と誰が・どこで・なぜ・どの順に」を保持し、後続 `T04` の `messages.ts` が事実に基づく短い日本語文言を組み立てられる情報をすべて持たせること（演出情報は入れない）：
  - `CommandSkippedEvent`: `{ kind: 'CommandSkipped', seq, turn, slot, player, unitId, reason: SkipReason, path }`
  - `ConflictResolvedEvent`: `{ kind: 'ConflictResolved', seq, turn, slot, conflictType: 'SameDestination' | 'HeadOn', unitIds: readonly UnitId[], targetTile: TileId, outcome: 'BothPushedBack' | 'SoleSurvivorEntered' | 'SoleSurvivorBlockedByD11' | 'MutualKill', winnerUnitId: UnitId | null, damageDealt: Record<UnitId, number>, blockedByUnitId: UnitId | null }`
  - `MeleeResolvedEvent`: `{ kind: 'MeleeResolved', seq, turn, slot, attackerId, defenderId, targetTile, attackerDamageDealt, defenderCounterDamage, attackerDied, defenderDied, attackerEntered, isSecondCombatD13 }`
  - `MoveResolvedEvent`: `{ kind: 'MoveResolved', seq, turn, slot, unitId, owner, from, path, to, kindTag: 'Uncontested' | 'DependentVacated' }`
  - `TrafficIncrementedEvent`: `{ kind: 'TrafficIncremented', seq, turn, slot, tileId, newTraffic, causedByUnitId }`
  - `RoadBuiltEvent`: `{ kind: 'RoadBuilt', seq, turn, slot, tileId, newTraffic }`
  - `TileClaimedEvent`: `{ kind: 'TileClaimed', seq, turn, slot, tileId, previousOwner: PlayerId | null, newOwner: PlayerId, captured: boolean }`
  - `UnitDefeatedEvent`: `{ kind: 'UnitDefeated', seq, turn, slot, unitId, owner, atTile, cause: 'Conflict' | 'MeleeFirstStrike' | 'MeleeCounter' }`
  - `CapitalCapturedEvent`: `{ kind: 'CapitalCaptured', seq, turn, slot, tileId, capitalOf: PlayerId, capturedBy: PlayerId }`
  - `SlotResolvedEvent`: `{ kind: 'SlotResolved', seq, turn, slot, summary: SlotStepSummary }`（`SlotStepSummary` には T01 `SlotOutcomeSummary` 相当の要約：各集合・カウントを含めること）
  - `TurnEndedEvent`: `{ kind: 'TurnEnded', seq, turn, nextTurn: number | null, timedOut: boolean }`
  - `GameFinishedEvent`: `{ kind: 'GameFinished', seq, turn, slot, winner: Winner, territoryCounts: Record<PlayerId, number> }`
- さらに `GameEvent` の網羅的 Union 型をエクスポートする。

### 3.5 `src/core/victory.ts`（T02a）
- `evaluateCapitalVictory(tiles, capitals)`:
  - `CapA` が `B` 所有かつ `CapB` が `A` 所有 → `'Draw'`
  - `CapB` が `A` 所有 → `'WinnerA'`
  - `CapA` が `B` 所有 → `'WinnerB'`
  - それ以外 → `'NoWinner'`
- `evaluateTimeUpVictory(turn, maxTurns, currentStatus)`:
  - `currentStatus === 'Playing' && turn >= maxTurns` → `{ status: 'Finished', winner: 'TimeUp' }`（D-12：VP計算はM3なので勝敗を出さず `TimeUp` と領土数をカウントするヘルパー `countTerritory(tiles)` も提供）
- `assertNotFinished(state)`: 決着済み後の操作拒否チェック（P-11）。

### 3.6 `src/core/validation.ts`（T02b）
- `validatePlotCommand(state, player, command)`: 構造・所有・生存・経路長(1..2)・隣接・通行可能地形（海・山不可）・往復禁止（`dst !== start`、#6）を検証し、`{ ok: true } | { ok: false; reason: PlotRejectionReason; detail?: string }` を返す。
- `validateTurnPlot(state, player, commands)`: `status === 'Finished'`（`'GameFinished'`）、`phase !== 'Plotting'`（`'WrongPhase'`）、枠数一致（`'WrongSlotCount'`）、1部隊1ターン1コマンド原則（`'DuplicateUnitInTurn'`、P-02）、各コマンドの妥当性を検証する。
- 注意：予約時（`validateTurnPlot`）ではF1 `isValidPlot` と同様に構造・所有・生存・地形・経路形を検査し、味方・敵の位置などの動的チェックは枠解決時 Phase 1（`collectSlotIntents`）で行うこと（D-02、T01 §9 #6 準拠）。

### 3.7 `src/core/resolver.ts`（T02b）
`formal/f1_slot_movement.qnt` の `f1_rules`（`collectSlotIntents`, `classifyMoveConflicts`, `applyMovementAndCombat`, `applyInfrastructure`, `checkSlotVictory`, `resolveSlot`）と **100% 同値** の純粋マイクロフェーズパイプラインを実装すること：
- **Phase 1 (`collectSlotIntents`)**:
  - `skipReasons` と完全に同じ判定順：`NotOwnUnit` -> `UnitDead` -> `AlreadyActed` -> `InvalidPath` -> `FriendAtDestination` -> `EnemyOnWaypoint`（#4: 枠開始時点の敵のみ）。
  - 失効した移動は Phase 2 に渡さない（`#4→#1`）。
  - `NotOwnUnit` 以外の予約されたコマンドの部隊は `actedThisTurn` に追加する（T01 §9 #5 準拠）。
- **Phase 2 (`classifyMoveConflicts`)**:
  - 勢力の処理順に依存しない対称分類。優先順：
    1. `SameDestinationConflict`（敵有効移動同士の `dst` 一致）
    2. `HeadOnConflict`（`startA === dstB && startB === dstA` または 同じ無向辺を逆向き通行 `#1`）
    3. `DependentMove`（`dst` に枠開始時点で相手の有効移動予定部隊がいる）
    4. `MeleeAttack`（`dst` に枠開始時点で動かない敵部隊がいる）
    5. `UncontestedMove`（`dst` が枠開始時点で空）
- **Phase 3 (`applyMovementAndCombat`)**:
  - 競合組：事前状態から同時ダメージ `config.attackPower`（防御ボーナスなし）。双方死亡→双方 `hp=0, pos=-1`（P-09）。双方生存→元マス維持（#7）。1体生存→`dst` が空なら進入、第3部隊が `dst` に残っていれば **D-11** で勝者は元マス維持・traffic不変。
  - `MeleeAttack` / `UncontestedMove` の `settle`：先制攻撃→防衛側死亡なら進入、生存なら反撃（攻撃側は進入せず元マス維持、死亡なら `pos=-1`、traffic不変 #7）。
  - `DependentMove` の `settle`：非Dependent解決後の盤面・**残HP** を参照し、空いていれば進入（#3）、残っていれば残HPに対して近接戦闘を解決（**D-13**）。
  - 全移動確定後に **自己アサート**（P-01: 生存部隊に同一 `pos` が重複しないこと）。
- **Phase 4 (`applyInfrastructure`)**:
  - 進入確定した移動のみ、途中通過マス（2マス移動時）＋到着マスに `traffic + 1`、`traffic >= config.roadThreshold` で `hasRoad = true`。失敗した移動は途中・到着とも加算しない（#7）。
  - 到着マスが `Land` なら `owner = mover.owner`（途中マスは領有しない P-03、空の敵首都を通過しても陥落しない #5、海は領有しない P-10）。
- **Phase 7 (`checkSlotVictory`)**: 首都陥落（同時陥落=`Draw`）。決着なら `status: 'Finished', phase: 'GameOver', slot: 0, plots` クリア。
- **`resolveEndOfTurn`**: 最終枠後、`status === 'Playing'` なら `turn >= config.maxTurns` で `Finished / TimeUp`（D-12）、それ以外は `turn + 1, phase: 'Plotting', actedThisTurn: empty`。

### 3.8 `src/core/engine.ts`（T02b）
公開ファサード関数群（UI および MBT テストが呼び出す）：
- `createInitialState(presetOrConfig, ruleConfig?)`: 初期 `GameState` を生成（`turn: 1, phase: 'Plotting', slot: 0, status: 'Playing', winner: 'NoWinner'`）
- `submitTurnPlots(state, plots)` / `submitPlotsUnchecked(state, plots)`: 予約を検証（またはMBT用に未検証パスも用意）して `phase: 'ResolvingSlot', slot: 1` へ進める
- `resolveNextSlot(state)`: 現在の枠（`slot: 1..slotsPerTurn`）を解決し、イベント列と更新後 `GameState` を返す
- `endTurn(state)`: `phase: 'EndingTurn'` を解決して次ターンまたは `TimeUp` 終了へ遷移
- `resolveFullTurn(state, plots)`: `submitTurnPlots` -> 全枠解決 -> 必要なら `endTurn` まで一括実行する利便関数
- `swapPlayersState(state, mirrorMap)`: P-08 対称性検証用ヘルパー

## 4. 受け入れ条件

1. `npm run typecheck`（`tsc --noEmit`）が終了コード 0
2. `npm test` が全PASS（既存の T00/T01 テスト＋T02 で追加する全単体テスト）
3. `src/core/` 配下に DOM・IO・`Math.random()`・`src/web/` 依存が一切ないこと
4. T02 の TDD 単体テストが以下すべてをカバーしていること：
   - `#1`（辺の逆向きすれ違い、位置交換、途中マス共有非競合）、`#4→#1` 優先順、`#3`（空くマス進入＆2×4進入失敗）、`#4`（枠開始時敵遮断＆味方通過）、`#5`（CROSS での敵首都通過非陥落）、`#6`（往復拒否）、`#7`（失敗時元マス復帰・通行回数不変）、`D-11`、`D-12`（10T時間切れ＋以後操作拒否）、`D-13`（残HPによる第2戦闘）、`P-01`〜`P-03`、`P-08`（`swapPlayers` 対称性・プロット順/配列順入れ替え不変）、`P-09`、`P-10`、`P-11`
   - `Square4GridBuilder` と `HexGridBuilder` 両方で `grid2x4` と `grid3x3` が動作すること
   - 同一入力列からの決定論的リプレイ一致
5. Phase T02c にて `docs/handoffs/tasks/T02-report.md` を作成すること（変更ファイル、追加テスト一覧、T03・T04への申し送り）。
