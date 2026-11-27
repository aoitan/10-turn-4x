# タスク指示書：V3-T02（v0.3 ヘクス逐次ターン制 TS 純粋エンジン）

- 親仕様：`docs/spec/game-design-v0.3-draft.md`、`docs/decisions/decision-log.md`（§6 `V3-01`〜`V3-10`）、`docs/decisions/open-questions.md`（§5 `V3-Q1`〜`V3-Q4`）、形式モデル `formal/f1_turn_types.qnt`・`formal/f1_turn_movement.qnt`
- 担当モデル分担（厳守）：
  - **T02a（Sonnet 5.5）**：`src/core/types.ts`、`src/core/ruleset.ts`、`src/core/map-graph.ts`、`src/core/events.ts`、`src/core/victory.ts`
  - **T02b（Opus 5.5）**：`src/core/validation.ts`、`src/core/resolver.ts`、`src/core/engine.ts`（TDD：失敗テスト先行で状態機械・行動解決を実装）
  - **T02c（Sonnet 5.5）**：`tests/unit/core-*.test.ts`（旧 v0.2 用コアテストの刷新・単体/property テスト拡充、`docs/handoffs/tasks/V3-T02-report.md` 作成）

---

## 既存ファイルとの扱い（重要）

- **変更対象**：`src/core/*.ts`、および `tests/unit/core-*.test.ts`（＋`tests/unit/helpers/core-fixtures.ts` 等のテストヘルパー）。不要になった v0.2 同時プロット専用ユニットテスト（例：`core-permutation.test.ts`、`core-resolver-intents.test.ts` 等、v0.3 には存在しないルール用ファイル）は削除または v0.3 用テストへ置換してよい。
- **変更しないファイル**：`formal/**`、`scripts/**`、`src/web/**`（`V3-T04` で更新）、`tests/mbt/**`（`V3-T03` で更新）、`tests/unit/p08-boundary.test.ts`（`V3-T03` で退役。ただし `V3-T02` 中に旧 `submitTurnPlots` 等を参照して型エラーが出ても `tests/mbt`・`src/web`・`p08-boundary` は `V3-T03`/`V3-T04` まで触らないこと）。

---

## T02a 詳細（担当：Claude Code Sonnet 5.5）

1. **`src/core/types.ts`**:
   - v0.3 逐次ターン・ヘクス専用の純粋型定義：
     - `PLAYER_IDS = ["A", "B"]`, `UNIT_IDS = ["A0", "A1", "B0", "B1"]`
     - `BoardId = "grid2x4_hex" | "grid3x3_hex" | "grid4x5_hex"`（正方形4近傍 `linear7`, `grid2x4_square4`, `grid3x3_square4`, `cross5` は v0.3 へクス一本化に伴い退役）
     - `Terrain = "Land" | "Sea" | "Mountain"`, `GameStatus = "Playing" | "Finished"`, `Phase = "PlayerTurn" | "GameOver"`, `Winner = "NoWinner" | "WinnerA" | "WinnerB" | "Draw" | "TimeUp"`, `VictoryReason = "None" | "CapitalFall" | "Draw" | "TimeUp"`
     - `TurnUnit`: `{ id, owner, pos, hp, mp, actedThisTurn, hasMovedThisTurn, visitedThisTurn: readonly TileId[], stationedAtTurnStart: TileId }`
     - `TileState`: `{ id, terrain, owner: PlayerId | null, traffic, hasRoad }`
     - `LayoutCoord`: `{ x: number, y: number, kind: "hex", col: number, row: number }`
     - `UnitCommand = { kind: "StepMove", unitId: UnitId, toTile: TileId } | { kind: "MeleeAttack", unitId: UnitId, targetTile: TileId }`
     - 拒否理由 `CommandRejectionReason`（決着済み・手番外・非自軍・消滅済み・行動枠不足・移動力不足・攻撃済み・非隣接・通行不可・味方占有・敵占有・空マス攻撃・同一手番再訪問 `#6`/`V3-Q3` 等）
2. **`src/core/ruleset.ts`**:
   - `RuleConfig`: `initialHp: 4`, `attackPower: 2`, `slotsPerTurn: 2`, `moveLimit: 2`, `maxTurns: 10`, `roadThreshold: 2`, `seaPassable: false`, `offBoardTileId: -1`（すべて `createRuleConfig` で検証＋`Object.freeze`）。ロジックに数値を直書きしない。
3. **`src/core/map-graph.ts`**:
   - **ヘクス専用**：`buildHexGrid`（`odd-r` / `even-r`）＋ `buildCustomGraph`（テスト用の小ヘクスまたは任意グラフを作る場合のみ、`kind: "hex"` を維持。`buildSquare4Grid` は削除）。
   - 固定プリセット3種：
     1) **`grid2x4_hex`**（`formal/f1_turn_types.qnt` の `BOARD_2X4_HEX` と 1対1 完全一致：2×4 odd-r、海 `[0, 7]`、首都 `A:3, B:4`、領有 `A:[2,3], B:[4,5]`、部隊 `A0:3, A1:2, B0:4, B1:5`、`mirrorMap: reflection(8)`）
     2) **`grid3x3_hex`**（3×3 odd-r、地形 `[M, S, L, L, L, L, L, S, M]`、首都 `A:2, B:6`、領有 `A:[2,5], B:[3,6]`、部隊 `A0:2, A1:5, B0:6, B1:3`、`mirrorMap: null`）
     3) **`grid4x5_hex`**（4×5 odd-r、20マス、`mirrorMap: reflection(20)` により `isMirrorSymmetric(board) === true` となる対称マップ。内海や少数の山を挟みつつ両軍が複数ルートで進軍・道路化できる配置を設計すること：例 Row 0 `[L,L,L,L,S]`, Row 1 `[L,M,L,L,L]`, Row 2 `[L,L,L,M,L]`, Row 3 `[S,L,L,L,L]` または海2マス・山2マスで首都 `A` と `B` が点対称に位置し全陸マスが連結）
   - `isMirrorSymmetric` が全対称盤面（`grid2x4_hex`, `grid4x5_hex`）で `true` になることを保証。
4. **`src/core/events.ts`**:
   - 逐次行動イベント（`UnitStepped`, `MeleeCombatResolved`, `RoadBuilt`, `UnitDefeated`, `TilesCapturedAtTurnEnd`, `PlayerTurnEnded`, `TurnAdvanced`, `GameEnded`）と型ガード/ヘルパーを定義。
5. **`src/core/victory.ts`**:
   - `evaluateVictoryAtTurnEnd(tiles, capitals, activePlayer, turn, config)`：首都陥落判定（両方陥落は `Draw` `V3-07`/`D-06`、片方のみなら勝者）および `activePlayer === "B"` 終了時 `turn >= config.maxTurns` なら `TimeUp`（`D-12`）。あわせて `countOwnedTiles` 等の純粋集計ヘルパーを提供。

---

## T02b 詳細（担当：Claude Code Opus 5.5）

1. **`src/core/validation.ts`**:
   - `validateStepMove(state, unitId, toTile)`、`validateMeleeAttack(state, unitId, targetTile)`、`validateEndPlayerTurn(state)`。
   - **重要**：
     - `mp >= 1`（`attack` で攻撃した場合は残り `mp = 0` にするため追加移動・攻撃不可）
     - 未行動部隊（`!unit.actedThisTurn`）は `state.remainingSlots >= 1` が必須。既に行動済み（`actedThisTurn === true`、例：1歩移動後に別部隊へ切り替えてから再選択した場合 `V3-Q1`）なら `remainingSlots == 0` でも残り `mp` を使って2歩目移動または攻撃が可能！
     - `visitedThisTurn.includes(toTile)` のときは往復・再訪問拒否（`V3-Q3` / `#6`）。
     - `getAvailableMoves(state, unitId)` / `getAvailableAttacks(state, unitId)` も純粋関数として提供（UI のハイライトとカーソル操作から使えるようにする）。
2. **`src/core/resolver.ts` & `src/core/engine.ts`**:
   - 状態型 `EngineState`（`boardId`, `config`, `turn`, `activePlayer`, `phase`, `remainingSlots`, `status`, `winner`, `victoryReason`, `units`, `tiles`, `nextSeq`）と凍結不変更新。
   - `createInitialState(boardId, config)`
   - `stepUnit(state, unitId, toTile)`:
     - 検証 NG ならエラーまたは `CommandResult`（`ok: true/false` — 設計統一：`stepUnit`/`attackUnit`/`endPlayerTurn` は拒否理由付き `{ ok: false, state, rejections, events }` または throws と結果型を明確に分ける。UI や MBT テストで扱いやすい `{ ok: true, state, events } | { ok: false, state, reason, events }` 形式＋不正状態の操作用 `assertPlaying` 方針を明確にすること）。
     - 成功時：`!unit.actedThisTurn` なら `remainingSlots -= 1`、`unit.pos = toTile`、`mp -= 1`、`actedThisTurn = true`、`hasMovedThisTurn = true`、`visitedThisTurn` 追記、`tile.traffic += 1`、`hasRoad` 更新。**`tile.owner` は変えない（`V3-05`）**。
   - `attackUnit(state, unitId, targetTile)`:
     - 先制 `ATK` → 防衛側生存なら反撃 `ATK`・現在位置残留（1歩後攻撃なら1歩目マス `V3-Q2`）・相手マス `traffic +0`・攻撃側生存なら `mp = 0`。防衛側撃破なら `targetTile` へ進入・`mp = 0`・`hasMovedThisTurn = true`・`visitedThisTurn` 追記・`targetTile.traffic += 1`・`hasRoad` 更新（**領有はまだ変えない**）。
   - `endPlayerTurn(state)`:
     - 手番勢力の全生存部隊の現在滞在マスを `owner = activePlayer` に確定（`V3-05`）。
     - 勝利判定：首都陥落／`Draw`（`V3-07`/`D-06`）なら `Finished / GameOver`。
     - 未決着で `activePlayer === "A"` なら `activePlayer = "B"`, `remainingSlots = config.slotsPerTurn`, `"A"` ターン一時状態リセット（`mp = 0, actedThisTurn = false, hasMovedThisTurn = false, visitedThisTurn = []`）、`"B"` 生存部隊のターン開始設定（`mp = config.moveLimit, actedThisTurn = false, hasMovedThisTurn = false, visitedThisTurn = [pos], stationedAtTurnStart = pos`）。
     - 未決着で `activePlayer === "B"` なら `turn >= config.maxTurns` で `Finished / TimeUp`（`D-12`）、そうでなければ `turn + 1` の `"A"` 手番を開始し `"A"` 生存部隊の `stationedAtTurnStart = pos` 等を初期化。
   - 形式モデル `formal/f1_turn_movement.qnt` との完全整合を保証すること。
   - `src/core/` 内に DOM・WebAPI・`Math.random`・`Date`・ファイル IO は絶対に入れないこと。

---

## T02c 詳細（担当：Claude Code Sonnet 5.5）

- `tests/unit/core-*.test.ts` を v0.3 ルール全面対応に再編・拡充（TDD Red → Green 確認）：
  - `map-graph`：ヘクス3盤面（`grid2x4_hex`, `grid3x3_hex`, `grid4x5_hex`）の連結性・海/山通行不可・`grid2x4_hex` と `grid4x5_hex` の `isMirrorSymmetric`、正方形ビルダー不在。
  - `ruleset`：`RuleConfig` 全パラメータ変更がエンジン挙動へ伝播すること（`initialHp`, `attackPower`, `slotsPerTurn`, `moveLimit`, `maxTurns`, `roadThreshold`, `seaPassable`）。
  - `validation` & `engine`：`V3-05` 通過非領有と手番終了時領有、`V3-Q1` 1歩目行動枠消費＆別部隊切替後の2歩目移動、`V3-Q2` 1歩後攻撃失敗時の中間マス残留＆1歩目交通+1/相手マス+0、`V3-Q3` 往復禁止 `#6`、`V3-07`/`D-06` 両首都陥落引き分け、`V3-08` `stationedAtTurnStart` の手番開始固定・次ターン更新、`V3-09` `hasMovedThisTurn` の移動/攻撃進入時 true、`#5` 空の敵首都通過非陥落、道路化閾値、`D-12` 10T時間切れ＋決着後ロック、fast-check によるランダム合法プレイの不変条件（P-01, P-02, P-03, P-06, P-07, P-10, P-11 等）と `layoutMeta` 非依存性（座標を変えてもロジック結果同一）。

---

## 検証要件

- `src/core/` と `tests/unit/core-*.test.ts`・`tests/unit/f1-turn-witness.test.ts`・`tests/unit/quint-output.test.ts` がすべてエラー 0・全テスト PASS すること（例：`npx tsc --noEmit -p <確認>` または `npx vitest run tests/unit/core-*.test.ts tests/unit/f1-turn-witness.test.ts tests/unit/quint-output.test.ts`、および `npm run quint:check`）。
- ※ `src/web/` や `tests/mbt/`・`tests/unit/p08-boundary.test.ts` は次タスク `V3-T03` / `V3-T04` で更新するため `V3-T02` 内では変更しない。
- 日本語コミットメッセージ（バッククォート禁止・追加テスト列挙）で `main` にコミットし、`docs/handoffs/tasks/V3-T02-report.md` を作成すること。
