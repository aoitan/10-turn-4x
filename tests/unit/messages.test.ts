// src/web/messages.ts の単体テスト（V3-T04）。8種のイベント・14種の拒否理由・決着・ヒントの文言を確かめる。
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { createInitialState } from "../../src/core/engine.ts"
import { GAME_EVENT_KINDS } from "../../src/core/events.ts"
import type { GameEvent } from "../../src/core/events.ts"
import { COMMAND_REJECTION_REASONS } from "../../src/core/types.ts"
import {
  assertNever,
  formatCommandRejection,
  formatEventMessage,
  formatGameStatusSummary,
  formatInputHint,
  formatRejectionReason,
  formatSystemMessage,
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
  UnitAutoHealed: { ...base, kind: "UnitAutoHealed", unitId: "A0", owner: "A", tileId: 3, amount: 1, newHp: 4 },
  GameEnded: { ...base, kind: "GameEnded", winner: "TimeUp", victoryReason: "TimeUp", territoryCounts: { A: 5, B: 4 } },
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

  it("gameEndedTest: 勝者・引き分け・時間切れ（領土数つき）", () => {
    const timeUp = formatEventMessage(EVENTS.GameEnded)
    expect(timeUp).toContain("時間切れ")
    expect(timeUp).toContain("A:5")
    expect(timeUp).toContain("B:4")
    const a = formatEventMessage({ ...EVENTS.GameEnded, winner: "WinnerA", victoryReason: "CapitalFall" } as GameEvent)
    expect(a).toContain("勢力Aの勝利")
    const draw = formatEventMessage({ ...EVENTS.GameEnded, winner: "Draw", victoryReason: "Draw" } as GameEvent)
    expect(draw).toContain("引き分け")
  })

  it("unknownEventTest: 未知のイベントは例外", () => {
    expect(() => formatEventMessage({ kind: "Bogus" } as never)).toThrow()
    expect(() => assertNever("x" as never)).toThrow()
  })
})

describe("拒否理由（14種）", () => {
  it("allReasonsTest: 14種すべてに短い日本語文言があり、互いに異なる", () => {
    expect(COMMAND_REJECTION_REASONS).toHaveLength(14)
    const texts = COMMAND_REJECTION_REASONS.map(formatRejectionReason)
    for (const text of texts) {
      expect(text).toMatch(/[ぁ-んァ-ン一-龥]/)
      expect(text.length).toBeLessThan(40)
    }
    expect(new Set(texts).size).toBe(14)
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
  it("winnerTest: formatWinner は5種を書き分ける", () => {
    expect(formatWinner("NoWinner")).toBe("未決着")
    expect(formatWinner("WinnerA")).toContain("勢力A")
    expect(formatWinner("WinnerB")).toContain("勢力B")
    expect(formatWinner("Draw")).toContain("引き分け")
    expect(formatWinner("TimeUp")).toContain("時間切れ")
    expect(() => formatWinner("x" as never)).toThrow()
  })

  it("statusSummaryTest: ターン・手番・行動枠・領土数を1行に出す", () => {
    const text = formatGameStatusSummary(createInitialState("grid4x5_hex"))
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
