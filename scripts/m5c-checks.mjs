// M5c 形式スイート（scripts/run-m5c-quint-suite.mjs）の検査一覧とレポートの部品（M5c-T01）。
//
// - F7（formal/f7_ruins_choice.qnt・formal/witnesses/f7_witnesses.qnt）: TLC 全探索6・TLC 負例8・Witness 5（全探索を目的別に分ける ADR-M4a-01 と同じ方針。
//   選択フェーズ・複数遺跡キュー・行動枠0・霧秘匿・首都陥落の順序・探索済み遺跡の再領有・後方互換（選択なし）・霧なしの境界に絞る）
//   （ADR-M3-01 と同じく BFS（foldl）を含むので Apalache の有界 SMT 検査は対象外。Apalache は型検査と TLA+ 変換だけに使う）
// 意図的バグ（F7Bug）4種は、どれも時相性質 propF7Transitions 単独で違反になることと、対応する P7 の不変条件単独でも違反になることを確かめる
// （M4b-A01 S02 の教訓）。負例は専用のインスタンスを作らず、f7_choice_move・f7_choice_multi に壊れたステップ stepF7…（f7_machine の stepB）を
// --step で渡す（インスタンスのモジュールが増えると Quint の型表が複製され、TLA+ 変換の JSON が文字列長の上限を超えるため）。
// TLC はすべて scripts/formal-checks.mjs の executeCheck（quint compile --target=tlaplus → Apalache サーバーへ SIGTERM・close 待ち →
// Apalache JVM の不在確認 → tlc2.TLC の直接起動）で1本ずつ直列に実行する。Witness は -workers 1（決定的な最短反例）で探し、
// artifacts/m5c-witnesses と固定フィクスチャ tests/mbt/fixtures/m5c-witnesses を同期する。
// レポートの換算表は、.qnt の f7_machine の定数を parseF7Instances で読み取って作る（手書きの値と食い違わないように。M4a-A01-S05）。
import { checkF7WitnessText } from "./f7-ruins-choice-witness.mjs"
import { tlcCheck, witnessCheck } from "./formal-checks.mjs"
import { convertF7TlcTraceToItf } from "./tlc-trace-to-itf.mjs"

export const F7 = "formal/f7_ruins_choice.qnt"
export const F7W = "formal/witnesses/f7_witnesses.qnt"
/** F7 の Witness を同期する固定フィクスチャ（リポジトリ根からの相対パス）。 */
export const F7_FIXTURES = "tests/mbt/fixtures/m5c-witnesses"
/** F7 の Witness ITF の出力先。 */
export const F7_WITNESS_DIR = "artifacts/m5c-witnesses"
/** SHA-256 を変えてはいけない既存 18 本（M1〜M5a）の .qnt（docs/handoffs/reports/m5a-verification.md の表と照合する）。 */
export const EXISTING_QNT_FILES = Object.freeze([
  "formal/f0_mvp_integrated.qnt",
  "formal/f1_turn_movement.qnt",
  "formal/f1_turn_types.qnt",
  "formal/f1_turn_types_tests.qnt",
  "formal/f2_road_supply.qnt",
  "formal/f3_economy_turn.qnt",
  "formal/f4_domestic_combat.qnt",
  "formal/f5_tech_ranged.qnt",
  "formal/f6_hybrid_fog.qnt",
  "formal/poc_minimal.qnt",
  "formal/toolchain-smoke.qnt",
  "formal/witnesses/f0_witnesses.qnt",
  "formal/witnesses/f1_turn_witnesses.qnt",
  "formal/witnesses/f2_witnesses.qnt",
  "formal/witnesses/f3_witnesses.qnt",
  "formal/witnesses/f4_witnesses.qnt",
  "formal/witnesses/f5_witnesses.qnt",
  "formal/witnesses/f6_witnesses.qnt",
])

const FAMILY = /** @type {any} */ ("F7")
const baseWitness = witnessCheck(FAMILY, "f7", F7W, convertF7TlcTraceToItf, checkF7WitnessText, 1, F7_FIXTURES)
/**
 * formal-checks.mjs の witnessCheck は M3 の出力先を使うので、出力先を M5c 用に置き換え、ガイド付き step を付ける。
 * @param {string} name @param {string} main @param {string} invariant @param {string} step
 */
const f7Witness = (name, main, invariant, step) => {
  const check = baseWitness(name, main, invariant)
  const w = /** @type {import("./formal-checks.mjs").WitnessSpec} */ (check.witness)
  return { ...check, witness: { ...w, path: `${F7_WITNESS_DIR}/${name}.itf.json`, step } }
}

/** @param {string} id @param {string} property @param {string} main */
const pass = (id, property, main) =>
  tlcCheck(FAMILY, id, property, "pass", { file: F7, main, invariants: ["allInvariants"], temporal: ["propF7Transitions"] })
/** @param {string} id @param {string} property @param {string} main @param {string} step @param {string[]} invariants @param {string[]} [temporal] */
const neg = (id, property, main, step, invariants, temporal = []) =>
  tlcCheck(FAMILY, id, property, "violation", { file: F7, main, step, invariants, temporal })

/** @type {import("./formal-checks.mjs").Check[]} */
export const M5C_CHECKS = [
  pass("f7-tlc-choice-move", "2T・A1/B1・移動と近接（単一遺跡の選択フェーズ・相手側の phase 秘匿）: P7-01〜P7-04（allInvariants）＋時相 propF7Transitions", "f7_choice_move"),
  pass("f7-tlc-choice-multi", "2T・A0/A1・A の追加研究（同一手番の2遺跡キュー・残り行動枠0での選択）: allInvariants＋propF7Transitions", "f7_choice_multi"),
  pass("f7-tlc-capital-fall", "2T・BOARD_F7_FALL・B0/B1（首都陥落と遺跡踏破が重なる手番終了: 選択の後に ③ で決着・全公開）: allInvariants＋propF7Transitions", "f7_capital_fall"),
  pass("f7-tlc-ruins-recapture", "3T・A1/B1（探索済みの遺跡の再領有では再提示・再報酬しない）: allInvariants＋propF7Transitions", "f7_ruins_recapture"),
  pass("f7-tlc-no-choice", "2T・A1/B1・RUINS_CHOICE_ENABLED = false（後方互換: 即時報酬・即交代）: allInvariants＋propF7Transitions", "f7_no_choice"),
  pass("f7-tlc-no-fog", "2T・A1/B1・霧なし（相手側にも phase と候補を公開する境界）: allInvariants＋propF7Transitions", "f7_no_fog"),
  neg("f7-tlc-neg-leaks-phase-p03", "invF7_P03（stepF7LeaksPhaseToOpponent: 霧ありの進行中に相手側の観測へ F7RuinsRewardChoice・保留を載せる M5c-03 違反）",
    "f7_choice_move", "stepF7LeaksPhaseToOpponent", ["invF7_P03_PhaseSecrecy"]),
  neg("f7-tlc-neg-leaks-phase-temporal", "時相 propF7Transitions 単独（stepF7LeaksPhaseToOpponent）",
    "f7_choice_move", "stepF7LeaksPhaseToOpponent", [], ["propF7Transitions"]),
  neg("f7-tlc-neg-other-action-p01", "invF7_P01（stepF7AllowsOtherActionInChoice: 選択フェーズ中に通常の操作・手番終了を通す M5c-01 違反）",
    "f7_choice_move", "stepF7AllowsOtherActionInChoice", ["invF7_P01_PhaseExclusive"]),
  neg("f7-tlc-neg-other-action-temporal", "時相 propF7Transitions 単独（stepF7AllowsOtherActionInChoice）",
    "f7_choice_move", "stepF7AllowsOtherActionInChoice", [], ["propF7Transitions"]),
  neg("f7-tlc-neg-double-reward-p02", "invF7_P02（stepF7DoubleRuinsReward: 同じ遺跡をキューに2回積む二重提示・二重報酬）",
    "f7_choice_move", "stepF7DoubleRuinsReward", ["invF7_P02_RuinsQueue"]),
  neg("f7-tlc-neg-double-reward-temporal", "時相 propF7Transitions 単独（stepF7DoubleRuinsReward）",
    "f7_choice_move", "stepF7DoubleRuinsReward", [], ["propF7Transitions"]),
  neg("f7-tlc-neg-consumes-slot-p01", "invF7_P01（stepF7ConsumesSlotOnChoice: 選択に行動枠1を要求して消費する M5c-01 の行動枠0違反）",
    "f7_choice_multi", "stepF7ConsumesSlotOnChoice", ["invF7_P01_PhaseExclusive"]),
  neg("f7-tlc-neg-consumes-slot-temporal", "時相 propF7Transitions 単独（stepF7ConsumesSlotOnChoice）",
    "f7_choice_multi", "stepF7ConsumesSlotOnChoice", [], ["propF7Transitions"]),
  f7Witness("W7-01", "f7_witnesses_main", "not_W7_01_zeroSlotChoice", "stepW01"),
  f7Witness("W7-02", "f7_witnesses_main", "not_W7_02_multiRuinsQueue", "stepW02"),
  f7Witness("W7-03", "f7_witnesses_main", "not_W7_03_phaseHidden", "stepW03"),
  f7Witness("W7-04", "f7_witnesses_fall", "not_W7_04_capitalFallAfterChoice", "stepW04"),
  f7Witness("W7-05", "f7_witnesses_nochoice", "not_W7_05_immediateReward", "stepW05"),
]

// ===== .qnt の f7_machine の定数の読み取り（レポートの換算表と、チェッカーの設定の照合に使う） =====

const SET_ALIASES = /** @type {Record<string, string[]>} */ ({
  UNIT_IDS: ["A0", "A1", "A2", "B0", "B1", "B2"],
  PLAYERS: ["A", "B"],
  TECH_IDS: ["Combat", "Domestic", "Medieval", "Navigation"],
  EARLY_TECHS: ["Combat", "Domestic", "Navigation"],
})

/**
 * @typedef {{ name: string, board: string, maxTurns: number, plottable: string[], recruiters: string[], unlockers: string[], unlockable: string[],
 *   researchers: string[], allowCrit: boolean, allowFumble: boolean, trackSnapshot: boolean, trackHistory: boolean, trafficCap: string,
 *   fogEnabled: boolean, choiceEnabled: boolean, candidateCount: number }} ParsedInstance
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

/** @param {string} raw @param {string} where */
function parseInteger(raw, where) {
  if (!/^\d+$/.test(raw.trim())) throw new Error(`${where} の整数 ${JSON.stringify(raw)} を読めません`)
  return Number(raw.trim())
}

const BOARDS = ["BOARD_2X6_F5", "BOARD_F7_FALL"]

/**
 * .qnt のソースから、f7_machine(...) を import する各モジュールの定数を読む。
 * @param {string} source @returns {Record<string, ParsedInstance>}
 */
export function parseF7Instances(source) {
  /** @type {Record<string, ParsedInstance>} */
  const out = {}
  const moduleRe = /^module (\w+) \{/gm
  let m
  while ((m = moduleRe.exec(source)) !== null) {
    const name = /** @type {string} */ (m[1])
    const rest = source.slice(m.index + m[0].length)
    const end = rest.search(/^module \w+ \{/m)
    const body = end < 0 ? rest : rest.slice(0, end)
    const open = body.indexOf("import f7_machine(")
    if (open < 0) continue
    const close = body.indexOf(").*", open)
    const args = body.slice(open + "import f7_machine(".length, close)
    /** @type {Record<string, string>} */
    const kv = {}
    const keys = [...args.matchAll(/(\b[A-Z][A-Z0-9_]*)\s*=\s*/g)]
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
    const board = req("BOARD")
    if (!BOARDS.includes(board)) throw new Error(`${name} の BOARD ${JSON.stringify(board)} を読めません`)
    out[name] = {
      name,
      board,
      maxTurns: parseInteger(req("MAX_TURNS"), `${name}.MAX_TURNS`),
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
      choiceEnabled: parseBool(req("RUINS_CHOICE_ENABLED"), `${name}.RUINS_CHOICE_ENABLED`),
      candidateCount: parseInteger(req("RUINS_CANDIDATE_COUNT"), `${name}.RUINS_CANDIDATE_COUNT`),
    }
  }
  return out
}

const TECH_SHORT = /** @type {Record<string, string>} */ ({ Combat: "戦闘", Navigation: "航海", Domestic: "内政", Medieval: "中世" })
/** F7_MODEL_CONFIG（= F5_MODEL_CONFIG）の行動枠の上限（初期3枠＋閾値 {6, 12} の2枠）。 */
const MAX_SLOTS = 5

/**
 * 1手番の操作数の上限: 部隊ごとに最大2操作＋解禁できる技術の数（行動枠0）＋行動枠を使う追加研究・徴兵（上限5枠）＋手番終了
 * ＋選択ありなら報酬選択（行動枠0。その勢力の部隊が同時に立てる未探索の遺跡の数＝部隊数と遺跡2マスの小さい方）。
 * @param {ParsedInstance} inst @param {string} p
 */
function opsPerTurn(inst, p) {
  const units = inst.plottable.filter((id) => id.startsWith(p)).length
  const unlock = inst.unlockers.includes(p) ? inst.unlockable.length : 0
  const slotOps = inst.researchers.includes(p) || inst.recruiters.includes(p) ? MAX_SLOTS : 0
  const choices = inst.choiceEnabled ? Math.min(units, 2) : 0
  return 2 * units + unlock + slotOps + 1 + choices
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
const USAGE = /** @type {Record<string, { kind: "tlc" | "mbt" | "witness", checks?: string[], negs?: string[], witnesses?: string[] }>} */ ({
  f7_choice_move: { kind: "tlc", checks: ["f7-tlc-choice-move"], negs: ["f7-tlc-neg-leaks-phase-p03", "f7-tlc-neg-leaks-phase-temporal", "f7-tlc-neg-other-action-p01", "f7-tlc-neg-other-action-temporal", "f7-tlc-neg-double-reward-p02", "f7-tlc-neg-double-reward-temporal"] },
  f7_choice_multi: { kind: "tlc", checks: ["f7-tlc-choice-multi"], negs: ["f7-tlc-neg-consumes-slot-p01", "f7-tlc-neg-consumes-slot-temporal"] },
  f7_capital_fall: { kind: "tlc", checks: ["f7-tlc-capital-fall"] },
  f7_ruins_recapture: { kind: "tlc", checks: ["f7-tlc-ruins-recapture"] },
  f7_no_choice: { kind: "tlc", checks: ["f7-tlc-no-choice"] },
  f7_no_fog: { kind: "tlc", checks: ["f7-tlc-no-fog"] },
  f7_mbt: { kind: "mbt" },
  f7_witnesses_main: { kind: "witness", witnesses: ["W7-01", "W7-02", "W7-03"] },
  f7_witnesses_fall: { kind: "witness", witnesses: ["W7-04"] },
  f7_witnesses_nochoice: { kind: "witness", witnesses: ["W7-05"] },
})

/**
 * ステップ換算表の行（見出しを含む）。「部隊（操作できる）」は .qnt の PLOTTABLE の数そのもの。
 * @param {{ instances: Record<string, ParsedInstance>, depthOf: (id: string) => string | number, witnessLengths: (names: string[]) => string }} args
 * @returns {string[]}
 */
export function renderM5cStepTable({ instances, depthOf, witnessLengths }) {
  const order = Object.keys(USAGE).filter((name) => name in instances)
  const unknown = Object.keys(instances).filter((name) => !(name in USAGE))
  if (unknown.length > 0) throw new Error(`換算表に載せ方が決まっていないインスタンス: ${unknown.join(", ")}`)
  return [
    "| 対象 | 盤面 | 部隊（操作できる） | 1手番の操作数（上限） | 1ゲームターン（A＋B） | 設定ターン | 選択・霧・候補数 | 検査の深さ |",
    "|---|---|---|---|---|---|---|---|",
    ...order.map((name) => {
      const inst = /** @type {ParsedInstance} */ (instances[name])
      const usage = /** @type {(typeof USAGE)[string]} */ (USAGE[name])
      const a = opsPerTurn(inst, "A")
      const b = opsPerTurn(inst, "B")
      const ops = a === b ? `1〜${a}` : `A: 1〜${a} / B: 1〜${b}`
      const negs = usage.negs === undefined ? "" : `、TLC 負例（反例の深さ ${usage.negs.map((id) => depthOf(id)).join("・")}）`
      const depth = usage.kind === "tlc" ? `TLC 全探索（深さ ${depthOf(/** @type {string[]} */ (usage.checks)[0] ?? "")}）${negs}`
        : usage.kind === "mbt" ? "quint run --mbt（TLC 全探索はしない）"
        : `反例の長さ ${witnessLengths(/** @type {string[]} */ (usage.witnesses))}`
      const mode = `${inst.choiceEnabled ? "選択あり" : "選択なし"}・${inst.fogEnabled ? "霧あり" : "霧なし"}・候補 ${inst.candidateCount}`
      return `| F7 ${name} | ${inst.board} | ${unitCell(inst)} | ${ops} | 2〜${a + b} | ${inst.maxTurns} | ${mode} | ${depth} |`
    }),
  ]
}
