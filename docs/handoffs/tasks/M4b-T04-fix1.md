# タスク定義書: M4b-T04-fix1 — 監査 M4b-A01 Pass 1 指摘（Minor S01・Minor S02）一括是正

- **親ベースライン**: `bbc6b02`（Pass 1 `M4b-A01-sol-report.md` / Pass 2 `M4b-A01-luna-report.md` コミット済み）
- **担当**: Claude Code（Opus 5.5 / `--model opus`）
- **根拠レポート**:
  - `docs/handoffs/audits/M4b-A01-sol-report.md`（Blocker 0・Major 0・**Minor 2**）
  - `docs/handoffs/audits/M4b-A01-luna-report.md`（PASS・指摘 0）

---

## 0. 絶対に守る制約
1. **既存 14 本（M1〜M4a）＋ `formal/witnesses/f5_witnesses.qnt` の不変性**: これら 15 本の `.qnt` の SHA-256 は 1 バイトも変えてはならない。S02 是正で編集してよい形式モデルは `formal/f5_tech_ranged.qnt` のみ。
2. **TDD（Red → Green → Refactor）**: S01・S02 それぞれ先に失敗（Red）を確認してから是正すること（S02 の Red は既存の `f5_navigation` / `stepSeaNoNavigation` / `propF5Transitions` が通過してしまう事象、`m4b-checks.mjs` に違反期待テストを足して失敗確認→モデル修正で通過とする手順でよい）。
3. **直列検証・OS TMPDIR 衛生**: Quint / Apalache / TLC を実行するときは必ず直列実行し（Apalache JVM 不在確認後に TLC）、OS `TMPDIR` の `SANY*` 残存数を増やさないこと。
4. **非バッククォート原則・日本語コミット**: コミットメッセージは日本語、バッククォート禁止、追加・更新したテスト名一覧を明記する。
5. **回帰フォルダ維持**: `tests/regressions/itf/` は `.gitkeep` のみ。

---

## 1. 是正対象（2 件）

### 1-1. Minor S01 — 初回ロードの `/favicon.ico` 404 解消
- `index.html` の `<head>` 内にインライン SVG Data URI 等の `<link rel="icon" ...>` を追加し、ブラウザの初回ロードで `/favicon.ico` の HTTP 404（CDP `Log.entryAdded` エラー）が発生しないようにする。
- 対応する単体テスト（例: `tests/unit/web-boundary.test.ts` または `tests/unit/web-m4b-messages.test.ts`）を追加し、`index.html` が有効な `rel="icon"`（非外部/ローカル完結）を持つことを固定する。
- 可能なら実 Chrome headless（CDP）＋ `vite build && vite preview` の新規プロファイルで `1440×1000` / `1280×720` / `390×844` 全ビューポートを開き、404 含むコンソールエラー・`Log.entryAdded` が 0 件、SVG 重なり・はみ出し 0 件であることを再確認する（測定後プロセス・一時ファイルは必ず掃除）。

### 1-2. Minor S02 — `formal/f5_tech_ranged.qnt` の `propF5Transitions`（`inTurnOk`）への進入可否検査追加
- **現状の問題（`M4b-A01-sol-report.md` §Minor S02）**:
  - `formal/f5_tech_ranged.qnt` の `inTurnOk` 非戦闘分岐が移動先タイルの `canEnter(k.cfg, k.g, b.techs.get(p), ...)` を検査していないため、`f5_navigation` ＋ `stepSeaNoNavigation` を `propF5Transitions` 単独で TLC 検証すると違反せず PASS（終了コード 0）してしまう。
- **修正要件**:
  1. `formal/f5_tech_ranged.qnt`:
     - `transitionOk` が既に受け取っている `aPos: UnitId -> TileId` を `inTurnOk` へ渡し（Quint temporal effect 制限回避のためレコード項目参照 `aUnits.get(id).pos` ではなく `aPos.get(id)` を使用する）、手番内で位置が変わりかつ盤上に残った部隊（`b.units.get(id).deployed and isAlive(b.units.get(id)) and aPos.get(id) != OFF_BOARD and aPos.get(id) != b.units.get(id).pos` 等）の行き先 `aPos.get(id)` が `canEnter(k.cfg, k.g, b.techs.get(p), aPos.get(id))` を満たすことを要求する（既存部隊の通常移動・近接撃破進入いずれにも成立する不変関係であり、正当な `f5_ranged_combat`〜`f5_ten_turns` すべてと整合することを確認する）。
  2. `scripts/m4b-checks.mjs` と `tests/unit/f5-tech-ranged-witness.test.ts`:
     - `M4B_CHECKS` に `f5-tlc-neg-sea-no-navigation-temporal`（`f5_navigation`, `stepSeaNoNavigation`, `[], ["propF5Transitions"]`, expected violation）を追加する（合計 35 項目になるなら `tests/unit/f5-tech-ranged-witness.test.ts` の件数・一覧アサートも追従更新する）。
  3. **F5 スイート完全再実行（直列）**:
     - `npm run quint:verify:m4b` を実行し、全 35 項目 PASS・全 6 インスタンス完走・`f5-tlc-neg-sea-no-navigation-temporal` が違反（終了コード 13）で捕捉されること、Witness `W5-01`〜`W5-08` との整合、OS `TMPDIR` `SANY*` 残存数が前後一致（+0）であることを確認する。
     - 再生成されたレポート `docs/handoffs/reports/m4b-verification.md`（更新後の `formal/f5_tech_ranged.qnt` SHA-256 を含む）および必要なら `tests/mbt/fixtures/m4b-witnesses/` との同期状態を確認する（`formal/f5_tech_ranged.qnt` のモデル定数・`W5` に変更がなければ Witness ハッシュも一致するはず）。
     - **注意**: `tests/mbt/f5-model.test.ts` 等が `formal/f5_tech_ranged.qnt` の定数や `m4b-verification.md` を参照していれば、すべて整合することを確認する。

---

## 2. 検証要件・成果物
以下すべて終了コード `0` を確認:
1. `npm run typecheck`
2. `npm run quint:check`
3. `npm run quint:verify:m4b`（35/35 PASS）
4. `npm test`
5. `npm run mbt:fresh`
6. `npm run mbt:f4:fresh`
7. `npm run mbt:f5:fresh`
8. `npm run build`
9. M1〜M4a 14本 `.qnt` + `formal/witnesses/f5_witnesses.qnt` の SHA-256 が完全に不変であること、`tests/regressions/itf/` に `.gitkeep` のみ、OS `TMPDIR` `SANY*` 新規残存 0 件。
10. `docs/handoffs/tasks/M4b-T04-fix1-report.md` を作成し、日本語（バッククォート禁止・追加/更新テスト名一覧記載）でコミットする。
