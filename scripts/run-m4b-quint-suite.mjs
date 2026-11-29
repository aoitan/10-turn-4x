// M4b の形式検証（F5）を1本ずつ直列に実行し、docs/handoffs/reports/m4b-verification.md に集計する（M4b-T01）。
//
// 検査の内訳は scripts/m4b-checks.mjs（ADR-M3-01・ADR-V3-M1-01・ADR-M4a-01 と同じ方針）。実行は scripts/run-m4a-quint-suite.mjs と同じく
// scripts/formal-checks.mjs の runChecksSerially を使う:
//   1. Apalache サーバー（port 8822）をこのプロセスの子として java で直接起動し（apalache-mc は使わない）、quint compile --target=tlaplus を
//      自前のサーバーへ接続して実行する（java.io.tmpdir と子プロセスの TMPDIR はスイートの一時ディレクトリ .tmp-m4b-suite-*/os-tmp）
//   2. サーバーへ SIGTERM を送り、子プロセスの close（JVM の終了）まで待つ
//   3. Apalache の JVM が残っていないことを確かめてから tlc2.TLC を直接起動する（Apalache と TLC は同時に動かさない）
// Witness は tlc2.TLC -dumpTrace json（最短反例）→ scripts/tlc-trace-to-itf.mjs の convertF5TlcTraceToItf で厳格 ITF →
// 独立 JS チェッカー scripts/f5-tech-ranged-witness.mjs（scripts/itf-strict.mjs 使用、補助変数は読まない）で確かめ、
// artifacts/m4b-witnesses と固定フィクスチャ tests/mbt/fixtures/m4b-witnesses を同期する。
// スイートの前後で OS の TMPDIR にある SANY* の数を数え、増えていれば失敗にする（M4a-A01-S06）。
//
// 生ログは artifacts/m4b-suite/<ID>.log、集計は artifacts/m4b-suite/m4b-summary.json。
// 使い方: node scripts/run-m4b-quint-suite.mjs [ID の接頭辞 ...]（省略時は全件。接頭辞を指定したときはレポートを書かない）
import { spawnSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, relative } from "node:path"
import { APALACHE_JAR, APALACHE_JVM_ARGS, FORMAL_ENV, JAVA_EXE, QUINT, ROOT, runChecksSerially, selectChecks, sha256, TLC_HEAP, TLC_WORKERS } from "./formal-checks.mjs"
import { F5, F5W, M4B_CHECKS, parseF5Instances, renderM4bStepTable } from "./m4b-checks.mjs"

const LOG_DIR = join(ROOT, "artifacts/m4b-suite")
const REPORT = join(ROOT, "docs/handoffs/reports/m4b-verification.md")
const M4A_REPORT = join(ROOT, "docs/handoffs/reports/m4a-verification.md")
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

/** m4a-verification.md の SHA-256 表（M1〜M4a の .qnt）。 @returns {Map<string, string>} */
function m4aHashes() {
  const out = new Map()
  if (!existsSync(M4A_REPORT)) return out
  for (const line of readFileSync(M4A_REPORT, "utf8").split("\n")) {
    const m = /^\| (formal\/\S+\.qnt) \| ([0-9a-f]{64}) \|$/.exec(line)
    if (m) out.set(/** @type {string} */ (m[1]), /** @type {string} */ (m[2]))
  }
  return out
}

// ===== 実行 =====

const filters = process.argv.slice(2)
const selected = selectChecks(filters, M4B_CHECKS)
const sanyBefore = sanyNames()
const startedAt = new Date()
const results = await runChecksSerially(selected, { logDir: LOG_DIR, tmpPrefix: ".tmp-m4b-suite-", timeoutMs: TIMEOUT_MS })
const finishedAt = new Date()
const sanyAfter = sanyNames()
const sanyAdded = sanyAfter.filter((n) => !sanyBefore.includes(n))
const failed = results.filter((r) => !r.ok).length
const hashes = qntFiles(join(ROOT, "formal")).map((p) => ({ file: relative(ROOT, p), sha: sha256(readFileSync(p)) }))
const m4a = m4aHashes()
const hashMismatch = hashes.filter((h) => m4a.has(h.file) && m4a.get(h.file) !== h.sha)
const missingOld = [...m4a.keys()].filter((f) => !hashes.some((h) => h.file === f))
writeFileSync(join(LOG_DIR, "m4b-summary.json"), `${JSON.stringify({
  startedAt: startedAt.toISOString(), finishedAt: finishedAt.toISOString(), jvmArgs: APALACHE_JVM_ARGS,
  osTmp, sanyBefore: sanyBefore.length, sanyAfter: sanyAfter.length, sanyAdded,
  checks: results.map((r) => ({ id: r.check.id, family: r.check.family, kind: r.check.kind, expected: r.check.expected, ok: r.ok, exit: r.status, wallMs: r.ms, tlc: r.tlc, note: r.note, itfSha256: r.itfSha })),
}, null, 2)}\n`)
console.log(`${selected.length - failed}/${selected.length} 件が期待どおり`)
console.log(`OS の TMPDIR（${osTmp}）の SANY*: 前 ${sanyBefore.length}・後 ${sanyAfter.length}・新規 ${sanyAdded.length}`)
if (hashMismatch.length > 0 || missingOld.length > 0) console.log(`M4a までの .qnt のハッシュが m4a-verification.md と違います: ${[...hashMismatch.map((h) => h.file), ...missingOld].join(", ")}`)
const ok = failed === 0 && sanyAdded.length === 0 && hashMismatch.length === 0 && missingOld.length === 0

if (filters.length === 0) writeFileSync(REPORT, renderReport())
process.exit(ok ? 0 : 1)

// ===== レポート =====

function renderReport() {
  const rel = (/** @type {string} */ p) => relative(ROOT, p)
  const ms = (/** @type {number} */ n) => (n >= 60_000 ? `${(n / 60_000).toFixed(1)}分（${n}ms）` : `${(n / 1000).toFixed(1)}秒（${n}ms）`)
  const total = results.reduce((acc, r) => acc + r.ms, 0)
  const tlcTotal = results.filter((r) => r.check.kind === "tlc").reduce((acc, r) => acc + r.ms, 0)
  const instances = { ...parseF5Instances(readFileSync(join(ROOT, F5), "utf8")), ...parseF5Instances(readFileSync(join(ROOT, F5W), "utf8")) }
  const snapshotOn = Object.values(instances).filter((i) => i.trackSnapshot).map((i) => i.name)
  const snapshotOff = Object.values(instances).filter((i) => !i.trackSnapshot).map((i) => i.name)
  const passIds = results.filter((r) => r.check.kind === "tlc" && r.check.expected === "pass")
  const negIds = results.filter((r) => r.check.kind === "tlc" && r.check.expected === "violation")
  const lines = [
    "# M4b 形式検証レポート（自動生成）",
    "",
    "`node scripts/run-m4b-quint-suite.mjs` の出力です。手で編集しません。",
    "",
    `- 開始: ${startedAt.toISOString()}`,
    `- 終了: ${finishedAt.toISOString()}（検査の所要合計 ${ms(total)}、うち TLC 全探索・負例 ${ms(tlcTotal)}、直列）`,
    `- 総合結果: **${ok ? "PASS" : "FAIL"}**（検査 ${results.length - failed}/${results.length}、OS の TMPDIR の SANY* の増加 ${sanyAdded.length} 件、M4a までの .qnt のハッシュ不一致 ${hashMismatch.length + missingOld.length} 件）`,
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
    `## モデルの SHA-256（formal/ 以下の全 .qnt ${hashes.length} 本。M1〜M4a の ${m4a.size} 本は docs/handoffs/reports/m4a-verification.md の値と照合）`,
    "",
    "| ファイル | SHA-256 | m4a-verification.md との照合 |",
    "|---|---|---|",
    ...hashes.map((h) => `| ${h.file} | ${h.sha} | ${m4a.has(h.file) ? (m4a.get(h.file) === h.sha ? "一致" : "**不一致**") : "M4b で新規"} |`),
    "",
    "## 検査結果",
    "",
    "「違反」が期待の行は、反例が見つかることが正しい結果です（tlc2.TLC の終了コードは不変条件違反12、時相性質違反13）。",
    "所要は JVM 起動・TLA+ 変換を含む実測です。TLC はすべて、TLA+ 変換に使った Apalache サーバーの終了（close）と Apalache JVM の不在を確かめてから起動しました（各生ログ artifacts/m4b-suite/<ID>.log に記録）。",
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
    "1 Quint ステップは1操作（1歩移動・近接攻撃・長距離攻撃・施設建設・徴兵（出現／不発）・技術の解禁・追加研究・手番終了・決着後の無変化）。",
    "1部隊は1手番に最大2操作（建設と長距離攻撃は1操作で移動力を使い切る）。技術の解禁は行動枠0で、解禁できる技術の数だけ重ねられる。",
    "追加研究・徴兵は部隊に依らず行動枠1を使う。行動枠の上限は手番開始時の所持金で 3〜5（F5_MODEL_CONFIG の閾値 {6, 12}）。",
    "「部隊（操作できる）」の数と名前は、各モジュールの f5_machine の PLOTTABLE を .qnt から読み取った値です（scripts/m4b-checks.mjs の parseF5Instances）。",
    "",
    ...renderM4bStepTable({ instances, depthOf, witnessLengths }),
    "",
    "## 要約（TRACK_SNAPSHOT）の適用範囲",
    "",
    `- TRACK_SNAPSHOT = true（要約 lastAction を使う不変条件の部分も検査する）: ${snapshotOn.join("・")}`,
    `- TRACK_SNAPSHOT = false（要約は種別と手番の勢力だけ）: ${snapshotOff.join("・")}。このインスタンスでは、要約を使う不変条件の部分（P5-03・P5-06〜P5-08・P5-10 の`,
    "  手番終了・解禁・建設・攻撃の要約の検査、P5-09 の (afterEnd and status == Playing) implies ecoW == NoWinner）は常に真になる。",
    "  遷移の正しさは時相性質 propF5Transitions（要約を使わず、観測18項目の前後だけで判定する）で検査する。",
    `- TLC 全探索 ${passIds.length} 本（${passIds.map((r) => r.check.tlc?.main).join("・")}）は、すべて allInvariants（P5-01〜P5-11）と propF5Transitions を検査する。`,
    `  f5_ten_turns だけは weakFair の P5-12（propF5_P12_EventuallyFinished）も検査する。TLC 負例は ${negIds.length} 本。`,
    "",
    "## 制約・未検証の範囲",
    "",
    "- F5 は BFS（foldl）を含むので Apalache の有界 SMT 検査は行わない（ADR-M3-01）。Apalache は型検査と TLA+ 変換だけに使う。",
    "- F5 は状態数を抑えるため遷移前の写し（pre*）を要約に持たない。遷移前後の比較（手番中の領有・収穫・遺跡・行動枠上限の不変、技術の解禁（コスト・",
    "  行動枠0・世界初解禁ターン・首都の自動防衛）、追加研究（行動枠1・資金・通常／ファンブル）、建設の歩く前条件と防衛施設の戦闘技術、徴兵、",
    "  戦闘（近接・長距離の先制と反撃、致死反撃の攻撃側消滅、長距離の非進入と通行回数の不変）、手番終了の精算（内政技術の施設 +1 を含む）、",
    "  伝播（先行技術だけ・世界初解禁から2ターン後・戦闘技術の首都自動防衛）、中世の即時科学勝利、決着後の凍結）は、時相性質 propF5Transitions が",
    "  生の前後状態から検査する。近接・長距離の先制ダメージ式と反撃は、要約に残した攻撃前の最小限の値から不変条件 P5-08 も検査する。",
    "- 致死反撃（近接は ATK、長距離は防衛施設の反撃）で攻撃前 HP が尽きる攻撃側は、P5-08（要約から）と propF5Transitions（前後状態から）の両方が",
    "  消滅（HP0・盤外・stationedAtTurnStart も盤外・newlyRecruited なし）を要求する。負例 f5-tlc-neg-survive-{ranged,melee}-counter-{p08,temporal} が",
    "  それぞれ f5_ranged_combat（2T）でこの違反を検出する（M4a-A01-S03 の教訓）。",
    "- 全探索は目的別のインスタンスに分ける（ADR-M4a-01 と同じ方針）。全探索していない組み合わせ: 3T 以上の長距離戦（A1/B1 の 3T は 125万 distinct・4分で、",
    "  予算に収まらないため採らなかった）、3 部隊以上の長距離戦、戦闘と内政・航海・追加研究の同時発生、徴兵と技術の同時発生、B 側の航海。",
    "  これらは f5_mbt（3T・全6部隊・全操作）のシミュレーション（allInvariants）と M4b-T03 の MBT 照合で補う。",
    "- 10T の盤上操作（移動・攻撃・建設・徴兵）を伴う遷移は、TLC では検査していない（f5_ten_turns は部隊の操作なしで、戦闘技術の解禁と伝播だけ）。",
    "- 設定は F5_MODEL_CONFIG（F4_MODEL_CONFIG と同じ縮小＋初期科学3・技術コスト 先行3系統3／中世5）。M4b 既定値との換算は docs/handoffs/tasks/M4b-T01-report.md §6。",
    "- 中世技術は解禁と同時に決着するので、中世の伝播は構造上起きない。P5-06 が「中世を持つのは勝者だけ」を、伝播の計算が先行3系統だけを対象にすることを",
    "  propF5Transitions が検査する（中世を含めた伝播の負例は、中世が決着せずに残る負例 stepMedievalNoVictory でしか到達しないため置かない）。",
    "- 確認用トグル seaPassable は、true のとき航海技術なしで海へ進入できる（解禁済みの技術には数えない）。F5_MODEL_CONFIG では false で、true の挙動は run テストの canEnter だけで確かめる。",
    "- 長距離攻撃は海の目標も撃てる（航海技術は不要。進入しないため）。近接攻撃は撃破時に進入するので、海の目標には航海技術が要る。",
    "- 徴兵の予備は1陣営1体（1陣営3体の ID 枠、F4 と同じ）。",
    "- Apalache サーバーは apalache-mc を経由せず同じ JVM 引数で java を直接起動し、java.io.tmpdir と子プロセスの TMPDIR をスイートの一時ディレクトリ（.tmp-m4b-suite-*/os-tmp）にする。",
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
