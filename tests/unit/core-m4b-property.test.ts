// M4b-T02c: fast-check による M4b の性質検査。技術解禁・追加研究・長距離攻撃を含むランダム操作列に対し、
// 不スタッキング・体力と行動枠の範囲・資金と科学の非負・海山の非領有/非施設・P5-10（海への進入は Navigation か seaPassable）・
// 技術状態の整合・中世解禁と科学勝利の同値・決着後の拒否、および鏡映対称盤面での M4b 状態の対称性を確かめる。
import fc from "fast-check"
import { describe, expect, it } from "vitest"
import {
  applyCommand,
  canBuildFacility,
  createInitialState,
  endPlayerTurn,
  getAvailableAttacks,
  getAvailableMoves,
  getAvailableRangedTargets,
  getAvailableRecruitTiles,
  validateAdditionalResearch,
  validateRecruitUnit,
  validateUnlockTech,
} from "../../src/core/engine.ts"
import type { CommandResult, EngineState } from "../../src/core/engine.ts"
import { BOARD_PRESETS, isMirrorSymmetric } from "../../src/core/map-graph.ts"
import { M5A_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import { FACILITY_TYPES, TECH_IDS, sortedUnitIds } from "../../src/core/types.ts"
import type { BoardId, PlayerId, TileState, TurnUnit, UnitCommand, UnitId, Winner } from "../../src/core/types.ts"

const NUM_RUNS = 100
const SYMMETRIC: readonly BoardId[] = (Object.keys(BOARD_PRESETS) as BoardId[]).filter((id) => isMirrorSymmetric(BOARD_PRESETS[id]))
const ALL_BOARDS: readonly BoardId[] = ["grid2x4_hex", "grid3x3_hex", "grid4x5_hex", "grid7x7_hex"]

type Command = UnitCommand | { readonly kind: "End" }

/** 手番勢力の合法手。技術解禁・追加研究・長距離攻撃を含める。 */
function legalCommands(state: EngineState): Command[] {
  const commands: Command[] = []
  for (const unitId of sortedUnitIds(state.units)) {
    for (const toTile of getAvailableMoves(state, unitId)) commands.push({ kind: "StepMove", unitId, toTile })
    for (const targetTile of getAvailableAttacks(state, unitId)) commands.push({ kind: "MeleeAttack", unitId, targetTile })
    for (const targetTile of getAvailableRangedTargets(state, unitId)) commands.push({ kind: "RangedAttack", unitId, targetTile })
    for (const facility of FACILITY_TYPES) {
      if (canBuildFacility(state, unitId, facility)) commands.push({ kind: "BuildFacility", unitId, facility })
    }
  }
  for (const tech of TECH_IDS) if (validateUnlockTech(state, tech).ok) commands.push({ kind: "UnlockTech", tech })
  if (validateAdditionalResearch(state).ok) commands.push({ kind: "AdditionalResearch" })
  if (validateRecruitUnit(state).ok) {
    const tiles = getAvailableRecruitTiles(state)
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

/** 状態そのものの M4b 不変条件。違反の説明を返す（空なら満たす）。 */
function stateViolations(s: EngineState): string[] {
  const out: string[] = []
  const alive = Object.values(s.units).filter((u) => u.hp > 0)
  const positions = alive.map((u) => u.pos)
  if (new Set(positions).size !== positions.length) out.push(`不スタッキング違反: ${positions}`)
  for (const u of Object.values(s.units)) {
    if (u.hp < 0 || u.hp > s.config.initialHp) out.push(`${u.id} の体力 ${u.hp} が範囲外`)
  }
  for (const p of ["A", "B"] as const) {
    if (s.treasury[p] < 0) out.push(`treasury[${p}] が負: ${s.treasury[p]}`)
    if (s.science[p] < 0) out.push(`science[${p}] が負: ${s.science[p]}`)
    // P5-10: Navigation 未解禁かつ seaPassable でない勢力は海マスに居ない。
    if (!s.config.seaPassable && !s.techs[p].includes("Navigation")) {
      for (const u of alive.filter((x) => x.owner === p)) {
        if (s.tiles[u.pos].terrain === "Sea") out.push(`${u.id} が Navigation なしで海 ${u.pos} にいる`)
      }
    }
    // 技術状態: TECH_IDS 昇順・重複なし、世界初解禁ターンが現在ターン以下。
    const order = s.techs[p].map((t) => TECH_IDS.indexOf(t))
    if (new Set(s.techs[p]).size !== s.techs[p].length) out.push(`techs[${p}] に重複`)
    if (order.some((v, i) => i > 0 && v <= order[i - 1])) out.push(`techs[${p}] が TECH_IDS 昇順でない: ${s.techs[p]}`)
    for (const t of s.techs[p]) {
      const first = s.techFirstUnlockedTurn[t]
      if (first === null || first > s.turn) out.push(`${t} の世界初解禁ターン ${first} が不整合（現在 ${s.turn}）`)
    }
    // 中世を持つなら必ず科学勝利で決着している。
    if (s.techs[p].includes("Medieval") && !(s.status === "Finished" && s.victoryReason === "ScienceVictory")) {
      out.push(`${p} が Medieval を持つが科学勝利で決着していない`)
    }
  }
  if (s.remainingSlots < 0 || s.remainingSlots > s.maxSlotsThisTurn) out.push(`remainingSlots ${s.remainingSlots} が上限 ${s.maxSlotsThisTurn} の範囲外`)
  for (const tile of Object.values(s.tiles)) {
    if (tile.terrain !== "Land") {
      if (tile.owner !== null) out.push(`非陸 ${tile.id} が領有された`)
      if (tile.facilities.length > 0) out.push(`非陸 ${tile.id} に施設がある`)
      if (tile.ruinsExplored) out.push(`非陸 ${tile.id} の遺跡が探索された`)
    }
    if (new Set(tile.facilities).size !== tile.facilities.length) out.push(`マス ${tile.id} の施設が重複`)
  }
  return out
}

/** 1操作の前後で成り立つ遷移不変条件。 */
function transitionViolations(step: Step): string[] {
  const out: string[] = []
  if (!step.result.ok) return [`合法手が拒否された: ${JSON.stringify(step.command)}`]
  const before = step.before
  const after = step.result.state
  for (const p of ["A", "B"] as const) {
    for (const t of before.techs[p]) if (!after.techs[p].includes(t)) out.push(`${p} の技術 ${t} が失われた`)
  }
  for (const t of TECH_IDS) {
    const b = before.techFirstUnlockedTurn[t]
    if (b !== null && after.techFirstUnlockedTurn[t] !== b) out.push(`${t} の世界初解禁ターンが変わった`)
  }
  if (step.command.kind === "UnlockTech" && step.command.tech !== "Medieval" && after.status !== "Playing") out.push("Medieval 以外の解禁で決着した")
  if (step.command.kind === "AdditionalResearch" && after.remainingSlots !== before.remainingSlots - 1) out.push("追加研究が枠を 1 消費していない")
  if (step.command.kind !== "End" && after.status === "Playing" && after.maxSlotsThisTurn !== before.maxSlotsThisTurn) out.push("手番中に maxSlotsThisTurn が変わった")
  return out
}

/** 決着後は、あらゆる種類のコマンドが GameFinished で拒否される。 */
function finishedRejectsEverything(s: EngineState): string[] {
  const out: string[] = []
  const unitId = sortedUnitIds(s.units)[0]
  const commands: Command[] = [
    { kind: "End" },
    { kind: "UnlockTech", tech: "Combat" },
    { kind: "AdditionalResearch" },
    { kind: "Recruit" },
    { kind: "StepMove", unitId, toTile: 0 },
    { kind: "MeleeAttack", unitId, targetTile: 0 },
    { kind: "RangedAttack", unitId, targetTile: 0 },
    { kind: "BuildFacility", unitId, facility: "Economic" },
  ]
  for (const c of commands) {
    const r = apply(s, c)
    if (r.ok || r.reason !== "GameFinished") out.push(`決着後に ${c.kind} が GameFinished で拒否されない`)
  }
  return out
}

// ---- 入力の生成 ----
const configArb = fc.record({
  initialTreasury: fc.integer({ min: 0, max: 30 }),
  initialScience: fc.integer({ min: 0, max: 20 }),
  recruitCost: fc.integer({ min: 1, max: 10 }),
  critRatePercent: fc.integer({ min: 0, max: 100 }),
  rngSeed: fc.integer({ min: 0, max: 0xffffffff }),
  maxTurns: fc.integer({ min: 2, max: 6 }),
  moveLimit: fc.integer({ min: 1, max: 3 }),
  combatTechCost: fc.integer({ min: 0, max: 8 }),
  navigationTechCost: fc.integer({ min: 0, max: 8 }),
  domesticTechCost: fc.integer({ min: 0, max: 8 }),
  medievalTechCost: fc.integer({ min: 0, max: 10 }),
  medievalRequiredTechs: fc.integer({ min: 0, max: 3 }),
  techSpreadDelayTurns: fc.integer({ min: 0, max: 3 }),
  domesticFacilityBonus: fc.integer({ min: 0, max: 2 }),
  additionalResearchCost: fc.integer({ min: 0, max: 6 }),
  researchFumbleRatePercent: fc.integer({ min: 0, max: 100 }),
  rangedAttackPower: fc.integer({ min: 1, max: 3 }),
  rangedCounterPower: fc.integer({ min: 1, max: 3 }),
  vpPerTech: fc.integer({ min: 0, max: 10 }),
  seaPassable: fc.boolean(),
})
const choicesArb = fc.array(fc.integer({ min: -1, max: 1000 }), { minLength: 1, maxLength: 160 })
const gameArb = (boards: readonly BoardId[]) =>
  fc.record({ boardId: fc.constantFrom(...boards), config: configArb, choices: choicesArb })
type Game = { readonly boardId: BoardId; readonly config: Parameters<typeof createRuleConfig>[0]; readonly choices: number[] }
const start = (g: Game): EngineState => createInitialState(g.boardId, createRuleConfig({ ...M5A_RULE_CONFIG, ...g.config }))

describe("M4b のランダム操作列の不変条件", () => {
  // M5c で既定は遺跡の選択式報酬を有効にしたので、M4b の操作列の検査は M5A_RULE_CONFIG（M5c 以前の既定）で行う。
  it("M4b 規定設定（M5A_RULE_CONFIG 基準）でも、全盤面・全操作で不変条件と遷移条件が成り立つ", () => {
    fc.assert(
      fc.property(fc.record({ boardId: fc.constantFrom(...ALL_BOARDS), seed: fc.integer({ min: 0, max: 0xffff }), choices: choicesArb }), (g) => {
        const initial = createInitialState(g.boardId, createRuleConfig({ ...M5A_RULE_CONFIG, rngSeed: g.seed, initialScience: 8, initialTreasury: 12 }))
        for (const step of play(initial, g.choices)) {
          expect(stateViolations(step.result.state), JSON.stringify(step.command)).toEqual([])
          expect(transitionViolations(step), JSON.stringify(step.command)).toEqual([])
        }
      }),
      { numRuns: NUM_RUNS },
    )
  })

  it("無作為の M4b 上書き設定でも、全盤面・全操作で不変条件と遷移条件が成り立ち、決着後は全操作が拒否される", () => {
    fc.assert(
      fc.property(gameArb(ALL_BOARDS), (g) => {
        const initial = start(g)
        expect(stateViolations(initial)).toEqual([])
        for (const step of play(initial, g.choices)) {
          expect(stateViolations(step.result.state), JSON.stringify(step.command)).toEqual([])
          expect(transitionViolations(step), JSON.stringify(step.command)).toEqual([])
          if (step.result.state.status === "Finished") {
            expect(finishedRejectsEverything(step.result.state)).toEqual([])
          }
        }
      }),
      { numRuns: NUM_RUNS },
    )
  })

  it("探索が空虚でない: 技術解禁・追加研究・長距離攻撃・科学勝利・技術伝播がどこかで起きる", () => {
    const seen = new Set<string>()
    for (const boardId of ALL_BOARDS) {
      for (let seed = 0; seed < 150; seed++) {
        const choices = Array.from({ length: 160 }, (_, i) => (seed % 6 === 0 && i % 7 === 6 ? -1 : ((seed * 7919 + i * 104729) >>> 3) % 997))
        const config = createRuleConfig({
          ...M5A_RULE_CONFIG,
          initialTreasury: 8 + (seed % 23),
          initialScience: 6 + (seed % 15),
          maxTurns: 4 + (seed % 4),
          medievalRequiredTechs: seed % 4 === 0 ? 0 : 2,
          techSpreadDelayTurns: seed % 3,
          researchFumbleRatePercent: 15 + (seed % 3) * 30,
          rngSeed: seed,
        })
        for (const step of play(createInitialState(boardId, config), choices)) {
          if (!step.result.ok) continue
          for (const e of step.result.events) {
            seen.add(e.kind)
            if (e.kind === "GameEnded" && e.victoryReason === "ScienceVictory") seen.add("ScienceVictory")
          }
        }
      }
    }
    for (const kind of ["TechUnlocked", "AdditionalResearchCompleted", "RangedCombatResolved", "TechSpread", "ScienceVictory"]) {
      expect(seen.has(kind), kind).toBe(true)
    }
  })
})

// ---- 鏡映対称（勢力入れ替え＋マス写像） ----
const swapPlayer = (p: PlayerId): PlayerId => (p === "A" ? "B" : "A")
const swapUnit = (id: UnitId): UnitId => `${swapPlayer(id[0] as PlayerId)}${id.slice(1)}`
const swapWinner = (w: Winner): Winner => (w === "WinnerA" ? "WinnerB" : w === "WinnerB" ? "WinnerA" : w)

function mirrorState(s: EngineState): EngineState {
  const mirror = s.board.mirrorMap as ReadonlyMap<number, number>
  const m = (t: number): number => (t < 0 ? t : (mirror.get(t) as number))
  const units: Record<UnitId, TurnUnit> = {}
  for (const id of Object.keys(s.units)) {
    const src = s.units[id]
    const mid = swapUnit(id)
    units[mid] = { ...src, id: mid, owner: swapPlayer(src.owner), pos: m(src.pos), stationedAtTurnStart: m(src.stationedAtTurnStart), visitedThisTurn: src.visitedThisTurn.map(m) }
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
    winner: swapWinner(s.winner),
    units,
    tiles: Object.fromEntries(Object.entries(tiles).sort(([x], [y]) => Number(x) - Number(y))),
    treasury: swapped(s.treasury),
    science: swapped(s.science),
    exploredRuinsCount: swapped(s.exploredRuinsCount),
    nextUnitSeq: swapped(s.nextUnitSeq),
    defeatedEnemyCount: swapped(s.defeatedEnemyCount),
    techs: swapped(s.techs),
    connectedTiles: swapped(s.connectedTiles, (ids) => ids.map(m).sort((x, y) => x - y)),
    vpBreakdown: s.vpBreakdown === null ? null : swapped(s.vpBreakdown),
  }
}

function mirrorCommand(s: EngineState, c: Command): Command {
  const mirror = s.board.mirrorMap as ReadonlyMap<number, number>
  switch (c.kind) {
    case "End":
    case "UnlockTech":
    case "AdditionalResearch":
    case "ChooseRuinsReward":
    case "ChooseObjective":
      return c
    case "StepMove":
      return { ...c, unitId: swapUnit(c.unitId), toTile: mirror.get(c.toTile) as number }
    case "MeleeAttack":
    case "RangedAttack":
      return { ...c, unitId: swapUnit(c.unitId), targetTile: mirror.get(c.targetTile) as number }
    case "BuildFacility":
      return { ...c, unitId: swapUnit(c.unitId) }
    case "Recruit":
      return c.targetTile === undefined ? c : { ...c, targetTile: mirror.get(c.targetTile) as number }
  }
}

/** 対称性の比較対象（M4b の状態＋勢力別の資金・科学・技術・決着）。マスごとの施設は写像後の ID で比べる。 */
const m4bView = (s: EngineState) => ({
  treasury: s.treasury,
  science: s.science,
  techs: s.techs,
  techFirstUnlockedTurn: s.techFirstUnlockedTurn,
  status: s.status,
  winner: s.winner,
  victoryReason: s.victoryReason,
  vpBreakdown: s.vpBreakdown,
  maxSlotsThisTurn: s.maxSlotsThisTurn,
  remainingSlots: s.remainingSlots,
  rngState: s.rngState,
  defeatedEnemyCount: s.defeatedEnemyCount,
  facilities: Object.values(s.tiles).map((t) => [t.id, [...t.facilities]]),
  owners: Object.values(s.tiles).map((t) => [t.id, t.owner]),
  units: Object.keys(s.units).sort().map((id) => [id, s.units[id].pos, s.units[id].hp, s.units[id].newlyRecruited]),
})

describe("鏡映対称盤面での M4b 状態の対称性", () => {
  it("対称盤面は 2×4・4×5・6×6・7×7 で、7×7 を含む", () => {
    expect([...SYMMETRIC].sort()).toEqual(["grid2x4_hex", "grid4x5_hex", "grid6x6_hex", "grid7x7_hex"])
  })

  it("初期状態を写すと自分自身に重なる（技術・科学・資金・RNG 状態）", () => {
    for (const boardId of SYMMETRIC) {
      const s = createInitialState(boardId, createRuleConfig({ initialTreasury: 13, initialScience: 7 }))
      expect(m4bView(mirrorState(s))).toEqual(m4bView(s))
    }
  })

  it("手番中の操作（技術解禁・追加研究・長距離攻撃・移動・近接・建設・徴兵）を写して実行した結果は、実行結果を写したものと一致する", () => {
    fc.assert(
      fc.property(gameArb(SYMMETRIC), (g) => {
        // 手番終了は B だけが turn・収穫解除・10T 決着・技術伝播を起こす非対称な操作なので、写像比較から外す。
        const initial = start({ ...g, config: { ...g.config, maxTurns: 99 } })
        for (const step of play(initial, g.choices)) {
          if (step.command.kind === "End") continue
          const mirrored = apply(mirrorState(step.before), mirrorCommand(step.before, step.command))
          expect(mirrored.ok).toBe(step.result.ok)
          if (step.result.ok) {
            expect(m4bView(mirrored.state)).toEqual(m4bView(mirrorState(step.result.state)))
          }
        }
      }),
      { numRuns: NUM_RUNS },
    )
  })

  it("対称盤面（7×7）で、固定シードの Combat 解禁が鏡映対称に一致する（科学・技術）", () => {
    const cfg = createRuleConfig({ initialScience: 20, initialTreasury: 20, rngSeed: 4242, researchFumbleRatePercent: 50 })
    const a = applyCommand(createInitialState("grid7x7_hex", cfg), { kind: "UnlockTech", tech: "Combat" })
    expect(a.ok).toBe(true)
    if (!a.ok) return
    const m = apply(mirrorState(createInitialState("grid7x7_hex", cfg)), { kind: "UnlockTech", tech: "Combat" })
    expect(m.ok).toBe(true)
    if (!m.ok) return
    expect(m4bView(m.state).science).toEqual(m4bView(mirrorState(a.state)).science)
    expect(m.state.techs).toEqual(mirrorState(a.state).techs)
  })
})
