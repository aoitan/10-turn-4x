# M4a-A01 独立最終監査

**総合判定 `APPROVE`**

未解決の指摘は Blocker 0件 / Major 0件 / Minor 0件 / Question 0件。`M4a-A01-S01`〜`S06` は全件 `RESOLVED`。**Step 6 の最終確認へ移行可。**

最終監査対象は `a44c767c22ff5b71e6ad0b7d0f86dce3efbfa1ba`。比較元は Reaudit 2 の `fb398262e96c6b8855322aa8c5c2442fa2e984d6`、S05 の修正は `996287d`。v0.2 の設計スナップショットを参照し、v0.3 の逐次手番への移行と M4a の確定判断を適用した。両再監査の実行は、対象コミットを `git archive` で作業ツリー外へ展開し、依存物とローカルツールを複製した隔離コピーで行った。 [Reaudit 3 指示書](M4a-A01-reaudit3-brief.md) [fix3 報告](../tasks/M4a-T04-fix3-report.md) [v0.2 設計](../../spec/game-design-v0.2.md) [確定判断](../../decisions/decision-log.md#L131) [M4a 計画](../../m4a-domestic-terrain-plan.md)

## Pass 1・Pass 2・Reaudit 2・Reaudit 3 の統合

| 監査 | 対象 | 結果 |
|---|---|---|
| Pass 1（Sol） | 実装 `432653c` | `REQUEST_CHANGES`。Major 3件（S01–S03）、Minor 3件（S04–S06）。TLC 22/22 と F0/F4 の照合を実行し、致死反撃を壊した遷移が修正前の P4-08 と時相性質を通過することを実証。 |
| Pass 2（Luna） | `29b7279`、実装は `432653c` と同一 | Pass 2 の範囲で `PASS`、指摘0件。拒否理由20種・イベント16種、用語、コアの純粋性、M4a の境界、TS・MBT を検証。 |
| Reaudit 2 | `fb39826`、実装修正の最終コミット `ab58cdc` | `REQUEST_CHANGES`。実 Chrome 3画面、Quint/TLC、F0/F4 MBT、ビルド、SHA-256 と OS の一時領域を独立確認。S01–S04・S06 を解消し、S05 の報告記載1件が残った。 [指示書](M4a-A01-reaudit2-brief.md) |
| Reaudit 3（差分限定） | `a44c767` | `APPROVE`。生成元、保存済みレポート、独立再生成結果を TLA+ と MBT の実設定に照合。S05 解消、形式検証23/23 PASS、SHA-256 14/14 一致。 |

`432653c..a44c767` で `src/core/` と用語集の差分は0件。Reaudit 2 では拒否理由とイベントの網羅テスト、コアの純粋性、M4a ルールと境界のテストを再実行した。形式探索範囲は ADR-M4a-01 の分割に従う。Chrome の10Tの計測は個別の操作列に基づく。 [Pass 1](M4a-A01-sol-report.md) [Pass 2](M4a-A01-luna-report.md) [fix1a](../tasks/M4a-T04-fix1a-report.md) [fix1b](../tasks/M4a-T04-fix1b-report.md) [fix2a](../tasks/M4a-T04-fix2a-report.md) [fix2b](../tasks/M4a-T04-fix2b-report.md)

## 指摘台帳

| ID | 元の重大度 | 最終状態 | 解消確認と根拠 |
|---|---|---|---|
| `M4a-A01-S01` | Major | `RESOLVED` | Reaudit 2 の実 Chrome 3画面で Tab のフォーカス・表示・入力の一致、ドラッグ離脱後の復帰、盤面のスクロールを確認。 [入力配線](../../../src/web/main.ts#L70) [ポインター処理](../../../src/web/focus.ts#L79) |
| `M4a-A01-S02` | Major | `RESOLVED` | Reaudit 2 の実 Chrome 3画面でラベルの交差0件・六角境界外0件、マス詳細の更新を確認。 [SVG 描画](../../../src/web/board.ts#L213) [マス詳細](../../../src/web/controller.ts#L197) |
| `M4a-A01-S03` | Major | `RESOLVED` | Reaudit 2 で致死反撃の変異を P4-08 と時相性質がそれぞれ拒否。Reaudit 3 でも同じ不変条件の負例が終了値12。 [P4-08](../../../formal/f4_domestic_combat.qnt#L1186) [負例](../../../scripts/m4a-checks.mjs#L59) |
| `M4a-A01-S04` | Minor | `RESOLVED` | Reaudit 2 の実 Chrome 3画面で操作後のフォーカス移動を8経路確認し、`BODY` への脱落0件。 [ボタン操作](../../../src/web/main.ts#L108) [フォーカス選択](../../../src/web/focus.ts#L62) |
| `M4a-A01-S05` | Minor | `RESOLVED` | Reaudit 2 で10Tと MBT の範囲を照合。Reaudit 3 で操作可能部隊数9行と `f4_combat_mbt` の P4-08 有効化を照合。 [生成元](../../../scripts/run-m4a-quint-suite.mjs#L111) [生成済みレポート](../reports/m4a-verification.md#L82) [トレース生成器](../../../scripts/generate-f4-traces.mjs#L43) |
| `M4a-A01-S06` | Minor | `RESOLVED` | Reaudit 2 で JVM 終了・一時領域の削除・反復テストを確認。Reaudit 3 のスイート前後も OS 一時領域の `SANY*` の集合が一致。 [JVM 管理](../../../scripts/formal-jvm.mjs#L80) [回帰テスト](../../../tests/unit/formal-jvm-tmpdir.test.ts#L14) |

## Reaudit 3 の差分スコープ

`git diff --exit-code fb39826..a44c767 -- src/ index.html formal/ tests/` は出力なし、終了値0。全体の `git diff --name-status` と `--stat` は下記6ファイルで一致し、`git diff --check` は終了値0。検査定義、JVM ランナー、F4 トレース生成器、`package.json`、M3 検証レポートも差分0件。

| Git 状態 | パス |
|---|---|
| 変更 | [scripts/run-m4a-quint-suite.mjs](../../../scripts/run-m4a-quint-suite.mjs) |
| 変更 | [docs/handoffs/reports/m4a-verification.md](../reports/m4a-verification.md) |
| 追加 | [docs/handoffs/audits/M4a-A01-audit-report.md](M4a-A01-audit-report.md)（Reaudit 2 の結果を記録した `fc726ce`） |
| 追加 | [docs/handoffs/audits/M4a-A01-reaudit3-brief.md](M4a-A01-reaudit3-brief.md) |
| 追加 | [docs/handoffs/tasks/M4a-T04-fix3.md](../tasks/M4a-T04-fix3.md) |
| 追加 | [docs/handoffs/tasks/M4a-T04-fix3-report.md](../tasks/M4a-T04-fix3-report.md) |

## 実 Chrome の計測（Reaudit 2）

Google Chrome 158.0.8127.89 headless、DSF 1、ブラウザ倍率100%。隔離コピーの Vite 本番ビルドを localhost で配信し、CDP の実キーボード・マウス入力を送った。盤面プリセットは画面の `select` に設定して `change` を発火した。ゲーム状態への注入は0件、ページの実行時例外は0件。矩形の座標はビューポート左上基準の CSS px。盤面の可視矩形は `#board` のクライアント矩形と `visualViewport` の共通範囲とし、境界比較の丸め許容は0.1px。

### S01 — 解消（Major）

- 各画面でネイティブ Tab の順序は盤面選択 → 海トグル → やり直す → `#0`。盤面内では `activeElement` と `data-cursor` が一致し、`:focus-visible` の紫 `#7c3aed` の枠は CSS outline 4px、六角形の線は8 SVG単位、破線は14/6。境界線の紫とマス塗りのコントラスト比は配色値から計算して最低3.83:1。Enter は `#0` に対して「マス0に手番の勢力の部隊はいない」を表示した。入力前の SVG ノードが切断され、描画後の別ノード `#0` にフォーカスを復元した。続く Tab で `#1`、`#2` に移り、Space は `#2` の A1 を選択した。
- 7×7 の `#0` から中央ボタンで盤面外の `MAIN` へドラッグし、三画面とも信頼済みの `pointerdown #0 → focusin #0 → pointerup MAIN`、`click` 0件を記録。Esc で盤面フォーカスを解放し、Tab 6回の `#0 → #1 → #2 → #3 → #4 → #5` すべてでカーソルと一致した。Enter は `#5` に作用した。左ボタンの同経路でも盤面への click は0件（共通祖先 `MAIN` で1件）。別走行では左ボタンの `pointerup` 後、キー入力を挟まず `#1` に DOM フォーカスを移して同期したため、ウィンドウ側の解除だけでガードが残らないことも確認した。
- 通常の左クリックは `pointerdown → focusin → pointerup → click` が順に同じタイルへ到達。A1 を `#2` で選択し、`#1` へ1回で移動できた。
- `#1` から右矢印5回で `#6` に移動し、各入力後にフォーカス・カーソル・可視矩形を確認した。 [描画後のフォーカスと入力配線](../../../src/web/main.ts#L70) [ポインターガード](../../../src/web/focus.ts#L79) [フォーカスの CSS](../../../index.html#L50)

| ビューポート | `#1 → #2 → #3 → #4 → #5 → #6` の `board.scrollLeft` | `#6` の矩形 (L, T, R, B) | `#6` の可視矩形 (L, T, R, B) |
|---|---|---|---|
| 1440×1000 | 0 → 0 → 0 → 0 → 97 → 241 | 685.15, 177.43, 823.51, 337.22 | 29, 145, 838, 1000 |
| 1280×720 | 0 → 0 → 0 → 49 → 193 → 337 | 589.15, 177.43, 727.51, 337.22 | 29, 145, 742, 720 |
| 390×844 | 0 → 141 → 286 → 430 → 574 → 718 | 208.15, 333.43, 346.51, 493.22 | 29, 301, 361, 844 |

### S02 — 解消（Major）

各状態の全 `svg text` を列挙し、`getBBox()` の全組合せで面積のある交差を計算した。各文字矩形の四隅を所属マスの六角形の辺に対して検査した。走行した状態と各画面での文字数は、7×7 初期139、3施設140、飛び地・移動候補144、海上部隊・航路145、攻撃予測146、3施設・負傷・回復予定144、徴兵候補入り147、4×5 徴兵直後63。計1,068文字矩形/画面で、全画面とも交差0件、境界外0件。

最大8行のタイルを、通常操作で到達した `#3` で測った。A0 が T2〜T4 に3施設を建設し、B0 が `#45→#38→#32→#25→#18→#10` を経て T4 に先制1、防衛側の反撃2。T5 A の `#3` にカーソルを置くと `[経・科・防]`、`回復+1`、`A0 HP:3` を同時表示した。A1 を `#2→#1` へ移すと徴兵候補 `#2・#9` も表示された。

| ビューポート | 7×7 の `clientWidth / scrollWidth` | SVG の実寸 | 実効最小文字 | 交差 / 境界外 |
|---|---:|---:|---:|---:|
| 1440×1000 | 809 / 1140 | 1140 × 973.44 px | 9.91 px | 0 / 0 |
| 1280×720 | 713 / 1140 | 1140 × 973.44 px | 9.91 px | 0 / 0 |
| 390×844 | 332 / 1140 | 1140 × 973.44 px | 9.91 px | 0 / 0 |

`#tile-detail` は全画面で計算済み14px、`aria-live="polite"`。リロード後の Tab/操作列で同一のライブ領域の子ノード更新を5回観測した。戦闘・建設の経路では施設なし → 3施設および HP3 → 回復後 HP4、海進入の経路では `#18` の飛び地 → 航路が開いた `#10` の「通行2回・航路あり」と部隊情報を確認した。読み上げ機器での発話は計測範囲外。 [SVG 描画](../../../src/web/board.ts#L213) [マス詳細の内容](../../../src/web/controller.ts#L197) [ライブ領域](../../../index.html#L83)

### S04 — 解消（Minor）

全画面で、下記の操作直前に元ボタンの有効状態、操作後に `disabled` と実際のフォーカス先を確認した。8経路×3画面で `BODY` への脱落0件。ボタンの矩形はウィンドウ、タイルの矩形は盤面とウィンドウの両方に収まった。 [ボタン操作](../../../src/web/main.ts#L108) [フォールバック選択](../../../src/web/focus.ts#L62)

| 操作 | 実際のフォーカス遷移 |
|---|---|
| T2 A 経済（Enter）、T3 A 科学（Space）、T4 A 防衛（クリック） | 各建設が成功し `#end-turn` へ。 |
| 4×5 T3 A 徴兵（Space） | `#0` に A2、資金12→4。フォーカスは `#end-turn` へ。 |
| 選択解除（Enter / Space） | `#2` または右下 `#48` へ。 |
| T10 B 手番終了（Enter / クリック） | 引き分けでは `#45`、B0 を `#48` に動かした VP 決着では `#48` へ。 |

| ビューポート | 決着時 `#45` のページ scrollY / 下端 | 決着時 `#48` の board.scrollLeft / ページ scrollY / 下端 |
|---|---:|---:|
| 1440×1000 | 100 / 986.01px | 331 / 91 / 995.01px |
| 1280×720 | 380 / 706.01px | 427 / 371 / 715.01px |
| 390×844 | 1068 / 174.01px | 800 / 1101 / 165.01px |

## 形式モデルと探索範囲

### S03 — 解消（Major）

P4-08 は攻撃前の HP が反撃以下で防衛側が生き残る場合、攻撃側の HP0、現在地と手番開始位置の盤外化、徴兵直後フラグ解除を要求する。P4-09 が撃破数を照合する。`propF4Transitions` には、生存を続ける手番側の部隊の HP が不変か反撃値分だけ減る条件があり、要約を読まずに判定する。

`f4-tlc-neg-survive-counter-p08` の生ログは TLC 終了値12、探索深さ9、1,073生成・898 distinct。反例は8状態で、T1 に A1 が `#1→#2→#3`、B1 が `#4` から非会心で攻撃し、T2 に HP2 の A1 が森 `#4` の B1 を攻撃する。先制1・反撃2でも A1 が HP1・`#3` に残る遷移を `q_inv` が拒否した。正規の `lethalCounterTest` では A1 が HP0・盤外で B の撃破数が1になる。`f4_main` と `f4_two_turns` を含む正規4探索はすべて通過した。 [P4-08/P4-09](../../../formal/f4_domestic_combat.qnt#L1183) [時相性質](../../../formal/f4_domestic_combat.qnt#L1411) [正規・負例の検査設定](../../../scripts/m4a-checks.mjs#L35)

隔離コピーで同じ変異を `propF4Transitions` 単独でも検査した。TLC は終了値13、深さ8（798生成・688 distinct）で時相違反を報告した。

TS の公開 API でも、7×7 の T4 B に防衛施設付き首都 `#3` を `#10` の B0 が攻撃して反撃を受け、HP2 で次の B 手番まで残る操作列を構成した。T5 に再攻撃すると先制1、反撃2、B0 は HP0・盤外、A の撃破数は1。`UnitDefeated` の理由は `MeleeCounter`。同じ初期シードと操作列を2回実行してイベント列と状態全体が一致した。 [TS の近接解決](../../../src/core/resolver.ts#L194)

### S05 — 解消（Minor）

Reaudit 2 で10Tと MBT の範囲を生成 TLA+、実行設定、ITF と照合した。`f4_main` の1Tで対象外となる同一マスの異種重ね置き・占領時の防衛破壊は、複数ターンの検査と W4-02・W4-03 が補う。`f4_ten_turns` は `MAX_TURNS = 10`、`PLOTTABLE = {}`、`RECRUITERS = {}`、`TRACK_SNAPSHOT = FALSE`。`propF4Transitions` と弱公平性付き P4-12 で手番終了だけの決着を検査する。P4-09 の進行中の経済勝利判定を含む要約依存部分はこの設定で非活性。通常の MBT は2T、戦闘補完は3Tで `idleStep` は3Tの B 手番末に引き分け、Witness は最大4T。操作付き10Tは F4 の TLC・シミュレーション・MBT の範囲外と記載されている。 [F4 10T 設定](../../../formal/f4_domestic_combat.qnt#L1712) [補完モデル](../../../tests/mbt/models/f4_combat_mbt.qnt#L10) [T01 訂正](../tasks/M4a-T01-report.md) [検証レポート](../reports/m4a-verification.md#L100)

Reaudit 2 の残件は、`f4_two_turns`・`f4_recruit`・`f4_ten_turns` の操作可能部隊数がいずれも4と記載されていたことと、P4-08 の要約検査対象に `f4_combat_mbt` が欠けていたこと。Reaudit 3 でランナーの差分が3つの数値と P4-08 の列挙1行の修正であることを確認した。正規4件と Witness 8件では TLC 入力の生成 TLA+ を採取し、全9行について Quint のインスタンス引数と、生成元・保存済みレポート・独立再生成レポートの「部隊（操作できる）」欄を照合した。 [換算表の生成元](../../../scripts/run-m4a-quint-suite.mjs#L111) [換算表](../reports/m4a-verification.md#L87)

| インスタンス | 実際の `PLOTTABLE` | 換算表の部隊数 | `TRACK_SNAPSHOT` |
|---|---|---:|---|
| [`f4_main`](../../../formal/f4_domestic_combat.qnt#L1630) | `UNIT_IDS`（A0・A1・A2・B0・B1・B2） | 6 | `true` |
| [`f4_two_turns`](../../../formal/f4_domestic_combat.qnt#L1653) | `Set("A1", "B1")` | **2** | `true` |
| [`f4_recruit`](../../../formal/f4_domestic_combat.qnt#L1690) | `Set("A1", "A2")` | **2** | `true` |
| [`f4_ten_turns`](../../../formal/f4_domestic_combat.qnt#L1712) | `Set()`（TLA+ の `{}`） | **0** | `false` |
| [`f4_mbt`](../../../formal/f4_domestic_combat.qnt#L1464) | `UNIT_IDS` | 6 | `true` |
| [`f4_combat_mbt`](../../../tests/mbt/models/f4_combat_mbt.qnt#L9) | `UNIT_IDS` | 6 | `true` |
| [`f4_witnesses_main`](../../../formal/witnesses/f4_witnesses.qnt#L19) | `Set("A0", "A1", "A2", "B1")` | 4 | `true` |
| [`f4_witnesses_facility`](../../../formal/witnesses/f4_witnesses.qnt#L133) | `Set("A1", "B1")` | 2 | `true` |
| [`f4_witnesses_crit`](../../../formal/witnesses/f4_witnesses.qnt#L182) | `Set("A1", "B1")` | 2 | `true` |

`invF4_P08_HpAndCombat` の攻撃要約の照合は `TRACK_SNAPSHOT` と近接攻撃を条件とし、`allInvariants` に含まれる。`f4_combat_mbt` は `TRACK_SNAPSHOT = true` の `f4_machine` を読み込み、生成器が `combatStep`・`rushStep`・`idleStep` のすべてに `--invariant=allInvariants` を渡す。保存済みと再生成の両レポートで P4-08 の対象に補完モデルを含む。Witness の run テストは `allInvariants` を評価し、TLC での Witness 生成は各 `not_W4_*` を不変条件に指定して到達経路を抽出する。 [P4-08](../../../formal/f4_domestic_combat.qnt#L1186) [allInvariants](../../../formal/f4_domestic_combat.qnt#L1276) [検証レポート](../reports/m4a-verification.md#L102) [生成器](../../../scripts/generate-f4-traces.mjs#L43) [Witness の検査定義](../../../scripts/m4a-checks.mjs#L65)

### F4 完全探索・負例・Witness（Reaudit 2）

`node scripts/run-m4a-quint-suite.mjs` は 23/23 件が期待どおり、終了値0。2026-11-29 11:49:12〜11:54:16 JST、実経過5分04秒。Node 24.19.0、Quint 0.34.0、ローカル Java 21.0.13.1、Apalache 0.62.4。Apalache サーバーによる TLA+ 変換 → SIGTERM と子プロセスの `close` → JVM 不在確認 → `tlc2.TLC` の順を生ログで照合した。全探索と通常負例は TLC 8 workers、Witness は1 worker。 [検査定義](../../../scripts/m4a-checks.mjs) [検査ランナー](../../../scripts/formal-checks.mjs#L205)

| 正規ケース | 生成 | Distinct | 残り | 深さ | 終了値 |
|---|---:|---:|---:|---:|---:|
| `f4-tlc-main` | 144,978 | 85,116 | 0 | 14 | 0 |
| `f4-tlc-two-turns` | 118,861 | 77,769 | 0 | 14 | 0 |
| `f4-tlc-recruit` | 70,963 | 33,751 | 0 | 17 | 0 |
| `f4-tlc-ten-turns` | 23 | 22 | 0 | 22 | 0 |

負例11件は不変条件違反6件（終了値12）、時相性質違反5件（終了値13）。W4-01〜08 は到達反例を厳格 ITF に変換し、独立 JS チェッカーで照合した。反例の状態数は順に 11・17・6・6・2・4・10・6。8本の再生成 ITF はモデルと一緒に追跡されている固定フィクスチャとバイト一致した。 [Witness モデル](../../../formal/witnesses/f4_witnesses.qnt) [JS チェッカー](../../../scripts/f4-domestic-witness.mjs)

### M1〜M3 不変境界

Reaudit 3 で `formal/` の `.qnt` を再帰列挙し、全14本のパスと実ファイルの SHA-256 が `fb39826`・`a44c767` の Git blob、隔離コピー、保存済み M4a 検証レポートと独立再生成版で一致した。うち12本は `v0.3-m3-approved`（`4947bbc`）の `.qnt` の全件であり、同タグの Git blob と M3 検証レポートにも一致した。M4a の追加2本は次のとおり。 [M3 の SHA-256](../reports/m3-verification.md#L19) [M4a の SHA-256](../reports/m4a-verification.md#L19)

- `formal/f4_domestic_combat.qnt` — `cd5d43dcb1fed61fbdc0d6ab7404ca2f537791b2b3159b17483f7af748cea836`
- `formal/witnesses/f4_witnesses.qnt` — `0270fb760e0307590921872db11c8b8f74d3e808046004b184da502f7eccd5ff`

## TS・Quint・MBT の再実行（Reaudit 2）

| コマンド | 終了値 | 結果 |
|---|---:|---|
| `npm run typecheck` | 0 | TS 型検査通過 |
| `npm run quint:check` | 0 | 型検査・run テスト・シミュレーション通過。run テスト26グループ・252件 |
| `npm test` | 0 | 47ファイル・1,487件通過。pretest で F0/F4 固定 ITF を生成 |
| `npm run mbt:fresh` | 0 | 156件通過。F0 固定50本（seed `20261128`）・新規50本（`878840940`） |
| `npm run mbt:f4:fresh` | 0 | 204件通過。F4 固定50本（seed `20261129`）・新規50本（`1450481805`）、補完51本（`20261130`）、固定・再生成 Witness 各8本 |
| `npm run build` | 0 | Vite 8.3.8、20モジュール。本番成果物を Chrome の実測に使用 |

`tests/regressions/itf/` は実作業ツリー・隔離コピーとも `.gitkeep` 1件。fix2b 報告の1,503件との差16件は、既存の生成済み W0 と V3 Witness が各8件テストを追加することで説明できる。同じ HEAD の別の隔離コピーで関係する2ファイルを再実行し、生成物なし225件、既存生成物を加えた場合241件が通過した。 [F0 Witness の収集](../../../tests/mbt/f0-conformance.test.ts#L136) [V3 Witness の収集](../../../tests/unit/f1-turn-witness.test.ts#L528)

ITF の要約と手番も直接集計した。F4 通常トレースで T2 の同じ勢力手番に実際の徴兵と近接攻撃が両方起きたものは固定1/50、新規3/50本。T2 の攻撃は固定1回、新規5回、補完67回。補完51本は `combatStep` 30、`rushStep` 20、`idleStep` 1。最後の1本は6回の手番終了で T3 B の `Draw` に到達した。これらは到達経路の照合で、T2 の操作全体を対象にする探索範囲は上記の TLC 設定に従う。 [F4 トレース生成](../../../scripts/generate-f4-traces.mjs#L71) [F4 の TS 照合](../../../tests/mbt/f4-conformance.test.ts)

## Reaudit 3 の独立再実行

`node scripts/run-m4a-quint-suite.mjs` は2026-11-29 12:14:50.905〜12:21:14.778 JST（実経過6分23.873秒）、終了値0で **23/23 PASS**。Node.js 24.19.0、Quint 0.34.0、Java 21.0.13.1、Apalache 0.62.4 を使った。23件の ID、期待値、終了値、TLC 生ログと JSON 集計を照合した。正規4件は終了値0で待ち0、探索件数と深さは上表および保存済みレポートと一致。負例11件は不変条件違反6件（12）、時相性質違反5件（13）。Witness 8件は到達反例（12）を ITF に変換し、全件で独立 JS チェッカーを通過して固定フィクスチャとバイト一致した。並列探索の負例では反例発見までの探索件数に変動があった。 [保存済みスイート結果](../reports/m4a-verification.md#L38) [検査定義](../../../scripts/m4a-checks.mjs#L34) [Witness チェッカー](../../../scripts/f4-domestic-witness.mjs)

`npm run typecheck` と `npm run quint:check` はともに終了値0。Quint で型検査、run テスト、シミュレーションを実行し、3つの Witness モジュールの run テストも通過した。 [コマンド定義](../../../package.json) [Witness モデル](../../../formal/witnesses/f4_witnesses.qnt)

F4 トレース生成器を `--fresh` で実行し、監査用の一時フックで Quint 子プロセスの引数と終了値を採取した。通常 `f4_mbt` は固定50本（seed `20261129`）、追加50本（再現用に seed `1450481805` を指定）。`f4_combat_mbt` は seed `20261130` で `combatStep` 30本、`rushStep` 20本、`idleStep` 1本。5回の呼び出しすべてで `--invariant=allInvariants` を確認し、終了値0。補完トレースの攻撃要約は `combatStep` で46件、`rushStep` で56件を確認した。`idleStep` は6回の手番終了で T3 B の `Draw` に到達した。 [F4 生成器の引数](../../../scripts/generate-f4-traces.mjs#L43) [F4 生成ジョブ](../../../scripts/generate-f4-traces.mjs#L71)

`F4_FRESH=1` で `vitest run tests/mbt/f4-conformance.test.ts` を実行し、TypeScript との照合は **204/204 PASS**、終了値0。固定・追加・補完のトレースと、固定版・再生成版の Witness を使用した。 [F4 照合テスト](../../../tests/mbt/f4-conformance.test.ts)

`tests/regressions/itf/` は `fb39826`・`a44c767` の Git ツリー、現物の作業ツリー、再実行後の隔離コピーで `.gitkeep` のみ。 [ITF 回帰ディレクトリ](../../../tests/regressions/itf/.gitkeep)

### S06 — 解消（Minor）

Reaudit 2 では `getconf DARWIN_USER_TEMP_DIR` とシェルの `TMPDIR` が指す OS 領域で、直下の `SANY*` のパス集合をソートして比較した。スイート前1,118件、直後1,118件、必須コマンドと反復試験後1,118件、追加 TLC 実行後1,118件。全時点の名前集合が同一で、新規0件・削除0件。

生ログでは Apalache を Java で直接起動してセッションの `os-tmp` を JVM に指定し、TLC には検査ごとの JVM 一時パスを指定していた。`runWithSessionTmp` は成功・失敗とも JVM を確認した後にセッションごと削除する。偽 Java は準備完了の行より前に TERM のトラップを設け、`exec sleep` で置換して標準出力と標準エラーを閉じる。シェルの子がパイプを保持する旧レースの構成が解消され、S06 テストは全体走行と個別10回（各5件）で通過した。 [JVM 引数・一時領域の処理](../../../scripts/formal-jvm.mjs#L80) [直列ランナー](../../../scripts/formal-checks.mjs#L205) [実プロセスを使うテスト](../../../tests/unit/formal-jvm-tmpdir.test.ts#L14)

Reaudit 3 のスイート前後で、OS の `TMPDIR` と `getconf DARWIN_USER_TEMP_DIR` が指す同一領域の `SANY*` は1,118件、`/tmp` は0件。名前集合は双方で一致した。実行ログ上、変換に使った Apalache の終了を確認した後に TLC を起動していた。スイート終了後はセッション一時領域が削除され、ポート8822に待ち受けはなかった。 [JVM の終了確認](../../../scripts/formal-jvm.mjs#L293) [スイートの一時領域](../../../scripts/formal-checks.mjs#L205)

## 終了条件

6件の指摘をすべて解消し、Step 6 の最終確認へ移行できる。実 Chrome 3画面の操作結果は、対象ファイルの変更がないことを確認したうえで Reaudit 2 の実測を引き継いだ。Reaudit 3 の作業ツリーの変更は本レポート1ファイル。隔離コピー、採取した TLA+、ログ、ITF を含む監査用一時ディレクトリを検証後に削除した。
