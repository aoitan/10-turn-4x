// replay-runner.ts の単体テスト（M3 F0）。
// インスタンスと RuleConfig のモデルとの一致、操作の逆算、--mbt 情報との突き合わせ、決着後の扱い、不一致の検出と保存を確かめる。
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { duplicateFirstTurn } from "../unit/helpers/duplicate-json.ts"
import { classifyF0Transitions } from "../../scripts/f0-mvp-witness.mjs"
import type { EngineState } from "../../src/core/engine.ts"
import { DEFAULT_RULE_CONFIG } from "../../src/core/ruleset.ts"
import {
  configOf,
  CORE_ENGINE,
  DEFAULT_REGRESSION_DIR,
  F0_INSTANCES,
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

const fixturePath = (id: string): string => fileURLToPath(new URL(`./fixtures/m3-witnesses/${id}.itf.json`, import.meta.url))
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

/** W0-01（1歩止め領有）の操作列。TLC の最短反例は「1歩の移動 → 手番終了」の3状態。 */
const w01Steps = (): readonly ModelStep[] => replayItfTrace(load("W0-01"), { regressionDir: null }).steps.map((s) => s.step)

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

describe("F0 インスタンスの判別と設定", () => {
  const sources = ["f0_mvp_integrated.qnt", "witnesses/f0_witnesses.qnt"].map((path) =>
    readFileSync(new URL(`../../formal/${path}`, import.meta.url), "utf8"),
  )

  it("instanceMatchesFormalTest: 盤面・ターン上限・操作できる部隊・経済勝利の閾値が、Quint ソースの f0_mvp_machine の引数と一致する", () => {
    const boards: Record<string, string> = { BOARD_2X4_HEX: "grid2x4_hex" }
    const formal = Object.fromEntries(
      sources.flatMap((source) =>
        source.split(/^module /m).flatMap((body) => {
          const module = body.match(/^(\w+)/)?.[1]
          const found = body.match(
            /f0_mvp_machine\(\s*BOARD = (\w+), MAX_TURNS = (\d+), PLOTTABLE = ([^,]+(?:, "[AB][01]")*\)?), TRACK_SNAPSHOT = (\w+), TRACK_HISTORY = \w+,\s*TRAFFIC_CAP = (\w+), ECONOMIC_TILES = (\d+), ECONOMIC_TREASURY = (\d+)/,
          )
          if (module === undefined || found === null) return []
          const plottable = found[3] === "UNIT_IDS" ? ["A0", "A1", "B0", "B1"] : [...(found[3] as string).matchAll(/"([AB][01])"/g)].map((m) => m[1])
          return [[module, {
            boardId: boards[found[1] as string], maxTurns: Number(found[2]), plottable, trackSnapshot: found[4], trafficCap: found[5],
            economicVictoryTiles: Number(found[6]), economicVictoryTreasury: Number(found[7]),
          }]]
        }),
      ),
    )
    expect(Object.keys(formal).sort()).toEqual(["f0_mvp_main", "f0_mvp_ten_turns", "f0_witnesses_main", "f0_witnesses_ten"])
    for (const [module, instance] of Object.entries(F0_INSTANCES)) {
      // TS と照合するインスタンスは、写しを残し（TRACK_SNAPSHOT = true）通行回数を頭打ちしない（NO_TRAFFIC_CAP）。
      expect(formal[module], module).toEqual({ ...instance, plottable: [...instance.plottable], trackSnapshot: "true", trafficCap: "NO_TRAFFIC_CAP" })
    }
    expect(Object.keys(F0_INSTANCES).sort()).toEqual(["f0_mvp_main", "f0_witnesses_main", "f0_witnesses_ten"])
    // 縮約インスタンスは照合しない（頭打ち・写しなし）。
    expect(formal["f0_mvp_ten_turns"]).toMatchObject({ trackSnapshot: "false", trafficCap: "ROAD_THRESHOLD" })
  })

  it("ruleConfigMatchesFormalTest: モデルの RuleConfig 定数（M3-03）と F1 の定数が、既定の RuleConfig と完全に一致する（規則の上書きなし）", () => {
    const pureVal = (source: string, name: string): number => Number(source.match(new RegExp(`pure val ${name}(?:: \\w+)? = (-?\\d+)`))?.[1])
    const f0 = sources[0] as string
    const types = readFileSync(new URL("../../formal/f1_turn_types.qnt", import.meta.url), "utf8")
    const formal = {
      connectedIncome: pureVal(f0, "CONNECTED_INCOME"),
      enclaveIncome: pureVal(f0, "ENCLAVE_INCOME"),
      firstArrivalIncome: pureVal(f0, "FIRST_ARRIVAL_INCOME"),
      healAmount: pureVal(f0, "HEAL_AMOUNT"),
      vpPerConnectedTile: pureVal(f0, "VP_CONNECTED"),
      vpPerEnclaveTile: pureVal(f0, "VP_ENCLAVE"),
      vpPerTreasury: pureVal(f0, "VP_TREASURY"),
      vpPerDefeat: pureVal(f0, "VP_DEFEAT"),
      initialHp: pureVal(types, "INITIAL_HP"),
      attackPower: pureVal(types, "ATK"),
      slotsPerTurn: pureVal(types, "SLOTS_PER_TURN"),
      moveLimit: pureVal(types, "MOVE_LIMIT"),
      roadThreshold: pureVal(types, "ROAD_THRESHOLD"),
      offBoardTileId: pureVal(types, "OFF_BOARD"),
    }
    for (const [key, value] of Object.entries(formal)) expect(value, key).toBe(DEFAULT_RULE_CONFIG[key as keyof typeof DEFAULT_RULE_CONFIG])
    // 初期資金 0・海への進入不可は、モデルの init（ZERO_BY_PLAYER）と isPassable（陸だけ）に対応する。
    expect(DEFAULT_RULE_CONFIG).toMatchObject({ initialTreasury: 0, seaPassable: false })
    for (const name of Object.keys(F0_INSTANCES) as (keyof typeof F0_INSTANCES)[]) {
      const { maxTurns, economicVictoryTiles, economicVictoryTreasury } = F0_INSTANCES[name]
      expect(configOf(name)).toEqual({ ...DEFAULT_RULE_CONFIG, maxTurns, economicVictoryTiles, economicVictoryTreasury })
    }
    expect(readFileSync(new URL("./replay-runner.ts", import.meta.url), "utf8")).not.toMatch(/F1_RULE_OVERRIDES\s*=/)
  })

  it("instanceFromPrefixTest: 変数の接頭辞で判別し、知らない接頭辞は拒否する（指定すれば通る）", () => {
    expect(replayItfTrace(load("W0-01"), { regressionDir: null })).toMatchObject({ ok: true, instance: "f0_witnesses_main", boardId: "grid2x4_hex", maxTurns: 3 })
    expect(replayItfTrace(load("W0-08"), { regressionDir: null })).toMatchObject({ ok: true, instance: "f0_witnesses_ten", maxTurns: 10 })
    const renamed = parseItfText("renamed", readFileSync(fixturePath("W0-01"), "utf8").replaceAll("f0_witnesses_main::", "other::"))
    expect(() => replayItfTrace(renamed, { regressionDir: null })).toThrow(ItfReplayError)
    expect(replayItfTrace(renamed, { regressionDir: null, instance: "f0_witnesses_main" }).ok).toBe(true)
  })

  it("defaultRegressionDirTest: 既定の保存先は tests/regressions/itf", () => {
    expect(DEFAULT_REGRESSION_DIR).toBe(fileURLToPath(new URL("../regressions/itf", import.meta.url)))
  })
})

describe("inferStep: 前後の状態から操作を逆算する", () => {
  const statesOf = (id: string): CanonicalState[] => replayItfTrace(load(id), { regressionDir: null }).steps.map((s) => s.state)
  const inferAll = (id: string, plottable?: readonly string[]): ModelStep[] => {
    const states = statesOf(id)
    return states.slice(1).map((after, i) => inferStep(states[i] as CanonicalState, after, i + 1, plottable))
  }
  /** 独立チェッカー（scripts/f0-mvp-witness.mjs）の遷移分類を ModelStep の形にしたもの。 */
  const checkerSteps = (id: string, instance: string): ModelStep[] =>
    classifyF0Transitions(readRaw(id).states, instance).map((t: any) =>
      t.kind === "move" ? { action: "StepMove", unit: t.unit, to: t.to }
        : t.kind === "attack" ? { action: "MeleeAttack", unit: t.unit, target: t.to }
          : t.kind === "end" ? { action: "EndPlayerTurn" } : { action: "stayFinished" })

  it.each(["W0-01", "W0-02", "W0-03", "W0-04", "W0-05", "W0-06", "W0-07"])("inferMatchesCheckerTest: %s の逆算は独立チェッカーの遷移分類と一致する", (id) => {
    expect(inferAll(id)).toEqual(checkerSteps(id, "f0_witnesses_main"))
  })

  it("inferKindsTest: 移動・攻撃（不発・撃破）・手番終了・決着後の停止をすべて逆算する", () => {
    const kinds = new Set(["W0-01", "W0-05", "W0-07"].flatMap((id) => inferAll(id).map((s) => s.action)))
    expect([...kinds].sort()).toEqual(["EndPlayerTurn", "MeleeAttack", "StepMove", "stayFinished"])
    expect(inferAll("W0-07").at(-1)).toEqual({ action: "stayFinished" })
  })

  it("inferPlottableTest: 操作できない部隊（PLOTTABLE 外）の移動はトレースの不備", () => {
    expect(() => inferAll("W0-01", [])).toThrow(ItfReplayError)
  })

  it("inferAmbiguousTest: 1操作で説明できない差は、トレースの不備として拒否する", () => {
    const [s0, s1] = statesOf("W0-01") as [CanonicalState, CanonicalState]
    const patch = (state: CanonicalState, edits: Record<string, Partial<CanonicalUnit>>): CanonicalState => ({
      ...state,
      units: Object.fromEntries(Object.entries(state.units).map(([id, unit]) => [id, { ...unit, ...edits[id] }])),
    })
    const moved = Object.keys(s0.units).filter((id) => s0.units[id]?.pos !== s1.units[id]?.pos)
    const other = moved[0] === "A0" ? "A1" : "A0"
    expect(() => inferStep(s0, patch(s1, { [other]: { pos: 6 } }), 1)).toThrow(ItfReplayError)
    expect(() => inferStep(s0, s0, 1)).toThrow(ItfReplayError)
    expect(() => inferStep(s0, patch(s1, { B0: { hp: 2 }, B1: { hp: 2 } }), 1)).toThrow(ItfReplayError)
  })
})

describe("Witness（mbt 情報なし）の再生", () => {
  it.each(["W0-01", "W0-02", "W0-03", "W0-04", "W0-05", "W0-06", "W0-07", "W0-08"])("witnessReplayTest: %s の全ステップが一致する", (id) => {
    const result = replayItfTrace(load(id), { regressionDir: dir })
    expect(result.mismatch).toBeUndefined()
    expect(result).toMatchObject({ ok: true, source: "tlc" })
    expect(result.comparedSteps).toBe(result.totalSteps)
  })

  it("witnessStepsTest: 逆算した操作が再生結果に残る（W0-01 は1歩の移動と手番終了）", () => {
    const steps = w01Steps()
    expect(steps.map((s) => s.action)).toEqual(["init", "StepMove", "EndPlayerTurn"])
  })
})

describe("--mbt 情報つきトレースの再生", () => {
  it("mbtReplayTest: actionTaken と nondetPicks から操作を決めて再生する", () => {
    const result = replayItfTrace(withMbt("W0-01", w01Steps()), { regressionDir: null })
    expect(result).toMatchObject({ ok: true, source: "mbt" })
    expect(result.steps.map((s) => s.step)).toEqual(w01Steps())
  })

  it("mbtActionMismatchTest: actionTaken と状態の前後が食い違えばトレースの不備", () => {
    const [init, move, end] = w01Steps() as [ModelStep, ModelStep & { unit: string; to: number }, ModelStep]
    const wrong = withMbt("W0-01", [init, { action: "MeleeAttack", unit: move.unit, target: move.to }, end])
    expect(() => replayItfTrace(wrong, { regressionDir: null })).toThrow(ItfReplayError)
  })

  it("mbtPickMismatchTest: nondetPicks の行き先が状態の前後と食い違えばトレースの不備", () => {
    const [init, move, end] = w01Steps() as [ModelStep, ModelStep & { unit: string; to: number }, ModelStep]
    const wrong = withMbt("W0-01", [init, { action: "StepMove", unit: move.unit, to: move.to === 6 ? 1 : 6 }, end])
    expect(() => replayItfTrace(wrong, { regressionDir: null })).toThrow(ItfReplayError)
  })

  it("mbtMissingPickTest: 操作に要る nondetPicks がなければトレースの不備", () => {
    const missing = withMbt("W0-01", w01Steps(), (raw) => {
      ;(raw.states[1] as Record<string, any>)["mbt::nondetPicks"].dst = NONE
    })
    expect(() => replayItfTrace(missing, { regressionDir: null })).toThrow(ItfReplayError)
  })

  it("mbtPartialTest: mbt 情報が一部の状態にしかなければトレースの不備", () => {
    const partial = withMbt("W0-01", w01Steps(), (raw) => {
      delete (raw.states[2] as Record<string, any>)["mbt::actionTaken"]
      delete (raw.states[2] as Record<string, any>)["mbt::nondetPicks"]
    })
    expect(() => replayItfTrace(partial, { regressionDir: null })).toThrow(ItfReplayError)
  })
})

describe("lastAction との突き合わせ", () => {
  it("forgedPreTest: 遷移前の写しが1つ前の状態と食い違えばトレースの不備", () => {
    const forged = edited("W0-01", (raw, p) => {
      ;(raw.states[1] as Record<string, any>)[`${p}lastAction`].preRemainingSlots = big(1)
    })
    expect(() => replayItfTrace(forged, { regressionDir: null })).toThrow(ItfReplayError)
    const forgedTreasury = edited("W0-01", (raw, p) => {
      ;(raw.states[2] as Record<string, any>)[`${p}lastAction`].preTreasury["#map"][0][1] = big(9)
    })
    expect(() => replayItfTrace(forgedTreasury, { regressionDir: null })).toThrow(ItfReplayError)
  })

  it("summaryMismatchTest: 要約（移動元）が食い違えば不一致として報告する", () => {
    const forged = edited("W0-01", (raw, p) => {
      // W0-01 の状態1は1歩の移動。移動元を海の0と偽る。
      ;(raw.states[1] as Record<string, any>)[`${p}lastAction`].fromTile = big(0)
    })
    const mismatch = expectMismatch(forged)
    expect(mismatch.stepIndex).toBe(1)
    expect(mismatch.differences.map((d) => d.path)).toEqual(["summary.fromTile"])
  })

  it("settlementMismatchTest: 手番終了の精算の要約（先着）が食い違えば不一致として報告する", () => {
    const forged = edited("W0-01", (raw, p) => {
      ;(raw.states[2] as Record<string, any>)[`${p}lastAction`].firstArrival = { "#set": [] }
    })
    const mismatch = expectMismatch(forged)
    expect(mismatch.stepIndex).toBe(2)
    expect(mismatch.differences.map((d) => d.path)).toEqual(["summary.firstArrival"])
  })
})

describe("不一致の検出と保存", () => {
  it("stateMismatchTest: 期待状態のタイルを書き換えると、そのステップで差分を報告し、ITF と差分 JSON を保存する", () => {
    const forged = edited("W0-01", (raw, p) => {
      const tiles = (raw.states[2] as Record<string, any>)[`${p}tiles`]["#map"] as any[][]
      ;(tiles.find(([key]) => key["#bigint"] === "4") as any[])[1].traffic = big(2)
    })
    const result = replayItfTrace(forged, { regressionDir: dir })
    expect(result.ok).toBe(false)
    expect(result.mismatch).toMatchObject({ stepIndex: 2, step: { action: "EndPlayerTurn" }, error: null })
    expect(result.mismatch?.differences.map((d) => d.path)).toEqual(["state.tiles.4.traffic"])
    expect(result.comparedSteps).toBe(2)
    const files = readdirSync(dir).sort()
    expect(files).toHaveLength(2)
    expect(result.regression?.itfPath).toBe(join(dir, files.find((f) => f.endsWith(".itf.json")) as string))
    expect(readFileSync(result.regression?.itfPath as string, "utf8")).toBe(forged.text)
    const diff = JSON.parse(readFileSync(result.regression?.diffPath as string, "utf8"))
    expect(diff).toMatchObject({ trace: "W0-01", instance: "f0_witnesses_main", boardId: "grid2x4_hex", stepIndex: 2 })
    expect(diff.differences[0]).toMatchObject({ path: "state.tiles.4.traffic", expected: 2, actual: 0 })
  })

  it("noSaveTest: regressionDir が null なら保存しない", () => {
    const forged = edited("W0-01", (raw, p) => {
      ;(raw.states[2] as Record<string, any>)[`${p}treasury`]["#map"][0][1] = big(99)
    })
    const result = replayItfTrace(forged, { regressionDir: null })
    expect(result.ok).toBe(false)
    expect(result.regression).toBeUndefined()
  })

  it("saveWithoutMismatchTest: 一致した結果は保存できない", () => {
    const loaded = load("W0-01")
    expect(() => saveRegressionArtifact({ dir, loaded, result: replayItfTrace(loaded, { regressionDir: null }) })).toThrow(ItfReplayError)
    expect(existsSync(join(dir, "x"))).toBe(false)
  })

  it("engineRejectionTest: モデルが行った操作をエンジンが拒否すれば、理由つきの不一致", () => {
    const engine: EngineAdapter = {
      ...CORE_ENGINE,
      stepUnit: (state) => ({ ok: false, state, reason: "NotAdjacent", events: [] }),
    }
    const mismatch = expectMismatch(load("W0-01"), engine)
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
    expect(expectMismatch(load("W0-01"), engine).error).toContain("RangeError: 壊れた")
  })

  it("acceptAfterFinishTest: 決着後の操作を受け付けるエンジンは、決着後の停止のステップで不一致", () => {
    const engine: EngineAdapter = {
      ...CORE_ENGINE,
      endPlayerTurn: (state: EngineState) =>
        state.status === "Finished" ? { ok: true, state, events: [] } : CORE_ENGINE.endPlayerTurn(state),
    }
    const mismatch = expectMismatch(load("W0-07"), engine)
    expect(mismatch.step).toEqual({ action: "stayFinished" })
    expect(mismatch.error).toContain("GameFinished")
  })

  it("wrongBoardTest: エンジンの盤面IDがインスタンスと食い違えば不一致", () => {
    const engine: EngineAdapter = {
      ...CORE_ENGINE,
      createInitialState: (boardId, config) => ({ ...CORE_ENGINE.createInitialState(boardId, config), boardId: "grid3x3_hex" }),
    }
    expect(expectMismatch(load("W0-01"), engine).error).toContain("grid3x3_hex")
  })
})

// M3-A01-S03: parseItfText は状態0の …::turn を重複させた生 JSON を拒否する（JSON.parse では元の W0-01 と同じ値になる）。
describe("parseItfText: 生 JSON の重複メンバー", () => {
  it("itfTextDuplicateTurnTest: W0-01 の状態0の turn 重複を拒否し、元のテキストは受理する", () => {
    const text = readFileSync(fixturePath("W0-01"), "utf8")
    const forged = duplicateFirstTurn(text)
    expect(forged).toContain('"f0_witnesses_main::f0_mvp_machine::turn":{"#bigint":"999"},"f0_witnesses_main::f0_mvp_machine::turn"')
    expect(JSON.parse(forged)).toEqual(JSON.parse(text))
    expect(parseItfText("W0-01", text).trace.states).toHaveLength(3)
    expect(() => parseItfText("W0-01", forged)).toThrow(/重複/)
  })
})
