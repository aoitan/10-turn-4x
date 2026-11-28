# タスク指示書：M3-T04-fix3（M3-A01 再監査2 残存 Minor 2件の是正）

- **担当実装役**: Claude Code（**Sonnet 5.5**）
- **根拠**: [`docs/handoffs/audits/M3-A01-audit-report.md`](../audits/M3-A01-audit-report.md)（再監査2：`REQUEST_CHANGES`、Blocker 0 / Major 0 / Minor 2 / Question 0）
- **報告先**: [`docs/handoffs/tasks/M3-T04-fix3-report.md`](M3-T04-fix3-report.md)

---

## 0. 厳守事項（スコープ・手順）

1. **形式モデル（`formal/*.qnt`・`formal/witnesses/*.qnt`）および `src/` 配下は一切編集しない**。12本の `.qnt` ファイルの SHA-256 ハッシュは [`docs/handoffs/reports/m3-verification.md`](../reports/m3-verification.md) と完全一致を維持すること。
2. `v0.2-m2-approved`・`v0.3-m2-approved`・`docs/spec/game-design-v0.2.md` は触らないこと。
3. **コミット規約**: 日本語コミットメッセージ、バッククォート禁止。

---

## 1. 修正対象（Minor 2件を完全解消すること）

### 1) `S04`（Minor）：`f0_mvp_ten_turns`（`TRACK_SNAPSHOT = false`）の説明と `propF0Transitions` の実式の一致

- **修正ファイル**: `scripts/run-m3-quint-suite.mjs`（131〜137行付近）→ 直列再実行により [`docs/handoffs/reports/m3-verification.md`](../reports/m3-verification.md) を自動再生成する（手編集しない）。
- **要求仕様**（[`formal/f0_mvp_integrated.qnt`](../../../formal/f0_mvp_integrated.qnt#L576-L868) の実式と一字一句矛盾しないこと）：
  - `P-02`・`P-03`・`P-04`・`P-06`・`P-07`・`P-08`・`P-09`・`P-11` について、「写しなしで有効な部分」「写しなしで無効になる部分（`inTurnStep`・`afterEnd`・`afterStay` が空真、または `TRACK_SNAPSHOT` 条件付き）」「`propF0Transitions` が代替する範囲と参照しない対象」をすべて正確に記載すること：
    - **`P-03`**:
      - 有効: 進行中の未移動生存部隊が自領にいる条件
      - 無効: `inTurnStep` の手番内領有不変、`afterEnd` の手番末領有確定と捕獲記録 `la.captured`、**`afterStay` の決着後 `tiles == la.preTiles`**
      - `propF0Transitions` の照合: 手番内の領有不変、手番末の `ownersAfterEnd` 一致、決着後の `tiles` 全体の不変を照合する。`la.captured` 自体は参照しない。
    - **`P-04`**:
      - 有効: 通行回数非負、通行閾値と道路の一致
      - 無効: 通行増分、道路維持、道路生成記録 `la.roadBuilt`
      - `propF0Transitions` の照合: 道路・通行回数の操作ごとの変化は照合範囲外（決着後の `tiles` は凍結）。
    - **`P-06`**:
      - 有効: A 進行中は全マス未収穫、収穫済みは領有陸のみ
      - 無効: 手番内の収穫不変、手番末の台帳内訳（`la.firstArrival`・`la.stableConnected`・`la.stableEnclave`）と収穫ビットの前後比較
      - `propF0Transitions` の照合: 手番内の収穫不変を照合し、`next(turn) == turn` となる同じターン内の手番終了（**A の手番末と決着した B の手番末の両方**）では既存の収穫ビットを保持して `endFirst`・`endStable` のマスを収穫済みにする `harvestAfterEnd` と一致すること、未決着の B の手番末（ターンが進むとき）では全収穫ビットを解除する（`noHarvest`）ことを照合する。精算台帳自体は参照しない。
    - **`P-07`**:
      - 有効: 両勢力の資金非負
      - 無効: 手番内・決着後の資金不変、手番末の台帳・単価区分・対象集合
      - `propF0Transitions` の照合: 手番内・決着後の資金不変と、手番末に手番側が `endIncome(next(connectedTiles).get(activePlayer))`（**次状態の補給接続**で接続/飛び地を区分）だけ増え相手側が不変であることを照合する。ここで先着 `endFirst` は「手番側の生存部隊がいて、**手番前の所有者が手番側と異なる**未収穫陸マス」、安定生産 `endStable` は「首都陥落時は空集合、それ以外は**領有確定後（`ownersAfterEnd`）に手番側が領有する**未収穫陸マスから `endFirst` を除いた集合」と定義する（前状態の自領だけが先着対象という誤読を防ぐ）。精算台帳自体は参照しない。
    - **`P-08`**:
      - 有効: HP 範囲、生存と位置・地形・所属などの状態条件
      - 無効: 手番内の HP 非増加、手番末の回復対象・HP 差
      - `propF0Transitions` の照合: 手番内の HP 非増加を照合する。手番末の回復対象・回復量は照合範囲外。
    - **`P-02`・`P-09`・`P-11`**: 現在の正確な区別（`P-02` の再訪禁止無効、`P-09` の `(afterEnd and status == Playing) implies ecoW == NoWinner` 無効かつ代替なし、`P-11` の `afterStay` 7項目事後比較無効＋`propF0Transitions` で観測13項目不変・`propF0_P12_EventuallyFinished` で上限 B の決着到達を検査）を維持すること。
- **検証**：修正後、必ず **直列実行（Apalache と TLC を同時起動しない）** で `node scripts/run-m3-quint-suite.mjs` を全件実行し、`docs/handoffs/reports/m3-verification.md` を自動生成で更新すること（50/50 PASS、12本の `.qnt` SHA-256 一致を確認）。

### 2) `S05`（Minor）：`docs/glossary.md` と `docs/m3-supply-economy-plan.md` の保存 W3-06 ITF 記述修正

- **現状の問題**:
  - `docs/glossary.md:113` に「保存 ITF は `WinnerA / VpVictory` である」と書かれているが、実際に `artifacts/m3-witnesses/W3-06.itf.json`（21状態・T10・資金 A20/B20・SHA-256 `f9cdc866fa5175d2da5a00a44c0663f283c3dddc2f941246e711b6b2a401a96f`）の `states[20]` の `winner` と `victoryReason` は **`Draw / VpVictory`** である。
- **要求仕様**:
  - `artifacts/m3-witnesses/W3-06.itf.json` を直接確認（`states[20]` の `winner` と `victoryReason`）したうえで、[`docs/glossary.md`](../../glossary.md#L113)（および 131〜137行の表・[`docs/m3-supply-economy-plan.md`](../../m3-supply-economy-plan.md#L54)）を次の事実に一致させること：
    - `W3-06` の述語（`w06`）は `Finished`・`VpVictory`・上限ターンだけを要求して勝者を限定しないため、`Draw` と勝者あり（`WinnerA` 等）の VP 決着の双方を許容する。
    - 現行の保存版および再生成版の `artifacts/m3-witnesses/W3-06.itf.json` は **`Draw / VpVictory`**（T10 終了、資金 A20・B20）である（ただし ITF は探索が返した経路であるため、将来の再生成でも特定の勝者だけが出るとは限らない）。
    - `Draw / VpVictory` は `tenTurnsVpDrawTest`（`f3_economy_turn.qnt`）と `w06Test`（`witnesses/f3_witnesses.qnt`）、`WinnerA / VpVictory` を満たす別経路の例は `tenTurnsVpWinTest`（`f3_economy_turn.qnt`）と `w06WinTest`（`witnesses/f3_witnesses.qnt`）で確かめる。

---

## 2. 完了条件・検証コマンド

以下をすべて実行し、exit code 0 を確認した上で [`docs/handoffs/tasks/M3-T04-fix3-report.md`](M3-T04-fix3-report.md) を作成し、日本語（バッククォート禁止）でコミットすること：

1. `node scripts/run-m3-quint-suite.mjs`（50/50 PASS、`docs/handoffs/reports/m3-verification.md` 自動再生成）
2. `shasum -a 256 formal/*.qnt formal/witnesses/*.qnt`（`m3-verification.md` の 12本と完全一致）
3. `artifacts/m3-witnesses/W3-06.itf.json` の `states[20]` に含まれる `winner` と `victoryReason` の確認
4. `npm run typecheck && npm run quint:check && npm test && npm run mbt:fresh && npm run build`（すべて exit 0）
5. `ls -la tests/regressions/itf/`（`.gitkeep` のみ）
