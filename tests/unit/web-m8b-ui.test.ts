// M8b: Web UI と観測射影の M8 本番仕様対応テスト（既定 grid6x6_hex・自力開拓接続カウント・B手番末判定待ち・霧非漏洩・凡例/文言）。
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { createInitialState, endPlayerTurn, projectObservation } from "../../src/core/engine.ts"
import { getRuinsRewardPool } from "../../src/core/ruins.ts"
import { DEFAULT_RULE_CONFIG, M8_RULE_CONFIG, M9_RULE_CONFIG, M10_RULE_CONFIG, M15_RULE_CONFIG } from "../../src/core/ruleset.ts"
import type { EngineState } from "../../src/core/validation.ts"
import { LEGEND_ENTRIES, renderEconomyHudHtml, renderLegendHtml } from "../../src/web/board.ts"
import { SELECTABLE_BOARDS, buildEconomyHud, createAppState } from "../../src/web/controller.ts"
import { formatEventMessage, formatGameStatusSummary } from "../../src/web/messages.ts"
import { craftB, ok } from "./helpers/m4b-craft.ts"

const htmlText = (): string => readFileSync(new URL("../../index.html", import.meta.url), "utf8")

function pickConnectedLandTiles(base: EngineState, count: number, exclude: readonly number[] = []): number[] {
  const out: number[] = []
  const seen = new Set<number>()
  const queue = [base.board.capitals.A]
  seen.add(queue[0])
  while (queue.length > 0 && out.length < count) {
    const cur = queue.shift()!
    if (!exclude.includes(cur)) out.push(cur)
    for (const next of base.board.graph.neighbors(cur)) {
      if (seen.has(next) || base.board.graph.getTerrain(next) !== "Land" || exclude.includes(next)) continue
      seen.add(next)
      queue.push(next)
    }
  }
  return out
}

describe("M8b Web UI: 既定盤面とルール設定", () => {
  it("defaultBoardIsGrid6x6Test: SELECTABLE_BOARDS の先頭が grid6x6_hex で、createAppState() の既定も grid6x6_hex + M10_RULE_CONFIG", () => {
    expect(SELECTABLE_BOARDS).toEqual(["grid6x6_hex", "grid4x5_hex", "grid2x4_hex", "grid3x3_hex", "grid7x7_hex"])
    const app = createAppState()
    expect(app.boardId).toBe("grid6x6_hex")
    expect(app.baseConfig).toBe(DEFAULT_RULE_CONFIG)
    expect(app.baseConfig).toBe(M15_RULE_CONFIG)
    expect(app.baseConfig).not.toBe(M9_RULE_CONFIG)
    expect(app.game.config.roundEndVictory).toBe(true)
    expect(app.game.config.economicExcludeCapturedTiles).toBe(true)
    expect(app.game.config.ruinsCandidateCount).toBe(3)
    expect(app.game.config.useBoardDefaultResourceVariants).toBe(true)
  })
})

describe("M8b Web UI: 自力開拓接続カウントと B 手番末判定待ち表示", () => {
  it("selfFoundedConnectedExcludesCapturedTest: 奪取敵地は接続領土には含まれるが、経済勝利の自力接続カウントからは除外される", () => {
    const base = createInitialState("grid6x6_hex", M8_RULE_CONFIG)
    // A の接続マスを 8 個用意し（うち 27 はもともと B が初回領有＝占領敵地）。
    const selfTiles = pickConnectedLandTiles(base, 7, [27, 33, 34])
    const connectedA = [...selfTiles, 27].sort((a, b) => a - b)
    const tiles = { ...base.tiles }
    for (const t of connectedA) tiles[t] = { ...tiles[t], owner: "A" }
    const tileFirstOwner: Record<number, "A" | "B"> = { ...base.tileFirstOwner, 27: "B" }
    for (const t of selfTiles) tileFirstOwner[t] = "A"
    const game: EngineState = {
      ...base,
      tiles,
      connectedTiles: { ...base.connectedTiles, A: connectedA },
      treasury: { A: 80, B: 0 },
      tileFirstOwner,
    }
    const hud = buildEconomyHud(game, "God")
    expect(hud.roundEndVictory).toBe(true)
    // 生産・VP 用の connectedTiles は 8、経済勝利用の progress.connected は 7（達成していない）。
    expect(hud.rows.A.connectedTiles).toBe(8)
    expect(hud.rows.A.progress).toEqual({
      connected: 7,
      connectedTarget: 8,
      treasury: 80,
      treasuryTarget: 80,
      achieved: false,
      excludeCaptured: true,
      lockedIn: false,
    })
    expect(hud.rows.A.pendingRoundEndVictory).toBeNull()
    const html = renderEconomyHudHtml(hud)
    expect(html).toContain("自力接続 7 / 8・資金 80 / 80")
    expect(html).not.toContain("条件達成")
    expect(formatGameStatusSummary(game, "God")).toBe("ターン1/10 ｜ 勢力Aの手番 ｜ 行動枠3/3 ｜ 決着: なし ｜ 領土数 A:8 B:2 ｜ 科学 A:0 B:0")
  })

  it("roundEndMedievalWaitingDisplayTest: 中世解禁時は公開情報として A・B・God 全視点で B 手番末判定待ちを表示する", () => {
    const base = createInitialState("grid6x6_hex", { ...M8_RULE_CONFIG, fogEnabled: true })
    const game = craftB(base, { techs: { A: ["Combat", "Domestic", "Medieval"] } })
    for (const viewer of ["A", "B", "God"] as const) {
      const summary = formatGameStatusSummary(game, viewer)
      expect(summary, viewer).toContain("決着: なし（B手番末判定待ち: A:科学）")
      const hud = buildEconomyHud(game, viewer)
      expect(hud.rows.A.pendingRoundEndVictory, viewer).toBe("ScienceVictory")
      const html = renderEconomyHudHtml(hud)
      expect(html, viewer).toContain("科学勝利条件達成（B手番末待ち）")
    }
  })

  it("fogSecrecyForRoundEndEconomicLockInTest: 霧あり進行中、A の経済ロックインは B 視点に一切漏れず、A・God・決着後には表示される", () => {
    const base = createInitialState("grid6x6_hex", { ...M8_RULE_CONFIG, fogEnabled: true })
    // A が自力接続 8・資金 80 で A 手番を終え、roundEndLockedEconA = true になった B 手番中を作る。
    const aLand = pickConnectedLandTiles(base, 8, [27, 33, 34])
    const tiles = { ...base.tiles }
    const tileFirstOwner = { ...base.tileFirstOwner }
    for (const t of aLand) {
      tiles[t] = { ...tiles[t], owner: "A" }
      tileFirstOwner[t] = "A"
    }
    const preEnd: EngineState = {
      ...base,
      tiles,
      tileFirstOwner,
      connectedTiles: { ...base.connectedTiles, A: aLand },
      treasury: { A: 80, B: 0 },
    }
    const bTurn = ok(endPlayerTurn(preEnd)).state
    expect(bTurn.status).toBe("Playing")
    expect(bTurn.activePlayer).toBe("B")
    expect(bTurn.roundEndLockedEconA).toBe(true)

    // B 視点: A の経済関連・ロックイン・判定待ちはすべて秘匿。
    const obsB = projectObservation(bTurn, "B")
    expect(obsB.economicConnectedCounts.A).toBeNull()
    expect(obsB.roundEndLockedEconA).toBeNull()
    expect(obsB.economicConnectedCounts.B).toBe(3)
    const hudB = buildEconomyHud(bTurn, "B")
    expect(hudB.rows.A.shown).toBe(false)
    expect(hudB.rows.A.progress).toBeNull()
    expect(hudB.rows.A.pendingRoundEndVictory).toBeNull()
    const htmlB = renderEconomyHudHtml(hudB)
    expect(htmlB).not.toContain("ロックイン")
    expect(htmlB).not.toContain("B手番末待ち")
    expect(formatGameStatusSummary(bTurn, "B")).not.toContain("判定待ち")

    // A 視点・God 視点: ロックイン済・B 手番末待ちが見える。
    for (const viewer of ["A", "God"] as const) {
      const obs = projectObservation(bTurn, viewer)
      expect(obs.roundEndLockedEconA).toBe(true)
      expect(obs.economicConnectedCounts.A).toBeGreaterThanOrEqual(8)
      const hud = buildEconomyHud(bTurn, viewer)
      expect(hud.rows.A.progress?.lockedIn).toBe(true)
      expect(hud.rows.A.progress?.achieved).toBe(true)
      expect(hud.rows.A.pendingRoundEndVictory).toBe("EconomicVictory")
      const html = renderEconomyHudHtml(hud)
      expect(html, viewer).toContain("ロックイン済・B手番末待ち")
      expect(html, viewer).toContain("経済勝利条件達成・ロックイン済（B手番末待ち）")
      expect(formatGameStatusSummary(bTurn, viewer), viewer).toContain("B手番末判定待ち: A:経済")
    }

    // B が手番を終えると決着し、決着後は全公開になる。
    const finished = ok(endPlayerTurn(bTurn)).state
    expect(finished.status).toBe("Finished")
    expect(finished.winner).toBe("WinnerA")
    expect(finished.victoryReason).toBe("EconomicVictory")
    const obsAfter = projectObservation(finished, "B")
    expect(obsAfter.economicConnectedCounts.A).toBeGreaterThanOrEqual(8)
    expect(buildEconomyHud(finished, "B").final).toBe(true)
  })
})

describe("M8b Web UI: 凡例・HTML ヘルプ・部族報酬ログ", () => {
  it("legendIndexAndRuinsEventWordingTest: 凡例・index.html・RuinsExplored ログが M8 ルールを反映している", () => {
    const legendText = LEGEND_ENTRIES.map((e) => `${e.symbol} ${e.label}`).join("\n")
    expect(legendText).toContain("●A0 HP:4 移:3")
    expect(legendText).toContain("科学は増えない")
    expect(legendText).toContain("部族報酬の3候補")
    expect(legendText).toContain("資金6→科学2")
    expect(legendText).toContain("経済勝利")
    expect(legendText).toContain("自力開拓の接続領土8以上かつ所持資金90以上")
    expect(renderLegendHtml()).toContain("経済勝利")

    const html = htmlText()
    expect(html).toContain("詳細設定・開発者検証ツール")
    expect(html).toContain("科学36")
    expect(html).toContain("自力接続8以上・資金90以上・占領敵地除外")
    expect(html).toContain("B手番末に判定")

    const tribePool = getRuinsRewardPool(M8_RULE_CONFIG)
    for (const option of tribePool) {
      const msg = formatEventMessage({
        kind: "RuinsExplored",
        seq: 1,
        turn: 1,
        player: "A",
        tileId: 10,
        unitId: "A0",
        treasuryBonus: option.effects.treasury ?? 0,
        scienceBonus: option.effects.science ?? 0,
        newTreasury: 10,
        newScience: 8,
        rewardId: option.id,
      })
      expect(msg, option.id).not.toContain(option.id)
      expect(msg, option.id).toContain(option.label)
    }
  })
})
