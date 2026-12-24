// M15 F10（formal/f10_objectives.qnt・formal/witnesses/f10_witnesses.qnt）の MBT 適合テスト。
// Quint --mbt トレースと TLC Witness フィクスチャを実 TypeScript エンジン／観測射影／VP 計算と照合する。
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  DEFAULT_OBJECTIVE_POOL,
  applyCommand,
  chooseObjective,
  createInitialState,
  endPlayerTurn,
  projectObservation,
} from "../../src/core/engine.ts"
import { computeVpBreakdown } from "../../src/core/victory.ts"
import { freezeState } from "../../src/core/resolver.ts"
import { createRuleConfig } from "../../src/core/ruleset.ts"
import type { ObjectiveCard, PlayerObjectiveState } from "../../src/core/types.ts"

const ROOT = new URL("../..", import.meta.url).pathname
const TRACES_DIR = join(ROOT, "artifacts/f10-traces")
const FIXTURES_DIR = join(ROOT, "tests/mbt/fixtures/f10-witnesses")
const REQUIRE_TRACES = process.env["F10_FRESH"] === "1" || process.env["F10_REQUIRE_TRACES"] === "1"

function plain(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(plain)
  if (v !== null && typeof v === "object") {
    const obj = v as Record<string, unknown>
    if (Object.keys(obj).length === 1 && "#bigint" in obj) return Number(obj["#bigint"])
    return Object.fromEntries(Object.entries(obj).map(([k, x]) => [k, plain(x)]))
  }
  return v
}

function loadStates(file: string): Record<string, unknown>[] {
  const raw = JSON.parse(readFileSync(file, "utf8")) as { states: Record<string, unknown>[] }
  return raw.states.map((s) => {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(s)) {
      if (k === "#meta") continue
      out[k] = plain(v)
    }
    return out
  })
}

function makeCard(id: string): ObjectiveCard {
  const def = DEFAULT_OBJECTIVE_POOL.find((d) => d.id === id)
  if (def === undefined) throw new Error(`未知のお題 ID: ${id}`)
  return {
    id: def.id,
    title: def.title,
    summary: def.summary,
    timing: def.timing,
    condition: def.condition,
    targetTile: def.id === "reach" ? 18 : def.id === "capture" ? 24 : null,
    vpBonus: 12,
  }
}

function replayChoiceTrace(states: Record<string, unknown>[]): void {
  const config = createRuleConfig({ objectivesEnabled: true, objectiveDrawTurn: 3, objectiveCandidateCount: 2, objectiveVpBonus: 12, fogEnabled: true })
  // 初期状態（T2 B）まで進める。
  let engine = createInitialState("grid6x6_hex", config)
  for (let i = 0; i < 3; i++) {
    const r = endPlayerTurn(engine)
    expect(r.ok).toBe(true)
    if (r.ok) engine = r.state
  }
  expect(engine.turn).toBe(2)
  expect(engine.activePlayer).toBe("B")

  for (let i = 1; i < states.length; i++) {
    const prev = states[i - 1]!
    const cur = states[i]!
    const action = cur["lastAction"] as string
    if (action === "EndTurnDraw" || action === "EndTurn") {
      // 次の手番へ進める前に、モデルの候補が提示される場合は同じ候補に差し替えて TS の実動作を検証する。
      const slotsBefore = engine.remainingSlots
      const r = endPlayerTurn(engine)
      expect(r.ok).toBe(true)
      if (!r.ok) throw new Error("EndPlayerTurn failed")
      engine = r.state
      expect(engine.turn).toBe(cur["turn"])
      expect(engine.activePlayer).toBe(cur["active"])
      expect(engine.phase).toBe(cur["phase"])
      if (action === "EndTurnDraw") {
        expect(engine.pendingObjectiveChoice).not.toBeNull()
        const c0 = makeCard(cur["cand0"] as string)
        const c1 = makeCard(cur["cand1"] as string)
        engine = freezeState({
          ...engine,
          pendingObjectiveChoice: { player: engine.activePlayer, candidates: [c0, c1] },
        })
      } else {
        expect(engine.pendingObjectiveChoice).toBeNull()
        expect(slotsBefore).toBeGreaterThanOrEqual(0)
      }
    } else if (action === "RejectInvalid") {
      const before = engine
      const bad = applyCommand(engine, { kind: "ChooseObjective", choiceIndex: 99 })
      expect(bad.ok).toBe(false)
      if (!bad.ok) expect(bad.reason).toBe("InvalidObjectiveChoice")
      expect(bad.state).toBe(before)
    } else if (action === "Choose0" || action === "Choose1") {
      const idx = action === "Choose0" ? 0 : 1
      const slotsBefore = engine.remainingSlots
      const r = chooseObjective(engine, idx)
      expect(r.ok).toBe(true)
      if (!r.ok) throw new Error("ChooseObjective failed")
      engine = r.state
      expect(engine.phase).toBe("PlayerTurn")
      expect(engine.remainingSlots).toBe(slotsBefore)
      const who = cur["active"] as "A" | "B"
      const obj = engine.objectives?.[who]
      expect(obj?.drawn).toBe(true)
      expect(obj?.chosen?.id).toBe(cur[who === "A" ? "chosenA" : "chosenB"])
      expect(obj?.discarded?.id).toBe(cur[who === "A" ? "discardedA" : "discardedB"])
      expect(obj?.chosen?.id).not.toBe(obj?.discarded?.id)
    } else if (action === "Idle") {
      expect(prev["phase"]).toBe("PlayerTurn")
      expect(engine.phase).toBe("PlayerTurn")
    }
  }
}

function replayFogTrace(states: Record<string, unknown>[]): void {
  const base = createInitialState("grid6x6_hex", createRuleConfig({ objectivesEnabled: true, fogEnabled: true }))
  for (const s of states) {
    const finished = Boolean(s["finished"])
    const w1 = s["w1"] as Record<string, unknown>
    const w2 = s["w2"] as Record<string, unknown>
    const makeState = (w: Record<string, unknown>) => {
      const bObj: PlayerObjectiveState = {
        drawn: true,
        chosen: makeCard(w["bChosen"] as string),
        discarded: makeCard(w["bDiscarded"] as string),
        completed: Boolean(w["bCompleted"]),
        completedTurn: w["bCompleted"] ? 3 : null,
        vpBonusAwarded: w["bCompleted"] ? 12 : 0,
      }
      const isChoice = !finished && w["bPhase"] === "ObjectiveChoice"
      return freezeState({
        ...base,
        activePlayer: "B",
        status: finished ? "Finished" : "Playing",
        phase: finished ? "GameOver" : isChoice ? "ObjectiveChoice" : "PlayerTurn",
        pendingObjectiveChoice: isChoice ? { player: "B", candidates: [makeCard(w["bCand0"] as string), makeCard(w["bCand1"] as string)] } : null,
        objectives: {
          A: base.objectives!.A,
          B: bObj,
        },
      })
    }
    const obsA1 = projectObservation(makeState(w1), "A")
    const obsA2 = projectObservation(makeState(w2), "A")
    const obs1 = s["obs1"] as Record<string, unknown>
    const obs2 = s["obs2"] as Record<string, unknown>
    expect(obsA1.phase).toBe(obs1["shownPhase"])
    expect(obsA2.phase).toBe(obs2["shownPhase"])
    expect(obsA1.opponentObjective !== null).toBe(obs1["opponentShown"])
    expect(obsA2.opponentObjective !== null).toBe(obs2["opponentShown"])
    expect(obsA1.opponentObjective?.discarded ?? null).toBeNull()
    expect(obsA2.opponentObjective?.discarded ?? null).toBeNull()
    expect(obsA1.opponentObjective).toEqual(obsA2.opponentObjective)
    expect(obsA1.pendingObjectiveChoice).toBeNull()
    expect(obsA2.pendingObjectiveChoice).toBeNull()
  }
}

function replayVpTrace(states: Record<string, unknown>[]): void {
  const config = createRuleConfig({ objectivesEnabled: true, objectiveVpBonus: 12 })
  for (const s of states) {
    const baseVpA = s["baseVpA"] as number
    const baseVpB = s["baseVpB"] as number
    const objVpA = s["objVpA"] as number
    const objVpB = s["objVpB"] as number
    const vp = computeVpBreakdown(
      {},
      { A: [], B: [] },
      { A: baseVpA, B: baseVpB },
      { A: 0, B: 0 },
      config,
      {
        science: { A: 0, B: 0 },
        exploredRuinsCount: { A: 0, B: 0 },
        objectives: { A: objVpA, B: objVpB },
      },
    )
    expect(vp.A.objectives).toBe(objVpA)
    expect(vp.B.objectives).toBe(objVpB)
    expect(vp.A.total).toBe(s["totalVpA"])
    expect(vp.B.total).toBe(s["totalVpB"])
    if (s["stage"] === "Resolved") {
      const wantWinner = vp.A.total > vp.B.total ? "WinnerA" : vp.B.total > vp.A.total ? "WinnerB" : "Draw"
      expect(s["winner"]).toBe(wantWinner)
    }
  }
}

describe("M15 F10 モデルベース適合テスト（MBT）", () => {
  const witnessMap: Record<string, (states: Record<string, unknown>[]) => void> = {
    "W10-01": replayChoiceTrace,
    "W10-02": replayFogTrace,
    "W10-03": replayVpTrace,
    "W10-04": replayVpTrace,
  }

  for (const [name, runner] of Object.entries(witnessMap)) {
    const file = join(FIXTURES_DIR, `${name}.itf.json`)
    it.runIf(existsSync(file) || REQUIRE_TRACES)(`TLC Witness ${name} を TS エンジンで完全再生する`, () => {
      expect(existsSync(file), `${file} が未生成です（npm run quint:verify:f10 で生成）`).toBe(true)
      runner(loadStates(file))
    })
  }

  const tracesPresent = existsSync(TRACES_DIR)
  it.runIf(tracesPresent || REQUIRE_TRACES)("Quint --mbt トレース群（artifacts/f10-traces）を TS エンジンで完全再生する", () => {
    expect(tracesPresent, `${TRACES_DIR} がありません（npm run mbt:f10:traces で生成）`).toBe(true)
    const files = readdirSync(TRACES_DIR).filter((f) => f.endsWith(".itf.json")).sort()
    expect(files.length).toBeGreaterThan(0)
    for (const file of files) {
      const states = loadStates(join(TRACES_DIR, file))
      if (file.startsWith("f10_choice_machine-")) replayChoiceTrace(states)
      else if (file.startsWith("f10_fog_machine-")) replayFogTrace(states)
      else if (file.startsWith("f10_vp_tiebreak_machine-")) replayVpTrace(states)
      else throw new Error(`未知の F10 トレース: ${file}`)
    }
  })
})
