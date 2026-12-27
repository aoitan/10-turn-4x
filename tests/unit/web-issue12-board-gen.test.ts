// Issue #12: Step 2 の盤面選択（固定6×6／生成盤面・島の型・シード）と、非正方形・可変サイズ盤面の描画。
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { BOARD_ARCHETYPES, BOARD_ARCHETYPE_IDS, generateIslandBoard, generatedScenarioId, nextBoardSeed } from "../../src/core/board-generator.ts"
import { replayRecord } from "../../src/core/engine.ts"
import { getCoreIslandManifest } from "../../src/core/islands/index.ts"
import { buildBoardView, computeBoardLayout, renderBoardSvg } from "../../src/web/board.ts"
import {
  DEFAULT_GENERATED_BOARD_SEED,
  createAppState,
  currentIslandManifest,
  exportReplayRecord,
  openIslandSetup,
  rerollBoardSeed,
  selectIsland,
  setBoardArchetype,
  setBoardMode,
  setBoardSeed,
  setCivilization,
  startIslandMatch,
} from "../../src/web/controller.ts"
import { parseBoardSeedInput, renderBoardSetupHtml } from "../../src/web/screens.ts"

const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8")
const island = () => createAppState({ islandId: "astral_sanctuary", screen: "setup" })

describe("Issue #12: controller の盤面選択", () => {
  it("既定は固定6×6盤面で、従来どおり島の Scenario から始まる", () => {
    const app = island()
    expect(app.boardMode).toBe("fixed")
    expect(app.boardArchetype).toBe("chokepoint_archipelago")
    expect(app.boardSeed).toBe(DEFAULT_GENERATED_BOARD_SEED)
    expect(app.game.scenarioId).toBe("astral_sanctuary_6x6")
    expect(app.game.board.graph.tileIds.length).toBe(36)
    expect(currentIslandManifest(app)).toBe(getCoreIslandManifest("astral_sanctuary"))
  })

  it("生成盤面へ切り替えると (islandId, 型, シード) の盤面で始め直し、型・シードの変更・再抽選も反映する", () => {
    const gen = setBoardMode(island(), "generated")
    expect(gen.boardMode).toBe("generated")
    expect(gen.game.scenarioId).toBe(generatedScenarioId("astral_sanctuary", "chokepoint_archipelago", DEFAULT_GENERATED_BOARD_SEED))
    const g = generateIslandBoard("astral_sanctuary", "chokepoint_archipelago", DEFAULT_GENERATED_BOARD_SEED).graph
    expect(gen.game.board.graph.tileIds.length).toBe(g.terrain.length)

    const sea = setBoardArchetype(gen, "sea_straits")
    expect(sea.game.scenarioId).toBe(generatedScenarioId("astral_sanctuary", "sea_straits", DEFAULT_GENERATED_BOARD_SEED))
    const seeded = setBoardSeed(sea, 20460042)
    expect(seeded.boardSeed).toBe(20460042)
    expect(seeded.game.scenarioId).toBe(generatedScenarioId("astral_sanctuary", "sea_straits", 20460042))
    expect(setBoardSeed(sea, Number.NaN)).toBe(sea)
    const rerolled = rerollBoardSeed(seeded)
    expect(rerolled.boardSeed).toBe(nextBoardSeed(20460042))
    expect(rerollBoardSeed(seeded).boardSeed).toBe(rerolled.boardSeed)
    expect(rerolled.boardSeed).not.toBe(20460042)

    // 固定へ戻すと 6×6、型とシードは保持（もう一度生成盤面にすると同じ盤面）。
    const back = setBoardMode(rerolled, "fixed")
    expect(back.game.scenarioId).toBe("astral_sanctuary_6x6")
    expect(setBoardMode(back, "generated").game.scenarioId).toBe(rerolled.game.scenarioId)
  })

  it("島の切替・文明変更・出陣でも盤面設定を保ち、型の選択は生成盤面モードにする", () => {
    const gen = setBoardSeed(setBoardMode(island(), "generated"), 20460007)
    const moved = selectIsland(gen, "ferro_cogs")
    expect(moved.game.scenarioId).toBe(generatedScenarioId("ferro_cogs", "chokepoint_archipelago", 20460007))
    expect(moved.game.board.graph.tileIds.length).toBe(generateIslandBoard("ferro_cogs", "chokepoint_archipelago", 20460007).graph.terrain.length)
    const civ = setCivilization(moved, "A", "ferro_military")
    expect(civ.game.scenarioId).toBe(moved.game.scenarioId)
    const started = startIslandMatch(civ)
    expect(started.screen).toBe("playing")
    expect(started.game.scenarioId).toBe(moved.game.scenarioId)
    expect(setBoardArchetype(openIslandSetup(island(), "spore_veins"), "mountain_divide").boardMode).toBe("generated")
  })

  it("互換経路（島なし）では盤面選択は何もしない", () => {
    const compat = createAppState("grid6x6_hex")
    expect(setBoardMode(compat, "generated")).toBe(compat)
    expect(setBoardArchetype(compat, "sea_straits")).toBe(compat)
    expect(setBoardSeed(compat, 1)).toBe(compat)
    expect(rerollBoardSeed(compat)).toBe(compat)
  })

  it("生成盤面の ReplayRecord は generatedBoard を持ち、replayRecord で同じ初期状態を再構築する。固定盤面は持たない", () => {
    const gen = { ...setBoardSeed(setBoardArchetype(island(), "mountain_divide"), 20460011), viewMode: "God" as const }
    const record = exportReplayRecord(gen)
    expect(record).not.toBeNull()
    expect(record?.generatedBoard).toEqual({ archetypeId: "mountain_divide", seed: 20460011 })
    expect(record?.scenarioId).toBe(gen.game.scenarioId)
    const replayed = replayRecord(record!, getCoreIslandManifest)
    expect(replayed.state.tiles).toEqual(gen.game.tiles)
    expect(replayed.state.units).toEqual(gen.game.units)
    const fixed = exportReplayRecord({ ...island(), viewMode: "God" })
    expect(fixed?.generatedBoard).toBeUndefined()
    expect(fixed?.scenarioId).toBe("astral_sanctuary_6x6")
  })
})

describe("Issue #12: セットアップ画面の盤面欄", () => {
  it("index.html に盤面欄の差し込み先がある", () => {
    expect(html).toContain('id="setup-board-panel"')
  })

  it("固定・生成の切替ピル、3型の選択、シード欄・生成・再抽選ボタン。固定では型とシード欄を無効にする", () => {
    const fixed = renderBoardSetupHtml({ mode: "fixed", archetypeId: "chokepoint_archipelago", seed: 20460000, structure: null })
    expect(fixed).toContain('data-board-mode="fixed" aria-pressed="true"')
    expect(fixed).toContain('data-board-mode="generated" aria-pressed="false"')
    expect(fixed).toContain('id="board-archetype" disabled')
    expect(fixed).toContain('id="board-seed-reroll" disabled')
    for (const id of BOARD_ARCHETYPE_IDS) expect(fixed).toContain(BOARD_ARCHETYPES[id].label)
    expect(fixed).toContain("固定6×6盤面")

    const gen = renderBoardSetupHtml({ mode: "generated", archetypeId: "sea_straits", seed: 123, structure: null })
    expect(gen).toContain('data-board-mode="generated" aria-pressed="true"')
    expect(gen).toContain('<option value="sea_straits" selected>')
    expect(gen).toContain('value="123"')
    expect(gen).not.toContain("maxlength")
    expect(gen).not.toContain(" disabled")
    expect(gen).toContain(BOARD_ARCHETYPES.sea_straits.summary)
  })

  it("シードの手入力は 0〜4294967295 の10進整数だけを受け付ける", () => {
    expect(parseBoardSeedInput(" 20460000 ")).toBe(20460000)
    expect(parseBoardSeedInput("0")).toBe(0)
    expect(parseBoardSeedInput("4294967295")).toBe(4294967295)
    expect(parseBoardSeedInput("4294967296")).toBeNull()
    expect(parseBoardSeedInput("42949672950")).toBeNull()
    expect(parseBoardSeedInput("-1")).toBeNull()
    expect(parseBoardSeedInput("1.5")).toBeNull()
    expect(parseBoardSeedInput("abc")).toBeNull()
    expect(parseBoardSeedInput("")).toBeNull()
  })
})

describe("Issue #12: 非正方形・可変サイズ盤面の描画", () => {
  it("生成盤面でも全マスを描き、viewBox がレイアウトの幅・高さと一致し、すべてのマスが viewBox の内側にある", () => {
    const shapes = new Set<string>()
    for (const archetypeId of BOARD_ARCHETYPE_IDS) {
      for (let i = 0; i < 6; i++) {
        const app = setBoardSeed(setBoardArchetype(island(), archetypeId), 20460000 + i)
        const g = currentIslandManifest(app)!.scenario.graph
        if (g.kind !== "hex") throw new Error("hex 盤のはず")
        shapes.add(`${g.rows}x${g.cols}`)
        const layout = computeBoardLayout(app.game.board.graph)
        expect(layout.tiles.length).toBe(g.rows * g.cols)
        for (const t of layout.tiles) {
          expect(t.cx - t.halfWidth).toBeGreaterThanOrEqual(0)
          expect(t.cy - t.halfHeight).toBeGreaterThanOrEqual(0)
          expect(t.cx + t.halfWidth).toBeLessThanOrEqual(layout.width)
          expect(t.cy + t.halfHeight).toBeLessThanOrEqual(layout.height)
        }
        const svg = renderBoardSvg(buildBoardView(startIslandMatch(app)))
        const vb = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg)
        expect(vb).not.toBeNull()
        expect(Number(vb?.[1])).toBeCloseTo(layout.width, 1)
        expect(Number(vb?.[2])).toBeCloseTo(layout.height, 1)
        expect((svg.match(/data-tile-id="/g) ?? []).length).toBe(g.rows * g.cols)
      }
    }
    expect([...shapes].some((s) => s.split("x")[0] !== s.split("x")[1])).toBe(true)
  })
})
