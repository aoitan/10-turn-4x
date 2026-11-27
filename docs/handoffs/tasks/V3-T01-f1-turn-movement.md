# タスク指示書：V3-T01（v0.3 逐次ターン・ヘクス形式モデル `F1_turn_movement` と Witness）

- 親仕様：`docs/spec/game-design-v0.3-draft.md`、`docs/decisions/decision-log.md`（§6 `V3-01`〜`V3-10`）、`docs/decisions/open-questions.md`（§5 `V3-Q1`〜`V3-Q4`）、`docs/v0.3-rule-check-plan.md`
- 担当モデル：**Claude Code（Opus 5.5）**
- 作業手順：TDD（Quint run 負例テスト＋独立 Witness JS チェッカーの失敗テスト先行 → 実装 → 全形式検証・ユニットテスト）および日本語コミット規約（**バッククォート禁止**、追加テスト列挙）を厳守すること。
- 完了報告：`docs/handoffs/tasks/V3-T01-report.md` に結果・変更ファイル・追加テスト・TLC 状態数/時間・Witness 目視結果・SHA-256 を記録すること。

---

## 既存 v0.2 ファイルとの共存・切り分けルール（重要）

v0.2 のコード（`formal/core_types.qnt`、`formal/f1_slot_movement.qnt`、`formal/f1_symmetry.qnt`、`formal/witnesses/f1_witnesses.qnt`、`src/**`、`tests/mbt/*`、`tests/unit/p08-boundary.test.ts` 等）は Git タグ `v0.2-m2-approved` に保存済みであり、`V3-T02` / `V3-T03` / `V3-T04` で段階的に切り替える。
**本タスク（`V3-T01`）では、既存の v0.2 テスト（`npm test`）を壊さず共存させるため、v0.3 形式モデルは独立した新ファイル群として作成すること**（古い v0.2 形式モデルの削除は `V3-T03` 以降で行う）：

- 新規作成：`formal/f1_turn_types.qnt`（v0.3 型定義・ヘクス隣接グラフ・パス検証ヘルパー）
- 新規作成：`formal/f1_turn_types_tests.qnt`（`f1_turn_types` の run テスト）
- 新規作成：`formal/f1_turn_movement.qnt`（状態機械・規則・不変条件・時相/負例テスト）
- 新規作成：`formal/witnesses/f1_turn_witnesses.qnt`（v0.3 必須 Witness 8本）
- 新規作成：`scripts/f1-turn-witness.mjs`（Quint 式を使わず生 ITF の連続状態遷移から直接判定する独立 JS チェッカー）
- 新規作成：`tests/unit/f1-turn-witness.test.ts`（`f1-turn-witness.mjs` の正例＋負例単体テスト）
- 更新：`package.json`（`formal:typecheck:v3`, `formal:test:v3`, `formal:simulate:v3` を追加し `quint:check` に連結）
- 新規作成：`scripts/run-v3-quint-suite.mjs`（`smoke` + `poc` + v0.3 `f1_turn_*` 全検査を直列実行し、`docs/handoffs/reports/v3-verification.md` を出力する。`V3-T01`・`V3-T02` の間も `tests/unit/p08-boundary.test.ts` がグリーンを維持するため、`scripts/run-quint-suite.mjs` と `docs/handoffs/reports/latest-verification.md` は `V3-T03` での切替時まで維持する）
- 追記：`docs/decisions/decision-log.md` の §6 末尾に `ADR-V3-M1-01`（`f1_turn_ten_turns` の縮約・上限設定根拠）を追記する（既存の `ADR-M1-01`〜`03` 行は変更しない）
- ※ `formal/f1_slot_movement.qnt` 等 v0.2 の既存 `.qnt` ファイルや `src/**`、`tests/mbt/**`、`tests/unit/p08-boundary.test.ts` は変更しないこと。

---

## 追加決定（`f1_turn_ten_turns` の TLC 状態空間対策：Option A+B）

1. 主設定 `f1_turn_movement`（`BOARD = BOARD_2X4_HEX, MAX_TURNS = 2, PLOTTABLE = UNIT_IDS`）は**完全仕様のまま**（`TRACK_SNAPSHOT = true`、通行回数上限なし）TLC 全探索する（実測 1,492,893 distinct / 約 73 秒）。
2. `f1_turn_ten_turns`（`MAX_TURNS = 10`）は以下のパラメータ化により状態空間を現実的サイズ（-Xmx1G・10分以内目安）に抑え、`D-12`（10T時間切れ＋決着後ロック）を網羅検証する：
   - `TRACK_SNAPSHOT = false`（遷移前写しを `lastAction` に保持しない。遷移正しさは `propTurnTransitions` で検証維持）
   - `TRAFFIC_CAP = ROAD_THRESHOLD`（`= 2` で頭打ち。道路化判定 `traffic >= 2`・移動・戦闘・領有・D-12 に影響しない厳密抽象化）
   - まず `PLOTTABLE = Set("A0", "B0")` で計測し、それでも 10分超になる場合のみ `PLOTTABLE = Set("A0")` へ絞る（結果を `ADR-V3-M1-01` に明記すること）。

---

## 設計仕様（`formal/f1_turn_types.qnt` & `formal/f1_turn_movement.qnt`）

### 1. 盤面（`BOARD_2X4_HEX`）
- `rows = 2, cols = 4, offset = "odd-r"`（タイルID `0..7`、`row * 4 + col`）
- 地形：`[Sea, Land, Land, Land, Land, Land, Land, Sea]`（タイル `0` と `7` が海、通行不可 `V3-01`）
- `odd-r` ヘクス無向辺：
  - Row 0 横：`0-1, 1-2, 2-3`、Row 1 横：`4-5, 5-6, 6-7`
  - Row 0→1 斜め：`0-4`, `1-4, 1-5`, `2-5, 2-6`, `3-6, 3-7`
  （`0` と `7` は海なので、陸上の通行可能辺は `1-2, 2-3, 1-4, 1-5, 2-5, 2-6, 3-6, 4-5, 5-6`）
- 初期配置：
  - 首都：`A -> 3`, `B -> 4`
  - 初期領有：`A` = `Set(2, 3)`, `B` = `Set(4, 5)`, 他は `None`
  - 初期部隊：`A0 -> 3`, `A1 -> 2`, `B0 -> 4`, `B1 -> 5`（全員 `hp = 4`, `INITIAL_HP = 4`, `ATK = 2`, `SLOTS_PER_TURN = 2`, `MOVE_LIMIT = 2`, `ROAD_THRESHOLD = 2`）
- インスタンス構成：
  1. `f1_turn_movement`: `BOARD = BOARD_2X4_HEX, MAX_TURNS = 2, PLOTTABLE = UNIT_IDS`（主設定。TLC 全探索と Apalache 有界検査用）
  2. `f1_turn_ten_turns`: `BOARD = BOARD_2X4_HEX, MAX_TURNS = 10, PLOTTABLE = Set("A0", "B0")`（`D-12` 10T 時間切れ検証用縮約）

### 2. 状態と遷移（`TurnStart -> PlayerTurn -> EndPlayerTurn`）
- 状態変数：
  - `turn: int`（1始まり）
  - `activePlayer: PlayerId`（`"A"` | `"B"`）
  - `phase: Phase`（`PlayerTurn` | `GameOver`）
  - `remainingSlots: int`（`0..SLOTS_PER_TURN`）
  - `status: GameStatus`（`Playing` | `Finished`）
  - `winner: Winner`（`NoWinner` | `WinnerA` | `WinnerB` | `Draw` | `TimeUp`）
  - `units: UnitId -> TurnUnit`
    - `TurnUnit`: `{ owner: PlayerId, pos: TileId, hp: int, mp: int, actedThisTurn: bool, hasMovedThisTurn: bool, visitedThisTurn: Set[TileId], stationedAtTurnStart: TileId }`
    - 注意：非手番勢力のターン中一時状態（`mp`, `actedThisTurn`, `hasMovedThisTurn`, `visitedThisTurn`）は `EndPlayerTurn` 完了時に最小化（`mp = 0`, `actedThisTurn = false`, `hasMovedThisTurn = false`, `visitedThisTurn = Set()` 等）し、不要な TLC 状態爆発を防ぐこと。ただし `stationedAtTurnStart` は各勢力の自手番開始時にその時点の `pos` へセットされ、自手番終了時に全勢力で維持または次手番開始時に更新される（`V3-08` 整合）。
  - `tiles: TileId -> TileState`（`{ owner: Owner, traffic: int, hasRoad: bool }`）
  - `lastAction: ActionSummary`（直近ステップの種別・実行勢力・対象部隊・開始マス・到達/攻撃先・与ダメ/被ダメ・撃破・変更前部隊/タイル情報等。**ただし独立 JS チェッカー・Witness 判定がこれだけに盲従しないよう、前後状態の直接比較でも確認可能に設計する**）
  - `frozen: Set[FrozenSnapshot]`・`postFinishSteps: int`（`P-11` 決着後全観測項目凍結確認用。`phase`, `turn`, `activePlayer`, `remainingSlots`, `winner`, `units`, `tiles` をすべて含める）

- 遷移規則：
  1. **`StepMove`**：`status == Playing and phase == PlayerTurn`。`activePlayer` の生存部隊 `u`（`PLOTTABLE` 内）、`u.mp >= 1`、`u.actedThisTurn or remainingSlots >= 1`、`toTile` は `neighbors(BOARD.graph, u.pos)` の通行可能・非占有（味方も敵も居ない）マスかつ `not(u.visitedThisTurn.contains(toTile))`（`V3-Q3` 往復禁止）。
     - 実行：`remainingSlots` を `u.actedThisTurn` が false のときのみ `-1`、`u.pos' = toTile`, `u.mp' = u.mp - 1`, `u.actedThisTurn' = true`, `u.hasMovedThisTurn' = true`, `u.visitedThisTurn' = u.visitedThisTurn.union(Set(toTile))`。
     - `tiles[toTile].traffic += 1`、`hasRoad` 更新。**この時点では `tiles[toTile].owner` は絶対に変えない（`V3-05` 通過非領有）**。
  2. **`MeleeAttack`**：`status == Playing and phase == PlayerTurn`。`activePlayer` の生存部隊 `u`（`PLOTTABLE` 内）、`u.mp >= 1`、`u.actedThisTurn or remainingSlots >= 1`、`targetTile` に敵生存部隊 `d` が居る隣接マス。
     - 実行：`remainingSlots` を `u.actedThisTurn` が false のときのみ `-1`。攻撃側が先制ダメージ `ATK`。
     - `d` が生存（`d.hp - ATK > 0`）の場合：`d` が反撃ダメージ `ATK` を与える。`u` は**現在位置 `u.pos` に留まり**（1歩目後の攻撃なら1歩目のマス `V3-Q2`）、`targetTile` の `traffic` は増やさない（`+0`）。`u` が生存なら `u.mp' = 0, u.actedThisTurn' = true`（`d` 攻撃後の反撃死なら `pos = OFF_BOARD, hp = 0, mp = 0`）。
     - `d` が撃破（`d.hp - ATK <= 0`）の場合：`d` は `OFF_BOARD`・`hp = 0`。`u` は `targetTile` へ進入し `u.pos' = targetTile, u.mp' = 0, u.actedThisTurn' = true, u.hasMovedThisTurn' = true, u.visitedThisTurn' = u.visitedThisTurn.union(Set(targetTile))`、`tiles[targetTile].traffic += 1`・`hasRoad` 更新。**領有変更は `EndPlayerTurn` まで行わない（`V3-05`）**。
  3. **`EndPlayerTurn`**：`status == Playing and phase == PlayerTurn`。
     - 領有確定：`activePlayer` の生存部隊が現在滞在している全陸マスについて `tiles[pos].owner = Some(activePlayer)` を適用。
     - 勝敗判定：首都の領有から判定（両首都陥落は `Draw` `V3-07`/`D-06`、`B` の首都のみ `A` 領なら `WinnerA`、`A` の首都のみ `B` 領なら `WinnerB`）。
     - 決着した場合：`status' = Finished, phase' = GameOver, winner' = decided, remainingSlots' = 0`。
     - 決着せず `activePlayer == "A"` の場合：`activePlayer' = "B", remainingSlots' = SLOTS_PER_TURN`。`"A"` の行動中フラグをリセットし、`"B"` の生存部隊に `mp = MOVE_LIMIT, actedThisTurn = false, hasMovedThisTurn = false, visitedThisTurn = Set(pos), stationedAtTurnStart = pos` を設定。
     - 決着せず `activePlayer == "B"` の場合：`turn >= MAX_TURNS` なら `status' = Finished, phase' = GameOver, winner' = TimeUp, remainingSlots' = 0`（`D-12`）。そうでなければ `turn' = turn + 1, activePlayer' = "A", remainingSlots' = SLOTS_PER_TURN`、`"B"` をリセットし `"A"` に新規ターン設定。
  4. **`stayFinished`**：`status == Finished`。全観測状態（`turn, activePlayer, phase, remainingSlots, status, winner, units, tiles`）を一切変えず、`postFinishSteps' = postFinishSteps + 1`（上限または凍結検査）。

### 3. 必須不変条件（TLC 全探索 + Apalache 有界）
- `invP01_NoStacking`（1マス最大1体）
- `invP02_SlotAndMpBounds`（`remainingSlots ∈ 0..SLOTS_PER_TURN`, 各部隊 `mp ∈ 0..MOVE_LIMIT`, `acted` 数 `<= SLOTS_PER_TURN - remainingSlots` 等）
- `invP03_OwnerOnlyUpdatedAtTurnEnd`（`StepMove` / `MeleeAttack` ステップでは `tiles` の `owner` が不変、`EndPlayerTurn` で滞在マスのみ `activePlayer` 領有になる遷移/到達整合）
- `invP05_EmptyCapitalPassDoesNotWin`（空の敵首都を通過中で `EndPlayerTurn` 前、または抜けて `EndPlayerTurn` した後に陥落勝利にならない）
- `invP06_NoRevisitWithinTurn`（同一手番で訪問済みマスへ戻れない）
- `invP07_TrafficAndRoadConsistency`（通行回数は実進入・撃破進入のみで `+1`、`hasRoad iff traffic >= ROAD_THRESHOLD`）
- `invP10_SeaImpassableAndUnowned`（海は非占有・中立・通行0・道路なし）
- `invP11_FinishedIsFrozen`（`Finished` 時 `phase == GameOver, remainingSlots == 0, frozen` と完全一致）
- `invWinnerMatchesCapitals`（`WinnerA`/`WinnerB`/`Draw`/`TimeUp` 整合）
- `invHpRange`（HP `0, 2, 4` と `pos != OFF_BOARD` 一致）
- `invTrafficNonNegative` 及び `temporal` 遷移不変性（`StepMove` / `MeleeAttack` で `owner` 不変、過去の `EndPlayerTurn` を除く不変性、`stayFinished` で観測項目全凍結）

### 4. 必須 Witness 8本（`formal/witnesses/f1_turn_witnesses.qnt` + `scripts/f1-turn-witness.mjs`）
すべて否定不変条件として定義し、Apalache（`--backend=apalache`, 必要 `--max-steps` を計算して設定）で反例 `.itf.json` を生成し、`scripts/f1-turn-witness.mjs` が**連続する状態配列 `states` の実際の部隊位置・HP・タイル領有/通行回数/道路フラグの差分から直接検証**すること（`lastAction` だけを見て通さないこと！）：
1. `W-01_step1StopCapture`：1歩移動で止めて手番終了し、到着マスを領有
2. `W-02_twoStepPassNonCapture`：2歩移動して手番終了し、途中中立マスは非領有（通行回数+1）かつ到着マスのみ領有
3. `W-03_twoUnitsSameTurn`：1手番内で行動枠2を使い別々の2部隊が行動（1歩後に別部隊へ切替・残り1MPでの再移動を含む形、または2部隊の実際位置変化を連続状態から確認）
4. `W-04_step1ThenAttackFailStaysOnMid`：1歩移動後の2歩目で敵を攻撃し撃破失敗、1歩目のマスに留まり、1歩目マス通行 `+1`・敵マス通行 `+0`（`V3-Q2`）
5. `W-05_attackKillAdvance`：近接攻撃で敵を撃破して進入し、手番終了時に到着マスを領有
6. `W-06_emptyCapitalPassNonWin`：空の敵首都（マス4）を1歩目で通過し2歩目で別マス（マス1または5）へ抜けて手番終了しても、`status == Playing` のまま陥落勝利にならない（`#5`）
7. `W-07_capitalFallFrozen`：敵首都に留まって手番終了し首都陥落勝利（`Finished`）後、さらに1ステップ進めても全観測項目が不変（`P-11`）
8. `W-08_roadBuilt`：同一マスへ2回目の進入が発生し `hasRoad == true` になる

---

## 検証・完了要件（厳守）

1. **Apalache と TLC は絶対に並列実行せず直列実行すること**（`node scripts/run-v3-quint-suite.mjs` も必ず直列。また進捗監視のために bash の `until`/`while` ループを回さず、コマンドを素直にブロッキング実行すること）。
2. **`f1_turn_movement`（`MAX_TURNS = 2`）および `f1_turn_ten_turns`（`MAX_TURNS = 10`・上記 Option A+B 適用）の TLC 全探索状態数・所要時間を計測**し、もし `-Xmx1G` で状態爆発または 10分超が起きそうな場合は `PLOTTABLE = Set("A0")` まで絞る（それでも超過する場合は止めて報告すること）。
3. `npm run typecheck && npm run quint:check && npm test && node scripts/run-v3-quint-suite.mjs` がすべて終了コード 0 でパスし、`docs/handoffs/reports/v3-verification.md` が生成・SHA-256 一致していること（既存 v0.2 テストも壊さず全件パス、`docs/handoffs/reports/latest-verification.md` は `V3-T03` まで維持）。
4. `docs/handoffs/tasks/V3-T01-report.md` を作成し、日本語コミットメッセージ（バッククォート禁止・追加テスト列挙）で `main` にコミットして終了すること。
