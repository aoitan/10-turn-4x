# M4b-A01 独立監査 Pass 1（GPT-6.2 Sol）

**Pass 1 の判定は `REQUEST_CHANGES`。** Blocker 0、Major 0、Minor 2。実 Chrome の初回ロードで、3ビューポートすべてに `favicon.ico` の404が1件ずつあり、コンソールエラー0件の条件を満たさなかった。F5 の時相性質単独では未航海の海進入を検出しなかった（標準の P5-10 は検出）。SVG の重なり・六角形外へのはみ出しは各0件。追加研究・戦闘技術の操作後にフォーカスを保持した。統合判定は Pass 2 との統合時に行う。

## 対象と実行条件

- 監査日 2026-11-30（JST）。
- 監査対象は `git archive HEAD` の `3b4fa394b081d80dd0fa491a2132ae80272e8f1c`。ブリーフ記載の対象 `f75299e` との差は監査ブリーフ1ファイル。形式検証・MBT 用と TS 破壊テスト用に、同じ HEAD からリポジトリ外の独立した2コピーを作った。
- `node_modules` と検証用 `.tools` は `ditto` で複製した。ディレクトリと Vite・Java のサンプルファイルの inode は元リポジトリと異なる。コピー内の `node_modules` には npm の内部リンクが10本あり、解決先は全て各コピー内。 `.tools` のリンクは0本。
- 実行環境は Node.js 24.19.0、Quint 0.34.0、Temurin Java 21.0.13.1、Apalache 0.62.4、Vitest 5.1.1。
- 判断基準は [M4b 計画](../../m4b-tech-ranged-plan.md)、[M4b-01〜07・ADR-M4b-01](../../decisions/decision-log.md#L157)、[監査ブリーフ](M4b-A01-audit-brief.md)。既存検証レポートはハッシュと報告数の照合に使用した。以下の合否はモデル原本、再実行の生ログ・ITF、TS テスト、Chrome の DOM/CDP 記録から判定した。

## 指摘

### Minor S01 — 初回ロードで favicon が404

- 隔離コピーで `npm run build` と `vite preview --host 127.0.0.1` を実行し、新規プロファイルの Chrome 158.0.8127.89 を headless で起動してトップページを開く。1440×1000、1280×720、390×844 の各初回ロードで、CDP `Log.entryAdded` に `/favicon.ico` の HTTP 404 が1件ずつ記録された。直接の GET も404。ページの実行時例外と `console.error` は全サイズ0件。
- 操作・描画は継続するが、ブリーフ B-1 のコンソールエラー0件を満たさない。配信される favicon を用意して HTML の head から参照し、新規プロファイルで再測定する。 [HTML の head](../../../index.html#L3)

### Minor S02 — F5 の時相性質単独では未航海の海進入を検出しない

- TLC 入力を `formal/f5_tech_ranged.qnt`、main を `f5_navigation`、step を `stepSeaNoNavigation` とし、`propF5Transitions` のみを指定する。TLC は生成82,115、distinct 42,849、残キュー0、深さ15、終了0。同じ main・step を標準チェックの `invF5_P10_TerrainAndNavigation` で検査すると2状態目で不変条件違反となり、終了12。
- `inTurnOk` の非戦闘分岐は、既存部隊の移動先が進入可能かを検査していない。標準の全探索は P5-10 も実行するため、この違反は標準構成と TS コアのテストでは検出できる。時相性質単独にはこの移動境界の検出漏れがある。
- 修正候補は、`inTurnOk` で盤上にいた生存部隊が移動して生存している場合に移動先の `canEnter` を要求し、海進入負例を `propF5Transitions` の回帰検査にも加えること。 [負例遷移](../../../formal/f5_tech_ranged.qnt#L1383) · [P5-10](../../../formal/f5_tech_ranged.qnt#L1649) · [手番内の時相検査](../../../formal/f5_tech_ranged.qnt#L1791)

## A. 形式モデルと TS コア

### SHA-256

`formal/` 以下の .qnt を再帰列挙し、Python `hashlib.sha256` で実ファイル全16本のバイト列を計算した。M1〜M4a の14本は M4a・M4b 両レポート、F5 の2本は M4b レポートと一致した。検証前後のハッシュも一致した。補完モデルは `tests/mbt/models/f5_ranged_mbt.qnt`（`1967944c9c0cc51778a9535cffe6a6f8da4b36e1175a4d4f0ac24d356465ede5`）。 [M4a 照合元](../reports/m4a-verification.md) · [M4b 照合元](../reports/m4b-verification.md)

| ファイル | 実測 SHA-256 |
| --- | --- |
| `formal/f0_mvp_integrated.qnt` | `e5fea21894d009c6bc4eb270d18798346fd265033d49e3ae592770089ae54ef1` |
| `formal/f1_turn_movement.qnt` | `3a99a517aa86bc6cda7dfe5e0aa526d8432212b64156976658710b7f4804d132` |
| `formal/f1_turn_types.qnt` | `2cd0167ff924354cebe52a555df65d3b94ac23976fe0e06e50949b00c4fca14c` |
| `formal/f1_turn_types_tests.qnt` | `cdd3c51b77de52a2bd6f6af501f0c1da2e6b6e2056fd3c5b75d73e585975277c` |
| `formal/f2_road_supply.qnt` | `8eb25f2d0f5df53bf65c1c75caceef62d5925d362371fa458b605f904a4cd9db` |
| `formal/f3_economy_turn.qnt` | `eebccb550846f54b2d41d60d4daf36a0fbce215dba7d694484457e27bf015c6e` |
| `formal/f4_domestic_combat.qnt` | `cd5d43dcb1fed61fbdc0d6ab7404ca2f537791b2b3159b17483f7af748cea836` |
| `formal/f5_tech_ranged.qnt` | `05af944e69a24106fa0ae646c3b88f1917e3d57442adb5842ba1204adfae3728` |
| `formal/poc_minimal.qnt` | `10e027e01cf6eb43cc78b68b5387d355af7dee126cfaf6521e2db2b0f06a6f49` |
| `formal/toolchain-smoke.qnt` | `6fd611d340ec4a382fe92cc61111a380765f24fd42513afc3e36b36c28d74c7b` |
| `formal/witnesses/f0_witnesses.qnt` | `9157bca3184bef5efbec3c3df1bdc2fad63ed17cb22a4865456be8a0d7c8c008` |
| `formal/witnesses/f1_turn_witnesses.qnt` | `ebff27e665979623c380b3229c5bf688a841804b4f59c8750edd824e17a5264c` |
| `formal/witnesses/f2_witnesses.qnt` | `484d85100946849baa75daf85f777603ea0be48e26605e7ddcee01e39d97de6a` |
| `formal/witnesses/f3_witnesses.qnt` | `cbe259c758e13d034652559be49299c8ac101cf58013bfbabc5111ea781677fb` |
| `formal/witnesses/f4_witnesses.qnt` | `0270fb760e0307590921872db11c8b8f74d3e808046004b184da502f7eccd5ff` |
| `formal/witnesses/f5_witnesses.qnt` | `dd966f50c0f2a1ce355dbaf61fd1fc679f9bc78d2cb57b1adf092b4be212df95` |

### F5 TLC

`npm run quint:verify:m4b` の標準スイート34/34件（TLC 正例6、負例20、Witness 8）が期待どおり。初回は MBT の Quint トレース生成と TLC の先頭8件が時間的に重なったため、先頭8件を単独で再実行し、以下の値にはその生ログを採用した。追加負例と MBT 再実行もその後に直列で行った。TLC は Apalache JVM 終了を確認してから起動し、各ログの終了コード・状態数・キューを確認した。

| 構成 | 生成状態 | distinct | 深さ | 残キュー | 終了 | 変換込み秒 |
| --- | --- | --- | --- | --- | --- | --- |
| `f5_ranged_combat` | 40,611 | 24,971 | 16 | 0 | 0 | 15.9 |
| `f5_tech_spread` | 241,042 | 96,786 | 18 | 0 | 0 | 30.3 |
| `f5_domestic` | 7,546 | 4,403 | 15 | 0 | 0 | 14.8 |
| `f5_navigation` | 32,614 | 18,702 | 15 | 0 | 0 | 16.8 |
| `f5_medieval_victory` | 183,086 | 71,551 | 16 | 0 | 0 | 25.2 |
| `f5_ten_turns` | 459 | 410 | 24 | 0 | 0 | 12.9 |

6構成は `allInvariants`（P5-01〜11）と `propF5Transitions` を検査する。10T 構成はさらに弱公平性付き P5-12 を検査する。10T 構成は部隊操作なし・戦闘技術に限定し、`TRACK_SNAPSHOT = false` のため要約に依存する不変条件の部分は実質的に発火しない。時相性質は観測状態の前後を使う。ADR の分割は実行結果と一致した。全部隊・全操作を含む10Tの全探索、TLC と TS の全到達状態の等価性は検証範囲外。 [チェック定義](../../../scripts/m4b-checks.mjs#L40) · [F5 遷移性質](../../../formal/f5_tech_ranged.qnt#L1984)

ブリーフは負例22本、コミット内ランナーは20本を定義している。標準20本に加え、既存の負例遷移 `stepRangedAnyRange`・`stepSeaNoNavigation`・`stepThawFinished` の3本を `propF5Transitions` 単独で検査した。モデル原本の編集は0本。23件を実行して22件で反例を検出した（終了12が11件、終了13が11件）。海進入の1件は S02 のとおり終了0だった。

| 負例 ID の末尾（`audit-` は監査追加） | 終了 |
| --- | --- |
| `medieval-prereq-p06` | 12 |
| `medieval-no-victory-p06` | 12 |
| `medieval-no-victory-temporal` | 13 |
| `spread-early-temporal` | 13 |
| `ranged-no-tech-p07` | 12 |
| `ranged-no-tech-temporal` | 13 |
| `defense-no-tech-p07` | 12 |
| `defense-no-tech-temporal` | 13 |
| `ranged-after-move-p07` | 12 |
| `ranged-after-move-temporal` | 13 |
| `ranged-range-p07` | 12 |
| `sea-no-navigation-p10` | 12 |
| `counter-no-defense-p08` | 12 |
| `counter-no-defense-temporal` | 13 |
| `survive-ranged-counter-p08` | 12 |
| `survive-ranged-counter-temporal` | 13 |
| `survive-melee-counter-p08` | 12 |
| `survive-melee-counter-temporal` | 13 |
| `thaw-p11` | 12 |
| `stall-p12` | 13 |
| `audit-range-temporal` | 13 |
| `audit-thaw-temporal` | 13 |
| `audit-sea-temporal` | 0 |

### Witness 8本

TLC で否定した到達条件は8本とも反例を生成した（終了12）。生成 ITF を厳格パースし、状態の前後から遷移と事象を同定する独立 JS チェッカーと TS エンジンのリプレイを適用した。8/8本で事象が成立し、55状態（47遷移）が全て一致。HEAD の固定 ITF とバイト単位で一致したものは 8/8本。

| ID | 状態 | 遷移 | 反例で確認した事象 | 生成 ITF SHA-256 |
| --- | --- | --- | --- | --- |
| W5-01 | 6 | 5 | B が戦闘解禁・首都防衛、B1 が 10→8 を山越し射撃し先制3。 | `77327f72ce07b3ac6f5b172f7778f8a449041777256419f49b31f472f225b70b` |
| W5-02 | 9 | 8 | A1 が 8→10 を山越し射撃、防衛施設付き B1 に先制1、A1 は反撃2。 | `312022bca8f27999d66423969d46e30f99baf00fcfcea0462ac702d3e4281d6f` |
| W5-03 | 5 | 4 | A が航海解禁、0→6→7 と 1→6 で海6を航路化。 | `8e0dafac510a101ab3fb032b09194b7cfce501fb0d11df96f5a8d1eb34399c03` |
| W5-04 | 7 | 6 | A0 が科学施設、A1 が経済施設を建て、内政 +1 を手番終了の生産で確認。 | `8d4ff10085360bf42d75c001e1225b926042ee39dacb87885048aa0bc8f56353` |
| W5-05 | 7 | 6 | T1 の A の戦闘解禁から T3 B へ伝播、B 首都に防衛付与。 | `bcd9b072fa5cbc3a8f0a65631bd91200a97282dfaea17fa53ea67276a61fd3e1` |
| W5-06 | 4 | 3 | A の通常研究 +4、B のファンブル +2。 | `18ed9ad0993ca37d7f9aa86550c86501f991e552fc18835a9d3622e819f43fc7` |
| W5-07 | 8 | 7 | A が戦闘・航海に続いて中世を解禁。T2 に WinnerA・ScienceVictory。 | `ba17276fa7de310432b2afb50e556836570ac91c341f72bf247a6637a5e5eeae` |
| W5-08 | 9 | 8 | B が戦闘未取得の拒否境界を経て解禁し、山越し射撃と非首都の防衛建設。 | `8b48ddf65046426d33c298d5bce9fc71833c5270615e906c0fb678092e9df6e0` |

W5-08 の拒否は、反例中の到達状態で戦闘技術の条件を欠くことをチェッカーが検証したもの。拒否操作は ITF の成功遷移数に含めない。W5-03〜07 のガイドは許可する操作や引数を狭め、同じ機械の操作を呼ぶ。 [Witness 原本](../../../formal/witnesses/f5_witnesses.qnt) · [事象と遷移の検証](../../../scripts/f5-tech-ranged-witness.mjs#L994)

### F5 MBT

`F5_SEED=645736229 npm run mbt:f5:fresh` は終了0（199/199テスト）。ITF を直接集計した。固定50本（seed 20261201）が2,550状態、補完37本（台本7・探索30、seed 20261202）が1,887状態、固定 Witness 8本が55状態で、ブリーフの4,492は初期状態込みの比較件数。実遷移は4,397。生成 Witness 55状態と新規シード50本の2,550状態も別途比較した。照合は観測18項目・イベント要約・許可操作集合を用い、必須38事象を固定＋補完集合で確認した。既存の33ミュータント全件が想定差分で検出され、回帰 ITF・差分 JSON の一時保存までテストが成功した。 [照合テスト](../../../tests/mbt/f5-conformance.test.ts) · [変異定義](../../../tests/mbt/helpers/f5-engine-mutations.ts)

補完モデルは `f5_mbt` と同一の定数で `f5_machine` を import する。台本7系統と探索は `stepMoveWith`・`meleeAttackWith`・`rangedAttackWith`・`buildWith`・`unlockWith`・`researchWith`・`Recruit`・`EndPlayerTurn`・`stayFinished` に委譲する。部隊・対象・技術・ファンブルの値域は元の各操作の値域に含まれ、終手番への追加条件は遷移を減らす。新たな状態代入はなく、元の `step` の部分関係と判断した。 [補完モデル](../../../tests/mbt/models/f5_ranged_mbt.qnt) · [元の step](../../../formal/f5_tech_ranged.qnt#L1304)

### TS コア境界と独自破壊テスト

無変更の別コピーで `npm run typecheck` は終了0。`vitest run` の対象は `tests/unit/core-m4b-{rules,resolver,property,ruleset-propagation}.test.ts` の4ファイルで、111/111件成功した。公開エンジン操作の結果、状態とイベントのアサーションを確認した。

| 規則 | テストとソースで確認した境界 |
| --- | --- |
| M4b-01・02・06・07② | 行動枠0で解禁でき、先行は科学6、中世は10と先行2系統が必要。中世の解禁は即時 `ScienceVictory`、中世を含む技術 VP を確定し、以降の操作を `GameFinished` で拒否。 |
| M4b-02・03 | 世界初解禁 T+1 で伝播せず、T+2 の対象勢力の手番開始で伝播。中世は対象外。戦闘解禁・伝播の首都防衛は自領・未設置の条件つき。中立・敵領は除外。 `TechSpread` の `turn` は終了した手番の値で、次のターンは `TurnAdvanced.nextTurn`。 `seq` は `TurnAdvanced` の後に連番で加算。 |
| M4b-02・07③ | 未解禁の海移動と海上の敵への近接は `ImpassableTerrain`。空の海・山への近接は `NoEnemyAtTarget` が先。 `seaPassable` は進入可否にだけ作用し、取得技術・前提・VPに航海を加えない。 |
| M4b-02・C-03 | 内政の +1 は接続・飛地双方の経済・科学施設の手番末生産に適用。先着は地形基礎分。 |
| M4b-05・07① | 戦闘解禁・歩行前・距離ちょうど2。山越し・未航海での海上敵への射撃を許可。会心なしで PRNG は進まない。撃破後の進入・通行増加なし、補給は再計算。標的の生存と防衛施設の両方が反撃条件。攻撃側の森・防衛で軽減し最低1、致死反撃で攻撃側消滅。 |
| M4b-04・D-05 | 追加研究は枠1・資金4、決定論 PRNG 1回、通常 +4 とファンブル +2。手番中の `maxSlotsThisTurn` を固定。 |

中立/敵領の除外は [首都防衛の共通関数](../../../src/core/resolver.ts#L180)、イベントは [手番交代](../../../src/core/resolver.ts#L731)、射撃・研究は [検証](../../../src/core/validation.ts#L201) と [解決](../../../src/core/resolver.ts#L294) を確認した。独自の公開 API プローブも9/9件成功した。残り枠0の解禁、首都3の自領・中立・敵領、2技術同時伝播の連番、追加研究の PRNG 1回、中世込み15 VP と決着後の拒否を検査した。敵領首都を持つ状態の手番終了では、`CapitalFall` が先に確定し伝播イベントは発生しなかった。既存の「首都が敵領なら戦闘技術の伝播で防衛施設を付与しない」テストの設定値は `null`（中立）。この監査ではそのテストを中立の証拠として扱った。具体例は [M4b コアテスト](../../../tests/unit/core-m4b-rules.test.ts)・[境界テスト](../../../tests/unit/core-m4b-resolver.test.ts) にある。

既存の33件と別に、実装ソースを1箇所ずつ一時変更し、上記111テストを毎回実行した。全20変異で意味のあるアサーションが失敗した（各終了1）。各実行後にソースを元に戻した。

| 変更した規則 | 失敗テスト数 |
| --- | --- |
| 解禁で枠を消費 | 2 |
| 解禁コストを1減額 | 8 |
| 中世の前提を1系統に緩和 | 3 |
| 中世を技術 VP から除外 | 2 |
| 伝播を1ターン前倒し | 4 |
| 世界初解禁ターンを伝播ターンに上書き | 2 |
| 中立首都にも防衛付与 | 3 |
| 海進入を常時許可 | 1 |
| 海の敵への射撃を拒否 | 2 |
| 内政施設ボーナスを0に変更 | 5 |
| 致死反撃でも HP1 で生存 | 2 |
| 射撃後の補給再計算を省略 | 2 |
| 追加研究で PRNG を2回進める | 4 |
| 追加研究で手番枠上限も減らす | 4 |
| TechSpread.seq を0に固定 | 2 |
| 標的撃破時も反撃 | 1 |
| 射撃後に PRNG を進める | 2 |
| 距離1の射撃を許可 | 1 |
| 戦闘技術なしで射撃を許可 | 4 |
| ファンブル時も通常の科学量を付与 | 4 |

## B. 実 Headless Chrome

Chrome `158.0.8127.89`、DSF 1、表示倍率100%。新規プロファイルを各サイズ1つ用意した。`npm run build` は終了0。本番ビルドを Vite preview で配信し、CDP の実マウス・キーボード入力で操作した。ライブ画面のゲーム状態は注入せず、盤面選択だけ `select` の値と DOM `change` イベントを使った。

### SVG とページ幅

3ライブ場面（4×5 初期、2×4 戦闘技術解禁後の射撃・近接候補、7×7 初期）と、別ページの8描画場面（7×7 初期、丘から山越し、標的防衛、海上の標的、航路＋海上部隊、施設3種、近接、徴兵候補）。別ページは本番と同じ `renderBoardSvg`・CSS を使い、場面を組み立てた。全 `text` と部隊の描画図形の実 `getBBox()` を SVG 座標で取得し、同一場面の全矩形ペアの交差（幅・高さがともに0.01 SVG単位超）と、各矩形の四隅が所属する六角形内に収まること（許容0.01 SVG単位）を判定した。縁取りは装飾として比較から外した。

| CSS ビューポート | 場面 / タイル / 文字 / 部隊図形 | 交差 | 六角形外 | ページ横幅 | JS 例外 / console.error / HTTP エラー |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1440×1000 | 11 / 469 / 1377 / 44 | 0 | 0 | 1440 | 0 / 0 / 1 |
| 1280×720 | 11 / 469 / 1377 / 44 | 0 | 0 | 1280 | 0 / 0 / 1 |
| 390×844 | 11 / 469 / 1377 / 44 | 0 | 0 | 390 | 0 / 0 / 1 |

各ビューポートで「射(n)」6、「歩」17、「攻(n)」2、施設バッジ3、航路1を実測した。海上部隊と「射(n)」・航路の同居を含む。横方向のスクロールは盤面コンテナ内で動作した。スマホ実機、タッチ挙動、他ブラウザーはこの測定の範囲外。モバイルの操作メニュー距離・タップ時の左上戻り・徴兵不発表記は合意済みの P2 項目。 [描画](../../../src/web/board.ts#L193) · [P2-UI-LAYOUT](../../decisions/open-questions.md#L48)

### DOM 操作とフォーカス

- 4技術ボタン（6・6・6・10）と追加研究（4）、技術の取得状態・前提・世界初解禁・伝播予定、HUD の解禁技術と VP 8項目（接続・飛地・資金・撃破・施設・科学・遺跡・技術）を確認した。2×4 で T3 に A が戦闘技術を取得すると B の表示は「ターン5に伝播（あと2）」。T5 の B 手番開始に技術伝播イベント・取得表示・首都防衛が揃った。A の解禁後と B の伝播後の HUD には「戦闘 (1)」と技術 VP 5 が表示された。
- 2×4 の T2 A で追加研究を Space で実行し、資金4→0・科学+4、ボタン無効化後は `#end-turn` にフォーカス。T3 A の戦闘解禁をマウスで実行すると、科学6→0・首都防衛付与、ボタン無効化後は `#additional-research` にフォーカス。両操作とも全サイズで `BODY` に落ちなかった。
- Enter で A1 選択 → ArrowLeft → Enter でマス2→1へ実移動。戦闘取得後は A1（2）を選択し、マス4を Space で射撃すると B0 に先制2、反撃なし、進入なし。実行後の `activeElement` は対象マス4。Esc は選択を解除して `BODY` へ意図的にフォーカスを解放し、カーソル4を維持した。
- 7×7 のマス24で ArrowUp/W/Q→17、ArrowDown/S/Z→31、ArrowLeft/A→23、ArrowRight/D→25、E→18、C→32。全入力でカーソルと DOM フォーカスが一致。Tab はマス1→2。マス0から D×6・S×6 の後、マス45の矩形全体が盤面と viewport の共通可視範囲内に収まった。盤面の `scrollLeft` は順に 241 / 337 / 450 px、ページの `scrollX` は0 px。
- `#unchecked` の実操作で科学・前提・資金不足、取得済み、戦闘技術なし、射程外（3→4）、歩行後（2→6を移動して6→4を指定）、射撃済みの再射撃を拒否する文言を各サイズで確認した。 [技術とフォーカス配線](../../../src/web/main.ts#L133) · [キーと盤面操作](../../../src/web/main.ts#L226)

## 作業衛生

- 親シェルの OS `TMPDIR` 直下の `SANY*` を名前集合で比較した。形式スイート前 1,121、全検証後 1,121、新規0、消失0。Apalache と TLC は隔離側で設定された一時領域を使用した。
- 最初の実行前に Apalache/TLC JVM とポート8822の待受は0件。ホスト上には既存の Maestro MCP の Java JVM が5個あり、ホスト全体での Java 0件は成立しなかった。本監査の形式用 JVM の直列性と残存を確認し、既存セッションの JVM は停止対象から外した。

- 隔離側の `tests/regressions/itf/` は `.gitkeep` のみ。破壊テストのソース編集と検証用ファイルは隔離側で行った。
- 監査用の Chrome・Node/Vite・Java プロセスを終了確認し、ポートの待受と隔離ディレクトリを削除確認した。元リポジトリの差分はこのレポート1ファイル。
