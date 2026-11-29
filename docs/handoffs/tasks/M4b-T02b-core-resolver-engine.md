# タスク定義書: M4b-T02b — TS コア Rules / Resolver / Engine（TDD 厳守）

- **親ベースライン**: `M4b-T02a`（`5c908bb`）
- **担当**: Claude Code（Opus 5.5 / `--model opus`）
- **主参照資料**:
  - `docs/m4b-tech-ranged-plan.md`
  - `docs/decisions/decision-log.md`（§9 `M4b-01`〜`M4b-07`, `ADR-M4b-01`）
  - `docs/handoffs/tasks/M4b-T01-report.md`（特に §6・§7・`F5` モデルとの対応）
  - `docs/handoffs/tasks/M4b-T02a-report.md`
  - `formal/f5_tech_ranged.qnt`（正準参照。**変更禁止**）

---

## 0. 絶対に守る制約
1. **TDD 厳守（Red → Green → Refactor）**: 実装ファイル（`src/core/*` 等）を編集する前に、まず `tests/unit/core-m4b-resolver.test.ts` を書いてテストを実行し、失敗（Red）を確認してから本体実装へ進むこと。
2. **形式モデルの不変性**: `formal/` 配下の全 16 本の `.qnt` ファイルは一切変更しない。
3. **非バッククォート原則**: コミットメッセージにバッククォート（` ` `）を含めない。
4. **日本語でのコミット**: 変更完了後、追加・更新したテストケース名一覧を含む日本語コミットメッセージでコミットすること（必要ならメッセージ一時ファイル `-F` を使う）。
5. **M1〜M4a 後方互換**: `M3_RULE_CONFIG` と `M4A_RULE_CONFIG`（全 M4b フラグが `false`/`0`）の動作を壊さないこと。

---

## 1. M4b-T02b 実装要件と重要な落とし穴

### 1-1. `UnitDefeatedEvent.cause` と `messages.ts` の先行整合
- `src/core/events.ts`: `UnitDefeatedEvent.cause` を `"MeleeFirstStrike" | "MeleeCounter" | "RangedFirstStrike" | "RangedCounter"` に拡張する。
- `src/web/messages.ts`: `DEFEAT_CAUSE_TEXT`（および必要なら関連スイッチ）に `"RangedFirstStrike"`（「長距離先制」）と `"RangedCounter"`（「防衛施設の長距離反撃」）を追加して型チェックを通すこと（UI 文言全体の拡張は `M4b-T04` で行うが `Record<..., string>` の網羅性は T02b で満たす）。

### 1-2. `DEFAULT_RULE_CONFIG` の M4b 有効化と M4a 既存テスト／F4 MBT の互換切り分け
- `src/core/ruleset.ts`:
  - `DEFAULT_RULE_CONFIG` の M4b フラグ・配点を M4b 規定値に切り替える:
    - `techEnabled: true`
    - `defenseRequiresCombatTech: true`
    - `rangedRequiresCombatTech: true`
    - `domesticFacilityBonus: 1`
    - `researchFumbleRatePercent: 15`
    - `vpPerTech: 5`
    - （他の M4b パラメータも `docs/m4b-tech-ranged-plan.md` §2 の M4b 既定値に一致させる: `combatTechCost: 6`, `navigationTechCost: 6`, `domesticTechCost: 6`, `medievalTechCost: 10`, `medievalRequiredTechs: 2`, `techSpreadDelayTurns: 2`, `additionalResearchCost: 4`, `additionalResearchSuccessScience: 4`, `additionalResearchFumbleScience: 2`, `rangedAttackPower: 2`, `rangedCounterPower: 2`）
  - `M4A_RULE_CONFIG`（`techEnabled: false`, `defenseRequiresCombatTech: false`, `rangedRequiresCombatTech: false`, `domesticFacilityBonus: 0`, `researchFumbleRatePercent: 0`, `vpPerTech: 0`）および `M3_RULE_CONFIG` は変更しない。
- **互換切り分け（既存 M4a テスト・F4 MBT の固定）**:
  - `tests/mbt/f4-model.ts` と `tests/mbt/f4-model.test.ts`（特に `f4DefaultConfigSourceTest`）で `DEFAULT_RULE_CONFIG` を基準にしている箇所を `M4A_RULE_CONFIG` 基準へ切り替える。
  - `tests/mbt/f4-state-projection.ts` が持つ状態投影（`techs` / `techFirstUnlockedTurn` など新設フィールドが増える場合）も確認し、`npm run mbt:f4:fresh` が通るように維持する。
  - 既存の M4a 単体テスト（例: `tests/unit/core-m4a-resolver.test.ts`, `core-m4a-rules.test.ts`, `core-m4a-ruleset-propagation.test.ts`, `core-m4a-property.test.ts`, `tests/unit/web-controller.test.ts`）のうち、`Combat` 技術なしで `Defense` 施設を建てたり `vpPerTech: 0` を前提としているテストは `M4A_RULE_CONFIG`（`createRuleConfig(M4A_RULE_CONFIG)` 等）を明示指定して M4a 回帰テストとしての意味を保つこと。

### 1-3. `EngineState` 拡張と初期化（`src/core/validation.ts`, `src/core/engine.ts`, `src/core/resolver.ts`）
- `EngineState` に以下を追加:
  - `readonly techs: Readonly<Record<PlayerId, readonly TechId[]>>`（初期値は `{ A: [], B: [] }`、`TECH_IDS` 順に正規化・重複なしを保つ）
  - `readonly techFirstUnlockedTurn: Readonly<Record<TechId, number | null>>`（初期値は `{ Combat: null, Navigation: null, Domestic: null, Medieval: null }`）
- `freezeState`（`src/core/resolver.ts`）に `techs`（配列含む）と `techFirstUnlockedTurn` の `deepFreeze` を追加する。
- `assertBoard`（`src/core/engine.ts`）や初期配置検査が `isPassableFor(tileId, config, false)` 等と整合するか確認する（初期海配置禁止等）。

### 1-4. 検証ロジック（`src/core/validation.ts`）と 3 Boolean フラグ直交性
1. **ヘルパー関数**:
   - `export function hasTech(state: EngineState, player: PlayerId, tech: TechId): boolean`
   - `export function canEnterSea(state: EngineState, player: PlayerId): boolean` → `state.config.seaPassable || hasTech(state, player, "Navigation")`
     - **重要（`M4b-07`③）**: `config.seaPassable = true` は海進入だけを許し、`state.techs[player]` に `"Navigation"` を自動追加しない（前提カウント・VP・`TechUnlocked` は不変）。
2. **`validateStepMove` / `getAvailableMoves`**:
   - 通行可否判定を `graph.isPassable(toTile, state.config)` から `graph.isPassableFor(toTile, state.config, hasTech(state, unit.owner, "Navigation"))` へ変更する。
3. **`validateMeleeAttack` / `getAvailableAttacks`（落とし穴: `M4b-07`① / `P5-10`）**:
   - 航海技術を持つ敵部隊が海マスに居る場合、航海技術未解禁かつ `seaPassable = false` の攻撃側が近接撃破で海へ進入してしまうのを防ぐため、`validateMeleeAttack` で敵占有確認（`occupant` チェック）の**後**に:
     ```ts
     if (!graph.isPassableFor(targetTile, state.config, hasTech(state, unit.owner, "Navigation"))) {
       return reject("ImpassableTerrain", `マス ${targetTile} へ進入できない`)
     }
     ```
     を検証すること（空の海/山に対しては従来どおり `NoEnemyAtTarget` を返す順序を保つこと！）。
   - `getAvailableAttacks` も同様に `isPassableFor` を満たす隣接敵マスのみを返す。
4. **`validateBuildFacility`**:
   - `facility === "Defense" && state.config.defenseRequiresCombatTech && !hasTech(state, state.activePlayer, "Combat")` のときは `DefenseTechRequired` で拒否する。
   - 拒否優先順位の整合: 既存ユニット/手番/行動前/自領陸/既建設 checks と `F5` (`formal/f5_tech_ranged.qnt`) の事前条件を確認し、`DefenseTechRequired` は `InsufficientTreasury` より前（`FacilityAlreadyBuilt` の後など仕様上自然な位置）でチェックすること。
5. **`validateRangedAttack(state, unitId, targetTile)` + `getAvailableRangedTargets(state, unitId)`**:
   - `playingRejection(state)` → ユニット所有/生存チェック (`NotOwnUnit`, `UnitDefeated`) → `newlyRecruited` (`NewlyRecruited`) → 行動枠 (`!unit.actedThisTurn && state.remainingSlots < 1` → `NoActionSlot`)
   - 歩く前制約: `if (unit.actedThisTurn || unit.hasMovedThisTurn || unit.mp < state.config.moveLimit) return reject("MovedBeforeRangedAttack", ...)`
   - 戦闘技術制約: `if (state.config.rangedRequiresCombatTech && !hasTech(state, unit.owner, "Combat")) return reject("RangedTechRequired", ...)`
   - 対象マス検証:
     - `!graph.hasTile(targetTile)` → `InvalidTileId`
     - `!graph.isDistanceTwo(unit.pos, targetTile)` → `NotInRangedRange`（山越し・海越し可、`graph.isDistanceTwo` を使用）
     - `occupant === undefined` → `NoEnemyAtTarget`
     - `occupant.owner === unit.owner` → `FriendlyOccupied`
   - **重要（`M4b-07`①）**: 距離ちょうど 2 に居る敵部隊なら、敵が**海マス**に居ても攻撃側が `Navigation` 未解禁のまま長距離攻撃できる（進入しないため）。
6. **`validateUnlockTech(state, tech)`**:
   - `playingRejection(state)`
   - `!state.config.techEnabled` → `TechDisabled`
   - `hasTech(state, state.activePlayer, tech)` → `TechAlreadyUnlocked`
   - `tech === "Medieval"`: 先行 3 系統（`SPREADABLE_TECHS = ["Combat", "Navigation", "Domestic"]`）の取得数が `state.config.medievalRequiredTechs` 未満なら `TechPrerequisiteNotMet`
   - `state.science[state.activePlayer] < getTechCost(state.config, tech)` → `InsufficientScience`
   - **注意**: `UnlockTech` は行動枠 `0` なので `remainingSlots` はチェックしない。
7. **`validateAdditionalResearch(state)`**:
   - `playingRejection(state)`
   - `!state.config.techEnabled` → `TechDisabled`
   - `state.remainingSlots < 1` → `NoActionSlot`
   - `state.treasury[state.activePlayer] < state.config.additionalResearchCost` → `InsufficientTreasury`

### 1-5. 経済（`src/core/economy.ts`）と勝利・VP（`src/core/victory.ts`）
- `src/core/economy.ts`:
  - `stableTreasuryOf(tile, terrain, isConnected, config, hasDomesticTech = false)` と `stableScienceOf(tile, terrain, isConnected, config, hasDomesticTech = false)`:
    - `hasDomesticTech === true` かつ `tile.terrain === "Land"` のとき:
      - `tile.facilities.includes("Economic")` なら安定資金に `+config.domesticFacilityBonus`（接続でも飛地でも加算）。
      - `tile.facilities.includes("Science")` なら安定科学に `+config.domesticFacilityBonus`（接続でも飛地でも加算）。
    - 先着収入 `firstArrivalTreasuryOf` / `firstArrivalScienceOf` には**一切加算しない**（`C-03` 維持）。
  - `collectStableProduction` にオプション引数 `hasDomesticTech = false` を渡し、上記の通り計算する（既存 M3/M4a 呼び出しと後方互換）。
- `src/core/victory.ts`:
  - `VpExtras` に `readonly techs?: Readonly<Record<PlayerId, readonly TechId[]>>` を追加。
  - `computeVpBreakdown` の `techs: (extras?.techs?.[p].length ?? 0) * config.vpPerTech` を計算し、`total` に合算する（`M4b-07`②: `"Medieval"` も `state.techs[p]` に含まれ `vpPerTech` に計上される）。
  - `evaluateTurnLimitVp` にも `extras` 経由で `techs` が正しく渡ることを確認する。

### 1-6. 解決ロジック（`src/core/resolver.ts`）と エンジン（`src/core/engine.ts`）
1. **首都自動防衛ヘルパー**:
   - `grantCapitalDefenseIfEligible(tiles, player, capitalId)` を実装:
     - `tiles[capitalId]` が存在し `owner === player` かつ `!tiles[capitalId].facilities.includes("Defense")` の場合、`FACILITY_TYPES` の定義順（`["Economic", "Science", "Defense"]` に沿った順序）を保って `"Defense"` を追加し、`granted = true` を返す。既に設置済みまたは首都が敵領/中立なら無変更で `granted = false`。
2. **`resolveRangedAttack(state, unitId, targetTile)`**:
   - 先制ダメージ:
     - `hillBonus = attacker.pos === attacker.stationedAtTurnStart && graph.getLandFeature(attacker.pos) === "Hill" ? config.hillAttackBonus : 0`
     - `forestReduction = graph.getTerrain(targetTile) === "Land" && graph.getLandFeature(targetTile) === "Forest" ? config.forestDefenseReduction : 0`
     - `defenseReduction = state.tiles[targetTile].facilities.includes("Defense") ? config.defenseFacilityReduction : 0`
     - `firstStrikeDamage = Math.max(1, config.rangedAttackPower + hillBonus - forestReduction - defenseReduction)`（**クリティカルなし、rngState 不変**）
   - 攻撃側行動消費: `actedThisTurn = true, mp = 0, remainingSlots = slotsAfter(state, unitId)`（`hasMovedThisTurn` は false のまま・`visitedThisTurn` 不変、撃破時も進入せず、通行回数も増えない、首都占領も起きない）。
   - 長距離反撃:
     - 目標が生存（`defender.hp > firstStrikeDamage`）かつ `state.tiles[targetTile].facilities.includes("Defense")` のときのみ反撃発生:
       - `attackerForestReduction = graph.getTerrain(attacker.pos) === "Land" && graph.getLandFeature(attacker.pos) === "Forest" ? config.forestDefenseReduction : 0`
       - `attackerDefenseReduction = state.tiles[attacker.pos].facilities.includes("Defense") ? config.defenseFacilityReduction : 0`
       - `counterDamage = Math.max(1, config.rangedCounterPower - attackerForestReduction - attackerDefenseReduction)`
     - それ以外は `counterDamage = 0`。
   - 撃破時:
     - 防衛側死亡時は `removedUnit(defender, config)`、`defeatedEnemyCount[attacker.owner]++`、`UnitDefeated` (`cause: "RangedFirstStrike"`).
     - 反撃で攻撃側死亡時は `removedUnit(attacker, config)`、`defeatedEnemyCount[defender.owner]++`、`UnitDefeated` (`cause: "RangedCounter"`).
   - 補給再計算: `connectedTiles = supplyOf(state, state.tiles, units)`（撃破で補給線が開く/閉じるケースに対応）。
   - `RangedCombatResolved` イベントを仕様通りの全フィールドで発行する。
3. **`resolveUnlockTech(state, tech)`**:
   - 科学消費: `newScience = state.science[activePlayer] - getTechCost(config, tech)`
   - `techs`: `activePlayer` に `tech` を追加し、`TECH_IDS` 順で整列・重複なし。
   - `techFirstUnlockedTurn`: `state.techFirstUnlockedTurn[tech] === null` なら `state.turn` を記録（既記録なら維持）。
   - `Combat` 解禁時: 首都自動防衛ヘルパーを呼び、`capitalDefenseGranted` を得る。
   - `TechUnlocked` イベント発行。
   - `tech === "Medieval"` の場合: 即座に `ScienceVictory` で決着！
     - `winner = activePlayer === "A" ? "WinnerA" : "WinnerB"`
     - `victoryReason = "ScienceVictory"`, `status = "Finished"`, `phase = "GameOver"`, `remainingSlots = 0`, `maxSlotsThisTurn = 0`
     - `units = mapUnits(state.units, restUnit)`
     - `vpBreakdown = computeVpBreakdown(tiles, connectedTiles, state.treasury, state.defeatedEnemyCount, config, { science, exploredRuinsCount: state.exploredRuinsCount, techs })`
     - `GameEnded` イベントを発行する（`PlayerTurnEnded` は発行しない。決着後は一切の操作不可・凍結）。
4. **`resolveAdditionalResearch(state)`**:
   - `cost = config.additionalResearchCost`、`remainingSlots = state.remainingSlots - 1`、`newTreasury = state.treasury[activePlayer] - cost`
   - `roll = rollPercent(state.rngState, config.researchFumbleRatePercent)` を呼び、`rngState: roll.nextState` に更新する。
   - `isFumble = roll.hit`、`scienceGained = isFumble ? config.additionalResearchFumbleScience : config.additionalResearchSuccessScience`
   - `newScience = state.science[activePlayer] + scienceGained`
   - `AdditionalResearchCompleted` イベントを発行する。
5. **`resolveEndPlayerTurn(state)`**:
   - ④ 安定生産 `collectStableProduction` に `hasTech(state, activePlayer, "Domestic")` を渡す。
   - ③/⑥/⑦ `finish` および `evaluateTurnLimitVp` へ `techs: state.techs` を渡す。
   - ⑧ 決着しなかった後の手番交代（`PlayerTurnEnded` → `TurnAdvanced` の直後）:
     - `config.techEnabled === true` のとき、`SPREADABLE_TECHS` 順に各技術 `t` について:
       - `firstTurn = state.techFirstUnlockedTurn[t]`
       - `!nextTechs.includes(t) && firstTurn !== null && nextTurn >= firstTurn + config.techSpreadDelayTurns` なら `nextTechs` に追加（`TECH_IDS` 順）
       - `t === "Combat"` なら首都自動防衛ヘルパーを `nextPlayer` と `state.board.capitals[nextPlayer]` に対して呼び出し、`capitalDefenseGranted` を得る
       - `TechSpread` イベント（`player: nextPlayer`, `tech: t`, `firstUnlockedTurn: firstTurn`, `capitalDefenseGranted`）を `TurnAdvanced` と同じ `nextTurn` か手番終了ターン `turn` か確認すること！
         - **重要（`seq` / `turn` の確認）**: `EventLog` はコンストラクタの `turn`（旧プレイヤーの終了ターン）または `nextTurn` どちらを `TechSpread` に使うか `formal/f5_tech_ranged.qnt` の記述と `resolveEndPlayerTurn` の仕様を確認すること。`EventLog` は `TurnAdvanced` 自体も現在の `turn` で積んでいるため（540行目）、既存の `TurnAdvanced` と同じ `EventLog` で順番（`PlayerTurnEnded` → `TurnAdvanced` → `TechSpread`）に積むのか、`F5` と一致するかを必ずチェックしてレポートに明記すること。
     - `tiles` への `Combat` 伝播時の首都防衛付与と `turnAdvances ? resetHarvestedForNewTurn(...) : ...` の順序に注意し、自動付与した `Defense` 施設が消えないようにすること。
6. **`src/core/engine.ts` / `src/core/core.ts` / `src/core/index.ts`**:
   - `rangedAttackUnit`, `unlockTech`, `additionalResearch` 関数を公開し、`applyCommand` の `RangedAttack`, `UnlockTech`, `AdditionalResearch` ブランチを実体へ接続する。
   - Export 面（`core.ts` / `index.ts` 等）があれば新規公開関数も漏れなく再エクスポートする。

---

## 2. 検証要件
以下すべて終了コード `0` を確認し、実行コマンドと結果をレポートすること:
1. TDD Red フェーズの確認（`tests/unit/core-m4b-resolver.test.ts` 作成直後の失敗ログ概要をレポートに記載）
2. `npm run typecheck`
3. `npm test`
4. `npm run mbt:fresh`
5. `npm run mbt:f4:fresh`
6. `npm run build`
7. `git diff --name-only formal/` が空であること、`tests/regressions/itf/` に `.gitkeep` 以外のファイルがないこと

---

## 3. 成果物・引き継ぎ
- 実装結果を `docs/handoffs/tasks/M4b-T02b-report.md` に簡潔に記録すること（Red→Green 経緯、修正ファイル、互換切替箇所、`TechSpread` イベント `turn`/順序の扱い、`M4b-T02c` への引き継ぎ）。
- 実装・レポートを日本語メッセージでコミットすること（追加・更新テスト名一覧を含む、バッククォート禁止）。
