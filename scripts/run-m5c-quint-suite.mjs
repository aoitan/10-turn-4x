// M5c の形式検証（F7）を1本ずつ直列に実行し、docs/handoffs/reports/m5c-verification.md に集計する（M5c-T01）。
//
// 検査の内訳は scripts/m5c-checks.mjs（ADR-M3-01・ADR-V3-M1-01・ADR-M4a-01 と同じ方針）。実行は scripts/run-m5a-quint-suite.mjs と同じく
// scripts/formal-checks.mjs の runChecksSerially を使う:
//   1. Apalache サーバー（port 8822）をこのプロセスの子として java で直接起動し（apalache-mc は使わない）、quint compile --target=tlaplus を
//      自前のサーバーへ接続して実行する（java.io.tmpdir と子プロセスの TMPDIR はスイートの一時ディレクトリ .tmp-m5c-suite-*/os-tmp）
//   2. サーバーへ SIGTERM を送り、子プロセスの close（JVM の終了）まで待つ
//   3. Apalache の JVM が残っていないことを確かめてから tlc2.TLC を直接起動する（Apalache と TLC は同時に動かさない）
// Witness は tlc2.TLC -dumpTrace json（最短反例）→ scripts/tlc-trace-to-itf.mjs の convertF7TlcTraceToItf で厳格 ITF →
// 独立 JS チェッカー scripts/f7-ruins-choice-witness.mjs（補助変数は読まない。コアは F5 チェッカー、霧は F6 チェッカーの同期規則、
// 選択フェーズはこのチェッカーの規則で計算し直す）で確かめ、artifacts/m5c-witnesses と固定フィクスチャ tests/mbt/fixtures/m5c-witnesses を同期する。
// スイートの前後で OS の TMPDIR にある SANY* の数を数え、増えていれば失敗にする（M4a-A01-S06）。
// 既存 18 本（M1〜M5a）の .qnt の SHA-256 が docs/handoffs/reports/m5a-verification.md の表と1バイトも違わないこと、
// tests/regressions/itf/ が .gitkeep だけであることも確かめる。
//
// 生ログは artifacts/m5c-suite/<ID>.log、集計は artifacts/m5c-suite/m5c-summary.json。
// 使い方: node scripts/run-m5c-quint-suite.mjs [ID の接頭辞 ...]（省略時は全件。接頭辞を指定したときはレポートを書かない）
import { spawnSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, relative } from "node:path"
import { APALACHE_JAR, APALACHE_JVM_ARGS, FORMAL_ENV, JAVA_EXE, QUINT, ROOT, runChecksSerially, selectChecks, sha256, TLC_HEAP, TLC_WORKERS } from "./formal-checks.mjs"
import { EXISTING_QNT_FILES, F7, F7W, M5C_CHECKS, parseF7Instances, renderM5cStepTable } from "./m5c-checks.mjs"

const LOG_DIR = join(ROOT, "artifacts/m5c-suite")
const REPORT = join(ROOT, "docs/handoffs/reports/m5c-verification.md")
const BASE_REPORT = join(ROOT, "docs/handoffs/reports/m5a-verification.md")
const REGRESSIONS = join(ROOT, "tests/regressions/itf")
// 1本あたりの上限。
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

/** OS の TMPDIR（このプロセスの TMPDIR）にある SANY* の名前。 */
const osTmp = tmpdir()
const sanyNames = () => readdirSync(osTmp).filter((n) => n.startsWith("SANY")).sort()

/** m5a-verification.md の SHA-256 表（M1〜M5a の .qnt）。 @returns {Map<string, string>} */
function baseHashes() {
  const out = new Map()
  if (!existsSync(BASE_REPORT)) return out
  for (const line of readFileSync(BASE_REPORT, "utf8").split("\n")) {
    const m = /^\| (formal\/\S+\.qnt) \| ([0-9a-f]{64}) \|/.exec(line)
    if (m) out.set(/** @type {string} */ (m[1]), /** @type {string} */ (m[2]))
  }
  return out
}

// ===== 実行 =====

const filters = process.argv.slice(2)
const selected = selectChecks(filters, M5C_CHECKS)
const sanyBefore = sanyNames()
const startedAt = new Date()
const results = await runChecksSerially(selected, { logDir: LOG_DIR, tmpPrefix: ".tmp-m5c-suite-", timeoutMs: TIMEOUT_MS })
const finishedAt = new Date()
const sanyAfter = sanyNames()
const sanyAdded = sanyAfter.filter((n) => !sanyBefore.includes(n))
const failed = results.filter((r) => !r.ok).length
const hashes = qntFiles(join(ROOT, "formal")).map((p) => ({ file: relative(ROOT, p), sha: sha256(readFileSync(p)) }))
const base = baseHashes()
const hashMismatch = EXISTING_QNT_FILES.filter((f) => {
  const now = hashes.find((h) => h.file === f)
  return now === undefined || base.get(f) !== now.sha
})
const regressionFiles = readdirSync(REGRESSIONS).sort()
const regressionsOk = JSON.stringify(regressionFiles) === JSON.stringify([".gitkeep"])
writeFileSync(join(LOG_DIR, "m5c-summary.json"), `${JSON.stringify({
  startedAt: startedAt.toISOString(), finishedAt: finishedAt.toISOString(), jvmArgs: APALACHE_JVM_ARGS,
  osTmp, sanyBefore: sanyBefore.length, sanyAfter: sanyAfter.length, sanyAdded, hashMismatch, regressionFiles,
  checks: results.map((r) => ({ id: r.check.id, family: r.check.family, kind: r.check.kind, expected: r.check.expected, ok: r.ok, exit: r.status, wallMs: r.ms, tlc: r.tlc, note: r.note, itfSha256: r.itfSha })),
}, null, 2)}\n`)
console.log(`${selected.length - failed}/${selected.length} 件が期待どおり`)
console.log(`OS の TMPDIR（${osTmp}）の SANY*: 前 ${sanyBefore.length}・後 ${sanyAfter.length}・新規 ${sanyAdded.length}`)
console.log(`既存 ${EXISTING_QNT_FILES.length} 本（M1〜M5a）の .qnt の SHA-256: m5a-verification.md との不一致 ${hashMismatch.length} 件${hashMismatch.length > 0 ? `（${hashMismatch.join(", ")}）` : ""}`)
console.log(`tests/regressions/itf/: ${regressionFiles.join(", ") || "（空）"}${regressionsOk ? "" : "（.gitkeep だけではありません）"}`)
const ok = failed === 0 && sanyAdded.length === 0 && hashMismatch.length === 0 && regressionsOk

if (filters.length === 0) writeFileSync(REPORT, renderReport())
process.exit(ok ? 0 : 1)

// ===== レポート =====

function renderReport() {
  const rel = (/** @type {string} */ p) => relative(ROOT, p)
  const ms = (/** @type {number} */ n) => (n >= 60_000 ? `${(n / 60_000).toFixed(1)}分（${n}ms）` : `${(n / 1000).toFixed(1)}秒（${n}ms）`)
  const total = results.reduce((acc, r) => acc + r.ms, 0)
  const tlcTotal = results.filter((r) => r.check.kind === "tlc").reduce((acc, r) => acc + r.ms, 0)
  const instances = { ...parseF7Instances(readFileSync(join(ROOT, F7), "utf8")), ...parseF7Instances(readFileSync(join(ROOT, F7W), "utf8")) }
  const passIds = results.filter((r) => r.check.kind === "tlc" && r.check.expected === "pass")
  const negIds = results.filter((r) => r.check.kind === "tlc" && r.check.expected === "violation")
  const lines = [
    "# M5c 形式検証レポート（自動生成）",
    "",
    "`node scripts/run-m5c-quint-suite.mjs` の出力です。手で編集しません。",
    "",
    `- 開始: ${startedAt.toISOString()}`,
    `- 終了: ${finishedAt.toISOString()}（検査の所要合計 ${ms(total)}、うち TLC 全探索・負例 ${ms(tlcTotal)}、直列）`,
    `- 総合結果: **${ok ? "PASS" : "FAIL"}**（検査 ${results.length - failed}/${results.length}、OS の TMPDIR の SANY* の増加 ${sanyAdded.length} 件、M1〜M5a の .qnt のハッシュ不一致 ${hashMismatch.length} 件、tests/regressions/itf/ ${regressionsOk ? ".gitkeep のみ" : regressionFiles.join(", ")}）`,
    `- Apalache の JVM: ${APALACHE_JVM_ARGS}（TLA+ 変換のサーバー）、TLC: tlc2.TLC を直接起動（${TLC_HEAP}・workers ${TLC_WORKERS}。Witness は workers 1）`,
    `- OS の TMPDIR（${osTmp}）の SANY*: スイート前 ${sanyBefore.length} 件・後 ${sanyAfter.length} 件・新規 ${sanyAdded.length} 件${sanyAdded.length > 0 ? `（${sanyAdded.join(", ")}）` : ""}`,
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
    `## モデルの SHA-256（formal/ 以下の全 .qnt ${hashes.length} 本。M1〜M5a の ${EXISTING_QNT_FILES.length} 本は docs/handoffs/reports/m5a-verification.md の値と照合）`,
    "",
    "| ファイル | SHA-256 | m5a-verification.md との照合 |",
    "|---|---|---|",
    ...hashes.map((h) => `| ${h.file} | ${h.sha} | ${EXISTING_QNT_FILES.includes(h.file) ? (base.get(h.file) === h.sha ? "一致" : "**不一致**") : "M5c で新規"} |`),
    "",
    "## 検査結果",
    "",
    "「違反」が期待の行は、反例が見つかることが正しい結果です（tlc2.TLC の終了コードは不変条件違反12、時相性質違反13）。",
    "所要は JVM 起動・TLA+ 変換を含む実測です。TLC はすべて、TLA+ 変換に使った Apalache サーバーの終了（close）と Apalache JVM の不在を確かめてから起動しました（各生ログ artifacts/m5c-suite/<ID>.log に記録）。",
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
    "## ステップ換算表（反例の長さ・検査の深さとゲームターン数）",
    "",
    "1 Quint ステップは1操作（1歩移動・近接攻撃・長距離攻撃・施設建設・徴兵（出現／不発）・技術の解禁・追加研究・手番終了・遺跡の報酬選択・決着後の無変化）。",
    "選択ありで未探索の遺跡を初回領有する手番終了は、① 領有確定だけの1ステップ（選択フェーズへ）になり、②〜⑧ は最後の報酬選択のステップで行う。",
    "霧と観測の同期は各ステップの中で行う（霧だけのステップはない）。",
    "盤面・「部隊（操作できる）」の数と名前・選択と霧の設定は、各モジュールの f7_machine の定数を .qnt から読み取った値です（scripts/m5c-checks.mjs の parseF7Instances）。",
    "",
    ...renderM5cStepTable({ instances, depthOf, witnessLengths }),
    "",
    "## 検査の範囲",
    "",
    `- TLC 全探索 ${passIds.length} 本（${passIds.map((r) => r.check.tlc?.main).join("・")}）は、すべて allInvariants（P7-01 フェーズ排他・行動枠0、P7-02 キューの整合、`,
    "  P7-03 霧秘匿、P7-04 = F6 の全不変条件。コアは F5 の P5-01〜P5-11 の写し）と propF7Transitions（F5 の遷移規則・① 領有確定・中間と最後の報酬選択・",
    "  選択ありの即時報酬の禁止・探索単調性・スナップショットの非漏洩・観測の非干渉（選択フェーズの観測を含む）・決着後の凍結）を検査する。",
    `- TLC 負例 ${negIds.length} 本。意図的バグ4種（stepF7LeaksPhaseToOpponent・stepF7AllowsOtherActionInChoice・stepF7DoubleRuinsReward・`,
    "  stepF7ConsumesSlotOnChoice）は、どれも時相性質 propF7Transitions 単独と、対応する P7 の不変条件単独の両方で違反になる。",
    "",
    "## 制約・未検証の範囲",
    "",
    "- F7 は BFS（foldl）を含むので Apalache の有界 SMT 検査は行わない（ADR-M3-01）。Apalache は型検査と TLA+ 変換だけに使う。",
    "- 候補プールは1種・候補数1（M5c-02）。choiceIndex の非決定は 0 だけで、候補3つ化・抽選（rngState の消費）は形式モデルの対象外（M5c のスコープ外）。",
    "- 選択フェーズの間は ② 補給再計算と ③ 首都陥落を保留するので、P5-05（補給接続の閉包）と P5-09 の「進行中なら首都は落ちていない」は選択フェーズ中だけ検査しない",
    "  （どちらも最後の報酬選択のステップで計算し直し、propF7Transitions の endOk が遷移として検査する）。",
    "- 非干渉は1つの遷移の前後で検査する（F6 と同じ）: 進行中のまま、p の視界と見えるもの・p の経済・p の explored・p の選択フェーズの観測が変わらなければ observe(p) は変わらない。",
    "  霧ありの相手側の選択フェーズの観測は常に正規化値なので、相手の遺跡踏破・保留・候補・報酬は、視界内の盤面の変化を除いて相手側へ漏れない。",
    "- 首都陥落の順序は BOARD_F7_FALL（BOARD_2X6_F5 と同じグラフで初期の領有と配置だけを変えた盤面）で検査する。BOARD_2X6_F5 では首都陥落と遺跡踏破が",
    "  同じ手番に重なるまでに 3 ターン以上・4 部隊以上の操作が要り、全探索の状態数が大きくなりすぎるため。",
    "- 全探索していない組み合わせ: 3 部隊以上の移動と選択フェーズ、戦闘技術・内政・航海・徴兵と選択フェーズの同時発生、回復つきの候補（今回は回復0）。",
    "  これらは f7_mbt（3T・全6部隊・全操作）のシミュレーション（allInvariants）と M5c-T03 の MBT 照合で補う。",
    "- 設定は F7_MODEL_CONFIG（= F5_MODEL_CONFIG）と FOG_ENABLED・RUINS_CHOICE_ENABLED・RUINS_CANDIDATE_COUNT（既定 true・true・1）。",
    "- Apalache サーバーは apalache-mc を経由せず同じ JVM 引数で java を直接起動し、java.io.tmpdir と子プロセスの TMPDIR をスイートの一時ディレクトリ（.tmp-m5c-suite-*/os-tmp）にする。",
    "  スイート終了時に Apalache の JVM がないことを確かめてから一時ディレクトリごと削除し、OS の TMPDIR に SANY* を残さない（M4a-A01-S06。上の件数で確認）。",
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
