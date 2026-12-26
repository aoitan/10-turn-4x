// M13-T01: 限定情報 MCTS の入力サニタイズ境界と Structured Determinization（観測と整合する仮想全状態のサンプリング）。
//
// 境界（A00 Blocker 1）:
//   - sanitizeAiDecisionContext は観測で既知（Unexplored 以外）の Resource マスの resourceVariants だけを残し、
//     未探索マスのエントリは読まずに捨てる。rngSeed は 0、useBoardDefaultResourceVariants は false に正規化する。
//   - sampleDeterminizedState は真の EngineState を受け取らない。入口で必ずサニタイズし、以後は sanitized だけを参照する。
//   - assertObservationConsistency（検証用）だけが仮想 EngineState を受け取り、観測射影との一致を項目別に検査する。
//
// 構築の要点（A00 Blocker 3・Major）:
//   - Visible はスナップショットそのもの、Explored は霧の記憶を完全保存し、現在値だけを可視性・補給と整合するよう生成する。
//   - 見えない敵部隊は unitSightTiles 外の進入可能な空きマスに置く（観測済みの補給接続を壊す配置だけ除外し、観測より広い
//     補給到達域のボトルネックも候補に含める）。補給接続は、観測より広い到達域の経路上の非視界マスを複数同時に遮断する
//     累積修復で観測値に一致させる（試行回数つき）。それでも一致しない粒子は consistent=false で返し、探索側で破棄する。
//   - RuinsRewardChoice では補給を再計算せず観測値を保留値として保持し、遺跡キューは履歴から復元する。
//   - 敵の霧は公開情報（両首都＋敵視点の現在視界）だけで初期化する。仮想の rngState は探索用 Mulberry32 の新しい値。
//
// M14-WP3（島の状態）: 入力の公開 Ruleset 射影（PublicRulesetView）・公開文明 ID・観測済みの資源スロット ID だけを使う。
//   - 既知マスの資源スロットは観測の resourceSlotId から復元し、未探索の Resource マスには公開 Ruleset の資源スロット種から一様に振る。
//   - 相手の紋章が秘匿（opponentEmblems = null）なら、公開 Ruleset の三択プールの GrantFactionEmblem から仮説を振る（真の紋章は読まない）。
//   - 仮想状態の rulesetDef は公開 Ruleset ＋決定論化した設定（revision は仮想値）。乱数の追加消費は島の状態だけ（従来盤面の系列は不変）。
//
// 乱数は探索用 Mulberry32 だけを使い、時刻・IO に依存しない。盤面プリセットは引かず、公開トポロジーから仮想盤面を組み立てる。入力は書き換えない。
import type { AiBoardTopology, AiDecisionContext, AiOwnUnitDetail } from "../core/ai.ts"
import type { CivAbilityId } from "../core/civ-abilities.ts"
import type { FactionEmblem, GrantFactionEmblemSpec } from "../core/effects.ts"
import { MAX_FACTION_EMBLEMS } from "../core/effects.ts"
import { isTileSpecPassable } from "../core/effect-sources.ts"
import { canEnterTile } from "../core/validation.ts"
import { featureSpecId, resolveDefaultArchetype } from "../core/extension-types.ts"
import type { PublicRulesetView, RulesetDefinition } from "../core/extension-types.ts"
import type { EngineState } from "../core/engine.ts"
import { buildCustomGraph } from "../core/map-graph.ts"
import type { BoardPreset } from "../core/map-graph.ts"
import { computeVisibleTiles, observedResourceSlotIdOf, projectObservation, snapshotOfTile } from "../core/observation.ts"
import type { FogPlayerMemory, FogState, PlayerObservation, TileSnapshot } from "../core/observation.ts"
import { EMPTY_PLAYER_OBJECTIVE_STATE, drawObjectiveCandidates, getObjectivePool } from "../core/objectives.ts"
import { freezeState } from "../core/resolver.ts"
import { nextRngUint32 } from "../core/rng.ts"
import { RESOURCE_VARIANTS, createRuleConfig, getEconomicVictoryTreasury } from "../core/ruleset.ts"
import type { ResourceVariant, RuleConfig } from "../core/ruleset.ts"
import { computeConnectedTiles, computeSupplyReach, recomputeAllSupply } from "../core/supply.ts"
import type {
  LandFeature,
  PendingObjectiveChoice,
  PendingRuinsChoice,
  PlayerId,
  PlayerObjectiveState,
  TechId,
  Terrain,
  TileId,
  TileState,
  TurnUnit,
  UnitId,
} from "../core/types.ts"
import { LAND_FEATURES, PLAYER_IDS, TECH_IDS, otherPlayer } from "../core/types.ts"
import { computeActionSlots } from "../core/validation.ts"
import { filterEconomicConnectedTiles } from "../core/victory.ts"

type MapGraphOf = BoardPreset["graph"]

// ---- 公開型 ----

export type MapPriorMode = "tile_distribution"

/**
 * Stage 0 の構造化履歴。GameEvent をそのまま渡すと glob seq 経由で相手非公開行動回数が漏洩するため、
 * 観測安全に射影された必要最小限の履歴のみを受け取る（Stage 1 粒子フィルタへ拡張可）。
 */
export interface ObservationHistory {
  /** 自軍が過去に試行して ImpassableTerrain で拒否された未探索タイル集合（手番内または航海未解禁中記憶）。 */
  readonly permanentlyBlockedTiles?: readonly TileId[]
  /** 自軍の今手番における最初の 1 歩移動（StepMove）を実行した部隊 ID（first_step_once 復元用）。 */
  readonly scoutFirstStepUnitId?: UnitId | null
  /** 自軍の RuinsRewardChoice 中に保持されている既知の保留遺跡キュー（同手番複数発見時用）。 */
  readonly pendingRuinsQueue?: readonly PendingRuinsChoice[]
}

/** 未探索の resourceVariants と rngSeed を完全に除去した安全な AI 決定コンテキスト。 */
export interface SanitizedAiDecisionContext {
  readonly player: PlayerId
  readonly observation: PlayerObservation
  readonly ownUnits: Readonly<Record<UnitId, AiOwnUnitDetail>>
  readonly topology: AiBoardTopology
  /** rngSeed=0, useBoardDefaultResourceVariants=false, 未探索マスの resourceVariants キー完全除去済み。 */
  readonly config: RuleConfig
  readonly blockedUnexploredTiles: readonly TileId[]
  /** M14: 公開 Ruleset 射影（島の状態のみ）。 */
  readonly ruleset?: PublicRulesetView
  /** M14: 公開文明 ID（島の状態のみ）。 */
  readonly civilizationIds?: Readonly<Record<PlayerId, string>>
  /** M16（Issue #5）: 公開装備文明能力 ID。 */
  readonly playerAbilities?: Readonly<Record<PlayerId, readonly CivAbilityId[]>>
  /** M14: 観測で既知（Unexplored 以外）の陸マスの資源スロット ID（島の状態のみ。観測の resourceSlotId の写し）。 */
  readonly knownResourceSlots?: Readonly<Record<TileId, string>>
}

export interface DeterminizeOptions {
  readonly history?: ObservationHistory
  /** 未探索マスの事前分布（Stage 0 は "tile_distribution" のみ）。 */
  readonly mapPrior?: MapPriorMode
  /** 構築の最大試行回数（既定 6、1 以上）。後半の試行ほど推測の変異を減らし、最終試行は見えない敵を置かない保守的構築。 */
  readonly maxAttempts?: number
}

export interface DeterminizeSample {
  /** 観測と整合する仮想全状態（探索内部でのみ使う）。 */
  readonly state: EngineState
  /** state.config と同じ（buildDeterminizedConfig の結果）。 */
  readonly config: RuleConfig
  readonly sampledUnexploredResourceVariants: Readonly<Record<TileId, ResourceVariant>>
  readonly sampledSeed: number
  /** サンプラーが消費した後の探索用 RNG 状態。 */
  readonly nextRngState: number
  /** 使った構築試行回数（1 以上）。 */
  readonly attempts: number
  /** 観測整合検査をすべて通過したか。false なら mismatches に理由が入る（最後の試行の結果）。 */
  readonly consistent: boolean
  readonly mismatches: readonly string[]
}

// ---- 入力サニタイズ ----

const byNumber = (a: number, b: number): number => a - b

const VALID_VARIANTS: ReadonlySet<string> = new Set(RESOURCE_VARIANTS)

/** 公開 Ruleset の資源スロット種 ID（地形・特徴・施設の規約キーを除く、UTF-16 コード単位順）。 */
function resourceSlotIdsOf(ruleset: PublicRulesetView): readonly string[] {
  // M14-A1-M4: 公開 Ruleset が定義するすべての資源スロット種（passable: false を含む）を抽選対象にする。目撃済みの敵が立つ
  // 未探索マスだけは、呼び出し側で通行可能なスロットに絞る。
  return Object.keys(ruleset.tileSpecs)
    .filter((k) => !k.startsWith("terrain:") && !k.startsWith("feature:") && !k.startsWith("facility:"))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
}

/** 公開 Ruleset の三択プールに現れる紋章（emblemId 昇順・重複除去）。 */
function emblemPoolOf(ruleset: PublicRulesetView): readonly GrantFactionEmblemSpec[] {
  const byId = new Map<string, GrantFactionEmblemSpec>()
  for (const option of ruleset.ruinsPool) {
    for (const e of option.effects) if (e.kind === "GrantFactionEmblem" && !byId.has(e.emblemId)) byId.set(e.emblemId, e)
  }
  return [...byId.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).map((id) => byId.get(id) as GrantFactionEmblemSpec)
}

/**
 * 限定情報 AI の入力を安全な形へ射影する（冪等）。観測で既知の Resource マスの資源バリエーションだけを観測の resourceSlotId から
 * 復元し、未探索マスの情報・入力設定の resourceVariants は一切読まない（M14-WP3: 入力設定は公開設定で resourceVariants を持たない）。
 * rngSeed=0、useBoardDefaultResourceVariants=false に正規化し、blockedUnexploredTiles は重複除去して昇順にコピーする。
 * 島の状態は公開 Ruleset・公開文明 ID と、既知マスの資源スロット ID（knownResourceSlots）を引き継ぐ。
 */
export function sanitizeAiDecisionContext(context: AiDecisionContext | SanitizedAiDecisionContext): SanitizedAiDecisionContext {
  const obs = context.observation
  const island = context.ruleset !== undefined
  const known: Record<TileId, ResourceVariant> = {}
  const knownSlots: Record<TileId, string> = {}
  for (const t of context.topology.tileIds) {
    const tile = obs.tiles[t]
    if (tile === undefined || tile.visibility === "Unexplored" || tile.terrain !== "Land") continue
    const slot = observedResourceSlotIdOf(tile)
    if (slot === null) continue
    if (island) knownSlots[t] = slot
    else if (tile.feature === "Resource" && VALID_VARIANTS.has(slot)) known[t] = slot as ResourceVariant
  }
  const config = createRuleConfig({
    ...context.config,
    resourceVariants: known,
    rngSeed: 0,
    useBoardDefaultResourceVariants: false,
  })
  const blocked = [...new Set(context.blockedUnexploredTiles ?? [])].sort(byNumber)
  return Object.freeze({
    player: context.player,
    observation: obs,
    ownUnits: context.ownUnits,
    topology: context.topology,
    config,
    blockedUnexploredTiles: Object.freeze(blocked),
    ...(context.ruleset !== undefined ? { ruleset: context.ruleset } : {}),
    ...(context.civilizationIds !== undefined ? { civilizationIds: { A: context.civilizationIds.A, B: context.civilizationIds.B } } : {}),
    ...(context.playerAbilities !== undefined ? { playerAbilities: { A: [...context.playerAbilities.A], B: [...context.playerAbilities.B] } } : {}),
    ...(island ? { knownResourceSlots: Object.freeze(knownSlots) } : {}),
  })
}


/**
 * 決定論化に使う RuleConfig。sanitized の既知 resourceVariants に、未探索 Resource マスへ振った値を合成する
 * （既知マスは上書きしない。RESOURCE_VARIANTS 外の値は RangeError）。rngSeed は sampledSeed（uint32 へ丸める）。
 */
export function buildDeterminizedConfig(
  sanitized: SanitizedAiDecisionContext,
  sampledUnexploredResourceVariants: Readonly<Record<TileId, ResourceVariant>>,
  sampledSeed: number,
): RuleConfig {
  const merged: Record<TileId, ResourceVariant> = { ...sanitized.config.resourceVariants }
  for (const key of Object.keys(sampledUnexploredResourceVariants)) {
    const t = Number(key) as TileId
    const variant = sampledUnexploredResourceVariants[t]
    if (typeof variant !== "string" || !VALID_VARIANTS.has(variant)) {
      throw new RangeError(`未探索マス ${key} の資源バリエーション ${String(variant)} は RESOURCE_VARIANTS にない`)
    }
    if (sanitized.observation.tiles[t]?.visibility !== "Unexplored") continue
    merged[t] = variant
  }
  return createRuleConfig({
    ...sanitized.config,
    resourceVariants: merged,
    rngSeed: sampledSeed >>> 0,
    useBoardDefaultResourceVariants: false,
  })
}

// ---- 探索用 RNG ----

interface Rng {
  state: number
}

function nextU32(rng: Rng): number {
  const draw = nextRngUint32(rng.state)
  rng.state = draw.nextState
  return draw.value
}

function nextFloat(rng: Rng): number {
  return nextU32(rng) / 4294967296
}

function randInt(rng: Rng, n: number): number {
  return n <= 0 ? 0 : nextU32(rng) % n
}

// ---- 補助 ----

function unitIndex(id: UnitId): number {
  const n = Number.parseInt(id.slice(1), 10)
  return Number.isFinite(n) ? n : -1
}

function sortIds(ids: Iterable<UnitId>): UnitId[] {
  return [...ids].sort((x, y) => unitIndex(x) - unitIndex(y) || (x < y ? -1 : x > y ? 1 : 0))
}

function sameNumberSet(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false
  const sa = [...a].sort(byNumber)
  const sb = [...b].sort(byNumber)
  return sa.every((v, i) => v === sb[i])
}

/** キー順を固定した JSON（深い比較とエラー表示用）。 */
function stableJson(value: unknown): string {
  if (value === undefined) return "undefined"
  if (value === null || typeof value !== "object") return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`
  const rec = value as Record<string, unknown>
  const keys = Object.keys(rec)
    .filter((k) => rec[k] !== undefined)
    .sort()
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableJson(rec[k])}`).join(",")}}`
}

function topologyDistances(topology: AiBoardTopology, start: TileId): ReadonlyMap<TileId, number> {
  const dist = new Map<TileId, number>([[start, 0]])
  const queue: TileId[] = [start]
  for (let head = 0; head < queue.length; head++) {
    const t = queue[head]
    for (const n of topology.neighborsByTile[t] ?? []) {
      if (dist.has(n)) continue
      dist.set(n, (dist.get(t) ?? 0) + 1)
      queue.push(n)
    }
  }
  return dist
}

function cloneSnapshotTile(t: TileId, terrain: Terrain, feature: LandFeature, snap: TileSnapshot): TileState {
  return {
    id: t,
    terrain,
    owner: snap.owner,
    traffic: snap.traffic,
    hasRoad: snap.hasRoad,
    harvestedThisTurn: snap.harvestedThisTurn,
    feature,
    ruinsExplored: snap.ruinsExplored,
    facilities: [...snap.facilities],
  }
}

function deadUnit(id: UnitId, owner: PlayerId, config: RuleConfig): TurnUnit {
  return {
    id,
    owner,
    pos: config.offBoardTileId,
    hp: 0,
    mp: 0,
    actedThisTurn: false,
    hasMovedThisTurn: false,
    visitedThisTurn: [],
    stationedAtTurnStart: config.offBoardTileId,
    newlyRecruited: false,
  }
}

/** 相手側の部隊（観測できない手番中の項目は、手番外なら restUnit、手番中なら startUnit 相当）。 */
function enemyUnit(id: UnitId, owner: PlayerId, pos: TileId, hp: number, newlyRecruited: boolean, active: boolean, config: RuleConfig): TurnUnit {
  return {
    id,
    owner,
    pos,
    hp,
    mp: active && !newlyRecruited ? config.moveLimit : 0,
    actedThisTurn: false,
    hasMovedThisTurn: false,
    visitedThisTurn: active && !newlyRecruited ? [pos] : [],
    stationedAtTurnStart: pos,
    newlyRecruited,
  }
}

/** 相手に領有された（または相手部隊が居座る）陸マスの現在値。防衛施設は破壊、遺跡は相手が探索済みとみなす。 */
function capturedBy(tile: TileState, owner: PlayerId): TileState {
  if (tile.owner === owner) return tile
  return {
    ...tile,
    owner,
    facilities: tile.owner !== null ? tile.facilities.filter((f) => f !== "Defense") : tile.facilities,
    ruinsExplored: tile.feature === "Ruins" ? true : tile.ruinsExplored,
  }
}

const LAND_FEATURE_PRIOR: readonly (readonly [LandFeature, number])[] = [
  ["Plain", 0.5],
  ["Forest", 0.18],
  ["Hill", 0.14],
  ["Resource", 0.1],
  ["Ruins", 0.08],
]

function sampleLandFeature(rng: Rng): LandFeature {
  const r = nextFloat(rng)
  let acc = 0
  for (const [feature, w] of LAND_FEATURE_PRIOR) {
    acc += w
    if (r < acc) return feature
  }
  return "Plain"
}

/** 構築の変異レベル: 2 = 全推測、1 = 所有の推測変異なし、0 = 見えない敵も置かない保守的構築。 */
function levelFor(attempt: number, maxAttempts: number): 0 | 1 | 2 {
  if (attempt === 0) return maxAttempts === 1 ? 0 : 2
  if (attempt === maxAttempts - 1) return 0
  if (attempt === maxAttempts - 2) return 1
  return 2
}

// ---- 決定論化 ----

interface BuiltCandidate {
  readonly state: EngineState
  readonly config: RuleConfig
  readonly sampledVariants: Readonly<Record<TileId, ResourceVariant>>
  readonly sampledSeed: number
}

function buildCandidate(s: SanitizedAiDecisionContext, rng: Rng, history: ObservationHistory | undefined, level: 0 | 1 | 2): BuiltCandidate {
  const obs = s.observation
  const p = s.player
  const q = otherPlayer(p)
  const topo = s.topology
  const tileIds = [...topo.tileIds].sort(byNumber)
  const count = tileIds.length
  tileIds.forEach((t, i) => {
    if (t !== i) throw new RangeError(`公開トポロジーのタイル ID は 0..${count - 1} の連番でなければならない: ${t}`)
  })
  const isPublic = !obs.fogEnabled || obs.status === "Finished"
  const visible = new Set(obs.visibleTiles)
  const sight = new Set(obs.unitSightTiles)
  const canSea = (who: PlayerId): boolean => s.config.seaPassable || obs.techs[who].includes("Navigation")
  const blocked = new Set<TileId>([...s.blockedUnexploredTiles, ...(history?.permanentlyBlockedTiles ?? [])])
  const capitals = { A: topo.capitals.A, B: topo.capitals.B }
  const distFromCapital = { A: topologyDistances(topo, capitals.A), B: topologyDistances(topo, capitals.B) }
  const qActive = obs.activePlayer === q && obs.status === "Playing"

  const knownEnemies = sortIds(Object.keys(obs.units))
    .map((id) => obs.units[id])
    .filter((u) => u.owner === q && u.hp > 0)
  const knownEnemyAt = new Map<TileId, (typeof knownEnemies)[number]>(knownEnemies.map((u) => [u.pos, u]))

  // 1. 地形・特徴（既知は観測値、未探索は事前分布。ブロック記憶は通行不能、目撃済みの敵の位置はその敵が入れる地形）。
  const ruleset = s.ruleset
  const slotIds = ruleset === undefined ? [] : resourceSlotIdsOf(ruleset)
  const passableSlotIds = slotIds.filter((k) => ruleset?.tileSpecs[k].passable !== false)
  const featurePassable = (f: LandFeature): boolean => ruleset?.tileSpecs[featureSpecId(f)]?.passable !== false
  // 公開 Ruleset 上で部隊が立てる陸の特徴（資源は通行可能なスロットがあるときだけ）。目撃済みの敵が立つ未探索マスの候補（M14-A1-M4）。
  const enemyCanStandOn = (f: LandFeature): boolean =>
    featurePassable(f) && (f !== "Resource" || ruleset === undefined || passableSlotIds.length > 0)
  const passableLandFeatures: readonly LandFeature[] = LAND_FEATURES.filter(enemyCanStandOn)
  const standableFeatureFor = (r: Rng): LandFeature => {
    if (passableLandFeatures.includes("Plain")) return "Plain"
    if (passableLandFeatures.length === 0) return "Plain"
    return passableLandFeatures.length === 1 ? passableLandFeatures[0] : passableLandFeatures[randInt(r, passableLandFeatures.length)]
  }
  const terrain: Terrain[] = new Array<Terrain>(count)
  const features: LandFeature[] = new Array<LandFeature>(count)
  const unexplored = new Set<TileId>()
  for (const t of tileIds) {
    const ot = obs.tiles[t]
    if (ot !== undefined && ot.visibility !== "Unexplored" && ot.terrain !== null) {
      terrain[t] = ot.terrain
      features[t] = ot.terrain === "Land" ? (ot.feature ?? "Plain") : "Plain"
      continue
    }
    unexplored.add(t)
    const enemy = knownEnemyAt.get(t)
    let tr: Terrain
    if (enemy !== undefined) {
      tr = canSea(q) && !canSea(p) && blocked.has(t) ? "Sea" : canSea(q) && nextFloat(rng) < 0.1 ? "Sea" : "Land"
      // M14-A1-M4: 公開ルール上、立てる陸の特徴が1つもなければ、敵が航海できるときは海に置く。
      if (passableLandFeatures.length === 0 && canSea(q)) tr = "Sea"
    } else if (blocked.has(t)) {
      tr = canSea(p) ? "Mountain" : nextFloat(rng) < 0.5 ? "Mountain" : "Sea"
    } else {
      const r = nextFloat(rng)
      tr = r < 0.82 ? "Land" : r < 0.92 ? "Sea" : "Mountain"
    }
    terrain[t] = tr
    const sampled = tr === "Land" ? sampleLandFeature(rng) : "Plain"
    // M14-A1-M4: 目撃済みの生存敵部隊が立つ未探索マスだけは、通行可能な特徴（資源なら通行可能なスロットが公開 Ruleset にある
    // もの）に制約する。敵の存在が見えていない未探索の陸には、公開ルール上ありうる passable: false の特徴も振る（乱数の消費は変えない）。
    // Plain が通行不能な規則では、Plain 固定ではなく公開 Ruleset 上の通行可能な陸特徴から選ぶ（Plain が通行可能な従来の規則・
    // 現行4島では従来どおり Plain で、乱数の消費も変えない）。
    features[t] = enemy !== undefined && tr === "Land" && !enemyCanStandOn(sampled) ? standableFeatureFor(rng) : sampled
  }

  // 未探索の資源マスにだけ、既知の資源にバリエーションがある規則のときバリエーションを振る。
  const useVariants = Object.keys(s.config.resourceVariants).length > 0
  const sampledVariants: Record<TileId, ResourceVariant> = {}
  if (useVariants) {
    for (const t of unexplored) {
      if (features[t] === "Resource") sampledVariants[t] = RESOURCE_VARIANTS[randInt(rng, RESOURCE_VARIANTS.length)]
    }
  }
  // 島: 既知マスは観測の資源スロット、未探索の Resource マスは公開 Ruleset の資源スロット種（passable: false を含む）から一様に振る。
  // 目撃済みの敵が立つ未探索マスだけは通行可能なスロットから振る（M14-A1-M4）。
  const resourceSlots: Record<TileId, string | null> = {}
  if (ruleset !== undefined) {
    for (const t of tileIds) {
      const knownSlot = s.knownResourceSlots?.[t]
      const pool = knownEnemyAt.has(t) ? passableSlotIds : slotIds
      if (!unexplored.has(t)) resourceSlots[t] = terrain[t] === "Land" ? (knownSlot ?? null) : null
      else resourceSlots[t] = terrain[t] === "Land" && features[t] === "Resource" && pool.length > 0 ? pool[randInt(rng, pool.length)] : null
    }
  }
  // サンプル済みの盤面に対するコアと同じ進入判定（海は航海・seaPassable、陸はタイル種の passable。M14-A1-M4）。
  const specCtx = ruleset === undefined ? undefined : { config: s.config, rulesetDef: ruleset }
  const canOccupy = (t: TileId, who: PlayerId): boolean => {
    if (terrain[t] === "Sea") return canSea(who)
    if (terrain[t] !== "Land") return false
    return specCtx === undefined ||
      isTileSpecPassable({ id: t, terrain: terrain[t], feature: features[t], resourceSlotId: resourceSlots[t] ?? null }, specCtx)
  }
  const sampledSeed = nextU32(rng)
  const config = buildDeterminizedConfig(s, sampledVariants, sampledSeed)

  const edges: [TileId, TileId][] = []
  for (const t of tileIds) for (const n of topo.neighborsByTile[t] ?? []) if (t < n) edges.push([t, n])
  const graph: MapGraphOf = buildCustomGraph({ terrain, edges, landFeatures: features })
  const board: BoardPreset = Object.freeze({
    boardId: topo.boardId,
    label: "determinized",
    graph,
    capitals: Object.freeze({ A: capitals.A, B: capitals.B }),
    initialOwners: new Map<TileId, PlayerId | null>(tileIds.map((t) => [t, t === capitals.A ? "A" : t === capitals.B ? "B" : null])),
    initialUnits: Object.freeze({ A0: capitals.A, A1: capitals.A, B0: capitals.B, B1: capitals.B }),
    mirrorMap: null,
  })

  // 2. マスの現在値。
  const tiles: Record<TileId, TileState> = {}
  for (const t of tileIds) {
    const ot = obs.tiles[t]
    const snap = ot?.snapshot ?? null
    if (visible.has(t) && snap !== null) {
      tiles[t] = cloneSnapshotTile(t, terrain[t], features[t], snap)
    } else if (ot !== undefined && ot.visibility === "Explored" && snap !== null) {
      // 霧の記憶は fog に完全保存する。現在値では、視界外の自領はありえない（自領の陸は必ず視界内）ので相手領にする。
      let tile = cloneSnapshotTile(t, terrain[t], features[t], snap)
      if (tile.owner === p) tile = terrain[t] === "Land" ? capturedBy(tile, q) : { ...tile, owner: null }
      tiles[t] = tile
    } else {
      tiles[t] = {
        id: t,
        terrain: terrain[t],
        owner: null,
        traffic: 0,
        hasRoad: false,
        harvestedThisTurn: false,
        feature: features[t],
        ruinsExplored: false,
        facilities: [],
      }
    }
    if (ruleset !== undefined) tiles[t] = { ...tiles[t], resourceSlotId: resourceSlots[t] ?? null }
  }

  // 3. 部隊。
  const units: Record<UnitId, TurnUnit> = {}
  for (const id of sortIds(Object.keys(s.ownUnits))) {
    const d = s.ownUnits[id]
    units[id] = {
      id,
      owner: p,
      pos: d.pos,
      hp: d.hp,
      mp: d.mp,
      actedThisTurn: d.actedThisTurn,
      hasMovedThisTurn: d.hasMovedThisTurn,
      visitedThisTurn: [...d.visitedThisTurn],
      stationedAtTurnStart: d.stationedAtTurnStart,
      newlyRecruited: d.newlyRecruited,
      ...((d.warPrepBonus ?? 0) > 0 ? { warPrepBonus: d.warPrepBonus } : {}),
    }
  }
  const nearCapitalQ = (t: TileId): boolean => (distFromCapital[q].get(t) ?? 99) <= 1
  for (const u of knownEnemies) {
    const flag = u.newlyRecruited ?? (nearCapitalQ(u.pos) && nextFloat(rng) < 0.15)
    units[u.id] = enemyUnit(u.id, q, u.pos, u.hp, flag, qActive, config)
    // 相手手番末の領有確定で、相手部隊が居座る視界外の陸マスは相手領。
    if (!visible.has(u.pos) && terrain[u.pos] === "Land" && !qActive) tiles[u.pos] = capturedBy(tiles[u.pos], q)
  }

  // 部隊 ID の整合: 自軍の消滅数 = 相手の撃破数、相手の消滅数 = 自軍の撃破数。
  const ownIdx = Object.keys(s.ownUnits).map(unitIndex)
  const nextSeqP = Math.max(2, ...ownIdx.map((i) => i + 1), ownIdx.length + obs.defeatedEnemyCount[q])
  for (let i = 0; i < nextSeqP; i++) {
    const id = `${p}${i}`
    if (units[id] === undefined) units[id] = deadUnit(id, p, config)
  }
  const knownIdx = new Set(knownEnemies.map((u) => unitIndex(u.id)))
  const defeatedByP = obs.defeatedEnemyCount[p]
  const lowerSeqQ = Math.max(2, ...[...knownIdx].map((i) => i + 1), knownEnemies.length + defeatedByP)
  let nextSeqQ = lowerSeqQ
  let hiddenCount = 0
  if (!isPublic && level > 0) {
    const completedQTurns = Math.max(0, obs.turn - 1 + (q === "A" && obs.activePlayer === "B" ? 1 : 0))
    let recruits = 0
    for (let i = 0; i < completedQTurns; i++) if (nextFloat(rng) < 0.3) recruits++
    nextSeqQ = Math.max(lowerSeqQ, 2 + recruits)
    hiddenCount = Math.max(0, nextSeqQ - knownEnemies.length - defeatedByP)
  }

  // 4. 自軍の補給到達域（既知の敵だけで計算）。所有の推測変異はこの外にだけ置き、観測済みの接続を壊さない。
  const occupied = (): Set<TileId> => {
    const set = new Set<TileId>()
    for (const u of Object.values(units)) if (u.hp > 0) set.add(u.pos)
    return set
  }
  const enemyPositions = (): Set<TileId> => {
    const set = new Set<TileId>()
    for (const u of Object.values(units)) if (u.hp > 0 && u.owner === q) set.add(u.pos)
    return set
  }
  const protectedReach = new Set(computeSupplyReach(graph, tiles, enemyPositions(), capitals[p], p))

  if (!isPublic && level >= 2) {
    const occ = occupied()
    for (const t of tileIds) {
      if (visible.has(t) || protectedReach.has(t) || occ.has(t) || terrain[t] !== "Land" || tiles[t].owner !== null) continue
      // 通行不能なマスは部隊が入れず領有されないので、相手領と推測しない（M14-A1-M4）。
      if (!canOccupy(t, q)) continue
      const d = distFromCapital[q].get(t) ?? 99
      const prob = unexplored.has(t) ? (d <= 1 ? 0.6 : d <= 2 ? 0.35 : 0.08) : 0.12
      if (nextFloat(rng) < prob) tiles[t] = capturedBy(tiles[t], q)
    }
  }

  // 5. 見えない敵部隊。
  const unseenIdx: number[] = []
  for (let i = 0; i < nextSeqQ; i++) if (!knownIdx.has(i)) unseenIdx.push(i)
  if (hiddenCount > 0) {
    const occ = occupied()
    // B2: 到達域の中も候補にする。観測済みの接続（expectedConnected）を 1 体で壊す配置だけ除き、
    // 観測より広い到達域の経路上（補給の遮断点になりうる非視界マス）は重みを上げる。
    const expectedConnected = new Set(obs.economy[p].connectedTiles)
    const enforceSupply = obs.phase !== "RuinsRewardChoice" && obs.status === "Playing"
    const keepsExpected = (t: TileId): boolean => {
      if (!enforceSupply || !protectedReach.has(t)) return true
      const probeTiles = terrain[t] === "Land" && !qActive ? { ...tiles, [t]: capturedBy(tiles[t], q) } : tiles
      const probeUnits = { ...units, __probe__: { owner: q, pos: t, hp: 1 } }
      const conn = new Set(computeConnectedTiles(graph, probeTiles, probeUnits, capitals[p], p))
      for (const e of expectedConnected) if (!conn.has(e)) return false
      return true
    }
    const candidates = tileIds.filter(
      (t) => !sight.has(t) && !occ.has(t) && canOccupy(t, q) && keepsExpected(t),
    )
    const extraReach = (t: TileId): boolean => enforceSupply && protectedReach.has(t) && !expectedConnected.has(t)
    const weightOf = (t: TileId): number =>
      ((tiles[t].owner === q ? 3 : 1) * (extraReach(t) ? 2 : 1)) / (1 + 0.5 * (distFromCapital[q].get(t) ?? count))
    const pool = [...candidates]
    let placed = 0
    for (const i of unseenIdx) {
      if (placed >= hiddenCount || pool.length === 0) break
      let total = 0
      for (const t of pool) total += weightOf(t)
      let r = nextFloat(rng) * total
      let pick = pool.length - 1
      for (let k = 0; k < pool.length; k++) {
        r -= weightOf(pool[k])
        if (r < 0) {
          pick = k
          break
        }
      }
      const pos = pool.splice(pick, 1)[0]
      const id = `${q}${i}`
      const flag = nearCapitalQ(pos) && nextFloat(rng) < 0.1
      units[id] = enemyUnit(id, q, pos, config.initialHp, flag, qActive, config)
      if (terrain[pos] === "Land" && !qActive) tiles[pos] = capturedBy(tiles[pos], q)
      placed++
    }
  }
  for (const i of unseenIdx) {
    const id = `${q}${i}`
    if (units[id] === undefined) units[id] = deadUnit(id, q, config)
  }

  // 6. 補給の連立（通常手番のみ。遺跡選択中は観測値を保留値として保持する）。
  const inRuinsChoice = obs.phase === "RuinsRewardChoice"
  if (!inRuinsChoice && obs.status === "Playing") {
    repairSupply(graph, tiles, units, capitals[p], p, q, new Set(obs.economy[p].connectedTiles), visible, config, enemyPositions)
  }
  const supply = recomputeAllSupply(graph, tiles, units, capitals)
  const ecoQ = obs.economy[q]
  const connectedTiles = { A: [...supply.A], B: [...supply.B] } as Record<PlayerId, readonly TileId[]>
  if (inRuinsChoice || obs.status !== "Playing") {
    connectedTiles[p] = [...obs.economy[p].connectedTiles]
    if (ecoQ.shown) connectedTiles[q] = [...ecoQ.connectedTiles]
  }

  // 7. 経済。
  const ecoP = obs.economy[p]
  const treasury = { [p]: ecoP.treasury ?? 0, [q]: 0 } as Record<PlayerId, number>
  const science = { [p]: ecoP.science ?? 0, [q]: 0 } as Record<PlayerId, number>
  const exploredRuinsCount = { [p]: ecoP.exploredRuinsCount ?? 0, [q]: 0 } as Record<PlayerId, number>
  if (ecoQ.shown) {
    treasury[q] = ecoQ.treasury
    science[q] = ecoQ.science
    exploredRuinsCount[q] = ecoQ.exploredRuinsCount
  } else {
    treasury[q] = Math.max(0, Math.round(treasury[p] * (0.6 + 0.8 * nextFloat(rng))))
    science[q] = Math.max(0, Math.round(science[p] * (0.6 + 0.8 * nextFloat(rng))))
    exploredRuinsCount[q] = tileIds.filter((t) => tiles[t].owner === q && tiles[t].feature === "Ruins" && tiles[t].ruinsExplored).length
  }

  // 8. 初回領有（economicExcludeCapturedTiles）。非公開の来歴は観測から一意に決まらないので、以下は観測（各席の
  //    economicConnectedCounts）と整合する仮説の 1 つにすぎない:
  //    - 首都の初回領有者は常にその首都の持ち主（初期配置）。
  //    - 個数が観測されている席の接続自領は、首都 → 自首都に近く相手首都から遠いマスの順に観測個数ぶんを自力開拓、残りを相手由来（占領地）とする。
  //    - それ以外（個数非公開の席の接続自領・飛び地）は、相手首都の方が近いマスを相手由来、そうでなければ現所有者の自力開拓とする。
  let tileFirstOwner: Record<TileId, PlayerId> | undefined
  if (config.economicExcludeCapturedTiles) {
    const record: Record<TileId, PlayerId> = {}
    const distOf = (who: PlayerId, t: TileId): number => distFromCapital[who].get(t) ?? count
    const originOf = (owner: PlayerId, t: TileId): PlayerId => {
      if (t === capitals.A) return "A"
      if (t === capitals.B) return "B"
      return distOf(otherPlayer(owner), t) < distOf(owner, t) ? otherPlayer(owner) : owner
    }
    for (const t of tileIds) {
      const owner = tiles[t].owner
      if (owner !== null) record[t] = originOf(owner, t)
    }
    for (const who of PLAYER_IDS) {
      const k = obs.economicConnectedCounts[who]
      if (k === null) continue
      const other = otherPlayer(who)
      const conn = [...connectedTiles[who]].sort(
        (a, b) =>
          (a === capitals[who] ? -1 : 0) - (b === capitals[who] ? -1 : 0) ||
          distOf(who, a) - distOf(other, a) - (distOf(who, b) - distOf(other, b)) ||
          distOf(who, a) - distOf(who, b) ||
          a - b,
      )
      conn.forEach((t, i) => {
        record[t] = t === capitals.A ? "A" : t === capitals.B ? "B" : i < k ? who : other
      })
    }
    tileFirstOwner = record
  }

  // 9. first_step_once の偵察部隊。履歴（null を含む）が渡されたらそれを厳密に使う（整合しなければ粒子は不整合）。
  //    未指定なら移動済み部隊→null の順に視界一致する仮説を 1 つ選ぶ（後続手の視界は真と食い違いうる）。
  let scoutFirstStepUnitId: UnitId | null = null
  const statusForVision = obs.status
  if (obs.activePlayer === p && config.playerScoutVisionMode[p] === "first_step_once") {
    const fromHistory = history?.scoutFirstStepUnitId
    if (fromHistory !== undefined) {
      scoutFirstStepUnitId = fromHistory
    } else {
      const matches = (cand: UnitId | null): boolean =>
        sameNumberSet(computeVisibleTiles(board, tiles, units, statusForVision, config, p, cand), obs.visibleTiles)
      const movers = sortIds(Object.keys(s.ownUnits)).filter((id) => s.ownUnits[id].hasMovedThisTurn)
      scoutFirstStepUnitId = [...movers, null].find((c) => matches(c)) ?? null
    }
  }

  // 10. roundEndLockedEconA（B 視点で秘匿なら、仮想の A の状態が A 手番末に達成していたかの仮説で決める）。
  let roundEndLockedEconA: boolean | undefined
  const lockRule = config.roundEndVictory && config.roundEndEconomicLockIn
  if (obs.roundEndLockedEconA === true) roundEndLockedEconA = true
  else if (obs.roundEndLockedEconA === false) roundEndLockedEconA = lockRule && obs.activePlayer === "B" ? false : undefined
  else if (lockRule && obs.activePlayer === "B" && obs.status === "Playing") {
    const econA = filterEconomicConnectedTiles(connectedTiles.A, "A", config, tileFirstOwner).length
    roundEndLockedEconA = econA >= config.economicVictoryTiles && treasury.A >= getEconomicVictoryTreasury(config, "A")
  }

  // 11. 遺跡キュー（履歴の先頭が観測の先頭と一致するときだけ履歴を使う）。
  let pendingRuinsChoices: readonly PendingRuinsChoice[] = []
  if (inRuinsChoice && obs.pendingRuinsChoice !== null) {
    const head = obs.pendingRuinsChoice
    const queue = history?.pendingRuinsQueue
    const sameHead =
      queue !== undefined &&
      queue.length > 0 &&
      queue[0].unitId === head.unitId &&
      queue[0].tileId === head.tileId &&
      stableJson(queue[0].candidates) === stableJson(head.candidates)
    pendingRuinsChoices = (sameHead ? queue : [head]).map((c) => ({
      unitId: c.unitId,
      tileId: c.tileId,
      candidates: c.candidates.map((o) => ({ ...o })),
    }))
  }

  // 12. 霧: 自軍は観測の記憶を完全保存、相手は公開情報（両首都＋相手視点の現在視界）だけ。
  const ownMemory: Record<TileId, TileSnapshot> = {}
  for (const t of obs.exploredTiles) {
    const snap = obs.tiles[t]?.snapshot ?? null
    ownMemory[t] = snap !== null ? { ...snap, facilities: [...snap.facilities] } : snapshotOfTile(tiles[t])
  }
  const qVision = computeVisibleTiles(board, tiles, units, obs.status, config, q)
  const qExplored = [...new Set<TileId>([capitals.A, capitals.B, ...qVision])].sort(byNumber)
  const qMemory: Record<TileId, TileSnapshot> = {}
  for (const t of qExplored) qMemory[t] = snapshotOfTile(tiles[t])
  const fog = {
    [p]: { exploredTiles: [...obs.exploredTiles].sort(byNumber), snapshots: ownMemory } as FogPlayerMemory,
    [q]: { exploredTiles: qExplored, snapshots: qMemory } as FogPlayerMemory,
  } as FogState

  const activeTreasury = treasury[obs.activePlayer]
  const remainingSlots = obs.remainingSlots ?? computeActionSlots(activeTreasury, config)
  const maxSlotsThisTurn = obs.maxSlotsThisTurn ?? computeActionSlots(activeTreasury, config)
  const techs = {} as Record<PlayerId, readonly TechId[]>
  for (const who of PLAYER_IDS) techs[who] = TECH_IDS.filter((t) => obs.techs[who].includes(t))
  const virtualRng = nextU32(rng)

  // 島: 紋章（自軍は観測値、相手は公開時は観測値・秘匿時は公開プールからの仮説）、文明 ID、ユニット種、仮想の rulesetDef。
  let islandFields: Partial<EngineState> = {}
  if (ruleset !== undefined) {
    const ownEmblems: readonly FactionEmblem[] = [...(obs.ownEmblems ?? [])]
    let foeEmblems: readonly FactionEmblem[]
    if (obs.opponentEmblems !== null && obs.opponentEmblems !== undefined) {
      foeEmblems = [...obs.opponentEmblems]
    } else {
      const pool = [...emblemPoolOf(ruleset)]
      const cap = Math.min(MAX_FACTION_EMBLEMS, pool.length, exploredRuinsCount[q])
      const k = cap <= 0 ? 0 : randInt(rng, cap + 1)
      const picked: FactionEmblem[] = []
      for (let i = 0; i < k && pool.length > 0; i++) {
        const e = pool.splice(randInt(rng, pool.length), 1)[0]
        picked.push({ emblemId: e.emblemId, labelKey: e.labelKey, effect: e.effect })
      }
      foeEmblems = picked.sort((a, b) => (a.emblemId < b.emblemId ? -1 : a.emblemId > b.emblemId ? 1 : 0))
    }
    const archetypeId = resolveDefaultArchetype(ruleset).id
    for (const id of Object.keys(units)) units[id] = { ...units[id], archetypeId }
    const rulesetDef: RulesetDefinition = { ...ruleset, baseConfig: config, revision: "determinized" }
    islandFields = {
      rulesetDef,
      factionEmblems: { [p]: ownEmblems, [q]: foeEmblems } as Record<PlayerId, readonly FactionEmblem[]>,
      ...(s.civilizationIds !== undefined ? { civilizationIds: { A: s.civilizationIds.A, B: s.civilizationIds.B } } : {}),
      ...(s.playerAbilities !== undefined ? { playerAbilities: { A: [...s.playerAbilities.A], B: [...s.playerAbilities.B] } } : {}),
    }
  }

  // M15: お題状態（objectivesEnabled のときのみ構築。無効時は乱数を消費せず省略して従来系列を維持する）。
  let objectiveFields: Partial<EngineState> = {}
  if (config.objectivesEnabled || obs.ownObjective !== undefined) {
    const cloneObjectiveState = (src: PlayerObjectiveState | null | undefined): PlayerObjectiveState =>
      src === null || src === undefined
        ? EMPTY_PLAYER_OBJECTIVE_STATE
        : {
            drawn: src.drawn,
            chosen: src.chosen === null ? null : { ...src.chosen },
            discarded: src.discarded === null ? null : { ...src.discarded },
            completed: src.completed,
            completedTurn: src.completedTurn,
            vpBonusAwarded: src.vpBonusAwarded,
          }
    const ownObj = cloneObjectiveState(obs.ownObjective)
    let foeObj: PlayerObjectiveState
    if (obs.opponentObjective !== null && obs.opponentObjective !== undefined) {
      foeObj = cloneObjectiveState(obs.opponentObjective)
    } else {
      const foeAlreadyDrawn =
        obs.turn > config.objectiveDrawTurn ||
        (obs.turn === config.objectiveDrawTurn && q === "A" && obs.activePlayer === "B")
      if (foeAlreadyDrawn) {
        const drawn = drawObjectiveCandidates(getObjectivePool(), config.objectiveCandidateCount, rng.state, board, q, config)
        rng.state = drawn.nextRngState
        const pickIdx = drawn.candidates.length > 0 ? randInt(rng, drawn.candidates.length) : 0
        const chosen = drawn.candidates[pickIdx] ?? null
        const discarded = drawn.candidates.find((_, i) => i !== pickIdx) ?? null
        foeObj = {
          drawn: true,
          chosen: chosen === null ? null : { ...chosen },
          discarded: discarded === null ? null : { ...discarded },
          completed: false,
          completedTurn: null,
          vpBonusAwarded: 0,
        }
      } else {
        foeObj = EMPTY_PLAYER_OBJECTIVE_STATE
      }
    }
    const pendingObjectiveChoice: PendingObjectiveChoice | null =
      obs.phase === "ObjectiveChoice" && obs.pendingObjectiveChoice !== null && obs.pendingObjectiveChoice !== undefined
        ? {
            player: obs.pendingObjectiveChoice.player,
            candidates: obs.pendingObjectiveChoice.candidates.map((c) => ({ ...c })),
          }
        : null
    objectiveFields = {
      objectives: { [p]: ownObj, [q]: foeObj } as Record<PlayerId, PlayerObjectiveState>,
      pendingObjectiveChoice,
    }
  }

  const state: EngineState = freezeState({
    boardId: topo.boardId,
    board,
    config,
    turn: obs.turn,
    activePlayer: obs.activePlayer,
    phase: obs.phase,
    remainingSlots,
    maxSlotsThisTurn,
    status: obs.status,
    winner: obs.winner,
    victoryReason: obs.victoryReason,
    units,
    tiles,
    treasury,
    science,
    exploredRuinsCount,
    nextUnitSeq: { [p]: nextSeqP, [q]: nextSeqQ } as Record<PlayerId, number>,
    rngState: virtualRng,
    connectedTiles,
    defeatedEnemyCount: { A: obs.defeatedEnemyCount.A, B: obs.defeatedEnemyCount.B },
    vpBreakdown: obs.vpBreakdown === null ? null : JSON.parse(JSON.stringify(obs.vpBreakdown)),
    techs,
    techFirstUnlockedTurn: { ...obs.techFirstUnlockedTurn },
    nextSeq: 0,
    fog,
    pendingRuinsChoices,
    ...(roundEndLockedEconA !== undefined ? { roundEndLockedEconA } : {}),
    ...(tileFirstOwner !== undefined ? { tileFirstOwner } : {}),
    ...(scoutFirstStepUnitId !== null ? { scoutFirstStepUnitId } : {}),
    ...islandFields,
    ...objectiveFields,
  })
  return { state, config, sampledVariants, sampledSeed }
}

/**
 * 自軍の補給接続を観測値 target に一致させる。仮想の到達域が広すぎれば（古い記憶の中立道路）視界外の到達域マスを相手領にして遮断し、
 * 狭すぎれば視界外の中立・無人マスに道路を通して接続する。可視マスは触らない。
 */
function repairSupply(
  graph: MapGraphOf,
  tiles: Record<TileId, TileState>,
  units: Record<UnitId, TurnUnit>,
  capital: TileId,
  p: PlayerId,
  q: PlayerId,
  target: ReadonlySet<TileId>,
  visible: ReadonlySet<TileId>,
  config: RuleConfig,
  enemyPositions: () => Set<TileId>,
): void {
  const connectedNow = (): readonly TileId[] => computeConnectedTiles(graph, tiles, units, capital, p)
  const equalsTarget = (conn: readonly TileId[]): boolean => conn.length === target.size && conn.every((t) => target.has(t))
  const coversTarget = (conn: readonly TileId[]): boolean => {
    const set = new Set(conn)
    for (const t of target) if (!set.has(t)) return false
    return true
  }
  for (let round = 0; round < graph.tileIds.length + 2; round++) {
    const conn = connectedNow()
    if (equalsTarget(conn)) return
    if (!coversTarget(conn)) {
      // 狭すぎる: 到達域から欠けた接続マスへ、視界外の中立・無人・非山マスに道路を通す。
      const enemies = enemyPositions()
      const occupiedAll = new Set<TileId>()
      for (const u of Object.values(units)) if (u.hp > 0) occupiedAll.add(u.pos)
      const reach = computeSupplyReach(graph, tiles, enemies, capital, p)
      const connSet = new Set(conn)
      const missing = new Set([...target].filter((t) => !connSet.has(t)))
      const prev = new Map<TileId, TileId | null>()
      const queue: TileId[] = []
      for (const t of reach) {
        prev.set(t, null)
        queue.push(t)
      }
      let found: TileId | null = null
      for (let head = 0; head < queue.length && found === null; head++) {
        for (const n of graph.neighbors(queue[head])) {
          if (prev.has(n)) continue
          if (missing.has(n) && !enemies.has(n)) {
            prev.set(n, queue[head])
            found = n
            break
          }
          const tile = tiles[n]
          const openable = !visible.has(n) && tile.owner === null && !occupiedAll.has(n) && tile.terrain !== "Mountain"
          if (!openable) continue
          prev.set(n, queue[head])
          queue.push(n)
        }
      }
      if (found === null) return
      for (let cur = prev.get(found) ?? null; cur !== null && !reach.includes(cur); cur = prev.get(cur) ?? null) {
        const tile = tiles[cur]
        tiles[cur] = { ...tile, hasRoad: true, traffic: Math.max(tile.traffic, config.roadThreshold) }
      }
      continue
    }
    // 広すぎる（B2）: 首都から余分な接続マス（target 外）へ至る到達域内の最短経路を求め、その経路上の非視界マスのうち
    // 観測の接続（target）を保つものを 1 つ遮断する。遮断は即座に接続数が減らなくても累積して残し（並列する複数経路の
    // ボトルネックを順に同時遮断する）、余分な接続がなくなるまで繰り返す。遮断できる経路がなければ諦める（粒子は不整合）。
    const cut = cutOneExtraRoute(graph, tiles, enemyPositions(), capital, p, q, target, visible, config, connectedNow, coversTarget)
    if (!cut) return
  }
}

/** 遮断の候補を、陸なら相手領化（防衛施設破壊）、陸以外なら道路撤去で補給不通にする。 */
function blockSupplyAt(tile: TileState, q: PlayerId, config: RuleConfig): TileState {
  return tile.terrain === "Land"
    ? capturedBy(tile, q)
    : { ...tile, owner: null, hasRoad: false, traffic: Math.min(tile.traffic, Math.max(0, config.roadThreshold - 1)) }
}

/**
 * 首都から余分な接続マスへ至る最短経路を 1 本選び、その上の遮断可能な非視界マス（余分側から順に試す）を 1 つ遮断する。
 * 遮断後も target を覆うものだけ採用する。最短経路の全マスで失敗したら、残る余分マスへの別経路を順に試す。採用できたら true。
 */
function cutOneExtraRoute(
  graph: MapGraphOf,
  tiles: Record<TileId, TileState>,
  enemies: ReadonlySet<TileId>,
  capital: TileId,
  p: PlayerId,
  q: PlayerId,
  target: ReadonlySet<TileId>,
  visible: ReadonlySet<TileId>,
  config: RuleConfig,
  connectedNow: () => readonly TileId[],
  coversTarget: (conn: readonly TileId[]) => boolean,
): boolean {
  const reach = new Set(computeSupplyReach(graph, tiles, enemies, capital, p))
  if (!reach.has(capital)) return false
  const prev = new Map<TileId, TileId | null>([[capital, null]])
  const order: TileId[] = [capital]
  for (let head = 0; head < order.length; head++) {
    for (const n of graph.neighbors(order[head])) {
      if (prev.has(n) || !reach.has(n)) continue
      prev.set(n, order[head])
      order.push(n)
    }
  }
  const extras = order.filter((t) => tiles[t].owner === p && !target.has(t))
  for (const extra of extras) {
    // 経路を余分側から首都側へたどる（余分マス自身も視界外なら遮断候補）。
    const path: TileId[] = []
    for (let cur: TileId | null = extra; cur !== null; cur = prev.get(cur) ?? null) path.push(cur)
    for (const c of path) {
      if (c === capital || visible.has(c) || target.has(c)) continue
      const before = tiles[c]
      tiles[c] = blockSupplyAt(before, q, config)
      if (coversTarget(connectedNow())) return true
      tiles[c] = before
    }
  }
  return false
}

/**
 * 観測と整合する仮想全状態を 1 つサンプルする（Structured Determinization）。真の EngineState は受け取らない。
 * 入口で sanitizeAiDecisionContext を通し、以後は sanitized だけを参照する。rngState は探索用 Mulberry32 の状態。
 * 構築ごとに観測整合検査（options.history があれば履歴照合も）を行い、不一致なら推測の変異を減らして再試行する（maxAttempts まで）。
 * 上限まで不一致なら consistent=false を返す。呼び出し側はその粒子を探索・評価に使ってはならない。
 *
 * 契約: RuinsRewardChoice の 2 件目以降の保留遺跡キューと first_step_once の偵察部隊を厳密に追跡するには options.history
 * （pendingRuinsQueue / scoutFirstStepUnitId）を渡すこと。未指定時は現在の観測と整合する仮説を 1 つ選ぶだけで、
 * 後続の遷移（2 件目の遺跡選択、偵察視界の再付与）は真の局面と食い違いうる。economicExcludeCapturedTiles の初回領有も、
 * 観測個数と整合する仮説（首都は持ち主、近い順に自力開拓）であり、非公開の来歴を復元するものではない。
 */
export function sampleDeterminizedState(
  context: AiDecisionContext | SanitizedAiDecisionContext,
  rngState: number,
  options: DeterminizeOptions = {},
): DeterminizeSample {
  const sanitized = sanitizeAiDecisionContext(context)
  const maxAttempts = Math.max(1, Math.floor(options.maxAttempts ?? 6))
  const rng: Rng = { state: rngState >>> 0 }
  let last: { built: BuiltCandidate; mismatches: readonly string[]; attempts: number } | null = null
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const built = buildCandidate(sanitized, rng, options.history, levelFor(attempt, maxAttempts))
    const mismatches = collectObservationMismatches(sanitized, built.state, built.config, options.history)
    last = { built, mismatches, attempts: attempt + 1 }
    if (mismatches.length === 0) break
  }
  const result = last as { built: BuiltCandidate; mismatches: readonly string[]; attempts: number }
  return {
    state: result.built.state,
    config: result.built.config,
    sampledUnexploredResourceVariants: result.built.sampledVariants,
    sampledSeed: result.built.sampledSeed,
    nextRngState: rng.state,
    attempts: result.attempts,
    consistent: result.mismatches.length === 0,
    mismatches: result.mismatches,
  }
}

// ---- 観測整合検査 ----

/** 仮想状態のマスの資源スロット ID（陸だけ。観測射影と同じ規則）。 */
function projectedSlot(state: EngineState, t: TileId): string | null {
  const tile = state.tiles[t]
  if (tile === undefined || tile.terrain !== "Land") return null
  return tile.resourceSlotId ?? null
}

function collectObservationMismatches(
  s: SanitizedAiDecisionContext,
  state: EngineState,
  expectedConfig?: RuleConfig,
  history?: ObservationHistory,
): string[] {
  const out: string[] = []
  const obs = s.observation
  const p = s.player
  const q = otherPlayer(p)
  const eq = (label: string, actual: unknown, expected: unknown): void => {
    const a = stableJson(actual)
    const e = stableJson(expected)
    if (a !== e) out.push(`${label}: 仮想=${a.length > 160 ? `${a.slice(0, 160)}…` : a} 観測=${e.length > 160 ? `${e.slice(0, 160)}…` : e}`)
  }

  // 構造（射影の前提）。
  const graph = state.board.graph
  eq("topology.tileIds", [...graph.tileIds], [...s.topology.tileIds].sort(byNumber))
  for (const t of s.topology.tileIds) {
    if (!graph.hasTile(t)) continue
    eq(`topology.neighbors[${t}]`, [...graph.neighbors(t)], [...(s.topology.neighborsByTile[t] ?? [])].sort(byNumber))
  }
  eq("topology.capitals", state.board.capitals, s.topology.capitals)
  for (const t of graph.tileIds) {
    const tile = state.tiles[t]
    if (tile === undefined) {
      out.push(`tiles[${t}] がない`)
      continue
    }
    if (tile.id !== t) out.push(`tiles[${t}].id=${tile.id}`)
    if (graph.getTerrain(t) !== tile.terrain) out.push(`tiles[${t}].terrain=${tile.terrain} と盤面 ${graph.getTerrain(t)} が不一致`)
    if (graph.getLandFeature(t) !== tile.feature) out.push(`tiles[${t}].feature=${tile.feature} と盤面 ${graph.getLandFeature(t)} が不一致`)
  }
  if (out.length > 0) return out
  // M14-A1-M4: 生存部隊はコアと同じ進入判定（山は不可、海は航海・seaPassable、陸はタイル種の passable）で入れるマスにだけ立てる。
  for (const id of sortIds(Object.keys(state.units))) {
    const u = state.units[id]
    if (u.hp <= 0 || !graph.hasTile(u.pos)) continue
    if (!canEnterTile(state, u, u.pos)) {
      const tile = state.tiles[u.pos]
      out.push(`units.${id} が通行不能なマス ${u.pos}（${tile.terrain}・${tile.feature}・${String(tile.resourceSlotId ?? null)}）に立っている`)
    }
  }

  const projected = projectObservation(state, p)
  // PlayerObservation 全般。
  eq("viewer", projected.viewer, obs.viewer)
  eq("turn", projected.turn, obs.turn)
  eq("activePlayer", projected.activePlayer, obs.activePlayer)
  eq("phase", projected.phase, obs.phase)
  eq("status", projected.status, obs.status)
  eq("winner", projected.winner, obs.winner)
  eq("victoryReason", projected.victoryReason, obs.victoryReason)
  eq("vpBreakdown", projected.vpBreakdown, obs.vpBreakdown)
  eq("fogEnabled", projected.fogEnabled, obs.fogEnabled)
  eq("remainingSlots", projected.remainingSlots, obs.remainingSlots)
  eq("maxSlotsThisTurn", projected.maxSlotsThisTurn, obs.maxSlotsThisTurn)
  eq("visibleTiles", projected.visibleTiles, obs.visibleTiles)
  eq("unitSightTiles", projected.unitSightTiles, obs.unitSightTiles)
  eq("exploredTiles", projected.exploredTiles, obs.exploredTiles)
  for (const t of s.topology.tileIds) {
    const a = projected.tiles[t]
    const e = obs.tiles[t]
    if (a === undefined || e === undefined) {
      if (a !== e) out.push(`tiles[${t}] の有無が不一致`)
      continue
    }
    eq(`tiles[${t}].visibility`, a.visibility, e.visibility)
    eq(`tiles[${t}].terrain`, a.terrain, e.terrain)
    eq(`tiles[${t}].feature`, a.feature, e.feature)
    eq(`tiles[${t}].capitalOf`, a.capitalOf, e.capitalOf)
    eq(`tiles[${t}].snapshot`, a.snapshot, e.snapshot)
  }
  eq("units.keys", Object.keys(projected.units).sort(), Object.keys(obs.units).sort())
  for (const id of Object.keys(obs.units)) {
    const a = projected.units[id]
    const e = obs.units[id]
    if (a === undefined) continue
    eq(`units[${id}]`, { id: a.id, owner: a.owner, pos: a.pos, hp: a.hp, newlyRecruited: a.newlyRecruited }, {
      id: e.id,
      owner: e.owner,
      pos: e.pos,
      hp: e.hp,
      newlyRecruited: e.newlyRecruited,
    })
  }
  for (const who of PLAYER_IDS) {
    eq(`economy[${who}]`, projected.economy[who], obs.economy[who])
    eq(`economicConnectedCounts[${who}]`, projected.economicConnectedCounts[who], obs.economicConnectedCounts[who])
  }
  eq("techs", projected.techs, obs.techs)
  eq("techFirstUnlockedTurn", projected.techFirstUnlockedTurn, obs.techFirstUnlockedTurn)
  eq("defeatedEnemyCount", projected.defeatedEnemyCount, obs.defeatedEnemyCount)
  eq("pendingRuinsChoice", projected.pendingRuinsChoice, obs.pendingRuinsChoice)
  eq("pendingObjectiveChoice", projected.pendingObjectiveChoice, obs.pendingObjectiveChoice)
  eq("ownObjective", projected.ownObjective, obs.ownObjective)
  eq("opponentObjective", projected.opponentObjective, obs.opponentObjective)
  eq("roundEndLockedEconA", projected.roundEndLockedEconA, obs.roundEndLockedEconA)

  // 自軍部隊の手番中の詳細。
  const aliveOwn = Object.values(state.units)
    .filter((u) => u.owner === p && u.hp > 0)
    .map((u) => u.id)
  eq("ownUnits.keys", aliveOwn.sort(), Object.keys(s.ownUnits).sort())
  for (const id of Object.keys(s.ownUnits)) {
    const u = state.units[id]
    const d = s.ownUnits[id]
    if (u === undefined) continue
    eq(
      `ownUnits[${id}]`,
      {
        owner: u.owner,
        pos: u.pos,
        hp: u.hp,
        mp: u.mp,
        actedThisTurn: u.actedThisTurn,
        hasMovedThisTurn: u.hasMovedThisTurn,
        visitedThisTurn: u.visitedThisTurn,
        stationedAtTurnStart: u.stationedAtTurnStart,
        newlyRecruited: u.newlyRecruited,
      },
      {
        owner: p,
        pos: d.pos,
        hp: d.hp,
        mp: d.mp,
        actedThisTurn: d.actedThisTurn,
        hasMovedThisTurn: d.hasMovedThisTurn,
        visitedThisTurn: d.visitedThisTurn,
        stationedAtTurnStart: d.stationedAtTurnStart,
        newlyRecruited: d.newlyRecruited,
      },
    )
  }

  // 既知マスの資源バリエーション・規則。
  for (const t of s.topology.tileIds) {
    const e = obs.tiles[t]
    if (e === undefined || e.visibility === "Unexplored" || e.feature !== "Resource") continue
    eq(`config.resourceVariants[${t}]`, state.config.resourceVariants[t] ?? null, s.config.resourceVariants[t] ?? null)
  }
  // M14: 島の状態は既知マスの資源スロット ID と紋章（自軍・公開時の相手）も観測と一致すること。
  if (s.ruleset !== undefined) {
    for (const t of s.topology.tileIds) {
      const e = obs.tiles[t]
      if (e === undefined || e.visibility === "Unexplored") continue
      eq(`tiles[${t}].resourceSlotId`, projectedSlot(state, t), observedResourceSlotIdOf(e))
    }
    eq("factionEmblems（自軍）", state.factionEmblems?.[p] ?? [], obs.ownEmblems ?? [])
    if (obs.opponentEmblems !== null && obs.opponentEmblems !== undefined) eq("factionEmblems（相手）", state.factionEmblems?.[q] ?? [], obs.opponentEmblems)
  }
  if (expectedConfig !== undefined) eq("config", state.config, expectedConfig)
  else {
    const { resourceVariants: _a, rngSeed: _b, useBoardDefaultResourceVariants: _c, ...restActual } = state.config
    const { resourceVariants: _d, rngSeed: _e, useBoardDefaultResourceVariants: _f, ...restExpected } = s.config
    eq("config（公開項目）", restActual, restExpected)
  }

  // 霧の記憶。
  const memory = state.fog[p]
  eq("fog.exploredTiles と snapshots のキー", Object.keys(memory.snapshots).map(Number).sort(byNumber), [...memory.exploredTiles].sort(byNumber))
  eq("fog.exploredTiles", [...memory.exploredTiles].sort(byNumber), [...obs.exploredTiles].sort(byNumber))
  for (const t of obs.exploredTiles) {
    const e = obs.tiles[t]?.snapshot ?? null
    if (e === null) continue
    eq(`fog.snapshots[${t}]`, memory.snapshots[t] ?? null, e)
  }

  // 部隊の占有・次の部隊番号。
  const seen = new Map<TileId, UnitId>()
  for (const u of Object.values(state.units)) {
    if (u.hp <= 0) continue
    const other = seen.get(u.pos)
    if (other !== undefined) out.push(`マス ${u.pos} に ${other} と ${u.id} が重複`)
    seen.set(u.pos, u.id)
  }
  for (const who of PLAYER_IDS) {
    const maxIdx = Math.max(-1, ...Object.keys(state.units).filter((id) => state.units[id].owner === who).map(unitIndex))
    if (!(state.nextUnitSeq[who] > maxIdx)) out.push(`nextUnitSeq[${who}]=${state.nextUnitSeq[who]} が最大番号 ${maxIdx} 以下`)
  }

  // フェーズと遺跡キュー・お題選択。
  const pendingNonEmpty = state.pendingRuinsChoices.length > 0
  if (pendingNonEmpty !== (state.phase === "RuinsRewardChoice")) {
    out.push(`phase=${state.phase} と pendingRuinsChoices.length=${state.pendingRuinsChoices.length} が不整合`)
  }
  const hasPendingObjective = state.pendingObjectiveChoice !== null && state.pendingObjectiveChoice !== undefined
  if (hasPendingObjective !== (state.phase === "ObjectiveChoice")) {
    out.push(`phase=${state.phase} と pendingObjectiveChoice=${String(hasPendingObjective)} が不整合`)
  }

  // 補給（通常手番・お題選択開始時は両席とも再計算と一致、遺跡選択中は観測値を保留）。
  if (state.status === "Playing" && (state.phase === "PlayerTurn" || state.phase === "ObjectiveChoice")) {
    const supply = recomputeAllSupply(graph, state.tiles, state.units, state.board.capitals)
    for (const who of PLAYER_IDS) eq(`connectedTiles[${who}]（再計算）`, [...supply[who]], [...state.connectedTiles[who]])
  }
  if (obs.economy[p].shown) eq(`connectedTiles[${p}]（観測）`, [...state.connectedTiles[p]], [...obs.economy[p].connectedTiles])

  // 相手の霧の構造（通常手番）: exploredTiles は昇順・重複なしで snapshots のキーと一致し、両首都を含む。
  if (obs.phase === "PlayerTurn") {
    const qMemory = state.fog[q]
    if (qMemory === undefined) out.push(`fog[${q}] がない`)
    else {
      const explored = [...qMemory.exploredTiles]
      const strictlyAscending = explored.every((t, i) => i === 0 || explored[i - 1] < t)
      if (!strictlyAscending) out.push(`fog[${q}].exploredTiles が昇順・重複なしでない: ${stableJson(explored)}`)
      eq(`fog[${q}].exploredTiles と snapshots のキー`, Object.keys(qMemory.snapshots).map(Number).sort(byNumber), [...explored].sort(byNumber))
      for (const cap of [state.board.capitals.A, state.board.capitals.B]) {
        if (!explored.includes(cap)) out.push(`fog[${q}].exploredTiles に首都 ${cap} がない`)
      }
    }
  }

  // first_step_once の偵察部隊: 値があるなら自軍の手番中で、自軍の生存・移動済み部隊を指す。履歴があれば一致する。
  const scout = state.scoutFirstStepUnitId
  if (typeof scout === "string") {
    const u = state.units[scout]
    if (u === undefined) out.push(`scoutFirstStepUnitId=${scout} の部隊がない`)
    else if (u.owner !== p || u.hp <= 0 || !u.hasMovedThisTurn || state.activePlayer !== p) {
      out.push(`scoutFirstStepUnitId=${scout} は ${p} の手番中の生存・移動済み部隊でない`)
    }
  }
  if (history?.scoutFirstStepUnitId !== undefined && obs.activePlayer === p && state.config.playerScoutVisionMode[p] === "first_step_once") {
    eq("scoutFirstStepUnitId（履歴）", scout ?? null, history.scoutFirstStepUnitId)
  }

  // 保留遺跡キューの全件照合（履歴が渡されたとき）。
  if (obs.phase === "RuinsRewardChoice" && history?.pendingRuinsQueue !== undefined) {
    const shape = (queue: readonly PendingRuinsChoice[]): unknown =>
      queue.map((c) => ({ unitId: c.unitId, tileId: c.tileId, candidates: c.candidates.map((o) => o.id) }))
    eq("pendingRuinsChoices（履歴）", shape(state.pendingRuinsChoices), shape(history.pendingRuinsQueue))
  }

  // 初回領有の公開来歴: 首都の初回領有者はその首都の持ち主。
  if (state.tileFirstOwner !== undefined) {
    for (const who of PLAYER_IDS) {
      const cap = state.board.capitals[who]
      const first = state.tileFirstOwner[cap]
      if (first !== undefined && first !== who) out.push(`tileFirstOwner[${cap}]=${first} が首都の持ち主 ${who} でない`)
    }
  }
  return out
}

/**
 * 仮想状態 virtualState が観測（context の player 視点）と整合するかを項目別に厳密検査し、不一致なら具体的な Error を投げる。
 * 検証・テスト用（探索内部の仮想状態に対してのみ使う）。expectedConfig を渡すと規則全体の一致も確かめる。
 * 通常手番では両席の補給の再計算一致と相手の霧の構造も検査し、scoutFirstStepUnitId は自軍の生存・移動済み部隊でなければならない。
 * history を渡すと、first_step_once の偵察部隊（null を含む）と RuinsRewardChoice の保留遺跡キュー全件を履歴と照合する。
 */
export function assertObservationConsistency(
  context: AiDecisionContext | SanitizedAiDecisionContext,
  virtualState: EngineState,
  expectedConfig?: RuleConfig,
  history?: ObservationHistory,
): void {
  const sanitized = sanitizeAiDecisionContext(context)
  const mismatches = collectObservationMismatches(sanitized, virtualState, expectedConfig, history)
  if (mismatches.length > 0) {
    throw new Error(`仮想状態が ${sanitized.player} の観測と不一致（${mismatches.length} 件）: ${mismatches.join(" / ")}`)
  }
}
