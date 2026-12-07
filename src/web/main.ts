// ブラウザの画面。DOM の取得とイベントの配線だけを行い、規則と状態遷移は controller.ts / keyboard.ts に任せる。
// 文言は messages.ts、盤面の SVG は board.ts にある。
import { getBoardPreset } from "../core/map-graph.ts"
import { FACILITY_TYPES, TECH_IDS } from "../core/types.ts"
import type { FacilityType, TechId, TileId } from "../core/types.ts"
import { buildBoardView, computeBoardDisplayWidth, computeBoardLayout, computeEffectiveFitPercent, describeSelection, renderBoardSvg, renderEconomyHudHtml, renderLegendHtml, renderRuinsChoiceOptionsHtml } from "./board.ts"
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
import type { AppState, BoardZoom } from "./controller.ts"
import { AI_PROFILES, CIVILIZATION_IDS, getCivilizationSpec, getEffectiveFacilityCost } from "../core/engine.ts"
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

let app: AppState = createAppState()
let memo: WorkMemo = EMPTY_MEMO

// AI 自動進行のタイマーは常にこの1つのハンドルだけで持つ。予約の前に必ず clearAiTimer で古いものを止める。
let aiTimerId: number | null = null

function clearAiTimer(): void {
  if (aiTimerId === null) return
  window.clearTimeout(aiTimerId)
  aiTimerId = null
}

/** 状態更新のたびに古いタイマーを止め、AI 手番かつ自動進行ONの進行中だけ次の1手を予約する。 */
function rescheduleAiTimer(): void {
  clearAiTimer()
  if (!shouldScheduleAiTimer(app)) return
  aiTimerId = window.setTimeout(() => {
    aiTimerId = null
    if (!shouldScheduleAiTimer(app)) return
    setApp(advanceAiStep(app), false)
  }, AI_AUTO_INTERVAL_MS)
}
window.addEventListener("pagehide", clearAiTimer)
window.addEventListener("beforeunload", clearAiTimer)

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

function render(): void {
  const actions = availableActions(app)
  const viewer = effectiveViewer(app)
  const feedback = visibleFeedback(app)
  statusEl.textContent = formatGameStatusSummary(app.game, viewer)
  turnLabelEl.textContent = app.game.status === "Playing" ? formatPlayerTurnLabel(app.game.turn, app.game.activePlayer) : "決着済み"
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
    button.disabled = !actions.canBuild[facility]
  }
  recruitButton.textContent = formatRecruitButtonLabel(actions.recruitCost, actions.recruitCandidates, actions.recruitMisfireReady)
  recruitButton.disabled = !actions.canRecruit
  const recruitNote = formatRecruitMisfireNote(actions.recruitMisfireReady, app.game.config.recruitMisfireTreasuryBonus, app.game.config.recruitMisfireScienceBonus)
  recruitButton.title = recruitNote
  recruitNoteEl.textContent = recruitNote
  recruitNoteEl.hidden = recruitNote === ""
  recruitButton.setAttribute("aria-pressed", String(app.recruiting))
  renderRuinsChoicePanel()
  renderTechPanel(actions)
  renderTileDetail()
  renderLog()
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
element("restart").addEventListener("click", () => setApp(restartGame(app)))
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
