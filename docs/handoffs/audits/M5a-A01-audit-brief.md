# 独立監査指示書：M5a-A01（ハイブリッド霧・プレイヤー別観測射影・情報漏洩ゼロ検証）

- **対象プロジェクト**: `/Users/aoitan/workspace/100apps/10-turn-4x`
- **監査対象**: M5a 完了状態（`M5a-T01`〜`M5a-T04`、最新コミット `0962287`）
- **参照すべき正本・仕様資料**:
  - [`docs/m5a-hybrid-fog-plan.md`](../../m5a-hybrid-fog-plan.md)
  - [`docs/decisions/decision-log.md`](../../decisions/decision-log.md)（§10 `M5a-01`〜`M5a-06`、`ADR-M5a-01`）
  - [`docs/decisions/open-questions.md`](../../decisions/open-questions.md)（`D-10` 確定、`P2-UI-LAYOUT` の後回し合意）
  - [`docs/glossary.md`](../../glossary.md)
  - [`docs/handoffs/reports/m5a-verification.md`](../reports/m5a-verification.md)（参考対象。必ず形式モデル原本と実測ログで裏取りすること）
  - [`docs/handoffs/tasks/M5a-T01-report.md`](../tasks/M5a-T01-report.md) / [`M5a-T02-report.md`](../tasks/M5a-T02-report.md) / [`M5a-T03-report.md`](../tasks/M5a-T03-report.md) / [`M5a-T04-report.md`](../tasks/M5a-T04-report.md)
- **監査体制と出力**:
  1. **Pass 1（GPT-6.2 Sol）**: `docs/handoffs/audits/M5a-A01-sol-report.md` — 全 18 本 `.qnt` SHA-256、`F6` / `ADR-M5a-01` / `W6-01`〜`W6-06` / `F6` MBT（27 種霧ミュータント・複合手番）・非干渉破壊テスト・OS `TMPDIR`（`SANY*`）衛生・**実ヘッドレス Chrome DOM 検証（3 ビューポート＋SVG `getBBox()`＋霧情報漏洩 0＋404/console エラー 0）**。
  2. **Pass 2（GPT-6 Luna）**: `docs/handoffs/audits/M5a-A01-luna-report.md` — `projectObservation` / `isEventObservableBy` / `projectEventsForPlayer` 網羅性と漏洩経路精査（特に `M5a-T04-report.md` 記載の「残る制約」の仕様整合確認）、`src/core` 純粋性、`M3_RULE_CONFIG` / `M4A_RULE_CONFIG` / `M4B_RULE_CONFIG` 後方互換、用語集整合、M5a 範囲外（M5b AI / P2-UI-LAYOUT / 本番素材 / BGM・SE）境界、隔離コピー上の全 8 コマンド再実行。
  3. **統合判定（GPT-6.2 Sol）**: `docs/handoffs/audits/M5a-A01-audit-report.md` — Pass 1 と Pass 2 を統合し、`APPROVE` または `REQUEST_CHANGES`（`Blocker / Major / Minor / Question` 分類）を確定する。

---

## 0. 独立監査の厳守ルール
1. **完了報告を鵜呑みにしない**: 一次情報（`.qnt`、TS ソース、実コマンド結果、実ブラウザ Chrome 操作）のみを根拠とすること。
2. **隔離コピー運用**: リポジトリ外に `git archive HEAD` で隔離コピー（`artifacts/` が必要なら生成またはコピー）を作って破壊テストや全検証を実行し、完了後は一時ディレクトリ・背景プロセス（Chrome / Java / Node / Vite）をすべて削除し、リポジトリの差分を監査報告書ファイルのみにすること。
3. **Quint / Apalache / TLC 直列実行**: Java プロセス不在を確認してから 1 本ずつ起動すること。
4. **回帰フォルダ維持**: `tests/regressions/itf/` に `.gitkeep` 以外のファイルを残さないこと。
5. **形式モデル不変検証**: 全 18 本（M1〜M4b 16 本 + F6 2 本）の `.qnt` の SHA-256 を検証すること。

---

## 1. 監査観点

### A. 形式モデル `F6`・プロセス衛生・モデル-実装照合（主に Pass 1 / Sol）
1. **全 18 本の `.qnt` 無改変確認**: M1〜M4b 16 本および `formal/f6_hybrid_fog.qnt` / `formal/witnesses/f6_witnesses.qnt` の SHA-256 が `m4b-verification.md`・`m5a-verification.md` と一致すること。
2. **`F6` と `ADR-M5a-01` の妥当性**: `f6_fog_basics` / `f6_fog_redark` / `f6_fog_unit_sight` / `f6_fog_ranged_sight` / `f6_fog_economy` / `f6_fog_misfire` / `f6_fog_vp_finish` / `f6_fog_science_finish` / `f6_fog_nofog` の性質・Witness `W6-01`〜`W6-06`・負例・`tests/mbt/models/f6_fog_mbt.qnt`（`ADR-M5a-01` 補完含む）を検証し、OS `TMPDIR` 内の `SANY*` が新規リークしていないか確認する。
3. **TS コア境界と非干渉・破壊テスト（`M5a-01`〜`M5a-06`, `D-10`）**:
   - 3 段階視認（`Unexplored` / `Explored` / `Visible`）と凍結スナップショット（視界外の敵行動で不変、再接近で更新）。
   - ハイブリッド視界（自領陸周囲 1＋未移動部隊周囲 1＋移動済み部隊通過マス本体のみ、手番終了で周囲 1 開放、両首都初期探索）。
   - 1 歩外敵部隊視認（`Unexplored` 下地上の敵ユニット露出・2 歩外非露出・消滅済み非露出・歩行前長距離攻撃との整合）。
   - 秘匿情報（相手経済・`vpBreakdown`・相手手番 `remainingSlots` / `maxSlotsThisTurn` の `null` 化・決着時および `fogEnabled: false` 時全公開）。
   - 独自非干渉破壊テストおよび `F6` 27 種ミュータントが偽陰性なしに検出されるか確認する。

### B. 実ブラウザ（Headless Chrome）3 ビューポート DOM・SVG・非漏洩検証（主に Pass 1 / Sol）
隔離コピーで Vite サーバ（または本番ビルド）を起動し、実 Chrome で以下を操作・実測する:
1. **3 ビューポート検証（`1440×1000`, `1280×720`, `390×844`）**:
   - 霧 ON（既定）で `Unexplored`（暗色・`?`）、`Explored`（淡色・`記憶`）、1 歩外敵部隊（`data-unit-seen`）、`攻(?)` / `射(?)`、相手経済 `?`、`remainingSlots` 非公開が正しく表示され、SVG 全 `<text>` / マーカーの `getBBox()` に重なり・六角形外はみ出しが 0 件であること。
   - 404 / `console.error` / `pageerror` が 0 件であり、`index.html` のインライン SVG favicon が維持されていること。
2. **視点切替・操作・漏洩ゼロ確認**:
   - `#view-mode`（`active` / `A` / `B` / `God`）と `#fog-enabled`（ON / OFF）の切替、非手番視点での読み取り専用（行動ボタン無効・ハイライト非表示・拒否理由非露出）、ログフィルタ（相手の秘匿行動・拒否ログ非露出）、`Explored` の相手首都上で敵が行動しても画面・DOM に一切変化が漏れないこと。
   - フォーカス退避・キーボード操作に問題がないこと（`P2-UI-LAYOUT` の既知対象外事項は除外しつつ 390×844 で破綻がないこと）。

### C. イベントフィルタ・規約・後方互換・全コマンド再実行（主に Pass 2 / Luna + Sol 統合）
1. **イベントフィルタ・拒否理由・用語集・残制約の評価**:
   - `isEventObservableBy` / `projectEventsForPlayer` 全分岐、`M5a-T04-report.md` 記載の残制約（`Explored`/`Unexplored` 敵への自軍攻撃後の戦闘ログ補正等）に計画違反や不自然な情報漏洩がないか（例: 視界外移動・相手経済数値・相手施設建設/徴兵/研究が一切漏れないか）精査する。
   - `docs/glossary.md` と UI 文言の整合性を確認する。
2. **`src/core/` 純粋性と後方互換・範囲外境界**:
   - `Math.random`・DOM・IO・時刻非依存、`src/core`→`src/web` 逆依存なし。
   - `M3_RULE_CONFIG` / `M4A_RULE_CONFIG` / `M4B_RULE_CONFIG` 後方互換維持（`fogEnabled: false`）、`DEFAULT_RULE_CONFIG.fogEnabled === true`。
   - `M5b`（AI 対戦）・`P2-UI-LAYOUT`・本番素材・BGM/SE が未混入であること。
3. **隔離コピーでの全コマンド終了コード 0**:
   - `npm run typecheck`
   - `npm run quint:check`
   - `npm run formal:tlc`（または F6 TLC インスタンス群の独立確認）
   - `npm test`
   - `npm run mbt:fresh`
   - `npm run mbt:f4:fresh`
   - `npm run mbt:f5:fresh`
   - `npm run mbt:f6:fresh`
   - `npm run build`
   - `tests/regressions/itf/` に `.gitkeep` のみ

---

## 2. 判定基準
- **`APPROVE`**: Blocker 0 件 **かつ** Major 0 件 **かつ** Minor 0 件（または合理的根拠に基づく明示的受容）。
- **`REQUEST_CHANGES`**: Blocker / Major / 未解決 Minor がある場合（再現手順・ファイル行・最小修正案を記載）。
