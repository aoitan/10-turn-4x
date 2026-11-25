// src/web/plot-input.ts の単体テスト（T04）。1人で両軍の2枠を予約入力・編集する状態遷移。
import { describe, expect, it } from "vitest"
import { createInitialState, submitTurnPlots } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import {
  clearSlot,
  clickTile,
  createPlotInput,
  deselect,
  reachableTiles,
  resetDraft,
  selectSlot,
  setRelaxed,
  setWait,
  toTurnPlot,
} from "../../src/web/plot-input.ts"
import type { PlotInput } from "../../src/web/plot-input.ts"

const linear = createInitialState("linear7")
const fresh = (state: EngineState = linear): PlotInput => createPlotInput(state.context.config)

/** 枠を選び、部隊のマスをクリックし、経路のマスを順にクリックする。 */
function enter(
  input: PlotInput,
  state: EngineState,
  player: "A" | "B",
  slot: number,
  unitId: "A0" | "A1" | "B0" | "B1",
  path: readonly number[],
): PlotInput {
  let next = selectSlot(input, player, slot)
  next = clickTile(next, state, state.units[unitId].pos)
  for (const tile of path) next = clickTile(next, state, tile)
  return next
}

describe("createPlotInput", () => {
  it("createPlotInputTest: 両軍とも枠数ぶんの待機で始まり、選択も不正入力モードもない", () => {
    const input = fresh()
    expect(input.draft.A).toEqual([{ type: "NoCommand" }, { type: "NoCommand" }])
    expect(input.draft.B).toEqual([{ type: "NoCommand" }, { type: "NoCommand" }])
    expect(input.active).toBeNull()
    expect(input.selectedUnit).toBeNull()
    expect(input.relaxed).toBe(false)
    expect(input.hint).toBeNull()
  })
})

describe("予約の入力", () => {
  it("selectUnitThenPathTest: 枠→部隊→1歩目→2歩目の順で経路が下書きに入る", () => {
    let input = selectSlot(fresh(), "A", 1)
    expect(input.active).toEqual({ player: "A", slot: 1 })
    input = clickTile(input, linear, 2)
    expect(input.selectedUnit).toBe("A1")
    expect(input.draft.A[0]).toEqual({ type: "NoCommand" })
    input = clickTile(input, linear, 3)
    expect(input.draft.A[0]).toEqual({ type: "Move", unitId: "A1", path: [3] })
    input = clickTile(input, linear, 4)
    expect(input.draft.A[0]).toEqual({ type: "Move", unitId: "A1", path: [3, 4] })
    expect(input.hint).toBeNull()
  })

  it("pathFullTest: 2歩を超える入力は PathFull のヒントで無視される", () => {
    const input = enter(fresh(), linear, "A", 1, "A1", [3, 4])
    const after = clickTile(input, linear, 5)
    expect(after.hint).toEqual({ kind: "PathFull" })
    expect(after.draft).toEqual(input.draft)
  })

  it("autoSlotTest: 枠を選ばずに部隊をクリックすると、その勢力の最初の空き枠が選ばれる", () => {
    const input = clickTile(fresh(), linear, 1)
    expect(input.active).toEqual({ player: "A", slot: 1 })
    expect(input.selectedUnit).toBe("A0")
    const assigned = deselect(enter(fresh(), linear, "B", 1, "B0", [4]))
    expect(assigned.active).toBeNull()
    const second = clickTile(assigned, linear, 4)
    expect(second.active).toEqual({ player: "B", slot: 2 })
    expect(second.selectedUnit).toBe("B1")
  })

  it("noActiveSlotTest: 枠も部隊もない所をクリックすると NoActiveSlot", () => {
    expect(clickTile(fresh(), linear, 3).hint).toEqual({ kind: "NoActiveSlot" })
  })

  it("selectUnitFirstTest: 枠を選んだあと部隊のいないマスは SelectUnitFirst", () => {
    expect(clickTile(selectSlot(fresh(), "A", 1), linear, 3).hint).toEqual({ kind: "SelectUnitFirst" })
  })

  it("strictNotOwnUnitTest: 補助が有効なとき、相手勢力の部隊は選べない", () => {
    const input = clickTile(selectSlot(fresh(), "A", 1), linear, 5)
    expect(input.hint).toEqual({ kind: "NotOwnUnit", unitId: "B0", player: "A" })
    expect(input.selectedUnit).toBeNull()
  })

  it("strictNotAdjacentTest: 補助が有効なとき、隣接していないマスは入らない", () => {
    const input = enter(fresh(), linear, "A", 1, "A1", [])
    const after = clickTile(input, linear, 5)
    expect(after.hint).toEqual({ kind: "NotAdjacent", tile: 5 })
    expect(after.draft.A[0]).toEqual({ type: "NoCommand" })
  })

  it("strictImpassableTest: 補助が有効なとき、海は入らない", () => {
    const after = enter(fresh(), linear, "A", 1, "A0", [0])
    expect(after.hint).toEqual({ kind: "Impassable", tile: 0 })
    expect(after.draft.A[0]).toEqual({ type: "NoCommand" })
  })

  it("strictRoundTripTest: 補助が有効なとき、出発元へ戻る経路は入らない", () => {
    const after = enter(fresh(), linear, "A", 1, "A1", [3, 2])
    expect(after.hint).toEqual({ kind: "RoundTrip", tile: 2 })
    expect(after.draft.A[0]).toEqual({ type: "Move", unitId: "A1", path: [3] })
  })

  it("strictAlreadyAssignedTest: 補助が有効なとき、同じ部隊を別の枠にも割り当てられない", () => {
    const input = enter(fresh(), linear, "A", 1, "A1", [3])
    const after = clickTile(selectSlot(input, "A", 2), linear, 2)
    expect(after.hint).toEqual({ kind: "UnitAlreadyAssigned", unitId: "A1", slot: 1 })
    expect(after.selectedUnit).toBeNull()
  })

  it("reselectOwnUnitTest: 隣接しない自軍の部隊をクリックすると選び直し、経路を消す", () => {
    const input = enter(fresh(), linear, "A", 1, "A1", [3])
    const after = clickTile(input, linear, 1)
    expect(after.selectedUnit).toBe("A0")
    expect(after.draft.A[0]).toEqual({ type: "NoCommand" })
  })

  it("reselectWhenPathFullTest: 経路が上限のとき、隣接していても自軍の別の部隊をクリックすると選び直す", () => {
    const input = enter(fresh(), linear, "A", 1, "A0", [2, 3])
    const after = clickTile(input, linear, 2)
    expect(after.hint).toBeNull()
    expect(after.selectedUnit).toBe("A1")
    expect(after.draft.A[0]).toEqual({ type: "NoCommand" })
  })

  it("stepOntoFriendTest: 隣接する味方のマスも1歩目として入る（失効は解決時）", () => {
    const after = enter(fresh(), linear, "A", 1, "A1", [1])
    expect(after.draft.A[0]).toEqual({ type: "Move", unitId: "A1", path: [1] })
  })

  it("selectSlotLoadsCommandTest: 入力済みの枠を選ぶと、その部隊が選択中になる", () => {
    const input = enter(fresh(), linear, "A", 1, "A1", [3])
    const other = selectSlot(input, "B", 1)
    expect(other.selectedUnit).toBeNull()
    expect(selectSlot(other, "A", 1).selectedUnit).toBe("A1")
  })

  it("bothPlayersTest: 勢力ごとに枠1・枠2を独立に入力できる", () => {
    let input = enter(fresh(), linear, "A", 1, "A1", [3])
    input = enter(input, linear, "A", 2, "A0", [2])
    input = enter(input, linear, "B", 1, "B1", [3])
    input = enter(input, linear, "B", 2, "B0", [4])
    expect(toTurnPlot(input)).toEqual({
      A: [
        { type: "Move", unitId: "A1", path: [3] },
        { type: "Move", unitId: "A0", path: [2] },
      ],
      B: [
        { type: "Move", unitId: "B1", path: [3] },
        { type: "Move", unitId: "B0", path: [4] },
      ],
    })
  })
})

describe("不正入力モード（理由つき拒否の実地確認用）", () => {
  const relaxed = (): PlotInput => setRelaxed(fresh(), true)

  it("relaxedFlagTest: setRelaxed で切り替わる", () => {
    expect(relaxed().relaxed).toBe(true)
    expect(setRelaxed(relaxed(), false).relaxed).toBe(false)
  })

  it("relaxedDuplicateTest: 同じ部隊を枠1と枠2の両方に割り当てられる", () => {
    let input = enter(relaxed(), linear, "A", 1, "A1", [3])
    input = enter(input, linear, "A", 2, "A1", [3])
    expect(input.draft.A[0]).toEqual({ type: "Move", unitId: "A1", path: [3] })
    expect(input.draft.A[1]).toEqual({ type: "Move", unitId: "A1", path: [3] })
  })

  it("relaxedOpponentUnitTest: 相手勢力の部隊を自分の枠に割り当てられる", () => {
    const input = enter(relaxed(), linear, "A", 1, "B0", [4])
    expect(input.draft.A[0]).toEqual({ type: "Move", unitId: "B0", path: [4] })
  })

  it("relaxedNonAdjacentSeaRoundTripTest: 非隣接・海・往復をそのまま入力できる", () => {
    expect(enter(relaxed(), linear, "A", 1, "A1", [5]).draft.A[0]).toEqual({ type: "Move", unitId: "A1", path: [5] })
    expect(enter(relaxed(), linear, "A", 1, "A0", [0]).draft.A[0]).toEqual({ type: "Move", unitId: "A0", path: [0] })
    expect(enter(relaxed(), linear, "A", 1, "A1", [3, 2]).draft.A[0]).toEqual({ type: "Move", unitId: "A1", path: [3, 2] })
  })

  it("relaxedThreeStepsTest: 3歩まで入力でき、4歩目は PathFull", () => {
    const three = enter(relaxed(), linear, "A", 1, "A1", [3, 4, 5])
    expect(three.draft.A[0]).toEqual({ type: "Move", unitId: "A1", path: [3, 4, 5] })
    expect(clickTile(three, linear, 6).hint).toEqual({ kind: "PathFull" })
  })
})

describe("待機・クリア・リセット", () => {
  it("waitTest: 待機は枠を NoCommand にして選択を外す", () => {
    const input = enter(fresh(), linear, "A", 1, "A1", [3])
    const after = setWait(input, "A", 1)
    expect(after.draft.A[0]).toEqual({ type: "NoCommand" })
    expect(after.active).toBeNull()
    expect(after.selectedUnit).toBeNull()
  })

  it("clearSlotTest: クリアは枠を NoCommand にし、その枠を選択中のまま部隊の選択だけ外す", () => {
    const input = enter(fresh(), linear, "A", 1, "A1", [3, 4])
    const after = clearSlot(input, "A", 1)
    expect(after.draft.A[0]).toEqual({ type: "NoCommand" })
    expect(after.active).toEqual({ player: "A", slot: 1 })
    expect(after.selectedUnit).toBeNull()
    expect(after.draft.A[1]).toEqual(input.draft.A[1])
  })

  it("resetDraftTest: 下書きと選択を空に戻し、不正入力モードは保つ", () => {
    const input = enter(setRelaxed(fresh(), true), linear, "A", 1, "A1", [3])
    const after = resetDraft(input, linear.context.config)
    expect(after.draft.A[0]).toEqual({ type: "NoCommand" })
    expect(after.active).toBeNull()
    expect(after.relaxed).toBe(true)
  })

  it("immutableTest: 操作は元の入力を書き換えない", () => {
    const input = selectSlot(fresh(), "A", 1)
    const snapshot = JSON.stringify(input)
    clickTile(input, linear, 2)
    setWait(input, "A", 1)
    clearSlot(input, "A", 1)
    expect(JSON.stringify(input)).toBe(snapshot)
  })
})

describe("予約を受け付けないフェーズ", () => {
  it("notPlottingTest: 解決中はクリックを無視して NotPlotting を示す", () => {
    const submitted = submitTurnPlots(linear, toTurnPlot(fresh()))
    if (!submitted.ok) throw new Error("提出に失敗")
    const input = selectSlot(fresh(), "A", 1)
    const after = clickTile(input, submitted.state, 2)
    expect(after.hint).toEqual({ kind: "NotPlotting" })
    expect(after.selectedUnit).toBeNull()
  })

  it("notPlottingAfterFinishTest: 決着後も NotPlotting", () => {
    const finished: EngineState = { ...linear, status: "Finished", phase: "GameOver", winner: "TimeUp" }
    expect(clickTile(selectSlot(fresh(), "A", 1), finished, 2).hint).toEqual({ kind: "NotPlotting" })
  })
})

describe("reachableTiles（ハイライト）", () => {
  it("reachFirstStepTest: 出発元から1歩と2歩で届くマス（海・出発元は除く）", () => {
    expect(reachableTiles(linear, "A1", [])).toEqual({ step1: [1, 3], step2: [4] })
  })

  it("reachSecondStepTest: 1歩目を入れたあとは2歩目の候補だけ", () => {
    expect(reachableTiles(linear, "A1", [3])).toEqual({ step1: [4], step2: [] })
  })

  it("reachFullPathTest: 経路が上限なら候補なし", () => {
    expect(reachableTiles(linear, "A1", [3, 4])).toEqual({ step1: [], step2: [] })
  })

  it("reachHexTest: ヘクスは斜めの辺の隣接も1歩に含む", () => {
    const hex = createInitialState("grid2x4_hex")
    const square = createInitialState("grid2x4_square4")
    const hexReach = reachableTiles(hex, "A0", []).step1
    const squareReach = reachableTiles(square, "A0", []).step1
    for (const tile of squareReach) expect(hexReach).toContain(tile)
    expect(hexReach.length).toBeGreaterThan(squareReach.length)
  })

  it("reachDeadUnitTest: 消滅した部隊は候補なし", () => {
    const dead: EngineState = { ...linear, units: { ...linear.units, A0: { ...linear.units.A0, pos: -1, hp: 0 } } }
    expect(reachableTiles(dead, "A0", [])).toEqual({ step1: [], step2: [] })
  })
})
