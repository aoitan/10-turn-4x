// M8a-2 F8（formal/f8_round_end_balance.qnt・formal/witnesses/f8_witnesses.qnt）の ITF トレース
// （--mbt ランダムトレースおよび TLC Witness フィクスチャ）を本物の TS エンジン（src/core/engine.ts）で再生し、
// 毎ステップの観測・M8固有変数・許可操作集合の一致を確かめる。
import { readFileSync } from "node:fs"
import { basename } from "node:path"
import {
  additionalResearch,
  attackUnit,
  buildFacility,
  chooseRuinsReward,
  createInitialState,
  endPlayerTurn,
  rangedAttackUnit,
  recruitUnit,
  stepUnit,
  unlockTech,
} from "../../src/core/engine.ts"
import type { CommandResult, EngineState } from "../../src/core/engine.ts"
import type { GameEvent } from "../../src/core/events.ts"
import type { BoardPreset } from "../../src/core/map-graph.ts"
import { drawRuinsCandidates, getRuinsRewardPool } from "../../src/core/ruins.ts"
import { createRuleConfig } from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import { FACILITY_TYPES, TECH_IDS } from "../../src/core/types.ts"
import type { FacilityType, TechId, TileId, UnitId } from "../../src/core/types.ts"
import { classifyF8Transitions, f8Successors } from "../../scripts/f8-witness-checker.mjs"
import { parseStrictItfJson } from "../../scripts/itf-strict.mjs"
import { F8_INSTANCES, F8_UNIT_IDS, f8BoardOf, f8RuleConfig } from "./f8-model.ts"
import type { F8InstanceName } from "./f8-model.ts"
import { asBool, asInt, asStr, asVariant, parseItfTraceText } from "./itf-parser.ts"
import type { ItfTrace, MbtInfo } from "./itf-parser.ts"
import { decodeF8ModelState, diffF8, projectF8EngineState } from "./f8-state-projection.ts"
import type { F8PendingChoice, F8State } from "./f8-state-projection.ts"
import type { CanonicalDifference } from "./state-projection.ts"

export interface F8EngineAdapter {
  readonly createInitialState: (config: RuleConfig, board: BoardPreset) => EngineState
  readonly stepUnit: (state: EngineState, unitId: UnitId, toTile: TileId) => CommandResult
  readonly attackUnit: (state: EngineState, unitId: UnitId, targetTile: TileId) => CommandResult
  readonly rangedAttackUnit: (state: EngineState, unitId: UnitId, targetTile: TileId) => CommandResult
  readonly buildFacility: (state: EngineState, unitId: UnitId, facility: FacilityType) => CommandResult
  readonly recruitUnit: (state: EngineState) => CommandResult
  readonly unlockTech: (state: EngineState, tech: TechId) => CommandResult
  readonly additionalResearch: (state: EngineState) => CommandResult
  readonly endPlayerTurn: (state: EngineState) => CommandResult
  readonly chooseRuinsReward: (state: EngineState, choiceIndex: number) => CommandResult
}

export const CORE_F8_ENGINE: F8EngineAdapter = {
  createInitialState: (config, board) => createInitialState(board.boardId, config, board),
  stepUnit,
  attackUnit,
  rangedAttackUnit,
  buildFacility,
  recruitUnit: (state) => recruitUnit(state),
  unlockTech,
  additionalResearch,
  endPlayerTurn,
  chooseRuinsReward,
}

export type F8Step =
  | { readonly action: "init" }
  | { readonly action: "StepMove"; readonly unit: string; readonly to: number }
  | { readonly action: "MeleeAttack"; readonly unit: string; readonly target: number; readonly crit: boolean }
  | { readonly action: "RangedAttack"; readonly unit: string; readonly target: number }
  | { readonly action: "BuildFacility"; readonly unit: string; readonly facility: FacilityType }
  | { readonly action: "Recruit" }
  | { readonly action: "UnlockTech"; readonly tech: TechId }
  | { readonly action: "AdditionalResearch"; readonly fumble: boolean }
  | { readonly action: "EndPlayerTurn" }
  | { readonly action: "ChooseRuinsReward"; readonly choiceIndex: number }
  | { readonly action: "stayFinished" }

export interface LoadedF8Trace {
  readonly name: string
  readonly text: string
  readonly trace: ItfTrace
}

export interface F8ReplayStep {
  readonly index: number
  readonly step: F8Step
  readonly state: F8State
  readonly events: readonly GameEvent[]
}

export interface F8ReplayMismatch {
  readonly stepIndex: number
  readonly step: F8Step
  readonly differences: readonly CanonicalDifference[]
  readonly error: string | null
}

export interface F8ReplayResult {
  readonly ok: boolean
  readonly name: string
  readonly instance: F8InstanceName
  readonly totalSteps: number
  readonly comparedSteps: number
  readonly steps: readonly F8ReplayStep[]
  readonly mismatch?: F8ReplayMismatch
}

export function loadF8Trace(path: string): LoadedF8Trace {
  const text = readFileSync(path, "utf8")
  return { name: basename(path).replace(/\.itf\.json$/, ""), text, trace: parseItfTraceText(text, basename(path)) }
}

function withTempConfig(state: EngineState, overrides: Partial<RuleConfig>, fn: (s: EngineState) => CommandResult): CommandResult {
  const cfg = createRuleConfig({ ...state.config, ...overrides })
  const res = fn({ ...state, config: cfg })
  if (!res.ok) return { ...res, state }
  return { ...res, state: { ...res.state, config: state.config } }
}

/** 決定論 PRNG シードを探索し、endPlayerTurn で抽選される 3 択候補 ID 列をモデルと一致させる。 */
function findMatchingRuinsRngSeed(state: EngineState, expectedChoices: readonly F8PendingChoice[]): number | null {
  const pool = getRuinsRewardPool(state.config)
  const count = state.config.ruinsCandidateCount
  const wantLists = expectedChoices.map((c) => c.candidates.map((o) => o.id).join(","))
  for (let seed = 0; seed < 500_000; seed++) {
    let rng = seed
    let matched = true
    for (const want of wantLists) {
      const drawn = drawRuinsCandidates(pool, count, rng)
      rng = drawn.nextRngState
      if (drawn.candidates.map((c) => c.id).join(",") !== want) {
        matched = false
        break
      }
    }
    if (matched) return seed
  }
  return null
}

function f8StepFromMbt(index: number, mbt: MbtInfo | undefined): F8Step {
  if (!mbt) throw new Error(`状態${index} に mbt メタデータがありません`)
  const p = mbt.nondetPicks
  switch (mbt.actionTaken) {
    case "init":
      return { action: "init" }
    case "StepMove":
      return { action: "StepMove", unit: asStr(p.get("id")!), to: Number(asInt(p.get("dst")!)) }
    case "MeleeAttack":
      return { action: "MeleeAttack", unit: asStr(p.get("id")!), target: Number(asInt(p.get("target")!)), crit: asBool(p.get("crit")!) }
    case "RangedAttack":
      return { action: "RangedAttack", unit: asStr(p.get("id")!), target: Number(asInt(p.get("target")!)) }
    case "BuildFacility": {
      const tag = asVariant(p.get("kind")!).tag
      const fac = tag.replace(/Facility$/, "") as FacilityType
      return { action: "BuildFacility", unit: asStr(p.get("id")!), facility: fac }
    }
    case "Recruit":
      return { action: "Recruit" }
    case "UnlockTech":
      return { action: "UnlockTech", tech: asStr(p.get("tech")!) as TechId }
    case "AdditionalResearch":
      return { action: "AdditionalResearch", fumble: asBool(p.get("fumble")!) }
    case "EndPlayerTurn":
      return { action: "EndPlayerTurn" }
    case "ChooseRuinsReward":
      return { action: "ChooseRuinsReward", choiceIndex: Number(asInt(p.get("choiceIndex")!)) }
    case "stayFinished":
      return { action: "stayFinished" }
    default:
      throw new Error(`未知の mbt actionTaken: ${mbt.actionTaken}`)
  }
}

function f8StepsFromChecker(instKey: F8InstanceName, text: string): F8Step[] {
  const { transitions } = classifyF8Transitions(parseStrictItfJson(text, instKey).states, instKey)
  return [
    { action: "init" },
    ...transitions.map((t): F8Step => {
      if (t.kind === "move") return { action: "StepMove", unit: t.unit, to: t.to }
      if (t.kind === "attack") return { action: "MeleeAttack", unit: t.unit, target: t.to, crit: t.crit === true }
      if (t.kind === "ranged") return { action: "RangedAttack", unit: t.unit, target: t.to }
      if (t.kind === "build") return { action: "BuildFacility", unit: t.unit, facility: t.facility as FacilityType }
      if (t.kind === "recruit") return { action: "Recruit" }
      if (t.kind === "unlock") return { action: "UnlockTech", tech: t.tech as TechId }
      if (t.kind === "research") return { action: "AdditionalResearch", fumble: t.fumble }
      if (t.kind === "end" || t.kind === "capture") return { action: "EndPlayerTurn" }
      if (t.kind === "choose") return { action: "ChooseRuinsReward", choiceIndex: t.choiceIndex }
      return { action: "stayFinished" }
    }),
  ]
}

function performF8Step(engine: F8EngineAdapter, current: EngineState, step: F8Step, expectedState: F8State): CommandResult {
  switch (step.action) {
    case "init":
      return { ok: true, state: current, events: [] }
    case "StepMove":
      return engine.stepUnit(current, step.unit as UnitId, step.to)
    case "MeleeAttack":
      return withTempConfig(current, { critRatePercent: step.crit ? 100 : 0 }, (s) => engine.attackUnit(s, step.unit as UnitId, step.target))
    case "RangedAttack":
      return engine.rangedAttackUnit(current, step.unit as UnitId, step.target)
    case "BuildFacility":
      return engine.buildFacility(current, step.unit as UnitId, step.facility)
    case "Recruit":
      return engine.recruitUnit(current)
    case "UnlockTech":
      return engine.unlockTech(current, step.tech)
    case "AdditionalResearch":
      return withTempConfig(current, { researchFumbleRatePercent: step.fumble ? 100 : 0 }, (s) => engine.additionalResearch(s))
    case "EndPlayerTurn": {
      let prepared = current
      if (expectedState.f8Phase === "F8RuinsRewardChoice" && expectedState.pendingRuinsChoices.length > 0 && current.config.ruinsTribePoolEnabled) {
        const seed = findMatchingRuinsRngSeed(current, expectedState.pendingRuinsChoices)
        if (seed !== null) prepared = { ...current, rngState: seed }
      }
      return engine.endPlayerTurn(prepared)
    }
    case "ChooseRuinsReward":
      return engine.chooseRuinsReward(current, step.choiceIndex)
    case "stayFinished":
      return { ok: true, state: current, events: [] }
  }
}

function withReserveUnits(state: F8State): Parameters<typeof f8Successors>[1] {
  const units: Record<string, unknown> = {}
  for (const id of F8_UNIT_IDS) {
    units[id] = state.units[id]
      ? { ...state.units[id], deployed: true }
      : { owner: id.startsWith("A") ? "A" : "B", pos: -1, hp: 0, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [], stationedAtTurnStart: -1, newlyRecruited: false, deployed: false }
  }
  return { ...state, units } as unknown as Parameters<typeof f8Successors>[1]
}

function checkPermissions(engine: F8EngineAdapter, inst: F8InstanceName, before: F8State, current: EngineState): void {
  if (before.status !== "Playing") return
  const modelSucc = f8Successors(inst, withReserveUnits(before))
  const meta = F8_INSTANCES[inst]
  const has = (pred: (t: { kind: string; unit?: string; to?: number; facility?: string; tech?: string; choiceIndex?: number }) => boolean): boolean =>
    modelSucc.some((c: { transition: any }) => pred(c.transition))

  if (before.f8Phase === "F8RuinsRewardChoice") {
    const candCount = before.pendingRuinsChoices[0]?.candidates.length ?? 0
    for (let i = 0; i < candCount; i++) {
      const r = engine.chooseRuinsReward(current, i)
      if (r.ok !== has((t) => t.kind === "choose" && t.choiceIndex === i)) {
        throw new Error(`選択権限不一致: choiceIndex=${i}, ts=${r.ok}`)
      }
    }
    if (engine.endPlayerTurn(current).ok) throw new Error("選択フェーズ中に endPlayerTurn が許可された")
    return
  }

  for (const uid of meta.plottable) {
    for (const tile of current.board.graph.tileIds) {
      const mRes = engine.stepUnit(current, uid as UnitId, tile)
      if (mRes.ok !== has((t) => t.kind === "move" && t.unit === uid && t.to === tile)) {
        throw new Error(`移動権限不一致: ${uid}->${tile}, ts=${mRes.ok}`)
      }
      const aRes = withTempConfig(current, { critRatePercent: 0 }, (s) => engine.attackUnit(s, uid as UnitId, tile))
      if (aRes.ok !== has((t) => t.kind === "attack" && t.unit === uid && t.to === tile)) {
        throw new Error(`近接攻撃権限不一致: ${uid}->${tile}, ts=${aRes.ok}`)
      }
      const rRes = engine.rangedAttackUnit(current, uid as UnitId, tile)
      if (rRes.ok !== has((t) => t.kind === "ranged" && t.unit === uid && t.to === tile)) {
        throw new Error(`長距離攻撃権限不一致: ${uid}->${tile}, ts=${rRes.ok}`)
      }
    }
    if (meta.builders.includes(before.activePlayer)) {
      for (const fac of FACILITY_TYPES) {
        const bRes = engine.buildFacility(current, uid as UnitId, fac)
        if (bRes.ok !== has((t) => t.kind === "build" && t.unit === uid && t.facility === fac)) {
          throw new Error(`建設権限不一致: ${uid}@${fac}, ts=${bRes.ok}`)
        }
      }
    }
  }
  for (const tech of meta.unlockable) {
    if (!TECH_IDS.includes(tech as TechId)) continue
    const uRes = engine.unlockTech(current, tech as TechId)
    if (uRes.ok !== has((t) => t.kind === "unlock" && t.tech === tech)) {
      throw new Error(`解禁権限不一致: ${tech}, ts=${uRes.ok}`)
    }
  }
  if (meta.researchers.includes(before.activePlayer)) {
    const res = withTempConfig(current, { researchFumbleRatePercent: 0 }, (s) => engine.additionalResearch(s))
    if (res.ok !== has((t) => t.kind === "research")) {
      throw new Error(`追加研究権限不一致: ts=${res.ok}`)
    }
  }
  if (!engine.endPlayerTurn(current).ok) throw new Error("PlayerTurn で endPlayerTurn が拒否された")
}

export function replayF8Trace(
  loaded: LoadedF8Trace,
  options: { readonly instance?: F8InstanceName; readonly engine?: F8EngineAdapter; readonly permissions?: boolean } = {},
): F8ReplayResult {
  const { states } = loaded.trace
  const hasMbt = states[0]?.mbt !== undefined
  const instance = options.instance ?? (hasMbt ? "f8_mbt" : "f8_witnesses_main")
  const meta = F8_INSTANCES[instance]
  const engine = options.engine ?? CORE_F8_ENGINE
  const checkerSteps = hasMbt ? undefined : f8StepsFromChecker(instance, loaded.text)
  const checkPerms = options.permissions ?? true

  let current: EngineState | undefined
  let beforeState: F8State | undefined
  const steps: F8ReplayStep[] = []
  let mismatch: F8ReplayMismatch | undefined

  for (const [index, itfState] of states.entries()) {
    const expectedState = decodeF8ModelState(itfState)
    const step = checkerSteps?.[index] ?? f8StepFromMbt(index, itfState.mbt)
    let differences: CanonicalDifference[] = []
    let error: string | null = null
    let events: readonly GameEvent[] = []
    try {
      if (current === undefined) {
        current = engine.createInitialState(f8RuleConfig(meta.maxTurns), f8BoardOf(meta.board))
      } else {
        if (checkPerms && beforeState !== undefined && meta.trafficCap === "NO_TRAFFIC_CAP") {
          checkPermissions(engine, instance, beforeState, current)
        }
        const performed = performF8Step(engine, current, step, expectedState)
        if (!performed.ok) {
          throw new Error(`操作 ${step.action} が拒否された: ${performed.reason}${performed.detail ? ` (${performed.detail})` : ""}`)
        }
        current = performed.state
        events = performed.events
      }
      const actualState = projectF8EngineState(current)
      differences = diffF8(expectedState, actualState)
    } catch (thrown) {
      error = thrown instanceof Error ? thrown.message : String(thrown)
    }
    if (error !== null || differences.length > 0) {
      mismatch = { stepIndex: index, step, differences, error }
      break
    }
    steps.push({ index, step, state: expectedState, events })
    beforeState = expectedState
  }

  return {
    ok: mismatch === undefined,
    name: loaded.name,
    instance,
    totalSteps: states.length,
    comparedSteps: steps.length,
    steps,
    ...(mismatch ? { mismatch } : {}),
  }
}
