# タスク仕様書: M14-A1-FIX — 独立統合監査指摘（Major 5件・Minor 3件）の完全解消

- **タスクID**: `M14-A1-FIX`
- **参照監査報告**:
  - `docs/handoffs/audits/M14-A1-audit-report.md`（GPT-6.2 Sol: Blocker 0 / **Major 5 / Minor 3**）
  - `docs/handoffs/audits/M14-A1-luna-review.md`（GPT-6 Luna: `APPROVE` / 指摘 0）
- **担当モデル**: Claude Opus 5.5 (`--model opus`)
- **方針**: 全 Major 5件・Minor 3件を根本解消し、テスト・F9検証（TLC・MBT・変異）を全再実行して `M14-A1` 再監査で `Verdict: APPROVE` を得る。凍結 20本 `.qnt`（`F0`〜`F8`）と補完モデル 4本は1バイトも変更しない。

---

## Major 指摘（5件すべて必須解消）

### M14-A1-M1: 未探索マスの森回復情報が `UnitAutoHealed` 公開イベントから漏洩する
- **箇所**: `src/core/observation.ts:469,501`, `src/core/economy.ts:411`
- **事象**: `spore_veins` 等で、観察者 `B` にとって手番終了前後とも `Unexplored` のタイル上で相手部隊が `TerrainRegenerate` により回復すると、公開イベント `UnitAutoHealed`（`sourceKind: "terrain_regenerate"`）が `B` へ届き、未探索タイルが森であることが漏洩する。
- **修正方針**:
  1. `observation.ts` の `isEventObservableBy` および `projectEventForViewer` を修正し、霧有効中の進行中対局において、観察者から視界外（`beforeState`/`afterState` の `visibleTiles` 外）にいる相手部隊の自動回復イベントから地形・発生元・段階を一切漏洩しないようにする（視界外部隊のイベント自体を非公開にする、または `ObservedGameEvent` 上の `stage`/`sourceKind`/`sourceId`・`tileId` 非公開＆部隊ごと集約仕様を厳密化し、`F6` / `F7` / `M14` の霧非干渉契約に一致させる。`tests/unit/core-m5a-fog*.test.ts` および `tests/mbt/f6-*` の既存契約が壊れないよう整合確認すること）。
  2. `tests/unit/core-m14-fog-preview.test.ts`（および `core-m14-ai-effects.test.ts`）へ、「手番終了前の公開観測が同一で、未探索タイル23が森か平地かだけが異なる2状態において、手番終了後の `ObservedGameEvent[]`（`UnitAutoHealed` 含む）および `PlayerObservation` が完全一致する」非干渉テストを追加する。

### M14-A1-M2: 道路閾値未満の `initialRoads` が検証を通過し `hasRoad: true` で初期化される
- **箇所**: `src/core/island-validator.ts:257`, `src/core/engine.ts:488`, `src/core/resolver.ts:212`
- **事象**: `ferro_cogs` の `initialRoads` を `traffic: 0` に改変しても `validateScenario` を通過し、`engine.ts` で道路閾値 `1` に対して `hasRoad: true` として開通済み扱いになる。
- **修正方針**:
  1. `island-validator.ts` で各 `initialRoads` エントリのタイル実効道路閾値（L2 `RoadThresholdOverride` と L4 クランプを含め移動時と同一ロジックで算出）に対して `road.traffic < effectiveThreshold`（および `>= 1`）を **`RangeError` で拒否** する（または開通済み初期道路は実効閾値以上必須として検証する）。
  2. `src/core/engine.ts:488` でも実効道路閾値を用い、`hasRoad: road.traffic >= effectiveThreshold`（検証通過後なので常に整合）として不整合を根絶する。
  3. `tests/unit/core-m14-validation.test.ts` に `traffic: 0`（閾値未満）の `initialRoads` が `RangeError` で拒否されるテストを追加する。

### M14-A1-M3: 分断グラフが検証を通過し、勝利条件が到達不能になる
- **箇所**: `src/core/island-validator.ts:224,266`, `docs/spec/extension-architecture-and-effects.md:357`
- **事象**: 36枚の陸タイルを辺のない分断カスタムグラフで定義しても `validateScenario` / `validateCoreIslandManifest` を通過してしまい、経済勝利の必要接続数（例 8）や両首都間到達が不可能になる。
- **修正方針**:
  1. `validateScenario` / `validateCoreIslandManifest` にて、グラフの全タイル連結性（または進入可能タイル・陸タイルの連結成分検査）を追加し、①両首都の連結成分サイズ `< ruleset.baseConfig.economicVictoryTiles`、②陸マスのみ／通行可能経路上で両首都が到達不能な孤立分断グラフを `RangeError` で拒否する（`passable: false` のカスタム地形がある場合はそれも考慮し、両首都から通行可能陸タイルのみ／海経由で勝利・決着が成立し得る連結性を検査）。
  2. `tests/unit/core-m14-validation.test.ts` に「辺のない／首都を含む連結成分が `economicVictoryTiles` 未満の分断グラフを `RangeError` で拒否する」テストを追加する。

### M14-A1-M4: `TileSpecDefinition.passable: false` が移動・合法手・AI/ISMCTS に効いていない
- **箇所**: `src/core/extension-types.ts:26`, `src/core/validation.ts:130`, `src/sim/ismcts.ts:188`（および `src/core/engine.ts`, `src/core/map-graph.ts`, `src/core/ai.ts`, `src/sim/determinize.ts`）
- **事象**: `spore_veins` 等で `Land` + 特徴タイル（例 `feature:Forest`）の `tileSpecs` に `passable: false` を設定しても、`canEnterTile` や `ismcts.ts` が地形種別のみを参照するため進入可能のまま残る。
- **修正方針**:
  1. コアの進入判定（`validation.ts` の `canEnterTile` 等）で、`tileSpecs` 由来の `passable` 設定（陸タイル上の特徴スロットまたは資源スロットに `passable === false` が指定されていれば進入不可）を統一評価する純粋ヘルパーを導入する（旧プリセットや既定定義の `passable !== false` は従来通り 100% 維持）。
  2. `ai.ts`・`src/sim/ismcts.ts`・`determinize.ts` も公開観測範囲のタイル定義に基づき同一の進入可否判定を使うように統一する（未探索マスの隠し資源の `passable` は霧漏洩しないよう注意。特徴の `passable` を使う場合も観測済み地形・特徴のみに基づくこと）。
  3. `island-validator.ts` でも、進入不可 `passable: false` が設定された結果、両首都・初期部隊・勝利接続が到達不能になる構成を拒否できるよう整合させる。
  4. `tests/unit/core-m14-effects.test.ts` に `passable: false` のタイルへの移動が合法手から除外され `applyCommand` でも拒否され、AI/ISMCTS も選ばないテストを追加する。

### M14-A1-M5: `F9` の決着後凍結 `invFrozenAfterFinish` が状態比較と実コマンド拒否を検査していない
- **箇所**: `formal/f9_extension_effects.qnt:726,798`, `tests/mbt/f9-replay-runner.ts:583`, `scripts/m14-f9-mutations.mjs`
- **事象**: `invFrozenAfterFinish` がカウンタ・フェーズ・キュー・ログ長しか見ず、`idle` 前後の全状態同値を検査していないため、`idle` で HP 等が書き換わっても通過してしまう。TS 側 MBT の `Idle` でも状態再射影のみで、実コマンド拒否の照合が薄い。
- **修正方針**:
  1. `formal/f9_extension_effects.qnt` で決着（`Finished`）到達時のゲーム状態スナップショット（部隊HP/位置、タイル所有/道路、資金/科学、紋章など）を保持（または直前状態との同値検証）し、`invFrozenAfterFinish` が決着後のあらゆる `idle` 遷移前後で状態完全一致を検査するよう強化する（TLC `queued = 0` 全探索維持を確認）。
  2. `scripts/m14-f9-mutations.mjs` に「決着後 `idle` 遷移で HP 等を 1 書き換える変異（例 `FM11-mutates-finished-state`）」を追加し、強化された `invFrozenAfterFinish` がこれを確実に検出する（＋基準モデルで成立する）ことを検証する。
  3. `tests/mbt/f9-replay-runner.ts` の `Idle` ステップ再生時に「決着後状態が直前ステップと完全一致すること」および「決着後に通常コマンド（`StepMove` 等）を適用すると `GameFinished` で拒否され状態が変化しないこと」をアサートする（TS 側変異でも検出可能なら `TS-M7` 追加も推奨）。

---

## Minor 指摘（3件すべて同時解消）

1. **M14-A1-m1**: `scripts/run-m14-f9-quint-suite.mjs:30` が凍結 24本の SHA-256 比較対象を移動する `HEAD` にしていたため、基準承認コミット `ae66c0d`（または固定 SHA-256 マップ + `ae66c0d` 双方）と照合するよう改める。
2. **M14-A1-m2**: `tests/mbt/f6-state-projection.ts:189` で、`Visible` / `Explored` の資源マスに載る `resourceSlotId` が任意の値で通っていたのを、そのマスの実際の既知スロット ID（`state.resourceSlots[t]` / `"default"` 等）と一致するか検証するよう厳格化する（引き続き `Unexplored`・非資源マスは漏洩エラーで拒否）。
3. **M14-A1-m3**: `tests/unit/core-m14-islands.test.ts:201` 周辺に、`ferro_cogs` と同一盤面・領有・部隊配置のまま `initialRoads: []` にした比較フィクスチャを追加し、鉄橋の初期道路あり/なしで補給 BFS 結果（および経済勝利カウント）が仕様通り変化することを検証する。

---

## 完了条件・検証コマンド
1. 上記 Major 5件 + Minor 3件をすべて修正（`src/`, `formal/f9*`, `scripts/`, `tests/` のみ、`F0..F8` 20本＋補完モデル4本は変更禁止）。
2. 以下をすべて実行し全通過：
   - `npm run typecheck`
   - `npm run build`
   - `npx vitest run --maxWorkers=2 --testTimeout=15000 --reporter=dot`
   - `npm run formal:typecheck:f9`
   - `npm run formal:test:f9`
   - `npm run quint:verify:f9`（全 TLC `queued = 0`・新規 `SANY*` 0件・`ae66c0d` 基準凍結24本一致）
   - `npm run mbt:f9:fresh`
   - `npm run formal:mutation:f9`（全変異 100% 検出 + 基準全成立、結果を `docs/handoffs/reports/m14-f9-verification.md` へ反映）
