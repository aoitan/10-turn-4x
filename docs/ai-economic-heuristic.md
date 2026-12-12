# 経済志向ヒューリスティック AI（`economic`）設計・実験記録

更新日: 2026-12-10  
対象実装: [`src/core/ai.ts`](../src/core/ai.ts), [`src/sim/sweep.ts`](../src/sim/sweep.ts), [`src/sim/cli.ts`](../src/sim/cli.ts), [`tests/unit/core-economic-ai.test.ts`](../tests/unit/core-economic-ai.test.ts)  
前提: ルール・勝利条件・形式仕様（`formal/`）は不変。非チート境界（`PlayerObservation` + 自軍生存部隊詳細 + 静的位相トポロジのみ参照）を厳守。

---

## 1. 既存ヒューリスティック AI の構造調査結果

[`src/core/ai.ts`](../src/core/ai.ts) の構造を確認した結果、以下の設計になっている。

1. **入力と非チート境界**: `buildAiDecisionContext`（[`src/core/ai-runner.ts`](../src/core/ai-runner.ts)）が生成する `AiDecisionContext`（`observation`, `ownUnits`, `topology`, `config`, `blockedUnexploredTiles`）のみを受け取る。`validation`・`resolver`・`map-graph`・`EngineState` 等を一切 import・参照しない（[`tests/unit/core-m5b-ai.test.ts`](../tests/unit/core-m5b-ai.test.ts) `aiSourceNoCheatImportTest`）。
2. **プロファイルと重み表**: 従来は `AI_PROFILES = ["balanced", "aggressive", "science"]` の 3 種が存在し、`WEIGHTS[profile]`（行動評価係数 14 項目）と `RUINS_WEIGHTS[profile]`（遺跡報酬係数 8 項目）で性格差を付けている。
3. **候補評価と決定**:
   - 即時勝利候補: `Medieval` 解禁（`SCIENCE_VICTORY_SCORE = 100000`）、敵首都の撃破進入・空首都進入（`CAPITAL_CAPTURE_SCORE = 50000`）。
   - 通常候補: `techCandidates`・`researchCandidates`・`recruitCandidates`・`meleeCandidates`・`rangedCandidates`・`facilityCandidates`・`moveCandidates` をそれぞれ実数スコア化し、`score > 0` の候補と `EndPlayerTurn (score: 0)` を比較・確定的タイブレークして最上位を選ぶ。
4. **既存プロファイルの欠落点**:
   - `balanced` は `economy: 1.5` を持つが同時に `scienceFacility: 1`, `research: 0.8`, `recruit: 1`, `attack: 1` を併存させるため、実際には研究や徴兵へ資産を消費しやすく、残りターン数に応じた投資回収期間計算も持たない。
   - `science` と `aggressive` は明確に科学・制覇を独立志向するが、**経済力そのものの蓄積（保有資産・生産能力・純収入・投資回収・残りターン数）を独立目的とし、科学・軍事転換と区別して評価するプロファイル**は未実装だった。

---

## 2. `economic` プロファイルの設計根拠

### 2.1 目的の明確化（蓄積と転換の分離）
- **経済力の向上（今回独立探索する対象）**: 国庫（`treasury`）、接続自力領土（`economicConnectedCounts`）、経済施設・資源・通常領土からの毎ターン資金収入、行動枠増加閾値（`treasurySlotThresholds`）到達、経済勝利ロックイン維持に焦点を当てる。
- **経済力の他手段への転換（抑制対象）**:
  - **科学転換の抑制**: `AdditionalResearch`（資金を消費して科学を得る）と `Science` 施設（資金を消費して科学産出を得る）を `0` 点とし、候補から除外する。
  - **軍事転換の抑制**: 平時・部隊充足時（3 体以上、または終盤残り 4 ターン以内で首都危機なし）の `Recruit` と、`Defense` 施設（首都脅威時以外）を抑え、国庫の目減りを防ぐ。
  - **補足（`Domestic` 技術との整合）**: `Domestic` 技術の解禁は**資金を消費せず科学のみ**を対価とし、既存の全経済施設の毎ターン産出を `+domesticFacilityBonus` 増加させる生産乗数であるため、経済施設数×残りターン数に応じて優先評価する（資金を科学へ転換しない限り矛盾しない）。

### 2.2 採用した評価項目と数式（すべて `PlayerObservation` のみで算出）
`buildView` 内で `profile === "economic"` のときだけ `computeEconomicSnapshot` を実行する（既存 3 プロファイル `balanced` / `aggressive` / `science` の計算経路・数値は 100% 不変）。

1. **残りターン数 (`remainingTurns`)**:
   - `remainingTurns = max(0, config.maxTurns - obs.turn + 1)`
   - 施設を建てる対象マスの今ターン収穫状態 `tile.snapshot.harvestedThisTurn` を参照し、既に収穫済みなら実質回収機会を `payoffTurns = max(0, remainingTurns - 1)`、未収穫なら `payoffTurns = remainingTurns` とする。
2. **生産能力・毎ターン資金収入 (`estimatedTurnIncome`) と終局見込み資産 (`projectedTreasury`)**:
   - 観測可能な自領陸マスについて、本国接続有無（`connectedSet`）ごとに基礎収入・資源資金ボーナス（`grain`・従来 `Resource`・`iron_recruit`/`iron_heal` のみ加算し、`ore*` や `*_0t` は 0）・既存 `Economic` 施設収入（`Domestic` 取得済みなら `+domesticFacilityBonus`）を合算。
   - `projectedTreasury = treasury + estimatedTurnIncome * remainingTurns` を算出し、目標国庫（`treasuryTarget = getEconomicVictoryTreasury(config, me)`）に対して資金不足見込みかどうかを判定する。
3. **投資回収期間（Payback Period）と正味収益 (`netReturn`)**:
   - 経済施設コスト `cost`（接続 `iron_fac_0t` 割引を観測反映）に対し、`perTurnGain = (connected ? economicFacilityIncome : economicFacilityEnclaveIncome) + (hasDomestic ? domesticFacilityBonus : 0)` を計算。
   - 正味収益 `netReturn = perTurnGain * payoffTurns - cost`。
   - **`perTurnGain <= 0 || netReturn <= 0` ならスコア `0`（不採算投資を禁止）**。終盤ターン（例: ターン 9 収穫済み / ターン 10）で回収不能な建物を建てない。
   - 回収期間 `paybackTurns = cost / perTurnGain` が短期（`<= 2.5` ターン）なら追加加点 `+10`。接続マスは `+6`、飛地は `-6`。
4. **経済勝利達成状態の保護ガード (`victoryReadyNow`)**:
   - `tilesNeeded === 0 && treasury >= treasuryTarget` のとき、または `tilesNeeded === 0 && treasury - cost < treasuryTarget` となるときは、施設建設と徴兵をともに抑止し（スコア `0` / 空配列）、B 手番末判定・ロックインまで国庫を割り込ませない。
5. **領土開拓・資源の選択 (`moveCandidates`)**:
   - 未所有マス（`owner === null`）への移動で、初着資金 + 予想接続収入×残りターンを加点し、`tilesNeeded > 0` かつ既接続マス隣接なら `+18` の接続開拓加点を与える。
   - 資源マスは `resourceVariants` を参照し、実際に資金を増やす資源（`grain` / 未分化 `Resource` / `iron_recruit` / `iron_heal`）のみ期待資金収入 `expectedT * 2.5` を加点（資金増加のない鉱石は過剰評価しない）。
6. **遺跡報酬選択 (`RUINS_WEIGHTS.economic`)**:
   - `treasury: 2.2`, `science: 0.3`, `slotThreshold: 12`, `economicReach: 250`, `tags: { economy: 4 }` とし、商人部族（`tribe_merchant`）など資金・行動枠・経済勝利到達報酬を最優先する。

### 2.3 重み付けの仮定
- `WEIGHTS.economic`: `economy: 2.4`, `expand: 1.35`, `explore: 1.25`, `ruins: 1.4`, `defend: 1.5`, `caution: 1.4`, `recruit: 0.5`, `attack: 0.65`, `advance: 0.25`, `scienceFacility: 0.1`, `research: 0`（`Science` 施設は `economicProfileFacilityScore` でも明示的に `0`）。
- 序盤最低限の開拓戦力（`ownCount < 2`）や首都 2 歩以内の防衛脅威（`capitalThreatened`）に対しては徴兵を許容しつつ、平時 3 体以上では追加徴兵を行わず資金蓄積を優先する。
- なお、`Medival` 即時勝利および敵首都即時占領は既存 3 プロファイルと同じ最高優先（`100000` / `50000`）を保持している（勝敗ルールに対する共通健全性不変条件）。

---

## 3. シミュレーション基盤・UI との接続

- **コア公開 API (`src/core/ai.ts`, `src/core/engine.ts`)**: `AI_PROFILES` に `"economic"` を追加。既存の `decideAiCommand(ctx, "economic")` / `runAiTurn` / `stepAiPlayer` / `simulateAiMatch` でそのまま指定可能。
- **オフライン掃引基盤 (`src/sim/sweep.ts`, `src/sim/cli.ts`)**:
  - `BalanceSweepOptions` に任意の `profileA?: AiProfile` / `profileB?: AiProfile` を追加（未指定時は従来どおり `"balanced"` 既定で完全互換）。
  - `npm run sim:balance -- --profile economic`（または `--profile-a` / `--profile-b`）で直接実験可能。
- **探索研究ヘルパー (`scripts/balance-research/lib/cell.ts`)**: `CellSpec.profile` 型に `"economic"` を追加。
- **Web UI (`index.html`, `src/web/messages.ts`)**: `#ai-profile` と `#setup-ai-profile` に `"economic"`（`経済重視`）を追加。

---

## 4. 行動比較実験結果（`grid6x6_hex`・`M10_RULE_CONFIG`・霧 ON）

条件: `SEED_BASE=20261700`、各行 `N=60` 局（先後差確認のため総当たり対決は 30 シード × 先後入替 2 席 = 60 局）。

### 4.1 同一プロファイルミラー戦（N=60 / 各条件）

| ポリシー | プロファイル | A勝-B勝-分 | 平均T | 経済施設/局 | 科学施設/局 | 防衛施設/局 | 追加研究/局 | 徴兵/局 | 攻撃/局 | 技術解禁/局 | 経済勝利 | 科学勝利 | 首都陥落 | VP勝利 |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `heuristic` | `balanced` | 6-54-0 | 9.87 | 11.93 | 6.32 | 0.27 | 6.10 | 15.08 | 16.23 | 5.55 | 88.3% | 3.3% | 0.0% | 8.3% |
| `heuristic` | `aggressive` | 19-41-0 | 8.35 | 0.67 | 0.00 | 0.00 | 0.00 | 21.22 | 22.97 | 1.95 | 0.0% | 0.0% | 30.0% | 70.0% |
| `heuristic` | `science` | 7-53-0 | 8.00 | 0.07 | 4.67 | 0.00 | 16.58 | 3.78 | 6.02 | 6.97 | 0.0% | **100.0%** | 0.0% | 0.0% |
| `heuristic` | **`economic`** | 46-14-0 | **7.68** | **8.65** | **0.00** | 0.00 | **0.00** | 4.02 | 4.98 | 2.12 | **91.7%** | **0.0%** | 5.0% | 3.3% |
| `noisy-heuristic` | `balanced` | 34-26-0 | 8.68 | 9.05 | 5.72 | 0.38 | 4.43 | 12.63 | 14.55 | 4.68 | 26.7% | 48.3% | 13.3% | 11.7% |
| `noisy-heuristic` | `aggressive` | 38-22-0 | 7.58 | 2.78 | 0.57 | 0.00 | 0.48 | 17.45 | 20.08 | 2.15 | 35.0% | 0.0% | 36.7% | 28.3% |
| `noisy-heuristic` | `science` | 36-24-0 | 7.78 | 1.57 | 6.78 | 0.08 | 9.67 | 5.20 | 6.92 | 5.92 | 0.0% | **88.3%** | 11.7% | 0.0% |
| `noisy-heuristic` | **`economic`** | 35-25-0 | **7.35** | **7.32** | **0.00** | 0.00 | **0.00** | 5.55 | 5.37 | 2.15 | **71.7%** | **0.0%** | 20.0% | 8.3% |

### 4.2 `economic` vs 他プロファイル直接対決（各 N=60、先後入替 30 ペア）

| ポリシー | 対戦カード | `economic` 勝率 | `economic` 勝利理由内訳 | 相手 勝利理由内訳 |
|---|---|---:|---|---|
| `heuristic` | `economic` vs `balanced` | **52/60 (86.7%)** | VpVictory:30 / EconomicVictory:22 | EconomicVictory:3 / ScienceVictory:5 |
| `heuristic` | `economic` vs `aggressive` | **20/60 (33.3%)** | VpVictory:20 | CapitalFall:40 |
| `heuristic` | `economic` vs `science` | **26/60 (43.3%)** | VpVictory:18 / EconomicVictory:4 / CapitalFall:4 | ScienceVictory:34 |
| `noisy-heuristic` | `economic` vs `balanced` | **26/60 (43.3%)** | EconomicVictory:18 / VpVictory:7 / CapitalFall:1 | ScienceVictory:18 / EconomicVictory:8 / CapitalFall:5 / VpVictory:3 |
| `noisy-heuristic` | `economic` vs `aggressive` | **4/60 (6.7%)** | EconomicVictory:3 / VpVictory:1 | CapitalFall:25 / EconomicVictory:31 |
| `noisy-heuristic` | `economic` vs `science` | **32/60 (53.3%)** | EconomicVictory:26 / CapitalFall:4 / VpVictory:2 | CapitalFall:4 / ScienceVictory:24 |

### 4.3 実験から確認できた事実
1. **目的の分離が成立**: `economic` は両ポリシーとも科学施設 `0.00`・追加研究 `0.00`・科学勝利 `0.0%` となり、経済力の蓄積を科学へ流用せず経済勝利（`91.7%` / `71.7%`）を独立志向している。
2. **投資効率とターン短縮**: 決定論 `heuristic` 同士では `economic` が平均 `7.68T` で経済勝利へ到達し、同じ資金を大量徴兵・研究へ分散する `balanced` に対して直接対決 **86.7%** の勝率を出した。
3. **純経済特化の弱点（対軍事ラッシュ）**: ユニット数を最小限（4〜5体/局）に抑え、`capitalThreatened`（首都2歩以内の敵視認）まで防御投資を遅らせるため、`noisy-heuristic` の `aggressive` に対しては **6.7%**（`CapitalFall: 25`・敵側への前線奪取＋経済逆転 `31`）と明確に脆弱である。

---

## 5. 今後の調整課題（今回スコープ外）

1. **脅威検知半径の拡大・非対称防衛**: 敵の開拓/攻撃ペースが速い場合（自首都 3 歩以内への接近や敵ユニット数の観測比）、経済施設 1 基分を削ってでも防衛施設・3体目徴兵へ切り替える条件付き防衛閾値（例: M10 環境で対 `aggressive` 勝率底上げ）。
2. **道路化・補給接続維持の 2 歩先読み**: 現在は接続マスに隣接する中立領土への 1 歩加点が中心であり、2 回通行による道路化（飛地→本国接続化）の価値を直接計算していない。
3. **行動枠閾値（`12, 24`）を跨ぐ投資判断**: 施設建設で国庫が `12` や `24` を割り込んで次手番の行動枠が `-1` になる機会損失のペナルティ導入。
4. **確定探索後の重み微調整**: 今回の重みは初期実験値であり、今後は既存 `balanced`/`science`/`aggressive` に加えて `economic` をバランス探索（MCTS 等との混合母集団）に組み込んで感度調整する余地がある。
