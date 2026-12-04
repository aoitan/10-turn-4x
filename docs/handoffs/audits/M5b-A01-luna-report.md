# M5b-A01 独立品質監査 Pass 2（GPT-6 Luna）

**Pass 2 判定: 指摘なし。Blocker 0件 / Major 0件 / Minor 0件 / Question 0件。**

Pass 1 の S01・S02 は既報として重複計上せず、観点Cを独立確認した。Pass 2 の確認範囲で、それ以外の追加指摘は見つからなかった。本報告はPass 2の範囲のみを判定し、Pass 1 の既報の解消や統合判定は行わない。

## 対象と方法

- 実施日: 2026-12-04（JST）。対象は開始時 `HEAD` `4b382f576d4122c635a53c9d79d77f2797020701`。M5b実装コミットは `625537ed460da68dda5d563fdd4d629973a76cf4`。
- `git archive HEAD` を `/tmp/m5b-a01-luna.5NK1UQ` に展開した隔離コピーでコマンドを実行した。Node v24.19.0 / npm 12.0.2。`node_modules` と `.tools` は既存環境のものをコピーした。Quint、Apalache、TLCはこのPassでは起動していない。
- 観点Cのコード・仕様確認と、指定8コマンドの一次実測を行った。ブラウザー・実機の再確認はこのPassの対象外。

## 観点Cの確認結果

### `src/core/ai.ts` の依存境界・純粋性

- 直接の実行時依存は `src/core/ruleset.ts` の費用関数と `src/core/types.ts` の定数・補助関数。`src/core/observation.ts`、`ruleset.ts`、`types.ts` から必要な型を `import type` している。
- `EngineState`、`MapGraph`、`validation`、`resolver`、`map-graph`、`src/web` の参照はなし。`Math.random`、`crypto`、`Date`、DOM (`document` / `window`)、IO、タイマー参照もなし。AIは入力コンテキストを読み取り、地形を含まないトポロジを入力に候補・判断を返す。`createAiBoardTopology` はID・隣接配列・首都をコピーして整列し、入力配列を変更しない。
- `src/core/observation.ts` の `PlayerObservation` 宣言を直前コミット `625537e` と現HEADで比較し、SHA-256はいずれも `fc5c6f0d96d115bd247de7a6da807b355a0df9034d39353c9edd88089a925dd5`。M5bで契約変更なし。

### ルール設定の後方互換

- `M3_RULE_CONFIG` は `M4A_RULE_CONFIG` を基に旧値を維持し、`fogEnabled: false`。M3固有の2行動枠、空の資金しきい値、M4a以降の地形・資源・施設・技術関連効果の無効値も保持。
- `M4A_RULE_CONFIG.fogEnabled` と `M4B_RULE_CONFIG.fogEnabled` はともに `false`。M4BはM4Aを基に技術・追加研究等を有効にする構成を保持。
- `DEFAULT_RULE_CONFIG` はM4Bを基に `fogEnabled: true`。実装コメントとM5a-06の説明に一致。

### 用語集・画面文言・追加見落とし

- `docs/glossary.md` のM5b用語（決定論ヒューリスティック、観測射影入力、3プロファイル、4対戦モード、AI手番、思考理由秘匿、自動進行）と `src/web/messages.ts` / `src/web/controller.ts` の文言・モードIDが一致。人間がA/Bを担当する両モード、`AI vs AI（観戦）`、思考理由を秘匿するAI状態表示を相互確認した。
- Pass 1既報S01・S02は既報一覧と重複を確認した。ほかに用語・対戦モード表示の追加不整合、観点Cの追加指摘は確認されなかった。

### スコープ境界

- 強化学習は用語集で範囲外とされ、実装にも学習AIは確認されない。M5b計画の決定論ヒューリスティックAIの範囲と一致。
- `P2-UI-LAYOUT` は保留中の本番レイアウト作業として扱われ、今回のM5b実装差分に本番レイアウト改修はない。
- 本番素材・BGM/SEのファイル追加はM5b差分にない。ソース/ドキュメントの素材・音声関連検索でも追加実装を確認しなかった。
- M5a承認基準 `84da6de` からM5b実装 `625537e` の `formal/` 内 `.qnt` 18本に差分は0件。既存形式モデルは無変更。

## 隔離コピーのコマンド実測

全コマンドを順番に実行し、いずれも終了コード0。

| コマンド | 終了コード | 結果 |
|---|---:|---|
| `npm run typecheck` | 0 | 成功 |
| `npm run quint:check` | 0 | 型検査・テスト・シミュレーション成功 |
| `npm test` | 0 | 68ファイル / 2,312テスト成功（pretestを含む） |
| `npm run mbt:fresh` | 0 | F0 fresh 156件成功 |
| `npm run mbt:f4:fresh` | 0 | F4 fresh 196件成功 |
| `npm run mbt:f5:fresh` | 0 | F5 fresh 191件成功 |
| `npm run mbt:f6:fresh` | 0 | F6 fresh 190件成功 |
| `npm run build` | 0 | Vite build成功（23 modules） |

隔離コピーの `tests/regressions/itf/` は `.gitkeep` 1ファイルのみ。全コマンドの実行完了後、隔離コピーを削除した。今回の一時コピー配下で稼働するプロセスは残っていない。開始時の元リポジトリはcleanで、報告書以外の変更はない。commitは作成していない。

## 指摘

### Blocker

なし。

### Major

なし。

### Minor

なし。

### Question

なし。
