// 故意に v0.3 の規則を壊したエンジン（ミューテーション）。照合が不一致を検出できることを確かめるためだけに使う。
// src/core は変えず、操作の結果か設定を1か所だけ壊す。
import type { CommandResult, EngineState } from "../../../src/core/engine.ts"
import type { RuleConfig } from "../../../src/core/ruleset.ts"
import type { TileId, TileState, TurnUnit, UnitId } from "../../../src/core/types.ts"
import { otherPlayer } from "../../../src/core/types.ts"
import { CORE_ENGINE } from "../replay-runner.ts"
import type { EngineAdapter } from "../replay-runner.ts"

export interface EngineMutation {
  readonly id: string
  readonly label: string
  readonly engine: EngineAdapter
  /** 検出できなければならない Witness（固定フィクスチャ）。省略時は固定シードのトレースのどれかで検出する。 */
  readonly witness?: string
  /** 差分の経路（または不一致の理由）に現れなければならない文字列。 */
  readonly evidence: string
}

type Edit = (after: EngineState, before: EngineState) => EngineState

const patchUnit = (state: EngineState, id: UnitId, patch: Partial<TurnUnit>): EngineState => ({
  ...state,
  units: { ...state.units, [id]: { ...state.units[id], ...patch } },
})

const patchTile = (state: EngineState, id: TileId, patch: Partial<TileState>): EngineState => ({
  ...state,
  tiles: { ...state.tiles, [id]: { ...(state.tiles[id] as TileState), ...patch } },
})

/** 受け付けた操作の結果の状態だけを書き換える。 */
function editAccepted(result: CommandResult, before: EngineState, edit: Edit): CommandResult {
  return result.ok ? { ...result, state: edit(result.state, before) } : result
}

const afterStep = (edit: (after: EngineState, before: EngineState, unitId: UnitId, toTile: TileId) => EngineState): EngineAdapter => ({
  ...CORE_ENGINE,
  stepUnit: (state, unitId, toTile) =>
    editAccepted(CORE_ENGINE.stepUnit(state, unitId, toTile), state, (after, before) => edit(after, before, unitId, toTile)),
})

const afterAttack = (edit: (after: EngineState, before: EngineState, unitId: UnitId, target: TileId) => EngineState): EngineAdapter => ({
  ...CORE_ENGINE,
  attackUnit: (state, unitId, target) =>
    editAccepted(CORE_ENGINE.attackUnit(state, unitId, target), state, (after, before) => edit(after, before, unitId, target)),
})

const afterEnd = (edit: Edit): EngineAdapter => ({
  ...CORE_ENGINE,
  endPlayerTurn: (state) => editAccepted(CORE_ENGINE.endPlayerTurn(state), state, edit),
})

const withConfig = (overrides: (config: RuleConfig) => Partial<RuleConfig>): EngineAdapter => ({
  ...CORE_ENGINE,
  createInitialState: (boardId, config) => CORE_ENGINE.createInitialState(boardId, { ...config, ...overrides(config) }),
})

/** 攻撃で相手が生き残った（撃破できなかった）か。 */
const defenderSurvived = (after: EngineState, before: EngineState, target: TileId): boolean =>
  Object.values(before.units).some((u) => u.hp > 0 && u.pos === target && (after.units[u.id]?.hp ?? 0) > 0)

export const ENGINE_MUTATIONS: readonly EngineMutation[] = [
  {
    id: "captureOnMove",
    label: "移動した時点で到着マスを領有する（V3-05 違反）",
    engine: afterStep((after, _before, unitId, toTile) =>
      after.board.graph.getTerrain(toTile) === "Land" ? patchTile(after, toTile, { owner: after.units[unitId].owner }) : after,
    ),
    witness: "W-01",
    evidence: "state.tiles.6.owner",
  },
  {
    id: "failedAttackReturnsHome",
    label: "1歩後の攻撃が不発なら出発元へ戻す（V3-Q2 違反）",
    engine: afterAttack((after, before, unitId, target) => {
      const unit = after.units[unitId]
      if (!defenderSurvived(after, before, target) || unit.hp <= 0 || !unit.hasMovedThisTurn) return after
      return patchUnit(after, unitId, { pos: unit.stationedAtTurnStart })
    }),
    witness: "W-04",
    evidence: "state.units.A1.pos",
  },
  {
    id: "revisitAllowed",
    label: "訪問済みマスを記録せず、往復移動を許す（V3-Q3 違反）",
    engine: afterStep((after, before, unitId) => patchUnit(after, unitId, { visitedThisTurn: before.units[unitId].visitedThisTurn })),
    witness: "W-01",
    evidence: "state.units.A0.visitedThisTurn",
  },
  {
    id: "secondUnitKeepsSlot",
    label: "2部隊目が行動しても行動枠を減らさない（V3-04 違反）",
    engine: afterStep((after, before, unitId) =>
      !before.units[unitId].actedThisTurn && before.remainingSlots === 1 ? { ...after, remainingSlots: 1 } : after,
    ),
    witness: "W-03",
    evidence: "state.remainingSlots",
  },
  {
    id: "failedAttackAddsTraffic",
    label: "撃破できなかった攻撃でも、攻撃先の通行回数を +1 する（#7 違反）",
    engine: afterAttack((after, before, _unitId, target) => {
      if (!defenderSurvived(after, before, target)) return after
      const traffic = (after.tiles[target] as TileState).traffic + 1
      return patchTile(after, target, { traffic, hasRoad: traffic >= after.config.roadThreshold })
    }),
    witness: "W-04",
    evidence: "state.tiles.5.traffic",
  },
  {
    id: "killWithoutEntering",
    label: "撃破しても攻撃先へ進入しない（#2 違反）",
    engine: afterAttack((after, before, unitId, target) =>
      defenderSurvived(after, before, target) || after.units[unitId].pos !== target
        ? after
        : patchUnit(after, unitId, { pos: before.units[unitId].pos, visitedThisTurn: before.units[unitId].visitedThisTurn }),
    ),
    witness: "W-05",
    evidence: "state.units.B1.pos",
  },
  {
    id: "enemyCapitalPassWins",
    label: "空の敵首都へ入った時点で勝利にする（#5 違反）",
    engine: afterStep((after, _before, unitId, toTile) => {
      const owner = after.units[unitId].owner
      if (after.board.capitals[otherPlayer(owner)] !== toTile) return after
      return {
        ...after,
        phase: "GameOver",
        status: "Finished",
        remainingSlots: 0,
        winner: owner === "A" ? "WinnerA" : "WinnerB",
        victoryReason: "CapitalFall",
      }
    }),
    witness: "W-06",
    evidence: "state.status",
  },
  {
    id: "roadThreshold3",
    label: "道路化の閾値を3にする",
    engine: withConfig(() => ({ roadThreshold: 3 })),
    witness: "W-08",
    evidence: "hasRoad",
  },
  {
    id: "attackPower1",
    label: "攻撃力を1（表示0.5）にする",
    engine: withConfig(() => ({ attackPower: 1 })),
    witness: "W-04",
    evidence: "state.units.B1.hp",
  },
  {
    id: "noCounterAttack",
    label: "撃破されなかった防衛側が反撃しない（#2 違反）",
    engine: afterAttack((after, before, unitId, target) =>
      defenderSurvived(after, before, target) ? patchUnit(after, unitId, { hp: before.units[unitId].hp }) : after,
    ),
    witness: "W-04",
    evidence: "state.units.A1.hp",
  },
  {
    id: "timeUpOneTurnLate",
    label: "時間切れを1ターン遅らせる（maxTurns + 1。既定 10T → 11T に相当）",
    engine: withConfig((config) => ({ maxTurns: config.maxTurns + 1 })),
    evidence: "state.status",
  },
  {
    id: "actionsAfterFinish",
    label: "決着後も手番終了を受け付ける（P-11 違反）",
    engine: {
      ...CORE_ENGINE,
      endPlayerTurn: (state) => (state.status === "Finished" ? { ok: true, state, events: [] } : CORE_ENGINE.endPlayerTurn(state)),
    },
    witness: "W-07",
    evidence: "GameFinished",
  },
  {
    id: "stationedNotUpdated",
    label: "手番開始時に stationedAtTurnStart を更新しない（V3-08 違反）",
    engine: afterEnd((after, before) => {
      let state = after
      for (const id of Object.keys(after.units) as UnitId[]) {
        state = patchUnit(state, id, { stationedAtTurnStart: before.units[id].stationedAtTurnStart })
      }
      return state
    }),
    witness: "W-06",
    evidence: "stationedAtTurnStart",
  },
]
