// モーダルの開閉・フォーカス復帰・Tab トラップ（Issue #25 で main.ts から分離）。DOM 要素は呼び出し側から受け取る。
export interface ModalManager {
  openModal(modal: HTMLElement, caller: HTMLElement | null): void
  closeModal(modal: HTMLElement): void
  topOpenModal(): HTMLElement | null
  /** Tab をモーダル内で循環させる。 */
  trapTab(container: HTMLElement, event: KeyboardEvent): void
}

export function createModalManager(modals: readonly HTMLElement[], closeSettingsMenu: () => void): ModalManager {
  let lastModalReturnFocus: HTMLElement | null = null

  function openModal(modal: HTMLElement, caller: HTMLElement | null): void {
    for (const other of modals) if (other !== modal) other.hidden = true
    closeSettingsMenu()
    lastModalReturnFocus = caller
    modal.hidden = false
    const target = modal.querySelector<HTMLButtonElement>("button.modal-close") ?? modal.querySelector<HTMLButtonElement>("button:not(:disabled)")
    target?.focus()
  }

  function closeModal(modal: HTMLElement): void {
    modal.hidden = true
    const back = lastModalReturnFocus
    lastModalReturnFocus = null
    if (back !== null && back.isConnected && !back.hidden) back.focus()
  }

  function topOpenModal(): HTMLElement | null {
    return modals.find((modal) => !modal.hidden) ?? null
  }

  function trapTab(container: HTMLElement, event: KeyboardEvent): void {
    const focusables = [...container.querySelectorAll<HTMLElement>("button, select, input, textarea, summary, [tabindex]:not([tabindex='-1'])")].filter(
      (el) => !(el as HTMLButtonElement).disabled && !el.hidden && el.getClientRects().length > 0,
    )
    const first = focusables[0]
    const last = focusables[focusables.length - 1]
    if (first === undefined || last === undefined) return
    const active = document.activeElement
    if (event.shiftKey && (active === first || !container.contains(active))) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && (active === last || !container.contains(active))) {
      event.preventDefault()
      first.focus()
    }
  }

  return { openModal, closeModal, topOpenModal, trapTab }
}
