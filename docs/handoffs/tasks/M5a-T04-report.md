# 完了報告: M5a-T04 — Web UI 霧表現・視点切替・用語集更新

- 対象仕様: docs/handoffs/tasks/M5a-T04-web-fog-ui.md
- ベースライン: e0b44c5（M5a-T04 タスク定義書）
- 方針: TDD。tests/unit/web-m5a-fog.test.ts を先に書いて Red（27 件失敗）を確認し、実装で Green にしたあと整理した。

---

## 1. 成果物

### 実装（変更許可範囲のみ）
- index.html: 戦場の霧チェックボックス（fog-enabled、既定 ON）と視点セレクト（view-mode: active / A / B / God）を追加。インライン SVG favicon は維持。
- src/web/controller.ts: ViewMode、VIEW_MODES、effectiveViewer、isReadOnlyView、observeApp、setViewMode、toggleFogEnabled、visibleLog、visibleFeedback を追加。createAppState はオプション指定（config に M4B_RULE_CONFIG など）にも対応し、従来の引数形式も維持。ログ項目に visibleTo を追加（成功時は各イベントを isEventObservableBy で A・B ごとに評価、拒否は実行側のみ、画面操作の記録は両方）。非手番視点は読み取り専用にして、盤面操作・施設・徴兵・技術・追加研究・手番終了を無効化。describeTileDetail と buildEconomyHud は projectObservation の結果だけを読む。
- src/web/board.ts: 盤面 SVG を観測射影（obs.tiles・obs.units・obs.economy）だけから描画。未探索は暗色の霧で ? のみ、探索済みは淡色で 記憶 の印とスナップショット、視界内は従来表現。1 歩外の敵部隊は未探索の下地のまま部隊マーカー（data-unit-seen）だけ重ねる。視界外の標的は 攻(?) と 射(?) にして、数値予測・反撃予測・data-ranged-counter・data-predicted-* を出さない。HUD は秘匿経済を ? で出し、data-economy-shown を付与。VP 内訳は霧ありの進行中は非公開。describeSelection も視点を受け取る。
- src/web/messages.ts: formatGameStatusSummary が視点を受け取り、残り行動枠は非公開・相手科学は ?・相手領土は確認済みのみを出す。システム文言 FogModeChanged を追加。
- src/web/focus.ts: FocusTargetId に fog-enabled・view-mode を追加し、FOCUS_ORDER を新設。
- src/web/main.ts: 霧・視点の配線。ログ・拒否表示・ヒント・選択説明・タイル詳細・HUD・状況行をすべて effectiveViewer 経由に変更。
- docs/glossary.md: M5a の用語節（戦場の霧・未探索・探索済み・視界内・スナップショット・1 歩外視認・通過時非周囲公開・手番終了周囲公開・観測射影・視点切替・秘匿経済・攻(?)・射(?)・ログの visibleTo・M4B_RULE_CONFIG・決着後の全公開）を追加。

### 変更していないもの
- formal 配下の 18 本の qnt（shasum 対象 18 本、git diff に含まれない）、src/core/、tests/mbt/、P2-UI-LAYOUT（スマホ向けレイアウト課題）。
- tests/regressions/itf/ は .gitkeep のみ。

---

## 2. 情報漏洩ゼロの担保

- 描画・詳細・HUD・状況行・選択説明は projectObservation(game, viewer) の結果だけを入力にする。ログは isEventObservableBy の結果（visibleTo）でフィルタし、表示時に現在の視点で絞る。
- 非干渉テスト（noninterferenceInitialTest / noninterferenceSelectionTest）: 視界外のマス（未探索の全マス・探索済みの真の状態）、相手の資金・科学・接続領土・遺跡数、観測外の敵部隊を書き換えても、盤面 SVG・HUD・状況行・選択説明・全マスのタイル詳細が完全一致することを確認。
- rawStateBanTest: board.ts・main.ts・messages.ts が treasury・science・connectedTiles・exploredRuinsCount・vpBreakdown・remainingSlots・maxSlotsThisTurn を直接読まないことを静的に確認。
- 未探索マスの移動先ハイライトは出さない（歩いた後の隣接マスの地形が分かるため）。攻撃・射撃のハイライトは観測できている敵部隊のマスに限る。
- 固定視点（A 視点または B 視点）で手番が交代したとき、カーソルを相手部隊の位置へ飛ばさない。

### 残る制約（正直な記載）
- 未探索の隣接マスへ実際に移動を試みると、進入できない地形なら拒否・ヒントが出る。移動の試行そのものが情報になるため、ヒントの文言を変えても防げない。無制限入力テストモードの拒否文言も同様。
- 自軍が視界外の敵へ攻撃した場合、戦闘結果のログ（先制ダメージや補正）は isEventObservableBy が自軍の戦闘として許可するため表示される。補正から標的マスの地形が推測できるが、src/core は変更禁止のため、フィルタの規則はそのまま採用した。プレビュー（攻(?)・射(?)）には出さない。
- 乱数シード（会心の判定）の表示は従来どおり。

---

## 3. 検証結果

| 項目 | 結果 |
|---|---|
| npm run typecheck | エラー 0 |
| npm test | 65 ファイル / 2218 テスト すべて合格（pretest の formal シミュレーションと MBT トレース生成を含む） |
| npm run build | 成功（dist は git 管理外） |
| formal 配下 qnt の shasum（18 本） | 計 18 本。git diff に formal・src/core・tests/mbt は含まれない |
| tests/regressions/itf/ | .gitkeep のみ |
| web テスト単体 | 11 ファイル / 299 テスト（うち新規 27）合格 |

### 実ヘッドレス Chrome 検証（Chrome 158、Vite 開発サーバ、CDP で実マウス操作）
3 ビューポート（1440x1000 / 1280x720 / 390x844）それぞれで、同一シナリオ 19 地点を計測した。

- 盤面: 4x5 と 7x7。視点は active / A / B / God を切替。霧オフにも切替。
- 操作シナリオ: 初期状態、相手手番中の A 視点（読み取り専用）、B 部隊の移動、1 歩外の敵部隊が未探索マス上に見える状態、A 部隊が歩いた後の 攻(?)、技術解禁後（6 ターン経過）の 射(?)、手番終了後の周囲公開、7x7 での 2 歩移動後。
- 計測方法: SVG の全 text 要素と部隊マーカーに getBBox を適用し、タイル内の重なりと、ヘクス外へのはみ出し（bbox の 4 隅がヘクスの内側か）を判定。

| ビューポート | 計測地点 | 計測した text・マーカー数 | 重なり | ヘクスはみ出し |
|---|---|---|---|---|
| 1440x1000 | 19 | 1491 | 0 | 0 |
| 1280x720 | 19 | 1491 | 0 | 0 |
| 390x844 | 19 | 1491 | 0 | 0 |

- 404・console.error・pageerror・loadingFailed は 3 ビューポートとも 0 件。
- 確認できた表示: 未探索（暗色・?）12 マス / 探索済み（記憶）1 マス（初期の 4x5）、未探索マス上の敵部隊（data-unit-seen=true、HP のみ）、攻(?) と 射(?) の表示、相手経済の ? 表示（data-economy-shown=false）、読み取り専用視点で操作ボタン 7 種がすべて無効、B 手番中の A 視点で相手の移動ログが出ないこと、favicon のインライン SVG が残っていること。
- 検証用の Vite と Chrome のプロセスは終了し、一時ディレクトリ（プロファイル・スクリプト・ログ）は削除済み。

---

## 4. 追加・更新したテスト

### 追加（tests/unit/web-m5a-fog.test.ts、27 件）
fogDefaultTest / initialObservationTest / unexploredNoLeakTest / exploredFrozenTest / midMoveThenEndTurnTest / unitSeenOverlayTest / meleeUnknownPreviewTest / rangedUnknownPreviewTest / visibleTargetKeepsNumbersTest / unitSeenDetailTest / exploredDetailTest / noninterferenceInitialTest / noninterferenceSelectionTest / viewModeSwitchTest / activeViewFollowsTurnTest / readOnlyGuardTest / remainingSlotsHiddenTest / vpHiddenTest / logVisibleToTest / lastRejectionHiddenTest / fogToggleTest / noFogConfigBackCompatTest / finishedRevealsAllTest / focusOrderTest / indexHtmlControlsTest / glossaryM5aTest / rawStateBanTest

### 更新（後方互換）
- tests/unit/web-board.test.ts と tests/unit/web-m4b-board.test.ts: createAppState を God 視点（全公開）に包み、M3 から M4b の描画テスト（全マス・両経済が見える前提）を意図を弱めず維持。
- tests/unit/web-boundary.test.ts: outOfScopeTest（board・controller・focus・keyboard・main・messages それぞれ）から霧を範囲外の禁止項目から外した。m4bNoUiTest は霧の語を許可、m4bIndexTechPanelTest は M5a の表記を確認する形に更新。
- tests/unit/web-controller.test.ts と tests/unit/web-m4b-controller.test.ts: HUD の vp・progress が秘匿時に null になる型に合わせて非 null 断定を追加（God 視点の値は不変）。

---

## 5. 次回確認すること
- 実機のスマホ幅での操作感（P2-UI-LAYOUT は対象外のまま）。
- 視界外への攻撃のログ表示で補正を伏せるかどうか（核側のフィルタ規則の変更が必要になるため M5b 以降で判断）。
