// 盤の側の偏りの修正（同点崩しの塩・徴兵の出現マスの明示）。
// 点対称の島（astral_sanctuary・spore_veins）で、heuristic ミラーの勝率が「盤のどちら側から始めたか」で大きく変わっていた。
// 原因は (1) 徴兵の出現マスをエンジンの既定順（首都 → タイル番号の昇順）に任せていたこと、(2) AI の同点崩しがタイル番号の昇順だったこと。
// AI を動かす側が対局・勢力ごとの塩（aiTieBreakSaltOf）を渡すと、同点のマスは塩で並べ、徴兵は出現マスを明示する。塩なしは従来どおり。
// 画面（島の対局）は常に塩を渡し、SIM は playSimMatch の heuristicTieBreakSalt: true のときだけ渡す（既定は従来の棋譜と完全一致）。
import { describe, expect, it } from "vitest"
import {
  AI_PROFILES,
  aiTieBreakSaltOf,
  buildAiDecisionContext,
  createInitialState,
  createInitialStateFromIsland,
  decideAiCommand,
  rankAiCandidates,
  simulateAiMatch,
} from "../../src/core/engine.ts"
import { createRuleConfig } from "../../src/core/ruleset.ts"
import { sealScenario } from "../../src/core/islands/classic-mediterranean.ts"
import { getCoreIslandManifest } from "../../src/core/islands/index.ts"
import type { CoreIslandManifest } from "../../src/core/extension-types.ts"
import { playSimMatch } from "../../src/sim/policies.ts"
import { BALANCE_SWEEP_VARIANTS } from "../../src/sim/sweep.ts"

/** 首都・初期部隊・初期領土を A と B で入れ替える（手番の順と席の名前はそのまま）。 */
function swapStarts(manifest: CoreIslandManifest): CoreIslandManifest {
  const { revision: _r, ...sc } = manifest.scenario
  const u = sc.initialUnits
  const swapped = {
    ...sc,
    id: `${sc.id}__startswap`,
    capitals: { A: sc.capitals.B, B: sc.capitals.A },
    initialUnits: { A0: u.B0, A1: u.B1, B0: u.A0, B1: u.A1 },
    initialOwners: sc.initialOwners === undefined ? undefined : { A: sc.initialOwners.B ?? [], B: sc.initialOwners.A ?? [] },
  }
  return Object.freeze({ ...manifest, scenario: sealScenario(swapped as typeof sc) })
}

function mirrorWinsA(manifest: CoreIslandManifest, seedBase: number, n: number): number {
  const civ = Object.keys(manifest.ruleset.civilizations)[0]
  const variant = BALANCE_SWEEP_VARIANTS[0]
  let wins = 0
  for (let i = 0; i < n; i++) {
    const r = playSimMatch({
      island: { manifest, civA: civ, civB: civ },
      variant,
      seed: seedBase + i,
      policyA: "heuristic",
      policyB: "heuristic",
      profileA: "balanced",
      profileB: "balanced",
      heuristicTieBreakSalt: true,
    })
    if (r.winner === "WinnerA") wins++
  }
  return wins
}

describe("同点崩しの塩（aiTieBreakSaltOf・AiDecisionContext.tieBreakSalt）", () => {
  it("塩は対局の元シードと勢力だけで決まり、A と B で違う", () => {
    expect(aiTieBreakSaltOf(12345, "A")).toBe(aiTieBreakSaltOf(12345, "A"))
    expect(aiTieBreakSaltOf(12345, "A")).not.toBe(aiTieBreakSaltOf(12345, "B"))
    expect(aiTieBreakSaltOf(12345, "A")).not.toBe(aiTieBreakSaltOf(12346, "A"))
    for (const seed of [0, 1, 0xffffffff, 300000]) {
      const s = aiTieBreakSaltOf(seed, "A")
      expect(Number.isInteger(s) && s >= 0 && s <= 0xffffffff).toBe(true)
    }
  })

  it("塩を渡さなければ AI 入力に tieBreakSalt を含めない（非公開情報の非干渉テストと従来の判断を保つ）", () => {
    const s = createInitialState("grid7x7_hex", createRuleConfig({ rngSeed: 7 }))
    expect("tieBreakSalt" in buildAiDecisionContext(s, "A")).toBe(false)
    expect(buildAiDecisionContext(s, "A", [], 99).tieBreakSalt).toBe(99)
  })

  it("塩ありでも候補はスコア降順・同値なら種別順の全順序で、先頭が decideAiCommand の手", () => {
    const KIND_ORDER = ["UnlockTech", "MeleeAttack", "RangedAttack", "StepMove", "BuildFacility", "Recruit", "AdditionalResearch", "EndPlayerTurn"]
    const manifest = getCoreIslandManifest("spore_veins")
    const s = createInitialStateFromIsland(manifest, { civA: "spore_none", civB: "spore_none", rngSeed: 5 })
    for (const salt of [0, 1, 0xdeadbeef]) {
      const ctx = buildAiDecisionContext(s, s.activePlayer, [], salt)
      for (const profile of AI_PROFILES) {
        const ranked = rankAiCandidates(ctx, profile)
        expect(ranked[0]).toEqual(decideAiCommand(ctx, profile))
        const keys = ranked.map((d) => JSON.stringify(d.command))
        expect(new Set(keys).size).toBe(keys.length)
        for (let i = 1; i < ranked.length; i++) {
          expect(ranked[i - 1].score).toBeGreaterThanOrEqual(ranked[i].score)
          if (ranked[i - 1].score === ranked[i].score) {
            expect(KIND_ORDER.indexOf(ranked[i - 1].command.kind)).toBeLessThanOrEqual(KIND_ORDER.indexOf(ranked[i].command.kind))
          }
        }
      }
    }
  })

  it("塩ありの対局は同じ塩なら同じ手順になり、徴兵は出現マスを明示してエンジンに拒否されない", () => {
    const manifest = getCoreIslandManifest("astral_sanctuary")
    const civ = Object.keys(manifest.ruleset.civilizations)[0]
    for (const seed of [300000, 300001, 300002]) {
      const options = {
        island: { manifest, civA: civ, civB: civ, rngSeed: seed },
        tieBreakSalts: { A: aiTieBreakSaltOf(seed, "A"), B: aiTieBreakSaltOf(seed, "B") },
      }
      const r1 = simulateAiMatch(options)
      const r2 = simulateAiMatch(options)
      expect(r1.finished).toBe(true)
      expect(r2.decisions.map((d) => d.command)).toEqual(r1.decisions.map((d) => d.command))
      // 未探索マスの地形による拒否（選び直し）以外の拒否はない。徴兵の出現マスの拒否（InvalidRecruitTile）も起きない。
      expect(r1.rejections.filter((x) => x.reason !== "ImpassableTerrain")).toEqual([])
      expect(r1.fallbacks).toBe(0)
      const recruits = r1.decisions.map((d) => d.command).filter((c) => c.kind === "Recruit")
      expect(recruits.length).toBeGreaterThan(0)
      expect(recruits.some((c) => c.kind === "Recruit" && c.targetTile !== undefined)).toBe(true)
    }
  })

  it("塩なしの対局は従来どおり徴兵の出現マスを指定しない", () => {
    const manifest = getCoreIslandManifest("astral_sanctuary")
    const civ = Object.keys(manifest.ruleset.civilizations)[0]
    const r = simulateAiMatch({ island: { manifest, civA: civ, civB: civ, rngSeed: 300000 } })
    const recruits = r.decisions.map((d) => d.command).filter((c) => c.kind === "Recruit")
    expect(recruits.length).toBeGreaterThan(0)
    expect(recruits.every((c) => c.kind === "Recruit" && c.targetTile === undefined)).toBe(true)
  })
})

describe("点対称の島で、開始位置を入れ替えても A 席の勝率が大きく変わらない（heuristic ミラー、heuristicTieBreakSalt、seed 300000〜300099）", () => {
  // 修正前（3d01447）は A 勝数が astral 17 → 3、spore 76 → 41 と、首都 2 側から始めるかどうかで大きく変わっていた。
  // 決定的なので閾値は回帰の目印（修正後は astral 21 / 29、spore 43 / 39）。
  for (const [islandId, limit] of [["astral_sanctuary", 12], ["spore_veins", 15]] as const) {
    it(`${islandId}: 通常と入れ替えの A 勝数の差が ${limit} 以下（N=100）`, () => {
      const manifest = getCoreIslandManifest(islandId)
      expect(manifest.scenario.capitals).toEqual({ A: 2, B: 33 })
      const normal = mirrorWinsA(manifest, 300000, 100)
      const swapped = mirrorWinsA(swapStarts(manifest), 300000, 100)
      expect(Math.abs(normal - swapped)).toBeLessThanOrEqual(limit)
    })
  }
})
