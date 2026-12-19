// M14-WP2 F9 形式検証スイート（scripts/run-m14-f9-quint-suite.mjs）と変異テスト（scripts/m14-f9-mutations.mjs）が共有する定義:
// 検査一覧・TLC JSON → ITF 変換器・Witness の独立チェッカー。
//
// F9 の状態変数は整数・真偽値・文字列・レコード・リストだけで構成する（formal/f9_extension_effects.qnt の冒頭）。
// そのため TLC の -dumpTrace json は構造どおりに ITF（整数は #bigint、リストは配列、レコードはオブジェクト）へ損失なく戻せる。
// 集合・マップ・Variant が混ざった場合は変換器が拒否する（暗黙の解釈をしない）。
import { parseStrictItfJson } from "./itf-strict.mjs"
import { tlcCheck, witnessCheck } from "./formal-checks.mjs"
import { createTlcTraceConverter } from "./tlc-trace-to-itf.mjs"

export const F9 = "formal/f9_extension_effects.qnt"
export const F9W = "formal/witnesses/f9_witnesses.qnt"
export const F9_FIXTURES = "tests/mbt/fixtures/m14-f9-witnesses"
export const F9_WITNESS_DIR = "artifacts/m14-f9-witnesses"

/** SHA-256 を変えてはいけない凍結 20 本（F0〜F8 の formal/ 直下 11 本＋formal/witnesses/ 9 本、仕様 §5.1 ⑥）。 */
export const FROZEN_QNT_FILES = Object.freeze([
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
  "formal/f8_round_end_balance.qnt",
  "formal/witnesses/f0_witnesses.qnt",
  "formal/witnesses/f1_turn_witnesses.qnt",
  "formal/witnesses/f2_witnesses.qnt",
  "formal/witnesses/f3_witnesses.qnt",
  "formal/witnesses/f4_witnesses.qnt",
  "formal/witnesses/f5_witnesses.qnt",
  "formal/witnesses/f6_witnesses.qnt",
  "formal/witnesses/f7_witnesses.qnt",
  "formal/witnesses/f8_witnesses.qnt",
])
/** 凍結の補完モデル 4 本（tests/mbt/models/）。 */
export const FROZEN_MBT_MODELS = Object.freeze([
  "tests/mbt/models/f4_combat_mbt.qnt",
  "tests/mbt/models/f5_ranged_mbt.qnt",
  "tests/mbt/models/f6_fog_mbt.qnt",
  "tests/mbt/models/f7_ruins_choice_mbt.qnt",
])

// ===== TLC JSON → ITF（構造どおりの変換） =====

/** @param {unknown} value @param {string} where @returns {unknown} */
export function structuralToItf(value, where) {
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new Error(`${where} が安全な整数ではありません: ${value}`)
    return { "#bigint": String(value) }
  }
  if (typeof value === "string" || typeof value === "boolean") return value
  if (Array.isArray(value)) return value.map((v, i) => structuralToItf(v, `${where}[${i}]`))
  if (value !== null && typeof value === "object") {
    const obj = /** @type {Record<string, unknown>} */ (value)
    const keys = Object.keys(obj).sort()
    if (keys.length === 1 && /^[A-Z]/.test(/** @type {string} */ (keys[0]))) {
      throw new Error(`${where} が Variant に見えます（F9 の状態は Variant を持たない）: ${JSON.stringify(keys)}`)
    }
    return Object.fromEntries(keys.map((k) => [k, structuralToItf(obj[k], `${where}.${k}`)]))
  }
  throw new Error(`${where} を ITF へ変換できません: ${JSON.stringify(value)}`)
}

/** @param {string[]} names */
const varsOf = (names) => Object.fromEntries(names.map((n) => [n, structuralToItf]))

export const F9_MACHINE_VARS = Object.freeze({
  f9_compose_machine: ["mods", "ovrs", "base", "hp", "res", "total", "hpAfter", "lastAction"],
  f9_emblem_machine: ["emblems", "treasury", "science", "actorHp", "rngCalls", "poolLen", "choices", "last", "rowsSeen"],
  f9_turnend_machine: ["units", "owner", "explored", "pending", "emblems", "phase", "status", "stepEvents", "turnLog", "lastAction", "actionsAfterFinish", "finishedSnapshot"],
  f9_civ_machine: ["civ", "econ", "medieval", "techs", "scout"],
  f9_fog_machine: ["pub", "hidden1", "hidden2", "obs1", "obs2", "pred1", "pred2", "truth1", "truth2", "phase"],
})

/**
 * TLC JSON → ITF。引数つきの機械（import m(X = ...).*）は TLC 変数名が `main_machine_var` にマングルされるので既存の
 * createTlcTraceConverter を使う。引数なしの機械（import m.*）は変数名がそのまま（例: turnLog）なので、同じ厳格さ
 * （必須変数の過不足・重複の拒否）で直接変換する。
 * @param {keyof typeof F9_MACHINE_VARS} machine
 */
export const f9Converter = (machine) => {
  const names = [...F9_MACHINE_VARS[machine]]
  const mangled = createTlcTraceConverter({ machine, vars: varsOf(names) })
  return (/** @type {unknown} */ raw) => {
    const root = /** @type {any} */ (raw)
    const rawVars = Array.isArray(root?.vars) ? root.vars : []
    if (rawVars.some((/** @type {unknown} */ v) => typeof v === "string" && v.includes(`_${machine}_`))) return mangled(raw)
    if (JSON.stringify([...rawVars].sort()) !== JSON.stringify([...names].sort())) {
      throw new Error(`${machine} の変数が一致しません: ${JSON.stringify(rawVars)}（期待 ${JSON.stringify(names)}）`)
    }
    const states = root?.counterexample?.state
    if (!Array.isArray(states) || states.length === 0) throw new Error("TLC トレースに状態がありません")
    return {
      "#meta": { format: "ITF", "format-description": "https://apalache-mc.org/docs/adr/015adr-trace.html", description: "Converted from TLC counterexample trace" },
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

// ===== ITF のデコード（独立チェッカー用。TS 側とは独立に素の JS で読む） =====

/** @param {unknown} v @returns {any} */
export function plain(v) {
  if (Array.isArray(v)) return v.map(plain)
  if (v !== null && typeof v === "object") {
    const obj = /** @type {Record<string, unknown>} */ (v)
    if ("#bigint" in obj) return Number(obj["#bigint"])
    if ("#set" in obj || "#map" in obj || "#tup" in obj) throw new Error(`F9 の ITF に集合・マップ・タプルがあります: ${JSON.stringify(v).slice(0, 80)}`)
    return Object.fromEntries(Object.entries(obj).filter(([k]) => k !== "#meta").map(([k, x]) => [k, plain(x)]))
  }
  return v
}

/** ITF の状態を「:: の後ろの変数名 → 素の値」にする。 @param {Record<string, unknown>} state */
export function localState(state) {
  /** @type {Record<string, any>} */
  const out = {}
  for (const [name, value] of Object.entries(state)) {
    if (name === "#meta" || name.startsWith("mbt::")) continue
    const local = name.includes("::") ? /** @type {string} */ (name.split("::").at(-1)) : name
    out[local] = plain(value)
  }
  return out
}

// ===== Witness の独立チェッカー（目標の性質を素の JS で再確認する。空虚な PASS を防ぐ） =====

const NONE = -99
const count = (/** @type {any[]} */ xs, /** @type {(x: any) => boolean} */ p) => xs.filter(p).length
const stages = (/** @type {any[]} */ log) => log.map((e) => e.stage)
const STAGE_RANK = /** @type {Record<string, number>} */ ({ capture: 1, ruins_offer: 1, capture_heal: 1, ruins: 2, game_end: 3, production: 4, connected_heal: 5, terrain_regenerate: 6 })
const orderedStages = (/** @type {any[]} */ log) => log.every((e, i) => i === 0 || (STAGE_RANK[log[i - 1].stage] ?? 0) <= (STAGE_RANK[e.stage] ?? 0))
const containsInOrder = (/** @type {string[]} */ xs, /** @type {string[]} */ want) => {
  let k = 0
  for (const x of xs) if (x === want[k]) k++
  return k === want.length
}

/** @type {Record<string, { machine: string, target: (s: any, all: any[]) => boolean, describe: string }>} */
export const F9_WITNESS_TARGETS = {
  "W9-01": {
    machine: "f9_compose_machine",
    describe: "同一 stackKey に同じ |delta| の3発生元（符号混在・同種資源2マス）。代表は正の delta・sourceKind・sourceId の全順序で一意",
    target: (s) => {
      const k = 2
      for (let key = 0; key < k; key++) {
        const members = s.mods.map((/** @type {number} */ d, /** @type {number} */ i) => ({ d, i })).filter((/** @type {any} */ m) => m.d !== NONE && m.i % k === key)
        if (members.length < 3) continue
        const abs = new Set(members.map((/** @type {any} */ m) => Math.abs(m.d)))
        const signs = new Set(members.map((/** @type {any} */ m) => Math.sign(m.d)))
        const resource = members.filter((/** @type {any} */ m) => m.i === 2 + key || m.i === 4 + key)
        if (abs.size === 1 && !abs.has(0) && signs.size === 2 && resource.length === 2 && resource[0].d === resource[1].d) {
          return s.res[0].applied.includes(2 + key) && !s.res[0].applied.includes(4 + key)
        }
      }
      return false
    },
  },
  "W9-02": {
    machine: "f9_compose_machine",
    describe: "同種資源2マス（tile:2・tile:5 の nectar）が同じ stackKey・同値で各マス単位に産出（合計は2マス分）",
    target: (s) => s.mods[0] !== NONE && s.mods[0] > 0 && s.mods[0] === s.mods[4] && s.res[0].applied.includes(0) && s.res[1].applied.includes(4) && s.total === s.res[0].value + s.res[1].value,
  },
  "W9-03": {
    machine: "f9_compose_machine",
    describe: "L2 上書きの競合（3件、最小値が同値2件）。代表は sourceKind 優先順で一意、L1 を置換",
    target: (s) => {
      const present = s.ovrs.map((/** @type {number} */ v, /** @type {number} */ i) => ({ v, i })).filter((/** @type {any} */ o) => o.v !== NONE)
      if (present.length < 3) return false
      const min = Math.min(...present.map((/** @type {any} */ o) => o.v))
      return count(present, (o) => o.v === min) >= 2 && s.res[0].l2Value === min && s.res[0].value === Math.max(1, min) && s.res[0].ovrSuppressed.length === present.length - 1
    },
  },
  "W9-04": {
    machine: "f9_compose_machine",
    describe: "L2 上書き1件が L1 より大きい値で置換（基礎 1 → 上書き 3）",
    target: (s) => s.base[0] === 1 && s.ovrs.filter((/** @type {number} */ v) => v !== NONE).length === 1 && s.res[0].value === 3,
  },
  "W9-05": {
    machine: "f9_compose_machine",
    describe: "L4 クランプ: 戦闘ダメージの生値 <= 0 を 1 へ丸める",
    target: (s) => s.res[0].raw <= 0 && s.res[0].value === 1 && s.res[0].clampDelta === 1 - s.res[0].raw,
  },
  "W9-06": {
    machine: "f9_compose_machine",
    describe: "L4 クランプ: 回復で maxHp を超える分を切り詰める",
    target: (s) => s.hp + s.res[0].value > 4 && s.hpAfter === 4 && s.hp < 4,
  },
  "W9-07": {
    machine: "f9_emblem_machine",
    describe: "紋章3個所持で4個目（新規 ID）を選ぶと追加せず代替ボーナス（PRNG 3回・プール長5のまま）",
    target: (s) => s.last.row === 2 && s.emblems.length === 3 && s.last.fallback && s.rngCalls === 3 * s.choices && s.poolLen === 5,
  },
  "W9-08": {
    machine: "f9_emblem_machine",
    describe: "紋章0〜2個で同一 emblemId を再取得すると代替ボーナス",
    target: (s) => s.last.row === 1 && s.last.fallback && s.emblems.length < 3,
  },
  "W9-09": {
    machine: "f9_emblem_machine",
    describe: "真理値表 §4.2 の全4行に到達",
    target: (s) => s.rowsSeen.every(Boolean),
  },
  "W9-10": {
    machine: "f9_turnend_machine",
    describe: "CaptureHeal（中立地の新規領有）",
    target: (s) => s.turnLog.some((/** @type {any} */ e) => e.stage === "capture_heal" && e.prev === "N") && s.phase === "Settled",
  },
  "W9-11": {
    machine: "f9_turnend_machine",
    describe: "CaptureHeal（敵領奪取）",
    target: (s) => s.turnLog.some((/** @type {any} */ e) => e.stage === "capture_heal" && e.prev === "B") && s.phase === "Settled",
  },
  "W9-12": {
    machine: "f9_turnend_machine",
    describe: "段階順序: CaptureHeal → 遺跡選択 → ④ 生産 → ⑤ 接続回復 → ⑤ TerrainRegenerate",
    target: (s) => containsInOrder(stages(s.turnLog), ["capture_heal", "ruins", "production", "connected_heal", "terrain_regenerate"]) && orderedStages(s.turnLog),
  },
  "W9-13": {
    machine: "f9_turnend_machine",
    describe: "③ 首都陥落で即時決着し、森の接続自領にいる要回復部隊にも ④・⑤ を実行しない",
    target: (s) => s.status === "Finished" && s.phase === "GameOver" && s.units.some((/** @type {any} */ u) => u.pos === 1 && u.hp < 4) && count(s.turnLog, (e) => ["production", "connected_heal", "terrain_regenerate"].includes(e.stage)) === 0,
  },
  "W9-14": {
    machine: "f9_turnend_machine",
    describe: "複数遺跡キュー（継続局）: sortedUnitIds 昇順に2件選択し、②〜⑤ は最後の選択後に1回だけ",
    target: (s) => {
      const ruins = s.turnLog.filter((/** @type {any} */ e) => e.stage === "ruins")
      return ruins.length === 2 && ruins[0].unit < ruins[1].unit && s.phase === "Settled" && count(s.turnLog, (e) => e.stage === "production") === 1
    },
  },
  "W9-15": {
    machine: "f9_turnend_machine",
    describe: "複数遺跡キュー（首都陥落局）: 2件選択の後 ③ で即時決着し、④・⑤・TerrainRegenerate は走らない",
    target: (s) => count(s.turnLog, (e) => e.stage === "ruins") === 2 && s.phase === "GameOver" && count(s.turnLog, (e) => ["production", "connected_heal", "terrain_regenerate"].includes(e.stage)) === 0,
  },
  "W9-16": {
    machine: "f9_civ_machine",
    describe: "M9/M10 非対称: A 経済文明（経済勝利資金 -6）・B 科学文明（終端技術 -4）",
    target: (s) => s.civ[0] === "economic" && s.civ[1] === "science" && s.econ[0] === 84 && s.econ[1] === 90 && s.medieval[0] === 36 && s.medieval[1] === 32,
  },
  "W9-17": {
    machine: "f9_civ_machine",
    describe: "M9/M10 非対称: A 軍事文明（初期技術 Combat）・B 偵察文明（初回1歩の偵察視界 first_step_once）",
    target: (s) => s.civ[0] === "military" && s.civ[1] === "scout" && s.techs[0].includes("Combat") && s.techs[1].length === 0 && s.scout[1] === "first_step_once" && s.scout[0] === "standard",
  },
  "W9-18": {
    machine: "f9_fog_machine",
    describe: "霧の非干渉: 非公開の差（敵紋章・霧内の接続資源）で実ダメージが異なっても、公開観測と予測は完全一致",
    target: (s) => s.phase === "Predicted" && JSON.stringify(s.obs1) === JSON.stringify(s.obs2) && JSON.stringify(s.pred1) === JSON.stringify(s.pred2) && s.truth1 !== s.truth2,
  },
}

/** 独立チェッカー: ITF を厳格に読み、最終状態が目標を満たし、初期状態が初期化であることを確かめる。 @param {string} name @param {string} text */
export function checkF9WitnessText(name, text) {
  const target = F9_WITNESS_TARGETS[name]
  if (target === undefined) throw new Error(`未知の F9 Witness: ${name}`)
  const trace = parseStrictItfJson(text, name)
  const states = trace.states.map((s) => localState(/** @type {Record<string, unknown>} */ (s)))
  // 文明の非対称は対局開始時（init）に確定する性質なので、初期状態だけの Witness を許す。それ以外は遷移を含むこと。
  const minStates = target.machine === "f9_civ_machine" ? 1 : 2
  if (states.length < minStates) throw new Error(`${name}: 状態が ${states.length} 個しかありません（遷移を含まない Witness は空虚）`)
  const first = /** @type {any} */ (states[0])
  const last = /** @type {any} */ (states.at(-1))
  if (target.machine === "f9_compose_machine" && first.lastAction.kind !== "Init") throw new Error(`${name}: 初期状態の lastAction が Init ではありません`)
  if (target.machine === "f9_turnend_machine" && (first.phase !== "PlayerTurn" || first.turnLog.length !== 0)) throw new Error(`${name}: 初期状態が手番中ではありません`)
  if (target.machine === "f9_emblem_machine" && (first.choices !== 0 || first.emblems.length !== 0)) throw new Error(`${name}: 初期状態に紋章・選択があります`)
  if (!target.target(last, states)) throw new Error(`${name}: 最終状態が目標（${target.describe}）を満たしません`)
  // 目標は最終状態で初めて成立する（BFS の最短反例）。途中で成立していれば変換か探索の取り違え。
  if (states.slice(0, -1).some((s) => target.target(s, states))) throw new Error(`${name}: 目標が最終状態より前に成立しています`)
  if (target.machine === "f9_turnend_machine" && !orderedStages(last.turnLog)) throw new Error(`${name}: 段階順序が崩れています`)
  return `${states.length - 1}ステップ（状態 ${states.length}）・${target.describe}`
}

// ===== 検査一覧 =====

const FAMILY = /** @type {any} */ ("F9")

/** @param {string} id @param {string} property @param {string} main */
const pass = (id, property, main) => tlcCheck(FAMILY, id, property, "pass", { file: F9, main, invariants: ["allInvariants"], temporal: [] })

/** @type {Record<string, { main: string, machine: keyof typeof F9_MACHINE_VARS }>} */
export const F9_WITNESS_MAINS = {
  "W9-01": { main: "f9_witnesses_combat", machine: "f9_compose_machine" },
  "W9-02": { main: "f9_witnesses_yield", machine: "f9_compose_machine" },
  "W9-03": { main: "f9_witnesses_road", machine: "f9_compose_machine" },
  "W9-04": { main: "f9_witnesses_road", machine: "f9_compose_machine" },
  "W9-05": { main: "f9_witnesses_combat", machine: "f9_compose_machine" },
  "W9-06": { main: "f9_witnesses_heal", machine: "f9_compose_machine" },
  "W9-07": { main: "f9_witnesses_emblem", machine: "f9_emblem_machine" },
  "W9-08": { main: "f9_witnesses_emblem", machine: "f9_emblem_machine" },
  "W9-09": { main: "f9_witnesses_emblem", machine: "f9_emblem_machine" },
  "W9-10": { main: "f9_witnesses_turnend", machine: "f9_turnend_machine" },
  "W9-11": { main: "f9_witnesses_turnend", machine: "f9_turnend_machine" },
  "W9-12": { main: "f9_witnesses_turnend", machine: "f9_turnend_machine" },
  "W9-13": { main: "f9_witnesses_turnend", machine: "f9_turnend_machine" },
  "W9-14": { main: "f9_witnesses_turnend", machine: "f9_turnend_machine" },
  "W9-15": { main: "f9_witnesses_turnend", machine: "f9_turnend_machine" },
  "W9-16": { main: "f9_witnesses_civ", machine: "f9_civ_machine" },
  "W9-17": { main: "f9_witnesses_civ", machine: "f9_civ_machine" },
  "W9-18": { main: "f9_witnesses_fog", machine: "f9_fog_machine" },
}

/** @param {string} name */
const f9Witness = (name) => {
  const { main, machine } = /** @type {{ main: string, machine: keyof typeof F9_MACHINE_VARS }} */ (F9_WITNESS_MAINS[name])
  const invariant = `not_${name.replace("-", "_")}`
  const check = witnessCheck(FAMILY, "f9", F9W, f9Converter(machine), checkF9WitnessText, 1, F9_FIXTURES)(name, main, invariant)
  const w = /** @type {import("./formal-checks.mjs").WitnessSpec} */ (check.witness)
  return { ...check, witness: { ...w, path: `${F9_WITNESS_DIR}/${name}.itf.json` } }
}

/** F9 の TLC 全探索（正例）: インスタンス名と性質。 */
export const F9_TLC_MAINS = Object.freeze([
  ["f9-tlc-compose-combat", "f9_compose_combat", "戦闘 CombatAtkMod -2..+4・発生元4（同種資源2）・キー2・同時3・基礎 {1,3}: L3 全順序・入力順非依存・L4 >= 1"],
  ["f9-tlc-compose-keys", "f9_compose_keys", "戦闘 CombatAtkMod -2..+4・発生元2・異種キー4・同時4: 異種キー全加算・同一キー非累積・入力順非依存・L4 >= 1"],
  ["f9-tlc-compose-cost", "f9_compose_cost", "徴兵コスト差分 -8..+4・発生元3・キー2・同時3・基礎 {2,8}: L3・L4 >= 0"],
  ["f9-tlc-compose-threshold", "f9_compose_threshold", "勝利閾値 VictoryThresholdMod -8..+4・発生元3・キー2・同時3・基礎 {1,6}: L3・L4 >= 0"],
  ["f9-tlc-compose-yield", "f9_compose_yield", "安定産出 YieldMod(tile) 0..+4・同種資源2マス（タイル単位評価）・キー2・同時3"],
  ["f9-tlc-compose-heal", "f9_compose_heal", "接続回復 AutoHealMod 0..+6・発生元3・キー2・同時3・HP 1..4: 回復量 >= 0・HP 0..maxHp"],
  ["f9-tlc-compose-road", "f9_compose_road", "道路閾値 RoadThresholdOverride 1..3・上書き同時3・基礎 1..3: L2 min 置換・0件で L1 維持・L4 >= 1"],
  ["f9-tlc-emblem", "f9_emblem", "紋章 0..3・5枚プール・選択6回: 上限3・重複・代替ボーナス真理値表・PRNG 3回/選択・プール長5"],
  ["f9-tlc-turnend", "f9_turnend", "手番末（A 部隊3・陸10/海1・遺跡2・HP 1..4）: 段階順序・③首都陥落打ち切り・遺跡キュー・CaptureHeal 1回・凍結"],
  ["f9-tlc-civ", "f9_civ", "文明5種×2勢力: 経済 -6・科学 -4・初期技術・偵察初回1歩の非対称（L4 >= 0）"],
  ["f9-tlc-fog", "f9_fog", "公開観測が同一の2状態（非公開: 敵紋章・霧内の接続資源）: 予測の非干渉"],
])

/** @type {import("./formal-checks.mjs").Check[]} */
export const F9_CHECKS = [
  ...F9_TLC_MAINS.map(([id, main, property]) => pass(/** @type {string} */ (id), `${property}（allInvariants）`, /** @type {string} */ (main))),
  ...Object.keys(F9_WITNESS_MAINS).map(f9Witness),
]
