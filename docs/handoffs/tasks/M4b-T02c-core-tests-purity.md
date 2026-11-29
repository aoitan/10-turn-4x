# タスク定義書: M4b-T02c — 7×7 実戦シナリオ・ルール伝播・性質検査・純粋性テスト

- **親ベースライン**: `M4b-T02b`（`9411e2e`）
- **担当**: Claude Code（Sonnet 5.5 / `--model sonnet`）
- **主参照資料**:
  - `docs/m4b-tech-ranged-plan.md`
  - `docs/decisions/decision-log.md`（§9 `M4b-01`〜`M4b-07`）
  - `docs/handoffs/tasks/M4b-T02b-report.md`
  - 既存の参考テスト:
    - `tests/unit/core-m4a-rules.test.ts`
    - `tests/unit/core-m4a-ruleset-propagation.test.ts`
    - `tests/unit/core-m4a-property.test.ts`
    - `tests/unit/core-purity.test.ts`

---

## 0. 絶対に守る制約
1. **形式モデルの不変性**: `formal/` 配下の全 16 本の `.qnt` は変更しない。
2. **プロダクションコード原則不変**: テスト作業で明確なバグが見つからない限り `src/` は触らない（もし重大バグを見つけた場合は TDD で修正するか判断前に報告・検証）。
3. **非バッククォート原則・日本語コミット**: コミットメッセージは日本語、バッククォート禁止、追加・更新したテスト名一覧を明記する。

---

## 1. 成果物・テスト要件

### 1-1. `tests/unit/core-m4b-rules.test.ts`（7×7 `grid7x7_hex` 実戦シナリオ群）
M4b の全仕様を `grid7x7_hex`（および必要に応じ距離2の山越し・海越し確認用盤面）上で複数ターンにまたがる実戦シナリオとして検証する:
1. **Combat 解禁＆首都自動防衛＆防衛施設建設解放**:
   - `UnlockTech("Combat")` で行動枠 0・科学 `-6`、首都が自領かつ防衛未設置なら `"Defense"` 自動付与（`capitalDefenseGranted: true`）、`Defense` 建設が解放されること。
2. **山越し・海越し長距離攻撃＆防衛施設長距離反撃・致死反撃**:
   - 歩く前の部隊から山越し（または海越し・`Navigation` 未解禁でも海上の敵へ射撃可 `M4b-07`①）の距離 2 射撃が成立し、会心なし・進入なし・通行増加なし・敵撃破時にも補給再計算のみ起きること。
   - 丘（ターン開始時滞在）加算とターゲット森・防衛軽減および最低 1 ダメージ。
   - ターゲット生存かつ防衛施設ありのときの長距離反撃（攻撃側の森・防衛軽減適用、最低 1）と、反撃致死で攻撃側消滅・`UnitDefeated(cause: "RangedCounter")`・防衛側撃破数+1。
3. **Navigation 解禁 → 海マス進入・海戦・航路化 & `seaPassable` トグル分離（`M4b-07`③）**:
   - `Navigation` 解禁前は海への移動も海上の敵への近接攻撃も `ImpassableTerrain` で拒否されること（`M4b-07`① / `P5-10`）。
   - `Navigation` 解禁後は海マス進入・海戦・累計 2 回で航路化（`RoadBuilt`）できること。また `seaPassable = true` のときは `Navigation` 未解禁でも海へ進入でき、`state.techs[p]` には `"Navigation"` が入らないこと（前提・VP 不変）。
4. **Domestic 解禁 → 経済/科学施設安定産出 +1・先着収入 C-03 維持**:
   - 接続マス・飛び地マス双方で経済施設・科学施設のみ `+domesticFacilityBonus (1)` が加算され、先着収入（`FirstArrivalIncomeGranted`）には影響しないこと。
5. **技術伝播（+2 ターン）と `Combat` 伝播による相手首都防衛付与**:
   - 世界初解禁ターン `T0` から `nextTurn >= T0 + 2` の未解禁勢力手番開始時に `SPREADABLE_TECHS` が伝播（`TechSpread`）。
   - `Combat` 伝播時に相手の首都が自領・防衛未設置なら防衛施設自動付与、すでに相手首都を奪われている場合は自動付与されない（`capitalDefenseGranted: false`）ことも確認。
6. **追加研究（`AdditionalResearch`）通常成功（+4）＆決定論ファンブル（+2）＆固定スロット `D-05`**:
   - 同一の操作列・同じ `rngSeed` なら完全に同じ結果（決定論性）になり、`researchFumbleRatePercent` と `rngSeed` に応じて通常 `+4`（85%）とファンブル `+2`（15%）が出ること。
7. **Medieval 解禁 → 即時 `ScienceVictory`（凍結）＆ 10T VP (`vpPerTech`)**:
   - 先行 2 系統未満で `TechPrerequisiteNotMet`、2 系統以上で `UnlockTech("Medieval")` が成功し、`TechUnlocked` → `GameEnded(victoryReason: "ScienceVictory")` で即決着・`vpBreakdown[p].techs` に `Medieval` を含めて計上・決着後は操作不可（`GameFinished`）。
   - `M4A_RULE_CONFIG` では技術無効（`TechDisabled`）・防衛無条件建設・`vpPerTech: 0` のまま動作する後方互換シナリオ。

### 1-2. `tests/unit/core-m4b-ruleset-propagation.test.ts`（新規 17 キー網羅検証）
`core-m4a-ruleset-propagation.test.ts` の `cover(...)` パターンに倣い、M4b で追加した `RuleConfig` の**全 17 キー**を1つも漏らさず上書き前後の挙動変化で検証し、最後にカバレッジ集合と `RuleConfig` の M4b キー 17 個の完全一致をアサートする:
1. `techEnabled`
2. `defenseRequiresCombatTech`
3. `rangedRequiresCombatTech`
4. `combatTechCost`
5. `navigationTechCost`
6. `domesticTechCost`
7. `medievalTechCost`
8. `medievalRequiredTechs`
9. `techSpreadDelayTurns`
10. `domesticFacilityBonus`
11. `additionalResearchCost`
12. `additionalResearchSuccessScience`
13. `additionalResearchFumbleScience`
14. `researchFumbleRatePercent`
15. `rangedAttackPower`
16. `rangedCounterPower`
17. `vpPerTech`

### 1-3. `tests/unit/core-m4b-property.test.ts`（`fast-check` 性質検査・対称性）
- M4b 規定設定（および無作為 M4b 上書き設定）のもとで、`UnlockTech` / `AdditionalResearch` / `RangedAttack` / `StepMove` / `MeleeAttack` / `BuildFacility` / `Recruit` / `End` を含むランダム合法操作列（100 run 以上）を実行し、以下を全ステップ検証:
  - 不スタッキング（生存部隊位置一意）、体力範囲（0..initialHp）、行動枠範囲（0..maxSlotsThisTurn）、資源/科学非負、海/山の非領有・非施設・非遺跡探索。
  - `Navigation` 未解禁かつ `!seaPassable` の勢力は海マスに居ない（`P5-10`）。
  - 技術状態整合: `state.techs[p]` は重複なし・`TECH_IDS` 昇順、`techs[p]` にある全ての技術 `t` について `techFirstUnlockedTurn[t] !== null && techFirstUnlockedTurn[t] <= state.turn`。
  - `"Medieval"` を持つ勢力が居るなら必ず `status === "Finished" && victoryReason === "ScienceVictory"`、かつ決着後は全コマンドが `GameFinished` で拒否される。
  - 鏡映対称盤面（`grid7x7_hex` 等）において、`UnlockTech` / `AdditionalResearch` / `RangedAttack` を含む対称操作列を実行すると A/B の領有・資金・科学・技術・HP・行動枠・VP 内訳が鏡映対称に一致する（ファンブル/会心のシード固定条件含む）。

### 1-4. `tests/unit/core-purity.test.ts` 更新 & `docs/handoffs/tasks/M4b-T02-report.md`
- `core-purity.test.ts` が引き続き全 `src/core/*.ts` の DOM・IO・`Math.random`・時刻・`src/web` 非依存を検証していることを確認・必要なら M4b 関連の明示アサートを追加する。
- `docs/handoffs/tasks/M4b-T02-report.md` に `M4b-T02a`〜`M4b-T02c` の総括・検証結果・`M4b-T03` への引き継ぎを記載する。

---

## 2. 検証要件・成果物
- 実行してすべて終了コード `0`:
  1. `npm run typecheck`
  2. `npm test`
  3. `npm run build`
  4. `git diff --name-only formal/` が空、`tests/regressions/itf/` に `.gitkeep` のみ
- `docs/handoffs/tasks/M4b-T02-report.md` を作成し、日本語（バッククォート禁止・追加/更新テスト名一覧記載）でコミットする。
