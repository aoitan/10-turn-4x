# 設計判断ログ

- 転記元: `docs/initial-implementation-plan.md` §2（v0.2.1）
- ここには**決定済み**の事項だけを書く。暫定採用と未確定は `open-questions.md` に置く。
- 表の行は計画書から文言を変えずに転記した。正本（`docs/spec/game-design-v0.2.md`）の【決定】は変更しない。
- 計画書の2.1〜2.3の案と食い違う場合は、このログの決定を優先する（計画書 §2.0）。

## 1. レビューで決めたこと（2026-11-24）

| # | 決定 | 内容 |
|---|---|---|
| 1 | すり抜け | 目的地の一致、位置の交換に加え、**同じ隣接（辺）を逆向きに通る移動**を正面すれ違いの競合とする（例：A 0→1→2、B 2→1）。途中マスを共有するだけの交差は競合にしない |
| 2 | 近接攻撃 | P0に入れる。攻撃側が先制し、防衛側が生き残った場合のみ反撃。クリティカルなし。撃破したときだけ進入 |
| 3 | 敵が空けるマスへの進入 | 敵が実際に出られた（または消滅した）なら通常の進入、残ったなら近接攻撃になる |
| 4 | 途中マス（D-01） | 敵は**枠開始時の位置**で判定して通過不可。味方は通過のみ可、到着不可。経路は明示する |
| 5 | 敵首都の通過 | 空の敵首都を通過しただけでは陥落しない。到着のみ |
| 6 | 往復移動 | A→B→Aのように出発元へ戻る経路は不可 |
| 7 | 失敗した移動（D-03、D-07②） | 押し戻し・相打ち・近接で撃破できなかった場合は出発元に戻り（生存時）、通行回数は途中マスも含めて加算しない |
| 8 | HP・攻撃力 | HP4・攻撃力2。形式モデルも揃える |
| 9 | 盤面 | 検証は7マスの一列。形の比較は2×4と3×3（§3.3） |
| 10 | 部隊数 | 1勢力2体（正本どおり） |
| 11 | 行動枠 | ルール確認版は2枠の設定で動かす。正本の「初期3枠」は変えず、P1で戻す。P0は部隊2体のため3枠目が常に空くことが理由 |
| 12 | 海 | 通常は進入不可。航路の検証時だけ解禁設定を使う |
| 13 | 見せ方 | CUIではなく簡素なブラウザ盤面 |
| 14 | 相手 | 1人で両軍を操作する。AIは後回し |
| 15 | 完成条件 | 両軍の予約→枠ごとの結果と理由の文言→10ターンまたは首都陥落まで遊べる（§3.3） |
| 16 | 画面用語 | 正本の用語をそのまま使い、用語集を1枚作る |
| 17 | 文体 | 事実だけを短く書く。古代風の味付けは後 |
| 18 | 仮アート | 領有色・部隊・道路・接続の有無・予約経路を図形と色で示す |
| 19 | 順序 | T00の残り → 移動・同着の検証 → 遊べる版 → 補給・経済 |
| 20 | 監査 | 縦切り（M2）後に1回 |
| 21 | 形式モデルの範囲 | F1を先に作り、F2・F3は遊んで残すと決めたルールから作る |
| 22 | モデル名 | 形式モデルをF0〜F3に改名 |

BGMとSEはルール確認版に含めない（計画書 §2.0）。

## 2. 追加決定事項（2026-11-25 承認）

| ID | 決定・論点 | 確定内容 |
|---|---|---|
| **D-11** | 競合で1体だけ生き残ったが、その行き先に第三の部隊が残っている場合 | 勝者は出発元に残る（1枠で2回戦わない）。#7と同じく通行回数は加算しない。7マスの一列でも実際に起きる |
| **D-12** | 縦切り（M2）で10ターンに達したときの勝敗 | VP配点が未定のため、勝敗を出さず「時間切れ」と領土数を表示する。`status == Finished` とし、以後の操作を受け付けない（P-11相当）。正式な決着はM3で実装する |
| **#4→#1・#3 適用境界** | `#4`（枠開始時の途中マス敵チェック）と `#1`・`#3` の優先順 | `#4` は Phase 1（`collectSlotIntents`）の動的有効性判定で適用し、失効した移動は Phase 2 の競合分類（`#1` 等）に参加しない。`#3`（敵が空けるマスへの進入）は到着マスのみ対象とし、途中マスには適用しない |
| **D-13** | `DependentMove` の相手敵部隊が同枠内で別の第3部隊と近接戦闘して双方生存で元マスに残った場合 | `#3` 通り、第1戦闘後の残HPで第2戦闘（追従側の近接攻撃）をそのまま解決する（1枠内で同一部隊が攻撃側・防衛側の両方で戦闘し得ることを許容し、例外規則を増やさない） |

## 3. 上の決定で解決した論点

論点の原文と、適用された決定の対応。

| ID | 優先度 | 論点 | 具体的な不明点 | P0設計案（「決定」は§2.0） |
|---|---|---|---|---|
| **D-01** | **P0** | 2マス移動の経路指定と途中マス制約 | 距離2の移動では最短経路が複数あり得る。経路を `[step1, step2]` と明示するか目的地のみか？ 途中マスに味方部隊・敵部隊・山・未解禁海がある場合の通過可否は？ | **決定（#4・#6）**：経路明示配列（長さ1〜2）。途中マスの山・未解禁海・枠開始時の敵部隊は通過不可。味方は通過のみ可・到着不可。出発元へ戻る経路は不可。 |
| **D-03** | **P0** | 移動失敗・競合時の通行履歴加算 | 同着競合で押し戻された／相打ちになった／近接攻撃で撃破できず戻った場合、目標マスや途中通過マスに通行履歴 `+1` されるか？ | **進入が確定した移動の通過マス＋到着マスのみ `+1`**（**決定 #7**：失敗時は目標マスも途中マスも `+0`）。 |

| ID | 優先度 | 論点 | 解釈候補 | 採用暫定案・トレードオフ |
|---|---|---|---|---|
| **I-01** | **P0** | 2マス移動の「正面すれ違い」と中間マス交差の定義 | **案A（原子的枠解決）**：目的地一致（同着）＋直接位置交換（`posA==dstB && posB==dstA`）を競合とし、中間マス通過交差は競合としない。<br>**案B（中間交差も競合）**：2マス移動同士が中間マスを共有する場合も同時ダメージ。<br>**案C（サブステップ分解）**：1歩目・2歩目を別フェーズ解決。 | **決定（#1）**：案Aに「同じ辺を逆向きに通る移動」の競合を加える。案Aだけでは、直線0-1-2でA 0→1→2とB 2→1が互いに通り抜けるため。途中マスを共有するだけの交差は競合にしない。 |

- D-07 は②だけが決定済み（#7：出発元マスに戻る）。①と③は未確定のため `open-questions.md` に置く。

## 4. M0・監査運用の決定（計画書 §10 の3）

- 仕様正本スナップショット（`docs/spec/game-design-v0.2.md`）はオーケストレーターが事前配置する。
- `npm test` 単体実行時に `artifacts/poc.itf.json` を自動生成する（`pretest` に組み込む）。
- T00・T01の完了時に、オーケストレーターが軽量ゲート確認を行う。

## 5. M1（T01）検証基準の設計判断（ADR）

| ID | 決定事項 | 内容と根拠 |
|---|---|---|
| **ADR-M1-01** | P-08（勢力処理順非依存）の Apalache 検証方式 | `f1_slot_movement` の経路つき Apalache `--max-steps=8` は State 6 まで成立し State 7 で2時間打ち切りとなったため、①経路つき `--max-steps=4`（1ターン）の Apalache 検査、②`formal/f1_symmetry.qnt` による「1マス1部隊・HP∈{2,4}・任意領有・通行回数0..12・任意acted・任意コマンド（失効含む）」の全盤面空間に対する1枠対称性 `invP08_AnyBoard` の Apalache 帰納検査（`--max-steps=0`、一列・2×4両盤面）、③TLC全探索（一列3T・2×4 2T・10T縮約）による `invP08_PlayerSymmetry` と `invP08_EventSymmetry` の網羅検証の3点セットで受け入れ条件3を満たすものとして承認する（任意盤面の帰納検査は、次の前提の範囲で8ステップ有界より強い）。<br>**前提の境界（A01-04）**：`invP08_AnyBoard`（`--max-steps=0`）の検査対象盤面は `LINE7` と `BOARD_2X4`、部隊は4部隊、陸マスの通行回数の前提は `0..12`。比較対象は状態射影（`units`・`tiles`・`acted`・`status`・`winner`）で、イベント要約の対称性は TLC 側の `invP08_EventSymmetry` で検証する。通行回数 `0..12` の上限12（`P08_MAX_TRAFFIC`）は、`invP08_AnyBoard` の入力定義と `invP08_TrafficWithinRange`（TLC の全探索）が用いる安全な許容上限（検査上限）で、単一マスの到達最大値ではない。`LINE7` 3T、`BOARD_2X4` 2T、10T縮約 `f1_ten_turns` の全到達状態が許容上限 `0..12` に収まることを `invP08_TrafficWithinRange` で確認した。単一マスの到達最大値は、TSエンジンで全合法予約を列挙した実測で 一列3T: 5、2×4 2T: 4、10T縮約: 10（`tests/unit/p08-boundary.test.ts`）。4部隊全予約の通常10T `LINE7` は許容上限を超え、T10 枠1後に13、枠2後に14 に到達し得る（A01監査の例。より早い予約では T7 枠2後に13、T10 枠2後に19 に届く：`tests/unit/p08-boundary.test.ts`）。通常10Tや新盤面へ拡大する際は、枠前入力の通行回数上限を再確認する。 |
| **ADR-M1-02** | 一列インスタンスの Apalache 検査範囲 | 主インスタンス `f1_slot_movement`（`MAX_TURNS=3`、必要12ステップ）の Apalache 6性質は `--max-steps=8`（2ターン完走）までとし、3ターン目は TLC 全探索（1,051,835 distinct states（T04-fix1 で補助変数 `movedThisTurn` を枠つきの進入記録にした後の値。変更前は 1,047,745）、深さ14、キュー残り0）で網羅する。ステップ不足は `latest-verification.md` の換算表に明記する。 |
| **ADR-M1-03** | `formal/tlc-f1.json` のワーカー設定 | 1GBヒープ制約（`-Xmx1G`）を維持したまま、`workers` のみ `8` とし、TLC全探索が現実的な時間（1〜7分）で完了することを許容する。 |

## 6. M2 プレイ確認ゲート決定事項（2026-11-27 / v0.3 方針転換）

M2 ルール確認版のプレイ評価およびオーナー回答に基づき、v0.2 の同時プロット制・グリッド保留から **ヘクス＋Civ タイプの交互逐次ターン制（v0.3）** へ方針を確定する。v0.2 正本スナップショット（`docs/spec/game-design-v0.2.md`）および M2 成果物（ADR-M1-01〜03 含む）は検証済み履歴として保持し、実装の差し替えは v0.3 計画承認後に進める。

| ID | 論点・項目 | 確定内容 |
|---|---|---|
| **V3-01** | グリッド形状 | **ヘクス（odd-r 六角近傍）に一本化**する。正方形4近傍は試作終了とする。 |
| **V3-02** | ターン進行方式 | 同時プロット制を廃止し、**Civ タイプの交互ターン制・ユニット逐次処理**（A手番の全行動完了 → B手番の全行動完了で1ターン終了）とする。 |
| **V3-03** | 先手有利・後手補正 | **後手補正は一旦なし**（文明選択による調整、不利文明での縛りプレイ余地、将来の多人数・大盤面化を考慮）。 |
| **V3-04** | 行動枠 | **残す**（手番内でコマンド実行時に行動枠を消費する上限管理を維持する）。 |
| **V3-05** | 移動（最大2歩）と到着領有 | **1歩ずつ移動（移動力2）**し、**領有はそのユニットの手番（プレイヤーの手番）終了時の滞在マスのみ**とする（通過マス非領有 `P-03` および空の敵首都通過非陥落 `#5` を維持）。 |
| **V3-06** | UI・キーボード操作 | 盤面の視認性は合格（ユニット種別・陣営の見分け改善は今後のアートワークで対応）。操作性改善として **矢印キー／WASD 操作** と **フォーカス解除（選択解除）操作** を追加し、1歩移動止め等の操作負荷を下げる。 |
| **V3-07** | 複数勝利の同時成立（`D-06`） | **引き分け**とする。 |
| **V3-08** | 地形バフ（`D-07`①） | **ターン開始時にそのマスに居る（前ターン終了までに到着している）場合のみ有効**とする。 |
| **V3-09** | 施設建設の条件（`D-08`） | **歩く前のみ可能**とする（移動後の建設、および移動と同時の建設は不可）。 |
| **V3-10** | 徴兵満杯時（`D-09`） | 空きがない場合は**不発**とし、**資金・科学に小ボーナス**を付与する。 |

### v0.3 で前提解消（廃止・置換）となる M2（同時プロット制）固有ルール

`V3-02`（逐次ターン制）への転換により、複数部隊が同一タイミングで予約・衝突することを前提としていた以下は廃止または逐次ルールへ置き換える。

- `#1`（正面すれ違い・同一辺逆向き通行の同時競合）、`#3`（空く予定のマスへの追従分類）、`#4`（枠開始時の途中マス敵による事前失効）
- `D-11`（競合勝者の第三部隊による押し戻し）、`D-13`（同枠内第2戦闘の残HP引き継ぎ）
- `A01-05`（勝者のない `HeadOn` 時の `ConflictResolved.targetTile` 非対称問題そのものが消滅）

### v0.3 F1（V3-T01）検証基準の設計判断（ADR）

| ID | 論点 | 決定内容 |
|---|---|---|
| **ADR-V3-M1-01** | `f1_turn_ten_turns`（10T時間切れ `D-12`）の TLC 状態空間の縮約と上限設定 | 主設定 `f1_turn_movement`（`BOARD_2X4_HEX`・`MAX_TURNS=2`・`PLOTTABLE=UNIT_IDS`）は **完全仕様のまま**（`TRACK_SNAPSHOT=true`・`TRAFFIC_CAP=NO_TRAFFIC_CAP`（頭打ちなし））で TLC 全探索する（V3-T01 実測：1,492,893 distinct states、深さ22、キュー残り0、約73秒）。10T縮約 `f1_turn_ten_turns`（`MAX_TURNS=10`）は **Option A+B** を適用する：<br>**A. `TRACK_SNAPSHOT=false`**：`lastAction` には操作の種別と手番の勢力だけを残し、遷移前の写し（`preUnits`・`preTiles` 等）と操作の詳細は固定値にする。写しを使う不変条件の部分（P-03 の領有差分、P-05 の通過判定、P-06 の訪問差分、P-07 の増分）はこの設定では検査せず、`lastAction` を使わない時相性質 `propTurnTransitions`（手番中の領有不変・手番終了時の滞在マス領有・通行回数の増分・往復禁止・決着後の全観測項目凍結）で遷移の正しさを検査する。<br>**B. `TRAFFIC_CAP=ROAD_THRESHOLD`（=2）**：通行回数を2で頭打ちにする。規則が通行回数を参照するのは道路化判定 `traffic >= 2` だけで、移動・戦闘・領有・勝敗・`D-12` に影響しない厳密な抽象化（`propTurnTransitions` の通行回数の比較も同じ頭打ちを適用）。通行回数3以上の実数の網羅は主設定だけで行う。<br>**PLOTTABLE**：指示書どおりまず `Set("A0", "B0")` で計測し、1,571,209 distinct states、深さ44、キュー残り0、約79秒（`-Xmx1G`・`workers=8`、10分以内）で完走したため、`Set("A0")` への絞り込みは**不要**と判断した。<br>Option A+B 適用前（`TRACK_SNAPSHOT=true`・頭打ちなし・`PLOTTABLE=Set("A0","B0")`）は約3分で 4,526,856 distinct states・キュー残り約168万と増え続けていたため打ち切った。<br>空虚でないことの確認：縮約設定でも、壊れた step（移動時の領有 `stepCaptureOnMove`・往復 `stepRevisit`・決着後の変化 `stepThawFinished`）を `propTurnTransitions` が反例として拒否することを TLC 負例で確かめる（`docs/handoffs/reports/v3-verification.md`）。 |

---

## 7. M3 移行決定事項（2026-11-28 / 補給・経済・VP・7×7ヘクス）

M2 ルール確認版（v0.3、`v0.3-m2-approved`）のプレイ確認承認を受け、M3（補給・経済・自動回復・経済勝利・10T正式VP決着・7×7ヘクス試作盤面）の範囲と仕様を以下に確定する。

| ID | 論点・項目 | 確定内容 |
|---|---|---|
| **M3-01** | M3 スコープ | 補給接続・飛び地・中立道路/航路による接続と敵遮断/再接続、先着ボーナス＋安定生産（二重収穫防止）、接続自国領での手番末自動回復、領土・経済の即時勝利、10T到達時の正式VP決着（タイブレーク含む）、7×7ヘクス試作盤面を対象とする。M4+（施設建設・徴兵・追加研究・技術伝播・地形バフ効果・クリティカル・長距離攻撃・霧・AI・BGM/SE）は含めない。 |
| **M3-02** | 先着ボーナスと二重収穫防止（v0.3 交互ターン整合） | `EndPlayerTurn` の滞在マス領有確定（`captureStations`）と同時に、新規領有かつ `!harvestedThisTurn` の陸マスへ先着ボーナス（`+1`）を付与し `harvestedThisTurn = true` とする。さらに安定生産（`collectStableProduction`）で収入を得たマスも同様に `harvestedThisTurn = true` として **1ターン全体（A・B 共通・1マス1ターン1回）** を厳守し、同ターン中の奪取再収穫および先着と安定生産の二重収穫（`P-07`）を禁止する（B の手番終了で次ターンへ進む際に全タイル `false` にリセット）。 |
| **M3-03** | 自動回復・行動枠・試作パラメータ | 接続された自国領（`pos ∈ connectedTiles[activePlayer]`）で手番を終えた生存部隊は手番末に `healAmount`（既定 `+1`、上限 `initialHp`）回復する。飛び地・海では回復しない。行動枠は初期2部隊構成に合わせて `slotsPerTurn = 2` を維持（初期3枠化・所持金ボーナスは M4）。撃破数（`defeatedEnemyCount`）には先制撃破・反撃撃破の双方を含める。全数値は `RuleConfig` へ外出しする（2倍整数スケール：`initialTreasury: 0`, `connectedIncome: 2`, `enclaveIncome: 1`, `firstArrivalIncome: 1`, `healAmount: 1`, `economicVictoryTiles: 8`, `economicVictoryTreasury: 36`, `vpPerConnectedTile: 4`, `vpPerEnclaveTile: 2`, `vpPerTreasury: 1`, `vpPerDefeat: 4`）。 |
| **M3-04** | 補給接続定義（`C-01` / `I-03`） | 勢力 `p` の供給通過可能マスは `!hasEnemyUnit(t, p) && (owner === p || (owner === null && hasRoad))`。`connectedTiles[p]` は `capitals[p]` から通過可能マスのみで到達できる `owner === p` のマス集合とし、初期状態および毎操作後に純粋再計算する。 |
| **M3-05** | `EndPlayerTurn` 解決順序 | ①領有確定＋先着ボーナス → ②両勢力の補給接続再計算 → ③首都陥落判定（決着時はここで終了、生産・回復を行わない） → ④安定生産（`!harvestedThisTurn` の自国陸マス） → ⑤接続自国領での自動回復 → ⑥領土・経済勝利判定（同時達成は `Draw`） → ⑦B手番かつ `turn >= maxTurns` なら正式VP決着（VP → 接続領土数 → 所持資金 → `Draw`） → ⑧未決着なら手番交代（B手番後は `turn += 1` かつ `harvestedThisTurn` リセット）。 |
| **M3-06** | 7×7 ヘクス盤面の対称性 | odd-r 7行（奇数行）では180度点対称がグラフ自己同型にならないため、`grid7x7_hex` は **上下鏡映対称 `(r, c) -> (6 - r, c)`** で設計し、内海・半島・山4マス・A/B初期配置を厳密同型にする。 |
| **M3-08** | `W2-03`（飛び地再接続）の範囲（`M3-A01-S06`） | `W2-03` は、遮断で飛び地化した自領が再び接続される事象のうち、「元の遮断マス自体の奪還」と「別ルートの新規領有による再接続」の双方を規則上の合法な再接続として包含する。前者は `f2_witnesses.qnt` の `w03ReclaimBlockerTest`、後者は `w03Test`（マス5の新規領有）で確認する。元の遮断マスの再領有は必須としない。 |
| **M3-07** | M3 品質ゲート | 形式モデル（`F2` / `F3` / `F0`）→ TS コア → MBT/fast-check → Web UI → Codex 独立監査（`M3-A01`: Sol + Luna + 統合）で `APPROVE`（Blocker 0, Major 0）まで完走する。 |

### M3 形式検証バックエンド分担・Witness 生成の設計判断（ADR）

| ID | 論点 | 決定内容 |
|---|---|---|
| **ADR-M3-01** | `F2` / `F3` / `F0` の Apalache OOM・SMT 爆発対策および Witness ITF 生成方式 | `F2` の実測で `reach.exclude(Set(cap)).powerset()` は 4GB で 352 秒 OOM となり、`distanceWitness` へ切り替えても `bfsBy`（8段 `foldl`）＋距離 `foldl` の記号展開により `-Xmx8G` でも `--max-steps=2` が 698 秒で 8GB OOM・再修正後も 15 分超停滞した。一方、TLC 全探索は `f2_road_supply_land`（28秒 / 240,322 distinct）・`f2_road_supply_sea`（7分16秒 / 3,035,673 distinct）・負例3件（各4.8秒）を完走し、Witness 4本も TLC `-dumpTrace json` → 厳格 ITF 変換で生成できた。この実測に基づき以下を決定する：<br>1. **BFS `foldl` を含むモデル（`F2`・`F0`）の責務分離**：`F2` および `F0` では Apalache 有界 SMT 検査（`--backend=apalache`）は対象外とし、Apalache は Snowcat 型検査および TLC 用 TLA+ 変換のみを担う。`invP04`・`invP05_SupplyMatchesClosure`（`.powerset()` カット条件）・`invP05_SupplyClosureNoPowerset`（距離 witness）・`invP10`・`invUnitsConsistent` は **TLC 全探索（100% 到達状態網羅）＋負例 TLC** で検証する。<br>2. **BFS `foldl` を持たないモデル（`F1`・`F3`・`smoke`・`poc`）**：`F3_economy_turn` は 4 ノード直線等の小グラフかつ `foldl` なしの直接論理式で接続を記述し、TLC 全探索・`weakFair` 時相・負例に加えて **Apalache 有界クロスチェック（`--max-steps=3`, `JVM_ARGS=-Xmx8G`）** も実施する。<br>3. **Witness 反例 ITF 生成方式**：`scripts/run-v3-quint-suite.mjs` と同様に、Apalache TLA+ 変換 → `tlc2.TLC -dumpTrace json` で最短反例生成 → 厳格 ADR-015 ITF 変換（`scripts/tlc-trace-to-itf.mjs` 等）→ 独立厳格 JS チェッカー（`scripts/itf-strict.mjs` 使用）による検証を採用する（`F0` はさらに TS コア MBT 全ステップ照合）。<br>4. **直列・プロセス衛生**：Apalache（port 8822）と TLC は同時起動せず、実行前に残留 java プロセスを整理する。 |

---

## 8. M4a 移行決定事項（2026-11-29 / 7地形・施設3種・徴兵・行動枠・科学基礎・決定論RNG）

M3 独立監査承認（`v0.3-m3-approved`、`4947bbc`）およびオーナーの M4 回答（A1〜A4）に基づき、P1 拡張を **M4a（盤面・戦闘・内政拡張＋確認用海トグル）** と **M4b（技術ツリー・技術伝播・追加研究ファンブル・科学勝利・長距離攻撃）** に分割し、M4a の確定仕様を定める。

| ID | 論点・項目 | 確定内容 |
|---|---|---|
| **M4a-01** | M4 分割と M4a スコープ（A1） | M4a に以下を含める：①7地形（平地・森・丘・資源・遺跡・山・海）と `grid7x7_hex` 対称配置、②森/丘の地形バフ、③施設3種（経済・科学・防衛）の建設・効果・占領時挙動（`D-08`・`C-03`・`D-04`①）、④徴兵と満杯時不発小ボーナス（`D-09`）、⑤行動枠拡張（初期3枠＋手番開始時所持金ボーナス `D-05`）、⑥科学リソース基礎生産と拡張 VP、⑦決定論シード RNG による近接クリティカル（A2）、⑧Web UI の確認用「海へ進入可（航路テスト）」トグル。技術ツリー・技術伝播・追加研究（0.5倍ファンブル含む）・科学勝利・長距離攻撃は M4b へ送る。 |
| **M4a-02** | 決定論シード RNG と近接クリティカル（A2） | コアエンジンは `Math.random()` を使用せず、`EngineState.rngState` に保持する純粋 PRNG（`config.rngSeed` で初期化）を使う。近接戦闘の攻撃側先制時のみ `critRatePercent`（既定 `15`%）でクリティカル判定を行い、成立時は `+critBonusDamage`（既定 `+1`、基本攻撃 `2` の1.5倍相当）を加算する。反撃にはクリティカルなし。`critRatePercent = 0` で無効化できる。形式検証（`F4`）では確率分岐を非決定選択で表現し、MBT 照合時はトレースが選んだクリティカル結果／シード設定で一致させる。M4b の追加研究ファンブル（0.5倍）も同じ純粋 RNG を使用する方針を確定する。 |
| **M4a-03** | 地形バフ（`D-07`① / `V3-08`） | **丘（`Hill`）**: 攻撃側が手番開始時から同じ丘にいる場合（`unit.pos === unit.stationedAtTurnStart`）のみ、先制攻撃ダメージ `+hillAttackBonus (1)`（反撃には乗らない）。**森（`Forest`）**: 防衛側がいる `targetTile` が森のとき、攻撃側の先制ダメージを `forestDefenseReduction (1)` 軽減する（防衛側は前手番終了までに同マスへ到着済みであり、相手手番中に移動していないため適用される。反撃側には適用しない）。 |
| **M4a-04** | 施設3種（A3 / `D-08` / `C-03` / `D-04`①） | **建設条件（`D-08`）**: 自勢力の生存部隊が滞在中の **自国陸マス** で、歩く前（`!actedThisTurn && !hasMovedThisTurn && mp === moveLimit`）かつ行動枠・必要資金があるときのみ建設可（建設後は `actedThisTurn = true`, `mp = 0`, `remainingSlots -= 1`）。同カテゴリ1マス1基、異種3種まで重ね置き可。**効果**: 経済施設は手番末安定生産に `+2`（飛地 `+1`）、科学施設は手番末に科学 `+2`（飛地 `+1`）、防衛施設は `targetTile` 上の防衛側の被先制ダメージを `defenseFacilityReduction (1)` 軽減する（森と合算しても最低ダメージ `1` 保証）。**占領時**: 防衛施設は占領（手番終了時領有確定 `captureStations` で他勢力へ所有が移った時点）に破壊され `FacilityDestroyed` を発行し、経済・科学施設は破壊されず占領側が引き継ぐ。**先着収入・資金利用**: 先着ボーナスは地形基礎産出のみ（施設分を除外、`C-03`）。手番中に得た資金・残金はそのターン内の後続建設・徴兵に即時利用できる（`D-04`①）。 |
| **M4a-05** | 徴兵（`D-09` / `V3-10`） | 資金 `recruitCost (8)` と行動枠 `1` を使って行う。出現候補は「自軍首都、または自軍首都に隣接する接続済み自国陸マス」で、現在どの生存部隊も乗っていない空きマス（首都優先、次いでタイル ID 昇順）。空きがあれば新部隊（`A2`, `B2`...）を `hp = initialHp`, `newlyRecruited = true`, `mp = 0`, `actedThisTurn = true` で配置し、その手番は行動・移動不可（`newlyRecruited` は次手番開始時に解除。徴兵による配置は進入ではないため**通行回数を増やさない**）。空きが1つも無い場合は **不発（`RecruitMisfired`）** とし、行動枠 `1` のみ消費して **`recruitCost` は消費せず**、`+recruitMisfireTreasuryBonus (2)` と `+recruitMisfireScienceBonus (2)` を付与する。 |
| **M4a-06** | 行動枠拡張（`D-05`） | 初期行動枠を正本どおり `slotsPerTurn = 3` とする（M3 後方互換用には `M3_RULE_CONFIG` で `2` を保持）。さらに各プレイヤーの手番開始時（Turn 1 の A は初期状態作成時）の所持資金に基づき `treasurySlotThresholds = [12, 24]` でボーナス枠（`>= 12` で `+1`、`>= 24` で `+2`）を算出し、`maxSlotsThisTurn` としてその手番中は固定する（手番中の増減では枠数を変えない）。 |
| **M4a-07** | 資源マス・遺跡マス・科学基礎・拡張 VP | **資源（`Resource`）**: 先着・安定生産で基礎収入に加え資金（先着 `+1` / 接続 `+2` / 飛地 `+1`）と科学（先着 `+1` / 接続 `+2` / 飛地 `+1`）を算出する。**遺跡（`Ruins`）**: 手番終了時の領有確定（`captureStations`）で、まだ未踏破（`!ruinsExplored`）の遺跡マスをどちらかの勢力が初めて領有したとき1回だけ `ruinsExplored = true` として資金 `+4`・科学 `+4`・探索数 `+1`（`RuinsExplored`）を付与する（再奪取では再発動しない）。**首都科学**: 接続中の自軍首都は手番末に `capitalScienceIncome (1)` を算出（手番末 `harvestedThisTurn` 連動で1T1回）。**10T VP**: 接続×4＋飛地×2＋資金×1＋撃破×4＋施設数×3＋科学×1＋遺跡探索×3（同点基準は従来どおり合計 VP → 接続領土 → 資金 → 引分）。 |
| **M4a-08** | 長距離攻撃の事前確定仕様（A4 / `D-07`③ → M4b 実装） | 射程 2 ヘクス、**歩く前のみ射撃可**（行動枠 1 消費＋移動力使い切り）、**敵部隊がいるマスのみ指定可**（空振りなし）、目標マスに防衛施設があれば長距離反撃が発生しクリティカルは乗らない。実装は M4b で行う。 |
| **M4a-09** | `M3_RULE_CONFIG` による後方互換 | 既存の M3 形式モデル（`F0`/`F1`/`F2`/`F3`）および M3 MBT/単体テストの検証再現性を壊さないよう、M3 既定値セットを `M3_RULE_CONFIG` として保持し、M3 系テスト・MBT が M3 設定で継続通過する状態を維持する。 |

### M4a 形式検証の設計判断（ADR）

| ID | 論点 | 決定内容 |
|---|---|---|
| **ADR-M4a-01** | `F4_domestic_combat` の TLC 状態空間の分割とガイド付き Witness | 2ターン・全6部隊（現 `f4_mbt`）の TLC 全探索は11分でディスク待ち行列が 1.5GB に達して収束せず（主因は不発の繰り返しと経路ごとの資金・科学分岐）、`f4_ten_turns` で A1 を動かす設定も6.7分で 411,806 distinct と増え続けた。また深い Witness は探索を絞らないと W4-01 が 7.1分・W4-02 が10分超で終わらなかった。実測に基づき以下を決定する：<br>1. **全探索の目的別4分割**: `f4_main`（1T・全6部隊・徴兵・会心）、`f4_two_turns`（2T・A1/B1・会心）、`f4_recruit`（2T・A1/A2・Aの徴兵）、`f4_ten_turns`（10T・操作なし・`TRACK_SNAPSHOT = false`・weakFair `P4-12`）の4インスタンスに分割して TLC 全探索する。<br>2. **`f4_mbt`（2T・全6部隊）の扱い**: `quint run --mbt` シミュレーションおよび MBT 照合（`M4a-T03`）専用とし、2T 目に徴兵と戦闘が同時発生する組合せ等もシミュレーション・MBT・Witness で補う。<br>3. **深い Witness のガイド付き `step`**: `scripts/formal-checks.mjs` の `witnessCheck` に任意の `step` 指定を追加し、`W4-01`〜`W4-04`・`W4-06`〜`W4-07` は元の遷移の部分関係（到達可能性が保存されるガイド付き step）で最短反例を探索する。<br>4. **MBT 照合上限と設定換算**: `F4` モデルは 1陣営最大3部隊（予備1体）を前提とし、`F4_MODEL_CONFIG`（初期資金4・施設/徴兵コスト4・閾値 `{6, 12}`・経済勝利 5/20）を検証用パラメータ表（`M4a-T01-report.md` §6）で定義する。 |

---

## 9. M4b 移行決定事項（2026-11-30 / 技術ツリー・伝播・追加研究・科学勝利・長距離攻撃）

M4a 独立監査承認（`v0.4-m4a-approved`、`db12243`）およびオーナーの M4b 回答（A1〜A4）に基づき、M4b の確定仕様を定める。

| ID | 論点・項目 | 確定内容 |
|---|---|---|
| **M4b-01** | 技術ツリー構成と前提（A1 / A2） | 3系統×1段（`Combat`, `Navigation`, `Domestic`：各科学コスト `6`）＋最終「中世技術」（`Medieval`：科学コスト `10`、前提条件は先行3系統のうち **2系統以上** 解禁済み）の計4技術とする。技術解禁（`UnlockTech`）の**行動枠消費は `0`** とし、必要科学を即時消費して解禁する。 |
| **M4b-02** | 各系統の技術効果（A2） | **戦闘（`Combat`）**: ①長距離攻撃を解禁、②防衛施設建設を解禁（M4b 既定 `defenseRequiresCombatTech: true`）、③解禁時または伝播時に自軍首都が自領かつ防衛施設未設置なら防衛施設を費用0・行動枠0で自動付与。<br>**航海（`Navigation`）**: 当該勢力による海マス進入・海戦・航路化を解禁（確認用「海へ進入可」トグル ON 時は初期解禁扱い。海マスは非領有・施設不可・生産不可）。<br>**内政（`Domestic`）**: 経済施設・科学施設のターン末安定生産を各 `+1` 上乗せ（接続 `+3` / 飛地 `+2`。先着収入は地形基礎のみを維持、`C-03`）。<br>**中世技術（`Medieval`）**: 伝播対象外。解禁即座に **`ScienceVictory`** で決着（凍結）。 |
| **M4b-03** | 技術伝播（A3） | 先行3系統（`Combat`, `Navigation`, `Domestic`）のみ対象（`Medieval` は対象外）。ある技術が世界初解禁されたターン `T0` から **2ターン後**（`turn >= T0 + 2`）の未解禁勢力の手番開始時に自動普及（`TechSpread`）する。`Combat` 伝播時も首都が自領かつ防衛未設置なら防衛施設を自動付与する。 |
| **M4b-04** | 追加研究と決定論ファンブル（A3） | 行動枠 `1`＋資金 `additionalResearchCost (4)` を消費し、決定論 PRNG（`EngineState.rngState`）で通常（85%）科学 `+4`、ファンブル（`researchFumbleRatePercent = 15`%）で半減 `+2` を得る（`AdditionalResearchCompleted`）。D-05 の行動枠上限は手番開始時固定を維持する。 |
| **M4b-05** | 長距離攻撃（`M4a-08` ＋ A4） | `RangedAttack`：戦闘技術（`Combat`）解禁必須（M4b既定）。**歩く前のみ射撃可**（`!actedThisTurn && !hasMovedThisTurn && mp === moveLimit`、行動枠 `1` 消費・`actedThisTurn = true`・`mp = 0`）。グラフ最短距離 **ちょうど 2 ヘクス（山越し・曲射可）** かつ敵生存部隊がいるマスのみ指定可。クリティカルなし。先制ダメージは `max(1, 2 + 丘+1(手番開始時滞在のみ) - 森-1 - 防衛施設-1)`。撃破しても攻撃側は進入せず通行回数も増えない。目標が生存し目標マスに防衛施設がある場合のみ長距離反撃（基本ダメージ `2` に攻撃側位置の森・防衛施設軽減適用、最低 `1`）が発生する。 |
| **M4b-06** | 科学勝利・拡張 VP・後方互換・PoC UI 境界 | `Medieval` 解禁で即時 `ScienceVictory`（10T 未満でも即決着・凍結）。10T 総合 VP に解禁技術数 × `vpPerTech (5)` を加算する。既存 M3/M4a テスト・MBT 互換のため **`M4A_RULE_CONFIG`**（`techEnabled: false`, `defenseRequiresCombatTech: false`, `rangedRequiresCombatTech: false`, `vpPerTech: 0`）と `M3_RULE_CONFIG` を保持する。スマホ確認時の操作ボタン距離・タップ時スクロール・徴兵不発ラベル表現の改修は本番 UI レイアウト工程へ先送りし、PoC では変更しない。 |
| **M4b-07** | `F5` モデルで確定した細目（海の射撃・中世 VP・海トグル分離） | ①**長距離攻撃の対象地形**: 長距離攻撃は攻撃側が移動・進入しないため、航海技術（`Navigation`）未解禁でも**海マス上にいる敵部隊**を狙える（近接撃破は進入を伴うため海目標には航海技術が必要）。<br>②**中世技術の VP 加算**: `Medieval` 解禁時は即時 `ScienceVictory` で決着し、`vpPerTech` による技術数 VP にも `Medieval` 自身を含める。<br>③**`seaPassable` トグルの分離**: 確認用「海へ進入可（航路テスト）」トグル ON（`config.seaPassable = true`）時は航海技術なしでも海へ進入・航路化できるが、勢力の `unlockedTechs`（中世前提 2 系統や技術 VP）には含めない。 |

### M4b 形式検証の設計判断（ADR）

| ID | 論点 | 決定内容 |
|---|---|---|
| **ADR-M4b-01** | `F5_tech_ranged` の TLC 状態空間の分割とガイド付き Witness | 全操作を単一インスタンスへ集約すると 2T・4 部隊長距離戦が 10 分で収束せず、3T 両勢力追加研究等も 4〜6.7 分を要した（`M4b-T01-report.md` §7 実測）。実測に基づき以下を決定する：<br>1. **全探索の目的別 6 分割**: `f5_ranged_combat`（2T・A1/B1・戦闘技術・会心）・`f5_tech_spread`（3T・操作なし・全4技術・A追加研究）・`f5_domestic`（2T・A0/A1・内政）・`f5_navigation`（2T・A0/A1・航海）・`f5_medieval_victory`（2T・操作なし・全4技術・追加研究）・`f5_ten_turns`（10T・戦闘解禁/伝播・`TRACK_SNAPSHOT = false`・weakFair `P5-12`）の 6 インスタンスに分割して TLC 全探索（合計 約 7.4 分・queue 0 完走）する。<br>2. **`f5_mbt`（3T・全部隊・全操作）の扱い**: `quint run --mbt` シミュレーション（600 本 36,000 ステップ検査済み）および `M4b-T03` の MBT 照合専用とする。<br>3. **ガイド付き Witness と代替境界**: 技術系 `W5-03`〜`W5-07` は到達可能性を保存するガイド付き `step` を使用。`Medieval` は解禁即決着のため伝播は構造上起きず、`W5-08` は「戦闘技術未解禁時の防衛建設・長距離拒否 → 解禁後の実行」の境界として定義する。<br>4. **モデル設定換算**: `F5_MODEL_CONFIG`（技術コスト `3/3/3/5`・初期科学 `3`、他の縮約は `F4_MODEL_CONFIG` 準拠）との対応表を `M4b-T01-report.md` §6 で管理する。 |

---

## 10. M5a 移行決定事項（2026-12-03 / ハイブリッド霧・観測射影）

M4b 承認（`v0.4-m4b-approved`、`492dbe3`）およびオーナー回答に基づき、P2 を **M5a（ハイブリッド霧・観測射影）→ M5b（決定論ヒューリスティック AI 対戦）** の 2 段階で進めることを確定する。

| ID | 論点・項目 | 確定内容 |
|---|---|---|
| **M5a-01** | P2 実装順序と AI 境界 | 先に **M5a（ハイブリッド霧＋プレイヤー別観測射影 `PlayerObservation`）** を実装・検証し、続く **M5b** の AI が完全状態ではなく観測射影だけを参照する構成（チートなし）にする。 |
| **M5a-02** | 3段階可視性と `D-10` 永続スナップショット | 各マスを `Unexplored`（未探索・全情報非公開）/ `Explored`（探索済み・再暗転スナップショット）/ `Visible`（現在視界・最新状態）の 3 段階で表す。`Visible` から外れた探索済みマスは「最後に視界内だった時点の `TileSnapshot`（`owner`, `traffic`, `hasRoad`, `harvestedThisTurn`, `ruinsExplored`, `facilities`）＋静的地形・特徴」だけを保持し、視界外での敵による占領・施設建設・通行増加は再視認まで反映しない。 |
| **M5a-03** | ハイブリッド視界と通過/到着の戦略差（`R-FOG-01`） | 現在視界 `visibleTiles(p)` は以下を含む：<br>1. `p` が現在領有する全陸マス `t` とその隣接 1 マス（`neighbors(t)`）。<br>2. `p` の生存部隊のうち、**この手番未移動（`!hasMovedThisTurn`）** の部隊の現在地 `u.pos` とその隣接 1 マス（`neighbors(u.pos)`）。<br>3. `p` の生存部隊のうち、**この手番に移動済み（`hasMovedThisTurn`）** の部隊が通った `u.visitedThisTurn` 自身のみ（移動中の途中経過では周囲 1 マスを開かない）。手番終了時（`EndPlayerTurn` で `hasMovedThisTurn = false` へ戻る時点）に最終滞在マスの周囲 1 マスが視界へ入りスナップショットを更新する。<br>1歩外敵部隊視認範囲 `unitSightTiles(p)` は `visibleTiles(p) ∪ ∪_{t ∈ visibleTiles(p)} neighbors(t)` とし、その上の生存敵部隊の位置・HP のみを観測可能にする（長距離攻撃距離 2 対象は必ず `unitSightTiles` に含まれる）。 |
| **M5a-04** | 両首都の初期公開（`R-FOG-01`） | 初期状態（`createInitialState`）時点で両首都マス（`capitals.A`, `capitals.B`）を双方の `explored` へ登録し初期スナップショットを保持する。相手首都は自軍の `visibleTiles` に入るまで `Explored` 扱いとし、相手首都を起点とする 1 歩外敵部隊視認は行わない。 |
| **M5a-05** | 秘匿経済・決着時全公開・イベントフィルタ | `fogEnabled = true` かつ `status === "Playing"` の間、相手勢力の `treasury`, `science`, `connectedTiles`, `exploredRuinsCount`, `vpBreakdown` は非公開（`null`）とする（`techs`・`techFirstUnlockedTurn`・`defeatedEnemyCount` は伝播予定と整合確認のため公開）。`status === "Finished"` に到達した瞬間、全マス `Visible`・全経済・VP 内訳・全部隊を完全公開する。また `projectEventsForPlayer` により視界外の敵の移動・施設建設・徴兵・不発・遺跡探索・先着/安定生産イベントは相手ログへ漏らさない。<br>**追記（M5a-T04-fix1、M5a-A01 `S01`・`S03`・`S04`・`Q01`）**:<br>1. **1歩外の敵部隊の開示範囲**: 視界外（`Unexplored` / `Explored`）のマスにいる敵部隊は位置・HP のみを開示し、`ObservedUnit.newlyRecruited` は `null` とする（徴兵直後かどうかを漏らさない）。自軍・視界内・全公開では真値。<br>2. **視界外マスとの戦闘ログ**: 視界外のマスとの戦闘（近接・長距離）のログは、与ダメ・反撃ダメ（反撃の有無）・撃破・進入の戦闘結果を記す。一方、`projectEventForViewer` により、操作前後のどちらでも視界外の標的マスの森・防衛施設の軽減と、視界外の攻撃元マスの丘の加算（長距離は反撃に対する攻撃側の森・防衛施設の軽減も）を進行中は 0 にマスクし、内訳の文言を出さない。決着後と God は完全文言で全公開する。<br>3. **決着後の過去ログ**: `status === "Finished"` の後は、進行中に `visibleTo` で秘匿していた過去ログも含め、A・B どの視点でも全ログを完全文言で読める。<br>4. **未探索の隣接マスへの移動試行（`Q01`）**: 隣接する `Unexplored` マスへの `StepMove` を試し、通行不能な地形（山岳、または航海未解禁・航路テスト無効の海）なら `ImpassableTerrain` で拒否される。これは操作の妥当性検査の性質による例外として仕様上受容する（拒否文言は「進入できない地形（海または山）」で、詳細な地形名や見えていない敵部隊の ID は出さない）。進行中の非手番視点には、この拒否理由・拒否ログ・ヒントを出さない。 |
| **M5a-06** | `fogEnabled` 設定・`M4B_RULE_CONFIG`・後方互換 | `RuleConfig` に `fogEnabled: boolean` を追加し、`DEFAULT_RULE_CONFIG` では `true` とする。M1〜M4b 後方互換（霧なし）用のプリセットとして **`M4B_RULE_CONFIG`**（`fogEnabled: false`、その他は M4b 規定値）を新設し、`M3_RULE_CONFIG` / `M4A_RULE_CONFIG` も `fogEnabled: false` とする。既存 16 本の `.qnt`（M1〜M4b）は変更しない。 |

### M5a 形式検証の設計判断（ADR）

| ID | 論点 | 決定内容 |
|---|---|---|
| **ADR-M5a-01** | `F6_hybrid_fog` の TLC 経済・徴兵状態空間分割 | `f6_fog_economy`（両勢力徴兵＋両勢力追加研究＋全4技術解禁）は行動枠・解禁・不発の直積により 12 分超で TLC が収束しなかった（`M5a-T01-report.md` §2 実測）。そのため以下を決定する：<br>1. **経済・徴兵不発の目的別分離**: `f6_fog_economy` は `RECRUITERS = Set(), UNLOCKERS = PLAYERS, UNLOCKABLE = TECH_IDS, RESEARCHERS = Set("B"), MAX_TURNS = 2` に絞る（4,401 distinct / 50.7 秒で科学勝利全公開・研究秘匿を完走）。徴兵不発時の経済秘匿は新設 **`f6_fog_misfire`**（`RECRUITERS = PLAYERS`, 技術・研究なし, 481 distinct / 38.3 秒）へ分離する。<br>2. **複合組合せの補完**: 同一手番に解禁・両勢力追加研究・徴兵を混ぜる複合経路は `f6_mbt` シミュレーション、Witness `W6-04`、および `M5a-T03` の MBT 照合で担保する。 |

---

## 11. M5b 移行決定事項（2026-12-04 / 決定論ヒューリスティック AI 対戦）

M5a 承認（`v0.5-m5a-approved`、`84da6de`）およびオーナー承認に基づき、P2 Phase 2 **M5b（`PlayerObservation` のみを入力とする決定論ヒューリスティック AI 対戦）** の設計方針を以下で確定する。

| ID | 論点・項目 | 確定内容 |
|---|---|---|
| **M5b-01** | AI 入力境界と非チート構造（`AiDecisionContext`） | `PlayerObservation`（M5a / F6 MBT 互換のため無変更）を包み、`src/core/ai.ts` が参照できる情報を **`AiDecisionContext`**（① `observation: PlayerObservation`、② 自軍生存部隊の行動詳細 `ownUnits`（`mp`, `actedThisTurn`, `hasMovedThisTurn`, `visitedThisTurn`, `stationedAtTurnStart`, `newlyRecruited`）、③ 地形・特徴を含まない静的位相グラフ `AiBoardTopology`（`boardId`, `tileIds`, `neighborsByTile`, `capitals`）、④ 公開ルール設定 `config`、⑤ 当該手番内に未探索隣接マスへの移動試行が `ImpassableTerrain` で拒否されたマス集合 `blockedUnexploredTiles`）に厳格限定する。`src/core/ai.ts` は `EngineState`・`MapGraph`・`Math.random`・`Date`・DOM・IO に一切依存しない。 |
| **M5b-02** | コマンド型・停止性・未探索移動拒否への追従 | AI 決定コマンドを `AiCommand = UnitCommand \| { kind: "EndPlayerTurn" }` とし、`src/core/ai-runner.ts` がエンジン適用と連続進行（1 手または手番完了まで）を担う。AI 手番あたりの最大ステップ上限 `MAX_AI_STEPS_PER_TURN = 64` を設け、無限ループを構造的に防ぐ。隣接 `Unexplored` マスへの `StepMove` が `ImpassableTerrain` で拒否された場合は `blockedUnexploredTiles` へ登録して次候補を選び直し（`Navigation` 解禁時には海進入可能化のため同記憶をクリアする）、その他の予期せぬ拒否でも手番を停滞させず `EndPlayerTurn` へ安全フォールバックする。 |
| **M5b-03** | 決定論ヒューリスティック AI 3 プロファイル | 乱数ゼロの決定論スコアリング＋確定的タイブレーク（評価点降順→候補種別優先順→`TileId` / `UnitId` / `TechId` / `FacilityType` 固定順）により、次の 3 プロファイルを提供する：<br>・`balanced`（既定・バランス型）: 首都防衛・即時勝利・有利撃破・未探索/資源/遺跡開拓・施設建設・徴兵・技術解禁・追加研究を均衡評価。<br>・`aggressive`（攻撃・拡張重視）: `Combat` 解禁・敵部隊追撃（近接/長距離）・敵首都圧迫・徴兵と防衛/経済整備を優先。<br>・`science`（内政・科学重視）: `Domestic` / `Medieval` 科学勝利・科学施設・遺跡/科学資源確保・追加研究を優先。 |
| **M5b-04** | Web UI 対戦モード・自動進行・思考秘匿 | Web UI に対戦モード `#match-mode`（`human-vs-human` 既定 / `human-vs-ai` / `ai-vs-human` / `ai-vs-ai`）、AI プロファイル `#ai-profile`、自動進行 `#ai-auto`（既定 ON、約 250ms 間隔）、手動操作 `#ai-step` / `#ai-run-turn` を追加する。`human-vs-ai` / `ai-vs-human` で `#view-mode === "active"` の間は、AI 手番中も常に人間側視点（`A` または `B`）に固定し、相手 AI の視界・経済・秘匿ログ・内部思考理由（`decision.reason`）を画面に出さない（`God` / 決着後 / 霧 OFF / `ai-vs-ai` では AI 判断理由を表示可）。モード切替・再開始・決着時は進行中の AI 自動タイマーを確実にキャンセルする。 |
| **M5b-05** | 形式モデル不変と TS 検証要件 | `formal/` 配下全 18 本の `.qnt` は変更しない（AI は形式モデルのルール空間上で合法手を選ぶプレイヤー役）。代わりに TS 単体および `fast-check` プロパティテストで ① AI 情報非干渉（視界外タイル・相手秘匿値を書き換えても `decideAiCommand` の結果が完全一致＋視界内の敵変化に対する正対照）、② 選択コマンドの合法性（10 ターン対局全手）、③ 全ボード・全 3 プロファイル対局の 10 ターン以内決着・無例外・無無限ループ、④ `src/core/ai.ts` の `EngineState` / `MapGraph` 非依存・純粋性を検証する。 |
| **M5b-06** | M5b スコープ外 | 強化学習 / LLM ベース AI、`P2-UI-LAYOUT`（スマホ向け PoC レイアウト調整）、本番アート、BGM/SE は M5b に含めない。 |
| **M5b-07** | heuristic AI の同点崩し（2026-12-23、M5b-03 の追補） | AI を動かす側が対局ごと・勢力ごとの塩（`aiTieBreakSaltOf`）を渡したときは、同点の手のマスを塩とタイル番号を混ぜた値の順で並べ、徴兵の出現マスを明示する。塩なしは従来の `TileId` 昇順。AI は `rngSeed` を読まず、同じ入力には同じ手を返す（決定性は局単位）。画面の島の対局は常に塩あり、SIM は `playSimMatch` の `heuristicTieBreakSalt: true` のときだけ。理由: 点対称の島で首都2側と33側の勝率差（astral 約15pt、spore 約32pt）がタイル番号の向きから生じていたため。 |

---

## 12. M5c 移行決定事項（2026-12-05 / 遺跡の選択式報酬フレームワーク・F7）

M5b 承認（`v0.5-m5b-approved`、`21768ca`）およびオーナー承認に基づき、P2 Phase 3 **M5c（遺跡の初回領有報酬の選択式フレームワーク化・今回候補数 1 で挙動およびバランス不変）** の仕様を以下で確定する。

| ID | 論点・項目 | 確定内容 |
|---|---|---|
| **M5c-01** | 報酬提示・選択・適用の状態遷移（行動枠 0・手番内即時） | `Phase = "PlayerTurn" \| "RuinsRewardChoice" \| "GameOver"` とする。`EndPlayerTurn` 内の ① 領有確定（`captureStations`）で未探索遺跡の初回領有が 1 件以上発生し、かつ `config.ruinsChoiceEnabled === true` のとき、② 補給再計算 〜 ⑧ 手番交代を一時保留して `phase = "RuinsRewardChoice"` へ遷移し、`pendingRuinsChoices`（`sortedUnitIds` 昇順キュー）を積む。行動枠消費は **0**（残り行動枠 0 でも選択可能）。`RuinsRewardChoice` 中は `ChooseRuinsReward(choiceIndex)` 以外の全操作（移動・攻撃・建設・徴兵・技術・追加研究・`EndPlayerTurn`）を `WrongPhase` で拒否し、範囲外インデックスは `InvalidRuinsChoice` で拒否する。キュー先頭から 1 件ずつ `ruinsExplored = true`・`exploredRuinsCount + 1`・効果適用・`RuinsExplored` 発行を行い、キューが空になった瞬間に ②〜⑧（補給再計算→首都陥落→安定生産→回復→経済勝利→ターン末 VP→手番交代）を自動完遂する。`config.ruinsChoiceEnabled === false` のときは従来どおり即時適用とする。 |
| **M5c-02** | 拡張可能候補スキーマと RNG 不消費・後方互換プリセット | 候補型を `RuinsRewardOption { id, label, effects: { treasury?, science?, heal? }, tags?, tier? }` とする。今回の既定プールは 1 種（`id: "classic_ruins_cache"`, `effects: { treasury: config.ruinsExploreTreasury, science: config.ruinsExploreScience }`, `tags: ["economy", "science"]`, `tier: 1`）。`RuleConfig` に `ruinsChoiceEnabled: boolean` と `ruinsCandidateCount: number`（正整数・既定 `1`）を追加し、`M3_RULE_CONFIG`・`M4A_RULE_CONFIG`・`M4B_RULE_CONFIG` および新設 **`M5A_RULE_CONFIG`**（`fogEnabled: true, ruinsChoiceEnabled: false`）では `false`、`DEFAULT_RULE_CONFIG` では `true` とする。既存 `state.rngState`（Mulberry32）を用いる純粋抽選関数 `drawRuinsCandidates(pool, count, rngState)` は、**`pool.length <= count` のとき `rngState` を消費しない**（既存乱数系列およびゲームバランス完全不変）。 |
| **M5c-03** | 霧の下での可視性と決着時全公開 | 霧 ON・進行中（`fogEnabled && status === "Playing"`）の `PlayerObservation` では、手番側（`viewer === activePlayer`）および `God` に `phase: "RuinsRewardChoice"` と `pendingRuinsChoice`（キュー先頭 1 件）を公開する。**相手側（`viewer !== activePlayer`）には `pendingRuinsChoice: null` とし、さらに `phase` も `"PlayerTurn"` へ正規化して秘匿する**（遺跡踏破の事実漏洩を防ぐ）。新設 `RuinsRewardOffered` イベントおよび `RuinsExplored`（任意フィールド `rewardId?: string` 追加）は進行中 `event.player === viewer` のみ可視とし、決着時（`status === "Finished"`）は A・B・`God` へ全過去ログを全公開する。 |
| **M5c-04** | 決定論 AI の選択フックと停止性 | `AiCommand` に `{ kind: "ChooseRuinsReward"; choiceIndex: number }` を追加し、`src/core/ai.ts` にプロファイル別評価フック `scoreRuinsRewardOption(option, context, profile)` を新設する（同点は `option.id` 昇順 → `choiceIndex` 昇順で確定的タイブレーク）。`balanced` / `aggressive` / `science` の評価重みフックを備え、今回（候補 1）も必ず同フック経由で `choiceIndex: 0` を選択する。`runAiTurn` / `stepAiPlayer` は `EndPlayerTurn` 後に `RuinsRewardChoice` へ入っても同一手番として完遂まで自動継続し、万一の異常時は `choiceIndex: 0` へ安全フォールバックする（`src/core/ai.ts` の `EngineState` / `MapGraph` 非依存は維持）。 |
| **M5c-05** | 形式モデル `F7`・ITF-MBT・情報非干渉検証 | `formal/` 配下既存 18 本の `.qnt`（M1〜M5a）は完全無変更とし、新規形式モデル **`F7`**（`formal/f7_ruins_choice.qnt`・`formal/witnesses/f7_witnesses.qnt`）と `F7` ITF-MBT（専用ミュータント含む）で `P7-01`（フェーズ排他・行動枠 0）、`P7-02`（単調性・二重報酬禁止・キュー完遂）、`P7-03`（霧秘匿・観測非干渉＋意図的漏洩負例の TLC 反証）、`P7-04`（複数遺跡キュー連続選択・決着時全公開）を検証する。さらに TS `fast-check` 情報非干渉テストで、`RuinsRewardChoice` 中に提示候補や報酬内容を差し替えても非手番側観測と AI 入力/決定がバイト同一であることを検証する。 |
| **M5c-06** | Web UI とスコープ外項目 | Web UI に手番側専用の遺跡報酬選択パネル（`#ruins-choice-panel`）と決着後ログ可視化を追加し、相手視点・AI 手番での秘匿を維持する。視点と操作の境界は `M5b-04` と完全に整合させ、次のとおり確定する（M5c-fix1、`M5c-A01` `SOL-01`・`SOL-03` の解決）。(1) **既定の人間固定視点**: `human-vs-ai` / `ai-vs-human` で `#view-mode === "active"`（既定）の間は、AI 手番中（AI の `RuinsRewardChoice` 待機中を含む）も常に人間側視点（`human-vs-ai` は `A`、`ai-vs-human` は `B`）に固定し、相手 AI の `#ruins-choice-panel`・提示候補・`RuinsRewardOffered` / `RuinsExplored` ログ・`#ai-status` の思考理由（`decision.reason`・評価値）をすべて秘匿する。AI が選択を終えて人間の手番に戻った後も、直前の AI 思考理由と秘匿遺跡ログは出さない。(2) **明示視点の仕様例外（ルール確認・観戦用）**: `#view-mode` で `A視点` / `B視点` / `全公開（God）` を明示的に選んだ場合は、その視点の観測射影・ログ・AI 思考理由を表示する（`M5b-04` の明示視点規定と同じ）。ただし **AI 手番中はどの視点でも** 盤面操作・行動ボタン（手番終了・建設・徴兵・技術・追加研究）・`#ruins-choice-panel` はすべて無効・読み取り専用とし、パネルは表示せず候補の選択も受け付けない。(3) **`God` 視点の操作境界**: 人間手番中の `God` 視点は既存 `isReadOnlyView` 規定どおり手番側の操作を代行できる（通常操作・`#ruins-choice-panel` からの選択とも可）。AI 手番中の `God` 視点は操作不可（読み取り専用）とする。(4) 実装・確定仕様の正本は本項と `docs/glossary.md` M5c 節であり、`docs/handoffs/tasks/M5c-T04-web-ui.md` §1-2 の文言と食い違う場合は本項を優先する。境界は `tests/unit/web-m5c-ruins-choice.test.ts` の `m5cAiPendingChoiceViewBoundaryTest`（AI が実際に選択待ちに入る状態）と `m5cGodCanChooseTest` で固定する。**候補 3 つ化・国家特性・報酬の数値設計**、および `P2-UI-LAYOUT`・本番アート・BGM/SE は M5c のスコープ外（後続）とする。 |

---

## 13. M6a 移行決定事項（2026-12-05 / スマホ操作性・レイアウト改善・地形色分け視認性向上）

M5c 承認（`v0.5-m5c-approved`、`d87972d`）およびオーナー指示に基づき、[`open-questions.md`](open-questions.md) で保留していた `P2-UI-LAYOUT`（スマホ操作性・レイアウト・徴兵満杯表記）と地形色分けによる盤面視認性向上を **M6a** として実施し、マップ縮尺変更（ズーム／フィット／パン）は別マイルストーン **M6b** へ分離することを確定する。

| ID | 論点・項目 | 確定内容 |
|---|---|---|
| **M6a-01** | 地形・特徴の色分けと領有表現の両立 | `src/web/board.ts` の視界内（`Visible`）陸マスを特徴別に色分けする（平地: 黄緑 `#d9f0b8`、森: 緑 `#8fd19e`、丘: 茶色 `#deb887`、資源: 薄金 `#f4e285`、遺跡未探索: 薄紫 `#dfd3f2`、遺跡探索済: 石色 `#dcd8cc`、海: 水色 `#bae6fd`、山: 岩グレー `#cbd5e1`）。領有済みマス（A・B）でも特徴の下地色を潰さず、外周の勢力太枠（A 青実線 `#1d4ed8` / B 赤破線 `#b91c1c`）＋内側の薄い勢力ティント層（`<polygon ... fill-opacity="0.22">` 等、`<rect` 不使用）により「地形」と「領有」の両方を一目で判別できるようにする。探索済み・記憶（`Explored`）は特徴・地形ごとに明度と彩度を抑えた記憶パレットを使い、視界内・記憶・未探索（霧 `#44403c`）の 3 段階を明瞭化する。文字・記号併用原則と凡例の色見本スウォッチを維持・追加する。 |
| **M6a-02** | スマホ幅のレイアウト配置改善（`P2-UI-LAYOUT` ①） | `index.html` の `<main>` をセクション単位の CSS Grid 配置に改め、DOM 順を「盤面（`#board` 節） → 手番操作（`#turn-title` 節：遺跡選択・手番終了・建設・徴兵・技術・AI） → カーソルマス詳細 → 状況（経済・VP） → 凡例」とする。デスクトップ幅（`> 900px`）は左列（盤面・詳細・状況・凡例）＋右列（手番操作パネル）の 2 カラム配置を維持し、スマホ幅（`<= 900px`）では盤面の直下に手番操作パネルが来る 1 カラム配置として指の移動・スクロール距離を短縮する。 |
| **M6a-03** | タップ時の左上スクロール戻り解消（`P2-UI-LAYOUT` ②） | `src/web/main.ts` で `boardEl.innerHTML` を差し替える前後で `#board` の `scrollLeft`・`scrollTop` を必ず保存・復元する。また、盤面のクリック／タップ（`click` イベント）は `setApp(clickOrActivateTile(app, tile), false)` とし、タップ直後の `focusAndRevealTile`（`scrollIntoView`）を発火させないことで、タップによる左上方向への意図しないスクロール戻りを解消する。キーボード操作（`handleKeyDown`）および非ポインタの `focusin` では従来どおり `focusAndRevealTile` で可視領域追従を維持する。 |
| **M6a-04** | 徴兵満杯時のボタン表記・案内改善（`P2-UI-LAYOUT` ③） | `formatRecruitButtonLabel` の満杯時（`misfireReady === true`）表記を「徴兵(8)・不発」から **「徴兵(8)・満杯(不発還元)」** に改め、直前の徴兵が失敗したかのような誤認を防ぐ。あわせて `#recruit` の `title` 属性および補足表示（`#recruit-note`）に、配置先が満杯のため押すと費用 0・行動枠 1 で資金・科学の不発還元を得られる旨を案内する。 |
| **M6a-05** | 変更禁止範囲と `M6b`（マップ縮尺）分離 | `formal/` 全 20 本の `.qnt`、`src/core/`、`tests/mbt/` は一切変更しない。**マップの縮尺変更（ズーム・全体フィット・パン）**はタッチ 1 タップ選択との競合回避・`MIN_TEXT_SCALE` 整合・フォーカス追従等の独立論点が多いため **M6b** として分離し、M6a には含めない。本番イラストアート・BGM/SE も引き続き範囲外とする。 |

---

## 14. M6b 移行決定事項（2026-12-05 / マップ縮尺・全体フィット／ズーム）

M6a 承認（`v0.6-m6a-approved`、`f6e3e8a`）およびオーナー指示に基づき、[`open-questions.md`](open-questions.md) で次段分離していた `M6b-ZOOM`（マップ縮尺・全体フィット／ズーム）を **M6b** として確定する。

| ID | 論点・項目 | 確定内容 |
|---|---|---|
| **M6b-01** | 縮尺モデルと段階遷移（`controller.ts`） | 縮尺状態 `BoardZoom = "fit" \| 50 \| 75 \| 100 \| 125 \| 150`（既定 `DEFAULT_BOARD_ZOOM = 100`）を `AppState` の `boardZoom` に保持し、`EngineState` には一切触れない。盤面切替・やり直し・霧切替・海進入切替でも選択中縮尺を引き継ぐ。数値段階は `[50, 75, 100, 125, 150]` で1段階ずつ増減（端でクランプ）、`"fit"` からの段階遷移は実効表示倍率（既定アンカー `75`）を基準に「拡大 (`in`) は真に大きい最小ステップ」「縮小 (`out`) は真に小さい最大ステップ」へ移し、逆方向への飛びや無効操作を防ぐ（`canStepBoardZoom` / `stepBoardZoom`）。 |
| **M6b-02** | SVG 表示幅・可読性・既存テスト両立（`board.ts` / `index.html`） | `BoardView` に任意 `zoom?: BoardZoom` を持たせ、基準幅を `computeBoardBaseWidth(layoutWidth) = Math.ceil(layoutWidth * MIN_TEXT_SCALE)` とする。表示幅 `computeBoardDisplayWidth(layoutWidth, zoom)` は `"fit"` で `null`（`style="width:100%;min-width:0"`、`data-zoom="fit"`）、`100`（既定・省略時）で `style="min-width:${displayWidth}px"`・`data-zoom="100"`（既存 `minWidthTest` 維持）、`50 \| 75 \| 125 \| 150` で `style="width:${displayWidth}px;min-width:${displayWidth}px"`・`data-zoom="${zoom}"` とする。CSS `#board svg { width: var(--board-svg-width, 100%); margin: 0 auto; }` と `main.ts` からの `--board-svg-width` 同期により、`3×3` を含む全盤面で `50% < 75% < 100% < 125% < 150%` の厳密単調増加と `"fit"` の横スクロール 0 を保証する。 |
| **M6b-03** | ズーム中心維持・フォーカス・カメラUI境界 | 縮尺操作バー（`#zoom-fit`「全体フィット」/`#zoom-out`「−」/`#zoom-reset`「100%」/`#zoom-in`「＋」/`#zoom-status`）を `.board-section` 内 `<div class="board-header">` に配置し、`<main>` 直下 5 セクション構成を維持する。純粋関数 `computeScrollForZoom` により、縮尺変更前後で `#board` ビューポート中心の盤面比率を維持してスクロールを補正する（タップ時 `scrollPreserveTest` の 5 行と 1 タップ `setApp(..., false)` は維持）。`FocusTargetId` / `FOCUS_ORDER`（`restart` の直後、`tile` の直前）と `pickFocusFallback`（`zoom-out` / `zoom-in` の端無効化時退避）を統合し、AI 手番・読み取り専用視点・遺跡選択中・決着後でもカメラ縮尺操作を可能とする。 |
| **M6b-04** | 変更禁止範囲と `src/web/` 6ファイル制約 | `formal/` 全 20 本の `.qnt`、`src/core/`、`tests/mbt/` は一切変更しない。`tests/regressions/itf/` は `.gitkeep` のみ維持する。`src/web/` は既存 6 ファイル（`board.ts`, `controller.ts`, `focus.ts`, `keyboard.ts`, `main.ts`, `messages.ts`）を増減せず維持し（`webFilesExistTest`）、SVG に `<rect` を一切出さない（`squareRemovedTest`）。 |
| **M6b-05** | M6b の範囲外 | タッチ 1 タップ選択・ブラウザ標準ズームと競合するピンチジェスチャー／ドラッグパン実装、本番イラストアート、BGM/SE、ルール・バランス変更は M6b のスコープ外とする。 |

---

## 15. M7a 移行決定事項（2026-12-05 / ルール値比較つきモンテカルロ探索シミュレータ）

M6b 承認（`v0.6-m6b-approved`、`45d74d8`）およびオーナー指示に基づき、既存決定論ヒューリスティック AI（`src/core/ai.ts`）では探索できない勝利経路・先手偏り・壊れ筋を調べ、ルール値変更（資源資金ボーナス・遺跡報酬・経済勝利の資金と接続マス数）の影響を横並びで比較する **M7a（ルール値比較つきモンテカルロ探索シミュレータ）** の仕様を確定する。

| ID | 論点・項目 | 確定内容 |
|---|---|---|
| **M7a-01** | 情報前提の型分離と 3 箇所必須明記 | 情報前提を `InfoRegime = "full_info_ignores_fog" \| "observation_only_fog_on" \| "observation_only_fog_off"` として型で分離し、全試合・全掃引条件・全抽出リプレイに `fogEnabled`（ルール上の霧設定）と `infoRegime`（AI の情報前提）を保持する。Markdown レポートでは **①冒頭前提ブロック、②全比較テーブルの各行／見出し、③全抽出リプレイ** の 3 箇所に `全情報 MCTS（霧無視・EngineState 直接探索）` / `観測のみ（霧あり遵守・非チート）` / `観測のみ（霧なし公開盤面）` と `fogEnabled` を必ず明記する。 |
| **M7a-02** | 合法手列挙と満杯徴兵・再現リプレイ（`src/sim/actions.ts`） | `src/core/engine.ts` の公開検証器のみを用いて確定的昇順で全合法 `AiCommand` を列挙する。満杯時（`getAvailableRecruitTiles(state).length === 0`）に `validateRecruitUnit(state, undefined).ok === true` なら `{ kind: "Recruit" }`（`tile` 省略）を 1 件だけ列挙し、`InvalidRecruitTile` を避けて不発還元も探索可能にする。また `replayMatchCommands(boardId, config, commands)` で極端局・最短勝利局を決定論的に完全再現できるようにする。 |
| **M7a-03** | 複数行動手番対応の決定論 UCT-MCTS＋ガイド付きロールアウト（`src/sim/mcts.ts`） | 乱数は `src/core/rng.ts`（`nextRngUint32` / Mulberry32）のみを使用し、`Math.random()` を一切使わない。1 手番中に同一勢力が連続行動できる逐次手番に対応するため、木ノードは単純 negamax ではなく **「勢力 A から見た価値 `valueForA ∈ [0, 1]`」** を統一保持し、親ノードの `activePlayer === "A"` なら `meanForA`、`"B"` なら `1 - meanForA` を UCT で最大化する。終局報酬は勝利 > 引き分け（`0.5`）> 敗北かつ早期勝利加点、未決着上限時は `evaluateTurnLimitVp` の VP 差シグモイドとする。ロールアウトは `epsilon` ランダム＋軽量事前スコアのガイド付きとし、根の選択は最多訪問数（同点は期待値降順→`commandKey` 昇順）とする。 |
| **M7a-04** | 観測のみ確率探索・ルール値掃引比較・CLI | 霧遵守側の探索として `rankAiCandidates` の上位 `topK=5` から Mulberry32 Softmax 温度サンプリングを行う `noisy-heuristic` を用意し、観測射影境界・情報非干渉を維持したまま探索範囲を広げる。掃引条件は **`grid7x7_hex`**（陸 38・資源 6・遺跡 3、`DEFAULT_RULE_CONFIG` 基準）上で 4 軸（`resource`: `+2/+1/0`、`ruins`: `+4+4/資金+4・科学0/資金0・科学+4/0・0`、`econ-treasury`: `36/48/60`、`econ-tiles`: `8 (21%) / 12 (32%) / 16 (42%)`）＋`baseline` を同一シード群で比較し、`npm run sim:balance` CLI で実行・`docs/reports/M7a-balance-sweep.md` へ実測レポートを出力する。 |
| **M7a-05** | 変更禁止範囲とモジュール境界 | `formal/` 全 20 本の `.qnt`、`src/core/`、`src/web/`、`index.html`、`tests/mbt/` は一切変更しない。`tests/regressions/itf/` は `.gitkeep` のみ維持する。`src/sim/` は `src/web/` を import せず、`Math.random()` / DOM に依存しない（Node 24 ネイティブ実行互換のため `enum` / parameter property 不使用、IO は `src/sim/cli.ts` のみに限定）。 |
| **M7a-06** | M7a の範囲外 | Web UI への MCTS 搭載（[decision-log.md](decision-log.md) §11 `M5b-06` と [tests/unit/web-boundary.test.ts](../../tests/unit/web-boundary.test.ts) の境界維持）、`DEFAULT_RULE_CONFIG` の本番数値変更、強化学習、IS-MCTS の信念サンプリングは M7a に含めない（実測レポートを踏まえて後続で判断する）。 |

---

## 16. M7b 移行決定事項（2026-12-06 / バランス研究計画の確定と実験基盤の取り込み）

M7a 承認（`v0.7-m7a-approved`、`d149b1b`）およびオーナー指示に基づき、[`docs/balance-research-plan.md`](../balance-research-plan.md) のレビュー手直しと、`../10-turn-4x-balance-research` worktree で検証された実験基盤・並列研究スクリプトのクリーンな取り込み（**M7b**）を確定する。

| ID | 論点・項目 | 確定内容 |
|---|---|---|
| **M7b-01** | 実験盤面と本番 `BOARD_IDS` の分離（`src/sim/experimental-boards.ts`） | worktree で試作された 3 盤面（`grid5x5_hex`, `grid6x6_hex`, `grid10x10_hex`）を `src/core/map-graph.ts` / `src/core/types.ts` ではなく **`src/sim/experimental-boards.ts`** に配置する。これにより本番 `BOARD_IDS`（4 盤面固定）と `BOARD_PRESETS`、既存 Web・コア単体テスト・形式モデルを一切破壊せず、シミュレータ（`SimBoardId`）および `scripts/balance-research/` から実験盤面を利用できる。 |
| **M7b-02** | 実験用ラウンド末判定フラグ（`roundEndVictory` / `roundEndCapitalFall`） | `src/core/ruleset.ts`・`src/core/resolver.ts` に `roundEndVictory: boolean`（中世科学勝利・経済勝利を B の手番終了時へ遅延し、同時達成時は VP 判定）と `roundEndCapitalFall: boolean`（A 手番での相手首都占領を B 手番終了時まで遅延）を追加する。**両フラグとも `M4A_RULE_CONFIG` 以降すべての既定プリセットで `false`** とし、既定ルール・形式モデル `F0`〜`F7`・MBT 適合の挙動を 1 ステップも変えない。`BOOLEAN_KEYS` に登録し非 boolean 値は `RangeError` で拒否する。 |
| **M7b-03** | シミュレータ拡張・並列研究スクリプト・情報前提明記 | `src/sim/` に `transformInitialState`（`playSimMatch` / `replayMatchCommands` 共通）および CLI `--variants <json>` を追加する。worktree の `scripts/balance-research/`（並列ワーカー `lib/`・Q1〜Q5 スクリプト・結果・`README.md`）を取り込み、参照先を `src/sim/experimental-boards.ts` に切り替えるとともに、`civ-mcts.ts`（`全情報 MCTS（霧無視・fogEnabled=true）`）と `noisy` 群（`観測のみ（霧あり遵守）`）の `infoRegime` を `README.md`・出力とも正確に明記する。 |
| **M7b-04** | 変更禁止範囲とバランス研究計画の位置づけ | `formal/` 全 20 本の `.qnt`、`src/core/types.ts`、`src/core/map-graph.ts`、`src/web/` 6 ファイル、`index.html`、`tests/mbt/` は一切変更しない。`tests/regressions/itf/` は `.gitkeep` のみ維持する。[`docs/balance-research-plan.md`](../balance-research-plan.md) に §1.0（VP 決着ベース型 vs 即時勝利レース型）、Q1 MCTS 31% 後手偏りの 3 構造仮説、Q3 追加研究レバー、二段階検証ゲート、AI バイアス分離を明文化する。実際のルール数値変更は本研究フェーズの対象外とする。 |

---

## 17. M7c 移行決定事項（2026-12-06 / 設計軸 案B 確定・Q1 検証開始）

M7b 承認（`v0.7-m7b-approved`、`d82ee1c`）およびオーナー判断に基づき、バランス研究の目標設計軸を確定する。

| ID | 論点・項目 | 確定内容 |
|---|---|---|
| **M7c-01** | 設計軸「案B（即時勝利レース型）」と三択未導入余白 | 全体目標として **案B（即時勝利レース型）** を採用する。後続（Q5）で三択報酬を導入した際に勝利ターンが早まる見込みを踏まえ、三択未導入の Q1〜Q4 時点では完全決着率（即時勝利合計率）の目標を **65〜80%（VP 決着 20〜35% 許容）** へ緩めて余白を確保し、三択導入後に **75〜85%+（VP 決着 15〜25% 以下）** へ着地させる。制覇・科学・経済の内訳目標は三択未導入時 各 15〜35%（最終 各 20%+）、先手 A 勝率は `noisy` 45〜55%（MCTS 確認 40〜60%）、平均決着ターン 7.0 以上とする。 |
| **M7c-02** | Q1〜Q6 バランス研究完了と M8 本番採択候補の確定 | Q1〜Q6 の 2 段階検証（霧あり `noisy-heuristic` ＋全情報 `mcts-fullinfo`）の結果、本番採択候補を **`t8-tr80-exclCap-lockin-refund` + `tribe-3choice` + `grid6x6_hex`（単一資源維持）** と確定する（MCTS 100局ミラーで **A勝率 51% / 完全決着 100% / 制覇 16%・科学 16%・経済 68% / 平均 6.5T**、部族三択5種 28〜40% 均等）。<br>・Q5 文明ボーナス（首都常駐施設は勝率 59〜66% で過強）および Q6 資源バリエーション（`2kind-iron-rec` で A 48%・敵外周奪取 21% と健闘する一方、科学 8% へ低下し、単一資源 `baseline` 51/49 の均衡が最良）は M8 には同梱せず **M9 へ分離**する。<br>・不採用実験フラグ（`roundEndCapitalFall`, `roundEndSimultaneousDraw`, `resourceVariants`）は研究スクリプト再現性のため opt-in 既定オフ（`false` / `{}`）のまま保持する。 |

---

## 18. M8 移行決定事項（2026-12-06 / M7c 研究成果の本番採択）

`v0.7-m7c-approved`（M7c Q1〜Q6 完了）およびオーナー承認に基づき、本番仕様（`DEFAULT_RULE_CONFIG`・盤面・形式モデル・UI）の移行設計を確定する。

| ID | 論点・項目 | 確定内容 |
|---|---|---|
| **M8a-01** | `M8_RULE_CONFIG` と `DEFAULT_RULE_CONFIG` の採択 | 現行 M5c 既定値を `M5C_RULE_CONFIG` として凍結保存し、M3〜M5c の履歴プリセットを一切破壊せず保持した上で、新規 **`M8_RULE_CONFIG`** を定義して `DEFAULT_RULE_CONFIG` とする。<br>変更項目：`moveLimit: 3`, `attackPower: 3`, `medievalTechCost: 36`, `economicVictoryTreasury: 80`（`economicVictoryTiles: 8` 維持）, `additionalResearchCost: 6`, `additionalResearchSuccessScience: 2`, `additionalResearchFumbleScience: 1`, `resourceFirstArrivalScience: 0`, `resourceScienceConnected: 0`, `resourceScienceEnclave: 0`, `ruinsCandidateCount: 3`, `ruinsTribePoolEnabled: true`, `roundEndVictory: true`, `roundEndEconomicLockIn: true`, `roundEndRefundScienceVp: true`, `economicExcludeCapturedTiles: true`。 |
| **M8a-02** | `grid6x6_hex` の本番昇格 | [`src/sim/experimental-boards.ts`](../../src/sim/experimental-boards.ts) にあった `grid6x6_hex`（36マス・陸26/海6/山4・資源4/遺跡4・点対称）を [`src/core/types.ts`](../../src/core/types.ts)（`BOARD_IDS` 5盤面）および [`src/core/map-graph.ts`](../../src/core/map-graph.ts)（`BOARD_PRESETS`）へ昇格する。`grid5x5_hex` と `grid10x10_hex` は実験盤面（`EXPERIMENTAL_BOARD_IDS`）に留める。Web 既定盤面は M8b で `grid6x6_hex` へ切り替える。 |
| **M8a-03** | 不採用実験フラグの opt-in 保持 | Q1/Q4/Q6 で本番不採用となった `roundEndCapitalFall`（既定 `false`）・`roundEndSimultaneousDraw`（既定 `false`）・`resourceVariants`（既定 `{}`）は、研究スクリプト（`q1`〜`q6`）の再現性および M9 再利用のため、本番 `M8_RULE_CONFIG` では無効のまま `RuleConfig` に保持する（形式モデル `F8` の対象には含めない）。 |
| **M8a-04** | マイルストーン分割（M8a-1 / M8a-2 / M8b / M9） | 安全な段階反映のため以下へ分割する：<br>・**M8a-1**: コア規則（`M8_RULE_CONFIG`）・`grid6x6_hex` 本番昇格・後方互換テスト整備・仕様書更新。<br>・**M8a-2**: 既存 `F0`〜`F7` 形式モデル（`.qnt` 20本）を凍結維持したまま、新規形式モデル **`formal/f8_round_end_balance.qnt`**（ラウンド末勝利判定・経済ロックイン・中世VP還元・占領敵地除外・部族三択）と `tests/mbt/f8-*`・TLC 検証を追加。<br>・**M8b**: 観測射影への自力接続数/保留状態追加・Web UI 対応（HUD「自力接続 X / 8」と B手番末判定待ち表示、凡例/ヘルプ文言更新、既定盤面 `grid6x6_hex` 化、`src/core/ai.ts` の遺跡重み・新ルール対応）。<br>・**M9**: 文明ボーナス（非累積・小規模特化型）および資源バリエーションの再設計とバランス検証。 |
| **M8b-01** | 観測射影トップレベル拡張と霧秘匿方針 | `ObservedEconomy` / `HiddenEconomy` の厳密 5 キー（F6/F7 MBT 基準）を保持したまま、`PlayerObservation` トップレベルへ `economicConnectedCounts`（`filterEconomicConnectedTiles` で算出、霧中の相手勢力は `null`）と `roundEndLockedEconA`（霧中 B 視点では `null`、A 視点・全公開では真偽値）を追加する。これにより B 視点へ A の経済達成・ロックインを一切漏洩しない。 |
| **M8b-02** | Web UI の M8 本番対応と境界維持 | [`src/web/controller.ts`](../../src/web/controller.ts) の `SELECTABLE_BOARDS` 先頭と `createAppState()` 既定を `grid6x6_hex` へ切り替え、`buildEconomyHud` は `game.tileFirstOwner` / `game.roundEndLockedEconA` を直接参照せず `projectObservation` 経由の値だけを読む。[`src/web/board.ts`](../../src/web/board.ts)・[`src/web/messages.ts`](../../src/web/messages.ts)・[`src/web/main.ts`](../../src/web/main.ts)・[`index.html`](../../index.html) に自力接続進捗（`自力接続 X / 8`）、B 手番末判定待ち表示、M8 凡例/ヘルプ、部族報酬ログ名を追加する。 |
| **M8b-03** | `src/core/ai.ts` の M8 ルール適合調整 | `RUINS_WEIGHTS`・`scoreRuinsRewardOption` に経済勝利資金到達ボーナス（`economicReach`）と攻撃力 3 基準の 1 撃圏内脱出回復ボーナスを追加し、`science` の `["science"]` タグ加点 `+1` を含む既存契約を保持する。また `resourceScience=0` 時は `science` プロファイルの資源加点を過大評価しないよう抑え、`economicExcludeCapturedTiles` 下で自力接続詰め中の中立陸マス開拓に加点、および中世解禁後の `AdditionalResearch` を候補から外す。 |

---

## 19. M9 移行決定事項（2026-12-07 / 4 文明＆4 資源バリエーション本番統合）

M8 完了後に実施した M9 2 段階バランス研究（`observation_only_fog_on` の `noisy-heuristic` ＋ `full_info_ignores_fog` の `mcts-fullinfo`）とオーナー承認に基づき、非累積・小規模特化の 4 文明および `grid6x6_hex` 既定資源バリエーション（`iron-rec0t-ore-front`）を本番仕様（`M9_RULE_CONFIG` = `DEFAULT_RULE_CONFIG`）へ統合する。

| ID | 論点・項目 | 確定内容 |
|---|---|---|
| **M9a-01** | 4 文明プリセット（`src/core/civilizations.ts`）と非対称パラメータ | M9 フェーズ 1 検証結果（MCTS 500 局・4 系統ラウンドロビン）に基づき、勝率偏差 `±5pt` 以内に収まった 4 文明＋無印を採用する：<br>・`none`: 無印（補正なし、MCTS 51/49）<br>・`military`: 初期技術 `Combat`（`playerInitialTechs: ["Combat"]`、首都自動防衛なし・`techFirstUnlockedTurn=null` のため相手へ 2T 自動伝播なし、MCTS 46.0%［-4.0pt］）<br>・`economic`: 経済勝利必要資金 `-8`（`80→72`、`playerEconomicTreasuryDiscount: 8`、MCTS 53.0%［+3.0pt］）<br>・`science`: 中世解禁コスト `-4`（`36→32`、`playerMedievalCostDiscount: 4`、MCTS 47.0%［-3.0pt］）<br>・`scout`: 手番内 1 歩目の移動で到着マス隣接まで霧解除（`playerScoutVisionMode: "first_step"`、Stage 1 +1.7pt / +2.3pt）。<br>なお初期技術 `Navigation` は MCTS で `+18.0pt`（68%、6×6 中央海ショートカット）と過強だったため不採用とし、探索・視界系の `scout`（`first_step`）へ差し替えた。 |
| **M9a-02** | `M9_RULE_CONFIG` と `grid6x6_hex` 既定資源（`iron-rec0t-ore-front`） | M9 フェーズ 2 検証（Stage 1 16,000 局、Stage 2 MCTS 500 局、4 文明相互作用 16,000 局）に基づき、Q6 で課題だった資金上乗せ過多（科学 8% 崩壊）を解消した **`iron-rec0t-ore-front`** を採用する：<br>・[`src/core/map-graph.ts`](../../src/core/map-graph.ts) の `GRID6X6_HEX.defaultResourceVariants` に `{ 1: "iron_recruit_0t", 34: "iron_recruit_0t", 11: "ore_front", 24: "ore_front" }` を定義（MCTS **A 53% / B 47%**、科学 14%・経済 70%［A35/B35］・制覇 16%、敵側外周奪取率 **13%→20%**、4 文明相互作用 49.2%〜54.0%）。<br>・[`src/core/ruleset.ts`](../../src/core/ruleset.ts) に `playerInitialTechs` と `useBoardDefaultResourceVariants` を追加し、`M3`〜`M8` 履歴プリセットを凍結保持したまま **`M9_RULE_CONFIG`**（`{ ...M8_RULE_CONFIG, useBoardDefaultResourceVariants: true }`）を `DEFAULT_RULE_CONFIG` とする。<br>・`createInitialState` は `useBoardDefaultResourceVariants=true` かつ明示 `resourceVariants` が空のときのみ `board.defaultResourceVariants` を適用するため、他盤面・`M8_RULE_CONFIG`・明示設定とは完全互換を保つ。 |
| **M9a-03** | 既存形式モデル `F0`〜`F8` と ITF 回帰の保護 | [`formal/`](../../formal/) 全 22 本の `.qnt`（`f8_round_end_balance.qnt` 含む）および [`tests/regressions/itf/`](../../tests/regressions/itf/) は変更せず凍結維持する。M8 形式モデル `F8` は引き続き `M8_RULE_CONFIG` 基準の検証対象として保ち、新規仕様分の不変条件・決定論検証は [`tests/unit/core-m9-production.test.ts`](../../tests/unit/core-m9-production.test.ts) 等で担保する。 |
| **M9b-01** | Web UI の文明選択・実効コスト・鉄/鉱石表示 | [`index.html`](../../index.html)・[`src/web/controller.ts`](../../src/web/controller.ts)・[`src/web/board.ts`](../../src/web/board.ts)・[`src/web/messages.ts`](../../src/web/messages.ts)・[`src/web/main.ts`](../../src/web/main.ts) に勢力 A/B 文明セレクタ（`#civ-a`, `#civ-b`）、HUD 文明表示・勢力別目標反映（経済 `80→72`・中世 `36→32`・徴兵実効コスト・施設実効コスト）、`⚒鉄`・`◈鉱石` の SVG/詳細/凡例を追加した。`Unexplored` マスは早期 return により地形・資源種・効果のいずれも霧外へ一切漏洩しない。 |

---

## 20. M10 バランス仕上げ採択（経済勝利締め付け ＆ 経済・偵察文明調整）

M9 本番運用と探索（[`m10-phase-a-exploration.md`](../../scripts/balance-research/results/m10-phase-a-exploration.md)・[`m10-phase-a-exploration2.md`](../../scripts/balance-research/results/m10-phase-a-exploration2.md)・[`m10-phase-a-decide.md`](../../scripts/balance-research/results/m10-phase-a-decide.md)・[`m10-phase-a-validation-final.md`](../../scripts/balance-research/results/m10-phase-a-validation-final.md)）を経て、経済勝利偏重（M9 時 MCTS 69%）および偵察文明の過大視界リスクを是正する M10 本番仕様を採択した。探索シード（`20261208`）と完全未接触の最終ホールドアウトシード（`20261400`）を厳密分離して検証した。

| ID | 論点・決定事項 | 決定内容・根拠・形式整合 |
|---|---|---|
| **M10-01** | **経済勝利閾値の引き締め（`M10_RULE_CONFIG`）** | `M9_RULE_CONFIG` を凍結維持したまま、`economicVictoryTreasury: 80 → 90`（`economicVictoryTiles: 8` 維持）を変更した `M10_RULE_CONFIG` を [`src/core/ruleset.ts`](../../src/core/ruleset.ts) に追加し、`DEFAULT_RULE_CONFIG = M10_RULE_CONFIG` とした。未接触シード `20261400` の全情報 MCTS（`full_info_ignores_fog`, N=120）で **A勝率 45.0% [36.4%, 53.9%] / 制覇 21.7% / 科学 26.7% / 経済 51.7%**（探索 `20261208` N=100 の A51.0% / 経済56.0% と合算 N=220 で A 47.7% / 制覇 21.8% / 科学 24.5% / 経済 53.6%）を達成し、3種勝利バランスと ±5pt ゲートを通過した。なお候補 `t9-tr80`（接続9・資金80）等は `20261299`（A38%）・`20261400`（Cap13.3% / Econ61.7%）で不安定またはゲート未達となり、`spread3` / `med38` も探索で脱落したため不採用とした。 |
| **M10-02** | **経済文明割引の引き締め（`-8 → -6`）** | [`src/core/civilizations.ts`](../../src/core/civilizations.ts) の `economic` を `economicTreasuryDiscount: 6`（標準 `90→84`）へ調整した。未接触シード `20261400` 霧遵守 AI（`observation_only_fog_on`）で vs 無印 `noisy/balanced` **51.1%**・`noisy/mix` **50.7%**・`heuristic/rotate` **50.0%** と中心値近傍に安定した。 |
| **M10-03** | **偵察文明の `first_step_once` 化** | [`src/core/ruleset.ts`](../../src/core/ruleset.ts) に `"first_step_once"` を追加し、[`src/core/validation.ts`](../../src/core/validation.ts)（`EngineState.scoutFirstStepUnitId?`）、[`src/core/resolver.ts`](../../src/core/resolver.ts)、[`src/core/observation.ts`](../../src/core/observation.ts) で「1手番の最初の1歩目（1体のみ）だけ到着マス周囲1マスを開き、2歩目・同ターン2体目（1体目が反撃死した場合も含む）には発動せず、手番交代時にリセット」する仕様を実装した（`M3`〜`M9` ではプロパティ自体を生成せず後方互換・霧非漏洩を維持）。霧遵守 AI（`20261400`）で vs 無印 **52.6% / 52.9% / 50.0%**（5×5 総当たり全ペア 48.0–52.0%）。 |
| **M10-04** | **形式モデル整合 ＆ 承認済みテスト更新理由** | 形式モデル [`formal/f8_round_end_balance.qnt`](../../formal/f8_round_end_balance.qnt) は凍結 `M8_RULE_CONFIG` を検証するモデルであり、M10 の変更は試作パラメータ `economicVictoryTreasury`（80→90）と opt-in 視界モード追加のみで、F0〜F8 の不変条件（行動枠・補給・霧非漏洩・決定論・ラウンド末判定）と矛盾しない（`formal:typecheck:f8` / `formal:test:f8` 全通過、`formal/` 無改変）。`M10_RULE_CONFIG` の `DEFAULT_RULE_CONFIG` 昇格および仕様変更に伴い、`core-m4b`・`core-m5a`・`core-m5c`・`core-m8a`・`core-q4-q1`・`core-m9-civ-config`・`core-m9-production`・`web-m8b-ui`・`web-m9-ui` の既定値期待アサーションのみを M10 値へ同期し、`M3`〜`M9` 歴史的プリセット検証はすべて保持した。 |

---

## 21. M11 ビジュアル・UI・フレーバー決定事項（2026-12-08 / 実ブラウザ評価ループ反映）

ルール確認用の検証画面から、説明なしでも遊べる古代地中海テーマの完成 UI（M11）へ移行した。コアロジック・形式モデル・霧非漏洩の境界は一切変更していない。

| ID | 論点・決定事項 | 決定内容・根拠・テスト整合 |
|---|---|---|
| **M11-01** | **純粋フレーバー層（`src/web/flavor.ts`）** | 5文明の称号/紋章/背景・6種遺跡部族物語・4技術/3施設解説・4区分ルールガイド・勝敗×理由別の文明名入りエピローグを [`src/web/flavor.ts`](../../src/web/flavor.ts) へ分離した。[`tests/unit/web-boundary.test.ts`](../../tests/unit/web-boundary.test.ts) の純粋モジュール境界（DOM・時刻・乱数禁止）を維持する。 |
| **M11-02** | **カスタム SVG 地形アート ＆ ユニット視覚化（`src/web/board.ts`）** | 全地形・資源（`⚒鉄`/`◈鉱石`/`◆麦`）・遺跡・首都にベクター SVG アート（`data-terrain-art`）を描き、未探索マスは霧雲ストロークのみで早期 return して地形・施設・資源の非漏洩を維持した。ユニットは A円/B菱形の盾メダル・`<line stroke-linecap="round">` HPバー・`obs.remainingSlots` 準拠の未行動ハロー（`data-unit-ready`）を描画し、`noRectTest`（`<rect` 禁止）および `tileGroup` 単層 `<g>` 制約・`strictRowGapTest`（`font-size >= 11`・重なりなし）を維持した。 |
| **M11-03** | **ゲーム画面動線・開発者UI退避・実ブラウザ改善** | [`index.html`](../../index.html) と [`src/web/main.ts`](../../src/web/main.ts) にタイトル＆セットアップ（`#title-overlay`、既定 `human-vs-ai`・`grid6x6_hex`）、ルールガイド（`#rules-modal`）、自動勝敗リザルト（`#result-modal`）を実装し、対戦条件/AI切替/テストモード/メモは `<details id="dev-drawer">` とメモ `<details>` へ折りたたんだ。実ブラウザ評価ループ（`1280x800`・`390x844`）の指摘を受け、「`カーソル` SVGピル化・デスクトップ開始時の `fit` 自動適用・初期状態の `draftSetup` 同期・空 `#rejection` 余白除去・リザルトカードの `h3` 階層統一・モバイル `>=44px` タッチ領域と固定フッター」を反映・再検証した。 |
| **M11-04** | **`FOCUS_ORDER` 同期 ＆ 旧マイルストーン見出しテストの更新理由** | 開発者設定コントロールを司令パネル末尾の `#dev-drawer` へ移した DOM 順に合わせて [`src/web/focus.ts`](../../src/web/focus.ts) の `FOCUS_ORDER` を同期した（`pickFocusFallback` とタブ移動順の設計意図を保持）。また、画面タイトル・ルール文言を本番ゲーム表現へ改めたため、`web-m6a-ui.test.ts`（`M6a` 見出しチェック）・`web-m6b-zoom.test.ts`（`M6a/M6b` 見出しチェック）・`web-m8b-ui.test.ts`（`M8 バランス本番ルール` 文言チェック）・`web-m9-ui.test.ts`（`M9 文明＆資源バリエーション` 文言チェック）の文言アサーションのみを M11 現行表現へ更新し、レイアウト/ズーム/ID一意性/霧秘匿の機能検証はすべてそのまま保持した。 |

---

## 22. M12 演出・手触り・音響決定事項（2026-12-08 / 実ブラウザ評価ループ反映）

`src/core`（ルール・状態遷移・決定論・乱数・形式検証モデル）を一切変更せず、`GameEvent[]` と霧観測射影のみを駆動源とした視覚演出・プロシージャル音響を実装し、ゲーム完成版（M12）へ到達した。

| ID | 論点・決定事項 | 決定内容・根拠・テスト整合 |
|---|---|---|
| **M12-01** | **霧非漏洩・直近イベント観測フック（`src/web/controller.ts`）** | `AppState` に `lastObservedEvents`（`isEventObservableBy` ＋ `projectEventForViewer` 適用済み）と `lastEventBatchSeq` を追加し、`visibleRecentEvents(app)` 経由でのみ視覚・音響演出へ渡す設計とした。これにより霧の向こうの敵行動（未探索タイルへの移動・建設・徴兵・産出・補正内訳）がアニメーションやSEから一切漏洩しない。 |
| **M12-02** | **純粋演出プランナー（`src/web/effects.ts`）** | DOM・Web Audio・時刻・乱数から完全に独立した [`src/web/effects.ts`](../../src/web/effects.ts) に `planVisualEffects`（最大 `MAX_CONCURRENT_CUES=16`、優先度維持、`prefers-reduced-motion` の動作抑制、`skip` 無効化）、`planSoundCues`（重要度順最大3音重複排除）、`getAiStepDelayMs`（`normal` 420ms / `fast` 180ms / `skip` 60ms）、`AudioSettings` シリアライズ（不正JSON・範囲外音量補正）を集約した。 |
| **M12-03** | **プロシージャル Web Audio ＆ 境界テスト更新（`src/web/audio.ts`, `tests/unit/web-boundary.test.ts`）** | 外部音声ファイルを一切使わず、オシレーター＋エンベロープによる14種SEと古代地中海風 D ドリア旋法リラBGM（バックグラウンドタブ自動一時停止、`localStorage` 永続化、未対応環境・例外時の無音フォールバック）を [`src/web/audio.ts`](../../src/web/audio.ts) に隔離した。[`tests/unit/web-boundary.test.ts`](../../tests/unit/web-boundary.test.ts) のルール確認版時代の `AudioContext` 禁止を M12 仕様へ更新し、代わりに `audioBoundaryTest`（`AudioContext` は `audio.ts` 専有、他8モジュール・`src/core` 禁止）および `<audio`/`.mp3`/`.wav`/強化学習の禁止を強制した。 |
| **M12-04** | **実ブラウザ演出配線 ＆ ポップオーバー補正（`index.html`, `src/web/main.ts`）** | `.board-stage` 上の `#fx-layer`（最大20ノード制限・タイマー自動削除）と `#turn-banner`、ヘッダーの `#audio-mute`・`#audio-menu`（`#bgm-toggle`, `#se-volume`, `#bgm-volume`, `#fx-speed`）を実装した。実ブラウザ評価ループで確認した「`1280x800` での `#audio-menu` ポップオーバー左端切れ」をデフォルト `left: 0`＋`toggle` 時右端クランプ（`.align-right`）で修正し、再評価にて `1280x800`・`390x844` ともはみ出し0・AI戦中の未探索タイル演出漏洩0・設定永続化・連打安全性を確認した（なお `prefers-reduced-motion` のメディアエミュレーションはサンドボックスブラウザAPI制約のため未対応、CSS `@media (prefers-reduced-motion: reduce)` と [`tests/unit/web-m12-effects-audio.test.ts`](../../tests/unit/web-m12-effects-audio.test.ts) で検証済み）。 |


---

## 23. M13 限定情報 MCTS（Stage 0）決定事項（2026-12-10）

[`docs/design/imperfect-info-mcts-design.md`](../design/imperfect-info-mcts-design.md) の Stage 0 最小構成に基づき、マルチエージェント役割分担（Gemini オーケストレーター／Claude Opus コア設計・実装／Claude Sonnet 統合・テスト・実験基盤／Codex `gpt-6.2-sol` 事前レビュー・3回独立監査）によって限定情報 MCTS (`ismcts`) と 4 プロファイル直交評価を導入した。`src/core/`・`formal/`・`tests/regressions/itf/`・`src/web/` には M13 起因の変更を加えていない。

| ID | 論点・決定事項 | 決定内容・根拠・検証結果 |
|---|---|---|
| **M13-01** | **入力境界とサニタイズ (`src/sim/determinize.ts`)** | `buildAiDecisionContext` が返す `RuleConfig` には未探索タイルの `resourceVariants` と対局 `rngSeed` が含まれるため、限定情報の入口関数（`sanitizeAiDecisionContext`, `sampleDeterminizedState`, `enumerateObservationLegalCommands`, `decideImperfectMctsCommand`）は `EngineState` を一切受け取らず、先頭で未探索 `resourceVariants` の完全破棄・`rngSeed=0`・`useBoardDefaultResourceVariants=false` へ正規化する。また履歴型 `ObservationHistory` から `GameEvent[]`（`seq` 副経路）を排し、構造化フィールド（`permanentlyBlockedTiles`, `scoutFirstStepUnitId`, `pendingRuinsQueue`）のみを受け取る。 |
| **M13-02** | **Structured Determinization とゼロ知識事前分布 (`src/sim/determinize.ts`)** | Stage 0 はプリセット逆引き（`getBoardPreset` / `experimental-boards`）を禁止し、`tile_distribution` 事前分布のみを使う。`Explored` 再暗転マスの霧記憶を完全保存したまま現在値・複数経路補給遮断を累積修復し、`RuinsRewardChoice` 中は保留補給集合を維持、非整合（`consistent=false`）粒子は探索木・逆伝播に一切採用せず 0 件時は観測優先度へフォールバックする。`assertObservationConsistency` は観測射影・構造・履歴を項目別に検査する。 |
| **M13-03** | **SO-ISMCTS・未探索失敗価値・Stage 0 分岐境界 (`src/sim/ismcts.ts`)** | 単一情報集合木（判断ノード → 手の枝 → 結果ノード）＋ Cowling 式 `availabilityCount` UCB1 を採用。未探索マスへの移動・攻撃が `ImpassableTerrain` で拒否された場合は仮想状態・残枠・乱数を据え置いてブロック記憶を更新し同手番内で別手へ継続する（受理・拒否の双方を期待値に統合）。木内部の候補列挙とロールアウトも両席とも手番側観測射影のみで行う。なお受理後の新規地形・資源・敵観測での一般分岐は Stage 2 範囲とし、Stage 0 では手番・フェーズ・未探索拒否・提示遺跡候補で分岐する。 |
| **M13-04** | **4 プロファイル直交化と後方互換 (`src/sim/objectives.ts`, `mcts.ts`, `policies.ts`, `sweep.ts`, `report.ts`)** | `objectives.ts` に `balanced`/`aggressive`/`science`/`economic` の 4 プロファイル対応評価と観測優先度を実装し、`heuristic` / `mcts-fullinfo` / `ismcts` のすべてで直交選択可能にした（根の席基準でプロファイルを固定し、`opponentProfile` 既定 `balanced`）。`mcts-fullinfo` かつプロファイル・時間予算未指定時、および `--ismcts-games 0` 時の従来掃引・単一乱数ストリーム・Markdown 出力は HEAD（`1acc610`）と完全一致を維持する。一方 `ismcts` を含む対局・掃引では対局 `seed` 非依存の `searchSeed`（既定 `DEFAULT_ISMCTS_SEARCH_SEED = 0x517cc1b7`）と A/B 独立乱数ストリームを使用する。 |
| **M13-05** | **独立監査 (`M13-A00` / `M13-A01`) と比較実験 (`scripts/balance-research/compare-ai-methods.ts`)** | Codex 事前レビュー（`M13-A00`: Blocker 3）および本監査・再監査（`M13-A01` → `Re-audit 1` → `Re-audit 2` → `Re-audit 3`）を経て **Verdict: `APPROVE`（Blocker 0 / Major 0 / Minor 0）** を取得。`grid6x6_hex`・霧あり・`n=2`（A/B スワップ 4 局/カード）小規模比較実験（[`M13-imperfect-mcts-comparison.md`](../reports/M13-imperfect-mcts-comparison.md)）にて、`ismcts(iter=20)` 75% → `iter=40/80` 100% の予算スケーリング、`economic` 指定時の経済勝利 3/4 達成、および 4 並列スピードアップ `2.60x`（115.7s → 44.4s）を確認した。 |

---

## 24. M14+ 拡張基盤・群島フレーバー・UX刷新 設計決定事項（2026-12-13 / 仕様策定）

M10〜M13 Stage 0 完了後、アセットファクトリー導入を踏まえて「複数の世界観・アート・ルールを持つ小規模4Xを共通基盤で制作する」ための次期仕様を壁打ちにより合意した（未実装・次期設計）。詳細は [`archipelago-flavor-and-islands.md`](../spec/archipelago-flavor-and-islands.md)・[`extension-architecture-and-effects.md`](../spec/extension-architecture-and-effects.md)・[`ux-redesign-and-wireframes.md`](../spec/ux-redesign-and-wireframes.md)・[`asset-production-spec.md`](../spec/asset-production-spec.md)・[`m14-extension-roadmap.md`](../m14-extension-roadmap.md) を正本とする。

| ID | 論点・決定事項 | 決定内容・根拠・却下した案 |
|---|---|---|
| **M14-D01** | **群島・浮島フレームの位置づけと不変コア（D1 案A）** | **決定**：**「緩やかな群島フレーム ＋ 独立ルールカートリッジ型」**を採用。1ゲーム＝1つの浮島＝1小規模ヘクスマップで完結させ、島間移動・オーバーワールド・連戦・別島文明の混在は前提にしない。全島共通の不変コア（2勢力・交互逐次ターン・最大10T・ヘクス・行動枠・到着マス手番末領有・共有道路＆BFS補給・ハイブリッド霧・整数決定論・複数勝ち筋＋10T VP構造）を固定する一方、ユニット/タイルの能力と効果、アセット、三択ボーナス、**勝利条件の数値パラメータ**（実験検証後に確定）は島ごとに可変とする。<br>**却下**：単一世界観の地域バリエーション型（表現差が小さいため）、汎用4Xツクール型（形式検証・共通UX・AIの共通化が崩れるため）。 |
| **M14-D02** | **制作する3種類の島と基準島の扱い（D2 案1・新規3テーマ）** | **決定**：既存 M10 古代地中海（`classic_mediterranean`）は互換・回帰基準として別枠保持し、群島3島はすべて新規テーマで制作する。①**島1『星冠の白亜神域』**（天空神話・M10ルール無劣化再現＋全面リスキン検証）、②**島2『黒煙の歯車要塞島』**（峡谷チョークポイント盤面＋重装ユニット数値＋道路閾値1＋低コスト施設＋工業三択）、③**島3『胞子回廊の菌糸島』**（森再生・初領有回復・1回菌糸道＋変異紋章三択の定義済み効果組み合わせ）。 |
| **M14-D03** | **5層＋`IslandManifest` 責務分離と今回実装スコープ（D3 案A）** | **決定**：`Engine` / `Ruleset` / `Scenario` / `Flavor` / `AssetPack` を `IslandManifest` で束ね、`src/core`・`src/sim`・`formal` は `Flavor`/`AssetPack` へ一切依存しない。今回実装対象は **1島1アーキタイプ（データ型は将来複数種対応テーブル）・2通貨（資金/科学）固定・3+1固定枠技術・13項目棚卸しに基づくデータ化** とする。<br>**後回し**：複数ユニット種の徴兵時選択、第3通貨、維持費・破産、任意DAG技術ツリー、別アルゴリズム勝利条件。 |
| **M14-D04** | **閉じた効果語彙・Mod上限・4レイヤー適用順・形式検証（D4 案A＋代替ボーナス）** | **決定**：任意コードプラグインを採らず、エンジン側定義済みの **閉じた18効果プリミティブ**（常在修飾・キーワード能力・即時効果）の組み合わせのみを許可する。**Mod上限はユニット種/タイル種/文明/三択カード各最大2個、試合中の勢力永続紋章は最大3個**とし、4個目以降の紋章獲得時はプール除外ではなく**即時代替ボーナスへ変換**（PRNG消費と3候補提示の不変性を維持）。適用順は **4レイヤー固定（基礎→L2可換上書き→L3 `stackKey` 非累積/異種合算→L4クランプ）**、**0連鎖（トリガー再発火禁止）**、全計算で `BreakdownEntry[]` を返す。形式検証は既存 `F0`〜`F8` を凍結維持したまま新規 **`F9`**（効果合成＋M9/M10＋霧秘匿）を追加し、個別島のバランスは `src/sim/` で検証する。 |
| **M14-D05** | **アセット制作仕様とトップビュー方針（D5 案A）** | **決定**：初期標準の表現は**ボドゲ寄せトップビュー**とし、ゲーム側レンダラーは `anchor`/`bounds` 契約のみに依存してカメラ角度と密結合させない。Z-order・陣営台座（A円/B菱形）・選択/未行動/HP/霧は全島共通でコード描画する。現行アセットファクトリーは単一固定スタイル（中世装飾写本・正面35°）のため、ファクトリー側の `style`／`camera: top_down` 拡張は**独立外部ブロッカー工程（Track D）**に分離し、ゲーム本体は SVG フォールバックで先行実装可能とする。原本（`art/`）と配布物（`public/assets/packs/`）は厳格分離する。 |
| **M14-D06** | **盤面主役UX刷新（D6 案1・タイル記号化・2ステップ導入）** | **決定**：既存4Xサーベイ（Polytopia / Ozymandias / Old World / Civ VI・VII / Endless / Unciv）を踏まえ、**案1（フルキャンバス盤面＋フローティングHUD＋選択時コンテキスト・ボトムドック、100dvh 1画面完結）**を採択（`1280×800` で指標A＝非遮蔽盤面ステージ占有率 81–88%、指標B＝実効非クリップSVG面積率 `>= 60%`。旧UI比の計測式は M14-A0 追補参照。※設計時の左列目安値 `42.5%` および初回疎通時の参考値 `40.84%`〔約1.5倍表記の基数〕とは区別し、同一条件の正式実測ベースラインは [`m14-ux-baseline.md`](../handoffs/reports/m14-ux-baseline.md)〔Desktop `fit` 指標A 44.44% / 指標B 41.61%、Desktop `100%` 指標B 42.99%〕を参照）。**全ヘクス5–6行の常時テキストを廃止してボドゲ記号＋アート中心へ振り切り**、詳細・`BreakdownEntry` 内訳・永続紋章はドック/ツールチップへ移す。導入は **Step 1 群島セレクト → Step 2 選択島セットアップ** の2ステップとする。 |

### M14-A0 明確化追補（2026-12-13）

Phase 0 独立監査（[`M14-A0-spec-audit-report.md`](../handoffs/audits/M14-A0-spec-audit-report.md)：Blocker 5・Major 7・Minor 2）の指摘を受け、上記 D01〜D06 の方針自体は変えずに、各仕様書の曖昧箇所を次のとおり明確化した。正本は各仕様書側にある（本追補は整合記録）。

| 指摘 | 明確化内容 | 反映先 |
|---|---|---|
| **B-01** | 効果語彙へ `CombatAtkMod.appliesTo/condition/scope/stackKey`、`FirstArrivalYieldMod`（敵領奪取を含む新規領有で発動）・`YieldMod` の `scope`（資源はタイル単位評価）を明示。基礎閾値 `>= 1`（`validateRuleset`）と割引後実行時値 `>= 0`（L4）を分離。M3〜M10 全効果の18語彙写像表（§4.5）と、全25文明組合せ・旧5盤面・旧プリセット用フィクスチャによる旧実装比較契約を新設 | `extension-architecture-and-effects.md` §4.1・§4.3・§4.5 |
| **B-02** | 島3の毒胞子氏族／甲殻菌床／硬殻紋章／結晶胞子株紋章／蜜露茸を型付きで確定。4レイヤーの決定順（L2：Override 0件なら L1 維持・複数なら `min`、L3：`abs` 最大→正優先→`sourceKind:sourceId` 辞書順）と `BreakdownEntry` の `status` を固定。`emblemOverflowFallback` を非紋章即時効果の配列とし、紋章上限3・重複取得の真理値表とプール長別抽選契約を追加 | `archipelago-flavor-and-islands.md` §6.3、`extension-architecture-and-effects.md` §4.1–§4.3 |
| **B-03** | `ReplayCommand = UnitCommand \| EndPlayerTurn`。`ReplayRecord` に `islandId`・`rulesetRevision`・`scenarioRevision`（内容ハッシュ）を追加。進行途中復元は接頭辞再生で `pendingRuinsChoices`/`factionEmblems`/`fog`/`rngState` を再構成 | `extension-architecture-and-effects.md` §1.3・§2 |
| **B-04** | 実行（真状態）と予測（`PlayerObservation`＋公開 Ruleset のみ）を分離。可視性表・公開観測同一2状態の非干渉テスト・`buildAiDecisionContext` のサニタイズ境界を明記 | `extension-architecture-and-effects.md` §4.4.1、`ux-redesign-and-wireframes.md` §4.3 |
| **B-05** | 盤面占有率を同一計測式の2指標に統一：指標A（非遮蔽ステージ占有率）Desktop `>= 82%`/`>= 75%`・Mobile `>= 75%`/`>= 60%`、指標B（実効非クリップSVG面積率＆全36ヘクス100%可視）Desktop `>= 60%`（現行実測 40.84%）・Mobile `>= 35%`（等比フィット上限 約39.4%） | `ux-redesign-and-wireframes.md` §3.1・§3.2・§3.5、ロードマップ §4.4 |
| **M-01** | 島2の中央橋梁2マスを `ScenarioDefinition.initialRoads`（`hasRoad: true, traffic: 1`）＋ `roadThreshold: 1` に統一し、工業三択5種の仮効果束を定義（橋梁マスの地形は第2回再監査追補で `Land` に確定） | `archipelago-flavor-and-islands.md` §5.3 |
| **M-02/03/04** | 検証を ① 静的定義検証 ② 実行時不変条件 ③ 小型シナリオ到達必須 Witness・変異テストに分離。`F9` の有限モデル境界（盤面・効果値・キー数・キュー長・打ち切り時は不合格・ITF照合項目）を明記 | `extension-architecture-and-effects.md` §4.4・§5.1.1・§5.3、ロードマップ §4.1–4.2 |
| **M-05** | `core-purity.test.ts`（`islands/` 再帰走査、`effects.ts` 許可）を WP-1、`web-boundary.test.ts`（`flavors/` 再帰走査、静的 `AssetPackManifest`、霧非漏洩の厳格保護）を WP-6 の移行責務に割当 | ロードマップ §4.6 |
| **M-06** | DAG に `WP-3 --> AUD1`・A0 を契約実装の入口として追加。A3 は SVG先行UX承認＋PNG統合追加承認の2段階。`F9` 関連ゲートは WP-2 に帰属。`npm test`（`pretest` 含む）と `:f9` コマンドを明記 | ロードマップ §1・§3・§4.1・§5 |
| **M-07** | 島1は M10 実績（無印ミラー A勝率 45.0%・制覇 21.7%・科学 26.7%・経済 51.7%、軍事 55.7% を含む既存基準）の無劣化維持を基準とし、島2・3のホールドアウト母集団・分母・95%CI・10T VP率/決着ターン・橋梁/森再生トレース確認を本追補およびロードマップ §4.3 に確定（第2回再監査追補で数値を確定） | ロードマップ §4.3 |
| **m-01** | 凍結 `.qnt` を実ファイルに合わせ**20本**（`formal/` 11＋`formal/witnesses/` 9）、補完 `tests/mbt/models/` 4本、ITFフィクスチャ、実ファイル一覧の適合テストを台帳対象とし、ゲート入力は承認済みコミットのパス＋SHA-256 | `extension-architecture-and-effects.md` §5.1、ロードマップ §3・§4.1 |
| **m-02** | アセットは**必須13＋任意3／島（必須計39）**、`AssetSlotEntry.bounds` を追加、Step 1 キービジュアルは既存スロット合成の縮図、配布衛生は WP-0/WP-8 で `public/` 全体を検査 | `asset-production-spec.md` §2.1・§3・§4、ロードマップ §4.5 |

### M14-A0 再監査追補（第2回・2026-12-13）

再監査（[`M14-A0-reaudit1-report.md`](../handoffs/audits/M14-A0-reaudit1-report.md)：`CHANGES_REQUIRED`・残件12）を受け、D01〜D06 の方針は変えずに次のとおり確定した（指示書：[`M14-A0-spec-fixes-2.md`](../handoffs/tasks/M14-A0-spec-fixes-2.md)。正本は各仕様書側）。

| 指摘 | 確定内容 | 反映先 |
|---|---|---|
| **B-01** | `TileSpecDefinition` に `firstArrivalYield` / `stableYield` を追加して基礎産出を資源固有効果2枠から分離。`RESOURCE_VARIANTS` 11種＋デフォルト `Resource` の写像表を全面更新。`iron_recruit` 系3種は `m10_iron_recruit_discount`、`iron_heal` 系2種は `m10_iron_heal_bonus` の共有 `stackKey` とし、異種同時接続フィクスチャを必須化。`CombatDefMod.appliesTo`（森・防衛施設は `first_and_ranged_counter`）と、丘・森・施設の `baseConfig` 値写像（M3=0〜M10=1）を明記 | `extension-architecture-and-effects.md` §1.3・§4.1・§4.5 |
| **B-02** | 常在修飾10種すべてに `stackKey` を必須化。同一エンティティ内 `(kind, stackKey)` 重複は `RangeError`。L3 代表は `abs(delta)` 最大 → 符号付き `delta` 最大 → `sourceKind` 固定順 → `sourceId` → `effectIndex` の全順序。L2 の `applied`/`suppressed` と `delta` 定義、`BreakdownEntry[]` 出力の完全全順序を固定 | 同 §4.1・§4.3 |
| **B-03** | 改訂ハッシュは自身を除外した正規化 JSON の FNV-1a。リプレイ必須条件を「全4定義（パス・通常コマンド・遺跡三択・終局・接頭辞再生）」と「島3専用（紋章超過・重複）」に分離。進行途中復元を必須契約化 | 同 §1.3・§2、ロードマップ §4.2-9 |
| **B-04** | `PublicRulesetView` 型と `projectPublicRuleset` を定義（`resourceVariants`・`rngSeed` を除外）。`hasHiddenUncertainty` と範囲を `PlayerObservation`＋`PublicRulesetView` のみから決定。敵紋章等の公開条件を `status === "Finished"`（`phase === "GameOver"`）に統一 | 同 §1.3・§4.4.1、`ux-redesign-and-wireframes.md` §4.3 |
| **B-05** | 刷新前を ①設計見積（`715×609px`＝42.52%）と ②実測ベースライン（40.84%・`scrollHeight 4283px`・モバイル `+417px`）に区別し、旧 `.board-stage` 相当も同一式で比較する表を新設 | `ux-redesign-and-wireframes.md` §1・§3.1・§3.5、ロードマップ §4.4 |
| **M-01** | 島2橋梁2マスを海ではなく `terrain: "Land"` の鉄橋陸路に `initialRoads`（`traffic: 1, hasRoad: true`）を敷設したチョークポイントとして定義。共通バリデータ・移動（`Navigation` なしでも陸橋は渡河可、左右の `Sea` は取得後に航路化）・補給BFSと整合 | `archipelago-flavor-and-islands.md` §5.3、効果仕様 §4.4 |
| **M-02** | `CaptureHeal` を手番末 ① 領有確定段階（中立・敵領奪取を問わず、1手番1部隊1回）に固定。回復順序（①領有→遺跡選択で中断→②補給→③首都→④生産→⑤自動回復＝`healAmount + AutoHealMod` の後に `TerrainRegenerate`）と複数遺跡キューの Witness を追加 | 効果仕様 §4.1・§4.3・§5.3、`archipelago-flavor-and-islands.md` §6.3 |
| **M-03** | §5.1 ③ を定義の静的必要条件のみとし、実行時の紋章上限3は ① 実行時不変条件へ移動。各勝ち筋の成立は成功Witnessで確認 | 効果仕様 §4.4・§5.1 |
| **M-04** | `F9` の効果値境界を実値（M10 の `-6`/`-4` と島2・3の仮値を含む `-8..+4`）に拡張し、保証を「`F9` が検証した代数法則の前提を `validateRuleset` の範囲内で満たす限り維持」に統一 | 効果仕様 §5.1・§5.1.1、ロードマップ §4.1-3 |
| **M-06** | DAG に `WP-6 最終再確認`（`WP-5` 確定値）を追加し A3 本承認の前提化。§4.2〜§4.5 の全ゲートへ担当 WP を明記。監査ゲートを「4つの独立監査ゲート（A0＋A1〜A3）」に修正 | ロードマップ §1・§2・§4・§5 |
| **M-07** | 島2・3 の母集団（全情報 N≥100、霧あり無印 N≥500、特化文明 vs 無印 400+局、`ismcts` N≥40）、全決着局分母、先手A 45〜55%＋Wilson CI、即時勝利各 12%+/15%+・VP勝利 ≤40%・打ち切り0、決着ターン（島2 6.5〜9.5T／島3 6.0〜9.0T）、±5pt、メカニズムトレースを確定。島1は `M10_RULE_CONFIG` との全遷移一致と既存結果（55.7% セルの経緯を含む）の保持 | ロードマップ §4.3 |
| **m-01** | 適合テストを実ファイル `tests/mbt/{f0,f4,f5,f6,f7,f8}-conformance.test.ts`（計6本）に統一し、基準コミット `ae66c0d` の台帳（`.qnt` 20本＋補完4本）と整合 | 効果仕様 §5.1 ⑥、ロードマップ §3 |

**未変更の方針**：D01〜D06 の採択内容（5層分離、18プリミティブ、Mod上限2・紋章上限3、案1 UX、トップビュー方針）は維持する。本追補で定義した数値のうち「仮」「WP-2/WP-5 で確定」と記したものは、実装・シム検証後に仕様書本体へ追記する。

### M14-A0 再監査追補（第3回・2026-12-13）

第2回再監査（[`M14-A0-reaudit2-report.md`](../handoffs/audits/M14-A0-reaudit2-report.md)：`CHANGES_REQUIRED`・残件10）を受け、D01〜D06 の方針は変えずに次のとおり確定した（指示書：[`M14-A0-spec-fixes-3.md`](../handoffs/tasks/M14-A0-spec-fixes-3.md)。正本は各仕様書側。第2回追補の B-01〜M-07 の記述のうち下表と異なる部分は本追補が優先する）。

| 指摘 | 確定内容 | 反映先 |
|---|---|---|
| **B-01** | `grain` の `firstArrivalYield`・`stableYield` を固定値にせず `baseConfig`（`resourceFirstArrivalTreasury` / `resourceBonusTreasury` / `resourceEnclaveBonusTreasury`）から導出（M3=`0/0/0`、M10=`1/2/1`）。逐次比較ゲートに M3 上の `grain` 比較ケースを必須化 | `extension-architecture-and-effects.md` §4.5.1・§4.5.3、ロードマップ §2（WP-1） |
| **B-02** | 島1〜3 の文明補正と島3 胞子森の `CombatDefMod`/`RoadThresholdOverride` に具体的 `stackKey` を補完。L3 の `sourceId` を `tile:${tileId}:${specId}`／`${entityKind}:${entityId}` に固定し、同種資源2マス・同値競合の入力順入替で代表と `BreakdownEntry[]` が完全一致することを必須ゲート化 | `archipelago-flavor-and-islands.md` §4.1・§5.1・§6.3、効果仕様 §4.3・§5.3 |
| **B-03** | `ReplayRecord.rngSeed` が常に `baseConfig.rngSeed` を上書き（`initRngState(record.rngSeed)`）。改訂ハッシュを UTF-8 バイト列に対する32-bit FNV-1a・8桁小文字16進に固定（既知ベクトル `"{}"`→`"5465b825"`、`'{"id":"test"}'`→`"9fddad40"`）。接頭辞復元を元対局の記録（`pendingRuinsChoices`・`factionEmblems`・`fog`・`rngState`）と照合 | 効果仕様 §1.3・§2、ロードマップ §4.2-9 |
| **B-04** | `PublicRulesetView` から `rulesetRevision` を除外し、非公開値のみ異なる2状態で公開射影・観測が完全一致する契約に。可視性表に視界外1マス敵部隊（位置・HP・陣営台座・ユニット種のみ）の行を追加 | 効果仕様 §1.3・§4.4.1 |
| **B-05** | 旧UI実測値で比較表を完全充足（Desktop 指標A 44.44%／指標B 42.99%〔`#zoom-fit` 41.61%〕、Mobile 指標A 52.52%／指標B 49.70%〔`#zoom-fit` 27.84%／23.93%〕）。比較条件（`ae66c0d`＋濃色試作・倍率100%・スクロール(0,0)）を明記し、手元試作差分は M14 仕様整合の範囲外と注記 | `ux-redesign-and-wireframes.md` §1・§3.1・§3.5、ロードマップ §4.4 |
| **M-02** | 手番末パイプラインで ③ 首都陥落成立時は即時決着し ④・⑤ を実行しない旨を明記。回復順序の変異は終端HPでなく段階別イベント（`CaptureHeal`／`UnitAutoHealed` の `sourceKind`・発火順・適用量）で検出 | 効果仕様 §4.3・§5.3 |
| **M-03** | 三択必須シナリオの検査を `validateCoreIslandManifest(manifest)` に一本化（`ruinsChoiceEnabled === true && ruinsCandidateCount >= 3 && ruinsPool.length >= 3`） | 効果仕様 §4.2・§4.4 |
| **M-04** | `F9` 効果値域をカテゴリ別に定義（戦闘系 `-2..+4`、割引/閾値 `-8..+4`、産出 `0..+4`、即時報酬 `0..+12`、回復系 `0..+6`、道路閾値 `1..3`、紋章 `0..3`）。TLC は有限モデル、MBT は生成トレースに保証が限られ、実島定義は `validateCoreIslandManifest`・fast-check・島別 Witness で補完 | 効果仕様 §5.1.1 |
| **M-06** | WP-1（コア単体検証＋旧プリセット互換フィクスチャ）と WP-4（4島マニフェスト＋実定義比較・リプレイ）の完了条件を分離し、A1 は WP-1〜WP-4 すべてを待つ（DAG・監査表を一致）。A3 を Stage 1（SVG先行UX承認）／Stage 2（PNG統合追加承認）に統一。traceability の「`.qnt` 22本」は当時の `formal/` 全体参照数と注記（M14 凍結対象は20本＋補完4本） | ロードマップ §1・§2・§3・§5、`v3-traceability.md` M9 節 |
| **M-07** | 島2・3 の4対戦セル仕様表（セル1 `mcts-fullinfo` ミラー N≥100／セル2 `noisy-heuristic` ミラー N≥500／セル3 特化4文明 vs 無印 400+／セル4 `ismcts` vs `noisy-heuristic` N≥40）、スコア `S=(winsA+0.5*draws)/N`、正規近似95%CI、`forcedCloseCount===0`、全決着局の分母（`Draw` 含む）を確定。島1は `M10_RULE_CONFIG` との全状態・イベント100%決定論一致で再現性を判定。島3 紋章超過トレースは実プレイまたは専用小型フィクスチャで到達確認 | ロードマップ §4.3 |

### M14-A0 再監査追補（第4回・2026-12-13）

第3回再監査（[`M14-A0-reaudit3-report.md`](../handoffs/audits/M14-A0-reaudit3-report.md)）の残件7件を次のとおり確定した（正本は各仕様書側。[`M14-A0-spec-fixes-4.md`](../handoffs/tasks/M14-A0-spec-fixes-4.md) 参照。第3回以前の追補のうち下表と異なる部分は本追補が優先する）。

| 指摘 | 確定内容 | 反映先 |
|---|---|---|
| **B-03** | 改訂ハッシュの入力を再帰的正規シリアライザ `canonicalJson`（全キーを **UTF-16 コード単位昇順 `a < b ? -1 : a > b ? 1 : 0`** に整列し、`JSON.stringify` へオブジェクトを丸ごと渡さず直接連結）に定義し直した。整数形式キーの数値順自動整列を回避。既知ベクトル `canonicalJson({id:"probe",nested:{"10":"x","2":"y"}})`→`'{"id":"probe","nested":{"10":"x","2":"y"}}'`（UTF-8 FNV-1a `"0e2c6007"`）および `{"\uE000":1,"\u{10000}":1}`→`'{"\u{10000}":1,"\uE000":1}'`（UTF-8 FNV-1a `"361346d3"`）を追加（`"{}"`→`"5465b825"`、`'{"id":"test"}'`→`"9fddad40"` も維持） | 効果仕様 §1.3・§2、ロードマップ §4.2-9 |
| **B-05** | 旧UI比較表に `fit` 選択時の実測と Mobile `100%` 選択時（指標B 51.43%・33/36クリップ）を反映し、スクロール条件を明記。D06 本文の `42.5%`（設計時目安）・`40.84%`（初回疎通参考値）は正式ベースライン（`m14-ux-baseline.md`）への参照注記と整合 | UX仕様 §1・§3.1・§3.5、ロードマップ §4.4、D06 |
| **M-02** | 複数遺跡キュー Witness を①継続局（②〜⑤が1回だけ）／②首都陥落局（③で即決着し ④・⑤・`TerrainRegenerate` は不実行）に分割。島3 §6.3 にも③打ち切りの例外を明記 | 効果仕様 §5.3、島仕様 §6.3 |
| **M-03** | 三択必須シナリオの検査を `ruinsChoiceEnabled === true && ruinsCandidateCount === 3 && ruinsPool.length >= 3` に厳密固定。`ruinsCandidateCount: 4`（プール長5）を `RangeError` で拒否するテストを必須ゲート化 | 効果仕様 §4.2・§4.4 |
| **M-04** | 「`validateRuleset` 通過なら共通不変条件が証明済み」「個別島の全状態遷移リプレイを保証」と読める断定を削除。TLC は `F9` 有限モデル内、MBT は生成トレースへの1ステップ適合に限り、②の保証も検査済み入力・トレース・フィクスチャ範囲に限定し、境界外は代数則との対応設計・`validateCoreIslandManifest`・fast-check・島別 Witness で担保と統一 | 効果仕様 §5.1・§5.1.1・§5.2、ロードマップ §4.1 |
| **M-06** | `WP-0`（配布衛生先行・`4229864` 完了）を前提記録とし、既着手の `WP-1` は **`M14-A0` `APPROVE` → 仕様整合確認 → `WP-1` 完了・マージ → 後続 WP（`WP-2`/`WP-3`/`WP-4`/`WP-6` 等）開始**の順で進行するようロードマップ §1・§2・§5 および進捗台帳を同期。M3 `grain` (`0/0/0`) 互換比較は WP-1（旧プリセット用フィクスチャ）、`classic_mediterranean`・島1 の実定義に対する M10 全25文明比較と旧5盤面回帰は WP-4 の担当に固定。`WP-8` は `art/` 原本生成（現行 API 制約下の先行制作）と `WP-6` 完了後の `public/assets/packs/`・`src/web/` 統合を区別 | ロードマップ §1・§2・§5、効果仕様 §4.5.3、進捗台帳 |
| **M-07** | A2 監査表の「Wilson CI」を廃し §4.3 の正規近似95%CI に統一。`[35%, 65%]` 区間チェックはセル1・セル2のみ。セル3は点推定 `45.0%〜55.0%`、セル4は点推定 `>= 50.0%`、さらに **セル1〜4のすべてで `forcedCloseCount === 0`** を合否条件化 | ロードマップ §4.3・§5 |

---

## 25. M14-WP5 島2・島3 バランス確定（2026-12-14 / `M14-Q01`・`M14-Q02` クローズ）

探索 seed `20271500〜20276499` で調整し、確定値を `src/core/islands/{ferro-cogs,spore-veins}.ts` にロックした。**現行の合格根拠は v3 ホールドアウトと島1 4部パリティ**である。

- **v3 ホールドアウト（現行）**: seed `20351500〜20356499`・ソルト `0x401d0eb`（完全未使用帯）、事前固定局数 n1=400 / n2=2000 / n3=2000 / n4=60、全セル席交換、ロック済みソース・パッチなしで1回だけ実行。両島 `forcedCloseCount === 0`・**全14セル PASS**。
- **島1 4部パリティ（現行）**: M10 保存実績セル1 120局・セル2 600局・25文明組合せ mcts-fullinfo 25局・noisy-heuristic 200局の計 945 局で **0 不一致**。
- **廃止 v1**（`20291500〜20296499`・ソルト `0x401d0e7`）: M14-A2 監査前の席交換なしセル1・2で実行（当時は全項目 PASS 扱い、セル1 A席 Ferro 51.0% / Spore 47.3%）。M14-A2 Major 1（セル1・2 席交換未実施）・Minor 1（強制終了局の集計混入）を含むため合格根拠から外した。
- **廃止 v2**（`20331500〜20336499`・ソルト `0x401d0e9`）: 席交換ありで n3=400 として実行し、セル3 軍事文明が Ferro 55.1% / Spore 55.3% で上限 55.0% を超え FAIL。探索帯 N=2000 の実測で全セル 49.3〜52.8%（95%CI 半幅 ±2.2pt）に収まり、v2（SE ≈ 2.5pt）の値は標本誤差の範囲と整合することを切り分けたうえで、ルール値を変えずに局数だけを引き上げて v3 で再検証した。

根拠・探索経過・メカニズムトレース・v1/v2 の記録・島1パリティは [`M14-islands-balance-report.md`](../reports/M14-islands-balance-report.md)。

| ID | 論点・決定事項 | 決定内容・根拠 |
|---|---|---|
| **M14-D07** | **島2 `ferro_cogs` の確定値（`M14-Q01`/`Q02`）** | HP7・ATK4・移動3・射撃3/反撃2・徴兵6、`roadThreshold: 1`、施設 `5/6/3`・産出 `1/1`、経済 接続7・資金136、大機関時代38（ruleset revision `22ecad9b`）。文明: 科学 `finalTechCost -4 → -2`、偵察 `FirstStepScout` ＋ `VictoryThresholdMod(finalTechCost -4, "civ_scout_signal")`。仮値の移動2は全情報 MCTS ミラーで後手有利（A席 32〜39%、7 構成）かつ首都陥落 `< 12%` のため不採用。重装（HP・攻撃・射撃）・鉄橋チョークポイント（初期道路）・道路閾値1・低コスト施設は維持。ホールドアウト（v3・現行）: セル1 A席 47.3%（95%CI 42.4–52.1%）・平均 7.18T・陥落 36.8 / 経済 33.0 / 科学 26.5%、セル2 A席 51.1%（48.9–53.3%）、セル3 51.7 / 52.9 / 54.9 / 52.0%（各 N=2000）、セル4 ismcts 61.7%（N=60）。（廃止 v1 の参考値: セル1 A席 51.0%（46.1–55.9）・平均 7.00T・陥落 38.0 / 経済 35.0 / 科学 24.5%、セル2 48.9%、セル3 49.1 / 50.7 / 51.2 / 51.0%、セル4 66.7%。廃止 v2 はセル3 軍事 55.1% で FAIL。） |
| **M14-D08** | **島3 `spore_veins` の確定値（`M14-Q01`/`Q02`）** | 経済 接続9・資金100（他は `M10_RULE_CONFIG`）、軍事文明は `IgnoreTerrainDefense(1)` のみ（ruleset revision `0d43cae7`）。キーワード・タイル効果・変異三択は仕様値のまま。森の1回道路化で接続が速く、接続8では経済勝利が後手に偏る（同一 seed 対比較で接続9が +2〜3pt）。軍事文明の `InitialTech("Combat")` 併用は霧遵守 AI で 44.5〜47.9% と下限際で、`amount: 2` は地形防御1で頭打ちのため不変だったため外した（島3の `IgnoreTerrainDefense` の実戦 Witness は維持）。ホールドアウト（v3・現行）: セル1 A席 45.1%（95%CI 40.2–50.0%）・平均 6.83T・陥落 26.5 / 経済 47.0 / 科学 26.3%、セル2 A席 51.1%（48.9–53.3%）、セル3 51.1 / 49.6 / 52.1 / 48.4%（各 N=2000）、セル4 ismcts 78.3%（N=60）。（廃止 v1 の参考値: セル1 47.3%（42.4–52.1）・平均 6.88T・陥落 26.0 / 経済 45.3 / 科学 28.7%、セル2 49.3%、セル3 49.8 / 50.2 / 52.3 / 52.3%、セル4 65.0%。廃止 v2 はセル3 軍事 55.3% で FAIL。） |
| **M14-D09** | **WP-5 検証手順の固定事項** | ①探索・ホールドアウト（廃止 v1・廃止 v2・現行 v3）・パリティ・M10 保存実績の seed 範囲と探索乱数ソルトを分離し、スクリプト起動時に帯域重複・ソルト重複・派生探索シード衝突を検査（違反は終了コード 2）。v1（席交換なしセル1・2、M14-A2 監査前）と v2（n3=400 でセル3 軍事 FAIL）は廃止し再利用しない。②探索は `--patch`（ソース非改変）と探索範囲内の別スライス（`--seed-offset`、探索専用）で過適合を確認し、ホールドアウトは `--patch` を拒否してロック済みソースだけを1回実行。③v3 の事前固定局数は n1=400 / n2=2000 / n3=2000 / n4=60（基準の下限 100・500・100・40 は不変）。局数の引き上げは v2 の FAIL を見たあとの判断だが、閾値・ルール値は変えず、v3 帯は選定前に見ていない。④全セル席交換（x=B 局は `swapSearchStreams` で探索ストリームを入れ替え）、強制終了局は通常集計から外し `forcedCloseCount === 0` を合否条件化。`checksFor` は実局 seed の重複なし・席対（x=A / x=B）の seed 集合一致と、Draw の勝者・理由一致（正規化前検査: 勝者 Draw・理由 Draw のみ Draw、それ以外は分類外で FAIL）も検査する。⑤島1パリティは4部構成で判定する: (1) M10 保存実績セル1 mcts-fullinfo ミラー 120局（A勝率 45.0% 一致）、(2) M10 保存実績セル2 heuristic 600局（軍事文明 334/600=55.7% 一致）、(3) 25文明組合せ mcts-fullinfo 自己対局 25局、(4) noisy-heuristic 200局の直接比較 200/200 一致と旧コマンド列の両エンジン再生一致。計 945 局 0 不一致。⑥AI の島経路は `src/core/ai.ts` の `hasExtendedScoringEffects` で公開 Ruleset・公開設定・観測の構造だけから拡張効果の有無を判定し、M10 互換（`M10_RULE_CONFIG` 由来の互換タイル種表と全キー・基礎産出・効果が stackKey 以外で完全一致し、戦闘地形基礎値も同一）なら M10 の評価式をそのまま使う（島 ID・資源 ID の文字列分岐なし）。これにより島1 の noisy-heuristic 直接比較も一致する。 |
| **M14-D10** | **Desktop `>= 1260px` 選択時コンテキストドック右余白配置・`901–1259px` 下端ドック高さ予約** | `1280×800` 上の盤面比 `1.173:1` フィット描画（`887×756`）は左右に計 `393px` の空き余白を持つ一方、上下余白は `0px` である。下端中央ドックでは最下段ヘクス `#30..#35` を遮蔽し 3〜4 行テキストが縦クリップされるため、`>= 1260px`（`1260×800` / `1280×800`）では選択時のみ `applyFitSize` が右余白分（`cw - 372px`）を予約した上で盤面を `-50px` 左シフトして右余白（`right: 12px; top: 108px; width: 248px`）へ縦型ドックを展開（未選択時は完全非表示）し、**`36/36` 非遮蔽・非スクロール全行表示・指標A `>= 75%`（`81.51%〜81.71%`）・指標B `>= 60%`（`65.49%〜66.53%`）**を両立する。`<= 1259px`（`901–1259px` 中間幅および `<= 900px` Mobile）は下端ドックを維持し、特に `901–1259px` 中間幅フォールバック（`901×800`〜`1259×800`）では展開時に `applyFitSize` が下端ドック高（`ch - 192px`・`padding-bottom: 192px`）を予約して最下段 `#30..#35` を上側へ逃がし、`.dock-info` は `max-height: 76px` 内部スクロールで全項目アクセス可能とし、`#stage-top`/`#toast-log`/`#recruit-note` を `max-width: 136px`・`#toast-log` を `bottom: 192px` へ配置する（`901–1100px` の2段HUD時は `#bottom-action-bar` 上端も `top: calc(var(--top-bar-h) + var(--goal-strip-h))` へ下げて非重なりとする）。これにより `901×800` 下限を含め `36/36` ヘクス非遮蔽・ドック/トースト非重複・指標A `>= 75%` を確保する一方、高さ予約に伴う等比縮小により中間幅 State C の指標Bは `37.01%〜46.70%`（未選択 State B は `1259×800` で `66.58%`・`1100×800` で `70.65%`）となる。 |
| **M14-D11** | **霧下戦闘予測の打撃別不確定契約（`firstStrikeUncertain` / `counterUncertain`）** | `PublicRulesetView` と `PlayerObservation` のみから、先制打撃と反撃打撃を分けて不確定性を判定し、次の3段階で表示を定める。(1) 先制不確定（`firstStrikeUncertain === true`、`spore_veins` 等）: 先制・撃破・反撃のすべてを「？」表示とし、確定数値属性・撃破バッジ・確定内訳を抑止する。(2) 先制確定・反撃のみ不確定（`firstStrikeUncertain === false && counterUncertain === true`、互換ルール `iron_atk` `melee_all` 等）: 数学的に確定する先制値＋先制内訳のみを表示し、反撃を `反撃 ?`（反撃内訳非表示＋不確定注記）とする。(3) 双方確定（`hasHiddenUncertainty === false`）: 先制・反撃とも確定値および全内訳（`BreakdownEntry[]`）を表示する。これにより `web-m5a-fog.test.ts` の互換長距離保証と不確定非漏洩（B-04）を両立する。 |

---

## 25. M15 お題システム（2026-12-21 決定）

6×6プレイテストで見えた「土地が多いほど有利な拡張一強・ミラー地形で戦略に差が出にくい」課題への打ち手として、他の勝ち方を禁止せずに達成時 VP を上乗せする「お題」システムを導入する。実績保存・リーダーボード（#17）と報酬連動型のお題（#18）はスコープ外。

| ID | 決定 | 内容・理由 |
| --- | --- | --- |
| **M15-D01** | **仮の4枚のお題と仮加算 VP（パラメータ化）** | データ定義構造（`DEFAULT_OBJECTIVE_POOL`）上に仮の4枚を置く: 撃破（敵2体以上）、到達（自首都から6×6の対称遺跡マス A=18/B=17 へ補給接続）、奪取（決着時に敵首都または6×6の対称鉱石マス A=24/B=11 を領有）、少数精鋭（決着時に領有陸マス6以下・施設3以上・自首都保持）。仮加算 VP は `RuleConfig.objectiveVpBonus = 12`（「2マス拡張＝8VP」より大きい仮値）とし、後続 #9 のシミュレーション比較で差し替え可能にする。 |
| **M15-D02** | **T3 手番開始時の選択・独立抽選・非公開捨て札** | ターン3の各勢力の手番開始時（A は T2 B 終了後、B は T3 A 終了後）に `ObjectiveChoice` フェーズへ入り、行動枠0消費で2枚から1枚を選ぶ。4枚プールでのカードカウンティングによる情報漏洩を防ぐため、プレイヤーごとに独立して2枚を重複なし抽選する。選ばなかった1枚は本人のみに見せて捨て、進行中はもちろん決着後も相手プレイヤーには公開しない（`God` 視点のみ閲覧可）。 |
| **M15-D03** | **手番終了評価（`once` / `atGameEnd`）とタイブレーク VP 算入** | 達成判定はすべて手番終了処理で行う。途中達成型（撃破・到達: `timing: "once"`）は最初に満たした手番終了時に確定し、進行中は相手に秘匿する。決着時判定型（奪取・少数精鋭: `timing: "atGameEnd"`）は決着時の状態で判定する。科学・経済勝利の同時達成時タイブレーク VP 比較にもお題の加算 VP を含める。 |
| **M15-D04** | **形式検証は新規モデル `F10` で実施** | 凍結された `F0`〜`F8`（および既存 `F9`）には触れず、新規モデル `formal/f10_objectives.qnt`（および `formal/witnesses/f10_witnesses.qnt`）で T3 選択遷移・霧非干渉（決着後の捨て札非公開を含む）・`once`/`atGameEnd` 評価とタイブレーク VP 算入を TLC 全探索と MBT で検証する。既定プリセットは `M15_RULE_CONFIG`（`objectivesEnabled: true`）とし、`M3`〜`M10` プリセットは `objectivesEnabled: false` のまま凍結する。 |

---

## 26. M16 文明能力・ドロップ・戦支度（2026-12-25 / Issue #5）

試合をまたいで一つの白紙の文明を育て（装備3・手持ち5）、勝利時ドロップと図鑑・永続保存、および6×6序盤の遺跡回復枠を意味のある選択肢にする「戦支度」を導入する。素材化は用途未定のため今回は含めない。

| ID | 決定 | 内容・理由 |
| --- | --- | --- |
| **M16-D01** | **遺跡の回復枠を「戦支度（+1）」へ置き換え** | `RuleConfig.warPrepAttackBonus = 1`（`M16_RULE_CONFIG` を既定化、`M3`〜`M15` は `0` のまま凍結）。遺跡の回復付き報酬を取ったとき、負傷時は従来どおり回復、HP 満タン時はその部隊へ `warPrepBonus: 1` を付与（非累積・どちらか一方）。自分から仕掛ける最初の対文明攻撃（近接・長距離）の先制ダメージに `+1` して消費し、防御・反撃では発動も消費もしない。ターン経過で消えない。霧あり進行中の敵ユニット・非視界戦闘イベントでは秘匿する。 |
| **M16-D02** | **仮5能力（既存18効果のみ）・装備3・手持ち5** | `src/core/civ-abilities.ts` に既存18効果プリミティブのみで構成した仮5能力（`pioneer_march` / `forest_breaker` / `guild_charter` / `arcane_archive` / `field_logistics`）を定義。装備上限3・手持ち上限5・同一能力の重複装備不可。試合中の永続紋章とは混ぜない。 |
| **M16-D03** | **3群島（＋互換枠）× 4勝ち方のドロップ表と図鑑** | 1人プレイ（`human-vs-ai` の A 勝利、`ai-vs-human` の B 勝利）で勝ったときのみ決定論抽選（`rollAbilityDrop`）で1つドロップする。VP 判定（拡張勝ち）は汎用的・地味な能力へ寄せ、島の偏りは試合前の Step 1・Step 2 で表示する。手持ち満杯時は「新ドロップを捨てる」または「手持ちの1件を捨てて入れ替える」を選ぶ。捨てた能力も図鑑（発見済み・累計入手回数・拾った島・拾った勝ち方）に残る。 |
| **M16-D04** | **共通プロフィール保存（`schemaVersion: 1`）** | #17（実績とリーダーボード）との共通化を見据え、ブラウザ保存キー `10turn4x.profile.v1` のルート構造に `schemaVersion: 1`・`civilization`・未知拡張保持領域 `extensions` を持たせる。破損 JSON や未知版は白紙の文明へ安全に復旧する。 |
| **M16-D05** | **既存5文明との共存とシム対応** | 1人プレイの既定を「育てる文明（初期は白紙）」としつつ、既存の島5文明も切替・相手 AI・互換テスト用として残す。`src/sim/`（型・`playSimMatch`・`toSimReplayRecord`・`cli.ts` の `--abilities-a` / `--abilities-b`）と `ReplayRecord`（`abilitiesA` / `abilitiesB`）へ能力指定を接続し、能力つき文明のシム計測と決定論リプレイを可能にする。 |

---

## 27. M17 自律Digest決定（2026-12-27）

| ID | 決定 | 内容・理由 |
| --- | --- | --- |
| **M17-D01** | **AI の採点式は一本化せず、旧式（M10 互換評価式）経路を残す（Issue #27）** | 拡張効果のない島（`astral_sanctuary`・`classic_mediterranean`、無印・能力なし）で、旧式経路と汎用評価経路を比べた。情報前提は `observation_only_fog_on`、基点は `22a9a60`、シードは `20400000`〜（[レポート](../reports/issue-27-ai-scoring-report.md)）。heuristic ミラーの判断一致率は 96.7〜97.0% だが、最終結果の一致は 27.5% にとどまる。noisy ミラーの A席スコアは旧式 61.0%・汎用 59.5%（N=200）、直接対決の汎用スコアは 49.5%（席交換ペア平均の95%CI [43.5, 55.5]、100組。独立200局の参考値は [42.6, 56.4]）だった。採択基準（汎用ミラーの A席スコアが 45〜55%・決着の多様性・直接対決 47% 以上）のうち、A席スコアが満たせなかったため旧式を残す。A席の偏りは両経路に共通するが、原因は断定しない（noisy-heuristic ミラーでは両経路とも A席優勢（legacy 61.0% / generic 59.5%）だったが、heuristic ミラーでは A席 37.5% / 40.0% で逆向きであり、偏りの原因は #7 で切り分ける）。強さの差は検出されなかった。#5 の戦支度 +1 のような片側だけの漏れは、`tests/unit/core-ai-scoring-parity.test.ts` で検出する。このテストは、エンジンの実際の先制ダメージを正解にして、丘・森・防衛施設・戦支度・`CombatAtkMod`・`IgnoreTerrainDefense` について両経路の撃破判定を照合する。比較用のフラグは `src/` に入れていない（計測スクリプトがコンテキストを差し替えて2案を作る）。 |
| **M17-D02** | **席の偏りの出どころと、#8・#9・#12・#19 の標準対戦条件（Issue #7）** | 情報前提は `observation_only_fog_on`、無印ミラー、`balanced`、実行コミットは `d390805`（12/18 の再現は `5a8acca`）、シードは `20410000`〜`20412199`（[レポート](../reports/issue-7-seat-bias-report.md)、`scripts/balance-research/seat-bias-study.ts`）。**結論: 偏りは小さいNのせいではない。12/18 の大きな偏り（20.0%／72.5%）と同様の傾向は、別シードで当時のコード（`5a8acca`）でも再現し（astral 15.5%／spore 71.0%、首都陥落 0）、主因は小さいNではなく、決定論の `heuristic` がタイル番号順で同点を崩すことによる初期位置依存と整合する（12/18 の元シードは未記録のため、当日の値そのものの原因とは断定しない）。`noisy-heuristic` に残る A席優勢（astral・spore で約57〜62%）は先手によるもので、spore では M16 の戦支度 +1 が先手の有利を大きくしている。** 根拠: N=40→200 で偏りは変わらない。塩なしの `heuristic` は、首都・初期部隊・初期領有を入れ替えた盤面（点対称なので 180° 回したのと同じ局面）で向きが反転する（spore 97.0%→47.5%、ferro 26.0%→69.5%）が、同点崩しに塩を入れると通常盤面と一致する。`noisy-heuristic` は入替盤面でも A席優勢のままで、席交換対（M14 型、N=400）でも astral 56.5%［51.6, 61.4］、spore 57.5%［52.6, 62.4］、ferro 48.8%。spore は戦支度0 で 46.8%（同じシードで 60.3%）になる。M14 の spore 51.1% は M16 より前の値である。**標準の対戦条件:** 方針は `noisy-heuristic` 同士（`balanced`）で、`heuristic` ミラーは勝率の計測に使わない（診断に使うときは `heuristicTieBreakSalt: true`）。霧は `observation_only_fog_on`。席交換はあり（M14 型: 同じシードで2局、`deriveSearchSeed` と `swapSearchStreams`）。`swapSearchStreams` は探索乱数ストリームを入れ替えるだけで A は先手のままなので、ミラー対戦では先手優位は打ち消されず、ミラーの A席スコアは先手優位を含むベースラインとしてそのまま報告する。非ミラー対戦（片側だけの条件）では評価対象を x=A と x=B の両方に置き、x のスコアで判定すると先手優位が打ち消される。局数は 200 シード × 2 = N=400 を標準とし、判定値が帯の端から 3pt 以内なら N=2000 で確かめる。偏りなしの基準は 45〜55%（95%CI が 35〜65% に収まる）、メタ・生成盤面（#12・#19）は 40〜60%。無印ミラーの基準線（astral 56.5%、spore 57.5%、ferro 48.8%）を毎回添える。astral と spore は基準線の時点で 45〜55% の外にある。spore の先手有利を島のバランスとして直すかは別 Issue で扱う。 |
| **M17-D03** | **お題の加算 VP は4お題とも 12 のまま（Issue #9）** | 情報前提は `observation_only_fog_on`、`noisy-heuristic`（`balanced`）、無印、M14 型の席交換対（M17-D02 の標準）。実行コミットは `8c4a6a2`、シードは `20430000`〜`20430099`（100 seed × 2席 = 各セル N=200）（[レポート](../reports/issue-9-objective-vp-report.md)、`scripts/balance-research/objective-vp-study.ts`）。基準島 `astral_sanctuary` で、T3 に評価対象へ出る候補を対象のお題1枚に差し替え、同じシードでお題を狙う AI（`pursueObjective: true`）と拡張だけの AI を比べた。相手はどちらも拡張だけ。差し替えはスクリプトの対局ループの中だけで行い、差し替えないときは `playSimMatch` と棋譜が一致する。加算 VP 8・12・16・20 も同じシードで比べた。採択基準は、狙う側の勝率 65% 以下、勝率の差 +12pt 以下、かつ「+2pt 以上か、達成局の平均VP差がプラス」。**現行 12 の結果: 撃破 +1.0pt（達成 86.0%。合格境界 +2pt から 3pt 以内のため M17-D02 に従い N=2000［シード `20431000`〜`20431999`］で追加確認し、+0.9pt［−1.1, 2.8］・達成率 86.6%・達成局の平均VP差 +3.2・P勝率 52.2% で基準内、判定は変わらず）、到達 +3.5pt（77.5%）、奪取 +6.5pt（28.5%）は基準内なので、このまま。少数精鋭は −8.5pt（59.0%）で、8〜20 のどの値でも −6.5〜−9.0pt と基準外。加算 VP では調整できないので、値は変えない。** 理由: 決着の大半は科学勝利・経済勝利・首都陥落で、VP 判定まで進む局は1割に満たない。そのため加算 VP を変えても、拡張だけの腕の勝率は 48〜51% から動かない。勝率の差は、AI の動きの変化から出ている。撃破は拡張だけでも 83.5% が達成する。少数精鋭は科学に寄せて籠もる展開になり、島で向きが変わる（ferro は +13.0pt・狙う側の勝率 66.5%、spore は −9.0pt）。この2つは、加算 VP 以外の手当て（撃破の必要数、少数精鋭の条件か狙う評価）を別 Issue で扱う。`objectives.ts`・`DEFAULT_RULE_CONFIG.objectiveVpBonus`・`current-rules.md` は変えていないため、`M15_RULE_CONFIG` と F10 の既定値（12）との整合は保たれる。 |
| **M17-D04** | **報酬に応じたお題は「連動枠1枚保証＋自由枠1枚」（Issue #18）** | `RuleConfig.objectivesByRuinsReward`（`M17_RULE_CONFIG` で `true` にして既定化。`M3`〜`M16` は `false` のまま凍結し、F10・F11 の MBT はこれまでどおり）。遺跡で選んだ報酬と戦支度の付与を `EngineState.chosenRuinsRewards`（本人だけの秘匿履歴。観測射影には進行中も決着後も載せない。未定義は空配列扱い）に記録し、T3 の抽選でデータ定義 `RUINS_REWARD_TO_OBJECTIVES`（戦闘系・戦支度 → 撃破・奪取、経済系 → 少数精鋭・到達、科学・均衡系 → 到達・少数精鋭）から連動お題を求める。連動お題がなければ M15 と同じ抽選・同じ乱数消費。依頼文の `spore_thorns`・`spore_nectar`・`spore_roots` は実在しない報酬 ID だったため、実在の `spore_fang`（戦闘）・`spore_root`（経済）に読み替え、`spore_nectar`（資源の ID）は外した。`ferro_*` は対応表に入れていない。**比較:** 情報前提 `observation_only_fog_on`、`noisy-heuristic`（`balanced`）無印ミラー、M17-D02 の席交換対、シード `20440000`〜`20440099`（各島・各腕 N=200）、`astral_sanctuary`・`spore_veins`（[レポート](../reports/issue-18-ruins-objective-report.md)、`scripts/balance-research/issue18-ruins-objective-ab.ts`）。案A（1枚目を連動お題から、2枚目を残りから）と案B（連動お題の重み3倍で2枚）を従来と比べた。A席スコアは従来 60.5%・60.0%、A 61.0%・60.5%、B 62.0%・60.5%（#7 基準線との差はいずれも +5.5pt 以内）、各お題の提示割合は全腕 21〜29%、達成率は従来 45.7%・48.7%、A 49.5%・50.8%、B 51.0%・48.1%。実行前に固定した基準（席の偏り・提示割合 10% 以上を満たし、達成率の差が 2pt 未満なら分散の小さい方）で、達成率差 0.6pt・分散 A 5.7 < B 6.25 により **案A を採択**し、案B のコードは削除した。A と B の差は誤差の範囲で、強さの差は検出していない。探索 AI の仮想状態は報酬履歴を持たず、連動なしとして扱う。 |
| **M17-D05** | **他人の文明（共有コード）と、ブラウザで使う霧を守る ISMCTS（Issue #6、`M14-Q04` を解決）** | **共有コード:** `src/core/build-code.ts` の `10X1-<島 A/F/S/C>-<勝ち方 K/S/E/V/N>-<能力 P F G A L を正規順で0〜3個、0個なら 0>-<チェック>`（例 `10X1-A-K-PG-I`）。勝ち方はコードに入れるだけで、試合では使わない。前後の空白を除き、小文字は大文字に直して読む。旧版 `10X0` と未知の版は理由付きで弾く。チェック文字は、文字の順位に位置の重みを掛けた和を 31 で割った余りの base36。FNV-1a を 36 で割る案は、有効なビルドどうしの1文字の書き換えを 520 中 98 件見逃したので採らなかった。現行案は総当たりで見逃し 0 件。**`M14-Q04` の解決:** 霧を守る ISMCTS（`ismcts`・`determinize`・`objectives`）を `src/core/ismcts/` に移した（import のパスを変えただけ。`src/sim/` 側は再エクスポート）。ブラウザから呼べるのは公開ファサード `src/core/ismcts-ai.ts` だけ。探索には sanitize 済みの観測コンテキストと自軍の履歴だけを渡す。全情報 MCTS（`src/sim/mcts.ts`）はブラウザに入れない。これは `web-boundary.test.ts` で守る（`\bmcts\b` と全情報 MCTS の名前は禁止、ISMCTS は許可したファイルとファサードだけ、`main.ts` から import をたどった先に `src/sim/` が入らない）。web の既定の相手 AI は従来どおり heuristic。他人の文明を読み込んだ対戦だけ、既定を ISMCTS にする。比較用のトグルは、セットアップ画面と本編の両方に置いた。**反復数:** `DEFAULT_BROWSER_ISMCTS_ITERATIONS = 40`。計測は `scripts/balance-research/issue6-ismcts-browser-bench.ts`。情報前提は ISMCTS が `imperfect_info_fog_on`、相手が heuristic（`balanced`・塩あり）で `observation_only_fog_on`。シードは `20450000`〜`20450019`、席は両方（各 N=40）。基点は `d449b0c` に未コミット差分を載せたもの（[レポート](../reports/issue-6-build-share-report.md)）。実行前に固定した基準（両島で平均 ≤250ms・p95 ≤600ms・スコア ≥45% を満たす最大の反復数）を満たしたのは 40 だけだった。40 反復の値は、逐次計測で1手平均 114〜118ms・p95 153〜159ms、スコアは星冠 67.5%［52.8, 82.2］・胞子 47.5%［31.8, 63.2］。胞子の脈は 16〜40 反復で 35〜47.5% と互角どまりで、反復数による差は検出できなかった（負けの多くは首都陥落）。強くするなら評価の見直しで、別 Issue とする。スマホ実機の時間と Web Worker 化は未確認。 |
| **M17-D06** | **島の型＋シードの生成盤面を、固定6×6と並ぶ選択肢として入れる。既定は固定6×6のまま（Issue #12）** | **生成器:** `src/core/board-generator.ts`。`(islandId, archetypeId, seed)` から `ScenarioDefinition` を作る純粋モジュールで、乱数は Mulberry32（`rng.ts`）だけを使う。同じ入力なら同じ盤面・同じ `scenarioRevision` になる。型は `chokepoint_archipelago`（隘路群島・第1既定：中央を海と山でふさぎ、隘路1〜2本と左右どちらかの迂回路）、`sea_straits`（多海海峡：海峡と端寄りの陸橋1本、入り江）、`mountain_divide`（山脈分断：斜めの山脈と峠1〜2か所）の3つ。盤面は odd-r の長方形ヘクス（6〜8行 × 5〜7列、非正方形・非対称を許す）。構造制約は、陸 18〜28、首都間の最短到達距離（陸または海）4〜6 かつ陸路で連結、首都は平地、初期領土3・初期部隊2（各陣営）、遺跡4以上、資源4以上（島の `resourceSlots` の種類を両陣営へ同数）、`validateCoreIslandManifest` の通過。`ferro_cogs` は元の島と同じ本数の初期道路（鉄橋）を前線へ敷く。満たすまで通常は最大64回、決定論的に再試行する。尽きたら救済として試行番号64〜511（上限512回）まで続け、それも尽きたら `RangeError`。検品では65回目以降（試行番号64以降）の成功を構造不合格に数える。`ferro_cogs` の初期道路は、橋・隘路・峠のマスを資源・遺跡・森・丘に使わず平地のまま残し、そのマス（初期領土に含まれる非首都マスを含む）へ優先して敷く。`boardId` のラベルは `grid7x7_hex` にして、お題の指定マスは盤面から決定論的に解くフォールバックへ回す。**リプレイ:** `ReplayRecord.generatedBoard?: { archetypeId, seed }`。`replayRecord` はこれを見て盤面を作り直し、`scenarioId`・`scenarioRevision` を照合する（改変は拒否）。`generatedBoard` のない記録は従来どおり。**UI:** Step 2 に盤面欄（固定6×6／生成盤面、島の型、シードの表示・手入力・再抽選）。再抽選は現在のシードから Mulberry32 の1手で次を作る。**検品:** 情報前提は `observation_only_fog_on`、`noisy-heuristic`（`balanced`）、`astral_none` ミラー、M17-D02 の席交換対。盤面シードは `20460000`〜`20460099`、対局シードは `20461000`〜`20461019`（各盤面 40局）。基点は `3f5ad74` に未コミット差分を載せたもの（[レポート](../reports/issue-12-board-gen-report.md)、`scripts/balance-research/issue12-board-screening.ts`）。主型は構造 100/100（最大3試行）だったが、A席 40.0〜60.0% の合格は **32/100**（A席優勢62・B席優勢6）、平均 64.4%（同じ対局シードの固定6×6は 52.5%）。参考の多海海峡は 46/100、山脈分断は 34/100。3型とも首都間距離6の合格率が最も高い（隘路群島 44.0%、距離4・5は 27〜29%）。40局の標準誤差は約 7.9pt（独立二項の概算。実際は20シードの席交換対で、対ごとには盤面により7〜8pt前後）あるので、個々の盤面の合否は誤差を含む。合格シードを推奨盤面にするなら N=400 で確かめ直す。生成盤面は先手 A に寄りやすいため、既定は固定6×6のままとする。偏りの手当て（距離の下限を上げる、生成時の検品、後手の補償）は別 Issue で扱う。原因は切り分けていない。 |
