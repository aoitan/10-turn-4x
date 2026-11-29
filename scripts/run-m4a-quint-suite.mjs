// M4a の形式検証（F4）を1本ずつ直列に実行し、docs/handoffs/reports/m4a-verification.md に集計する（M4a-T01）。
//
// 検査の内訳は scripts/m4a-checks.mjs（ADR-M3-01・ADR-V3-M1-01 と同じ方針）。実行は scripts/run-m3-quint-suite.mjs と同じく
// scripts/formal-checks.mjs の runChecksSerially を使う:
//   1. Apalache サーバー（port 8822）をこのプロセスの子として起動し、quint compile --target=tlaplus を自前のサーバーへ接続して実行する
//   2. サーバーへ SIGTERM を送り、子プロセスの close（JVM の終了）まで待つ
//   3. Apalache の JVM が残っていないことを確かめてから tlc2.TLC を直接起動する（Apalache と TLC は同時に動かさない）
// Witness は tlc2.TLC -dumpTrace json（最短反例）→ scripts/tlc-trace-to-itf.mjs の convertF4TlcTraceToItf で厳格 ITF →
// 独立 JS チェッカー scripts/f4-domestic-witness.mjs（scripts/itf-strict.mjs 使用、補助変数は読まない）で確かめ、
// artifacts/m4a-witnesses と固定フィクスチャ tests/mbt/fixtures/m4a-witnesses を同期する。
//
// 生ログは artifacts/m4a-suite/<ID>.log、集計は artifacts/m4a-suite/m4a-summary.json。
// 使い方: node scripts/run-m4a-quint-suite.mjs [ID の接頭辞 ...]（省略時は全件。接頭辞を指定したときはレポートを書かない）
import { spawnSync } from "node:child_process"
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { join, relative } from "node:path"
import { APALACHE_JAR, APALACHE_JVM_ARGS, FORMAL_ENV, JAVA_EXE, QUINT, ROOT, runChecksSerially, selectChecks, sha256, TLC_HEAP, TLC_WORKERS } from "./formal-checks.mjs"
import { M4A_CHECKS } from "./m4a-checks.mjs"

const LOG_DIR = join(ROOT, "artifacts/m4a-suite")
const REPORT = join(ROOT, "docs/handoffs/reports/m4a-verification.md")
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

// ===== 実行 =====

const filters = process.argv.slice(2)
const selected = selectChecks(filters, M4A_CHECKS)
const startedAt = new Date()
const results = await runChecksSerially(selected, { logDir: LOG_DIR, tmpPrefix: ".tmp-m4a-suite-", timeoutMs: TIMEOUT_MS })
const finishedAt = new Date()
const failed = results.filter((r) => !r.ok).length
writeFileSync(join(LOG_DIR, "m4a-summary.json"), `${JSON.stringify({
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
    "# M4a 形式検証レポート（自動生成）",
    "",
    "`node scripts/run-m4a-quint-suite.mjs` の出力です。手で編集しません。",
    "",
    `- 開始: ${startedAt.toISOString()}`,
    `- 終了: ${finishedAt.toISOString()}（検査の所要合計 ${ms(total)}、直列）`,
    `- 総合結果: **${failed === 0 ? "PASS" : "FAIL"}**（${results.length - failed}/${results.length}）`,
    `- Apalache の JVM: ${APALACHE_JVM_ARGS}（TLA+ 変換のサーバー）、TLC: tlc2.TLC を直接起動（${TLC_HEAP}・workers ${TLC_WORKERS}。Witness は workers 1）`,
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
    "## モデルの SHA-256（formal/ 以下の全 .qnt。M1〜M3 の値は docs/handoffs/reports/m3-verification.md と同じであること）",
    "",
    "| ファイル | SHA-256 |",
    "|---|---|",
    ...qntFiles(join(ROOT, "formal")).map((p) => `| ${rel(p)} | ${sha256(readFileSync(p))} |`),
    "",
    "## 検査結果",
    "",
    "「違反」が期待の行は、反例が見つかることが正しい結果です（tlc2.TLC の終了コードは不変条件違反12、時相性質違反13）。",
    "所要は JVM 起動・TLA+ 変換を含む実測です。TLC はすべて、TLA+ 変換に使った Apalache サーバーの終了（close）と Apalache JVM の不在を確かめてから起動しました（各生ログ artifacts/m4a-suite/<ID>.log に記録）。",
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
    "1 Quint ステップは1操作（1歩移動・近接攻撃・施設建設・徴兵（出現／不発）・手番終了・決着後の無変化）。1部隊は1手番に最大2操作（建設は1操作で移動力を使い切る）、",
    "徴兵は部隊に依らず行動枠1を使う1操作、手番終了が1操作。行動枠の上限は手番開始時の所持金で 3〜5（F4_MODEL_CONFIG の閾値 {6, 12}）。",
    "",
    "| 対象 | 部隊（操作できる） | 1手番の操作数 | 1ゲームターン（A＋B） | 設定ターン | 検査の深さ |",
    "|---|---|---|---|---|---|",
    `| F4 f4_main | 6（全部・徴兵 A/B・会心あり） | 1〜7 | 2〜14 | 1 | TLC 全探索（深さ ${depthOf("f4-tlc-main")}） |`,
    `| F4 f4_two_turns | 2（A1・B1、徴兵なし・会心あり） | 1〜3 | 2〜6 | 2 | TLC 全探索（深さ ${depthOf("f4-tlc-two-turns")}） |`,
    `| F4 f4_recruit | 2（A1・A2、A の徴兵） | 1〜7 / B: 1 | 2〜8 | 2 | TLC 全探索（深さ ${depthOf("f4-tlc-recruit")}） |`,
    `| F4 f4_ten_turns | 0（操作なし） | 1 | 2 | 10 | TLC 全探索（深さ ${depthOf("f4-tlc-ten-turns")}、weakFair 時相込み） |`,
    "| F4 MBT・シミュレーション f4_mbt | 6（全部・徴兵 A/B・会心あり） | 1〜7 | 2〜14 | 2 | quint run --mbt（TLC 全探索はしない。ADR-M4a-01） |",
    "| F4 MBT 補完 f4_combat_mbt（tests/mbt/models/f4_combat_mbt.qnt） | 6（全部・徴兵なし・会心あり） | 1〜7 | 2〜14 | 3 | quint run --mbt（ガイド付き combatStep・rushStep・idleStep。TLC 全探索はしない） |",
    `| F4 Witness W4-01・W4-03〜W4-07（f4_witnesses_main） | 4（A0・A1・A2・B1） | 1〜7 | 2〜14 | 3 | 反例の長さ ${witnessLengths(["W4-01", "W4-03", "W4-04", "W4-05", "W4-06", "W4-07"])} |`,
    `| F4 Witness W4-02（f4_witnesses_facility） | 2（A1・B1） | 1〜3 | 2〜6 | 4 | 反例の長さ ${witnessLengths(["W4-02"])} |`,
    `| F4 Witness W4-08（f4_witnesses_crit） | 2（A1・B1、会心あり） | 1〜3 | 2〜6 | 1 | 反例の長さ ${witnessLengths(["W4-08"])} |`,
    "",
    "## 制約・未検証の範囲",
    "",
    "- F4 は BFS（foldl）を含むので Apalache の有界 SMT 検査は行わない（ADR-M3-01）。Apalache は型検査と TLA+ 変換だけに使う。",
    "- F4 は状態数を抑えるため遷移前の写し（pre*）を要約に持たない。遷移前後の比較（手番中の領有・収穫・遺跡・行動枠上限の不変、建設の歩く前条件と即時費用、",
    "  徴兵の出現マスと費用、不発の不消費と小ボーナス、手番終了の精算（先着は地形基礎のみ・遺跡は1回・防衛施設だけ占領破壊・施設込みの安定生産）、",
    "  次手番の行動枠上限、決着後の凍結）は時相性質 propF4Transitions が生の前後状態から検査する。近接の先制ダメージ式（丘・森・防衛・会心・最低1、反撃は ATK）は",
    "  要約に残した攻撃前の最小限の値から不変条件 P4-08 が検査する（TRACK_SNAPSHOT = true の f4_main・f4_two_turns・f4_recruit・f4_mbt・f4_combat_mbt と Witness）。",
    "  致死反撃（先制で撃破できず攻撃前 HP が反撃以下）では、P4-08 が攻撃側の消滅（HP0・盤外・stationedAtTurnStart も盤外・newlyRecruited なし）を要求し、",
    "  propF4Transitions も手番中のステップで生存し続ける手番側の部隊の HP が不変か反撃 ATK だけ減って1以上であることを生の前後状態から検査する（M4a-A01-S03）。",
    "  負例 f4-tlc-neg-survive-counter-p08 は f4_two_turns でこの違反を検出する（f4_main の1T では致死反撃に届かないので f4_two_turns で行う）。",
    "- 全探索は目的別の4インスタンスに分ける（ADR-M4a-01）: f4_main（1T・全6部隊・徴兵・会心）、f4_two_turns（2T・A1/B1・徴兵なし・会心）、f4_recruit（2T・A1/A2・A の徴兵）、",
    "  f4_ten_turns（10T・操作なし）。2T・全6部隊の f4_mbt は、徴兵なし・4部隊でも5分で 75万 distinct・待ち行列増加中と10分以内に収まらないため全探索せず、MBT とシミュレーションに使う。",
    "  全探索していない組み合わせ: 2T 目の徴兵と戦闘の同時発生、A0・B0・B2 が2T 目に動く経路。これらは f4_mbt のシミュレーション（allInvariants）と M4a-T03 の MBT 照合で補う。",
    "- 10T の盤上操作（移動・攻撃・建設・徴兵）を伴う遷移は、現行 F4 の TLC・シミュレーション・MBT のいずれでも検査していない未検証範囲である。f4_ten_turns は操作なし、",
    "  f4_mbt は MAX_TURNS = 2、補完の f4_combat_mbt は 3、Witness の最長は f4_witnesses_facility の 4。formal:simulate:f4 の f4_ten_turns（--max-steps=50）も手番終了と決着後の自己ループだけである（M4a-A01-S05）。",
    "- 設定は F4_MODEL_CONFIG（初期資金4・施設4・徴兵4・行動枠の閾値 {6, 12}・経済勝利 接続5/資金20、その他の単価・配点は M4a 既定値）。M4a 既定値との換算は docs/handoffs/tasks/M4a-T01-report.md。",
    "- f4_ten_turns は要約なし（TRACK_SNAPSHOT = false）なので、要約を使う不変条件の部分（P4-03・P4-06〜P4-08・P4-10 の afterEnd／建設・攻撃の要約の検査、",
    "  P4-09 の (afterEnd and status == Playing) implies ecoW == NoWinner の経済勝利の分岐）は常に真になる。",
    "- 徴兵の予備は1陣営1体（1陣営3体の ID 枠、MAX_UNITS_PER_PLAYER = 3）。予備を使い切った後に候補が空いていても徴兵はできない（不発は候補が埋まっているときだけ）。",
    "- TS との照合（MBT）は M4a-T03 で、通行回数を頭打ちしないインスタンスだけで行う。トレース生成器 scripts/generate-f4-traces.mjs が通常トレースに使うのは",
    "  f4_mbt（固定・新規各50本）と f4_combat_mbt（combatStep 30本・rushStep 20本・idleStep 1本）で、これに Witness（f4_witnesses_main・f4_witnesses_facility・f4_witnesses_crit の固定8本）を加える。",
    "- Apalache サーバーは apalache-mc を経由せず同じ JVM 引数で java を直接起動し、java.io.tmpdir と子プロセスの TMPDIR をスイートの一時ディレクトリ（.tmp-m4a-suite-*/os-tmp）にする。",
    "  スイート終了時に Apalache の JVM がないことを確かめてから一時ディレクトリごと削除し、OS の TMPDIR に SANY* を残さない（M4a-A01-S06）。",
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
