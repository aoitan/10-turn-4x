# v0.3 仕様 ⇄ 形式検証 ⇄ 実装 逆引きインデックス

このファイルは、「形式モデルで何が証明され、どの仕様に対応し、どこがまだテストのみ／未実装なのか」を1枚で逆引き・正引きするための索引です。

- 現行ルール：[`docs/spec/current-rules.md`](current-rules.md)
- 仕様草案（経緯の記録）：[`docs/spec/game-design-v0.3-draft.md`](game-design-v0.3-draft.md)
- 設計判断：[`docs/decisions/decision-log.md`](../decisions/decision-log.md)（§6 `V3-01`〜`V3-10`、`ADR-V3-M1-01`）
- 未決事項：[`docs/decisions/open-questions.md`](../decisions/open-questions.md)（§5 `V3-Q1`〜`V3-Q4`）
- 検証実測：[`docs/handoffs/reports/v3-verification.md`](../handoffs/reports/v3-verification.md)

---

## 1. 証明 → 仕様 逆引き表（`formal/f1_turn_movement.qnt`）

| 証明ID | 定義箇所 | 対応仕様IDと日本語要約 | 空虚防止（Witness / 負例） | TS実装・テスト | 未検証範囲・前提の穴 |
|---|---|---|---|---|---|
| `invP01_NoStacking` | [f1_turn_movement.qnt:L455](../../formal/f1_turn_movement.qnt#L455) | **P-01 / R-CORE-02**: 1マスに生存部隊は高々1体（スタック禁止）。 | `cannotStackOnFriendTest` / `cannotMoveOntoEnemyTest` | [validation.ts:L97-L102](../../src/core/validation.ts#L97-L102), [core-t02c-property.test.ts](../../tests/unit/core-t02c-property.test.ts) | 3T以降の全4体、3×3・4×5盤面は TS/fast-check のみ |
| `invP02_SlotAndMpBounds` | [f1_turn_movement.qnt:L460](../../formal/f1_turn_movement.qnt#L460) | **P-02 / V3-04 / V3-Q1**: 行動枠 `0..2`、MP `0..2`、手番外・消滅後は最小値（0/false/空）。 | `W-03`, `thawAfterFinishIsRejectedTest`, `switchUnitsTest` | [validation.ts:L69-L86](../../src/core/validation.ts#L69-L86), [core-t02c-rules.test.ts:L87](../../tests/unit/core-t02c-rules.test.ts#L87) | 行動済み数 `<= 2 - remainingSlots`（反撃死で行動済みが消えるため不等式）。可変枠設定は TS 伝播テストのみ |
| `invP03_OwnerOnlyUpdatedAtTurnEnd` | [f1_turn_movement.qnt:L481](../../formal/f1_turn_movement.qnt#L481) | **P-03 / V3-05**: 移動・攻撃ステップでは領有不変。手番終了時のみ手番側の生存部隊が滞在する陸マスを領有。 | `W-01`, `W-02`, `W-05`, `stepCaptureOnMove`（Apalache/TLC負例） | [resolver.ts:L203-L222](../../src/core/resolver.ts#L203-L222), [core-t02c-rules.test.ts:L27](../../tests/unit/core-t02c-rules.test.ts#L27) | 10T縮約では写し依存分岐が無効（時相 `propTurnTransitions` で代替）。3T以降の全4体は TS/fast-check のみ |
| `invP05_EmptyCapitalPassDoesNotWin` | [f1_turn_movement.qnt:L496](../../formal/f1_turn_movement.qnt#L496) | **P-05 / #5 / V3-05**: 進行中は敵に首都を領有されない。空の敵首都を1歩目で通過し抜けて終了しても決着・領有しない。 | `W-06`, `passCaptureIsRejectedTest` | [resolver.ts:L232-L260](../../src/core/resolver.ts#L232-L260), [core-t02c-rules.test.ts:L69](../../tests/unit/core-t02c-rules.test.ts#L69) | Apalache 2手では未到達（TLC 2T主設定で9手到達）。10T縮約では写し分岐無効（時相で間接保証） |
| `invP06_NoRevisitWithinTurn` | [f1_turn_movement.qnt:L518](../../formal/f1_turn_movement.qnt#L518) | **P-06 / V3-Q3 / #6**: 同一手番内で訪問済みマスへ戻れない。訪問集合・移動済みフラグが実位置と整合。 | `stepRevisit`（Apalache/TLC負例）, `cannotRevisitTest` | [validation.ts:L103](../../src/core/validation.ts#L103), [core-t02c-rules.test.ts:L144](../../tests/unit/core-t02c-rules.test.ts#L144) | 正例ITFは禁止コマンドを出さないため、拒否分岐 `RevisitInSameTurn` の検出は TS単体・fast-check が担う |
| `invP07_TrafficAndRoadConsistency` | [f1_turn_movement.qnt:L536](../../formal/f1_turn_movement.qnt#L536) | **P-07 / #7 / V3-Q2**: 通行回数の増分は実進入（移動・撃破進入）のみ +1、攻撃不発先は +0。`hasRoad == (traffic >= 2)`。 | `W-04`, `W-05`, `W-08`, `trafficWithoutEntryIsRejectedTest` | [resolver.ts:L122-L127](../../src/core/resolver.ts#L122-L127), [core-t02c-rules.test.ts:L112](../../tests/unit/core-t02c-rules.test.ts#L112) | 10T縮約は通行2で頭打ち（実数3以上は2T主設定と TS のみ）。道路効果（移動コスト軽減・補給）は M3 |
| `invP10_SeaImpassableAndUnowned` | [f1_turn_movement.qnt:L546](../../formal/f1_turn_movement.qnt#L546) | **P-10 / V3-01 / #12**: 海（非陸マス）は非占有・中立・通行0・道路なし。 | `cannotMoveIntoSeaTest`, `seaIsImpassableTest` | [map-graph.ts](../../src/core/map-graph.ts), [core-t02c-ruleset-propagation.test.ts:L188](../../tests/unit/core-t02c-ruleset-propagation.test.ts#L188) | F1 は海進入不可固定。`seaPassable=true` 時の海非領有は TS設定伝播・property テストのみで検証 |
| `invP11_FinishedIsFrozen` | [f1_turn_movement.qnt:L555](../../formal/f1_turn_movement.qnt#L555) | **P-11 / V3-07 / D-12**: 決着後は `GameOver`・枠0、観測8変数が決着時の写し `frozen` から不変。 | `W-07`, `stepThawFinished`（TLC負例）, `corruptStationedAfterFinishIsRejectedTest` | [validation.ts:L60](../../src/core/validation.ts#L60), [core-t02c-rules.test.ts:L256](../../tests/unit/core-t02c-rules.test.ts#L256) | Apalache 2手では未到達（TLC 2T/10T と MBT `stayFinished` の全299操作拒否で担保） |
| `invWinnerMatchesCapitals` | [f1_turn_movement.qnt:L569](../../formal/f1_turn_movement.qnt#L569) | **P-12 / V3-07 / D-06 / D-12**: 決着は首都陥落（両首都で `Draw`）と最終ターン `TimeUp` のみ。`1 <= turn <= MAX_TURNS`。 | `drawWhenBothCapitalsFallTest`, `timeUpAfterTenTurnsTest` | [victory.ts:L19-L49](../../src/core/victory.ts#L19-L49), [core-t02c-rules.test.ts:L168](../../tests/unit/core-t02c-rules.test.ts#L168) | 10T時間切れは A0/B0 縮約のみ全探索。公平性つき活性（必ず終わること）と正式VP決着は M3 |
| `invHpRange` | [f1_turn_movement.qnt:L582](../../formal/f1_turn_movement.qnt#L582) | **#8 / 構造整合**: 生存HPは `{2, 4}`、HP0と `pos == -1`（盤外）が一致、生存部隊は陸マスに居る。 | `counterKillsAttackerTest` | [resolver.ts:L47-L59](../../src/core/resolver.ts#L47-L59), [core-t02c-ruleset-propagation.test.ts:L30](../../tests/unit/core-t02c-ruleset-propagation.test.ts#L30) | 可変 HP / 攻撃力設定は TS 設定伝播テストで検証 |
| `invTrafficNonNegative` | [f1_turn_movement.qnt:L589](../../formal/f1_turn_movement.qnt#L589) | **構造整合**: 全マスの通行回数は非負。 | `stepMoveTest`, `W-08` | [resolver.ts:L122-L127](../../src/core/resolver.ts#L122-L127) | — |
| `invUnitStandsOnOwnLand` | [f1_turn_movement.qnt:L592](../../formal/f1_turn_movement.qnt#L592) | **V3-05 帰結**: 進行中に今手番で未移動の生存部隊は、自勢力の領有マスに立っている。 | `initialStateTest`, `stepStopCaptureTest` | [core-t02c-property.test.ts](../../tests/unit/core-t02c-property.test.ts) | 撃破進入も `hasMovedThisTurn=true` となるため進行中は整合 |
| `propTurnTransitions` | [f1_turn_movement.qnt:L631](../../formal/f1_turn_movement.qnt#L631) | **時相遷移性質（要約非依存）**: 写し `lastAction` を使わず前後状態から、手番中領有不変・再訪禁止・終了時滞在領有・通行増分・決着後8変数凍結を検査。 | `stepCaptureOnMove`, `stepRevisit`, `stepThawFinished`（10T TLC負例3本） | [replay-runner.ts](../../tests/mbt/replay-runner.ts) | TLC 専用（Apalache 時相検査は実験的のため不使用）。`orKeep(allVars)` により同値 stutter を許す |

---

## 2. Witness 8本（`formal/witnesses/f1_turn_witnesses.qnt`）→ 仕様 逆引き表

| Witness | 定義箇所 | 実証する仕様事象（空虚成功の防止） | 対応仕様ID | 独立JSチェッカー |
|---|---|---|---|---|
| `W-01` | [f1_turn_witnesses.qnt:L32](../../formal/witnesses/f1_turn_witnesses.qnt#L32) | 1歩移動で止め（mp=1）、手番終了で到着マス（もと非自領）を領有。 | `V3-05`, `P-03` | [f1-turn-witness.mjs:L484](../../scripts/f1-turn-witness.mjs#L484) |
| `W-02` | [f1_turn_witnesses.qnt:L43](../../formal/witnesses/f1_turn_witnesses.qnt#L43) | 2歩移動で手番終了し、途中の中立マスは中立のまま（通行+1）、もと非自領の到着マスだけを領有。 | `V3-05`, `P-03` | [f1-turn-witness.mjs:L493](../../scripts/f1-turn-witness.mjs#L493) |
| `W-03` | [f1_turn_witnesses.qnt:L60](../../formal/witnesses/f1_turn_witnesses.qnt#L60) | 1手番内に同勢力の別々2部隊が移動で位置変更（行動枠2）。 | `V3-04`, `V3-Q1`, `P-02` | [f1-turn-witness.mjs:L508](../../scripts/f1-turn-witness.mjs#L508) |
| `W-04` | [f1_turn_witnesses.qnt:L69](../../formal/witnesses/f1_turn_witnesses.qnt#L69) | 1歩移動後の攻撃が不発になり1歩目マスに留まる（1歩目+1、攻撃先+0）。 | `V3-Q2`, `#2`, `#7`, `P-07` | [f1-turn-witness.mjs:L511](../../scripts/f1-turn-witness.mjs#L511) |
| `W-05` | [f1_turn_witnesses.qnt:L88](../../formal/witnesses/f1_turn_witnesses.qnt#L88) | 近接攻撃で敵撃破→進入→手番終了で進入先を領有。 | `#2`, `V3-05`, `P-07` | [f1-turn-witness.mjs:L524](../../scripts/f1-turn-witness.mjs#L524) |
| `W-06` | [f1_turn_witnesses.qnt:L100](../../formal/witnesses/f1_turn_witnesses.qnt#L100) | 空の敵首都を1歩目で通過、2歩目で別マスへ抜けて手番終了しても `Playing` 継続・首都非領有。 | `#5`, `V3-05`, `P-05` | [f1-turn-witness.mjs:L531](../../scripts/f1-turn-witness.mjs#L531) |
| `W-07` | [f1_turn_witnesses.qnt:L133](../../formal/witnesses/f1_turn_witnesses.qnt#L133) | 敵首都に留まって手番終了→首都陥落で決着後、さらに1手進めても観測8変数が完全不変。 | `P-11`, `V3-05` | [f1-turn-witness.mjs:L543](../../scripts/f1-turn-witness.mjs#L543) |
| `W-08` | [f1_turn_witnesses.qnt:L116](../../formal/witnesses/f1_turn_witnesses.qnt#L116) | 同一マスへの2回目進入で `traffic == 2` に達し `hasRoad == true`。 | `P-07`, `R-ROAD-01` | [f1-turn-witness.mjs:L557](../../scripts/f1-turn-witness.mjs#L557) |

---

## 3. v0.2 → v0.3 の番号体系のズレ注意

[`docs/initial-implementation-plan.md`](../initial-implementation-plan.md) §5（v0.2 同時プロット版）と v0.3 で、**同じ番号でも中身が異なる項目** があります：

- `P-05`: v0.2「補給接続遮断」 → v0.3「空の敵首都通過非陥落（旧 `#5`）」
- `P-06`: v0.2「同ターン先着二重取得防止」 → v0.3「往復移動禁止（`V3-Q3` / `#6`）」
- `P-07`: v0.2「先着と安定生産の二重計上防止」 → v0.3「通行回数増分・道路整合（`#7` / `V3-Q2`）」
- `P-08` / `P-09`: v0.2「処理順非依存」「同着相打ち」 → v0.3 逐次制で前提解消（対称性は TS property テストで維持）
- `P-04`（道路の勢力非依存・補給寄与）と v0.2 版 `P-05〜P-07`（補給・経済）は **M3（F2/F3）送り**。

---

## 4. 仕様ID → 証明・実装 正引き表（v0.3 スコープ）

| 仕様ID | ルール概要 | M2-v0.3 状態 | 対応証明 / 実装 |
|---|---|---|---|
| `V3-01` | ヘクス（odd-r 6近傍）一本化、海・山進入不可 | 実装・検証済 | `f1_turn_types.qnt`, `invP10`, `src/core/map-graph.ts`（3盤面） |
| `V3-02`, `V3-03` | 交互逐次ターン（A→B）、後手補正なし | 実装・検証済 | `EndPlayerTurn`, `src/core/resolver.ts:L232` |
| `V3-04`, `V3-Q1` | 行動枠2、初回コマンド消費、別部隊切替後の2歩目可 | 実装・検証済 | `canCommand`, `invP02`, `W-03`, `switchUnitsTest` |
| `V3-05`, `#5` | 1歩ずつ最大2歩、通過非領有、手番末滞在陸マス領有 | 実装・検証済 | `invP03`, `invP05`, `W-01`, `W-02`, `W-06` |
| `V3-06`, `V3-Q4` | キーボード操作（矢印/WASD/QEZC/Enter/Space/Escフォーカス解放） | 実装・監査済 | `src/web/keyboard.ts`, `focus.ts`, `main.ts`（形式外） |
| `V3-07`, `D-06` | 複数勝利条件の同時成立は `Draw` | 実装・検証済 | `decide`, `invWinnerMatchesCapitals`, `drawWhenBothCapitalsFallTest` |
| `V3-Q2`, `#2`, `#7` | 先制ATK・反撃ATK・撃破時のみ進入・不発時1歩目残留（攻撃先+0） | 実装・検証済 | `attackResult`, `invP07`, `W-04`, `W-05` |
| `V3-Q3`, `#6` | 同一手番内の往復・再訪禁止 | 実装・検証済 | `visitedThisTurn`, `invP06`, `stepRevisit`, `validation.ts:L103` |
| `D-12`, `P-11` | 10T終了で `TimeUp`＋領土数表示、決着後操作ロック | 実装・検証済 | `f1_turn_ten_turns`, `invP11`, `W-07`, `stepThawFinished` |
| `V3-08` | ターン開始時滞在 `stationedAtTurnStart` 記録（地形バフ本体はM3） | 記録のみ済 | `startUnit`, `restUnit`, `core-t02c-rules.test.ts:L201` |
| `V3-09` | `hasMovedThisTurn` 記録（歩く前のみ建設はM3） | 記録のみ済 | `movedUnit`, `core-t02c-rules.test.ts:L230` |
| `V3-10`, `P-04`, 補給・経済・VP | 徴兵満杯ボーナス・補給接続・道路効果・先着/安定生産・正式VP | **M3 送り** | 未実装（[v0.3-rule-check-plan.md §2](../v0.3-rule-check-plan.md#L47)） |

---

## 5. `/grill-me` 確認結果（2026-11-28 確定：全7問）

モデル化で暗黙に埋めていたエッジケース7件について、オーナー確認を実施して以下で確定しました。

1. **`V3-Q1` 行動枠の消費タイミング（確定）**：**その部隊の初回コマンド実行時点で即消費**（現行モデル・TS実装どおり）。計画書 §0 の「切替時点で消費」という表現は採らない。
2. **攻撃後の残り移動力（確定）**：1歩移動後かどうか・撃破成功か不発かにかかわらず、**攻撃した時点で `mp = 0`**（同手番の追加移動・再攻撃不可）。
3. **1歩目空の敵首都 → 2歩目攻撃不発（確定）**：1歩目で空の敵首都に入り、2歩目の近接攻撃が不発で首都マスに残留して手番終了した場合、**手番末の滞在マス領有により敵首都陥落・勝利**とする（意図通り）。
4. **反撃死と消費済み行動枠（確定）**：攻撃側が反撃で消滅（HP0・盤外）しても、**消費した行動枠（1枠）は戻らない**（`invP02_SlotAndMpBounds` の不等式どおり）。
5. **道路化の通行回数と撃破進入（確定）**：通常移動（`StepMove`）だけでなく、**近接攻撃の撃破進入（`MeleeAttack` 成功）でも `traffic +1`** する（＝「実際にそのマスへ進入した回数」）。
6. **`stationedAtTurnStart` と M3 地形バフ（V3-08 向け確定＋M3実装注意）**：**自手番終了時に滞在していたマスを相手手番中も地形バフ基準に使う**方針で確定。
   - **M3 設計時の注意**：現行 M2 モデル・TS実装の `stationedAtTurnStart` は `startUnit`（自手番開始時）でのみ更新され、`restUnit`（自手番終了時）では更新されずに移動前の位置のまま残る。そのため、M3 で「移動して森で手番を終えた部隊が、直後の相手手番の防衛時に森バフを得る」ようにするには、M3 実装時に `EndPlayerTurn` 側でも `stationedAtTurnStart` を更新するか、防衛側の地形バフ判定に `defender.pos`（相手手番中に防衛側は移動できないため終了時滞在マスと一致）を参照するよう整合を取ること。
7. **`D-06`（同時勝利＝引き分け）の M3 拡張（確定）**：M3 で経済勝利・科学勝利等を追加した場合も、**同一判定タイミング内の複数条件成立は優先順を設けず一律 `Draw`（引き分け）** とする。

---

## 6. M8 仕様 ⇄ 実装 索引（M8a-1 / M8a-2 / M8b 完了 / 2026-12-07）

M4a〜M5c（形式モデル `F4`〜`F7`）に続き、M8（`M8_RULE_CONFIG` = `DEFAULT_RULE_CONFIG`）の本番反映・形式検証・MBT 適合（M8a）、および観測射影・Web UI・決定論 AI 調整（M8b）を完了した。既存 `F0`〜`F7` の `.qnt` 20 本は変更せず履歴基準として保持し、M8 用の新規形式モデル `F8`（`formal/f8_round_end_balance.qnt` + `tests/mbt/f8-*`）を M8a-2 で追加した。

| 仕様ID / 項目 | ルール概要 | M8 状態 | 対応実装 / 形式モデル / テスト |
|---|---|---|---|
| `M8a-01` (`M8_RULE_CONFIG`) | `moveLimit=3`, `attackPower=3`, `medievalTechCost=36`, `additionalResearch=6→2/1`, 資源科学 `0`, `economicVictoryTreasury=80` | 実装・単体・形式検証・MBT 済 | [`src/core/ruleset.ts`](../../src/core/ruleset.ts), [`formal/f8_round_end_balance.qnt`](../../formal/f8_round_end_balance.qnt), [`tests/unit/core-m8a-balance-rules.test.ts`](../../tests/unit/core-m8a-balance-rules.test.ts), [`tests/mbt/f8-model.test.ts`](../../tests/mbt/f8-model.test.ts) |
| `M8a-02` (`grid6x6_hex`) | 6×6 36マス対称盤面を `BOARD_IDS` / `BOARD_PRESETS` へ昇格（`5×5`/`10×10` は実験維持） | 実装・単体検証済 | [`src/core/types.ts`](../../src/core/types.ts), [`src/core/map-graph.ts`](../../src/core/map-graph.ts), [`src/sim/experimental-boards.ts`](../../src/sim/experimental-boards.ts) |
| `roundEndVictory` / `LockIn` / `RefundScienceVp` | 中世・経済の B 手番末まとめ判定、A 経済達成ロックイン、同時達成時の中世コスト科学 VP 還元（首都陥落は即時維持） | 実装・TLC 正負例・Witness・MBT・変異検証済 | [`src/core/resolver.ts`](../../src/core/resolver.ts), [`src/core/validation.ts`](../../src/core/validation.ts), [`formal/f8_round_end_balance.qnt`](../../formal/f8_round_end_balance.qnt), [`docs/handoffs/reports/m8a-verification.md`](../handoffs/reports/m8a-verification.md), [`tests/mbt/f8-conformance.test.ts`](../../tests/mbt/f8-conformance.test.ts) |
| `economicExcludeCapturedTiles` | `tileFirstOwner` に基づく占領敵地の経済勝利接続カウント除外（収入・VP は対象） | 実装・TLC 正負例・Witness・MBT・変異検証済 | [`src/core/engine.ts`](../../src/core/engine.ts), [`src/core/resolver.ts`](../../src/core/resolver.ts), [`formal/f8_round_end_balance.qnt`](../../formal/f8_round_end_balance.qnt), [`docs/handoffs/reports/m8a-verification.md`](../handoffs/reports/m8a-verification.md), [`tests/mbt/f8-conformance.test.ts`](../../tests/mbt/f8-conformance.test.ts) |
| `ruinsTribePoolEnabled` (`ruinsCandidateCount=3`) | 部族 5 種プールから決定論 PRNG で重複なし 3 候補抽選・適用 | 実装・TLC・Witness・MBT・変異検証済 | [`src/core/ruins.ts`](../../src/core/ruins.ts), [`formal/f8_round_end_balance.qnt`](../../formal/f8_round_end_balance.qnt), [`docs/handoffs/reports/m8a-verification.md`](../handoffs/reports/m8a-verification.md), [`tests/mbt/f8-conformance.test.ts`](../../tests/mbt/f8-conformance.test.ts) |
| Web UI / 観測射影 / AI 調整 (`M8b-01`〜`M8b-03`) | 自力開拓接続カウント・B手番末待ち表示・凡例/ヘルプ文言更新・既定 `grid6x6_hex` 化・`ai.ts` 遺跡重み・霧非漏洩 | **実装・検証済** | [`src/core/victory.ts`](../../src/core/victory.ts), [`src/core/observation.ts`](../../src/core/observation.ts), [`src/core/ai.ts`](../../src/core/ai.ts), [`src/web/controller.ts`](../../src/web/controller.ts), [`src/web/board.ts`](../../src/web/board.ts), [`src/web/messages.ts`](../../src/web/messages.ts), [`src/web/main.ts`](../../src/web/main.ts), [`index.html`](../../index.html), [`tests/unit/web-m8b-ui.test.ts`](../../tests/unit/web-m8b-ui.test.ts), [`tests/unit/core-m8b-ai.test.ts`](../../tests/unit/core-m8b-ai.test.ts) |

---

## 7. M9 仕様 ⇄ 実装 索引（M9a / M9b 完了 / 2026-12-07）

4 系統文明（軍事・経済・科学・偵察＋無印）と `grid6x6_hex` 標準資源バリエーション（初期 `1/34` = `iron_recruit_0t`、外周 `11/24` = `ore_front`）を `M9_RULE_CONFIG`（= `DEFAULT_RULE_CONFIG`）として本番統合した。既存 `F0`〜`F8` 形式モデル（`.qnt` 22 本）は変更せず凍結維持している。（注：「22 本」は当時の `formal/` 配下の全 `.qnt` の参照数である。M14 で凍結管理する対象は `F0`〜`F8` 本体11本＋Witness 9本の **20本**（＋補完モデル `tests/mbt/models/` 4本）で、台帳は [`m14-extension-roadmap.md`](../m14-extension-roadmap.md) §3・§4.1 に従う。）

| 仕様ID / 項目 | ルール概要 | M9 状態 | 対応実装 / バランス実測 / テスト |
|---|---|---|---|
| `M9a-01` (`civilizations.ts`) | 4 文明（`military`: 初期 Combat / `economic`: 必要資金-8 / `science`: 中世-4 / `scout`: 1歩目周囲視界）＋ `none` | 実装・2段階検証・単体検証済 | [`src/core/civilizations.ts`](../../src/core/civilizations.ts), [`src/core/observation.ts`](../../src/core/observation.ts), [`src/core/ruleset.ts`](../../src/core/ruleset.ts), [`scripts/balance-research/results/m9-civ-mcts.md`](../../scripts/balance-research/results/m9-civ-mcts.md), [`scripts/balance-research/results/m9-scout-roundrobin.md`](../../scripts/balance-research/results/m9-scout-roundrobin.md), [`tests/unit/core-m9-civ-config.test.ts`](../../tests/unit/core-m9-civ-config.test.ts), [`tests/unit/core-m9-production.test.ts`](../../tests/unit/core-m9-production.test.ts) |
| `M9a-02` (`M9_RULE_CONFIG` / `iron-rec0t-ore-front`) | 資金上乗せ 0 の資源特化（`iron_recruit_0t`, `ore_front` 等 5 種）＋ `grid6x6_hex` 初期配置適用（`M8_RULE_CONFIG`・他盤面互換維持） | 実装・2段階＋相互作用検証・単体検証済 | [`src/core/ruleset.ts`](../../src/core/ruleset.ts), [`src/core/economy.ts`](../../src/core/economy.ts), [`src/core/map-graph.ts`](../../src/core/map-graph.ts), [`src/core/engine.ts`](../../src/core/engine.ts), [`scripts/balance-research/results/m9-resource-mcts.md`](../../scripts/balance-research/results/m9-resource-mcts.md), [`scripts/balance-research/results/m9-resource-civ-synergy.md`](../../scripts/balance-research/results/m9-resource-civ-synergy.md), [`tests/unit/core-m9-resource-variants.test.ts`](../../tests/unit/core-m9-resource-variants.test.ts), [`tests/unit/core-m9-production.test.ts`](../../tests/unit/core-m9-production.test.ts) |
| `M9b-01` (Web UI / 霧秘匿) | `#civ-a`/`#civ-b` 選択・HUD 文明と勢力別閾値表示・実効徴兵/建設コスト・`⚒鉄`/`◈鉱石` 描画と詳細・未探索非漏洩 | 実装・境界/UI 検証済 | [`index.html`](../../index.html), [`src/web/controller.ts`](../../src/web/controller.ts), [`src/web/board.ts`](../../src/web/board.ts), [`src/web/messages.ts`](../../src/web/messages.ts), [`src/web/main.ts`](../../src/web/main.ts), [`tests/unit/web-m9-ui.test.ts`](../../tests/unit/web-m9-ui.test.ts), [`tests/unit/web-boundary.test.ts`](../../tests/unit/web-boundary.test.ts) |

---

## 8. M10（バランス仕上げ：経済 90・経済-6・偵察初回1歩）

出典: [`docs/decisions/decision-log.md`](../decisions/decision-log.md)（§20）・[`docs/m10-m12-backlog.md`](../m10-m12-backlog.md)。

| 要件 ID | 内容 | 状況 | 根拠（コード・テスト・検証結果） |
|---|---|---|---|
| `M10-01` (Ruleset) | `M10_RULE_CONFIG` 追加（`M9_RULE_CONFIG` + `economicVictoryTreasury: 90`）と `DEFAULT_RULE_CONFIG = M10_RULE_CONFIG` 昇格（`M3`〜`M9` 凍結保持） | 実装・検証済 | [`src/core/ruleset.ts`](../../src/core/ruleset.ts), [`src/core/engine.ts`](../../src/core/engine.ts), [`tests/unit/core-m10-balance.test.ts`](../../tests/unit/core-m10-balance.test.ts), [`tests/unit/core-m9-production.test.ts`](../../tests/unit/core-m9-production.test.ts) |
| `M10-02` (Civilizations) | `economic` 割引 `-6`（`90→84`）および `scout` 視界モード `"first_step_once"` 本番採択 | 実装・検証済 | [`src/core/civilizations.ts`](../../src/core/civilizations.ts), [`tests/unit/core-m10-balance.test.ts`](../../tests/unit/core-m10-balance.test.ts), [`tests/unit/web-m9-ui.test.ts`](../../tests/unit/web-m9-ui.test.ts) |
| `M10-03` (Core / Fog) | `first_step_once`: 1手番最初の1歩目（1体のみ）の隣接視界開放・反撃死後非復元・手番切替リセット・霧非漏洩・決定論 | 実装・検証済 | [`src/core/validation.ts`](../../src/core/validation.ts), [`src/core/resolver.ts`](../../src/core/resolver.ts), [`src/core/observation.ts`](../../src/core/observation.ts), [`tests/unit/core-m10-balance.test.ts`](../../tests/unit/core-m10-balance.test.ts) |
| `M10-04` (Balance / UI) | 独立ホールドアウト（`20261400`）による MCTS・霧ON 3 AI・5×5総当たり・3種トレース検証、および Web UI 文言/凡例同期 | 実装・検証済 | [`scripts/balance-research/m10-phase-a.ts`](../../scripts/balance-research/m10-phase-a.ts), [`scripts/balance-research/results/m10-phase-a-validation-final.md`](../../scripts/balance-research/results/m10-phase-a-validation-final.md), [`index.html`](../../index.html), [`src/web/board.ts`](../../src/web/board.ts), [`tests/unit/web-m8b-ui.test.ts`](../../tests/unit/web-m8b-ui.test.ts) |

---

## 9. M11（ビジュアル・UI・フレーバー ＆ 実ブラウザ評価）

出典: [`docs/decisions/decision-log.md`](../decisions/decision-log.md)（§21）・[`docs/m10-m12-backlog.md`](../m10-m12-backlog.md)。

| 要件 ID | 内容 | 状況 | 根拠（コード・テスト・検証結果） |
|---|---|---|---|
| `M11-01` (`flavor.ts`) | 古代地中海テーマの5文明・6種遺跡部族・4技術・3施設・ルールガイド・勝敗エピローグの純粋定義 | 実装・検証済 | [`src/web/flavor.ts`](../../src/web/flavor.ts), [`tests/unit/web-m11-ui.test.ts`](../../tests/unit/web-m11-ui.test.ts), [`tests/unit/web-boundary.test.ts`](../../tests/unit/web-boundary.test.ts) |
| `M11-02` (`board.ts` SVG) | 全地形/資源/遺跡/首都のカスタム SVG アート・ユニット盾/HPバー/未行動ハロー・HUD進捗バー・非漏洩境界 | 実装・検証済 | [`src/web/board.ts`](../../src/web/board.ts), [`src/web/controller.ts`](../../src/web/controller.ts), [`tests/unit/web-board.test.ts`](../../tests/unit/web-board.test.ts), [`tests/unit/web-m5a-fog.test.ts`](../../tests/unit/web-m5a-fog.test.ts), [`tests/unit/web-m11-ui.test.ts`](../../tests/unit/web-m11-ui.test.ts) |
| `M11-03` (UI / Setup / Modal) | タイトル/セットアップ・ルールガイド・勝敗リザルトモーダル・開発者UI折りたたみ・`FOCUS_ORDER`同期・レスポンシブ最適化 | 実装・実ブラウザ検証済 | [`index.html`](../../index.html), [`src/web/main.ts`](../../src/web/main.ts), [`src/web/focus.ts`](../../src/web/focus.ts), [`tests/unit/web-m11-ui.test.ts`](../../tests/unit/web-m11-ui.test.ts), [`tests/unit/web-m5b-ai.test.ts`](../../tests/unit/web-m5b-ai.test.ts), [`tests/unit/web-m6b-zoom.test.ts`](../../tests/unit/web-m6b-zoom.test.ts) |

---

## 10. M12（演出・手触り・音響 ＆ 完成検査）

出典: [`docs/decisions/decision-log.md`](../decisions/decision-log.md)（§22）・[`docs/m10-m12-backlog.md`](../m10-m12-backlog.md)。

| 要件 ID | 内容 | 状況 | 根拠（コード・テスト・検証結果） |
|---|---|---|---|
| `M12-01` (`controller.ts` イベント観測) | `ObservedGameEvent`・`visibleRecentEvents`・`lastEventBatchSeq` による霧非漏洩・決定論不変イベント供給 | 実装・検証済 | [`src/web/controller.ts`](../../src/web/controller.ts), [`tests/unit/web-m12-effects-audio.test.ts`](../../tests/unit/web-m12-effects-audio.test.ts) |
| `M12-02` (`effects.ts` 純粋演出) | `GameEvent[]`→視覚/SEキュー計画・AI速度別遅延・`prefers-reduced-motion`抑制・連続上限・設定シリアライズ | 実装・純粋境界検証済 | [`src/web/effects.ts`](../../src/web/effects.ts), [`tests/unit/web-m12-effects-audio.test.ts`](../../tests/unit/web-m12-effects-audio.test.ts), [`tests/unit/web-boundary.test.ts`](../../tests/unit/web-boundary.test.ts) |
| `M12-03` (`audio.ts` ＆ UI配線) | Web Audio API 14種SE＆古代DドリアBGM・`localStorage`永続化・`#fx-layer`/`#turn-banner`・ヘッダー音響UI | 実装・実ブラウザ検証済 | [`src/web/audio.ts`](../../src/web/audio.ts), [`src/web/main.ts`](../../src/web/main.ts), [`index.html`](../../index.html), [`tests/unit/web-m12-effects-audio.test.ts`](../../tests/unit/web-m12-effects-audio.test.ts), [`tests/unit/web-boundary.test.ts`](../../tests/unit/web-boundary.test.ts) |

---

## 11. M14+ 拡張基盤・群島フレーバー・UX刷新（設計確定・未実装）

出典: [`docs/decisions/decision-log.md`](../decisions/decision-log.md)（§24 `M14-D01`〜`M14-D06`）・[`docs/decisions/open-questions.md`](../decisions/open-questions.md)（§6 `M14-Q01`〜`M14-Q06`）。

> [!NOTE]
> 以下は **採択済み次期設計仕様（未実装）** であり、現行実装（M10〜M13 Stage 0）とは分離されている。実装タスクと受け入れ条件は [`docs/m14-extension-roadmap.md`](../m14-extension-roadmap.md) を参照。

| 仕様領域 | ステータス | 主な内容 | 正本仕様ドキュメント |
|---|---|---|---|
| **群島・浮島フレーバー ＆ 3島仕様** | 設計確定・未実装（一部数値は【仮・要シム検証】） | 群島フレーム＋独立ルールカートリッジ型、全島不変コア、島1『星冠の白亜神域』・島2『黒煙の歯車要塞島』・島3『胞子回廊の菌糸島』、2ステップ導入、既存古代地中海の別枠保持 | [`archipelago-flavor-and-islands.md`](archipelago-flavor-and-islands.md) |
| **拡張タッチポイント・効果・形式検証** | 設計確定・未実装 | 5層＋`IslandManifest`、13項目棚卸し（D3 案A）、閉じた18効果語彙、Mod上限2/紋章3＋代替ボーナス、4レイヤー合成、0連鎖、`F0`〜`F8` 凍結＋新規 `F9`・保証境界 | [`extension-architecture-and-effects.md`](extension-architecture-and-effects.md) |
| **4X UXサーベイ ＆ 盤面主役UX** | 設計確定・未実装 | 6系統4Xサーベイ、3案ワイヤーフレーム比較（案1採択：`1280×800` 81–88%占有）、タイル記号化、`BreakdownEntry` ドック、既存UIテスト移行方針 | [`ux-redesign-and-wireframes.md`](ux-redesign-and-wireframes.md) |
| **アセット制作仕様 ＆ 素材一覧** | 設計確定・未実装（外部ブロッカーあり） | 稼働中ファクトリー制約実測、ボドゲ寄せトップビュー＋投影非依存契約、共通化 vs 自由度、4ステージパイプライン、`art/` と `public/` 分離、3島48スロット一覧 | [`asset-production-spec.md`](asset-production-spec.md) |
| **ロードマップ・受入条件・監査計画** | 設計確定・未実装 | 4並列トラック・`WP-0`〜`WP-8`、ハンドオフガイド、16定量受け入れゲート、独立監査ゲート `M14-A1`〜`M14-A3` | [`m14-extension-roadmap.md`](../m14-extension-roadmap.md) |

---

## 12. M15 お題システム（`F10`）

出典: [`docs/decisions/decision-log.md`](../decisions/decision-log.md)（§25 `M15-D01`〜`M15-D04`）・[`docs/spec/current-rules.md`](current-rules.md)（§2・§3・§9・§11・§12）。

| 要件 ID | 内容 | 状況 | 根拠（コード・テスト・検証結果） |
|---|---|---|---|
| `M15-01` (コア・AI・シム) | 仮4枚のお題定義、T3 手番開始時の独立2枚抽選・1枚選択・非公開捨て札、`once`/`atGameEnd` 手番終了評価、VP 内訳・科学/経済タイブレーク算入、AI・Determinize・ISMCTS 対応 | 実装・検証済み（PR #23） | [`src/core/objectives.ts`](../../src/core/objectives.ts), [`src/core/observation.ts`](../../src/core/observation.ts), [`src/core/resolver.ts`](../../src/core/resolver.ts), [`src/core/victory.ts`](../../src/core/victory.ts), [`src/core/ai.ts`](../../src/core/ai.ts), [`src/sim/determinize.ts`](../../src/sim/determinize.ts) |
| `M15-02` (Web UI) | T3 お題選択モーダル、自軍お題ピル/詳細（非公開捨て札含む）、両国比較・結果画面のお題 VP 表示、`privateTo` による決着後ログ秘匿 | 実装・検証済み（PR #23） | [`index.html`](../../index.html), [`src/web/controller.ts`](../../src/web/controller.ts), [`src/web/board.ts`](../../src/web/board.ts), [`src/web/messages.ts`](../../src/web/messages.ts), [`src/web/main.ts`](../../src/web/main.ts) |
| `F10` (形式検証・MBT) | `f10_choice`（選択遷移・独立抽選・行動枠0）・`f10_fog`（進行中霧非干渉・決着後捨て札非公開）・`f10_vp_tiebreak`（`once` 単調性・VP 加算・同時達成タイブレーク逆転） | 検証済み（TLC 3モデル・4証人・MBT） | [`formal/f10_objectives.qnt`](../../formal/f10_objectives.qnt), [`formal/witnesses/f10_witnesses.qnt`](../../formal/witnesses/f10_witnesses.qnt), [`tests/mbt/f10-conformance.test.ts`](../../tests/mbt/f10-conformance.test.ts) |
| `M16-01` (コア・AI・シム) | 戦支度（`warPrepAttackBonus: 1`、回復付き遺跡の排他分岐・非累積・自発攻撃消費・防御反撃非消費・ターン跨ぎ・霧秘匿）、暫定5能力（既存18 `EffectSpec` 再利用）、島×勝利理由別ドロップ表、図鑑・共通プロフィール保存（`10turn4x.profile.v1`） | 実装・検証済み（Issue #5） | [`src/core/civ-abilities.ts`](../../src/core/civ-abilities.ts), [`src/core/ruins.ts`](../../src/core/ruins.ts), [`src/core/resolver.ts`](../../src/core/resolver.ts), [`src/core/observation.ts`](../../src/core/observation.ts), [`src/core/ai.ts`](../../src/core/ai.ts), [`src/sim/cli.ts`](../../src/sim/cli.ts) |
| `M16-02` (Web UI) | ドロップ傾向ヒント、図鑑モーダル、育てる文明パネル（装備3・手持ち5・既存5文明切替）、リザルトドロップ・超過解決UI、HUD紋章表示、戦支度予測/詳細/ログ | 実装・検証済み（Issue #5） | [`index.html`](../../index.html), [`src/web/controller.ts`](../../src/web/controller.ts), [`src/web/board.ts`](../../src/web/board.ts), [`src/web/screens.ts`](../../src/web/screens.ts), [`src/web/messages.ts`](../../src/web/messages.ts), [`src/web/main.ts`](../../src/web/main.ts) |
| `F11` (形式検証・MBT・案A) | `f11_war_prep_machine`（回復/戦支度排他・非累積・自発近接/長距離消費・防御反撃非消費・手番交代/1手番1攻撃・撃破終端・`forest_breaker` 合成、生成 2,459/重複除外 1,743/深さ 8）・`f11_fog_machine`（進行中敵戦支度秘匿・敵部隊可視性と戦支度表示の分離・非視界攻撃元の `warPrepBonus` キー欠落・遺跡イベント本人限定・`forest_breaker` 有無による予測差・決着後開示、生成 1,536/重複除外 1,024/深さ 2）。メタ進行（所持5・装備3・図鑑単調性）は TS 単体テスト範囲。MBT の局所再構成は未探索遺跡化と報酬候補1枚差替のみ（行動力書戻し・撃破後キュー挿入なし） | 検証・再監査済み（TLC 2モデル `queued=0`・5証人固定一致・fresh MBT 6/6・M16-A01 Pass 2 `APPROVE`） | [`formal/f11_war_prep_and_abilities.qnt`](../../formal/f11_war_prep_and_abilities.qnt), [`formal/witnesses/f11_witnesses.qnt`](../../formal/witnesses/f11_witnesses.qnt), [`tests/mbt/f11-conformance.test.ts`](../../tests/mbt/f11-conformance.test.ts) |
