# タスク定義書: M5a-T02a — TS コア `observation.ts`・`fogEnabled` 設定・Engine 統合（TDD 厳守）

- **親ベースライン**: `356b54e` + `11f1b9c`（`ADR-M5a-01`）
- **担当**: Claude Code（Opus 5.5 / `--model opus`）
- **主参照資料**:
  - `docs/m5a-hybrid-fog-plan.md`
  - `docs/decisions/decision-log.md`（§10 `M5a-01`〜`M5a-06`, `ADR-M5a-01`）
  - `formal/f6_hybrid_fog.qnt`（正準参照。**変更禁止**）
  - `docs/handoffs/tasks/M5a-T01-report.md`

---

## 0. 絶対に守る制約
1. **TDD 厳守（Red → Green → Refactor）**: 実装ファイル（`src/core/*`）を編集する前に `tests/unit/core-m5a-fog.test.ts` を書いてテスト実行し、失敗（Red）を確認してから本体実装へ進むこと。
2. **形式モデルの不変性**: `formal/` 配下全 18 本の `.qnt` は一切変更しない。
3. **純粋性**: `src/core/observation.ts` および `src/core/*` に DOM・IO・時刻・`Math.random`・`src/web` 依存を入れない。
4. **後方互換**:
   - `M3_RULE_CONFIG`・`M4A_RULE_CONFIG` は変更せず `fogEnabled: false` を含める。
   - `M4B_RULE_CONFIG`（`fogEnabled: false`、その他 M4b 規定値）を新設し、`DEFAULT_RULE_CONFIG` は `fogEnabled: true` とする。
   - 既存 `F0` / `F4` / `F5` MBT のモデル設定（`f5RuleConfig` 等）および既存 `M4b` ユニット/コントローラテストの必要箇所を `M4B_RULE_CONFIG`（または `fogEnabled: false`）へ固定し、全既存テスト・全 MBT が無傷で通ること。
5. **非バッククォート原則・日本語コミット**: コミットメッセージは日本語、バッククォート禁止、追加・更新したテスト名一覧を記載する。

---

## 1. 実装要件

### 1-1. `src/core/ruleset.ts` & `src/core/validation.ts`
1. `RuleConfig` に `readonly fogEnabled: boolean` を追加し、`createRuleConfig` の `BOOLEAN_KEYS` に `"fogEnabled"` を追加（真偽値以外で `RangeError`）。
2. `M4B_RULE_CONFIG`（旧 `DEFAULT_RULE_CONFIG` の値 ＋ `fogEnabled: false`）を新設しエクスポート。`M3_RULE_CONFIG`・`M4A_RULE_CONFIG` にも `fogEnabled: false` を設定。`DEFAULT_RULE_CONFIG` は `M4B_RULE_CONFIG` に `fogEnabled: true` を重ねた値とする。
3. `EngineState`（`src/core/validation.ts`）に `readonly fog: FogState` を追加し、`resolver.ts` の `freezeState` で `fog`（探索配列・スナップショットの配列 `facilities` 等すべて）を深く凍結する。
4. **状態射影の厳格受け入れ（既存 MBT の隠れ不整合防止）**:
   - `tests/mbt/state-projection.ts`・`f4-state-projection.ts`・`f5-state-projection.ts` および `state-projection.test.ts` の `engineKeysTest` で `fog` をエンジン新設キーとして受け入れるが、F0/F4/F5 では `state.config.fogEnabled === true` なら即座に投影エラーを投げる（黙って無視しない）。
   - `tests/mbt/f5-model.ts` と `tests/mbt/f5-model.test.ts`（`f5DefaultConfigSourceTest` 等）を `M4B_RULE_CONFIG` 基準に固定（M4b 基準線維持）し、`M4B_RULE_CONFIG` vs `F5_M4B_DEFAULT_CONFIG` が 1:1 対応することを保つ。

### 1-2. `src/core/observation.ts`（`formal/f6_hybrid_fog.qnt` `f6_types` と 1:1 対応）
以下を公開する純粋モジュールを新設し、`src/core/engine.ts` からも必要な型・関数を再エクスポートする:
1. **型定義**:
   - `export const TILE_VISIBILITIES = ["Unexplored", "Explored", "Visible"] as const`
   - `export type TileVisibility = (typeof TILE_VISIBILITIES)[number]`
   - `export interface TileSnapshot { readonly owner: PlayerId | null; readonly traffic: number; readonly hasRoad: boolean; readonly harvestedThisTurn: boolean; readonly ruinsExplored: boolean; readonly facilities: readonly FacilityType[] }`
   - `export interface FogPlayerMemory { readonly exploredTiles: readonly TileId[]; readonly snapshots: Readonly<Record<TileId, TileSnapshot>> }`
   - `export type FogState = Readonly<Record<PlayerId, FogPlayerMemory>>`
   - `export type ObservationViewer = PlayerId | "God"`
   - `export interface ObservedTile { readonly id: TileId; readonly visibility: TileVisibility; readonly terrain: Terrain | null; readonly feature: LandFeature | null; readonly capitalOf: PlayerId | null; readonly snapshot: TileSnapshot | null }`
     - **重要**: `visibility === "Unexplored"` のとき、`terrain: null`, `feature: null`, `capitalOf: null`, `snapshot: null`（一切のタイル情報を漏らさない！両首都は開始時から `Explored` 以上なので `Unexplored` にはならない）。
     - `visibility === "Explored"` のとき、`terrain`, `feature`, `capitalOf` と `snapshots[viewer][id]` を返す（真状態 `state.tiles[id]` は参照しない！）。
     - `visibility === "Visible"` のとき、最新状態の `TileSnapshot`（`state.tiles[id]` から抽出）と静的地形・特徴・首都情報を返す。
   - `export interface ObservedUnit { readonly id: UnitId; readonly owner: PlayerId; readonly pos: TileId; readonly hp: number; readonly newlyRecruited: boolean }`
   - `export interface ObservedEconomy { readonly shown: boolean; readonly treasury: number; readonly science: number; readonly connectedTiles: readonly TileId[]; readonly exploredRuinsCount: number }`（`shown: false` 時は `null` 型または別フィールド、推奨: `ObservedEconomyView = { shown: true; treasury; science; connectedTiles; exploredRuinsCount } | { shown: false; treasury: null; science: null; connectedTiles: readonly []; exploredRuinsCount: null }` で型安全に秘匿を表現！）
   - `export interface PlayerObservation`:
     - `viewer`, `turn`, `activePlayer`, `phase`, `status`, `winner`, `victoryReason`, `remainingSlots`, `maxSlotsThisTurn`
     - `fogEnabled`, `visibleTiles: readonly TileId[]`, `unitSightTiles: readonly TileId[]`, `exploredTiles: readonly TileId[]`
     - `tiles: Readonly<Record<TileId, ObservedTile>>`
     - `units: Readonly<Record<UnitId, ObservedUnit>>`（観測可能ユニットのみ。`unitSight` 外の敵部隊はキー自体を含めない）
     - `economy: Readonly<Record<PlayerId, ObservedEconomyView>>`
     - `vpBreakdown: Readonly<Record<PlayerId, VpBreakdown>> | null`（進行中かつ `fogEnabled` かつ `viewer !== "God"` なら `null`、全公開時は両勢力分。必要なら自軍だけの暫定参考は Web UI 用または `ownVp` 別途計算可、ただし `vpBreakdown` 自体は F6 と同じく進行中は非公開＝相手分を推測不能に）
     - `techs`, `techFirstUnlockedTurn`, `defeatedEnemyCount`
2. **純粋計算関数（`formal/f6_hybrid_fog.qnt` §`f6_types` と完全一致）**:
   - `snapshotOfTile(tile: TileState): TileSnapshot`
   - `computeVisibleTiles(board, tiles, units, status, config, player): readonly TileId[]`（昇順ソート済み、F6 `visibleTilesOf` と完全一致）
   - `computeUnitSightTiles(graph, visibleTiles): readonly TileId[]`（`neighborhoodOf(visible)`、昇順ソート済み）
   - `createInitialFogState(board, tiles, units, status, config): FogState`:
     - 各勢力について `vis = computeVisibleTiles(...)`、`explored = union(vis, [capitals.A, capitals.B])`、`snapshots` は `explored` 内の各タイルに `snapshotOfTile(tiles[id])` を設定。
   - `syncFogState(prevFog, board, tiles, units, status, config): FogState`:
     - 両勢力について `vis = computeVisibleTiles(...)`、`explored = union(prevFog[p].exploredTiles, vis)`、`vis` 内は `snapshotOfTile(tiles[t])` で上書き、`explored \ vis` は `prevFog[p].snapshots[t]` を維持。
     - `status === "Finished" || !config.fogEnabled` なら全タイルが `vis` になるため自動的に全タイル最新スナップショットへ更新される。
   - `projectObservation(state: EngineState, viewer: ObservationViewer): PlayerObservation`
   - **イベントフィルタ（`M5a-05`）**:
     - `isEventObservableBy(event: GameEvent, viewer: ObservationViewer, beforeState: EngineState, afterState: EngineState): boolean`
     - `projectEventsForPlayer(events: readonly GameEvent[], viewer: ObservationViewer, beforeState: EngineState, afterState: EngineState): readonly GameEvent[]`
     - 方針（情報漏洩ゼロ）:
       - `viewer === "God"`、または `!beforeState.config.fogEnabled && !afterState.config.fogEnabled`、または `afterState.status === "Finished"`（ただし決着前途中の他勢力詳細の過去ログ漏洩を避けるなら `GameEnded` と当該手番以外のルール設計：進行中に視界外で起きた敵イベントは `isEventObservableBy` で `false`、`GameEnded` は常に `true` にするのが自然で安全！）:
       - 観測側 `p` が常に観測できる公開イベント: `TechUnlocked`, `TechSpread`, `PlayerTurnEnded`, `TurnAdvanced`, `GameEnded`
       - 観測側自身の行為または自軍関与戦闘（`event.player === p` / `event.owner === p` / `attacker` か `defender` が `p` 側）: 常に `true`
       - 敵側のイベント（`player !== p` / `owner !== p`）:
         - `UnitStepped`: `from` または `to` が `(unitSight(before, p) ∪ unitSight(after, p))` かつ移動ユニット自身が観測側視認範囲に入る瞬間/元位置にある場合のみ `true`、完全視界外の移動は `false`
         - `RoadBuilt`: `tileId` が `visible(after, p)` に含まれる場合のみ `true`
         - `FacilityBuilt`: `tileId` が `visible(after, p)` に含まれる場合のみ `true`
         - `FacilityDestroyed`: `newOwner === p || visible(after, p).includes(tileId)` のみ `true`
         - `UnitRecruited`: `tileId` が `unitSight(after, p)` に含まれる場合のみ `true`（`RecruitMisfired` は相手経済が漏れるので視界外/相手側なら `false`）
         - `RuinsExplored` / `TilesCapturedAtTurnEnd`: `tileId` が `visible(after, p)` に含まれる場合のみ `true`
         - `FirstArrivalIncomeGranted` / `StableProductionCollected`: 相手側の経済収支は進行中秘匿（`M5a-05`）なので `false`（タイル状態変化自体は再視認で見える、資金総量は見せない！）
         - `UnitAutoHealed`: `tileId` が `unitSight(after, p)` かつ回復部隊が敵であっても視認可能なら `true`、範囲外なら `false`
         - `AdditionalResearchCompleted`: 相手経済（`newTreasury`, `newScience`）が含まれるため相手視点には `false`（あるいは `AdditionalResearch` 自体は進行中秘匿のため `false`）
         - **原則**: `event` のどのテキスト・フィールドからも `unitSight` 外の敵位置、`visible` 外のタイル変更、相手の秘匿経済数値（`newTreasury`, `newScience`, `treasuryBonus`, `scienceBonus`, `totalAmount`）を推論できないこと！

### 1-3. `src/core/resolver.ts` & `src/core/engine.ts` 統合
- `createInitialState`: `createInitialFogState(...)` で `fog` を生成し `freezeState` で凍結。
- `resolveStepMove`, `resolveMeleeAttack`, `resolveRangedAttack`, `resolveBuildFacility`, `resolveRecruitUnit`, `resolveUnlockTech`, `resolveAdditionalResearch`, `resolveEndPlayerTurn`:
  - どの解像結果（科学勝利での即決着・`EndPlayerTurn` での手番終了/決着含む）でも最終 `units`, `tiles`, `status`, `config` に対して `syncFogState(state.fog, ...)` を実行して新しい `fog` を返し、`freezeState` で凍結する（決着時は不変凍結・全タイル `Visible`）。
- `engine.ts`: `observation.ts` の公開型・関数（`projectObservation`, `projectEventsForPlayer`, `isEventObservableBy`, `computeVisibleTiles`, `computeUnitSightTiles`, `TileVisibility`, `PlayerObservation` 等）を再エクスポートする。

---

## 2. TDD テスト & 検証要件
1. TDD Red フェーズ: `tests/unit/core-m5a-fog.test.ts` を実装前に書いて失敗（Red）を確認すること（レポートに記載）。
   - テスト項目例:
     - `fogEnabled` / `M4B_RULE_CONFIG` / `DEFAULT_RULE_CONFIG` の値・検証（`RangeError`）
     - 初期状態の可視性（自領周囲1マス `Visible`、相手首都 `Explored`、中立遠方 `Unexplored`、相手部隊非視認）
     - 1歩移動直後（`hasMovedThisTurn = true`）は通過・現在地自身のみ `Visible`、周囲1マスがまだ `Unexplored` であること
     - 手番終了後（`hasMovedThisTurn = false`）に最終滞在マスの周囲1マスが開きスナップショット記録されること（1歩止め vs 2歩通過の差）
     - 再暗転スナップショット（視界外の敵の占領・建設・通行増が再接近まで `Explored` 観測に出ず、再接近した瞬間に最新へ同期されること）
     - 1歩外敵部隊視認（未探索タイル上の敵は部隊位置・HP のみ見え、タイル属性は `Unexplored` のまま秘匿、離脱で消える）
     - 歩行前長距離ターゲットが常に `unitSightTiles` 内に収まること
     - 相手経済秘匿（`Playing` 中）と決着時（`ScienceVictory` / `CapitalFall`）全公開
     - `projectEventsForPlayer` が視界外の敵移動・建設・経済・追加研究イベントを相手視点から隠すこと
     - `M4B_RULE_CONFIG`（`fogEnabled = false`）では全タイル `Visible`・全公開であること
2. 以下すべて終了コード `0`:
   - `npm run typecheck`
   - `npm test`
   - `npm run mbt:fresh`
   - `npm run mbt:f4:fresh`
   - `npm run mbt:f5:fresh`
   - `npm run build`
3. 全 18 本の `.qnt` が無変更、`tests/regressions/itf/` に `.gitkeep` のみ。
4. `docs/handoffs/tasks/M5a-T02a-report.md` を作成し、日本語（バッククォート禁止・追加/更新テスト名一覧記載）でコミットする。
