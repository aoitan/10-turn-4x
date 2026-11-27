// 解決ログの見出しとキー操作ガイドの文言の単体テスト（V3-T04）。
import { describe, expect, it } from "vitest"
import { KEY_GUIDE, formatLogLabel, formatPlayerTurnLabel } from "../../src/web/messages.ts"

describe("ログと手番の見出し", () => {
  it("logLabelTest: ターンと手番の勢力", () => {
    expect(formatLogLabel(3, "B")).toBe("ターン3 勢力B")
    expect(formatLogLabel(3, null)).toBe("ターン3")
  })

  it("playerTurnLabelTest: 手番の見出し", () => {
    expect(formatPlayerTurnLabel(2, "A")).toBe("ターン2 勢力Aの手番")
  })

  it("keyGuideTest: 矢印・WASD・QEZC・Enter/Space・Esc を案内する", () => {
    const text = KEY_GUIDE.map((row) => `${row.keys} ${row.action}`).join("\n")
    for (const key of ["矢印", "WASD", "QEZC", "Enter", "Space", "Esc"]) expect(text).toContain(key)
  })
})
