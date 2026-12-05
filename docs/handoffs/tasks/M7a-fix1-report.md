# M7a-fix1 完了報告

M7a-A01 Pass 1 の指摘（Major 1・Minor 1）を TDD（Red → Green）で解消した。

## 修正ファイル

- src/sim/policies.ts
  - 通常探索ループ（maxTotal まで）と強制終了ループを分離した。
  - 強制終了の予算を「残り手番数 x 2 + 保留遺跡キュー数 + 16」（下限 64）から算出し、必ず Finished で終える。未決着で抜けた場合は例外を投げ、引き分け集計に混ぜない。
  - 通常ループの早期脱出時も強制終了ループへ引き継ぐ。
  - recruitMisfireCount は、実行結果のイベント RecruitMisfired を数えて計測する。毎手の合法手列挙は不要になった。
- src/sim/actions.ts
  - 配置先省略の徴兵の短縮表記を「徴兵(配置先自動)」に変更した。
- tests/unit/sim-m7a.test.ts
  - longMatchCompletionTest: maxTurns 100 / 30、maxTotalSteps 320 / 5 / 1 の各条件で Finished・NoWinner でない・turns が maxTurns と一致・VP 合計が正・全コマンド再生が最終状態まで一致することを確認する。
  - autoRecruitFormatTest: 表記の文言と、自動配置成功時の recruitMisfireCount が 0 であることを確認する。
- docs/reports/M7a-balance-sweep.md
  - npm run sim:balance で再生成した。「満杯不発」表記は 0 件、「徴兵(配置先自動)」に置換された。

## Red / Green

- Red: 追加 2 件が失敗（NoWinner のまま返る、表記が満杯不発）。
- Green: 修正後 sim-m7a は 45/45 件成功。

## 検証結果

- npm run typecheck: exit 0
- npm run build: exit 0
- vitest（sim-m7a・core-purity・web-boundary）: 3 ファイル 106/106 件成功
- v0.6-m6b-approved との差分に formal/・src/core/・src/web/・index.html・tests/mbt/ の変更は 0 件
- tests/regressions/itf/ は .gitkeep のみ
- 既存 Vite（PID 73394 / port 5173）には触れていない
