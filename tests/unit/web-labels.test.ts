// 予約パネルと解決ログの見出しの文言の単体テスト（T04）。
import { describe, expect, it } from "vitest"
import { formatLogLabel, formatSlotCommand, formatSlotLabel } from "../../src/web/messages.ts"

describe("formatSlotCommand（予約パネルの1枠の表示）", () => {
  it("slotCommandWaitTest: 待機", () => {
    expect(formatSlotCommand({ type: "NoCommand" })).toBe("待機")
  })

  it("slotCommandMoveTest: 出発元がわかれば、出発元からの経路を書く", () => {
    expect(formatSlotCommand({ type: "Move", unitId: "A1", path: [3, 4] }, 2)).toBe("A1: マス2→3→4")
  })

  it("slotCommandMoveNoStartTest: 出発元がわからなければ、経路だけを書く", () => {
    expect(formatSlotCommand({ type: "Move", unitId: "B0", path: [4] })).toBe("B0: 経路 マス4")
  })

  it("slotCommandEmptyPathTest: 経路が空のとき、経路なしと書く", () => {
    expect(formatSlotCommand({ type: "Move", unitId: "A0", path: [] }, 1)).toBe("A0: マス1")
  })

  it("slotCommandAssertNeverTest: 未知の予約は例外", () => {
    expect(() => formatSlotCommand({ type: "Bogus" } as never)).toThrow()
  })
})

describe("formatSlotLabel / formatLogLabel", () => {
  it("slotLabelTest: 勢力と枠番号", () => {
    expect(formatSlotLabel("A", 1)).toBe("勢力A 枠1")
    expect(formatSlotLabel("B", 2)).toBe("勢力B 枠2")
  })

  it("logLabelSlotTest: 枠に属する記録は、ターンと枠を書く", () => {
    expect(formatLogLabel(3, 2)).toBe("ターン3 枠2")
  })

  it("logLabelTurnOnlyTest: 枠に属さない記録は、ターンだけ書く", () => {
    expect(formatLogLabel(3, null)).toBe("ターン3")
  })
})
