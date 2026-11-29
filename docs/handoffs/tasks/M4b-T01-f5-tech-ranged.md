# タスク指示書：M4b-T01（F5 形式モデル・Witness・TLC 全探索スイート）

- 対象フェーズ: M4b Step 1（形式仕様検証）
- 担当モデル: Claude Code（Opus 5.5）
- 根拠資料:
  - `docs/decisions/decision-log.md` §9（`M4b-01`〜`M4b-06`）
  - `docs/decisions/open-questions.md`
  - `docs/m4b-tech-ranged-plan.md`
  - 参照パターン: `formal/f4_domestic_combat.qnt`, `formal/witnesses/f4_witnesses.qnt`, `scripts/m4a-checks.mjs`, `scripts/f4-domestic-witness.mjs`, `scripts/run-m4a-quint-suite.mjs`, `tests/unit/f4-domestic-witness.test.ts`

---

## 0. 厳守事項（必ず守ること）

1. **既存 14 本の `.qnt` ファイル（`formal/poc_minimal.qnt`, `toolchain-smoke.qnt`, `f1_*`, `f2_*`, `f3_*`, `f0_*`, `f4_*`, `formal/witnesses/f0..f4_*`）は 1 バイトも変更禁止**。`scripts/run-m4a-quint-suite.mjs` や `docs/handoffs/reports/m4a-verification.md` も変更禁止。
2. **プロセス衛生と OS `TMPDIR` 保護（`ADR-M3-01` / `M4a-A01-S06`）**:
   - `scripts/formal-jvm.mjs` と `scripts/formal-checks.mjs` を再利用し（必要なら F4 既存動作を壊さない最小汎用化のみ可）、`apalache-mc` ラッパーは使わず `runWithSessionTmp`＋`java` 直接起動を使うこと。
   - Apalache（port 8822）と TLC は絶対に直列実行とし、スイート実行前後の OS `TMPDIR` 内 `SANY*` 増加が `0` 件であること。
3. **TDD・正確性（`M4a-A01-S03`・`S05` 教訓の最初から完全適用）**:
   - 致死反撃時（近接・長距離とも）の攻撃側消滅・盤外化を不変条件（`P5-08`）と時相性質（`propF5Transitions`）の両方で検証すること。
   - 生成される `docs/handoffs/reports/m4b-verification.md` のステップ換算表「部隊（操作できる）」欄は、TLA+ 実インスタンスの `PLOTTABLE` ID 数と 100% 一致させ、要約検査対象列挙や制約節にも齟齬を残さないこと。
4. 日本語コミット規約を厳守し、**コミットメッセージにはバッククォートを含めず**、追加テスト一覧を記載すること。

---

## 1. 実装対象と `F5` モデル仕様

### 1.1 `formal/f5_tech_ranged.qnt`

1. **盤面とインスタンス構成**:
   - `BOARD_2X6_F5`（12 マス相当、または山・海・森・丘・資源・遺跡・A/B 首都と初期領を持つ 2×6 ヘクス/隣接グラフ）：**山越し距離 2 の長距離攻撃**（中間マスに `Mountain` を挟んだ距離 2 ペアが存在）、**海マス**（`Navigation` 解禁後に進入・累計 2 回で航路化可能）、**森・丘・資源・遺跡** が最小盤面内で自然に試せるように設計すること。
   - `F5_MODEL_CONFIG`（必要に応じて 10分以内で TLC 全探索が収束するようコスト等をスケール調整し、`DEFAULT_RULE_CONFIG` との換算表をレポート §6 に明記すること。ただし閾値・比率・性質は同一であること。例：科学コスト `2` または `3` / 中世 `4` や `F4_MODEL_CONFIG` と同様の小コスト等も検討可、ただし M4b 仕様の本質である「先行 3 系統各コスト・中世は 2 系統以上＋高コスト」「追加研究は資金消費で通常/半減」「伝播は初解禁から `+2` ターン後」を厳密に保持すること）。
2. **必須ルール実装**:
   - **技術 4 種 (`TechId`)**: `"Combat" | "Navigation" | "Domestic" | "Medieval"`
   - **`UnlockTech(tech)`**:
     - 行動枠消費 `0`、科学即時消費。すでに自軍解禁済みなら不可。`Medieval` は先行 3 系統の自軍解禁数 `>= 2` が必須。
     - 世界初解禁ターン（`firstUnlockedTurn`）が未設定なら現在の `turn` を記録。
     - `Combat` 解禁時：自軍首都が自領（`owner == Some(p)`）かつ `defenseFacility == false` なら、費用 0・行動枠 0 で `defenseFacility = true` を自動付与。
     - `Medieval` 解禁時：即座に `status = Finished, phase = GameOver, winner = winnerOf(p), victoryReason = ScienceVictory` で決着（`frozen`）。
   - **技術伝播（`EndPlayerTurn` の次手番開始処理内）**:
     - 先行 3 系統のみ対象（`Medieval` は絶対に伝播しない）。
     - 次プレイヤー `nextP`・次ターン `nextTurn` において、`tech` を未解禁かつ `firstUnlockedTurn != NONE` かつ `nextTurn >= firstUnlockedTurn + TECH_SPREAD_DELAY`（`= 2`）なら自動解禁する。
     - `Combat` が伝播した際も、`nextP` の首都が自領かつ防衛未設置なら `defenseFacility = true` を自動付与する。
   - **`AdditionalResearch(isFumble)`**:
     - 行動枠 `1`＋資金コスト消費。`isFumble` は Quint 内で非決定（`false` なら通常獲得、`true` なら半減獲得、例 `4` / `2` または `F5_MODEL_CONFIG` で 2:1 比率）。
     - D-05 により手番開始時に確定した `maxSlotsThisTurn` は変えない。
   - **`RangedAttack(unit, target)`**:
     - `Combat` 解禁必須（`defenseRequiresCombatTech` に基づく防衛施設建設制限も同様）。
     - 歩く前のみ（`!acted && !hasMoved && mp == moveLimit`）、行動枠 `1` 消費、`acted = true, mp = 0`。
     - グラフ最短距離ちょうど `2` ヘクス（`u.pos != target && !adj(u.pos, target) && neighbors(u.pos).exists(m => adj(m, target))`、山越し・海越し可）かつ敵生存部隊がいるマスのみ指定可。
     - クリティカルなし。先制ダメージ `max(1, RANGED_ATK + hillBonus(手番開始時丘+1) - forest(目標森-1) - defense(目標防衛-1))`。
     - 撃破しても攻撃側は進入せず、通行回数も増えない。
     - 目標が生存し目標マスに防衛施設がある場合のみ長距離反撃発生：ダメージ `max(1, RANGED_COUNTER - atkForest - atkDef)`（会心なし）。攻撃側致死時は `hp = 0, pos = OFF_BOARD, stationedAtTurnStart = OFF_BOARD, newlyRecruited = false`・敵撃破数加算。
     - 撃破による遮断解除を反映し `connectedTiles` 再計算（首都陥落は発生しない）。
   - **`Navigation` と海進入**:
     - `seaPassable == false`（既定）のとき、海マスへ移動できるのは `Navigation` 解禁済みの勢力のみ（`P5-10`）。累計 2 回通行で航路化、海マスは非領有・施設不可・生産不可。
   - **`Domestic` と施設生産**:
     - `Domestic` 解禁済み勢力の経済・科学施設は、安定生産で接続/飛地に `+1` 上乗せ（先着収入は地形基礎のみを維持）。
   - **M4b VP**: 解禁技術数 × `vpPerTech` を 10T VP に加算。
3. **検証性質 `P5-01`〜`P5-12` と時相性質・負例遷移**:
   - `allInvariants`（`P5-01`〜`P5-11`）＋ `propF5Transitions` ＋ `propF5_P12_EventuallyFinished`（weakFair 10T 決着）
   - 必須負例 TLC（`violation` 期待、終了コード 12/13）を最低 10 本用意（例: 前提不足の中世解禁、中世技術の伝播、未解禁勢力の長距離攻撃、未解禁勢力の防衛施設建設、移動後長距離攻撃、距離1/3への長距離攻撃、未解禁勢力の海進入、防衛施設なし長距離反撃、致死長距離/近接反撃時の攻撃側HP残存、決着後解凍、10T停滞）。
4. **目的別 TLC インスタンス分割（各 10 分以内収束、実測合計目安 5〜8 分以内）**:
   - 例: `f5_ranged_combat`（1T〜2T、`Combat` 解禁済または解禁＋長距離/防衛反撃・山越し）、`f5_tech_spread`（3T、`UnlockTech`・`TechSpread`・`AdditionalResearch`・`Domestic`）、`f5_navigation`（`Navigation`・海進入・航路化）、`f5_medieval_victory`（先行2系統→`Medieval` 即時 `ScienceVictory`）、`f5_ten_turns`（10T 縮約、weakFair 完走）、および `f5_mbt`（MBT / `quint run --mbt` 用総合インスタンス）。
   - **注意**: 各 TLC 全探索がディスク・時間とも余裕をもって完走するよう設計・実測確認すること（`ADR-M4a-01` 踏襲、`ADR-M4b-01` が必要ならレポートに記録）。

### 1.2 `formal/witnesses/f5_witnesses.qnt`（`W5-01`〜`W5-08`）

以下 8 本の Witness を定義し、TLC `-dumpTrace json` で生成して `artifacts/m4b-witnesses/W5-01..08.itf.json` と `tests/mbt/fixtures/m4b-witnesses/W5-01..08.itf.json` を同期させること：
- `W5-01`: `Combat` 解禁（首都自動防衛付与）→ 山越し距離 2 の長距離攻撃
- `W5-02`: 防衛施設付き目標への長距離攻撃と長距離反撃（双方被弾確認）
- `W5-03`: `Navigation` 解禁 → 海マス進入＆累計2回で航路化
- `W5-04`: `Domestic` 解禁 → 経済/科学施設の `+1` 増産効果確認
- `W5-05`: 先行技術の 2 ターン後自動伝播（`Combat` 伝播時の相手首都自動防衛付与含む）
- `W5-06`: `AdditionalResearch` の通常成功および 0.5 倍ファンブルの双方発生
- `W5-07`: 先行 2 系統解禁 → `Medieval` 解禁による即時 `ScienceVictory`
- `W5-08`: 防衛施設建設・長距離と `Medieval` 非伝播（または未解禁時の拒否境界）

各 Witness に Quint `run` テスト（正例＆境界負例）を併設すること。

### 1.3 スクリプト・テスト・`package.json`・`docs/handoffs/reports/m4b-verification.md`

- `scripts/f5-tech-ranged-witness.mjs`: 補助変数を使わず観測状態の差から `W5-01`〜`W5-08` を独立検証する厳格 JS チェッカー。
- `scripts/m4b-checks.mjs` & `scripts/run-m4b-quint-suite.mjs`: 全 TLC・負例・Witness を直列実行し、`docs/handoffs/reports/m4b-verification.md` を自動生成する（全 16 本の `.qnt` SHA-256、実 `PLOTTABLE` ID 数、`TRACK_SNAPSHOT` 適用範囲を正確に記載）。
- `package.json`: `formal:typecheck:f5`, `formal:test:f5`, `formal:simulate:f5`, `quint:verify:m4b` を追加し、`quint:check` に F5 の typecheck / test / simulate を組み込む。
- `tests/unit/f5-tech-ranged-witness.test.ts`: 厳格チェッカー＋境界テスト＋固定フィクスチャ一致確認テストを作成。

---

## 2. 完了チェックリストとレポート提出

1. `node scripts/run-m4b-quint-suite.mjs`（直列実行・exit 0・全件 PASS・OS `TMPDIR` の `SANY*` 増減 0 件）
2. `shasum -a 256 formal/*.qnt formal/witnesses/*.qnt`（既存 14 本が `m4a-verification.md` と 100% 一致、新規 2 本が `m4b-verification.md` と一致）
3. `npm run typecheck && npm run quint:check && npm test && npm run build` すべて exit 0
4. `ls -la tests/regressions/itf/` が `.gitkeep` のみ
5. `docs/handoffs/tasks/M4b-T01-report.md` を作成（TLC 状態数・時間・`--max-steps` とターン数の換算表・`F5_MODEL_CONFIG` と `DEFAULT_RULE_CONFIG` の対応表・全 Witness 結果・追加テスト一覧を記載）し、日本語コミット（バッククォートなし・追加テスト列挙）で `git commit` すること。
