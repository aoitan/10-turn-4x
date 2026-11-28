// 逐次ターンの行動解決（v0.3 + M3）。formal/f1_turn_movement.qnt の movedUnit / attackResult / captured と、
// formal/f3_economy_turn.qnt の commitInTurn（毎操作後の補給再計算・撃破数）/ endWith（M3-05 の①〜⑧）に対応する純粋関数。
// 検証は呼び出し側（engine.ts）が validation.ts で済ませている前提。
// 入力の状態は書き換えず、深く凍結した新しい状態とイベントを返す。
import { applyAutoHeal, collectStableProduction, grantFirstArrivalIncome, resetHarvestedForNewTurn } from "./economy.ts"
import type { Treasury } from "./economy.ts"
import type { EventSink, GameEvent, GameEventBody } from "./events.ts"
import type { RuleConfig } from "./ruleset.ts"
import { recomputeAllSupply } from "./supply.ts"
import type { PlayerId, TileId, TileState, TurnUnit, UnitId, VpBreakdown } from "./types.ts"
import { PLAYER_IDS, UNIT_IDS, otherPlayer } from "./types.ts"
import { isAlive, unitAt } from "./validation.ts"
import type { EngineState } from "./validation.ts"
import {
  computeVpBreakdown,
  countOwnedTiles,
  evaluateCapitalFall,
  evaluateEconomicVictory,
  evaluateTurnLimitVp,
} from "./victory.ts"
import type { VictoryOutcome } from "./victory.ts"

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
  for (const tile of Object.values(tiles)) {
    Object.freeze(tile.facilities)
    Object.freeze(tile)
  }
  return Object.freeze(tiles)
}

/** 配列・入れ子のオブジェクトまで凍結する（イベント・M3 の表に使う）。 */
function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child)
    Object.freeze(value)
  }
  return value
}

/** 状態を凍結する。盤面・設定は作成時に凍結済みなので触らず、それ以外の可変になりうる項目はすべて凍結する。 */
export function freezeState(state: EngineState): EngineState {
  freezeUnits(state.units as Record<UnitId, TurnUnit>)
  freezeTiles(state.tiles as Record<TileId, TileState>)
  deepFreeze(state.treasury)
  deepFreeze(state.connectedTiles)
  deepFreeze(state.defeatedEnemyCount)
  deepFreeze(state.vpBreakdown)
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

class EventLog implements EventSink {
  readonly events: GameEvent[] = []
  private seq: number
  private readonly turn: number

  constructor(start: number, turn: number) {
    this.seq = start
    this.turn = turn
  }

  push(event: GameEventBody): void {
    this.events.push(deepFreeze({ ...event, seq: this.seq, turn: this.turn } as GameEvent))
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

function supplyOf(state: EngineState, tiles: TileTable, units: UnitTable): EngineState["connectedTiles"] {
  return recomputeAllSupply(state.board.graph, tiles, units, state.board.capitals)
}

// ---- 手番中の操作 ----

/** 1歩の移動（stepMoveWith）。到着マスの通行回数だけを +1 し、領有は変えない（V3-05）。 */
export function resolveStepMove(state: EngineState, unitId: UnitId, toTile: TileId): Resolution {
  const log = new EventLog(state.nextSeq, state.turn)
  const unit = state.units[unitId]
  const moved = enteredUnit(unit, toTile, unit.mp - 1)
  log.push({ kind: "UnitStepped", unitId, owner: unit.owner, from: unit.pos, to: toTile, newTraffic: state.tiles[toTile].traffic + 1 })
  const tiles = entered(state.tiles, toTile, state.config, log)
  const units = { ...state.units, [unitId]: moved }
  return {
    state: freezeState({
      ...state,
      remainingSlots: slotsAfter(state, unitId),
      units,
      tiles,
      // 移動で敵の補給を塞ぐ・道路化で自分の補給がつながることがある（M3-04）。
      connectedTiles: supplyOf(state, tiles, units),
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
  const units = { ...state.units, [unitId]: nextAttacker, [defender.id]: nextDefender }
  // 撃破数は倒した側に数える（先制撃破は攻撃側、反撃撃破は防衛側、M3-03）。
  const victor = killed ? attacker.owner : attackerDied ? defender.owner : null
  const defeatedEnemyCount =
    victor === null ? state.defeatedEnemyCount : { ...state.defeatedEnemyCount, [victor]: state.defeatedEnemyCount[victor] + 1 }

  return {
    state: freezeState({
      ...state,
      remainingSlots: slotsAfter(state, unitId),
      units,
      tiles,
      // 撃破進入による遮断・敵の消滅による遮断の解除を反映する（M3-04）。
      connectedTiles: supplyOf(state, tiles, units),
      defeatedEnemyCount,
      nextSeq: log.nextSeq,
    }),
    events: Object.freeze(log.events),
  }
}

// ---- 手番終了 ----

/**
 * ① 手番の勢力の生存部隊が滞在する陸マスを、その勢力の領有にする（captured、V3-05。海・山は領有不可）。
 * 新たに領有した未収穫の陸マスには先着ボーナスを与える（M3-02）。
 */
function captureStations(
  state: EngineState,
  player: PlayerId,
  log: EventLog,
): { readonly tiles: TileTable; readonly treasury: Treasury } {
  let tiles: TileTable = state.tiles
  let treasury: Treasury = state.treasury
  for (const id of UNIT_IDS) {
    const unit = state.units[id]
    if (unit.owner !== player || !isAlive(unit)) continue
    if (state.board.graph.getTerrain(unit.pos) !== "Land") continue
    const prev = tiles[unit.pos] as TileState
    if (prev.owner === player) continue
    log.push({
      kind: "TilesCapturedAtTurnEnd",
      player,
      tileId: unit.pos,
      unitId: id,
      previousOwner: prev.owner,
      captured: prev.owner !== null,
    })
    tiles = { ...tiles, [unit.pos]: { ...prev, owner: player } }
    ;({ tiles, treasury } = grantFirstArrivalIncome(tiles, unit.pos, id, player, treasury, state.config, log))
  }
  return { tiles, treasury }
}

function mapUnits(units: UnitTable, f: (unit: TurnUnit) => TurnUnit): Record<UnitId, TurnUnit> {
  return Object.fromEntries(UNIT_IDS.map((id) => [id, f(units[id])])) as Record<UnitId, TurnUnit>
}

/** 手番終了の途中経過。決着・交代のどちらの終わり方にも渡す。 */
interface Settled {
  readonly tiles: TileTable
  readonly units: UnitTable
  readonly treasury: Treasury
  readonly connectedTiles: EngineState["connectedTiles"]
}

/** 決着: 手番・ターンは進めず、収穫済みも解除せず、全部隊を手番外の状態にそろえる。VP 内訳は決着時点で必ず算出する。 */
function finish(state: EngineState, settled: Settled, outcome: VictoryOutcome, log: EventLog): Resolution {
  const { tiles, treasury, connectedTiles } = settled
  const vpBreakdown: Readonly<Record<PlayerId, VpBreakdown>> = computeVpBreakdown(
    tiles,
    connectedTiles,
    treasury,
    state.defeatedEnemyCount,
    state.config,
  )
  log.push({ kind: "PlayerTurnEnded", player: state.activePlayer })
  log.push({
    kind: "GameEnded",
    winner: outcome.winner,
    victoryReason: outcome.victoryReason,
    territoryCounts: countOwnedTiles(tiles),
    connectedCounts: Object.fromEntries(PLAYER_IDS.map((p) => [p, connectedTiles[p].length])) as Record<PlayerId, number>,
    treasury: { ...treasury },
    vpBreakdown,
  })
  return {
    state: freezeState({
      ...state,
      phase: "GameOver",
      remainingSlots: 0,
      status: outcome.status,
      winner: outcome.winner,
      victoryReason: outcome.victoryReason,
      units: mapUnits(settled.units, restUnit),
      tiles,
      treasury,
      connectedTiles,
      vpBreakdown,
      nextSeq: log.nextSeq,
    }),
    events: Object.freeze(log.events),
  }
}

/**
 * 手番終了（EndPlayerTurn、M3-05）:
 *   ① 領有確定＋先着ボーナス → ② 両勢力の補給接続の再計算 → ③ 首都陥落（決着ならここで終了。生産・回復しない）
 *   → ④ 安定生産 → ⑤ 接続自国領での自動回復 → ⑥ 経済勝利（同時達成は Draw）
 *   → ⑦ B 手番かつ turn >= maxTurns なら正式 VP 決着 → ⑧ 未決着なら手番交代（B の後は turn + 1・収穫済み解除）。
 * イベントは 領有・先着 → 安定生産 → 自動回復 → PlayerTurnEnded → GameEnded か TurnAdvanced の順。
 */
export function resolveEndPlayerTurn(state: EngineState): Resolution {
  const { config, activePlayer, turn } = state
  const log = new EventLog(state.nextSeq, turn)

  // ①
  const captured = captureStations(state, activePlayer, log)
  // ②（手番終了で部隊は動かないので、この接続が最終状態の接続と一致する）
  const connectedTiles = supplyOf(state, captured.tiles, state.units)
  // ③
  const capital = evaluateCapitalFall(captured.tiles, state.board.capitals)
  if (capital.status === "Finished") {
    return finish(state, { ...captured, units: state.units, connectedTiles }, capital, log)
  }
  // ④
  const produced = collectStableProduction(captured.tiles, connectedTiles, activePlayer, captured.treasury, config, log)
  // ⑤
  const units = applyAutoHeal(state.units, connectedTiles, activePlayer, config, log)
  const settled: Settled = { tiles: produced.tiles, treasury: produced.treasury, units, connectedTiles }
  // ⑥
  const economic = evaluateEconomicVictory(connectedTiles, produced.treasury, config)
  if (economic.status === "Finished") return finish(state, settled, economic, log)
  // ⑦
  const vp = evaluateTurnLimitVp(
    produced.tiles,
    connectedTiles,
    produced.treasury,
    state.defeatedEnemyCount,
    activePlayer,
    turn,
    config,
  )
  if (vp.status === "Finished") return finish(state, settled, vp, log)

  // ⑧
  log.push({ kind: "PlayerTurnEnded", player: activePlayer })
  const nextPlayer = otherPlayer(activePlayer)
  const turnAdvances = activePlayer === "B"
  const nextTurn = turnAdvances ? turn + 1 : turn
  log.push({ kind: "TurnAdvanced", nextTurn, nextPlayer })
  return {
    state: freezeState({
      ...state,
      turn: nextTurn,
      activePlayer: nextPlayer,
      remainingSlots: config.slotsPerTurn,
      units: mapUnits(units, (unit) => (unit.owner === nextPlayer ? startUnit(unit, config) : restUnit(unit))),
      tiles: turnAdvances ? resetHarvestedForNewTurn(produced.tiles) : produced.tiles,
      treasury: produced.treasury,
      connectedTiles,
      nextSeq: log.nextSeq,
    }),
    events: Object.freeze(log.events),
  }
}
