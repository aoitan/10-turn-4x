# タスク指示書 M3-T01b: `F3_economy_turn` 形式モデルと経済・VP Witness

- 対象リポジトリ: `/Users/aoitan/workspace/100apps/10-turn-4x`
- ブランチ: `main`
- 担当モデル: **Claude Code（Opus 5.5）**
- 前提: `M3-T01a`（`scripts/itf-strict.mjs` 含む）が `main` にコミット済みであること。
- 参照計画・決定:
  - `docs/m3-supply-economy-plan.md`
  - `docs/decisions/decision-log.md` §7（`M3-01`〜`M3-05`）
  - `docs/decisions/open-questions.md`（`D-04`, `D-06`, `D-12`, `C-02`, `C-04`）

---

## 開発規約（厳守）

1. **TDD 順守**: 失敗テスト先行（Red）→ 最小実装（Green）→ リファクタ。
2. **日本語コミット規約**: 日本語メッセージ、**バッククォート（`）禁止**、追加・更新したテスト列挙。
3. **直列実行・ポーリング禁止**: `Apalache` と `TLC` は必ず 1 本ずつ直列実行する。`while` / `until` ポーリングループ禁止。
4. **M3 スコープ厳守**: 施設・徴兵・地形バフ・技術・霧は含めない。

---

## 作業内容

### 1. `formal/f3_economy_turn.qnt` の作成
経済（先着ボーナス・安定生産の排他と二重収穫防止）・手番末自動回復・領土＆経済の即時勝利・10ターン正式 VP 決着・`P-11`・`P-12`（`weakFair` 時相）を形式検証するモデルを作成する。

- **定数・パラメータ（`RuleConfig` 既定／検証用）**:
  - `CONNECTED_INCOME = 2`, `ENCLAVE_INCOME = 1`, `FIRST_ARRIVAL_INCOME = 1`, `HEAL_AMOUNT = 1`, `INITIAL_HP = 4`
  - `VP_CONNECTED = 4`, `VP_ENCLAVE = 2`, `VP_TREASURY = 1`, `VP_DEFEAT = 4`
  - 状態空間を抑えるための縮約盤面（例：4ノード直線または対称4〜6ノード、あるいは 2×4 ヘクスの経済縮約構成）。**2 インスタンス**に分けて状態数・所要時間を実測すること：
    1. `f3_economy_main`（例：4〜6ノード、`MAX_TURNS = 3`、経済勝利閾値 e.g. `ECONOMIC_TILES = 3, ECONOMIC_TREASURY = 6` で経済勝利・同時経済勝利 `Draw`・先着と安定生産・自動回復がすべて 3 ターン以内に到達可能）
    2. `f3_economy_ten_turns`（`MAX_TURNS = 10`、10T VP 決着・タイブレーク・`weakFair` 時相性質 `eventually(status == Finished)` 検証用の縮約構成。首都陥落と経済勝利が必ずしも起きない/起きても起きなくても 10T で終了する構成）
- **`EndPlayerTurn` 解決順序（`M3-05` 厳守）**:
  1. `captureStations`: 手番勢力生存部隊の滞在陸マスの所有変更＋`!harvestedThisTurn` なら `harvestedThisTurn = true` かつ `firstArrivalIncome (+1)` 加算。
  2. `recomputeAllSupply`: 接続再計算。
  3. `evaluateCapitalFall`: 首都陥落判定（決着時はここで終了、安定生産・回復を行わない）。
  4. `collectStableProduction`: `activePlayer` の `!harvestedThisTurn` な自国陸マスへ接続 `+2` / 飛地 `+1` 加算。
  5. `applyAutoHeal`: `activePlayer` の生存部隊のうち `pos ∈ connectedTiles[activePlayer]` かつ `hp < INITIAL_HP` へ `+1` 回復。
  6. `evaluateEconomicVictory`: 両勢力の `connectedTiles.size() >= ECONOMIC_TILES and treasury >= ECONOMIC_TREASURY` 判定（同時達成は `Draw`）。
  7. `evaluateTurnLimitVp`: 未決着かつ `activePlayer == "B" and turn >= MAX_TURNS` なら VP 合計（接続×4＋飛地×2＋資金×1＋撃破×4）→ 接続領土数 → 資金 → `Draw` で `Finished`（`VpVictory` / `Draw`）。
  8. 未決着なら手番交代。`activePlayer == "B"` なら `turn += 1` かつ全タイルの `harvestedThisTurn = false` にリセット。
- **同語反復禁止の検証性質**:
  - **P-06（1T内再収穫禁止）**: 補助変数 `firstArrivalCountThisTurn: TileId -> int` を持ち、すべてのタイルで常に `<= 1` であること（A が先着収穫したタイルを同ターン B が奪還しても B に先着ボーナスが入らない）。
  - **P-07（安定生産の二重計上防止と台帳一致）**: 補助台帳変数 `turnIncomeLedger`（タイル別の先着額・安定生産額、ターン内累計）を持ち、①同一ターンに先着と安定生産の両方が `> 0` のタイルが存在しない、②B ターン終了時のリセット前は毎操作の `treasury` 増分が台帳増分合計と一致することを検証。
  - **P-11（決着後凍結）**: `status == Finished` 以後、`treasury`, `tiles`, `units`, `turn`, `status`, `winner`, `victoryReason` が不変。
  - **P-12（10T 有界終了と時相性質）**: `turn <= MAX_TURNS`、`10T` の `B` 手番終了後に必ず `status == Finished`、かつ TLC にて **`weakFair` 付き時相性質 `eventually(status == Finished)`** が PASS すること。
  - **負例 TLC（3 件以上、すべて exit 1 で期待性質が破れること）**:
    1. `stepDoubleHarvestInSameTurn`（同ターン内奪取で再先着または安定生産が重複）→ `P-06` または `P-07` 違反
    2. `stepThawEconomicAfterFinish`（決着後に資金またはユニットHPを書き換える）→ `P-11` 違反
    3. `stepStallBeforeMaxTurns`（10ターン到達時に終了せず停留を許す誤り）→ TLC 時相 `weakFair.implies(eventually(status == Finished))` 違反（空虚でないことの証明）

### 2. `formal/witnesses/f3_witnesses.qnt` と `scripts/f3-economy-witness.mjs`
- 6 本の Witness を Apalache で生成し、`artifacts/m3-witnesses/W3-01..W3-06.itf.json` として検証：
  - `W3-01`: 同一ターン中に A が中立マスを先着収穫（`+1`）した後、B が同ターン中にそのマスを奪い返しても B の先着は `0`・安定生産も `0` になるトレース（`P-06` Witness）。
  - `W3-02`: 同一手番末に「そのターン新規領有（先着 `+1`、安定 `0`）」と「既存接続領土（安定 `+2`）」および「既存飛び地（安定 `+1`）」を同時に精算し合計収入が一致するトレース（`P-07` Witness）。
  - `W3-03`: 負傷部隊（`hp < INITIAL_HP`）が接続自国領で手番を終えて自動回復（`+1`）するケース、および飛び地で回復しない対比トレース。
  - `W3-04`: 片方が `connectedTiles >= ECONOMIC_TILES && treasury >= ECONOMIC_TREASURY` で即時経済勝利（`WinnerA` / `WinnerB`, `EconomicVictory`）するトレース。
  - `W3-05`: 手番末に A・B 双方（または同時条件）が経済勝利条件を満たし、`Draw` になるトレース（`D-06`）。
  - `W3-06`: 10ターン到達時まで首都陥落も経済勝利も起きず、正式 VP 計算（またはタイブレーク）で `Finished`（`VpVictory` または `Draw`）になるトレース（`P-12` Witness）。
- `scripts/f3-economy-witness.mjs`（`scripts/itf-strict.mjs` 使用、厳格生状態デコード＋初期状態チェック＋補助変数非依存の収入/回復/勝敗遷移検査）と `tests/unit/f3-economy-witness.test.ts`（正例 6 本＋偽造否定テスト群）を TDD で実装すること。

### 3. 検証・ステップ換算表記録・コミット（`ADR-M3-01` 改定準拠）
- **重要追記（`ADR-M3-01` 改定）**:
  - `formal/f3_economy_turn.qnt` は 4 ノード直線等の小グラフとし、**`foldl` BFS を使わない直接閉形式の接続式**（例：首都から相手・未接続・中立道路を明示論理式で判定）を用いること。これにより **TLC 全探索・`weakFair` 時相・負例 3 件** に加えて **Apalache 有界クロスチェック（`--max-steps=3`, `JVM_ARGS=-Xmx8G`）** も数秒〜1 分以内で完走させる。
  - `W3-01`〜`W3-06` の ITF 生成は、`ADR-M3-01` に従い **Apalache TLA+ 変換 → `tlc2.TLC -dumpTrace json` → 厳格 ITF 変換（`scripts/tlc-trace-to-itf.mjs`）→ `scripts/f3-economy-witness.mjs`（`scripts/itf-strict.mjs` 使用）による独立検証** 方式で生成・確認すること（ポート 8822 で Apalache と TLC を同時起動しない）。
- `package.json` の `quint:check` に F3 の型検査・`run` テスト・シミュレーションを組み込む。
- `--max-steps` とゲームターン数・状態数・所要時間の対応表（`f3_economy_main`, `f3_economy_ten_turns`, `W3-01..W3-06`, 負例 TLC 3 件）を `docs/handoffs/tasks/M3-T01b-report.md` に記録すること。
- `npm run typecheck && npm run quint:check && npm test` をすべて exit 0 で通し、日本語コミット（バッククォート禁止、追加テスト列挙）で `main` にコミットすること。
