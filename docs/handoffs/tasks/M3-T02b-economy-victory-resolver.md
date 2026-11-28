# タスク指示書 M3-T02b: TS 純粋コア経済・回復・経済勝利・VP決着・解決パイプライン統合

- 対象リポジトリ: `/Users/aoitan/workspace/100apps/10-turn-4x`
- ブランチ: `main`
- 担当モデル: **Claude Code（Opus 5.5）**
- 前提: `M3-T02a`（`types.ts`, `ruleset.ts`, `events.ts`, `map-graph.ts` `grid7x7_hex`, `supply.ts`）が `main` にコミット済みであること。
- 参照設計・契約:
  - `docs/m3-supply-economy-plan.md`
  - `docs/decisions/decision-log.md` §7（`M3-01`〜`M3-05`）
  - `formal/f3_economy_turn.qnt`
  - `src/core/{types,ruleset,events,supply,victory,validation,resolver,engine}.ts`

---

## 開発規約（厳守）

1. **TDD 順守**: 失敗テスト先行（Red）→ 最小実装（Green）→ リファクタ。
2. **日本語コミット規約**: 日本語メッセージ、**バッククォート（`）禁止**、追加・更新したテスト列挙。
3. **純粋境界厳守**: `src/core/` に DOM / Web API / 乱数 / 時刻 / IO を入れない。`freezeState` で戻り値すべてを `Object.freeze` 凍結すること。
4. **M3 スコープ厳守**: 施設・徴兵・研究・地形バフ戦闘効果・クリティカル・長距離・霧・AI を入れない。

---

## 作業内容

### 1. `EngineState` と初期状態の拡張（`src/core/validation.ts`, `src/core/engine.ts`）
`EngineState` に M3 状態を追加・維持する：
- `readonly treasury: Readonly<Record<PlayerId, number>>`（`createInitialState` で `{ A: config.initialTreasury, B: config.initialTreasury }`）
- `readonly connectedTiles: Readonly<Record<PlayerId, readonly TileId[]>>`（`createInitialState` で `recomputeAllSupply` 計算済み）
- `readonly defeatedEnemyCount: Readonly<Record<PlayerId, number>>`（初期 `{ A: 0, B: 0 }`。相手部隊撃破時に増やす：先制撃破も反撃撃破も当該攻撃/反撃の勝者側の撃破数に加算）
- `readonly vpBreakdown: Readonly<Record<PlayerId, VpBreakdown>> | null`（進行中 `null`、決着時または参照時計算と整合。特に 10T VP 決着時は必携、その他決着でも算出または `null`/算出統一を明記して統一すること → **決着時は常に `vpBreakdown` を保持し、`GameEnded` にも載せる** 方が UI 表示・MBT 検証で一貫して明快。あるいは `computeVpBreakdown` を公開純粋関数にし、`vpBreakdown` を `EngineState` に保持するか `GameEnded` と整合させること）。
- 各 `TileState` の `harvestedThisTurn` は初期値 `false`。

### 2. `src/core/economy.ts`（新規モジュール）
`M3-02`・`M3-03`・`M3-05` に従う純粋関数群：
- `grantFirstArrivalIncome`: `captureStations` で新たに領有した陸マスかつ `!tile.harvestedThisTurn` であれば、`harvestedThisTurn = true`、手番勢力資金 `+config.firstArrivalIncome`、`FirstArrivalIncomeGranted` イベント記録。
- `collectStableProduction(tiles, connectedTiles, activePlayer, treasury, config, log)`:
  - `activePlayer` が所有する陸マス（`terrain === "Land"`）のうち `!tile.harvestedThisTurn` なマスを対象に、昇順 `TileId` で分類:
    - `connectedTiles[activePlayer]` に含まれる → `connectedTileIds` に追加、単価 `config.connectedIncome`
    - 含まれない（飛び地） → `enclaveTileIds` に追加、単価 `config.enclaveIncome`
  - **重要（`M3-02` / `P-07` 確定解釈）**: 安定生産を受けたマスも `harvestedThisTurn = true` に更新し、同一ターン後半（`A` → `B` 奪取時）の二重収穫を防ぐ。
  - `totalAmount > 0`（または毎回安定生産精算時、どちらをイベント出力仕様にするか明記：推奨は「対象マスまたは収入がある場合、または手番末ごとに記録」→ `StableProductionCollected` が毎手番末に出るか `totalAmount > 0` 時のみにするかは `f3_economy_turn.qnt` / `messages.ts` と整合させて明確に定義すること。`connectedCount + enclaveCount > 0` で `StableProductionCollected` を出すと 0 収入でも内訳が分かる、または `totalAmount > 0` 時のみ出すか明記する。推奨: `totalAmount > 0` のとき記録、かつ `connectedTileIds`/`enclaveTileIds` に内訳を保持）。
- `applyAutoHeal(units, tiles, connectedTiles, activePlayer, config, log)`:
  - `activePlayer` の生存部隊（`isAlive(unit)`）で、`unit.pos` が `connectedTiles[activePlayer]` に含まれ（当然陸自領）、かつ `unit.hp < config.initialHp` なら、`nextHp = Math.min(config.initialHp, unit.hp + config.healAmount)`（回復量 `nextHp - unit.hp`）とし、`UnitAutoHealed` を記録。
- `resetHarvestedForNewTurn(tiles)`: `activePlayer === "B"` の手番終了で次ターンへ進む際に全タイルの `harvestedThisTurn = false` へ戻す。

### 3. `src/core/victory.ts`（正式勝敗判定・VP計算）
`M3-05` に基づき、暫定 `"TimeUp"` を廃止して正式決着へ統一（`types.ts` の `Winner` / `VictoryReason` からも `"TimeUp"` を外すか整備し、既存テストの `"TimeUp"` 参照を新仕様へ更新）：
- `evaluateCapitalFall(tiles, capitals)`: A・B 両首都陥落 → `"Draw"` (`victoryReason: "Draw"`)、B 首都陥落 → `"WinnerA"` (`"CapitalFall"`)、A 首都陥落 → `"WinnerB"` (`"CapitalFall"`)。
- `evaluateEconomicVictory(connectedTiles, treasury, config)`:
  - `aMet = connectedTiles.A.length >= config.economicVictoryTiles && treasury.A >= config.economicVictoryTreasury`
  - `bMet = connectedTiles.B.length >= config.economicVictoryTiles && treasury.B >= config.economicVictoryTreasury`
  - 両方 `true` → `Winner: "Draw"`, `VictoryReason: "Draw"`（`D-06`）。片方のみ → `"WinnerA"` / `"WinnerB"`, `"EconomicVictory"`。
- `computeVpBreakdown(tiles, connectedTiles, treasury, defeatedEnemyCount, config)`:
  - `connectedCount * vpPerConnectedTile`, `enclaveCount * vpPerEnclaveTile`, `treasury * vpPerTreasury`, `defeated * vpPerDefeat`, `total = 合計`。
- `evaluateTurnLimitVp(tiles, connectedTiles, treasury, defeatedEnemyCount, activePlayer, turn, config)`:
  - `activePlayer === "B" && turn >= config.maxTurns` のとき判定：
    1. `vpBreakdown.A.total !== vpBreakdown.B.total` → 多い側（`"VpVictory"`）
    2. 同点 → `connectedTiles.A.length !== connectedTiles.B.length` → 多い側（`"VpVictory"`）
    3. 同点 → `treasury.A !== treasury.B` → 多い側（`"VpVictory"`）
    4. 完全同点 → `"Draw"` (`victoryReason: "Draw"`)。

### 4. `src/core/resolver.ts` 統合（`M3-04`, `M3-05` 厳守）
- **`resolveStepMove`**: 移動後の状態で `recomputeAllSupply` を再計算して `connectedTiles` を更新する（敵部隊遮断・道路化による接続変化が即座に反映される）。
- **`resolveMeleeAttack`**:
  - 撃破が起きた場合（先制で防衛側撃破、または反撃で攻撃側撃破）、倒した側（`attacker` または `defender` の `owner`）の `defeatedEnemyCount` を `+1` する。
  - 攻撃解決後の状態で `recomputeAllSupply` を再計算して `connectedTiles` を更新する（敵撃破進入／敵部隊消滅による遮断解除を即反映）。
- **`resolveEndPlayerTurn`**（厳密な 8 段階順序）：
  1. `captureStations`：滞在陸マスの領有確定＋`!harvestedThisTurn` なら `harvestedThisTurn = true`・`treasury[activePlayer] += firstArrivalIncome`（`FirstArrivalIncomeGranted`）。
  2. `recomputeAllSupply`：両勢力の `connectedTiles` を再計算。
  3. `evaluateCapitalFall`：決着なら `PlayerTurnEnded` → `GameEnded` → `phase = "GameOver"`, `remainingSlots = 0`, 全生存部隊 `restUnit` で即終了（④安定生産・⑤自動回復を行わない！）。
  4. `collectStableProduction`：`activePlayer` の未収穫自国陸マスへ安定生産加算＆`harvestedThisTurn = true`。
  5. `applyAutoHeal`：`activePlayer` の `connectedTiles[activePlayer]` 上にいる負傷部隊を `+healAmount`（上限 `initialHp`）回復。
  6. `evaluateEconomicVictory`：経済勝利（両者同時は `Draw`）判定。決着なら `PlayerTurnEnded` → `GameEnded` → `Finished`（B 手番末でもターン進行・`harvestedThisTurn` リセットはしない）。
  7. `evaluateTurnLimitVp`：B 手番かつ `turn >= maxTurns` なら正式 VP 決着。`PlayerTurnEnded` → `GameEnded` → `Finished`。
  8. 未決着：`PlayerTurnEnded` → `TurnAdvanced`、A 終了なら `activePlayer = "B"`, `turn` 据え置き；B 終了なら `activePlayer = "A"`, `turn = turn + 1`, `resetHarvestedForNewTurn`。両ケースとも次手番部隊 `startUnit`・現手番部隊 `restUnit`。`connectedTiles` は最終状態に合致。
  - ※注意：`events` の並び順はテスト・UI で分かりやすい論理順（`TilesCapturedAtTurnEnd` / `FirstArrivalIncomeGranted` → `StableProductionCollected` → `UnitAutoHealed` → `PlayerTurnEnded` → `GameEnded` or `TurnAdvanced`）とする。

### 5. 既存テスト整合と TDD テスト追加
- `tests/unit/core-t02*.test.ts` や `web-*`, `tests/mbt/` 等のうち `"TimeUp"` や `EngineState` 必須フィールド追加に影響する箇所があれば、M3 仕様に合わせて正確に更新する（暫定の `"TimeUp"` に頼っていたテストは `VpVictory` / `Draw` へ更新、また既存 `core-t02` で `initialTreasury` 等を壊さないよう確認）。※もし `tests/mbt/` が旧 F1 35/142 テストのまま一時的に `EngineState` 新項目や `"TimeUp"` 除去でコンパイルエラーになる場合は、`tests/mbt/` がビルド・通過できるよう最小整合（`state-projection.ts` / `replay-runner.ts` で F1 射影が M3 フィールド追加後も既存 F1 テストとして通るように調整するか、`M3-T03` まで型エラーなしにすること。`npm run typecheck && npm run quint:check && npm test && npm run mbt:fresh` をすべて exit 0 で保つこと！）。
- 新規・拡充テストで M3-05 8段階全順序・`D-04`/`P-06`/`P-07`・回復条件（接続vs飛地vs海vs満タン）・経済勝利・同時経済勝利 `Draw`・10T VP 全項目とタイブレーク 3 段・首都陥落時の生産/回復スキップを網羅。
- 日本語コミット（バッククォート禁止、追加テスト列挙）で `main` にコミットすること。
