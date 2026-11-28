# タスク指示書：M4a-T01（形式モデル F4_domestic_combat と Witness 8本）

- **担当実装役**: Claude Code（**Opus 5.5**）
- **根拠**: [`docs/m4a-domestic-terrain-plan.md`](../../m4a-domestic-terrain-plan.md)、[`docs/decisions/decision-log.md`](../../decisions/decision-log.md) §8（`M4a-01`〜`M4a-09`）、[`docs/decisions/open-questions.md`](../../decisions/open-questions.md)
- **報告先**: [`docs/handoffs/tasks/M4a-T01-report.md`](M4a-T01-report.md)

---

## 0. 厳守事項（スコープ・手順・ツール衛生）

1. **既存の `.qnt` ファイル（`formal/f0_*`, `formal/f1_*`, `formal/f2_*`, `formal/f3_*`, `formal/poc_*`, `formal/toolchain-smoke.qnt`, `formal/witnesses/f0_*`, `f1_*`, `f2_*`, `f3_*`）は一切編集しないこと**。既存の M3 SHA-256 ハッシュを維持する。
2. **Apalache と TLC は絶対に同時起動しない（直列実行厳守）**。TLC 実行はすべて既存の `scripts/formal-checks.mjs`（`compile -> SIGTERM -> close -> JVM不在確認 -> tlc2.TLC`）および `scripts/itf-strict.mjs` を再利用すること。
3. **TDD（Red → Green）および探索性確認**（負例テストで壊れた遷移が不変条件/時相性質で確実に弾かれること、Witness で全主要事象に到達すること）。
4. **コミット規約**: 日本語コミットメッセージ、バッククォート禁止、追加テスト列挙。

---

## 1. 実装対象と契約仕様

### 1) `formal/f4_domestic_combat.qnt`

M4a の新規規則を統合モデルとして形式化する。状態空間が TLC で現実的な時間（数分以内）に収まるよう、コンパクトな対称ヘクス盤面（例：2×5 odd-r 10マス、または全5種 `LandFeature` を対称配置した 8〜10マスの無向ヘクスグラフ）とパラメータ化マシン `f4_machine(...)` を設計すること。

**必須ルール（`decision-log.md` §8 に完全準拠）**:
1. **7地形（`LandFeature` + `Terrain`）**:
   - `Plain`, `Forest`, `Hill`, `Resource`, `Ruins`（および `Mountain`, `Sea` は既存仕様どおり）。
   - `Resource`: 基礎産出に加え、先着資金 `+RES_FIRST_T`・接続安定資金 `+RES_CONN_T`・飛地安定資金 `+RES_ENC_T`、および先着科学 `+RES_FIRST_S`・接続安定科学 `+RES_CONN_S`・飛地安定科学 `+RES_ENC_S`。
   - `Ruins`: 未踏破（`!ruinsExplored`）の遺跡を手番終了時の領有確定（`captureStations`）で初めてどちらかが領有したとき1回だけ `ruinsExplored = true`・`exploredRuinsCount[p] += 1`・資金 `+RUINS_T`・科学 `+RUINS_S`。再奪取では再発動しない。
2. **地形バフ（`M4a-03`）**:
   - `Hill`: 攻撃側が `unit.pos == unit.stationedAtTurnStart` のときのみ先制ダメージ `+HILL_BONUS`（反撃には乗らない）。
   - `Forest`: 防衛側がいる `targetTile` が `Forest` のとき、攻撃側の先制ダメージを `-FOREST_REDUCE` 軽減（反撃には適用しない）。
3. **施設3種（`M4a-04` / `D-08`・`C-03`・`D-04`①）**:
   - `Economic`, `Science`, `Defense`。各カテゴリ1マス1基、異種3種重ね置き可。
   - **建設条件（`D-08`）**: `Playing`・`PlayerTurn`・手番側生存部隊・`!actedThisTurn`・`!hasMovedThisTurn`・`mp == MOVE_LIMIT`・`remainingSlots >= 1`・滞在マスが `owner == Some(activePlayer)` の陸マス・未建設・`treasury[activePlayer] >= cost`。解決でコスト引き落とし・`actedThisTurn = true`・`mp = 0`・`remainingSlots -= 1`。
   - **効果**: `Defense` は `targetTile` への先制ダメージをさらに `-DEF_REDUCE` 軽減（森と合算後も**最低ダメージ 1 保証**）。`Defense` は手番終了時領有確定で所有者が他勢力に移ったときに破壊される。`Economic`・`Science` は占領後も残り、手番末の未収穫時に資金・科学を加算（接続／飛地で単価区分）。先着収入は地形基礎産出のみで施設分は含まない（`C-03`）。手番中資金は即時利用可（`D-04`①）。
4. **徴兵と不発（`M4a-05` / `D-09`）**:
   - `Recruit` コマンド：`remainingSlots >= 1` かつ `treasury[activePlayer] >= RECRUIT_COST`。
   - 出現候補：「自軍首都」または「自軍首都に隣接し `connectedTiles[p]` に含まれる自国陸マス」のうち非占有マス（最大ユニット枠 `MAX_UNITS_PER_PLAYER` 例: 3体/陣営 の空きがある前提、または盤上空きで表現）。
   - 空きあり：首都優先・次いで最小IDマス（または候補指定）に新部隊（`hp = INITIAL_HP`, `mp = 0`, `actedThisTurn = true`, `newlyRecruited = true`）を配置し、`RECRUIT_COST` 消費、`remainingSlots -= 1`、`connectedTiles` 再計算。`newlyRecruited` は次手番開始（`startUnit`）で `false` に戻る。
   - 空きなし：**不発（`RecruitMisfired`）**：`remainingSlots -= 1`、`RECRUIT_COST` **不消費**、`treasury +RECRUIT_MISFIRE_T`、`science +RECRUIT_MISFIRE_S`。
5. **行動枠拡張（`M4a-06` / `D-05`）**:
   - 基本枠 `SLOTS_PER_TURN`（例: `3`、縮約時パラメータ化可）＋手番開始時の `treasury` に応じたボーナス枠（`SLOT_THRESHOLDS` 例: `[12, 24]` で `+1` / `+2`）。`maxSlotsThisTurn` として保持し、手番中の資金増減では変えない。
6. **科学基礎・クリティカル・拡張 VP（`M4a-02`・`M4a-07`）**:
   - 接続中の自軍首都で手番末（未収穫時）に `capitalScienceIncome`。
   - 近接攻撃の先制時、`ALLOW_CRIT = true` の設定では通常（`crit = false`）とクリティカル（`crit = true`, `+CRIT_BONUS`）を非決定選択し（または `nondetPicks` に `crit: bool` を記録し）、反撃には乗らない。
   - 10T VP：`接続×4 + 飛地×2 + 資金×1 + 撃破×4 + 施設数×3 + 科学×1 + 遺跡×3`（同点時は従来どおり VP → 接続領土 → 資金 → Draw）。

**検証すべき性質（`P4-01`〜`P4-12` + 時相性質 `propF4Transitions`）**:
- 既存 `P-01`〜`P-12` 相当に加え、`BuildFacility` の移動後禁止・重複禁止・即時費用差引、`Defense` の最低ダメージ 1 と占領破壊、`Economic`/`Science` の占領存続、`Ruins` 高々1回探索、`Recruit` の `newlyRecruited` と不発時の不消費、`D-05` 手番中 `maxSlotsThisTurn` 不変、先着非施設・1T1回収穫を検査。
- 少なくとも3件以上の**負例遷移**（壊れた遷移：`stepBuildAfterMove`、`stepKeepDefenseOnCapture`、`stepDoubleRuins`、`stepRecruitActsSameTurn` 等）と TLC での違反検出を確認すること。
- **重要（M4a-T03 用 `--mbt` 対応）**: `quint run --mbt` で 50 トレースが生成でき、各ステップの操作種別・引数・クリティカル結果・手番末精算が TS 側から `tests/mbt/f4-conformance.test.ts` で一意にリプレイできるよう、`actionTaken` と `nondetPicks` を設計すること。

### 2) `formal/witnesses/f4_witnesses.qnt`（必須 Witness 8本）

すべて TLC（`scripts/formal-checks.mjs` の `witnessCheck`）で反例 ITF を生成し、`scripts/f4-domestic-witness.mjs`（`scripts/itf-strict.mjs` 使用、補助変数を読まず生状態から事象を独立検証）および `tests/unit/f4-domestic-witness.test.ts`（正例＋よく似た負例）で検証すること：

- `W4-01`: 地形バフ（`stationedAtTurnStart` 上の丘＋1／森軽減 vs 移動後バフ無効の比較）
- `W4-02`: 防衛施設による軽減（最低ダメ1）および占領時破壊（同時に経済/科学施設が占領後残ること）
- `W4-03`: 移動前施設建設（`D-08`）＋異種重ね置き＋手番末施設生産（資金＋科学）
- `W4-04`: 徴兵成功（`D-09`：新部隊 `A2` 出現、`newlyRecruited` で同T行動不可、次T行動可）
- `W4-05`: 徴兵満杯不発（`D-09`：枠消費・コスト不消費・資金＋科学小ボーナス）
- `W4-06`: 行動枠の所持金ボーナス（`D-05`：手番開始時所持金閾値達成で次手番の枠数増加、手番中獲得では不変）
- `W4-07`: 資源マス産出（資金＋科学）と遺跡初回探索ボーナス（再奪取では再発動しない）
- `W4-08`: 近接クリティカル（先制時のみ追加ダメージ発生、反撃には乗らない）

### 3) スイート・レポート・`package.json`

- `scripts/m4a-checks.mjs` と `scripts/run-m4a-quint-suite.mjs` を新設（既存 M3 スイートと同じ `formal-checks.mjs` 直列方式）し、`docs/handoffs/reports/m4a-verification.md` を自動生成すること（全件 PASS）。
- `package.json` に `formal:typecheck:f4`、`formal:test:f4`、`formal:simulate:f4`、`quint:verify:m4a` を追加し、`quint:check` に `f4` の typecheck・test・simulate を組み込むこと。

---

## 2. 完了条件・検証コマンド

1. `node scripts/run-m4a-quint-suite.mjs`（全件 PASS、`docs/handoffs/reports/m4a-verification.md` 自動生成、10分以内/妥当な時間内に全探索・Witness 完了）
2. `npm run typecheck && npm run quint:check && npm test`（すべて exit 0）
3. `artifacts/m4a-witnesses/W4-01.itf.json`〜`W4-08.itf.json` が生成・独立チェック済みであること
4. 既存の M1〜M3 `.qnt` ファイルに一切差分がないこと
5. [`docs/handoffs/tasks/M4a-T01-report.md`](M4a-T01-report.md)（状態数・深さ・所要時間・換算表・ADR が必要になった場合はその根拠を記載）を作成し、日本語（バッククォート禁止・追加テスト列挙）でコミットすること
