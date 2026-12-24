// src/web/controller.ts の単体テスト（V3-T04）。画面の状態遷移を DOM なしで確かめる。
import { describe, expect, it } from "vitest"
import { createInitialState } from "../../src/core/engine.ts"
import { BOARD_PRESETS } from "../../src/core/map-graph.ts"
import { DEFAULT_RULE_CONFIG, M3_RULE_CONFIG, M4A_RULE_CONFIG, M5C_RULE_CONFIG } from "../../src/core/ruleset.ts"
import { getAvailableMoves, getAvailableRecruitTiles } from "../../src/core/engine.ts"
import { FACILITY_TYPES } from "../../src/core/types.ts"
import type { UnitId } from "../../src/core/types.ts"
import { computeVpBreakdown } from "../../src/core/victory.ts"
import {
  describeTileDetail,
  setCursorTile,
  SELECTABLE_BOARDS,
  buildEconomyHud,
  applyBoardKey,
  availableActions,
  buildFacilityForSelection,
  chooseObjectiveAction,
  configForState,
  toggleSeaPassable,
  triggerRecruit,
  clickOrActivateTile,
  createAppState,
  deselectUnit,
  endCurrentTurn,
  moveCursor,
  restartGame,
  selectBoard,
  toggleUncheckedMode,
} from "../../src/web/controller.ts"
import type { AppState } from "../../src/web/controller.ts"
import { focusedTileIdOf } from "../../src/web/focus.ts"
import { formatRejectionReason } from "../../src/web/messages.ts"

/** 4x5盤で B0 を #11（A0 #5・A1 #10 の隣）へ置いた対面状態。 */
function faceOff(): AppState {
  const preset = BOARD_PRESETS.grid4x5_hex
  const board = { ...preset, initialUnits: { ...preset.initialUnits, B0: 11 } }
  return { ...createAppState("grid4x5_hex"), game: createInitialState("grid4x5_hex", M3_RULE_CONFIG, board) }
}

const click = (app: AppState, ...tiles: number[]): AppState => tiles.reduce((s, t) => clickOrActivateTile(s, t), app)
const unitPos = (app: AppState, id: UnitId): number => app.game.units[id].pos
/** 4×5 盤のマス番号を使う既存回帰テスト用の開始状態。 */
const app4x5 = (): AppState => createAppState("grid4x5_hex")

function finish(app: AppState): AppState {
  let s = app
  for (let i = 0; i < 24 && s.game.status === "Playing"; i++) {
    s = s.game.phase === "ObjectiveChoice" ? chooseObjectiveAction(s, 0) : endCurrentTurn(s)
  }
  return s
}

describe("盤面の選択と開始状態", () => {
  it("selectableBoardsTest: 切り替えられるのはヘクス5盤面で、既定は6x6", () => {
    expect(SELECTABLE_BOARDS).toEqual(["grid6x6_hex", "grid4x5_hex", "grid2x4_hex", "grid3x3_hex", "grid7x7_hex"])
    expect(createAppState().boardId).toBe("grid6x6_hex")
  })

  for (const boardId of SELECTABLE_BOARDS) {
    it(`createStateTest: ${boardId} で開始でき、カーソルは A の最初の部隊にある`, () => {
      const app = createAppState(boardId)
      expect(app.game.turn).toBe(1)
      expect(app.game.activePlayer).toBe("A")
      expect(app.selectedUnitId).toBeNull()
      expect(app.cursorTile).toBe(app.game.units.A0.pos)
      expect(app.uncheckedMode).toBe(false)
      expect(app.lastRejection).toBeNull()
    })
  }

  it("selectBoardTest: 盤面を替えると最初から始め、検証モードは保つ", () => {
    let app = toggleUncheckedMode(click(app4x5(), 5))
    app = selectBoard(app, "grid3x3_hex")
    expect(app.boardId).toBe("grid3x3_hex")
    expect(app.selectedUnitId).toBeNull()
    expect(app.game.turn).toBe(1)
    expect(app.uncheckedMode).toBe(true)
    expect(app.log.at(-1)?.text).toContain("3×3")
  })

  it("restartGameTest: やり直しで状態を初期化する", () => {
    const app = restartGame(endCurrentTurn(createAppState()))
    expect(app.game.turn).toBe(1)
    expect(app.game.activePlayer).toBe("A")
    expect(app.boardId).toBe("grid6x6_hex")
  })
})

describe("選択・1歩移動・選択解除", () => {
  it("selectOwnUnitTest: 自軍部隊のマスで選択し、同じ部隊の再クリックで解除（1歩止め）", () => {
    let app = click(app4x5(), 5)
    expect(app.selectedUnitId).toBe("A0")
    expect(app.cursorTile).toBe(5)
    app = click(app, 5)
    expect(app.selectedUnitId).toBeNull()
  })

  it("switchUnitTest: 別の自軍部隊のマスで選択を切り替える", () => {
    const app = click(app4x5(), 5, 10)
    expect(app.selectedUnitId).toBe("A1")
  })

  it("emptyClickWithoutSelectionTest: 未選択で空マスや敵をクリックしても状態は進まず、案内が出る", () => {
    const app = click(app4x5(), 11)
    expect(app.selectedUnitId).toBeNull()
    expect(app.game.nextSeq).toBe(0)
    expect(app.hint).not.toBeNull()
    expect(app.cursorTile).toBe(11)
  })

  it("stepKeepsSelectionTest: 1歩動いて移動力が残れば選択を維持し、2歩目の後に解除", () => {
    let app = click(createAppState({ boardId: "grid4x5_hex", config: M5C_RULE_CONFIG }), 5, 11)
    expect(unitPos(app, "A0")).toBe(11)
    expect(app.game.units.A0.mp).toBe(1)
    expect(app.selectedUnitId).toBe("A0")
    expect(app.log.some((e) => e.text.includes("A0"))).toBe(true)
    app = click(app, 12)
    expect(unitPos(app, "A0")).toBe(12)
    expect(app.game.units.A0.mp).toBe(0)
    expect(app.selectedUnitId).toBeNull()
  })

  it("candidateOnlyTest: 通常モードで移動候補外のマスは無視し案内を出す（エンジンへ渡さない）", () => {
    const app = click(app4x5(), 5, 6, 19)
    expect(unitPos(app, "A0")).toBe(5)
    expect(app.selectedUnitId).toBe("A0")
    expect(app.lastRejection).toBeNull()
    expect(app.hint).not.toBeNull()
    expect(app.game.nextSeq).toBe(0)
  })

  it("deselectTest: deselectUnit は選択を解除する", () => {
    const app = deselectUnit(click(app4x5(), 5))
    expect(app.selectedUnitId).toBeNull()
    expect(deselectUnit(app)).toEqual(app)
  })
})

describe("攻撃", () => {
  it("attackTest: 隣接する敵のマスで攻撃し、攻撃後は選択を解除する", () => {
    const app = click(faceOff(), 5, 11)
    expect(app.game.units.B0.hp).toBe(2)
    expect(app.game.units.A0.hp).toBe(2)
    expect(app.game.units.A0.mp).toBe(0)
    expect(app.selectedUnitId).toBeNull()
    expect(app.log.some((e) => e.text.includes("近接戦闘"))).toBe(true)
  })

  it("defeatTest: 撃破して進入し、消滅した部隊は選べない", () => {
    let app = click(faceOff(), 5, 11, 10, 11)
    expect(app.game.units.B0.hp).toBe(0)
    expect(unitPos(app, "A1")).toBe(11)
    expect(app.log.some((e) => e.text.includes("撃破"))).toBe(true)
    app = endCurrentTurn(app)
    expect(app.game.activePlayer).toBe("B")
    expect(app.cursorTile).toBe(unitPos(app, "B1"))
  })
})

describe("無制限入力テストモード（拒否文言の確認）", () => {
  it("uncheckedImpassableTest: 山へのクリックをそのままエンジンに渡し、拒否文言を出す", () => {
    const app = click(toggleUncheckedMode(app4x5()), 5, 6)
    expect(app.lastRejection).toContain(formatRejectionReason("ImpassableTerrain"))
    expect(app.game.nextSeq).toBe(0)
    expect(app.selectedUnitId).toBe("A0")
    expect(app.log.at(-1)?.tone).toBe("rejection")
  })

  it("uncheckedNotAdjacentTest: 非隣接マス", () => {
    const app = click(toggleUncheckedMode(app4x5()), 5, 19)
    expect(app.lastRejection).toContain(formatRejectionReason("NotAdjacent"))
  })

  it("uncheckedRevisitTest: 同じ手番に訪問済みのマスへ戻る", () => {
    const app = click(toggleUncheckedMode(app4x5()), 5, 11, 5)
    expect(app.lastRejection).toContain(formatRejectionReason("RevisitInSameTurn"))
  })

  it("uncheckedEnemyUnitTest: 敵部隊だけ選ぼうとすると手番外の拒否文言", () => {
    const app = click(toggleUncheckedMode(app4x5()), 14)
    expect(app.lastRejection).toContain(formatRejectionReason("NotOwnUnit"))
  })

  it("rejectionClearedTest: 次の成功した操作で拒否表示を消す", () => {
    const app = click(toggleUncheckedMode(app4x5()), 5, 6, 11)
    expect(app.lastRejection).toBeNull()
    expect(unitPos(app, "A0")).toBe(11)
  })

  it("toggleTest: 切り替えで往復する", () => {
    const app = createAppState()
    expect(toggleUncheckedMode(toggleUncheckedMode(app)).uncheckedMode).toBe(false)
  })
})

describe("手番終了と決着後ロック", () => {
  it("endTurnTest: 手番終了で B に移り、選択解除・カーソルは B の最初の部隊へ", () => {
    const app = endCurrentTurn(click(app4x5(), 5, 11))
    expect(app.game.activePlayer).toBe("B")
    expect(app.selectedUnitId).toBeNull()
    expect(app.cursorTile).toBe(app.game.units.B0.pos)
    expect(app.log.some((e) => e.text.includes("手番終了"))).toBe(true)
  })

  it("lockAfterFinishTest: 10ターン後の正式 VP 決着（対称盤面で動かなければ完全同点の引き分け）で、以後の操作は無効", () => {
    const done = finish(createAppState())
    expect(done.game.status).toBe("Finished")
    expect(done.game).toMatchObject({ winner: "Draw", victoryReason: "Draw", turn: 10 })
    expect(done.log.at(-1)?.text).toContain("引き分け")
    expect(done.log.at(-1)?.text).toContain("VP A:")
    expect(availableActions(done)).toMatchObject({ endTurn: false, deselect: false, canControlBoard: false })
    const clicked = clickOrActivateTile(done, 5)
    expect(clicked.game).toBe(done.game)
    expect(clicked.selectedUnitId).toBeNull()
    expect(clicked.hint).not.toBeNull()
    expect(endCurrentTurn(done).game).toBe(done.game)
    expect(endCurrentTurn(done).game.turn).toBe(done.game.turn)
  })

  it("lockUncheckedTest: 検証モードでも決着後はエンジンへ渡さない", () => {
    const done = toggleUncheckedMode(finish(createAppState()))
    expect(clickOrActivateTile(done, 5).game).toBe(done.game)
  })

  it("capitalFallTest: 敵首都で手番を終えると首都陥落で決着し、勝者を表示して操作をロックする", () => {
    const preset = BOARD_PRESETS.grid4x5_hex
    const board = { ...preset, initialUnits: { A0: 19, A1: 10, B0: 1, B1: 9 } }
    const start = { ...createAppState("grid4x5_hex"), game: createInitialState("grid4x5_hex", M3_RULE_CONFIG, board) }
    const app = endCurrentTurn(click(start, 19, 14))
    expect(app.game.status).toBe("Finished")
    expect(app.game.winner).toBe("WinnerA")
    expect(app.log.at(-1)?.text).toContain("勝利")
    expect(availableActions(app).canControlBoard).toBe(false)
  })
})

describe("availableActions", () => {
  it("actionsPlayingTest: 進行中は手番終了と盤面操作が有効、選択解除は選択中だけ", () => {
    const app = app4x5()
    expect(availableActions(app)).toMatchObject({ endTurn: true, deselect: false, canControlBoard: true })
    expect(availableActions(click(app, 5)).deselect).toBe(true)
  })
})

describe("moveCursor / applyBoardKey", () => {
  it("moveCursorTest: カーソルだけ動き、ゲーム状態は変わらない", () => {
    const app = app4x5()
    const moved = moveCursor(app, "Right")
    expect(moved.cursorTile).toBe(6)
    expect(moved.game).toBe(app.game)
  })

  it("keyCursorTest: 矢印・WASD・QEZC でカーソルが動く", () => {
    const base = app4x5()
    expect(applyBoardKey(base, "ArrowRight").state.cursorTile).toBe(6)
    expect(applyBoardKey(base, "d").state.cursorTile).toBe(6)
    expect(applyBoardKey(base, "q").state.cursorTile).toBe(0)
    expect(applyBoardKey(base, "c").state.cursorTile).toBe(11)
    expect(applyBoardKey(base, "ArrowRight").handled).toBe(true)
  })

  it("keySelectMoveAttackTest: Enter / Space で選択・1歩移動・攻撃、Esc で解除", () => {
    let s = faceOff()
    s = applyBoardKey(s, "Enter").state
    expect(s.selectedUnitId).toBe("A0")
    s = applyBoardKey(s, "Escape").state
    expect(s.selectedUnitId).toBeNull()
    s = applyBoardKey(s, "Enter").state
    s = applyBoardKey(s, "c").state
    expect(s.cursorTile).toBe(11)
    s = applyBoardKey(s, " ").state
    expect(s.game.units.B0.hp).toBe(2)
    expect(s.selectedUnitId).toBeNull()

    let t = app4x5()
    t = applyBoardKey(applyBoardKey(t, "Enter").state, "C").state
    t = applyBoardKey(t, " ").state
    expect(unitPos(t, "A0")).toBe(11)
    expect(t.selectedUnitId).toBe("A0")
  })

  it("keyFormProtectionTest: textarea 入力中は盤面キーを奪わない", () => {
    const app = app4x5()
    for (const key of ["a", "Enter", " ", "Escape", "ArrowRight"]) {
      const result = applyBoardKey(app, key, "TEXTAREA")
      expect(result.handled).toBe(false)
      expect(result.state).toBe(app)
    }
    expect(applyBoardKey(app, "Enter", "BUTTON").handled).toBe(false)
    expect(applyBoardKey(click(app, 5), "Escape", "BUTTON").state.selectedUnitId).toBeNull()
  })

  it("keyUnknownTest: 未対応のキーは handled=false", () => {
    const app = createAppState()
    expect(applyBoardKey(app, "x")).toEqual({ state: app, handled: false })
  })

  it("keyAfterFinishTest: 決着後はカーソル移動のみ動き、Enter では状態を進めない", () => {
    const done = finish(createAppState())
    expect(applyBoardKey(done, "ArrowRight").state.game).toBe(done.game)
    expect(applyBoardKey(done, "Enter").state.game).toBe(done.game)
  })
})

// ---- M3-T04: 経済 HUD と 7×7 操作 ----
describe("buildEconomyHud（資金・接続/飛地・経済勝利進捗・撃破数・VP）", () => {
  it("hudInitialTest: 開始直後は資金0・接続3・飛地0・撃破0、VP は接続×4", () => {
    const hud = buildEconomyHud(createAppState({ boardId: "grid7x7_hex", config: M5C_RULE_CONFIG }).game)
    expect(hud.final).toBe(false)
    for (const player of ["A", "B"] as const) {
      const row = hud.rows[player]
      expect(row.player).toBe(player)
      expect(row.treasury).toBe(0)
      expect(row.connectedTiles).toBe(3)
      expect(row.enclaveTiles).toBe(0)
      expect(row.defeatedEnemies).toBe(0)
      expect(row.progress).toEqual({
        connected: 3,
        connectedTarget: 8,
        treasury: 0,
        treasuryTarget: 36,
        achieved: false,
        excludeCaptured: false,
        lockedIn: false,
      })
      expect(row.vp).toEqual({ connectedTiles: 12, enclaveTiles: 0, treasury: 0, defeatedEnemies: 0, facilities: 0, science: 0, ruinsExplored: 0, techs: 0, total: 12 })
    }
  })

  it("hudMatchesCoreTest: 手番終了後の HUD はエンジンの資金・撃破数・computeVpBreakdown と一致する", () => {
    let app = createAppState("grid4x5_hex")
    app = endCurrentTurn(click(app, 5, 11))
    app = endCurrentTurn(app)
    const { game } = app
    const hud = buildEconomyHud(game)
    const vp = computeVpBreakdown(game.tiles, game.connectedTiles, game.treasury, game.defeatedEnemyCount, game.config, game)
    for (const player of ["A", "B"] as const) {
      expect(hud.rows[player].treasury).toBe(game.treasury[player])
      expect(hud.rows[player].vp).toEqual(vp[player])
      expect(hud.rows[player].defeatedEnemies).toBe(game.defeatedEnemyCount[player])
      expect(hud.rows[player].connectedTiles).toBe(game.connectedTiles[player].length)
    }
    expect(game.treasury.A).toBeGreaterThan(0)
  })

  it("hudEnclaveTest: 接続していない自領は飛び地に数え、VP の飛地欄に入る", () => {
    const base = createAppState("grid4x5_hex").game
    const tiles = { ...base.tiles, 17: { ...base.tiles[17], owner: "A" as const } }
    const hud = buildEconomyHud({ ...base, tiles })
    expect(hud.rows.A.enclaveTiles).toBe(1)
    expect(hud.rows.A.connectedTiles).toBe(3)
    expect(hud.rows.A.vp!.enclaveTiles).toBe(2)
  })

  it("hudAchievedTest: 接続8以上かつ資金36以上で経済勝利の条件達成と表示する", () => {
    const base = createAppState({ boardId: "grid7x7_hex", config: M5C_RULE_CONFIG }).game
    const ids = Array.from({ length: 8 }, (_, i) => i)
    const hud = buildEconomyHud({ ...base, connectedTiles: { A: ids, B: base.connectedTiles.B }, treasury: { A: 36, B: 0 } })
    expect(hud.rows.A.progress!.achieved).toBe(true)
    expect(hud.rows.B.progress!.achieved).toBe(false)
    const short = buildEconomyHud({ ...base, connectedTiles: { A: ids, B: base.connectedTiles.B }, treasury: { A: 35, B: 0 } })
    expect(short.rows.A.progress!.achieved).toBe(false)
  })

  it("hudFinalTest: 決着後は決着時の VP 内訳（game.vpBreakdown）を確定値として返す", () => {
    const app = finish(createAppState("grid7x7_hex"))
    expect(app.game.status).toBe("Finished")
    const hud = buildEconomyHud(app.game)
    expect(hud.final).toBe(true)
    expect(app.game.vpBreakdown).not.toBeNull()
    expect(hud.rows.A.vp).toEqual(app.game.vpBreakdown!.A)
    expect(hud.rows.B.vp).toEqual(app.game.vpBreakdown!.B)
  })
})

describe("grid7x7_hex の操作", () => {
  it("sevenCreateTest: 7×7 を選ぶと A0 のマス3にカーソルがあり、49マス・10ターンで始まる", () => {
    const app = selectBoard(createAppState(), "grid7x7_hex")
    expect(app.boardId).toBe("grid7x7_hex")
    expect(Object.keys(app.game.tiles)).toHaveLength(49)
    expect(app.cursorTile).toBe(3)
    expect(app.log.at(-1)?.text).toContain("7×7")
  })

  it("sevenKeysTest: 矢印・WASD・QEZC・Enter・Space・Esc が 7×7 で働く", () => {
    let app = selectBoard(createAppState(), "grid7x7_hex")
    const press = (key: string): void => {
      const result = applyBoardKey(app, key, "BODY")
      expect(result.handled, key).toBe(true)
      app = result.state
    }
    press("ArrowDown")
    expect(app.cursorTile).toBe(9)
    press("w")
    expect(app.cursorTile).toBe(2)
    app = { ...app, cursorTile: 3 }
    for (const key of ["a", "d", "q", "e", "z", "c", "ArrowLeft", "ArrowRight"]) press(key)
    app = { ...app, cursorTile: 3 }
    press("Enter")
    expect(app.selectedUnitId).toBe("A0")
    press("Escape")
    expect(app.selectedUnitId).toBeNull()
    press(" ")
    expect(app.selectedUnitId).toBe("A0")
  })

  it("sevenMoveTest: 7×7 で A0 が1歩動き、移動候補外は拒否せず案内だけ出る", () => {
    let app = click(selectBoard(createAppState(), "grid7x7_hex"), 3)
    expect(app.selectedUnitId).toBe("A0")
    app = click(app, 10)
    expect(app.game.units.A0.pos).toBe(3)
    expect(app.hint).not.toBeNull()
    app = click(app, 4)
    expect(app.game.units.A0.pos).toBe(4)
  })

  it("sevenFinishedLockTest: 10ターンの得点決着後は操作できず、案内と HUD が確定値になる", () => {
    const app = finish(selectBoard(createAppState(), "grid7x7_hex"))
    expect(app.game.status).toBe("Finished")
    expect(app.game.victoryReason).toMatch(/VpVictory|Draw/)
    expect(availableActions(app)).toMatchObject({ endTurn: false, deselect: false, canControlBoard: false })
    const locked = click(app, 3)
    expect(locked.selectedUnitId).toBeNull()
    expect(locked.hint).toEqual({ kind: "Locked" })
    expect(locked.game).toBe(app.game)
    expect(endCurrentTurn(app)).toBe(app)
    expect(app.log.at(-1)?.text).toContain("VP")
  })
})

describe("DOM フォーカスのマスを起点にした操作（M3-A01-R01）", () => {
  const base = createAppState("grid4x5_hex")
  const tile = (focusedTileId: number | null, key: string, state = base): AppState => applyBoardKey(state, key, "g", focusedTileId).state

  it("focusActivateTest: カーソルが 6 でも、フォーカス中のマス 10 で Enter / Space すると 10 が操作対象になる", () => {
    const state: AppState = { ...base, cursorTile: 6 }
    for (const key of ["Enter", " "]) {
      const next = tile(10, key, state)
      expect(next.selectedUnitId).toBe("A1")
      expect(next.cursorTile).toBe(10)
    }
  })

  it("focusMoveTest: 矢印・WASD・QEZC はフォーカス中のマスを起点に移動する", () => {
    const state: AppState = { ...base, cursorTile: 14 }
    expect(applyBoardKey(state, "ArrowRight", "g", 10).state.cursorTile).toBe(applyBoardKey({ ...base, cursorTile: 10 }, "ArrowRight").state.cursorTile)
    expect(applyBoardKey(state, "d", "g", 10).state.cursorTile).toBe(applyBoardKey({ ...base, cursorTile: 10 }, "d").state.cursorTile)
    expect(applyBoardKey(state, "q", "g", 10).state.cursorTile).toBe(applyBoardKey({ ...base, cursorTile: 10 }, "q").state.cursorTile)
    expect(applyBoardKey(state, "c", "g", 10).state.cursorTile).toBe(applyBoardKey({ ...base, cursorTile: 10 }, "c").state.cursorTile)
  })

  it("focusNullTest: フォーカスがない（Esc 後など）ときは従来どおりカーソル起点", () => {
    const state: AppState = { ...base, cursorTile: 5 }
    expect(applyBoardKey(state, "Enter", "BODY", null).state.selectedUnitId).toBe("A0")
    expect(applyBoardKey(state, "ArrowRight", "BODY", null).state.cursorTile).toBe(applyBoardKey(state, "ArrowRight", "BODY").state.cursorTile)
  })

  it("focusedTileIdTest: DOM 風の要素から data-tile-id を読み、盤面外は null", () => {
    const el = (attr: string | null) => ({ closest: () => (attr === null ? null : { getAttribute: () => attr }), blur() {} })
    expect(focusedTileIdOf(el("7"))).toBe(7)
    expect(focusedTileIdOf(el(null))).toBeNull()
    expect(focusedTileIdOf(null)).toBeNull()
  })
})

// ---- M4a-T04: 海進入トグル・施設建設・徴兵・動的ユニット ----
/** 手番の資金などを差し替える（状態は読み取り専用なのでコピーして置き換える）。 */
const withGame = (app: AppState, patch: Record<string, unknown>): AppState => ({ ...app, game: { ...app.game, ...patch } as AppState["game"] })
const rich = (app: AppState, treasury = 30): AppState => withGame(app, { treasury: { A: treasury, B: treasury } })
/** M4a 互換（戦闘技術なしで防衛施設を建てられる）の 4x5 盤で始めたアプリ状態。M4a の建設の回帰に使う。 */
const m4aApp = (): AppState => ({ ...createAppState("grid4x5_hex"), game: createInitialState("grid4x5_hex", M4A_RULE_CONFIG) })

describe("海進入トグル（M4a-T04）", () => {
  it("configForStateTest: false は M4a 既定、true は seaPassable だけが違う", () => {
    expect(configForState(false)).toBe(DEFAULT_RULE_CONFIG)
    const sea = configForState(true)
    expect(sea.seaPassable).toBe(true)
    expect({ ...sea, seaPassable: false }).toEqual({ ...DEFAULT_RULE_CONFIG, seaPassable: false })
  })

  it("defaultsTest: 既定は seaPassable・recruiting とも false", () => {
    const app = createAppState("grid7x7_hex")
    expect(app.seaPassable).toBe(false)
    expect(app.recruiting).toBe(false)
    expect(app.game.config.seaPassable).toBe(false)
    expect(createAppState("grid7x7_hex", true).game.config.seaPassable).toBe(true)
  })

  it("toggleTest: 反転して同じ盤面を初期化し直し、検証モードを保ってログに残す", () => {
    let app = toggleUncheckedMode(click(createAppState("grid7x7_hex"), 3))
    app = toggleSeaPassable(app)
    expect(app.seaPassable).toBe(true)
    expect(app.game.config.seaPassable).toBe(true)
    expect(app.boardId).toBe("grid7x7_hex")
    expect(app.uncheckedMode).toBe(true)
    expect(app.selectedUnitId).toBeNull()
    expect(app.game.turn).toBe(1)
    expect(app.log.at(-1)?.text).toContain("海へ進入可")
    const back = toggleSeaPassable(app)
    expect(back.seaPassable).toBe(false)
    expect(back.game.config.seaPassable).toBe(false)
    expect(back.log.at(-1)?.text).toContain("進入不可")
  })

  it("carryOverTest: 盤面の切り替えとやり直しは seaPassable を引き継ぐ", () => {
    const app = toggleSeaPassable(createAppState("grid7x7_hex"))
    expect(selectBoard(app, "grid4x5_hex").game.config.seaPassable).toBe(true)
    expect(restartGame(endCurrentTurn(app)).game.config.seaPassable).toBe(true)
  })

  it("seaRouteTest: トグル ON なら海マスへ1歩動け、OFF なら動けない（航路を試せる）", () => {
    const off = createAppState("grid7x7_hex")
    const on = toggleSeaPassable(off)
    const seaTiles = off.game.board.graph.tileIds.filter((t) => off.game.board.graph.getTerrain(t) === "Sea")
    expect(getAvailableMoves(off.game, "A0").some((t) => seaTiles.includes(t))).toBe(false)
    const sea = getAvailableMoves(on.game, "A0").find((t) => seaTiles.includes(t))
    expect(sea).toBeDefined()
    const moved = click(on, 3, sea!)
    expect(unitPos(moved, "A0")).toBe(sea)
  })
})

describe("施設の建設（D-08）", () => {
  it("buildNeedUnitTest: 通常モードで部隊を選んでいなければ案内だけで、状態は進まない", () => {
    const app = rich(app4x5())
    const next = buildFacilityForSelection(app, "Economic")
    expect(next.hint).toEqual({ kind: "BuildNeedUnit" })
    expect(next.game).toBe(app.game)
  })

  it("buildTest: 首都の部隊で3種を建て、費用が引かれ、部隊は選択解除される", () => {
    for (const facility of FACILITY_TYPES) {
      const app = click(rich(m4aApp()), 5)
      const next = buildFacilityForSelection(app, facility)
      expect(next.game.tiles[5].facilities).toContain(facility)
      expect(next.game.treasury.A).toBe(30 - 6)
      expect(next.selectedUnitId).toBeNull()
      expect(next.lastRejection).toBeNull()
      expect(next.log.at(-1)?.text).toContain("建設")
    }
  })

  it("buildRejectTest: 通常モードでも資金不足・建設済みはエンジンの拒否文言を出す", () => {
    const before = click(m4aApp(), 5)
    const poor = buildFacilityForSelection(before, "Economic")
    expect(poor.lastRejection).toContain("所持資金が足りない")
    expect(poor.game).toBe(before.game)
    const built = buildFacilityForSelection(click(rich(m4aApp()), 5), "Defense")
    const nextRound = endCurrentTurn(endCurrentTurn(built))
    const again = buildFacilityForSelection(click(nextRound, 5), "Defense")
    expect(again.lastRejection).toContain("建設済み")
  })

  it("uncheckedBuildTest: 無制限モードでは部隊未選択でもカーソル上の部隊で建設を試す", () => {
    const app = toggleUncheckedMode(rich(app4x5()))
    const next = buildFacilityForSelection(app, "Science")
    expect(next.game.tiles[5].facilities).toContain("Science")
  })

  it("uncheckedFallbackTest: カーソル上に部隊がなければ手番の先頭部隊を使う", () => {
    const app = { ...toggleUncheckedMode(rich(app4x5())), cursorTile: 0 }
    expect(buildFacilityForSelection(app, "Science").game.tiles[5].facilities).toContain("Science")
  })

  it("uncheckedRejectionsTest: MovedBeforeBuild・NotOwnedLandForBuild・NotOwnUnit・InsufficientTreasury の文言を確認できる", () => {
    const base = toggleUncheckedMode(rich(app4x5()))
    const moved = click(base, 5, 11)
    expect(buildFacilityForSelection(moved, "Economic").lastRejection).toContain("歩く前")
    const elsewhere = { ...moved, selectedUnitId: null, cursorTile: 10 }
    const a1 = buildFacilityForSelection(elsewhere, "Economic")
    expect(a1.game.tiles[10].facilities).toContain("Economic")
    const neutral = withGame(base, { units: { ...base.game.units, A0: { ...base.game.units.A0, pos: 11 } } })
    expect(buildFacilityForSelection({ ...neutral, cursorTile: 11 }, "Economic").lastRejection).toContain("自国の陸マス")
    const enemy = { ...base, cursorTile: 14 }
    expect(buildFacilityForSelection(enemy, "Economic").lastRejection).toContain("手番の勢力の部隊ではない")
    const poor = toggleUncheckedMode(app4x5())
    expect(buildFacilityForSelection({ ...poor, cursorTile: 5 }, "Economic").lastRejection).toContain("所持資金が足りない")
  })

  it("buildLockedTest: 決着後は建設も徴兵も盤面ロックの案内になる", () => {
    const done = finish(app4x5())
    expect(buildFacilityForSelection(done, "Economic").hint).toEqual({ kind: "Locked" })
    expect(triggerRecruit(done).hint).toEqual({ kind: "Locked" })
  })
})

describe("徴兵と不発（D-09）", () => {
  /** 4x5 で A0 を #11 へ動かし、首都 #5 と #0 の2候補を作る。 */
  const twoCandidates = (): AppState => {
    const app = rich(click(app4x5(), 5, 11))
    expect(getAvailableRecruitTiles(app.game)).toEqual([5, 0])
    return { ...app, selectedUnitId: null }
  }

  it("singleCandidateTest: 候補が1マスなら即配置し、費用が引かれ、新部隊 A2 ができる", () => {
    const app = rich(app4x5())
    expect(getAvailableRecruitTiles(app.game)).toEqual([0])
    const next = triggerRecruit(app)
    expect(next.game.units.A2.pos).toBe(0)
    expect(next.game.units.A2.newlyRecruited).toBe(true)
    expect(next.game.treasury.A).toBe(30 - 8)
    expect(next.recruiting).toBe(false)
    expect(next.log.at(-1)?.text).toContain("徴兵")
  })

  it("misfireTest: 候補なしは不発として受理し、資金と科学のボーナスを得る", () => {
    const app = rich(createAppState("grid3x3_hex"))
    expect(getAvailableRecruitTiles(app.game)).toEqual([])
    const next = triggerRecruit(app)
    expect(next.game.units.A2).toBeUndefined()
    expect(next.game.treasury.A).toBe(30 + DEFAULT_RULE_CONFIG.recruitMisfireTreasuryBonus)
    expect(next.game.science.A).toBe(DEFAULT_RULE_CONFIG.recruitMisfireScienceBonus)
    expect(next.log.at(-1)?.text).toContain("徴兵不発")
  })

  it("poorRecruitTest: 資金不足は拒否文言で、状態は進まない", () => {
    const app = app4x5()
    const next = triggerRecruit(app)
    expect(next.lastRejection).toContain("所持資金が足りない")
    expect(next.game).toBe(app.game)
    expect(next.recruiting).toBe(false)
  })

  it("multiCandidateTest: 候補が2マス以上なら選択待ちになり、候補マスのクリックで配置して解除する", () => {
    const wait = triggerRecruit(twoCandidates())
    expect(wait.recruiting).toBe(true)
    expect(wait.hint?.kind).toBe("RecruitChoose")
    expect(wait.game.units.A2).toBeUndefined()
    const done = clickOrActivateTile(wait, 0)
    expect(done.game.units.A2.pos).toBe(0)
    expect(done.recruiting).toBe(false)
  })

  it("secondPressTest: 選択待ちでもう一度押すと先頭候補（首都優先）へ即配置する", () => {
    const done = triggerRecruit(triggerRecruit(twoCandidates()))
    expect(done.game.units.A2.pos).toBe(5)
    expect(done.recruiting).toBe(false)
  })

  it("notCandidateTest: 候補外のマスは案内だけで選択待ちを続け、無制限モードならエンジンの拒否を出す", () => {
    const wait = triggerRecruit(twoCandidates())
    const miss = clickOrActivateTile(wait, 17)
    expect(miss.recruiting).toBe(true)
    expect(miss.hint).toEqual({ kind: "RecruitNotCandidate", tile: 17 })
    expect(miss.game).toBe(wait.game)
    const unchecked = clickOrActivateTile({ ...wait, uncheckedMode: true }, 17)
    expect(unchecked.lastRejection).toContain("徴兵できないマス")
    expect(unchecked.recruiting).toBe(false)
  })

  it("escCancelsTest: Esc・選択解除で選択待ちを取りやめ、手番終了でも解除される", () => {
    const wait = triggerRecruit(twoCandidates())
    expect(availableActions(wait).deselect).toBe(true)
    expect(applyBoardKey(wait, "Escape").state.recruiting).toBe(false)
    expect(deselectUnit(wait).recruiting).toBe(false)
    expect(endCurrentTurn(wait).recruiting).toBe(false)
    expect(selectBoard(wait, "grid4x5_hex").recruiting).toBe(false)
  })

  it("enterRecruitsTest: 選択待ちでマスにフォーカスして Enter すると、そのマスへ配置する", () => {
    const wait = triggerRecruit(twoCandidates())
    const result = applyBoardKey(wait, "Enter", "g", 0)
    expect(result.state.game.units.A2.pos).toBe(0)
  })

  it("recruitedUnitCannotActTest: 徴兵直後の部隊の建設は NewlyRecruited で拒否される（無制限モード）", () => {
    const app = triggerRecruit(toggleUncheckedMode(rich(app4x5())))
    const next = buildFacilityForSelection({ ...app, cursorTile: 0, selectedUnitId: null }, "Economic")
    expect(next.lastRejection).toContain("徴兵されたばかり")
  })
})

describe("動的ユニットとカーソル（M4a-T04）", () => {
  it("firstUnitTileDynamicTest: A0・A1 が消えても、手番開始のカーソルは生存する A2 のマスへ移る", () => {
    const app = triggerRecruit(rich(app4x5()))
    const units = { ...app.game.units, A0: { ...app.game.units.A0, hp: 0 }, A1: { ...app.game.units.A1, hp: 0 } }
    const next = endCurrentTurn(endCurrentTurn(withGame(app, { units })))
    expect(next.game.activePlayer).toBe("A")
    expect(next.cursorTile).toBe(next.game.units.A2.pos)
  })

  it("recruitedSelectableTest: 次の手番では徴兵した部隊を選んで動かせる", () => {
    const app = triggerRecruit(rich(app4x5()))
    const turn = endCurrentTurn(endCurrentTurn(app))
    expect(turn.game.units.A2.newlyRecruited).toBe(false)
    expect(click(turn, 0).selectedUnitId).toBe("A2")
  })
})

describe("availableActions（M4a-T04）", () => {
  it("canBuildTest: 選択中の部隊と資金で建設ボタンの活性が決まる", () => {
    const none = availableActions(rich(app4x5()))
    expect(none.canBuild).toEqual({ Economic: false, Science: false, Defense: false })
    expect(availableActions(click(rich(m4aApp()), 5)).canBuild).toEqual({ Economic: true, Science: true, Defense: true })
    expect(availableActions(click(m4aApp(), 5)).canBuild).toEqual({ Economic: false, Science: false, Defense: false })
    // M4b 既定では、戦闘技術なしの防衛施設は建てられない（DefenseTechRequired）。
    expect(availableActions(click(rich(app4x5()), 5)).canBuild).toEqual({ Economic: true, Science: true, Defense: false })
  })

  it("canBuildUncheckedTest: 無制限モードでは進行中なら常に押せる", () => {
    expect(availableActions(toggleUncheckedMode(app4x5())).canBuild).toEqual({ Economic: true, Science: true, Defense: true })
    expect(availableActions(finish(toggleUncheckedMode(app4x5()))).canBuild).toEqual({ Economic: false, Science: false, Defense: false })
  })

  it("canRecruitTest: 資金・行動枠・候補と不発の準備を返す", () => {
    const poor = availableActions(app4x5())
    expect(poor.canRecruit).toBe(false)
    expect(poor.recruitCandidates).toEqual([0])
    expect(poor.recruitMisfireReady).toBe(false)
    const ok = availableActions(rich(app4x5()))
    expect(ok.canRecruit).toBe(true)
    expect(ok.recruitMisfireReady).toBe(false)
    const misfire = availableActions(rich(createAppState("grid3x3_hex")))
    expect(misfire.recruitCandidates).toEqual([])
    expect(misfire.recruitMisfireReady).toBe(true)
    expect(availableActions(toggleUncheckedMode(app4x5())).canRecruit).toBe(true)
    const done = availableActions(finish(app4x5()))
    expect(done.canRecruit).toBe(false)
    expect(done.recruitCandidates).toEqual([])
  })
})

describe("buildEconomyHud の M4a 項目", () => {
  it("hudM4aTest: 科学・施設数・遺跡探索数・行動枠・シードを返す", () => {
    const built = buildFacilityForSelection(click(rich(app4x5()), 5), "Economic")
    const hud = buildEconomyHud(withGame(built, { science: { A: 3, B: 1 }, exploredRuinsCount: { A: 2, B: 0 } }).game)
    expect(hud.rows.A.science).toBe(3)
    expect(hud.rows.B.science).toBe(1)
    expect(hud.rows.A.facilities).toBe(1)
    expect(hud.rows.B.facilities).toBe(0)
    expect(hud.rows.A.exploredRuins).toBe(2)
    expect(hud.rows.A.maxSlotsThisTurn).toBe(built.game.maxSlotsThisTurn)
    expect(hud.rows.A.remainingSlots).toBe(built.game.remainingSlots)
    expect(hud.rows.A.rngSeed).toBe(DEFAULT_RULE_CONFIG.rngSeed)
  })
})

describe("カーソル同期と詳細表示（M4a-T04-fix1b）", () => {
  const detailOf = (game: Parameters<typeof describeTileDetail>[0], id: number): string =>
    describeTileDetail(game, id).rows.map((r) => `${r.label}:${r.value}`).join("\n")

  it("setCursorTileTest: カーソルを指定マスへ合わせ、同じマスや盤面外のマスは状態を変えない", () => {
    const app = createAppState("grid7x7_hex")
    const moved = setCursorTile(app, 10)
    expect(moved.cursorTile).toBe(10)
    expect(moved.game).toBe(app.game)
    expect(setCursorTile(moved, 10)).toBe(moved)
    expect(setCursorTile(app, 999)).toBe(app)
  })

  it("focusedEnterTest: フォーカス（カーソル同期）したマスに Enter / Space が作用する", () => {
    const app = createAppState("grid7x7_hex")
    const start = app.game.units.A0.pos
    const away = setCursorTile({ ...app, cursorTile: start === 10 ? 11 : 10 }, start)
    expect(applyBoardKey(away, "Enter", "BODY").state.selectedUnitId).toBe("A0")
    expect(applyBoardKey(away, " ", "BODY").state.selectedUnitId).toBe("A0")
  })

  it("tileDetailBasicTest: 首都マスの地形・所有者・補給・通行・収穫・施設・部隊を日本語で出す", () => {
    const game = createAppState("grid7x7_hex").game
    const pos = game.units.A0.pos
    const text = detailOf(game, pos)
    expect(describeTileDetail(game, pos).title).toBe(`マス#${pos}`)
    expect(text).toContain("所有者:勢力A")
    expect(text).toContain("補給状態:本国接続")
    expect(text).toContain("通行:")
    expect(text).toContain("収穫:")
    expect(text).toContain("施設:なし")
    expect(text).toContain("部隊:A0（勢力A、HP4、移動力")
    expect(text).toContain("未行動")
  })

  it("tileDetailVariantsTest: 海・山・未支配・飛び地・施設・遺跡・道路・徴兵直後を区別する", () => {
    const app = createAppState("grid7x7_hex")
    const { graph } = app.game.board
    const sea = graph.tileIds.find((id) => graph.getTerrain(id) === "Sea")!
    const mountain = graph.tileIds.find((id) => graph.getTerrain(id) === "Mountain")!
    expect(detailOf(app.game, sea)).toContain("地形:海")
    expect(detailOf(app.game, sea)).not.toContain("補給状態")
    expect(detailOf(app.game, mountain)).toContain("地形:山")
    const free = graph.tileIds.find((id) => graph.getTerrain(id) === "Land" && app.game.tiles[id]!.owner === null && unitAtNone(app, id))!
    const tiles = { ...app.game.tiles }
    tiles[free] = { ...tiles[free]!, feature: "Ruins", ruinsExplored: true, hasRoad: true, traffic: 3, harvestedThisTurn: true, facilities: ["Economic", "Defense"] }
    const game = { ...app.game, tiles }
    const text = detailOf(game, free)
    expect(text).toContain("補給状態:未支配")
    expect(text).toContain("所有者:領有なし")
    expect(text).toContain("通行:3回・道路あり")
    expect(text).toContain("今ターン収穫済み")
    expect(text).toContain("施設:経済施設・防衛施設")
    expect(text).toContain("遺跡:探索済み")
    const enclaveTiles = { ...tiles, [free]: { ...tiles[free]!, owner: "A" as const } }
    expect(detailOf({ ...game, tiles: enclaveTiles }, free)).toContain("補給状態:飛び地")
    const units = { ...game.units, A1: { ...game.units.A1, pos: free, newlyRecruited: true, hp: 2, mp: 0 } }
    expect(detailOf({ ...game, units }, free)).toContain("部隊:A1（勢力A、HP2、移動力0、今ターン徴兵（行動できない））")
  })
})

function unitAtNone(app: ReturnType<typeof createAppState>, id: number): boolean {
  return Object.values(app.game.units).every((u) => u.pos !== id)
}
