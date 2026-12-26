# M16-A01 独立品質監査ブリーフ（Issue #5 文明能力・ドロップ・戦支度・F11形式検証・MBT）

- **監査対象ブランチ**: `m16`（基準比較コミット: `8eb4e1d`）
- **監査対象範囲**:
  - コミット `cbb1f64`: M16 文明能力・ドロップ・戦支度（Issue #5）本体実装・仕様書・決定ログ・単体テスト
  - コミット `c3331b2`: プロジェクト状況ダッシュボード `docs/reports/project-status-m16.html`
  - 未コミット作業ツリー: F11（案A）形式検証・MBT・スクリプト・逆引き索引・ダッシュボード更新
    - `formal/f11_war_prep_and_abilities.qnt`
    - `formal/witnesses/f11_witnesses.qnt`
    - `scripts/f11-checks.mjs`
    - `scripts/run-f11-quint-suite.mjs`
    - `scripts/generate-f11-traces.mjs`
    - `scripts/run-all-quint-suites.mjs`
    - `tests/mbt/f11-conformance.test.ts`
    - `tests/mbt/fixtures/f11-witnesses/W11-01.itf.json`〜`W11-05.itf.json`
    - `tests/unit/formal-script-coverage.test.ts`
    - `package.json`
    - `docs/spec/v3-traceability.md`
    - `docs/reports/project-status-m16.html`
- **監査対象外（作業前・外部差分のため無視）**: `.mcp.json`、`AGENTS.md`、`GEMINI.md`
- **参照仕様・決定ログ**:
  - `docs/spec/current-rules.md`（§9 戦支度、§11 ルール設定・4島 Ruleset revision hash、§12 霧秘匿、§13 効果発生元）
  - `docs/decisions/decision-log.md`（§26 M16-D01〜M16-D05）
  - `docs/spec/v3-traceability.md`
  - `AGENTS.md`
- **監査担当**: Pass 1 = Codex `gpt-6.2-sol`（本監査・形式・統合）、再監査時 = `gpt-6-luna`
- **報告先**: `docs/handoffs/audits/M16-A01-sol-report.md`

## 必須監査観点

1. **戦支度（`warPrepBonus`）の規則と霧非漏洩**
   - 回復付き遺跡選択肢における排他分岐（負傷時＝通常回復のみ、HP 満タン時＝非累積の戦支度 `+1` 付与のみ）、`M15_RULE_CONFIG`（`warPrepAttackBonus: 0`）凍結互換。
   - 次の自発攻撃（近接・長距離）でのみ `+1` 発動・消費し、防御・反撃では発動・消費せず、ターン跨ぎで保持、撃破時に消滅すること。
   - `observation.ts`（`ObservedUnit.warPrepBonus`、`projectEventForViewer` の `warPrepBonus` マスク、`observedCombatSide`）、`ai.ts`、`ai-runner.ts`、`determinize.ts` が霧越しに非公開情報を漏洩しないこと。
2. **暫定 5 能力・ドロップ・図鑑・共通プロフィール保存（`src/core/civ-abilities.ts`）**
   - 暫定 5 能力が既存 18 `EffectSpec` のみで表現され、新たな効果プリミティブを混入していないこと。
   - `core-purity`（DOM/IO/Date/Math.random/console 禁止）・`web-boundary` 準拠。
   - 島×勝利理由別ドロップ表（`VpVictory` 汎用寄り）・決定論抽選、装備上限 3 / 手持ち上限 5 / 重複装備不可 / 超過破棄・入れ替え後も図鑑 `discovered` が保持される単調性。
   - 共通プロフィールストア（`10turn4x.profile.v1`、`schemaVersion: 1`、未知トップレベルキーを `extensions` へ保持）、破損データ時の安全フォールバック、既存 5 文明共存・互換テスト維持。
3. **F11 形式モデル・Witness・MBT の妥当性と凍結不変性**
   - `formal/f11_war_prep_and_abilities.qnt`・`formal/witnesses/f11_witnesses.qnt` の不変条件と Witness（`W11-01`〜`W11-05`）が空虚でなく、仕様と整合していること。
   - `tests/mbt/f11-conformance.test.ts` が実際の TS エンジン／観測射影／戦闘予測／イベントマスクを厳密に照合していること（モックごまかしや検証漏れがないこと）。
   - 凍結 F0〜F8（24本）および F9・F10 が無変更であり、`package.json`・`scripts/run-all-quint-suites.mjs`・`tests/unit/formal-script-coverage.test.ts` の統合漏れがないこと。
   - `f11_war_prep_machine` の終端・遷移設計に仕様上見逃している欠陥や誤誘導がないか（案Aの範囲内・範囲外の切り分け妥当性含む）。
4. **Web UI・sim CLI・ドキュメント整合**
   - 1 人プレイ時のデフォルト「育てる文明」と既存 5 文明切替 UI、ドロップ傾向ヒント・図鑑モーダル・リザルトドロップおよび超過解決 UI・HUD 紋章表示・`Escape` キー閉じる操作・勝利時 1 回限定ドロップ処理の整合。
   - HTML 描画での XSS / DOM 安全性（エスケープ漏れがないか）。
   - sim CLI（`--abilities-a` / `--abilities-b`）の入力検証・霧前提遵守。
   - `docs/spec/current-rules.md`・`docs/decisions/decision-log.md`・`docs/spec/v3-traceability.md`・`docs/reports/project-status-m16.html` の整合。

## 必須チェック（実装側で実施済みの参考値、監査側で独立に確認可能なら確認）

- `npm run typecheck` / `npm run build` / `npm test`（121/121 ファイル、3,799/3,799 テスト）
- `npm run formal:typecheck:f11` / `npm run formal:test:f11` / `npm run formal:simulate:f11`
- `npm run quint:verify:f11`（7/7、TLC 2 モデル `queued=0`、5 証人固定一致、凍結 24 本不一致 0、`SANY*` 新規 0）
- `npm run mbt:f11:fresh`（6/6、5 証人 + fresh 48 トレース再生）
- `npm run quint:verify:f9`（29/29）・`npm run mbt:f9:fresh`（37/37）・`npm run formal:mutation:f9`（18/18 検出）

## 合否基準と出力形式

- 所見は重要度 **`Blocker` / `Major` / `Minor` / `Question`** に分類し、それぞれ根拠（ファイルパス・行番号・コードまたはログ事実）と具体的な修正方針を示すこと。
- 確認できなかった項目（実行できなかったコマンド、未確認の実行環境・UI 等）は **未確認項目** として明示すること。
- 末尾に必ず **Blocker 件数・Major 件数・Minor 件数・Question 件数** と総合判定（**`APPROVE`** または **`REQUEST_CHANGES`**）を記載すること（`Blocker` または `Major` が 1 件以上なら `REQUEST_CHANGES`）。
- すべて **日本語 Markdown** で出力すること。本監査は read-only のため、リポジトリ内ファイルは編集しないこと。
