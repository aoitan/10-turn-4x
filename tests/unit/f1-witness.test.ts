import { readFileSync } from "node:fs"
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
    [`${v}slot`]: int(1),
    [`${v}plots`]: map(["A", "B"].map((p) => [p, [command(null), command(null)]])),
    [`${v}actedThisTurn`]: set([]),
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

type RawState = Record<string, any>
/** 固定反例の状態（毎回読み直すので、書き換えてよい）。 */
const fixtureStates = (id: string): RawState[] =>
  JSON.parse(readFileSync(new URL(`../mbt/fixtures/witnesses/${id}.itf.json`, import.meta.url), "utf8")).states
const keyOf = (state: RawState, name: string): string =>
  Object.keys(state).find((key) => key === name || key.endsWith(`::${name}`)) as string

/** タイル t の道路フラグを反転した写し。 */
function withRoad(state: RawState, t: number): RawState {
  const copy = structuredClone(state)
  const entry = copy[keyOf(copy, "tiles")]["#map"].find(([key]: [{ "#bigint": string }]) => key["#bigint"] === String(t))
  entry[1].hasRoad = !entry[1].hasRoad
  return copy
}

/** 部隊 id の所有者を書き換えた写し。 */
function withUnitOwner(state: RawState, id: string, player: string): RawState {
  const copy = structuredClone(state)
  const entry = copy[keyOf(copy, "units")]["#map"].find(([key]: [string]) => key === id)
  entry[1].owner = player
  return copy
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
    expect(decoded.pre["A1"]).toEqual({ owner: "A", pos: 2, hp: 4 })
    expect(decoded.units["A1"]).toEqual({ owner: "A", pos: 2, hp: 2 })
    expect(decoded.commands).toEqual({ A: { unit: "A1", path: [3] }, B: { unit: "B1", path: [3] } })
  })

  it("decodeAllFieldsTest: 部隊・タイルの全項目と、枠番号・予約を読む（R1-02）", () => {
    const decoded = decodeFinalScene([pushback])
    expect(decoded.units["B0"]).toEqual({ owner: "B", pos: 5, hp: 4 })
    expect(decoded.tiles["3"]).toEqual({ owner: null, traffic: 0, hasRoad: false })
    expect(decoded.nextSlot).toBe(1)
    expect(decoded.plots).toEqual({ A: [null, null], B: [null, null] })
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

  describe("W-11（決着後の凍結）", () => {
    const v = "f1_witnesses::f1_machine::"
    type Vars = Record<string, unknown>
    const finished = (vars: Vars = {}, overrides: Partial<Parameters<typeof scene>[0]> = {}) =>
      scene({
        pre: { A0: [5, 4], A1: [2, 4], B0: OFF, B1: OFF },
        post: { A0: [5, 4], A1: [2, 4], B0: OFF, B1: OFF },
        ...overrides,
        vars: {
          [`${v}phase`]: { tag: "GameOver", value: UNIT },
          [`${v}slot`]: int(0),
          [`${v}status`]: { tag: "Finished", value: UNIT },
          [`${v}winner`]: { tag: "WinnerA", value: UNIT },
          [`${v}postFinishSteps`]: int(1),
          ...vars,
        },
      })
    const playing = pushback

    it("finishedFrozenTest: 最初の決着から最後まで変わらない反例を受け入れる", () => {
      expect(() => checkWitness("W-11", [playing, finished(), finished()])).not.toThrow()
      expect(() => checkWitness("W-11", [playing, finished(), finished(), finished()])).not.toThrow()
    })

    it("finishedNoStepTest: 決着後に1ステップも進んでいない反例を受け入れない", () => {
      expect(() => checkWitness("W-11", [playing, finished()])).toThrow("W-11")
      // 補助変数 postFinishSteps だけでは、決着後に進んだことにならない。
      expect(() => checkWitness("W-11", [playing, finished({ [`${v}postFinishSteps`]: int(1) })])).toThrow("W-11")
    })

    const changes: [string, RawState][] = [
      ["turn", finished({ [`${v}turn`]: int(2) })],
      ["phase", finished({ [`${v}phase`]: { tag: "Plotting", value: UNIT } })],
      ["slot", finished({ [`${v}slot`]: int(1) })],
      ["status", finished({ [`${v}status`]: { tag: "Playing", value: UNIT } })],
      ["winner", finished({ [`${v}winner`]: { tag: "WinnerB", value: UNIT } })],
      ["units の位置", finished({}, { post: { A0: [4, 4], A1: [2, 4], B0: OFF, B1: OFF } })],
      ["units のHP", finished({}, { post: { A0: [5, 2], A1: [2, 4], B0: OFF, B1: OFF } })],
      ["owners", finished({}, { owners: { 3: "A" } })],
      ["traffic", finished({}, { traffic: { 3: 1 } })],
      ["acted", finished({ [`${v}actedThisTurn`]: set(["A0"]) })],
      ["plots", finished({
        [`${v}plots`]: map([["A", [command({ unit: "A1", path: [3] }), command(null)]], ["B", [command(null), command(null)]]]),
      })],
      ["tiles の道路", withRoad(finished(), 3)],
      ["units の所有者", withUnitOwner(finished(), "B0", "A")],
    ]
    it.each(changes)("finishedChangedTest: 決着後に %s が変わった反例を受け入れない（最後・途中とも）", (_name, changed) => {
      expect(() => checkWitness("W-11", [playing, finished(), changed])).toThrow("W-11")
      // 途中だけ変わって最後の2状態が同じ、または最後に元へ戻る反例も受け入れない。
      expect(() => checkWitness("W-11", [playing, finished(), changed, changed])).toThrow("W-11")
      expect(() => checkWitness("W-11", [playing, finished(), changed, finished(), finished()])).toThrow("W-11")
    })

    it("finishedMapOrderTest: ITFのmapの並びが状態ごとに違っても、中身が同じなら受け入れる", () => {
      const reordered: RawState = finished()
      for (const name of ["units", "tiles", "plots"]) reordered[keyOf(reordered, name)]["#map"].reverse()
      expect(() => checkWitness("W-11", [playing, finished(), reordered])).not.toThrow()
    })

    it("finishedPhaseTest: 決着後ずっと phase が GameOver でない反例を受け入れない", () => {
      const plotting = finished({ [`${v}phase`]: { tag: "Plotting", value: UNIT } })
      expect(() => checkWitness("W-11", [playing, plotting, plotting])).toThrow("W-11")
    })

    it("finishedWinnerTest: 首都陥落の勝者がいない決着を受け入れない", () => {
      const timeUp = finished({ [`${v}winner`]: { tag: "TimeUp", value: UNIT } })
      expect(() => checkWitness("W-11", [playing, timeUp, timeUp])).toThrow("W-11")
    })

    // R1-02: 固定反例の決着後の状態を1項目だけ書き換える。
    const fixtureMutations: [string, (state: RawState) => RawState][] = [
      ["tiles[3].hasRoad の反転", (state) => withRoad(state, 3)],
      ["units.B0.owner を A に変更", (state) => withUnitOwner(state, "B0", "A")],
      ["slot を 1 に変更", (state) => ({ ...state, [keyOf(state, "slot")]: int(1) })],
    ]
    it.each(fixtureMutations)("finishedFixtureMutationTest: 固定反例の決着後に %s をした負例を受け入れない（最後・途中とも）", (_name, mutate) => {
      const states = fixtureStates("W-11")
      expect(() => checkWitness("W-11", states)).not.toThrow()
      const last = states.at(-1) as RawState
      expect(() => checkWitness("W-11", [...states.slice(0, -1), mutate(structuredClone(last))])).toThrow("W-11")
      // 途中の決着後の状態だけを書き換え、最後は元に戻した反例。
      expect(() => checkWitness("W-11", [...states.slice(0, -1), mutate(structuredClone(last)), last])).toThrow("W-11")
    })

    it("finishedPhaseFixtureTest: 固定反例の決着後を phase=Plotting にした負例を受け入れない（A01-03）", () => {
      const states = fixtureStates("W-11")
      expect(() => checkWitness("W-11", states)).not.toThrow()
      const last = states.at(-1) as RawState
      last[keyOf(last, "phase")] = { tag: "Plotting", value: UNIT }
      expect(() => checkWitness("W-11", states)).toThrow("W-11")
    })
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

describe("W-02（1ターンの2枠で、同じ勢力の2部隊が別々に進入する）", () => {
  const v = "f1_witnesses::f1_machine::"
  const START: Record<string, UnitSpec> = { A0: [1, 4], A1: [2, 4], B0: [5, 4], B1: [4, 4] }
  interface SlotSpec {
    turn?: number
    slot: number
    pre: Record<string, UnitSpec>
    post: Record<string, UnitSpec>
    a?: Cmd
    b?: Cmd
  }
  /** 残りの予約 plots（勢力ごとに枠1・枠2）。省略した勢力は予約なし。 */
  type Plots = { A?: [Cmd, Cmd]; B?: [Cmd, Cmd] }
  const plotsVar = (plots: Plots = {}) => ({
    [`${v}plots`]: map((["A", "B"] as const).map((p) => [p, (plots[p] ?? [null, null]).map(command)])),
  })
  // 枠 slot を解決した直後の状態。次に解決する枠は slot+1。plots は解決後に残る予約。
  const resolved = ({ turn = 1, slot, pre, post, a, b, plots }: SlotSpec & { plots?: Plots }) =>
    scene({
      pre, post, a, b,
      events: { slot: int(slot) },
      vars: {
        [`${v}turn`]: int(turn),
        [`${v}slot`]: int(slot < 2 ? slot + 1 : 0),
        [`${v}phase`]: { tag: slot < 2 ? "ResolvingSlot" : "EndingTurn", value: UNIT },
        ...plotsVar(plots),
      },
    })
  // 予約を終えて、枠1の解決を待つ状態。
  const plotted = (units: Record<string, UnitSpec>, turn = 1, plots?: Plots) =>
    scene({
      pre: units, post: units, events: { slot: int(0) },
      vars: { [`${v}turn`]: int(turn), [`${v}slot`]: int(1), ...plotsVar(plots) },
    })
  const MOVE_A1: Cmd = { unit: "A1", path: [3] }
  const MOVE_A0: Cmd = { unit: "A0", path: [2] }
  /** 枠1で A1、枠2で A0 を動かす予約と、枠1を解決した後に残る予約。 */
  const PLOTS: Plots = { A: [MOVE_A1, MOVE_A0] }
  const PLOTS_AFTER1: Plots = { A: [null, MOVE_A0] }
  const AFTER1: Record<string, UnitSpec> = { ...START, A1: [3, 4] }
  const AFTER2: Record<string, UnitSpec> = { ...AFTER1, A0: [2, 4] }
  const first = resolved({ slot: 1, pre: START, post: AFTER1, a: MOVE_A1, plots: PLOTS_AFTER1 })
  const second = resolved({ slot: 2, pre: AFTER1, post: AFTER2, a: MOVE_A0 })
  /** 第2枠の直前に、予約 a2 を残した first。 */
  const firstWith = (a2: Cmd) => resolved({ slot: 1, pre: START, post: AFTER1, a: MOVE_A1, plots: { A: [null, a2] } })

  /** 補助変数の差し替え。部隊IDだけの形と、進入の記録に見える形の両方。 */
  const forged = [
    ["部隊IDの集合", set(["A0", "A1"])],
    ["進入の記録の集合", set([
      { slot: int(1), unit: "A1", start: int(2), dst: int(3) },
      { slot: int(2), unit: "A0", start: int(1), dst: int(2) },
    ])],
  ] as const

  it("twoEntriesTest: 別の枠で2部隊が進入した反例を受け入れる", () => {
    expect(() => checkWitness("W-02", [plotted(START, 1, PLOTS), first, second])).not.toThrow()
  })

  it("auxiliaryIgnoredTest: 補助変数 movedThisTurn が空でも、実際の進入だけで受け入れる", () => {
    const states = fixtureStates("W-02")
    expect(() => checkWitness("W-02", states)).not.toThrow()
    for (const state of states) state[keyOf(state, "movedThisTurn")] = set([])
    expect(() => checkWitness("W-02", states)).not.toThrow()
  })

  it.each(forged)("forgedPushbackFixtureTest: W-01b（同着の押し戻し）の補助変数を%sに差し替えた負例を受け入れない（A01-01）", (_label, moved) => {
    const states = fixtureStates("W-01b")
    expect(() => checkWitness("W-01b", states)).not.toThrow()
    const last = states.at(-1) as RawState
    last[keyOf(last, "movedThisTurn")] = moved
    expect(() => checkWitness("W-02", states)).toThrow("W-02")
  })

  it.each(forged)("forgedPushbackSceneTest: 2枠とも押し戻された場面の補助変数を%sに差し替えても受け入れない", (_label, moved) => {
    const pushed = (slot: number, pre: Record<string, UnitSpec>, post: Record<string, UnitSpec>, a: Cmd, b: Cmd, plots?: Plots) => ({
      ...resolved({ slot, pre, post, a, b, plots }), [`${v}movedThisTurn`]: moved,
    })
    const a2: Cmd = { unit: "A0", path: [2, 3] }
    const b2: Cmd = { unit: "B0", path: [4, 3] }
    const mid: Record<string, UnitSpec> = { ...START, A1: [2, 2], B1: [4, 2] }
    const end: Record<string, UnitSpec> = { ...mid, A0: [1, 2], B0: [5, 2] }
    const states = [
      plotted(START, 1, { A: [MOVE_A1, a2], B: [{ unit: "B1", path: [3] }, b2] }),
      pushed(1, START, mid, MOVE_A1, { unit: "B1", path: [3] }, { A: [null, a2], B: [null, b2] }),
      pushed(2, mid, end, a2, b2),
    ]
    expect(() => checkWitness("W-02", states)).toThrow("W-02")
  })

  it("oneEntryTest: 1部隊しか進入していない反例を受け入れない", () => {
    const held = resolved({ slot: 2, pre: AFTER1, post: AFTER1, a: { unit: "A0", path: [2] } })
    expect(() => checkWitness("W-02", [plotted(START, 1, PLOTS), first, held])).toThrow("W-02")
    expect(() => checkWitness("W-02", [plotted(START, 1, PLOTS), first])).toThrow("W-02")
  })

  it("sameUnitTest: 同じ部隊が2回進入した反例を受け入れない", () => {
    const twice: Cmd = { unit: "A1", path: [4] }
    const again = resolved({ slot: 2, pre: AFTER1, post: { ...AFTER1, A1: [4, 4] }, a: twice })
    expect(() => checkWitness("W-02", [plotted(START, 1, { A: [MOVE_A1, twice] }), firstWith(twice), again])).toThrow("W-02")
  })

  it("differentPlayersTest: 別の勢力の2部隊が進入した反例を受け入れない", () => {
    const moveB1: Cmd = { unit: "B1", path: [3] }
    const other = resolved({ slot: 2, pre: AFTER1, post: { ...AFTER1, B1: [3, 4] }, b: moveB1 })
    const states = [
      plotted(START, 1, { A: [MOVE_A1, null], B: [null, moveB1] }),
      resolved({ slot: 1, pre: START, post: AFTER1, a: MOVE_A1, plots: { B: [null, moveB1] } }),
      other,
    ]
    expect(() => checkWitness("W-02", states)).toThrow("W-02")
  })

  it("differentTurnsTest: 別のターンの進入を足し合わせない", () => {
    const nextTurn = resolved({ turn: 2, slot: 2, pre: AFTER1, post: AFTER2, a: { unit: "A0", path: [2] } })
    const states = [
      plotted(START, 1, PLOTS), first, plotted(AFTER1, 2, { A: [null, MOVE_A0] }),
      resolved({ turn: 2, slot: 1, pre: AFTER1, post: AFTER1, plots: { A: [null, MOVE_A0] } }), nextTurn,
    ]
    expect(() => checkWitness("W-02", states)).toThrow("W-02")
  })

  it("sameSlotTest: 同じ枠の2つの移動では受け入れない", () => {
    const both = resolved({ slot: 1, pre: AFTER1, post: AFTER2, a: { unit: "A0", path: [2] } })
    expect(() => checkWitness("W-02", [plotted(START, 1, PLOTS), first, both])).toThrow("W-02")
  })

  it("wrongDestinationTest: 予約の行き先と違うマスにいる部隊は、進入と数えない", () => {
    const detour: Cmd = { unit: "A0", path: [2, 1] }
    const wrong = resolved({ slot: 2, pre: AFTER1, post: AFTER2, a: detour })
    expect(() => checkWitness("W-02", [plotted(START, 1, { A: [MOVE_A1, detour] }), firstWith(detour), wrong])).toThrow("W-02")
  })

  it("uncommandedTest: 予約されていない部隊の移動は、進入と数えない", () => {
    const unordered = resolved({ slot: 2, pre: AFTER1, post: AFTER2 })
    expect(() => checkWitness("W-02", [plotted(START, 1, { A: [MOVE_A1, null] }), firstWith(null), unordered])).toThrow("W-02")
  })

  it("diedOnEntryTest: 消滅した部隊は、進入と数えない", () => {
    const died = resolved({ slot: 2, pre: AFTER1, post: { ...AFTER1, A0: [2, 0] }, a: { unit: "A0", path: [2] } })
    expect(() => checkWitness("W-02", [plotted(START, 1, PLOTS), first, died])).toThrow("W-02")
  })

  it("preSlotCopyIgnoredTest: 写し lastPreSlotUnits ではなく、直前の状態との差で判定する", () => {
    // 直前の状態ですでに行き先にいる（この枠では動いていない）のに、写しだけが出発元を指している。
    const states = [plotted(START, 1, PLOTS), resolved({ slot: 1, pre: START, post: { ...AFTER1, A0: [2, 4] }, a: MOVE_A1, plots: PLOTS_AFTER1 }), second]
    expect(() => checkWitness("W-02", states)).toThrow("W-02")
  })
  /** 状態 state の予約 plots[player][index] を cmd に差し替える（固定反例の写しを直接書き換える）。 */
  function setPlot(state: RawState, player: string, index: number, cmd: Cmd) {
    const entry = state[keyOf(state, "plots")]["#map"].find(([key]: [string]) => key === player)
    entry[1][index] = command(cmd)
  }

  it("plotRemovedFixtureTest: 固定反例の枠1直前で plots.A[0] だけを NoCommand にした負例を受け入れない（R2-01）", () => {
    const states = fixtureStates("W-02")
    setPlot(states[1] as RawState, "A", 0, null)
    expect(() => checkWitness("W-02", states)).toThrow("W-02")
  })

  it("plotRemovedSecondSlotFixtureTest: 固定反例の枠2直前で plots.A[1] を NoCommand にした負例を受け入れない（R2-01）", () => {
    const states = fixtureStates("W-02")
    setPlot(states[2] as RawState, "A", 1, null)
    expect(() => checkWitness("W-02", states)).toThrow("W-02")
  })

  it("plotRemovedSecondSlotSceneTest: 合成の場面で枠2直前の予約がない（NoCommand）なら、進入と数えない（R2-01）", () => {
    expect(() => checkWitness("W-02", [plotted(START, 1, PLOTS), firstWith(null), second])).toThrow("W-02")
  })

  it.each([
    ["経路が違う（固定反例）", { unit: "A1", path: [2] }],
    ["部隊が違う（固定反例）", { unit: "A0", path: [3] }],
    ["経路の長さが違う（固定反例）", { unit: "A1", path: [3, 4] }],
  ] as const)("plotMismatchFixtureTest: 枠1直前の plots と解決後の lastCommands が食い違う負例を受け入れない: %s（R2-01）", (_label, cmd) => {
    const states = fixtureStates("W-02")
    setPlot(states[1] as RawState, "A", 0, { unit: cmd.unit, path: [...cmd.path] })
    expect(() => checkWitness("W-02", states)).toThrow("W-02")
  })

  it.each([
    ["経路が違う", { unit: "A0", path: [1, 2] }],
    ["部隊が違う", { unit: "A1", path: [2] }],
  ] as const)("plotMismatchSceneTest: 枠2直前の plots と解決後の lastCommands が食い違う場面を受け入れない: %s（R2-01）", (_label, cmd) => {
    const plot = { unit: cmd.unit, path: [...cmd.path] }
    expect(() => checkWitness("W-02", [plotted(START, 1, { A: [MOVE_A1, plot] }), firstWith(plot), second])).toThrow("W-02")
  })
})

describe("W-01c・W-D13（空くはずのマスが空かず、残HPで第2戦闘になる）", () => {
  // B1 は A0 を攻撃して反撃を受け（HP4→2）、空かなかった5で A1 の攻撃を受けて消滅する（HP2→0）。
  type Overrides = Partial<Parameters<typeof scene>[0]>
  const PRE: Record<string, UnitSpec> = { A0: [6, 4], A1: [1, 4], B0: [4, 4], B1: [5, 4] }
  const POST: Record<string, UnitSpec> = { A0: [6, 2], A1: [5, 4], B0: [4, 4], B1: OFF }
  const chain = (overrides: Overrides = {}) =>
    scene({
      pre: PRE, post: POST,
      a: { unit: "A1", path: [5] },
      b: { unit: "B1", path: [6] },
      ...overrides,
      events: { d13SecondCombatOccurred: true, dependentMovesFailedToMelee: set(["A1"]), ...overrides.events },
    })

  it("chainTest: 第1戦闘の反撃と、追従側の第2戦闘がそろった反例を受け入れる", () => {
    expect(() => checkWitness("W-01c", [chain()])).not.toThrow()
    expect(() => checkWitness("W-D13", [chain()])).not.toThrow()
  })

  const negatives: [string, Overrides][] = [
    ["第1戦闘の相手が無傷（守り側 HP2→4 に戻した A01-03 の負例）", { post: { ...POST, A0: [6, 4] } }],
    ["第1戦闘の被害が行き先にいない別部隊に出た", { pre: { ...PRE, A0: [3, 4] }, post: { ...POST, A0: [3, 2] } }],
    ["第1戦闘の相手が消滅した（行き先は空いたはず）", { pre: { ...PRE, A0: [6, 2] }, post: { ...POST, A0: OFF } }],
    ["第1戦闘の相手が別のマスへ動いた", { post: { ...POST, A0: [2, 2] } }],
    ["先行側に移動の予約がない", { b: null }],
    ["先行側の予約が別の部隊", { b: { unit: "B0", path: [0] } }],
    ["先行側の行き先に誰もいない", { b: { unit: "B1", path: [2] } }],
    ["追従側の行き先が先行側の出発元でない", { a: { unit: "A1", path: [2] } }],
    ["追従側の予約が要約の部隊と違う", { a: { unit: "A0", path: [5] } }],
    ["追従側が行き先でないマスにいる", { post: { ...POST, A1: [2, 4] } }],
    ["撃破したのに追従側が出発元に残った", { post: { ...POST, A1: [1, 4] } }],
    ["撃破したのに追従側が反撃を受けた", { post: { ...POST, A1: [5, 2] } }],
    ["先行側がHP2のまま残った（第2戦闘の被害がない）", { post: { ...POST, A1: [1, 4], B1: [5, 2] } }],
    ["先行側が行き先へ進入した", { post: { ...POST, A1: [5, 4], A0: OFF, B1: [6, 2] } }],
    ["要約に追従側がいない", { events: { dependentMovesFailedToMelee: set([]) } }],
  ]
  it.each(negatives)("chainNegativeTest: %s場合は、W-01c も W-D13 も受け入れない", (_label, overrides) => {
    expect(() => checkWitness("W-01c", [chain(overrides)])).toThrow("W-01c")
    expect(() => checkWitness("W-D13", [chain(overrides)])).toThrow("W-D13")
  })

  it("secondFlagTest: W-D13 は第2戦闘の要約も求める", () => {
    expect(() => checkWitness("W-D13", [chain({ events: { d13SecondCombatOccurred: false } })])).toThrow("W-D13")
  })

  it("initialHpTest: W-D13 は先行側がHP4から同じ枠で消滅したことを求める", () => {
    expect(() => checkWitness("W-D13", [chain({ pre: { ...PRE, B1: [5, 2] } })])).toThrow("W-D13")
    expect(() => checkWitness("W-D13", [chain({ pre: { ...PRE, B1: [5, 6] } })])).toThrow("W-D13")
  })

  it("survivingLeaderTest: 先行側が残る設定では、追従側が出発元に残り反撃を受けた反例を W-01c だけが受け入れる", () => {
    // HP4・攻撃力2では到達しない（obsFollowerAlwaysKills）が、規則としてはこの形になる。
    const survived = chain({
      pre: { ...PRE, B1: [5, 8] },
      post: { ...POST, A1: [1, 2], B1: [5, 4] },
    })
    expect(() => checkWitness("W-01c", [survived])).not.toThrow()
    expect(() => checkWitness("W-D13", [survived])).toThrow("W-D13")
    const unhurt = chain({ pre: { ...PRE, B1: [5, 8] }, post: { ...POST, A1: [1, 4], B1: [5, 4] } })
    expect(() => checkWitness("W-01c", [unhurt])).toThrow("W-01c")
  })

  it.each(["W-01c", "W-D13"])("chainFixtureTest: 固定反例 %s の第1戦闘の相手のHPを4に戻した負例を受け入れない", (id) => {
    const states = fixtureStates(id)
    expect(() => checkWitness(id, states)).not.toThrow()
    const last = states.at(-1) as RawState
    const units = last[keyOf(last, "units")]["#map"] as [string, { hp: unknown }][]
    const hurt = units.filter(([, unit]) => JSON.stringify(unit.hp) === JSON.stringify(int(2)))
    expect(hurt).toHaveLength(1)
    for (const [, unit] of hurt) unit.hp = int(4)
    expect(() => checkWitness(id, states)).toThrow(id)
  })
})
