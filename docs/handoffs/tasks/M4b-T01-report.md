# M4b-T01 完了報告：形式モデル F5_tech_ranged・Witness 8本・M4b スイート

- 実施日: 2026-11-30
- 担当: Claude Code（Opus 5.5）
- ブランチ: `main`（push はしていない）
- 結果: **完了**。
  - `node scripts/run-m4b-quint-suite.mjs` は **34/34 件が期待どおり**（TLC 全探索6・TLC 負例20・Witness 8、直列で合計 7.4 分）。
  - OS の TMPDIR の `SANY*` は前後とも 1121 件で、**新規 0 件**。
  - `docs/handoffs/reports/m4b-verification.md` を自動生成した。
- 既存 14 本の `.qnt`（M1〜M4a）、`scripts/run-m4a-quint-suite.mjs`、`docs/handoffs/reports/m4a-verification.md` は変えていない。
  - 作業前に記録した `shasum -a 256` と比べて、差分は 0 件。
  - `m4b-verification.md` の SHA-256 表では、14 本が `m4a-verification.md` と「一致」、新規 2 本が `shasum` の値と一致した。
- `npm run typecheck && npm run quint:check && npm test && npm run build` はすべて終了コード 0（vitest 48 ファイル・1576 件。§5 の末尾）。
- `tests/regressions/itf/` は `.gitkeep` のみ。

## 1. 作ったもの・変えたもの

| ファイル | 内容 |
|---|---|
| `formal/f5_tech_ranged.qnt` | 新規。`f5_types`（型・`BOARD_2X6_F5`・`F5_M4B_DEFAULT_CONFIG`・`F5_MODEL_CONFIG`）、`f5_rules`（純粋な規則）、`f5_machine(...)`（観測18変数＋補助3変数。P5-01〜P5-11、時相 `propF5Transitions`・`propF5_P12_EventuallyFinished`、負例用の壊れた遷移13種）、インスタンス7つ（`f5_mbt`・`f5_ranged_combat`・`f5_tech_spread`・`f5_domestic`・`f5_navigation`・`f5_medieval_victory`・`f5_ten_turns`、run テスト計50件） |
| `formal/witnesses/f5_witnesses.qnt` | 新規。W5-01〜W5-08 の否定の不変条件、ガイド付き step（W5-03〜W5-07）、述語の run テスト16件（正例8・負例8）。インスタンス `f5_witnesses_ranged`・`f5_witnesses_tech` |
| `scripts/f5-tech-ranged-witness.mjs` | 新規。独立チェッカー。`itf-strict.mjs` で厳格にデコードし、補助変数は読まない。JS で書き直した全規則の後続を列挙し、観測18項目が完全に一致する操作を1つに決める |
| `scripts/m4b-checks.mjs` | 新規。検査一覧34件、`.qnt` の `f5_machine` の定数を読む `parseF5Instances`、換算表の `renderM4bStepTable` |
| `scripts/run-m4b-quint-suite.mjs` | 新規。`formal-checks.mjs` の `runChecksSerially` で直列実行し、レポートを自動生成する。前後の `SANY*` 数、M4a までのハッシュ照合も行い、どれかが崩れれば終了コード1 |
| `scripts/tlc-trace-to-itf.mjs` | `convertF5TlcTraceToItf`（21変数、strictRecord）を追記。既存の変換器は変えていない |
| `tests/unit/f5-tech-ranged-witness.test.ts`・`tests/unit/helpers/f5-itf-builder.ts` | 新規。§5 |
| `tests/mbt/fixtures/m4b-witnesses/W5-01..08.itf.json` | TLC の最短反例の固定フィクスチャ（スイートが `artifacts/m4b-witnesses` と同期する） |
| `package.json` | `formal:typecheck:f5`・`formal:test:f5`・`formal:simulate:f5`・`quint:verify:m4b` を追加。`quint:check` に f5 の typecheck・test・simulate を連結 |

`scripts/formal-jvm.mjs`・`scripts/formal-checks.mjs` は変えずにそのまま再利用した（`apalache-mc` は使わず、`runWithSessionTmp`＋java 直接起動）。

## 2. モデルの要点

- **盤面 `BOARD_2X6_F5`**（2×6 の odd-r、辺は F4 と同じ）。180 度回転 t → 11 − t で地形ごと自己同型になる。
  - 地形の配置: 0/11 首都（資源）、1/10 丘（初期領）、2/9 山、3/8 遺跡、4/7 森、5/6 海。
  - 陸の道は 0-1-7-8-3-4-10-11 の一本。
  - 山越し距離2のペアは 1↔3（共通の隣接は山2だけ）と 10↔8（山9だけ）。丘 1・10 の部隊は手番開始から丘にいれば +1 で撃てる。
  - 7地形のうち陸の4種（森・丘・資源・遺跡）を残し、平地はなくした（首都を資源にして4組の対称ペアに収めた）。
- **技術**: `techs: PlayerId -> Set[TechId]` と `techFirstUnlockedTurn: TechId -> int`（未設定は0）の2項目を観測項目に加えた。`TechId` は TS と同じ文字列。
- **決定 §9 の反映**:
  - `UnlockTech` は行動枠0で、科学を即時に消費する。中世の前提は先行2系統。世界初解禁ターンを記録する。
  - 戦闘技術の解禁と伝播で、首都が自領かつ防衛施設なしなら防衛施設を自動付与する。中世は即時に `ScienceVictory` で凍結する。
  - 伝播は次の勢力の手番開始（⑧）で、先行3系統だけ、`nextTurn >= T0 + 2` のときに起きる。
  - `AdditionalResearch` は行動枠1＋資金4で、通常 +4／ファンブル +2 を非決定に選ぶ。
  - 長距離攻撃は、戦闘技術・歩く前・距離ちょうど2・会心なし・非進入・通行不変。防衛施設がある目標からだけ反撃があり、致死なら攻撃側は消滅する。
  - 防衛施設の建設には戦闘技術が要る。海は航海技術で進入でき、累計2回の通行で航路になる（非領有・施設不可）。
  - 内政技術は、経済・科学施設の安定生産に +1（接続・飛地とも）。技術 VP は ×5。
- **解釈で決めた点**（TS 側 M4b-T02 で合わせる必要がある）:
  - ① 長距離は海の目標も撃てる（進入しないため航海技術は不要）。近接は撃破時に進入するので、海の目標には航海技術が要る。
  - ② 技術 VP は中世も数える。
  - ③ `seaPassable = true` は航海技術なしで海へ進入できるが、解禁済みの技術には数えない。
- **遷移前後の検査（`propF5Transitions`）**: F4 と同じく、要約に pre* を持たない。
  - 生の前後状態から、手番中・中世の決着・手番終了の3種の遷移を独立に計算し直して比べる（`inTurnOk`・`scienceFinishOk`・`endOk`）。
  - 戦闘は `combatOk` で検査する。攻撃を受けた相手1体と攻撃側1体について、近接（会心の有無）と長距離の結果を期待値で完全一致させる。
  - 致死反撃（近接・長距離）の攻撃側消滅は、P5-08（要約から）と `propF5Transitions`（前後状態から）の両方で検査する（`M4a-A01-S03`・`S05` の教訓を最初から適用）。

## 3. 検証結果（TLC 状態数・深さ・所要）

| ID | 設定 | 結果 | distinct | 深さ | 所要 |
|---|---|---|---:|---:|---|
| f5-tlc-ranged-combat | 2T・A1/B1・戦闘技術・会心 | 成功（allInvariants＋propF5Transitions） | 24,971 | 16 | 16.1秒 |
| f5-tlc-tech-spread | 3T・操作なし・全4技術・A の追加研究 | 成功 | 96,786 | 18 | 24.0秒 |
| f5-tlc-domestic | 2T・A0/A1・内政技術 | 成功 | 4,403 | 15 | 13.0秒 |
| f5-tlc-navigation | 2T・A0/A1・航海技術 | 成功 | 18,702 | 15 | 15.4秒 |
| f5-tlc-medieval-victory | 2T・操作なし・全4技術・追加研究 | 成功 | 71,551 | 16 | 21.7秒 |
| f5-tlc-ten-turns | 10T・戦闘技術の解禁と伝播・要約なし・頭打ち | 成功（＋weakFair の P5-12） | 410 | 24 | 13.0秒 |
| 負例20件 | 下表 | すべて期待どおり違反（終了コード 12／13） | 2〜22,028 | 2〜22 | 各12〜14秒 |
| Witness 8本 | §4 | すべて違反→ITF→独立チェッカー通過 | 11〜4,860 | 4〜9 | 各2〜15秒 |

所要の内訳: 全探索 103 秒、負例 252 秒、Witness 90 秒（合計 445 秒）。

TLC 負例（壊れた遷移 → 拒否した性質。インスタンスはすべて指示書の例に対応）:

| 壊れた遷移 | 拒否した性質 | インスタンス |
|---|---|---|
| stepMedievalNoPrereq（前提不足の中世解禁） | P5-06（12） | f5_medieval_victory |
| stepMedievalNoVictory（中世で決着しない） | P5-06（12）と propF5Transitions（13） | f5_medieval_victory |
| stepSpreadEarly（1ターン後の伝播） | propF5Transitions | f5_tech_spread |
| stepRangedNoTech（未解禁の長距離） | P5-07 と propF5Transitions | f5_ranged_combat |
| stepDefenseNoTech（未解禁の防衛施設建設） | P5-07 と propF5Transitions | f5_ranged_combat |
| stepRangedAfterMove（移動後の長距離） | P5-07 と propF5Transitions | f5_ranged_combat |
| stepRangedAnyRange（距離1・3への長距離） | P5-07 | f5_ranged_combat |
| stepSeaNoNavigation（未解禁の海進入） | P5-10 | f5_navigation |
| stepRangedCounterAlways（防衛施設なしの長距離反撃） | P5-08 と propF5Transitions | f5_ranged_combat |
| stepRangedSurviveLethal（致死の長距離反撃で攻撃側 HP 残存） | P5-08 と propF5Transitions | f5_ranged_combat |
| stepMeleeSurviveLethal（致死の近接反撃で攻撃側 HP 残存） | P5-08 と propF5Transitions | f5_ranged_combat |
| stepThawFinished（決着後の状態変更） | P5-11 | f5_domestic |
| stepStallAtLimit（10T で終わらない） | weakFair 時相 P5-12 | f5_ten_turns |

**モデルと JS 規則の突き合わせ**: `quint run --mbt` で 600 本・36,000 ステップのトレースを作った（`f5_mbt`・`f5_ranged_combat`・`f5_tech_spread`・`f5_navigation` 各150本、シード 20261130、60ステップ）。
JS チェッカーはその全ステップを規則どおりと分類した。分類の内訳は、解禁 1,416（中世 123）、追加研究 627（ファンブル 311）、建設 626、徴兵 336、移動 1,071、近接 14、長距離 31、手番終了 2,745、決着後 29,134。

## 4. Witness 8本（TLC 最短反例、`-workers 1`）

| Witness | インスタンス／step | 反例の長さ | 内容（TLC が見つけた最短経路） |
|---|---|---:|---|
| W5-01 | ranged（step そのまま） | 5 | A1 が 1→7→8 へ進む。B が戦闘技術を解禁し、首都11に防衛施設が付く。丘10の B1 が山9越しに 8 を撃つ（3） |
| W5-02 | ranged（step そのまま） | 8 | 両者が戦闘技術を解禁し、B1 が 10 に防衛施設を建てる。8 の A1 が山越しに 10 を撃つ。先制1・反撃2で双方被弾 |
| W5-03 | tech／stepW03 | 4 | A が航海を解禁し、A0 が 0→6→7、A1 が 1→6 へ進む。海6が通行2で航路になる |
| W5-04 | tech／stepW04 | 6 | 首都0に科学施設を建て、内政を解禁する。次の手番に 1 へ経済施設を建てる。手番終了で両施設に +1 |
| W5-05 | tech／stepW05 | 6 | A が T1 に戦闘技術を解禁する。T3 の B の手番開始で伝播し、B の首都11に防衛施設が付く |
| W5-06 | tech／stepW06 | 3 | A の追加研究（+4）の後、B の追加研究でファンブル（+2）が起きる |
| W5-07 | tech／stepW07 | 7 | 戦闘・追加研究・航海の後、T2 に追加研究をして中世を解禁し、即時に ScienceVictory |
| W5-08 | ranged（step そのまま） | 8 | B が建設と長距離を拒否される状態（B1 が丘10・A1 が 8）を通る。解禁して撃ち、T2 に 10 へ防衛施設を建てる |

単体テストでは、指示書どおりの別経路（A 側の W5-08 など）もチェッカーが受理することを確かめている。

## 5. 追加テスト（TDD: Red → Green）

Red は実装前に確認した。テストとヘルパーを先に書き、`npx vitest run tests/unit/f5-tech-ranged-witness.test.ts` を実行した。`scripts/f5-tech-ranged-witness.mjs` が未作成のため、テスト0件で失敗した。
その後に実装して Green にした。フィクスチャ8件のテストは、スイートで TLC がフィクスチャを生成するまで失敗のままで、生成後に通った。

- `tests/unit/f5-tech-ranged-witness.test.ts`（73件）
  - 一覧と設定:
    - witnessListTest・variableSetTest・boardTest（回転対称・山・海）・unknownWitnessTest・initialStateTest
    - instanceMatchesModelTest（チェッカーの設定と `.qnt` の PLOTTABLE などの定数の一致）
  - 遷移の分類: classifyRangedTest・classifyCounterTest・classifyTechTest（追加研究・伝播・中世）・classifyDomesticTest・classifyNavigationTest
  - 正例: positiveTest（W5-01〜08）・alternativeW08Test・auxiliaryIgnoredTest・mbtKeysAllowedTest
  - 負例 negativeTest 14件:
    - W5-01: 解禁のみ、山越しでない距離2
    - W5-02: 防衛なし、被弾前
    - W5-03: 海1回
    - W5-04: 内政なし、経済のみ
    - W5-05: 2ターン未満、航海の伝播
    - W5-06: 通常のみ、ファンブルのみ
    - W5-07: 2系統のみ
    - W5-08: 先に解禁、防衛建設前
  - 偽造:
    - 長距離: rangedCritTest・rangedEnterTest・rangedTrafficTest・counterWithoutDefenseTest・rangedNoTechTest
    - 致死反撃: surviveLethalRangedCounterTest・surviveLethalMeleeCounterTest
    - 技術・研究・内政: spreadEarlyTest・medievalSpreadTest・medievalNoPrereqTest・researchSlotTest・domesticBonusMissingTest・capitalDefenseMissingTest
    - 状態の整合: seaWithoutNavigationTest・firstUnlockForgedTest・unknownTechTest
    - ITF として不正: duplicateKeyTest・missingVariableTest・extraFieldTest・unknownTagTest・initialStateForgedTest
  - TLC フィクスチャ: fixtureTest（W5-01〜08）
  - 生テキスト: rawTextAcceptTest・rawDuplicateTurnTest
  - 変換器: convertRejectsUnknownVarTest
  - スイート一覧・レポート:
    - suiteListTest・suiteWitnessTest・suiteNegativeTest
    - suiteLethalCounterTest（近接・長距離の致死反撃を P5-08 と時相の両方で検出）
    - stepTableTest（換算表の「部隊（操作できる）」と `.qnt` の PLOTTABLE 数の一致）
- Quint の run テスト（`npm run formal:test:f5`）
  - `f5_mbt` 36件:
    - 盤面・規則: boardTest・rulesTest・initialTest
    - 解禁: unlockCombatTest・unlockTwiceFailsTest・unlockNoScienceFailsTest・medievalPrereqFailsTest・medievalVictoryTest
    - 防衛施設: defenseNeedsCombatTest・defenseAfterCombatTest
    - 追加研究: researchTest・researchFumbleTest
    - 長距離: rangedTest・rangedNoTechFailsTest・rangedAfterMoveFailsTest・rangedAdjacentFailsTest・rangedCounterTest・lethalRangedCounterTest
    - 航海・内政・伝播: navigationTest・seaRouteTest・domesticTest・spreadTest・spreadEarlyReachesTest
    - 近接・決着: lethalMeleeCounterTest・turnLimitDrawTest
    - 負例11件: lethalRangedCounterSurvivesIsRejectedTest・counterWithoutDefenseIsRejectedTest・rangedNoTechIsRejectedTest・rangedAfterMoveIsRejectedTest・rangedAdjacentIsRejectedTest・defenseNoTechIsRejectedTest・seaNoNavigationIsRejectedTest・medievalNoPrereqIsRejectedTest・medievalNoVictoryIsRejectedTest・lethalMeleeCounterSurvivesIsRejectedTest・thawIsRejectedTest
  - その他のインスタンス:
    - `f5_ranged_combat` 2件（lethalRangedCounterTest・turnLimitTest）
    - `f5_tech_spread` 2件（spreadBothWaysTest・vpWithTechsTest）
    - `f5_domestic` 1件（domesticTest）
    - `f5_navigation` 2件（seaRouteTest・seaBeforeNavigationFailsTest）
    - `f5_medieval_victory` 1件（medievalVictoryTest）
    - `f5_ten_turns` 6件（initialTest・tenTurnsDrawTest・tenTurnsSpreadTest・notBeforeBTest・unplottableTest・stallTest）
  - Witness 16件: w01〜w08 の正例と負例（`f5_witnesses_ranged` 6件・`f5_witnesses_tech` 10件）

全体ゲート（2026-11-30 実行）: `npm run typecheck`・`npm run quint:check`・`npm test`・`npm run build` はすべて終了コード 0。

## 6. 換算表（F5_MODEL_CONFIG と M4b 既定値・TS の RuleConfig）

閾値の個数・比率・前提数・遅延・威力は既定値のまま。縮めたのは、F4_MODEL_CONFIG と同じ5項目と、初期科学・技術コストだけである。

| F5Config のキー | RuleConfig のキー | M4b 既定値（DEFAULT_RULE_CONFIG） | F5_MODEL_CONFIG |
|---|---|---:|---:|
| slotsPerTurn / slotThresholds | slotsPerTurn / treasurySlotThresholds | 3 / [12, 24] | 3 / **{6, 12}** |
| initialTreasury / initialScience | initialTreasury / initialScience | 0 / 0 | **4 / 3** |
| ecoCost / sciCost / defCost | economicFacilityCost / scienceFacilityCost / defenseFacilityCost | 6 / 6 / 6 | **4 / 4 / 4** |
| recruitCost | recruitCost | 8 | **4** |
| economicTiles / economicTreasury | economicVictoryTiles / economicVictoryTreasury | 8 / 36 | **5 / 20** |
| combatTechCost / navigationTechCost / domesticTechCost | 同名 | 6 / 6 / 6 | **3 / 3 / 3** |
| medievalTechCost | medievalTechCost | 10 | **5**（6:10 = 3:5 を保つ） |
| medievalRequiredTechs | medievalRequiredTechs | 2 | 2 |
| techSpreadDelayTurns | techSpreadDelayTurns | 2 | 2 |
| domesticFacilityBonus | domesticFacilityBonus | 1 | 1 |
| additionalResearchCost / SuccessScience / FumbleScience | 同名 | 4 / 4 / 2 | 4 / 4 / 2（2:1） |
| （researchFumbleRatePercent） | researchFumbleRatePercent | 15 | モデルは ALLOW_FUMBLE で両方を非決定に網羅 |
| rangedAttackPower / rangedCounterPower | 同名 | 2 / 2 | 2 / 2 |
| vpPerTech | vpPerTech | 5 | 5 |
| techEnabled / defenseRequiresCombatTech / rangedRequiresCombatTech | 同名 | true / true / true | true / true / true |
| seaPassable | （確認用トグル） | false | false |
| その他（収入・地形バフ・会心・資源・遺跡・施設産出・不発・VP 配点） | M4a と同じ | M4a 既定値 | 同じ |

- **ステップ換算**: 1 Quint ステップは1操作（解禁は行動枠0、追加研究は行動枠1）。
- **`--max-steps` とターン数**: `formal:simulate:f5` の対応は次のとおり。
  - `f5_mbt` の `--max-steps=50` は、1ゲームターン2〜32操作に対して 3T で決着する。決着後は無変化の自己ループになる。
  - `f5_ten_turns` の `--max-steps=60` は、1ゲームターン 2〜4 操作で 10T・20手番を必ず含む。
- インスタンスごとの全表は `m4b-verification.md` の換算表にある。この表は `.qnt` から自動生成している。

## 7. ADR-M4b-01（全探索の分割）— 追記が必要な判断

実測に基づいて決めた（`decision-log.md` への転記が必要。本タスクでは計画書・決定ログは編集していない）。

- **見送ったインスタンス**（10 分以内には収まるが、合計の目安 5〜8 分を超えるため採らなかった。いずれも待ち行列0で完走した値）:

  | インスタンス | distinct | 所要 |
  |---|---:|---|
  | 両勢力の追加研究つき 3T の `f5_tech_spread` | 2,278,129 | 6.7 分 |
  | 3T・A1/B1 の長距離戦 | 1,247,975 | 4.1 分 |
  | B1 も操作し両勢力が航海を解禁できる 2T | 1,117,777 | 4.3 分 |

  2T・4部隊（A0/A1/B0/B1）の長距離戦は 10 分で収束しなかった。
- **決定**: ADR-M4a-01 と同じく目的別に6分割する。`f5_mbt`（3T・全部隊・全操作）は MBT とシミュレーション専用にする。
- **Witness**: 長距離系（W5-01・02・08）はガイドなしで 2〜15 秒で見つかった。技術系（W5-03〜07）は解禁・追加研究・手番終了・移動・建設だけに値域を絞ったガイド付き step を使った（step の部分関係）。
- **未網羅として残る範囲**: 次の組み合わせは全探索していない。f5_mbt のシミュレーションと M4b-T03 の MBT 照合で補う。
  - 3T 以上・3部隊以上の長距離戦
  - 戦闘と内政・航海・追加研究の同時発生
  - 徴兵と技術の同時発生
  - B 側の航海
  - 10T の盤上操作

## 8. 制約・次回確認すること

- 中世は解禁と同時に決着するので、中世の伝播は構造上起きない。
  - P5-06 が「中世を持つのは勝者だけ」を、`propF5Transitions` が「伝播は先行3系統だけ」を検査する。
  - W5-08 は「中世の非伝播」ではなく、指示書の代替案「未解禁時の拒否境界」で定義した（拒否状態はチェッカーが後続の列挙で確かめる）。
- `quint run --mbt` の 600 本では、近接 14 回・長距離 31 回と、戦闘の出現が少ない。M4b-T03 では、戦闘の照合を Witness と別シードのトレースで補うのがよい。
- §2 の解釈①〜③（海の目標への長距離、技術 VP に中世を含める、seaPassable の扱い）は、M4b-T02 の TS 実装でそろえる必要がある。
- Apalache の有界 SMT 検査は対象外（BFS の foldl を含むため。ADR-M3-01）。Apalache と TLC は `formal-checks.mjs` の直列手順でだけ動かした。
  - 状態数の見積もりの probe もすべて1本ずつ直列に流し、TLC と Apalache は同時に起動していない。

## 9. 作業メモ（ペインと改善）

- **ペイン**: 時相性質で前後状態を pure def に渡す設計にしたところ、Quint の effect 検査に阻まれた。`next(…)` の値（Temporal）に対しては、レコードの項目参照・レコードやタプルの組み立てができない。さらに、Temporal の値で絞った集合の要素をキーにした項目参照もできない。
  - **改善**: 小さな .qnt で切り分けた。遷移後の値は、観測項目そのもの（`==` だけ）と、項目を取り出した写像（hp・施設など）の別々の引数で受け取ることにした。集合は ID の全体から取り、遷移後の値は条件にだけ使う形にした。次に時相性質を書くときもこの形にする。
- **ペイン**: 最初の `f5_tech_spread`（両勢力の追加研究）が 6.7 分かかった。
  - **改善**: 一時モジュールを `artifacts/probe-m4b/` に置き、目的外の自由度（B の研究）を外して 25 秒にした。F4 の作業メモにある方法がそのまま効いた。
- **ペイン**: `SANY*` 監視の待ち合わせに `pgrep -f probe.mjs` を使ったところ、監視ループ自身のコマンド行に一致して終わらなかった。
  - **改善**: 自分のプロセスを手で止めた。次回は待ち合わせの対象を、出力ファイルの完了行で判定する。
