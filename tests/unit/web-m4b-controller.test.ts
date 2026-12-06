// M4b-T04: Web コントローラの技術解禁・追加研究・長距離攻撃・HUD・タイル詳細のテスト（TDD: 先に書く）。
import { describe, expect, it } from "vitest"
import { rangedAttackUnit } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { M5C_RULE_CONFIG } from "../../src/core/ruleset.ts"
import { TECH_IDS } from "../../src/core/types.ts"
import {
  applyBoardKey,
  availableActions,
  buildEconomyHud,
  clickOrActivateTile,
  createAppState,
  describeTileDetail,
  toggleUncheckedMode,
  triggerAdditionalResearch,
  unlockTechForActivePlayer,
} from "../../src/web/controller.ts"
import type { AppState } from "../../src/web/controller.ts"
import { craftB, init7b } from "./helpers/m4b-craft.ts"
import type { PatchB } from "./helpers/m4b-craft.ts"

function scene(patch: PatchB = {}, overrides: Parameters<typeof init7b>[0] = { critRatePercent: 0 }): AppState {
  const game = craftB(init7b(overrides), patch)
  return { ...createAppState({ boardId: "grid7x7_hex", config: M5C_RULE_CONFIG }), game, cursorTile: game.units.A0.pos }
}
/** A1 を丘16、B1 を森14に置く（山15越しの距離2）。 */
const RANGED: PatchB = { techs: { A: ["Combat"] }, units: { A1: { pos: 16 }, B1: { pos: 14 } } }
const click = (app: AppState, ...tiles: number[]): AppState => tiles.reduce((s, t) => clickOrActivateTile(s, t), app)

describe("技術解禁・追加研究（M4b-T04）", () => {
  it("webUnlockTechTest: 解禁は行動枠を使わず、科学を引いてログに日本語技術名を残す", () => {
    const app = scene({ science: { A: 8 } })
    const next = unlockTechForActivePlayer(app, "Combat")
    expect(next.game.techs.A).toEqual(["Combat"])
    expect(next.game.science.A).toBe(2)
    expect(next.game.remainingSlots).toBe(app.game.remainingSlots)
    expect(next.lastRejection).toBeNull()
    expect(next.log.at(-1)?.text).toContain("戦闘")
    expect(next.game.tiles[3].facilities).toContain("Defense")
  })

  it("webUnlockTechRejectionTest: 科学不足・取得済み・前提不足の拒否文言（通常モードでも無制限モードでも同じ）", () => {
    for (const unchecked of [false, true]) {
      const base = scene({ science: { A: 1 } })
      const app = unchecked ? toggleUncheckedMode(base) : base
      const lack = unlockTechForActivePlayer(app, "Combat")
      expect(lack.game).toBe(app.game)
      expect(lack.lastRejection).toContain("科学が足りない")
      const prereq = unlockTechForActivePlayer(scene({ science: { A: 20 } }), "Medieval")
      expect(prereq.lastRejection).toContain("前提技術が足りない")
      const dup = unlockTechForActivePlayer(scene({ science: { A: 20 }, techs: { A: ["Combat"] } }), "Combat")
      expect(dup.lastRejection).toContain("取得済み")
    }
  })

  it("webTechDisabledTest: 技術が無効な設定では TechDisabled の文言", () => {
    const app = scene({ science: { A: 20 }, treasury: { A: 20 } }, { techEnabled: false })
    expect(unlockTechForActivePlayer(app, "Combat").lastRejection).toContain("技術が無効")
    expect(triggerAdditionalResearch(app).lastRejection).toContain("技術が無効")
  })

  it("webMedievalScienceVictoryTest: 中世の解禁で科学勝利になり、選択と徴兵選択待ちが解除される", () => {
    let app = scene({ science: { A: 20 }, techs: { A: ["Combat", "Navigation"] } })
    app = click(app, 3)
    expect(app.selectedUnitId).toBe("A0")
    const next = unlockTechForActivePlayer(app, "Medieval")
    expect(next.game.status).toBe("Finished")
    expect(next.game.victoryReason).toBe("ScienceVictory")
    expect(next.selectedUnitId).toBeNull()
    expect(next.recruiting).toBe(false)
    expect(next.log.some((e) => e.text.includes("科学勝利"))).toBe(true)
    // 決着後は凍結: 追加の解禁は Locked ではなくエンジン拒否（GameFinished）になる。
    expect(unlockTechForActivePlayer(next, "Domestic").lastRejection).toContain("決着済み")
    expect(clickOrActivateTile(next, 2).hint).toEqual({ kind: "Locked" })
  })

  it("webAdditionalResearchTest: 追加研究は科学を増やし、ファンブルは失敗と書く", () => {
    const ok = triggerAdditionalResearch(scene({ treasury: { A: 10 } }, { critRatePercent: 0, researchFumbleRatePercent: 0 }))
    expect(ok.lastRejection).toBeNull()
    expect(ok.log.at(-1)?.text).toContain("追加研究")
    expect(ok.log.at(-1)?.text).toContain("科学+4")
    expect(ok.log.at(-1)?.text).not.toContain("失敗")
    const fumble = triggerAdditionalResearch(scene({ treasury: { A: 10 } }, { critRatePercent: 0, researchFumbleRatePercent: 100 }))
    expect(fumble.log.at(-1)?.text).toContain("失敗")
    expect(fumble.log.at(-1)?.text).toContain("科学+2")
  })

  it("webAdditionalResearchRejectionTest: 資金不足・行動枠なしの拒否文言", () => {
    expect(triggerAdditionalResearch(scene({ treasury: { A: 0 } })).lastRejection).toContain("所持資金が足りない")
    expect(triggerAdditionalResearch(scene({ treasury: { A: 10 }, remainingSlots: 0 })).lastRejection).toContain("行動枠が残っていない")
  })
})

describe("availableActions の技術サマリ（M4b-T04）", () => {
  it("webTechSummaryTest: 4技術の解禁可否・コスト・前提・取得済みを返す", () => {
    const a = availableActions(scene({ science: { A: 8 }, techs: { A: ["Navigation"] } }))
    expect(Object.keys(a.techs)).toEqual([...TECH_IDS])
    expect(a.techs.Combat).toMatchObject({ unlocked: false, cost: 6, canUnlock: true, prereqMet: true })
    expect(a.techs.Navigation).toMatchObject({ unlocked: true, canUnlock: false })
    expect(a.techs.Medieval).toMatchObject({ unlocked: false, cost: 10, canUnlock: false, prereqMet: false })
    expect(a.canAdditionalResearch).toBe(false)
  })

  it("webSpreadTurnTest: 世界初解禁済みで自分が未解禁なら伝播ターンと残りを返す（中世は伝播しない）", () => {
    const a = availableActions(scene({ techs: { B: ["Combat"] }, techFirstUnlockedTurn: { Combat: 1 } }))
    expect(a.techs.Combat.firstUnlockedTurn).toBe(1)
    expect(a.techs.Combat.spreadTurn).toBe(3)
    expect(a.techs.Combat.spreadTurnsRemaining).toBe(2)
    expect(a.techs.Navigation.spreadTurn).toBeNull()
    expect(a.techs.Medieval.spreadTurn).toBeNull()
  })

  it("webCanAdditionalResearchTest: 通常は検証結果、無制限モードは進行中なら常に true", () => {
    const rich = scene({ treasury: { A: 10 } })
    expect(availableActions(rich).canAdditionalResearch).toBe(true)
    const poor = scene({ treasury: { A: 0 } })
    expect(availableActions(poor).canAdditionalResearch).toBe(false)
    expect(availableActions(toggleUncheckedMode(poor)).canAdditionalResearch).toBe(true)
  })
})

describe("長距離攻撃の操作（M4b-T04）", () => {
  it("webRangedClickTest: 選択後に距離2の敵をクリックすると長距離攻撃になり、選択は外れ、カーソルは標的へ", () => {
    const app = click(scene(RANGED), 16)
    expect(app.selectedUnitId).toBe("A1")
    const next = clickOrActivateTile(app, 14)
    expect(next.game.units.B1.hp).toBeLessThan(app.game.units.B1.hp)
    expect(next.game.units.A1.mp).toBe(0)
    expect(next.game.units.A1.pos).toBe(16)
    expect(next.selectedUnitId).toBeNull()
    expect(next.cursorTile).toBe(14)
    expect(next.log.at(-1)?.text).toContain("長距離攻撃")
  })

  it("webRangedKeyTest: カーソルを標的へ動かして Enter でも長距離攻撃できる", () => {
    const app = { ...click(scene(RANGED), 16), cursorTile: 14 }
    const result = applyBoardKey(app, "Enter")
    expect(result.handled).toBe(true)
    expect(result.state.game.units.A1.mp).toBe(0)
    expect(result.state.log.at(-1)?.text).toContain("長距離攻撃")
  })

  it("webRangedMatchesEngineTest: 画面の結果はエンジンの rangedAttackUnit と一致する", () => {
    const app = click(scene(RANGED), 16)
    const direct = rangedAttackUnit(app.game, "A1", 14)
    if (!direct.ok) throw new Error("長距離攻撃が拒否された")
    expect(clickOrActivateTile(app, 14).game).toEqual(direct.state)
  })

  it("webRangedNotReachableTest: 通常モードで射程外の敵は案内だけで、エンジンへ渡さない", () => {
    const app = click(scene(RANGED), 16)
    const next = clickOrActivateTile(app, 45)
    expect(next.game).toBe(app.game)
    expect(next.hint).toEqual({ kind: "NotReachable", tile: 45 })
  })

  it("webRangedUncheckedRejectionTest: 無制限モードで 戦闘未解禁・射程外・移動後 の拒否文言を確かめられる", () => {
    const noTech = toggleUncheckedMode(click(scene({ units: { A1: { pos: 16 }, B1: { pos: 14 } } }), 16))
    expect(clickOrActivateTile(noTech, 14).lastRejection).toContain("長距離攻撃には戦闘技術が必要")
    const far = toggleUncheckedMode(click(scene(RANGED), 16))
    expect(clickOrActivateTile(far, 45).lastRejection).toContain("射程（距離2）外")
    const base = toggleUncheckedMode(click(scene(RANGED), 16))
    const unit = base.game.units.A1
    const moved: AppState = { ...base, game: { ...base.game, units: { ...base.game.units, A1: { ...unit, hasMovedThisTurn: true, mp: 1 } } } }
    expect(clickOrActivateTile(moved, 14).lastRejection).toContain("歩く前の部隊だけが長距離攻撃できる")
  })

  it("webMeleeStillWorksTest: 隣接する敵は従来どおり近接攻撃になる", () => {
    const app = click(scene({ ...RANGED, units: { A1: { pos: 16 }, B1: { pos: 9 } } }), 16)
    const next = clickOrActivateTile(app, 9)
    expect(next.log.at(-1)?.text).toContain("近接戦闘")
  })
})

describe("HUD とタイル詳細（M4b-T04）", () => {
  it("webHudTechsTest: HUD に解禁済み技術と技術VPが出る", () => {
    const hud = buildEconomyHud(scene({ techs: { A: ["Combat", "Domestic"] } }).game)
    expect(hud.rows.A.unlockedTechs).toEqual(["Combat", "Domestic"])
    expect(hud.rows.B.unlockedTechs).toEqual([])
    expect(hud.rows.A.vp!.techs).toBe(10)
  })

  it("webTileDetailSeaUnitTest: 海マス上の部隊と航路を詳細に出す", () => {
    const game: EngineState = scene({ units: { B1: { pos: 22 } }, ...{} }).game
    const detail = describeTileDetail(game, 22)
    expect(detail.rows.find((r) => r.label === "地形")?.value).toContain("海")
    expect(detail.rows.find((r) => r.label === "部隊")?.value).toContain("B1")
    expect(detail.rows.find((r) => r.label === "海上")?.value).toContain("部隊")
  })

  it("webTileDetailRangedTest: 選択中の部隊から射撃できる標的マスは予測ダメージを出す", () => {
    const app = click(scene(RANGED), 16)
    const detail = describeTileDetail(app.game, 14, app.selectedUnitId)
    expect(detail.rows.find((r) => r.label === "長距離攻撃")?.value).toContain("予測先制ダメージ2")
    expect(describeTileDetail(app.game, 14).rows.some((r) => r.label === "長距離攻撃")).toBe(false)
  })
})
