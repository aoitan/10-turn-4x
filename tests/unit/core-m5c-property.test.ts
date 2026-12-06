// M5c-T02: fast-check による遺跡の選択式報酬の性質検査。
//   ① 情報非干渉（霧あり・選択フェーズ中）: 手番側が RuinsRewardChoice で待つ間に、提示候補の数・内容、保留キュー、非手番側の視界外の
//      マスの真状態、手番側の経済・遺跡数、乱数状態を任意に差し替えても、非手番側の projectObservation と buildAiDecisionContext・
//      decideAiCommand がバイト同一になる。逆対照として、決着後（status Finished）や霧なしでは差が出る。
//   ② 不変性・決定論: drawRuinsCandidates は pool.length <= count なら乱数を消費せずプールをそのまま返し、pool.length > count なら
//      重複なし・決定論で、乱数をちょうど count 回進める。
// 根拠: docs/handoffs/tasks/M5c-T02-core-ai.md §1-5、docs/decisions/decision-log.md §12（M5c-02・M5c-03・M5c-05）。
import fc from "fast-check"
import { describe, expect, it } from "vitest"
import {
  AI_PROFILES,
  buildAiDecisionContext,
  computeVisibleTiles,
  createInitialState,
  decideAiCommand,
  drawRuinsCandidates,
  endPlayerTurn,
  projectObservation,
} from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { nextRngUint32 } from "../../src/core/rng.ts"
import { M5C_RULE_CONFIG, createRuleConfig } from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import { FACILITY_TYPES } from "../../src/core/types.ts"
import type { PendingRuinsChoice, PlayerId, RuinsRewardOption, TileId, TileState, UnitId } from "../../src/core/types.ts"
import { craft, ok } from "./helpers/m4a-craft.ts"

const NUM_RUNS = 80

/** 遺跡に部隊を置いた A の手番を終え、選択フェーズに入った状態（7×7）。 */
const LAYOUTS: readonly Readonly<Record<UnitId, { pos: TileId }>>[] = [
  { A1: { pos: 7 } },
  { A0: { pos: 21 }, A1: { pos: 7 } },
  { A0: { pos: 21 } },
  { A0: { pos: 8 }, A1: { pos: 7 } },
]

function choiceState(layout: number, seed: number, overrides: Partial<RuleConfig> = {}): EngineState {
  const base = createInitialState("grid7x7_hex", createRuleConfig({ ...M5C_RULE_CONFIG, rngSeed: seed, ...overrides }))
  const state = ok(endPlayerTurn(craft(base, { units: LAYOUTS[layout] }))).state
  if (state.phase !== "RuinsRewardChoice") throw new Error(`選択フェーズに入っていない: ${state.phase}`)
  return state
}

const optionArb: fc.Arbitrary<RuinsRewardOption> = fc.record({
  id: fc.string({ minLength: 1, maxLength: 8 }),
  label: fc.string({ maxLength: 8 }),
  effects: fc.record(
    { treasury: fc.integer({ min: 0, max: 50 }), science: fc.integer({ min: 0, max: 50 }), heal: fc.integer({ min: 0, max: 8 }) },
    { requiredKeys: [] },
  ),
  tags: fc.array(fc.constantFrom("economy", "science", "combat", "heal"), { maxLength: 3 }),
  tier: fc.integer({ min: 1, max: 3 }),
})

// 視界外のマスを B の領有にすると B 自身の視界が正当に広がる（B の情報であって秘匿対象ではない）ので、所有者は A か中立だけにする。
const tileMutationArb = fc.record({
  owner: fc.constantFrom<PlayerId | null>("A", null),
  traffic: fc.nat(9),
  hasRoad: fc.boolean(),
  harvestedThisTurn: fc.boolean(),
  ruinsExplored: fc.boolean(),
  facilities: fc.subarray([...FACILITY_TYPES]),
})

const secretArb = fc.record({
  queue: fc.array(fc.array(optionArb, { maxLength: 4 }), { minLength: 1, maxLength: 3 }),
  rngState: fc.nat({ max: 0xffffffff }),
  treasuryA: fc.nat(200),
  scienceA: fc.nat(200),
  ruinsA: fc.nat(5),
  tileMutations: fc.array(fc.tuple(fc.nat(48), tileMutationArb), { maxLength: 8 }),
})

type Secret = typeof secretArb extends fc.Arbitrary<infer T> ? T : never

/** 非手番側 viewer（B）に秘匿されるべき部分だけを差し替える。視界内のマスと霧の記憶・部隊は変えない。 */
function mutateSecret(state: EngineState, secret: Secret): EngineState {
  const visibleB = new Set(computeVisibleTiles(state.board, state.tiles, state.units, state.status, state.config, "B"))
  const tiles: Record<TileId, TileState> = { ...state.tiles }
  for (const [t, m] of secret.tileMutations) {
    if (visibleB.has(t) || tiles[t] === undefined || tiles[t].terrain !== "Land") continue
    tiles[t] = { ...tiles[t], ...m }
  }
  const head = state.pendingRuinsChoices[0]
  const pending: PendingRuinsChoice[] = secret.queue.map((candidates, i) => ({
    unitId: i === 0 ? head.unitId : "A0",
    tileId: i === 0 ? head.tileId : 21,
    candidates,
  }))
  return {
    ...state,
    tiles,
    pendingRuinsChoices: pending,
    rngState: secret.rngState,
    treasury: { ...state.treasury, A: secret.treasuryA },
    science: { ...state.science, A: secret.scienceA },
    exploredRuinsCount: { ...state.exploredRuinsCount, A: secret.ruinsA },
  }
}

const bView = (s: EngineState): string => JSON.stringify(projectObservation(s, "B"))
const bContext = (s: EngineState): string => JSON.stringify(buildAiDecisionContext(s, "B"))
const bDecisions = (s: EngineState): string =>
  JSON.stringify(AI_PROFILES.map((profile) => decideAiCommand(buildAiDecisionContext(s, "B"), profile)))

describe("M5c-T02: 情報非干渉（霧あり・選択フェーズ中、M5c-03・M5c-05）", () => {
  it("ruinsNonInterferenceTest: 秘匿部分を差し替えても非手番側の観測・AI 入力・AI 決定はバイト同一", () => {
    fc.assert(
      fc.property(fc.nat(LAYOUTS.length - 1), fc.nat(1000), secretArb, (layout, seed, secret) => {
        const state = choiceState(layout, seed)
        const mutated = mutateSecret(state, secret)
        expect(bView(mutated)).toBe(bView(state))
        expect(bContext(mutated)).toBe(bContext(state))
        expect(bDecisions(mutated)).toBe(bDecisions(state))
        const o = projectObservation(mutated, "B")
        expect(o.phase).toBe("PlayerTurn")
        expect(o.pendingRuinsChoice).toBeNull()
      }),
      { numRuns: NUM_RUNS },
    )
  })

  it("ruinsNonInterferenceFinishedControlTest: 逆対照として、決着後は保留・経済の差し替えが観測に現れる", () => {
    fc.assert(
      fc.property(fc.nat(LAYOUTS.length - 1), fc.nat(1000), secretArb, (layout, seed, secret) => {
        const state = { ...choiceState(layout, seed), status: "Finished" as const }
        const mutated = mutateSecret(state, { ...secret, treasuryA: state.treasury.A + 1 + secret.treasuryA })
        expect(bView(mutated)).not.toBe(bView(state))
      }),
      { numRuns: 30 },
    )
  })

  it("ruinsNonInterferenceNoFogControlTest: 逆対照として、霧なしでは保留候補の差し替えが相手の観測に現れる", () => {
    fc.assert(
      fc.property(fc.nat(LAYOUTS.length - 1), fc.nat(1000), secretArb, (layout, seed, secret) => {
        const state = choiceState(layout, seed, { fogEnabled: false })
        const marker: RuinsRewardOption = { id: "marker", label: "marker", effects: { treasury: 99 } }
        const mutated = mutateSecret(state, { ...secret, queue: [[marker, ...(secret.queue[0] ?? [])]] })
        const o = projectObservation(mutated, "B")
        expect(o.phase).toBe("RuinsRewardChoice")
        expect(o.pendingRuinsChoice?.candidates[0]).toEqual(marker)
        expect(bView(mutated)).not.toBe(bView(state))
      }),
      { numRuns: 30 },
    )
  })
})

describe("M5c-T02: 抽選の不変性・決定論（M5c-02）", () => {
  const poolArb = fc.uniqueArray(optionArb, { selector: (o) => o.id, minLength: 0, maxLength: 8 })

  it("drawNoConsumePropertyTest: pool.length <= count なら乱数状態は不変で、プールをそのまま返す", () => {
    fc.assert(
      fc.property(poolArb, fc.integer({ min: 0, max: 4 }), fc.nat({ max: 0xffffffff }), (pool, extra, rng) => {
        const count = Math.max(1, pool.length + extra)
        const out = drawRuinsCandidates(pool, count, rng)
        expect(out.nextRngState).toBe(rng)
        expect(out.candidates).toEqual(pool)
      }),
      { numRuns: NUM_RUNS },
    )
  })

  it("drawDeterministicPropertyTest: pool.length > count なら重複なし・決定論・乱数をちょうど count 回進め、入力を変えない", () => {
    fc.assert(
      fc.property(
        poolArb.filter((p) => p.length >= 2),
        fc.nat({ max: 0xffffffff }),
        fc.integer({ min: 1, max: 7 }),
        (pool, rng, rawCount) => {
          const count = Math.min(rawCount, pool.length - 1)
          const snapshot = JSON.stringify(pool)
          const x = drawRuinsCandidates(pool, count, rng)
          const y = drawRuinsCandidates(pool, count, rng)
          expect(y).toEqual(x)
          expect(x.candidates).toHaveLength(count)
          expect(new Set(x.candidates.map((c) => c.id)).size).toBe(count)
          for (const c of x.candidates) expect(pool).toContain(c)
          let expected = rng
          for (let i = 0; i < count; i++) expected = nextRngUint32(expected).nextState
          expect(x.nextRngState).toBe(expected)
          expect(JSON.stringify(pool)).toBe(snapshot)
        },
      ),
      { numRuns: NUM_RUNS },
    )
  })

  it("ruinsChoiceRngInvariantPropertyTest: 候補1件の既定設定では、選択フェーズへの突入と選択で乱数状態が変わらない", () => {
    fc.assert(
      fc.property(fc.nat(LAYOUTS.length - 1), fc.nat({ max: 0xffffffff }), (layout, seed) => {
        const state = choiceState(layout, seed)
        expect(state.rngState).toBe(seed >>> 0)
        for (const pending of state.pendingRuinsChoices) expect(pending.candidates).toHaveLength(1)
      }),
      { numRuns: 30 },
    )
  })
})
