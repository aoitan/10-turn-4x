# M4b-T02a 実装レポート

## 結果
- `npm run typecheck && npm test && npm run build` すべて exit 0（49ファイル・1590テスト緑）。
- `formal/` 配下は未変更。`tests/regressions/itf/` は `.gitkeep` のみ。

## 実装
- `types.ts`: `TECH_IDS` / `TechId` / `SPREADABLE_TECHS`、`ScienceVictory`、`VpBreakdown.techs`、`UnitCommand` 3種、拒否理由8種（計28）。
- `ruleset.ts`: `RuleConfig` に17キー、`M4A_RULE_CONFIG` 新設、`getTechCost`、検証追加。`DEFAULT_RULE_CONFIG` は暫定で `M4A_RULE_CONFIG` と同値（T02b で有効化する TODO を記載）。`M3_RULE_CONFIG` は M4A 基準。
- `events.ts`: 新イベント4種（計20）。
- `map-graph.ts`: `isDistanceTwo` / `tilesAtDistanceTwo` / `isPassableFor`。

## 最小整合
- `victory.ts`: `techs: 0`（T02b で算出）。
- `engine.ts` `applyCommand`: 新コマンド3種は `TechDisabled` で拒否（T02b で本体実装）。
- `messages.ts` / `docs/glossary.md`: 新拒否理由・イベント・`ScienceVictory` の暫定文言（T04 で仕上げ）。
- 既存テスト: `techs: 0` 追加、件数（20→28、16→20）更新、F0/F4 射影のキー許容、`VICTORY_REASON_TO_MODEL` 追加、`web-boundary` の範囲外パターンで種別名・拒否理由名を許容、M4a 設定網羅テストの範囲を M4b キー手前までに限定。

## 追加テスト
`tests/unit/core-m4b-types-map-ruleset.test.ts`（12件）

## 申し送り（T02b）
- F4 射影（`f4-state-projection.ts`）は `techs` をキー許容のみ。技術状態の射影は未対応。
- `DEFAULT_RULE_CONFIG` のフラグ有効化と M4a テストの `M4A_RULE_CONFIG` 切替は T02b。
- テスト実行が失敗すると `tests/regressions/itf/` に反例ファイルが出力される。失敗時は削除してから `.gitkeep` のみを確認すること。
