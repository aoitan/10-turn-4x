# タスク定義書: M5a-T03 — F6 ITF-MBT 照合と 20+ 霧ミュータント検証（TDD 厳守）

- **親ベースライン**: `M5a-T02b`（`cebd4ad`）
- **担当**: Claude Code（Opus 5.5 / `--model opus`）
- **主参照資料**:
  - `formal/f6_hybrid_fog.qnt`（正準モデル。**変更禁止**）
  - `formal/witnesses/f6_witnesses.qnt`（**変更禁止**）
  - `docs/handoffs/tasks/M5a-T01-report.md`
  - `docs/handoffs/tasks/M5a-T02-report.md`
  - `docs/handoffs/tasks/M5a-T02a-report.md`
  - 既存の `F5` MBT 一式（参考構成）:
    - `scripts/generate-f5-traces.mjs`
    - `tests/mbt/models/f5_ranged_mbt.qnt`
    - `tests/mbt/f5-model.ts`, `tests/mbt/f5-model.test.ts`
    - `tests/mbt/f5-state-projection.ts`, `tests/mbt/f5-replay-runner.ts`
    - `tests/mbt/f5-coverage.ts`, `tests/mbt/f5-witness-set.ts`, `tests/mbt/f5-conformance.test.ts`
    - `tests/mbt/helpers/f5-engine-mutations.ts`

---

## 0. 絶対に守る制約
1. **形式モデルの不変性**: `formal/` 配下全 18 本の `.qnt` ファイルは一切変更しない。ガイド付き補助モデルは `tests/mbt/models/f6_fog_mbt.qnt` のように `tests/mbt/models/` 配下へ置き、元の `formal/f6_hybrid_fog.qnt` の部分関係として構築する。
2. **TDD（Red → Green → Refactor）**: `tests/mbt/f6-model.test.ts` と `tests/mbt/f6-conformance.test.ts` を先に作成して失敗（Red）を確認してから、トレース生成・射影・リプレイヤ・ミュータントを実装すること。
3. **非バッククォート原則・日本語コミット**: コミットメッセージは日本語、バッククォート禁止、追加・更新したテスト名一覧を記載する。
4. **回帰フォルダ保全**: `tests/regressions/itf/` に `.gitkeep` 以外のファイルを残さない（ミューテーション検出テストの出力先は `mkdtempSync(join(tmpdir(), ...))` を使用し `afterAll` で削除する）。
5. **観測射影の 1:1 比較**:
   - `F6Observation`（`tiles` の `visibility` 3種＋`tile` スナップショット / `HIDDEN_TILE`、`units` の `seen`＋`pos`＋`hp` / `HIDDEN_UNIT`、`economy` の `shown`＋4数値 / `HIDDEN_ECONOMY`、`vp`）と `explored`・`snapshots` を、TS エンジン `projectObservation(state, p)`（`p ∈ {"A", "B"}`）および `state.fog[p]` と毎ステップ完全一致比較すること（隠れた差異を丸めない）。
   - あわせて TS 拡張項目（進行中相手手番の `remainingSlots === null && maxSlotsThisTurn === null`、決着時・霧なし時の公開、イベントフィルタ `projectEventsForPlayer` が視界外・秘匿数値を漏らさないこと）もステップごとにアサートまたは個別検証すること。

---

## 1. 成果物と詳細仕様

### 1-1. トレース生成・ガイド付きモデル・`package.json`
1. `tests/mbt/models/f6_fog_mbt.qnt`:
   - `formal/f6_hybrid_fog.qnt` を変更せず import し、`f6_mbt` と同じ定数の `f6_machine`（および必要なら `FOG_ENABLED = false` の境界用）で、通過後終了開示・再暗転スナップショット更新・1歩外敵視認＆離脱・歩行前長距離射撃・秘匿経済下での研究/徴兵不発/技術複合（`ADR-M5a-01` で全探索対象外とした複合組合せ！）・科学勝利/首都陥落全公開を確実に発生させる台本 step＋探索 step を定義する。
   - 必要なら `scripts/f6-hybrid-fog-witness.mjs`（`F6_INSTANCES`）および `tests/unit/f6-hybrid-fog-witness.test.ts`（`instanceMatchesModelTest`）にも `f6_fog_mbt` を追従登録する（`F5` の `f5_ranged_mbt` と同じ扱い）。
2. `scripts/generate-f6-traces.mjs`:
   - `npm run mbt:f6:traces`（固定シード）:
     - `artifacts/m5a-traces`: `formal/f6_hybrid_fog.qnt` の `f6_mbt`（固定シード・50 本）
     - `artifacts/m5a-fog-traces`: `tests/mbt/models/f6_fog_mbt.qnt` のガイド付きトレース（台本＋探索、`FOG_ENABLED = false` 比較を含む可）
   - `npm run mbt:f6:fresh`（`--fresh` ＋ `F6_FRESH=1 vitest run tests/mbt/f6-conformance.test.ts`）:
     - 新規シード（または `F6_SEED`）で `artifacts/m5a-fresh-traces` に生成・照合する。
3. `package.json`:
   - `mbt:f6:traces`, `mbt:f6:fresh` スクリプトを追加し、`pretest` に `npm run mbt:f6:traces` を連結する（`F5` までで既に重い場合は標本数調整で CI 時間を実務範囲に収めつつ非空虚カバレッジを必ず満たすこと）。

### 1-2. F6 モデル定数・状態射影・リプレイヤ
1. `tests/mbt/f6-model.ts` & `tests/mbt/f6-model.test.ts`:
   - `F6_MODEL_CONFIG`（`fogEnabled: true` と `fogEnabled: false` 版）、`F6_BOARD`、`F6_UNIT_IDS`、`F6_TECH_IDS`、インスタンス定数を `.qnt` ソースから読み取り、TS `DEFAULT_RULE_CONFIG` / `F5_MODEL_CONFIG` との一致をテストで保証する。
2. `tests/mbt/f6-state-projection.ts`:
   - F6 の全観測（`F5` の 18 項目 ＋ `explored` ＋ `snapshots` ＋ `observation` 両勢力分）を TS `EngineState`（`projectObservation(state, "A")` / `projectObservation(state, "B")`＋`state.fog`）から射影し、完全一致比較する。
   - `Unexplored` のタイルは `HIDDEN_TILE`、非視認ユニットは `HIDDEN_UNIT`、秘匿経済は `HIDDEN_ECONOMY`、`Playing && fogEnabled` の `vp` は `NoVp` に写像され、もし TS の `ObservedTile` が `Unexplored` なのに `terrain`/`feature`/`capitalOf`/`snapshot` に非 `null` を返した場合は即座に射影エラーを投げて漏れを隠さないこと。
3. `tests/mbt/f6-replay-runner.ts`:
   - `f6_mbt`・`f6_fog_mbt`・`f6_witnesses_fog` / `f6_witnesses_nofog` の各ステップを再生し、会心・ファンブルの非決定アダプタ（`withTemporaryConfig` 流用）込みで、状態（霧記憶・両勢力観測射影含む）・要約・許可集合・敵ターン行動枠秘匿まで完全照合する。

### 1-3. Witness 照合・カバレッジ（非空虚性）・適合テスト・20+ 霧ミュータント
1. `tests/mbt/f6-witness-set.ts` & `tests/mbt/f6-coverage.ts`:
   - `tests/mbt/fixtures/m5a-witnesses/W6-01.itf.json`〜`W6-06.itf.json`（および `artifacts/m5a-witnesses/`）全 6 本を TS コアで再生し、全ステップ一致＋`f6-hybrid-fog-witness.mjs` 独立チェッカー合格を確認する。
   - `f6CoverageOf`: 固定セット全体で M5a 全必須事象（通過時非周囲公開・手番終了周囲公開・再暗転＋旧スナップショット保持・再接近更新・未探索タイル上の 1 歩外敵視認＆離脱非視認・歩行前長距離ターゲットと視認整合・進行中相手経済秘匿・研究＆徴兵不発＆解禁混在複合（`ADR-M5a-01` 補完対象）・科学勝利＆VP決着全公開・`fogEnabled=false` 全公開境界）の発生を必須アサートする。
2. `tests/mbt/helpers/f6-engine-mutations.ts`（**M5a 霧・観測射影規則を中心に 20 種以上**）:
   - `F6EngineAdapter` 上で `projectObservation`・`fogEnabled`・`EngineState.fog` を 1 か所ずつ壊すミュータントを **20 種以上**作成し、全数が `F6` MBT 照合で捕捉され、想定する `evidence` 差分と一時回帰ファイルが出ることをテストで証明する（20 種以上、例）:
     1. 移動済み部隊（`hasMovedThisTurn`）の周囲 1 マスまで `visible` に開いてしまう（通過周囲公開漏れ）
     2. 移動済み部隊の途中通過マス（`visitedThisTurn`）を `visible` に含め忘れる
     3. 自軍所有陸マスの隣接 1 マスを `visible` に含め忘れる
     4. 未移動部隊の隣接 1 マスを `visible` に含め忘れる
     5. 手番終了で滞在マスの周囲 1 マスが開かない（`hasMovedThisTurn` リセット漏れ等）
     6. 初期探索 `explored` に相手首都を含め忘れる（`M5a-04` 違反）
     7. 初期探索で相手首都から 1 歩外敵部隊を漏らしてしまう（相手首都を `visible` に入れてしまう）
     8. 再暗転（`Explored \ Visible`）マスのスナップショットが敵の占領/変更で即時上書きされる（情報漏洩）
     9. 再暗転後に自軍が再接近して `Visible` になってもスナップショットが古いまま更新されない
     10. 探索済みタイル `exploredTiles` から視界外タイルを削除してしまう（探索単調性違反）
     11. `Unexplored` タイルの観測で `terrain` や `feature` や `snapshot` を `null` 以外に漏らす
     12. 1 歩外（`unitSightTiles`）上の生存敵部隊（特に `Unexplored` マス上）を隠してしまう
     13. `unitSightTiles` より遠い（2 歩以上外の未視認）敵部隊を観測 `units` に漏らしてしまう
     14. 消滅済み敵部隊（`hp === 0`）を観測 `units` に残してしまう
     15. 進行中に相手勢力の `treasury` を秘匿せず公開してしまう
     16. 進行中に相手勢力の `science` を秘匿せず公開してしまう
     17. 進行中に相手勢力の `connectedTiles` または `exploredRuinsCount` を秘匿せず公開してしまう
     18. 進行中に `vpBreakdown` を秘匿せず公開してしまう
     19. 決着（`ScienceVictory` / `CapitalFall` / `VpVictory`）後も全マス `Visible` にしない
     20. 決着後も相手経済や `vpBreakdown` を秘匿したままにする
     21. `fogEnabled = false` なのに一部タイルを `Unexplored` / `Explored` のままにする（または相手経済を隠す）
     22. 操作後に `syncFogState` を呼ばず新しい視界が `fog.snapshots` / `exploredTiles` に反映されない
3. `tests/mbt/f6-conformance.test.ts`:
   - 固定トレース・ガイド付き補完トレース・（`F6_FRESH=1` 時）新規シードトレース・Witness 6 本・非空虚性・22+ ミュータント全数検出・回帰ディレクトリクリーン確認をすべてテストする。

---

## 2. 検証要件・報告
1. `npm run typecheck`
2. `npm run quint:check`
3. `npm test`
4. `npm run mbt:fresh`
5. `npm run mbt:f4:fresh`
6. `npm run mbt:f5:fresh`
7. `npm run mbt:f6:fresh`
8. `npm run build`
9. 既存 18 本の `.qnt`（`formal/` 配下）が無変更であること、`tests/regressions/itf/` が `.gitkeep` のみであること。
10. `docs/handoffs/tasks/M5a-T03-report.md` を作成（カバレッジ表、20+ ミュータント全数検出表、`ADR-M5a-01` 複合組合せ補完の実績、実行時間、`M5a-T04` への引き継ぎ事項）。
11. 日本語（バッククォート禁止・追加/更新テスト名一覧記載）でコミットする。
