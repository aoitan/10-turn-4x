# タスク指示書 V3-T04-fix2: V3-A01-reaudit1 残件修正（R1-M01 / R1-m01 / R1-m02）

- 対象リポジトリ: `/Users/aoitan/workspace/100apps/10-turn-4x`
- ブランチ: `main`
- 作成元: オーケストレーター
- 参照監査レポート: `docs/handoffs/audits/V3-A01-audit-report.md`（**REQUEST_CHANGES**: Blocker 0 / Major 1 / Minor 2 / Question 0）

## 担当とモデル割り当て（厳守）

- **Part A（Claude Code: Opus 5.5）**: `V3-A01-R1-M01`（Major）、`V3-A01-R1-m01`（Minor）、形式検証スイート直列再実行、Witness 同期、Part A 検証と日本語コミット
- **Part B（Claude Code: Sonnet 5.5）**: `V3-A01-R1-m02`（Minor）、`docs/handoffs/tasks/V3-T04-fix2-report.md` 作成、全体最終確認と日本語コミット

---

## 開発ルール（厳守）

1. **TDD 順守**: 失敗テスト先行（Red）→ 最小実装（Green）→ リファクタ。
2. **日本語コミット規約**: コミットメッセージは日本語、**バッククォート（`）禁止**、追加・更新したテストを列挙すること。
3. **直列実行・ポーリング禁止**: `node scripts/run-v3-quint-suite.mjs` 実行時は Apalache / TLC の並列実行および `while` / `until` ポーリングループを絶対に使わず、コマンド完了をそのまま待つこと。
4. **スコープ厳守**: `v0.2-m2-approved` と `docs/spec/game-design-v0.2.md` に触れない。M3+ 機能を追加しない。

---

## Part A: `V3-A01-R1-M01`（Major）と `V3-A01-R1-m01`（Minor）の修正（担当: Opus 5.5）

### 修正対象 1: `V3-A01-R1-M01` — `scripts/f1-turn-witness.mjs` の生 ITF 厳格デコードと初期状態検証
`docs/handoffs/audits/V3-A01-audit-report.md` の `V3-A01-R1-M01` を完全に解消する。

1. **ITF プリミティブ・タグ・重複キーの厳格検査（正規化前）**:
   - `decode` / 専用厳格デコーダにおいて、`#map` を `Object.fromEntries` で上書きする前に**重複キーを即座に拒否**すること（`units.#map`、`tiles.#map`、その他すべての `#map`）。
   - **マップキーの型を厳密検査**すること:
     - `units` のキーは ITF 生文字列（`typeof rawKey === "string"`）のみ許可し、整数やオブジェクト等を拒否。
     - `tiles` のキーは ITF 整数 `{ "#bigint": "<整数リテラル>" }` のみ許可し、文字列 `"7"` などの異型キーを拒否。
   - **ITF 整数表現を厳密検査**すること:
     - `{ "#bigint": s }` のみのオブジェクト（余分なキーなし）で、`typeof s === "string"` かつ `/^-?\d+$/` に一致し、`Number.isSafeInteger(Number(s))` であることを検証すること（`"1e0"`、小数、空白、数値直書き等を拒否）。
   - **`#set` 表現を厳密検査**すること:
     - `{ "#set": arr }` のみのオブジェクトで、`Array.isArray(arr)`、要素型一致（`visitedThisTurn` なら厳格整数）、セット内の**重複要素なし**を検証すること。
   - **タイル所有者 Option タグを厳密検査**すること:
     - `tests/mbt/state-projection.ts` / `tests/mbt/itf-parser.ts` と整合する正当な Option エンコーディング（`{ tag: "None", value: { "#tup": [] } }` / `{ tag: "None" }`、および `{ tag: "Some", value: "A" | "B" }` 等、Apalache 出力仕様に合わせて余剰キーを許さず未知タグを拒否）のみ受理すること。
2. **完全な Witness 受入時の F1 初期状態検証**:
   - `checkTurnWitness`（および必要に応じて `decodeAll` / 明示的な初期状態チェック関数）で、`states[0]` が `formal/f1_turn_movement.qnt` の `init` と厳密に一致することを検証すること:
     - `turn === 1`, `activePlayer === "A"`, `phase === "ActionSelection"`, `remainingSlots === 2`（`SLOTS_PER_TURN`）, `status === "Ongoing"`, `winner === "NoWinner"`
     - 4部隊（`A0`: pos 3, `A1`: pos 2, `B0`: pos 4, `B1`: pos 5）の初期フィールド（`hp: 4`, `mp: 2`, `actedThisTurn: false`, `hasMovedThisTurn: false`, `visitedThisTurn: [pos]`, `stationedAtTurnStart: pos`）
     - 8タイル（`0..7`）の初期 `owner`（`3: "A"`, `4: "B"`, 他 `null`）, `traffic: 0`, `hasRoad: false`
   - 既存テスト（`tests/unit/f1-turn-witness.test.ts`）のうち `checkTurnWitness` に非初期状態の合成スニペットを渡しているものがあれば、テストの意図に応じて F1 初期状態からの遷移列にするか、`classifyTransitions` / 部分遷移ヘルパーで検証するよう整合させること（`checkTurnWitness` 自体の初期状態チェックはバイパスさせない）。
3. **否定テスト追加（`tests/unit/f1-turn-witness.test.ts`）**:
   - 正規の fixed / alternate / 生成 Witness 8 本がすべてパスすること。
   - 以下をすべて個別にテストし、`checkTurnWitness` が確実に例外で拒否することを確認（Red -> Green）:
     1. 同一ユニットキー重複（例: `units.#map` に壊れた `A0` 行と正常な `A0` 行を同居させる）
     2. 同一タイルキー重複（例: `tiles.#map` に壊れた海マス `7` 行と正常な `7` 行を同居させる）
     3. 異型キー（`tiles.#map` のキーが `{ "#bigint": "7" }` ではなく文字列 `"7"`、または `units.#map` に非文字列キー）
     4. 未知 Option タグ（中立タイル `owner` の `None` を未知タグへ置換）
     5. 不正な整数表現（`#bigint` の値が `"1e0"` など `/^-?\d+$/` 外）
     6. 誤った初期行動枠（状態 0 の `remainingSlots` を `2 -> 1`、直後を `1 -> 0` に改変）
     7. 誤った初期 HP 等の初期状態改変（状態 0 の `B0.hp` を `4 -> 2` に改変）

### 修正対象 2: `V3-A01-R1-m01` — `formal/f1_turn_movement.qnt` の P-11 単独分離負例
`docs/handoffs/audits/V3-A01-audit-report.md` の `V3-A01-R1-m01` を解消する。
- 現在、決着後 MP 解凍負例（`stayFinishedThawing`）は `P-02`（`Finished` で `mp == 0`）と `P-11`（決着後凍結）の両方を破る。
- 決着後に生存部隊 1 体の `stationedAtTurnStart` のみを別の有効マス（例: 隣接マス）へ改変する純粋な P-11 単独分離アクション（例: `stayFinishedCorruptStationed` 等）と対応する `run` テストを追加し、**12 個の不変条件のうち P-11 だけが破れ、P-02 を含む残り 11 個がすべて成立すること**を Quint で証明すること。
- 既存の `stayFinishedThawing` を残す場合（または TLC 負例検査での併用時）は、`P-02` と `P-11` の双方が破れる理由をコードコメント・`run` テスト・検証レポートに明記すること。

### Part A 完了手順（Opus 5.5）
1. `.qnt` 変更後、`node scripts/run-v3-quint-suite.mjs` を直列で最後まで実行し、`docs/handoffs/reports/v3-verification.md`（全項目 PASS と 6 `.qnt` の SHA-256）を実測更新すること。
2. 生成された `artifacts/v3-witnesses/W-01.itf.json..W-08.itf.json` を `tests/mbt/fixtures/witnesses/` へ同期し、必要なら経路依存期待値を整合させること（`tests/mbt/witness-set.ts` で別経路も確認）。
3. `npm run typecheck && npm run quint:check && npm test && npm run mbt:fresh && npm run build` がすべて exit 0 となることを確認。
4. `tests/regressions/itf/` にゴミを残さず、Part A を日本語コミット（バッククォート禁止、追加テスト列挙）で `main` にコミットすること。

---

## Part B: `V3-A01-R1-m02`（Minor）と最終レポート作成（担当: Sonnet 5.5）

前提: Part A が `main` にコミット済みであること。

### 修正対象 3: `V3-A01-R1-m02` — イベントリスナー登録先文言の整合
`docs/handoffs/audits/V3-A01-audit-report.md` の `V3-A01-R1-m02` を解消する。
1. `docs/spec/game-design-v0.3-draft.md`（L21 付近）と `tests/unit/web-focus.test.ts`（冒頭コメント L1 付近）で `window` と書かれている箇所を、実装（`src/web/main.ts` の `document.addEventListener("keydown", handleKeyDown)`）に合わせて `document` に統一すること。関連箇所が `docs/glossary.md` 等にある場合も合わせて確認・整合すること。

### Part B 完了手順（Sonnet 5.5）
1. `docs/handoffs/tasks/V3-T04-fix2-report.md` を作成し、`V3-A01-R1-M01`, `V3-A01-R1-m01`, `V3-A01-R1-m02` の修正詳細、追加テスト、全 6 `.qnt` の SHA-256 一致確認、5 コマンドの結果を記録すること。
2. `npm run typecheck && npm run quint:check && npm test && npm run mbt:fresh && npm run build` がすべて exit 0 となることを確認。
3. Part B の変更を日本語コミット（バッククォート禁止、追加テスト列挙）で `main` にコミットすること。
