# タスク指示書 M3-T02a: TS 純粋コア型・設定・7×7ヘクス・補給接続（`supply.ts`）

- 対象リポジトリ: `/Users/aoitan/workspace/100apps/10-turn-4x`
- ブランチ: `main`
- 担当モデル: **Claude Code（Sonnet 5.5）**
- 参照設計・契約:
  - `docs/m3-supply-economy-plan.md`
  - `docs/decisions/decision-log.md` §7（`M3-01`〜`M3-06`）
  - `formal/f2_road_supply.qnt`, `formal/f3_economy_turn.qnt`
  - `src/core/{types,ruleset,events,map-graph,validation}.ts`

---

## 開発規約（厳守）

1. **TDD 順守**: 失敗テスト先行（Red）→ 最小実装（Green）→ リファクタ。
2. **日本語コミット規約**: 日本語メッセージ、**バッククォート（`）禁止**、追加・更新したテスト列挙。
3. **純粋境界厳守**: `src/core/` は DOM / Web API / `window` / `document` / `Math.random` / `Date.now` / Node IO に一切依存しないこと。
4. **M3 スコープ厳守**: 施設建設・徴兵・研究・地形バフ戦闘効果・クリティカル・長距離・霧・AI を入れない。

---

## 作業内容（ファイル別の責務）

※ 注意: 本タスク `M3-T02a` では **既存 `src/core/engine.ts` / `resolver.ts` / `victory.ts` / `validation.ts` の挙動やシグネチャは壊さない** こと（それらは続く `M3-T02b` で統合する）。新フィールドは型・設定・イベント・`map-graph`・`supply` に整備し、`EngineState` との結合前まで全既存テスト＋新規テストがすべて緑になる状態を保つこと（`createInitialState` 等で新フィールド初期値が必要なら最小の仮既定値で後方互換を保つか、`M3-T02a` の型と関数を独立で完成・テストし、`EngineState` への組込みを `M3-T02b` へ渡す方針でもよい。既存の `npm run typecheck && npm test` を必ず緑で終えること）。

### 1. `src/core/types.ts`
- `BOARD_IDS` に `"grid7x7_hex"` を追加（`["grid2x4_hex", "grid3x3_hex", "grid4x5_hex", "grid7x7_hex"]`）。
- `TileState` に `readonly harvestedThisTurn: boolean` を追加（`createInitialState` 等既存の生成箇所も整合させること）。
- `Winner` と `VictoryReason` の M3 整理:
  - `VictoryReason`: `"None" | "CapitalFall" | "EconomicVictory" | "VpVictory" | "Draw"`（暫定の `"TimeUp"` を M3 で正式決着へ移行する準備。既存テストがこの段階で `engine.ts` の `"TimeUp"` を使っている場合は `M3-T02b` 切り替えまで後方互換を壊さないよう注意すること。あるいは `M3-T02a` では `VictoryReason` / `Winner` に新値 `"EconomicVictory" | "VpVictory"` を追加しつつ既存の `"TimeUp"` 整理は `M3-T02b` で行うと既存テストがそのまま通る！）。
- VP 内訳・経済型を追加:
  ```ts
  export interface VpBreakdown {
    readonly connectedTiles: number
    readonly enclaveTiles: number
    readonly treasury: number
    readonly defeatedEnemies: number
    readonly total: number
  }
  ```

### 2. `src/core/ruleset.ts`
- `RuleConfig` に M3 パラメータ（2倍整数スケール）を追加し、`DEFAULT_RULE_CONFIG` と `createRuleConfig` の範囲検査を実装:
  - `initialTreasury`: 既定 `0`（0以上の整数）
  - `connectedIncome`: 既定 `2`（0以上の整数）
  - `enclaveIncome`: 既定 `1`（0以上の整数）
  - `firstArrivalIncome`: 既定 `1`（0以上の整数）
  - `healAmount`: 既定 `1`（0以上の整数）
  - `economicVictoryTiles`: 既定 `8`（1以上の整数）
  - `economicVictoryTreasury`: 既定 `36`（1以上の整数）
  - `vpPerConnectedTile`: 既定 `4`（0以上の整数）
  - `vpPerEnclaveTile`: 既定 `2`（0以上の整数）
  - `vpPerTreasury`: 既定 `1`（0以上の整数）
  - `vpPerDefeat`: 既定 `4`（0以上の整数）

### 3. `src/core/events.ts`
- 新イベント型を `GameEvent` および `GAME_EVENT_KINDS` に追加（`M3-05` 準拠）:
  1. `FirstArrivalIncomeGrantedEvent`: `kind: "FirstArrivalIncomeGranted"`, `player: PlayerId`, `tileId: TileId`, `unitId: UnitId`, `amount: number`, `newTreasury: number`
  2. `StableProductionCollectedEvent`: `kind: "StableProductionCollected"`, `player: PlayerId`, `connectedCount: number`, `enclaveCount: number`, `connectedTileIds: readonly TileId[]`, `enclaveTileIds: readonly TileId[]`, `totalAmount: number`, `newTreasury: number`
  3. `UnitAutoHealedEvent`: `kind: "UnitAutoHealed"`, `unitId: UnitId`, `owner: PlayerId`, `tileId: TileId`, `amount: number`, `newHp: number`
- `GameEndedEvent` にオプショナルまたは拡張フィールド（`connectedCounts?: Readonly<Record<PlayerId, number>>`, `treasury?: Readonly<Record<PlayerId, number>>`, `vpBreakdown?: Readonly<Record<PlayerId, VpBreakdown>>`）を用意する（`M3-T02b` で必須化する場合の互換性も考慮）。

### 4. `src/core/map-graph.ts`（`grid7x7_hex` 追加：`M3-06` 厳守）
- **重要な数学的制約（`M3-06`）**: odd-r 7 行（奇数行）では 180 度点対称はグラフ自己同型にならない。**上下鏡映 `(r, c) -> (6 - r, c)`**（タイル ID `r * 7 + c -> (6 - r) * 7 + c`）が厳密なグラフ自己同型になる！
- 内海＋半島型レイアウト（49 マス: `rows = 7, cols = 7, offset = "odd-r"`）を上下鏡映対称で設計すること:
  - 例（要調整・検証済み条件を満たす配置にすること）:
    - `capitals`: `{ A: tile(0, 3) = 3, B: tile(6, 3) = 45 }`
    - `initialOwners`: A は首都 `(0, 3)=3` と隣接陸 `(0, 2)=2`, `(1, 2)=9`（または `(0, 4)=4` 等、A0=首都, A1=隣接陸に揃えた 2〜3 マス）、B は厳密な上下鏡映先（例: `45, 44, 37` 等）
    - `initialUnits`: A0 = A首都, A1 = A初期隣接陸, B0 = B首都, B1 = B初期隣接陸（鏡映対応！）
    - **内海（`Sea`）**: 中央行（row 3）や内海帯を上下鏡映対称に配置（例: 中央付近に連続内海と陸の回廊/半島を設け、陸の迂回路と海解禁時の航路ショートカットの両方が機能するようにする）。
    - **山（`Mountain`）**: 少数（例: 4 マス、上下鏡映ペア 2 組）を要所チョークポイントに配置。
    - **必須確認**:
      1. `isMirrorSymmetric(getBoardPreset("grid7x7_hex"))` が `true` になること！
      2. A・B とも初期状態で自領が連結しており、互いの首都へ陸のみで複数ルート（または迂回ルート）で到達可能であること（孤立・到達不能でないこと）。
      3. `grid2x4_hex`・`grid3x3_hex`・`grid4x5_hex` の既存挙動を一切変えないこと。

### 5. `src/core/supply.ts`（新規モジュール）
`M3-04`（`C-01` / `I-03`）・`formal/f2_road_supply.qnt` と完全一致する純粋補給接続計算を実装する:
- `isSupplyPassable(tile: TileState, hasEnemyUnit: boolean, player: PlayerId): boolean`:
  - `!hasEnemyUnit && (tile.owner === player || (tile.owner === null && tile.hasRoad))`
- `computeSupplyReach(graph: MapGraph, tiles: Readonly<Record<TileId, TileState>>, enemyPositions: ReadonlySet<TileId>, capital: TileId, player: PlayerId): readonly TileId[]`:
  - `capital` が通過可能でなければ `[]`。そうでなければ `graph.neighbors` を使った BFS で到達可能な全マス（中立道路・航路含む）を昇順 `TileId[]` で返す。
- `computeConnectedTiles(graph: MapGraph, tiles: Readonly<Record<TileId, TileState>>, units: Readonly<Record<UnitId, Pick<TurnUnit, "owner" | "pos" | "hp">>>, capital: TileId, player: PlayerId): readonly TileId[]`:
  - 生存している（`hp > 0` かつ `pos !== offBoardTileId` 等）敵部隊位置集合を作り、`computeSupplyReach` の結果から `tiles[id].owner === player` のマスだけを昇順・凍結配列で返す（M2 `tiles` だけでは首都から中立道路を跨ぐ飛び地判定等も正しく計算）。
- `recomputeAllSupply(graph, tiles, units, capitals)`: `{ A: readonly TileId[], B: readonly TileId[] }` を凍結して返す。
- `countConnectedAndEnclave(tiles, connectedTiles, player)`: `{ connected: number, enclave: number, connectedIds: readonly TileId[], enclaveIds: readonly TileId[] }` を返す（陸自領のうち `connectedTiles` に含まれる数と含まれない＝飛び地数を返す）。

### 6. 単体テスト作成・全体確認
- `tests/unit/core-m3a-map-supply.test.ts`（新規 TDD）を作成し、以下を網羅する：
  - `RuleConfig` 新パラメータの既定値・上書き・境界エラー（負数・0経済勝利閾値など）
  - `grid7x7_hex` のマス数 49、地形数（内海・山・陸）、`isMirrorSymmetric` が厳密 `true`、A↔B 全タイル/辺/地形/首都/初期領有/初期部隊の上下鏡映一致、首都間到達可能性
  - `supply.ts` の網羅テスト：首都のみ、自領連続、中立道路経由接続、海航路経由接続（海タイル自体は `connectedTiles` に含めない）、敵領遮断、中立道路上の敵部隊遮断・退去再接続、奪還再接続、首都上または自領上の敵遮断、独立閉包検証（到達漏れゼロ・到達不能カット成立）
- 既存テスト（`tests/unit/core-purity.test.ts` や `core-t02*`, `web-*` 等）がすべて通るよう整合を確認。
- `npm run typecheck && npm run quint:check && npm test` をすべて exit 0 で確認すること。
- 変更を日本語コミット（バッククォート禁止、追加テスト列挙）で `main` にコミットすること。
