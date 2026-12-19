# M14-A0 Phase 0 仕様・ロードマップ監査報告

Verdict: CHANGES_REQUIRED

**Blocker 5件、Major 7件、Minor 2件。** 5層の責務分離、3島の検証分担、既存モデルを凍結したままF9を追加する方針は採用できる。実装前に解消が必要なのは、M10の移行契約、効果合成と紋章の意味論、リプレイ形式、霧下の予測表示、盤面占有率の受け入れ条件。

監査ブリーフの6観点について、仕様4本、ロードマップ、`M14-D01`〜`D06`、`M14-Q01`〜`Q06`を、作業ツリーと `HEAD ae66c0d` の現行資産に照合した。読み取り専用の仕様監査として実施した。Vitest、TLC、シミュレーション、ブラウザ操作、外部ファクトリーの再実行は未実施。ファイル変更は行っていない。 [監査ブリーフ](/Users/aoitan/workspace/100apps/10-turn-4x/docs/handoffs/audits/M14-A0-spec-audit-brief.md:1)

## Blocker

### B-01　現行の効果定義では、M10互換と旧プリセット保護を同時に満たせない

- `CombatAtkMod` は近接・遠距離の先制攻撃を対象にする。一方、現行の `iron_atk` は接続勢力の**近接先制と近接反撃**に効き、遠距離には効かない。丘の加算は手番開始位置の条件付きで**近接・遠距離の先制**に効く。両者を同じ既定フックへ移すと挙動が変わる。`iron_atk` はM10既定盤面の配置にはないため、島1の既定シナリオだけではこの回帰を検出できない。 [効果仕様 §4.1](/Users/aoitan/workspace/100apps/10-turn-4x/docs/spec/extension-architecture-and-effects.md:126) · [近接戦闘](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/resolver.ts:269) · [遠距離戦闘](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/resolver.ts:348) · [既定資源配置](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/map-graph.ts:346)
- `FirstArrivalYieldMod` の「初回領有」を額面どおりに実装すると、現行の**敵領奪取も含む新規取得時の先着収穫**が変わる。また、M10の `ore_front` は安定科学が**接続・飛び地とも +1**。同じ資源を2マス保有した場合に勢力単位で `stackKey` を除重すると、生産も減る。加えて、効果語彙は終端技術費と経済閾値に下限1を課す一方、現行の互換テストは下限0を検証している。 [効果仕様 §4.1・§4.3](/Users/aoitan/workspace/100apps/10-turn-4x/docs/spec/extension-architecture-and-effects.md:133) · [領有と先着処理](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/resolver.ts:629) · [資源産出](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/economy.ts:175) · [M9互換テスト](/Users/aoitan/workspace/100apps/10-turn-4x/tests/unit/core-m9-civ-config.test.ts:78)

**改善案。** WP-1の契約に、旧効果から新定義への対応表を置く。対象勢力、先制／反撃、近接／遠距離、発火条件、除重単位、下限を明記する。`classic_mediterranean` と島1の双方で、文明の全25組み合わせおよび代表シードを用い、合法手・拒否理由・状態・イベント順・観測・PRNGを操作ごとに旧実装と比較する。既定盤面に出ない資源バリアントと下限0は、旧プリセット用フィクスチャで検証する。表現差分を許すフィールドも比較契約に列挙する。 [島1の互換要件](/Users/aoitan/workspace/100apps/10-turn-4x/docs/spec/archipelago-flavor-and-islands.md:120) · [ロードマップ §4.2](/Users/aoitan/workspace/100apps/10-turn-4x/docs/m14-extension-roadmap.md:87)

### B-02　島3の効果と紋章に、実装結果が分かれる未定義箇所がある

- 結晶胞子株の `YieldMod(science, +1)` には、型が要求する接続・飛び地の値と首都対象の指定がない。甲殻菌床の `connectedEmpire` も、**資源マスの接続が発動条件なのか、防御を受ける部隊も接続領上に限るのか**が未定義。硬殻紋章の防御には、資源からの防御と別の対象指定が要る。毒胞子氏族は `InitialTech` と `IgnoreTerrainDefense(1)` で2枠に収まる。`CombatAtkMod` 案を採る場合は許容済みの条件に落とす必要がある。蜜露茸も、素材説明では「初着回復」、ルール本文では「接続時の自動回復強化」と発火点が異なる。 [島3の文明・資源・紋章](/Users/aoitan/workspace/100apps/10-turn-4x/docs/spec/archipelago-flavor-and-islands.md:174) · [効果語彙](/Users/aoitan/workspace/100apps/10-turn-4x/docs/spec/extension-architecture-and-effects.md:126)
- 同一 `stackKey` の解決が `Math.max` と絶対値最大の両表記で、符号が混ざる場合と同値時の発生元が決まらない。L2も、基礎値1に上書き3が一件あるときの答えが1か3か定まらない。`BreakdownEntry` には、採用した補正、上書きやクランプの実差分、秘匿された補正をどう表現するかの契約が要る。 [4レイヤー解決](/Users/aoitan/workspace/100apps/10-turn-4x/docs/spec/extension-architecture-and-effects.md:166)
- 島3は「共通または個別」「資金+4、科学+4」を代替報酬の例に挙げる。`Ruleset` は共通の即時効果を**単体**で持つ。同じ紋章を再取得したときの所持枠消費と、上限時もカード本来の即時報酬を先に適用するかも未定義。旧M5cの1候補とM10の5候補、島3の上限到達後を同じ抽選器で扱うには、プール長ごとの契約も必要。 [島3の代替報酬](/Users/aoitan/workspace/100apps/10-turn-4x/docs/spec/archipelago-flavor-and-islands.md:201) · [データ型](/Users/aoitan/workspace/100apps/10-turn-4x/docs/spec/extension-architecture-and-effects.md:53) · [現行抽選](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/ruins.ts:66)

**改善案。** 効果ごとに発生元、発動条件、適用先、評価時点、`stackKey` の比較範囲と同値時の決定順を定義する。首都指定や接続条件は既存プリミティブの型に追加できる。上限時の候補表示と適用結果を含む真理値表を作り、代替報酬を単体に絞るか、非再帰の即時効果列を許すか決める。ユニット2効果、各資源2効果、毒胞子氏族2効果、各カード2効果という島3の構成自体は維持できる。 [Mod・紋章上限の採択](/Users/aoitan/workspace/100apps/10-turn-4x/docs/decisions/decision-log.md:387)

### B-03　`ReplayRecord` が手番終了を記録できない

`commands: readonly UnitCommand[]` の `UnitCommand` には `EndPlayerTurn` がない。現行シミュレータは別のコマンド型で手番終了を持ち、専用APIへ振り分ける。現契約では、パスだけの一手番も、領有確定から遺跡選択に入る一手番も再生できない。また、可変の `rulesetId` / `scenarioId` だけでは、WP-5で定義を更新した後に同じ試合を再現できる条件が示されていない。 [リプレイ型・保存契約](/Users/aoitan/workspace/100apps/10-turn-4x/docs/spec/extension-architecture-and-effects.md:77) · [現行 `UnitCommand`](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/types.ts:124) · [現行再生経路](/Users/aoitan/workspace/100apps/10-turn-4x/src/sim/actions.ts:117)

**改善案。** `EndPlayerTurn` を含むコアのリプレイ用コマンド集合を定義し、定義改訂を内容ハッシュまたは不変リビジョンで固定する。互換枠を含む4定義で、パス、三択キュー、紋章超過、決着までの各ステップを照合する。進行途中の保存復元も対象にするなら、コマンド列の接頭辞から保留キューとPRNGを再構成する条件を§2に記載する。 [ロードマップ §4.2](/Users/aoitan/workspace/100apps/10-turn-4x/docs/m14-extension-roadmap.md:93)

### B-04　霧下の正確な戦闘予測が、秘匿した敵効果を露出させる

可視の敵を選択し、視界外の甲殻菌床だけを接続・非接続にした2状態を考える。真状態から算出した予測ダメージ、残HP、撃破バッジのいずれかが変われば、`BreakdownEntry` から発生元を消しても、戦闘前に隠れた効果を識別できる。現行コードも盤面マーカーの数値を `visible` で制限する経路と、詳細欄で `predictRangedDamage(game, …)` を呼ぶ経路を持つ。刷新時は両方を同じ観測境界に置く必要がある。 [効果仕様の秘匿・内訳](/Users/aoitan/workspace/100apps/10-turn-4x/docs/spec/extension-architecture-and-effects.md:176) · [UXの戦闘プレビュー](/Users/aoitan/workspace/100apps/10-turn-4x/docs/spec/ux-redesign-and-wireframes.md:215) · [盤面マーカー](/Users/aoitan/workspace/100apps/10-turn-4x/src/web/board.ts:433) · [詳細欄](/Users/aoitan/workspace/100apps/10-turn-4x/src/web/controller.ts:601)

**改善案。** 共通の計算式に対し、実行は真状態、UI・限定情報AIの予測は観測可能な効果だけを入力する。秘匿効果や乱数で結果が変わり得る場合は範囲または不明を返す。公開済みの戦闘後HP・実ダメージからの推論、敵の回復イベント、決着後の紋章公開、開発者向け視点を可視性表に明記する。公開観測が同じ2状態で、予測数値・ラベル・SVG/DOM属性・ログ・AI入力が一致するテストを置く。AIには盤面上の秘匿配置を含まない入力を渡す。現行 `buildAiDecisionContext` は `state.config` を渡しており、ISMCTS側の資源サニタイズを新効果全体の保護として流用するには追加契約が要る。 [現行AI入力](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/ai-runner.ts:98) · [ISMCTSの入力処理](/Users/aoitan/workspace/100apps/10-turn-4x/src/sim/determinize.ts:103) · [現行イベント射影](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/observation.ts:461)

### B-05　盤面占有率の分子が揃っておらず、実盤面を測るとゲートに届かない

現行42.5%は表示されたSVGの面積で計算している。案1の88%・78%は盤面ステージの確保領域からの見積もり。仕様どおりの `1.173:1` の盤面を等比で全体フィットすると、**UIを一切置かない場合でも**、SVG外接矩形の上限はデスクトップ約**73.3%**、モバイル約**39.4%**。この測り方ではロードマップの通常時80%・70%を達成できない。 [現行の測り方](/Users/aoitan/workspace/100apps/10-turn-4x/docs/spec/ux-redesign-and-wireframes.md:15) · [盤面比率](/Users/aoitan/workspace/100apps/10-turn-4x/docs/spec/ux-redesign-and-wireframes.md:67) · [案1の算出](/Users/aoitan/workspace/100apps/10-turn-4x/docs/spec/ux-redesign-and-wireframes.md:116) · [受け入れ値](/Users/aoitan/workspace/100apps/10-turn-4x/docs/m14-extension-roadmap.md:103)

**改善案。** 同じ画面・同じ計測式で現行と案1を比較し直す。盤面ステージ面積を採用する場合は、実盤面のフィット、全ヘクスの可視性、選択時の操作先遮蔽、実寸での可読性も個別の必須条件にする。デスクトップとモバイルの通常時・選択時について、分子、分母、遮蔽物、計測対象を仕様とロードマップで統一する。

## Major

1. **M-01　島2の初期橋梁・工業三択が再現可能な定義になっていない。** `roadThreshold: 1` と「初期通行回数1、あと1回で道路化」が食い違う。現行は初期 `traffic: 0` / `hasRoad: false` 固定で、進入時に閾値から道路状態を再計算する。橋を先に敷く案と最初の進入で開く案を別の仮シナリオにし、閾値・初期道路・補給BFS・海進入の関係を明記する。工業三択5種は名称までしか決まっていないため、対象・順序・仮の効果束を定義する。重装低機動、施設費、資源割引、即時型三択は既存語彙で表現可能。 [島2 §5.2–5.3](/Users/aoitan/workspace/100apps/10-turn-4x/docs/spec/archipelago-flavor-and-islands.md:146) · [初期化](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/engine.ts:265) · [道路化](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/resolver.ts:192)

2. **M-02　3島の本番プレイだけでは、拡張基盤の重要な分岐を通過したと判定できない。** 島3の遺跡配置・件数に、同一勢力が4回目を選べる保証がない。島3の上限到達、同種資源2マスの接続と切断、同じ紋章の再取得、同一キーと異種キーの競合、L2上書き競合は専用の小型シナリオで到達を必須にする。 `CaptureHeal` は中立地の初領有・敵領奪取・遺跡待ちからの再開を分け、森再生と接続回復が同じ部隊に効く順序を固定する。毒胞子氏族で地形防御を相殺する際は、施設・資源・紋章による防御が残るケースも必要。 [島3 §6.3](/Users/aoitan/workspace/100apps/10-turn-4x/docs/spec/archipelago-flavor-and-islands.md:193) · [現行の手番末処理](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/resolver.ts:762) · [現行の安定生産・回復順](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/resolver.ts:884)

3. **M-03　バリデータの責務と、状態遷移で守る条件が混在している。** 定義を読む `validateRuleset` / `validateScenario` は、実行中の4個目の紋章追加を検査できない。定義検証では安全な整数範囲、効果の配置先とパラメータ、ID参照、候補IDの一意性、3択を要求するプールの最小長、初期道路の整合を確認する。紋章上限は状態遷移と、保存読込がある場合は読込時にも検査する。陸マス総数の比較は経済勝利の必要条件であり、補給到達、敵の初領有で除外されるマス、10T内の資金調達もある。各勝ち筋の成立は具体的な成功トレースを別途要求する。 [静的検証仕様](/Users/aoitan/workspace/100apps/10-turn-4x/docs/spec/extension-architecture-and-effects.md:181) · [ロードマップ §4.2](/Users/aoitan/workspace/100apps/10-turn-4x/docs/m14-extension-roadmap.md:88) · [現行経済勝利判定](/Users/aoitan/workspace/100apps/10-turn-4x/src/core/resolver.ts:847)

4. **M-04　F9の有限モデルから、任意の島の保証まで広げている。** F8はM8構成のモデル。F9のTLC全探索が保証できるのは、列挙した有限盤面・入力範囲・初期条件・性質に対して。ITF-MBTは再生したトレースのTypeScript適合を確認する。任意の18効果の組み合わせへ一般化するには、抽象化が保存する性質と適用条件が必要。F9の対象を、効果合成とクランプ、紋章・三択・PRNG、M9/M10の非対称補正と偵察、公開観測が同じ二状態の非干渉に分け、それぞれに到達Witnessと検出すべき変異を登録する。盤面・効果値・キー数・キュー長・探索境界、ITFの照合フィールド、探索打ち切り時の扱いを明記する。 [保証境界 §5](/Users/aoitan/workspace/100apps/10-turn-4x/docs/spec/extension-architecture-and-effects.md:192) · [M10のF8との関係](/Users/aoitan/workspace/100apps/10-turn-4x/docs/decisions/decision-log.md:333) · [現行F8適合テスト](/Users/aoitan/workspace/100apps/10-turn-4x/tests/mbt/f8-conformance.test.ts:42)

5. **M-05　境界テストを現行のまま置くと新構成と衝突し、単純な緩和では検査漏れが生じる。** `core-purity` は直下走査なので `islands/` を拾わない。`ai.ts` が禁止するのは `EngineState`・`MapGraph`・resolver等への依存であり、観測だけを受け取る純粋な効果評価モジュールは共有できる。`ruins.ts` の固定importリストも、純粋な依存を追加する場合は意図を保って更新する。`web-boundary` は直下9ファイル固定、`../core/<file>.ts` 形式限定、`fetch(` 一律禁止で、Webサブディレクトリ・公開データAPI・配置次第では `pack.json` の読込と衝突する。WP-1/WP-6に境界移行を割り当て、再帰走査、公開APIの明示、観測経由の描画、DOM・音声・ローカルアセットI/Oの担当分離、`sim` 非参照を検査する。旧固定ID・固定文言は操作導線・ID一意性・キーボードとフォーカス復帰の検査へ移す。霧テストの非干渉、AI手番の操作禁止、遺跡キューの秘匿は保持する。 [core-purity](/Users/aoitan/workspace/100apps/10-turn-4x/tests/unit/core-purity.test.ts:22) · [AI・遺跡の依存規約](/Users/aoitan/workspace/100apps/10-turn-4x/tests/unit/core-purity.test.ts:57) · [web-boundary](/Users/aoitan/workspace/100apps/10-turn-4x/tests/unit/web-boundary.test.ts:29) · [旧DOM契約](/Users/aoitan/workspace/100apps/10-turn-4x/tests/unit/web-boundary.test.ts:136) · [Web非干渉テスト](/Users/aoitan/workspace/100apps/10-turn-4x/tests/unit/web-m5a-fog.test.ts:231)

6. **M-06　WPのDAGは非循環だが、監査と完了条件の接続が不足している。** 図のA1はWP-2だけを待ち、監査表はWP-1/2/3完了を要求する。A3は図ではWP-8を待つ一方、WP-6はSVGで公開可能。§4冒頭を各WPに適用すると、WP-1完了にはF9が必要で、F9のWP-2はWP-1完了待ちになる。各ゲートをWPまたはリリースに割り当て、A0承認を契約実装の入口にする。A1へWP-3の依存を加え、A3はSVGでのUX承認とPNG統合の追加承認を明示する。WP-3の効果対応・シムの新シナリオ入力と、WP-4の仮データをWP-5で合流させる。WP-6は仮データで進め、最終値確定後にHUD・内訳・終局を再確認する。テストゲートは `pretest` で既存トレースを生成する `npm test` と、F9の新規・負例実行コマンドを明記する。 [DAG・WP表](/Users/aoitan/workspace/100apps/10-turn-4x/docs/m14-extension-roadmap.md:10) · [共通ゲート](/Users/aoitan/workspace/100apps/10-turn-4x/docs/m14-extension-roadmap.md:78) · [監査表](/Users/aoitan/workspace/100apps/10-turn-4x/docs/m14-extension-roadmap.md:116) · [現行のテスト起動経路](/Users/aoitan/workspace/100apps/10-turn-4x/package.json:60)

7. **M-07　バランスゲートの母集団と実績の扱いが未確定。** M10の全情報・無印ミラーではA勝率45.0%、制覇21.7%、科学26.7%、経済51.7%。同じ保存レポートで、軍事文明の `heuristic / rotate` は**55.7%**で、文明±5ptの全セル合格には該当しない。島1が維持すべき過去の条件と、新たに求める合格条件を明文化する。島2・3は、`noisy-heuristic` と `ismcts` の件数・適用ゲート、席交換と文明組み合わせ、勝ち筋割合の分母、引き分け・打ち切り、点推定と信頼区間の判定方法を先に固定する。全情報N≥100・霧ありN≥500を保ち、探索・調整と最終ホールドアウトを分ける。10T VP率と平均決着ターンには合否範囲を置き、「陣地戦」「森再生シナジー」は橋梁の利用や再生の実効回復などのトレースで確認する。 [M10ホールドアウト実測](/Users/aoitan/workspace/100apps/10-turn-4x/scripts/balance-research/results/m10-phase-a-validation-final.md:16) · [M10総合判定](/Users/aoitan/workspace/100apps/10-turn-4x/scripts/balance-research/results/m10-phase-a-validation-final.md:64) · [ロードマップ §4.3](/Users/aoitan/workspace/100apps/10-turn-4x/docs/m14-extension-roadmap.md:95)

## Minor

1. **m-01　凍結資産の台帳を実ファイルに合わせる。** `formal/` 直下11本＋ `formal/witnesses/` 9本で、F0〜F8の該当 `.qnt` は計20本。仕様とロードマップの「22本」「22本以上」と一致しない。`tests/mbt/models/` の別モデル4本、ITFフィクスチャ、現存する適合テストは台帳で明示する。`f0..f8-conformance.test.ts` の連番表記は実ファイル一覧に置き換え、承認済みコミットに紐づくパスとSHA-256をゲート入力にする。監査時点で `formal/`・`tests/mbt/`・`src/core/` に `HEAD` との差分は検出されなかった。 [凍結本数の記述](/Users/aoitan/workspace/100apps/10-turn-4x/docs/spec/extension-architecture-and-effects.md:205) · [保護対象](/Users/aoitan/workspace/100apps/10-turn-4x/docs/m14-extension-roadmap.md:66)

2. **m-02　アセットの必須度と配置契約を揃える。** 表の内訳は**必須13＋任意3／島**で、本文は14＋2、ロードマップは16すべてを必須としている。想定される受け入れ範囲が39・42・48のいずれかを確定する。`bounds` は本文で要求されるが `AssetSlotEntry` にないため、`anchor` と合わせて単位・基準を指定する。Step 1のキービジュアルは、ファクトリーの対象外である大型背景まで求めるのか、既存スロットで合成する縮図を使うのかを明記する。配布衛生は `packs/` 内だけで判定すると既存 `public/assets/resources/` の原本を見落とすため、WP-0とWP-8で `public/` 全体を確認する。 [アセット配置契約](/Users/aoitan/workspace/100apps/10-turn-4x/docs/spec/asset-production-spec.md:39) · [素材一覧](/Users/aoitan/workspace/100apps/10-turn-4x/docs/spec/asset-production-spec.md:113) · [アセットゲート](/Users/aoitan/workspace/100apps/10-turn-4x/docs/m14-extension-roadmap.md:110)

## 18プリミティブと3島のカバレッジ

語彙の列挙は **常在10・キーワード4・即時4の計18**。島2・島3の主要な仕組みは、適用先と発火点を明記すれば18種の枠内で表せる見込み。M10と旧プリセットを含む互換移行には、B-01の対応表で18種への写像を確定する必要がある。 [18効果の定義](/Users/aoitan/workspace/100apps/10-turn-4x/docs/spec/extension-architecture-and-effects.md:123)

| 検証対象 | 3島で担える確認 | 追加で必須にする証拠 |
|---|---|---|
| 島1＋互換枠 | 同じM10ルールを別の `Flavor` / `AssetPack` で実行 | 同一コマンド列の逐次差分、全5文明の組み合わせ、旧資源バリアント、データからの初期化、旧5盤面の回帰 |
| 島2 | 独自盤面、初期道路、閾値1、ユニット性能、施設費、即時三択 | 開通前後の補給、移動2・HP6の初期化と徴兵、三択5種の各効果、3勝ち筋の成立トレース |
| 島3 | 地形・資源・文明・紋章をまたぐ効果合成 | 首都だけの科学増、接続防御の適用先、森回復と初領有回復、紋章3→4と複数遺跡キュー、霧の公開条件 |
| 共通エンジン／F9 | 3島で使う定義を通常の入口から実行 | 通常プレイで到達しにくい上書き競合・クランプ・未使用フックを小型ケースで通す。同じ公開観測で隠れた状態だけを変え、UI・AI・形式モデルで非干渉を照合する |

**再監査の入口。** B-01〜B-05を仕様・決定ログ・ロードマップで解消し、Major各項目に担当WPと合格証拠を割り当てる。`M14-Q01/Q02` の数値は仮値のまま試験に進められる。`Q03` は本番アセット工程の外部依存、`Q04` はWeb AI昇格の別判断、`Q05` はWP-0の整理判断、`Q06` は将来スコープとして台帳どおり扱う。 [未決事項 §6](/Users/aoitan/workspace/100apps/10-turn-4x/docs/decisions/open-questions.md:70)

