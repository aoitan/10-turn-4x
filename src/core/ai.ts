// M5b: 決定論ヒューリスティック AI（観測射影ベース・非チート）。docs/decisions/decision-log.md §11（M5b-01〜M5b-03）。
// 入力は AiDecisionContext だけ: 観測射影 PlayerObservation、自軍の生存部隊の手番中の詳細、地形・特徴を持たない静的位相グラフ、
// 公開設定、同一手番内に記憶した通行不能な未探索マス。状態本体・盤面の地形表・検証器・解決器は参照しない（静的テストで確かめる）。
// 乱数を使わず、同じ入力には常に同じ AiDecision を返す。DOM・IO・時刻に依存しない。入力は書き換えない。
// M5c: 遺跡報酬の選択フェーズ（RuinsRewardChoice）では、観測に載った先頭の保留の候補だけを scoreRuinsRewardOption で評価する（M5c-04）。
// M14-WP3: 効果は PublicRulesetView（projectPublicRuleset）と観測だけから解決する。島の状態ではタイル種（地形・特徴・資源スロット・施設）、
// 公開済みの文明、自軍の紋章（相手は公開時のみ）を発生元にし、18 効果プリミティブを汎用に評価する（資源 ID・島 ID の文字列分岐を持たない）。
// ruleset を持たない従来（M3〜M10）の入力は、エンジンと同じく公開設定から作る互換タイル種表で解決し、M10 の評価式をそのまま保つ。
// config は公開設定（PublicRuleConfig: 未探索の resourceVariants・rngSeed を含まない）。
import { CIV_ABILITY_BY_ID } from "./civ-abilities.ts"
import type { CivAbilityId } from "./civ-abilities.ts"
import {
  connectedEmpireSources,
  factionSourcesWithScope,
  isTileSpecPassable,
  ownTileSources,
  resourceSpecOf,
  scopeOf,
  tileEffectSources,
  tileSpecsOf,
} from "./effect-sources.ts"
import type { EffectContext, EffectTile } from "./effect-sources.ts"
import {
  MAX_FACTION_EMBLEMS,
  modifiersFrom,
  resolveFacilityCostBreakdown,
  resolveFirstArrivalYieldBreakdown,
  resolveNumericWithLayers,
  resolveRecruitCostBreakdown,
} from "./effects.ts"
import type { BaseInput, EffectSource, EffectSpec, FactionEmblem, InstantEffectSpec, NonEmblemInstantEffectSpec } from "./effects.ts"
import { resolveDefaultArchetype } from "./extension-types.ts"
import type { PublicRuleConfig, PublicRulesetView } from "./extension-types.ts"
import { predictObservedMeleeCombat, predictObservedRangedCombat } from "./observation.ts"
import type { ObservedCombatOptions, ObservedTile, ObservedUnit, PlayerObservation } from "./observation.ts"
import { M10_RULE_CONFIG, getEconomicVictoryTreasury, getFacilityCost, getTechCost } from "./ruleset.ts"
import type { BoardId, FacilityType, ObjectiveCard, ObjectiveCondition, PlayerId, RuinsRewardOption, TechId, TileId, UnitCommand, UnitId } from "./types.ts"
import { FACILITY_TYPES, SPREADABLE_TECHS, TECH_IDS, otherPlayer } from "./types.ts"

// ---- 型 ----

export const AI_PROFILES = ["balanced", "aggressive", "science", "economic", "naval", "naval_hybrid"] as const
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
  /** M16（Issue #5）: 自軍ユニットが保持中の戦支度ボーナス（未保持は省略）。 */
  readonly warPrepBonus?: number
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
  /** 公開設定（resourceVariants・rngSeed を含めない。RuleConfig を渡しても AI はその 2 項目を読まない）。 */
  readonly config: PublicRuleConfig
  /**
   * M14: 公開 Ruleset 射影（projectPublicRuleset）。島の状態（rulesetDef あり）だけが持つ。省略時は従来どおり
   * 公開設定から作る互換タイル種表で効果を解決する（エンジンの rulesetDef なし経路と同じ）。
   */
  readonly ruleset?: PublicRulesetView
  /** M14: セットアップ時に公開される両勢力の文明 ID（ruleset.civilizations のキー）。 */
  readonly civilizationIds?: Readonly<Record<PlayerId, string>>
  /** M16（Issue #5）: セットアップ時に公開される装備文明能力 ID。 */
  readonly playerAbilities?: Readonly<Record<PlayerId, readonly CivAbilityId[]>>
  /** この手番に踏み出して通行不能と分かった未探索マス（ランナーが記憶する）。 */
  readonly blockedUnexploredTiles?: readonly TileId[]
  /**
   * 同点崩しの塩（AI 自身の乱数。ゲームの状態でも rngSeed でもない）。AI を動かす側（ランナー・シミュ・画面）が対局ごと・勢力ごとに渡す。
   * 指定すると、スコアの同じ手のマス（移動先・攻撃先・徴兵の出現マス）の順をタイル番号ではなくこの塩で決め、徴兵は出現マスを明示する。
   * 省略時は従来どおりタイル番号の昇順で崩し、徴兵の出現マスはエンジンの既定順に任せる（既存のテスト・棋譜の互換）。
   */
  readonly tieBreakSalt?: number
  /**
   * #4・#9: true なら、観測に載った自分のお題（ownObjective：選んだカードと進み具合）を通常の手番の評価に足す「お題を狙う AI」になる。
   * 使うのは自勢力の観測だけ（相手のお題・霧の向こうは読まない）。省略時・false は従来どおり T3 にお題を選ぶだけで、
   * その後の手の評価には使わない（既存のテスト・棋譜・掃引結果の互換）。お題が無効・未選択・達成済みなら true でも何も変わらない。
   */
  readonly pursueObjective?: boolean
}

/** 公開設定へ射影する（未探索の資源配置 resourceVariants と乱数シード rngSeed を取り除く）。 */
export function toPublicRuleConfig(config: PublicRuleConfig): PublicRuleConfig {
  const { resourceVariants: _rv, rngSeed: _seed, ...rest } = config as PublicRuleConfig & { resourceVariants?: unknown; rngSeed?: unknown }
  return rest
}

/** 観測者 player から見た勢力 who の公開済み発生元（文明＋紋章。相手の紋章は公開時のみ、秘匿中は含めない）。 */
export function observedFactionSources(context: AiDecisionContext, who: PlayerId): EffectSource[] {
  const out: EffectSource[] = []
  const civId = context.civilizationIds?.[who]
  const civ = civId === undefined ? undefined : context.ruleset?.civilizations[civId]
  if (civ !== undefined && civ.effects.length > 0) {
    out.push({ sourceKind: "civ", sourceId: `civ:${civ.id}`, labelKey: civ.labelKey, effects: civ.effects })
  }
  for (const abilityId of context.playerAbilities?.[who] ?? []) {
    const ability = CIV_ABILITY_BY_ID[abilityId]
    if (ability !== undefined && ability.effects.length > 0) {
      out.push({ sourceKind: "civ", sourceId: `ability:${ability.id}`, labelKey: ability.labelKey, effects: ability.effects })
    }
  }
  const obs = context.observation
  const emblems: readonly FactionEmblem[] | null | undefined = who === context.player ? obs.ownEmblems : obs.opponentEmblems
  for (const emblem of emblems ?? []) {
    out.push({ sourceKind: "emblem", sourceId: `emblem:${emblem.emblemId}`, labelKey: emblem.labelKey, effects: [emblem.effect] })
  }
  return out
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

/** passable なマスだけをたどる、starts 群からの最短距離（到達できないマスは含めない）。starts の各マスは距離 0。 */
function multiSourceDistances(
  topology: AiBoardTopology,
  starts: readonly TileId[],
  passable: (t: TileId) => boolean,
): ReadonlyMap<TileId, number> {
  const dist = new Map<TileId, number>()
  const queue: TileId[] = []
  for (const s of starts) {
    if (dist.has(s)) continue
    dist.set(s, 0)
    queue.push(s)
  }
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
  // 航海術の早期解禁と海路を経由した敵首都急襲を重視する。
  naval: {
    attack: 1.5,
    advance: 2.0,
    explore: 1.0,
    expand: 1.0,
    recruit: 1.3,
    economy: 0.7,
    scienceFacility: 1.2,
    defenseFacility: 0.6,
    tech: 1.5,
    research: 1.4,
    resource: 1.0,
    ruins: 1.3,
    defend: 1.0,
    caution: 0.6,
  },
  // A/B 比較の統制のため重みは naval と同一にし、2 体以上時は 1 体を陸路拡張に割り当てる。
  naval_hybrid: {
    attack: 1.5,
    advance: 2.0,
    explore: 1.0,
    expand: 1.0,
    recruit: 1.3,
    economy: 0.7,
    scienceFacility: 1.2,
    defenseFacility: 0.6,
    tech: 1.5,
    research: 1.4,
    resource: 1.0,
    ruins: 1.3,
    defend: 1.0,
    caution: 0.6,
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

/** 塩とタイル番号を混ぜた 32 bit の値（同点崩しの並び。盤の番号の振り方・対称性に依らない）。 */
function saltedTileKey(salt: number, tile: TileId): number {
  let h = (Math.imul((salt ^ 0x9e3779b9) >>> 0, 0x85ebca6b) ^ Math.imul((tile + 0x632be5ab) >>> 0, 0xc2b2ae35)) >>> 0
  h ^= h >>> 16
  h = Math.imul(h, 0x7feb352d) >>> 0
  h ^= h >>> 15
  h = Math.imul(h, 0x846ca68b) >>> 0
  h ^= h >>> 16
  return h >>> 0
}

/**
 * スコアが同じ手のマスの並べ方。塩なしは従来どおりタイル番号の昇順。
 * 塩ありは、塩とタイル番号を混ぜた値の順（対局・勢力ごとに決まる並び。盤の番号の振り方・対称性に依らない）。
 */
type TileOrder = (a: TileId, b: TileId) => number

const ascendingTiles: TileOrder = (a, b) => a - b

function tileOrderOf(v: View): TileOrder {
  const salt = v.ctx.tieBreakSalt
  if (salt === undefined) return ascendingTiles
  return (a, b) => saltedTileKey(salt, a) - saltedTileKey(salt, b) || a - b
}

/** スコア降順、同値ならコマンド種別 → 部隊 → マス（tileOrder）→ 施設 → 技術の昇順。 */
function compareDecisionsWith(tileOrder: TileOrder): (x: AiDecision, y: AiDecision) => number {
  return (x, y) => {
    if (x.score !== y.score) return y.score - x.score
    const kx = commandKey(x.command)
    const ky = commandKey(y.command)
    for (let i = 0; i < kx.length; i++) {
      if (kx[i] === ky[i]) continue
      // マスを持たない手（-1）は従来どおり先。両方マスのときだけ tileOrder で比べる。
      if (i === 2 && kx[i] >= 0 && ky[i] >= 0) return tileOrder(kx[i], ky[i])
      return kx[i] - ky[i]
    }
    return 0
  }
}

const compareDecisions = compareDecisionsWith(ascendingTiles)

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
  /** 公開 Ruleset のタイル種（passable: false の判定に使う。M14-A1-M4）。 */
  readonly effectCtx: EffectCtx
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
  readonly config: PublicRuleConfig
  /** 効果解決の文脈（公開設定＋公開 Ruleset のタイル種・文明・ユニット種）。 */
  readonly effectCtx: Pick<EffectContext, "config" | "rulesetDef">
  /** 採点に使う公開 Ruleset（拡張効果を持つ島のみ。null は M10 の評価式＝従来の互換経路。hasExtendedScoringEffects）。 */
  readonly ruleset: PublicRulesetView | null
  /** 自勢力の文明・紋章の発生元（VictoryThresholdMod・ConnectedCostDiscount 等の勢力効果）。 */
  readonly myFaction: readonly EffectSource[]
  /** 残りターン数（この手番を含む）。 */
  readonly remainingTurns: number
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
  /** naval 時のみ使う、海マスを除外した敵首都までの距離（迂回の有無判定用。他プロファイルは空）。 */
  readonly landToFoeCapital: ReadonlyMap<TileId, number>
  readonly toMyCapital: ReadonlyMap<TileId, number>
  /** 自首都から 2 歩以内に観測できる敵部隊がいるか。 */
  readonly capitalThreatened: boolean
  readonly economic: EconomicSnapshot | null
  readonly naval: boolean
  /** naval_hybrid 時のみ、陸路の探索・拡張に割り当てた 1 体。それ以外または対象なしは null。 */
  readonly landExplorerUnitId: UnitId | null
  /** naval_hybrid 時のみ使う、陸路の未探索・未領有マスまでの陸路距離（他プロファイルは空）。 */
  readonly toLandExpansion: ReadonlyMap<TileId, number>
  /** pursueObjective のときだけ、狙っているお題の評価材料。それ以外・お題なし・達成済みは null。 */
  readonly objective: ObjectiveFocus | null
}

const EMPTY_DISTANCES: ReadonlyMap<TileId, number> = new Map()

const tileOf = (v: Passability, t: TileId): ObservedTile | undefined => v.obs.tiles[t]

/** 観測上、自軍部隊が進入しうるマスか（未探索は記憶した通行不能でなければ可）。 */
function mayEnter(v: Passability, t: TileId): boolean {
  if (v.blocked.has(t)) return false
  const tile = tileOf(v, t)
  if (tile === undefined) return false
  if (tile.terrain === null) return true
  if (tile.terrain === "Sea") return v.canSea
  // M14-A1-M4: 観測済みの特徴・資源スロットのタイル種が passable: false なら陸でも入れない（未探索は上で可とする）。
  return tile.terrain === "Land" && isTileSpecPassable(effectTileOf(tile), v.effectCtx)
}

const isForest = (tile: ObservedTile | undefined): boolean => tile?.terrain === "Land" && tile.feature === "Forest"
const hasDefense = (tile: ObservedTile | undefined): boolean => tile?.snapshot?.facilities.includes("Defense") ?? false

function hillBonusOf(v: View, unit: AiOwnUnitDetail): number {
  const here = tileOf(v, unit.pos)
  return unit.pos === unit.stationedAtTurnStart && here?.feature === "Hill" ? v.config.hillAttackBonus : 0
}

/** 自軍部隊の戦支度（M16-A01-m01）。近接・長距離の先制にだけ加わる。相手の戦支度は観測に無いので使わない。 */
const warPrepOf = (unit: AiOwnUnitDetail): number => Math.max(0, unit.warPrepBonus ?? 0)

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

type EffectCtx = Pick<EffectContext, "config" | "rulesetDef">

const effectCtxOf = (ctx: AiDecisionContext): EffectCtx =>
  ctx.ruleset === undefined ? { config: ctx.config } : { config: ctx.config, rulesetDef: ctx.ruleset }

/** 観測マスの資源スロットのタイル種（効果データで評価し、資源 ID の文字列分岐を持たない）。 */
const observedResourceSpec = (tile: ObservedTile, ectx: EffectCtx) => resourceSpecOf(effectTileOf(tile), ectx)

/** 観測マスの scope "tile" の YieldMod（currency・接続別）を合計する（同一 stackKey は 1 回）。 */
function tileYieldModOf(tile: ObservedTile, currency: "treasury" | "science", connected: boolean, ectx: EffectCtx): number {
  const modifiers = modifiersFrom(ownTileSources(effectTileOf(tile), ectx), (e) =>
    e.kind === "YieldMod" && e.currency === currency ? { delta: connected ? e.connected : e.enclave, stackKey: e.stackKey } : null,
  )
  if (modifiers.length === 0) return 0
  return resolveNumericWithLayers({ base: 0, modifiers }).value
}

function tileResourceTreasuryIncome(tile: ObservedTile, connected: boolean, ectx: EffectCtx): number {
  const mod = tile.terrain === "Land" ? tileYieldModOf(tile, "treasury", connected, ectx) : 0
  if (tile.feature !== "Resource") return mod
  const spec = observedResourceSpec(tile, ectx)
  return ((connected ? spec?.stableYield?.treasury : spec?.stableYield?.enclaveTreasury) ?? 0) + mod
}

/** 先着の資金見込み（地形の基礎＋資源スロット＋タイル・勢力の FirstArrivalYieldMod。エンジンの先着産出と同じ発生元）。 */
function firstArrivalYieldEstimate(
  tile: ObservedTile,
  currency: "treasury" | "science",
  ectx: EffectCtx,
  faction: readonly EffectSource[],
): number {
  if (tile.terrain !== "Land") return 0
  const spec = tile.feature === "Resource" ? observedResourceSpec(tile, ectx) : null
  const base: BaseInput[] = [
    {
      sourceKind: "base",
      sourceId: "base",
      labelKey: "base.firstArrival",
      value: currency === "treasury" ? ectx.config.firstArrivalIncome ?? 0 : 0,
    },
  ]
  const fromSlot = spec?.firstArrivalYield?.[currency] ?? 0
  if (fromSlot !== 0) base.push({ sourceKind: "resource", sourceId: "resource", labelKey: "resource", value: fromSlot })
  const sources = [...ownTileSources(effectTileOf(tile), ectx), ...factionSourcesWithScope(faction, ["tile", "connectedEmpire", "faction"])]
  return resolveFirstArrivalYieldBreakdown({ currency, base, sources }).value
}

const firstArrivalTreasuryEstimate = (tile: ObservedTile, v: Pick<View, "effectCtx" | "myFaction">): number =>
  firstArrivalYieldEstimate(tile, "treasury", v.effectCtx, v.myFaction)

/** 勢力（文明・紋章）の YieldMod（scope capital / connectedEmpire、首都 1 回）による手番あたりの産出。 */
function factionYieldPerTurn(faction: readonly EffectSource[], currency: "treasury" | "science", capitalConnected: boolean): number {
  const picked = factionSourcesWithScope(faction, ["capital", "connectedEmpire"])
  const modifiers = modifiersFrom(picked, (e) =>
    e.kind === "YieldMod" && e.currency === currency ? { delta: capitalConnected ? e.connected : e.enclave, stackKey: e.stackKey } : null,
  )
  if (modifiers.length === 0) return 0
  return resolveNumericWithLayers({ base: 0, modifiers }).value
}

function computeEconomicSnapshot(
  ctx: AiDecisionContext,
  me: PlayerId,
  treasury: number,
  myTechs: readonly TechId[],
  ectx: EffectCtx,
  myFaction: readonly EffectSource[],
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
    const res = tileResourceTreasuryIncome(tile, connected, ectx)
    const fac = hasEcon ? (connected ? config.economicFacilityIncome : config.economicFacilityEnclaveIncome) + (hasDomestic ? config.domesticFacilityBonus : 0) : 0
    estimatedTurnIncome += base + res + fac
  }
  estimatedTurnIncome += factionYieldPerTurn(myFaction, "treasury", connectedSet.has(ctx.topology.capitals[me]))

  const econConnected = obs.economicConnectedCounts[me] ?? connectedTiles.length
  const tilesNeeded = Math.max(0, config.economicVictoryTiles - econConnected)
  const treasuryTarget = getEconomicVictoryTreasury(config, me, myFaction)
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

// ---- M14-A2 Major 2: M10 互換の標準効果集合の判定 ----

/** 公開 Ruleset の文明効果のうち、M10 の評価式がそのまま扱える種類（勢力別設定に写像済みの効果）。 */
const STANDARD_CIVILIZATION_EFFECT_KINDS: ReadonlySet<EffectSpec["kind"]> = new Set<EffectSpec["kind"]>(["InitialTech", "VictoryThresholdMod", "FirstStepScout"])

/** M10 互換の基準タイル種表（M10_RULE_CONFIG 由来。毎回同じなので module-scope でキャッシュする）。 */
let m10TileSpecsCache: ReturnType<typeof tileSpecsOf> | null = null
function m10TileSpecs(): ReturnType<typeof tileSpecsOf> {
  if (m10TileSpecsCache === null) m10TileSpecsCache = tileSpecsOf({ config: M10_RULE_CONFIG })
  return m10TileSpecsCache
}

function sameFieldValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false
  return JSON.stringify(a) === JSON.stringify(b)
}

/** 2 つの効果が stackKey の違いを除いて実質同一か（kind・scope ?? "tile"・その他全キーの同値比較）。 */
function sameEffectIgnoringStackKey(actual: EffectSpec, expected: EffectSpec): boolean {
  if (actual.kind !== expected.kind) return false
  const scopeA = "scope" in actual ? actual.scope : undefined
  const scopeE = "scope" in expected ? expected.scope : undefined
  if ((scopeA ?? "tile") !== (scopeE ?? "tile")) return false
  const a = actual as unknown as Record<string, unknown>
  const e = expected as unknown as Record<string, unknown>
  const keys = new Set([...Object.keys(a), ...Object.keys(e)])
  for (const key of keys) {
    if (key === "stackKey" || key === "scope") continue
    if (!sameFieldValue(a[key], e[key])) return false
  }
  return true
}

/**
 * M14-A2: 公開 Ruleset・公開設定・観測の構造だけから、M10 互換の標準効果集合を超える拡張効果があるかを判定する純関数。
 * 島 ID・資源 ID・文明名の文字列は使わない。タイル種表は M10_RULE_CONFIG 由来の互換表と全キー・基礎産出・効果（stackKey 以外）で
 * 完全一致するときだけ標準とみなす。false なら M10 の評価式（従来経路）で候補を採点し、M10_RULE_CONFIG と同一の判断を返す。
 */
export function hasExtendedScoringEffects(ruleset: PublicRulesetView, config: PublicRuleConfig, obs: PlayerObservation): boolean {
  if (Object.values(ruleset.unitArchetypes).some((a) => a.effects.length > 0)) return true
  if (ruleset.ruinsPool.some((option) => option.effects.some((e) => e.kind === "GrantFactionEmblem"))) return true
  if ((obs.ownEmblems?.length ?? 0) > 0 || (obs.opponentEmblems?.length ?? 0) > 0) return true
  if (Object.values(ruleset.civilizations).some((civ) => civ.effects.some((e) => !STANDARD_CIVILIZATION_EFFECT_KINDS.has(e.kind)))) return true
  if (
    config.forestDefenseReduction !== M10_RULE_CONFIG.forestDefenseReduction ||
    config.hillAttackBonus !== M10_RULE_CONFIG.hillAttackBonus ||
    config.defenseFacilityReduction !== M10_RULE_CONFIG.defenseFacilityReduction
  ) {
    return true
  }
  const expectedSpecs = m10TileSpecs()
  if (Object.keys(ruleset.tileSpecs).length !== Object.keys(expectedSpecs).length) return true
  for (const [specId, expected] of Object.entries(expectedSpecs)) {
    const actual = ruleset.tileSpecs[specId]
    if (!actual) return true
    if ((actual.passable !== false) !== (expected.passable !== false)) return true
    const fa = actual.firstArrivalYield
    const fe = expected.firstArrivalYield
    if ((fa?.treasury ?? 0) !== (fe?.treasury ?? 0) || (fa?.science ?? 0) !== (fe?.science ?? 0)) return true
    const sa = actual.stableYield
    const se = expected.stableYield
    if (
      (sa?.treasury ?? 0) !== (se?.treasury ?? 0) ||
      (sa?.enclaveTreasury ?? 0) !== (se?.enclaveTreasury ?? 0) ||
      (sa?.science ?? 0) !== (se?.science ?? 0) ||
      (sa?.enclaveScience ?? 0) !== (se?.enclaveScience ?? 0)
    ) {
      return true
    }
    if (actual.effects.length !== expected.effects.length) return true
    for (let i = 0; i < expected.effects.length; i++) {
      if (!sameEffectIgnoringStackKey(actual.effects[i], expected.effects[i])) return true
    }
  }
  return false
}

function selectLandExplorer(
  ctx: AiDecisionContext,
  passability: Passability,
  passable: (t: TileId) => boolean,
  passableLand: (t: TileId) => boolean,
  toFoeCapital: ReadonlyMap<TileId, number>,
): { readonly unitId: UnitId | null; readonly toLandExpansion: ReadonlyMap<TileId, number> } {
  const activeUnits = Object.keys(ctx.ownUnits)
    .sort((x, y) => unitIndex(x) - unitIndex(y) || (x < y ? -1 : x > y ? 1 : 0))
    .map((id) => ctx.ownUnits[id])
    .filter((u) => u.hp > 0 && !u.newlyRecruited)
  if (activeUnits.length < 2) return { unitId: null, toLandExpansion: EMPTY_DISTANCES }

  const expansionTargets = ctx.topology.tileIds.filter((t) => {
    if (!passableLand(t)) return false
    const tile = tileOf(passability, t)
    return tile === undefined || tile.terrain === null || (tile.terrain === "Land" && tile.snapshot?.owner !== ctx.player)
  })
  if (expansionTargets.length === 0) return { unitId: null, toLandExpansion: EMPTY_DISTANCES }

  const toLandExpansion = multiSourceDistances(ctx.topology, expansionTargets, passableLand)
  const knownSeaTiles = ctx.topology.tileIds.filter((t) => tileOf(passability, t)?.terrain === "Sea")
  const toSea = multiSourceDistances(ctx.topology, knownSeaTiles, passable)

  const candidates = activeUnits.filter((u) => {
    if (tileOf(passability, u.pos)?.terrain === "Sea") return false
    if (u.visitedThisTurn.some((t) => tileOf(passability, t)?.terrain === "Sea")) return false
    return toLandExpansion.has(u.pos)
  })
  if (candidates.length === 0) return { unitId: null, toLandExpansion }

  const far = Number.POSITIVE_INFINITY
  candidates.sort((a, b) => {
    if (a.hasMovedThisTurn !== b.hasMovedThisTurn) return a.hasMovedThisTurn ? -1 : 1
    const seaA = toSea.get(a.pos) ?? far
    const seaB = toSea.get(b.pos) ?? far
    if (seaA !== seaB) return seaB - seaA
    const expA = toLandExpansion.get(a.pos) ?? far
    const expB = toLandExpansion.get(b.pos) ?? far
    if (expA !== expB) return expA - expB
    const foeA = toFoeCapital.get(a.pos) ?? far
    const foeB = toFoeCapital.get(b.pos) ?? far
    if (foeA !== foeB) return foeB - foeA
    const idxDiff = unitIndex(b.id) - unitIndex(a.id)
    if (idxDiff !== 0) return idxDiff
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })

  return { unitId: candidates[0].id, toLandExpansion }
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
  const passability: Passability = { obs, blocked, canSea, effectCtx: effectCtxOf(ctx) }
  const passable = (t: TileId): boolean => mayEnter(passability, t)
  const myCapital = ctx.topology.capitals[me]
  const foeCapital = ctx.topology.capitals[foe]
  const toMyCapital = distancesFrom(ctx.topology, myCapital, passable)
  const near = distancesFrom(ctx.topology, myCapital, () => true)
  const treasury = economy.shown ? economy.treasury : 0
  const effectCtx = effectCtxOf(ctx)
  const myFaction = observedFactionSources(ctx, me)
  const naval = profile === "naval" || profile === "naval_hybrid"
  const passableLand = (t: TileId): boolean => passable(t) && tileOf(passability, t)?.terrain !== "Sea"
  const toFoeCapital = distancesFrom(ctx.topology, foeCapital, passable)
  const landPlan =
    profile === "naval_hybrid"
      ? selectLandExplorer(ctx, passability, passable, passableLand, toFoeCapital)
      : { unitId: null, toLandExpansion: EMPTY_DISTANCES }
  return {
    ...passability,
    ctx,
    profile,
    config: ctx.config,
    effectCtx,
    // M14-A2: 拡張効果のない Ruleset（M10 と等価な島）は採点だけ従来経路に戻す。効果解決（effectCtx・myFaction）は常に ctx.ruleset を使う。
    // M16: playerAbilities 装備時は汎用評価経路を使う。
    ruleset:
      ctx.ruleset !== undefined &&
      ((ctx.playerAbilities?.A.length ?? 0) > 0 ||
        (ctx.playerAbilities?.B.length ?? 0) > 0 ||
        hasExtendedScoringEffects(ctx.ruleset, ctx.config, obs))
        ? ctx.ruleset
        : null,
    myFaction,
    remainingTurns: Math.max(0, ctx.config.maxTurns - obs.turn + 1),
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
    toFoeCapital,
    landToFoeCapital: naval ? distancesFrom(ctx.topology, foeCapital, passableLand) : EMPTY_DISTANCES,
    toMyCapital,
    capitalThreatened: enemies.some((e) => (near.get(e.pos) ?? Number.POSITIVE_INFINITY) <= 2),
    economic: profile === "economic" ? computeEconomicSnapshot(ctx, me, treasury, myTechs, effectCtx, myFaction) : null,
    naval,
    landExplorerUnitId: landPlan.unitId,
    toLandExpansion: landPlan.toLandExpansion,
    objective: buildObjectiveFocus(ctx, passable, passableLand, enemies),
  }
}

// ---- お題を狙う評価（#4・#9。pursueObjective のときだけ） ----

/** 既定の加算 VP（M15 の objectiveVpBonus）。お題の加点はカードの加算 VP をこれで割った倍率で伸縮する。 */
const OBJECTIVE_REFERENCE_VP = 12

/** お題ごとの加点（倍率 1、つまり加算 12VP のときの値）。 */
const OBJECTIVE_BONUS = {
  /** 撃破: 撃破できる攻撃。 */
  defeatKill: 45,
  /** 撃破: 倒しきれない攻撃（次の撃破の下ごしらえ）。 */
  defeatHit: 8,
  /** 撃破: 見えている敵部隊へ 1 歩近づく。 */
  defeatApproach: 6,
  /** 到達・奪取: 対象マスへ 1 歩近づく。 */
  goalApproach: 8,
  /** 到達: 自分の接続領土と対象マスを最短で結ぶ線上の未領有の陸を取る。 */
  reachChain: 14,
  /** 到達: 対象マスそのものを取る。 */
  reachGoal: 20,
  /** 奪取: 未保有の対象マスへ入る。 */
  captureGoal: 35,
  /** 奪取: 保有中の対象マスにいる部隊がそこを離れる（決着まで持ち続けるため）。 */
  captureLeaveHeld: -15,
  /** 奪取: 対象マスとその隣の敵部隊への攻撃。 */
  captureDefend: 20,
  /** 奪取: 保有中の対象マスに防衛施設を建てる。 */
  captureDefenseFacility: 15,
  /** 少数精鋭: 施設の数が足りないうちの建設。 */
  eliteFacility: 25,
  /** 少数精鋭: 自領が上限に達しているのにさらに陸を取る。 */
  eliteOverCap: -40,
} as const

/** 狙っているお題の評価材料（自勢力の観測だけから作る）。 */
interface ObjectiveFocus {
  readonly title: string
  readonly kind: ObjectiveCondition["kind"]
  /** 加算 VP に比例する倍率（既定の 12VP で 1、0〜3 に収める）。 */
  readonly scale: number
  /** 撃破: 残りの撃破数。 */
  readonly defeatsRemaining: number
  /** 撃破: 見えている敵部隊のマスからの距離。 */
  readonly toEnemies: ReadonlyMap<TileId, number>
  /** 到達・奪取: 対象マス（奪取で指定マスがなければ敵首都）。 */
  readonly goal: TileId | null
  /** 到達・奪取: 対象マスからの距離（観測上の通行可能マス経由）。 */
  readonly toGoal: ReadonlyMap<TileId, number>
  /** 到達: 接続領土と対象マスを最短で結ぶ陸マス（接続済みは除く）。 */
  readonly chain: ReadonlySet<TileId>
  /** 奪取: 対象マスか敵首都をすでに保有しているか。 */
  readonly goalHeld: boolean
  /** 少数精鋭: 観測上の自領の陸マス数と施設数、条件の上限・下限。 */
  readonly ownedLand: number
  readonly facilities: number
  readonly maxOwnedLand: number
  readonly minFacilities: number
}

function buildObjectiveFocus(
  ctx: AiDecisionContext,
  passable: (t: TileId) => boolean,
  passableLand: (t: TileId) => boolean,
  enemies: readonly ObservedUnit[],
): ObjectiveFocus | null {
  if (ctx.pursueObjective !== true) return null
  const own = ctx.observation.ownObjective
  if (own === undefined || own === null || own.chosen === null || own.completed) return null
  const card = own.chosen
  const obs = ctx.observation
  const me = ctx.player
  const foe = otherPlayer(me)
  const economy = obs.economy[me]
  const connected: readonly TileId[] = economy.shown ? economy.connectedTiles : [ctx.topology.capitals[me]]
  let ownedLand = 0
  let facilities = 0
  for (const tile of Object.values(obs.tiles)) {
    if (tile.visibility !== "Unexplored" && tile.terrain === "Land" && tile.snapshot?.owner === me) {
      ownedLand += 1
      facilities += tile.snapshot.facilities.length
    }
  }
  const base = {
    title: card.title,
    kind: card.condition.kind,
    scale: Math.min(3, Math.max(0, card.vpBonus / OBJECTIVE_REFERENCE_VP)),
    defeatsRemaining: 0,
    toEnemies: EMPTY_DISTANCES,
    goal: null,
    toGoal: EMPTY_DISTANCES,
    chain: new Set<TileId>(),
    goalHeld: false,
    ownedLand,
    facilities,
    maxOwnedLand: Number.POSITIVE_INFINITY,
    minFacilities: 0,
  }
  const cond = card.condition
  switch (cond.kind) {
    case "defeatEnemies": {
      const remaining = cond.count - obs.defeatedEnemyCount[me]
      if (remaining <= 0) return null
      return {
        ...base,
        defeatsRemaining: remaining,
        toEnemies: multiSourceDistances(
          ctx.topology,
          enemies.map((e) => e.pos),
          passable,
        ),
      }
    }
    case "connectTargetTile": {
      const goal = card.targetTile
      if (goal === null || connected.includes(goal)) return null
      const fromConnected = multiSourceDistances(ctx.topology, connected, passableLand)
      const fromGoal = distancesFrom(ctx.topology, goal, passableLand)
      const length = fromConnected.get(goal)
      const chain = new Set<TileId>()
      if (length !== undefined) {
        for (const [t, dc] of fromConnected) {
          if (dc === 0) continue
          if (dc + (fromGoal.get(t) ?? Number.POSITIVE_INFINITY) === length) chain.add(t)
        }
      }
      return { ...base, goal, toGoal: distancesFrom(ctx.topology, goal, passable), chain }
    }
    case "holdCapitalOrTargetTile": {
      const foeCapital = ctx.topology.capitals[foe]
      const goal = card.targetTile ?? foeCapital
      const goalHeld = obs.tiles[goal]?.snapshot?.owner === me || obs.tiles[foeCapital]?.snapshot?.owner === me
      return { ...base, goal, goalHeld, toGoal: distancesFrom(ctx.topology, goal, passable) }
    }
    case "compactEmpire":
      return { ...base, maxOwnedLand: cond.maxOwnedLandTiles, minFacilities: cond.minFacilities }
  }
}

/** お題の加点が効いた手の理由に添える注記。 */
function objectiveNote(v: View, bonus: number): string {
  return v.objective !== null && bonus !== 0 ? `（お題「${v.objective.title}」）` : ""
}

/** 移動 1 歩のお題の加点（StepMove の評価に足す）。 */
function objectiveMoveBonus(v: View, unit: AiOwnUnitDetail, toTile: TileId, tile: ObservedTile | undefined, notes: string[]): number {
  const f = v.objective
  if (f === null) return 0
  const claims = tile?.terrain === "Land" && tile.snapshot?.owner !== v.me
  const closer = (dist: ReadonlyMap<TileId, number>): number => {
    const before = dist.get(unit.pos)
    const after = dist.get(toTile)
    return before === undefined || after === undefined ? 0 : before - after
  }
  let bonus = 0
  switch (f.kind) {
    case "defeatEnemies":
      bonus = OBJECTIVE_BONUS.defeatApproach * closer(f.toEnemies)
      break
    case "connectTargetTile":
      bonus = OBJECTIVE_BONUS.goalApproach * closer(f.toGoal)
      if (claims && f.chain.has(toTile)) bonus += toTile === f.goal ? OBJECTIVE_BONUS.reachGoal : OBJECTIVE_BONUS.reachChain
      break
    case "holdCapitalOrTargetTile":
      if (f.goalHeld) {
        if (unit.pos === f.goal) bonus = OBJECTIVE_BONUS.captureLeaveHeld
      } else {
        bonus = OBJECTIVE_BONUS.goalApproach * closer(f.toGoal)
        if (toTile === f.goal && tile?.snapshot?.owner !== v.me) bonus += OBJECTIVE_BONUS.captureGoal
      }
      break
    case "compactEmpire":
      if (claims && f.ownedLand + 1 > f.maxOwnedLand) bonus = OBJECTIVE_BONUS.eliteOverCap
      break
  }
  const scaled = bonus * f.scale
  if (scaled !== 0) notes.push(`お題「${f.title}」`)
  return scaled
}

/** 攻撃（近接・射撃）のお題の加点。kills は観測上の予測で撃破できるか。 */
function objectiveAttackBonus(v: View, target: TileId, kills: boolean): number {
  const f = v.objective
  if (f === null) return 0
  switch (f.kind) {
    case "defeatEnemies":
      return (kills ? OBJECTIVE_BONUS.defeatKill : OBJECTIVE_BONUS.defeatHit) * f.scale
    case "holdCapitalOrTargetTile": {
      if (f.goal === null) return 0
      const nearGoal = target === f.goal || neighborsIn(v.ctx.topology, f.goal).includes(target)
      return nearGoal ? OBJECTIVE_BONUS.captureDefend * f.scale : 0
    }
    default:
      return 0
  }
}

/** 施設建設のお題の加点。 */
function objectiveFacilityBonus(v: View, facility: FacilityType, tile: ObservedTile): number {
  const f = v.objective
  if (f === null) return 0
  switch (f.kind) {
    case "compactEmpire":
      return f.facilities < f.minFacilities ? OBJECTIVE_BONUS.eliteFacility * f.scale : 0
    case "holdCapitalOrTargetTile":
      return f.goalHeld && facility === "Defense" && tile.id === f.goal ? OBJECTIVE_BONUS.captureDefenseFacility * f.scale : 0
    default:
      return 0
  }
}

/** 技術コスト（中世は文明・紋章の VictoryThresholdMod(finalTechCost) を反映。検証器と同じ発生元）。 */
const techCostOf = (v: View, tech: TechId): number => getTechCost(v.config, tech, v.me, v.myFaction)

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
    if (v.science < techCostOf(v, tech)) continue
    if (tech === "Medieval") {
      const reason = v.config.roundEndVictory ? "中世を解禁して科学勝利条件を達成（B手番末判定）" : "中世を解禁して即時の科学勝利"
      out.push({ command: { kind: "UnlockTech", tech }, score: SCIENCE_VICTORY_SCORE, reason })
      continue
    }
    let base = tech === "Combat" ? 55 : tech === "Domestic" ? 45 : 40
    if (v.naval && tech === "Navigation") base = 95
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
  if (v.naval) {
    if (!v.canSea && !v.myTechs.includes("Navigation")) {
      const navCost = techCostOf(v, "Navigation")
      if (v.science < navCost) {
        const reachesNav = v.science + v.config.additionalResearchSuccessScience >= navCost
        const score = (reachesNav ? 58 : 34) * v.w.research
        return [{ command: { kind: "AdditionalResearch" }, score: round(score), reason: "航海術の早期解禁に向けて追加研究を行う" }]
      }
    }
    if (v.canSea) {
      return [{ command: { kind: "AdditionalResearch" }, score: 8, reason: "海路展開優先のため追加研究は抑える" }]
    }
  }
  const cheapest = Math.min(
    ...TECH_IDS.filter((t) => !v.myTechs.includes(t)).map((t) => techCostOf(v, t)),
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
    return tile?.terrain === "Land" && tile.snapshot?.owner === v.me && !v.unitAtTile.has(t) && mayEnter(v, t)
  }
  const out: TileId[] = []
  if (ownLand(v.myCapital)) out.push(v.myCapital)
  for (const t of neighborsIn(v.ctx.topology, v.myCapital)) if (connected.has(t) && ownLand(t)) out.push(t)
  return out
}

/**
 * 自軍の観測済み接続領のタイル種と自勢力（文明・紋章）から、接続領全体に効く発生元（ConnectedCostDiscount・CombatAtkMod 等）。
 * エンジンの empireSources と同じ構成（接続領の connectedEmpire ＋ 勢力の faction / connectedEmpire）。
 */
function observedEmpireSources(v: View): EffectSource[] {
  const economy = v.obs.economy[v.me]
  if (!economy.shown) return []
  const tiles: Record<TileId, EffectTile> = {}
  for (const t of economy.connectedTiles) {
    const tile = tileOf(v, t)
    if (tile !== undefined && tile.visibility !== "Unexplored") tiles[t] = effectTileOf(tile)
  }
  return [
    ...connectedEmpireSources(tiles, Object.keys(tiles).map(Number), v.effectCtx),
    ...factionSourcesWithScope(v.myFaction, ["faction", "connectedEmpire"]),
  ]
}

/**
 * 徴兵の出現マス（塩ありのときだけ明示する）。首都が空いていれば首都（エンジンの既定と同じ）、
 * 埋まっていれば首都に隣接する候補を同点崩しと同じ並び（tileOrderOf）で選ぶ。
 */
function recruitTargetTile(v: View): TileId | undefined {
  if (v.ctx.tieBreakSalt === undefined) return undefined
  const tiles = recruitTiles(v)
  if (tiles.length === 0) return undefined
  if (tiles.includes(v.myCapital)) return v.myCapital
  return [...tiles].sort(tileOrderOf(v))[0]
}

function recruitCandidates(v: View): Scored[] {
  const target = recruitTargetTile(v)
  if (target === undefined) return recruitCandidatesUntargeted(v)
  return recruitCandidatesUntargeted(v).map((s) =>
    s.command.kind === "Recruit" ? { ...s, command: { kind: "Recruit" as const, targetTile: target } } : s,
  )
}

function recruitCandidatesUntargeted(v: View): Scored[] {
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
    const bonus = objectiveFacilityBonus(v, facility, tile)
    const score = facilityScore(v, facility, onCapital, tile, effectiveCost) + bonus
    if (score <= 0) continue
    out.push({
      command: { kind: "BuildFacility", unitId: unit.id, facility },
      score: round(score),
      reason: `${unit.id} がマス ${unit.pos} に ${facility} 施設を建設${objectiveNote(v, bonus)}`,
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
  if (v.naval) {
    switch (facility) {
      case "Economic":
        return v.canSea ? 4 : 10
      case "Science":
        return !v.canSea && v.science < techCostOf(v, "Navigation") ? 20 * v.w.scienceFacility : 0
      case "Defense":
        return onCapital && v.capitalThreatened ? 40 * v.w.defend : 0
    }
  }
  switch (facility) {
    case "Economic":
      return 20 * v.w.economy
    case "Science":
      return 20 * v.w.scienceFacility
    case "Defense":
      return (6 + (onCapital ? 10 : 0)) * v.w.defenseFacility + (onCapital && v.capitalThreatened ? 40 * v.w.defend : 0)
  }
}

// ---- 効果メタデータの汎用評価（M14-WP3。資源 ID・島 ID の文字列分岐を持たない） ----

/** 評価の見通し（残りターンのうち、効果の価値を数える上限）。 */
const EFFECT_HORIZON_TURNS = 6

/** 1 ターンあたりの資金・科学 1 の価値（プロファイル別）。 */
const currencyValue = (w: ProfileWeights, currency: "treasury" | "science"): number =>
  currency === "treasury" ? 0.5 * w.economy : 0.5 * Math.max(w.resource, w.research)

/**
 * 常在修飾・キーワード 1 件の、残りターンでの期待価値（勢力・接続領に効く場合）。
 * remainingTurns が 0 なら 0。YieldMod / FirstArrivalYieldMod は通貨価値×見通し、戦闘・回復・割引・閾値は戦術価値。
 */
function staticEffectValue(effect: EffectSpec, w: ProfileWeights, remainingTurns: number): number {
  const horizon = Math.min(Math.max(0, remainingTurns), EFFECT_HORIZON_TURNS)
  if (horizon === 0) return 0
  const frac = horizon / EFFECT_HORIZON_TURNS
  switch (effect.kind) {
    case "YieldMod":
      return Math.max(0, effect.connected) * horizon * currencyValue(w, effect.currency)
    case "FirstArrivalYieldMod":
      // 見通しの間に新たに領有する見込みのマス数（おおむね 2 ターンに 1 マス）。
      return Math.max(0, effect.amount) * Math.ceil(horizon / 2) * currencyValue(w, effect.currency)
    case "ConnectedCostDiscount":
      return Math.max(0, effect.discount) * (effect.target === "recruit" ? 2 * w.recruit : 2 * w.economy) * frac
    case "VictoryThresholdMod":
      return Math.max(0, -effect.delta) * (effect.target === "finalTechCost" ? 2 * w.tech : 1.5 * w.economy) * frac
    case "CombatAtkMod":
      return Math.max(0, effect.delta) * 6 * w.attack * frac
    case "CombatDefMod":
      return Math.max(0, effect.delta) * 6 * w.defend * frac
    case "CounterAtkMod":
      return Math.max(0, effect.delta) * 4 * w.defend * frac
    case "IgnoreTerrainDefense":
      return Math.max(0, effect.amount) * 4 * w.attack * frac
    case "AutoHealMod":
      return Math.max(0, effect.delta) * 3 * w.defend * frac
    case "TerrainRegenerate":
      return Math.max(0, effect.amount) * 2 * w.defend * frac
    case "CaptureHeal":
      return Math.max(0, effect.amount) * 2 * w.defend * frac
    case "RoadThresholdOverride":
      return 2 * w.expand * frac
    default:
      return 0
  }
}

/** 島の状態で、観測済みの陸マスを新たに領有したときのタイル種効果の期待価値（基礎産出・修飾・接続領効果）。 */
function islandTileOwnershipValue(v: View, tile: ObservedTile, adjConnected: boolean): number {
  if (v.ruleset === null || tile.terrain !== "Land") return 0
  const horizon = Math.min(Math.max(0, v.remainingTurns - 1), EFFECT_HORIZON_TURNS)
  const tv = currencyValue(v.w, "treasury")
  const sv = currencyValue(v.w, "science")
  const spec = tile.feature === "Resource" ? observedResourceSpec(tile, v.effectCtx) : null
  let value = 0
  // 先着（基礎の firstArrivalIncome を除く上乗せ分）。
  value += (firstArrivalYieldEstimate(tile, "treasury", v.effectCtx, v.myFaction) - (v.config.firstArrivalIncome ?? 0)) * tv
  value += firstArrivalYieldEstimate(tile, "science", v.effectCtx, v.myFaction) * sv
  // 安定産出（資源スロットの基礎産出＋scope tile の YieldMod）。
  const stableT = ((adjConnected ? spec?.stableYield?.treasury : spec?.stableYield?.enclaveTreasury) ?? 0) + tileYieldModOf(tile, "treasury", adjConnected, v.effectCtx)
  const stableS = ((adjConnected ? spec?.stableYield?.science : spec?.stableYield?.enclaveScience) ?? 0) + tileYieldModOf(tile, "science", adjConnected, v.effectCtx)
  value += (stableT * tv + stableS * sv) * horizon
  // 接続領全体に効く効果と、そのマスの道路化の閾値（足元の戦闘修飾は進入時の評価で別に見る）。
  for (const source of tileEffectSources(effectTileOf(tile), v.effectCtx)) {
    for (const e of source.effects) {
      if (e.kind === "YieldMod" || e.kind === "FirstArrivalYieldMod") continue
      if (e.kind === "RoadThresholdOverride" || scopeOf(e, "tile") === "connectedEmpire") value += staticEffectValue(e, v.w, v.remainingTurns)
    }
  }
  return value
}

/** 島の状態で、部隊がそのマスに立つことの戦術価値（足元の防御修飾・地形回復・占領回復）。 */
function islandStandingValue(v: View, unit: AiOwnUnitDetail, tile: ObservedTile): number {
  if (v.ruleset === null || tile.terrain !== "Land") return 0
  let value = 0
  const damaged = Math.max(0, v.config.initialHp - unit.hp)
  const archetype = resolveDefaultArchetype(v.ruleset)
  for (const e of archetype.effects) {
    if (e.kind === "TerrainRegenerate" && e.feature === tile.feature && damaged > 0) value += Math.min(e.amount, damaged) * 4 * v.w.defend
    if (e.kind === "CaptureHeal" && damaged > 0 && tile.snapshot?.owner !== v.me) value += Math.min(e.amount, damaged) * 3 * v.w.defend
  }
  const threatened = neighborsIn(v.ctx.topology, tile.id).some((n) => v.unitAtTile.get(n)?.owner === v.foe)
  if (threatened) {
    for (const source of ownTileSources(effectTileOf(tile), v.effectCtx)) {
      for (const e of source.effects) if (e.kind === "CombatDefMod") value += Math.max(0, e.delta) * 3 * v.w.caution
    }
  }
  return value
}

const combatOptionsOf = (v: View, unit: AiOwnUnitDetail): ObservedCombatOptions => ({
  attackerStationedAtTurnStart: unit.pos === unit.stationedAtTurnStart,
  ...(v.ctx.civilizationIds !== undefined ? { civilizationIds: v.ctx.civilizationIds } : {}),
  ...(v.ctx.playerAbilities !== undefined ? { playerAbilities: v.ctx.playerAbilities } : {}),
})

/** 島の状態の近接攻撃候補（観測と公開 Ruleset だけの戦闘予測 predictObservedMeleeCombat で評価）。 */
function islandMeleeCandidates(v: View, ruleset: PublicRulesetView, unit: AiOwnUnitDetail): Scored[] {
  const out: Scored[] = []
  for (const t of neighborsIn(v.ctx.topology, unit.pos)) {
    const enemy = v.unitAtTile.get(t)
    if (enemy === undefined || enemy.owner !== v.foe) continue
    if (!mayEnter(v, t)) continue
    const pred = predictObservedMeleeCombat(v.obs, ruleset, unit.id, t, combatOptionsOf(v, unit))
    if (pred === null) continue
    const damage = pred.firstStrike.value
    const kills = pred.defenderKilled
    const counter = pred.counter?.value ?? 0
    const command: AiCommand = { kind: "MeleeAttack", unitId: unit.id, targetTile: t }
    if (kills && t === v.foeCapital) {
      out.push({ command, score: CAPITAL_CAPTURE_SCORE, reason: `${unit.id} が敵首都 ${t} の部隊を撃破して進入` })
      continue
    }
    if (!kills && unit.hp <= counter) continue
    const target = tileOf(v, t)
    const guarding = (v.toMyCapital.get(t) ?? Number.POSITIVE_INFINITY) <= 2 ? 40 * v.w.defend : 0
    const base = kills ? 120 : 20 + 10 * damage - 8 * v.w.caution * counter
    const capture = kills && target !== undefined ? islandStandingValue(v, unit, target) : 0
    const uncertainty = pred.hasHiddenUncertainty ? 4 * v.w.caution : 0
    const bonus = objectiveAttackBonus(v, t, kills)
    const score = base * v.w.attack + guarding + (kills && hasDefense(target) ? 10 : 0) + capture - uncertainty + bonus
    if (score <= 0) continue
    out.push({
      command,
      score: round(score),
      reason:
        (kills ? `${unit.id} がマス ${t} の敵 ${enemy.id} を撃破` : `${unit.id} がマス ${t} の敵 ${enemy.id} を攻撃（予測 ${damage}）`) +
        objectiveNote(v, bonus),
    })
  }
  return out
}

/** 島の状態の長距離攻撃候補（predictObservedRangedCombat で評価）。 */
function islandRangedCandidates(v: View, ruleset: PublicRulesetView, unit: AiOwnUnitDetail): Scored[] {
  const out: Scored[] = []
  for (const t of tilesAtTopologyDistanceTwo(v.ctx.topology, unit.pos)) {
    const enemy = v.unitAtTile.get(t)
    if (enemy === undefined || enemy.owner !== v.foe) continue
    const pred = predictObservedRangedCombat(v.obs, ruleset, unit.id, t, combatOptionsOf(v, unit))
    if (pred === null) continue
    const damage = pred.firstStrike.value
    const kills = pred.defenderKilled
    const counter = pred.counter?.value ?? 0
    if (counter >= unit.hp) continue
    const guarding = (v.toMyCapital.get(t) ?? Number.POSITIVE_INFINITY) <= 2 ? 30 * v.w.defend : 0
    const base = kills ? 110 : 25 + 10 * damage
    const uncertainty = pred.hasHiddenUncertainty ? 4 * v.w.caution : 0
    const bonus = objectiveAttackBonus(v, t, kills)
    const score = base * v.w.attack + guarding - 10 * counter * v.w.caution - uncertainty + bonus
    if (score <= 0) continue
    out.push({
      command: { kind: "RangedAttack", unitId: unit.id, targetTile: t },
      score: round(score),
      reason:
        (kills ? `${unit.id} が距離 2 の敵 ${enemy.id} を射撃で撃破` : `${unit.id} が距離 2 の敵 ${enemy.id} を射撃（予測 ${damage}）`) +
        objectiveNote(v, bonus),
    })
  }
  return out
}

function meleeCandidates(v: View, unit: AiOwnUnitDetail): Scored[] {
  if (!canCommand(v, unit)) return []
  if (v.ruleset !== null) return islandMeleeCandidates(v, v.ruleset, unit)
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
    const damage = Math.max(1, myAttackPower + hillBonusOf(v, unit) + warPrepOf(unit) - forest - defense)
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
    const bonus = objectiveAttackBonus(v, t, kills)
    const score = base * v.w.attack + guarding + (kills && hasDefense(target) ? 10 : 0) + bonus
    if (score <= 0) continue
    out.push({
      command,
      score: round(score),
      reason: (kills ? `${unit.id} がマス ${t} の敵 ${enemy.id} を撃破` : `${unit.id} がマス ${t} の敵 ${enemy.id} を攻撃`) + objectiveNote(v, bonus),
    })
  }
  return out
}

function rangedCandidates(v: View, unit: AiOwnUnitDetail): Scored[] {
  if (!isReady(v, unit)) return []
  if (v.config.rangedRequiresCombatTech && !v.myTechs.includes("Combat")) return []
  if (v.ruleset !== null) return islandRangedCandidates(v, v.ruleset, unit)
  const out: Scored[] = []
  const here = tileOf(v, unit.pos)
  for (const t of tilesAtTopologyDistanceTwo(v.ctx.topology, unit.pos)) {
    const enemy = v.unitAtTile.get(t)
    if (enemy === undefined || enemy.owner !== v.foe) continue
    const target = tileOf(v, t)
    const forest = isForest(target) ? v.config.forestDefenseReduction : 0
    const defense = hasDefense(target) ? v.config.defenseFacilityReduction : 0
    const damage = Math.max(1, v.config.rangedAttackPower + hillBonusOf(v, unit) + warPrepOf(unit) - forest - defense)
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
    const bonus = objectiveAttackBonus(v, t, kills)
    const score = base * v.w.attack + guarding - 10 * counter * v.w.caution + bonus
    if (score <= 0) continue
    out.push({
      command: { kind: "RangedAttack", unitId: unit.id, targetTile: t },
      score: round(score),
      reason: (kills ? `${unit.id} が距離 2 の敵 ${enemy.id} を射撃で撃破` : `${unit.id} が距離 2 の敵 ${enemy.id} を射撃`) + objectiveNote(v, bonus),
    })
  }
  return out
}

function navalMoveAdjustment(
  v: View,
  unit: AiOwnUnitDetail,
  toTile: TileId,
  tile: ObservedTile | undefined,
  before: number,
  after: number,
  far: number,
  notes: string[],
): number {
  if (!Number.isFinite(before) || !Number.isFinite(after)) return 0
  if (v.canSea) {
    let delta = 0
    if (after < before) delta += (after <= 3 ? 24 : 16) * (before - after)
    if (tile?.terrain === "Sea" && after < before) {
      delta += 26
      const landBefore = v.landToFoeCapital.get(unit.pos) ?? far
      if (after < landBefore - 1) delta += 14
      notes.push("海路で敵首都へ急襲")
    }
    const curTile = tileOf(v, unit.pos)
    if (curTile?.terrain === "Sea" && tile?.terrain === "Land" && after < before) {
      delta += 22
      notes.push("海路から敵陣へ上陸")
    }
    if (before <= 4 && !v.capitalThreatened && after >= before && tile?.terrain === "Land") {
      delta -= 14
    }
    return delta
  }
  if (tile?.terrain === "Land" && after <= before) {
    const nearSea = neighborsIn(v.ctx.topology, toTile).some((n) => tileOf(v, n)?.terrain === "Sea")
    if (nearSea) return 8
  }
  return 0
}

function landExplorerMoveAdjustment(
  v: View,
  unit: AiOwnUnitDetail,
  toTile: TileId,
  tile: ObservedTile | undefined,
  landBefore: number,
  landAfter: number,
  far: number,
  notes: string[],
): number {
  if (tile?.terrain === "Sea") return -80
  let delta = 0
  const expBefore = v.toLandExpansion.get(unit.pos) ?? far
  const expAfter = v.toLandExpansion.get(toTile) ?? far
  if (Number.isFinite(expBefore) && Number.isFinite(expAfter) && expAfter < expBefore) {
    delta += 16 * (expBefore - expAfter)
  }
  if (tile === undefined || tile.terrain === null) {
    delta += 12
  } else if (tile.terrain === "Land" && tile.snapshot?.owner !== v.me) {
    delta += tile.snapshot?.owner === v.foe ? 20 : 14
    if (tile.feature === "Resource") delta += 10
    if (tile.feature === "Ruins" && tile.snapshot?.ruinsExplored !== true) delta += 10
  }
  if (Number.isFinite(landBefore) && Number.isFinite(landAfter) && landAfter < landBefore) {
    delta += 10 * (landBefore - landAfter)
  }
  if (delta > 0) notes.push("陸路で領土拡張")
  return delta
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
          if (v.economic !== null) {
            const firstT = firstArrivalTreasuryEstimate(tile, v)
            const connT = tileResourceTreasuryIncome(tile, true, v.effectCtx)
            const expectedT = firstT + connT * Math.max(0, v.economic.remainingTurns - 1)
            if (expectedT > v.config.firstArrivalIncome) score += expectedT * 2.5
          } else if (v.ruleset !== null) {
            // 島: 資源スロットの基礎産出と効果メタデータの価値（科学か資金かは効果の通貨で決まる）。
            score += 6 * v.w.resource
          } else {
            const resourceProvidesScience = v.config.resourceFirstArrivalScience > 0 || v.config.resourceScienceConnected > 0
            score += resourceProvidesScience ? 12 * v.w.resource : 10 * v.w.economy
          }
        }
        if (v.ruleset !== null) {
          const adjConnected = neighborsIn(v.ctx.topology, t).some((n) => (v.obs.economy[v.me].connectedTiles as readonly TileId[]).includes(n))
          const effectValue = islandTileOwnershipValue(v, tile, adjConnected)
          if (effectValue !== 0) {
            score += effectValue
            notes.push("効果を得る")
          }
        }
        if (tile.feature === "Ruins" && tile.snapshot?.ruinsExplored !== true) score += 30 * v.w.ruins
        if (v.economic !== null && owner === null) {
          const econ = v.economic
          const adjConnected = neighborsIn(v.ctx.topology, t).some((n) => econ.connectedSet.has(n))
          const expectedTileIncome = firstArrivalTreasuryEstimate(tile, v) + (adjConnected ? v.config.connectedIncome : v.config.enclaveIncome) * Math.max(0, econ.remainingTurns - 1)
          score += expectedTileIncome * 0.8 + (econ.tilesNeeded > 0 && adjConnected ? 18 : 0)
        }
        if (v.config.economicExcludeCapturedTiles && owner === null) {
          const econConnected = v.obs.economicConnectedCounts[v.me] ?? 0
          if (
            econConnected >= v.config.economicVictoryTiles - 3 &&
            econConnected < v.config.economicVictoryTiles &&
            v.treasury >= getEconomicVictoryTreasury(v.config, v.me, v.myFaction) * 0.5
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
      score += islandStandingValue(v, unit, tile)
    }
    score += objectiveMoveBonus(v, unit, t, tile, notes)
    // 敵首都への接近。
    const isLandExplorer = v.landExplorerUnitId === unit.id
    const distMap = isLandExplorer ? v.landToFoeCapital : v.toFoeCapital
    const before = distMap.get(unit.pos) ?? far
    const after = distMap.get(t) ?? far
    if (Number.isFinite(before) && Number.isFinite(after)) score += 7 * v.w.advance * (before - after)
    if (v.naval) {
      score += isLandExplorer
        ? landExplorerMoveAdjustment(v, unit, t, tile, before, after, far, notes)
        : navalMoveAdjustment(v, unit, t, tile, before, after, far, notes)
    }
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
  // 航海術の到達に届く科学と戦闘・資金バランスを重視する。
  naval: {
    treasury: 1.2,
    science: 1.6,
    heal: 1.5,
    slotThreshold: 10,
    techReach: 24,
    medievalReach: 40,
    economicReach: 30,
    tags: { combat: 2, science: 2 },
  },
  // A/B 比較の統制のため遺跡報酬重みは naval と同一にする。
  naval_hybrid: {
    treasury: 1.2,
    science: 1.6,
    heal: 1.5,
    slotThreshold: 10,
    techReach: 24,
    medievalReach: 40,
    economicReach: 30,
    tags: { combat: 2, science: 2 },
  },
}

/** 効果の値（未設定・不正値・負値は 0。ruins.ts の適用と同じ解釈）。 */
function effectAmount(option: RuinsRewardOption, key: "treasury" | "science" | "heal"): number {
  const value = (option.effects as Readonly<Record<string, unknown>> | undefined)?.[key]
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
}

interface EmblemEvaluation {
  /** 新たに得る紋章の常在効果の期待価値。 */
  readonly value: number
  /** 上限・重複で紋章の代わりに得る代替ボーナス（非紋章即時効果）の合計。 */
  readonly fallback: { readonly treasury: number; readonly science: number; readonly heal: number }
  readonly notes: readonly string[]
}

const NO_EMBLEM: EmblemEvaluation = { value: 0, fallback: { treasury: 0, science: 0, heal: 0 }, notes: [] }

/**
 * 候補の GrantFactionEmblem を、観測の自勢力の紋章（ownEmblems）と公開 Ruleset の emblemOverflowFallback だけから評価する。
 * 適用と同じ規則: 所持数が MAX_FACTION_EMBLEMS 以上、または同じ emblemId を所持済み（同じ候補内で先に得たものを含む）なら代替ボーナス。
 */
function evaluateEmblemGrants(option: RuinsRewardOption, context: AiDecisionContext, profile: AiProfile): EmblemEvaluation {
  const instant: readonly InstantEffectSpec[] = Array.isArray(option.instantEffects) ? option.instantEffects : []
  if (!instant.some((e) => e.kind === "GrantFactionEmblem")) return NO_EMBLEM
  const remainingTurns = Math.max(0, context.config.maxTurns - context.observation.turn + 1)
  const owned = new Set((context.observation.ownEmblems ?? []).map((e) => e.emblemId))
  const fallbackSpecs: readonly NonEmblemInstantEffectSpec[] = context.ruleset?.emblemOverflowFallback ?? []
  const amount = (x: number): number => (Number.isFinite(x) && x > 0 ? Math.floor(x) : 0)
  let value = 0
  let treasury = 0
  let science = 0
  let heal = 0
  const notes: string[] = []
  for (const e of instant) {
    if (e.kind !== "GrantFactionEmblem") continue
    if (owned.size >= MAX_FACTION_EMBLEMS || owned.has(e.emblemId)) {
      for (const f of fallbackSpecs) {
        if (f.kind === "GrantTreasury") treasury += amount(f.amount)
        else if (f.kind === "GrantScience") science += amount(f.amount)
        else heal += amount(f.amount)
      }
      notes.push(`紋章 ${e.emblemId} は代替ボーナス`)
      continue
    }
    owned.add(e.emblemId)
    value += staticEffectValue(e.effect, WEIGHTS[profile], remainingTurns)
    notes.push(`紋章 ${e.emblemId} を得る`)
  }
  return { value, fallback: { treasury, science, heal }, notes }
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
  const faction = observedFactionSources(context, player)
  const notes: string[] = []
  // M14: 三択カードの紋章。所持数が上限以上か同じ emblemId を所持済みなら、代替ボーナス（emblemOverflowFallback）の期待値で評価する。
  const emblem = evaluateEmblemGrants(option, context, profile)
  const treasury = effectAmount(option, "treasury") + emblem.fallback.treasury
  const science = effectAmount(option, "science") + emblem.fallback.science
  const healRequested = effectAmount(option, "heal") + emblem.fallback.heal
  notes.push(...emblem.notes)
  let score = treasury * w.treasury + science * w.science + emblem.value

  // 資金: 次の行動枠閾値に届くか（いま不足していて、この報酬で届く）。
  const nextThreshold = config.treasurySlotThresholds.find((t) => t > treasuryNow)
  if (treasury > 0 && nextThreshold !== undefined && treasuryNow + treasury >= nextThreshold) {
    score += w.slotThreshold
    notes.push(`資金が行動枠の閾値 ${nextThreshold} に届く`)
  }
  // 資金: 自力開拓接続数が閾値を満たしており、この報酬で経済勝利の目標資金に届く。
  const econTreasuryTarget = getEconomicVictoryTreasury(config, player, faction)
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
      const cost = getTechCost(config, t, player, faction)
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

  // 回復 / 戦支度（M16）: 負傷時は不足 HP まで回復（1撃圏内脱出を加点）。満タン時は戦支度を付与。
  if (healRequested > 0) {
    const unitId = obs.pendingRuinsChoice?.unitId
    const unit = unitId === undefined ? undefined : context.ownUnits[unitId]
    if (unit !== undefined && unit.hp < config.initialHp) {
      const heal = Math.max(0, Math.min(healRequested, config.initialHp - unit.hp))
      score += heal * w.heal
      if (heal > 0) notes.push(`${unitId} を ${heal} 回復`)
      if (heal > 0 && unit.hp <= config.attackPower && unit.hp + heal > config.attackPower) {
        score += 4 * w.heal
        notes.push("1撃圏内から回復")
      }
    } else if (unit !== undefined && (config.warPrepAttackBonus ?? 0) > 0 && (unit.warPrepBonus ?? 0) < config.warPrepAttackBonus) {
      const warPrepWeights: Readonly<Record<AiProfile, number>> = {
        balanced: 3.5,
        aggressive: 6,
        science: 1.5,
        economic: 1.5,
        naval: 3.5,
        naval_hybrid: 3.5,
      }
      score += warPrepWeights[profile] * config.warPrepAttackBonus
      notes.push(`${unitId} に戦支度(+${config.warPrepAttackBonus})`)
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

/** 位相グラフ上の最短距離（ホップ数）。地形は使わない非チート距離。 */
function topologyHopDistance(topology: AiBoardTopology, fromTiles: readonly TileId[], goal: TileId): number {
  if (fromTiles.includes(goal)) return 0
  const visited = new Set<TileId>(fromTiles)
  let frontier: TileId[] = [...fromTiles]
  let dist = 0
  while (frontier.length > 0) {
    dist += 1
    const next: TileId[] = []
    for (const t of frontier) {
      for (const n of topology.neighborsByTile[t] ?? []) {
        if (n === goal) return dist
        if (!visited.has(n)) {
          visited.add(n)
          next.push(n)
        }
      }
    }
    frontier = next
  }
  return 99
}

/** お題候補1枚の達成しやすさを観測だけから評価する（非チート・決定論）。 */
export function scoreObjectiveCard(
  card: ObjectiveCard,
  context: AiDecisionContext,
  profile: AiProfile = "balanced",
): { readonly score: number; readonly reason: string } {
  const obs = context.observation
  const p = context.player
  const enemy = otherPlayer(p)
  const unitPositions = Object.values(context.ownUnits)
    .filter((u) => u.hp > 0)
    .map((u) => u.pos)
  const ownEconomy = obs.economy[p]
  const connected = ownEconomy.shown ? ownEconomy.connectedTiles : [context.topology.capitals[p]]
  const baseVpWeight = Math.max(1, card.vpBonus)
  const cond = card.condition

  switch (cond.kind) {
    case "defeatEnemies": {
      const defeats = obs.defeatedEnemyCount[p]
      const remaining = Math.max(0, cond.count - defeats)
      const visibleEnemies = Object.values(obs.units).filter((u) => u.owner === enemy && u.hp > 0)
      const minEnemyDist =
        visibleEnemies.length === 0 || unitPositions.length === 0
          ? 6
          : Math.min(...visibleEnemies.map((u) => topologyHopDistance(context.topology, unitPositions, u.pos)))
      const profileBonus = profile === "aggressive" ? 14 : profile === "balanced" ? 4 : 0
      const score = baseVpWeight * 3 + (remaining === 0 ? 120 : defeats * 30 - remaining * 12) + Math.max(0, 6 - minEnemyDist) * 4 + profileBonus
      return { score, reason: `お題「${card.title}」を撃破見込みで評価（現在${defeats}/${cond.count}体）` }
    }
    case "connectTargetTile": {
      const target = card.targetTile
      if (target === null) return { score: baseVpWeight, reason: `お題「${card.title}」を標準評価` }
      if (connected.includes(target)) {
        return { score: baseVpWeight * 3 + 120, reason: `お題「${card.title}」はマス${target}へ接続済み` }
      }
      const distConn = topologyHopDistance(context.topology, connected, target)
      const distUnit = unitPositions.length > 0 ? topologyHopDistance(context.topology, unitPositions, target) : distConn
      const profileBonus = profile === "economic" || profile === "naval" || profile === "naval_hybrid" ? 8 : 2
      const score = baseVpWeight * 3 + Math.max(0, 8 - distConn) * 8 + Math.max(0, 6 - distUnit) * 5 + profileBonus
      return { score, reason: `お題「${card.title}」はマス${target}まで距離${distConn}` }
    }
    case "holdCapitalOrTargetTile": {
      const target = card.targetTile
      const enemyCap = context.topology.capitals[enemy]
      const targetTileState = target !== null ? obs.tiles[target] : undefined
      const ownsTarget = targetTileState?.snapshot?.owner === p
      const ownsEnemyCap = obs.tiles[enemyCap]?.snapshot?.owner === p
      if (ownsTarget || ownsEnemyCap) {
        return { score: baseVpWeight * 3 + 80, reason: `お題「${card.title}」の対象マスを保有中` }
      }
      const goal = target ?? enemyCap
      const distConn = topologyHopDistance(context.topology, connected, goal)
      const distUnit = unitPositions.length > 0 ? topologyHopDistance(context.topology, unitPositions, goal) : distConn
      const profileBonus = profile === "aggressive" ? 10 : 0
      const score = baseVpWeight * 3 + Math.max(0, 8 - distConn) * 6 + Math.max(0, 6 - distUnit) * 6 + profileBonus
      return { score, reason: `お題「${card.title}」の対象マス${goal}まで距離${distUnit}` }
    }
    case "compactEmpire": {
      let ownedLand = 0
      let facilities = 0
      for (const tile of Object.values(obs.tiles)) {
        if (tile.visibility !== "Unexplored" && tile.terrain === "Land" && tile.snapshot?.owner === p) {
          ownedLand += 1
          facilities += tile.snapshot.facilities.length
        }
      }
      const over = ownedLand - cond.maxOwnedLandTiles
      const profileBonus = profile === "science" ? 12 : profile === "economic" ? -8 : 0
      const score =
        over > 0
          ? baseVpWeight - over * 35 + facilities * 6
          : baseVpWeight * 3 + (cond.maxOwnedLandTiles - ownedLand) * 5 + facilities * 16 + profileBonus
      return { score, reason: `お題「${card.title}」を領土${ownedLand}/${cond.maxOwnedLandTiles}・施設${facilities}/${cond.minFacilities}で評価` }
    }
  }
}

/** お題選択フェーズ（ObjectiveChoice）で、観測に載った2候補から達成しやすい1枚を選ぶ。 */
function decideObjectiveChoice(context: AiDecisionContext, profile: AiProfile): AiDecision {
  const pending = context.observation.pendingObjectiveChoice
  if (pending === undefined || pending === null || pending.candidates.length === 0) {
    return {
      command: { kind: "ChooseObjective", choiceIndex: 0 },
      score: 0,
      reason: "お題候補が観測できないので 0 番を選ぶ",
      profile,
    }
  }
  let bestIndex = 0
  let bestEval = scoreObjectiveCard(pending.candidates[0], context, profile)
  for (let i = 1; i < pending.candidates.length; i++) {
    const ev = scoreObjectiveCard(pending.candidates[i], context, profile)
    if (ev.score > bestEval.score) {
      bestIndex = i
      bestEval = ev
    }
  }
  return {
    command: { kind: "ChooseObjective", choiceIndex: bestIndex },
    score: bestEval.score,
    reason: bestEval.reason,
    profile,
  }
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
  if (obs.phase === "ObjectiveChoice") return [decideObjectiveChoice(context, profile)]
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
  return decisions.sort(v.ctx.tieBreakSalt === undefined ? compareDecisions : compareDecisionsWith(tileOrderOf(v)))
}

/** 観測だけから 1 手を決める（決定論）。合法候補がなければ手番終了。遺跡報酬の選択フェーズでは ChooseRuinsReward を返す。 */
export function decideAiCommand(context: AiDecisionContext, profile: AiProfile = "balanced"): AiDecision {
  return rankAiCandidates(context, profile)[0]
}
