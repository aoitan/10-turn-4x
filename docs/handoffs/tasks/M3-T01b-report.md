# M3-T01b 完了報告：F3_economy_turn 形式モデルと経済・VP Witness

- 実施日: 2026-11-28
- 担当: Claude Code（Opus 5.5）
- ブランチ: `main`（push はしていない）
- 結果: **完了**。`npm run typecheck && npm run quint:check && npm test` は終了コード0（vitest 30ファイル・717件）。`node scripts/run-f3-checks.mjs` は **12/12 件が期待どおり**（TLC 全探索2・TLC 負例3・Apalache 有界1・Witness 6）。

## 1. 作ったもの

| ファイル | 内容 |
|---|---|
| `formal/f3_economy_turn.qnt` | 規則（`f3_economy_rules`）、状態機械（`f3_economy_machine`）、インスタンス `f3_economy_main`・`f3_economy_ten_turns` と run テスト |
| `formal/witnesses/f3_witnesses.qnt` | W3-01〜W3-06 の否定の不変条件と、述語の run テスト（正例・負例） |
| `scripts/f3-economy-witness.mjs` | 独立チェッカー（`scripts/itf-strict.mjs` で厳格にデコード。補助変数は読まない） |
| `scripts/tlc-trace-to-itf.mjs` | `convertF3TlcTraceToItf` を追加（15変数。既存の `createTlcTraceConverter`・`strictRecord` などを再利用） |
| `scripts/run-f3-checks.mjs` | F3 の検査12件を直列で実行するランナー（`run-f2-checks.mjs` の構成を流用） |
| `package.json` | `formal:typecheck:f3`・`formal:test:f3`・`formal:simulate:f3` を追加して `quint:check` に連結。`quint:verify:f3` を追加 |

### モデルの要点

- **盤面（木）と閉形式の補給接続（ADR-M3-01）**: 盤面は閉路のない木に限る。首都からの経路が1本に決まるので、盤面の定数 `supplyPath[p][t]` を持ち、接続は「t が自領で、経路上のマスがすべて通過可能（M3-04）」という直接の論理式で書いた。`foldl` も BFS も使っていない。経路表が木の経路と一致することは run テスト `boardTreeTest` で確かめている。チェッカー側は幅優先探索で接続を求めるので、モデルとは別の方法で照合していることになる。
- **main（`ECO_TREE7`）**: `6 - 0(A首都) - 1 - 2(海・航路) - 3(B) - 4(B首都)` に `2 - 5(B)` を加えた7マス。部隊は4体、3ターン。経済勝利の条件は接続3マス・資金8。
- **ten_turns（`ECO_LINE4`）**: `0(A首都) - 1 - 2 - 3(B首都)` の4ノード直線。部隊は2体、10ターン。経済勝利の条件は接続3マス・資金30。首都陥落・経済勝利・VP決着のどれも到達できる。
- **移動と戦闘**: F1 と同じ規則（移動力2・往復禁止・移動後の攻撃可・撃破したら進入・反撃あり）。各勢力の部隊数が行動枠以下なので、行動枠は省いた。道路は F2 の責務なので、盤面の定数 `roads`（海の航路マスだけ）にした。
- **EndPlayerTurn の8段階（M3-05）**: `endWith` の中で①→⑧の順に計算する。③で首都陥落が決まれば、④安定生産と⑤回復を行わずに終わる（run テスト `capitalFallStopsEconomyTest` で確認）。
- **TLC の高速化**: 最初の版は、TLC が LET の連鎖を関数構築子の中で何度も評価し直していた。main の全探索（23,413 distinct）に1分43秒かかったので、カバレッジ計測で原因を特定した。重い中間値を単一要素集合の `nondet`（1回だけ評価される）で束縛し直したところ、2〜4秒になった。状態数は変わっていない。

### 設計上の判断（要確認）

1. **安定生産でも `harvestedThisTurn` を立てる**。M3-05 ④の文面は「未収穫の自国陸マス」に安定生産する、だけである。しかしそれでは P-07 ①（同じターンに先着と安定生産の両方を得たマスがない）が成り立たない。A の手番末に安定生産したマスを、同じターンの B が奪うと先着 +1 を得てしまうからである。M3-02 の「同ターン中に奪取されても再収穫およびターン末安定生産をともに 0」とも合わせて、「マスごとに1ターン1回だけ収穫する」と解釈した。**TS コア（M3-T02b）も同じ解釈にするか、プライマリの確認が必要。**
2. **同時経済勝利（W3-05）には、領有されない通過可能マスによる遮断が要る**。陸だけの盤面では、手番の勢力の部隊が留まったマスは手番末に必ず領有される。そのため相手の補給が手番中に「増える」ことがなく、A・B が同時に経済勝利条件を満たす状態には到達できない（試作の全探索で確認した）。main に海の航路マス 2 を置いたのはこのためで、A の部隊が 2 に留まると B の 5 が飛び地になり、退くと接続に戻る。
3. 撃破数（VP の撃破×4）には、反撃で攻撃側を倒した場合も含める。

## 2. 検証結果（`node scripts/run-f3-checks.mjs`、2026-11-28、直列）

| ID | 種別 | 期待 | 結果 | exit | 所要 | 生成 / distinct / 深さ |
|---|---|---|---|---|---|---|
| f3-tlc-main | TLC 全探索（不変条件5本＋時相2本） | pass | OK | 0 | 9.6 秒 | 41,701 / 23,413 / 25（待ち0） |
| f3-tlc-ten-turns | TLC 全探索（不変条件5本＋時相2本） | pass | OK | 0 | 72.5 秒 | 1,071,475 / 682,861 / 47（待ち0） |
| f3-tlc-neg-double-harvest-p06-p07 | 負例 `stepDoubleHarvestInSameTurn` → P-06・P-07 | violation | OK | 1 | 5.8 秒 | 25 / 22 / 6 |
| f3-tlc-neg-thaw-p11 | 負例 `stepThawEconomicAfterFinish` → P-11 | violation | OK | 1 | 5.9 秒 | 601 / 529 / 9 |
| f3-tlc-neg-stall-p12 | 負例 `stepStallBeforeMaxTurns` → 時相 `weakFair.implies(eventually(status == Finished))` | violation | OK | 1 | 64.8 秒 | 1,028,496 / 639,882 / 47 |
| f3-apalache-main | Apalache 有界（`--max-steps=3`、`JVM_ARGS=-Xmx8G`、`allInvariants`） | pass | OK | 0 | 157.4 秒 | 深さ 3（NoError） |
| f3-witness-W3-01 | Witness（main） | violation | OK | 12 | 6.8 秒（TLA+ 変換込み） | 9,950 / 7,318 / 14 |
| f3-witness-W3-02 | Witness（main） | violation | OK | 12 | 0.5 秒 | 487 / 427 / 9 |
| f3-witness-W3-03 | Witness（main） | violation | OK | 12 | 0.9 秒 | 6,842 / 5,187 / 12 |
| f3-witness-W3-04 | Witness（main） | violation | OK | 12 | 0.5 秒 | 130 / 118 / 7 |
| f3-witness-W3-05 | Witness（main） | violation | OK | 12 | 0.7 秒 | 1,505 / 1,279 / 10 |
| f3-witness-W3-06 | Witness（ten） | violation | OK | 12 | 9.7 秒（TLA+ 変換込み） | 130,480 / 102,151 / 23 |

- 全探索の不変条件: `invP06_FirstArrivalAtMostOncePerTurn`・`invP07_LedgerMatchesTreasury`・`invP11_FrozenAfterFinish`・`invP12_TurnBounded`・`invUnitsAndTilesConsistent`。時相性質: `propP12_EventuallyFinished`（`step.weakFair(vars).implies(eventually(status == Finished))`）と `propP11P12_Transitions`（MAX_TURNS の B 手番は手番交代しない・決着後は観測項目が不変）。
- P-07 ②は同語反復にならないようにした。資金は「件数×単価」で、台帳はマスごとに、それぞれ別に計算し、`treasury == turnStartTreasury + 台帳合計` を確かめる。
- 停留の負例では、ten_turns のほぼ全体（639,882 distinct）を探索した後に、決着しない停留の振る舞い（lasso）を TLC が見つけた。この時相性質の検査は空虚ではない。
- Apalache の所要は 157 秒だった。指示書の目安「数秒〜1分以内」は超えている（ほとんどが SMT の展開）。
- 生ログは `artifacts/m3-suite/f3-*.log`、集計は `artifacts/m3-suite/f3-summary.json` にある（`artifacts/` は Git 管理外）。

### Witness 6本（TLC `-dumpTrace json` → `convertF3TlcTraceToItf` で厳格 ITF → `checkEconomyWitness` で独立に確認）

| Witness | 盤面 | 状態数 | 操作列 |
|---|---|---|---|
| W3-01 同じターンの奪還では先着も安定生産も0 | ECO_TREE7 | 13 | A1 1→2 / 攻撃 A1→3 / 手番終了(A) / 攻撃 B1→2（撃破） / B0 4→3 / 手番終了(B) / A0 0→1 / 手番終了(A)（1 に先着 +1） / 攻撃 B1→1 / B0 3→2 / 攻撃 B0→1（撃破） / 手番終了(B)（1 は先着0・安定0。その後 B の経済勝利） |
| W3-02 新規領有・接続・飛び地を同時に精算 | ECO_TREE7 | 7 | A1 1→2 / A1 2→5 / 手番終了(A) / 手番終了(B) / A0 0→6 / 手番終了(A)（6:+1、0:+2、5:+1、資金 3→7） |
| W3-03 接続領では回復し、飛び地では回復しない | ECO_TREE7 | 12 | A1 1→2 / A1 2→5 / 手番終了(A) / B1 3→2 / B0 4→3 / B1 2→1 / B0 3→2 / 手番終了(B) / 攻撃 A0→1 / 攻撃 A1→2 / 手番終了(A) |
| W3-04 片方だけの経済勝利 | ECO_TREE7 | 5 | A0 0→6 / 手番終了(A) / 手番終了(B) / 手番終了(A)（WinnerA、資金 A10・B6） |
| W3-05 同時経済勝利の Draw | ECO_TREE7 | 9 | A0 0→6 / A1 1→2（航路で B の 5 を遮断） / 手番終了 ×4 / A1 2→1 / 手番終了(A)（Draw、資金 A12・B10） |
| W3-06 10T の正式 VP 決着 | ECO_LINE4 | 22 | 手番終了(A) / B0 3→2 / 手番終了 ×19（T10 WinnerB/VpVictory、資金 A20・B39） |

ITF の SHA-256（`artifacts/m3-witnesses/`）:

```
41e8b08a444677725e2faf903434bec8d8994b959f57d58d41abef95484fe28b  W3-01.itf.json
3b69033be1e42ea22af543c08c5e3e28b64f962435599d81e13e8c328a3e5003  W3-02.itf.json
9df5090a83bd9c3d7bd08b56fa2b9fdd9b809c96ad6e630ddaeb275a4f6ea29b  W3-03.itf.json
30b2617389593ddfc9f409558d6c8dea7166b246cbce4c7fee82288887e1c7bb  W3-04.itf.json
7cdb8950bc132f042f679a41be40c8839eb40b7a8d8d355f7f7e2feec23aeae5  W3-05.itf.json
5e7aba0f445e2519dd65ad984362f701fa8987048e429f2271f659a4d0d968c2  W3-06.itf.json
```

### リポジトリ全体のチェック（F3 スイート完了後、直列）

- `npm run typecheck`: 通過（0.3 秒）
- `npm run quint:check`: 通過（39.8 秒）。`formal:typecheck:f3`、`formal:test:f3`（main 15件・ten_turns 5件・Witness 述語 main 11件・ten 3件）、`formal:simulate:f3`（main 20サンプル×30ステップ・ten 20サンプル×60ステップで `allInvariants` の違反なし）を含む
- `npm test`: 30ファイル・717件通過（4.8 秒）

## 3. ステップ換算表（`--max-steps` とゲームターン数）

1 Quint ステップは1操作（1歩移動・近接攻撃・手番終了・決着後の無変化）である。1部隊は1手番に最大2操作（2歩、または1歩＋攻撃）を行う。

| 対象 | 部隊 | 1手番の操作数 | 1ゲームターン（A＋B）のステップ数 | 設定ターン | 全ターン完走に要るステップ | 検査の深さ |
|---|---|---|---|---|---|---|
| f3_economy_main | 4 | 1〜5（手番終了＋最大4） | 2〜10 | 3 | 6〜30 | TLC 全探索 深さ 25（全到達状態） |
| f3_economy_ten_turns | 2 | 1〜3（手番終了＋最大2） | 2〜6 | 10 | 20〜60 | TLC 全探索 深さ 47（全到達状態） |
| Apalache（main） | 4 | 同上 | 同上 | 3 | — | `--max-steps=3`: 1ターン目の A・B 手番終了と2ターン目の1操作まで。経済勝利（最短4ステップ）には届かない有界のクロスチェック |
| formal:simulate:f3 main / ten | — | — | — | 3 / 10 | — | 30 / 60 ステップ（どちらも決着まで届く長さ） |
| W3-01〜W3-05 | main | — | — | — | — | 反例の長さ 12 / 6 / 11 / 4 / 8 ステップ（T2〜T3） |
| W3-06 | ten | — | — | — | — | 反例の長さ 21 ステップ（T10 の B 手番末） |
| 負例3件 | main / main / ten | — | — | — | — | 深さ 6 / 9 / 47（停留は全探索の後に lasso を検出） |

## 4. 追加・更新したテスト

- `tests/unit/f3-economy-witness.test.ts`（新規、46件）: 一覧と拒否（2）、遷移の分類と精算（3）、正例6本と VP 勝利・補助変数の偽装への不感性（8）、負例（よく似ているが事象が起きない）9件、偽造（二重の先着・収穫済みマスへの安定生産・飛び地を接続扱い・収穫済みの解除漏れ・飛び地での回復・HP 上限超え・首都陥落後の安定生産・10T 停留と継続・VP 勝者の偽装・決着後の資金書き換え・補給接続の偽装・海の領有・往復・手番飛ばし・生 ITF の重複キー／異型キー／未知タグ／欠けた変数／余分な項目）16件、生成済み ITF の再確認（8）
- `tests/unit/f3-tlc-trace-to-itf.test.ts`（新規、4件）: 実際の TLC 反例（`tests/unit/helpers/f3-w3-04.tlc-trace.json`）の変換と、入れ子の台帳・精算記録・写しの変換、拒否するケース、F2 の変数名の拒否
- `formal/f3_economy_turn.qnt` の run テスト（main 15件・ten_turns 5件）: 経路表の木の検算、初期状態、先着と安定生産、経済勝利、同時経済勝利 Draw、混在精算、回復と飛び地の対比、同じターンの奪還、首都陥落で生産と回復を止める、3T の VP 決着、往復禁止、攻撃後の移動不可、VP タイブレーク、負例（二重収穫・解凍）、10T Draw・10T 勝利・B 手番前は決着しない・停留
- `formal/witnesses/f3_witnesses.qnt` の述語 run テスト（main 11件・ten 3件、正例と負例）

## 5. 作業中のペインと次回への申し送り

- **TLC が LET を評価し直す（測定済み）**: Quint の `val` は TLA+ の LET になり、関数構築子の中から参照すると、参照のたびに評価し直される。main の全探索が 1分43秒 → 4秒、run テストは nondet を入れたことで既定の 10,000 サンプルを回すようになって 0.6秒 → 42秒になった。後者は、決定的なテストに `--max-samples=1` を付けて戻した。F2（sea 2時間半）にも同じ処置が効く見込みがある。ただし未測定。
- Apalache は `--max-steps=3` で 157 秒かかった。経済勝利まで届く `--max-steps` を Apalache で検査するのは、もっと重くなる見込みである。
- `quint:check` には、F2 と同じく型検査・run テスト・シミュレーションだけを入れた。TLC・Apalache・Witness は `npm run quint:verify:f3` で実行する（合計約6分）。
