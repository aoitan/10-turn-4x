# M14+ 拡張基盤・群島・UX刷新 実装ロードマップ ＆ 受け入れ条件・監査計画

> [!NOTE]
> **本書の位置づけ（ステータス区分）**
> 本書は 2026-12-13 の設計合意（[`decision-log.md`](decisions/decision-log.md) §24）に基づく次期フェーズ（M14+）の **実行計画・受け入れ条件・独立監査計画** です。
> 日程や期限ではなく、**作業間の依存関係・着手可能性・ブロッカー・検証ゲート** を基準に構成しています。

---

## 1. 並列トラック ＆ 依存関係 DAG

実装は以下の **4トラック** に分解して並行進行できる。**Track A/B/C は SVGフォールバックにより外部ブロッカー（Track D：アセットファクトリー側拡張）の完了を待たずに E2E でプレイアブル完了できる**設計とする。

```mermaid
flowchart TD
    AUD0{"監査ゲート M14-A0<br/>Phase 0 仕様監査（WP-1 完了・マージおよび後続 WP 着手の前提）"} -->|"APPROVE＋整合確認必須"| WP1
    WP0["WP-0: 事前整理・手元試作トリアージ<br/>(public/退避・濃色CSS方針確定 / A0前に先行完了 4229864)"] --> WP1["WP-1: Core 5層型・Effect実行基盤・<br/>4レイヤー解決・静的検証器"]
    WP1 --> WP2["WP-2: F9 Quintモデル・TLC・MBT・<br/>意図的変異テスト"]
    WP1 --> WP3["WP-3: COM AI ＆ M13 SIMの<br/>効果自己記述対応（非チート維持）"]
    WP1 --> WP4["WP-4: 3島 Ruleset / Scenario /<br/>Flavor データ定義"]
    WP2 --> AUD1{"監査ゲート M14-A1<br/>コア効果 & F9 監査"}
    WP3 --> AUD1
    WP4 --> AUD1
    WP3 --> WP5["WP-5: 島2・島3 二段階バランス検証<br/>& 勝利閾値・数値確定"]
    WP4 --> WP5
    WP5 --> AUD2{"監査ゲート M14-A2<br/>3島バランス & 非チートAI監査"}
    WP0 --> WP6["WP-6: 盤面主役UX(案1)・2ステップ導入・<br/>ボドゲ記号化（SVGフォールバック）"]
    WP1 --> WP6
    WP4 --> WP6
    WP6 --> WP6R["WP-6 最終再確認:<br/>WP-5確定値でHUD・内訳・終局表示を再確認"]
    WP5 --> WP6R
    WP6R --> AUD3{"監査ゲート M14-A3<br/>UX・霧秘匿・テスト移行監査"}

    EXT["Track D / WP-7 (外部ブロッカー):<br/>アセットファクトリー style/camera 拡張"] -. "理想構図の追従拡張（未完了間は現行 oblique_35 原本で先行）" .-> WP8A["WP-8 (前段): 3島 art/ 原本アセット生成<br/>(独立先行可 / src/・public/ 非接触)"]
    WP8A --> WP8B["WP-8 (後段): 決定論加工・public/assets/packs/ 配布・<br/>src/web/ 統合"]
    WP6 --> WP8B
    WP8B -. "PNG統合の追加承認" .-> AUD3
```

**ゲート割当（M-06）**：
- **A0**：`WP-0`（事前整理・配布衛生維持）は `A0` 承認前に独立先行実施し、コミット `4229864` で完了済み（依存図の `WP0`）。既着手の未完了分を含む `WP-1` は、`M14-A0` の `APPROVE` 取得と承認済み仕様との整合確認を経たうえで完了・マージし、その後に `WP-2` / `WP-3` / `WP-4` / `WP-6` 等の後続 WP を開始する（図の `AUD0 --> WP1`）。
- **A1**：WP-1・WP-2・WP-3・**WP-4** すべての完了を待つ（図の `WP2 --> AUD1`・`WP3 --> AUD1`・`WP4 --> AUD1`。WP-1 は基盤単体検証、WP-4 は4島定義を使う実比較・リプレイ検証を担い、完了条件を分離する。`m14-goal-progress.md` と一致）。なお §4 の共通ゲートのうち `F9` 関連（4.1-3）は **WP-2 の完了条件**であり、WP-1 の完了条件には含めない（WP-1 は `F0`〜`F8` 不変・既存テスト全通過のみ。循環待ちの回避）。
- **A2**：WP-5 完了時。
- **A3**：WP-6 は WP-4 の仮データで実装し、SVG先行のUX検証（実ブラウザ計測）を進める。**WP-5 の確定数値を反映した「WP-6 最終再確認」（HUD・内訳・終局表示の確定値再確認。図の `WP5 --> WP6R`）を経て `M14-A3` の本承認（SVG先行UX承認）へ進む**。WP-8 完了後に**PNG統合の追加承認**を行う（2段階承認）。したがって A3 承認の前提は WP-6 完了＋WP-5 完了である。
- **合流点**：WP-3（効果対応・シムの新シナリオ入力）と WP-4（仮データ）を WP-5 で合流させる。WP-6 は WP-4 の仮データで進め、WP-5 完了後の確定値で最終再確認を行って A3 へ合流する。

---

## 2. ワークパッケージ一覧（`WP-0` 〜 `WP-8`）

| WP | トラック | 目的 | 前提依存 | ブロッカー / 着手条件 | 主要変更対象（想定） | 完了成果物・検証 |
|---|---|---|---|---|---|---|
| **WP-0** | 準備 | 手元未コミット試作の整理と配布衛生確立 | なし（配布衛生先行・`4229864` 完了済み） | 完了済み（`4229864`。A0 承認前の先行実施として追補・台帳へ記録済み） | `public/assets/resources/` の原本を `art/` へ分離、濃色UI試作の採否整理 | `public/` 中間ファイル0、`npm run build` 通過（`4229864` で確認済み） |
| **WP-1** | Track A (Core) | 5層＋`IslandManifest` 型定義、18プリミティブ効果実行・4レイヤー解決、`BreakdownEntry`、紋章上限3＋代替ボーナス、`validateRuleset`/`Scenario`、`M10` 無劣化互換移行 | WP-0 ＋ **A0 承認** | **完了・マージ前に `M14-A0` 承認必須**（WP-0 完了も必要。クォータ待機前に着手した未コミット作業は `M14-A0` 承認内容と整合確認のうえ完了する） | `src/core/{types,ruleset,economy,ruins,civilizations,resolver,validation,observation,engine,islands/}.ts`、`tests/unit/core-purity.test.ts`（境界移行：§4.6） | **WP-1 完了条件（コア単体検証＋旧プリセット互換フィクスチャ）**：`M3`〜`M10` 既存単体・MBT全通過、Mod上限違反の `RangeError` 検出テスト、`extension-architecture-and-effects.md` §4.5 の写像表に基づく**旧プリセット用フィクスチャ**での旧実装比較（`M3_RULE_CONFIG` 互換フィクスチャ上の `grain` `0/0/0`・全旧資源バリアント・下限0一致検証は WP-1 の担当）、`core-purity` 移行。島1・`classic_mediterranean` 実定義での M10 全25文明比較・旧5盤面回帰は WP-4 の担当とする |
| **WP-2** | Track A (Formal) | 新規 Quint モデル `formal/f9_extension_effects.qnt` 作成（M9/M10＋閉じた効果語彙＋`stackKey`＋紋章代替ボーナス＋霧秘匿）、TLC正負例・Witness・MBT・変異テスト | WP-1 | WP-1 完了（`F0`〜`F8` の凍結 `.qnt` 20本は一切変更禁止） | `formal/f9_extension_effects.qnt`, `formal/witnesses/f9_witnesses.qnt`, `tests/mbt/f9-*`, `scripts/run-f9-*` | TLC全探索0エラー、`f9-conformance.test.ts` 全通過、変異全検出 |
| **WP-3** | Track A (AI/Sim) | `ai.ts`・`sim/{objectives,determinize,ismcts}.ts` から資源/遺跡文字列ハードコードを撤去し効果メタ評価へ統一 | WP-1 | WP-1 完了 | `src/core/ai.ts`, `src/sim/{objectives,determinize,ismcts}.ts`, `tests/unit/*ai*` | 霧非漏洩境界テスト（`buildAiDecisionContext` のサニタイズ境界、公開観測が同一な2状態の AI 決定一致）通過、既存M10比較ベンチの非劣化確認、シムの新シナリオ入力対応 |
| **WP-4** | Track B (Islands) | 3島（島1『星冠の白亜神域』・島2『黒煙の歯車要塞島』・島3『胞子回廊の菌糸島』）および互換 `classic_mediterranean` の `IslandManifest` データ実装 | WP-1 | WP-1 完了 | `src/core/islands/*`, `src/web/flavors/*` | **WP-4 完了条件（4島マニフェスト＋実定義比較・リプレイ）**：4定義のマニフェストが `validateIslandManifest`・`validateCoreIslandManifest` を通過、島1 vs M10 全25文明組合せの逐次比較で `M10_RULE_CONFIG` と全状態・イベント 100% 決定論一致、**`classic_mediterranean` と島1の実定義に対する M10 全25文明比較・旧5盤面回帰検証は WP-4 の担当**、4定義のリプレイ検証（§4.2-9）通過 |
| **WP-5** | Track B (Balance) | 島2・島3の仮パラメータ（ユニット能力値・道路閾値1・施設費・勝利閾値・紋章三択）を `src/sim/` 二段階検証（霧あり `noisy`/`ismcts` ＋ 全情報 `mcts-fullinfo` ＋ ホールドアウトシード）で確定 | WP-3, WP-4 | WP-3, WP-4 完了 | `scripts/balance-research/m14-*`, 島2/3 `Ruleset` 更新、`docs/reports/` | ホールドアウト検証レポート、3島ともゲート数値達成 |
| **WP-6** | Track C (UX/Web) | 採択UX案1（`100dvh` 1画面、盤面占有率は指標A `>= 82%`／指標B `>= 60%`：§4.4）、2ステップ導線（群島セレクト→島セットアップ）、タイル記号化＋`BreakdownEntry` ドック、`AssetPack` 読み込み（SVGフォールバック）、旧UIテストの新UX契約移行 | WP-0, WP-1, WP-4（最終再確認のみ WP-5） | WP-1, WP-4 完了で実装着手（Track D 不要）。A3 承認には WP-5 確定値での最終再確認が必要 | `index.html`, `src/web/{main,board,controller,flavor,effects,audio,focus,keyboard,messages}.ts`, `tests/unit/web-*.test.ts`（`web-boundary.test.ts` 移行：§4.6） | 実ブラウザ検証（`1280×800`・`390×844`）、盤面占有率（指標A・B）目標達成、霧非漏洩、WP-5 確定値反映後の HUD・内訳・終局表示の再確認 |
| **WP-7** | Track D (外部) | **外部ブロッカー**：アセットファクトリー側へ `style` プリセット（3島画風）と `camera: "top_down"` を実装・動作検証 | なし | ファクトリー側改修権限（ゲーム実装とは独立並行） | 外部アセットファクトリーサーバー | テスト生成3種が `accepted` かつトップビュー構図を満たすこと |
| **WP-8** | Track D (Assets) | 3島の本番アセット生成（**必須13スロット×3島＝39必須**＋任意3スロット×3島。計48スロット枠）・決定論加工（3–4x縮小・記憶減彩・`civ_mask`）・品質検査・`art/`/`public/assets/packs/` 登録・実ブラウザ統合検品 | `WP-6`（統合工程の前提）・`WP-7`（外部制約注記：未解消間は現行 `oblique_35` API で `art/` 原本生成を先行可） | **`art/` への原本生成は並行先行可**（`WP-7` の `style`/`camera: top_down` は外部ブロッカーのため現行API構図で先行制作し制約記録）。**`public/assets/packs/` 配布生成と `src/web/` 統合は `WP-6` 完了後に開始** | `art/<packId>/`, `public/assets/packs/<packId>/`, `scripts/assets/*` | 全必須スロット検査合格、実寸/モノクロ視認性確認、`public/` 混入0 |

---

## 3. 後続実装エージェント向けハンドオフガイド

このセッションの会話履歴を知らない実装エージェントは、**必ず以下の順**で一次資料を読んでから作業を開始すること。

1. **現行仕様の正本（M10–M13 Stage 0）**：
   - [`docs/spec/current-rules.md`](spec/current-rules.md)（現行ルール。2026-12-20 に v0.3 草案から差し替え）
   - [`docs/decisions/decision-log.md`](decisions/decision-log.md)（特に §§18–24）
   - [`docs/spec/v3-traceability.md`](spec/v3-traceability.md)
2. **M14+ 次期設計仕様（今回策定した正本群）**：
   - [`docs/spec/archipelago-flavor-and-islands.md`](spec/archipelago-flavor-and-islands.md)
   - [`docs/spec/extension-architecture-and-effects.md`](spec/extension-architecture-and-effects.md)
   - [`docs/spec/ux-redesign-and-wireframes.md`](spec/ux-redesign-and-wireframes.md)
   - [`docs/spec/asset-production-spec.md`](spec/asset-production-spec.md)
   - [`docs/decisions/open-questions.md`](decisions/open-questions.md)（§6 未決・実験待ち項目）
3. **絶対に変更禁止・保護すべき資産**：
   - [`docs/spec/game-design-v0.2.md`](spec/game-design-v0.2.md)（読取専用スナップショット）
   - `formal/` 直下の `f0`〜`f8` 系 `.qnt` 11本（`v3-traceability.md` M9節の「22本」は当時の `formal/` 全体の参照数であり、M14 凍結管理対象は本体＋Witness の20本＋補完4本）（`f0_mvp_integrated`・`f1_turn_movement`・`f1_turn_types`・`f1_turn_types_tests`・`f2_road_supply`・`f3_economy_turn`・`f4_domestic_combat`・`f5_tech_ranged`・`f6_hybrid_fog`・`f7_ruins_choice`・`f8_round_end_balance`）＋ `formal/witnesses/` 9本（`f0`〜`f8_witnesses`）＝**凍結 `.qnt` 計20本**。加えて補完モデル `tests/mbt/models/` 4本（`f4_combat_mbt`・`f5_ranged_mbt`・`f6_fog_mbt`・`f7_ruins_choice_mbt`）、ITFフィクスチャ（`tests/mbt/fixtures/`）を台帳対象とする。ゲート入力は**承認済みコミットに紐づくパスと SHA-256**。
   - `tests/mbt/` の現存する適合テスト実ファイル計6本（`tests/mbt/{f0,f4,f5,f6,f7,f8}-conformance.test.ts`。連番表記ではなく実ファイルを台帳に記録）。基準コミット `ae66c0d`
   - `src/core/ruleset.ts` の凍結履歴プリセット `M3_RULE_CONFIG` 〜 `M10_RULE_CONFIG`
4. **基本コマンド**：
   - 型検査・ビルド・全テスト：`npm run typecheck` / `npm run build` / `npm test`（`npm test` は `pretest` で既存トレースを生成してから Vitest を実行する）
   - 形式検証：`npm run formal:typecheck:f8` / `npm run formal:test:f8` / `npm run quint:verify:m8a`。F9 は WP-2 で `npm run formal:typecheck:f9` / `npm run formal:test:f9` / `npm run quint:verify:f9`（TLC）と、負例・変異実行用の `npm run formal:mutation:f9` を新設し、`npm test` の対象外の**別コマンド**として明記する（2026-12-20 追記：F9 の MBT トレース生成 `mbt:f9:traces` だけは `npm test` の `pretest` に含めた）
   - バランスシム：`npm run sim:balance` / `scripts/balance-research/`

---

## 4. 実装時の受け入れ条件（定量ゲート）

プロダクトとして完了と認められるには、以下の全ゲートを満たさなければならない。各ゲートの担当 WP／リリースは項目に明記する（個々の WP に §4 全体を適用しない。M-06）。

### 4.1 共通品質・形式検証ゲート
1. **（全WP）** `npm run typecheck`、`npm run build`、および `npm test`（`pretest` で既存トレースを生成後、全単体・property・MBTテスト）がエラー・スキップ・緩和なしで全通過すること。
2. **（全WP）** 凍結形式モデル `F0`〜`F8` の `.qnt` **計20本**（`formal/` 直下11本＋`formal/witnesses/` 9本）の SHA-256 ハッシュが承認済みコミット基準で一致し、`tests/mbt/models/` 4本・ITFフィクスチャ・現存する適合テストの既存 MBT 回帰が1件も壊れていないこと。
3. **（WP-2／A1）** 新規 **`F9`（`f9_extension_effects.qnt`）** の Quint 型検査・runテスト・TLC 網羅探索（`:f9` コマンド群、有限モデル境界は `extension-architecture-and-effects.md` §5.1.1）・Witness 照合・意図的バグ検出（負例変異テスト）が全通過すること。TLC が探索打ち切りになった場合は不合格とする。TLC が全探索で保証するのは `F9` 有限モデルが定義する盤面・パラメータ値域・同時キー数上限内の状態空間であり、MBT が保証するのは生成トレースに対する TypeScript 実装の 1 ステップ適合である。`F9` 有限モデルの境界を超える実島定義（6×6 盤面や任意組合せ）については、① `F9` で検証した代数則（可換 `min`・`stackKey` 全順序・L4クランプ・0連鎖）との対応設計、② `validateCoreIslandManifest` による静的検証、③ `fast-check` プロパティテスト、④ 島別小型 Witness によって健全性を担保する（M-04。効果値の有界集合は `M10` の `-6`/`-4` と島2・島3の仮値を含む）。
   - **検証区分**：① 静的な定義検証（`validateRuleset` / `validateScenario`）、② 実行時の不変条件（状態遷移・保存読込）、③ 小型シナリオの到達必須 Witness・変異テスト（紋章上限、同種資源2マス、同一／異種 `stackKey`、L2競合、`CaptureHeal`、森再生と接続回復の順序、`IgnoreTerrainDefense`）の3つを区別し、②③ は ① で代替しない。陸マス総数と閾値の比較は勝利到達の**必要条件**にすぎず、3勝ち筋の成立は具体的な成功トレースで別途確認する（M-02/M-03/M-04）。

### 4.2 拡張基盤・AI・リプレイゲート
各項目の担当 WP／監査ゲートを先頭に明記する（M-06）。
4. **（WP-1／A1）** `src/core/`（`islands/` データ定義除く）内に特定の島ID・資源バリアントID・文明名によるハードコード分岐が存在しないこと（静的コード検査テストで強制）。
5. **（WP-1／A1）** Mod上限（`>2`）・未知効果ID・不正グラフ・不正な `initialRoads`・基礎閾値 `< 1`・`ruinsPool` 候補ID重複・自明な到達不能勝利条件を `validateRuleset`/`validateScenario`（静的定義検証）がすべて `RangeError` で拒否すること。**紋章上限（`>3`）は定義検証では検出できないため、状態遷移（および保存読込時）の実行時不変条件として別途検査する**（M-03）。
6. **（WP-1。`F9` 側の網羅は WP-2／A1）** 紋章3個所持状態で4個目の紋章候補を選んだ場合、および同一紋章を再取得した場合に、PRNG消費とプール長が変わらず、カードの非紋章即時効果を適用したうえで `emblemOverflowFallback`（非紋章即時効果の配列）へ変換されること（真理値表 §4.2 の全4行をテスト）。
7. **（WP-1 で写像・比較基盤、WP-4 で島1・互換枠データ実装／A1）** 島1『星冠の白亜神域』および互換 `classic_mediterranean` のゲーム遷移が `M10_RULE_CONFIG`＋`grid6x6_hex` の遷移と完全に一致すること。比較は `extension-architecture-and-effects.md` §4.5 の写像表に基づき、**全25文明組合せ（5×5）・代表シード・旧5盤面（`BOARD_IDS`）・既定盤面に出ない資源バリアント（`iron_atk` 等）と下限0を再現する旧プリセット用フィクスチャ**で、操作ごとに合法手・拒否理由・状態・イベント順・観測・PRNG を旧実装と照合する（許容する表現差分は §4.5.3 に限る）。
8. **（WP-1 の `PublicRulesetView`・効果評価、WP-3 の AI 境界、WP-6 の UI 予測／A1・A3）** 霧非漏洩境界：`PlayerObservation`・`ObservedGameEvent`・`BreakdownEntry[]`・UI戦闘予測・`ai.ts`・`ismcts.ts` のいずれも未探索タイル由来の地形/資源/効果/相手三択を一切漏洩しないこと。公開観測が同一で隠れた状態のみ異なる2状態で、予測数値・`BreakdownEntry[]`・SVG/DOM属性・ログ・AI決定が完全一致すること（`extension-architecture-and-effects.md` §4.4.1）。
9. **（WP-1 でリプレイ基盤、WP-4 で4定義のデータ／A1）** リプレイ性：互換枠を含む4定義（島1〜3＋`classic_mediterranean`）の `ReplayRecord`（`EndPlayerTurn` を含む `ReplayCommand[]`、`rulesetRevision`・`scenarioRevision`＝`revision` 自身を除外し全ネストキーを **UTF-16 コード単位昇順（`a < b ? -1 : a > b ? 1 : 0`）**に整列した JSON の UTF-8 バイト列に対する32-bit FNV-1a・8桁小文字16進。既知ベクトル `"{}"`→`"5465b825"`、`'{"id":"test"}'`→`"9fddad40"`、`{id:"probe",nested:{"10":"x","2":"y"}}`→`"0e2c6007"`、`{"\uE000":1,"\u{10000}":1}`→`"361346d3"`。`ReplayRecord.rngSeed` が常に `baseConfig.rngSeed` を上書き）が `Flavor`/`AssetPack` なしで完全決定論再現できること。必須条件は次のとおり分離する：
   - **全4定義で必須**：パスのみの手番、通常コマンド、遺跡三択選択（該当プールがある定義）、終局、および**途中接頭辞再生による保存状態の再構成**（`pendingRuinsChoices`/`factionEmblems`/`fog`/`rngState` を接頭辞コマンド列再生から完全再構成し、通し再生と同位置で一致させ、さらに元の対局で記録した同位置の `pendingRuinsChoices`・`factionEmblems`・`fog`・`rngState` とも完全一致することを照合する。進行途中復元は必須契約）。
   - **島3専用フィクスチャで必須**：紋章上限3超過時の代替ボーナス変換、および同一紋章重複取得時の代替ボーナス変換（互換枠・島1（M10プール）・島2（工業プール）には紋章がないため要求しない）。

### 4.3 3島バランスゲート（`WP-5` 完了基準）
10. **（WP-4 の一致検証＋WP-5 のホールドアウト比較／A2）島1**は M10 の保存済みホールドアウト実績（`scripts/balance-research/results/m10-phase-a-validation-final.md`）を基準とし、**既存基準を無劣化で維持**する：
    - **状態遷移の完全一致**：`M10_RULE_CONFIG` と島1 の全状態遷移が完全一致すること（§4.2-7）。
    - **ホールドアウト比較での既存結果の保持**：全情報・無印ミラーで A勝率 **45.0%**、制覇 **21.7%**・科学 **26.7%**・経済 **51.7%**（3勝ち筋各 `>=15%`、経済 `<=60%`）を保持する。
    - **55.7% セルの経緯**：同レポートには軍事文明 `heuristic / rotate` の **55.7%** が含まれる。これは「文明±5pt 全セル合格」には該当しない M10 保存実績の既存セルであり、島1は**この既存値からの悪化がないこと**（新基盤による劣化の検出）を合格とする。新規に厳格化した条件は課さず、新たな合格条件は島2・島3にのみ適用する。
    - **島1 判定（再現性）**：島1は `M10_RULE_CONFIG` と全状態・イベントが 100% 決定論一致する（§4.2-7）ため、保存実績（A勝率 45.0%・軍事 55.7%）の再現性は、同シード・同設定の決定論実行で保存値と完全一致することを確認して判定する（再現の合否は一致／不一致の二値であり、統計的区間は用いない）。
11. **（WP-5／A2）島2・島3**は、探索・調整用シード群と**完全分離した未接触ホールドアウトシード群**で、次の母集団・合格基準により評価する。AI種別・件数・適用ゲートは WP-5 着手前に固定する。
    - **4対戦セル仕様表（島2・島3 各島ごとに適用）**：

      | セル | AI構成・情報 | 文明構成 | 席交換・局数 | 適用指標・合格基準 |
      |---|---|---|---|---|
      | **セル1** | `mcts-fullinfo` vs `mcts-fullinfo`（全情報） | 無印ミラー | 席交換あり、`N >= 100` | 勝敗スコア `S = (winsA + 0.5 * draws) / N` が **`45.0%〜55.0%`**。連続値スコア平均の正規近似 95%CI（`S ± 1.96 * sd / sqrt(N)`）を併記し、**CI が `[35%, 65%]` の内側に収まること**（区間チェック適用セル）。`forcedCloseCount === 0`。全決着局（`CapitalFall + ScienceVictory + EconomicVictory + VpVictory + Draw === N`）を分母に即時3種（`CapitalFall`/`ScienceVictory`/`EconomicVictory`）各 **`>= 12%`**、かつ即時3種計を分母に各 **`>= 15%`**。`VpVictory + Draw <= 40%`。平均決着ターン 島2 **`6.5〜9.5T`**／島3 **`6.0〜9.0T`** |
      | **セル2** | `noisy-heuristic` vs `noisy-heuristic`（霧ON） | 無印ミラー | 席交換あり、`N >= 500` | `S` が **`45.0%〜55.0%`**、正規近似 95%CI が **`[35%, 65%]` の内側**（区間チェック適用セル）、`forcedCloseCount === 0`、決着内訳（即時3種・`VpVictory`・`Draw`）を記録 |
      | **セル3** | `noisy-heuristic` vs `noisy-heuristic`（霧ON） | 特化4文明それぞれ vs 無印 | 席交換あり、各文明 `N >= 100`（計 `400+`） | 特化文明側のスコア勝率 **`45.0%〜55.0%`**（`50%` から `±5pt` 以内）の**点推定**＋`forcedCloseCount === 0`（区間チェックは課さず、サンプル誤差・CI は注記のみ） |
      | **セル4** | `ismcts` vs `noisy-heuristic`（霧ON） | 無印ミラー | 席交換あり、`N >= 40` | `ismcts` 側のスコア勝率 **点推定 `>= 50.0%`**、`forcedCloseCount === 0` のみ（区間チェックは課さない） |

    - **分母・引き分け・強制終了**：引き分け（正式な `Finished/Draw`）は `0.5` 点換算。全決着局の分母には `Draw` を含める。行動上限後にシムの強制終了処理で決着した局は `forcedCloseCount` として別枠で件数を併記し、**セル1〜4のすべてで `forcedCloseCount === 0`** を合格基準とする（強制終了局は正規の勝敗集計へ混ぜず、1件でも発生した時点で当該セルは不合格）。
    - **区間推定**：点推定 `S` に対し、局ごとの連続値スコア（勝 `1`・分 `0.5`・負 `0`）の標本標準偏差 `sd` から正規近似 95%CI `S ± 1.96 * sd / sqrt(N)` を併記する（Wilson 区間は引き分け `0.5` 点を扱えないため用いない）。`[35%, 65%]`（無印ミラーの 95% CI が極端な偏りの範囲を大きく外れないこと）の区間チェックは**セル1（全情報 MCTS 無印ミラー）とセル2（霧あり `noisy-heuristic` 無印ミラー）のみに適用**する。**セル3（特化文明 vs 無印）は点推定 `45.0%〜55.0%`（`±5pt`）と `forcedCloseCount === 0`、セル4（`ismcts` vs `noisy-heuristic`）は点推定 `>= 50.0%` と `forcedCloseCount === 0` のみ**を合否条件とし、区間チェックは課さない（高勝率が区間上限で不合格になるのを避ける）。
    - **メカニズム動作実績トレース**：島2は橋梁（`initialRoads` の鉄橋陸路）経由の勝利トレース、島3は `TerrainRegenerate`・`CaptureHeal`・紋章3個以上（上限超過変換を含む）を含む実勝敗トレースをイベント列で確認する。**島3 の紋章超過トレース**は、実プレイでの到達、または専用小型フィクスチャ（§4.2-9）での到達確認のいずれかで充足する（実プレイで未到達でも、フィクスチャでの到達確認を必須とする）。「陣地戦」「森再生シナジー」という質的主張を勝率だけで判定しない。

### 4.4 UX・レスポンシブ・実ブラウザゲート（`WP-6` 完了基準）
12. **（WP-6／A3）2ステップ導線**：群島セレクト（Step 1）→ 選択島セットアップ（Step 2）→ 本編 → リザルトが説明なしで完結し、別島要素が混在しないこと。
13. **（WP-6／A3）盤面占有率（同一画面・同一計測式の2指標。`ux-redesign-and-wireframes.md` §3.1 と同一定義）**：
    - **刷新前基準（B-05）**：比較は `ux-redesign-and-wireframes.md` §1・§3.1 の同一条件比較表に従う。①現行仕様上の左列表示見積（`715×609px`＝**42.52%**、`100%` ズーム）と、②実ブラウザ実測ベースライン（[`m14-ux-baseline.md`](handoffs/reports/m14-ux-baseline.md)：`1280×800`・`100%` ズーム・手元濃色試作で実効非クリップ SVG 面積率 **42.99%**（`100%` 既定）／**41.61%**（`#zoom-fit`）、`scrollHeight = 4283px`、`390×844` では `807px` 幅固定で `+417px` 横はみ出し）を区別し、**刷新前の基準値は②実測**とする。旧UIの `.board-stage` 相当領域も同一式で再計測する。
    - **同一条件の旧UI実測（`ae66c0d` ＋ 手元濃色試作、倍率 `100%`、初期スクロール `(0, 0)`。`ux-redesign-and-wireframes.md` §3.1 の比較表と同値）**：現行 UI（`100%` 既定）Desktop 指標A **44.44%**（通常・選択とも）／指標B **42.99%**（全36ヘクス可視 **不可**）、Mobile 指標A **52.52%**／指標B **49.70%**（通常・可視 **不可**、横はみ出しあり）、選択時は指標A **52.52%**／指標B **51.43%**（可視 **不可**・33/36クリップ）。スクロール条件：ページ縦スクロール `y=0`、選択時は `#board` の横自動スクロール仕様あり。現行 UI（`#zoom-fit` 押下、通常・選択とも同値）Desktop 指標A **44.44%**／指標B **41.61%**（可視 **可**）、Mobile 指標A **27.84%**／指標B **23.93%**（可視 **可**）。新 UX 案1（`fit` 既定）の目標は下記指標A・Bのとおり（Desktop 指標A `>= 82%`/`>= 75%`・指標B `>= 60%`、Mobile 指標A `>= 75%`/`>= 60%`・指標B `>= 35%`・横はみ出し `0px`）。
    - ※ `src/web/board.ts` と `index.html` の手元試作差分は WP-0/WP-6 対象の未統合試作であり、M14 仕様整合の範囲外として扱う。
    - **指標 A（非遮蔽盤面ステージ占有率＝`#board-stage`（旧UIは `.board-stage` 相当）の他UI非遮蔽可視面積 ÷ ビューポート面積）**
      - `1280×800`：通常時 **`>= 82%`**、選択時 **`>= 75%`**、縦ページスクロール発生なし（`scrollHeight <= innerHeight`）。
      - `390×844`：通常時 **`>= 75%`**、選択時 **`>= 60%`**、横はみ出し `0px`、全操作・開示要素が **`>= 44×44px`**。
    - **指標 B（ビューポート内実効非クリップSVG面積率＆100%全体可視性）**：初期 `"fit"` 状態で全36ヘクスが100%クリップされずに収まり、
      - `1280×800`：実効非クリップSVG面積率 **`>= 60%`**（刷新前実測 42.99%〔`100%` 既定〕／41.61%〔`#zoom-fit`〕比約1.4倍）
      - `390×844`：実効非クリップSVG面積率 **`>= 35%`**（等比全体フィット上限 約39.4% に対する高効率フィット、横はみ出し0）
14. **（WP-6／A3）操作性・アクセシビリティ**：キーボード操作（矢印/WASD/QEZC/`Enter`/`Space`/`Esc`）・`prefers-reduced-motion`・色覚非依存パターン（A実線/円 vs B破線/菱形）が実ブラウザで動作し、コンソールエラー `0` 件・霧非漏洩 `0` 漏れであること。

### 4.5 アセット品質ゲート（`WP-8` 完了基準）
15. **（WP-8／A3 PNG統合承認）** 全必須スロット（**13種×3島＝39**。任意3種×3島は未生成でも可でSVG／減彩代替）の `AssetPackManifest`（`bounds`・`anchor` 含む）が存在し、**`public/` 全体**（`public/assets/packs/` と既存 `public/assets/resources/` を含む。WP-0 と WP-8 で確認）に中間ファイル（`image.png`, `sheet.png`, `on_tile.png`, `manifest.json` 原本, ダウンロードURL）が一切混入していないこと。
16. **（WP-8／A3 PNG統合承認）** 全素材のライセンス来歴（Apache-2.0等）が `art/<packId>/` に保管され、実寸およびグレースケール一覧検品で隣接タイル・他ユニットとの誤認がないこと。

### 4.6 境界テストの移行責務（M-05）
既存の境界テストは新構成と衝突するため、緩和ではなく**意図を保った移行**として WP に割り当てる。

| テスト | 担当 | 移行内容 |
|---|---|---|
| `tests/unit/core-purity.test.ts` | **WP-1** | 直下走査から **`src/core/islands/` を含む再帰走査**へ変更。`effects.ts`（観測のみを受け取る純粋な効果評価モジュール）を許可対象に追加し、`ai.ts` が禁止する `EngineState`・`MapGraph`・resolver 等への依存は引き続き禁止する。`ruins.ts` の固定 import リストは、純粋な依存を追加する場合に意図（resolver 非依存）を保ったまま更新する。島ID・資源バリアントIDの文字列分岐禁止（§4.2-4）は `islands/` データ定義を除外して強制する |
| `tests/unit/web-boundary.test.ts` | **WP-6** | 直下9ファイル固定を **`src/web/flavors/` を含む再帰走査**へ変更。`../core/<file>.ts` 形式限定は公開APIの明示リスト方式へ変更し、`fetch(` の一律禁止は **静的 TS の `AssetPackManifest`（`pack.json` を `fetch(` せずビルド時に取り込む）** を採ることで維持する。純粋境界・音声隔離・`sim` 非参照は厳格に維持する |
| 旧DOM契約（`web-board.test.ts`・`web-m6a-ui.test.ts`・`web-m11-ui.test.ts` 等） | **WP-6** | 旧固定ID・固定文言の検査を、操作導線・ID一意性・キーボードとフォーカス復帰の検査へ置換する |
| `tests/unit/web-m5a-fog.test.ts` ほか霧・AI手番・遺跡キュー関連 | **WP-6（保護）** | 霧テストの非干渉、AI手番の操作禁止、遺跡キューの秘匿は**弱体化・削除せず保持**。霧非漏洩は厳格保護（A3 監査で確認） |

---

## 5. 独立監査計画

既存の「実装担当と監査担当の分離」原則（[`docs/decisions/decision-log.md`](decisions/decision-log.md) §23 実績）に従い、M14+ では **4つの独立監査ゲート（`M14-A0` 事前仕様監査 ＋ 本実装3ゲート `M14-A1`, `M14-A2`, `M14-A3`）** を設置する。

| 監査ゲート | 実施タイミング | 監査対象 | 独立監査担当が確認する必須観点 |
|---|---|---|---|
| **`M14-A0`（Phase 0 仕様監査）** | WP-1 完了・マージおよび後続 WP 着手前 | 本書および M14+ 仕様4本・決定ログ §24・進捗台帳 | Blocker 0 / Major 0 の承認（再監査）。A0 承認前に完了済みの `WP-0`（`4229864`）を前提記録とし、既着手の `WP-1` 未完了分は `M14-A0` `APPROVE` と仕様整合確認を経て完了・マージし、その後 `WP-2`〜`WP-6` を開始する |
| **`M14-A1`（コア＆形式検証監査）** | `WP-1`＋`WP-2`＋`WP-3`＋`WP-4` 完了時 | 効果エンジン・4レイヤー解決・静的検証・`F9` Quint/TLC/MBT・AI境界・4島定義の旧実装比較とリプレイ検証 | ① `F0`〜`F8` の凍結 `.qnt` 20本が1バイトも改変されていないか<br>② `F9` に空虚なPASS（前提未到達）や抜け道がないか<br>③ 意図的変異テストが全件検出されるか<br>④ 霧越しの効果内訳・紋章漏洩がないか<br>⑤ エンジン内に島/資源IDのハードコード分岐が残っていないか |
| **`M14-A2`（バランス＆シム監査）** | `WP-5` 完了時 | 島1〜3のバランス検証スクリプト・ホールドアウト結果・AI勝率 | ① 探索シードとホールドアウトシードが厳密に分離されているか<br>② `InfoRegime`（全情報 vs 霧遵守）が誤記されていないか<br>③ 島2・島3の数値改定が §4.3 の受け入れ条件（先手A 45–55%、即時勝利各12%+/15%+、VP勝利40%以下、決着ターン範囲、メカニズム動作トレース）を満たしているか。CI は §4.3 と同じ**正規近似 95% CI（`S ± 1.96 * sd / sqrt(N)`）**で、`[35%, 65%]` の区間チェックは**セル1・セル2のみ**に適用する。**セル3は点推定 `45.0%〜55.0%`（`±5pt`）、セル4は点推定 `>= 50.0%`、さらにセル1〜4のすべてで `forcedCloseCount === 0`** を合否条件とし、セル3・セル4に区間チェックは課さない |
| **`M14-A3`（UX・実ブラウザ・アセット監査）** | **Stage 1**：`WP-6` 完了＋`WP-5` 確定値での最終再確認後に **SVG先行UX承認**。**Stage 2**：`WP-8` 完了時に **PNG統合の追加承認** | 刷新UI・`1280×800`/`390×844` 実ブラウザ操作・SVG/PNG描画・配布衛生 | ① 実ブラウザで盤面占有率・44pxタップ・横はみ出し0・連打耐性・霧非漏洩を再計測<br>② 旧UIテスト更新時に「霧非漏洩・操作境界」の検査が弱体化/削除されていないか<br>③ `public/` の配布物衛生とライセンス記録が整っているか |

- **判定基準**：各監査は `Blocker` / `Major` / `Minor` で所見を報告し、`Blocker === 0` かつ `Major === 0` を満たすまで実装担当へ差し戻して再監査（`Re-audit`）を実施する。監査担当はプロダクトコードを直接編集せず、監査レポートを `docs/handoffs/audits/M14-*` へ残す。
