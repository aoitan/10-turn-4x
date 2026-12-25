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
import {
  archetypeOf,
  connectedEmpireSources,
  factionSources,
  factionSourcesWithScope,
  ownTileSources,
  resourceSlotIdOf,
  resourceSpecOf,
  unitSources,
} from "./effect-sources.ts"
import type { EffectContext } from "./effect-sources.ts"
import {
  modifiersFrom,
  resolveAutoHealBreakdown,
  resolveFacilityCostBreakdown,
  resolveFirstArrivalYieldBreakdown,
  resolveNumericWithLayers,
  resolveRecruitCostBreakdown,
  resolveStableYieldBreakdown,
} from "./effects.ts"
import type { BaseInput, Currency, EffectSource, LayeredResolution } from "./effects.ts"
import type { EventSink } from "./events.ts"
import { getFacilityCost } from "./ruleset.ts"
import type { RuleConfig } from "./ruleset.ts"
import type { FacilityType, PlayerId, TileId, TileState, TurnUnit, UnitId } from "./types.ts"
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

/**
 * M14: 経済計算に追加で渡す効果の文脈。rulesetDef を省略すると config から作った互換タイル種表を使う（旧挙動と同一）。
 * factionSources は手番勢力の文明・紋章の発生元、recordSourceKind は回復イベントに段階（sourceKind）を記録するか。
 */
export interface EconomyEffects {
  readonly rulesetDef?: EffectContext["rulesetDef"]
  readonly factionSources?: readonly EffectSource[]
  readonly recordSourceKind?: boolean
}

type FirstArrivalConfig = Pick<RuleConfig, "firstArrivalIncome"> &
  Partial<Pick<RuleConfig, "resourceFirstArrivalTreasury" | "resourceFirstArrivalScience" | "resourceVariants">>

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
      | "resourceVariants"
    >
  >

/** 状態のうち、接続・勢力効果の評価に使う部分（EngineState はこれを満たす）。 */
type EffectState = {
  readonly tiles: TileTable
  readonly connectedTiles: ConnectedTiles
} & Pick<EffectContext, "rulesetDef" | "factionEmblems" | "civilizationIds" | "playerAbilities">

const ctxOf = (config: Partial<RuleConfig>, effects?: Pick<EconomyEffects, "rulesetDef">): EffectContext =>
  effects?.rulesetDef === undefined ? { config } : { config, rulesetDef: effects.rulesetDef }

const base = (labelKey: string, value: number): BaseInput => ({ sourceKind: "base", sourceId: "base", labelKey, value })

/** 接続領全体（connectedEmpire）と勢力（faction）に効く発生元。 */
function empireSources(state: EffectState & { readonly config: Partial<RuleConfig> }, player: PlayerId): EffectSource[] {
  const ctx: EffectContext = state
  const empire = connectedEmpireSources(state.tiles, state.connectedTiles[player], ctx)
  return [...empire, ...factionSourcesWithScope(factionSources(state, player), ["faction", "connectedEmpire"])]
}

/** 実効徴兵費の内訳（基礎 recruitCost − 接続領・勢力の ConnectedCostDiscount(recruit)、同一 stackKey 非累積、下限 0）。 */
export function getEffectiveRecruitCostBreakdown(
  state: EffectState & { readonly config: Pick<RuleConfig, "recruitCost"> & Partial<RuleConfig> },
  player: PlayerId,
): LayeredResolution {
  return resolveRecruitCostBreakdown(state.config.recruitCost, empireSources(state, player))
}

/** 実効徴兵費（接続済みの iron_recruit 系は共有 stackKey で -2 を1回だけ、下限 0）。 */
export function getEffectiveRecruitCost(
  state: EffectState & { readonly config: Pick<RuleConfig, "recruitCost"> & Partial<RuleConfig> },
  player: PlayerId,
): number {
  return getEffectiveRecruitCostBreakdown(state, player).value
}

/** 実効施設建設費の内訳（ConnectedCostDiscount(facility)、下限 0）。 */
export function getEffectiveFacilityCostBreakdown(
  state: EffectState & {
    readonly config: Pick<RuleConfig, "economicFacilityCost" | "scienceFacilityCost" | "defenseFacilityCost"> & Partial<RuleConfig>
  },
  player: PlayerId,
  facility: FacilityType,
): LayeredResolution {
  return resolveFacilityCostBreakdown(getFacilityCost(state.config as RuleConfig, facility), empireSources(state, player))
}

export function getEffectiveFacilityCost(
  state: EffectState & {
    readonly config: Pick<RuleConfig, "economicFacilityCost" | "scienceFacilityCost" | "defenseFacilityCost"> & Partial<RuleConfig>
  },
  player: PlayerId,
  facility: FacilityType,
): number {
  return getEffectiveFacilityCostBreakdown(state, player, facility).value
}

/** 近接（先制・反撃の両方）に常に効く攻撃力: 基礎 attackPower ＋ 接続領・勢力の CombatAtkMod(melee_all)。 */
export function getEffectiveMeleeAttackPower(
  state: EffectState & { readonly config: Pick<RuleConfig, "attackPower"> & Partial<RuleConfig> },
  player: PlayerId,
): number {
  const modifiers = modifiersFrom(empireSources(state, player), (e) =>
    e.kind === "CombatAtkMod" && e.appliesTo === "melee_all" && (e.condition ?? "always") === "always" ? { delta: e.delta, stackKey: e.stackKey } : null,
  )
  return resolveNumericWithLayers({ base: state.config.attackPower, baseLabelKey: "base.attackPower", modifiers, clamp: { min: 1 } }).value
}

function resourceBase(tile: TileState, config: Partial<RuleConfig>, effects: EconomyEffects | undefined, value: (spec: NonNullable<ReturnType<typeof resourceSpecOf>>) => number): BaseInput[] {
  const spec = resourceSpecOf(tile, ctxOf(config, effects))
  if (spec === null) return []
  const amount = value(spec)
  if (amount === 0) return []
  return [{ sourceKind: "resource", sourceId: `tile:${tile.id}:${resourceSlotIdOf(tile, config)}`, labelKey: `tileSpec.${spec.id}`, value: amount }]
}

function firstArrivalSources(tile: TileState, config: Partial<RuleConfig>, effects: EconomyEffects | undefined): EffectSource[] {
  return [
    ...ownTileSources(tile, ctxOf(config, effects)),
    ...factionSourcesWithScope(effects?.factionSources ?? [], ["tile", "connectedEmpire", "faction"]),
  ]
}

/** 先着産出の内訳（地形の基礎＋資源スロットの firstArrivalYield＋FirstArrivalYieldMod。施設分は含めない、C-03）。 */
export function firstArrivalYieldBreakdown(
  tile: TileState,
  currency: Currency,
  config: FirstArrivalConfig,
  effects?: EconomyEffects,
): LayeredResolution {
  const baseEntries =
    currency === "treasury"
      ? [base("base.firstArrivalIncome", config.firstArrivalIncome), ...resourceBase(tile, config, effects, (s) => s.firstArrivalYield?.treasury ?? 0)]
      : [base("base.firstArrivalScience", 0), ...resourceBase(tile, config, effects, (s) => s.firstArrivalYield?.science ?? 0)]
  return resolveFirstArrivalYieldBreakdown({ currency, base: baseEntries, sources: firstArrivalSources(tile, config, effects) })
}

/** 先着の資金（formal firstTreasuryOf）: 地形の基礎産出だけ。施設分は含めない（C-03）。 */
export function firstArrivalTreasuryOf(tile: TileState, config: FirstArrivalConfig, effects?: EconomyEffects): number {
  return firstArrivalYieldBreakdown(tile, "treasury", config, effects).value
}

/** 先着の科学（formal firstScienceOf）。 */
export function firstArrivalScienceOf(tile: TileState, config: FirstArrivalConfig, effects?: EconomyEffects): number {
  return firstArrivalYieldBreakdown(tile, "science", config, effects).value
}

/** 内政技術による施設の上乗せ（M4b-02。陸マスの施設だけ、接続・飛び地とも同じ）。 */
function domesticBonusOf(tile: TileState, facility: "Economic" | "Science", config: StableConfig, hasDomesticTech: boolean): number {
  return hasDomesticTech && tile.terrain === "Land" && tile.facilities.includes(facility) ? (config.domesticFacilityBonus ?? 0) : 0
}

/** 安定生産の内訳（基礎＋資源スロット stableYield＋施設＋内政＋タイルの YieldMod、接続／飛び地別）。 */
export function stableYieldBreakdown(
  tile: TileState,
  currency: Currency,
  connected: boolean,
  isCapital: boolean,
  config: StableConfig,
  hasDomesticTech = false,
  effects?: EconomyEffects,
): LayeredResolution {
  const entries: BaseInput[] = []
  if (currency === "treasury") {
    entries.push(base(connected ? "base.connectedIncome" : "base.enclaveIncome", connected ? config.connectedIncome : config.enclaveIncome))
    entries.push(...resourceBase(tile, config, effects, (s) => (connected ? s.stableYield?.treasury : s.stableYield?.enclaveTreasury) ?? 0))
    if (tile.facilities.includes("Economic")) {
      const income = (connected ? config.economicFacilityIncome : config.economicFacilityEnclaveIncome) ?? 0
      entries.push({ sourceKind: "facility", sourceId: `tile:${tile.id}:facility:Economic`, labelKey: "facility.Economic", value: income })
    }
    const dom = domesticBonusOf(tile, "Economic", config, hasDomesticTech)
    if (dom !== 0) entries.push({ sourceKind: "tech", sourceId: "tech:Domestic", labelKey: "tech.Domestic", value: dom })
  } else {
    entries.push(base("base.capitalScienceIncome", isCapital && connected ? (config.capitalScienceIncome ?? 0) : 0))
    entries.push(...resourceBase(tile, config, effects, (s) => (connected ? s.stableYield?.science : s.stableYield?.enclaveScience) ?? 0))
    if (tile.facilities.includes("Science")) {
      const output = (connected ? config.scienceFacilityOutput : config.scienceFacilityEnclaveOutput) ?? 0
      entries.push({ sourceKind: "facility", sourceId: `tile:${tile.id}:facility:Science`, labelKey: "facility.Science", value: output })
    }
    const dom = domesticBonusOf(tile, "Science", config, hasDomesticTech)
    if (dom !== 0) entries.push({ sourceKind: "tech", sourceId: "tech:Domestic", labelKey: "tech.Domestic", value: dom })
  }
  return resolveStableYieldBreakdown({ currency, connected, base: entries, sources: ownTileSources(tile, ctxOf(config, effects)) })
}

/**
 * 安定生産の資金（formal stableTreasuryOf）: 基礎＋資源＋経済施設（内政技術なら +domesticFacilityBonus）。
 * 接続／飛び地で単価を分ける。
 */
export function stableTreasuryOf(tile: TileState, connected: boolean, config: StableConfig, hasDomesticTech = false, effects?: EconomyEffects): number {
  return stableYieldBreakdown(tile, "treasury", connected, false, config, hasDomesticTech, effects).value
}

/** 安定生産の科学（formal stableScienceOf）: 接続中の自軍首都＋資源＋科学施設（内政技術なら +domesticFacilityBonus）。 */
export function stableScienceOf(
  tile: TileState,
  connected: boolean,
  isCapital: boolean,
  config: StableConfig,
  hasDomesticTech = false,
  effects?: EconomyEffects,
): number {
  return stableYieldBreakdown(tile, "science", connected, isCapital, config, hasDomesticTech, effects).value
}

/** 勢力（文明・紋章）の YieldMod（scope capital は首都1回、connectedEmpire は首都が接続中なら1回）。 */
function factionStableYield(
  tiles: TileTable,
  activePlayer: PlayerId,
  capital: TileId | undefined,
  connected: ReadonlySet<TileId>,
  currency: Currency,
  effects: EconomyEffects | undefined,
): number {
  const faction = effects?.factionSources ?? []
  if (faction.length === 0 || capital === undefined) return 0
  const tile = tiles[capital]
  if (tile === undefined || tile.owner !== activePlayer || tile.terrain !== "Land") return 0
  const capitalConnected = connected.has(capital)
  const atCapital = resolveStableYieldBreakdown({
    currency,
    connected: capitalConnected,
    base: [],
    sources: factionSourcesWithScope(faction, ["capital"]),
  }).value
  const empire = capitalConnected
    ? resolveStableYieldBreakdown({ currency, connected: true, base: [], sources: factionSourcesWithScope(faction, ["connectedEmpire"]) }).value
    : 0
  return atCapital + empire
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
  effects?: EconomyEffects,
): EconomyResult {
  const tile = tiles[tileId]
  if (tile === undefined || tile.terrain !== "Land" || tile.harvestedThisTurn) return { tiles, treasury, science }
  const amount = firstArrivalTreasuryOf(tile, config, effects)
  const newTreasury = treasury[player] + amount
  const nextTiles = { ...tiles, [tileId]: { ...tile, harvestedThisTurn: true } }
  const nextTreasury = { ...treasury, [player]: newTreasury }
  if (science === undefined) {
    log.push({ kind: "FirstArrivalIncomeGranted", player, tileId, unitId, amount, newTreasury })
    return { tiles: nextTiles, treasury: nextTreasury }
  }
  // 先着マスは formal の firstTiles と同じく、額が 0 でも1件記録する（MBT の射影が先着マスをイベントから読む）。
  const scienceAmount = firstArrivalScienceOf(tile, config, effects)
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
  effects?: EconomyEffects,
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
    totalAmount += stableTreasuryOf(tile, isConnected, config, hasDomesticTech, effects)
    scienceAmount += stableScienceOf(tile, isConnected, id === capital, config, hasDomesticTech, effects)
    next[id] = { ...tile, harvestedThisTurn: true }
  }
  // 勢力（文明・紋章）の YieldMod は未収穫の首都を精算するときに1回だけ足す。
  if (capital !== undefined && (connectedTileIds.includes(capital) || enclaveTileIds.includes(capital))) {
    totalAmount += factionStableYield(tiles, activePlayer, capital, connected, "treasury", effects)
    scienceAmount += factionStableYield(tiles, activePlayer, capital, connected, "science", effects)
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
 * healAmount ＋ AutoHealMod（接続領の資源・勢力・足元のタイル・ユニット種。同一 stackKey 非累積）回復する（上限 initialHp）。
 * 飛び地・海・相手の部隊は回復しない。続けて、ユニット種の TerrainRegenerate を持つ部隊が指定特徴のマスにいれば、
 * 補給接続に関わらず amount 回復する（上限 initialHp）。イベントは接続回復を全部隊分 → 地形再生を全部隊分の順。
 */
export function applyAutoHeal(
  units: UnitTable,
  connectedTiles: ConnectedTiles,
  activePlayer: PlayerId,
  config: Pick<RuleConfig, "initialHp" | "healAmount"> & Partial<RuleConfig>,
  log: EventSink,
  tiles?: TileTable,
  effects?: EconomyEffects,
): UnitTable {
  const ctx = ctxOf(config, effects)
  const connected = new Set(connectedTiles[activePlayer])
  const shared: EffectSource[] = [
    ...(tiles === undefined ? [] : connectedEmpireSources(tiles, connectedTiles[activePlayer], ctx)),
    ...factionSourcesWithScope(effects?.factionSources ?? [], ["faction", "connectedEmpire"]),
  ]
  const sharedStep = resolveAutoHealBreakdown(config.healAmount, shared).value
  const sourceKind = (kind: "connected_heal" | "terrain_regenerate") => (effects?.recordSourceKind === true ? { sourceKind: kind } : {})
  let next: Record<UnitId, TurnUnit> | null = null
  for (const id of sortedUnitIds(units)) {
    const unit = units[id]
    if (unit.owner !== activePlayer || unit.hp <= 0 || unit.hp >= config.initialHp || !connected.has(unit.pos)) continue
    const tile = tiles?.[unit.pos]
    const own = [...(tile === undefined ? [] : ownTileSources(tile, ctx)), ...unitSources(ctx, unit.archetypeId)]
    const healStep = own.length === 0 ? sharedStep : resolveAutoHealBreakdown(config.healAmount, [...shared, ...own]).value
    const newHp = Math.min(config.initialHp, unit.hp + healStep)
    const amount = newHp - unit.hp
    if (amount <= 0) continue
    log.push({ kind: "UnitAutoHealed", unitId: id, owner: unit.owner, tileId: unit.pos, amount, newHp, ...sourceKind("connected_heal") })
    next ??= { ...units }
    next[id] = { ...unit, hp: newHp }
  }
  if (effects?.rulesetDef !== undefined && tiles !== undefined) {
    const current: UnitTable = next ?? units
    for (const id of sortedUnitIds(current)) {
      const unit = current[id]
      if (unit.owner !== activePlayer || unit.hp <= 0 || unit.hp >= config.initialHp) continue
      const tile = tiles[unit.pos]
      const archetype = archetypeOf(ctx, unit.archetypeId)
      if (tile === undefined || tile.terrain !== "Land" || archetype === null) continue
      const regen = archetype.effects.reduce((sum, e) => (e.kind === "TerrainRegenerate" && e.feature === tile.feature ? sum + Math.max(0, e.amount) : sum), 0)
      const newHp = Math.min(config.initialHp, unit.hp + regen)
      const amount = newHp - unit.hp
      if (amount <= 0) continue
      log.push({ kind: "UnitAutoHealed", unitId: id, owner: unit.owner, tileId: unit.pos, amount, newHp, ...sourceKind("terrain_regenerate") })
      next ??= { ...units }
      next[id] = { ...unit, hp: newHp }
    }
  }
  return next ?? units
}

/** ⑧ B の手番終了で次ターンへ進むとき、全マスの収穫済みを解除する。 */
export function resetHarvestedForNewTurn(tiles: TileTable): TileTable {
  const next: Record<TileId, TileState> = {}
  for (const tile of Object.values(tiles)) next[tile.id] = tile.harvestedThisTurn ? { ...tile, harvestedThisTurn: false } : tile
  return next
}
