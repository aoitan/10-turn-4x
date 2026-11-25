// src/web/messages.ts の文言テスト（T04）。全種を網羅し、事実（部隊・マス・理由）が文言に入ることを確かめる。
import { describe, expect, it } from "vitest"
import { createInitialState, resolveNextSlot, submitTurnPlots } from "../../src/core/engine.ts"
import type { PlayerPlotRejection } from "../../src/core/engine.ts"
import { CONFLICT_OUTCOMES, CONFLICT_TYPES, DEFEAT_CAUSES, GAME_EVENT_KINDS, MOVE_KIND_TAGS, createEmptySlotSummary } from "../../src/core/events.ts"
import type { GameEvent, SlotStepSummary } from "../../src/core/events.ts"
import type { InputHint } from "../../src/web/plot-input.ts"
import { PLOT_REJECTION_REASONS, SKIP_REASONS } from "../../src/core/types.ts"
import type { UnitId, Winner } from "../../src/core/types.ts"
import {
  formatEventMessage,
  formatGameStatusSummary,
  formatInputHint,
  formatPlotRejection,
  formatSkipReason,
  formatSystemMessage,
  formatWinner,
} from "../../src/web/messages.ts"

const WINNERS: readonly Winner[] = ["NoWinner", "WinnerA", "WinnerB", "Draw", "TimeUp"]
const base = { seq: 0, turn: 1, slot: 1 } as const

const SKIP_PHRASE: Record<(typeof SKIP_REASONS)[number], string> = {
  NotOwnUnit: "自勢力の部隊ではない",
  UnitDead: "部隊が消滅している",
  AlreadyActed: "今ターンは既に行動済み",
  InvalidPath: "経路が無効",
  FriendAtDestination: "到着マスに味方部隊がいる",
  EnemyOnWaypoint: "途中マスに敵部隊がいる",
}

const REJECTION_PHRASE: Record<(typeof PLOT_REJECTION_REASONS)[number], string> = {
  GameFinished: "決着済み",
  WrongPhase: "予約できるフェーズではない",
  WrongSlotCount: "枠数が合わない",  DuplicateUnitInTurn: "同じ部隊を1ターンに2回以上予約",
  NotOwnUnit: "自勢力の部隊ではない",
  UnitDead: "消滅した部隊",
  InvalidPathLength: "経路の長さが不正",
  NonAdjacentStep: "隣接していない",
  ImpassableTerrain: "進入できない地形",
  RoundTripPath: "出発元へ戻る経路",
  InvalidTileId: "盤面にないマス",
}

const initial = createInitialState("linear7")

function summaryWith(overrides: Partial<SlotStepSummary>): SlotStepSummary {
  return { ...createEmptySlotSummary(initial), ...overrides }
}

describe("formatSkipReason", () => {
  for (const reason of SKIP_REASONS) {
    it(`skipReasonPhraseTest: ${reason} は固定の理由語句を返す`, () => {
      expect(formatSkipReason(reason)).toContain(SKIP_PHRASE[reason])
    })
  }

  it("skipReasonUniqueTest: 6種の文言は互いに異なる", () => {
    expect(new Set(SKIP_REASONS.map(formatSkipReason)).size).toBe(SKIP_REASONS.length)
  })

  it("skipReasonAssertNeverTest: 未知の理由は例外", () => {
    expect(() => formatSkipReason("Bogus" as never)).toThrow()
  })
})

describe("formatPlotRejection", () => {
  for (const reason of PLOT_REJECTION_REASONS) {
    it(`plotRejectionPhraseTest: ${reason} は勢力と理由語句を含む`, () => {
      const text = formatPlotRejection({ player: "B", reason })
      expect(text).toContain("勢力B")
      expect(text).toContain(REJECTION_PHRASE[reason])
    })
  }

  it("plotRejectionDetailTest: detail があれば文言に補足として付く", () => {
    const text = formatPlotRejection({ player: "A", reason: "NonAdjacentStep", detail: "枠2: A0 の経路 1→4" })
    expect(text).toContain("枠2: A0 の経路 1→4")
  })

  it("plotRejectionUniqueTest: 11種の文言は互いに異なる", () => {
    const texts = PLOT_REJECTION_REASONS.map((reason) => formatPlotRejection({ player: "A", reason }))
    expect(new Set(texts).size).toBe(PLOT_REJECTION_REASONS.length)
  })

  it("plotRejectionFromEngineTest: エンジンの実際の拒否を文言にできる", () => {
    const dup = { type: "Move", unitId: "A0", path: [2] } as const
    const result = submitTurnPlots(initial, {
      A: [dup, { type: "Move", unitId: "A0", path: [2] }],
      B: [{ type: "NoCommand" }, { type: "NoCommand" }],
    })
    expect(result.ok).toBe(false)
    if (result.ok) return
    const texts = result.rejections.map(formatPlotRejection)
    expect(texts).toHaveLength(1)
    expect(texts[0]).toContain(REJECTION_PHRASE.DuplicateUnitInTurn)
  })
})

describe("formatWinner", () => {
  const expected: Record<Winner, string> = {
    NoWinner: "未決着",
    WinnerA: "勢力Aの勝利",
    WinnerB: "勢力Bの勝利",
    Draw: "引き分け",
    TimeUp: "時間切れ",
  }
  for (const winner of WINNERS) {
    it(`winnerPhraseTest: ${winner}`, () => {
      expect(formatWinner(winner)).toContain(expected[winner])
    })
  }
  it("winnerAssertNeverTest: 未知の値は例外", () => {
    expect(() => formatWinner("Bogus" as never)).toThrow()
  })
})

describe("formatEventMessage: CommandSkipped", () => {
  for (const reason of SKIP_REASONS) {
    it(`commandSkippedTest: ${reason} は勢力・部隊・経路・理由を含む`, () => {
      const event: GameEvent = { ...base, kind: "CommandSkipped", player: "A", unitId: "A0", reason, path: [2, 3] }
      const text = formatEventMessage(event)
      expect(text).toContain("予約の失効")
      expect(text).toContain("勢力A")
      expect(text).toContain("A0")
      expect(text).toContain("マス2→3")
      expect(text).toContain(SKIP_PHRASE[reason])
    })
  }

  it("commandSkippedWithStartTest: 枠の要約があれば出発元つきの経路になる", () => {
    const event: GameEvent = { ...base, kind: "CommandSkipped", player: "A", unitId: "A0", reason: "FriendAtDestination", path: [2] }
    const summary = summaryWith({ lastPreSlotUnits: { ...initial.units } })
    expect(formatEventMessage(event, summary)).toContain("マス1→2")
  })
})

describe("formatEventMessage: ConflictResolved", () => {
  const damage = (a: number, b: number): Record<UnitId, number> => ({ A0: a, A1: 0, B0: b, B1: 0 })
  const conflict = (
    conflictType: (typeof CONFLICT_TYPES)[number],
    outcome: (typeof CONFLICT_OUTCOMES)[number],
    extra: Partial<Extract<GameEvent, { kind: "ConflictResolved" }>> = {},
  ): GameEvent => ({
    ...base,
    kind: "ConflictResolved",
    conflictType,
    unitIds: ["A0", "B0"],
    targetTile: 3,
    outcome,
    winnerUnitId: null,
    damageDealt: damage(2, 2),
    blockedByUnitId: null,
    ...extra,
  })

  it("conflictSameDestinationTest: 同着競合の見出しと部隊・マス", () => {
    const text = formatEventMessage(conflict("SameDestination", "BothPushedBack"))
    expect(text).toContain("同着競合")
    expect(text).toContain("A0")
    expect(text).toContain("B0")
    expect(text).toContain("マス3")
  })

  it("conflictHeadOnTest: 正面すれ違いの見出し", () => {
    expect(formatEventMessage(conflict("HeadOn", "BothPushedBack"))).toContain("正面すれ違い")
  })

  it("conflictBothPushedBackTest: 双方押し戻し・通行回数は変わらない・与ダメージ", () => {
    const text = formatEventMessage(conflict("SameDestination", "BothPushedBack"))
    expect(text).toContain("押し戻し")
    expect(text).toContain("通行回数は変わらない")
    expect(text).toContain("A0 2")
    expect(text).toContain("B0 2")
  })

  it("conflictSoleSurvivorEnteredTest: 勝者の進入", () => {
    const text = formatEventMessage(conflict("SameDestination", "SoleSurvivorEntered", { winnerUnitId: "B0", damageDealt: damage(2, 4) }))
    expect(text).toContain("B0のみ生存")
    expect(text).toContain("マス3へ進入")
  })

  it("conflictD11Test: 第三の部隊が残っていれば出発元に残る（D-11）", () => {
    const text = formatEventMessage(
      conflict("SameDestination", "SoleSurvivorBlockedByD11", { winnerUnitId: "A0", blockedByUnitId: "B1" }),
    )
    expect(text).toContain("D-11")
    expect(text).toContain("B1")
    expect(text).toContain("出発元に残る")
    expect(text).toContain("通行回数は変わらない")
  })

  it("conflictMutualKillTest: 相打ち・領有と通行回数は変わらない", () => {
    const text = formatEventMessage(conflict("HeadOn", "MutualKill", { damageDealt: damage(4, 4) }))
    expect(text).toContain("相打ち")
    expect(text).toContain("領有・通行回数は変わらない")
  })

  it("conflictAllCombinationsTest: 2種類×4通りがすべて空でなく互いに異なる", () => {
    const texts = CONFLICT_TYPES.flatMap((type) =>
      CONFLICT_OUTCOMES.map((outcome) =>
        formatEventMessage(conflict(type, outcome, { winnerUnitId: "A0", blockedByUnitId: outcome === "SoleSurvivorBlockedByD11" ? "B1" : null })),
      ),
    )
    expect(texts.every((text) => text.length > 0)).toBe(true)
    expect(new Set(texts).size).toBe(8)
  })

  it("conflictHeadOnSwapTest: 出発と到着の交換は位置の交換と書く", () => {
    const summary = summaryWith({
      lastCommands: {
        A: { type: "Move", unitId: "A0", path: [2] },
        B: { type: "Move", unitId: "B0", path: [1] },
      },
      lastPreSlotUnits: { ...initial.units, A0: { ...initial.units.A0, pos: 1 }, B0: { ...initial.units.B0, pos: 2 } },
    })
    const text = formatEventMessage(conflict("HeadOn", "BothPushedBack", { targetTile: 2 }), summary)
    expect(text).toContain("位置の交換")
    expect(text).toContain("A0（マス1→2）")
    expect(text).toContain("B0（マス2→1）")
  })

  it.each(["BothPushedBack", "MutualKill"] as const)(
    "conflictHeadOnTargetTileUnusedTest: 勝者のない正面すれ違い（%s）の文は targetTile に依存しない（A01-05）",
    (outcome) => {
      const text = (targetTile: number): string => formatEventMessage(conflict("HeadOn", outcome, { targetTile }))
      expect(text(2)).toBe(text(4))
    },
  )

  it("conflictHeadOnSameEdgeTest: 同じ辺の逆向き通行は交換と区別して書く", () => {
    const summary = summaryWith({
      lastCommands: {
        A: { type: "Move", unitId: "A0", path: [2, 3] },
        B: { type: "Move", unitId: "B0", path: [2] },
      },
      lastPreSlotUnits: { ...initial.units, A0: { ...initial.units.A0, pos: 1 }, B0: { ...initial.units.B0, pos: 3 } },
    })
    const text = formatEventMessage(conflict("HeadOn", "BothPushedBack", { targetTile: 2 }), summary)
    expect(text).toContain("同じ辺の逆向き通行")
    expect(text).not.toContain("位置の交換")
  })
})

describe("formatEventMessage: MeleeResolved", () => {
  const melee = (overrides: Partial<Extract<GameEvent, { kind: "MeleeResolved" }>> = {}): GameEvent => ({
    ...base,
    kind: "MeleeResolved",
    attackerId: "A0",
    defenderId: "B0",
    targetTile: 3,
    attackerDamageDealt: 2,
    defenderCounterDamage: 2,
    attackerDied: false,
    defenderDied: false,
    attackerEntered: false,
    isSecondCombatD13: false,
    ...overrides,
  })

  it("meleeSurvivedBothTest: 双方生存は先制・反撃・元のマスに戻る", () => {
    const text = formatEventMessage(melee())
    expect(text).toContain("近接戦闘")
    expect(text).toContain("攻撃側A0")
    expect(text).toContain("防衛側B0")
    expect(text).toContain("マス3")
    expect(text).toContain("先制ダメージ2")
    expect(text).toContain("反撃ダメージ2")
    expect(text).toContain("元のマスに戻る")
  })

  it("meleeDefenderDiedTest: 撃破したら反撃なしで進入", () => {
    const text = formatEventMessage(melee({ defenderDied: true, attackerEntered: true, defenderCounterDamage: 0, attackerDamageDealt: 4 }))
    expect(text).toContain("反撃なし")
    expect(text).toContain("B0が撃破")
    expect(text).toContain("A0がマス3へ進入")
  })

  it("meleeAttackerDiedTest: 反撃で攻撃側が撃破される", () => {
    const text = formatEventMessage(melee({ attackerDied: true, defenderCounterDamage: 4 }))
    expect(text).toContain("A0が撃破")
    expect(text).not.toContain("元のマスに戻る")
  })

  it("meleeD13Test: 第2戦闘は第1戦闘後の残HPで解決した事実を書く", () => {
    const text = formatEventMessage(melee({ isSecondCombatD13: true }))
    expect(text).toContain("第2戦闘")
    expect(text).toContain("D-13")
    expect(text).toContain("残HP")
  })

  it("meleeNoD13Test: 通常の近接に D-13 は出ない", () => {
    expect(formatEventMessage(melee())).not.toContain("D-13")
  })
})

describe("formatEventMessage: 進入・通行・領有・撃破・首都", () => {
  it("moveUncontestedTest: 無競合進入は出発元→経路→到着先", () => {
    const text = formatEventMessage({
      ...base,
      kind: "MoveResolved",
      unitId: "A0",
      owner: "A",
      from: 1,
      path: [2, 3],
      to: 3,
      kindTag: "Uncontested",
    })
    expect(text).toContain("A0")
    expect(text).toContain("マス1→2→3")
    expect(text).toContain("無競合")
  })

  it("moveDependentTest: 敵が空けたマスへの進入", () => {
    const text = formatEventMessage({
      ...base,
      kind: "MoveResolved",
      unitId: "B0",
      owner: "B",
      from: 5,
      path: [4],
      to: 4,
      kindTag: "DependentVacated",
    })
    expect(text).toContain("敵が空けたマスへ進入")
    expect(text).toContain("マス5→4")
  })

  it("moveKindTagCoverageTest: 全 kindTag が文言を持つ", () => {
    const texts = MOVE_KIND_TAGS.map((kindTag) =>
      formatEventMessage({ ...base, kind: "MoveResolved", unitId: "A0", owner: "A", from: 1, path: [2], to: 2, kindTag }),
    )
    expect(new Set(texts).size).toBe(MOVE_KIND_TAGS.length)
  })

  it("trafficTest: 通行回数と起点の部隊", () => {
    const text = formatEventMessage({ ...base, kind: "TrafficIncremented", tileId: 2, newTraffic: 1, causedByUnitId: "A0" })
    expect(text).toContain("通行回数")
    expect(text).toContain("マス2")
    expect(text).toContain("1回")
    expect(text).toContain("A0")
  })

  it("roadBuiltTest: 道路化", () => {
    const text = formatEventMessage({ ...base, kind: "RoadBuilt", tileId: 2, newTraffic: 2 })
    expect(text).toContain("道路")
    expect(text).toContain("マス2")
    expect(text).toContain("2")
  })

  it("tileClaimedNeutralTest: 中立マスは開拓", () => {
    const text = formatEventMessage({ ...base, kind: "TileClaimed", tileId: 3, previousOwner: null, newOwner: "A", captured: false })
    expect(text).toContain("開拓")
    expect(text).toContain("勢力A")
    expect(text).toContain("マス3")
    expect(text).not.toContain("占領")
  })

  it("tileClaimedCapturedTest: 敵領は占領", () => {
    const text = formatEventMessage({ ...base, kind: "TileClaimed", tileId: 4, previousOwner: "B", newOwner: "A", captured: true })
    expect(text).toContain("占領")
    expect(text).toContain("勢力B")
    expect(text).not.toContain("開拓")
  })

  for (const cause of DEFEAT_CAUSES) {
    it(`unitDefeatedTest: ${cause}`, () => {
      const text = formatEventMessage({ ...base, kind: "UnitDefeated", unitId: "B1", owner: "B", atTile: 4, cause })
      expect(text).toContain("撃破")
      expect(text).toContain("B1")
      expect(text).toContain("勢力B")
      expect(text).toContain("マス4")
    })
  }

  it("unitDefeatedCausesDifferTest: 3種の原因が書き分けられる", () => {
    const texts = DEFEAT_CAUSES.map((cause) =>
      formatEventMessage({ ...base, kind: "UnitDefeated", unitId: "B1", owner: "B", atTile: 4, cause }),
    )
    expect(new Set(texts).size).toBe(3)
  })

  it("capitalCapturedTest: 首都陥落", () => {
    const text = formatEventMessage({ ...base, kind: "CapitalCaptured", tileId: 5, capitalOf: "B", capturedBy: "A" })
    expect(text).toContain("首都陥落")
    expect(text).toContain("勢力B")
    expect(text).toContain("マス5")
    expect(text).toContain("勢力A")
  })

  it("slotResolvedTest: 枠の解決完了と件数", () => {
    const summary = summaryWith({ slot: 2, meleeCount: 1, skippedCommands: [{ unitId: "A0", reason: "UnitDead" }] })
    const text = formatEventMessage({ ...base, slot: 2, kind: "SlotResolved", summary })
    expect(text).toContain("枠2の解決完了")
    expect(text).toContain("失効1件")
    expect(text).toContain("近接1回")
  })

  it("turnEndedNextTest: 次のターンへ進む", () => {
    const text = formatEventMessage({ seq: 9, turn: 3, kind: "TurnEnded", nextTurn: 4, timedOut: false })
    expect(text).toContain("ターン3")
    expect(text).toContain("ターン4")
  })

  it("turnEndedTimeUpTest: 最終ターンは時間切れ", () => {
    const text = formatEventMessage({ seq: 9, turn: 10, kind: "TurnEnded", nextTurn: null, timedOut: true })
    expect(text).toContain("ターン10")
    expect(text).toContain("時間切れ")
  })
})

describe("formatEventMessage: GameFinished", () => {
  const finished = (winner: Winner): GameEvent => ({
    ...base,
    kind: "GameFinished",
    winner,
    territoryCounts: { A: 4, B: 2 },
  })

  for (const winner of WINNERS) {
    it(`gameFinishedTest: ${winner} は領土数を表示する`, () => {
      const text = formatEventMessage(finished(winner))
      expect(text).toContain("決着")
      expect(text).toContain("A:4")
      expect(text).toContain("B:2")
      expect(text).toContain(formatWinner(winner))
    })
  }

  it("gameFinishedTimeUpNoWinnerTest: 時間切れは勝敗を出さない（D-12）", () => {
    const text = formatEventMessage(finished("TimeUp"))
    expect(text).toContain("D-12")
    expect(text).not.toContain("の勝利")
  })

  it("gameFinishedDrawTest: 同時陥落は引き分け", () => {
    expect(formatEventMessage(finished("Draw"))).toContain("同時に陥落")
  })
})

describe("formatEventMessage: 網羅", () => {
  const samples: Record<(typeof GAME_EVENT_KINDS)[number], GameEvent> = {
    CommandSkipped: { ...base, kind: "CommandSkipped", player: "A", unitId: "A0", reason: "UnitDead", path: [2] },
    ConflictResolved: {
      ...base,
      kind: "ConflictResolved",
      conflictType: "SameDestination",
      unitIds: ["A0", "B0"],
      targetTile: 3,
      outcome: "MutualKill",
      winnerUnitId: null,
      damageDealt: { A0: 4, A1: 0, B0: 4, B1: 0 },
      blockedByUnitId: null,
    },
    MeleeResolved: {
      ...base,
      kind: "MeleeResolved",
      attackerId: "A0",
      defenderId: "B0",
      targetTile: 3,
      attackerDamageDealt: 2,
      defenderCounterDamage: 2,
      attackerDied: false,
      defenderDied: false,
      attackerEntered: false,
      isSecondCombatD13: false,
    },
    MoveResolved: { ...base, kind: "MoveResolved", unitId: "A0", owner: "A", from: 1, path: [2], to: 2, kindTag: "Uncontested" },
    TrafficIncremented: { ...base, kind: "TrafficIncremented", tileId: 2, newTraffic: 1, causedByUnitId: "A0" },
    RoadBuilt: { ...base, kind: "RoadBuilt", tileId: 2, newTraffic: 2 },
    TileClaimed: { ...base, kind: "TileClaimed", tileId: 3, previousOwner: null, newOwner: "A", captured: false },
    UnitDefeated: { ...base, kind: "UnitDefeated", unitId: "A0", owner: "A", atTile: 3, cause: "Conflict" },
    CapitalCaptured: { ...base, kind: "CapitalCaptured", tileId: 5, capitalOf: "B", capturedBy: "A" },
    SlotResolved: { ...base, kind: "SlotResolved", summary: summaryWith({ slot: 1 }) },
    TurnEnded: { seq: 1, turn: 1, kind: "TurnEnded", nextTurn: 2, timedOut: false },
    GameFinished: { ...base, kind: "GameFinished", winner: "WinnerA", territoryCounts: { A: 3, B: 1 } },
  }

  it("allKindsCoveredTest: 全12種に標本があり、空でない文言になる", () => {
    expect(GAME_EVENT_KINDS).toHaveLength(12)
    for (const kind of GAME_EVENT_KINDS) {
      expect(samples[kind].kind).toBe(kind)
      expect(formatEventMessage(samples[kind]).length).toBeGreaterThan(0)
    }
  })

  it("eventAssertNeverTest: 未知のイベントは例外", () => {
    expect(() => formatEventMessage({ ...base, kind: "Bogus" } as never)).toThrow()
  })

  it("realTurnEventsTest: エンジンが実際に出した全イベントを文言にできる", () => {
    let state = createInitialState("linear7")
    const submitted = submitTurnPlots(state, {
      A: [{ type: "Move", unitId: "A1", path: [3] }, { type: "Move", unitId: "A0", path: [2, 3] }],
      B: [{ type: "Move", unitId: "B1", path: [3] }, { type: "NoCommand" }],
    })
    expect(submitted.ok).toBe(true)
    if (!submitted.ok) return
    state = submitted.state
    const events: GameEvent[] = []
    while (state.phase === "ResolvingSlot") {
      const step = resolveNextSlot(state)
      state = step.state
      events.push(...step.events)
    }
    expect(events.length).toBeGreaterThan(0)
    const summary = events.flatMap((event) => (event.kind === "SlotResolved" ? [event.summary] : []))[0]
    for (const event of events) {
      expect(formatEventMessage(event, summary).length).toBeGreaterThan(0)
    }
  })
})

describe("formatGameStatusSummary", () => {
  it("statusInitialTest: 初期状態はターン1・予約入力・決着なし・領土数", () => {
    const text = formatGameStatusSummary(initial)
    expect(text).toContain("ターン1/10")
    expect(text).toContain("予約入力")
    expect(text).toContain("決着: なし")
    expect(text).toContain("A:2")
    expect(text).toContain("B:2")
  })

  it("statusResolvingTest: 解決中は枠番号を出す", () => {
    const submitted = submitTurnPlots(initial, {
      A: [{ type: "NoCommand" }, { type: "NoCommand" }],
      B: [{ type: "NoCommand" }, { type: "NoCommand" }],
    })
    if (!submitted.ok) throw new Error("提出に失敗")
    expect(formatGameStatusSummary(submitted.state)).toContain("枠1の解決待ち")
    expect(formatGameStatusSummary(resolveNextSlot(submitted.state).state)).toContain("枠2の解決待ち")
  })

  it("statusEndingTurnTest: 全枠が済んだらターン終了待ち", () => {
    const submitted = submitTurnPlots(initial, {
      A: [{ type: "NoCommand" }, { type: "NoCommand" }],
      B: [{ type: "NoCommand" }, { type: "NoCommand" }],
    })
    if (!submitted.ok) throw new Error("提出に失敗")
    const afterSlots = resolveNextSlot(resolveNextSlot(submitted.state).state).state
    expect(formatGameStatusSummary(afterSlots)).toContain("ターン終了待ち")
  })

  it("statusFinishedTest: 決着後は決着と勝敗を出す", () => {
    const finished = { ...initial, status: "Finished", phase: "GameOver", winner: "WinnerA" } as const
    const text = formatGameStatusSummary(finished)
    expect(text).toContain("決着済み")
    expect(text).toContain("勢力Aの勝利")
  })

  it("statusTimeUpTest: 時間切れは勝敗なし", () => {
    const finished = { ...initial, status: "Finished", phase: "GameOver", winner: "TimeUp", turn: 10 } as const
    const text = formatGameStatusSummary(finished)
    expect(text).toContain("時間切れ")
    expect(text).toContain("ターン10/10")
  })
})

describe("formatInputHint（入力補助の案内）", () => {
  const hints: readonly [InputHint, readonly string[]][] = [
    [{ kind: "NotPlotting" }, ["予約入力"]],
    [{ kind: "NoActiveSlot" }, ["枠を選ぶ"]],
    [{ kind: "SelectUnitFirst" }, ["部隊のいるマス"]],
    [{ kind: "NotOwnUnit", unitId: "B0", player: "A" }, ["B0", "勢力A", "自勢力の部隊ではない"]],
    [{ kind: "UnitAlreadyAssigned", unitId: "A1", slot: 1 }, ["A1", "枠1", "1部隊1ターン1コマンド"]],
    [{ kind: "NotAdjacent", tile: 5 }, ["マス5", "隣接していない"]],
    [{ kind: "Impassable", tile: 0 }, ["マス0", "進入できない地形"]],
    [{ kind: "RoundTrip", tile: 2 }, ["マス2", "出発元へ戻る"]],
    [{ kind: "PathFull" }, ["経路は最大"]],
    [{ kind: "NoEmptySlot", player: "B" }, ["勢力B", "空き枠がない"]],
  ]
  for (const [hint, phrases] of hints) {
    it(`inputHintTest: ${hint.kind}`, () => {
      const text = formatInputHint(hint)
      for (const phrase of phrases) expect(text).toContain(phrase)
    })
  }

  it("inputHintUniqueTest: 全種の案内は互いに異なる", () => {
    expect(new Set(hints.map(([hint]) => formatInputHint(hint))).size).toBe(hints.length)
  })

  it("inputHintAssertNeverTest: 未知の案内は例外", () => {
    expect(() => formatInputHint({ kind: "Bogus" } as never)).toThrow()
  })
})

describe("formatSystemMessage（操作の記録）", () => {
  it("systemBoardSelectedTest: 盤面の選択", () => {
    expect(formatSystemMessage({ kind: "BoardSelected", label: "7マスの一列" })).toContain("7マスの一列")
  })

  it("systemGameRestartedTest: 最初からやり直し", () => {
    const text = formatSystemMessage({ kind: "GameRestarted", label: "2×4 ヘクス6近傍" })
    expect(text).toContain("最初からやり直し")
    expect(text).toContain("2×4 ヘクス6近傍")
  })

  it("systemPlotsConfirmedTest: 予約の確定", () => {
    expect(formatSystemMessage({ kind: "PlotsConfirmed" })).toContain("予約を確定")
  })

  it("systemAssertNeverTest: 未知の記録は例外", () => {
    expect(() => formatSystemMessage({ kind: "Bogus" } as never)).toThrow()
  })
})

// 型の確認: PlayerPlotRejection をそのまま渡せる。
const _typeCheck: PlayerPlotRejection = { player: "A", reason: "GameFinished" }
void _typeCheck
