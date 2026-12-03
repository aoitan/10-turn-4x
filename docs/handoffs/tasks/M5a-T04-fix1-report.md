# 完了報告: M5a-T04-fix1 — M5a-A01 指摘（S01〜S04・Q01）一括修正

- 対象仕様: docs/handoffs/tasks/M5a-T04-fix1.md
- ベースライン: 9017f0c（タスク定義書コミット。親ベースラインは 607be23）
- 方針: TDD（Red → Green → Refactor）。S01〜S04 の回帰テストを先に追加し、失敗（Red）を確認してから本体を修正した。

---

## 1. 指摘ごとの修正

### S01（Major）: 視界外の敵部隊の徴兵直後フラグ
- src/core/observation.ts: ObservedUnit.newlyRecruited を boolean | null に変更。霧ありの進行中、視界外（Unexplored / Explored）の1歩外にいる敵部隊は null を返す。自軍・視界内・全公開（God・霧なし・決着後）は真値。engine.ts の再エクスポートは型名を変えずに維持。
- src/web/board.ts: 「新・行動済」は newlyRecruited === true のときだけ描く（aria-label と data-newly-recruited は既に === true）。
- src/web/controller.ts: describeTileDetail の敵部隊行は newlyRecruited === true のときだけ「、今ターン徴兵」を足す。
- tests/mbt/f6-state-projection.ts: 霧ありの進行中、Visible でないマスの敵部隊は newlyRecruited が null でなければ射影エラー（漏洩）。それ以外は状態の真値との一致を必須にした。
- tests/mbt/helpers/f6-engine-mutations.ts: 部隊を観測に足す変異体の補助（observedUnit）を、src/core と同じ規則で null にそろえた（変異体の想定した差分だけが現れるようにするため）。

### S02（Major）: 390×844 タッチ入力で初回タップが消える
- src/web/focus.ts: PointerFocusGuard.pointerUp に省略可能な pointerType と touchFallback を追加（既存の1引数呼び出しは互換）。touch・pen は TOUCH_RELEASE_FALLBACK_MS（500ms）の setTimeout で解除し、mouse と省略時は従来どおり queueMicrotask。click・keydown・pointercancel・window blur は即時解除のまま。
- src/web/main.ts: 盤面の mousedown でも pointerGuard.pointerDown() を呼び、互換 mousedown の後の focusin を抑止する。window の pointerup は event.pointerType を渡す。

### S03（Major）: 視界外との戦闘ログが補正内訳を明示する
- src/core/observation.ts: projectEventForViewer(event, viewer, beforeState, afterState) を新設し、engine.ts からも再エクスポート。God・決着後・霧なしと戦闘以外のイベントは同じオブジェクトを返す。霧ありの進行中の近接・長距離戦闘では、標的マスが操作前後どちらの visibleTiles にもなければ forestReduction・defenseReduction を 0、攻撃元（近接は操作前の攻撃側の位置、長距離は fromTile）が前後どちらにもなければ hillBonus（長距離は attackerForestReduction・attackerDefenseReduction も）を 0 にする。与ダメ・反撃ダメ・撃破・進入は保つ。projectEventsForPlayer はフィルタ後にこれを適用する。
- src/web/controller.ts: LogEntry に textByViewer（勢力別の文言）を追加。logEntryTextForViewer(entry, viewer, status) を新設し、進行中の A・B 視点は textByViewer、God・決着後は完全文言 text を返す。visibleLog はこの文言で返すので main.ts の描画は変更不要。
- tests/mbt/f6-replay-runner.ts（f6EventLeaks）・tests/mbt/helpers/f6-engine-mutations.ts（eventMutant）: 伏せた戦闘イベントは別オブジェクトになるため、元のイベントとの対応を通し番号 seq で取るように変更。あわせて、視界外の標的・攻撃元の補正値が残っていれば漏れとして検出し、戦闘結果（与ダメ・反撃・撃破）や戦闘以外のイベントの書き換えも検出するようにした。

### S04（Minor）: 決着後も過去の秘匿ログを読めない
- src/web/controller.ts: visibleLog は God または status が Finished のとき、visibleTo で絞らずに全ログを完全文言で返す。

### Q01（Pass 2 Question）: 未探索の隣接マスへの移動拒否
- docs/decisions/decision-log.md §10 M5a-05 に追記（項目1〜4）。docs/glossary.md の M5a 節に「1歩外の敵の徴兵直後表示」「視界外との戦闘ログ（projectEventForViewer）」「未探索の隣接マスへの移動拒否」を追加し、「決着後の全公開」を更新。
- 追記した内容: 未探索の隣接マスへの StepMove が、通行不能な地形（山、または航海未解禁の海）のために ImpassableTerrain で拒否されることを、操作の妥当性検査の性質による例外として仕様上受容する。拒否文言は「進入できない地形（海または山）」で、詳細な地形名や見えていない敵部隊の ID は出さない。進行中の非手番視点には拒否理由・ログを出さない（既存実装のまま）。

### 変更していないもの
- formal 配下の 18 本の qnt、P2-UI-LAYOUT、M5b、本番素材、BGM/SE、index.html（インライン SVG favicon を維持）。

---

## 2. TDD の記録（Red の確認）

- tests/unit/core-m5a-fog.test.ts: 追加・更新した 10 件のうち 9 件が失敗。newlyRecruited が false のまま返ることと、projectEventForViewer が未定義であることが原因。newlyRecruitedShownWhenVisibleTest は既存の挙動を守る対照として、Red の時点から成功している。
- tests/unit/web-m5a-fog.test.ts: 追加した 7 件のうち 6 件が失敗（「新・行動済」「今ターン徴兵」「防衛施設-」が出る、logEntryTextForViewer が未定義、決着後の A 視点に B の建設ログが出ない）。recruitFlagShownToGodTest は対照のため成功。
- tests/unit/web-focus.test.ts: 追加した 7 件のうち 5 件が失敗（タッチの pointerup 後のマイクロタスクで解除される、TOUCH_RELEASE_FALLBACK_MS が未定義、main.ts の配線がない）。touchNewDownKeepsGuardTest と touchCancelKeyBlurTest は、既存の挙動を守るテストとして Red の時点から成功している。
- tests/mbt/f6-model.test.ts: f6RecruitFlagHiddenProjectionTest が失敗（視界外の敵部隊に false が入っていても射影エラーにならない）。
- 実 Chrome（修正前の HEAD を git archive で展開した一時コピー）: 390×844 のタッチで #10 をタップすると「選択中の部隊: なし」となり、イベント順は pointerdown(touch) > pointerup(touch) > touchend > mousedown > focusin > focusin > mouseup で、click が発火しなかった。S02 の不具合を同じ検証スクリプトで再現した。

---

## 3. 追加・更新したテスト

### 追加
- tests/unit/core-m5a-fog.test.ts
  - newlyRecruitedHiddenOnUnexploredTest
  - newlyRecruitedHiddenOnExploredTest
  - newlyRecruitedShownWhenVisibleTest
  - rangedHiddenModifiersMaskedTest
  - rangedDefenderSeesOwnTileTest
  - rangedHiddenTargetIndistinguishableTest
  - meleeHiddenModifiersMaskedTest
  - combatModifiersRevealedForGodAndFinishedTest
  - nonCombatEventsUnchangedTest
- tests/unit/web-m5a-fog.test.ts
  - recruitFlagHiddenOnBoardTest
  - recruitFlagHiddenInDetailTest
  - recruitFlagShownToGodTest
  - rangedHiddenLogMaskedTest
  - meleeHiddenLogMaskedTest
  - combatLogRevealedAfterFinishTest
  - finishedRevealsPastHiddenLogTest
- tests/unit/web-focus.test.ts
  - touchTapSequenceTest
  - touchOutsideReleaseTest
  - penUsesFallbackTimerTest
  - touchNewDownKeepsGuardTest
  - touchCancelKeyBlurTest
  - mouseKeepsMicrotaskTest
  - mainWiresTouchGuardTest
- tests/mbt/f6-model.test.ts
  - f6RecruitFlagHiddenProjectionTest

### 更新
- tests/unit/core-m5a-fog.test.ts: enemyOnUnexploredSeenTest（未探索マス上の敵の newlyRecruited の期待値を null に）
- tests/mbt/f6-model.test.ts: f6DeadUnitProjectionTest（視界外の敵として newlyRecruited を null にし、HP 0 の丸めだけを確かめる）
- 検査補助: tests/mbt/f6-state-projection.ts、tests/mbt/f6-replay-runner.ts（f6EventLeaks）、tests/mbt/helpers/f6-engine-mutations.ts（observedUnit・eventMutant）

---

## 4. 検証結果

| 項目 | 結果 |
|---|---|
| shasum -a 256 formal/*.qnt formal/witnesses/*.qnt | 18 本すべて HEAD の blob と一致（差分なし） |
| npm run typecheck | 終了 0 |
| npm run quint:check | 終了 0（262 秒） |
| npm test | 終了 0。65 ファイル・2242 件が合格 |
| npm run mbt:fresh | 終了 0。164 件が合格 |
| npm run mbt:f4:fresh | 終了 0。204 件が合格 |
| npm run mbt:f5:fresh | 終了 0。199 件が合格 |
| npm run mbt:f6:fresh | 終了 0。196 件が合格（27 種の注入ミュータントの検出を含む） |
| npm run build | 終了 0 |
| tests/regressions/itf/ | .gitkeep のみ |

### 実ヘッドレス Chrome（Google Chrome 158.0.8127.89、CDP 直接操作）
- Vite をループバックの一時ポートで起動。通常の / で初期表示と S02 を確認した。状態の固定が必要な S01・S03・S04 には、一時 HTML と main.ts のコピーに状態設定用の入口を足して使った（描画・操作ハンドラ・エンジンは本体のもの）。盤面の操作は CDP のマウス・タッチ入力で行った。
- 3 ビューポート（1440×1000 / 1280×720 / 390×844）で 82 項目すべて合格。

| 確認 | 結果（3 ビューポート共通） |
|---|---|
| S02 | 390×844 はタッチエミュレーションを有効にし、初期カーソル #5 から #10 を1回タップすると A1 を選択、続く1回のタップで #11 へ移動。イベント順は pointerdown(touch) > pointerup(touch) > touchend > mousedown > focusin > mouseup > click(touch) > focusin。1440・1280 はマウスで、1回のクリックで選択・移動できた |
| S01 | 未探索 #2 の敵新兵 B2 は data-unit-seen と HP だけを表示。「新・行動済」・data-newly-recruited は出ず、タイル詳細は「B2（勢力B、HP4）」で「今ターン徴兵」なし。God では「新・行動済」を表示（対照） |
| S03 | 未探索 #2（森・防衛施設）への射撃の A 視点ログは「先制ダメージ1。長距離反撃ダメージ2。双方生存。進入なし」で、補正内訳なし。God と B 視点（自軍マス）は「先制ダメージ1（防衛施設-1）」。歩いた後の未探索 #12 への近接攻撃も、A 視点では内訳なし、God では「防衛施設-1」 |
| S04 | B が首都 #14 に経済施設を建てた進行中は、A 視点に建設ログが出ない。A の中世解禁で科学勝利した後は、A・B どちらの視点でも、B の建設ログと射撃ログの完全文言を含む全ログ（件数がログの全件と一致）を読める |
| SVG getBBox | 各ビューポート 11 場面で、テキストと部隊マーカーの重なり 0、六角形からのはみ出し 0（許容 0.08 SVG 単位） |
| エラー | 404・console.error・pageerror・requestfailed がすべて 0。favicon はインライン SVG |

### 後片付け
- 検証用の Vite（2 ポート）、Chrome とそのプロファイル、一時 HTML・main.ts のコピー、修正前コードの展開コピー、ログ・スクリプトを削除した。最初の Chrome 実行が途中の例外で止まり Chrome が残っていたため、そのプロセスも終了させてプロファイルを削除した。
- 作業開始前の 12 月 2 日から動いていた別の Vite（このリポジトリの開発サーバー）は、本タスクで起動したものではないため停止していない。

---

## 5. 残る制約・確認事項

- S02: タッチの互換 mousedown で抑止を立て直した後、click が届かない例外的な経路では、500ms のフォールバックが世代の更新で無効になる。抑止は次の click・keydown・pointercancel・window blur まで残る。Tab による移動は keydown で先に解除されるため、カーソル同期への影響はない。実機の端末での確認は行っていない（タッチは Chrome のエミュレーションによる）。
- S03: 戦闘結果（与ダメ・反撃の有無と量）からの推測は仕様上受容した範囲。補正の名称と数値だけを伏せる。
- Q01: 未探索マスへの移動試行による通行可否の情報は、決定ログの追記どおり受容した例外とした。拒否・ヒントの経路は変更していない。
