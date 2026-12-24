// M15 F10 形式検証スイート（scripts/run-f10-quint-suite.mjs）の共有定義:
// 検査一覧・TLC JSON → ITF 変換器・Witness の独立チェッカー。
import { parseStrictItfJson } from "./itf-strict.mjs"
import { tlcCheck, witnessCheck } from "./formal-checks.mjs"
import { structuralToItf } from "./f9-checks.mjs"

export const F10 = "formal/f10_objectives.qnt"
export const F10W = "formal/witnesses/f10_witnesses.qnt"
export const F10_FIXTURES = "tests/mbt/fixtures/f10-witnesses"
export const F10_WITNESS_DIR = "artifacts/f10-witnesses"

export const F10_MACHINE_VARS = Object.freeze({
  f10_choice_machine: [
    "turn", "active", "phase", "slots", "pendingPlayer", "cand0", "cand1",
    "drawnA", "drawnB", "chosenA", "discardedA", "chosenB", "discardedB",
    "drawCountA", "drawCountB", "lastAction", "lastRejected",
  ],
  f10_fog_machine: ["finished", "w1", "w2", "obs1", "obs2", "stepPhase"],
  f10_vp_tiebreak_machine: [
    "stage", "baseVpA", "baseVpB", "timingA", "condA", "condB", "onceReachedA",
    "completedA", "completedB", "objVpA", "objVpB", "totalVpA", "totalVpB", "winner",
  ],
})

/** @param {keyof typeof F10_MACHINE_VARS} machine */
export const f10Converter = (machine) => {
  const names = [...F10_MACHINE_VARS[machine]]
  return (/** @type {unknown} */ raw) => {
    const root = /** @type {any} */ (raw)
    const rawVars = Array.isArray(root?.vars) ? root.vars : []
    if (JSON.stringify([...rawVars].sort()) !== JSON.stringify([...names].sort())) {
      throw new Error(`${machine} の変数が一致しません: ${JSON.stringify(rawVars)}（期待 ${JSON.stringify(names)}）`)
    }
    const states = root?.counterexample?.state
    if (!Array.isArray(states) || states.length === 0) throw new Error("TLC トレースに状態がありません")
    return {
      "#meta": {
        format: "ITF",
        "format-description": "https://apalache-mc.org/docs/adr/015adr-trace.html",
        description: "Converted from TLC counterexample trace",
      },
      vars: names,
      states: states.map((/** @type {unknown} */ entry, /** @type {number} */ idx) => {
        if (!Array.isArray(entry) || entry.length !== 2) throw new Error(`counterexample.state[${idx}] が [番号, 状態] ではありません`)
        const obj = /** @type {Record<string, unknown>} */ (entry[1])
        /** @type {Record<string, unknown>} */
        const out = { "#meta": { index: idx } }
        for (const n of names) {
          if (!(n in obj)) throw new Error(`状態${idx} に変数 ${n} がありません`)
          out[n] = structuralToItf(obj[n], `state[${idx}].${n}`)
        }
        return out
      }),
    }
  }
}

/** @param {unknown} v @returns {any} */
function plain(v) {
  if (Array.isArray(v)) return v.map(plain)
  if (v !== null && typeof v === "object") {
    const obj = /** @type {Record<string, unknown>} */ (v)
    if (Object.keys(obj).length === 1 && "#bigint" in obj) return Number(obj["#bigint"])
    return Object.fromEntries(Object.entries(obj).map(([k, x]) => [k, plain(x)]))
  }
  return v
}

/** @param {Record<string, unknown>} state */
const localState = (state) =>
  Object.fromEntries(Object.entries(state).filter(([k]) => k !== "#meta").map(([k, v]) => [k, plain(v)]))

/** @type {Record<string, { describe: string, target: (s: any) => boolean }>} */
export const F10_WITNESS_TARGETS = {
  "W10-01": {
    describe: "A・B ともに T3 で独立抽選し同一お題を選び捨て札を持つ",
    target: (s) => s.drawnA && s.drawnB && s.chosenA !== "" && s.chosenA === s.chosenB && s.discardedA !== s.chosenA && s.discardedB !== s.chosenB,
  },
  "W10-02": {
    describe: "決着時に chosen 同一・discarded 相異の2世界で観測完全一致かつ捨て札非公開",
    target: (s) =>
      s.stepPhase === "FinishedSameChosenDiffDiscard" &&
      s.obs1.opponentShown &&
      JSON.stringify(s.obs1) === JSON.stringify(s.obs2) &&
      s.w1.bDiscarded !== s.w2.bDiscarded &&
      s.obs1.opponentDiscarded === "" &&
      s.obs2.opponentDiscarded === "",
  },
  "W10-03": {
    describe: "once 型お題が途中達成後に条件崩壊しても達成維持",
    target: (s) => s.stage === "ConditionDropped" && s.timingA === "once" && !s.condA && s.completedA && s.objVpA === 12,
  },
  "W10-04": {
    describe: "基礎 VP 劣勢の A がお題達成 VP(+12) でタイブレーク逆転勝利",
    target: (s) => s.stage === "Resolved" && s.baseVpA < s.baseVpB && s.completedA && !s.completedB && s.totalVpA > s.totalVpB && s.winner === "WinnerA",
  },
}

/** @param {string} name @param {string} text */
export function checkF10WitnessText(name, text) {
  const spec = F10_WITNESS_TARGETS[name]
  if (spec === undefined) throw new Error(`未知の F10 Witness: ${name}`)
  const trace = parseStrictItfJson(text, name)
  const states = trace.states.map((s) => localState(/** @type {Record<string, unknown>} */ (s)))
  if (states.length < 2) throw new Error(`${name}: 状態数が ${states.length} 個（遷移なし）`)
  const last = states.at(-1)
  if (!spec.target(last)) throw new Error(`${name}: 最終状態が目標（${spec.describe}）を満たしません`)
  if (states.slice(0, -1).some((s) => spec.target(s))) throw new Error(`${name}: 目標が最終状態より前に成立しています`)
  return `${states.length - 1}ステップ（状態 ${states.length}）・${spec.describe}`
}

const FAMILY = /** @type {any} */ ("F10")
/** @param {string} id @param {string} property @param {string} main */
const pass = (id, property, main) => tlcCheck(FAMILY, id, property, "pass", { file: F10, main, invariants: ["allInvariants"], temporal: [] })

/** @type {Record<string, { main: string, machine: keyof typeof F10_MACHINE_VARS }>} */
export const F10_WITNESS_MAINS = {
  "W10-01": { main: "f10_witnesses_choice", machine: "f10_choice_machine" },
  "W10-02": { main: "f10_witnesses_fog", machine: "f10_fog_machine" },
  "W10-03": { main: "f10_witnesses_vp", machine: "f10_vp_tiebreak_machine" },
  "W10-04": { main: "f10_witnesses_vp", machine: "f10_vp_tiebreak_machine" },
}

/** @param {string} name */
const f10Witness = (name) => {
  const { main, machine } = /** @type {{ main: string, machine: keyof typeof F10_MACHINE_VARS }} */ (F10_WITNESS_MAINS[name])
  const invariant = `not_${name.replace("-", "_")}`
  const check = witnessCheck(FAMILY, "f10", F10W, f10Converter(machine), checkF10WitnessText, 1, F10_FIXTURES)(name, main, invariant)
  const w = /** @type {import("./formal-checks.mjs").WitnessSpec} */ (check.witness)
  return { ...check, witness: { ...w, path: `${F10_WITNESS_DIR}/${name}.itf.json` } }
}

export const F10_TLC_MAINS = Object.freeze([
  ["f10-tlc-choice", "f10_choice_machine", "T3 お題選択（独立抽選・行動枠0消費・1回限定・不正 index 拒否・候補相異）"],
  ["f10-tlc-fog", "f10_fog_machine", "お題の霧非干渉（進行中非公開・決着後も捨て札非公開）"],
  ["f10-tlc-vp-tiebreak", "f10_vp_tiebreak_machine", "お題の手番末評価（once 維持 / atGameEnd 決着判定・VP 加算・同時達成タイブレーク）"],
])

/** @type {import("./formal-checks.mjs").Check[]} */
export const F10_CHECKS = [
  ...F10_TLC_MAINS.map(([id, main, property]) => pass(/** @type {string} */ (id), `${property}（allInvariants）`, /** @type {string} */ (main))),
  ...Object.keys(F10_WITNESS_MAINS).map(f10Witness),
]
