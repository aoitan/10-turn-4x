# M3-A01 独立監査 統合最終報告

## 全体判定

**APPROVE**（再監査4、2026-11-29 JST。Blocker 0 / Major 0 / Minor 0 / Question 0）

M3-T04-fix4 の `ca496e5f39c6810378be195482128a90690493b8` を独立検証した。監査開始時の `HEAD` は `2e59e92` で、対象コミット以降の差分は再監査4の指示書の追加のみ。S04 の残存3点はすべて解消した。S01〜S03、S05〜S06、M3-A01-R01・R02 は解消を維持している。R01・R02 の実ブラウザ確認は再監査2の記録を引き継ぐ。[再監査4指示](M3-A01-reaudit4-brief.md) [実施報告](../tasks/M3-T04-fix4-report.md)

### S04 の解消確認

`f0_mvp_ten_turns` は `TRACK_SNAPSHOT = false` なので、`inTurnStep`・`afterEnd`・`afterStay` を前件とする比較は空真になる。今回補記した3点はいずれも `allInvariants` に含まれる状態条件で、この設定でも有効。生成スクリプト132〜141行の文字列を展開し、生成レポート147〜156行と10/10行が完全一致することを確認した。修正されたのは P-02・P-09・P-11 の3行。[10T の設定](../../../formal/f0_mvp_integrated.qnt#L1046) [ガード](../../../formal/f0_mvp_integrated.qnt#L576) [不変条件一覧](../../../formal/f0_mvp_integrated.qnt#L795) [生成スクリプト](../../../scripts/run-m3-quint-suite.mjs#L132) [生成レポート](../reports/m3-verification.md#L147)

| 性質 | 一次情報との照合結果 |
|---|---|
| P-02 | `not(isAlive(u))` は手番外・決着後と並ぶ独立の選言。手番側でも死亡部隊は `mp == 0`、`actedThisTurn` と `hasMovedThisTurn` が偽、`visitedThisTurn == Set()` を満たす。手番内の再訪禁止の前後比較だけが `inTurnStep` に依存する。[P-02 実式](../../../formal/f0_mvp_integrated.qnt#L590) |
| P-09 | `status == Playing implies capW == NoWinner` が独立して有効。手番終了後に経済勝利条件を満たしたまま進行中に残らない条件には `afterEnd` が必要で、`propF0Transitions` の照合範囲にも含まれない。[P-09 実式](../../../formal/f0_mvp_integrated.qnt#L738) [時相式](../../../formal/f0_mvp_integrated.qnt#L847) |
| P-11 | `Playing` に当たる `else` 節では `frozen == Set()` かつ `phase == PlayerTurn`。決着時の `Set(currentSnapshot)`・`GameOver`・残り枠0も有効。`afterStay` を使う7項目の事後比較と、時相式による決着後の観測13項目の不変が正しく区別されている。[P-11 実式](../../../formal/f0_mvp_integrated.qnt#L777) [時相式](../../../formal/f0_mvp_integrated.qnt#L847) |

続く P-03・P-04・P-06・P-07・P-08 と時相性質の説明もモデルの実式と再照合した。領有、収穫、資金、HP、凍結の各比較と、捕獲記録・精算台帳を参照しない範囲に不整合は見つからなかった。[状態不変条件](../../../formal/f0_mvp_integrated.qnt#L616) [精算計算と時相式](../../../formal/f0_mvp_integrated.qnt#L813)

### 保存された形式検証の照合

生成レポートの **50/50 PASS** を、検査定義、保存集計、生ログで照合した。保存実行は 2026-11-28 13:12:12〜13:37:28 UTC。全50件で検査 ID・対象・期待結果・終了コードが一致し、TLC 48件では状態数・深さ・待ち行列の集計と、Apalache JVM の不在確認後に TLC を起動した記録が一致した。内訳は TLC 正常系8件、期待どおりの違反14件、Witness 26件、Apalache 正常系2件。終了コードは 0 が10件、12（不変条件違反）が38件、13（時相性質違反）が2件。保存 Witness 全26本の状態数・SHA-256 も一致し、F0 の8本はコミット済みフィクスチャとバイト一致した。この50件は保存一次資料で確認し、今回の独立実行は下記のコマンドで行った。[検査定義](../../../scripts/m3-checks.mjs#L81) [生成レポート](../reports/m3-verification.md#L5) [保存集計](../../../artifacts/m3-suite/m3-summary.json) [Witness 一覧](../reports/m3-verification.md#L94)

F0 10T の生ログでは `allInvariants`、`propF0Transitions`、`propF0_P12_EventuallyFinished` を指定し、生成20,807状態、distinct 14,579、深さ36、待ち0、終了コード0を確認した。[F0 10T の生ログ](../../../artifacts/m3-suite/f0-tlc-ten-turns.log) [対応する集計行](../reports/m3-verification.md#L79)

### 必須コマンドの独立実行

`git archive` で監査開始時の `HEAD` をリポジトリ外に展開し、`node_modules`、`.tools`、保存済みの `artifacts/m3-witnesses` をコピーした。Node.js v24.19.0、npm 12.0.2。Quint を含むコマンドは、先行コマンドが終了してから表の順に起動した。[コマンド定義](../../../package.json)

| コマンド | 独立実行結果 |
|---|---|
| `npm run typecheck` | exit 0（約1秒）。 |
| `npm run quint:check` | exit 0（約65秒）。全モデルの型チェック、Quint run テスト、有限シミュレーションが通過。 |
| `npm test`（初回は `npm run test`） | exit 0（約20秒）。Vitest 38ファイル・1,053件通過。 |
| `npm run mbt:fresh` | exit 0（約26秒）。164件通過。固定 seed `20261128` と新規 seed `97634140` で各50本、上限40操作。 |
| `npm run build` | exit 0（約1秒）。Vite 8.3.8 の本番ビルドが通過。 |

上記の完了後、別の隔離コピーに同じ保存 Witness と `artifacts/v3-witnesses` を入れて `npm test` を再実行した。exit 0（約21秒）、38ファイル・1,061件通過。増えた8件は F1 の保存 Witness。両方の隔離コピーと元チェックアウトで `tests/regressions/itf/` は `.gitkeep` のみだった。[F1 の入力ファイル](../../../tests/unit/f1-turn-witness.test.ts#L529)

### 無改変、SHA-256、作業ツリー

`git diff --exit-code 16d47db..HEAD -- formal/ src/` は exit 0、出力なし。`16d47db`、`ca496e5`、`2e59e92` の両ディレクトリの Git tree ID もそれぞれ一致し、作業ツリーの同じパスに差分はなかった。

`formal/*.qnt` と `formal/witnesses/*.qnt` の全12本を元チェックアウト、対象コミットの Git blob、隔離コピーからハッシュし、生成レポートと12/12一致した。パス順の `<path> <hash>\n` を連結した SHA-256 は `c9e404ff3a71a88b24526e4e5852704c2f5cee83fd52e8a1c159ac9f8210d190`。[モデルのハッシュ一覧](../reports/m3-verification.md#L20)

隔離コピー2件とその一時ログは削除済み。監査後の作業ツリー差分は本報告書1件のみ。再監査1〜3の記録は以下に保持している。

---

## 再監査3の記録

**REQUEST_CHANGES**（再監査3、Blocker 0 / Major 0 / Minor 1 / Question 0）

M3-T04-fix3 の `2a93fa3b4dff333219a77b215891397ba3efc932` を独立検証した。監査開始時の `HEAD` は `e08a94f` で、対象コミットとの差分は再監査3の指示書の追加のみ。S05 は解消した。S04 は前回指摘した捕獲記録・収穫・精算の説明が是正されたが、10T 縮約でも有効な P-02・P-09・P-11 の状態条件に記述漏れが残る。ブリーフは全指摘の解消を承認条件としている。[再監査3指示](M3-A01-reaudit3-brief.md)

| ID | 再監査3の状態 | 根拠 |
|---|---|---|
| S01 | 解消を維持 | 保存された TLC 48件の生ログで、Apalache JVM の不在確認後に TLC を起動した記録を確認。 |
| S02 | 解消を維持 | モデルに差分なし。F0 10T の保存生ログで、精算・収穫の時相性質と、弱公平性のもとでの決着到達の検査が通過。 |
| S03 | 解消を維持 | 厳格 JSON / ITF の実装に差分なし。今回の TS スイートと MBT が通過。 |
| S04 | 一部残存（Minor） | P-03・P-06・P-07 を含む前回の具体的な記述差を解消。P-02・P-09・P-11 の有効範囲の説明に欠落が残る。 |
| S05 | 解消 | 保存 W3-06 の終端値・ハッシュ、F3 の実式、4本の Quint run テストと文書の記述が一致。 |
| S06 | 解消を維持 | モデルに差分なし。再接続の2経路の説明と、今回の Quint run テストの通過を確認。 |
| M3-A01-R01 | 解消を維持 | `src/` に差分なし。再監査2の実 Chrome 検証を引き継ぐ。 |
| M3-A01-R02 | 解消を維持 | `src/` に差分なし。再監査2の実 Chrome 検証を引き継ぎ、今回も TS スイートが通過。 |

### S04（Minor）10T 縮約で有効な状態条件の記述漏れ

生成スクリプトの10行と保存レポート147〜156行は完全一致した。`f0_mvp_ten_turns` の `TRACK_SNAPSHOT = false` では `inTurnStep`・`afterEnd`・`afterStay` がすべて偽となり、それらを前件とする含意は空真になる。明示的に `TRACK_SNAPSHOT` を前件に含む P-04 の比較も同様。表は実式の照合結果を示す。[10T の設定](../../../formal/f0_mvp_integrated.qnt#L1051) [ガードと不変条件](../../../formal/f0_mvp_integrated.qnt#L574) [生成側](../../../scripts/run-m3-quint-suite.mjs#L132) [生成レポート](../reports/m3-verification.md#L147)

| 性質 | 写しなしで有効 | 写しなしで空真 | `propF0Transitions` の照合範囲 |
|---|---|---|---|
| P-02 | 枠・MP・行動状態・訪問集合の状態条件。**死亡部隊も** MP が0で移動済み・行動済みフラグが偽、訪問集合が空となる条件を含む。 | 位置が変わった生存部隊の手番内再訪禁止。 | 決着前の MP の前後差分と再訪禁止は範囲外。決着後は `units` 全体が不変。 |
| P-03 | 進行中の未移動生存部隊が自領にいる条件。 | 手番内の領有、手番末の領有と `la.captured`、`afterStay` の `tiles == la.preTiles`。 | 手番内の領有不変、手番末の `ownersAfterEnd`、決着後の `tiles` 全体の不変。`la.captured` は参照しない。 |
| P-04 | 通行回数非負、通行閾値と道路の一致。 | 通行増分、道路維持、道路生成記録 `la.roadBuilt`。 | 決着後の `tiles` の凍結。決着前の道路・通行回数の操作ごとの変化は範囲外。 |
| P-06 | A 進行中は全マス未収穫、収穫済みは領有陸のみ。 | 手番内の収穫不変、手番末の `la.firstArrival`・`la.stableConnected`・`la.stableEnclave` を使う条件と収穫ビットの比較。 | 手番内は収穫不変。A の手番末と決着した B の手番末は `next(turn) == turn` なので `harvestAfterEnd`（既存ビットと `endFirst`・`endStable` の和集合）。未決着の B の手番末は `noHarvest`（全解除）。台帳自体は参照しない。 |
| P-07 | 両勢力の資金非負。 | 手番内・決着後の資金不変、手番末の台帳・単価区分・対象集合。 | 手番内・決着後の資金不変。手番末は手番側が規則どおり増え、相手側は不変。台帳自体は参照しない。 |
| P-08 | HP 範囲、生存と位置・通行可能地形・所属などの状態条件。 | 手番内の HP 非増加、手番末の回復対象 `la.healed` と HP 差。 | 手番内の HP 非増加。手番末の回復対象と回復量は範囲外。 |
| P-09 | 撃破数、VP 内訳、**進行中は未陥落**、勝者と決着理由の整合。 | 手番末に経済勝利条件を満たしたまま進行中に残らない条件。 | 経済勝利の即時決着の代替はない。 |
| P-11 | 決着時は `frozen == Set(currentSnapshot)`、`phase == GameOver`、残り枠0。**進行中は `frozen == Set()` かつ `phase == PlayerTurn`**。 | `afterStay` の7項目の事後比較。 | 決着後は観測13項目が不変。 |

P-07 の `endFirst` は、手番側の生存部隊がいて、前状態の所有者が手番側と異なる未収穫陸マス。`endStable` は首都陥落時に空集合となり、他の手番末では `ownersAfterEnd` で手番側が領有する未収穫陸マスから `endFirst` を除く。接続・飛び地の単価区分には `next(connectedTiles).get(activePlayer)` を使う。これらと P-06 の決着した B の扱いが生成文に反映された。上限 B の手番側維持を `propF0Transitions` が、弱公平性のもとでの決着到達を `propF0_P12_EventuallyFinished` が検査する構成も確認した。[手番終了のターン更新](../../../formal/f0_mvp_integrated.qnt#L471) [時相式](../../../formal/f0_mvp_integrated.qnt#L813) [TLC の検査設定](../../../scripts/m3-checks.mjs#L113)

**再現と修正要件** — 生成スクリプト133〜135行と生成レポート148〜150行には、P-02 の `not(isAlive(u))`、P-09 の `status == Playing implies capW == NoWinner`、P-11 の `else` 節に対応する有効条件の記載がない。順に、手番側でも死亡部隊の一時状態は空になること、進行中は首都未陥落であること、進行中は凍結集合が空でフェーズが `PlayerTurn` であることを生成側に補い、直列実行でレポートを再生成する。今回の指摘は検査範囲の文書化に関するもの。[P-02 実式](../../../formal/f0_mvp_integrated.qnt#L590) [P-09 実式](../../../formal/f0_mvp_integrated.qnt#L738) [P-11 実式](../../../formal/f0_mvp_integrated.qnt#L777)

### S05（解消）保存 W3-06 と F3 の勝敗理由

保存 ITF を直接デコードした。21状態の `states[20]` は `Finished / Draw / VpVictory`、`turn = 10`、`activePlayer = B`、`treasury = {A: 20, B: 20}`。生ファイルの SHA-256 `f9cdc866fa5175d2da5a00a44c0663f283c3dddc2f941246e711b6b2a401a96f` は生成レポート、保存 `m3-summary.json` と一致し、TLC 生ログの最終状態とも値が一致した。[保存 ITF](../../../artifacts/m3-witnesses/W3-06.itf.json) [反例の実行結果](../reports/m3-verification.md#L77) [SHA-256](../reports/m3-verification.md#L115)

`w06` の条件は `Finished`・`VpVictory`・上限ターンの3つ。`tenTurnsVpDrawTest` と `w06Test` は20回の手番終了で `Draw / VpVictory` を確認する。`tenTurnsVpWinTest` と `w06WinTest` は A0 をマス1へ動かした別経路で `WinnerA / VpVictory` を確認する。今回の `quint:check` で4本すべての通過を確認した。用語集113行と計画 §3.1 の保存結果と述語の説明はこれらに一致する。[述語](../../../formal/witnesses/f3_witnesses.qnt#L87) [F3 の run テスト](../../../formal/f3_economy_turn.qnt#L814) [Witness の run テスト](../../../formal/witnesses/f3_witnesses.qnt#L178) [用語集](../../glossary.md#L113) [計画 §3.1](../../m3-supply-economy-plan.md#L54)

F3 は同時経済勝利の引き分けで `EconomicVictory`、VP 完全同点で `VpVictory` を保持する。両首都の所有が逆転した入力では `capitalWinner` が `Draw` を返し、`endWith` は `CapitalFall` を記録する。通常初期状態からは手番側への領有変更しか起こらず、最初の首都陥落で即時決着するため、合法な手番終了列から両首都同時陥落は到達不能。F0 の引き分け理由は `DrawResult`、TS は `Draw` で、画面では理由を「同時達成または完全同点」と表示する。対応表と計画はこの区別を記録している。[F3 首都判定](../../../formal/f3_economy_turn.qnt#L160) [F3 の領有更新](../../../formal/f3_economy_turn.qnt#L369) [F3 の理由記録](../../../formal/f3_economy_turn.qnt#L415) [F0 の理由](../../../formal/f0_mvp_integrated.qnt#L468) [TS の首都判定](../../../src/core/victory.ts#L23) [画面文言](../../../src/web/messages.ts#L81) [用語集の対応表](../../glossary.md#L131)

### 再監査3の検証実績

保存された M3 形式検証は **50/50 PASS**。レポートと `artifacts/m3-suite/m3-summary.json` の開始・終了時刻、50件の ID・期待結果・終了コード・TLC 集計を照合し、各生ログの終了コードと成否も確認した。内訳は TLC の正常系8件・期待どおりの違反14件・Witness 26件と Apalache の正常系2件。保存 Witness 26本の状態数と SHA-256 はすべてレポートと一致した。今回の独立実行は下記5コマンドの範囲で、Apalache/TLC の50件は保存生ログを検証した。[保存レポート](../reports/m3-verification.md#L5) [保存集計](../../../artifacts/m3-suite/m3-summary.json) [F0 10T 生ログ](../../../artifacts/m3-suite/f0-tlc-ten-turns.log) [W3-06 生ログ](../../../artifacts/m3-suite/f3-witness-W3-06.log)

`git archive e08a94f` をリポジトリ外の一時ディレクトリに展開し、ローカルの `node_modules` と `.tools` をコピーした。Node.js v24.19.0。以下を表の順に、先行コマンドの終了を待って実行した。TS テストの件数はコミット済みフィクスチャと今回生成したトレースでの実行結果。

| コマンド | 独立実行結果 |
|---|---|
| `npm run typecheck` | exit 0。0.6秒。 |
| `npm run quint:check` | exit 0。65.6秒。Quint の型チェック、run テスト、有限シミュレーションが通過。 |
| `npm test` | exit 0。20.7秒。38ファイル・1,045件通過。 |
| `npm run mbt:fresh` | exit 0。26.4秒。156件通過。固定 seed `20261128` と新規 seed `322264096` の各50本、上限40操作。 |
| `npm run build` | exit 0。0.5秒。Vite 8.3.8 のビルドが通過。 |

`git diff --exit-code a41e1f7..HEAD -- formal/ src/` は exit 0、出力なし。作業ツリーの同じパスにも差分なし。`formal/*.qnt` と `formal/witnesses/*.qnt` の全12本の SHA-256 を再計算し、対象コミットの Git blob および生成レポートと12/12一致した。パス順の `<path> <hash>\n` 連結の SHA-256 は `c9e404ff3a71a88b24526e4e5852704c2f5cee83fd52e8a1c159ac9f8210d190`。[モデルのハッシュ一覧](../reports/m3-verification.md#L20)

隔離コピーと元チェックアウトの `tests/regressions/itf/` は `.gitkeep` のみ。一時ディレクトリを除去し、作業ツリーの差分が本報告書1件のみであることを確認した。

---

## 再監査2の記録

### 再監査2の判定

**REQUEST_CHANGES**（再監査2、Blocker 0 / Major 0 / Minor 2 / Question 0）

対象は M3-T04-fix2 の `1301071199fb89521ff530ad0619b174168d20a5`。監査開始時の `main` は `eb8d99c` で、対象との差分は再監査2の指示書だけだった。R01 と R02 は実 Chrome で是正を確認した。S04 は10T 縮約で時相性質が検査する範囲、S05 は保存 W3-06 の終端結果に記述の不一致が残る。ブリーフの未解消指摘の基準を適用し、M3-A01 の承認を保留する。[再監査2指示](M3-A01-reaudit2-brief.md) [是正報告](../tasks/M3-T04-fix2-report.md)

| ID | 再監査2の状態 | 根拠 |
|---|---|---|
| S01 | 解消を維持 | 再監査1の結果を引き継ぐ。今回も対象2件の生ログで Apalache の終了と JVM 不在を経た TLC 起動を確認。 |
| S02 | 解消を維持 | モデルは前回から同一。今回も F0 10T の精算・収穫の時相性質を含む全探索が通過。 |
| S03 | 解消を維持 | 厳格 JSON / ITF の実装に対象差分なし。TS スイートが通過。 |
| S04 | 一部残存（Minor） | P-02・P-09・P-11 の無効条件は訂正済み。P-03 の決着後比較と、時相性質の先着・収穫・台帳の適用範囲に記述差が残る。 |
| S05 | 一部残存（Minor） | F3 の首都陥落と run テストの対応は確認済み。保存 W3-06 は文書が記す `WinnerA` ではなく `Draw`。 |
| S06 | 解消を維持 | 計画の2経路と Quint run テストの通過を確認。 |
| M3-A01-R01 | 解消 | Tab 後の選択・移動・攻撃と、Esc 後のカーソル起点の操作を Chrome で確認。 |
| M3-A01-R02 | 解消 | 2×4 の公開操作で、首都陥落直前の予告抑制と通常手番の予告・回復を Chrome と TS で確認。 |

### S04（Minor）10T 縮約の時相性質の説明が実式と一致しない

生成側の文と生成レポートの147〜152行は一致した。`TRACK_SNAPSHOT = false` で `inTurnStep`、`afterEnd`、`afterStay` が偽になり、対応する含意は空真になる。P-02、P-09、P-11 に関する前回の具体的な誤りは訂正されている。[生成側](../../../scripts/run-m3-quint-suite.mjs#L132) [生成レポート](../reports/m3-verification.md#L147) [ガード](../../../formal/f0_mvp_integrated.qnt#L576)

| 性質 | 写しなしで有効 | 写しなしで無効 | `propF0Transitions` での照合 |
|---|---|---|---|
| P-02 | 枠・MP・行動状態・訪問集合の状態条件 | 位置が変わった生存部隊の手番内再訪禁止 | 再訪や MP の前後差分は照合範囲外。 |
| P-03 | 進行中の未移動生存部隊が自領にいる条件 | 手番内の領有、手番末の領有と `la.captured`、決着後の `tiles == la.preTiles` | 領有の手番内不変と `ownersAfterEnd`、決着後の `tiles` 全体の不変を照合。捕獲記録 `la.captured` は参照しない。 |
| P-04 | 通行回数非負、通行閾値と道路の一致 | 通行増分、道路維持、道路生成記録 | 道路・通行回数の操作ごとの変化は照合範囲外。決着後の `tiles` は凍結。 |
| P-06 | A 進行中は全マス未収穫、収穫済みは領有陸のみ | 手番内の収穫不変、手番末の台帳内訳と収穫ビット | 手番内の不変、同ターンの精算後と次ターンへの繰越時の収穫ビットを照合。 |
| P-07 | 両勢力の資金非負 | 手番内・決着後の資金不変、手番末の台帳・単価区分・対象集合 | 手番内・決着後の資金不変、手番末の手番側の正確な資金差と相手側の不変を照合。台帳自体は参照しない。 |
| P-08 | HP 範囲、生存と位置・地形・所属などの状態条件 | 手番内の HP 非増加、手番末の回復対象・HP 差 | 手番内の HP 非増加は照合。手番末の回復対象・回復量は照合範囲外。 |
| P-09 | 撃破数、VP と現在状態、進行中は首都未陥落、決着結果と各理由の整合 | 手番終了後に経済勝利条件を満たしたまま進行状態に残らない条件 | この経済勝利の即時決着条件は照合範囲外。 |
| P-11 | 決着時の写しと観測13項目の一致、状態に応じたフェーズ・残り枠 | `afterStay` の7項目の事後比較 | 決着後の観測13項目の不変を照合。 |

実式は、先着 `endFirst` を「手番側の生存部隊がいる、手番前の所有者が手番側と異なる未収穫陸」に限定する。安定生産 `endStable` は首都陥落時に空集合となり、それ以外では領有確定後の未収穫自領陸から先着を除く。単価区分は**次状態**の補給接続を使う。さらに `next(turn) == turn` なら A の手番末と**決着した B の手番末**の両方で、既存の収穫ビットと収入を得たマスの和集合を要求する。未決着の B の手番末はターンが進み、全ビットを解除する。上限の B で手番側を維持する節もあり、決着への到達は別の `propF0_P12_EventuallyFinished` が検査する。[P-02〜P-09](../../../formal/f0_mvp_integrated.qnt#L590) [P-11](../../../formal/f0_mvp_integrated.qnt#L777) [精算と時相式](../../../formal/f0_mvp_integrated.qnt#L813)

**再現と修正要件** — 生成側とレポートの「前状態の未収穫の自領への先着」「A 手番終了は収入のあったマスを収穫済み」を上記の式と比較する。先着は領有前が自領という読みを生み、収穫条件は B の決着手番を落としている。生成側で前後の領有条件、次状態の補給、決着した B の精算を明記する。P-03 の `afterStay` が空真になる点を補い、時相式が比較する観測値と、参照しない `la.captured`・精算台帳を明記する。最後に生成レポートを同期する。[生成側](../../../scripts/run-m3-quint-suite.mjs#L136) [生成レポート](../reports/m3-verification.md#L151)

### S05（Minor）保存 W3-06 の勝者の記述が現行 ITF と一致しない

F3 の `capitalWinner` は両方の首都の所有が逆転した入力で `Draw` を返し、`endWith` は首都判定が決着した理由を `CapitalFall` として保持する。通常の初期状態では両首都とも自領で、手番終了は手番側の領有だけを増やす。最初の陥落で即時決着するため、通常の合法な手番終了列から両首都同時陥落には到達しない。用語集の対応表と計画 §3.1 はこの点で実式と合致した。[F3 首都判定](../../../formal/f3_economy_turn.qnt#L159) [F3 手番終了](../../../formal/f3_economy_turn.qnt#L369) [対応表](../../glossary.md#引き分け理由の対応表m3-a01-s05)

`w06` は `Finished`・`VpVictory`・上限ターンを要求し、勝者は限定しない。Quint で、ECO_LINE4 の20手番終了のみで `Draw / VpVictory` になる `tenTurnsVpDrawTest` と `w06Test`、A0 がマス1を獲得して `WinnerA / VpVictory` になる `w06WinTest` を確認した。[F3 の run テスト](../../../formal/f3_economy_turn.qnt#L813) [W3-06 の述語](../../../formal/witnesses/f3_witnesses.qnt#L86) [Witness の run テスト](../../../formal/witnesses/f3_witnesses.qnt#L176)

**再現と修正要件** — `artifacts/m3-witnesses/W3-06.itf.json` の `states[20]` からモジュール修飾名の末尾が `winner` と `victoryReason` の値を読む。保存版と今回の再生成版はどちらも21状態、T10 `Finished / Draw / VpVictory`、資金 A20・B20。SHA-256 は両方とも `f9cdc866fa5175d2da5a00a44c0663f283c3dddc2f941246e711b6b2a401a96f` で生成レポートとも一致した。用語集の記述と計画 §3.1 をこの保存版の結果に合わせ、`WinnerA` は述語を満たす別の run テストの例として記載する。ITF は探索が返した経路なので、特定の勝者を将来の生成結果にも要求しない。[用語集](../../glossary.md#L113) [計画 §3.1](../../m3-supply-economy-plan.md#L54) [生成レポートの実行結果](../reports/m3-verification.md#L77) [SHA-256](../reports/m3-verification.md#L115)

### 実 Chrome と TS の検証記録

Darwin arm64 の Google Chrome 158.0.8127.89 を一時プロファイルでヘッドレス起動し、`1301071` を Vite で本番ビルドして localhost で配信した。Chrome DevTools Protocol から Tab・操作キー・マウスを入力し、実際の DOM フォーカス、カーソル属性、部隊位置、HP、行動枠、ログを照合した。独立シナリオ25件のアサーションが通過した。攻撃後の HP 期待値を先制・反撃の実装値に合わせて監査側のスクリプトだけを訂正し、全シナリオを初期状態から再実行した。

- **R01 選択・移動・攻撃** — 7×7 の初期カーソル3から Tab でマス2をフォーカスし、Enter と Space は両方とも A1 を選んでフォーカスとカーソルを2にそろえた。旧再現の A0 選択 → 右矢印で4 → Tab で5では、両キーともマス5に対する到達不可を表示し、A0 はマス3、行動枠は2のままだった。2×4 では DOM フォーカス6とカーソル3が異なる状態から両キーで A0 を3→6に移動し、移動力と行動枠は2→1。DOM フォーカス5とカーソル1が異なる状態からは両キーで A1 がマス5の B1 を攻撃し、双方 HP2。フォーカスとカーソルはそれぞれ操作先の6または5で一致した。[DOM 配線](../../../src/web/main.ts#L107) [操作分岐](../../../src/web/controller.ts#L208)
- **R01 方向キー・Esc** — 7×7 で Tab 後のフォーカス17、カーソル3から矢印4種・WASD・QEZC の全12キーを個別に試した。上・下・左・右はそれぞれ9・23・16・18、Q・E・Z・C は9・10・23・24で、再描画後のフォーカスとカーソルは一致。カーソル17から Tab で18をフォーカスして Esc を押すと `BODY` に移り、同じ12キーは保持された17から同じ地点に移動して盤面へフォーカスを戻した。カーソル3を保持して Esc を押した後は Enter / Space でマス3の A0 を再選択できた。[フォーカス復元](../../../src/web/focus.ts#L32) [単体テスト](../../../tests/unit/web-controller.test.ts#L412)
- **R01 DOM 境界** — 一時的にフォーカス可能にした SVG の `text` 子要素から親のマス2を解決した。通常のマス上の Space は `isTrusted=true`、`defaultPrevented=true`、`scrollY=0→0`。一時的に属性を書き換えた確認では、空文字を `0` に変換し、小数・負数・`NaN` は無効なカーソル値を作って盤面フォーカス復元も失敗した。実装は `Number` の前後で妥当性を検査せず、単体テストもこの境界を覆わない。現行レンダラは盤面の整数 ID だけを出力するため、これは正常画面の再発と区別する。[ID 抽出](../../../src/web/focus.ts#L18) [SVG の属性](../../../src/web/board.ts#L248)
- **R02 判定順** — UI は手番側の生存部隊が滞在する陸マスの所有だけを書き換えて `evaluateCapitalFall` に渡す。この所有写像は resolver の①の結果と同じで、②は補給集合を計算する。③は所有だけを参照して決着を判定し、決着時は④生産・⑤回復へ進まない。首都陥落の判定入力と早期終了条件が一致した。[UI の予告](../../../src/web/board.ts#L137) [領有確定](../../../src/core/resolver.ts#L243) [手番終了](../../../src/core/resolver.ts#L328) [首都判定](../../../src/core/victory.ts#L23)
- **R02 旧再現と対照ケース** — 2×4 の初期状態から T1 A は A1 で5を攻撃し、A0 を6へ移動、5を攻撃して終了。T1 B は B0 で5を攻撃して終了。T2 A は A1 を1に移動して終了し、T2 B は B0 で1を攻撃して終了。T3 A でマス5の接続済み A0（HP3）は `回復+1` と `手番末に回復予定（HP+1）` を表示し、そのまま終えると回復イベントと HP4 を確認。対して A1 が B 首都4を撃破進入して `終領→A` が出た場合、マス5の文字と `aria-label` の両方から回復予告が消失し、終了後は `WinnerA / CapitalFall`、A0 は HP3、安定生産と自動回復は発生しなかった。Chrome の公開 UI 操作のほか、独立した TS スクリプトで同じ公開コマンド列・描画・イベントを確認し、追加の `capitalFallNoHealTest` も通過した。[描画の単体テスト](../../../tests/unit/web-board.test.ts#L265)

### 完了コマンド・形式検証・作業ツリー

`git archive 1301071` をリポジトリ外に展開し、プロジェクトの依存と形式検証ツールをコピーした。Node.js 24.19.0、Quint 0.34.0、Temurin 21、Apalache 0.62.4。必須5コマンドは表の順に終了を待って実行した。

| コマンド | 結果 |
|---|---|
| `npm run typecheck` | exit 0、1秒。 |
| `npm run quint:check` | exit 0、65秒。型、run テスト、有限シミュレーションを完了。 |
| `npm test` | exit 0、20秒。38ファイル、1,045件。 |
| `npm run mbt:fresh` | exit 0、26秒。156件、固定 seed `20261128` と新規 seed `857835838` の各50本、上限40操作。 |
| `npm run build` | exit 0、Vite ビルド229 ms。実 Chrome でこのビルドを使用。 |

- 保存 Witness 26本は生成レポートと状態数・SHA-256 が全件一致した。それらを隔離コピーに置いて Vitest を再実行すると全体1,061件、同じ新規シードの MBT 164件が通過した。保存成果物を持たない実行との差は、全体では F1 生成8本と F0 生成8本、MBT では F0 生成8本。[生成成果物の読み込み](../../../tests/mbt/witness-set.ts) [F1 Witness テスト](../../../tests/unit/f1-turn-witness.test.ts#L529) [F0 MBT](../../../tests/mbt/f0-conformance.test.ts#L139)
- 続けて `node scripts/run-m3-quint-suite.mjs f3-witness-W3-06 f0-tlc-ten-turns` を起動し、2/2件が期待どおり（ランナー exit 0）。両生ログで、Quint による変換後に Apalache へ SIGTERM を送り、子プロセスの `close` をそれぞれ473 ms・485 ms待ち、JVM の不在確認後に TLC を起動したことを確認した。今回の Apalache は変換に使用した。保存スイート全体50件のうち今回の独立再実行は表の2件。[ランナー](../../../scripts/run-m3-quint-suite.mjs) [検査設定](../../../scripts/m3-checks.mjs#L113)
- `formal/*.qnt` と `formal/witnesses/*.qnt` の12本を元のチェックアウトと隔離コピーの両方でハッシュし、生成レポートと12/12一致。パス順の `<path> <hash>\n` 連結の SHA-256 は `c9e404ff3a71a88b24526e4e5852704c2f5cee83fd52e8a1c159ac9f8210d190`。対象コミットの親との差分でも `formal/` に変更はなかった。[12本の SHA-256](../reports/m3-verification.md#モデルの-sha-256formal-以下の全-qnt)

| TLC の独立再実行 | 終了コード | 所要 | generated | distinct | 深さ | 残り |
|---|---:|---:|---:|---:|---:|---:|
| F3 W3-06 | 12（期待どおりの反例、独立チェッカー受理） | 8.483秒 | 128,250 | 100,648 | 23 | 28,070 |
| F0 10T 縮約 | 0（エラーなし） | 7.860秒 | 20,807 | 14,579 | 35 | 0 |

監査開始時と報告書の編集直前の元チェックアウトはクリーンで、両ツリーの `tests/regressions/itf/` は `.gitkeep` のみ。Chrome のプロファイル、検証スクリプト、ビルド、検証出力は隔離コピーごと除去した。報告書の更新が今回の作業ツリー差分1件。実 Chrome の操作検証はヘッドレス DOM の範囲で、端末別の表示と支援技術による読み上げは今回の検証範囲外。

---

## 再監査1までの記録

### 再監査1の判定

**REQUEST_CHANGES** — Blocker 0 / Major 1 / Minor 3 / Question 0

対象は `main` の `75e77a0e9a317f4a9720d9cee637cf9e4d5818ac` と、その直前の修正 `b2eb3103cc778ea7f2e389238fdee68c8951fa3e`。Pass 1 の必須指摘 S01〜S03 は、M3 の標準検証経路で解消を確認した。Pass 2 のキーボード評価は実ブラウザの再現結果で更新する。7×7 盤面でフォーカスしたマスと別のマスが Enter / Space で操作され、実際に部隊の移動と行動枠消費が起きるため、M3-07 の監査ゲートは保留する。[初回監査指示](M3-A01-audit-brief.md) [再監査指示](M3-A01-reaudit1-brief.md) [Pass 1](M3-A01-sol-report.md) [Pass 2](M3-A01-luna-report.md) [修正報告](../tasks/M3-T04-fix1-report.md)

適用基準は、逐次ターン・odd-r ヘクスを採用した決定ログ §6 と、補給・経済・VP の優先順位と範囲を確定した §7。v0.3 草案、未確定論点、M3 計画と照合し、M3-08 を W2-03 の現行定義に適用した。[決定ログ](../../decisions/decision-log.md#L108) [v0.3 草案](../../spec/game-design-v0.3-draft.md) [未確定論点](../../decisions/open-questions.md) [M3 計画](../../m3-supply-economy-plan.md)

### 必須指摘一覧

#### M3-A01-R01（Major）Tab でフォーカスしたマスに Enter / Space が作用しない

- **再現** — ビルド済みアプリを Chrome 158.0.8127.89 のヘッドレス環境で開き、`grid7x7_hex` を選ぶ。マス1から実際の Tab キーイベントでマス2に移る。DOM フォーカスは2、盤面カーソルは3、フォーカス要素の読み上げラベルは「マス2…A1がいる」。Enter を押すと A1（マス2）を選ぶはずの操作で A0（マス3）が選ばれ、フォーカスも3へ移る。Esc で解除して同じ状態を作り、Space でも同じ誤選択を確認した。
- **影響** — A0 選択後に右矢印でカーソルを4へ移し、Tab で5をフォーカスして Enter を押すと、A0 は3から4へ移動し、移動力と行動枠がともに2から1へ減った。Tab で移った先とゲーム操作の対象が食い違い、確定した移動を取り消す入力はない。CSS がマスのフォーカス枠を消すため、この食い違いも視認しにくい。
- **原因と最小修正** — 各 SVG マスは `role="button"` と `tabindex="0"` を持つ。クリックは `tileOf(event.target)` を解決するが、キー処理は対象要素のタグ名だけを渡し、`Activate` は `state.cursorTile` を使う。フォーカス中のマスをキー処理へ渡し、Enter / Space と方向キーの起点を実際のフォーカスと一致させる。盤面フォーカスがない場合は既存のカーソル操作を使う。実 DOM を使い、Tab 後の Enter / Space、移動対象、Esc 後の再操作を確認する。[SVG マス](../../../src/web/board.ts#L218) [DOM 配線](../../../src/web/main.ts#L95) [キー処理](../../../src/web/controller.ts#L197)

#### 改善指摘

- **S04（Minor、一部残存）** — F2 の P-05 カット版と距離版の実行範囲、sea の4部隊、F0 MBT と W0-01〜07 の1手番1〜5操作・1ターン2〜10操作は訂正済み。10T 縮約について、P-09 で無効になるのは `afterEnd and status == Playing` が前提の「手番末で経済勝利条件を満たしたまま進行しない」条件。決着時の VP 内訳と現状態の照合は有効で、`propF0Transitions` に経済決着条件の代替はない。P-02 の写し比較も、直接には手番内の再訪禁止を検査する。P-11 の `afterStay` 部分は縮約時に無効になり、凍結は残りの不変条件と時相式で照合する。生成側と報告側の対応をそろえる。[F0 の性質](../../../formal/f0_mvp_integrated.qnt#L595) [勝敗・凍結](../../../formal/f0_mvp_integrated.qnt#L729) [時相式](../../../formal/f0_mvp_integrated.qnt#L847) [生成側](../../../scripts/run-m3-quint-suite.mjs#L129) [生成レポート](../reports/m3-verification.md#制約未検証の範囲)
- **S05（Minor、一部残存）** — 同時経済勝利と VP 同点の理由対応は追加済み。表の「F3 は首都陥落を持たない」は `capitalWinner` と `endWith` の定義に反する。F3 は首都陥落経路を持ち、両首都陥落を与えると純粋判定は `Draw` を返す。経路を記録する `endWith` 上の理由は `CapitalFall`。この入力を通常の単一勢力による手番終了から到達させた証拠はない。また W3-06 は勝者ありの VP 決着も満たす述語で、現行保存 ITF は `WinnerA/VpVictory`。完全同点の例は F3 の `tenTurnsVpDrawTest` または Witness モジュールの `w06Test` と記すと再現できる。[対応表](../../glossary.md#引き分け理由の対応表m3-a01-s05) [F3 首都判定](../../../formal/f3_economy_turn.qnt#L159) [精算と理由](../../../formal/f3_economy_turn.qnt#L384) [W3-06 の正例](../../../formal/witnesses/f3_witnesses.qnt#L176)

- **M3-A01-R02（Minor）首都陥落が確定する手番にも自動回復予定を表示する。** 2×4 の既定状態から公開コマンドで再現した。T1 A は A1 で5を攻撃、A0 を6に移動して5を攻撃し終了。T1 B は B0 で5を攻撃し終了。T2 A は A1 を1に移動して終了し、T2 B は B0 で1を攻撃して終了。T3 A は A1 で B 首都4を攻撃して撃破進入する。この時点で接続済みのマス5にいる A0（HP3）の表示・`aria-label` は「手番末に回復予定（HP+1）」。実際の手番終了は `CapitalFall` で決着し、A0 の HP は3のまま、`UnitAutoHealed` は発行されない。予告の判定にも首都陥落時の短絡を反映し、この手順を表示テストで照合する。[M3 UI 要件](../tasks/M3-T04-web-m3-ui.md#L27) [回復表示](../../../src/web/board.ts#L155) [首都陥落による早期終了](../../../src/core/resolver.ts#L337)

#### Pass 1・Pass 2・Reaudit1 の解消確認

| 項目 | 前段の判定 | Reaudit1 の結論 |
|---|---|---|
| S01 JVM 分離 | Pass 1 Major | **解消**。M3 統合・F2・F3 は共通セッション。自前 Apalache で変換し、SIGTERM、子の `close`、JVM 不在の順に通ってから TLC を直起動する。同じ main の後続 Witness は停止確認済みの変換を再利用し、毎回 TLC 起動前にも不在を確認する。 |
| S02 精算の形式性質 | Pass 1 Major | **解消**。F0 主設定の P-06 は同ターン内に先着・接続生産・飛び地生産をすべて収穫済みにすることを要求する。F0 10T と F3 は写しや台帳に依存せず、手番終了前後の所有・資金・収穫の差を照合する。安定生産の単価区分には手番終了後の補給集合を使用する。捨てられる B 手番末の精算を含め、元の3変異を対応する性質がすべて拒否した。 |
| S03 生 JSON | Pass 1 Major | **解消**。TLC JSON の変換前、4系統の Witness と TS MBT のテキスト入口で、オブジェクトごとにデコード後のキーを比較する。状態0・トップレベル・入れ子・エスケープ同値を拒否し、文字列値内の疑似 JSON を受理した。 |
| S04 検査範囲の表記 | Pass 1 Minor | **一部残存**。部隊数・ステップ換算・F2 P-05 の実行範囲は合致。10T 縮約の説明に上記のずれが残る。 |
| S05 Draw 対応 | Pass 1 Minor | **一部残存**。経済勝利と VP 同点での F3 / F0 / TS の対応は合致。F3 の首都陥落と W3-06 の例示に上記の修正が必要。 |
| S06 W2-03 再接続 | Pass 1 Question | **解消**。M3-08 と計画 §3.1 が元の遮断マス奪還と別ルート新規領有の双方を明記。両 run テストと退去だけの負例が通った。 |
| Pass 2 項目5〜10 | PASS | **項目8を更新**。設定・純粋境界・鏡映・M3 スコープ・表示・主要な文言と再現性を再確認。キーボードの実 DOM 配線に R01、回復の表示条件に R02 がある。項目9・10の記述差分は S05・S04 のとおり。 |

### 質問/ADR候補

未決の質問は0件。W2-03 について、別ルートの正例は遮断マス2を B 領に保ち、A が5を領有して A 領1を再接続する。奪還の正例は、B1 が2から5へ退いても2が B 領の間は A 領1が切れたままで、A1 が2を取り返した手番末に1が2経由で再接続する。2種類の到達確認は、それぞれ `w03Test` と `w03ReclaimBlockerTest` が担う。退去だけで接続が回復する場合は W2-03 の領有取得条件を満たさない。[M3-08](../../decisions/decision-log.md#L108) [計画 §3.1](../../m3-supply-economy-plan.md#31-補足m3-a01-監査対応) [Quint 正例・負例](../../../formal/witnesses/f2_witnesses.qnt#L105)

### 検証ログサマリー

#### 一次ソースと再現性

- `git archive HEAD` をリポジトリ外に展開し、ローカルの依存とツールを別コピーに配置した。Darwin arm64 / Node 24.19.0 / Quint 0.34.0 / Temurin 21 / Apalache 0.62.4。指定の5コマンドはソース無改変の隔離コピーで記載順に実行し、すべて exit 0。
- `formal/` の全12件を確認した。F1 の型・ランテスト・状態機械・Witness の4件、smoke と poc の2件、F2/F3/F0 のモデル・Witness の6件。元ツリーと実行コピーで SHA-256 を算出し、保存レポートと各12/12件一致。パスでソートした `<path> <hash>\n` の連結をハッシュした照合値は `c9e404ff3a71a88b24526e4e5852704c2f5cee83fd52e8a1c159ac9f8210d190`。
- 保存された M3 スイートの50/50件は、レポート各行と実行集計、元ツリーに既存の生ログ50本を照合した。TLC 全探索8、Apalache 有界2、TLC 負例14（exit 12が12件、13が2件）、Witness 26（exit 12と独立チェッカー受理）。独立再実行の範囲は次節に記録した。[保存レポート](../reports/m3-verification.md) [M3 検査一覧](../../../scripts/m3-checks.mjs)

| 再実行コマンド | 結果 |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm run quint:check` | exit 0。W2-03 の2経路、W3-06 の同点・勝者あり双方の run テストを含む。 |
| `npm test` | exit 0、38ファイル・1,040件。 |
| `npm run mbt:fresh` | exit 0、156件。固定 seed `20261128` と新規 seed `1407997827` それぞれ50本・40操作。 |
| `npm run build` | exit 0、Vite の本番ビルドを Chrome の確認に使用。 |

#### 形式モデル・JVM・S02 の再実行

- F2 は実進入履歴から道路閾値2を照合し、閉包で到達漏れ、非首都部分集合のカットで余分な孤立成分を排除する。P-04 の独立履歴との直接比較は閾値到達であり、閾値未満の進入回数の数値一致には及ばない。F3 は木7マスと直線4マスの経路表で補給を定義する。各辺と首都から独自の BFS で経路集合を構成し、両勢力の22件が表と一致した。F3 はさらに先着と安定生産、回復、決着、`weakFair` 下の終了を検査する。F0 は2×4の BFS と Warshall 閉包を照合し、F1 の逐次操作と F2/F3 の規則を統合する。[F2 性質](../../../formal/f2_road_supply.qnt#L375) [F3 経路表・決着](../../../formal/f3_economy_turn.qnt#L73) [F0 P-05](../../../formal/f0_mvp_integrated.qnt#L647)
- `formal-jvm.mjs` と `formal-checks.mjs` の直列経路を確認した。TLA+ の `q_init/q_step` に対し、通常の不変条件は `q_inv`、時相は `PROPERTY q_temporalProps`、Witness は名前付きの否定不変条件を指定する。テストは引数、停止・不在・起動の順、残留時の拒否、変換の再利用、サーバー出力の判定を照合し、SIGTERM 後に遅延終了する疑似子プロセスが消えるまで待つ。今回の形式実行は1本ずつ完了を待ち、監査側に tail 監視や反復プロセス照会を置いていない。[JVM セッション](../../../scripts/formal-jvm.mjs#L243) [共有ランナー](../../../scripts/formal-checks.mjs#L204) [ランナー単体テスト](../../../tests/unit/m3-quint-suite.test.ts)
- `node scripts/run-m3-quint-suite.mjs f1-apalache f2-tlc-land f2-tlc-neg f2-w f3- f0-` は **36/36件が期待どおり、exit 0**。F1 1、F2 8、F3 12、F0 15。TLC 全探索5と Apalache 有界2は exit 0、TLC 負例11は exit 12が9件と13が2件、Witness 18は exit 12と独立チェッカー受理。F1 と F3 のサーバー生ログで `The outcome is: NoError` と深さ2・3、F3 と F0 の停留負例で `Temporal property … was violated` を確認した。TLC を起動した34件すべてで JVM 不在確認が先にあり、変換共有12件を除く22件は同じログ内で `close` が先にある。再実行は約13分20秒。続けて `node scripts/run-f2-checks.mjs f2-witness-W2-03` と `node scripts/run-f3-checks.mjs f3-tlc-neg-stall` もこの順に実行し、各1/1・ランナー exit 0。どちらも単体の生ログで停止と不在確認を経た TLC 起動を確認した。
- 再実行した5件の TLC 全探索は、保存ログと生成数・distinct が一致し、すべてキュー残り0。F0 10T 縮約は約10.5秒。F1 の TLC と Witness 13件および F2 sea の全探索1件は、保存ログの照合と `quint:check` の型検査・該当 run・シミュレーションの範囲で確認した。F2 sea の負例と W2-04 は再実行した。

| TLC 全探索の再実行 | generated | distinct | 深さ | キュー残り |
|---|---:|---:|---:|---:|
| F2 land | 504,979 | 240,322 | 27 | 0 |
| F3 主設定 | 41,701 | 23,413 | 25 | 0 |
| F3 10T | 1,071,475 | 682,861 | 47 | 0 |
| F0 主設定 | 3,220,738 | 2,034,997 | 22 | 0 |
| F0 10T | 20,807 | 14,579 | 35 | 0 |

`node scripts/m3-s02-mutations.mjs` は隔離した `formal/` に各変異を適用し、**6/6件が期待どおり**。時相違反の生ログと終了コードを確認した。F0 10T の正常呼び出しは `endWith(false, false)`。変異 M3 は第1引数を `not(TRACK_SNAPSHOT)` にして縮約時だけ収穫済みを無視する。[S02 変異スクリプト](../../../scripts/m3-s02-mutations.mjs) [F0 P-06](../../../formal/f0_mvp_integrated.qnt#L664) [F0 精算時相](../../../formal/f0_mvp_integrated.qnt#L822) [F3 精算時相](../../../formal/f3_economy_turn.qnt#L585)

| 破壊した処理 | 検査 | 実測 |
|---|---|---|
| M1 F0 主設定の `ts2 = ts1` | `invF0_P06_FirstArrivalOnce` / `propF0Transitions` | 拒否 12 / 13。distinct 35 / 37。 |
| M2 F3 主設定の B 手番繰越で資金と次ターン基準額に各 +1 | `allInvariants` / `propP11P12_Transitions` | 旧検査範囲は通過 0（distinct 23,293、残り0）、時相検査は拒否 13（distinct 44）。 |
| M3 F0 10T 縮約で先着と安定生産を二重取り | `allInvariants` / `propF0Transitions` | 旧検査範囲は通過 0（distinct 14,242、残り0）、時相検査は拒否 13（distinct 24）。 |

#### 生 Witness・MBT・TS の再照合

- 保存済み M3 Witness 18本の SHA-256 は保存レポートと18/18一致。F1 の固定8本も含め、各系統の独立 JS チェッカーは状態0と全遷移を検査し、正常26本と擬似重複文字列を加えた26本を受理した。標準 `JSON.parse` で元に戻ってしまう生入力を各5種（ルート、状態0の turn、入れ子、状態0のエスケープ同値、入れ子のエスケープ同値）作り、130/130件を重複で拒否。型違い、重複 `#map`、不正整数、未知タグ、重複 `#set`、初期状態と次状態の逸脱は適用できた176/176件を拒否した。F0 の MBT 入口でも同じ重複40/40件を拒否し、正常と疑似重複の16/16件を全状態照合した。[厳格 JSON と ITF](../../../scripts/itf-strict.mjs#L133) [TLC 変換入口](../../../scripts/tlc-trace-to-itf.mjs#L436) [MBT 入口](../../../tests/mbt/replay-runner.ts#L101)
- 再生成した TLC JSON 18本をスイートの外から再変換し、生成 ITF と全18本がバイト一致した。各 JSON にルート、状態0の turn、エスケープ同値の重複を別々に注入し、54/54件を変換前に拒否した。保存時の ITF と再生成 ITF は15/18本が一致し、W2-01（9→9状態）、W2-04（9→8状態）、W3-06（22→21状態）は別の合法経路。W3-06 の再生成版は資金20対20で `Draw/VpVictory`。F0 は生成8本すべてを TS で初期状態から終端まで照合し、固定フィクスチャとも全8本が一致した。生成版を置いた状態で `F0_FRESH=1 vitest run tests/mbt/f0-conformance.test.ts` を再実行し、164/164件が通過した。
- 補助変数の74組を別々に改変しても Witness の事象判定はすべて変わらなかった。削除では F2/F3 の50組は事象判定を保持し、F0 の24組は変数集合の検査で拒否した。F0 の TS リプレイは別の契約を持ち、W0-01 で `lastAction.firstArrival` を空にするとステップ2の要約差分、`preTreasury.A` を9にすると遷移前の写しの差分で停止した。固定と新規生成の実エンジン照合は初期状態から13観測項目と14項目のイベント要約を比較する。モデルと TS は全部隊・全タイルを保持する。インスタンスの明示上書きはターン上限と経済勝利の2閾値。[F0 独立チェッカー](../../../scripts/f0-mvp-witness.mjs#L632) [状態射影](../../../tests/mbt/state-projection.ts#L255) [リプレイ](../../../tests/mbt/replay-runner.ts#L330)
- TS コアは手番末の8段階、移動・戦闘直後の補給再計算、先制・反撃双方の撃破加算、決着後コマンド拒否をソースで照合した。VP は合計、接続数、所持資金の順で比較し、完全同点では `Draw`。F3 の経済 Draw は W3-05、VP Draw は20回の終了テストで確認した。隔離コピーに追加した3つの run テストでも、F3 の両首都陥落の純粋判定、F3 の20手番終了時の `Draw/VpVictory`、F0 の20手番終了時の `Draw/DrawResult` を確認した。 [手番終了](../../../src/core/resolver.ts#L328) [経済](../../../src/core/economy.ts) [補給](../../../src/core/supply.ts) [勝敗](../../../src/core/victory.ts#L90) [拒否](../../../src/core/validation.ts#L68)
- 隔離コピーで Pass 1 の C01〜C19 に対応する実ソース変異を1件ずつ再構成した。基準の core 単体233・property 35・実エンジン MBT 111件（固定50、新規50、Witness 8、別経路3）は全件成功。検出率は単体19/19、property 13/19、MBT 16/19、和集合19/19。下表は失敗したアサーション数。コアは `vitest run tests/unit/core-*.test.ts`、MBT は `F0_FRESH=1 vitest run tests/mbt/f0-conformance.test.ts -t "mbtConformanceTest|witnessConformanceTest"` を使った。Pass 1 とは新規シードと変異の書き方が一部異なる。

| ID | 変異 | 単体 | property | MBT |
|---|---|---:|---:|---:|
| C01 | 移動時に即時領有 | 15 | 6 | 102 |
| C02 | 道路閾値を1増加 | 6 | 5 | 23 |
| C03 | 敵部隊遮断を無視 | 10 | 2 | 47 |
| C04 | 移動後の補給再計算なし | 2 | 4 | 19 |
| C05 | 戦闘後の補給再計算なし | 2 | 3 | 34 |
| C06 | 領有後の補給再計算なし | 5 | 5 | 100 |
| C07 | 収穫済みでも先着 | 3 | 3 | 27 |
| C08 | 収穫済みでも安定生産 | 9 | 6 | 100 |
| C09 | B 手番末で収穫を解除しない | 5 | 0 | 96 |
| C10 | 飛び地に接続単価 | 4 | 0 | 3 |
| C11 | 飛び地でも回復 | 3 | 0 | 1 |
| C12 | 回復上限なし | 2 | 3 | 0 |
| C13 | 首都陥落後も安定生産 | 3 | 0 | 6 |
| C14 | 経済勝利を無効化 | 8 | 1 | 31 |
| C15 | VP に所持資金を含めない | 12 | 0 | 107 |
| C16 | VP 決着を1ターン遅延 | 30 | 14 | 70 |
| C17 | 決着後の共通コマンド拒否を解除 | 6 | 5 | 102 |
| C18 | 手番終了イベントを精算前に発行 | 9 | 0 | 0 |
| C19 | 安定生産イベントの合計額に +1 | 8 | 6 | 0 |

#### Pass 2 の再照合

- `RuleConfig` の既存8項目と M3 の11項目を仕様と照合し、既定値、検証、凍結、利用箇所、設定変更テストを確認した。コア10ファイルの純粋境界を確認し、M4+ の機能混入は見つからなかった。[設定](../../../src/core/ruleset.ts) [純粋境界テスト](../../../tests/unit/core-purity.test.ts) [M3 スコープ](../../m3-supply-economy-plan.md#1-m3-スコープ境界)
- 監査側で写像 `(r,c) → (6-r,c)` を再構成し、7×7 の全49マス・120無向辺の隣接集合、地形、A/B 首都（3 ↔ 45）、初期所有と4部隊の配置を照合した。陸38マスに対する各起点の到達集合は鏡映と可換で、陸回廊21・27を片方ずつ除いても首都間は到達できた。[7×7 定義](../../../src/core/map-graph.ts#L252)
- 4盤面の `viewBox` と CSS を確認。Chrome で盤面を切り替え、タイル8・9・20・49個と両勢力 HUD を確認した。接続・飛び地・今ターン収穫・道路・航路・回復予定の文字・記号・線種と `aria-label` をソース・描画テストで照合した。HUD は両勢力の資金、接続/飛び地数、経済勝利進捗、撃破数、VP 内訳を表示する。矢印/WASD/QEZC の方向選択はテストで確認し、Chrome では右矢印、Esc の BODY へのフォーカス解放、20手番終了後の Draw と操作ロックを確認した。Enter / Space の Tab 後の経路で R01 を再現した。M3 の追加3イベント、勝敗理由、拒否文言14種の網羅はメッセージ実装とテストで照合した。[画面](../../../index.html#L22) [盤面と HUD](../../../src/web/board.ts) [キー処理](../../../src/web/keyboard.ts) [メッセージ](../../../src/web/messages.ts) [用語集](../../glossary.md)

### 未検証範囲とM4へのリスク

- F0 は主設定が4部隊・2T、10T 縮約が A0 のみ操作・写しなし・通行回数上限2。全4部隊の10T探索、海解禁 F0、7×7 の形式モデルと TS の全挙動の等価性は未検証。W0-08 は A0/B0 設定の10Tの一経路。F2 の距離版 P-05 併用全探索は保存済みの過去検証の範囲で、今回は run・型・有限サンプルで確認。F2/F0 の有界 SMT と TLC のデッドロック検査は構成上の対象外。F3 の Apalache 深さ3は3操作。F3 単体の決着後凍結の観測項目には接続集合が含まれず、全13項目の凍結照合は F0 が担う。複数 worker の Witness は同じ事象へ至る別経路を返し得るため、状態数を最短長の証明には使わない。
- S01 の確証範囲は M3 統合と F2/F3 専用ランナーを単独で起動する経路。旧 `formal:tlc` / `check:toolchain` は Quint 内蔵 TLC バックエンドを呼ぶ。旧 `quint:verify:v3` は停止待機を共有せず、独自の待機で SIGKILL の後の `close` 待ちや TLC 直前の不在確認を持たない。これらの旧経路と Linux の既存プロセス用の停止分岐は今回実行していない。別プロセスから複数ランナーを同時起動した場合も検証範囲外。[旧 npm 経路](../../../package.json) [旧 v3 ランナー](../../../scripts/run-v3-quint-suite.mjs#L610) [外部プロセス停止](../../../scripts/formal-jvm.mjs#L114)
- MBT のイベント比較は要約の契約に限る。C18 のイベント順と C19 の安定生産イベント金額は MBT を通過し、単体層が検出した。M4 で資金支出を導入するときは、B 手番末のリセットをまたぐ資金等式に収入・支出の両方を含める必要がある。
- ブラウザ確認は隔離した macOS Chrome ヘッドレスの DOM・キーイベントの範囲。端末別の表示確認、支援技術での読み上げ、対人プレイ評価は未実施。

起点の作業ツリーはクリーン。検証出力と破壊用コピーはリポジトリ外に置いた。終了時の作業ツリー差分は本報告書1件のみとし、`tests/regressions/itf/` は `.gitkeep` のみを確認した。
