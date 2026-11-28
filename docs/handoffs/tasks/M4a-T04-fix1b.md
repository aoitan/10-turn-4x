# タスク指示書：M4a-T04-fix1b（監査 Pass 1 UI/アクセシビリティ指摘 S01・S02・S04 の修正）

- 対象フェーズ: M4a 独立監査対応（Pass 1 修正 b）
- 担当モデル: Claude Code（Sonnet 5.5）
- 参照レポート: `docs/handoffs/audits/M4a-A01-sol-report.md`
- 対象ファイル（主な編集対象）:
  - `index.html`
  - `src/web/board.ts`
  - `src/web/controller.ts`
  - `src/web/main.ts`
  - `tests/unit/web-board.test.ts`
  - `tests/unit/web-controller.test.ts`
  - `tests/unit/web-dom.test.ts`（または既存の Web DOM テスト / 新規テスト）

## 0. 厳守事項（スコープ境界）

1. **`formal/` 配下、M1〜M3 の資産、および `src/core/` 配下は変更禁止**（`M4a-T04-fix1a` で `S03`, `S05`, `S06` は完了済みのため、UI 層と Web テストのみを修正すること）。
2. **`docs/handoffs/tasks/M4a-T04-fix1a-report.md` および `docs/handoffs/reports/m4a-verification.md` は編集禁止**。
3. TDD（失敗テスト先行 → 最小実装 → リファクタ）に従い、各修正に対して明確なユニット / DOM テストを追加すること。
4. 日本語コミット規約を厳守し、**コミットメッセージにはバッククォートを含めず**、追加テスト一覧を記載すること。
5. 既存の DOM ID（`#board`, `#hud`, `#turn`, `#active-player`, `#treasury`, `#science`, `#vp`, `#slots`, `#tile-info`, `#unit-info`, `#log`, `#end-turn`, `#deselect`, `#recruit`, `#build-economic`, `#build-science`, `#build-defense`, `#sea-passable` 等）は一切削除・改名しないこと。

---

## 1. 修正対象（M4a-A01-sol-report.md より）

### 1.1 `M4a-A01-S01`（Major）：キーボード Tab フォーカス可視化と盤面カーソル同期

- **現状の問題**:
  - `index.html` 44行目で `g[data-tile-id]:focus { outline: none; }` が指定されており、ネイティブ `Tab` キーでタイルへフォーカス移動しても視覚的なフォーカスリングが見えない。
  - また `Tab` キーで別のタイルへ `focus` が移っても、`app.cursorTile` が追従せず、ハイライトされたタイルとは別のタイルに対して `Enter` / `Space` が発動する。
- **要求仕様**:
  1. `index.html`: `g[data-tile-id]:focus { outline: none; }` を撤去（または代替の高コントラストなフォーカス表示を実装）し、`g[data-tile-id]:focus-visible` および/または SVG 内の明確なフォーカスリング（高コントラスト破線・太枠など、既存の選択・カーソル枠と識別可能であること）でフォーカス中タイルが視認できるようにすること。
  2. `src/web/main.ts`（および必要に応じ `src/web/board.ts` / `controller.ts`）:
     - `boardEl` 上で `focusin` イベントを監視し、`g[data-tile-id]` がフォーカスを受け取った際に、その `data-tile-id` へ `app.cursorTile` を同期して盤面を再描画すること。
     - **注意**: 再描画（`render()`）で `boardEl.innerHTML` が差し替わる場合でも、現在フォーカスされていたタイル要素の DOM フォーカスを失わせないこと（ユーザー操作が `boardEl` 内のタイル上にある間はフォーカスを維持すること）。
     - 既存の `Esc` キー動作（`boardEl` 内のフォーカスを `blur()` してフォーカスを手放しつつ `app.cursorTile` は保持し、矢印キー移動などに備える）を壊さないこと。`Esc` 後に再び `Tab` で盤面内の任意タイルへフォーカスした際は、そのタイルへ `app.cursorTile` が同期すること。
  3. **テスト**:
     - DOM テストで、あるタイルにフォーカス（`focusin` / `focus()`）を当てた際に `app.cursorTile` がそのタイル ID へ更新され、再描画後もそのタイル要素に DOM フォーカスが維持されること、また `Enter` / `Space` がハイライト中タイル（= フォーカス中タイル）と一致して作用することを確認するテストを追加すること。
     - `Esc` でフォーカスを手放した後に `cursorTile` が維持され、別タイルへの `focusin` で再同期されるテストも追加すること。

### 1.2 `M4a-A01-S02`（Major）：SVG テキスト重なり解消・狭小ビューポート可読性・`#tile-detail` 追加

- **現状の問題**:
  1. `src/web/board.ts` 241–250行目で、3行目（`cy + 3`, font-size 11：`接続 未収` 等）と4行目（`cy + 16`, font-size 11：`[経・科・防] 回復+1` 等）の縦中心距離が 13 SVG 単位しかなく、フォントサイズ 11 の実際の描画ボックス高さ（約 14.4 単位）より狭いため、垂直方向に約 1.45 SVG 単位重なる。ユニット表示行（`uy = cy + 27` 付近）との余白も厳しい。
  2. `index.html` 24行目の `#board svg { width: 100%; height: auto; max-height: 70vh; }` により、390x844 や 1280x720 などの狭小ビューポートで 7x7 盤面がコンテナ幅や高さ制限に押し込められ、SVG 内ラベルが 3.81〜4.50 CSS px まで縮んで判読不能になる。
- **要求仕様**:
  1. **SVG 内テキスト重なりゼロ保証（`src/web/board.ts`）**:
     - `CELL`（およびヘクス座標計算・垂直オフセット・各行のフォントサイズ）を見直し、1ヘクス内に最大要素が同時表示された場合（例: 所有者＋通行回数＋道、補給＋収穫状態、`[経・科・防]` 施設バッジ＋`終領→A` または `回復+1`、ユニット記号＋HP＋移動力、`行動済`）でも、すべての SVG テキスト要素の想定バウンディングボックス同士が水平・垂直ともに重ならないよう十分な行間・横間隔を確保し、かつヘクス境界内に余裕をもって収まるようにすること。
     - `tests/unit/web-board.test.ts` の重なり検査・はみ出し検査を確認し、単なる行中心座標差ではなく実測に近い文字高さ（例: `fontSize * 1.35` 以上）＋安全マージンで全テキストペアの非重複とヘクス内包を検証する厳格なテストへ強化・追加すること。
  2. **狭小ビューポートでの可読レイアウト（`index.html` / `src/web/board.ts` / `src/web/main.ts`）**:
     - `#board` ラッパーをスクロール可能なコンテナ（`overflow: auto; -webkit-overflow-scrolling: touch;`）にすること。
     - `#board svg` には盤面サイズ（`viewBox` 幅など）に応じた最小表示幅（例えば 7x7 盤面では SVG 内最小ラベルがスクロール状態で少なくとも約 10〜12 CSS px 以上の大きさで読める程度の `min-width` を設定し、`max-height: 70vh` による極端な縮小を撤廃すること）を持たせること。狭い画面でも盤面が潰れず、パン／スクロールで全タイルを鮮明に読めるようにする。デスクトップ大画面（1440x1000 等）でもレイアウトが崩れないこと。
  3. **通常本文サイズの `#tile-detail` ライブ表示パネル追加（`index.html`, `src/web/controller.ts`, `src/web/main.ts`）**:
     - `#board` の直近（操作パネルまたは情報バー内、視認しやすい位置）に `<section id="tile-detail" aria-live="polite">` などの通常フォントサイズ（`>= 13px〜14px`）で読めるタイル詳細欄を追加すること。
     - 現在の `app.cursorTile` について、地形名、座標/ID、所有者、補給状態（本国接続/飛地/未支配）、通行回数・道路有無、収穫状態、設置済み施設一覧、遺跡状態、駐留ユニット（所有者、HP、移動力、行動状態、今ターン徴兵フラグ等）を日本語で分かりやすく一覧表示するヘルパー（例: `describeTileDetail(game, tileId)`）を `src/web/controller.ts`（または `messages.ts`）に実装し、`render()` 毎に `#tile-detail` を更新すること。
     - これにより、390x844 等のモバイル幅でも SVG スクロールに加えて常時通常フォントサイズでカーソルタイル情報を即座に確認できるようにする。

### 1.3 `M4a-A01-S04`（Minor）：ボタン実行後にボタンが disabled になった際のフォーカス喪失防止

- **現状の問題**:
  - `src/web/main.ts` で `#build-economic` / `#build-science` / `#build-defense` / `#recruit` などをキーボードまたはクリックで実行した後、`render()` によりそのボタンが `disabled = true` になると、アクティブ要素のフォーカスが `document.body` に落ちてしまう。
- **要求仕様**:
  - `src/web/main.ts`: 施設建設ボタン、徴兵ボタン（`#recruit`）、選択解除（`#deselect`）等のアクションボタンが操作され（操作前に `document.activeElement === btn` だった場合、またはボタン実行ハンドラ経由）、再描画後にそのボタンが `disabled` になった場合、`document.body` へフォーカスを落とさず、次の優先順位等で決定論的に有効な操作要素へフォーカスを移すこと：
    1. 操作可能な他の施設建設ボタンまたは `#recruit`、もしくは `#end-turn` など画面上の次に有効な操作ボタン（または現在のカーソルタイル要素 `[data-tile-id="..."]`）。いずれにしても `document.activeElement` が `BODY` にならず、キーボードユーザーが即座に操作を続行できる明確な要素にフォーカスが当たること。
  - **テスト**:
    - ボタンにフォーカスを当ててクリック/有効化を実行し、再描画後に元ボタンが `disabled` となった際、`document.activeElement` が `document.body` ではなく有効な制御要素（または現在のカーソルタイル）へ遷移していることを検証する DOM テストを追加すること。

---

## 2. 完了チェックリストとレポート提出

実装・修正完了後、以下をすべて実行し、結果を `docs/handoffs/tasks/M4a-T04-fix1b-report.md` に記録してください。

1. 変更範囲の確認（`formal/`, `src/core/`, M1〜M3 の `.qnt` が未変更であること）
2. `npm run typecheck`（exit 0）
3. `npm test`（全件 PASS・テスト件数明記）
4. `npm run build`（exit 0）
5. `ls -la tests/regressions/itf/`（`.gitkeep` のみ）
6. `git status` がクリーンになるよう、日本語コミットメッセージ（バッククォートなし・追加テスト一覧付き）でコミットすること。

レポートファイルパス: `docs/handoffs/tasks/M4a-T04-fix1b-report.md`
