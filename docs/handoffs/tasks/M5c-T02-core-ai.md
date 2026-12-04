# タスク定義書: M5c-T02 — TS コア・選択式報酬フレームワーク・観測射影秘匿・AI フック・非干渉検証（TDD 厳守）

- **親ベースライン**: `m5c` `M5c-T01` 完了コミット（`3135de7`）
- **担当**: Claude Code（Opus 5.5 / `--model opus`）
- **主参照資料**:
  - `docs/m5c-ruins-choice-plan.md`
  - `docs/decisions/decision-log.md`（§12 `M5c-01`〜`M5c-06`）
  - `formal/f7_ruins_choice.qnt` & `docs/handoffs/tasks/M5c-T01-report.md`（特に §5 引き継ぎ事項）
  - `src/core/{types,ruleset,rng,events,validation,resolver,engine,observation,ai,ai-runner}.ts`
  - `src/web/messages.ts`（`COMMAND_REJECTION_REASONS` / `GameEvent` の網羅のみ最小追加）

---

## 0. 絶対に守る制約
1. **形式モデル不変**: `formal/` 配下全 20 本の `.qnt`（既存 18 本 + M5c-T01 の `f7` 2 本）は一切変更しない。
2. **TDD（Red → Green → Refactor）厳守**: `tests/unit/core-m5c-ruins-choice.test.ts` と `tests/unit/core-m5c-property.test.ts` を**先に書いて Red を確認**してから本体実装に入ること。
3. **非チート・依存分離・純粋性**:
   - `src/core/ai.ts` は引き続き `EngineState`・`MapGraph`・`validation.ts`・`resolver.ts`・`map-graph.ts`・`engine.ts`・`ai-runner.ts` をインポート・参照しない（`tests/unit/core-purity.test.ts` に `ruins.ts` 検査と `ai.ts` 非依存検査を追加・維持）。
   - `src/core/` 全体で `Math.random` / `crypto` / `Date` / DOM / IO / `src/web` 逆依存ゼロ。
4. **バランス・乱数完全不変**:
   - `pool.length <= count`（今回の候補 1 種・`ruinsCandidateCount: 1`）では `state.rngState` を **1 ビットも消費しない**。
   - 今回候補（`classic_ruins_cache`）は `{ treasury: config.ruinsExploreTreasury, science: config.ruinsExploreScience }` と同値にし、10T 経済・科学・行動枠閾値の既存バランスを変えない。
5. **非バッククォート原則・日本語コミット**: コミットメッセージは日本語、バッククォート禁止、追加・更新したテスト名一覧を記載する。`tests/regressions/itf/` に `.gitkeep` 以外のファイルを残さない。

---

## 1. 実装仕様

### 1-1. 型・設定・イベント・純粋報酬モジュール
1. **`src/core/types.ts`**:
   - `Phase = "PlayerTurn" | "RuinsRewardChoice" | "GameOver"`
   - `RuinsRewardEffects`: `{ readonly treasury?: number; readonly science?: number; readonly heal?: number }`
   - `RuinsRewardOption`: `{ readonly id: string; readonly label: string; readonly effects: RuinsRewardEffects; readonly tags?: readonly string[]; readonly tier?: number }`
   - `PendingRuinsChoice`: `{ readonly unitId: UnitId; readonly tileId: TileId; readonly candidates: readonly RuinsRewardOption[] }`
   - `UnitCommand` に `| { readonly kind: "ChooseRuinsReward"; readonly choiceIndex: number }` を追加。
   - `COMMAND_REJECTION_REASONS` に `"InvalidRuinsChoice"` を追加。
2. **`src/core/ruleset.ts`**:
   - `RuleConfig` に以下を追加:
     - `readonly ruinsChoiceEnabled: boolean`
     - `readonly ruinsCandidateCount: number`（正整数検証 `>= 1`）
   - `M4A_RULE_CONFIG`: `ruinsChoiceEnabled: false, ruinsCandidateCount: 1`（`M3_RULE_CONFIG`, `M4B_RULE_CONFIG` も継承で `false`）
   - **`M5A_RULE_CONFIG` 新設**: `{ ...M4B_RULE_CONFIG, fogEnabled: true, ruinsChoiceEnabled: false, ruinsCandidateCount: 1 }`（F6 / M5a 後方互換基準）
   - **`DEFAULT_RULE_CONFIG` 更新**: `{ ...M5A_RULE_CONFIG, ruinsChoiceEnabled: true, ruinsCandidateCount: 1 }`
3. **`src/core/ruins.ts`（新設・純粋関数モジュール）**:
   - `CLASSIC_RUINS_OPTION_ID = "classic_ruins_cache"`
   - `getRuinsRewardPool(config: Pick<RuleConfig, "ruinsExploreTreasury" | "ruinsExploreScience">): readonly RuinsRewardOption[]`（今回の 1 種プール返却）
   - `drawRuinsCandidates(pool: readonly RuinsRewardOption[], count: number, rngState: number): { readonly candidates: readonly RuinsRewardOption[]; readonly nextRngState: number }`:
     - `pool.length <= count` のときは `rngState` を進めず `{ candidates: pool.slice(0, count), nextRngState: rngState }` を返す。
     - `pool.length > count` のときは `nextRngUint32`（Mulberry32）のみで重複なしに `count` 件を抽選し、`nextRngState` を返す。
   - `applyRuinsRewardOption(...)`: `treasury`, `science`, （将来拡張用）生存対象ユニットへの `heal`（上限 `config.initialHp`）を純粋適用して新状態片・適用済効果値を返す。
4. **`src/core/events.ts`**:
   - `RuinsRewardOfferedEvent`: `{ kind: "RuinsRewardOffered", player: PlayerId, tileId: TileId, unitId: UnitId, candidates: readonly RuinsRewardOption[] }`
   - `RuinsExploredEvent`: 既存互換を保ちつつ任意フィールド `readonly rewardId?: string`（`RuinsRewardOption.id`）を追加。
   - `GAME_EVENT_KINDS` に `"RuinsRewardOffered"` を追加。

### 1-2. 検証・解決・ファサード（`M5c-01` / `M5c-T01` 引き継ぎ整合）
1. **`src/core/validation.ts`**:
   - `EngineState` に `readonly pendingRuinsChoices: readonly PendingRuinsChoice[]` を追加。
   - `playingRejection(state)`: `isFinished` → `"GameFinished"`、`state.phase !== "PlayerTurn"` → `"WrongPhase"`（つまり `"RuinsRewardChoice"` 中の移動・近接/長距離攻撃・建設・徴兵・技術解禁・追加研究・`EndPlayerTurn` はすべて `"WrongPhase"` で拒否される）。
   - `validateChooseRuinsReward(state, choiceIndex)`:
     - `isFinished(state)` → `"GameFinished"`
     - `state.phase !== "RuinsRewardChoice"` → `"WrongPhase"`
     - `state.pendingRuinsChoices.length === 0` や `!Number.isInteger(choiceIndex)` や範囲外（`< 0` or `>= head.candidates.length`）→ `"InvalidRuinsChoice"`
2. **`src/core/resolver.ts` & `src/core/engine.ts`**:
   - `createInitialState`: `pendingRuinsChoices: Object.freeze([])` で初期化。
   - `resolveEndPlayerTurn(state)`:
     - ① 領有確定（`captureStations`、`sortedUnitIds` 昇順）を実行。未探索遺跡（`prev.feature === "Ruins" && !prev.ruinsExplored`）を初回領有したとき:
       - `config.ruinsChoiceEnabled === false`: 従来どおり即座に `ruinsExplored: true`, `exploredRuinsCount + 1`, 報酬加算, `RuinsExplored` イベント発行。
       - `config.ruinsChoiceEnabled === true`: その時点では `ruinsExplored` を `false` のまま保ち（報酬も `exploredRuinsCount` も未加算）、先着収入・防衛施設破壊は適用した上で、`drawRuinsCandidates` により候補配列を生成して `pendingRuinsChoices` キューへ `{ unitId, tileId, candidates }` を積み、`RuinsRewardOffered` イベントを発行する。
     - ① 終了時点で `pendingRuinsChoices.length > 0` の場合:
       - **② 補給再計算・③ 首都陥落・④〜⑧ を保留**し、`phase: "RuinsRewardChoice"`, `tiles: captured.tiles`, `treasury: captured.treasury`, `science: captured.science`, `rngState: nextRngState`, `pendingRuinsChoices: freezeQueue`, `nextSeq: log.nextSeq` をコミットして返す（`remainingSlots`, `connectedTiles`, `activePlayer`, `turn` は変更しない！ `M5c-T01-report.md` §5 と一致）。
     - `pendingRuinsChoices` が空なら、共通ヘルパ `finalizeEndPlayerTurn(state, captured, log)` で ②〜⑧（補給→首都陥落→生産→回復→経済勝利→ターン末 VP→手番交代＋伝播）を実行する。
   - `resolveChooseRuinsReward(state, choiceIndex)`:
     - `remainingSlots` は一切変更しない（0 枠消費）。
     - 先頭 `head = state.pendingRuinsChoices[0]` の `tileId` について、`ruinsExplored: true`, `exploredRuinsCount[activePlayer] + 1`, `option` 効果適用、`RuinsExplored`（`rewardId: option.id`）発行。
     - 残り `rest = state.pendingRuinsChoices.slice(1)` が 1 件以上あれば、`phase: "RuinsRewardChoice"` のまま `pendingRuinsChoices: rest` をコミットして返す。
     - `rest.length === 0` の瞬間に `finalizeEndPlayerTurn(...)` を呼び出して ②〜⑧ を完遂し、`phase` を `"PlayerTurn"` または `"GameOver"` に戻す（`pendingRuinsChoices: []`）。
   - `src/core/engine.ts`:
     - `chooseRuinsReward(state, choiceIndex)` を追加し、`applyCommand` で `case "ChooseRuinsReward"` を処理。
     - `src/core/ruins.ts` の公開型・関数、および `M5A_RULE_CONFIG`・`validateChooseRuinsReward`・`chooseRuinsReward` 等を re-export する。
     - 注記: `EngineState` に `pendingRuinsChoices` を持つオブジェクト（`freezeState` での凍結含む）や `core-m4a-resolver.test.ts` の `craft` 補助等、既存のテストヘルパが `EngineState` 型リテラルを組んでいる箇所があれば互換調整すること。

### 1-3. 観測射影（`src/core/observation.ts`）・メッセージ最小追加（`src/web/messages.ts`）
1. **`src/core/observation.ts`**:
   - `PlayerObservation` に `readonly pendingRuinsChoice: PendingRuinsChoice | null` を追加。
   - 公開判定: `isPublic || state.activePlayer === viewer` のとき `phase: state.phase`・`pendingRuinsChoice: state.pendingRuinsChoices[0] ?? null`（`null` か先頭 1 件の深いクローン/凍結オブジェクト）。
   - **秘匿境界（`M5c-03`）**: 霧 ON 進行中に `viewer !== state.activePlayer`（非手番側）のときは、たとえ真状態が `phase === "RuinsRewardChoice"` でも **`phase: "PlayerTurn"`・`pendingRuinsChoice: null`** を返す！
   - `isEventObservableBy`: `RuinsRewardOffered` は進行中かつ霧 ON のとき `event.player === viewer` のみ `true`（`God`・霧 OFF・決着後 `status === "Finished"` は `true`）。
   - `RuinsRewardChoice` 中も各操作後に `syncFogState` が呼ばれ、① の領有確定で見える範囲（相手の視界内のタイルの所有変化など）だけスナップショットが更新される（`formal/f7_ruins_choice.qnt` と一致）。
2. **`src/web/messages.ts`**:
   - `COMMAND_REJECTION_REASONS` と `GAME_EVENT_KINDS` の網羅チェック（`tests/unit/messages.test.ts`）を通すため、`InvalidRuinsChoice` の拒否文言と `RuinsRewardOffered` の仮フォーマット文言（および `RuinsExplored` の `rewardId` があっても破綻しないこと）を追加する（UI パネル実装は M5c-T04）。

### 1-4. 決定論 AI フック（`src/core/ai.ts` & `src/core/ai-runner.ts`）
1. **`src/core/ai.ts`**:
   - `scoreRuinsRewardOption(option: RuinsRewardOption, context: AiDecisionContext, profile: AiProfile): { readonly score: number; readonly reason: string }` を実装し export する。
     - `balanced`: 資金（閾値近傍・現在不足ボーナス含む）＋科学（未解禁技術到達含む）＋回復の均衡評価。
     - `aggressive`: 行動枠閾値（`config.treasurySlotThresholds`）到達資金・前線維持/回復・戦闘支援タグ/効果を重視。
     - `science`: 科学（次技術・`Medieval` 科学勝利到達）・科学系効果を最重視。
     - 将来拡張用に未知フィールド・任意項目を安全に扱う純粋設計。
   - `decideAiCommand(context, profile = "balanced")`:
     - `observation.status === "Finished"` または `observation.activePlayer !== context.player` → `EndPlayerTurn`（従来通り）。
     - `observation.phase === "RuinsRewardChoice"`:
       - `observation.pendingRuinsChoice` があるなら全 `candidates` を `scoreRuinsRewardOption` で評価し、評価点降順 → `option.id` 昇順 → `choiceIndex` 昇順の確定的タイブレークで最善の `{ kind: "ChooseRuinsReward", choiceIndex }` を返す。
       - 候補 0 件など万一の境界では安全フォールバック `choiceIndex: 0`。
     - 通常手番時は `observation.phase === "PlayerTurn"` 前提で既存思考を維持。
2. **`src/core/ai-runner.ts`**:
   - `stepAiPlayer`: `state.phase === "RuinsRewardChoice"` 時の拒否フォールバックは `EndPlayerTurn` ではなく `{ kind: "ChooseRuinsReward", choiceIndex: 0 }`（または再試行後 `choiceIndex: 0`）にして確実にフェーズを抜けられるようにする（`M5c-04` 停止性保証）。
   - `runAiTurn`: 手番開始プレイヤー `starter = state.activePlayer` が `EndPlayerTurn` を打って `state.phase === "RuinsRewardChoice"` に入った場合は同一手番（`state.activePlayer === starter && state.status === "Playing"`）として `ChooseRuinsReward` 完了（手番交代または決着）まで同一ループ内で継続実行する。

### 1-5. 後方互換・既存テスト整合・TDD 新規テスト
1. **後方互換・F6 MBT 整合**:
   - `tests/mbt/f6-model.ts` / `tests/mbt/f6-model.test.ts` が `M5A_RULE_CONFIG` 基準で `ruinsChoiceEnabled: false` を検証するよう調整（`DEFAULT_RULE_CONFIG` は `ruinsChoiceEnabled: true`）。
   - `tests/mbt/{f4,f5,f6}-state-projection.ts` が `phase === "RuinsRewardChoice"` を不正状態として明示拒否するようにし、既存の `mbt:f6:fresh`・`mbt:f5:fresh`・`mbt:f4:fresh`・`mbt:fresh` が壊れないことを確認。
   - 既存単体テスト（`core-m4a-*`, `core-m5a-*`, `core-m5b-*`, `web-*` 等）で `DEFAULT_RULE_CONFIG` を使って遺跡踏破するテストがある場合、意図に応じて `M5A_RULE_CONFIG` または `chooseRuinsReward(0)` を経るよう整合確認。
2. **新規 TDD テスト**:
   - `tests/unit/core-m5c-ruins-choice.test.ts`:
     - 単一遺跡踏破 → `RuinsRewardChoice` 突入（`remainingSlots === 0` でも可、`pendingRuinsChoices` 内容、他コマンド全 `WrongPhase`、範囲外 `InvalidRuinsChoice`）→ `ChooseRuinsReward(0)` → ②〜⑧ 完遂＆手番交代。
     - 同一手番 2 遺跡同時踏破 → `sortedUnitIds` 昇順キュー → 1 件目選択後も `RuinsRewardChoice` 継続 → 2 件目選択で手番完了。
     - 18 の再領有（既に `ruinsExplored === true`）は再提示・再報酬しない。
     - `ruinsChoiceEnabled: false`（`M5A_RULE_CONFIG` / `M4B_RULE_CONFIG`）は従来通り即時適用。
     - 首都陥落 / 経済勝利と遺跡踏破の同ターン発生順序、選択後の決着全公開。
     - 候補 1 件時 `state.rngState` 完全不変、既存候補との値一致。
     - `drawRuinsCandidates` で `pool.length > count` のとき Mulberry32 決定論再現性（シード別結果・同シード一致・重複なし・元配列不変）。
     - `PlayerObservation` 秘匿: 相手視点は進行中 `phase === "PlayerTurn"`・`pendingRuinsChoice === null`、`RuinsRewardOffered` / `RuinsExplored` は相手へ非表示、決着後は A/B/`God` へ全公開。
     - AI `scoreRuinsRewardOption` と `decideAiCommand`・`runAiTurn`・`simulateAiMatch`（4×5 / 7×7 全 9 プロファイル対局完走・停止性・安全フォールバック）。
   - `tests/unit/core-m5c-property.test.ts`（`fast-check`）:
     - **情報非干渉性（霧 ON・選択フェーズ中）**: 手番側が `RuinsRewardChoice` 待機中に、提示候補数・候補内容・`pendingRuinsChoices`・視界外タイル・相手経済/乱数シードを任意に差し替えても、非手番側 `projectObservation` および非手番側 `buildAiDecisionContext` / `decideAiCommand` がバイト完全一致すること（＋逆対照: `status === "Finished"` または `fogEnabled === false` なら差が出ること）。
     - **不変性・決定論**: `pool.length <= count` 時の `rngState` 不変、`pool.length > count` 時の重複なし・決定論。
   - `tests/unit/core-m5b-ai.test.ts` / `tests/unit/core-m5b-ai-property.test.ts` / `tests/unit/core-purity.test.ts`:
     - `src/core/ruins.ts` の純粋性追加、新 `AiCommand` / `RuinsRewardChoice` での契約整合。

---

## 2. 検証要件・成果物
以下すべて終了コード `0` を確認:
1. `npm run typecheck`
2. `npx vitest run tests/unit/core-m5c-*.test.ts tests/unit/core-m5b-*.test.ts tests/unit/core-m5a-*.test.ts tests/unit/core-m4a-*.test.ts tests/unit/core-m4b-*.test.ts tests/unit/core-purity.test.ts tests/unit/messages.test.ts`
3. `npm run mbt:f6:fresh`（および `npm test` 全体）
4. `npm run build`
5. `formal/` 配下 20 本の `.qnt`（既存 18 本＋M5c-T01 の `f7` 2 本）の SHA-256 無変更、`tests/regressions/itf/` に `.gitkeep` のみ、作業ツリークリーン。
6. `docs/handoffs/tasks/M5c-T02-report.md` を作成し、日本語（バッククォート禁止・追加/更新テスト名一覧記載）でコミットする。
