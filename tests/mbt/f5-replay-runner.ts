// M4b F5（formal/f5_tech_ranged.qnt・formal/witnesses/f5_witnesses.qnt・tests/mbt/models/f5_ranged_mbt.qnt）の ITF トレースを
// TS エンジンで1ステップずつ再生し、毎ステップ次の3つを完全一致で比べる（F4 の f4-replay-runner.ts と同じ構成）。
//   1. 観測18項目の状態（tests/mbt/f5-state-projection.ts）
//   2. イベントから組み立てた要約（lastAction のうち操作の詳細・伝播・首都の自動防衛と手番終了の精算）。攻撃前の写し（preAttacker など）は
//      1つ前の状態と照合する
//   3. その状態で許可される操作の集合（PLOTTABLE の部隊の移動・近接・長距離・建設、RECRUITERS の徴兵、UNLOCKERS × UNLOCKABLE の解禁、
//      RESEARCHERS の追加研究、手番終了）。モデル側は独立チェッカー scripts/f5-tech-ranged-witness.mjs の f5Successors
//      （Quint の式を使わない規則の再実装）で列挙する。拒否されるべき操作を TS が受け付けてしまう誤り（戦闘技術なしの長距離・移動後の長距離・
//      航海技術なしの海進入など）は、受け付けた操作の結果だけを比べても見つからないため
//
// 操作の決め方:
// - `--mbt` トレース: mbt::actionTaken と mbt::nondetPicks（id・dst・target・crit・kind・tech・fumble）から決める。ガイド付き step の操作名
//   （PlanMove・SkirmishRanged など）は ACTION_ALIASES で機械の操作名へ読み替える。
// - TLC の Witness 反例（mbt 情報なし）: 独立チェッカーの classifyF5Transitions で連続する状態の差から逆算する。会心の有無で
//   結果が変わらない近接攻撃（crit = null）は lastAction.crit（モデルが選んだ値）を使う。
// 非決定の写像（src/core にテスト用の分岐を入れない）:
// - 近接の会心（crit）: その1回の attackUnit だけ config.critRatePercent を 100 か 0 にして通常のエンジンを呼び、結果の config を元に戻す。
// - 追加研究のファンブル（fumble）: その1回の additionalResearch だけ config.researchFumbleRatePercent を 100 か 0 にして呼び、config を戻す
//   （PRNG はどちらでも1回進む。rngState は射影しない）。
// - 長距離攻撃は会心もなく PRNG も進めない（差し替えない）。
//
// トレースの不備（F5ReplayError）と、エンジンとの不一致（F5ReplayResult.mismatch）は区別する。
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"
import {
  additionalResearch,
  attackUnit,
  buildFacility,
  createInitialState,
  endPlayerTurn,
  getAvailableRecruitTiles,
  rangedAttackUnit,
  recruitUnit,
  stepUnit,
  unlockTech,
} from "../../src/core/engine.ts"
import type { CommandResult, EngineState } from "../../src/core/engine.ts"
import type { GameEvent } from "../../src/core/events.ts"
import { createRuleConfig } from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import { FACILITY_TYPES, TECH_IDS, playerOf } from "../../src/core/types.ts"
import type { FacilityType, TechId, TileId, UnitId } from "../../src/core/types.ts"
import { classifyF5Transitions, f5Successors } from "../../scripts/f5-tech-ranged-witness.mjs"
import { parseStrictItfJson } from "../../scripts/itf-strict.mjs"
import { F5_BOARD, F5_BOARD_LABEL, F5_INSTANCES, F5_UNIT_IDS, f5RuleConfig } from "./f5-model.ts"
import type { F5InstanceName } from "./f5-model.ts"
import { asBool, asInt, asStr, asVariant, localVariables, parseItfTraceText } from "./itf-parser.ts"
import type { ItfState, ItfTrace, ItfValue, MbtInfo } from "./itf-parser.ts"
import { DEFAULT_REGRESSION_DIR } from "./replay-runner.ts"
import {
  F5ProjectionError,
  decodeF5ModelPre,
  decodeF5ModelState,
  decodeF5ModelSummary,
  diffF5,
  projectF5EngineState,
  projectF5EngineSummary,
} from "./f5-state-projection.ts"
import type { F5ModelAction, F5State, F5Summary } from "./f5-state-projection.ts"
import type { CanonicalDifference } from "./state-projection.ts"

/** 再生に使うエンジンの操作。ミューテーションテストでは、ここを壊した版に差し替える。 */
export interface F5EngineAdapter {
  readonly createInitialState: (config: RuleConfig) => EngineState
  readonly stepUnit: (state: EngineState, unitId: UnitId, toTile: TileId) => CommandResult
  readonly attackUnit: (state: EngineState, unitId: UnitId, targetTile: TileId) => CommandResult
  readonly rangedAttackUnit: (state: EngineState, unitId: UnitId, targetTile: TileId) => CommandResult
  readonly buildFacility: (state: EngineState, unitId: UnitId, facility: FacilityType) => CommandResult
  readonly recruitUnit: (state: EngineState) => CommandResult
  readonly unlockTech: (state: EngineState, tech: TechId) => CommandResult
  readonly additionalResearch: (state: EngineState) => CommandResult
  readonly endPlayerTurn: (state: EngineState) => CommandResult
}

export const CORE_F5_ENGINE: F5EngineAdapter = {
  createInitialState: (config) => createInitialState(F5_BOARD_LABEL, config, F5_BOARD),
  stepUnit,
  attackUnit,
  rangedAttackUnit,
  buildFacility,
  recruitUnit: (state) => recruitUnit(state),
  unlockTech,
  additionalResearch,
  endPlayerTurn,
}

/** 設定を1回の操作だけ差し替えて呼び、受け付けたら結果の config を元の設定オブジェクトに戻す（拒否なら入力の状態そのもの）。 */
export function withTemporaryConfig(state: EngineState, overrides: Partial<RuleConfig>, run: (s: EngineState) => CommandResult): CommandResult {
  const config = createRuleConfig({ ...state.config, ...overrides })
  const result = run({ ...state, config })
  if (!result.ok) return { ...result, state }
  return { ...result, state: { ...result.state, config: state.config } }
}

/** 会心の有無を決めた1回の近接攻撃（critRatePercent を 100 / 0 にして呼ぶ）。 */
export function attackWithCrit(engine: F5EngineAdapter, state: EngineState, unitId: UnitId, target: TileId, crit: boolean): CommandResult {
  return withTemporaryConfig(state, { critRatePercent: crit ? 100 : 0 }, (s) => engine.attackUnit(s, unitId, target))
}

/** ファンブルの有無を決めた1回の追加研究（researchFumbleRatePercent を 100 / 0 にして呼ぶ）。 */
export function researchWithFumble(engine: F5EngineAdapter, state: EngineState, fumble: boolean): CommandResult {
  return withTemporaryConfig(state, { researchFumbleRatePercent: fumble ? 100 : 0 }, (s) => engine.additionalResearch(s))
}

/** ガイド付き step（tests/mbt/models/f5_ranged_mbt.qnt・f6_fog_mbt.qnt）の操作名 → 機械の操作名。 */
export const ACTION_ALIASES: Readonly<Record<string, Exclude<F5ModelAction, "init">>> = {
  PlanMove: "StepMove",
  PlanRanged: "RangedAttack",
  PlanBuild: "BuildFacility",
  PlanRecruit: "Recruit",
  PlanUnlock: "UnlockTech",
  PlanResearch: "AdditionalResearch",
  PlanEnd: "EndPlayerTurn",
  SkirmishMove: "StepMove",
  SkirmishMelee: "MeleeAttack",
  SkirmishRanged: "RangedAttack",
  SkirmishBuild: "BuildFacility",
  SkirmishUnlock: "UnlockTech",
  SkirmishResearch: "AdditionalResearch",
  SkirmishEnd: "EndPlayerTurn",
}

/** モデルの1ステップ（エンジンの1操作）。 */
export type F5ModelStep =
  | { readonly action: "init" }
  | { readonly action: "StepMove"; readonly unit: string; readonly to: number }
  | { readonly action: "MeleeAttack"; readonly unit: string; readonly target: number; readonly crit: boolean }
  | { readonly action: "RangedAttack"; readonly unit: string; readonly target: number }
  | { readonly action: "BuildFacility"; readonly unit: string; readonly facility: FacilityType }
  | { readonly action: "Recruit" }
  | { readonly action: "UnlockTech"; readonly tech: TechId }
  | { readonly action: "AdditionalResearch"; readonly fumble: boolean }
  | { readonly action: "EndPlayerTurn" }
  | { readonly action: "stayFinished" }

/** トレース自体の不備。エンジンとの不一致ではない。 */
export class F5ReplayError extends Error {
  override readonly name = "F5ReplayError"
}

export interface LoadedF5Trace {
  readonly name: string
  readonly text: string
  readonly trace: ItfTrace
}

export function parseF5Text(name: string, text: string): LoadedF5Trace {
  return { name, text, trace: parseItfTraceText(text, name) }
}

export function loadF5Trace(path: string): LoadedF5Trace {
  return parseF5Text(basename(path).replace(/\.itf\.json$/, ""), readFileSync(path, "utf8"))
}

export interface F5Observation {
  readonly state: F5State
  readonly summary: F5Summary
}

export interface F5ReplayStep extends F5Observation {
  readonly index: number
  readonly step: F5ModelStep
  /** その操作でエンジンが出したイベント（カバレッジの集計に使う）。 */
  readonly events: readonly GameEvent[]
}

export interface F5ReplayMismatch {
  readonly stepIndex: number
  readonly step: F5ModelStep
  readonly expected: F5Observation
  readonly actual: F5Observation | null
  readonly differences: readonly CanonicalDifference[]
  readonly error: string | null
}

export interface F5RegressionPaths {
  readonly itfPath: string
  readonly diffPath: string
}

export interface F5ReplayResult {
  readonly ok: boolean
  readonly name: string
  readonly source: "mbt" | "tlc"
  readonly instance: F5InstanceName
  readonly maxTurns: number
  readonly totalSteps: number
  readonly comparedSteps: number
  readonly steps: readonly F5ReplayStep[]
  readonly mismatch?: F5ReplayMismatch
  readonly regression?: F5RegressionPaths
}

export interface F5ReplayOptions {
  readonly engine?: F5EngineAdapter
  readonly instance?: F5InstanceName
  /** 不一致の保存先。null なら保存しない。既定は DEFAULT_REGRESSION_DIR（tests/regressions/itf）。 */
  readonly regressionDir?: string | null
  /** 許可される操作の集合の照合（既定 true）。 */
  readonly checkPermissions?: boolean
}

// ---- 操作の決定 ----

const FACILITY_FROM_MODEL: Readonly<Record<string, FacilityType>> = {
  EconomicFacility: "Economic",
  ScienceFacility: "Science",
  DefenseFacility: "Defense",
}

const asTech = (index: number, value: string): TechId => {
  if (!(TECH_IDS as readonly string[]).includes(value)) throw new F5ReplayError(`ステップ${index}: 知らない技術です: ${value}`)
  return value as TechId
}

/** --mbt トレースの1状態の mbt 情報から操作を決める（F6 の照合でも使う）。 */
export function f5StepFromMbt(index: number, mbt: MbtInfo): F5ModelStep {
  const pick = (name: string): ItfValue => {
    const value = mbt.nondetPicks.get(name)
    if (value === undefined) throw new F5ReplayError(`ステップ${index}: nondetPicks に ${name} がありません`)
    return value
  }
  const tile = (name: string): number => Number(asInt(pick(name)))
  const action: string = ACTION_ALIASES[mbt.actionTaken] ?? mbt.actionTaken
  switch (action) {
    case "init":
    case "Recruit":
    case "EndPlayerTurn":
    case "stayFinished":
      return { action }
    case "StepMove":
      return { action, unit: asStr(pick("id")), to: tile("dst") }
    case "MeleeAttack":
      return { action, unit: asStr(pick("id")), target: tile("target"), crit: asBool(pick("crit")) }
    case "RangedAttack":
      return { action, unit: asStr(pick("id")), target: tile("target") }
    case "BuildFacility": {
      const kind = asVariant(pick("kind")).tag
      const facility = FACILITY_FROM_MODEL[kind]
      if (facility === undefined) throw new F5ReplayError(`ステップ${index}: 知らない施設です: ${kind}`)
      return { action, unit: asStr(pick("id")), facility }
    }
    case "UnlockTech":
      return { action, tech: asTech(index, asStr(pick("tech"))) }
    case "AdditionalResearch":
      return { action, fumble: asBool(pick("fumble")) }
    default:
      throw new F5ReplayError(`ステップ${index}: 知らない actionTaken です: ${mbt.actionTaken}`)
  }
}

type CheckerTransition =
  | { kind: "move"; unit: string; to: number }
  | { kind: "attack"; unit: string; to: number; crit: boolean | null }
  | { kind: "ranged"; unit: string; to: number }
  | { kind: "build"; unit: string; facility: FacilityType }
  | { kind: "recruit" }
  | { kind: "unlock"; tech: string }
  | { kind: "research"; fumble: boolean }
  | { kind: "end" }
  | { kind: "stay" }

/** TLC の反例: 独立チェッカーの分類から操作を決める。 */
function stepsFromChecker(loaded: LoadedF5Trace, instance: F5InstanceName): F5ModelStep[] {
  const raw = parseStrictItfJson(loaded.text, loaded.name).states as Record<string, unknown>[]
  let transitions: CheckerTransition[]
  try {
    transitions = classifyF5Transitions(raw, instance) as CheckerTransition[]
  } catch (error) {
    throw new F5ReplayError(`${loaded.name}: 状態の差から操作を逆算できません: ${error instanceof Error ? error.message : String(error)}`)
  }
  return [
    { action: "init" },
    ...transitions.map((t, i): F5ModelStep => {
      switch (t.kind) {
        case "move":
          return { action: "StepMove", unit: t.unit, to: t.to }
        case "attack": {
          const crit = t.crit ?? decodeF5ModelSummary(loaded.trace.states[i + 1] as ItfState).crit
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
function checkStepAllowed(index: number, step: F5ModelStep, before: F5State | undefined, instance: F5InstanceName): void {
  const inst = F5_INSTANCES[instance]
  const has = (list: readonly string[], x: string): boolean => list.includes(x)
  const unitActions = ["StepMove", "MeleeAttack", "RangedAttack", "BuildFacility"]
  if ("unit" in step && unitActions.includes(step.action) && !has(inst.plottable, step.unit)) {
    throw new F5ReplayError(`ステップ${index}: 操作できない部隊 ${step.unit} の ${step.action}（PLOTTABLE 外）`)
  }
  if (step.action === "MeleeAttack" && step.crit && !inst.allowCrit) throw new F5ReplayError(`ステップ${index}: ALLOW_CRIT = false なのに会心あり`)
  if (step.action === "AdditionalResearch" && step.fumble && !inst.allowFumble) {
    throw new F5ReplayError(`ステップ${index}: ALLOW_FUMBLE = false なのにファンブル`)
  }
  if (step.action === "UnlockTech" && !has(inst.unlockable, step.tech)) throw new F5ReplayError(`ステップ${index}: 解禁できない技術 ${step.tech}（UNLOCKABLE 外）`)
  if (before === undefined) return
  const p = before.activePlayer
  if (step.action === "Recruit" && !has(inst.recruiters, p)) throw new F5ReplayError(`ステップ${index}: 徴兵できない勢力 ${p} の徴兵（RECRUITERS 外）`)
  if (step.action === "UnlockTech" && !has(inst.unlockers, p)) throw new F5ReplayError(`ステップ${index}: 解禁できない勢力 ${p} の解禁（UNLOCKERS 外）`)
  if (step.action === "AdditionalResearch" && !has(inst.researchers, p)) {
    throw new F5ReplayError(`ステップ${index}: 追加研究できない勢力 ${p} の追加研究（RESEARCHERS 外）`)
  }
}

/** lastAction の攻撃前の写しが、1つ前の状態と一致することを確かめる（近接・長距離以外は空の値）。 */
export function checkF5PreSnapshot(
  index: number,
  modelStep: ItfState,
  step: F5ModelStep,
  previous: F5State | undefined,
  extraKeys: readonly string[] = [],
): void {
  const pre = decodeF5ModelPre(modelStep, extraKeys)
  let expected: unknown
  if ((step.action === "MeleeAttack" || step.action === "RangedAttack") && previous !== undefined) {
    const attacker = previous.units[step.unit]
    const defender = Object.values(previous.units).find((u) => u.hp > 0 && u.pos === step.target)
    expected = {
      preAttacker: attacker === undefined ? undefined : { ...attacker, deployed: true },
      preDefenderHp: defender?.hp ?? 0,
      preTargetDefense: previous.tiles[String(step.target)]?.defenseFacility ?? false,
    }
  } else {
    expected = {
      preAttacker: {
        owner: "A", pos: -1, hp: 0, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [], stationedAtTurnStart: -1,
        newlyRecruited: false, deployed: false,
      },
      preDefenderHp: 0,
      preTargetDefense: false,
    }
  }
  const differences = diffF5(expected, pre)
  if (differences.length > 0) {
    throw new F5ReplayError(`ステップ${index}: lastAction の攻撃前の写しが1つ前の状態と違います: ${JSON.stringify(differences)}`)
  }
}

// ---- 1ステップの実行 ----

/** エンジンが期待どおりに動かなかったことを表す。F5ReplayMismatch.error になる（F6 の照合でも使う）。 */
export class EngineDivergence extends Error {}

export interface Performed {
  readonly state: EngineState
  readonly events: readonly GameEvent[]
}

function accepted(operation: string, result: CommandResult): Performed {
  if (result.ok) return result
  throw new EngineDivergence(`${operation} が拒否された: ${result.reason}${result.detail === undefined ? "" : `（${result.detail}）`}`)
}

/** 決着後は、どの操作も GameFinished で拒否され、状態もイベントも変わらない（P5-11）。 */
function stayFinished(engine: F5EngineAdapter, state: EngineState): Performed {
  const tiles = state.board.graph.tileIds
  const attempts: [string, () => CommandResult][] = [
    ["endPlayerTurn", () => engine.endPlayerTurn(state)],
    ["recruitUnit", () => engine.recruitUnit(state)],
    ["additionalResearch", () => engine.additionalResearch(state)],
    ...TECH_IDS.map((tech): [string, () => CommandResult] => [`unlockTech(${tech})`, () => engine.unlockTech(state, tech)]),
  ]
  for (const unit of Object.keys(state.units)) {
    for (const facility of FACILITY_TYPES) attempts.push([`buildFacility(${unit}, ${facility})`, () => engine.buildFacility(state, unit, facility)])
    for (const tile of tiles) {
      attempts.push([`stepUnit(${unit}, ${tile})`, () => engine.stepUnit(state, unit, tile)])
      attempts.push([`attackUnit(${unit}, ${tile})`, () => engine.attackUnit(state, unit, tile)])
      attempts.push([`rangedAttackUnit(${unit}, ${tile})`, () => engine.rangedAttackUnit(state, unit, tile)])
    }
  }
  for (const [operation, run] of attempts) {
    const result = run()
    if (result.ok) throw new EngineDivergence(`決着後の ${operation} が受け付けられた（GameFinished で拒否されるはず）`)
    if (result.reason !== "GameFinished") throw new EngineDivergence(`決着後の ${operation} の拒否理由が GameFinished でない: ${result.reason}`)
    if (result.state !== state || result.events.length > 0) throw new EngineDivergence(`決着後の ${operation} が状態かイベントを変えた`)
  }
  return { state, events: [] }
}

/** 1ステップをエンジンで実行する（拒否・決着後の受け付けは EngineDivergence）。 */
export function performF5Step(engine: F5EngineAdapter, current: EngineState, step: F5ModelStep): Performed {
  switch (step.action) {
    case "init":
      throw new EngineDivergence("初期状態は最初のステップだけ")
    case "StepMove":
      return accepted(`stepUnit(${step.unit}, ${step.to})`, engine.stepUnit(current, step.unit, step.to))
    case "MeleeAttack":
      return accepted(
        `attackUnit(${step.unit}, ${step.target}, crit=${step.crit})`,
        attackWithCrit(engine, current, step.unit, step.target, step.crit),
      )
    case "RangedAttack":
      return accepted(`rangedAttackUnit(${step.unit}, ${step.target})`, engine.rangedAttackUnit(current, step.unit, step.target))
    case "BuildFacility":
      return accepted(`buildFacility(${step.unit}, ${step.facility})`, engine.buildFacility(current, step.unit, step.facility))
    case "Recruit":
      return accepted("recruitUnit", engine.recruitUnit(current))
    case "UnlockTech":
      return accepted(`unlockTech(${step.tech})`, engine.unlockTech(current, step.tech))
    case "AdditionalResearch":
      return accepted(`additionalResearch(fumble=${step.fumble})`, researchWithFumble(engine, current, step.fumble))
    case "EndPlayerTurn":
      return accepted("endPlayerTurn", engine.endPlayerTurn(current))
    case "stayFinished":
      return stayFinished(engine, current)
  }
}

// ---- 許可される操作の集合 ----

type CheckerUnit = F5State["units"][string] & { deployed: boolean }

/** 正規化表現を独立チェッカーの状態（未配置の予備を含む6部隊）に戻す。 */
export function f5CheckerState(state: F5State): Record<string, unknown> {
  const units: Record<string, CheckerUnit> = {}
  for (const id of F5_UNIT_IDS) {
    const u = state.units[id]
    units[id] = u === undefined
      ? {
          owner: playerOf(id), pos: -1, hp: 0, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [],
          stationedAtTurnStart: -1, newlyRecruited: false, deployed: false,
        }
      : { ...u, visitedThisTurn: [...u.visitedThisTurn], deployed: true }
  }
  return JSON.parse(JSON.stringify({ ...state, units }))
}

/** モデル（独立チェッカー）が許す操作。会心・ファンブルの有無はまとめる。 */
function modelPermissions(instance: F5InstanceName, state: F5State): Set<string> {
  const out = new Set<string>()
  for (const { transition: t } of f5Successors(instance, f5CheckerState(state) as never) as { transition: Record<string, any> }[]) {
    if (t.kind === "move") out.add(`StepMove ${t.unit} ${t.to}`)
    else if (t.kind === "attack") out.add(`MeleeAttack ${t.unit} ${t.to}`)
    else if (t.kind === "ranged") out.add(`RangedAttack ${t.unit} ${t.to}`)
    else if (t.kind === "build") out.add(`BuildFacility ${t.unit} ${t.facility}`)
    else if (t.kind === "recruit") out.add("Recruit")
    else if (t.kind === "unlock") out.add(`UnlockTech ${t.tech}`)
    else if (t.kind === "research") out.add("AdditionalResearch")
    else if (t.kind === "end") out.add("EndPlayerTurn")
  }
  return out
}

/** TS が受け付ける操作（PLOTTABLE の部隊・RECRUITERS・UNLOCKERS × UNLOCKABLE・RESEARCHERS の勢力だけを試す）。 */
function enginePermissions(engine: F5EngineAdapter, instance: F5InstanceName, state: EngineState): { readonly allowed: Set<string>; readonly skipRecruit: boolean } {
  const { plottable, recruiters, unlockers, unlockable, researchers } = F5_INSTANCES[instance]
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

function checkPermissions(engine: F5EngineAdapter, instance: F5InstanceName, expected: F5State, current: EngineState): void {
  if (expected.status !== "Playing") return
  const model = modelPermissions(instance, expected)
  const { allowed, skipRecruit } = enginePermissions(engine, instance, current)
  if (skipRecruit) model.delete("Recruit")
  const onlyModel = [...model].filter((k) => !allowed.has(k)).sort()
  const onlyEngine = [...allowed].filter((k) => !model.has(k)).sort()
  if (onlyModel.length > 0 || onlyEngine.length > 0) {
    throw new EngineDivergence(`許可される操作の集合が違う: モデルだけ [${onlyModel.join(", ")}]、TS だけ [${onlyEngine.join(", ")}]`)
  }
}

function describeError(error: unknown): string {
  return error instanceof EngineDivergence
    ? error.message
    : error instanceof F5ProjectionError
      ? `射影できない状態: ${error.message}`
      : `エンジンの例外: ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}`
}

// ---- 再生 ----

function detectInstance(trace: ItfTrace): F5InstanceName {
  const { module } = localVariables(trace.states[0] as ItfState)
  if (!Object.hasOwn(F5_INSTANCES, module)) throw new F5ReplayError(`知らない F5 のモジュールです: ${module || "（接頭辞なし）"}`)
  return module as F5InstanceName
}

function detectSource(states: readonly ItfState[]): "mbt" | "tlc" {
  const withMbt = states.filter((state) => state.mbt !== undefined).length
  if (withMbt !== 0 && withMbt !== states.length) {
    throw new F5ReplayError(`mbt 情報が ${states.length} 状態のうち ${withMbt} 状態にしかありません`)
  }
  return withMbt === 0 ? "tlc" : "mbt"
}

export function replayF5Trace(loaded: LoadedF5Trace, options: F5ReplayOptions = {}): F5ReplayResult {
  const { engine = CORE_F5_ENGINE, regressionDir = DEFAULT_REGRESSION_DIR, checkPermissions: permissions = true } = options
  const { states } = loaded.trace
  const source = detectSource(states)
  const instance = options.instance ?? detectInstance(loaded.trace)
  const { maxTurns } = F5_INSTANCES[instance]
  const config = f5RuleConfig(maxTurns)
  const checkerSteps = source === "tlc" ? stepsFromChecker(loaded, instance) : undefined

  const steps: F5ReplayStep[] = []
  let mismatch: F5ReplayMismatch | undefined
  let before: F5State | undefined
  let current: EngineState | undefined

  for (const [index, modelStep] of states.entries()) {
    const expectedState = decodeF5ModelState(modelStep)
    const step = checkerSteps?.[index] ?? f5StepFromMbt(index, modelStep.mbt as MbtInfo)
    if (index === 0 && step.action !== "init") throw new F5ReplayError(`状態0の操作が init ではありません: ${step.action}`)
    if (index > 0 && step.action === "init") throw new F5ReplayError(`ステップ${index}: init は最初のステップだけ`)
    checkStepAllowed(index, step, before, instance)
    checkF5PreSnapshot(index, modelStep, step, before)
    const expected: F5Observation = { state: expectedState, summary: decodeF5ModelSummary(modelStep) }

    let actual: F5Observation | null = null
    let error: string | null = null
    let events: readonly GameEvent[] = []
    try {
      let performed: Performed
      if (current === undefined) {
        // 設定（f5RuleConfig）とソースの一致は tests/mbt/f5-model.test.ts で確かめる。ここでは設定を壊したミュータントも振る舞いの差で検出する。
        performed = { state: engine.createInitialState(config), events: [] }
      } else {
        if (permissions && before !== undefined) checkPermissions(engine, instance, before, current)
        performed = performF5Step(engine, current, step)
      }
      events = performed.events
      actual = {
        state: projectF5EngineState(performed.state),
        summary: projectF5EngineSummary(step.action, current, performed.events),
      }
      current = performed.state
    } catch (thrown) {
      error = describeError(thrown)
    }
    const differences = actual === null ? [] : diffF5(expected, actual)
    if (error !== null || differences.length > 0) {
      mismatch = { stepIndex: index, step, expected, actual, differences, error }
      break
    }
    steps.push({ index, step, events, ...expected })
    before = expectedState
  }

  const result: F5ReplayResult = {
    ok: mismatch === undefined,
    name: loaded.name,
    source,
    instance,
    maxTurns,
    totalSteps: states.length,
    comparedSteps: steps.length,
    steps,
    ...(mismatch === undefined ? {} : { mismatch }),
  }
  if (mismatch === undefined || regressionDir === null) return result
  return { ...result, regression: saveF5Regression(regressionDir, loaded, result) }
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
export function saveF5Regression(dir: string, loaded: LoadedF5Trace, result: F5ReplayResult): F5RegressionPaths {
  const { mismatch } = result
  if (mismatch === undefined) throw new F5ReplayError(`${result.name}: 一致しているので保存する不一致がありません`)
  const safeName = loaded.name.replace(/[^A-Za-z0-9_-]+/g, "_")
  const base = `${result.instance}--${safeName}--step${String(mismatch.stepIndex).padStart(2, "0")}--${contentHash(loaded.text)}`
  const itfPath = join(dir, `${base}.itf.json`)
  const diffPath = join(dir, `${base}.diff.json`)
  const diff = {
    trace: loaded.name, itfFile: basename(itfPath), source: result.source, instance: result.instance, maxTurns: result.maxTurns,
    totalSteps: result.totalSteps, ...mismatch,
  }
  mkdirSync(dir, { recursive: true })
  writeFileSync(itfPath, loaded.text)
  writeFileSync(diffPath, `${JSON.stringify(diff, keepUnserializable, 2)}\n`)
  return { itfPath, diffPath }
}
