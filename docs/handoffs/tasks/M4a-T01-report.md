# M4a-T01 完了報告：形式モデル F4_domestic_combat・Witness 8本・M4a スイート

- 実施日: 2026-11-29
- 担当: Claude Code（Opus 5.5）
- ブランチ: `main`（push はしていない）
- 結果: **完了**。`node scripts/run-m4a-quint-suite.mjs` は **22/22 件が期待どおり**（TLC 全探索4・TLC 負例10・Witness 8、直列で5分46秒）。
  `docs/handoffs/reports/m4a-verification.md` を自動生成した。`npm run typecheck`・`npm run quint:check`・`npm test`（vitest 39ファイル・1121件）はすべて終了コード0。
- 既存の M1〜M3 の `.qnt` は変えていない（`m4a-verification.md` と `m3-verification.md` の SHA-256 表は、F4 の2ファイルを除いて一致する）。

## 1. 作ったもの・変えたもの

| ファイル | 内容 |
|---|---|
| `formal/f4_domestic_combat.qnt` | 新規。`f4_types`（型・`BOARD_2X6_F4`・`F4_M4A_DEFAULT_CONFIG`・`F4_MODEL_CONFIG`）、`f4_rules`（純粋な規則）、`f4_machine(...)`（観測16変数＋補助3変数。P4-01〜P4-12、時相 `propF4Transitions`・`propF4_P12_EventuallyFinished`、負例用の壊れた遷移8種）、インスタンス `f4_mbt`・`f4_main`・`f4_two_turns`・`f4_recruit`・`f4_ten_turns`（run テスト 計32件） |
| `formal/witnesses/f4_witnesses.qnt` | 新規。W4-01〜W4-08 の否定の不変条件、ガイド付き step、述語の run テスト16件（正例8・負例8）。インスタンス `f4_witnesses_main`・`f4_witnesses_facility`・`f4_witnesses_crit` |
| `scripts/f4-domestic-witness.mjs` | 新規。独立チェッカー。`scripts/itf-strict.mjs` で厳格にデコードし、補助変数は読まない。JS で書き直した全規則の後続を列挙し、観測16項目が完全に一致する操作を1つに決める |
| `scripts/m4a-checks.mjs` | 新規。検査一覧22件 |
| `scripts/run-m4a-quint-suite.mjs` | 新規。`formal-checks.mjs` の `runChecksSerially` で直列実行し、レポートを自動生成する |
| `scripts/tlc-trace-to-itf.mjs` | `convertF4TlcTraceToItf`（19変数、strictRecord）を追記。既存の変換器は変えていない |
| `scripts/formal-checks.mjs` | Witness に任意の `step` を追加（後方互換。指定がなければ従来どおり。TLA+ 変換のキャッシュキーに step を含める） |
| `tests/unit/f4-domestic-witness.test.ts`・`tests/unit/helpers/f4-itf-builder.ts` | 新規。§5 |
| `tests/mbt/fixtures/m4a-witnesses/W4-01..08.itf.json` | TLC の最短反例の固定フィクスチャ（スイートが `artifacts/m4a-witnesses` と同期する） |
| `package.json` | `formal:typecheck:f4`・`formal:test:f4`・`formal:simulate:f4`・`quint:verify:m4a` を追加。`quint:check` に f4 の typecheck・test・simulate を連結 |

## 2. モデルの要点

- **盤面 `BOARD_2X6_F4`**（2×6 の odd-r、12マス）。180 度回転 t → 11 − t で辺と地形ごと自己同型になる。
  地形は、首都0/11が平地、1/10が資源（初期領）、2/9が丘、3/8が遺跡、4/7が森、5/6が海。
  run テスト `boardTest` で次を確かめた: 隣接表と odd-r の一致、回転対称、陸に5種の地形がそろうこと。
  A 首都0の陸の隣接は1だけなので、A0 が0、A1 が1にいると徴兵の候補が埋まる（W4-05 は1ステップで不発になる）。
- **部隊**: A0・A1・B0・B1 に予備の A2・B2 を加える（1陣営3体）。`deployed` で未配置と撃破済みを区別する。撃破数は「盤上に出たことがあり倒された相手の部隊数」とした。
- **決定 §8 の反映**:
  - 丘のボーナスは `pos == stationedAtTurnStart` のときだけ先制に乗る。森と防衛施設は先制だけを軽減し、最低ダメージは 1。反撃は常に ATK。
  - 会心は `ALLOW_CRIT` のとき先制だけに非決定で選ぶ。
  - 建設は D-08 の条件をすべて満たすときだけで、費用は即時に引く。同カテゴリは1マス1基まで、異種なら重ね置きできる。
  - 防衛施設だけが手番終了時の領有確定で破壊され、経済・科学の施設は占領側に残る。
  - 先着の収入は地形の基礎産出だけで、施設の産出は含めない（C-03）。遺跡は未探索のときだけ1回探索される。
  - 首都の科学は、接続中かつ未収穫のときだけ生じる。
  - 徴兵は首都を優先し、次いで最小 ID のマスに出す。出した部隊は newlyRecruited で移動力0・行動済みとし、次の自手番の開始で解除する。不発は行動枠1だけを使い、徴兵費は引かずに +2/+2 を足す。
  - 行動枠の上限 `maxSlotsThisTurn` は手番開始時の所持金で決めて、手番中は固定する（Turn 1 の A は初期資金で決める）。
  - VP に施設×3・科学×1・遺跡×3 を加えた。
- **MBT 対応（M4a-T03 向け）**: `quint run --mbt` の `mbt::actionTaken` は操作の種別（StepMove・MeleeAttack・BuildFacility・Recruit・EndPlayerTurn・stayFinished）を記録する。`mbt::nondetPicks` は引数（`id`・`dst`・`target`・`crit`・`kind`）を記録する。
  精算と徴兵の出現マスは決定的に決まり、nondet は計算の一時値の単一要素集合だけ。
  `f4_mbt` で50本（シード20261129・40ステップ）を生成でき、全本が決着した。
  JS チェッカーはそのうち2000ステップを全て規則どおりと分類した。さらに `f4_main`・`f4_two_turns`・`f4_recruit` の各200本・計18,000ステップも全て分類した（モデルと JS の独立な規則の突き合わせ）。
- **要約（`lastAction`）に遷移前の写し（pre*）を持たない**。代わりに、遷移前後の比較はすべて時相 `propF4Transitions` が生の前後状態から検査する。
  比較の対象: 手番中の領有・収穫・遺跡・行動枠上限の不変、建設の歩く前条件と即時の費用、徴兵の出現マス・費用・newlyRecruited、不発の候補なし・費用の不消費・小ボーナス、手番終了の精算、次の手番の行動枠上限、決着後の凍結。
  先制ダメージ式だけは、攻撃前の最小限の値（`preAttacker`・`preDefenderHp`・`preTargetDefense`）を要約に残し、P4-08 が計算し直して比べる。

## 3. 検証結果（状態数・深さ・所要）

| ID | 設定 | 結果 | distinct | 深さ | 所要 |
|---|---|---|---:|---:|---|
| f4-tlc-main | 1T・全6部隊・徴兵 A/B・会心 | 成功（allInvariants＋propF4Transitions） | 85,116 | 14 | 50.6秒 |
| f4-tlc-two-turns | 2T・A1/B1・会心 | 成功 | 77,769 | 14 | 42.3秒 |
| f4-tlc-recruit | 2T・A1/A2・A の徴兵 | 成功 | 33,751 | 17 | 30.8秒 |
| f4-tlc-ten-turns | 10T・操作なし・要約なし・頭打ち | 成功（＋weakFair の P4-12） | 22 | 22 | 7.8秒 |
| 負例10件 | 下表 | すべて期待どおり違反 | 20〜20,483 | 4〜20 | 各7〜15秒 |
| Witness 8本 | §4 | すべて違反→ITF→独立チェッカー通過 | 10〜59,101 | 2〜17 | 各9〜24秒 |

TLC 負例（壊れた遷移 → 拒否した性質）:

| 壊れた遷移 | 拒否した性質 | インスタンス |
|---|---|---|
| stepBuildAfterMove（移動後建設） | P4-07（終了コード12）と propF4Transitions（13）の両方 | f4_main |
| stepKeepDefenseOnCapture（占領後も防衛施設が残る） | propF4Transitions | f4_two_turns |
| stepDoubleRuins（遺跡の探索ボーナス再発動） | P4-10 | f4_two_turns |
| stepRecruitActsSameTurn（徴兵した手番に行動） | P4-02 と propF4Transitions の両方 | 前者は f4_main、後者は f4_recruit |
| stepSlotsFollowTreasury（手番中の行動枠上限の再計算） | propF4Transitions | f4_main |
| stepCritOnCounter（反撃に会心） | P4-08 | f4_main |
| stepThawFinished（決着後の状態変更） | P4-11 | f4_main |
| stepStallAtLimit（10T で終わらない） | weakFair 時相 P4-12 | f4_ten_turns |

## 4. Witness 8本（TLC 最短反例、`-workers 1`）

| Witness | インスタンス／step | 反例の長さ | 内容 |
|---|---|---:|---|
| W4-01 | main／stepW01 | 10 | A1 が丘2、A0 が森7へ入る。手番開始から丘にいる A1 が8を攻撃し、3ダメージ（+1）。B1 が森の A0 を攻撃し、1ダメージ（-1） |
| W4-02 | facility／stepW02 | 16 | 森7に防衛を建てる。B1 の先制は 2 − 1 − 1 = 0 が 1 に切り上がる。その後、経済施設を追加し、A1 が明け渡し、B1 が占領する。防衛だけが壊れ、経済は残る |
| W4-03 | main／stepW03 | 5 | 首都0に経済と科学を移動前に重ねて建て、手番終了の安定生産で資金と科学の両方を得る |
| W4-04 | main／stepW04 | 5 | A1 が1を空けると首都隣接の接続自国陸1に A2 が出る。A2 は同じ手番には動かず、次の A 手番に 1→7 へ動く |
| W4-05 | main（step そのまま） | 1 | 初手で不発。資金 4→6、科学 0→2、行動枠 3→2 |
| W4-06 | main／stepW06 | 3 | 不発で資金6になり閾値を越えても上限は3のまま。次の A 手番は資金12で上限5 |
| W4-07 | main／stepW07 | 9 | 資源1が科学を生む。A1 が遺跡3を探索し、のちに B1 が3を領有するが探索ボーナスは再発動しない |
| W4-08 | crit（step そのまま） | 5 | 先制で会心が出て3ダメージ、反撃は2のまま |

ガイド付き step（`stepW01` など）は、機械の action をそのまま並べ、nondet の値域だけを絞った遷移関係である。step の部分関係なので、反例は元のモデルでも到達可能である。
JS チェッカーは、全部隊・全操作の後続と照合して各ステップを確かめる。

## 5. 追加テスト（TDD: Red → Green）

Red は実装前に確認した。`npx vitest run tests/unit/f4-domestic-witness.test.ts` は `scripts/f4-domestic-witness.mjs` が未作成のためテスト0件で失敗した。`quint typecheck formal/witnesses/f4_witnesses.qnt` も参照先の F4 モデルがないため失敗した。その後に実装して Green にした。

- `tests/unit/f4-domestic-witness.test.ts`（60件）
  - 一覧と設定: witnessListTest・variableSetTest・boardTest（回転対称と7地形）・unknownWitnessTest・initialStateTest
  - 遷移の分類: classifyCombatTest（丘 +1 で3・森 -1 で1）・classifyDomesticTest（建設・徴兵・不発・施設込みの精算）・classifyRuinsTest（初回探索と再領有でボーナスなし）
  - 正例: positiveTest（W4-01〜08）・auxiliaryIgnoredTest・mbtKeysAllowedTest
  - 負例: negativeTest 12件（丘だけで森なし、丘へ移動直後の攻撃、防衛なしの森、切り上げまでで占領なし、施設が1つ、重ね置き前の手番終了なし、徴兵後に未行動、首都が空いていれば徴兵、不発なしの閾値越え、次手番前、遺跡の初回だけ、会心なし）
  - 偽造: hillBonusMissingTest・noMinDamageTest・defenseKeptOnCaptureTest・buildAfterMoveTest・misfireCostTest・recruitActsSameTurnTest・slotsChangedMidTurnTest・doubleRuinsTest・critOnCounterTest・firstArrivalWithFacilityTest・seaFacilityTest・duplicateKeyTest・missingVariableTest・extraFieldTest・unknownTagTest・initialStateForgedTest
  - TLC フィクスチャ: fixtureTest（W4-01〜08）
  - 生テキスト: rawTextAcceptTest・rawDuplicateTurnTest
  - 変換器: convertRejectsUnknownVarTest
  - スイート一覧: suiteListTest・suiteWitnessTest・suiteNegativeTest
- Quint の run テスト
  - `f4_mbt` 20件: boardTest・rulesTest・initialTest・settlementTest・buildTest・buildAfterMoveFailsTest・buildOnCapturedTest・buildDuplicateFailsTest・recruitMisfireTest・recruitPlacedTest・recruitNoReserveFailsTest・combatTest・ruinsTest・turnLimitDrawTest・slotBonusTest・buildAfterMoveIsRejectedTest・recruitActsSameTurnIsRejectedTest・doubleRuinsIsRejectedTest・critOnCounterIsRejectedTest・thawIsRejectedTest
  - `f4_main` 3件、`f4_two_turns` 1件（defenseDestroyedTest）、`f4_recruit` 1件（recruitAdjacentTest）
  - `f4_ten_turns` 7件
  - Witness 16件: w01〜w08 の正例と負例

## 6. 換算表（F4_MODEL_CONFIG と M4a 既定値・TS の RuleConfig）

単価と配点は M4a の既定値のまま。縮めたのは、状態数と Witness の長さに効く5項目だけである。TS 側（M4a-T02/T03）は MBT のときこの値を RuleConfig に渡す。

| F4Config のキー | RuleConfig のキー | M4a 既定値 | F4_MODEL_CONFIG |
|---|---|---:|---:|
| slotsPerTurn / slotThresholds | slotsPerTurn / treasurySlotThresholds | 3 / [12, 24] | 3 / **{6, 12}** |
| initialTreasury / initialScience | initialTreasury / initialScience | 0 / 0 | **4** / 0 |
| connectedIncome / enclaveIncome / firstArrivalIncome / healAmount | 同名 | 2 / 1 / 1 / 1 | 同じ |
| capitalScience | capitalScienceIncome | 1 | 1 |
| forestReduce / hillBonus / defenseReduce | forestDefenseReduction / hillAttackBonus / defenseFacilityReduction | 1 / 1 / 1 | 同じ |
| critBonus（会心の有無は ALLOW_CRIT で非決定） | critBonusDamage（critRatePercent・rngSeed は TS 側の PRNG） | 1 | 1 |
| resFirstT / resConnT / resEncT | resourceFirstArrivalTreasury / resourceBonusTreasury / resourceEnclaveBonusTreasury | 1 / 2 / 1 | 同じ |
| resFirstS / resConnS / resEncS | resourceFirstArrivalScience / resourceScienceConnected / resourceScienceEnclave | 1 / 2 / 1 | 同じ |
| ruinsT / ruinsS | ruinsExploreTreasury / ruinsExploreScience | 4 / 4 | 同じ |
| ecoCost / sciCost / defCost | economicFacilityCost / scienceFacilityCost / defenseFacilityCost | 6 / 6 / 6 | **4 / 4 / 4** |
| ecoConn / ecoEnc / sciConn / sciEnc | economicFacilityIncome / economicFacilityEnclaveIncome / scienceFacilityOutput / scienceFacilityEnclaveOutput | 2 / 1 / 2 / 1 | 同じ |
| recruitCost / misfireT / misfireS | recruitCost / recruitMisfireTreasuryBonus / recruitMisfireScienceBonus | 8 / 2 / 2 | **4** / 2 / 2 |
| vpConnected … vpRuins | vpPerConnectedTile … vpPerRuins | 4/2/1/4/3/1/3 | 同じ |
| economicTiles / economicTreasury | economicVictoryTiles / economicVictoryTreasury | 8 / 36 | **5 / 20** |

ステップ換算: 1 Quint ステップは1操作（1歩移動・近接攻撃・施設建設・徴兵（出現／不発）・手番終了・決着後の無変化）。行動枠の上限は手番開始時の所持金で3〜5。インスタンスごとの対応は `m4a-verification.md` の換算表にある。

## 7. ADR-M4a-01（全探索の分割とガイド付き Witness）— 追記が必要な判断

実測に基づいて決めた（要 `decision-log.md` への転記。本タスクでは計画書・決定ログは編集していない）。

- **問題**:
  - 2ターン・全6部隊・徴兵・会心（現 `f4_mbt`）の TLC 全探索は11分で待ち行列のディスクが 1.5GB に達し、打ち切った。
  - 2ターン・A1/B1・徴兵ありでも、5分で 686,316 distinct・待ち行列 427,275 と増え続けた。
  - 2ターン・4部隊・徴兵なしでも、5分で 755,658 distinct と増え続けた。
  - 主因は、不発を行動枠のある限り繰り返せて、資金・科学の値が経路ごとに分かれることだった。徴兵なし・2部隊なら 77,769 distinct・29秒である。
- **決定**: 全探索を目的別の4インスタンスに分ける。
  - `f4_main`: 1T・全部隊
  - `f4_two_turns`: 2T 目に届く規則。丘・防衛の占領破壊・遺跡の再領有・次手番の行動枠ボーナス・2T の VP
  - `f4_recruit`: 徴兵の出現・不発・次手番の行動
  - `f4_ten_turns`: 10T の VP 決着と weakFair の P4-12
  - あわせて、2T・全部隊の `f4_mbt` は MBT とシミュレーション専用にする。
- **10T**: A0 だけを操作すると、首都0の陸の隣接が1だけなので A1 が動かない限り A0 が動けず、空虚になる。A1 だけを操作する設定は、施設を無効にしても 6.7分で 411,806 distinct・深さ22・待ち行列139,302 と収まらなかった。そのため `f4_ten_turns` は操作なしとした（F0 の 10T 縮約より弱い）。
- **Witness**: 絞らない step では、W4-01 が7.1分（1,926,922 distinct）、W4-02 が10分を超えても終わらなかった。そこで深い Witness にガイド付き step を使う。これに伴い `formal-checks.mjs` の Witness に任意の step を加えた。
- **未網羅として残る範囲**: 次の組み合わせは全探索していない。`f4_mbt` のシミュレーション（allInvariants）と、M4a-T03 の MBT 照合で補う。
  - 2T 目の徴兵と戦闘の同時発生
  - A0・B0・B2 が2T 目に動く経路
- **未検証の範囲**（M4a-T04-fix1a で訂正。M4a-A01-S05）: 10T の盤上の操作を伴う遷移は、TLC・シミュレーション・MBT のいずれでも検査していない。`f4_mbt` は `MAX_TURNS = 2`、補完の `f4_combat_mbt` は 3、Witness の最長は 4 であり、`f4_ten_turns` は操作なしである。

## 8. 制約・次回確認すること

- 予備の部隊は1陣営1体（1陣営3体の ID 枠）。予備を使い切った後は、候補が空いていても徴兵できない。不発は候補が埋まっているときだけ起きる。TS が無制限に部隊 ID を増やす実装なら、M4a-T03 の MBT 照合はこの範囲に限られる。
- 徴兵の出現は通行回数を増やさない（進入ではない）とした。TS 側も同じにする必要がある。
- `f4_mbt` の50本では攻撃が1回しか出なかった（2ターンでは接敵が少ない）。M4a-T03 では、戦闘の照合を Witness（W4-01・W4-02・W4-08）と、別シードや `f4_two_turns` のトレースで補うのがよい。
- Apalache の有界 SMT 検査は対象外（BFS の foldl を含むため。ADR-M3-01）。Apalache と TLC は `formal-checks.mjs` の直列手順だけで動かし、同時には起動していない。

## 9. 作業メモ（ペインと改善）

- **ペイン**: 2T・全部隊の全探索に11分を費やしてから打ち切った。
  - **改善**: 状態空間の見積もりは、`artifacts/probe/` に一時モジュールを置き、`runChecksSerially` に短い timeout を渡して数分ずつ測った。Progress 行（distinct・待ち行列）から、増え続けるかをすぐ判断できた。
- **ペイン**: Quint の effect 検査では、`next(x)` を、x を読む def や val の中に混ぜられなかった。
  - **改善**: 前後の値を値の写像として、すべて引数で pure def に渡す形にした（F0 の書き方と同じ）。
