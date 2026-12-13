// M5b: 決定論ヒューリスティック AI（観測射影ベース・非チート）。docs/decisions/decision-log.md §11（M5b-01〜M5b-03）。
// 入力は AiDecisionContext だけ: 観測射影 PlayerObservation、自軍の生存部隊の手番中の詳細、地形・特徴を持たない静的位相グラフ、
// 公開設定、同一手番内に記憶した通行不能な未探索マス。状態本体・盤面の地形表・検証器・解決器は参照しない（静的テストで確かめる）。
// 乱数を使わず、同じ入力には常に同じ AiDecision を返す。DOM・IO・時刻に依存しない。入力は書き換えない。
// M5c: 遺跡報酬の選択フェーズ（RuinsRewardChoice）では、観測に載った先頭の保留の候補だけを scoreRuinsRewardOption で評価する（M5c-04）。
import { connectedEmpireSources, resourceSpecOf } from "./effect-sources.ts"
import type { EffectTile } from "./effect-sources.ts"
import { modifiersFrom, resolveFacilityCostBreakdown, resolveNumericWithLayers, resolveRecruitCostBreakdown } from "./effects.ts"
import type { EffectSource } from "./effects.ts"
import type { ObservedTile, ObservedUnit, PlayerObservation } from "./observation.ts"
import { getEconomicVictoryTreasury, getFacilityCost, getTechCost } from "./ruleset.ts"
import type { RuleConfig } from "./ruleset.ts"
import type { BoardId, FacilityType, PlayerId, RuinsRewardOption, TechId, TileId, UnitCommand, UnitId } from "./types.ts"
import { FACILITY_TYPES, SPREADABLE_TECHS, TECH_IDS, otherPlayer } from "./types.ts"

// ---- 型 ----

export const AI_PROFILES = ["balanced", "aggressive", "science", "economic"] as const
export type AiProfile = (typeof AI_PROFILES)[number]

export type AiCommand = UnitCommand | { readonly kind: "EndPlayerTurn" }

/** 自軍の生存部隊の手番中の詳細（自軍なので観測してよい）。 */
export interface AiOwnUnitDetail {
  readonly id: UnitId
  readonly pos: TileId
  readonly hp: number
  readonly mp: number
  readonly actedThisTurn: boolean
  readonly hasMovedThisTurn: boolean
  readonly visitedThisTurn: readonly TileId[]
  readonly stationedAtTurnStart: TileId
  readonly newlyRecruited: boolean
}

/** 地形・特徴を一切持たない静的位相グラフ（隣接と首都の位置だけ。どちらも公開情報）。 */
export interface AiBoardTopology {
  readonly boardId: BoardId
  /** 昇順。 */
  readonly tileIds: readonly TileId[]
  /** 各マスの隣接マス（昇順）。 */
  readonly neighborsByTile: Readonly<Record<TileId, readonly TileId[]>>
  readonly capitals: Readonly<Record<PlayerId, TileId>>
}

export interface AiDecisionContext {
  readonly player: PlayerId
  readonly observation: PlayerObservation
  readonly ownUnits: Readonly<Record<UnitId, AiOwnUnitDetail>>
  readonly topology: AiBoardTopology
  readonly config: RuleConfig
  /** この手番に踏み出して通行不能と分かった未探索マス（ランナーが記憶する）。 */
  readonly blockedUnexploredTiles?: readonly TileId[]
}

export interface AiDecision {
  readonly command: AiCommand
  readonly score: number
  readonly reason: string
  readonly profile: AiProfile
}

// ---- 公開トポロジの補助 ----

/** 公開の隣接リストと首都から AiBoardTopology を組み立てる（地形・特徴は受け取らない）。 */
export function createAiBoardTopology(
  boardId: BoardId,
  tileIds: readonly TileId[],
  neighborsOf: (tile: TileId) => readonly TileId[],
  capitals: Readonly<Record<PlayerId, TileId>>,
): AiBoardTopology {
  const ids = [...tileIds].sort((a, b) => a - b)
  const neighborsByTile: Record<TileId, readonly TileId[]> = {}
  for (const t of ids) neighborsByTile[t] = [...neighborsOf(t)].sort((a, b) => a - b)
  return { boardId, tileIds: ids, neighborsByTile, capitals: { A: capitals.A, B: capitals.B } }
}

const neighborsIn = (topology: AiBoardTopology, t: TileId): readonly TileId[] => topology.neighborsByTile[t] ?? []

/** 位相グラフ上の距離ちょうど 2 のマス（山・海越しを含む。長距離攻撃の射程）。昇順。 */
export function tilesAtTopologyDistanceTwo(topology: AiBoardTopology, from: TileId): readonly TileId[] {
  const near = new Set(neighborsIn(topology, from))
  const out = new Set<TileId>()
  for (const mid of near) {
    for (const t of neighborsIn(topology, mid)) if (t !== from && !near.has(t)) out.add(t)
  }
  return [...out].sort((a, b) => a - b)
}

/** passable なマスだけをたどる、goal からの距離（到達できないマスは含めない）。goal 自身は常に起点。 */
function distancesFrom(topology: AiBoardTopology, goal: TileId, passable: (t: TileId) => boolean): ReadonlyMap<TileId, number> {
  const dist = new Map<TileId, number>([[goal, 0]])
  const queue: TileId[] = [goal]
  for (let i = 0; i < queue.length; i++) {
    const cur = queue[i]
    const d = dist.get(cur) as number
    for (const n of neighborsIn(topology, cur)) {
      if (dist.has(n) || !passable(n)) continue
      dist.set(n, d + 1)
      queue.push(n)
    }
  }
  return dist
}

// ---- プロファイル ----

interface ProfileWeights {
  readonly attack: number
  readonly advance: number
  readonly explore: number
  readonly expand: number
  readonly recruit: number
  readonly economy: number
  readonly scienceFacility: number
  readonly defenseFacility: number
  readonly tech: number
  readonly research: number
  readonly resource: number
  readonly ruins: number
  readonly defend: number
  readonly caution: number
}

const WEIGHTS: Readonly<Record<AiProfile, ProfileWeights>> = {
  // 経済施設と領土拡大を軸に、攻防・研究を均等に見る。
  balanced: {
    attack: 1,
    advance: 1,
    explore: 1,
    expand: 1,
    recruit: 1,
    economy: 1.5,
    scienceFacility: 1,
    defenseFacility: 1,
    tech: 1,
    research: 0.8,
    resource: 1,
    ruins: 1,
    defend: 1.2,
    caution: 1,
  },
  // 戦闘・前進・徴兵を重く見る。
  aggressive: {
    attack: 1.6,
    advance: 2.5,
    explore: 0.8,
    expand: 1.2,
    recruit: 1.4,
    economy: 0.6,
    scienceFacility: 0.4,
    defenseFacility: 0.6,
    tech: 0.8,
    research: 0.3,
    resource: 0.6,
    ruins: 0.6,
    defend: 0.8,
    caution: 0.4,
  },
  // 技術解禁・科学施設・追加研究・資源/遺跡を重く見る。
  science: {
    attack: 0.7,
    advance: 0.4,
    explore: 1.3,
    expand: 0.9,
    recruit: 0.6,
    economy: 0.9,
    scienceFacility: 2.2,
    defenseFacility: 0.8,
    tech: 2,
    research: 1.8,
    resource: 1.6,
    ruins: 1.8,
    defend: 1.2,
    caution: 1.3,
  },
  // 経済資産・生産能力・接続領土を軸に、回収可能な投資のみを行い科学・軍事への過度の転換を抑える。
  economic: {
    attack: 0.65,
    advance: 0.25,
    explore: 1.25,
    expand: 1.35,
    recruit: 0.5,
    economy: 2.4,
    scienceFacility: 0.1,
    defenseFacility: 0.7,
    tech: 1,
    research: 0,
    resource: 0.8,
    ruins: 1.4,
    defend: 1.5,
    caution: 1.4,
  },
}

/** 即時勝利（中世の科学勝利・敵首都の占領）の基準点。他のどの評価より大きい。 */
const SCIENCE_VICTORY_SCORE = 100000
const CAPITAL_CAPTURE_SCORE = 50000

// ---- 確定的タイブレーク ----

const KIND_ORDER: readonly AiCommand["kind"][] = [
  "UnlockTech",
  "MeleeAttack",
  "RangedAttack",
  "StepMove",
  "BuildFacility",
  "Recruit",
  "AdditionalResearch",
  "ChooseRuinsReward",
  "EndPlayerTurn",
]

const unitIndex = (id: UnitId): number => Number.parseInt(id.slice(1), 10)

function commandKey(command: AiCommand): readonly [number, number, number, number, number] {
  const kind = KIND_ORDER.indexOf(command.kind)
  const unit = "unitId" in command ? unitIndex(command.unitId) : -1
  const tile =
    command.kind === "StepMove"
      ? command.toTile
      : command.kind === "MeleeAttack" || command.kind === "RangedAttack"
        ? command.targetTile
        : command.kind === "Recruit"
          ? (command.targetTile ?? -1)
          : -1
  const facility = command.kind === "BuildFacility" ? FACILITY_TYPES.indexOf(command.facility) : -1
  const tech = command.kind === "UnlockTech" ? TECH_IDS.indexOf(command.tech) : -1
  return [kind, unit, tile, facility, tech]
}

/** スコア降順、同値ならコマンド種別 → 部隊 → マス → 施設 → 技術の昇順。 */
function compareDecisions(x: AiDecision, y: AiDecision): number {
  if (x.score !== y.score) return y.score - x.score
  const kx = commandKey(x.command)
  const ky = commandKey(y.command)
  for (let i = 0; i < kx.length; i++) if (kx[i] !== ky[i]) return kx[i] - ky[i]
  return 0
}

// ---- 評価 ----

const round = (x: number): number => Math.round(x * 100) / 100

interface Scored {
  readonly command: AiCommand
  readonly score: number
  readonly reason: string
}

/** 観測上の進入可否の材料。 */
interface Passability {
  readonly obs: PlayerObservation
  readonly blocked: ReadonlySet<TileId>
  readonly canSea: boolean
}

/** 経済プロファイル専用の現在局面の資産・収入・投資回収見積り（観測値のみで計算）。 */
interface EconomicSnapshot {
  readonly remainingTurns: number
  readonly connectedSet: ReadonlySet<TileId>
  readonly econConnected: number
  readonly tilesNeeded: number
  readonly treasuryTarget: number
  readonly projectedTreasury: number
  readonly economicFacilityCount: number
  readonly victoryReadyNow: boolean
}

/** 1 回の判断の間だけ使う、観測から導いた事実。 */
interface View extends Passability {
  readonly ctx: AiDecisionContext
  readonly profile: AiProfile
  readonly w: ProfileWeights
  readonly me: PlayerId
  readonly foe: PlayerId
  readonly config: RuleConfig
  readonly slots: number
  readonly treasury: number
  readonly science: number
  readonly myTechs: readonly TechId[]
  readonly unitAtTile: ReadonlyMap<TileId, ObservedUnit>
  readonly ownCount: number
  readonly myCapital: TileId
  readonly foeCapital: TileId
  /** 敵首都までの既知の通行可能マス経由の距離（未探索は通れるとみなす）。 */
  readonly toFoeCapital: ReadonlyMap<TileId, number>
  readonly toMyCapital: ReadonlyMap<TileId, number>
  /** 自首都から 2 歩以内に観測できる敵部隊がいるか。 */
  readonly capitalThreatened: boolean
  readonly economic: EconomicSnapshot | null
}

const tileOf = (v: Passability, t: TileId): ObservedTile | undefined => v.obs.tiles[t]

/** 観測上、自軍部隊が進入しうるマスか（未探索は記憶した通行不能でなければ可）。 */
function mayEnter(v: Passability, t: TileId): boolean {
  if (v.blocked.has(t)) return false
  const tile = tileOf(v, t)
  if (tile === undefined) return false
  if (tile.terrain === null) return true
  return tile.terrain === "Land" || (tile.terrain === "Sea" && v.canSea)
}

const isForest = (tile: ObservedTile | undefined): boolean => tile?.terrain === "Land" && tile.feature === "Forest"
const hasDefense = (tile: ObservedTile | undefined): boolean => tile?.snapshot?.facilities.includes("Defense") ?? false

function hillBonusOf(v: View, unit: AiOwnUnitDetail): number {
  const here = tileOf(v, unit.pos)
  return unit.pos === unit.stationedAtTurnStart && here?.feature === "Hill" ? v.config.hillAttackBonus : 0
}

/** 観測したマスを効果評価用のタイルへ（資源スロットは観測に載った値、未探索は特徴なし）。 */
function effectTileOf(tile: ObservedTile): EffectTile {
  return {
    id: tile.id,
    terrain: tile.terrain,
    feature: tile.feature,
    facilities: tile.snapshot?.facilities ?? [],
    resourceSlotId: tile.feature === "Resource" ? (tile.resourceSlotId ?? null) : null,
  }
}

/** 観測マスの資源スロットのタイル種（効果データで評価し、資源 ID の文字列分岐を持たない）。 */
const observedResourceSpec = (tile: ObservedTile, config: RuleConfig) => resourceSpecOf(effectTileOf(tile), { config })

function tileResourceTreasuryIncome(tile: ObservedTile, connected: boolean, config: RuleConfig): number {
  if (tile.feature !== "Resource") return 0
  const spec = observedResourceSpec(tile, config)
  return (connected ? spec?.stableYield?.treasury : spec?.stableYield?.enclaveTreasury) ?? 0
}

function firstArrivalTreasuryEstimate(tile: ObservedTile, config: RuleConfig): number {
  if (tile.terrain !== "Land") return 0
  if (tile.feature !== "Resource") return config.firstArrivalIncome
  return config.firstArrivalIncome + (observedResourceSpec(tile, config)?.firstArrivalYield?.treasury ?? 0)
}

function computeEconomicSnapshot(
  ctx: AiDecisionContext,
  me: PlayerId,
  treasury: number,
  myTechs: readonly TechId[],
): EconomicSnapshot {
  const obs = ctx.observation
  const config = ctx.config
  const remainingTurns = Math.max(0, config.maxTurns - obs.turn + 1)
  const economy = obs.economy[me]
  const connectedTiles = economy.shown ? economy.connectedTiles : []
  const connectedSet = new Set<TileId>(connectedTiles)
  const hasDomestic = myTechs.includes("Domestic")
  let estimatedTurnIncome = 0
  let economicFacilityCount = 0

  for (const t of ctx.topology.tileIds) {
    const tile = obs.tiles[t]
    if (tile?.terrain !== "Land" || tile.snapshot?.owner !== me) continue
    const connected = connectedSet.has(t)
    const hasEcon = tile.snapshot.facilities.includes("Economic")
    if (hasEcon) economicFacilityCount += 1
    const base = connected ? config.connectedIncome : config.enclaveIncome
    const res = tileResourceTreasuryIncome(tile, connected, config)
    const fac = hasEcon ? (connected ? config.economicFacilityIncome : config.economicFacilityEnclaveIncome) + (hasDomestic ? config.domesticFacilityBonus : 0) : 0
    estimatedTurnIncome += base + res + fac
  }

  const econConnected = obs.economicConnectedCounts[me] ?? connectedTiles.length
  const tilesNeeded = Math.max(0, config.economicVictoryTiles - econConnected)
  const treasuryTarget = getEconomicVictoryTreasury(config, me)
  return {
    remainingTurns,
    connectedSet,
    econConnected,
    tilesNeeded,
    treasuryTarget,
    projectedTreasury: treasury + estimatedTurnIncome * remainingTurns,
    economicFacilityCount,
    victoryReadyNow: tilesNeeded === 0 && treasury >= treasuryTarget,
  }
}

function buildView(ctx: AiDecisionContext, profile: AiProfile): View {
  const obs = ctx.observation
  const me = ctx.player
  const foe = otherPlayer(me)
  const economy = obs.economy[me]
  const myTechs = obs.techs[me] ?? []
  const canSea = ctx.config.seaPassable || myTechs.includes("Navigation")
  const blocked = new Set(ctx.blockedUnexploredTiles ?? [])
  const units = Object.keys(obs.units)
    .sort()
    .map((id) => obs.units[id])
  const enemies = units.filter((u) => u.owner === foe && u.hp > 0)
  const unitAtTile = new Map<TileId, ObservedUnit>(units.filter((u) => u.hp > 0).map((u) => [u.pos, u]))
  const passability: Passability = { obs, blocked, canSea }
  const passable = (t: TileId): boolean => mayEnter(passability, t)
  const myCapital = ctx.topology.capitals[me]
  const foeCapital = ctx.topology.capitals[foe]
  const toMyCapital = distancesFrom(ctx.topology, myCapital, passable)
  const near = distancesFrom(ctx.topology, myCapital, () => true)
  const treasury = economy.shown ? economy.treasury : 0
  return {
    ...passability,
    ctx,
    profile,
    config: ctx.config,
    w: WEIGHTS[profile],
    me,
    foe,
    slots: obs.remainingSlots ?? 0,
    treasury,
    science: economy.shown ? economy.science : 0,
    myTechs,
    unitAtTile,
    ownCount: Object.keys(ctx.ownUnits).length,
    myCapital,
    foeCapital,
    toFoeCapital: distancesFrom(ctx.topology, foeCapital, passable),
    toMyCapital,
    capitalThreatened: enemies.some((e) => (near.get(e.pos) ?? Number.POSITIVE_INFINITY) <= 2),
    economic: profile === "economic" ? computeEconomicSnapshot(ctx, me, treasury, myTechs) : null,
  }
}

/** 行動枠を新たに使えるか、またはすでに行動済みで移動力が残る（canCommand に相当する観測上の判定）。 */
function canCommand(v: View, unit: AiOwnUnitDetail): boolean {
  return !unit.newlyRecruited && unit.mp >= 1 && (unit.actedThisTurn || v.slots >= 1)
}

/** 歩く前（未行動・未移動・移動力満タン）で行動枠がある（建設・長距離攻撃の前提）。 */
function isReady(v: View, unit: AiOwnUnitDetail): boolean {
  return (
    !unit.newlyRecruited &&
    !unit.actedThisTurn &&
    !unit.hasMovedThisTurn &&
    unit.mp >= v.config.moveLimit &&
    v.slots >= 1
  )
}

function techCandidates(v: View): Scored[] {
  if (!v.config.techEnabled) return []
  const out: Scored[] = []
  const owned = SPREADABLE_TECHS.filter((t) => v.myTechs.includes(t)).length
  for (const tech of TECH_IDS) {
    if (v.myTechs.includes(tech)) continue
    if (tech === "Medieval" && owned < v.config.medievalRequiredTechs) continue
    if (v.science < getTechCost(v.config, tech, v.me)) continue
    if (tech === "Medieval") {
      const reason = v.config.roundEndVictory ? "中世を解禁して科学勝利条件を達成（B手番末判定）" : "中世を解禁して即時の科学勝利"
      out.push({ command: { kind: "UnlockTech", tech }, score: SCIENCE_VICTORY_SCORE, reason })
      continue
    }
    let base = tech === "Combat" ? 55 : tech === "Domestic" ? 45 : 40
    if (tech === "Navigation" && v.blocked.size > 0) base += 20
    if (tech === "Combat" && v.capitalThreatened) base += 20 * v.w.defend
    if (v.economic !== null && tech === "Domestic") {
      base += 15 + v.economic.economicFacilityCount * v.config.domesticFacilityBonus * v.economic.remainingTurns * 1.5
    }
    // 中世の前提を満たす最後の 1 系統なら、科学勝利に近づく。
    if (owned + 1 === v.config.medievalRequiredTechs) base += 10
    out.push({ command: { kind: "UnlockTech", tech }, score: round(base * v.w.tech), reason: `技術 ${tech} を解禁（行動枠不要）` })
  }
  return out
}

function researchCandidates(v: View): Scored[] {
  if (!v.config.techEnabled || v.slots < 1 || v.treasury < v.config.additionalResearchCost) return []
  if (v.myTechs.includes("Medieval")) return []
  if (TECH_IDS.every((t) => v.myTechs.includes(t))) return []
  const cheapest = Math.min(
    ...TECH_IDS.filter((t) => !v.myTechs.includes(t)).map((t) => getTechCost(v.config, t, v.me)),
  )
  const reaches = v.science < cheapest && v.science + v.config.additionalResearchSuccessScience >= cheapest
  const score = (18 + (reaches ? 10 : 0)) * v.w.research
  return [{ command: { kind: "AdditionalResearch" }, score: round(score), reason: "追加研究で科学を得る" }]
}

/** 観測上の徴兵候補（首都と、首都に隣接し補給接続した自国陸マスのうち、観測上の部隊がいないマス）。 */
function recruitTiles(v: View): TileId[] {
  const economy = v.obs.economy[v.me]
  const connected = new Set(economy.shown ? economy.connectedTiles : [])
  const ownLand = (t: TileId): boolean => {
    const tile = tileOf(v, t)
    return tile?.terrain === "Land" && tile.snapshot?.owner === v.me && !v.unitAtTile.has(t)
  }
  const out: TileId[] = []
  if (ownLand(v.myCapital)) out.push(v.myCapital)
  for (const t of neighborsIn(v.ctx.topology, v.myCapital)) if (connected.has(t) && ownLand(t)) out.push(t)
  return out
}

/** 自軍の観測済み接続領の資源から、接続領全体に効く発生元（ConnectedCostDiscount・CombatAtkMod 等）。 */
function observedEmpireSources(v: View): EffectSource[] {
  const economy = v.obs.economy[v.me]
  if (!economy.shown) return []
  const tiles: Record<TileId, EffectTile> = {}
  for (const t of economy.connectedTiles) {
    const tile = tileOf(v, t)
    if (tile?.feature === "Resource") tiles[t] = effectTileOf(tile)
  }
  return connectedEmpireSources(tiles, Object.keys(tiles).map(Number), { config: v.config })
}

function recruitCandidates(v: View): Scored[] {
  const effectiveRecruitCost = resolveRecruitCostBreakdown(v.config.recruitCost, observedEmpireSources(v)).value
  if (v.slots < 1 || v.treasury < effectiveRecruitCost) return []
  if (recruitTiles(v).length === 0) {
    // 候補がなければ不発（資金・科学の少額ボーナス）。
    return [{ command: { kind: "Recruit" }, score: 3, reason: "徴兵の不発ボーナスを得る" }]
  }
  if (v.economic !== null) {
    const econ = v.economic
    if (econ.victoryReadyNow) return []
    if (econ.tilesNeeded === 0 && v.treasury - effectiveRecruitCost < econ.treasuryTarget) return []
    if (v.capitalThreatened) {
      return [{ command: { kind: "Recruit" }, score: round(35 * v.w.defend), reason: "経済拠点防衛のため首都周辺に部隊を徴兵" }]
    }
    if (v.ownCount < 2) {
      return [{ command: { kind: "Recruit" }, score: 32, reason: "最低限の開拓要員として部隊を徴兵" }]
    }
    if (v.ownCount === 2 && econ.remainingTurns >= 5 && econ.tilesNeeded >= 3 && v.treasury >= effectiveRecruitCost + 6) {
      return [{ command: { kind: "Recruit" }, score: 16, reason: "領土開拓を加速するため追加部隊を徴兵" }]
    }
    return []
  }
  const shortage = v.ownCount < 2 ? 40 : v.ownCount < 3 ? 6 : 0
  const score = (22 + shortage) * v.w.recruit + (v.capitalThreatened ? 30 * v.w.defend : 0)
  return [{ command: { kind: "Recruit" }, score: round(score), reason: "首都周辺に部隊を徴兵" }]
}

function facilityCandidates(v: View, unit: AiOwnUnitDetail): Scored[] {
  if (!isReady(v, unit)) return []
  const tile = tileOf(v, unit.pos)
  if (tile?.terrain !== "Land" || tile.snapshot?.owner !== v.me) return []
  const out: Scored[] = []
  const empire = observedEmpireSources(v)
  for (const facility of FACILITY_TYPES) {
    if (tile.snapshot.facilities.includes(facility)) continue
    if (facility === "Defense" && v.config.defenseRequiresCombatTech && !v.myTechs.includes("Combat")) continue
    const effectiveCost = resolveFacilityCostBreakdown(getFacilityCost(v.config, facility), empire).value
    if (v.treasury < effectiveCost) continue
    const onCapital = unit.pos === v.myCapital
    const score = facilityScore(v, facility, onCapital, tile, effectiveCost)
    if (score <= 0) continue
    out.push({
      command: { kind: "BuildFacility", unitId: unit.id, facility },
      score: round(score),
      reason: `${unit.id} がマス ${unit.pos} に ${facility} 施設を建設`,
    })
  }
  return out
}

function economicProfileFacilityScore(v: View, econ: EconomicSnapshot, facility: FacilityType, onCapital: boolean, tile: ObservedTile, cost: number): number {
  if (econ.victoryReadyNow) return 0
  if (econ.tilesNeeded === 0 && v.treasury - cost < econ.treasuryTarget) return 0
  if (facility === "Science") return 0
  if (facility === "Defense") {
    return onCapital && v.capitalThreatened ? 40 * v.w.defend : 0
  }
  const connected = econ.connectedSet.has(tile.id)
  const domestic = v.myTechs.includes("Domestic") ? v.config.domesticFacilityBonus : 0
  const perTurnGain = (connected ? v.config.economicFacilityIncome : v.config.economicFacilityEnclaveIncome) + domestic
  const payoffTurns = tile.snapshot?.harvestedThisTurn === true ? Math.max(0, econ.remainingTurns - 1) : econ.remainingTurns
  const netReturn = perTurnGain * payoffTurns - cost
  if (perTurnGain <= 0 || netReturn <= 0) return 0
  const paybackTurns = cost / perTurnGain
  const urgency = econ.projectedTreasury < econ.treasuryTarget ? 10 : 0
  return 26 + netReturn * 3.5 + (paybackTurns <= 2.5 ? 10 : 0) + urgency + (connected ? 6 : -6)
}

function facilityScore(v: View, facility: FacilityType, onCapital: boolean, tile: ObservedTile, effectiveCost: number): number {
  if (v.economic !== null) return economicProfileFacilityScore(v, v.economic, facility, onCapital, tile, effectiveCost)
  switch (facility) {
    case "Economic":
      return 20 * v.w.economy
    case "Science":
      return 20 * v.w.scienceFacility
    case "Defense":
      return (6 + (onCapital ? 10 : 0)) * v.w.defenseFacility + (onCapital && v.capitalThreatened ? 40 * v.w.defend : 0)
  }
}

function meleeCandidates(v: View, unit: AiOwnUnitDetail): Scored[] {
  if (!canCommand(v, unit)) return []
  const meleeAll = modifiersFrom(observedEmpireSources(v), (e) =>
    e.kind === "CombatAtkMod" && e.appliesTo === "melee_all" ? { delta: e.delta, stackKey: e.stackKey } : null,
  )
  const myAttackPower = resolveNumericWithLayers({ base: v.config.attackPower, modifiers: meleeAll, clamp: { min: 1 } }).value
  const out: Scored[] = []
  for (const t of neighborsIn(v.ctx.topology, unit.pos)) {
    const enemy = v.unitAtTile.get(t)
    if (enemy === undefined || enemy.owner !== v.foe) continue
    if (!mayEnter(v, t)) continue
    const target = tileOf(v, t)
    const forest = isForest(target) ? v.config.forestDefenseReduction : 0
    const defense = hasDefense(target) ? v.config.defenseFacilityReduction : 0
    const damage = Math.max(1, myAttackPower + hillBonusOf(v, unit) - forest - defense)
    const kills = enemy.hp <= damage
    const command: AiCommand = { kind: "MeleeAttack", unitId: unit.id, targetTile: t }
    if (kills && t === v.foeCapital) {
      out.push({ command, score: CAPITAL_CAPTURE_SCORE, reason: `${unit.id} が敵首都 ${t} の部隊を撃破して進入` })
      continue
    }
    const dies = !kills && unit.hp <= v.config.attackPower
    if (dies) continue
    const guarding = (v.toMyCapital.get(t) ?? Number.POSITIVE_INFINITY) <= 2 ? 40 * v.w.defend : 0
    const base = kills ? 120 : 20 + 10 * damage - 8 * v.w.caution * v.config.attackPower
    const score = base * v.w.attack + guarding + (kills && hasDefense(target) ? 10 : 0)
    if (score <= 0) continue
    out.push({
      command,
      score: round(score),
      reason: kills ? `${unit.id} がマス ${t} の敵 ${enemy.id} を撃破` : `${unit.id} がマス ${t} の敵 ${enemy.id} を攻撃`,
    })
  }
  return out
}

function rangedCandidates(v: View, unit: AiOwnUnitDetail): Scored[] {
  if (!isReady(v, unit)) return []
  if (v.config.rangedRequiresCombatTech && !v.myTechs.includes("Combat")) return []
  const out: Scored[] = []
  const here = tileOf(v, unit.pos)
  for (const t of tilesAtTopologyDistanceTwo(v.ctx.topology, unit.pos)) {
    const enemy = v.unitAtTile.get(t)
    if (enemy === undefined || enemy.owner !== v.foe) continue
    const target = tileOf(v, t)
    const forest = isForest(target) ? v.config.forestDefenseReduction : 0
    const defense = hasDefense(target) ? v.config.defenseFacilityReduction : 0
    const damage = Math.max(1, v.config.rangedAttackPower + hillBonusOf(v, unit) - forest - defense)
    const kills = enemy.hp <= damage
    const counter =
      !kills && defense > 0
        ? Math.max(
            1,
            v.config.rangedCounterPower -
              (isForest(here) ? v.config.forestDefenseReduction : 0) -
              (hasDefense(here) ? v.config.defenseFacilityReduction : 0),
          )
        : 0
    if (counter >= unit.hp) continue
    const guarding = (v.toMyCapital.get(t) ?? Number.POSITIVE_INFINITY) <= 2 ? 30 * v.w.defend : 0
    const base = kills ? 110 : 25 + 10 * damage
    const score = base * v.w.attack + guarding - 10 * counter * v.w.caution
    if (score <= 0) continue
    out.push({
      command: { kind: "RangedAttack", unitId: unit.id, targetTile: t },
      score: round(score),
      reason: kills ? `${unit.id} が距離 2 の敵 ${enemy.id} を射撃で撃破` : `${unit.id} が距離 2 の敵 ${enemy.id} を射撃`,
    })
  }
  return out
}

function moveCandidates(v: View, unit: AiOwnUnitDetail): Scored[] {
  if (!canCommand(v, unit)) return []
  const out: Scored[] = []
  const far = Number.POSITIVE_INFINITY
  for (const t of neighborsIn(v.ctx.topology, unit.pos)) {
    if (unit.visitedThisTurn.includes(t) || v.unitAtTile.has(t) || !mayEnter(v, t)) continue
    const command: AiCommand = { kind: "StepMove", unitId: unit.id, toTile: t }
    if (t === v.foeCapital) {
      out.push({ command, score: CAPITAL_CAPTURE_SCORE, reason: `${unit.id} が空いた敵首都 ${t} へ進入` })
      continue
    }
    const tile = tileOf(v, t)
    let score = 0
    const notes: string[] = []
    if (tile === undefined || tile.terrain === null) {
      score += 24 * v.w.explore
      notes.push("未探索を開拓")
    } else {
      const owner = tile.snapshot?.owner ?? null
      if (tile.terrain === "Land" && owner !== v.me) {
        score += (owner === v.foe ? 16 : 10) * v.w.expand
        if (tile.feature === "Resource") {
          const resourceProvidesScience = v.config.resourceFirstArrivalScience > 0 || v.config.resourceScienceConnected > 0
          if (v.economic !== null) {
            const firstT = firstArrivalTreasuryEstimate(tile, v.config)
            const connT = tileResourceTreasuryIncome(tile, true, v.config)
            const expectedT = firstT + connT * Math.max(0, v.economic.remainingTurns - 1)
            if (expectedT > v.config.firstArrivalIncome) score += expectedT * 2.5
          } else {
            score += resourceProvidesScience ? 12 * v.w.resource : 10 * v.w.economy
          }
        }
        if (tile.feature === "Ruins" && tile.snapshot?.ruinsExplored !== true) score += 30 * v.w.ruins
        if (v.economic !== null && owner === null) {
          const econ = v.economic
          const adjConnected = neighborsIn(v.ctx.topology, t).some((n) => econ.connectedSet.has(n))
          const expectedTileIncome = firstArrivalTreasuryEstimate(tile, v.config) + (adjConnected ? v.config.connectedIncome : v.config.enclaveIncome) * Math.max(0, econ.remainingTurns - 1)
          score += expectedTileIncome * 0.8 + (econ.tilesNeeded > 0 && adjConnected ? 18 : 0)
        }
        if (v.config.economicExcludeCapturedTiles && owner === null) {
          const econConnected = v.obs.economicConnectedCounts[v.me] ?? 0
          if (
            econConnected >= v.config.economicVictoryTiles - 3 &&
            econConnected < v.config.economicVictoryTiles &&
            v.treasury >= getEconomicVictoryTreasury(v.config, v.me) * 0.5
          ) {
            score += 6 * v.w.economy
          }
        }
        notes.push(owner === v.foe ? "敵領を奪う" : "領土を広げる")
      }
      if (v.economic !== null && v.economic.victoryReadyNow && unit.pos === v.myCapital) {
        score -= 80
      }
      if (tile.feature === "Hill") score += 2
    }
    // 敵首都への接近。
    const before = v.toFoeCapital.get(unit.pos) ?? far
    const after = v.toFoeCapital.get(t) ?? far
    if (Number.isFinite(before) && Number.isFinite(after)) score += 7 * v.w.advance * (before - after)
    // 首都防衛: 脅威があれば首都を空けず、離れた部隊は戻る。
    if (v.capitalThreatened) {
      if (unit.pos === v.myCapital) score -= 60 * v.w.defend
      const homeBefore = v.toMyCapital.get(unit.pos) ?? far
      const homeAfter = v.toMyCapital.get(t) ?? far
      if (Number.isFinite(homeBefore) && Number.isFinite(homeAfter)) score += 12 * v.w.defend * (homeBefore - homeAfter)
    }
    // 危険: 移動先に隣接する観測上の敵の反撃でやられうる。
    const threats = neighborsIn(v.ctx.topology, t).filter((n) => v.unitAtTile.get(n)?.owner === v.foe).length
    if (threats > 0 && unit.hp <= v.config.attackPower * threats) score -= 20 * v.w.caution * threats
    // 移動済みの部隊の続きの歩は行動枠を使わない。
    score += unit.actedThisTurn ? 2 : -4
    if (score <= 0) continue
    out.push({
      command,
      score: round(score),
      reason: `${unit.id} がマス ${t} へ移動${notes.length > 0 ? `（${notes.join("・")}）` : ""}`,
    })
  }
  return out
}

// ---- 遺跡報酬の評価（M5c-04） ----

interface RuinsWeights {
  /** 資金・科学・回復の1あたりの価値。 */
  readonly treasury: number
  readonly science: number
  readonly heal: number
  /** 次の行動枠閾値に届く資金のボーナス。 */
  readonly slotThreshold: number
  /** 未解禁の技術のコストに届く科学のボーナス（中世は科学勝利に届くので別に大きく見る）。 */
  readonly techReach: number
  readonly medievalReach: number
  /** 自力開拓接続数が閾値以上で、この資金報酬により経済勝利の資金目標へ届くときのボーナス。 */
  readonly economicReach: number
  /** タグの加点（効果と別に、将来の候補の性格を見る）。 */
  readonly tags: Readonly<Record<string, number>>
}

const RUINS_WEIGHTS: Readonly<Record<AiProfile, RuinsWeights>> = {
  // 資金・科学・回復を均等に見る（M8 攻撃力3基準で 1 撃圏内脱出の価値をやや重視）。
  balanced: {
    treasury: 1,
    science: 1,
    heal: 1.5,
    slotThreshold: 6,
    techReach: 6,
    medievalReach: 40,
    economicReach: 60,
    tags: { economy: 0.5 },
  },
  // 行動枠閾値に届く資金と、前線の部隊の回復・戦闘支援を重く見る。
  aggressive: {
    treasury: 1.4,
    science: 0.5,
    heal: 2.0,
    slotThreshold: 12,
    techReach: 2,
    medievalReach: 20,
    economicReach: 40,
    tags: { combat: 3, heal: 1 },
  },
  // 科学（次の技術・中世の科学勝利）を最も重く見る。
  science: {
    treasury: 0.6,
    science: 1.6,
    heal: 0.8,
    slotThreshold: 2,
    techReach: 12,
    medievalReach: 200,
    economicReach: 40,
    tags: { science: 1 },
  },
  // 資金・行動枠閾値・経済勝利到達を最も重く見、科学への過剰転換は避ける。
  economic: {
    treasury: 2.2,
    science: 0.3,
    heal: 1.0,
    slotThreshold: 12,
    techReach: 2,
    medievalReach: 40,
    economicReach: 250,
    tags: { economy: 4 },
  },
}

/** 効果の値（未設定・不正値・負値は 0。ruins.ts の適用と同じ解釈）。 */
function effectAmount(option: RuinsRewardOption, key: "treasury" | "science" | "heal"): number {
  const value = (option.effects as Readonly<Record<string, unknown>> | undefined)?.[key]
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
}

/**
 * 遺跡報酬の候補1件を、観測と自軍の詳細だけから評価する（決定論・純粋）。効果が大きいほど高く、未知のフィールドは無視する。
 *   balanced: 資金・科学・回復を均等に、行動枠閾値・技術到達を中程度に加点。
 *   aggressive: 行動枠閾値に届く資金・前線の部隊の回復・戦闘支援タグを重く見る。
 *   science: 科学と、次の技術・中世（科学勝利）への到達を最も重く見る。
 */
export function scoreRuinsRewardOption(
  option: RuinsRewardOption,
  context: AiDecisionContext,
  profile: AiProfile,
): { readonly score: number; readonly reason: string } {
  const w = RUINS_WEIGHTS[profile]
  const { config, observation: obs, player } = context
  const economy = obs.economy[player]
  const treasuryNow = economy.shown ? economy.treasury : 0
  const scienceNow = economy.shown ? economy.science : 0
  const treasury = effectAmount(option, "treasury")
  const science = effectAmount(option, "science")
  const healRequested = effectAmount(option, "heal")
  const notes: string[] = []
  let score = treasury * w.treasury + science * w.science

  // 資金: 次の行動枠閾値に届くか（いま不足していて、この報酬で届く）。
  const nextThreshold = config.treasurySlotThresholds.find((t) => t > treasuryNow)
  if (treasury > 0 && nextThreshold !== undefined && treasuryNow + treasury >= nextThreshold) {
    score += w.slotThreshold
    notes.push(`資金が行動枠の閾値 ${nextThreshold} に届く`)
  }
  // 資金: 自力開拓接続数が閾値を満たしており、この報酬で経済勝利の目標資金に届く。
  const econTreasuryTarget = getEconomicVictoryTreasury(config, player)
  if (
    treasury > 0 &&
    treasuryNow < econTreasuryTarget &&
    treasuryNow + treasury >= econTreasuryTarget &&
    (obs.economicConnectedCounts[player] ?? 0) >= config.economicVictoryTiles
  ) {
    score += w.economicReach
    notes.push("経済勝利の資金に届く")
  }

  // 科学: 未解禁の技術のコストに新たに届くか。
  if (science > 0 && config.techEnabled) {
    const myTechs = obs.techs[player] ?? []
    const owned = SPREADABLE_TECHS.filter((t) => myTechs.includes(t)).length
    const reachable = TECH_IDS.filter((t) => !myTechs.includes(t) && (t !== "Medieval" || owned >= config.medievalRequiredTechs))
    const newlyReached = reachable.filter((t) => {
      const cost = getTechCost(config, t, player)
      return scienceNow < cost && scienceNow + science >= cost
    })
    if (newlyReached.includes("Medieval")) {
      score += w.medievalReach
      notes.push("中世（科学勝利）に届く")
    } else if (newlyReached.length > 0) {
      score += w.techReach
      notes.push(`技術 ${newlyReached[0]} に届く`)
    }
  }

  // 回復: 探索した部隊（観測上の保留の unitId）の不足 HP までだけ価値がある（1撃圏内からの脱出を加点）。
  if (healRequested > 0) {
    const unitId = obs.pendingRuinsChoice?.unitId
    const unit = unitId === undefined ? undefined : context.ownUnits[unitId]
    const heal = unit === undefined ? 0 : Math.max(0, Math.min(healRequested, config.initialHp - unit.hp))
    score += heal * w.heal
    if (heal > 0) notes.push(`${unitId} を ${heal} 回復`)
    if (heal > 0 && unit !== undefined && unit.hp <= config.attackPower && unit.hp + heal > config.attackPower) {
      score += 4 * w.heal
      notes.push("1撃圏内から回復")
    }
  }

  const tags = Array.isArray(option.tags) ? option.tags : []
  // 評価表の自前のキーだけを加点する。toString・constructor・__proto__ などの継承プロパティ名のタグは未知タグとして +0（M5c-A01 SOL-02 / LUNA-01）。
  for (const tag of [...new Set(tags)].sort()) score += Object.hasOwn(w.tags, tag) ? w.tags[tag] : 0

  const parts = [treasury > 0 ? `資金 +${treasury}` : null, science > 0 ? `科学 +${science}` : null].filter((x) => x !== null)
  const reason = `遺跡報酬 ${String(option.id)} を選ぶ（${[...parts, ...notes].join("・") || "効果なし"}）`
  return { score: round(score), reason }
}

/** 選択フェーズの手: 全候補を評価し、スコア降順 → option.id 昇順 → choiceIndex 昇順の先頭。候補0件は choiceIndex 0。 */
function decideRuinsChoice(context: AiDecisionContext, profile: AiProfile): AiDecision {
  const candidates = context.observation.pendingRuinsChoice?.candidates ?? []
  const scored = candidates.map((option, choiceIndex) => ({ option, choiceIndex, ...scoreRuinsRewardOption(option, context, profile) }))
  scored.sort(
    (x, y) =>
      y.score - x.score ||
      (x.option.id < y.option.id ? -1 : x.option.id > y.option.id ? 1 : 0) ||
      x.choiceIndex - y.choiceIndex,
  )
  const best = scored[0]
  if (best === undefined) {
    return {
      command: { kind: "ChooseRuinsReward", choiceIndex: 0 },
      score: 0,
      reason: "遺跡報酬の候補が観測できないので 0 番を選ぶ",
      profile,
    }
  }
  return { command: { kind: "ChooseRuinsReward", choiceIndex: best.choiceIndex }, score: best.score, reason: best.reason, profile }
}

const END_TURN: Scored = { command: { kind: "EndPlayerTurn" }, score: 0, reason: "有益な手がないので手番を終える" }

/**
 * 観測上の合法候補をすべて評価し、スコア降順・確定的タイブレーク順に並べて返す（先頭が decideAiCommand の手）。
 * 手番終了は常に含む（スコア 0）。スコアが 0 以下の行動は手番終了より悪いので含めない。
 */
export function rankAiCandidates(context: AiDecisionContext, profile: AiProfile = "balanced"): readonly AiDecision[] {
  const obs = context.observation
  const end: AiDecision = { ...END_TURN, profile }
  if (obs.status === "Finished" || obs.activePlayer !== context.player) {
    return [{ ...end, reason: "自分の手番ではない" }]
  }
  if (obs.phase === "RuinsRewardChoice") return [decideRuinsChoice(context, profile)]
  const v = buildView(context, profile)
  const scored: Scored[] = [...techCandidates(v), ...researchCandidates(v), ...recruitCandidates(v)]
  const unitIds = Object.keys(context.ownUnits).sort((x, y) => unitIndex(x) - unitIndex(y) || (x < y ? -1 : x > y ? 1 : 0))
  for (const id of unitIds) {
    const unit = context.ownUnits[id]
    if (unit.hp <= 0) continue
    scored.push(...meleeCandidates(v, unit), ...rangedCandidates(v, unit), ...facilityCandidates(v, unit), ...moveCandidates(v, unit))
  }
  const decisions: AiDecision[] = scored.filter((s) => s.score > 0).map((s) => ({ ...s, profile }))
  decisions.push(end)
  return decisions.sort(compareDecisions)
}

/** 観測だけから 1 手を決める（決定論）。合法候補がなければ手番終了。遺跡報酬の選択フェーズでは ChooseRuinsReward を返す。 */
export function decideAiCommand(context: AiDecisionContext, profile: AiProfile = "balanced"): AiDecision {
  return rankAiCandidates(context, profile)[0]
}
