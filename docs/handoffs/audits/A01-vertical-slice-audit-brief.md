# 独立監査指示書 A01：移動・同着の縦切り（M0〜M2）

- **対象**: T00〜T04
- **作業ディレクトリ**: /Users/aoitan/workspace/100apps/10-turn-4x
- **監査原則**:
  - 実装報告（`docs/handoffs/tasks/TXX-report.md`）を信用せず、**一次情報（`docs/spec/game-design-v0.2.md`、`docs/initial-implementation-plan.md` §2.0・§3.3・§5・§9、`docs/decisions/decision-log.md`、`formal/*.qnt`、`src/core/*.ts`、`src/web/*.ts`、`tests/mbt/*.ts`、`tests/unit/*.ts`、`docs/glossary.md`、`docs/handoffs/reports/latest-verification.md`、および自分のコマンド実行結果）** から独立に反例・欠落・空洞化を探す。完了報告は自己申告としてのみ扱う。
  - **実行ルール**: Quint/Apalache/TLC は必ず `./scripts/quint`（または `npm run quint --`）経由で実行し、`npx quint` を直接叩かないこと。Apalache と TLC は同一の検査サーバー（port 8822）を使うため **絶対に並列実行せず直列実行すること**。
  - **復元厳守**: 破壊テストのためにリポジトリ内ファイルを一時的に書き換えた場合は、**終了前に必ず完全に元に戻し、`git diff` が空かつ余分な追跡外ファイルが残っていない状態にすること**（あるいは一時コピー `/tmp/...` で実行してもよい）。

---

## Pass 分担（2パス直列監査＋統合）

### Pass 1：論理・形式モデル・破壊テスト監査（担当：Codex / GPT-6.2 Sol）
出力先: `docs/handoffs/audits/A01-sol-report.md`

#### 1. 検査の空洞化（破壊テスト必須）
1. `F1`（`formal/f1_slot_movement.qnt`, `formal/f1_symmetry.qnt`）および時間切れ後の操作拒否 `D-12` の実装側（`src/core/`）について、以下の重要規則を 1つずつ一時的に壊し、対応する不変条件・単体テスト・ITF照合が確実に落ちるか自分で実測する（確認後は必ず元に戻すこと）：
   - 同着競合（`SameDestinationConflict`）
   - 辺の逆向き通行の正面すれ違い（`#1`）
   - `#4→#1` の優先順（途中マス敵で失効した移動が競合分類に参加しない）
   - 1T1コマンド原則（`P-02`）
   - 通過非領有（`P-03`）
   - 空くマスへの進入と失敗（`#3`）
   - 枠開始時の敵による途中マス遮断（`#4`）
   - 失敗時の出発元復帰と通行回数不変（`#7`）
   - `D-11`（競合勝者の行き先に第3部隊が残る場合は出発元残留）
   - `D-12`（10ターン到達で `TimeUp` 停止、および以後の操作拒否）
   - `D-13`（`DependentMove` 相手が別戦闘後に残HPで第2戦闘）
   - 近接反撃（`#2`）および勢力処理順序非依存（`P-08`）
2. 全 12本の Witness 反例トレース（`tests/mbt/fixtures/witnesses/*.itf.json` および `artifacts/witnesses/*.itf.json`）を読み、意図した事象が本当に起きているか独立検証する。
3. モデルとエンジンの性質・テストオラクルが、実装と同じ式の同語反復（写し）になっていないか確認する（`formal/f1_slot_movement.qnt` の不変条件、`formal/f1_symmetry.qnt` の前提正当性、`scripts/f1-witness.mjs` 等）。
4. `formal/poc_minimal.qnt` の時相性質に公平性の前提があり、決着しない版で落ちるか確認する。

#### 2. モデルと実装の一致（ITF 射影・仕様整合）
5. `tests/mbt/state-projection.ts` の `projectEngineStateToModel` と `decodeItfState` が差異を丸めたり無視したりしていないか確認する（特に Apalache Witness でのダミー `"None"` 除外条件が実在部隊の不具合や本来の skip 不一致を隠蔽する抜け穴になっていないか精査すること）。
6. エンジンの規則（通過領有、処理順序依存、近接の反撃など）を壊し、ITF 照合（`npm test`）または単体テストが捕捉するか自分で確認する。
7. 仕様正本 `docs/spec/game-design-v0.2.md` の【決定】、計画書 §2.0（決定22項目＋D-11〜D-13＋`#4→#1`・`#3` 境界）、および `docs/decisions/decision-log.md`（`ADR-M1-01..03` 含む）との対応漏れや改変がないか監査する。また、`ADR-M1-01`（P-08 の `f1_symmetry`＋4ステップ＋TLC全探索による代替）に論理的抜け穴（例：到達可能状態が `f1_symmetry` の前提空間からはみ出す可能性）がないか検証する。

---

### Pass 2：網羅的エッジケース・UI/依存境界・再現性監査（担当：Codex / GPT-6 Luna）
出力先: `docs/handoffs/audits/A01-luna-report.md`

#### 3. 順列不変・パラメータ・エッジケース探索
7. プロットの並び、配列順、プレイヤーID、部隊IDを入れ替えて隠れた順序依存や未テストのエッジケースがないかコードとテストを精査し、疑わしい箇所は追加のテストスクリプト（`/tmp` 等で実行しリポジトリは汚さない）や `npm test` により実地検証する。
8. 試作パラメータ（HP=4, ATK=2, SLOTS=2, MAX_TURNS=10, ROAD_THRESHOLD=2 等）がロジック内に直書きされず `RuleConfig` / モデルの定数へ外出しされているか確認する（たとえば `createRuleConfig({ attackPower: 1 })` 等のパラメータ変更時に破損するハードコードがないか）。

#### 4. ルール確認版 UI・境界・範囲外チェック
9. `src/web/messages.ts` と `src/web/controller.ts`・`plot-input.ts` を精査し、全イベント種別・全拒否理由（11種）・全失効理由（6種）に事実ベースの短い日本語文言があり、用語が `docs/glossary.md` と `docs/spec/game-design-v0.2.md` に一致するか確認する。また `src/web/main.ts`（DOM 配線）にロジック不備・操作不能・D-12 時間切れ後のロック漏れや領土数表示漏れがないか確認する。
10. `src/core/` が `src/web/` や DOM/IO/乱数に依存していないか（`tsconfig.json` に `DOM` がある点も含め実 import と使用シンボルを検査）、および M2 スコープ外（先着収入・安定生産・補給接続の経済効果・VP計算・施設・徴兵・研究・技術伝播・AI・霧・BGM・SE・本制作アート）の実装が混入していないか確認する。
11. `src/web/board.ts` と `index.html` を精査し、色だけで領有・部隊・地形・道路・予約経路を区別していないか（形・記号・文字での区別が全5盤面 `linear7`, `grid2x4_square4`, `grid2x4_hex`, `grid3x3_square4`, `grid3x3_hex` で成立しているか）確認する。

#### 5. 再現性と誠実さ
12. `./scripts/quint` 経由で Java 21 / Quint 0.34.0 / Apalache 0.62.4 / `package.json`（exact versions）が固定されているか、`docs/handoffs/reports/latest-verification.md` の数値がツール実測から取られているか確認する。
13. 盤面・部隊数・枠数・`--max-steps` とゲームターン数（`T*(S+2)`）の対応、および未検証範囲（F1の一列8ステップ、ヘクス・3×3のF1未照合など）が誠実に正しく記載されているか確認する。
14. `docs/spec/game-design-v0.2.md` が正本スナップショットとして改変・欠落なく配置されているか（メタヘッダ＋v0.2全文）確認する。

---

### Consolidation：統合監査報告（担当：Codex / GPT-6.2 Sol）
出力先: `docs/handoffs/audits/A01-vertical-slice-audit-report.md`

`A01-sol-report.md` と `A01-luna-report.md` を突き合わせ、重複を整理し、最終の一次情報検証を補った上で以下の形式で統合報告を作成する：
- **総合判定**: `APPROVE` / `APPROVE_WITH_MINOR` / `REQUEST_CHANGES`
  - （注：Blocker が 1件以上、または未解決の Major がある場合は必ず `REQUEST_CHANGES` とすること）
- **独立実行ログ要約**（実施したコマンド、破壊テスト一覧と復元確認、UI/ビルド確認結果）
- **指摘一覧**（テーブル形式：`ID | Severity(Blocker|Major|Minor|Question) | 対象ファイル:行 | 根拠・反例 | 推奨修正`）
- **未検証範囲と M3 へのリスク**
