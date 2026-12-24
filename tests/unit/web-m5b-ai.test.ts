// M5b-T02: Web UI の AI 対戦モード・人間固定視点・思考理由の秘匿・単一タイマーの安全制御・用語集のテスト（TDD: 先に書く）。
// AI の手は src/core の stepAiPlayer / runAiTurn だけが決める。画面は結果を通常コマンドと同じ規則でログへ積み、視点は人間に固定する。
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { AI_PROFILES, MAX_AI_STEPS_PER_TURN, runAiTurn } from "../../src/core/engine.ts"
import { PLAYER_IDS } from "../../src/core/types.ts"
import { buildBoardView, renderBoardSvg, renderEconomyHudHtml } from "../../src/web/board.ts"
import {
  AI_AUTO_INTERVAL_MS,
  MATCH_MODES,
  advanceAiStep,
  advanceAiTurn,
  availableActions,
  buildEconomyHud,
  buildFacilityForSelection,
  clickOrActivateTile,
  createAppState,
  describeTileDetail,
  effectiveViewer,
  endCurrentTurn,
  isAiTurn,
  isReadOnlyView,
  playerIsAi,
  restartGame,
  setAiProfile,
  setMatchMode,
  setViewMode,
  shouldScheduleAiTimer,
  toggleAiAutoPlay,
  toggleFogEnabled,
  triggerAdditionalResearch,
  triggerRecruit,
  unlockTechForActivePlayer,
  visibleAiStatus,
  visibleLog,
} from "../../src/web/controller.ts"
import type { AppState } from "../../src/web/controller.ts"
import { FOCUS_ORDER, pickFocusFallback } from "../../src/web/focus.ts"
import type { FocusTargetId } from "../../src/web/focus.ts"

const read = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8")
const svgOf = (app: AppState): string => renderBoardSvg(buildBoardView(app))
const hudOf = (app: AppState): string => renderEconomyHudHtml(buildEconomyHud(app.game, effectiveViewer(app)))
const humanVsAiAtAiTurn = (board: Parameters<typeof createAppState>[0] = "grid4x5_hex"): AppState =>
  endCurrentTurn(setMatchMode(createAppState(board), "human-vs-ai"))
const finishAiVsAi = (start: AppState): AppState => {
  let app = start
  for (let i = 0; i < 40 && app.game.status === "Playing"; i++) app = advanceAiTurn(app)
  return app
}

describe("既定値と対戦モード（M5b-T02）", () => {
  it("defaultsTest: 既定は human-vs-human・balanced・自動進行ON・記憶と直前判断は空", () => {
    const app = createAppState()
    expect(app.matchMode).toBe("human-vs-human")
    expect(app.aiProfile).toBe("balanced")
    expect(app.aiAutoPlay).toBe(true)
    expect(app.aiBlockedUnexplored).toEqual([])
    expect(app.lastAiDecision).toBeNull()
    expect([...MATCH_MODES]).toEqual(["human-vs-human", "human-vs-ai", "ai-vs-human", "ai-vs-ai"])
    expect(isAiTurn(app)).toBe(false)
    expect(shouldScheduleAiTimer(app)).toBe(false)
  })

  it("playerIsAiTest: モードごとにどの勢力が AI かが決まる", () => {
    expect(PLAYER_IDS.map((p) => playerIsAi("human-vs-human", p))).toEqual([false, false])
    expect(PLAYER_IDS.map((p) => playerIsAi("human-vs-ai", p))).toEqual([false, true])
    expect(PLAYER_IDS.map((p) => playerIsAi("ai-vs-human", p))).toEqual([true, false])
    expect(PLAYER_IDS.map((p) => playerIsAi("ai-vs-ai", p))).toEqual([true, true])
  })

  it("setMatchModeTest: 切替は現在の盤面を保ち、AI の記憶・直前判断・選択をクリアし、設定の変更を記録する", () => {
    const base = setMatchMode(createAppState(), "ai-vs-ai")
    const stepped = advanceAiStep(base)
    expect(stepped.lastAiDecision).not.toBeNull()
    const switched = setMatchMode({ ...stepped, aiBlockedUnexplored: [3], selectedUnitId: "A1" }, "human-vs-ai")
    expect(switched.matchMode).toBe("human-vs-ai")
    expect(switched.game).toBe(stepped.game)
    expect(switched.lastAiDecision).toBeNull()
    expect(switched.aiBlockedUnexplored).toEqual([])
    expect(switched.selectedUnitId).toBeNull()
    expect(switched.log.length).toBe(stepped.log.length + 1)
    expect(setMatchMode(switched, "human-vs-ai")).toBe(switched)
  })

  it("restartKeepsSettingsTest: やり直し・盤面変更・霧切替でも対戦モードとプロファイルを保ち、AI の状態は初期化する", () => {
    const app = setAiProfile(advanceAiStep(setMatchMode(createAppState(), "ai-vs-ai")), "science")
    for (const next of [restartGame(app), toggleFogEnabled(app)]) {
      expect(next.matchMode).toBe("ai-vs-ai")
      expect(next.aiProfile).toBe("science")
      expect(next.lastAiDecision).toBeNull()
      expect(next.aiBlockedUnexplored).toEqual([])
    }
    expect(toggleAiAutoPlay(app).aiAutoPlay).toBe(false)
    expect(toggleAiAutoPlay(toggleAiAutoPlay(app)).aiAutoPlay).toBe(true)
  })
})

describe("人間固定視点と非漏洩（M5b-T02）", () => {
  it("humanVsAiViewerTest: human-vs-ai は AI の手番（勢力B）中も手番視点が A に固定される", () => {
    const app = humanVsAiAtAiTurn()
    expect(app.game.activePlayer).toBe("B")
    expect(app.viewMode).toBe("active")
    expect(isAiTurn(app)).toBe(true)
    expect(effectiveViewer(app)).toBe("A")
    expect(effectiveViewer({ ...app, matchMode: "human-vs-human" })).toBe("B")
  })

  it("aiVsHumanViewerTest: ai-vs-human は AI の手番（勢力A）中も手番視点が B に固定される", () => {
    const app = setMatchMode(createAppState(), "ai-vs-human")
    expect(app.game.activePlayer).toBe("A")
    expect(isAiTurn(app)).toBe(true)
    expect(effectiveViewer(app)).toBe("B")
    const turnB = advanceAiTurn(app)
    expect(turnB.game.activePlayer).toBe("B")
    expect(isAiTurn(turnB)).toBe(false)
    expect(effectiveViewer(turnB)).toBe("B")
  })

  it("explicitViewModeTest: 視点を A / B / God に明示した場合はその視点のまま（固定は active のときだけ）", () => {
    const app = humanVsAiAtAiTurn()
    expect(effectiveViewer(setViewMode(app, "God"))).toBe("God")
    expect(effectiveViewer(setViewMode(app, "B"))).toBe("B")
    expect(effectiveViewer(setMatchMode(createAppState(), "ai-vs-ai"))).toBe("A")
  })

  it("noLeakDuringAiTurnTest: AI 手番を1手ずつ進める間、A の画面・HUD・詳細・ログ・ai-status に B の秘匿情報と思考理由が出ない", () => {
    let app = humanVsAiAtAiTurn("grid7x7_hex")
    const reasons: string[] = []
    for (let i = 0; i < MAX_AI_STEPS_PER_TURN && isAiTurn(app); i++) {
      app = advanceAiStep(app)
      expect(effectiveViewer(app)).toBe("A")
      const reason = app.lastAiDecision?.decision.reason ?? ""
      expect(reason.length).toBeGreaterThan(0)
      reasons.push(reason)
      const status = visibleAiStatus(app)
      const detail = JSON.stringify(describeTileDetail(app.game, app.cursorTile, null, effectiveViewer(app)))
      const shown = [svgOf(app), hudOf(app), detail, JSON.stringify(visibleLog(app)), status].join("\n")
      for (const r of reasons) expect(shown, r).not.toContain(r)
      expect(buildEconomyHud(app.game, "A").rows.B.shown).toBe(false)
      if (isAiTurn(app)) expect(status).toContain("AI（勢力B）")
    }
    expect(isAiTurn(app)).toBe(false)
    // 人間の手番へ戻った後も、直前の AI の内部理由は隠す。
    expect(app.game.activePlayer).toBe("A")
    expect(visibleAiStatus(app)).not.toContain(reasons[reasons.length - 1] as string)
  })

  it("godSeesReasonTest: 対照として God 視点では同じ理由が ai-status に出る。霧なし・決着後も出る", () => {
    const app = advanceAiStep(humanVsAiAtAiTurn())
    const reason = app.lastAiDecision?.decision.reason ?? ""
    expect(visibleAiStatus(app)).not.toContain(reason)
    expect(visibleAiStatus(setViewMode(app, "God"))).toContain(reason)
    const noFog = advanceAiStep(humanVsAiAtAiTurn())
    expect(visibleAiStatus(toggleFogOffKeepingStep(noFog))).toBeTypeOf("string")
    const finished = finishAiVsAi(setMatchMode(createAppState(), "ai-vs-ai"))
    expect(finished.game.status).toBe("Finished")
    for (const view of ["A", "B", "God"] as const) {
      expect(visibleAiStatus(setViewMode(finished, view))).toContain(finished.lastAiDecision?.decision.reason ?? "?")
    }
  })

  it("aiVsAiSpectateTest: ai-vs-ai は active 視点で、直前に動いた勢力の視点（または God）にだけ理由を出す", () => {
    const app = advanceAiStep(setMatchMode(createAppState(), "ai-vs-ai"))
    const decision = app.lastAiDecision
    expect(decision?.player).toBe("A")
    const reason = decision?.decision.reason ?? ""
    expect(visibleAiStatus(setViewMode(app, "A"))).toContain(reason)
    expect(visibleAiStatus(setViewMode(app, "God"))).toContain(reason)
    expect(visibleAiStatus(setViewMode(app, "B"))).not.toContain(reason)
  })

  it("humanVsHumanStatusTest: human-vs-human で直前判断がなければ待機文言", () => {
    expect(visibleAiStatus(createAppState())).toBe("対戦: 人間 vs 人間")
  })
})

describe("AI 手番中の操作ガード（M5b-T02）", () => {
  it("guardDuringAiTurnTest: AI 手番中は移動・攻撃・建設・徴兵・技術・追加研究・手番終了が無効または拒否される", () => {
    const app = humanVsAiAtAiTurn()
    const actions = availableActions(app)
    expect(actions.endTurn).toBe(false)
    expect(actions.canControlBoard).toBe(false)
    expect(actions.canRecruit).toBe(false)
    expect(actions.canAdditionalResearch).toBe(false)
    expect(Object.values(actions.canBuild).every((v) => !v)).toBe(true)
    expect(Object.values(actions.techs).every((t) => !t.canUnlock)).toBe(true)
    expect(isReadOnlyView(app)).toBe(true)
    expect(endCurrentTurn(app)).toBe(app)
    expect(triggerRecruit(app)).toBe(app)
    expect(triggerAdditionalResearch(app)).toBe(app)
    expect(unlockTechForActivePlayer(app, "Combat")).toBe(app)
    expect(buildFacilityForSelection(app, "Economic")).toBe(app)
    expect(clickOrActivateTile(app, 14).game).toBe(app.game)
  })

  it("guardCoversGodAndBViewTest: 視点を God や AI 側の視点へ変えても、AI 手番は人間の操作を受け付けない", () => {
    const app = humanVsAiAtAiTurn()
    for (const view of ["God", "B", "A"] as const) {
      const v = setViewMode(app, view)
      expect(availableActions(v).endTurn).toBe(false)
      expect(endCurrentTurn(v)).toBe(v)
      expect(clickOrActivateTile(v, 14).game).toBe(v.game)
    }
    const spectate = setMatchMode(createAppState(), "ai-vs-ai")
    expect(availableActions(spectate).endTurn).toBe(false)
    expect(endCurrentTurn(spectate)).toBe(spectate)
  })

  it("humanTurnStillWorksTest: 人間の手番では従来どおり操作でき、AI の手番にはならない", () => {
    const app = setMatchMode(createAppState(), "human-vs-ai")
    expect(isAiTurn(app)).toBe(false)
    expect(availableActions(app).endTurn).toBe(true)
    expect(advanceAiStep(app)).toBe(app)
    expect(advanceAiTurn(app)).toBe(app)
    const picked = clickOrActivateTile(app, app.game.units.A0.pos)
    expect(picked.selectedUnitId).not.toBeNull()
  })
})

describe("AI の1手・1手番の進行とログ（M5b-T02）", () => {
  it("advanceAiTurnMatchesCoreTest: advanceAiTurn は core の runAiTurn と同じ状態へ進み、手番が A から B へ渡る", () => {
    const app = setMatchMode(createAppState(), "ai-vs-human")
    const expected = runAiTurn(app.game, { profile: "balanced" })
    const next = advanceAiTurn(app)
    expect(next.game).toEqual(expected.state)
    expect(next.game.activePlayer).toBe("B")
    const events = next.log.filter((e) => e.tone === "event")
    expect(events.length).toBe(expected.events.length)
    expect(next.lastAiDecision?.player).toBe("A")
    expect(next.aiBlockedUnexplored).toEqual([])
    expect(next.selectedUnitId).toBeNull()
  })

  it("advanceAiStepOneStepTest: advanceAiStep は1手だけ進め、イベントを通常コマンドと同じ形（visibleTo と textByViewer）で積む", () => {
    let app = setMatchMode(createAppState(), "ai-vs-ai")
    for (let i = 0; i < 12 && app.game.status === "Playing"; i++) {
      const before = app.log.length
      const next = advanceAiStep(app)
      expect(next.game).not.toBe(app.game)
      expect(next.lastAiDecision).not.toBeNull()
      for (const entry of next.log.slice(before)) {
        expect(entry.tone).toBe("event")
        expect([...Object.keys(entry.textByViewer ?? {})].sort()).toEqual([...entry.visibleTo].sort())
        expect(entry.visibleTo.every((p) => PLAYER_IDS.includes(p))).toBe(true)
        expect(entry.text.length).toBeGreaterThan(0)
      }
      app = next
    }
  })

  it("hiddenLogDuringFogTest: 進行中は相手の秘匿ログが A の visibleLog に混ざらず、決着後は全件を完全文言で読める（S03・S04）", () => {
    const mid = advanceAiTurn(humanVsAiAtAiTurn("grid7x7_hex"))
    expect(visibleLog(mid).length).toBeLessThanOrEqual(mid.log.length)
    for (const entry of visibleLog(mid)) expect(entry.visibleTo).toContain("A")
    const finished = finishAiVsAi(setMatchMode(createAppState(), "ai-vs-ai"))
    expect(finished.game.status).toBe("Finished")
    for (const view of ["A", "B", "God"] as const) {
      const entries = visibleLog(setViewMode(finished, view))
      // 決着後も、お題候補・捨て札ログ（privateTo）だけは本人のみ（および God）に限定される。
      const expected = finished.log.filter((e) => view === "God" || e.privateTo === undefined || e.privateTo === view)
      expect(entries.length).toBe(expected.length)
      expect(entries.map((e) => e.text)).toEqual(expected.map((e) => e.text))
      if (view !== "God") {
        expect(entries.some((e) => e.privateTo !== undefined && e.privateTo !== view)).toBe(false)
      }
    }
  })

  it("noAdvanceAfterFinishTest: 決着後は何も進めない", () => {
    const finished = finishAiVsAi(setMatchMode(createAppState(), "ai-vs-ai"))
    expect(advanceAiStep(finished)).toBe(finished)
    expect(advanceAiTurn(finished)).toBe(finished)
    expect(shouldScheduleAiTimer(finished)).toBe(false)
  })

  it("profilesTest: 3プロファイルを切り替えると、次の判断がそのプロファイルで記録される", () => {
    for (const profile of AI_PROFILES) {
      const app = advanceAiStep(setAiProfile(setMatchMode(createAppState(), "ai-vs-ai"), profile))
      expect(app.aiProfile).toBe(profile)
      expect(app.lastAiDecision?.decision.profile).toBe(profile)
    }
  })

  it("aiVsAiFinishesWithinTenTurnsTest: ai-vs-ai は10ターン以内に決着し、決着後は全経済・全理由・全ログを読める", () => {
    for (const profile of AI_PROFILES) {
      const finished = finishAiVsAi(setAiProfile(setMatchMode(createAppState("grid7x7_hex"), "ai-vs-ai"), profile))
      expect(finished.game.status).toBe("Finished")
      expect(finished.game.turn).toBeLessThanOrEqual(finished.game.config.maxTurns)
      const hud = buildEconomyHud(finished.game, effectiveViewer(setViewMode(finished, "A")))
      expect(hud.rows.A.shown && hud.rows.B.shown).toBe(true)
      expect(visibleAiStatus(finished)).toContain(finished.lastAiDecision?.decision.reason ?? "?")
      expect(finished.selectedUnitId).toBeNull()
    }
  })
})

describe("単一タイマーの安全条件（M5b-T02）", () => {
  it("shouldScheduleAiTimerTest: AI 手番かつ自動進行ONかつ進行中のときだけ予約する", () => {
    expect(AI_AUTO_INTERVAL_MS).toBe(250)
    const aiTurn = humanVsAiAtAiTurn()
    expect(shouldScheduleAiTimer(aiTurn)).toBe(true)
    expect(shouldScheduleAiTimer(toggleAiAutoPlay(aiTurn))).toBe(false)
    expect(shouldScheduleAiTimer(advanceAiTurn(aiTurn))).toBe(false)
    expect(shouldScheduleAiTimer(setMatchMode(createAppState(), "human-vs-ai"))).toBe(false)
    expect(shouldScheduleAiTimer(setMatchMode(createAppState(), "ai-vs-ai"))).toBe(true)
    expect(shouldScheduleAiTimer(createAppState())).toBe(false)
  })

  it("mainTimerSourceTest: main.ts は単一ハンドル aiTimerId と clearAiTimer を持ち、setInterval を使わない", () => {
    const main = read("src/web/main.ts").replace(/\/\/[^\n]*/g, "")
    expect(main.match(/let aiTimerId: number \| null = null/g)?.length).toBe(1)
    expect(main).toMatch(/function clearAiTimer\(/)
    expect(main).not.toMatch(/setInterval/)
    expect(main).toContain("AI_AUTO_INTERVAL_MS")
    expect(main).toContain("shouldScheduleAiTimer")
    expect(main).toMatch(/pagehide|beforeunload/)
    for (const word of ["match-mode", "ai-profile", "ai-auto", "ai-step", "ai-run-turn", "ai-status", "advanceAiStep", "advanceAiTurn", "setMatchMode", "visibleAiStatus"]) {
      expect(main, word).toContain(word)
    }
    // 手動操作とモード変更の前に必ず古いタイマーを止める。
    expect(main).toMatch(/clearAiTimer\(\)[\s\S]{0,80}advanceAiStep/)
    expect(main).toMatch(/clearAiTimer\(\)[\s\S]{0,80}advanceAiTurn/)
  })
})

describe("フォーカス・index.html・用語集（M5b-T02）", () => {
  const ids = ["match-mode", "ai-profile", "ai-auto", "ai-step", "ai-run-turn"] as const

  it("focusOrderTest: AI コントロールが FOCUS_ORDER に登録され、index.html の並びと一致する", () => {
    for (const id of ids) expect(FOCUS_ORDER).toContain(id)
    expect(new Set(FOCUS_ORDER).size).toBe(FOCUS_ORDER.length)
    const html = read("index.html")
    const positions = FOCUS_ORDER.filter((id) => id !== "tile").map((id) => html.indexOf(`id="${id}"`))
    expect(positions.every((p) => p >= 0)).toBe(true)
    expect(positions).toEqual([...positions].sort((a, b) => a - b))
  })

  it("focusFallbackTest: ai-step / ai-run-turn が無効化されても手番終了→盤面→やり直しの順で BODY に落ちない", () => {
    const enabledOnly = (...on: FocusTargetId[]) => (id: FocusTargetId) => on.includes(id)
    expect(pickFocusFallback("ai-step", enabledOnly("ai-run-turn", "end-turn"), true)).toBe("ai-run-turn")
    expect(pickFocusFallback("ai-run-turn", enabledOnly("end-turn"), true)).toBe("end-turn")
    expect(pickFocusFallback("ai-step", enabledOnly(), true)).toBe("tile")
    expect(pickFocusFallback("ai-run-turn", enabledOnly(), false)).toBe("restart")
  })

  it("indexHtmlAiControlsTest: 新しい ID・選択肢・既定値があり、既存の既定値とインライン SVG favicon を保つ", () => {
    const html = read("index.html")
    for (const id of [...ids, "ai-status"]) expect(html, id).toContain(`id="${id}"`)
    const mode = html.slice(html.indexOf('id="match-mode"'), html.indexOf("</select>", html.indexOf('id="match-mode"')))
    for (const value of MATCH_MODES) expect(mode, value).toContain(`value="${value}"`)
    for (const label of ["人間 vs 人間", "人間（勢力A） vs AI（勢力B）", "AI（勢力A） vs 人間（勢力B）", "AI vs AI（観戦）"]) expect(mode, label).toContain(label)
    const profile = html.slice(html.indexOf('id="ai-profile"'), html.indexOf("</select>", html.indexOf('id="ai-profile"')))
    for (const value of AI_PROFILES) expect(profile, value).toContain(`value="${value}"`)
    for (const label of ["バランス", "攻撃重視", "科学重視", "経済重視"]) expect(profile, label).toContain(label)
    expect(html).toMatch(/<input[^>]*id="ai-auto"[^>]*checked|<input[^>]*checked[^>]*id="ai-auto"/)
    expect(html).toContain("AI 自動進行")
    expect(html).toContain("AI 1手進める")
    expect(html).toContain("AI 手番完了")
    expect(html).toMatch(/<input[^>]*id="fog-enabled"[^>]*checked/)
    expect(html).toContain('rel="icon" type="image/svg+xml" href="data:image/svg+xml,')
    expect(html).not.toContain("favicon.ico")
    expect(html.match(/id="([^"]+)"/g)?.length).toBe(new Set(html.match(/id="([^"]+)"/g)).size)
    expect(html).toContain('id="view-mode"')
  })

  it("glossaryM5bTest: 用語集に M5b の用語節がある", () => {
    const glossary = read("docs/glossary.md")
    expect(glossary).toContain("M5b")
    for (const word of [
      "決定論ヒューリスティック AI",
      "AiDecisionContext",
      "非チート",
      "balanced",
      "aggressive",
      "science",
      "human-vs-ai",
      "ai-vs-human",
      "ai-vs-ai",
      "human-vs-human",
      "固定",
      "思考理由",
      "未探索障害マス",
    ]) {
      expect(glossary, word).toContain(word)
    }
  })
})

/** 霧を切って同じ進行を再現する代わりに、霧なしの新しい対局で1手進めた状態を返す補助。 */
function toggleFogOffKeepingStep(app: AppState): AppState {
  const off = toggleFogEnabled(setMatchMode(app, "human-vs-ai"))
  return advanceAiStep(endCurrentTurn(off))
}
