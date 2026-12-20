# 「10ターン4X」ゲームデザイン仕様草案 v0.3（逐次ターン・ヘクス版）

- 種別：**設計草案（v0.3-draft）**
- 作成日：2026-11-27
- 基盤資料：
  - v0.2 正本スナップショット（歴史的基準・読取専用）：[`docs/spec/game-design-v0.2.md`](game-design-v0.2.md)
  - 設計判断ログ：[`docs/decisions/decision-log.md`](../decisions/decision-log.md)（§6 `V3-01`〜`V3-10`）
  - 未決事項一覧：[`docs/decisions/open-questions.md`](../decisions/open-questions.md)（§3・§5）

> [!IMPORTANT]
> **現行のルールは [`current-rules.md`](current-rules.md) を参照。** 本書は経緯を残すための記録で、§2 などに古い数値と規則を含む。
>
> 本書は M2 プレイ確認ゲートでの方針転換（同時プロット制 → Civ タイプ交互逐次ターン制・ヘクス一本化）を反映した **v0.3 草案** である。v0.2 正本は改変せず残している。

> [!NOTE]
> **M9〜M13 および次期 M14+ 仕様の参照先**
> - M9〜M13 Stage 0 の採択済み差分（4文明・資源分化・経済90調整・M11/M12体験・M13限定情報MCTS）は [`decision-log.md`](../decisions/decision-log.md) §§19–23 および [`v3-traceability.md`](v3-traceability.md) §§7–10 を参照。
> - 次期（M14+・未実装）の拡張基盤・群島フレーバー・UX刷新・アセット仕様は [`archipelago-flavor-and-islands.md`](archipelago-flavor-and-islands.md)・[`extension-architecture-and-effects.md`](extension-architecture-and-effects.md)・[`ux-redesign-and-wireframes.md`](ux-redesign-and-wireframes.md)・[`asset-production-spec.md`](asset-production-spec.md) を参照。

---

## 1. コア方針（v0.2 → v0.3 変更概要）

1. **マップ形状（V3-01）**：**ヘクス（odd-r 六角近傍）** に一本化する。
2. **ターン制（V3-02, V3-03）**：同時プロット制を廃止し、**交互ターン制・ユニット逐次処理**（ターンごとに先手 A の手番 → 後手 B の手番を順に実行し、両手番完了でターン終了）とする。後手補正は一旦設けない。
3. **行動枠（V3-04）**：手番内にコマンドを開始した部隊数を数える **行動枠上限** を残す。ルール確認版では初期 2 部隊に合わせて 2 枠とし、M3（徴兵・内政追加時）に正本どおり初期 3 枠＋文明段階/資金ボーナスへ戻す。
4. **移動と到着領有（V3-05）**：各部隊の最大移動力は **2 歩** とし、プレイヤーは **1 歩ずつ** 移動または攻撃を指示する。ただし **領有および敵首都陥落の判定は「その手番終了時に滞在しているマス」のみ** に行い、1 歩目だけ通過した中立マス・空の敵首都は領有・陥落させない（通過非領有の維持）。
5. **操作性とUI（V3-06）**：クリック／タップ操作に加え、**矢印キー・WASD によるカーソル／方向操作**、**`Enter`/`Space` 実行**、**`Esc` による選択解除と盤面の DOM フォーカス解放（カーソル位置は保持。解放後も矢印／WASD／QEZC／`Enter`／`Space` は `document` で継続して効き、カーソル移動で盤面へフォーカスが戻る）** を標準搭載し、「1 歩だけ動いて止める」「別部隊へ切り替える」操作を迷わず行えるようにする。

---

## 2. 状態機械（交互ターン・逐次行動）

1 ターン `turn`（1〜`MAX_TURNS = 10`）は以下のフェーズで進行する：

1. **`TurnStart(player)`**
   - ターン・手番開始時の状態スナップショット（`stationedAtTurnStart`：地形バフ判定用の前ターン終了時滞在記録）を確定する。
   - 当該プレイヤーの全生存部隊について、残り移動力 `mp = MOVE_LIMIT (2)`、`actedThisTurn = false`、`builtThisTurn = false`、残り行動枠 `remainingSlots = actionSlots`、移動履歴リセット（`visitedThisTurn = { pos }`）を行う。
2. **`PlayerTurn(player)`**（プレイヤーが「手番終了」を押すまで、または決着するまで逐次コマンドを受け付ける）
   - **`StepMove(unitId, toTile)`**（1 歩移動・進入）：
     - 条件：手番勢力の生存部隊、残り `mp >= 1`、`toTile` は `unit.pos` に隣接する通行可能マス（海・山は通常不可）、味方部隊が非占有、敵部隊が非占有、`#6` 往復（`visitedThisTurn` への逆戻り）でないこと。また、未行動部隊（`!actedThisTurn`）であれば `remainingSlots >= 1` が残っていること。
     - 解決：未行動なら `remainingSlots -= 1` かつ `actedThisTurn = true`。`unit.pos = toTile`、`mp -= 1`、`tiles[toTile].traffic += 1`、`tiles[toTile].hasRoad = (traffic >= ROAD_THRESHOLD)`、`visitedThisTurn` に追加。
     - 注意：**この時点では `tiles[toTile].owner` は変更しない**（手番終了時領有）。
   - **`MeleeAttack(unitId, targetTile)`**（隣接マスへの近接攻撃）：
     - 条件：手番勢力の生存部隊、残り `mp >= 1`、`targetTile` は `unit.pos` に隣接し、敵部隊 `defender` が占有していること。未行動なら `remainingSlots >= 1` が必要。
     - 解決（`#2`）：未行動なら `remainingSlots -= 1`、`actedThisTurn = true`。攻撃側が先制ダメージ `ATK`（地形バフは **ターン開始時滞在者 `V3-08`** に適用）を与え、防衛側が生き残った場合のみ防衛側が反撃ダメージ `ATK` を与える。攻撃側はこの移動で `mp = 0`（攻撃後は同ターン追加移動不可）とするか 1MP 消費かを確定する（草案既定：攻撃は行動終了とし `mp = 0`）。
     - 進入：防衛側が消滅（`hp <= 0`）したときのみ攻撃側が `targetTile` へ移動し、`tiles[targetTile].traffic += 1`・道路判定を行う（手番終了時に同マスへ残れば領有）。撃破できなかった場合、攻撃側は **現在のマス（1 歩移動後なら 1 歩目のマス）** に留まる（`V3-Q2`）。
   - **`BuildFacility` / `Recruit` / `AdditionalResearch`**（M3 対象）：
     - `D-08`（`V3-09`）：施設建設は **歩く前（`mp == MOVE_LIMIT` かつ未移動）のみ** 実行可（建設後 `mp = 0`、行動枠消費）。
     - `D-09`（`V3-10`）：徴兵時に首都および隣接接続自国領が全埋まりの場合は **不発** とし、**資金・科学に小ボーナス** を加算する。
3. **`EndPlayerTurn(player)`**
   - 当該プレイヤーの生存部隊が現在滞在している全陸マスについて `tiles[pos].owner = player` を確定する（首都マスを含み、ここで敵首都を領有していれば即座に軍事勝利候補となる）。
   - 全生存部隊のうち、まだ自軍首都に隣接する等の回復判定（M3 補給接続後）または即時勝利判定を行う。
   - **複数勝利同時成立（`D-06` / `V3-07`）**：A と B、または複数条件で同時に勝利条件を満たした場合は **引き分け（`Draw`）** とする。
   - A の手番終了で未決着なら B の手番 `TurnStart("B")` へ進む。B の手番終了で未決着かつ `turn == MAX_TURNS`（10 ターン）に達していれば、`D-12`（ルール確認版では時間切れ `TimeUp`・領土数表示、M3 では正式 VP 決着）により終了し、以後操作ロックする。

---

## 3. ルール確認版（v0.3-M2）に含める範囲と M3 以降へ送る範囲

- **v0.3-M2（新ルール確認版）に含める範囲**：
  - ヘクス固定盤面（`grid2x4_hex`、`grid3x3_hex`、および対戦検証用の大きめヘクス例があれば追加検討）
  - 交互逐次ターン（A手番 → B手番、最大 10 ターン）
  - 行動枠（2 枠上限）、1 歩ずつ最大 2 歩移動、`visitedThisTurn` 往復禁止、手番終了時滞在マス領有・通過非領有
  - 通行回数加算と道路化（閾値 2、視覚フラグのみ）、近接先制・反撃・撃破進入、首都陥落・時間切れ `TimeUp`・引き分け
  - Web UI：マウス操作＋**矢印キー / WASD＋`Enter`/`Space`＋`Esc` 選択解除・フォーカス解放**、現在手番・残り枠・選択部隊の残り移動力の明確表示
- **M3 以降（v0.3-M2 に混ぜない範囲）**：
  - 先着収入・安定生産・補給接続の経済効果・道路の移動コスト軽減効果
  - 施設建設 UI/経済効果・徴兵・追加研究・技術伝播・VP 計算・ハイブリッド霧・クリティカル・長距離攻撃・AI・BGM/SE
  - ※ただし `D-06`〜`D-09` の確定仕様と衝突しない型構造（例：`stationedAtTurnStart`、`hasMovedThisTurn`）はコア層に素直に持たせる。

---

## 4. M8 本番仕様追補（2026-12-06 / M7c バランス研究反映）

M4a〜M5c の拡張要素に加え、M7c（Q1〜Q6）のバランス検証に基づき確定した M8（`M8_RULE_CONFIG` = `DEFAULT_RULE_CONFIG`）の本番仕様を以下に示す。履歴基準（`M3_RULE_CONFIG`〜`M5C_RULE_CONFIG`）もコード上のプリセットとして保持される。

1. **盤面構成（`grid6x6_hex` 昇格）**
   - [`BOARD_IDS`](../../src/core/types.ts) を 5 盤面（`grid2x4_hex`, `grid3x3_hex`, `grid4x5_hex`, `grid6x6_hex`, `grid7x7_hex`）とする。
   - 中核対戦盤面 **`grid6x6_hex`（36 マス：陸 26・海 6・山 4、資源 4・遺跡 4、点対称、初期首都 A:2 / B:33、初期部隊 A0:2, A1:1 / B0:33, B1:34）** を本番へ昇格する。
2. **部隊移動・戦闘・技術・経済の確定数値**
   - **移動・近接攻撃**：`moveLimit = 3`、`attackPower = 3`（初期 HP 4 の部隊に対する平地単発 3、丘+1 で 4＝一撃、森または防衛施設-1 で 2）。
   - **技術と追加研究**：`medievalTechCost = 36`（前提 2 系統維持）。`additionalResearchCost = 6`、成功科学 `+2`、ファンブル（15%）科学 `+1`。
   - **資源マス**：単一資金資源を維持し、科学産出を撤廃（`resourceFirstArrivalScience = 0`, `resourceScienceConnected = 0`, `resourceScienceEnclave = 0`）。資金ボーナス（先着 `+1`・接続 `+2`・飛地 `+1`）は維持。
   - **経済勝利閾値**：`economicVictoryTiles = 8`、`economicVictoryTreasury = 80`。
3. **勝利判定タイミングと保護規定**
   - **首都陥落（即時決着維持）**：手番終了時の滞在マス領有で敵首都を奪った場合、A/B どちらの手番末でも即時 `CapitalFall` で決着する（`roundEndCapitalFall = false`）。
   - **ラウンド末勝利判定（`roundEndVictory = true`）**：`Medieval` 解禁（科学勝利）および経済勝利条件の勝敗確定は **B の手番終了時** にまとめて判定する（A が自手番で `Medieval` を解禁しても B 手番末までゲームは継続する）。
   - **経済ロックイン（`roundEndEconomicLockIn = true`）**：A が自分の手番終了時点で経済勝利条件（自力開拓接続 8 以上かつ資金 80 以上）を満たした場合、その事実（`roundEndLockedEconA`）を同ラウンドの B 手番終了まで維持し、B 手番中の妨害による後手偏りを防ぐ。
   - **占領敵地除外（`economicExcludeCapturedTiles = true`）**：相手勢力が先に初領有（`tileFirstOwner`）したマスを占領しても、経済勝利の接続マス数には数えない（通常の領土収入および 10T 終了時 VP には通常どおり加算する）。
   - **同時達成と科学 VP 還元（`roundEndRefundScienceVp = true`）**：同一ラウンドの B 手番終了時に両勢力が科学勝利または経済勝利を同時に満たした場合、一律 Draw とはせず（`roundEndSimultaneousDraw = false`）、消費した中世取得コスト（36）分の科学 VP を比較用 VP に戻した上で VP 勝敗を判定する（完全同点のみ `Draw`）。
4. **遺跡の選択式報酬（部族 5 種三択）**
   - `ruinsChoiceEnabled = true`、`ruinsCandidateCount = 3`、`ruinsTribePoolEnabled = true`。
   - 未踏破遺跡の初回領有時、部族 5 種プール（`tribe_merchant` 資金8 / `tribe_scholars` 科学8 / `tribe_vanguard` 資金4・回復4 / `tribe_balanced` 資金4・科学4 / `tribe_expedition` 資金6・回復2）から決定論 PRNG で重複なし 3 候補を抽選提示する。
