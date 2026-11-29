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
import { sortedUnitIds } from "./types.ts"

type TileTable = Readonly<Record<TileId, TileState>>
type UnitTable = Readonly<Record<UnitId, TurnUnit>>
export type Treasury = Readonly<Record<PlayerId, number>>
export type ConnectedTiles = Readonly<Record<PlayerId, readonly TileId[]>>
export type Science = Readonly<Record<PlayerId, number>>

export interface EconomyResult {
  readonly tiles: TileTable
  readonly treasury: Treasury
  /** science を渡したときだけ持つ（M4a）。 */
  readonly science?: Science
}

type FirstArrivalConfig = Pick<RuleConfig, "firstArrivalIncome"> &
  Partial<Pick<RuleConfig, "resourceFirstArrivalTreasury" | "resourceFirstArrivalScience">>

type StableConfig = Pick<RuleConfig, "connectedIncome" | "enclaveIncome"> &
  Partial<
    Pick<
      RuleConfig,
      | "capitalScienceIncome"
      | "resourceBonusTreasury"
      | "resourceEnclaveBonusTreasury"
      | "resourceScienceConnected"
      | "resourceScienceEnclave"
      | "economicFacilityIncome"
      | "economicFacilityEnclaveIncome"
      | "scienceFacilityOutput"
      | "scienceFacilityEnclaveOutput"
      | "domesticFacilityBonus"
    >
  >

/** 先着の資金（formal firstTreasuryOf）: 地形の基礎産出だけ。施設分は含めない（C-03）。 */
export function firstArrivalTreasuryOf(tile: TileState, config: FirstArrivalConfig): number {
  return config.firstArrivalIncome + (tile.feature === "Resource" ? (config.resourceFirstArrivalTreasury ?? 0) : 0)
}

/** 先着の科学（formal firstScienceOf）。 */
export function firstArrivalScienceOf(tile: TileState, config: FirstArrivalConfig): number {
  return tile.feature === "Resource" ? (config.resourceFirstArrivalScience ?? 0) : 0
}

/** 内政技術による施設の上乗せ（M4b-02。陸マスの施設だけ、接続・飛び地とも同じ）。 */
function domesticBonusOf(tile: TileState, facility: "Economic" | "Science", config: StableConfig, hasDomesticTech: boolean): number {
  return hasDomesticTech && tile.terrain === "Land" && tile.facilities.includes(facility) ? (config.domesticFacilityBonus ?? 0) : 0
}

/**
 * 安定生産の資金（formal stableTreasuryOf）: 基礎＋資源＋経済施設（内政技術なら +domesticFacilityBonus）。
 * 接続／飛び地で単価を分ける。
 */
export function stableTreasuryOf(tile: TileState, connected: boolean, config: StableConfig, hasDomesticTech = false): number {
  const base = connected ? config.connectedIncome : config.enclaveIncome
  const resource =
    tile.feature === "Resource" ? ((connected ? config.resourceBonusTreasury : config.resourceEnclaveBonusTreasury) ?? 0) : 0
  const facility = tile.facilities.includes("Economic")
    ? ((connected ? config.economicFacilityIncome : config.economicFacilityEnclaveIncome) ?? 0)
    : 0
  return base + resource + facility + domesticBonusOf(tile, "Economic", config, hasDomesticTech)
}

/** 安定生産の科学（formal stableScienceOf）: 接続中の自軍首都＋資源＋科学施設（内政技術なら +domesticFacilityBonus）。 */
export function stableScienceOf(
  tile: TileState,
  connected: boolean,
  isCapital: boolean,
  config: StableConfig,
  hasDomesticTech = false,
): number {
  const capital = isCapital && connected ? (config.capitalScienceIncome ?? 0) : 0
  const resource =
    tile.feature === "Resource" ? ((connected ? config.resourceScienceConnected : config.resourceScienceEnclave) ?? 0) : 0
  const facility = tile.facilities.includes("Science")
    ? ((connected ? config.scienceFacilityOutput : config.scienceFacilityEnclaveOutput) ?? 0)
    : 0
  return capital + resource + facility + domesticBonusOf(tile, "Science", config, hasDomesticTech)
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
  config: FirstArrivalConfig,
  log: EventSink,
  science?: Science,
): EconomyResult {
  const tile = tiles[tileId]
  if (tile === undefined || tile.terrain !== "Land" || tile.harvestedThisTurn) return { tiles, treasury, science }
  const amount = firstArrivalTreasuryOf(tile, config)
  const newTreasury = treasury[player] + amount
  const nextTiles = { ...tiles, [tileId]: { ...tile, harvestedThisTurn: true } }
  const nextTreasury = { ...treasury, [player]: newTreasury }
  if (science === undefined) {
    log.push({ kind: "FirstArrivalIncomeGranted", player, tileId, unitId, amount, newTreasury })
    return { tiles: nextTiles, treasury: nextTreasury }
  }
  // 先着マスは formal の firstTiles と同じく、額が 0 でも1件記録する（MBT の射影が先着マスをイベントから読む）。
  const scienceAmount = firstArrivalScienceOf(tile, config)
  const newScience = science[player] + scienceAmount
  log.push({ kind: "FirstArrivalIncomeGranted", player, tileId, unitId, amount, newTreasury, scienceAmount, newScience })
  return { tiles: nextTiles, treasury: nextTreasury, science: { ...science, [player]: newScience } }
}

/**
 * ④ 安定生産。手番勢力の未収穫の自国陸マスを昇順に、接続（connectedIncome）と飛び地（enclaveIncome）へ分けて精算し、
 * 対象マスをすべて収穫済みにする。hasDomesticTech なら経済・科学施設に内政技術の上乗せを足す（先着には足さない、C-03）。
 */
export function collectStableProduction(
  tiles: TileTable,
  connectedTiles: ConnectedTiles,
  activePlayer: PlayerId,
  treasury: Treasury,
  config: StableConfig,
  log: EventSink,
  science?: Science,
  capital?: TileId,
  hasDomesticTech = false,
): EconomyResult {
  const connected = new Set(connectedTiles[activePlayer])
  const connectedTileIds: TileId[] = []
  const enclaveTileIds: TileId[] = []
  const next: Record<TileId, TileState> = { ...tiles }
  const ids = Object.keys(tiles).map(Number).sort((a, b) => a - b)
  let totalAmount = 0
  let scienceAmount = 0
  for (const id of ids) {
    const tile = tiles[id] as TileState
    if (tile.owner !== activePlayer || tile.terrain !== "Land" || tile.harvestedThisTurn) continue
    const isConnected = connected.has(id)
    ;(isConnected ? connectedTileIds : enclaveTileIds).push(id)
    totalAmount += stableTreasuryOf(tile, isConnected, config, hasDomesticTech)
    scienceAmount += stableScienceOf(tile, isConnected, id === capital, config, hasDomesticTech)
    next[id] = { ...tile, harvestedThisTurn: true }
  }
  if (science === undefined) scienceAmount = 0
  const newTreasury = treasury[activePlayer] + totalAmount
  const newScience = (science?.[activePlayer] ?? 0) + scienceAmount
  if (totalAmount > 0 || scienceAmount > 0) {
    log.push({
      kind: "StableProductionCollected",
      player: activePlayer,
      connectedCount: connectedTileIds.length,
      enclaveCount: enclaveTileIds.length,
      connectedTileIds,
      enclaveTileIds,
      totalAmount,
      newTreasury,
      ...(science === undefined ? {} : { scienceAmount, newScience }),
    })
  }
  const harvestedAny = connectedTileIds.length + enclaveTileIds.length > 0
  return {
    tiles: harvestedAny ? next : tiles,
    treasury: totalAmount > 0 ? { ...treasury, [activePlayer]: newTreasury } : treasury,
    ...(science === undefined ? {} : { science: scienceAmount > 0 ? { ...science, [activePlayer]: newScience } : science }),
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
  for (const id of sortedUnitIds(units)) {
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
