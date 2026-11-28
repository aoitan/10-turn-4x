// M3 統合形式スイート（scripts/run-m3-quint-suite.mjs）の検査一覧50件（M3-T03・M3-A01-S01）。
//
// - F1（formal/f1_turn_movement.qnt・formal/witnesses/f1_turn_witnesses.qnt）: TLC 全探索2・TLC 負例3・Apalache 有界1（--max-steps=2）・Witness 8
// - F2（formal/f2_road_supply.qnt・formal/witnesses/f2_witnesses.qnt）: TLC 全探索2・TLC 負例3・Witness 4
//   TLC 全探索の P-05 は冪集合カット版 invP05_SupplyMatchesClosure だけを検査する。距離 witness 版 invP05_SupplyClosureNoPowerset を
//   併せて検査すると sea が 2時間26分かかった（M3-T01a 実測）ため。両方を検査するのは scripts/run-f2-checks.mjs。
// - F3（formal/f3_economy_turn.qnt・formal/witnesses/f3_witnesses.qnt）: TLC 全探索2・TLC 負例3・Apalache 有界1（--max-steps=3）・Witness 6
// - F0（formal/f0_mvp_integrated.qnt・formal/witnesses/f0_witnesses.qnt）: TLC 全探索2・TLC 負例5・Witness 8（Apalache 有界 SMT は対象外）
// TLC はすべて quint compile --target=tlaplus（q_inv・q_temporalProps 付き）→ Apalache サーバーの終了待ち → tlc2.TLC の直接起動で実行する
// （quint verify --backend=tlc は使わない。scripts/formal-jvm.mjs）。
import { checkF0WitnessText } from "./f0-mvp-witness.mjs"
import { checkTurnWitnessText } from "./f1-turn-witness.mjs"
import { checkSupplyWitnessText } from "./f2-supply-witness.mjs"
import { checkEconomyWitnessText } from "./f3-economy-witness.mjs"
import { apalacheCheck, tlcCheck, witnessCheck } from "./formal-checks.mjs"
import { convertF0TlcTraceToItf, convertF2TlcTraceToItf, convertF3TlcTraceToItf, convertTlcTraceToItf } from "./tlc-trace-to-itf.mjs"

export const F1 = "formal/f1_turn_movement.qnt"
export const F1W = "formal/witnesses/f1_turn_witnesses.qnt"
export const F2 = "formal/f2_road_supply.qnt"
export const F2W = "formal/witnesses/f2_witnesses.qnt"
export const F3 = "formal/f3_economy_turn.qnt"
export const F3W = "formal/witnesses/f3_witnesses.qnt"
export const F0 = "formal/f0_mvp_integrated.qnt"
export const F0W = "formal/witnesses/f0_witnesses.qnt"
/** F0 の Witness を同期する固定フィクスチャ（リポジトリ根からの相対パス）。 */
export const F0_FIXTURES = "tests/mbt/fixtures/m3-witnesses"

export const F1_INVARIANTS = [
  "invP01_NoStacking", "invP02_SlotAndMpBounds", "invP03_OwnerOnlyUpdatedAtTurnEnd", "invP05_EmptyCapitalPassDoesNotWin",
  "invP06_NoRevisitWithinTurn", "invP07_TrafficAndRoadConsistency", "invP10_SeaImpassableAndUnowned", "invP11_FinishedIsFrozen",
  "invWinnerMatchesCapitals", "invHpRange", "invTrafficNonNegative", "invUnitStandsOnOwnLand",
]
export const F2_INVARIANTS = ["invP04_RoadMatchesEntryHistory", "invP05_SupplyMatchesClosure", "invP10_SeaUnownedAndRoutes", "invUnitsConsistent"]
export const F3_INVARIANTS = [
  "invP06_FirstArrivalAtMostOncePerTurn", "invP07_LedgerMatchesTreasury", "invP11_FrozenAfterFinish", "invP12_TurnBounded", "invUnitsAndTilesConsistent",
]
export const F3_TEMPORAL = ["propP12_EventuallyFinished", "propP11P12_Transitions"]

const f1Witness = witnessCheck("F1", "f1", F1W, convertTlcTraceToItf, checkTurnWitnessText, 2, undefined)
export const f2Witness = witnessCheck("F2", "f2", F2W, convertF2TlcTraceToItf, checkSupplyWitnessText, 4, undefined)
export const f3Witness = witnessCheck("F3", "f3", F3W, convertF3TlcTraceToItf, checkEconomyWitnessText, 4, undefined)
const f0Witness = witnessCheck("F0", "f0", F0W, convertF0TlcTraceToItf, checkF0WitnessText, 1, F0_FIXTURES)

/** @param {string} main @param {string} step @param {string[]} invariants @param {string[]} [temporal] */
const neg = (main, step, invariants, temporal = []) => ({ main, step, invariants, temporal })

/** F2 の TLC 負例3件（run-f2-checks.mjs と共有）。 */
export const F2_NEGATIVE_CHECKS = [
  tlcCheck("F2", "f2-tlc-neg-reset-road-p04", "invP04（stepResetRoadOnCapture）", "violation", { file: F2, ...neg("f2_road_supply_land", "stepResetRoadOnCapture", ["invP04_RoadMatchesEntryHistory"]) }),
  tlcCheck("F2", "f2-tlc-neg-ignore-blockade-p05", "invP05（stepIgnoreEnemyBlockade）", "violation", { file: F2, ...neg("f2_road_supply_land", "stepIgnoreEnemyBlockade", ["invP05_SupplyMatchesClosure"]) }),
  tlcCheck("F2", "f2-tlc-neg-capture-sea-p10", "invP10（stepCaptureSeaTile）", "violation", { file: F2, ...neg("f2_road_supply_sea", "stepCaptureSeaTile", ["invP10_SeaUnownedAndRoutes"]) }),
]
/** F2 の Witness 4件。 */
export const F2_WITNESS_CHECKS = [
  f2Witness("W2-01", "f2_witnesses_land", "not_W2_01_neutralRoadConnects"),
  f2Witness("W2-02", "f2_witnesses_land", "not_W2_02_cutToEnclave"),
  f2Witness("W2-03", "f2_witnesses_land", "not_W2_03_enclaveReconnected"),
  f2Witness("W2-04", "f2_witnesses_sea", "not_W2_04_seaRouteConnects"),
]

/** F3 の全探索2件・負例3件・Apalache 1件・Witness 6件（run-f3-checks.mjs と共有）。 */
export const F3_SUITE_CHECKS = [
  tlcCheck("F3", "f3-tlc-main", `${F3_INVARIANTS.length}不変条件＋時相2本`, "pass", { file: F3, main: "f3_economy_main", invariants: F3_INVARIANTS, temporal: F3_TEMPORAL }),
  tlcCheck("F3", "f3-tlc-ten-turns", `${F3_INVARIANTS.length}不変条件＋時相2本`, "pass", { file: F3, main: "f3_economy_ten_turns", invariants: F3_INVARIANTS, temporal: F3_TEMPORAL }),
  tlcCheck("F3", "f3-tlc-neg-double-harvest-p06-p07", "P-06・P-07（stepDoubleHarvestInSameTurn）", "violation",
    { file: F3, ...neg("f3_economy_main", "stepDoubleHarvestInSameTurn", ["invP06_FirstArrivalAtMostOncePerTurn", "invP07_LedgerMatchesTreasury"]) }),
  tlcCheck("F3", "f3-tlc-neg-thaw-p11", "P-11（stepThawEconomicAfterFinish）", "violation", { file: F3, ...neg("f3_economy_main", "stepThawEconomicAfterFinish", ["invP11_FrozenAfterFinish"]) }),
  tlcCheck("F3", "f3-tlc-neg-stall-p12", "時相 P-12（stepStallBeforeMaxTurns）", "violation",
    { file: F3, ...neg("f3_economy_ten_turns", "stepStallBeforeMaxTurns", [], ["propP12_EventuallyFinishedStall"]) }),
  apalacheCheck("F3", "f3-apalache-main", "allInvariants（--max-steps=3）", ["verify", F3, "--main=f3_economy_main", "--backend=apalache", "--max-steps=3", "--invariant=allInvariants"]),
  f3Witness("W3-01", "f3_witnesses_main", "not_W3_01_sameTurnRecaptureNoHarvest"),
  f3Witness("W3-02", "f3_witnesses_main", "not_W3_02_mixedSettlement"),
  f3Witness("W3-03", "f3_witnesses_main", "not_W3_03_healConnectedNotEnclave"),
  f3Witness("W3-04", "f3_witnesses_main", "not_W3_04_economicVictory"),
  f3Witness("W3-05", "f3_witnesses_main", "not_W3_05_simultaneousEconomicDraw"),
  f3Witness("W3-06", "f3_witnesses_ten", "not_W3_06_turnLimitVpDecision"),
]

/** @type {import("./formal-checks.mjs").Check[]} */
export const M3_CHECKS = [
  // ===== F1（v0.3 逐次ターン・移動・戦闘） =====
  tlcCheck("F1", "f1-tlc-main", `${F1_INVARIANTS.length}不変条件＋時相 propTurnTransitions`, "pass",
    { file: F1, main: "f1_turn_movement", invariants: F1_INVARIANTS, temporal: ["propTurnTransitions"] }),
  tlcCheck("F1", "f1-tlc-ten-turns", `${F1_INVARIANTS.length}不変条件＋時相 propTurnTransitions（Option A+B）`, "pass",
    { file: F1, main: "f1_turn_ten_turns", invariants: F1_INVARIANTS, temporal: ["propTurnTransitions"] }),
  tlcCheck("F1", "f1-tlc-neg-capture-p03", "invP03（stepCaptureOnMove）", "violation", { file: F1, ...neg("f1_turn_movement", "stepCaptureOnMove", ["invP03_OwnerOnlyUpdatedAtTurnEnd"]) }),
  tlcCheck("F1", "f1-tlc-neg-revisit-p06", "invP06（stepRevisit）", "violation", { file: F1, ...neg("f1_turn_movement", "stepRevisit", ["invP06_NoRevisitWithinTurn"]) }),
  tlcCheck("F1", "f1-tlc-neg-thaw-p11", "invP11（stepThawFinished）", "violation", { file: F1, ...neg("f1_turn_movement", "stepThawFinished", ["invP11_FinishedIsFrozen"]) }),
  apalacheCheck("F1", "f1-apalache-main", `${F1_INVARIANTS.length}不変条件（--max-steps=2）`,
    ["verify", F1, "--main=f1_turn_movement", "--backend=apalache", "--max-steps=2", "--invariants", ...F1_INVARIANTS]),
  f1Witness("W-01", "f1_turn_witnesses", "not_W01_step1StopCapture"),
  f1Witness("W-02", "f1_turn_witnesses", "not_W02_twoStepPassNonCapture"),
  f1Witness("W-03", "f1_turn_witnesses", "not_W03_twoUnitsSameTurn"),
  f1Witness("W-04", "f1_turn_witnesses", "not_W04_step1ThenAttackFailStaysOnMid"),
  f1Witness("W-05", "f1_turn_witnesses", "not_W05_attackKillAdvance"),
  f1Witness("W-06", "f1_turn_witnesses", "not_W06_emptyCapitalPassNonWin"),
  f1Witness("W-07", "f1_turn_witnesses", "not_W07_capitalFallFrozen"),
  f1Witness("W-08", "f1_turn_witnesses", "not_W08_roadBuilt"),

  // ===== F2（道路・補給接続） =====
  tlcCheck("F2", "f2-tlc-land", `${F2_INVARIANTS.join("、")}（P-05 は冪集合カット版）`, "pass", { file: F2, main: "f2_road_supply_land", invariants: F2_INVARIANTS, temporal: [] }),
  tlcCheck("F2", "f2-tlc-sea", `${F2_INVARIANTS.join("、")}（P-05 は冪集合カット版）`, "pass", { file: F2, main: "f2_road_supply_sea", invariants: F2_INVARIANTS, temporal: [] }),
  ...F2_NEGATIVE_CHECKS,
  ...F2_WITNESS_CHECKS,

  // ===== F3（経済・自動回復・経済勝利・10T VP） =====
  ...F3_SUITE_CHECKS,

  // ===== F0（F1+F2+F3 統合、BOARD_2X4_HEX） =====
  tlcCheck("F0", "f0-tlc-main", "P-01〜P-12 の12不変条件＋時相 propF0Transitions", "pass",
    { file: F0, main: "f0_mvp_main", invariants: ["allInvariants"], temporal: ["propF0Transitions"] }),
  tlcCheck("F0", "f0-tlc-ten-turns", "allInvariants（写しなしで有効な部分）＋時相 propF0Transitions（生の前後状態で精算・収穫を照合）・propF0_P12_EventuallyFinished（weakFair）", "pass",
    { file: F0, main: "f0_mvp_ten_turns", invariants: ["allInvariants"], temporal: ["propF0Transitions", "propF0_P12_EventuallyFinished"] }),
  tlcCheck("F0", "f0-tlc-neg-capture-on-move-p03", "invF0_P03（stepCaptureOnMove: 即時領有）", "violation", { file: F0, ...neg("f0_mvp_main", "stepCaptureOnMove", ["invF0_P03_OwnerOnlyAtTurnEnd"]) }),
  tlcCheck("F0", "f0-tlc-neg-double-harvest-p06-p07", "invF0_P06・invF0_P07（stepDoubleHarvest: 同ターン再収穫）", "violation",
    { file: F0, ...neg("f0_mvp_main", "stepDoubleHarvest", ["invF0_P06_FirstArrivalOnce", "invF0_P07_LedgerMatchesTreasury"]) }),
  tlcCheck("F0", "f0-tlc-neg-thaw-p11", "invF0_P11（stepThawFinished: 決着後状態変更）", "violation", { file: F0, ...neg("f0_mvp_main", "stepThawFinished", ["invF0_P11_FinishedFrozen"]) }),
  tlcCheck("F0", "f0-tlc-neg-ignore-blockade-p05", "invF0_P05（stepIgnoreBlockade: 敵遮断の無視）", "violation", { file: F0, ...neg("f0_mvp_main", "stepIgnoreBlockade", ["invF0_P05_SupplyClosure"]) }),
  tlcCheck("F0", "f0-tlc-neg-stall-p12", "時相 P-12（stepStallAtLimit: 10T で終わらない）", "violation",
    { file: F0, ...neg("f0_mvp_ten_turns", "stepStallAtLimit", [], ["propF0_P12_EventuallyFinishedStall"]) }),
  f0Witness("W0-01", "f0_witnesses_main", "not_W0_01_oneStepCaptureFirstArrivalConnected"),
  f0Witness("W0-02", "f0_witnesses_main", "not_W0_02_neutralRoadConnects"),
  f0Witness("W0-03", "f0_witnesses_main", "not_W0_03_cutEnclaveThenReconnect"),
  f0Witness("W0-04", "f0_witnesses_main", "not_W0_04_sameTurnRecaptureNoHarvest"),
  f0Witness("W0-05", "f0_witnesses_main", "not_W0_05_killEnterThenHeal"),
  f0Witness("W0-06", "f0_witnesses_main", "not_W0_06_economicVictory"),
  f0Witness("W0-07", "f0_witnesses_main", "not_W0_07_capitalFallFrozen"),
  f0Witness("W0-08", "f0_witnesses_ten", "not_W0_08_turnLimitVpDecision"),
]
