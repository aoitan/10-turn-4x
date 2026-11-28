// M3 の形式検証（F1・F2・F3・F0）を1本ずつ直列に実行し、docs/handoffs/reports/m3-verification.md に集計する（M3-T03）。
//
// 検査の内訳（50件）は scripts/m3-checks.mjs（ADR-M3-01・ADR-V3-M1-01）。
// TLC（全探索・負例・Witness）は次の順で実行する（M3-A01-S01、scripts/formal-jvm.mjs・scripts/formal-checks.mjs）:
//   1. Apalache サーバー（port 8822）をこのプロセスの子として起動し、quint compile --target=tlaplus（--invariant・--temporal で
//      q_inv・q_temporalProps を付ける）を --server-endpoint で接続して実行する
//   2. サーバーへ SIGTERM を送り、子プロセスの close（JVM の終了）まで待つ
//   3. Apalache の JVM が残っていないことを確かめ（ログに記録）、tlc2.TLC を直接起動する（cfg は INVARIANT q_inv / PROPERTY q_temporalProps）
// quint verify --backend=tlc は、変換に使った Apalache サーバーを同じ CLI プロセスに残したまま TLC を動かすので使わない。
// Witness は tlc2.TLC -dumpTrace json（最短反例）→ scripts/tlc-trace-to-itf.mjs で厳格 ITF（JSON メンバーの重複も拒否）→
// 独立 JS チェッカー（scripts/itf-strict.mjs 使用、補助変数は読まない）で確かめる。
// F0 の Witness は -workers 1（決定的な最短反例）で探し、artifacts/m3-witnesses と固定フィクスチャ tests/mbt/fixtures/m3-witnesses を同期する。
//
// プロセス衛生: 開始前に残っている Apalache の JVM を止めて終了を確かめ、tlc2.TLC が動いていれば始めない。
// 検査は1本ずつ直列に実行し、並列・待ち合わせのポーリングはしない（待機は子プロセスの close と OS の終了通知）。
// 生ログは artifacts/m3-suite/<ID>.log、集計は artifacts/m3-suite/m3-summary.json。
// 使い方: node scripts/run-m3-quint-suite.mjs [ID の接頭辞 ...]（省略時は全件。接頭辞を指定したときはレポートを書かない）
import { spawnSync } from "node:child_process"
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { join, relative } from "node:path"
import { APALACHE_JAR, APALACHE_JVM_ARGS, FORMAL_ENV, JAVA_EXE, QUINT, ROOT, runChecksSerially, selectChecks, sha256, TLC_HEAP, TLC_WORKERS } from "./formal-checks.mjs"
import { M3_CHECKS } from "./m3-checks.mjs"

const LOG_DIR = join(ROOT, "artifacts/m3-suite")
const REPORT = join(ROOT, "docs/handoffs/reports/m3-verification.md")
// 1本あたりの上限。最長は F2 sea の TLC 全探索（冪集合カット版 P-05 のみ）。
const TIMEOUT_MS = 3_600_000

/** formal/ 以下の .qnt を再帰的に列挙する。 @param {string} dir @returns {string[]} */
function qntFiles(dir) {
  return readdirSync(dir).sort().flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return qntFiles(path)
    return name.endsWith(".qnt") ? [path] : []
  })
}

/** @param {string} command @param {string[]} args */
const versionOf = (command, args) => {
  const proc = spawnSync(command, args, { cwd: ROOT, encoding: "utf8", env: FORMAL_ENV })
  return `${proc.stdout ?? ""}${proc.stderr ?? ""}`.trim().split("\n").filter(Boolean)[0] ?? "不明"
}

// ===== 実行 =====

const filters = process.argv.slice(2)
const selected = selectChecks(filters, M3_CHECKS)
const startedAt = new Date()
const results = await runChecksSerially(selected, { logDir: LOG_DIR, tmpPrefix: ".tmp-m3-suite-", timeoutMs: TIMEOUT_MS })
const finishedAt = new Date()
const failed = results.filter((r) => !r.ok).length
writeFileSync(join(LOG_DIR, "m3-summary.json"), `${JSON.stringify({
  startedAt: startedAt.toISOString(), finishedAt: finishedAt.toISOString(), jvmArgs: APALACHE_JVM_ARGS,
  checks: results.map((r) => ({ id: r.check.id, family: r.check.family, kind: r.check.kind, expected: r.check.expected, ok: r.ok, exit: r.status, wallMs: r.ms, tlc: r.tlc, note: r.note, itfSha256: r.itfSha })),
}, null, 2)}\n`)
console.log(`${selected.length - failed}/${selected.length} 件が期待どおり`)

if (filters.length === 0) writeFileSync(REPORT, renderReport())
process.exit(failed === 0 ? 0 : 1)

// ===== レポート =====

function renderReport() {
  const rel = (/** @type {string} */ p) => relative(ROOT, p)
  const ms = (/** @type {number} */ n) => (n >= 60_000 ? `${(n / 60_000).toFixed(1)}分（${n}ms）` : `${(n / 1000).toFixed(1)}秒（${n}ms）`)
  const total = results.reduce((acc, r) => acc + r.ms, 0)
  const lines = [
    "# M3 形式検証レポート（自動生成）",
    "",
    "`node scripts/run-m3-quint-suite.mjs` の出力です。手で編集しません。",
    "",
    `- 開始: ${startedAt.toISOString()}`,
    `- 終了: ${finishedAt.toISOString()}（検査の所要合計 ${ms(total)}、直列）`,
    `- 総合結果: **${failed === 0 ? "PASS" : "FAIL"}**（${results.length - failed}/${results.length}）`,
    `- Apalache の JVM: ${APALACHE_JVM_ARGS}（TLA+ 変換と Apalache 有界検査のサーバー）、TLC: tlc2.TLC を直接起動（${TLC_HEAP}・workers ${TLC_WORKERS}、formal/tlc-f1.json と同じ。Witness は F1 2・F2/F3 4・F0 1 workers）`,
    "",
    "## バージョン",
    "",
    "| ツール | 値 |",
    "|---|---|",
    `| Node.js | ${process.version} |`,
    `| Quint | ${versionOf(QUINT, ["--version"])} |`,
    `| Java（.tools） | ${versionOf(JAVA_EXE, ["-version"])} |`,
    `| Apalache | ${rel(APALACHE_JAR)} |`,
    "",
    "## モデルの SHA-256（formal/ 以下の全 .qnt）",
    "",
    "| ファイル | SHA-256 |",
    "|---|---|",
    ...qntFiles(join(ROOT, "formal")).map((p) => `| ${rel(p)} | ${sha256(readFileSync(p))} |`),
    "",
    "## 検査結果",
    "",
    "「違反」が期待の行は、反例が見つかることが正しい結果です（tlc2.TLC の終了コードは不変条件違反12、時相性質違反13）。",
    "所要は JVM 起動・TLA+ 変換を含む実測です。TLC はすべて、TLA+ 変換に使った Apalache サーバーの終了（close）と Apalache JVM の不在を確かめてから起動しました（各生ログ artifacts/m3-suite/<ID>.log に記録）。",
    "",
    "| ID | 系 | 種類 | 対象 | 期待 | 判定 | 終了コード | 所要 | TLC generated | TLC distinct | TLC深さ | TLC残り | 補足 |",
    "|---|---|---|---|---|---|---|---|---|---|---|---|---|",
    ...results.map((r) => {
      const t = r.tlc
      return `| ${r.check.id} | ${r.check.family} | ${r.check.kind} | ${r.check.property.replaceAll("|", "\\|")} | ${r.check.expected === "pass" ? "成功" : "違反"} | ${r.ok ? "OK" : "NG"} | ${r.status} | ${ms(r.ms)} | ${t?.generated ?? "—"} | ${t?.distinct ?? "—"} | ${t?.depth ?? "—"} | ${t?.queued ?? "—"} | ${(r.note || "—").replaceAll("|", "\\|")} |`
    }),
    "",
    "## Witness ITF",
    "",
    "| Witness | 状態数 | SHA-256 | ファイル |",
    "|---|---|---|---|",
    ...results.filter((r) => r.check.witness && r.itfSha).map((r) => `| ${r.check.witness?.name} | ${r.states} | ${r.itfSha} | ${r.check.witness?.path} |`),
    "",
    "## ステップ換算表（--max-steps・反例の長さとゲームターン数）",
    "",
    "1 Quint ステップは1操作（1歩移動・近接攻撃・手番終了・決着後の無変化）。1部隊は1手番に最大2操作、手番終了が1操作。",
    "",
    "| 対象 | 部隊（操作できる） | 1手番の操作数 | 1ゲームターン（A＋B） | 設定ターン | 全ターン完走に要るステップ | 検査の深さ |",
    "|---|---|---|---|---|---|---|",
    "| F1 f1_turn_movement | 4（4） | 1〜5 | 2〜10 | 2 | 4〜20 | TLC 全探索（全到達状態）、Apalache --max-steps=2 |",
    "| F1 f1_turn_ten_turns | 4（A0・B0） | 1〜3 | 2〜6 | 10 | 20〜60 | TLC 全探索（Option A+B） |",
    "| F2 land / sea | 4 / 4（全部） | — | — | 3 | — | TLC 全探索（全到達状態） |",
    "| F3 main / ten | 4 / 2（全部） | 1〜5 / 1〜3 | 2〜10 / 2〜6 | 3 / 10 | 6〜30 / 20〜60 | TLC 全探索、Apalache --max-steps=3（main） |",
    `| F0 f0_mvp_main | 4（4） | 1〜5 | 2〜10 | 2 | 4〜20 | TLC 全探索（深さ ${depthOf("f0-tlc-main")}） |`,
    `| F0 f0_mvp_ten_turns | 4（A0） | A: 1〜3 / B: 1 | 2〜4 | 10 | 20〜40 | TLC 全探索（深さ ${depthOf("f0-tlc-ten-turns")}、weakFair 時相込み） |`,
    "| F0 MBT（scripts/generate-f0-traces.mjs） | 4（4） | 1〜5 | 2〜10 | 2 | 4〜20 | --max-steps=40（全トレースが決着し、残りは stayFinished）、固定シード 20261128 の50本 |",
    `| F0 Witness W0-01〜W0-07 | 4（4） | 1〜5 | 2〜10 | 3 | — | 反例の長さ ${witnessLengths(["W0-01", "W0-02", "W0-03", "W0-04", "W0-05", "W0-06", "W0-07"])} |`,
    `| F0 Witness W0-08 | 4（A0・B0） | 1〜3 | 2〜6 | 10 | 20〜60 | 反例の長さ ${witnessLengths(["W0-08"])} |`,
    "",
    "## 制約・未検証の範囲",
    "",
    "- F0・F2 は BFS（foldl）を含むので Apalache の有界 SMT 検査は行わない（ADR-M3-01）。Apalache は型検査と TLA+ 変換だけに使う。",
    "- F2 の TLC 全探索は冪集合カット版 P-05（invP05_SupplyMatchesClosure）だけを検査する。距離 witness 版（invP05_SupplyClosureNoPowerset）は M3-T01a の全探索（sea 2時間26分）で通過済み。",
    "- F0 f0_mvp_main は MAX_TURNS = 2。MAX_TURNS = 3 は3分で深さ16・待ち行列151万と増え続け10分以内に収まらなかった（M3-T03 実測）。3ターン目に届く事象（遮断→飛び地 +1→奪還→接続 +2）は Witness W0-03（MAX_TURNS = 3）で確かめる。",
    "- F0 f0_mvp_ten_turns は ADR-V3-M1-01 の Option A+B（写しなし・通行回数を閾値で頭打ち）に加え、操作できる部隊を A0 に絞る（B は毎手番すぐ手番終了。B の部隊は盤上に残り、攻撃・反撃・遮断の相手になる）。A0・B0 を操作する設定は、weakFair 時相込みで7分経っても深さ26・120万 distinct、時相なしでも4分で深さ28・240万 distinct、A0・A1 は weakFair 込みで2分で深さ18・55万 distinct と、どれも待ち行列が増え続けた（資金が経路ごとに違うため）。",
    "  f0_mvp_ten_turns の allInvariants は P-01〜P-12 の12個の式を列挙するが、TRACK_SNAPSHOT = false では遷移前の写し（pre・lastAction の精算記録）を使う部分（inTurnStep・afterEnd・afterStay が偽になる分岐や、TRACK_SNAPSHOT 条件の付いた式）が真になり、実質的に検査されない。写しを使わない部分は引き続き検査される。",
    "  - P-02: 残り枠・MP の境界、手番外・決着後・死亡部隊（not(isAlive(u))。手番側の部隊を含む）の MP が 0 で actedThisTurn・hasMovedThisTurn が偽・visitedThisTurn が空になる一時状態条件、行動済みフラグと MP の対応、訪問マスの整合は有効。無効になるのは inTurnStep を使う手番内の往復禁止（位置が変わった生存部隊が遷移前に訪問済みのマスへ入らない）の前後比較だけ。",
    "  - P-09: 撃破数の照合、VP 内訳と状態の整合（進行中は NoVp、決着時は現在の VP）、Draw と DrawResult の対応、進行中は首都未陥落（status == Playing implies capW == NoWinner）、決着理由と首都・経済・VP の整合は有効。無効になるのは (afterEnd and status == Playing) implies ecoW == NoWinner（手番終了後に経済勝利条件を満たしたまま Playing に残らない）だけで、propF0Transitions にこの代替はない。",
    "  - P-11: 決着時の frozen 集合・phase == GameOver・remainingSlots == 0 の整合と、進行中（else 節）の frozen == Set() かつ phase == PlayerTurn は有効。無効になるのは afterStay を使う事後比較（決着後の StayFinished で units・tiles・treasury・defeatedEnemyCount・turn・activePlayer・remainingSlots が遷移前と同じ）だけ。凍結そのものは frozen と propF0Transitions の status == Finished 節（観測項目が次状態でも不変）で検査する。",
    "  - P-03: 進行中の未移動の生存部隊が自領にいる条件は有効。無効になるのは、inTurnStep の手番内の領有不変、afterEnd の手番末の領有確定と捕獲記録 la.captured、afterStay の決着後 tiles == la.preTiles。propF0Transitions は、手番内の領有不変、手番末の ownersAfterEnd との一致、決着後の tiles 全体の不変を照合する。la.captured 自体は参照しない。",
    "  - P-04: 通行回数の非負と、通行閾値と道路の一致は有効。無効になるのは、TRACK_SNAPSHOT 条件付きの通行増分、道路維持、道路生成記録 la.roadBuilt。propF0Transitions は道路・通行回数の操作ごとの変化を照合しない（照合範囲外。決着後の tiles は凍結として不変を照合する）。",
    "  - P-06: A 進行中は全マスが未収穫であること、収穫済みは領有された陸だけであることは有効。無効になるのは、inTurnStep の手番内の収穫不変と、afterEnd の手番末の台帳内訳（la.firstArrival・la.stableConnected・la.stableEnclave）と収穫ビットの前後比較。propF0Transitions は、手番内の収穫不変を照合する。さらに next(turn) == turn となる同じターン内の手番終了（A の手番末と、決着した B の手番末の両方）では、既存の収穫ビットを保持して endFirst・endStable のマスを収穫済みにする harvestAfterEnd との一致を、未決着の B の手番末（ターンが進むとき）では全収穫ビットを解除する noHarvest との一致を照合する。精算台帳自体は参照しない。",
    "  - P-07: 両勢力の資金が非負であることは有効。無効になるのは、inTurnStep・afterStay の資金不変（la.preTreasury との比較）と、afterEnd の手番末の台帳・単価区分・対象集合。propF0Transitions は、手番内・決着後の資金不変と、手番末に手番側が endIncome(next(connectedTiles).get(activePlayer))（次状態の補給接続で接続・飛び地を区分）だけ増え、相手側が不変であることを照合する。ここで先着 endFirst は、手番側の生存部隊がいて、手番前の所有者が手番側と異なる未収穫の陸マス。安定生産 endStable は、首都陥落時は空集合、それ以外は領有確定後（ownersAfterEnd）に手番側が領有する未収穫の陸マスから endFirst を除いた集合。前状態の自領だけが先着対象になるわけではない。精算台帳自体は参照しない。",
    "  - P-08: HP 範囲、生存と位置・地形・所属などの状態条件は有効。無効になるのは、inTurnStep の手番内の HP 非増加と、afterEnd の手番末の回復対象 la.healed・HP 差。propF0Transitions は手番内の HP 非増加だけを照合し、手番末の回復対象・回復量は照合範囲外。",
    "  時相性質 propF0Transitions が生の前後状態（ownerMap・harvestMap・treasury・hpMap・turn・activePlayer・凍結される観測項目）だけから代わりに検査するのは、領有（手番内は不変、手番末は ownersAfterEnd と一致）、資金（手番内・決着後は不変、手番末は次状態の補給接続で区分した endIncome だけ手番側が増え、相手側は不変）、収穫記録（手番内は不変、同じターン内の手番末は harvestAfterEnd と一致、未決着の B の手番末は noHarvest と一致）、凍結（決着後は観測13項目が変わらない）、10T の B 手番での手番交代禁止、手番内の部隊 HP が増えないこと。代替しないのは、MP、道路・通行回数、手番内の往復禁止、回復量（手番末の回復対象・回復量の照合）、P-09 の afterEnd and status == Playing の部分、la.captured と精算台帳。これらのうち MP・道路・往復禁止・回復量は f0_mvp_main（写しあり）の全探索で検査する。",
    "  10T の VP 決着の TS 照合は、A0・B0 を操作する Witness W0-08 で行う。",
    "- TS との照合（MBT）は通行回数を頭打ちしないインスタンス（f0_mvp_main・f0_witnesses_main・f0_witnesses_ten）だけで行う。",
    "- F1 の Witness・TLC は M2 の F1 モデルの検査で、M3 の経済・補給は含まない（F1 の TS 照合は F0 の MBT に置き換えた）。",
    "",
  ]
  return `${lines.join("\n")}`
}

/** @param {string} id */
function depthOf(id) {
  return results.find((r) => r.check.id === id)?.tlc?.depth ?? "—"
}

/** @param {string[]} names */
function witnessLengths(names) {
  return names.map((n) => {
    const r = results.find((x) => x.check.witness?.name === n)
    return `${n}: ${r?.states === undefined ? "—" : `${r.states - 1}ステップ`}`
  }).join("、")
}
