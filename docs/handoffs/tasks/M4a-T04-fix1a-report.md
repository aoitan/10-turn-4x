# M4a-T04-fix1a 実施報告（M4a-A01 指摘 S03・S05・S06 の是正）

- 指示書: docs/handoffs/tasks/M4a-T04-fix1a.md
- 実施者: Claude Code（Opus 5.5）
- 結果: S03（Major）・S06（Minor）・S05（Minor）を是正した。M4a スイートは 23/23 が期待どおり。OS の TMPDIR に新しい SANY* は残っていない。完了条件の検査はすべて exit 0。

## 1. S03: 致死反撃で攻撃側が生き残る誤遷移

### Red（修正前のモデルで見逃すことの確認）

- formal/f4_domestic_combat.qnt に、負例用の attackWithFlags(id, target, crit, critOnCounter, surviveLethalCounter) を追加した。surviveLethalCounter = true では、攻撃側を消滅させず HP を下限1で残し、撃破数も増やさない。この遷移を使う MeleeAttackSurviveLethalCounter と stepSurviveLethalCounter も追加した。
- 既存の attackWith(id, target, crit, critOnCounter) は attackWithFlags(..., false) の別名として残した。Witness と f4_combat_mbt の呼び出しは変えていない。
- 修正前の P4-08 で次の結果を確認した。
  - run テスト surviveLethalCounterIsRejectedTest は f4_mbt と f4_two_turns の両方で QNT508（失敗）。
  - TLC の負例 f4-tlc-neg-survive-counter-p08 は exit 0（pass、NG）。生成 118,752、distinct 77,679、待ち0、深さ14 で、監査の再現値と一致した。

### Green（修正内容）

- invF4_P08_HpAndCombat に条件を追加した。TRACK_SNAPSHOT かつ近接攻撃の要約で、not(la.killed) and a.hp <= ATK のとき、攻撃側は次の状態でなければならない。
  - hp == 0
  - pos == OFF_BOARD
  - stationedAtTurnStart == OFF_BOARD
  - not(newlyRecruited)
- 撃破数の +1 は、既存の P4-09（盤上に出て倒された相手部隊の数との一致）が照合する。
- propF4Transitions には、手番中のステップの条件として ownHpAfterCounterOk を追加した。生存し続ける手番側の部隊は、HP が不変か、反撃 ATK だけ減って1以上残る必要がある。生の前後状態だけで判定し、要約は使わない。
- 修正後の結果は次のとおり。
  - f4-tlc-neg-survive-counter-p08 は exit 12（P4-08 違反、深さ9）。
  - スイート外の臨時検査では、同じ壊れた遷移を f4_two_turns で propF4Transitions だけを指定して実行し、exit 13（時相違反、深さ8）だった。
  - f4_main（1T）では、変異後も生成 144,978・distinct 85,116 の全探索が通過した。通常と同じ状態数なので、変異は1T では一度も働いていない。1T では致死反撃の局面に届かないため、負例は f4_two_turns に置いた。
- 全探索4本の状態数は修正前と同じだった（f4_main 144,978 / 85,116、f4_two_turns 118,861 / 77,769、f4_recruit 70,963 / 33,751、f4_ten_turns 23 / 22）。強化した条件で正しい遷移を落としていない。

### 独立 JS チェッカー

- scripts/f4-domestic-witness.mjs の後続生成は、最初から致死反撃で攻撃側を消滅させる実装だった。そのため、追加した偽造拒否テストは最初から通過した。チェッカー本体は変更していない。

## 2. S06: Apalache の一時ディレクトリが OS の TMPDIR に残る

- 事前に実測した。apalache-mc の mktemp -d -t SANYXXXXXXXXXX は、macOS では TMPDIR を別の場所に設定して渡しても、OS 標準の一時領域にディレクトリを作った。したがって、指示書の案（env の TMPDIR をセッション管理下にする）だけでは解消しない。
  - 修正前のスイートで1件実行すると、SANY* が1つ増えることも確認した。
- 修正内容（scripts/formal-jvm.mjs・scripts/formal-checks.mjs）:
  - apalacheServerJavaArgs を追加した。apalache-mc 0.62.4 の exec 行と同じ並びで JVM 引数を組み立てる（互換オプションの確認、JVM_ARGS に -Xmx がなければ -Xmx4096m、G1 の既定）。そのうえで java.io.tmpdir だけをセッション管理下のディレクトリにする。
  - realJvmDeps は apalache-mc を経由せず、この引数で java を直接起動する。サーバーの起動コマンドは生ログに残る。
  - runWithSessionTmp を追加した。親ディレクトリの下に tmp と tmp/os-tmp を作り、子プロセスの TMPDIR を os-tmp にする。終了時は成功・失敗を問わず、残った Apalache JVM の確認と停止（checkStaleJava）を行ってから tmp ごと削除する。
  - runChecksSerially はこの関数を使う。M3・F2・F3・M4a の各ランナーに同じ修正が効く。
- 確認結果:
  - 全件スイートの前後で OS の TMPDIR の SANY* は 1,118 件のまま変わらず、新規は0件だった。
  - リポジトリ直下に .tmp-* は残っていない。
  - スイート終了後に Apalache と TLC の JVM は0件だった。
- 作業中の確認で増えた SANY* は合計10件あった。S06 修正前の TLC 実行で5件、mktemp の挙動の確認と修正途中の単体テストで5件である。すべて空であることを確かめてから削除した。それ以前からあった 1,118 件には触れていない。

## 3. S05: 記述と実行条件の不一致

- formal/f4_domestic_combat.qnt の f4_ten_turns の注記を訂正した。
  - 10T の盤上操作を伴う遷移は、現行 F4 の TLC・シミュレーション・MBT のいずれでも検査していない未検証範囲だと明記した。
  - 根拠として、f4_mbt は MAX_TURNS = 2、f4_combat_mbt は 3、Witness の最長は 4 であることを書いた。
  - TRACK_SNAPSHOT = false で非活性になる項目に、P4-09 の経済勝利の分岐を追記した。
- tests/mbt/models/f4_combat_mbt.qnt の idleStep の注記を、MAX_TURNS = 3 に合わせて「3T の B 手番末に同点 Draw」に直した。
- scripts/run-m4a-quint-suite.mjs のレポート本文を次のように直した。
  - 10T の盤上操作を、f4_mbt や MBT で補う範囲から外し、未検証範囲として独立させた。
  - P4-09 の非活性部分を追記した。
  - P4-08 が有効なインスタンスを列挙した。
  - 致死反撃の検査と負例を説明した。
  - MBT トレースを生成するインスタンスとして f4_mbt と f4_combat_mbt を明記し、Witness 3インスタンスも書いた。
  - ステップ換算表に f4_combat_mbt の行を追加した。
  - Apalache の一時ディレクトリの扱いを追記した。
- docs/handoffs/reports/m4a-verification.md は手で編集せず、スイートの全件実行で再生成した。
- docs/handoffs/tasks/M4a-T01-report.md の未網羅一覧から「10T の盤上の操作」を外し、未検証の範囲として訂正注記を付けた。

## 4. 追加したテスト

- formal/f4_domestic_combat.qnt（Quint run テスト）
  - f4_two_turns: lethalCounterTest（正しい遷移で、致死反撃により A1 が HP0・盤外になり、B の撃破数が1になる）
  - f4_two_turns: surviveLethalCounterIsRejectedTest（壊れた遷移で A1 が HP1 のまま 3 に残ると、P4-08 が偽になる）
  - f4_mbt: surviveLethalCounterIsRejectedTest（同上）
- scripts/m4a-checks.mjs（TLC 負例）
  - f4-tlc-neg-survive-counter-p08（f4_two_turns、stepSurviveLethalCounter、invF4_P08_HpAndCombat、期待は違反 exit 12）
- tests/unit/f4-domestic-witness.test.ts
  - surviveLethalCounterTest（致死反撃なのに攻撃側が生存して残る状態列を、独立 JS チェッカーが拒否する）
  - suiteSurviveCounterTest（上記の TLC 負例が検査一覧にあり、設定が正しい）
- tests/unit/formal-jvm-tmpdir.test.ts（新規）
  - sessionTmpEnvTest
  - serverJavaArgsTest
  - cleanupOnSuccessTest
  - cleanupOnFailureTest（失敗時も JVM 確認の後に削除し、例外は呼び出し元へ伝える）
  - apalacheServerUsesSessionTmpTest（偽 java を実プロセスとして起動し、java.io.tmpdir がセッション管理下になり、停止・削除後に OS の TMPDIR へ SANY を残さない）

## 5. 検証結果

| 項目 | 結果 |
|---|---|
| node scripts/run-m4a-quint-suite.mjs（全件、直列） | 23/23 件が期待どおり（exit 0）。全探索4・負例11・Witness 8。Witness はすべて固定フィクスチャと同一 |
| OS の TMPDIR の SANY* | 実行前後とも 1,118 件、新規0件 |
| npm run typecheck | exit 0 |
| npm run quint:check | exit 0 |
| npm test | exit 0（47ファイル、1,475件） |
| npm run mbt:fresh | exit 0（164件、新規 seed 1029233000） |
| npm run mbt:f4:fresh | exit 0（204件、新規 seed 1818843666） |
| npm run build | exit 0 |
| M1〜M3 の .qnt 12本の SHA-256 | m3-verification.md の12行と完全一致 |
| src の差分 | なし |
| tests/regressions/itf/ | .gitkeep のみ |

- formal/f4_domestic_combat.qnt の SHA-256 は 7410d7cebed60ac00f948c0fc19b7c1b62088483f6ad301a3b45157152192c15 に変わった（M4a のモデルなので変更対象）。f4_witnesses.qnt は変えていない。
- Apalache と TLC は常に直列で実行した。npm の各検査もスイート終了後に1つずつ実行した。

## 6. 変更しなかったもの・残る制約

- M1〜M3 の .qnt 12本、src 配下、formal/witnesses/f4_witnesses.qnt、scripts/f4-domestic-witness.mjs 本体は変更していない。
- scripts/run-v3-quint-suite.mjs（V3 スイート）は、runChecksSerially を使わず、独自に apalache-mc を起動している。今回の範囲外として手を入れていないため、V3 スイートを実行すると SANY* が OS の TMPDIR に残る可能性がある。
- java の直接起動は apalache-mc 0.62.4 の引数の並びを写したものである。Apalache を更新するときは、apalacheServerJavaArgs をラッパーと照合し直す必要がある。

## 7. 作業メモ（ペインと改善）

- ペイン: 指示書の案（env の TMPDIR を差し替える）を実装した後で、macOS の mktemp -t が TMPDIR を使わないことが単体テストで分かり、方式を作り直した。
- 改善: 外部ツールの挙動に頼る修正は、先に1行のシェルで実測してから設計する。今回はラッパー本体を偽 java で動かすテストを先に書いたため、早い段階で発見できた。
