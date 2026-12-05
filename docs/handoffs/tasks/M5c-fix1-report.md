# M5c-fix1 完了報告：M5c-A01 監査指摘（SOL-01 / SOL-02 と LUNA-01 / SOL-03）の一括是正

- 実施日: 2026-12-05
- 担当: Claude Code（Opus 5.5）
- ブランチ: m5c（push はしていない）
- 親ベースライン: 95df76b（M5c-fix1 タスク定義書の追加コミット）
- 結果: **完了**。
- formal/ 配下 20 本の .qnt は無変更（作業前に控えた SHA-256 と作業後が全 20 本で一致し、git diff も 0 件）。
- src/web/ は無変更。SOL-01 と SOL-03 は、現行実装がすでに M5b-04 と同じ境界を満たしていたため、仕様文書の明確化と境界テストの追加で解決した。

## 1. 変更内容

| ファイル | 内容 |
|---|---|
| src/core/ai.ts | scoreRuinsRewardOption のタグ加点を、評価表の自前プロパティだけを読む形（Object.hasOwn で判定し、なければ 0）に変更。EngineState と MapGraph への非依存、純粋性は維持 |
| tests/unit/core-m5c-ruins-choice.test.ts | aiScoreRuinsOptionPrototypeTagsTest を追加 |
| tests/unit/web-m5c-ruins-choice.test.ts | m5cAiPendingChoiceViewBoundaryTest を追加（import に visibleAiStatus を追加） |
| docs/decisions/decision-log.md | §12 M5c-06 に、(1) 既定の人間固定視点での完全秘匿、(2) 明示視点 A・B・God の仕様例外と AI 手番中の全視点読み取り専用、(3) God 視点の操作境界、(4) 正本の優先順位と境界テスト名を追記 |
| docs/glossary.md | M5c 節に「AI の選択待ちと人間固定視点」「明示視点切替の例外」「God 視点の操作境界」の 3 行を追加。phase 秘匿、#ruins-choice-panel、scoreRuinsRewardOption の説明を決定ログと揃えた |
| docs/handoffs/tasks/M5c-fix1-report.md | 本報告書 |

## 2. TDD の経過

### Red

- aiScoreRuinsOptionPrototypeTagsTest: 修正前の ai.ts で失敗を確認した。最初の失敗は balanced プロファイルの toString タグで、Number.isFinite が false（スコアが NaN）。
- m5cAiPendingChoiceViewBoundaryTest: 追加直後から通過した。現行の effectiveViewer（人間固定）、isReadOnlyView（AI 手番は読み取り専用）、visibleAiStatus（霧ありの進行中は AI 勢力を見ていない視点に理由を出さない）が、すでに確定仕様どおりだったため。
  - テストに検出力があることは、controller.ts の一時的な変異 2 件で確かめた（確認後すぐに元へ戻し、差分は残していない）。
  - human-vs-ai の手番視点を人間 A に固定しない変異では、「expected 'B' to be 'A'」で失敗した。
  - isReadOnlyView から AI 手番の条件を外す変異では、B 視点で「expected true to be false」となり失敗した。

### Green

- ai.ts のタグ加点を Object.hasOwn による判定へ変え、core-m5c-ruins-choice.test.ts の 50 件すべてが通過した。

### Refactor

- 追加の整理は不要と判断した。変更は 1 行の置換とコメントだけ。

## 3. 指摘ごとの解決

### Minor SOL-02 / LUNA-01（AI スコアの NaN）

- 修正後は、toString、constructor、__proto__、valueOf、hasOwnProperty の各タグについて、balanced、aggressive、science の 3 プロファイルすべてで有限のスコアになる。
- いずれもタグなしと同じスコア（+0）になり、資金 +10 の候補が 1 位に選ばれる。
- 既知タグの加点は従来どおり。science プロファイルで science タグを付けると +1 になることもテストで確認した。

### Major SOL-01（AI 側への明示視点での露出）

- 採った方針: 監査が示した 2 案のうち「A・B の明示視点を観戦用として残し、例外を受入条件と用語集に明記する」案。M5b-04 は既に明示視点を認めており、M5c だけ明示視点を無効にすると M5b と矛盾するため。
- 秘匿の範囲: 既定の手番視点（active）では、AI の選択待ち中も、AI が選び終えて人間の手番に戻った後も、パネル、候補、提示と探索のログ、思考理由をすべて秘匿する。
- 例外: 明示的に選んだ B 視点と God 視点では、観測と提示ログを閲覧できる。ただし AI 手番中はどの視点でもパネルを表示せず、選択、手番終了、盤面操作、行動ボタンはすべて無効になる。

### Question SOL-03（人間手番の God 視点）

- 人間の手番中の God 視点は、既存の isReadOnlyView の規定どおり操作を代行できる（パネルからの選択も可）。既存テスト m5cGodCanChooseTest が固定している。
- AI の手番中の God 視点は読み取り専用。m5cAiPendingChoiceViewBoundaryTest で固定した。

### M5c-T04 タスク定義書 §1-2 の扱い

- M5c-T04 の文言は書き換えていない（タスク定義書の方針どおり）。
- 実装と確定仕様の正本は decision-log.md §12 M5c-06 と glossary.md の M5c 節とした。M5c-06 (4) に、T04 §1-2 と食い違う場合は M5c-06 を優先すると明記した。M5c-A01 の再監査では、この 2 文書と本報告書を基準にしてほしい。

## 4. 追加・更新したテスト

| テスト名 | ファイル | 種別 | 確かめること |
|---|---|---|---|
| aiScoreRuinsOptionPrototypeTagsTest | tests/unit/core-m5c-ruins-choice.test.ts | 追加 | 継承プロパティ名のタグ 5 種は、3 プロファイルとも +0 扱いで有限スコアになり、高得点候補が 1 位に選ばれる。既知タグは従来どおり加点される |
| m5cAiPendingChoiceViewBoundaryTest | tests/unit/web-m5c-ruins-choice.test.ts | 追加 | 7×7・霧 ON・human-vs-ai で、AI（B）が実際に遺跡を踏破して RuinsRewardChoice で待機した状態を使い、次の (1)〜(3) を確かめる |

m5cAiPendingChoiceViewBoundaryTest で確かめる内容:

- (1) 手番視点（active）と明示 A 視点では、パネル、候補、提示ログ、思考理由が 0 件で、操作できない。
- (2) 明示 B 視点と God 視点では提示ログを閲覧できるが、inRuinsChoice は false、pendingRuinsChoice は null。選択、手番終了、盤面クリックをしても状態は進まない。
- (3) AI が ChooseRuinsReward を選んで A に手番が戻った後、A の手番視点に直前の思考理由も秘匿遺跡ログも漏れない。

既存テストの変更はない。

## 5. 検証結果

すべて終了コード 0。

| 確認 | 結果 |
|---|---|
| shasum -a 256 formal/*.qnt formal/witnesses/*.qnt | 作業前の控えと全 20 本が一致（diff 0 行） |
| npm run typecheck | 0 |
| 関連 7 ファイルの vitest（core-m5c-ruins-choice、core-m5c-property、core-purity、web-m5c-ruins-choice、web-m5b-ai、web-m5a-fog、web-boundary） | 7 files / 207 tests passed |
| npm test | 75 files / 2,671 tests passed |
| npm run build | 0（Vite build 完了） |
| tests/regressions/itf/ | .gitkeep のみ |

- mbt:f7:fresh は実行していない。タスク定義書が代替として認める npm test と npm run build の両方で確認した。
- コミット後の作業ツリーはクリーン。
