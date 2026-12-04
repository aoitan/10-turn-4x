# 10ターン4X — 形式仕様・検証ツール

2026-11-23に導入した、初期設計を始めるための検証環境です。
ゲーム仕様の形式化とゲーム本体の実装はこれから行います。

## 導入済み

| ツール | バージョン | 用途 |
| --- | --- | --- |
| Node.js | 24.19.0（既存） | Quint・テストランナーの実行 |
| Eclipse Temurin JDK | 21.0.13.1+2、macOS aarch64 | Apalache・TLCの実行 |
| Quint | 0.34.0 | 形式仕様の型検査・テスト・シミュレーション・ITF出力 |
| Apalache | 0.62.4（Quintの既定） | SMTによる有界モデル検査 |
| TLC | Apalache 0.62.4のJARに同梱 | 有限状態の網羅検査 |
| Quint Rust evaluator | v0.8.0、aarch64 | 標準シミュレーター |
| Vitest | 5.1.1 | TypeScriptのテスト実行 |
| fast-check | 4.11.0 | プロパティベーステスト |
| TypeScript / @types/node | 7.0.2 / 26.6.7 | 型検査（strict） |
| Vite | 8.3.8 | 盤面の開発サーバー（M2で使用） |

Javaと検査器は `.tools/`、npmパッケージは `node_modules/` に配置しています。
`scripts/quint` がこのフォルダ用の `JAVA_HOME` と `QUINT_HOME` を設定します。
実行時は次の入口を使ってください。

```sh
cd /Users/aoitan/workspace/100apps/10-turn-4x
npm run quint -- --version
npm run check:toolchain
```

## 個別の実行

| コマンド | 確認するもの |
| --- | --- |
| `npm run formal:typecheck` | Quintモデルの型・effect検査 |
| `npm run formal:test` | Quintのrunテスト |
| `npm run formal:simulate` | 8遷移のシミュレーションとITF生成 |
| `npm run formal:apalache` | 不変条件を8遷移まで有界検査 |
| `npm run formal:tlc` | 4つの到達可能状態を網羅検査 |
| `npm test` | ITF再生成後（M3 F0 統合モデルの固定シード50本）、Vitestとfast-checkを実行 |
| `npm run mbt:traces` | `formal/f0_mvp_integrated.qnt`（`f0_mvp_main`）の `--mbt` トレースを固定シード 20261128 で50本生成し `artifacts/m3-traces` に置く（`npm test` の前に自動実行） |
| `npm run mbt:fresh` | 固定シードに加え、毎回変わるシードで50本を `artifacts/m3-fresh-traces` に生成し、エンジンと照合（`F0_SEED` で再現できる） |
| `npm run typecheck` | TypeScriptの型検査 |
| `npm run formal:typecheck:v3` | v0.3 F1（逐次ターン・ヘクス）とWitnessの型検査 |
| `npm run formal:test:v3` | v0.3 F1のrunテスト（2×4ヘクス2ターン、10ターン時間切れ、Witness述語） |
| `npm run quint:check` | 全モデルの型検査・runテスト・シミュレーション（高速） |
| `npm run quint:verify:all` | M3 の形式検証（F1・F2・F3・F0）を直列に実行し `docs/handoffs/reports/m3-verification.md` に集計（`node scripts/run-m3-quint-suite.mjs` と同じ。`quint:verify:m3` も同じ。時間がかかる） |
| `npm run quint:verify:v3` | v0.3 F1 の検証一式（`docs/handoffs/reports/v3-verification.md`） |

任意のモデルも同じ入口で操作できます。

```sh
npm run quint -- typecheck formal/your-model.qnt
npm run quint -- run formal/your-model.qnt --max-steps=20
npm run quint -- verify formal/your-model.qnt --backend=apalache --max-steps=10
npm run quint -- verify formal/your-model.qnt --backend=tlc --tlc-config=formal/tlc.json
```

Apalache/TLCの利用時はQuintがローカル検査サーバーを起動します。両者は順番に実行してください。
TLCは動作確認用にヒープ上限1GB・ワーカー1つに設定しています。

## 動作確認用モデル

`formal/toolchain-smoke.qnt` は0→1→2→3→0を繰り返す汎用カウンタです。
10ターン4Xのルールを表しているものではありません。

- 型検査、Quint runテスト1件、TypeScript/Rust両シミュレーターを確認。
- シミュレーションからITFの9状態を出力し、Vitestで各遷移を照合。
- fast-checkで操作列を100ケース生成し、性質を検査。
- Apalacheで8遷移まで不変条件 `bounded` を検査。
- TLCで4つの到達可能状態すべてを検査。

意図的に誤った性質 `deliberatelyFalse` も用意しています。
以下は**反例を見つけて終了コード1になることが期待結果**です。

```sh
npm run quint -- verify formal/toolchain-smoke.qnt --backend=apalache --invariant=deliberatelyFalse --max-steps=8
npm run quint -- verify formal/toolchain-smoke.qnt --backend=tlc --invariant=deliberatelyFalse --tlc-config=formal/tlc.json
```

ITF再生は導入確認用の小さな例です。ゲームエンジンと M3 F0 統合モデル（`formal/f0_mvp_integrated.qnt`・`formal/witnesses/f0_witnesses.qnt`）の照合は `tests/mbt/f0-conformance.test.ts` で行い、不一致は元のITFと差分JSONを `tests/regressions/itf/` に保存します。
有界検査の遷移数と、ゲームのターン数は別です。

## 再インストール

npm依存は `package-lock.json` で固定しています。

```sh
npm ci --cache .npm-cache
```

Java 21を再配置する場合は、公式の固定アーカイブを取得し、チェックサムを確認して展開します。
次の展開手順は `.tools/java` が未作成の環境向けです。

```sh
curl -fL --retry 2 -o /private/tmp/10-turn-4x-temurin-21.tar.gz 'https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jdk_aarch64_mac_hotspot_21.0.13.1_2.tar.gz'
echo '48067f2b7c958ed104a9d8a5749be7d25220b0a356b4d2d1bcfaab3e16ad0b14  /private/tmp/10-turn-4x-temurin-21.tar.gz' | shasum -a 256 -c -
mkdir -p .tools
mkdir .tools/java
tar -xzf /private/tmp/10-turn-4x-temurin-21.tar.gz -C .tools/java --strip-components=1
npm run check:toolchain
npm run quint -- run formal/toolchain-smoke.qnt --backend=rust --max-steps=8
```

検査器とRust evaluatorの初回取得にはネット接続が必要です。このマシンでは取得済みです。
Javaの配布元・チェックサムは `.tools/java-install.json` にも記録しています。
生成トレースは `artifacts/`、検査ログは `_apalache-out/` に保存され、いずれもGit管理対象外です。

## 公式資料

- [Quint CLI](https://quint.sh/docs/quint)
- [Quintのモデル検査器](https://quint.sh/docs/model-checkers)
- [Temurinのアーカイブ導入とチェックサム確認](https://adoptium.net/installation/archives)
- [Vitest導入](https://vitest.dev/guide/)
- [fast-check導入](https://fast-check.dev/docs/introduction/getting-started/)

## macOS でのブランチ別配信（CD）

`scripts/cd/` に、tailnet 内へブランチごとのビルドを配信する仕組みがあります。

- launchd が5分ごとに `deploy.sh` を起動し、専用の bare クローンで `git fetch` します
- コミットが変わったブランチだけ `npm ci`→`typecheck`→`build --base=./` を行い、`www/<フォルダ名>/` を差し替えます
  - フォルダ名は、小文字の英数字と `._-` だけのブランチ名ならそのまま（例: `main`）、それ以外は小文字にして置換した名前に `~` とハッシュを付けます（例: `feature/X` → `feature-x~1a2b3c4d`）。macOS の大文字・小文字を区別しないボリュームでも衝突しません
- 同じコミットでの失敗は3回まで（`MAX_ATTEMPTS`）次の実行で再試行し、その後は新しいコミットが来るまで止めます。すぐ試し直すときは `state/<フォルダ名>.failed` を消します
- origin から消えたブランチのフォルダは削除します
- App Store 版 Tailscale はフォルダを直接配信できないため、`127.0.0.1:8714` の静的サーバーを `tailscale serve` で中継します

```sh
scripts/cd/install.sh     # 導入・設定更新（Node 24 が PATH 上に必要）
scripts/cd/uninstall.sh   # 停止
```

配信物とログは `~/.local/share/10-turn-4x-cd/` にあります（`logs/deploy.log`、`logs/build-<フォルダ名>.log`）。
