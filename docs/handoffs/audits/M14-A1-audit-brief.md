# M14-A1 独立品質監査ブリーフ（コア基盤・効果・F9形式検証・AI境界・4島定義）

- **監査対象ブランチ**: `m14`（基準比較コミット: `ae66c0d`）
- **参照仕様・報告**:
  - `docs/spec/extension-architecture-and-effects.md`
  - `docs/spec/archipelago-flavor-and-islands.md`
  - `docs/m14-extension-roadmap.md`（§§4.1, 4.2, 5）
  - `docs/decisions/decision-log.md`（§24）
  - `docs/handoffs/reports/m14-f9-verification.md`
- **監査担当**: Pass 1 = GPT-6.2 Sol (`-m gpt-6.2-sol`), Pass 2 = GPT-6 Luna (`-m gpt-6-luna`)

## 必須監査観点（`M14-extension-roadmap.md` §5 準拠）
1. **凍結資産不変性**: `formal/f0_*`〜`f8_*` および `formal/witnesses/f0_*`〜`f8_*`（20本）の SHA-256 が基準値と1バイトも違わず一致すること。既存 `M3..M10` プリセット・`BOARD_IDS`・`f0/f4/f5/f6/f7/f8` MBT がすべて通過すること。
2. **`F9` 形式モデルと意図的変異テスト**: `F9` の TLC 全探索 0 エラー（残キュー 0）、正負 Witness 通過、空虚な PASS がないこと、ITF-MBT 照合、および段階別回復順序・`stackKey` 二重加算・紋章4個目超過・霧漏洩・L4 クランプ欠落の意図的変異が全件検出されること。
3. **霧非漏洩境界**: `PlayerObservation`・`ObservedGameEvent`・`BreakdownEntry[]`・`PublicRulesetView`・`predictObserved*`・`ai.ts`・`ismcts.ts` が未探索資源・非公開敵紋章・`resourceVariants`・`rngSeed` を一切漏洩しないこと（同一公開観測ペア非干渉テスト確認）。
4. **ハードコード排除と静的検証**: `src/core/`（`islands/`・互換アダプタ除く）に島ID・資源バリアント文字列分岐が残っていないこと。`validateRuleset` / `validateScenario` / `validateCoreIslandManifest` が不正定義（Mod>2、重複 `stackKey`、`ruinsCandidateCount: 4`、非陸 `initialRoads` 等）をすべて `RangeError` で拒否すること。
5. **島1・互換枠の M10 等価性 & リプレイ**: 全25文明組合せ・M3 `grain` 比較・4島 `ReplayRecord` と接頭辞復元が完全一致すること。
6. **隔離実行**: 隔離ディレクトリコピー上で `typecheck`, `build`, `vitest`, `formal:test:f9`, `quint:verify:f9` を検証し、元リポジトリ `node_modules/.vite` や稼働中 Vite サーバーを変更せず、OS `TMPDIR` の `SANY*` リークゼロであること。
