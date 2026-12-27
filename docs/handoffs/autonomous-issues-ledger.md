# オープン GitHub Issues 自律消化 作業台帳

- 作業ブランチ: `autonomous/issues-2026-12-27`（基点 `main` `22a9a60`）
- 開始日: 2026-12-27
- 禁止事項: `git push`、Issue クローズ／コメント投稿、`.mcp.json` 変更のコミット／破棄、凍結済み `formal/f0`〜`f8` の変更

| # | タイトル | 状態 | 分類 | 採択・決定要約 | 検証証拠 | 監査 | コミット | 次の一手 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 27 | AIの採点式を一本化するか決める | 完了 | 完了 | 旧式残置（M17-D01）。汎用ミラー59.5%（旧式61.0%）で基準外、直接対決49.5%[43.5,55.5]。16シナリオ網羅のパリティテスト追加 | typecheck/build/test(124ファイル,3879件) PASS、--verify 100/100一致 | APPROVE (Sol→Luna再監査 B0/M0/m0) | `e4e7255` | #7 へ進む |
| 26 | 手番終了処理を整理する | 完了 | 完了 | 挙動不変で4ヘルパー分離（finishWithFinalObjectives・resolveVictoryAtTurnEnd・spreadTechsForNextTurn・maybeOfferTurnObjectives） | typecheck/build/test(3879件), mbt:fresh(164), f8(11), f10(5), f11(6) PASS | APPROVE (Luna B0/M0/m0) | `76ccbdd` | #18 へ進む |
| 25 | main.ts から保存・結果・モーダルを分ける | 完了 | 完了 | profile-storage.ts(19行)・result-view.ts(95行)・modal-manager.ts(51行)を切り出し（main.ts 1959→1887行）、DOM・localStorage境界テスト厳格化 | typecheck/build/test(124ファイル,3886件) PASS、domBoundaryTest含む84件PASS | APPROVE (Luna→修正→Luna再監査 B0/M0/m0) | `d390805` | #17 へ進む |
| 7 | 席の偏りの確認 | 完了 | 完了 | M17-D02確定。12/18傾向は決定論heuristicのタイル番号順同点崩しによる初期位置依存と整合、noisy残差(astral 56.5%/spore 57.5%/ferro 48.8%)は先手優位(sporeは戦支度+1で拡大)。標準条件を確定 | typecheck/build/test(3887件) PASS、--verify全3島PASS、5a8acca再現済 | APPROVE (Luna→修正→Luna再監査 B0/M0/m0) | `0c756a9` | #8・#9・#12・#19 へ進む |
| 8 | 隘路AIの比較（#3 のあと） | 完了（試遊待ち） | 本人試遊待ち（比較可能な状態） | シム上は「広げて待つ」未崩れ（暫定）。naval_hybridは海路陥落を減らし陸路・経済・VP勝ちへシフト。3島UI選択確認済み | typecheck/build/test(3888件) PASS、全18セル7200局(70.26s)完了 | APPROVE (Luna B0/M0/m2修正済) | `8c4a6a2` | 本人3島試遊メモ |
| 9 | お題の点比較（#4 のあと） | 完了（試遊待ち） | 本人試遊待ち（比較可能な状態） | 4お題とも現行VP=12維持（M17-D03）。撃破はN=2000追試済(+0.9pt[-1.1,2.8]、達成局平均VP差+3.2)。少数精鋭はVP調整不能(別Issue候補) | typecheck/build/test(3888件), mbt:f10:fresh(5件), docテスト52件 PASS | APPROVE (Luna→N=2000追試→Luna再監査 B0/M0/m0) | `46b2c3b` | 本人手動2試合メモ |
| 18 | 報酬に応じたお題 | 完了 | 完了 | A/B実験で案A(連動枠1枚保証＋自由枠1枚)採択(M17-D04、案B削除)。M17_RULE_CONFIG新設・M3-M16凍結。旧版定義リプレイ互換バグ修正 | typecheck/build/test(3900件), mbt:f10(5), mbt:f11(6), mbt:fresh(164) PASS | APPROVE (Sol→修正→Luna再監査 B0/M0/m0) | `dcc4b18` | 完了 |
| 17 | 実績とリーダーボード | 完了 | 完了 | schemaVersion v2＋v1無損失移行・12実績・ローカル上位20リーダーボード（島フィルタ）・モーダル＆結果画面UI（DOM/localStorage境界維持） | typecheck/build/test(126ファイル,3923件) PASS | APPROVE (Luna B0/M0/m0) | `d449b0c` | 完了 |
| 6 | 他人の文明（ビルドの共有） | 完了 | 完了 | 10X1-形式(位置重みmod31チェックサム)・霧遵守ISMCTSをcore移設(M14-Q04解決/M17-D05)・反復40採択(星冠114ms/67.5%, 胞子118ms/47.5%)・UI&ISMCTS/Heuristic切替 | typecheck/build/test(128ファイル,3960件) PASS、decideMctsCommandビルド内0件 | APPROVE (Sol→修正→Luna再監査 B0/M0/m0) | `3f5ad74` | #19 へ進む |
| 12 | 盤面生成：島の型＋シードで盤面を散らす | 完了 | 完了 | 3型生成器(board-generator.ts)・構造100/100・100盤面検品(隘路群島32/100・多海海峡46/100・山脈分断34/100)・リプレイ再現・UI(M17-D06)。ferro_cogs陸橋保護修正済 | typecheck/build/test(130ファイル,3989件) PASS、修正後対象27件PASS | APPROVE (Sol→修正→Luna再監査 B0/M0/m0) | `78f2919` | #19 へ進む |
| 19 | メタの自動対戦 | 完了 | 完了 | 霧遵守ISMCTS(16反復)10ビルド総当たり360局＋15世代進化。結論「一つに固まる」(GAL 97.7%、A入り55.1% vs P入り44.3%、各組8局SE±18pt注記済) | typecheck/build/test(131ファイル,3995件) PASS、決定論一致確認済 | B0/M0/m1（Minor1文面修正済・Codex再実行は軽微につき省略） | `982454b` | #10 へ進む |
| 10 | 意思決定モデルを対戦相手に座らせる | 保留（実装済・実機待ち） | 環境・権限等で実行不能 | 霧遵守アダプタ・粒度a/b(2段フォールバック)・並び替え平均/一致率・ベンチCLI・モック検証完了。DSH/Laya SYSTEMONE_URL不在で実機20局のみ保留 | typecheck/build/test(132ファイル,4016件) PASS、モック20局×2粒度・霧非漏洩バイト一致確認 | APPROVE (Luna B0/M0/m1) | `b52028b` | DSHでSYSTEMONE_URL/MODEL指定実行 |
| 21 | 海と平地のアセットを島ごとに作る | 完了 | 完了 | 全3島×海/平地6種をMCP生成(accepted)→上面六角面クロップ＆正六角マスク(56-80KB RGBA)→board.tsヘクスclipPath敷き詰め・航路視認性強化・15必須スロット化 | verify-packs OK、typecheck/build/test(132ファイル,4017件) PASS、全6PNG目視良好 | APPROVE (Luna B0/M0/m1※process-pack.mjsは実在ラッパーのため対応不要) | `28ba4b1` | #11 で実画面確認 |
| 11 | 見やすさの確認 | 完了 | 完了 | 4島×2画面幅×カラー/グレー16枚＋コンタクトシート3枚を art/readability/ に生成。目視確認で六角境界・ユニット・航路・記憶タイル・霧外1マス敵シルエットすべて良好。public/ 無混入 | verify-packs/typecheck/build/test(132ファイル,4017件) PASS、16枚寸法・非空・撮影サマリー整合確認済 | APPROVE (Luna B0/M0/m0) | `b86a864` | #20 へ進む |
| 20 | 音の構想を決める | 完了（試遊待ち） | 本人試遊待ち（比較可能な状態） | 3案仮曲をstaging MCPで生成(accepted)し art/audio-concepts/audition.html（Web Audioギャップレスループ＋14種SE重ね鳴らし＋#11画面表示）と docs/design/audio-concept-guide.md を作成。暫定推薦: 案A（BPM72・seam 0.905・0.5dB・23.33sループ）、案B固定ループ注記・工場の不足6点・反証条件6項目記載。public/・src/ 無変更 | verify-packs/typecheck/build/test(132ファイル,4017件) PASS、HTTP配信200確認済（実音再生は本人試聴待ち） | APPROVE (Luna B0/M0/m1修正済) | `b3f214f` | 本人試聴・メモ記入 |

## 全体統合検証サマリー（2026-12-27）

- 分類集計（全15件）: `完了` 11件（#27, #26, #25, #7, #18, #17, #6, #12, #19, #21, #11）／`本人試遊待ち（比較可能な状態）` 3件（#8, #9, #20）／`環境・権限等で実行不能` 1件（#10）
- `npm run typecheck`: PASS
- `npm run build`: PASS（`dist/index.html` 67.72 kB / `dist/assets/index-7La3PoxL.js` 476.25 kB）
- `npm test`: PASS（132 ファイル・4017 件、175.45s）
- `node scripts/assets/verify-packs.mjs`: OK（必須45スロット・public 99ファイル・PNG 96件デコード・最大 79980B）
- `npm run mbt:fresh`: PASS（164/164）
- `npm run mbt:f8:fresh`: PASS（11/11）
- `npm run mbt:f9:fresh`: PASS（37/37）
- `npm run mbt:f10:fresh`: PASS（5/5）
- `npm run mbt:f11:fresh`: PASS（6/6）
- ブランチ保護: `autonomous/issues-2026-12-27` のみで作業、`main` は基点 `22a9a60` のまま未変更、push・Issueクローズ・コメント投稿なし、`.mcp.json` の事前変更のみ未コミットで温存。
