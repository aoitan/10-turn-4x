// 結果モーダルと勝利時ドロップ表示の描画・更新（Issue #25 で main.ts から分離）。状態は getter、副作用は callback で受け取る。
import { buildEconomyHud, effectiveViewer } from "./controller.ts"
import type { AppState } from "./controller.ts"
import { renderResultScoresHtml } from "./board.ts"
import { getIslandFlavor } from "./flavors/index.ts"
import type { FlavorIslandId } from "./flavors/index.ts"
import { hasPendingOverflowDrop, renderResultDropHtml, renderResultRecordHtml } from "./screens.ts"
import type { ResultDropViewState } from "./screens.ts"
import type { PlayerProfile } from "../core/civ-abilities.ts"
import type { RecordMatchOutcome } from "../core/profile-records.ts"
import type { projectObservation } from "../core/engine.ts"

type Observation = ReturnType<typeof projectObservation>

export interface ResultViewDeps {
  modalEl: HTMLElement
  titleEl: HTMLElement
  subtitleEl: HTMLElement
  epilogueBoxEl: HTMLElement
  epilogueEl: HTMLElement
  dropEl: HTMLElement
  recordEl: HTMLElement
  scoresEl: HTMLElement
  rematchButton: HTMLButtonElement
  openResultButton: HTMLElement
  openResultDevButton: HTMLElement
  ruinsModalEl: HTMLElement
  objectiveModalEl: HTMLElement
  getApp: () => AppState
  getDropState: () => ResultDropViewState
  getProfile: () => PlayerProfile
  /** この決着で記録した結果（1人プレイ以外・未記録は null）。 */
  getRecordOutcome: () => RecordMatchOutcome | null
  currentIslandId: () => FlavorIslandId
  openModal: (modal: HTMLElement, caller: HTMLElement | null) => void
  syncReplayControls: () => void
  resetDropState: () => void
  maybeAwardDrop: (obs: Observation) => void
  /** 決着の記録・実績更新（決着ごとに1回だけ実行する）。 */
  maybeRecordResult: (obs: Observation) => void
}

export interface ResultView {
  fillResultModal(obs: Observation): void
  renderResultModal(obs: Observation): void
  /** 次の試合に入る前など、「この決着で結果モーダルを出した」記録を戻す。 */
  resetShownForCurrentFinish(): void
}

export function createResultView(deps: ResultViewDeps): ResultView {
  let resultModalShownForCurrentFinish = false

  function fillResultModal(obs: Observation): void {
    const app = deps.getApp()
    const finished = obs.status === "Finished"
    if (finished) {
      const epilogue = getIslandFlavor(deps.currentIslandId()).formatVictoryEpilogue(obs.winner, obs.victoryReason, app.civilizations)
      deps.titleEl.textContent = epilogue.title
      deps.subtitleEl.textContent = epilogue.subtitle
      deps.epilogueEl.textContent = epilogue.body
    } else {
      deps.titleEl.textContent = "対局記録（全公開視点）"
      deps.subtitleEl.textContent = "対局は進行中です"
      deps.epilogueEl.textContent = ""
    }
    deps.epilogueBoxEl.hidden = !finished
    const dropState = deps.getDropState()
    deps.dropEl.innerHTML = finished || hasPendingOverflowDrop(dropState) ? renderResultDropHtml(dropState, deps.getProfile()) : ""
    deps.recordEl.innerHTML = finished ? renderResultRecordHtml(deps.getRecordOutcome()) : ""
    deps.rematchButton.disabled = hasPendingOverflowDrop(dropState)
    deps.scoresEl.innerHTML = renderResultScoresHtml(buildEconomyHud(app.game, effectiveViewer(app)))
  }

  function renderResultModal(obs: Observation): void {
    const app = deps.getApp()
    const finished = obs.status === "Finished"
    deps.openResultButton.hidden = !finished
    deps.openResultDevButton.hidden = !(finished || app.viewMode === "God")
    deps.syncReplayControls()
    if (!finished) {
      resultModalShownForCurrentFinish = false
      deps.resetDropState()
      if (!deps.modalEl.hidden && app.viewMode !== "God") deps.modalEl.hidden = true
      else if (!deps.modalEl.hidden) fillResultModal(obs)
      return
    }
    deps.maybeRecordResult(obs)
    deps.maybeAwardDrop(obs)
    fillResultModal(obs)
    if (!resultModalShownForCurrentFinish && app.screen === "playing" && deps.ruinsModalEl.hidden && deps.objectiveModalEl.hidden) {
      resultModalShownForCurrentFinish = true
      deps.openModal(deps.modalEl, null)
    }
  }

  return {
    fillResultModal,
    renderResultModal,
    resetShownForCurrentFinish: () => {
      resultModalShownForCurrentFinish = false
    },
  }
}
