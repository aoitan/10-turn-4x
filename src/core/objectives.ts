// M15: お題システム（データ定義・決定論抽選・対象マス解決・達成判定・進捗計算）。
// 乱数は rng.ts の Mulberry32 だけを使う純粋モジュール。DOM・IO・時刻に依存しない。入力は書き換えない。
import type { BoardPreset } from "./map-graph.ts"
import { nextRngUint32 } from "./rng.ts"
import type { RuleConfig } from "./ruleset.ts"
import type {
  ChosenRuinsReward,
  ObjectiveCard,
  ObjectiveCondition,
  ObjectiveDefinition,
  ObjectiveId,
  ObjectiveProgress,
  ObjectiveTargetSpec,
  PlayerId,
  PlayerObjectiveState,
  TileId,
  TileState,
} from "./types.ts"
import { otherPlayer } from "./types.ts"
import { countOwnedFacilities } from "./victory.ts"

/** 仮のお題4枚（データ定義）。加算 VP は RuleConfig.objectiveVpBonus を既定とし、個別上書きも可能。 */
export const DEFAULT_OBJECTIVE_POOL: readonly ObjectiveDefinition[] = Object.freeze([
  Object.freeze({
    id: "defeat",
    title: "撃破",
    summary: "敵部隊を2体以上撃破する",
    timing: "once",
    condition: Object.freeze({ kind: "defeatEnemies", count: 2 }),
  }),
  Object.freeze({
    id: "reach",
    title: "到達",
    summary: "自首都から指定マスまで補給接続する",
    timing: "once",
    condition: Object.freeze({
      kind: "connectTargetTile",
      target: Object.freeze({
        kind: "playerTiles",
        tiles: Object.freeze({ A: 18, B: 17 }),
        fallback: "enemyFrontLandmark",
      }),
    }),
  }),
  Object.freeze({
    id: "capture",
    title: "奪取",
    summary: "決着時に敵首都または指定マスを領有する",
    timing: "atGameEnd",
    condition: Object.freeze({
      kind: "holdCapitalOrTargetTile",
      target: Object.freeze({
        kind: "playerTiles",
        tiles: Object.freeze({ A: 24, B: 11 }),
        fallback: "enemyResourceOrFront",
      }),
    }),
  }),
  Object.freeze({
    id: "elite_few",
    title: "少数精鋭",
    summary: "決着時に自領6マス以下かつ施設3基以上（自首都保有）",
    timing: "atGameEnd",
    condition: Object.freeze({
      kind: "compactEmpire",
      maxOwnedLandTiles: 6,
      minFacilities: 3,
      requireOwnCapital: true,
    }),
  }),
])

/** 初期の空のお題状態。 */
export const EMPTY_PLAYER_OBJECTIVE_STATE: PlayerObjectiveState = Object.freeze({
  drawn: false,
  chosen: null,
  discarded: null,
  completed: false,
  completedTurn: null,
  vpBonusAwarded: 0,
})

export function createInitialObjectivesState(): Readonly<Record<PlayerId, PlayerObjectiveState>> {
  return Object.freeze({
    A: EMPTY_PLAYER_OBJECTIVE_STATE,
    B: EMPTY_PLAYER_OBJECTIVE_STATE,
  })
}

/** 現在有効なお題プールを返す（将来 Ruleset / 設定上書きへ差し替えやすい入口）。 */
export function getObjectivePool(
  _config?: Pick<RuleConfig, "objectiveVpBonus" | "objectiveCandidateCount">,
  customPool?: readonly ObjectiveDefinition[],
): readonly ObjectiveDefinition[] {
  return customPool !== undefined && customPool.length > 0 ? customPool : DEFAULT_OBJECTIVE_POOL
}

/** グラフ上の陸路 BFS 最短距離（到達不能は Infinity）。 */
function landDistancesFrom(board: BoardPreset, start: TileId): ReadonlyMap<TileId, number> {
  const dist = new Map<TileId, number>([[start, 0]])
  const queue: TileId[] = [start]
  for (let i = 0; i < queue.length; i++) {
    const cur = queue[i]
    const d = dist.get(cur) ?? 0
    for (const next of board.graph.neighbors(cur)) {
      if (dist.has(next)) continue
      if (board.graph.getTerrain(next) !== "Land") continue
      dist.set(next, d + 1)
      queue.push(next)
    }
  }
  return dist
}

/** 指定マスを盤面と勢力に応じて決定論的に解決する。6×6 では明示対称マスをそのまま返す。 */
export function resolveObjectiveTargetTile(
  board: BoardPreset,
  player: PlayerId,
  target: ObjectiveTargetSpec,
): TileId {
  const explicit = target.tiles[player]
  if (
    board.boardId === "grid6x6_hex" &&
    board.graph.hasTile(explicit) &&
    board.graph.getTerrain(explicit) === "Land"
  ) {
    return explicit
  }
  const enemy = otherPlayer(player)
  const ownCap = board.capitals[player]
  const enemyCap = board.capitals[enemy]
  const landTiles = board.graph.tileIds.filter((t) => board.graph.getTerrain(t) === "Land" && t !== ownCap)
  if (landTiles.length === 0) return enemyCap
  const distOwn = landDistancesFrom(board, ownCap)
  const distEnemy = landDistancesFrom(board, enemyCap)
  const nonCapLand = landTiles.filter((t) => t !== enemyCap)
  const candidates = nonCapLand.length > 0 ? nonCapLand : landTiles

  if (target.fallback === "enemyResourceOrFront") {
    const resources = candidates.filter((t) => board.graph.getLandFeature(t) === "Resource")
    const pool = resources.length > 0 ? resources : candidates
    return [...pool].sort((a, b) => {
      const ea = distEnemy.get(a) ?? 999
      const eb = distEnemy.get(b) ?? 999
      if (ea !== eb) return ea - eb
      const oa = distOwn.get(a) ?? 0
      const ob = distOwn.get(b) ?? 0
      if (oa !== ob) return ob - oa
      return a - b
    })[0]
  }
  // enemyFrontLandmark: 遺跡優先で敵寄りの前線マス（なければ中盤陸マス）
  const ruins = candidates.filter((t) => board.graph.getLandFeature(t) === "Ruins")
  const pool = ruins.length > 0 ? ruins : candidates
  return [...pool].sort((a, b) => {
    const ea = distEnemy.get(a) ?? 999
    const eb = distEnemy.get(b) ?? 999
    const oa = distOwn.get(a) ?? 999
    const ob = distOwn.get(b) ?? 999
    // 自首都から遠すぎず敵陣寄り（|distOwn - distEnemy| が小さく、敵に近い方）
    const scoreA = Math.abs(oa - ea) * 10 + ea
    const scoreB = Math.abs(ob - eb) * 10 + eb
    if (scoreA !== scoreB) return scoreA - scoreB
    return a - b
  })[0]
}

/** 定義1件を、勢力・盤面・設定に応じた解決済みカードへ変換する。 */
export function instantiateObjectiveCard(
  def: ObjectiveDefinition,
  board: BoardPreset,
  player: PlayerId,
  config: Pick<RuleConfig, "objectiveVpBonus">,
): ObjectiveCard {
  const vpBonus = def.vpBonus ?? config.objectiveVpBonus
  let targetTile: TileId | null = null
  let summary = def.summary
  if (def.condition.kind === "connectTargetTile") {
    targetTile = resolveObjectiveTargetTile(board, player, def.condition.target)
    summary = `自首都からマス${targetTile}まで補給接続する`
  } else if (def.condition.kind === "holdCapitalOrTargetTile") {
    targetTile = resolveObjectiveTargetTile(board, player, def.condition.target)
    const enemyCap = board.capitals[otherPlayer(player)]
    summary = `決着時に敵首都(${enemyCap})またはマス${targetTile}を領有する`
  }
  return Object.freeze({
    id: def.id,
    title: def.title,
    summary,
    timing: def.timing,
    condition: def.condition,
    targetTile,
    vpBonus,
  })
}

/**
 * プレイヤー独立抽選: プールから count 枚を重複なしで引き、勢力向けの解決済みカード列を返す。
 * pool.length <= count なら乱数を消費しない。pool.length > count なら Mulberry32 をちょうど count 回進める。
 */
export function drawObjectiveCandidates(
  pool: readonly ObjectiveDefinition[],
  count: number,
  rngState: number,
  board: BoardPreset,
  player: PlayerId,
  config: Pick<RuleConfig, "objectiveVpBonus">,
): { readonly candidates: readonly ObjectiveCard[]; readonly nextRngState: number } {
  const pickCount = Math.max(1, Math.min(count, pool.length))
  if (pool.length <= pickCount) {
    return {
      candidates: Object.freeze(pool.slice(0, pickCount).map((def) => instantiateObjectiveCard(def, board, player, config))),
      nextRngState: rngState,
    }
  }
  const remaining = [...pool]
  const picked: ObjectiveCard[] = []
  let state = rngState
  for (let i = 0; i < pickCount; i++) {
    const { value, nextState } = nextRngUint32(state)
    state = nextState
    const def = remaining.splice(value % remaining.length, 1)[0]
    picked.push(instantiateObjectiveCard(def, board, player, config))
  }
  return { candidates: Object.freeze(picked), nextRngState: state }
}

/** お題判定に必要な盤面スナップショット。 */
export interface ObjectiveEvaluationSnapshot {
  readonly tiles: Readonly<Record<TileId, TileState>>
  readonly connectedTiles: Readonly<Record<PlayerId, readonly TileId[]>>
  readonly defeatedEnemyCount: Readonly<Record<PlayerId, number>>
  readonly capitals: Readonly<Record<PlayerId, TileId>>
}

/** 勢力が領有する陸マスの総数。 */
export function countOwnedLandTiles(tiles: Readonly<Record<TileId, TileState>>, player: PlayerId): number {
  let count = 0
  for (const tile of Object.values(tiles)) {
    if (tile.terrain === "Land" && tile.owner === player) count += 1
  }
  return count
}

/** 条件の現在達成有無と進捗を純粋に評価する。 */
export function evaluateObjectiveCardProgress(
  card: ObjectiveCard,
  snapshot: ObjectiveEvaluationSnapshot,
  player: PlayerId,
): ObjectiveProgress {
  const cond: ObjectiveCondition = card.condition
  switch (cond.kind) {
    case "defeatEnemies": {
      const current = snapshot.defeatedEnemyCount[player]
      const satisfiedNow = current >= cond.count
      return Object.freeze({
        satisfiedNow,
        current,
        target: cond.count,
        detail: `撃破 ${current}/${cond.count}体`,
      })
    }
    case "connectTargetTile": {
      const targetTile = card.targetTile
      const connected = targetTile !== null && snapshot.connectedTiles[player].includes(targetTile)
      return Object.freeze({
        satisfiedNow: connected,
        current: connected ? 1 : 0,
        target: 1,
        detail: targetTile === null ? "指定マスなし" : connected ? `マス${targetTile} 接続済み` : `マス${targetTile} 未接続`,
      })
    }
    case "holdCapitalOrTargetTile": {
      const enemyCap = snapshot.capitals[otherPlayer(player)]
      const targetTile = card.targetTile
      const holdsEnemyCap = snapshot.tiles[enemyCap]?.owner === player
      const holdsTarget = targetTile !== null && snapshot.tiles[targetTile]?.owner === player
      const satisfiedNow = holdsEnemyCap || holdsTarget
      const targetLabel = targetTile !== null ? `マス${targetTile}・敵首都${enemyCap}` : `敵首都${enemyCap}`
      return Object.freeze({
        satisfiedNow,
        current: satisfiedNow ? 1 : 0,
        target: 1,
        detail: satisfiedNow ? `${targetLabel} 保有中` : `${targetLabel} 未保有`,
      })
    }
    case "compactEmpire": {
      const ownedLand = countOwnedLandTiles(snapshot.tiles, player)
      const facilities = countOwnedFacilities(snapshot.tiles, player)
      const holdsOwnCap = !cond.requireOwnCapital || snapshot.tiles[snapshot.capitals[player]]?.owner === player
      const satisfiedNow = holdsOwnCap && ownedLand <= cond.maxOwnedLandTiles && facilities >= cond.minFacilities
      return Object.freeze({
        satisfiedNow,
        current: facilities,
        target: cond.minFacilities,
        detail: `領土 ${ownedLand}/${cond.maxOwnedLandTiles}マス・施設 ${facilities}/${cond.minFacilities}基`,
      })
    }
  }
}

/** 条件を現在満たしているか。 */
export function isObjectiveConditionSatisfied(
  card: ObjectiveCard,
  snapshot: ObjectiveEvaluationSnapshot,
  player: PlayerId,
): boolean {
  return evaluateObjectiveCardProgress(card, snapshot, player).satisfiedNow
}

/** お題状態から獲得 VP 合計（勢力別）を返す。atGameEnd 評価を仮加算したい場合は snapshot を渡す。 */
export function computeObjectiveVpByPlayer(
  objectives: Readonly<Record<PlayerId, PlayerObjectiveState>> | undefined,
  snapshot?: ObjectiveEvaluationSnapshot,
): Readonly<Record<PlayerId, number>> {
  if (objectives === undefined) return Object.freeze({ A: 0, B: 0 })
  const vpOf = (p: PlayerId): number => {
    const entry = objectives[p]
    if (entry.completed) return entry.vpBonusAwarded
    if (snapshot !== undefined && entry.chosen !== null && isObjectiveConditionSatisfied(entry.chosen, snapshot, p)) {
      return entry.chosen.vpBonus
    }
    return 0
  }
  return Object.freeze({ A: vpOf("A"), B: vpOf("B") })
}


// ---- M17-D04（Issue #18）: 報酬に応じたお題 ----

const COMBAT_OBJECTIVES: readonly ObjectiveId[] = Object.freeze(["defeat", "capture"])
const ECONOMY_OBJECTIVES: readonly ObjectiveId[] = Object.freeze(["elite_few", "reach"])
const SCIENCE_OBJECTIVES: readonly ObjectiveId[] = Object.freeze(["reach", "elite_few"])

/**
 * 遺跡報酬 ID → 連動するお題 ID（データ定義）。ここにない報酬（classic_ruins_cache・ferro_* など）は連動しない。
 * 戦闘系: 部族の鼓舞・案内人、胞子の牙。経済系: 部族の商人、胞子の根。科学・均衡系: 部族の賢者・歓迎、胞子の結晶・殻・脈動。
 */
export const RUINS_REWARD_TO_OBJECTIVES: Readonly<Record<string, readonly ObjectiveId[]>> = Object.freeze({
  tribe_vanguard: COMBAT_OBJECTIVES,
  tribe_expedition: COMBAT_OBJECTIVES,
  spore_fang: COMBAT_OBJECTIVES,
  tribe_merchant: ECONOMY_OBJECTIVES,
  spore_root: ECONOMY_OBJECTIVES,
  tribe_scholars: SCIENCE_OBJECTIVES,
  tribe_balanced: SCIENCE_OBJECTIVES,
  spore_crystal: SCIENCE_OBJECTIVES,
  spore_shell: SCIENCE_OBJECTIVES,
  spore_pulse: SCIENCE_OBJECTIVES,
})

/** 戦支度が付いた報酬（報酬 ID によらず）に連動するお題。 */
export const WAR_PREP_OBJECTIVES: readonly ObjectiveId[] = COMBAT_OBJECTIVES

const NO_CHOSEN_RUINS_REWARDS: readonly ChosenRuinsReward[] = Object.freeze([])

/** 勢力の選択済み遺跡報酬（未記録・旧リプレイは空配列）。 */
export function chosenRuinsRewardsOf(
  history: Readonly<Record<PlayerId, readonly ChosenRuinsReward[]>> | undefined,
  player: PlayerId,
): readonly ChosenRuinsReward[] {
  return history?.[player] ?? NO_CHOSEN_RUINS_REWARDS
}

/** 選択済み遺跡報酬から、連動するお題 ID の集合を返す（未探索・未対応の報酬だけなら空）。 */
export function linkedObjectiveIdsOf(rewards: readonly ChosenRuinsReward[]): ReadonlySet<ObjectiveId> {
  const out = new Set<ObjectiveId>()
  for (const r of rewards) {
    for (const id of RUINS_REWARD_TO_OBJECTIVES[r.rewardId] ?? []) out.add(id)
    if (r.warPrepGranted) for (const id of WAR_PREP_OBJECTIVES) out.add(id)
  }
  return out
}

/**
 * 報酬に応じたお題の抽選（案A: 連動枠1枚保証＋自由枠。M17-D04）。
 * 連動お題がプールに1つもない（未探索・未対応の報酬だけ）、または pool.length <= count なら drawObjectiveCandidates と同じ抽選・同じ乱数消費。
 * 連動お題があるときは、1枚目を連動お題（プール順）から value % 連動数 番目で引き、2枚目以降を残りのプールから従来どおり引く。
 * 乱数消費は、プール枚数が候補数以下なら0回、それ以外はちょうど count 回。
 */
export function drawObjectiveCandidatesForRewards(
  pool: readonly ObjectiveDefinition[],
  count: number,
  rngState: number,
  board: BoardPreset,
  player: PlayerId,
  config: Pick<RuleConfig, "objectiveVpBonus">,
  linked: ReadonlySet<ObjectiveId>,
): { readonly candidates: readonly ObjectiveCard[]; readonly nextRngState: number } {
  const pickCount = Math.max(1, Math.min(count, pool.length))
  const linkedDefs = pool.filter((d) => linked.has(d.id))
  if (pool.length <= pickCount || linkedDefs.length === 0) {
    return drawObjectiveCandidates(pool, count, rngState, board, player, config)
  }
  const first = nextRngUint32(rngState)
  const firstDef = linkedDefs[first.value % linkedDefs.length]
  const remaining = pool.filter((d) => d !== firstDef)
  const picked: ObjectiveCard[] = [instantiateObjectiveCard(firstDef, board, player, config)]
  let state = first.nextState
  for (let i = 1; i < pickCount; i++) {
    const { value, nextState } = nextRngUint32(state)
    state = nextState
    const def = remaining.splice(value % remaining.length, 1)[0]
    picked.push(instantiateObjectiveCard(def, board, player, config))
  }
  return { candidates: Object.freeze(picked), nextRngState: state }
}
