// Issue #19: メタ進化スクリプトの純粋部分（ビルド列挙・進化更新・判定）。対局（ISMCTS）はここでは回さない。
import { describe, expect, it } from "vitest"
import {
  buildMatrix,
  classifyMeta,
  enumerateBuilds,
  evolveStep,
  runEvolution,
} from "../../scripts/balance-research/meta-evolution.ts"
import { CIV_ABILITY_IDS } from "../../src/core/civ-abilities.ts"

const RPS = [
  [0.5, 0, 1],
  [1, 0.5, 0],
  [0, 1, 0.5],
]
const DOMINANT = [
  [0.5, 0.9, 0.9],
  [0.1, 0.5, 0.6],
  [0.1, 0.4, 0.5],
]

describe("Issue #19 メタ進化", () => {
  it("全10ビルド（C(5,3)）を重複なし・各3能力で列挙する", () => {
    const builds = enumerateBuilds()
    expect(builds).toHaveLength(10)
    expect(new Set(builds.map((b) => b.id)).size).toBe(10)
    expect(new Set(builds.map((b) => [...b.abilities].sort().join(","))).size).toBe(10)
    for (const b of builds) {
      expect(b.abilities).toHaveLength(3)
      expect(new Set(b.abilities).size).toBe(3)
      for (const a of b.abilities) expect(CIV_ABILITY_IDS).toContain(a)
      expect(b.id).toHaveLength(3)
    }
    expect(builds[0]?.id).toBe("PFG")
    expect(builds[9]?.id).toBe("GAL")
  })

  it("相性表は対角 0.5・M[j][i] = 1 − M[i][j]", () => {
    const m = buildMatrix(3, [
      { row: 0, col: 1, seed: 1, rowSeat: "A", winner: "WinnerA", victoryReason: "ScienceVictory", turns: 9, score: 1 },
      { row: 0, col: 1, seed: 1, rowSeat: "B", winner: "Draw", victoryReason: "VpVictory", turns: 10, score: 0.5 },
      { row: 1, col: 2, seed: 1, rowSeat: "A", winner: "WinnerB", victoryReason: "CapitalFall", turns: 6, score: 0 },
    ])
    expect(m[0]?.[1]).toBe(0.75)
    expect(m[1]?.[0]).toBe(0.25)
    expect(m[1]?.[2]).toBe(0)
    expect(m[2]?.[1]).toBe(1)
    for (let i = 0; i < 3; i++) expect(m[i]?.[i]).toBe(0.5)
  })

  it("進化更新は同じ入力で完全に同じ結果を返し、占有率の合計は常に 1", () => {
    const n = 10
    const matrix = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 0.5 : ((i * 7 + j * 3) % 10) / 10)))
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) (matrix[j] as number[])[i] = 1 - ((matrix[i] as number[])[j] as number)
    for (const draws of [0, 20]) {
      const a = runEvolution(matrix, { draws, seed: 20470000 })
      const b = runEvolution(matrix, { draws, seed: 20470000 })
      expect(a).toEqual(b)
      expect(a.shares).toHaveLength(16)
      for (const s of a.shares) {
        expect(s.reduce((x, y) => x + y, 0)).toBeCloseTo(1, 12)
        for (const x of s) expect(x).toBeGreaterThanOrEqual(0)
      }
    }
    const step1 = evolveStep(matrix, [new Array(n).fill(0.1)], { eta: 4, window: 3, draws: 5, rngState: 7 })
    const step2 = evolveStep(matrix, [new Array(n).fill(0.1)], { eta: 4, window: 3, draws: 5, rngState: 7 })
    expect(step1).toEqual(step2)
    // 抽選ありはシードで結果が変わる（シードが効いている）
    expect(runEvolution(matrix, { draws: 20, seed: 1 }).shares).not.toEqual(runEvolution(matrix, { draws: 20, seed: 2 }).shares)
  })

  it("3すくみ（ジャンケン）の相性は「回り続ける」と判定する", () => {
    const r = runEvolution(RPS, { initial: [0.5, 0.3, 0.2] })
    const m = classifyMeta(r.shares)
    expect(m.verdict).toBe("cycle")
    expect(m.leaderChanges).toBeGreaterThanOrEqual(2)
    expect(m.lateLeaderChanges).toBeGreaterThan(0)
    expect(new Set(m.leaders).size).toBe(3)
  })

  it("一強の相性は「一つに固まる」と判定する", () => {
    const r = runEvolution(DOMINANT)
    const m = classifyMeta(r.shares)
    expect(m.verdict).toBe("converge")
    expect(m.finalTop1).toBeGreaterThanOrEqual(0.5)
    expect(m.leaders.every((l) => l === 0)).toBe(true)
  })

  it("全組 0.5（差なし）は固まりも回りもしない", () => {
    const flat = Array.from({ length: 4 }, () => new Array(4).fill(0.5))
    const m = classifyMeta(runEvolution(flat).shares)
    expect(m.verdict).toBe("coexist")
    expect(m.leaderChanges).toBe(0)
  })
})
