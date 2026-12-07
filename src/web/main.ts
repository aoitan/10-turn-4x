// ブラウザの画面。DOM の取得とイベントの配線だけを行い、規則と状態遷移は controller.ts / keyboard.ts に任せる。
// 文言は messages.ts、盤面の SVG は board.ts にある。
import { getBoardPreset } from "../core/map-graph.ts"
import { FACILITY_TYPES, TECH_IDS } from "../core/types.ts"
import type { FacilityType, TechId, TileId } from "../core/types.ts"
import { buildBoardView, computeBoardDisplayWidth, computeBoardLayout, computeEffectiveFitPercent, describeSelection, renderBoardSvg, renderEconomyHudHtml, renderLegendHtml, renderResultScoresHtml, renderRuleGuideHtml, renderRuinsChoiceOptionsHtml } from "./board.ts"
import { createAudioEngine } from "./audio.ts"
import {
  EFFECT_SPEEDS,
  getAiStepDelayMs,
  getEffectDurationScale,
  planSoundCues,
  planVisualEffects,
} from "./effects.ts"
import type { FxCue } from "./effects.ts"
import {
  AI_AUTO_INTERVAL_MS,
  MATCH_MODES,
  SELECTABLE_BOARDS,
  advanceAiStep,
  advanceAiTurn,
  applyBoardKey,
  availableActions,
  chooseRuinsRewardAction,
  buildEconomyHud,
  clickOrActivateTile,
  createAppState,
  deselectUnit,
  describeTileDetail,
  effectiveViewer,
  isReadOnlyView,
  setCursorTile,
  setViewMode,
  toggleFogEnabled,
  VIEW_MODES,
  canStepBoardZoom,
  setBoardZoom,
  stepBoardZoom,
  visibleFeedback,
  visibleLog,
  visibleRecentEvents,
  buildFacilityForSelection,
  endCurrentTurn,
  isAiTurn,
  restartGame,
  selectBoard,
  setAiProfile,
  setCivilization,
  setMatchMode,
  shouldScheduleAiTimer,
  toggleAiAutoPlay,
  visibleAiStatus,
  visibleRuinsChoice,
  toggleSeaPassable,
  toggleUncheckedMode,
  triggerAdditionalResearch,
  triggerRecruit,
  unlockTechForActivePlayer,
} from "./controller.ts"
import type { AppState, BoardZoom, MatchMode } from "./controller.ts"
import { AI_PROFILES, CIVILIZATION_IDS, getCivilizationSpec, getEffectiveFacilityCost, projectObservation } from "../core/engine.ts"
import type { AiProfile, CivilizationId } from "../core/engine.ts"
import type { BoardId } from "../core/types.ts"
import { CIVILIZATION_FLAVOR, FACILITY_FLAVOR, TECH_FLAVOR, formatVictoryEpilogue } from "./flavor.ts"
import { PointerFocusGuard, computeScrollForZoom, computeScrollToReveal, cursorTileForFocusIn, focusedTileIdOf, handleBoardKeyFocus, isBoardFocus, pickFocusFallback } from "./focus.ts"
import type { FocusTargetId } from "./focus.ts"
import { parseBoardKey } from "./keyboard.ts"
import {
  EMPTY_MEMO,
  KEY_GUIDE,
  formatBoardZoomStatus,
  formatBuildButtonLabel,
  formatRecruitButtonLabel,
  formatRecruitMisfireNote,
  MEMO_FIELDS,
  formatGameStatusSummary,
  formatInputHint,
  formatLogLabel,
  formatMemoMarkdown,
  formatPlayerTurnLabel,
  formatResearchButtonLabel,
  formatTechButtonLabel,
  formatTechName,
} from "./messages.ts"
import type { WorkMemo } from "./messages.ts"

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id)
  if (found === null) throw new Error(`要素 #${id} がない`)
  return found as T
}

const boardSelect = element<HTMLSelectElement>("board-select")
const civASelect = element<HTMLSelectElement>("civ-a")
const civBSelect = element<HTMLSelectElement>("civ-b")
const statusEl = element("status")
const turnLabelEl = element("turn-label")
const boardEl = element("board")
const economyHudEl = element("economy-hud")
const tileDetailEl = element("tile-detail")
const selectionEl = element("selection")
const hintEl = element("hint")
const rejectionEl = element("rejection")
const logEl = element("log")
const uncheckedEl = element<HTMLInputElement>("unchecked")
const endTurnButton = element<HTMLButtonElement>("end-turn")
const deselectButton = element<HTMLButtonElement>("deselect")
const seaPassableEl = element<HTMLInputElement>("sea-passable")
const fogEnabledEl = element<HTMLInputElement>("fog-enabled")
const viewModeEl = element<HTMLSelectElement>("view-mode")
const zoomFitButton = element<HTMLButtonElement>("zoom-fit")
const zoomOutButton = element<HTMLButtonElement>("zoom-out")
const zoomResetButton = element<HTMLButtonElement>("zoom-reset")
const zoomInButton = element<HTMLButtonElement>("zoom-in")
const zoomStatusEl = element("zoom-status")
const recruitButton = element<HTMLButtonElement>("recruit")
const recruitNoteEl = element("recruit-note")
const buildButtons: Readonly<Record<FacilityType, HTMLButtonElement>> = {
  Economic: element<HTMLButtonElement>("build-economic"),
  Science: element<HTMLButtonElement>("build-science"),
  Defense: element<HTMLButtonElement>("build-defense"),
}

const TECH_BUTTON_ID = { Combat: "tech-combat", Navigation: "tech-navigation", Domestic: "tech-domestic", Medieval: "tech-medieval" } as const satisfies Record<TechId, FocusTargetId>
const techButtons: Readonly<Record<TechId, HTMLButtonElement>> = {
  Combat: element<HTMLButtonElement>("tech-combat"),
  Navigation: element<HTMLButtonElement>("tech-navigation"),
  Domestic: element<HTMLButtonElement>("tech-domestic"),
  Medieval: element<HTMLButtonElement>("tech-medieval"),
}
const researchButton = element<HTMLButtonElement>("additional-research")
const techStatusEl = element("tech-status")
const matchModeEl = element<HTMLSelectElement>("match-mode")
const aiProfileEl = element<HTMLSelectElement>("ai-profile")
const aiAutoEl = element<HTMLInputElement>("ai-auto")
const aiStepButton = element<HTMLButtonElement>("ai-step")
const aiRunTurnButton = element<HTMLButtonElement>("ai-run-turn")
const aiStatusEl = element("ai-status")
const ruinsChoicePanelEl = element("ruins-choice-panel")
const ruinsChoicePromptEl = element("ruins-choice-prompt")
const ruinsChoiceOptionsEl = element("ruins-choice-options")
const turnCivLabelEl = element("turn-civ-label")
const openRulesButton = element<HTMLButtonElement>("open-rules")
const openSetupButton = element<HTMLButtonElement>("open-setup")
const openResultButton = element<HTMLButtonElement>("open-result")
const titleOverlayEl = element("title-overlay")
const setupRulesButton = element<HTMLButtonElement>("setup-rules")
const setupModesEl = element("setup-modes")
const setupCivAEl = element("setup-civ-a")
const setupCivBEl = element("setup-civ-b")
const setupAiProfileEl = element<HTMLSelectElement>("setup-ai-profile")
const setupBoardEl = element<HTMLSelectElement>("setup-board")
const startGameButton = element<HTMLButtonElement>("start-game")
const rulesModalEl = element("rules-modal")
const closeRulesButton = element<HTMLButtonElement>("close-rules")
const rulesBodyEl = element("rules-body")
const resultModalEl = element("result-modal")
const resultTitleEl = element("result-title")
const resultSubtitleEl = element("result-subtitle")
const resultEpilogueEl = element("result-epilogue")
const resultScoresEl = element("result-scores")
const resultRematchButton = element<HTMLButtonElement>("result-rematch")
const resultSetupButton = element<HTMLButtonElement>("result-setup")
const resultCloseButton = element<HTMLButtonElement>("result-close")
const fxLayerEl = element("fx-layer")
const turnBannerEl = element("turn-banner")
const audioMuteButton = element<HTMLButtonElement>("audio-mute")
const audioMenuEl = element<HTMLDetailsElement>("audio-menu")
const bgmToggleEl = element<HTMLInputElement>("bgm-toggle")
const seVolumeEl = element<HTMLInputElement>("se-volume")
const bgmVolumeEl = element<HTMLInputElement>("bgm-volume")
const fxSpeedEl = element<HTMLSelectElement>("fx-speed")
const audioEngine = createAudioEngine()
let lastPlayedBatchSeq = 0
let lastPlayedRejection: string | null = null
let bannerTimerId: number | null = null

let app: AppState = setMatchMode(createAppState("grid6x6_hex"), "human-vs-ai")
let memo: WorkMemo = EMPTY_MEMO
let draftSetup: { mode: MatchMode; civA: CivilizationId; civB: CivilizationId; aiProfile: AiProfile; boardId: BoardId } = {
  mode: "human-vs-ai",
  civA: "none",
  civB: "none",
  aiProfile: "balanced",
  boardId: "grid6x6_hex",
}
let resultModalShownForCurrentFinish = false
let lastModalReturnFocus: HTMLElement | null = null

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

function syncAudioControls(): void {
  const s = audioEngine.getSettings()
  audioMuteButton.setAttribute("aria-pressed", String(s.muted))
  audioMuteButton.textContent = s.muted ? "🔇 ミュート" : "🔊 音ON"
  bgmToggleEl.checked = s.bgmEnabled
  seVolumeEl.value = String(Math.round(s.seVolume * 100))
  bgmVolumeEl.value = String(Math.round(s.bgmVolume * 100))
  fxSpeedEl.value = s.effectSpeed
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
  if (!titleOverlayEl.hidden) return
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

/** 状態更新のたびに古いタイマーを止め、AI 手番かつ自動進行ONの進行中（かつセットアップ外）だけ次の1手を予約する。 */
function rescheduleAiTimer(): void {
  clearAiTimer()
  if (!titleOverlayEl.hidden || !shouldScheduleAiTimer(app)) return
  const baseDelay = getAiStepDelayMs(audioEngine.getSettings().effectSpeed, isReducedMotion())
  const delay = Math.max(60, Math.round((baseDelay / 250) * AI_AUTO_INTERVAL_MS))
  aiTimerId = window.setTimeout(() => {
    aiTimerId = null
    if (!titleOverlayEl.hidden || !shouldScheduleAiTimer(app)) return
    setApp(advanceAiStep(app), false)
  }, delay)
}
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
  if (restoreFocus && focusedTile) focusAndRevealTile(app.cursorTile)
}

function renderLog(): void {
  const wasAtBottom = logEl.scrollTop + logEl.clientHeight >= logEl.scrollHeight - 8
  logEl.replaceChildren()
  for (const entry of visibleLog(app)) {
    const item = document.createElement("li")
    item.className = entry.tone
    const meta = document.createElement("span")
    meta.className = "meta"
    meta.textContent = formatLogLabel(entry.turn, entry.player)
    item.append(meta, document.createTextNode(` ${entry.text}`))
    logEl.append(item)
  }
  if (wasAtBottom) logEl.scrollTop = logEl.scrollHeight
}

/** ボタンの操作後、そのボタンが無効になったらフォーカスを BODY へ落とさず、次の操作先へ移す。 */
function runButtonAction(origin: FocusTargetId, button: HTMLButtonElement, next: () => AppState): void {
  const hadFocus = document.activeElement === button
  setApp(next(), false)
  if (!hadFocus || (!button.disabled && document.activeElement === button)) return
  const firstChoice = ruinsChoiceOptionsEl.querySelector<HTMLButtonElement>("button")
  const buttons: Readonly<Record<string, HTMLButtonElement>> = {
    ...(firstChoice === null ? {} : { "ruins-choice-options": firstChoice }),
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
    restart: element<HTMLButtonElement>("restart"),
  }
  const tileAvailable = boardEl.querySelector(`[data-tile-id="${app.cursorTile}"]`) !== null
  const target = pickFocusFallback(origin, (id) => buttons[id]?.disabled === false, tileAvailable)
  if (target === "tile") focusAndRevealTile(app.cursorTile)
  else if (buttons[target] !== undefined) focusAndRevealButton(buttons[target])
}

/** 全体フィット時の実効倍率（%）。計測できなければ undefined。 */
function currentEffectiveFitPercent(): number | undefined {
  return computeEffectiveFitPercent(boardEl.clientWidth, computeBoardLayout(app.game.board.graph).width)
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
    restart: element<HTMLButtonElement>("restart"),
  }
  const tileAvailable = boardEl.querySelector(`[data-tile-id="${app.cursorTile}"]`) !== null
  const target = pickFocusFallback(origin, (id) => buttons[id]?.disabled === false, tileAvailable)
  if (target === "tile") focusAndRevealTile(app.cursorTile)
  else if (buttons[target] !== undefined) focusAndRevealButton(buttons[target])
}

function syncSetupOverlayUi(): void {
  for (const btn of setupModesEl.querySelectorAll<HTMLButtonElement>("button[data-setup-mode]")) {
    btn.setAttribute("aria-pressed", String(btn.dataset.setupMode === draftSetup.mode))
  }
  for (const [container, selected] of [
    [setupCivAEl, draftSetup.civA],
    [setupCivBEl, draftSetup.civB],
  ] as const) {
    for (const btn of container.querySelectorAll<HTMLButtonElement>("button[data-civ-id]")) {
      btn.setAttribute("aria-pressed", String(btn.dataset.civId === selected))
    }
  }
  setupAiProfileEl.value = draftSetup.aiProfile
  setupBoardEl.value = draftSetup.boardId
}

function renderResultModal(obs: ReturnType<typeof projectObservation>): void {
  const finished = obs.status === "Finished"
  openResultButton.hidden = !finished
  if (!finished) {
    resultModalShownForCurrentFinish = false
    resultModalEl.hidden = true
    return
  }
  const epilogue = formatVictoryEpilogue(obs.winner, obs.victoryReason, app.civilizations)
  resultTitleEl.textContent = epilogue.title
  resultSubtitleEl.textContent = epilogue.subtitle
  resultEpilogueEl.textContent = epilogue.body
  resultScoresEl.innerHTML = renderResultScoresHtml(buildEconomyHud(app.game, effectiveViewer(app)))
  if (!resultModalShownForCurrentFinish && titleOverlayEl.hidden) {
    resultModalShownForCurrentFinish = true
    resultModalEl.hidden = false
  }
}

function render(): void {
  const actions = availableActions(app)
  const viewer = effectiveViewer(app)
  const obs = projectObservation(app.game, viewer)
  const feedback = visibleFeedback(app)
  statusEl.textContent = formatGameStatusSummary(app.game, viewer)
  turnLabelEl.textContent = obs.status === "Playing" ? formatPlayerTurnLabel(obs.turn, obs.activePlayer) : "決着済み"
  const activeCivFlavor = CIVILIZATION_FLAVOR[app.civilizations[obs.activePlayer]]
  turnCivLabelEl.textContent = `${activeCivFlavor.emblem} ${activeCivFlavor.title}`
  boardSelect.value = app.boardId
  civASelect.value = app.civilizations.A
  civBSelect.value = app.civilizations.B
  // 盤面を差し替えると scroll が 0 に戻るので、前後で保存・復元する（M6a-03）。
  const prevScrollLeft = boardEl.scrollLeft
  const prevScrollTop = boardEl.scrollTop
  const displayWidth = computeBoardDisplayWidth(computeBoardLayout(app.game.board.graph).width, app.boardZoom)
  boardEl.dataset.zoom = String(app.boardZoom)
  boardEl.style.setProperty("--board-svg-width", displayWidth === null ? "100%" : `${displayWidth}px`)
  boardEl.innerHTML = renderBoardSvg(buildBoardView(app))
  boardEl.scrollLeft = prevScrollLeft
  boardEl.scrollTop = prevScrollTop
  syncZoomControls()
  economyHudEl.innerHTML = renderEconomyHudHtml(buildEconomyHud(app.game, viewer))
  selectionEl.textContent = describeSelection(app.game, app.selectedUnitId, viewer)
  hintEl.textContent = feedback.hint === null ? "" : formatInputHint(feedback.hint)
  rejectionEl.textContent = feedback.rejection ?? ""
  uncheckedEl.checked = app.uncheckedMode
  seaPassableEl.checked = app.seaPassable
  fogEnabledEl.checked = app.fogEnabled
  viewModeEl.value = app.viewMode
  matchModeEl.value = app.matchMode
  aiProfileEl.value = app.aiProfile
  aiAutoEl.checked = app.aiAutoPlay
  aiStepButton.disabled = !isAiTurn(app)
  aiRunTurnButton.disabled = !isAiTurn(app)
  aiStatusEl.textContent = visibleAiStatus(app)
  endTurnButton.disabled = !actions.endTurn
  deselectButton.disabled = !actions.deselect
  for (const facility of FACILITY_TYPES) {
    const button = buildButtons[facility]
    button.textContent = formatBuildButtonLabel(facility, getEffectiveFacilityCost(app.game, app.game.activePlayer, facility))
    button.title = `${FACILITY_FLAVOR[facility].title}: ${FACILITY_FLAVOR[facility].tacticalNote}`
    button.disabled = !actions.canBuild[facility]
  }
  recruitButton.textContent = formatRecruitButtonLabel(actions.recruitCost, actions.recruitCandidates, actions.recruitMisfireReady)
  recruitButton.disabled = !actions.canRecruit
  const recruitNote = formatRecruitMisfireNote(actions.recruitMisfireReady, app.game.config.recruitMisfireTreasuryBonus, app.game.config.recruitMisfireScienceBonus)
  recruitButton.title = recruitNote === "" ? "首都または隣接の接続済み自領へ新部隊を徴兵" : recruitNote
  recruitNoteEl.textContent = recruitNote
  recruitNoteEl.hidden = recruitNote === ""
  recruitButton.setAttribute("aria-pressed", String(app.recruiting))
  renderRuinsChoicePanel()
  renderTechPanel(actions)
  renderTileDetail()
  renderLog()
  renderResultModal(obs)
  playRecentEventEffects()
  if (feedback.rejection !== null && feedback.rejection !== lastPlayedRejection && titleOverlayEl.hidden) {
    audioEngine.playCue("reject")
  }
  lastPlayedRejection = feedback.rejection
  rescheduleAiTimer()
}

/** 遺跡報酬の選択パネル。観測射影から作った候補（visibleRuinsChoice）がある間だけ表示し、なければ空にして隠す。 */
function renderRuinsChoicePanel(): void {
  const choice = visibleRuinsChoice(app)
  ruinsChoicePanelEl.hidden = choice === null
  ruinsChoicePromptEl.textContent = choice === null ? "" : choice.prompt
  ruinsChoiceOptionsEl.innerHTML = choice === null ? "" : renderRuinsChoiceOptionsHtml(choice.pending)
}

function renderTechPanel(actions: ReturnType<typeof availableActions>): void {
  const items: string[] = []
  for (const tech of TECH_IDS) {
    const status = actions.techs[tech]
    const button = techButtons[tech]
    button.textContent = formatTechButtonLabel(tech, status.cost, status.unlocked, status.spreadTurn)
    button.title = `${TECH_FLAVOR[tech].epithet}: ${TECH_FLAVOR[tech].tacticalNote}`
    button.disabled = !actions.canControlBoard || !(app.uncheckedMode ? true : status.canUnlock)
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
}

function renderTileDetail(): void {
  const detail = describeTileDetail(app.game, app.cursorTile, isReadOnlyView(app) ? null : app.selectedUnitId, effectiveViewer(app))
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
  if (tile !== null) setApp(clickOrActivateTile(app, tile), false)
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

/** キー入力のハンドラ。解釈と状態遷移は applyBoardKey に任せ、ここは DOM の値を渡すだけ。 */
export function handleKeyDown(event: KeyboardEvent): void {
  pointerGuard.keyDown()
  if (event.ctrlKey || event.metaKey || event.altKey) return
  if (!rulesModalEl.hidden) {
    if (event.key === "Escape") {
      event.preventDefault()
      rulesModalEl.hidden = true
      lastModalReturnFocus?.focus()
    }
    return
  }
  if (!resultModalEl.hidden) {
    if (event.key === "Escape") {
      event.preventDefault()
      resultModalEl.hidden = true
      lastModalReturnFocus?.focus()
    }
    return
  }
  if (!titleOverlayEl.hidden) return
  const target = event.target instanceof Element ? event.target.tagName : undefined
  const focusedTile = focusedTileIdOf(document.activeElement as HTMLElement | null)
  const result = applyBoardKey(app, event.key, target, focusedTile)
  if (!result.handled) return
  event.preventDefault()
  const action = parseBoardKey(event.key)
  const active = document.activeElement as HTMLElement | null
  // フォーカスの扱いは handleBoardKeyFocus に一本化する（再描画後の復元は setApp 側では行わない）。
  setApp(result.state, false)
  handleBoardKeyFocus(action, active, () => focusAndRevealTile(app.cursorTile))
}
document.addEventListener("keydown", handleKeyDown)

for (const boardId of SELECTABLE_BOARDS) {
  const option = document.createElement("option")
  option.value = boardId
  option.textContent = getBoardPreset(boardId).label
  boardSelect.append(option)
}
boardSelect.addEventListener("change", () => {
  const boardId = SELECTABLE_BOARDS.find((id) => id === boardSelect.value)
  if (boardId !== undefined) setApp(selectBoard(app, boardId))
})
for (const [player, select] of [
  ["A", civASelect],
  ["B", civBSelect],
] as const) {
  for (const civId of CIVILIZATION_IDS) {
    const spec = getCivilizationSpec(civId)
    const option = document.createElement("option")
    option.value = civId
    option.textContent = civId === "none" ? spec.name : `${spec.name}（${spec.shortEffect}）`
    select.append(option)
  }
  select.addEventListener("change", () => {
    const civ = CIVILIZATION_IDS.find((id) => id === select.value)
    if (civ !== undefined) setApp(setCivilization(app, player, civ))
  })
}
element("restart").addEventListener("click", () => {
  resultModalShownForCurrentFinish = false
  setApp(restartGame(app))
})

function openRulesModal(caller: HTMLElement): void {
  lastModalReturnFocus = caller
  rulesModalEl.hidden = false
  closeRulesButton.focus()
}
openRulesButton.addEventListener("click", () => openRulesModal(openRulesButton))
setupRulesButton.addEventListener("click", () => openRulesModal(setupRulesButton))
closeRulesButton.addEventListener("click", () => {
  rulesModalEl.hidden = true
  lastModalReturnFocus?.focus()
})
rulesModalEl.addEventListener("click", (event) => {
  if (event.target === rulesModalEl) {
    rulesModalEl.hidden = true
    lastModalReturnFocus?.focus()
  }
})

openResultButton.addEventListener("click", () => {
  lastModalReturnFocus = openResultButton
  resultModalEl.hidden = false
  resultCloseButton.focus()
})
resultCloseButton.addEventListener("click", () => {
  resultModalEl.hidden = true
  lastModalReturnFocus?.focus()
})
resultModalEl.addEventListener("click", (event) => {
  if (event.target === resultModalEl) {
    resultModalEl.hidden = true
    lastModalReturnFocus?.focus()
  }
})
resultRematchButton.addEventListener("click", () => {
  resultModalShownForCurrentFinish = false
  resultModalEl.hidden = true
  setApp(restartGame(app), false)
})
resultSetupButton.addEventListener("click", () => {
  resultModalEl.hidden = true
  draftSetup = {
    mode: app.matchMode,
    civA: app.civilizations.A,
    civB: app.civilizations.B,
    aiProfile: app.aiProfile,
    boardId: app.boardId,
  }
  syncSetupOverlayUi()
  titleOverlayEl.hidden = false
  rescheduleAiTimer()
  startGameButton.focus()
})

openSetupButton.addEventListener("click", () => {
  clearAiTimer()
  draftSetup = {
    mode: app.matchMode,
    civA: app.civilizations.A,
    civB: app.civilizations.B,
    aiProfile: app.aiProfile,
    boardId: app.boardId,
  }
  syncSetupOverlayUi()
  titleOverlayEl.hidden = false
  startGameButton.focus()
})

for (const boardId of SELECTABLE_BOARDS) {
  const opt = document.createElement("option")
  opt.value = boardId
  opt.textContent = getBoardPreset(boardId).label
  setupBoardEl.append(opt)
}
for (const [player, container] of [
  ["A", setupCivAEl],
  ["B", setupCivBEl],
] as const) {
  for (const civId of CIVILIZATION_IDS) {
    const spec = getCivilizationSpec(civId)
    const flavor = CIVILIZATION_FLAVOR[civId]
    const btn = document.createElement("button")
    btn.type = "button"
    btn.className = "civ-card"
    btn.dataset.civId = civId
    btn.title = `${flavor.lore} ／ ${flavor.strategyHint}`
    const titleEl = document.createElement("span")
    titleEl.className = "civ-card-title"
    const emblemEl = document.createElement("span")
    emblemEl.className = "civ-emblem"
    emblemEl.textContent = flavor.emblem
    titleEl.append(emblemEl, document.createTextNode(flavor.title))
    const subEl = document.createElement("span")
    subEl.className = "civ-card-sub"
    subEl.textContent = civId === "none" ? spec.name : `${spec.name}（${spec.shortEffect}）`
    const descEl = document.createElement("span")
    descEl.className = "civ-card-desc"
    descEl.textContent = flavor.tagline
    btn.append(titleEl, subEl, descEl)
    btn.addEventListener("click", () => {
      if (player === "A") draftSetup.civA = civId
      else draftSetup.civB = civId
      syncSetupOverlayUi()
    })
    container.append(btn)
  }
}
setupModesEl.addEventListener("click", (event) => {
  const btn = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button[data-setup-mode]") : null
  if (btn === null) return
  const mode = MATCH_MODES.find((m) => m === btn.dataset.setupMode)
  if (mode !== undefined) {
    draftSetup.mode = mode
    syncSetupOverlayUi()
  }
})
setupAiProfileEl.addEventListener("change", () => {
  const p = AI_PROFILES.find((x) => x === setupAiProfileEl.value)
  if (p !== undefined) draftSetup.aiProfile = p
})
setupBoardEl.addEventListener("change", () => {
  const b = SELECTABLE_BOARDS.find((x) => x === setupBoardEl.value)
  if (b !== undefined) draftSetup.boardId = b
})
startGameButton.addEventListener("click", () => {
  resultModalShownForCurrentFinish = false
  titleOverlayEl.hidden = true
  let next = app
  if (next.boardId !== draftSetup.boardId) next = selectBoard(next, draftSetup.boardId)
  if (next.civilizations.A !== draftSetup.civA) next = setCivilization(next, "A", draftSetup.civA)
  if (next.civilizations.B !== draftSetup.civB) next = setCivilization(next, "B", draftSetup.civB)
  if (next.matchMode !== draftSetup.mode) next = setMatchMode(next, draftSetup.mode)
  if (next.aiProfile !== draftSetup.aiProfile) next = setAiProfile(next, draftSetup.aiProfile)
  if (next === app) next = restartGame(next)
  if (window.innerWidth >= 901 && next.boardZoom === 100 && (next.boardId === "grid6x6_hex" || next.boardId === "grid7x7_hex")) {
    next = setBoardZoom(next, "fit")
  }
  setApp(next, false)
  focusAndRevealTile(next.cursorTile)
})

rulesBodyEl.innerHTML = renderRuleGuideHtml()
syncSetupOverlayUi()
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
fxSpeedEl.addEventListener("change", () => {
  const speed = EFFECT_SPEEDS.find((v) => v === fxSpeedEl.value)
  if (speed !== undefined) {
    audioEngine.updateSettings({ effectSpeed: speed })
    syncAudioControls()
    rescheduleAiTimer()
  }
})
audioMenuEl.addEventListener("toggle", () => {
  if (!audioMenuEl.open) return
  const pop = audioMenuEl.querySelector(".audio-popover")
  if (pop === null) return
  pop.classList.remove("align-right")
  const rect = audioMenuEl.getBoundingClientRect()
  if (rect.left + 232 > window.innerWidth) pop.classList.add("align-right")
})
zoomFitButton.addEventListener("click", () => applyBoardZoom("fit", "zoom-fit", zoomFitButton))
zoomResetButton.addEventListener("click", () => applyBoardZoom(100, "zoom-reset", zoomResetButton))
zoomOutButton.addEventListener("click", () => applyBoardZoom(stepBoardZoom(app.boardZoom, "out", currentEffectiveFitPercent()), "zoom-out", zoomOutButton))
zoomInButton.addEventListener("click", () => applyBoardZoom(stepBoardZoom(app.boardZoom, "in", currentEffectiveFitPercent()), "zoom-in", zoomInButton))
window.addEventListener("resize", () => syncZoomControls())
uncheckedEl.addEventListener("change", () => setApp(toggleUncheckedMode(app)))
seaPassableEl.addEventListener("change", () => setApp(toggleSeaPassable(app), false))
fogEnabledEl.addEventListener("change", () => setApp(toggleFogEnabled(app), false))
viewModeEl.addEventListener("change", () => {
  const mode = VIEW_MODES.find((m) => m === viewModeEl.value)
  if (mode !== undefined) setApp(setViewMode(app, mode), false)
})
matchModeEl.addEventListener("change", () => {
  const mode = MATCH_MODES.find((m) => m === matchModeEl.value)
  if (mode !== undefined) setApp(setMatchMode(app, mode), false)
})
aiProfileEl.addEventListener("change", () => {
  const profile = AI_PROFILES.find((p) => p === aiProfileEl.value)
  if (profile !== undefined) setApp(setAiProfile(app, profile), false)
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
  else focusAndRevealButton(endTurnButton.disabled ? element<HTMLButtonElement>("restart") : endTurnButton)
})
deselectButton.addEventListener("click", () => runButtonAction("deselect", deselectButton, () => deselectUnit(app)))

element("legend").innerHTML = renderLegendHtml()
element("key-guide").innerHTML = KEY_GUIDE.map(
  (row) => `<li><span class="legend-symbol">${row.keys}</span><span>${row.action}</span></li>`,
).join("")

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
