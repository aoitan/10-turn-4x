// M14-WP2 F9: ITF（TLC 変換・Quint --mbt）の状態を型付きのモデル状態へ読み、TS エンジンの結果を同じ形へ射影する。
// F9 の状態は整数・真偽値・文字列・レコード・リストだけ（formal/f9_extension_effects.qnt 冒頭）なので、構造どおりに読む。
import { readFileSync } from "node:fs"
import { parseStrictJson } from "../../scripts/itf-strict.mjs"
import type { BreakdownEntry, LayeredResolution } from "../../src/core/effects.ts"
import type { EngineState } from "../../src/core/engine.ts"
import type { GameEvent } from "../../src/core/events.ts"
import { F9_NONE, F9_TURNEND_BOARD } from "./f9-model.ts"
import type { F9ComposeInstance } from "./f9-model.ts"

// ===== ITF の読み取り =====

export type Plain = number | string | boolean | Plain[] | { [k: string]: Plain }

function plain(v: unknown, where: string): Plain {
  if (typeof v === "string" || typeof v === "boolean") return v
  if (Array.isArray(v)) return v.map((x, i) => plain(x, `${where}[${i}]`))
  if (v !== null && typeof v === "object") {
    const obj = v as Record<string, unknown>
    if ("#bigint" in obj) {
      const n = Number(obj["#bigint"])
      if (!Number.isSafeInteger(n)) throw new Error(`${where}: 安全な整数ではありません`)
      return n
    }
    if ("#set" in obj || "#map" in obj || "#tup" in obj) throw new Error(`${where}: F9 の ITF に集合・マップ・タプルがあります`)
    if ("tag" in obj && "value" in obj) throw new Error(`${where}: F9 の ITF に Variant があります`)
    return Object.fromEntries(Object.entries(obj).filter(([k]) => k !== "#meta").map(([k, x]) => [k, plain(x, `${where}.${k}`)]))
  }
  throw new Error(`${where}: 読めない値 ${JSON.stringify(v)}`)
}

export interface F9TraceState {
  readonly vars: Readonly<Record<string, Plain>>
  /** Quint --mbt の mbt::actionTaken（TLC 変換の ITF にはない）。 */
  readonly actionTaken: string | null
}
export interface F9Trace {
  readonly name: string
  readonly states: readonly F9TraceState[]
}

export function parseF9Trace(text: string, name: string): F9Trace {
  const root = parseStrictJson(text, name) as { states?: unknown }
  if (!Array.isArray(root.states)) throw new Error(`${name}: states がありません`)
  const states = root.states.map((s: unknown, i: number): F9TraceState => {
    const obj = s as Record<string, unknown>
    const vars: Record<string, Plain> = {}
    let actionTaken: string | null = null
    for (const [k, v] of Object.entries(obj)) {
      if (k === "#meta" || k === "mbt::nondetPicks") continue
      if (k === "mbt::actionTaken") {
        actionTaken = typeof v === "string" ? v : null
        continue
      }
      const local = k.includes("::") ? (k.split("::").at(-1) as string) : k
      vars[local] = plain(v, `${name}.states[${i}].${local}`)
    }
    return { vars, actionTaken }
  })
  return { name, states }
}

export const loadF9Trace = (file: string): F9Trace => parseF9Trace(readFileSync(file, "utf8"), file)

const num = (v: Plain | undefined): number => {
  if (typeof v !== "number") throw new Error(`整数ではありません: ${JSON.stringify(v)}`)
  return v
}
const list = (v: Plain | undefined): Plain[] => {
  if (!Array.isArray(v)) throw new Error(`リストではありません: ${JSON.stringify(v)}`)
  return v
}
const rec = (v: Plain | undefined): Record<string, Plain> => {
  if (v === undefined || typeof v !== "object" || Array.isArray(v)) throw new Error(`レコードではありません: ${JSON.stringify(v)}`)
  return v
}

// ===== ① 効果合成 =====

export interface F9TileRes {
  readonly tile: number
  readonly base: number
  readonly l2Winner: number
  readonly l2Value: number
  readonly applied: readonly number[]
  readonly suppressed: readonly number[]
  readonly ovrSuppressed: readonly number[]
  readonly raw: number
  readonly value: number
  readonly clampDelta: number
}
export interface F9ComposeState {
  readonly mods: readonly number[]
  readonly ovrs: readonly number[]
  readonly base: readonly number[]
  readonly hp: number
  readonly res: readonly F9TileRes[]
  readonly total: number
  readonly hpAfter: number
  readonly lastAction: { readonly kind: string; readonly slot: number; readonly value: number }
}

const tileRes = (v: Plain): F9TileRes => {
  const r = rec(v)
  return {
    tile: num(r["tile"]),
    base: num(r["base"]),
    l2Winner: num(r["l2Winner"]),
    l2Value: num(r["l2Value"]),
    applied: list(r["applied"]).map(num),
    suppressed: list(r["suppressed"]).map(num),
    ovrSuppressed: list(r["ovrSuppressed"]).map(num),
    raw: num(r["raw"]),
    value: num(r["value"]),
    clampDelta: num(r["clampDelta"]),
  }
}

export function decodeCompose(s: F9TraceState): F9ComposeState {
  const v = s.vars
  const la = rec(v["lastAction"])
  return {
    mods: list(v["mods"]).map(num),
    ovrs: list(v["ovrs"]).map(num),
    base: list(v["base"]).map(num),
    hp: num(v["hp"]),
    res: list(v["res"]).map(tileRes),
    total: num(v["total"]),
    hpAfter: num(v["hpAfter"]),
    lastAction: { kind: String(la["kind"]), slot: num(la["slot"]), value: num(la["value"]) },
  }
}

/** TS の内訳（BreakdownEntry[]）をモデルの TileRes へ射影する。slot は origin * |keys| + key。 */
export function projectResolution(inst: F9ComposeInstance, tile: number, base: number, r: LayeredResolution): F9TileRes {
  const K = inst.keys.length
  const slotOf = (e: BreakdownEntry): number => {
    const origin = inst.origins.findIndex((x) => x.sourceId === e.sourceId)
    const key = inst.keys.indexOf(e.stackKey ?? "")
    if (origin < 0 || key < 0) throw new Error(`内訳の発生元が表にありません: ${e.sourceId} / ${e.stackKey}`)
    return origin * K + key
  }
  const asc = (xs: number[]): number[] => [...xs].sort((a, b) => a - b)
  const l3 = r.breakdown.filter((e) => e.layer === 3)
  const l2 = r.breakdown.filter((e) => e.layer === 2)
  const l2Applied = l2.find((e) => e.status === "applied")
  const clamp = r.breakdown.find((e) => e.layer === 4)
  const clampDelta = clamp?.delta ?? 0
  return {
    tile,
    base,
    l2Winner: l2Applied === undefined ? -1 : slotOf(l2Applied),
    l2Value: l2Applied === undefined ? F9_NONE : base + l2Applied.delta,
    applied: asc(l3.filter((e) => e.status === "applied").map(slotOf)),
    suppressed: asc(l3.filter((e) => e.status === "suppressed").map(slotOf)),
    ovrSuppressed: asc(l2.filter((e) => e.status === "suppressed").map(slotOf)),
    raw: r.value - clampDelta,
    value: r.value,
    clampDelta,
  }
}

// ===== ② 紋章 =====

export interface F9EmblemState {
  readonly emblems: readonly string[]
  readonly treasury: number
  readonly science: number
  readonly actorHp: number
  readonly rngCalls: number
  readonly poolLen: number
  readonly choices: number
  readonly last: { readonly card: number; readonly granted: string; readonly fallback: boolean; readonly row: number }
}

export function decodeEmblem(s: F9TraceState): F9EmblemState {
  const v = s.vars
  const last = rec(v["last"])
  return {
    emblems: list(v["emblems"]).map(String),
    treasury: num(v["treasury"]),
    science: num(v["science"]),
    actorHp: num(v["actorHp"]),
    rngCalls: num(v["rngCalls"]),
    poolLen: num(v["poolLen"]),
    choices: num(v["choices"]),
    last: { card: num(last["card"]), granted: String(last["granted"]), fallback: last["fallback"] === true, row: num(last["row"]) },
  }
}

// ===== 手番末 =====

export interface F9Ev {
  readonly stage: string
  readonly unit: string
  readonly tile: number
  readonly amount: number
  readonly prev: string
  readonly treasury: number
  readonly science: number
  readonly emblem: string
  readonly fallback: boolean
}
export interface F9TurnendObserved {
  readonly units: readonly { readonly id: string; readonly pos: number; readonly hp: number }[]
  readonly owner: readonly string[]
  readonly explored: readonly boolean[]
  readonly pending: readonly { readonly unit: number; readonly tile: number }[]
  readonly emblems: readonly string[]
  readonly phase: string
  readonly status: string
  readonly stepEvents: readonly F9Ev[]
}
export interface F9TurnendState extends F9TurnendObserved {
  readonly turnLog: readonly F9Ev[]
  readonly lastAction: { readonly kind: string; readonly choice: number }
}

const ev = (v: Plain): F9Ev => {
  const r = rec(v)
  return {
    stage: String(r["stage"]),
    unit: String(r["unit"]),
    tile: num(r["tile"]),
    amount: num(r["amount"]),
    prev: String(r["prev"]),
    treasury: num(r["treasury"]),
    science: num(r["science"]),
    emblem: String(r["emblem"]),
    fallback: r["fallback"] === true,
  }
}

export function decodeTurnend(s: F9TraceState): F9TurnendState {
  const v = s.vars
  const la = rec(v["lastAction"])
  return {
    units: list(v["units"]).map((u) => {
      const r = rec(u)
      return { id: String(r["id"]), pos: num(r["pos"]), hp: num(r["hp"]) }
    }),
    owner: list(v["owner"]).map(String),
    explored: list(v["explored"]).map((x) => x === true),
    pending: list(v["pending"]).map((p) => {
      const r = rec(p)
      return { unit: num(r["unit"]), tile: num(r["tile"]) }
    }),
    emblems: list(v["emblems"]).map(String),
    phase: String(v["phase"]),
    status: String(v["status"]),
    stepEvents: list(v["stepEvents"]).map(ev),
    turnLog: list(v["turnLog"]).map(ev),
    lastAction: { kind: String(la["kind"]), choice: num(la["choice"]) },
  }
}

const blankEv = (stage: string, unit: string, tile: number): F9Ev => ({
  stage, unit, tile, amount: 0, prev: "", treasury: 0, science: 0, emblem: "", fallback: false,
})

/**
 * TS の手番末イベントをモデルの段階イベントへ射影する。UnitAutoHealed は sourceKind（capture_heal / connected_heal /
 * terrain_regenerate）で段階を区別し、発火順と適用量をそのまま残す（回復順序の検出契約 §4.3）。
 */
export function projectTurnendEvents(events: readonly GameEvent[], hpBefore: (unitId: string) => number): F9Ev[] {
  const out: F9Ev[] = []
  const prevOf = new Map<string, string>()
  for (const e of events) {
    switch (e.kind) {
      case "TilesCapturedAtTurnEnd": {
        const prev = e.previousOwner ?? "N"
        prevOf.set(e.unitId, prev)
        // モデルの capture は amount に領有確定直前の HP を持つ（手番末①より前の状態から読む）。
        out.push({ ...blankEv("capture", e.unitId, e.tileId), amount: hpBefore(e.unitId), prev })
        break
      }
      case "RuinsRewardOffered":
        out.push(blankEv("ruins_offer", e.unitId, e.tileId))
        break
      case "UnitAutoHealed": {
        if (e.sourceKind === undefined) throw new Error(`UnitAutoHealed に sourceKind がありません（${e.unitId}）`)
        const prev = e.sourceKind === "capture_heal" ? (prevOf.get(e.unitId) ?? "?") : ""
        out.push({ ...blankEv(e.sourceKind, e.unitId, e.tileId), amount: e.amount, prev })
        break
      }
      case "RuinsExplored":
        out.push({
          ...blankEv("ruins", e.unitId, e.tileId),
          treasury: e.treasuryBonus,
          science: e.scienceBonus,
          emblem: e.emblemGranted ?? "",
          fallback: e.fallbackApplied === true,
        })
        break
      case "StableProductionCollected":
        if (e.player === "A") out.push(blankEv("production", "", F9_TURNEND_BOARD.capitalA))
        break
      case "GameEnded":
        out.push(blankEv("game_end", "", F9_TURNEND_BOARD.capitalB))
        break
      default:
        break
    }
  }
  return out
}

/** TS の状態を f9_turnend_machine の観測変数へ射影する（A 部隊 A0〜A2・全マスの所有・遺跡・保留キュー・紋章・段階）。 */
export function projectTurnendState(s: EngineState, stepEvents: readonly F9Ev[]): F9TurnendObserved {
  const ids = F9_TURNEND_BOARD.unitIds
  const tiles = Array.from({ length: F9_TURNEND_BOARD.ntiles }, (_, t) => s.tiles[t]!)
  const phase =
    s.phase === "GameOver" ? "GameOver" : s.phase === "RuinsRewardChoice" ? "RuinsChoice" : s.activePlayer === "A" ? "PlayerTurn" : "Settled"
  return {
    units: ids.map((id) => ({ id, pos: s.units[id]!.pos, hp: s.units[id]!.hp })),
    owner: tiles.map((t) => t.owner ?? "N"),
    explored: tiles.map((t) => t.ruinsExplored),
    pending: s.pendingRuinsChoices.map((p) => ({ unit: ids.indexOf(p.unitId), tile: p.tileId })),
    emblems: (s.factionEmblems?.A ?? []).map((e) => e.emblemId),
    phase,
    status: s.status === "Finished" ? "Finished" : "Playing",
    stepEvents,
  }
}

export const observedOf = (m: F9TurnendState): F9TurnendObserved => ({
  units: m.units,
  owner: m.owner,
  explored: m.explored,
  pending: m.pending,
  emblems: m.emblems,
  phase: m.phase,
  status: m.status,
  stepEvents: m.stepEvents,
})

// ===== ③ 文明 =====

export interface F9CivState {
  readonly civ: readonly string[]
  readonly econ: readonly number[]
  readonly medieval: readonly number[]
  readonly techs: readonly (readonly string[])[]
  readonly scout: readonly string[]
}

export function decodeCiv(s: F9TraceState): F9CivState {
  const v = s.vars
  return {
    civ: list(v["civ"]).map(String),
    econ: list(v["econ"]).map(num),
    medieval: list(v["medieval"]).map(num),
    techs: list(v["techs"]).map((t) => list(t).map(String)),
    scout: list(v["scout"]).map(String),
  }
}

// ===== ④ 霧 =====

export interface F9Pred {
  readonly first: number
  readonly killed: boolean
  readonly counter: number
  readonly uncertain: boolean
}
export interface F9FogState {
  readonly pub: { readonly defHp: number; readonly ownFang: boolean }
  readonly hidden1: { readonly shell: boolean; readonly chitin: boolean }
  readonly hidden2: { readonly shell: boolean; readonly chitin: boolean }
  readonly pred1: F9Pred
  readonly pred2: F9Pred
  readonly truth1: number
  readonly truth2: number
  readonly phase: string
}

const pred = (v: Plain): F9Pred => {
  const r = rec(v)
  return { first: num(r["first"]), killed: r["killed"] === true, counter: num(r["counter"]), uncertain: r["uncertain"] === true }
}
const hidden = (v: Plain) => {
  const r = rec(v)
  return { shell: r["shell"] === true, chitin: r["chitin"] === true }
}

export function decodeFog(s: F9TraceState): F9FogState {
  const v = s.vars
  const p = rec(v["pub"])
  return {
    pub: { defHp: num(p["defHp"]), ownFang: p["ownFang"] === true },
    hidden1: hidden(v["hidden1"] as Plain),
    hidden2: hidden(v["hidden2"] as Plain),
    pred1: pred(v["pred1"] as Plain),
    pred2: pred(v["pred2"] as Plain),
    truth1: num(v["truth1"]),
    truth2: num(v["truth2"]),
    phase: String(v["phase"]),
  }
}

// ===== 差分 =====

export interface F9Difference {
  readonly path: string
  readonly expected: unknown
  readonly actual: unknown
}

export function diffValues(expected: unknown, actual: unknown, path = "$"): F9Difference[] {
  if (Array.isArray(expected) && Array.isArray(actual)) {
    if (expected.length !== actual.length) return [{ path: `${path}.length`, expected: expected.length, actual: actual.length }]
    return expected.flatMap((e, i) => diffValues(e, actual[i], `${path}[${i}]`))
  }
  if (expected !== null && actual !== null && typeof expected === "object" && typeof actual === "object" && !Array.isArray(expected) && !Array.isArray(actual)) {
    const keys = [...new Set([...Object.keys(expected), ...Object.keys(actual)])].sort()
    return keys.flatMap((k) => diffValues((expected as Record<string, unknown>)[k], (actual as Record<string, unknown>)[k], `${path}.${k}`))
  }
  return Object.is(expected, actual) ? [] : [{ path, expected, actual }]
}
