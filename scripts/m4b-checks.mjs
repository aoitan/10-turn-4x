// M4b 形式スイート（scripts/run-m4b-quint-suite.mjs）の検査一覧とレポートの部品（M4b-T01）。
//
// - F5（formal/f5_tech_ranged.qnt・formal/witnesses/f5_witnesses.qnt）: TLC 全探索6・TLC 負例・Witness 8（全探索を目的別に分ける ADR-M4a-01 と同じ方針）
//   （ADR-M3-01 と同じく BFS（foldl）を含むので Apalache の有界 SMT 検査は対象外。Apalache は型検査と TLA+ 変換だけに使う）
// TLC はすべて scripts/formal-checks.mjs の executeCheck（quint compile --target=tlaplus → Apalache サーバーへ SIGTERM・close 待ち →
// Apalache JVM の不在確認 → tlc2.TLC の直接起動）で1本ずつ直列に実行する。Witness は -workers 1（決定的な最短反例）で探し、
// artifacts/m4b-witnesses と固定フィクスチャ tests/mbt/fixtures/m4b-witnesses を同期する。
// レポートの換算表（部隊（操作できる）など）は、.qnt の f5_machine の定数を parseF5Instances で読み取って作る（手書きの値と食い違わないように。M4a-A01-S05）。
import { checkF5WitnessText } from "./f5-tech-ranged-witness.mjs"
import { tlcCheck, witnessCheck } from "./formal-checks.mjs"
import { convertF5TlcTraceToItf } from "./tlc-trace-to-itf.mjs"

export const F5 = "formal/f5_tech_ranged.qnt"
export const F5W = "formal/witnesses/f5_witnesses.qnt"
/** F5 の Witness を同期する固定フィクスチャ（リポジトリ根からの相対パス）。 */
export const F5_FIXTURES = "tests/mbt/fixtures/m4b-witnesses"
/** F5 の Witness ITF の出力先。 */
export const F5_WITNESS_DIR = "artifacts/m4b-witnesses"

const FAMILY = /** @type {any} */ ("F5")
const baseWitness = witnessCheck(FAMILY, "f5", F5W, convertF5TlcTraceToItf, checkF5WitnessText, 1, F5_FIXTURES)
/**
 * formal-checks.mjs の witnessCheck は M3 の出力先を使うので、出力先を M4b 用に置き換え、任意のガイド付き step を付ける。
 * @param {string} name @param {string} main @param {string} invariant @param {string} [step]
 */
const f5Witness = (name, main, invariant, step) => {
  const check = baseWitness(name, main, invariant)
  const w = /** @type {import("./formal-checks.mjs").WitnessSpec} */ (check.witness)
  return { ...check, witness: { ...w, path: `${F5_WITNESS_DIR}/${name}.itf.json`, ...(step === undefined ? {} : { step }) } }
}

/** @param {string} id @param {string} property @param {string} main */
const pass = (id, property, main, temporal = ["propF5Transitions"]) =>
  tlcCheck(FAMILY, id, property, "pass", { file: F5, main, invariants: ["allInvariants"], temporal })
/** @param {string} id @param {string} property @param {string} main @param {string} step @param {string[]} invariants @param {string[]} [temporal] */
const neg = (id, property, main, step, invariants, temporal = []) =>
  tlcCheck(FAMILY, id, property, "violation", { file: F5, main, step, invariants, temporal })

/** @type {import("./formal-checks.mjs").Check[]} */
export const M4B_CHECKS = [
  pass("f5-tlc-ranged-combat", "2T・A1/B1・戦闘技術・会心: P5-01〜P5-11（allInvariants）＋時相 propF5Transitions", "f5_ranged_combat"),
  pass("f5-tlc-tech-spread", "3T・操作なし・全4技術・A の追加研究: allInvariants＋時相 propF5Transitions", "f5_tech_spread"),
  pass("f5-tlc-domestic", "2T・A0/A1・内政技術: allInvariants＋時相 propF5Transitions", "f5_domestic"),
  pass("f5-tlc-navigation", "2T・A0/A1・航海技術: allInvariants＋時相 propF5Transitions", "f5_navigation"),
  pass("f5-tlc-medieval-victory", "2T・操作なし・全4技術・追加研究: allInvariants＋時相 propF5Transitions", "f5_medieval_victory"),
  pass("f5-tlc-ten-turns", "10T・戦闘技術の解禁と伝播: allInvariants（要約なしで有効な部分）＋時相 propF5Transitions・propF5_P12_EventuallyFinished（weakFair）",
    "f5_ten_turns", ["propF5Transitions", "propF5_P12_EventuallyFinished"]),
  neg("f5-tlc-neg-medieval-prereq-p06", "invF5_P06（stepMedievalNoPrereq: 先行2系統未満の中世解禁 M4b-01 違反）",
    "f5_medieval_victory", "stepMedievalNoPrereq", ["invF5_P06_TechState"]),
  neg("f5-tlc-neg-medieval-no-victory-p06", "invF5_P06（stepMedievalNoVictory: 中世を解禁しても決着しない M4b-02 違反）",
    "f5_medieval_victory", "stepMedievalNoVictory", ["invF5_P06_TechState"]),
  neg("f5-tlc-neg-medieval-no-victory-temporal", "時相 propF5Transitions（stepMedievalNoVictory: 手番中に中世が増える）",
    "f5_medieval_victory", "stepMedievalNoVictory", [], ["propF5Transitions"]),
  neg("f5-tlc-neg-spread-early-temporal", "時相 propF5Transitions（stepSpreadEarly: 世界初解禁から1ターン後の伝播 M4b-03 違反）",
    "f5_tech_spread", "stepSpreadEarly", [], ["propF5Transitions"]),
  neg("f5-tlc-neg-ranged-no-tech-p07", "invF5_P07（stepRangedNoTech: 戦闘技術なしの長距離攻撃 M4b-05 違反）",
    "f5_ranged_combat", "stepRangedNoTech", ["invF5_P07_FacilitiesAndRanged"]),
  neg("f5-tlc-neg-ranged-no-tech-temporal", "時相 propF5Transitions（stepRangedNoTech）",
    "f5_ranged_combat", "stepRangedNoTech", [], ["propF5Transitions"]),
  neg("f5-tlc-neg-defense-no-tech-p07", "invF5_P07（stepDefenseNoTech: 戦闘技術なしの防衛施設建設 M4b-02 違反）",
    "f5_ranged_combat", "stepDefenseNoTech", ["invF5_P07_FacilitiesAndRanged"]),
  neg("f5-tlc-neg-defense-no-tech-temporal", "時相 propF5Transitions（stepDefenseNoTech）",
    "f5_ranged_combat", "stepDefenseNoTech", [], ["propF5Transitions"]),
  neg("f5-tlc-neg-ranged-after-move-p07", "invF5_P07（stepRangedAfterMove: 移動後の長距離攻撃 M4b-05 違反）",
    "f5_ranged_combat", "stepRangedAfterMove", ["invF5_P07_FacilitiesAndRanged"]),
  neg("f5-tlc-neg-ranged-after-move-temporal", "時相 propF5Transitions（stepRangedAfterMove）",
    "f5_ranged_combat", "stepRangedAfterMove", [], ["propF5Transitions"]),
  neg("f5-tlc-neg-ranged-range-p07", "invF5_P07（stepRangedAnyRange: 距離1・3への長距離攻撃 M4b-05 違反）",
    "f5_ranged_combat", "stepRangedAnyRange", ["invF5_P07_FacilitiesAndRanged"]),
  neg("f5-tlc-neg-sea-no-navigation-p10", "invF5_P10（stepSeaNoNavigation: 航海技術なしの海進入 M4b-02 違反）",
    "f5_navigation", "stepSeaNoNavigation", ["invF5_P10_TerrainAndNavigation"]),
  neg("f5-tlc-neg-sea-no-navigation-temporal", "時相 propF5Transitions（stepSeaNoNavigation: 航海技術なしの海進入。inTurnOk の移動先 canEnter M4b-A01-S02）",
    "f5_navigation", "stepSeaNoNavigation", [], ["propF5Transitions"]),
  neg("f5-tlc-neg-counter-no-defense-p08", "invF5_P08（stepRangedCounterAlways: 防衛施設なしの長距離反撃 M4b-05 違反）",
    "f5_ranged_combat", "stepRangedCounterAlways", ["invF5_P08_HpAndCombat"]),
  neg("f5-tlc-neg-counter-no-defense-temporal", "時相 propF5Transitions（stepRangedCounterAlways）",
    "f5_ranged_combat", "stepRangedCounterAlways", [], ["propF5Transitions"]),
  neg("f5-tlc-neg-survive-ranged-counter-p08", "invF5_P08（stepRangedSurviveLethal: 致死の長距離反撃でも攻撃側が HP1 で残る）",
    "f5_ranged_combat", "stepRangedSurviveLethal", ["invF5_P08_HpAndCombat"]),
  neg("f5-tlc-neg-survive-ranged-counter-temporal", "時相 propF5Transitions（stepRangedSurviveLethal）",
    "f5_ranged_combat", "stepRangedSurviveLethal", [], ["propF5Transitions"]),
  neg("f5-tlc-neg-survive-melee-counter-p08", "invF5_P08（stepMeleeSurviveLethal: 致死の近接反撃でも攻撃側が HP1 で残る M4a-A01-S03）",
    "f5_ranged_combat", "stepMeleeSurviveLethal", ["invF5_P08_HpAndCombat"]),
  neg("f5-tlc-neg-survive-melee-counter-temporal", "時相 propF5Transitions（stepMeleeSurviveLethal）",
    "f5_ranged_combat", "stepMeleeSurviveLethal", [], ["propF5Transitions"]),
  neg("f5-tlc-neg-thaw-p11", "invF5_P11（stepThawFinished: 決着後状態変更）", "f5_domestic", "stepThawFinished", ["invF5_P11_FinishedFrozen"]),
  neg("f5-tlc-neg-stall-p12", "時相 P5-12（stepStallAtLimit: 10T で終わらない）", "f5_ten_turns", "stepStallAtLimit", [], ["propF5_P12_EventuallyFinishedStall"]),
  f5Witness("W5-01", "f5_witnesses_ranged", "not_W5_01_combatUnlockMountainShot"),
  f5Witness("W5-02", "f5_witnesses_ranged", "not_W5_02_rangedCounterExchange"),
  f5Witness("W5-03", "f5_witnesses_tech", "not_W5_03_navigationSeaRoute", "stepW03"),
  f5Witness("W5-04", "f5_witnesses_tech", "not_W5_04_domesticFacilityBonus", "stepW04"),
  f5Witness("W5-05", "f5_witnesses_tech", "not_W5_05_combatSpreadCapitalDefense", "stepW05"),
  f5Witness("W5-06", "f5_witnesses_tech", "not_W5_06_researchNormalAndFumble", "stepW06"),
  f5Witness("W5-07", "f5_witnesses_tech", "not_W5_07_medievalScienceVictory", "stepW07"),
  f5Witness("W5-08", "f5_witnesses_ranged", "not_W5_08_combatBlockedThenUnlocked"),
]

// ===== .qnt の f5_machine の定数の読み取り（レポートの換算表と、チェッカーの設定の照合に使う） =====

const SET_ALIASES = /** @type {Record<string, string[]>} */ ({
  UNIT_IDS: ["A0", "A1", "A2", "B0", "B1", "B2"],
  PLAYERS: ["A", "B"],
  TECH_IDS: ["Combat", "Domestic", "Medieval", "Navigation"],
  EARLY_TECHS: ["Combat", "Domestic", "Navigation"],
})

/**
 * @typedef {{ name: string, maxTurns: number, plottable: string[], recruiters: string[], unlockers: string[], unlockable: string[],
 *   researchers: string[], allowCrit: boolean, allowFumble: boolean, trackSnapshot: boolean, trackHistory: boolean, trafficCap: string }} ParsedInstance
 */

/** @param {string} raw @param {string} where */
function parseSetValue(raw, where) {
  const v = raw.trim()
  if (v in SET_ALIASES) return [.../** @type {string[]} */ (SET_ALIASES[v])].sort()
  const m = /^Set\((.*)\)$/s.exec(v)
  if (!m) throw new Error(`${where} の集合 ${JSON.stringify(v)} を読めません`)
  const body = /** @type {string} */ (m[1]).trim()
  if (body === "") return []
  return body.split(",").map((s) => {
    const item = /^"([^"]*)"$/.exec(s.trim())
    if (!item) throw new Error(`${where} の要素 ${JSON.stringify(s)} が文字列ではありません`)
    return /** @type {string} */ (item[1])
  }).sort()
}

/** @param {string} raw @param {string} where */
function parseBool(raw, where) {
  if (raw.trim() === "true") return true
  if (raw.trim() === "false") return false
  throw new Error(`${where} の真偽値 ${JSON.stringify(raw)} を読めません`)
}

/**
 * .qnt のソースから、f5_machine(...) を import する各モジュールの定数を読む。
 * @param {string} source @returns {Record<string, ParsedInstance>}
 */
export function parseF5Instances(source) {
  /** @type {Record<string, ParsedInstance>} */
  const out = {}
  const moduleRe = /^module (\w+) \{/gm
  let m
  while ((m = moduleRe.exec(source)) !== null) {
    const name = /** @type {string} */ (m[1])
    const rest = source.slice(m.index + m[0].length)
    const end = rest.search(/^module \w+ \{/m)
    const body = end < 0 ? rest : rest.slice(0, end)
    const open = body.indexOf("import f5_machine(")
    if (open < 0) continue
    const close = body.indexOf(").*", open)
    const args = body.slice(open + "import f5_machine(".length, close)
    /** @type {Record<string, string>} */
    const kv = {}
    const keys = [...args.matchAll(/(\b[A-Z_]+)\s*=\s*/g)]
    keys.forEach((k, i) => {
      const from = /** @type {number} */ (k.index) + k[0].length
      const to = i + 1 < keys.length ? /** @type {number} */ (keys[i + 1]?.index) : args.length
      kv[/** @type {string} */ (k[1])] = args.slice(from, to).trim().replace(/,\s*$/, "")
    })
    const req = (/** @type {string} */ key) => {
      const v = kv[key]
      if (v === undefined) throw new Error(`${name} に ${key} がありません`)
      return v
    }
    out[name] = {
      name,
      maxTurns: Number(req("MAX_TURNS")),
      plottable: parseSetValue(req("PLOTTABLE"), `${name}.PLOTTABLE`),
      recruiters: parseSetValue(req("RECRUITERS"), `${name}.RECRUITERS`),
      unlockers: parseSetValue(req("UNLOCKERS"), `${name}.UNLOCKERS`),
      unlockable: parseSetValue(req("UNLOCKABLE"), `${name}.UNLOCKABLE`),
      researchers: parseSetValue(req("RESEARCHERS"), `${name}.RESEARCHERS`),
      allowCrit: parseBool(req("ALLOW_CRIT"), `${name}.ALLOW_CRIT`),
      allowFumble: parseBool(req("ALLOW_FUMBLE"), `${name}.ALLOW_FUMBLE`),
      trackSnapshot: parseBool(req("TRACK_SNAPSHOT"), `${name}.TRACK_SNAPSHOT`),
      trackHistory: parseBool(req("TRACK_HISTORY"), `${name}.TRACK_HISTORY`),
      trafficCap: req("TRAFFIC_CAP"),
    }
  }
  return out
}

const TECH_SHORT = /** @type {Record<string, string>} */ ({ Combat: "戦闘", Navigation: "航海", Domestic: "内政", Medieval: "中世" })
/** F5_MODEL_CONFIG の行動枠の上限（初期3枠＋閾値 {6, 12} の2枠）。 */
const MAX_SLOTS = 5

/** 1手番の操作数の上限: 部隊ごとに最大2操作＋解禁できる技術の数（行動枠0）＋行動枠を使う追加研究・徴兵（上限5枠）＋手番終了。 @param {ParsedInstance} inst @param {string} p */
function opsPerTurn(inst, p) {
  const units = inst.plottable.filter((id) => id.startsWith(p)).length
  const unlock = inst.unlockers.includes(p) ? inst.unlockable.length : 0
  const slotOps = inst.researchers.includes(p) || inst.recruiters.includes(p) ? MAX_SLOTS : 0
  return 2 * units + unlock + slotOps + 1
}

/** @param {ParsedInstance} inst */
function unitCell(inst) {
  const extra = [
    inst.recruiters.length > 0 ? `徴兵 ${inst.recruiters.join("/")}` : "徴兵なし",
    inst.unlockers.length > 0 ? `解禁 ${inst.unlockers.join("/")}: ${inst.unlockable.map((t) => TECH_SHORT[t] ?? t).join("・")}` : "解禁なし",
    inst.researchers.length > 0 ? `追加研究 ${inst.researchers.join("/")}${inst.allowFumble ? "（ファンブルあり）" : ""}` : "追加研究なし",
    inst.allowCrit ? "会心あり" : "会心なし",
  ].join("、")
  return `${inst.plottable.length}（${inst.plottable.length === 0 ? "操作なし" : inst.plottable.join("・")}。${extra}）`
}

/** 各インスタンスの使い方（換算表の「検査の深さ」の列）。 */
const USAGE = /** @type {Record<string, { kind: "tlc" | "mbt" | "witness", check?: string, witnesses?: string[] }>} */ ({
  f5_ranged_combat: { kind: "tlc", check: "f5-tlc-ranged-combat" },
  f5_tech_spread: { kind: "tlc", check: "f5-tlc-tech-spread" },
  f5_domestic: { kind: "tlc", check: "f5-tlc-domestic" },
  f5_navigation: { kind: "tlc", check: "f5-tlc-navigation" },
  f5_medieval_victory: { kind: "tlc", check: "f5-tlc-medieval-victory" },
  f5_ten_turns: { kind: "tlc", check: "f5-tlc-ten-turns" },
  f5_mbt: { kind: "mbt" },
  f5_witnesses_ranged: { kind: "witness", witnesses: ["W5-01", "W5-02", "W5-08"] },
  f5_witnesses_tech: { kind: "witness", witnesses: ["W5-03", "W5-04", "W5-05", "W5-06", "W5-07"] },
})

/**
 * ステップ換算表の行（見出しを含む）。「部隊（操作できる）」は .qnt の PLOTTABLE の数そのもの。
 * @param {{ instances: Record<string, ParsedInstance>, depthOf: (id: string) => string | number, witnessLengths: (names: string[]) => string }} args
 * @returns {string[]}
 */
export function renderM4bStepTable({ instances, depthOf, witnessLengths }) {
  const order = Object.keys(USAGE).filter((name) => name in instances)
  const unknown = Object.keys(instances).filter((name) => !(name in USAGE))
  if (unknown.length > 0) throw new Error(`換算表に載せ方が決まっていないインスタンス: ${unknown.join(", ")}`)
  return [
    "| 対象 | 部隊（操作できる） | 1手番の操作数（上限） | 1ゲームターン（A＋B） | 設定ターン | 要約（TRACK_SNAPSHOT） | 検査の深さ |",
    "|---|---|---|---|---|---|---|",
    ...order.map((name) => {
      const inst = /** @type {ParsedInstance} */ (instances[name])
      const usage = /** @type {(typeof USAGE)[string]} */ (USAGE[name])
      const a = opsPerTurn(inst, "A")
      const b = opsPerTurn(inst, "B")
      const ops = a === b ? `1〜${a}` : `A: 1〜${a} / B: 1〜${b}`
      const depth = usage.kind === "tlc" ? `TLC 全探索（深さ ${depthOf(/** @type {string} */ (usage.check))}${name === "f5_ten_turns" ? "、weakFair 時相込み" : ""}）`
        : usage.kind === "mbt" ? "quint run --mbt（TLC 全探索はしない）"
        : `反例の長さ ${witnessLengths(/** @type {string[]} */ (usage.witnesses))}`
      return `| F5 ${name} | ${unitCell(inst)} | ${ops} | 2〜${a + b} | ${inst.maxTurns} | ${inst.trackSnapshot ? "あり" : "なし"} | ${depth} |`
    }),
  ]
}
