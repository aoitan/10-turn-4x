# M6a-fix1: M6a-A01 監査指摘修正（記憶パレットの明度・彩度低下）

## 目的

Pass 1（Sol `SOL-01`）および Pass 2（Luna `LUNA-01`）の共通指摘を解消し、全8種（平地・森・丘・資源・未探索遺跡・探索済遺跡・海・山）の `Explored`（記憶）パレットが、対応する `Visible`（視界内）パレットより **知覚明度（CIELAB `L*`）と彩度（CIELAB `C*`・HSL `S`）の両方で確実に低い** ことを実装・テストともに保証する。

なお Pass 2 Question `LUNA-02`（Pass 2 初回実行時の隔離漏れ）は再監査（Codex Sol 統合再監査）をクリーンな隔離コピーで実施して解消する。本タスクではプロダクションコードとユニットテストのみ修正する。

## スコープ・禁止事項

- 修正対象は `src/web/board.ts` と `tests/unit/web-m6a-ui.test.ts`（および作業報告 `docs/handoffs/tasks/M6a-fix1-report.md`）のみ。
- `formal/`（20本の `.qnt`）・`src/core/`・`tests/mbt/`・`tests/regressions/itf/`（`.gitkeep` のみ）は **一切変更しない**。
- `npm run typecheck`・`npm run build`（Vite の pre-existing サーバ PID `73394` / port `5173` には絶対に触れない）・`npx vitest run tests/unit/web-*.test.ts tests/unit/messages.test.ts` が全て exit 0 となることを確認する。
- 日本語でコミットすること（コミットメッセージにバッククォートは使わない）。

## 修正内容（TDD Red → Green）

### 1. Red: `tests/unit/web-m6a-ui.test.ts` の `memoryPaletteTest` を拡張

`memoryPaletteTest` 内で、`FEATURE_FILL`（`Visible`）と `MEMORY_FEATURE_FILL` / `MEMORY_TERRAIN_FILL`（`Explored`）の全8種について sRGB → CIELAB (`L*`, `C*`) および霧色 `#44403c` との明度差を計算し、次をアサートするテストを追加する（最初は平地・森・丘で Red に落ちること）：

1. 8種すべての記憶色が互いに異なる（`Set.size === 8`）。
2. 8種すべての記憶色が対応する視界内色とも `#44403c`（霧）とも異なる。
3. **8種すべての記憶色で、CIELAB `L*` が視界内より厳密に低い（`memL < visL`）かつ 霧色 `#44403c` の `L*` より十分明るい（`memL > fogL + 30`）。**
4. **8種すべての記憶色で、CIELAB `C*` が視界内より厳密に低い（`memC < visC`）。**
5. 所有タイルの記憶時ティント `fill-opacity="0.14"`、`data-visibility="Explored"` が維持される。

まずテストのみ編集して `npx vitest run tests/unit/web-m6a-ui.test.ts` が平地・森・丘で失敗（Red）することを確認する。

### 2. Green: `src/web/board.ts` の `MEMORY_FEATURE_FILL` を更新

`src/web/board.ts` の `MEMORY_FEATURE_FILL`（平地・森・丘）を以下の通り調整する（他5種は `ΔL* < 0` かつ `ΔC* < 0` を既に満たすため据え置き、または同等以上の明瞭さを保つ）：

- `Plain`: `"#e6ecd8"` → `"#d2dec1"`（視界 `#d9f0b8` `L* 91.92 / C* 29.96` → `L* 86.90 / C* 15.78`、`ΔL* -5.03`、`ΔC* -14.18`、文字 `#57534e` とのコントラスト比 `5.43`）
- `Forest`: `"#b9cfbd"` → `"#9abaa2"`（視界 `#8fd19e` `L* 78.41 / C* 36.52` → `L* 72.62 / C* 17.81`、`ΔL* -5.78`、`ΔC* -18.71`、文字 `#57534e` とのコントラスト比 `3.60`）
- `Hill`: `"#d4c3ae"` → `"#c9b194"`（視界 `#deb887` `L* 77.02 / C* 30.84` → `L* 73.55 / C* 18.50`、`ΔL* -3.47`、`ΔC* -12.33`、文字 `#57534e` とのコントラスト比 `3.71`）

### 3. 検証と報告

1. `npx vitest run tests/unit/web-m6a-ui.test.ts`（Green）
2. `npm run typecheck`
3. `npm run build`
4. `npx vitest run tests/unit/web-*.test.ts tests/unit/messages.test.ts`
5. `git diff --name-only v0.5-m5c-approved..HEAD` に `formal/`, `src/core/`, `tests/mbt/` が含まれないこと、`tests/regressions/itf/` が `.gitkeep` のみであることを確認。
6. 作業報告 `docs/handoffs/tasks/M6a-fix1-report.md` を作成し、修正とテスト・ビルド結果を簡潔にまとめる。
7. 修正ファイルと報告をコミットせず残すかコミットするかは呼び出し元の指示に従う（今回は修正内容と `M6a-fix1-report.md` を日本語コミットメッセージ・バッククォートなしでコミットまで行う）。
