// src/web/controller.ts の単体テスト（T04）。画面の状態遷移を DOM なしで確かめる。
import { describe, expect, it } from "vitest"
import { createInitialState } from "../../src/core/engine.ts"
import { getBoardPreset } from "../../src/core/map-graph.ts"
import type { UnitId } from "../../src/core/types.ts"
import {
  SELECTABLE_BOARDS,
  availableActions,
  confirmPlots,
  createApp,
  finishTurn,
  resolveSlotStep,
  restartGame,
  selectBoard,
  withInput,
} from "../../src/web/controller.ts"
import type { AppState } from "../../src/web/controller.ts"
import { clickTile, selectSlot, setRelaxed } from "../../src/web/plot-input.ts"

/** 枠を選び、部隊のマスと経路のマスを順にクリックして、予約を入力する。 */
function plot(app: AppState, player: "A" | "B", slot: number, unitId: UnitId, path: readonly number[]): AppState {
  let input = selectSlot(app.input, player, slot)
  input = clickTile(input, app.game, app.game.units[unitId].pos)
  for (const tile of path) input = clickTile(input, app.game, tile)
  return withInput(app, input)
}

const texts = (app: AppState): string[] => app.log.map((entry) => entry.text)

/** 予約を確定して、全枠を解決し、ターンを終える。 */
function playIdleTurn(app: AppState): AppState {
  return finishTurn(resolveSlotStep(resolveSlotStep(confirmPlots(app))))
}

describe("盤面の選択", () => {
  it("selectableBoardsTest: 切り替えられるのは固定5盤面（テスト用の十字は含まない）", () => {
    expect(SELECTABLE_BOARDS).toEqual([
      "linear7",
      "grid2x4_square4",
      "grid2x4_hex",
      "grid3x3_square4",
      "grid3x3_hex",
    ])
  })

  for (const boardId of SELECTABLE_BOARDS) {
    it(`createAppBoardTest: ${boardId} で開始できる`, () => {
      const app = createApp(boardId)
      expect(app.boardId).toBe(boardId)
      expect(app.game.turn).toBe(1)
      expect(app.game.phase).toBe("Plotting")
      expect(app.log).toEqual([])
      expect(app.rejections).toEqual([])
    })
  }

  it("createAppDefaultTest: 既定の盤面は7マスの一列", () => {
    expect(createApp().boardId).toBe("linear7")
  })

  it("selectBoardTest: 盤面を替えると最初から始まり、記録は盤面の選択だけになる", () => {
    let app = plot(createApp(), "A", 1, "A1", [3])
    app = confirmPlots(app)
    const next = selectBoard(app, "grid3x3_hex")
    expect(next.boardId).toBe("grid3x3_hex")
    expect(next.game.turn).toBe(1)
    expect(next.game.phase).toBe("Plotting")
    expect(next.game.context.board.graph.tileIds).toHaveLength(9)
    expect(next.input.draft.A.every((command) => command.type === "NoCommand")).toBe(true)
    expect(next.log).toHaveLength(1)
    expect(next.log[0]?.tone).toBe("system")
    expect(next.log[0]?.text).toContain("3×3 ヘクス6近傍")
    expect(next.rejections).toEqual([])
  })

  it("selectBoardKeepsRelaxedTest: 盤面を替えても不正入力モードは保つ", () => {
    const app = withInput(createApp(), setRelaxed(createApp().input, true))
    expect(selectBoard(app, "grid2x4_hex").input.relaxed).toBe(true)
  })

  it("restartGameTest: やり直すと同じ盤面の初期状態に戻る", () => {
    let app = playIdleTurn(createApp("grid2x4_square4"))
    expect(app.game.turn).toBe(2)
    app = restartGame(app)
    expect(app.boardId).toBe("grid2x4_square4")
    expect(app.game.turn).toBe(1)
    expect(app.game.nextSeq).toBe(0)
    expect(app.log).toHaveLength(1)
    expect(app.log[0]?.text).toContain("最初からやり直し")
    expect(app.log[0]?.text).toContain("2×4 正方形4近傍")
  })

  it("restartAfterFinishTest: 決着後でもやり直すと操作できる", () => {
    let app = createApp()
    for (let i = 0; i < 10; i++) app = playIdleTurn(app)
    expect(app.game.status).toBe("Finished")
    app = restartGame(app)
    expect(app.game.status).toBe("Playing")
    expect(availableActions(app).confirmPlots).toBe(true)
  })
})

describe("予約の確定", () => {
  it("confirmPlotsOkTest: 両軍の予約を確定すると枠1の解決待ちになる", () => {
    let app = plot(createApp(), "A", 1, "A1", [3])
    app = plot(app, "B", 1, "B1", [3])
    const confirmed = confirmPlots(app)
    expect(confirmed.game.phase).toBe("ResolvingSlot")
    expect(confirmed.game.slot).toBe(1)
    expect(confirmed.game.plots.A[0]).toEqual({ type: "Move", unitId: "A1", path: [3] })
    expect(confirmed.game.plots.B[0]).toEqual({ type: "Move", unitId: "B1", path: [3] })
    expect(confirmed.rejections).toEqual([])
    expect(texts(confirmed).at(-1)).toContain("予約を確定")
    expect(confirmed.input.draft.A.every((command) => command.type === "NoCommand")).toBe(true)
    expect(confirmed.input.active).toBeNull()
  })

  it("confirmPlotsWaitOnlyTest: 全員待機でも確定できる", () => {
    expect(confirmPlots(createApp()).game.phase).toBe("ResolvingSlot")
  })

  it("confirmPlotsRelaxedKeepsTest: 確定しても不正入力モードは保つ", () => {
    const app = withInput(createApp(), setRelaxed(createApp().input, true))
    expect(confirmPlots(app).input.relaxed).toBe(true)
  })

  it("confirmRejectedDuplicateTest: 同じ部隊を枠1と枠2に割り当てるとエンジンが理由つきで拒否する", () => {
    let app = withInput(createApp(), setRelaxed(createApp().input, true))
    app = plot(app, "A", 1, "A1", [3])
    app = plot(app, "A", 2, "A1", [3])
    const rejected = confirmPlots(app)
    expect(rejected.game).toBe(app.game)
    expect(rejected.game.phase).toBe("Plotting")
    expect(rejected.rejections).toHaveLength(1)
    expect(rejected.rejections[0]).toContain("勢力A")
    expect(rejected.rejections[0]).toContain("1部隊1ターン1コマンド")
    expect(rejected.input.draft).toEqual(app.input.draft)
    const last = rejected.log.at(-1)
    expect(last?.tone).toBe("rejection")
    expect(last?.text).toBe(rejected.rejections[0])
  })

  it("confirmRejectedSeaTest: 海への予約は進入できない地形として拒否される", () => {
    let app = withInput(createApp(), setRelaxed(createApp().input, true))
    app = plot(app, "A", 1, "A0", [0])
    const rejected = confirmPlots(app)
    expect(rejected.rejections[0]).toContain("進入できない地形")
  })

  it("confirmRejectedNonAdjacentTest: 非隣接の予約は隣接していない移動として拒否される", () => {
    let app = withInput(createApp(), setRelaxed(createApp().input, true))
    app = plot(app, "A", 1, "A1", [5])
    expect(confirmPlots(app).rejections[0]).toContain("隣接していない")
  })

  it("confirmRejectedRoundTripTest: 往復の予約は出発元へ戻る経路として拒否される", () => {
    let app = withInput(createApp(), setRelaxed(createApp().input, true))
    app = plot(app, "A", 1, "A1", [3, 2])
    expect(confirmPlots(app).rejections[0]).toContain("往復")
  })

  it("confirmRejectedOpponentUnitTest: 相手の部隊の予約は自勢力の部隊ではないとして拒否される", () => {
    let app = withInput(createApp(), setRelaxed(createApp().input, true))
    app = plot(app, "A", 1, "B0", [4])
    expect(confirmPlots(app).rejections[0]).toContain("自勢力の部隊ではない")
  })

  it("confirmRejectedPathLengthTest: 3マスの経路は長さが不正として拒否される", () => {
    let app = withInput(createApp(), setRelaxed(createApp().input, true))
    app = plot(app, "A", 1, "A1", [3, 4, 5])
    expect(confirmPlots(app).rejections[0]).toContain("長さが不正")
  })

  it("confirmRejectedBothTest: 両勢力に不備があれば2件とも出る", () => {
    let app = withInput(createApp(), setRelaxed(createApp().input, true))
    app = plot(app, "A", 1, "A0", [0])
    app = plot(app, "B", 1, "B0", [6])
    const rejected = confirmPlots(app)
    expect(rejected.rejections).toHaveLength(2)
    expect(rejected.rejections[0]).toContain("勢力A")
    expect(rejected.rejections[1]).toContain("勢力B")
    expect(rejected.log.filter((entry) => entry.tone === "rejection")).toHaveLength(2)
  })

  it("rejectionClearedTest: 直しをやり直して確定すると、拒否の表示は消える", () => {
    let app = withInput(createApp(), setRelaxed(createApp().input, true))
    app = plot(app, "A", 1, "A0", [0])
    const rejected = confirmPlots(app)
    expect(rejected.rejections).toHaveLength(1)
    const fixed = confirmPlots({ ...rejected, input: createApp().input })
    expect(fixed.rejections).toEqual([])
    expect(fixed.game.phase).toBe("ResolvingSlot")
  })

  it("confirmWrongPhaseTest: 解決中の確定はフェーズ違いとして拒否される", () => {
    const resolving = confirmPlots(createApp())
    const again = confirmPlots(resolving)
    expect(again.game).toBe(resolving.game)
    expect(again.rejections.length).toBeGreaterThan(0)
    expect(again.rejections[0]).toContain("予約できるフェーズではない")
  })
})

describe("1枠ずつの解決", () => {
  it("resolveStepTest: 枠1→枠2→ターン終了の順に進む", () => {
    const confirmed = confirmPlots(createApp())
    expect(availableActions(confirmed)).toEqual({
      confirmPlots: false,
      resolveSlot: true,
      endTurn: false,
      editPlots: false,
    })
    const first = resolveSlotStep(confirmed)
    expect(first.game.phase).toBe("ResolvingSlot")
    expect(first.game.slot).toBe(2)
    const second = resolveSlotStep(first)
    expect(second.game.phase).toBe("EndingTurn")
    expect(availableActions(second)).toEqual({
      confirmPlots: false,
      resolveSlot: false,
      endTurn: true,
      editPlots: false,
    })
    const next = finishTurn(second)
    expect(next.game.turn).toBe(2)
    expect(next.game.phase).toBe("Plotting")
    expect(availableActions(next)).toEqual({
      confirmPlots: true,
      resolveSlot: false,
      endTurn: false,
      editPlots: true,
    })
  })

  it("resolveLogTest: 解決した枠のイベントが時系列で記録に積まれる", () => {
    let app = plot(createApp(), "A", 1, "A1", [3])
    app = confirmPlots(app)
    const before = app.log.length
    const resolved = resolveSlotStep(app)
    const added = resolved.log.slice(before)
    expect(added.length).toBeGreaterThan(0)
    expect(added.every((entry) => entry.tone === "event")).toBe(true)
    expect(added.every((entry) => entry.slot === 1 && entry.turn === 1)).toBe(true)
    expect(added.some((entry) => entry.text.startsWith("移動:"))).toBe(true)
    expect(added.at(-1)?.text).toContain("枠1の解決完了")
  })

  it("skipLogUsesSummaryTest: 失効した予約は、枠の要約から出発元つきで記録される", () => {
    let app = plot(createApp(), "A", 1, "A0", [2])
    app = resolveSlotStep(confirmPlots(app))
    const skipped = app.log.find((entry) => entry.text.startsWith("予約の失効"))
    expect(skipped).toBeDefined()
    expect(skipped?.text).toContain("マス1→2")
    expect(skipped?.text).toContain("到着マスに味方部隊がいる")
  })

  it("endTurnLogTest: ターン終了も記録され、slot は null", () => {
    const app = playIdleTurn(createApp())
    const ended = app.log.find((entry) => entry.text.startsWith("ターン1終了"))
    expect(ended).toBeDefined()
    expect(ended?.slot).toBeNull()
    expect(ended?.turn).toBe(1)
  })

  it("noOpOutOfPhaseTest: フェーズに合わない操作は何も変えない", () => {
    const fresh = createApp()
    expect(resolveSlotStep(fresh)).toBe(fresh)
    expect(finishTurn(fresh)).toBe(fresh)
    const resolving = confirmPlots(fresh)
    expect(finishTurn(resolving)).toBe(resolving)
  })

  it("immutableAppTest: 操作は元の画面状態を書き換えない", () => {
    const app = confirmPlots(createApp())
    const snapshot = JSON.stringify({ log: app.log, phase: app.game.phase, slot: app.game.slot })
    resolveSlotStep(app)
    expect(JSON.stringify({ log: app.log, phase: app.game.phase, slot: app.game.slot })).toBe(snapshot)
  })
})

describe("決着後のロック（P-11、D-12）", () => {
  it("timeUpLockTest: 10ターン終えると時間切れになり、すべての操作が止まる", () => {
    let app = createApp()
    for (let turn = 1; turn <= 10; turn++) {
      expect(app.game.turn).toBe(turn)
      expect(app.game.status).toBe("Playing")
      app = playIdleTurn(app)
    }
    expect(app.game.status).toBe("Finished")
    expect(app.game.winner).toBe("TimeUp")
    expect(app.game.phase).toBe("GameOver")
    expect(availableActions(app)).toEqual({
      confirmPlots: false,
      resolveSlot: false,
      endTurn: false,
      editPlots: false,
    })
    const text = texts(app).join("\n")
    expect(text).toContain("時間切れ")
    expect(text).toContain("勝敗なし")
  })

  it("timeUpNoOpTest: 時間切れのあとの操作は状態を変えず、確定は決着済みとして拒否される", () => {
    let app = createApp()
    for (let i = 0; i < 10; i++) app = playIdleTurn(app)
    expect(resolveSlotStep(app)).toBe(app)
    expect(finishTurn(app)).toBe(app)
    const rejected = confirmPlots(app)
    expect(rejected.game).toBe(app.game)
    expect(rejected.rejections).toHaveLength(2)
    expect(rejected.rejections[0]).toContain("決着済み")
  })

  it("capitalFallLockTest: 首都陥落で決着すると、以降の操作は止まる", () => {
    const preset = getBoardPreset("linear7")
    const setup = { ...preset, initialUnits: { A0: 1, A1: 4, B0: 2, B1: 3 } }
    let app: AppState = { ...createApp("linear7"), game: createInitialState(setup) }
    app = plot(app, "A", 1, "A1", [5])
    app = resolveSlotStep(confirmPlots(app))
    expect(app.game.status).toBe("Finished")
    expect(app.game.winner).toBe("WinnerA")
    expect(app.game.phase).toBe("GameOver")
    const text = texts(app).join("\n")
    expect(text).toContain("首都陥落")
    expect(text).toContain("勢力Aの勝利")
    expect(availableActions(app)).toEqual({
      confirmPlots: false,
      resolveSlot: false,
      endTurn: false,
      editPlots: false,
    })
    expect(resolveSlotStep(app)).toBe(app)
    expect(finishTurn(app)).toBe(app)
    expect(confirmPlots(app).rejections[0]).toContain("決着済み")
  })

  it("lockedInputTest: 決着後は予約のクリックが NotPlotting になる", () => {
    let app = createApp()
    for (let i = 0; i < 10; i++) app = playIdleTurn(app)
    const input = clickTile(selectSlot(app.input, "A", 1), app.game, 1)
    expect(input.hint).toEqual({ kind: "NotPlotting" })
  })
})
