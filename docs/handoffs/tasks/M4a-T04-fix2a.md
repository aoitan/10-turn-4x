# タスク指示書：M4a-T04-fix2a（S05 F4探索範囲コメント整合 ＋ formal-jvm-tmpdir 安定化 ＋ 形式検証再生成）

- 対象フェーズ: M4a 独立監査対応（Reaudit 1 残件 fix2a）
- 担当モデル: Claude Code（Opus 5.5）
- 対象ファイル:
  - `formal/f4_domestic_combat.qnt`（コメント 2 箇所のみ）
  - `tests/unit/formal-jvm-tmpdir.test.ts`
  - 自動生成: `docs/handoffs/reports/m4a-verification.md`（`node scripts/run-m4a-quint-suite.mjs` による再生成）

## 0. 厳守事項

1. **M1〜M3 の 12 本の `.qnt` ファイルおよび `src/` 配下は変更禁止**。
2. `formal/f4_domestic_combat.qnt` はコメント 2 箇所の修正のみとし、ロジック・型・不変条件・時相性質の式やインスタンス値は一切変更しないこと。
3. 日本語コミット規約を厳守し、**コミットメッセージにはバッククォートを含めず**、追加・更新テスト一覧を記載すること。

---

## 1. 修正内容

### 1.1 `M4a-A01-S05`（Minor）：`formal/f4_domestic_combat.qnt` コメント 2 箇所の実設定整合

1. `formal/f4_domestic_combat.qnt` 483 行目付近（`f4_machine` 内 `PLOTTABLE` コメント）:
   - 現在: 「操作できる部隊（通常は UNIT_IDS。10T の縮約では A0 だけ、Witness では一部だけ）。建設・移動・攻撃に効く。」
   - 修正後: 実装（`f4_ten_turns` で `PLOTTABLE = Set()`）に合わせ、「操作できる部隊（通常は UNIT_IDS。10T の縮約 f4_ten_turns では空集合 Set()、f4_two_turns・f4_recruit・Witness では一部だけ）。建設・移動・攻撃に効く。」に訂正すること。
2. `formal/f4_domestic_combat.qnt` 1625–1627 行目付近（`f4_main` コメント）:
   - 現在: 1T 主設定の網羅列挙の中に「異種重ね置き」が含まれているが、1 部隊の移動前建設は 1 手番 1 回であり、同一マスへの異種重ね置き（2 回以上の手番が必要）や占領時防衛施設破壊は 1T 設定では完結しない。
   - 修正後: `f4_main` コメントの 1T 網羅列挙から「異種重ね置き」を外し、複数ターンを要する同一マスへの異種重ね置き・占領時防衛施設破壊は `W4-02`・`W4-03`（および複数ターン検査）で確認する旨を正確に記述すること。

### 1.2 `tests/unit/formal-jvm-tmpdir.test.ts` の並列テストタイムアウト安定化

- `tests/unit/formal-jvm-tmpdir.test.ts` 89 行目付近 `apalacheServerUsesSessionTmpTest`:
  - 47 ファイル並列 `npm test` 実行時に、子プロセス起動待ちが Vitest 既定の `5000ms` を稀に超過して失敗する現象が確認されている。
  - `it("apalacheServerUsesSessionTmpTest: ...", async () => { ... }, 15_000)` のように第 3 引数でタイムアウトを `15_000` に設定すること。

---

## 2. 検証とレポート出力

コメント変更により `formal/f4_domestic_combat.qnt` の SHA-256 が変わるため、以下を**必ず直列**で実行すること（Apalache と TLC の同時実行禁止）：

1. OS の `TMPDIR` 内にある `SANY*` 件数・一覧をスイート実行前後で比較し、新規 `SANY*` 増加が 0 件であることを確認する。
2. `node scripts/run-m4a-quint-suite.mjs` を実行し、23/23 PASS かつ `docs/handoffs/reports/m4a-verification.md` が自動更新されたことを確認する（手編集禁止）。
3. `shasum -a 256 formal/*.qnt formal/witnesses/*.qnt` を実行し、M1〜M3 の 12 本が `docs/handoffs/reports/m3-verification.md` と一致し、全 14 本が新 `docs/handoffs/reports/m4a-verification.md` と一致することを確認する。
4. `npm run typecheck && npm run quint:check && npm test && npm run mbt:f4:fresh && npm run build` がすべて exit 0 でパスすることを確認する。
5. `ls -la tests/regressions/itf/` が `.gitkeep` のみであることを確認する。
6. 上記の実測値・更新後 SHA-256・テスト件数を記載した `docs/handoffs/tasks/M4a-T04-fix2a-report.md` を作成し、日本語コミットメッセージ（バッククォート禁止）で `git commit` すること。
