// M15: Web UI（お題選択モーダル・自軍ピル/非公開捨て札・両国比較・結果画面・決着後ログ秘匿）
import { describe, expect, it } from "vitest"
import { M15_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import { renderEconomyHudHtml, renderObjectiveBadgeHtml, renderObjectiveChoiceOptionsHtml, renderResultScoresHtml } from "../../src/web/board.ts"
import {
  availableActions,
  buildEconomyHud,
  chooseObjectiveAction,
  createAppState,
  endCurrentTurn,
  setViewMode,
  visibleLog,
  visibleObjectiveChoice,
} from "../../src/web/controller.ts"
import { formatVpBreakdown, formatVpBreakdownFull } from "../../src/web/messages.ts"

function toTurn3A(config = M15_RULE_CONFIG) {
  let app = createAppState({ boardId: "grid6x6_hex", config, viewMode: "active" })
  for (let i = 0; i < 4; i++) app = endCurrentTurn(app)
  return app
}

describe("M15 Web UI: お題選択・表示・非公開捨て札", () => {
  it("T3 開始時は手番側のみ visibleObjectiveChoice が返り、相手視点では null になる", () => {
    const app = toTurn3A()
    const choiceA = visibleObjectiveChoice(app)
    expect(choiceA).not.toBeNull()
    expect(choiceA?.pending.candidates).toHaveLength(2)
    expect(availableActions(app).inObjectiveChoice).toBe(true)
    expect(availableActions(app).endTurn).toBe(false)

    const html = renderObjectiveChoiceOptionsHtml(choiceA!.pending)
    expect(html).toContain('data-choice-index="0"')
    expect(html).toContain('data-choice-index="1"')
    expect(html).toContain("+12 VP")

    // B 視点（読み取り専用）からは候補もフェーズも見えない
    const viewB = setViewMode(app, "B")
    expect(visibleObjectiveChoice(viewB)).toBeNull()
    expect(availableActions(viewB).inObjectiveChoice).toBe(false)
  })

  it("選択後は自軍 HUD とピルに選択お題・非公開捨て札が出て、相手視点や決着後の相手カードには捨て札が漏れない", () => {
    let app = toTurn3A(createRuleConfig({ ...M15_RULE_CONFIG, objectiveVpBonus: 12 }))
    const candA0 = app.game.pendingObjectiveChoice!.candidates[0]!
    const candA1 = app.game.pendingObjectiveChoice!.candidates[1]!
    app = chooseObjectiveAction(app, 0)
    expect(app.game.phase).toBe("PlayerTurn")

    // A 視点では捨て札が見える
    const badgeA = renderObjectiveBadgeHtml(setViewMode(app, "A"))
    expect(badgeA?.pill).toContain(candA0.title)
    expect(badgeA?.detailHtml).toContain("捨てたお題（自分のみ表示）")
    expect(badgeA?.detailHtml).toContain(candA1.title)

    // B 視点では A のお題も捨て札も見えない
    const viewB = setViewMode(app, "B")
    const hudB = buildEconomyHud(viewB.game, "B")
    expect(hudB.rows.A.objective?.shown).toBe(false)
    const hudBHtml = renderEconomyHudHtml(hudB)
    expect(hudBHtml).toContain("非公開（霧）")
    expect(hudBHtml).not.toContain(candA1.title)
    expect(visibleLog(viewB).some((entry) => entry.text.includes("非公開で捨てたお題"))).toBe(false)

    // B も選んで T10 終了まで進める
    app = endCurrentTurn(app) // A T3 end -> B T3 ObjectiveChoice
    const candB1 = app.game.pendingObjectiveChoice!.candidates[1]!
    app = chooseObjectiveAction(app, 0) // B discards candB1
    while (app.game.status === "Playing") app = endCurrentTurn(app)
    expect(app.game.status).toBe("Finished")

    // 決着後、A 視点の結果画面とログに B の捨て札が一切漏れない
    const finishedA = setViewMode(app, "A")
    const resultHtmlA = renderResultScoresHtml(buildEconomyHud(finishedA.game, "A"))
    expect(resultHtmlA).toContain("お題VP")
    expect(resultHtmlA).toContain("お題")
    expect(buildEconomyHud(finishedA.game, "A").rows.B.objective?.discarded).toBeNull()
    expect(visibleLog(finishedA).some((e) => e.player === "B" && e.text.includes("非公開で捨てたお題"))).toBe(false)
    expect(visibleLog(finishedA).some((e) => e.player === "A" && e.text.includes("非公開で捨てたお題"))).toBe(true)
    // B が捨てたタイトル文字列が A 視点の B カード・ログに混入しない
    if (candB1.title !== candA0.title && candB1.title !== candA1.title) {
      expect(resultHtmlA).not.toContain(candB1.title)
    }
  })

  it("VP 内訳文字列はお題 VP を含め、undefined 時は旧表記を保つ", () => {
    const legacy = { connectedTiles: 8, enclaveTiles: 2, treasury: 5, defeatedEnemies: 4, facilities: 0, science: 0, ruinsExplored: 0, techs: 0, total: 19 }
    expect(formatVpBreakdown(legacy)).not.toContain("お題")
    expect(formatVpBreakdownFull(legacy)).not.toContain("お題")

    const withObj = { ...legacy, objectives: 12, total: 31 }
    expect(formatVpBreakdown(withObj)).toContain("お題12")
    expect(formatVpBreakdownFull(withObj)).toContain("お題12")
  })
})
