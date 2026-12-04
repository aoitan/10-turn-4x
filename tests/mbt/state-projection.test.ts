// state-projection.ts の単体テスト（M3 F0）。
// 射影が観測13項目を1つも落とさないこと（ダミー除外ゼロ）、知らない項目を黙って捨てないこと、
// モデル側の読み取りが空振りしないこと、要約（手番終了の精算を含む）がイベントから正しく組み立つことを確かめる。
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { attackUnit, createInitialState, endPlayerTurn, stepUnit } from "../../src/core/engine.ts"
import type { CommandResult, EngineState } from "../../src/core/engine.ts"
import type { UnitId } from "../../src/core/types.ts"
import { parseItfTrace } from "./itf-parser.ts"
import type { ItfState } from "./itf-parser.ts"
import { configOf } from "./replay-runner.ts"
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
  VICTORY_REASON_TO_MODEL,
} from "./state-projection.ts"

type Raw = { vars: string[]; states: Record<string, any>[] }
const rawWitness = (id: string): Raw =>
  JSON.parse(readFileSync(new URL(`./fixtures/m3-witnesses/${id}.itf.json`, import.meta.url), "utf8"))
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

const initial = (): EngineState => createInitialState("grid2x4_hex", configOf("f0_mvp_main"))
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
  it("projectInitialTest: 2×4ヘクスの初期状態を、手で書いた正規化表現へ写す（観測13項目すべて）", () => {
    const none = { owner: null, traffic: 0, hasRoad: false, harvestedThisTurn: false }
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
      victoryReason: "NoReason",
      units: { A0: active(3), A1: active(2), B0: resting(4), B1: resting(5) },
      tiles: { 0: none, 1: none, 2: a, 3: a, 4: b, 5: b, 6: none, 7: none },
      treasury: { A: 0, B: 0 },
      connectedTiles: { A: [2, 3], B: [4, 5] },
      defeatedEnemyCount: { A: 0, B: 0 },
      vpBreakdown: null,
    })
  })

  it("initialMatchesModelTest: エンジンの初期状態が、Witness 反例（main・ten）の初期状態と完全に一致する", () => {
    for (const id of ["W0-01", "W0-07", "W0-08"]) {
      expect(diffCanonical(decodeModelState(witnessState(id, 0)), projectEngineState(initial())), id).toEqual([])
    }
  })

  it("engineKeysTest: EngineState の項目は、モデルの13変数とエンジン専用の項目（盤面・設定・通し番号・霧の記憶）でちょうど覆われる", () => {
    expect([...ENGINE_ONLY_KEYS].sort()).toEqual(["board", "boardId", "config", "fog", "nextSeq", "pendingRuinsChoices"])
    const m4aStateKeys = ["maxSlotsThisTurn", "science", "exploredRuinsCount", "nextUnitSeq", "rngState", "techs", "techFirstUnlockedTurn"]
    expect([...MODEL_STATE_KEYS, ...ENGINE_ONLY_KEYS, ...m4aStateKeys].sort()).toEqual(Object.keys(initial()).sort())
    expect([...UNIT_FIELDS, "id", "newlyRecruited"].sort()).toEqual(Object.keys(initial().units.A0).sort())
    expect([...TILE_FIELDS, "id", "terrain", "feature", "ruinsExplored", "facilities"].sort()).toEqual(Object.keys(initial().tiles[0] as object).sort())
  })

  it("fogEnabledRejectTest: F0 の射影は霧の記憶 fog を落とすが、霧ありの設定（fogEnabled = true）の状態は黙って写さずに例外にする", () => {
    expect(initial().config.fogEnabled).toBe(false)
    expect(() => projectEngineState(initial())).not.toThrow()
    const foggy = { ...initial(), config: { ...initial().config, fogEnabled: true } } as EngineState
    expect(() => projectEngineState(foggy)).toThrow(ProjectionError)
    expect(() => projectEngineState(foggy)).toThrow(/fogEnabled/)
  })

  it("unknownEngineKeyTest: EngineState・部隊・タイル・VP 内訳に知らない項目があれば、黙って捨てずに例外にする", () => {
    expect(() => projectEngineState({ ...initial(), extra: 1 } as EngineState)).toThrow(ProjectionError)
    expect(() => projectEngineState(withUnit(initial(), "A0", { extra: 1 }))).toThrow(ProjectionError)
    expect(() => projectEngineState(withTile(initial(), 2, { extra: 1 }))).toThrow(ProjectionError)
    expect(() => projectEngineState({ ...initial(), treasury: { A: 0, B: 0, C: 0 } } as unknown as EngineState)).toThrow(ProjectionError)
    let s = initial()
    for (let i = 0; i < 4; i++) s = ok(endPlayerTurn(s))
    expect(s.vpBreakdown).not.toBeNull()
    const vp = s.vpBreakdown as NonNullable<EngineState["vpBreakdown"]>
    expect(() => projectEngineState({ ...s, vpBreakdown: { ...vp, A: { ...vp.A, extra: 1 } } } as EngineState)).toThrow(ProjectionError)
  })

  it("engineConsistencyTest: 部隊ID・タイルID・地形の食い違いは射影できない", () => {
    expect(() => projectEngineState(withUnit(initial(), "A0", { id: "A1" }))).toThrow(ProjectionError)
    expect(() => projectEngineState(withUnit(initial(), "A0", { owner: "B" }))).toThrow(ProjectionError)
    expect(() => projectEngineState(withTile(initial(), 2, { id: 3 }))).toThrow(ProjectionError)
    expect(() => projectEngineState(withTile(initial(), 0, { terrain: "Land" }))).toThrow(ProjectionError)
    const { A0: _removed, ...threeUnits } = initial().units
    expect(() => projectEngineState({ ...initial(), units: threeUnits } as unknown as EngineState)).toThrow(ProjectionError)
  })

  it("victoryReasonTest: 勝敗理由は表記だけを1対1で写し（None→NoReason、Draw→DrawResult）、勝者は変えない", () => {
    expect(VICTORY_REASON_TO_MODEL).toEqual({
      None: "NoReason", CapitalFall: "CapitalFall", EconomicVictory: "EconomicVictory", VpVictory: "VpVictory", ScienceVictory: "ScienceVictory", Draw: "DrawResult",
    })
    let s = initial()
    for (let i = 0; i < 4; i++) s = ok(endPlayerTurn(s))
    expect(projectEngineState(s)).toMatchObject({ status: "Finished", winner: "Draw", victoryReason: "DrawResult" })
    expect(projectEngineState({ ...s, winner: "WinnerA", victoryReason: "EconomicVictory" })).toMatchObject({ winner: "WinnerA", victoryReason: "EconomicVictory" })
    expect(() => projectEngineState({ ...s, victoryReason: "TimeUp" as never })).toThrow(ProjectionError)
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
        ? decodeModelState(edited("W0-01", 0, (s, p) => (s[`${p}units`]["#map"].find((e: any[]) => e[0] === "A0")[1].owner = "B")))
        : projectEngineState(withUnit(initial(), "A0", patch))
    expect(diffCanonical(expected, projectEngineState(initial())).map((d) => d.path)).toEqual([`units.A0.${key}`])
  })

  const tilePatches: Record<(typeof TILE_FIELDS)[number], object> = {
    owner: { owner: "B" },
    traffic: { traffic: 1 },
    hasRoad: { hasRoad: true },
    harvestedThisTurn: { harvestedThisTurn: true },
  }
  it.each(Object.entries(tilePatches))("tileFieldDiffTest: タイルの %s の違いを差分に出す", (key, patch) => {
    const diff = diffCanonical(projectEngineState(initial()), projectEngineState(withTile(initial(), 6, patch)))
    expect(diff.map((d) => d.path)).toEqual([`tiles.6.${key}`])
  })

  const topPatches: Record<string, [Partial<EngineState>, string]> = {
    turn: [{ turn: 2 }, "turn"],
    activePlayer: [{ activePlayer: "B" }, "activePlayer"],
    phase: [{ phase: "GameOver" }, "phase"],
    remainingSlots: [{ remainingSlots: 1 }, "remainingSlots"],
    status: [{ status: "Finished" }, "status"],
    winner: [{ winner: "WinnerA" }, "winner"],
    victoryReason: [{ victoryReason: "CapitalFall" }, "victoryReason"],
    treasury: [{ treasury: { A: 1, B: 0 } }, "treasury.A"],
    connectedTiles: [{ connectedTiles: { A: [3], B: [4, 5] } }, "connectedTiles.A"],
    defeatedEnemyCount: [{ defeatedEnemyCount: { A: 0, B: 1 } }, "defeatedEnemyCount.B"],
    vpBreakdown: [
      { vpBreakdown: { A: { connectedTiles: 8, enclaveTiles: 0, treasury: 0, defeatedEnemies: 0, facilities: 0, science: 0, ruinsExplored: 0, techs: 0, total: 8 }, B: { connectedTiles: 8, enclaveTiles: 0, treasury: 0, defeatedEnemies: 0, facilities: 0, science: 0, ruinsExplored: 0, techs: 0, total: 8 } } },
      "vpBreakdown",
    ],
  }
  it.each(Object.entries(topPatches))("topFieldDiffTest: %s の違いを差分に出す", (_key, [patch, path]) => {
    const diff = diffCanonical(projectEngineState(initial()), projectEngineState({ ...initial(), ...patch }))
    expect(diff.map((d) => d.path)).toEqual([path])
  })

  it("setOrderTest: visitedThisTurn・connectedTiles は順序を問わないが、重複は隠さない", () => {
    const base = withUnit(initial(), "A0", { visitedThisTurn: [3, 6] })
    expect(diffCanonical(projectEngineState(base), projectEngineState(withUnit(initial(), "A0", { visitedThisTurn: [6, 3] })))).toEqual([])
    expect(diffCanonical(projectEngineState(base), projectEngineState(withUnit(initial(), "A0", { visitedThisTurn: [3, 6, 6] })))).not.toEqual([])
    const conn = { ...initial(), connectedTiles: { A: [3, 2], B: [5, 4] } }
    expect(diffCanonical(projectEngineState(initial()), projectEngineState(conn))).toEqual([])
  })
})

describe("decodeModelState", () => {
  it("modelKeysTest: 比べない変数は lastAction・frozen・history の3つだけ", () => {
    expect([...MODEL_AUXILIARY_KEYS].sort()).toEqual(["frozen", "history", "lastAction"])
    const raw = rawWitness("W0-01")
    const locals = raw.vars.map((name) => name.split("::").at(-1)).sort()
    expect(locals).toEqual([...MODEL_STATE_KEYS, ...MODEL_AUXILIARY_KEYS].sort())
  })

  it("unknownModelVariableTest: 知らない変数があれば例外にする", () => {
    expect(() => decodeModelState(edited("W0-01", 0, (s, p) => (s[`${p}extra`] = true)))).toThrow(ProjectionError)
  })

  it("missingModelVariableTest: 状態変数が欠けていれば例外にする", () => {
    expect(() => decodeModelState(edited("W0-01", 0, (s, p) => delete s[`${p}treasury`]))).toThrow(ProjectionError)
  })

  it("unknownModelFieldTest: 部隊・タイルに知らない項目があれば例外にする", () => {
    expect(() => decodeModelState(edited("W0-01", 0, (s, p) => (s[`${p}units`]["#map"][0][1].extra = true)))).toThrow(ProjectionError)
    expect(() => decodeModelState(edited("W0-01", 0, (s, p) => (s[`${p}tiles`]["#map"][0][1].extra = true)))).toThrow(ProjectionError)
  })

  it("modelOwnerAndVpTest: 領有 None / Some を null / 勢力に、NoVp を null に、決着時の VpOf を内訳に写す", () => {
    const state = decodeModelState(witnessState("W0-01", 0))
    expect(state.tiles["1"]?.owner).toBeNull()
    expect(state.tiles["3"]?.owner).toBe("A")
    expect(state.vpBreakdown).toBeNull()
    const raw = rawWitness("W0-06")
    const last = decodeModelState(witnessState("W0-06", raw.states.length - 1))
    expect(last).toMatchObject({ status: "Finished", victoryReason: "EconomicVictory" })
    expect(last.vpBreakdown?.["A"]).toMatchObject({ connectedTiles: 16, total: expect.any(Number) })
  })
})

describe("要約（lastAction）", () => {
  const blank = {
    unit: "-", fromTile: -1, toTile: -1, dealt: 0, taken: 0, killed: false,
    roadBuilt: [], captured: [], firstArrival: [], stableConnected: [], stableEnclave: [], healed: [],
  }

  it("summaryStepTest: 1歩の移動の要約がエンジンのイベントから組み立てたものと一致する", () => {
    const model = decodeModelSummary(witnessState("W0-01", 1))
    expect(model).toMatchObject({ kind: "StepMoveAction", player: "A" })
    const result = stepUnit(initial(), model.unit as UnitId, model.toTile)
    expect(projectEngineSummary("StepMove", initial(), result.events)).toEqual(model)
  })

  it("summaryAttackAndRoadTest: 攻撃の要約は攻撃前の位置・与えた/受けたダメージ・撃破・道路化を持つ", () => {
    const before = ok(stepUnit(initial(), "A0", 6))
    const failed = attackUnit(before, "A0", 5)
    expect(projectEngineSummary("MeleeAttack", before, failed.events)).toEqual({
      ...blank, kind: "MeleeAttackAction", player: "A", unit: "A0", fromTile: 6, toTile: 5, dealt: 2, taken: 2,
    })
    const killed = attackUnit(ok(failed), "A1", 5)
    expect(projectEngineSummary("MeleeAttack", ok(failed), killed.events)).toMatchObject({ unit: "A1", fromTile: 2, killed: true, taken: 0, roadBuilt: [] })
  })

  it("summaryEndSettlementTest: 手番終了の要約は領有・先着・安定生産（接続/飛び地）・回復をイベントから組み立てる", () => {
    let s = ok(stepUnit(initial(), "A0", 6))
    s = ok(attackUnit(s, "A0", 5))
    s = ok(attackUnit(s, "A1", 5))
    const end = endPlayerTurn(s)
    expect(projectEngineSummary("EndPlayerTurn", s, end.events)).toEqual({
      ...blank, kind: "EndPlayerTurnAction", player: "A", captured: [5, 6], firstArrival: [5, 6], stableConnected: [2, 3], healed: ["A0"],
    })
  })

  it("summaryBlankTest: 決着後・初期は部隊なしの空の要約になる（モデルの初期状態の要約と一致）", () => {
    expect(projectEngineSummary("stayFinished", initial(), [])).toEqual({ ...blank, kind: "StayFinishedAction", player: "A" })
    expect(projectEngineSummary("init", undefined, [])).toEqual({ ...blank, kind: "NoAction", player: "A" })
    expect(decodeModelSummary(witnessState("W0-01", 0))).toEqual({ ...blank, kind: "NoAction", player: "A" })
  })

  it("preSnapshotTest: lastAction の遷移前の写し（資金・撃破数を含む）は、1つ前の状態と一致する", () => {
    const pre = decodeModelPre(witnessState("W0-01", 1))
    const prev = decodeModelState(witnessState("W0-01", 0))
    expect(pre).toEqual({
      turn: prev.turn, activePlayer: prev.activePlayer, remainingSlots: prev.remainingSlots, units: prev.units, tiles: prev.tiles,
      treasury: prev.treasury, defeatedEnemyCount: prev.defeatedEnemyCount,
    })
  })
})
