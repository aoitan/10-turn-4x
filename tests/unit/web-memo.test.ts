// 作業後メモ枠（§3.3 完成条件5）の Markdown まとめの単体テスト（T04）。
import { describe, expect, it } from "vitest"
import { EMPTY_MEMO, MEMO_FIELDS, formatMemoMarkdown } from "../../src/web/messages.ts"
import type { WorkMemo } from "../../src/web/messages.ts"

describe("formatMemoMarkdown（作業後メモ）", () => {
  const filled: WorkMemo = {
    made: "ルール確認版の盤面",
    pain: "同着競合の文言で迷った",
    tried: "事実だけを短く書く",
    result: "次回は色覚の確認をする",
  }

  it("memoFieldsTest: 欄は4つ（作ったもの／ペインと具体的な場面／試した改善／結果または次回確認すること）", () => {
    expect(MEMO_FIELDS.map((field) => field.key)).toEqual(["made", "pain", "tried", "result"])
    expect(MEMO_FIELDS.map((field) => field.label)).toEqual([
      "作ったもの",
      "ペインと具体的な場面",
      "試した改善",
      "結果または次回確認すること",
    ])
  })

  it("memoMarkdownTest: 見出しと入力内容が Markdown で並ぶ", () => {
    const markdown = formatMemoMarkdown(filled)
    expect(markdown).toBe(
      [
        "## 作業後メモ",
        "",
        "### 作ったもの",
        "ルール確認版の盤面",
        "",
        "### ペインと具体的な場面",
        "同着競合の文言で迷った",
        "",
        "### 試した改善",
        "事実だけを短く書く",
        "",
        "### 結果または次回確認すること",
        "次回は色覚の確認をする",
        "",
      ].join("\n"),
    )
  })

  it("memoEmptyTest: 未記入の欄は（未記入）と書く", () => {
    const markdown = formatMemoMarkdown(EMPTY_MEMO)
    expect(markdown.match(/（未記入）/g)).toHaveLength(4)
    expect(formatMemoMarkdown({ ...filled, pain: "  \n " })).toContain("### ペインと具体的な場面\n（未記入）")
  })

  it("memoTrimTest: 前後の空白と改行は除き、途中の改行は保つ", () => {
    const markdown = formatMemoMarkdown({ ...filled, made: "\n 1行目\n2行目 \n\n" })
    expect(markdown).toContain("### 作ったもの\n1行目\n2行目\n")
  })

  it("memoPureTest: 元のメモは書き換えない", () => {
    const memo = { ...filled }
    formatMemoMarkdown(memo)
    expect(memo).toEqual(filled)
  })
})
