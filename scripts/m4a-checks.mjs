// M4a 形式スイート（scripts/run-m4a-quint-suite.mjs）の検査一覧（M4a-T01）。
//
// - F4（formal/f4_domestic_combat.qnt・formal/witnesses/f4_witnesses.qnt）: TLC 全探索4・TLC 負例11・Witness 8（深い Witness はガイド付き step）（全探索を目的別に分ける ADR-M4a-01）
//   （ADR-M3-01 と同じく BFS（foldl）を含むので Apalache の有界 SMT 検査は対象外。Apalache は型検査と TLA+ 変換だけに使う）
// TLC はすべて scripts/formal-checks.mjs の executeCheck（quint compile --target=tlaplus → Apalache サーバーへ SIGTERM・close 待ち →
// Apalache JVM の不在確認 → tlc2.TLC の直接起動）で1本ずつ直列に実行する。Witness は -workers 1（決定的な最短反例）で探し、
// artifacts/m4a-witnesses と固定フィクスチャ tests/mbt/fixtures/m4a-witnesses を同期する。
import { checkF4WitnessText } from "./f4-domestic-witness.mjs"
import { tlcCheck, witnessCheck } from "./formal-checks.mjs"
import { convertF4TlcTraceToItf } from "./tlc-trace-to-itf.mjs"

export const F4 = "formal/f4_domestic_combat.qnt"
export const F4W = "formal/witnesses/f4_witnesses.qnt"
/** F4 の Witness を同期する固定フィクスチャ（リポジトリ根からの相対パス）。 */
export const F4_FIXTURES = "tests/mbt/fixtures/m4a-witnesses"
/** F4 の Witness ITF の出力先。 */
export const F4_WITNESS_DIR = "artifacts/m4a-witnesses"

const baseWitness = witnessCheck(/** @type {any} */ ("F4"), "f4", F4W, convertF4TlcTraceToItf, checkF4WitnessText, 1, F4_FIXTURES)
/**
 * formal-checks.mjs の witnessCheck は M3 の出力先を使うので、出力先を M4a 用に置き換え、ガイド付き step（formal/witnesses/f4_witnesses.qnt、
 * ADR-M4a-01）を付ける。 @param {string} name @param {string} main @param {string} invariant @param {string} [step]
 */
const f4Witness = (name, main, invariant, step) => {
  const check = baseWitness(name, main, invariant)
  const w = /** @type {import("./formal-checks.mjs").WitnessSpec} */ (check.witness)
  return { ...check, witness: { ...w, path: `${F4_WITNESS_DIR}/${name}.itf.json`, ...(step === undefined ? {} : { step }) } }
}

/** @param {string} main @param {string} step @param {string[]} invariants @param {string[]} [temporal] */
const neg = (main, step, invariants, temporal = []) => ({ file: F4, main, step, invariants, temporal })

/** @type {import("./formal-checks.mjs").Check[]} */
export const M4A_CHECKS = [
  tlcCheck(/** @type {any} */ ("F4"), "f4-tlc-main", "1T・全6部隊・徴兵・会心: P4-01〜P4-12（allInvariants）＋時相 propF4Transitions", "pass",
    { file: F4, main: "f4_main", invariants: ["allInvariants"], temporal: ["propF4Transitions"] }),
  tlcCheck(/** @type {any} */ ("F4"), "f4-tlc-two-turns", "2T・A1/B1・会心: allInvariants＋時相 propF4Transitions", "pass",
    { file: F4, main: "f4_two_turns", invariants: ["allInvariants"], temporal: ["propF4Transitions"] }),
  tlcCheck(/** @type {any} */ ("F4"), "f4-tlc-recruit", "2T・A1/A2・A の徴兵: allInvariants＋時相 propF4Transitions", "pass",
    { file: F4, main: "f4_recruit", invariants: ["allInvariants"], temporal: ["propF4Transitions"] }),
  tlcCheck(/** @type {any} */ ("F4"), "f4-tlc-ten-turns", "allInvariants（要約なしで有効な部分）＋時相 propF4Transitions・propF4_P12_EventuallyFinished（weakFair）", "pass",
    { file: F4, main: "f4_ten_turns", invariants: ["allInvariants"], temporal: ["propF4Transitions", "propF4_P12_EventuallyFinished"] }),
  tlcCheck(/** @type {any} */ ("F4"), "f4-tlc-neg-build-after-move-p07", "invF4_P07（stepBuildAfterMove: 移動後建設 D-08 違反）", "violation",
    neg("f4_main", "stepBuildAfterMove", ["invF4_P07_Facilities"])),
  tlcCheck(/** @type {any} */ ("F4"), "f4-tlc-neg-build-after-move-temporal", "時相 propF4Transitions（stepBuildAfterMove: 移動後建設 D-08 違反）", "violation",
    neg("f4_main", "stepBuildAfterMove", [], ["propF4Transitions"])),
  tlcCheck(/** @type {any} */ ("F4"), "f4-tlc-neg-keep-defense-temporal", "時相 propF4Transitions（stepKeepDefenseOnCapture: 占領後も防衛施設が残る M4a-04 違反）", "violation",
    neg("f4_two_turns", "stepKeepDefenseOnCapture", [], ["propF4Transitions"])),
  tlcCheck(/** @type {any} */ ("F4"), "f4-tlc-neg-double-ruins-p10", "invF4_P10（stepDoubleRuins: 遺跡の探索ボーナス再発動 M4a-07 違反）", "violation",
    neg("f4_two_turns", "stepDoubleRuins", ["invF4_P10_TerrainAndRuins"])),
  tlcCheck(/** @type {any} */ ("F4"), "f4-tlc-neg-recruit-acts-p02", "invF4_P02（stepRecruitActsSameTurn: 徴兵した手番に行動 D-09 違反）", "violation",
    neg("f4_main", "stepRecruitActsSameTurn", ["invF4_P02_SlotsAndMp"])),
  tlcCheck(/** @type {any} */ ("F4"), "f4-tlc-neg-recruit-acts-temporal", "時相 propF4Transitions（stepRecruitActsSameTurn: 徴兵した部隊が同じ手番に移動 D-09 違反）", "violation",
    neg("f4_recruit", "stepRecruitActsSameTurn", [], ["propF4Transitions"])),
  tlcCheck(/** @type {any} */ ("F4"), "f4-tlc-neg-slots-follow-temporal", "時相 propF4Transitions（stepSlotsFollowTreasury: 手番中に行動枠の上限が変わる D-05 違反）", "violation",
    neg("f4_main", "stepSlotsFollowTreasury", [], ["propF4Transitions"])),
  tlcCheck(/** @type {any} */ ("F4"), "f4-tlc-neg-crit-counter-p08", "invF4_P08（stepCritOnCounter: 反撃にクリティカル M4a-02 違反）", "violation",
    neg("f4_main", "stepCritOnCounter", ["invF4_P08_HpAndCombat"])),
  tlcCheck(/** @type {any} */ ("F4"), "f4-tlc-neg-survive-counter-p08", "invF4_P08（stepSurviveLethalCounter: 致死反撃でも攻撃側が HP1 で残る M4a-A01-S03）", "violation",
    neg("f4_two_turns", "stepSurviveLethalCounter", ["invF4_P08_HpAndCombat"])),
  tlcCheck(/** @type {any} */ ("F4"), "f4-tlc-neg-thaw-p11", "invF4_P11（stepThawFinished: 決着後状態変更）", "violation",
    neg("f4_main", "stepThawFinished", ["invF4_P11_FinishedFrozen"])),
  tlcCheck(/** @type {any} */ ("F4"), "f4-tlc-neg-stall-p12", "時相 P4-12（stepStallAtLimit: 10T で終わらない）", "violation",
    neg("f4_ten_turns", "stepStallAtLimit", [], ["propF4_P12_EventuallyFinishedStall"])),
  f4Witness("W4-01", "f4_witnesses_main", "not_W4_01_terrainBuffs", "stepW01"),
  f4Witness("W4-02", "f4_witnesses_facility", "not_W4_02_defenseClampAndCaptureDestroy", "stepW02"),
  f4Witness("W4-03", "f4_witnesses_main", "not_W4_03_stackedFacilityProduction", "stepW03"),
  f4Witness("W4-04", "f4_witnesses_main", "not_W4_04_recruitThenActNextTurn", "stepW04"),
  f4Witness("W4-05", "f4_witnesses_main", "not_W4_05_recruitMisfire"),
  f4Witness("W4-06", "f4_witnesses_main", "not_W4_06_slotBonusFixedInTurn", "stepW06"),
  f4Witness("W4-07", "f4_witnesses_main", "not_W4_07_resourceAndRuinsOnce", "stepW07"),
  f4Witness("W4-08", "f4_witnesses_crit", "not_W4_08_critFirstStrikeOnly"),
]
