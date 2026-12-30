// ブラウザの画面。DOM の取得とイベントの配線だけを行い、規則と状態遷移は controller.ts / keyboard.ts に任せる。
// 文言は messages.ts、盤面の SVG・ドック・HUD の HTML は board.ts、群島セレクト・島セットアップの HTML は screens.ts にある。
// M14-WP6: 2ステップ導入（群島セレクト→島セットアップ）→ 100dvh 1画面の本編（盤面主役＋フローティングHUD＋選択時ボトムドック）。
import {
  CIV_ABILITY_BY_ID,
  getEquippedAbilityIds,
  recordDropToProfile,
  resolveOverflowDiscardNew,
  resolveOverflowReplaceItem,
  rollAbilityDrop,
  toggleEquipAbility,
} from "../core/civ-abilities.ts"
import type { PlayerProfile } from "../core/civ-abilities.ts"
import { BUILD_VICTORY_GOALS, decodeBuildCode, encodeBuildCode } from "../core/build-code.ts"
import type { BuildVictoryGoal, SharedBuild } from "../core/build-code.ts"
import { AI_ENGINES } from "../core/ismcts-ai.ts"
import { recordMatchResult } from "../core/profile-records.ts"
import type { RecordMatchOutcome } from "../core/profile-records.ts"
import { getBoardPreset } from "../core/map-graph.ts"
import { BOARD_ARCHETYPE_IDS, measureBoardStructure } from "../core/board-generator.ts"
import { FACILITY_TYPES, TECH_IDS } from "../core/types.ts"
import type { FacilityType, TechId, TileId } from "../core/types.ts"
import { resolveAssetSlotHref } from "./asset-pack.ts"
import {
  buildBoardView,
  computeBoardDisplayWidth,
  computeBoardLayout,
  computeEffectiveFitPercent,
  describeSelection,
  renderBoardSvg,
  renderContextDockHtml,
  renderEconomyHudHtml,
  renderEmblemsHtml,
  renderGoalStripHtml,
  renderLegendHtml,
  renderObjectiveBadgeHtml,
  renderObjectiveChoiceOptionsHtml,
  renderResultScoresHtml,
  renderRuleGuideHtml,
  renderRuinsChoiceOptionsHtml,
} from "./board.ts"
import { createAudioEngine } from "./audio.ts"
import { createModalManager } from "./modal-manager.ts"
import { loadPlayerProfile, savePlayerProfile } from "./profile-storage.ts"
import { createResultView } from "./result-view.ts"
import { EFFECT_SPEEDS, getAiStepDelayMs, getEffectDurationScale, planSoundCues, planVisualEffects } from "./effects.ts"
import type { FxCue } from "./effects.ts"
import {
  AI_AUTO_INTERVAL_MS,
  MATCH_MODES,
  SELECTABLE_BOARDS,
  advanceAiStep,
  advanceAiTurn,
  applyBoardKey,
  applyCustomCivToApp,
  availableActions,
  backToArchipelago,
  buildEconomyHud,
  buildFacilityForSelection,
  canStepBoardZoom,
  chooseObjectiveAction,
  chooseRuinsRewardAction,
  clickOrActivateTile,
  createAppState,
  deselectUnit,
  describeTileDetail,
  effectiveViewer,
  endCurrentTurn,
  exportReplayRecord,
  isAiTurn,
  isReadOnlyView,
  openIslandSetup,
  prepareOpponentBuildMatch,
  restartGame,
  returnToIslandSetup,
  selectBoard,
  setAiEngine,
  setAiProfile,
  setBoardZoom,
  setCivilization,
  setCursorTile,
  setMatchMode,
  setViewMode,
  shouldScheduleAiTimer,
  startIslandMatch,
  stepBoardZoom,
  toggleAiAutoPlay,
  toggleFogEnabled,
  toggleSeaPassable,
  toggleUncheckedMode,
  triggerAdditionalResearch,
  triggerRecruit,
  unlockTechForActivePlayer,
  VIEW_MODES,
  visibleAiStatus,
  visibleFeedback,
  visibleLog,
  visibleObjectiveChoice,
  visibleRecentEvents,
  visibleRuinsChoice,
} from "./controller.ts"
import type { AppState, BoardZoom } from "./controller.ts"
import { BOARD_MODES, currentIslandManifest, rerollBoardSeed, setBoardArchetype, setBoardMode, setBoardSeed } from "./controller.ts"
import { AI_PROFILES, projectObservation } from "../core/engine.ts"
import { ALL_ISLAND_IDS, getIslandFlavor, isFlavorIslandId } from "./flavors/index.ts"
import type { FlavorIslandId } from "./flavors/index.ts"
import {
  DOCK_FOCUS_ORDER,
  PointerFocusGuard,
  computeScrollForZoom,
  computeScrollToReveal,
  cursorTileForFocusIn,
  cycleFocus,
  focusedTileIdOf,
  handleBoardKeyFocus,
  isBoardFocus,
  pickFocusFallback,
} from "./focus.ts"
import type { FocusTargetId } from "./focus.ts"
import { interpretBoardKey, parseBoardKey } from "./keyboard.ts"
import {
  EMPTY_MEMO,
  KEY_GUIDE,
  MEMO_FIELDS,
  formatBoardZoomStatus,
  formatBuildButtonLabel,
  formatGameStatusSummary,
  formatInputHint,
  formatLogLabel,
  formatMemoMarkdown,
  formatPlayerTurnLabel,
  formatRecruitButtonLabel,
  formatRecruitMisfireNote,
  formatResearchButtonLabel,
  formatTechButtonLabel,
  formatTechName,
} from "./messages.ts"
import type { WorkMemo } from "./messages.ts"
import {
  carryOverResultDropState,
  describeIslandSetupHead,
  hasPendingOverflowDrop,
  renderArchiveCardsHtml,
  renderCivCardsHtml,
  renderCodexModalHtml,
  renderRecordsModalHtml,
  renderIslandCardsHtml,
  renderMatchModePillsHtml,
  renderBoardSetupHtml,
  parseBoardSeedInput,
  renderMyCivPanelHtml,
  renderResultDropHtml,
  resolveToastTransition,
} from "./screens.ts"
import type { ResultDropViewState, ToastTransitionSnapshot } from "./screens.ts"

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id)
  if (found === null) throw new Error(`要素 #${id} がない`)
  return found as T
}

// ---- 画面（Step 1 / Step 2 / 本編） ----
const archipelagoScreenEl = element("archipelago-screen")
const islandSetupScreenEl = element("island-setup-screen")
const gameScreenEl = element("game-screen")
const islandCardsEl = element("island-cards")
const archiveCardsEl = element("archive-cards")
const islandBackButton = element<HTMLButtonElement>("island-back")
const islandSetupTitleEl = element("island-setup-title")
const islandSetupSubEl = element("island-setup-sub")
const setupModesEl = element("setup-modes")
const setupBoardPanelEl = element("setup-board-panel")
const myCivPanelEl = element("my-civ-panel")
const setupCivAEl = element("island-civ-a")
const setupCivBEl = element("island-civ-b")
const setupAiProfileEl = element<HTMLSelectElement>("setup-ai-profile")
// Issue #6: ビルド共有・他人の文明・相手 AI の方式（比較用トグル）
const buildShareCodeEl = element("build-share-code")
const buildShareCopyButton = element<HTMLButtonElement>("build-share-copy")
const buildShareGoalEl = element<HTMLSelectElement>("build-share-goal")
const buildShareCopyStatusEl = element("build-share-copy-status")
const opponentBuildInputEl = element<HTMLInputElement>("opponent-build-input")
const opponentBuildLoadButton = element<HTMLButtonElement>("opponent-build-load")
const opponentBuildClearButton = element<HTMLButtonElement>("opponent-build-clear")
const opponentBuildStatusEl = element("opponent-build-status")
const setupAiEngineEl = element<HTMLSelectElement>("setup-ai-engine")
const islandStartButton = element<HTMLButtonElement>("island-start")

// ---- 本編: トップバー・盤面・ドック ----
const statusEl = element("status")
const islandNameEl = element("island-name")
const turnLabelEl = element("turn-label")
const turnPlatesEl = element("turn-plates")
const turnCivLabelEl = element("turn-civ-label")
const actionPipsEl = element("action-pips")
const economyHudEl = element("economy-hud")
const goalStripEl = element("goal-strip")
const aiStatusEl = element("ai-status")
const boardEl = element("board")
const emblemsPillEl = element<HTMLButtonElement>("emblems-pill")
const emblemsDetailEl = element("emblems-detail")
const objectivePillEl = element<HTMLButtonElement>("objective-pill")
const objectiveDetailEl = element("objective-detail")
const hintEl = element("hint")
const rejectionEl = element("rejection")
const toastEl = element<HTMLButtonElement>("toast-log")
const recruitNoteEl = element("recruit-note")
const contextDockEl = element("context-dock")
const dockPortraitEl = element("dock-portrait")
const selectionEl = element("selection")
const tileDetailEl = element("tile-detail")
const combatPreviewEl = element("combat-preview")
const deselectButton = element<HTMLButtonElement>("deselect")
const endTurnButton = element<HTMLButtonElement>("end-turn")
const recruitButton = element<HTMLButtonElement>("recruit")
const zoomFitButton = element<HTMLButtonElement>("zoom-fit")
const zoomOutButton = element<HTMLButtonElement>("zoom-out")
const zoomResetButton = element<HTMLButtonElement>("zoom-reset")
const zoomInButton = element<HTMLButtonElement>("zoom-in")
const zoomStatusEl = element("zoom-status")
const openTechButton = element<HTMLButtonElement>("open-tech")
const openEconomyButton = element<HTMLButtonElement>("open-economy")
const openLogButton = element<HTMLButtonElement>("open-log")
const openResultButton = element<HTMLButtonElement>("open-result")
const buildButtons: Readonly<Record<FacilityType, HTMLButtonElement>> = {
  Economic: element<HTMLButtonElement>("build-economic"),
  Science: element<HTMLButtonElement>("build-science"),
  Defense: element<HTMLButtonElement>("build-defense"),
}

// ---- メニュー・開発者ドロワー ----
const openSettingsButton = element<HTMLButtonElement>("open-settings")
const settingsMenuEl = element("settings-menu")
const openDevButton = element<HTMLButtonElement>("open-dev")
const devDrawerEl = element<HTMLDetailsElement>("dev-drawer")
const devCloseButton = element<HTMLButtonElement>("dev-close")
const restartButton = element<HTMLButtonElement>("restart")
const backToArchipelagoButton = element<HTMLButtonElement>("back-to-archipelago")
const boardSelect = element<HTMLSelectElement>("board-select")
const civASelect = element<HTMLSelectElement>("civ-a")
const civBSelect = element<HTMLSelectElement>("civ-b")
const matchModeEl = element<HTMLSelectElement>("match-mode")
const aiProfileEl = element<HTMLSelectElement>("ai-profile")
const aiEngineEl = element<HTMLSelectElement>("ai-engine")
const viewModeEl = element<HTMLSelectElement>("view-mode")
const aiAutoEl = element<HTMLInputElement>("ai-auto")
const fogEnabledEl = element<HTMLInputElement>("fog-enabled")
const aiSpeedEl = element<HTMLSelectElement>("ai-speed")
const aiStepButton = element<HTMLButtonElement>("ai-step")
const aiRunTurnButton = element<HTMLButtonElement>("ai-run-turn")
const seaPassableEl = element<HTMLInputElement>("sea-passable")
const uncheckedEl = element<HTMLInputElement>("unchecked")
const openResultDevButton = element<HTMLButtonElement>("open-result-dev")

// ---- 技術・両国・遺跡・ガイド・結果・ログ ----
const TECH_BUTTON_ID = { Combat: "tech-combat", Navigation: "tech-navigation", Domestic: "tech-domestic", Medieval: "tech-medieval" } as const satisfies Record<TechId, FocusTargetId>
const techButtons: Readonly<Record<TechId, HTMLButtonElement>> = {
  Combat: element<HTMLButtonElement>("tech-combat"),
  Navigation: element<HTMLButtonElement>("tech-navigation"),
  Domestic: element<HTMLButtonElement>("tech-domestic"),
  Medieval: element<HTMLButtonElement>("tech-medieval"),
}
const researchButton = element<HTMLButtonElement>("additional-research")
const techStatusEl = element("tech-status")
const techModalEl = element("tech-modal")
const economyModalEl = element("economy-modal")
const economyDetailEl = element("economy-detail")
const ruinsModalEl = element("ruins-modal")
const ruinsChoicePanelEl = element("ruins-choice-panel")
const ruinsChoicePromptEl = element("ruins-choice-prompt")
const ruinsChoiceOptionsEl = element("ruins-choice-options")
const ruinsEmblemsEl = element("ruins-emblems")
const objectiveModalEl = element("objective-modal")
const objectiveChoicePanelEl = element("objective-choice-panel")
const objectiveChoicePromptEl = element("objective-choice-prompt")
const objectiveChoiceOptionsEl = element("objective-choice-options")
const guideModalEl = element("guide-modal")
const guideBodyEl = element("guide-body")
const resultModalEl = element("result-modal")
const resultTitleEl = element("result-title")
const resultSubtitleEl = element("result-subtitle")
const resultEpilogueBoxEl = element("result-epilogue-box")
const resultEpilogueEl = element("result-epilogue")
const resultDropEl = element("result-drop")
const resultRecordEl = element("result-record")
const resultScoresEl = element("result-scores")
const codexModalEl = element("codex-modal")
const codexBodyEl = element("codex-body")
const codexCloseButton = element<HTMLButtonElement>("codex-close")
const archipelagoCodexButton = element<HTMLButtonElement>("archipelago-codex")
const recordsModalEl = element("records-modal")
const recordsBodyEl = element("records-body")
const recordsCloseButton = element<HTMLButtonElement>("records-close")
const archipelagoRecordsButton = element<HTMLButtonElement>("archipelago-records")
const openRecordsButton = element<HTMLButtonElement>("open-records")
const replaySectionEl = element("replay-section")
const exportReplayButton = element<HTMLButtonElement>("export-replay")
const replayStatusEl = element("replay-status")
const replayOutputEl = element<HTMLTextAreaElement>("replay-output")
const resultRematchButton = element<HTMLButtonElement>("result-rematch")
const resultSetupButton = element<HTMLButtonElement>("result-setup")
const resultArchipelagoButton = element<HTMLButtonElement>("result-archipelago")
const resultCloseButton = element<HTMLButtonElement>("result-close")
const logDrawerEl = element("log-drawer")
const logEl = element("log")
const fxLayerEl = element("fx-layer")
const turnBannerEl = element("turn-banner")
const audioMuteButton = element<HTMLButtonElement>("audio-mute")
const bgmToggleEl = element<HTMLInputElement>("bgm-toggle")
const seVolumeEl = element<HTMLInputElement>("se-volume")
const bgmVolumeEl = element<HTMLInputElement>("bgm-volume")
const fxSpeedEl = element<HTMLSelectElement>("fx-speed")
const audioEngine = createAudioEngine()
let lastPlayedBatchSeq = 0
let lastPlayedRejection: string | null = null
let bannerTimerId: number | null = null
let toastFadeTimerId: number | null = null
let toastHideTimerId: number | null = null

// 起動は群島セレクト（Step 1）から。既定の島は星冠の白亜神域、対戦モードは 1人プレイ（人間 vs AI）。
let app: AppState = setMatchMode(createAppState({ screen: "archipelago", islandId: "astral_sanctuary" }), "human-vs-ai")
let memo: WorkMemo = EMPTY_MEMO
/** タイル（ユニットなし）を選んだ状態でもボトムドックを出すための UI 局所フラグ。Esc・選択解除・画面遷移で戻す。 */
let dockPinned = false
let appliedThemeKey = ""
let civOptionsFor = ""
let lastLogLength = 0
let lastToastState: ToastTransitionSnapshot = { viewer: null, count: 0, lastSignature: "" }
let lastRuinsPendingKey = ""
let lastObjectivePendingKey = ""

// ---- M16（Issue #5）: 共通プロフィール（localStorage 永続化）・ドロップ・図鑑 ----
let playerProfile: PlayerProfile = loadPlayerProfile()
let useCustomCiv = true
let resultDropState: ResultDropViewState = { status: "none" }
let dropAwardedForCurrentFinish = false
// Issue #17: 決着ごとに1回だけ記録する。結果は結果モーダルの表示用に保持する。
let recordedForCurrentFinish = false
let lastRecordOutcome: RecordMatchOutcome | null = null
let recordsIslandFilter: string | null = null
// Issue #6: 読み込んだ他人の文明（相手側に装備する）と、自分の共有コードの「狙う勝ち方」枠（UI だけの状態）。
let opponentBuild: SharedBuild | null = null
let shareGoal: BuildVictoryGoal = "None"
let opponentBuildMessage: { readonly text: string; readonly tone: "info" | "error" } = { text: "", tone: "info" }

const MODALS: readonly HTMLElement[] = [techModalEl, economyModalEl, guideModalEl, codexModalEl, recordsModalEl, resultModalEl, logDrawerEl]
const { openModal, closeModal, topOpenModal, trapTab } = createModalManager(MODALS, closeSettingsMenu)
const { fillResultModal, renderResultModal, resetShownForCurrentFinish } = createResultView({
  modalEl: resultModalEl,
  titleEl: resultTitleEl,
  subtitleEl: resultSubtitleEl,
  epilogueBoxEl: resultEpilogueBoxEl,
  epilogueEl: resultEpilogueEl,
  dropEl: resultDropEl,
  recordEl: resultRecordEl,
  scoresEl: resultScoresEl,
  rematchButton: resultRematchButton,
  openResultButton,
  openResultDevButton,
  ruinsModalEl,
  objectiveModalEl,
  getApp: () => app,
  getDropState: () => resultDropState,
  getProfile: () => playerProfile,
  getRecordOutcome: () => lastRecordOutcome,
  currentIslandId,
  openModal,
  syncReplayControls,
  resetDropState: resetResultDropState,
  maybeAwardDrop: maybeAwardVictoryDrop,
  maybeRecordResult: maybeRecordMatchResult,
})

function humanPlayerOfMode(mode: AppState["matchMode"]): "A" | "B" | null {
  if (mode === "human-vs-ai") return "A"
  if (mode === "ai-vs-human") return "B"
  return null
}

function opponentSideOf(human: "A" | "B" | null): "A" | "B" {
  return human === "B" ? "A" : "B"
}

function syncCustomAbilitiesToApp(next: AppState): AppState {
  // M16-A01-M04: 育てる文明の人間側は装備0でも固定文明を無印へ戻す（applyCustomCivToApp が resetCivToNone を渡す）。
  return applyCustomCivToApp(next, humanPlayerOfMode(next.matchMode), useCustomCiv, getEquippedAbilityIds(playerProfile), opponentBuild?.abilities ?? [], opponentBuild !== null)
}

/** 自分のビルドの共有コード（今の島・育てる文明の装備・狙う勝ち方）。 */
function ownBuildCode(): string {
  const abilities = useCustomCiv ? getEquippedAbilityIds(playerProfile) : []
  return encodeBuildCode({ islandId: currentIslandId(), victoryGoal: shareGoal, abilities })
}

function describeSharedBuild(build: SharedBuild): string {
  const names = build.abilities.map((id) => `${CIV_ABILITY_BY_ID[id]?.emblem ?? ""}${CIV_ABILITY_BY_ID[id]?.name ?? id}`)
  const goal = buildShareGoalEl.querySelector<HTMLOptionElement>(`option[value="${build.victoryGoal}"]`)?.textContent ?? build.victoryGoal
  return `${getIslandFlavor(build.islandId).title}・能力 ${names.length === 0 ? "なし" : names.join("・")}・狙い ${goal}`
}

function renderBuildSharePanel(): void {
  buildShareGoalEl.value = shareGoal
  buildShareCodeEl.textContent = ownBuildCode()
  setupAiEngineEl.value = app.aiEngine
  opponentBuildClearButton.disabled = opponentBuild === null
  const human = humanPlayerOfMode(app.matchMode)
  const opponent = human === "B" ? "A" : "B"
  const base =
    opponentBuild === null
      ? "他人の共有コードを貼ると、相手（勢力" + opponent + "）にその文明能力を装備して対戦できます。"
      : `他人の文明: ${describeSharedBuild(opponentBuild)}（相手=勢力${opponent}、AI方式=${app.aiEngine === "ismcts" ? "ISMCTS" : "Heuristic"}）`
  opponentBuildStatusEl.textContent = opponentBuildMessage.text === "" ? base : opponentBuildMessage.text
  opponentBuildStatusEl.dataset.tone = opponentBuildMessage.tone
}

function resetResultDropState(): void {
  dropAwardedForCurrentFinish = false
  recordedForCurrentFinish = false
  lastRecordOutcome = null
  // M16-A01-m03: 満杯で未選択のドロップは、選ぶまで捨てない。
  resultDropState = carryOverResultDropState(resultDropState)
}

/**
 * 次の試合（出陣・再戦・やり直し）を始める前に、満杯で保留中のドロップの選択を求める（M16-A01-m03）。
 * 保留中なら選択 UI（セットアップのパネルか結果画面）を出して true を返し、呼び出し側は開始を取りやめる。
 */
function blockedByPendingDrop(trigger: HTMLElement | null): boolean {
  if (!hasPendingOverflowDrop(resultDropState)) return false
  if (app.screen === "setup") {
    renderSetupScreen()
    myCivPanelEl.querySelector<HTMLElement>("#setup-pending-drop button")?.focus()
    return true
  }
  fillResultModal(projectObservation(app.game, effectiveViewer(app)))
  if (resultModalEl.hidden) openModal(resultModalEl, trigger)
  resultDropEl.querySelector<HTMLElement>("button")?.focus()
  return true
}

/** 1人プレイの決着を、実績・リーダーボードへ1回だけ記録して永続化する（Issue #17）。 */
function maybeRecordMatchResult(obs: ReturnType<typeof projectObservation>): void {
  if (recordedForCurrentFinish || obs.status !== "Finished") return
  const human = humanPlayerOfMode(app.matchMode)
  if (human === null) return
  recordedForCurrentFinish = true
  const humanWon = (human === "A" && obs.winner === "WinnerA") || (human === "B" && obs.winner === "WinnerB")
  const objective = app.game.objectives?.[human]
  const outcome = recordMatchResult(playerProfile, {
    islandId: currentIslandId(),
    civId: app.civilizations[human],
    civName: playerProfile.civilization.name,
    abilityIds: app.playerAbilities[human],
    victoryReason: obs.victoryReason,
    result: humanWon ? "win" : obs.winner === "Draw" ? "draw" : "loss",
    vp: obs.vpBreakdown?.[human]?.total ?? 0,
    objectiveId: objective !== undefined && objective.completed && objective.chosen !== null ? objective.chosen.id : null,
    turns: obs.turn,
    seed: app.game.config.rngSeed,
    mode: app.matchMode as "human-vs-ai" | "ai-vs-human",
    playedAt: new Date().toISOString().slice(0, 10),
  })
  lastRecordOutcome = outcome
  if (!outcome.recorded) return
  playerProfile = outcome.profile
  savePlayerProfile(playerProfile)
}

function maybeAwardVictoryDrop(obs: ReturnType<typeof projectObservation>): void {
  if (dropAwardedForCurrentFinish || obs.status !== "Finished") return
  // 保留中の満杯ドロップがあるうちは次の試合を始められないので通常は届かない。届いても保留品を上書きしない。
  if (hasPendingOverflowDrop(resultDropState)) {
    dropAwardedForCurrentFinish = true
    return
  }
  const human = humanPlayerOfMode(app.matchMode)
  if (human === null) return
  const humanWon = (human === "A" && obs.winner === "WinnerA") || (human === "B" && obs.winner === "WinnerB")
  dropAwardedForCurrentFinish = true
  if (!humanWon) {
    resultDropState = { status: "none" }
    return
  }
  const drop = rollAbilityDrop(
    currentIslandId(),
    obs.victoryReason,
    (app.game.config.rngSeed ^ (playerProfile.civilization.totalDrops * 0x9e3779b9)) >>> 0,
  )
  const outcome = recordDropToProfile(playerProfile, drop)
  playerProfile = outcome.profile
  savePlayerProfile(playerProfile)
  if (outcome.status === "added") {
    resultDropState = {
      status: "added",
      item: outcome.item,
      isNewToCodex: outcome.isNewToCodex,
      equippedNow: false,
    }
  } else {
    resultDropState = {
      status: "overflow",
      pendingItem: outcome.pendingItem,
      isNewToCodex: outcome.isNewToCodex,
    }
  }
}

function openRecordsModal(trigger: HTMLElement | null): void {
  recordsBodyEl.innerHTML = renderRecordsModalHtml(playerProfile, recordsIslandFilter)
  openModal(recordsModalEl, trigger)
}

function openCodexModal(trigger: HTMLElement | null): void {
  codexBodyEl.innerHTML = renderCodexModalHtml(playerProfile)
  openModal(codexModalEl, trigger)
}

// AI 自動進行のタイマーは常にこの1つのハンドルだけで持つ。予約の前に必ず clearAiTimer で古いものを止める。
let aiTimerId: number | null = null

function clearAiTimer(): void {
  if (aiTimerId === null) return
  window.clearTimeout(aiTimerId)
  aiTimerId = null
}

function isReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
}

function isNarrowViewport(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 900px)").matches
}

/** いま表示している島（互換盤面・島未選択は古典地中海）。 */
function currentIslandId(): FlavorIslandId {
  return app.islandId !== null && isFlavorIslandId(app.islandId) ? app.islandId : "classic_mediterranean"
}

// ---- テーマ・音響プリセット（島フレーバーの themeTokens / audioPreset と同期） ----
function applyIslandTheme(): void {
  const islandId = currentIslandId()
  if (appliedThemeKey === islandId) return
  appliedThemeKey = islandId
  const flavor = getIslandFlavor(islandId)
  const t = flavor.themeTokens
  const root = document.documentElement
  root.dataset.island = islandId
  document.body.dataset.island = islandId
  // 案A ジオラマ（3島）は暗色ガラス HUD。古典地中海（互換アーカイブ）は従来のライトテーマ。
  root.classList.toggle("theme-diorama", islandId !== "classic_mediterranean")
  const vars: readonly (readonly [string, string])[] = [
    ["--bg", t.bg],
    ["--bg-deep", t.bgDeep],
    ["--card", t.card],
    ["--card-2", t.card2],
    ["--accent", t.accent],
    ["--accent-bright", t.accentBright],
    ["--border", t.border],
    ["--text", t.text],
    ["--muted", t.muted],
    ["--sea-frame", t.seaFrame],
    ["--danger", t.danger],
  ]
  for (const [name, value] of vars) root.style.setProperty(name, value)
  root.style.colorScheme = t.colorScheme
  audioEngine.setAudioPreset(flavor.audioPreset)
  const guideSections = flavor.ruleGuideSections
  guideBodyEl.innerHTML = renderRuleGuideHtml(guideSections.length > 0 ? guideSections : undefined)
}

function syncAudioControls(): void {
  const s = audioEngine.getSettings()
  audioMuteButton.setAttribute("aria-pressed", String(s.muted))
  audioMuteButton.textContent = s.muted ? "🔇" : "🔊"
  bgmToggleEl.checked = s.bgmEnabled
  seVolumeEl.value = String(Math.round(s.seVolume * 100))
  bgmVolumeEl.value = String(Math.round(s.bgmVolume * 100))
  fxSpeedEl.value = s.effectSpeed
  aiSpeedEl.value = s.effectSpeed
}

function tileCenterInStage(tileId: TileId): { x: number; y: number } | null {
  const stage = boardEl.parentElement
  const tileEl = boardEl.querySelector(`[data-tile-id="${tileId}"]`)
  if (stage === null || tileEl === null) return null
  const sr = stage.getBoundingClientRect()
  const tr = tileEl.getBoundingClientRect()
  if (tr.width === 0 || tr.height === 0) return null
  return { x: tr.left - sr.left + tr.width / 2, y: tr.top - sr.top + tr.height / 2 }
}

function showTurnBanner(label: string, durationMs: number): void {
  if (bannerTimerId !== null) {
    window.clearTimeout(bannerTimerId)
    bannerTimerId = null
  }
  turnBannerEl.textContent = label
  turnBannerEl.classList.add("show")
  bannerTimerId = window.setTimeout(() => {
    bannerTimerId = null
    turnBannerEl.classList.remove("show")
  }, durationMs)
}

function appendFxNode(node: HTMLElement, durationMs: number): void {
  while (fxLayerEl.childElementCount >= 20 && fxLayerEl.firstElementChild !== null) {
    fxLayerEl.firstElementChild.remove()
  }
  fxLayerEl.append(node)
  window.setTimeout(() => node.remove(), durationMs)
}

function spawnCueVisual(cue: FxCue, durationMs: number): void {
  switch (cue.kind) {
    case "step-trail":
    case "ranged-arrow": {
      const fromId = cue.kind === "step-trail" ? cue.from : cue.fromTile
      const toId = cue.kind === "step-trail" ? cue.to : cue.targetTile
      const a = tileCenterInStage(fromId)
      const b = tileCenterInStage(toId)
      if (a === null || b === null) return
      const dx = b.x - a.x
      const dy = b.y - a.y
      const dist = Math.hypot(dx, dy)
      if (dist < 1) return
      const el = document.createElement("div")
      el.className = `fx-node fx-line ${cue.kind === "step-trail" ? "step" : "arrow"}`
      el.style.left = `${a.x}px`
      el.style.top = `${a.y}px`
      el.style.width = `${dist}px`
      el.style.transform = `translate(0, -50%) rotate(${Math.atan2(dy, dx)}rad)`
      appendFxNode(el, Math.min(durationMs, 520))
      return
    }
    case "melee-clash": {
      const p = tileCenterInStage(cue.tileId)
      if (p === null) return
      const el = document.createElement("div")
      el.className = cue.isCritical ? "fx-node fx-clash crit" : "fx-node fx-clash"
      el.style.left = `${p.x}px`
      el.style.top = `${p.y}px`
      el.textContent = cue.isCritical ? `会心! -${cue.damage}` : `⚔ -${cue.damage}`
      appendFxNode(el, durationMs)
      return
    }
    case "unit-defeat": {
      const p = tileCenterInStage(cue.tileId)
      if (p === null) return
      const el = document.createElement("div")
      el.className = "fx-node fx-defeat"
      el.style.left = `${p.x}px`
      el.style.top = `${p.y}px`
      el.textContent = "撃破!"
      appendFxNode(el, durationMs)
      return
    }
    case "tile-capture":
    case "facility-build":
    case "unit-recruit":
    case "ruins-discover": {
      const p = tileCenterInStage(cue.tileId)
      if (p === null) return
      const el = document.createElement("div")
      el.className = "fx-node fx-ripple"
      el.dataset.tone = cue.kind === "ruins-discover" ? "ruins" : cue.kind === "facility-build" ? "build" : cue.player
      el.style.left = `${p.x}px`
      el.style.top = `${p.y}px`
      appendFxNode(el, durationMs)
      return
    }
    case "tile-float": {
      const p = tileCenterInStage(cue.tileId)
      if (p === null) return
      const el = document.createElement("div")
      el.className = "fx-node fx-float"
      el.dataset.tone = cue.tone
      el.style.left = `${p.x}px`
      el.style.top = `${p.y}px`
      el.textContent = cue.text
      appendFxNode(el, durationMs)
      return
    }
    case "tech-banner":
      showTurnBanner(`勢力${cue.player}: ${formatTechName(cue.tech)}${cue.spread ? "が自動伝播!" : "を解禁!"}`, Math.max(durationMs, 1100))
      return
    case "turn-banner":
      showTurnBanner(`ターン${cue.turn} — 勢力${cue.player}の手番`, Math.max(durationMs, 900))
      return
    case "victory-banner":
      showTurnBanner(cue.winner === "Draw" ? "引き分けで決着!" : `勢力${cue.winner === "WinnerA" ? "A" : "B"} 勝利!`, Math.max(durationMs, 1400))
      return
  }
}

function playRecentEventEffects(): void {
  if (app.lastEventBatchSeq === lastPlayedBatchSeq) return
  lastPlayedBatchSeq = app.lastEventBatchSeq
  if (app.screen !== "playing") return
  const events = visibleRecentEvents(app)
  if (events.length === 0) return
  const settings = audioEngine.getSettings()
  const reduced = isReducedMotion()
  audioEngine.playCues(planSoundCues(events))
  const cues = planVisualEffects(events, { speed: settings.effectSpeed, reducedMotion: reduced })
  const scale = getEffectDurationScale(settings.effectSpeed, reduced)
  if (scale <= 0) return
  const durationMs = Math.max(220, Math.round(850 * scale))
  for (const cue of cues) spawnCueVisual(cue, durationMs)
}

/** 状態更新のたびに古いタイマーを止め、AI 手番かつ自動進行ONの進行中（かつ本編画面）だけ次の1手を予約する。 */
function rescheduleAiTimer(): void {
  clearAiTimer()
  if (app.screen !== "playing" || !shouldScheduleAiTimer(app)) return
  const baseDelay = getAiStepDelayMs(audioEngine.getSettings().effectSpeed, isReducedMotion())
  const delay = Math.max(60, Math.round((baseDelay / 250) * AI_AUTO_INTERVAL_MS))
  aiTimerId = window.setTimeout(() => {
    aiTimerId = null
    if (app.screen !== "playing" || !shouldScheduleAiTimer(app)) return
    setApp(advanceAiStep(app), false)
  }, delay)
}
// 音響はユーザー操作を契機に AudioContext を起動する（audio.ts 経由のみ）。
window.addEventListener("pointerdown", () => audioEngine.unlock(), { passive: true })
window.addEventListener("keydown", () => audioEngine.unlock(), { passive: true })
document.addEventListener("visibilitychange", () => audioEngine.setPageHidden(document.hidden))
window.addEventListener("pagehide", () => {
  clearAiTimer()
  audioEngine.dispose()
})
window.addEventListener("beforeunload", () => {
  clearAiTimer()
  audioEngine.dispose()
})

/** カーソルのマスへフォーカスし、#board のスクロールとビューポートの両方で可視領域へ寄せる（M4a-A01-S01 b / S04）。 */
function focusAndRevealTile(tileId: number): void {
  const el = boardEl.querySelector<SVGElement>(`[data-tile-id="${tileId}"]`)
  if (el === null) return
  el.focus({ preventScroll: true })
  const c = boardEl.getBoundingClientRect()
  const next = computeScrollToReveal(
    { left: c.left + boardEl.clientLeft, top: c.top + boardEl.clientTop, right: c.left + boardEl.clientLeft + boardEl.clientWidth, bottom: c.top + boardEl.clientTop + boardEl.clientHeight, scrollLeft: boardEl.scrollLeft, scrollTop: boardEl.scrollTop },
    el.getBoundingClientRect(),
  )
  boardEl.scrollLeft = next.scrollLeft
  boardEl.scrollTop = next.scrollTop
  el.scrollIntoView?.({ block: "nearest", inline: "nearest" })
}

function focusAndRevealButton(button: HTMLButtonElement): void {
  button.focus({ preventScroll: true })
  button.scrollIntoView?.({ block: "nearest", inline: "nearest" })
}

function setApp(next: AppState, restoreFocus = true): void {
  clearAiTimer()
  const focusedTile = isBoardFocus(document.activeElement as HTMLElement | null)
  app = next
  render()
  // 盤面を描き直すとフォーカスが外れるので、カーソルのマスへ戻す。Esc で手放したときは戻さない。
  if (restoreFocus && focusedTile && app.screen === "playing") focusAndRevealTile(app.cursorTile)
}

// ---- トースト（1行・自動フェード）と戦況ログドロワー ----
function clearToastUi(): void {
  for (const id of [toastFadeTimerId, toastHideTimerId]) if (id !== null) window.clearTimeout(id)
  toastFadeTimerId = null
  toastHideTimerId = null
  toastEl.textContent = ""
  toastEl.hidden = true
  toastEl.classList.remove("fade")
  if (bannerTimerId !== null) {
    window.clearTimeout(bannerTimerId)
    bannerTimerId = null
  }
  turnBannerEl.textContent = ""
  turnBannerEl.classList.remove("show")
  fxLayerEl.replaceChildren()
}

function clearToastAndFx(): void {
  clearToastUi()
  lastToastState = { viewer: null, count: 0, lastSignature: "" }
  lastLogLength = 0
  lastPlayedBatchSeq = app.lastEventBatchSeq
}

function showToast(text: string): void {
  for (const id of [toastFadeTimerId, toastHideTimerId]) if (id !== null) window.clearTimeout(id)
  toastEl.textContent = text
  toastEl.classList.remove("fade")
  toastEl.hidden = false
  toastFadeTimerId = window.setTimeout(() => {
    toastFadeTimerId = null
    toastEl.classList.add("fade")
  }, 3600)
  toastHideTimerId = window.setTimeout(() => {
    toastHideTimerId = null
    toastEl.hidden = true
    toastEl.classList.remove("fade")
  }, 4300)
}

function renderLog(): void {
  const entries = visibleLog(app)
  const viewer = effectiveViewer(app)
  const wasAtBottom = logEl.scrollTop + logEl.clientHeight >= logEl.scrollHeight - 8
  logEl.replaceChildren()
  for (const entry of entries) {
    const item = document.createElement("li")
    item.className = entry.tone
    const meta = document.createElement("span")
    meta.className = "meta"
    meta.textContent = formatLogLabel(entry.turn, entry.player)
    item.append(meta, document.createTextNode(` ${entry.text}`))
    logEl.append(item)
  }
  if (wasAtBottom) logEl.scrollTop = logEl.scrollHeight
  // 視点切替・同数文言変化では旧視点のトーストと演出を破棄し、増加時だけ新トーストを出す（Sol #5）。
  const latest = entries[entries.length - 1]
  const lastSignature = latest === undefined ? "" : `${latest.turn}|${latest.player ?? ""}|${latest.text}`
  const transition = resolveToastTransition(lastToastState, {
    viewer,
    count: entries.length,
    lastSignature,
    playing: app.screen === "playing",
  })
  if (transition === "clear") clearToastUi()
  else if (transition === "show" && latest !== undefined) showToast(`${formatLogLabel(latest.turn, latest.player)} ${latest.text}`)
  lastToastState = { viewer, count: entries.length, lastSignature }
  lastLogLength = entries.length
}

/** ボタンの操作後、そのボタンが無効になったらフォーカスを BODY へ落とさず、次の操作先へ移す。 */
function runButtonAction(origin: FocusTargetId, button: HTMLButtonElement, next: () => AppState): void {
  const hadFocus = document.activeElement === button
  setApp(next(), false)
  if (!hadFocus || (!button.disabled && document.activeElement === button)) return
  const firstChoice = ruinsChoiceOptionsEl.querySelector<HTMLButtonElement>("button")
  const firstObjectiveChoice = objectiveChoiceOptionsEl.querySelector<HTMLButtonElement>("button")
  const buttons: Readonly<Record<string, HTMLButtonElement>> = {
    ...(firstChoice === null ? {} : { "ruins-choice-options": firstChoice }),
    ...(firstObjectiveChoice === null ? {} : { "objective-choice-options": firstObjectiveChoice }),
    "build-economic": buildButtons.Economic,
    "build-science": buildButtons.Science,
    "build-defense": buildButtons.Defense,
    recruit: recruitButton,
    "tech-combat": techButtons.Combat,
    "tech-navigation": techButtons.Navigation,
    "tech-domestic": techButtons.Domestic,
    "tech-medieval": techButtons.Medieval,
    "additional-research": researchButton,
    deselect: deselectButton,
    "end-turn": endTurnButton,
    "ai-step": aiStepButton,
    "ai-run-turn": aiRunTurnButton,
    restart: restartButton,
  }
  const tileAvailable = boardEl.querySelector(`[data-tile-id="${app.cursorTile}"]`) !== null
  const target = pickFocusFallback(origin, (id) => buttons[id]?.disabled === false && !buttons[id].hidden, tileAvailable)
  if (target === "tile") focusAndRevealTile(app.cursorTile)
  else if (buttons[target] !== undefined) focusAndRevealButton(buttons[target])
}

// ---- 盤面ズーム（fit 既定。fit では SVG をコンテナの幅・高さの両方に収まる最大サイズにする） ----
/** 案A（3島）の >=1260px で、選択ドックを左下へ浮かせる状態か。盤面は右の余白へ寄せ、上下にも HUD 用の余白を確保する。 */
function leftDockActive(): boolean {
  return (
    gameScreenEl.dataset.dockOpen === "true" &&
    document.documentElement.classList.contains("theme-diorama") &&
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(min-width: 1260px)").matches
  )
}

function fitAvailableWidth(): number {
  const cw = boardEl.clientWidth
  if (leftDockActive()) return Math.max(320, cw - 392)
  const rightDockActive =
    gameScreenEl.dataset.dockOpen === "true" && typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(min-width: 1260px)").matches
  return rightDockActive ? Math.max(320, cw - 372) : cw
}

function fitAvailableHeight(): number {
  const ch = boardEl.clientHeight
  if (leftDockActive()) return Math.max(160, ch - 124)
  const midBottomDockActive =
    gameScreenEl.dataset.dockOpen === "true" &&
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(min-width: 901px) and (max-width: 1259px)").matches
  return midBottomDockActive ? Math.max(160, ch - 192) : ch
}

/** fit 時に SVG が実際に使える幅（コンテナ幅と、高さから逆算した幅の小さい方）。 */
function fitRenderedWidth(): number {
  const layout = computeBoardLayout(app.game.board.graph)
  return Math.min(fitAvailableWidth(), (fitAvailableHeight() * layout.width) / layout.height)
}

/** 全体フィット時の実効倍率（%）。計測できなければ undefined。 */
function currentEffectiveFitPercent(): number | undefined {
  return computeEffectiveFitPercent(fitRenderedWidth(), computeBoardLayout(app.game.board.graph).width)
}

/** SVG の表示矩形が盤面の縦横比どおりにコンテナへ最大フィットするよう、px のサイズ変数を与える。 */
function applyFitSize(): void {
  if (app.screen !== "playing") return
  const layout = computeBoardLayout(app.game.board.graph)
  boardEl.style.setProperty("--board-aspect", `${layout.width} / ${layout.height}`)
  const cw = fitAvailableWidth()
  const ch = fitAvailableHeight()
  if (app.boardZoom !== "fit" || !(cw > 0) || !(ch > 0)) {
    boardEl.style.removeProperty("--fit-w")
    boardEl.style.removeProperty("--fit-h")
    return
  }
  const scale = Math.min(cw / layout.width, ch / layout.height)
  boardEl.style.setProperty("--fit-w", `${Math.floor(layout.width * scale)}px`)
  boardEl.style.setProperty("--fit-h", `${Math.floor(layout.height * scale)}px`)
}

/** 縮尺ボタンの押下状態・無効化・状態文を現在の縮尺に合わせる。 */
function syncZoomControls(): void {
  const effectivePercent = app.boardZoom === "fit" ? currentEffectiveFitPercent() : undefined
  zoomFitButton.setAttribute("aria-pressed", String(app.boardZoom === "fit"))
  zoomResetButton.setAttribute("aria-pressed", String(app.boardZoom === 100))
  zoomOutButton.disabled = !canStepBoardZoom(app.boardZoom, "out", effectivePercent)
  zoomInButton.disabled = !canStepBoardZoom(app.boardZoom, "in", effectivePercent)
  zoomStatusEl.textContent = formatBoardZoomStatus(app.boardZoom, effectivePercent)
}

/** 縮尺を変える（カメラ操作。AI 手番・読み取り専用・決着後でも可）。ビューポート中心を保ち、無効になったボタンからはフォーカスを退避する。 */
function applyBoardZoom(nextZoom: BoardZoom, origin?: FocusTargetId, button?: HTMLButtonElement): void {
  const hadFocus = button !== undefined && document.activeElement === button
  const before = {
    viewportWidth: boardEl.clientWidth,
    viewportHeight: boardEl.clientHeight,
    contentWidth: boardEl.scrollWidth,
    contentHeight: boardEl.scrollHeight,
    scrollLeft: boardEl.scrollLeft,
    scrollTop: boardEl.scrollTop,
  }
  setApp(setBoardZoom(app, nextZoom), false)
  const scrolled = computeScrollForZoom(before, { contentWidth: boardEl.scrollWidth, contentHeight: boardEl.scrollHeight })
  boardEl.scrollLeft = scrolled.scrollLeft
  boardEl.scrollTop = scrolled.scrollTop
  if (!hadFocus || button === undefined || origin === undefined || !button.disabled) return
  const buttons: Readonly<Record<string, HTMLButtonElement>> = {
    "zoom-fit": zoomFitButton,
    "zoom-out": zoomOutButton,
    "zoom-reset": zoomResetButton,
    "zoom-in": zoomInButton,
    restart: restartButton,
  }
  const tileAvailable = boardEl.querySelector(`[data-tile-id="${app.cursorTile}"]`) !== null
  const target = pickFocusFallback(origin, (id) => buttons[id]?.disabled === false, tileAvailable)
  if (target === "tile") focusAndRevealTile(app.cursorTile)
  else if (buttons[target] !== undefined) focusAndRevealButton(buttons[target])
}

// ---- 画面の切替（Step 1 / Step 2 / 本編）とセットアップ画面 ----
function syncScreens(): void {
  archipelagoScreenEl.hidden = app.screen !== "archipelago"
  islandSetupScreenEl.hidden = app.screen !== "setup"
  gameScreenEl.hidden = app.screen !== "playing"
  document.body.dataset.screen = app.screen
}

function syncArchipelagoScreen(): void {
  for (const card of document.querySelectorAll<HTMLButtonElement>("button.island-card[data-island-id]")) {
    card.setAttribute("aria-pressed", String(card.dataset.islandId === app.islandId))
  }
}

function renderSetupScreen(): void {
  const islandId = currentIslandId()
  const head = describeIslandSetupHead(islandId)
  islandSetupTitleEl.textContent = head.title
  islandSetupSubEl.textContent = head.sub
  setupModesEl.innerHTML = renderMatchModePillsHtml(app.matchMode)
  renderBoardSetupPanel()
  myCivPanelEl.innerHTML = renderMyCivPanelHtml(playerProfile, islandId, useCustomCiv, resultDropState)
  islandStartButton.disabled = hasPendingOverflowDrop(resultDropState)
  setupCivAEl.innerHTML = renderCivCardsHtml(islandId, app.civilizations.A)
  setupCivBEl.innerHTML = renderCivCardsHtml(islandId, app.civilizations.B)
  const human = humanPlayerOfMode(app.matchMode)
  for (const [p, el] of [
    ["A", setupCivAEl],
    ["B", setupCivBEl],
  ] as const) {
    // 共有ビルド読込中は相手側の固定文明を無印へ固定する（選択と出陣設定の食い違いを防ぐ）。
    const lockedByCustom = (useCustomCiv && human === p) || (opponentBuild !== null && opponentSideOf(human) === p)
    el.querySelectorAll<HTMLButtonElement>("button[data-civ-id]").forEach((btn) => {
      btn.disabled = lockedByCustom
    })
  }
  setupAiProfileEl.value = app.aiProfile
  renderBuildSharePanel()
}

/** Issue #12: 盤面（固定6×6／生成盤面）の選択欄。生成盤面なら構造の要約も出す。 */
function renderBoardSetupPanel(): void {
  const manifest = app.boardMode === "generated" ? currentIslandManifest(app) : null
  setupBoardPanelEl.innerHTML = renderBoardSetupHtml({
    mode: app.boardMode,
    archetypeId: app.boardArchetype,
    seed: app.boardSeed,
    structure: manifest === null ? null : measureBoardStructure(manifest.scenario),
  })
}

/** 開発者ドロワーの文明セレクトを、いまの島の文明だけで作る（別島の文明を混ぜない）。 */
function syncCivSelects(): void {
  const islandId = currentIslandId()
  if (civOptionsFor !== islandId) {
    civOptionsFor = islandId
    const flavor = getIslandFlavor(islandId)
    for (const select of [civASelect, civBSelect]) {
      select.replaceChildren()
      for (const [civId, civ] of Object.entries(flavor.civilizations)) {
        const option = document.createElement("option")
        option.value = civId
        option.textContent = `${civ.emblem} ${civ.title}`
        select.append(option)
      }
    }
  }
  civASelect.value = app.civilizations.A
  civBSelect.value = app.civilizations.B
}

// ---- 本編の描画 ----
function render(): void {
  applyIslandTheme()
  syncScreens()
  if (app.screen === "archipelago") {
    syncArchipelagoScreen()
    rescheduleAiTimer()
    return
  }
  if (app.screen === "setup") {
    renderSetupScreen()
    rescheduleAiTimer()
    return
  }
  renderGame()
}

function renderGame(): void {
  const actions = availableActions(app)
  const viewer = effectiveViewer(app)
  const obs = projectObservation(app.game, viewer)
  const feedback = visibleFeedback(app)
  const hud = buildEconomyHud(app.game, viewer)
  const flavor = getIslandFlavor(currentIslandId())
  statusEl.textContent = formatGameStatusSummary(app.game, viewer)
  renderTopBar(obs, hud, flavor)
  boardSelect.value = app.boardId
  syncCivSelects()
  // 盤面を差し替えると scroll が 0 に戻るので、前後で保存・復元する（M6a-03）。
  const prevScrollLeft = boardEl.scrollLeft
  const prevScrollTop = boardEl.scrollTop
  const displayWidth = computeBoardDisplayWidth(computeBoardLayout(app.game.board.graph).width, app.boardZoom)
  boardEl.dataset.zoom = String(app.boardZoom)
  boardEl.classList.toggle("fit-mode", app.boardZoom === "fit")
  boardEl.style.setProperty("--board-svg-width", displayWidth === null ? "100%" : `${displayWidth}px`)
  applyFitSize()
  boardEl.innerHTML = renderBoardSvg(buildBoardView(app))
  boardEl.scrollLeft = prevScrollLeft
  boardEl.scrollTop = prevScrollTop
  syncZoomControls()
  goalStripEl.innerHTML = renderGoalStripHtml(app)
  economyDetailEl.innerHTML = renderEconomyHudHtml(hud)
  renderEmblems()
  renderObjectiveStatus()
  hintEl.textContent = feedback.hint === null ? "" : formatInputHint(feedback.hint)
  rejectionEl.textContent = feedback.rejection ?? ""
  const lockedByIsland = app.islandId !== null
  const lockTitle = lockedByIsland ? "選択した島のルールで固定されています" : ""
  uncheckedEl.checked = app.uncheckedMode
  seaPassableEl.checked = app.seaPassable
  seaPassableEl.disabled = lockedByIsland
  seaPassableEl.title = lockTitle
  fogEnabledEl.checked = app.fogEnabled
  fogEnabledEl.disabled = lockedByIsland
  fogEnabledEl.title = lockTitle
  viewModeEl.value = app.viewMode
  matchModeEl.value = app.matchMode
  aiProfileEl.value = app.aiProfile
  aiEngineEl.value = app.aiEngine
  aiAutoEl.checked = app.aiAutoPlay
  aiStepButton.disabled = !isAiTurn(app)
  aiRunTurnButton.disabled = !isAiTurn(app)
  aiStatusEl.textContent = visibleAiStatus(app)
  const finished = obs.status === "Finished"
  endTurnButton.hidden = finished
  endTurnButton.disabled = !actions.endTurn
  const activeRow = hud.rows[obs.activePlayer]
  endTurnButton.classList.toggle("attention", actions.endTurn && activeRow.remainingSlots === 0)
  for (const facility of FACILITY_TYPES) {
    const button = buildButtons[facility]
    button.textContent = formatBuildButtonLabel(facility, actions.facilityCosts[facility])
    button.title = `${flavor.facilityLabels[facility].title}: ${flavor.facilityLabels[facility].tacticalNote}`
    button.disabled = !actions.canBuild[facility]
  }
  const recruitLabel = formatRecruitButtonLabel(actions.recruitCost, actions.recruitCandidates, actions.recruitMisfireReady)
  recruitButton.textContent = isNarrowViewport() ? `徴兵(${actions.recruitCost})` : recruitLabel
  recruitButton.disabled = !actions.canRecruit
  const recruitNote = formatRecruitMisfireNote(actions.recruitMisfireReady, app.game.config.recruitMisfireTreasuryBonus, app.game.config.recruitMisfireScienceBonus)
  recruitButton.title = recruitNote === "" ? `${recruitLabel}: 首都または隣接の接続済み自領へ新部隊を徴兵` : `${recruitLabel}: ${recruitNote}`
  recruitNoteEl.textContent = recruitNote
  recruitNoteEl.hidden = recruitNote === ""
  recruitButton.setAttribute("aria-pressed", String(app.recruiting))
  renderRuinsChoicePanel()
  renderObjectiveChoicePanel()
  renderTechPanel(actions)
  renderContextDock(actions, viewer, finished)
  renderLog()
  renderResultModal(obs)
  playRecentEventEffects()
  if (feedback.rejection !== null && feedback.rejection !== lastPlayedRejection) {
    audioEngine.playCue("reject")
  }
  lastPlayedRejection = feedback.rejection
  rescheduleAiTimer()
}

/** トップバー: 島名・ターン/手番・行動枠ピップ・資金/科学・文明。値は観測射影から作った EconomyHud だけを読む。 */
function renderTopBar(obs: ReturnType<typeof projectObservation>, hud: ReturnType<typeof buildEconomyHud>, flavor: ReturnType<typeof getIslandFlavor>): void {
  const badge = document.createElement("span")
  badge.className = "island-badge"
  const badgeHref = resolveAssetSlotHref(flavor.islandId, "icon.island_badge")
  if (badgeHref !== null) {
    const img = document.createElement("img")
    img.className = "island-badge-img"
    img.src = badgeHref
    img.alt = ""
    img.width = 22
    img.height = 22
    badge.append(img)
  } else {
    badge.textContent = flavor.badge
  }
  const name = document.createElement("span")
  name.className = "island-name-text"
  name.textContent = flavor.title
  islandNameEl.replaceChildren(badge, name)
  islandNameEl.title = `${flavor.title}（${flavor.englishTitle}）`
  const playing = obs.status === "Playing"
  const diorama = flavor.islandId !== "classic_mediterranean"
  const maxTurns = app.game.config.maxTurns
  const side = obs.activePlayer === "A" ? "●A" : "◆B"
  if (!playing) turnLabelEl.textContent = "決着済み"
  else if (diorama) {
    // 「TURN n/10」。狭い画面（CSS）では語を「T」に略す。読み上げは aria-label に一本化する。
    const long = document.createElement("span")
    long.className = "tl-long"
    long.textContent = "TURN "
    const short = document.createElement("span")
    short.className = "tl-short"
    short.textContent = "T"
    turnLabelEl.replaceChildren(long, short, document.createTextNode(`${obs.turn}/${maxTurns} ${side}`))
  } else turnLabelEl.textContent = `T${obs.turn}/${maxTurns} ${side}`
  turnLabelEl.title = playing ? formatPlayerTurnLabel(obs.turn, obs.activePlayer) : "決着済み"
  if (diorama && playing) turnLabelEl.setAttribute("aria-label", formatPlayerTurnLabel(obs.turn, obs.activePlayer))
  else turnLabelEl.removeAttribute("aria-label")
  // ターン札: 過去=勢力A色・現在=強調色（発光）・未来=淡色。
  turnPlatesEl.replaceChildren()
  turnPlatesEl.hidden = !diorama || !playing
  if (diorama && playing) {
    for (let t = 1; t <= maxTurns; t++) {
      const plate = document.createElement("i")
      plate.className = "turn-plate"
      plate.dataset.state = t < obs.turn ? "past" : t === obs.turn ? "current" : "future"
      turnPlatesEl.append(plate)
    }
  }
  const activeCiv = flavor.civilizations[app.civilizations[obs.activePlayer]]
  const activeAbilities = app.playerAbilities[app.game.activePlayer]
  turnCivLabelEl.textContent =
    activeAbilities.length > 0
      ? `${playerProfile.civilization.name}（${activeAbilities.map((id) => CIV_ABILITY_BY_ID[id].emblem).join("・")}）`
      : activeCiv === undefined
        ? ""
        : `${activeCiv.emblem} ${activeCiv.title}`
  // 行動枠ピップ（残り枠が非公開なら ?）。
  const row = hud.rows[obs.activePlayer]
  actionPipsEl.replaceChildren()
  actionPipsEl.hidden = !playing
  if (playing) {
    if (row.remainingSlots === null || row.maxSlotsThisTurn === null) {
      actionPipsEl.textContent = "枠 ?"
    } else {
      for (let i = 0; i < row.maxSlotsThisTurn; i++) {
        const pip = document.createElement("span")
        pip.className = i < row.remainingSlots ? "pip on" : "pip"
        actionPipsEl.append(pip)
      }
      actionPipsEl.append(document.createTextNode(` ${row.remainingSlots}/${row.maxSlotsThisTurn}`))
    }
  }
  // 資金・科学（自軍。God は手番側）。霧で見えない値は ?。
  const ownSide = viewerSide(hud)
  const own = hud.rows[ownSide]
  const item = (label: string, value: number | null): HTMLElement => {
    const el = document.createElement("span")
    el.className = "eco-item"
    el.textContent = `${label}${value === null ? "?" : value}`
    return el
  }
  economyHudEl.replaceChildren(item("金", own.treasury), item("科", own.science))
  economyHudEl.title = `勢力${ownSide}の資金と科学（毎ターン収入は両国比較で確認）`
}

/** HUD に出す側。自軍視点ならその勢力、全公開・手番視点は手番側。 */
function viewerSide(hud: ReturnType<typeof buildEconomyHud>): "A" | "B" {
  const viewer = effectiveViewer(app)
  return viewer === "God" ? hud.activePlayer : viewer
}

function renderEmblems(): void {
  const html = renderEmblemsHtml(app)
  emblemsPillEl.innerHTML = html
  emblemsPillEl.hidden = html === ""
  if (html === "") {
    emblemsDetailEl.hidden = true
    emblemsPillEl.setAttribute("aria-expanded", "false")
    return
  }
  emblemsDetailEl.replaceChildren()
  for (const chip of emblemsPillEl.querySelectorAll<HTMLElement>(".emblem-chip")) {
    const line = document.createElement("p")
    line.textContent = `${chip.textContent ?? ""}: ${chip.title}`
    emblemsDetailEl.append(line)
  }
}

function renderObjectiveStatus(): void {
  const badge = renderObjectiveBadgeHtml(app)
  if (badge === null) {
    objectivePillEl.hidden = true
    objectiveDetailEl.hidden = true
    objectivePillEl.setAttribute("aria-expanded", "false")
    return
  }
  objectivePillEl.hidden = false
  objectivePillEl.textContent = badge.pill
  objectiveDetailEl.innerHTML = badge.detailHtml
}

/** お題選択モーダル（M15）。観測射影から作った候補（visibleObjectiveChoice）がある間は最優先で自動表示し、なければ隠す。 */
function renderObjectiveChoicePanel(): void {
  const choice = visibleObjectiveChoice(app)
  objectiveChoicePanelEl.hidden = choice === null
  objectiveChoicePromptEl.textContent = choice === null ? "" : choice.prompt
  objectiveChoiceOptionsEl.innerHTML = choice === null ? "" : renderObjectiveChoiceOptionsHtml(choice.pending)
  const key = choice === null ? "" : `${choice.pending.player}:${choice.pending.candidates.map((c) => c.id).join(",")}`
  objectiveModalEl.hidden = choice === null
  if (choice !== null && key !== lastObjectivePendingKey) {
    for (const modal of [techModalEl, economyModalEl, guideModalEl, resultModalEl]) modal.hidden = true
    logDrawerEl.hidden = true
    const first = objectiveChoiceOptionsEl.querySelector<HTMLButtonElement>("button")
    if (first !== null) focusAndRevealButton(first)
  }
  lastObjectivePendingKey = key
}

/** 遺跡報酬の選択モーダル。観測射影から作った候補（visibleRuinsChoice）がある間は最優先で自動表示し、なければ隠す。 */
function renderRuinsChoicePanel(): void {
  const choice = visibleRuinsChoice(app)
  ruinsChoicePanelEl.hidden = choice === null
  ruinsChoicePromptEl.textContent = choice === null ? "" : choice.prompt
  const ruinsUnit = choice === null ? undefined : app.game.units[choice.pending.unitId]
  ruinsChoiceOptionsEl.innerHTML =
    choice === null
      ? ""
      : renderRuinsChoiceOptionsHtml(choice.pending, currentIslandId(), {
          warPrepBonus: app.game.config.warPrepAttackBonus,
          unitIsFullHp: ruinsUnit !== undefined && ruinsUnit.hp >= app.game.config.initialHp,
        })
  const emblemsHtml = renderEmblemsHtml(app)
  ruinsEmblemsEl.innerHTML = choice === null ? "" : `所持紋章: ${emblemsHtml === "" ? "なし" : emblemsHtml}`
  const key = choice === null ? "" : `${choice.pending.unitId}:${choice.pending.tileId}`
  ruinsModalEl.hidden = choice === null
  if (choice !== null && key !== lastRuinsPendingKey) {
    // 他のモーダルより優先する。開いていたものは閉じ、最初の候補へフォーカスする。
    for (const modal of [techModalEl, economyModalEl, guideModalEl, resultModalEl]) modal.hidden = true
    logDrawerEl.hidden = true
    const first = ruinsChoiceOptionsEl.querySelector<HTMLButtonElement>("button")
    if (first !== null) focusAndRevealButton(first)
  }
  lastRuinsPendingKey = key
}

function renderTechPanel(actions: ReturnType<typeof availableActions>): void {
  const items: string[] = []
  let canUnlockAny = false
  for (const tech of TECH_IDS) {
    const status = actions.techs[tech]
    const button = techButtons[tech]
    const label = getIslandFlavor(currentIslandId()).techLabels[tech]
    button.textContent = formatTechButtonLabel(tech, status.cost, status.unlocked, status.spreadTurn)
    button.title = `${label.epithet}: ${label.tacticalNote}`
    button.disabled = !actions.canControlBoard || !(app.uncheckedMode ? true : status.canUnlock)
    if (!status.unlocked && status.canUnlock && actions.canControlBoard) canUnlockAny = true
    const first = status.firstUnlockedTurn === null ? "未解禁" : `世界初ターン${status.firstUnlockedTurn}`
    const spread = status.spreadTurn === null ? "" : `、ターン${status.spreadTurn}に伝播（あと${status.spreadTurnsRemaining}）`
    const prereq = tech === "Medieval" && !status.prereqMet ? "、前提（先行2系統）未達" : ""
    const waitRoundEnd =
      tech === "Medieval" && status.unlocked && app.game.config.roundEndVictory && app.game.status === "Playing" ? "、B手番末判定待ち" : ""
    items.push(`<li>${formatTechName(tech)}: ${status.unlocked ? "取得済" : "未取得"}（費用${status.cost}・${first}${spread}${prereq}${waitRoundEnd}）</li>`)
  }
  techStatusEl.innerHTML = items.join("")
  researchButton.textContent = formatResearchButtonLabel(app.game.config.additionalResearchCost)
  researchButton.disabled = !actions.canAdditionalResearch
  // 解禁可能な技術があるときは「技術」ボタンをパルスで知らせる。
  openTechButton.classList.toggle("fx-pulse", canUnlockAny)
}

function renderTileDetail(viewer: ReturnType<typeof effectiveViewer>): void {
  const detail = describeTileDetail(app.game, app.cursorTile, isReadOnlyView(app) ? null : app.selectedUnitId, viewer)
  const title = document.createElement("h3")
  title.textContent = `カーソルのマス: ${detail.title}`
  const list = document.createElement("dl")
  for (const { label, value } of detail.rows) {
    const dt = document.createElement("dt")
    dt.textContent = label
    const dd = document.createElement("dd")
    dd.textContent = value
    list.append(dt, dd)
  }
  tileDetailEl.replaceChildren(title, list)
}

/** ドック上段の立ち絵カード（案A）。選択中の自軍部隊の立ち絵・所属文明・名前・HP/ATK/移動力。観測できる自軍部隊の情報だけを読む。 */
function renderDockPortrait(viewer: ReturnType<typeof effectiveViewer>): void {
  const flavor = getIslandFlavor(currentIslandId())
  const selectedId = app.selectedUnitId
  const observed = selectedId === null || isReadOnlyView(app) ? undefined : projectObservation(app.game, viewer).units[selectedId]
  if (selectedId === null || observed === undefined || flavor.islandId === "classic_mediterranean") {
    dockPortraitEl.hidden = true
    dockPortraitEl.replaceChildren()
    return
  }
  const unit = app.game.units[selectedId]
  const href = resolveAssetSlotHref(flavor.islandId, "unit.default", { owner: unit.owner })
  const meta = document.createElement("div")
  meta.className = "dock-portrait-meta"
  const civ = document.createElement("span")
  civ.className = "dp-civ"
  civ.textContent = `${unit.owner === "A" ? "●" : "◆"} 勢力${unit.owner}・${flavor.civilizations[app.civilizations[unit.owner]]?.title ?? ""}`
  const name = document.createElement("span")
  name.className = "dp-name"
  name.textContent = selectedId
  const stats = document.createElement("span")
  stats.className = "dp-stats"
  for (const [key, label, value] of [
    ["hp", "HP", `${observed.hp}/${Math.max(1, app.game.config.initialHp)}`],
    ["atk", "ATK", String(app.game.config.attackPower)],
    ["mp", "移動", String(unit.mp)],
  ] as const) {
    const stat = document.createElement("span")
    stat.className = "dp-stat"
    stat.dataset.stat = key
    stat.textContent = `${label} ${value}`
    stats.append(stat)
  }
  meta.append(civ, name, stats)
  const nodes: Node[] = []
  if (href !== null) {
    const img = document.createElement("img")
    img.src = href
    img.alt = ""
    img.width = 72
    img.height = 72
    nodes.push(img)
  }
  nodes.push(meta)
  dockPortraitEl.replaceChildren(...nodes)
  dockPortraitEl.hidden = false
}

/** コンテキスト・ボトムドック。ユニット選択中、またはタイルを選んだ間だけ表示する。 */
function renderContextDock(actions: ReturnType<typeof availableActions>, viewer: ReturnType<typeof effectiveViewer>, finished: boolean): void {
  const visible = !finished && (app.selectedUnitId !== null || dockPinned)
  const dockChanged = gameScreenEl.dataset.dockOpen !== String(visible)
  contextDockEl.hidden = !visible
  gameScreenEl.dataset.dockOpen = String(visible)
  if (dockChanged) {
    applyFitSize()
    syncZoomControls()
  }
  deselectButton.disabled = !(actions.deselect || dockPinned)
  if (!visible) return
  renderDockPortrait(viewer)
  selectionEl.textContent = describeSelection(app.game, app.selectedUnitId, viewer)
  renderTileDetail(viewer)
  // ドック本体（ユニット・移動先/攻撃先・戦闘予測の内訳）は board.ts の観測射影ベースの HTML。操作ボタンは静的な建設ボタンに任せる。
  const template = document.createElement("template")
  template.innerHTML = renderContextDockHtml(app)
  for (const drop of template.content.querySelectorAll(".dock-actions, .dock-tile")) drop.remove()
  combatPreviewEl.innerHTML = template.content.firstElementChild?.innerHTML ?? ""
}

// ---- モーダルの開閉・フォーカス復帰・Tab トラップは modal-manager.ts、結果モーダルは result-view.ts ----
function closeSettingsMenu(): void {
  settingsMenuEl.hidden = true
  openSettingsButton.setAttribute("aria-expanded", "false")
}

function setDevDrawerVisible(visible: boolean): void {
  devDrawerEl.hidden = !visible
  if (visible) devDrawerEl.open = true
  openDevButton.setAttribute("aria-expanded", String(visible))
  openDevButton.textContent = visible ? "開発者ツールを閉じる" : "開発者ツールを開く"
}

// ---- 結果モーダル・ReplayRecord 出力（霧境界: 決着後または全公開視点のときだけ） ----
function replayExportAllowed(): boolean {
  return app.game.status === "Finished" || app.viewMode === "God"
}

function syncReplayControls(): void {
  const allowed = replayExportAllowed() && exportReplayRecord(app) !== null
  replaySectionEl.hidden = !allowed
  exportReplayButton.hidden = !allowed
  exportReplayButton.disabled = !allowed
  if (!allowed) {
    // 進行中の霧視点では乱数シードを含む出力を DOM に残さない。
    replayOutputEl.value = ""
    replayOutputEl.hidden = true
    replayStatusEl.textContent = ""
  }
}

function tileOf(target: EventTarget | null): TileId | null {
  if (!(target instanceof Element)) return null
  const raw = target.closest("[data-tile-id]")?.getAttribute("data-tile-id")
  return raw === null || raw === undefined ? null : Number(raw)
}

// クリック由来のフォーカスでは、focusin での再描画がクリックの対象要素を差し替えてしまうので同期しない。
const pointerGuard = new PointerFocusGuard()
boardEl.addEventListener("pointerdown", () => pointerGuard.pointerDown())
// タッチの互換 mousedown は pointerup の後に来るので、focusin の前に抑止を立て直す（M5a-T04-fix1 S02）。
boardEl.addEventListener("mousedown", () => pointerGuard.pointerDown())
boardEl.addEventListener("click", (event) => {
  pointerGuard.click()
  const tile = tileOf(event.target)
  // タップ・クリックでは focusAndRevealTile（scrollIntoView）を呼ばず、スクロール位置を保つ（M6a-03）。
  if (tile !== null) {
    dockPinned = true
    setApp(clickOrActivateTile(app, tile), false)
  }
})
// 盤面外で離すと click が来ないので、window 側でも解除する（タッチ・ペンは短時間のフォールバックタイマー）。
window.addEventListener("pointerup", (event) => pointerGuard.pointerUp(queueMicrotask, event.pointerType))
window.addEventListener("pointercancel", () => pointerGuard.pointerCancel())
window.addEventListener("blur", () => pointerGuard.windowBlur())

// Tab などでマスにフォーカスが移ったら、カーソルをそのマスへ合わせる（Enter / Space の対象とずれないように）。
boardEl.addEventListener("focusin", (event) => {
  const tile = cursorTileForFocusIn(event.target instanceof Element ? event.target : null, app.cursorTile, pointerGuard.active)
  if (tile === null) return
  app = setCursorTile(app, tile)
  render()
  // 再描画でフォーカス中の要素が差し替わるので、同じマスの新しい要素へ DOM フォーカスを戻す。
  focusAndRevealTile(app.cursorTile)
})

/** ドック内のボタン間を左右キーで巡回する（建設3種→選択解除）。 */
function moveDockFocus(backwards: boolean): boolean {
  const active = document.activeElement as HTMLElement | null
  if (active === null || !contextDockEl.contains(active)) return false
  const next = cycleFocus(DOCK_FOCUS_ORDER, active.id as FocusTargetId, backwards, (id) => !element<HTMLButtonElement>(id).disabled)
  if (next === null) return false
  element<HTMLButtonElement>(next).focus()
  return true
}

/** キー入力のハンドラ。解釈と状態遷移は applyBoardKey に任せ、ここは DOM の値を渡すだけ。 */
export function handleKeyDown(event: KeyboardEvent): void {
  pointerGuard.keyDown()
  if (event.ctrlKey || event.metaKey || event.altKey) return
  // 最優先: 遺跡三択・お題選択（閉じられない）。Tab だけ循環させ、ほかの盤面キーは止める。
  if (!ruinsModalEl.hidden) {
    if (event.key === "Tab") trapTab(ruinsModalEl, event)
    return
  }
  if (!objectiveModalEl.hidden) {
    if (event.key === "Tab") trapTab(objectiveModalEl, event)
    return
  }
  const modal = topOpenModal()
  if (modal !== null) {
    if (event.key === "Escape") {
      event.preventDefault()
      closeModal(modal)
    } else if (event.key === "Tab") trapTab(modal, event)
    return
  }
  if (event.key === "Escape" && !settingsMenuEl.hidden) {
    event.preventDefault()
    closeSettingsMenu()
    openSettingsButton.focus()
    return
  }
  if (event.key === "Escape" && !devDrawerEl.hidden) {
    event.preventDefault()
    setDevDrawerVisible(false)
    openSettingsButton.focus()
    return
  }
  if (app.screen === "archipelago") {
    const cards = [...document.querySelectorAll<HTMLButtonElement>("button.island-card")]
    const index = cards.indexOf(document.activeElement as HTMLButtonElement)
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0
    if (step !== 0 && index >= 0) {
      event.preventDefault()
      cards[(index + step + cards.length) % cards.length]?.focus()
    }
    return
  }
  if (app.screen === "setup") {
    if (event.key === "Escape") {
      event.preventDefault()
      setApp(backToArchipelago(app), false)
      focusIslandCard(app.islandId)
    }
    return
  }
  const target = event.target instanceof Element ? event.target.tagName : undefined
  if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && moveDockFocus(event.key === "ArrowLeft")) {
    event.preventDefault()
    return
  }
  const focusedTile = focusedTileIdOf(document.activeElement as HTMLElement | null)
  const interpreted = interpretBoardKey(target, event.key)
  if (interpreted !== null && (interpreted.kind === "ZoomIn" || interpreted.kind === "ZoomOut" || interpreted.kind === "ZoomFit")) {
    event.preventDefault()
    const next = interpreted.kind === "ZoomFit" ? "fit" : stepBoardZoom(app.boardZoom, interpreted.kind === "ZoomIn" ? "in" : "out", currentEffectiveFitPercent())
    applyBoardZoom(next)
    return
  }
  const result = applyBoardKey(app, event.key, target, focusedTile)
  if (!result.handled) return
  event.preventDefault()
  const action = parseBoardKey(event.key)
  const active = document.activeElement as HTMLElement | null
  if (action?.kind === "Activate") dockPinned = true
  else if (action?.kind === "Deselect") dockPinned = false
  // フォーカスの扱いは handleBoardKeyFocus に一本化する（再描画後の復元は setApp 側では行わない）。
  setApp(result.state, false)
  handleBoardKeyFocus(action, active, () => focusAndRevealTile(app.cursorTile))
}
document.addEventListener("keydown", handleKeyDown)

function focusIslandCard(islandId: string | null): void {
  const card = document.querySelector<HTMLButtonElement>(`button.island-card[data-island-id="${islandId ?? ""}"]`) ?? document.querySelector<HTMLButtonElement>("button.island-card")
  card?.focus()
}

// ---- Step 1: 群島セレクト ----
islandCardsEl.innerHTML = renderIslandCardsHtml("astral_sanctuary")
archiveCardsEl.innerHTML = renderArchiveCardsHtml()
function onIslandCardClick(event: Event): void {
  const card = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button.island-card[data-island-id]") : null
  const id = card?.dataset.islandId
  if (id === undefined || !(ALL_ISLAND_IDS as readonly string[]).includes(id)) return
  // 読み込んだ共有ビルドは別の島では使えない。島を替えたらビルドと表示を戻す。
  if (opponentBuild !== null && opponentBuild.islandId !== id) {
    opponentBuild = null
    opponentBuildMessage = { text: "", tone: "info" }
    opponentBuildInputEl.value = ""
    setApp(syncCustomAbilitiesToApp(openIslandSetup(app, id as FlavorIslandId)), false)
  } else {
    setApp(openIslandSetup(app, id as FlavorIslandId), false)
  }
  islandStartButton.focus()
}
islandCardsEl.addEventListener("click", onIslandCardClick)
archiveCardsEl.addEventListener("click", onIslandCardClick)

// ---- Step 2: 島セットアップ ----
islandBackButton.addEventListener("click", () => {
  setApp(backToArchipelago(app), false)
  focusIslandCard(app.islandId)
})
for (const [player, container] of [
  ["A", setupCivAEl],
  ["B", setupCivBEl],
] as const) {
  container.addEventListener("click", (event) => {
    const btn = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button[data-civ-id]") : null
    if (btn === null || btn.dataset.civId === undefined) return
    const civId = btn.dataset.civId
    if (opponentBuild !== null && opponentSideOf(humanPlayerOfMode(app.matchMode)) === player) return
    setApp(setCivilization(app, player, civId), false)
    container.querySelector<HTMLButtonElement>(`button[data-civ-id="${civId}"]`)?.focus()
  })
}
myCivPanelEl.addEventListener("click", (event) => {
  const target = event.target instanceof Element ? event.target : null
  if (target === null) return
  // M16-A01-m03: 保留中のドロップの破棄・入れ替えはセットアップのパネルからも選べる。
  if (target.closest("#setup-pending-drop") !== null) {
    handleResultDropClick(target)
    return
  }
  if (target.closest("#setup-open-codex") !== null) {
    openCodexModal(target.closest<HTMLElement>("#setup-open-codex"))
    return
  }
  if (target.closest("#setup-toggle-civ-mode") !== null) {
    useCustomCiv = !useCustomCiv
    setApp(syncCustomAbilitiesToApp(app), false)
    return
  }
  const btn = target.closest<HTMLButtonElement>("button[data-ability-uid]")
  const uid = btn?.dataset.abilityUid
  if (uid === undefined) return
  const res = toggleEquipAbility(playerProfile, uid)
  if (!res.ok) return
  playerProfile = res.profile
  savePlayerProfile(playerProfile)
  setApp(syncCustomAbilitiesToApp(app), false)
})
setupModesEl.addEventListener("click", (event) => {
  const btn = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button[data-setup-mode]") : null
  if (btn === null) return
  const mode = MATCH_MODES.find((m) => m === btn.dataset.setupMode)
  if (mode === undefined) return
  setApp(syncCustomAbilitiesToApp(setMatchMode(app, mode)), false)
  setupModesEl.querySelector<HTMLButtonElement>(`button[data-setup-mode="${mode}"]`)?.focus()
})
// ---- Issue #12: 盤面の選択（固定6×6／生成盤面・島の型・シード） ----
setupBoardPanelEl.addEventListener("click", (event) => {
  const target = event.target instanceof Element ? event.target : null
  if (target === null) return
  const modeBtn = target.closest<HTMLButtonElement>("button[data-board-mode]")
  if (modeBtn !== null) {
    const mode = BOARD_MODES.find((m) => m === modeBtn.dataset.boardMode)
    if (mode === undefined) return
    setApp(syncCustomAbilitiesToApp(setBoardMode(app, mode)), false)
    setupBoardPanelEl.querySelector<HTMLButtonElement>(`button[data-board-mode="${mode}"]`)?.focus()
    return
  }
  const button = target.closest<HTMLButtonElement>("button[id]")
  if (button?.id === "board-seed-reroll") {
    setApp(syncCustomAbilitiesToApp(rerollBoardSeed(app)), false)
    setupBoardPanelEl.querySelector<HTMLButtonElement>("#board-seed-reroll")?.focus()
  } else if (button?.id === "board-seed-apply") {
    applyBoardSeedInput()
  }
})
function applyBoardSeedInput(): void {
  const input = setupBoardPanelEl.querySelector<HTMLInputElement>("#board-seed-input")
  if (input === null) return
  const seed = parseBoardSeedInput(input.value)
  if (seed === null) {
    input.setCustomValidity("0〜4294967295 の整数を入れてください")
    input.reportValidity()
    return
  }
  input.setCustomValidity("")
  setApp(syncCustomAbilitiesToApp(setBoardSeed(app, seed)), false)
  setupBoardPanelEl.querySelector<HTMLInputElement>("#board-seed-input")?.focus()
}
setupBoardPanelEl.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && event.target instanceof HTMLInputElement && event.target.id === "board-seed-input") {
    event.preventDefault()
    applyBoardSeedInput()
  }
})
setupBoardPanelEl.addEventListener("change", (event) => {
  if (!(event.target instanceof HTMLSelectElement) || event.target.id !== "board-archetype") return
  const archetype = BOARD_ARCHETYPE_IDS.find((id) => id === (event.target as HTMLSelectElement).value)
  if (archetype === undefined) return
  setApp(syncCustomAbilitiesToApp(setBoardArchetype(app, archetype)), false)
  setupBoardPanelEl.querySelector<HTMLSelectElement>("#board-archetype")?.focus()
})
setupAiProfileEl.addEventListener("change", () => {
  const profile = AI_PROFILES.find((p) => p === setupAiProfileEl.value)
  if (profile !== undefined) setApp(setAiProfile(app, profile), false)
})
// ---- Issue #6: ビルド共有・他人の文明 ----
buildShareGoalEl.addEventListener("change", () => {
  const goal = BUILD_VICTORY_GOALS.find((g) => g === buildShareGoalEl.value)
  if (goal !== undefined) shareGoal = goal
  buildShareCopyStatusEl.textContent = ""
  renderBuildSharePanel()
})
buildShareCopyButton.addEventListener("click", () => {
  const code = ownBuildCode()
  const done = (text: string): void => {
    buildShareCopyStatusEl.textContent = text
  }
  if (navigator.clipboard === undefined) {
    done(`コピーできない環境です。手で写してください: ${code}`)
    return
  }
  navigator.clipboard.writeText(code).then(
    () => done("コピーしました"),
    () => done(`コピーできませんでした。手で写してください: ${code}`),
  )
})
function loadOpponentBuildFromInput(): void {
  const result = decodeBuildCode(opponentBuildInputEl.value)
  if (!result.ok) {
    opponentBuildMessage = { text: `読み込めません: ${result.reason}`, tone: "error" }
    renderBuildSharePanel()
    opponentBuildInputEl.focus()
    return
  }
  opponentBuild = result.build
  opponentBuildMessage = { text: "", tone: "info" }
  opponentBuildInputEl.value = encodeBuildCode(result.build)
  setApp(syncCustomAbilitiesToApp(prepareOpponentBuildMatch(app, result.build)), false)
  opponentBuildLoadButton.focus()
}
opponentBuildLoadButton.addEventListener("click", loadOpponentBuildFromInput)
opponentBuildInputEl.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault()
    loadOpponentBuildFromInput()
  }
})
opponentBuildClearButton.addEventListener("click", () => {
  opponentBuild = null
  opponentBuildMessage = { text: "", tone: "info" }
  setApp(syncCustomAbilitiesToApp(app), false)
  opponentBuildInputEl.focus()
})
setupAiEngineEl.addEventListener("change", () => {
  const engine = AI_ENGINES.find((e) => e === setupAiEngineEl.value)
  if (engine !== undefined) setApp(setAiEngine(app, engine), false)
})
islandStartButton.addEventListener("click", () => {
  if (blockedByPendingDrop(islandStartButton)) return
  resetShownForCurrentFinish()
  resetResultDropState()
  dockPinned = false
  clearToastAndFx()
  setApp(startIslandMatch(syncCustomAbilitiesToApp(app)), false)
  focusAndRevealTile(app.cursorTile)
})

// ---- 設定メニュー・開発者ドロワー ----
for (const boardId of SELECTABLE_BOARDS) {
  const option = document.createElement("option")
  option.value = boardId
  option.textContent = getBoardPreset(boardId).label
  boardSelect.append(option)
}
boardSelect.addEventListener("change", () => {
  const boardId = SELECTABLE_BOARDS.find((id) => id === boardSelect.value)
  if (boardId !== undefined) {
    dockPinned = false
    setApp(selectBoard(app, boardId))
  }
})
for (const [player, select] of [
  ["A", civASelect],
  ["B", civBSelect],
] as const) {
  select.addEventListener("change", () => setApp(setCivilization(app, player, select.value)))
}
restartButton.addEventListener("click", () => {
  closeSettingsMenu()
  if (blockedByPendingDrop(restartButton)) return
  resetShownForCurrentFinish()
  dockPinned = false
  clearToastAndFx()
  closeSettingsMenu()
  setApp(restartGame(app))
})
backToArchipelagoButton.addEventListener("click", () => {
  closeSettingsMenu()
  dockPinned = false
  clearToastAndFx()
  for (const modal of MODALS) modal.hidden = true
  setApp(backToArchipelago(app), false)
  focusIslandCard(app.islandId)
})
openSettingsButton.addEventListener("click", () => {
  const open = settingsMenuEl.hidden
  settingsMenuEl.hidden = !open
  openSettingsButton.setAttribute("aria-expanded", String(open))
})
openDevButton.addEventListener("click", () => {
  const nextVisible = devDrawerEl.hasAttribute("hidden")
  setDevDrawerVisible(nextVisible)
  if (nextVisible) closeSettingsMenu()
  else closeSettingsMenu()
})
devCloseButton.addEventListener("click", (event) => {
  event.preventDefault()
  event.stopPropagation()
  setDevDrawerVisible(false)
  openSettingsButton.focus()
})
devDrawerEl.addEventListener("toggle", () => {
  if (!devDrawerEl.open && !devDrawerEl.hidden) setDevDrawerVisible(false)
})
// メニューの外をタップしたら閉じる。
document.addEventListener("click", (event) => {
  if (settingsMenuEl.hidden || !(event.target instanceof Node)) return
  if (settingsMenuEl.contains(event.target) || openSettingsButton.contains(event.target)) return
  closeSettingsMenu()
})

// ---- 下端バー・パネル・モーダル ----
openTechButton.addEventListener("click", () => openModal(techModalEl, openTechButton))
openEconomyButton.addEventListener("click", () => openModal(economyModalEl, openEconomyButton))
openLogButton.addEventListener("click", () => openModal(logDrawerEl, openLogButton))
toastEl.addEventListener("click", () => openModal(logDrawerEl, toastEl))
element("open-rules").addEventListener("click", () => openModal(guideModalEl, element("open-rules")))
element("setup-rules").addEventListener("click", () => openModal(guideModalEl, element("setup-rules")))
element("archipelago-rules").addEventListener("click", () => openModal(guideModalEl, element("archipelago-rules")))
archipelagoCodexButton.addEventListener("click", () => openCodexModal(archipelagoCodexButton))
codexCloseButton.addEventListener("click", () => closeModal(codexModalEl))
archipelagoRecordsButton.addEventListener("click", () => openRecordsModal(archipelagoRecordsButton))
openRecordsButton.addEventListener("click", () => openRecordsModal(openRecordsButton))
recordsCloseButton.addEventListener("click", () => closeModal(recordsModalEl))
recordsModalEl.addEventListener("click", (event) => {
  if (event.target === recordsModalEl) closeModal(recordsModalEl)
  const filterButton = event.target instanceof Element ? event.target.closest<HTMLElement>("button[data-records-island]") : null
  if (filterButton === null) return
  recordsIslandFilter = filterButton.dataset.recordsIsland === "" ? null : (filterButton.dataset.recordsIsland ?? null)
  recordsBodyEl.innerHTML = renderRecordsModalHtml(playerProfile, recordsIslandFilter)
  const key = filterButton.dataset.recordsIsland ?? ""
  recordsBodyEl.querySelector<HTMLElement>(`button[data-records-island="${key}"]`)?.focus()
})
codexModalEl.addEventListener("click", (event) => {
  if (event.target === codexModalEl) closeModal(codexModalEl)
})
/** ドロップの選択後に、結果画面とセットアップのパネル（保留中の再表示、M16-A01-m03）を描き直す。 */
function refreshDropViews(): void {
  fillResultModal(projectObservation(app.game, effectiveViewer(app)))
  // 入れ替えで装備が変わり得るので、セットアップでは装備を対局へ反映し直す。
  if (app.screen === "setup") setApp(syncCustomAbilitiesToApp(app), false)
}

/** 結果画面・セットアップのパネルに出るドロップ操作（装備・新規破棄・入れ替え）。処理したら true。 */
function handleResultDropClick(target: Element): boolean {
  const equipBtn = target.closest<HTMLButtonElement>("button[data-drop-equip]")
  if (equipBtn !== null && equipBtn.dataset.dropEquip !== undefined && resultDropState.status === "added") {
    const res = toggleEquipAbility(playerProfile, equipBtn.dataset.dropEquip)
    if (res.ok) {
      playerProfile = res.profile
      savePlayerProfile(playerProfile)
      resultDropState = { ...resultDropState, equippedNow: res.equipped }
      refreshDropViews()
    }
    return true
  }
  const discardNewBtn = target.closest<HTMLButtonElement>("button[data-drop-discard-new]")
  if (discardNewBtn !== null && resultDropState.status === "overflow") {
    playerProfile = resolveOverflowDiscardNew(playerProfile)
    savePlayerProfile(playerProfile)
    resultDropState = {
      status: "resolved",
      item: resultDropState.pendingItem,
      kept: false,
      isNewToCodex: resultDropState.isNewToCodex,
    }
    refreshDropViews()
    return true
  }
  const replaceBtn = target.closest<HTMLButtonElement>("button[data-drop-replace]")
  if (replaceBtn !== null && replaceBtn.dataset.dropReplace !== undefined && resultDropState.status === "overflow") {
    playerProfile = resolveOverflowReplaceItem(playerProfile, replaceBtn.dataset.dropReplace, resultDropState.pendingItem)
    savePlayerProfile(playerProfile)
    resultDropState = {
      status: "resolved",
      item: resultDropState.pendingItem,
      kept: true,
      isNewToCodex: resultDropState.isNewToCodex,
    }
    refreshDropViews()
    return true
  }
  return false
}
resultDropEl.addEventListener("click", (event) => {
  const target = event.target instanceof Element ? event.target : null
  if (target !== null) handleResultDropClick(target)
})
for (const [closeId, modal] of [
  ["tech-close", techModalEl],
  ["economy-close", economyModalEl],
  ["guide-close", guideModalEl],
  ["log-close", logDrawerEl],
] as const) {
  element(closeId).addEventListener("click", () => closeModal(modal))
}
// 背景（モーダルの外側）クリックで閉じる。遺跡三択は選択が必須なので閉じない。
for (const modal of [techModalEl, economyModalEl, guideModalEl, resultModalEl]) {
  modal.addEventListener("click", (event) => {
    if (event.target === modal) closeModal(modal)
  })
}
openResultButton.addEventListener("click", () => {
  fillResultModal(projectObservation(app.game, effectiveViewer(app)))
  openModal(resultModalEl, openResultButton)
})
openResultDevButton.addEventListener("click", () => {
  fillResultModal(projectObservation(app.game, effectiveViewer(app)))
  openModal(resultModalEl, openResultDevButton)
})
resultCloseButton.addEventListener("click", () => closeModal(resultModalEl))
resultRematchButton.addEventListener("click", () => {
  if (blockedByPendingDrop(resultRematchButton)) return
  resetShownForCurrentFinish()
  resetResultDropState()
  resultModalEl.hidden = true
  dockPinned = false
  setApp(restartGame(syncCustomAbilitiesToApp(app)), false)
})
resultSetupButton.addEventListener("click", () => {
  resultModalEl.hidden = true
  dockPinned = false
  setApp(returnToIslandSetup(app), false)
  islandStartButton.focus()
})
resultArchipelagoButton.addEventListener("click", () => {
  resultModalEl.hidden = true
  dockPinned = false
  setApp(backToArchipelago(app), false)
  focusIslandCard(app.islandId)
})
exportReplayButton.addEventListener("click", () => {
  // 押下時にも許可条件を再確認する（進行中の霧視点では出力しない）。
  const record = replayExportAllowed() ? exportReplayRecord(app) : null
  if (record === null) {
    syncReplayControls()
    return
  }
  const json = JSON.stringify(record, null, 2)
  replayOutputEl.value = json
  replayOutputEl.hidden = false
  const done = (text: string): void => {
    replayStatusEl.textContent = text
  }
  if (typeof navigator !== "undefined" && navigator.clipboard !== undefined) {
    navigator.clipboard.writeText(json).then(
      () => done("コピーした"),
      () => {
        replayOutputEl.select()
        done("コピーできなかった。下の欄を手でコピーする")
      },
    )
  } else {
    replayOutputEl.select()
    done("下の欄を手でコピーする")
  }
})
emblemsPillEl.addEventListener("click", () => {
  const open = emblemsDetailEl.hidden
  emblemsDetailEl.hidden = !open
  emblemsPillEl.setAttribute("aria-expanded", String(open))
})
objectivePillEl.addEventListener("click", () => {
  const open = objectiveDetailEl.hidden
  objectiveDetailEl.hidden = !open
  objectivePillEl.setAttribute("aria-expanded", String(open))
})

// ---- 音響 ----
syncAudioControls()
audioMuteButton.addEventListener("click", () => {
  audioEngine.unlock()
  audioEngine.updateSettings({ muted: !audioEngine.getSettings().muted })
  syncAudioControls()
})
bgmToggleEl.addEventListener("change", () => {
  audioEngine.unlock()
  audioEngine.updateSettings({ bgmEnabled: bgmToggleEl.checked })
  syncAudioControls()
})
seVolumeEl.addEventListener("input", () => {
  audioEngine.unlock()
  audioEngine.updateSettings({ seVolume: Number(seVolumeEl.value) / 100 })
})
bgmVolumeEl.addEventListener("input", () => {
  audioEngine.unlock()
  audioEngine.updateSettings({ bgmVolume: Number(bgmVolumeEl.value) / 100 })
})
for (const select of [fxSpeedEl, aiSpeedEl]) {
  select.addEventListener("change", () => {
    const speed = EFFECT_SPEEDS.find((v) => v === select.value)
    if (speed !== undefined) {
      audioEngine.updateSettings({ effectSpeed: speed })
      syncAudioControls()
      rescheduleAiTimer()
    }
  })
}

// ---- 縮尺・開発者コントロール・AI ----
zoomFitButton.addEventListener("click", () => applyBoardZoom("fit", "zoom-fit", zoomFitButton))
zoomResetButton.addEventListener("click", () => applyBoardZoom(100, "zoom-reset", zoomResetButton))
zoomOutButton.addEventListener("click", () => applyBoardZoom(stepBoardZoom(app.boardZoom, "out", currentEffectiveFitPercent()), "zoom-out", zoomOutButton))
zoomInButton.addEventListener("click", () => applyBoardZoom(stepBoardZoom(app.boardZoom, "in", currentEffectiveFitPercent()), "zoom-in", zoomInButton))
window.addEventListener("resize", () => {
  applyFitSize()
  syncZoomControls()
})
if (typeof ResizeObserver !== "undefined") {
  new ResizeObserver(() => {
    applyFitSize()
    syncZoomControls()
  }).observe(boardEl)
}
uncheckedEl.addEventListener("change", () => setApp(toggleUncheckedMode(app)))
seaPassableEl.addEventListener("change", () => setApp(toggleSeaPassable(app), false))
fogEnabledEl.addEventListener("change", () => setApp(toggleFogEnabled(app), false))
viewModeEl.addEventListener("change", () => {
  const mode = VIEW_MODES.find((m) => m === viewModeEl.value)
  if (mode !== undefined) {
    clearToastUi()
    setApp(setViewMode(app, mode), false)
  }
})
matchModeEl.addEventListener("change", () => {
  const mode = MATCH_MODES.find((m) => m === matchModeEl.value)
  if (mode !== undefined) setApp(setMatchMode(app, mode), false)
})
aiProfileEl.addEventListener("change", () => {
  const profile = AI_PROFILES.find((p) => p === aiProfileEl.value)
  if (profile !== undefined) setApp(setAiProfile(app, profile), false)
})
aiEngineEl.addEventListener("change", () => {
  const engine = AI_ENGINES.find((e) => e === aiEngineEl.value)
  if (engine !== undefined) setApp(setAiEngine(app, engine), false)
})
aiAutoEl.addEventListener("change", () => setApp(toggleAiAutoPlay(app), false))
aiStepButton.addEventListener("click", () => {
  clearAiTimer()
  runButtonAction("ai-step", aiStepButton, () => advanceAiStep(app))
})
aiRunTurnButton.addEventListener("click", () => {
  clearAiTimer()
  runButtonAction("ai-run-turn", aiRunTurnButton, () => advanceAiTurn(app))
})
const BUILD_FOCUS_ID = { Economic: "build-economic", Science: "build-science", Defense: "build-defense" } as const
for (const facility of FACILITY_TYPES) {
  buildButtons[facility].addEventListener("click", () =>
    runButtonAction(BUILD_FOCUS_ID[facility], buildButtons[facility], () => buildFacilityForSelection(app, facility)),
  )
}
for (const tech of TECH_IDS) {
  techButtons[tech].addEventListener("click", () => runButtonAction(TECH_BUTTON_ID[tech], techButtons[tech], () => unlockTechForActivePlayer(app, tech)))
}
researchButton.addEventListener("click", () => runButtonAction("additional-research", researchButton, () => triggerAdditionalResearch(app)))
recruitButton.addEventListener("click", () => runButtonAction("recruit", recruitButton, () => triggerRecruit(app)))
endTurnButton.addEventListener("click", () => runButtonAction("end-turn", endTurnButton, () => endCurrentTurn(app)))
// 遺跡報酬の候補ボタンは描画のたびに作り直すので、親へ委譲する。選んだ後は次の候補（複数遺跡）か盤面・手番終了へフォーカスを移す。
ruinsChoiceOptionsEl.addEventListener("click", (event) => {
  const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button[data-choice-index]") : null
  if (button === null || button.disabled) return
  const index = Number(button.getAttribute("data-choice-index"))
  const hadFocus = document.activeElement === button
  setApp(chooseRuinsRewardAction(app, index), false)
  if (!hadFocus) return
  const next = ruinsChoiceOptionsEl.querySelector<HTMLButtonElement>("button")
  if (next !== null) focusAndRevealButton(next)
  else if (boardEl.querySelector(`[data-tile-id="${app.cursorTile}"]`) !== null) focusAndRevealTile(app.cursorTile)
  else focusAndRevealButton(endTurnButton.disabled ? restartButton : endTurnButton)
})
// 選択解除（Esc と同じ）。タイルだけ選んでいる間はドックを閉じる。
deselectButton.addEventListener("click", () => {
  dockPinned = false
  runButtonAction("deselect", deselectButton, () => deselectUnit(app))
})
// お題候補ボタンは描画のたびに作り直すので、親へ委譲する。
objectiveChoiceOptionsEl.addEventListener("click", (event) => {
  const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button[data-choice-index]") : null
  if (button === null || button.disabled) return
  const index = Number(button.getAttribute("data-choice-index"))
  const hadFocus = document.activeElement === button
  setApp(chooseObjectiveAction(app, index), false)
  if (!hadFocus) return
  if (boardEl.querySelector(`[data-tile-id="${app.cursorTile}"]`) !== null) focusAndRevealTile(app.cursorTile)
  else focusAndRevealButton(endTurnButton.disabled ? restartButton : endTurnButton)
})

// ---- ガイド・凡例・メモ ----
element("legend").innerHTML = renderLegendHtml()
element("key-guide").innerHTML = KEY_GUIDE.map((row) => `<li><span class="legend-symbol">${row.keys}</span><span>${row.action}</span></li>`).join("")

// 作業後メモ。盤面を替えても消さない。入力欄は作り直さない（入力中のフォーカスを保つ）。
const memoFields = element("memo-fields")
for (const { key, label } of MEMO_FIELDS) {
  const wrapper = document.createElement("label")
  wrapper.textContent = label
  const area = document.createElement("textarea")
  area.addEventListener("input", () => {
    memo = { ...memo, [key]: area.value }
  })
  wrapper.append(area)
  memoFields.append(wrapper)
}
const memoOutput = element<HTMLTextAreaElement>("memo-output")
const memoStatus = element("memo-status")
element("memo-copy").addEventListener("click", () => {
  const markdown = formatMemoMarkdown(memo)
  memoOutput.value = markdown
  memoOutput.hidden = false
  const done = (text: string): void => {
    memoStatus.textContent = text
  }
  if (typeof navigator !== "undefined" && navigator.clipboard !== undefined) {
    navigator.clipboard.writeText(markdown).then(
      () => done("コピーした"),
      () => {
        memoOutput.select()
        done("コピーできなかった。下の欄を手でコピーする")
      },
    )
  } else {
    memoOutput.select()
    done("下の欄を手でコピーする")
  }
})

render()
