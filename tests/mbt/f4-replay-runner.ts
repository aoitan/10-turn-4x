// M4a F4（formal/f4_domestic_combat.qnt・formal/witnesses/f4_witnesses.qnt・tests/mbt/models/f4_combat_mbt.qnt）の ITF トレースを
// TS エンジンで1ステップずつ再生し、毎ステップ次の3つを完全一致で比べる。
//   1. 観測16項目の状態（tests/mbt/f4-state-projection.ts）
//   2. イベントから組み立てた要約（lastAction のうち操作の詳細と手番終了の精算）。攻撃前の写し（preAttacker など）は1つ前の状態と照合する
//   3. その状態で許可される操作の集合（PLOTTABLE の部隊の移動・攻撃・建設、RECRUITERS の徴兵、手番終了）。モデル側は独立チェッカー
//      scripts/f4-domestic-witness.mjs の f4Successors（Quint の式を使わない規則の再実装）で列挙する。拒否されるべき操作を TS が
//      受け付けてしまう誤り（移動後の建設など）は、受け付けた操作の結果だけを比べても見つからないため
//
// 操作の決め方:
// - `--mbt` トレース: mbt::actionTaken と mbt::nondetPicks（id・dst・target・crit・kind）から決める。ガイド付き step の操作名
//   （CombatMove など）は ACTION_ALIASES で機械の操作名へ読み替える。
// - TLC の Witness 反例（mbt 情報なし）: 独立チェッカーの classifyF4Transitions で連続する状態の差から逆算する。会心の有無で
//   結果が変わらない攻撃（crit = null）は lastAction.crit（モデルが選んだ値）を使う。
// 会心（モデルでは非決定の crit）は、その1回の attackUnit だけ config.critRatePercent を 100 か 0 にした状態で通常のエンジンを呼び、
// 結果の状態の config を元に戻す（src/core にテスト用の分岐を入れない）。
//
// トレースの不備（F4ReplayError）と、エンジンとの不一致（F4ReplayResult.mismatch）は区別する。
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"
import {
  attackUnit,
  buildFacility,
  createInitialState,
  endPlayerTurn,
  getAvailableRecruitTiles,
  recruitUnit,
  stepUnit,
} from "../../src/core/engine.ts"
import type { CommandResult, EngineState } from "../../src/core/engine.ts"
import type { GameEvent } from "../../src/core/events.ts"
import { createRuleConfig } from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import { FACILITY_TYPES, playerOf } from "../../src/core/types.ts"
import type { FacilityType, TileId, UnitId } from "../../src/core/types.ts"
import { classifyF4Transitions, f4Successors } from "../../scripts/f4-domestic-witness.mjs"
import { parseStrictItfJson } from "../../scripts/itf-strict.mjs"
import { F4_BOARD, F4_BOARD_LABEL, F4_INSTANCES, F4_UNIT_IDS, f4RuleConfig } from "./f4-model.ts"
import type { F4InstanceName } from "./f4-model.ts"
import { asBool, asInt, asStr, asVariant, localVariables, parseItfTraceText } from "./itf-parser.ts"
import type { ItfState, ItfTrace, ItfValue, MbtInfo } from "./itf-parser.ts"
import { DEFAULT_REGRESSION_DIR } from "./replay-runner.ts"
import {
  F4ProjectionError,
  decodeF4ModelPre,
  decodeF4ModelState,
  decodeF4ModelSummary,
  diffF4,
  projectF4EngineState,
  projectF4EngineSummary,
} from "./f4-state-projection.ts"
import type { F4ModelAction, F4State, F4Summary } from "./f4-state-projection.ts"
import type { CanonicalDifference } from "./state-projection.ts"

/** 再生に使うエンジンの操作。ミューテーションテストでは、ここを壊した版に差し替える。 */
export interface F4EngineAdapter {
  readonly createInitialState: (config: RuleConfig) => EngineState
  readonly stepUnit: (state: EngineState, unitId: UnitId, toTile: TileId) => CommandResult
  readonly attackUnit: (state: EngineState, unitId: UnitId, targetTile: TileId) => CommandResult
  readonly buildFacility: (state: EngineState, unitId: UnitId, facility: FacilityType) => CommandResult
  readonly recruitUnit: (state: EngineState) => CommandResult
  readonly endPlayerTurn: (state: EngineState) => CommandResult
}

export const CORE_F4_ENGINE: F4EngineAdapter = {
  createInitialState: (config) => createInitialState(F4_BOARD_LABEL, config, F4_BOARD),
  stepUnit,
  attackUnit,
  buildFacility,
  recruitUnit: (state) => recruitUnit(state),
  endPlayerTurn,
}

/**
 * 会心の有無を決めた1回の近接攻撃。critRatePercent を 100 / 0 にした状態でエンジンの attackUnit を呼び、
 * 受け付けたら結果の config を元の設定オブジェクトに戻す（拒否なら入力の状態そのもの）。
 */
export function attackWithCrit(engine: F4EngineAdapter, state: EngineState, unitId: UnitId, target: TileId, crit: boolean): CommandResult {
  const config = createRuleConfig({ ...state.config, critRatePercent: crit ? 100 : 0 })
  const result = engine.attackUnit({ ...state, config }, unitId, target)
  if (!result.ok) return { ...result, state }
  return { ...result, state: { ...result.state, config: state.config } }
}

/** ガイド付き step（tests/mbt/models/f4_combat_mbt.qnt）の操作名 → 機械の操作名。 */
export const ACTION_ALIASES: Readonly<Record<string, Exclude<F4ModelAction, "init">>> = {
  CombatMove: "StepMove",
  RushMove: "StepMove",
  CombatAttack: "MeleeAttack",
  CombatBuild: "BuildFacility",
  CombatEnd: "EndPlayerTurn",
  RushEnd: "EndPlayerTurn",
}

/** モデルの1ステップ（エンジンの1操作）。 */
export type F4ModelStep =
  | { readonly action: "init" }
  | { readonly action: "StepMove"; readonly unit: string; readonly to: number }
  | { readonly action: "MeleeAttack"; readonly unit: string; readonly target: number; readonly crit: boolean }
  | { readonly action: "BuildFacility"; readonly unit: string; readonly facility: FacilityType }
  | { readonly action: "Recruit" }
  | { readonly action: "EndPlayerTurn" }
  | { readonly action: "stayFinished" }

/** トレース自体の不備。エンジンとの不一致ではない。 */
export class F4ReplayError extends Error {
  override readonly name = "F4ReplayError"
}

export interface LoadedF4Trace {
  readonly name: string
  readonly text: string
  readonly trace: ItfTrace
}

export function parseF4Text(name: string, text: string): LoadedF4Trace {
  return { name, text, trace: parseItfTraceText(text, name) }
}

export function loadF4Trace(path: string): LoadedF4Trace {
  return parseF4Text(basename(path).replace(/\.itf\.json$/, ""), readFileSync(path, "utf8"))
}

export interface F4Observation {
  readonly state: F4State
  readonly summary: F4Summary
}

export interface F4ReplayStep extends F4Observation {
  readonly index: number
  readonly step: F4ModelStep
  /** その操作でエンジンが出したイベント（カバレッジの集計に使う）。 */
  readonly events: readonly GameEvent[]
}

export interface F4ReplayMismatch {
  readonly stepIndex: number
  readonly step: F4ModelStep
  readonly expected: F4Observation
  readonly actual: F4Observation | null
  readonly differences: readonly CanonicalDifference[]
  readonly error: string | null
}

export interface F4RegressionPaths {
  readonly itfPath: string
  readonly diffPath: string
}

export interface F4ReplayResult {
  readonly ok: boolean
  readonly name: string
  readonly source: "mbt" | "tlc"
  readonly instance: F4InstanceName
  readonly maxTurns: number
  readonly totalSteps: number
  readonly comparedSteps: number
  readonly steps: readonly F4ReplayStep[]
  readonly mismatch?: F4ReplayMismatch
  readonly regression?: F4RegressionPaths
}

export interface F4ReplayOptions {
  readonly engine?: F4EngineAdapter
  readonly instance?: F4InstanceName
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

function stepFromMbt(index: number, mbt: MbtInfo): F4ModelStep {
  const pick = (name: string): ItfValue => {
    const value = mbt.nondetPicks.get(name)
    if (value === undefined) throw new F4ReplayError(`ステップ${index}: nondetPicks に ${name} がありません`)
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
    case "BuildFacility": {
      const kind = asVariant(pick("kind")).tag
      const facility = FACILITY_FROM_MODEL[kind]
      if (facility === undefined) throw new F4ReplayError(`ステップ${index}: 知らない施設です: ${kind}`)
      return { action, unit: asStr(pick("id")), facility }
    }
    default:
      throw new F4ReplayError(`ステップ${index}: 知らない actionTaken です: ${mbt.actionTaken}`)
  }
}

type CheckerTransition =
  | { kind: "move"; unit: string; to: number }
  | { kind: "attack"; unit: string; to: number; crit: boolean | null }
  | { kind: "build"; unit: string; facility: FacilityType }
  | { kind: "recruit" }
  | { kind: "end" }
  | { kind: "stay" }

/** TLC の反例: 独立チェッカーの分類から操作を決める。 */
function stepsFromChecker(loaded: LoadedF4Trace, instance: F4InstanceName): F4ModelStep[] {
  const raw = parseStrictItfJson(loaded.text, loaded.name).states as Record<string, unknown>[]
  let transitions: CheckerTransition[]
  try {
    transitions = classifyF4Transitions(raw, instance) as CheckerTransition[]
  } catch (error) {
    throw new F4ReplayError(`${loaded.name}: 状態の差から操作を逆算できません: ${error instanceof Error ? error.message : String(error)}`)
  }
  return [
    { action: "init" },
    ...transitions.map((t, i): F4ModelStep => {
      switch (t.kind) {
        case "move":
          return { action: "StepMove", unit: t.unit, to: t.to }
        case "attack": {
          const crit = t.crit ?? decodeF4ModelSummary(loaded.trace.states[i + 1] as ItfState).crit
          return { action: "MeleeAttack", unit: t.unit, target: t.to, crit }
        }
        case "build":
          return { action: "BuildFacility", unit: t.unit, facility: t.facility }
        case "recruit":
          return { action: "Recruit" }
        case "end":
          return { action: "EndPlayerTurn" }
        case "stay":
          return { action: "stayFinished" }
      }
    }),
  ]
}

/** PLOTTABLE・RECRUITERS の外の操作はトレースの不備。 */
function checkStepAllowed(index: number, step: F4ModelStep, before: F4State | undefined, instance: F4InstanceName): void {
  const { plottable, recruiters } = F4_INSTANCES[instance]
  if ((step.action === "StepMove" || step.action === "MeleeAttack" || step.action === "BuildFacility") && !(plottable as readonly string[]).includes(step.unit)) {
    throw new F4ReplayError(`ステップ${index}: 操作できない部隊 ${step.unit} の ${step.action}（PLOTTABLE 外）`)
  }
  if (step.action === "Recruit" && before !== undefined && !(recruiters as readonly string[]).includes(before.activePlayer)) {
    throw new F4ReplayError(`ステップ${index}: 徴兵できない勢力 ${before.activePlayer} の徴兵（RECRUITERS 外）`)
  }
}

/** lastAction の攻撃前の写しが、1つ前の状態と一致することを確かめる（攻撃以外は空の値）。 */
function checkPreSnapshot(index: number, modelStep: ItfState, step: F4ModelStep, previous: F4State | undefined): void {
  const pre = decodeF4ModelPre(modelStep)
  let expected: unknown
  if (step.action === "MeleeAttack" && previous !== undefined) {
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
  const differences = diffF4(expected, pre)
  if (differences.length > 0) {
    throw new F4ReplayError(`ステップ${index}: lastAction の攻撃前の写しが1つ前の状態と違います: ${JSON.stringify(differences)}`)
  }
}

// ---- 1ステップの実行 ----

/** エンジンが期待どおりに動かなかったことを表す。F4ReplayMismatch.error になる。 */
class EngineDivergence extends Error {}

interface Performed {
  readonly state: EngineState
  readonly events: readonly GameEvent[]
}

function accepted(operation: string, result: CommandResult): Performed {
  if (result.ok) return result
  throw new EngineDivergence(`${operation} が拒否された: ${result.reason}${result.detail === undefined ? "" : `（${result.detail}）`}`)
}

/** 決着後は、どの操作も GameFinished で拒否され、状態もイベントも変わらない（P4-11）。 */
function stayFinished(engine: F4EngineAdapter, state: EngineState): Performed {
  const tiles = state.board.graph.tileIds
  const attempts: [string, () => CommandResult][] = [
    ["endPlayerTurn", () => engine.endPlayerTurn(state)],
    ["recruitUnit", () => engine.recruitUnit(state)],
  ]
  for (const unit of Object.keys(state.units)) {
    for (const facility of FACILITY_TYPES) attempts.push([`buildFacility(${unit}, ${facility})`, () => engine.buildFacility(state, unit, facility)])
    for (const tile of tiles) {
      attempts.push([`stepUnit(${unit}, ${tile})`, () => engine.stepUnit(state, unit, tile)])
      attempts.push([`attackUnit(${unit}, ${tile})`, () => engine.attackUnit(state, unit, tile)])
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

function perform(engine: F4EngineAdapter, current: EngineState, step: F4ModelStep): Performed {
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
    case "BuildFacility":
      return accepted(`buildFacility(${step.unit}, ${step.facility})`, engine.buildFacility(current, step.unit, step.facility))
    case "Recruit":
      return accepted("recruitUnit", engine.recruitUnit(current))
    case "EndPlayerTurn":
      return accepted("endPlayerTurn", engine.endPlayerTurn(current))
    case "stayFinished":
      return stayFinished(engine, current)
  }
}

// ---- 許可される操作の集合 ----

type CheckerUnit = F4State["units"][string] & { deployed: boolean }

/** 正規化表現を独立チェッカーの状態（未配置の予備を含む6部隊）に戻す。 */
function toCheckerState(state: F4State): Record<string, unknown> {
  const units: Record<string, CheckerUnit> = {}
  for (const id of F4_UNIT_IDS) {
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

/** モデル（独立チェッカー）が許す操作。会心の有無はまとめる。 */
function modelPermissions(instance: F4InstanceName, state: F4State): Set<string> {
  const out = new Set<string>()
  for (const { transition: t } of f4Successors(instance, toCheckerState(state) as never) as { transition: Record<string, any> }[]) {
    if (t.kind === "move") out.add(`StepMove ${t.unit} ${t.to}`)
    else if (t.kind === "attack") out.add(`MeleeAttack ${t.unit} ${t.to}`)
    else if (t.kind === "build") out.add(`BuildFacility ${t.unit} ${t.facility}`)
    else if (t.kind === "recruit") out.add("Recruit")
    else if (t.kind === "end") out.add("EndPlayerTurn")
  }
  return out
}

/** TS が受け付ける操作（PLOTTABLE の部隊・RECRUITERS の勢力だけを試す）。 */
function enginePermissions(engine: F4EngineAdapter, instance: F4InstanceName, state: EngineState): { readonly allowed: Set<string>; readonly skipRecruit: boolean } {
  const { plottable, recruiters } = F4_INSTANCES[instance]
  const allowed = new Set<string>()
  const tiles = state.board.graph.tileIds
  for (const unit of plottable.filter((id) => state.units[id] !== undefined)) {
    for (const tile of tiles) {
      if (engine.stepUnit(state, unit, tile).ok) allowed.add(`StepMove ${unit} ${tile}`)
      if (engine.attackUnit(state, unit, tile).ok) allowed.add(`MeleeAttack ${unit} ${tile}`)
    }
    for (const facility of FACILITY_TYPES) if (engine.buildFacility(state, unit, facility).ok) allowed.add(`BuildFacility ${unit} ${facility}`)
  }
  const p = state.activePlayer
  // モデルは1陣営3体の ID 枠で有界化している。予備を使い切った後に空きマスがある徴兵は、モデルに無い（照合の範囲外）。
  const skipRecruit = state.units[`${p}2`] !== undefined && getAvailableRecruitTiles(state).length > 0
  if ((recruiters as readonly string[]).includes(p) && !skipRecruit && engine.recruitUnit(state).ok) allowed.add("Recruit")
  if (engine.endPlayerTurn(state).ok) allowed.add("EndPlayerTurn")
  return { allowed, skipRecruit }
}

function checkPermissions(engine: F4EngineAdapter, instance: F4InstanceName, expected: F4State, current: EngineState): void {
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
    : error instanceof F4ProjectionError
      ? `射影できない状態: ${error.message}`
      : `エンジンの例外: ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}`
}

// ---- 再生 ----

function detectInstance(trace: ItfTrace): F4InstanceName {
  const { module } = localVariables(trace.states[0] as ItfState)
  if (!Object.hasOwn(F4_INSTANCES, module)) throw new F4ReplayError(`知らない F4 のモジュールです: ${module || "（接頭辞なし）"}`)
  return module as F4InstanceName
}

function detectSource(states: readonly ItfState[]): "mbt" | "tlc" {
  const withMbt = states.filter((state) => state.mbt !== undefined).length
  if (withMbt !== 0 && withMbt !== states.length) {
    throw new F4ReplayError(`mbt 情報が ${states.length} 状態のうち ${withMbt} 状態にしかありません`)
  }
  return withMbt === 0 ? "tlc" : "mbt"
}

export function replayF4Trace(loaded: LoadedF4Trace, options: F4ReplayOptions = {}): F4ReplayResult {
  const { engine = CORE_F4_ENGINE, regressionDir = DEFAULT_REGRESSION_DIR, checkPermissions: permissions = true } = options
  const { states } = loaded.trace
  const source = detectSource(states)
  const instance = options.instance ?? detectInstance(loaded.trace)
  const { maxTurns } = F4_INSTANCES[instance]
  const config = f4RuleConfig(maxTurns)
  const checkerSteps = source === "tlc" ? stepsFromChecker(loaded, instance) : undefined

  const steps: F4ReplayStep[] = []
  let mismatch: F4ReplayMismatch | undefined
  let before: F4State | undefined
  let current: EngineState | undefined

  for (const [index, modelStep] of states.entries()) {
    const expectedState = decodeF4ModelState(modelStep)
    const step = checkerSteps?.[index] ?? stepFromMbt(index, modelStep.mbt as MbtInfo)
    if (index === 0 && step.action !== "init") throw new F4ReplayError(`状態0の操作が init ではありません: ${step.action}`)
    if (index > 0 && step.action === "init") throw new F4ReplayError(`ステップ${index}: init は最初のステップだけ`)
    checkStepAllowed(index, step, before, instance)
    checkPreSnapshot(index, modelStep, step, before)
    const expected: F4Observation = { state: expectedState, summary: decodeF4ModelSummary(modelStep) }

    let actual: F4Observation | null = null
    let error: string | null = null
    let events: readonly GameEvent[] = []
    try {
      let performed: Performed
      if (current === undefined) {
        // 設定（f4RuleConfig）とソースの一致は tests/mbt/f4-model.test.ts で確かめる。ここでは設定を壊したミュータントも振る舞いの差で検出する。
        performed = { state: engine.createInitialState(config), events: [] }
      } else {
        if (permissions && before !== undefined) checkPermissions(engine, instance, before, current)
        performed = perform(engine, current, step)
      }
      events = performed.events
      actual = {
        state: projectF4EngineState(performed.state),
        summary: projectF4EngineSummary(step.action, current, performed.events),
      }
      current = performed.state
    } catch (thrown) {
      error = describeError(thrown)
    }
    const differences = actual === null ? [] : diffF4(expected, actual)
    if (error !== null || differences.length > 0) {
      mismatch = { stepIndex: index, step, expected, actual, differences, error }
      break
    }
    steps.push({ index, step, events, ...expected })
    before = expectedState
  }

  const result: F4ReplayResult = {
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
  return { ...result, regression: saveF4Regression(regressionDir, loaded, result) }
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
export function saveF4Regression(dir: string, loaded: LoadedF4Trace, result: F4ReplayResult): F4RegressionPaths {
  const { mismatch } = result
  if (mismatch === undefined) throw new F4ReplayError(`${result.name}: 一致しているので保存する不一致がありません`)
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
