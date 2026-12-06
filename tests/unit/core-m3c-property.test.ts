// M3-T02c: fast-check による M3 の性質検査。全4盤面 × ランダム合法プレイで P-01〜P-12、台帳一致、海非領有、10T 完走、
// 決着後凍結、対称盤面（7×7 の上下鏡映を含む）の勢力入れ替え可換性を確かめる。
import fc from "fast-check"
import { describe, expect, it } from "vitest"
import { createInitialState } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { BOARD_PRESETS, isMirrorSymmetric } from "../../src/core/map-graph.ts"
import { M3_RULE_CONFIG } from "../../src/core/ruleset.ts"
import { BOARD_IDS, UNIT_IDS, otherPlayer } from "../../src/core/types.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import type { BoardId, PlayerId, TileId } from "../../src/core/types.ts"
import { mirrorCommand, mirrorState, withoutHarvest } from "./helpers/core-mirror.ts"
import { legalCommands, playRandom, run, snapshot, stateViolations, transitionViolations } from "./helpers/core-play.ts"
import type { PlayCommand, Step } from "./helpers/core-play.ts"
import { createM3RuleConfig } from "./helpers/m3-config.ts"

const NUM_RUNS = 120

/** M3 の11パラメータと既存パラメータをまとめて散らす。経済勝利・VP 決着へ届くよう閾値は小さめ。 */
const configArb = fc.record({
  initialHp: fc.integer({ min: 1, max: 6 }),
  attackPower: fc.integer({ min: 1, max: 4 }),
  slotsPerTurn: fc.integer({ min: 1, max: 3 }),
  moveLimit: fc.integer({ min: 1, max: 3 }),
  maxTurns: fc.integer({ min: 1, max: 4 }),
  roadThreshold: fc.integer({ min: 1, max: 3 }),
  seaPassable: fc.boolean(),
  initialTreasury: fc.integer({ min: 0, max: 4 }),
  connectedIncome: fc.integer({ min: 0, max: 3 }),
  enclaveIncome: fc.integer({ min: 0, max: 2 }),
  firstArrivalIncome: fc.integer({ min: 0, max: 2 }),
  healAmount: fc.integer({ min: 0, max: 3 }),
  economicVictoryTiles: fc.integer({ min: 1, max: 8 }),
  economicVictoryTreasury: fc.integer({ min: 1, max: 20 }),
  vpPerConnectedTile: fc.integer({ min: 0, max: 5 }),
  vpPerEnclaveTile: fc.integer({ min: 0, max: 3 }),
  vpPerTreasury: fc.integer({ min: 0, max: 3 }),
  vpPerDefeat: fc.integer({ min: 0, max: 6 }),
})
const choicesArb = fc.array(fc.integer({ min: -1, max: 1000 }), { minLength: 1, maxLength: 200 })
const gameArb = (boardId: BoardId) => fc.record({ config: configArb, choices: choicesArb }).map((g) => ({ boardId, ...g }))

type Game = { readonly boardId: BoardId; readonly config: Partial<RuleConfig>; readonly choices: number[] }
const start = (g: Game): EngineState => createInitialState(g.boardId, createM3RuleConfig(g.config))

// ---- 独立実装の補給閉包（P-05）: 不動点反復。supply.ts の BFS とは別の書き方にする ----
function independentConnected(s: EngineState, player: PlayerId): TileId[] {
  const { graph, capitals } = s.board
  const enemy = otherPlayer(player)
  const enemyAt = new Set(UNIT_IDS.map((id) => s.units[id]).filter((u) => u.owner === enemy && u.hp > 0).map((u) => u.pos))
  const passable = (t: TileId) => {
    const tile = s.tiles[t]
    return !enemyAt.has(t) && (tile.owner === player || (tile.owner === null && tile.hasRoad))
  }
  const reach = new Set<TileId>(passable(capitals[player]) ? [capitals[player]] : [])
  for (let changed = true; changed; ) {
    changed = false
    for (const t of graph.tileIds) {
      if (!reach.has(t) && passable(t) && graph.neighbors(t).some((n) => reach.has(n))) {
        reach.add(t)
        changed = true
      }
    }
  }
  return [...reach].filter((t) => s.tiles[t].owner === player).sort((a, b) => a - b)
}

/** 1試行ぶんの全 M3 性質の違反（空なら満たす）。 */
function m3Violations(initial: EngineState, steps: readonly Step[]): string[] {
  const out: string[] = []
  const treasury0 = initial.treasury
  let ledger: Record<PlayerId, number> = { A: 0, B: 0 }
  const harvestedByTurn = new Map<string, TileId>() // `${turn}:${tile}` の収入重複検出（P-06）
  let prev = initial
  for (const step of steps) {
    const after = step.result.state
    if (!step.result.ok) continue
    // P-04: 通行回数と道路は減らない。
    for (const id of Object.keys(prev.tiles).map(Number)) {
      if (after.tiles[id].traffic < prev.tiles[id].traffic) out.push(`P-04 通行回数が減った: ${id}`)
      if (prev.tiles[id].hasRoad && !after.tiles[id].hasRoad) out.push(`P-04 道路が消えた: ${id}`)
    }
    // P-05: 補給接続は独立実装と一致（閉包・カット成立）。
    for (const p of ["A", "B"] as const) {
      const expected = independentConnected(after, p)
      if (JSON.stringify(expected) !== JSON.stringify(after.connectedTiles[p])) out.push(`P-05 ${p} の接続が独立実装と違う`)
    }
    // P-10: 海・山は常に非領有。
    for (const tile of Object.values(after.tiles)) {
      if (tile.terrain !== "Land" && tile.owner !== null) out.push(`P-10 非陸 ${tile.id} が領有された`)
    }
    // P-06/P-07: 台帳。イベントの収入を累計し、同じターン内で同じマスの収入重複がないこと。
    if (step.command.kind === "end") {
      const p = step.before.activePlayer
      for (const e of step.result.events) {
        if (e.kind === "FirstArrivalIncomeGranted") {
          ledger = { ...ledger, [p]: ledger[p] + e.amount }
          const key = `${e.turn}:${e.tileId}`
          if (harvestedByTurn.has(key)) out.push(`P-06 同じターンに ${e.tileId} の収入が重複`)
          harvestedByTurn.set(key, e.tileId)
        } else if (e.kind === "StableProductionCollected") {
          ledger = { ...ledger, [p]: ledger[p] + e.totalAmount }
          for (const t of [...e.connectedTileIds, ...e.enclaveTileIds]) {
            const key = `${e.turn}:${t}`
            if (harvestedByTurn.has(key)) out.push(`P-06 同じターンに ${t} の収入が重複`)
            harvestedByTurn.set(key, t)
          }
        }
      }
    }
    for (const p of ["A", "B"] as const) {
      if (after.treasury[p] !== treasury0[p] + ledger[p]) out.push(`P-07 ${p} の国庫が 初期＋台帳 と一致しない`)
    }
    prev = after
  }
  return out
}

describe.each(BOARD_IDS)("全盤面の性質: %s", (boardId) => {
  it("P-01〜P-10・台帳一致・補給閉包・海非領有・遷移の不変条件がすべての手で成り立つ", () => {
    fc.assert(
      fc.property(gameArb(boardId), (g) => {
        const initial = start(g)
        expect(stateViolations(initial)).toEqual([])
        const steps = playRandom(initial, g.choices)
        for (const step of steps) {
          expect(stateViolations(step.result.state), JSON.stringify(step.command)).toEqual([])
          expect(transitionViolations(step), JSON.stringify(step.command)).toEqual([])
          expect(step.result.ok).toBe(true)
        }
        expect(m3Violations(initial, steps)).toEqual([])
      }),
      { numRuns: NUM_RUNS },
    )
  })

  it("P-12: 途中までどう進めても、手番終了を続ければ maxTurns で必ず Finished になる（10T 完走を含む）", () => {
    fc.assert(
      fc.property(gameArb(boardId), (g) => {
        const initial = start(g)
        const prefix = playRandom(initial, g.choices)
        const mid = prefix.at(-1)?.result.state ?? initial
        const tail = playRandom(mid, Array.from({ length: (g.config.maxTurns ?? 1) * 2 + 2 }, () => -1))
        const final = tail.at(-1)?.result.state ?? mid
        expect(final.status).toBe("Finished")
        expect(final.turn).toBeLessThanOrEqual((g.config.maxTurns ?? 1))
        expect(final.vpBreakdown).not.toBeNull()
      }),
      { numRuns: NUM_RUNS },
    )
  })

  it("既定設定の10ターン: 手番終了だけを続けると20回目で Finished、19回目までは進行中", () => {
    let s = createInitialState(boardId, M3_RULE_CONFIG)
    const steps = playRandom(s, Array.from({ length: 25 }, () => -1))
    expect(steps).toHaveLength(20)
    expect(steps[18].result.state.status).toBe("Playing")
    s = steps[19].result.state
    expect(s).toMatchObject({ status: "Finished", turn: 10, activePlayer: "B" })
    expect(["VpVictory", "Draw", "CapitalFall", "EconomicVictory"]).toContain(s.victoryReason)
  })

  it("P-11: 決着後はあらゆる操作が GameFinished で拒否され、状態は同一参照のまま凍結されている", () => {
    let finished = 0
    fc.assert(
      fc.property(gameArb(boardId), (g) => {
        const steps = playRandom(start(g), [...g.choices, ...Array.from({ length: 20 }, () => -1)])
        const final = steps.at(-1)?.result.state
        if (final === undefined || final.status !== "Finished") return
        finished += 1
        const before = snapshot(final)
        const probes: PlayCommand[] = [{ kind: "end" }]
        for (const unitId of UNIT_IDS) {
          for (const tile of final.board.graph.tileIds) probes.push({ kind: "step", unitId, tile }, { kind: "attack", unitId, tile })
        }
        for (const probe of probes) {
          const r = run(final, probe)
          expect(r).toMatchObject({ ok: false, reason: "GameFinished", events: [] })
          expect(r.state).toBe(final)
        }
        expect(snapshot(final)).toBe(before)
        expect(Object.isFrozen(final) && Object.isFrozen(final.treasury) && Object.isFrozen(final.vpBreakdown)).toBe(true)
        expect(legalCommands(final).every((c) => c.kind === "end")).toBe(true)
      }),
      { numRuns: NUM_RUNS },
    )
    expect(finished).toBeGreaterThan(0)
  })
})

describe("性質が空虚でないこと（探索が M3 の事象へ届く）", () => {
  it("先着・安定生産・自動回復・経済勝利・VP 決着・海の通行のそれぞれが、ランダム試行のどこかで起きる", () => {
    const seen = new Set<string>()
    for (const boardId of BOARD_IDS) {
      for (let seed = 0; seed < 120; seed++) {
        const choices = Array.from({ length: 140 }, (_, i) => (seed % 7 === 0 && i % 9 === 8 ? -1 : ((seed * 7919 + i * 104729) >>> 3) % 997))
        const config = createM3RuleConfig({
          seaPassable: seed % 2 === 0,
          maxTurns: 1 + (seed % 4),
          initialHp: 4 + (seed % 3),
          economicVictoryTiles: 1 + (seed % 3),
          economicVictoryTreasury: 2 + (seed % 5),
        })
        const steps = playRandom(createInitialState(boardId, config), choices)
        for (const step of steps) {
          for (const e of step.result.events) seen.add(e.kind)
          const s = step.result.state
          if (s.victoryReason === "EconomicVictory" || s.victoryReason === "VpVictory") seen.add(s.victoryReason)
          if (Object.values(s.tiles).some((t) => t.terrain === "Sea" && t.traffic > 0)) seen.add("SeaTraffic")
        }
      }
    }
    for (const kind of [
      "FirstArrivalIncomeGranted", "StableProductionCollected", "UnitAutoHealed", "RoadBuilt", "UnitDefeated",
      "GameEnded", "EconomicVictory", "VpVictory", "SeaTraffic",
    ]) {
      expect(seen.has(kind), kind).toBe(true)
    }
  })
})

// ---- 対称盤面（grid2x4_hex・grid4x5_hex・grid6x6_hex・grid7x7_hex）の勢力入れ替え可換性 ----
describe("対称盤面の勢力入れ替え可換性（7×7 上下鏡映を含む）", () => {
  const symmetric = BOARD_IDS.filter((id) => isMirrorSymmetric(BOARD_PRESETS[id]))
  it("対称盤面は 2x4・4x5・6x6・7x7 の4つで、7×7 の写像は (r,c) -> (6-r,c)", () => {
    expect([...symmetric].sort()).toEqual(["grid2x4_hex", "grid4x5_hex", "grid6x6_hex", "grid7x7_hex"])
    const m = BOARD_PRESETS.grid7x7_hex.mirrorMap as ReadonlyMap<number, number>
    for (let id = 0; id < 49; id++) expect(m.get(id)).toBe((6 - Math.floor(id / 7)) * 7 + (id % 7))
  })
  it("初期状態は、勢力を入れ替えて写すと自分自身に重なる（国庫・接続・撃破数を含む）", () => {
    for (const boardId of symmetric) {
      for (const treasury of [0, 3]) {
        const s = createInitialState(boardId, createM3RuleConfig({ initialTreasury: treasury }))
        const mirrored = mirrorState(s)
        expect(mirrored.tiles).toEqual(s.tiles)
        expect(mirrored.treasury).toEqual(s.treasury)
        expect(mirrored.connectedTiles).toEqual(s.connectedTiles)
        for (const id of UNIT_IDS) expect(mirrored.units[id].pos).toBe(s.units[id].pos)
      }
    }
  })
  const symArb = fc.constantFrom(...symmetric).chain((boardId) => gameArb(boardId))
  it("step / attack: 写した操作を写した局面へ実行した結果は、実行結果を写したものと一致する", () => {
    fc.assert(
      fc.property(symArb, (g) => {
        // 10T の VP 決着は B の手番終了だけで起きる非対称な事象なので、maxTurns を大きくして外す。
        const initial = start({ ...g, config: { ...g.config, maxTurns: 99 } })
        for (const step of playRandom(initial, g.choices)) {
          if (step.command.kind === "end") continue
          const mirrored = run(mirrorState(step.before), mirrorCommand(step.before, step.command))
          expect(mirrored.ok).toBe(step.result.ok)
          if (step.result.ok) {
            expect(snapshot(mirrored.state)).toBe(snapshot(mirrorState(step.result.state)))
            expect(mirrored.events.map((e) => e.kind)).toEqual(step.result.events.map((e) => e.kind))
          }
        }
      }),
      { numRuns: NUM_RUNS },
    )
  })
  it("手番終了: 領有・収入・回復・経済勝利・首都陥落が勢力を入れ替えた結果になる", () => {
    fc.assert(
      fc.property(symArb, (g) => {
        const initial = start({ ...g, config: { ...g.config, maxTurns: 99 } })
        for (const step of playRandom(initial, g.choices)) {
          if (step.command.kind !== "end" || !step.result.ok) continue
          const mirrored = run(mirrorState(step.before), { kind: "end" })
          expect(mirrored.ok).toBe(true)
          // B の手番終了だけが turn を進めて収穫済みを解除するので、turn・収穫済み・nextSeq は比べない。
          const strip = (s: EngineState) => snapshot({ ...withoutHarvest(s), turn: 0, nextSeq: 0 })
          expect(strip(mirrored.state)).toBe(strip(mirrorState(step.result.state)))
          // 収入と回復のイベントも写して同じ（先着・安定生産・回復の件数と金額）。
          const money = (events: readonly { kind: string }[]) =>
            events.filter((e) => ["FirstArrivalIncomeGranted", "StableProductionCollected", "UnitAutoHealed"].includes(e.kind)).map((e) => e.kind)
          expect(money(mirrored.events)).toEqual(money(step.result.events))
        }
      }),
      { numRuns: NUM_RUNS },
    )
  })
})
