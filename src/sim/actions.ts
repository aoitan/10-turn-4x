// M7a-02: EngineState 上の確定昇順の合法手列挙・コマンドキー・適用・リプレイ再現。
// src/core/engine.ts の公開検証器だけを使う。IO・時刻・乱数に依存しない。入力は書き換えない。
import type { AiCommand } from "../core/ai.ts"
import {
  applyCommand,
  canBuildFacility,
  createInitialState,
  endPlayerTurn,
  getAvailableAttacks,
  getAvailableMoves,
  getAvailableRangedTargets,
  getAvailableRecruitTiles,
  validateAdditionalResearch,
  validateEndPlayerTurn,
  validateRecruitUnit,
  validateUnlockTech,
} from "../core/engine.ts"
import type { CommandResult, EngineState } from "../core/engine.ts"
import { createRuleConfig } from "../core/ruleset.ts"
import type { RuleConfig } from "../core/ruleset.ts"
import type { BoardId } from "../core/types.ts"
import { FACILITY_TYPES, TECH_IDS, sortedUnitIds } from "../core/types.ts"
import { getSimBoardPreset } from "./experimental-boards.ts"
import type { SimBoardId } from "./experimental-boards.ts"

/** 掃引条件の上書き・霧設定・シードから、試合用の RuleConfig を作る。 */
export function createVariantConfig(overrides: Partial<RuleConfig>, fogEnabled: boolean, seed: number): RuleConfig {
  return createRuleConfig({ ...overrides, fogEnabled, rngSeed: seed })
}

const byNumber = (a: number, b: number): number => a - b

/** 手番の合法手を確定的な昇順で列挙する。決着済みは空。 */
export function enumerateLegalCommands(state: EngineState): readonly AiCommand[] {
  if (state.status === "Finished") return []
  if (state.phase === "RuinsRewardChoice") {
    const candidates = state.pendingRuinsChoices[0]?.candidates ?? []
    return candidates.map((_, choiceIndex): AiCommand => ({ kind: "ChooseRuinsReward", choiceIndex }))
  }
  if (state.phase === "ObjectiveChoice") {
    const candidates = state.pendingObjectiveChoice?.candidates ?? []
    return candidates.map((_, choiceIndex): AiCommand => ({ kind: "ChooseObjective", choiceIndex }))
  }
  if (state.phase !== "PlayerTurn") return []
  const out: AiCommand[] = []
  for (const tech of TECH_IDS) {
    if (validateUnlockTech(state, tech).ok) out.push({ kind: "UnlockTech", tech })
  }
  for (const id of sortedUnitIds(state.units)) {
    const unit = state.units[id]
    if (unit.owner !== state.activePlayer || unit.hp <= 0) continue
    for (const toTile of [...getAvailableMoves(state, id)].sort(byNumber)) out.push({ kind: "StepMove", unitId: id, toTile })
    for (const targetTile of [...getAvailableAttacks(state, id)].sort(byNumber)) out.push({ kind: "MeleeAttack", unitId: id, targetTile })
    for (const targetTile of [...getAvailableRangedTargets(state, id)].sort(byNumber)) out.push({ kind: "RangedAttack", unitId: id, targetTile })
    for (const facility of FACILITY_TYPES) {
      if (canBuildFacility(state, id, facility)) out.push({ kind: "BuildFacility", unitId: id, facility })
    }
  }
  const tiles = [...getAvailableRecruitTiles(state)].sort(byNumber)
  if (tiles.length > 0) {
    for (const targetTile of tiles) {
      if (validateRecruitUnit(state, targetTile).ok) out.push({ kind: "Recruit", targetTile })
    }
  } else if (validateRecruitUnit(state, undefined).ok) {
    // 満杯の不発還元。targetTile を付けると InvalidRecruitTile で拒否されるため省略する。
    out.push({ kind: "Recruit" })
  }
  if (validateAdditionalResearch(state).ok) out.push({ kind: "AdditionalResearch" })
  if (validateEndPlayerTurn(state).ok) out.push({ kind: "EndPlayerTurn" })
  return out
}

/** 決定論的な文字列表現（タイブレーク・重複検出用）。 */
export function commandKey(cmd: AiCommand): string {
  switch (cmd.kind) {
    case "StepMove":
      return `StepMove:${cmd.unitId}:${cmd.toTile}`
    case "MeleeAttack":
      return `MeleeAttack:${cmd.unitId}:${cmd.targetTile}`
    case "RangedAttack":
      return `RangedAttack:${cmd.unitId}:${cmd.targetTile}`
    case "BuildFacility":
      return `BuildFacility:${cmd.unitId}:${cmd.facility}`
    case "Recruit":
      return cmd.targetTile === undefined ? "Recruit:-" : `Recruit:${cmd.targetTile}`
    case "UnlockTech":
      return `UnlockTech:${cmd.tech}`
    case "AdditionalResearch":
      return "AdditionalResearch"
    case "ChooseRuinsReward":
      return `ChooseRuinsReward:${cmd.choiceIndex}`
    case "ChooseObjective":
      return `ChooseObjective:${cmd.choiceIndex}`
    case "EndPlayerTurn":
      return "EndPlayerTurn"
  }
}

/** 人間が読める短縮表記。 */
export function formatCommandShort(cmd: AiCommand): string {
  switch (cmd.kind) {
    case "StepMove":
      return `${cmd.unitId}→${cmd.toTile}`
    case "MeleeAttack":
      return `${cmd.unitId}近接→${cmd.targetTile}`
    case "RangedAttack":
      return `${cmd.unitId}射撃→${cmd.targetTile}`
    case "BuildFacility":
      return `${cmd.unitId}建設:${cmd.facility}`
    case "Recruit":
      return cmd.targetTile === undefined ? "徴兵(配置先自動)" : `徴兵@${cmd.targetTile}`
    case "UnlockTech":
      return `技術:${cmd.tech}`
    case "AdditionalResearch":
      return "追加研究"
    case "ChooseRuinsReward":
      return `遺跡報酬#${cmd.choiceIndex}`
    case "ChooseObjective":
      return `お題選択#${cmd.choiceIndex}`
    case "EndPlayerTurn":
      return "手番終了"
  }
}

/** 公開ファサードで 1 手を適用する（EndPlayerTurn は endPlayerTurn、それ以外は applyCommand）。 */
export function applyAiCommand(state: EngineState, cmd: AiCommand): CommandResult {
  return cmd.kind === "EndPlayerTurn" ? endPlayerTurn(state) : applyCommand(state, cmd)
}

export interface ReplayOutcome {
  /** 全コマンドを 0 拒否で適用できたか。 */
  readonly ok: boolean
  /** 最初に拒否されたコマンドの添字。なければ null。 */
  readonly rejectedAt: number | null
  /** 最後に受理された時点の状態。 */
  readonly state: EngineState
}

/**
 * 初期状態から全コマンドを順に適用する。拒否が出たらそこで止める。
 * transformInitialState を渡すと、初期状態の直後に適用する（playSimMatch と同じ加工で、文明ボーナス等の局を完全に再現する）。
 */
export function replayMatchCommands(
  boardId: SimBoardId,
  config: RuleConfig,
  commands: readonly AiCommand[],
  transformInitialState?: (state: EngineState) => EngineState,
): ReplayOutcome {
  let state = createInitialState(boardId as BoardId, config, getSimBoardPreset(boardId))
  if (transformInitialState) state = transformInitialState(state)
  for (let i = 0; i < commands.length; i++) {
    const result = applyAiCommand(state, commands[i])
    if (!result.ok) return { ok: false, rejectedAt: i, state }
    state = result.state
  }
  return { ok: true, rejectedAt: null, state }
}
