# タスク指示書 M3-T01a: `F2_road_supply` 形式モデルと厳格 ITF デコーダ共通化

- 対象リポジトリ: `/Users/aoitan/workspace/100apps/10-turn-4x`
- ブランチ: `main`
- 担当モデル: **Claude Code（Opus 5.5）**
- 参照計画・決定:
  - `docs/m3-supply-economy-plan.md`
  - `docs/decisions/decision-log.md` §6〜§7（`M3-01`, `M3-04`）
  - `docs/decisions/open-questions.md`（`C-01`, `C-02`, `I-03`）
  - `formal/f1_turn_types.qnt`, `formal/f1_turn_movement.qnt`, `scripts/f1-turn-witness.mjs`

---

## 開発規約（厳守）

1. **TDD 順守**: 失敗テスト先行（Red）→ 最小実装（Green）→ リファクタ。
2. **日本語コミット規約**: 日本語メッセージ、**バッククォート（`）禁止**、追加・更新したテスト列挙。
3. **直列実行・ポーリング禁止**: `Apalache` と `TLC` は必ず1本ずつ直列実行する。`while` / `until` ポーリングループ禁止。
4. **M3 スコープ厳守**: 経済・先着・回復・VP は `M3-T01b` 側で扱う。M4+ 要素を入れない。

---

## 作業内容

### 1. 共通厳格 ITF デコーダの抽出（`scripts/itf-strict.mjs`）
- `scripts/f1-turn-witness.mjs` から汎用厳格 ITF プリミティブ（`isPlainObject`, `exactObject`, `itfInt`, `itfStr`, `itfBool`, `itfUnit`, `itfTagged`, `itfEnum`, `itfOwner`, `itfSet`, `itfMap`, `variable`, `expectKeys`, `mapValues` 等）を `scripts/itf-strict.mjs` に抽出し、`f1-turn-witness.mjs` がそれをインポートする形へ整理する。
- `tests/unit/f1-turn-witness.test.ts` が 100% そのままパスすることを確認すること。

### 2. 盤面定数追加と `formal/f2_road_supply.qnt` 作成
- `formal/f1_turn_types.qnt` に `BOARD_3X3_HEX`（`src/core/map-graph.ts` の `GRID3X3_HEX` と完全一致：3×3 odd-r、地形 `[M, S, L, L, L, L, L, S, M]`、首都 A:2, B:6、初期領有 A:[2,5], B:[3,6]、初期部隊 A0:2, A1:5, B0:6, B1:3）を追加するか、`f2_road_supply.qnt` 内に定義する（既存 `f1_turn_types.qnt` の既存定義・テストを壊さないこと）。
- `formal/f2_road_supply.qnt` を作成する。責務は **道路・航路（閾値 2）と補給接続・遮断・再接続・海非領有** の検証に特化（戦闘 HP や経済は除外し、2 歩移動を含む移動＋領有確定＋手番交代をモデル化）。
- パラメータ設定（2 本のモジュールインスタンス）:
  1. `f2_road_supply_land`: `BOARD = BOARD_2X4_HEX`, `SEA_PASSABLE = false`, `MAX_TURNS = 3`
  2. `f2_road_supply_sea`: `BOARD = BOARD_3X3_HEX`, `SEA_PASSABLE = true`, `MAX_TURNS = 3`（海タイル `1, 7` への進入・航路化・海路遮断/退去再接続を検証）
- 補給接続定義（`M3-04` / `C-01`）:
  - 勢力 `p` の通過可能条件：`!hasEnemyUnit(t, p) and (tiles.get(t).owner == Some(p) or (tiles.get(t).owner == None and tiles.get(t).hasRoad))`（`t == capitals.get(p)` も通過可能条件の自領に含まれるが、敵が首都にいる場合は敵領になる手番末に即決着となる前提。ただし手番途中で敵が空き首都を通過する間は `!hasEnemyUnit` で遮断される）。
  - `connectedTiles[p]` は `capitals.get(p)` から通過可能マスのみで有界 `foldl` BFS で到達できる `owner == Some(p)` の集合として状態（またはステップ毎計算値）に持つ。
  - **2歩移動を維持する**（1歩移動に縮約しない：中立マス通過での共有道路化を発生させるため）。
- **同語反復を禁止した検証性質**:
  - **P-04（道路・航路の不変性と履歴整合）**: 補助変数（実際の進入イベントから累積した `actualEntries: TileId -> int`）を持ち、`hasRoad == (actualEntries >= ROAD_THRESHOLD)`、単調非減少、`owner` が A/B/None の間で変わっても `hasRoad` が維持されることを検証。
  - **P-05（接続定義の非同語反復検証）**: BFS で求めた `connectedTiles[p]` が、**BFS とは独立の閉包・非漏れ述語**と一致することを検証する：
    1. （閉包の完全性）`capitals[p]` が敵非占有の自領なら `capitals[p] ∈ reachable[p]`、かつ `reachable[p]` に隣接する任意の通過可能マス `u` も `reachable[p]` に含まれること（漏れゼロ）。
    2. （最小性・誘導）任意の非到達マスは `capitals[p]` から通過可能パスを持たないこと（または到達集合が「首都を含む閉じた最小集合＝反復ステップ到達集合」および隣接カット条件で過大評価ゼロであること：具体的には `reachable` 以外の全タイルから 1 歩でも `reachable` へ通過可能辺がつながらないこと＝カット成立、かつ `connectedTiles[p]` == `reachable[p].filter(owner == Some(p))`）。さらに、非到達集合内の各タイルからの逆方向閉包／カット確認により孤立ループの誤混入がないことを保証。
  - **P-10（海マス非領有＋航路化）**: 任意の海マスで `owner == None` を常に維持し、`SEA_PASSABLE = true` 設定で `hasRoad` が `true` になっても `owner == None` のままであること。
  - **負例 TLC（3 件、すべて終了コード 1 で期待性質が破れること）**:
    1. `stepResetRoadOnCapture`（所有変更で `hasRoad` をリセットする誤り）→ `P-04` 違反
    2. `stepIgnoreEnemyBlockade`（敵ユニット遮断を無視して接続を算出する誤り）→ `P-05` 違反
    3. `stepCaptureSeaTile`（`SEA_PASSABLE = true` 時に手番末で海を領有する誤り）→ `P-10` 違反

### 3. `formal/witnesses/f2_witnesses.qnt` と `scripts/f2-supply-witness.mjs`
- 4 本の Witness を Apalache で生成し、`W2-01..W2-04.itf.json` として `artifacts/m3-witnesses/` へ出力可能にする：
  - `W2-01`（陸・2×4）: **中立陸マス 2 歩通過による共有道路化とそれを通じた接続**（A が中立マス `t` を通過して別マスに着地し領有せず、B または A が再度通過/進入して `t` が中立 `None` のまま `hasRoad = true` になり、別の自領タイルを首都へ接続するトレース）。
  - `W2-02`（陸・2×4）: **接続中の自国領が敵部隊進入または敵領化により遮断され、飛び地化するトレース**（連続する2状態またはターン間で「接続状態だった自領タイルが、まだ自領のまま非接続（飛び地）へ落ちる」変化を含む）。
  - `W2-03`（陸・2×4）: **一度飛び地になった自国領が、奪還または接続マスの再獲得により再接続されるトレース**。
  - `W2-04`（海解禁・3×3）: **海マスへの進入・累計2回通行による航路化（`hasRoad == true`）・しかし `owner == None` 維持、かつ航路上の敵退去による再接続（または航路経由の自領接続）**。
- `scripts/f2-supply-witness.mjs`（`scripts/itf-strict.mjs` 使用、補助変数不使用、状態0の初期化チェック＋生状態遷移チェック）と `tests/unit/f2-supply-witness.test.ts`（正例＋改変/偽造否定テスト各複数件）を TDD で実装すること。

### 4. `package.json` スクリプト追加と検証（`ADR-M3-01` 準拠）
- **重要追記（`ADR-M3-01`）**:
  - `formal/f2_road_supply.qnt` に、`.powerset()` を含まない距離 witness 方式の独立閉包述語 `invP05_SupplyClosureNoPowerset` を追加すること（TLC 全探索では `invP05_SupplyMatchesClosure` ＋ `invP05_SupplyClosureNoPowerset`、Apalache 有界チェック `--max-steps=2` かつ `JVM_ARGS=-Xmx8G` では `invP05_SupplyClosureNoPowerset` を含む集合を検査して OOM を回避する）。
  - `W2-01`〜`W2-04` の ITF 生成は、`scripts/run-v3-quint-suite.mjs` と同じ **Apalache TLA+ 変換 → `tlc2.TLC -dumpTrace json` → 厳格 ITF 変換（`scripts/tlc-trace-to-itf.mjs` を汎用化するか F2 用ラッパー・コンバータを使用）→ `scripts/f2-supply-witness.mjs`（`scripts/itf-strict.mjs` 使用）で独立検証** 方式を採用すること。
  - `scripts/run-f2-checks.mjs` で `JVM_ARGS=-Xmx8G` を設定し、Apalache サーバー（port 8822）と TLC が絶対に競合しない順で直列実行すること。
- `package.json` に `formal:typecheck:f2`, `formal:test:f2`, `formal:simulate:f2` 相当を追加し、`npm run quint:check` に組み込むこと。
- 以下の直列検証（Apalache / TLC は順番に実行し、ログを `docs/handoffs/tasks/M3-T01a-report.md` に記録）を完了すること：
  - `npm run typecheck`
  - `npm run quint:check`
  - `npm test`
  - `f2_road_supply_land` / `f2_road_supply_sea` の TLC 全探索（生成・distinct 状態数・深さ・所要時間を記録）＆ Apalache 有界検査＆負例 TLC 3 件（すべて exit 1）
  - `W2-01`〜`W2-04` の TLC `-dumpTrace json` → 厳格 ITF 生成（`artifacts/m3-witnesses/W2-01..04.itf.json`）と `scripts/f2-supply-witness.mjs` 検証通過
- 変更を日本語コミット（バッククォート禁止、追加テスト列挙）で `main` にコミットすること。
