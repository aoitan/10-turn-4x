# タスク指示書：M4a-T04-fix1a（M4a-A01 指摘 S03・S05・S06 の是正）

- **担当実装役**: Claude Code（**Opus 5.5**）
- **根拠**: [`docs/handoffs/audits/M4a-A01-sol-report.md`](../audits/M4a-A01-sol-report.md)（`M4a-A01-S03` Major・`S05` Minor・`S06` Minor）および [`docs/handoffs/audits/M4a-A01-luna-report.md`](../audits/M4a-A01-luna-report.md)（Pass 2 指摘0件）
- **報告先**: [`docs/handoffs/tasks/M4a-T04-fix1a-report.md`](M4a-T04-fix1a-report.md)

---

## 0. 厳守事項（TDD・不変保護・直列実行）

1. **既存の M1〜M3 の `.qnt` 12本および `src/` 配下は一切変更しないこと**（`M1`〜`M3` SHA-256 を維持）。
2. **Apalache と TLC は絶対に同時起動しない（直列実行厳守）**。
3. **TDD（Red → Green）を厳守**し、`S03` の致死反撃生存変異 `stepSurviveLethalCounter` が修正前モデルで再現（見逃し）することを確認してから `invF4_P08_HpAndCombat`・`propF4Transitions`・負例検査・run テストを実装すること。
4. **コミット規約**: 日本語コミットメッセージ、バッククォート禁止、追加テスト列挙。

---

## 1. 修正対象（3件すべて解消すること）

### 1) `M4a-A01-S03`（Major）：`F4` が致死反撃で攻撃側が生き残る誤遷移を許す問題

- **現状の問題**（`formal/f4_domestic_combat.qnt:715, 1169`）：
  - `invF4_P08_HpAndCombat` は `(not(la.killed) and a.hp > ATK) implies units.get(la.unit).hp == a.hp - ATK` だけを確認しており、`not(la.killed) and a.hp <= ATK`（致死反撃）のとき攻撃側が `hp == 0`・盤外 `OFF_BOARD`・`stationedAtTurnStart == OFF_BOARD`・`not(newlyRecruited)` になることを要求していない。
  - `propF4Transitions` にも反撃致死の検査がないため、`attackerDies = false` にした壊れた遷移が `f4_two_turns` の `allInvariants` と `propF4Transitions` の両方を通過してしまう。
- **要求仕様**:
  - `formal/f4_domestic_combat.qnt` に負例用の壊れた遷移パラメータ（例：`attackWith(..., surviveLethalCounter: bool)` および `stepSurviveLethalCounter`）を追加する。
  - **`invF4_P08_HpAndCombat` 強化**：`TRACK_SNAPSHOT and la.kind == MeleeAttackAction` の中で、`not(la.killed) and a.hp <= ATK` のときに、攻撃側（`units.get(la.unit)`）が消滅（`hp == 0`・`pos == OFF_BOARD`・`stationedAtTurnStart == OFF_BOARD`・`not(newlyRecruited)`）することを要求する（撃破数の +1 は `invF4_P09` で併せて照合）。
  - **`propF4Transitions` 強化**（もし必要・可能であれば要約なしでも、少なくとも攻撃先隣接に攻撃側が残り続けない／あるいは `TRACK_SNAPSHOT = true` の `f4_main` / `f4_two_turns` の `P4-08` ＋ `propF4Transitions` 双方で確実に弾かれる形を確認すること）。`P4-08` は `f4_main`・`f4_two_turns`・`f4_mbt`・Witness すべてで有効。
  - **負例チェック追加**：
    - `formal/f4_domestic_combat.qnt` の `f4_two_turns`（および `f4_mbt` 等）に負例 `run` テスト（`surviveLethalCounterIsRejectedTest`：T2 森 `#4` の B1 へ HP2 の A1 で非会心攻撃し `attackerDies = false` なら `not(invF4_P08_HpAndCombat)` 等）を追加。
    - `scripts/m4a-checks.mjs` に TLC 負例検査 `f4-tlc-neg-survive-counter-p08`（`f4_two_turns` + `stepSurviveLethalCounter` + `["invF4_P08_HpAndCombat"]`、期待：違反 exit 12）を追加。
    - `tests/unit/f4-domestic-witness.test.ts` に独立 JS チェッカーの偽造拒否テスト（致死反撃なのに攻撃側が生存して残る状態列を拒否するテスト）を追加。

### 2) `M4a-A01-S06`（Minor）：Apalache の起動用一時ディレクトリが OS `TMPDIR` に残る問題

- **現状の問題**（`scripts/formal-jvm.mjs:310`、`scripts/formal-checks.mjs:205`）：
  - `apalache-mc` ラッパーが `mktemp -d -t SANYXXXXXXXXXX` で `TMPDIR` 配下に一時ディレクトリを作り、サーバー停止後も空ディレクトリが OS の `TMPDIR` に残る。
- **要求仕様**:
  - `scripts/formal-checks.mjs` の `runChecksSerially` が管理する一時ディレクトリ `tmp`（または `formal-jvm.mjs` のセッションが管理する一時ディレクトリ `sanyTmp`）を用意し、`env` に `TMPDIR: sanyTmp`（および必要なら `JVM_ARGS` に `-Djava.io.tmpdir=...`）を渡して起動すること。
  - `withApalacheServer` / `runChecksSerially` の `finally` ブロックで、JVM 停止確認後、成功・失敗を問わずその管理用一時ディレクトリを確実に削除し、OS 標準の `TMPDIR` に `SANY*` ディレクトリを1つも残さないこと。
  - `scripts/formal-jvm.test.ts`（または既存ランナーユニットテスト）に、`TMPDIR` がセッション管理下になり終了後に掃除されることを確かめる単体テストを追加すること。

### 3) `M4a-A01-S05`（Minor）：`f4_ten_turns`・検証レポート・`f4_combat_mbt` の記述と実行条件の不一致

- **現状の問題**（`formal/f4_domestic_combat.qnt:1647`、`scripts/run-m4a-quint-suite.mjs`、`docs/handoffs/reports/m4a-verification.md#制約未検証の範囲`、`scripts/generate-f4-traces.mjs:73`、`tests/mbt/models/f4_combat_mbt.qnt:10`）：
  - `f4_ten_turns` 末尾コメントや `m4a-verification.md` が、10T の盤上操作を「F4 シミュレーションや MBT で補う」と読める表現になっているが、実際には `f4_mbt` は `MAX_TURNS = 2`、補完 `f4_combat_mbt` は `3`、Witness 最長は `4` であり、10T の盤上操作付き遷移は現行 F4 の TLC / シミュレーション / MBT の未検証範囲である。
  - `TRACK_SNAPSHOT = false`（`f4_ten_turns`）で非活性になる項目に、`P4-09` の `afterEnd` を条件に含む経済勝利チェック（`invF4_P09_VictoryAndVp` の `(afterEnd and status == Playing) implies ecoW == NoWinner`）が抜けている。
  - レポート末尾・説明における MBT トレース生成インスタンス名として、`f4_mbt` と `f4_combat_mbt` を正確に明記し、`f4_combat_mbt.qnt` の `idleStep` コメントを実際の `MAX_TURNS = 3` 設定に一致させること。
- **要求仕様**:
  - 上記すべての箇所（`formal/f4_domestic_combat.qnt`、`tests/mbt/models/f4_combat_mbt.qnt`、`scripts/run-m4a-quint-suite.mjs`）を一字一句矛盾なく訂正し、`node scripts/run-m4a-quint-suite.mjs` を直列実行して `docs/handoffs/reports/m4a-verification.md` を自動再生成すること（`docs/handoffs/tasks/M4a-T01-report.md` / 関連計画記述に波及が必要なら併せて事実整合する、ただし M1〜M3 の既存ファイルは触らない）。

---

## 2. 完了条件・検証コマンド

1. `node scripts/run-m4a-quint-suite.mjs`（全件 23/23 PASS、`docs/handoffs/reports/m4a-verification.md` 自動再生成）
2. 実行前後で OS 標準の `TMPDIR` に新規の `SANY*` 一時ディレクトリが残らないこと
3. `npm run typecheck && npm run quint:check && npm test && npm run mbt:fresh && npm run mbt:f4:fresh && npm run build`（すべて exit 0）
4. 既存の M1〜M3 `.qnt` 12本の SHA-256 無改変、`src/` 無変更、`tests/regressions/itf/` は `.gitkeep` のみ
5. [`docs/handoffs/tasks/M4a-T04-fix1a-report.md`](M4a-T04-fix1a-report.md) を作成し、日本語（バッククォート禁止・追加テスト列挙）でコミットすること
