# M5c-A01 独立品質監査 Pass 2（GPT-6 Luna）

- **判定: REQUEST_CHANGES**（Blocker 0、Major 0、Minor 1、Question 0）
- **対象 HEAD:** `7c7f937e4623e64bb2f00f0230c3bab38e1a511e`（Sol Pass 1 報告書を追加したコミット）。実装対象 `2b6f0bf` の後続コミットである。
- **一次実測環境:** `git archive HEAD` から `/tmp/m5c-a01-luna.rUyofJ` に作成した隔離コピー。`node_modules` と `.tools` は参照リンク、Vite/Vitest の `cacheDir` は隔離コピー内に指定。実行後に隔離ディレクトリと今回のプロセスを削除した。既存 Vite（PID 73394）は終了・再起動せず。
- 作業開始時の作業ツリーは clean。リポジトリに作成したファイルは本報告書のみで、commit はしていない。

## 指摘

**Blocker: 0件。Major: 0件。Question: 0件。**

### Minor LUNA-01 — 未知の候補タグで AI 評価スコアが NaN になる

`src/core/ai.ts` の `scoreRuinsRewardOption` は候補の任意タグを `w.tags[tag] ?? 0` で評価重み表から読む。重み表が通常の JavaScript オブジェクトなので、`toString`・`constructor`・`__proto__` のような継承プロパティ名が未知タグでも `undefined` でなくプロトタイプ値に解決され、スコアが `NaN` になる。

**再現:** 隔離コピー上で `scoreRuinsRewardOption` を直接呼び、`balanced`、資金+1の候補を評価した。タグ `economy` はスコア1・有限、タグ `toString` / `constructor` / `__proto__` は `Number.isFinite(score) === false`（JSON表示では `score: null`）となった。候補型・計画はタグを拡張可能としており、未知タグは無視するという関数コメントにも反する。現在の固定候補 `economy` / `science` には影響しないが、拡張候補を導入すると選択順の比較結果を壊し得る。

**修正案:** 重み表に自前で存在するキーだけを加点する（`Object.hasOwn(w.tags, tag)` 等）。3つの継承名を含む未知タグで有限スコアを維持し、候補順位を壊さない確認を追加する。

## 形式モデル・ADR・負例

- `formal/f7_ruins_choice.qnt` は F5 コア規則を基底に、F6 の霧・観測射影を必要部分だけ写し、選択フェーズ・候補キュー・観測秘匿を加えている。`formal/witnesses/f7_witnesses.qnt` は W7-01〜05（行動枠0、複数遺跡、相手側秘匿、首都陥落順序、選択 OFF 互換）を網羅する。`ADR-M5c-01`（TLA+ 変換の型表肥大化への対処）は M5c-T01 report §2 の実測に基づく設計と一致し、選択・失敗検出能力を欠く根拠は見つからなかった。
- P5-05（接続閉包）と P5-09（勝敗・VP）は `F7RuinsRewardChoice` 中だけ `not(inChoice) implies ...` 相当で保留し、最後の選択後は選択フェーズを抜けて検査を再開する。通常ケース6本と W7-01〜05 の TLC 全探索が通り、特に W7-04 で首都陥落と遺跡踏破を同時に起こし、選択後に `CapitalFall`・全公開になることを確認した。保留をフェーズ外へ広げる抜け道は確認しなかった。
- `npm run quint:verify:m5c` は隔離コピーで終了コード0、19/19件が期待どおり。正常6件と Witness 5件は固定 ITF フィクスチャと一致。8負例はすべて TLC が意図した違反を検出した。P7 不変条件単独の4件は TLC exit 12、`propF7Transitions` 単独の4件は exit 13（期待された violated-property 終了コード）。各ペアは相手漏洩、選択中の他操作、二重報酬、選択時の行動枠消費をそれぞれ検出する。
- 既存18本の `.qnt` SHA-256 を `docs/handoffs/reports/m5a-verification.md` の表と照合し、18/18完全一致。不一致0。

## コア純粋性・秘匿・互換性・スコープ

- `src/core/ruins.ts` は RNG の純粋関数と型だけを import し、DOM/IO/時刻・状態本体に依存せず、候補抽選・効果適用で入力を変更しない。プール数が候補数以下なら RNG state を維持する。
- `src/core/ai.ts` は観測・自軍部隊詳細・公開トポロジ・設定を入力にし、`EngineState` / `MapGraph` / resolver / `Math.random()` に依存しない。候補評価・決定は決定論的で、相手側の秘匿値を要求しない。上記 Minor は純粋性・秘匿境界ではなくタグキーの評価安全性に限る。
- `src/web/board.ts`、`src/web/main.ts`、`src/web/messages.ts` の `pendingRuinsChoices` 参照は各0件。UI 境界で生キューを直接読まない。
- `M3_RULE_CONFIG` は `M4A_RULE_CONFIG` から選択 OFF を継承し、`M4A_RULE_CONFIG` / `M4B_RULE_CONFIG` / `M5A_RULE_CONFIG` はすべて `ruinsChoiceEnabled: false`。M5c 用既定設定だけ true。F6/M5A 比較モデルと既存 M3/M4 回帰設定も false を使う。
- 用語集、決定ログ§12、M5c計画書の `RuinsRewardChoice` / `pendingRuinsChoice` / `classic_ruins_cache` 用語は相互に整合。確認範囲に3択化、国家特性、報酬数値再設計、P2-UI-LAYOUT、本番アート、BGM/SE の混入なし。

## コマンド実測

以下はすべて隔離コピー上で終了コード0。Vitest は隔離 `cacheDir` を使い、元 `node_modules/.vite` の mtime は実行前後で `Dec 5 08:58:48 2026` のまま変化しなかった。

| コマンド | 結果 |
|---|---|
| `npm run typecheck` | 0 |
| `npm run formal:typecheck:f7` | 0 |
| `npm run formal:test:f7` | 0 |
| `npm run quint:check` | 0 |
| `npm test`（隔離キャッシュで再実行） | 0、75 files / 2,626 tests passed |
| `npm run mbt:f6:fresh` | 0、F6 conformance 190 tests passed |
| `npm run mbt:f7:fresh` | 0、F7 conformance 192 tests passed |
| `npm run build` | 0、Vite build 完了 |
| `npm run quint:verify:m5c`（追加） | 0、19/19期待どおり |

## 隔離・後片付け

- OS `TMPDIR` の `SANY*` は開始前1131件・終了後1131件（増加0）。M5c形式スイート内の隔離 TMPDIR も前0・後0・新規0。
- 隔離コピーの `tests/regressions/itf/` は `.gitkeep` のみ。元リポジトリも `.gitkeep` のみ。
- 作業終了時、隔離ディレクトリとこの監査で起動したコマンド・子プロセスを削除。既存 Vite PID 73394 は作業後も稼働を確認し、触れていない。
