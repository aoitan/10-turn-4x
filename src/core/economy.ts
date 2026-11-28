// 経済と自動回復の純粋関数（M3-02・M3-03・M3-05 / formal/f3_economy_turn.qnt の endWith ①④⑤⑧）。
// 入力は書き換えず、新しい表を返す。イベントは EventSink へ本体だけを渡す（採番・凍結は受け取り側）。
//
// 二重収穫防止（M3-02 / P-07 の確定解釈）: 先着ボーナスを得たマスも、安定生産を得たマスも harvestedThisTurn = true にする。
// これで 1マス1ターン（A・B 共通）1回の収入になり、同じターン中の奪取による再収穫と、先着と安定生産の重複が起きない。
// 収穫済みは B の手番終了で次ターンへ進むときだけ resetHarvestedForNewTurn で解除する。
//
// イベントの出し方:
//   - FirstArrivalIncomeGranted: 先着ボーナスを与えたマスごとに1件。
//   - StableProductionCollected: 手番末ごとに最大1件。収入の合計（totalAmount）が正のときだけ出す。
//     収入 0（対象マスなし、または単価 0）のときは出さないが、対象マスの収穫済みは更新する。
//   - UnitAutoHealed: 実際に HP が増えた部隊ごとに1件（回復量 0 なら出さない）。
import type { EventSink } from "./events.ts"
import type { RuleConfig } from "./ruleset.ts"
import type { PlayerId, TileId, TileState, TurnUnit, UnitId } from "./types.ts"
import { UNIT_IDS } from "./types.ts"

type TileTable = Readonly<Record<TileId, TileState>>
type UnitTable = Readonly<Record<UnitId, TurnUnit>>
export type Treasury = Readonly<Record<PlayerId, number>>
export type ConnectedTiles = Readonly<Record<PlayerId, readonly TileId[]>>

export interface EconomyResult {
  readonly tiles: TileTable
  readonly treasury: Treasury
}

/**
 * ① 先着ボーナス。captureStations で新たに領有した陸マスについて呼ぶ。
 * 陸でない、または収穫済みのマスには何もしない（P-06）。
 */
export function grantFirstArrivalIncome(
  tiles: TileTable,
  tileId: TileId,
  unitId: UnitId,
  player: PlayerId,
  treasury: Treasury,
  config: Pick<RuleConfig, "firstArrivalIncome">,
  log: EventSink,
): EconomyResult {
  const tile = tiles[tileId]
  if (tile === undefined || tile.terrain !== "Land" || tile.harvestedThisTurn) return { tiles, treasury }
  const newTreasury = treasury[player] + config.firstArrivalIncome
  log.push({ kind: "FirstArrivalIncomeGranted", player, tileId, unitId, amount: config.firstArrivalIncome, newTreasury })
  return {
    tiles: { ...tiles, [tileId]: { ...tile, harvestedThisTurn: true } },
    treasury: { ...treasury, [player]: newTreasury },
  }
}

/**
 * ④ 安定生産。手番勢力の未収穫の自国陸マスを昇順に、接続（connectedIncome）と飛び地（enclaveIncome）へ分けて精算し、
 * 対象マスをすべて収穫済みにする。
 */
export function collectStableProduction(
  tiles: TileTable,
  connectedTiles: ConnectedTiles,
  activePlayer: PlayerId,
  treasury: Treasury,
  config: Pick<RuleConfig, "connectedIncome" | "enclaveIncome">,
  log: EventSink,
): EconomyResult {
  const connected = new Set(connectedTiles[activePlayer])
  const connectedTileIds: TileId[] = []
  const enclaveTileIds: TileId[] = []
  const next: Record<TileId, TileState> = { ...tiles }
  const ids = Object.keys(tiles).map(Number).sort((a, b) => a - b)
  for (const id of ids) {
    const tile = tiles[id] as TileState
    if (tile.owner !== activePlayer || tile.terrain !== "Land" || tile.harvestedThisTurn) continue
    ;(connected.has(id) ? connectedTileIds : enclaveTileIds).push(id)
    next[id] = { ...tile, harvestedThisTurn: true }
  }
  const totalAmount = connectedTileIds.length * config.connectedIncome + enclaveTileIds.length * config.enclaveIncome
  const newTreasury = treasury[activePlayer] + totalAmount
  if (totalAmount > 0) {
    log.push({
      kind: "StableProductionCollected",
      player: activePlayer,
      connectedCount: connectedTileIds.length,
      enclaveCount: enclaveTileIds.length,
      connectedTileIds,
      enclaveTileIds,
      totalAmount,
      newTreasury,
    })
  }
  const harvestedAny = connectedTileIds.length + enclaveTileIds.length > 0
  return {
    tiles: harvestedAny ? next : tiles,
    treasury: totalAmount > 0 ? { ...treasury, [activePlayer]: newTreasury } : treasury,
  }
}

/**
 * ⑤ 自動回復。手番勢力の生存部隊で、接続自国領（connectedTiles[activePlayer]）にいて HP が初期値未満なら
 * healAmount 回復する（上限 initialHp）。飛び地・海・相手の部隊は回復しない。
 */
export function applyAutoHeal(
  units: UnitTable,
  connectedTiles: ConnectedTiles,
  activePlayer: PlayerId,
  config: Pick<RuleConfig, "initialHp" | "healAmount">,
  log: EventSink,
): UnitTable {
  const connected = new Set(connectedTiles[activePlayer])
  let next: Record<UnitId, TurnUnit> | null = null
  for (const id of UNIT_IDS) {
    const unit = units[id]
    if (unit.owner !== activePlayer || unit.hp <= 0 || unit.hp >= config.initialHp || !connected.has(unit.pos)) continue
    const newHp = Math.min(config.initialHp, unit.hp + config.healAmount)
    const amount = newHp - unit.hp
    if (amount <= 0) continue
    log.push({ kind: "UnitAutoHealed", unitId: id, owner: unit.owner, tileId: unit.pos, amount, newHp })
    next ??= { ...units }
    next[id] = { ...unit, hp: newHp }
  }
  return next ?? units
}

/** ⑧ B の手番終了で次ターンへ進むとき、全マスの収穫済みを解除する。 */
export function resetHarvestedForNewTurn(tiles: TileTable): TileTable {
  const next: Record<TileId, TileState> = {}
  for (const tile of Object.values(tiles)) next[tile.id] = tile.harvestedThisTurn ? { ...tile, harvestedThisTurn: false } : tile
  return next
}
