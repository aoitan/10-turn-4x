# A01-reaudit2 独立再監査報告

監査日 2026-11-26 JST。対象は `3e816df52fed267756a1659dd79d25ab7589636f`（T04-fix2）、比較元は `4b5cbe0`。開始時 `HEAD` はブリーフだけを追加した `d9632ef`。対象コミットをツリー外へ展開し、前回の指摘、モデルと実行ログ、独立 JS の判定と TS エンジンの再生、生 ITF を照合した。T04-fix2 の報告書は参考資料とした。[監査ブリーフ](A01-reaudit2-brief.md)・[前回の監査](A01-reaudit1-report.md)・[初回の監査](A01-vertical-slice-audit-report.md)

## 1. 全体判定

**REQUEST_CHANGES**（Blocker 0件、Major 0件、Minor 1件、Question 0件）。

前回の過去枠履歴の偽造は遷移性質が検出した。W-11 の凍結と P-08 の許容上限の修正も確認した。W-02 の独立チェッカーは、直前の予約と解決要約の命令が食い違う ITF を単体では受理する。正準モデルから生成した W-02 は成立し、同じ負例を TS 再生が拒否するため、残件は Minor とした。

## 2. R1-01〜R1-03 と A01-01〜A01-05 の追跡結果

| ID | 判定 | 一次根拠と再現結果 |
|---|---|---|
| R1-01 | **解消**（過去枠記録の偽造） | 正準 `step` の5設定を TLC 全探索し、`propHistoryPreserved` が成立。 `stepForgedHistory` では単一状態の2条件が成立し、遷移性質が違反を検出した。過去枠記録の追加・改変・消失も個別に変異させて検出した。独立チェッカーの予約参照は R2-01 を参照。[遷移性質](../../../formal/f1_slot_movement.qnt#L993)・[負例 step](../../../formal/f1_slot_movement.qnt#L1940) |
| R1-02 | **解消** | JS は最初の `Finished` から後続の全状態を比較する。部隊の `owner/pos/hp`、タイルの `owner/traffic/hasRoad`、`turn/phase/slot/status/winner/acted/plots` が対象。モデルも `Snapshot` にフェーズ・枠・予約を含め、`invP11_FinishedIsFrozen` と `not_W11_finishedFrozen` が `GameOver`、枠0、`EMPTY_PLOTS` を求める。指定の改変は第4節の実験で拒否された。[JS](../../../scripts/f1-witness.mjs#L236)・[Snapshot](../../../formal/f1_slot_movement.qnt#L581)・[凍結不変条件](../../../formal/f1_slot_movement.qnt#L905)・[生成述語](../../../formal/witnesses/f1_witnesses.qnt#L235) |
| R1-03 | **解消** | 指定の5箇所で `12` は任意入力と TLC が共有する許容上限。合法予約を列挙した到達最大は、一列3Tが5、2×4 2Tが4、10T縮約が10。TLC の3設定も `invP08_TrafficWithinRange` が成立。[任意入力モデル](../../../formal/f1_symmetry.qnt#L17)・[ADR-M1-01](../../decisions/decision-log.md#L71)・[生成元](../../../scripts/run-quint-suite.mjs#L402)・[検証記録](../reports/latest-verification.md#制約未検証範囲)・[境界テスト](../../../tests/unit/p08-boundary.test.ts#L56) |
| A01-01 | **一部未解消**（R2-01） | 旧 W-01b の偽履歴2形式と前回 R1-01 の偽 ITF は JS が拒否。再生成 W-02 では直前の `plots` と前後の位置・生存による進入を監査側で直接確認した。JS 単体の予約との照合に漏れが残る。[W-02](../../../scripts/f1-witness.mjs#L179)・[再生の予約照合](../../../tests/mbt/replay-runner.ts#L158) |
| A01-02 | **解消維持** | 固定・保存・再生成の各12本で、生の `skippedCommands` に `None` は0件。固定12本の全24解決枠に7種の余分な失効を挿入した168件で、挿入枠に `summary.skippedCommands` の差分が出た。正当な失効の完全複製も重複エラー。[失効の収集](../../../formal/f1_slot_movement.qnt#L169)・[失効の射影](../../../tests/mbt/state-projection.ts#L319) |
| A01-03 | **解消** | W-11 は R1-02 のとおり。W-01c・W-D13 の当事者と予約を生 ITF で確認し、HP や当事者の負例8件を JS が拒否。第2戦闘直前に先行攻撃者の HP を4へ戻すモデル変異は D-13 の規則テストと Witness テストが検出した。[第2戦闘](../../../formal/f1_slot_movement.qnt#L317)・[JS](../../../scripts/f1-witness.mjs#L196) |
| A01-04 | **解消** | 一列・正方形2×4、4部隊、陸の通行回数 `0..12`、状態射影5項目と TLC のイベント要約という検査境界が記載と一致。通常の全4部隊一列10Tは域外に達する。[ADR-M1-01／02](../../decisions/decision-log.md#L71)・[任意入力モデル](../../../formal/f1_symmetry.qnt#L10) |
| A01-05 | **解消維持**（M3+ の契約は未決） | TS の正面すれ違いで両者が押し戻され、予約の担当勢力を入れ替えると `targetTile` は `4 → 2`。同じイベントの値だけを変えても表示文は同一。F1 は `SlotResolved` の要約を比較する。M3+ で使う際の契約候補2案が記録されている。[未決事項](../../decisions/open-questions.md#L52)・[イベント](../../../src/core/resolver.ts#L242)・[表示](../../../src/web/messages.ts#L147) |

## 3. 新規指摘一覧

| ID | 重大度 | 対象 | 再現と影響 | 最小修正 |
|---|---|---|---|---|
| R2-01 | Minor | [actualEntries](../../../scripts/f1-witness.mjs#L179) | 固定 `W-02.itf.json` の状態 index 1（T1枠1解決直前）で、`plots.A[0]` のみを `Move(A1,[3])` から `NoCommand` へ置換する。次状態の位置と `lastStepEvents.lastCommands` を保つと、`checkWitness("W-02", states)` は受理した。 `actualEntries` は連続状態の位置を読むが、命令は `curr.commands`、すなわち後状態の解決要約を使う。TS 再生の `inferAction` は直前の予約との不一致で T1枠1を拒否した。 | 直前状態の `prev.plots[player][prev.nextSlot - 1]` を命令の根拠にし、要約を使う場合はそれとも照合する。この1箇所の ITF 変異を JS 単体の回帰負例にする。読み取り元だけを一時的に差し替えた対照では、元の W-02 を受理し、変異例を拒否した。 |

## 4. 独立実行ログサマリー

### 直列実行とコマンド

対象コミットのアーカイブで、Apalache の Witness 12件、TLC 7件、npm 5コマンドの順に、各プロセスをブロッキング実行した。利用上限による中断前に完了した Witness 12件と TLC 2件は、クローン内に保持された完了マーカーと成果物で確認した。この14件では子プロセス終了コードの集計が未保存だったため、個別の結果欄で区別した。途中で止まった 2×4 TLC から再開し、完了済みの検査を重複実行しなかった。各検査の開始前に前のコマンドが終了する構成で、Apalache と TLC の並列実行はない。

環境は Node.js 24.19.0、npm 12.0.2、Quint 0.34.0、Java 21.0.13.1、Apalache 0.62.4（`7954daf`）。`JVM_ARGS=-Xmx8G`。TLC は `formal/tlc-f1.json` の8ワーカー・1GBヒープを使用。

- Witness は `./scripts/quint verify formal/witnesses/f1_witnesses.qnt --main=<module> --backend=apalache --max-steps=<N> --invariant=<not_W…> --out-itf=artifacts/witnesses/<ID>.itf.json`。 `W-01c` と `W-D13` は `f1_witnesses_2x4` の8ステップ、ほかは `f1_witnesses` の12ステップ。
- TLC は `./scripts/quint verify <file> --main=<module> --backend=tlc --tlc-config=formal/tlc-f1.json` に表の引数を追加。検査対象と引数をソースの登録と検証記録のコマンド一覧に照合した。[実行コマンド一覧](../reports/latest-verification.md#実行コマンド)

### TLC 全探索と負例

`H` は `--temporal=propHistoryPreserved`。正準3モデルには `--invariants` で検証記録と同じ不変条件を渡した。Witness の2設定は `--no-invariant`。最後の2行は `--step=stepForgedHistory` を追加した。TLC のファイルは前三設定と負例が `formal/f1_slot_movement.qnt`、Witness の2設定が `formal/witnesses/f1_witnesses.qnt`。

| `--main` | 追加条件 | 結果 | Generated | Distinct | 深さ | 残キュー | 生ログ SHA-256 |
|---|---|---|---:|---:|---:|---:|---|
| `f1_slot_movement` | 17不変条件 + H | `[ok]`・全探索 | 1,421,660 | 1,051,835 | 14 | 0 | `948da2d14a40a7fa3c30108c66ef6dfa0482fe824669681c742a328baa5ea64a` |
| `f1_board_2x4` | 16不変条件 + H | exit 0・全探索 | 3,424,497 | 2,478,648 | 10 | 0 | `4dcd56e01feecc93a6fb3f47fcd2eb091ee76348c91b20e91043cfefc172adf8` |
| `f1_ten_turns` | 16不変条件 + H | exit 0・全探索 | 762,306 | 582,877 | 42 | 0 | `36df36b8e074751f444f4d24c563c36182a622edba9af2740d022950da4ad217` |
| `f1_witnesses` | H | exit 0・全探索 | 1,421,660 | 1,051,835 | 14 | 0 | `8b0faf1adc2dc24030c755364f142204d22f2abb4d9bcc5a538c79b08378f51b` |
| `f1_witnesses_2x4` | H | exit 0・全探索 | 3,424,497 | 2,478,648 | 10 | 0 | `a94440f77d6720dbeeaf76246594147addf83ff90388e5c89a7f6a22ed140c0e` |
| `f1_slot_movement`（偽造） | `--invariants invMovedThisTurnIsActual invP02_OneCommandPerUnitPerTurn` | exit 0・全探索 | 1,420,311 | 1,050,486 | 14 | 0 | `c64cf045162d2ad72ef0e5c10556c7b91349ee06d3d71c70fa5b0ad078ef84ae` |
| `f1_slot_movement`（偽造） | `--no-invariant` + H | `[violation]`・4状態の反例 | 9,207 | 9,111 | 7 | 5,502 | `82dfc326ed24fa60d70f7e151dd6e2a59765d6dabb2a613f42da57c1a50fabaa` |

正準5設定と偽造の不変条件検査は、TLC の `Model checking completed. No error has been found.` と残キュー0を確認した。正準5設定の最終状態数は保存ログと一致した。偽造の遷移検査の生出力は `Error: Action property f1_slot_movement_f1_machine_propHistoryPreserved is violated.`。反例で打ち切るため、その行の状態数は実行途中の値。生出力と終了コード引数 `1` を `classifyResult` に与えると `violation`、引数 `0` または違反証拠行を除いた出力では `error` となった。[判定器](../../../scripts/quint-output.mjs#L105)

### npm 5コマンド

| コマンド | Exit | 実行結果 | 生ログ SHA-256 |
|---|---:|---|---|
| `npm run typecheck` | 0 | TypeScript 型検査成功 | `fac31b3a29ec3fe9b15178fd86777d210d85f6b9fbc8b2a9c3ac2abc0dc7048c` |
| `npm run quint:check` | 0 | 型・effect 検査、run 117件（1＋8＋9＋69＋10＋6＋10＋4）、シミュレーション成功 | `8065fbc295fb5833a7f1a6f33f8c965c8c700555ed04ed563c8cc41a28e2daf3` |
| `npm test` | 0 | 31ファイル、994件。固定シード `20261125` の一列50本・2×4 20本を再生成し、保存生成物と `vars`・`states` が70本一致 | `55009b9d4c29f60f666d7d4725b8d8c4bd361f22373448a3a2abebcbf24e28db` |
| `npm run mbt:fresh` | 0 | 273件。新規シード `739208816` で一列50本・2×4 20本を生成、再生成功 | `dec18ed17a144abd488c83625481f27e579609d2c8a2296ccebcc19e77edf7a7` |
| `npm run build` | 0 | Vite は17モジュールをバンドル | `2eb6a7761de6468532ff8b2536a5ef4401170b0c498d7eb8cf304f6c35799fb9` |

### R1-01 の論理と W-02 の証拠

`init` で移動記録は空。枠解決では、`enteredEntries` が当該枠の予約先への生存・位置変化を判定し、`applySlot` が過去枠を保って今回分を加える。`historyExpectation` は前状態の予約・盤面から解決後の部隊と記録を計算する。解決枠以降の記録が前状態に混ざっていないことを前提に、次状態の記録集合と部隊表が期待値と等しいことを要求する。予約前の記録は空、予約時と決着後は保持し、ターン末で空に戻す。`historyStepOk` は同じ条件の1ステップ版。 `propHistoryPreserved` は全変数を保つ stutter も許す。[記録生成](../../../formal/f1_slot_movement.qnt#L70)・[更新](../../../formal/f1_slot_movement.qnt#L672)・[遷移性質](../../../formal/f1_slot_movement.qnt#L993)

Apalache は正準 `step` を使って `not_W02_twoUnitsInTurn` の反例を生成する。 `w02` が読む前枠の記録は、同じ設定の正準遷移を TLC で探索して裏付けた。生 ITF では独自に前状態の `plots`、前後の位置と生存、要約の命令を照合した。R2-01 の不一致は TS 再生で検出できるため、今回生成した Witness の根拠は成立する。[W-02 述語](../../../formal/witnesses/f1_witnesses.qnt#L119)・[再生](../../../tests/mbt/replay-runner.ts#L158)

### 負例・破壊テスト

Quint の run テストは `./scripts/quint test <file> --main=<module> --backend=typescript --match=<テスト名>` を使用。ITF はメモリ上、モデルは別の一時コピーで改変した。

| 試行 | 観測結果 |
|---|---|
| 過去枠記録の追加・改変・消失 | 元の履歴 run テスト4件が成功。 `applySlotWith` の第2枠で過去枠の記録を追加・到着先変更・削除する3変異を個別実行し、`historyTwoMovesStepTest` がすべて `QNT508`（exit 1）。 |
| 前回 R1-01 のシナリオ | `w02PastEntryActualTest` と `w02PastEntryForgedTest` が成功。独自の決定的 step で `./scripts/quint run formal/witnesses/f1_witnesses.qnt --main=f1_witnesses --step=auditR101Step --backend=typescript --max-steps=3 --max-samples=1 --seed=1 --out-itf=<path>` を実行し、無変異と偽造の各4状態を出力。枠1は A1・B1 の同着押し戻し、枠2の実進入は `A0: 1→3` のみ。偽造側には `{slot:1, unit:"A1", start:3, dst:2}` が増えた。単一状態の検査は成立し、偽造時に `w02` が成立する一方、`historyStepOk` は偽造を拒否。JS は両方を W-02 として拒否し、補助履歴を射影外とする TS 再生は両方4状態と一致した。 |
| 旧 W-02 の負例 | W-01b の終状態に部隊IDだけの集合、または枠付き2レコードを置き、両方を JS が拒否。実予約を消した試行は R2-01 に記載。 |
| W-11 生 ITF | `tiles[3].hasRoad`、`units.B0.owner`、`slot=1`、A の予約、`phase=Plotting` を初回決着・途中・末尾の各1箇所で改変。途中の例は元の決着状態を末尾に付加。15件すべて JS と TS 再生が対応箇所で拒否した。 |
| W-11 モデル | 凍結不変条件と生成述語のテストは元のモデルで各4件が成功。実際の `stayFinished` で枠1、非空予約、`Plotting` の3変異を個別適用し、`finishedStaysFrozenTest` と `w11FrozenTest` がすべて `QNT508`（exit 1）。 |
| A01-02 失効 | `None` の未許可理由4種、`None` の3件同時、実在 `A1`、未知 `Ghost` の7種を24解決枠へ挿入。168件すべて挿入枠の失効差分で検出し、正当な失効の完全複製も重複エラー。 |
| A01-03 D-13 | W-01c と W-D13 で防衛側 HP 復元、先行側の生存復元、追従側への余分な被弾、先行側の予約先変更を各1件加え、計8件を JS が拒否。第2戦闘前に先行攻撃者の HP を4へ戻したモデル変異では、`d13SecondCombatUsesReducedHpTest` と `chainIsWitnessTest` が `QNT508`（exit 1）。 |

変異した `formal/f1_slot_movement.qnt` と `formal/witnesses/f1_witnesses.qnt` は各試行後に元バイトへ復元し、対象コミットの検証用コピーと SHA-256 を照合した。

### P-08 の再計算

`node --input-type=module` から `measureTrafficReach` を呼び出し、合法な1〜2辺の経路・待機を2枠に並べて TS エンジンで全組を解決した。通行回数・道路は合法性・戦闘・決着に影響しないため、ターン境界で部隊の位置・HPと領有が同じ状態を統合し、マスごとの最大を伝播できる。

| 設定 | 単一マスの到達最大 | 解決した予約の組 | 検査で共有する上限 |
|---|---:|---:|---:|
| 一列3T | 5 | 179,856 | 12 |
| 2×4 2T | 4 | 942,491 | 12 |
| 10T縮約（A0・B0のみ予約可） | 10 | 21,033 | 12 |

### SHA-256 と保存ログ

`latest-verification.md` は作業ツリー・`git show 3e816df:<path>`・検証コピーで同一。SHA-256 は `2ab436da679f1cac4dc35168046efb5e0998b424431988714cebd22e3ab03382`。掲載の6モデルもこの3者と表のハッシュが一致した。 `core_types_tests.qnt` は検証記録の6モデル欄に掲載されないため、対象コミットから別途照合した。

| モデル | SHA-256 |
|---|---|
| `formal/toolchain-smoke.qnt` | `6fd611d340ec4a382fe92cc61111a380765f24fd42513afc3e36b36c28d74c7b` |
| `formal/poc_minimal.qnt` | `10e027e01cf6eb43cc78b68b5387d355af7dee126cfaf6521e2db2b0f06a6f49` |
| `formal/core_types.qnt` | `20c334329fed64c0a6f4a360f8a9ade59ddbc877379a4f3af11031c99bbc8905` |
| `formal/f1_slot_movement.qnt` | `e8bccbe37d065e48380b36fa6e73058fc52e5df7015ad3cbc1c290d8b94b04ca` |
| `formal/f1_symmetry.qnt` | `0302b8855578afb9bd17f1dc480bd8215c9f0a7b2bfe1d4a396ff24229b4aaf7` |
| `formal/witnesses/f1_witnesses.qnt` | `a4702b76cea05013c9f854304bfb5e371d45c1b6a5510e44f542f7df7ce2ba5d` |
| `formal/core_types_tests.qnt` | `50c9ac8d6db758abb73e3017a190f091d1d59b28d98c7461982e6d5c8455af44` |

保存 `artifacts/suite/*.log` の46件は検証表とコマンド表の ID が一致。結果マーカー、ツール時間、検査到達深さ、TLC の状態数と残キュー、run テスト件数、Witness の状態数を該当ログと照合した。型検査6件のログは空で、型検査は `npm run quint:check` で再実行した。保存ログ自体の期待 SHA-256 は報告に未掲載。ファイル名順の `<SHA-256>  artifacts/suite/<ID>.log\n` を連結した一覧の SHA-256 は `3712b1c8af4fbb4b6b7cbd28226a9f52dd1da5083d70e2966113d09a886fa4be`。

| 保存 Apalache ログ | 到達深さ | 生ログ SHA-256 |
|---|---:|---|
| `f1-apalache-line7` | 8 | `37ebd6bfc0e5a36e04a3ae686ce548dccff2ccb9b9db8d9c9f19bce7d8b7894c` |
| `f1-apalache-2x4` | 8 | `9d7fdd41903c33d77fc795e67b4fe6cbcf286acb930492ecc3dfcfdc522f6a3e` |
| `f1-apalache-line7-p08` | 4 | `b65f7cea0a288b0bfd843272bd78ad0d87697a61a0ae7518776f922f9e04cc57` |
| `f1-apalache-symmetry-line7` | 0 | `e6928c3ffbe51fc224fd87258a9ff20e144a70751ef55caeef217b18f8911f60` |
| `f1-apalache-symmetry-2x4` | 0 | `9f7fa0f68e2baf82b16f88b79359311adb2f8c4b84c2d4f44729391f6c05c348` |

### 生 ITF 12本の再生成と照合

直接実行した Apalache 12件で `The outcome is: Error` と `[violation] Found an issue` を確認した。各反例の状態数はログ到達深さ＋1。固定フィクスチャ、生の保存版 `artifacts/witnesses`、対象コミットのバイトと SHA-256 は12組すべて一致した。

再生成版は生成時刻を含む生バイトが12本とも異なる。時刻の説明欄を除いた型メタデータと変数名集合は12本とも一致した。ITF の集合・写像の順序を正規化して比較すると、W-08s の状態列は一致し、残り11本には状態列の差がある。各反例について名前の事象を JS で確認し、TS エンジンで12本・全55状態の状態射影と要約を再生照合した。保存版の `FriendAtDestination` は8件、再生成版は6件。両方で失効は予約された実在部隊に限られ、`None` は0件。

W-02 は第1枠の `A1: 2→3`、第2枠の `A0: 1→2` を直前の予約と前後盤面から確認した。再生成 W-11 は T2 の index 7 で `Finished / GameOver / WinnerA` となり、後続1状態で凍結。固定版の W-11 の勝者は `WinnerB`。

| Witness | 状態数（両版） | 固定・保存版 生 SHA-256 | 再生成版 生 SHA-256 |
|---|---:|---|---|
| W-01a | 4 | `69e00e9bf18eee03f2bfa455900e14cb30a06ab31b68dba11c5ccd0bf84d280e` | `7ff2a95bb2de27bfe8f2ea799e066d68320edb86bc935a1370df6467505a98ce` |
| W-01b | 3 | `6425ab0a0245be75cadd2832d62e5510355f5fb4a8740de2b9179c432ac0f4b3` | `7bffab6d64a14f47ece764c53f3209166ace2a412d7c8a911939a2a96ee62a55` |
| W-01c | 4 | `fdc566175e97aaf39cd7382d5e008b62e703244c5a4ca589834f29eda3acc2c1` | `209b100663e97ff28aaa62ad1135c4d202c3f6dc97a3c7adf33701cf16503f46` |
| W-02 | 4 | `1904bac1c03c8e79bb8731323497cea14c33b18ae9f12bbf0f0127643cfc1557` | `8c39be4063bd29c4441c730a29cb7c21b8fe5819cf24aee2b818e8c540367884` |
| W-03 | 4 | `3258a2a0af6488443e55bb1629d2e8d78491c1ccc38ebc9612fd34353173c12b` | `582ac27f1275504516623be82543b2177b9e4f48f6e797dcc2ff48668cd883a5` |
| W-08 | 3 | `af3a0b657eb310ca2ed7119b5c26b81036f1a00d960a6faaa5a62b9af93a89e1` | `0e611c766376c43883de055164ad788fc6e25ca5724577508cef6558f926150a` |
| W-08h | 3 | `3ac142f53789e9c1ed6bab3d37d0f26b5706d4d207e782c514621ab0779f1108` | `946019038c76b55451d56cf8656ae821a242c1d20bd5f3e6bf5e7a9162ad3eab` |
| W-08s | 3 | `f7533f59c9b5800e3d1bc57d1e3c7b3915e56c2277065b16d270c94939714e0b` | `927597a35afe666e2cf9b1978c3b75f67c56170be939cf9ad4915148bf215f5b` |
| W-09 | 7 | `ced52630a36574aaa5a22ce79016f8d93592fc1a16a023f4a7d4b6a005b88c59` | `4e08157b597f5cbe64ef208816db85f6369ec74b8eee5d02f02a1f8cc59c4fef` |
| W-11 | 9 | `979a3652ee6e7eeb62ed547180e8e41ab4ccf5e819c53a71e39d80d3309ccfbf` | `cd5d9dba23123bf8670beb78d4a500b356681c5869a6b9dafd063fa2f0006950` |
| W-D11 | 7 | `1c24e7b391c58130efa4e0a203eca2c5fc1f86d7c306335d67affc8c06aae840` | `0d7e7acffe522cff2e78d755d34f41dde6aa4307e5400410539a271eaef10139` |
| W-D13 | 4 | `535544a92efbcf95e042745c13282cd5657289803b4868db5ed3ee8b844d6e47` | `8c24dc527bd17ca658172253c967580d64a2e1b664a26ea0f2e4e778611d1bd3` |

### 非破壊・復元確認

比較元・対象コミット・監査時 HEAD・初回監査の `src/` は同一 Git ツリー `0306ad9a0a801852a8606d23c26188bfabf5440f`。 `git diff --check 3e816df^ 3e816df` は成功。

監査前後の作業ディレクトリを、`.git/` と本報告書を除く11,912パスについて、種別・モード・ファイルの SHA-256 またはリンク先で比較し、既存の無視対象を含め全件一致した。検証・変異用の一時コピー、ログ、中断した TLC の一時ディレクトリを削除した。`git status --porcelain=v1 --untracked-files=all` の差分は本報告書1件。

## 5. 未検証範囲

- 長時間の Apalache 有界検査5件と PoC・smoke の形式バックエンドは再実行範囲外。第4節のとおり保存ログを照合した。Apalache 有界検査に `propHistoryPreserved` は含まれず、遷移性質の確認は実行した5設定の TLC 全探索に限る。
- 全4部隊を予約できる通常10Tの全探索、一列・正方形2×4以外の盤面、TLC のデッドロック、F1 射影外の個別イベント列は対象外。A01-05 の M3+ 契約、実ブラウザの手動プレイ、実機確認は対象外。

