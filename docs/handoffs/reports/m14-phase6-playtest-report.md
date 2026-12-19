# M14 Phase 6 統合プレイ＆AI対AI自動試遊検証レポート

- **実施日**: 2026-12-15
- **対象ブランチ**: `m14`（`d633eae` 上に検証テスト追加）
- **対象構成**:
  1. `astral_sanctuary`（島1『星冠の白亜神域』）
  2. `ferro_cogs`（島2『黒煙の歯車要塞島』）
  3. `spore_veins`（島3『胞子回廊の菌糸島』）
  4. `classic_mediterranean`（互換アーカイブ M10 基準）

---

## 1. コントローラ統合 E2E・固有ルール・決定論リプレイ検証 (`tests/unit/m14-phase6-islands-e2e.test.ts`)

1. **全4島構成の開始〜決着完走＋決定論リプレイ**:
   - 各島とも `archipelago` → `openIslandSetup` → `startIslandMatch` → Turn 1 人間操作（選択・隣接平地移動・建設可否確認・手番終了・遺跡三択）→ `ai-vs-ai` 完走を実行。
   - 進行不能 0、未処理例外 0 で全構成が `status === "Finished"`（`winner !== null`, `victoryReason !== null`）に到達。
   - 同一入力・同一乱数シードの 2 回実行で `exportReplayRecord` が完全一致し、`replayRecord(record, getCoreIslandManifest)` が最終状態の勝者・勝利理由・ターン・プレイヤー経済・全ユニットを 100% 一致再現した。
2. **島2 `ferro_cogs` 固有ルール発火**:
   - `initialHp=7`, `attackPower=4`, `moveLimit=3`, `roadThreshold=1`, 施設コスト `5/6/3`、初期鉄橋タイル `#15`/`#20` の `hasRoad=true`、未道路平地 `#8` への 1 回踏破での道路開通を確認。
3. **島3 `spore_veins` 固有ルール発火**:
   - 森 `#3` での 1 回道路化（`RoadThresholdOverride: 1`）と平地 `#8` の非道路化維持（閾値 2）、森上でのターン末自動回復（`TerrainRegenerate +1`）、遺跡紋章上限 3 到達後の `emblemOverflowFallback`（+4資金/+4科学）発火を確認。
4. **島1 `astral_sanctuary` M10 基準互換**:
   - `initialHp=4`, `attackPower=3`, `roadThreshold=2`、平地 1 回踏破で非道路維持を確認。

---

## 2. 霧遵守 AI 対 AI 固定シード自動試遊 (`src/sim/cli.ts` / `noisy-heuristic`)

- **情報前提**: `observation_only_fog_on`（`fogEnabled=true`、限定情報境界遵守）
- **使用シード帯**: WP-5 ホールドアウト帯（`20351500+`）と重ならない独立シード（`20400001`〜 / `20410001`〜 / `20420001`〜）、各島 **40 局・計 120 局**（`--mcts-games 0`、`balanced` ミラー）。

| 島 ID | シード開始値 | 試遊局数 | 進行不能 / 例外 | 強制終了局 (`forcedCloseCount`) | 最大強制ステップ (`forcedClosingSteps`) | 平均コマンド数 | A勝率(勝) | B勝率(勝) | 分 | 平均ターン (最短) | 平均 VP A / B (差) | 勝利理由内訳 | 施設/徴兵/遺跡 (平均) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---|
| `astral_sanctuary` | `20400001` | 40 | **0 / 0** | **0 / 40** | **0** | 120.22 | 53% (21) | 48% (19) | 0 | 8.8T (4T) | 180.1 / 167.4 (+12.7) | Science:21 / Economic:11 / Capital:6 / VP:2 | 15.3 / 12.3 / 2.5 |
| `ferro_cogs` | `20410001` | 40 | **0 / 0** | **0 / 40** | **0** | 126.67 | 53% (21) | 48% (19) | 0 | 9.1T (2T) | 194.0 / 202.7 (-8.7) | Science:21 / VP:14 / Capital:4 / Economic:1 | 18.2 / 13.4 / 2.5 |
| `spore_veins` | `20420001` | 40 | **0 / 0** | **0 / 40** | **0** | 118.20 | 63% (25) | 38% (15) | 0 | 8.6T (4T) | 193.3 / 178.8 (+14.5) | Science:17 / Economic:11 / Capital:7 / VP:5 | 15.9 / 10.9 / 2.5 |

※ 全 120 局（3島 × 各 40 局）について `playSimMatch(..., { collectStats: true })` で `forcedClosingSteps` を個別実測し、全島で `forcedCloseCount = 0 / 40`・`maxForcedClosingSteps = 0` を確認済み（強制終了ループ到達 0 局）。
※ バランス・勝率の統計的根拠は WP-5 v3 ホールドアウト（`docs/reports/M14-islands-balance-report.md`、20,920 局・全14セル PASS）を正本とする。本40局試遊は WP-8 統合後の完走・異常連鎖不在・4勝利軸到達の再確認用。

---

## 3. 自動検証の限界と人間プレイ評価の区別

- 本レポートおよび WP-5 ホールドアウトが保証するのは **規則整合性・不変条件・決定論・非進行不能・AI ミラーでの勝利軸極端偏り不在・効果連鎖の収束** である。
- **人間プレイヤーにとっての手触り・面白さ・戦略の深み** は自動試遊の完了だけでは結論づけられず、実ブラウザ上での通しプレイ・主観的プレイフィール評価を別途必要とする。
