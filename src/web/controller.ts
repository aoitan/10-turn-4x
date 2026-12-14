// 画面の状態遷移（純粋ロジック）。DOM に触れず、エンジンの公開操作だけを呼ぶ。
// 1操作 = エンジンの1操作（stepUnit / attackUnit / endPlayerTurn）。画面は結果を描くだけ。
import {
  additionalResearch,
  attackUnit,
  buildFacility,
  canBuildFacility,
  chooseRuinsReward,
  createInitialState,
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
  getEffectiveRecruitCost,
  stepAiPlayer,
  MAX_AI_STEPS_PER_TURN,
} from "../core/engine.ts"
import type { AiDecision, AiProfile, CivilizationId, CommandResult, EngineState } from "../core/engine.ts"
import type { GameEvent } from "../core/events.ts"
import { getBoardPreset } from "../core/map-graph.ts"
import { isEventObservableBy, projectEventsForPlayer, projectObservation, renumberVisibleSeq } from "../core/observation.ts"
import type { ObservationViewer, PlayerObservation } from "../core/observation.ts"
import { DEFAULT_RULE_CONFIG, createRuleConfig, getEconomicVictoryTreasury, getTechCost } from "../core/ruleset.ts"
import type { RuleConfig } from "../core/ruleset.ts"
import type { BoardId, FacilityType, GameStatus, PendingRuinsChoice, PlayerId, TechId, TileId, UnitId, VpBreakdown } from "../core/types.ts"
import { FACILITY_TYPES, PLAYER_IDS, SPREADABLE_TECHS, TECH_IDS, sortedUnitIds } from "../core/types.ts"
import { countConnectedAndEnclave } from "../core/supply.ts"
import { unitAt } from "../core/validation.ts"
import { computeVpBreakdown, countOwnedFacilities } from "../core/victory.ts"
import { predictRangedDamage } from "./board.ts"
import { interpretBoardKey, moveHexCursor } from "./keyboard.ts"
import type { Direction } from "./keyboard.ts"
import {
  formatAiStatusText,
  formatCommandRejection,
  formatEventMessage,
  formatResourceVariantEffect,
  formatResourceVariantName,
  formatRuinsChoicePrompt,
  formatSystemMessage,
} from "./messages.ts"
import type { SystemMessage, UiHint } from "./messages.ts"

/** 盤面の縮尺段階（M6b-01）。 */
export const BOARD_ZOOM_PERCENTS = [50, 75, 100, 125, 150] as const
export type BoardZoomPercent = (typeof BOARD_ZOOM_PERCENTS)[number]
export type BoardZoom = "fit" | BoardZoomPercent
export const DEFAULT_BOARD_ZOOM: BoardZoom = 100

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
}

/** 直前に AI が打った手（思考理由を含む。表示してよいかは visibleAiStatus が決める）。 */
export interface LastAiDecision {
  readonly player: PlayerId
  readonly decision: AiDecision
  readonly fallback: boolean
}

export interface AppState {
  readonly boardId: BoardId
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
  readonly civilizations: Readonly<Record<PlayerId, CivilizationId>>
  /** 徴兵の配置先マスを選んでいる最中（候補が2マス以上のとき）。 */
  readonly recruiting: boolean
  /** 対戦モード（既定は人間 vs 人間）。 */
  readonly matchMode: MatchMode
  readonly aiProfile: AiProfile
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
  if (state.uncheckedMode || pendingRuinsChoiceOf(state) === null) return null
  return { ...state, recruiting: false, lastRejection: null, hint: { kind: "RuinsChoicePending" } }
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
  // 遺跡報酬の選択フェーズ（行動枠0）では、候補を選ぶまで通常の操作をすべて止める。
  const playing = game.status === "Playing" && !isReadOnlyView(state) && pendingChoice === null
  const selected = state.selectedUnitId
  const canBuild = Object.fromEntries(
    FACILITY_TYPES.map((facility) => [
      facility,
      playing && (state.uncheckedMode || (selected !== null && canBuildFacility(game, selected, facility))),
    ]),
  ) as Record<FacilityType, boolean>
  const recruitCandidates = playing ? getAvailableRecruitTiles(game) : []
  const recruitCost = getEffectiveRecruitCost(game, game.activePlayer)
  const affordable = playing && game.remainingSlots >= 1 && game.treasury[game.activePlayer] >= recruitCost
  const player = game.activePlayer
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
          cost: getTechCost(game.config, tech, player),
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
    recruitCandidates,
    recruitMisfireReady: affordable && recruitCandidates.length === 0,
    inRuinsChoice: pendingChoice !== null,
    pendingRuinsChoice: pendingChoice,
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
  readonly civilizations: Readonly<Record<PlayerId, CivilizationId>>
  readonly matchMode: MatchMode
  readonly aiProfile: AiProfile
  readonly aiAutoPlay: boolean
}

function buildState(o: StartOptions, log: (game: EngineState) => readonly LogEntry[]): AppState {
  const game = createInitialState(o.boardId, configForState(o.seaPassable, o.fogEnabled, o.baseConfig, o.civilizations))
  return {
    boardId: o.boardId,
    game,
    selectedUnitId: null,
    cursorTile: firstUnitTile(game, 0),
    uncheckedMode: o.unchecked,
    seaPassable: o.seaPassable,
    fogEnabled: o.fogEnabled,
    viewMode: o.viewMode,
    boardZoom: o.boardZoom,
    baseConfig: o.baseConfig,
    civilizations: o.civilizations,
    recruiting: false,
    matchMode: o.matchMode,
    aiProfile: o.aiProfile,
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
    matchMode: state.matchMode,
    aiProfile: state.aiProfile,
    aiAutoPlay: state.aiAutoPlay,
    ...overrides,
  }
  const { label } = getBoardPreset(o.boardId)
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
  readonly aiAutoPlay?: boolean
  /** 土台の設定（例: M4B_RULE_CONFIG は霧なし）。fogEnabled / seaPassable は設定の値に従う。 */
  readonly config?: RuleConfig
  /** 勢力ごとの選択文明（M9）。省略時は config から逆引き（既定は none）。 */
  readonly civilizations?: Partial<Record<PlayerId, CivilizationId>>
}

/** 記録を持たない開始状態。第1引数は盤面 ID、またはオプション（config で M4B_RULE_CONFIG などを指定できる）。 */
export function createAppState(boardOrOptions: BoardId | CreateAppOptions = "grid6x6_hex", seaPassableArg = false): AppState {
  const options: CreateAppOptions = typeof boardOrOptions === "string" ? { boardId: boardOrOptions, seaPassable: seaPassableArg } : boardOrOptions
  const baseConfig = options.config ?? DEFAULT_RULE_CONFIG
  const civilizations: Readonly<Record<PlayerId, CivilizationId>> = Object.freeze({
    A: options.civilizations?.A ?? civilizationOfConfig(baseConfig, "A"),
    B: options.civilizations?.B ?? civilizationOfConfig(baseConfig, "B"),
  })
  return buildState(
    {
      boardId: options.boardId ?? "grid6x6_hex",
      unchecked: false,
      seaPassable: options.seaPassable ?? baseConfig.seaPassable,
      fogEnabled: options.fogEnabled ?? baseConfig.fogEnabled,
      viewMode: options.viewMode ?? "active",
      boardZoom: options.boardZoom ?? DEFAULT_BOARD_ZOOM,
      baseConfig,
      civilizations,
      matchMode: options.matchMode ?? "human-vs-human",
      aiProfile: options.aiProfile ?? "balanced",
      aiAutoPlay: options.aiAutoPlay ?? true,
    },
    () => [],
  )
}

/** 勢力 player の文明を変更し、同じ盤面で最初からやり直す。 */
export function setCivilization(state: AppState, player: PlayerId, civ: CivilizationId): AppState {
  if (!CIVILIZATION_IDS.includes(civ) || state.civilizations[player] === civ) return state
  const civilizations = Object.freeze({ ...state.civilizations, [player]: civ })
  const civName = getCivilizationSpec(civ).name
  return startGame(state, { civilizations }, (label) => ({ kind: "CivilizationChanged", player, civName, label }))
}

/** 盤面を選んで最初から始める。検証モード・海進入・霧・視点の設定は保つ。 */
export function selectBoard(state: AppState, boardId: BoardId): AppState {
  return startGame(state, { boardId }, (label) => ({ kind: "BoardSelected", label }))
}

/** 同じ盤面を最初からやり直す。 */
export function restartGame(state: AppState): AppState {
  return startGame(state, {}, (label) => ({ kind: "GameRestarted", label }))
}

/** 海へ進入可（航路テスト）を切り替え、同じ盤面を新しい設定で最初から始める。 */
export function toggleSeaPassable(state: AppState): AppState {
  const enabled = !state.seaPassable
  return startGame(state, { seaPassable: enabled }, (label) => ({ kind: "SeaModeChanged", enabled, label }))
}

/** 戦場の霧を切り替え、同じ盤面を新しい設定で最初から始める。 */
export function toggleFogEnabled(state: AppState): AppState {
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
    lastAiDecision: null,
    selectedUnitId: null,
    recruiting: false,
    lastRejection: null,
    hint: null,
    log: [...state.log, entry],
  }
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
    return { label: "部隊", value: `${unit.id}（勢力${unit.owner}、HP${unit.hp}、移動力${unit.mp}、${state}）` }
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
  const resourceVariant = isLand && observed.feature === "Resource" ? game.config.resourceVariants[tileId] : undefined
  const featureLabel = resourceVariant !== undefined ? `資源:${formatResourceVariantName(resourceVariant)}` : DETAIL_FEATURE[observed.feature ?? "Plain"]
  rows.push(
    { label: "地形", value: `${DETAIL_TERRAIN[terrain]}${isLand ? `（${featureLabel}）` : ""}${capital === null ? "" : `・勢力${capital}の首都`}` },
    ...(resourceVariant === undefined ? [] : [{ label: "資源効果", value: formatResourceVariantEffect(resourceVariant) }]),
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
        ? `${selectedUnitId}から射撃できる（予測先制ダメージ${predictRangedDamage(game, selectedUnitId, tileId)}。進入なし）`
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
    return { event, visibleTo, eventByViewer }
  })
  for (const p of PLAYER_IDS) {
    if (cursor[p] !== shown[p].length) throw new Error(`observeEvents: ${p} の可視イベント数が一致しない（${cursor[p]} / ${shown[p].length}）`)
  }
  return observed
}

/** 観測済みイベント列をログ項目へ変換する。 */
function eventEntries(observed: readonly ObservedGameEvent[]): LogEntry[] {
  return observed.map(({ event, visibleTo, eventByViewer }) => {
    const textByViewer: Partial<Record<PlayerId, string>> = {}
    for (const p of visibleTo) textByViewer[p] = formatEventMessage(eventByViewer[p] ?? event)
    return {
      tone: "event",
      turn: event.turn,
      player: "player" in event ? event.player : "owner" in event ? event.owner : null,
      text: formatEventMessage(event),
      textByViewer,
      visibleTo,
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
  if (viewer === "God" || app.game.status === "Finished") {
    return app.lastObservedEvents.map((e) => e.event)
  }
  const shown = app.lastObservedEvents.filter((e) => e.visibleTo.includes(viewer)).map((e) => e.eventByViewer[viewer] ?? e.event)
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
  const entries = viewer === "God" || status === "Finished" ? app.log : app.log.filter((entry) => entry.visibleTo.includes(viewer))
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
function applyResult(state: AppState, result: CommandResult): AppState {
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
    lastRejection: null,
    hint: null,
  }
}

/**
 * AI の1手を進める。手は core の stepAiPlayer が決め、結果は人間の通常コマンドと同じ規則（isEventObservableBy・projectEventForViewer）でログへ積む。
 * AI 手番でなければ変更なし。視点は effectiveViewer が人間に固定するので、AI 側の視界はここでは描かれない。
 */
export function advanceAiStep(state: AppState): AppState {
  if (!isAiTurn(state)) return state
  const before = state.game
  const outcome = stepAiPlayer(before, { profile: state.aiProfile, blockedUnexploredTiles: state.aiBlockedUnexplored })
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
    aiBlockedUnexplored: turnPassed || after.status === "Finished" ? [] : outcome.blockedUnexploredTiles,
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
    return { ...applyResult(moved, recruitUnit(game, tileId)), recruiting: false }
  }

  const occupant = unitAt(game, tileId)
  const ownOccupant = occupant !== undefined && occupant.owner === game.activePlayer ? occupant : undefined
  const selectedId = state.selectedUnitId

  if (selectedId === null) {
    if (ownOccupant !== undefined) return { ...moved, selectedUnitId: ownOccupant.id, lastRejection: null, hint: null }
    if (state.uncheckedMode && occupant !== undefined) {
      // 手番外の部隊を動かそうとした扱いにして、エンジンの拒否文言を確かめる。
      return applyResult(moved, stepUnit(game, occupant.id, tileId))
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
  const next = applyResult(moved, command)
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
  return settle(applyResult(state, unlockTech(state.game, tech)))
}

/** 追加研究（行動枠1と資金を使い、科学を得る。ファンブルは半減）。 */
export function triggerAdditionalResearch(state: AppState): AppState {
  if (isReadOnlyView(state)) return state
  const blocked = ruinsChoiceBlock(state)
  if (blocked !== null) return blocked
  return settle(applyResult(state, additionalResearch(state.game)))
}

/** 手番終了。次の手番の最初の部隊へカーソルを移す。 */
export function endCurrentTurn(state: AppState): AppState {
  if (state.game.status === "Finished" || isReadOnlyView(state)) return state
  const blocked = ruinsChoiceBlock(state)
  if (blocked !== null) return blocked
  const next = applyResult(state, endPlayerTurn(state.game))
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
  const next = applyResult(state, chooseRuinsReward(state.game, choiceIndex))
  if (next.game === state.game) return next
  const turnPassed = next.game.activePlayer !== state.game.activePlayer || next.game.turn !== state.game.turn
  const settled = settle({ ...next, selectedUnitId: null, recruiting: false, aiBlockedUnexplored: turnPassed || next.game.status === "Finished" ? [] : next.aiBlockedUnexplored })
  if (!turnPassed) return settled
  // 次の手番の部隊へカーソルを移すのは、その部隊が見える視点（次の手番の勢力か God）のときだけ。
  const viewer = effectiveViewer(settled)
  return viewer === "God" || viewer === settled.game.activePlayer ? { ...settled, cursorTile: firstUnitTile(settled.game, state.cursorTile) } : settled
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
  const next = applyResult({ ...state, recruiting: false }, buildFacility(game, unitId, facility))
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
  return { ...applyResult(state, recruitUnit(game, candidates[0])), recruiting: false }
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
  /** 選択中の文明 ID（M9）。 */
  readonly civilization: CivilizationId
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
}

export interface EconomyHud {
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
  const row = (player: PlayerId): EconomyHudRow => {
    const economy = obs.economy[player]
    const hasMedieval = obs.techs[player].includes("Medieval")
    const base = {
      player,
      civilization: civilizationOfConfig(game.config, player),
      medievalCost: getTechCost(game.config, "Medieval", player),
      defeatedEnemies: obs.defeatedEnemyCount[player],
      unlockedTechs: obs.techs[player],
      maxSlotsThisTurn: player === obs.activePlayer ? obs.maxSlotsThisTurn : null,
      remainingSlots: player === obs.activePlayer ? obs.remainingSlots : null,
      rngSeed: game.config.rngSeed,
      vp: vp === null ? null : vp[player],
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
    const treasuryTarget = getEconomicVictoryTreasury(game.config, player)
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
    rows: { A: row("A"), B: row("B") },
    final: obs.vpBreakdown !== null,
    activePlayer: obs.activePlayer,
    vpShown: vp !== null,
    roundEndVictory: game.config.roundEndVictory,
  }
}
