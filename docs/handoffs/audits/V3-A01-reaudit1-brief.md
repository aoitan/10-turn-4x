# 再監査指示書：V3-A01-reaudit1（V3-T04-fix1 修正検証および統合最終判定）

- 対象リポジトリ: `/Users/aoitan/workspace/100apps/10-turn-4x`
- ブランチ: `main`
- 担当監査役: **Codex GPT-6.2 Sol**（Pass 1 論理・形式検証・MBT・破壊テスト確認 ＋ Pass 2 指摘統合 ＋ 最終統合判定）
- 出力先: `docs/handoffs/audits/V3-A01-audit-report.md`

---

## 参照一次情報・前段監査ドキュメント

- 仕様・決定記録・用語集:
  - `docs/spec/game-design-v0.3-draft.md`
  - `docs/decisions/decision-log.md`（§6 `V3-01`〜`V3-10`、`ADR-V3-M1-01`）
  - `docs/decisions/open-questions.md`（§5 `V3-Q1`〜`V3-Q4`）
  - `docs/glossary.md`
- 形式モデル・スクリプト・ソース・テスト:
  - `formal/f1_turn_types.qnt`、`formal/f1_turn_types_tests.qnt`、`formal/f1_turn_movement.qnt`、`formal/witnesses/f1_turn_witnesses.qnt`
  - `scripts/f1-turn-witness.mjs`、`scripts/run-v3-quint-suite.mjs`、`docs/handoffs/reports/v3-verification.md`
  - `src/core/*.ts`、`src/web/*.ts`（新規 `src/web/focus.ts` を含む）
  - `tests/unit/*.test.ts`、`tests/mbt/**`（`tests/mbt/witness-set.ts`、`tests/mbt/fixtures/witnesses/`、`tests/mbt/fixtures/witness-alternates/`）
- 前回監査・修正指示・修正報告（無条件信用禁止・一次情報で裏取りすること）:
  - `docs/handoffs/audits/V3-A01-audit-brief.md`
  - `docs/handoffs/audits/V3-A01-sol-report.md`（Blocker 0, Major 3, Minor 2）
  - `docs/handoffs/audits/V3-A01-luna-report.md`（Blocker 0, Major 0, Minor 2）
  - `docs/handoffs/tasks/V3-T04-fix1.md`、`docs/handoffs/tasks/V3-T04-fix1-report.md`

---

## 再監査で確認すべき項目

1. **Sol Major 1（`scripts/f1-turn-witness.mjs` 状態デコード・遷移検証の厳格化）**:
   - `decodeState` がユニット全 8 項目・タイル全 3 項目・キー集合の一貫性を厳格に検証し、欠落・キー増減を弾くか。
   - `classifyTransitions` が規則準拠の次状態完全一致（残行動枠、MP 消費/リセット、`visitedThisTurn` 更新と再訪禁止、`A/B` 交替、ターン進行、撃破ユニット `pos === -1` 等）を強制し、前回監査で指摘した 8 種の偽造バイパスおよび同等の改変を実際に拒否するか。
2. **Sol Major 2（`scripts/f1-turn-witness.mjs` W-07 決着後凍結チェック）**:
   - `observable` と決着後 `"stay"` 遷移がユニット 8 項目すべて（`mp`, `actedThisTurn`, `hasMovedThisTurn`, `visitedThisTurn`, `stationedAtTurnStart` を含む）の不変を強制し、個別フィールド改変の否定テストおよび破壊検証で確実に検出されるか。
3. **Sol Major 3（`tests/mbt/f1-conformance.test.ts` & `tests/mbt/witness-set.ts`）**:
   - バイト列完全一致ではなく、「`W-01..W-08` の 8 本揃い・事象成立（`checkTurnWitness`）・TS コア全ステップ整合（`replayItfTrace`）」により別パスの合法反例も受容しつつ、欠損・余剰・偽反例・凍結破壊・TS不一致を拒否するか。
   - `tests/mbt/fixtures/witnesses/` と `tests/mbt/fixtures/witness-alternates/` が実物 Apalache 出力と矛盾なく動作し、固定パス依存の脆さが再発していないか。
4. **Sol Minor 1（`formal/f1_turn_movement.qnt` 負検査アクションの分離）**:
   - `stepMoveRevisiting` が再訪ガードのみを外しつつ `visitedThisTurn` 更新を保ち、`stayFinishedThawing` が通行回数に触れず MP 解凍のみを起こすよう分離され、意図する不変条件のみが破れることがテスト・検証で確認できるか。
5. **Sol Minor 2（`W-02` 2歩目領有化の所有権変化チェック）**:
   - `formal/witnesses/f1_turn_witnesses.qnt` と `scripts/f1-turn-witness.mjs` の双方が「2歩目到着タイルが移動前 `pre !== player`、手番終了時 `post === player`」を必須化し、もともと自領のタイルへの着地を弾くか。
6. **Luna Minor 1（`docs/glossary.md` 用語分離）**:
   - `stationedAtTurnStart`（`V3-08`/`D-07` M3 地形バフ用・往復判定非使用）と `visitedThisTurn`（`V3-Q3`/`#6` 往復・再訪禁止判定用）が明確に分離されているか。
7. **Luna Minor 2（`Escape` 時 DOM フォーカス解放と仕様整合）**:
   - `src/web/focus.ts` + `src/web/main.ts` が `Escape` 押下時に選択解除に加えて盤面ボタン上の DOM フォーカスを `blur()` で手放し（盤面外フォーカスは奪わない）、再描画でフォーカスを戻さず、カーソル保持かつ解放後の矢印/WASD/QEZC/Enter/Space 操作が継続するか。
   - `docs/spec/game-design-v0.3-draft.md` と `docs/glossary.md` の記載と実装・テスト（`tests/unit/web-focus.test.ts`, `tests/unit/web-boundary.test.ts`）に齟齬がないか（リスナー登録先の記述表現等も含め実コードと突合し、重要度があれば記録する）。
8. **再現性・形式検証ログ・リポジトリ健全性**:
   - `formal/*.qnt` 全 6 ファイルの実測 SHA-256 と `docs/handoffs/reports/v3-verification.md`（全 35 項目 PASS）が完全一致するか。
   - 単独ブロッキングコマンドで `npm run typecheck && npm run quint:check && npm test && npm run mbt:fresh && npm run build` がすべて exit 0 となるか。また `tests/regressions/itf/` にゴミが残っていないか（`git status --short` 確認）。
   - ※ Apalache と TLC は絶対に並列実行しないこと。長時間バックグラウンド出力のポーリングループ（tail 監視ループ等）は使わず、必要コマンドはブロッキング実行でそのまま完了を待つこと。

---

## 出力仕様（`docs/handoffs/audits/V3-A01-audit-report.md`）

`V3-A01-audit-brief.md` に準拠し、Pass 1・Pass 2・Reaudit1 の結果を統合した最終監査レポートを **`docs/handoffs/audits/V3-A01-audit-report.md`** に以下の章立てで出力すること：

1. `## 全体判定`（`**APPROVE**` または `**REQUEST_CHANGES**`、Blocker / Major / Minor / Question 件数）
2. `## 必須指摘一覧`（未解決項目がなければ「0件」と明記。`### 改善指摘`・解消済み 7 件の確認表を含む）
3. `## 質問/ADR候補`
4. `## 検証ログサマリー`（再実行コマンド、SHA-256 照合結果、破壊テスト・形式検査メトリクス要約）
5. `## 未検証範囲とM3へのリスク`

※ 終了時に `docs/handoffs/audits/V3-A01-audit-report.md` 以外の作業ツリー変更・一時ファイルを残さないこと。
