# M4b-A01 最終統合監査レポート

**APPROVE**（Blocker 0件、Major 0件、Minor 0件、Question 0件）

監査日 2026-11-30（JST）。対象は是正コミット `1879e23acb4a698a562865ecba8f474b02f1a839`（監査開始時の HEAD）。Sol は S01・S02 の2件を Minor とし、Luna の担当範囲は指摘0件だった。是正後の一次検証で S01・S02 の解消を確認し、新規指摘は0件だった。 [監査ブリーフ](M4b-A01-audit-brief.md) · [Sol 報告](M4b-A01-sol-report.md) · [Luna 報告](M4b-A01-luna-report.md) · [是正報告](../tasks/M4b-T04-fix1-report.md)

## 一次検証の条件

リポジトリ外に `git archive HEAD` を展開し、Git 管理外の `node_modules` と `.tools` を複製した。複製中のシンボリックリンク10本の解決先は全て隔離コピー内だった。Node.js 24.19.0、Quint 0.34.0、Temurin Java 21.0.13.1、Apalache 0.62.4、Vitest 5.1.1 を使用した。Quint、Apalache、TLC を直列に実行した。開始前の TLC・Apalache JVM とポート8822の待受は0件。既存の Maestro MCP JVM 5本が動作していた。 [形式スイートの直列実行](../../../scripts/formal-checks.mjs#L205)

## S01 — Chrome の初回ロード

**解消。** 隔離コピーの本番ビルドを Vite preview で配信し、実 Google Chrome 158.0.8127.89 の `--headless=new` を使用した。各サイズで専用の新規プロファイルを作り、CDP の Page、Network、Runtime、Log を有効化してからキャッシュ無効・DSF 1 で初回遷移した。ロード完了後も1.2秒間イベントを採取した。HTML の `rel="icon"` はインライン SVG を参照し、トップページは全サイズで HTTP 200 で、`Network.loadingFailed` も0件だった。 [修正箇所](../../../index.html#L7)

| CSS ビューポート | HTTP 404 / 全4xx・5xx | console.error / JS 例外 | Log.entryAdded 全件 | /favicon.ico 要求 | SVG マス / ラベル | ラベル交差 / 六角形外 | ページ横幅 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1440×1000 | 0 / 0 | 0 / 0 | 0 | 0 | 20 / 61 | 0 / 0 | 1440 px |
| 1280×720 | 0 / 0 | 0 / 0 | 0 | 0 | 20 / 61 | 0 / 0 | 1280 px |
| 390×844 | 0 / 0 | 0 / 0 | 0 | 0 | 20 / 61 | 0 / 0 | 390 px |

初期盤面 SVG は全サイズで 852×599.25 CSS px。61ラベルすべての `getBBox()` で正の幅・高さを取得し、矩形の交差と六角形内への収まりを検査した。盤面内の横スクロールは順に43 / 139 / 520 px動作し、技術パネル5ボタンと HUD の VP 8項目が描画された。 [盤面描画](../../../src/web/board.ts#L340)

## S02 — 航海技術を持たない部隊の海進入

**解消。** `formal/f5_tech_ranged.qnt` の `f5_navigation` で `stepSeaNoNavigation` を遷移に使い、設定の不変条件を空にして `propF5Transitions` 単独で TLC を実行した。生成設定の `PROPERTY q_temporalProps` と生ログの `Action property f5_navigation_f5_machine_propF5Transitions is violated.` を確認した。反例は両陣営の解禁技術が空の状態で A0 が0から海マス6に進入する1遷移で、TLC は**終了13**（生成 2、distinct 2、深さ 2、残り 0）だった。P5-10 単独の同じ負例は終了12だった。是正前の Sol 監査では時相性質単独が終了0だった。修正は `inTurnOk` で盤上の生存部隊が手番内に位置を変えた場合、移動前の技術と設定で `canEnter` を要求する。 [負例遷移](../../../formal/f5_tech_ranged.qnt#L1383) · [進入条件](../../../formal/f5_tech_ranged.qnt#L1840) · [負例設定](../../../scripts/m4b-checks.mjs#L72)

F5 形式スイートは **35/35件**。目的別の正例6構成はいずれも終了0・残りキュー0で、状態数は Sol 監査と一致した。

| TLC 正例 | 生成 | distinct | 深さ | 残り | 終了 |
| --- | ---: | ---: | ---: | ---: | ---: |
| `f5_ranged_combat` | 40,611 | 24,971 | 16 | 0 | 0 |
| `f5_tech_spread` | 241,042 | 96,786 | 18 | 0 | 0 |
| `f5_domestic` | 7,546 | 4,403 | 15 | 0 | 0 |
| `f5_navigation` | 32,614 | 18,702 | 15 | 0 | 0 |
| `f5_medieval_victory` | 183,086 | 71,551 | 16 | 0 | 0 |
| `f5_ten_turns` | 459 | 410 | 24 | 0 | 0 |

標準負例21件は、終了12が11件、終了13が10件。Sol 監査で追加された `stepRangedAnyRange` と `stepThawFinished` も時相性質単独で再実行し、どちらも終了13だった。合計23件全てで反例を検出した。

Witness W5-01〜W5-08 の8本は TLC 終了12。反例から生成した ITF は HEAD の固定フィクスチャと8本ともバイト単位で一致した。事象と TS コアのリプレイ照合は、生成版の55状態（47遷移）を含めて通過した。 [Witness モデル](../../../formal/witnesses/f5_witnesses.qnt) · [照合テスト](../../../tests/mbt/f5-conformance.test.ts#L102)

### SHA-256 と TMPDIR

隔離コピーの `formal/` 以下16本をバイト列から計算し、`git archive 1879e23^` の同16本と比較した。M1〜M4a の14本は親コミットと M4a 検証報告の両方に一致した。`formal/witnesses/f5_witnesses.qnt` は親コミットから不変（`dd966f50c0f2a1ce355dbaf61fd1fc679f9bc78d2cb57b1adf092b4be212df95`）。更新された1本は `formal/f5_tech_ranged.qnt` で、旧 `05af944e69a24106fa0ae646c3b88f1917e3d57442adb5842ba1204adfae3728` から `7e5c0e5b35d87788a023716808d2a470f92ad061f7cc6684a5dd3be9b33551fe` になった。HEAD に含まれる M4b 検証報告と実ファイル16本の差異は0件。 [M4a 検証報告](../reports/m4a-verification.md) · [M4b 検証報告](../reports/m4b-verification.md#L20)

親シェルの OS `TMPDIR` 直下の `SANY*` をファイル名集合で比較した。一次検証開始前 1,121 件、補足 TLC と Witness リプレイ後 1,121 件、**新規 0件**・消失 0件。形式スイート単体でも前 1,121 件・後 1,121 件・新規0件だった。形式スイート35件と追加2件の生ログに、Apalache JVM の不在確認後の TLC 起動が記録されていた。

## 修正後のコマンド実測

| コマンド | 終了 | 結果 |
| --- | ---: | --- |
| `npm run typecheck` | 0 | TypeScript 型検査成功 |
| `npm run quint:check` | 0 | 形式モデルの型検査・テスト・シミュレーション成功 |
| `npm test` | 0 | pretest を含め、58ファイル・1,886件成功 |
| `npm run mbt:fresh` | 0 | F0 156件成功。fresh 50本、seed 743383320 |
| `npm run mbt:f4:fresh` | 0 | F4 196件成功。fresh 50本、seed 754433213 |
| `F5_SEED=645736229 npm run mbt:f5:fresh` | 0 | F5 191件成功。fresh 50本を Sol と同じシードで再生成 |
| `npm run build` | 0 | 本番ビルド成功。Chrome の測定に使用 |
| `npm run quint:verify:m4b` | 0 | 35/35件が期待どおり |
| `F5_FRESH=1 ./node_modules/.bin/vitest run tests/mbt/f5-conformance.test.ts` | 0 | 再生成した Witness 8本を含め 199件成功 |

是正報告の `npm test` は1,918件。隔離コピーでは Git 管理外の生成 Witness を持ち込まず、初回は1,886件だった。差分32件は、V3・F0・F4・F5 の生成 Witness があれば8件ずつ加わるテスト構成と一致する。F5 の生成分は形式スイート後に上表の再照合で実行した。

F5 固定50本・補完37本・固定 Witness 8本の比較は 4,492状態（4,397遷移）。fresh 50本でさらに2,550状態を比較し、既存の33ミュータント検出テストも成功した。

全コマンド終了後、隔離コピーの `tests/regressions/itf/` は `.gitkeep` の1ファイルのみだった。

## 独立監査結果の統合

- **Sol の監査範囲。** 旧 HEAD の TS コア独自プローブ9件と20件の破壊テスト、Chrome 3サイズでの11場面の SVG 測定とキーボード・フォーカス・拒否理由の操作確認を採用した。旧監査 HEAD `3b4fa39` から現 HEAD までの `src/`、`tests/mbt/`、用語集に差分は0件。今回の HTML 差分は head のアイコン指定1行で、初期盤面と初回ロードを現 HEAD で再測定した。 [Sol の TS コア](M4b-A01-sol-report.md#ts-コア境界と独自破壊テスト) · [Sol の Chrome 操作](M4b-A01-sol-report.md#b-実-headless-chrome)
- **Luna の監査範囲。** 拒否理由28種、イベント20種、撃破原因4種、VP 8項目と用語集、17キーの既定値伝播、M3/M4a 設定の互換性を統合した。現 HEAD のコアを再検索し、`Math.random`・DOM・IO・時刻・Web 逆依存の検索では、`rng.ts` の禁止事項コメント1行だけが該当した。現在のテスト実測を上表に記録した。霧、AI、BGM、SE とスマホ UI の `P2-UI-LAYOUT` は既定の後続範囲。 [Luna 報告](M4b-A01-luna-report.md) · [決定ログ](../../decisions/decision-log.md#L157) · [P2-UI-LAYOUT](../../decisions/open-questions.md#L48)
- **検証範囲。** TLC は ADR-M4b-01 の目的別6構成に限る。全操作を含む10ターンの全探索および TLC と TS の全到達状態の等価性は監査範囲外。今回のブラウザー実測は macOS 上の Chrome headless の初回ロードで、実機・タッチ・他ブラウザーは未実測。 [ADR-M4b-01](../../decisions/decision-log.md#L173)

## 後始末

監査用 Chrome・Vite・Node・Apalache・TLC の終了と監査用ポートの待受0件を確認した。隔離コピー、ブラウザープロファイル、測定スクリプト・ログを含む監査用一時ディレクトリを削除した。元の作業ツリーでは `tests/regressions/itf/` が `.gitkeep` のみで、差分はこのレポート1本だった。
