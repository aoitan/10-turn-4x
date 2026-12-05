# 独立品質監査指示書：M6a-A01（スマホ操作性・レイアウト改善・地形色分け視認性向上）

- **対象プロジェクト**: `/Users/aoitan/workspace/100apps/10-turn-4x`
- **監査対象**: M6a 完了状態（`M6a-T01`、最新コミット `e0f43fb`）
- **参照すべき正本・仕様資料**:
  - [`docs/m6a-ui-layout-plan.md`](../../m6a-ui-layout-plan.md)
  - [`docs/decisions/decision-log.md`](../../decisions/decision-log.md)（§13 `M6a-01`〜`M6a-05`）
  - [`docs/decisions/open-questions.md`](../../decisions/open-questions.md)（`P2-UI-LAYOUT`・`M6b-ZOOM`）
  - [`docs/glossary.md`](../../glossary.md)
  - [`docs/handoffs/tasks/M6a-T01-report.md`](../tasks/M6a-T01-report.md)
- **監査体制と出力**:
  1. **Pass 1（GPT-6.2 Sol）**: `docs/handoffs/audits/M6a-A01-sol-report.md` — 隔離コピー（`git archive HEAD`＋`node_modules`・`.tools` 参照リンク＋**Vite/Vitest キャッシュを隔離先へ設定**）上で、**実ヘッドレス Chrome 3 ビューポート（`1440×1000`, `1280×720`, `390×844` タッチ含む）** を中心に一次実測する：
     - `390×844` で `#board` 直下に `#turn-title`（`#end-turn`, `#recruit`）が配置され、間に詳細・経済・凡例が挟まらないこと（デスクトップ 2 カラムも維持）。
     - `390×844` タッチで `#board` を横スクロール（`scrollLeft > 0`）＋ページ縦スクロール（`scrollY > 0`）した状態で、**部隊のいない遠いマスと部隊マスの両方** をタップし、スクロール位置が 0 へ巻き戻らないこと＋カーソル移動＆ 1 タップ選択/移動が成立すること。
     - 7×7 盤面等で平地・森・丘・資源・遺跡（未/済）・海・山の視界内/記憶色分け、領有 A/B のティント＋太枠との両立、凡例色見本スウォッチ、未探索 `Unexplored` の非漏洩を確認。
     - 満杯徴兵時のボタン文言「`徴兵(8)・満杯(不発還元)`」と `#recruit-note` / `title`、および押下時の不発還元ログを確認。
     - `M5b` AI 対戦・`M5c` 遺跡選択パネル回帰、全 3 ビューポートの SVG `getBBox()` 重なり 0・はみ出し 0・`<rect` 0 件・404/console エラー 0・インライン SVG favicon 維持。
  2. **Pass 2（GPT-6 Luna）**: `docs/handoffs/audits/M6a-A01-luna-report.md` — 隔離コピー・隔離キャッシュ上で、`v0.5-m5c-approved..HEAD` に `formal/`（全 20 本 SHA-256 一致）・`src/core/`・`tests/mbt/` の変更が一切ないこと、`M6b`（マップ縮尺・ズーム／フィット／パン）・本番アート・BGM/SE が未混入であること、`rawStateBanTest`・`squareRemovedTest`・`docs/glossary.md` M6a 節整合、および `npm run typecheck`, `npm test`, `npm run build` の全終了コード 0、`tests/regressions/itf/` が `.gitkeep` のみ、OS `TMPDIR` `SANY*` 増加 0 を一次実測する。
  3. **統合判定（GPT-6.2 Sol）**: `docs/handoffs/audits/M6a-A01-audit-report.md` — Pass 1 と Pass 2 を統合し、`APPROVE` または `REQUEST_CHANGES`（`Blocker / Major / Minor / Question` 分類）を確定する。

---

## 0. 独立品質監査の厳守ルール
1. **隔離環境での一次実測**: `git archive HEAD` でリポジトリ外の隔離一時ディレクトリを作成し、`node_modules` と `.tools` を参照リンクしたうえで **Vite / Vitest のキャッシュ先（`cacheDir` 等）も必ず隔離先へ設定** して実行すること（元リポジトリの `node_modules/.vite` や、作業前から稼働している既存の Vite プロセスには絶対に触れない）。
2. **後片付けと無変更保証**: 完了後は一時ディレクトリと今回自分で起動した Chrome・Vite・Java プロセスを削除し、元リポジトリには担当監査報告書のみを残すこと（`tests/regressions/itf/` は `.gitkeep` のみ、OS `TMPDIR` の `SANY*` 増加 0）。

---

## 1. 判定基準
- **`APPROVE`**: Blocker 0 件 **かつ** Major 0 件 **かつ** Minor 0 件 **かつ** 未解決 Question 0 件。
- **`REQUEST_CHANGES`**: Blocker / Major / 未解決 Minor / 要仕様確認 Question がある場合（再現手順・ファイル行・最小修正案を記載）。
