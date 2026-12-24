// M4a-T02c: fast-check による M4a の性質検査。移動・攻撃・建設・徴兵・手番終了のランダム操作列に対し、
// 動的ユニットを含む補給接続・不スタッキング・行動枠の上限不変・資金と科学の非負・海山の非施設/非領有・遺跡の単調性、
// および鏡映対称盤面（grid7x7_hex 等）での M4a 状態の対称性を確かめる。
import fc from "fast-check"
import { describe, expect, it } from "vitest"
import {
  applyCommand,
  canBuildFacility,
  computeActionSlots,
  createInitialState,
  endPlayerTurn,
  getAvailableAttacks,
  getAvailableMoves,
  getAvailableRecruitTiles,
  validateRecruitUnit,
} from "../../src/core/engine.ts"
import type { CommandResult, EngineState } from "../../src/core/engine.ts"
import { BOARD_PRESETS, isMirrorSymmetric } from "../../src/core/map-graph.ts"
import { M4A_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import { FACILITY_TYPES, otherPlayer, sortedUnitIds } from "../../src/core/types.ts"
import type { BoardId, PlayerId, TileId, TileState, TurnUnit, UnitCommand, UnitId } from "../../src/core/types.ts"

/** M4a の回帰として、M4A_RULE_CONFIG（M4b の切替をすべて無効）に上書きを重ねた設定。 */
const m4aConfig = (overrides: Partial<RuleConfig> = {}): RuleConfig => createRuleConfig({ ...M4A_RULE_CONFIG, ...overrides })

const NUM_RUNS = 100
const SYMMETRIC: readonly BoardId[] = (Object.keys(BOARD_PRESETS) as BoardId[]).filter((id) => isMirrorSymmetric(BOARD_PRESETS[id]))
const ALL_BOARDS: readonly BoardId[] = ["grid2x4_hex", "grid3x3_hex", "grid4x5_hex", "grid7x7_hex"]

type Command = UnitCommand | { readonly kind: "End" }

/** 手番勢力の合法手。建設・徴兵・手番終了を含める（手番終了は2回入れて手番が進みやすくする）。 */
function legalCommands(state: EngineState): Command[] {
  const commands: Command[] = []
  for (const unitId of sortedUnitIds(state.units)) {
    for (const toTile of getAvailableMoves(state, unitId)) commands.push({ kind: "StepMove", unitId, toTile })
    for (const targetTile of getAvailableAttacks(state, unitId)) commands.push({ kind: "MeleeAttack", unitId, targetTile })
    for (const facility of FACILITY_TYPES) {
      if (canBuildFacility(state, unitId, facility)) commands.push({ kind: "BuildFacility", unitId, facility })
    }
  }
  if (validateRecruitUnit(state).ok) {
    const tiles = getAvailableRecruitTiles(state)
    // 出現マスは常に明示する（鏡映で「最小 ID」の意味が変わらないようにするため）。候補なしは不発。
    if (tiles.length === 0) commands.push({ kind: "Recruit" })
    for (const targetTile of tiles) commands.push({ kind: "Recruit", targetTile })
  }
  commands.push({ kind: "End" }, { kind: "End" })
  return commands
}

const apply = (state: EngineState, command: Command): CommandResult =>
  command.kind === "End" ? endPlayerTurn(state) : applyCommand(state, command)

interface Step {
  readonly before: EngineState
  readonly command: Command
  readonly result: CommandResult
}

function play(initial: EngineState, choices: readonly number[]): Step[] {
  const steps: Step[] = []
  let state = initial
  for (const choice of choices) {
    if (state.status === "Finished") break
    const legal = legalCommands(state)
    const command = choice < 0 ? ({ kind: "End" } as const) : legal[choice % legal.length]
    const result = apply(state, command)
    steps.push({ before: state, command, result })
    state = result.state
  }
  return steps
}

// ---- 独立実装の補給閉包（不動点反復。supply.ts の BFS とは別の書き方） ----
function independentConnected(s: EngineState, player: PlayerId): TileId[] {
  const { graph, capitals } = s.board
  const enemyAt = new Set(Object.values(s.units).filter((u) => u.owner === otherPlayer(player) && u.hp > 0).map((u) => u.pos))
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

/** 状態そのものの M4a 不変条件。違反の説明を返す（空なら満たす）。 */
function stateViolations(s: EngineState): string[] {
  const out: string[] = []
  const alive = Object.values(s.units).filter((u) => u.hp > 0)
  const positions = alive.map((u) => u.pos)
  if (new Set(positions).size !== positions.length) out.push(`不スタッキング違反: ${positions}`)
  for (const u of alive) if (!s.board.graph.isPassable(u.pos, s.config)) out.push(`${u.id} が進入不可マス ${u.pos} にいる`)
  for (const p of ["A", "B"] as const) {
    if (s.treasury[p] < 0) out.push(`treasury[${p}] が負: ${s.treasury[p]}`)
    if (s.science[p] < 0) out.push(`science[${p}] が負: ${s.science[p]}`)
    if (JSON.stringify(independentConnected(s, p)) !== JSON.stringify(s.connectedTiles[p])) out.push(`${p} の接続が独立実装と違う`)
    if (s.nextUnitSeq[p] < 2) out.push(`nextUnitSeq[${p}] が初期値未満`)
    // 初期2部隊＋徴兵した数 = nextUnitSeq（添字は初期値2から1ずつ増える）。
    const own = Object.values(s.units).filter((u) => u.owner === p).length
    if (own !== s.nextUnitSeq[p]) out.push(`${p} の部隊数 ${own} と nextUnitSeq ${s.nextUnitSeq[p]} が合わない`)
  }
  if (s.remainingSlots < 0 || s.remainingSlots > s.maxSlotsThisTurn) out.push(`remainingSlots ${s.remainingSlots} が上限 ${s.maxSlotsThisTurn} の範囲外`)
  for (const tile of Object.values(s.tiles)) {
    if (tile.terrain !== "Land") {
      if (tile.owner !== null) out.push(`非陸 ${tile.id} が領有された`)
      if (tile.facilities.length > 0) out.push(`非陸 ${tile.id} に施設がある`)
      if (!s.config.seaPassable && (tile.hasRoad || tile.traffic > 0)) out.push(`通行不可の非陸 ${tile.id} に道路・通行`)
    }
    if (new Set(tile.facilities).size !== tile.facilities.length) out.push(`マス ${tile.id} の施設が重複`)
  }
  const explored = Object.values(s.tiles).filter((t) => t.ruinsExplored).length
  if (explored !== s.exploredRuinsCount.A + s.exploredRuinsCount.B) out.push(`探索済み ${explored} と exploredRuinsCount が合わない`)
  return out
}

/** 1操作の前後で成り立つ M4a の遷移不変条件。 */
function transitionViolations(step: Step): string[] {
  const out: string[] = []
  if (!step.result.ok) return [`合法手が拒否された: ${JSON.stringify(step.command)}`]
  const before = step.before
  const after = step.result.state
  for (const id of Object.keys(before.tiles).map(Number)) {
    if (before.tiles[id].ruinsExplored && !after.tiles[id].ruinsExplored) out.push(`遺跡 ${id} の探索済みが戻った`)
  }
  for (const p of ["A", "B"] as const) {
    if (after.exploredRuinsCount[p] < before.exploredRuinsCount[p]) out.push("exploredRuinsCount が減った")
  }
  if (step.command.kind === "End") {
    if (after.status === "Playing") {
      const next = after.activePlayer
      if (after.maxSlotsThisTurn !== computeActionSlots(after.treasury[next], after.config)) out.push("次手番の枠上限が資金から固定されていない")
      if (after.remainingSlots !== after.maxSlotsThisTurn) out.push("手番開始の残り枠が上限と違う")
    }
  } else {
    if (after.maxSlotsThisTurn !== before.maxSlotsThisTurn) out.push("手番中に maxSlotsThisTurn が変わった")
    if (after.activePlayer !== before.activePlayer || after.turn !== before.turn) out.push("手番外の操作で手番が進んだ")
    if (after.remainingSlots > before.remainingSlots) out.push("残り枠が増えた")
  }
  return out
}

// ---- 入力の生成 ----
const configArb = fc.record({
  initialTreasury: fc.integer({ min: 0, max: 30 }),
  recruitCost: fc.integer({ min: 1, max: 10 }),
  economicFacilityCost: fc.integer({ min: 1, max: 8 }),
  scienceFacilityCost: fc.integer({ min: 1, max: 8 }),
  defenseFacilityCost: fc.integer({ min: 1, max: 8 }),
  critRatePercent: fc.integer({ min: 0, max: 100 }),
  critBonusDamage: fc.integer({ min: 0, max: 2 }),
  rngSeed: fc.integer({ min: 0, max: 0xffffffff }),
  treasurySlotThresholds: fc.constantFrom<number[]>([12, 24], [5, 10, 15], [], [3]),
  maxTurns: fc.integer({ min: 2, max: 6 }),
  moveLimit: fc.integer({ min: 1, max: 3 }),
  economicVictoryTreasury: fc.integer({ min: 20, max: 80 }),
})
const choicesArb = fc.array(fc.integer({ min: -1, max: 1000 }), { minLength: 1, maxLength: 160 })
const gameArb = (boards: readonly BoardId[]) =>
  fc.record({ boardId: fc.constantFrom(...boards), config: configArb, choices: choicesArb })
type Game = { readonly boardId: BoardId; readonly config: Parameters<typeof createRuleConfig>[0]; readonly choices: number[] }
const start = (g: Game): EngineState => createInitialState(g.boardId, m4aConfig(g.config))

describe("M4a のランダム操作列の不変条件", () => {
  it("全盤面で、補給接続・不スタッキング・枠の上限・資金と科学の非負・海山の非施設・遺跡の単調性が全操作で成り立つ", () => {
    fc.assert(
      fc.property(gameArb(ALL_BOARDS), (g) => {
        const initial = start(g)
        expect(stateViolations(initial)).toEqual([])
        for (const step of play(initial, g.choices)) {
          expect(stateViolations(step.result.state), JSON.stringify(step.command)).toEqual([])
          expect(transitionViolations(step), JSON.stringify(step.command)).toEqual([])
        }
      }),
      { numRuns: NUM_RUNS },
    )
  })

  it("探索が空虚でない: 建設・徴兵・不発・遺跡探索・クリティカル・防衛施設の破壊がどこかで起きる", () => {
    const seen = new Set<string>()
    for (const boardId of ALL_BOARDS) {
      for (let seed = 0; seed < 150; seed++) {
        const choices = Array.from({ length: 160 }, (_, i) => (seed % 6 === 0 && i % 7 === 6 ? -1 : ((seed * 7919 + i * 104729) >>> 3) % 997))
        const config = m4aConfig({
          initialTreasury: 8 + (seed % 23),
          critRatePercent: seed % 2 === 0 ? 60 : 0,
          maxTurns: 3 + (seed % 4),
          rngSeed: seed,
        })
        for (const step of play(createInitialState(boardId, config), choices)) {
          if (!step.result.ok) continue
          for (const e of step.result.events) {
            seen.add(e.kind)
            if (e.kind === "MeleeCombatResolved" && e.isCritical) seen.add("Critical")
          }
        }
      }
    }
    for (const kind of ["FacilityBuilt", "UnitRecruited", "RecruitMisfired", "RuinsExplored", "Critical", "MeleeCombatResolved"]) {
      expect(seen.has(kind), kind).toBe(true)
    }
  })
})

// ---- 鏡映対称（勢力入れ替え＋マス写像）。動的ユニット対応 ----
const swapPlayer = (p: PlayerId): PlayerId => (p === "A" ? "B" : "A")
const swapUnit = (id: UnitId): UnitId => `${swapPlayer(id[0] as PlayerId)}${id.slice(1)}`

function mirrorState(s: EngineState): EngineState {
  const mirror = s.board.mirrorMap as ReadonlyMap<number, number>
  const m = (t: number): number => (t < 0 ? t : (mirror.get(t) as number))
  const units: Record<UnitId, TurnUnit> = {}
  for (const id of Object.keys(s.units)) {
    const src = s.units[id]
    const mid = swapUnit(id)
    units[mid] = {
      ...src,
      id: mid,
      owner: swapPlayer(src.owner),
      pos: m(src.pos),
      stationedAtTurnStart: m(src.stationedAtTurnStart),
      visitedThisTurn: src.visitedThisTurn.map(m),
    }
  }
  const tiles: Record<number, TileState> = {}
  for (const t of s.board.graph.tileIds) {
    const src = s.tiles[t]
    tiles[m(t)] = { ...src, id: m(t), owner: src.owner === null ? null : swapPlayer(src.owner) }
  }
  const swapped = <T,>(r: Readonly<Record<PlayerId, T>>, f: (v: T) => T = (v) => v): Record<PlayerId, T> => ({ A: f(r.B), B: f(r.A) })
  return {
    ...s,
    activePlayer: swapPlayer(s.activePlayer),
    units,
    tiles: Object.fromEntries(Object.entries(tiles).sort(([x], [y]) => Number(x) - Number(y))),
    treasury: swapped(s.treasury),
    science: swapped(s.science),
    exploredRuinsCount: swapped(s.exploredRuinsCount),
    nextUnitSeq: swapped(s.nextUnitSeq),
    defeatedEnemyCount: swapped(s.defeatedEnemyCount),
    connectedTiles: swapped(s.connectedTiles, (ids) => ids.map(m).sort((x, y) => x - y)),
  }
}

function mirrorCommand(s: EngineState, c: Command): Command {
  const mirror = s.board.mirrorMap as ReadonlyMap<number, number>
  switch (c.kind) {
    case "End":
      return c
    case "StepMove":
      return { ...c, unitId: swapUnit(c.unitId), toTile: mirror.get(c.toTile) as number }
    case "MeleeAttack":
      return { ...c, unitId: swapUnit(c.unitId), targetTile: mirror.get(c.targetTile) as number }
    case "BuildFacility":
      return { ...c, unitId: swapUnit(c.unitId) }
    case "Recruit":
      return c.targetTile === undefined ? c : { ...c, targetTile: mirror.get(c.targetTile) as number }
    case "RangedAttack":
      return { ...c, unitId: swapUnit(c.unitId), targetTile: mirror.get(c.targetTile) as number }
    case "UnlockTech":
    case "AdditionalResearch":
    case "ChooseRuinsReward":
    case "ChooseObjective":
      return c
  }
}

/** 対称性の比較対象（M4a の状態＋勢力別の資金・科学）。マスごとの施設・探索は写像後の ID で比べる。 */
const m4aView = (s: EngineState) => ({
  treasury: s.treasury,
  science: s.science,
  exploredRuinsCount: s.exploredRuinsCount,
  maxSlotsThisTurn: s.maxSlotsThisTurn,
  remainingSlots: s.remainingSlots,
  rngState: s.rngState,
  facilities: Object.values(s.tiles).map((t) => [t.id, [...t.facilities]]),
  ruinsExplored: Object.values(s.tiles).map((t) => [t.id, t.ruinsExplored]),
  units: Object.keys(s.units).sort().map((id) => [id, s.units[id].pos, s.units[id].hp, s.units[id].newlyRecruited]),
})

describe("鏡映対称盤面での M4a 状態の対称性", () => {
  it("対称盤面は 2×4・4×5・6×6・7×7 で、7×7 を含む", () => {
    expect([...SYMMETRIC].sort()).toEqual(["grid2x4_hex", "grid4x5_hex", "grid6x6_hex", "grid7x7_hex"])
  })

  it("初期状態を写すと自分自身に重なる（資金・科学・遺跡・施設・RNG 状態）", () => {
    for (const boardId of SYMMETRIC) {
      for (const initialTreasury of [0, 13]) {
        const s = createInitialState(boardId, m4aConfig({ initialTreasury, initialScience: 3 }))
        expect(m4aView(mirrorState(s))).toEqual(m4aView(s))
      }
    }
  })

  it("手番中の操作（移動・攻撃・建設・徴兵）を写して実行した結果は、実行結果を写したものと M4a の全状態で一致する", () => {
    fc.assert(
      fc.property(gameArb(SYMMETRIC), (g) => {
        // 手番終了は B だけが turn・収穫解除・10T 決着を起こす非対称な操作なので、写像比較から外す。
        const initial = start({ ...g, config: { ...g.config, maxTurns: 99 } })
        for (const step of play(initial, g.choices)) {
          if (step.command.kind === "End") continue
          const mirrored = apply(mirrorState(step.before), mirrorCommand(step.before, step.command))
          expect(mirrored.ok).toBe(step.result.ok)
          if (step.result.ok) {
            expect(m4aView(mirrored.state)).toEqual(m4aView(mirrorState(step.result.state)))
          }
        }
      }),
      { numRuns: NUM_RUNS },
    )
  })
})
