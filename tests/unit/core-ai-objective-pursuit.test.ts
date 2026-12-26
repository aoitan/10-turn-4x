// #4・#9: お題を狙う heuristic AI（AiDecisionContext.pursueObjective）。
// 同じ局面で「お題を狙う／狙わない」の先頭の手が変わることを、お題の種類ごとに 1 局面ずつ確かめる。
// 狙わない側（既定）の手が従来と同じであること、達成済み・相手のお題では手が変わらないことも確かめる。
import { describe, expect, it } from "vitest"
import { decideAiCommand, rankAiCandidates } from "../../src/core/ai.ts"
import type { AiDecisionContext } from "../../src/core/ai.ts"
import { buildAiDecisionContext } from "../../src/core/ai-runner.ts"
import { DEFAULT_OBJECTIVE_POOL, createInitialState } from "../../src/core/engine.ts"
import { CORE_ISLAND_MANIFESTS } from "../../src/core/islands/index.ts"
import { instantiateObjectiveCard } from "../../src/core/objectives.ts"
import { freezeState } from "../../src/core/resolver.ts"
import { M15_RULE_CONFIG } from "../../src/core/ruleset.ts"
import type { EngineState } from "../../src/core/validation.ts"
import type { ObjectiveId, PlayerObjectiveState, TileId } from "../../src/core/types.ts"
import { playSimMatch } from "../../src/sim/policies.ts"
import type { RuleSweepVariant } from "../../src/sim/types.ts"

// grid6x6_hex（M15 設定）: A の首都 2、自領 {1, 2, 8}。B の首都 33、自領 {27, 33, 34}。
// 到達の指定マスは A なら 18、奪取の指定マスは A なら 24（6×6 の明示対称マス）。

function objectiveEntry(state: EngineState, id: ObjectiveId, completed = false): PlayerObjectiveState {
  const def = DEFAULT_OBJECTIVE_POOL.find((d) => d.id === id)
  if (def === undefined) throw new Error(`missing objective ${id}`)
  const chosen = instantiateObjectiveCard(def, state.board, "A", state.config)
  return {
    drawn: true,
    chosen,
    discarded: null,
    completed,
    completedTurn: completed ? 3 : null,
    vpBonusAwarded: completed ? chosen.vpBonus : 0,
  }
}

interface PositionSpec {
  /** 部隊 A1 の位置（A0 は首都 2 のまま）。 */
  readonly a1?: TileId
  /** 部隊 B0 の位置と HP。 */
  readonly b0?: TileId
  readonly b0Hp?: number
  readonly treasuryA?: number
}

/** T4 の A の手番で、A がお題 id を選んでいる局面。 */
function position(id: ObjectiveId, spec: PositionSpec = {}, completed = false): EngineState {
  const base = createInitialState("grid6x6_hex", M15_RULE_CONFIG)
  const units = { ...base.units }
  if (spec.a1 !== undefined) {
    units.A1 = { ...units.A1, pos: spec.a1, visitedThisTurn: [spec.a1], stationedAtTurnStart: spec.a1 }
  }
  if (spec.b0 !== undefined || spec.b0Hp !== undefined) {
    units.B0 = { ...units.B0, pos: spec.b0 ?? units.B0.pos, hp: spec.b0Hp ?? units.B0.hp }
  }
  return freezeState({
    ...base,
    turn: 4,
    activePlayer: "A",
    phase: "PlayerTurn",
    units,
    treasury: { ...base.treasury, A: spec.treasuryA ?? base.treasury.A },
    objectives: { A: objectiveEntry(base, id, completed), B: base.objectives!.B },
  })
}

function contexts(state: EngineState): { readonly blind: AiDecisionContext; readonly aware: AiDecisionContext } {
  const blind = buildAiDecisionContext(state, "A")
  return { blind, aware: { ...blind, pursueObjective: true } }
}

describe("お題を狙う AI: 同じ局面でお題あり・なしの先頭の手が変わる", () => {
  it("撃破: 狙わない AI は陸を広げ、狙う AI は隣の敵部隊を攻撃する", () => {
    const { blind, aware } = contexts(position("defeat", { a1: 12, b0: 18 }))
    expect(decideAiCommand(blind).command).toEqual({ kind: "StepMove", unitId: "A1", toTile: 6 })
    const top = decideAiCommand(aware)
    expect(top.command).toEqual({ kind: "MeleeAttack", unitId: "A1", targetTile: 18 })
    expect(top.reason).toContain("お題「撃破」")
  })

  it("撃破: 倒せる攻撃はお題の分だけ点が上がる（先頭は同じでも差がつく）", () => {
    const { blind, aware } = contexts(position("defeat", { b0: 7, b0Hp: 1 }))
    const b = decideAiCommand(blind)
    const a = decideAiCommand(aware)
    expect(b.command).toEqual({ kind: "MeleeAttack", unitId: "A0", targetTile: 7 })
    expect(a.command).toEqual(b.command)
    expect(a.score).toBeGreaterThan(b.score)
  })

  it("到達: 狙わない AI は首都の部隊で 3 を取り、狙う AI は指定マス 18 へ向かう 12 を取る", () => {
    const { blind, aware } = contexts(position("reach", { a1: 6 }))
    expect(decideAiCommand(blind).command).toEqual({ kind: "StepMove", unitId: "A0", toTile: 3 })
    const top = decideAiCommand(aware)
    expect(top.command).toEqual({ kind: "StepMove", unitId: "A1", toTile: 12 })
    expect(top.reason).toContain("お題「到達」")
  })

  it("奪取: 狙わない AI は 18 へ、狙う AI は指定マス 24 へ入る", () => {
    const { blind, aware } = contexts(position("capture", { a1: 25 }))
    expect(decideAiCommand(blind).command).toEqual({ kind: "StepMove", unitId: "A1", toTile: 18 })
    const top = decideAiCommand(aware)
    expect(top.command).toEqual({ kind: "StepMove", unitId: "A1", toTile: 24 })
    expect(top.reason).toContain("お題「奪取」")
  })

  it("少数精鋭: 狙わない AI は陸を広げ、狙う AI は施設を建てる", () => {
    const { blind, aware } = contexts(position("elite_few", { treasuryA: 20 }))
    expect(decideAiCommand(blind).command).toEqual({ kind: "StepMove", unitId: "A1", toTile: 6 })
    const top = decideAiCommand(aware)
    expect(top.command).toMatchObject({ kind: "BuildFacility", unitId: "A0" })
    expect(top.reason).toContain("お題「少数精鋭」")
  })
})

describe("お題を狙う AI: 効かない場合", () => {
  it("pursueObjective を省略した文脈と false の文脈は、候補の並びまで同じ", () => {
    for (const id of ["defeat", "reach", "capture", "elite_few"] as const) {
      const ctx = buildAiDecisionContext(position(id, { a1: 6, treasuryA: 20 }), "A")
      expect(rankAiCandidates({ ...ctx, pursueObjective: false })).toEqual(rankAiCandidates(ctx))
    }
  })

  it("達成済みのお題は狙わない（候補の並びが狙わない AI と同じ）", () => {
    const { blind, aware } = contexts(position("defeat", { a1: 12, b0: 18 }, true))
    expect(rankAiCandidates(aware)).toEqual(rankAiCandidates(blind))
  })

  it("相手のお題だけが違う 2 局面で、お題を狙う AI の判断は同じ（相手のお題を読まない）", () => {
    const s = position("reach", { a1: 6 })
    const b = createInitialState("grid6x6_hex", M15_RULE_CONFIG)
    const withOpp = (id: ObjectiveId): EngineState => {
      const def = DEFAULT_OBJECTIVE_POOL.find((d) => d.id === id)!
      const chosen = instantiateObjectiveCard(def, b.board, "B", b.config)
      return freezeState({
        ...s,
        objectives: { A: s.objectives!.A, B: { drawn: true, chosen, discarded: null, completed: false, completedTurn: null, vpBonusAwarded: 0 } },
      })
    }
    const c1 = { ...buildAiDecisionContext(withOpp("capture"), "A"), pursueObjective: true }
    const c2 = { ...buildAiDecisionContext(withOpp("elite_few"), "A"), pursueObjective: true }
    expect(rankAiCandidates(c1)).toEqual(rankAiCandidates(c2))
  })
})

describe("お題を狙う AI: シムの席ごとの切り替え", () => {
  const variant: RuleSweepVariant = {
    id: "objective-pursuit",
    group: "baseline",
    label: "お題を狙う AI",
    description: "お題有効の基準設定",
    fogEnabled: true,
    configOverrides: {},
  }

  it("heuristicPursueObjective を付けた対局が島で完走し、付けない対局と棋譜が変わる", () => {
    const island = { manifest: CORE_ISLAND_MANIFESTS.astral_sanctuary, civA: "astral_none", civB: "astral_none" }
    const blind = playSimMatch({ island, variant, seed: 42, policyA: "heuristic", policyB: "heuristic" })
    const aware = playSimMatch({ island, variant, seed: 42, policyA: "heuristic", policyB: "heuristic", heuristicPursueObjective: { A: true } })
    expect(aware.winner).not.toBe("NoWinner")
    expect(aware.objectivesSummary?.A.chosenId).not.toBeNull()
    expect(aware.commands).not.toEqual(blind.commands)
  })
})
