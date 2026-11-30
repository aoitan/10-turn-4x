# 独立監査指示書：M4b-A01（3系統技術ツリー・技術伝播・追加研究・科学勝利・長距離攻撃）

- **対象プロジェクト**: `/Users/aoitan/workspace/100apps/10-turn-4x`
- **監査対象**: M4b 完了状態（`M4b-T01`〜`M4b-T04`、最新コミット `f75299e`）
- **参照すべき正本・仕様資料**:
  - [`docs/m4b-tech-ranged-plan.md`](../../m4b-tech-ranged-plan.md)
  - [`docs/decisions/decision-log.md`](../../decisions/decision-log.md)（§9 `M4b-01`〜`M4b-07`、`ADR-M4b-01`）
  - [`docs/decisions/open-questions.md`](../../decisions/open-questions.md)（特に `P2-UI-LAYOUT` の M4b 後回し合意）
  - [`docs/glossary.md`](../../glossary.md)
  - [`docs/handoffs/reports/m4b-verification.md`](../reports/m4b-verification.md)（参考対象。必ず形式モデル原本と実測ログで裏取りすること）
- **監査体制と出力**:
  1. **Pass 1（GPT-6.2 Sol）**: `docs/handoffs/audits/M4b-A01-sol-report.md` — 形式モデル `F5` / Witness 8本 / `F5` MBT（4,492ステップ＋33ミュータント） / TS コア破壊テスト / OS `TMPDIR` (`SANY*`) 衛生 / **実ヘッドレス Chrome DOM 検証（3ビューポート＋SVG `getBBox()`）**。
  2. **Pass 2（GPT-6 Luna）**: `docs/handoffs/audits/M4b-A01-luna-report.md` — 28種拒否理由・20種イベント・8項目VP・用語集整合・`src/core` 純粋性（`Math.random`/DOM/IO排除）・`M3_RULE_CONFIG` / `M4A_RULE_CONFIG` 後方互換・17キー伝播・M4b 範囲外（霧/AI/BGM/SE/P2-UI-LAYOUT）境界・隔離コピー上の全コマンド再実行。
  3. **統合判定（GPT-6.2 Sol）**: `docs/handoffs/audits/M4b-A01-audit-report.md` — Pass 1 と Pass 2 を統合し、`APPROVE` または `REQUEST_CHANGES`（`Blocker / Major / Minor / Question` 分類）を確定する。

---

## 0. 独立監査の厳守ルール
1. **完了報告を鵜呑みにしない**: 一次情報（`.qnt`、TS ソース、実コマンド結果、実ブラウザ Chrome 操作）のみを根拠とすること。
2. **隔離コピー運用**: リポジトリ外に `git archive HEAD` で隔離コピーを作って破壊テストや全検証を実行し、完了後は一時ディレクトリ・背景プロセス（Chrome / Java / Node / Vite）をすべて削除し、リポジトリの差分を監査報告書ファイルのみにすること。
3. **Quint / Apalache / TLC 直列実行**: Java プロセス不在を確認してから 1 本ずつ起動すること。
4. **回帰フォルダ維持**: `tests/regressions/itf/` に `.gitkeep` 以外のファイルを残さないこと。
5. **形式モデル不変検証**: 全 16 本（M1〜M4a 14本 + F5 2本）の `.qnt` の SHA-256 を検証すること。

---

## 1. 監査観点

### A. 形式モデル `F5`・プロセス衛生・モデル-実装照合（主に Pass 1 / Sol）
1. **全 16 本の `.qnt` 無改変確認**: M1〜M4a 14本および `formal/f5_tech_ranged.qnt` / `formal/witnesses/f5_witnesses.qnt` の SHA-256 が `m4a-verification.md`・`m4b-verification.md` と一致すること。
2. **`F5` と `ADR-M4b-01` の妥当性**: `f5_ranged_combat` / `f5_tech_spread` / `f5_domestic` / `f5_navigation` / `f5_medieval_victory` / `f5_ten_turns` の生ログ、22本負例、`W5-01`〜`W5-08` トレースの独立検証、`tests/mbt/models/f5_ranged_mbt.qnt` が元の `f5_machine` の純粋な部分関係であること、および OS `TMPDIR` 内の `SANY*` が新規リークしていないか確認する。
3. **TS コア境界と破壊テスト（`M4b-01`〜`M4b-07`）**:
   - 行動枠 0 の `UnlockTech`・先行コスト・中世前提2系統・即時 `ScienceVictory`（凍結＆VP計上 `M4b-07`②）・非伝播。
   - 技術伝播 `+2T` 境界、`Combat` 解禁/伝播時の中立/敵領首都除外＆自動防衛付与、`TechSpread.turn`/`seq` の一貫性。
   - `Navigation` 解禁前の海移動・海上敵近接攻撃拒否（`ImpassableTerrain`）・空の海山への `NoEnemyAtTarget` 順序、`seaPassable` と `unlockedTechs` の分離（`M4b-07`③）。
   - `Domestic` 施設 `+1`（接続・飛地双方）＆先着基礎のみ（`C-03`）。
   - `RangedAttack`: `Combat` 解禁・歩行前限定・距離ちょうど 2（山越し・海上の敵含む `M4b-07`①）・会心なし/PRNG 不変・撃破時非進入＆非通行増・補給再計算・防衛施設あり生存時のみ長距離反撃（攻撃側森/防衛軽減、最低 1、致死反撃消滅）。
   - `AdditionalResearch`: 行動枠 1＋資金 4、`rngState` 決定論 1 回進み・通常 +4 / ファンブル +2、`maxSlotsThisTurn` 手番内固定（`D-05`）。
   - 独自破壊テストを隔離コピーで実行し、TS 単体テストまたは `F5` MBT が偽陰性なしに捕捉できるか確認する。

### B. 実ブラウザ（Headless Chrome）3 ビューポート DOM・SVG・操作検証（主に Pass 1 / Sol）
隔離コピーで本番ビルド（または Vite dev）を起動し、実 Chrome で以下を操作・実測する:
1. **3 ビューポート検証（`1440×1000`, `1280×720`, `390×844`）**:
   - 全 SVG ラベル・バッジ・`射(n)`・`歩`・`攻(n)`・施設バッジ・海上ユニット・航路表示の `getBBox()` に重なり・六角形外はみ出しがないか。
   - 技術パネル（4 技術ボタン＋状態・コスト・伝播予定表示＋追加研究ボタン）・HUD（解禁技術・8 項目 VP）が適切に表示され、コンソールエラーが 0 であること。
2. **対話操作・キーボードフォーカス**:
   - 技術解禁・追加研究ボタン押下時に無効化されても `document.activeElement` が `BODY` へ落ちないこと（`pickFocusFallback`）。
   - `Tab` / 矢印 / WASD / `QEZC` / `Enter` / `Space` / `Esc` による選択・移動・長距離射撃・解除・`scroll-to-reveal`。
   - 無制限入力テストモード（`#unchecked`）で長距離・技術系拒否理由が確認できること。
   - **スコープ注記**: `open-questions.md` の `P2-UI-LAYOUT`（スマホ幅での手番終了/徴兵ボタンまでの距離・タップ時左上戻り・不発ボタン表記）は M4b 対象外の合意事項であるため、既知仕様として扱うこと。ただし 390×844 での SVG 描画崩れ・横スクロール破綻・操作不能がある場合は指摘すること。

### C. 文言・用語集・規約・全コマンド再実行（主に Pass 2 / Luna + Sol 統合）
1. **28 種拒否理由・20 種イベント・4 種撃破原因・8 項目 VP・`docs/glossary.md` 完全一致**（古い「20種」「M4b未実装」記述の残存禁止）。
2. **`src/core/` 純粋性と後方互換**: `Math.random`・DOM・IO・時刻非依存、`src/core`→`src/web` 逆依存なし、`M3_RULE_CONFIG` と `M4A_RULE_CONFIG` が無傷であること、霧・AI・BGM/SE が未混入であること。
3. **隔離コピーでの全コマンド終了コード 0**:
   - `npm run typecheck`
   - `npm run quint:check`
   - `npm test`
   - `npm run mbt:fresh`
   - `npm run mbt:f4:fresh`
   - `npm run mbt:f5:fresh`
   - `npm run build`
   - `tests/regressions/itf/` に `.gitkeep` のみ

---

## 2. 判定基準
- **`APPROVE`**: Blocker 0 件 **かつ** Major 0 件 **かつ** Minor 0 件（または合理的根拠に基づく明示的受容）。
- **`REQUEST_CHANGES`**: Blocker / Major / 未解決 Minor がある場合（再現手順・ファイル行・最小修正案を記載）。
