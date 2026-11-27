# V3-A01 統合最終監査レポート

- 監査日 2026-11-27（JST）。対象は `main` の `38b40ef7f2e0e310432a79301f33af72d231e88a`。V3-T04-fix2 は `b4443c4`（Part A）と `20ca37f`（Part B）。Part B から監査対象までの差分は再監査ブリーフ1件。
- 初回 Pass 1・Pass 2 と再監査1の指摘を、対象コミットの仕様、モデル、実装、テストと今回の独立実行で照合した。再監査1の報告は `dbcfb72` に保存されている。[初回監査](V3-A01-audit-brief.md)・[Pass 1](V3-A01-sol-report.md)・[Pass 2](V3-A01-luna-report.md)・[再監査2](V3-A01-reaudit2-brief.md)・[修正報告](../tasks/V3-T04-fix2-report.md)

## 全体判定

**APPROVE**（Blocker 0 / Major 0 / Minor 0 / Question 0）

再監査1の残件3件は解消。前回の JS チェッカーが受理した生 ITF 7件を、現行の JS チェッカー単体がすべて拒否した。Quint 上で P-11 単独違反を確認し、Esc 後のリスナー登録先の記述は `document` で一致した。形式スイート **35/35 PASS**、対象 .qnt **6/6 SHA-256 一致**、指定の5コマンドはすべて終了コード0。固定8本、別経路2本、今回再生成8本を JS と TS MBT で受理した。[JS チェッカー](../../../scripts/f1-turn-witness.mjs#L573)・[Quint 分離テスト](../../../formal/f1_turn_movement.qnt#L955)・[Web 配線](../../../src/web/main.ts#L118)

## 必須指摘一覧

**未解決 0件。**

| 再監査1の残件 | 判定 | 一次根拠 |
| --- | --- | --- |
| **V3-A01-R1-M01**（Major）生 ITF と初期状態 | 解消 | `itfMap` は生キーの型を検査し、上書き前に重複を拒否する。部隊キーは文字列、タイルキーは厳格な ITF 整数。整数・集合・タグのキー集合と値も検査する。完全な Witness は後続の分類前に状態0の全観測項目を照合する。前回7件と追加21件を JS 単体で拒否。 |
| **V3-A01-R1-m01**（Minor）P-11 単独分離 | 解消 | `stayFinishedCorruptStationedWith` で A1 の手番開始位置だけを1→5に変更すると、12不変条件のうち P-11 だけが破れる。MP 解凍では P-02 と P-11 が破れ、残る10個は成立する。現行のコメント・Quint テスト・形式検証レポートで説明が一致する。 |
| **V3-A01-R1-m02**（Minor）キーイベントの登録先 | 解消 | 草案 §1 とフォーカステスト冒頭が `document.addEventListener("keydown", handleKeyDown)` に一致する。現行仕様・用語集・Web ソース・テストに旧登録先を現行動作として記した箇所は見つからなかった。旧作業報告の記述は当時の経緯として確認した。 |

参照 [型別デコード](../../../scripts/f1-turn-witness.mjs#L60)・[状態0の検証](../../../scripts/f1-turn-witness.mjs#L407)・[負例アクション](../../../formal/f1_turn_movement.qnt#L418)・[Quint テスト](../../../formal/f1_turn_movement.qnt#L932)・[形式検証レポート](../reports/v3-verification.md#制約未検証範囲)・[草案](../../spec/game-design-v0.3-draft.md#L21)・[フォーカステスト](../../../tests/unit/web-focus.test.ts#L1)

### 改善指摘

**新規 0件。** 初回の7件を以下のとおり確認した。

| 初回の指摘 | 判定 | 確認内容 |
| --- | --- | --- |
| Sol Major 1 状態デコードと遷移 | 解消 | 生 ITF の型・キー集合・状態0を厳格照合。合法な次状態を列挙し、一意の完全一致を要求する。初回の偽造8種と再監査1の7種を対照付きで再検証した。 |
| Sol Major 2 W-07 決着後の凍結 | 解消 | `stay` で部隊8項目・タイル3項目を含む観測8変数を照合。初回の5項目の偽造と現行 W-07 の8項目の個別改変を再検証した。 |
| Sol Major 3 合法な別反例の受入 | 解消 | W-01〜W-08 の揃い、JS による事象成立、TS の全状態再生で判定する。固定・別経路・再生成を独立に照合し、欠損・余剰・誤った事象・凍結破壊・偽の `lastAction.preUnits` の拒否テストも通過した。 |
| Sol Minor 1 形式負例の分離 | 解消 | 訪問更新を保つ再訪は P-06 だけが破れる。MP 解凍は P-02/P-11、手番開始位置だけの改変は P-11 のみ。隔離 Quint で各ケースの12個すべてを評価した。 |
| Sol Minor 2 W-02 の新規領有 | 解消 | 固定 W-02 の B1 は 5→1→2。中立の1は通行+1で中立を維持し、手番末に2が A→B。Quint と JS の双方が自領への到着を除外する。 |
| Luna Minor 1 用語分離 | 解消 | 手番開始地点 `stationedAtTurnStart` は V3-08 / D-07 の地形バフ用。V3-Q3 / #6 の再訪拒否は、手番開始時に現在地で初期化し、進入ごとに更新する `visitedThisTurn` を参照する。 |
| Luna Minor 2 Esc とフォーカス | 解消 | 選択解除と盤面フォーカスの解放後にカーソルを保持し、キー操作が継続する。フェイク DOM の6件と今回の headless Chrome で確認した。 |

参照 [Quint Witness](../../../formal/witnesses/f1_turn_witnesses.qnt)・[JS の負例テスト](../../../tests/unit/f1-turn-witness.test.ts)・[MBT の受入条件](../../../tests/mbt/witness-set.ts)・[用語集](../../glossary.md)・[フォーカス制御](../../../src/web/focus.ts)

## 質問/ADR候補

**新規 0件。** V3-Q1〜Q4 は草案と決定記録の解釈を採用。行動枠は最初のコマンドで消費し、部隊切替後も残り MP を使える。ADR-V3-M1-01 の操作部隊制限・写し省略・通行量の上限は10ターン縮約に限定される。初期値の照合は F1 の `init` と最新の再監査ブリーフを基準とした。旧修正指示書の例示値には相違があり、実行したモデルでは `PlayerTurn/Playing`、B の初期 MP は0、タイル2と5も初期領有に含まれる。[決定ログ §6](../../decisions/decision-log.md#L79)・[未決事項 §5](../../decisions/open-questions.md#L64)・[F1 の初期化](../../../formal/f1_turn_movement.qnt#L239)

## 検証ログサマリー

### 実行環境・コマンド・SHA-256

対象コミットを `git archive` で作業ツリー外の一時領域に展開し、ロックされた依存とリポジトリの Java・Quint ツールを複製した。指定5コマンドを連結し、生成 Witness のないコピーで実行。形式スイートは別の隔離コピーで `spawnSync` により Apalache / TLC を1検査ずつ直列実行し、フォアグラウンドのコマンド終了を待った。再生成版を残した同コピーで最後の2コマンドを再実行した。

```sh
npm run typecheck && npm run quint:check && npm test && npm run mbt:fresh && npm run build
node scripts/run-v3-quint-suite.mjs
npm test && npm run mbt:fresh
```

| 検査 | 終了コード | 今回の実測 |
| --- | ---: | --- |
| `npm run typecheck` | 0 | TypeScript 型検査成功 |
| `npm run quint:check` | 0 | 型検査、シミュレーション、Quint テスト89件。smoke 1・PoC 8・型15・主33・縮約9・Witness 23 |
| `npm test` | 0 | 生成前 24ファイル・589件、生成後 24ファイル・605件 |
| `npm run mbt:fresh` | 0 | 生成前 134件、生成後 142件 |
| `npm run build` | 0 | Vite 8.3.8 の production build 成功 |
| `node scripts/run-v3-quint-suite.mjs` | 0 | 35/35 PASS。正常終了19件・期待違反16件。子検査の実時間合計23分51.125秒 |

生成版を配置すると8本分ずつ、JS の単体検査と TS の再生検査が追加される。固定シード 20261127 と再生成後の新規シード 43798764 は各50本・各25状態で、合計2,500状態が TS コアと一致した。相異なる状態列はそれぞれ49本と50本。生成前の新規シード 518646645 は相異なる49本を含んだ。今回の実行環境は Node.js v24.19.0、npm 12.0.2、Quint 0.34.0、Java 21.0.13.1、Apalache 0.62.4（`7954daf`）、同梱 TLC。[形式スイート](../../../scripts/run-v3-quint-suite.mjs)・[トレース生成](../../../scripts/generate-f1-traces.mjs)・[MBT 適合性](../../../tests/mbt/f1-conformance.test.ts)

SHA-256 はバイト列から独立に算出し、コミット済み集計と今回の再生成集計の双方に **6/6 一致** した。両集計で35項目の ID・期待結果・終了コードが一致した。[コミット済み形式検証レポート](../reports/v3-verification.md#モデルの設定)

| ファイル | SHA-256 |
| --- | --- |
| `formal/toolchain-smoke.qnt` | `6fd611d340ec4a382fe92cc61111a380765f24fd42513afc3e36b36c28d74c7b` |
| `formal/poc_minimal.qnt` | `10e027e01cf6eb43cc78b68b5387d355af7dee126cfaf6521e2db2b0f06a6f49` |
| `formal/f1_turn_types.qnt` | `2cd0167ff924354cebe52a555df65d3b94ac23976fe0e06e50949b00c4fca14c` |
| `formal/f1_turn_types_tests.qnt` | `cdd3c51b77de52a2bd6f6af501f0c1da2e6b6e2056fd3c5b75d73e585975277c` |
| `formal/f1_turn_movement.qnt` | `3a99a517aa86bc6cda7dfe5e0aa526d8432212b64156976658710b7f4804d132` |
| `formal/witnesses/f1_turn_witnesses.qnt` | `ebff27e665979623c380b3229c5bf688a841804b4f59c8750edd824e17a5264c` |

### 形式モデルと負例

| 検査 | 実測 | generated / distinct / 深さ / 残キュー | 秒 |
| --- | --- | --- | ---: |
| Apalache 主設定 | 最大5ステップで12不変条件に違反なし | — | 639.766 |
| TLC 2ターン主設定 | 12不変条件および `propTurnTransitions` に違反なし | 2,378,185 / 1,492,893 / 22 / 0 | 72.564 |
| TLC 10ターン縮約 | 12不変条件および `propTurnTransitions` に違反なし | 3,741,345 / 1,571,209 / 44 / 0 | 88.483 |

TLC の負例6件はすべて終了コード1で、期待した違反の生ログを確認した。主設定は指定した P-03・P-06・P-11 をそれぞれ TLC の `q_inv` 違反として検出し、縮約は3件とも `propTurnTransitions` 違反。初期状態を含む反例は主設定 2・3・6 状態、縮約 2・3・13 状態。両設定の再訪反例は A0 3→6→3。決着後の手番開始位置の単独改変は Quint の指向テストで検証した。

`revisitIsRejectedTest`・`thawAfterFinishIsRejectedTest`・`corruptStationedAfterFinishIsRejectedTest` を個別指定して3/3成功。さらに監査用コピーで、全12不変条件の真偽と、決着時の写しに戻すのに必要なフィールドを明示するテストを3本実行し、3/3成功。初回の移動は全条件成立で再訪時だけ P-06 違反。決着後の A1 は位置4・MP0を保ち、`stationedAtTurnStart` のみを1→5にすると P-11 が破れる。MP を0→2にする別経路では P-02 と P-11 が破れる。正規の決着・時間切れ・Draw の指向テストも通過した。[F1 状態機械](../../../formal/f1_turn_movement.qnt#L239)・[P-02](../../../formal/f1_turn_movement.qnt#L460)・[P-11](../../../formal/f1_turn_movement.qnt#L555)・[負例テスト](../../../formal/f1_turn_movement.qnt#L932)

### 生 ITF・Witness・TS MBT

実行した Quint の状態0、TS の `createInitialState` の射影、全18 Witness の状態0が一致した。T1/A、`PlayerTurn/Playing/NoWinner`、枠2、HPは全4。A0/A1 は位置3/2・MP2・訪問集合は各現在地、B0/B1 は位置4/5・MP0・訪問集合は空。開始位置は各現在地、行動済み・移動済みは全 false。初期タイル所有は2,3が A、4,5が B、残りが中立。全タイルの通行0、道路 false。[盤面と定数](../../../formal/f1_turn_types.qnt#L50)・[Quint の初期部隊・タイル](../../../formal/f1_turn_movement.qnt#L155)・[JS の初期状態](../../../scripts/f1-turn-witness.mjs#L414)・[MBT 再生](../../../tests/mbt/replay-runner.ts#L301)

| 入力 | fix2 前の JS | 現行の JS | 拒否根拠 |
| --- | --- | --- | --- |
| 壊れた A0 を正規行の前に挿入 | 受理 | 拒否 | `units` の重複キー A0 |
| 壊れた海マス7を正規行の前に挿入 | 受理 | 拒否 | `tiles` の重複キー7 |
| タイルキーを文字列 `"7"` に置換 | 受理 | 拒否 | タイルキーは `#bigint` |
| 中立マスの `None` を未知タグに置換 | 受理 | 拒否 | `None/Some` のタグ検査 |
| `turn.#bigint` を `"1e0"` に置換 | 受理 | 拒否 | 10進整数文字列の検査 |
| 初期枠2→1・最初の移動後の枠1→0 | 受理 | 拒否 | 状態0の `remainingSlots` |
| 全状態で B0 の HP4→2 | 受理 | 拒否 | 状態0の `units.B0.hp` |

fix2 前の比較には `dbcfb72` のチェッカーを使用。同じ固定 W-01 の無改変版は両 JS と TS で成功。枠・HP の負例は `lastAction.pre*` も合わせ、TS 側でも状態0の該当パスで拒否した。追加21件では同一値の重複、整数表記が異なる重複、異型部隊キー、余剰キー、安全範囲外の整数、`#set` の異型・重複、壊れた Option・列挙と、初期領有・通行の捏造を確認。初期枠・HP・領有・通行の4例は遷移として整合し、部分列用の `classifyTransitions` を通る。完全な Witness の入口で拒否されることを確認した。[デコーダ](../../../scripts/f1-turn-witness.mjs#L82)・[分類と Witness の入口](../../../scripts/f1-turn-witness.mjs#L427)

Apalache は否定不変条件の違反で8本を再生成した。全18本で JS が事象を確認し、TS が初期状態から最終状態まで再生した。

| Witness の出所 | 本数 | 状態 / 遷移 | 固定版との操作列の差 |
| --- | ---: | --- | --- |
| コミット済み固定 | 8 | 43 / 35 | — |
| コミット済み別経路 | 2 | 11 / 9 | W-01 は A0 3→6（固定は A1 2→1）。W-07 は T2/A の `WinnerA`（固定は T1/B の `WinnerB`）。 |
| 今回の再生成 | 8 | 43 / 35 | バイト列は8/8、操作列は6/8相違。W-02 は固定の B1 5→1→2 から B0 4→1→2 に、W-07 は T1/B 勝利から T2/A 勝利に変わった。 |

再生成の W-01〜W-08 の実深さは 2・5・2・2・4・9・7・4。固定8本では `lastAction`・`frozen`・`postFinishSteps` を外しても JS が事象を確認した。TS MBT は `lastAction.pre*` 5項目とイベントから作った要約を別途照合し、決着後に盤面内全移動・全攻撃・手番終了を試して `GameFinished`・イベント0件・状態の参照同一性を要求する。[Witness の受入検査](../../../tests/mbt/witness-set.ts)・[状態射影](../../../tests/mbt/state-projection.ts)・[再生器](../../../tests/mbt/replay-runner.ts)

### 破壊検証と Web 操作

`02731e8` 時点のチェッカーと固定フィクスチャで、枠0、2部隊目の枠不消費、MP0攻撃、再訪、3歩目、ターン飛び、撃破後の盤上残留、タイル削除を同じ生 ITF に再現した。初回の JS は8/8受理、現行は8/8拒否。初回 W-07 の末尾で MP・行動済み・移動済み・訪問集合・開始位置を変える5件も、初回5/5受理から現行5/5拒否。現行の固定 W-07 では生存部隊の全8項目を個別に変え、JS の Witness 判定、遷移分類、TS の3経路すべてが8/8拒否した。

TS は `src/core` の実ソースを隔離コピーで1種ずつ変更し、毎回復元した。実行は `vitest run tests/unit/core-t02 tests/mbt`。無改変は317/317成功し、下表は各破壊で失敗したテストの数。ユニット109件、property 14件、MBT側194件。既存の MBT 破壊アダプター13種についても検出と回帰保存のテストが成功した。[コア規則](../../../src/core/resolver.ts)・[コマンド検証](../../../src/core/validation.ts)・[property テスト](../../../tests/unit/core-t02c-property.test.ts)・[MBT 破壊アダプター](../../../tests/mbt/helpers/engine-mutations.ts)

| TS の破壊 | ユニット | Property | MBT |
| --- | ---: | ---: | ---: |
| 移動直後に領有 | 10 | 3 | 88 |
| 訪問履歴を保ったまま再訪を許可 | 5 | 2 | 0 |
| 残り1枠で未行動部隊の枠を消費しない | 6 | 3 | 60 |
| 行動済み部隊が追加行動でも枠を消費 | 3 | 3 | 61 |
| 不発攻撃で手番開始位置へ戻す | 2 | 3 | 16 |
| 不発攻撃で対象マスの通行加算 | 6 | 2 | 59 |
| 撃破しても進入しない | 6 | 1 | 47 |
| 空の敵首都への進入時に手番終了・勝利 | 7 | 1 | 13 |
| 通行可能にした海を領有 | 1 | 2 | 0 |
| 決着後の手番終了を許可 | 4 | 1 | 57 |
| 時間切れを1ターン早める | 4 | 1 | 62 |
| 進入で手番開始位置を上書き | 4 | 1 | 90 |
| 道路化を閾値の次の進入へ遅らせる | 4 | 1 | 37 |

ユニットと property は各13/13種、MBT は11/13種を検出。正規 F1 トレースに禁止された再訪コマンドと海解禁がないため、該当する2件はユニットと property が検出を担う。初期HP・攻撃力・枠・MP・終了ターン・道路閾値・海の通行可否の設定伝播、海解禁時の非領有、盤面座標からの独立性、対称盤面2種の勢力交換、コアの DOM・IO・時刻・乱数境界も既存テストで確認した。公開 API では A0 が海マス7に進入して手番を終えると位置7・通行1・領有なし。3盤面とも20回目の手番終了で TimeUp となり、その後の移動・攻撃・手番終了の計299件を状態の参照同一性を保って拒否した。[設定伝播](../../../tests/unit/core-t02c-ruleset-propagation.test.ts)・[コア境界](../../../tests/unit/core-purity.test.ts)

Web は3種のヘクス盤面。SVG のマスに `role="button"`・`tabindex`・`aria-label` があり、領有・部隊・地形・道路・候補を文字や形でも示す。イベント8種・拒否理由14種と勝敗文言を、用語集、実装、ユニットテストで照合した。ビルドを隔離 headless Chrome 158.0.8127.89 で実行し、Esc 後の `BODY` フォーカス、カーソル保持、Enter/Space による再選択、3盤面×12キーでの期待マスへのカーソル移動とフォーカス復帰を確認した。盤面外のボタン・入力欄は Esc 後もフォーカスを保持し、三種の入力要素にフォーカスがあると方向キーで盤面は動かない。2×4で1歩停止から不発攻撃後の中間マス残留、空手番20回での TimeUp と決着後の操作ロックも確認した。[盤面](../../../src/web/board.ts)・[文言](../../../src/web/messages.ts)・[キー配線](../../../src/web/main.ts#L104)

監査の一時コピー、生成物、破壊検証ファイルとブラウザー用プロファイルは削除した。終了時の作業ツリー差分は本レポート1件で、`tests/regressions/itf/` は `.gitkeep` のみ。

## 未検証範囲とM3へのリスク

- 形式探索と MBT の盤面は 2×4 odd-r の既定規則。Apalache の5ステップは A の1手番の最大操作数に相当する。TLC 主設定は2ターン全域。10ターン側は操作部隊 A0/B0、遷移前の写しなし、通行値上限2。全操作部隊での3ターン目以降、別盤面、海解禁、10ターン間の通行3以上の実数、デッドロックは形式探索の対象外。有限シードと試作パラメータの単体・property 検査はその範囲で成立した。[形式検証の制約](../reports/v3-verification.md#制約未検証範囲)・[縮約の ADR](../../decisions/decision-log.md#L104)
- ブラウザーは単一の headless Chrome。実プレイでの1歩停止の操作負荷、先後バランス、タッチ実機、他ブラウザーとスクリーンリーダーは未検証。
- M3 で地形バフを適用する際は手番開始位置の意味、施設建設では未移動と残り MP の条件、補給・道路効果の追加では通行の上限が振る舞いを保つかを再評価する。徴兵で可変部隊数を扱うと、モデル・Witness チェッカー・MBT 射影の固定IDの前提が変わる。正式 VP と複数の勝利条件の優先順は M3 の既存論点として残る。[仕様草案 §2–3](../../spec/game-design-v0.3-draft.md#L25)・[既存の未決事項](../../decisions/open-questions.md)
