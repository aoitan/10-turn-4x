# M13-A01 独立再監査報告書 — Re-audit 3

**Verdict: APPROVE**

| Blocker | Major | Minor |
| ---: | ---: | ---: |
| 0 | 0 | 0 |

**監査役** Sol  
**監査対象** M5 修正後のワークツリー  
**比較元 HEAD** `1acc610c37264d8ae7328d62b321a2e3ac3a6b7e`

前回残件 M5 は解消した。Re-audit 2 で未検出だった2つの変異を個別に適用し、補強された各テストが対応するアサーションで失敗することを確認した。変異を適用していないワークツリーでは、前回と同じ2ファイルの168件がすべて通過し、型チェックも通過した。 [Re-audit 2 の M5](M13-A01-reaudit2-sol-report.md#L48)

## M5 — 拒否後の探索継続と、予算枯渇時の仮想適用ゼロ

| 独立して適用した変異 | 検出したテスト | Vitest の結果 |
| --- | --- | --- |
| 木探索で `blocked:` の結果ノードを登録した直後、`step.stuck` と同じ経路で反復を打ち切る | `unexploredMountainBranchTest` | **検出**。`blockedContinuationSteps` が `0` になり、`1` 以上を求めるアサーションで失敗。exit `1` |
| ランナーからの予算枯渇後の再試行で、フォールバック手を仮想状態へ1回適用し、結果を破棄する | `stepMoveRetryBudgetTest` | **検出**。`totalVirtualApplyCallsA` が `22` になり、初回探索の `21` との一致を求めるアサーションで失敗。exit `1` |

### 変異1 — 地形拒否の結果ノードを作った直後に打ち切る

`edge.outcomes` への子ノード登録と `node = child` を済ませた後の条件を、`if (step.stuck)` から `if (step.stuck || step.token.startsWith("blocked:"))` に変更した。これにより、地形拒否で `stuck = true` となり、同じ反復のロールアウトも省略される。 [木探索の結果ノード登録と打ち切り](../../../src/sim/ismcts.ts#L603) · [ロールアウトの開始条件](../../../src/sim/ismcts.ts#L629)

| 固定条件 `rngSeed=2`、30反復、ロールアウト上限6 | 元コード | 変異1 |
| --- | ---: | ---: |
| `simulations` | 30 | 30 |
| `blockedOutcomeNodes` | 2 | 3 |
| `blockedOutcomeTiles` | `[3, 4]` | `[3, 4]` |
| `blockedContinuationSteps` | 3 | 0 |

元コードの根の `StepMove:A1:3` では受理11回、拒否1回を観測した。拒否した反復では、Aの第1手番を保ち、ブロック記憶 `[3]` を引き継いで、同じ粒子で `StepMove:A0:1` を選んだ。カウンターは反復内で木探索の拒否を記録し、同じプレイヤー・ターンで拒否先と異なる次の手を選んだ時点で加算する。変異後も根の `blocked:3` と拒否ノードの既存アサーションは通過し、新しい継続アサーションで `expected 0 to be greater than or equal to 1` が出た。 [継続の計測](../../../src/sim/ismcts.ts#L555) · [テストの失敗箇所](../../../tests/unit/sim-ismcts.test.ts#L456)

### 変異2 — 予算枯渇後の再試行だけで仮想適用を1回増やす

予算によって探索をスキップし、残予算が `0` で、ランナーの観測履歴と拒否先のブロック記憶がある分岐を対象とした。観測と整合する粒子を1つ生成し、選択済みフォールバック手を通常のカウンター付き `applyAi` で1回適用して、戻り値を破棄した。同じ手を返す経路のまま、再試行の仮想適用だけが `0 → 1` になることを計測した。 [仮想適用カウンター](../../../src/sim/ismcts.ts#L287) · [予算判定](../../../src/sim/ismcts.ts#L522) · [フォールバック](../../../src/sim/ismcts.ts#L680) · [ランナーの予算と集計](../../../src/sim/policies.ts#L243)

| 観測項目 | 元コード | 変異2 |
| --- | --- | --- |
| 最初に地形拒否が起きた探索マスター | `5` | `5` |
| 初回探索のコマンド | `StepMove:A1:3` | `StepMove:A1:3` |
| 初回探索の反復数／仮想適用 | `4 / 21` | `4 / 21` |
| 再試行の残予算／最低反復数 | `0 ms / 0` | `0 ms / 0` |
| 再試行の反復数／仮想適用 | `0 / 0` | `0 / 1` |
| 実局で受理された再試行のコマンド | `StepMove:A0:1` | `StepMove:A0:1` |
| 意思決定／地形再試行／実適用／予期しない拒否 | `1 / 1 / 2 / 0` | `1 / 1 / 2 / 0` |
| `totalSimulationsA`／`totalVirtualApplyCallsA` | `4 / 21` | `4 / 22` |

テストは最初の3回を `0 ms`、以降を `1000 ms` とする疑似時計を使い、同じ探索乱数と予算で初回探索を単体再現する。変異後も合計4反復のアサーションを通過し、初回探索の仮想適用21回と対局集計22回を比較した箇所で `expected 22 to be 21` が出た。直接呼び出しの `zeroBudgetFallbackTest` と、もう一方の対象テストは通過した。 [テスト条件と初回探索の再現](../../../tests/unit/sim-ismcts.test.ts#L950) · [テストの失敗箇所](../../../tests/unit/sim-ismcts.test.ts#L1004)

## 回帰確認と再検証コマンド結果

| コマンド・実行条件 | 結果 |
| --- | --- |
| `node -v` | `v24.19.0` |
| `npm run typecheck` | exit `0` |
| `TMPDIR=/tmp ./node_modules/.bin/vitest run tests/unit/sim-m7a.test.ts tests/unit/sim-ismcts.test.ts --configLoader runner --cache=false` | リポジトリ外の一時領域を使える権限で実行。Vitest `5.1.1`、2ファイル・**168件通過**。`sim-m7a` 62件、`sim-ismcts` 106件。exit `0` |
| 下記のメモリ内変異コマンド、`baseline` | 3件通過、103件スキップ。exit `0` |
| 同コマンド、`blocked` | `unexploredMountainBranchTest` のみ失敗。2件通過、103件スキップ。exit `1` |
| 同コマンド、`extra` | `stepMoveRetryBudgetTest` のみ失敗。2件通過、103件スキップ。exit `1` |
| `node --input-type=module -e …` による補助計測 | Node のモジュールフックで読み込み時にだけ計測を挿入し、同じ Vitest の `expect` を使って対象コールバックを実行。元コードは2件通過し、各変異は対応する1件で失敗。枝と試行ごとの実測値は上表に記載 |
| `git diff --check` | exit `0` |
| `shasum -a 256` による監査対象4ファイルの照合 | 最終確認時の SHA-256 は全件一致 |

通常の読み取り専用サンドボックスでは、Vitest が `/tmp` に `ssr` ディレクトリを作成する際に `EPERM` となり、`sim-m7a` の62件だけが通過した。一時領域を使える権限で再実行し、168件の結果を採用した。変異の初回試行で使用した Vite の `transform` フックでも変異の適用を確認できなかったため、Vitest ワーカーの Node ロードフックに切り替え、元のテストファイルの失敗行を確認した。

監査中の変異と補助計測はメモリ上で実行した。監査役によるリポジトリ内の編集・書き込みはゼロ。本判定の範囲は前回残件 M5、指定2ファイルのテスト、型チェックとする。

## メモリ内変異の再現

リポジトリルートで以下を実行する。Vitest ワーカーに `data:` URL でロードフックを渡し、対象ソースの編集箇所が一意であることを確認してから、読み込み時にだけ差し替える。各モードは別のプロセスで実行する。

```sh
audit_probe=$(cat <<'JS'
import { startVitest } from "vitest/node"

const mode = process.argv[1]
const preload = `
  import assert from "node:assert/strict"
  import { registerHooks } from "node:module"
  import { resolve } from "node:path"
  import { pathToFileURL } from "node:url"

  const mode = ${JSON.stringify(mode)}
  const file = pathToFileURL(resolve("src/sim/ismcts.ts")).href
  registerHooks({
    load(url, context, next) {
      const loaded = next(url, context)
      if (url.split("?")[0] !== file || mode === "baseline") return loaded
      const code = Buffer.from(loaded.source).toString()
      const anchor = mode === "blocked"
        ? "if (step.stuck) {"
        : "    const fallback = pickByPriority(rootKeyed, sanitized, profile)"
      assert.equal(code.split(anchor).length, 2)
      const replacement = mode === "blocked"
        ? 'if (step.stuck || step.token.startsWith("blocked:")) {'
        : anchor + \`
    if (skipSearch && options.timeBudgetMs === 0 && history !== undefined && rootBlocked.length > 0) {
      const particle = sampleDeterminizedState(sanitized, options.rngSeed, { history })
      if (!particle.consistent) throw new Error("audit particle inconsistent")
      void applyAi(particle.state, fallback.cmd, counter)
    }\`
      return { ...loaded, source: code.replace(anchor, replacement) }
    },
  })
`
const ctx = await startVitest(["tests/unit/sim-ismcts.test.ts"], {
  run: true,
  cache: false,
  configLoader: "runner",
  execArgv: ["--import", "data:text/javascript," + encodeURIComponent(preload)],
  experimental: { viteModuleRunner: false },
  testNamePattern: "unexploredMountainBranchTest|stepMoveRetryBudgetTest|zeroBudgetFallbackTest",
}, { cacheDir: "/tmp/m13-reaudit3-vite-cache" })
await ctx.close()
JS
)
for mode in baseline blocked extra; do
  if TMPDIR=/tmp node --input-type=module -e "$audit_probe" "$mode"; then
    result=0
  else
    result=$?
  fi
  printf '%s exit=%s\n' "$mode" "$result"
done
```