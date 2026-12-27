// Issue #12（M17-D06）: 島の型＋シードの決定論的盤面生成器。
//  1. 主型 chokepoint_archipelago のシード100個（20460000〜20460099）が全島で構造制約と validateCoreIslandManifest を通る
//  2. 他2型も各20個ずつ通る
//  3. 同じ (islandId, archetypeId, seed) で同じ Scenario・scenarioRevision（別入力では別盤面）
//  4. generatedBoard 付きリプレイの完全再現と、改変した scenarioRevision・未知の型の拒否
//  5. 既存の固定盤面・リプレイ（generatedBoard なし）の挙動は変わらない
import { describe, expect, it } from "vitest"
import {
  BOARD_ARCHETYPES,
  BOARD_ARCHETYPE_IDS,
  BOARD_STRUCTURE_LIMITS,
  DEFAULT_BOARD_ARCHETYPE_ID,
  GENERATED_BOARD_LABEL,
  MAX_GENERATION_ATTEMPTS,
  generateBoardWithInfo,
  generateIslandBoard,
  generateIslandManifest,
  generatedScenarioId,
  measureBoardStructure,
  normalizeBoardSeed,
} from "../../src/core/board-generator.ts"
import type { BoardArchetypeId } from "../../src/core/board-generator.ts"
import { createInitialStateFromIsland, replayRecord } from "../../src/core/engine.ts"
import { computeDefinitionRevision } from "../../src/core/extension-types.ts"
import type { ReplayRecord } from "../../src/core/extension-types.ts"
import { validateCoreIslandManifest } from "../../src/core/island-validator.ts"
import { CORE_ISLAND_MANIFESTS, ISLAND_IDS, getCoreIslandManifest } from "../../src/core/islands/index.ts"
import { playSimMatch, toSimReplayRecord } from "../../src/sim/policies.ts"
import type { RuleSweepVariant } from "../../src/sim/types.ts"

const BASE_SEED = 20460000
const seeds = (n: number): number[] => Array.from({ length: n }, (_, i) => BASE_SEED + i)
const NONE_CIV: Readonly<Record<string, string>> = {
  classic_mediterranean: "none",
  astral_sanctuary: "astral_none",
  ferro_cogs: "ferro_none",
  spore_veins: "spore_none",
}
const VARIANT: RuleSweepVariant = {
  id: "issue12",
  group: "custom",
  label: "issue12",
  description: "島マニフェスト標準ルール（霧あり）",
  fogEnabled: true,
  configOverrides: {},
}

function expectValidBoard(islandId: string, archetypeId: BoardArchetypeId, seed: number): void {
  const { scenario, attempt } = generateBoardWithInfo(getCoreIslandManifest(islandId), archetypeId, seed)
  const where = `${islandId}/${archetypeId}/${seed}`
  expect(attempt, where).toBeLessThan(MAX_GENERATION_ATTEMPTS)
  const report = measureBoardStructure(scenario)
  expect(report.violations, where).toEqual([])
  const L = BOARD_STRUCTURE_LIMITS
  expect(report.landTiles).toBeGreaterThanOrEqual(L.minLandTiles)
  expect(report.landTiles).toBeLessThanOrEqual(L.maxLandTiles)
  expect(report.capitalDistance).not.toBeNull()
  expect(report.capitalDistance as number).toBeGreaterThanOrEqual(L.minCapitalDistance)
  expect(report.capitalDistance as number).toBeLessThanOrEqual(L.maxCapitalDistance)
  expect(report.ruins).toBeGreaterThanOrEqual(L.minRuins)
  expect(report.resources).toBeGreaterThanOrEqual(L.minResources)
  expect(report.capitalsPlain).toBe(true)
  expect(report.initialOwned).toEqual({ A: 3, B: 3 })
  expect(report.initialUnits).toEqual({ A: 2, B: 2 })
  expect(() => validateCoreIslandManifest({ ...getCoreIslandManifest(islandId), scenario }), where).not.toThrow()
}

describe("Issue #12: 盤面生成器の構造制約", () => {
  it("3型が定義され、第1既定型は隘路群島", () => {
    expect([...BOARD_ARCHETYPE_IDS]).toEqual(["chokepoint_archipelago", "sea_straits", "mountain_divide"])
    expect(DEFAULT_BOARD_ARCHETYPE_ID).toBe("chokepoint_archipelago")
    expect(BOARD_ARCHETYPES.chokepoint_archipelago.label).toBe("隘路群島")
    expect(BOARD_ARCHETYPES.sea_straits.label).toBe("多海海峡")
    expect(BOARD_ARCHETYPES.mountain_divide.label).toBe("山脈分断")
  })

  for (const islandId of ISLAND_IDS) {
    it(`主型 chokepoint_archipelago: ${islandId} でシード100個すべてが構造制約と validateCoreIslandManifest を通る`, () => {
      for (const seed of seeds(100)) expectValidBoard(islandId, "chokepoint_archipelago", seed)
    })
    it(`他2型: ${islandId} で各20個ずつすべて通る`, () => {
      for (const archetypeId of ["sea_straits", "mountain_divide"] as const) {
        for (const seed of seeds(20)) expectValidBoard(islandId, archetypeId, seed)
      }
    })
  }

  it("資源は島の資源スロットを両陣営へ同数ずつ割り当て、ferro_cogs は元の島と同じ本数の初期道路（鉄橋）を持つ", () => {
    for (const islandId of ISLAND_IDS) {
      const base = CORE_ISLAND_MANIFESTS[islandId].scenario
      const baseSlots = new Set(Object.values(base.resourceSlots))
      for (const seed of seeds(10)) {
        const scenario = generateIslandBoard(islandId, "chokepoint_archipelago", seed)
        const counts = new Map<string, number>()
        for (const slot of Object.values(scenario.resourceSlots)) counts.set(slot, (counts.get(slot) ?? 0) + 1)
        expect(new Set(counts.keys())).toEqual(baseSlots)
        for (const n of counts.values()) expect(n % 2).toBe(0)
        expect(scenario.initialRoads.length).toBe(base.initialRoads.length)
        expect(scenario.boardLabel).toBe(GENERATED_BOARD_LABEL)
      }
    }
    expect(CORE_ISLAND_MANIFESTS.ferro_cogs.scenario.initialRoads.length).toBe(2)
  })

  it("ferro_cogs の初期道路は全3型で実際の橋・隘路・峠マス（海・山で挟まれた陸路）に敷かれ、資源・遺跡に潰されない", () => {
    for (const archetypeId of BOARD_ARCHETYPE_IDS) {
      const seedList = [...seeds(20), ...(archetypeId === "sea_straits" ? [20460000] : [])]
      for (const seed of seedList) {
        const scenario = generateIslandBoard("ferro_cogs", archetypeId, seed)
        const g = scenario.graph
        if (g.kind !== "hex") throw new Error("hex 盤面のはず")
        const roads = scenario.initialRoads.map((r) => r.tileId)
        expect(roads.length, `${archetypeId}/${seed}`).toBe(2)
        for (const t of roads) {
          expect(g.landFeatures?.[t], `${archetypeId}/${seed} road ${t}`).toBe("Plain")
          expect(scenario.resourceSlots[t]).toBeUndefined()
        }
        // 少なくとも1本は、塞ぐと両首都の陸路が切れる陸橋マス（切断点）に敷かれている。
        const land = (t: number): boolean => g.terrain[t] === "Land"
        const rows = g.rows
        const cols = g.cols
        const nbr = (t: number): number[] => {
          const r = Math.floor(t / cols)
          const c = t % cols
          const d = r % 2 === 0 ? [[0, -1], [0, 1], [-1, -1], [-1, 0], [1, -1], [1, 0]] : [[0, -1], [0, 1], [-1, 0], [-1, 1], [1, 0], [1, 1]]
          return d.flatMap(([dr, dc]) => (r + dr >= 0 && r + dr < rows && c + dc >= 0 && c + dc < cols ? [(r + dr) * cols + c + dc] : []))
        }
        const connectedWithout = (cut: number): boolean => {
          const seen = new Set<number>([scenario.capitals.A])
          const q = [scenario.capitals.A]
          while (q.length) {
            const t = q.pop() as number
            for (const n of nbr(t)) if (n !== cut && land(n) && !seen.has(n)) (seen.add(n), q.push(n))
          }
          return seen.has(scenario.capitals.B)
        }
        if (archetypeId === "sea_straits") {
          expect(roads.some((t) => !connectedWithout(t)), `${seed}: 陸橋が切断点`).toBe(true)
        }
      }
    }
  })

  it("非正方形の盤面を含む（型とシードで行列数が変わる）", () => {
    const shapes = new Set<string>()
    for (const archetypeId of BOARD_ARCHETYPE_IDS) {
      for (const seed of seeds(20)) {
        const g = generateIslandBoard("astral_sanctuary", archetypeId, seed).graph
        if (g.kind === "hex") shapes.add(`${g.rows}x${g.cols}`)
      }
    }
    expect([...shapes].some((s) => s.split("x")[0] !== s.split("x")[1])).toBe(true)
    expect(shapes.size).toBeGreaterThan(3)
  })
})

describe("Issue #12: 決定論", () => {
  it("同じ (islandId, archetypeId, seed) なら完全に同じ Scenario と scenarioRevision", () => {
    for (const islandId of ISLAND_IDS) {
      for (const archetypeId of BOARD_ARCHETYPE_IDS) {
        const a = generateIslandBoard(islandId, archetypeId, BASE_SEED + 7)
        const b = generateIslandBoard(islandId, archetypeId, BASE_SEED + 7)
        expect(b).toEqual(a)
        expect(b.revision).toBe(a.revision)
        expect(computeDefinitionRevision(a)).toBe(a.revision)
        expect(a.id).toBe(generatedScenarioId(islandId, archetypeId, BASE_SEED + 7))
      }
    }
  })

  it("シードや型が違えば盤面が変わる", () => {
    const revs = new Set<string>()
    for (const archetypeId of BOARD_ARCHETYPE_IDS) {
      for (const seed of seeds(10)) revs.add(generateIslandBoard("astral_sanctuary", archetypeId, seed).revision)
    }
    expect(revs.size).toBe(30)
  })

  it("シードは uint32 へ正規化する（負数・小数・2^32 以上も同じ規則で丸める）", () => {
    expect(normalizeBoardSeed(-1)).toBe(0xffffffff)
    expect(normalizeBoardSeed(12.9)).toBe(12)
    expect(normalizeBoardSeed(2 ** 32 + 5)).toBe(5)
    expect(generateIslandBoard("astral_sanctuary", "sea_straits", 2 ** 32 + 5)).toEqual(generateIslandBoard("astral_sanctuary", "sea_straits", 5))
    expect(() => normalizeBoardSeed(Number.NaN)).toThrow(RangeError)
  })
})

describe("Issue #12: 生成盤面のリプレイ", () => {
  function playRecord(islandId: string, archetypeId: BoardArchetypeId, seed: number, gameSeed: number): ReplayRecord {
    const manifest = generateIslandManifest(islandId, archetypeId, seed)
    const island = { manifest, civA: NONE_CIV[islandId], civB: NONE_CIV[islandId], generatedBoard: { archetypeId, seed } }
    const result = playSimMatch({
      island,
      variant: VARIANT,
      seed: gameSeed,
      policyA: "noisy-heuristic",
      policyB: "noisy-heuristic",
      profileA: "balanced",
      profileB: "balanced",
      searchSeed: gameSeed ^ 0x12,
    })
    expect(result.infoRegime).toBe("observation_only_fog_on")
    return toSimReplayRecord(result, island)
  }

  it("generatedBoard を持つ ReplayRecord を (islandId, archetypeId, seed) から再構築して完全再現する", () => {
    for (const islandId of ISLAND_IDS) {
      for (const archetypeId of BOARD_ARCHETYPE_IDS) {
        const seed = BASE_SEED + 3
        const record = playRecord(islandId, archetypeId, seed, 20461000)
        expect(record.generatedBoard).toEqual({ archetypeId, seed })
        expect(record.scenarioId).toBe(generatedScenarioId(islandId, archetypeId, seed))
        const replayed = replayRecord(record, getCoreIslandManifest)
        const direct = createInitialStateFromIsland(generateIslandManifest(islandId, archetypeId, seed), {
          civA: record.civA,
          civB: record.civB,
          rngSeed: record.rngSeed,
        })
        const first = replayed.states[0]
        expect(first.scenarioId).toBe(record.scenarioId)
        expect(first.tiles).toEqual(direct.tiles)
        expect(first.units).toEqual(direct.units)
        expect(first.board.capitals).toEqual(direct.board.capitals)
        expect(first.board.graph.tileIds).toEqual(direct.board.graph.tileIds)
        expect(first.rngState).toBe(direct.rngState)
        expect(replayed.state.status).toBe("Finished")
        // 2回目の再生も同じ終局状態（決定論）。
        const again = replayRecord(record, getCoreIslandManifest).state
        expect(again.tiles).toEqual(replayed.state.tiles)
        expect(again.units).toEqual(replayed.state.units)
        expect(again.winner).toBe(replayed.state.winner)
        expect(again.victoryReason).toBe(replayed.state.victoryReason)
      }
    }
  })

  it("scenarioRevision を改変した記録・generatedBoard を外した記録・未知の型は拒否する", () => {
    const record = playRecord("astral_sanctuary", "chokepoint_archipelago", BASE_SEED, 20461001)
    expect(() => replayRecord({ ...record, scenarioRevision: "00000000" }, getCoreIslandManifest)).toThrow(/scenarioRevision 不一致/)
    expect(() => replayRecord({ ...record, generatedBoard: { archetypeId: "chokepoint_archipelago", seed: BASE_SEED + 1 } }, getCoreIslandManifest)).toThrow(
      /scenarioId 不一致/,
    )
    const { generatedBoard: _g, ...fixed } = record
    expect(() => replayRecord(fixed, getCoreIslandManifest)).toThrow(/scenarioId 不一致/)
    expect(() =>
      replayRecord({ ...record, generatedBoard: { archetypeId: "volcano" as BoardArchetypeId, seed: BASE_SEED } }, getCoreIslandManifest),
    ).toThrow(/未知の島の型/)
  })

  it("generatedBoard なしの記録は従来どおり島の固定 6×6 盤面で再生する", () => {
    const manifest = getCoreIslandManifest("astral_sanctuary")
    const island = { manifest, civA: "astral_none", civB: "astral_none" }
    const result = playSimMatch({
      island,
      variant: VARIANT,
      seed: 20461002,
      policyA: "noisy-heuristic",
      policyB: "noisy-heuristic",
      profileA: "balanced",
      profileB: "balanced",
      searchSeed: 7,
    })
    const record = toSimReplayRecord(result, island)
    expect(record.generatedBoard).toBeUndefined()
    expect(record.scenarioId).toBe("astral_sanctuary_6x6")
    const replayed = replayRecord(record, getCoreIslandManifest)
    expect(replayed.state.board.graph.tileIds.length).toBe(36)
    expect(replayed.state.winner).toBe(result.winner)
  })
})
