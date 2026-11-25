// 故意に壊したエンジン（ミューテーション）。照合が不一致を検出できることを確かめるためだけに使う。
// src/core は変えず、操作の結果か設定を1か所だけ壊す。
import type { EngineState, EngineStep } from "../../../src/core/engine.ts"
import { eventsOfKind } from "../../../src/core/events.ts"
import type { GameEvent, SlotStepSummary } from "../../../src/core/events.ts"
import { createRuleConfig } from "../../../src/core/ruleset.ts"
import type { RuleConfig } from "../../../src/core/ruleset.ts"
import { PLAYER_IDS } from "../../../src/core/types.ts"
import type { TileId, TileState, UnitId, UnitState } from "../../../src/core/types.ts"
import { CORE_ENGINE } from "../replay-runner.ts"
import type { EngineAdapter, F1Action } from "../replay-runner.ts"

export interface EngineMutation {
  readonly id: string
  readonly label: string
  readonly engine: EngineAdapter
  /** 検出できなければならない Witness と、最初に食い違うステップ。 */
  readonly witness?: readonly [id: string, stepIndex: number]
  /** 最初に食い違う操作。 */
  readonly action: F1Action
  /** 差分（または理由）に現れなければならない場所。 */
  readonly evidence: string
}

interface SlotContext {
  readonly before: EngineState
  readonly summary: SlotStepSummary
  readonly events: readonly GameEvent[]
}

/** 枠の解決のあとの状態を書き換える。 */
function afterSlot(edit: (state: EngineState, slot: SlotContext) => EngineState): EngineAdapter {
  return {
    ...CORE_ENGINE,
    resolveNextSlot: (before): EngineStep => {
      const step = CORE_ENGINE.resolveNextSlot(before)
      const [{ summary }] = eventsOfKind(step.events, "SlotResolved")
      return { ...step, state: edit(step.state, { before, summary, events: step.events }) }
    },
  }
}

/** 枠の要約だけを書き換える。 */
function afterSummary(edit: (summary: SlotStepSummary, state: EngineState) => Partial<SlotStepSummary>): EngineAdapter {
  return {
    ...CORE_ENGINE,
    resolveNextSlot: (before): EngineStep => {
      const step = CORE_ENGINE.resolveNextSlot(before)
      const events = step.events.map((event) =>
        event.kind === "SlotResolved"
          ? { ...event, summary: { ...event.summary, ...edit(event.summary, step.state) } }
          : event,
      )
      return { ...step, events }
    },
  }
}

const withConfig = (overrides: (config: RuleConfig) => Partial<RuleConfig>): EngineAdapter => ({
  ...CORE_ENGINE,
  createInitialState: (board, config) =>
    CORE_ENGINE.createInitialState(board, createRuleConfig({ ...config, ...overrides(config) })),
})

const afterEndTurn = (edit: (state: EngineState, before: EngineState) => EngineState): EngineAdapter => ({
  ...CORE_ENGINE,
  endTurn: (before) => {
    const step = CORE_ENGINE.endTurn(before)
    return { ...step, state: edit(step.state, before) }
  },
})

const editUnits = (state: EngineState, ids: Iterable<UnitId>, edit: (unit: UnitState) => Partial<UnitState>): EngineState => {
  const units = { ...state.units }
  for (const id of ids) units[id] = { ...units[id], ...edit(units[id]) }
  return { ...state, units }
}

const editTiles = (state: EngineState, ids: Iterable<TileId>, edit: (tile: TileState) => Partial<TileState>): EngineState => {
  const tiles: Record<TileId, TileState> = { ...state.tiles }
  for (const id of ids) tiles[id] = { ...tiles[id], ...edit(tiles[id]) }
  return { ...state, tiles }
}

const conflictIds = (summary: SlotStepSummary): UnitId[] => [...summary.sameDestConflicts, ...summary.headOnConflicts]

/** 失効せずに解決へ進んだが、進入しなかった移動。 */
const failedMoves = (summary: SlotStepSummary) =>
  PLAYER_IDS.map((player) => summary.lastCommands[player])
    .filter((command) => command.type === "Move")
    .filter(({ unitId }) => !summary.skippedCommands.some((skip) => skip.unitId === unitId))
    .filter(({ unitId }) => !summary.settledMoves.some((move) => move.unitId === unitId))

const destinationOf = (summary: SlotStepSummary, id: UnitId): TileId => {
  const command = PLAYER_IDS.map((player) => summary.lastCommands[player]).find((c) => c.type === "Move" && c.unitId === id)
  if (command?.type !== "Move") throw new Error(`${id} の命令がない`)
  return command.path[command.path.length - 1]
}

export const ENGINE_MUTATIONS: readonly EngineMutation[] = [
  // ---- 状態の遷移を壊す ----
  {
    id: "passThroughCaptures",
    label: "通過マスも領有する（P-03）",
    engine: afterSlot((state, { summary }) =>
      summary.settledMoves
        .filter((move) => move.path.length === 2)
        .reduce((acc, move) => editTiles(acc, [move.path[0]], () => ({ owner: move.owner })), state),
    ),
    witness: ["W-03", 3],
    action: "ResolveSlot",
    evidence: "state.tiles.3.owner",
  },
  {
    id: "asymmetricConflictDamage",
    label: "同着・すれ違いでAだけダメージを受けない（P-08）",
    engine: afterSlot((state, { before, summary }) =>
      editUnits(
        state,
        conflictIds(summary).filter((id) => id.startsWith("A")),
        (unit) => ({ hp: before.units[unit.id].hp, pos: unit.hp > 0 ? unit.pos : before.units[unit.id].pos }),
      ),
    ),
    witness: ["W-01b", 2],
    action: "ResolveSlot",
    evidence: "state.units.A0.hp",
  },
  {
    id: "d11WinnerEnters",
    label: "D-11の勝者を、第三の部隊がいる行き先へ進入させる",
    engine: afterSlot((state, { summary }) =>
      summary.d11BlockedCount === 0
        ? state
        : editUnits(
            state,
            conflictIds(summary).filter((id) => state.units[id].hp > 0),
            (unit) => ({ pos: destinationOf(summary, unit.id) }),
          ),
    ),
    witness: ["W-D11", 6],
    action: "ResolveSlot",
    evidence: "state.units.A0.pos",
  },
  {
    id: "failedMoveAddsTraffic",
    label: "失敗した移動でも通行回数を加算する（#7）",
    engine: afterSlot((state, { summary }) =>
      failedMoves(summary).reduce((acc, move) => editTiles(acc, move.path, (t) => ({ traffic: t.traffic + 1 })), state),
    ),
    witness: ["W-01b", 2],
    action: "ResolveSlot",
    evidence: "state.tiles.3.traffic",
  },
  {
    id: "trafficOnArrivalOnly",
    label: "通過マスの通行回数を加算しない（#7）",
    engine: afterSlot((state, { before, summary }) =>
      summary.settledMoves
        .filter((move) => move.path.length === 2)
        .reduce((acc, move) => editTiles(acc, [move.path[0]], () => ({ traffic: before.tiles[move.path[0]].traffic })), state),
    ),
    witness: ["W-03", 3],
    action: "ResolveSlot",
    evidence: "state.tiles.3.traffic",
  },
  {
    id: "headOnPassesThrough",
    label: "正面すれ違いで戦わずに入れ替わる（#1）",
    engine: afterSlot((state, { before, summary }) =>
      editUnits(state, summary.headOnConflicts, (unit) => ({
        hp: before.units[unit.id].hp,
        pos: destinationOf(summary, unit.id),
      })),
    ),
    witness: ["W-08h", 2],
    action: "ResolveSlot",
    evidence: "state.units.A1.pos",
  },
  {
    id: "meleeWithoutCounter",
    label: "近接の反撃がない（#2）",
    engine: afterSlot((state, { before, events }) =>
      eventsOfKind(events, "MeleeResolved")
        .filter((melee) => melee.defenderCounterDamage > 0)
        .reduce(
          (acc, melee) =>
            editUnits(acc, [melee.attackerId], (unit) => ({
              hp: unit.hp + melee.defenderCounterDamage,
              pos: melee.attackerDied ? before.units[unit.id].pos : unit.pos,
            })),
          state,
        ),
    ),
    witness: ["W-01a", 2],
    action: "ResolveSlot",
    evidence: "state.units.A1.hp",
  },
  {
    id: "dependentMoveFails",
    label: "空くマスへの移動を失敗させる（#3）",
    engine: afterSlot((state, { before, summary }) =>
      editUnits(state, summary.dependentMovesSucceeded, (unit) => ({ pos: before.units[unit.id].pos })),
    ),
    action: "ResolveSlot",
    evidence: ".pos",
  },
  {
    id: "d13UsesFullHp",
    label: "D-13の第2戦闘を残HPでなく枠開始時のHPで解決する",
    engine: afterSlot((state, { before, summary, events }) =>
      eventsOfKind(events, "MeleeResolved")
        .filter((melee) => melee.isSecondCombatD13 && summary.d13SecondCombatOccurred)
        .reduce(
          (acc, melee) =>
            editUnits(acc, [melee.defenderId], (unit) => ({
              hp: before.units[unit.id].hp - melee.attackerDamageDealt,
              pos: before.units[unit.id].pos,
            })),
          state,
        ),
    ),
    witness: ["W-D13", 3],
    action: "ResolveSlot",
    evidence: "state.units.B1.hp",
  },
  {
    id: "deadUnitKeepsTile",
    label: "消滅した部隊の位置を -1 にせず残す",
    engine: afterSlot((state, { before }) =>
      editUnits(
        state,
        Object.values(state.units).filter((unit) => unit.hp <= 0 && before.units[unit.id].hp > 0).map((unit) => unit.id),
        (unit) => ({ pos: before.units[unit.id].pos }),
      ),
    ),
    witness: ["W-03", 3],
    action: "ResolveSlot",
    evidence: "state.units.A1.pos",
  },
  {
    id: "skippedNotActed",
    label: "失効したコマンドを行動済みに数えない",
    engine: afterSlot((state, { summary }) => ({
      ...state,
      actedThisTurn: state.actedThisTurn.filter((id) => !summary.skippedCommands.some((skip) => skip.unitId === id)),
    })),
    witness: ["W-01a", 2],
    action: "ResolveSlot",
    evidence: "state.actedThisTurn",
  },
  {
    id: "actedDuplicated",
    label: "行動済みに同じ部隊を2回入れる",
    engine: afterSlot((state) => ({ ...state, actedThisTurn: state.actedThisTurn.flatMap((id) => [id, id]) })),
    witness: ["W-01b", 2],
    action: "ResolveSlot",
    evidence: "state.actedThisTurn",
  },
  {
    id: "plotsNotCleared",
    label: "解決した枠の予約を NoCommand に戻さない",
    engine: afterSlot((state, { before }) => ({ ...state, plots: before.plots })),
    witness: ["W-01b", 2],
    action: "ResolveSlot",
    evidence: "state.plots.A[0]",
  },
  {
    id: "roadFlagLost",
    label: "道路を次の枠で失う",
    engine: afterSlot((state, { before }) =>
      editTiles(state, Object.keys(before.tiles).map(Number).filter((id) => before.tiles[id].hasRoad), () => ({ hasRoad: false })),
    ),
    action: "ResolveSlot",
    evidence: ".hasRoad",
  },
  {
    id: "capitalFallIgnored",
    label: "首都が陥落しても続ける",
    engine: afterSlot((state) =>
      state.status === "Finished" ? { ...state, status: "Playing", winner: "NoWinner", phase: "EndingTurn" } : state,
    ),
    witness: ["W-11", 7],
    action: "ResolveSlot",
    evidence: "state.winner",
  },
  {
    id: "capitalFallWinnerSwapped",
    label: "首都陥落の勝者を取り違える",
    engine: afterSlot((state) =>
      state.status === "Finished" ? { ...state, winner: state.winner === "WinnerA" ? "WinnerB" : "WinnerA" } : state,
    ),
    witness: ["W-11", 7],
    action: "ResolveSlot",
    evidence: "state.winner",
  },
  {
    id: "actedNotClearedOnEndTurn",
    label: "ターン終了で行動済みを消さない",
    engine: afterEndTurn((state, before) => ({ ...state, actedThisTurn: before.actedThisTurn })),
    witness: ["W-09", 4],
    action: "EndTurn",
    evidence: "state.actedThisTurn",
  },
  {
    id: "timeUpDecidesWinner",
    label: "時間切れで勝者を決める（D-12）",
    engine: afterEndTurn((state) => (state.winner === "TimeUp" ? { ...state, winner: "WinnerA" } : state)),
    action: "EndTurn",
    evidence: "state.winner",
  },
  // ---- 設定を壊す ----
  {
    id: "roadThreshold3",
    label: "道路化の閾値を3にする",
    engine: withConfig(() => ({ roadThreshold: 3 })),
    action: "ResolveSlot",
    evidence: ".hasRoad",
  },
  {
    id: "attackPower1",
    label: "攻撃力を1にする",
    engine: withConfig(() => ({ attackPower: 1 })),
    witness: ["W-01b", 2],
    action: "ResolveSlot",
    evidence: "state.units.A0.hp",
  },
  {
    id: "oneMoreTurn",
    label: "ターン上限を1つ延ばす（D-12）",
    engine: withConfig((config) => ({ maxTurns: config.maxTurns + 1 })),
    action: "EndTurn",
    evidence: "state.status",
  },
  // ---- 枠の要約だけを壊す（状態は正しい） ----
  {
    id: "summaryMeleeCount",
    label: "要約の近接回数を1つ少なく数える",
    engine: afterSummary(({ meleeCount }) => ({ meleeCount: Math.max(0, meleeCount - 1) })),
    witness: ["W-01a", 2],
    action: "ResolveSlot",
    evidence: "summary.meleeCount",
  },
  {
    id: "summarySkipDropped",
    label: "要約から実在する部隊の失効を落とす",
    engine: afterSummary(() => ({ skippedCommands: [] })),
    witness: ["W-01a", 2],
    action: "ResolveSlot",
    evidence: "summary.skippedCommands",
  },
  {
    id: "summarySkipReason",
    label: "要約の失効理由を取り違える",
    engine: afterSummary(({ skippedCommands }) => ({
      skippedCommands: skippedCommands.map((skip) => ({ ...skip, reason: "InvalidPath" })),
    })),
    witness: ["W-01a", 2],
    action: "ResolveSlot",
    evidence: "summary.skippedCommands[0].reason",
  },
  {
    id: "summaryConflictTypeSwapped",
    label: "要約の同着とすれ違いを取り違える",
    engine: afterSummary(({ sameDestConflicts, headOnConflicts }) => ({
      sameDestConflicts: headOnConflicts,
      headOnConflicts: sameDestConflicts,
    })),
    witness: ["W-08h", 2],
    action: "ResolveSlot",
    evidence: "summary.headOnConflicts",
  },
  {
    id: "summaryMutualKillDropped",
    label: "要約から相打ちを落とす",
    engine: afterSummary(() => ({ mutualKills: [] })),
    witness: ["W-09", 6],
    action: "ResolveSlot",
    evidence: "summary.mutualKills",
  },
  {
    id: "summaryD11Dropped",
    label: "要約からD-11の件数を落とす",
    engine: afterSummary(() => ({ d11BlockedCount: 0 })),
    witness: ["W-D11", 6],
    action: "ResolveSlot",
    evidence: "summary.d11BlockedCount",
  },
  {
    id: "summaryD13Dropped",
    label: "要約からD-13の発生を落とす",
    engine: afterSummary(() => ({ d13SecondCombatOccurred: false })),
    witness: ["W-D13", 3],
    action: "ResolveSlot",
    evidence: "summary.d13SecondCombatOccurred",
  },
  {
    id: "summaryDependentFailedDropped",
    label: "要約から#3の失敗（近接）を落とす",
    engine: afterSummary(() => ({ dependentMovesFailedToMelee: [] })),
    witness: ["W-01c", 3],
    action: "ResolveSlot",
    evidence: "summary.dependentMovesFailedToMelee",
  },
  {
    id: "summarySettledDropped",
    label: "要約から進入した移動を落とす",
    engine: afterSummary(() => ({ settledMoves: [] })),
    witness: ["W-03", 3],
    action: "ResolveSlot",
    evidence: "summary.settledMoves",
  },
  {
    id: "summaryPreSlotFromResult",
    label: "要約の解決前の写しを解決後の値にする",
    engine: afterSummary((_summary, state) => ({ lastPreSlotUnits: state.units })),
    witness: ["W-01b", 2],
    action: "ResolveSlot",
    evidence: "summary.lastPreSlotUnits.A0.hp",
  },
  // ---- 操作の受け付けを壊す ----
  {
    id: "validatorRejectsTwoSteps",
    label: "予約の検証が2マス移動を拒否する",
    engine: {
      ...CORE_ENGINE,
      submitTurnPlots: (state, plots) =>
        PLAYER_IDS.some((player) => plots[player].some((c) => c.type === "Move" && c.path.length === 2))
          ? { ok: false, rejections: [{ player: "A", reason: "InvalidPathLength" }] }
          : CORE_ENGINE.submitTurnPlots(state, plots),
    },
    witness: ["W-03", 1],
    action: "PlotTurn",
    evidence: "InvalidPathLength",
  },
  {
    id: "finishedAcceptsEndTurn",
    label: "決着後のターン終了を受け付ける（P-11）",
    engine: {
      ...CORE_ENGINE,
      endTurn: (state) => (state.status === "Finished" ? { state, events: [] } : CORE_ENGINE.endTurn(state)),
    },
    witness: ["W-11", 8],
    action: "stayFinished",
    evidence: "endTurn",
  },
]
