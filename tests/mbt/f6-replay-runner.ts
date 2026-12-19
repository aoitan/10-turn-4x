// M5a F6（formal/f6_hybrid_fog.qnt・formal/witnesses/f6_witnesses.qnt・tests/mbt/models/f6_fog_mbt.qnt）の ITF トレースを
// TS エンジンで1ステップずつ再生し、毎ステップ次を完全一致で比べる（F5 の f5-replay-runner.ts と同じ構成に霧を足す）。
//   1. 観測18項目・霧の記憶（explored・snapshots）・両勢力の観測射影（observation）（tests/mbt/f6-state-projection.ts）
//   2. イベントから組み立てた要約（lastAction。F5 と同じ）。攻撃前の写しは1つ前の状態と照合する
//   3. その状態で許可される操作の集合（モデル側は独立チェッカー scripts/f5-tech-ranged-witness.mjs の f5Successors を F6 のインスタンスの
//      PLOTTABLE・RECRUITERS・UNLOCKERS × UNLOCKABLE・RESEARCHERS で絞ったもの）。許可された長距離攻撃の目標は、手番の勢力の観測（モデル）で
//      見えている敵の上でなければならない（歩く前の距離2は必ず1歩外の中、P6-05）
//   4. TS だけの拡張: 両勢力の PlayerObservation の公開情報・相手手番の行動枠の秘匿・視界の配列（checkF6ObservationExtensions）、
//      God の観測は全公開、イベントフィルタ projectEventsForPlayer が視界外の変化・相手の秘匿数値を漏らさず、自軍と公開のイベントは残すこと
//      （f6EventLeaks。判定の視界はモデルの観測射影から取る）
//
// 操作の決め方と非決定の写像は F5 と同じ（--mbt は mbt::actionTaken と nondetPicks、TLC の Witness は独立チェッカー
// scripts/f6-hybrid-fog-witness.mjs の classifyF6Transitions。会心・ファンブルは withTemporaryConfig で1回だけ設定を差し替える）。
// トレースの不備（F6ReplayError）と、エンジンとの不一致（F6ReplayResult.mismatch）は区別する。
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"
import { getAvailableRecruitTiles, projectEventsForPlayer, projectObservation } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import type { GameEvent } from "../../src/core/events.ts"
import type { ObservationViewer } from "../../src/core/observation.ts"
import { FACILITY_TYPES, PLAYER_IDS, TECH_IDS, otherPlayer, sortedUnitIds } from "../../src/core/types.ts"
import type { PlayerId, TechId, TurnUnit, UnitId } from "../../src/core/types.ts"
import { f5Successors } from "../../scripts/f5-tech-ranged-witness.mjs"
import { classifyF6Transitions } from "../../scripts/f6-hybrid-fog-witness.mjs"
import { parseStrictItfJson } from "../../scripts/itf-strict.mjs"
import {
  CORE_F5_ENGINE,
  EngineDivergence,
  attackWithCrit,
  checkF5PreSnapshot,
  f5CheckerState,
  f5StepFromMbt,
  performF5Step,
  researchWithFumble,
} from "./f5-replay-runner.ts"
import type { F5EngineAdapter, F5ModelStep, Performed } from "./f5-replay-runner.ts"
import { F6_BOARD, F6_INSTANCES, F6_UNIT_IDS, f6RuleConfig } from "./f6-model.ts"
import type { F6InstanceName } from "./f6-model.ts"
import { localVariables, parseItfTraceText } from "./itf-parser.ts"
import type { ItfState, ItfTrace, MbtInfo } from "./itf-parser.ts"
import { DEFAULT_REGRESSION_DIR } from "./replay-runner.ts"
import { F5ProjectionError, decodeF5ModelSummary, projectF5EngineSummary } from "./f5-state-projection.ts"
import type { F5Summary } from "./f5-state-projection.ts"
import {
  F6ProjectionError,
  F6_FOG_KEYS,
  checkF6ObservationExtensions,
  decodeF6ModelState,
  diffF6,
  projectF6EngineState,
} from "./f6-state-projection.ts"
import type { F6State, ObserveFn } from "./f6-state-projection.ts"
import type { CanonicalDifference } from "./state-projection.ts"

export { attackWithCrit, researchWithFumble }

/** 再生に使うエンジンの操作と観測射影・イベントフィルタ。ミューテーションテストでは、ここを壊した版に差し替える。 */
export interface F6EngineAdapter extends F5EngineAdapter {
  readonly projectObservation: ObserveFn
  readonly projectEventsForPlayer: (
    events: readonly GameEvent[],
    viewer: ObservationViewer,
    beforeState: EngineState,
    afterState: EngineState,
  ) => readonly GameEvent[]
}

export const CORE_F6_ENGINE: F6EngineAdapter = { ...CORE_F5_ENGINE, projectObservation, projectEventsForPlayer }

/** トレース自体の不備。エンジンとの不一致ではない。 */
export class F6ReplayError extends Error {
  override readonly name = "F6ReplayError"
}

export interface LoadedF6Trace {
  readonly name: string
  readonly text: string
  readonly trace: ItfTrace
}

export function parseF6Text(name: string, text: string): LoadedF6Trace {
  return { name, text, trace: parseItfTraceText(text, name) }
}

export function loadF6Trace(path: string): LoadedF6Trace {
  return parseF6Text(basename(path).replace(/\.itf\.json$/, ""), readFileSync(path, "utf8"))
}

export interface F6Observed {
  readonly state: F6State
  readonly summary: F5Summary
}

export interface F6ReplayStep extends F6Observed {
  readonly index: number
  readonly step: F5ModelStep
  /** その操作でエンジンが出したイベント（カバレッジの集計に使う）。 */
  readonly events: readonly GameEvent[]
  /** 勢力ごとに、イベントフィルタが伏せたイベントの数。 */
  readonly hiddenEvents: Readonly<Record<string, number>>
}

export interface F6ReplayMismatch {
  readonly stepIndex: number
  readonly step: F5ModelStep
  readonly expected: F6Observed
  readonly actual: F6Observed | null
  readonly differences: readonly CanonicalDifference[]
  readonly error: string | null
}

export interface F6RegressionPaths {
  readonly itfPath: string
  readonly diffPath: string
}

export interface F6ReplayResult {
  readonly ok: boolean
  readonly name: string
  readonly source: "mbt" | "tlc"
  readonly instance: F6InstanceName
  readonly maxTurns: number
  readonly fogEnabled: boolean
  readonly totalSteps: number
  readonly comparedSteps: number
  readonly steps: readonly F6ReplayStep[]
  readonly mismatch?: F6ReplayMismatch
  readonly regression?: F6RegressionPaths
}

export interface F6ReplayOptions {
  readonly engine?: F6EngineAdapter
  readonly instance?: F6InstanceName
  /** 不一致の保存先。null なら保存しない。既定は DEFAULT_REGRESSION_DIR（tests/regressions/itf）。 */
  readonly regressionDir?: string | null
  /** 許可される操作の集合の照合（既定 true）。 */
  readonly checkPermissions?: boolean
}

// ---- 操作の決定 ----

const asTech = (index: number, value: string): TechId => {
  if (!(TECH_IDS as readonly string[]).includes(value)) throw new F6ReplayError(`ステップ${index}: 知らない技術です: ${value}`)
  return value as TechId
}

type CheckerTransition =
  | { kind: "move"; unit: string; to: number }
  | { kind: "attack"; unit: string; to: number; crit: boolean | null }
  | { kind: "ranged"; unit: string; to: number }
  | { kind: "build"; unit: string; facility: "Economic" | "Science" | "Defense" }
  | { kind: "recruit" }
  | { kind: "unlock"; tech: string }
  | { kind: "research"; fumble: boolean }
  | { kind: "end" }
  | { kind: "stay" }

/** TLC の反例: 独立チェッカー（霧の同期規則も確かめる）の分類から操作を決める。 */
function stepsFromChecker(loaded: LoadedF6Trace, instance: F6InstanceName): F5ModelStep[] {
  const raw = parseStrictItfJson(loaded.text, loaded.name).states as Record<string, unknown>[]
  let transitions: CheckerTransition[]
  try {
    transitions = classifyF6Transitions(raw, instance) as CheckerTransition[]
  } catch (error) {
    throw new F6ReplayError(`${loaded.name}: 状態の差から操作を逆算できません: ${error instanceof Error ? error.message : String(error)}`)
  }
  return [
    { action: "init" },
    ...transitions.map((t, i): F5ModelStep => {
      switch (t.kind) {
        case "move":
          return { action: "StepMove", unit: t.unit, to: t.to }
        case "attack": {
          const crit = t.crit ?? decodeF5ModelSummary(loaded.trace.states[i + 1] as ItfState, F6_FOG_KEYS).crit
          return { action: "MeleeAttack", unit: t.unit, target: t.to, crit }
        }
        case "ranged":
          return { action: "RangedAttack", unit: t.unit, target: t.to }
        case "build":
          return { action: "BuildFacility", unit: t.unit, facility: t.facility }
        case "recruit":
          return { action: "Recruit" }
        case "unlock":
          return { action: "UnlockTech", tech: asTech(i + 1, t.tech) }
        case "research":
          return { action: "AdditionalResearch", fumble: t.fumble }
        case "end":
          return { action: "EndPlayerTurn" }
        case "stay":
          return { action: "stayFinished" }
      }
    }),
  ]
}

/** PLOTTABLE・RECRUITERS・UNLOCKERS × UNLOCKABLE・RESEARCHERS の外の操作、許されない非決定の選択はトレースの不備。 */
function checkStepAllowed(index: number, step: F5ModelStep, before: F6State | undefined, instance: F6InstanceName): void {
  const inst = F6_INSTANCES[instance]
  const has = (list: readonly string[], x: string): boolean => list.includes(x)
  if ("unit" in step && !has(inst.plottable, step.unit)) throw new F6ReplayError(`ステップ${index}: 操作できない部隊 ${step.unit} の ${step.action}（PLOTTABLE 外）`)
  if (step.action === "MeleeAttack" && step.crit && !inst.allowCrit) throw new F6ReplayError(`ステップ${index}: ALLOW_CRIT = false なのに会心あり`)
  if (step.action === "AdditionalResearch" && step.fumble && !inst.allowFumble) throw new F6ReplayError(`ステップ${index}: ALLOW_FUMBLE = false なのにファンブル`)
  if (step.action === "UnlockTech" && !has(inst.unlockable, step.tech)) throw new F6ReplayError(`ステップ${index}: 解禁できない技術 ${step.tech}（UNLOCKABLE 外）`)
  if (before === undefined) return
  const p = before.activePlayer
  if (step.action === "Recruit" && !has(inst.recruiters, p)) throw new F6ReplayError(`ステップ${index}: 徴兵できない勢力 ${p} の徴兵（RECRUITERS 外）`)
  if (step.action === "UnlockTech" && !has(inst.unlockers, p)) throw new F6ReplayError(`ステップ${index}: 解禁できない勢力 ${p} の解禁（UNLOCKERS 外）`)
  if (step.action === "AdditionalResearch" && !has(inst.researchers, p)) throw new F6ReplayError(`ステップ${index}: 追加研究できない勢力 ${p} の追加研究（RESEARCHERS 外）`)
}

// ---- 許可される操作の集合 ----

const withoutFog = ({ explored: _e, snapshots: _s, observation: _o, ...core }: F6State) => core

/** モデル（独立チェッカーの f5_mbt の後続を F6 のインスタンスで絞ったもの）が許す操作。会心・ファンブルの有無はまとめる。 */
function modelPermissions(instance: F6InstanceName, state: F6State): Set<string> {
  const inst = F6_INSTANCES[instance]
  const p = state.activePlayer
  const out = new Set<string>()
  for (const { transition: t } of f5Successors("f5_mbt", f5CheckerState(withoutFog(state)) as never) as { transition: Record<string, any> }[]) {
    const unitOk = (inst.plottable as readonly string[]).includes(t["unit"])
    if (t.kind === "move" && unitOk) out.add(`StepMove ${t.unit} ${t.to}`)
    else if (t.kind === "attack" && unitOk) out.add(`MeleeAttack ${t.unit} ${t.to}`)
    else if (t.kind === "ranged" && unitOk) out.add(`RangedAttack ${t.unit} ${t.to}`)
    else if (t.kind === "build" && unitOk) out.add(`BuildFacility ${t.unit} ${t.facility}`)
    else if (t.kind === "recruit" && (inst.recruiters as readonly string[]).includes(p)) out.add("Recruit")
    else if (t.kind === "unlock" && (inst.unlockers as readonly string[]).includes(p) && (inst.unlockable as readonly string[]).includes(t.tech)) {
      out.add(`UnlockTech ${t.tech}`)
    } else if (t.kind === "research" && (inst.researchers as readonly string[]).includes(p)) out.add("AdditionalResearch")
    else if (t.kind === "end") out.add("EndPlayerTurn")
  }
  return out
}

/** TS が受け付ける操作（PLOTTABLE の部隊・RECRUITERS・UNLOCKERS × UNLOCKABLE・RESEARCHERS の勢力だけを試す）。 */
function enginePermissions(engine: F6EngineAdapter, instance: F6InstanceName, state: EngineState): { readonly allowed: Set<string>; readonly skipRecruit: boolean } {
  const { plottable, recruiters, unlockers, unlockable, researchers } = F6_INSTANCES[instance]
  const allowed = new Set<string>()
  const tiles = state.board.graph.tileIds
  for (const unit of plottable.filter((id) => state.units[id] !== undefined)) {
    for (const tile of tiles) {
      if (engine.stepUnit(state, unit, tile).ok) allowed.add(`StepMove ${unit} ${tile}`)
      if (engine.attackUnit(state, unit, tile).ok) allowed.add(`MeleeAttack ${unit} ${tile}`)
      if (engine.rangedAttackUnit(state, unit, tile).ok) allowed.add(`RangedAttack ${unit} ${tile}`)
    }
    for (const facility of FACILITY_TYPES) if (engine.buildFacility(state, unit, facility).ok) allowed.add(`BuildFacility ${unit} ${facility}`)
  }
  const p = state.activePlayer
  // モデルは1陣営3体の ID 枠で有界化している。予備を使い切った後に空きマスがある徴兵は、モデルに無い（照合の範囲外）。
  const skipRecruit = state.units[`${p}2`] !== undefined && getAvailableRecruitTiles(state).length > 0
  if ((recruiters as readonly string[]).includes(p) && !skipRecruit && engine.recruitUnit(state).ok) allowed.add("Recruit")
  if ((unlockers as readonly string[]).includes(p)) {
    for (const tech of unlockable) if (engine.unlockTech(state, tech).ok) allowed.add(`UnlockTech ${tech}`)
  }
  if ((researchers as readonly string[]).includes(p) && engine.additionalResearch(state).ok) allowed.add("AdditionalResearch")
  if (engine.endPlayerTurn(state).ok) allowed.add("EndPlayerTurn")
  return { allowed, skipRecruit }
}

function checkPermissions(engine: F6EngineAdapter, instance: F6InstanceName, expected: F6State, current: EngineState): void {
  if (expected.status !== "Playing") return
  const model = modelPermissions(instance, expected)
  const { allowed, skipRecruit } = enginePermissions(engine, instance, current)
  if (skipRecruit) model.delete("Recruit")
  const onlyModel = [...model].filter((k) => !allowed.has(k)).sort()
  const onlyEngine = [...allowed].filter((k) => !model.has(k)).sort()
  if (onlyModel.length > 0 || onlyEngine.length > 0) {
    throw new EngineDivergence(`許可される操作の集合が違う: モデルだけ [${onlyModel.join(", ")}]、TS だけ [${onlyEngine.join(", ")}]`)
  }
  // 歩く前の長距離攻撃の目標は、手番の勢力の観測で見えている敵の上（P6-05: 距離2は必ず1歩外の中）。
  const obs = expected.observation[expected.activePlayer]
  for (const key of allowed) {
    const m = /^RangedAttack (\w+) (\d+)$/.exec(key)
    if (m === null) continue
    const target = Number(m[2])
    const seen = F6_UNIT_IDS.some((id) => !id.startsWith(expected.activePlayer) && obs?.units[id]?.seen === true && obs.units[id]?.pos === target)
    if (!seen) throw new EngineDivergence(`長距離攻撃 ${key} の目標が手番の勢力の観測（モデル）で見えていない`)
  }
}

// ---- イベントフィルタの漏れ検査 ----

const ECONOMY_EVENTS = new Set([
  "FirstArrivalIncomeGranted", "StableProductionCollected", "AdditionalResearchCompleted", "RecruitMisfired", "FacilityBuilt",
  "UnitRecruited", "RuinsExplored", "TechUnlocked",
])
const PUBLIC_EVENTS = new Set(["PlayerTurnEnded", "TurnAdvanced", "GameEnded"])

function visibleOfModel(state: F6State, p: PlayerId): Set<number> {
  const tiles = state.observation[p]?.tiles ?? {}
  return new Set(Object.entries(tiles).filter(([, t]) => t.visibility === "Visible").map(([k]) => Number(k)))
}
function sightOfModel(state: F6State, p: PlayerId): Set<number> {
  const vis = [...visibleOfModel(state, p)]
  return new Set([...vis, ...vis.flatMap((t) => F6_BOARD.graph.neighbors(t))])
}

/** イベントの行為者（自軍のイベントか）。行為者のない公開・盤面のイベントは null。 */
function actorOf(event: GameEvent, before: EngineState, after: EngineState): PlayerId | null {
  const ownerOfUnit = (id: string): PlayerId | null => (before.units[id] ?? after.units[id])?.owner ?? null
  switch (event.kind) {
    case "UnitStepped":
    case "UnitDefeated":
    case "UnitAutoHealed":
      return event.owner
    case "MeleeCombatResolved":
    case "RangedCombatResolved":
      return ownerOfUnit(event.attackerId)
    case "TilesCapturedAtTurnEnd":
    case "TechSpread":
      return event.player
    case "FacilityDestroyed":
      return event.newOwner
    case "RoadBuilt":
    case "PlayerTurnEnded":
    case "TurnAdvanced":
    case "GameEnded":
      return null
    default:
      return (event as { player: PlayerId }).player
  }
}

/** 霧ありの進行中に、視界外のマスのものだけ 0 に伏せてよい戦闘補正の内訳（M5a-T04-fix1 S03）。 */
const MASKABLE_COMBAT_FIELDS: ReadonlySet<string> = new Set([
  "forestReduction",
  "defenseReduction",
  "hillBonus",
  "attackerForestReduction",
  "attackerDefenseReduction",
])

/** キーの順序に依らない構造的な等価。 */
function f6DeepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const ka = Object.keys(a).filter((k) => (a as Record<string, unknown>)[k] !== undefined)
  const kb = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined)
  if (ka.length !== kb.length) return false
  return ka.every((k) => f6DeepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
}

/**
 * 閲覧者 p に見せたイベント shown が、元のイベント original の閲覧者向けの姿として許されるか（seq を除く内容の一致）。
 * 全公開（霧なし・決着後）は seq を含めて完全一致。霧ありの進行中は、戦闘補正の内訳を 0 に伏せることと、相手の回復を
 * 部隊ごとの合計（段階 sourceKind なし、回復量は操作前の HP から最終 HP までの差）にすることだけを許す。
 */
function f6ShownMatches(shown: GameEvent, original: GameEvent, p: PlayerId, before: EngineState, fullyPublic: boolean): boolean {
  if (shown.kind !== original.kind) return false
  if (fullyPublic) return f6DeepEqual(shown, original)
  const { seq: _s, ...body } = shown as GameEvent & Record<string, unknown>
  const { seq: _o, ...orig } = original as GameEvent & Record<string, unknown>
  if (shown.kind === "MeleeCombatResolved" || shown.kind === "RangedCombatResolved") {
    const keys = new Set([...Object.keys(body), ...Object.keys(orig)])
    for (const k of keys) {
      const sv = (body as Record<string, unknown>)[k]
      const ov = (orig as Record<string, unknown>)[k]
      if (MASKABLE_COMBAT_FIELDS.has(k)) {
        if (!f6DeepEqual(sv, ov) && (sv ?? 0) !== 0) return false
      } else if (!f6DeepEqual(sv, ov)) return false
    }
    return true
  }
  if (shown.kind === "UnitAutoHealed" && original.kind === "UnitAutoHealed" && original.owner !== p) {
    const { amount: sa, sourceKind: _ss, ...sRest } = body as Record<string, unknown>
    const { amount: oa, sourceKind: _os, ...oRest } = orig as Record<string, unknown>
    if (!f6DeepEqual(sRest, oRest)) return false
    const beforeHp = before.units[original.unitId]?.hp
    return sa === oa || (beforeHp !== undefined && sa === original.newHp - beforeHp)
  }
  return f6DeepEqual(body, orig)
}

/**
 * 勢力 p に残したイベント kept が、視界外の変化・相手の秘匿数値を漏らしていないか、自軍と公開のイベントを伏せていないかを確かめ、
 * 問題の説明を返す（なければ空）。視界・1歩外はモデルの観測射影（遷移の前 expBefore・後 expAfter）から取る。
 */
export function f6EventLeaks(
  events: readonly GameEvent[],
  kept: readonly GameEvent[],
  p: PlayerId,
  before: EngineState,
  after: EngineState,
  expBefore: F6State,
  expAfter: F6State,
): string[] {
  const problems: string[] = []
  const fullyPublic = !after.config.fogEnabled || after.status === "Finished"
  // M14-A1-M1: 霧ありの進行中は、閲覧者向けイベントの seq を可視イベントだけから 0 始まりで付け直す（生の seq は伏せたイベントの
  // 件数を数えられる）。元のイベントとの対応は seq ではなく内容（種別・本体。戦闘補正マスクと相手の集約回復だけは許容差）で一対一に取る。
  if (!fullyPublic) {
    const seqs = kept.map((e) => e.seq)
    const expected = kept.map((_, i) => i)
    if (seqs.some((v, i) => v !== expected[i])) {
      problems.push(`${p}: 霧ありの進行中なのに公開 seq が可視イベントだけの 0 始まりの連番でない（${JSON.stringify(seqs)}）`)
    }
  }
  const matchedOf = new Map<GameEvent, GameEvent>()
  const originalIndexOf = new Map<GameEvent, number>()
  const used = new Set<GameEvent>()
  for (const shown of kept) {
    const original = events.find((e) => !used.has(e) && f6ShownMatches(shown, e, p, before, fullyPublic))
    if (original === undefined) {
      const sameKind = events.some((e) => e.kind === shown.kind)
      problems.push(
        sameKind
          ? `${p}: ${shown.kind}#${shown.seq} を書き換えた（元のイベントと内容が一致しない。許容は戦闘補正マスクと相手の集約回復だけ）`
          : `${p}: 元のイベントにないイベントを返した（${shown.kind}#${shown.seq}）`,
      )
      continue
    }
    used.add(original)
    matchedOf.set(shown, original)
    originalIndexOf.set(original, events.indexOf(original))
    if (!fullyPublic && shown.kind === "UnitAutoHealed" && shown.owner !== p && "sourceKind" in shown) {
      problems.push(`${p} に ${shown.kind}#${shown.seq} が漏れた（相手の回復の段階 sourceKind）`)
    }
  }
  // 順序: 相手の集約回復（部隊 ID 順に並べ替えてよい）以外は、元のイベントの順序を保つ。相手の集約回復のスロットは、期待される最終回復の
  // 元の位置（healOrigIndices、昇順）を先頭から順に割り当てて、他のイベントとの前後関係を厳密に確かめる。
  const healOrigIndices: number[] = []
  if (!fullyPublic) {
    const sightAfterForOrder = sightOfModel(expAfter, p)
    const lastIndexByUnit = new Map<UnitId, number>()
    events.forEach((e, idx) => {
      if (e.kind !== "UnitAutoHealed" || e.owner === p) return
      if (!sightAfterForOrder.has(e.tileId) || after.units[e.unitId]?.hp !== e.newHp) return
      lastIndexByUnit.set(e.unitId, idx)
    })
    healOrigIndices.push(...[...lastIndexByUnit.values()].sort((a, b) => a - b))
  }
  let healCursor = 0
  let last = -1
  for (const shown of kept) {
    const original = matchedOf.get(shown)
    if (original === undefined) continue
    let i: number | undefined
    if (!fullyPublic && original.kind === "UnitAutoHealed" && original.owner !== p) {
      i = healOrigIndices[healCursor++]
      if (i === undefined) continue
    } else {
      i = originalIndexOf.get(original) as number
    }
    if (i <= last) problems.push(`${p}: ${shown.kind}#${shown.seq} の順序が元のイベントと違う`)
    last = Math.max(last, i)
  }
  const keptSet = { has: (e: GameEvent): boolean => used.has(e) }
  const describe = (e: GameEvent): string => `${e.kind}#${e.seq}`
  if (!after.config.fogEnabled || after.status === "Finished") {
    for (const e of events) if (!keptSet.has(e)) problems.push(`${p}: 全公開（霧なしか決着）なのに ${describe(e)} を伏せた`)
    return problems
  }
  const visAfter = visibleOfModel(expAfter, p)
  const sightBefore = sightOfModel(expBefore, p)
  const sightAfter = sightOfModel(expAfter, p)
  const inSight = (t: number): boolean => sightBefore.has(t) || sightAfter.has(t)
  // 視界外のマスの戦闘補正内訳（森・防衛施設・丘）を残していないか（M5a-T04-fix1 S03）。
  const visBefore = visibleOfModel(expBefore, p)
  const seenTile = (t: number | undefined): boolean => t !== undefined && (visBefore.has(t) || visAfter.has(t))
  for (const shown of kept) {
    if (shown.kind !== "MeleeCombatResolved" && shown.kind !== "RangedCombatResolved") continue
    if (!seenTile(shown.targetTile) && ((shown.forestReduction ?? 0) !== 0 || (shown.defenseReduction ?? 0) !== 0)) {
      problems.push(`${p} に ${describe(shown)} が漏れた（視界外の標的マス ${shown.targetTile} の森・防衛施設の補正）`)
    }
    const from = shown.kind === "MeleeCombatResolved" ? before.units[shown.attackerId]?.pos : shown.fromTile
    const fromLeak = (shown.hillBonus ?? 0) !== 0 ||
      (shown.kind === "RangedCombatResolved" && (shown.attackerForestReduction !== 0 || shown.attackerDefenseReduction !== 0))
    if (!seenTile(from) && fromLeak) problems.push(`${p} に ${describe(shown)} が漏れた（視界外の攻撃元マス ${String(from)} の補正）`)
  }
  const ownerOfUnit = (id: string): PlayerId | null => (before.units[id] ?? after.units[id])?.owner ?? null
  for (const e of events) {
    const actor = actorOf(e, before, after)
    const mine = actor === p || PUBLIC_EVENTS.has(e.kind) ||
      ((e.kind === "MeleeCombatResolved" || e.kind === "RangedCombatResolved") && ownerOfUnit(e.defenderId) === p) ||
      (e.kind === "FacilityDestroyed" && e.previousOwner === p)
    if (mine) {
      if (!keptSet.has(e)) problems.push(`${p}: 自軍か公開の ${describe(e)} を伏せた`)
      continue
    }
    if (!keptSet.has(e)) continue
    let leak: string | null = null
    if (ECONOMY_EVENTS.has(e.kind)) leak = "相手の経済の数値（資金・科学・コスト）"
    else if (e.kind === "UnitStepped" && !visAfter.has(e.to)) leak = `視界外の移動先 ${e.to}`
    else if ((e.kind === "MeleeCombatResolved" || e.kind === "RangedCombatResolved") && !inSight(e.targetTile)) leak = `1歩外の外の戦闘 ${e.targetTile}`
    else if (e.kind === "UnitDefeated" && !inSight(e.atTile)) leak = `1歩外の外の撃破 ${e.atTile}`
    else if (e.kind === "UnitAutoHealed" && !sightAfter.has(e.tileId)) leak = `1歩外の外の回復 ${e.tileId}`
    else if ((e.kind === "RoadBuilt" || e.kind === "TilesCapturedAtTurnEnd" || e.kind === "FacilityDestroyed") && !visAfter.has(e.tileId)) {
      leak = `視界外のマスの変化 ${e.tileId}`
    } else if (e.kind === "TechSpread" && e.capitalDefenseGranted && !visAfter.has(after.board.capitals[otherPlayer(p)])) {
      leak = "視界外の相手首都への防衛施設の付与"
    }
    if (leak !== null) problems.push(`${p} に ${describe(e)} が漏れた（${leak}）`)
  }
  problems.push(...f6OpponentHealProblems(events, kept, p, before, after, sightAfter))
  return problems
}

type HealEvent = Extract<GameEvent, { kind: "UnitAutoHealed" }>

/**
 * 霧ありの進行中、相手部隊の回復について期待される可視イベント列を正本ルールから組み立て、kept の相手回復と完全一致するかを
 * 確かめる（M14-A1-M1）。期待は、操作後の1歩外の範囲（モデルの sightAfter）内のマスにいて操作後の HP（after）に到達した部隊ごとに
 * ちょうど1件で、回復量は操作前の HP から最終 HP までの合計差、段階 sourceKind は持たない。並びは相手回復のスロットの中で
 * sortedUnitIds 順。中間段階の追加（件数過剰）・最終段階だけの回復量への差し替え（合計量の不一致）・可視の集約回復の削除（欠落）・
 * 並びの違いを検出する。
 */
function f6OpponentHealProblems(
  events: readonly GameEvent[],
  kept: readonly GameEvent[],
  p: PlayerId,
  before: EngineState,
  after: EngineState,
  sightAfter: ReadonlySet<number>,
): string[] {
  const problems: string[] = []
  const expectedByUnit = new Map<UnitId, HealEvent>()
  for (const e of events) {
    if (e.kind !== "UnitAutoHealed" || e.owner === p) continue
    if (!sightAfter.has(e.tileId) || after.units[e.unitId]?.hp !== e.newHp) continue
    // 同じ部隊の最終 HP に届く回復が複数あっても、期待は部隊あたり1件（最後のもの）だけ。
    const beforeHp = before.units[e.unitId]?.hp ?? e.newHp - e.amount
    const { sourceKind: _hidden, seq: _seq, ...rest } = e
    expectedByUnit.set(e.unitId, { ...rest, amount: e.newHp - beforeHp, seq: 0 } as HealEvent)
  }
  const shownHeals = kept.filter((e): e is HealEvent => e.kind === "UnitAutoHealed" && e.owner !== p)
  const describe = (e: GameEvent): string => `${e.kind}#${e.seq}`
  const seenUnits = new Set<UnitId>()
  for (const shown of shownHeals) {
    const expected = expectedByUnit.get(shown.unitId)
    if (expected === undefined) {
      problems.push(`${p} に ${describe(shown)} が漏れた（期待しない相手の回復 ${shown.unitId}。最終 HP に届かない段階か1歩外の外）`)
      continue
    }
    if (seenUnits.has(shown.unitId)) {
      problems.push(`${p} に ${describe(shown)} が漏れた（相手の部隊 ${shown.unitId} の回復が複数件。回復段階の件数は部隊ごとに1件へ集約する）`)
      continue
    }
    seenUnits.add(shown.unitId)
    // 段階 sourceKind の残存は f6EventLeaks の照合ループで報告する（ここでは本体だけ比べる）。
    const { seq: _s, sourceKind: _k, ...body } = shown as HealEvent & Record<string, unknown>
    const { seq: _e, ...want } = expected as HealEvent & Record<string, unknown>
    if (!f6DeepEqual(body, want)) {
      problems.push(
        `${p}: ${describe(shown)} を書き換えた（相手の集約回復は合計量 ${String(expected.amount)}・最終 HP ${expected.newHp} の1件。` +
          `実際は回復量 ${String(shown.amount)}・HP ${shown.newHp}）`,
      )
    }
  }
  for (const [unitId, expected] of expectedByUnit) {
    if (!seenUnits.has(unitId)) problems.push(`${p}: 可視の相手の集約回復 ${expected.kind}（${unitId}）を伏せた（欠落）`)
  }
  const shownOrder = shownHeals.map((e) => e.unitId)
  const order = sortedUnitIds(Object.fromEntries(shownOrder.map((id) => [id, after.units[id]])) as Record<UnitId, TurnUnit>)
  const sorted = [...shownOrder].sort((a, b) => order.indexOf(a) - order.indexOf(b))
  if (shownOrder.some((id, i) => id !== sorted[i])) {
    problems.push(`${p}: 相手の集約回復の順序が部隊 ID 順でない（${JSON.stringify(shownOrder)}）`)
  }
  return problems
}

// ---- 再生 ----

function describeError(error: unknown): string {
  return error instanceof EngineDivergence
    ? error.message
    : error instanceof F6ProjectionError || error instanceof F5ProjectionError
      ? `射影できない状態: ${error.message}`
      : `エンジンの例外: ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}`
}

function detectInstance(trace: ItfTrace): F6InstanceName {
  const { module } = localVariables(trace.states[0] as ItfState)
  if (!Object.hasOwn(F6_INSTANCES, module)) throw new F6ReplayError(`知らない F6 のモジュールです: ${module || "（接頭辞なし）"}`)
  return module as F6InstanceName
}

function detectSource(states: readonly ItfState[]): "mbt" | "tlc" {
  const withMbt = states.filter((state) => state.mbt !== undefined).length
  if (withMbt !== 0 && withMbt !== states.length) throw new F6ReplayError(`mbt 情報が ${states.length} 状態のうち ${withMbt} 状態にしかありません`)
  return withMbt === 0 ? "tlc" : "mbt"
}

/** 遷移後の状態の TS 拡張の検査（両勢力の PlayerObservation・God の全公開）。 */
function checkExtensions(engine: F6EngineAdapter, state: EngineState): void {
  for (const p of PLAYER_IDS) checkF6ObservationExtensions(state, p, engine.projectObservation(state, p))
  const god = engine.projectObservation(state, "God")
  const tiles = state.board.graph.tileIds
  const alive = Object.values(state.units).filter((u) => u.hp > 0).map((u) => u.id).sort()
  if (!tiles.every((t) => god.tiles[t]?.visibility === "Visible") || PLAYER_IDS.some((q) => !god.economy[q].shown) ||
    JSON.stringify(Object.keys(god.units).sort()) !== JSON.stringify(alive) || god.vpBreakdown !== state.vpBreakdown) {
    throw new EngineDivergence("God の観測が全公開ではない")
  }
}

export function replayF6Trace(loaded: LoadedF6Trace, options: F6ReplayOptions = {}): F6ReplayResult {
  const { engine = CORE_F6_ENGINE, regressionDir = DEFAULT_REGRESSION_DIR, checkPermissions: permissions = true } = options
  const { states } = loaded.trace
  const source = detectSource(states)
  const instance = options.instance ?? detectInstance(loaded.trace)
  const { maxTurns, fogEnabled } = F6_INSTANCES[instance]
  const config = f6RuleConfig(maxTurns, fogEnabled)
  const checkerSteps = source === "tlc" ? stepsFromChecker(loaded, instance) : undefined

  const steps: F6ReplayStep[] = []
  let mismatch: F6ReplayMismatch | undefined
  let before: F6State | undefined
  let current: EngineState | undefined

  for (const [index, modelStep] of states.entries()) {
    const expectedState = decodeF6ModelState(modelStep)
    const step = checkerSteps?.[index] ?? f5StepFromMbt(index, modelStep.mbt as MbtInfo)
    if (index === 0 && step.action !== "init") throw new F6ReplayError(`状態0の操作が init ではありません: ${step.action}`)
    if (index > 0 && step.action === "init") throw new F6ReplayError(`ステップ${index}: init は最初のステップだけ`)
    checkStepAllowed(index, step, before, instance)
    checkF5PreSnapshot(index, modelStep, step, before, F6_FOG_KEYS)
    const expected: F6Observed = { state: expectedState, summary: decodeF5ModelSummary(modelStep, F6_FOG_KEYS) }

    let actual: F6Observed | null = null
    let error: string | null = null
    let events: readonly GameEvent[] = []
    let differences: CanonicalDifference[] = []
    const hiddenEvents: Record<string, number> = {}
    try {
      let performed: Performed
      if (current === undefined) {
        performed = { state: engine.createInitialState(config), events: [] }
      } else {
        if (permissions && before !== undefined) checkPermissions(engine, instance, before, current)
        performed = performF5Step(engine, current, step)
      }
      events = performed.events
      actual = {
        state: projectF6EngineState(performed.state, engine.projectObservation),
        summary: projectF5EngineSummary(step.action, current, performed.events),
      }
      differences = diffF6(expected, actual)
      if (differences.length === 0) {
        if (performed.state.config.fogEnabled !== fogEnabled) {
          throw new EngineDivergence(`設定 fogEnabled = ${performed.state.config.fogEnabled} がインスタンスの FOG_ENABLED = ${fogEnabled} と違う`)
        }
        checkExtensions(engine, performed.state)
        if (current !== undefined && before !== undefined) {
          for (const p of PLAYER_IDS) {
            const kept = engine.projectEventsForPlayer(performed.events, p, current, performed.state)
            const leaks = f6EventLeaks(performed.events, kept, p, current, performed.state, before, expectedState)
            if (leaks.length > 0) throw new EngineDivergence(`イベントフィルタ: ${leaks.join(" / ")}`)
            hiddenEvents[p] = performed.events.length - kept.length
          }
        }
      }
      current = performed.state
    } catch (thrown) {
      error = describeError(thrown)
    }
    if (error !== null || differences.length > 0) {
      mismatch = { stepIndex: index, step, expected, actual, differences: error === null ? differences : [], error }
      break
    }
    steps.push({ index, step, events, hiddenEvents, ...expected })
    before = expectedState
  }

  const result: F6ReplayResult = {
    ok: mismatch === undefined,
    name: loaded.name,
    source,
    instance,
    maxTurns,
    fogEnabled,
    totalSteps: states.length,
    comparedSteps: steps.length,
    steps,
    ...(mismatch === undefined ? {} : { mismatch }),
  }
  if (mismatch === undefined || regressionDir === null) return result
  return { ...result, regression: saveF6Regression(regressionDir, loaded, result) }
}

// ---- 不一致の保存 ----

function keepUnserializable(_key: string, value: unknown): unknown {
  if (value === undefined) return "<undefined>"
  if (typeof value === "number" && !Number.isFinite(value)) return `<${value}>`
  return value
}

function contentHash(text: string): string {
  const { vars, states } = parseStrictItfJson(text, "ITF") as { vars: unknown; states: unknown }
  return createHash("sha256").update(JSON.stringify({ vars, states })).digest("hex").slice(0, 8)
}

/** 失敗した元のITFと、失敗ステップ・期待・実際・差分のJSONを書き出す（tests/regressions/itf と同じ形式）。 */
export function saveF6Regression(dir: string, loaded: LoadedF6Trace, result: F6ReplayResult): F6RegressionPaths {
  const { mismatch } = result
  if (mismatch === undefined) throw new F6ReplayError(`${result.name}: 一致しているので保存する不一致がありません`)
  const safeName = loaded.name.replace(/[^A-Za-z0-9_-]+/g, "_")
  const base = `${result.instance}--${safeName}--step${String(mismatch.stepIndex).padStart(2, "0")}--${contentHash(loaded.text)}`
  const itfPath = join(dir, `${base}.itf.json`)
  const diffPath = join(dir, `${base}.diff.json`)
  const diff = {
    trace: loaded.name, itfFile: basename(itfPath), source: result.source, instance: result.instance, maxTurns: result.maxTurns,
    fogEnabled: result.fogEnabled, totalSteps: result.totalSteps, ...mismatch,
  }
  mkdirSync(dir, { recursive: true })
  writeFileSync(itfPath, loaded.text)
  writeFileSync(diffPath, `${JSON.stringify(diff, keepUnserializable, 2)}\n`)
  return { itfPath, diffPath }
}

