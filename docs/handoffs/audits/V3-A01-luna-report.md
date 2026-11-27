# V3-A01 Pass 2 独立監査報告（項目7〜13）

監査対象: `/Users/aoitan/workspace/100apps/10-turn-4x`  
対象項目: `docs/handoffs/audits/V3-A01-audit-brief.md` のPass 2、項目7〜13  
判定: **PASS（Minor 2件、Blocker/Major なし）**

完了報告やPass 1の判定は根拠にせず、仕様・判断記録・用語集・実装・テストと独立コマンド結果を照合した。TLC/Apalacheの全探索は再実行していない。

## 指摘

### Minor 1 — `stationedAtTurnStart` の用途説明が実装とずれる

- `docs/glossary.md` は、この値をV3-08（ターン開始時点の滞在）と説明した後、「同手番内の往復を禁じる判定の基準」と続けている。
- 仕様草案§3は `stationedAtTurnStart` を地形バフ用スナップショットとして定義する。往復禁止は `visitedThisTurn` で実装され、`src/core/validation.ts` も訪問履歴を照合する。用語集の続き方は、往復禁止にこのフィールドを使うとの誤読を招く。
- 用語集では「V3-08の地形バフ用スナップショット。往復禁止は `visitedThisTurn` で判定」と分けて記述するのが正確。

### Minor 2 — Esc後の「フォーカス解除」がDOMフォーカス解除を意味するなら未達

- 仕様草案§1はEscを「フォーカス解除（選択解除）」と表現する。`src/web/controller.ts` の `deselectUnit` は選択部隊を解除するが、`src/web/main.ts` のキー処理は操作後にカーソル位置の盤面タイルへフォーカスを戻す。
- したがって部隊選択は解除される一方、ブラウザーのキーボードフォーカスは盤面に残り、矢印キー操作を続けられる。用語集は「選択解除」と記載しており実装動作と一致するが、仕様の「フォーカス解除」をDOMフォーカスの解放と読む場合は一致しない。
- これは文言の解釈差として記録する。DOMフォーカスを盤面外へ移すのか、選択状態だけを解除して盤面操作を継続するのかを仕様・用語集で明示するとよい。

## 項目別確認

### 7. `RuleConfig` の外出し・伝播

`src/core/ruleset.ts` に `initialHp`, `attackPower`, `slotsPerTurn`, `moveLimit`, `maxTurns`, `roadThreshold`, `seaPassable` がまとまり、各値の既定値も同ファイルに集約されている。初期HPは `engine.ts`、攻撃力は `resolver.ts`、行動枠・移動力は `resolver.ts` / `validation.ts`、最大ターンは `victory.ts`、道路閾値は `resolver.ts`、海進入は `map-graph.ts` で設定値を参照する。数値の既定値は設定定義にあり、各ルール判定に同じ調整値を重複直書きしていない。

`core-t02c-ruleset-propagation.test.ts` は各設定の変更を初期化・移動・戦闘・道路・時間切れ・海進入/非領有まで確認する。`seaPassable=true` の海は進入と通行回数加算を許す一方、手番終了時にも `owner: null` を保つテストがある。設定値の1以上整数・真偽値・負のoff-board値の検証も確認した。

### 8. core境界・座標非依存・対称性

`core-purity.test.ts` は `src/core/*.ts` を走査し、DOM、Node IO、時刻、乱数、console、web importを拒否する。独立にcore全体を検索し、これらの実利用は見つからなかった。`layoutMeta` はマップ生成・描画用データとして保持されるが、coreルール処理から参照されない。

`core-t02c-property.test.ts` の `layoutMeta 非依存性` は、レイアウトを変えたグラフと通常グラフに同じ操作列を適用し、状態・イベント・拒否理由が一致することを100 runsで検証する。また座標を潰しても隣接関係が同じこと、対称盤面の勢力交換に対する可換性を確認する property test がある。対称性の対象は `grid2x4_hex` と `grid4x5_hex`。`grid3x3_hex` は非対称として区別される。

### 9. M2-v0.3スコープ

草案§3と用語集は経済・補給効果・施設建設UI・徴兵・研究/技術伝播・VP・霧・クリティカル・長距離攻撃・AI・BGM/SEをM3以降としている。core/webの実装を確認し、これらの機能実装は見当たらない。道路は通行閾値を記録・描画するだけで、README/用語集どおり効果はない。`web-boundary.test.ts` の除外語走査も通過した。

### 10. ヘクス盤面とアクセシビリティ

`BOARD_IDS` と `SELECTABLE_BOARDS` は `grid2x4_hex`, `grid3x3_hex`, `grid4x5_hex` の3種。盤面描画はSVGの六角形ポリゴンで、旧矩形セル描画はなく、各マスに `role="button"`, `tabindex="0"`, `aria-label` がある。

領有は `[A]` / `[B]` の文字と実線/破線、部隊は `●` / `◆` とID、地形は `海` / `▲山` 等の文字・記号で表す。首都、道路、終領予定、移動候補「歩」、攻撃候補「攻」、カーソルも文字や線で識別できる。各盤面のSVG・凡例・ラベルのテストがある。

### 11. キーボードと1歩停止・決着後

矢印/WASDとQEZCを盤面グラフの視覚方向に対応づけ、3盤面の隣接移動テストがある。Enter/Spaceは選択・移動・攻撃、Escは選択解除。同じ部隊を再選択/解除して1歩で止まり、別部隊に切り替えられる。`textarea` / `input` / `select` のキーを無視し、button上のEnter/Spaceはブラウザー標準動作へ渡す。

決着後は手番終了・エンジンコマンドが無効で、クリックはロック案内を返す。テストは決着後の矢印キーをカーソル移動だけに限定し、Enterでゲーム状態が変わらないことを確認する。盤面カーソルの閲覧は許可される設計。実ブラウザー上のフォーカス挙動は今回の自動コマンドでは確認していない（Minor 2参照）。

### 12. 文言・用語集

`GAME_EVENT_KINDS` は8イベント、`COMMAND_REJECTION_REASONS` は14理由。messagesテストは全イベントと勝者5種を列挙し、`assertNever` の未知値例外を確認する。拒否理由14種の文言は、用語集にコード名と完全一致文言があることをテストで照合する。勝利・引き分け・時間切れ表示もテストされている。

確認した不一致は、用語集の `stationedAtTurnStart` と訪問履歴の説明（Minor 1）。その他のイベント/拒否理由・決着文言に矛盾は見つからなかった。

### 13. 再現性・検証レポート

`docs/handoffs/reports/v3-verification.md` に記録された6個のQuintモデルSHA-256を独立計算し、すべて一致した（toolchain-smoke, poc_minimal, f1_turn_types, f1_turn_types_tests, f1_turn_movement, f1_turn_witnesses）。Node.js v24.19.0、Quint 0.34.0、Java 21.0.13.1、Apalache 0.62.4 (build 7954daf) の記載を確認。npm依存はpackage.json/package-lock.jsonで固定。TLC欄は実行時刻形式の表示値でビルド版固定値ではないことを、レポート自身が明記している。

ステップ換算は1 Quintステップを1操作と説明し、最大5操作の1手番、最大20操作＋決着後1の2ターン全探索を区別している。10ターン設定は `BOARD_2X4_HEX`・操作可能部隊の縮約・`TRACK_SNAPSHOT=false`・通行回数上限2を明記し、要約を使う不変条件や通行回数3以上の網羅に制約があると説明している。Apalacheの5ステップ有界検査、TLC全探索が主設定2ターン、別盤面/3ターン目以降未検証の範囲も記載されており、全10ターン・全盤面を検証済みと誤認させる過大主張は見当たらない。

## 独立実行ログ

- `npm run typecheck`: 成功。
- `npm test`: 成功。23 test files、514 tests。`pretest` の smoke/POCシミュレーションと50本のMBTトレース生成も完了。
- `npm run build`: 成功。Vite production build。
- 6個の `.qnt` のSHA-256: 検証レポート記載値と全件一致。
- TLC/Apalacheの重い全探索: 再実行せず、記録済み検証レポートのコマンド・境界・制約記述を監査。
- ブラウザーでの実操作・スクリーンリーダー検証: 未実施。今回の判定はソース、ユニット/propertyテスト、ビルドに基づく。

