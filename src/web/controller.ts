// 画面の状態遷移（純粋ロジック）。DOM に触れず、エンジンの公開操作だけを呼ぶ。
// 1操作 = エンジンの1操作（stepUnit / attackUnit / endPlayerTurn）。画面は結果を描くだけ。
import {
  MAX_EQUIPPED_ABILITIES,
  validatePlayerAbilities,
} from "../core/civ-abilities.ts"
import type { CivAbilityId } from "../core/civ-abilities.ts"
import {
  additionalResearch,
  attackUnit,
  buildFacility,
  canBuildFacility,
  chooseObjective,
  chooseRuinsReward,
  createInitialState,
  createInitialStateFromIsland,
  endPlayerTurn,
  getAvailableAttacks,
  getAvailableMoves,
  getAvailableRangedTargets,
  getAvailableRecruitTiles,
  rangedAttackUnit,
  recruitUnit,
  stepUnit,
  unlockTech,
  validateAdditionalResearch,
  validateUnlockTech,
} from "../core/engine.ts"
import {
  AI_PROFILES,
  CIVILIZATION_IDS,
  applyCivilizationsToConfig,
  civilizationOfConfig,
  getCivilizationSpec,
  getEffectiveFacilityCost,
  getEffectiveRecruitCost,
  stepAiPlayer,
  MAX_AI_STEPS_PER_TURN,
} from "../core/engine.ts"
import type { AiCommand, AiDecision, AiProfile, CivilizationId, CommandResult, EngineState, ResourceVariant } from "../core/engine.ts"
import { aiTieBreakSaltOf, publicRulesetOf } from "../core/ai-runner.ts"
import type { SharedBuild } from "../core/build-code.ts"
import { AI_ENGINES, stepIsmctsAiPlayer } from "../core/ismcts-ai.ts"
import type { AiEngine } from "../core/ismcts-ai.ts"
import type { BreakdownEntry, EffectSource, EffectSpec } from "../core/effects.ts"
import type { GameEvent } from "../core/events.ts"
import { computeDefinitionRevision, projectPublicRuleset } from "../core/extension-types.ts"
import type { PublicRulesetView, ReplayRecord } from "../core/extension-types.ts"
import { getCoreIslandManifest } from "../core/islands/index.ts"
import {
  BOARD_ARCHETYPE_IDS,
  DEFAULT_BOARD_ARCHETYPE_ID,
  nextBoardSeed,
  normalizeBoardSeed,
  withGeneratedBoard,
} from "../core/board-generator.ts"
import type { BoardArchetypeId } from "../core/board-generator.ts"
import type { CoreIslandManifest } from "../core/extension-types.ts"
import type { IslandId } from "../core/islands/index.ts"
import { getBoardPreset } from "../core/map-graph.ts"
import {
  isEventObservableBy,
  observedResourceSlotIdOf,
  predictObservedMeleeCombat,
  predictObservedRangedCombat,
  projectEventsForPlayer,
  projectObservation,
  renumberVisibleSeq,
} from "../core/observation.ts"
import type { ObservationViewer, PlayerObservation } from "../core/observation.ts"
import { DEFAULT_RULE_CONFIG, buildRulesetFromRuleConfig, createRuleConfig, getEconomicVictoryTreasury, getFacilityCost, getTechCost } from "../core/ruleset.ts"
import type { RuleConfig } from "../core/ruleset.ts"
import type {
  BoardId,
  FacilityType,
  GameStatus,
  ObjectiveCard,
  ObjectiveProgress,
  PendingObjectiveChoice,
  PendingRuinsChoice,
  PlayerId,
  TechId,
  TileId,
  UnitId,
  VpBreakdown,
} from "../core/types.ts"
import { FACILITY_TYPES, PLAYER_IDS, SPREADABLE_TECHS, TECH_IDS, sortedUnitIds } from "../core/types.ts"
import { countConnectedAndEnclave } from "../core/supply.ts"
import { unitAt } from "../core/validation.ts"
import { computeVpBreakdown, countOwnedFacilities } from "../core/victory.ts"
import { getIslandFlavor, isFlavorIslandId } from "./flavors/index.ts"
import { interpretBoardKey, moveHexCursor } from "./keyboard.ts"
import type { Direction } from "./keyboard.ts"
import {
  formatAiStatusText,
  formatCommandRejection,
  formatEventMessage,
  formatObjectiveChoicePrompt,
  formatResourceVariantEffect,
  formatResourceVariantName,
  formatRuinsChoicePrompt,
  formatSystemMessage,
  observedFactionSourcesOf,
} from "./messages.ts"
import type { SystemMessage, UiHint } from "./messages.ts"

/** 盤面の縮尺段階（M6b-01）。 */
export const BOARD_ZOOM_PERCENTS = [50, 75, 100, 125, 150] as const
export type BoardZoomPercent = (typeof BOARD_ZOOM_PERCENTS)[number]
export type BoardZoom = "fit" | BoardZoomPercent
export const DEFAULT_BOARD_ZOOM: BoardZoom = "fit"

/** 画面から切り替えられる固定盤面（M8 で 6×6 を本番既定へ昇格）。7×7 は M3 の内海・半島型。 */
export const SELECTABLE_BOARDS = ["grid6x6_hex", "grid4x5_hex", "grid2x4_hex", "grid3x3_hex", "grid7x7_hex"] as const satisfies readonly BoardId[]

export type LogTone = "system" | "event" | "rejection"

export interface LogEntry {
  readonly tone: LogTone
  readonly turn: number
  /** 手番の勢力。画面の操作の記録は null。 */
  readonly player: PlayerId | null
  /** 完全文言。God・決着後・霧なしで読む。 */
  readonly text: string
  /**
   * 進行中の勢力別の文言（projectEventForViewer で視界外の補正内訳を伏せたイベントから formatEventMessage で作る。M5a-T04-fix1 S03）。
   * イベント以外の項目（拒否・画面の操作の記録）は持たない。
   */
  readonly textByViewer?: Readonly<Partial<Record<PlayerId, string>>>
  /** このログを読んでよい勢力（isEventObservableBy の結果）。God は常に読める。拒否は実行側だけ、画面の操作の記録は両方。 */
  readonly visibleTo: readonly PlayerId[]
  /** 決着後も本人のみ（および God）に限定して開示する秘匿ログの所有者（お題候補・捨て札など）。 */
  readonly privateTo?: PlayerId
}

/** 画面の視点。active は手番の勢力の視点に追従し、God は全公開。 */
export const VIEW_MODES = ["active", "A", "B", "God"] as const
export type ViewMode = (typeof VIEW_MODES)[number]

/** 対戦モード。AI が受け持つ勢力は playerIsAi で決まる。 */
export const MATCH_MODES = ["human-vs-human", "human-vs-ai", "ai-vs-human", "ai-vs-ai"] as const
export type MatchMode = (typeof MATCH_MODES)[number]

/** AI 自動進行の間隔（ミリ秒）。タイマー本体は main.ts が1つだけ持つ。 */
export const AI_AUTO_INTERVAL_MS = 250

export interface ObservedGameEvent {
  readonly event: GameEvent
  readonly visibleTo: readonly PlayerId[]
  readonly eventByViewer: Readonly<Partial<Record<PlayerId, GameEvent>>>
  /** 決着後も本人のみ（および God）に限定する秘匿イベントの所有者。 */
  readonly privateTo?: PlayerId
}

/** 直前に AI が打った手（思考理由を含む。表示してよいかは visibleAiStatus が決める）。 */
export interface LastAiDecision {
  readonly player: PlayerId
  readonly decision: AiDecision
  readonly fallback: boolean
}

/** 島の盤面の種類（Issue #12）。fixed=島の固定 6×6 盤面、generated=島の型＋シードの生成盤面。 */
export type BoardMode = "fixed" | "generated"
export const BOARD_MODES: readonly BoardMode[] = Object.freeze(["fixed", "generated"])
/** 生成盤面の既定シード（Issue #12 の検品帯の先頭）。 */
export const DEFAULT_GENERATED_BOARD_SEED = 20460000

/** 画面の段階（M14-WP6 の2ステップ導入）。archipelago=群島セレクト、setup=選択島のセットアップ、playing=本編。 */
export type AppScreen = "archipelago" | "setup" | "playing"

/** 島ごとの無印文明 ID（島選択時にここへリセットし、別島の文明の混在を構造的に防ぐ）。 */
export const ISLAND_NONE_CIVILIZATION: Readonly<Record<IslandId, string>> = Object.freeze({
  classic_mediterranean: "none",
  astral_sanctuary: "astral_none",
  ferro_cogs: "ferro_none",
  spore_veins: "spore_none",
})

export interface AppState {
  /** 2ステップ導入の画面段階。従来の createAppState({ boardId, config }) は "playing"。 */
  readonly screen: AppScreen
  /** 選択中の島。従来の盤面 ID 起動（互換経路）では null。 */
  readonly islandId: IslandId | null
  /** 開始以降に成功した操作（人間・AI）のコマンド列。ReplayRecord のエクスポート元。開始・やり直し・島切替でリセットする。 */
  readonly replayCommands: readonly AiCommand[]
  readonly boardId: BoardId
  /** Issue #12: 島の盤面の種類（互換経路では使わない）。既定 fixed。 */
  readonly boardMode: BoardMode
  /** Issue #12: 生成盤面の島の型。 */
  readonly boardArchetype: BoardArchetypeId
  /** Issue #12: 生成盤面のシード（uint32）。 */
  readonly boardSeed: number
  readonly game: EngineState
  readonly selectedUnitId: UnitId | null
  /** キーボードカーソルのあるマス。 */
  readonly cursorTile: TileId
  /** 不正な操作もそのままエンジンへ渡して、拒否文言を確認するモード。 */
  readonly uncheckedMode: boolean
  /** 海へ進入可（航路テスト）。true のとき RuleConfig.seaPassable を true にして開始する。 */
  readonly seaPassable: boolean
  /** 戦場の霧（RuleConfig.fogEnabled）。切り替えると同じ盤面を最初から始め直す。 */
  readonly fogEnabled: boolean
  /** 画面の視点。EngineState には影響しない。 */
  readonly viewMode: ViewMode
  /** 盤面の縮尺（カメラ設定。EngineState には影響しない）。 */
  readonly boardZoom: BoardZoom
  /** 再初期化の土台にする設定（既定は DEFAULT_RULE_CONFIG）。 */
  readonly baseConfig: RuleConfig
  /** 勢力ごとの選択文明（M9）。切り替えると同じ盤面を最初から始め直す。 */
  readonly civilizations: Readonly<Record<PlayerId, string>>
  /** 勢力ごとの装備文明能力（M16 / Issue #5）。空なら能力なし。 */
  readonly playerAbilities: Readonly<Record<PlayerId, readonly CivAbilityId[]>>
  /** 徴兵の配置先マスを選んでいる最中（候補が2マス以上のとき）。 */
  readonly recruiting: boolean
  /** 対戦モード（既定は人間 vs 人間）。 */
  readonly matchMode: MatchMode
  readonly aiProfile: AiProfile
  /** 対戦相手 AI の方式（Issue #6）。heuristic（既定）か、霧を守る限定情報 MCTS（ismcts）。対局中も切り替えられる。 */
  readonly aiEngine: AiEngine
  /** ISMCTS 用: AI 手番で最初に StepMove した部隊（手番が替わる・やり直し・モード切替でクリア）。 */
  readonly aiScoutFirstStep: UnitId | null
  /** AI 手番を約250ms間隔で自動進行するか。 */
  readonly aiAutoPlay: boolean
  /** AI 手番内に通行不能と分かった未探索マスの記憶（手番が替わる・やり直し・モード切替でクリア）。 */
  readonly aiBlockedUnexplored: readonly TileId[]
  readonly lastAiDecision: LastAiDecision | null
  readonly log: readonly LogEntry[]
  /** 直前の成功アクション/AI手で発生したイベント列（視点別に霧で射影済み）。 */
  readonly lastObservedEvents: readonly ObservedGameEvent[]
  /** lastObservedEvents が更新されるたびに増える連番。 */
  readonly lastEventBatchSeq: number
  /** 直前の操作でエンジンが拒否した理由（表示用の文）。 */
  readonly lastRejection: string | null
  /** エンジンへ渡さずに止めたときの案内。 */
  readonly hint: UiHint | null
}

export interface AvailableActions {
  readonly endTurn: boolean
  readonly deselect: boolean
  readonly canControlBoard: boolean
  /** 施設ごとの建設ボタンの活性。通常は選択中の部隊で建設できるとき、無制限モードは進行中なら常に true。 */
  readonly canBuild: Readonly<Record<FacilityType, boolean>>
  readonly canRecruit: boolean
  /** 現在の手番勢力の実効徴兵コスト（接続中の鉄バリエーションを反映）。 */
  readonly recruitCost: number
  /** 施設ごとの実効建設費（島の Ruleset・接続資源の割引を反映）。読み取り専用の視点では基準値。 */
  readonly facilityCosts: Readonly<Record<FacilityType, number>>
  /** 徴兵の配置候補（首都優先・ID 昇順）。 */
  readonly recruitCandidates: readonly TileId[]
  /** 候補がなく、徴兵すると不発になる（資金と行動枠は足りている）。 */
  readonly recruitMisfireReady: boolean
  /** 技術ごとの状態（技術パネル用）。 */
  readonly techs: Readonly<Record<TechId, TechStatus>>
  /** 追加研究ボタンの活性。通常は検証結果、無制限モードは進行中なら常に true。 */
  readonly canAdditionalResearch: boolean
  /** 遺跡報酬の選択待ちで、人間が候補を選べる（M5c-T04）。このとき通常操作はすべて無効。 */
  readonly inRuinsChoice: boolean
  /** 選べる遺跡の候補（観測射影の pendingRuinsChoice。相手視点・霧ありの AI 手番では null）。 */
  readonly pendingRuinsChoice: PendingRuinsChoice | null
  /** お題の選択待ちで、人間が候補を選べる（M15）。このとき通常操作はすべて無効。 */
  readonly inObjectiveChoice: boolean
  /** 選べるお題の候補（観測射影の pendingObjectiveChoice。相手視点・AI 手番では null）。 */
  readonly pendingObjectiveChoice: PendingObjectiveChoice | null
}

/** 手番の勢力から見た技術1つの状態。 */
export interface TechStatus {
  readonly unlocked: boolean
  readonly cost: number
  /** 解禁ボタンの活性。通常は検証結果、無制限モードは進行中なら常に true（未取得でも取得済みでも）。 */
  readonly canUnlock: boolean
  /** 前提技術を満たしている（中世のみ意味がある。他は常に true）。 */
  readonly prereqMet: boolean
  /** 世界初の解禁ターン。誰も解禁していなければ null。 */
  readonly firstUnlockedTurn: number | null
  /** 手番の勢力に伝播するターン。伝播しない（取得済み・未解禁・中世）なら null。 */
  readonly spreadTurn: number | null
  readonly spreadTurnsRemaining: number | null
}

const NEUTRAL_CIVILIZATIONS: Readonly<Record<PlayerId, CivilizationId>> = Object.freeze({ A: "none", B: "none" })

/** 既定設定に、海へ進入可・霧の有無・勢力別文明を重ねた設定。すべて既定なら DEFAULT_RULE_CONFIG そのもの。 */
export function configForState(
  seaPassable: boolean,
  fogEnabled = true,
  base: RuleConfig = DEFAULT_RULE_CONFIG,
  civilizations: Readonly<Record<PlayerId, CivilizationId>> = NEUTRAL_CIVILIZATIONS,
): RuleConfig {
  const withCivs = applyCivilizationsToConfig(base, civilizations)
  if (withCivs === DEFAULT_RULE_CONFIG && !seaPassable && fogEnabled) return DEFAULT_RULE_CONFIG
  return createRuleConfig({ ...withCivs, seaPassable, fogEnabled })
}

/** 勢力 player を AI が受け持つか。 */
export function playerIsAi(mode: MatchMode, player: PlayerId): boolean {
  return mode === "ai-vs-ai" || (mode === "human-vs-ai" && player === "B") || (mode === "ai-vs-human" && player === "A")
}

/** 進行中で、手番の勢力が AI。人間の操作は受け付けない。 */
export function isAiTurn(app: AppState): boolean {
  return app.game.status === "Playing" && playerIsAi(app.matchMode, app.game.activePlayer)
}

/** AI 自動進行のタイマーを予約してよいか（AI 手番・自動進行ON・進行中）。 */
export function shouldScheduleAiTimer(app: AppState): boolean {
  return app.aiAutoPlay && isAiTurn(app)
}

/**
 * 画面の視点の勢力。active は手番の勢力。ただし人間 vs AI では人間の勢力に固定し、
 * AI の手番が自動進行しても、画面が AI 側の視界・資金・科学・ログへ一瞬も切り替わらないようにする。
 */
export function effectiveViewer(app: AppState): ObservationViewer {
  if (app.viewMode !== "active") return app.viewMode
  if (app.matchMode === "human-vs-ai") return "A"
  if (app.matchMode === "ai-vs-human") return "B"
  return app.game.activePlayer
}

/** 手番の勢力でも God でもない視点で進行中、または AI の手番。盤面操作・行動ボタンを止め、相手手番の行動可能情報を出さない。 */
export function isReadOnlyView(app: AppState): boolean {
  const viewer = effectiveViewer(app)
  return (viewer !== "God" && viewer !== app.game.activePlayer && app.game.status === "Playing") || isAiTurn(app)
}

/** 現在の視点の観測射影。 */
export function observeApp(app: AppState): PlayerObservation {
  return projectObservation(app.game, effectiveViewer(app))
}

// ---- 霧非漏洩の戦闘予測（M14 B-04）と、観測だけから作る勢力の効果発生元 ----

/** 盤面・ボトムドックに出す戦闘予測。観測射影＋公開 Ruleset だけから作る（霧内の資源・非公開の紋章は入力に取らない）。 */
export interface CombatPredictionView {
  readonly kind: "melee" | "ranged"
  readonly firstStrike: number
  /** 反撃ダメージ。撃破予測・反撃なしなら null。 */
  readonly counter: number | null
  readonly defenderKilled: boolean
  /** 先制ダメージが不確定か（未探索防御効果・敵先制防御紋章など）。 */
  readonly firstStrikeUncertain: boolean
  /** 反撃ダメージが不確定か。 */
  readonly counterUncertain: boolean
  /** 観測に含まれない効果で結果が変わり得る（「?」や範囲表記の根拠）。 */
  readonly hasHiddenUncertainty: boolean
  readonly breakdown: readonly BreakdownEntry[]
  readonly counterBreakdown?: readonly BreakdownEntry[]
}

const legacyPublicRulesetCache = new WeakMap<object, PublicRulesetView>()

/**
 * 公開 Ruleset 射影。島の状態は rulesetDef の射影、互換経路（rulesetDef なし）は RuleConfig から作った互換 Ruleset の射影
 * （どちらも resourceVariants・rngSeed・revision を含まない）。
 */
export function publicRulesetForGame(game: EngineState): PublicRulesetView {
  if (game.rulesetDef !== undefined) return publicRulesetOf(game.rulesetDef)
  const cached = legacyPublicRulesetCache.get(game.config)
  if (cached !== undefined) return cached
  const built = Object.freeze(projectPublicRuleset(buildRulesetFromRuleConfig(game.config)))
  legacyPublicRulesetCache.set(game.config, built)
  return built
}

/** セットアップ時に公開される両勢力の文明 ID。 */
function publicCivilizationIds(game: EngineState): Readonly<Record<PlayerId, string>> {
  return game.civilizationIds ?? { A: civilizationOfConfig(game.config, "A"), B: civilizationOfConfig(game.config, "B") }
}

function observedFactionSources(game: EngineState, obs: PlayerObservation, player: PlayerId): EffectSource[] {
  return observedFactionSourcesOf(game, obs, player)
}

export interface OwnCombatInfo {
  readonly attackerStationedAtTurnStart: TileId
  readonly civilizationIds: Readonly<Record<PlayerId, string>>
  readonly playerAbilities?: Readonly<Record<PlayerId, readonly CivAbilityId[]>>
}

function hiddenSideCombatEffects(obs: PlayerObservation, ruleset: PublicRulesetView, owner: PlayerId): EffectSpec[] {
  const hidden: EffectSpec[] = []
  if (!obs.economy[owner].shown) {
    for (const spec of Object.values(ruleset.tileSpecs)) {
      for (const e of spec.effects) {
        if ("scope" in e && e.scope === "connectedEmpire") hidden.push(e)
      }
    }
  }
  const own = obs.viewer === "God" ? owner === "A" : owner === obs.viewer
  const emblems = own ? obs.ownEmblems : obs.opponentEmblems
  if (emblems === null) {
    for (const opt of ruleset.ruinsPool) {
      for (const e of opt.effects) {
        if (e.kind === "GrantFactionEmblem") hidden.push(e.effect)
      }
    }
  }
  return hidden
}

function hiddenAtkAffectsStrike(e: EffectSpec, strike: "melee_first" | "ranged_first" | "melee_counter" | "ranged_counter"): boolean {
  if (e.kind === "CombatAtkMod") {
    if (strike === "melee_first") return e.appliesTo === "melee_first" || e.appliesTo === "melee_all" || e.appliesTo === "all_first"
    if (strike === "ranged_first") return e.appliesTo === "ranged_first" || e.appliesTo === "all_first"
    return strike === "melee_counter" && e.appliesTo === "melee_all"
  }
  if (e.kind === "CounterAtkMod") return strike === "melee_counter" || strike === "ranged_counter"
  return e.kind === "IgnoreTerrainDefense"
}

function hiddenDefAffectsStrike(e: EffectSpec, strike: "melee_first" | "ranged_first" | "melee_counter" | "ranged_counter"): boolean {
  if (e.kind !== "CombatDefMod") return false
  return (e.appliesTo ?? "all") === "all" || strike === "melee_first" || strike === "ranged_first" || strike === "ranged_counter"
}

/**
 * 観測 obs・公開 Ruleset・公開自軍戦闘情報だけから戦闘を予測する共有入口（B-04）。
 * 対象マスが Visible でない、攻撃部隊が obs.units にない、または自分以外の部隊のときは null。
 */
export function predictCombatFromObservation(
  obs: PlayerObservation,
  ruleset: PublicRulesetView,
  kind: "melee" | "ranged",
  attackerId: UnitId,
  targetTile: TileId,
  ownCombatInfo: OwnCombatInfo,
): CombatPredictionView | null {
  if (obs.tiles[targetTile]?.visibility !== "Visible") return null
  if (!Object.hasOwn(obs.units, attackerId)) return null
  if (obs.viewer !== "God" && obs.units[attackerId].owner !== obs.viewer) return null
  const attackerObs = obs.units[attackerId]
  const defenderObs = Object.values(obs.units).find((u) => u.pos === targetTile && u.hp > 0)
  if (defenderObs === undefined || defenderObs.owner === attackerObs.owner) return null
  const options = {
    attackerStationedAtTurnStart: attackerObs.pos === ownCombatInfo.attackerStationedAtTurnStart,
    civilizationIds: ownCombatInfo.civilizationIds,
    ...(ownCombatInfo.playerAbilities !== undefined ? { playerAbilities: ownCombatInfo.playerAbilities } : {}),
  }
  const predicted =
    kind === "melee"
      ? predictObservedMeleeCombat(obs, ruleset, attackerId, targetTile, options)
      : predictObservedRangedCombat(obs, ruleset, attackerId, targetTile, options)
  if (predicted === null) return null
  const firstKind = kind === "melee" ? "melee_first" : "ranged_first"
  const counterKind = kind === "melee" ? "melee_counter" : "ranged_counter"
  const attackerTileHidden = obs.tiles[attackerObs.pos]?.visibility !== "Visible"
  const hiddenAtk = hiddenSideCombatEffects(obs, ruleset, attackerObs.owner)
  const hiddenDef = hiddenSideCombatEffects(obs, ruleset, defenderObs.owner)
  const firstStrikeUncertain =
    attackerTileHidden || hiddenAtk.some((e) => hiddenAtkAffectsStrike(e, firstKind)) || hiddenDef.some((e) => hiddenDefAffectsStrike(e, firstKind))
  const counterUncertain =
    firstStrikeUncertain ||
    (predicted.counter !== null &&
      (attackerTileHidden || hiddenDef.some((e) => hiddenAtkAffectsStrike(e, counterKind)) || hiddenAtk.some((e) => hiddenDefAffectsStrike(e, counterKind))))
  const hasHiddenUncertainty = firstStrikeUncertain || counterUncertain
  return {
    kind,
    firstStrike: predicted.firstStrike.value,
    counter: predicted.counter === null ? null : predicted.counter.value,
    defenderKilled: predicted.defenderKilled,
    firstStrikeUncertain,
    counterUncertain,
    hasHiddenUncertainty,
    breakdown: predicted.firstStrike.breakdown,
    ...(predicted.counter === null ? {} : { counterBreakdown: predicted.counter.breakdown }),
  }
}

/** 観測 obs と公開 Ruleset だけから、攻撃部隊 attackerId の targetTile への戦闘を予測する。非 Visible・非公開標的・自軍外は null。 */
export function buildCombatPrediction(
  game: EngineState,
  obs: PlayerObservation,
  kind: "melee" | "ranged",
  attackerId: UnitId,
  targetTile: TileId,
): CombatPredictionView | null {
  if (obs.tiles[targetTile]?.visibility !== "Visible") return null
  if (!Object.hasOwn(obs.units, attackerId)) return null
  if (obs.viewer !== "God" && obs.units[attackerId].owner !== obs.viewer) return null
  const attacker = game.units[attackerId]
  return predictCombatFromObservation(obs, publicRulesetForGame(game), kind, attackerId, targetTile, {
    attackerStationedAtTurnStart: attacker.stationedAtTurnStart,
    civilizationIds: publicCivilizationIds(game),
    ...(game.playerAbilities !== undefined ? { playerAbilities: game.playerAbilities } : {}),
  })
}

/** 表示用: 長距離の予測先制ダメージ。予測不能または先制ダメージが不確定なら "?"。 */
function predictRangedFirstStrike(game: EngineState, obs: PlayerObservation, attackerId: UnitId, targetTile: TileId): number | "?" {
  const predicted = buildCombatPrediction(game, obs, "ranged", attackerId, targetTile)
  return predicted === null || predicted.firstStrikeUncertain ? "?" : predicted.firstStrike
}

function predictSelection(app: AppState, targetTile: TileId, kind: "melee" | "ranged" | "auto"): CombatPredictionView | null {
  const selected = app.selectedUnitId
  if (selected === null || app.game.status !== "Playing" || isReadOnlyView(app)) return null
  const obs = observeApp(app)
  const unit = obs.units[selected]
  if (unit === undefined) return null
  const resolved = kind === "auto" ? (app.game.board.graph.neighbors(unit.pos).includes(targetTile) ? "melee" : "ranged") : kind
  return buildCombatPrediction(app.game, obs, resolved, selected, targetTile)
}

/** 選択部隊から targetTile への近接戦闘予測（観測＋公開 Ruleset のみ）。 */
export function predictSelectionMelee(app: AppState, targetTile: TileId): CombatPredictionView | null {
  return predictSelection(app, targetTile, "melee")
}

/** 選択部隊から targetTile への長距離戦闘予測（観測＋公開 Ruleset のみ）。 */
export function predictSelectionRanged(app: AppState, targetTile: TileId): CombatPredictionView | null {
  return predictSelection(app, targetTile, "ranged")
}

/** 選択部隊から targetTile への戦闘予測。隣接なら近接、それ以外は長距離。 */
export function predictSelectionCombat(app: AppState, targetTile: TileId): CombatPredictionView | null {
  return predictSelection(app, targetTile, "auto")
}

/**
 * 開始以降の操作を ReplayRecord として書き出す。島で開始した状態（islandId あり）だけ。互換経路は null。
 * rulesetRevision / scenarioRevision は内容から再計算した値で、replayRecord の照合にそのまま通る。
 */
export function exportReplayRecord(app: AppState): ReplayRecord | null {
  if (app.islandId === null) return null
  if (app.game.status !== "Finished" && app.viewMode !== "God") return null
  const { ruleset, scenario } = islandManifestOf(app.islandId, app)
  return {
    schemaVersion: 1,
    islandId: app.islandId,
    rulesetId: ruleset.id,
    rulesetRevision: computeDefinitionRevision(ruleset),
    scenarioId: scenario.id,
    scenarioRevision: computeDefinitionRevision(scenario),
    civA: app.civilizations.A,
    civB: app.civilizations.B,
    ...(app.playerAbilities.A.length > 0 ? { abilitiesA: [...app.playerAbilities.A] } : {}),
    ...(app.playerAbilities.B.length > 0 ? { abilitiesB: [...app.playerAbilities.B] } : {}),
    rngSeed: app.game.config.rngSeed,
    ...(app.boardMode === "generated" ? { generatedBoard: { archetypeId: app.boardArchetype, seed: app.boardSeed } } : {}),
    commands: app.replayCommands,
  }
}

/**
 * 人間がいま遺跡報酬を選べる（M5c-T04）。観測射影（phase・pendingRuinsChoice）だけで判定する。
 * 相手視点・霧ありの AI 手番では観測が PlayerTurn・null に正規化されるので、常に false になり何も漏れない。
 */
function pendingRuinsChoiceOf(app: AppState): PendingRuinsChoice | null {
  if (app.game.status !== "Playing" || isReadOnlyView(app)) return null
  const observation = observeApp(app)
  return observation.phase === "RuinsRewardChoice" ? observation.pendingRuinsChoice : null
}

/** 選択フェーズ中の通常操作を止める。無制限入力テストモードはエンジンの拒否文言（WrongPhase）を確かめるため通す。 */
function ruinsChoiceBlock(state: AppState): AppState | null {
  if (state.uncheckedMode) return null
  if (pendingObjectiveChoiceOf(state) !== null) {
    return { ...state, recruiting: false, lastRejection: null, hint: { kind: "ObjectiveChoicePending" } }
  }
  if (pendingRuinsChoiceOf(state) !== null) {
    return { ...state, recruiting: false, lastRejection: null, hint: { kind: "RuinsChoicePending" } }
  }
  return null
}

/**
 * 人間がいまお題を選べる（M15）。観測射影（phase・pendingObjectiveChoice）だけで判定する。
 * 相手視点・AI 手番では観測が PlayerTurn・null に正規化されるので、常に null になり何も漏れない。
 */
function pendingObjectiveChoiceOf(app: AppState): PendingObjectiveChoice | null {
  if (app.game.status !== "Playing" || isReadOnlyView(app)) return null
  const observation = observeApp(app)
  return observation.phase === "ObjectiveChoice" ? (observation.pendingObjectiveChoice ?? null) : null
}

/** 画面に出す選択待ちのお題（モーダル用）。選べないときは null。 */
export interface VisibleObjectiveChoice {
  readonly pending: PendingObjectiveChoice
  readonly prompt: string
}

export function visibleObjectiveChoice(app: AppState): VisibleObjectiveChoice | null {
  const pending = pendingObjectiveChoiceOf(app)
  return pending === null ? null : { pending, prompt: formatObjectiveChoicePrompt(pending) }
}

/** 画面に出す選択待ちの遺跡（パネル用）。選べないときは null。案内文は観測射影の保留から作る。 */
export interface VisibleRuinsChoice {
  readonly pending: PendingRuinsChoice
  readonly prompt: string
}

export function visibleRuinsChoice(app: AppState): VisibleRuinsChoice | null {
  const pending = pendingRuinsChoiceOf(app)
  return pending === null ? null : { pending, prompt: formatRuinsChoicePrompt(pending, app.game.activePlayer) }
}

/** 視点を切り替える。EngineState は変えない。 */
export function setViewMode(state: AppState, viewMode: ViewMode): AppState {
  return state.viewMode === viewMode ? state : { ...state, viewMode }
}

/** 縮尺を切り替える。EngineState は変えない。同じ縮尺なら同一参照。 */
export function setBoardZoom(state: AppState, boardZoom: BoardZoom): AppState {
  return state.boardZoom === boardZoom ? state : { ...state, boardZoom }
}

/** 段階遷移の移り先。移れなければ null。fit のときは実効倍率（既定75）を基準に、逆方向へ飛ばない。 */
function nextZoomPercent(current: BoardZoom, direction: "in" | "out", effectivePercent?: number): BoardZoomPercent | null {
  const anchor = current === "fit" ? (effectivePercent !== undefined && Number.isFinite(effectivePercent) && effectivePercent > 0 ? effectivePercent : 75) : current
  if (direction === "in") return BOARD_ZOOM_PERCENTS.find((p) => p > anchor) ?? null
  return [...BOARD_ZOOM_PERCENTS].reverse().find((p) => p < anchor) ?? null
}

export function canStepBoardZoom(current: BoardZoom, direction: "in" | "out", effectivePercent?: number): boolean {
  return nextZoomPercent(current, direction, effectivePercent) !== null
}

export function stepBoardZoom(current: BoardZoom, direction: "in" | "out", effectivePercent?: number): BoardZoom {
  return nextZoomPercent(current, direction, effectivePercent) ?? current
}

export function availableActions(state: AppState): AvailableActions {
  const { game } = state
  const pendingChoice = pendingRuinsChoiceOf(state)
  const pendingObjective = pendingObjectiveChoiceOf(state)
  // 遺跡報酬・お題の選択フェーズ（行動枠0）では、候補を選ぶまで通常の操作をすべて止める。
  const playing = game.status === "Playing" && !isReadOnlyView(state) && pendingChoice === null && pendingObjective === null
  const selected = state.selectedUnitId
  const canBuild = Object.fromEntries(
    FACILITY_TYPES.map((facility) => [
      facility,
      playing && (state.uncheckedMode || (selected !== null && canBuildFacility(game, selected, facility))),
    ]),
  ) as Record<FacilityType, boolean>
  const recruitCandidates = playing ? getAvailableRecruitTiles(game) : []
  const player = game.activePlayer
  const obs = observeApp(state)
  const economyShown = obs.economy[player].shown
  const recruitCost = economyShown ? getEffectiveRecruitCost(game, player) : game.config.recruitCost
  const affordable = playing && game.remainingSlots >= 1 && game.treasury[player] >= recruitCost
  const sources = observedFactionSources(game, obs, player)
  const facilityCosts = Object.fromEntries(
    FACILITY_TYPES.map((facility) => [facility, economyShown ? getEffectiveFacilityCost(game, player, facility) : getFacilityCost(game.config, facility)]),
  ) as Record<FacilityType, number>
  const techs = Object.fromEntries(
    TECH_IDS.map((tech): [TechId, TechStatus] => {
      const unlocked = game.techs[player].includes(tech)
      const first = game.techFirstUnlockedTurn[tech]
      const spreads = !unlocked && first !== null && (SPREADABLE_TECHS as readonly TechId[]).includes(tech)
      const spreadTurn = spreads ? first + game.config.techSpreadDelayTurns : null
      const owned = SPREADABLE_TECHS.filter((t) => game.techs[player].includes(t)).length
      return [
        tech,
        {
          unlocked,
          cost: getTechCost(game.config, tech, player, sources),
          canUnlock: playing && (state.uncheckedMode || validateUnlockTech(game, tech).ok),
          prereqMet: tech !== "Medieval" || owned >= game.config.medievalRequiredTechs,
          firstUnlockedTurn: first,
          spreadTurn,
          spreadTurnsRemaining: spreadTurn === null ? null : Math.max(0, spreadTurn - game.turn),
        },
      ]
    }),
  ) as Record<TechId, TechStatus>
  return {
    endTurn: playing,
    techs,
    canAdditionalResearch: playing && (state.uncheckedMode || validateAdditionalResearch(game).ok),
    deselect: playing && (state.selectedUnitId !== null || state.recruiting),
    canControlBoard: playing,
    canBuild,
    canRecruit: playing && (state.uncheckedMode || affordable),
    recruitCost,
    facilityCosts,
    recruitCandidates,
    recruitMisfireReady: affordable && recruitCandidates.length === 0,
    inRuinsChoice: pendingChoice !== null,
    pendingRuinsChoice: pendingChoice,
    inObjectiveChoice: pendingObjective !== null,
    pendingObjectiveChoice: pendingObjective,
  }
}

/** 手番の勢力の最初の生存部隊のマス（動的ユニット込み）。いなければ現在位置。 */
function firstUnitTile(game: EngineState, fallback: TileId): TileId {
  const id = sortedUnitIds(game.units).find((u) => game.units[u].owner === game.activePlayer && game.units[u].hp > 0)
  return id === undefined ? fallback : game.units[id].pos
}

function systemEntry(game: EngineState, message: SystemMessage): LogEntry {
  return { tone: "system", turn: game.turn, player: null, text: formatSystemMessage(message), visibleTo: PLAYER_IDS }
}

interface StartOptions {
  readonly boardId: BoardId
  readonly unchecked: boolean
  readonly seaPassable: boolean
  readonly fogEnabled: boolean
  readonly viewMode: ViewMode
  readonly boardZoom: BoardZoom
  readonly baseConfig: RuleConfig
  readonly civilizations: Readonly<Record<PlayerId, string>>
  readonly playerAbilities: Readonly<Record<PlayerId, readonly CivAbilityId[]>>
  readonly matchMode: MatchMode
  readonly aiProfile: AiProfile
  readonly aiEngine: AiEngine
  readonly aiAutoPlay: boolean
  readonly islandId: IslandId | null
  readonly screen: AppScreen
  readonly boardMode: BoardMode
  readonly boardArchetype: BoardArchetypeId
  readonly boardSeed: number
}

/** 島の盤面設定（Issue #12）。 */
interface IslandBoardChoice {
  readonly boardMode: BoardMode
  readonly boardArchetype: BoardArchetypeId
  readonly boardSeed: number
}

/** 島のマニフェスト（生成盤面なら Scenario だけを差し替えたもの）。 */
function islandManifestOf(islandId: IslandId, board: IslandBoardChoice): CoreIslandManifest {
  const base = getCoreIslandManifest(islandId)
  return board.boardMode === "generated" ? withGeneratedBoard(base, { archetypeId: board.boardArchetype, seed: board.boardSeed }) : base
}

/** 現在の島対局のマニフェスト（互換経路は null）。 */
export function currentIslandManifest(app: AppState): CoreIslandManifest | null {
  return app.islandId === null ? null : islandManifestOf(app.islandId, app)
}

/** 島の初期状態（マニフェスト由来。霧・海進入・勝利閾値などは島の Ruleset が決める）。 */
function createIslandGame(
  islandId: IslandId,
  civilizations: Readonly<Record<PlayerId, string>>,
  playerAbilities: Readonly<Record<PlayerId, readonly CivAbilityId[]>>,
  board: IslandBoardChoice,
): EngineState {
  return createInitialStateFromIsland(islandManifestOf(islandId, board), {
    civA: civilizations.A,
    civB: civilizations.B,
    ...(playerAbilities.A.length > 0 ? { abilitiesA: playerAbilities.A } : {}),
    ...(playerAbilities.B.length > 0 ? { abilitiesB: playerAbilities.B } : {}),
  })
}

function buildState(o: StartOptions, log: (game: EngineState) => readonly LogEntry[]): AppState {
  const game =
    o.islandId === null
      ? createInitialState(o.boardId, configForState(o.seaPassable, o.fogEnabled, o.baseConfig, o.civilizations as Readonly<Record<PlayerId, CivilizationId>>))
      : createIslandGame(o.islandId, o.civilizations, o.playerAbilities, o)
  return {
    screen: o.screen,
    islandId: o.islandId,
    replayCommands: [],
    boardId: game.boardId,
    boardMode: o.boardMode,
    boardArchetype: o.boardArchetype,
    boardSeed: o.boardSeed,
    game,
    selectedUnitId: null,
    cursorTile: firstUnitTile(game, 0),
    uncheckedMode: o.unchecked,
    seaPassable: o.islandId === null ? o.seaPassable : game.config.seaPassable,
    fogEnabled: o.islandId === null ? o.fogEnabled : game.config.fogEnabled,
    viewMode: o.viewMode,
    boardZoom: o.boardZoom,
    baseConfig: o.baseConfig,
    civilizations: o.civilizations,
    playerAbilities: o.playerAbilities,
    recruiting: false,
    matchMode: o.matchMode,
    aiProfile: o.aiProfile,
    aiEngine: o.aiEngine,
    aiScoutFirstStep: null,
    aiAutoPlay: o.aiAutoPlay,
    aiBlockedUnexplored: [],
    lastAiDecision: null,
    log: log(game),
    lastObservedEvents: [],
    lastEventBatchSeq: 0,
    lastRejection: null,
    hint: null,
  }
}

function startGame(state: AppState, overrides: Partial<StartOptions>, message: (label: string) => SystemMessage): AppState {
  const o: StartOptions = {
    boardId: state.boardId,
    unchecked: state.uncheckedMode,
    seaPassable: state.seaPassable,
    fogEnabled: state.fogEnabled,
    viewMode: state.viewMode,
    boardZoom: state.boardZoom,
    baseConfig: state.baseConfig,
    civilizations: state.civilizations,
    playerAbilities: state.playerAbilities,
    matchMode: state.matchMode,
    aiProfile: state.aiProfile,
    aiEngine: state.aiEngine,
    aiAutoPlay: state.aiAutoPlay,
    islandId: state.islandId,
    screen: state.screen,
    boardMode: state.boardMode,
    boardArchetype: state.boardArchetype,
    boardSeed: state.boardSeed,
    ...overrides,
  }
  const label = o.islandId === null ? getBoardPreset(o.boardId).label : getIslandFlavor(o.islandId).title
  return buildState(o, (game) => [systemEntry(game, message(label))])
}

export interface CreateAppOptions {
  readonly boardId?: BoardId
  readonly seaPassable?: boolean
  readonly fogEnabled?: boolean
  readonly viewMode?: ViewMode
  readonly boardZoom?: BoardZoom
  readonly matchMode?: MatchMode
  readonly aiProfile?: AiProfile
  /** 対戦相手 AI の方式（Issue #6。既定 heuristic）。 */
  readonly aiEngine?: AiEngine
  readonly aiAutoPlay?: boolean
  /** 土台の設定（例: M4B_RULE_CONFIG は霧なし）。fogEnabled / seaPassable は設定の値に従う。 */
  readonly config?: RuleConfig
  /** 勢力ごとの選択文明（M9）。省略時は config から逆引き（既定は none）。島開始では島の文明 ID。 */
  readonly civilizations?: Partial<Record<PlayerId, string>>
  /** 勢力ごとの装備文明能力（M16 / Issue #5）。 */
  readonly playerAbilities?: Partial<Record<PlayerId, readonly CivAbilityId[]>>
  /** 島で開始する（M14-WP6）。指定すると createInitialStateFromIsland で初期化し、boardId・config は無視する。 */
  readonly islandId?: IslandId
  /** 開始時の画面段階。島指定なしの互換経路は既定 "playing"、島指定は既定 "playing"（ブラウザ起動は "archipelago" を渡す）。 */
  readonly screen?: AppScreen
  /** Issue #12: 島の盤面の種類（既定 fixed）・生成盤面の型（既定 chokepoint_archipelago）・シード。 */
  readonly boardMode?: BoardMode
  readonly boardArchetype?: BoardArchetypeId
  readonly boardSeed?: number
}

/** 記録を持たない開始状態。第1引数は盤面 ID、またはオプション（config で M4B_RULE_CONFIG などを指定できる）。 */
export function createAppState(boardOrOptions: BoardId | CreateAppOptions = "grid6x6_hex", seaPassableArg = false): AppState {
  const options: CreateAppOptions = typeof boardOrOptions === "string" ? { boardId: boardOrOptions, seaPassable: seaPassableArg } : boardOrOptions
  const baseConfig = options.config ?? DEFAULT_RULE_CONFIG
  const islandId = options.islandId ?? null
  const civilizations: Readonly<Record<PlayerId, string>> = Object.freeze(
    islandId !== null
      ? { A: options.civilizations?.A ?? ISLAND_NONE_CIVILIZATION[islandId], B: options.civilizations?.B ?? ISLAND_NONE_CIVILIZATION[islandId] }
      : { A: options.civilizations?.A ?? civilizationOfConfig(baseConfig, "A"), B: options.civilizations?.B ?? civilizationOfConfig(baseConfig, "B") },
  )
  const playerAbilities: Readonly<Record<PlayerId, readonly CivAbilityId[]>> = Object.freeze({
    A: validatePlayerAbilities(options.playerAbilities?.A ?? []),
    B: validatePlayerAbilities(options.playerAbilities?.B ?? []),
  })
  return buildState(
    {
      islandId,
      screen: options.screen ?? "playing",
      boardId: options.boardId ?? "grid6x6_hex",
      unchecked: false,
      seaPassable: options.seaPassable ?? baseConfig.seaPassable,
      fogEnabled: options.fogEnabled ?? baseConfig.fogEnabled,
      viewMode: options.viewMode ?? "active",
      boardZoom: options.boardZoom ?? DEFAULT_BOARD_ZOOM,
      baseConfig,
      civilizations,
      playerAbilities,
      matchMode: options.matchMode ?? "human-vs-human",
      aiProfile: options.aiProfile ?? "balanced",
      aiEngine: options.aiEngine ?? "heuristic",
      aiAutoPlay: options.aiAutoPlay ?? true,
      boardMode: options.boardMode ?? "fixed",
      boardArchetype: options.boardArchetype ?? DEFAULT_BOARD_ARCHETYPE_ID,
      boardSeed: normalizeBoardSeed(options.boardSeed ?? DEFAULT_GENERATED_BOARD_SEED),
    },
    () => [],
  )
}

// ---- Issue #12: 島の盤面（固定 6×6 ／ 生成盤面）の切替 ----

/** 島の盤面の種類を切り替え、同じ島・設定で最初から始め直す。互換経路（島なし）では何もしない。 */
export function setBoardMode(state: AppState, boardMode: BoardMode): AppState {
  if (state.islandId === null || state.boardMode === boardMode || !BOARD_MODES.includes(boardMode)) return state
  return startGame(state, { boardMode }, (label) => ({ kind: "GameRestarted", label }))
}

/** 生成盤面の島の型を選ぶ（生成盤面モードへ切り替える）。 */
export function setBoardArchetype(state: AppState, boardArchetype: BoardArchetypeId): AppState {
  if (state.islandId === null || !(BOARD_ARCHETYPE_IDS as readonly string[]).includes(boardArchetype)) return state
  if (state.boardArchetype === boardArchetype && state.boardMode === "generated") return state
  return startGame(state, { boardArchetype, boardMode: "generated" }, (label) => ({ kind: "GameRestarted", label }))
}

/** 生成盤面のシードを指定する（手入力。uint32 へ丸める。不正な値は無視）。生成盤面モードへ切り替える。 */
export function setBoardSeed(state: AppState, seed: number): AppState {
  if (state.islandId === null || !Number.isFinite(seed)) return state
  const boardSeed = normalizeBoardSeed(seed)
  if (state.boardSeed === boardSeed && state.boardMode === "generated") return state
  return startGame(state, { boardSeed, boardMode: "generated" }, (label) => ({ kind: "GameRestarted", label }))
}

/** 生成盤面を再抽選する（生成盤面モードへ切り替える）。 */
export function rerollBoardSeed(state: AppState): AppState {
  if (state.islandId === null) return state
  return startGame(state, { boardSeed: nextBoardSeed(state.boardSeed), boardMode: "generated" }, (label) => ({ kind: "GameRestarted", label }))
}

/** 勢力 player の文明を変更し、同じ盤面で最初からやり直す。 */
export function setCivilization(state: AppState, player: PlayerId, civ: string): AppState {
  if (state.civilizations[player] === civ) return state
  // 島では、その島の Ruleset の文明だけを選べる（別島の文明の混在を構造的に防ぐ）。
  const valid =
    state.islandId === null
      ? (CIVILIZATION_IDS as readonly string[]).includes(civ)
      : Object.hasOwn(getCoreIslandManifest(state.islandId).ruleset.civilizations, civ)
  if (!valid) return state
  const civilizations = Object.freeze({ ...state.civilizations, [player]: civ })
  const civName =
    state.islandId === null ? getCivilizationSpec(civ as CivilizationId).name : (getIslandFlavor(state.islandId).civilizations[civ]?.title ?? civ)
  return startGame(state, { civilizations }, (label) => ({ kind: "CivilizationChanged", player, civName, label }))
}

/**
 * 勢力 player の装備文明能力（M16 / Issue #5）を更新する。最大3・重複不可。能力装備時は島の固定文明を無印へそろえる。
 * options.resetCivToNone が true なら（「育てる文明」を選んだ人間側。M16-A01-M04）、装備0でも固定文明を無印へそろえる。
 */
export function setPlayerAbilities(
  state: AppState,
  player: PlayerId,
  abilities: readonly CivAbilityId[],
  options?: { readonly resetCivToNone?: boolean },
): AppState {
  const clean = validatePlayerAbilities(abilities.slice(0, MAX_EQUIPPED_ABILITIES))
  const prev = state.playerAbilities[player]
  const same = prev.length === clean.length && prev.every((id, i) => id === clean[i])
  const noneCiv = state.islandId === null ? "none" : ISLAND_NONE_CIVILIZATION[state.islandId]
  const needResetCiv = (clean.length > 0 || options?.resetCivToNone === true) && state.civilizations[player] !== noneCiv
  if (same && !needResetCiv) return state
  const playerAbilities = Object.freeze({ ...state.playerAbilities, [player]: clean })
  const civilizations = needResetCiv ? Object.freeze({ ...state.civilizations, [player]: noneCiv }) : state.civilizations
  return startGame(state, { playerAbilities, civilizations }, (label) => ({ kind: "GameRestarted", label }))
}

/**
 * セットアップの「育てる文明」と装備を対局へ反映する（M16-A01-M04）。人間側 human が育てる文明を使うなら、装備数によらず
 * その側の固定文明を無印へそろえてから equipped を装備する。相手側と、育てる文明を使わないときは装備だけ外し、固定文明は保つ。
 */
export function applyCustomCivToApp(
  state: AppState,
  human: PlayerId | null,
  useCustomCiv: boolean,
  equipped: readonly CivAbilityId[],
  opponentEquipped: readonly CivAbilityId[] = [],
  /** 共有ビルド（Issue #6）の相手なら、能力0個でも相手の固定文明を無印へ戻す（同じコードなら読込前の設定によらず同じ相手にする）。 */
  opponentFromSharedBuild = false,
): AppState {
  // Issue #6: 読み込んだ他人の文明（opponentEquipped）は相手側へ装備する。人間がいない（AI 同士・人間同士）ときは勢力 B を相手とみなす。
  const opponent: PlayerId = human === "B" ? "A" : "B"
  const opponentOptions = opponentFromSharedBuild ? { resetCivToNone: true } : undefined
  if (human === null || !useCustomCiv) {
    return setPlayerAbilities(setPlayerAbilities(state, opponent === "A" ? "B" : "A", []), opponent, opponentEquipped, opponentOptions)
  }
  return setPlayerAbilities(setPlayerAbilities(state, opponent, opponentEquipped, opponentOptions), human, equipped, { resetCivToNone: true })
}

/**
 * 他人の文明（共有コード）と対戦する準備（Issue #6）。ビルドの島が今の島と違えばその島のセットアップへ移り、
 * 相手 AI の方式を既定で ISMCTS（霧を守る限定情報 MCTS）にする。能力の装備は applyCustomCivToApp の opponentEquipped で行う。
 */
export function prepareOpponentBuildMatch(state: AppState, build: SharedBuild): AppState {
  const moved = state.islandId === build.islandId ? state : openIslandSetup(state, build.islandId)
  return setAiEngine(moved, "ismcts")
}

/** 島の文明を無印へそろえる（島切替・やり直し用）。 */
function neutralCivilizations(islandId: IslandId): Readonly<Record<PlayerId, string>> {
  return Object.freeze({ A: ISLAND_NONE_CIVILIZATION[islandId], B: ISLAND_NONE_CIVILIZATION[islandId] })
}

/**
 * 島を選ぶ（Step 1）。島を切り替え、文明をその島の無印へリセットし、マニフェストから新しいゲームを作る。
 * 画面が群島セレクトなら島セットアップ（"setup"）へ進む。それ以外の画面段階は保つ。
 */
export function selectIsland(state: AppState, islandId: IslandId): AppState {
  const screen: AppScreen = state.screen === "archipelago" ? "setup" : state.screen
  return startGame(state, { islandId, civilizations: neutralCivilizations(islandId), screen }, (label) => ({ kind: "IslandSelected", label }))
}

/** 島セットアップ（Step 2）を開く。画面段階を setup にして島を選ぶ。 */
export function openIslandSetup(state: AppState, islandId: IslandId): AppState {
  return startGame(state, { islandId, civilizations: neutralCivilizations(islandId), screen: "setup" }, (label) => ({ kind: "IslandSelected", label }))
}

/** 1クリックで群島セレクト（Step 1）へ戻る。ゲームは保ち、選択と徴兵選択待ちを外す。 */
export function backToArchipelago(state: AppState): AppState {
  return { ...state, screen: "archipelago", selectedUnitId: null, recruiting: false, lastRejection: null, hint: null }
}

/** 結果画面などから、同じ島の島セットアップ（Step 2）へ戻る。島・文明・モードはそのまま保つ。 */
export function returnToIslandSetup(state: AppState): AppState {
  return { ...state, screen: "setup", selectedUnitId: null, recruiting: false, lastRejection: null, hint: null }
}

/**
 * 出陣する（Step 2 → 本編）。最新の設定・文明で最初から始め、リプレイ記録を初期化して画面段階を playing にする。
 * 島未選択（互換経路）のときは、現在の盤面を最初から始める。
 */
export function startIslandMatch(state: AppState): AppState {
  return startGame(state, { screen: "playing" }, (label) => ({ kind: "IslandMatchStarted", label }))
}

/** 盤面を選んで最初から始める。検証モード・海進入・霧・視点の設定は保つ。 */
export function selectBoard(state: AppState, boardId: BoardId): AppState {
  // 固定盤面（互換経路）へ移る。島の文明は持ち越さず、無印文明へ戻す。
  const civilizations = state.islandId === null ? state.civilizations : Object.freeze({ A: "none", B: "none" })
  return startGame(state, { boardId, islandId: null, civilizations, screen: "playing" }, (label) => ({ kind: "BoardSelected", label }))
}

/** 同じ盤面を最初からやり直す。 */
export function restartGame(state: AppState): AppState {
  return startGame(state, {}, (label) => ({ kind: "GameRestarted", label }))
}

/** 海へ進入可（航路テスト）を切り替え、同じ盤面を新しい設定で最初から始める。 */
export function toggleSeaPassable(state: AppState): AppState {
  // 島の海進入・霧は島の Ruleset が決めるので、ここでは変えない（互換盤面のテスト用スイッチ）。
  if (state.islandId !== null) return state
  const enabled = !state.seaPassable
  return startGame(state, { seaPassable: enabled }, (label) => ({ kind: "SeaModeChanged", enabled, label }))
}

/** 戦場の霧を切り替え、同じ盤面を新しい設定で最初から始める。 */
export function toggleFogEnabled(state: AppState): AppState {
  if (state.islandId !== null) return state
  const enabled = !state.fogEnabled
  return startGame(state, { fogEnabled: enabled }, (label) => ({ kind: "FogModeChanged", enabled, label }))
}

/** 対戦モードを切り替える。盤面と設定は保ち、AI の記憶・直前判断・選択をクリアして記録を1件残す。 */
export function setMatchMode(state: AppState, matchMode: MatchMode): AppState {
  if (state.matchMode === matchMode) return state
  const entry = systemEntry(state.game, { kind: "MatchModeChanged", mode: matchMode })
  return {
    ...state,
    matchMode,
    aiBlockedUnexplored: [],
    aiScoutFirstStep: null,
    lastAiDecision: null,
    selectedUnitId: null,
    recruiting: false,
    lastRejection: null,
    hint: null,
    log: [...state.log, entry],
  }
}

/** 対戦相手 AI の方式を切り替える（Issue #6）。盤面はそのまま、対局中でも次の AI の手から効く。 */
export function setAiEngine(state: AppState, aiEngine: AiEngine): AppState {
  return state.aiEngine === aiEngine || !AI_ENGINES.includes(aiEngine) ? state : { ...state, aiEngine }
}

export function setAiProfile(state: AppState, aiProfile: AiProfile): AppState {
  return state.aiProfile === aiProfile || !AI_PROFILES.includes(aiProfile) ? state : { ...state, aiProfile }
}

export function toggleAiAutoPlay(state: AppState): AppState {
  return { ...state, aiAutoPlay: !state.aiAutoPlay }
}

export function toggleUncheckedMode(state: AppState): AppState {
  return { ...state, uncheckedMode: !state.uncheckedMode, recruiting: false, lastRejection: null, hint: null }
}

export function moveCursor(state: AppState, direction: Direction): AppState {
  return { ...state, cursorTile: moveHexCursor(state.game.board.graph, state.cursorTile, direction) }
}

/** カーソルを指定のマスへ合わせる（Tab などで DOM フォーカスが先に動いたとき）。盤面にないマスや同じマスなら何もしない。 */
export function setCursorTile(state: AppState, tileId: TileId): AppState {
  if (tileId === state.cursorTile || !state.game.board.graph.tileIds.includes(tileId)) return state
  return { ...state, cursorTile: tileId }
}

export interface TileDetailRow {
  readonly label: string
  readonly value: string
}

export interface TileDetail {
  readonly title: string
  readonly rows: readonly TileDetailRow[]
}

const DETAIL_TERRAIN = { Land: "陸", Sea: "海", Mountain: "山" } as const
const DETAIL_FEATURE = { Plain: "平地", Forest: "森", Hill: "丘", Resource: "資源", Ruins: "遺跡" } as const
const DETAIL_FACILITY = { Economic: "経済施設", Science: "科学施設", Defense: "防衛施設" } as const

/**
 * カーソルのマスの詳細（通常サイズの本文で読む用）。観測射影 projectObservation(game, viewer) だけを入力にし、規則はここで再実装しない。
 * viewer を省略すると全公開（God。テスト・デバッグ用）。画面では必ず effectiveViewer を渡す。
 */
export function describeTileDetail(
  game: EngineState,
  tileId: TileId,
  selectedUnitId: UnitId | null = null,
  viewer: ObservationViewer = "God",
): TileDetail {
  const obs = projectObservation(game, viewer)
  const observed = obs.tiles[tileId]
  const title = `マス#${tileId}`
  const seenUnit = Object.values(obs.units).find((u) => u.pos === tileId)
  // 部隊の移動力・行動済みは、自軍（または God）の部隊だけ読む。
  const unitRow = (): TileDetailRow => {
    if (seenUnit === undefined) return { label: "部隊", value: "なし" }
    const own = viewer === "God" || seenUnit.owner === viewer
    if (!own) return { label: "部隊", value: `${seenUnit.id}（勢力${seenUnit.owner}、HP${seenUnit.hp}${seenUnit.newlyRecruited === true ? "、今ターン徴兵" : ""}）` }
    const unit = game.units[seenUnit.id]
    const state = unit.newlyRecruited ? "今ターン徴兵（行動できない）" : unit.actedThisTurn ? "行動済" : "未行動"
    const prep = (unit.warPrepBonus ?? 0) > 0 ? `、戦支度(+${unit.warPrepBonus})` : ""
    return { label: "部隊", value: `${unit.id}（勢力${unit.owner}、HP${unit.hp}、移動力${unit.mp}、${state}${prep}）` }
  }
  if (observed === undefined) return { title, rows: [] }
  if (observed.visibility === "Unexplored") {
    const rows: TileDetailRow[] = [{ label: "状態", value: "未探索（視界外）" }]
    if (seenUnit !== undefined) rows.push(unitRow())
    return { title, rows }
  }
  const terrain = observed.terrain ?? "Land"
  const snapshot = observed.snapshot
  const isLand = terrain === "Land"
  const capital = observed.capitalOf
  const owner = snapshot?.owner ?? null
  const visible = observed.visibility === "Visible"
  const rows: TileDetailRow[] = []
  if (!visible) rows.push({ label: "状態", value: "探索済み（記憶・視界外）" })
  // 資源は観測射影の静的情報（探索済みのマスだけ）から読む。真状態の資源配置は参照しない。
  const observedSlot = isLand && observed.feature === "Resource" ? observedResourceSlotIdOf(observed) : null
  const islandResource = game.islandId === undefined || observedSlot === null ? undefined : getIslandFlavor(game.islandId).resourceLabels[observedSlot]
  const resourceVariant: ResourceVariant | undefined =
    game.islandId === undefined && observedSlot !== null && observedSlot !== "Resource" ? (observedSlot as ResourceVariant) : undefined
  const featureLabel =
    islandResource !== undefined
      ? `資源:${islandResource.name}`
      : resourceVariant !== undefined
        ? `資源:${formatResourceVariantName(resourceVariant)}`
        : DETAIL_FEATURE[observed.feature ?? "Plain"]
  rows.push(
    { label: "地形", value: `${DETAIL_TERRAIN[terrain]}${isLand ? `（${featureLabel}）` : ""}${capital === null ? "" : `・勢力${capital}の首都`}` },
    ...(islandResource !== undefined
      ? [{ label: "資源効果", value: islandResource.desc }]
      : resourceVariant === undefined
        ? []
        : [{ label: "資源効果", value: formatResourceVariantEffect(resourceVariant) }]),
    { label: "所有者", value: owner === null ? "領有なし" : `勢力${owner}` },
  )
  // 補給状態は、所有者の経済が公開されている視点の、視界内のマスだけ。
  const ownerEconomy = owner === null ? null : obs.economy[owner]
  if (isLand && visible && owner !== null && ownerEconomy?.shown === true) {
    rows.push({ label: "補給状態", value: ownerEconomy.connectedTiles.includes(tileId) ? "本国接続" : "飛び地（補給が届いていない）" })
  } else if (isLand && visible && owner === null) {
    rows.push({ label: "補給状態", value: "未支配" })
  }
  rows.push({ label: "通行", value: `${snapshot?.traffic ?? 0}回・${snapshot?.hasRoad === true ? (terrain === "Sea" ? "航路あり" : "道路あり") : terrain === "Sea" ? "航路なし" : "道路なし"}` })
  if (isLand) {
    if (visible) rows.push({ label: "収穫", value: snapshot?.harvestedThisTurn === true ? "今ターン収穫済み" : "未収穫" })
    const facilities = FACILITY_TYPES.filter((f) => snapshot?.facilities.includes(f) === true)
    rows.push({ label: "施設", value: facilities.length === 0 ? "なし" : facilities.map((f) => DETAIL_FACILITY[f]).join("・") })
    if (observed.feature === "Ruins") rows.push({ label: "遺跡", value: snapshot?.ruinsExplored === true ? "探索済み" : "未探索" })
  }
  rows.push(unitRow())
  if (seenUnit !== undefined && terrain === "Sea" && visible) {
    rows.push({ label: "海上", value: `部隊が海上にいる（${snapshot?.hasRoad === true ? "航路化済み。" : ""}進入には航海技術または航路テストが必要）` })
  }
  const readOnly = viewer !== "God" && viewer !== game.activePlayer && game.status === "Playing"
  if (!readOnly && selectedUnitId !== null && Object.hasOwn(obs.units, selectedUnitId) && getAvailableRangedTargets(game, selectedUnitId).includes(tileId) && seenUnit !== undefined) {
    rows.push({
      label: "長距離攻撃",
      value: visible
        ? `${selectedUnitId}から射撃できる（予測先制ダメージ${predictRangedFirstStrike(game, obs, selectedUnitId, tileId)}。進入なし）`
        : `${selectedUnitId}から射撃できる（視界外のため予測先制ダメージは不明。進入なし）`,
    })
  }
  return { title, rows }
}

/** 選択を解除する（Esc）。 */
export function deselectUnit(state: AppState): AppState {
  return state.selectedUnitId === null && !state.recruiting
    ? state
    : { ...state, selectedUnitId: null, recruiting: false, hint: null, lastRejection: null }
}

/**
 * 各イベントを、勢力ごとの projectEventsForPlayer（isEventObservableBy・projectEventForViewer に加え、相手部隊の回復の
 * 部隊 ID 順の並べ替え。M14-A1-M1）で射影した観測記録にする。コアは可視イベントだけのコンパクトな列を返すので、
 * isEventObservableBy が true の要素へ、勢力ごとのカーソルで可視列を先頭から順に割り当てる（件数は常に一致する）。
 */
function observeEvents(events: readonly GameEvent[], before: EngineState, after: EngineState): ObservedGameEvent[] {
  const shown = Object.fromEntries(PLAYER_IDS.map((p) => [p, projectEventsForPlayer(events, p, before, after)])) as Record<
    PlayerId,
    readonly GameEvent[]
  >
  const cursor = Object.fromEntries(PLAYER_IDS.map((p) => [p, 0])) as Record<PlayerId, number>
  const observed = events.map((event) => {
    const visibleTo = PLAYER_IDS.filter((p) => isEventObservableBy(event, p, before, after))
    const eventByViewer: Partial<Record<PlayerId, GameEvent>> = {}
    for (const p of visibleTo) eventByViewer[p] = shown[p][cursor[p]++]
    // お題候補・捨て札を含むイベントは決着後も本人のみ（および God）に限定する。
    const privateTo = event.kind === "ObjectiveOffered" || event.kind === "ObjectiveChosen" ? event.player : undefined
    return { event, visibleTo, eventByViewer, ...(privateTo !== undefined ? { privateTo } : {}) }
  })
  for (const p of PLAYER_IDS) {
    if (cursor[p] !== shown[p].length) throw new Error(`observeEvents: ${p} の可視イベント数が一致しない（${cursor[p]} / ${shown[p].length}）`)
  }
  return observed
}

/** 観測済みイベント列をログ項目へ変換する。 */
function eventEntries(observed: readonly ObservedGameEvent[]): LogEntry[] {
  return observed.map(({ event, visibleTo, eventByViewer, privateTo }) => {
    const textByViewer: Partial<Record<PlayerId, string>> = {}
    for (const p of visibleTo) textByViewer[p] = formatEventMessage(eventByViewer[p] ?? event)
    return {
      tone: "event",
      turn: event.turn,
      player: "player" in event ? event.player : "owner" in event ? event.owner : null,
      text: formatEventMessage(event),
      textByViewer,
      visibleTo,
      ...(privateTo !== undefined ? { privateTo } : {}),
    }
  })
}

/**
 * 現在の視点から見て演出・SEの対象にしてよい直近イベント列を返す（霧外は除外・射影済み）。
 * 霧ありの進行中の勢力視点では、AI の複数手分を結合した列でも、最終的な可視イベント列の先頭から 0, 1, 2, ... の seq を
 * 付け直す（生イベントの件数・seq の段差から伏せた回復段階などを数えさせない。M14-A1-M1）。
 */
export function visibleRecentEvents(app: AppState): readonly GameEvent[] {
  const viewer = effectiveViewer(app)
  const allowPrivate = (e: ObservedGameEvent): boolean => viewer === "God" || e.privateTo === undefined || e.privateTo === viewer
  if (viewer === "God" || app.game.status === "Finished") {
    return app.lastObservedEvents.filter(allowPrivate).map((e) => e.event)
  }
  const shown = app.lastObservedEvents
    .filter((e) => allowPrivate(e) && e.visibleTo.includes(viewer))
    .map((e) => e.eventByViewer[viewer] ?? e.event)
  return app.game.config.fogEnabled ? renumberVisibleSeq(shown) : shown
}

/** ログ項目の表示文言。進行中の A・B 視点は勢力別の文言（なければ完全文言）、決着後・God は完全文言（M5a-T04-fix1 S03・S04）。 */
export function logEntryTextForViewer(entry: LogEntry, viewer: ObservationViewer, status: GameStatus): string {
  if (viewer === "God" || status === "Finished") return entry.text
  return entry.textByViewer?.[viewer] ?? entry.text
}

/**
 * 現在の視点で読んでよいログを、その視点の文言で返す。進行中は visibleTo で絞り、手番交代・視点切替をしても相手の秘匿ログは出ない。
 * God と決着後は、過去の秘匿ログも含めて全件を完全文言で返す（M5a-T04-fix1 S04）。
 */
export function visibleLog(app: AppState): readonly LogEntry[] {
  const viewer = effectiveViewer(app)
  const { status } = app.game
  const allowPrivate = (entry: LogEntry): boolean => viewer === "God" || entry.privateTo === undefined || entry.privateTo === viewer
  const entries = (viewer === "God" || status === "Finished" ? app.log : app.log.filter((entry) => entry.visibleTo.includes(viewer))).filter(allowPrivate)
  // M14-A1-M1: 霧ありの進行中は、相手向けの文言（伏せた回復段階の回復量など）を textByViewer に残さず、この視点の文言だけにする。
  const masked = viewer !== "God" && status !== "Finished" && app.game.config.fogEnabled
  return entries.map((entry) => {
    const text = logEntryTextForViewer(entry, viewer, status)
    if (masked && entry.textByViewer !== undefined) return { ...entry, text, textByViewer: { [viewer]: text } }
    return text === entry.text ? entry : { ...entry, text }
  })
}

/** 直前の拒否理由・ヒントのうち、現在の視点に見せてよいもの。読み取り専用の視点には出さない。 */
export function visibleFeedback(app: AppState): { readonly rejection: string | null; readonly hint: UiHint | null } {
  return isReadOnlyView(app) ? { rejection: null, hint: null } : { rejection: app.lastRejection, hint: app.hint }
}

/** エンジンの結果を取り込む。拒否なら状態は進めず、理由を表示用に持つ（拒否ログは実行側だけが読める）。 */
function applyResult(state: AppState, result: CommandResult, command?: AiCommand): AppState {
  if (!result.ok) {
    const text = formatCommandRejection(result.reason, result.detail)
    const entry: LogEntry = { tone: "rejection", turn: state.game.turn, player: state.game.activePlayer, text, visibleTo: [state.game.activePlayer] }
    return { ...state, lastRejection: text, hint: null, lastObservedEvents: [], log: [...state.log, entry] }
  }
  const observed = observeEvents(result.events, state.game, result.state)
  return {
    ...state,
    game: result.state,
    log: [...state.log, ...eventEntries(observed)],
    lastObservedEvents: observed,
    lastEventBatchSeq: state.lastEventBatchSeq + 1,
    replayCommands: command === undefined ? state.replayCommands : [...state.replayCommands, command],
    lastRejection: null,
    hint: null,
  }
}

/**
 * 手番内の自軍の初回 StepMove 部隊（観測可能な自軍の行動履歴）を追跡する。Heuristic の手番でも記録し、手番途中で ISMCTS へ切り替えても
 * 決定論化の履歴が実際の状態と食い違わないようにする。state.game.scoutFirstStepUnitId は読まない（霧の外の情報を持ち込まない）。
 */
function nextAiScoutFirstStep(
  state: AppState,
  before: EngineState,
  outcome: { readonly advanced: boolean; readonly decision: { readonly command: AiCommand } | null },
  ismcts: { readonly scoutFirstStepUnitId: UnitId | null } | null,
): UnitId | null {
  if (ismcts !== null) return ismcts.scoutFirstStepUnitId
  const prev = state.aiScoutFirstStep
  if (prev !== null) return prev
  const command = outcome.decision?.command
  if (outcome.advanced && command?.kind === "StepMove" && before.config.playerScoutVisionMode[before.activePlayer] === "first_step_once") return command.unitId
  return null
}

/**
 * AI の1手を進める。手は core の stepAiPlayer が決め、結果は人間の通常コマンドと同じ規則（isEventObservableBy・projectEventForViewer）でログへ積む。
 * AI 手番でなければ変更なし。視点は effectiveViewer が人間に固定するので、AI 側の視界はここでは描かれない。
 */
export function advanceAiStep(state: AppState): AppState {
  if (!isAiTurn(state)) return state
  const before = state.game
  // Issue #6: ISMCTS は霧を守る限定情報 MCTS の公開ファサード（観測コンテキストだけで探索。探索の種は対局の元シード・勢力・ターン・手数から導出）。
  const ismcts =
    state.aiEngine === "ismcts"
      ? stepIsmctsAiPlayer(before, {
          profile: state.aiProfile,
          blockedUnexploredTiles: state.aiBlockedUnexplored,
          scoutFirstStepUnitId: state.aiScoutFirstStep,
          decisionIndex: state.replayCommands.length,
        })
      : null
  const outcome =
    ismcts ??
    stepAiPlayer(before, {
      profile: state.aiProfile,
      blockedUnexploredTiles: state.aiBlockedUnexplored,
      // 島の対局では、同点崩しの塩を対局の元シードから局ごとに作る（同じ対局なら同じ手順。AI 自身は rngSeed を読まない）。
      // 従来盤面（rulesetDef なし）は従来どおりタイル番号順。
      ...(before.rulesetDef !== undefined ? { tieBreakSalt: aiTieBreakSaltOf(before.config.rngSeed, before.activePlayer) } : {}),
    })
  if (!outcome.advanced) return state
  const after = outcome.state
  const turnPassed = after.activePlayer !== before.activePlayer || after.turn !== before.turn
  const selected = state.selectedUnitId
  const keepSelected = selected !== null && !turnPassed && after.units[selected] !== undefined && after.units[selected].hp > 0
  const observed = observeEvents(outcome.events, before, after)
  const next: AppState = {
    ...state,
    game: after,
    log: [...state.log, ...eventEntries(observed)],
    lastObservedEvents: observed,
    lastEventBatchSeq: state.lastEventBatchSeq + 1,
    replayCommands: outcome.decision === null ? state.replayCommands : [...state.replayCommands, outcome.decision.command],
    aiBlockedUnexplored: turnPassed || after.status === "Finished" ? [] : outcome.blockedUnexploredTiles,
    aiScoutFirstStep: turnPassed || after.status === "Finished" ? null : nextAiScoutFirstStep(state, before, outcome, ismcts),
    lastAiDecision: outcome.decision === null ? state.lastAiDecision : { player: before.activePlayer, decision: outcome.decision, fallback: outcome.fallback },
    selectedUnitId: keepSelected ? selected : null,
    recruiting: false,
    lastRejection: null,
    hint: null,
  }
  if (after.status === "Finished") return settle(next)
  // 手番が人間（または God / 手番視点）に移ったら、その勢力が見える視点のときだけカーソルを先頭の部隊へ移す。
  const viewer = effectiveViewer(next)
  const follow = turnPassed && (viewer === "God" || viewer === after.activePlayer)
  return follow ? { ...next, cursorTile: firstUnitTile(after, state.cursorTile) } : next
}

/** AI の手番を、手番が渡るか決着するまで1手ずつ（上限 MAX_AI_STEPS_PER_TURN）進める。 */
export function advanceAiTurn(state: AppState): AppState {
  if (!isAiTurn(state)) return state
  const { activePlayer, turn } = state.game
  let current = state
  const collected: ObservedGameEvent[] = []
  for (let i = 0; i < MAX_AI_STEPS_PER_TURN; i++) {
    const next = advanceAiStep(current)
    if (next === current) break
    collected.push(...next.lastObservedEvents)
    current = next
    if (current.game.status !== "Playing" || current.game.activePlayer !== activePlayer || current.game.turn !== turn) break
  }
  if (current === state) return state
  return { ...current, lastObservedEvents: collected, lastEventBatchSeq: state.lastEventBatchSeq + 1 }
}

/**
 * AI の状態・思考理由の表示文。霧ありの進行中は、AI の勢力を見ていない視点（人間固定視点を含む）に思考理由・手の内容を出さず、
 * 「思考・行動中」だけを出す。God・決着後・霧なし・その AI の勢力の視点では理由を出す。
 */
export function visibleAiStatus(app: AppState): string {
  const { matchMode, lastAiDecision: last } = app
  const viewer = effectiveViewer(app)
  const revealed =
    last !== null && (app.game.status === "Finished" || !app.game.config.fogEnabled || viewer === "God" || viewer === last.player)
  return formatAiStatusText({
    matchMode,
    profile: app.aiProfile,
    engine: app.aiEngine,
    thinkingPlayer: isAiTurn(app) ? app.game.activePlayer : null,
    last: last === null ? null : { player: last.player, reason: revealed ? last.decision.reason : null, score: revealed ? last.decision.score : null, fallback: last.fallback },
  })
}

/** 行動の後、部隊が生存し移動力が残っていれば選択を保つ。 */
function keepSelection(game: EngineState, unitId: UnitId): UnitId | null {
  const unit = game.units[unitId]
  return game.status === "Playing" && unit.hp > 0 && unit.mp > 0 ? unitId : null
}

/** クリック・Enter・Space によるマスの操作。 */
export function clickOrActivateTile(state: AppState, tileId: TileId): AppState {
  const moved: AppState = { ...state, cursorTile: tileId }
  const { game } = state
  // 手番でない視点では盤面を読むだけ（カーソルは動かせるが、選択・移動・攻撃はしない）。
  if (isReadOnlyView(state)) return moved
  if (game.status === "Finished") {
    return { ...moved, selectedUnitId: null, recruiting: false, lastRejection: null, hint: { kind: "Locked" } }
  }
  // 遺跡報酬の選択待ちの間は、盤面のマスは読むだけ（候補を選ぶまで移動・攻撃・選択をしない）。
  const blocked = ruinsChoiceBlock(moved)
  if (blocked !== null) return blocked

  // 徴兵の配置先を選んでいる間は、マスの操作を配置として扱う。
  if (state.recruiting) {
    if (!state.uncheckedMode && !getAvailableRecruitTiles(game).includes(tileId)) {
      return { ...moved, lastRejection: null, hint: { kind: "RecruitNotCandidate", tile: tileId } }
    }
    return { ...applyResult(moved, recruitUnit(game, tileId), { kind: "Recruit", targetTile: tileId }), recruiting: false }
  }

  const occupant = unitAt(game, tileId)
  const ownOccupant = occupant !== undefined && occupant.owner === game.activePlayer ? occupant : undefined
  const selectedId = state.selectedUnitId

  if (selectedId === null) {
    if (ownOccupant !== undefined) return { ...moved, selectedUnitId: ownOccupant.id, lastRejection: null, hint: null }
    if (state.uncheckedMode && occupant !== undefined) {
      // 手番外の部隊を動かそうとした扱いにして、エンジンの拒否文言を確かめる。
      return applyResult(moved, stepUnit(game, occupant.id, tileId), { kind: "StepMove", unitId: occupant.id, toTile: tileId })
    }
    const hint: UiHint = occupant === undefined ? { kind: "NoUnitAtTile", tile: tileId } : { kind: "SelectOwnUnit" }
    return { ...moved, lastRejection: null, hint }
  }

  const selected = game.units[selectedId]
  if (tileId === selected.pos) return { ...moved, selectedUnitId: null, lastRejection: null, hint: null }
  if (ownOccupant !== undefined) return { ...moved, selectedUnitId: ownOccupant.id, lastRejection: null, hint: null }

  const isAttack = occupant !== undefined && occupant.owner !== game.activePlayer
  // 敵のマスは、隣接なら近接、距離2などなら長距離。通常モードは候補にあるものだけ、無制限モードは隣接以外を長距離として試す。
  const ranged = isAttack && (state.uncheckedMode ? !game.board.graph.neighbors(selected.pos).includes(tileId) : getAvailableRangedTargets(game, selectedId).includes(tileId))
  if (!state.uncheckedMode) {
    const candidates = ranged ? [tileId] : isAttack ? getAvailableAttacks(game, selectedId) : getAvailableMoves(game, selectedId)
    if (!candidates.includes(tileId)) return { ...moved, lastRejection: null, hint: { kind: "NotReachable", tile: tileId } }
  }
  const command = ranged
    ? rangedAttackUnit(game, selectedId, tileId)
    : isAttack
      ? attackUnit(game, selectedId, tileId)
      : stepUnit(game, selectedId, tileId)
  const recorded: AiCommand = ranged
    ? { kind: "RangedAttack", unitId: selectedId, targetTile: tileId }
    : isAttack
      ? { kind: "MeleeAttack", unitId: selectedId, targetTile: tileId }
      : { kind: "StepMove", unitId: selectedId, toTile: tileId }
  const next = applyResult(moved, command, recorded)
  return next.game === game ? next : { ...next, selectedUnitId: keepSelection(next.game, selectedId) }
}

/** 決着したら選択と徴兵選択待ちを外す。 */
function settle(next: AppState): AppState {
  return next.game.status === "Finished" ? { ...next, selectedUnitId: null, recruiting: false } : next
}

/** 技術の解禁（行動枠は使わない）。結果の判定はエンジンに任せる。中世で科学勝利になれば決着する。 */
export function unlockTechForActivePlayer(state: AppState, tech: TechId): AppState {
  if (isReadOnlyView(state)) return state
  const blocked = ruinsChoiceBlock(state)
  if (blocked !== null) return blocked
  return settle(applyResult(state, unlockTech(state.game, tech), { kind: "UnlockTech", tech }))
}

/** 追加研究（行動枠1と資金を使い、科学を得る。ファンブルは半減）。 */
export function triggerAdditionalResearch(state: AppState): AppState {
  if (isReadOnlyView(state)) return state
  const blocked = ruinsChoiceBlock(state)
  if (blocked !== null) return blocked
  return settle(applyResult(state, additionalResearch(state.game), { kind: "AdditionalResearch" }))
}

/** 手番終了。次の手番の最初の部隊へカーソルを移す。 */
export function endCurrentTurn(state: AppState): AppState {
  if (state.game.status === "Finished" || isReadOnlyView(state)) return state
  const blocked = ruinsChoiceBlock(state)
  if (blocked !== null) return blocked
  const next = applyResult(state, endPlayerTurn(state.game), { kind: "EndPlayerTurn" })
  if (next.game === state.game) return next
  // 次の手番の部隊へカーソルを移すのは、その部隊が見える視点（次の手番の勢力か God）のときだけ。固定視点なら位置を漏らさない。
  const viewer = effectiveViewer(next)
  const follow = viewer === "God" || viewer === next.game.activePlayer
  return { ...next, selectedUnitId: null, recruiting: false, cursorTile: follow ? firstUnitTile(next.game, state.cursorTile) : state.cursorTile }
}

/**
 * 遺跡報酬の選択（M5c-T04）。キュー先頭の遺跡の候補 choiceIndex を確定する（行動枠は使わない）。
 * AI 手番・手番でない視点は受け付けない。通常は選択フェーズの候補番号だけを通し、無制限入力テストモードは不正な番号・フェーズ外もエンジンへ渡して拒否文言を確かめる。
 * ログは通常コマンドと同じ isEventObservableBy・projectEventForViewer の規則で積む。手番が移ったら AI の未探索障害マスの記憶を捨てる。
 */
export function chooseRuinsRewardAction(state: AppState, choiceIndex: number): AppState {
  if (isReadOnlyView(state)) return state
  if (state.game.status === "Finished") return { ...state, selectedUnitId: null, recruiting: false, lastRejection: null, hint: { kind: "Locked" } }
  if (!state.uncheckedMode) {
    const pending = pendingRuinsChoiceOf(state)
    if (pending === null || !Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex >= pending.candidates.length) {
      return { ...state, recruiting: false, lastRejection: null, hint: { kind: "RuinsChoiceInvalid" } }
    }
  }
  const next = applyResult(state, chooseRuinsReward(state.game, choiceIndex), { kind: "ChooseRuinsReward", choiceIndex })
  if (next.game === state.game) return next
  const turnPassed = next.game.activePlayer !== state.game.activePlayer || next.game.turn !== state.game.turn
  const settled = settle({ ...next, selectedUnitId: null, recruiting: false, aiBlockedUnexplored: turnPassed || next.game.status === "Finished" ? [] : next.aiBlockedUnexplored })
  if (!turnPassed) return settled
  // 次の手番の部隊へカーソルを移すのは、その部隊が見える視点（次の手番の勢力か God）のときだけ。
  const viewer = effectiveViewer(settled)
  return viewer === "God" || viewer === settled.game.activePlayer ? { ...settled, cursorTile: firstUnitTile(settled.game, state.cursorTile) } : settled
}

/**
 * お題の選択（M15）。提示された2枚から choiceIndex 番を選ぶ（行動枠は使わない）。
 * 選ばなかった1枚は本人のみに見せて捨て、相手には公開しない。
 */
export function chooseObjectiveAction(state: AppState, choiceIndex: number): AppState {
  if (isReadOnlyView(state)) return state
  if (state.game.status === "Finished") return { ...state, selectedUnitId: null, recruiting: false, lastRejection: null, hint: { kind: "Locked" } }
  if (!state.uncheckedMode) {
    const pending = pendingObjectiveChoiceOf(state)
    if (pending === null || !Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex >= pending.candidates.length) {
      return { ...state, recruiting: false, lastRejection: null, hint: { kind: "ObjectiveChoiceInvalid" } }
    }
  }
  return applyResult(state, chooseObjective(state.game, choiceIndex), { kind: "ChooseObjective", choiceIndex })
}

/** 建設する部隊: 選択中の部隊。無制限モードでは、カーソル上の部隊、なければ手番の先頭の生存部隊。 */
function buildTarget(state: AppState): UnitId | null {
  if (state.selectedUnitId !== null) return state.selectedUnitId
  if (!state.uncheckedMode) return null
  const underCursor = unitAt(state.game, state.cursorTile)
  if (underCursor !== undefined) return underCursor.id
  const { game } = state
  return sortedUnitIds(game.units).find((id) => game.units[id].owner === game.activePlayer && game.units[id].hp > 0) ?? null
}

/** 施設の建設（D-08）。結果の判定はエンジンに任せ、画面は対象の部隊を決めて渡すだけ。 */
export function buildFacilityForSelection(state: AppState, facility: FacilityType): AppState {
  if (isReadOnlyView(state)) return state
  const blocked = ruinsChoiceBlock(state)
  if (blocked !== null) return blocked
  const { game } = state
  if (game.status === "Finished") return { ...state, selectedUnitId: null, recruiting: false, lastRejection: null, hint: { kind: "Locked" } }
  const unitId = buildTarget(state)
  if (unitId === null) return { ...state, recruiting: false, lastRejection: null, hint: { kind: "BuildNeedUnit" } }
  const next = applyResult({ ...state, recruiting: false }, buildFacility(game, unitId, facility), { kind: "BuildFacility", unitId, facility })
  return next.game === game ? next : { ...next, selectedUnitId: keepSelection(next.game, unitId) }
}

/**
 * 徴兵（D-09）。候補が0または1マスなら即実行（0マスは不発）。2マス以上なら配置先の選択待ちにし、
 * 選択待ちでもう一度押すと先頭候補（首都優先）へ配置する。
 */
export function triggerRecruit(state: AppState): AppState {
  if (isReadOnlyView(state)) return state
  const blocked = ruinsChoiceBlock(state)
  if (blocked !== null) return blocked
  const { game } = state
  if (game.status === "Finished") return { ...state, selectedUnitId: null, recruiting: false, lastRejection: null, hint: { kind: "Locked" } }
  const candidates = getAvailableRecruitTiles(game)
  if (candidates.length >= 2 && !state.recruiting) {
    return { ...state, recruiting: true, lastRejection: null, hint: { kind: "RecruitChoose", tiles: candidates } }
  }
  const target = candidates[0]
  const recruitCommand: AiCommand = target === undefined ? { kind: "Recruit" } : { kind: "Recruit", targetTile: target }
  return { ...applyResult(state, recruitUnit(game, target), recruitCommand), recruiting: false }
}

export interface KeyResult {
  readonly state: AppState
  readonly handled: boolean
}

/**
 * キー入力を盤面の操作へ反映する。DOM から切り離したハンドラ本体。
 * tagName はフォーカス中の要素のタグ名。フォーム要素の入力は奪わない。
 * focusedTileId は DOM フォーカスのある盤面マス（なければ null で、state.cursorTile を起点にする）。
 */
export function applyBoardKey(state: AppState, key: string, tagName?: string, focusedTileId: TileId | null = null): KeyResult {
  const action = interpretBoardKey(tagName, key)
  if (action === null) return { state, handled: false }
  // 盤面のマスに DOM フォーカスがあるときは、カーソルをそのマスへ合わせてから操作する（Tab 移動との不一致を防ぐ）。
  const origin: AppState = focusedTileId === null ? state : { ...state, cursorTile: focusedTileId }
  switch (action.kind) {
    case "Move":
      return { state: moveCursor(origin, action.direction), handled: true }
    case "Activate":
      return { state: clickOrActivateTile(origin, origin.cursorTile), handled: true }
    case "Deselect":
      return { state: deselectUnit(state), handled: true }
    case "ZoomIn":
      return { state: setBoardZoom(state, stepBoardZoom(state.boardZoom, "in")), handled: true }
    case "ZoomOut":
      return { state: setBoardZoom(state, stepBoardZoom(state.boardZoom, "out")), handled: true }
    case "ZoomFit":
      return { state: setBoardZoom(state, "fit"), handled: true }
  }
}

/** 経済勝利の進捗（自力開拓の接続領土と所持資金が、それぞれ必要数にどこまで届いたか）。 */
export interface EconomyProgress {
  readonly connected: number
  readonly connectedTarget: number
  readonly treasury: number
  readonly treasuryTarget: number
  /** 両方の条件を満たしている（A の経済ロックイン済みを含む）。 */
  readonly achieved: boolean
  /** 占領敵地を除外して数えているか（M8 の自力接続モード）。 */
  readonly excludeCaptured: boolean
  /** roundEndVictory 下で A が同ラウンド B 手番末までの経済達成をロックイン済みか。 */
  readonly lockedIn: boolean
}

/**
 * 勢力ごとの状態パネルの内容（M3）。観測射影 PlayerObservation だけから作る。
 * shown が false の勢力は、資金・科学・接続領土・遺跡などの数値が null（秘匿）。
 */
export interface EconomyHudRow {
  readonly player: PlayerId
  /** 選択中の文明 ID（M9。島では島固有の文明 ID）。 */
  readonly civilization: string
  /** この勢力の中世解禁コスト（科学文明の割引反映済み）。 */
  readonly medievalCost: number
  /** 経済が公開されている（自軍・霧なし・決着後・God）。 */
  readonly shown: boolean
  readonly treasury: number | null
  /** 接続した自領の陸マス数。 */
  readonly connectedTiles: number | null
  /** 飛び地の陸マス数。 */
  readonly enclaveTiles: number | null
  readonly defeatedEnemies: number
  /** 科学（M4a-07）。 */
  readonly science: number | null
  /** 解禁済みの技術（TECH_IDS の順）。技術は公開情報。 */
  readonly unlockedTechs: readonly TechId[]
  /** 領有する陸マスの施設の数。 */
  readonly facilities: number | null
  /** 探索した遺跡の数。 */
  readonly exploredRuins: number | null
  /** 今の手番の行動枠の上限と残り（手番側の勢力に意味がある）。霧ありで相手手番を観測するときは null（非公開）。 */
  readonly maxSlotsThisTurn: number | null
  readonly remainingSlots: number | null
  /** 決定論 RNG（会心判定）の初期シード。 */
  readonly rngSeed: number
  readonly progress: EconomyProgress | null
  /** roundEndVictory 進行中に表示可能な B 手番末判定待ち条件（中世解禁・自軍経済達成）。霧中の敵経済は null。 */
  readonly pendingRoundEndVictory: "ScienceVictory" | "EconomicVictory" | null
  /** 進行中は見込み、決着後は決着時の確定値。霧ありの進行中は null（非表示）。 */
  readonly vp: VpBreakdown | null
  /** M15 お題状態（観測射影由来）。お題無効時は null。 */
  readonly objective: ObjectiveHudInfo | null
}

/** HUD・結果画面に表示する勢力ごとのお題状態（PlayerObservation 由来）。 */
export interface ObjectiveHudInfo {
  readonly shown: boolean
  readonly drawn: boolean
  readonly chosen: ObjectiveCard | null
  /** 選んだ本人と God のみ。決着後も相手には常に null。 */
  readonly discarded: ObjectiveCard | null
  readonly completed: boolean
  readonly completedTurn: number | null
  readonly vpBonusAwarded: number
  readonly progress: ObjectiveProgress | null
}

export interface EconomyHud {
  /** 島 ID（互換経路は null）。島固有の文明名・技術名を引く。 */
  readonly islandId: IslandId | null
  readonly rows: Readonly<Record<PlayerId, EconomyHudRow>>
  /** true なら vp は決着時の確定値。 */
  readonly final: boolean
  /** 手番の勢力（行動枠はこの勢力にだけ意味がある）。 */
  readonly activePlayer: PlayerId
  /** VP 内訳を表示してよい（霧なし・決着後・God）。 */
  readonly vpShown: boolean
  /** B 手番末まとめ判定ルール（roundEndVictory）が有効か。 */
  readonly roundEndVictory: boolean
}

/**
 * 資金・接続/飛び地・経済勝利進捗・撃破数・VP 内訳の表示用データ。projectObservation(game, viewer) の結果だけを読む。
 * viewer を省略すると全公開（God。テスト・デバッグ用）。画面では必ず effectiveViewer を渡す。
 */
export function buildEconomyHud(game: EngineState, viewer: ObservationViewer = "God"): EconomyHud {
  const obs = projectObservation(game, viewer)
  // 全公開（霧なし・決着後・God）のときだけ VP 内訳を出す。進行中は見込みを計算し、決着後は確定値。
  const publicView = viewer === "God" || !obs.fogEnabled || obs.status === "Finished"
  const vp = !publicView
    ? null
    : (obs.vpBreakdown ?? computeVpBreakdown(game.tiles, game.connectedTiles, game.treasury, game.defeatedEnemyCount, game.config, game))
  // 観測できているマス（スナップショット）だけを core の集計関数へ渡す。視界外のマスは含まれない。
  const observedTiles = Object.fromEntries(
    Object.values(obs.tiles)
      .filter((tile) => tile.snapshot !== null && tile.terrain !== null)
      .map((tile) => [tile.id, { owner: tile.snapshot?.owner ?? null, terrain: tile.terrain, facilities: tile.snapshot?.facilities ?? [] }]),
  ) as unknown as Parameters<typeof countConnectedAndEnclave>[0]
  const roundEndActive = game.config.roundEndVictory && obs.status === "Playing"
  const objectivesActive = game.config.objectivesEnabled || obs.ownObjective !== undefined
  const objectiveOf = (player: PlayerId): ObjectiveHudInfo | null => {
    if (!objectivesActive) return null
    const raw =
      viewer === "God"
        ? player === "A"
          ? obs.ownObjective
          : obs.opponentObjective
        : player === viewer
          ? obs.ownObjective
          : obs.opponentObjective
    if (raw === null || raw === undefined) {
      return {
        shown: false,
        drawn: false,
        chosen: null,
        discarded: null,
        completed: false,
        completedTurn: null,
        vpBonusAwarded: 0,
        progress: null,
      }
    }
    return {
      shown: true,
      drawn: raw.drawn,
      chosen: raw.chosen,
      discarded: raw.discarded,
      completed: raw.completed,
      completedTurn: raw.completedTurn,
      vpBonusAwarded: raw.vpBonusAwarded,
      progress: raw.progress,
    }
  }
  const row = (player: PlayerId): EconomyHudRow => {
    const economy = obs.economy[player]
    const hasMedieval = obs.techs[player].includes("Medieval")
    const base = {
      player,
      civilization: publicCivilizationIds(game)[player],
      medievalCost: getTechCost(game.config, "Medieval", player, observedFactionSources(game, obs, player)),
      defeatedEnemies: obs.defeatedEnemyCount[player],
      unlockedTechs: obs.techs[player],
      maxSlotsThisTurn: player === obs.activePlayer ? obs.maxSlotsThisTurn : null,
      remainingSlots: player === obs.activePlayer ? obs.remainingSlots : null,
      rngSeed: game.config.rngSeed,
      vp: vp === null ? null : vp[player],
      objective: objectiveOf(player),
    }
    if (!economy.shown) {
      return {
        ...base,
        shown: false,
        treasury: null,
        connectedTiles: null,
        enclaveTiles: null,
        science: null,
        facilities: null,
        exploredRuins: null,
        progress: null,
        pendingRoundEndVictory: roundEndActive && hasMedieval ? "ScienceVictory" : null,
      }
    }
    const { connected, enclave } = countConnectedAndEnclave(observedTiles, economy.connectedTiles, player)
    const facilities = countOwnedFacilities(observedTiles as unknown as Parameters<typeof countOwnedFacilities>[0], player)
    const econConnected = obs.economicConnectedCounts[player] ?? economy.connectedTiles.length
    const lockedIn = player === "A" && obs.roundEndLockedEconA === true
    const treasuryTarget = getEconomicVictoryTreasury(game.config, player, observedFactionSources(game, obs, player))
    const achieved = lockedIn || (econConnected >= game.config.economicVictoryTiles && economy.treasury >= treasuryTarget)
    const progress: EconomyProgress = {
      connected: econConnected,
      connectedTarget: game.config.economicVictoryTiles,
      treasury: economy.treasury,
      treasuryTarget,
      achieved,
      excludeCaptured: game.config.economicExcludeCapturedTiles,
      lockedIn,
    }
    const pendingRoundEndVictory = !roundEndActive ? null : hasMedieval ? "ScienceVictory" : achieved ? "EconomicVictory" : null
    return {
      ...base,
      shown: true,
      treasury: economy.treasury,
      connectedTiles: connected,
      enclaveTiles: enclave,
      science: economy.science,
      facilities,
      exploredRuins: economy.exploredRuinsCount,
      progress,
      pendingRoundEndVictory,
    }
  }
  return {
    islandId: game.islandId !== undefined && isFlavorIslandId(game.islandId) ? game.islandId : null,
    rows: { A: row("A"), B: row("B") },
    final: obs.vpBreakdown !== null,
    activePlayer: obs.activePlayer,
    vpShown: vp !== null,
    roundEndVictory: game.config.roundEndVictory,
  }
}
