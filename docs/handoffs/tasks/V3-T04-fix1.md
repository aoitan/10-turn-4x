# タスク指示書 V3-T04-fix1: V3-A01 監査指摘修正（Sol Pass 1 + Luna Pass 2）

- 対象リポジトリ: `/Users/aoitan/workspace/100apps/10-turn-4x`
- ブランチ: `main`
- 作成元: オーケストレーター
- 参照監査レポート:
  - `docs/handoffs/audits/V3-A01-sol-report.md`（Blocker 0, Major 3, Minor 2）
  - `docs/handoffs/audits/V3-A01-luna-report.md`（Blocker 0, Major 0, Minor 2）

## 担当とモデル割り当て（厳守）

- **Part A（Claude Code: Opus 5.5）**: Sol Major 1, Sol Major 2, Sol Major 3, Sol Minor 1, Sol Minor 2、形式検証スイート再実行、`artifacts/v3-witnesses/*.itf.json` の同期、Part A 単体の検証と日本語コミット
- **Part B（Claude Code: Sonnet 5.5）**: Luna Minor 1, Luna Minor 2、Web DOM/UI テスト追加、`docs/handoffs/tasks/V3-T04-fix1-report.md` 作成、全体最終コマンド確認と日本語コミット

---

## 開発ルール（厳守）

1. **TDD 順守**: すべてのコード修正は失敗するテストを先に書き（Red）、最小実装で通し（Green）、リファクタすること。
2. **日本語コミット規約**: コミットメッセージは日本語とし、**バッククォート（`）を一切含めないこと**。追加・更新したテストケース名／観点を本文に列挙すること。
3. **直列実行・ポーリング禁止**: `scripts/run-v3-quint-suite.mjs` 実行時は Apalache / TLC を並列実行せず直列スクリプトをそのまま完了まで待機すること（`while` / `until` ポーリングループ禁止）。
4. **スコープ厳守**: v0.2 タグ `v0.2-m2-approved` および `docs/spec/game-design-v0.2.md` には触れない。M2-v0.3 スコープ外（経済・施設・補給・募集・VP・霧・AI・BGM/SE）を追加しない。

---

## Part A: 形式モデル・JS Witness Checker・MBT 修正（担当: Opus 5.5）

### 修正対象 1: Sol Major 1 — `scripts/f1-turn-witness.mjs` の状態デコード・遷移検証の厳格化
`docs/handoffs/audits/V3-A01-sol-report.md` の `Sol Major 1` を解消する。
1. `decodeState` で各ユニットの 8 フィールドすべてをデコード・保持すること（`id` / `owner` / `pos` / `hp` / `mp` / `actedThisTurn` / `hasMovedThisTurn` / `visitedThisTurn` / `stationedAtTurnStart` など型定義に従う全フィールド。欠落を許容しない）。
2. `tiles` キー集合の一貫性を検証すること（遷移前後・状態間でタイルキーの増減・不一致を許容しない）。
3. `classifyTransitions` / `classifyAction` / `classifyEnd` で以下を厳格に検証すること:
   - `remainingSlots` の正しい初期化・消費・変化
   - `mp` の正しい初期値・消費・`0` 以上制約・凍結/リセット
   - `visitedThisTurn` の更新と再訪禁止（`#6` / `V3-Q3`）
   - `activePlayer` の `A <-> B` 交互遷移（ターン交代時およびターン途中での不変性）
   - ターン番号 `turn` の単調増加・フェーズ整合
   - 撃破ユニット（`hp <= 0` または `dead`）の `pos === -1`（盤外扱い）
4. `tests/unit/f1-turn-witness.test.ts` に、監査レポートが挙げた **8 種の偽造遷移バイパス**（残枠・MP・再訪履歴・手番交代・ターン進行・撃破ユニット位置・タイルキー不整合など）をすべて検出して失敗する否定テスト（Red -> Green）を追加すること。

### 修正対象 2: Sol Major 2 — `scripts/f1-turn-witness.mjs` W-07 決着後凍結チェックの厳格化
`docs/handoffs/audits/V3-A01-sol-report.md` の `Sol Major 2` を解消する。
1. W-07（および関連の終了後遷移チェック）の `observable` にユニット全 8 フィールド（従来欠落していた `mp`, `actedThisTurn`, `hasMovedThisTurn`, `visitedThisTurn`, `stationedAtTurnStart` を含む）を含めること。
2. `classifyTransitions` 内の終了後 `"stay"` 分岐（`winner !== null` 後の状態維持）において、前後状態の `observable` 完全一致を強制すること。
3. `tests/unit/f1-turn-witness.test.ts` に、終了後 `"stay"` において 5 つのユニットフィールド（`mp`, `actedThisTurn`, `hasMovedThisTurn`, `visitedThisTurn`, `stationedAtTurnStart`）を個別に改変した **5 件の否定テスト** を追加し、すべて検知・拒否されることを確認すること。

### 修正対象 3: Sol Major 3 — `tests/mbt/f1-conformance.test.ts` の Witness フィクスチャ照合方式修正
`docs/handoffs/audits/V3-A01-sol-report.md` の `Sol Major 3` を解消する。
1. `tests/mbt/f1-conformance.test.ts`（L156-159 付近）の `witnessFixtureBytesTest` が `tests/mbt/fixtures/witnesses/` と再生成 `artifacts/v3-witnesses/` のバイト列完全一致を要求しているため、Apalache が別の合法反例を生成すると `npm test` / `npm run mbt:fresh` が壊れる問題を修正すること。
2. 生成された `artifacts/v3-witnesses/`（存在する場合はそれを優先またはフィクスチャと併せて検証）について、「8 本（`W-01`..`W-08`）が揃っていること」「各 `.itf.json` が `checkTurnWitness` をパスすること」「各 `.itf.json` が `replayItfTrace` で TS コアエンジンと全ステップ整合すること」を検証する仕様へ置き換えること。
3. 壊れた Witness や契約違反のトレースを与えた場合に不合格となる否定テストを追加すること。

### 修正対象 4: Sol Minor 1 — `formal/f1_turn_movement.qnt` 負検査アクションの分離
`docs/handoffs/audits/V3-A01-sol-report.md` の `Sol Minor 1` を解消する（L371 付近）。
1. `stepMoveRevisiting` は再訪ガードのみを外した純粋な変異アクションとし、`visitedThisTurn` 集合の更新自体は維持すること（ガード違反だけを選択的にテストするため）。
2. `stepThawFinished` は決着後に `mp` 解凍のみを起こす純粋な変異アクションとし、全タイル `traffic` の不要なインクリメントを取り除くこと。
3. 関連する Quint 負検査プロパティが意図どおり反例を検出することを維持・確認すること。

### 修正対象 5: Sol Minor 2 — W-02「2歩目の領有化（所有権変化）」の厳格化
`docs/handoffs/audits/V3-A01-sol-report.md` の `Sol Minor 2` を解消する。
1. `formal/witnesses/f1_turn_witnesses.qnt` の `w02` および `scripts/f1-turn-witness.mjs` の `W-02` 判定において、単に「到着タイルが `player` 所有で終わる」だけでなく、「2歩目で到達したタイルの移動前所有者が `player` 以外（`pre !== player`）であり、ターン終了時に `player` 所有へ変化した（`post === player`）」ことを必須条件として検証すること。
2. W-02 に関して、もともと自軍所有だったタイルに着地しただけのケースを弾く否定テストを `tests/unit/f1-turn-witness.test.ts` に追加すること。

### Part A 完了手順（Opus 5.5）
1. すべての `.qnt` 修正後、`node scripts/run-v3-quint-suite.mjs` を直列で最後まで実行し、`docs/handoffs/reports/v3-verification.md`（全 35 項目 PASS および全 6 `.qnt` の SHA-256）を実測で最新化すること。
2. 再生成された `artifacts/v3-witnesses/W-01.itf.json`〜`W-08.itf.json` を `tests/mbt/fixtures/witnesses/` へ同期すること（W-02 のフィクスチャが変わった場合は `tests/mbt/` 内の期待値があれば整合を確認）。
3. 以下を順に実行し、すべて exit 0 を確認すること:
   - `npm run typecheck`
   - `npm run quint:check`
   - `npm test`
   - `npm run mbt:fresh`
   - `npm run build`
4. 作業ツリーに余計なビルド成果物やリグレッションゴミを残さないこと（`tests/regressions/itf/` が空または既定状態であることを確認）。
5. Part A の変更を日本語コミットメッセージ（バッククォートなし、追加テスト列挙）で `main` にコミットすること。

---

## Part B: UI フォーカス解放・用語整理・最終レポート作成（担当: Sonnet 5.5）

前提: Part A が `main` にコミット済みであること。

### 修正対象 6: Luna Minor 1 — `docs/glossary.md` の状態フィールド整理
`docs/handoffs/audits/V3-A01-luna-report.md` の `Luna Minor 1` を解消する。
- `docs/glossary.md` において、`stationedAtTurnStart`（V3-08 / D-07: ターン開始時駐留判定フラグ、M3地形バフ用スナップショット）と `visitedThisTurn`（V3-Q3 / #6: 当該ターン内の訪問済みタイル集合、往復・再訪禁止判定用）の役割・型・更新タイミングを明確に分離して記述すること。

### 修正対象 7: Luna Minor 2 — `Escape` キー押下時の DOM フォーカス解放と仕様整合
`docs/handoffs/audits/V3-A01-luna-report.md` の `Luna Minor 2` を解消する。
1. `src/web/main.ts` / `src/web/controller.ts`（および関連ヘルパー）を確認し、`Escape` キー押下時に選択中ユニット（`selectedUnitId` 等）を解除するだけでなく、盤面タイルボタン等に DOM フォーカスが残っている場合（`document.activeElement instanceof HTMLElement` かつ盤面内ボタン等）は `.blur()` を呼び出してフォーカスを手放し、かつ直後に再描画処理が元タイルへフォーカスを戻さないようにすること。
2. フォーカスを手放した状態でも `window` リスナー等により `Arrow` / `WASD` / `QEZC` / `Enter` / `Space` での盤面カーソル移動・再選択が継続して動作することを確認すること。
3. `docs/spec/game-design-v0.3-draft.md` と `docs/glossary.md` の `Escape` / フォーカス解放の記述を実装と一致させること（カーソル位置の保持と選択・DOMフォーカスの解放の関係を正確に記述）。
4. `tests/unit/web-*.test.ts` に、DOM 環境（またはフェイク DOM）で `Escape` 押下後にユニット選択解除および `document.activeElement` が盤面ボタンから外れること、さらにその後の矢印/WASD移動が継続することを検証するテスト（Red -> Green）を追加すること。

### Part B 完了手順（Sonnet 5.5）
1. `docs/handoffs/tasks/V3-T04-fix1-report.md` を作成し、Sol Major 1-3, Sol Minor 1-2, Luna Minor 1-2 の全 7 件に対する修正箇所・追加テスト・コマンド結果・`docs/handoffs/reports/v3-verification.md` の SHA-256 一致状況を記録すること。
2. 以下を順に実行し、すべて exit 0 を確認すること:
   - `npm run typecheck`
   - `npm run quint:check`
   - `npm test`
   - `npm run mbt:fresh`
   - `npm run build`
3. Part B の変更および `V3-T04-fix1-report.md` を日本語コミットメッセージ（バッククォートなし、追加テスト列挙）で `main` にコミットすること。
