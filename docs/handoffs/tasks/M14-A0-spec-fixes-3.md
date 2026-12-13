# タスク仕様書: M14-A0-FIX-3 — `M14-A0-reaudit2-report.md` 残件10件の完全解消

- **担当**: Claude Code Sonnet (`--model sonnet`)
- **目的**: [`docs/handoffs/audits/M14-A0-reaudit2-report.md`](../audits/M14-A0-reaudit2-report.md) で要修正となった残件10件（`B-01`〜`B-05`, `M-02`〜`M-04`, `M-06`, `M-07`）と `v3-traceability.md` の注記を完全に反映し、`Verdict: APPROVE` を得る。
- **変更対象（ドキュメントのみ・`src/`, `formal/`, `tests/` は変更しない）**:
  - `docs/spec/extension-architecture-and-effects.md`
  - `docs/spec/archipelago-flavor-and-islands.md`
  - `docs/spec/ux-redesign-and-wireframes.md`
  - `docs/spec/v3-traceability.md`
  - `docs/m14-extension-roadmap.md`
  - `docs/decisions/decision-log.md`

## 修正仕様（10件＋注記を正確に反映）

1. **B-01（`grain` 動的導出と M3 比較）** — `extension-architecture-and-effects.md` §4.5 & `m14-extension-roadmap.md`:
   - `grain` の `firstArrivalYield` と `stableYield` を固定値（`1 / 2 / 1`）にせず、デフォルト `Resource` と同じく `baseConfig`（`{ treasury: baseConfig.resourceFirstArrivalTreasury }`, `{ treasury: baseConfig.resourceBonusTreasury, enclaveTreasury: baseConfig.resourceEnclaveBonusTreasury, science: 0, enclaveScience: 0 }`）から動的に導出する契約へ修正（M3=`0/0/0`、M10=`1/2/1`）。
   - 逐次比較ゲートに **M3 プリセット上の `grain` 比較ケース** を必須として追加する。

2. **B-02（島定義の必須 `stackKey` 補完と盤面 `sourceId` 一意識別）** — `archipelago-flavor-and-islands.md` & `extension-architecture-and-effects.md` §4.3:
   - 島1・島2・島3のすべての常在修飾に具体的な `stackKey` を補完する：
     - 島3 胞子森（`Forest`）：`CombatDefMod(delta: 1, appliesTo: "first_and_ranged_counter", stackKey: "spore_forest_def")` と `RoadThresholdOverride(threshold: 1, stackKey: "spore_forest_road")`
     - 島1・島2・島3 経済文明：`VictoryThresholdMod(target: "econTreasury", delta: -6/-8/-6, stackKey: "civ_econ_threshold")`
     - 島1・島2・島3 科学文明：`VictoryThresholdMod(target: "finalTechCost", delta: -4, stackKey: "civ_sci_threshold")`
   - L3 の `sourceId` 規則を「タイル由来効果は `tile:${tileId}:${specId}`、ユニット/文明/紋章由来は `${entityKind}:${entityId}`（例：`civ:economic`, `emblem:emblem_shell`）」に固定し、同種資源 2 マス同時接続および同一 `stackKey` 異発生元の同値競合で入力順を入れ替えても代表と `BreakdownEntry[]` が完全一致することを必須テストゲートに置く。

3. **B-03（`rngSeed` 優先順と FNV-1a ハッシュ仕様）** — `extension-architecture-and-effects.md` §§1.3, 2:
   - 初期化時のシード優先順：**`ReplayRecord.rngSeed` が常に `RulesetDefinition.baseConfig.rngSeed` を上書きし、`initRngState(record.rngSeed)` で初期化する**（通常新規対局時は `createInitialState` のオプション `rngSeed ?? ruleset.baseConfig.rngSeed` を `ReplayRecord.rngSeed` に記録して同一値にする）。
   - 改訂ハッシュアルゴリズムを以下に固定：
     - 入力：トップレベルの `rulesetRevision`（または `scenarioRevision`）を除外し、全ネストオブジェクトのキーを Unicode コードポイント昇順にソートし配列要素順を保って `JSON.stringify` した文字列の **UTF-8 バイト列**。
     - 計算：**32-bit FNV-1a**（offset basis `0x811c9dc5`, prime `0x01000193`, 各バイトで `h ^= b; h = Math.imul(h, 0x01000193) >>> 0`）、8桁小文字16進文字列。
     - 検証用既知テストベクトル：**`"{}"` → `"5465b825"`**、**`'{"id":"test"}'` → `"9fddad40"`**。
   - 接頭辞コマンド列からの途中状態復元は、元の対局で記録した `pendingRuinsChoices`・`factionEmblems`・`fog`・`rngState` と完全一致することを照合する契約を明記。

4. **B-04（`PublicRulesetView` から `rulesetRevision` 除外＆視界外1マス公開行追加）** — `extension-architecture-and-effects.md` §§1.3, 4.4.1:
   - `PublicRulesetView` から保存用の `rulesetRevision` を除外する（公開フィールドのみから成るため、非公開の `resourceVariants`・`rngSeed` だけが異なる2状態で `PublicRulesetView` と `PlayerObservation` が完全に同一になり、非公開値が予測/AI入力へ漏れない）。
   - §4.4.1 可視性表に以下の行を追加：
     - **視界外1マス敵部隊（`computeUnitSightTiles` 範囲内、`Unexplored`/`Explored` タイル上）**：位置・現在HP・陣営台座・ユニット種（`archetypeId`）のみ公開（現行 `observation.ts` 互換）、未公開の敵紋章・隠れた接続効果内訳は非公開。

5. **B-05（比較表の完全充足と実測比較条件明記）** — `ux-redesign-and-wireframes.md` §§1, 3.1, 3.5 & `m14-extension-roadmap.md` §4.4:
   - [`docs/handoffs/reports/m14-ux-baseline.md`](../reports/m14-ux-baseline.md) の実測値で比較表を完全に埋める（比較条件：`ae66c0d` + 手元濃色試作、ブラウザ倍率 `100%`、初期スクロール `(0, 0)`）：
     - 現行 UI（`100%` 既定）：Desktop 指標A **44.44%**（通常・選択とも）／指標B **42.99%**（全36ヘクス可視 **不可**）、Mobile 指標A **52.52%**／指標B **49.70%**（全36ヘクス可視 **不可**、横はみ出しあり）。
     - 現行 UI（`#zoom-fit` 押下）：Desktop 指標A **44.44%**／指標B **41.61%**（全36ヘクス可視 **可**）、Mobile 指標A **27.84%**／指標B **23.93%**（全36ヘクス可視 **可**）。
     - 新 UX 案1（`fit` 既定目標）：Desktop 指標A **>= 82%**（通常）/ **>= 75%**（選択）、指標B **>= 60%**（全36ヘクス可視 **可**）／Mobile 指標A **>= 75%**（通常）/ **>= 60%**（選択）、指標B **>= 35%**（全36ヘクス可視 **可**、横はみ出し **0px**）。
   - ※ `src/web/board.ts` と `index.html` の手元試作差分は WP-0/WP-6 対象の未統合試作であり、M14 仕様整合の範囲外として扱うことを注記。

6. **M-02（首都陥落③打ち切り & 段階別イベント変異）** — `extension-architecture-and-effects.md` §§4.1, 4.3, 5.1.2:
   - 手番末パイプラインの順序と早期終了を明記：「① 領有確定（`CaptureHeal` 発動） → 遺跡選択保留時はここで中断し選択完了後に ② へ再開 → ② 補給再計算 → ③ 首都陥落判定（**成立時は即時決着リターンし ④・⑤ は一切実行しない**、`core-m3c-rules.test.ts` 準拠） → ④ 安定生産 → ⑤ 自動回復（接続回復 `healAmount + AutoHealMod` → 続けて `TerrainRegenerate`、いずれも上限 `maxHp`）」。
   - 回復順序逆転の変異検出は、終端 HP ではなく **段階別イベント（`CaptureHeal` と ⑤ 段階の `UnitAutoHealed` の `sourceKind`・発火順・適用量）** で検出する契約と Witness 表へ更新する。

7. **M-03（`validateCoreIslandManifest` への三択検査一本化）** — `extension-architecture-and-effects.md` §§4.2, 4.4:
   - §4.2 のプール契約から `validateRuleset` への言及を削除し、両定義を受け取る **`validateCoreIslandManifest(manifest)`** を唯一の入口として、三択必須シナリオ（遺跡タイルあり かつ 三択運用島）において **`baseConfig.ruinsChoiceEnabled === true && baseConfig.ruinsCandidateCount >= 3 && ruleset.ruinsPool.length >= 3`** を一括検証する契約に統一する。

8. **M-04（`F9` 効果カテゴリ別値域 & 誠実な保証境界）** — `extension-architecture-and-effects.md` §5.1:
   - `F9` 有限モデルの値域をカテゴリ・フック別に定義する：
     - 戦闘/防御/移動補正：`CombatAtkMod` / `CombatDefMod` / `CounterAtkMod` / `IgnoreTerrainDefense` は `-2..+4`
     - 割引/閾値補正：`ConnectedCostDiscount` / `VictoryThresholdMod` は `-8..+4`
     - 産出/即時報酬：`YieldMod` / `FirstArrivalYieldMod` は `0..+4`、`GrantTreasury` / `GrantScience` は `0..+12`、`HealActorUnit` / `AutoHealMod` / `TerrainRegenerate` / `CaptureHeal` は `0..+6`
     - `RoadThresholdOverride` は `1..3`、`factionEmblems` 上限 `0..3`
   - 保証境界の明記：TLC が全探索保証するのは `F9` 有限モデルの盤面・パラメータ集合に対してであり、MBT が保証するのは生成トレースに対する TS 適合である。L2/L3/L4 の一般則（可換 `min`・`stackKey` 全順序・クランプ・0連鎖）は `F9` モデル内で検証した上で、実島定義（6×6 等）への適用時は `validateCoreIslandManifest`・`fast-check` プロパティテスト・島別 Witness で補完することを明記する。

9. **M-06（DAG・WP 完了条件・進捗台帳の同期 & `v3-traceability.md` 注記）** — `m14-extension-roadmap.md` & `docs/spec/v3-traceability.md`:
   - WP-1（コア単体検証＋旧プリセット互換フィクスチャ）と WP-4（4島マニフェスト＋島1 vs M10全25文明逐次比較＋4島リプレイ検証）の完了条件を分離し、DAG と監査表で **`M14-A1` が `WP-1, WP-2, WP-3, WP-4` すべてを待つ** よう揃える。
   - `m14-extension-roadmap.md` 内の `M14-A3` も Stage 1（SVG先行UX承認）と Stage 2（PNG統合追加承認）の2段階に揃える（`m14-goal-progress.md` と完全一致）。
   - `docs/spec/v3-traceability.md` M9 節の「`F0`〜`F8` の `.qnt` ファイル 22 本」について、`formal/` 配下全 `.qnt` の参照（当時）であり M14 凍結管理対象は `F0`〜`F8` 本体＋Witness の **20本**（＋補完 4本）であることを注記する。

10. **M-07（バランスゲート対戦セル表・数式・島1判定の確定）** — `m14-extension-roadmap.md` §4.3 & `decision-log.md` §24:
    - §4.3 に **4対戦セル仕様表** を明記：
      - **セル1（島2/3, `mcts-fullinfo` vs `mcts-fullinfo`, 無印ミラー, 席交換 `N>=100`）**：勝敗スコア `S = (winsA + 0.5 * draws) / N` が `45.0%〜55.0%`、連続値スコア平均の正規近似 95%CI（`S ± 1.96 * sd / sqrt(N)`）を併記、`forcedCloseCount === 0`。全決着局（`CapitalFall + ScienceVictory + EconomicVictory + VpVictory + Draw === N`）を分母として即時3種各 `>= 12%` かつ即時3種計を分母として各 `>= 15%`、`VpVictory + Draw <= 40%`、平均決着ターン 島2 `6.5〜9.5T` / 島3 `6.0〜9.0T`。
      - **セル2（島2/3, `noisy-heuristic` vs `noisy-heuristic`, 霧ON, 無印ミラー, 席交換 `N>=500`）**：`S` が `45.0%〜55.0%`、`forcedCloseCount === 0`、決着内訳記録。
      - **セル3（島2/3, `noisy-heuristic` vs `noisy-heuristic`, 霧ON, 特化4文明各 vs 無印, 席交換各 `N>=100` 計 `400+`）**：特化文明側スコア勝率 `45.0%〜55.0%`（`±5pt` 以内）。
      - **セル4（島2/3, `ismcts` vs `noisy-heuristic`, 霧ON, 席交換 `N>=40`）**：`ismcts` 側スコア勝率 `>= 50.0%`、`forcedCloseCount === 0`。
    - **島1 判定**：`M10_RULE_CONFIG` と全状態・イベント 100% 決定論一致（保存実績 A45.0%・軍事 55.7% の再現性は決定論実行により同シード・同設定で完全一致確認）。
    - **島3 紋章超過トレース**：実プレイまたは専用小型フィクスチャでの到達確認を明記。
    - `decision-log.md` §24 追補に「第3回再監査対応」行または注記を添え、正本と整合させる。

## 完了条件
- 上記全項目が仕様書群・ロードマップ・追跡表・決定ログに矛盾なく反映され、`src/`, `formal/`, `tests/` に新規変更が一切ないこと。
