// T02c: fast-check によるランダム合法プレイの不変条件（P-01, P-02, P-03, P-06, P-07, P-10, P-11）、
// layoutMeta 非依存性、対称盤面の勢力入れ替えに対する可換性。
import fc from "fast-check"
import { describe, expect, it } from "vitest"
import { createInitialState } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { BOARD_PRESETS, buildCustomGraph, isMirrorSymmetric } from "../../src/core/map-graph.ts"
import type { BoardPreset } from "../../src/core/map-graph.ts"

import { BOARD_IDS, UNIT_IDS } from "../../src/core/types.ts"
import type { BoardId, PlayerId, TurnUnit, UnitId, Winner } from "../../src/core/types.ts"
import {
  legalCommands,
  playRandom,
  run,
  snapshot,
  stateViolations,
  transitionViolations,
} from "./helpers/core-play.ts"
import type { PlayCommand } from "./helpers/core-play.ts"
import { createM3RuleConfig } from "./helpers/m3-config.ts"

const NUM_RUNS = 200

const boardArb = fc.constantFrom(...BOARD_IDS)
const configArb = fc.record({
  initialHp: fc.integer({ min: 1, max: 6 }),
  attackPower: fc.integer({ min: 1, max: 4 }),
  slotsPerTurn: fc.integer({ min: 1, max: 3 }),
  moveLimit: fc.integer({ min: 1, max: 3 }),
  maxTurns: fc.integer({ min: 1, max: 4 }),
  roadThreshold: fc.integer({ min: 1, max: 3 }),
  seaPassable: fc.boolean(),
})
const choicesArb = fc.array(fc.integer({ min: -1, max: 1000 }), { minLength: 1, maxLength: 160 })

const gameArb = fc.record({ boardId: boardArb, config: configArb, choices: choicesArb })

describe("ランダム合法プレイの不変条件", () => {
  it("全局面で状態の不変条件（P-01, P-02, P-06, P-10 ほか）が成り立つ", () => {
    fc.assert(
      fc.property(gameArb, ({ boardId, config, choices }) => {
        const initial = createInitialState(boardId, createM3RuleConfig(config))
        expect(stateViolations(initial)).toEqual([])
        for (const step of playRandom(initial, choices)) {
          expect(stateViolations(step.result.state), JSON.stringify(step.command)).toEqual([])
        }
      }),
      { numRuns: NUM_RUNS },
    )
  })

  it("全遷移で P-03（手番中は領有不変・手番末は滞在マスのみ）・P-07（不発の攻撃は進入せず通行不変）・V3-Q1・V3-08 が成り立つ", () => {
    fc.assert(
      fc.property(gameArb, ({ boardId, config, choices }) => {
        const initial = createInitialState(boardId, createM3RuleConfig(config))
        for (const step of playRandom(initial, choices)) {
          expect(transitionViolations(step), JSON.stringify(step.command)).toEqual([])
        }
      }),
      { numRuns: NUM_RUNS },
    )
  })

  it("回帰: 1歩後の攻撃で反撃を受けて消滅した部隊は、hasMoved が false に戻っても V3-09 違反にしない（V3-T03 で発見）", () => {
    // fast-check の反例（seed -490528384）。B1 が 5→2 と動いてから 1 の A0 を攻撃し、反撃で消滅する。
    const config = { initialHp: 3, attackPower: 2, slotsPerTurn: 2, moveLimit: 2, maxTurns: 1, roadThreshold: 1, seaPassable: false }
    const initial = createInitialState("grid2x4_hex", createM3RuleConfig(config))
    const steps = playRandom(initial, [932, 0, 0, 617, 0, 259, 178, 0])
    const died = steps.find((s) => s.command.kind === "attack" && s.command.unitId === "B1")
    expect(died?.result.state.units.B1.hp).toBe(0)
    for (const step of steps) expect(transitionViolations(step), JSON.stringify(step.command)).toEqual([])
  })

  it("合法手は必ず受理される（getAvailable* と validate の整合）", () => {
    fc.assert(
      fc.property(gameArb, ({ boardId, config, choices }) => {
        const initial = createInitialState(boardId, createM3RuleConfig(config))
        for (const step of playRandom(initial, choices)) expect(step.result.ok).toBe(true)
      }),
      { numRuns: NUM_RUNS },
    )
  })

  it("イベント seq は全体で 0 からの連番、最終の nextSeq は総イベント数", () => {
    fc.assert(
      fc.property(gameArb, ({ boardId, config, choices }) => {
        const initial = createInitialState(boardId, createM3RuleConfig(config))
        const steps = playRandom(initial, choices)
        const seqs = steps.flatMap((s) => s.result.events.map((e) => e.seq))
        expect(seqs).toEqual(seqs.map((_, i) => i))
        const last = steps.at(-1)?.result.state ?? initial
        expect(last.nextSeq).toBe(seqs.length)
      }),
      { numRuns: NUM_RUNS },
    )
  })

  it("P-11: 決着後は全コマンドが GameFinished で拒否され、状態は変わらない", () => {
    let finishedRuns = 0
    fc.assert(
      fc.property(gameArb, ({ boardId, config, choices }) => {
        const initial = createInitialState(boardId, createM3RuleConfig(config))
        const steps = playRandom(initial, choices)
        const final = steps.at(-1)?.result.state ?? initial
        if (final.status !== "Finished") return
        finishedRuns += 1
        const before = snapshot(final)
        const probes: PlayCommand[] = [{ kind: "end" }]
        for (const unitId of UNIT_IDS) {
          for (const tile of final.board.graph.tileIds) {
            probes.push({ kind: "step", unitId, tile }, { kind: "attack", unitId, tile })
          }
        }
        for (const probe of probes) {
          const r = run(final, probe)
          expect(r).toMatchObject({ ok: false, reason: "GameFinished", events: [] })
          expect(r.state).toBe(final)
        }
        expect(snapshot(final)).toBe(before)
        expect(legalCommands(final).every((c) => c.kind === "end")).toBe(true)
      }),
      { numRuns: NUM_RUNS },
    )
    expect(finishedRuns).toBeGreaterThan(0)
  })

  it("決着しないプレイが maxTurns を超えて進むことはない", () => {
    fc.assert(
      fc.property(gameArb, ({ boardId, config, choices }) => {
        const initial = createInitialState(boardId, createM3RuleConfig(config))
        for (const step of playRandom(initial, choices)) {
          expect(step.result.state.turn).toBeLessThanOrEqual(config.maxTurns)
        }
      }),
      { numRuns: NUM_RUNS },
    )
  })
})

describe("プロパティが空虚でないこと（探索の到達範囲）", () => {
  const collect = (predicate: (s: EngineState) => boolean) => {
    for (const boardId of BOARD_IDS) {
      for (let seed = 0; seed < 300; seed++) {
        const choices = Array.from({ length: 120 }, (_, i) => ((seed * 7919 + i * 104729) >>> 3) % 997)
        const steps = playRandom(createInitialState(boardId), choices)
        if (steps.some((s) => predicate(s.result.state))) return true
      }
    }
    return false
  }
  it("道路・戦闘による消滅・手番交代・決着のいずれにも到達する", () => {
    expect(collect((s) => Object.values(s.tiles).some((t) => t.hasRoad))).toBe(true)
    expect(collect((s) => UNIT_IDS.some((id) => s.units[id].hp === 0))).toBe(true)
    expect(collect((s) => s.activePlayer === "B")).toBe(true)
    expect(collect((s) => s.status === "Finished")).toBe(true)
  })
})

// ---- layoutMeta 非依存性 ----

/** 辺と地形は同じで、描画座標だけ差し替えた盤面。 */
function relaid(board: BoardPreset, layout: readonly { col: number; row: number }[]): BoardPreset {
  const { graph } = board
  const custom = buildCustomGraph({
    terrain: graph.tileIds.map((id) => graph.getTerrain(id)),
    edges: graph.edges,
    landFeatures: graph.tileIds.map((id) => graph.getLandFeature(id)),
    layout: graph.tileIds.map((id) => layout[id % layout.length]),
  })
  return { ...board, graph: custom }
}

describe("layoutMeta 非依存性", () => {
  const layoutArb = fc.array(fc.record({ col: fc.integer({ min: -50, max: 50 }), row: fc.integer({ min: -50, max: 50 }) }), {
    minLength: 1,
    maxLength: 20,
  })
  it("描画座標を変えても、同じ操作列で同じ結果（状態・イベント・拒否理由）になる", () => {
    fc.assert(
      fc.property(boardArb, configArb, choicesArb, layoutArb, (boardId, config, choices, layout) => {
        const rules = createM3RuleConfig(config)
        const base = BOARD_PRESETS[boardId]
        const other = relaid(base, layout)
        expect(other.graph.layoutMeta.get(0)).not.toBe(base.graph.layoutMeta.get(0))
        const a = playRandom(createInitialState(boardId, rules), choices)
        const b = playRandom(createInitialState(boardId, rules, other), choices)
        expect(b.map((s) => s.command)).toEqual(a.map((s) => s.command))
        expect(b.map((s) => snapshot(s.result.state))).toEqual(a.map((s) => snapshot(s.result.state)))
        expect(b.map((s) => s.result.events)).toEqual(a.map((s) => s.result.events))
      }),
      { numRuns: 100 },
    )
  })
  it("隣接関係は座標から導かれていない（座標を潰しても neighbors が同じ）", () => {
    for (const id of BOARD_IDS) {
      const base = BOARD_PRESETS[id]
      const flat = relaid(base, [{ col: 0, row: 0 }])
      for (const t of base.graph.tileIds) expect(flat.graph.neighbors(t)).toEqual(base.graph.neighbors(t))
    }
  })
})

// ---- 対称盤面の可換性 ----

const swapPlayer = (p: PlayerId): PlayerId => (p === "A" ? "B" : "A")
const swapUnit = (id: UnitId): UnitId => `${swapPlayer(id[0] as PlayerId)}${id[1]}` as UnitId
const swapWinner = (w: Winner): Winner => (w === "WinnerA" ? "WinnerB" : w === "WinnerB" ? "WinnerA" : w)

/** 勢力を入れ替え、マスを mirrorMap で写した状態。 */
function mirrorState(state: EngineState): EngineState {
  const mirror = state.board.mirrorMap as ReadonlyMap<number, number>
  const m = (t: number) => (t < 0 ? t : (mirror.get(t) as number))
  const units = Object.fromEntries(
    UNIT_IDS.map((id): [UnitId, TurnUnit] => {
      const src = state.units[swapUnit(id)]
      return [
        id,
        {
          ...src,
          id,
          owner: swapPlayer(src.owner),
          pos: m(src.pos),
          stationedAtTurnStart: m(src.stationedAtTurnStart),
          visitedThisTurn: src.visitedThisTurn.map(m),
        },
      ]
    }),
  ) as Record<UnitId, TurnUnit>
  const tiles: Record<number, EngineState["tiles"][number]> = {}
  for (const t of state.board.graph.tileIds) {
    const src = state.tiles[t]
    tiles[m(t)] = { ...src, id: m(t), owner: src.owner === null ? null : swapPlayer(src.owner) }
  }
  const sorted = Object.fromEntries(Object.entries(tiles).sort(([x], [y]) => Number(x) - Number(y)))
  // M3・M4a の勢力別の項目は A と B を入れ替え、マスは写して昇順にそろえる。
  const swapped = <T,>(r: Readonly<Record<PlayerId, T>>, f: (v: T) => T = (v) => v): Record<PlayerId, T> => ({ A: f(r.B), B: f(r.A) })
  return {
    ...state,
    activePlayer: swapPlayer(state.activePlayer),
    winner: swapWinner(state.winner),
    units,
    tiles: sorted,
    treasury: swapped(state.treasury),
    connectedTiles: swapped(state.connectedTiles, (ids) => ids.map(m).sort((x, y) => x - y)),
    defeatedEnemyCount: swapped(state.defeatedEnemyCount),
    science: swapped(state.science),
    exploredRuinsCount: swapped(state.exploredRuinsCount),
    nextUnitSeq: swapped(state.nextUnitSeq),
    vpBreakdown: state.vpBreakdown === null ? null : swapped(state.vpBreakdown),
  }
}

/** 収穫済みを外した状態（B の手番終了だけが次ターンへ進んで解除するので、手番終了の可換性では比べない）。 */
const withoutHarvest = (state: EngineState): EngineState => ({
  ...state,
  tiles: Object.fromEntries(Object.entries(state.tiles).map(([k, t]) => [k, { ...t, harvestedThisTurn: false }])),
})

function mirrorCommand(state: EngineState, command: PlayCommand): PlayCommand {
  const mirror = state.board.mirrorMap as ReadonlyMap<number, number>
  if (command.kind === "end") return command
  return { ...command, unitId: swapUnit(command.unitId), tile: mirror.get(command.tile) as number }
}

describe("対称盤面の勢力入れ替えに対する可換性", () => {
  const symmetricBoards = BOARD_IDS.filter((id: BoardId) => isMirrorSymmetric(BOARD_PRESETS[id]))
  it("対称盤面は grid2x4_hex・grid4x5_hex・grid7x7_hex", () => {
    expect([...symmetricBoards].sort()).toEqual(["grid2x4_hex", "grid4x5_hex", "grid7x7_hex"])
  })
  it("初期配置と初期領有は、勢力を入れ替えて写しても自分自身に重なる", () => {
    for (const boardId of symmetricBoards) {
      const s = createInitialState(boardId)
      const mirrored = mirrorState(s)
      for (const id of UNIT_IDS) expect(mirrored.units[id].pos).toBe(s.units[id].pos)
      expect(mirrored.tiles).toEqual(s.tiles)
    }
  })
  it("任意の局面で操作を写してから実行した結果は、実行結果を写したものと一致する（step / attack）", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...symmetricBoards),
        configArb,
        choicesArb,
        (boardId, config, choices) => {
          const rules = createM3RuleConfig({ ...config, maxTurns: 99 })
          const initial = createInitialState(boardId, rules)
          for (const step of playRandom(initial, choices)) {
            if (step.command.kind === "end") continue
            const mirroredBefore = mirrorState(step.before)
            const mirroredResult = run(mirroredBefore, mirrorCommand(step.before, step.command))
            expect(mirroredResult.ok).toBe(step.result.ok)
            if (step.result.ok) {
              expect(snapshot(mirroredResult.state)).toBe(snapshot(mirrorState(step.result.state)))
              expect(mirroredResult.events.map((e) => e.kind)).toEqual(step.result.events.map((e) => e.kind))
            }
          }
        },
      ),
      { numRuns: 100 },
    )
  })
  it("手番終了も可換（領有・首都陥落の勝敗は勢力を入れ替えた結果になる）", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...symmetricBoards),
        configArb,
        choicesArb,
        (boardId, config, choices) => {
          // B の手番終了だけ turn が増えて収穫済みを解除するため、turn と収穫済みは比較から外す（VP 決着は maxTurns 99 で起きない）。
          const rules = createM3RuleConfig({ ...config, maxTurns: 99 })
          const initial = createInitialState(boardId, rules)
          for (const step of playRandom(initial, choices)) {
            if (step.command.kind !== "end" || !step.result.ok) continue
            const mirroredResult = run(mirrorState(step.before), { kind: "end" })
            expect(mirroredResult.ok).toBe(true)
            const expected = mirrorState(step.result.state)
            const actual = mirroredResult.state
            expect(snapshot({ ...withoutHarvest(actual), turn: 0, nextSeq: 0 })).toBe(
              snapshot({ ...withoutHarvest(expected), turn: 0, nextSeq: 0 }),
            )
          }
        },
      ),
      { numRuns: 100 },
    )
  })
})
