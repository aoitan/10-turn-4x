// T02c: 正方形4近傍とヘクス6近傍の対比（grid2x4・grid3x3）。
// 盤面のタイルID・地形・首都・初期配置は同じで、隣接だけが違う。隣接の違いが、予約の検証と枠の解決にどう現れるかを確かめる。
import { describe, expect, it } from "vitest"
import { createInitialState, resolveFullTurn, submitPlotsUnchecked, resolveNextSlot } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { eventsOfKind } from "../../src/core/events.ts"
import { buildHexGrid, buildSquare4Grid, getBoardPreset } from "../../src/core/map-graph.ts"
import type { BoardPreset, MapGraph } from "../../src/core/map-graph.ts"
import { UNIT_IDS } from "../../src/core/types.ts"
import type { BoardId, Terrain, TileId, TurnPlot, UnitState } from "../../src/core/types.ts"
import { validateTurnPlot } from "../../src/core/validation.ts"
import type { BoardSetup } from "../../src/core/validation.ts"
import {
  NO,
  candidateCommands,
  contextOf,
  go,
  initialUnitsOf,
  placed,
  plan,
  plottingState,
  slot1,
  unitAt,
} from "./helpers/core-fixtures.ts"

type Pair = { readonly name: string; readonly square: BoardId; readonly hex: BoardId; readonly extraEdges: readonly (readonly [TileId, TileId])[] }
const PAIRS: readonly Pair[] = [
  // odd-r: 奇数行が右へ半マスずれる。上段のマスは下段の「同じ列」と「1つ左の列」に接する。
  { name: "grid2x4", square: "grid2x4_square4", hex: "grid2x4_hex", extraEdges: [[1, 4], [2, 5], [3, 6]] },
  { name: "grid3x3", square: "grid3x3_square4", hex: "grid3x3_hex", extraEdges: [[1, 3], [2, 4], [3, 7], [4, 8]] },
]

const edgeSet = (graph: MapGraph): Set<string> => new Set(graph.edges.map(([a, b]) => `${Math.min(a, b)}-${Math.max(a, b)}`))
const sortedNeighbors = (graph: MapGraph, id: TileId): TileId[] => [...graph.neighbors(id)].sort((a, b) => a - b)

describe("core/grid-compare: 隣接の違い", () => {
  for (const { name, square, hex, extraEdges } of PAIRS) {
    it(`extraHexEdgesTest: ${name} のヘクスの辺は、正方形4近傍の辺に斜めの辺 ${extraEdges.length} 本を足したもの`, () => {
      const s = getBoardPreset(square).graph
      const h = getBoardPreset(hex).graph
      const squareEdges = edgeSet(s)
      const hexEdges = edgeSet(h)
      expect([...squareEdges].every((e) => hexEdges.has(e))).toBe(true)
      expect([...hexEdges].filter((e) => !squareEdges.has(e)).sort()).toEqual(
        extraEdges.map(([a, b]) => `${a}-${b}`).sort(),
      )
      expect(s.tileIds).toEqual(h.tileIds)
      for (const id of s.tileIds) expect(s.getTerrain(id)).toBe(h.getTerrain(id))
    })
  }

  it("startNeighborsTest: 初期部隊の位置の隣接。ヘクスでは A 側の部隊だけが斜めに動ける辺を得る（盤面が点対称でない）", () => {
    const s24 = getBoardPreset("grid2x4_square4").graph
    const h24 = getBoardPreset("grid2x4_hex").graph
    // 2x4: A0@3 は、正方形では 2・7、ヘクスでは 2・6・7。B0@4 は点対称で 5・0 → 5・0・1（ヘクスは 4 が下段の左端なので 0 と接する）。
    expect(sortedNeighbors(s24, 3)).toEqual([2, 7])
    expect(sortedNeighbors(h24, 3)).toEqual([2, 6, 7])
    expect(sortedNeighbors(s24, 4)).toEqual([0, 5])
    expect(sortedNeighbors(h24, 4)).toEqual([0, 1, 5])

    const s33 = getBoardPreset("grid3x3_square4").graph
    const h33 = getBoardPreset("grid3x3_hex").graph
    // 3x3: A0@2 は 1・5 → 1・4・5。B0@6 は 3・7 のまま（ヘクスでも増えない）。
    expect(sortedNeighbors(s33, 2)).toEqual([1, 5])
    expect(sortedNeighbors(h33, 2)).toEqual([1, 4, 5])
    expect(sortedNeighbors(s33, 6)).toEqual([3, 7])
    expect(sortedNeighbors(h33, 6)).toEqual([3, 7])
    // 中央 4 は 4近傍で 4本、ヘクスで 6本。
    expect(s33.neighbors(4)).toHaveLength(4)
    expect(h33.neighbors(4)).toHaveLength(6)
  })

  it("sameSetupTest: 正方形とヘクスは、首都・領有・初期部隊・タイルIDが同じ。違うのは隣接と layoutMeta の種類だけ", () => {
    for (const { square, hex } of PAIRS) {
      const s = getBoardPreset(square)
      const h = getBoardPreset(hex)
      expect(h.capitals).toEqual(s.capitals)
      expect(h.initialUnits).toEqual(s.initialUnits)
      expect(h.initialOwners).toEqual(s.initialOwners)
      for (const id of s.graph.tileIds) {
        expect(s.graph.layoutMeta.get(id)?.kind).toBe("square4")
        expect(h.graph.layoutMeta.get(id)?.kind).toBe("hex")
        expect(h.graph.layoutMeta.get(id)).toMatchObject({
          col: s.graph.layoutMeta.get(id)?.col,
          row: s.graph.layoutMeta.get(id)?.row,
        })
      }
    }
  })
})

describe("core/grid-compare: 予約の検証と解決の違い", () => {
  it("hexOnlyMoveValidationTest: 斜めの1歩は、正方形では NonAdjacentStep、ヘクスでは受理される（2x4: A0 3→6、3x3: A0 2→4）", () => {
    const cases: [Pair, ReturnType<typeof go>][] = [
      [PAIRS[0], go("A0", [6])],
      [PAIRS[1], go("A0", [4])],
    ]
    for (const [{ name, square, hex }, command] of cases) {
      const s = contextOf(square)
      const h = contextOf(hex)
      const stateS = plottingState(s, initialUnitsOf(s.board))
      const stateH = plottingState(h, initialUnitsOf(h.board))
      expect(validateTurnPlot(stateS, "A", [command, NO]), name).toMatchObject({ ok: false, reason: "NonAdjacentStep" })
      expect(validateTurnPlot(stateH, "A", [command, NO]), name).toEqual({ ok: true })
    }
  })

  it("hexOnlyMoveResolveTest: 2x4 ヘクスの A0 は 3→6 の1歩で空き地を領有する。正方形では未検証で提出しても InvalidPath で失効する", () => {
    const hex = createInitialState("grid2x4_hex")
    const moved = resolveFullTurn(hex, plan([go("A0", [6]), NO], [NO, NO]))
    expect(moved.ok).toBe(true)
    if (!moved.ok) return
    expect(moved.state.units.A0).toEqual(unitAt("A0", 6, 4))
    expect(moved.state.tiles[6]).toEqual({ owner: "A", traffic: 1, hasRoad: false })

    const square = createInitialState("grid2x4_square4")
    const rejected = resolveFullTurn(square, plan([go("A0", [6]), NO], [NO, NO]))
    expect(rejected.ok).toBe(false)
    const unchecked = resolveNextSlot(submitPlotsUnchecked(square, plan([go("A0", [6]), NO], [NO, NO])).state)
    expect(unchecked.state.units.A0.pos).toBe(3)
    expect(eventsOfKind(unchecked.events, "CommandSkipped")).toMatchObject([{ unitId: "A0", reason: "InvalidPath" }])
    expect(unchecked.state.tiles[6]).toEqual({ owner: null, traffic: 0, hasRoad: false })
  })

  it("hexOnly3x3AsymmetryTest: 3x3 ヘクスでは A0 だけが中央 4 へ1歩で進める。B0@6 は 3 か 7 にしか接さず、2歩かかる", () => {
    const hex = contextOf("grid3x3_hex")
    const state = plottingState(hex, initialUnitsOf(hex.board))
    const oneStep = (player: "A" | "B"): string[] =>
      candidateCommands(hex, state.units, player)
        .filter((c) => c.type === "Move" && c.path.length === 1 && c.path[0] === 4)
        .map((c) => (c.type === "Move" ? c.unitId : ""))
    // A0@2 と A1@5 と B1@3 は中央 4 に1歩で届く。B0@6 は届かない。
    expect(oneStep("A")).toEqual(["A0", "A1"])
    expect(oneStep("B")).toEqual(["B1"])
    const square = contextOf("grid3x3_square4")
    const stateS = plottingState(square, initialUnitsOf(square.board))
    const oneStepSquare = candidateCommands(square, stateS.units, "A").filter(
      (c) => c.type === "Move" && c.path.length === 1 && c.path[0] === 4,
    )
    // 正方形では A0@2 は 4 に1歩で届かない（5 経由の2歩）。
    expect(oneStepSquare.map((c) => (c.type === "Move" ? c.unitId : ""))).toEqual(["A1"])
  })

  it("headOnOverExtraEdgeTest: ヘクスの斜めの辺でも、逆向きの通行は正面すれ違い（#1）として競合し、両者が生き残れば元のマスに留まる（#7）", () => {
    const context = contextOf("grid2x4_hex")
    const state = plottingState(context, placed([3, 4], [2, 4], [6, 4], [5, 4]))
    const result = resolveFullTurn(state, slot1(go("A0", [6]), go("B0", [3])))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const conflicts = eventsOfKind(result.events, "ConflictResolved")
    expect(conflicts).toMatchObject([{ conflictType: "HeadOn", outcome: "BothPushedBack", unitIds: ["A0", "B0"] }])
    expect(result.state.units.A0).toEqual(unitAt("A0", 3, 2))
    expect(result.state.units.B0).toEqual(unitAt("B0", 6, 2))
  })

  it("sharedEdgeEquivalenceTest: 正方形で有効なコマンド同士の1ターンは、ヘクスでも同じ結果になる（隣接の違いは経路の検証にだけ効く）", () => {
    for (const { name, square, hex } of PAIRS) {
      const setups: ((c: ReturnType<typeof contextOf>) => Record<(typeof UNIT_IDS)[number], UnitState>)[] = [
        (c) => initialUnitsOf(c.board),
        (c) => initialUnitsOf(c.board, 2),
        (c) =>
          name === "grid2x4"
            ? placed([6, 4], [2, 4], [4, 4], [5, 2])
            : placed([4, 4], [5, 2], [3, 4], [6, 4]),
      ]
      for (const [index, makeUnits] of setups.entries()) {
        const cs = contextOf(square)
        const ch = contextOf(hex)
        const stateS = plottingState(cs, makeUnits(cs))
        const stateH = plottingState(ch, makeUnits(ch))
        let compared = 0
        for (const a of candidateCommands(cs, stateS.units, "A")) {
          for (const b of candidateCommands(cs, stateS.units, "B")) {
            const plots: TurnPlot = plan([a, NO], [b, NO])
            const rs = resolveFullTurn(stateS, plots)
            const rh = resolveFullTurn(stateH, plots)
            if (!rs.ok || !rh.ok) throw new Error(`${name} #${index}: 正方形で有効な予約が拒否された`)
            const strip = (s: EngineState) => ({ ...s, context: undefined })
            expect(strip(rh.state), `${name} #${index}`).toEqual(strip(rs.state))
            expect(rh.events, `${name} #${index}`).toEqual(rs.events)
            compared++
          }
        }
        expect(compared).toBeGreaterThan(20)
      }
    }
  })

  it("hexCommandSupersetTest: ヘクスで出せるコマンドは、正方形で出せるコマンドを含み、増えた分は斜めの辺を使うものだけ", () => {
    for (const { name, square, hex, extraEdges } of PAIRS) {
      const cs = contextOf(square)
      const ch = contextOf(hex)
      const units = initialUnitsOf(cs.board)
      const key = (c: ReturnType<typeof go> | { type: "NoCommand" }): string => JSON.stringify(c)
      for (const player of ["A", "B"] as const) {
        const sq = new Set(candidateCommands(cs, units, player).map(key))
        const hx = candidateCommands(ch, units, player)
        expect([...sq].every((k) => hx.map(key).includes(k)), name).toBe(true)
        const extras = hx.filter((c) => !sq.has(key(c)))
        const diagonal = new Set(extraEdges.flatMap(([a, b]) => [`${a}-${b}`, `${b}-${a}`]))
        for (const c of extras) {
          if (c.type !== "Move") throw new Error("NoCommand は増えない")
          const start = units[c.unitId].pos
          const steps = [start, ...c.path].slice(0, -1).map((from, i) => `${from}-${[start, ...c.path][i + 1]}`)
          expect(steps.some((step) => diagonal.has(step)), `${name} ${key(c)}`).toBe(true)
        }
      }
    }
  })
})

describe("core/grid-compare: ビルダーで作った盤面でも動く（Square4GridBuilder・HexGridBuilder）", () => {
  const TERRAIN_2X4: readonly Terrain[] = ["Sea", "Land", "Land", "Land", "Land", "Land", "Land", "Sea"]
  const TERRAIN_3X3: readonly Terrain[] = ["Mountain", "Sea", "Land", "Land", "Land", "Land", "Land", "Sea", "Mountain"]

  const setupOf = (graph: MapGraph, preset: BoardPreset): BoardSetup => ({
    graph,
    capitals: { ...preset.capitals },
    initialOwners: preset.initialOwners,
    initialUnits: { ...preset.initialUnits },
  })

  const builds: [string, BoardSetup][] = [
    ["2x4 square4", setupOf(buildSquare4Grid({ rows: 2, cols: 4, terrain: TERRAIN_2X4 }), getBoardPreset("grid2x4_square4"))],
    ["2x4 hex odd-r", setupOf(buildHexGrid({ rows: 2, cols: 4, terrain: TERRAIN_2X4, offset: "odd-r" }), getBoardPreset("grid2x4_hex"))],
    ["2x4 hex even-r", setupOf(buildHexGrid({ rows: 2, cols: 4, terrain: TERRAIN_2X4, offset: "even-r" }), getBoardPreset("grid2x4_hex"))],
    ["3x3 square4", setupOf(buildSquare4Grid({ rows: 3, cols: 3, terrain: TERRAIN_3X3 }), getBoardPreset("grid3x3_square4"))],
    ["3x3 hex odd-r", setupOf(buildHexGrid({ rows: 3, cols: 3, terrain: TERRAIN_3X3, offset: "odd-r" }), getBoardPreset("grid3x3_hex"))],
    ["3x3 hex even-r", setupOf(buildHexGrid({ rows: 3, cols: 3, terrain: TERRAIN_3X3, offset: "even-r" }), getBoardPreset("grid3x3_hex"))],
  ]

  it("builderEqualsPresetTest: ビルダーが作る odd-r と正方形のグラフは、固定プリセットのグラフと辺・地形が一致する", () => {
    const pairs: [string, BoardId][] = [
      ["2x4 square4", "grid2x4_square4"],
      ["2x4 hex odd-r", "grid2x4_hex"],
      ["3x3 square4", "grid3x3_square4"],
      ["3x3 hex odd-r", "grid3x3_hex"],
    ]
    for (const [label, boardId] of pairs) {
      const built = builds.find(([n]) => n === label)![1].graph
      const preset = getBoardPreset(boardId).graph
      expect(edgeSet(built), label).toEqual(edgeSet(preset))
      expect(built.tileIds, label).toEqual(preset.tileIds)
    }
  })

  it("builderBoardsPlayTest: どのビルダー盤面も初期化でき、全コマンド組の1枠で重なり・海山の領有・通過領有が起きない（P-01・P-03・P-10）", () => {
    for (const [label, setup] of builds) {
      const state = createInitialState(setup)
      expect(state.phase, label).toBe("Plotting")
      expect(state.units.A0.pos, label).toBe(setup.initialUnits.A0)
      for (const a of candidateCommands(state.context, state.units, "A")) {
        for (const b of candidateCommands(state.context, state.units, "B")) {
          const result = resolveFullTurn(state, slot1(a, b))
          if (!result.ok) throw new Error(`${label}: 有効なコマンドが拒否された ${JSON.stringify(result.rejections)}`)
          const alive = UNIT_IDS.map((id) => result.state.units[id]).filter((u) => u.hp > 0)
          expect(new Set(alive.map((u) => u.pos)).size, label).toBe(alive.length)
          for (const tile of setup.graph.tileIds) {
            const t = result.state.tiles[tile]
            if (setup.graph.getTerrain(tile) !== "Land") {
              expect(t, label).toEqual({ owner: null, traffic: 0, hasRoad: false })
            } else if (t.owner !== state.tiles[tile].owner) {
              expect(alive.some((u) => u.pos === tile && u.owner === t.owner), label).toBe(true)
            }
          }
        }
      }
    }
  })

  it("evenRDiffersFromOddRTest: even-r は odd-r と斜めの辺が違う（2x4 では 3 が 6 と接さず、A0 は 3→6 の1歩で動けない）", () => {
    const odd = builds.find(([n]) => n === "2x4 hex odd-r")![1].graph
    const even = builds.find(([n]) => n === "2x4 hex even-r")![1].graph
    expect(odd.isAdjacent(3, 6)).toBe(true)
    expect(even.isAdjacent(3, 6)).toBe(false)
    expect(sortedNeighbors(even, 3)).toEqual([2, 7])
  })
})
