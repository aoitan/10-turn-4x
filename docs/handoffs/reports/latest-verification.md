# 形式検証レポート（正規レポートへの案内）

V3-T03 で v0.2（同時プロット）の形式モデルと `scripts/run-quint-suite.mjs` を退役させました。
現在の正規レポートは [`v3-verification.md`](./v3-verification.md) です（`node scripts/run-v3-quint-suite.mjs` の出力。手で編集しません）。

- `npm run quint:verify:all` と `npm run quint:verify:v3` はどちらも `node scripts/run-v3-quint-suite.mjs` を実行し、`v3-verification.md` を更新します。
- v0.2 時点のこのファイルの内容（v0.2 の形式検証の集計）は Git タグ `v0.2-m2-approved` に残っています。
