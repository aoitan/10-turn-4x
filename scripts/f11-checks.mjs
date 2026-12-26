// M16 F11 形式検証スイート（scripts/run-f11-quint-suite.mjs）の共有定義:
// 検査一覧・TLC JSON → ITF 変換器・Witness の独立チェッカー。
import { parseStrictItfJson } from "./itf-strict.mjs"
import { tlcCheck, witnessCheck } from "./formal-checks.mjs"
import { structuralToItf } from "./f9-checks.mjs"

export const F11 = "formal/f11_war_prep_and_abilities.qnt"
export const F11W = "formal/witnesses/f11_witnesses.qnt"
export const F11_FIXTURES = "tests/mbt/fixtures/f11-witnesses"
export const F11_WITNESS_DIR = "artifacts/f11-witnesses"

export const F11_MACHINE_VARS = Object.freeze({
  f11_war_prep_machine: [
    "turn", "stepCount", "active", "actedA", "actedB", "layout",
    "hpA", "hpB", "warPrepA", "warPrepB",
    "forestBreakerA", "targetForest", "ruinsGrantCount", "lastAction",
    "lastHeal", "lastWarPrepGranted", "lastFirstDamage", "lastCounterDamage",
    "lastWarPrepUsed", "lastAtkWarPrepBefore", "lastDefWarPrepBefore",
  ],
  f11_fog_machine: ["finished", "w1", "w2", "w3", "obs1", "obs2", "obs3", "stepPhase"],
})

/** @param {keyof typeof F11_MACHINE_VARS} machine */
export const f11Converter = (machine) => {
  const names = [...F11_MACHINE_VARS[machine]]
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
export const F11_WITNESS_TARGETS = {
  "W11-01": {
    describe: "満タン遺跡報酬を別の手番終了で2回獲得しても戦支度非累積（上限1）かつ手番交代を跨いで保持",
    target: (s) =>
      s.lastAction === "EndTurnB" && s.active === "A" && s.turn === 3 && s.warPrepA === 1 && s.ruinsGrantCount >= 2,
  },
  "W11-02": {
    describe: "森裂き＋戦支度+1で森の敵へ4ダメージ一撃撃破・戦支度消費",
    target: (s) =>
      s.lastAction === "MeleeA" &&
      s.forestBreakerA &&
      s.targetForest &&
      s.lastWarPrepUsed === 1 &&
      s.lastFirstDamage === 4 &&
      s.hpB === 0 &&
      s.warPrepA === 0,
  },
  "W11-03": {
    describe: "戦支度持ち防御側の反撃では戦支度が発動も消費もしない",
    target: (s) =>
      s.lastAction === "MeleeA" &&
      s.targetForest &&
      !s.forestBreakerA &&
      s.lastWarPrepUsed === 0 &&
      s.hpB === 2 &&
      s.lastCounterDamage === 3 &&
      s.warPrepB === 1,
  },
  "W11-04": {
    describe: "長距離攻撃でも戦支度が発動・消費される（反撃なし）",
    target: (s) =>
      s.lastAction === "RangedA" && s.layout === "range2" && s.lastWarPrepUsed === 1 && s.warPrepA === 0 && s.lastCounterDamage === 0,
  },
  "W11-05": {
    describe: "視界内敵の戦支度が進行中非干渉・決着後に真値開示・forest_breaker 有無で予測先制が1異なる",
    target: (s) =>
      s.stepPhase === "FinishedReveal" &&
      s.w1.bVisible &&
      s.w1.aForestBreaker &&
      s.w1.targetForest &&
      s.w1.bWarPrep !== s.w2.bWarPrep &&
      s.obs1.enemyWarPrepShown !== s.obs2.enemyWarPrepShown &&
      s.obs1.predictedFirstDmgByA === s.obs3.predictedFirstDmgByA + 1,
  },
}

/** @param {string} name @param {string} text */
export function checkF11WitnessText(name, text) {
  const spec = F11_WITNESS_TARGETS[name]
  if (spec === undefined) throw new Error(`未知の F11 Witness: ${name}`)
  const trace = parseStrictItfJson(text, name)
  const states = trace.states.map((s) => localState(/** @type {Record<string, unknown>} */ (s)))
  if (states.length < 2) throw new Error(`${name}: 状態数が ${states.length} 個（遷移なし）`)
  const last = states.at(-1)
  if (!spec.target(last)) throw new Error(`${name}: 最終状態が目標（${spec.describe}）を満たしません`)
  if (states.slice(0, -1).some((s) => spec.target(s))) throw new Error(`${name}: 目標が最終状態より前に成立しています`)
  return `${states.length - 1}ステップ（状態 ${states.length}）・${spec.describe}`
}

const FAMILY = /** @type {any} */ ("F11")
/** @param {string} id @param {string} property @param {string} main */
const pass = (id, property, main) => tlcCheck(FAMILY, id, property, "pass", { file: F11, main, invariants: ["allInvariants"], temporal: [] })

/** @type {Record<string, { main: string, machine: keyof typeof F11_MACHINE_VARS }>} */
export const F11_WITNESS_MAINS = {
  "W11-01": { main: "f11_witnesses_war_prep", machine: "f11_war_prep_machine" },
  "W11-02": { main: "f11_witnesses_war_prep", machine: "f11_war_prep_machine" },
  "W11-03": { main: "f11_witnesses_war_prep", machine: "f11_war_prep_machine" },
  "W11-04": { main: "f11_witnesses_war_prep", machine: "f11_war_prep_machine" },
  "W11-05": { main: "f11_witnesses_fog", machine: "f11_fog_machine" },
}

/** @param {string} name */
const f11Witness = (name) => {
  const { main, machine } = /** @type {{ main: string, machine: keyof typeof F11_MACHINE_VARS }} */ (F11_WITNESS_MAINS[name])
  const invariant = `not_${name.replace("-", "_")}`
  const check = witnessCheck(FAMILY, "f11", F11W, f11Converter(machine), checkF11WitnessText, 1, F11_FIXTURES)(name, main, invariant)
  const w = /** @type {import("./formal-checks.mjs").WitnessSpec} */ (check.witness)
  return { ...check, witness: { ...w, path: `${F11_WITNESS_DIR}/${name}.itf.json` } }
}

export const F11_TLC_MAINS = Object.freeze([
  ["f11-tlc-war-prep", "f11_war_prep_machine", "戦支度の状態遷移（回復/戦支度排他・非累積・自発攻撃消費・防御反撃非消費・ターン跨ぎ・forest_breaker合成・手番と1手番1攻撃・撃破終端）"],
  ["f11-tlc-fog", "f11_fog_machine", "戦支度と装備能力の霧非干渉（進行中秘匿・敵部隊可視性と戦支度表示の分離・非視界攻撃元のキー欠落・遺跡イベント本人限定・公開能力の予測差・決着後開示）"],
])

/** @type {import("./formal-checks.mjs").Check[]} */
export const F11_CHECKS = [
  ...F11_TLC_MAINS.map(([id, main, property]) => pass(/** @type {string} */ (id), `${property}（allInvariants）`, /** @type {string} */ (main))),
  ...Object.keys(F11_WITNESS_MAINS).map(f11Witness),
]
