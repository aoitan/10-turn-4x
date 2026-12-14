# M14-A1 第2回修正指示書（GPT-6.2 Sol 第1回再監査 残存 Major 3件）

- **対象コミット**: `cf938d0`（`docs/handoffs/audits/M14-A1-reaudit1-report.md`、`Verdict: CHANGES_REQUIRED`, Blocker 0 / Major 3 / Minor 0）
- **担当モデル**: Claude Opus (`claude -p --model opus --permission-mode bypassPermissions`)
- **方針**: `M14-A1-M1` / `M14-A1-M3` / `M14-A1-M4` の3件を完全に解消し、既存の F6/F7/F9 保証を一切弱体化せず（むしろ強化し）、`typecheck`・`build`・`vitest`・`F9` 検証を全通過させる。

## 1. M14-A1-M1: 霧下の公開イベント連番 `seq` の非漏洩化

- **指摘要約** (`observation.ts:541,561`, `controller.ts:629,654`):
  - 相手部隊の自動回復を部隊単位に集約・ID順並べ替えしても、元の生 `event.seq` が残るため、未探索マスの森（接続回復＋地形再生＝2段階）と平地（接続回復のみ＝1段階）で、後続の回復・手番終了・手番交代の `seq` が `[2,3,4]` 対 `[1,2,3]` と異なり、段階数の差が漏洩する。`visibleRecentEvents(app)` でも再現する。
- **修正要件**:
  1. `src/core/observation.ts`:
     - `isFogMasked = viewer !== "God" && afterState.status !== "Finished" && (beforeState.config.fogEnabled || afterState.config.fogEnabled)` のとき、`projectEventBatchForViewer` および `projectEventsForPlayer` は、不可視イベント除去・戦闘補正マスク・相手回復集約と部隊ID順並べ替えの後で、**可視イベントだけから導いた 0 始まりの連番 `seq`（`0, 1, 2, ...`）** を各可視イベントへ割り当てる（新しい凍結イベントまたはコピーを返し、生の `event.seq` を一切残さない）。
     - `viewer === "God"`、`afterState.status === "Finished"`、`!fogEnabled` のときは全イベントの元の `seq` をそのまま維持する。
     - `projectEventForViewer` 単体関数は単一イベント射影として互換を維持し、F6 の単体イベントテスト（`core-m5a-fog.test.ts`）を壊さない。
  2. `src/web/controller.ts`:
     - `observeEvents` / `visibleRecentEvents` が霧あり進行中の視聴者へ返すイベント列に、可視イベントのみから付番した 0 始まりの連番 `seq`（`0, 1, 2, ...`）が使われるようにする。特に `advanceAiTurn` で複数ステップ分の `lastObservedEvents` を結合した後の `visibleRecentEvents(app)` も、最終的な可視イベント列の先頭から `0, 1, 2, ...` に採番し直し、生イベント件数・生 `seq` の段差を一切見せない。
     - `start.lastObservedEvents` の空配列互換（`tests/unit/web-m12-effects-audio.test.ts`）を維持する。
  3. `tests/mbt/f6-replay-runner.ts`・`tests/mbt/helpers/f6-engine-mutations.ts`・`tests/unit/core-m5a-fog.test.ts`:
     - F6 の保証を弱めず**強化**する：`f6EventLeaks` では、霧あり進行中のとき `kept.map(e => e.seq)` が `[0, 1, ..., kept.length - 1]` と完全一致することを必須検査とし、元イベントのうち本来残すべき列と順序・種別・内容（`seq` と許容された戦闘補正マスク/集約回復を除く）が一対一対応することを検査する（`shown !== original` によるオブジェクト同一参照チェックではなく内容と連番契約を厳密に検査）。
     - `f6-engine-mutations.ts` の `eventMutant` も連番付けと整合させ、`tests/mbt/f6-model.test.ts` の全 F6 変異（霧漏れ・イベント漏れ）が 100% 検出されることを保つ。
     - `core-m5a-fog.test.ts` 内の既存期待値のうち、霧あり進行中の `projectEventsForPlayer` が連番 `seq: 0, 1, ...` を返すようになる箇所（`meleeHiddenModifiersMaskedTest` 等）を仕様通り更新する（全公開・霧なしのテストは元のまま）。
  4. `tests/unit/core-m14-fog-preview.test.ts`:
     - Sol 再現ペア（`spore_veins` 未探索タイル 23 が森で接続回復＋地形再生の2段階 vs 平地で接続回復のみの1段階、かつ B の操作前後 `PlayerObservation` がそれぞれ完全一致・合計回復量 `+3 HP` 同一）について、`projectEventsForPlayer(events, "B", before, after)` **配列全体**（`seq: [0, 1, 2]` 含む）、`controller.ts` の `visibleRecentEvents(app)` **配列全体**、および `visibleLog(app)` **配列全体**が完全に一致（deepEqual / JSON 一致）することを検証するテストを追加する。

## 2. M14-A1-M3: カスタム盤面グラフの連結性・海路・初期領有の分離検証

- **指摘要約** (`island-validator.ts:281,329`, `map-graph.ts:121`):
  - 首都と初期部隊だけが主成分にあれば `initialOwners` に孤立タイル（例: 16マス盤のタイル 15）がある分断グラフが通過する。
  - 一方、`seaPassable: true` で両首都を海路で結び各首都側に経済勝利に必要な陸マス数を確保した有効な盤面が、陸のみの連結成分検査で `RangeError` になる。
- **修正要件** (`src/core/island-validator.ts`):
  - `validateScenario` の連結性検査を次の3項目へ分離する：
    1. **グラフ全体の連結性**: 盤面の全タイル `0 .. count - 1` について `neighbors(t)` で BFS し、到達タイル数 `=== count` であることを検査（孤立タイル・非連結島を含むグラフを必ず `RangeError` で拒否）。
    2. **移動規則に沿う首都間・初期配置の到達性**:
       - `isPassableLand(t) = isLand(t) && isTileSpecPassable(scenarioEffectTile(scenario, t), specCtx)`
       - `canMove(t) = isPassableLand(t) || (graph.terrain[t] === "Sea" && config.seaPassable)`
       - 両首都・全 `initialUnits`・全 `initialOwners` が `isPassableLand(t)` を満たすことを検査する。
       - `capitals.A` から `canMove` だけで BFS した到達集合に `capitals.B`、全 `initialUnits`、全 `initialOwners` がすべて含まれることを検査する（これにより `seaPassable: false` の `spore_veins` で森遮断すれば引き続き `RangeError`、`seaPassable: true` で海路が両首都を繋ぐ盤面は通過、孤立した初期領有地 15 は両方・全体連結性の両面で `RangeError`）。
    3. **首都ごとの経済勝利に必要な陸の接続数**:
       - 各勢力 `p` (`A`, `B`) について、`capitals[p]` から `canMove` で BFS し、到達可能な `isPassableLand(t)` の枚数が `config.economicVictoryTiles` 以上であることを個別に検査する（山で隔離された到達不能な陸を合算して通過させない）。
- **追加テスト** (`tests/unit/core-m14-validation.test.ts`):
  1. 16マス盤で B の初期領有地 15 をグラフから孤立させたカスタム定義が `RangeError` になる。
  2. 両首都を海路で結び各首都側に経済勝利必要陸マス数を確保した `seaPassable: true` カスタム定義が検証・初期化を通過する。
  3. `seaPassable: true` でも山等で分断され首都から到達可能な通行可能陸マス数が `economicVictoryTiles` 未満なら `RangeError` になる。

## 3. M14-A1-M4: ISMCTS 仮想世界生成における `passable: false` 整合

- **指摘要約** (`determinize.ts:120,424,560`):
  - 仮想世界の敵部隊配置でタイル定義の通行可否（`TileSpecDefinition.passable === false`）を判定していないため、`Explored` で部隊視認範囲外のタイル 15 を通行不能な資源 `chitin` にしたとき seed `1` で `B2` をそこに配置した世界が `consistent: true` になってしまう。
  - また `resourceSlotIdsOf` や未探索抽選から通行不能スロット・特徴を一律除外しており、公開ルール上存在し得る通行不能な資源マスを含む仮想世界を探索できない。
- **修正要件** (`src/sim/determinize.ts`):
  1. `resourceSlotIdsOf(ruleset)` から `.filter((k) => ruleset.tileSpecs[k].passable !== false)` を除去し、公開 Ruleset が定義するすべての資源スロット種を抽選対象に含める。
  2. 未探索マスの地形・特徴・資源スロット抽選（`determinize.ts:395-430`）では、**目撃済みの生存敵部隊が現在立っている未探索マス（`enemy !== undefined`）だけ**を通行可能な特徴・通行可能な資源スロットに制約し、敵の存在が見えていない通常の未探索陸マスには公開ルール上あり得る `passable: false` な特徴・資源スロットも抽選できるようにする（従来 M10 および本番4島は全スロット `passable: true` のため乱数消費・振る舞いに回帰なし）。
  3. サンプリング済み盤面 `terrain`, `features`, `resourceSlots` に対するコア同一の進入判定 `canOccupy(t, who)`（海なら `canSea(who)`、陸なら `ruleset === undefined || isTileSpecPassable({ id: t, terrain: terrain[t], feature: features[t], resourceSlotId: resourceSlots[t] ?? null }, { config, rulesetDef: ruleset })`）を定義し、以下に一貫適用する：
     - `level >= 2` の非視界・自領推測ループ（`line 536` 付近）：通行不能マスを敵領推測しない（または少なくとも部隊配置と整合）。
     - 見えない敵部隊配置 `candidates`（`line 560`）：`canOccupy(t, q)` を必須条件にする。
  4. `verifyDeterminizedObservation` 等の整合検証でも、生存ユニットが `!isPassable`（地形が `Mountain`、航海なし `Sea`、または `ruleset !== undefined` 下で `!isTileSpecPassable`）のマスに置かれていれば `consistent: false` に倒す。
- **追加テスト** (`tests/unit/core-m14-effects.test.ts`):
  1. Sol 再現テスト：`Explored` で視認範囲外のタイル 15 を `passable: false` な資源 `chitin` にした状態で、シード 1〜30（seed 1 必須含む）すべてにおいて `determinizeObservation` が `B2` をタイル 15 や他の通行不能マスに配置しないこと、かつ `consistent` 世界で生存部隊の座標がすべて通行可能であることを検証。
  2. 未探索マスに `passable: false` な資源スロット（`chitin`）が公開 Ruleset から実際に抽選され、かつその抽選マスに敵部隊が配置されないことを検証。

## 4. 検証コマンド（最終編集後にすべて再実行して出力を報告）
1. `npm run typecheck`
2. `npm run build`
3. `npx vitest run --maxWorkers=2 --testTimeout=15000 --reporter=dot`（`tests/mbt/f6-model.test.ts` 全件含む）
4. `npm run formal:typecheck:f9`
5. `npm run formal:test:f9`
6. `npm run mbt:f9:fresh`
7. `npm run formal:mutation:f9`
8. 凍結 24 本（`F0..F8` + `tests/mbt/models/*.qnt`）および `formal/f9_extension_effects.qnt` が未変更であること。
- 注意：`git commit` は実行しないこと（オーケストレーターが独立検証後にコミットする）。
