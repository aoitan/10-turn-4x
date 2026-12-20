# 10ターン4X

全10ターンで1つの時代が決着する、軽量マップ＋国家運営型の4Xストラテジーゲームです。ソロ（vs AI）を主軸に、ブラウザで遊べます。

- **勝利条件**: 軍事（敵首都の陥落：即時決着）・科学（最終技術への到達）・経済（接続領土数と所持資金の規定値到達）のいずれかで決着（科学・経済は B 手番末に裁定）。10ターンで決着しなければ総合VPで判定します。
- **盤面**: ヘクスの内海・半島型マップ。到着したマスだけを領有し、2回通ったマスは全勢力共有の道路・航路になります。
- **主な要素**: 行動枠制のターン進行、補給と飛び地、施設（経済・科学・防衛）、技術ツリーと技術伝播、ハイブリッドな霧、部族遺跡、4つの文明プリセット。

ルールはQuintで形式化し、Apalache・TLCでの検査と、生成したトレースによるTypeScriptエンジンの照合（モデルベーステスト）で整合性を確かめながら実装しています。

## 現在の状況

現行の古代地中海編は M0〜M12（ルール実装・形式検証 `F0`〜`F8`・バランス調整・ビジュアルUI・Web Audio 音響・演出）が完了し、オフライン研究用の限定情報 MCTS（M13 Stage 0）と経済志向ヒューリスティック AI も統合済みです（詳細は [`docs/m10-m12-backlog.md`](docs/m10-m12-backlog.md)・[`docs/reports/M13-imperfect-mcts-completion-report.md`](docs/reports/M13-imperfect-mcts-completion-report.md)）。
現在は次期フェーズ（**M14+：拡張基盤・群島フレーバー・盤面主役UX刷新・アセットパイプライン**）の仕様策定が完了しており、実装ロードマップは [`docs/m14-extension-roadmap.md`](docs/m14-extension-roadmap.md) にあります。

| ドキュメント | 内容 |
| --- | --- |
| [`docs/spec/current-rules.md`](docs/spec/current-rules.md) | 現行ルールの仕様。ルールを知りたいときはこれを読む |
| [`docs/spec/`](docs/spec/) | その他の仕様（v0.2スナップショット、v0.3草案、仕様と検証の対応表、次期M14+仕様4本） |
| [`docs/decisions/decision-log.md`](docs/decisions/decision-log.md) | 設計判断の記録（M1〜M14+） |
| [`docs/decisions/open-questions.md`](docs/decisions/open-questions.md) | 未確定論点・実験待ち項目の追跡台帳 |
| [`docs/m14-extension-roadmap.md`](docs/m14-extension-roadmap.md) | 次期 M14+ 依存関係ロードマップ・受け入れ条件・監査計画 |
| [`docs/initial-implementation-plan.md`](docs/initial-implementation-plan.md) | 初期実装計画と形式検証の設計 |

## 遊ぶ

Node.js 24（[`.nvmrc`](.nvmrc)）が必要です。

```sh
npm ci
npm run dev
```

表示されたURL（既定は http://localhost:5173 ）をブラウザで開きます。配布用のビルドは `npm run build` で `dist/` に出力されます。

## 形式検証・テストのツールチェーン

### 導入済み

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
リポジトリのルートで、次の入口から実行してください。

```sh
npm run quint -- --version
npm run check:toolchain
```

### 個別の実行

| コマンド | 確認するもの |
| --- | --- |
| `npm run formal:typecheck` | Quintモデルの型・effect検査 |
| `npm run formal:test` | Quintのrunテスト |
| `npm run formal:simulate` | 8遷移のシミュレーションとITF生成 |
| `npm run formal:apalache` | 不変条件を8遷移まで有界検査 |
| `npm run formal:tlc` | 4つの到達可能状態を網羅検査 |
| `npm test` | 全モデルの固定シードの MBT トレースと smoke・poc の ITF を再生成してから、Vitest と fast-check を実行。CI では、モデルや生成スクリプトが変わらない限りトレースをキャッシュから使う |
| `npm run mbt:traces` | `formal/f0_mvp_integrated.qnt`（`f0_mvp_main`）の `--mbt` トレースを固定シード 20261128 で50本生成し `artifacts/m3-traces` に置く（`npm test` の前に自動実行） |
| `npm run mbt:fresh` | 固定シードに加え、毎回変わるシードで50本を `artifacts/m3-fresh-traces` に生成し、エンジンと照合（`F0_SEED` で再現できる） |
| `npm run typecheck` | TypeScriptの型検査 |
| `npm run formal:typecheck:v3` | v0.3 F1（逐次ターン・ヘクス）とWitnessの型検査 |
| `npm run formal:test:v3` | v0.3 F1のrunテスト（2×4ヘクス2ターン、10ターン時間切れ、Witness述語） |
| `npm run quint:check` | 全モデルの型検査・runテスト・シミュレーション（高速） |
| `npm run quint:verify:all` | 全モデル（F0〜F9）の形式検証スイートを直列に実行する（1時間以上かかる）。`npm run quint:verify:all -- m8a f9` のように絞れる。各スイートの結果は `docs/handoffs/reports/*-verification.md` に書かれる |
| `npm run quint:verify:m3` | M3 の形式検証（F1・F2・F3・F0）を直列に実行し `docs/handoffs/reports/m3-verification.md` に集計 |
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

### 動作確認用モデル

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

### 再インストール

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

## ライセンス

ソースコードは [MIT License](LICENSE) で公開しています。
