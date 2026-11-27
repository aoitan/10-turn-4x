// 逐次ターンの行動解決（v0.3）。formal/f1_turn_movement.qnt の movedUnit / attackResult / captured /
// EndPlayerTurn に対応する純粋関数。検証は呼び出し側（engine.ts）が validation.ts で済ませている前提。
// 入力の状態は書き換えず、凍結した新しい状態とイベントを返す。
import type { GameEvent } from "./events.ts"
import type { RuleConfig } from "./ruleset.ts"
import type { PlayerId, TileId, TileState, TurnUnit, UnitId } from "./types.ts"
import { UNIT_IDS, otherPlayer } from "./types.ts"
import { isAlive, unitAt } from "./validation.ts"
import type { EngineState } from "./validation.ts"
import { countOwnedTiles, evaluateVictoryAtTurnEnd } from "./victory.ts"

/** 1操作の解決結果。events はこの操作で起きたことだけを持つ。 */
export interface Resolution {
  readonly state: EngineState
  readonly events: readonly GameEvent[]
}

type UnitTable = Readonly<Record<UnitId, TurnUnit>>
type TileTable = Readonly<Record<TileId, TileState>>

// ---- 凍結 ----

export function freezeUnit(unit: TurnUnit): TurnUnit {
  Object.freeze(unit.visitedThisTurn)
  return Object.freeze(unit)
}

function freezeUnits(units: Record<UnitId, TurnUnit>): UnitTable {
  for (const id of UNIT_IDS) freezeUnit(units[id])
  return Object.freeze(units)
}

function freezeTiles(tiles: Record<TileId, TileState>): TileTable {
  for (const tile of Object.values(tiles)) Object.freeze(tile)
  return Object.freeze(tiles)
}

export function freezeState(state: EngineState): EngineState {
  freezeUnits(state.units as Record<UnitId, TurnUnit>)
  freezeTiles(state.tiles as Record<TileId, TileState>)
  return Object.freeze(state)
}

// ---- 部隊の状態（formal の removed / restUnit / startUnit / movedUnit） ----

/** 消滅した部隊。全項目を最小値にする。 */
export function removedUnit(unit: TurnUnit, config: RuleConfig): TurnUnit {
  return {
    ...unit,
    pos: config.offBoardTileId,
    hp: 0,
    mp: 0,
    actedThisTurn: false,
    hasMovedThisTurn: false,
    visitedThisTurn: [],
    stationedAtTurnStart: config.offBoardTileId,
  }
}

/** 手番外の部隊。手番中だけの項目を最小化し、stationedAtTurnStart は維持する。 */
export function restUnit(unit: TurnUnit): TurnUnit {
  if (!isAlive(unit)) return unit
  return { ...unit, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [] }
}

/** 自手番の開始（V3-08: stationedAtTurnStart をこの時点の位置にする）。 */
export function startUnit(unit: TurnUnit, config: RuleConfig): TurnUnit {
  if (!isAlive(unit)) return unit
  return {
    ...unit,
    mp: config.moveLimit,
    actedThisTurn: false,
    hasMovedThisTurn: false,
    visitedThisTurn: [unit.pos],
    stationedAtTurnStart: unit.pos,
  }
}

function enteredUnit(unit: TurnUnit, dst: TileId, mp: number): TurnUnit {
  return {
    ...unit,
    pos: dst,
    mp,
    actedThisTurn: true,
    hasMovedThisTurn: true,
    visitedThisTurn: [...unit.visitedThisTurn, dst],
  }
}

/** 行動枠は、その部隊が最初に行動したときだけ1つ消費する（V3-Q1）。 */
function slotsAfter(state: EngineState, unitId: UnitId): number {
  return state.units[unitId].actedThisTurn ? state.remainingSlots : state.remainingSlots - 1
}

// ---- イベント ----

/** seq と turn を除いたイベント（kind ごとに分配する）。 */
type EventBody = GameEvent extends infer E ? (E extends GameEvent ? Omit<E, "seq" | "turn"> : never) : never

class EventLog {
  readonly events: GameEvent[] = []
  private seq: number
  private readonly turn: number

  constructor(start: number, turn: number) {
    this.seq = start
    this.turn = turn
  }

  push(event: EventBody): void {
    this.events.push(Object.freeze({ ...event, seq: this.seq, turn: this.turn } as GameEvent))
    this.seq += 1
  }

  get nextSeq(): number {
    return this.seq
  }
}

/** 実際の進入だけが通行回数を +1 する（#7）。閾値に達したら道路にする。 */
function entered(tiles: TileTable, tileId: TileId, config: RuleConfig, log: EventLog): Record<TileId, TileState> {
  const prev = tiles[tileId]
  const traffic = prev.traffic + 1
  const hasRoad = traffic >= config.roadThreshold
  if (hasRoad && !prev.hasRoad) log.push({ kind: "RoadBuilt", tileId, newTraffic: traffic })
  return { ...tiles, [tileId]: { ...prev, traffic, hasRoad } }
}

// ---- 手番中の操作 ----

/** 1歩の移動（stepMoveWith）。到着マスの通行回数だけを +1 し、領有は変えない（V3-05）。 */
export function resolveStepMove(state: EngineState, unitId: UnitId, toTile: TileId): Resolution {
  const log = new EventLog(state.nextSeq, state.turn)
  const unit = state.units[unitId]
  const moved = enteredUnit(unit, toTile, unit.mp - 1)
  log.push({ kind: "UnitStepped", unitId, owner: unit.owner, from: unit.pos, to: toTile, newTraffic: state.tiles[toTile].traffic + 1 })
  const tiles = entered(state.tiles, toTile, state.config, log)
  return {
    state: freezeState({
      ...state,
      remainingSlots: slotsAfter(state, unitId),
      units: { ...state.units, [unitId]: moved },
      tiles,
      nextSeq: log.nextSeq,
    }),
    events: Object.freeze(log.events),
  }
}

/**
 * 近接攻撃（meleeAttackWith / attackResult、#2）。攻撃側が先制し、防衛側が生き残れば反撃する。
 * 撃破したときだけ攻撃側が攻撃先へ進入する。不発なら今のマス（1歩後なら1歩目のマス、V3-Q2）に留まり、
 * 攻撃先の通行回数は増えない。領有は変えない（V3-05）。
 */
export function resolveMeleeAttack(state: EngineState, unitId: UnitId, targetTile: TileId): Resolution {
  const { config } = state
  const log = new EventLog(state.nextSeq, state.turn)
  const attacker = state.units[unitId]
  const defender = unitAt(state, targetTile) as TurnUnit
  const killed = defender.hp <= config.attackPower
  const attackerHp = killed ? attacker.hp : attacker.hp - config.attackPower
  const attackerDied = attackerHp <= 0

  let nextAttacker: TurnUnit
  if (killed) nextAttacker = enteredUnit(attacker, targetTile, 0)
  else if (attackerDied) nextAttacker = removedUnit(attacker, config)
  else nextAttacker = { ...attacker, hp: attackerHp, mp: 0, actedThisTurn: true }
  const nextDefender = killed ? removedUnit(defender, config) : { ...defender, hp: defender.hp - config.attackPower }

  log.push({
    kind: "MeleeCombatResolved",
    attackerId: unitId,
    defenderId: defender.id,
    targetTile,
    attackerDamageDealt: config.attackPower,
    defenderCounterDamage: killed ? 0 : config.attackPower,
    attackerDied,
    defenderDied: killed,
    attackerEntered: killed,
  })
  if (killed) {
    log.push({ kind: "UnitDefeated", unitId: defender.id, owner: defender.owner, atTile: targetTile, cause: "MeleeFirstStrike" })
  } else if (attackerDied) {
    log.push({ kind: "UnitDefeated", unitId, owner: attacker.owner, atTile: attacker.pos, cause: "MeleeCounter" })
  }
  const tiles = killed ? entered(state.tiles, targetTile, config, log) : state.tiles

  return {
    state: freezeState({
      ...state,
      remainingSlots: slotsAfter(state, unitId),
      units: { ...state.units, [unitId]: nextAttacker, [defender.id]: nextDefender },
      tiles,
      nextSeq: log.nextSeq,
    }),
    events: Object.freeze(log.events),
  }
}

// ---- 手番終了 ----

/** 手番の勢力の生存部隊が滞在する陸マスを、その勢力の領有にする（captured、V3-05。海・山は領有不可）。 */
function captureStations(state: EngineState, player: PlayerId, log: EventLog): TileTable {
  const tiles: Record<TileId, TileState> = { ...state.tiles }
  for (const id of UNIT_IDS) {
    const unit = state.units[id]
    if (unit.owner !== player || !isAlive(unit)) continue
    if (state.board.graph.getTerrain(unit.pos) !== "Land") continue
    const prev = tiles[unit.pos]
    if (prev.owner === player) continue
    log.push({
      kind: "TilesCapturedAtTurnEnd",
      player,
      tileId: unit.pos,
      unitId: id,
      previousOwner: prev.owner,
      captured: prev.owner !== null,
    })
    tiles[unit.pos] = { ...prev, owner: player }
  }
  return tiles
}

function mapUnits(units: UnitTable, f: (unit: TurnUnit) => TurnUnit): Record<UnitId, TurnUnit> {
  return Object.fromEntries(UNIT_IDS.map((id) => [id, f(units[id])])) as Record<UnitId, TurnUnit>
}

/**
 * 手番終了（EndPlayerTurn）: 滞在マスの領有確定 → 首都による決着（V3-07 / D-06）→ 時間切れ（D-12）→ 相手の手番開始。
 * 決着したら手番・ターンは進めず、全部隊を手番外の状態にそろえる。
 */
export function resolveEndPlayerTurn(state: EngineState): Resolution {
  const { config, activePlayer, turn } = state
  const log = new EventLog(state.nextSeq, turn)
  const tiles = captureStations(state, activePlayer, log)
  log.push({ kind: "PlayerTurnEnded", player: activePlayer })
  const outcome = evaluateVictoryAtTurnEnd(tiles, state.board.capitals, activePlayer, turn, config)

  if (outcome.status === "Finished") {
    log.push({
      kind: "GameEnded",
      winner: outcome.winner,
      victoryReason: outcome.victoryReason,
      territoryCounts: Object.freeze(countOwnedTiles(tiles)),
    })
    return {
      state: freezeState({
        ...state,
        phase: "GameOver",
        remainingSlots: 0,
        status: outcome.status,
        winner: outcome.winner,
        victoryReason: outcome.victoryReason,
        units: mapUnits(state.units, restUnit),
        tiles,
        nextSeq: log.nextSeq,
      }),
      events: Object.freeze(log.events),
    }
  }

  const nextPlayer = otherPlayer(activePlayer)
  const nextTurn = activePlayer === "B" ? turn + 1 : turn
  log.push({ kind: "TurnAdvanced", nextTurn, nextPlayer })
  return {
    state: freezeState({
      ...state,
      turn: nextTurn,
      activePlayer: nextPlayer,
      remainingSlots: config.slotsPerTurn,
      units: mapUnits(state.units, (unit) => (unit.owner === nextPlayer ? startUnit(unit, config) : restUnit(unit))),
      tiles,
      nextSeq: log.nextSeq,
    }),
    events: Object.freeze(log.events),
  }
}
