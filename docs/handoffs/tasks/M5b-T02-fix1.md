# タスク定義書: M5b-T02-fix1 — M5b-A01 Pass 1 指摘（S01・S02）修正（TDD 厳守）

- **親ベースライン**: `4199361`（`M5b-A01` Pass 1 Sol / Pass 2 Luna 報告書コミット済み）
- **担当**: Claude Code（Opus 5.5 / `--model opus`）
- **主参照資料**:
  - [`docs/handoffs/audits/M5b-A01-sol-report.md`](../audits/M5b-A01-sol-report.md)（`S01`・`S02`）
  - [`docs/decisions/decision-log.md`](../../decisions/decision-log.md)（§11 `M5b-01`・`M5b-02`）
  - [`src/web/board.ts`](../../../src/web/board.ts)（L359〜384）・[`src/core/ai-runner.ts`](../../../src/core/ai-runner.ts)（L150〜180）

---

## 0. 絶対に守る制約
1. **形式モデル不変**: `formal/` 配下全 18 本の `.qnt` は一切変更しない。
2. **`PlayerObservation` 契約維持**: `src/core/observation.ts` および `tests/mbt/` は一切変更しない。
3. **スコープ維持**: `P2-UI-LAYOUT`・学習 AI・本番素材・BGM/SE は変更・混入しない。`index.html` のインライン SVG favicon と 390×844 タッチ 1 タップ選択/移動を維持する。
4. **TDD（Red → Green → Refactor）**: `S01` と `S02` について失敗する回帰テストを先に書いて Red を確認してから本体を修正し、Green にすること。
5. **回帰フォルダ・非バッククォート原則**: `tests/regressions/itf/` に `.gitkeep` 以外のファイルを残さない。コミットメッセージは日本語、バッククォート禁止、追加・更新したテスト名一覧を記載する。

---

## 1. 修正項目（`S01`・`S02`）

### `S01`（Major）: 再暗転した海マスの「〜」と「記憶」の SVG ラベル重なり解消
- **箇所**: [`src/web/board.ts`](../../../src/web/board.ts)（L359〜384 付近）
- **原因**: `tileTerrain === "Sea"` で記号 `〜` が `cy - 4`（size 20）に配置される一方、非陸 `Explored`（`memory === true`）の `記憶` が `cy - 19`（size 12）に配置され、縦方向が約 6.088 SVG 単位重なっていた。
- **修正方針**:
  - 海マスの `〜`・`記憶`・`航路 通:n`・行動マーク（`cy - 37`）・部隊（`cy + 31`）の行配置を整理し、全組合せ（`Sea` の `Visible` / `Explored` / `航路あり` / `部隊あり` / `行動マークあり`、および `Mountain` の `Explored`）で SVG `getBBox()` が互いに重ならず、ヘクス内にも収まる配置に直す。
  - 目安（`Land` の3行目 `cy - 1` と整合）:
    - 海 `〜`: `cy - 19`（例: fontSize 16〜18 で上端が `cy - 37` マークに掛からず、下端が `cy - 1` `記憶` に掛からない位置を Chrome 実測 `getBBox()` で厳密検証）
    - 海 `memory`（`Explored`）の `記憶`: `cy - 1`（`Land` の `memory` と同じ高さ、下段 `cy + 17` の `航路 通:n` とも分離）
    - 山 `memory`: `cy - 1` または `cy - 19`（重なり・はみ出しゼロ）
- **回帰テスト（`tests/unit/web-m5a-fog.test.ts` または `tests/unit/web-m5b-ai.test.ts`）**:
  - 海マスが `Explored`（`航路あり`・`部隊あり` を含む）の SVG で、`〜`・`記憶`・`航路 通:` の `y` 座標が重複せず別行に描画されること。

### `S02`（Minor）: 既知マス（非 `Unexplored`）での `ImpassableTerrain` が `blockedUnexploredTiles` に入らないよう修正
- **箇所**: [`src/core/ai-runner.ts`](../../../src/core/ai-runner.ts)（`stepAiPlayer` L154〜180 付近）
- **原因**: 不正な `decide` 差し替え関数が既知の山（`Visible` または `Explored`）へ `StepMove` / `MeleeAttack` して `ImpassableTerrain` で拒否された際、タイルの可視性を確認せず `blockedUnexploredTiles` に積んで再試行していた。
- **修正方針**:
  - `const context = buildAiDecisionContext(state, state.activePlayer, blocked)` を保持し、`result.reason === "ImpassableTerrain"` のリトライ条件に **`context.observation.tiles[retryTarget]?.visibility === "Unexplored"`** を必須追加する。
  - `Visible` または `Explored` の既知マスで `ImpassableTerrain` が出た場合は、`blockedUnexploredTiles` を汚さず直ちに `fallbackEnd`（`fallback: true`, `blockedUnexploredTiles` 増分なし）へ進むこと。従来の未探索マス上の `ImpassableTerrain` は従来どおり記憶＋再試行する。
- **回帰テスト（`tests/unit/core-m5b-ai.test.ts`）**:
  - `Visible` / `Explored` の山（または未解禁海）へ `ImpassableTerrain` を返す不正 `decide` を渡した場合、`blockedUnexploredTiles` に登録されず `fallback: true` で安全終了すること（従来の `Unexplored` 上の `ImpassableTerrain` 再試行＋`Navigation` クリアが維持されることも対照確認）。

---

## 2. 検証要件・報告
1. `shasum -a 256 formal/*.qnt formal/witnesses/*.qnt`（18 本無変更）
2. `npm run typecheck`
3. `npm run quint:check`
4. `npm test`
5. `npm run mbt:fresh` / `npm run mbt:f4:fresh` / `npm run mbt:f5:fresh` / `npm run mbt:f6:fresh`
6. `npm run build`
7. **実ヘッドレス Chrome 検証（3 ビューポート: `1440×1000`, `1280×720`, `390×844`）**:
   - Sol 指摘 `S01` の再現条件（4×5、霧 ON、手番視点、バランス、自動進行 ON の `ai-vs-ai` 決着全手＝特にターン 6〜7 の再暗転海マス `#4` を含む全フレーム）および海 `Explored`＋`航路` を含む場面すべてで、**SVG 全 `<text>`・マーカーの `getBBox()` 重なり `0`・ヘクス外はみ出し `0`・404 / `console.error` / `pageerror` `0`** を実測すること。
   - `human-vs-ai` 非公開維持・390×844 タッチ 1 タップ選択/移動・インライン SVG favicon を維持確認し、今回起動した Chrome / Vite / 一時ファイルをすべて削除すること（既存開発 Vite には触れない）。
8. `tests/regressions/itf/` が `.gitkeep` のみ確認。
9. `docs/handoffs/tasks/M5b-T02-fix1-report.md` を作成し、日本語（バッククォート禁止・追加/更新テスト名一覧記載）でコミットする。
