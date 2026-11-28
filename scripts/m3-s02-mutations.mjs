// M3-A01-S02 の受け入れ確認: 監査が示した3件の誤遷移を formal/ の一時コピーに1件ずつ入れ、対応する性質が TLC で拒否することを確かめる。
// formal/ 自体は変更しない（コピーはリポジトリ外の一時ディレクトリ）。JVM の起動順は他のランナーと同じ（scripts/formal-jvm.mjs）。
//
//   M1 F0 主設定: endWith で ts2 = ts1 とし、安定生産マスの収穫記録の更新を落とす → invF0_P06・propF0Transitions が拒否
//   M2 F3 主設定: 未決着の B 手番末で treasury' と turnStartTreasury' の B に各1を余分に足す → propP11P12_Transitions が拒否
//   M3 F0 10T 縮約: EndPlayerTurn = endWith(not(TRACK_SNAPSHOT), false)（縮約だけ収穫済みを無視）→ propF0Transitions が拒否
// 参考として、M2・M3 が修正前の検査範囲（不変条件 allInvariants だけ）では通ってしまうことも記録する（期待 pass）。
// 生ログは artifacts/m3-suite/s02-mutations/<ID>.log、集計は同じ場所の summary.json。
// 使い方: node scripts/m3-s02-mutations.mjs
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ROOT, runChecksSerially, tlcCheck } from "./formal-checks.mjs"

/** @typedef {{ file: string, from: string, to: string }} Mutation */

/** @type {Record<string, Mutation[]>} */
const MUTATIONS = {
  M1: [{
    file: "f0_mvp_integrated.qnt",
    from: "nondet ts2 = Set(ts1.keys().mapBy(t => if (stableTiles.contains(t)) { ...ts1.get(t), harvestedThisTurn: true } else ts1.get(t))).oneOf()",
    to: "nondet ts2 = Set(ts1).oneOf()",
  }],
  M2: [
    { file: "f3_economy_turn.qnt", from: "        treasury' = tr,\n", to: "        treasury' = if (newTurn) tr.set(\"B\", tr.get(\"B\") + 1) else tr,\n" },
    { file: "f3_economy_turn.qnt", from: "turnStartTreasury' = if (newTurn) tr else turnStartTreasury,", to: "turnStartTreasury' = if (newTurn) tr.set(\"B\", tr.get(\"B\") + 1) else turnStartTreasury," },
  ],
  M3: [{ file: "f0_mvp_integrated.qnt", from: "action EndPlayerTurn = endWith(false, false)", to: "action EndPlayerTurn = endWith(not(TRACK_SNAPSHOT), false)" }],
}

const tmp = mkdtempSync(join(tmpdir(), "m3-s02-mutations-"))
/** 変異ごとに formal/ をコピーして書き換える。 @param {string} id */
function mutatedFormal(id) {
  const dir = join(tmp, id)
  cpSync(join(ROOT, "formal"), dir, { recursive: true })
  for (const m of /** @type {Mutation[]} */ (MUTATIONS[id])) {
    const path = join(dir, m.file)
    const text = readFileSync(path, "utf8")
    const count = text.split(m.from).length - 1
    if (count !== 1) throw new Error(`${id}: ${m.file} の置換元が ${count} 箇所あります（1箇所であること）: ${m.from}`)
    writeFileSync(path, text.replace(m.from, m.to))
  }
  return dir
}

const m1 = mutatedFormal("M1")
const m2 = mutatedFormal("M2")
const m3 = mutatedFormal("M3")
const F0 = "f0_mvp_integrated.qnt"
const F3 = "f3_economy_turn.qnt"
const checks = [
  tlcCheck("F0", "s02-m1-f0-main-p06", "M1: invF0_P06_FirstArrivalOnce", "violation", { file: join(m1, F0), main: "f0_mvp_main", invariants: ["invF0_P06_FirstArrivalOnce"], temporal: [] }),
  tlcCheck("F0", "s02-m1-f0-main-transitions", "M1: propF0Transitions", "violation", { file: join(m1, F0), main: "f0_mvp_main", invariants: [], temporal: ["propF0Transitions"] }),
  tlcCheck("F3", "s02-m2-f3-main-invariants-only", "M2: allInvariants だけ（修正前の検査範囲、通ってしまう）", "pass", { file: join(m2, F3), main: "f3_economy_main", invariants: ["allInvariants"], temporal: [] }),
  tlcCheck("F3", "s02-m2-f3-main-transitions", "M2: propP11P12_Transitions", "violation", { file: join(m2, F3), main: "f3_economy_main", invariants: [], temporal: ["propP11P12_Transitions"] }),
  tlcCheck("F0", "s02-m3-f0-ten-invariants-only", "M3: allInvariants だけ（写しなしで無効、通ってしまう）", "pass", { file: join(m3, F0), main: "f0_mvp_ten_turns", invariants: ["allInvariants"], temporal: [] }),
  tlcCheck("F0", "s02-m3-f0-ten-transitions", "M3: propF0Transitions", "violation", { file: join(m3, F0), main: "f0_mvp_ten_turns", invariants: [], temporal: ["propF0Transitions"] }),
]

const logDir = join(ROOT, "artifacts/m3-suite/s02-mutations")
let failed = 0
try {
  const results = await runChecksSerially(checks, { logDir, tmpPrefix: ".tmp-s02-mutations-", timeoutMs: 1_800_000 })
  failed = results.filter((r) => !r.ok).length
  writeFileSync(join(logDir, "summary.json"), `${JSON.stringify({
    finishedAt: new Date().toISOString(),
    mutations: MUTATIONS,
    checks: results.map((r) => ({ id: r.check.id, property: r.check.property, expected: r.check.expected, ok: r.ok, exit: r.status, wallMs: r.ms, tlc: r.tlc, note: r.note })),
  }, null, 2)}\n`)
  console.log(`${checks.length - failed}/${checks.length} 件が期待どおり`)
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
process.exit(failed === 0 ? 0 : 1)
