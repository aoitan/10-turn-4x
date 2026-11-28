# M4a 実装・形式検証計画：7地形・施設3種・徴兵・行動枠・科学基礎・決定論RNG

- 基準ベースライン：`v0.3-m3-approved`（`4947bbc`）
- 仕様根拠：[`docs/decisions/decision-log.md`](decisions/decision-log.md) §6〜§8（`M4a-01`〜`M4a-09`）、[`docs/decisions/open-questions.md`](decisions/open-questions.md)

---

## 1. M4a スコープ境界

### M4a に含めるもの
1. **7地形と `grid7x7_hex` 対称配置**: `Land` に `LandFeature = "Plain" | "Forest" | "Hill" | "Resource" | "Ruins"` を持たせ、`Mountain`・`Sea` と合わせて7地形を完全実装する。`grid7x7_hex` は上下鏡映対称 `(r, c) -> (6 - r, c)` を維持したまま全7地形を配置する。
2. **森・丘の地形バフ（`M4a-03`）**: 丘（`Hill`）は攻撃側が `pos === stationedAtTurnStart` のときのみ先制 `+1`。森（`Forest`）は防衛側滞在マスが森のとき先制ダメージ `-1` 軽減（最低ダメージ 1 保証）。
3. **施設3種（`M4a-04` / `D-08`・`C-03`・`D-04`①）**: 自国陸マスかつ部隊が歩く前（`!actedThisTurn && !hasMovedThisTurn && mp === moveLimit`）に `BuildFacility` で建設（経済・科学・防衛、各カテゴリ1マス1基、異種重ね置き可）。防衛は被先制ダメージ `-1` かつ占領破壊（`FacilityDestroyed`）、経済・科学は占領後も存続し手番末未収穫時に接続 `+2` / 飛地 `+1` を算出。先着収入は地形基礎産出のみ、手番中資金は即時利用可。
4. **徴兵と満杯時不発小ボーナス（`M4a-05` / `D-09`）**: 首都または首都隣接接続自国陸の空きマスへ新部隊を配置（配置手番は `newlyRecruited = true` で行動不可）。全埋まり時は行動枠1のみ消費・徴兵費不消費で `RecruitMisfired`（資金 `+2`・科学 `+2`）。
5. **行動枠拡張（`M4a-06` / `D-05`）**: 初期 `slotsPerTurn = 3`＋手番開始時所持金閾値 `[12, 24]` で `+1` / `+2`（手番中固定、`maxSlotsThisTurn`）。
6. **資源・遺跡・科学基礎・拡張 VP（`M4a-07`）**: 資源マスの資金＋科学加算、遺跡マスの初回領有時1回限りの探索ボーナス（資金 `+4`・科学 `+4`・探索数 `+1`）、接続首都の科学基礎 `+1`、VP（施設数×3＋科学×1＋遺跡×3 加算）。
7. **決定論シード RNG 近接クリティカル（`M4a-02`）**: `EngineState.rngState` の純粋 PRNG で攻撃側先制時のみ `15%` 判定（成立 `+1`、`0%` で無効化可）。
8. **Web UI 拡張と確認用海進入トグル**: 7地形・施設・徴兵・科学・枠上限・クリティカル表示、およびブラウザ上から航路テストできる「海へ進入可（航路テスト）」チェックボックス。
9. **形式モデル `F4`・MBT・独立監査 `M4a-A01`**: 既存 M1〜M3 `.qnt` と `M3_RULE_CONFIG` 互換を維持しつつ、`F4` + 8 Witness + MBT 50本 + 18種以上ミュータント + Codex `APPROVE` を完了する。

### M4b 以降へ送るもの（M4a に混入しない）
- 3系統技術ツリー・技術伝播・追加研究（0.5倍ファンブル）・科学勝利・航海技術による自動海解禁
- 長距離攻撃（`M4a-08` 確定仕様の実装）
- ハイブリッド霧・AI・BGM/SE

---

## 2. M4a パラメータ表（`RuleConfig` 2倍整数スケール）

既存の M3 用既定値セットは `M3_RULE_CONFIG` として保持し、M4a の既定値 `DEFAULT_RULE_CONFIG` に以下を追加・設定する（M3 後方互換用テストでは `M3_RULE_CONFIG` を使う）。

| キー | M4a 既定値 | M3 互換値 | 用途 |
|---|---:|---:|---|
| `slotsPerTurn` | `3` | `2` | 初期行動枠数 |
| `treasurySlotThresholds` | `[12, 24]` | `[]` | 手番開始時所持金による追加行動枠閾値 |
| `initialScience` | `0` | `0` | 初期科学 |
| `capitalScienceIncome` | `1` | `0` | 接続中の自軍首都の手番末科学基礎産出 |
| `forestDefenseReduction` | `1` | `0` | 森上の防衛側の被先制ダメージ軽減 |
| `hillAttackBonus` | `1` | `0` | 丘開始の攻撃側の先制ダメージ加算 |
| `defenseFacilityReduction` | `1` | `0` | 防衛施設上の防衛側の被先制ダメージ軽減 |
| `critRatePercent` | `15` | `0` | 近接先制クリティカル確率（0〜100） |
| `critBonusDamage` | `1` | `0` | クリティカル時の追加ダメージ |
| `rngSeed` | `20261129` | `20261129` | 決定論 PRNG 初期シード |
| `resourceFirstArrivalTreasury` | `1` | `0` | 資源マス先着ボーナス資金追加 |
| `resourceBonusTreasury` | `2` | `0` | 資源マス接続安定生産の資金追加 |
| `resourceEnclaveBonusTreasury` | `1` | `0` | 資源マス飛地安定生産の資金追加 |
| `resourceFirstArrivalScience` | `1` | `0` | 資源マス先着の科学追加 |
| `resourceScienceConnected` | `2` | `0` | 資源マス接続安定生産の科学 |
| `resourceScienceEnclave` | `1` | `0` | 資源マス飛地安定生産の科学 |
| `ruinsExploreTreasury` | `4` | `0` | 遺跡初回踏破の資金ボーナス |
| `ruinsExploreScience` | `4` | `0` | 遺跡初回踏破の科学ボーナス |
| `economicFacilityCost` / `scienceFacilityCost` / `defenseFacilityCost` | `6` / `6` / `6` | `6` / `6` / `6` | 施設3種の建設コスト |
| `economicFacilityIncome` / `economicFacilityEnclaveIncome` | `2` / `1` | `0` / `0` | 経済施設の安定生産資金（接続 / 飛地） |
| `scienceFacilityOutput` / `scienceFacilityEnclaveOutput` | `2` / `1` | `0` / `0` | 科学施設の安定生産科学（接続 / 飛地） |
| `recruitCost` | `8` | `8` | 徴兵コスト |
| `recruitMisfireTreasuryBonus` / `recruitMisfireScienceBonus` | `2` / `2` | `0` / `0` | 徴兵満杯不発時の小ボーナス |
| `vpPerFacility` / `vpPerScience` / `vpPerRuins` | `3` / `1` / `3` | `0` / `0` / `0` | 10T VP 追加配点 |

---

## 3. 7×7 ヘクス 7地形対称配置（`grid7x7_hex`）

上下鏡映 `(r, c) -> (6 - r, c)` で全7地形（`Plain`/`Forest`/`Hill`/`Resource`/`Ruins`/`Mountain`/`Sea`）を完全対称に配置する（既存の首都 `3`/`45`・初期領 `2,3,9`/`37,44,45`・初期部隊・山 `15,19,29,33`・海 `10,22..26,38` は不変）。

| 行 | タイルID | 配置（L=平地, F=森, H=丘, R=資源, U=遺跡, M=山, S=海） |
|---|---|---|
| 行0（上端） | `0..6` | `L(0), R(1), L(2:A1), L(3:A首都/A0), F(4), L(5), H(6)` |
| 行1 | `7..13` | `U(7), F(8), L(9:A領), S(10), H(11), R(12), L(13)` |
| 行2 | `14..20` | `F(14), M(15), H(16), L(17), F(18), M(19), R(20)` |
| 行3（中央） | `21..27` | `U(21), S(22), S(23), S(24), S(25), S(26), H(27)`（中央行自身に鏡映） |
| 行4〜6 | `28..48` | 行2〜0 の上下鏡映（`45=B首都/B0`, `44=B1`, `37=B領`） |

---

## 4. タスク構成と担当モデル

1. **`M4a-T01`（Opus 5.5）**: `formal/f4_domestic_combat.qnt`・`formal/witnesses/f4_witnesses.qnt`（Witness 8本 `W4-01`〜`W4-08`）・`scripts/f4-domestic-witness.mjs`・`scripts/run-m4a-quint-suite.mjs`・`docs/handoffs/reports/m4a-verification.md`・`tests/unit/f4-domestic-witness.test.ts` + 軽量ゲート1
2. **`M4a-T02a`（Sonnet 5.5）**: `src/core/{types,ruleset,rng,events,map-graph}.ts` + 単体テスト
3. **`M4a-T02b`（Opus 5.5）**: `src/core/{supply,validation,economy,victory,resolver,engine}.ts` + M3 後方互換整合 + 単体テスト
4. **`M4a-T02c`（Sonnet 5.5）**: `tests/unit/core-m4a-{rules,ruleset-propagation,property}.test.ts`、`core-purity.test.ts` 更新、`M4a-T02-report.md`
5. **`M4a-T03`（Opus 5.5）**: `scripts/generate-f4-traces.mjs`・`tests/mbt/f4-conformance.test.ts`（50本＋新規50本＋Witness 8本＋18種以上ミュータント）＋軽量ゲート2
6. **`M4a-T04`（Sonnet 5.5）**: `src/web/` 拡張（7地形・施設建設・徴兵・海進入トグル・HUD・メッセージ）・`index.html`・`docs/glossary.md`・Web 単体テスト
7. **`M4a-A01`（Codex GPT-6.2 Sol / GPT-6 Luna）**: 独立監査・是正ループ（`APPROVE` まで）
