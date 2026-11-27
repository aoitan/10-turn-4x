# V3-A01 統合最終監査レポート

- 監査日 2026-11-27（JST）
- 監査対象 `main` の `c0b7772ff76f329afcdc14baa1f9b142f4264957`。修正対象は V3-T04-fix1 の `e5491cd`（Part A）と `dcd50f2`（Part B）。
- Pass 1・Pass 2 の指摘を再監査項目に対応づけ、Git の修正差分、現行の仕様・モデル・ソース、テスト、生 ITF と再実行結果で確認した。[初回監査指示](V3-A01-audit-brief.md)・[Pass 1](V3-A01-sol-report.md)・[Pass 2](V3-A01-luna-report.md)・[再監査指示](V3-A01-reaudit1-brief.md)

## 全体判定

**REQUEST_CHANGES**（Blocker 0 / Major 1 / Minor 2 / Question 0）

前回 Sol の遷移偽造8種と凍結の5項目改変は修正後にすべて拒否された。固定・別経路・再生成の Witness は TS コアと一致し、Esc 後の操作も Chrome で成立した。統合を保留する理由は、**形式スイートが単独で使う JS チェッカーが、重複した部隊・タイルのキーや、誤った初期行動枠を含む生 ITF を受理する**こと。TS MBT を通すと同じ入力は拒否される。形式スイートの成功とこの入力検証の欠落は並存する。[JS チェッカー](../../../scripts/f1-turn-witness.mjs#L58)・[形式スイート](../../../scripts/run-v3-quint-suite.mjs#L116)・[MBT の受入条件](../../../tests/mbt/witness-set.ts#L29)

## 必須指摘一覧

**V3-A01-R1-M01（Major、Sol Major 1 のデコード・初期化検証が未充足）**  
`decode` が `#map` のキーを `String` に変換し、`Object.fromEntries` で同名キーを上書きしてから `expectKeys` に渡す。固定 W-01 の状態1で、生の `units.#map` の先頭に同じ `A0` として `["A0", {"hp":{"#bigint":"99"}}]` を追加すると、元の正しい行が残り、追加行の範囲外 HP と7フィールドの欠落が消える。海マス7の重複行でも再現した。タイルIDの整数を文字列 `"7"` に替えた例、中立タイルの `None` を未知タグに替えた例、`#bigint` の値を `"1e0"` に替えた例も受理された。5例とも現行 `checkTurnWitness("W-01", states)` が成功し、`witnessSetProblems` は TS のパース・射影でそれぞれを拒否した。さらに `decodeAll` は各状態の範囲検査で止まり、先頭状態を F1 の `init` と照合しない。固定 W-01 の初期枠を2→1、最初の移動後を1→0とし、要約の手番前写しも合わせた例を JS は受理し、MBT が状態0の `state.remainingSlots` で拒否した。形式スイートは Witness の生状態をこの JS チェッカーに直接渡すため、これらの不正入力を自力で拒否できない。

最小修正は、部隊キーを文字列、タイルキーを整数として検証し、重複・異型キーを正規化の前に拒否すること。観測値の整数・集合・領有タグも、許可した ITF 表現を検査してからデコードする。完全な Witness の受入時には先頭状態を F1 の初期配置・初期枠・状態と照合する。正規の fixed / alternate / 生成8本と、同一キーの重複2例・異型キー・未知タグ・不正な整数表現・誤った初期枠の否定テストを再実行すれば、受入境界を確認できる。[デコードとキー照合](../../../scripts/f1-turn-witness.mjs#L58)・[TS の重複検査](../../../tests/mbt/itf-parser.ts#L130)・[領有の射影](../../../tests/mbt/state-projection.ts#L159)・[形式スイートの Witness 判定](../../../scripts/run-v3-quint-suite.mjs#L116)

### 改善指摘

- **V3-A01-R1-m01（Minor、Sol Minor 1 の一部残存）**。再訪負例は訪問集合の更新を保ち、実際の再訪で P-06 だけが破れる。決着後の負例も MP だけを変え、タイル・領有・通行は保つ。ただし P-02 自体が `Finished` で `mp == 0` を要求するため、MP を2に戻すと **P-02 と P-11 の両方**が破れる。隔離 Quint コピーで12個を明示的に確認し、残る10個が成立した。TLC 負例の主設定は P-11 を指定するため P-11 の検出能力は実証できる。比較を P-11 単独の状態不変条件の分離として扱うなら、決着後に生存部隊の `stationedAtTurnStart` だけを変える負例を隔離 Quint で実行し、P-11 だけが破れることを確認した。MP の負例を維持するなら、P-02 との重なりをコメント・テスト・完了報告に明記する。[P-02](../../../formal/f1_turn_movement.qnt#L446)・[負例と指向テスト](../../../formal/f1_turn_movement.qnt#L913)・[完了報告](../tasks/V3-T04-fix1-report.md)
- **V3-A01-R1-m02（Minor、Luna Minor 2 の用語の残差）**。草案 §1 の `window` とテスト冒頭の説明に対し、実際のリスナーは `document.addEventListener("keydown", handleKeyDown)`。盤面からフォーカスが外れて `BODY` がアクティブになっても、このリスナーで操作が続く。動作はブラウザーで確認した。登録先を記すなら `document` に揃える。[仕様草案](../../spec/game-design-v0.3-draft.md#L21)・[イベント配線](../../../src/web/main.ts#L104)・[フォーカステスト](../../../tests/unit/web-focus.test.ts#L1)

### 前回7件の確認表

| 前回の指摘 | 判定 | 一次証拠 |
| --- | --- | --- |
| Sol Major 1 状態デコード・遷移 | 一部解消 | 部隊8・タイル3フィールドの単独欠落、未定義キーの増減、既知の偽造8/8を拒否。各遷移で合法な後状態を列挙して一意に完全一致する操作だけを採用する。枠、MP、訪問、交替、ターン、撃破後の盤外化の値を照合。生の重複・異型キーと初期状態の検証には R1-M01 が残る。 |
| Sol Major 2 W-07 凍結 | 解消 | `observable` が部隊8項目を保持し、決着後の `stay` が全観測8変数の一致を要求。前回の5項目を修正前後で比較し、さらに現行固定 W-07 の部隊8項目を個別に改変して JS・分類器・MBT の拒否を確認した。 |
| Sol Major 3 生成反例のバイト一致 | 解消 | W-01〜W-08 の集合・JS の事象・初期状態を含む全ステップの TS 再生に移行。固定8本、別経路 W-01 と W-07、再生成8本を受理。欠損・余剰・同名・誤った事象・凍結破壊・偽の `lastAction.preUnits` は拒否。 |
| Sol Minor 1 負例の分離 | 一部解消 | 再訪の最初の合法な一歩は全不変条件を満たし、再訪時に P-06 だけが破れる。MP 解凍は他の観測値を保つが、P-02 との重なりが残る。 |
| Sol Minor 2 W-02 の新規領有 | 解消 | Quint の手番末の写しと JS の2歩目直前の所有者を照合。手番中の領有不変なので両時点の所有者は等しい。固定版では B1 が 5→6→2 と進み、6は中立で通行+1、2は B 手番終了時に A→B。旧 W-02 は合法な TS 再生のまま、到着地が既に自領のため現行の W-02 から除外された。 |
| Luna Minor 1 用語分離 | 解消 | 用語集の `stationedAtTurnStart` は V3-08 / D-07 の地形バフ用。V3-Q3 / #6 の再訪拒否は `visitedThisTurn` を参照し、手番開始で現在地に初期化して進入ごとに追加する。 |
| Luna Minor 2 Esc のフォーカス | 動作は解消 | 盤面フォーカスへ `blur()`、再描画時の復元なし、カーソル保持。盤面外の通常ボタンのフォーカスを維持し、入力要素へキーを譲る。Chrome で解放後の方向キー、Enter、Space を確認。登録先の文言は R1-m02。 |

参照 [Witness 述語・否定テスト](../../../formal/witnesses/f1_turn_witnesses.qnt)・[JS 偽造テスト](../../../tests/unit/f1-turn-witness.test.ts)・[MBT 適合性](../../../tests/mbt/f1-conformance.test.ts#L147)・[用語集](../../glossary.md)・[DOM フォーカス](../../../src/web/focus.ts)

## 質問/ADR候補

**新規 0件。** V3-Q1〜Q4 の実装解釈は決定記録と草案の v0.3 節を採用した。Q1 の行動枠は初回のコマンドで消費し、部隊切替後にも残り1MPを使える。着手時の検証計画 §0 にある切替時点は初期案。ADR-V3-M1-01 の写し省略と交通量上限は10ターン縮約に限定され、正規の2ターン主設定と Witness では4部隊を操作でき、写しを保持し通行回数を頭打ちにしない。D-07 のクリティカル・長距離攻撃と D-12 の正式 VP 裁定は既存の M3 未決事項。[決定ログ §6](../../decisions/decision-log.md#L79)・[未決事項 §5](../../decisions/open-questions.md#L64)・[M2 検証計画](../../v0.3-rule-check-plan.md)

## 検証ログサマリー

### 実行と SHA-256

クリーンな対象コミットを隔離コピーに展開し、ローカルの固定依存・Java・Quint ツールを複製して使用した。指定の5コマンドを `&&` で連結し、その後に形式スイート、再生成後のテストを実行。形式スイートは各子プロセスを `spawnSync` で待つ。Apalache と TLC は検査を1本ずつ直列に実行し、ブロッキング実行の終了を待った。

```sh
npm run typecheck && npm run quint:check && npm test && npm run mbt:fresh && npm run build
node scripts/run-v3-quint-suite.mjs
npm test && npm run mbt:fresh
```

| コマンド | 終了コード | 実測 |
| --- | ---: | --- |
| `npm run typecheck` | 0 | TypeScript 型検査が成功。 |
| `npm run quint:check` | 0 | Quint の型検査・シミュレーション成功。run テストは smoke 1、PoC 8、型15、主32、縮約9、Witness 23 の計88件。 |
| `npm test` | 0 | 生成 Witness を置く前は24ファイル・550/550件。 |
| `npm run mbt:fresh` | 0 | 生成前は1ファイル・134/134件。 |
| `npm run build` | 0 | Vite 8.3.8 の production build が成功。 |
| `node scripts/run-v3-quint-suite.mjs` | 0 | 35/35項目。子検査の実時間合計は26分31秒。 |
| Witness 再生成後の `npm test && npm run mbt:fresh` | 0 | 24ファイル・558/558件、続いて1ファイル・142/142件。生成8本の全状態照合を含む。 |

生成前後の8件差は生成 Witness ごとの適合性検査。再生成後の固定シード20261127と新規シード1959729075は、各50本×25状態、相異なる状態列は各49本。固定と新規の計2,500状態が TS コアと一致した。生成前の新規シード794587318では50本すべてが相異なった。[トレース生成](../../../scripts/generate-f1-traces.mjs)・[適合性テスト](../../../tests/mbt/f1-conformance.test.ts)

実測バージョンは Node.js v24.19.0、npm 12.0.2、Quint 0.34.0、Java 21.0.13.1、Apalache 0.62.4（build `7954daf`）。TLC は Apalache 同梱版。ログに出る時刻形式の表示値はビルド識別に使っていない。

実測 SHA-256 はコミット済みの 35/35 検証レポートと **6/6 一致**。Part A から監査 HEAD まで形式ファイルと集計に差分はない。[コミット済み形式検証レポート](../reports/v3-verification.md)

| 対象 | SHA-256 |
| --- | --- |
| `formal/toolchain-smoke.qnt` | `6fd611d340ec4a382fe92cc61111a380765f24fd42513afc3e36b36c28d74c7b` |
| `formal/poc_minimal.qnt` | `10e027e01cf6eb43cc78b68b5387d355af7dee126cfaf6521e2db2b0f06a6f49` |
| `formal/f1_turn_types.qnt` | `2cd0167ff924354cebe52a555df65d3b94ac23976fe0e06e50949b00c4fca14c` |
| `formal/f1_turn_types_tests.qnt` | `cdd3c51b77de52a2bd6f6af501f0c1da2e6b6e2056fd3c5b75d73e585975277c` |
| `formal/f1_turn_movement.qnt` | `8c4ce34d211df36ffadec20a08901009d417fb771020338a33b3582b4be07ebe` |
| `formal/witnesses/f1_turn_witnesses.qnt` | `ebff27e665979623c380b3229c5bf688a841804b4f59c8750edd824e17a5264c` |

### 形式モデル・Witness・MBT

odd-r の `BOARD_2X4_HEX` の辺・地形・初期配置を形式型テストと TS の盤面定義で照合した。正規遷移では、初回だけの枠消費、1歩ごとの MP 消費と履歴更新、通常移動・不発攻撃の領有不変、撃破時のみ攻撃先進入、手番末の陸マス領有を確認した。W-06 の空首都通過、両首都陥落の合成状態での Draw、10T/B 終了の TimeUp と P-11 を、対応するモデル・TS の指向テストで確認。時相 `propTurnTransitions` は前後状態の所有・通行・訪問・決着後の全観測値を比較し、正規動作と6つの負例の両方で検証した。[形式型](../../../formal/f1_turn_types.qnt)・[形式状態機械](../../../formal/f1_turn_movement.qnt#L271)・[TS 検証](../../../src/core/validation.ts)・[解決器](../../../src/core/resolver.ts)・[勝敗](../../../src/core/victory.ts)

| 検査 | 実測結果 | generated / distinct / 深さ / キュー残り | 秒 |
| --- | --- | --- | ---: |
| Apalache 主設定 | 最大5ステップまで12不変条件に違反なし | — | 731.455 |
| TLC 主設定 | 12不変条件と `propTurnTransitions` に違反なし | 2,378,185 / 1,492,893 / 22 / 0 | 71.674 |
| TLC 10ターン縮約 | 12不変条件と `propTurnTransitions` に違反なし | 3,741,345 / 1,571,209 / 44 / 0 | 101.796 |

TLC 負例は期待した違反 **6/6**、各終了コード1。生ログの違反行と最終操作を照合した。移動即時領有・再訪・解凍の反例は、初期状態込みで主設定が順に2・3・8状態（P-03・P-06・P-11）、縮約が2・3・12状態（時相 `propTurnTransitions`）。両設定の再訪反例は A0 3→6→3、解凍反例は手番終了後の生存 A0 の MP 変更。隔離 Quint の追加指向テスト3件で、再訪は P-06 のみ、MP 解凍は P-02 と P-11、開始位置だけを変える対案は P-11 のみが破れることを確認した。

Apalache は否定不変条件の違反として Witness **8/8** を生成した。W-01〜W-08 の実深さは順に2・5・2・2・4・9・7・4で、生成版は計43状態・35遷移。固定版とはバイト列が8本、実際の操作列が6本異なった。例えば W-02 は固定の B1 5→6→2 に対して生成は B1 5→1→2、W-04 は固定の A1 2→6 に対して生成は A1 2→1 から不発攻撃。生成8本とも JS と TS の照合に通過した。別経路の W-01（A1 2→1）、W-07（T2/A の撃破進入で `WinnerA`）も受理された。固定 W-07 は T1/B の `WinnerB`。[形式スイートの検査定義](../../../scripts/run-v3-quint-suite.mjs)・[Witness の受入条件](../../../tests/mbt/witness-set.ts)

固定 Witness は **43状態・35遷移**。生 ITF の `lastAction`・`frozen`・`postFinishSteps` を取り除いても JS は8本を認識した。JS は補助値を使わず、MBT は `lastAction.pre*` 5項目の写しと操作要約を別に検査する。射影の観測8変数には部隊8項目・タイル3項目を含む。決着後の再生では盤面内の全移動・全攻撃と手番終了を試し、`GameFinished`・イベント0件・状態の参照同一性を確認する。初期状態の B0 の HP を全状態と要約で4→2に書き換えた入力は JS 単体を通過し、MBT の状態0 `state.units.B0.hp` で拒否された。開始局面との一致は MBT の追加検査に依存する。[状態射影](../../../tests/mbt/state-projection.ts)・[MBT 再生](../../../tests/mbt/replay-runner.ts#L301)・[固定 Witness](../../../tests/mbt/fixtures/witnesses/)・[別経路](../../../tests/mbt/fixtures/witness-alternates/)

### 生 ITF と TS コアの破壊検証

修正前の固定 ITF とチェッカーを同じ入力で現行版と対照した。枠0で未行動部隊が操作、2部隊目の枠不消費、MP0で攻撃、同一手番の再訪、未訪問地への3歩目、ターン飛び、撃破部隊の盤上残留、タイル欠損は **修正前8/8受理 → 修正後8/8拒否**。W-07 の MP・行動済み・移動済み・訪問集合・手番開始位置も **修正前5/5受理 → 修正後5/5拒否**。現行固定 W-07 では owner・位置・HPを含む全8項目の個別改変を JS と TS の両方が拒否した。正規トレースを対照に、枠とターンを有効範囲内の誤った値へ置換したケースも拒否された。各状態を単独検査に通る形に整えてから枠0・MP0の攻撃・再訪・3歩目を与えても、合法な後状態との比較で4/4を拒否した。

TS は隔離コピーの実ソースを1種ずつ変え、固定50本と固定 Witness を使って `vitest run tests/unit/core-t02 tests/mbt` を実行した。無改変は **317/317**。表中はそれぞれの破壊で失敗したテスト数で、母数はユニット109、propertyテスト14、MBT側194。既存の別方式の MBT ミュータント13種も無改変の対照で検出・回帰保存のテストに合格した。[ルールのユニットテスト](../../../tests/unit/core-t02c-rules.test.ts)・[設定伝播](../../../tests/unit/core-t02c-ruleset-propagation.test.ts)・[Property](../../../tests/unit/core-t02c-property.test.ts)・[MBT アダプター](../../../tests/mbt/helpers/engine-mutations.ts)

| 実ソースの破壊 | ユニット | Property | MBT |
| --- | ---: | ---: | ---: |
| 移動直後に領有 | 10 | 3 | 88 |
| 訪問履歴を保ったまま再訪拒否を削除 | 5 | 2 | 0 |
| 残り1枠で未行動部隊の枠を消費しない | 6 | 3 | 60 |
| 同部隊の2歩目も枠を消費 | 3 | 3 | 61 |
| 不発攻撃のあと手番開始位置へ戻す | 2 | 3 | 16 |
| 不発攻撃でも通行加算 | 6 | 2 | 59 |
| 撃破しても進入しない | 6 | 1 | 47 |
| 空の敵首都に入った時点で手番終了・勝利 | 7 | 2 | 13 |
| 海を通行可能にすると海も領有 | 1 | 2 | 0 |
| 決着後の手番終了を許可 | 4 | 1 | 57 |
| 時間切れを1ターン早める | 4 | 1 | 62 |
| 進入で手番開始位置を上書き | 4 | 1 | 90 |
| 道路化を閾値の次の進入へ遅らせる | 4 | 1 | 37 |

ユニットと property は各 **13/13種**、MBT は **11/13種**を検出。F1 の正規トレースには禁止された再訪コマンドがなく、海進入解禁も含まれない。両ケースの検出は専用ユニットと property テストで確認した。

### TS の設定境界と Web 操作

`RuleConfig` の既定値は一箇所にあり、初期 HP・攻撃力・枠・MP・終了ターン・道路閾値・海の通行可否を各解決箇所に伝播する。海解禁時も海への進入・通行加算と非領有を両立する。公開 API で A0 を海マス7へ進めて手番を終了し、位置7・通行1・領有なしを確認した。コアルールは隣接グラフを参照し、`layoutMeta` は盤面生成時に保持して表示とカーソル移動に使用する。対称盤面2種の勢力交換と座標を変えても遷移結果が一致する property、コアの DOM・IO・時刻・乱数境界のテストが通過した。M3 の経済、施設、徴兵、VP、補給効果、地形バフ、霧、AI、長距離攻撃、音響は現行実装の範囲外。[設定](../../../src/core/ruleset.ts)・[グラフ](../../../src/core/map-graph.ts)・[コア境界](../../../tests/unit/core-purity.test.ts)

Web は3つのヘクス盤面に限定。SVG の各マスに `role="button"`・`tabindex`・`aria-label` があり、領有の文字・線種、部隊の形・ID、海・山・首都・道路・領有予定・移動・攻撃・カーソルの文字と記号を照合した。イベント8種、拒否理由14種、勝者・引き分け・時間切れの文言は用語集とテストを確認した。公開 API でも3盤面の各19回目の手番終了は進行中、20回目は TimeUp となり、以後の盤面内の移動・攻撃と手番終了の計299件はすべて `GameFinished` で拒否された。[盤面](../../../src/web/board.ts)・[文言](../../../src/web/messages.ts)・[境界テスト](../../../tests/unit/web-boundary.test.ts)

ビルドを隔離した headless Chrome 158.0.8127.89 で開き、CDP のキー入力で実測。盤面の選択解除と `blur()` 呼び出し、再描画後の `BODY` フォーカスとカーソル保持、3盤面で矢印・WASD・QEZC の計36ケース、Enter / Space での再選択を確認。盤面外のリスタートボタンと `textarea` / `input` / `select` のフォーカスは維持された。2×4で1歩移動して停止し、再選択後の不発攻撃で中間マスに残ることを DOM で確認。空手番20回で TimeUp、手番終了ボタンの無効化、決着後 Enter で操作が成立しないことも確認した。[キー解釈](../../../src/web/keyboard.ts)・[配線](../../../src/web/main.ts)・[フォーカスの単体テスト](../../../tests/unit/web-focus.test.ts)

監査実行による生成物は隔離コピー内で管理した。TLC の生ログに出た各一時ディレクトリは終了後に消えており、リポジトリの `tests/regressions/itf/` は既定の `.gitkeep` のみだった。終了時の作業ツリー差分は本レポート1件。

## 未検証範囲とM3へのリスク

- 形式探索は2×4固定・既定規則。Apalache 主設定の5ステップは最大5操作の A 手番に相当する。TLC 主設定は2ゲームターンの到達状態を探索し、10ターン側は `A0/B0` のみ操作可能、写し省略、通行回数上限2。全操作部隊の3ターン目以降、別盤面、海解禁、通行3以上の10ターン網羅、デッドロック検査は対象外。MBT は有限シード、設定の差は TS のユニット・property で確認した。[ADR](../../decisions/decision-log.md#L104)・[形式検証の制約](../reports/v3-verification.md)
- ブラウザー確認は単一の Chrome 自動実行。実プレイによる「1歩で止める」操作負荷の判定、タッチ実機、他ブラウザー、スクリーンリーダーは未検証。先後のバランスもプレイ確認の領域に残る。
- M3 の地形バフ解禁時には手番開始位置の意味、施設建設では未移動と残り MP の条件、補給・道路効果の追加では通行の頭打ちが振る舞いを保つかを再確認する必要がある。徴兵で部隊数と行動枠が増えると、固定IDの形式モデル・Witness チェッカー・MBT 射影の前提が変わる。D-12 の正式 VP 裁定と勝利条件の優先順も現行の TimeUp の検証範囲外。[仕様草案 §2–3](../../spec/game-design-v0.3-draft.md#L25)・[M3 の既存論点](../../decisions/open-questions.md)
