// 故意に M3（F0）の規則を壊したエンジン（ミューテーション）。照合が不一致を検出できることを確かめるためだけに使う。
// src/core は変えず、操作の結果か設定を1か所だけ壊す。
import type { CommandResult, EngineState } from "../../../src/core/engine.ts"
import type { RuleConfig } from "../../../src/core/ruleset.ts"
import { recomputeAllSupply } from "../../../src/core/supply.ts"
import type { PlayerId, TileId, TileState, TurnUnit, UnitId } from "../../../src/core/types.ts"
import { otherPlayer } from "../../../src/core/types.ts"
import { CORE_ENGINE } from "../replay-runner.ts"
import type { EngineAdapter } from "../replay-runner.ts"

export interface EngineMutation {
  readonly id: string
  readonly label: string
  readonly engine: EngineAdapter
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

const addTreasury = (state: EngineState, player: PlayerId, amount: number): EngineState =>
  amount === 0 ? state : { ...state, treasury: { ...state.treasury, [player]: state.treasury[player] + amount } }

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

/** 移動と攻撃の両方の結果を書き換える。 */
const afterInTurn = (edit: Edit): EngineAdapter => ({
  ...CORE_ENGINE,
  stepUnit: (state, unitId, toTile) => editAccepted(CORE_ENGINE.stepUnit(state, unitId, toTile), state, edit),
  attackUnit: (state, unitId, target) => editAccepted(CORE_ENGINE.attackUnit(state, unitId, target), state, edit),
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

/** 手番終了で新たに領有したマス（領有が変わった陸マス）。 */
const capturedAt = (after: EngineState, before: EngineState): TileId[] =>
  after.board.graph.tileIds.filter((t) => after.tiles[t]?.owner !== before.tiles[t]?.owner)

/** 手番終了で手番の勢力が収入を得たマス（収穫済みが false → true になった、または先着したマス）。 */
const harvestedAt = (after: EngineState, before: EngineState): TileId[] =>
  after.board.graph.tileIds.filter((t) => after.tiles[t]?.harvestedThisTurn && !before.tiles[t]?.harvestedThisTurn)

const supplyWith = (state: EngineState, tiles: EngineState["tiles"], units: EngineState["units"]): EngineState["connectedTiles"] =>
  recomputeAllSupply(state.board.graph, tiles, units, state.board.capitals)

export const ENGINE_MUTATIONS: readonly EngineMutation[] = [
  // ---- F1: 移動・戦闘・行動枠 ----
  {
    id: "captureOnMove",
    label: "移動した時点で到着マスを領有する（V3-05 違反）",
    engine: afterStep((after, _before, unitId, toTile) =>
      after.board.graph.getTerrain(toTile) === "Land" ? patchTile(after, toTile, { owner: after.units[unitId].owner }) : after,
    ),
    evidence: ".owner",
  },
  {
    id: "revisitAllowed",
    label: "訪問済みマスを記録せず、往復移動を許す（V3-Q3 違反）",
    engine: afterStep((after, before, unitId) => patchUnit(after, unitId, { visitedThisTurn: before.units[unitId].visitedThisTurn })),
    evidence: "visitedThisTurn",
  },
  {
    id: "secondUnitKeepsSlot",
    label: "2部隊目が行動しても行動枠を減らさない（V3-04 違反）",
    engine: afterInTurn((after, before) =>
      after.remainingSlots === 0 && before.remainingSlots === 1 ? { ...after, remainingSlots: 1 } : after,
    ),
    evidence: "remainingSlots",
  },
  {
    id: "failedAttackAddsTraffic",
    label: "撃破できなかった攻撃でも、攻撃先の通行回数を +1 する（#7 違反）",
    engine: afterAttack((after, before, _unitId, target) => {
      if (!defenderSurvived(after, before, target)) return after
      const traffic = (after.tiles[target] as TileState).traffic + 1
      return patchTile(after, target, { traffic, hasRoad: traffic >= after.config.roadThreshold })
    }),
    evidence: "traffic",
  },
  {
    id: "killWithoutEntering",
    label: "撃破しても攻撃先へ進入しない（#2 違反）",
    engine: afterAttack((after, before, unitId, target) =>
      defenderSurvived(after, before, target) || after.units[unitId].pos !== target
        ? after
        : patchUnit(after, unitId, { pos: before.units[unitId].pos, visitedThisTurn: before.units[unitId].visitedThisTurn }),
    ),
    evidence: ".pos",
  },
  {
    id: "noCounterAttack",
    label: "撃破されなかった防衛側が反撃しない（#2 違反）",
    engine: afterAttack((after, before, unitId, target) =>
      defenderSurvived(after, before, target) ? patchUnit(after, unitId, { hp: before.units[unitId].hp }) : after,
    ),
    evidence: ".hp",
  },
  {
    id: "counterKillNotCounted",
    label: "反撃で攻撃側を倒しても、防衛側の撃破数を数えない（M3-03 違反）",
    engine: afterAttack((after, before, unitId) => {
      if (after.units[unitId].hp > 0 || before.units[unitId].hp <= 0) return after
      const victor = otherPlayer(before.units[unitId].owner)
      return { ...after, defeatedEnemyCount: { ...after.defeatedEnemyCount, [victor]: before.defeatedEnemyCount[victor] } }
    }),
    evidence: "defeatedEnemyCount",
  },
  {
    id: "firstStrikeKillNotCounted",
    label: "先制撃破しても攻撃側の撃破数を数えない（M3-03 違反）",
    engine: afterAttack((after, before, unitId) => {
      const owner = before.units[unitId].owner
      return after.defeatedEnemyCount[owner] > before.defeatedEnemyCount[owner]
        ? { ...after, defeatedEnemyCount: { ...after.defeatedEnemyCount, [owner]: before.defeatedEnemyCount[owner] } }
        : after
    }),
    evidence: "defeatedEnemyCount",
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
    evidence: "stationedAtTurnStart",
  },
  // ---- F2: 道路・補給接続 ----
  {
    id: "roadThreshold3",
    label: "道路化の閾値を3にする",
    engine: withConfig(() => ({ roadThreshold: 3 })),
    evidence: "hasRoad",
  },
  {
    id: "supplyIgnoresEnemyUnits",
    label: "手番中の補給接続で敵部隊の遮断を無視する（C-01 違反）",
    engine: afterInTurn((after) => ({ ...after, connectedTiles: supplyWith(after, after.tiles, {} as EngineState["units"]) })),
    evidence: "connectedTiles",
  },
  {
    id: "supplyNotRecomputedInTurn",
    label: "移動・攻撃の後に補給接続を再計算しない（I-03 違反）",
    engine: afterInTurn((after, before) => ({ ...after, connectedTiles: before.connectedTiles })),
    evidence: "connectedTiles",
  },
  {
    id: "neutralRoadNotPassable",
    label: "中立の道路を補給の通り道にしない（M3-04 違反）",
    engine: (() => {
      const withoutNeutralRoads = (after: EngineState): EngineState => {
        const tiles = Object.fromEntries(
          Object.entries(after.tiles).map(([k, t]) => [k, t.owner === null ? { ...t, hasRoad: false } : t]),
        ) as unknown as EngineState["tiles"]
        return { ...after, connectedTiles: supplyWith(after, tiles, after.units) }
      }
      return { ...afterInTurn(withoutNeutralRoads), endPlayerTurn: afterEnd(withoutNeutralRoads).endPlayerTurn }
    })(),
    evidence: "connectedTiles",
  },
  // ---- F3: 先着・安定生産・回復 ----
  {
    id: "firstArrivalIgnoresHarvest",
    label: "同じターンに収穫済みのマスを奪っても先着 +1 を与える（M3-02 違反）",
    engine: afterEnd((after, before) => {
      const again = capturedAt(after, before).filter((t) => before.tiles[t]?.harvestedThisTurn)
      return addTreasury(after, before.activePlayer, again.length * after.config.firstArrivalIncome)
    }),
    evidence: "treasury",
  },
  {
    id: "doubleHarvestFirstAndStable",
    label: "先着したマスに同じ手番末の安定生産も与える（M3-02 / P-07 違反）",
    engine: afterEnd((after, before) => {
      const first = capturedAt(after, before).filter((t) => !before.tiles[t]?.harvestedThisTurn)
      return addTreasury(after, before.activePlayer, first.length * after.config.connectedIncome)
    }),
    evidence: "treasury",
  },
  {
    id: "harvestNotMarked",
    label: "安定生産したマスを収穫済みにしない（M3-02 違反）",
    engine: afterEnd((after, before) => {
      const captured = capturedAt(after, before)
      let state = after
      for (const t of harvestedAt(after, before)) {
        if (!captured.includes(t) && after.status === "Playing" && after.turn === before.turn) state = patchTile(state, t, { harvestedThisTurn: false })
      }
      return state
    }),
    evidence: "harvestedThisTurn",
  },
  {
    id: "harvestNotReset",
    label: "B の手番終了で次ターンへ進んでも収穫済みを解除しない（M3-05 ⑧ 違反）",
    engine: afterEnd((after, before) => {
      if (after.turn === before.turn) return after
      let state = after
      for (const t of after.board.graph.tileIds) if (before.tiles[t]?.harvestedThisTurn) state = patchTile(state, t, { harvestedThisTurn: true })
      return state
    }),
    evidence: "harvestedThisTurn",
  },
  {
    id: "enclaveIncomeAsConnected",
    label: "飛び地の安定生産も接続と同じ +2 にする",
    engine: withConfig((config) => ({ enclaveIncome: config.connectedIncome })),
    evidence: "treasury",
  },
  {
    id: "connectedIncome3",
    label: "接続の安定生産を +3 にする",
    engine: withConfig(() => ({ connectedIncome: 3 })),
    evidence: "treasury",
  },
  {
    id: "noAutoHeal",
    label: "接続自国領でも手番末に回復しない（M3-03 違反）",
    engine: withConfig(() => ({ healAmount: 0 })),
    evidence: ".hp",
  },
  {
    id: "healAmount2",
    label: "自動回復量を +2 にする",
    engine: withConfig(() => ({ healAmount: 2 })),
    evidence: ".hp",
  },
  {
    id: "healsOpponentUnits",
    label: "手番でない勢力の負傷部隊も、その勢力の接続領土にいれば回復する（M3-03 違反）",
    engine: afterEnd((after, before) => {
      if (after.status === "Finished" && after.victoryReason === "CapitalFall") return after
      let state = after
      for (const u of Object.values(after.units)) {
        if (u.owner === before.activePlayer || u.hp <= 0 || u.hp >= after.config.initialHp) continue
        if (after.connectedTiles[u.owner].includes(u.pos)) {
          state = patchUnit(state, u.id, { hp: Math.min(after.config.initialHp, u.hp + after.config.healAmount) })
        }
      }
      return state
    }),
    evidence: ".hp",
  },
  {
    id: "productionAfterCapitalFall",
    label: "首都陥落で決着した手番終了でも安定生産を行う（M3-05 ③ 違反）",
    engine: afterEnd((after, before) => {
      if (after.victoryReason !== "CapitalFall") return after
      const p = before.activePlayer
      const unharvested = after.board.graph.tileIds.filter((t) => after.tiles[t]?.owner === p && after.tiles[t]?.terrain === "Land" && !after.tiles[t]?.harvestedThisTurn)
      return addTreasury(after, p, unharvested.length * after.config.enclaveIncome)
    }),
    evidence: "treasury",
  },
  // ---- 勝敗・決着 ----
  {
    id: "economicVictoryDisabled",
    label: "経済勝利の判定をしない（閾値を到達不能にする）",
    engine: withConfig((config) => ({ economicVictoryTiles: config.economicVictoryTiles + 100 })),
    evidence: "status",
  },
  {
    id: "vpDecisionOneTurnLate",
    label: "10T（MAX_TURNS）の正式 VP 決着を1ターン遅らせる",
    engine: withConfig((config) => ({ maxTurns: config.maxTurns + 1 })),
    evidence: "status",
  },
  {
    id: "vpIgnoresTreasury",
    label: "正式 VP に資金を数えない（vpPerTreasury = 0）",
    engine: withConfig(() => ({ vpPerTreasury: 0 })),
    evidence: "vpBreakdown",
  },
  {
    id: "actionsAfterFinish",
    label: "決着後も手番終了を受け付ける（P-11 違反）",
    engine: {
      ...CORE_ENGINE,
      endPlayerTurn: (state) => (state.status === "Finished" ? { ok: true, state, events: [] } : CORE_ENGINE.endPlayerTurn(state)),
    },
    evidence: "GameFinished",
  },
  {
    id: "enemyCapitalPassWins",
    label: "空の敵首都へ入った時点で勝利にする（#5 違反）",
    engine: afterStep((after, _before, unitId, toTile) => {
      const owner = after.units[unitId].owner
      if (after.board.capitals[otherPlayer(owner)] !== toTile) return after
      return { ...after, phase: "GameOver", status: "Finished", remainingSlots: 0, winner: owner === "A" ? "WinnerA" : "WinnerB", victoryReason: "CapitalFall" }
    }),
    evidence: "status",
  },
]
