// replay-runner.ts の単体テスト（v0.3 逐次ターン）。
// 操作の逆算、--mbt 情報との突き合わせ、決着後の扱い、不一致の検出と保存を確かめる。
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import type { EngineState } from "../../src/core/engine.ts"
import {
  CORE_ENGINE,
  DEFAULT_REGRESSION_DIR,
  F1_INSTANCES,
  inferStep,
  ItfReplayError,
  loadItfTrace,
  parseItfText,
  replayItfTrace,
  saveRegressionArtifact,
} from "./replay-runner.ts"
import type { EngineAdapter, LoadedItfTrace, ModelStep, ReplayMismatch } from "./replay-runner.ts"
import type { CanonicalState, CanonicalUnit } from "./state-projection.ts"

type Raw = { vars: string[]; states: Record<string, any>[] }

const fixturePath = (id: string): string => fileURLToPath(new URL(`./fixtures/witnesses/${id}.itf.json`, import.meta.url))
const readRaw = (id: string): Raw => JSON.parse(readFileSync(fixturePath(id), "utf8"))
const prefixOf = (raw: Raw): string => (raw.vars[0] as string).replace(/[^:]+$/, "")
const load = (id: string): LoadedItfTrace => loadItfTrace(fixturePath(id))
function edited(id: string, edit: (raw: Raw, prefix: string) => void): LoadedItfTrace {
  const raw = readRaw(id)
  edit(raw, prefixOf(raw))
  return parseItfText(id, JSON.stringify(raw))
}

const NONE = { tag: "None", value: { "#tup": [] } }
const some = (value: unknown) => ({ tag: "Some", value })
const big = (n: number) => ({ "#bigint": String(n) })

/** Witness に、シミュレータの --mbt と同じ形の情報を足す。 */
function withMbt(id: string, steps: readonly ModelStep[], edit: (raw: Raw) => void = () => {}): LoadedItfTrace {
  return edited(id, (raw) => {
    raw.states.forEach((state, i) => {
      const step = steps[i] as ModelStep
      state["mbt::actionTaken"] = step.action
      state["mbt::nondetPicks"] = {
        id: "unit" in step ? some(step.unit) : NONE,
        dst: step.action === "StepMove" ? some(big(step.to)) : NONE,
        target: step.action === "MeleeAttack" ? some(big(step.target)) : NONE,
      }
    })
    raw.vars = [...raw.vars, "mbt::actionTaken", "mbt::nondetPicks"]
    edit(raw)
  })
}

const W01_STEPS: readonly ModelStep[] = [
  { action: "init" },
  { action: "StepMove", unit: "A1", to: 1 },
  { action: "EndPlayerTurn" },
]

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "itf-regression-"))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function expectMismatch(loaded: LoadedItfTrace, engine: EngineAdapter = CORE_ENGINE): ReplayMismatch {
  const result = replayItfTrace(loaded, { engine, regressionDir: dir })
  expect(result.ok).toBe(false)
  if (result.mismatch === undefined) throw new Error("不一致がありません")
  return result.mismatch
}

describe("F1 インスタンスの判別", () => {
  it("instanceMatchesFormalTest: 盤面とターン上限が、Quintソースの f1_turn_machine の引数と一致する", () => {
    const boards: Record<string, string> = { BOARD_2X4_HEX: "grid2x4_hex" }
    const sources = ["f1_turn_movement.qnt", "witnesses/f1_turn_witnesses.qnt"].map((path) =>
      readFileSync(new URL(`../../formal/${path}`, import.meta.url), "utf8"),
    )
    const formal = Object.fromEntries(
      sources.flatMap((source) =>
        source.split(/^module /m).flatMap((body) => {
          const module = body.match(/^(\w+)/)?.[1]
          const found = body.match(/f1_turn_machine\(\s*BOARD = (\w+), MAX_TURNS = (\d+)/)
          return module === undefined || found === null ? [] : [[module, { boardId: boards[found[1] as string], maxTurns: Number(found[2]) }]]
        }),
      ),
    )
    for (const [module, instance] of Object.entries(F1_INSTANCES)) expect(formal[module], module).toEqual(instance)
    expect(Object.keys(F1_INSTANCES).sort()).toEqual(["f1_turn_movement", "f1_turn_witnesses"])
  })

  it("instanceFromPrefixTest: 変数の接頭辞で判別し、知らない接頭辞は拒否する（指定すれば通る）", () => {
    expect(replayItfTrace(load("W-01"), { regressionDir: null })).toMatchObject({ ok: true, instance: "f1_turn_witnesses", boardId: "grid2x4_hex", maxTurns: 2 })
    const renamed = parseItfText("renamed", readFileSync(fixturePath("W-01"), "utf8").replaceAll("f1_turn_witnesses::", "other::"))
    expect(() => replayItfTrace(renamed, { regressionDir: null })).toThrow(ItfReplayError)
    expect(replayItfTrace(renamed, { regressionDir: null, instance: "f1_turn_witnesses" }).ok).toBe(true)
  })

  it("defaultRegressionDirTest: 既定の保存先は tests/regressions/itf", () => {
    expect(DEFAULT_REGRESSION_DIR).toBe(fileURLToPath(new URL("../regressions/itf", import.meta.url)))
  })
})

describe("inferStep: 前後の状態から操作を逆算する", () => {
  const statesOf = (id: string): CanonicalState[] => replayItfTrace(load(id), { regressionDir: null }).steps.map((s) => s.state)
  const inferAll = (id: string): ModelStep[] => {
    const states = statesOf(id)
    return states.slice(1).map((after, i) => inferStep(states[i] as CanonicalState, after, i + 1))
  }

  it("inferMoveAndEndTest: 移動と手番終了", () => {
    expect(inferAll("W-01")).toEqual(W01_STEPS.slice(1))
  })

  it("inferAttackTest: 不発の攻撃（反撃を受けて留まる）と、撃破・進入の攻撃", () => {
    expect(inferAll("W-05")).toEqual([
      { action: "MeleeAttack", unit: "A1", target: 5 },
      { action: "EndPlayerTurn" },
      { action: "MeleeAttack", unit: "B1", target: 2 },
      { action: "EndPlayerTurn" },
    ])
  })

  it("inferFinishTest: 決着する手番終了と、決着後の停止", () => {
    expect(inferAll("W-07").slice(-2)).toEqual([{ action: "EndPlayerTurn" }, { action: "stayFinished" }])
  })

  it("inferAmbiguousTest: 1操作で説明できない差は、トレースの不備として拒否する", () => {
    const [s0, s1] = statesOf("W-03") as [CanonicalState, CanonicalState]
    const patch = (state: CanonicalState, edits: Record<string, Partial<CanonicalUnit>>): CanonicalState => ({
      ...state,
      units: Object.fromEntries(Object.entries(state.units).map(([id, unit]) => [id, { ...unit, ...edits[id] }])),
    })
    const twoMoved = patch(s1, { A1: { pos: 1 } })
    expect(() => inferStep(s0, twoMoved, 1)).toThrow(ItfReplayError)
    expect(() => inferStep(s0, s0, 1)).toThrow(ItfReplayError)
    const twoHurt = patch(s1, { B0: { hp: 2 }, B1: { hp: 2 } })
    expect(() => inferStep(s0, twoHurt, 1)).toThrow(ItfReplayError)
  })
})

describe("Witness（mbt 情報なし）の再生", () => {
  it.each(["W-01", "W-02", "W-03", "W-04", "W-05", "W-06", "W-07", "W-08"])("witnessReplayTest: %s の全ステップが一致する", (id) => {
    const result = replayItfTrace(load(id), { regressionDir: dir })
    expect(result.mismatch).toBeUndefined()
    expect(result).toMatchObject({ ok: true, source: "apalache" })
    expect(result.comparedSteps).toBe(result.totalSteps)
  })

  it("witnessStepsTest: 逆算した操作が再生結果に残る", () => {
    expect(replayItfTrace(load("W-01"), { regressionDir: null }).steps.map((s) => s.step)).toEqual(W01_STEPS)
  })
})

describe("--mbt 情報つきトレースの再生", () => {
  it("mbtReplayTest: actionTaken と nondetPicks から操作を決めて再生する", () => {
    const result = replayItfTrace(withMbt("W-01", W01_STEPS), { regressionDir: null })
    expect(result).toMatchObject({ ok: true, source: "mbt" })
    expect(result.steps.map((s) => s.step)).toEqual(W01_STEPS)
  })

  it("mbtActionMismatchTest: actionTaken と状態の前後が食い違えばトレースの不備", () => {
    const wrong = withMbt("W-01", [W01_STEPS[0], { action: "MeleeAttack", unit: "A1", target: 1 }, W01_STEPS[2]] as ModelStep[])
    expect(() => replayItfTrace(wrong, { regressionDir: null })).toThrow(ItfReplayError)
  })

  it("mbtPickMismatchTest: nondetPicks の行き先が状態の前後と食い違えばトレースの不備", () => {
    const wrong = withMbt("W-01", [W01_STEPS[0], { action: "StepMove", unit: "A1", to: 6 }, W01_STEPS[2]] as ModelStep[])
    expect(() => replayItfTrace(wrong, { regressionDir: null })).toThrow(ItfReplayError)
  })

  it("mbtMissingPickTest: 操作に要る nondetPicks がなければトレースの不備", () => {
    const missing = withMbt("W-01", W01_STEPS, (raw) => {
      ;(raw.states[1] as Record<string, any>)["mbt::nondetPicks"].dst = NONE
    })
    expect(() => replayItfTrace(missing, { regressionDir: null })).toThrow(ItfReplayError)
  })

  it("mbtPartialTest: mbt 情報が一部の状態にしかなければトレースの不備", () => {
    const partial = withMbt("W-01", W01_STEPS, (raw) => {
      delete (raw.states[2] as Record<string, any>)["mbt::actionTaken"]
      delete (raw.states[2] as Record<string, any>)["mbt::nondetPicks"]
    })
    expect(() => replayItfTrace(partial, { regressionDir: null })).toThrow(ItfReplayError)
  })
})

describe("lastAction との突き合わせ", () => {
  it("forgedPreTest: 遷移前の写しが1つ前の状態と食い違えばトレースの不備", () => {
    const forged = edited("W-01", (raw, p) => {
      ;(raw.states[1] as Record<string, any>)[`${p}lastAction`].preRemainingSlots = big(1)
    })
    expect(() => replayItfTrace(forged, { regressionDir: null })).toThrow(ItfReplayError)
  })

  it("summaryMismatchTest: 要約（移動元）が食い違えば不一致として報告する", () => {
    const forged = edited("W-01", (raw, p) => {
      // W-01 の状態1は A1 の 2→1。移動元を3と偽る。
      ;(raw.states[1] as Record<string, any>)[`${p}lastAction`].fromTile = big(3)
    })
    const mismatch = expectMismatch(forged)
    expect(mismatch.stepIndex).toBe(1)
    expect(mismatch.differences.map((d) => d.path)).toEqual(["summary.fromTile"])
  })
})

describe("不一致の検出と保存", () => {
  it("stateMismatchTest: 期待状態のタイルを書き換えると、そのステップで差分を報告し、ITF と差分 JSON を保存する", () => {
    const forged = edited("W-01", (raw, p) => {
      const tiles = (raw.states[2] as Record<string, any>)[`${p}tiles`]["#map"] as any[][]
      ;(tiles.find(([key]) => key["#bigint"] === "1") as any[])[1].traffic = big(2)
    })
    const result = replayItfTrace(forged, { regressionDir: dir })
    expect(result.ok).toBe(false)
    expect(result.mismatch).toMatchObject({ stepIndex: 2, step: { action: "EndPlayerTurn" }, error: null })
    expect(result.mismatch?.differences.map((d) => d.path)).toEqual(["state.tiles.1.traffic"])
    expect(result.comparedSteps).toBe(2)
    const files = readdirSync(dir).sort()
    expect(files).toHaveLength(2)
    expect(result.regression?.itfPath).toBe(join(dir, files.find((f) => f.endsWith(".itf.json")) as string))
    expect(readFileSync(result.regression?.itfPath as string, "utf8")).toBe(forged.text)
    const diff = JSON.parse(readFileSync(result.regression?.diffPath as string, "utf8"))
    expect(diff).toMatchObject({ trace: "W-01", instance: "f1_turn_witnesses", boardId: "grid2x4_hex", stepIndex: 2 })
    expect(diff.differences[0]).toMatchObject({ path: "state.tiles.1.traffic", expected: 2, actual: 1 })
  })

  it("noSaveTest: regressionDir が null なら保存しない", () => {
    const forged = edited("W-01", (raw, p) => {
      ;(raw.states[2] as Record<string, any>)[`${p}turn`] = big(2)
    })
    const result = replayItfTrace(forged, { regressionDir: null })
    expect(result.ok).toBe(false)
    expect(result.regression).toBeUndefined()
  })

  it("saveWithoutMismatchTest: 一致した結果は保存できない", () => {
    const loaded = load("W-01")
    expect(() => saveRegressionArtifact({ dir, loaded, result: replayItfTrace(loaded, { regressionDir: null }) })).toThrow(ItfReplayError)
    expect(existsSync(join(dir, "x"))).toBe(false)
  })

  it("engineRejectionTest: モデルが行った操作をエンジンが拒否すれば、理由つきの不一致", () => {
    const engine: EngineAdapter = {
      ...CORE_ENGINE,
      stepUnit: (state) => ({ ok: false, state, reason: "NotAdjacent", events: [] }),
    }
    const mismatch = expectMismatch(load("W-01"), engine)
    expect(mismatch.stepIndex).toBe(1)
    expect(mismatch.error).toContain("NotAdjacent")
  })

  it("engineExceptionTest: エンジンの例外は不一致として報告する", () => {
    const engine: EngineAdapter = {
      ...CORE_ENGINE,
      endPlayerTurn: () => {
        throw new RangeError("壊れた")
      },
    }
    expect(expectMismatch(load("W-01"), engine).error).toContain("RangeError: 壊れた")
  })

  it("acceptAfterFinishTest: 決着後の操作を受け付けるエンジンは、決着後の停止のステップで不一致", () => {
    const engine: EngineAdapter = {
      ...CORE_ENGINE,
      endPlayerTurn: (state: EngineState) =>
        state.status === "Finished" ? { ok: true, state, events: [] } : CORE_ENGINE.endPlayerTurn(state),
    }
    const mismatch = expectMismatch(load("W-07"), engine)
    expect(mismatch.step).toEqual({ action: "stayFinished" })
    expect(mismatch.error).toContain("GameFinished")
  })

  it("wrongBoardTest: エンジンの盤面IDがインスタンスと食い違えば不一致", () => {
    const engine: EngineAdapter = {
      ...CORE_ENGINE,
      createInitialState: (boardId, config) => ({ ...CORE_ENGINE.createInitialState(boardId, config), boardId: "grid3x3_hex" }),
    }
    expect(expectMismatch(load("W-01"), engine).error).toContain("grid3x3_hex")
  })
})
