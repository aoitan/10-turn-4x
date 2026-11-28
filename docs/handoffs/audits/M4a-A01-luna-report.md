# M4a-A01 Pass 2 監査報告（Luna）

- 判定: **PASS（Pass 2 観点で Blocker / Major / Minor なし）**
- 監査対象: `29b7279`（`main`）。ブリーフの対象 `432653c` より後だが、`432653c..HEAD` の差分は監査ブリーフとPass 1報告書だけで、実装ファイルの差分はない。実装検査は隔離コピーの `29b7279` で実施した。
- 監査方針: Pass 1報告書は監査中に開かず、一次資料（計画、決定ログ、open questions、用語集、ソース、テスト）と再実行結果で確認した。

## 1. 拒否理由・イベント・用語整合

`COMMAND_REJECTION_REASONS` の20値すべてに、型付きの日本語文言が割り当てられ、網羅switchから `formatCommandRejection` を経て画面／ログに出る。20種の重複なし、用語集のコード名と文言一致、未知値時の例外をテストで確認した。

| # | 拒否理由 | # | 拒否理由 |
|---:|---|---:|---|
| 1 | `GameFinished` | 11 | `FriendlyOccupied` |
| 2 | `WrongPhase` | 12 | `EnemyOccupied` |
| 3 | `NotOwnUnit` | 13 | `NoEnemyAtTarget` |
| 4 | `UnitDefeated` | 14 | `RevisitInSameTurn` |
| 5 | `NoActionSlot` | 15 | `MovedBeforeBuild` |
| 6 | `NoMovementPoints` | 16 | `NotOwnedLandForBuild` |
| 7 | `AlreadyAttacked` | 17 | `FacilityAlreadyBuilt` |
| 8 | `InvalidTileId` | 18 | `InsufficientTreasury` |
| 9 | `NotAdjacent` | 19 | `InvalidRecruitTile` |
| 10 | `ImpassableTerrain` | 20 | `NewlyRecruited` |

`GAME_EVENT_KINDS` は16種の型付きイベントそれぞれに画面文言があり、イベントテーブルのキーとの完全一致と未知値例外を確認した。用語集も全種のコード名を掲載する。移動・戦闘・道路・撃破、占領、先着／安定生産、回復、施設建設／破壊、徴兵／不発、遺跡探索、手番・ターン進行、決着の各メッセージを確認した。

`UnitStepped`, `MeleeCombatResolved`, `RoadBuilt`, `UnitDefeated`, `TilesCapturedAtTurnEnd`, `PlayerTurnEnded`, `TurnAdvanced`, `FirstArrivalIncomeGranted`, `StableProductionCollected`, `UnitAutoHealed`, `FacilityBuilt`, `FacilityDestroyed`, `UnitRecruited`, `RecruitMisfired`, `RuinsExplored`, `GameEnded`。

用語集は7地形、3施設、資源・遺跡・科学、行動枠、会心、拡張VP、海トグル、徴兵と不発を記載し、M4b以降の節を未実装として明示する。`decision-log.md` §8の `M4a-01`〜`M4a-09` と `ADR-M4a-01`、`open-questions.md` のD-04/05/07/08/09およびC-03/C-04の確定内容に、確認したM4a実装・用語上の不一致はなかった。

## 2. 境界・純粋性

- `src/core` の実行コードに `Math.random`、日時、DOM、ブラウザAPI、ファイル／ネットワークIO、タイマー、プロセス依存は見つからない。`Math.random` は `rng.ts` の説明コメントにだけ現れる。コアのimportは同じコア内に閉じている。
- M4bの技術ツリー／伝播、追加研究、科学勝利、長距離攻撃、霧、AI、BGM/SEの実装・UI混入は見つからない。該当語はスコープ境界を説明する文書・境界テストに限られる。海トグルはM4aで許可された検証用機能。
- M4aエッジケーステストには、歩く前／後の建設、異種施設の重置き・同種重複拒否、費用の即時反映、占領時の防衛施設破壊と経済／科学施設存続、徴兵候補の首都優先・昇順・複数候補、不発時の費用不消費とボーナス、新規徴兵の同手番行動拒否と次手番解除、行動枠の閾値境界／手番中固定、遺跡の再占領、科学・資源の接続条件、VPタイブレーク、丘／森／防衛のダメージ下限、会心0%/100%・反撃なし・決定論、盤面鏡映対称性が含まれ、実行成功した。

## 3. 隔離コピーでの独立確認

`git archive HEAD` からリポジトリ外の一時コピーを作り、全コマンドをそのコピーで実行した。依存物とプロジェクトローカルツールのみ元チェックアウトから参照し、生成物は一時コピー内に閉じた。

| コマンド | 結果 |
|---|---|
| `npm run typecheck` | 成功 |
| `npm run quint:check` | 成功（最初はveil既定30秒制限に達したため、残存プロセスがないことを確認後、300秒制限で再実行。Quintの型検査・テスト・シミュレーション終了コード0） |
| `npm test` | 46ファイル、1,444テスト成功。pretestの固定F0/F4トレース生成も完了 |
| `npm run mbt:fresh` | 成功、156テスト。F0 freshトレース50本生成・照合 |
| `npm run mbt:f4:fresh` | 成功、196テスト。F4 freshトレース50本生成・照合 |
| `npm run build` | 成功（Vite production build） |

Git管理対象の `.qnt` 15本を確認。うち `formal/` の14本のうちM3検証報告に記録された既存12本のSHA-256は全件一致し、追加のF4形式モデルとF4 MBTモデルも存在する。`tests/regressions/itf/` は `.gitkeep` のみ。Quint / Apalache / TLC のうち、このPass 2では `quint:check` のみを実行し、Apalache/TLCは起動していない（直列実行条件に抵触する並列実行なし）。

検証後に隔離コピーを削除し、監査対象リポジトリには本報告書だけを追加する状態にした。

## 4. 指摘

Pass 2で実装上の指摘はなし。統合判定では、ブリーフ記載の対象コミット `432653c` と監査時HEAD `29b7279` の差を記録すること。両者間の実装差分はなく、追加コミットは監査用文書のみ。
