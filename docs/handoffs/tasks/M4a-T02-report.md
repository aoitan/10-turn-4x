# M4a-T02 完了報告：M4a コア（型・規則・エンジン）とテスト・純粋性確認

- 実施日: 2026-11-29
- 担当: Claude Code（Sonnet 5.5。T02c を担当）
- 対象: M4a-T02a（型・RuleConfig・RNG・イベント・7地形マップ）、M4a-T02b（規則・エンジン）、M4a-T02c（網羅テスト・設定伝播・プロパティテスト・純粋性）の統合報告
- 結果: **完了**。typecheck、npm test（44ファイル・1239件）、npm run build がすべて終了コード0。

## 1. T02c の成果物

| ファイル | 内容 |
|---|---|
| tests/unit/core-m4a-rules.test.ts | 新規。grid7x7_hex の実戦シナリオと境界（24件） |
| tests/unit/core-m4a-ruleset-propagation.test.ts | 新規。M4a の RuleConfig 追加キー全30個の伝播検証（21件） |
| tests/unit/core-m4a-property.test.ts | 新規。fast-check のプロパティテスト（5件） |
| tests/unit/core-purity.test.ts | 更新。rng.ts を走査対象に明示し、core 全体の禁止 API ゼロを追加アサート（+2件） |
| tests/unit/helpers/m4a-craft.ts | 新規。7×7 用の状態加工（craft）・初期化・結果取り出しの補助 |

src と formal は変更していない。コアのバグは見つからなかった。

## 2. 追加テストの列挙

### core-m4a-rules.test.ts
- 地形バフ: 丘に手番開始から留まる攻撃側だけ +1 で反撃は不変／丘へ移動後の攻撃は補正なし／森 -1 と防衛施設 -1 の合算は下限1で反撃は ATK のまま／丘+1 と森-1 の相殺と平地の補正なし
- 施設: 3種の重ね置きと順序の正規化／歩いた後は建設不可・建設後は歩けない／建設費の即時控除と手番中の別部隊による資金の即時利用／占領時の防衛破壊と経済・科学の存続・先着に施設収入を含めない（C-03）／中立マスの防衛施設は破壊されない
- 徴兵: 首都優先と隣接接続昇順で A2・A3・A4、通行回数不変、満杯不発のコスト不消費と小ボーナス／newlyRecruited の次手番開始での解除／徴兵部隊が補給遮断の対象になる
- 行動枠: 初期3枠と閾値12・24での4枠・5枠／手番中の資金増減で上限不変・次手番開始で再計算
- 遺跡・資源・科学: 遺跡は1回だけ探索され他勢力の再占領で再発動しない／資源マスの先着と翌ターンの安定生産／首都科学は接続中だけ
- 拡張 VP: 完全対称で引分／施設・科学・遺跡が VP に入る／合計VP同点なら接続領土、次に資金、すべて同じなら引分
- 決定論 RNG: 同一シード・同一操作列の完全再現／攻撃ごとに状態を1回だけ進める／確率0は常に非クリティカル・100は常にクリティカル／確率50でシードにより分かれる

### core-m4a-ruleset-propagation.test.ts
- 個別伝播: treasurySlotThresholds、initialScience、capitalScienceIncome、forestDefenseReduction、hillAttackBonus、defenseFacilityReduction、critRatePercent と critBonusDamage、rngSeed、resourceFirstArrivalTreasury と resourceFirstArrivalScience、resourceBonusTreasury と resourceScienceConnected、resourceEnclaveBonusTreasury と resourceScienceEnclave、ruinsExploreTreasury と ruinsExploreScience、economicFacilityIncome と economicFacilityEnclaveIncome、scienceFacilityOutput と scienceFacilityEnclaveOutput、3種の施設建設費、recruitCost、recruitMisfireTreasuryBonus と recruitMisfireScienceBonus、vpPerFacility・vpPerScience・vpPerRuins
- 網羅: DEFAULT_RULE_CONFIG の M4a 追加キーがすべて上記で個別に確かめられていること／M3_RULE_CONFIG が M4a の効果を無効にすること／不正値（critRatePercent 範囲外、負のシード、非整数、非昇順の閾値）の RangeError

### core-m4a-property.test.ts
- 全4盤面のランダム操作列（移動・攻撃・建設・徴兵・手番終了）で、独立実装の補給閉包との一致（動的ユニット含む）、不スタッキング、手番中の maxSlotsThisTurn 不変と手番交代時の再固定、treasury・science が非負、海・山に施設・領有・道路がない、ruinsExplored が戻らない、部隊数と nextUnitSeq の整合
- 探索が空虚でないこと（建設・徴兵・不発・遺跡探索・クリティカルがどこかで起きる）
- 鏡映対称: 対称盤面が 2×4・4×5・7×7 であること／初期状態の鏡映一致／操作を鏡映して実行した結果が、結果の鏡映と M4a 全状態（treasury・science・exploredRuinsCount・maxSlotsThisTurn・remainingSlots・facilities・ruinsExplored・rngState・部隊）で一致

### core-purity.test.ts
- rng.ts・supply.ts・economy.ts・victory.ts・resolver.ts が走査対象に含まれる／src/core 全体で Math.random・DOM・IO・時刻・src/web 依存がゼロ／rng.ts は import を持たず自前の Mulberry32 だけ

## 3. 検証結果

| 項目 | 結果 |
|---|---|
| npm run typecheck | 終了コード0 |
| npm test | 44ファイル・1239件すべて成功 |
| npm run build | 終了コード0 |
| tests/regressions/itf/ | .gitkeep のみ |
| formal 配下 | 変更なし（git diff が空） |

## 4. 補足・次回確認すること

- 鏡映対称の比較から手番終了を外した。B の手番終了だけがターン進行・収穫解除・10T 決着を起こす非対称な操作のため（M3 のプロパティテストと同じ方針）。
- 徴兵部隊による敵補給遮断は、徴兵の出現マスが必ず自国領なので、徴兵直後に敵の補給路を直接塞ぐ状況は作れない。テストは、動的ユニットが敵領に立ったとき補給計算に数えられることを確かめている。
- プロパティテストは1件あたり100試行。実行時間は短いため、必要なら試行数を増やせる。
