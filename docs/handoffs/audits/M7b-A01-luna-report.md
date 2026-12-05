# M7b-A01 Pass 2 独立監査（Luna）

## Verdict: REQUEST_CHANGES

- Blocker: 0
- Major: 1
- Minor: 0
- Question: 0

## Major

- **全ユニットテスト件数が受け入れ条件未達**：隔離コピーで指定コマンド `npx --no-install vitest run tests/unit --configLoader runner` は exit 0、65 files passed でしたが、テスト件数は **1,875** でした。ブリーフは 1,883 件以上を必須としているため、現状の実測では Pass 2 の完了条件を満たしません。必要なテストが欠落しているのか、ブリーフの件数基準を更新すべきかを解消し、同じ隔離条件で再監査してください。BOARD_IDS 固定検査（新規 M7b テスト内で4盤面と本番 preset の固定を確認）、`core-purity`、`web-boundary` は含まれ、全て通過しています。

## 監査結果

- `git diff --name-only v0.7-m7a-approved..HEAD` の禁止領域（`formal/`、`src/core/types.ts`、`src/core/map-graph.ts`、`src/web/`、`index.html`、`tests/mbt/`）は **0 件**。
- `formal/` の `.qnt` は20本で、すべて `v0.7-m7a-approved` と SHA-256 一致。
- `src/web/` は6ファイルのみ。`tests/regressions/itf/` は `.gitkeep` のみ。
- `src/sim/` 全体の確認では `src/web/` import、`Math.random`、`Date.now`、`new Date`、DOM API は0件。Node IO は `cli.ts` のみ。純粋 TS ファイルに `enum` と parameter property は見つかりませんでした。
- decision-log §16、研究計画、用語集 M7b 節は実験盤面と本番盤面の分離、実験フラグの既定無効、情報前提、研究段階・ゲートについて整合しています。ルール数値変更は研究計画の対象外と記載されています。
- 差分に `src/core/resolver.ts` と `src/core/ruleset.ts` の実験フラグ対応はありますが、全プリセットで両フラグを `false` とする変更です。既定ルール挙動および UI（`src/web/`、`index.html`）は変更されていません。
- 隔離コピーで `npm run typecheck`、`npm run build -- --configLoader runner`、全ユニットテストはいずれも exit 0。Build は Vite 8.3.8 で完了。

## 隔離・後片付けの証跡

- 検証は `git archive HEAD` で作った一時コピーのみで実施。コピー内の `vite.config.ts` と `vitest.config.ts` にコピー内 cacheDir を設定し、ビルドとテストで `--configLoader runner` を使用しました。依存物もコピー内に配置しました。
- 元リポジトリ `node_modules/.vite` の stat（inode|mtime|size）：開始 `101535181|1796454050|128`、終了 `101535181|1796454050|128`（一致）。
- Vite PID 73394 / port 5173 には接続・操作していません。`../10-turn-4x-balance-research` には変更を加えていません。
- 作成した一時コピーの残存は0。OS TMPDIR の `SANY*` 件数は開始・終了とも1134、差分 `+0`。
- 監査成果物として本報告書のみを作成しました。
