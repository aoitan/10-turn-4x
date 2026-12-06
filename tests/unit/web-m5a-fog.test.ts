// M5a-T04: Web UI の霧表現・視点切替・用語集のテスト（TDD: 先に書く）。
// 描画・詳細・HUD・ログは projectObservation / isEventObservableBy の結果だけを入力にする。視界外の真の状態を変えても出力が変わらないことを確かめる。
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import type { EngineState } from "../../src/core/engine.ts"
import { projectObservation } from "../../src/core/observation.ts"
import { M4B_RULE_CONFIG, M5C_RULE_CONFIG } from "../../src/core/ruleset.ts"
import type { TileState } from "../../src/core/types.ts"
import { buildBoardView, describeSelection, renderBoardSvg, renderEconomyHudHtml } from "../../src/web/board.ts"
import {
  availableActions,
  buildEconomyHud,
  buildFacilityForSelection,
  clickOrActivateTile,
  createAppState,
  describeTileDetail,
  effectiveViewer,
  endCurrentTurn,
  isReadOnlyView,
  restartGame,
  selectBoard,
  setViewMode,
  toggleFogEnabled,
  toggleSeaPassable,
  toggleUncheckedMode,
  triggerAdditionalResearch,
  triggerRecruit,
  unlockTechForActivePlayer,
  logEntryTextForViewer,
  visibleLog,
  VIEW_MODES,
  applyBoardKey,
} from "../../src/web/controller.ts"
import type { AppState } from "../../src/web/controller.ts"
import { FOCUS_ORDER } from "../../src/web/focus.ts"
import { formatGameStatusSummary } from "../../src/web/messages.ts"

const read = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8")

const click = (app: AppState, ...tiles: number[]): AppState => tiles.reduce((s, t) => clickOrActivateTile(s, t), app)
const withGame = (app: AppState, patch: Partial<EngineState>): AppState => ({ ...app, game: { ...app.game, ...patch } })
const svgOf = (app: AppState): string => renderBoardSvg(buildBoardView(app))
const hudOf = (app: AppState): string => renderEconomyHudHtml(buildEconomyHud(app.game, effectiveViewer(app)))
const tileGroup = (svg: string, id: number): string => {
  const start = svg.indexOf(`<g data-tile-id="${id}"`)
  const end = svg.indexOf("</g>", start)
  return svg.slice(start, end)
}
const putUnit = (game: EngineState, id: string, patch: Partial<EngineState["units"][string]>): EngineState => ({
  ...game,
  units: { ...game.units, [id]: { ...game.units[id], ...patch } },
})
const putTile = (game: EngineState, id: number, patch: Partial<TileState>): EngineState => ({
  ...game,
  tiles: { ...game.tiles, [id]: { ...game.tiles[id], ...patch } },
})

/** 4x5: A首都5・B首都14。Aの視界は 0,1,5,6,10,11,15、1歩外は 2,7,12,16 など。 */
const fresh = (): AppState => createAppState({ boardId: "grid4x5_hex", config: M5C_RULE_CONFIG })

describe("既定と初期観測（M5a-T04）", () => {
  it("fogDefaultTest: 既定は霧あり・手番視点で始まる", () => {
    const app = fresh()
    expect(app.game.config.fogEnabled).toBe(true)
    expect(app.viewMode).toBe("active")
    expect(app.fogEnabled).toBe(true)
    expect(effectiveViewer(app)).toBe("A")
    expect(VIEW_MODES).toEqual(["active", "A", "B", "God"])
  })

  it("initialObservationTest: 初期は相手首都だけ Explored、他の未達マスは Unexplored、敵経済は秘匿", () => {
    const app = fresh()
    const obs = projectObservation(app.game, "A")
    expect(obs.tiles[14].visibility).toBe("Explored")
    expect(obs.tiles[3].visibility).toBe("Unexplored")
    expect(obs.economy.B.shown).toBe(false)
    const svg = svgOf(app)
    expect(tileGroup(svg, 14)).toContain('data-visibility="Explored"')
    expect(tileGroup(svg, 14)).toContain("記憶")
    expect(tileGroup(svg, 14)).toContain("★首都B")
    expect(tileGroup(svg, 3)).toContain('data-visibility="Unexplored"')
    expect(tileGroup(svg, 3)).toContain("?")
    expect(tileGroup(svg, 5)).toContain('data-visibility="Visible"')
    const hud = hudOf(app)
    expect(hud).toContain('data-economy-shown="false"')
    expect(hud).toContain("資金 ? / 科学 ? / 連結 ? / 遺跡 ?")
  })

  it("unexploredNoLeakTest: Unexplored は地形・特徴・領有・施設・通行を属性にも文字にも出さない", () => {
    const hidden = putTile(fresh().game, 3, { owner: "B", feature: "Forest", facilities: ["Defense"], traffic: 5, hasRoad: true })
    const group = tileGroup(svgOf({ ...fresh(), game: hidden }), 3)
    expect(group).toContain('data-visibility="Unexplored"')
    for (const word of ["data-owner", "data-feature", "data-facilities", "data-road", "data-supply", "森", "山", "遺跡", "海", "首都", "防", "通:", "道"]) {
      expect(group).not.toContain(word)
    }
    expect(group).toContain("未探索")
  })

  it("exploredFrozenTest: Explored の敵首都での相手の行動は、記憶のスナップショットを更新せず盤面にも漏れない", () => {
    let app = withGame(fresh(), { treasury: { A: 30, B: 30 } })
    app = endCurrentTurn(app)
    expect(app.game.activePlayer).toBe("B")
    // カーソルの枠は描画差になるので、確認するマス以外に固定する。
    const parked = (a: AppState): AppState => ({ ...a, cursorTile: 0 })
    app = parked(setViewMode(app, "A"))
    const before = tileGroup(svgOf(app), 14)
    // 相手(B)が自軍手番に首都14で施設を建てる。
    let b = setViewMode(app, "active")
    b = click(b, 14)
    b = buildFacilityForSelection(b, "Economic")
    expect(b.game.tiles[14].facilities).toContain("Economic")
    const viewA = parked(setViewMode(b, "A"))
    const after = tileGroup(svgOf(viewA), 14)
    expect(after).toContain('data-visibility="Explored"')
    expect(after).not.toContain("data-facilities")
    expect(after).toBe(before)
    expect(tileGroup(svgOf(viewA), 14)).not.toContain("[経]")
    // 手番が戻っても記憶は更新されない（Aの視界に入らない）。
    const back = parked(setViewMode(endCurrentTurn(b), "A"))
    expect(tileGroup(svgOf(back), 14)).toBe(before)
  })

  it("midMoveThenEndTurnTest: 移動途中の周囲は未開放で、手番終了の領有確定で周囲1マスが公開される", () => {
    let app = click(fresh(), 10, 11, 12)
    expect(app.game.units.A1.pos).toBe(12)
    const mid = projectObservation(app.game, "A")
    expect(mid.tiles[12].visibility).toBe("Visible")
    expect(mid.tiles[17].visibility).toBe("Unexplored")
    expect(tileGroup(svgOf(app), 17)).toContain('data-visibility="Unexplored"')
    app = endCurrentTurn(app)
    const viewA = setViewMode(app, "A")
    expect(viewA.game.tiles[12].owner).toBe("A")
    expect(tileGroup(svgOf(viewA), 17)).toContain('data-visibility="Visible"')
    expect(tileGroup(svgOf(viewA), 12)).toContain('data-visibility="Visible"')
  })
})

describe("1歩外視認と攻撃・射撃プレビューの非漏洩（M5a-T04）", () => {
  /** A1 を 10→11 へ歩かせ、Unexplored の 12 に敵 B1 がいる。12 の真の中身は秘匿（森・防衛施設）。 */
  const adjacentScene = (): AppState => {
    let app = click(fresh(), 10, 11)
    let game = putUnit(app.game, "B1", { pos: 12 })
    game = putTile(game, 12, { feature: "Forest", facilities: ["Defense"], owner: "B" })
    app = { ...app, game }
    return app
  }

  it("unitSeenOverlayTest: Unexplored の1歩外の敵部隊は、下地を未探索のまま部隊マーカーだけ重ねる", () => {
    const app = adjacentScene()
    const group = tileGroup(svgOf(app), 12)
    expect(group).toContain('data-visibility="Unexplored"')
    expect(group).toContain('data-unit-seen="true"')
    expect(group).toContain('data-unit="B1"')
    expect(group).toContain("HP:")
    expect(group).not.toContain("data-owner")
    expect(group).not.toContain("data-facilities")
    expect(group).not.toContain("森")
    expect(group).toContain("?")
  })

  it("meleeUnknownPreviewTest: 非 Visible の隣接敵には 攻(?) だけを出し、数値予測・反撃予測を出さない", () => {
    const app = adjacentScene()
    expect(app.selectedUnitId).toBe("A1")
    const group = tileGroup(svgOf(app), 12)
    expect(group).toContain("攻(?)")
    expect(group).not.toContain("data-predicted-damage")
    expect(group).not.toMatch(/攻\(\d/)
    expect(group).not.toContain("予測先制ダメージ")
    expect(describeSelection(app.game, app.selectedUnitId, "A")).not.toContain("#12=")
  })

  it("rangedUnknownPreviewTest: 非 Visible の射程内の敵には 射(?) だけを出し、地形・防衛施設を推測できる属性を付けない", () => {
    let app = withGame(fresh(), { techs: { A: ["Combat"], B: [] } })
    app = click(app, 5)
    app = { ...app, game: putTile(putUnit(app.game, "B1", { pos: 2 }), 2, { feature: "Forest", facilities: ["Defense"], owner: "B" }) }
    expect(app.selectedUnitId).toBe("A0")
    const group = tileGroup(svgOf(app), 2)
    expect(group).toContain('data-visibility="Unexplored"')
    expect(group).toContain("射(?)")
    expect(group).not.toContain("data-ranged-counter")
    expect(group).not.toContain("data-predicted-ranged-damage")
    expect(group).not.toMatch(/射\(\d/)
    expect(group).not.toContain("反撃")
  })

  it("visibleTargetKeepsNumbersTest: Visible のマスの標的は従来どおり数値のプレビューを出す", () => {
    let app = withGame(fresh(), { techs: { A: ["Combat"], B: [] } })
    app = click(app, 5)
    app = { ...app, game: putUnit(app.game, "B1", { pos: 15 }) }
    const group = tileGroup(svgOf(app), 15)
    expect(group).toContain('data-visibility="Visible"')
    expect(group).toMatch(/射\(\d+\)/)
    expect(group).toContain("data-predicted-ranged-damage")
  })

  it("unitSeenDetailTest: 未探索タイルの詳細は座標と未探索のみ、1歩外の敵部隊がいるときだけ部隊名とHPを足す", () => {
    const app = adjacentScene()
    const seen = describeTileDetail(app.game, 12, null, "A")
    expect(seen.title).toBe("マス#12")
    const text = seen.rows.map((r) => `${r.label}:${r.value}`).join("\n")
    expect(text).toContain("未探索（視界外）")
    expect(text).toContain("B1")
    expect(text).toContain("HP")
    for (const word of ["森", "防衛", "領有", "通行", "遺跡", "地形"]) expect(text).not.toContain(word)
    const empty = describeTileDetail(fresh().game, 3, null, "A").rows.map((r) => `${r.label}:${r.value}`).join("\n")
    expect(empty).toContain("未探索（視界外）")
    expect(empty).not.toContain("部隊")
  })

  it("exploredDetailTest: Explored の詳細は記憶である旨と静的情報・スナップショットを示す", () => {
    const text = describeTileDetail(fresh().game, 14, null, "A").rows.map((r) => `${r.label}:${r.value}`).join("\n")
    expect(text).toContain("探索済み（記憶・視界外）")
    expect(text).toContain("勢力Bの首都")
  })
})

describe("情報非干渉: 視界外の真の状態を変えても出力は同じ（M5a-T04）", () => {
  const alterHidden = (app: AppState, hiddenTiles: readonly number[], explored: readonly number[]): AppState => {
    let game = app.game
    for (const t of hiddenTiles) {
      game = putTile(game, t, { owner: "B", facilities: ["Defense", "Economic"], traffic: 7, hasRoad: true, harvestedThisTurn: true, ruinsExplored: true, feature: "Ruins" })
    }
    for (const t of explored) game = putTile(game, t, { owner: "B", facilities: ["Science"], traffic: 9, hasRoad: true })
    game = { ...game, treasury: { ...game.treasury, B: 99 }, science: { ...game.science, B: 77 }, connectedTiles: { ...game.connectedTiles, B: [4, 8, 9] }, exploredRuinsCount: { ...game.exploredRuinsCount, B: 5 } }
    game = putUnit(game, "B1", { pos: 4, hp: 1 })
    return { ...app, game }
  }
  const outputs = (app: AppState): readonly string[] => {
    const obs = projectObservation(app.game, "A")
    return [
      svgOf(app),
      hudOf(app),
      formatGameStatusSummary(app.game, "A"),
      describeSelection(app.game, app.selectedUnitId, "A"),
      ...app.game.board.graph.tileIds.map((t) => JSON.stringify(describeTileDetail(app.game, t, app.selectedUnitId, "A"))),
      String(Object.keys(obs.units)),
    ]
  }

  it("noninterferenceInitialTest: 初期状態で、Unexplored/Explored・敵経済・敵部隊を書き換えても盤面・HUD・詳細・状況が同一", () => {
    const base = fresh()
    const hidden = Object.values(projectObservation(base.game, "A").tiles)
      .filter((t) => t.visibility === "Unexplored")
      .map((t) => t.id)
    const explored = [14]
    expect(outputs(alterHidden(base, hidden, explored))).toEqual(outputs(base))
  })

  it("noninterferenceSelectionTest: 移動後の選択・攻撃プレビュー・1歩外の敵部隊の状況でも同一", () => {
    let base = click(fresh(), 10, 11)
    base = { ...base, game: putUnit(base.game, "B1", { pos: 12 }) }
    const obs = projectObservation(base.game, "A")
    const hidden = Object.values(obs.tiles).filter((t) => t.visibility === "Unexplored").map((t) => t.id)
    const alt = alterHidden({ ...base, game: putUnit(base.game, "B1", { pos: 12 }) }, hidden, [14])
    // B1 は観測されているので位置と hp は同じに保つ。
    const altSeen = { ...alt, game: putUnit(alt.game, "B1", { pos: 12, hp: base.game.units.B1.hp }) }
    expect(outputs(altSeen)).toEqual(outputs(base))
  })
})

describe("視点切替・読み取り専用・ログ（M5a-T04）", () => {
  it("viewModeSwitchTest: 視点切替は EngineState を変えず、盤面・HUD・詳細が即座に切り替わる", () => {
    const app = fresh()
    const asB = setViewMode(app, "B")
    expect(asB.game).toBe(app.game)
    expect(effectiveViewer(asB)).toBe("B")
    expect(tileGroup(svgOf(asB), 14)).toContain('data-visibility="Visible"')
    expect(tileGroup(svgOf(asB), 5)).toContain('data-visibility="Explored"')
    expect(hudOf(asB)).toContain('data-economy-shown="false"')
    const god = setViewMode(app, "God")
    expect(tileGroup(svgOf(god), 3)).toContain('data-visibility="Visible"')
    expect(hudOf(god)).not.toContain('data-economy-shown="false"')
    expect(describeTileDetail(god.game, 14, null, "God").rows.some((r) => r.label === "地形")).toBe(true)
    const active = setViewMode(asB, "active")
    expect(effectiveViewer(active)).toBe("A")
  })

  it("activeViewFollowsTurnTest: 手番視点は手番交代で視点も交代する", () => {
    const app = endCurrentTurn(fresh())
    expect(effectiveViewer(app)).toBe("B")
    expect(effectiveViewer(setViewMode(app, "A"))).toBe("A")
  })

  it("readOnlyGuardTest: 非手番視点では盤面操作・行動ボタン・手番終了が無効で、選択ハイライトも出ない", () => {
    let app = click(fresh(), 5)
    expect(app.selectedUnitId).toBe("A0")
    const asB = setViewMode(app, "B")
    expect(isReadOnlyView(asB)).toBe(true)
    expect(isReadOnlyView(setViewMode(app, "A"))).toBe(false)
    expect(isReadOnlyView(setViewMode(app, "God"))).toBe(false)
    const actions = availableActions(asB)
    expect(actions.endTurn).toBe(false)
    expect(actions.canControlBoard).toBe(false)
    expect(actions.canRecruit).toBe(false)
    expect(actions.canAdditionalResearch).toBe(false)
    expect(Object.values(actions.canBuild).every((v) => !v)).toBe(true)
    expect(Object.values(actions.techs).every((t) => !t.canUnlock)).toBe(true)
    expect(actions.recruitCandidates).toEqual([])
    const view = buildBoardView(asB)
    expect(view.selectedUnitId).toBeNull()
    expect(view.moves).toEqual([])
    const svg = svgOf(asB)
    expect(svg).not.toContain("data-move")
    expect(svg).not.toContain("data-selected")
    expect(svg).not.toContain("終領")
    expect(describeSelection(asB.game, null, "B")).toContain("なし")
    // 操作は状態を一切変えない。
    for (const next of [
      clickOrActivateTile(asB, 6),
      endCurrentTurn(asB),
      triggerRecruit(asB),
      triggerAdditionalResearch(asB),
      unlockTechForActivePlayer(asB, "Combat"),
      buildFacilityForSelection(asB, "Economic"),
      applyBoardKey(asB, "Enter", "BODY", 6).state,
    ]) {
      expect(next.game).toBe(asB.game)
    }
    app = endCurrentTurn(setViewMode(app, "A"))
    // A 視点のまま手番が B に移ると、A は読み取り専用になり、カーソルは B の部隊へ飛ばない。
    expect(isReadOnlyView(app)).toBe(true)
    expect(app.cursorTile).not.toBe(app.game.units.B0.pos)
  })

  it("remainingSlotsHiddenTest: 霧ありで相手手番を観測するとき、残り行動枠は非公開と表示する", () => {
    const asB = setViewMode(fresh(), "B")
    const obs = projectObservation(asB.game, "B")
    expect(obs.remainingSlots).toBeNull()
    expect(formatGameStatusSummary(asB.game, "B")).toContain("残り行動枠: 非公開")
    expect(hudOf(asB)).toContain("非公開")
    expect(formatGameStatusSummary(fresh().game, "A")).toContain("行動枠")
    expect(formatGameStatusSummary(fresh().game, "A")).not.toContain("非公開")
  })

  it("vpHiddenTest: 霧あり進行中は VP 内訳の数値を出さず、God では出す", () => {
    const app = fresh()
    expect(hudOf(app)).not.toContain("VP合計")
    expect(hudOf(app)).toContain("VP内訳")
    expect(hudOf(setViewMode(app, "God"))).toContain("VP合計")
  })

  it("logVisibleToTest: ログは visibleTo を持ち、視点ごとに相手の秘匿ログ・拒否理由が出ない", () => {
    let app = withGame(fresh(), { treasury: { A: 30, B: 30 } })
    app = click(app, 5, 6)
    app = buildFacilityForSelection(app, "Economic")
    app = toggleUncheckedMode(app)
    app = click(app, 14)
    app = toggleUncheckedMode(app)
    expect(app.log.every((e) => Array.isArray(e.visibleTo))).toBe(true)
    const rejection = app.log.find((e) => e.tone === "rejection")
    expect(rejection?.visibleTo).toEqual(["A"])
    const step = app.log.find((e) => e.text.includes("A0"))
    expect(step?.visibleTo).toEqual(["A"])
    const textOf = (a: AppState): string => visibleLog(a).map((e) => e.text).join("\n")
    expect(textOf(setViewMode(app, "A"))).toContain("A0")
    expect(textOf(setViewMode(app, "B"))).not.toContain("A0")
    expect(textOf(setViewMode(app, "B"))).not.toContain("拒否")
    expect(textOf(setViewMode(app, "God"))).toContain("A0")
    expect(textOf(setViewMode(app, "God"))).toContain("拒否")
    // 手番交代後に B の手番視点にしても A の秘匿ログは出ない。
    const next = endCurrentTurn(app)
    expect(textOf(next)).not.toContain("A0")
    expect(textOf(setViewMode(next, "A"))).toContain("A0")
  })

  it("lastRejectionHiddenTest: 読み取り専用視点では直前の拒否理由とヒントを出さない", () => {
    let app = toggleUncheckedMode(fresh())
    app = click(app, 14)
    expect(app.lastRejection).not.toBeNull()
    expect(visibleLog(setViewMode(app, "B")).some((e) => e.tone === "rejection")).toBe(false)
  })
})

describe("霧トグルと決着時の全公開（M5a-T04）", () => {
  it("fogToggleTest: 霧のON/OFFは盤面・海進入・検証モードを保って再初期化する", () => {
    let app = selectBoard(fresh(), "grid7x7_hex")
    app = toggleSeaPassable(app)
    app = toggleUncheckedMode(app)
    const off = toggleFogEnabled(app)
    expect(off.fogEnabled).toBe(false)
    expect(off.game.config.fogEnabled).toBe(false)
    expect(off.game.config.seaPassable).toBe(true)
    expect(off.boardId).toBe("grid7x7_hex")
    expect(off.uncheckedMode).toBe(true)
    const svg = svgOf(off)
    expect(svg).not.toContain('data-visibility="Unexplored"')
    expect(svg).not.toContain('data-visibility="Explored"')
    expect(hudOf(off)).not.toContain('data-economy-shown="false"')
    expect(formatGameStatusSummary(off.game, "A")).not.toContain("非公開")
    const on = toggleFogEnabled(off)
    expect(on.game.config.fogEnabled).toBe(true)
    expect(on.game.config.seaPassable).toBe(true)
    const restarted = restartGame(on)
    expect(restarted.game.config.fogEnabled).toBe(true)
    expect(restartGame(off).game.config.fogEnabled).toBe(false)
  })

  it("noFogConfigBackCompatTest: M4B 設定で始めると霧なしで、全マス・両経済が見える（後方互換）", () => {
    const app = createAppState({ config: M4B_RULE_CONFIG })
    expect(app.game.config.fogEnabled).toBe(false)
    expect(app.fogEnabled).toBe(false)
    expect(svgOf(app)).not.toContain('data-visibility="Unexplored"')
    expect(hudOf(app)).not.toContain('data-economy-shown="false"')
    expect(createAppState("grid7x7_hex", true).seaPassable).toBe(true)
  })

  it("finishedRevealsAllTest: 科学勝利で決着すると全タイル・全経済・VP内訳が全公開になり、全ログが読める", () => {
    let app = withGame(fresh(), { science: { A: 100, B: 0 }, techs: { A: ["Combat", "Domestic"], B: [] } })
    app = unlockTechForActivePlayer(app, "Medieval")
    expect(app.game.status).toBe("Finished")
    const svg = svgOf(setViewMode(app, "B"))
    expect(svg).not.toContain('data-visibility="Unexplored"')
    expect(svg).not.toContain('data-visibility="Explored"')
    const hud = hudOf(setViewMode(app, "B"))
    expect(hud).not.toContain('data-economy-shown="false"')
    expect(hud).toContain("確定VP")
    expect(hud).toContain("VP合計")
    expect(isReadOnlyView(setViewMode(app, "B"))).toBe(false)
    expect(visibleLog(setViewMode(app, "B")).length).toBe(app.log.length)
  })
})

describe("フォーカス・index.html・用語集・描画の入力制限（M5a-T04）", () => {
  it("focusOrderTest: 霧と視点のコントロールが FOCUS_ORDER に登録され、index.html に存在する", () => {
    expect(FOCUS_ORDER).toContain("fog-enabled")
    expect(FOCUS_ORDER).toContain("view-mode")
    expect(new Set(FOCUS_ORDER).size).toBe(FOCUS_ORDER.length)
    const html = read("index.html")
    for (const id of FOCUS_ORDER) {
      if (id === "tile") continue
      expect(html, id).toContain(`id="${id}"`)
    }
  })

  it("indexHtmlControlsTest: #fog-enabled は既定ON、#view-mode は4択、インラインSVG favicon を保つ", () => {
    const html = read("index.html")
    expect(html).toMatch(/<input[^>]*type="checkbox"[^>]*id="fog-enabled"[^>]*checked|<input[^>]*id="fog-enabled"[^>]*type="checkbox"[^>]*checked/)
    expect(html).toContain("戦場の霧")
    const select = html.slice(html.indexOf('id="view-mode"'))
    for (const value of ["active", "A", "B", "God"]) expect(select).toContain(`value="${value}"`)
    for (const label of ["手番視点", "A視点", "B視点", "全公開（God）"]) expect(select).toContain(label)
    expect(html).toContain('rel="icon" type="image/svg+xml" href="data:image/svg+xml,')
  })

  it("glossaryM5aTest: 用語集に M5a の用語節がある", () => {
    const glossary = read("docs/glossary.md")
    for (const term of ["戦場の霧", "Unexplored", "Explored", "Visible", "スナップショット", "unitSightTiles", "通過時非周囲公開", "手番終了周囲公開", "PlayerObservation", "視点切替", "fogEnabled", "M4B_RULE_CONFIG", "射(?)", "攻(?)"]) {
      expect(glossary, term).toContain(term)
    }
  })

  it("rawStateBanTest: 描画・画面配線は秘匿されうる生の状態を直接読まない", () => {
    for (const file of ["src/web/board.ts", "src/web/main.ts", "src/web/messages.ts"]) {
      const source = read(file)
      for (const banned of ["game.treasury", "game.science", "game.connectedTiles", "game.exploredRuinsCount", "game.vpBreakdown", "game.remainingSlots", "game.maxSlotsThisTurn", "state.treasury", "state.science", "state.remainingSlots", "state.maxSlotsThisTurn", "game.pendingRuinsChoices", "state.pendingRuinsChoices"]) {
        expect(source.includes(banned), `${file}: ${banned}`).toBe(false)
      }
    }
    expect(read("src/web/main.ts")).not.toMatch(/describeTileDetail\(app\.game, app\.cursorTile\)/)
  })
})

// M5a-T04-fix1: M5a-A01 の S01（視界外の敵新兵）・S03（視界外の戦闘ログの補正内訳）・S04（決着後の全ログ公開）の回帰。
describe("視界外の敵新兵の徴兵直後表示（M5a-T04-fix1 S01）", () => {
  /** 4x5: A 視点で 1歩外・未探索の #2 に、B が今ターン徴兵した B2（HP4）がいる。 */
  const recruitScene = (flag: boolean): AppState => {
    const app = fresh()
    const game: EngineState = {
      ...app.game,
      units: {
        ...app.game.units,
        B2: { ...app.game.units.B1, id: "B2", pos: 2, hp: 4, mp: 0, actedThisTurn: flag, hasMovedThisTurn: false, visitedThisTurn: [], stationedAtTurnStart: 2, newlyRecruited: flag },
      },
    }
    return { ...app, game, cursorTile: 0 }
  }
  const detailText = (app: AppState, tile: number): string =>
    describeTileDetail(app.game, tile, null, "A").rows.map((r) => `${r.label}:${r.value}`).join("\n")

  it("recruitFlagHiddenOnBoardTest: 未探索の1歩外の敵新兵は、盤面に「新・行動済」も data-newly-recruited も出さない", () => {
    const app = recruitScene(true)
    expect(projectObservation(app.game, "A").tiles[2].visibility).toBe("Unexplored")
    const group = tileGroup(svgOf(app), 2)
    expect(group).toContain('data-unit="B2"')
    expect(group).not.toContain("新・行動済")
    expect(group).not.toContain("data-newly-recruited")
    expect(group).not.toContain("徴兵直後")
    expect(svgOf(app)).toBe(svgOf(recruitScene(false)))
  })

  it("recruitFlagHiddenInDetailTest: 未探索の1歩外の敵新兵のタイル詳細に「今ターン徴兵」を出さず、真値を反転しても同じ", () => {
    const text = detailText(recruitScene(true), 2)
    expect(text).toContain("B2")
    expect(text).not.toContain("今ターン徴兵")
    expect(text).toBe(detailText(recruitScene(false), 2))
  })

  it("recruitFlagShownToGodTest: God 視点では敵新兵の徴兵直後表示を出す", () => {
    const app = setViewMode(recruitScene(true), "God")
    expect(tileGroup(svgOf(app), 2)).toContain("新・行動済")
    expect(describeTileDetail(app.game, 2, null, "God").rows.map((r) => r.value).join("\n")).toContain("今ターン徴兵")
  })
})

describe("視界外との戦闘ログの補正内訳（M5a-T04-fix1 S03）", () => {
  const logText = (app: AppState): string => visibleLog(app).map((e) => e.text).join("\n")
  /** 4x5: A0@5 が戦闘解禁済み。未探索の #2 に B1、#2 は森・防衛施設・B 領有。A0 が #2 を射撃する。 */
  const rangedShot = (): AppState => {
    let app = withGame(fresh(), { techs: { A: ["Combat"], B: [] } })
    app = click(app, 5)
    app = { ...app, game: putTile(putUnit(app.game, "B1", { pos: 2 }), 2, { feature: "Forest", facilities: ["Defense"], owner: "B" }) }
    return click(app, 2)
  }
  /** 4x5: A1 が #10→#11 と歩いた後、未探索の隣接 #12 にいる B1（森・防衛施設・B 領有）を近接攻撃する。 */
  const meleeHit = (): AppState => {
    let app = click(fresh(), 10, 11)
    app = { ...app, game: putTile(putUnit(app.game, "B1", { pos: 12 }), 12, { feature: "Forest", facilities: ["Defense"], owner: "B" }) }
    return click(app, 12)
  }
  const finish = (app: AppState): AppState => {
    const done = unlockTechForActivePlayer(withGame(app, { science: { A: 100, B: 0 }, techs: { A: ["Combat", "Domestic"], B: [] } }), "Medieval")
    expect(done.game.status).toBe("Finished")
    return done
  }

  it("rangedHiddenLogMaskedTest: 未探索への射撃ログは A 視点で「防衛施設-」「森-」「丘+」を出さず、God では完全文言を出す", () => {
    const app = rangedShot()
    const entry = app.log.find((e) => e.text.startsWith("長距離攻撃"))
    expect(entry).toBeDefined()
    const a = logText(setViewMode(app, "A"))
    expect(a).toContain("長距離攻撃")
    expect(a).toContain("先制ダメージ")
    for (const word of ["防衛施設-", "森-", "丘+"]) expect(a, word).not.toContain(word)
    const god = logText(setViewMode(app, "God"))
    expect(god).toMatch(/防衛施設-\d|森-\d/)
    expect(logEntryTextForViewer(entry!, "A", "Playing")).not.toMatch(/防衛施設-|森-/)
    expect(logEntryTextForViewer(entry!, "God", "Playing")).toBe(entry!.text)
  })

  it("meleeHiddenLogMaskedTest: 歩いた後の未探索の隣接マスへの近接攻撃ログは A 視点で「防衛施設-」「森-」を出さず、God では出す", () => {
    const app = meleeHit()
    const a = logText(setViewMode(app, "A"))
    expect(a).toContain("近接戦闘")
    for (const word of ["防衛施設-", "森-", "丘+"]) expect(a, word).not.toContain(word)
    expect(logText(setViewMode(app, "God"))).toMatch(/防衛施設-\d|森-\d/)
  })

  it("combatLogRevealedAfterFinishTest: 決着後は A・B どちらの視点でも、射撃ログの補正内訳を完全文言で読める", () => {
    const done = finish(rangedShot())
    const full = done.log.find((e) => e.text.startsWith("長距離攻撃"))!.text
    expect(full).toMatch(/防衛施設-\d|森-\d/)
    for (const v of ["A", "B", "active"] as const) expect(logText(setViewMode(done, v))).toContain(full)
    expect(logEntryTextForViewer(done.log.find((e) => e.text === full)!, "A", "Finished")).toBe(full)
  })
})

describe("決着後の過去ログの全公開（M5a-T04-fix1 S04）", () => {
  it("finishedRevealsPastHiddenLogTest: 進行中に秘匿された相手の建設ログは、決着後に A・B どちらの視点でも読める", () => {
    let app = withGame(fresh(), { treasury: { A: 30, B: 30 } })
    app = click(app, 5, 0)
    app = endCurrentTurn(app)
    // B の手番: 首都 #14 の B0 で経済施設を建てる（A からは秘匿）。
    app = click(app, 14)
    app = buildFacilityForSelection(app, "Economic")
    const built = app.log.find((e) => e.text.startsWith("建設") && e.player === "B")
    expect(built).toBeDefined()
    expect(built!.visibleTo).toEqual(["B"])
    const aStep = app.log.find((e) => e.text.includes("A0") && e.player === "A")
    expect(aStep?.visibleTo).toEqual(["A"])
    expect(visibleLog(setViewMode(app, "A")).map((e) => e.text)).not.toContain(built!.text)
    expect(visibleLog(setViewMode(app, "B")).map((e) => e.text)).not.toContain(aStep!.text)
    app = endCurrentTurn(app)
    app = unlockTechForActivePlayer(withGame(app, { science: { A: 100, B: 0 }, techs: { A: ["Combat", "Domestic"], B: [] } }), "Medieval")
    expect(app.game.status).toBe("Finished")
    for (const v of ["A", "B", "active"] as const) {
      const texts = visibleLog(setViewMode(app, v)).map((e) => e.text)
      expect(texts, v).toContain(built!.text)
      expect(texts, v).toContain(aStep!.text)
      expect(texts.length, v).toBe(app.log.length)
    }
  })
})

describe("再暗転した海・山の行配置（M5b-T02-fix1 S01）", () => {
  interface TextRow {
    readonly x: number
    readonly y: number
    readonly size: number
    readonly content: string
  }
  const textsOf = (group: string): TextRow[] =>
    [...group.matchAll(/<text x="([-\d.]+)" y="([-\d.]+)" font-size="(\d+)"[^>]*>([^<]*)<\/text>/g)].map((m) => ({
      x: Number(m[1]),
      y: Number(m[2]),
      size: Number(m[3]),
      content: m[4],
    }))
  /** 縦方向の保守的な占有範囲（ベースラインから上へ 1em、下へ 0.25em）。 */
  const band = (t: TextRow): readonly [number, number] => [t.y - t.size, t.y + t.size * 0.25]
  const centeredBandsDisjoint = (rows: readonly TextRow[], cx: number): void => {
    const centered = rows.filter((r) => r.x === cx)
    for (let i = 0; i < centered.length; i++) {
      for (let j = i + 1; j < centered.length; j++) {
        const [a0, a1] = band(centered[i])
        const [b0, b1] = band(centered[j])
        expect(a1 <= b0 || b1 <= a0, `${centered[i].content} / ${centered[j].content}`).toBe(true)
      }
    }
  }
  const remember = (game: EngineState, player: "A" | "B", id: number, patch: Partial<TileState> = {}): EngineState => {
    const t = { ...game.tiles[id], ...patch }
    const memory = game.fog[player]
    const snapshot = { owner: t.owner, traffic: t.traffic, hasRoad: t.hasRoad, harvestedThisTurn: t.harvestedThisTurn, ruinsExplored: t.ruinsExplored, facilities: [...t.facilities] }
    const exploredTiles = [...new Set([...memory.exploredTiles, id])].sort((a, b) => a - b)
    return { ...game, fog: { ...game.fog, [player]: { exploredTiles, snapshots: { ...memory.snapshots, [id]: snapshot } } } }
  }
  /** A1 を #2 に置き、#4（海）を 1歩外の Explored にする。road なら航路・通行2を記憶、unit なら B1 を #4 に置く。 */
  const reDarkenedSea = (opts: { road: boolean; unit: boolean }): AppState => {
    let game = putUnit(fresh().game, "A1", { pos: 2 })
    if (opts.unit) game = putUnit(game, "B1", { pos: 4 })
    game = remember(game, "A", 4, opts.road ? { hasRoad: true, traffic: 2 } : {})
    return { ...fresh(), game }
  }

  it("seaExploredRowsTest: 再暗転した海は 〜・記憶・航路 通: を別の行に描き、縦方向の占有範囲が重ならない（航路・部隊の有無の全組合せ）", () => {
    for (const road of [false, true]) {
      for (const unit of [false, true]) {
        const app = reDarkenedSea({ road, unit })
        expect(projectObservation(app.game, "A").tiles[4].visibility).toBe("Explored")
        const rows = textsOf(tileGroup(svgOf(app), 4))
        const title = rows.find((r) => r.content.startsWith("#4 "))!
        const cx = title.x
        const cy = title.y + 54
        const wave = rows.find((r) => r.content === "〜")!
        const memo = rows.find((r) => r.content === "記憶")!
        expect(wave, `road=${road} unit=${unit}`).toBeDefined()
        expect(memo, `road=${road} unit=${unit}`).toBeDefined()
        expect(wave.y).toBe(cy - 19)
        expect(memo.y).toBe(cy - 1)
        const route = rows.find((r) => r.content.startsWith("航路 通:"))
        if (road) {
          expect(route?.content).toBe("航路 通:2")
          expect(route!.y).toBe(cy + 17)
        } else {
          expect(route).toBeUndefined()
        }
        if (unit) expect(rows.some((r) => r.content.startsWith("◆B1"))).toBe(true)
        expect(new Set([wave.y, memo.y, ...(route ? [route.y] : [])]).size).toBe(road ? 3 : 2)
        centeredBandsDisjoint(rows, cx)
      }
    }
  })

  it("seaVisibleRowsTest: 視界内の海も 〜 を記憶と同じ上段（cy-19）に描き、航路 通: と重ならない", () => {
    let game = putUnit(fresh().game, "A1", { pos: 2 })
    game = putTile(game, 4, { hasRoad: true, traffic: 1 })
    game = putUnit(game, "A0", { pos: 3 })
    const app = { ...fresh(), game }
    expect(projectObservation(app.game, "A").tiles[4].visibility).toBe("Visible")
    const rows = textsOf(tileGroup(svgOf(app), 4))
    const title = rows.find((r) => r.content.startsWith("#4 "))!
    const wave = rows.find((r) => r.content === "〜")!
    expect(wave.y).toBe(title.y + 54 - 19)
    expect(rows.some((r) => r.content === "記憶")).toBe(false)
    centeredBandsDisjoint(rows, title.x)
  })

  it("mountainExploredRowsTest: 再暗転した山の 記憶 は陸と同じ cy-1 に描き、他の中央揃えの行と重ならない", () => {
    let game = putUnit(fresh().game, "A1", { pos: 2 })
    game = remember(game, "A", 13)
    const app = { ...fresh(), game }
    expect(projectObservation(app.game, "A").tiles[13].visibility).toBe("Explored")
    const rows = textsOf(tileGroup(svgOf(app), 13))
    const title = rows.find((r) => r.content.startsWith("#13 "))!
    const memo = rows.find((r) => r.content === "記憶")!
    expect(memo.y).toBe(title.y + 54 - 1)
    centeredBandsDisjoint(rows, title.x)
  })
})
