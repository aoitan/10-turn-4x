// M8a-2 形式検証スイート（scripts/run-m8a-quint-suite.mjs）の検査一覧と換算表生成（M8a-2）。
import { checkF8WitnessText } from "./f8-witness-checker.mjs"
import { tlcCheck, witnessCheck } from "./formal-checks.mjs"
import { convertF8TlcTraceToItf } from "./tlc-trace-to-itf.mjs"

export const F8 = "formal/f8_round_end_balance.qnt"
export const F8W = "formal/witnesses/f8_witnesses.qnt"
export const F8_FIXTURES = "tests/mbt/fixtures/m8a-witnesses"
export const F8_WITNESS_DIR = "artifacts/m8a-witnesses"

/** SHA-256 を変えてはいけない既存 20 本（M1〜M5c）の .qnt（docs/handoffs/reports/m5c-verification.md と照合）。 */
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
  "formal/f7_ruins_choice.qnt",
  "formal/poc_minimal.qnt",
  "formal/toolchain-smoke.qnt",
  "formal/witnesses/f0_witnesses.qnt",
  "formal/witnesses/f1_turn_witnesses.qnt",
  "formal/witnesses/f2_witnesses.qnt",
  "formal/witnesses/f3_witnesses.qnt",
  "formal/witnesses/f4_witnesses.qnt",
  "formal/witnesses/f5_witnesses.qnt",
  "formal/witnesses/f6_witnesses.qnt",
  "formal/witnesses/f7_witnesses.qnt",
])

const FAMILY = /** @type {any} */ ("F8")
const baseWitness = witnessCheck(FAMILY, "f8", F8W, convertF8TlcTraceToItf, checkF8WitnessText, 1, F8_FIXTURES)

/**
 * @param {string} name @param {string} main @param {string} invariant @param {string} step
 */
const f8Witness = (name, main, invariant, step) => {
  const check = baseWitness(name, main, invariant)
  const w = /** @type {import("./formal-checks.mjs").WitnessSpec} */ (check.witness)
  return { ...check, witness: { ...w, path: `${F8_WITNESS_DIR}/${name}.itf.json`, step } }
}

/** @param {string} id @param {string} property @param {string} main */
const pass = (id, property, main) =>
  tlcCheck(FAMILY, id, property, "pass", { file: F8, main, invariants: ["allInvariants"], temporal: ["propF8Transitions"] })

/** @param {string} id @param {string} property @param {string} main @param {string} step */
const neg = (id, property, main, step) =>
  tlcCheck(FAMILY, id, property, "violation", { file: F8, main, step, invariants: [], temporal: ["propF8Transitions"] })

/** @type {import("./formal-checks.mjs").Check[]} */
export const M8A_CHECKS = [
  pass("f8-tlc-round-end-medieval", "2T・A1/B1・追加研究と技術解禁: 中世ラウンド末遅延・同時達成科学VP還元（allInvariants＋propF8Transitions）", "f8_round_end_medieval"),
  pass("f8-tlc-econ-lockin-excl", "2T・BOARD_F8_ECON・A1/B1: 経済ロックイン維持・占領敵地除外・tileFirstOwner不変（allInvariants＋propF8Transitions）", "f8_econ_lockin_excl"),
  pass("f8-tlc-capital-fall-immediate", "2T・BOARD_F8_FALL・A0/B0: 首都陥落の即時決着優先（allInvariants＋propF8Transitions）", "f8_capital_fall_immediate"),
  pass("f8-tlc-tribe-choice", "2T・A1/B1: 部族5種プール三択・行動枠0選択・HP回復（allInvariants＋propF8Transitions）", "f8_tribe_choice"),
  neg("f8-tlc-neg-overwrite-first-owner", "時相 propF8Transitions（stepF8BugOverwriteFirstOwner: 占領時に既存の tileFirstOwner を上書きするバグ）", "f8_econ_lockin_excl", "stepF8BugOverwriteFirstOwner"),
  neg("f8-tlc-neg-immediate-medieval", "時相 propF8Transitions（stepF8BugImmediateMedieval: roundEndVictory 下で中世解禁時に即決着するバグ）", "f8_round_end_medieval", "stepF8BugImmediateMedieval"),
  neg("f8-tlc-neg-drop-lockin", "時相 propF8Transitions（stepF8BugDropLockIn: B 手番末に roundEndLockedEconA を無視するバグ）", "f8_round_end_medieval", "stepF8BugDropLockIn"),
  neg("f8-tlc-neg-skip-science-refund", "時相 propF8Transitions（stepF8BugSkipScienceRefund: 同時達成時に中世科学コスト還元を省略するバグ）", "f8_round_end_medieval", "stepF8BugSkipScienceRefund"),
  f8Witness("W8-01", "f8_witnesses_main", "not_W8_01_roundEndMedieval", "stepW01"),
  f8Witness("W8-02", "f8_witnesses_main", "not_W8_02_econLockInSurvivesDisruption", "stepW02"),
  f8Witness("W8-03", "f8_witnesses_main", "not_W8_03_simultaneousScienceRefundWins", "stepW03"),
  f8Witness("W8-04", "f8_witnesses_econ", "not_W8_04_capturedTileExcludedFromEcon", "stepW04"),
  f8Witness("W8-05", "f8_witnesses_main", "not_W8_05_tribeThreeChoiceHeal", "stepW05"),
]

/**
 * formal/ 以下から `import f8_machine(...)` のパラメータを読み取る。
 * @param {string} source @returns {Record<string, Record<string, string>>}
 */
export function parseF8Instances(source) {
  /** @type {Record<string, Record<string, string>>} */
  const out = {}
  const re = /module\s+(\w+)\s*\{[\s\S]*?import\s+f8_machine\(([\s\S]*?)\)\.\*/g
  for (const m of source.matchAll(re)) {
    const name = /** @type {string} */ (m[1])
    const body = /** @type {string} */ (m[2])
    /** @type {Record<string, string>} */
    const params = {}
    for (const kv of body.matchAll(/(\w+)\s*=\s*(Set\([^)]*\)|[^,\n]+)/g)) {
      params[/** @type {string} */ (kv[1])] = /** @type {string} */ (kv[2]).trim()
    }
    out[name] = params
  }
  return out
}

/** @param {{ instances: Record<string, Record<string, string>>, depthOf: (id: string) => unknown, witnessLengths: (names: string[]) => string }} args */
export function renderF8StepTable({ instances, depthOf, witnessLengths }) {
  const names = (/** @type {string} */ key) => `${instances[key]?.["BOARD"] ?? "?"} / 部隊 ${instances[key]?.["PLOTTABLE"] ?? "?"} / ${instances[key]?.["MAX_TURNS"] ?? "?"}T`
  return [
    "| 区分 | モデル／検査 | 構成 | 深さ・結果 |",
    "|---|---|---|---|",
    `| 正例全探索 | f8-tlc-round-end-medieval | ${names("f8_round_end_medieval")} | 深さ ${depthOf("f8-tlc-round-end-medieval")} |`,
    `| 正例全探索 | f8-tlc-econ-lockin-excl | ${names("f8_econ_lockin_excl")} | 深さ ${depthOf("f8-tlc-econ-lockin-excl")} |`,
    `| 正例全探索 | f8-tlc-capital-fall-immediate | ${names("f8_capital_fall_immediate")} | 深さ ${depthOf("f8-tlc-capital-fall-immediate")} |`,
    `| 正例全探索 | f8-tlc-tribe-choice | ${names("f8_tribe_choice")} | 深さ ${depthOf("f8-tlc-tribe-choice")} |`,
    `| Witness 5件 | W8-01〜W8-05 | f8_witnesses_main / f8_witnesses_econ | ${witnessLengths(["W8-01", "W8-02", "W8-03", "W8-04", "W8-05"])} |`,
  ]
}
