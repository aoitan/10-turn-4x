import { describe, expect, it } from "vitest"
import { checkWitness, decodeFinalScene, describeScene } from "../../scripts/f1-witness.mjs"

type Cmd = { unit: string; path: number[] } | null
type UnitSpec = [pos: number, hp: number]

const int = (value: number) => ({ "#bigint": String(value) })
const set = (items: unknown[]) => ({ "#set": items })
const map = (entries: Array<[unknown, unknown]>) => ({ "#map": entries })
const UNIT = { "#tup": [] }
const owner = (value: string | null) => (value === null ? { tag: "None", value: UNIT } : { tag: "Some", value })
const command = (cmd: Cmd) =>
  cmd === null ? { tag: "NoCommand", value: UNIT } : { tag: "Move", value: { unit: cmd.unit, path: cmd.path.map(int) } }
const unitsOf = (units: Record<string, UnitSpec>) =>
  map(Object.entries(units).map(([id, [pos, hp]]) => [id, { owner: id[0], pos: int(pos), hp: int(hp) }]))

function scene(overrides: {
  pre: Record<string, UnitSpec>
  post: Record<string, UnitSpec>
  a?: Cmd
  b?: Cmd
  events?: Record<string, unknown>
  preOwners?: Record<number, string | null>
  owners?: Record<number, string | null>
  traffic?: Record<number, number>
  vars?: Record<string, unknown>
}) {
  const preOwners = overrides.preOwners ?? {}
  const owners = { ...preOwners, ...overrides.owners }
  const tileIds = [0, 1, 2, 3, 4, 5, 6]
  const v = "f1_witnesses::f1_machine::"
  return {
    [`${v}turn`]: int(1),
    [`${v}phase`]: { tag: "ResolvingSlot", value: UNIT },
    [`${v}status`]: { tag: "Playing", value: UNIT },
    [`${v}winner`]: { tag: "NoWinner", value: UNIT },
    [`${v}units`]: unitsOf(overrides.post),
    [`${v}tiles`]: map(tileIds.map((t) => [int(t), {
      owner: owner(owners[t] ?? null), traffic: int(overrides.traffic?.[t] ?? 0), hasRoad: false,
    }])),
    [`${v}movedThisTurn`]: set([]),
    [`${v}postFinishSteps`]: int(0),
    [`${v}lastStepEvents`]: {
      slot: int(1),
      lastCommands: map([["A", command(overrides.a ?? null)], ["B", command(overrides.b ?? null)]]),
      lastPreSlotUnits: unitsOf(overrides.pre),
      lastPreSlotOwners: map(tileIds.map((t) => [int(t), owner(preOwners[t] ?? null)])),
      lastPreSlotTraffic: map(tileIds.map((t) => [int(t), int(0)])),
      sameDestConflicts: set([]), headOnConflicts: set([]), mutualKills: set([]),
      dependentMovesFailedToMelee: set([]), d11BlockedCount: int(0), d13SecondCombatOccurred: false,
      ...overrides.events,
    },
    ...overrides.vars,
  }
}

const OFF: UnitSpec = [-1, 0]
const pushback = scene({
  pre: { A0: [1, 4], A1: [2, 4], B0: [5, 4], B1: [4, 4] },
  post: { A0: [1, 4], A1: [2, 2], B0: [5, 4], B1: [4, 2] },
  a: { unit: "A1", path: [3] },
  b: { unit: "B1", path: [3] },
  events: { sameDestConflicts: set(["A1", "B1"]) },
})

describe("反例ITFの最終状態の読み取り", () => {
  it("変数名の接頭辞を外して読む", () => {
    const decoded = decodeFinalScene([pushback])
    expect(decoded.pre["A1"]).toEqual({ pos: 2, hp: 4 })
    expect(decoded.units["A1"]).toEqual({ pos: 2, hp: 2 })
    expect(decoded.commands).toEqual({ A: { unit: "A1", path: [3] }, B: { unit: "B1", path: [3] } })
  })

  it("最終状態の出来事を1行で書く", () => {
    const text = describeScene([pushback, pushback])
    expect(text).toContain("反例2状態")
    expect(text).toContain("A1: 2→3")
    expect(text).toContain("B1: 4→3")
    expect(text).toContain("A1 2(HP4)→2(HP2)")
    expect(text).not.toContain("A0 1(HP4)")
  })

  it("状態がなければエラーにする", () => {
    expect(() => decodeFinalScene([])).toThrow("状態がありません")
  })
})

describe("Witnessの中身の確認", () => {
  it("押し戻しの反例を受け入れ、別の事象を受け入れない", () => {
    expect(() => checkWitness("W-01b", [pushback])).not.toThrow()
    expect(() => checkWitness("W-01a", [pushback])).toThrow("W-01a")
    expect(() => checkWitness("W-09", [pushback])).toThrow("W-09")
  })

  it("要約だけが立っていて盤面が伴わない反例を受け入れない", () => {
    const fake = scene({
      pre: { A0: [1, 4], A1: [2, 4], B0: [5, 4], B1: [4, 4] },
      post: { A0: [1, 4], A1: [2, 4], B0: [5, 4], B1: [4, 4] },
      a: { unit: "A1", path: [3] },
      b: { unit: "B1", path: [3] },
      events: { sameDestConflicts: set(["A1", "B1"]), mutualKills: set(["A1", "B1"]) },
    })
    expect(() => checkWitness("W-09", [fake])).toThrow("W-09")
    expect(() => checkWitness("W-01a", [fake])).toThrow("W-01a")
    // 同着なのにHPが減っていない。
    expect(() => checkWitness("W-01b", [fake])).toThrow("W-01b")
  })

  it("相打ちで領有が変わった反例を受け入れない", () => {
    const base = {
      pre: { A0: [1, 4], A1: [2, 2], B0: [5, 4], B1: [4, 2] } as Record<string, UnitSpec>,
      post: { A0: [1, 4], A1: OFF, B0: [5, 4], B1: OFF } as Record<string, UnitSpec>,
      a: { unit: "A1", path: [3] },
      b: { unit: "B1", path: [3] },
      events: { sameDestConflicts: set(["A1", "B1"]), mutualKills: set(["A1", "B1"]) },
    }
    expect(() => checkWitness("W-09", [scene(base)])).not.toThrow()
    expect(() => checkWitness("W-09", [scene({ ...base, owners: { 3: "A" } })])).toThrow("W-09")
    expect(() => checkWitness("W-09", [scene({ ...base, traffic: { 3: 1 } })])).toThrow("W-09")
  })

  it("通過マスが領有された反例をW-03として受け入れない", () => {
    const base = {
      pre: { A0: OFF, A1: [2, 4], B0: [5, 4], B1: OFF } as Record<string, UnitSpec>,
      post: { A0: OFF, A1: [4, 4], B0: [5, 4], B1: OFF } as Record<string, UnitSpec>,
      a: { unit: "A1", path: [3, 4] },
      traffic: { 3: 1, 4: 1 },
    }
    expect(() => checkWitness("W-03", [scene({ ...base, owners: { 4: "A" } })])).not.toThrow()
    expect(() => checkWitness("W-03", [scene({ ...base, owners: { 3: "A", 4: "A" } })])).toThrow("W-03")
  })

  it("D-13は残HPでの第2戦闘（HP4から同じ枠で消滅）を求める", () => {
    const base = {
      pre: { A0: [6, 4], A1: [1, 4], B0: [4, 4], B1: [5, 4] } as Record<string, UnitSpec>,
      post: { A0: [6, 2], A1: [5, 4], B0: [4, 4], B1: OFF } as Record<string, UnitSpec>,
      a: { unit: "A1", path: [5] },
      b: { unit: "B1", path: [6] },
      events: { d13SecondCombatOccurred: true, dependentMovesFailedToMelee: set(["A1"]) },
    }
    expect(() => checkWitness("W-D13", [scene(base)])).not.toThrow()
    expect(() => checkWitness("W-01c", [scene(base)])).not.toThrow()
    expect(() => checkWitness("W-D13", [scene({ ...base, pre: { ...base.pre, B1: [5, 2] } })])).toThrow("W-D13")
  })

  it("W-11は決着後の状態が直前から変わっていないことを求める", () => {
    const v = "f1_witnesses::f1_machine::"
    const finished = (pos: number) => scene({
      pre: { A0: [pos, 4], A1: [2, 4], B0: OFF, B1: OFF },
      post: { A0: [pos, 4], A1: [2, 4], B0: OFF, B1: OFF },
      vars: {
        [`${v}status`]: { tag: "Finished", value: UNIT },
        [`${v}winner`]: { tag: "WinnerA", value: UNIT },
        [`${v}postFinishSteps`]: int(1),
      },
    })
    expect(() => checkWitness("W-11", [finished(5), finished(5)])).not.toThrow()
    expect(() => checkWitness("W-11", [finished(5), finished(4)])).toThrow("W-11")
    expect(() => checkWitness("W-11", [finished(5)])).toThrow("W-11")
  })

  it("W-08は命令も鏡写しであることを求め、同着とすれ違いを区別する", () => {
    const base = {
      pre: { A0: [1, 4], A1: [2, 4], B0: [5, 4], B1: [4, 4] } as Record<string, UnitSpec>,
      post: { A0: [1, 4], A1: [2, 2], B0: [5, 4], B1: [4, 2] } as Record<string, UnitSpec>,
    }
    const headOn = { headOnConflicts: set(["A1", "B1"]) }
    const symmetric = scene({ ...base, a: { unit: "A1", path: [3, 4] }, b: { unit: "B1", path: [3, 2] }, events: headOn })
    const lopsided = scene({ ...base, a: { unit: "A1", path: [3] }, b: { unit: "B1", path: [3, 2] }, events: headOn })
    expect(() => checkWitness("W-08", [symmetric])).not.toThrow()
    expect(() => checkWitness("W-08h", [symmetric])).not.toThrow()
    expect(() => checkWitness("W-08s", [symmetric])).toThrow("W-08s")
    expect(() => checkWitness("W-08", [lopsided])).toThrow("W-08")
    expect(() => checkWitness("W-08h", [lopsided])).toThrow("W-08h")
    expect(() => checkWitness("W-08s", [pushback])).not.toThrow()
    expect(() => checkWitness("W-08h", [pushback])).toThrow("W-08h")
  })

  it("未知のWitness名はエラーにする", () => {
    expect(() => checkWitness("W-99", [pushback])).toThrow("W-99")
  })
})
