// M5b-T01: fast-check による AI の性質検査。
//   ① 情報非干渉: 観測者に見えない情報（未探索マスの地形・特徴・施設・領有、探索済みで視界外のマスの真状態、1 歩外の外の敵部隊・
//      消滅、視界外の敵新兵の newlyRecruited、相手の資金・科学・接続・遺跡、PRNG・相手の霧記憶など非公開状態）を書き換えても、
//      buildAiDecisionContext と decideAiCommand の結果が完全に一致する。視界内の変化では判断材料が変わる（正対照）。
//   ② 合法性・停止性: ランダムな盤面・設定・プロファイル・シードでの AI 対局が、拒否は未探索マスの通行不能だけで、
//      全手番が上限内に終わり、状態の不変条件を壊さない。
// 根拠: docs/handoffs/tasks/M5b-T01-core-ai.md §2-2、docs/decisions/decision-log.md §11（M5b-01・M5b-05）。
import fc from "fast-check"
import { describe, expect, it } from "vitest"
import {
  AI_PROFILES,
  MAX_AI_STEPS_PER_TURN,
  applyCommand,
  buildAiDecisionContext,
  canBuildFacility,
  createInitialState,
  decideAiCommand,
  endPlayerTurn,
  getAvailableAttacks,
  getAvailableMoves,
  getAvailableRangedTargets,
  projectObservation,
  runAiTurn,
  simulateAiMatch,
  validateAdditionalResearch,
  validateRecruitUnit,
  validateUnlockTech,
} from "../../src/core/engine.ts"
import type { AiProfile, EngineState } from "../../src/core/engine.ts"
import { createRuleConfig } from "../../src/core/ruleset.ts"
import { FACILITY_TYPES, LAND_FEATURES, PLAYER_IDS, TECH_IDS, otherPlayer, sortedUnitIds } from "../../src/core/types.ts"
import type { BoardId, FacilityType, PlayerId, Terrain, TileId, TileState, TurnUnit, UnitCommand, UnitId } from "../../src/core/types.ts"

const NUM_RUNS = 60
const BOARDS: readonly BoardId[] = ["grid2x4_hex", "grid3x3_hex", "grid4x5_hex", "grid7x7_hex"]
const TERRAINS: readonly Terrain[] = ["Land", "Sea", "Mountain"]

type Command = UnitCommand | { readonly kind: "End" }

function legalCommands(state: EngineState): Command[] {
  // M5c: 遺跡報酬の選択フェーズ（既定設定で起こる）では、選択だけが合法手。
  if (state.phase === "RuinsRewardChoice") return [{ kind: "ChooseRuinsReward", choiceIndex: 0 }]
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
  if (validateRecruitUnit(state).ok) commands.push({ kind: "Recruit" })
  commands.push({ kind: "End" })
  return commands
}

/** 合法手だけをたどった進行中の局面（決着したら直前の局面）。 */
function reach(board: BoardId, seed: number, treasury: number, choices: readonly number[]): EngineState {
  let state = createInitialState(board, createRuleConfig({ rngSeed: seed, initialTreasury: treasury }))
  for (const choice of choices) {
    const legal = legalCommands(state)
    const command = legal[choice % legal.length]
    const result = command.kind === "End" ? endPlayerTurn(state) : applyCommand(state, command)
    if (result.state.status === "Finished") break
    state = result.state
  }
  return state
}

/** 決定論の小さな擬似乱数（テストの書き換え値の生成用）。 */
function lcg(seed: number): () => number {
  let x = seed >>> 0 || 1
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0
    return x
  }
}

/**
 * 観測者 p（手番勢力）に見えない情報だけを書き換えた状態を返す。
 * 視界内（Visible）のマス・観測できる部隊・自軍の情報・公開情報（技術・撃破数・行動枠・ターン）は触らない。
 */
function perturbHidden(s: EngineState, p: PlayerId, seed: number): EngineState {
  const rand = lcg(seed)
  const pick = <T>(xs: readonly T[]): T => xs[rand() % xs.length]
  const q = otherPlayer(p)
  const o = projectObservation(s, p)
  const visible = new Set(o.visibleTiles)
  const sight = new Set(o.unitSightTiles)

  const tiles: Record<TileId, TileState> = { ...s.tiles }
  for (const t of s.board.graph.tileIds) {
    if (visible.has(t)) continue
    const tile = s.tiles[t]
    // p の領有マスは常に視界内なので、ここでは p 以外の領有だけを入れる（p の視界を変えない）。
    const owner = pick<PlayerId | null>([null, q])
    const facilities = FACILITY_TYPES.filter(() => rand() % 2 === 0) as FacilityType[]
    const mutable = { owner, traffic: rand() % 5, hasRoad: rand() % 2 === 0, harvestedThisTurn: rand() % 2 === 0, ruinsExplored: rand() % 2 === 0, facilities }
    tiles[t] =
      o.tiles[t].visibility === "Unexplored"
        ? { ...tile, ...mutable, terrain: pick(TERRAINS), feature: pick(LAND_FEATURES) }
        : { ...tile, ...mutable }
  }

  const units: Record<UnitId, TurnUnit> = { ...s.units }
  const occupied = new Set(Object.values(s.units).filter((u) => u.hp > 0).map((u) => u.pos))
  const hiddenFree = s.board.graph.tileIds.filter((t) => !sight.has(t) && !occupied.has(t))
  for (const id of sortedUnitIds(s.units)) {
    const u = s.units[id]
    if (u.owner === p) continue
    // 敵部隊の手番中の項目（移動力・行動済み）は観測に出ない。
    let next: TurnUnit = { ...u, mp: rand() % 3, actedThisTurn: rand() % 2 === 0 }
    if (u.hp > 0 && !visible.has(u.pos)) next = { ...next, newlyRecruited: rand() % 2 === 0 }
    if (u.hp > 0 && !sight.has(u.pos)) {
      const mode = rand() % 3
      if (mode === 0) next = { ...next, hp: 1 + (rand() % s.config.initialHp) }
      else if (mode === 1) next = { ...next, hp: 0, pos: s.config.offBoardTileId }
      else if (hiddenFree.length > 0) {
        const to = pick(hiddenFree)
        hiddenFree.splice(hiddenFree.indexOf(to), 1)
        next = { ...next, pos: to, stationedAtTurnStart: to }
      }
    }
    units[id] = next
  }

  return {
    ...s,
    tiles,
    units,
    treasury: { ...s.treasury, [q]: rand() % 40 },
    science: { ...s.science, [q]: rand() % 40 },
    exploredRuinsCount: { ...s.exploredRuinsCount, [q]: rand() % 4 },
    nextUnitSeq: { ...s.nextUnitSeq, [q]: s.nextUnitSeq[q] + (rand() % 3) },
    connectedTiles: { ...s.connectedTiles, [q]: s.board.graph.tileIds.filter(() => rand() % 2 === 0) },
    rngState: rand(),
    fog: { ...s.fog, [q]: { exploredTiles: [], snapshots: {} } },
  }
}

const boardArb = fc.constantFrom(...BOARDS)
const choicesArb = fc.array(fc.nat({ max: 400 }), { minLength: 0, maxLength: 40 })
const profileArb = fc.constantFrom<AiProfile>(...AI_PROFILES)

describe("M5b-T01: AI 情報非干渉（fast-check）", () => {
  it("aiNonInterferenceTest: 視界外の情報を書き換えても AI のコンテキストと判断は完全一致する", () => {
    fc.assert(
      fc.property(boardArb, fc.nat(), fc.nat({ max: 30 }), choicesArb, fc.nat(), (board, seed, treasury, choices, perturbSeed) => {
        const s = reach(board, seed, treasury, choices)
        const p = s.activePlayer
        const t = perturbHidden(s, p, perturbSeed)
        const ctxS = buildAiDecisionContext(s, p, [])
        const ctxT = buildAiDecisionContext(t, p, [])
        expect(JSON.stringify(ctxT)).toBe(JSON.stringify(ctxS))
        for (const profile of AI_PROFILES) {
          expect(JSON.stringify(decideAiCommand(ctxT, profile))).toBe(JSON.stringify(decideAiCommand(ctxS, profile)))
        }
      }),
      { numRuns: NUM_RUNS * 2 },
    )
  })

  it("aiNonInterferenceBlockedTest: 記憶した通行不能マスを渡しても、視界外の書き換えに対する非干渉は保たれる", () => {
    fc.assert(
      fc.property(boardArb, fc.nat(), choicesArb, fc.nat(), fc.array(fc.nat({ max: 48 }), { maxLength: 4 }), (board, seed, choices, perturbSeed, blocked) => {
        const s = reach(board, seed, 10, choices)
        const p = s.activePlayer
        const t = perturbHidden(s, p, perturbSeed)
        for (const profile of AI_PROFILES) {
          const a = decideAiCommand(buildAiDecisionContext(s, p, blocked), profile)
          const b = decideAiCommand(buildAiDecisionContext(t, p, blocked), profile)
          expect(b).toEqual(a)
        }
      }),
      { numRuns: NUM_RUNS },
    )
  })

  it("aiVisibleChangeControlTest: 正対照 — 視界内の敵部隊の HP・自軍経済の変化はコンテキストを変え、判断を変えうる", () => {
    // 7×7 霧あり。A1（HP2）を B 首都隣へ置き、B0（45）の HP を変える（HP4 なら反撃で自滅するので攻めず、HP2 なら撃破できるので攻める）。
    const base = createInitialState("grid7x7_hex", createRuleConfig())
    const units: Record<UnitId, TurnUnit> = { ...base.units, A1: { ...base.units.A1, pos: 37, hp: 2, visitedThisTurn: [37], stationedAtTurnStart: 37 } }
    const near: EngineState = { ...base, units }
    const weak: EngineState = { ...near, units: { ...units, B0: { ...units.B0, hp: 2 } } }
    const ctxNear = buildAiDecisionContext(near)
    const ctxWeak = buildAiDecisionContext(weak)
    expect(ctxNear.observation.units.B0).toBeDefined()
    expect(JSON.stringify(ctxWeak)).not.toBe(JSON.stringify(ctxNear))
    expect(decideAiCommand(ctxWeak, "balanced").command).toEqual({ kind: "MeleeAttack", unitId: "A1", targetTile: 45 })
    expect(decideAiCommand(ctxNear, "balanced").command).not.toEqual({ kind: "MeleeAttack", unitId: "A1", targetTile: 45 })
    const rich: EngineState = { ...base, treasury: { ...base.treasury, A: 30 } }
    expect(JSON.stringify(buildAiDecisionContext(rich))).not.toBe(JSON.stringify(buildAiDecisionContext(base)))
  })
})

/** 状態の不変条件の違反（空なら満たす）。 */
function stateViolations(s: EngineState): string[] {
  const out: string[] = []
  const g = s.board.graph
  const positions = new Set<TileId>()
  for (const u of Object.values(s.units)) {
    if (u.hp <= 0) continue
    if (u.hp > s.config.initialHp) out.push(`${u.id} の HP ${u.hp} が上限超え`)
    if (!g.hasTile(u.pos)) out.push(`${u.id} が盤外 ${u.pos}`)
    else if (g.getTerrain(u.pos) === "Mountain") out.push(`${u.id} が山 ${u.pos}`)
    if (positions.has(u.pos)) out.push(`${u.id} が他部隊と重なる ${u.pos}`)
    positions.add(u.pos)
    if (u.mp < 0 || u.mp > s.config.moveLimit) out.push(`${u.id} の移動力 ${u.mp} が範囲外`)
  }
  if (s.remainingSlots < 0) out.push(`行動枠が負 ${s.remainingSlots}`)
  for (const p of PLAYER_IDS) {
    if (s.treasury[p] < 0) out.push(`${p} の資金が負`)
    if (s.science[p] < 0) out.push(`${p} の科学が負`)
  }
  if (s.turn > s.config.maxTurns) out.push(`ターン ${s.turn} が上限超え`)
  return out
}

describe("M5b-T01: AI 対局の合法性・停止性（fast-check）", () => {
  it("aiMatchLegalityPropertyTest: ランダムな盤面・設定・プロファイル・シードの対局で不正状態・無限ループが起きない", () => {
    fc.assert(
      fc.property(
        boardArb,
        profileArb,
        profileArb,
        fc.nat(),
        fc.boolean(),
        fc.nat({ max: 20 }),
        (board, a, b, seed, fogEnabled, treasury) => {
          let state = createInitialState(board, createRuleConfig({ rngSeed: seed, fogEnabled, initialTreasury: treasury }))
          let turns = 0
          while (state.status !== "Finished") {
            const player = state.activePlayer
            const outcome = runAiTurn(state, { profile: player === "A" ? a : b })
            expect(outcome.steps.length).toBeLessThanOrEqual(MAX_AI_STEPS_PER_TURN)
            for (const step of outcome.steps) {
              expect(step.advanced).toBe(true)
              expect(step.fallback).toBe(false)
              for (const r of step.rejections) expect(r.reason).toBe("ImpassableTerrain")
              if (!fogEnabled) expect(step.rejections).toEqual([])
              expect(stateViolations(step.state)).toEqual([])
            }
            expect(outcome.state.status === "Finished" || outcome.state.activePlayer !== player).toBe(true)
            state = outcome.state
            turns += 1
            expect(turns).toBeLessThanOrEqual(state.config.maxTurns * 2)
          }
          expect(state.winner).not.toBe("NoWinner")
        },
      ),
      { numRuns: 40 },
    )
  })

  it("aiSimulateMatchPropertyTest: simulateAiMatch は任意のプロファイル組合せ・設定で決着し、決定論的", () => {
    fc.assert(
      fc.property(fc.constantFrom<BoardId>("grid4x5_hex", "grid7x7_hex"), profileArb, profileArb, fc.nat(), fc.boolean(), (board, a, b, seed, fogEnabled) => {
        const options = { boardId: board, config: { rngSeed: seed, fogEnabled }, profiles: { A: a, B: b } }
        const x = simulateAiMatch(options)
        expect(x.finished).toBe(true)
        expect(x.fallbacks).toBe(0)
        const y = simulateAiMatch(options)
        expect(y.decisions).toEqual(x.decisions)
        expect(y.state.winner).toBe(x.state.winner)
      }),
      { numRuns: 20 },
    )
  })
})
