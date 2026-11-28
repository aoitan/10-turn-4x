# タスク指示書：M3-T04-fix2（M3-A01 再監査1 指摘4件の是正）

- **担当実装役**: Claude Code（**Sonnet 5.5**）
- **根拠**: [`docs/handoffs/audits/M3-A01-audit-report.md`](../audits/M3-A01-audit-report.md)（2026-11-28、`REQUEST_CHANGES`：Blocker 0 / Major 1 / Minor 3 / Question 0）
- **報告先**: [`docs/handoffs/tasks/M3-T04-fix2-report.md`](M3-T04-fix2-report.md)

---

## 0. 厳守事項（スコープ・手順）

1. **形式モデル（`formal/*.qnt`・`formal/witnesses/*.qnt`）は一切編集しない**。12本の `.qnt` ファイルの SHA-256 ハッシュは [`docs/handoffs/reports/m3-verification.md`](../reports/m3-verification.md) と完全一致を維持すること。
2. `v0.2-m2-approved`・`v0.3-m2-approved`・`docs/spec/game-design-v0.2.md` は触らないこと。
3. **TDD（Red → Green）を厳守**すること。コード修正前に失敗するテスト（または再現テスト）を追加して FAIL を確認し、最小実装で PASS させてから必要なら整理すること。
4. `src/core` の UI 非依存（`core-purity.test.ts`）を維持すること。
5. **コミット規約**: 日本語コミットメッセージ、バッククォート禁止、追加テスト列挙。

---

## 1. 修正対象（4件すべて解消すること）

### 1) `M3-A01-R01`（Major）：Tab 移動で盤面マスが DOM フォーカスを持つときの Enter / Space と移動起点の不一致

- **現状の問題**（`src/web/main.ts:107-110`、`src/web/controller.ts:207-214`）:
  - `boardEl` 内の各タイルは `role="button" tabindex="0"` かつ `data-tile-id` を持つため、`Tab` キーで任意のタイルへ DOM フォーカスを移せる。
  - しかし `handleKeyDown` が `event.target.tagName` しか渡さず、`applyBoardKey` の `Activate`（`Enter` / `Space`）は DOM フォーカス先ではなく `state.cursorTile` を使ってしまう。`Move`（矢印 / WASD / QEZC）も `state.cursorTile` を起点にしてしまう。
  - 例：A0 をタイル 3 で選択 → 右矢印でカーソルを 4 へ → `Tab` でタイル 5 へ DOM フォーカスを移して `Enter` を押すと、カーソル上の 4 に A0 が移動し、5 の操作にならない。
- **要求仕様**:
  - `handleKeyDown`（`src/web/main.ts`）で、`event.target` または `document.activeElement` から盤面タイル要素の `data-tile-id`（`tileOf(...)`）を取得し、`applyBoardKey(state, key, tagName, focusedTileId)` へ渡す。
  - 盤面タイルに有効な DOM フォーカスがあるとき（`focusedTileId !== null`）：
    - `Activate`（`Enter` / `Space`）は `focusedTileId` に対して `clickOrActivateTile` を実行する（必要に応じ `cursorTile` も `focusedTileId` に同期する）。
    - `Move`（矢印 / WASD / QEZC）は `focusedTileId` を起点としてカーソル移動する（カーソルが飛ぶのではなく、現在フォーカスしているタイルから1歩移動する）。
    - フォーカス移動後の状態更新・再描画でも、カーソル位置とフォーカスが矛盾しないこと。
  - 盤面タイルに DOM フォーカスがないとき（`Esc` 押下直後など、`focusedTileId === null`）：
    - 従来どおり `state.cursorTile` を起点として `Activate`・`Move` が動作すること（`docs/glossary.md` の `Esc` 仕様を維持）。
  - **テスト要件（TDD）**:
    - `applyBoardKey` レベルに加え、実 DOM（`jsdom` または `document.activeElement` を扱うテスト／`handleKeyDown` 統合テスト）で以下を検証すること：
      1. `cursorTile = 3` のまま `Tab` でタイル 5 にフォーカスして `Enter` / `Space` を押したとき、タイル 5 が操作対象になる（A0 の隣接マスならタイル 5 へ移動せず、タイル 5 を起点として選ばれる／行動する。例：矢印で 4 へ移したあと Tab で 5 へ移り Enter しても 3→4 へ移動しないこと）。
      2. Tab で別タイルへフォーカスした状態からの矢印 / WASD / QEZC が、フォーカス中タイルを起点にカーソル移動すること。
      3. `Esc` でフォーカスを手放した状態（盤面外フォーカス / `null`）では、引き続き `state.cursorTile` 起点で矢印 / Enter が動作すること。

### 2) `M3-A01-R02`（Minor）：首都陥落が起こる手番終了前の「回復+1」予定表示

- **現状の問題**（`src/web/board.ts:157-160`、`src/core/resolver.ts:337-344`）:
  - `resolveEndPlayerTurn` は「③ 首都陥落」で `status === "Finished"` になった場合、④ 安定生産と ⑤ 自動回復（`applyAutoHeal`）を実行せず即 `finish(...)` で決着する。
  - しかし `board.ts` の `healAmount` 表示条件が `CapitalFall` 予定を考慮していないため、負傷中の手番側部隊が相手の首都（陸マス）に滞在しているターンでも、盤面テキストと `aria-label` に `回復+1` が表示されてしまう（実際に手番終了すると `UnitAutoHealed` は発生せず HP は増えない）。
- **要求仕様**:
  - `src/web/board.ts`（および必要なら `src/core/victory.ts` や純粋ヘルパーの参照）で、手番終了時の首都陥落（`CapitalFall`）が予定される状態では、どのタイルにも `回復+1` 表示および `aria-label` の回復予定表記を出さないこと。
  - 具体的には、現在の盤面状態で手番側（`game.activePlayer`）の生存部隊が相手の首都（かつ陸マス）にいる、あるいは手番終了の領有確定（`①`）後の首都状態で `CapitalFall` が成立するときは `healAmount = 0` とする（`resolver.ts` の ①→②→③ 条件と一致させること）。
  - **テスト要件（TDD）**:
    - `M3-A01-audit-report.md` で再現された 2×4 手順（B0 で A 側の接続領土かつ A 首都と反対側にいる傷ついた A0 を攻撃しつつ B0 も傷つき、または相手首都へ踏み込んだ負傷部隊が接続状態を満たす状態で相手首都上に留まるケース：`A0` 移動・攻撃・`End` 等で B の首都上に負傷した接続部隊がいる状態、あるいは接続済み自領と繋がりつつ敵首都を占領予定のターン）を `tests/unit/web-board.test.ts` 等に追加し、`回復+1` が表示も `aria-label` にも出ないことを確認すること（通常の非首都陥落ターンでは引き続き `回復+1` が出ること）。

### 3) `S04`（Minor）：`f0_mvp_ten_turns` の `TRACK_SNAPSHOT = false` 下で無効になる不変条件の記述整理

- **現状の問題**（`scripts/run-m3-quint-suite.mjs:132-133` および生成物 `docs/handoffs/reports/m3-verification.md`）:
  - 監査指摘 `S04` のとおり、`formal/f0_mvp_integrated.qnt` で `TRACK_SNAPSHOT = false` のときに `invF0_P09_VictoryAndVp`（`749行: (afterEnd and status == Playing) implies ecoW == NoWinner`）、`invF0_P02_SlotsAndMp`（`612-613行: inTurnStep implies ...` の同手番往復禁止チェック）、`invF0_P11_FinishedFrozen`（`780-783行: afterStay implies ...`）の有効／無効範囲と `propF0Transitions` の代替有無が、レポート上の説明と実式でわずかに食い違っている。
- **要求仕様**:
  - `formal/f0_mvp_integrated.qnt`（590〜930行）の実際の式を一字一句確認したうえで、`scripts/run-m3-quint-suite.mjs` の該当記述を正確に書き直すこと：
    - `P-02`: 境界・フラグ整合（`0 <= remainingSlots` 等）は引き続き有効で、無効になるのは `inTurnStep` を使う同手番内往復禁止（既訪問マス再訪禁止）の前後比較部分。
    - `P-09`: 決着後の VP 内訳・勝者理由と状態の整合チェックは引き続き有効で、無効になるのは `afterEnd and status == Playing` を使う部分（「手番終了で経済勝利条件を満たしたまま `Playing` に残らない」の事前チェック）。また `propF0Transitions` にその代替がないこと。
    - `P-11`: `frozen` 集合・`phase == GameOver`・`remainingSlots == 0` は引き続き有効で、無効になるのは `afterStay` を使う事後比較部分（凍結自体は `frozen` と `propF0Transitions` で検査）。
    - `propF0Transitions` が代替する対象（領有・資金・収穫記録・凍結）と代替しない対象（MP・道路・往復禁止・回復量・`P-09` の `afterEnd and status == Playing` 部分）を実式どおりに明記すること。
  - **重要**：記述を修正したら、必ず **直列実行（Apalache と TLC を絶対に同時起動しない）** で `node scripts/run-m3-quint-suite.mjs` を走らせ、`docs/handoffs/reports/m3-verification.md` を自動生成で更新すること（`formal/*.qnt` を触っていないので、全50件 PASS・12本の `.qnt` SHA-256 一致が保たれる）。

### 4) `S05`（Minor）：`docs/glossary.md` および `docs/m3-supply-economy-plan.md` の F3 引き分け・首都陥落記述の修正

- **現状の問題**（`docs/glossary.md:113, 131-137`）:
  - 引き分け理由対応表の「両首都同時陥落」行に `対象外（F3 は首都陥落を持たない）` と誤記がある。
  - 実際には `formal/f3_economy_turn.qnt`（160行・384行）は `capitalWinner` と `CapitalFall` 記録を持っており、純粋関数 `capitalWinner` 自体は両首都陥落時に `Draw` を返す（通常の単一勢力 `EndPlayerTurn` からは両首都同時陥落に到達しないだけで、機構自体は存在する）。
  - さらに `W3-06` の述語が勝者 `VpVictory` も許容し保存 ITF が `WinnerA / VpVictory` である一方、純粋な VP 引き分け例は `tenTurnsVpDrawTest`（または `formal/witnesses/f3_witnesses.qnt` の `w06Test`）である点を用語集・補足の記述に正確に反映すること。
- **要求仕様**:
  - `docs/glossary.md`（113行および131〜137行）と `docs/m3-supply-economy-plan.md`（§3.1）を確認・更新し、上記の事実関係に一致させること。

---

## 2. 完了条件・検証コマンド

以下をすべて実行し、exit code 0 と出力を確認した上で [`docs/handoffs/tasks/M3-T04-fix2-report.md`](M3-T04-fix2-report.md) を作成し、日本語でコミットすること：

1. `node scripts/run-m3-quint-suite.mjs`（50/50 PASS、`docs/handoffs/reports/m3-verification.md` 更新）
2. `shasum -a 256 formal/*.qnt formal/witnesses/*.qnt`（`m3-verification.md` の 12本すべてと完全一致）
3. `npm run typecheck && npm run quint:check && npm test && npm run mbt:fresh && npm run build`（すべて exit 0）
4. `ls -la tests/regressions/itf/`（`.gitkeep` のみ）
