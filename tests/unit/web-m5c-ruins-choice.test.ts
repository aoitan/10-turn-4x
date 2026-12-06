// M5c-T04: Web UI の遺跡報酬選択パネル・操作ロック・霧秘匿・ログ・用語集のテスト（TDD: 先に書く）。
// 盤面は 7×7（grid7x7_hex）。遺跡は 7・21・35。A 首都 3（A0@3・A1@2）、B 首都 45（B0@45・B1@44）。
// 画面は PlayerObservation（observation.phase / observation.pendingRuinsChoice）だけを読み、生の pendingRuinsChoices は読まない。
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { endPlayerTurn } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { projectObservation } from "../../src/core/observation.ts"
import { M5C_RULE_CONFIG } from "../../src/core/ruleset.ts"
import { renderRuinsChoiceOptionsHtml } from "../../src/web/board.ts"
import {
  advanceAiStep,
  availableActions,
  chooseRuinsRewardAction,
  clickOrActivateTile,
  createAppState,
  effectiveViewer,
  endCurrentTurn,
  setViewMode,
  shouldScheduleAiTimer,
  triggerRecruit,
  toggleUncheckedMode,
  visibleAiStatus,
  visibleLog,
  visibleRuinsChoice,
} from "../../src/web/controller.ts"
import type { AppState, CreateAppOptions } from "../../src/web/controller.ts"
import { FOCUS_ORDER, pickFocusFallback } from "../../src/web/focus.ts"
import type { FocusTargetId } from "../../src/web/focus.ts"
import { formatRuinsOptionEffects } from "../../src/web/messages.ts"
import { craft, ok } from "./helpers/m4a-craft.ts"
import type { Patch } from "./helpers/m4a-craft.ts"

const read = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8")

/** 7×7 の開始状態に、部隊の位置などを書き換えたゲームを載せた画面状態。 */
const scene = (options: CreateAppOptions, patch: Patch): AppState => {
  const app = createAppState({ boardId: "grid7x7_hex", config: M5C_RULE_CONFIG, ...options })
  return { ...app, game: craft(app.game, patch) }
}

/** 遺跡 7 に A1 を置いた手番（終了直前）。人間が手番終了すると選択フェーズへ入る。 */
const oneRuin = (options: CreateAppOptions = {}, extra: Patch = {}): AppState => scene(options, { units: { A1: { pos: 7 } }, ...extra })
/** 遺跡 7 と 21 に A0・A1 を置いた手番。キューは部隊 ID 順（A0 → A1）。 */
const twoRuins = (options: CreateAppOptions = {}): AppState => scene(options, { units: { A0: { pos: 7 }, A1: { pos: 21 } } })

const treasuryOf = (app: AppState, player: "A" | "B"): number => app.game.treasury[player]
const logText = (app: AppState): string => visibleLog(app).map((e) => e.text).join("\n")

describe("M5c-T04: index.html（パネル・favicon・要素 ID）", () => {
  const html = read("index.html")

  it("m5cIndexPanelTest: 遺跡選択パネルと候補リストがあり、要素 ID は重複しない", () => {
    expect(html).toContain('id="ruins-choice-panel"')
    expect(html).toContain('id="ruins-choice-options"')
    expect(html).toContain('id="ruins-choice-title"')
    expect(html).toContain('id="ruins-choice-prompt"')
    expect(html).toMatch(/id="ruins-choice-panel"[^>]*hidden/)
    expect(html).toMatch(/id="ruins-choice-panel"[^>]*role="region"/)
    expect(html).toMatch(/id="ruins-choice-panel"[^>]*aria-labelledby="ruins-choice-title"/)
    expect(html.match(/id="([^"]+)"/g)?.length).toBe(new Set(html.match(/id="([^"]+)"/g)).size)
  })

  it("m5cIndexFaviconTest: インライン SVG favicon と 390 幅のタッチ向け viewport を維持する", () => {
    expect(html).toContain('rel="icon" type="image/svg+xml" href="data:image/svg+xml,')
    expect(html).toContain('name="viewport"')
  })

  it("m5cIndexOrderTest: パネルは手番操作の節にあり、手番終了ボタンより後ろにある", () => {
    expect(html.indexOf('id="ruins-choice-panel"')).toBeGreaterThan(html.indexOf('id="turn-title"'))
    expect(html.indexOf('id="ruins-choice-panel"')).toBeGreaterThan(html.indexOf('id="end-turn"'))
  })
})

describe("M5c-T04: 選択フェーズの表示・操作ロック", () => {
  it("m5cPanelShownOnEndTurnTest: 人間が未探索遺跡で手番終了すると選択フェーズになり、パネルの内容が出る", () => {
    const before = oneRuin()
    expect(availableActions(before).inRuinsChoice).toBe(false)
    const app = endCurrentTurn(before)
    expect(app.game.phase).toBe("RuinsRewardChoice")
    expect(app.game.activePlayer).toBe("A")
    const actions = availableActions(app)
    expect(actions.inRuinsChoice).toBe(true)
    expect(actions.pendingRuinsChoice?.unitId).toBe("A1")
    expect(actions.pendingRuinsChoice?.tileId).toBe(7)
    const view = visibleRuinsChoice(app)
    expect(view).not.toBeNull()
    expect(view?.prompt).toContain("A1")
    expect(view?.prompt).toContain("マス7")
    const html = renderRuinsChoiceOptionsHtml(actions.pendingRuinsChoice!)
    expect(html).toContain('type="button"')
    expect(html).toContain('data-choice-index="0"')
    expect(html).toContain("古代の遺物")
    expect(html).toContain("資金 +")
    expect(html).toContain("科学 +")
  })

  it("m5cNormalButtonsLockedTest: 選択中は手番終了・建設・徴兵・技術・追加研究・盤面操作がすべて無効になる", () => {
    const app = endCurrentTurn(oneRuin({}, { treasury: { A: 99 }, science: { A: 99 } }))
    const a = availableActions(app)
    expect(a.endTurn).toBe(false)
    expect(a.canControlBoard).toBe(false)
    expect(a.canRecruit).toBe(false)
    expect(a.canAdditionalResearch).toBe(false)
    expect(Object.values(a.canBuild)).toEqual([false, false, false])
    for (const tech of Object.values(a.techs)) expect(tech.canUnlock).toBe(false)
    expect(a.deselect).toBe(false)
  })

  it("m5cNormalButtonsLockedUncheckedTest: 無制限入力テストモードでも通常ボタンは選択中は無効のまま", () => {
    const app = toggleUncheckedMode(endCurrentTurn(oneRuin()))
    const a = availableActions(app)
    expect(a.endTurn).toBe(false)
    expect(a.canRecruit).toBe(false)
    expect(Object.values(a.canBuild)).toEqual([false, false, false])
    expect(a.inRuinsChoice).toBe(true)
  })

  it("m5cBoardClickIgnoredTest: 選択中の盤面クリック・手番終了・徴兵は状態を進めない", () => {
    const app = endCurrentTurn(oneRuin())
    expect(clickOrActivateTile(app, 7).game).toBe(app.game)
    expect(endCurrentTurn(app).game).toBe(app.game)
    expect(triggerRecruit(app).game).toBe(app.game)
  })
})

describe("M5c-T04: 選択の確定", () => {
  it("m5cChooseCompletesTurnTest: 候補を選ぶと報酬が入り、パネルが消えて手番が B へ移る", () => {
    const entered = endCurrentTurn(oneRuin())
    const treasuryBefore = treasuryOf(entered, "A")
    const app = chooseRuinsRewardAction(entered, 0)
    expect(app.game.phase).toBe("PlayerTurn")
    expect(app.game.activePlayer).toBe("B")
    expect(app.game.tiles[7].ruinsExplored).toBe(true)
    expect(treasuryOf(app, "A")).toBeGreaterThan(treasuryBefore)
    expect(availableActions(app).inRuinsChoice).toBe(false)
    expect(visibleRuinsChoice(app)).toBeNull()
    expect(app.lastRejection).toBeNull()
    expect(app.selectedUnitId).toBeNull()
    expect(app.recruiting).toBe(false)
  })

  it("m5cChooseLogTest: 選択でログに提示と探索結果（報酬名・効果）が積まれる", () => {
    const entered = endCurrentTurn(oneRuin())
    expect(logText(entered)).toContain("遺跡報酬の提示")
    expect(logText(entered)).toContain("古代の遺物")
    const app = chooseRuinsRewardAction(entered, 0)
    const text = logText({ ...app, viewMode: "A" })
    expect(text).toContain("遺跡探索")
    expect(text).toContain("古代の遺物")
    expect(text).toMatch(/資金\+\d+/)
    expect(text).toMatch(/科学\+\d+/)
  })

  it("m5cTwoRuinsQueueTest: 2 遺跡同時は 1 件目の選択後に次の候補へ切り替わり、2 件目で手番が交代する", () => {
    const first = endCurrentTurn(twoRuins())
    expect(availableActions(first).pendingRuinsChoice?.unitId).toBe("A0")
    const second = chooseRuinsRewardAction(first, 0)
    expect(second.game.activePlayer).toBe("A")
    expect(second.game.phase).toBe("RuinsRewardChoice")
    expect(availableActions(second).inRuinsChoice).toBe(true)
    expect(availableActions(second).pendingRuinsChoice?.unitId).toBe("A1")
    expect(availableActions(second).pendingRuinsChoice?.tileId).toBe(21)
    const done = chooseRuinsRewardAction(second, 0)
    expect(done.game.activePlayer).toBe("B")
    expect(done.game.phase).toBe("PlayerTurn")
    expect(visibleRuinsChoice(done)).toBeNull()
  })

  it("m5cZeroSlotTest: 行動枠 0 で遺跡へ入っても、パネルから選択して完遂できる", () => {
    const entered = endCurrentTurn(oneRuin({}, { remainingSlots: 0 }))
    expect(entered.game.phase).toBe("RuinsRewardChoice")
    expect(availableActions(entered).inRuinsChoice).toBe(true)
    const done = chooseRuinsRewardAction(entered, 0)
    expect(done.game.activePlayer).toBe("B")
    expect(done.game.tiles[7].ruinsExplored).toBe(true)
  })

  it("m5cInvalidIndexTest: 通常モードの不正な候補番号・選択フェーズ外は状態を進めずヒントで止める", () => {
    const entered = endCurrentTurn(oneRuin())
    const bad = chooseRuinsRewardAction(entered, 5)
    expect(bad.game).toBe(entered.game)
    expect(bad.hint).not.toBeNull()
    const idle = oneRuin()
    const stopped = chooseRuinsRewardAction(idle, 0)
    expect(stopped.game).toBe(idle.game)
    expect(stopped.hint).not.toBeNull()
  })

  it("m5cInvalidIndexUncheckedTest: 無制限入力テストモードでは不正な候補番号をエンジンへ渡し、拒否文言が出る", () => {
    const entered = toggleUncheckedMode(endCurrentTurn(oneRuin()))
    const bad = chooseRuinsRewardAction(entered, 5)
    expect(bad.game).toBe(entered.game)
    expect(bad.lastRejection).toContain("選べない遺跡報酬の候補")
    const wrongPhase = chooseRuinsRewardAction(toggleUncheckedMode(oneRuin()), 0)
    expect(wrongPhase.lastRejection).toContain("操作できるフェーズではない")
  })
})

describe("M5c-T04: 霧ありの秘匿（人間 vs 人間）", () => {
  it("m5cNoLeakToOpponentViewTest: A が選択中に B 視点では、パネル・候補・ログが一切出ない", () => {
    const entered = endCurrentTurn(oneRuin())
    const asB = setViewMode(entered, "B")
    expect(effectiveViewer(asB)).toBe("B")
    expect(projectObservation(asB.game, "B").pendingRuinsChoice).toBeNull()
    expect(projectObservation(asB.game, "B").phase).toBe("PlayerTurn")
    expect(availableActions(asB).inRuinsChoice).toBe(false)
    expect(availableActions(asB).pendingRuinsChoice).toBeNull()
    expect(visibleRuinsChoice(asB)).toBeNull()
    const text = logText(asB)
    expect(text).not.toContain("遺跡報酬の提示")
    expect(text).not.toContain("遺跡探索")
    expect(text).not.toContain("古代の遺物")
    expect(chooseRuinsRewardAction(asB, 0).game).toBe(asB.game)
  })

  it("m5cGodAndActiveViewTest: God と手番視点（A）では選択パネルが出る", () => {
    const entered = endCurrentTurn(oneRuin())
    expect(visibleRuinsChoice(entered)).not.toBeNull()
    const god = setViewMode(entered, "God")
    expect(visibleRuinsChoice(god)).not.toBeNull()
    expect(logText(god)).toContain("遺跡報酬の提示")
    expect(setViewMode(entered, "A")).toSatisfy((a: AppState) => visibleRuinsChoice(a) !== null)
  })

  it("m5cGodCanChooseTest: God 視点は手番側と同じく選択パネルから選べる（既存の God 操作と同じ扱い）", () => {
    const god = setViewMode(endCurrentTurn(oneRuin()), "God")
    expect(availableActions(god).inRuinsChoice).toBe(true)
    const done = chooseRuinsRewardAction(god, 0)
    expect(done.game.activePlayer).toBe("B")
    expect(done.game.tiles[7].ruinsExplored).toBe(true)
  })

  it("m5cFinishedRevealTest: 決着後は提示・探索の報酬名と効果が A・B どちらの視点にも全表示される", () => {
    const done = chooseRuinsRewardAction(endCurrentTurn(oneRuin()), 0)
    const asB = setViewMode(done, "B")
    expect(logText(asB)).not.toContain("遺跡探索")
    const finished = { ...done, game: { ...done.game, status: "Finished" as const } }
    for (const viewMode of ["A", "B"] as const) {
      const text = logText(setViewMode(finished, viewMode))
      expect(text, viewMode).toContain("遺跡報酬の提示")
      expect(text, viewMode).toContain("遺跡探索")
      expect(text, viewMode).toContain("古代の遺物")
      expect(text, viewMode).toMatch(/資金\+\d+/)
    }
  })
})

/** 選択フェーズに入った状態（手番の勢力 = 遺跡を踏んだ側）を、エンジンの手番終了から作る。 */
const enteredByEngine = (app: AppState): AppState => {
  const result = ok(endPlayerTurn(app.game))
  const game: EngineState = result.state
  return { ...app, game }
}

describe("M5c-T04: AI 手番・対戦モード", () => {
  it("m5cAiChoiceHiddenFromHumanTest: ai-vs-human で AI(A) が選択フェーズに入っても、人間(B)画面には何も出ない", () => {
    const app = enteredByEngine(oneRuin({ matchMode: "ai-vs-human" }))
    expect(app.game.phase).toBe("RuinsRewardChoice")
    expect(app.game.activePlayer).toBe("A")
    expect(effectiveViewer(app)).toBe("B")
    expect(projectObservation(app.game, "B").phase).toBe("PlayerTurn")
    expect(availableActions(app).inRuinsChoice).toBe(false)
    expect(availableActions(app).pendingRuinsChoice).toBeNull()
    expect(visibleRuinsChoice(app)).toBeNull()
    expect(chooseRuinsRewardAction(app, 0).game).toBe(app.game)
    const next = advanceAiStep(app)
    expect(next.game).not.toBe(app.game)
    const text = logText(next)
    expect(text).not.toContain("遺跡報酬の提示")
    expect(text).not.toContain("遺跡探索")
    expect(text).not.toContain("古代の遺物")
  })

  it("m5cHumanVsAiHumanSideTest: human-vs-ai で人間(A)が遺跡を踏むとパネルが出て、選択後に AI(B) 手番へ移る", () => {
    const entered = endCurrentTurn(oneRuin({ matchMode: "human-vs-ai" }))
    expect(entered.game.activePlayer).toBe("A")
    expect(entered.game.phase).toBe("RuinsRewardChoice")
    expect(availableActions(entered).inRuinsChoice).toBe(true)
    expect(visibleRuinsChoice(entered)).not.toBeNull()
    expect(shouldScheduleAiTimer(entered)).toBe(false)
    const done = chooseRuinsRewardAction(entered, 0)
    expect(done.game.activePlayer).toBe("B")
    expect(availableActions(done).inRuinsChoice).toBe(false)
    expect(shouldScheduleAiTimer(done)).toBe(true)
    expect(done.aiBlockedUnexplored).toEqual([])
  })

  it("m5cAiVsHumanHumanSideTest: ai-vs-human で人間(B)が遺跡を踏む手番でもパネルが出て、選択後に手番が A へ戻る", () => {
    const base = scene({ matchMode: "ai-vs-human" }, {})
    // 先に AI(A) の手番を終えて B の手番にし、B1 を遺跡 35 へ置く。
    const afterA = ok(endPlayerTurn(base.game))
    const game = craft(afterA.state, { units: { B1: { pos: 35 } } })
    const app = endCurrentTurn({ ...base, game })
    expect(app.game.activePlayer).toBe("B")
    expect(app.game.phase).toBe("RuinsRewardChoice")
    expect(availableActions(app).inRuinsChoice).toBe(true)
    const done = chooseRuinsRewardAction(app, 0)
    expect(done.game.activePlayer).toBe("A")
    expect(done.aiBlockedUnexplored).toEqual([])
  })

  it("m5cAiStepChoosesTest: AI(A) は選択フェーズでも advanceAiStep で選択して先へ進む（人間の操作は不要）", () => {
    let app = enteredByEngine(oneRuin({ matchMode: "ai-vs-human" }))
    for (let i = 0; i < 4 && app.game.phase === "RuinsRewardChoice"; i++) app = advanceAiStep(app)
    expect(app.game.phase).toBe("PlayerTurn")
  })
})

/**
 * 7×7・霧 ON・human-vs-ai で、A が初手を終え、AI(B) が実際に遺跡を踏破して選択待ち（RuinsRewardChoice）に入った状態。
 * AI 自動進行は外し、advanceAiStep で 1 手ずつ進める（M5c-A01 SOL-01 の再現手順）。
 */
function aiPendingChoice(): AppState {
  let app = endCurrentTurn(createAppState({ boardId: "grid7x7_hex", config: M5C_RULE_CONFIG, fogEnabled: true, matchMode: "human-vs-ai", aiAutoPlay: false }))
  expect(app.game.activePlayer).toBe("B")
  for (let i = 0; i < 40 && !(app.game.phase === "RuinsRewardChoice" && app.game.activePlayer === "B"); i++) {
    const next = advanceAiStep(app)
    if (next === app || next.game.activePlayer !== "B") break
    app = next
  }
  return app
}

const RUINS_SECRET_WORDS = ["遺跡報酬の提示", "遺跡探索", "古代の遺物", "遺跡報酬 "] as const

/** AI 手番中は、どの視点でも盤面操作・行動ボタン・選択パネルが無効で、操作しても状態が進まない。 */
function expectAiTurnLocked(app: AppState, label: string): void {
  const a = availableActions(app)
  expect(a.inRuinsChoice, label).toBe(false)
  expect(a.pendingRuinsChoice, label).toBeNull()
  expect(a.endTurn, label).toBe(false)
  expect(a.canControlBoard, label).toBe(false)
  expect(a.canRecruit, label).toBe(false)
  expect(a.canAdditionalResearch, label).toBe(false)
  expect(Object.values(a.canBuild), label).toEqual([false, false, false])
  for (const tech of Object.values(a.techs)) expect(tech.canUnlock, label).toBe(false)
  expect(visibleRuinsChoice(app), label).toBeNull()
  expect(chooseRuinsRewardAction(app, 0).game, label).toBe(app.game)
  expect(endCurrentTurn(app).game, label).toBe(app.game)
  expect(clickOrActivateTile(app, 35).game, label).toBe(app.game)
}

describe("M5c-fix1: AI 選択待ちの視点境界（M5c-06・M5b-04）", () => {
  it("m5cAiPendingChoiceViewBoundaryTest: 人間固定視点は AI の選択待ちを完全秘匿し、明示 B・God 視点は閲覧のみ可、AI 手番中は全視点で操作不可", () => {
    const pending = aiPendingChoice()
    expect(pending.game.status).toBe("Playing")
    expect(pending.game.phase).toBe("RuinsRewardChoice")
    expect(pending.game.activePlayer).toBe("B")
    expect(pending.game.config.fogEnabled).toBe(true)
    expect(pending.viewMode).toBe("active")

    // 1) 既定の手番視点（人間 A に固定）: パネル・候補・提示ログ・思考理由をすべて秘匿。
    expect(effectiveViewer(pending)).toBe("A")
    expect(projectObservation(pending.game, "A").phase).toBe("PlayerTurn")
    expect(projectObservation(pending.game, "A").pendingRuinsChoice).toBeNull()
    const activeText = logText(pending)
    for (const word of RUINS_SECRET_WORDS) expect(activeText, word).not.toContain(word)
    expect(visibleLog(pending).filter((e) => e.text.includes("遺跡報酬の提示"))).toHaveLength(0)
    expect(visibleAiStatus(pending)).not.toContain("直前のAI（勢力B）: ")
    expect(visibleAiStatus(pending)).not.toContain("遺跡")
    expectAiTurnLocked(pending, "active")

    // 2) 明示視点 B・God（観戦・ルール確認用の仕様例外）: 観測と提示ログは読めるが、操作は一切できない。
    for (const viewMode of ["B", "God"] as const) {
      const view = setViewMode(pending, viewMode)
      expect(effectiveViewer(view)).toBe(viewMode)
      expect(projectObservation(view.game, viewMode).phase).toBe("RuinsRewardChoice")
      expect(projectObservation(view.game, viewMode).pendingRuinsChoice?.unitId).toMatch(/^B/)
      expect(logText(view), viewMode).toContain("遺跡報酬の提示")
      expect(logText(view), viewMode).toContain("古代の遺物")
      expectAiTurnLocked(view, viewMode)
    }
    // 明示 A 視点も手番視点と同じく秘匿・操作不可。
    const asA = setViewMode(pending, "A")
    for (const word of RUINS_SECRET_WORDS) expect(logText(asA), word).not.toContain(word)
    expectAiTurnLocked(asA, "A")

    // 3) AI が 1 手進めて ChooseRuinsReward を選び、人間 A に手番が戻る。
    const after = advanceAiStep(pending)
    expect(after.lastAiDecision?.decision.command.kind).toBe("ChooseRuinsReward")
    expect(after.lastAiDecision?.player).toBe("B")
    expect(after.game.activePlayer).toBe("A")
    expect(after.game.phase).toBe("PlayerTurn")
    expect(after.viewMode).toBe("active")
    expect(effectiveViewer(after)).toBe("A")
    // 手番視点の A 画面には、直前の AI 思考理由も秘匿遺跡ログも漏れない。
    const afterText = logText(after)
    for (const word of RUINS_SECRET_WORDS) expect(afterText, word).not.toContain(word)
    const status = visibleAiStatus(after)
    expect(status).not.toContain("遺跡")
    expect(status).not.toContain(after.lastAiDecision!.decision.reason)
    expect(status).not.toContain("評価")
    // A は通常どおり操作できる。
    expect(availableActions(after).endTurn).toBe(true)
    // 明示 B 視点（仕様例外）では思考理由が読める。
    expect(visibleAiStatus(setViewMode(after, "B"))).toContain(after.lastAiDecision!.decision.reason)
  })
})

describe("M5c-T04: 配線・フォーカス・境界・用語集", () => {
  it("m5cMainWiringTest: main.ts がパネルを controller へ配線し、生の pendingRuinsChoices は読まない", () => {
    const main = read("src/web/main.ts")
    for (const word of ["ruins-choice-panel", "ruins-choice-options", "chooseRuinsRewardAction", "visibleRuinsChoice", "data-choice-index", "hidden"]) {
      expect(main, word).toContain(word)
    }
    for (const file of ["src/web/board.ts", "src/web/main.ts", "src/web/messages.ts"]) {
      const source = read(file)
      expect(source, file).not.toContain("pendingRuinsChoices")
    }
  })

  it("m5cFocusFallbackTest: 手番終了が無効になっても、フォーカスは候補ボタンか盤面へ移り BODY へ落ちない", () => {
    expect(FOCUS_ORDER).toContain("ruins-choice-options")
    // 手番終了を押して選択フェーズに入った: 候補ボタンが有効ならそこへ。
    expect(pickFocusFallback("end-turn", (id) => id === "ruins-choice-options", true)).toBe("ruins-choice-options")
    // 選択完了後に候補ボタンが消えたら、手番終了（有効なら）または盤面。
    expect(pickFocusFallback("ruins-choice-options", (id) => id === "end-turn", true)).toBe("tile")
    expect(pickFocusFallback("ruins-choice-options", () => false, false)).toBe("restart")
    const origins: FocusTargetId[] = ["end-turn", "ruins-choice-options", "recruit", "deselect"]
    for (const origin of origins) expect(pickFocusFallback(origin, () => false, false)).not.toBeUndefined()
  })

  it("m5cMessagesTest: 効果の整形と提示・探索ログ文言が読みやすい", () => {
    expect(formatRuinsOptionEffects({ id: "x", label: "x", effects: { treasury: 4, science: 4 } })).toBe("資金 +4・科学 +4")
    expect(formatRuinsOptionEffects({ id: "x", label: "x", effects: { heal: 2 } })).toBe("回復 +2")
    expect(formatRuinsOptionEffects({ id: "x", label: "x", effects: {} })).toBe("効果なし")
    const app = endCurrentTurn(oneRuin())
    const offered = visibleLog(app).find((e) => e.text.includes("遺跡報酬の提示"))
    expect(offered?.text).toContain("A1")
    expect(offered?.text).toContain("マス7")
    expect(offered?.text).toContain("古代の遺物")
  })

  it("m5cBoundaryTest: web-boundary の M5c 範囲表記（29 種の拒否理由）と範囲外項目が index.html にある", () => {
    const html = read("index.html")
    expect(html).toContain("29種の拒否理由")
    expect(html).not.toContain("28種の拒否理由")
  })

  it("m5cGlossaryTest: 用語集に M5c の用語節がある", () => {
    const glossary = read("docs/glossary.md")
    for (const term of ["RuinsRewardChoice", "RuinsRewardOffered", "行動枠 0", "部隊 ID 順", "M5A_RULE_CONFIG", "scoreRuinsRewardOption", "F7", "決着後", "乱数を消費しない", "#ruins-choice-panel"]) {
      expect(glossary, term).toContain(term)
    }
  })
})
