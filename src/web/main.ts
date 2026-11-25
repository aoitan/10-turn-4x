// ブラウザの画面。DOM の取得とイベントの配線だけを行い、規則と状態遷移は controller.ts / plot-input.ts に任せる。
// 文言は messages.ts、盤面の SVG は board.ts にある。
import { getBoardPreset } from "../core/map-graph.ts"
import type { TileId } from "../core/types.ts"
import { PLAYER_IDS } from "../core/types.ts"
import { buildBoardView, renderBoardSvg, renderLegendHtml } from "./board.ts"
import {
  SELECTABLE_BOARDS,
  availableActions,
  confirmPlots,
  createApp,
  finishTurn,
  resolveSlotStep,
  restartGame,
  selectBoard,
  withInput,
} from "./controller.ts"
import type { AppState } from "./controller.ts"
import {
  EMPTY_MEMO,
  MEMO_FIELDS,
  formatGameStatusSummary,
  formatInputHint,
  formatLogLabel,
  formatMemoMarkdown,
  formatSlotCommand,
  formatSlotLabel,
} from "./messages.ts"
import type { WorkMemo } from "./messages.ts"
import { clearSlot, clickTile, selectSlot, setRelaxed, setWait } from "./plot-input.ts"

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id)
  if (found === null) throw new Error(`要素 #${id} がない`)
  return found as T
}

const boardSelect = element<HTMLSelectElement>("board-select")
const statusEl = element("status")
const boardEl = element("board")
const plotsEl = element("plots")
const hintEl = element("hint")
const rejectionsEl = element("rejections")
const logEl = element("log")
const relaxedEl = element<HTMLInputElement>("relaxed")
const confirmButton = element<HTMLButtonElement>("confirm")
const resolveButtons = [element<HTMLButtonElement>("resolve-1"), element<HTMLButtonElement>("resolve-2")]
const endTurnButton = element<HTMLButtonElement>("end-turn")

let app: AppState = createApp()
let memo: WorkMemo = EMPTY_MEMO

function setApp(next: AppState): void {
  app = next
  render()
}

function renderPlots(): void {
  const { game, input } = app
  const editable = availableActions(app).editPlots
  const source = editable ? input.draft : game.plots
  plotsEl.replaceChildren()
  for (const player of PLAYER_IDS) {
    for (const [index, command] of source[player].entries()) {
      const slot = index + 1
      const row = document.createElement("div")
      row.className = `slot slot-${player.toLowerCase()}`
      const name = document.createElement("span")
      name.className = "slot-name"
      name.textContent = formatSlotLabel(player, slot)
      const start = command.type === "Move" ? game.units[command.unitId]?.pos : undefined
      const detail = document.createElement("span")
      detail.textContent = formatSlotCommand(command, start)
      const buttons = document.createElement("span")
      buttons.className = "slot-buttons"
      if (editable) {
        const active = input.active?.player === player && input.active.slot === slot
        buttons.append(
          button("選ぶ", () => setApp(withInput(app, selectSlot(app.input, player, slot))), active),
          button("待機", () => setApp(withInput(app, setWait(app.input, player, slot)))),
          button("クリア", () => setApp(withInput(app, clearSlot(app.input, player, slot)))),
        )
      }
      row.append(name, detail, buttons)
      plotsEl.append(row)
    }
  }
}

function button(label: string, onClick: () => void, pressed?: boolean): HTMLButtonElement {
  const el = document.createElement("button")
  el.type = "button"
  el.textContent = label
  if (pressed !== undefined) el.setAttribute("aria-pressed", String(pressed))
  el.addEventListener("click", onClick)
  return el
}

function renderLog(): void {
  const wasAtBottom = logEl.scrollTop + logEl.clientHeight >= logEl.scrollHeight - 8
  logEl.replaceChildren()
  for (const entry of app.log) {
    const item = document.createElement("li")
    item.className = entry.tone
    const meta = document.createElement("span")
    meta.className = "meta"
    meta.textContent = formatLogLabel(entry.turn, entry.slot)
    item.append(meta, document.createTextNode(` ${entry.text}`))
    logEl.append(item)
  }
  if (wasAtBottom) logEl.scrollTop = logEl.scrollHeight
}

function render(): void {
  const actions = availableActions(app)
  statusEl.textContent = formatGameStatusSummary(app.game)
  boardSelect.value = app.boardId
  boardEl.innerHTML = renderBoardSvg(buildBoardView(app.game, app.input))
  renderPlots()
  hintEl.textContent = app.input.hint === null ? "" : formatInputHint(app.input.hint)
  relaxedEl.checked = app.input.relaxed
  rejectionsEl.replaceChildren(
    ...app.rejections.map((text) => {
      const item = document.createElement("li")
      item.textContent = text
      return item
    }),
  )
  confirmButton.disabled = !actions.confirmPlots
  resolveButtons.forEach((el, index) => {
    el.disabled = !(actions.resolveSlot && app.game.slot === index + 1)
  })
  endTurnButton.disabled = !actions.endTurn
  renderLog()
}

function tileOf(target: EventTarget | null): TileId | null {
  if (!(target instanceof Element)) return null
  const raw = target.closest("[data-tile]")?.getAttribute("data-tile")
  return raw === null || raw === undefined ? null : Number(raw)
}

function handleTile(tile: TileId | null): void {
  if (tile === null) return
  setApp(withInput(app, clickTile(app.input, app.game, tile)))
}

boardEl.addEventListener("click", (event) => handleTile(tileOf(event.target)))
boardEl.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") return
  event.preventDefault()
  handleTile(tileOf(event.target))
})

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
element("restart").addEventListener("click", () => setApp(restartGame(app)))
relaxedEl.addEventListener("change", () => setApp(withInput(app, setRelaxed(app.input, relaxedEl.checked))))
confirmButton.addEventListener("click", () => setApp(confirmPlots(app)))
resolveButtons.forEach((el) => el.addEventListener("click", () => setApp(resolveSlotStep(app))))
endTurnButton.addEventListener("click", () => setApp(finishTurn(app)))

element("legend").innerHTML = renderLegendHtml()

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
