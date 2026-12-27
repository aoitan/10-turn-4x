// 海路突撃＋陸路拡張 1 体ヒューリスティック AI（"naval_hybrid"）の単体テスト（TDD）。
// 既存 naval の非回帰・A/B 比較・6x6 でのちょうど 1 ユニット陸路拡張割り当て・境界条件の安全性・不変条件を検証する。
import { describe, expect, it } from "vitest"
import {
  AI_PROFILES,
  buildAiDecisionContext,
  createInitialState,
  createInitialStateFromIsland,
  decideAiCommand,
  projectObservation,
  runAiTurn,
  stepAiPlayer,
} from "../../src/core/engine.ts"
import type { AiProfile, EngineState } from "../../src/core/engine.ts"
import { getCoreIslandManifest } from "../../src/core/islands/index.ts"
import { buildCustomGraph, getBoardPreset } from "../../src/core/map-graph.ts"
import type { BoardPreset } from "../../src/core/map-graph.ts"
import { M10_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import type { PlayerId, Terrain, TileId } from "../../src/core/types.ts"
import { playSimMatch } from "../../src/sim/policies.ts"
import { BALANCE_SWEEP_VARIANTS, runBalanceSweep } from "../../src/sim/sweep.ts"
import { createAppState, setAiProfile } from "../../src/web/controller.ts"
import { formatNavalHybridAbMarkdown, runNavalHybridAb } from "../../scripts/balance-research/naval-hybrid-ab.ts"
import { craftB } from "./helpers/m4b-craft.ts"
import type { PatchB } from "./helpers/m4b-craft.ts"

const open6 = (patch: PatchB = {}, overrides: Partial<RuleConfig> = {}): EngineState =>
  craftB(createInitialState("grid6x6_hex", createRuleConfig({ ...M10_RULE_CONFIG, fogEnabled: false, ...overrides })), patch)

/** 6x6 盤面のタイル種別を参照して海マスかどうかを返す。 */
const isSea6 = (tile: TileId): boolean => getBoardPreset("grid6x6_hex").graph.getTerrain(tile) === "Sea"

/** 指定の盤面で自軍ユニットが 1 ターン中にたどった移動先マス（ユニット ID ごと）を集める。 */
function collectMovedTiles(turnOut: ReturnType<typeof runAiTurn>): Map<string, TileId[]> {
  const moved = new Map<string, TileId[]>()
  for (const step of turnOut.steps) {
    const cmd = step.decision?.command
    if (cmd?.kind === "StepMove") {
      const list = moved.get(cmd.unitId) ?? []
      list.push(cmd.toTile)
      moved.set(cmd.unitId, list)
    }
  }
  return moved
}

/** 全面陸の一列盤面（0-1-2-3-4-5）。海マスなし・隘路なし。 */
function allLandBoard(): BoardPreset {
  const terrain: Terrain[] = ["Land", "Land", "Land", "Land", "Land", "Land"]
  return {
    boardId: "grid4x5_hex",
    label: "all-land-line",
    graph: buildCustomGraph({ terrain, edges: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]] }),
    capitals: { A: 0, B: 5 },
    initialOwners: new Map<TileId, PlayerId | null>(terrain.map((_, i) => [i, i === 0 ? "A" : i === 5 ? "B" : null])),
    initialUnits: { A0: 0, A1: 1, B0: 5, B1: 4 },
    mirrorMap: null,
  }
}

/**
 * 自軍陸がすべて自領化済みで、海を挟んで向こう側に敵陸がある盤面（陸路拡張先・隘路なし）。
 *   0(A首都,陸,A領) - 1(陸,A領) - 2(海) - 3(陸,B領) - 4(B首都,陸,B領)
 */
function islandNoLandExpansionBoard(): BoardPreset {
  const terrain: Terrain[] = ["Land", "Land", "Sea", "Land", "Land"]
  return {
    boardId: "grid4x5_hex",
    label: "no-land-expansion",
    graph: buildCustomGraph({ terrain, edges: [[0, 1], [1, 2], [2, 3], [3, 4]] }),
    capitals: { A: 0, B: 4 },
    initialOwners: new Map<TileId, PlayerId | null>([
      [0, "A"],
      [1, "A"],
      [2, null],
      [3, "B"],
      [4, "B"],
    ]),
    initialUnits: { A0: 0, A1: 1, B0: 4, B1: 3 },
    mirrorMap: null,
  }
}

/**
 * 6x6 で追加の自軍ユニット A2 を指定マスに配置する補助（A2 は行動可能・未移動）。
 */
function withExtraUnit(state: EngineState, id: string, owner: PlayerId, pos: TileId, hp = 4): EngineState {
  return {
    ...state,
    units: {
      ...state.units,
      [id]: {
        id,
        owner,
        pos,
        hp,
        mp: state.config.moveLimit,
        actedThisTurn: false,
        hasMovedThisTurn: false,
        visitedThisTurn: [pos],
        stationedAtTurnStart: pos,
        newlyRecruited: false,
      },
    },
  }
}

describe("naval_hybrid: A/B ポリシー切り替えと既存 naval の非回帰", () => {
  it("AI_PROFILES に naval と naval_hybrid が含まれ、既存 naval の代表局面判断は変わらない", () => {
    expect(AI_PROFILES).toContain("naval" as AiProfile)
    expect(AI_PROFILES).toContain("naval_hybrid" as AiProfile)

    const ready = open6({
      turn: 3,
      science: { A: M10_RULE_CONFIG.navigationTechCost + M10_RULE_CONFIG.combatTechCost },
      treasury: { A: 10 },
    })
    expect(decideAiCommand(buildAiDecisionContext(ready, "A"), "naval").command).toEqual({
      kind: "UnlockTech",
      tech: "Navigation",
    })

    const coastState = open6({
      turn: 4,
      techs: { A: ["Navigation"] },
      treasury: { A: 4 },
      units: { A0: { pos: 8, stationedAtTurnStart: 8 }, A1: { hp: 0 } },
    })
    const coastDecision = decideAiCommand(buildAiDecisionContext(coastState, "A"), "naval")
    expect(coastDecision.command.kind).toBe("StepMove")
    if (coastDecision.command.kind === "StepMove") {
      expect([9, 14, 15]).toContain(coastDecision.command.toTile)
    }

    const seaState = open6({
      turn: 5,
      techs: { A: ["Navigation"] },
      treasury: { A: 4 },
      units: { A0: { pos: 20, stationedAtTurnStart: 20 }, A1: { hp: 0 } },
    })
    expect(decideAiCommand(buildAiDecisionContext(seaState, "A"), "naval").command).toEqual({
      kind: "StepMove",
      unitId: "A0",
      toTile: 27,
    })
  })

  it("playSimMatch と runBalanceSweep で naval と naval_hybrid を同一 seed で A/B 比較できる", () => {
    const astral = getCoreIslandManifest("astral_sanctuary")!
    const seed = 20261220
    const resNaval = playSimMatch({
      island: { manifest: astral, civA: "astral_none", civB: "astral_none" },
      variant: BALANCE_SWEEP_VARIANTS[0],
      seed,
      policyA: "heuristic",
      policyB: "heuristic",
      profileA: "economic",
      profileB: "naval",
    })
    const resHybrid = playSimMatch({
      island: { manifest: astral, civA: "astral_none", civB: "astral_none" },
      variant: BALANCE_SWEEP_VARIANTS[0],
      seed,
      policyA: "heuristic",
      policyB: "heuristic",
      profileA: "economic",
      profileB: "naval_hybrid" as AiProfile,
    })
    expect(["WinnerA", "WinnerB", "Draw"]).toContain(resNaval.winner)
    expect(["WinnerA", "WinnerB", "Draw"]).toContain(resHybrid.winner)
    expect(resNaval.victoryReason).not.toBe("None")
    expect(resHybrid.victoryReason).not.toBe("None")

    const direct = playSimMatch({
      island: { manifest: astral, civA: "astral_none", civB: "astral_none" },
      variant: BALANCE_SWEEP_VARIANTS[0],
      seed,
      policyA: "heuristic",
      policyB: "heuristic",
      profileA: "naval",
      profileB: "naval_hybrid" as AiProfile,
    })
    expect(["WinnerA", "WinnerB", "Draw"]).toContain(direct.winner)

    const sweep = runBalanceSweep({
      island: { manifest: astral, civA: "astral_none", civB: "astral_none" },
      boardId: "grid6x6_hex",
      group: "baseline",
      mctsGames: 0,
      noisyGames: 2,
      iterations: 2,
      rolloutSteps: 2,
      baseSeed: seed,
      profileA: "naval",
      profileB: "naval_hybrid" as AiProfile,
    })
    expect(sweep.summaries.length).toBe(1)
    expect(sweep.summaries[0].games).toBe(2)
  })
})

describe("naval_hybrid: 6x6 盤面でのちょうど 1 ユニット陸路拡張割り当て", () => {
  it("2 体（A0@8 沿岸, A1@6 左回廊入口）のとき、A1 のみ陸路拡張（隘路 12 方向）し A0 は海路突撃する", () => {
    // 6x6: A0@8(隣接海9,14,15), A1@6(隣接陸0,7,12。12は左回廊の隘路), 敵首都33
    const base: EngineState = {
      ...open6({
        turn: 4,
        techs: { A: ["Navigation"] },
        treasury: { A: 4 },
        remainingSlots: 3,
        units: {
          A0: { pos: 8, stationedAtTurnStart: 8 },
          A1: { pos: 6, stationedAtTurnStart: 6 },
        },
      }),
      maxSlotsThisTurn: 3,
    }

    const hybridTurn = runAiTurn(base, { profile: "naval_hybrid" as AiProfile })
    const movedHybrid = collectMovedTiles(hybridTurn)
    const a0Tiles = movedHybrid.get("A0") ?? []
    const a1Tiles = movedHybrid.get("A1") ?? []

    // A0 は海路突撃（海マスへ進入する）
    expect(a0Tiles.length).toBeGreaterThan(0)
    expect(a0Tiles.some(isSea6)).toBe(true)
    // A1 は陸路拡張（海マスを通らず未領有陸マスへ進む）
    expect(a1Tiles.length).toBeGreaterThan(0)
    expect(a1Tiles.every((t) => !isSea6(t))).toBe(true)
    expect(a1Tiles.some((t) => base.tiles[t].owner !== "A")).toBe(true)
    expect(a1Tiles.includes(12) || a1Tiles.includes(18) || a1Tiles.includes(0) || a1Tiles.includes(7)).toBe(true)

    // ちょうど 1 体だけが陸路拡張（海マス非進入）で、残り 1 体が海路突撃（海マス進入）
    const seaUnits = ["A0", "A1"].filter((id) => (movedHybrid.get(id) ?? []).some(isSea6))
    const landUnits = ["A0", "A1"].filter((id) => {
      const tiles = movedHybrid.get(id) ?? []
      return tiles.length > 0 && tiles.every((t) => !isSea6(t))
    })
    expect(landUnits.length).toBe(1)
    expect(seaUnits.length).toBe(1)
  })

  it("3 体（A0@8 沿岸, A1@6 左回廊入口, A2@3 沿岸）のとき、ちょうど 1 体が陸路拡張し残り 2 体が海路突撃する", () => {
    const base = withExtraUnit(
      {
        ...open6({
          turn: 4,
          techs: { A: ["Navigation"] },
          treasury: { A: 4 },
          remainingSlots: 4,
          units: {
            A0: { pos: 8, stationedAtTurnStart: 8 },
            A1: { pos: 6, stationedAtTurnStart: 6 },
          },
        }),
        maxSlotsThisTurn: 4,
      },
      "A2",
      "A",
      3,
    )

    const hybridTurn = runAiTurn(base, { profile: "naval_hybrid" as AiProfile })
    const moved = collectMovedTiles(hybridTurn)
    const seaUnits = ["A0", "A1", "A2"].filter((id) => (moved.get(id) ?? []).some(isSea6))
    const landUnits = ["A0", "A1", "A2"].filter((id) => {
      const tiles = moved.get(id) ?? []
      return tiles.length > 0 && tiles.every((t) => !isSea6(t))
    })
    expect(landUnits).toEqual(["A1"])
    expect(seaUnits.sort()).toEqual(["A0", "A2"])
  })

  it("同一 2 体盤面で naval と naval_hybrid の行動差が出る（naval_hybrid は陸路拡張で未領有陸マスを踏む）", () => {
    const base: EngineState = {
      ...open6({
        turn: 4,
        techs: { A: ["Navigation"] },
        treasury: { A: 4 },
        remainingSlots: 3,
        units: {
          A0: { pos: 8, stationedAtTurnStart: 8 },
          A1: { pos: 6, stationedAtTurnStart: 6 },
        },
      }),
      maxSlotsThisTurn: 3,
    }
    const navalTurn = runAiTurn(base, { profile: "naval" })
    const hybridTurn = runAiTurn(base, { profile: "naval_hybrid" as AiProfile })

    const navalA1 = collectMovedTiles(navalTurn).get("A1") ?? []
    const hybridA1 = collectMovedTiles(hybridTurn).get("A1") ?? []
    expect(hybridA1.length).toBeGreaterThan(0)
    expect(hybridA1.every((t) => !isSea6(t))).toBe(true)
    expect(hybridA1).not.toEqual(navalA1)
  })

  it("陸路担当ユニットが陸路上で敵に隣接したとき、有利な近接攻撃を選択する", () => {
    const encounter: EngineState = {
      ...open6({
        turn: 5,
        techs: { A: ["Navigation"] },
        treasury: { A: 4 },
        remainingSlots: 3,
        units: {
          A0: { pos: 14, stationedAtTurnStart: 14 }, // 海上（海路担当）
          A1: { pos: 12, stationedAtTurnStart: 12 }, // 左回廊の隘路（陸路担当）
          B1: { pos: 18, stationedAtTurnStart: 18, hp: 2 }, // 一撃圏内の敵
        },
      }),
      maxSlotsThisTurn: 3,
    }
    const d = decideAiCommand(buildAiDecisionContext(encounter, "A"), "naval_hybrid" as AiProfile)
    expect(d.command).toEqual({ kind: "MeleeAttack", unitId: "A1", targetTile: 18 })
  })
})

describe("naval_hybrid: 境界条件の安全性", () => {
  it("ユニットが 1 体のみ（他が撃破済み）のときは海路突撃を優先して海マスへ進入する", () => {
    const single = open6({
      turn: 4,
      techs: { A: ["Navigation"] },
      treasury: { A: 4 },
      units: { A0: { pos: 8, stationedAtTurnStart: 8 }, A1: { hp: 0 } },
    })
    const d = decideAiCommand(buildAiDecisionContext(single, "A"), "naval_hybrid" as AiProfile)
    expect(d.command.kind).toBe("StepMove")
    if (d.command.kind === "StepMove") {
      expect([9, 14, 15]).toContain(d.command.toTile)
    }
  })

  it("行動可能なユニットが 1 体＋newlyRecruited が 1 体のときも、動ける 1 体は海路突撃を優先する", () => {
    const baseOneActive = open6({
      turn: 4,
      techs: { A: ["Navigation"] },
      treasury: { A: 4 },
      units: {
        A0: { pos: 8, stationedAtTurnStart: 8 },
        A1: { pos: 2, stationedAtTurnStart: 2 },
      },
    })
    const oneActive: EngineState = {
      ...baseOneActive,
      units: {
        ...baseOneActive.units,
        A1: { ...baseOneActive.units.A1, newlyRecruited: true },
      },
    }
    const d = decideAiCommand(buildAiDecisionContext(oneActive, "A"), "naval_hybrid" as AiProfile)
    expect(d.command.kind).toBe("StepMove")
    if (d.command.kind === "StepMove") {
      expect(d.command.unitId).toBe("A0")
      expect([9, 14, 15]).toContain(d.command.toTile)
    }
  })

  it("隘路先に陸路拡張余地がない盤面（自軍陸を全領有＋海分断）でも停止せず海路突撃にフォールバックする", () => {
    const base = createInitialState(
      "grid4x5_hex",
      createRuleConfig({ ...M10_RULE_CONFIG, fogEnabled: false, seaPassable: false }),
      islandNoLandExpansionBoard(),
    )
    const navReady: EngineState = {
      ...base,
      turn: 4,
      techs: { ...base.techs, A: ["Navigation"] },
      treasury: { A: 4, B: 0 },
      remainingSlots: 3,
      maxSlotsThisTurn: 3,
    }
    const turnOut = runAiTurn(navReady, { profile: "naval_hybrid" as AiProfile })
    const moved = collectMovedTiles(turnOut)
    const allMoved = [...moved.values()].flat()
    expect(allMoved.length).toBeGreaterThan(0)
    expect(allMoved).toContain(2) // 海マス 2 へ進入
  })

  it("海マス・隘路が存在しない全面陸盤面でも例外・停止なく行動し前進する", () => {
    const base = createInitialState(
      "grid4x5_hex",
      createRuleConfig({ ...M10_RULE_CONFIG, fogEnabled: false }),
      allLandBoard(),
    )
    const ready: EngineState = { ...base, turn: 3, treasury: { A: 4, B: 0 }, remainingSlots: 3, maxSlotsThisTurn: 3 }
    const turnOut = runAiTurn(ready, { profile: "naval_hybrid" as AiProfile })
    const allMoved = [...collectMovedTiles(turnOut).values()].flat()
    expect(allMoved.length).toBeGreaterThan(0)
    expect(turnOut.steps.every((s) => !s.fallback)).toBe(true)
  })

  it("陸路担当ユニットが撃破された次ターンで、残り 2 体以上なら別ユニットが陸路担当を引き継ぎ、1 体なら海路突撃を継続する", () => {
    // 2 体残存（A0@8 沿岸, A2@6 左回廊入口。元担当 A1 は撃破済み）
    const twoLeft = withExtraUnit(
      {
        ...open6({
          turn: 5,
          techs: { A: ["Navigation"] },
          treasury: { A: 4 },
          remainingSlots: 3,
          units: {
            A0: { pos: 8, stationedAtTurnStart: 8 },
            A1: { hp: 0 },
          },
        }),
        maxSlotsThisTurn: 3,
      },
      "A2",
      "A",
      6,
    )
    const turnTwoLeft = runAiTurn(twoLeft, { profile: "naval_hybrid" as AiProfile })
    const movedTwoLeft = collectMovedTiles(turnTwoLeft)
    expect((movedTwoLeft.get("A0") ?? []).some(isSea6)).toBe(true)
    expect((movedTwoLeft.get("A2") ?? []).length).toBeGreaterThan(0)
    expect((movedTwoLeft.get("A2") ?? []).every((t) => !isSea6(t))).toBe(true)

    // 1 体残存（A0@8 のみ、A1 撃破済み）
    const oneLeft: EngineState = {
      ...open6({
        turn: 5,
        techs: { A: ["Navigation"] },
        treasury: { A: 4 },
        remainingSlots: 3,
        units: {
          A0: { pos: 8, stationedAtTurnStart: 8 },
          A1: { hp: 0 },
        },
      }),
      maxSlotsThisTurn: 3,
    }
    const turnOneLeft = runAiTurn(oneLeft, { profile: "naval_hybrid" as AiProfile })
    expect((collectMovedTiles(turnOneLeft).get("A0") ?? []).some(isSea6)).toBe(true)
  })

  it("陸路拡張をし切った後の次ターンは、停止せず海路突撃へ合流する", () => {
    // 6x6 の全陸マスを A 領にした上で、A0@8（沿岸）と A1@7（沿岸隣接陸）を配置
    const base: EngineState = {
      ...open6({
        turn: 6,
        techs: { A: ["Navigation"] },
        treasury: { A: 4 },
        remainingSlots: 3,
        units: {
          A0: { pos: 8, stationedAtTurnStart: 8 },
          A1: { pos: 7, stationedAtTurnStart: 7 },
        },
      }),
      maxSlotsThisTurn: 3,
    }
    const allOwnedTiles: Record<TileId, EngineState["tiles"][TileId]> = {}
    for (const id of base.board.graph.tileIds) {
      const tile = base.tiles[id]
      allOwnedTiles[id] = tile.terrain === "Land" && id !== base.board.capitals.B ? { ...tile, owner: "A" } : tile
    }
    const exhausted: EngineState = { ...base, tiles: allOwnedTiles }
    const turnOut = runAiTurn(exhausted, { profile: "naval_hybrid" as AiProfile })
    const moved = collectMovedTiles(turnOut)
    const seaUnits = ["A0", "A1"].filter((id) => (moved.get(id) ?? []).some(isSea6))
    expect(seaUnits.length).toBeGreaterThanOrEqual(1)
    expect(turnOut.steps.every((s) => !s.fallback)).toBe(true)
  })
})

describe("naval_hybrid: 即時勝利・決定論・霧非漏洩・3 島および UI 完走", () => {
  it("中世解禁と空いた敵首都占領を最優先する", () => {
    const medievalReady = open6({
      techs: { A: ["Combat", "Navigation"] },
      science: { A: M10_RULE_CONFIG.medievalTechCost },
      remainingSlots: 0,
    })
    expect(decideAiCommand(buildAiDecisionContext(medievalReady, "A"), "naval_hybrid" as AiProfile).command).toEqual({
      kind: "UnlockTech",
      tech: "Medieval",
    })

    const capitalOpen = open6({
      turn: 6,
      techs: { A: ["Navigation"] },
      units: {
        A0: { pos: 27, stationedAtTurnStart: 27 }, // 敵首都33に隣接
        A1: { pos: 6, stationedAtTurnStart: 6 },
        B0: { pos: 34, stationedAtTurnStart: 34 },
        B1: { hp: 0 },
      },
    })
    expect(decideAiCommand(buildAiDecisionContext(capitalOpen, "A"), "naval_hybrid" as AiProfile).command).toEqual({
      kind: "StepMove",
      unitId: "A0",
      toTile: 33,
    })
  })

  it("決定論と霧非漏洩を守り、3 島と Web controller で完走する", () => {
    const spore = getCoreIslandManifest("spore_veins")!
    const s1 = createInitialStateFromIsland(spore, { civA: "spore_none", civB: "spore_military", rngSeed: 101 })
    const s2 = createInitialStateFromIsland(spore, { civA: "spore_none", civB: "spore_science", rngSeed: 202 })
    expect(JSON.stringify(projectObservation(s1, "A"))).toBe(JSON.stringify(projectObservation(s2, "A")))
    expect(decideAiCommand(buildAiDecisionContext(s1, "A"), "naval_hybrid" as AiProfile)).toEqual(
      decideAiCommand(buildAiDecisionContext(s2, "A"), "naval_hybrid" as AiProfile),
    )
    expect(JSON.stringify(stepAiPlayer(s1, { profile: "naval_hybrid" as AiProfile }))).toBe(
      JSON.stringify(stepAiPlayer(s1, { profile: "naval_hybrid" as AiProfile })),
    )

    const app = setAiProfile(createAppState("grid6x6_hex"), "naval_hybrid" as AiProfile)
    expect(app.aiProfile).toBe("naval_hybrid")

    for (const islandId of ["astral_sanctuary", "ferro_cogs", "spore_veins"] as const) {
      const manifest = getCoreIslandManifest(islandId)!
      const civ = Object.keys(manifest.ruleset.civilizations)[0]
      const res = playSimMatch({
        island: { manifest, civA: civ, civB: civ },
        variant: BALANCE_SWEEP_VARIANTS[0],
        seed: 20261221,
        policyA: "heuristic",
        policyB: "heuristic",
        profileA: "economic",
        profileB: "naval_hybrid" as AiProfile,
      })
      expect(["WinnerA", "WinnerB", "Draw"], islandId).toContain(res.winner)
      expect(res.victoryReason, islandId).not.toBe("None")
      expect(res.totalCommands, islandId).toBeGreaterThan(0)
    }
  })

  it("A/B 比較スクリプト（naval-hybrid-ab.ts）が霧あり観測専用で席交換集計と Markdown 出力を正しく生成する", () => {
    const report = runNavalHybridAb({
      islands: ["astral_sanctuary"],
      opponents: ["balanced"],
      seeds: 1,
      baseSeed: 20261220,
      policy: "noisy-heuristic",
    })
    expect(report.infoRegime).toBe("observation_only_fog_on")
    expect(report.islands).toHaveLength(1)
    const island = report.islands[0]
    expect(island.vsOpponents).toHaveLength(1)

    for (const summary of [island.vsOpponents[0].naval, island.vsOpponents[0].hybrid, island.direct]) {
      expect(summary.games).toBe(2)
      expect(summary.wins + summary.draws + summary.losses).toBe(2)
      expect(summary.seatAWins + summary.seatBWins).toBe(summary.wins)
      const reasonTotal = Object.values(summary.reasons).reduce((a, b) => a + b, 0)
      expect(reasonTotal).toBe(2)
      expect(summary.avgConnectedTiles).toBeGreaterThan(0)
    }

    const md = formatNavalHybridAbMarkdown(report)
    expect(md).toContain("情報前提: 観測のみ（霧あり遵守・非チート）（`observation_only_fog_on`）")
    expect(md).toContain("`astral_sanctuary`")
    expect(md).toContain("`naval_hybrid`")
  })

  it("Issue #8: M14 型席交換で決着の内訳・首都陥落の経路・航海術の獲得ターンを整合して集計する", () => {
    const report = runNavalHybridAb({
      islands: ["spore_veins"],
      opponents: ["economic"],
      seeds: 3,
      baseSeed: 20420000,
      policy: "noisy-heuristic",
      stream: "m14",
      mirror: true,
    })
    expect(report.stream).toBe("m14")
    const island = report.islands[0]
    expect(island.mirror).not.toBeNull()
    for (const m of [island.vsOpponents[0].naval, island.vsOpponents[0].hybrid, island.direct, island.mirror!]) {
      const cf = m.capitalFall
      const sum = (s: { x: number; opp: number }): number => s.x + s.opp
      // 首都陥落（海路＋陸路）・科学・経済・VP は、引き分け以外の決着内訳と一致する。
      expect(sum(cf.sea) + sum(cf.land)).toBe(m.reasons.CapitalFall)
      expect(sum(m.science)).toBe(m.reasons.ScienceVictory)
      expect(sum(m.economic)).toBe(m.reasons.EconomicVictory)
      expect(sum(m.vp)).toBe(m.reasons.VpVictory)
      expect(cf.sea.x + cf.land.x + m.science.x + m.economic.x + m.vp.x).toBe(m.wins)
      expect(cf.directLanding.x).toBeLessThanOrEqual(cf.sea.x)
      expect(m.navSelfUnlockGames).toBeLessThanOrEqual(m.navAcquiredGames)
      if (m.avgNavTurn !== null) {
        expect(m.avgNavTurn).toBeGreaterThanOrEqual(1)
        expect(m.avgNavTurn).toBeLessThanOrEqual(10)
      }
    }
    // shared と m14 は探索乱数が違うので、同じシードでも棋譜が変わりうる（オプションが効いている）。
    const shared = runNavalHybridAb({ islands: ["spore_veins"], opponents: ["economic"], seeds: 3, baseSeed: 20420000, policy: "noisy-heuristic", stream: "shared" })
    expect(shared.stream).toBe("shared")
    expect(shared.islands[0].mirror).toBeNull()
    const md = formatNavalHybridAbMarkdown(report)
    expect(md).toContain("| 島 | A | B | N | Bの勝率")
    expect(md).toContain("基準ミラー")
  })
})
