# M16-A01 独立再監査報告書（Pass 2）

## 判定

必須指摘8件はすべて**解消**と判断します。新規指摘はありません。

**Blocker 0件 / Major 0件 / Minor 0件 / Question 0件**  
**総合判定：`APPROVE`**

## 必須確認項目

| 指摘 | 判定 | 根拠 |
|---|---|---|
| **M01（Major）** 非視界の攻撃元から `warPrepBonus` の有無が漏れる | **解消** | [observation.ts:628–645](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/observation.ts:628) は攻撃元が見えないとき、近接・長距離の双方でキーを除去します。[core-issue5-war-prep.test.ts:211–299](/Users/aoitan/workspace/100apps/10-turn-4x/tests/unit/core-issue5-war-prep.test.ts:211) は実攻撃と射影を使い、補正後の与ダメージを揃えた二世界で射影全体とキー集合の一致を確認します。 |
| **M02（Major）** F11で撃破後の行動・遺跡報酬が可能、MBTが行動状態を書き換えて検出しない | **解消** | [f11_war_prep_and_abilities.qnt:55–57](/Users/aoitan/workspace/100apps/10-turn-4x/formal/f11_war_prep_and_abilities.qnt:55) は生存・手数・ターン条件を `running` に集約し、全実行アクションがこれを要求します。撃破後は `idle` のみ有効です（[同:259–292](/Users/aoitan/workspace/100apps/10-turn-4x/formal/f11_war_prep_and_abilities.qnt:259)）。MBTは非Idle遷移前の両軍生存と手番を確認し、再攻撃・撃破後攻撃を拒否することを確認しています（[f11-conformance.test.ts:152–179](/Users/aoitan/workspace/100apps/10-turn-4x/tests/mbt/f11-conformance.test.ts:152)、[同:243–260](/Users/aoitan/workspace/100apps/10-turn-4x/tests/mbt/f11-conformance.test.ts:243)）。 |
| **M03（Major）** F11の霧モデルに到達不能分岐・実イベント射影の照合漏れがある | **解消** | モデルは敵部隊の可視性、攻撃元の視認、遺跡の実行主体、戦支度、公開能力を独立に扱います（[f11_war_prep_and_abilities.qnt:354–409](/Users/aoitan/workspace/100apps/10-turn-4x/formal/f11_war_prep_and_abilities.qnt:354)）。不変条件は非視界時のキー欠落、可視時の真値、遺跡イベントの本人限定、能力による予測差を明示します（[同:475–523](/Users/aoitan/workspace/100apps/10-turn-4x/formal/f11_war_prep_and_abilities.qnt:475)）。MBTは `attackUnit`・`chooseRuinsReward` と `projectEventsForPlayer` を使い、可視性と戦支度表示を分けて照合します（[f11-conformance.test.ts:320–429](/Users/aoitan/workspace/100apps/10-turn-4x/tests/mbt/f11-conformance.test.ts:320)）。キー有無条件も `(finished or attackerSeen) and warPrep > 0` に対応しています（モデル[同:394–407](/Users/aoitan/workspace/100apps/10-turn-4x/formal/f11_war_prep_and_abilities.qnt:394)、実装[observation.ts:620–645](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/observation.ts:620)）。 |
| **M04（Major）** 装備0の「育てる文明」へ切り替えても固定文明が残る | **解消** | [controller.ts:828–846](/Users/aoitan/workspace/100apps/10-turn-4x/src/web/controller.ts:828) は `resetCivToNone` 指定時に装備数に関係なく文明を無印へ戻し、[同:849–862](/Users/aoitan/workspace/100apps/10-turn-4x/src/web/controller.ts:849) は育てる文明を選んだ人間側だけに適用します。[web-issue5-abilities-ui.test.ts:143–176](/Users/aoitan/workspace/100apps/10-turn-4x/tests/unit/web-issue5-abilities-ui.test.ts:143) はA・B双方で文明ID、初期技術、視界、リプレイIDと相手側の固定文明維持を確認します。 |
| **m01（Minor）** 通常AIの従来経路が戦支度を評価しない | **解消** | [ai.ts:1125–1141](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/ai.ts:1125) と[同:1162–1175](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/ai.ts:1162) は近接・長距離のダメージに `warPrepOf(unit)` を加えます。[core-issue5-war-prep.test.ts:301–360](/Users/aoitan/workspace/100apps/10-turn-4x/tests/unit/core-issue5-war-prep.test.ts:301) は撃破・反撃死の境界を両距離で確認します。 |
| **m02（Minor）** 破損プロフィールの連番から重複UIDが発行される | **解消** | [civ-abilities.ts:427–440](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/civ-abilities.ts:427) は安全整数範囲と次回採番余裕を検査し、[同:449–455](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/civ-abilities.ts:449) は衝突時に未使用番号へ復旧します。UID解析と `nextItemSeq` の復旧は[同:626–629](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/civ-abilities.ts:626)、[同:669–672](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/civ-abilities.ts:669)。回帰テストは復元・連続採番・保存再読込・追加採番を含みます（[core-issue5-civ-abilities.test.ts:190–249](/Users/aoitan/workspace/100apps/10-turn-4x/tests/unit/core-issue5-civ-abilities.test.ts:190)）。 |
| **m03（Minor）** 満杯保留ドロップを解決せず次の試合へ進める | **解消** | [main.ts:339–359](/Users/aoitan/workspace/100apps/10-turn-4x/src/web/main.ts:339) は保留状態を維持し、開始操作を止めて選択UIを再表示します。[同:1586–1593](/Users/aoitan/workspace/10-turn-4x/src/web/main.ts:1586)、[同:1616–1624](/Users/aoitan/workspace/100apps/10-turn-4x/src/web/main.ts:1616)、[同:1748–1755](/Users/aoitan/workspace/100apps/10-turn-4x/src/web/main.ts:1748) は出陣・やり直し・再戦をブロックし、セットアップでも開始ボタンを無効化します（[同:867–875](/Users/aoitan/workspace/100apps/10-turn-4x/src/web/main.ts:867)）。画面を閉じた後の選択UIは[ screens.ts:178–184](/Users/aoitan/workspace/100apps/10-turn-4x/src/web/screens.ts:178)にあります。 |
| **m04（Minor）** ISMCTS候補生成に能力の費用軽減が反映されない | **解消** | [ismcts.ts:242–250](/Users/aoitan/workspace/100apps/10-turn-4x/src/sim/ismcts.ts:242) は `s.playerAbilities` を費用計算状態へ渡します。[同:253–289](/Users/aoitan/workspace/100apps/10-turn-4x/src/sim/ismcts.ts:253) の研究・施設候補判定はその状態で必要費用を計算します。回帰テストは軽減後ちょうどと1不足を確認します（[core-issue5-civ-abilities.test.ts](/Users/aoitan/workspace/100apps/10-turn-4x/tests/unit/core-issue5-civ-abilities.test.ts) のM16-A01-m04テスト）。 |

## 新規指摘・未確認項目

- 新規指摘：**なし**。
- ブラウザでの再操作、実機確認、今回のテスト再実行は行っていません。読み取り専用のため、実装報告・検証成果物とソース／テストの静的照合に限定しています。
- 検証成果物ではF11 TLCが2モデルとも `queued=0`、固定Witness 5本一致、F11 fresh MBTが6/6、F9 fresh MBTが37/37と記録されています（[summary.json:190–323](/Users/aoitan/workspace/100apps/10-turn-4x/artifacts/f11-suite/summary.json:190)、[project-status-m16.html:799–800](/Users/aoitan/workspace/100apps/10-turn-4x/docs/reports/project-status-m16.html:799)）。これらは今回の独立した再実行結果ではありません。
- 保留ドロップは画面間で保持されますが、再読み込みをまたぐ保留状態の永続化は確認対象外です。開発者ドロワー経由の操作も実画面では未確認です。

**最終件数：Blocker 0 / Major 0 / Minor 0 / Question 0 — `APPROVE`**