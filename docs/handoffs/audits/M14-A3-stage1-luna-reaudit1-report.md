Verdict: CHANGES_REQUIRED

1. **中 — 初回指摘 #1 が未解消（未知の報酬IDで再発）**  
   対象: [src/web/messages.ts](/Users/aoitan/workspace/100apps/10-turn-4x/src/web/messages.ts:343)  
   既知IDは日本語名に置換されていますが、`RUINS_REWARD_LABELS` と `resolveRuinsFlavor` のどちらにもない `rewardId` は、349行目の `?? event.rewardId` によりログへそのまま出ます。したがって「生IDを表示しない」条件を満たしません。未知IDの場合は報酬表示を省くなど、生IDを出さない処理が必要です。3テストの日本語名＋ID非存在アサーションは、いずれも既知IDのみを対象にしています。

そのほかの指定差分では、戦闘予測の非公開情報境界、不確定時の表示、経済コストのフォールバック、ReplayRecord の出力境界、トースト消去、CSS指定に重大な問題は見つかりませんでした。保護対象パスは `251c42b..HEAD` に変更がありません。検証レポートはブラウザ計測・テスト結果の対象コミットを明記しており、記載上の矛盾は確認できませんでした。

Vitest と `npm test` は実行していません。`:5174` にも干渉していません。

