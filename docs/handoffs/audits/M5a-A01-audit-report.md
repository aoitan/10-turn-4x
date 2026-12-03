# M5a-A01 統合再監査報告書

**最終判定 APPROVE**  
**未解決は Blocker 0 件、Major 0 件、Minor 0 件、Question 0 件。**

監査対象は `git archive HEAD` で展開した `f3cb53fe638b15438bca71944efb3ea5c34f06c0`。HEAD の追加は再監査指示書で、修正本体は親コミット `bc67c5355486b6980f0ff1445c0b5b40686e1053`。Pass 1 の S01〜S03（Major）と S04（Minor）は一次実測で解消を確認した。Pass 2 の Q01 は仕様上の例外として明文化され、実際の UI と一致した。[再監査指示書](M5a-A01-reaudit1-brief.md) · [Pass 1](M5a-A01-sol-report.md) · [Pass 2](M5a-A01-luna-report.md)

## Pass 1・Pass 2 の指摘ごとの結果

### S01 — 視界外の敵新兵の徴兵直後フラグ

- `projectObservation` は霧あり・進行中の `Unexplored` と `Explored` の敵を位置・HP つきで観測できる場合も `newlyRecruited: null` にする。両状態で敵部隊の位置・HP を固定して真値を反転した観測 JSON は一致した。F6 の `f6RecruitFlagHiddenProjectionTest` は視界外への非 `null` 混入の拒否を確認した。[観測射影](../../../src/core/observation.ts#L301) · [観測の回帰テスト](../../../tests/unit/core-m5a-fog.test.ts#L410) · [F6 射影検査](../../../tests/mbt/f6-state-projection.ts#L217) · [F6 回帰テスト](../../../tests/mbt/f6-model.test.ts#L160)
- Chrome の 4×5 で A から 1 歩外・未探索の #2 に B2（HP4）を配置した。盤面に `data-unit-seen` と HP、詳細欄に「B2（勢力B、HP4）」が出た。「新・行動済」「今ターン徴兵」、`data-newly-recruited` はいずれも出ず、Chrome 内の A 観測 JSON もフラグ反転前後で一致した。対照として God で #2、A から視界内の #1、科学勝利後の A で #2 を調べ、盤面・詳細とも徴兵直後表示が出た。[盤面](../../../src/web/board.ts#L218) · [詳細](../../../src/web/controller.ts#L341)

### S02 — タッチ入力の初回タップ

- 390×844 の通常画面でタッチを有効化し、初期カーソル #5 から #10 への 1 タップで A1 を選択し、#11 への 1 タップで A1 を移動した。Chrome が配信した対象クリックは `touch/#10`、`touch/#11` の各 1 回。デスクトップ 2 サイズでもマウスで各 1 回だった。
- 盤面内から盤外へドラッグして離し、誤選択が起きず、次の Tab でフォーカスとカーソルが #10 に揃い、Enter で A1 を選択できた。Chrome のモバイルエミュレーションではドラッグ中に `pointercancel`、デスクトップでは盤外の `pointerup` を記録した。クリックのないタッチ `pointerup` 後の 500 ms フォールバックは単体テストで確認した。コードでは `pointerType` によるタイマー選択、互換 `mousedown` での抑止、キー入力での解除を確認した。[フォーカスガード](../../../src/web/focus.ts#L110) · [イベント配線](../../../src/web/main.ts#L236) · [盤外リリースの単体テスト](../../../tests/unit/web-focus.test.ts#L427)

### S03 — 視界外の戦闘補正をログから除去

- `projectEventsForPlayer` は可視イベントを選んでから `projectEventForViewer` で補正をマスクする。操作前後とも視界外の標的は森・防衛施設の軽減が 0、視界外の攻撃元は丘加算が 0。長距離戦闘では視界外の攻撃元の反撃に対する森・防衛施設の軽減も 0。与ダメージ・反撃・撃破・進入は保持する。Web は勢力別の `textByViewer` を使い、God と決着後は保存した全文を読む。マスクの数値・視点・対照ケースは回帰テストで確認した。[イベント射影](../../../src/core/observation.ts#L422) · [ログ文言](../../../src/web/controller.ts#L401) · [回帰テスト](../../../tests/unit/core-m5a-fog.test.ts#L466)
- Chrome で A0@#5 から未探索 #2 の B1 へ実射撃した。平地は A に「先制ダメージ2。反撃なし」、森＋防衛施設は「先制ダメージ1。長距離反撃ダメージ2」。A のどちらのログにも対象の地形名・施設名は出ず、森＋施設の God と B（標的は自軍の視界内）では「森-1・防衛施設-1」が出た。射撃前は `射(?)` で予測ダメージ属性なし。
- 丘＋防衛施設の #5 からの対照射撃では、B から #5 が視界外で、B のログは `丘+` と反撃側の補正内訳を伏せた。A から見える #5 の丘・防衛施設だけは A に出た。God は両マスの補正を表示した。#10→#11 の後の未探索 #12 への近接戦闘でも `攻(?)`、A の補正マスク、God の補正表示を確認した。与ダメージや反撃の有無から得られる情報は M5a-05 の公開範囲に入る。[M5a-05](../../decisions/decision-log.md#L187) · [用語集](../../glossary.md#L291)

### S04 — 決着後に過去の秘匿ログを全公開

- `visibleLog` は `Finished` または `God` で過去ログ全件を保存時の全文で返す。Chrome では B が #14 に経済施設を建て、進行中の B には建設ログが表示された。進行中の A にはログも施設属性も出ず、#14 の記憶マスの SVG は建設の前後で完全一致した。A が中世を解禁して科学勝利すると、A・B とも建設ログ、補正を含む射撃ログなど、保存された 11 件すべてを順序と全文込みで読めた。[ログの公開条件](../../../src/web/controller.ts#L428)

### Q01 — 未探索の隣接マスへの移動拒否

- M5a-05 と用語集は、移動の試行で通行可否が伝わることを受容し、通行不能時の共通文言、詳細な地形名と未視認の敵 ID の非表示、非手番への拒否情報の非公開を明記している。[M5a-05](../../decisions/decision-log.md#L187) · [用語集](../../glossary.md#L292)
- Chrome で A1@#12 から未探索の隣接 #13 へ試行した。通常モードでは到達不可のヒントが出た。無制限入力テストモードの `StepMove` は `ImpassableTerrain` で拒否され、「進入できない地形（海または山）（マス 13 は通行できない）」が A の拒否欄とログに出た。進行中の B への切替で拒否理由・ヒント・拒否ログは表示されなかった。[移動の妥当性検査](../../../src/core/validation.ts#L167) · [拒否の公開範囲](../../../src/web/controller.ts#L439)

## 実ヘッドレス Chrome

Google Chrome `158.0.8127.89` を一時プロファイルで起動し、ループバックの Vite を CDP で操作した。初期表示、視点・霧の切替、マウス・タッチ・キー操作は通常の `/` で確認した。配置、地形、移動力、資金、科学を固定するケースは、隔離コピー内で HTML と `main.ts` を複製し、状態を設定する監査用の入口だけを追記した。戦闘・建設・中世解禁は画面を操作して発生させた。

| ビューポート | SVG 場面数 | テキスト / 部隊マーカー | 重なり / ヘクス外 | HTTP 404 / console.error / pageerror / リクエスト失敗 |
| --- | ---: | ---: | ---: | ---: |
| 1440×1000 | 18 | 1,134 / 57 | 0 / 0 | 0 / 0 / 0 / 0 |
| 1280×720 | 18 | 1,134 / 57 | 0 / 0 | 0 / 0 / 0 / 0 |
| 390×844（タッチ） | 18 | 1,134 / 57 | 0 / 0 | 0 / 0 / 0 / 0 |

`document.fonts.ready` 後に全 SVG `text` と部隊マーカーの `getBBox()` を採取し、別マスも含めた全ボックス対の交差と、各ボックスの四隅の六角形への内包を判定した。許容誤差は 0.08 SVG 単位。背景と装飾枠を除く。18 場面は 4×5 の初期表示・選択・移動・B・God・霧 OFF、7×7 の霧 ON・God、新兵の未探索・God・視界内・決着後、未知射撃 3 条件、秘匿建設後、科学勝利後、未知近接。全サイズでインライン SVG favicon、4×5 の初期視認（未探索 12、探索済み 1、視界内 7）、非手番での行動枠と相手経済の秘匿、行動ハイライトと手番終了操作の抑止を確認した。390×844 は Chrome のタッチエミュレーションによる測定。

## 形式モデルとスコープ

隔離コピーの `formal/` を再帰列挙して SHA-256 を採取した。18 本すべてが HEAD と修正前 `0962287` の Git blob、および M5a 検証記録の値に一致。うち既存 16 本は M4b 検証記録と `1879e23`、F6 の 2 本は導入時の `356b54e` とも一致した。[M4b 検証記録](../reports/m4b-verification.md) · [M5a 検証記録](../reports/m5a-verification.md)

| ファイル | 実測 SHA-256 |
| --- | --- |
| `formal/f0_mvp_integrated.qnt` | `e5fea21894d009c6bc4eb270d18798346fd265033d49e3ae592770089ae54ef1` |
| `formal/f1_turn_movement.qnt` | `3a99a517aa86bc6cda7dfe5e0aa526d8432212b64156976658710b7f4804d132` |
| `formal/f1_turn_types.qnt` | `2cd0167ff924354cebe52a555df65d3b94ac23976fe0e06e50949b00c4fca14c` |
| `formal/f1_turn_types_tests.qnt` | `cdd3c51b77de52a2bd6f6af501f0c1da2e6b6e2056fd3c5b75d73e585975277c` |
| `formal/f2_road_supply.qnt` | `8eb25f2d0f5df53bf65c1c75caceef62d5925d362371fa458b605f904a4cd9db` |
| `formal/f3_economy_turn.qnt` | `eebccb550846f54b2d41d60d4daf36a0fbce215dba7d694484457e27bf015c6e` |
| `formal/f4_domestic_combat.qnt` | `cd5d43dcb1fed61fbdc0d6ab7404ca2f537791b2b3159b17483f7af748cea836` |
| `formal/f5_tech_ranged.qnt` | `7e5c0e5b35d87788a023716808d2a470f92ad061f7cc6684a5dd3be9b33551fe` |
| `formal/f6_hybrid_fog.qnt` | `9b64e2902814bc71e8003ca43b16f87b7d08dab7b5e4bc53d2dd4a0fc9a1563f` |
| `formal/poc_minimal.qnt` | `10e027e01cf6eb43cc78b68b5387d355af7dee126cfaf6521e2db2b0f06a6f49` |
| `formal/toolchain-smoke.qnt` | `6fd611d340ec4a382fe92cc61111a380765f24fd42513afc3e36b36c28d74c7b` |
| `formal/witnesses/f0_witnesses.qnt` | `9157bca3184bef5efbec3c3df1bdc2fad63ed17cb22a4865456be8a0d7c8c008` |
| `formal/witnesses/f1_turn_witnesses.qnt` | `ebff27e665979623c380b3229c5bf688a841804b4f59c8750edd824e17a5264c` |
| `formal/witnesses/f2_witnesses.qnt` | `484d85100946849baa75daf85f777603ea0be48e26605e7ddcee01e39d97de6a` |
| `formal/witnesses/f3_witnesses.qnt` | `cbe259c758e13d034652559be49299c8ac101cf58013bfbabc5111ea781677fb` |
| `formal/witnesses/f4_witnesses.qnt` | `0270fb760e0307590921872db11c8b8f74d3e808046004b184da502f7eccd5ff` |
| `formal/witnesses/f5_witnesses.qnt` | `dd966f50c0f2a1ce355dbaf61fd1fc679f9bc78d2cb57b1adf092b4be212df95` |
| `formal/witnesses/f6_witnesses.qnt` | `76f7f7395c0531f09d3a55c7700e4d44c1336f991fcd71c713c9c677ebebe909` |

イベント全 20 種の可視性フィルタと文言整形を静的に照合し、欠落は 0 件だった。M4b 修正完了時点からの実装差分と追跡ファイルを確認した。M5b の AI・P2-UI-LAYOUT の改修・本番素材・BGM/SE の混入は見つからなかった。既定の霧 ON と M3・M4a・M4b プリセットの霧 OFF を保ち、`src/core` の Web 逆依存や DOM・外部 I/O・時刻・非決定的乱数への新規依存は見つからなかった。F6 の独立 TLC 全探索と Witness 生成の詳細は Pass 1 を参照。Round 1 は指定の `quint:check` と MBT を再実行した。[ルール設定](../../../src/core/ruleset.ts#L167) · [Pass 1 の形式検証](M5a-A01-sol-report.md)

## 隔離コピーの再実行

実行環境は macOS 26.6.2 arm64、Node.js 24.19.0、npm 12.0.2、Temurin 21.0.13.1、Quint 0.34.0。隔離コピーで `npm ci` を実施し、Java・Quint のローカルツールをコピーした。コマンドは直列実行し、生成物の出力先と `TMPDIR` を隔離した。`npm test` は `pretest` のシミュレーション・固定シードのトレース生成を含む。Fresh の各コマンドは新規シードでトレースを生成した。

| コマンド | 終了コード | 実測時間 | 結果 |
| --- | ---: | ---: | --- |
| `npm run typecheck` | 0 | 1 秒 | TypeScript 型検査成功 |
| `npm run quint:check` | 0 | 270 秒 | 型・effect 検査、run テスト、F6 を含むシミュレーションが成功 |
| `npm test` | 0 | 342 秒 | 65 ファイル・2,204 件合格 |
| `npm run mbt:fresh` | 0 | 28 秒 | 156 件合格。Fresh 50 本、seed `186217604` |
| `npm run mbt:f4:fresh` | 0 | 135 秒 | 196 件合格。Fresh 50 本、seed `377496630` |
| `npm run mbt:f5:fresh` | 0 | 162 秒 | 191 件合格。Fresh 50 本、seed `473908100` |
| `npm run mbt:f6:fresh` | 0 | 153 秒 | 190 件合格。Fresh 50 本、seed `1161399274`。霧・観測の 27 種の注入ミュータントを検出 |
| `npm run build` | 0 | 1 秒未満 | Vite 8.3.8、21 モジュール、ビルド本体 305 ms |

前回報告の 2,242 件との差 38 件は、追跡外の生成済み Witness（F0・F1・F4・F5 各 8 本、F6 6 本）の有無による。指定コマンド完了後に元リポジトリの Witness 生成物を隔離コピーに複製し、該当する 7 ファイルの Witness テストを追加実行した。Vitest の単一ワーカーで 119 件が合格し、終了コード 0。初回の並列実行では終了時に Vite のクローズ待ち警告が出たため、単一ワーカーで再実行し、警告なしで終了した。

## 後片付け

監査用の Vite と Chrome は終了を確認し、一時 HTML・計測スクリプト・生成トレース・依存・ブラウザプロファイル・隔離コピーを削除した。全コマンドの終了後に 18 本を再ハッシュして一致を確認し、隔離 `TMPDIR` に `SANY*` の残留がないことを確認した。隔離コピーと元リポジトリの `tests/regressions/itf/` はともに `.gitkeep` のみ。元リポジトリの HEAD・ステージ・追跡ファイルに差分はなく、作業開始時との未追跡ファイルの差は本報告書 1 本。コミットは作成していない。
