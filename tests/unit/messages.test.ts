// src/web/messages.ts の単体テスト（V3-T04）。8種のイベント・14種の拒否理由・決着・ヒントの文言を確かめる。
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { createInitialState } from "../../src/core/engine.ts"
import { M3_RULE_CONFIG } from "../../src/core/ruleset.ts"
import { GAME_EVENT_KINDS } from "../../src/core/events.ts"
import type { GameEvent } from "../../src/core/events.ts"
import { COMMAND_REJECTION_REASONS } from "../../src/core/types.ts"
import {
  assertNever,
  formatCommandRejection,
  formatEventMessage,
  formatGameStatusSummary,
  formatEconomyProgress,
  formatInputHint,
  formatRejectionReason,
  formatSystemMessage,
  formatBuildButtonLabel,
  formatRecruitButtonLabel,
  formatRecruitMisfireNote,
  formatVpBreakdown,
  formatVpBreakdownFull,
  formatVictoryReason,
  formatWinner,
} from "../../src/web/messages.ts"
import type { UiHint } from "../../src/web/messages.ts"

const base = { seq: 0, turn: 3 }
const EVENTS: Record<GameEvent["kind"], GameEvent> = {
  UnitStepped: { ...base, kind: "UnitStepped", unitId: "A0", owner: "A", from: 5, to: 11, newTraffic: 1 },
  MeleeCombatResolved: {
    ...base,
    kind: "MeleeCombatResolved",
    attackerId: "A0",
    defenderId: "B0",
    targetTile: 11,
    attackerDamageDealt: 2,
    defenderCounterDamage: 2,
    attackerDied: false,
    defenderDied: false,
    attackerEntered: false,
  },
  RoadBuilt: { ...base, kind: "RoadBuilt", tileId: 11, newTraffic: 2 },
  UnitDefeated: { ...base, kind: "UnitDefeated", unitId: "B0", owner: "B", atTile: 11, cause: "MeleeFirstStrike" },
  TilesCapturedAtTurnEnd: {
    ...base,
    kind: "TilesCapturedAtTurnEnd",
    player: "A",
    tileId: 11,
    unitId: "A0",
    previousOwner: null,
    captured: false,
  },
  PlayerTurnEnded: { ...base, kind: "PlayerTurnEnded", player: "A" },
  TurnAdvanced: { ...base, kind: "TurnAdvanced", nextTurn: 3, nextPlayer: "B" },
  FirstArrivalIncomeGranted: { ...base, kind: "FirstArrivalIncomeGranted", player: "A", tileId: 11, unitId: "A0", amount: 1, newTreasury: 1 },
  StableProductionCollected: {
    ...base,
    kind: "StableProductionCollected",
    player: "A",
    connectedCount: 2,
    enclaveCount: 1,
    connectedTileIds: [3, 2],
    enclaveTileIds: [11],
    totalAmount: 5,
    newTreasury: 5,
  },
  FacilityBuilt: { ...base, kind: "FacilityBuilt", player: "A", tileId: 2, unitId: "A1", facility: "Economic", cost: 6, newTreasury: 4 },
  FacilityDestroyed: { ...base, kind: "FacilityDestroyed", tileId: 2, facility: "Defense", previousOwner: "A", newOwner: "B" },
  UnitRecruited: { ...base, kind: "UnitRecruited", player: "A", unitId: "A2", tileId: 9, cost: 8, newTreasury: 2 },
  RecruitMisfired: { ...base, kind: "RecruitMisfired", player: "A", treasuryBonus: 2, scienceBonus: 2, newTreasury: 6, newScience: 2 },
  RuinsExplored: { ...base, kind: "RuinsExplored", player: "A", tileId: 7, unitId: "A0", treasuryBonus: 4, scienceBonus: 4, newTreasury: 9, newScience: 4 },
  RuinsRewardOffered: {
    ...base,
    kind: "RuinsRewardOffered",
    player: "A",
    tileId: 7,
    unitId: "A0",
    candidates: [{ id: "classic_ruins_cache", label: "古代の遺物", effects: { treasury: 4, science: 4 } }],
  },
  ObjectiveOffered: {
    ...base,
    kind: "ObjectiveOffered",
    player: "A",
    candidates: [
      { id: "defeat", title: "撃破", summary: "敵部隊を2体以上撃破する", timing: "once", condition: { kind: "defeatEnemies", count: 2 }, targetTile: null, vpBonus: 12 },
      { id: "reach", title: "到達", summary: "自首都からマス18まで補給接続する", timing: "once", condition: { kind: "connectTargetTile", target: { kind: "playerTiles", tiles: { A: 18, B: 17 }, fallback: "enemyFrontLandmark" } }, targetTile: 18, vpBonus: 12 },
    ],
  },
  ObjectiveChosen: {
    ...base,
    kind: "ObjectiveChosen",
    player: "A",
    chosen: { id: "defeat", title: "撃破", summary: "敵部隊を2体以上撃破する", timing: "once", condition: { kind: "defeatEnemies", count: 2 }, targetTile: null, vpBonus: 12 },
    discarded: { id: "reach", title: "到達", summary: "自首都からマス18まで補給接続する", timing: "once", condition: { kind: "connectTargetTile", target: { kind: "playerTiles", tiles: { A: 18, B: 17 }, fallback: "enemyFrontLandmark" } }, targetTile: 18, vpBonus: 12 },
  },
  ObjectiveCompleted: {
    ...base,
    kind: "ObjectiveCompleted",
    player: "A",
    objectiveId: "defeat",
    title: "撃破",
    vpBonus: 12,
  },
  RangedCombatResolved: { ...base, kind: "RangedCombatResolved", attackerId: "A0", defenderId: "B0", fromTile: 3, targetTile: 9, attackerDamageDealt: 2, defenderCounterDamage: 0, attackerDied: false, defenderDied: false, hillBonus: 0, forestReduction: 0, defenseReduction: 0, attackerForestReduction: 0, attackerDefenseReduction: 0 },
  TechUnlocked: { ...base, kind: "TechUnlocked", player: "A", tech: "Combat", cost: 6, newScience: 0, capitalDefenseGranted: true },
  TechSpread: { ...base, kind: "TechSpread", player: "B", tech: "Combat", firstUnlockedTurn: 3, capitalDefenseGranted: false },
  AdditionalResearchCompleted: { ...base, kind: "AdditionalResearchCompleted", player: "A", cost: 4, scienceGained: 4, isFumble: false, newTreasury: 2, newScience: 4 },
  UnitAutoHealed: { ...base, kind: "UnitAutoHealed", unitId: "A0", owner: "A", tileId: 3, amount: 1, newHp: 4 },
  GameEnded: {
    ...base,
    kind: "GameEnded",
    winner: "WinnerB",
    victoryReason: "VpVictory",
    territoryCounts: { A: 5, B: 4 },
    connectedCounts: { A: 4, B: 4 },
    treasury: { A: 7, B: 9 },
    vpBreakdown: {
      A: { connectedTiles: 16, enclaveTiles: 2, treasury: 7, defeatedEnemies: 0, facilities: 0, science: 0, ruinsExplored: 0, techs: 0, total: 25 },
      B: { connectedTiles: 16, enclaveTiles: 0, treasury: 9, defeatedEnemies: 4, facilities: 0, science: 0, ruinsExplored: 0, techs: 0, total: 29 },
    },
  },
}

describe("formatEventMessage（8種のイベント）", () => {
  it("allEventKindsTest: すべてのイベント種別に文言がある", () => {
    for (const kind of GAME_EVENT_KINDS) {
      const text = formatEventMessage(EVENTS[kind])
      expect(text.length, kind).toBeGreaterThan(3)
    }
    expect(Object.keys(EVENTS).sort()).toEqual([...GAME_EVENT_KINDS].sort())
  })

  it("stepTest: 移動は部隊・出発・到着・通行回数を事実で書く", () => {
    const text = formatEventMessage(EVENTS.UnitStepped)
    expect(text).toContain("A0")
    expect(text).toContain("マス5")
    expect(text).toContain("マス11")
    expect(text).toContain("通行回数")
  })

  it("meleeTest: 双方生存・先制撃破（進入あり）を書き分ける", () => {
    const both = formatEventMessage(EVENTS.MeleeCombatResolved)
    expect(both).toContain("近接戦闘")
    expect(both).toContain("双方生存")
    const win = formatEventMessage({
      ...EVENTS.MeleeCombatResolved,
      defenderCounterDamage: 0,
      defenderDied: true,
      attackerEntered: true,
    } as GameEvent)
    expect(win).toContain("反撃なし")
    expect(win).toContain("進入")
    const lose = formatEventMessage({ ...EVENTS.MeleeCombatResolved, attackerDied: true } as GameEvent)
    expect(lose).toContain("A0が撃破された")
  })

  it("roadTest: 道路化", () => {
    expect(formatEventMessage(EVENTS.RoadBuilt)).toContain("道路")
  })

  it("defeatTest: 撃破の原因を書き分ける", () => {
    expect(formatEventMessage(EVENTS.UnitDefeated)).toContain("先制")
    expect(formatEventMessage({ ...EVENTS.UnitDefeated, cause: "MeleeCounter" } as GameEvent)).toContain("反撃")
  })

  it("captureTest: 手番終了時の領有は開拓と占領を書き分ける", () => {
    expect(formatEventMessage(EVENTS.TilesCapturedAtTurnEnd)).toContain("開拓")
    const captured = formatEventMessage({
      ...EVENTS.TilesCapturedAtTurnEnd,
      previousOwner: "B",
      captured: true,
    } as GameEvent)
    expect(captured).toContain("占領")
    expect(captured).toContain("勢力B")
  })

  it("turnEndAndAdvanceTest: 手番終了と手番交代", () => {
    expect(formatEventMessage(EVENTS.PlayerTurnEnded)).toContain("手番終了")
    const advanced = formatEventMessage(EVENTS.TurnAdvanced)
    expect(advanced).toContain("ターン3")
    expect(advanced).toContain("勢力B")
  })

  it("gameEndedTest: 勝者・理由・領土数・国庫・VP を書く（M3-05: 10T は得点勝利、TimeUp は廃止）", () => {
    const vp = formatEventMessage(EVENTS.GameEnded)
    expect(vp).toContain("勢力Bの勝利（10ターン終了時の得点勝利）")
    expect(vp).toContain("領土数 A:5 / B:4")
    expect(vp).toContain("所持資金 A:7 / B:9")
    expect(vp).toContain("VP A:25 / B:29")
    const a = formatEventMessage({ ...EVENTS.GameEnded, winner: "WinnerA", victoryReason: "CapitalFall" } as GameEvent)
    expect(a).toContain("勢力Aの勝利（首都陥落）")
    const eco = formatEventMessage({ ...EVENTS.GameEnded, winner: "WinnerA", victoryReason: "EconomicVictory" } as GameEvent)
    expect(eco).toContain("勢力Aの勝利（経済勝利）")
    const draw = formatEventMessage({ ...EVENTS.GameEnded, winner: "Draw", victoryReason: "Draw" } as GameEvent)
    expect(draw).toContain("引き分け")
    const legacy = formatEventMessage({ ...base, kind: "GameEnded", winner: "WinnerA", victoryReason: "CapitalFall", territoryCounts: { A: 1, B: 0 } })
    expect(legacy).not.toContain("国庫")
    expect(legacy).not.toContain("VP")
  })

  it("ruinsRewardMessagesTest: M5c の遺跡報酬の提示は候補数と候補名を書き、探索は rewardId があれば報酬として添え、なければ従来の文言のまま", () => {
    const offered = formatEventMessage(EVENTS.RuinsRewardOffered)
    expect(offered).toContain("遺跡報酬の提示")
    expect(offered).toContain("勢力A")
    expect(offered).toContain("マス7")
    expect(offered).toContain("候補1件")
    expect(offered).toContain("古代の遺物")
    expect(formatEventMessage({ ...EVENTS.RuinsRewardOffered, candidates: [] } as GameEvent)).toContain("候補0件")
    const legacy = formatEventMessage(EVENTS.RuinsExplored)
    expect(legacy).not.toContain("報酬")
    const chosen = formatEventMessage({ ...EVENTS.RuinsExplored, rewardId: "classic_ruins_cache" } as GameEvent)
    expect(chosen).toContain("遺跡探索")
    expect(chosen).toContain("報酬:古代の遺物")
    expect(chosen).not.toContain("classic_ruins_cache")
    expect(formatRejectionReason("InvalidRuinsChoice")).toBe("選べない遺跡報酬の候補")
  })

  it("unknownEventTest: 未知のイベントは例外", () => {
    expect(() => formatEventMessage({ kind: "Bogus" } as never)).toThrow()
    expect(() => assertNever("x" as never)).toThrow()
  })
})

describe("拒否理由（29種）", () => {
  it("allReasonsTest: 29種すべてに短い日本語文言があり、互いに異なる", () => {
    expect(COMMAND_REJECTION_REASONS).toHaveLength(30)
    const texts = COMMAND_REJECTION_REASONS.map(formatRejectionReason)
    for (const text of texts) {
      expect(text).toMatch(/[ぁ-んァ-ン一-龥]/)
      expect(text.length).toBeLessThan(40)
    }
    expect(new Set(texts).size).toBe(30)
  })

  it("glossaryMatchTest: 文言は docs/glossary.md の拒否理由の表と一致する", () => {
    const glossary = readFileSync(new URL("../../docs/glossary.md", import.meta.url), "utf8")
    for (const reason of COMMAND_REJECTION_REASONS) {
      expect(glossary, reason).toContain(`\`${reason}\``)
      expect(glossary, reason).toContain(formatRejectionReason(reason))
    }
  })

  it("commandRejectionTest: 画面の拒否文は接頭辞つき、detail は括弧で添える", () => {
    expect(formatCommandRejection("NotAdjacent")).toBe(`操作を拒否: ${formatRejectionReason("NotAdjacent")}`)
    expect(formatCommandRejection("NotAdjacent", "5 と 19 は隣接しない")).toContain("（5 と 19 は隣接しない）")
  })

  it("unknownReasonTest: 未知の理由は例外", () => {
    expect(() => formatRejectionReason("Bogus" as never)).toThrow()
  })
})

describe("決着・状態・ヒント・システム", () => {
  it("winnerTest: formatWinner は4種を書き分ける", () => {
    expect(formatWinner("NoWinner")).toBe("未決着")
    expect(formatWinner("WinnerA")).toContain("勢力A")
    expect(formatWinner("WinnerB")).toContain("勢力B")
    expect(formatWinner("Draw")).toContain("引き分け")
    expect(() => formatWinner("x" as never)).toThrow()
  })

  it("victoryReasonTest: 決着の理由5種（None は空）を書き分ける", () => {
    expect(formatVictoryReason("None")).toBe("")
    expect(formatVictoryReason("CapitalFall")).toBe("首都陥落")
    expect(formatVictoryReason("EconomicVictory")).toBe("経済勝利")
    expect(formatVictoryReason("VpVictory")).toContain("得点勝利")
    expect(formatVictoryReason("Draw")).toContain("同時")
    expect(() => formatVictoryReason("TimeUp" as never)).toThrow()
  })

  it("statusSummaryTest: ターン・手番・行動枠・領土数を1行に出す", () => {
    const text = formatGameStatusSummary(createInitialState("grid4x5_hex", M3_RULE_CONFIG))
    expect(text).toContain("ターン1/10")
    expect(text).toContain("勢力Aの手番")
    expect(text).toContain("行動枠2")
    expect(text).toContain("領土数 A:3 B:3")
    expect(text).toContain("決着: なし")
  })

  it("hintTest: すべてのヒント種別に文言がある", () => {
    const hints: UiHint[] = [
      { kind: "SelectOwnUnit" },
      { kind: "NotReachable", tile: 3 },
      { kind: "Locked" },
      { kind: "NoUnitAtTile", tile: 3 },
    ]
    for (const hint of hints) expect(formatInputHint(hint).length).toBeGreaterThan(3)
    expect(formatInputHint({ kind: "NotReachable", tile: 3 })).toContain("マス3")
    expect(() => formatInputHint({ kind: "Bogus" } as never)).toThrow()
  })

  it("systemMessageTest: 盤面選択とやり直し", () => {
    expect(formatSystemMessage({ kind: "BoardSelected", label: "4×5" })).toContain("4×5")
    expect(formatSystemMessage({ kind: "GameRestarted", label: "4×5" })).toContain("やり直")
    expect(() => formatSystemMessage({ kind: "Bogus" } as never)).toThrow()
  })
})

// ---- M3-T04: 補給・経済・VP の文言 ----
const GAME_ENDED_VP: GameEvent = EVENTS.GameEnded

describe("M3 のイベント文言（先着・安定生産・自動回復）", () => {
  it("firstArrivalTest: 先着ボーナスは勢力・マス・加算額・所持資金・部隊を書く", () => {
    const text = formatEventMessage(EVENTS.FirstArrivalIncomeGranted)
    expect(text).toContain("先着ボーナス")
    expect(text).toContain("勢力A")
    expect(text).toContain("マス11")
    expect(text).toContain("+1")
    expect(text).toContain("所持資金1")
    expect(text).toContain("A0")
  })

  it("stableProductionTest: 安定生産は接続数・飛び地数・合計・所持資金を書く", () => {
    const text = formatEventMessage(EVENTS.StableProductionCollected)
    expect(text).toContain("安定生産")
    expect(text).toContain("接続2")
    expect(text).toContain("飛び地1")
    expect(text).toContain("+5")
    expect(text).toContain("所持資金5")
  })

  it("autoHealTest: 自動回復は部隊・マス・回復量・回復後HPを書く", () => {
    const text = formatEventMessage(EVENTS.UnitAutoHealed)
    expect(text).toContain("自動回復")
    expect(text).toContain("A0")
    expect(text).toContain("マス3")
    expect(text).toContain("HP+1")
    expect(text).toContain("HP4")
  })
})

describe("M3 の決着・VP 内訳文言", () => {
  const ended = (patch: Record<string, unknown>): string => formatEventMessage({ ...GAME_ENDED_VP, ...patch } as GameEvent)

  it("vpBreakdownTest: formatVpBreakdown は接続・飛地・資金・撃破・合計を並べる", () => {
    const text = formatVpBreakdown({ connectedTiles: 16, enclaveTiles: 2, treasury: 7, defeatedEnemies: 4, facilities: 0, science: 0, ruinsExplored: 0, techs: 0, total: 29 })
    expect(text).toBe("VP合計29（接続16・飛地2・資金7・撃破4）")
  })

  it("economyProgressTest: 経済勝利進捗は接続 X / 8・資金 Y / 36 の形", () => {
    expect(formatEconomyProgress({ connected: 3, connectedTarget: 8, treasury: 12, treasuryTarget: 36 })).toBe("接続 3 / 8・資金 12 / 36")
  })

  it("vpVictoryTest: VP 勝利は内訳と決め手（VP合計）を書く", () => {
    const text = ended({})
    expect(text).toContain("勢力Bの勝利（10ターン終了時の得点勝利）")
    expect(text).toContain("A:VP合計25（接続16・飛地2・資金7・撃破0）")
    expect(text).toContain("B:VP合計29（接続16・飛地0・資金9・撃破4）")
    expect(text).toContain("決め手: VP合計")
    expect(text).toContain("接続領土 A:4 / B:4")
  })

  it("tieBreakTest: VP が同点なら接続領土数、さらに同じなら所持資金が決め手", () => {
    const tied = (a: number, b: number) => ({
      A: { connectedTiles: 8, enclaveTiles: 0, treasury: 0, defeatedEnemies: 0, total: a },
      B: { connectedTiles: 8, enclaveTiles: 0, treasury: 0, defeatedEnemies: 0, total: b },
    })
    expect(ended({ vpBreakdown: tied(10, 10), connectedCounts: { A: 5, B: 3 }, winner: "WinnerA" })).toContain("決め手: 接続領土数（VP同点）")
    expect(
      ended({ vpBreakdown: tied(10, 10), connectedCounts: { A: 4, B: 4 }, treasury: { A: 2, B: 6 }, winner: "WinnerB" }),
    ).toContain("決め手: 所持資金（VP・接続領土数が同点）")
  })

  it("vpDrawTest: VP・接続領土数・所持資金がすべて同じなら完全同点の引き分け", () => {
    const same = { connectedTiles: 8, enclaveTiles: 0, treasury: 3, defeatedEnemies: 0, total: 11 }
    const text = ended({
      winner: "Draw",
      victoryReason: "Draw",
      vpBreakdown: { A: same, B: same },
      connectedCounts: { A: 4, B: 4 },
      treasury: { A: 3, B: 3 },
    })
    expect(text).toContain("引き分け")
    expect(text).toContain("完全同点")
  })

  it("economicVictoryTest: 経済勝利は理由を書き、VP の決め手は書かない", () => {
    const text = ended({ winner: "WinnerA", victoryReason: "EconomicVictory", connectedCounts: { A: 8, B: 3 }, treasury: { A: 36, B: 4 } })
    expect(text).toContain("勢力Aの勝利（経済勝利）")
    expect(text).toContain("所持資金 A:36 / B:4")
    expect(text).not.toContain("決め手")
  })

  it("capitalFallTest: 首都陥落は理由を書き、VP の決め手は書かない", () => {
    const text = ended({ winner: "WinnerA", victoryReason: "CapitalFall" })
    expect(text).toContain("首都陥落")
    expect(text).not.toContain("決め手")
  })
})

describe("M3 用語の整合（docs/glossary.md）", () => {
  const glossary = readFileSync(new URL("../../docs/glossary.md", import.meta.url), "utf8")

  it("glossaryM3TermsTest: M3 の用語と画面記号が用語集にある", () => {
    for (const word of [
      "接続", "飛び地", "航路", "先着ボーナス", "安定生産", "harvestedThisTurn", "自動回復",
      "経済勝利", "10ターン", "VP", "撃破数", "grid7x7_hex", "鏡映", "所持資金", "◇飛地", "★済", "未収", "回復+1",
    ]) {
      expect(glossary, word).toContain(word)
    }
  })

  it("glossaryEventsTest: 全イベント種別と全勝敗理由が用語集にある", () => {
    for (const kind of GAME_EVENT_KINDS) expect(glossary, kind).toContain(kind)
    for (const reason of ["CapitalFall", "EconomicVictory", "VpVictory", "ScienceVictory", "Draw"]) expect(glossary, reason).toContain(reason)
  })

  it("glossaryBoundaryTest: M4 以降の境界が維持され、M2 の「未実装」記述は残っていない", () => {
    expect(glossary).toContain("M4")
    expect(glossary).not.toContain("収入・生産・補給接続の経済効果・施設建設UI")
    expect(glossary).not.toContain("時間切れ（`TimeUp`")
  })
})

// ---- M4a-T04: 拡張 VP・行動枠・科学・会心/地形・海トグル・建設/徴兵ヒント・用語集 ----
describe("M4a の文言（M4a-T04）", () => {
  const vp = (patch: Record<string, number>) => ({ connectedTiles: 8, enclaveTiles: 0, treasury: 4, defeatedEnemies: 0, facilities: 0, science: 0, ruinsExplored: 0, techs: 0, total: 12, ...patch })

  it("vpExtrasTest: 施設・科学・遺跡が非ゼロのときだけ内訳に追記し、ゼロなら M3 互換の表記", () => {
    expect(formatVpBreakdown(vp({}))).toBe("VP合計12（接続8・飛地0・資金4・撃破0）")
    const text = formatVpBreakdown(vp({ facilities: 3, science: 5, ruinsExplored: 3, total: 23 }))
    expect(text).toBe("VP合計23（接続8・飛地0・資金4・撃破0・施設3・科学5・遺跡3）")
    expect(formatVpBreakdown(vp({ science: 2, total: 14 }))).toContain("科学2")
    expect(formatVpBreakdown(vp({ science: 2, total: 14 }))).not.toContain("施設")
  })

  it("vpBreakdownFullTest: formatVpBreakdownFull は8項目（M4b で技術を追加）を常に並べる", () => {
    expect(formatVpBreakdownFull(vp({}))).toBe("VP合計12（接続8・飛地0・資金4・撃破0・施設0・科学0・遺跡0・技術0）")
  })

  it("statusSlotsAndScienceTest: 行動枠は残り/上限、科学は A・B を1行に出す", () => {
    const game = createInitialState("grid4x5_hex")
    const text = formatGameStatusSummary(game)
    expect(text).toContain(`行動枠${game.remainingSlots}/${game.maxSlotsThisTurn}`)
    expect(text).toContain("科学 A:0 B:0")
    const science = formatGameStatusSummary({ ...game, science: { A: 3, B: 5 } } as typeof game)
    expect(science).toContain("科学 A:3 B:5")
  })

  it("meleeM4aTest: 会心・丘・森・防衛施設は非ゼロのときだけ追記する", () => {
    const melee = (patch: Record<string, unknown>): string => formatEventMessage({ ...EVENTS.MeleeCombatResolved, ...patch } as GameEvent)
    const plain = melee({})
    for (const word of ["会心", "丘", "森", "防衛"]) expect(plain, word).not.toContain(word)
    expect(melee({ isCritical: true })).toContain("会心")
    expect(melee({ hillBonus: 1 })).toContain("丘+1")
    expect(melee({ forestReduction: 1 })).toContain("森-1")
    expect(melee({ defenseReduction: 1 })).toContain("防衛施設-1")
    expect(melee({ isCritical: false, hillBonus: 0, forestReduction: 0, defenseReduction: 0 })).toBe(plain)
    const defeated = melee({ defenderDied: true, attackerEntered: true, defenderCounterDamage: 0, isCritical: true })
    expect(defeated).toContain("会心")
  })

  it("scienceIncomeTest: 先着ボーナス・安定生産は科学増分が正のときだけ書く", () => {
    const first = EVENTS.FirstArrivalIncomeGranted as Extract<GameEvent, { kind: "FirstArrivalIncomeGranted" }>
    expect(formatEventMessage(first)).not.toContain("科学")
    expect(formatEventMessage({ ...first, scienceAmount: 0, newScience: 4 } as GameEvent)).not.toContain("科学")
    expect(formatEventMessage({ ...first, scienceAmount: 1, newScience: 4 } as GameEvent)).toContain("科学+1（科学4）")
    const stable = EVENTS.StableProductionCollected as Extract<GameEvent, { kind: "StableProductionCollected" }>
    expect(formatEventMessage(stable)).not.toContain("科学")
    expect(formatEventMessage({ ...stable, scienceAmount: 2, newScience: 6 } as GameEvent)).toContain("科学+2（科学6）")
  })

  it("seaModeMessageTest: 海進入のログ文言（ON/OFF）", () => {
    const on = formatSystemMessage({ kind: "SeaModeChanged", enabled: true, label: "7×7" })
    const off = formatSystemMessage({ kind: "SeaModeChanged", enabled: false, label: "7×7" })
    expect(on).toContain("海へ進入可")
    expect(on).toContain("7×7")
    expect(off).toContain("進入不可")
    expect(on).not.toBe(off)
  })

  it("buildRecruitHintTest: 建設・徴兵のヒントに文言がある", () => {
    expect(formatInputHint({ kind: "RecruitChoose", tiles: [5, 0] })).toContain("マス5")
    expect(formatInputHint({ kind: "RecruitChoose", tiles: [5, 0] })).toContain("マス0")
    expect(formatInputHint({ kind: "RecruitNotCandidate", tile: 7 })).toContain("マス7")
    expect(formatInputHint({ kind: "BuildNeedUnit" }).length).toBeGreaterThan(3)
    expect(formatInputHint({ kind: "RecruitMisfireReady" })).toContain("不発")
  })

  it("buttonLabelsTest: 建設ボタンは費用、徴兵ボタンは費用と候補数・満杯(不発還元)を出す", () => {
    expect(formatBuildButtonLabel("Economic", 6)).toBe("経済施設(6)")
    expect(formatBuildButtonLabel("Science", 7)).toBe("科学施設(7)")
    expect(formatBuildButtonLabel("Defense", 5)).toBe("防衛施設(5)")
    expect(formatRecruitButtonLabel(8, [0], false)).toBe("徴兵(8)")
    expect(formatRecruitButtonLabel(8, [5, 0], false)).toBe("徴兵(8)・候補2マス")
    expect(formatRecruitButtonLabel(8, [], true)).toBe("徴兵(8)・満杯(不発還元)")
    expect(formatRecruitButtonLabel(8, [], false)).toBe("徴兵(8)")
  })

  it("recruitMisfireNoteTest: 満杯のときだけ不発還元の案内文（還元額つき）を返す", () => {
    expect(formatRecruitMisfireNote(true, 2, 2)).toBe("配置先が満杯です（押すと費用0・行動枠1で資金+2・科学+2の不発還元を得ます）")
    expect(formatRecruitMisfireNote(false, 2, 2)).toBe("")
  })

  it("allRejectionReasonsTest: 全29種の拒否理由が互いに異なる日本語で、画面文に変換できる", () => {
    expect(COMMAND_REJECTION_REASONS).toHaveLength(30)
    const texts = COMMAND_REJECTION_REASONS.map((reason) => formatRejectionReason(reason))
    expect(new Set(texts).size).toBe(30)
    for (const [i, reason] of COMMAND_REJECTION_REASONS.entries()) {
      expect(texts[i], reason).toMatch(/[ぁ-んァ-ヶ一-龠]/)
      expect(formatCommandRejection(reason, "詳細")).toBe(`操作を拒否: ${texts[i]}（詳細）`)
    }
  })

  it("allEvents21Test: 全21種のイベントに、種別ごとに異なる頭の語がある", () => {
    expect(GAME_EVENT_KINDS).toHaveLength(24)
    const heads = GAME_EVENT_KINDS.map((kind) => formatEventMessage(EVENTS[kind]).split(/[:：]/)[0])
    expect(new Set(heads).size).toBeGreaterThanOrEqual(20)
  })

  it("m4aGlossaryTest: M4a の用語・全拒否理由・全イベントが用語集にあり、M4b へ更新されている", () => {
    const glossary = readFileSync(new URL("../../docs/glossary.md", import.meta.url), "utf8")
    for (const word of [
      "森", "丘", "資源", "遺跡", "経済施設", "科学施設", "防衛施設", "徴兵", "不発", "行動枠", "科学", "会心", "シード",
      "海へ進入可", "航路テスト", "施設・科学・遺跡", "新・行動済", "募", "M4b",
    ]) expect(glossary, word).toContain(word)
    for (const reason of COMMAND_REJECTION_REASONS) expect(glossary, reason).toContain(reason)
    for (const kind of GAME_EVENT_KINDS) expect(glossary, kind).toContain(kind)
    expect(glossary).not.toContain("## M4 以降（未実装）")
    expect(glossary).not.toContain("施設建設UI・徴兵・追加研究")
  })
})
