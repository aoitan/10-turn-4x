// M5a 形式スイート（scripts/run-m5a-quint-suite.mjs）の検査一覧とレポートの部品（M5a-T01）。
//
// - F6（formal/f6_hybrid_fog.qnt・formal/witnesses/f6_witnesses.qnt）: TLC 全探索6・TLC 負例9・Witness 6（全探索を目的別に分ける ADR-M4a-01 と同じ方針。
//   経済の全探索は ADR-M5a-01 で f6_fog_economy（解禁＋B の追加研究）と f6_fog_misfire（徴兵不発）に分割）
//   （ADR-M3-01 と同じく BFS（foldl）を含むので Apalache の有界 SMT 検査は対象外。Apalache は型検査と TLA+ 変換だけに使う）
// 霧の負例（FOG_BUG）5種は、どれも時相性質 propF6Transitions 単独で違反になることを確かめる（M4b-A01 S02 の教訓）。1状態の不変条件でも
// 見える4種（通過の周囲公開・1歩外より遠い敵・相手の経済・決着後の秘匿）は、対応する P6 の不変条件単独でも違反になることを確かめる。
// 再暗転スナップショットの漏れ（stepFogLeaksSnapshot）は、漏れた値も1状態としては「ありうる値」なので、時相性質だけが検出する。
// TLC はすべて scripts/formal-checks.mjs の executeCheck（quint compile --target=tlaplus → Apalache サーバーへ SIGTERM・close 待ち →
// Apalache JVM の不在確認 → tlc2.TLC の直接起動）で1本ずつ直列に実行する。Witness は -workers 1（決定的な最短反例）で探し、
// artifacts/m5a-witnesses と固定フィクスチャ tests/mbt/fixtures/m5a-witnesses を同期する。
// レポートの換算表は、.qnt の f6_machine の定数を parseF6Instances で読み取って作る（手書きの値と食い違わないように。M4a-A01-S05）。
import { checkF6WitnessText } from "./f6-hybrid-fog-witness.mjs"
import { tlcCheck, witnessCheck } from "./formal-checks.mjs"
import { convertF6TlcTraceToItf } from "./tlc-trace-to-itf.mjs"

export const F6 = "formal/f6_hybrid_fog.qnt"
export const F6W = "formal/witnesses/f6_witnesses.qnt"
/** F6 の Witness を同期する固定フィクスチャ（リポジトリ根からの相対パス）。 */
export const F6_FIXTURES = "tests/mbt/fixtures/m5a-witnesses"
/** F6 の Witness ITF の出力先。 */
export const F6_WITNESS_DIR = "artifacts/m5a-witnesses"
/** SHA-256 を変えてはいけない既存 16 本（M1〜M4b）の .qnt（docs/handoffs/reports/m4b-verification.md の表と照合する）。 */
export const EXISTING_QNT_FILES = Object.freeze([
  "formal/f0_mvp_integrated.qnt",
  "formal/f1_turn_movement.qnt",
  "formal/f1_turn_types.qnt",
  "formal/f1_turn_types_tests.qnt",
  "formal/f2_road_supply.qnt",
  "formal/f3_economy_turn.qnt",
  "formal/f4_domestic_combat.qnt",
  "formal/f5_tech_ranged.qnt",
  "formal/poc_minimal.qnt",
  "formal/toolchain-smoke.qnt",
  "formal/witnesses/f0_witnesses.qnt",
  "formal/witnesses/f1_turn_witnesses.qnt",
  "formal/witnesses/f2_witnesses.qnt",
  "formal/witnesses/f3_witnesses.qnt",
  "formal/witnesses/f4_witnesses.qnt",
  "formal/witnesses/f5_witnesses.qnt",
])

const FAMILY = /** @type {any} */ ("F6")
const baseWitness = witnessCheck(FAMILY, "f6", F6W, convertF6TlcTraceToItf, checkF6WitnessText, 1, F6_FIXTURES)
/**
 * formal-checks.mjs の witnessCheck は M3 の出力先を使うので、出力先を M5a 用に置き換え、ガイド付き step を付ける。
 * @param {string} name @param {string} main @param {string} invariant @param {string} step
 */
const f6Witness = (name, main, invariant, step) => {
  const check = baseWitness(name, main, invariant)
  const w = /** @type {import("./formal-checks.mjs").WitnessSpec} */ (check.witness)
  return { ...check, witness: { ...w, path: `${F6_WITNESS_DIR}/${name}.itf.json`, step } }
}

/** @param {string} id @param {string} property @param {string} main */
const pass = (id, property, main) =>
  tlcCheck(FAMILY, id, property, "pass", { file: F6, main, invariants: ["allInvariants"], temporal: ["propF6Transitions"] })
/** @param {string} id @param {string} property @param {string} main @param {string} step @param {string[]} invariants @param {string[]} [temporal] */
const neg = (id, property, main, step, invariants, temporal = []) =>
  tlcCheck(FAMILY, id, property, "violation", { file: F6, main, step, invariants, temporal })

/** @type {import("./formal-checks.mjs").Check[]} */
export const M5A_CHECKS = [
  pass("f6-tlc-fog-move", "2T・A1/B1・移動と近接: P6-01〜P6-08（allInvariants）＋時相 propF6Transitions（P6-03・非干渉・F5 の遷移規則）", "f6_fog_move"),
  pass("f6-tlc-fog-redark", "3T・A1/B1・移動と近接（再暗転・敵の占領を伏せたスナップショット・再接近での更新）: allInvariants＋propF6Transitions", "f6_fog_redark"),
  pass("f6-tlc-fog-ranged", "2T・A1/B1・戦闘技術（長距離攻撃と1歩外の視認・視界外の首都の自動防衛）: allInvariants＋propF6Transitions", "f6_fog_ranged"),
  pass("f6-tlc-fog-economy", "2T・操作なし・全4技術の解禁（両勢力）・B の追加研究（経済の秘匿・科学勝利の全公開。ADR-M5a-01 で徴兵を分割）: allInvariants＋propF6Transitions", "f6_fog_economy"),
  pass("f6-tlc-fog-misfire", "2T・操作なし・両勢力の徴兵不発（不発時の経済の秘匿。ADR-M5a-01 で f6_fog_economy から分割）: allInvariants＋propF6Transitions", "f6_fog_misfire"),
  pass("f6-tlc-no-fog", "2T・A1/B1・戦闘技術・霧なし（FOG_ENABLED = false の境界）: allInvariants＋propF6Transitions", "f6_no_fog"),
  neg("f6-tlc-neg-pass-reveals-p04", "invF6_P04（stepFogPassRevealsNeighbors: 通過中に周囲1マスまで開ける M5a-03 違反）",
    "f6_neg_pass_reveals", "stepFogPassRevealsNeighbors", ["invF6_P04_PassNoReveal"]),
  neg("f6-tlc-neg-pass-reveals-temporal", "時相 propF6Transitions 単独（stepFogPassRevealsNeighbors）",
    "f6_neg_pass_reveals", "stepFogPassRevealsNeighbors", [], ["propF6Transitions"]),
  neg("f6-tlc-neg-leaks-snapshot-temporal", "時相 propF6Transitions 単独（stepFogLeaksSnapshot: 再暗転マスのスナップショットが視界外の変化を即時に漏らす D-10 違反。1状態の不変条件では見えない）",
    "f6_neg_leaks_snapshot", "stepFogLeaksSnapshot", [], ["propF6Transitions"]),
  neg("f6-tlc-neg-leaks-hidden-unit-p05", "invF6_P05（stepFogLeaksHiddenUnit: 1歩外より遠い未視認の敵を観測に載せる M5a-03 違反）",
    "f6_neg_leaks_hidden_unit", "stepFogLeaksHiddenUnit", ["invF6_P05_UnitSight"]),
  neg("f6-tlc-neg-leaks-hidden-unit-temporal", "時相 propF6Transitions 単独（stepFogLeaksHiddenUnit）",
    "f6_neg_leaks_hidden_unit", "stepFogLeaksHiddenUnit", [], ["propF6Transitions"]),
  neg("f6-tlc-neg-leaks-economy-p06", "invF6_P06（stepFogLeaksEconomy: 進行中に相手の経済・VP を漏らす M5a-05 違反）",
    "f6_neg_leaks_economy", "stepFogLeaksEconomy", ["invF6_P06_Secrecy"]),
  neg("f6-tlc-neg-leaks-economy-temporal", "時相 propF6Transitions 単独（stepFogLeaksEconomy）",
    "f6_neg_leaks_economy", "stepFogLeaksEconomy", [], ["propF6Transitions"]),
  neg("f6-tlc-neg-stays-hidden-p08", "invF6_P08（stepFogStaysHiddenAfterFinish: 決着しても霧を全公開しない M5a-05 違反）",
    "f6_neg_stays_hidden", "stepFogStaysHiddenAfterFinish", ["invF6_P08_FinishedReveal"]),
  neg("f6-tlc-neg-stays-hidden-temporal", "時相 propF6Transitions 単独（stepFogStaysHiddenAfterFinish）",
    "f6_neg_stays_hidden", "stepFogStaysHiddenAfterFinish", [], ["propF6Transitions"]),
  f6Witness("W6-01", "f6_witnesses_fog", "not_W6_01_passThenEndReveal", "stepW01"),
  f6Witness("W6-02", "f6_witnesses_fog", "not_W6_02_redarkenStaleRefresh", "stepW02"),
  f6Witness("W6-03", "f6_witnesses_fog", "not_W6_03_unitSightRanged", "stepW03"),
  f6Witness("W6-04", "f6_witnesses_fog", "not_W6_04_hiddenEconomy", "stepW04"),
  f6Witness("W6-05", "f6_witnesses_fog", "not_W6_05_finishReveal", "stepW05"),
  f6Witness("W6-06", "f6_witnesses_nofog", "not_W6_06_noFogBoundary", "stepW06"),
]

// ===== .qnt の f6_machine の定数の読み取り（レポートの換算表と、チェッカーの設定の照合に使う） =====

const SET_ALIASES = /** @type {Record<string, string[]>} */ ({
  UNIT_IDS: ["A0", "A1", "A2", "B0", "B1", "B2"],
  PLAYERS: ["A", "B"],
  TECH_IDS: ["Combat", "Domestic", "Medieval", "Navigation"],
  EARLY_TECHS: ["Combat", "Domestic", "Navigation"],
})

/**
 * @typedef {{ name: string, maxTurns: number, plottable: string[], recruiters: string[], unlockers: string[], unlockable: string[],
 *   researchers: string[], allowCrit: boolean, allowFumble: boolean, trackSnapshot: boolean, trackHistory: boolean, trafficCap: string,
 *   fogEnabled: boolean, fogBug: string }} ParsedInstance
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

const FOG_BUGS = ["NoBug", "PassRevealsNeighbors", "LeaksSnapshot", "LeaksHiddenUnit", "LeaksEconomy", "StaysHiddenAfterFinish"]

/**
 * .qnt のソースから、f6_machine(...) を import する各モジュールの定数を読む。
 * @param {string} source @returns {Record<string, ParsedInstance>}
 */
export function parseF6Instances(source) {
  /** @type {Record<string, ParsedInstance>} */
  const out = {}
  const moduleRe = /^module (\w+) \{/gm
  let m
  while ((m = moduleRe.exec(source)) !== null) {
    const name = /** @type {string} */ (m[1])
    const rest = source.slice(m.index + m[0].length)
    const end = rest.search(/^module \w+ \{/m)
    const body = end < 0 ? rest : rest.slice(0, end)
    const open = body.indexOf("import f6_machine(")
    if (open < 0) continue
    const close = body.indexOf(").*", open)
    const args = body.slice(open + "import f6_machine(".length, close)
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
    const fogBug = req("FOG_BUG")
    if (!FOG_BUGS.includes(fogBug)) throw new Error(`${name} の FOG_BUG ${JSON.stringify(fogBug)} を読めません`)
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
      fogEnabled: parseBool(req("FOG_ENABLED"), `${name}.FOG_ENABLED`),
      fogBug,
    }
  }
  return out
}

const TECH_SHORT = /** @type {Record<string, string>} */ ({ Combat: "戦闘", Navigation: "航海", Domestic: "内政", Medieval: "中世" })
/** F6_MODEL_CONFIG（= F5_MODEL_CONFIG）の行動枠の上限（初期3枠＋閾値 {6, 12} の2枠）。 */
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
const USAGE = /** @type {Record<string, { kind: "tlc" | "neg" | "mbt" | "witness", checks?: string[], witnesses?: string[] }>} */ ({
  f6_fog_move: { kind: "tlc", checks: ["f6-tlc-fog-move"] },
  f6_fog_redark: { kind: "tlc", checks: ["f6-tlc-fog-redark"] },
  f6_fog_ranged: { kind: "tlc", checks: ["f6-tlc-fog-ranged"] },
  f6_fog_economy: { kind: "tlc", checks: ["f6-tlc-fog-economy"] },
  f6_fog_misfire: { kind: "tlc", checks: ["f6-tlc-fog-misfire"] },
  f6_no_fog: { kind: "tlc", checks: ["f6-tlc-no-fog"] },
  f6_neg_pass_reveals: { kind: "neg", checks: ["f6-tlc-neg-pass-reveals-p04", "f6-tlc-neg-pass-reveals-temporal"] },
  f6_neg_leaks_snapshot: { kind: "neg", checks: ["f6-tlc-neg-leaks-snapshot-temporal"] },
  f6_neg_leaks_hidden_unit: { kind: "neg", checks: ["f6-tlc-neg-leaks-hidden-unit-p05", "f6-tlc-neg-leaks-hidden-unit-temporal"] },
  f6_neg_leaks_economy: { kind: "neg", checks: ["f6-tlc-neg-leaks-economy-p06", "f6-tlc-neg-leaks-economy-temporal"] },
  f6_neg_stays_hidden: { kind: "neg", checks: ["f6-tlc-neg-stays-hidden-p08", "f6-tlc-neg-stays-hidden-temporal"] },
  f6_mbt: { kind: "mbt" },
  f6_witnesses_fog: { kind: "witness", witnesses: ["W6-01", "W6-02", "W6-03", "W6-04", "W6-05"] },
  f6_witnesses_nofog: { kind: "witness", witnesses: ["W6-06"] },
})

/**
 * ステップ換算表の行（見出しを含む）。「部隊（操作できる）」は .qnt の PLOTTABLE の数そのもの。
 * @param {{ instances: Record<string, ParsedInstance>, depthOf: (id: string) => string | number, witnessLengths: (names: string[]) => string }} args
 * @returns {string[]}
 */
export function renderM5aStepTable({ instances, depthOf, witnessLengths }) {
  const order = Object.keys(USAGE).filter((name) => name in instances)
  const unknown = Object.keys(instances).filter((name) => !(name in USAGE))
  if (unknown.length > 0) throw new Error(`換算表に載せ方が決まっていないインスタンス: ${unknown.join(", ")}`)
  return [
    "| 対象 | 部隊（操作できる） | 1手番の操作数（上限） | 1ゲームターン（A＋B） | 設定ターン | 霧（FOG_ENABLED・FOG_BUG） | 検査の深さ |",
    "|---|---|---|---|---|---|---|",
    ...order.map((name) => {
      const inst = /** @type {ParsedInstance} */ (instances[name])
      const usage = /** @type {(typeof USAGE)[string]} */ (USAGE[name])
      const a = opsPerTurn(inst, "A")
      const b = opsPerTurn(inst, "B")
      const ops = a === b ? `1〜${a}` : `A: 1〜${a} / B: 1〜${b}`
      const depth = usage.kind === "tlc" ? `TLC 全探索（深さ ${depthOf(/** @type {string[]} */ (usage.checks)[0] ?? "")}）`
        : usage.kind === "neg" ? `TLC 負例（反例の深さ ${(usage.checks ?? []).map((id) => depthOf(id)).join("・")}）`
        : usage.kind === "mbt" ? "quint run --mbt（TLC 全探索はしない）"
        : `反例の長さ ${witnessLengths(/** @type {string[]} */ (usage.witnesses))}`
      const fog = `${inst.fogEnabled ? "霧あり" : "霧なし"}・${inst.fogBug}`
      return `| F6 ${name} | ${unitCell(inst)} | ${ops} | 2〜${a + b} | ${inst.maxTurns} | ${fog} | ${depth} |`
    }),
  ]
}
