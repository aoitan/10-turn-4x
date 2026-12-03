# 完了報告: M5a-T03 — F6 ITF-MBT 照合と 27 種霧ミュータント検証

- **対象仕様**: [`docs/handoffs/tasks/M5a-T03-f6-itf-mbt.md`](./M5a-T03-f6-itf-mbt.md) / [`docs/m5a-hybrid-fog-plan.md`](../../m5a-hybrid-fog-plan.md)
- **ベースライン**: `80fe99e`（`M5a-T02b` + `M5a-T03` タスク定義書）
- **実施メモ**: Claude Code（Opus 5.5）が本タスク一式（モデル補助・生成スクリプト・MBT 照合・27 種ミュータント・全テスト）を実装し、完了報告と最終検証の総仕上げ時に 5 時間リミット到達で停止したため、並列テスト負荷対策（`tests/mbt/f6-conformance.test.ts` の重複 JSON パース削減・ファイル単位カバレッジキャッシュ・明示タイムアウト）と全検証再実行・本報告書作成を実施した。

---

## 1. 成果物一覧

### 新規作成
- `tests/mbt/models/f6_fog_mbt.qnt`（`formal/f6_hybrid_fog.qnt` を変更せず `import` し、`redarkStep` / `sightStep` / `seaStep` / `compositeStep` の台本 4 系統＋探索 `skirmishStep`＋霧なし比較インスタンス `f6_fog_mbt_nofog` を定義）
- `scripts/generate-f6-traces.mjs`（`mbt:f6:traces` / `mbt:f6:fresh` 生成スクリプト）
- `tests/mbt/f6-model.ts`（`F6_BOARD`, `F6_UNIT_IDS`, `F6_TECH_IDS`, `F6_VISIBILITIES`, `F6_HIDDEN_*`, `F6_MODEL_CONFIG`, `F6_MODEL_CONFIG_NO_FOG`, `F6_INSTANCES`）
- `tests/mbt/f6-state-projection.ts`（F5 18 項目＋`explored`＋`snapshots`＋両勢力 `observation`＋`F6ProjectionError` 厳格検査＋拡張検査）
- `tests/mbt/f6-replay-runner.ts`（ITF 再生、非決定会心・ファンブルアダプタ、敵ターン行動枠秘匿、イベントフィルタ漏れ検査）
- `tests/mbt/f6-coverage.ts`（`F6_REQUIRED_EVENTS` 26 項目の非空虚カバレッジ集計）
- `tests/mbt/f6-witness-set.ts`（Witness 6 本 `W6-01`〜`W6-06` の受入検査）
- `tests/mbt/helpers/f6-engine-mutations.ts`（霧・観測射影・イベントフィルタを 1 か所ずつ壊す 27 種ミュータント `F6_ENGINE_MUTATIONS`）
- `tests/mbt/f6-model.test.ts`（17 テスト）
- `tests/mbt/f6-conformance.test.ts`（145 固定テスト / `--fresh` 時 196 テスト）

### 更新（既存 18 本の `.qnt` および `src/core/` は無変更）
- `package.json`: `mbt:f6:traces`, `mbt:f6:fresh` を追加し、`pretest` に `npm run mbt:f6:traces` を連結
- `scripts/f6-hybrid-fog-witness.mjs`: `F6_INSTANCES` に `f6_mbt`・`f6_fog_mbt`・`f6_fog_mbt_nofog` を追記
- `tests/unit/f6-hybrid-fog-witness.test.ts`: `instanceMatchesModelTest` を 5 インスタンス＋`allowCrit`/`allowFumble` 照合へ拡張
- `tests/mbt/f5-replay-runner.ts` / `tests/mbt/f5-state-projection.ts`: F6 から共有する `ACTION_ALIASES`（`PlanRecruit` 追加）・`f5StepFromMbt`・`checkF5PreSnapshot`・`decodeF5ModelSummary`・`decodeF5ModelPre`・`projectF5Vp`・`projectF5EngineState({ allowFog })` をエクスポート

---

## 2. トレース・Witness 照合と非空虚カバレッジ

### トレース・Witness 照合結果
- **固定 `f6_mbt`**: `artifacts/m5a-traces` 50 本（`seed=20261203`, `max-steps=50`, `max-samples=100`, `16036ms`）— 全 50 本全ステップ一致（重複 2 割未満、`--max-steps=50` 到達）
- **ガイド付き補完 `f6_fog_mbt` / `f6_fog_mbt_nofog`**: `artifacts/m5a-fog-traces` 計 43 本（`seed=20261204`, `max-steps=50`）— 全 43 本全ステップ一致
  - 台本 4 系統（各 1 本 / `max-samples=1`）: `redarkStep` (`6431ms`), `sightStep` (`6561ms`), `seaStep` (`6508ms`), `compositeStep` (`6388ms`)
  - 探索 step: `skirmishStep` 30 本（`max-samples=60`, `12159ms`）
  - 霧なし境界: `f6_fog_mbt_nofog/step` 10 本（`max-samples=10`, `7540ms`）
- **Fresh `--mbt`**: `artifacts/m5a-fresh-traces` 50 本（`seed=2123719180`, `max-steps=50`, `max-samples=100`, `17754ms`）— 全 50 本全ステップ一致
- **TLC Witness**: `tests/mbt/fixtures/m5a-witnesses/W6-01.itf.json`〜`W6-06.itf.json`（および `artifacts/m5a-witnesses/`）全 6 本 — TS コア再生＋独立チェッカー `checkF6Witness` 全一致

### カバレッジと `ADR-M5a-01` 複合手番の補完実績
- `f6CoverageTest`（トレース＋Witness）および `f6PinnedCoverageTest`（Witness を除く固定トレースのみ）の双方で、`F6_REQUIRED_EVENTS` 全 26 項目の発生を確認:
  - 基本操作 9 種: `StepMove`, `MeleeAttack`, `RangedAttack`, `BuildFacility`, `Recruit`, `UnlockTech`, `AdditionalResearch`, `EndPlayerTurn`, `stayFinished`
  - 霧・視界・スナップショット規則: `通過時非周囲公開`, `手番終了周囲公開`, `海上の未移動部隊の周囲公開`, `再暗転＋旧スナップショット保持`, `再接近更新`, `未探索タイル上の1歩外敵視認`, `1歩外敵の離脱非視認`, `歩行前長距離ターゲットと視認整合`
  - 秘匿・決着・境界・イベント: `進行中相手経済秘匿`, `科学勝利全公開`, `VP決着全公開`, `霧なし全公開境界`, `イベントフィルタで相手の行為を伏せた`
  - **`ADR-M5a-01` 複合手番補完（`f6CompositeEconomyTest`）**: `composite_0.itf.json` にて、同一手番内の追加研究＋徴兵不発＋技術解禁混在が A・B 両勢力で成立し（`ADR-M5a-01 複合手番:A` / `:B`）、その全ステップ間で相手勢力の観測射影が 1 ビットも変化しないこと（`複合手番中の相手観測不変:A` / `:B`）および科学勝利全公開（`科学勝利全公開`）を確認した。

---

## 3. 27 種ミュータント全数検出実績（`F6_ENGINE_MUTATIONS`）

すべてのミュータントが `f6MutationDetectedTest` で捕捉され、一時ディレクトリ（`mkdtempSync(join(tmpdir(), "f6-itf-mutation-"))`、`afterAll` で削除）へ回帰 ITF と差分 JSON を出力して想定 `evidence` を含むことを確認した。

| # | ミュータント ID | 意図的破壊内容 | 検出 `evidence` |
|---|---|---|---|
| 1 | `passRevealsNeighbors` | 移動済み部隊の現在地周囲 1 マスまで公開してしまう | `explored` |
| 2 | `passVisitedMissing` | 移動済み部隊の `visitedThisTurn` を視界から欠落 | `explored` |
| 3 | `ownLandNeighborsMissing` | 自軍所有陸マスの隣接 1 マスを視界から欠落 | `visibility` |
| 4 | `unmovedNeighborsMissing` | 未移動部隊の隣接 1 マスを視界から欠落（海上部隊で検出） | `observation.A.tiles.11.visibility` |
| 5 | `endTurnNoReveal` | 手番終了後に手番勢力の霧同期を行わない | `explored` |
| 6 | `noSyncAfterMove` | 移動後に `syncFogState` を呼ばない | `snapshots` |
| 7 | `initialMissingEnemyCapital` | 初期探索済みに相手首都を含め忘れる | `explored` |
| 8 | `initialEnemyCapitalVisible` | 相手首都を `Visible` 扱いし 1 歩外敵を漏らす | `observation.A.units.B0` |
| 9 | `redarkSnapshotLeaks` | 視界外 `Explored` のスナップショットを真の値で即時上書き | `snapshots` |
| 10 | `revisitSnapshotNotRefreshed` | 再度 `Visible` になってもスナップショットを更新しない | `snapshots` |
| 11 | `exploredShrinks` | 探索済みタイルから視界外タイルを削除する | `explored` |
| 12 | `exploredShowsTruth` | `Explored` の観測射影に記憶ではなく真のタイル状態を返す | `.tile.` |
| 13 | `unexploredLeaksTerrain` | `Unexplored` の `terrain` / `feature` を非 `null` で漏らす | `Unexplored なのに terrain` |
| 14 | `hideOneStepRingEnemy` | `unitSightTiles` かつ `visibleTiles` 外の生存敵部隊を隠す | `.units.` |
| 15 | `leakFarEnemy` | `unitSightTiles` 外（2 歩以上遠方）の敵部隊を漏らす | `observation.A.units.B` |
| 16 | `keepDeadEnemy` | 消滅済み敵部隊（`hp === 0`）を観測 `units` に残す | `.seen` |
| 17 | `leakTreasury` | 進行中に相手 `treasury` を公開する | `treasury` |
| 18 | `leakScience` | 進行中に相手 `science` を公開する | `science` |
| 19 | `leakConnectedTiles` | 進行中に相手 `connectedTiles` を公開する | `connectedTiles` |
| 20 | `leakVpWhilePlaying` | 進行中に `vpBreakdown` を公開する | `.vp` |
| 21 | `enemySlotsShown` | 霧あり進行中に相手手番の行動枠を公開する | `remainingSlots` |
| 22 | `finishKeepsFog` | 決着後も全マスを `Visible` にしない | `visibility` |
| 23 | `finishHidesEconomy` | 決着後も相手経済と `vpBreakdown` を秘匿する | `economy` |
| 24 | `noFogHidesEconomy` | `fogEnabled = false` なのに相手経済を隠す | `economy` |
| 25 | `fogEnabledIgnored` | `fogEnabled = false` を無視して霧ありで初期化する | `explored` |
| 26 | `eventsLeakEnemyMove` | `projectEventsForPlayer` が視界外の敵 `UnitStepped` を残す | `イベントフィルタ` |
| 27 | `eventsLeakEconomy` | `projectEventsForPlayer` が敵の `TechUnlocked` / `AdditionalResearchCompleted` を残す | `イベントフィルタ` |

---

## 4. 検証結果（すべて終了コード 0）

1. **`shasum -a 256 formal/*.qnt formal/witnesses/*.qnt`**:
   - M1〜M4b 既存 16 本および M5a 新規 2 本（`formal/f6_hybrid_fog.qnt` = `9b64e2902814bc71e8003ca43b16f87b7d08dab7b5e4bc53d2dd4a0fc9a1563f`, `formal/witnesses/f6_witnesses.qnt` = `76f7f7395c0531f09d3a55c7700e4d44c1336f991fcd71c713c9c677ebebe909`）のすべてが `docs/handoffs/reports/m5a-verification.md` と完全一致（改変ゼロ）。
2. **`npm run quint:check`**: 終了コード `0`
3. **`npm run typecheck`**: 終了コード `0`
4. **`npm test`**: `64 passed (64)` / `2191 passed (2191)`（`96.44s`）
5. **`npm run mbt:fresh`**: `1 passed (1)` / `164 passed (164)`（`13.64s`）
6. **`npm run mbt:f4:fresh`**: `1 passed (1)` / `204 passed (204)`（`28.83s`）
7. **`npm run mbt:f5:fresh`**: `1 passed (1)` / `199 passed (199)`（`41.05s`）
8. **`npm run mbt:f6:fresh`**: `1 passed (1)` / `196 passed (196)`（`68.43s`、新規シード `seed=2123719180`）
9. **`npm run build`**: 終了コード `0`（`built in 50ms`）
10. **`ls -A tests/regressions/itf/`**: `.gitkeep` のみ（不純物ゼロ）

### 追加・更新テスト一覧
- `tests/mbt/f6-model.test.ts`: `f6BoardSourceTest`, `f6UnitIdsSourceTest`, `f6ModelConfigSourceTest`, `f6HiddenConstantsSourceTest`, `f6InstanceSourceTest`, `f6InitialProjectionTest`, `f6ObservationProjectionStrictTest`, `f6DeadUnitProjectionTest`, `f6SlotsAndExtensionsTest`, `f6FogProjectionTest`, `f6CritAdapterTest`, `f6FumbleAdapterTest`, `f6EventLeakCheckTest`
- `tests/mbt/f6-conformance.test.ts`: `f6TraceSetTest`, `f6MbtConformanceTest`, `f6FogTraceSetTest`, `f6FogConformanceTest`, `f6WitnessFixtureSetTest`, `f6WitnessSetAcceptanceTest`, `f6WitnessGeneratedSyncTest`, `f6WitnessMissingTest`, `f6WitnessEventMissingTest`, `f6WitnessConformanceTest`, `f6CoverageTest`, `f6PinnedCoverageTest`, `f6CompositeEconomyTest`, `f6MutationCountTest`, `f6MutationDetectedTest`, `f6RegressionDirCleanTest`
- `tests/unit/f6-hybrid-fog-witness.test.ts`: `instanceMatchesModelTest` 更新

---

## 5. `M5a-T04` への引き継ぎ事項
1. Web UI（`src/web/`）は生の `EngineState`（`game.tiles` / `game.units` / `game.treasury` / `game.science` / `game.connectedTiles` / `game.vpBreakdown` / `game.remainingSlots`）を直接参照せず、必ず `projectObservation(game, effectiveViewer)` と `isEventObservableBy(...)` でフィルタ済みのログだけを描画すること。
2. 既存 M3 / M4a / M4b Web テストのうち霧なしを前提とするテストは、`fogEnabled: false` または `God` 視点で後方互換を保ちつつ、新規 `tests/unit/web-m5a-fog.test.ts` で既定霧 ON（`DEFAULT_RULE_CONFIG.fogEnabled === true`）の挙動を網羅すること。
