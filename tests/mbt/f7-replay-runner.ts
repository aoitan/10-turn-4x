// M5c F7（formal/f7_ruins_choice.qnt・formal/witnesses/f7_witnesses.qnt・tests/mbt/models/f7_ruins_choice_mbt.qnt）の ITF トレースを
// TS エンジンで1ステップずつ再生し、毎ステップ次を完全一致で比べる（F6 の f6-replay-runner.ts と同じ構成に選択フェーズを足す）。
//   1. 観測18項目・霧の記憶・両勢力の観測射影（選択フェーズの部分を含む）・f7Phase・pendingRuinsChoices（tests/mbt/f7-state-projection.ts）
//   2. イベントから組み立てた要約（lastAction）。① 領有確定だけのステップ（選択フェーズに入る手番終了）は NoAction＋領有・先着・防衛破壊、
//      キューが残る報酬選択は NoAction＋探索した遺跡、最後の報酬選択は ②〜⑧ の手番終了の要約（遺跡は ① 側で数えないので空）
//   3. その状態で許可される操作の集合。選択フェーズ中はモデルが ChooseRuinsReward(0..候補数-1) だけを許し、TS も他の全操作
//      （移動・近接・長距離・建設・徴兵・解禁・追加研究・手番終了）を拒否すること。手番中は F6 と同じく独立チェッカー
//      scripts/f5-tech-ranged-witness.mjs の f5Successors をインスタンスで絞ったもの（報酬選択は TS も拒否すること）
//   4. TS だけの拡張: 両勢力の PlayerObservation（相手側の phase・pendingRuinsChoice の秘匿を含む、checkF7ObservationExtensions）、
//      God の観測の全公開、イベントフィルタ projectEventsForPlayer が RuinsRewardOffered・RuinsExplored を相手へ漏らさず、
//      自軍と決着時（全公開）のイベントは伏せないこと（f7EventLeaks）
//
// 操作の決め方:
// - `--mbt`: mbt::actionTaken を機械の操作名へ読み替え（F7_ACTION_ALIASES。f7_mbt の step は stepMoveAny・endB・chooseAny などの
//   名前になる）、操作の引数（id・dst・target・crit・kind・tech・fumble・choiceIndex）だけを nondetPicks から読む。手番終了・報酬選択の
//   中間値の束縛（p・q・hd・rest・ts1 など。ADR-M5c-01・M5c-T01-report.md §5）は読まない。
// - TLC の Witness: 独立チェッカー scripts/f7-ruins-choice-witness.mjs の classifyF7Transitions（capture は EndPlayerTurn、choose は
//   ChooseRuinsReward(choiceIndex)）。
// トレースの不備（F7ReplayError）と、エンジンとの不一致（F7ReplayResult.mismatch）は区別する。
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"
import {
  applyCommand,
  chooseRuinsReward,
  createInitialState,
  getAvailableRecruitTiles,
  projectEventsForPlayer,
  projectObservation,
} from "../../src/core/engine.ts"
import type { CommandResult, EngineState } from "../../src/core/engine.ts"
import { eventsOfKind } from "../../src/core/events.ts"
import type { GameEvent } from "../../src/core/events.ts"
import type { BoardPreset } from "../../src/core/map-graph.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import { FACILITY_TYPES, PLAYER_IDS, TECH_IDS } from "../../src/core/types.ts"
import type { PlayerId, TechId, UnitCommand } from "../../src/core/types.ts"
import { f5Successors } from "../../scripts/f5-tech-ranged-witness.mjs"
import { classifyF7Transitions } from "../../scripts/f7-ruins-choice-witness.mjs"
import { parseStrictItfJson } from "../../scripts/itf-strict.mjs"
import { F5_BOARD_LABEL } from "./f5-model.ts"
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
import type { F5ModelStep, Performed } from "./f5-replay-runner.ts"
import { F5ProjectionError, decodeF5ModelSummary, projectF5EngineSummary } from "./f5-state-projection.ts"
import type { F5Summary } from "./f5-state-projection.ts"
import type { F6EngineAdapter } from "./f6-replay-runner.ts"
import { f6EventLeaks } from "./f6-replay-runner.ts"
import type { F6State } from "./f6-state-projection.ts"
import { F6ProjectionError } from "./f6-state-projection.ts"
import { F7_BOARD, F7_INSTANCES, F7_UNIT_IDS, f7BoardOf, f7RuleConfig } from "./f7-model.ts"
import type { F7InstanceName } from "./f7-model.ts"
import { asInt, localVariables, parseItfTraceText } from "./itf-parser.ts"
import type { ItfState, ItfTrace, MbtInfo } from "./itf-parser.ts"
import { DEFAULT_REGRESSION_DIR } from "./replay-runner.ts"
import {
  F7ProjectionError,
  F7_EXTRA_KEYS,
  checkF7ObservationExtensions,
  decodeF7ModelState,
  diffF7,
  projectF7EngineState,
} from "./f7-state-projection.ts"
import type { F7State } from "./f7-state-projection.ts"
import type { CanonicalDifference } from "./state-projection.ts"

export { attackWithCrit, researchWithFumble }

/** 再生に使うエンジンの操作と観測射影・イベントフィルタ。ミューテーションテストでは、ここを壊した版に差し替える。 */
export interface F7EngineAdapter extends Omit<F6EngineAdapter, "createInitialState"> {
  /** board を省くと BOARD_2X6_F5（BOARD_F7_FALL のインスタンスでは BOARD_F7_FALL を渡す）。 */
  readonly createInitialState: (config: RuleConfig, board?: BoardPreset) => EngineState
  readonly chooseRuinsReward: (state: EngineState, choiceIndex: number) => CommandResult
  readonly applyCommand: (state: EngineState, command: UnitCommand) => CommandResult
}

export const CORE_F7_ENGINE: F7EngineAdapter = {
  ...CORE_F5_ENGINE,
  createInitialState: (config, board = F7_BOARD) => createInitialState(F5_BOARD_LABEL, config, board),
  chooseRuinsReward,
  applyCommand,
  projectObservation,
  projectEventsForPlayer,
}

/** トレース自体の不備。エンジンとの不一致ではない。 */
export class F7ReplayError extends Error {
  override readonly name = "F7ReplayError"
}

export interface LoadedF7Trace {
  readonly name: string
  readonly text: string
  readonly trace: ItfTrace
}

export function parseF7Text(name: string, text: string): LoadedF7Trace {
  return { name, text, trace: parseItfTraceText(text, name) }
}

export function loadF7Trace(path: string): LoadedF7Trace {
  return parseF7Text(basename(path).replace(/\.itf\.json$/, ""), readFileSync(path, "utf8"))
}

/** モデルの1ステップ（エンジンの1操作）。F5 の操作に報酬選択を足したもの。 */
export type F7ModelStep = F5ModelStep | { readonly action: "ChooseRuinsReward"; readonly choiceIndex: number }

export interface F7Observed {
  readonly state: F7State
  readonly summary: F5Summary
}

export interface F7ReplayStep extends F7Observed {
  readonly index: number
  readonly step: F7ModelStep
  /** その操作でエンジンが出したイベント（カバレッジの集計に使う）。 */
  readonly events: readonly GameEvent[]
  /** 勢力ごとに、イベントフィルタが伏せたイベントの数。 */
  readonly hiddenEvents: Readonly<Record<string, number>>
  /** この操作の前に、許可される操作の集合を照合したか（選択フェーズ中の他操作の拒否の確認を含む）。 */
  readonly permissionsChecked: boolean
}

export interface F7ReplayMismatch {
  readonly stepIndex: number
  readonly step: F7ModelStep
  readonly expected: F7Observed
  readonly actual: F7Observed | null
  readonly differences: readonly CanonicalDifference[]
  readonly error: string | null
}

export interface F7RegressionPaths {
  readonly itfPath: string
  readonly diffPath: string
}

export interface F7ReplayResult {
  readonly ok: boolean
  readonly name: string
  readonly source: "mbt" | "tlc"
  readonly instance: F7InstanceName
  readonly maxTurns: number
  readonly fogEnabled: boolean
  readonly choiceEnabled: boolean
  readonly totalSteps: number
  readonly comparedSteps: number
  readonly steps: readonly F7ReplayStep[]
  readonly mismatch?: F7ReplayMismatch
  readonly regression?: F7RegressionPaths
}

export interface F7ReplayOptions {
  readonly engine?: F7EngineAdapter
  readonly instance?: F7InstanceName
  /** 不一致の保存先。null なら保存しない。既定は DEFAULT_REGRESSION_DIR（tests/regressions/itf）。 */
  readonly regressionDir?: string | null
  /** 許可される操作の集合の照合（既定 true）。 */
  readonly checkPermissions?: boolean
}

// ---- 操作の決定 ----

/**
 * f7_mbt の step（stepB の各枝）とガイド付き step の操作名 → 機械の操作名。F5 の別名（PlanMove など）は f5StepFromMbt が読み替える。
 */
export const F7_ACTION_ALIASES: Readonly<Record<string, string>> = {
  stepMoveAny: "StepMove",
  meleeAny: "MeleeAttack",
  rangedAny: "RangedAttack",
  buildAny: "BuildFacility",
  recruitB: "Recruit",
  unlockAny: "UnlockTech",
  researchAny: "AdditionalResearch",
  endB: "EndPlayerTurn",
  chooseAny: "ChooseRuinsReward",
  PlanMelee: "MeleeAttack",
  PlanChoose: "ChooseRuinsReward",
  SkirmishChoose: "ChooseRuinsReward",
  SkirmishRecruit: "Recruit",
}

/** --mbt の1状態の mbt 情報から操作を決める。操作の引数のキーだけを読み、中間値の束縛は読まない。 */
export function f7StepFromMbt(index: number, mbt: MbtInfo): F7ModelStep {
  const action = F7_ACTION_ALIASES[mbt.actionTaken] ?? mbt.actionTaken
  if (action === "ChooseRuinsReward") {
    const pick = mbt.nondetPicks.get("choiceIndex")
    if (pick === undefined) throw new F7ReplayError(`ステップ${index}: nondetPicks に choiceIndex がありません`)
    const choiceIndex = Number(asInt(pick))
    if (!Number.isSafeInteger(choiceIndex)) throw new F7ReplayError(`ステップ${index}: choiceIndex が安全な整数ではありません`)
    return { action, choiceIndex }
  }
  try {
    return f5StepFromMbt(index, { actionTaken: action, nondetPicks: mbt.nondetPicks })
  } catch (error) {
    throw new F7ReplayError(error instanceof Error ? error.message : String(error))
  }
}

const asTech = (index: number, value: string): TechId => {
  if (!(TECH_IDS as readonly string[]).includes(value)) throw new F7ReplayError(`ステップ${index}: 知らない技術です: ${value}`)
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
  | { kind: "capture" }
  | { kind: "choose"; choiceIndex: number }
  | { kind: "stay" }

/** TLC の反例: 独立チェッカー（霧と選択フェーズの規則も確かめる）の分類から操作を決める。 */
function stepsFromChecker(loaded: LoadedF7Trace, instance: F7InstanceName): F7ModelStep[] {
  const raw = parseStrictItfJson(loaded.text, loaded.name).states as Record<string, unknown>[]
  let transitions: CheckerTransition[]
  try {
    transitions = classifyF7Transitions(raw, instance) as CheckerTransition[]
  } catch (error) {
    throw new F7ReplayError(`${loaded.name}: 状態の差から操作を逆算できません: ${error instanceof Error ? error.message : String(error)}`)
  }
  return [
    { action: "init" },
    ...transitions.map((t, i): F7ModelStep => {
      switch (t.kind) {
        case "move":
          return { action: "StepMove", unit: t.unit, to: t.to }
        case "attack": {
          const crit = t.crit ?? decodeF5ModelSummary(loaded.trace.states[i + 1] as ItfState, F7_EXTRA_KEYS).crit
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
        case "capture":
          return { action: "EndPlayerTurn" }
        case "choose":
          return { action: "ChooseRuinsReward", choiceIndex: t.choiceIndex }
        case "stay":
          return { action: "stayFinished" }
      }
    }),
  ]
}

/** PLOTTABLE・RECRUITERS・UNLOCKERS × UNLOCKABLE・RESEARCHERS の外の操作、許されない非決定の選択はトレースの不備。 */
function checkStepAllowed(index: number, step: F7ModelStep, before: F7State | undefined, instance: F7InstanceName): void {
  const inst = F7_INSTANCES[instance]
  const has = (list: readonly string[], x: string): boolean => list.includes(x)
  if ("unit" in step && !has(inst.plottable, step.unit)) throw new F7ReplayError(`ステップ${index}: 操作できない部隊 ${step.unit} の ${step.action}（PLOTTABLE 外）`)
  if (step.action === "MeleeAttack" && step.crit && !inst.allowCrit) throw new F7ReplayError(`ステップ${index}: ALLOW_CRIT = false なのに会心あり`)
  if (step.action === "AdditionalResearch" && step.fumble && !inst.allowFumble) throw new F7ReplayError(`ステップ${index}: ALLOW_FUMBLE = false なのにファンブル`)
  if (step.action === "UnlockTech" && !has(inst.unlockable, step.tech)) throw new F7ReplayError(`ステップ${index}: 解禁できない技術 ${step.tech}（UNLOCKABLE 外）`)
  if (step.action === "ChooseRuinsReward" && !inst.choiceEnabled) throw new F7ReplayError(`ステップ${index}: 選択なしのインスタンスで報酬選択`)
  if (before === undefined) return
  const p = before.activePlayer
  if (step.action === "Recruit" && !has(inst.recruiters, p)) throw new F7ReplayError(`ステップ${index}: 徴兵できない勢力 ${p} の徴兵（RECRUITERS 外）`)
  if (step.action === "UnlockTech" && !has(inst.unlockers, p)) throw new F7ReplayError(`ステップ${index}: 解禁できない勢力 ${p} の解禁（UNLOCKERS 外）`)
  if (step.action === "AdditionalResearch" && !has(inst.researchers, p)) throw new F7ReplayError(`ステップ${index}: 追加研究できない勢力 ${p} の追加研究（RESEARCHERS 外）`)
}

// ---- 1ステップの実行 ----

function accepted(operation: string, result: CommandResult): Performed {
  if (result.ok) return result
  throw new EngineDivergence(`${operation} が拒否された: ${result.reason}${result.detail === undefined ? "" : `（${result.detail}）`}`)
}

/** 1ステップをエンジンで実行する。決着後は F5 と同じ全操作の拒否に、報酬選択の拒否も加える。 */
export function performF7Step(engine: F7EngineAdapter, current: EngineState, step: F7ModelStep): Performed {
  if (step.action === "ChooseRuinsReward") return accepted(`chooseRuinsReward(${step.choiceIndex})`, engine.chooseRuinsReward(current, step.choiceIndex))
  if (step.action === "stayFinished") {
    for (const i of [0, 1]) {
      const r = engine.chooseRuinsReward(current, i)
      if (r.ok || r.reason !== "GameFinished" || r.state !== current || r.events.length > 0) {
        throw new EngineDivergence(`決着後の chooseRuinsReward(${i}) が GameFinished で拒否されない`)
      }
    }
  }
  return performF5Step(engine as unknown as typeof CORE_F5_ENGINE, current, step)
}

/** NoAction の空の要約（init の要約と同じ形）。 */
const noAction = (before: EngineState | undefined): F5Summary => projectF5EngineSummary("init", before, [])
const sorted = (xs: readonly number[]): number[] => [...xs].sort((a, b) => a - b)

/** エンジンの1操作のイベントから、モデルの lastAction と同じ要約を組み立てる（ファイル冒頭の 2）。 */
export function projectF7EngineSummary(step: F7ModelStep, before: EngineState | undefined, performed: Performed): F5Summary {
  const { events } = performed
  const inChoice = performed.state.phase === "RuinsRewardChoice"
  if (step.action === "EndPlayerTurn" && inChoice) {
    if (eventsOfKind(events, "PlayerTurnEnded").length > 0) throw new F7ProjectionError("選択フェーズに入る手番終了で PlayerTurnEnded が出ました")
    return {
      ...noAction(before),
      captured: sorted(eventsOfKind(events, "TilesCapturedAtTurnEnd").map((e) => e.tileId)),
      firstArrival: sorted(eventsOfKind(events, "FirstArrivalIncomeGranted").map((e) => e.tileId)),
      defenseDestroyed: sorted(eventsOfKind(events, "FacilityDestroyed").filter((e) => e.facility === "Defense").map((e) => e.tileId)),
    }
  }
  if (step.action === "ChooseRuinsReward") {
    const explored = eventsOfKind(events, "RuinsExplored")
    if (explored.length !== 1) throw new F7ProjectionError(`報酬選択の RuinsExplored が ${explored.length} 件です`)
    if (inChoice) return { ...noAction(before), ruinsExplored: [explored[0]!.tileId] }
    return projectF5EngineSummary("EndPlayerTurn", before, events.filter((e) => e.kind !== "RuinsExplored"))
  }
  return projectF5EngineSummary(step.action, before, events)
}

// ---- 許可される操作の集合 ----

const CHOICE = "F7RuinsRewardChoice"
const asCoreState = ({ explored: _e, snapshots: _s, observation: _o, f7Phase: _f, pendingRuinsChoices: _p, ...core }: F7State) => core

/** モデルが許す操作。選択フェーズ中は ChooseRuinsReward(0..候補数-1) だけ、手番中は独立チェッカーの f5_mbt の後続をインスタンスで絞ったもの。 */
function modelPermissions(instance: F7InstanceName, state: F7State): Set<string> {
  if (state.f7Phase === CHOICE) {
    return new Set((state.pendingRuinsChoices[0]?.candidates ?? []).map((_, i) => `ChooseRuinsReward ${i}`))
  }
  const inst = F7_INSTANCES[instance]
  const p = state.activePlayer
  const out = new Set<string>()
  for (const { transition: t } of f5Successors("f5_mbt", f5CheckerState(asCoreState(state)) as never) as { transition: Record<string, any> }[]) {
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

/** TS が受け付ける操作（PLOTTABLE の部隊・RECRUITERS・UNLOCKERS × UNLOCKABLE・RESEARCHERS の勢力と、報酬選択の添字 -1〜2 を試す）。 */
function enginePermissions(engine: F7EngineAdapter, instance: F7InstanceName, state: EngineState): { readonly allowed: Set<string>; readonly skipRecruit: boolean } {
  const { plottable, recruiters, unlockers, unlockable, researchers } = F7_INSTANCES[instance]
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
  for (const i of [-1, 0, 1, 2]) {
    const direct = engine.chooseRuinsReward(state, i).ok
    const viaCommand = engine.applyCommand(state, { kind: "ChooseRuinsReward", choiceIndex: i }).ok
    if (direct !== viaCommand) throw new EngineDivergence(`chooseRuinsReward(${i}) と applyCommand(ChooseRuinsReward ${i}) の受け付けが違う`)
    if (direct) allowed.add(`ChooseRuinsReward ${i}`)
  }
  return { allowed, skipRecruit }
}

function checkPermissions(engine: F7EngineAdapter, instance: F7InstanceName, expected: F7State, current: EngineState): void {
  if (expected.status !== "Playing") return
  const model = modelPermissions(instance, expected)
  const { allowed, skipRecruit } = enginePermissions(engine, instance, current)
  if (skipRecruit) model.delete("Recruit")
  const onlyModel = [...model].filter((k) => !allowed.has(k)).sort()
  const onlyEngine = [...allowed].filter((k) => !model.has(k)).sort()
  if (onlyModel.length > 0 || onlyEngine.length > 0) {
    throw new EngineDivergence(`許可される操作の集合が違う: モデルだけ [${onlyModel.join(", ")}]、TS だけ [${onlyEngine.join(", ")}]`)
  }
  // 歩く前の長距離攻撃の目標は、手番の勢力の観測で見えている敵の上（F6 と同じ P6-05）。
  const obs = expected.observation[expected.activePlayer]
  for (const key of allowed) {
    const m = /^RangedAttack (\w+) (\d+)$/.exec(key)
    if (m === null) continue
    const target = Number(m[2])
    const seen = F7_UNIT_IDS.some((id) => !id.startsWith(expected.activePlayer) && obs?.units[id]?.seen === true && obs.units[id]?.pos === target)
    if (!seen) throw new EngineDivergence(`長距離攻撃 ${key} の目標が手番の勢力の観測（モデル）で見えていない`)
  }
}

// ---- イベントフィルタの漏れ検査 ----

/**
 * F6 の検査（視界外の変化・相手の秘匿数値の漏れ、自軍と公開のイベントの欠落、決着時の全公開）に、M5c の遺跡報酬の提示
 * RuinsRewardOffered（候補・選択フェーズの存在）を霧ありの進行中に相手へ残していないかを足す。問題の説明を返す（なければ空）。
 */
export function f7EventLeaks(
  events: readonly GameEvent[],
  kept: readonly GameEvent[],
  p: PlayerId,
  before: EngineState,
  after: EngineState,
  expBefore: F7State,
  expAfter: F7State,
): string[] {
  const problems = f6EventLeaks(events, kept, p, before, after, expBefore as unknown as F6State, expAfter as unknown as F6State)
  if (!after.config.fogEnabled || after.status === "Finished") return problems
  for (const e of kept) {
    if (e.kind === "RuinsRewardOffered" && e.player !== p) problems.push(`${p} に RuinsRewardOffered#${e.seq} が漏れた（相手の遺跡報酬の候補・選択フェーズ）`)
  }
  return problems
}

// ---- 再生 ----

function describeError(error: unknown): string {
  return error instanceof EngineDivergence
    ? error.message
    : error instanceof F7ProjectionError || error instanceof F6ProjectionError || error instanceof F5ProjectionError
      ? `射影できない状態: ${error.message}`
      : `エンジンの例外: ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}`
}

function detectInstance(trace: ItfTrace): F7InstanceName {
  const { module } = localVariables(trace.states[0] as ItfState)
  if (!Object.hasOwn(F7_INSTANCES, module)) throw new F7ReplayError(`知らない F7 のモジュールです: ${module || "（接頭辞なし）"}`)
  return module as F7InstanceName
}

function detectSource(states: readonly ItfState[]): "mbt" | "tlc" {
  const withMbt = states.filter((state) => state.mbt !== undefined).length
  if (withMbt !== 0 && withMbt !== states.length) throw new F7ReplayError(`mbt 情報が ${states.length} 状態のうち ${withMbt} 状態にしかありません`)
  return withMbt === 0 ? "tlc" : "mbt"
}

/** 遷移後の状態の TS 拡張の検査（両勢力の PlayerObservation・God の全公開）。 */
function checkExtensions(engine: F7EngineAdapter, state: EngineState): void {
  for (const p of PLAYER_IDS) checkF7ObservationExtensions(state, p, engine.projectObservation(state, p))
  const god = engine.projectObservation(state, "God")
  const tiles = state.board.graph.tileIds
  const alive = Object.values(state.units).filter((u) => u.hp > 0).map((u) => u.id).sort()
  if (!tiles.every((t) => god.tiles[t]?.visibility === "Visible") || PLAYER_IDS.some((q) => !god.economy[q].shown) ||
    JSON.stringify(Object.keys(god.units).sort()) !== JSON.stringify(alive) || god.vpBreakdown !== state.vpBreakdown ||
    god.phase !== state.phase || JSON.stringify(god.pendingRuinsChoice) !== JSON.stringify(state.pendingRuinsChoices[0] ?? null)) {
    throw new EngineDivergence("God の観測が全公開ではない")
  }
}

export function replayF7Trace(loaded: LoadedF7Trace, options: F7ReplayOptions = {}): F7ReplayResult {
  const { engine = CORE_F7_ENGINE, regressionDir = DEFAULT_REGRESSION_DIR, checkPermissions: permissions = true } = options
  const { states } = loaded.trace
  const source = detectSource(states)
  const instance = options.instance ?? detectInstance(loaded.trace)
  const { maxTurns, fogEnabled, choiceEnabled, board } = F7_INSTANCES[instance]
  const config = f7RuleConfig(maxTurns, fogEnabled, choiceEnabled)
  const checkerSteps = source === "tlc" ? stepsFromChecker(loaded, instance) : undefined

  const steps: F7ReplayStep[] = []
  let mismatch: F7ReplayMismatch | undefined
  let before: F7State | undefined
  let current: EngineState | undefined

  for (const [index, modelStep] of states.entries()) {
    const expectedState = decodeF7ModelState(modelStep)
    const step = checkerSteps?.[index] ?? f7StepFromMbt(index, modelStep.mbt as MbtInfo)
    if (index === 0 && step.action !== "init") throw new F7ReplayError(`状態0の操作が init ではありません: ${step.action}`)
    if (index > 0 && step.action === "init") throw new F7ReplayError(`ステップ${index}: init は最初のステップだけ`)
    checkStepAllowed(index, step, before, instance)
    checkF5PreSnapshot(index, modelStep, step as F5ModelStep, before as never, F7_EXTRA_KEYS)
    const expected: F7Observed = { state: expectedState, summary: decodeF5ModelSummary(modelStep, F7_EXTRA_KEYS) }

    let actual: F7Observed | null = null
    let error: string | null = null
    let events: readonly GameEvent[] = []
    let differences: CanonicalDifference[] = []
    let permissionsChecked = false
    const hiddenEvents: Record<string, number> = {}
    try {
      let performed: Performed
      if (current === undefined) {
        performed = { state: engine.createInitialState(config, f7BoardOf(board)), events: [] }
      } else {
        if (permissions && before !== undefined) {
          checkPermissions(engine, instance, before, current)
          permissionsChecked = before.status === "Playing"
        }
        performed = performF7Step(engine, current, step)
      }
      events = performed.events
      actual = {
        state: projectF7EngineState(performed.state, engine.projectObservation),
        summary: current === undefined ? noAction(undefined) : projectF7EngineSummary(step, current, performed),
      }
      differences = diffF7(expected, actual)
      if (differences.length === 0) {
        const c = performed.state.config
        if (c.fogEnabled !== fogEnabled || c.ruinsChoiceEnabled !== choiceEnabled) {
          throw new EngineDivergence(`設定 fogEnabled = ${c.fogEnabled}・ruinsChoiceEnabled = ${c.ruinsChoiceEnabled} がインスタンスと違う`)
        }
        checkExtensions(engine, performed.state)
        if (current !== undefined && before !== undefined) {
          for (const p of PLAYER_IDS) {
            const kept = engine.projectEventsForPlayer(performed.events, p, current, performed.state)
            const leaks = f7EventLeaks(performed.events, kept, p, current, performed.state, before, expectedState)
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
    steps.push({ index, step, events, hiddenEvents, permissionsChecked, ...expected })
    before = expectedState
  }

  const result: F7ReplayResult = {
    ok: mismatch === undefined,
    name: loaded.name,
    source,
    instance,
    maxTurns,
    fogEnabled,
    choiceEnabled,
    totalSteps: states.length,
    comparedSteps: steps.length,
    steps,
    ...(mismatch === undefined ? {} : { mismatch }),
  }
  if (mismatch === undefined || regressionDir === null) return result
  return { ...result, regression: saveF7Regression(regressionDir, loaded, result) }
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
export function saveF7Regression(dir: string, loaded: LoadedF7Trace, result: F7ReplayResult): F7RegressionPaths {
  const { mismatch } = result
  if (mismatch === undefined) throw new F7ReplayError(`${result.name}: 一致しているので保存する不一致がありません`)
  const safeName = loaded.name.replace(/[^A-Za-z0-9_-]+/g, "_")
  const base = `${result.instance}--${safeName}--step${String(mismatch.stepIndex).padStart(2, "0")}--${contentHash(loaded.text)}`
  const itfPath = join(dir, `${base}.itf.json`)
  const diffPath = join(dir, `${base}.diff.json`)
  const diff = {
    trace: loaded.name, itfFile: basename(itfPath), source: result.source, instance: result.instance, maxTurns: result.maxTurns,
    fogEnabled: result.fogEnabled, choiceEnabled: result.choiceEnabled, totalSteps: result.totalSteps, ...mismatch,
  }
  mkdirSync(dir, { recursive: true })
  writeFileSync(itfPath, loaded.text)
  writeFileSync(diffPath, `${JSON.stringify(diff, keepUnserializable, 2)}\n`)
  return { itfPath, diffPath }
}
