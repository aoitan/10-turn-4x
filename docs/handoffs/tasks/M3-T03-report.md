# M3-T03 完了報告：F0_mvp_integrated 形式統合・M3 スイート・MBT 適合性照合

- 実施日: 2026-11-28
- 担当: Claude Code（Opus 5.5）
- ブランチ: `main`（push はしていない）
- 結果: **完了**。`node scripts/run-m3-quint-suite.mjs` は **50/50 件が期待どおり**（F1 14・F2 9・F3 12・F0 15、直列で合計24.3分）。
  `npm run typecheck && npm run quint:check && npm test && npm run mbt:fresh && npm run build` はすべて終了コード0（vitest 37ファイル・961件、mbt:fresh 163件）。
  テスト後の `tests/regressions/itf/` は `.gitkeep` だけ。
- 引き継ぎ: 中断時に作業ツリーに残っていた未追跡の `formal/f0_mvp_integrated.qnt`（状態機械・P-01〜P-12・負例用の遷移・run テスト）を読み、run テストが全部通ることを確かめてから続けた。

## 1. 作ったもの・変えたもの

| ファイル | 内容 |
|---|---|
| `formal/f0_mvp_integrated.qnt` | F1+F2+F3 を BOARD_2X4_HEX で統合した状態機械（観測13変数＋補助3変数）。`f0_mvp_main`・`f0_mvp_ten_turns`。不変条件 P-01〜P-12、時相 `propF0Transitions`・`propF0_P12_EventuallyFinished`、負例用の壊れた遷移5種、run テスト（main 18・ten 8） |
| `formal/witnesses/f0_witnesses.qnt` | W0-01〜W0-08 の否定の不変条件と、述語の run テスト（main 16・ten 3。正例と負例） |
| `scripts/f0-mvp-witness.mjs` | 独立チェッカー（`scripts/itf-strict.mjs` で厳格にデコード。補助変数は存在だけ確かめ、中身は読まない） |
| `scripts/tlc-trace-to-itf.mjs` | `convertF0TlcTraceToItf`（16変数、strictRecord で余分・欠けた項目を拒否）と `strSet` を追加 |
| `scripts/generate-f0-traces.mjs` | `f0_mvp_main` の `--mbt` トレース50本（固定シード 20261128、`--fresh` で新規シード、`--max-steps=40`） |
| `scripts/run-m3-quint-suite.mjs` | F1・F2・F3・F0 の全50検査を直列に実行し、`docs/handoffs/reports/m3-verification.md` を自動生成 |
| `tests/mbt/state-projection.ts`・`replay-runner.ts`・`witness-set.ts`・`helpers/engine-mutations.ts` | F0 用に刷新（§3） |
| `tests/mbt/f0-conformance.test.ts` | 旧 `f1-conformance.test.ts` を置き換え（削除） |
| `tests/mbt/fixtures/m3-witnesses/W0-01..08.itf.json` | 固定フィクスチャ（スイートが `artifacts/m3-witnesses` と同期する） |
| `tests/mbt/fixtures/m3-witness-alternates/W0-01・06・07.itf.json` | 別経路の Witness（Quint シミュレータ `quint run --invariant=not_W0_*` の反例。TLC の最短反例とは経路が違う） |
| `package.json` | `formal:typecheck:f0`・`formal:test:f0`・`formal:simulate:f0` を `quint:check` に連結。`mbt:traces`・`mbt:fresh` を F0 に。`quint:verify:all`（と `quint:verify:m3`）を M3 スイートに |
| `README.md` | MBT と検証コマンドの説明を F0・M3 スイートに更新 |
| 削除 | `tests/mbt/f1-conformance.test.ts`、`scripts/generate-f1-traces.mjs`（F1 の MBT は F0 に置き換えた。F1 の形式検査・Witness・単体テストは残す） |

## 2. モデルの要点と境界（ADR に相当する判断）

### EndPlayerTurn の8段階と収穫済み
`endWith` で M3-05 の①〜⑧をこの順に計算する。①先着した陸マスと、④安定生産したマスの両方で `harvestedThisTurn = true` にする（M3-02、M3-T01b の解釈と TS コアに一致）。③で首都陥落が決まれば④⑤を行わない。解除は B の手番終了でターンが進むときだけ。

### TLC 向けの高速化
- `bfsBy` は TLC 最速形 `reach.union(pass.filter(u => reach.exists(t => adj.get(t).contains(u))))`。隣接は盤面定数の表 `ADJ`。
- 手番終了・移動・攻撃の重い中間値は、単一要素集合の `nondet` で1回だけ評価する（M3-T01b の知見）。
- P-05 は冪集合を使わず、BFS と別の計算（通過可能マス上の隣接関係の推移閉包、Warshall 法）との一致で確かめる。

### インスタンスの境界（実測で決めた）
| インスタンス | 設定 | 実測 | 判断 |
|---|---|---|---|
| `f0_mvp_main` | 2×4・**MAX_TURNS = 2**・4部隊操作・写しあり・頭打ちなし・経済 4/6 | 2,034,997 distinct・深さ22・213.8秒 | MAX_TURNS = 3 は3分で深さ16・待ち行列151万と増え続けたため 2 にした（指示書の「2（または3）」の範囲） |
| `f0_mvp_ten_turns` | 2×4・10T・**PLOTTABLE = Set("A0")**・写しなし（Option A）・通行回数を閾値で頭打ち（Option B）・経済 5/40 | 14,579 distinct・深さ35・12.0秒（weakFair 時相込み） | A0・B0 は weakFair 込みで7分経っても深さ26・120万、時相なしでも4分で深さ28・240万、A0・A1 は2分で深さ18・55万と、どれも待ち行列が増え続けた（資金が経路ごとに違うため） |
| `f0_witnesses_main` | 2×4・**MAX_TURNS = 3**・4部隊・写しあり・履歴あり・頭打ちなし | W0-03 の最短反例は T3 | 遮断→飛び地 +1→奪還→接続 +2 は1マス1ターン1回の収穫のため3ターン目の A 手番末が最短 |
| `f0_witnesses_ten` | 2×4・10T・A0・B0 操作・写しあり・頭打ちなし | W0-08 は236,709 distinct・深さ22・43.3秒（-workers 1） | 10T の VP 決着の TS 照合は、ここで A0・B0 を操作したまま行う |

- ten の縮約で写しを使う不変条件（遷移前後の比較）は空になるので、遷移の正しさは `propF0Transitions`（手番内の領有・収穫・資金の不変、HP 非増加、手番終了の領有、MAX_TURNS の B は手番交代しない、決着後の13項目凍結）で検査する。
- TS と照合する（MBT・Witness）インスタンスは、どれも写しあり・頭打ちなし。頭打ちのある `f0_mvp_ten_turns` は照合しない。

### P-08・P-09 の番号
v0.2 の P-08（処理順非依存）・P-09（同着相打ち）は v0.3 で前提が消えた。F0 では空いた番号を **P-08 自動回復**（接続自国領・手番の勢力・負傷部隊だけ +1、首都陥落時はなし）と **P-09 決着・VP 内訳・撃破数の整合** に使った。

### 負例（TLC、どれも期待どおり違反）
即時領有 `stepCaptureOnMove` → P-03、同ターン再収穫 `stepDoubleHarvest` → P-06・P-07、決着後状態変更 `stepThawFinished` → P-11、敵遮断の無視 `stepIgnoreBlockade` → P-05、10T 停留 `stepStallAtLimit` → 時相 P-12（weakFair）。

### F2 の合理化
M3 スイートの F2 TLC 全探索は、冪集合カット版 `invP05_SupplyMatchesClosure` だけを検査する（距離 witness 版は M3-T01a の全探索で通過済み）。sea は **7分42秒**（3,035,673 distinct、M3-T01a と同数）になり、2時間26分を避けた。F2 の `.qnt` は変えていない（SHA-256 `8eb25f2d…` は M3-T01a と同じ）。

## 3. Witness 8本

TLC（`-workers 1`）の最短反例 → `convertF0TlcTraceToItf` → `checkF0Witness` で独立に確認し、TS コアで全ステップ照合した。

| Witness | 状態数 | 操作列（独立チェッカーの分類） |
|---|---|---|
| W0-01 1歩止め領有＋先着＋接続維持 | 3 | A0 3→6 / 手番終了(A) |
| W0-02 2歩通過の中立道路化と別自領の接続（進行中） | 9 | A1 2→1 / 終了 / B1 5→6 / B1 6→2 / 終了 / A0 3→6（道路化） / A0 6→5 / 終了（5・1 が道路 6 経由で接続） |
| W0-03 敵進入の遮断→飛び地 +1→再接続 +2 | 10 | A1 2→1 / 終了 / B1 5→2（1 を遮断） / 終了 / A0 3→6 / 終了（1 は飛び地 +1） / 終了 / A0 6→5 / 終了（1 は接続 +2、経済勝利） |
| W0-04 同ターン奪取の先着0・安定0 | 5 | A1 2→1 / 終了 / B1 5→2 / 終了（2 は A が同ターンに収穫済み） |
| W0-05 撃破進入＋撃破数＋接続自領の回復 | 5 | A0 3→6 / 攻撃 A0→5（不発） / 攻撃 A1→5（撃破・進入） / 終了（A0 +1） |
| W0-06 経済勝利 | 4 | A0 3→6 / A1 2→1 / 終了 |
| W0-07 首都陥落（生産・回復なし）＋凍結 | 8 | A1 2→1 / A0 3→2 / 終了 / B1 5→6 / B1 6→3 / 終了 / 決着後 |
| W0-08 10T VP 正式決着 | 22 | A0 3→6 / 手番終了×20（T10 WinnerA/VpVictory、資金 A59・B40） |

途中で W0-02 の述語を「進行中の状態で」に絞った（最初の版は首都陥落で決着した状態で成立する反例を返し、道路による接続が収入に効かないため）。チェッカーと Quint 述語の両方に負例を足してから直した。

## 4. MBT（tests/mbt）

- **完全投影**: 観測13項目すべて（部隊8項目、タイル4項目 owner・traffic・hasRoad・harvestedThisTurn、treasury・connectedTiles・defeatedEnemyCount・vpBreakdown を含む）を比べる。エンジンから落とすのは boardId・board・config・nextSeq だけ。勝敗理由は表記の1対1対応（None⇔NoReason、Draw⇔DrawResult）だけを行う。
- **F1_RULE_OVERRIDES を撤去**: エンジンの設定はインスタンスの const（MAX_TURNS・経済勝利の閾値）だけを既定の RuleConfig に重ねる。モデルの定数（収入・回復・VP 係数・HP・攻撃力・行動枠・移動力・道路閾値・盤外）と既定の RuleConfig の一致、インスタンス引数とソースの一致をテストで確かめる。
- **要約の照合**: lastAction の要約（移動・攻撃に加え、手番終了の captured・firstArrival・stableConnected・stableEnclave・healed）をイベントから組み立てて比べ、遷移前の写し（資金・撃破数を含む）が1つ前の状態と一致することも確かめる。
- **照合した範囲**: 固定シード50本（全ステップ一致）・新規シード50本（`mbt:fresh`）・固定 Witness 8本・生成 Witness 8本（固定版と同じ状態列であることも確認）・別経路 Witness 3本。
- **事象の網羅**: 固定シード50本で、移動・攻撃・手番終了・決着後、道路化、先着、接続の安定生産、自動回復、同ターン収穫済みの奪取、撃破進入、反撃撃破、敵進入による遮断、首都陥落・経済勝利・VP 決着・Draw が起きている。飛び地の安定生産は2ターンのランダム実行では0本だったので、W0-03 の TS 照合で確かめる（enclaveCoverageTest）。
- **ミュータント27種**（すべて検出し、回帰 ITF と差分 JSON を一時ディレクトリへ保存）: 移動時の領有・往復許可・行動枠を減らさない・不発攻撃で通行 +1・撃破時に進入しない・反撃なし・反撃撃破を数えない・先制撃破を数えない・stationedAtTurnStart を更新しない・道路閾値3・補給で敵部隊を無視・手番中に補給を再計算しない・中立道路を通さない・収穫済みでも先着・先着マスにも安定生産・安定生産を収穫済みにしない・ターンが進んでも収穫済みを解除しない・飛び地も +2・接続 +3・回復なし・回復 +2・相手の部隊も回復・首都陥落でも安定生産・経済勝利なし・VP 決着を1ターン遅らせる・VP に資金を数えない・決着後の手番終了を受け付ける・空の敵首都で勝利。
  最初に入れた「飛び地の負傷部隊も回復」はどのトレースでも起きず検出できなかったので、「相手の部隊も回復」に置き換えた（飛び地での回復はチェッカーの単体テストで拒否を確かめている）。

## 5. 検証結果

詳細は `docs/handoffs/reports/m3-verification.md`（自動生成。全 .qnt の SHA-256、全50件の所要・状態数・深さ、Witness ITF の SHA-256、ステップ換算表、制約）。

| 系 | 内訳 | 主な実測 |
|---|---|---|
| F1 | TLC 全探索2・負例3・Apalache 有界1（--max-steps=2）・Witness 8 | main 101.4秒 / 1,492,893、ten 100.1秒 / 1,571,209 |
| F2 | TLC 全探索2・負例3・Witness 4 | land 33.4秒 / 240,322、sea 462.3秒 / 3,035,673 |
| F3 | TLC 全探索2・負例3・Apalache 有界1（--max-steps=3）・Witness 6 | main 12.2秒、ten 90.9秒、Apalache 138.8秒 |
| F0 | TLC 全探索2・負例5・Witness 8 | main 213.8秒 / 2,034,997、ten 12.0秒 / 14,579、W0-08 43.3秒 |

F0 モデルの SHA-256: `formal/f0_mvp_integrated.qnt` 7d4df2d2ede90d7d3f8ad082196ec75457dacb0389094a2fa64245c07890d479、`formal/witnesses/f0_witnesses.qnt` 9157bca3184bef5efbec3c3df1bdc2fad63ed17cb22a4865456be8a0d7c8c008。

固定フィクスチャ W0-01〜W0-08 の SHA-256 はレポートの「Witness ITF」の表と同じ（スイートが同期）。

プロセス衛生: スイートは開始前に port 8822 の Apalache サーバーを止め、実行ファイルが java の tlc2.TLC が残っていれば始めない（最初の版は引数文字列に tlc2.TLC を含む自分の CLI プロセスを誤検出したので、実行ファイル名で絞った）。spawnSync で1本ずつ、並列・ポーリングなし。

## 6. 追加・更新したテスト

- `tests/unit/f0-mvp-witness.test.ts`（新規、57件）: 一覧と設定・初期状態（4）、遷移の分類（3）、正例8本と補助変数の偽装への不感性・mbt 変数の無視（10）、負例13件、偽造19件（重複キー・異型キー・未知タグ・補助変数の欠落・余分な項目・初期状態の改変・二重収穫・収穫済みの付け忘れ・首都陥落後の生産・回復上限超え・飛び地での回復・凍結破り・補給接続の偽装・海の領有・移動時の領有・VP 内訳の偽装・行動枠の偽装・撃破数の偽装・手番飛ばし）、固定フィクスチャ8本
- `tests/unit/f0-tlc-trace-to-itf.test.ts`（新規、4件）: 実際の TLC 反例（`tests/unit/helpers/f0-w0-06.tlc-trace.json`）の変換・入れ子の変換・拒否するケース・F3 の変数名の拒否
- `tests/mbt/f0-conformance.test.ts`（新規、112件）: トレース一式、固定シード50本の全ステップ一致、事象の網羅、飛び地生産の補完、Witness の受入条件（揃い・余分・事象なし・凍結破り・要約の偽装・別経路・生成版との同期）、Witness の全ステップ一致（固定8・生成8・別経路3）、ミュータント27種の検出、回帰ディレクトリの清潔さ
- `tests/mbt/state-projection.test.ts`（F0 に書き換え、40件）、`tests/mbt/replay-runner.test.ts`（F0 に書き換え、38件。インスタンス・RuleConfig とモデルの一致、逆算と独立チェッカーの分類の一致、精算の要約の不一致検出を含む）
- `tests/unit/tlc-trace-to-itf.test.ts`（更新）: F1 の変換結果の TS 再生を、厳格 ITF パーサーで読めることの確認に置き換えた
- `tests/unit/helpers/f0-itf-builder.ts`（新規）: TS コアで状態列を作り F0 形式の ITF に書き出す補助
- Quint run テスト: `f0_mvp_main` 18件・`f0_mvp_ten_turns` 8件・`f0_witnesses_main` 16件・`f0_witnesses_ten` 3件

## 7. TDD の実際と申し送り

- 正直な記録: モデル（中断前に作成済み）と独立チェッカー `scripts/f0-mvp-witness.mjs` は、テストより先に実装を書いた。チェッカーの単体テストは直後に書き、最初の実行で VP 内訳の項目順の不一致（Red）を見つけて直した。W0-02 の絞り込み、事象の網羅（飛び地生産の補完）、ミュータントの置き換えは失敗テスト先行で進めた。
- F0 Witness の ITF は、同じ .qnt なら再実行してもバイト一致する（-workers 1）。ただし .qnt を（コメントだけでも）変えると、TLA+ 変換の生成名が変わり、同じ長さの別の最短反例になることがある。受入条件は「8本の揃い・事象の成立・TS との全ステップ一致」で、バイト一致は求めない。
- `f0_mvp_ten_turns` は A0 しか動かない縮約。B が能動的に動く10ターンの全探索は、資金の経路依存で状態が爆発する。必要なら資金の上限による抽象化（VP 比較への影響の証明が要る）を別タスクで検討する。
- 作業中のペイン: ハーネスがシェルの sleep を禁じるので、長い TLC の進捗はバックグラウンド実行の完了通知を待つ形にした。`quint verify` は途中の Progress を出すが、`spawnSync` 経由のスイートでは終わるまで見えない。
