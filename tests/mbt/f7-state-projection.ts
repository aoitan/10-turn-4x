// M5c F7（formal/f7_ruins_choice.qnt の f7_machine）の ITF 状態と、TS エンジン（src/core）の状態・霧の記憶・観測射影・選択フェーズを
// 同じ正規化表現へ写す。
//
// 差異を丸めない・隠さないための約束（F6 の f6-state-projection.ts の方針に、選択フェーズの2変数と観測の選択フェーズの部分を足す）:
// - 観測18項目・explored・snapshots・観測の F6 部分（tiles・units・economy・vp）は F6 の射影をそのまま使う。
//   モデルの phase（PlayerTurn | GameOver）は選択フェーズでも PlayerTurn なので、TS の phase = RuinsRewardChoice は PlayerTurn に写し、
//   選択フェーズは別の1次変数 f7Phase（"F7" + TS の phase）で比べる。
// - pendingRuinsChoices は TS の state.pendingRuinsChoices（部隊 ID の標準順のキュー）を1対1で写す。候補はモデルの
//   { id, treasury, science, heal } にする（effects の知らない項目・負の値・非整数は射影エラー。未設定は 0）。
// - 観測の選択フェーズの部分（phase・hasPendingChoice・pendingTile・candidateCount・candidates）は TS の PlayerObservation の
//   phase・pendingRuinsChoice（先頭1件）から作る。pendingRuinsChoice が null なら保留なし・OFF_BOARD・0・空。
// - TS だけにある観測項目は checkF7ObservationExtensions で状態と突き合わせる。霧ありの進行中の相手側は phase = PlayerTurn
//   （RuinsRewardChoice を正規化）・pendingRuinsChoice = null、それ以外は状態の真値（pendingRuinsChoice は部隊 ID・候補まで一致）。
//   残り（公開情報・行動枠の秘匿・視界の配列）は F6 の checkF6ObservationExtensions に任せる。
import type { EngineState } from "../../src/core/engine.ts"
import { projectObservation } from "../../src/core/engine.ts"
import type { ObservationViewer, PlayerObservation } from "../../src/core/observation.ts"
import type { PendingRuinsChoice, PlayerId, RuinsRewardOption } from "../../src/core/types.ts"
import { PLAYER_IDS } from "../../src/core/types.ts"
import { F7_PHASES, F7_UNIT_IDS } from "./f7-model.ts"
import type { F7Option, F7PhaseView } from "./f7-model.ts"
import { asBool, asInt, asList, asRecord, asStr, asStrMap, asVariant, localVariables } from "./itf-parser.ts"
import type { ItfState, ItfValue } from "./itf-parser.ts"
import { F6_FOG_KEYS, checkF6ObservationExtensions, decodeF6ModelState, diffF6, projectF6EngineState } from "./f6-state-projection.ts"
import type { F6Observation, F6State, ObserveFn } from "./f6-state-projection.ts"
import type { CanonicalDifference } from "./state-projection.ts"

export class F7ProjectionError extends Error {
  override readonly name = "F7ProjectionError"
}

export type F7Pending = { readonly unitId: string; readonly tileId: number; readonly candidates: readonly F7Option[] }
/** 勢力ごとの観測射影（formal F7Observation = F6 の観測＋選択フェーズの部分）。 */
export type F7Observation = F6Observation & F7PhaseView
/** 観測18項目＋霧の1次変数3つ＋選択フェーズの1次変数2つ。 */
export type F7State = Omit<F6State, "observation"> & {
  readonly observation: Readonly<Record<string, F7Observation>>
  readonly f7Phase: string
  readonly pendingRuinsChoices: readonly F7Pending[]
}

/** F7 の選択フェーズの1次変数。 */
export const F7_CHOICE_KEYS = ["f7Phase", "pendingRuinsChoices"] as const
/** F5 の観測18項目と補助変数（lastAction・frozen・history）に加えて F7 にある変数（霧・選択フェーズ・補助の choiceLog）。 */
export const F7_EXTRA_KEYS = [...F6_FOG_KEYS, ...F7_CHOICE_KEYS, "choiceLog"] as const
const PHASE_VIEW_KEYS = ["phase", "hasPendingChoice", "pendingTile", "candidateCount", "candidates"] as const
const F6_OBSERVATION_KEYS = ["tiles", "units", "economy", "vp"] as const
const OPTION_KEYS = ["id", "treasury", "science", "heal"] as const
const OFF_BOARD = -1

export const diffF7 = (expected: unknown, actual: unknown): CanonicalDifference[] => diffF6(expected, actual)

function requireExactKeys(keys: Iterable<string>, expected: readonly string[], where: string): void {
  const actual = [...keys]
  const missing = expected.filter((key) => !actual.includes(key))
  const unknown = actual.filter((key) => !expected.includes(key))
  if (missing.length > 0 || unknown.length > 0) {
    throw new F7ProjectionError(`${where}: 欠けている項目 [${missing.join(", ")}]、知らない項目 [${unknown.join(", ")}]`)
  }
}

// ---- モデル（ITF）側 ----

function int(value: ItfValue, where: string): number {
  const n = Number(asInt(value))
  if (!Number.isSafeInteger(n)) throw new F7ProjectionError(`${where}: 安全な整数ではありません`)
  return n
}

function modelPhase(value: ItfValue, where: string): string {
  const { tag } = asVariant(value)
  if (!(F7_PHASES as readonly string[]).includes(tag)) throw new F7ProjectionError(`${where}: 知らない選択フェーズ ${tag}`)
  return tag
}

function modelOptions(value: ItfValue, where: string): F7Option[] {
  return asList(value).map((v, i) => {
    const at = `${where}[${i}]`
    const o = asRecord(v)
    requireExactKeys(o.keys(), OPTION_KEYS, at)
    return {
      id: asStr(o.get("id") as ItfValue), treasury: int(o.get("treasury") as ItfValue, `${at}.treasury`),
      science: int(o.get("science") as ItfValue, `${at}.science`), heal: int(o.get("heal") as ItfValue, `${at}.heal`),
    }
  })
}

function modelPending(value: ItfValue): F7Pending[] {
  return asList(value).map((v, i) => {
    const at = `pendingRuinsChoices[${i}]`
    const e = asRecord(v)
    requireExactKeys(e.keys(), ["unitId", "tileId", "candidates"], at)
    const unitId = asStr(e.get("unitId") as ItfValue)
    if (!(F7_UNIT_IDS as readonly string[]).includes(unitId)) throw new F7ProjectionError(`${at}.unitId: 部隊 ID 枠の外 ${unitId}`)
    return { unitId, tileId: int(e.get("tileId") as ItfValue, `${at}.tileId`), candidates: modelOptions(e.get("candidates") as ItfValue, `${at}.candidates`) }
  })
}

function modelPhaseView(fields: ReadonlyMap<string, ItfValue>, where: string): F7PhaseView {
  return {
    phase: modelPhase(fields.get("phase") as ItfValue, `${where}.phase`),
    hasPendingChoice: asBool(fields.get("hasPendingChoice") as ItfValue),
    pendingTile: int(fields.get("pendingTile") as ItfValue, `${where}.pendingTile`),
    candidateCount: int(fields.get("candidateCount") as ItfValue, `${where}.candidateCount`),
    candidates: modelOptions(fields.get("candidates") as ItfValue, `${where}.candidates`),
  }
}

/** ITF の1状態の観測18変数・霧の3変数・選択フェーズの2変数を正規化表現にする。 */
export function decodeF7ModelState(state: ItfState): F7State {
  const { values } = localVariables(state)
  requireExactKeys([...values.keys()].filter((k) => (F7_EXTRA_KEYS as readonly string[]).includes(k)), F7_EXTRA_KEYS, "モデルの F7 の変数")
  const observationMap = asStrMap(values.get("observation") as ItfValue)
  requireExactKeys(observationMap.keys(), PLAYER_IDS, "observation")
  const views: Record<string, F7PhaseView> = {}
  const entries: [ItfValue, ItfValue][] = []
  for (const p of PLAYER_IDS) {
    const where = `observation.${p}`
    const fields = asRecord(observationMap.get(p) as ItfValue)
    requireExactKeys(fields.keys(), [...F6_OBSERVATION_KEYS, ...PHASE_VIEW_KEYS], where)
    views[p] = modelPhaseView(fields, where)
    const f6 = new Map([...fields].filter(([k]) => (F6_OBSERVATION_KEYS as readonly string[]).includes(k)))
    entries.push([{ kind: "str", value: p }, { kind: "record", fields: f6 }])
  }
  // F6 の観測の部分は F6 のデコーダーで読む（選択フェーズの変数を除き、観測から選択フェーズの部分を外した状態を渡す）。
  const variables = new Map<string, ItfValue>()
  for (const [name, value] of state.variables) {
    const local = name.split("::").at(-1) as string
    if (local === "f7Phase" || local === "pendingRuinsChoices" || local === "choiceLog") continue
    variables.set(name, local === "observation" ? { kind: "map", entries } : value)
  }
  const f6 = decodeF6ModelState({ variables, mbt: state.mbt })
  return {
    ...f6,
    observation: Object.fromEntries(PLAYER_IDS.map((p) => [p, { ...(f6.observation[p] as F6Observation), ...(views[p] as F7PhaseView) }])),
    f7Phase: modelPhase(values.get("f7Phase") as ItfValue, "f7Phase"),
    pendingRuinsChoices: modelPending(values.get("pendingRuinsChoices") as ItfValue),
  }
}

// ---- エンジン側 ----

const TS_PHASES = ["PlayerTurn", "RuinsRewardChoice", "GameOver"] as const

function f7PhaseOf(phase: string, where: string): string {
  if (!(TS_PHASES as readonly string[]).includes(phase)) throw new F7ProjectionError(`${where}: 知らない局面 ${String(phase)}`)
  return `F7${phase}`
}

function amount(value: unknown, where: string): number {
  if (value === undefined) return 0
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new F7ProjectionError(`${where}: 非負の整数ではありません: ${String(value)}`)
  return value
}

function engineOption(option: RuinsRewardOption, where: string): F7Option {
  requireExactKeys(Object.keys(option.effects), Object.keys(option.effects).filter((k) => ["treasury", "science", "heal"].includes(k)), `${where}.effects`)
  return {
    id: option.id, treasury: amount(option.effects.treasury, `${where}.effects.treasury`), science: amount(option.effects.science, `${where}.effects.science`),
    heal: amount(option.effects.heal, `${where}.effects.heal`),
  }
}

function enginePending(entry: PendingRuinsChoice, where: string): F7Pending {
  requireExactKeys(Object.keys(entry), ["unitId", "tileId", "candidates"], where)
  return { unitId: entry.unitId, tileId: entry.tileId, candidates: entry.candidates.map((o, i) => engineOption(o, `${where}.candidates[${i}]`)) }
}

/** TS の観測（勢力 p）の選択フェーズの部分をモデルの F7PhaseView に写す。 */
export function projectF7PhaseView(obs: PlayerObservation, where: string): F7PhaseView {
  const pending = obs.pendingRuinsChoice
  const phase = f7PhaseOf(obs.phase, `${where}.phase`)
  if (pending === null) return { phase, hasPendingChoice: false, pendingTile: OFF_BOARD, candidateCount: 0, candidates: [] }
  const p = enginePending(pending, `${where}.pendingRuinsChoice`)
  return { phase, hasPendingChoice: true, pendingTile: p.tileId, candidateCount: p.candidates.length, candidates: p.candidates }
}

/** エンジンの状態（霧の記憶・両勢力の観測射影・選択フェーズを含む）を、モデルと同じ正規化表現にする。 */
export function projectF7EngineState(state: EngineState, observe: ObserveFn = projectObservation): F7State {
  const f7Phase = f7PhaseOf(state.phase, "EngineState.phase")
  const pendingRuinsChoices = state.pendingRuinsChoices.map((e, i) => enginePending(e, `EngineState.pendingRuinsChoices[${i}]`))
  // 観測は真の状態で1回ずつ取る（F6 の射影には、選択フェーズを PlayerTurn に写した状態と、取った観測をそのまま渡す）。
  const observed = Object.fromEntries(PLAYER_IDS.map((p) => [p, observe(state, p)])) as Record<PlayerId, PlayerObservation>
  const asCore = { ...state, phase: state.phase === "RuinsRewardChoice" ? "PlayerTurn" : state.phase, pendingRuinsChoices: [] } as EngineState
  const f6 = projectF6EngineState(asCore, (_s: EngineState, viewer: ObservationViewer) => observed[viewer as PlayerId])
  return {
    ...f6,
    observation: Object.fromEntries(PLAYER_IDS.map((p) => [p, { ...(f6.observation[p] as F6Observation), ...projectF7PhaseView(observed[p], `observation.${p}`) }])),
    f7Phase,
    pendingRuinsChoices,
  }
}

// ---- TS だけにある観測項目の検査 ----

/**
 * TS の PlayerObservation のうちモデルに対応する変数がない項目を、状態と突き合わせる（食い違えば F7ProjectionError）。
 * - phase: 霧ありの進行中の相手側は RuinsRewardChoice を PlayerTurn に正規化した値、それ以外は状態の値。
 * - pendingRuinsChoice: 霧ありの進行中の相手側は null、それ以外は状態のキューの先頭（なければ null）と部隊 ID・候補まで一致。
 * - 残り（公開情報・相手手番の行動枠の秘匿・視界の配列）は F6 と同じ。
 */
export function checkF7ObservationExtensions(state: EngineState, p: PlayerId, obs: PlayerObservation): void {
  const where = `observation.${p}`
  const hidden = state.config.fogEnabled && state.status === "Playing" && state.activePlayer !== p
  const phase = hidden && state.phase === "RuinsRewardChoice" ? "PlayerTurn" : state.phase
  if (obs.phase !== phase) {
    throw new F7ProjectionError(`${where}.phase: ${hidden ? "相手側は選択フェーズを PlayerTurn に正規化するはず" : "状態の値のはず"}: ${String(obs.phase)} ≠ ${phase}`)
  }
  const pending = hidden ? null : (state.pendingRuinsChoices[0] ?? null)
  if (JSON.stringify(obs.pendingRuinsChoice) !== JSON.stringify(pending)) {
    throw new F7ProjectionError(`${where}.pendingRuinsChoice: ${hidden ? "相手側は秘匿（null）のはず" : "状態のキューの先頭のはず"}: ${JSON.stringify(obs.pendingRuinsChoice)} ≠ ${JSON.stringify(pending)}`)
  }
  checkF6ObservationExtensions(state, p, { ...obs, phase: state.phase })
}
