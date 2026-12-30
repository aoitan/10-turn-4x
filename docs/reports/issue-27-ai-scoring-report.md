# Issue #27 AI の採点式を一本化するか（M17-D01）

## 結論

**旧式残置**。汎用評価経路のミラー A席スコアが 59.5%（95%CI [52.7, 66.3]）で、採択基準の 45.0〜55.0% に入らなかった。

ただしこの不合格は経路の差ではない。旧式経路のミラーも 61.0%（[54.2, 67.8]）で、同じく帯の外にある。直接対決は 49.5%（席交換ペア平均の95%CI [43.5, 55.5]、100組）で、両経路の強さに差は検出されなかった。A席の偏りについては、noisy-heuristic ミラーでは両経路とも A席優勢（legacy 61.0% / generic 59.5%）だったが、heuristic ミラーでは A席 37.5% / 40.0% で逆向きであり、偏りの原因は #7 で切り分ける。基準どおり旧式を残し、代わりに攻撃修飾の漏れを自動で検出するテストを足した（後述）。

## 前提

| 項目 | 値 |
|---|---|
| 基点コミット | `22a9a60`（ブランチ `autonomous/issues-2026-12-27`） |
| 情報前提 | `observation_only_fog_on`（霧あり・観測射影 `buildAiDecisionContext` のみ） |
| 島 | `astral_sanctuary`・`classic_mediterranean`（拡張効果なし＝旧式経路の対象） |
| 文明 | 両席とも無印（`astral_none` / `none`）、能力なし |
| AI | `balanced`。heuristic（決定論）と noisy-heuristic（上位5手・温度0.25、`playSimMatch` と同じ単一ストリーム `seed ^ 0x9e3779b9`） |
| 局数 | heuristic ミラー 40局×2案、noisy ミラー 200局×2案、直接対決 200局（100 seed × 2席）。いずれも1島あたり |
| シード | heuristic `20400000`〜`20400039`、noisy ミラー `20401000`〜`20401199`、直接対決 `20402000`〜`20402099`（既存の M10 `20261400` 帯・M14 帯・naval `20261220` 帯とは重ならない新しい帯） |
| 予備実験 | `--pilot`（10 / 20 / 20局）で傾向を確かめてから本計測した。予備実験では直接対決が 45.0%（N=20） |

`astral_sanctuary` は `classic_mediterranean` の表現だけを差し替えた島で、数値・盤面・初期配置が同じになるように作られている（`src/core/islands/astral-sanctuary.ts`）。そのため2島の結果は1局単位まで同じになった。独立した標本は実質1島分しかない。

### 2案の作り方

`ai.ts` にフラグは入れていない。AI へ渡す観測コンテキストを、計測スクリプトの中で差し替えて2案を作った。

- **legacy（旧式経路）**: `ctx.ruleset` を渡さない。`buildView` の `ruleset` が `null` になり、M10 の評価式で採点する。
- **generic（汎用評価経路）**: `ctx.ruleset` に、誰も装備しない「探針」文明を1つ足す。探針は非標準の効果を1つ持つので、`hasExtendedScoringEffects` が `true` を返す。`civilizationIds` には出てこないため、効果の解決には使われない。

`--verify` で、比べ方そのものが正しいことを確かめた（100 seed、noisy-heuristic）。

| 確認項目 | astral_sanctuary | classic_mediterranean |
|---|---|---|
| `hasExtendedScoringEffects`（既定 / 探針あり） | false / true | false / true |
| 自前の対局ループの棋譜が `playSimMatch` と一致 | 100/100 | 100/100 |
| legacy（`ruleset` 省略）の棋譜が現行の既定（`ruleset` あり→互換経路）と一致 | 100/100 | 100/100 |
| generic の棋譜が既定と一致（違いが出ていることの確認） | 1/100 | 1/100 |

## 比較表

### 1. heuristic(balanced) ミラー N=40：判断一致率

判断一致率は、片方の案が実際にたどった局面で、毎回もう一方の案にも手を選ばせて一致した割合。

| 島 | 判断一致率（legacy の局面） | 判断一致率（generic の局面） | 最終結果一致率（勝者・決着理由） | 全手一致局 | A席スコア legacy / generic |
|---|---|---|---|---|---|
| astral_sanctuary | 96.7%（5130判断） | 97.0%（3456判断） | 27.5% | 0/40 | 37.5% / 40.0% |
| classic_mediterranean | 96.7%（5130判断） | 97.0%（3456判断） | 27.5% | 0/40 | 37.5% / 40.0% |

1手ごとには97%近く一致している。それでも1局全体が同じになった局は1つもなく、最終結果も3割弱しか一致しない。小さな採点差でも、積み重なると局の流れが変わる。

### 2. noisy-heuristic(balanced) ミラー N=200

決着内訳の並びは 首都陥落 / 科学 / 経済 / VP / 引分。

| 島 | 案 | A席スコア | 95%CI | 決着内訳 | 平均ターン | 強制終了局 |
|---|---|---|---|---|---|---|
| astral_sanctuary | legacy | 61.0% | [54.2, 67.8] | 40 / 102 / 41 / 17 / 0 | 8.38 | 0 |
| astral_sanctuary | generic | 59.5% | [52.7, 66.3] | 51 / 101 / 35 / 13 / 0 | 8.13 | 0 |
| classic_mediterranean | legacy | 61.0% | [54.2, 67.8] | 40 / 102 / 41 / 17 / 0 | 8.38 | 0 |
| classic_mediterranean | generic | 59.5% | [52.7, 66.3] | 51 / 101 / 35 / 13 / 0 | 8.13 | 0 |

generic のほうが首都陥落が多く（40→51局）、決着が早い（8.38→8.13ターン）。戦闘をより正確に見積もるぶん、攻めが通りやすいと考えられる（推測であり、検証はしていない）。決着の種類数（5%以上を占めるもの）はどちらも4種類。

### 3. 直接対決（generic vs legacy、noisy-heuristic、席交換）N=200

95%CI は同一シードの席交換ペア（2局）の平均を1標本とした100組で計算した（本命）。独立200局として計算した参考値も併記する。

| 島 | generic 勝率 | generic スコア | 95%CI（席交換ペア平均） | 95%CI（独立200局・参考） | generic の勝ち（A席/B席） | 決着内訳 | 平均ターン |
|---|---|---|---|---|---|---|---|
| astral_sanctuary | 49.5% | 49.5% | [43.5, 55.5] | [42.6, 56.4] | 54/45 | 30 / 110 / 49 / 11 / 0 | 8.58 |
| classic_mediterranean | 49.5% | 49.5% | [43.5, 55.5] | [42.6, 56.4] | 54/45 | 30 / 110 / 49 / 11 / 0 | 8.58 |

## 採択基準と判定

| 基準（両島で満たすこと） | 結果 | 判定 |
|---|---|---|
| generic の noisy ミラーで A席スコアが 45.0〜55.0% | 59.5% | **FAIL** |
| 決着内訳の多様性が大きく劣化しない（5%以上を占める決着の種類数が legacy 以上で、最大占有率の増加が 15pt 以下） | 4種類 ≥ 4種類、50.5% ≤ 66.0% | PASS |
| 直接対決で generic のスコアが 47.0% 以上 | 49.5% | PASS |

**採択: 旧式残置**。理由：汎用評価経路のミラー A席スコアが 59.5% で、45〜55% の帯に入らなかった。旧式も 61.0% で、帯から外れるのは両経路に共通する。原因の断定はしない（noisy-heuristic ミラーでは両経路とも A席優勢（legacy 61.0% / generic 59.5%）だったが、heuristic ミラーでは A席 37.5% / 40.0% で逆向きであり、偏りの原因は #7 で切り分ける）。

## 旧式残置に伴う対応

- `tests/unit/core-ai-scoring-parity.test.ts` を追加した。攻撃修飾を1つずつ効かせた16のシナリオ（近接8・射撃8）× 2島で、エンジンが実際に与える先制ダメージ（クリティカルなし）を正解にする。各経路の AI について「HP がちょうどそのダメージなら撃破」「1多ければ撃破しない」と判断するかを確かめる。
  - 対象の修飾: 丘（`hillAttackBonus`、`CombatAtkMod` stationedHill）、森（`forestDefenseReduction`、`CombatDefMod`）、防衛施設（`defenseFacilityReduction`）、戦支度（`warPrepAttackBonus`）、鉄（`CombatAtkMod` melee_all・接続領）、森裂き（`IgnoreTerrainDefense`。能力を装備すると汎用経路へ切り替わることも合わせて確認）、全部の組み合わせ。
  - 能力装備時の経路: 近接・射撃の森裂きで、能力装備だけで汎用経路に切り替わること（`hasExtendedScoringEffects` は false のまま）と、`ruleset` を省いた旧式採点では森裂きが効かず見積もりが1ずれることを確かめる。
  - 接続領由来の防御修飾: `spore_veins` の甲殻菌床（`CombatDefMod` +1、`connectedEmpire`）を近接・射撃で確かめる。旧式採点は取りこぼす対照も置く。未領有の資源マスの `StepMove` 採点が経路で変わること（`islandTileOwnershipValue`）も確かめる。
  - 網羅の検査: 先制に効く効果種（`STATIC_MODIFIER_KINDS` のうち `CombatAtkMod`・`CombatDefMod`・`IgnoreTerrainDefense`）と、戦闘の設定値4つが、シナリオ表のどこかで扱われていることを確かめる。
  - 検出力: 旧式の近接採点から `warPrepOf(unit)` を一時的に外す改変を試すと、4件が FAIL した（#5 で実際に起きた漏れを再現）。改変はすぐ元に戻した。
- 一時的な実験用の分岐やフラグは、`src/` に入れていない（2案は計測スクリプトの中だけで作る）。`ai.ts` は変更していない。

## 残る制約・次回確認すること

- 2島は数値が同じなので、独立した標本は1島分しかない。拡張効果を持たない別の盤面ができたら、同じスクリプトで確かめ直す。
- ミラーの A席の偏り（約60%）は両経路に共通している。noisy ミラーでは両経路とも約60%、heuristic ミラーでは 37.5% / 40.0% と向きが逆で、原因（島・席・ノイズ方針のどれか）は未特定。#7 で切り分ける。
- #7 以降の計測で汎用経路にだけ入る評価項目（例: 取得タイルの効果価値 `islandTileOwnershipValue`）を変えた場合、旧式経路の島では効かない。これは採点の評価項目の差であって、戦闘の見積もりの差ではない。今回のテストで検出できるのは戦闘の見積もりだけ。

## 再現コマンド

```bash
# 比べ方の確認（経路の切り替え・旧式の再現・自前ループの一致）
node scripts/balance-research/issue27-ai-scoring-ab.ts --verify --seeds 100
# 予備実験
node scripts/balance-research/issue27-ai-scoring-ab.ts --pilot
# 本計測（結果を results/ に書き出す。約10秒）
node scripts/balance-research/issue27-ai-scoring-ab.ts --out scripts/balance-research/results/issue27-ai-scoring-ab.md
# 攻撃修飾の自動検出テスト
npx vitest run tests/unit/core-ai-scoring-parity.test.ts
```
