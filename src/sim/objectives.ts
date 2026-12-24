// M13-T01: 全情報 MCTS・限定情報 MCTS 共通のプロファイル直交評価（balanced / aggressive / science / economic）。
// 木・ロールアウトの価値は「勢力 A から見た価値 valueForA ∈ [0, 1]」で統一する（ゼロ和解釈）。
// EngineState を受け取るのは探索内部の仮想局面評価（evaluateStateForA / evaluateStateForPlayer / profileCommandPriority）だけ。
// 限定情報側の手の順位づけは observationCommandPriority（観測射影＋自軍詳細＋公開トポロジーのみ）を使う。
//
// 後方互換: profileA = profileB = "balanced" の evaluateStateForA と profile = "balanced" の profileCommandPriority は、
// src/sim/mcts.ts の evaluateTerminalForA・commandPriority と数式・値が完全一致する（同じ式をここに複製している）。
// mcts.ts / actions.ts は盤面プリセット取得を推移的に含むため、このモジュールからは import しない。
//
// 乱数・時刻・IO に依存しない。入力は書き換えない。
import type { AiBoardTopology, AiCommand, AiOwnUnitDetail, AiProfile } from "../core/ai.ts"
import type { EngineState } from "../core/engine.ts"
import { stableScienceOf, stableTreasuryOf } from "../core/economy.ts"
import { factionSources } from "../core/effect-sources.ts"
import type { EffectSource } from "../core/effects.ts"
import type { BoardPreset } from "../core/map-graph.ts"
import type { PlayerObservation } from "../core/observation.ts"
import { getEconomicVictoryTreasury, getFacilityCost, getTechCost } from "../core/ruleset.ts"
import type { RuleConfig } from "../core/ruleset.ts"
import type { FacilityType, LandFeature, PlayerId, RuinsRewardOption, TechId, Terrain, TileId, UnitId } from "../core/types.ts"
import { PLAYER_IDS, SPREADABLE_TECHS, otherPlayer } from "../core/types.ts"
import { computeVpBreakdown, filterEconomicConnectedTiles } from "../core/victory.ts"

// ---- 終局報酬・balanced 評価（mcts.ts evaluateTerminalForA と同一式） ----

function terminalRewardForA(state: EngineState): number {
  const frac = state.turn / (state.config.maxTurns + 1)
  if (state.winner === "WinnerA") return 0.95 + 0.05 * (1 - frac)
  if (state.winner === "WinnerB") return 0.05 * frac
  return 0.5
}

function balancedEvaluateForA(state: EngineState): number {
  if (state.status === "Finished") return terminalRewardForA(state)
  const vp = computeVpBreakdown(state.tiles, state.connectedTiles, state.treasury, state.defeatedEnemyCount, state.config, {
    science: state.science,
    exploredRuinsCount: state.exploredRuinsCount,
    techs: state.techs,
  })
  let hpA = 0
  let hpB = 0
  for (const unit of Object.values(state.units)) {
    if (unit.hp <= 0) continue
    if (unit.owner === "A") hpA += unit.hp
    else hpB += unit.hp
  }
  const diff = vp.A.total - vp.B.total + (state.techs.A.length - state.techs.B.length) * 0.5 + (hpA - hpB) * 0.1
  return 0.5 + 0.38 * Math.tanh(diff / 25)
}

// ---- 陣営ごとの統計（整数で集計してから固定式で合成し、A/B 対称局面で浮動小数の順序差が出ないようにする） ----

interface SideStats {
  readonly vpTotal: number
  readonly techCount: number
  readonly hp: number
  readonly alive: number
  readonly defeated: number
  readonly treasury: number
  readonly science: number
  readonly connected: number
  readonly econConnected: number
  readonly economicFacilities: number
  readonly scienceFacilities: number
  readonly defenseFacilities: number
  /** 自軍生存部隊から敵首都までの最短グラフ距離（部隊なしは盤面マス数）。 */
  readonly minDistToEnemyCapital: number
  /** 敵の生存部隊に隣接している自軍部隊の数。 */
  readonly frontContacts: number
  readonly treasuryIncome: number
  readonly scienceIncome: number
  readonly slotsReached: number
  readonly hasCombat: boolean
  readonly hasNavigation: boolean
  readonly prereqOwned: number
}

const graphDistanceCache = new WeakMap<BoardPreset, Record<PlayerId, ReadonlyMap<TileId, number>>>()

function bfsFrom(start: TileId, neighbors: (t: TileId) => readonly TileId[]): Map<TileId, number> {
  const dist = new Map<TileId, number>([[start, 0]])
  const queue: TileId[] = [start]
  for (let head = 0; head < queue.length; head++) {
    const t = queue[head]
    for (const n of neighbors(t)) {
      if (dist.has(n)) continue
      dist.set(n, (dist.get(t) ?? 0) + 1)
      queue.push(n)
    }
  }
  return dist
}

/** 各勢力の首都からの隣接グラフ距離（mcts.ts capitalDistances と同じ BFS、地形を問わない）。 */
function boardCapitalDistances(board: BoardPreset): Record<PlayerId, ReadonlyMap<TileId, number>> {
  const cached = graphDistanceCache.get(board)
  if (cached !== undefined) return cached
  const value = {
    A: bfsFrom(board.capitals.A, (t) => board.graph.neighbors(t)),
    B: bfsFrom(board.capitals.B, (t) => board.graph.neighbors(t)),
  }
  graphDistanceCache.set(board, value)
  return value
}

const topologyDistanceCache = new WeakMap<AiBoardTopology, Record<PlayerId, ReadonlyMap<TileId, number>>>()

/** 公開トポロジー上の各首都からの距離（boardCapitalDistances と同値）。 */
function topologyCapitalDistances(topology: AiBoardTopology): Record<PlayerId, ReadonlyMap<TileId, number>> {
  const cached = topologyDistanceCache.get(topology)
  if (cached !== undefined) return cached
  const nb = (t: TileId): readonly TileId[] => topology.neighborsByTile[t] ?? []
  const value = { A: bfsFrom(topology.capitals.A, nb), B: bfsFrom(topology.capitals.B, nb) }
  topologyDistanceCache.set(topology, value)
  return value
}

function computeSideStats(state: EngineState): Record<PlayerId, SideStats> {
  const { config, board } = state
  const vp = computeVpBreakdown(state.tiles, state.connectedTiles, state.treasury, state.defeatedEnemyCount, config, {
    science: state.science,
    exploredRuinsCount: state.exploredRuinsCount,
    techs: state.techs,
  })
  const dist = boardCapitalDistances(board)
  const tileCount = board.graph.tileIds.length
  const enemyPositions: Record<PlayerId, Set<TileId>> = { A: new Set(), B: new Set() }
  for (const unit of Object.values(state.units)) if (unit.hp > 0) enemyPositions[otherPlayer(unit.owner)].add(unit.pos)
  const out = {} as Record<PlayerId, SideStats>
  for (const p of PLAYER_IDS) {
    const enemyCapitalDist = dist[otherPlayer(p)]
    let hp = 0
    let alive = 0
    let minDist = tileCount
    let frontContacts = 0
    for (const unit of Object.values(state.units)) {
      if (unit.hp <= 0 || unit.owner !== p) continue
      hp += unit.hp
      alive += 1
      minDist = Math.min(minDist, enemyCapitalDist.get(unit.pos) ?? tileCount)
      if (board.graph.neighbors(unit.pos).some((n) => enemyPositions[p].has(n))) frontContacts += 1
    }
    const connectedSet = new Set(state.connectedTiles[p])
    const domestic = state.techs[p].includes("Domestic")
    const effects = state.rulesetDef === undefined ? undefined : { rulesetDef: state.rulesetDef }
    let economicFacilities = 0
    let scienceFacilities = 0
    let defenseFacilities = 0
    let treasuryIncome = 0
    let scienceIncome = 0
    for (const t of board.graph.tileIds) {
      const tile = state.tiles[t]
      if (tile === undefined || tile.owner !== p || tile.terrain !== "Land") continue
      if (tile.facilities.includes("Economic")) economicFacilities += 1
      if (tile.facilities.includes("Science")) scienceFacilities += 1
      if (tile.facilities.includes("Defense")) defenseFacilities += 1
      const connected = connectedSet.has(t)
      // M14: 島の状態は rulesetDef のタイル種（資源スロットの基礎産出・YieldMod）で評価する（従来盤面は互換表、値は不変）。
      treasuryIncome += stableTreasuryOf(tile, connected, config, domestic, effects)
      scienceIncome += stableScienceOf(tile, connected, t === board.capitals[p], config, domestic, effects)
    }
    out[p] = {
      vpTotal: vp[p].total,
      techCount: state.techs[p].length,
      hp,
      alive,
      defeated: state.defeatedEnemyCount[p],
      treasury: state.treasury[p],
      science: state.science[p],
      connected: state.connectedTiles[p].length,
      econConnected: filterEconomicConnectedTiles(state.connectedTiles[p], p, config, state.tileFirstOwner).length,
      economicFacilities,
      scienceFacilities,
      defenseFacilities,
      minDistToEnemyCapital: minDist,
      frontContacts,
      treasuryIncome,
      scienceIncome,
      slotsReached: config.treasurySlotThresholds.filter((x) => state.treasury[p] >= x).length,
      hasCombat: state.techs[p].includes("Combat"),
      hasNavigation: state.techs[p].includes("Navigation"),
      prereqOwned: SPREADABLE_TECHS.filter((t) => state.techs[p].includes(t)).length,
    }
  }
  return out
}

/** player 側の目標達成度（VP 基盤＋戦略特化ボーナス−リスク）。own と enemy は同じ関数で集計した統計。 */
function sideScore(
  own: SideStats,
  enemy: SideStats,
  profile: AiProfile,
  config: RuleConfig,
  player: PlayerId,
  remainingTurns: number,
  faction: readonly EffectSource[] = [],
): number {
  switch (profile) {
    case "balanced":
      return own.vpTotal + own.techCount * 0.5 + own.hp * 0.1
    case "aggressive": {
      const approach = Math.max(0, 6 - own.minDistToEnemyCapital)
      return (
        own.vpTotal * 0.6 +
        own.defeated * 4 +
        own.alive * 3 +
        own.hp * 0.3 +
        (own.hp - enemy.hp) * 0.2 +
        (own.alive - enemy.alive) * 2 +
        approach * 2.5 +
        (own.hasCombat ? 4 : 0) +
        own.defenseFacilities * 1.5 +
        own.frontContacts * 1.5 +
        own.techCount * 0.5
      )
    }
    case "science": {
      const medievalCost = getTechCost(config, "Medieval", player, faction)
      const required = config.medievalRequiredTechs
      const scienceRatio = medievalCost <= 0 ? 1 : Math.min(1, own.science / medievalCost)
      const prereqRatio = required <= 0 ? 1 : Math.min(1, own.prereqOwned / required)
      return (
        own.vpTotal * 0.5 +
        own.science * 0.8 +
        (scienceRatio * 0.5 + prereqRatio * 0.5) * 30 +
        own.techCount * 5 +
        own.scienceFacilities * 4 +
        remainingTurns * own.scienceIncome * 0.6 +
        own.hp * 0.05
      )
    }
    case "economic": {
      const tilesGoal = config.economicVictoryTiles
      const treasuryGoal = getEconomicVictoryTreasury(config, player, faction)
      const tileRatio = Math.min(1, own.econConnected / tilesGoal)
      const treasuryRatio = treasuryGoal <= 0 ? 1 : Math.min(1, own.treasury / treasuryGoal)
      const bothMet = own.econConnected >= tilesGoal && own.treasury >= treasuryGoal
      return (
        own.vpTotal * 0.5 +
        own.treasury * 0.5 +
        tileRatio * 20 +
        treasuryRatio * 20 +
        (bothMet ? 15 : 0) +
        own.economicFacilities * 4 +
        own.slotsReached * 2.5 +
        remainingTurns * own.treasuryIncome * 0.3 +
        own.connected * 1 -
        Math.max(0, own.alive - 4) * 1.5 +
        own.hp * 0.05
      )
    }
    case "naval": {
      const approach = Math.max(0, 6 - own.minDistToEnemyCapital)
      return (
        own.vpTotal * 0.55 +
        own.defeated * 3.5 +
        own.alive * 3 +
        own.hp * 0.3 +
        (own.hp - enemy.hp) * 0.2 +
        (own.alive - enemy.alive) * 1.8 +
        approach * 3.2 +
        (own.hasNavigation ? 8 : 0) +
        own.frontContacts * 1.5 +
        own.techCount * 0.5
      )
    }
    case "naval_hybrid": {
      const approach = Math.max(0, 6 - own.minDistToEnemyCapital)
      return (
        own.vpTotal * 0.55 +
        own.defeated * 3.5 +
        own.alive * 3 +
        own.hp * 0.3 +
        (own.hp - enemy.hp) * 0.2 +
        (own.alive - enemy.alive) * 1.8 +
        approach * 2.8 +
        (own.hasNavigation ? 8 : 0) +
        own.connected * 1.0 +
        own.frontContacts * 1.5 +
        own.techCount * 0.5
      )
    }
  }
}

// ---- 公開 API: 局面評価 ----

/**
 * A 視点の局面評価 valueForA ∈ [0, 1]。決着済みは全プロファイル共通の終局報酬。
 * 未決着は sideScore(A, profileA) − sideScore(B, profileB) を 0.5 + 0.38·tanh(diff / 25) で [0.12, 0.88] へ写す。
 * 両者 balanced のときは mcts.ts evaluateTerminalForA と完全一致する。
 *
 * 契約（M13-A01 m2）: profileA / profileB は「勢力 A / B の席のプロファイル」であり、手番には依存させない。
 * 限定情報 MCTS（ismcts.ts）は根の手番側 player について常に
 * profileA = player==="A" ? profile : opponentProfile、profileB = player==="B" ? profile : opponentProfile を渡す
 * （ロールアウト打ち切り時の手番が相手でも割り当ては変えない）。
 */
export function evaluateStateForA(state: EngineState, profileA: AiProfile = "balanced", profileB: AiProfile = "balanced"): number {
  if (state.status === "Finished" || (profileA === "balanced" && profileB === "balanced")) return balancedEvaluateForA(state)
  const stats = computeSideStats(state)
  const remainingTurns = Math.max(0, state.config.maxTurns - state.turn + 1)
  // M14: 勝利閾値の VictoryThresholdMod は仮想局面の文明・紋章から（従来盤面は空で値は不変）。
  const scoreA = sideScore(stats.A, stats.B, profileA, state.config, "A", remainingTurns, factionSources(state, "A"))
  const scoreB = sideScore(stats.B, stats.A, profileB, state.config, "B", remainingTurns, factionSources(state, "B"))
  return 0.5 + 0.38 * Math.tanh((scoreA - scoreB) / 25)
}

/** player 視点の局面評価（相手は balanced と見なす）。決着済みは A/B 反転（WinnerB が B 視点 0.95+、Draw は 0.5）。 */
export function evaluateStateForPlayer(state: EngineState, player: PlayerId, profile: AiProfile = "balanced"): number {
  return player === "A" ? evaluateStateForA(state, profile, "balanced") : 1 - evaluateStateForA(state, "balanced", profile)
}

// ---- 手の優先度（全情報・観測ベース共通の中核） ----

interface PriorityTileInfo {
  readonly terrain: Terrain
  readonly feature: LandFeature
  readonly owner: PlayerId | null
  readonly facilities: readonly FacilityType[]
  readonly ruinsExplored: boolean
}

/** 優先度計算に必要な局面の見え方。全情報（EngineState）と観測（PlayerObservation）の両方から作る。 */
interface PriorityView {
  readonly player: PlayerId
  readonly config: RuleConfig
  readonly treasury: number
  readonly science: number
  readonly techs: readonly TechId[]
  readonly ownUnitCount: number
  readonly pendingCandidates: readonly RuinsRewardOption[]
  unitPos(id: UnitId): TileId | undefined
  /** 敵首都からの距離（未到達は 0、mcts.ts と同じ既定）。 */
  enemyCapitalDist(t: TileId): number
  /** 既知マスの情報。未探索は null。 */
  tileInfo(t: TileId): PriorityTileInfo | null
  /** t に隣接する既知の敵の生存部隊の数。 */
  enemyAdjacent(t: TileId): number
  /** t が自軍の補給接続マスに隣接（または含まれる）か。 */
  touchesConnected(t: TileId): boolean
}

/** mcts.ts commandPriority と同一の balanced 優先度。 */
function balancedPriority(view: PriorityView, cmd: AiCommand): number {
  switch (cmd.kind) {
    case "UnlockTech":
      return cmd.tech === "Medieval" ? 100 : 50
    case "MeleeAttack":
      return 60
    case "RangedAttack":
      return 55
    case "BuildFacility":
      return cmd.facility === "Economic" ? 45 : cmd.facility === "Science" ? 44 : 30
    case "Recruit":
      return cmd.targetTile === undefined ? 12 : 40
    case "ChooseRuinsReward":
      return 10
    case "ChooseObjective":
      return 10
    case "AdditionalResearch":
      return 15
    case "StepMove": {
      const pos = view.unitPos(cmd.unitId)
      const before = pos === undefined ? 0 : view.enemyCapitalDist(pos)
      const after = view.enemyCapitalDist(cmd.toTile)
      return 20 + (before - after) * 5
    }
    case "EndPlayerTurn":
      return -100
  }
}

function ruinsOptionOf(view: PriorityView, choiceIndex: number): RuinsRewardOption | undefined {
  return view.pendingCandidates[choiceIndex]
}

function effectAmount(option: RuinsRewardOption | undefined, key: "treasury" | "science" | "heal"): number {
  const value = option?.effects[key]
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0
}

/** 支出後に、到達済みの行動枠閾値のうち最上位を割り込むか（黒字・行動枠維持の判定）。 */
function dropsBelowReachedThreshold(view: PriorityView, cost: number): boolean {
  const reached = view.config.treasurySlotThresholds.filter((x) => view.treasury >= x)
  if (reached.length === 0) return false
  return view.treasury - cost < reached[reached.length - 1]
}

function stepDelta(view: PriorityView, unitId: UnitId, to: TileId): number {
  const pos = view.unitPos(unitId)
  const before = pos === undefined ? 0 : view.enemyCapitalDist(pos)
  return before - view.enemyCapitalDist(to)
}

function profilePriority(view: PriorityView, cmd: AiCommand, profile: AiProfile): number {
  if (profile === "balanced") return balancedPriority(view, cmd)
  const p = view.player
  switch (profile) {
    case "aggressive":
      switch (cmd.kind) {
        case "UnlockTech":
          return cmd.tech === "Medieval" ? 100 : cmd.tech === "Combat" ? 70 : cmd.tech === "Navigation" ? 45 : 35
        case "MeleeAttack":
          return 85
        case "RangedAttack":
          return 80
        case "StepMove":
          return 20 + stepDelta(view, cmd.unitId, cmd.toTile) * 9 + (view.enemyAdjacent(cmd.toTile) > 0 ? 6 : 0)
        case "Recruit":
          return cmd.targetTile === undefined ? 8 : 55
        case "BuildFacility":
          return cmd.facility === "Defense" ? 42 : cmd.facility === "Economic" ? 30 : 12
        case "AdditionalResearch":
          return 5
        case "ChooseRuinsReward": {
          const o = ruinsOptionOf(view, cmd.choiceIndex)
          return 10 + effectAmount(o, "heal") * 3 + effectAmount(o, "treasury") * 0.5 + effectAmount(o, "science") * 0.2
        }
        case "ChooseObjective":
          return 10
        case "EndPlayerTurn":
          return -100
      }
      break
    case "science":
      switch (cmd.kind) {
        case "UnlockTech": {
          if (cmd.tech === "Medieval") return 100
          const prereq = SPREADABLE_TECHS.filter((t) => view.techs.includes(t)).length
          return prereq < view.config.medievalRequiredTechs ? 80 : 75
        }
        case "BuildFacility":
          return cmd.facility === "Science" ? 72 : cmd.facility === "Economic" ? 42 : 20
        case "AdditionalResearch":
          return 52
        case "MeleeAttack":
          return 45
        case "RangedAttack":
          return 42
        case "StepMove": {
          const info = view.tileInfo(cmd.toTile)
          const feature =
            info === null
              ? 5
              : info.feature === "Ruins" && !info.ruinsExplored
                ? 14
                : info.feature === "Resource" && info.owner !== p
                  ? 12
                  : 0
          return 20 + stepDelta(view, cmd.unitId, cmd.toTile) * 2 + feature
        }
        case "Recruit":
          return cmd.targetTile === undefined ? 10 : 24
        case "ChooseRuinsReward": {
          const o = ruinsOptionOf(view, cmd.choiceIndex)
          return 10 + effectAmount(o, "science") * 1.5 + effectAmount(o, "treasury") * 0.3
        }
        case "ChooseObjective":
          return 10
        case "EndPlayerTurn":
          return -100
      }
      break
    case "economic":
      switch (cmd.kind) {
        case "UnlockTech":
          return cmd.tech === "Medieval" ? 100 : cmd.tech === "Domestic" ? 66 : cmd.tech === "Navigation" ? 46 : 40
        case "BuildFacility": {
          const pos = view.unitPos(cmd.unitId)
          const info = pos === undefined ? null : view.tileInfo(pos)
          const cost = getFacilityCost(view.config, cmd.facility)
          const penalty = dropsBelowReachedThreshold(view, cost) ? 10 : 0
          if (cmd.facility === "Economic") return 76 + (info?.feature === "Resource" ? 6 : 0) - penalty
          return (cmd.facility === "Defense" ? 28 : 8) - penalty
        }
        case "Recruit": {
          if (cmd.targetTile === undefined) return 6
          const penalty = dropsBelowReachedThreshold(view, view.config.recruitCost) ? 10 : 0
          return (view.ownUnitCount >= 4 ? 6 : 30) - penalty
        }
        case "AdditionalResearch":
          return 2
        case "MeleeAttack":
          return 52
        case "RangedAttack":
          return 48
        case "StepMove": {
          const info = view.tileInfo(cmd.toTile)
          let bonus = 0
          if (info === null) bonus = 4
          else if (info.terrain === "Land") {
            if (info.owner === null) bonus += view.touchesConnected(cmd.toTile) ? 18 : 12
            else if (info.owner !== p) bonus += 10
            else bonus -= 4
            if (info.feature === "Resource" && info.owner !== p) bonus += 8
            if (info.feature === "Ruins" && !info.ruinsExplored) bonus += 10
          }
          return 20 + stepDelta(view, cmd.unitId, cmd.toTile) + bonus
        }
        case "ChooseRuinsReward": {
          const o = ruinsOptionOf(view, cmd.choiceIndex)
          return 10 + effectAmount(o, "treasury") * 1.5 + effectAmount(o, "science") * 0.2
        }
        case "ChooseObjective":
          return 10
        case "EndPlayerTurn":
          return -100
      }
      break
    case "naval":
      switch (cmd.kind) {
        case "UnlockTech":
          return cmd.tech === "Medieval" ? 100 : cmd.tech === "Navigation" ? 85 : 50
        case "AdditionalResearch":
          return view.techs.includes("Navigation") || view.config.seaPassable ? 6 : 36
        case "MeleeAttack":
          return 72
        case "RangedAttack":
          return 62
        case "BuildFacility":
          return cmd.facility === "Science" && !view.techs.includes("Navigation") ? 30 : 12
        case "Recruit":
          return cmd.targetTile === undefined ? 10 : 42
        case "StepMove": {
          const info = view.tileInfo(cmd.toTile)
          const seaBonus = info?.terrain === "Sea" ? 16 : 0
          return 22 + stepDelta(view, cmd.unitId, cmd.toTile) * 10 + seaBonus
        }
        case "ChooseRuinsReward": {
          const o = ruinsOptionOf(view, cmd.choiceIndex)
          return 12 + effectAmount(o, "science") * 1.4 + effectAmount(o, "treasury") * 1.0
        }
        case "ChooseObjective":
          return 10
        case "EndPlayerTurn":
          return -100
      }
      break
    case "naval_hybrid":
      switch (cmd.kind) {
        case "UnlockTech":
          return cmd.tech === "Medieval" ? 100 : cmd.tech === "Navigation" ? 85 : 50
        case "AdditionalResearch":
          return view.techs.includes("Navigation") || view.config.seaPassable ? 6 : 36
        case "MeleeAttack":
          return 72
        case "RangedAttack":
          return 62
        case "BuildFacility":
          return cmd.facility === "Science" && !view.techs.includes("Navigation") ? 30 : 12
        case "Recruit":
          return cmd.targetTile === undefined ? 10 : 42
        case "StepMove": {
          const info = view.tileInfo(cmd.toTile)
          let bonus = 0
          if (info === null) bonus = 8
          else if (info.terrain === "Sea") bonus = 16
          else if (info.terrain === "Land" && info.owner !== p) {
            bonus = info.owner === null ? 10 : 12
            if (info.feature === "Resource") bonus += 6
            if (info.feature === "Ruins" && !info.ruinsExplored) bonus += 8
          }
          return 22 + stepDelta(view, cmd.unitId, cmd.toTile) * 10 + bonus
        }
        case "ChooseRuinsReward": {
          const o = ruinsOptionOf(view, cmd.choiceIndex)
          return 12 + effectAmount(o, "science") * 1.4 + effectAmount(o, "treasury") * 1.0
        }
        case "ChooseObjective":
          return 10
        case "EndPlayerTurn":
          return -100
      }
      break
  }
  return balancedPriority(view, cmd)
}

// ---- 全情報（仮想局面）用 ----

function viewFromState(state: EngineState): PriorityView {
  const p = state.activePlayer
  const dist = boardCapitalDistances(state.board)[otherPlayer(p)]
  const enemyPos = new Set<TileId>()
  let ownUnitCount = 0
  for (const unit of Object.values(state.units)) {
    if (unit.hp <= 0) continue
    if (unit.owner === p) ownUnitCount += 1
    else enemyPos.add(unit.pos)
  }
  const connected = new Set(state.connectedTiles[p])
  const graph = state.board.graph
  return {
    player: p,
    config: state.config,
    treasury: state.treasury[p],
    science: state.science[p],
    techs: state.techs[p],
    ownUnitCount,
    pendingCandidates: state.pendingRuinsChoices[0]?.candidates ?? [],
    unitPos: (id) => state.units[id]?.pos,
    enemyCapitalDist: (t) => dist.get(t) ?? 0,
    tileInfo: (t) => {
      const tile = state.tiles[t]
      if (tile === undefined) return null
      return { terrain: tile.terrain, feature: tile.feature, owner: tile.owner, facilities: tile.facilities, ruinsExplored: tile.ruinsExplored }
    },
    enemyAdjacent: (t) => graph.neighbors(t).filter((n) => enemyPos.has(n)).length,
    touchesConnected: (t) => connected.has(t) || graph.neighbors(t).some((n) => connected.has(n)),
  }
}

/**
 * 仮想局面（全情報）でのプロファイル別の手の優先度（大きいほど先に試す）。手番側は state.activePlayer。
 * profile = "balanced" は mcts.ts commandPriority と完全一致。
 */
export function profileCommandPriority(state: EngineState, cmd: AiCommand, profile: AiProfile = "balanced"): number {
  return profilePriority(viewFromState(state), cmd, profile)
}

// ---- 観測ベース（限定情報）用 ----

/** 観測ベースの優先度の入力（AiDecisionContext・SanitizedAiDecisionContext のどちらも満たす）。EngineState は受け取らない。 */
export interface ObservationPriorityInput {
  readonly player: PlayerId
  readonly observation: PlayerObservation
  readonly ownUnits: Readonly<Record<UnitId, AiOwnUnitDetail>>
  readonly topology: AiBoardTopology
  readonly config: RuleConfig
}

function viewFromObservation(input: ObservationPriorityInput): PriorityView {
  const p = input.player
  const obs = input.observation
  const dist = topologyCapitalDistances(input.topology)[otherPlayer(p)]
  const nb = (t: TileId): readonly TileId[] => input.topology.neighborsByTile[t] ?? []
  const enemyPos = new Set<TileId>()
  for (const unit of Object.values(obs.units)) if (unit.owner !== p && unit.hp > 0) enemyPos.add(unit.pos)
  const economy = obs.economy[p]
  const connected = new Set<TileId>(economy.connectedTiles)
  return {
    player: p,
    config: input.config,
    treasury: economy.treasury ?? 0,
    science: economy.science ?? 0,
    techs: obs.techs[p],
    ownUnitCount: Object.keys(input.ownUnits).length,
    pendingCandidates: obs.pendingRuinsChoice?.candidates ?? [],
    unitPos: (id) => input.ownUnits[id]?.pos,
    enemyCapitalDist: (t) => dist.get(t) ?? 0,
    tileInfo: (t) => {
      const tile = obs.tiles[t]
      if (tile === undefined || tile.visibility === "Unexplored" || tile.terrain === null || tile.feature === null) return null
      return {
        terrain: tile.terrain,
        feature: tile.feature,
        owner: tile.snapshot?.owner ?? null,
        facilities: tile.snapshot?.facilities ?? [],
        ruinsExplored: tile.snapshot?.ruinsExplored ?? false,
      }
    },
    enemyAdjacent: (t) => nb(t).filter((n) => enemyPos.has(n)).length,
    touchesConnected: (t) => connected.has(t) || nb(t).some((n) => connected.has(n)),
  }
}

/**
 * 観測ベースのプロファイル別優先度（手番側 input.player の観測・自軍詳細・公開トポロジーだけを使い、未探索の地形・資源・霧外の敵を透視しない）。
 * profile = "balanced" は、同じ局面での mcts.ts commandPriority と同値（自軍部隊位置と公開トポロジー距離だけで決まるため）。
 */
export function observationCommandPriority(input: ObservationPriorityInput, cmd: AiCommand, profile: AiProfile = "balanced"): number {
  return profilePriority(viewFromObservation(input), cmd, profile)
}
