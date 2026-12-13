# M14+ 実装・監査・制作 進捗台帳

- **Goal**: 10ターン4X：拡張基盤の実装、UX刷新、3種類の島の制作、アセットファクトリー統合
- **作業ブランチ**: `m14`（親コミット `ae66c0d`）
- **開始日時**: 2026-12-13

## 1. 利用モデル・ツール疎通状況（2026-12-13 確認済み）

| 役割 | 指定モデル | CLI / オプション | 疎通結果 |
|---|---|---|---|
| オーケストレーター | Gemini 4 Neon (High) | メインセッション | 稼働中 |
| 実装（設計・コア・F9・AI・バランス） | Claude Opus 5.5 | `claude -p --model opus` (`claude-opus-5-5`) | OK |
| 実装（島定義・UI・テスト・修正） | Claude Sonnet 5.5 | `claude -p --model sonnet` (`claude-sonnet-5-5`) | OK |
| 独立監査（本監査・形式・統合） | GPT-6.2 Sol | `codex exec -m gpt-6.2-sol` | **一時停止（利用上限）** `Dec 14th, 2026 1:22 AM` まで利用制限 (`M14-A0` 第4回再監査呼出時に到達) |
| 独立監査（局所・再監査） | GPT-6 Luna | `codex exec -m gpt-6-luna` | **一時停止（利用上限）** `Dec 14th, 2026 1:22 AM` まで利用制限 |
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
| **監査待ち** | Phase 0: `M14-A0` 第4回最終確認（仕様修正は全反映済み） | Sol | Codex 復旧 (`01:22 AM` 以降) | 第3回残件7件反映済み。Codex 利用上限のため 01:22 AM 以降に正式 `APPROVE` 取得予定（代替承認禁止・案A採択） |
| **進行中** | WP-0: 手元試作整理と配布衛生確立 | Sonnet | 独立着手可（案A） | `public/assets/resources/` → `art/` 退避、濃色試作範囲明確化 |
| **待機中** | WP-1: Core 5層・18効果・4レイヤー解決・静的検証 | Opus | WP-0 | コア基盤＋単体テスト＋旧プリセット互換フィクスチャ（M3 `grain` 比較含む）、Luna 局所レビュー |
| **待機中** | WP-4: 3島 + `classic_mediterranean` Core データ定義 | Sonnet | WP-1 | 4島マニフェスト＋島1・互換枠 vs M10全25文明逐次一致＋旧5盤面回帰 |
| **待機中** | WP-3: COM AI & M13 SIM 効果自己記述対応 | Opus | WP-1 | `PublicRulesetView` サニタイズ・霧非漏洩厳守 |
| **待機中** | WP-2: `F9` Quintモデル・TLC・MBT・変異テスト | Opus | WP-1 | `F0`〜`F8` 20本変更禁止・段階別回復イベント変異検出 |
| **待機中** | 監査ゲート `M14-A1` | Sol + Luna | WP-1, WP-2, WP-3, WP-4 | コア＆形式検証＆AI境界＆4島定義一致 統合監査 |
| **待機中** | WP-5: 島2・島3 二段階バランス検証 & 数値確定 | Opus | WP-3, WP-4 | 4対戦セル表準拠・分離ホールドアウト検証 |
| **待機中** | 監査ゲート `M14-A2` | Sol | WP-5 | バランス・シード分離監査 |
| **待機中** | WP-6: 盤面主役UX(案1)・2ステップ導入・ボドゲ記号化 | Sonnet | WP-0, WP-1, WP-4, WP-5(確定値再確認) | SVG先行でUX開発可、確定値反映後に最終再確認 |
| **待機中** | `M14-A3` Stage 1（SVG先行UX・テスト移行監査） | Sol + Luna | WP-6 | SVGフォールバック状態でのUX・指標A/B・霧非漏洩・境界移行承認 |
| **待機中** | WP-8: 3島アセット制作・決定論加工・検品・統合 | Gemini + スクリプト | WP-6, WP-7（外部制約注記付き） | 3島×13必須=39素材、パイロット先行可（現行API制約 `oblique_35` 明記） |
| **待機中** | `M14-A3` Stage 2（PNG統合・配布衛生追加監査） | Sol + Luna | WP-8 | `public/` 全体配布衛生・ライセンス来歴・3島比較画面承認 |
| **待機中** | Phase 6 & 7: 3島E2E・拡張プローブ・開発者ガイド・最終監査 | Sonnet / Sol | M14-A1, A2, A3 | 最終受け入れ確認 |

- **次に着手可能なタスク**: `M14-A0` 第4回再監査で `APPROVE` を得たら、`WP-0` に着手する。
- **未解決の設計判断**:
  - `M14-Q01` / `M14-Q02`: 島2・島3の仮パラメータおよび勝利条件数値（WP-5 で確定）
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

中断後に再開する場合は、以下を実行する：
1. 本ファイルと `git status` を読み、現在の完了 WP と次の WP を確認する。
2. `docs/handoffs/tasks/` と `docs/handoffs/audits/` の最新ファイルを確認する。
3. 凍結 `F0`〜`F8` SHA-256 と `npm run typecheck && npx vitest run` で健全性を確認し、次の待機タスクへ進む。
