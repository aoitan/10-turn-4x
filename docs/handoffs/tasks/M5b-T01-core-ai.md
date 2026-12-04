# タスク定義書: M5b-T01 — TS コア決定論ヒューリスティック AI と非チート検証（TDD 厳守）

- **親ベースライン**: `d32f92a`（`M5b` Step 0 計画・決定事項コミット）
- **担当**: Claude Code（Opus 5.5 / `--model opus`）
- **主参照資料**:
  - [`docs/m5b-ai-plan.md`](../../m5b-ai-plan.md)
  - [`docs/decisions/decision-log.md`](../../decisions/decision-log.md)（§11 `M5b-01`〜`M5b-06`）
  - [`src/core/observation.ts`](../../../src/core/observation.ts)（`PlayerObservation`, `projectObservation`）
  - [`src/core/engine.ts`](../../../src/core/engine.ts)（コマンドファサード、`applyCommand`, `endPlayerTurn`）
  - [`src/core/ruleset.ts`](../../../src/core/ruleset.ts)・[`src/core/types.ts`](../../../src/core/types.ts)

---

## 0. 絶対に守る制約
1. **形式モデル不変**: `formal/` 配下全 18 本の `.qnt` は一切変更しない。
2. **`PlayerObservation` 契約維持**: `src/core/observation.ts` の `PlayerObservation` / `projectObservation` 既存契約（`M5a` / `F6` MBT 照合対象）は変更しない。
3. **非チート・依存分離**:
   - `src/core/ai.ts` は `EngineState`・`MapGraph`・`validation.ts`・`resolver.ts` をインポート・参照しない（`import` 禁止を単体テストで静的検証する）。
   - `src/core/` 純粋性（`Math.random` / `crypto` / `Date` / DOM / IO / `src/web` 逆依存ゼロ）を維持する。
4. **TDD（Red → Green → Refactor）**: `tests/unit/core-m5b-ai.test.ts` と `tests/unit/core-m5b-ai-property.test.ts` を先に書いて Red を確認してから本体を実装し、Green・整理まで行うこと。
5. **回帰フォルダ・非バッククォート原則**: `tests/regressions/itf/` に `.gitkeep` 以外のファイルを残さない。コミットメッセージは日本語、バッククォート禁止、追加・更新したテスト名一覧を記載する。

---

## 1. 実装仕様

### 1-1. AI 型定義と決定論ヒューリスティック AI（`src/core/ai.ts`）
1. **プロファイル・定数・型**:
   - `AI_PROFILES = ["balanced", "aggressive", "science"] as const`、`AiProfile = (typeof AI_PROFILES)[number]`
   - `AiCommand = UnitCommand | { readonly kind: "EndPlayerTurn" }`
   - `AiOwnUnitDetail`: `{ readonly id: UnitId; readonly pos: TileId; readonly hp: number; readonly mp: number; readonly actedThisTurn: boolean; readonly hasMovedThisTurn: boolean; readonly visitedThisTurn: readonly TileId[]; readonly stationedAtTurnStart: TileId; readonly newlyRecruited: boolean }`
   - `AiBoardTopology`: 地形・特徴を一切持たない静的位相グラフ `{ readonly boardId: BoardId; readonly tileIds: readonly TileId[]; readonly neighborsByTile: Readonly<Record<TileId, readonly TileId[]>>; readonly capitals: Readonly<Record<PlayerId, TileId>> }`（および公開トポロジ構築ヘルパ）
   - `AiDecisionContext`: `{ readonly player: PlayerId; readonly observation: PlayerObservation; readonly ownUnits: Readonly<Record<UnitId, AiOwnUnitDetail>>; readonly topology: AiBoardTopology; readonly config: RuleConfig; readonly blockedUnexploredTiles?: readonly TileId[] }`
   - `AiDecision`: `{ readonly command: AiCommand; readonly score: number; readonly reason: string; readonly profile: AiProfile }`
2. **観測ベースの候補列挙と決定論評価（`decideAiCommand(context, profile = "balanced")`）**:
   - 乱数ゼロ。同入力に対し常に同一 `AiDecision` を返す。
   - **前提チェック**: `observation.status === "Finished"` または `observation.activePlayer !== player` または `(observation.remainingSlots ?? 0) <= 0` なら？（注: `remainingSlots === 0` でも行動枠 0 で打てる `UnlockTech`、および移動力残ありの移動済み自軍ユニットによる 2 歩目 `StepMove`・`MeleeAttack` は打てるので落とさず評価し、合法候補がない場合のみ `{ kind: "EndPlayerTurn" }` を返す）。
   - **合法性事前フィルタ（観測可能なルール範囲）**:
     - `UnlockTech`: 行動枠不要。未解禁かつ前提（`Medieval` は事前 2 系統）を満たし、観測自分の `science >= techCost`。`Medieval` が取れるなら最優先級の即時科学勝利候補！
     - `MeleeAttack`: `!unit.newlyRecruited && !unit.actedThisTurn && unit.mp > 0`（または `mp > 0 && !actedThisTurn`）、かつ隣接マスに観測上の敵部隊がいる場合。近接ダメージ概算（自軍移動元の見えている丘ボーナス、敵マスの見えている森/防衛施設軽減を考慮。非 `Visible` マスは不明扱いで概算）。敵を倒して進入で敵首都を取れるなら最高優先、有利撃破（反撃死回避・相手首都奪取・防衛施設破壊）を高得点。
     - `RangedAttack`: 自分が `Combat` 解禁済み、`!unit.newlyRecruited && !unit.actedThisTurn && !unit.hasMovedThisTurn`、距離ちょうど 2（`topology` の最短距離 2）に観測敵部隊がいる場合。歩いた後や見方隣接外でなく射程条件を満たす候補を評価。
     - `BuildFacility`: `!unit.newlyRecruited && !unit.actedThisTurn && !unit.hasMovedThisTurn`、自軍ユニットの現在マスが自軍領有の陸マス（`observation.tiles[pos]` の `terrain === "Land"` かつ `snapshot?.owner === player`）、`snapshot.facilities` に同種なし、観測自分の `treasury >= getFacilityCost(...)`、`Defense` は `Combat` 解禁必須、かつ行動枠が新規消費可能（`hasMovedThisTurn` が false かつ未行動のユニットは施設建設時に 1 枠消費するため `remainingSlots > 0`）。
     - `Recruit`: `remainingSlots > 0`、自軍ユニット数上限と関係なく `treasury >= config.recruitCost`、`config.maxUnitsPerPlayer` があれば確認（実際には `src/core/validation.ts` の徴兵上限・首都/接続自国領隣接空き候補に従う。観測上の配置可能候補が 1 つも無い場合は不発になることも踏まえ、満杯時は通常控えめ評価、部隊不足かつ空き候補ありなら高評価。空き候補 `targetTile` 指定または省略）。
     - `AdditionalResearch`: `remainingSlots > 0`、`treasury >= config.additionalResearchCost`、全技術解禁済みでなければ評価。
     - `StepMove`: `!unit.newlyRecruited && !unit.actedThisTurn && unit.mp > 0`、隣接マス `to` について:
       - `!visitedThisTurn.includes(to)`（同一ターン往復禁止）
       - 観測上の味方部隊・敵部隊が `to` に居ない（敵部隊が居るマスへは `MeleeAttack`、移動では入れない）
       - `blockedUnexploredTiles` に `to` が含まれない
       - 既知（`Explored` または `Visible`）であれば通行可能（`Land`、または `Sea && (config.seaPassable || hasTech(observation.techs[player], "Navigation"))`）であること（`Mountain` は除外）。`Unexplored` は候補に残し（未探索開拓の価値を与え、プロファイルで重み付け）、もし実実行で `ImpassableTerrain` ならランナー側が記憶して次手を選び直す！
       - **移動先スコア考慮**: 未探索の隣接開拓、遺跡未探索マス・資源マスへの進出、敵首都への接近（BFS 最短距離短縮）、手番終了時の首都・接続領土防衛（自軍首都が敵 1 歩内に晒されている場合の帰還・迎撃）、すでに `remainingSlots === 0` でも移動済み部隊に残り 1MP が残っていれば無料で歩ける点（`hasMovedThisTurn === true` のユニットは追加入枠消費ゼロ）を評価！
     - `EndPlayerTurn`: 常に合法な手番終了候補（ただし即時勝利や明らかな無料行動・有益行動がある場合はそれらより低い基準スコアとし、無駄打ちや損害確定のみの悪手しかない場合は手番終了を選べるようにする）。
   - **確定的タイブレーク**: スコアが完全同値なら、明確な決定順（例: コマンド種別優先順位 → `unitId` → `toTile` / `targetTile` → `facility` → `tech`）で一意に 1 手を選ぶこと。
3. **プロファイル間の戦略差**:
   - 同局面または代表盤面で `balanced`・`aggressive`・`science` がそれぞれ異なる意図的な判断（例: `aggressive` は戦闘・前進・徴兵を重く見、`science` は技術解禁・科学施設・追加研究・資源/遺跡を重く見る）を示すこと。

### 1-2. 観測射影コンテキスト構築＆手番実行ランナー（`src/core/ai-runner.ts`）
1. `MAX_AI_STEPS_PER_TURN = 64`
2. `buildTopology(board: BoardPreset): AiBoardTopology`（`board.graph.terrain` / `landFeatures` を一切コピーしない）
3. `buildAiDecisionContext(state: EngineState, player = state.activePlayer, blockedUnexploredTiles = []): AiDecisionContext`:
   - `projectObservation(state, player)` を呼び出し、生きている自軍部隊のみ `ownUnits` へ詰め、他勢力の内部情報・未探索タイル情報・`MapGraph` を渡さない。
4. `stepAiPlayer(state: EngineState, options?: { profile?: AiProfile; blockedUnexploredTiles?: readonly TileId[] }): AiStepOutcome`:
   - 進行中・該当手番でない場合は `{ advanced: false, state, events: [], decision: null, blockedUnexploredTiles }` を返す。
   - `decideAiCommand(context, profile)` を実行。
   - コマンドを `applyCommand` / `endPlayerTurn` で適用:
     - もし `StepMove` が `ImpassableTerrain` で拒否された場合、`blockedUnexploredTiles` に `toTile` を追記し、安全リトライループ（最大タイル数回以内）で別候補を再選択・適用する（`UnlockTech("Navigation")` 成功時は海を通行可能化するため `blockedUnexploredTiles` をクリア）。
     - 万一その他の予期せぬ拒否に当たった場合も停止保証のため `endPlayerTurn(state)` へフォールバックする。
5. `runAiTurn(state: EngineState, options?: { profile?: AiProfile; maxSteps?: number }): AiTurnOutcome`:
   - 手番が交代するか `status === "Finished"` になるか `MAX_AI_STEPS_PER_TURN` に達するまで `stepAiPlayer` を反復し、全発生イベントと実行ステップ一覧を返す（上限到達で手番が残っていれば強制的に `endPlayerTurn` で締めて無限ループを防ぐ）。
6. `simulateAiMatch(options: { boardId?: BoardId; config?: Partial<RuleConfig>; profiles?: Partial<Record<PlayerId, AiProfile>>; maxTotalSteps?: number })`:
   - AI vs AI 対局を終局（または `maxTotalSteps`）まで実行し、最終状態・手数・全イベントを返す（テスト・バランス確認用）。
7. `src/core/engine.ts` から M5b 公開型・関数（`AI_PROFILES`, `MAX_AI_STEPS_PER_TURN`, `decideAiCommand`, `buildTopology`, `buildAiDecisionContext`, `stepAiPlayer`, `runAiTurn`, `simulateAiMatch` 等）を再エクスポートする。

---

## 2. テスト要件（TDD 厳守）
1. **`tests/unit/core-m5b-ai.test.ts`**（単体テスト・境界・プロファイル差）:
   - 非チート静的検証: `src/core/ai.ts` が `EngineState` / `MapGraph` / `validation` / `resolver` をインポートしていないこと、`AiBoardTopology` に `terrain` や `landFeatures` が含まれないこと
   - 決定論検証: 同一コンテキストで常にバイト同一の `AiDecision` を返すこと
   - 戦術判断: `Medieval` 即時科学勝利、敵首都直前/空首都への撃破/占領移動、有利近接/長距離攻撃（`攻` / `射`）、未探索マスの移動開拓、行動枠 0 時の移動済みユニット 2 歩目・技術解禁継続、徴兵/施設建設/追加研究判断
   - 3 プロファイル（`balanced` / `aggressive` / `science`）が代表局面で異なる意図ある選択をすること
   - 停止性と未探索拒否回復: 未探索隣接マスが山/未解禁海で `ImpassableTerrain` になった場合も `stepAiPlayer` が `blockedUnexploredTiles` に記録して別候補へ進み、`Navigation` 解禁後は海候補を再解放すること、全異常拒否時も `EndPlayerTurn` で停滞せず `MAX_AI_STEPS_PER_TURN` で確実に終端すること
   - `simulateAiMatch` で `grid4x5_hex`・`grid7x7_hex`（霧 ON/OFF）の全 3×3 プロファイル組合せが 10 ターン以内に例外なく合法完了すること
2. **`tests/unit/core-m5b-ai-property.test.ts`**（`fast-check` プロパティテスト）:
   - **AI 情報非干渉**: 任意の初期/進行中局面で、観測者の視界外タイル（未探索マスの地形・特徴・施設・通行・敵位置、探索済みマスの真状態）、観測外敵ユニット（2 歩以上遠方・`hp === 0`）、視界外新兵の `newlyRecruited`、相手資金/科学/接続/遺跡、他勢力の非公開状態を書き換えても、`buildAiDecisionContext` および `decideAiCommand` の結果が完全一致すること（＋視界内変化で判断が変わる正対照テスト）
   - **合法性・不変条件**: ランダム盤面・プロファイル・初期シードでの対局全手で不正状態・無限ループが起きないこと
3. **`tests/unit/core-purity.test.ts`**:
   - `ai.ts`・`ai-runner.ts` が禁止 API（`Math.random`, `crypto`, `Date`, DOM, IO, `src/web`）を使わないこと、かつ `ai.ts` が `EngineState` / `MapGraph` を参照しないことを確認するテストを追加。

---

## 3. 検証要件・報告
1. `shasum -a 256 formal/*.qnt formal/witnesses/*.qnt`（18 本無変更）
2. `npm run typecheck`
3. `npm test`（`pretest` 含む全件合格）
4. `npm run build`
5. `tests/regressions/itf/` が `.gitkeep` のみ確認
6. `docs/handoffs/tasks/M5b-T01-report.md` を作成し、日本語（バッククォート禁止・追加/更新テスト名一覧記載）でコミットする。
