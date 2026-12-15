# M14+ 実装・監査・制作 進捗台帳

- **Goal**: 10ターン4X：拡張基盤の実装、UX刷新、3種類の島の制作、アセットファクトリー統合
- **作業ブランチ**: `m14`（親コミット `ae66c0d`）
- **開始日時**: 2026-12-13

## 1. 利用モデル・ツール疎通状況（2026-12-13 確認済み）

| 役割 | 指定モデル | CLI / オプション | 疎通結果 |
|---|---|---|---|
| オーケストレーター | Gemini 4 Neon (High) | メインセッション | 稼働中 |
| 実装（設計・コア・F9・AI・バランス） | Claude Opus 5.5 | `claude -p --model opus` (`claude-opus-5-5`) | **復旧済み（`2026-12-15 05:10 JST` リセット以降利用可）** |
| 実装（島定義・UI・テスト・修正） | Claude Sonnet 5.5 | `claude -p --model sonnet` (`claude-sonnet-5-5`) | **稼働中（Stage 2・第4島ガイド是正を委譲・完遂）** |
| 独立監査（本監査・形式・統合） | GPT-6.2 Sol | `codex exec -m gpt-6.2-sol` | **一時停止（Codex 使用上限到達: `2026-12-15 10:38 JST`、再開目安 `Dec 19th, 2026 2:26 PM`）** |
| 独立監査（局所・再監査） | GPT-6 Luna | `codex exec -m gpt-6-luna` | **第2回再監査 `APPROVE` 済み（同一 Codex 枠のため上限到達）** |
| ブラウザ検証 | Flash | `browser` subagent | 稼働中 |
| アセットファクトリー | MCP `assets` | `asset_*` MCP tools | 稼働中 (`unfinished_jobs: 0`, 35°正面固定・単一画風) |

## 2. ベースライン記録

- `npm run typecheck`: exit 0
- `npx vitest run`: **97 files / 3,149 passed**
- `npm run formal:typecheck:f8 && npm run formal:test:f8`: **8/8 passed**
- 凍結形式モデル `F0`〜`F8`（20本）SHA-256 記録済み（1バイトも変更禁止）
- 刷新前 UI ベースライン計測完了（[`docs/handoffs/reports/m14-ux-baseline.md`](reports/m14-ux-baseline.md)）：Desktop `fit`（通常/選択）指標A **44.44%** / 指標B **41.61%**、Mobile `fit`（通常/選択）指標A **27.84%** / 指標B **23.93%**

## 3. ワークパッケージ状態管理（依存関係ベース）

| 状態区分 | WP / ゲート | 担当 | 依存先 | 備考 |
|---|---|---|---|---|
| **完了 (APPROVE)** | Phase 0: `M14-A0`（第9回再監査 `APPROVE`） | Sol | 完了 (`M14-A0-reaudit9-report.md`) | Blocker 0 / Major 0 承認済み。凍結20本 SHA-256・FNV-1a 4ベクトル・UX計測一致を確認 |
| **完了** | WP-0: 手元試作整理と配布衛生確立 | Sonnet | なし（配布衛生先行・`4229864` 確定） | コミット `4229864`。`public/assets/resources/` → `art/` 退避、build/typecheck/3149テスト通過。のち Stage 2 (`08978c8`) にて `.gitignore` に `/art/` を追加し `art/classic_mediterranean` の Git 追跡のみ解除（ローカル原本・`public/assets/packs/classic_mediterranean/*.png` は無傷、`git ls-files art` = 0） |
| **完了** | WP-1: Core 5層・18効果・4レイヤー解決・静的検証 | Opus | WP-0, `M14-A0` 承認 | `engine.ts` (`createInitialStateFromIsland`/`replayRecord`/`resolveEconomicVictoryTreasuryFor`)・UTF-16 順 `canonicalJson` 4ベクトル・M3/M10 互換・`f6-state-projection.ts` の可視/既探索資源マス限定 `resourceSlotId` 許容（`M14-A1` 監査対象）まで完了。`typecheck`/`build`/101ファイル 3256テスト通過、`F0`〜`F8` 20本不変 |
| **完了** | WP-4: 3島 + `classic_mediterranean` Core データ定義 | Sonnet | WP-1 | 4島マニフェスト＋島1/互換枠 vs M10全25文明逐次一致（`engine.ts` `FirstStepScout` 写像補完含む）・旧5盤面回帰・4島リプレイ・島3専門フィクスチャ実装完了。`typecheck`/`build`/102ファイル 3353テスト通過、`F0`〜`F8` 20本不変 |
| **完了** | WP-3: COM AI & M13 SIM 効果自己記述対応 | Opus | WP-1, WP-4 | `ai.ts`/`ai-runner.ts`（`PublicRulesetView` 境界・全18効果メタ評価・`science` 割引・戦闘予測）・`src/sim/`（霧下スロット/紋章サンプリング・`--island` 対応）・`spore_sac_sci` 同期完了。M10 20試合指紋完全一致・霧非干渉確認。`typecheck`/`build`/103ファイル 3383テスト通過、`F0`〜`F8` 20本不変 |
| **完了** | WP-2: `F9` Quintモデル・TLC・MBT・変異テスト | Opus | WP-1 | `f9_extension_effects.qnt`・`f9_witnesses.qnt`・TLC 11件全探索 (`queued=0`) + Witness 18件 (`29/29 PASS`, `SANY*`新規0)・MBT (`33`件/fresh `176`本)・変異 **16/16 検出**・基準10/10・104ファイル `3416` テスト通過・凍結24本不変 |
| **完了 (APPROVE)** | 監査ゲート `M14-A1`（第4回再監査 `APPROVE`） | Opus / Sonnet → Sol | WP-1..WP-4 | `M14-A1-reaudit4-report.md` で **Blocker 0 / Major 0 / Minor 0** `Verdict: APPROVE` 取得（`64a9a9c`）。M1〜M5・m1〜m3 全解消、F6 144トレース＋28変異、104ファイル `3460` テスト、`quint:verify:f9` 29/29、`mbt:f9:fresh` 37/37、`formal:mutation:f9` 18/18 通過 |
| **完了** | WP-5: 島2・島3 二段階バランス検証 & 数値確定 | Opus / Sonnet | WP-3, WP-4, `M14-A1` | 探索（`20271500+`）で数値を確定し `ferro-cogs.ts`（`22ecad9b`）・`spore-veins.ts`（`0d43cae7`）へロック。v1（`20291500+`）・v2（`20331500+`, `n3=400` 標本揺らぎ）を廃止登録後、ルール値無変更で事前固定局数を `n1=400, n2=2000, n3=2000, n4=60` へ引き上げた完全未使用 v3 ホールドアウト（`20351500+`, ソルト `0x401d0eb`, 全セル席交換・`forced=0`）で全 14 セル・**122/122 検査 PASS**（`ferro_cogs` セル1 A席 `47.3%`/`7.18T`・セル2 A席 `51.1%`・セル3 `51.7〜54.9%`・セル4 `61.7%`、`spore_veins` セル1 A席 `45.1%`/`6.83T`・セル2 A席 `51.1%`・セル3 `48.4〜52.1%`・セル4 `78.3%`）。局別生記録 `m14-holdout-games.jsonl`（20,920 局, SHA-256 紐付け）保存。島1 4部パリティ（M10 保存セル1 120局 `45.0%`・セル2 600局 `334/600=55.7%`・25文明 MCTS 25局・noisy-heuristic 200局 `200/200` 一致＆再生一致）PASS、`decision-log.md` §25・`open-questions.md` Q01/Q02 確定 |
| **完了 (APPROVE)** | 監査ゲート `M14-A2`（Sol 第3回 + Luna 第1回再監査 `APPROVE`） | Opus / Sonnet → Sol + Luna | WP-5 | Sol（`M14-A2-reaudit3-report.md`）・Luna（`M14-A2-luna-reaudit1-report.md`）双方で `Verdict: APPROVE` 取得（`c90ffee`・`de56841`・`024a46c`）。`src/core/ai.ts` の `hasExtendedScoringEffects` 非ハードコード互換判定、`swapSearchStreams` 席交換、強制終了分離・5分類Draw整合・実局 seed 重複/席対検査、20,920 局生記録からの 122 検査独立再計算（先頭・セル2計10局スポット再生一致含む）完了。105ファイル `3494` テスト、`mbt:f9:fresh` 37/37、`formal:mutation:f9` 18/18、凍結 `.qnt` 不変 |
| **完了** | WP-6: 盤面主役UX(案1)・2ステップ導入・ボドゲ記号化 | Sonnet / Gemini (フォールバック) | WP-0, WP-1, WP-4, `M14-A2` | 案1 `100dvh` ノーロールレイアウト・2ステップ導入・`>= 1260px` 右余白縦ドック・`901–1259px` 下端ドック高さ予約(`ch-192`/`padding-bottom:192px`)・Mobile `390×844` 全 `<44px` `0`・打撃別不確定契約(`M14-D11`)・`resolveToastTransition` 実装完了。`106 files / 3,563 tests` 通過、保護パス不変、`0` エラー (`86e9933` / `6fc7cc1`) |
| **完了 (APPROVE)** | `M14-A3` Stage 1（SVG先行UX・テスト移行監査） | Gemini / Sonnet → Sol + Luna | WP-6 | Sol 第5回再監査 (`M14-A3-stage1-sol-reaudit5-report.md`)・Luna 第5回再監査 (`M14-A3-stage1-luna-reaudit5-report.md`) 双方で **`Verdict: APPROVE`** 取得（`86e9933`）。Desktop `1280×800` 指標A `81.71%〜91.07%` / 指標B `65.49%`、下限 `1260×800` 指標A `81.51%` / 指標B `66.53%`、中間幅 `901×800`〜`1259×800` State C 全 `36/36` 非遮蔽、Mobile `390×844` 指標A `67.59%〜82.28%` / 指標B `39.34%`・全6モーダル `0/<44px` 確認 |
| **完了** | WP-8（前段：原本制作）: 3島 `art/` 原本アセット生成 | Gemini | 独立先行（現行 `oblique_35` API 範囲。`WP-7` 外部制約注記付き） | **39/39 必須スロット（3島×13種）の原本・manifest・request.json を `art/<packId>/` へ保存＆目視確認完了**（`src/`・`public/` 非接触） |
| **完了** | WP-8（後段：統合・検証）: 決定論加工・登録・`public/assets/packs/` 配布・`src/web/` 統合 | Sonnet / Gemini | WP-6, `M14-A3` Stage 1, WP-8（前段） | 39必須＋探索済遺跡3 = 42スロット静的登録、84新設PNG/JSON＋互換3PNG = 87ファイル（最大 `74,447 bytes <= 80KB`、Apache-2.0 39/39）、純 Node `verify-packs.mjs`（`--pack`/`--all`対応）、`board.ts` 未探索敵 `<image>` 非漏洩修正、盤面比例2x＋`0.38x` モバイル帯コンタクトシート、実ブラウザ検証（3島 `1280×800` / 施設3種同時表示 `f588aee1` / モバイル `390×844` `53ba8027` 全 `36/36` 非クリップ・0エラー）完了 |
| **完了** | Phase 6 & 7: 3島E2E・AI試遊・拡張プローブ・第4島開発者ガイド | Sonnet | `M14-A1`, `M14-A2`, WP-8 | `m14-phase6-islands-e2e.test.ts`（4件・100%決着＋決定論リプレイ）・120局AI試遊（全3島 `forcedCloseCount = 0 / 40`・`maxForcedClosingSteps = 0`）・`m14-phase7-extension-probes.test.ts`（3件・データ定義のみの第4島導入実証＋不正定義拒否）・`docs/guides/creating-a-new-island.md` 整備完了 |
| **監査待ち (ブロッカー)** | `M14-A3` Stage 2 & Phase 6/7 最終統合監査 | Sol + Luna | WP-8, Phase 6 & 7 | Luna 第2回再監査 (`M14-A3-stage2-luna-reaudit2-report.md`): **`Verdict: APPROVE`（Major 0 / Minor 0）**。Sol 第4回再監査 (`M14-A3-stage2-sol-reaudit4-report.md`): 拡張基盤・UX・アセット・品質保証適合、Blocker 0 / Major 0 / Minor 1（`creating-a-new-island.md` §5.4 手順4の検査範囲明確化のみ）。該当1箇所を `4f8f44d` で是正後、Sol 第5回再監査 (`task-3527`) 途中で Codex 使用上限（`Dec 19th, 2026 2:26 PM` まで）に到達し停止。`4f8f44d` 上の `109 files / 3,576 passed`・`typecheck`・`build`・`verify-packs.mjs --all`・凍結20本 SHA-256 一致・保護パス差分0は確認済み |

- **残作業・ブロッカー対応方針**:
  - 残りは **`4f8f44d`（差分 `2ca3681..4f8f44d`：`docs/guides/creating-a-new-island.md` §5.4 手順4の文言明確化のみ）に対する GPT-6.2 Sol 第5回再監査（最終 `APPROVE` 確認）** 1件のみ。
  - Goal §1/§5/§6 に従い、勝手な別モデル置換および監査未了の完了扱いは行わず、ユーザー判断待ち（Codex クレジット補充／`2026-12-19 14:26` 以降リセット待機／別モデル代替承認／Minor 1件免除）として記録する。
- **モデル制約メモ**: `2026-12-15 02:26 JST` の Claude 5時間制限は `05:10 JST` に解消済みで、`M14-A3 Stage 2` 是正は Claude Sonnet が完遂。一方 `2026-12-15 10:38 JST` に Codex (`gpt-6.2-sol`) 使用上限へ到達。
- **未解決の設計判断**:
  - `M14-Q01` / `M14-Q02`: **解決済み（`M14-D07`〜`D09`、`WP-5` で確定）**
  - `M14-Q03`: 外部アセットファクトリーの `style`/`camera` 拡張（外部ブロッカー。現行API範囲内で3島実アセットを制作し、制約と再生成手順を記録）
  - `M14-Q04`: M13 ISMCTS Web昇格判断（本Goalでは既存方針に従い別判断・互換維持）
  - `M14-Q05`: 手元未コミット試作の整理統合（WP-0 で `art/classic_mediterranean` へ整理統合）

## 4. 凍結形式モデル `F0`〜`F8` ベースライン SHA-256

- `e5fea21894d009c6bc4eb270d18798346fd265033d49e3ae592770089ae54ef1` `formal/f0_mvp_integrated.qnt`
- `3a99a517aa86bc6cda7dfe5e0aa526d8432212b64156976658710b7f4804d132` `formal/f1_turn_movement.qnt`
- `2cd0167ff924354cebe52a555df65d3b94ac23976fe0e06e50949b00c4fca14c` `formal/f1_turn_types.qnt`
- `cdd3c51b77de52a2bd6f6af501f0c1da2e6b6e2056fd3c5b75d73e585975277c` `formal/f1_turn_types_tests.qnt`
- `8eb25f2d0f5df53bf65c1c75caceef62d5925d362371fa458b605f904a4cd9db` `formal/f2_road_supply.qnt`
- `eebccb550846f54b2d41d60d4daf36a0fbce215dba7d694484457e27bf015c6e` `formal/f3_economy_turn.qnt`
- `cd5d43dcb1fed61fbdc0d6ab7404ca2f537791b2b3159b17483f7af748cea836` `formal/f4_domestic_combat.qnt`
- `7e5c0e5b35d87788a023716808d2a470f92ad061f7cc6684a5dd3be9b33551fe` `formal/f5_tech_ranged.qnt`
- `9b64e2902814bc71e8003ca43b16f87b7d08dab7b5e4bc53d2dd4a0fc9a1563f` `formal/f6_hybrid_fog.qnt`
- `441445d0acfc02d4d1fc2b27b29a5b0e1e4046e6dbb28489c7d83ca9f5e45762` `formal/f7_ruins_choice.qnt`
- `e15b860f56ea8b19c56837c1444f75f38a7ed5ebc1e941e2a9ec6657ba81efb7` `formal/f8_round_end_balance.qnt`
- `9157bca3184bef5efbec3c3df1bdc2fad63ed17cb22a4865456be8a0d7c8c008` `formal/witnesses/f0_witnesses.qnt`
- `ebff27e665979623c380b3229c5bf688a841804b4f59c8750edd824e17a5264c` `formal/witnesses/f1_turn_witnesses.qnt`
- `484d85100946849baa75daf85f777603ea0be48e26605e7ddcee01e39d97de6a` `formal/witnesses/f2_witnesses.qnt`
- `cbe259c758e13d034652559be49299c8ac101cf58013bfbabc5111ea781677fb` `formal/witnesses/f3_witnesses.qnt`
- `0270fb760e0307590921872db11c8b8f74d3e808046004b184da502f7eccd5ff` `formal/witnesses/f4_witnesses.qnt`
- `dd966f50c0f2a1ce355dbaf61fd1fc679f9bc78d2cb57b1adf092b4be212df95` `formal/witnesses/f5_witnesses.qnt`
- `76f7f7395c0531f09d3a55c7700e4d44c1336f991fcd71c713c9c677ebebe909` `formal/witnesses/f6_witnesses.qnt`
- `91d5ad9cf8da358a3e2889d3c815b7a60ae62c25e25db4347ddff03027453f0a` `formal/witnesses/f7_witnesses.qnt`
- `e43f311a58cffb2c308afb63f536b659b6fd0836030add9734cf2117febd7eb1` `formal/witnesses/f8_witnesses.qnt`

## 5. 再開手順

中断・Codex 上限解消後に再開する場合は、以下を実行する：
1. 本ファイルと `git status`・`git diff 2ca3681..4f8f44d` を確認する（残りの是正差分は `docs/guides/creating-a-new-island.md` §5.4 手順4の 5 行のみ）。
2. `codex exec -m gpt-6.2-sol --sandbox read-only -o docs/handoffs/audits/M14-A3-stage2-sol-reaudit5-report.md` を実行し、`M14-A3-stage2-sol-reaudit4-report.md` の Minor 1 件解消および Goal §7 最終適合（`Verdict: APPROVE`）を受領する（Vitest・`:5174` 非干渉維持）。
3. `M14-A3-stage2-sol-reaudit5-report.md` 承認後、本台帳を全完了状態へ更新コミットし、Goal §8 最終報告を出力してクローズする。
