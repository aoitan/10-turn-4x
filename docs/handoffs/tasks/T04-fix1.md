# タスク指示書：T04-fix1（A01 監査指摘修正）

- 親ドキュメント：`docs/handoffs/audits/A01-vertical-slice-audit-report.md`、`docs/handoffs/audits/A01-sol-report.md`
- 担当モデル：**Claude Code（Opus 5.5）**（形式モデル・MBTアダプター・Witness検査の論理修正のため）
- 作業手順：TDD（**必ず先に失敗する回帰テストを作成して失敗を確認** -> 最小修正 -> リファクタ -> 全テスト・型・Quint検証）および日本語コミット規約（**バッククォート禁止**、追加テスト列挙）を厳守すること。
- 完了報告：`docs/handoffs/tasks/T04-fix1-report.md` に結果・変更ファイル・追加テスト・実行ログ・SHA-256（形式モデル変更時）を記録すること。

---

## 修正対象（A01-01〜A01-05）

### 1. [A01-01 Major] W-02 事象検査と生成述語が補助変数 movedThisTurn に依存し、実進入を確認していない

- **対象**：`formal/witnesses/f1_witnesses.qnt`、`formal/f1_slot_movement.qnt`（必要時）、`scripts/f1-witness.mjs`、`tests/mbt/f1-conformance.test.ts`（および関連テスト）
- **問題**：
  - `not_W02_twoUnitsInTurn`（`f1_witnesses.qnt:148`）と `checkWitness("W-02")`（`f1-witness.mjs:171`）が、モデルが `settledMoves` から更新し `state-projection.ts` が比較対象から外している補助変数 `movedThisTurn` を参照している。
  - 枠1の同着押し戻しで双方が元マスに残る `W-01b` の終状態へ `movedThisTurn = Set("A0", "A1")` を差し替えた負例が、現行の `W-02` 検査および `replayItfTrace` を通過してしまう。
- **要求仕様**：
  1. **独立チェッカー（`scripts/f1-witness.mjs`）**：`movedThisTurn` を一切信用せず、`states` 配列全体から連続する `(prev, curr)` 遷移を走査し、**同一ターン内の異なる2つの枠**（例：`curr` が `ResolvingSlot` 後の状態で `curr.lastStepEvents.slot` が異なる2ステップ）で、**同じ勢力の異なる2部隊**が、それぞれの `commands`（`Move`）で指定した目的地 `dst` に**枠開始時とは異なる位置から実際に進入し生存している**ことを検証すること。
  2. **モデル生成述語（`formal/witnesses/f1_witnesses.qnt` 等）**：`not_W02_twoUnitsInTurn` も単なる `Set[UnitId]` の過去履歴だけでなく、枠番号と枠前後の位置差（実際に別々の枠で出発元から目的地へ位置が変わり生存進入したこと）の証拠に基づく判定に強化すること。必要であれば `formal/f1_slot_movement.qnt` の補助変数を「枠番号・出発元・到達先を含む実進入記録」へ強化するか、不変条件で実進入と一致することを保証する。
  3. **回帰テスト**：`W-01b` の最終状態（または枠1同着押し戻しトレース）の `movedThisTurn`（相当の補助変数）を `Set("A0", "A1")` に書き換えた負例に対して、`checkWitness("W-02", mutatedStates)` が失敗することをテストで確認すること（まず失敗テストを追加してRedを確認すること）。

### 2. [A01-02 Major] 生成 Witness のリプレイ照合で Apalache のダミー失効 "None" 除外が厳密でない

- **対象**：`formal/f1_slot_movement.qnt`（検証の上判断）、`tests/mbt/state-projection.ts`、`tests/mbt/f1-conformance.test.ts`、`tests/mbt/replay-runner.ts`（必要時）
- **問題**：
  - `splitDummySkips`（`state-projection.ts:335`）が `mbt` なし・`slot > 0`・`unit === "None"`・件数 `<= NoCommand` 数のみで `skippedCommands` から除外しており、理由タグや発生文脈を検査していない。
  - その結果、生成側 Witness（`artifactWitnessTest` 等）の `W-03` で `None / InvalidPath` を `None / UnitDead` や未知の理由タグに改変しても一致通過してしまう。
- **要求仕様（2段階アプローチ）**：
  1. **モデル側での根絶検討**：まず `formal/f1_slot_movement.qnt:146-167`（`collectSlotIntents`）において、`NoCommand` 側でダミー `"None"` が `checked` / `skipped` に混入しない書き方（例：`PLAYERS.filter(p => cmds.get(p) != NoCommand)` あるいは `UNIT_IDS.contains(c.order.unit)` フィルタ、または Apalache で `match` の未選択枝が評価されない構造）により、Apalache 生成の `W-03` / `W-11` / `W-D13` で `"None"` 失効そのものが消えるか確認すること。
     - もしモデル側で `"None"` ダミー失効を完全に消滅させられるなら、`state-projection.ts` の `splitDummySkips` による除外ロジック自体を撤廃（あるいは 0 件固定・検出時は即エラー化）する。
  2. **モデル側で Apalache コンパイラ仕様上消せない場合（フォールバック）**：
     - 除外を**確認済みの生成条件と確認済みの理由ホワイトリスト**（例えば `source === "apalache"` の `W-03` / `W-11` / `W-D13` 等における `reason in ["NotOwnUnit", "InvalidPath"]` のみ、あるいはどの位置・枠でどの理由のみ許可するか）に厳格限定する。
     - `witnessDummyTest` 相当の厳密検査（除外件数・単位・許可された理由・発生条件）をフィクスチャだけでなく**生成側（`artifacts/witnesses` 等）の検証経路にも適用**する。
     - 以下の4種類の負例がすべて `replayItfTrace`（または厳密照合テスト）で**確実に失敗・検出される**回帰テストを追加すること：
       1) 未許可の理由（例：`None / UnitDead`、`None / UnknownReason`）
       2) 実在する部隊 ID（例：`A1 / InvalidPath`）
       3) 別の未知 ID（例：`Ghost / InvalidPath`）
       4) `NoCommand` 数を超えるダミー失効件数

### 3. [A01-03 Minor] W-01c / W-11 / W-D13 の単独事象検査が部分的

- **対象**：`formal/witnesses/f1_witnesses.qnt`、`scripts/f1-witness.mjs`、テストファイル
- **要求仕様**：
  1. **W-11（決着後凍結）**：`scripts/f1-witness.mjs` において最後の2状態だけでなく、**最初に `status === "Finished"` になった状態から最終状態までのすべての遷移**について、観測可能な盤面・状態（`turn`, `phase`, `slot`, `status`, `winner`, `units`, `owners`, `traffic`, `acted`, `plots`）が一切変化せず、`phase === "GameOver"` が維持されていることを検証すること（`phase` を `Plotting` に変えた負例が必ず落ちるようにし、回帰テストを追加）。
  2. **W-01c（#3 空くはずのマスが空かず近接になる）**：`formal/witnesses/f1_witnesses.qnt` の `w01c` および `scripts/f1-witness.mjs` の `"W-01c"` 双方について、`dependentMovesFailedToMelee` が非空なだけでなく、`commands` と枠前後の `pos` / `hp` から「追従側部隊が目的地に進入せず出発元または手前で近接戦に入り、目標マスの先行・滞留敵部隊がまだ生き残っていたために近接攻撃が発生しダメージを与えた」当事者・位置・HP変化まで検証すること。
  3. **W-D13（D-13 第2戦闘の残HP引き継ぎ）**：`formal/witnesses/f1_witnesses.qnt` の `wD13` および `scripts/f1-witness.mjs` の `"W-D13"` 双方について、同枠内の第1衝突・第1戦闘（先着/競合）で防衛側（`INITIAL_HP` = 4）が生き残ってそのマスに留まり（残HP `INITIAL_HP - ATK` = 2）、続いて追従側部隊（`dependentMovesFailedToMelee`）がそのマスへの移動失敗による第2近接攻撃で同じ防衛側へトドメ（`hp: INITIAL_HP -> 0`）を刺したことを、当事者・コマンド・位置・HP変化から整合検証すること（第1戦闘の被害対象が別部隊だった／防衛側が全快のまま死んだ／等価でない負例を拒否できる回帰テストを追加）。

### 4. [A01-04 Minor] P-08 任意入力帰納検査（`invP08_AnyBoard`）の前提境界明記

- **対象**：`formal/f1_symmetry.qnt`、`docs/decisions/decision-log.md`、`docs/handoffs/reports/latest-verification.md`（あるいはレポート生成スクリプト `scripts/quint-output.mjs` / `scripts/run-quint-suite.mjs`）
- **要求仕様**：
  - `ADR-M1-01` および `formal/f1_symmetry.qnt` コメント、検証レポートに以下を明記する：
    - `invP08_AnyBoard`（`--max-steps=0`）の検査対象盤面は `LINE7` と `BOARD_2X4`、部隊は4部隊、陸マスの通行回数前提は `0..12`、比較対象は状態射影でありイベント要約対称性は TLC 側（`invP08_EventSymmetry`）で検証していること。
    - 通行回数 `0..12` は `LINE7` 3T（最大12）、`BOARD_2X4` 2T（最大8）、10T縮約 `f1_ten_turns`（最大12）をすべて包含するが、4部隊全予約の通常 10T `LINE7` では T10 枠1後に 13、枠2後に 14 に到達し得るため、通常 10T や新盤面へ拡大する際は枠前入力の通行回数上限を再確認する必要があること。

### 5. [A01-05 Question] 勝者のない正面すれ違いにおける `ConflictResolved.targetTile` の記録

- **対象**：`docs/decisions/open-questions.md`
- **要求仕様**：
  - M2 の仕様変更やコード破壊は行わず、`open-questions.md` に「勝者のない正面すれ違い（`HeadOn`）で両者押し戻し時の `ConflictResolved.targetTile` は現在 M2 の UI や F1 要約では参照しておらず、将来 M3+ の演出・ログで使用する場合は『衝突辺（両端座標）』または『双方の到着先』を契約として確定する」旨を明記する。

---

## 実行・検証要件（厳守）

1. **TDD**: 各修正に対応する失敗回帰テストを**先に追加し、修正前に失敗する（Red）ことを必ず確認**してから実装修正を行うこと。
2. **形式モデルを変更した場合の整合性維持**:
   - `formal/**/*.qnt`（`f1_witnesses.qnt`, `f1_slot_movement.qnt`, `f1_symmetry.qnt` 等）を変更した場合は、必ず以下を実施すること：
     1) `./scripts/quint test`（全3モジュール）および `npm run quint:check`
     2) **Apalache と TLC は絶対に並列起動せず直列で**、全42項目を実行する `node scripts/run-quint-suite.mjs` を走らせ、`docs/handoffs/reports/latest-verification.md` の数値・SHA-256 を最新化すること。
     3) Witness 反例 `.itf.json` を再生成した場合、新しいトレースを目視・`f1-witness.mjs`・`replayItfTrace` で確認した上で `tests/mbt/fixtures/witnesses/*.itf.json` へ反映し、`npm run mbt:fresh` でも全件パスすること（固定シードトレース `scripts/generate-f1-traces.mjs` も再生成・整合確認）。
3. **最終確認コマンド**:
   - `npm run typecheck`
   - `npm run quint:check`
   - `npm test`
   - `npm run mbt:fresh`
   - `npm run build`
4. **コミット方針**:
   - 一時ファイルや `artifacts/` のゴミを残さず、日本語コミットメッセージ（**バッククォート禁止**、追加テストケースを列挙）で整理してコミットすること。
   - **注意**: `docs/handoffs/audits/` 配下のファイルは変更しないこと。
