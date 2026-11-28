# M3 実装・形式検証計画：補給・経済・自動回復・VP決着・7×7ヘクス

- 基準ベースライン：`v0.3-m2-approved`（`d8fc309`）
- 仕様根拠：[`docs/decisions/decision-log.md`](decisions/decision-log.md) §6〜§7（`M3-01`〜`M3-07`）、[`docs/decisions/open-questions.md`](decisions/open-questions.md)、[`docs/spec/game-design-v0.3-draft.md`](spec/game-design-v0.3-draft.md)

---

## 1. M3 スコープ境界

### 含めるもの
1. **道路／航路と補給接続（F2）**：累計通行2回（`roadThreshold = 2`）で全勢力共有の道路/航路化、首都からの純粋 BFS による接続領土・飛び地の算出、敵領および敵部隊占有マスによる遮断と奪還/退去による再接続、海マス非領有（`seaPassable = true` でも `owner = null`）。
2. **経済・先着/安定生産・自動回復（F3）**：手番終了時領有確定と同時の先着ボーナス（`+1`、`harvestedThisTurn` により 1 ターン A/B 共通で1回制限・同ターン安定生産対象外）、未収穫自国陸マスの安定生産（接続 `+2` / 飛び地 `+1`）、接続自国領での手番末自動回復（`+1`、上限 `initialHp`）。
3. **経済勝利・10ターン正式 VP 決着（F3）**：首都陥落（同時 `Draw`）、領土・経済即時勝利（`connected >= economicVictoryTiles && treasury >= economicVictoryTreasury`、同時達成 `Draw`）、10ターン末正式 VP 判定（接続領土×4＋飛び地×2＋資金×1＋撃破数×4 → 接続領土数 → 所持資金 → `Draw`）。
4. **7×7 ヘクス試作盤面（`grid7x7_hex`）**：odd-r 7行での厳密な **上下鏡映対称 `(r, c) -> (6 - r, c)`** を満たす内海・半島・山配置。
5. **統合形式検証・MBT・Web UI・独立監査**：`F0_mvp_integrated.qnt` による全状態/イベント投影 MBT（固定50本＋新規生成＋Witness＋ミューテーション検出）、Web UI の資金・接続/飛地・経済勝利進捗・VP 内訳・7×7 切替表示、Codex `M3-A01` 独立監査（`APPROVE` まで反復）。

### M4+ へ送るもの（混入禁止）
- 施設建設（`D-08`）・徴兵（`D-09`）・追加研究・技術ツリー/伝播
- 森/丘の地形バフ戦闘効果（`D-07`① の適用）・クリティカル・長距離攻撃
- 初期 3 行動枠化および所持金ボーナス枠（`D-05`）
- ハイブリッド霧・AI・BGM/SE

---

## 2. M3 パラメータ表（`RuleConfig` 2倍整数スケール）

| キー | 既定値 | 用途 |
|---|---:|---|
| `initialTreasury` | `0` | 初期所持資金 |
| `connectedIncome` | `2` | 接続自国陸マスの手番末安定生産 |
| `enclaveIncome` | `1` | 飛び地自国陸マスの手番末安定生産 |
| `firstArrivalIncome` | `1` | 未収穫の新規領有陸マス先着ボーナス |
| `healAmount` | `1` | 接続自国領での手番末自動回復量 |
| `economicVictoryTiles` | `8` | 領土・経済勝利の必要接続領土数 |
| `economicVictoryTreasury` | `36` | 領土・経済勝利の必要所持資金 |
| `vpPerConnectedTile` | `4` | 10T VP：接続領土1マスあたり |
| `vpPerEnclaveTile` | `2` | 10T VP：飛び地1マスあたり |
| `vpPerTreasury` | `1` | 10T VP：所持資金1あたり |
| `vpPerDefeat` | `4` | 10T VP：敵部隊撃破1体あたり |

---

## 3. 形式モデル・検証対象マトリクス

| モデル | 主な検査性質 | 主な Witness |
|---|---|---|
| `formal/f2_road_supply.qnt` | `P-04`（道路履歴と状態変数の一致・非減少・所有変更保持）、`P-05`（BFS結果と別定義閉包述語の一致）、`P-10`（海非領有・航路化）＋負例3件 | `W2-01` 中立2歩通過道路化、`W2-02` 敵領/占領による遮断と飛地化、`W2-03` 奪還再接続、`W2-04` 海解禁航路化＋非領有 |
| `formal/f3_economy_turn.qnt` | `P-06`（1T内同一マス再収穫0）、`P-07`（`incomeLedger` 台帳と `treasury` 増分一致）、`P-11`（決着後凍結）、`P-12`（10T決着＋`weakFair` 時相 `eventually(status == Finished)`）＋回復・経済勝利・D-06負例 | `W3-01` 同T奪還先着0、`W3-02` 先着＋未収穫安定生産、`W3-03` 接続回復 vs 飛地無回復、`W3-04` 経済勝利、`W3-05` 同時経済勝利 `Draw`、`W3-06` 10T VP決着 |
| `formal/f0_mvp_integrated.qnt` | `P-01`〜`P-12` 統合＋`EndPlayerTurn` 8段階順序（`F1`+`F2`+`F3` の 2×4 ヘクス統合） | `W0-01`〜`W0-08`（主要移動・道路接続・遮断・先着/安定・回復・経済勝利・首都陥落・10T VP） |

### 3.1 補足（`M3-A01` 監査対応）

- **`W2-03` の範囲（`S06`）**: 飛び地の再接続は、「元の遮断マス自体の奪還」と「別ルートの新規領有による再接続」の双方を合法な再接続として包含する。前者は `w03ReclaimBlockerTest`、後者は `w03Test` で確認する。
- **引き分け理由の対応（`S05`）**: F3 縮約モデルは `winner = Draw` 時に到達経路（`EconomicVictory` / `VpVictory`）を理由として保持する（`W3-06` の述語 `w06` は勝者を限定せず `Draw` と勝者ありの VP 決着の双方を許容する。現行の保存版・再生成版 ITF は `Draw / VpVictory`（T10・資金 A20/B20）で、`tenTurnsVpDrawTest` / `w06Test` で確かめる。`WinnerA / VpVictory` の別経路は `tenTurnsVpWinTest` / `w06WinTest`）。F3 は首都陥落の機構（`capitalWinner`・`CapitalFall`）を持ち、両首都陥落は `Draw` になるが、通常の単一勢力 `EndPlayerTurn` からは到達しない。統合モデル F0 は `DrawResult`、TS 実装・画面は `Draw` を返す。F3 ITF を TS と直接照合するときは対応表（`docs/glossary.md` 決着節）で読み替える。

---

## 4. タスク構成と担当モデル

1. **`M3-T01a`（Opus 5.5）**: `scripts/itf-strict.mjs` 抽出、`formal/f2_road_supply.qnt`・`formal/witnesses/f2_witnesses.qnt`・`scripts/f2-supply-witness.mjs`・`tests/unit/f2-supply-witness.test.ts`
2. **`M3-T01b`（Opus 5.5）**: `formal/f3_economy_turn.qnt`・`formal/witnesses/f3_witnesses.qnt`・`scripts/f3-economy-witness.mjs`・`tests/unit/f3-economy-witness.test.ts`
3. **`M3-T02a`（Sonnet 5.5）**: `src/core/{types,ruleset,events,map-graph,supply}.ts` + 単体テスト
4. **`M3-T02b`（Opus 5.5）**: `src/core/{economy,victory,validation,resolver,engine}.ts` + 既存テスト整合 + 単体テスト
5. **`M3-T02c`（Sonnet 5.5）**: `tests/unit/core-m3-{rules,ruleset-propagation,property}.test.ts`、`core-purity.test.ts` 更新、`M3-T02-report.md`
6. **`M3-T03`（Opus 5.5）**: `formal/f0_mvp_integrated.qnt`、`formal/witnesses/f0_witnesses.qnt`、`scripts/{f0-mvp-witness,generate-f0-traces,run-m3-quint-suite}.mjs`、`tests/mbt/*` 統合、`docs/handoffs/reports/m3-verification.md`
7. **`M3-T04`（Sonnet 5.5）**: `src/web/` 拡張、`index.html`、`docs/glossary.md`、Web 単体テスト一式
8. **`M3-A01`（Codex GPT-6.2 Sol / GPT-6 Luna）**: 独立監査・是正ループ（`APPROVE` まで）
