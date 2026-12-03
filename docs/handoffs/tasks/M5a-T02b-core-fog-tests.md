# タスク定義書: M5a-T02b — 7×7 ハイブリッド霧シナリオ・情報漏洩ゼロ性質検査・純粋性更新

- **親ベースライン**: `M5a-T02a`（`5412988`）
- **担当**: Claude Code（Sonnet 5.5 / `--model sonnet`）
- **主参照資料**:
  - `docs/m5a-hybrid-fog-plan.md`
  - `docs/decisions/decision-log.md`（§10 `M5a-01`〜`M5a-06`）
  - `docs/handoffs/tasks/M5a-T02a-report.md`
  - `src/core/observation.ts`
  - 参考テスト: `tests/unit/core-m4b-rules.test.ts`, `tests/unit/core-m4b-property.test.ts`, `tests/unit/core-purity.test.ts`

---

## 0. 絶対に守る制約
1. **形式モデルの不変性**: `formal/` 配下全 18 本の `.qnt` は変更しない。
2. **プロダクションコード原則不変**: テスト中に明確なバグが見つからない限り `src/` は触らない。
3. **非バッククォート原則・日本語コミット**: コミットメッセージは日本語、バッククォート禁止、追加・更新したテスト名一覧を記載する。

---

## 1. 成果物・テスト要件

### 1-1. `tests/unit/core-m5a-rules.test.ts`（7×7 `grid7x7_hex` 実戦シナリオ＆互換検証）
`grid7x7_hex` 上で複数ターンにまたがるハイブリッド霧の実戦シナリオと境界を検証する:
1. **初期視界と両首都初期公開（`M5a-04`）**:
   - A 視点では自領と周囲 1 マスが `Visible`、B 首都（マス 45）が `Explored`（初期所有 B・施設なし・駐留 B0 は非視認 `units["B0"] === undefined`）、遠方マスが `Unexplored`（`terrain === null`・`feature === null`・`snapshot === null`）。
2. **通過 vs 到着の戦略差（`M5a-03`）**:
   - 1 歩進んだ直後は通ったマス自身だけが `Visible` で外隣は `Unexplored` のまま。
   - **1 歩止め vs 2 歩通過**: 1 歩で手番終了すると 1 歩目の周囲 1 マスが開いて敵を 1 歩外視認できるのに対し、2 歩通過すると途中マスの外隣は開かず、最終滞在マスの周囲 1 マスだけが開くことを検証。
3. **再暗転スナップショット（`D-10` / `M5a-02`）**:
   - 7×7 中央付近を一度開いて自軍が退去し再暗転（`Explored`）した後、視界外で敵がそのマスを占領・施設建設・通行増しても `Explored` 観測の `snapshot` は旧値のまま変化しないこと（情報漏洩ゼロ）。
   - 自軍が再接近して `Visible` になった瞬間に最新状態へ更新されること。
4. **1 歩外敵部隊視認＆歩行前長距離攻撃・航海（`M5a-03` / `M4b-07`）**:
   - 自軍 `visibleTiles` の隣（未探索 `Unexplored` マス上を含む）の敵部隊が `units` に存在（`pos`, `hp`）し、`Unexplored` タイル自体は秘匿され続けること。
   - `Combat` 解禁時の歩行前距離 2 長距離射撃対象が常に観測 `units` に含まれること。
   - `Navigation` 解禁（または `seaPassable: true`）で海進入時も通過中は周囲が開かず、手番終了（海上滞在・海マス自体は非領有）で周囲 1 マスが開くこと（`M5a-03`: 未移動生存部隊の `u.pos` と `neighbors(u.pos)`）。
5. **経済秘匿・行動枠秘匿・イベントフィルタ・決着全公開（`M5a-05`）**:
   - 進行中 `viewer = A` で相手 `B` の `economy.B` が `{ shown: false, treasury: null, science: null, connectedTiles: [], exploredRuinsCount: null }`、相手手番中の `remainingSlots` / `maxSlotsThisTurn` が `null`、`vpBreakdown` が `null`。
   - 視界外での `B` による移動・建設・徴兵・遺跡探索・技術解禁・追加研究・`TechSpread(Combat, capitalDefenseGranted: true)`（B 首都が視界外のとき）が `projectEventsForPlayer(..., "A", ...)` から漏れないこと。
   - `ScienceVictory`・`CapitalFall`・10T `VpVictory` / `Draw` で決着した瞬間に全 49 マスが `Visible`・全経済・`vpBreakdown`・全部隊が全公開されること。
6. **設定伝播・互換・境界**:
   - `fogEnabled: false`（`M4B_RULE_CONFIG` / `M4A_RULE_CONFIG` / `M3_RULE_CONFIG`）は全 49 マス `Visible`・全経済公開・全イベント透過・10T 決着まで従来通り動作すること。
   - `fogEnabled` に真偽値以外を渡すと `createRuleConfig` が `RangeError` を投げること。

### 1-2. `tests/unit/core-m5a-property.test.ts`（`fast-check` 不変条件・**情報漏洩ゼロ非干渉検査**・対称性）
M5a の規定設定（`DEFAULT_RULE_CONFIG`、`fogEnabled: true`）で 100 run 以上のランダム操作列を実行し、以下を検証:
1. **霧不変条件群（全ステップ）**:
   - `visibleTiles ⊆ exploredTiles`、両首都は常に `exploredTiles` に含まれる、`snapshots` のキー集合は `exploredTiles` と一致、`Unexplored` タイルの観測フィールド（`terrain`, `feature`, `capitalOf`, `snapshot`）はすべて `null`。
   - 探索単調性（`prev.fog[p].exploredTiles ⊆ next.fog[p].exploredTiles`）。
   - `visibleTiles` の各タイルの観測 `snapshot` は真状態 `state.tiles[t]` と一致。
   - 観測 `units` に含まれる敵ユニットは必ず `unitSightTiles` 内に存在し、`unitSightTiles` 内の生存敵部隊は必ず観測に含まれる。
   - `getAvailableRangedTargets(state, id)` の対象は常に観測 `units` 内に含まれる（霧下での UI/AI 長距離攻撃整合）。
   - 進行中は相手経済が `shown: false`、`vpBreakdown === null`、相手手番中は `remainingSlots === null && maxSlotsThisTurn === null`。決着時は全タイル `Visible`・全ユニット可視・`vpBreakdown !== null`。
2. **情報漏洩ゼロ／観測非干渉性（Non-Interference）**:
   - 到達したランダム状態 `state` から、観測側 `p` の **`visibleTiles(p)` 外かつ `unitSightTiles(p)` 外** にある真状態の秘匿情報（未探索・再暗転マスの `owner` / `facilities` / `traffic` / `hasRoad`、`unitSightTiles(p)` 外の敵ユニット位置/HP/生存、相手勢力の `treasury` / `science` / `exploredRuinsCount` / `connectedTiles`）だけを人工的に改変した状態 `state2` を構成し、`projectObservation(state, p)` と `projectObservation(state2, p)` が**完全に等しい（`toEqual`）**ことを `fast-check` で検証する！
   - 同様に、再暗転マス（`Explored \ Visible`）の真状態だけを書き換えても `projectObservation(state, p)` のスナップショットが変わらないこと、かつ相手手番中（`activePlayer !== p`）に相手経済・資金だけが変わっても観測 `remainingSlots` 以外（あるいは資金閾値が変わっても `maxSlotsThisTurn === null` のまま）で漏洩しないことを検証する。
3. **鏡映対称性**:
   - 鏡映対称盤面（`grid7x7_hex` 等）で対称操作列を実行したとき、`projectObservation(state, "A")` と `projectObservation(state, "B")`（タイル ID 鏡映・ユニット対称・経済/視界対称）が完全に一致すること。

### 1-3. `tests/unit/core-purity.test.ts` 更新 & `docs/handoffs/tasks/M5a-T02-report.md`
- `core-purity.test.ts` に `"observation.ts"` が走査対象に含まれる明示アサートを追加する（全禁止 API ゼロ確認）。
- `docs/handoffs/tasks/M5a-T02-report.md` に `M5a-T02a`〜`M5a-T02b` の総括（追加・更新テスト名一覧、`npm run typecheck && npm test && npm run build` 実測、`M5a-T03` への引き継ぎ事項）を作成する。

---

## 2. 検証要件・成果物
- 実行してすべて終了コード `0`:
  1. `npm run typecheck`
  2. `npm test`
  3. `npm run build`
  4. `git diff --name-only formal/` が空、`tests/regressions/itf/` に `.gitkeep` のみ
- 日本語（バッククォート禁止・追加/更新テスト名一覧記載）でコミットする。
