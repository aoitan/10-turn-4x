import { describe, expect, it } from "vitest"
import { duplicateFirstTurn } from "./helpers/duplicate-json.ts"
import { checkTurnWitness } from "../../scripts/f1-turn-witness.mjs"
import { convertTlcTraceToItf, convertTlcTraceText } from "../../scripts/tlc-trace-to-itf.mjs"
import { parseItfTrace } from "../mbt/itf-parser.ts"

function unit(owner: string, pos: number, opts: Partial<{
  hp: number
  mp: number
  actedThisTurn: boolean
  hasMovedThisTurn: boolean
  visitedThisTurn: number[]
  stationedAtTurnStart: number
}> = {}) {
  return {
    owner,
    pos,
    hp: opts.hp ?? 4,
    mp: opts.mp ?? 0,
    actedThisTurn: opts.actedThisTurn ?? false,
    hasMovedThisTurn: opts.hasMovedThisTurn ?? false,
    visitedThisTurn: opts.visitedThisTurn ?? [],
    stationedAtTurnStart: opts.stationedAtTurnStart ?? pos,
  }
}

function initialTlcTiles() {
  return {
    "0": { owner: { None: { tag: "UNIT" } }, traffic: 0, hasRoad: false },
    "1": { owner: { None: { tag: "UNIT" } }, traffic: 0, hasRoad: false },
    "2": { owner: { Some: "A" }, traffic: 0, hasRoad: false },
    "3": { owner: { Some: "A" }, traffic: 0, hasRoad: false },
    "4": { owner: { Some: "B" }, traffic: 0, hasRoad: false },
    "5": { owner: { Some: "B" }, traffic: 0, hasRoad: false },
    "6": { owner: { None: { tag: "UNIT" } }, traffic: 0, hasRoad: false },
    "7": { owner: { None: { tag: "UNIT" } }, traffic: 0, hasRoad: false },
  }
}

function initialTlcUnits() {
  return {
    A0: unit("A", 3, { mp: 2, visitedThisTurn: [3] }),
    A1: unit("A", 2, { mp: 2, visitedThisTurn: [2] }),
    B0: unit("B", 4),
    B1: unit("B", 5),
  }
}

function sampleW01TlcTrace() {
  const p = "f1_turn_witnesses_f1_turn_machine_"
  const u0 = initialTlcUnits()
  const t0 = initialTlcTiles()

  const u1 = {
    ...u0,
    A1: unit("A", 1, { mp: 1, actedThisTurn: true, hasMovedThisTurn: true, visitedThisTurn: [1, 2], stationedAtTurnStart: 2 }),
  }
  const t1 = {
    ...t0,
    "1": { owner: { None: { tag: "UNIT" } }, traffic: 1, hasRoad: false },
  }

  const u2 = {
    A0: unit("A", 3),
    A1: unit("A", 1, { stationedAtTurnStart: 2 }),
    B0: unit("B", 4, { mp: 2, visitedThisTurn: [4] }),
    B1: unit("B", 5, { mp: 2, visitedThisTurn: [5] }),
  }
  const t2 = {
    ...t1,
    "1": { owner: { Some: "A" }, traffic: 1, hasRoad: false },
  }

  const vars = [
    "lastAction", "status", "winner", "activePlayer", "units", "tiles",
    "postFinishSteps", "frozen", "turn", "phase", "remainingSlots",
  ].map((name) => `${p}${name}`)

  const makeState = (overrides: Record<string, unknown>): Record<string, any> => ({
    [`${p}turn`]: 1,
    [`${p}activePlayer`]: "A",
    [`${p}phase`]: { PlayerTurn: { tag: "UNIT" } },
    [`${p}remainingSlots`]: 2,
    [`${p}status`]: { Playing: { tag: "UNIT" } },
    [`${p}winner`]: { NoWinner: { tag: "UNIT" } },
    [`${p}units`]: u0,
    [`${p}tiles`]: t0,
    [`${p}frozen`]: [],
    [`${p}postFinishSteps`]: 0,
    [`${p}lastAction`]: {
      kind: { NoAction: { tag: "UNIT" } },
      player: "A",
      unit: "-",
      fromTile: -1,
      toTile: -1,
      dealt: 0,
      taken: 0,
      killed: false,
      preTurn: 1,
      preActivePlayer: "A",
      preRemainingSlots: 2,
      preUnits: u0,
      preTiles: t0,
    },
    ...overrides,
  })

  const states: [number, Record<string, any>][] = [
    [1, makeState({})],
    [
      2,
      makeState({
        [`${p}remainingSlots`]: 1,
        [`${p}units`]: u1,
        [`${p}tiles`]: t1,
        [`${p}lastAction`]: {
          kind: { StepMoveAction: { tag: "UNIT" } },
          player: "A",
          unit: "A1",
          fromTile: 2,
          toTile: 1,
          dealt: 0,
          taken: 0,
          killed: false,
          preTurn: 1,
          preActivePlayer: "A",
          preRemainingSlots: 2,
          preUnits: u0,
          preTiles: t0,
        },
      }),
    ],
    [
      3,
      makeState({
        [`${p}activePlayer`]: "B",
        [`${p}remainingSlots`]: 2,
        [`${p}units`]: u2,
        [`${p}tiles`]: t2,
        [`${p}lastAction`]: {
          kind: { EndPlayerTurnAction: { tag: "UNIT" } },
          player: "A",
          unit: "-",
          fromTile: -1,
          toTile: -1,
          dealt: 0,
          taken: 0,
          killed: false,
          preTurn: 1,
          preActivePlayer: "A",
          preRemainingSlots: 1,
          preUnits: u1,
          preTiles: t1,
        },
      }),
    ],
  ]

  return {
    vars,
    counterexample: { state: states },
  }
}

describe("convertTlcTraceToItf", () => {
  it("TLC JSONトレースを厳格なITFへ変換し、JSチェッカーとTS MBTの両方を通過する", () => {
    const itf = convertTlcTraceToItf(sampleW01TlcTrace())

    expect(itf["#meta"].format).toBe("ITF")
    expect(itf.vars).toContain("f1_turn_witnesses::f1_turn_machine::units")
    expect(itf.states).toHaveLength(3)

    const s0 = itf.states[0]!
    expect(s0["f1_turn_witnesses::f1_turn_machine::turn"]).toEqual({ "#bigint": "1" })
    expect(s0["f1_turn_witnesses::f1_turn_machine::phase"]).toEqual({ tag: "PlayerTurn", value: { tag: "UNIT" } })
    expect(s0["f1_turn_witnesses::f1_turn_machine::frozen"]).toEqual({ "#set": [] })
    expect(s0["f1_turn_witnesses::f1_turn_machine::tiles"]["#map"][0]).toEqual([
      { "#bigint": "0" },
      { owner: { tag: "None", value: { tag: "UNIT" } }, traffic: { "#bigint": "0" }, hasRoad: false },
    ])
    expect(s0["f1_turn_witnesses::f1_turn_machine::units"]["#map"][0][0]).toBe("A0")

    expect(checkTurnWitness("W-01", itf.states)).toContain("反例3状態")
    // M3-T03 で MBT の本線は F0 に切り替えた（F1 モデルには経済・回復が無く、M3 の TS コアと全項目では比べられない）。
    // F1 の変換結果は、独立チェッカーと MBT 用の厳格 ITF パーサーが読めることで確かめる。
    expect(parseItfTrace(JSON.parse(JSON.stringify(itf))).states).toHaveLength(3)
  })

  it("非空の frozen（Snapshot集合）も ITF へ変換できる", () => {
    const raw = sampleW01TlcTrace()
    const p = "f1_turn_witnesses_f1_turn_machine_"
    raw.counterexample.state[0]![1][`${p}frozen`] = [
      {
        turn: 1,
        activePlayer: "B",
        phase: { GameOver: { tag: "UNIT" } },
        remainingSlots: 0,
        status: { Finished: { tag: "UNIT" } },
        winner: { WinnerB: { tag: "UNIT" } },
        units: initialTlcUnits(),
        tiles: initialTlcTiles(),
      },
    ]
    const itf = convertTlcTraceToItf(raw)
    const frozen = itf.states[0]!["f1_turn_witnesses::f1_turn_machine::frozen"]
    expect(frozen["#set"]).toHaveLength(1)
    expect(frozen["#set"][0].winner).toEqual({ tag: "WinnerB", value: { tag: "UNIT" } })
    expect(frozen["#set"][0].tiles["#map"][2]).toEqual([
      { "#bigint": "2" },
      { owner: { tag: "Some", value: "A" }, traffic: { "#bigint": "0" }, hasRoad: false },
    ])
  })

  it("状態0件・必須変数欠損・不正なタイルキーを拒否する", () => {
    expect(() => convertTlcTraceToItf({ vars: [], counterexample: { state: [] } })).toThrow()

    const missingVar = sampleW01TlcTrace()
    delete missingVar.counterexample.state[0]![1]["f1_turn_witnesses_f1_turn_machine_turn"]
    expect(() => convertTlcTraceToItf(missingVar)).toThrow(/turn/)

    const badTile = sampleW01TlcTrace()
    badTile.counterexample.state[0]![1]["f1_turn_witnesses_f1_turn_machine_tiles"] = {
      abc: { owner: { None: { tag: "UNIT" } }, traffic: 0, hasRoad: false },
    }
    expect(() => convertTlcTraceToItf(badTile)).toThrow(/整数/)
  })
})

// M3-A01-S03: TLC -dumpTrace json の生テキストも、JSON.parse の上書きより前に重複メンバーを拒否する。
describe("convertTlcTraceToItf: TLC JSON テキストの重複メンバー", () => {
  const text = () => JSON.stringify(sampleW01TlcTrace())
  it("tlcTextAcceptTest: 重複のないテキストはオブジェクト版と同じ ITF に変換する", () => {
    expect(convertTlcTraceText(convertTlcTraceToItf, text())).toEqual(convertTlcTraceToItf(JSON.parse(text())))
  })
  it("tlcTextDuplicateTurnTest: 状態0の turn を重複させた TLC JSON テキストを拒否する（JSON.parse では元と同じ値になる）", () => {
    const forged = duplicateFirstTurn(text(), "999")
    expect(JSON.parse(forged)).toEqual(JSON.parse(text()))
    expect(() => convertTlcTraceText(convertTlcTraceToItf, forged)).toThrow(/重複/)
  })
})
