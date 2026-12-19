// M14-WP2 F9 の意図的変異テスト（docs/spec/extension-architecture-and-effects.md §5.3・ロードマップ §4.1-3）。
//
// 形式側（FM-*）: formal/ を OS の一時ディレクトリへ写し、formal/f9_extension_effects.qnt の写しだけを1件ずつ書き換えて、
//   狙った不変条件を TLC 全探索で検査する。変異前（基準）は同じ不変条件が成立し、変異後は違反として検出されること。
//   リポジトリの formal/ は一切書き換えない（凍結 20 本はコピー元として読むだけ）。
// TS 側（TS-*）: tests/mbt/f9-replay-runner.ts の変異アダプター（src/core は書き換えない）で固定 Witness を再生し、
//   適合しないこと（＝検出）を確かめる。回復順序の逆転は、終端 HP が一致したまま段階別イベントで検出されることも確かめる。
//
// 生ログは artifacts/m14-f9-mutations/<ID>.log、集計は同じ場所の summary.json。最後に検証レポートを書き直す。
// 使い方: node scripts/m14-f9-mutations.mjs
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ROOT, runChecksSerially, tlcCheck } from "./formal-checks.mjs"
import { writeF9Report } from "./f9-report.mjs"

const F9_FILE = "f9_extension_effects.qnt"
const LOG_DIR = join(ROOT, "artifacts/m14-f9-mutations")

/** ⑤-1（接続回復）と ⑤-2（TerrainRegenerate）の順序を入れ替えた実装へ書き換える。 @param {string} text */
function invertRecoveryOrder(text) {
  const start = text.indexOf("      // ⑤-1:")
  const mid = text.indexOf("      // ⑤-2:")
  const end = text.indexOf("      { units: afterRegen.units, events: afterRegen.events")
  if (start < 0 || mid < start || end < mid) throw new Error("⑤ の段落が見つかりません")
  const lineEnd = text.indexOf("\n", end)
  const block1 = text.slice(start, mid)
  const block2 = text.slice(mid, end)
  const final = text.slice(end, lineEnd)
  const swapped =
    block2.replace("foldl(afterConnected,", "foldl({ units: us, events: produced },") +
    block1.replace("foldl({ units: us, events: produced },", "foldl(afterRegen,") +
    final.replace("afterRegen.units, events: afterRegen.events", "afterConnected.units, events: afterConnected.events")
  if (swapped === block1 + block2 + final) throw new Error("⑤ の入れ替えが効いていません")
  return text.slice(0, start) + swapped + text.slice(lineEnd)
}

/**
 * @typedef {{ from: string, to: string } | { apply: (text: string) => string }} Edit
 * @typedef {{ id: string, description: string, main: string, invariant: string, edits: Edit[] }} FormalMutation
 */

/** @type {FormalMutation[]} */
const FORMAL_MUTATIONS = [
  {
    id: "FM1-stackkey-double-count",
    description: "stackKey 二重加算（同一キーの全発生元を applied にする）",
    main: "f9_compose_combat",
    invariant: "invL3AtMostOnePerKey",
    edits: [{
      from: "    val applied = FORWARD.select(s => winners.indices().exists(i => winners[i] == s))",
      to: "    val applied = FORWARD.select(s => and { m[s] != NONE, tileOf(s) == t })",
    }],
  },
  {
    id: "FM2-fourth-emblem",
    description: "紋章4個目を許可（上限判定 >= 3 を >= 4 にする）",
    main: "f9_emblem",
    invariant: "invEmblemCap",
    edits: [{
      from: "    val overflow = isEmblem and (owned >= MAX_EMBLEMS or dup)",
      to: "    val overflow = isEmblem and (owned >= MAX_EMBLEMS + 1 or dup)",
    }],
  },
  {
    id: "FM3-fog-leak",
    description: "霧漏洩（予測の先制ダメージに真状態の実ダメージを使う）",
    main: "f9_fog",
    invariant: "invFogNonInterference",
    edits: [{
      from: "    pred1' = predict(obs1), pred2' = predict(obs2),",
      to: "    pred1' = { ...predict(obs1), first: truth1 }, pred2' = { ...predict(obs2), first: truth2 },",
    }],
  },
  {
    id: "FM4-missing-l4-clamp",
    description: "L4 クランプ欠落（戦闘ダメージ >= 1 の丸めをしない）",
    main: "f9_compose_combat",
    invariant: "invL4Clamp",
    edits: [{ from: "    val value = maxInt(CLAMP_MIN, raw)", to: "    val value = raw" }],
  },
  {
    id: "FM5-recovery-order-inversion",
    description: "⑤ 段階順序の逆転（TerrainRegenerate → 接続回復）。終端 HP ではなく段階別イベント列で検出",
    main: "f9_turnend",
    invariant: "invStageOrder",
    edits: [{ apply: invertRecoveryOrder }],
  },
  {
    id: "FM6-no-capital-fall-check",
    description: "③ 首都陥落判定の欠落（B 首都を奪っても決着しない）",
    main: "f9_turnend",
    invariant: "invCapitalFallDecides",
    edits: [{ from: "    val fell = ow[CAPITAL_B] != \"B\"", to: "    val fell = false" }],
  },
  {
    id: "FM7-no-halt-after-capital-fall",
    description: "③ 決着後も ④ 生産・⑤ 回復を実行する（即時リターンの欠落）",
    main: "f9_turnend",
    invariant: "invHaltAfterCapitalFall",
    edits: [{ from: "    val halted = fell", to: "    val halted = false" }],
  },
  {
    id: "FM8-order-dependent-representative",
    description: "同値競合の代表が入力順依存（sourceKind・sourceId の全順序を外す）",
    main: "f9_compose_combat",
    invariant: "invPermutationInvariant",
    edits: [{
      from: [
        "    else if (da != db) da > db",
        "    else if (originOf(a).kindRank != originOf(b).kindRank) originOf(a).kindRank < originOf(b).kindRank",
        "    else if (originOf(a).idRank != originOf(b).idRank) originOf(a).idRank < originOf(b).idRank",
        "    else keyOf(a) < keyOf(b)",
      ].join("\n"),
      to: ["    else if (da != db) da > db", "    else false"].join("\n"),
    }],
  },
  {
    id: "FM9-l2-zero-replacement",
    description: "L2 Override 0件で L1 を 0 に置換する",
    main: "f9_compose_road",
    invariant: "invL2Override",
    edits: [{ from: "    val afterL2 = if (ow == -1) l1 else o[ow]", to: "    val afterL2 = if (ow == -1) 0 else o[ow]" }],
  },
  {
    id: "FM10-capture-heal-skips-enemy",
    description: "CaptureHeal が敵領奪取で発火しない（中立地だけ）",
    main: "f9_turnend",
    invariant: "invCaptureHealFires",
    edits: [{
      from: "      val healed = minInt(MAX_HP, u.hp + CAPTURE_HEAL)",
      to: "      val healed = if (prevOwner == \"B\") u.hp else minInt(MAX_HP, u.hp + CAPTURE_HEAL)",
    }],
  },
  {
    id: "FM11-mutates-finished-state",
    description: "決着後の idle が部隊 A0 の HP を有効範囲内で 1 書き換える（4 なら 3、それ以外は +1。invHpRange は成立したまま）",
    main: "f9_turnend",
    invariant: "invFrozenAfterFinish",
    edits: [{
      from: "    units' = units, owner' = owner, explored' = explored, pending' = pending, emblems' = emblems, phase' = phase, status' = status,",
      to: [
        "    units' = if (status == \"Finished\") units.replaceAt(0, { ...units[0], hp: if (units[0].hp < MAX_HP) units[0].hp + 1 else units[0].hp - 1 }) else units,",
        "    owner' = owner, explored' = explored, pending' = pending, emblems' = emblems, phase' = phase, status' = status,",
      ].join("\n"),
    }],
  },
]

const tmp = mkdtempSync(join(tmpdir(), "m14-f9-mutations-"))

/** @param {FormalMutation} m */
function mutatedCopy(m) {
  const dir = join(tmp, m.id)
  cpSync(join(ROOT, "formal"), dir, { recursive: true })
  const path = join(dir, F9_FILE)
  let text = readFileSync(path, "utf8")
  for (const e of m.edits) {
    if ("apply" in e) {
      text = e.apply(text)
      continue
    }
    const n = text.split(e.from).length - 1
    if (n !== 1) throw new Error(`${m.id}: 置換元が ${n} 箇所あります（1箇所であること）: ${e.from.slice(0, 80)}`)
    text = text.replace(e.from, e.to)
  }
  writeFileSync(path, text)
  return { dir, diffLines: diffCount(readFileSync(join(ROOT, "formal", F9_FILE), "utf8"), text) }
}

/** @param {string} a @param {string} b */
function diffCount(a, b) {
  const x = a.split("\n")
  const y = b.split("\n")
  let changed = Math.abs(x.length - y.length)
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) changed++
  return changed
}

const FAMILY = /** @type {any} */ ("F9")
const prepared = FORMAL_MUTATIONS.map((m) => ({ m, ...mutatedCopy(m) }))
// 基準: 変異前のモデルで同じ不変条件が成立すること（検出が空虚でないことの確認）。(main, invariant) ごとに1回。
const baselineKeys = [...new Set(FORMAL_MUTATIONS.map((m) => `${m.main}|${m.invariant}`))]
const checks = [
  ...baselineKeys.map((key) => {
    const [main, invariant] = /** @type {[string, string]} */ (key.split("|"))
    return tlcCheck(FAMILY, `base-${main}-${invariant}`, `変異前: ${main} の ${invariant}`, "pass", {
      file: join(ROOT, "formal", F9_FILE), main, invariants: [invariant], temporal: [],
    })
  }),
  ...prepared.map(({ m, dir }) => tlcCheck(FAMILY, m.id, `${m.description}（${m.main} の ${m.invariant}）`, "violation", {
    file: join(dir, F9_FILE), main: m.main, invariants: [m.invariant], temporal: [],
  })),
]

/** @type {any[]} */
let formalResults = []
try {
  formalResults = await runChecksSerially(checks, { logDir: LOG_DIR, tmpPrefix: ".tmp-m14-f9-mutations-", timeoutMs: 1_800_000 })
} finally {
  rmSync(tmp, { recursive: true, force: true })
}

// ===== TS 側 =====
const { F9_TS_MUTANTS, replayF9Trace } = await import("../tests/mbt/f9-replay-runner.ts")
const { F9_WITNESS_INSTANCE } = await import("../tests/mbt/f9-model.ts")
const { loadF9Trace } = await import("../tests/mbt/f9-state-projection.ts")
const FIXTURES = join(ROOT, "tests/mbt/fixtures/m14-f9-witnesses")

const tsResults = F9_TS_MUTANTS.map((/** @type {any} */ m) => {
  const trace = loadF9Trace(join(FIXTURES, `${m.witness}.itf.json`))
  const instance = F9_WITNESS_INSTANCE[m.witness]
  const baseline = replayF9Trace(trace, { instance })
  const mutated = replayF9Trace(trace, { instance, adapters: m.adapters })
  const first = mutated.mismatch?.differences?.[0]
  const detail = mutated.mismatch === undefined ? "—" : mutated.mismatch.error ?? (first === undefined ? "—" : `${first.path}: 期待 ${JSON.stringify(first.expected)} / 実際 ${JSON.stringify(first.actual)}`)
  const stageDetected = (mutated.mismatch?.differences ?? []).some((/** @type {any} */ d) => /stepEvents\[\d+\]\.stage$/.test(d.path))
  const ok = baseline.ok && !mutated.ok && (m.id !== "TS-M5-recovery-order-inversion" || (mutated.finalHpMatched === true && stageDetected))
  const line = `${ok ? "OK" : "NG"} ${m.id} Witness=${m.witness} 変異前=${baseline.ok ? "適合" : "不適合"} 変異後=${mutated.ok ? "適合（未検出）" : `検出（step ${mutated.mismatch?.stepIndex}）`}${m.id === "TS-M5-recovery-order-inversion" ? ` 終端HP一致=${mutated.finalHpMatched} 段階イベントで検出=${stageDetected}` : ""}`
  console.log(line)
  writeFileSync(join(LOG_DIR, `${m.id}.log`), `${line}\n${JSON.stringify(mutated.mismatch ?? null, null, 2)}\n`)
  return {
    id: m.id, description: m.description, witness: m.witness, ok, baselineOk: baseline.ok, detected: !mutated.ok,
    stepIndex: mutated.mismatch?.stepIndex ?? null, detail,
    ...(m.id === "TS-M5-recovery-order-inversion" ? { finalHpMatched: mutated.finalHpMatched, stageDetected } : {}),
  }
})

// 初期状態で違反する変異（例: FM9 は Override 0件の初期状態で L1 を 0 に置換する）では、TLC は探索統計を出さずに
// 「violated by the initial state」で止まる。共有ランナーは統計なしを不合格にするため、ここでログを確かめて検出と扱う。
formalResults = formalResults.map((r) => {
  // q_inv は狙った不変条件1つだけから作るので、違反の帰属は一意（invariants: [m.invariant]）。
  const initialViolation = r.check.expected === "violation" && r.tlc === undefined && r.status === 12 &&
    /Invariant q_inv is violated by the initial state/.test(r.log)
  return initialViolation ? { ...r, ok: true, note: "初期状態で違反（TLC は探索統計を出さない）" } : r
})

const formal = formalResults.map((r) => {
  const mut = FORMAL_MUTATIONS.find((m) => m.id === r.check.id)
  const prep = prepared.find((p) => p.m.id === r.check.id)
  return {
    id: r.check.id, kind: mut === undefined ? "baseline" : "mutation", description: mut?.description ?? r.check.property,
    main: r.check.tlc?.main, invariant: r.check.tlc?.invariants?.[0], expected: r.check.expected, ok: r.ok, exit: r.status,
    wallMs: r.ms, tlc: r.tlc, note: r.note, changedLines: prep?.diffLines ?? 0,
  }
})
const failed = formal.filter((r) => !r.ok).length + tsResults.filter((r) => !r.ok).length
const mutationCount = FORMAL_MUTATIONS.length + tsResults.length
const caught = formal.filter((r) => r.kind === "mutation" && r.ok).length + tsResults.filter((r) => r.ok).length
mkdirSync(LOG_DIR, { recursive: true })
writeFileSync(join(LOG_DIR, "summary.json"), `${JSON.stringify({
  finishedAt: new Date().toISOString(),
  osTmpLeftovers: readdirSync(tmpdir()).filter((n) => n.startsWith("m14-f9-mutations-")),
  mutationCount,
  caught,
  formal,
  ts: tsResults,
}, null, 2)}\n`)
console.log(`変異 ${caught}/${mutationCount} 件を検出（形式 ${FORMAL_MUTATIONS.length}・TS ${tsResults.length}）、基準 ${baselineKeys.length} 件、不一致 ${failed} 件`)
writeF9Report()
process.exit(failed === 0 ? 0 : 1)
