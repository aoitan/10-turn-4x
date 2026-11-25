# 実装タスク指示書 T01：F1_slot_movement と Witness

- **マイルストーン**: M1
- **担当モデル**: Claude Code (Opus 5.5)
- **作業ディレクトリ**: /Users/aoitan/workspace/100apps/10-turn-4x
- **前提**: T00 完了・軽量ゲート1通過済み。仕様の正本は `docs/spec/game-design-v0.2.md`（読取専用）、決定事項は `docs/initial-implementation-plan.md` §2.0 および `docs/decisions/decision-log.md`、暫定採用・境界方針は `docs/decisions/open-questions.md`（C-01〜C-04 を含む計画書解決方針で進める）。
- **実行入口**: `npx quint` は使わず、`./scripts/quint` または `npm run quint --` を使うこと。Apalache と TLC は同一検査サーバー（port 8822）を使うため **絶対に並列実行せず直列実行すること**。

## 1. 厳守ルール

- **スコープ厳守（M1＝移動・同着・近接・首都陥落のみ）**:
  - 含めるもの：同時プロット（2枠）、1T1コマンド原則、最大2マス移動（経路明示）、通過非領有、同着競合、正面すれ違い（同じ辺の逆向き通行を含む）、近接攻撃（先制・生存時のみ反撃・撃破時のみ進入、クリティカルなし）、空くマスへの進入/失敗、枠開始時途中マス敵チェック、往復禁止、失敗時の元マス復帰と通行回数不変、通行回数カウントと道路化フラグ記録（**道路の補給接続効果・経済効果はM3なので含めない**）、首都陥落（同時陥落引き分け）、10ターン時間切れ（D-12相当の停止/終了）、D-11、D-13。
  - 含めないもの：先着収入、安定生産、補給接続・飛び地計算（BFS）、施設建設、徴兵、追加研究、技術伝播、VP計算、AI、霧。
- **TDD（失敗テスト先行）**: runテストの赤（Red）を先に書いて失敗を確認してから遷移実装（Green）へ進む。
- **Gitコミット規約**: 日本語コミットメッセージ、**バッククォート禁止**、追加したテストケースをコミットメッセージに列挙すること。作業は `main`（または `task/T01-f1-slot-movement` ブランチで作業し最後に明記）にクリーンにコミットすること。
- **オーケストレーターからの補足（T00確認事項への回答）**: C-01〜C-04 は計画書の解決方針（特に本タスクの C-02「海マスは領有不可・進入不可（P-10）」、C-04「2倍整数スケール HP4・攻撃力2」）のとおり進めること。

## 2. 成果物

1. `formal/core_types.qnt`
   - 共通型定義（`PlayerId`, `UnitId`, `TileId`, `Terrain`, `Unit`, `TileState`, `SlotCommand`, `SlotOutcomeSummary`, `GameStatus`, `Winner` 等）と、座標非依存のグラフ隣接抽象（`neighbors`, `isAdjacent`, `isValidPath` 等の純粋関数）。
   - **状態変数（`var`）を持たない**ライブラリ専用モジュールにすること。
   - T00申し送り準拠：引数なし variant との混同を避けるため `{ tag, value }` だけの record を定義しないこと。
2. `formal/f1_slot_movement.qnt`
   - 1 Quintステップ = 1フェーズ遷移：
     - `PlotTurn`（1ステップ） → `ResolveSlot`（枠1） → `ResolveSlot`（枠2） → `EndTurn`（1ステップ）
     - すなわち $S=2$ 枠のとき **1ゲームターン = $S+2 = 4$ Quintステップ**（2ターン=8ステップ、3ターン=12ステップ）。
   - **主検証設定（7マスの一列）**:
     - ノード `0..6`：`0:Sea, 1:CapA(初期owner=A), 2:LandA(初期owner=A), 3:Neutral(owner=None), 4:LandB(初期owner=B), 5:CapB(初期owner=B), 6:Sea`
     - 初期部隊：A は 2体（`A0@1`, `A1@2`）、B は 2体（`B0@5`, `B1@4`）、`HP = 4`, `ATK = 2`（#8）
     - `SLOTS_PER_TURN = 2`（#11）、`Sea` は進入不可（#12、P-10）。
     - ターン上限：検証負荷に応じ `MAX_TURNS` を設定（例：不変条件・3ターン検証用に `MAX_TURNS = 3`、および D-12 時間切れテスト/検査用にパラメータ化または `MAX_TURNS = 10` や `run` テスト用の定数差し替え/モジュールインスタンスを用意し、**TLCが現実的な時間・1GBヒープで全探索完了すること**）。状態爆発でTLCが重くなりすぎる場合は、主モデルを3ターン（または部隊/プロット対称縮約なしとありの測定結果）で実測し、10ターン時間切れは別インスタンス/設定と合わせて検証すること。
   - **副検証設定（2×4盤面インスタンス）**:
     - §3.3 の 2×4 正方形4近傍配置（例：`0:Sea, 1:Land, 2:Land, 3:CapA / 4:CapB, 5:Land, 6:Land, 7:Sea`、あるいは隣接構造で「7マスの一列では起きない『空くはずのマスへの進入失敗（#3）』および『D-13（DependentMove相手が別戦闘で生存し残HPで第2戦闘）』」が実際に起きる 2×4 設定）を同一の遷移ロジック（純粋関数群）を共有する別モジュール/インスタンスとして定義し、TLC/Apalache/runテスト/Witnessで必ず検査すること！
   - **厳密に実装すべき規則（計画書 §2.0・§3.2・§5）**:
     - **Phase 1 (`collectSlotIntents`)**:
       - `status == Playing` かつ `phase == ResolvingSlot`。
       - 対象部隊が生存、`!actedThisTurn.contains(u)`（P-02）。
       - 経路 `path` は長さ1または2の隣接列、先頭は部隊の現在位置の隣接マス、往復禁止（`dst != start`：#6）、Sea/Mountain 不含（P-10）。
       - **枠開始時の状態**で判定し、到着マス `dst` に味方部隊がいれば失効（`CommandSkipped`）。
       - **#4→#1 適用境界**：1歩目（2マス移動の途中マス）に**枠開始時点で敵部隊がいる場合**は Phase 1 で失効（`CommandSkipped`）し、**Phase 2 の競合分類（#1 等）に参加させない**。途中マスに味方部隊がいる場合は通過可（#4）。
       - `#3`（敵が空けるマスへの進入）は**到着マスのみ対象**とし、途中マスには適用しない。
     - **Phase 2 (`classifyMoveConflicts`, 勢力処理順に非依存)**:
       - 有効な移動意図同士を以下の優先順で分類：
         1. `SameDestinationConflict`: 両勢力の移動先 `dst` が同じ。
         2. `HeadOnConflict`: 直接位置交換（`startA == dstB && startB == dstA`）**または同じ無向辺を逆向きに通る移動**（#1：例 `0->1->2` と `2->1`）。途中マスを共有するだけの交差は競合にしない。
         3. `DependentMove`: `dst` に枠開始時点で相手勢力の**有効な移動予定部隊**がいる（かつ上記1, 2に該当しない）。
         4. `MeleeAttack`: `dst` に枠開始時点で相手勢力の**動かない敵部隊**がいる（待機またはコマンド失効）。
         5. `UncontestedMove`: `dst` が枠開始時点で空。
       - 注意：1勢力2部隊があるため、Aの移動とBの移動のペア関係だけでなく、自軍2体の移動の相互作用や「ある部隊の移動先が敵の別部隊の移動元であり、その敵部隊が別の部隊と競合している」ケースも正しく扱えるよう、一般化された衝突判定で書くこと。なお、同ターン同枠で同一勢力の2部隊が同じ `dst` を狙う予約は入力制約（または validation/Phase1）で禁止（1勢力内で同着予約不可、あるいは到着先に味方がいる場合は予約時/Phase1で拒否）。
     - **Phase 3 (`applyMovementAndCombat`)**:
       - `SameDestinationConflict` / `HeadOnConflict`：事前HPから同時に `ATK=2` ダメージ（防御ボーナスなし）。
         - 双方HP<=0 → 双方消滅。owner・traffic不変（P-09、#7）。
         - 双方生存 → 双方出発元に戻る。owner・traffic不変（#7）。
         - 1体のみ生存 → 行き先 `dst` が（第3の部隊に占められておらず）空いていれば進入確定。**行き先に第3の部隊が残っている場合は D-11 に従い勝者は出発元に残る（1枠で2回戦わない・traffic不変）**。
       - `MeleeAttack`：攻撃側先制（`def.hp -= 2`）。防衛側死亡なら進入確定。防衛側生存なら反撃（`atk.hp -= 2`）し、攻撃側は進入せず（生存なら出発元、死亡なら消滅）、traffic不変（#7）。
       - `DependentMove`：相手側の非Dependent移動が解決された後の盤面を参照。
         - 相手が移動して `dst` が空いていれば通常進入（#3）。
         - 相手が押し戻し・近接未撃破・D-11等で `dst` に残っている場合、残った敵（D-13：同枠第1戦闘で受けたダメージを反映した**残HP**）に対して通常の `MeleeAttack`（攻撃側先制・生存時反撃・撃破時進入）を解決する（#3・D-13）。
       - `UncontestedMove`：そのまま進入確定。
       - 移動解決後に必ず全生存部隊の位置重複なし（P-01）。
     - **Phase 4（M2インフラ・領有更新）**:
       - 進入確定した移動のみ、途中通過マス（2マス移動時）＋到着マスに `traffic + 1`、`traffic >= 2` で `hasRoad = true`（失敗した移動は途中も含め +0：#7）。
       - 到着マスが陸マスなら `owner[dst] = mover.owner`（途中通過マスは領有しない：P-03、空の敵首都を通過しても陥落しない：#5、海は領有しない：P-10）。
     - **Phase 7（首都陥落判定）**:
       - `CapA` が B 所有かつ `CapB` が A 所有 → `status = Finished, winner = Draw`
       - `CapB` が A 所有 → `status = Finished, winner = WinnerA`
       - `CapA` が B 所有 → `status = Finished, winner = WinnerB`
       - `status == Finished` になったら残余枠も含め以後すべてのステップは完全 No-op（`stayFinished`：P-11）。
     - **EndTurn（D-12）**:
       - 2枠終了後、`status == Playing` のとき `turn >= MAX_TURNS` なら `status = Finished, winner = TimeUp`（以後は No-op：P-11/D-12）。そうでなければ `turn += 1`, `actedThisTurn = Set()`, `phase = Plotting`。
     - **イベント要約／補助状態変数（非同語反復検証用）**:
       - `lastStepEvents`（または補助履歴）として、直近ステップで起きた `sameDestConflicts`, `headOnConflicts`, `meleeCount`, `mutualKills`, `dependentMovesSucceeded`, `dependentMovesFailedToMelee`, `d11BlockedCount`, `d13SecondCombatOccurred`, `skippedCommands`, `lastPreSlotOwners`, `lastPreSlotTraffic` 等を記録すること。
       - P-03（通過マスの領有不変）や P-09（相打ち時の領有・通行回数不変）を、実装と独立な事前スナップショット比較で検証できるようにすること。
3. `formal/witnesses/f1_witnesses.qnt`（または `f1_slot_movement.qnt` 内の否定不変条件＋2×4設定でのWitness）
   - 以下の**必須 Witness**を定義し、Apalache（`--out-itf=artifacts/witnesses/<name>.itf.json`）で実際に反例ITFが出力されることを検証すること：
     - `W-01a`（`not_W01_sameDestEntry`）: 同着競合で1体だけ生存し進入するトレース
     - `W-01b`（`not_W01_pushback`）: 同着競合で双方生存し元マスへ押し戻されるトレース
     - `W-01c`（`not_W01_dependentFailed` / 2×4設定）: `DependentMove` で相手が空けられず近接戦闘（失敗）になるトレース（#3）
     - `W-02`（`not_W02_twoUnitsInTurn`）: 1ターン2枠で2体の部隊が別々に移動するトレース
     - `W-03`（`not_W03_passThroughNonCapture`）: 中立マスBを2マス移動で通過してCに到着し、`traffic[B]` 増加・`owner[B] == None`・`owner[C] == Some(P)` となるトレース
     - `W-08`（`not_W08_symmetricConflict`）: 対称配置から同着競合または辺の逆向きすれ違いが起き、対称結果となるトレース
     - `W-09`（`not_W09_mutualKill`）: HP<=ATK の状態で同着/すれ違いが起き、双方消滅・対象マスの `owner` と `traffic` が不変のトレース
     - `W-11`（`not_W11_finishedFrozen`）: 敵首都陥落で `Finished` になった後、さらに `stayFinished`（次ステップ）が実行されて状態が不変であるトレース
     - `W-D11`（`not_W_D11_thirdUnitBlocksWinner`）: 競合勝者の行き先に第3の部隊がいて勝者が元マスに残るトレース（D-11）
     - `W-D13`（`not_W_D13_secondCombatReducedHp` / 2×4設定）: `DependentMove` の相手が別部隊との第1戦闘後に生存して戻り、減った残HPのまま追従側の第2戦闘を受けるトレース（D-13）
4. **必須検査性質と `run` テスト**:
   - 不変条件・性質：
     - `P-01`（`invP01_NoStacking`）
     - `P-02`（`invP02_OneCommandPerUnitPerTurn`）
     - `P-03`（`invP03_PassThroughDoesNotCapture`）
     - `P-08`（`invP08_PlayerSymmetry`：`swapPlayers` を定義し、全コマンド組・全到達状態上で `swapPlayers(resolveSlot(swapPlayers(s), c2, c1)) == resolveSlot(s, c1, c2)` 相当を TLC/Apalache で検証可能にする。状態遷移の代数性質として不変条件または専用アクション検査＋runテスト双方で確認）
     - `P-09`（`invP09_MutualKillNoOwnerOrTrafficChange`）
     - `P-10`（`invP10_SeaImpassableAndUnowned`）
     - `P-11`（`invP11_FinishedIsFrozen`）
   - `run` テスト（§5末尾の決定事項をすべて網羅）：
     - `#1` 辺の逆向きすれ違い（例：`0-1-2` 相当での `1->2->3` vs `3->2` 衝突）
     - `#4→#1` 優先順（途中マス敵で失効した移動が、同辺逆向きの相手移動と競合しない）
     - `#3` 空いたマスへの進入成功、および 2×4 での空かなかったマスへの進入失敗
     - `#4` 枠開始時敵遮断、および味方通過可
     - `#5` 空の敵首都通過では陥落しない
     - `#6` 往復経路の拒否
     - `#7` 失敗時（押し戻し・相打ち・近接未撃破・D-11）に元マス復帰かつ途中・到着マスの通行回数不変
     - `D-11`（7マスの一列でも実演可能：例 `A0@1->2->3` vs `B1@4->3->2` で `A1@2, B0@3` のケース等、具体的配置で検証）
     - `D-12`（`MAX_TURNS` 到達後 `Finished, TimeUp` になり以後の行動が拒否/No-op）
     - `D-13`（2×4 盤面で第1戦闘後の残HPでの第2戦闘）
   - `--mbt` 対応：`f1_slot_movement.qnt` が `./scripts/quint run --mbt --out-itf=...` で `mbt::actionTaken` / `mbt::nondetPicks` 付きトレースを生成できること（T03で使用する）。
5. `scripts/run-quint-suite.mjs` と `package.json` の更新：
   - `formal:typecheck:f1`, `formal:test:f1`, `quint:check`, `quint:verify:all` を整備。
   - `run-quint-suite.mjs` に F1（7マス主モデル＋2×4副モデル）の typecheck / test / Apalache / TLC / 全Witness（Apalache `--out-itf`）を追加し、TLC検査時間・状態数（generated/distinct）および **`ゲームターン数`・`行動枠数(S=2)`・`必要Quintステップ数(T*(S+2))`・`指定--max-steps` の対応表** を `docs/handoffs/reports/latest-verification.md` に自動出力する。

## 3. 受け入れ条件

1. `./scripts/quint typecheck formal/core_types.qnt`、typecheck `formal/f1_slot_movement.qnt`、typecheck `formal/witnesses/f1_witnesses.qnt` がすべて終了コード 0
2. `./scripts/quint test` で `f1_slot_movement.qnt`（および2×4テスト）が全PASS
3. `P-01, P-02, P-03, P-08, P-09, P-10, P-11` が **TLC網羅** と **Apalache有界（例：`--max-steps=8` 以上、設定したターン数に対応する値）** の両方でPASS（Apalache と TLC は必ず直列実行）
4. 必須 Witness（`W-01a, W-01b, W-01c, W-02, W-03, W-08, W-09, W-11, W-D11, W-D13`）がすべて Apalache で反例ITF（`artifacts/witnesses/*.itf.json`）を生成すること
5. `./scripts/quint run formal/f1_slot_movement.qnt --mbt --seed=1 --max-samples=20 --max-steps=12 --n-traces=3 --out-itf=artifacts/f1-smoke_{seq}.itf.json` が成功し、`mbt::actionTaken` を含むこと
6. `npm run typecheck` と `npm test` と `node scripts/run-quint-suite.mjs` が全PASSすること

## 4. 完了報告

`docs/handoffs/tasks/T01-report.md` に以下を記録すること：
- 変更・作成ファイル一覧
- TLC の検査時間（ms）、generated / distinct 状態数、深さ
- Apalache 結果および `--max-steps` とゲームターン数の対応表（$S=2$ 枠: 1T=4, 2T=8, 3T=12 等）
- 生成した全 Witness `.itf.json` のファイルパスと、それぞれの反例トレースで何が起きたかの要約
- 破壊テスト（ルールを意図的に壊して不変条件が落ちることの確認と復元）の結果
- 追加テスト一覧と T02・T03 への申し送り
