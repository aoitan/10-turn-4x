# M14-A1 第3回修正指示書（GPT-6.2 Sol 第2回再監査 残存 Major 3件）

- **対象コミット**: `8c97c26`（`docs/handoffs/audits/M14-A1-reaudit2-report.md`、`Verdict: CHANGES_REQUIRED`, Blocker 0 / Major 3 / Minor 0）
- **担当モデル**: Claude Opus (`claude -p --model opus --permission-mode bypassPermissions`)
- **方針**: `M14-A1-M3` は解消済み。残る3件（`M14-A1-M1` 2点、`M14-A1-M4` 1点）を完全に解消し、凍結24本・`formal/f9_extension_effects.qnt` を一切変更せず全検証を通過させる。

## 1. M14-A1-M1 (点1): `projectEventBatchForViewer` の `null` 位置・バッチ長漏洩の解消

- **指摘要約** (`observation.ts:561`, `core-m14-fog-preview.test.ts:276`):
  - `projectEventBatchForViewer` が非可視位置を `null` のまま返すため、森側 `[null, null, 0, 1, 2]` 対 平地側 `[null, 0, 1, 2]` でバッチ長および `null` の位置から隠した回復段階数が判別できる。
- **修正要件**:
  1. `src/core/observation.ts`:
     - `projectEventBatchForViewer` の返り値を `readonly GameEvent[]` に変更し、`null`（非可視イベント）を含めない**可視イベントだけのコンパクトな配列**を返す（霧あり進行中は 0 始まり連番 `seq` 付き、`projectEventsForPlayer` と同じ可視列を返す。`null` 埋め配列や元イベント添字付き配列を `observation.ts` / `engine.ts` の公開 API から一切返さない）。
     - `projectEventsForPlayer` は同じく `readonly GameEvent[]` を返す（`projectEventBatchForViewer` へ一本化または共通内部実装を共有し、ロジックを重複させない）。
  2. `src/web/controller.ts`:
     - `observeEvents` 内で `projectEventsForPlayer(events, p, before, after)`（および `isEventObservableBy(event, p, before, after)`）を使用し、勢力ごとのカーソル `cursor[p]++` で `ObservedGameEvent[]`（`visibleTo` / `eventByViewer`）を対応付ける。これによりコア公開 API に `null` 埋め配列を残さず、`app.log` の God・決着後・霧なし互換および `visibleRecentEvents` / `visibleLog` の非漏洩を完全に維持できる。
     - ※ 注意：`projectEventBatchForViewer` で集約＋ID順並べ替えが起きる場合、`events` のうち `isEventObservableBy === true` な要素数と `projectEventsForPlayer` の返り値要素数は常に同数（1対1）なので、`visibleTo.includes(p)` な要素に `cursor[p]` 番目を順に割り当てれば過不足なく対応づく（かつ `visibleRecentEvents(app)` / `logEntryTextForViewer` が視点 `p` に矛盾なく一致する）。念のため `observeEvents` 内で順序通り対応づくこともテストで確認する。
  3. `tests/unit/core-m14-fog-preview.test.ts`:
     - `projectEventBatchForViewer` の戻り値から `.filter((e) => e !== null)` を取り除き、森2段階 vs 平地1段階＋紋章ペアで `projectEventBatchForViewer(...)` 全体の配列長がどちらも `3`、要素 `[0, 1, 2]` が完全一致することを直接検証する。

## 2. M14-A1-M1 (点2): `f6EventLeaks` による回復段階漏洩・集約量改変・欠落の検出強化

- **指摘要約** (`f6-replay-runner.ts:366,421,464`):
  - 森側のイベント列で、(a) `sourceKind` を消した中間回復の追加、(b) 合計 `+3` から最終段階 `+1` への差し替え、(c) 可視な集約回復の削除、のいずれを試しても `seq` を `0..n-1` に振り直すと `f6EventLeaks` が `[]` を返してしまう。
- **修正要件**:
  1. `tests/mbt/f6-replay-runner.ts`:
     - `f6EventLeaks` の霧あり進行中（`!fullyPublic`）の検査において、モデルの視界 (`visBefore`, `visAfter`, `sightBefore`, `sightAfter`) と `before`/`after` 状態および正本ルールに基づき**期待される可視イベント列**を構築（または期待集合・相手回復の本数/合計量/順序を一意に照合）し、`kept` との完全一致（余剰なし・欠落なし・順序一致・内容一致）を検査する：
       - 相手部隊 (`unit.owner !== p`) の `UnitAutoHealed`: `sightAfter` 内の対象タイルにいて `after.units[e.unitId]?.hp === e.newHp` に到達した最後の回復（複数段階あっても部隊あたり必ず **1件のみ**）だけを期待し、`amount === e.newHp - (before.units[e.unitId]?.hp ?? e.newHp - e.amount)` かつ `sourceKind` を持たないこと（従来単段階なら元と一致でも `amount` が合計差と一致）を必須検証する。さらに相手回復群のスロット位置集合内で `sortedUnitIds` 順（従来1件以下や順序一致含む）であることを検査する。
       - これにより、中間回復追加（件数過剰）、合計 `+3` → 最終 `+1` 改ざん（`amount` 不一致）、可視回復削除（必須イベント欠落）の3つすべてに対して明確なエラーメッセージを返す。
       - 既存のエラー文言キーワード（`公開 seq`・`順序`・`書き換えた`・`自軍`・`UnitStepped`・`TechUnlocked`・`sourceKind` 等）をすべて維持し、既存 28件の `F6_ENGINE_MUTATIONS` が 100% 検出され続けることを確認する。
  2. `tests/mbt/f6-model.test.ts`:
     - Sol 指摘の3パターンそれぞれについて、`seq` を `0..n-1` へ振り直した上で `f6EventLeaks` が非空エラーを返すテストを追加する：
       1. `sourceKind` を消した中間回復 `UnitAutoHealed` の追加を検出する
       2. 合計回復 `+3` から最終段階 `+1` への差し替えを検出する
       3. 可視な集約回復 `UnitAutoHealed` の削除を検出する

## 3. M14-A1-M4: 目撃済み敵の未探索陸マスでの通行可能特徴フォールバック

- **指摘要約** (`determinize.ts:415`, `:1013`):
  - `Plain` と `Forest` を `passable: false` にし、全陸マスを通行可能な `Hill` にした有効盤面で、A から部隊だけ見える未探索タイル 7 に `B1` を配置したところ、既定の再試行込みでもシード `6, 17, 27` 等で `features[7] = "Plain"`（通行不能）が割り当てられ `consistent: false` になった。
- **修正要件**:
  1. `src/sim/determinize.ts`:
     - 公開 Ruleset 上の通行可能な陸特徴一覧 `passableLandFeatures = LAND_FEATURES.filter((f) => featurePassable(f) && (f !== "Resource" || ruleset === undefined || passableSlotIds.length > 0))` を算出する。
     - 目撃済みの生存敵部隊（`enemy !== undefined`）が立つ未探索マスでは：
       - `passableLandFeatures.length === 0` かつ `canSea(q)` の場合は地形 `terrain[t]` を `"Sea"` とする。
       - `terrain[t] === "Land"` で、通常の事前分布サンプル `sampled` が `passableLandFeatures` に含まれない場合は、`"Plain"` 固定ではなく次のように決定する：
         - `"Plain"` が `passableLandFeatures` に含まれている（従来の全ルール・現行4島）場合は従来と完全同一に `"Plain"` を返す（既存の乱数消費・振る舞いへの回帰ゼロ）。
         - `"Plain"` が `passable: false` で含まれない場合は、`passableLandFeatures` の先頭または `passableLandFeatures[randInt(rng, passableLandFeatures.length)]`（`passableLandFeatures.length === 1` のときは唯一の特徴、複数あれば抽選）から選ぶ。特徴が `"Resource"` に決まった場合は既存ループ（`knownEnemyAt.has(t) ? passableSlotIds : slotIds`）で通行可能スロットが割り当てられる。
  2. `tests/unit/core-m14-effects.test.ts`:
     - Sol 再現テストを追加：`Plain` と `Forest` を `passable: false` にし、全陸マスを `Hill`（通行可）にした有効カスタム盤面で、A から部隊だけ見える未探索タイル 7 に `B1` を初期配置し、シード 1〜30（特に `6, 17, 27`）すべてで `determinizeObservation` が `consistent: true` かつ `state.tiles[7]` が通行可能特徴（`Hill` 等）になることを検証する。

## 4. 検証コマンド（最終編集後にすべて再実行して出力を報告）
1. `npm run typecheck`
2. `npm run build`
3. `npx vitest run --maxWorkers=2 --testTimeout=15000 --reporter=dot`（`tests/mbt/f6-model.test.ts` 全件含む）
4. `npm run formal:typecheck:f9`
5. `npm run formal:test:f9`
6. `npm run mbt:f9:fresh`
7. `npm run formal:mutation:f9`
8. 凍結 24 本（`F0..F8` + `tests/mbt/models/*.qnt`）および `formal/f9_extension_effects.qnt` が未変更であること。
- 注意：`git commit` は実行しないこと。
