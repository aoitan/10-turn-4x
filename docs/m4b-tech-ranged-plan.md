# M4b 実装・形式検証計画：3系統技術ツリー・技術伝播・追加研究・科学勝利・長距離攻撃

- 基準ベースライン：`v0.4-m4a-approved`（`db12243`）
- 仕様根拠：[`docs/decisions/decision-log.md`](decisions/decision-log.md) §9（`M4b-01`〜`M4b-06`）、[`docs/decisions/open-questions.md`](decisions/open-questions.md)

---

## 1. M4b スコープ境界

### M4b に含めるもの
1. **3 系統＋中世技術ツリー（`M4b-01` / `M4b-02`）**:
   - `TECH_IDS = ["Combat", "Navigation", "Domestic", "Medieval"]`
   - `UnlockTech { tech }` は行動枠 `0`、必要科学を即時消費（`Combat`: `6`、`Navigation`: `6`、`Domestic`: `6`、`Medieval`: `10`・先行 3 系統のうち 2 系統以上解禁が前提）。
   - `Combat`: 長距離攻撃解禁・防衛施設建設解禁（M4b 既定 `defenseRequiresCombatTech: true`）・解禁/伝播時に自軍首都が自領かつ防衛未設置なら防衛施設を自動付与。
   - `Navigation`: 当該勢力による海マス進入・海戦・航路化を解禁（確認用「海へ進入可」トグル `seaPassable = true` のときは初期解禁扱い。海マスは非領有・施設不可・生産不可）。
   - `Domestic`: 自軍の経済施設・科学施設の安定生産を各 `+1` 上乗せ（接続 `+3` / 飛地 `+2`。先着収入は地形基礎のみを維持 `C-03`）。
   - `Medieval`: 伝播対象外。解禁即座に `ScienceVictory`（`status = "Finished"`, `winner`, `victoryReason = "ScienceVictory"`, 凍結）で決着。
2. **技術伝播（`M4b-03`）**: 先行 3 系統について、世界初解禁ターン `T0` から 2 ターン後（`turn >= T0 + 2`）の未解禁勢力の手番開始時に自動普及（`TechSpread`）。`Combat` 伝播時も首都自動防衛付与を適用。
3. **追加研究と決定論ファンブル（`M4b-04`）**: `AdditionalResearch` で行動枠 `1`＋資金 `4` を消費し、決定論 PRNG（`rngState`）により通常（85%）科学 `+4`、ファンブル（15%）科学 `+2` を加算（`AdditionalResearchCompleted`）。
4. **長距離攻撃＆防衛施設長距離反撃（`M4b-05` / `M4a-08`）**: `RangedAttack { unitId, targetTile }`。`Combat` 解禁必須、歩く前（`!actedThisTurn && !hasMovedThisTurn && mp === moveLimit`）かつ行動枠 `1` 消費・行動後は `actedThisTurn = true, mp = 0`。グラフ最短距離ちょうど `2` ヘクス（山越し可）・敵生存部隊占有マスのみ対象。会心なし。先制ダメージ `max(1, 2 + 丘+1(手番開始時滞在のみ) - 森-1 - 防衛-1)`、撃破時も進入せず通行増加なし。防衛側生存かつ目標マスに防衛施設ありのときのみ長距離反撃 `max(1, 2 - 攻撃側森-1 - 攻撃側防衛-1)`。
5. **10T 総合 VP 拡張・後方互換（`M4b-06`）**: 既存 7 項目＋解禁技術数 × `vpPerTech (5)`。`M4A_RULE_CONFIG`（`techEnabled: false` 等）と `M3_RULE_CONFIG` を保持し、M1〜M4a の全既存モデル・テスト・MBT の後方互換を維持する。
6. **形式モデル `F5`・MBT・Web UI・独立監査 `M4b-A01`**: `formal/f5_tech_ranged.qnt`、`formal/witnesses/f5_witnesses.qnt`（`W5-01`〜`W5-08`）、F5 MBT 照合・20 種以上ミュータント、Web 技術パネル・長距離「射」表示・`docs/glossary.md` 更新、Codex 監査（Pass 1 + Pass 2 → `APPROVE`）。

### M4b に含めないもの（P2 / 本番開発送り）
- スマホ実機向け本番レイアウト改修（ボタン配置距離・タップ時スクロール戻り・徴兵ボタン不発予告表現）
- ハイブリッド霧（Fog of War）・AI 対戦・BGM/SE・次時代引き継ぎ

---

## 2. M4b パラメータ表（`RuleConfig` 2 倍整数スケール）

| キー | M4b 既定値 | M4a 互換値 (`M4A_RULE_CONFIG`) | 用途 |
|---|---:|---:|---|
| `techEnabled` | `true` | `false` | 技術ツリー・伝播・追加研究の有効化 |
| `defenseRequiresCombatTech` | `true` | `false` | 防衛施設建設に `Combat` 解禁を要するか |
| `rangedRequiresCombatTech` | `true` | `false` | 長距離攻撃に `Combat` 解禁を要するか |
| `combatTechCost` / `navigationTechCost` / `domesticTechCost` | `6` / `6` / `6` | `6` / `6` / `6` | 先行 3 系統の科学コスト |
| `medievalTechCost` | `10` | `10` | 中世技術の科学コスト |
| `medievalRequiredTechs` | `2` | `2` | 中世技術解禁に必要な先行系統数 |
| `techSpreadDelayTurns` | `2` | `2` | 技術伝播までの遅延ターン数 |
| `domesticFacilityBonus` | `1` | `0` | 内政技術による経済/科学施設安定生産加算 |
| `additionalResearchCost` | `4` | `4` | 追加研究の資金コスト |
| `additionalResearchSuccessScience` | `4` | `4` | 追加研究通常成功時の獲得科学 |
| `additionalResearchFumbleScience` | `2` | `2` | 追加研究ファンブル時の獲得科学 |
| `researchFumbleRatePercent` | `15` | `0` | 追加研究ファンブル確率（0〜100） |
| `rangedAttackPower` | `2` | `2` | 長距離攻撃の基本先制ダメージ |
| `rangedCounterPower` | `2` | `2` | 防衛施設による長距離反撃の基本ダメージ |
| `vpPerTech` | `5` | `0` | 10T VP の解禁技術 1 つあたり配点 |

---

## 3. 新規型・拒否理由・イベント一覧（TS コア追加分）

- **型 (`types.ts`)**: `TechId = "Combat" | "Navigation" | "Domestic" | "Medieval"`、`VictoryReason` に `"ScienceVictory"`、`UnitCommand` に `RangedAttack` / `UnlockTech` / `AdditionalResearch`。
- **拒否理由 (`types.ts` `COMMAND_REJECTION_REASONS`)**:
  - `TechDisabled`（技術・追加研究無効設定）
  - `TechAlreadyUnlocked`（指定技術を解禁済み）
  - `TechPrerequisiteNotMet`（中世技術の前提2系統未達）
  - `InsufficientScience`（科学不足）
  - `DefenseTechRequired`（防衛施設建設に戦闘技術未解禁）
  - `RangedTechRequired`（長距離攻撃に戦闘技術未解禁）
  - `MovedBeforeRangedAttack`（移動・行動後の長距離攻撃禁止）
  - `NotInRangedRange`（距離ちょうど2ヘクス以外への長距離攻撃）
- **イベント (`events.ts` `GAME_EVENT_KINDS`)**:
  - `RangedCombatResolved`（先制・地形/防衛軽減・長距離反撃・撃破有無）
  - `TechUnlocked`（`player`, `tech`, `cost`, `newScience`, `capitalDefenseGranted`）
  - `TechSpread`（`player`, `tech`, `firstUnlockedTurn`, `capitalDefenseGranted`）
  - `AdditionalResearchCompleted`（`player`, `cost`, `scienceGained`, `isFumble`, `newTreasury`, `newScience`）

---

## 4. `F5` 形式モデル検証性質（`P5-01`〜`P5-12`）と Witness（`W5-01`〜`W5-08`）

- **不変条件**:
  - `P5-01`〜`P5-05`: ユニット不重複・位置/HP整合・領有/海非領有/施設一意/防衛施設占領破壊・資源/遺跡整合・行動枠手番内固定。
  - `P5-06`: 技術状態整合（解禁済み集合と `techFirstUnlockedTurn` の整合、中世技術は先行 2 系統以上かつ `Medieval` 解禁済みなら必ず `Finished / ScienceVictory`）。
  - `P5-07`: 長距離攻撃制約（歩く前・`Combat` 解禁・距離ちょうど 2・会心なし・進入なし・通行増加なし・防衛施設時のみ長距離反撃）。
  - `P5-08`: 攻撃・防衛・地形バフ・最低ダメージ 1・致死反撃消滅。
  - `P5-09`: 勝利条件整合（首都陥落・経済勝利・科学勝利・10T VP / Draw）。
  - `P5-10`: `Navigation` 未解禁勢力は海マスに存在・進入しない（`seaPassable = false` 時）。
  - `P5-11`: 決着後凍結。
  - `P5-12`: 10T 以内の必ず決着（`weakFair` 時相）。
- **Witness (`W5-01`〜`W5-08`)**:
  - `W5-01`: `Combat` 解禁（首都自動防衛）→ 山越し距離 2 長距離攻撃
  - `W5-02`: 防衛施設付き敵への長距離攻撃＋長距離反撃（双方ダメージ確認）
  - `W5-03`: `Navigation` 解禁 → 海マス進入＆累計2回で航路化
  - `W5-04`: `Domestic` 解禁 → 経済・科学施設への `+1` 増産適用
  - `W5-05`: 先行技術の 2 ターン後自動伝播（`Combat` 伝播による相手首都防衛付与を含む）
  - `W5-06`: `AdditionalResearch` の通常（+4）および 0.5 倍ファンブル（+2）双方
  - `W5-07`: 先行 2 系統 → `Medieval` 解禁による即時 `ScienceVictory`
  - `W5-08`: `Combat` 未解禁時の防衛建設不可・解禁後建設可能＋`Medieval` 非伝播（または未解禁側への非伝播）境界

---

## 5. タスク構成と担当モデル

1. **`M4b-T01`（Opus 5.5）**: `formal/f5_tech_ranged.qnt`・`formal/witnesses/f5_witnesses.qnt`・`scripts/{m4b-checks,f5-tech-ranged-witness,run-m4b-quint-suite}.mjs`・`docs/handoffs/reports/m4b-verification.md`・`tests/unit/f5-tech-ranged-witness.test.ts` + 軽量ゲート 1
2. **`M4b-T02a`（Sonnet 5.5）**: `src/core/{types,ruleset,events,map-graph}.ts` + 単体テスト
3. **`M4b-T02b`（Opus 5.5）**: `src/core/{validation,economy,victory,resolver,engine}.ts` + `M4A_RULE_CONFIG` 互換整合 + 単体テスト
4. **`M4b-T02c`（Sonnet 5.5）**: 7×7 M4b シナリオ / ルール伝播 / `fast-check` 性質テスト / `core-purity.test.ts` 更新
5. **`M4b-T03`（Opus 5.5）**: `scripts/generate-f5-traces.mjs`・`tests/mbt/f5-*.ts`・20 種以上ミュータント + 軽量ゲート 2
6. **`M4b-T04`（Sonnet 5.5）**: Web UI（技術ツリーパネル・追加研究・長距離射程「射」選択・HUD/ログ/詳細・用語集）＋ Web 単体テスト
7. **`M4b-A01`（Codex GPT-6.2 Sol / GPT-6 Luna）**: 独立監査・是正ループ（`APPROVE` まで）＋ Step 6 最終確認
