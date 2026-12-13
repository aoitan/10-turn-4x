# タスク仕様書: M14-A0-FIX-4 — `M14-A0-reaudit3-report.md` 残件7件の完全解消

- **担当**: Claude Code Sonnet (`--model sonnet`)
- **目的**: [`docs/handoffs/audits/M14-A0-reaudit3-report.md`](../audits/M14-A0-reaudit3-report.md) で要修正となった残件7件（`B-03`, `B-05`, `M-02`, `M-03`, `M-04`, `M-06`, `M-07`）を完全に解消し、`Verdict: APPROVE` を得る。
- **変更対象（ドキュメントのみ・`src/`, `formal/`, `tests/` は一切変更しない）**:
  - `docs/spec/extension-architecture-and-effects.md`
  - `docs/spec/archipelago-flavor-and-islands.md`
  - `docs/spec/ux-redesign-and-wireframes.md`
  - `docs/m14-extension-roadmap.md`
  - `docs/decisions/decision-log.md`

## 修正仕様（7件すべてを一字一句矛盾なく反映）

1. **B-03（正規化 JSON の数値キー問題解消）** — `extension-architecture-and-effects.md` §§1.3, 2:
   - JavaScript の `JSON.stringify` は整数形式の文字列キー（`"2"`, `"10"`）を数値順に並べてしまうため、「キーを並べ替えたオブジェクトを `JSON.stringify` する」という表現を廃止する。
   - 正しい定義：**再帰的正規シリアライザ `canonicalJson(value)`** を「オブジェクトの全キーを Unicode コードポイント順（`a < b ? -1 : a > b ? 1 : 0`）にソートし、`JSON.stringify` へオブジェクト丸ごと渡さず **`"{" + keys.map(k => JSON.stringify(k) + ":" + canonicalJson(obj[k])).join(",") + "}"` で直接連結する純粋関数**（配列要素順保持、プリミティブは `JSON.stringify`）」と定義する。
   - 検証済み既知テストベクトル（数値キー含むネストオブジェクト）を追加：
     - `canonicalJson({ id: "probe", nested: { "10": "x", "2": "y" } })` → **`'{"id":"probe","nested":{"10":"x","2":"y"}}'`**
     - 32-bit FNV-1a ハッシュ → **`"0e2c6007"`**（既存の `"{}"` → `"5465b825"`、`'{"id":"test"}'` → `"9fddad40"` も維持）。

2. **B-05（`fit` 選択時実測反映と D06 注記）** — `ux-redesign-and-wireframes.md` §§1, 3.1, 3.5 & `m14-extension-roadmap.md` §4.4 & `decision-log.md` §24 D06:
   - [`docs/handoffs/reports/m14-ux-baseline.md`](../reports/m14-ux-baseline.md) の最新実測値に合わせ、比較表の旧 UI 値を正確に揃える（スクロール条件「ページ縦スクロール `y=0`、選択時は `#board` の横自動スクロール仕様あり」を明記）：
     - Desktop `1280×800` `fit`（通常・選択とも）: 指標 A **44.44%**, 指標 B **41.61%**, 全36ヘクス可視 **可**
     - Mobile `390×844` `fit`（通常・選択とも）: 指標 A **27.84%**, 指標 B **23.93%**, 全36ヘクス可視 **可**
     - Mobile `390×844` `100%` 通常時: 指標 A **52.52%**, 指標 B **49.70%**, 全36ヘクス可視 **不可**
     - Mobile `390×844` `100%` 選択時: 指標 A **52.52%**, 指標 B **51.43%**, 全36ヘクス可視 **不可（33/36クリップ）**
   - `decision-log.md` §24 `M14-D06` に残っている「現行42.5%」および初回追補の「40.84%」について、「設計時の左列目安値（42.5%）および初回疎通時の参考値（40.84%）。同一条件の正式実測ベースラインは [`m14-ux-baseline.md`](../handoffs/reports/m14-ux-baseline.md)（Desktop `fit` 指標A 44.44% / 指標B 41.61%）を参照」と明記する。

3. **M-02（複数遺跡キュー Witness と島3本文への③打ち切り反映）** — `extension-architecture-and-effects.md` §5.3 & `archipelago-flavor-and-islands.md` §6.3:
   - `extension-architecture-and-effects.md` の Witness 表の「複数遺跡キュー」を2ケース（または明示条件）に分ける：
     - ① 継続局：最後の選択完了後に②〜⑤（③で首都陥落しない場合）が1回だけ走る。
     - ② 首都陥落局：最後の選択完了後、②補給→③首都陥落が成立した時点で即時決着（`status: "Finished"`）となり、④安定生産・⑤自動回復・`TerrainRegenerate` は一切走らない。
   - `archipelago-flavor-and-islands.md` §6.3 の島3効果説明にも、「手番末の③首都陥落で即決着した場合は、⑤段階の `TerrainRegenerate` を含む回復・生産は走らない」旨の例外を明記する。

4. **M-03（三択必須シナリオの提示数 `=== 3` 固定）** — `extension-architecture-and-effects.md` §§4.2, 4.4:
   - `validateCoreIslandManifest(manifest)` の三択必須シナリオ（遺跡あり＋三択運用島）検査条件を **`baseConfig.ruinsChoiceEnabled === true && baseConfig.ruinsCandidateCount === 3 && ruleset.ruinsPool.length >= 3`**（`>= 3` ではなく **`=== 3`** に厳密固定）に改める。
   - 検証ゲート（テスト）に「`ruinsChoiceEnabled: true` かつ `ruinsCandidateCount: 4`（プール長 5）の不正三択設定を `validateCoreIslandManifest` が `RangeError` で拒否するケース」を必須追加する。

5. **M-04（`F9` 保証範囲の誠実な統一）** — `extension-architecture-and-effects.md` §5.1 & `m14-extension-roadmap.md` §4.1:
   - §5.1 ⑤ および §5.1.1（ならびにロードマップ §4.1）から「`validateRuleset` の前提を通過した新規島なら無条件で共通不変条件が証明済みになる」と誤読され得る断定表現を完全に削除する。
   - 代わりに正確かつ誠実に統一する：「TLC が全探索で保証するのは `F9` 有限モデルが定義する盤面・パラメータ値域・同時キー数上限内の状態空間であり、MBT が保証するのは生成トレースに対する TypeScript 実装の 1 ステップ適合である。`F9` 有限モデルの境界を超える実島定義（6×6 盤面や任意組合せ）については、① `F9` で検証した代数則（可換 `min`・`stackKey` 全順序・L4 クランプ・0連鎖）との対応設計、② `validateCoreIslandManifest` による静的検証、③ `fast-check` プロパティテスト、④ 島別小型 Witness によって健全性を担保する」。

6. **M-06（WP-0 依存・M3 `grain` 担当・WP-7 依存の完全同期）** — `m14-extension-roadmap.md` §§1, 2, 4:
   - `m14-extension-roadmap.md` §2 表の WP-0 前提依存を `なし` ではなく **`M14-A0`（Phase 0 仕様監査 `APPROVE`）** に揃える（§1 DAG にも `A0 --> WP0` を追加）。
   - M3 `grain` 比較の担当を両文書（ロードマップ & `m14-goal-progress.md`）で一致させる：
     - **WP-1**：M3 プリセット互換フィクスチャ上の `grain` (`0/0/0`)・全旧資源バリアント一致検証。
     - **WP-4**：`classic_mediterranean` と島 1 の実定義に対する M10 全25文明比較・旧5盤面回帰検証。
   - `m14-goal-progress.md` の WP-8 依存列にはすでに `WP-6, WP-7（外部制約注記付き）` を反映済みなので、`m14-extension-roadmap.md` §2 と完全一致しているか確認する。

7. **M-07（バランスゲート CI・適用セルの完全統一）** — `m14-extension-roadmap.md` §§4.3, 5 & `decision-log.md` §24:
   - `m14-extension-roadmap.md` §5 監査表 `M14-A2` から旧表現の「Wilson CI」を完全に削除し、§4.3 と同じ **「正規近似 95% CI（`S ± 1.96 * sd / sqrt(N)`）」** に統一する。
   - `[35%, 65%]`（より具体的には無印ミラーの 95% CI が極端な偏り `[35%, 65%]` を大きく外れないこと）の区間チェックは **セル 1（全情報 MCTS 無印ミラー）とセル 2（霧あり `noisy-heuristic` 無印ミラー）のみに適用** し、**セル 3（特化文明 vs 無印）は点推定 `45.0%〜55.0%`（`±5pt`）**、**セル 4（`ismcts` vs `noisy-heuristic`）は点推定 `>= 50.0%` と `forcedCloseCount === 0` のみ** を合否条件とする旨を 4 対戦セル表と A2 監査表の両方に明記する。
   - `decision-log.md` §24 追補にも「第4回対応」としてこれら7件の確定を簡潔に追記する。

## 完了条件
- 上記7件すべてがドキュメント間で100%整合し、`src/`, `formal/`, `tests/` に新規変更が一切ないこと。
