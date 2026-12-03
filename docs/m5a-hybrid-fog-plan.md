# M5a 実装・形式検証計画：ハイブリッド霧・プレイヤー別観測射影・情報漏洩ゼロ検証

- **基準ベースライン**: `v0.4-m4b-approved`（`492dbe3`）
- **仕様根拠**: [`docs/decisions/decision-log.md`](decisions/decision-log.md) §10（`M5a-01`〜`M5a-06`）、[`docs/decisions/open-questions.md`](decisions/open-questions.md)（`D-10`）

---

## 1. M5a スコープ境界

### M5a に含めるもの
1. **3 段階タイル可視性と永続スナップショット（`M5a-02` / `D-10`）**:
   - `Unexplored`（未探索・霧）: 地形・特徴・所有・通行・道路/航路・施設・収穫・遺跡探索状況を一切観測に出さない。
   - `Explored`（探索済み・再暗転）: 最後に `Visible` だった時点の `TileSnapshot`（`owner`, `traffic`, `hasRoad`, `harvestedThisTurn`, `ruinsExplored`, `facilities`）＋静的地形・特徴を保持・表示する。
   - `Visible`（現在視界）: 真状態の最新タイル情報をそのまま表示する。
2. **ハイブリッド視界計算（`M5a-03` / `R-FOG-01`）**:
   - `visibleTiles(state, p)`:
     - 自軍が現在領有する全陸マス `t` とその隣接 1 マス（`neighbors(t)`）。
     - 自軍生存部隊 `u` について:
       - `!u.hasMovedThisTurn`（初期配置・手番開始時滞在・前手番終了時到着・手番外）なら `u.pos` と `neighbors(u.pos)`。
       - `u.hasMovedThisTurn`（この手番に移動・進入済み）なら `u.visitedThisTurn` のマス自身のみ（通過途中で周囲 1 マスは開かない）。手番終了時（`EndPlayerTurn` で領有確定し `!hasMovedThisTurn` に戻る時点）に最終滞在マスの周囲 1 マスが開く。
   - `unitSightTiles(state, p)`: `visibleTiles(state, p)` とその隣接 1 マス（1 歩外）。この範囲の敵生存部隊の位置・HP のみを観測可能にする（未探索マス上の 1 歩外敵もタイル属性を伏せたままユニット存在・HP のみ視認可。歩行前長距離攻撃の射程 2 対象は常に `unitSightTiles` 内に含まれる）。
3. **両首都の初期公開（`M5a-04`）**: 開始時に両首都を `explored` へ登録（初期スナップショット保持。相手首都は自軍 `visibleTiles` に入るまで `Explored`、相手首都を起点とした 1 歩外敵部隊検出は行わない）。
4. **経済秘匿・決着時全公開・イベントフィルタ（`M5a-05`）**:
   - `fogEnabled = true && status === "Playing"` の間、相手勢力の `treasury`, `science`, `connectedTiles`, `exploredRuinsCount`, `vpBreakdown` は `null`（非公開）。`status === "Finished"` になった瞬間、全マス `Visible`・全経済・VP・全部隊を完全公開。
   - `projectEventsForPlayer` / `isEventObservableBy`: 視界外の敵移動・施設建設・徴兵・不発・遺跡探索・先着/安定生産・自動回復イベントを相手ログへ漏らさない。
5. **`RuleConfig.fogEnabled`・`M4B_RULE_CONFIG`・後方互換（`M5a-06`）**:
   - `DEFAULT_RULE_CONFIG` に `fogEnabled: true` を追加し、`M4B_RULE_CONFIG`（`fogEnabled: false`、その他 M4b 規定値）を新設。`M3_RULE_CONFIG`・`M4A_RULE_CONFIG` も `fogEnabled: false`。既存 `F0`/`F4`/`F5` MBT および既存 16 本の `.qnt`（M1〜M4b）を完全無変更で維持する。
6. **形式モデル `F6`・MBT・Web UI・独立監査 `M5a-A01`**:
   - `formal/f6_hybrid_fog.qnt`・`formal/witnesses/f6_witnesses.qnt`（`W6-01`〜`W6-06`）・`tests/mbt/f6-*`＋20+霧ミュータント・Web 視点切替＆霧描画・`docs/glossary.md`・Codex 独立監査（`APPROVE`）。

### M5a に含めないもの（後続工程）
- 決定論ヒューリスティック AI 対戦（**M5b**：M5a 完了・承認後にすぐ着手）
- 本番 UI レイアウト改善（`P2-UI-LAYOUT`）・本制作アート・BGM/SE

---

## 2. 新規型・API 設計（`src/core/observation.ts`）
- `TileVisibility = "Unexplored" | "Explored" | "Visible"`
- `TileSnapshot`: `{ owner, traffic, hasRoad, harvestedThisTurn, ruinsExplored, facilities }`
- `FogPlayerMemory`: `{ exploredTiles: readonly TileId[], snapshots: Readonly<Record<TileId, TileSnapshot>> }`
- `FogState`: `Readonly<Record<PlayerId, FogPlayerMemory>>`（`EngineState.fog` に保持・凍結）
- `ObservedTile` / `ObservedUnit` / `PlayerObservation`（`viewer: PlayerId | "God"` への純粋射影、**非干渉性質＝視界外の真状態改変に対して `projectObservation` 出力がビット完全一致**）
- イベントフィルタ: `isEventObservableBy(event, viewer, beforeState, afterState)` / `projectEventsForPlayer(events, viewer, beforeState, afterState)`

---

## 3. `F6` 形式モデル検証性質（`P6-01`〜`P6-08`）と Witness（`W6-01`〜`W6-06`）
- **不変条件 (`P6-01`〜`P6-08`)**:
  - `P6-01`: 視界整合（`Visible` ⊂ `explored`、両首都は常に `explored`、決着後は全タイル `Visible` かつ `explored`）
  - `P6-02`: スナップショット整合（`Visible` タイルのスナップショットは真状態と常時完全一致、`Unexplored` タイルにスナップショットを持たない）
  - `P6-03`: 探索単調性（`before.explored ⊆ after.explored` — 一度開いたマスは忘れられない）
  - `P6-04`: 通過非周囲公開（`hasMovedThisTurn == true` の移動直後、到着マスの外隣が他の自軍視界源に入っていなければ `Visible` にならず、手番終了で到着確定した時点で周囲 1 マスが開く）
  - `P6-05`: 1歩外敵視認・距離2長距離射撃整合（`unitSightTiles` 外の敵部隊は観測ユニットに含まれず、歩行前距離 2 の敵は常に `unitSightTiles` 内に入る）
  - `P6-06`: **情報漏洩ゼロ／観測非干渉性**（`visibleTiles(p)` 外かつ `unitSightTiles(p)` 外での敵状態変更・視界外経済変更により、進行中 `p` の観測射影が変わらないこと。再暗転マスの敵改変は `Visible` になるまでスナップショットへ漏れない）
  - `P6-07`: `F5` コア規則・`P6-08` 決着後凍結＆全公開整合
- **Witness (`W6-01`〜`W6-06`)**:
  - `W6-01`: 初期状態（両首都探索済み、敵部隊は1歩外外で非視認、中立秘匿）→ 移動1歩目で途中マス自身のみ晴れ周囲未公開 → 手番終了で周囲1マス公開
  - `W6-02`: 一度開いたマスから部隊が去り敵が踏んでも `Explored` の旧スナップショットが保たれ（非漏洩）、自軍が再接近した瞬間に最新へ更新される
  - `W6-03`: `unitSightTiles`（1歩外）で未探索タイル上の敵部隊を視認でき、離脱で消え、歩行前距離 2 長距離攻撃が視認可能対象と整合
  - `W6-04`: 視界外での敵追加研究・技術・資金変動中に相手観測の経済が秘匿され続ける
  - `W6-05`: 決着時（`CapitalFall` または `ScienceVictory`）に全タイル `Visible` かつ双方経済/VP が即座に全公開される
  - `W6-06`: 透過/非透過（`fogEnabled = false` のときは全タイル `Visible`・秘匿なし）との対比境界

---

## 4. タスク構成と担当モデル
1. **`M5a-T01`（Opus 5.5）**: `formal/f6_hybrid_fog.qnt`・`formal/witnesses/f6_witnesses.qnt`・`scripts/{m5a-checks,f6-hybrid-fog-witness,run-m5a-quint-suite}.mjs`・`docs/handoffs/reports/m5a-verification.md`・`tests/unit/f6-hybrid-fog-witness.test.ts` + 軽量ゲート 1
2. **`M5a-T02a`（Opus 5.5）**: `src/core/observation.ts`・`RuleConfig.fogEnabled`・`M4B_RULE_CONFIG`・`EngineState.fog` 統合・F0/F4/F5 後方互換固定・TDD 単体テスト `tests/unit/core-m5a-fog.test.ts`
3. **`M5a-T02b`（Sonnet 5.5）**: `tests/unit/core-m5a-rules.test.ts`・`tests/unit/core-m5a-property.test.ts`（情報漏洩ゼロ/非干渉 `fast-check`）・`tests/unit/core-purity.test.ts` 更新・`docs/handoffs/tasks/M5a-T02-report.md`
4. **`M5a-T03`（Opus 5.5）**: `tests/mbt/models/f6_fog_mbt.qnt`・`scripts/generate-f6-traces.mjs`・`tests/mbt/f6-*.ts`・20+霧ミュータント + 軽量ゲート 2
5. **`M5a-T04`（Sonnet 5.5）**: Web UI（霧トグル・視点切替・SVG 3段階霧＋1歩外敵・秘匿 HUD・フィルタログ・`docs/glossary.md`）＋ Chrome headless 3 ビューポート検証
6. **`M5a-A01`（Codex GPT-6.2 Sol / GPT-6 Luna）**: 独立監査・是正ループ（`APPROVE` まで）＋ Step 6 最終確認
