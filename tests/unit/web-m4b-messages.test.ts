// M4b-T04: 文言（技術・長距離・追加研究・科学勝利・VP 技術）と用語集の網羅テスト（TDD: 先に書く）。
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { GAME_EVENT_KINDS } from "../../src/core/events.ts"
import type { GameEvent } from "../../src/core/events.ts"
import { COMMAND_REJECTION_REASONS, TECH_IDS } from "../../src/core/types.ts"
import { formatEventMessage, formatRejectionReason, formatTechName, formatVpBreakdown, formatVpBreakdownFull } from "../../src/web/messages.ts"

const base = { seq: 0, turn: 3 }
const ranged = (patch: Record<string, unknown> = {}): GameEvent =>
  ({
    ...base, kind: "RangedCombatResolved", attackerId: "A1", defenderId: "B1", fromTile: 16, targetTile: 14,
    attackerDamageDealt: 2, defenderCounterDamage: 0, attackerDied: false, defenderDied: false,
    hillBonus: 0, forestReduction: 0, defenseReduction: 0, attackerForestReduction: 0, attackerDefenseReduction: 0, ...patch,
  }) as GameEvent
const vp = (patch: Record<string, number> = {}) => ({ connectedTiles: 8, enclaveTiles: 0, treasury: 4, defeatedEnemies: 0, facilities: 0, science: 0, ruinsExplored: 0, techs: 0, total: 12, ...patch })

describe("M4b の文言（M4b-T04）", () => {
  it("techNameTest: 4技術の日本語名", () => {
    expect(TECH_IDS.map(formatTechName)).toEqual(["戦闘", "航海", "内政", "中世"])
    expect(() => formatTechName("Bogus" as never)).toThrow()
  })

  it("rangedEventTest: 射撃元・標的・先制・補正・反撃・撃破・進入なしを事実で書く", () => {
    const plain = formatEventMessage(ranged())
    for (const w of ["長距離攻撃", "A1", "マス16", "マス14", "B1", "先制ダメージ2", "反撃なし", "双方生存", "進入なし"]) expect(plain, w).toContain(w)
    const mod = formatEventMessage(ranged({ hillBonus: 1, forestReduction: 1, defenseReduction: 1, defenderCounterDamage: 2, attackerForestReduction: 1 }))
    for (const w of ["丘+1", "森-1", "防衛施設-1", "長距離反撃ダメージ2"]) expect(mod, w).toContain(w)
    expect(formatEventMessage(ranged({ defenderDied: true, defenderCounterDamage: 0 }))).toContain("B1が撃破された")
    expect(formatEventMessage(ranged({ attackerDied: true, defenderCounterDamage: 2 }))).toContain("A1が撃破された")
  })

  it("techEventsTest: 取得・伝播・追加研究の文言", () => {
    const unlocked = formatEventMessage({ ...base, kind: "TechUnlocked", player: "A", tech: "Combat", cost: 6, newScience: 2, capitalDefenseGranted: true })
    for (const w of ["技術取得", "勢力A", "戦闘", "費用6", "科学2", "首都に防衛施設を自動付与"]) expect(unlocked, w).toContain(w)
    const plainUnlock = formatEventMessage({ ...base, kind: "TechUnlocked", player: "A", tech: "Medieval", cost: 10, newScience: 0, capitalDefenseGranted: false })
    expect(plainUnlock).toContain("中世")
    expect(plainUnlock).not.toContain("防衛施設")
    const spread = formatEventMessage({ ...base, kind: "TechSpread", player: "B", tech: "Navigation", firstUnlockedTurn: 3, capitalDefenseGranted: true })
    for (const w of ["技術伝播", "勢力B", "航海", "ターン3", "首都に防衛施設を自動付与"]) expect(spread, w).toContain(w)
    const research = (patch: Record<string, unknown>) =>
      formatEventMessage({ ...base, kind: "AdditionalResearchCompleted", player: "A", cost: 4, scienceGained: 4, isFumble: false, newTreasury: 2, newScience: 4, ...patch } as GameEvent)
    for (const w of ["追加研究", "勢力A", "費用4", "科学+4", "所持資金2", "科学4"]) expect(research({}), w).toContain(w)
    expect(research({}) ).not.toContain("失敗")
    expect(research({ isFumble: true, scienceGained: 2 })).toContain("失敗（半減）")
  })

  it("defeatCausesTest: 撃破原因の4種は互いに異なる文言", () => {
    const causes = ["MeleeFirstStrike", "MeleeCounter", "RangedFirstStrike", "RangedCounter"] as const
    const texts = causes.map((cause) => formatEventMessage({ ...base, kind: "UnitDefeated", unitId: "B1", owner: "B", atTile: 14, cause } as GameEvent))
    expect(new Set(texts).size).toBe(4)
    expect(texts[2]).toContain("長距離先制")
    expect(texts[3]).toContain("防衛施設の長距離反撃")
  })

  it("scienceVictoryTest: 科学勝利と技術VPを含む内訳", () => {
    const text = formatEventMessage({
      ...base, kind: "GameEnded", winner: "WinnerA", victoryReason: "ScienceVictory",
      territoryCounts: { A: 4, B: 3 }, connectedCounts: { A: 4, B: 3 }, treasury: { A: 5, B: 2 },
      vpBreakdown: { A: vp({ techs: 15, total: 27 }), B: vp({ total: 12 }) },
    } as GameEvent)
    expect(text).toContain("勢力Aの勝利（科学勝利）")
    expect(text).toContain("技術15")
    expect(text).not.toContain("決め手")
  })

  it("vpTechTest: 技術VPは非ゼロのときだけ短い表記に追記し、全項目表記は8項目", () => {
    expect(formatVpBreakdown(vp())).not.toContain("技術")
    expect(formatVpBreakdown(vp({ techs: 10, total: 22 }))).toBe("VP合計22（接続8・飛地0・資金4・撃破0・技術10）")
    expect(formatVpBreakdownFull(vp({ techs: 10, total: 22 }))).toBe("VP合計22（接続8・飛地0・資金4・撃破0・施設0・科学0・遺跡0・技術10）")
  })
})

describe("用語集の M4b 網羅（M4b-T04）", () => {
  const glossary = readFileSync(new URL("../../docs/glossary.md", import.meta.url), "utf8")

  it("glossaryM4bTermsTest: M4b の用語と記号が用語集にある", () => {
    for (const word of [
      "技術", "戦闘", "航海", "内政", "中世", "行動枠", "伝播", "追加研究", "ファンブル", "長距離攻撃", "長距離反撃",
      "科学勝利", "技術VP", "射(n)", "ScienceVictory", "unlockTech", "additionalResearch", "解禁技術", "予測長距離ダメージ",
    ]) expect(glossary, word).toContain(word)
  })

  it("glossaryAllReasonsEventsTest: 拒否理由29種（文言つき）とイベント21種が用語集にある", () => {
    expect(COMMAND_REJECTION_REASONS).toHaveLength(29)
    expect(GAME_EVENT_KINDS).toHaveLength(21)
    for (const r of COMMAND_REJECTION_REASONS) {
      expect(glossary, r).toContain(`\`${r}\``)
      expect(glossary, r).toContain(formatRejectionReason(r))
    }
    for (const kind of GAME_EVENT_KINDS) expect(glossary, kind).toContain(`\`${kind}\``)
  })

  it("glossaryNoStaleM4bTest: M4b を未実装とする旧記述が残っていない", () => {
    expect(glossary).not.toContain("M4b 以降（未実装）")
  })
})
