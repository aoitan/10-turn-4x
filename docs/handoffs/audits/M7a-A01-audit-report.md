# M7a-A01 統合再監査報告（Re-audit 1）

**Verdict `APPROVE`**

| Blocker | Major | Minor | Question |
| ---: | ---: | ---: | ---: |
| 0 | 0 | 0 | 0 |

対象は `m7a` の `73b7407462d82e61c46640f45521ce36da5922ad`。比較基準は `v0.6-m6b-approved`（`45d74d8`）。Pass 1 の Major 1・Minor 1 はともに解消し、再監査ブリーフの全項目が合格した。

## Major 1 ― 通常探索を打ち切った局の終局保証

通常探索と強制終了は別ループになっている。手数上限または通常探索の早期脱出で未決着なら、残りラウンド数を `max(1, maxTurns - turn + 1)` とし、両勢力の手番分に保留遺跡キュー件数と余裕16手を加えた予算（下限64手）で強制終了する。遺跡報酬の選択中は候補0を選び、それ以外では手番を終える。強制終了のコマンドが拒否された場合や予算を使い切って未決着の場合は例外になり、勝敗集計に戻らない。[policies.ts](../../../src/sim/policies.ts#L82)

全ケースで `grid7x7_hex`、シード `20261205`、A/B とも `noisy-heuristic`、`economicVictoryTiles: 1000`、`initialHp: 10000`、`techEnabled: false` を指定した。

| `maxTurns` | `maxTotalSteps` | 上限到達時 | 終局 | 総手数 | VP A / B |
| ---: | ---: | --- | --- | ---: | ---: |
| 100 | 320 | 26ターン目 A の `PlayerTurn`、保留0件 | `Finished`、`WinnerB`、`VpVictory`、100ターン | 470 | 10,791 / 11,941 |
| 30 | 320 | 26ターン目 A の `PlayerTurn`、保留0件 | `Finished`、`WinnerB`、`VpVictory`、30ターン | 330 | 2,461 / 2,631 |
| 100 | 5 | 1ターン目 A の `RuinsRewardChoice`、保留1件 | `Finished`、`WinnerA`、`VpVictory`、100ターン | 205 | 927 / 712 |

3局目は5手目の `EndPlayerTurn` で報酬選択に入り、上限後の6手目で `ChooseRuinsReward` の候補0を適用した。保留は0件になり B の `PlayerTurn` へ進み、7手目は B の `EndPlayerTurn` だった。3局とも `replayMatchCommands` で全手を適用でき、拒否0件。コマンドを1手ずつ適用して採取した終局状態と全フィールドが一致し、シミュレータの勝者、勝利理由、ターン、両勢力の VP・解禁技術、遺跡探索数とも一致した。

## Minor 1 ― 自動徴兵の表記と不発集計

`formatCommandShort({ kind: "Recruit" })` の実測値は `徴兵(配置先自動)`。配置先を3に指定した場合は `徴兵@3`。保存済み掃引レポートの `満杯不発` は0件で、旧指摘箇所の `徴兵(配置先自動)` は1件だった。[actions.ts](../../../src/sim/actions.ts#L96) [保存済み掃引レポート](../../reports/M7a-balance-sweep.md)

`ruins-treasury-only`、観測のみ、シード `20261225` の12手目は配置先省略で、候補 `[3, 2, 9]` の先頭に `A2` を配置した。実イベントは `UnitRecruited`（タイル3、費用8）。この局の徴兵6回に対して `RecruitMisfired` は0件、`recruitMisfireCount` も0だった。

不発が発生する局も別に検証した。霧ありの `grid3x3_hex`、シード `20261205`、`maxTurns: 15`、`economicVictoryTiles: 1000`、`initialHp: 10000`、`techEnabled: false`、`initialTreasury: 100`、`recruitCost: 0`、不発時の資金・科学還元を各10とした。全情報 MCTS は30イテレーション、ロールアウト最大12手。

| A/B の方針 | 徴兵コマンド数 | `UnitRecruited` | `RecruitMisfired` | `recruitMisfireCount` |
| --- | ---: | ---: | ---: | ---: |
| `noisy-heuristic` | 91 | 1 | 90 | 90 |
| `mcts-fullinfo` | 12 | 1 | 11 | 11 |

両方針で全徴兵の直前の配置候補と適用後イベントを照合した。不発イベントは候補0件の徴兵に各1件発生し、集計はその件数と一致した。自動配置の成功は不発に含まれなかった。

## 掃引レポートの再生成と全リプレイ

`npm run sim:balance -- --out .audit/full.md` は exit 0。10条件それぞれで全情報 MCTS 4局・観測のみ24局を実行し、計280局を再生成した。所要時間の1行（保存済み39.9秒、再生成41.6秒）を双方から除いた Markdown はバイト単位で一致した。除外後の SHA-256 は `4e2f21d2866dc960571d16de0a6a5b9afca3df5fbba48231d550b9815d145bba`。

- 冒頭の方針2行、比較表10本の見出し・説明とデータ44行、全リプレイ52件の見出しとメタデータを照合した。各箇所に対応する `infoRegime` と `fogEnabled=true` があり、欠落0件。
- 掲載された再現コマンド52件（全情報24件、観測のみ28件）を全件実行し、exit 0。コマンドが基準局も出力する場合は指定条件のブロックを選び、細則、霧、情報前提、シード・盤面、勝者、勝利理由、ターン、両 VP、コマンド抜粋と総手数を照合した。
- 重複を除いた46局についても `replayMatchCommands` で全コマンドを適用した。拒否0件、全局 `Finished`。終局と保存済みの結果・抜粋が一致した。

## Pass 2 の不変条件

| 検証 | 結果 |
| --- | --- |
| `git diff --name-only v0.6-m6b-approved..HEAD` の指定範囲 | `formal/`、`src/core/`、`src/web/`、`index.html`、`tests/mbt/` 各0件 |
| `formal/*.qnt`・`formal/witnesses/*.qnt` | 全20本のファイル名と SHA-256 が基準タグ・HEAD・作業ツリーで一致 |
| `src/web/` | 6ファイル（`board.ts`、`controller.ts`、`focus.ts`、`keyboard.ts`、`main.ts`、`messages.ts`） |
| `tests/regressions/itf/` | `.gitkeep` のみ |
| `npm run typecheck` | exit 0 |
| `npx --no-install vitest run tests/unit --configLoader runner` | exit 0、63ファイル・1,822テスト成功 |
| `npm run build -- --configLoader runner` | exit 0 |

純粋 TS の6ファイル、Web 境界、コアの純粋性をユニットテストとコードで確認した。シミュレータ内の Node I/O は CLI に限られ、`src/web/` への依存、DOM API、`Math.random`、`Date.now`、`new Date`、`enum`、parameter property の混入は0件。決定ログ §15、実装計画、用語集の情報前提と霧設定を照合した。Web UI への MCTS 組み込み、本番の `DEFAULT_RULE_CONFIG` の変更、強化学習、IS-MCTS の追加は0件。

## 隔離と後片付け

最初の型チェック、テスト、ビルド、シミュレーション、プローブから、全実行を `git archive HEAD` で OS の `TMPDIR` に展開した `m7a-reaudit1.rUou1q0u` に限定した。Node `v24.19.0`、npm `12.0.2` でコピー内に `npm ci` し、npm キャッシュと実行時の `TMPDIR` もコピー内に置いた。コピー内の `vite.config.ts` と `vitest.config.ts` の `cacheDir` にはそれぞれコピー内の `.audit/vite-cache` と `.audit/vitest-cache` の絶対パスを設定し、Vite と Vitest は `--configLoader runner` で実行した。既存 Vite（PID `73394`、ポート `5173`）への操作・接続は0件。

| 元リポジトリ・OS の測定項目 | 開始前 | 一時コピー削除後 |
| --- | --- | --- |
| `node_modules/.vite` | 存在 | 存在 |
| inode | `101535181` | `101535181` |
| mtime（Unix ナノ秒） | `1796454050541155690` | `1796454050541155690` |
| size（バイト） | `128` | `128` |
| ctime（Unix ナノ秒） | `1796454050541155690` | `1796454050541155690` |
| OS の `TMPDIR` 直下の `SANY*` | 1,134件 | 1,134件（差分 `+0`） |

元リポジトリのキャッシュの stat 差分は0。監査用の一時ディレクトリの残存は0件。作業ツリーの変更はこの報告書1件のみ。
