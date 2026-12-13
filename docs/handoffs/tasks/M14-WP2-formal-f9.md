# タスク仕様書: M14-WP2 — 新規形式モデル `F9`・TLC網羅探索・MBT・意図的変異テスト

- **タスクID**: `M14-WP2`
- **目的**: [`docs/spec/extension-architecture-and-effects.md`](../../spec/extension-architecture-and-effects.md) §5 に従い、拡張効果合成・`stackKey` 全順序・L2上書き・L4クランプ・0連鎖・紋章上限3＆代替ボーナス・段階別回復順（③首都陥落打ち切り含む）・霧秘匿を検証する新規 Quint モデル `formal/f9_extension_effects.qnt` を作成し、TLC 網羅探索・Witness・ITF-MBT・意図的変異テストをすべて通過させる。
- **参照正式仕様**:
  - `docs/spec/extension-architecture-and-effects.md`（§§4.1〜4.4, 5.1〜5.3）
  - `docs/m14-extension-roadmap.md`（§2 WP-2, §4.1）
- **依存タスク**: `M14-WP1`
- **実装担当モデル**: Claude Opus 5.5 (`--model opus`)
- **絶対禁止事項**: `formal/f0_*`〜`f8_*` および `formal/witnesses/f0_*`〜`f8_*` の凍結 20 本は 1 バイトも変更しないこと。

## 実装内容
1. `formal/f9_extension_effects.qnt`:
   - 有限モデル値域：戦闘/防御 `-2..+4`、割引/閾値 `-8..+4`、産出 `0..+4`、即時資金/科学 `0..+12`、回復 `0..+6`、道路閾値 `1..3`、紋章 `0..3`
   - 不変条件：スタック禁止、行動枠/MP、海非領有、決着後完全凍結、10T有限停止、0連鎖停止性、L2可換`min`置換、L3同一`stackKey`非累積・異種合算、L4クランプ（ダメージ>=1、コスト>=0、HP範囲、道路>=1）、紋章上限3＆重複時 `emblemOverflowFallback` 変換＆PRNG消費回数・プール長不変、霧秘匿（未探索効果・相手紋章・相手三択非漏洩）。
2. `formal/witnesses/f9_witnesses.qnt`:
   - 正例 Witness：同種資源2マス＋同値競合（入力順入替不変）、L2上書き競合、M9/M10非対称（経済-6/科学-4/初期技術/偵察初回1歩）、`CaptureHeal`（中立・敵領奪取）、回復順序（`CaptureHeal`→遺跡保留→③首都陥落打ち切り→④生産→⑤接続回復→⑤`TerrainRegenerate`）、複数遺跡キュー（継続局・首都陥落局）、紋章3→4＆重複代替ボーナス、公開観測同一2状態ペア非干渉。
   - 負例：霧漏洩・紋章4個目追加・`stackKey`二重加算・L4クランプ漏れが正しく検出されること。
3. スクリプト＆MBT：
   - `scripts/run-m14-f9-quint-suite.mjs`, `scripts/generate-f9-traces.mjs`, `scripts/m14-f9-mutations.mjs`
   - `tests/mbt/f9-{model,state-projection,replay-runner,conformance.test}.ts`
   - `package.json` に `formal:typecheck:f9`, `formal:test:f9`, `formal:simulate:f9`, `quint:verify:f9`, `mbt:f9:traces`, `mbt:f9:fresh` を追加。
   - 意図的変異テスト（`stackKey` 二重加算、紋章4個目許可、霧漏洩、L4クランプ欠落、段階別回復順序逆転の5種以上）が全件検出されること。
4. 検証レポート：`docs/handoffs/reports/m14-f9-verification.md` に TLC 生成/固有状態数・深さ・残キュー 0・OS `TMPDIR` 内 `SANY*` リークゼロ・変異全検出を記録。
