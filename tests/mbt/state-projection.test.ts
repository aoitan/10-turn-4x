// state-projection.ts の単体テスト（v0.3 逐次ターン）。
// 射影が観測項目を1つも落とさないこと（ダミー除外ゼロ）、知らない項目を黙って捨てないこと、
// モデル側の読み取りが空振りしないことを確かめる。
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { attackUnit, createInitialState, endPlayerTurn, stepUnit } from "../../src/core/engine.ts"
import type { CommandResult, EngineState } from "../../src/core/engine.ts"
import { createRuleConfig } from "../../src/core/ruleset.ts"
import type { UnitId } from "../../src/core/types.ts"
import { parseItfTrace } from "./itf-parser.ts"
import type { ItfState } from "./itf-parser.ts"
import {
  decodeModelPre,
  decodeModelState,
  decodeModelSummary,
  diffCanonical,
  ENGINE_ONLY_KEYS,
  MODEL_AUXILIARY_KEYS,
  MODEL_STATE_KEYS,
  ProjectionError,
  projectEngineState,
  projectEngineSummary,
  TILE_FIELDS,
  UNIT_FIELDS,
} from "./state-projection.ts"

type Raw = { vars: string[]; states: Record<string, any>[] }
const rawWitness = (id: string): Raw =>
  JSON.parse(readFileSync(new URL(`./fixtures/witnesses/${id}.itf.json`, import.meta.url), "utf8"))
const prefixOf = (raw: Raw): string => (raw.vars[0] as string).replace(/[^:]+$/, "")

/** 生のITF状態を書き換えてから1状態だけ読む。 */
function edited(id: string, index: number, edit: (state: Record<string, any>, prefix: string) => void): ItfState {
  const raw = rawWitness(id)
  const state = raw.states[index] as Record<string, any>
  edit(state, prefixOf(raw))
  const vars = Object.keys(state).filter((key) => key !== "#meta")
  return parseItfTrace({ vars, states: [state] }).states[0] as ItfState
}
const witnessState = (id: string, index: number): ItfState => edited(id, index, () => {})

const config = createRuleConfig({ maxTurns: 2 })
const initial = (): EngineState => createInitialState("grid2x4_hex", config)
const ok = (result: CommandResult): EngineState => {
  if (!result.ok) throw new Error(`拒否された: ${result.reason}`)
  return result.state
}
const withUnit = (state: EngineState, id: UnitId, patch: object): EngineState => ({
  ...state,
  units: { ...state.units, [id]: { ...state.units[id], ...patch } },
})
const withTile = (state: EngineState, id: number, patch: object): EngineState => ({
  ...state,
  tiles: { ...state.tiles, [id]: { ...state.tiles[id], ...patch } },
})

describe("projectEngineState", () => {
  it("projectInitialTest: 2×4ヘクスの初期状態を、手で書いた正規化表現へ写す", () => {
    const none = { owner: null, traffic: 0, hasRoad: false }
    const a = { ...none, owner: "A" }
    const b = { ...none, owner: "B" }
    const active = (pos: number) => ({
      owner: "A", pos, hp: 4, mp: 2, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [pos], stationedAtTurnStart: pos,
    })
    const resting = (pos: number) => ({
      owner: "B", pos, hp: 4, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [], stationedAtTurnStart: pos,
    })
    expect(projectEngineState(initial())).toEqual({
      turn: 1,
      activePlayer: "A",
      phase: "PlayerTurn",
      remainingSlots: 2,
      status: "Playing",
      winner: "NoWinner",
      units: { A0: active(3), A1: active(2), B0: resting(4), B1: resting(5) },
      tiles: { 0: none, 1: none, 2: a, 3: a, 4: b, 5: b, 6: none, 7: none },
    })
  })

  it("initialMatchesModelTest: エンジンの初期状態が、Witness 反例の初期状態と完全に一致する", () => {
    for (const id of ["W-01", "W-07"]) {
      expect(diffCanonical(decodeModelState(witnessState(id, 0)), projectEngineState(initial()))).toEqual([])
    }
  })

  it("engineKeysTest: EngineState の項目は、モデルの8変数とエンジン専用の項目でちょうど覆われる", () => {
    expect([...MODEL_STATE_KEYS, ...ENGINE_ONLY_KEYS].sort()).toEqual(Object.keys(initial()).sort())
    expect([...UNIT_FIELDS, "id"].sort()).toEqual(Object.keys(initial().units.A0).sort())
    expect([...TILE_FIELDS, "id", "terrain", "harvestedThisTurn"].sort()).toEqual(Object.keys(initial().tiles[0] as object).sort())
  })

  it("unknownEngineKeyTest: EngineState・部隊・タイルに知らない項目があれば、黙って捨てずに例外にする", () => {
    expect(() => projectEngineState({ ...initial(), extra: 1 } as EngineState)).toThrow(ProjectionError)
    expect(() => projectEngineState(withUnit(initial(), "A0", { extra: 1 }))).toThrow(ProjectionError)
    expect(() => projectEngineState(withTile(initial(), 2, { extra: 1 }))).toThrow(ProjectionError)
  })

  it("engineConsistencyTest: 部隊ID・タイルID・地形・勝敗理由の食い違いは射影できない", () => {
    expect(() => projectEngineState(withUnit(initial(), "A0", { id: "A1" }))).toThrow(ProjectionError)
    expect(() => projectEngineState(withUnit(initial(), "A0", { owner: "B" }))).toThrow(ProjectionError)
    expect(() => projectEngineState(withTile(initial(), 2, { id: 3 }))).toThrow(ProjectionError)
    expect(() => projectEngineState(withTile(initial(), 0, { terrain: "Land" }))).toThrow(ProjectionError)
    expect(() => projectEngineState({ ...initial(), victoryReason: "VpVictory" })).toThrow(ProjectionError)
    const { A0: _removed, ...threeUnits } = initial().units
    expect(() => projectEngineState({ ...initial(), units: threeUnits } as unknown as EngineState)).toThrow(ProjectionError)
  })

  it("f1TimeUpTest: M3 の 10T 正式決着（VP 勝利・VP 完全同点）を F1 の TimeUp へ写し、両首都陥落の Draw はそのまま写す", () => {
    let s = initial()
    for (let i = 0; i < 4; i++) s = ok(endPlayerTurn(s))
    expect(s).toMatchObject({ status: "Finished", turn: 2, activePlayer: "B" })
    expect(["VpVictory", "Draw"]).toContain(s.victoryReason)
    expect(projectEngineState(s).winner).toBe("TimeUp")
    expect(projectEngineState({ ...s, winner: "WinnerA", victoryReason: "VpVictory" }).winner).toBe("TimeUp")
    expect(projectEngineState({ ...s, winner: "Draw", victoryReason: "Draw" }).winner).toBe("TimeUp")
    const bothFell = withTile(withTile(s, 3, { owner: "B" }), 4, { owner: "A" })
    expect(projectEngineState({ ...bothFell, winner: "Draw", victoryReason: "Draw" }).winner).toBe("Draw")
    expect(projectEngineState({ ...s, winner: "WinnerB", victoryReason: "CapitalFall" }).winner).toBe("WinnerB")
    // 経済勝利（F1 に無い）と、勝者・理由の食い違いは射影できない。
    expect(() => projectEngineState({ ...s, winner: "WinnerA", victoryReason: "EconomicVictory" })).toThrow(ProjectionError)
    expect(() => projectEngineState({ ...s, winner: "WinnerA", victoryReason: "Draw" })).toThrow(ProjectionError)
    expect(() => projectEngineState({ ...s, winner: "Draw", victoryReason: "VpVictory" })).toThrow(ProjectionError)
    expect(() => projectEngineState({ ...s, winner: "NoWinner", victoryReason: "CapitalFall" })).toThrow(ProjectionError)
  })

  // 観測項目を1つずつ変え、どれも差分に現れることを確かめる（比較から外した項目がない）。
  const unitPatches: Record<(typeof UNIT_FIELDS)[number], object> = {
    owner: { owner: "B" },
    pos: { pos: 1 },
    hp: { hp: 2 },
    mp: { mp: 1 },
    actedThisTurn: { actedThisTurn: true },
    hasMovedThisTurn: { hasMovedThisTurn: true },
    visitedThisTurn: { visitedThisTurn: [3, 6] },
    stationedAtTurnStart: { stationedAtTurnStart: 6 },
  }
  it.each(Object.entries(unitPatches))("unitFieldDiffTest: 部隊の %s の違いを差分に出す", (key, patch) => {
    // owner を変えた部隊はエンジン側では射影できない（ID と勢力の食い違い）ので、モデル側を書き換えて比べる。
    const expected =
      key === "owner"
        ? decodeModelState(edited("W-01", 0, (s, p) => (s[`${p}units`]["#map"].find((e: any[]) => e[0] === "A0")[1].owner = "B")))
        : projectEngineState(withUnit(initial(), "A0", patch))
    expect(diffCanonical(expected, projectEngineState(initial())).map((d) => d.path)).toEqual([`units.A0.${key}`])
  })

  const tilePatches: Record<(typeof TILE_FIELDS)[number], object> = {
    owner: { owner: "B" },
    traffic: { traffic: 1 },
    hasRoad: { hasRoad: true },
  }
  it.each(Object.entries(tilePatches))("tileFieldDiffTest: タイルの %s の違いを差分に出す", (key, patch) => {
    const diff = diffCanonical(projectEngineState(initial()), projectEngineState(withTile(initial(), 6, patch)))
    expect(diff.map((d) => d.path)).toEqual([`tiles.6.${key}`])
  })

  const topPatches: Record<string, Partial<EngineState>> = {
    turn: { turn: 2 },
    activePlayer: { activePlayer: "B" },
    remainingSlots: { remainingSlots: 1 },
  }
  it.each(Object.entries(topPatches))("topFieldDiffTest: %s の違いを差分に出す", (key, patch) => {
    const diff = diffCanonical(projectEngineState(initial()), projectEngineState({ ...initial(), ...patch }))
    expect(diff.map((d) => d.path)).toEqual([key])
  })

  it("visitedSetTest: visitedThisTurn は順序を問わないが、重複は隠さない", () => {
    const base = withUnit(initial(), "A0", { visitedThisTurn: [3, 6] })
    expect(diffCanonical(projectEngineState(base), projectEngineState(withUnit(initial(), "A0", { visitedThisTurn: [6, 3] })))).toEqual([])
    expect(diffCanonical(projectEngineState(base), projectEngineState(withUnit(initial(), "A0", { visitedThisTurn: [3, 6, 6] })))).not.toEqual([])
  })
})

describe("decodeModelState", () => {
  it("modelKeysTest: 比べない変数は lastAction・frozen・postFinishSteps の3つだけ", () => {
    expect([...MODEL_AUXILIARY_KEYS].sort()).toEqual(["frozen", "lastAction", "postFinishSteps"])
    const raw = rawWitness("W-01")
    const locals = raw.vars.map((name) => name.split("::").at(-1)).sort()
    expect(locals).toEqual([...MODEL_STATE_KEYS, ...MODEL_AUXILIARY_KEYS].sort())
  })

  it("unknownModelVariableTest: 知らない変数があれば例外にする", () => {
    expect(() => decodeModelState(edited("W-01", 0, (s, p) => (s[`${p}extra`] = true)))).toThrow(ProjectionError)
  })

  it("missingModelVariableTest: 状態変数が欠けていれば例外にする", () => {
    expect(() => decodeModelState(edited("W-01", 0, (s, p) => delete s[`${p}remainingSlots`]))).toThrow(ProjectionError)
  })

  it("unknownModelFieldTest: 部隊・タイルに知らない項目があれば例外にする", () => {
    expect(() => decodeModelState(edited("W-01", 0, (s, p) => (s[`${p}units`]["#map"][0][1].extra = true)))).toThrow(ProjectionError)
    expect(() => decodeModelState(edited("W-01", 0, (s, p) => (s[`${p}tiles`]["#map"][0][1].extra = true)))).toThrow(ProjectionError)
  })

  it("modelOwnerTest: 領有 None / Some を null / 勢力に写す", () => {
    const state = decodeModelState(witnessState("W-01", 0))
    expect(state.tiles["1"]?.owner).toBeNull()
    expect(state.tiles["3"]?.owner).toBe("A")
  })
})

describe("要約（lastAction）", () => {
  it("summaryStepTest: 1歩の移動の要約がエンジンのイベントから組み立てたものと一致する", () => {
    // W-01 の状態1は A1 の 2→1 の1歩。
    const before = initial()
    const result = stepUnit(before, "A1", 1)
    expect(decodeModelSummary(witnessState("W-01", 1))).toEqual(projectEngineSummary("StepMove", before, result.events))
    expect(decodeModelSummary(witnessState("W-01", 1))).toMatchObject({ kind: "StepMoveAction", unit: "A1", fromTile: 2, toTile: 1 })
  })

  it("summaryAttackTest: 攻撃の要約は攻撃前の位置・与えた/受けたダメージ・撃破を持つ", () => {
    const before = ok(stepUnit(initial(), "A1", 1))
    const result = attackUnit(before, "A1", 5)
    expect(projectEngineSummary("MeleeAttack", before, result.events)).toEqual({
      kind: "MeleeAttackAction", player: "A", unit: "A1", fromTile: 1, toTile: 5, dealt: 2, taken: 2, killed: false,
    })
  })

  it("summaryEndTest: 手番終了・決着後・初期は部隊なしの要約になる", () => {
    const blank = { unit: "-", fromTile: -1, toTile: -1, dealt: 0, taken: 0, killed: false }
    const before = initial()
    expect(projectEngineSummary("EndPlayerTurn", before, endPlayerTurn(before).events)).toEqual({ kind: "EndPlayerTurnAction", player: "A", ...blank })
    expect(projectEngineSummary("stayFinished", before, [])).toEqual({ kind: "StayFinishedAction", player: "A", ...blank })
    expect(projectEngineSummary("init", undefined, [])).toEqual({ kind: "NoAction", player: "A", ...blank })
    expect(decodeModelSummary(witnessState("W-01", 0))).toEqual({ kind: "NoAction", player: "A", ...blank })
  })

  it("preSnapshotTest: lastAction の遷移前の写しは、1つ前の状態と一致する", () => {
    const pre = decodeModelPre(witnessState("W-01", 1))
    const prev = decodeModelState(witnessState("W-01", 0))
    expect(pre).toEqual({ turn: prev.turn, activePlayer: prev.activePlayer, remainingSlots: prev.remainingSlots, units: prev.units, tiles: prev.tiles })
  })
})
