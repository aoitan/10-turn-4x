# A01 移動・同着の縦切り 最終監査報告書

対象は M0〜M2（T00〜T04）、コミット `7dc7c4ec90e80c24f74bcb8662558c18f540d60a`。監査日は 2026-11-26 JST。[Pass 1（Sol）](A01-sol-report.md)と[Pass 2（Luna）](A01-luna-report.md)の独立実行結果を統合し、重要度の境界を対象ソースと保存 ITF で再確認した。

## 全体判定

**REQUEST_CHANGES**（Blocker 0件、Major 2件、Minor 2件、Question 1件）。

必須の W-02 が進入ゼロの反例でも成立扱いになり、生成 Witness の比較では未確認の失効理由を捨てて一致扱いにできる。両方を負例で再現した。現行の保存 Witness 12本は事象を確認でき、移動・戦闘・決着の規則を壊した試行も対応する検査で検出された。差し戻しの根拠は検査の偽陰性2件。

## 必須指摘一覧

| ID | Severity | 対象ファイル:行 | 根拠・反例 | 推奨修正 |
|---|---|---|---|---|
| A01-01 | Major | [f1_witnesses.qnt:148](../../../formal/witnesses/f1_witnesses.qnt#L148)、[f1_slot_movement.qnt:662](../../../formal/f1_slot_movement.qnt#L662)、[f1-witness.mjs:171](../../../scripts/f1-witness.mjs#L171)、[state-projection.ts:96](../../../tests/mbt/state-projection.ts#L96)、[f1-conformance.test.ts:138](../../../tests/mbt/f1-conformance.test.ts#L138) | **W-02 が実際の進入を確認しない。** 生成述語と事象チェッカーは、モデルが `settledMoves` から更新し、再生照合が射影から外す `movedThisTurn` を参照する。枠1の同着で双方が元の位置に残る W-01b の終状態に `Set("A0","A1")` を入れると、変更前は拒否されたトレースが W-02 として受理され、再生も全3状態で一致した。Sol の固定 Witness テスト26件も通過した。現行 W-02 は T1枠1で B1 が `4→3`、枠2で B0 が `5→4` に実際に進入している。 | 生成述語には、枠番号と枠前後の位置差に基づく進入の証拠を持たせる。独立チェッカーは連続状態の予約・位置を読み、同一ターンの異なる2枠で同勢力の別2部隊が予約先に進入したことを判定する。W-01b の差し替え負例が落ちることを回帰検査にする。 |
| A01-02 | Major | [state-projection.ts:335](../../../tests/mbt/state-projection.ts#L335)、[replay-runner.ts:284](../../../tests/mbt/replay-runner.ts#L284)、[replay-runner.ts:308](../../../tests/mbt/replay-runner.ts#L308)、[f1-conformance.test.ts:150](../../../tests/mbt/f1-conformance.test.ts#L150)、[f1-conformance.test.ts:177](../../../tests/mbt/f1-conformance.test.ts#L177) | **生成 Witness で失効要約の差分が消える。** 除外条件は `mbt` 情報なし、枠番号が正、非実在 ID `None`、候補数が `NoCommand` 数以下。生成元と失効理由は照合条件に入っていない。生成側 W-03 のステップ3で `None / InvalidPath` を `None / UnitDead` または未知の理由タグに変えても、事象チェックと再生の全4状態が通った。除外5件の厳密な照合は固定側だけにある。同じ記録の ID を `A1` または `Ghost` に変えると、再生は `summary.skippedCommands[0]` で失敗した。見逃しを確認した範囲はモデル側の余分な `None` 失効。 | まずモデルの `NoCommand` からダミー失効を生じさせない方法を検討する。除外が残る場合は、既知の生成条件と確認済みの理由に限定し、生成側にも除外理由・件数の検査を適用する。未許可の理由、実在 ID、別の未知 ID、上限超過を負例にする。 |

### 改善指摘

| ID | Severity | 対象ファイル:行 | 根拠・反例 | 推奨修正 |
|---|---|---|---|---|
| A01-03 | Minor | [f1_witnesses.qnt:66](../../../formal/witnesses/f1_witnesses.qnt#L66)、[f1_witnesses.qnt:127](../../../formal/witnesses/f1_witnesses.qnt#L127)、[f1-witness.mjs:162](../../../scripts/f1-witness.mjs#L162)、[f1-witness.mjs:188](../../../scripts/f1-witness.mjs#L188)、[f1-witness.mjs:203](../../../scripts/f1-witness.mjs#L203) | **単独の事象検査が部分的。** W-01c の生成述語は `dependentMovesFailedToMelee` の非空だけを要求する。W-11 の凍結後を `phase=Plotting` に変えた例と、W-D13 で第1戦闘の防衛側 B0 の終了時 HP を2から4に戻した例は事象チェッカーを通過し、再生照合ではそれぞれ `state.phase` と `state.units.B0.hp` で失敗した。現行の W-01c と W-D13 は同じ2×4の終盤面で、予約・位置・HPから追従先の2戦闘を確認できる。 | W-11 は決着直後からの全観測状態の不変性を判定する。W-01c と W-D13 は予約と枠前後の位置・HPから当事者を特定し、追従先の部隊が第1戦闘後に残り、第2戦闘へその残HPを引き継いだことを検証する。 |
| A01-04 | Minor | [f1_symmetry.qnt:25](../../../formal/f1_symmetry.qnt#L25)、[f1_symmetry.qnt:34](../../../formal/f1_symmetry.qnt#L34)、[f1_symmetry.qnt:72](../../../formal/f1_symmetry.qnt#L72)、[f1_slot_movement.qnt:1092](../../../formal/f1_slot_movement.qnt#L1092)、[decision-log.md:71](../../decisions/decision-log.md#L71) | **P-08 の任意入力検査は盤面と通行回数に境界がある。** `invP08_AnyBoard` は一列・正方形2×4の有効な枠前入力（陸の通行回数0〜12）について状態結果を比較する。全4部隊で各ターン最大4経路なので一列3Tでは12以下、2×4 2Tでは8以下。A0/B0だけを予約できる10T縮約も Sol の追加 TLC 検査で上限内だった。全4部隊を予約できる通常10Tでは、正規予約を使ってタイル2の通行回数が T9末12、T10枠1後13、枠2後14 になることを再現した。これは通常10Tへの適用範囲の制約で、現行 ADR の対象での対称性違反は確認されていない。 | ADR-M1-01 と検証記録に、盤面・部隊・通行回数の前提、`--max-steps=0` で比較する状態項目、イベント要約を別の TLC 検査で扱う範囲を明記する。通常10Tや新盤面へ適用するときは枠前入力が検査範囲に収まることを確認する。 |

## 質問/ADR候補

| ID | Severity | 対象ファイル:行 | 根拠・反例 | 推奨修正 |
|---|---|---|---|---|
| A01-05 | Question | [resolver.ts:224](../../../src/core/resolver.ts#L224)、[resolver.ts:245](../../../src/core/resolver.ts#L245)、[state-projection.ts:187](../../../tests/mbt/state-projection.ts#L187)、[messages.ts:155](../../../src/web/messages.ts#L155) | 勝者のない正面すれ違いで `ConflictResolved.targetTile` は何を表すか。一列の `2→3→4` と `4→3→2` で双方が押し戻され、位置を固定して勢力名を交換すると、写像後の部隊・タイル状態は一致したまま `targetTile` が4から2に変わった。現在は部隊 ID 順で選ばれた側の行き先を使う。F1 の比較対象は `SlotResolved` の要約で、現在の押し戻し文言はこの値を参照しない。 | 演出がこの値を使う前に、勝者のない競合地点を表す必要があるか決める。地点を表示するなら衝突辺または両到着先を契約候補とする。 |

## 検証ログサマリー

| 実施元 | コマンド・手段 | 結果 |
|---|---|---|
| Sol・Luna | `npm test`（pretest 含む） | 両パスとも30ファイル・882件通過。Sol は一列50本・正方形2×4 20本の固定シード ITF を再生成し、破壊試行の復元後にも同じ件数を確認。 |
| Sol | `./scripts/quint test formal/f1_slot_movement.qnt --main=<module>` | 無変更で一列61件、正方形2×4 10件、10T縮約6件が通過。 |
| Sol | `./scripts/quint verify formal/poc_minimal.qnt --backend=tlc --tlc-config=formal/tlc.json --no-invariant` | 弱公平性付き `eventuallySettled` は成立（57生成 / 23 distinct）。ダメージ0の `stepBroken` と弱公平性なしは期待どおり時相反例（84 / 32、57 / 23）。 |
| Sol | `./scripts/quint verify`、Apalache | 一列と正方形2×4の `invP08_AnyBoard` は `--max-steps=0` で成立。一列の片側被弾変異は State 0 で反例。一列の経路つき `invP08_PlayerSymmetry` は4ステップ（1T）で成立。 |
| Sol | `./scripts/quint verify`、TLC、`formal/tlc-f1.json` | 一列3T・15性質で 1,417,570生成 / 1,047,745 distinct / 深さ14 / 残キュー0。8ワーカー、1GBヒープ。10T縮約の追加検査では 753,548生成 / 574,119 distinct / 深さ42 / 残キュー0で、通行回数の上限12と TimeUp 等が成立。 |
| Luna・統合時の保存ログ照合 | `./scripts/quint --version`、Java の `--version`、`npm ls --depth=0`、`sha256sum`、`artifacts/suite/` | Luna が Quint 0.34.0、Temurin Java 21.0.13.1、依存6件の exact version、モデル SHA-256 6件の一致を確認。統合時に Quint の同梱コードの既定値と保存ログの Apalache 0.62.4（build `7954daf`）を照合。保存ログでは一列・2×4の Apalache が State 8 に到達し、正方形2×4 2Tの TLC は 3,416,637生成 / 2,470,788 distinct / 深さ10 / 残キュー0。 |
| Luna | `npm run typecheck`、`npm run build`、静的確認とテスト | 型検査成功。Vite は17モジュールをバンドル。5盤面の文字・形・線種、12イベント・11拒否理由・6失効理由の文言、D-12後の操作ロックと領土数表示をソースとテストで確認した。順列・設定値の伝播、core の依存境界と M2 機能範囲にも追加指摘なし。 |
| 統合 | `node --input-type=module`。保存 ITF をメモリ上で再生・変異し、TSエンジンを直接呼び出した | 固定と生成側は12本ずつで、対応ファイルはすべてバイト一致。固定12本の事象検査と全状態・比較対象の要約の再生照合が成功。A01-01〜03の負例と、A01-04の通行回数、A01-05のイベント値差を再現。全待機のT10で `Finished / GameOver / TimeUp`、領土数 A=2・B=2、以後の両勢力の予約拒否も確認。 |
| Sol・統合 | 計画書・判断ログ・仕様正本の比較 | Sol が計画書 §2.0 と判断ログの対応26行、および配置コミットから監査対象までのローカル仕様の差分なしを確認。統合時に Google Docs の Tab 1 から v0.2 本文を取得し、Markdown書式・空白を正規化した見出し・段落・表セル129項目と参照リンクの一致を確認。 |

Sol が生 ITF で確認した事象は、W-01a/b の同着勝者進入・双方押し戻し、W-01c と W-D13 の追従先での第2戦闘、W-02 の別2部隊の進入、W-03 の中立マス通過非領有、W-08/s/h の対称競合、W-09 の相打ち、W-11 の首都陥落後の停止、W-D11 の第三部隊による進入阻止。W-08h は位置交換も成立するため、逆向き辺だけの成立例は W-D11 で確認した。[Pass 1 の Witness 別ログ](A01-sol-report.md#2-witness-12本の生-itf-確認)

### 破壊テスト一覧と復元確認

Sol は一時コピーで各変更を個別に適用し、`./scripts/quint test`、`./scripts/quint run --invariants`、Vitest の単体・固定 ITF 照合を実行した。表の件数は TS を壊したときに検出した ITF 本数（固定シード / 固定 Witness）。0件の試行は記載した別の層で検出した。

| 規則 | 加えた変更と検出結果 |
|---|---|
| 同着、#1、#4→#1 | 同着分類の無効化 11 / 5、逆向き辺比較の破壊 18 / 2、失効移動を競合候補に戻す変更 15 / 0。F1・TSの対象単体検査でも失敗。 |
| P-02 | 重複予約の受理と、検証を迂回した解決での再実行は各 0 / 0。いずれもF1・TSの単体検査で失敗し、予約側はF1の不変条件でも検出。 |
| P-03、#3、#4 | 通過領有 19 / 4、空いたマスへの進入省略 9 / 0、相手が残った場合の近接切替の省略 1 / 2、枠開始時に途中マスの敵を無視 36 / 0。#3の近接切替とD-13は2×4で検出。 |
| #7、D-11 | 失敗部隊を途中マスに残す 33 / 2、失敗経路の通行を加算 50 / 6、第三部隊がいても競合勝者を進入させる 0 / 1。F1では帰還、通行回数、重なり禁止の不変条件がそれぞれ反例を出した。 |
| D-12 | 上限での停止を1ターン遅らせる 68 / 0。上限10の時だけ遅らせる対照は 0 / 0 で、10T単体テストが検出。予約拒否とフェーズガードの破壊は各 19 / 0。F1 の決着後の予約・枠・ターン末の拒否テストも個別に失敗。 |
| D-13、#2 | 第2戦闘前に相手のHPを戻す 1 / 2、防衛側の反撃を無効化 50 / 6。F1・TSの対象単体検査でも失敗。 |
| P-08 | TS の競合を部隊順の逐次処理に変えると 5 / 3、片側だけの被弾は 28 / 8。F1 の片側被弾は状態対称性、片側だけを要約に記録する変更はイベント要約の対称性で検出。 |

Sol は試行ごとに復元し、最後に `npm test` を再実行した。初回と復元直後の pretest は [生成スクリプト](../../../scripts/generate-f1-traces.mjs#L61)で2件の `quint run --mbt` を並列起動した。ブリーフの同一ポートに関する直列指定は Apalache/TLC が対象で、Sol の両検査器は直列で実行された。Sol は一時コピーでシミュレーションも直列にして再実行し、882件の通過と固定シード70本の `vars`・`states` の一致を確認した。統合時の負例はディスクに書かず再生した。終了時の Git 差分とパス一覧を確認し、成果物は監査報告3ファイルのみ。

## 未検証範囲とM3へのリスク

- **形式検査の再実行範囲。** 既存の形式スイート42項目は全件再実行していない。一列・正方形2×4の8ステップ Apalache、正方形2×4の TLC 全探索は保存ログの参照で、Apalache Witness 12本も保存 ITF の確認まで。一列3T・2枠には `T×(S+2)=12` 遷移が必要で、一列の8ステップ検査は2T、経路つき P-08 の4ステップは1T。2×4の8ステップは2Tを含む。ターン末決着後の追加の停止遷移を見るにはさらに1ステップ必要。TLCの到達状態探索とは区別する。[既存検証記録](../reports/latest-verification.md#ゲームターン数とquintステップ数の対応)
- **盤面・ターン・イベント。** 全4部隊を予約できる通常10T、ヘクス・3×3以上の盤面の F1 照合、TLC のデッドロック検査、個別の生イベント列の完全性は未検証。D-12の10T停止については縮約 TLC と通常設定の TS 実行で確認した。TLCの既存範囲は一列3T・正方形2×4 2T・10T縮約。PoC の弱公平性付き決着検査は PoC の終了条件に限る。[既存検証記録](../reports/latest-verification.md#制約未検証範囲)
- **UI。** SVG・DOM配線・ビルドとテストを確認した。実ブラウザでの初見プレイ、キーボード操作、スクリーンリーダー、色覚シミュレーション、狭い画面・実機での視認性は未確認。[Pass 2](A01-luna-report.md#未検証範囲と次工程への注意)
- **M3。** 補給・接続・先着収入・安定生産・正式な勝利条件は独立の受け入れ検査が必要。M3の Witness に現行方式を継承すると、補助履歴の誤集計や要約の除外が、収穫や生産の取り違えを隠すおそれがある。A01-01とA01-02の負例を検出できるようにしたうえで、予約と前後状態から事象を判定し、個別の収入・生産を遷移ごとに照合する。[初期実装計画 §6.2](../../initial-implementation-plan.md#62-状態比較の粒度設計完全状態-vs-観測可能状態)
