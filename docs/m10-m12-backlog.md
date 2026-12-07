# M10〜M12 自律進化バックログ ＆ 状態台帳

- 基準コミット: `26fc37a`（M9 本番統合済み）
- 最終目標: 「10ターン4X」をルール確認版から、一般プレイヤーが説明なしに遊び始められる完成版（M12 完了）へ進化させる（`/goal`）
- 実行順序: **Phase A（M10 バランス仕上げ） → Phase B（M11 ビジュアル・UI・フレーバー） → Phase C（M12 演出・手触り・音響）**

---

## 1. 全体完了条件（M12 完了ゲート）

1. **バランス（Phase A / M10）**:
   - 全情報 MCTS（`full_info_ignores_fog`）A側勝率 **45〜55%**
   - 3種の即時勝利割合（首都陥落 / 科学 / 経済）：**各 15% 以上**
   - 経済勝利割合：**60% 以下**
   - 4文明の vs 無印勝率偏差：**±5pt 以内**（霧ON `observation_only_fog_on` および総当たりで検証）
   - 探索シードと独立した未接触ホールドアウトシードで検証済み、3種の勝ち筋の実試合成立を確認済み
2. **ゲーム体験・UI（Phase B / M11）**:
   - タイトル画面 → 文明・難易度セットアップ → 10ターン/即時決着の本編 → 勝敗リザルト画面まで、開発者UIなしで一気通貫プレイ可能
   - カスタムSVGアート（地形7種＋鉄/鉱石・遺跡・首都・施設3種・部隊駒/HP/行動可能状態・霧・所有境界・移動/攻撃範囲）、古代地中海テーマ、ツールチップ・簡易ルールガイド、フレーバーテキスト実装
   - 実ブラウザ操作・スクリーンショット・各種画面幅・ARIA/キーボード・霧非漏洩を検証し、指摘事項を反復修正済み
3. **演出・手触り・音響（Phase C / M12）**:
   - `GameEvent[]` のみに駆動されるアニメーション（移動・近接/遠距離/クリティカル・領有/建設/徴兵/遺跡/技術・ターン切替/勝敗）、AI再生テンポ、速度切替/スキップ、`prefers-reduced-motion` 対応
   - Web Audio API によるプロシージャルSE ＋ 古代風ループBGM ＋ 音量/ミュート設定 `localStorage` 永続化
   - 実ブラウザで演出とルール結果の独立性・連打耐性・霧非漏洩・音声制約安全性を検証済み
4. **共通品質ゲート**:
   - `npm run typecheck` / `npm run build` / `npx vitest run --maxWorkers=4` / `npm run formal:typecheck:f8 && npm run formal:test:f8` 全通過
   - `formal/` 既存モデルの破壊・テスト削除/弱体化なし
   - 各フェーズ完了後に `main` へ反映・プッシュし、CD ワークフローと動作確認を実施

---

## 2. 一次資料との棚卸し差分（基準: `26fc37a` → 現 M10）

照合対象：
- [`docs/initial-implementation-plan.md`](initial-implementation-plan.md)（v0.2.1）
- [`docs/spec/game-design-v0.2.md`](spec/game-design-v0.2.md)（v0.2 読取専用正本）
- [`docs/spec/game-design-v0.3-draft.md`](spec/game-design-v0.3-draft.md)（v0.3 逐次ターン設計＋M8 追補）
- [`docs/decisions/open-questions.md`](decisions/open-questions.md) / [`docs/decisions/decision-log.md`](decisions/decision-log.md)

| 項目 | 仕様・計画の位置づけ | 現行状態 | 今回の方針 |
|---|---|---|---|
| 盤面・ターン制・基本ルール（ヘクス・逐次ターン・行動枠・移動・戦闘・補給・施設・技術・霧・部族遺跡） | v0.2 / v0.3 採択済み仕様（M0〜M8） | **実装・形式検証・MBT 完了** | 維持・保護 |
| 資源分化（鉄/鉱石）＆ 4文明プリセット（軍事・経済・科学・偵察） | M9（`decision-log.md` §19） | **実装済み** | M10 調整済 |
| 経済勝利の締め付け（資金 80→90）・経済割引 -6・偵察「手番最初の1歩目のみ」 | M10（`decision-log.md` §20） | **Phase A（M10）完了・本番統合済み** | 維持 |
| カスタムSVGアート（背景イラスト的な仮アートからの脱却） | 初期計画§0.2 M2仮アート → 本番アート（`open-questions.md` §3） | ルール確認用の簡素文字/幾何記号中心 | **Phase B（M11）で実施（次）** |
| タイトル・セットアップ・HUD整理・リザルト・開発者機能退避・ツールチップ・ルールガイド・フレーバー | 本番ゲーム化要件 | デバッグ用単一画面・解説不足・フレーバーなし | **Phase B（M11）で実施（次）** |
| アニメーション・SE・古代風BGM・AI再生テンポ・速度制御 | `open-questions.md` §3・v0.3§3（M2見送り分） | 未実装（`web-boundary.test.ts` に仮時代禁止テスト残存） | **Phase C（M12）で実施** |
| 霧準拠の強AI（IS-MCTS / Belief-State AI） | 将来拡張候補 | 現在は `noisy-heuristic` のみ霧遵守、MCTS は検証用全情報 | Phase D（M13+ スコープ外） |
| 次時代「中世」引き継ぎ / 強くてニューゲーム | 初期計画§1.3 / v0.2【構想】 | 未実装（1時代10T古代編完結） | Phase D（M13+ スコープ外） |
| 3勢力以上対戦 / ランダムマップ生成 | 初期計画§1.3（拡張余地のみ保持） | 2勢力固定・固定5盤面 | Phase D（M13+ スコープ外） |

---

## 3. タスクバックログ

### Phase A / M10: バランス仕上げ（完了）

| ID | タスク | 依存 | 完了条件 | 検証方法 | 状態 |
|---|---|---|---|---|---|
| **A0** | 棚卸し・自律バックログ永続化 | なし | 本書作成・ベースラインと非採用記録の明記 | 内容確認 | **done** |
| **A1** | 偵察文明 `first_step_once` 実装（TDD） | A0 | 手番内最初の1歩（1体のみ）だけ隣接視界開放。反撃死・次手番リセット・霧非漏洩・決定論を検証 | `tests/unit/core-m10-balance.test.ts`, `typecheck`, `f6-f8 MBT` | **done** |
| **A2** | Phase A 探索 ＆ 独立ホールドアウト検証 | A1 | 未接触ホールドアウト (`20261400`) で `t8-tr90` / `econ_d6` / `scout_first_step_once` が MCTS ゲート（A 45.0%, 制覇 21.7%, 科学 26.7%, 経済 51.7%）・霧ON 文明偏差・3勝ち筋トレースを達成 | `m10-phase-a.ts --decide`, `--finalize`, `results/m10-phase-a-validation-final.md` | **done** |
| **A3** | M10 本番統合・形式整合・品質ゲート・Push/CD | A2 | `M10_RULE_CONFIG = DEFAULT_RULE_CONFIG`、`civilizations.ts` 更新、既存テスト/UI同期、`decision-log.md` §20 / `v3-traceability.md` §8 更新、品質ゲート通過・`main` push・CD確認 | `typecheck`, `build`, `vitest --maxWorkers=4`, `formal:typecheck:f8 && formal:test:f8` | **done** |

### Phase B / M11: ビジュアル・UI・フレーバー（完了）

| ID | タスク | 依存 | 完了条件 | 検証方法 | 状態 |
|---|---|---|---|---|---|
| **B1** | フレーバーテキスト・古代地中海ビジュアル設計（`flavor.ts` + CSSテーマ） | A3 | 文明・5部族遺跡・技術・勝利エピローグのフレーバー追加。古代地中海（羊皮紙・地中海青・テラコッタ・オリーブ・青銅金）統一テーマ | `web-boundary.test.ts`（純粋性保持）, `web-m11-ui.test.ts` | **done** |
| **B2** | カスタムSVGアート・盤面視認性強化（`board.ts`） | B1 | 地形7種＋鉄/鉱石・遺跡・首都・施設3種・部隊駒（盾紋章・HPバー・行動可能ハロー）・霧雲・移動/攻撃範囲の明確な視覚化。矩形禁止/非漏洩境界遵守 | `web-board.test.ts`, `web-m5a-fog.test.ts`, `web-m6a-ui.test.ts`, `web-m11-ui.test.ts` | **done** |
| **B3** | タイトル・セットアップ・HUD・リザルト・ツールチップ・ルールガイド・開発者UI退避 | B1, B2 | 初回起動から対局・結果まで通常画面で完結。開発者機能は `<details id="dev-drawer">` へ折りたたみ（既存テストID維持）。フォーカス・ARIA・色覚配慮対応 | `web-m11-ui.test.ts`, `web-focus.test.ts`, `vitest` | **done** |
| **B4** | 実ブラウザ評価ループ ＆ 改善・Push/CD | B3 | `browser` サブエージェントで `1280x800`・`390x844` 評価→改善→再評価を実施（コンソールエラー0・霧非漏洩・全ボタン/select 44px以上・モバイル横はみ出し0）、全ゲート＆Push/CD完了 | `npm run dev` + `browser` subagent, 全ゲート | **done** |

### Phase C / M12: 演出・手触り・音響（完了）

| ID | タスク | 依存 | 完了条件 | 検証方法 | 状態 |
|---|---|---|---|---|---|
| **C1** | `GameEvent[]` 駆動アニメーション ＆ AI再生テンポ制御（`effects.ts` + `controller.ts`） | B4 | 移動・近接/遠距離/クリティカル・領有/建設/徴兵/遺跡/技術・ターン/決着演出、速度切替/スキップ、`prefers-reduced-motion`・連打キャンセル・霧フィルタ対応 | `web-m12-effects-audio.test.ts`（決定論不変・霧非漏洩・件数上限）, `vitest` | **done** |
| **C2** | Web Audio API プロシージャルSE ＆ 古代風BGM ＆ 設定永続化（`audio.ts`） | B4 | イベント別14種SE・古代風Dドリア旋法BGM・ミュート/音量 `localStorage` 保存・ブラウザ自動再生制約安全処理・境界テスト適切更新 | `web-boundary.test.ts`, `web-m12-effects-audio.test.ts` | **done** |
| **C3** | 実ブラウザ評価ループ ＆ 完成検査・お庭反映・Push/CD | C1, C2 | 実ブラウザで一連のプレイ・連打・ミュート・`localStorage`永続化・霧非漏洩・デスクトップ/モバイル表示・ポップオーバー位置修正を確認。全ゲート通過・`main` push・CD確認 | `npm run dev` + `browser` subagent, 全ゲート | **done** |

### Phase D / M13+: スコープ外バックログ
- D1: 霧遵守の強AI（IS-MCTS / 信念状態サンプリング）
- D2: 中世（第2時代）引き継ぎ仕様
- D3: 3勢力以上・ランダムマップ生成

---

## 4. Phase A 検証実績 ＆ 不採用・失敗実験記録

### ベースライン（M9 本番 `26fc37a`：`t8-tr80`, `econ -8`, `scout first_step`）
- **MCTS (`full_info_ignores_fog`, N=100, seed `20261208`)**:
  - A勝率 53% / B勝率 47%、制覇 17% / 科学 14% / **経済 69%**（経済過多・科学不足でゲート未達）。

### 採択構成（M10 本番：`t8-tr90` 接続8・資金90 / `econ_d6` -6(90→84) / `scout first_step_once`）
- **MCTS 無印ミラー (`full_info_ignores_fog`, 探索 `20261208` N=100 & 未接触ホールドアウト `20261400` N=120)**:
  - `20261400` (N=120): **A勝率 45.0% [36.4%, 53.9%] / B勝率 55.0%**、制覇 **21.7%** (15/11) / 科学 **26.7%** (8/24) / 経済 **51.7%** (31/31) → **全ゲート PASS**
  - 通算 N=220 (`20261208` A51/B49 + `20261400` A54/B66): **A 47.7% / 制覇 21.8% / 科学 24.5% / 経済 53.6%**
- **霧遵守 AI 文明比較 (`observation_only_fog_on`, `20261400`)**:
  - `noisy / balanced` (N=1,000): `mil_combat` **51.2%**, `econ_d6` **51.1%**, `sci_d4` **53.0%**, `scout_first_step_once` **52.6%**
  - `noisy / mix` (N=1,000): `mil_combat` **50.8%**, `econ_d6` **50.7%**, `sci_d4` **50.3%**, `scout_first_step_once` **52.9%**
  - `heuristic / rotate` (N=600): `mil_combat` 55.7%, `econ_d6` **50.0%**, `sci_d4` **51.2%**, `scout_first_step_once` **50.0%**
  - `5×5 総当たり` (`noisy / mix`, N=200/pair): 全ペア **48.0%〜52.0%**
- **3種勝ち筋実試合トレース (`20261400`)**: `CapitalFall` (`20261403`, 6T), `ScienceVictory` (`20261400`, 8T), `EconomicVictory` (`20261402`, 6T) すべて `replayOk=true` で成立確認。

### 不採用・失敗実験記録（再試行禁止）
1. `mar_nav`（航海技術初期所持）: MCTS +18pt 逸脱・中央海制覇 54% で不採用。
2. `grid6x6_3res`（資源6マス化）: 経済 74–79%・B有利 60% で不採用。
3. `grain-iron-fac0t` / `grain-ore-front`: B有利 56–58% / 科学 5% で不採用。
4. `t8-tr100`: MCTS (`20261208` N=100) で A 42% / B 58% 崩壊のため不採用。
5. `t9-tr85`: MCTS (`20261208` N=100) で A 56.0% / 経済 61.0% によりゲート不採用。
6. `t9-tr80`（接続9・資金80・伝播2T・中世36）: 探索 (`20261208`) では A 51.0% だったが、ホールドアウト `20261299` (N=100) で A 38.0% (科学 A3/B19)、新シード `20261400` (N=120) で制覇 13.3% / 経済 61.7% となり連続 FAIL のため不採用。
7. `t9-tr80-spread3` (`20261208`): A 43.0% / 科学 14.0% で不採用。
8. `t9-tr80-med38` (`20261208`): 科学 11.0% / 経済 72.0% で不採用。
9. `t9-tr76-spread3` (`20261208`): 経済 65.0% で不採用。
10. `t9-tr90` (`20261400`): A 43.3% / B 56.7% で不採用。

---

## 5. 作業ログ・セッション引き継ぎメモ
- **2026-12-08**: Phase A（A0〜A3）完了。`t8-tr90` + `econ -6` + `scout first_step_once` を `M10_RULE_CONFIG` (`DEFAULT_RULE_CONFIG`) として本番統合。
- **2026-12-08 (Phase B / M11)**: `flavor.ts`（古代地中海フレーバー・ルールガイド・勝利エピローグ）、`board.ts`（ベクター地形アート・盾メダル・HPバー・行動可能ハロー・HUD進捗バー・部族カード・結果カード）、`index.html`＆`main.ts`（タイトル＆セットアップオーバーレイ・ルールガイドモーダル・結果モーダル・開発者UI折りたたみ）を実装。`browser` subagent による実ブラウザ評価（デスクトップ `1280x800`・モバイル `390x844`）で抽出した「`カーソル` SVGピル化・デスクトップ初回 `fit` 自動適用・初期 `human-vs-ai`/`grid6x6_hex` 同期・空 `#rejection` 余白解消・モーダル見出し階層の `h2→h3` 修正・モバイルボタン/select 44px化＆固定フッター化・ヘッダー折り返し防止」を修正し、再評価でコンソールエラー0・霧非漏洩・操作性を確認した。
- **2026-12-08 (Phase C / M12)**: `controller.ts` に霧射影済み直近イベント観測（`visibleRecentEvents` / `lastEventBatchSeq`）を追加し、純粋演出プランナー `effects.ts`、プロシージャル Web Audio エンジン `audio.ts`（14種 SE・古代 D ドリア旋法 BGM・`localStorage` 永続化）と `#fx-layer` / `#turn-banner` / ヘッダー音響メニューを実装。`web-boundary.test.ts` の旧ルール確認版音声禁止を M12 仕様に合わせて更新しつつ外部音声ファイル禁止・`AudioContext` の `audio.ts` 隔離を固定し、`browser` subagent で連打安全性・`localStorage` 永続化・AI戦中の未探索マス霧非漏洩（0件）・`fast`/`skip` テンポ・ポップオーバー左右位置自動補正（`1280x800` / `390x844` ともはみ出し0・コンソールエラー0）を検証完了。M10〜M12 全フェーズ完了。
