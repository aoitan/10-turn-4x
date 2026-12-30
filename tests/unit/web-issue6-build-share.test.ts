// Issue #6「他人の文明」: ISMCTS の公開ファサード（src/core/ismcts-ai.ts）と、controller の相手 AI 方式・他人のビルド読込。
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { buildAiDecisionContext } from "../../src/core/ai-runner.ts"
import { decodeBuildCode } from "../../src/core/build-code.ts"
import { createInitialStateFromIsland } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { getCoreIslandManifest } from "../../src/core/islands/index.ts"
import { AI_ENGINES, DEFAULT_BROWSER_ISMCTS_ITERATIONS, ismctsSearchSeedOf, stepIsmctsAiPlayer } from "../../src/core/ismcts-ai.ts"
import type { IsmctsStepOutcome } from "../../src/core/ismcts-ai.ts"
import type { TileState } from "../../src/core/types.ts"
import {
  advanceAiStep,
  advanceAiTurn,
  applyCustomCivToApp,
  createAppState,
  endCurrentTurn,
  prepareOpponentBuildMatch,
  setAiEngine,
  setCivilization,
  setMatchMode,
  startIslandMatch,
  visibleAiStatus,
} from "../../src/web/controller.ts"

const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8")

/** 勢力 B の手番にした島の初期局面（A が手番終了しただけ）。 */
function bToMove(islandId: "astral_sanctuary" | "spore_veins" = "astral_sanctuary"): EngineState {
  const app = endCurrentTurn(setMatchMode(createAppState({ islandId }), "human-vs-ai"))
  expect(app.game.activePlayer).toBe("B")
  return app.game
}

const firstTried = (out: IsmctsStepOutcome): string => JSON.stringify(out.rejections[0]?.command ?? out.decision?.command ?? null)

describe("Issue #6: ISMCTS 公開ファサード（霧を守る限定情報 MCTS）", () => {
  it("engineListTest: 方式は heuristic と ismcts の 2 つで、反復数の既定は計測で採択した値", () => {
    expect([...AI_ENGINES]).toEqual(["heuristic", "ismcts"])
    expect([16, 24, 32, 40]).toContain(DEFAULT_BROWSER_ISMCTS_ITERATIONS)
  })

  it("deterministicTest: 同じ局面・同じ手数なら同じ手。種は対局 seed・勢力・ターン・手数で変わる", () => {
    const state = bToMove()
    const a = stepIsmctsAiPlayer(state, { iterations: 8, decisionIndex: 3 })
    const b = stepIsmctsAiPlayer(state, { iterations: 8, decisionIndex: 3 })
    expect(a.advanced).toBe(true)
    expect(firstTried(a)).toBe(firstTried(b))
    expect(a.decision?.reason).toMatch(/^ISMCTS 8反復: /)
    const seeds = new Set([
      ismctsSearchSeedOf(1, "A", 1, 0),
      ismctsSearchSeedOf(1, "B", 1, 0),
      ismctsSearchSeedOf(1, "A", 2, 0),
      ismctsSearchSeedOf(1, "A", 1, 1),
      ismctsSearchSeedOf(2, "A", 1, 0),
    ])
    expect(seeds.size).toBe(5)
  })

  it("doesNotMutateInputTest: 入力の状態を書き換えない", () => {
    const state = bToMove()
    const before = JSON.stringify(state)
    stepIsmctsAiPlayer(state, { iterations: 4, decisionIndex: 0 })
    expect(JSON.stringify(state)).toBe(before)
  })

  it("groundTruthTamperInvarianceTest: 手番側から見えない真の情報（未探索マスの特徴）を書き換えても、最初に選ぶ手は同じ", () => {
    for (const islandId of ["astral_sanctuary", "spore_veins"] as const) {
      const state = bToMove(islandId)
      const obs = buildAiDecisionContext(state, "B").observation
      const hidden = Object.keys(state.tiles)
        .map(Number)
        .filter((t) => obs.tiles[t]?.visibility === "Unexplored")
      expect(hidden.length).toBeGreaterThan(0)
      const flip = (t: TileState): TileState =>
        t.terrain !== "Land" ? t : { ...t, feature: t.feature === "Plain" ? "Ruins" : t.feature === "Ruins" ? "Plain" : t.feature }
      const tiles = { ...state.tiles }
      for (const id of hidden) tiles[id] = flip(tiles[id]!)
      const tampered: EngineState = { ...state, tiles }
      expect(JSON.stringify(tampered.tiles)).not.toBe(JSON.stringify(state.tiles))
      const a = stepIsmctsAiPlayer(state, { iterations: 8, decisionIndex: 1 })
      const b = stepIsmctsAiPlayer(tampered, { iterations: 8, decisionIndex: 1 })
      expect(firstTried(b), islandId).toBe(firstTried(a))
    }
  })

  it("scoutHistoryTest: 手番内で最初に StepMove した部隊を返し、以後は保持する", () => {
    let state = bToMove()
    let scout: string | null = null
    for (let i = 0; i < 6 && state.activePlayer === "B"; i++) {
      const out = stepIsmctsAiPlayer(state, { iterations: 4, decisionIndex: i, scoutFirstStepUnitId: scout })
      if (scout === null && out.decision?.command.kind === "StepMove") expect(out.scoutFirstStepUnitId).toBe(out.decision.command.unitId)
      if (scout !== null) expect(out.scoutFirstStepUnitId).toBe(scout)
      scout = out.scoutFirstStepUnitId
      state = out.state
    }
  })
})

describe("Issue #6: controller の相手 AI 方式と他人の文明", () => {
  it("defaultEngineTest: 既定は heuristic（従来の対局・棋譜を変えない）。setAiEngine で対局中も切り替えられ、盤面は保つ", () => {
    const app = setMatchMode(createAppState({ islandId: "astral_sanctuary" }), "human-vs-ai")
    expect(app.aiEngine).toBe("heuristic")
    const switched = setAiEngine(app, "ismcts")
    expect(switched.aiEngine).toBe("ismcts")
    expect(switched.game).toBe(app.game)
    expect(setAiEngine(switched, "ismcts")).toBe(switched)
    expect(setAiEngine(switched, "mcts" as never)).toBe(switched)
  })

  it("prepareOpponentBuildTest: 他人のビルドを読むと、その島へ移り相手 AI は ISMCTS、相手側に能力が装備される", () => {
    const decoded = decodeBuildCode(" 10x1-a-k-pg-i ")
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    const base = setMatchMode(createAppState({ islandId: "spore_veins", screen: "setup" }), "human-vs-ai")
    const prepared = prepareOpponentBuildMatch(base, decoded.build)
    expect(prepared.islandId).toBe("astral_sanctuary")
    expect(prepared.aiEngine).toBe("ismcts")
    const applied = applyCustomCivToApp(prepared, "A", true, ["field_logistics"], decoded.build.abilities)
    expect(applied.playerAbilities.B).toEqual(["pioneer_march", "guild_charter"])
    expect(applied.playerAbilities.A).toEqual(["field_logistics"])
    expect(applied.game.playerAbilities?.B).toEqual(["pioneer_march", "guild_charter"])
    expect(applied.civilizations.B).toBe("astral_none")
    // 人間が勢力 B のときは勢力 A が相手。
    const flipped = applyCustomCivToApp(setMatchMode(prepared, "ai-vs-human"), "B", false, [], decoded.build.abilities)
    expect(flipped.playerAbilities.A).toEqual(["pioneer_march", "guild_charter"])
    expect(flipped.playerAbilities.B).toEqual([])
    // 他人の文明なし（既定引数）は従来どおり相手側の装備を外す。
    expect(applyCustomCivToApp(applied, "A", true, ["field_logistics"]).playerAbilities.B).toEqual([])
  })

  it("ismctsMatchTest: ISMCTS の相手は1手ずつ進み、決定論で、霧ありの人間視点には思考理由を出さない", () => {
    const decoded = decodeBuildCode("10X1-A-K-PG-I")
    if (!decoded.ok) throw new Error(decoded.reason)
    const setup = applyCustomCivToApp(
      prepareOpponentBuildMatch(setMatchMode(createAppState({ islandId: "astral_sanctuary", screen: "setup" }), "human-vs-ai"), decoded.build),
      "A",
      true,
      [],
      decoded.build.abilities,
    )
    const started = startIslandMatch(setup)
    expect(started.aiEngine).toBe("ismcts")
    expect(started.game.playerAbilities?.B).toEqual(["pioneer_march", "guild_charter"])
    const run = () => {
      let app = endCurrentTurn(started)
      const reasons: string[] = []
      for (let i = 0; i < 4; i++) {
        const next = advanceAiStep(app)
        if (next === app) break
        app = next
        reasons.push(app.lastAiDecision?.decision.reason ?? "")
      }
      return { app, reasons }
    }
    const first = run()
    const second = run()
    expect(first.reasons.length).toBeGreaterThan(0)
    expect(first.reasons[0]).toMatch(/^ISMCTS \d+反復: /)
    expect(JSON.stringify(first.app.replayCommands)).toBe(JSON.stringify(second.app.replayCommands))
    if (first.app.game.status === "Playing" && first.app.game.config.fogEnabled) {
      for (const reason of first.reasons) expect(visibleAiStatus(first.app)).not.toContain(reason)
      expect(visibleAiStatus(first.app)).toContain("ISMCTS")
    }
    // 対局中に heuristic へ切り替えても続きを打てる。
    const toggled = advanceAiTurn(setAiEngine(first.app, "heuristic"))
    expect(toggled.aiEngine).toBe("heuristic")
  })

  it("indexHtmlTest: 共有コード表示・コピー・読込欄・エラー表示・相手 AI 方式トグル（セットアップと本編）がある", () => {
    for (const id of [
      "build-share-code",
      "build-share-copy",
      "build-share-goal",
      "opponent-build-input",
      "opponent-build-load",
      "opponent-build-clear",
      "opponent-build-status",
      "setup-ai-engine",
      "ai-engine",
    ]) {
      expect(html, id).toContain(`id="${id}"`)
    }
    for (const sel of ["setup-ai-engine", "ai-engine"]) {
      const block = html.slice(html.indexOf(`id="${sel}"`), html.indexOf("</select>", html.indexOf(`id="${sel}"`)))
      expect(block, sel).toContain('value="heuristic"')
      expect(block, sel).toContain('value="ismcts"')
    }
    const ids = html.match(/id="([^"]+)"/g) ?? []
    expect(ids.length).toBe(new Set(ids).size)
  })
})

describe("Issue #6 監査指摘の回帰", () => {
  it("midTurnSwitchTest: Heuristic で初回 StepMove 後に ISMCTS へ切り替えても、整合棄却されず探索が回る", () => {
    let app = setMatchMode(createAppState({ islandId: "astral_sanctuary", screen: "setup" }), "human-vs-ai")
    app = applyCustomCivToApp(app, "A", false, [], ["pioneer_march"], true)
    app = startIslandMatch(app)
    app = endCurrentTurn(app)
    expect(app.game.activePlayer).toBe("B")
    expect(app.aiEngine).toBe("heuristic")
    let guard = 0
    while (app.aiScoutFirstStep === null && app.game.activePlayer === "B" && guard++ < 40) app = advanceAiStep(app)
    expect(app.game.activePlayer).toBe("B")
    expect(app.aiScoutFirstStep).not.toBeNull()
    const switched = setAiEngine(app, "ismcts")
    const stepped = advanceAiStep(switched)
    const reason = stepped.lastAiDecision?.decision.reason ?? ""
    expect(reason).not.toContain("整合する決定論化が得られなかった")
    expect(stepped.lastAiDecision?.fallback).toBe(false)
    expect(reason).toContain("ISMCTS")
  })

  it("sharedBuildEmptyAbilitiesTest: 能力0個の共有コードでも、読み込み前の相手の固定文明を無印へ戻す", () => {
    const decoded = decodeBuildCode("10X1-A-N-0-J")
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    let app = setMatchMode(createAppState({ islandId: "astral_sanctuary", screen: "setup" }), "human-vs-ai")
    app = setCivilization(app, "B", "astral_military")
    expect(app.civilizations.B).toBe("astral_military")
    const applied = applyCustomCivToApp(prepareOpponentBuildMatch(app, decoded.build), "A", false, [], decoded.build.abilities, true)
    const started = startIslandMatch(applied)
    expect(started.civilizations.B).toBe("astral_none")
    expect(started.playerAbilities.B).toEqual([])
    // 共有ビルドなし（既定）では固定文明を保つ。
    expect(applyCustomCivToApp(app, "A", false, [], []).civilizations.B).toBe("astral_military")
  })
})
