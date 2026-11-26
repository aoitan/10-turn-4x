# A01-reaudit1 独立再監査報告

対象は `7beadc4c1659d2357665ccd760be764c62577d07`（T04-fix1）、比較元は `36a9b5c`。作業開始時の `HEAD` は再監査ブリーフだけを追加した `67e3a08`。監査日は 2026-11-26 JST。仕様、判断ログ、ソース、実行ログと生 ITF を照合した。T04-fix1 の完了報告は照合用の参考資料とした。[再監査ブリーフ](A01-reaudit1-brief.md)・[前回の監査報告](A01-vertical-slice-audit-report.md)・[仕様 v0.2](../../spec/game-design-v0.2.md)・[初期実装計画 §2.0・§5・§6.2](../../initial-implementation-plan.md)

## 1. 全体判定

**REQUEST_CHANGES**（Blocker 0件、Major 1件、Minor 2件、Question 0件）。

W-02 の生成述語と履歴不変条件が、第2枠で追加された偽の第1枠進入を受理した。W-11 は決着後の道路フラグ・部隊所有者を独立チェッカーが見逃し、モデル述語と凍結不変条件は枠番号の改変を見逃した。P-08 の入力上限 `0..12` は検証対象の3設定を包含するが、文書の「最大」と到達可能な最大値には差がある。

## 2. A01-01〜A01-05 の追跡結果

| ID | 前回 Severity | 検証結論 | 一次根拠と再現確認 |
|---|---|---|---|
| A01-01 | Major | **OPEN** | JS は直前の実状態・予約先・解決枠・生存を確認し、同一ターン・同勢力・別部隊・別枠の実進入を数える。W-01b 終状態の旧型と現型の偽履歴を両方拒否。Quint の W-01b 相当テストも通過し、現枠の偽進入と記録枠の1固定は不変条件で検出した。一方、第2枠で追加した偽の第1枠記録は **R1-01** の反例でモデル側の両検査を通る。[独立チェッカー](../../../scripts/f1-witness.mjs#L173)・[モデル述語](../../../formal/witnesses/f1_witnesses.qnt#L119)・[不変条件](../../../formal/f1_slot_movement.qnt#L908) |
| A01-02 | Major | **RESOLVED** | 固定12本、監査前の生成12本、再生成12本の生の `skippedCommands` に `None` は0件。正当な失効は残り、モデルの6理由をフィルタあり・なし双方で再現した。射影・再生のダミー除外は撤廃済み。余分な7種の失効を全解決枠へ挿入し、不一致の枠と項目まで照合した。実在する失効の重複も拒否した。TLC の3設定と固定・新規 MBT の結果は第4節を参照。[失効の収集](../../../formal/f1_slot_movement.qnt#L149)・[射影](../../../tests/mbt/state-projection.ts#L319)・[再生](../../../tests/mbt/replay-runner.ts#L304) |
| A01-03 | Minor | **OPEN** | W-01c と W-D13 は双方の述語で当事者・予約・位置・HPを照合する。第2戦闘前に先行側をHP4に戻す変異は、2×4のWitness述語とD-13の規則テストで検出した。W-11 は最初の決着から後続全状態を比較し、最終または途中の `phase=Plotting` を拒否した。ただし全観測項目の比較に漏れがある（**R1-02**）。[戦闘の実装](../../../formal/f1_slot_movement.qnt#L302)・[当事者のモデル述語](../../../formal/witnesses/f1_witnesses.qnt#L83)・[独立チェッカー](../../../scripts/f1-witness.mjs#L195) |
| A01-04 | Minor | **OPEN** | `LINE7` と `BOARD_2X4`、4部隊、陸の通行回数 `0..12`、状態5項目とTLCのイベント要約という検査境界は実装と一致する。ADR-M1-02 の一列3Tのステップ境界とTLCの状態数も照合した。通常10Tの域外例2種は正規予約で再現した。「最大12／8／12」と記した値は包含を示す上限であり、到達最大の記述には **R1-03** の修正が残る。[対称性モデル](../../../formal/f1_symmetry.qnt#L13)・[上限共通化](../../../formal/f1_slot_movement.qnt#L833)・[ADR-M1-01／02](../../decisions/decision-log.md#L71)・[検証記録](../reports/latest-verification.md#制約未検証範囲) |
| A01-05 | Question | **RESOLVED** | 未決事項表に現挙動、M2/F1での扱い、M3以降に契約を決める条件と候補2案がある。TSで双方押し戻しの `HeadOn` を再現し、2→3→4 と4→3→2の担当勢力を入れ替えると `targetTile` は4→2。値を変えても表示文は同一で、MBTは `SlotResolved` の要約を比較する。[未決事項](../../decisions/open-questions.md#L52)・[イベント生成](../../../src/core/resolver.ts#L242)・[表示](../../../src/web/messages.ts#L147)・[要約射影](../../../tests/mbt/state-projection.ts#L187) |

## 3. 新規指摘一覧

以下は再監査で新たに実証した失敗経路。追跡表の OPEN と同じ指摘を件数に含めた。

| ID | Severity | ファイルと行 | 根拠 | 推奨修正 |
|---|---|---|---|---|
| R1-01 | Major | [f1_slot_movement.qnt:668](../../../formal/f1_slot_movement.qnt#L668)・[同:908](../../../formal/f1_slot_movement.qnt#L908)・[f1_witnesses.qnt:119](../../../formal/witnesses/f1_witnesses.qnt#L119) | 一列T1枠1で A1（2）と B1（4）が3へ予約して双方押し戻し。枠2は A0 の `1→2→3` だけが進入する。枠2の `movedThisTurn'` に `{ slot: 1, unit: "A1", start: 3, dst: 2 }` を追加すると、全行動を正規予約で実行しても各枠の `invMovedThisTurnIsActual` は真、`not_W02_twoUnitsInTurn` は偽。第2枠の照合は `m.slot == ev.slot` の要素だけを見て、前枠については「行動済みで、主張する到達先に生存」を見るため通過する。変異ITFの再生は4状態一致し、独立JSはW-02を拒否した。 | 前枠の実予約・前後位置から記録を作り、後枠で過去分の追加・改変・消失を遷移検査で禁止する。W-02 の生成をその検査に結び付け、今回の1実進入ケースを回帰テストにする。 |
| R1-02 | Minor | [f1-witness.mjs:64](../../../scripts/f1-witness.mjs#L64)・[同:226](../../../scripts/f1-witness.mjs#L226)・[f1_witnesses.qnt:234](../../../formal/witnesses/f1_witnesses.qnt#L234)・[f1_slot_movement.qnt:858](../../../formal/f1_slot_movement.qnt#L858) | 保存W-11の最後の状態（index 8）で `tiles[3].hasRoad` の反転、または生存部隊の `units.B0.owner="A"` への変更をそれぞれ加えても、JSはW-11を受理する。再生は対応フィールドで不一致。道路フラグはM2画面の表示項目。モデルでは `stayFinished` の `slot' = slot` を `slot' = 1` に変えても、W-11成立と `invP11_FinishedIsFrozen` が両方真。 | JSで部隊とタイルの全フィールドを比較する。モデルの決着後条件に `slot == 0` と空の予約を含めるか、決着時の写しに枠・予約も含める。改変3種を各層の回帰テストにする。[道路表示](../../../src/web/board.ts#L165) |
| R1-03 | Minor | [f1_symmetry.qnt:18](../../../formal/f1_symmetry.qnt#L18)・[decision-log.md:71](../../decisions/decision-log.md#L71)・[latest-verification.md:170](../reports/latest-verification.md#L170)・[レポート生成元](../../../scripts/run-quint-suite.mjs) | 「最大12／8／12」という記載に対し、TSエンジンで全合法予約を列挙して得た単一マスの到達最大は、一列3Tが5、2×4 2Tが4、10T縮約が10。特に10T縮約の「TLCの全探索により…（最大12）」は到達値と読める。既存のTLC性質が検査するのは全到達状態での上限12。 | 盤面・ターン別の数値は安全な上限として表記し、`P08_MAX_TRAFFIC=12` は任意入力検査の上限として記載する。到達最大値を載せる場合は算出の根拠を添える。 |

## 4. 独立実行ログサマリー

### 型検査・テスト・ビルド

Git の対象ファイルと同じ内容の一時コピーで実行。Node.js は v24.19.0、npm は 12.0.2、Quint は 0.34.0、Java は同梱 Temurin 21.0.13.1。

| コマンド | 終了コード | 結果 |
|---|---:|---|
| `npm run typecheck` | 0 | TypeScript の型検査が成功。 |
| `npm run quint:check` | 0 | 型・effect 検査、runテスト103件（smoke 1／PoC 8／共通型9／一列61／2×4 10／10T縮約6／Witness 4＋4）、シミュレーションが成功。 |
| `npm test` | 0 | 31ファイル・981件。固定シード `20261125` で一列50本・2×4 20本を再生成し、保存生成物と `vars`・`states` が70本一致。 |
| `npm run mbt:fresh` | 0 | 273件。新規シード `2098563345` で一列50本・2×4 20本を生成してリプレイ。 |
| `F1_FRESH=1 ./node_modules/.bin/vitest run tests/mbt/f1-conformance.test.ts` | 0 | 今回のApalache再生成12本をテスト用コピーに置き、固定・新規MBTと合わせて273件を再確認。 |
| `npm run build` | 0 | Vite 8.3.8 が17モジュールをバンドル。 |

### SHA-256 と保存ログの照合

`latest-verification.md` 記載値、`git show 7beadc4:<path>` の生バイト、作業ディレクトリ、形式検査用コピーの4者がすべて一致した。

| ファイル | SHA-256 |
|---|---|
| `formal/toolchain-smoke.qnt` | `6fd611d340ec4a382fe92cc61111a380765f24fd42513afc3e36b36c28d74c7b` |
| `formal/poc_minimal.qnt` | `10e027e01cf6eb43cc78b68b5387d355af7dee126cfaf6521e2db2b0f06a6f49` |
| `formal/core_types.qnt` | `20c334329fed64c0a6f4a360f8a9ade59ddbc877379a4f3af11031c99bbc8905` |
| `formal/f1_slot_movement.qnt` | `d9fd83217e91a25c2b2132cd0c55e4c039310c83aaed549c833f71d070e3ffc1` |
| `formal/f1_symmetry.qnt` | `9c4bd14eeb488d13096ba652cd3fe3c0090b508e4bb67de89d586173141cc10f` |
| `formal/witnesses/f1_witnesses.qnt` | `05c65b5c382bfac6d2809293292e3880a814bcbb54e61d91781e623523cf959f` |

保存 `artifacts/suite/*.log` は検証表と42件のIDが一致。結果マーカー、ツール時間、到達深さ、TLCの最終状態数と残キュー、runテスト件数、Witnessの状態数を該当ログと照合した。型検査ログは空で、終了コードは再実行で確認した。ログ自体の期待SHA-256は検証記録に掲載されていない。保存 `artifacts/witnesses` と追跡済みフィクスチャは12組ともSHA-256・バイトが一致した。[検証記録](../reports/latest-verification.md)

### Apalache と TLC の直列再実行

Apalache 0.62.4（build `7954daf`）。単一の実行列で各 `./scripts/quint verify` の終了を待ってから次のコマンドを起動した。順序は Witness 12件 → TLC 3件 → P-08 任意入力2件。今回のコマンド出力・終了コード・生成ファイルで結果を判定した。

- Witnessは `JVM_ARGS=-Xmx8G ./scripts/quint verify formal/witnesses/f1_witnesses.qnt --main=<module> --backend=apalache --max-steps=<n> --invariant=<not_W...> --out-itf=artifacts/witnesses/<id>.itf.json`。W-01c・W-D13は `f1_witnesses_2x4`／8ステップ、他10本は `f1_witnesses`／12ステップ。12件とも終了コード1、`The outcome is: Error` と `[violation]`、指定した否定述語の反例と新規ITFを確認した。到達深さは第4節の生ITFの状態数から初期状態1つを引いた値。述語名と各展開コマンドは保存検証記録の `f1-witness-*` と一致する。[12件のコマンド](../reports/latest-verification.md#実行コマンド)
- TLCは `./scripts/quint verify formal/f1_slot_movement.qnt --main=<module> --backend=tlc --tlc-config=formal/tlc-f1.json --invariants …`。保存記録の各 `f1-tlc-*` と同じ性質リストを指定し、8ワーカー／1GiBヒープで実行。全3件で `invP08_TrafficWithinRange`、`invMovedThisTurnIsActual`、`obsFollowerAlwaysKills`、状態・イベント要約対称性などが成立した。各件の最終統計は保存値と一致した。[3件のコマンドと性質](../reports/latest-verification.md#実行コマンド)
- 任意入力は `JVM_ARGS=-Xmx8G ./scripts/quint verify formal/f1_symmetry.qnt --main=<module> --backend=apalache --max-steps=0 --invariant=invP08_AnyBoard`。一列の `f1_symmetry` と2×4の `f1_symmetry_2x4` は終了コード0、State 0で成立した。各盤面の有効経路表から生成した予約候補、4部隊の配置、HP、任意領有、通行回数 `0..12`、行動済みから1枠の状態結果を比較する。[入力の生成と比較](../../../formal/f1_symmetry.qnt#L35)

| TLCインスタンス | 性質数 | 終了コード | Generated | Distinct | 深さ | 残キュー |
|---|---:|---:|---:|---:|---:|---:|
| `f1_slot_movement`（一列3T） | 17 | 0 | 1,421,660 | 1,051,835 | 14 | 0 |
| `f1_board_2x4`（2×4 2T） | 16 | 0 | 3,424,497 | 2,478,648 | 10 | 0 |
| `f1_ten_turns`（A0／B0のみ予約可、一列10T） | 16 | 0 | 762,306 | 582,877 | 42 | 0 |

### 生 ITF の確認

固定、監査前の `artifacts/witnesses`、今回の再生成 `artifacts/witnesses` は各12本・55状態・24解決枠。解決枠ごとに生JSONの `lastCommands` と直前状態の `plots`、`lastPreSlot*` と直前の部隊・領有・通行回数・行動済みを照合した。独立チェッカーとTSの全状態・要約の再生照合は各12本とも成功した。

| ITFの集合 | 生の失効件数 | 偽失効の検出 | 固定フィクスチャとの一致 |
|---|---|---|---|
| 固定12本 | `FriendAtDestination` 7件、`None` 0件 | 24枠×7種で168件失敗。実項目の完全複製6件も拒否 | 基準 |
| 監査前の生成12本 | `FriendAtDestination` 7件、`None` 0件 | 168件＋複製6件を拒否 | 全12本がバイト一致 |
| 今回の再生成12本 | `FriendAtDestination` 5件、`EnemyOnWaypoint` 1件、`None` 0件 | 168件＋複製6件を拒否 | バイト一致0本、`vars`・`states` 一致2本（W-01c・W-08h）。全12本で同じ名前の事象が成立 |

今回の全ファイルで生成日時が異なり、10本では反例の予約・状態も異なった。例えば固定W-02はB0・B1、再生成W-02はA1・A0が別枠で進入した。対象の生成側テストは事象と全ステップの再生一致を要求している。比較元コミットの固定ITFでは、生の `None` をW-03に2件、W-11に2件、W-D13に1件検出した。[生成側の照合条件](../../../tests/mbt/f1-conformance.test.ts#L227)

| Witness | 再生成の状態数 | 生ITFで確認した事象 |
|---|---:|---|
| W-01a | 4 | T1枠2。同着でB0が5→4→3へ進入しHP4→2、A1は消滅。 |
| W-01b | 3 | T1枠1。A1とB0が3を予約し、双方が出発元に残ってHP4→2。 |
| W-01c | 4 | T1枠2。A1が6のB0を攻撃。B0は6にHP2で残る。B1が5→1→2へ無傷で進入し、2にいたA1は消滅。 |
| W-02 | 4 | T1枠1でA1が2→3、枠2でA0が1→2。それぞれ予約先にHP4で進入。枠2のB1の経路4→3→2は途中マスで失効。 |
| W-03 | 4 | T1枠2。A1の2→3→4で3は中立のまま通行回数が1増え、4はA領。 |
| W-08 | 3 | T1枠1。A0・B0が対称経路で3に同着し、双方HP2で出発元。 |
| W-08h | 3 | T1枠1。A1の2→3→4とB1の4→3→2が正面すれ違い。双方HP2で出発元。 |
| W-08s | 3 | T1枠1。A1・B1が3に同着し、対称に押し戻し。 |
| W-09 | 7 | T2枠1。A1・B1がともにHP2から相打ちし、領有も通行回数も維持。 |
| W-11 | 9 | T2枠2後に初めて `Finished / GameOver / WinnerA`。その後の1状態で枠・予約、部隊の所有者・位置・HP、タイルの所有者・通行回数・道路も含めて不変。 |
| W-D11 | 7 | T2枠1。すれ違いでB1消滅、A0はHP2。到着先3にB0が残り、A0は1へ押し戻される。 |
| W-D13 | 4 | T1枠2。先行B1が5から6のA0を攻撃し、A0は6にHP2で残る。先行B1は反撃後のHP2で第2戦闘を受けて消滅し、追従A1は2→1→5へHP4で進入。 |

D-13 の中間HPはITFの枠境界には直接出ない。モデルは `direct.units` を第2戦闘へ渡し、攻撃力は2、先行側は戦闘前にHP4。防衛側が初撃に耐えて反撃するので、先行側が同じマスに生存して残る時点のHPは2。追従側は先制で撃破して進入する。`obsFollowerAlwaysKills` はこの帰結を到達状態で検査する。W-01cは、空く予定だったマスへの移動が近接に切り替わる事象として扱った。[D-13の決定](../../decisions/decision-log.md#L44)・[2戦闘のモデル](../../../formal/f1_slot_movement.qnt#L297)・[到達状態の性質](../../../formal/f1_slot_movement.qnt#L922)

### 破壊・負例試行の再現と復元

| 対象 | 試行と観測結果 |
|---|---|
| W-02 の旧負例と現在枠の照合 | 保存W-01bの終状態の `movedThisTurn` を `Set("A0","A1")` と枠つき2レコードの2形で置換。各トレースの再生は一致し、独立JSの `checkWitness("W-02", states)` は拒否。同じ4予約をQuintの `plotWith` で実行し、現型の偽履歴を `w02` が拒否すること、状態更新に注入すると `invMovedThisTurnIsActual` が失敗することを確認。別の同着シナリオで現枠の偽進入を追加した場合と、実移動の記録枠を常に1にした場合も、同不変条件が `QNT508`（期待条件不成立）で検出。 |
| W-02 の過去枠の偽造 | R1-01 の予約列を `init → plotWith → ResolveSlot → ResolveSlot` で再現。無変異では2枠とも不変条件成立・W-02不成立。第2枠に限る過去履歴の偽造で、不変条件成立・W-02成立を期待する2件が通り、W-02不成立を期待する対照1件が `QNT508`。同じ変異を `quint run --backend=typescript --step=auditStep --max-steps=3 --max-samples=1 --seed=1 --out-itf=forged.itf.json` に流して独立JSと再生の結果も照合した。 |
| 失効投影 | `None` に `NotOwnUnit`、`InvalidPath`、`UnitDead`、未知理由を各1件、実在ID `A1` または未知ID `Ghost` に `InvalidPath` を各1件、さらに `NoCommand` の数を超える `None` 3件を挿入。いずれも当該枠の `summary.skippedCommands` で不一致。正当な失効項目を完全複製した例は集合の重複エラー。モデル側は `./scripts/quint test formal/f1_slot_movement.qnt --main=f1_slot_movement --backend=typescript --match=auditSkipFilterTest` で6理由、両者待機、正常進入を検査し、絞り込みあり・なし双方が8条件を満たした。 |
| W-11 | 保存ITFの最後を `Plotting` のみに変更、または枠番号1のみに変更するとJSと再生が拒否。決着後の途中だけを `Plotting` にして末尾2状態を揃えた例もJSが拒否した。道路・部隊所有者は R1-02 のとおりJSを通る。モデルの `stayFinished` で `phase' = Plotting` を設定するとW-11成立のテストが `QNT508`、`slot' = 1` の変異ではW-11成立と凍結不変条件のテストが両方成功した。 |
| W-01c／W-D13 | 独立JSは各保存ITFで blockerの無傷化、leaderのHP復活、followerへの余分な被弾、leaderの予約先変更の4種をすべて拒否。Quintは当事者・予約・HPの負例テストを通過。実装変異で `direct.attackers` の生存者を第2戦闘直前にHP4へ回復させると、`chainIsWitnessTest` と `d13SecondCombatUsesReducedHpTest` が `QNT508`。 |
| P-08 の通行回数 | TSの `submitTurnPlots → resolveNextSlot ×2 → endTurn` で通常一列10Tの2列を実行。前回監査のタイル2はT9末12、T10枠1後13・枠2後14。タイル3の別列はT7で12→13、T10で18→19。到達最大は、合法な長さ1・2の経路と待機を各枠に割り当て、同一部隊の重複予約を除いて列挙。ターン境界で部隊の位置・HPと領有が同じ状態を集約し、マスごとの最大を伝播した。通行回数・道路はM2の合法性・戦闘・決着を変えず、通行回数は枠ごとに単調増加する。集約後の列挙は一列3T 179,856遷移、2×4 2T 942,491遷移、10T縮約 21,033遷移。最大はそれぞれ5、4、10。 |

変異は別の一時コピーとメモリ上で実施し、Quintの変異元2ファイルを元バイトに戻して検査用コピーと一致を確認した。`src/` のGitツリーは比較元・対象コミット・監査時HEADで同じ `0306ad9a0a801852a8606d23c26188bfabf5440f`。対象コミットの `git diff --check` は成功した。監査前後に、レポートと `.git/` を除いた作業ディレクトリ11,408パスの種別・モードと、ファイルのSHA-256またはリンク先を照合し、既存の無視対象も含めて一致した。一時コピー・試行ログを削除し、最終の `git status --porcelain=v1 --untracked-files=all` に残ったパスは本報告書1件。

## 5. 未検証範囲

- 形式スイート42件は保存ログを全照合した。新規実行の対象は第4節のコマンド。保存版にある経路つきApalacheの一列・2×4 8ステップ、P-08の経路つき4ステップ、PoC時相検査は再実行していない。
- 通常一列10Tは上限外に到達する2列を再現した。通常10T全状態、他の盤面、TLCのデッドロック、F1の状態・`SlotResolved` の射影外の個別イベント列は検査対象外。
- 実ブラウザの手動プレイ、実機表示、アクセシビリティの操作確認は未実施。W-01cの先行側が第2戦闘後も生存する枝は現パラメータで到達しないため、到達Witnessとしては対象外。
