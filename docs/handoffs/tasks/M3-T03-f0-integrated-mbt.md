# タスク指示書 M3-T03: `F0_mvp_integrated` 形式統合・M3 スイート・MBT 適合性照合

- 対象リポジトリ: `/Users/aoitan/workspace/100apps/10-turn-4x`
- ブランチ: `main`
- 担当モデル: **Claude Code（Opus 5.5）**
- 前提: `M3-T02a`, `M3-T02b`, `M3-T02c`（`src/core/*` M3 完全版）が `main` にコミット済みであること。
- 参照設計・決定:
  - `docs/m3-supply-economy-plan.md`
  - `docs/decisions/decision-log.md` §7（`M3-01`〜`M3-06`, `ADR-M3-01`）
  - `formal/f1_turn_movement.qnt`, `formal/f2_road_supply.qnt`, `formal/f3_economy_turn.qnt`
  - `scripts/run-v3-quint-suite.mjs`, `scripts/tlc-trace-to-itf.mjs`, `scripts/itf-strict.mjs`
  - `tests/mbt/*`

---

## 開発規約（厳守）

1. **TDD 順守**: 失敗テスト先行（Red）→ 最小実装（Green）→ リファクタ。
2. **日本語コミット規約**: 日本語メッセージ、**バッククォート（`）禁止**、追加・更新したテスト列挙。
3. **直列・資源管理（`ADR-M3-01`）**:
   - `F0_mvp_integrated` は 2×4 ヘクス（`BOARD_2X4_HEX`）上で BFS 補給計算を含むため、`ADR-M3-01` どおり **Apalache 有界 SMT 検査は対象外**（Snowcat 型検査・TLA+ 変換のみ）とし、全状態網羅・負例・Witness 生成は **TLC（`tlc2.TLC`）** で実行すること。
   - Apalache サーバー（port 8822）と TLC は絶対に同時起動せず、実行前に残留プロセスを掃除すること。ポーリングループ禁止。

---

## 作業内容

### 1. `formal/f0_mvp_integrated.qnt` の作成
`F1`（交互逐次ターン・行動枠 2・MP 2・近接戦闘・撃破進入・撃破数）＋ `F2`（通行 2 道路・首都からの BFS 補給接続 `M3-04`・敵遮断/再接続）＋ `F3`（`EndPlayerTurn` 8段階順序・先着 `+1` と `harvestedThisTurn` 1T1回制限・安定生産 `+2/+1`・接続自動回復 `+1`・経済勝利・10T VP 決着・`D-06` Draw・`P-11` 凍結）を `BOARD_2X4_HEX`（8マス、2×4 odd-r）上で統合モデル化する。

- **高速化設計（重要：`M3-T01a`/`M3-T01b` の実測知見を反映）**:
  - `F0` は Apalache へ渡さないため、`bfsBy` は TLC 最速形（`reach.union(pass.filter(u => reach.exists(t => isAdjacent(g, t, u))))`）を使い、不要な二重 P-05 距離 map は持たず、`invP05` は冪集合カット条件または非漏れ・連結確認とする。また、手番終了時の重い中間値再評価を避け、1 回評価の `val` 束縛または `nondet` / ヘルパー引数渡しを用いること。
  - 2 インスタンス構成（状態数・TLC 時間を抑え、10 分以内に収まるよう境界を設計・実測する）:
    1. `f0_mvp_main`: `BOARD_2X4_HEX`, `MAX_TURNS = 2`（または `3`）, `ECONOMIC_TILES = 4, ECONOMIC_TREASURY = 6`（3〜4ターン以内に首都陥落・道路接続・先着/安定・回復・経済勝利のすべてが到達可能）、`PLOTTABLE = UNIT_IDS`（4 部隊全操作）、`TRACK_SNAPSHOT = true`。
    2. `f0_mvp_ten_turns`: `BOARD_2X4_HEX`, `MAX_TURNS = 10`, `PLOTTABLE = Set("A0", "B0")`（または状態空間に応じて `ECONOMIC_TILES = 5, ECONOMIC_TREASURY = 40` 等で 10T VP 決着へ到達可能かつ 10 分以内に TLC 完走する縮約。`TRACK_SNAPSHOT = false`, `TRAFFIC_CAP = ROAD_THRESHOLD` 等の縮約を採る場合は `ADR` 境界をレポートに明記し、時相性質 `propF0Transitions`＋`weakFair` で網羅検証）。
- **不変条件と負例 TLC（3 件以上）**:
  - `invF0_P01_NoStacking`, `invF0_P02_SlotsAndMp`, `invF0_P03_OwnerOnlyAtTurnEnd`, `invF0_P04_RoadConsistency`, `invF0_P05_SupplyClosure`, `invF0_P06_FirstArrivalOnce`, `invF0_P07_LedgerMatchesTreasury`, `invF0_P10_SeaUnowned`, `invF0_P11_FinishedFrozen`, `invF0_P12_TurnBounded` 等。
  - 負例 TLC（各 exit 1）：即時領有、同ターン再収穫、決着後状態変更。

### 2. `formal/witnesses/f0_witnesses.qnt` と `scripts/f0-mvp-witness.mjs`
- 統合 Witness 8 本（`W0-01`〜`W0-08`）を定義し、`tlc2.TLC -dumpTrace json` → `scripts/tlc-trace-to-itf.mjs`（`convertF0TlcTraceToItf` 追加）→ 厳格 ADR-015 ITF（`artifacts/m3-witnesses/W0-01..08.itf.json` および固定フィクスチャ `tests/mbt/fixtures/m3-witnesses/W0-01..08.itf.json`）を生成し、`scripts/f0-mvp-witness.mjs`（`scripts/itf-strict.mjs` 使用、補助変数不使用、状態0初期化検証＋全フィールド厳格チェック）で独立検証する：
  - `W0-01`: 1歩止め領有＋先着ボーナス＋接続維持
  - `W0-02`: 2歩通過による中立道路化と別自領の接続
  - `W0-03`: 敵進入による遮断飛び地化（安定収入 +1）と奪還再接続（安定収入 +2）
  - `W0-04`: 1ターン内奪還での再先着 0・安定生産 0（`P-06`/`P-07`）
  - `W0-05`: 撃破進入＋撃破数加算＋接続自領での手番末自動回復（+1）
  - `W0-06`: 領土・経済即時勝利（`EconomicVictory`）
  - `W0-07`: 首都陥落による即時勝利（安定生産・回復を行わないこと）＋決着後凍結
  - `W0-08`: 10T VP 正式決着（`f0_mvp_ten_turns` 上で `VpVictory` または `Draw`）
- `tests/unit/f0-mvp-witness.test.ts` で正例 8 本＋否定テスト群（重複キー・異型キー・初期状態改変・補助変数改変・二重収穫・首都陥落後生産・回復上限超え・凍結破り等）を TDD で実装する。

### 3. `scripts/generate-f0-traces.mjs` と `tests/mbt/` の統合刷新
- `scripts/generate-f0-traces.mjs`: `f0_mvp_integrated`（`f0_mvp_main` と `f0_mvp_ten_turns` の両方または合計 50 本以上、`--seed=20261128` 固定＋`--fresh` 新規シード対応、`max-steps` 40〜60 程度で経済勝利・VP 決着を含む多彩なトレースを生成）を `artifacts/m3-traces/` へ出力する。
- `tests/mbt/state-projection.ts`: M3 の全状態（`turn`, `activePlayer`, `phase`, `remainingSlots`, `status`, `winner`, `victoryReason`, `units` 全項目, `tiles` 4項目 [`owner`, `traffic`, `hasRoad`, `harvestedThisTurn`], `treasury`, `connectedTiles`, `defeatedEnemyCount`, `vpBreakdown`）を **ダミー除外ゼロ** で完全投影・厳密比較するよう更新する（`F1_RULE_OVERRIDES` のような一時回避は撤去し、F0 モデル設定と `RuleConfig` を完全一致させること！）。
- `tests/mbt/replay-runner.ts`・`tests/mbt/witness-set.ts`・`tests/mbt/f0-conformance.test.ts`:
  - 生成トレース 50 本＋固定 Witness 8 本＋（再生成時の）生成 Witness 8 本＋別経路 Witness の全ステップが、状態射影・イベント要約の双方で完全一致することを検証する。
  - **18 種以上の破壊ミュータント**（移動・領有・道路・補給接続・敵遮断・先着・1T二重収穫禁止・安定生産(+2/+1)・自動回復(+1/飛地/海)・首都陥落後生産抑止・経済勝利・10T VP/タイブレーク・撃破数・決着後凍結等）を仕込み、すべて不一致検出＆`tests/regressions/itf/` 自動保存＋クリーンテスト通過を確認する（テスト実行後の `tests/regressions/itf/` は `.gitkeep` のみ清潔に保つこと！）。
- ※旧 `f1-conformance.test.ts` は `f0-conformance.test.ts` へ統合・置換するか、v0.3 M2 の F1 資産は F1 ユニット/形式確認を残しつつ MBT 本線を F0 に切り替えること。

### 4. `scripts/run-m3-quint-suite.mjs` と `docs/handoffs/reports/m3-verification.md`
- `scripts/run-v3-quint-suite.mjs` と同様の安全な高速直列/並列（port 8822 への Apalache は 1 本ずつ、TLA+ 変換後の `tlc2.TLC` のみメモリに収まる範囲で直列または安全な波分け）ランナー `scripts/run-m3-quint-suite.mjs` を作成し、**F1・F2・F3・F0 の全検査＋Witness** を実行して全 `.qnt` の SHA-256 と実測メトリクス（状態数・所要時間・ステップ換算表・制約/未検証範囲）を `docs/handoffs/reports/m3-verification.md` に自動出力する。
  - ※注意：`F2 sea` が 2 時間半かからないよう、`run-m3-quint-suite.mjs` では `F2` の TLC 検査に適切な不変条件（例：`invP05_SupplyMatchesClosure` 側、`NoPowerset` 重複評価なし）を使うか `M3-T01a` 実測値との関係を明記する（ただし `F2` の `.qnt` を変えた場合は全テスト・F2 チェックと SHA-256 整合を必ず維持すること！）。
- `package.json` の `quint:check`, `pretest`, `mbt:traces`, `mbt:fresh`, `quint:verify:all` を M3（F0 統合）対応へ更新する。
- `node scripts/run-m3-quint-suite.mjs` を最後まで完走させて `docs/handoffs/reports/m3-verification.md` を確定させ、`npm run typecheck && npm run quint:check && npm test && npm run mbt:fresh && npm run build` がすべて exit 0 となることを確認。
- `docs/handoffs/tasks/M3-T03-report.md` を作成し、日本語コミット（バッククォート禁止、追加テスト列挙）で `main` にコミットすること。
