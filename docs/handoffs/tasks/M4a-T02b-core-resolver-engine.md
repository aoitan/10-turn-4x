# タスク指示書：M4a-T02b（TS コア解決パイプライン・検証・経済・勝利判定）

- **担当実装役**: Claude Code（**Opus 5.5**）
- **根拠**: [`docs/m4a-domestic-terrain-plan.md`](../../m4a-domestic-terrain-plan.md)、[`docs/decisions/decision-log.md`](../../decisions/decision-log.md) §8（`M4a-01`〜`M4a-09`、`ADR-M4a-01`）、[`formal/f4_domestic_combat.qnt`](../../../formal/f4_domestic_combat.qnt)
- **対象ファイル**: `src/core/{supply,validation,economy,victory,resolver,engine}.ts`、必要に応じ `tests/unit/`・`tests/mbt/` 既存テストの M3/M4a 設定整合、新規単体テスト `tests/unit/core-m4a-resolver.test.ts`

---

## 0. 厳守事項（TDD・純粋性・形式モデル完全一致）

1. **`src/core/` は完全純粋**（DOM・IO・時刻・`Math.random()` 禁止、`core-purity.test.ts` を維持）。
2. **`formal/` 配下の `.qnt` ファイルは一切編集しないこと**。
3. **TDD（Red → Green）を厳守**し、`tests/unit/core-m4a-resolver.test.ts` で失敗テストを先に確認してからコア実装を行うこと。
4. 完了時点で既存の **M3 単体テスト** および **M3 MBT（`npm run mbt:fresh` / `tests/mbt/f0-conformance.test.ts`）** を含む `npm test` 全体が緑で通ること。
5. **コミット規約**: 日本語コミットメッセージ、バッククォート禁止、追加テスト列挙。

---

## 1. 実装契約（`formal/f4_domestic_combat.qnt` と 1:1 対応）

### 1) `EngineState` と初期状態（`validation.ts`・`engine.ts`）

- `EngineState` に以下を追加：
  - `readonly maxSlotsThisTurn: number`
  - `readonly science: Readonly<Record<PlayerId, number>>`
  - `readonly exploredRuinsCount: Readonly<Record<PlayerId, number>>`
  - `readonly nextUnitSeq: Readonly<Record<PlayerId, number>>`（初期値 `{ A: 2, B: 2 }`）
  - `readonly rngState: number`（初期値 `initRngState(config.rngSeed)`）
  - `units: Readonly<Record<UnitId, TurnUnit>>`（動的ユニット対応）
- `createInitialState(boardId, config = DEFAULT_RULE_CONFIG, board = getBoardPreset(boardId))`:
  - 既定引数を `DEFAULT_RULE_CONFIG`（M4a 既定値）に戻す（`M4a-T02a` で一時的に `M3_RULE_CONFIG` にしていた箇所を正規化）。
  - 既存の M3 テストや Web テストで M3 既定（2枠・会心なし・VP 係数の M3 値）を前提にしている箇所があれば、`M3_RULE_CONFIG` を渡すか M4a に整合させて全テスト緑を維持すること。
  - 初期 `remainingSlots` と `maxSlotsThisTurn` は `computeActionSlots(config.initialTreasury, config)` とする。
  - `science: { A: config.initialScience, B: config.initialScience }`、`exploredRuinsCount: { A: 0, B: 0 }`、`nextUnitSeq: { A: 2, B: 2 }`、`rngState: initRngState(config.rngSeed)`。
  - 初期タイル：`feature: board.graph.getLandFeature(id)`、`ruinsExplored: false`、`facilities: Object.freeze([])`。
  - 初期部隊：`newlyRecruited: false`。

### 2) 動的ユニット反復（`supply.ts`・`economy.ts`・`resolver.ts`）

- `UNIT_IDS` 固定ループをすべて `sortedUnitIds(units)` に置き換え、`A2`・`B2` など徴兵で増えた部隊も補給遮断・滞在領有・自動回復・凍結・手番開始/終了処理の対象に含めること。

### 3) 行動枠算出（`D-05` / `M4a-06`）

- `computeActionSlots(treasury: number, config: Pick<RuleConfig, "slotsPerTurn" | "treasurySlotThresholds">): number`
  - `config.slotsPerTurn + config.treasurySlotThresholds.filter((t) => treasury >= t).length`
- 手番交代時（`resolveEndPlayerTurn` ステップ⑧）に次の手番勢力の現資金で算出し、`remainingSlots` と `maxSlotsThisTurn` を更新する。**手番中の資金増減では `maxSlotsThisTurn` を絶対に変えない**。

### 4) 施設建設 `BuildFacility`（`D-08` / `M4a-04`）

- `validateBuildFacility(state, unitId, facility)`・`canBuildFacility(state, unitId, facility)`・`resolveBuildFacility`・`buildFacility(state, unitId, facility)`・`applyCommand` 分岐を実装：
  1. `GameFinished` / `WrongPhase` / `NotOwnUnit` / `UnitDefeated`
  2. `unit.newlyRecruited` なら `"NewlyRecruited"`
  3. `!unit.actedThisTurn && state.remainingSlots < 1` なら `"NoActionSlot"`
  4. `unit.actedThisTurn || unit.hasMovedThisTurn || unit.mp < state.config.moveLimit` なら `"MovedBeforeBuild"`
  5. 滞在タイル `tile.terrain !== "Land" || tile.owner !== state.activePlayer` なら `"NotOwnedLandForBuild"`
  6. `tile.facilities.includes(facility)` なら `"FacilityAlreadyBuilt"`
  7. `state.treasury[state.activePlayer] < getFacilityCost(state.config, facility)` なら `"InsufficientTreasury"`
- 解決：費用を即時に `treasury[activePlayer]` から引き、`tile.facilities` に正順（例：`FACILITY_TYPES` の順でソート・凍結）で追加し、部隊を `actedThisTurn: true, mp: 0`、`remainingSlots -= 1`、`FacilityBuiltEvent` を発行する。

### 5) 徴兵 `Recruit`（`D-09` / `M4a-05`）

- `getAvailableRecruitTiles(state): TileId[]`:
  - 手番勢力 `p` について、`terrain === "Land"`（通行可）・`owner === p`・非占有・かつ「`t === capitals[p]` または `isAdjacent(capitals[p], t) && connectedTiles[p].includes(t)`」を満たすタイルを、**首都優先・次いでタイル ID 昇順**で返す。
- `validateRecruitUnit(state, targetTile?)`・`resolveRecruitUnit`・`recruitUnit(state, targetTile?)`・`applyCommand` 分岐を実装：
  1. `GameFinished` / `WrongPhase`
  2. `state.remainingSlots < 1` なら `"NoActionSlot"`
  3. `state.treasury[state.activePlayer] < state.config.recruitCost` なら `"InsufficientTreasury"`
  4. `candidates = getAvailableRecruitTiles(state)` について：
     - `targetTile !== undefined` のとき：`candidates.includes(targetTile)` でなければ `"InvalidRecruitTile"`（候補空のときも明示ターゲット指定は拒否）。
- 解決：
  - **候補あり**（`spawnTile = targetTile ?? candidates[0]`）：
    - `unitId = ${p}${state.nextUnitSeq[p]}`（`nextUnitSeq[p] + 1`）
    - 新部隊 `{ id: unitId, owner: p, pos: spawnTile, hp: config.initialHp, mp: 0, actedThisTurn: true, hasMovedThisTurn: false, visitedThisTurn: [spawnTile], stationedAtTurnStart: spawnTile, newlyRecruited: true }`
    - **進入ではないので `traffic` は増やさない**
    - `treasury[p] -= config.recruitCost`、`remainingSlots -= 1`、`connectedTiles` 再計算、`UnitRecruitedEvent` 発行
  - **候補なし（不発：`RecruitMisfired`）**：
    - `remainingSlots -= 1`、**`recruitCost` は消費しない**
    - `treasury[p] += config.recruitMisfireTreasuryBonus`、`science[p] += config.recruitMisfireScienceBonus`
    - `RecruitMisfiredEvent` 発行
- `newlyRecruited` の部隊へ移動・攻撃・建設を指示しようとしたときは `commandRejection` / `validateBuildFacility` で `"NewlyRecruited"` を返す。
- `restUnit`: `newlyRecruited` をそのまま保持する。`startUnit`: `newlyRecruited: false` に戻し、`stationedAtTurnStart: unit.pos` を設定する（`F4` と完全一致）。

### 6) 近接戦闘（地形バフ・防衛施設・決定論 RNG クリティカル、`M4a-02`・`M4a-03`・`M4a-04`）

- `resolveMeleeAttack`:
  - `hillBonus = attacker.pos === attacker.stationedAtTurnStart && graph.getLandFeature(attacker.pos) === "Hill" ? config.hillAttackBonus : 0`
  - `critRoll = rollPercent(state.rngState, config.critRatePercent)`（結果にかかわらず状態を1回進める）
  - `isCritical = critRoll.hit && config.critBonusDamage > 0`、`critBonus = isCritical ? config.critBonusDamage : 0`
  - `forestReduction = graph.getTerrain(targetTile) === "Land" && graph.getLandFeature(targetTile) === "Forest" ? config.forestDefenseReduction : 0`
  - `defenseReduction = targetTileObj.facilities.includes("Defense") ? config.defenseFacilityReduction : 0`
  - `firstStrikeDamage = Math.max(1, config.attackPower + hillBonus + critBonus - forestReduction - defenseReduction)`
  - 反撃は従来どおり `killed ? 0 : config.attackPower`（バフ・クリティカルなし）。
  - `MeleeCombatResolvedEvent` に `isCritical`, `hillBonus`, `forestReduction`, `defenseReduction` を記録（M3 既存イベント単体テストと互換確認すること）。

### 7) 手番終了の経済・防衛破壊・遺跡・VP（`M4a-04`・`M4a-07`）

- `captureStations`（①）：
  - 手番勢力 `p` の生存部隊が滞在する陸マスで `prev.owner !== p` のとき：
    1. `prev.owner !== null && prev.facilities.includes("Defense")` なら `"Defense"` だけを破壊し `FacilityDestroyedEvent` を発行（`Economic`・`Science` は残す）。
    2. `prev.feature === "Ruins" && !prev.ruinsExplored` なら `ruinsExplored = true`・`exploredRuinsCount[p] += 1`・資金 `+ruinsExploreTreasury`・科学 `+ruinsExploreScience`・`RuinsExploredEvent` を発行。
    3. `!prev.harvestedThisTurn` なら先着ボーナス：資金 `firstArrivalIncome + (prev.feature === "Resource" ? resourceFirstArrivalTreasury : 0)`、科学 `prev.feature === "Resource" ? resourceFirstArrivalScience : 0`（施設分は含めない）。`harvestedThisTurn = true` にし、どちらかが正なら `FirstArrivalIncomeGrantedEvent`（`scienceAmount`, `newScience` 付き）を発行。
- `collectStableProduction`（④）：
  - 手番勢力 `p` の未収穫・自国陸マスを昇順に精算：
    - 資金：基礎（接続/飛地）＋資源追加＋経済施設追加
    - 科学：接続中の自軍首都 `capitalScienceIncome`＋資源科学＋科学施設出力
    - 対象マスを `harvestedThisTurn = true` にし、資金または科学の合計が正なら `StableProductionCollectedEvent`（`scienceAmount`, `newScience` 付き）を発行。
- `computeVpBreakdown`（⑦ / 決着時）：
  - `facilities: ownedFacilityCount * config.vpPerFacility`
  - `science: science[p] * config.vpPerScience`
  - `ruinsExplored: exploredRuinsCount[p] * config.vpPerRuins`
  - `total` に上記3項目を加算。

---

## 2. 完了条件・検証コマンド

1. `npm run typecheck && npm test`（新規 `tests/unit/core-m4a-resolver.test.ts` ＋既存 M3 単体テスト＋`tests/mbt/f0-conformance.test.ts` すべて exit 0）
2. `npm run mbt:fresh && npm run build`（exit 0、`tests/regressions/itf/` は `.gitkeep` のみ）
3. `formal/*.qnt` 無変更、`src/core` の純粋性維持
4. 日本語コミットメッセージ（バッククォート禁止・追加テスト列挙）でコミットすること
