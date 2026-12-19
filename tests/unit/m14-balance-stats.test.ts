// M14-A2: 島バランス検証の集計・判定（scripts/balance-research/lib/m14-balance-stats.ts）の単体テスト。
//   Minor 1: 強制終了局は通常集計（n・S・A席スコア・CI・決着内訳・平均T）に混入せず、forcedCloseCount で FAIL になる。
//            セル1 は5分類の明示合算と分類外理由の検出で FAIL になる。
//   Major 1: ミラーセルの x=A / x=B 席交換カウントと、A席スコア 45〜55%・A席 95%CI ⊂ [35%, 65%] のゲート。
import { describe, expect, it } from "vitest"
import {
  OFFICIAL_OUTCOMES,
  checksFor,
  countDerivedSeedCollisions,
  deriveSearchSeed,
  findRangeOverlap,
  meanCi,
  stats,
} from "../../scripts/balance-research/lib/m14-balance-stats.ts"
import type { CellDef, Check } from "../../scripts/balance-research/lib/m14-balance-stats.ts"
import type { IslandGame, MechanismCounts } from "../../scripts/balance-research/lib/m14-island-worker.ts"

const NO_MECH: MechanismCounts = {
  winnerBridgeSteps: 0,
  winnerBridgeConnected: false,
  bridgeStepsTotal: 0,
  captureHealEvents: 0,
  terrainRegenEvents: 0,
  winnerCaptureHeal: 0,
  winnerTerrainRegen: 0,
  emblemsGranted: 0,
  emblemFallbacks: 0,
  maxEmblems: 0,
  winnerEmblems: 0,
}

const FULL = "full_info_ignores_fog" as const

/** 1 局の記録（x 側の席と A/B 勝敗から xScore を導く）。 */
function game(seed: number, xSeat: "A" | "B", winner: "A" | "B" | "Draw", reason: string, turns: number, forced = false): IslandGame {
  return {
    seed,
    xSeat,
    winner,
    xScore: winner === "Draw" ? 0.5 : winner === xSeat ? 1 : 0,
    reason,
    turns,
    forced,
    infoRegimeA: FULL,
    infoRegimeB: FULL,
    fogEnabled: true,
    mech: NO_MECH,
  }
}

const cellDef = (cell: number, n: number): CellDef => ({
  cell,
  key: `cell${cell}`,
  label: `セル${cell}`,
  x: { policy: "mcts-fullinfo", civ: "ferro_none" },
  y: { policy: "mcts-fullinfo", civ: "ferro_none" },
  paired: true,
  n,
  expectedInfoRegime: { x: FULL, y: FULL },
})

const REASONS = ["CapitalFall", "ScienceVictory", "EconomicVictory"] as const

/**
 * 均衡したミラーセル（seedCount seed × 2 席）。各 seed で x=A / x=B の 2 局を作り、勝者は A/B を交互、理由は即時3種を巡回、
 * ターンは 7〜8。A席スコアはちょうど 50%、5分類のみ。
 */
function balancedMirror(seedCount: number, start = 1000): IslandGame[] {
  const out: IslandGame[] = []
  for (let i = 0; i < seedCount; i++) {
    for (const xSeat of ["A", "B"] as const) {
      const k = out.length
      out.push(game(start + i, xSeat, k % 2 === 0 ? "A" : "B", REASONS[Math.floor(k / 2) % 3], 7 + (k % 2)))
    }
  }
  return out
}

const byName = (checks: readonly Check[], prefix: string): Check => {
  const c = checks.find((ch) => ch.name.startsWith(prefix))
  if (c === undefined) throw new Error(`検査が見つからない: ${prefix}`)
  return c
}
const allPass = (checks: readonly Check[]): boolean => checks.every((c) => c.pass)

describe("M14-A2 Minor 1: 強制終了局の集計分離", () => {
  it("基準: 均衡したミラーセル1（100 seed × 2 席）は全検査 PASS", () => {
    const games = balancedMirror(100)
    const st = stats(games)
    expect(st.n).toBe(200)
    expect(st.seatAScore).toBe(0.5)
    expect(st.forcedCloseCount).toBe(0)
    const checks = checksFor("ferro_cogs", cellDef(1, 200), st, games)
    expect(checks.filter((c) => !c.pass)).toEqual([])
  })

  it("forced: true の局は n・S・A席スコア・CI・決着内訳・平均T に一切混入せず、forcedCloseCount > 0 でチェックが FAIL", () => {
    const regular = balancedMirror(100)
    // 強制終了局: 極端な値（x 全勝・A 全勝・30T・分類外理由）にして、混入すれば必ず統計が動くようにする。
    const forced = [game(5000, "A", "A", "TurnLimitForced", 30, true), game(5000, "B", "B", "TurnLimitForced", 30, true)]
    const base = stats(regular)
    const mixed = stats([...regular, ...forced])
    for (const key of ["n", "s", "sd", "ciLo", "ciHi", "seatAScore", "seatASd", "seatACiLo", "seatACiHi", "winsX", "winsY", "winsA", "winsB", "draws", "meanTurns"] as const) {
      expect(mixed[key], key).toBe(base[key])
    }
    expect(mixed.reasons).toEqual(base.reasons)
    expect(mixed.meanTurnsByReason).toEqual(base.meanTurnsByReason)
    expect(mixed.forcedCloseCount).toBe(2)
    // 全実行局（強制終了を含む）から数える項目
    expect(mixed.totalGames).toBe(202)
    expect(mixed.xSeatCounts).toEqual({ A: 101, B: 101 })
    expect(mixed.seeds.max).toBe(5000)
    const checks = checksFor("ferro_cogs", cellDef(1, 200), mixed, [...regular, ...forced])
    expect(byName(checks, "forcedCloseCount").pass).toBe(false)
    expect(byName(checks, "席交換").pass).toBe(false) // 全実行局 202 ≠ def.n
    expect(allPass(checks)).toBe(false)
  })

  it("強制終了局が n を def.n 未満にすると通常決着 N の検査も FAIL（全局強制終了でも NaN を出さない）", () => {
    const regular = balancedMirror(99)
    const forced = [game(6000, "A", "A", "CapitalFall", 3, true), game(6000, "B", "B", "CapitalFall", 3, true)]
    const st = stats([...regular, ...forced])
    expect(st.n).toBe(198)
    const checks = checksFor("ferro_cogs", cellDef(1, 200), st, [...regular, ...forced])
    expect(byName(checks, "通常決着 N").pass).toBe(false)
    expect(byName(checks, "席交換").pass).toBe(true) // 全実行局は 100/100
    const onlyForced = stats(forced)
    for (const v of [onlyForced.s, onlyForced.sd, onlyForced.ciLo, onlyForced.ciHi, onlyForced.seatAScore, onlyForced.seatACiLo, onlyForced.seatACiHi, onlyForced.meanTurns]) {
      expect(Number.isNaN(v)).toBe(false)
    }
    expect(onlyForced.n).toBe(0)
    expect(allPass(checksFor("ferro_cogs", cellDef(1, 2), onlyForced, forced))).toBe(false)
  })

  it("5分類外の決着理由が含まれるとセル1の5分類合算・分類チェックが FAIL", () => {
    const games = balancedMirror(100)
    games[0] = { ...games[0], reason: "MysteryVictory" }
    const st = stats(games)
    expect(st.n).toBe(200)
    expect(st.reasons.MysteryVictory).toBe(1)
    const checks = checksFor("ferro_cogs", cellDef(1, 200), st, games)
    const total = byName(checks, "5分類")
    expect(total.pass).toBe(false)
    expect(total.value).toBe("199/200")
    expect(byName(checks, "決着理由が5分類のみ").pass).toBe(false)
    expect(allPass(checks)).toBe(false)
  })

  it("5分類（VpVictory・Draw を含む）だけなら合算 === N で PASS し、勝者 Draw・理由 Draw の局を Draw に数える", () => {
    const games = balancedMirror(100)
    games[0] = { ...games[0], reason: "VpVictory" }
    games[1] = { ...games[1], winner: "Draw", xScore: 0.5, reason: "Draw" }
    const st = stats(games)
    expect(Object.keys(st.reasons).every((r) => (OFFICIAL_OUTCOMES as readonly string[]).includes(r))).toBe(true)
    expect(st.reasons.Draw).toBe(1)
    const checks = checksFor("ferro_cogs", cellDef(1, 200), st, games)
    expect(byName(checks, "5分類").pass).toBe(true)
    expect(byName(checks, "決着理由が5分類のみ").pass).toBe(true)
  })
})

describe("M14-A2 再監査: Draw の勝者・理由の整合（正規化前検査）", () => {
  const cases: [string, Partial<IslandGame>, string][] = [
    ["勝者 Draw・理由 None", { winner: "Draw", xScore: 0.5, reason: "None" }, "InvalidDraw(None)"],
    ["勝者 Draw・理由 VpVictory", { winner: "Draw", xScore: 0.5, reason: "VpVictory" }, "InvalidDraw(VpVictory)"],
    ["勝者 A・理由 Draw", { winner: "A", reason: "Draw" }, "InvalidWin(A:Draw)"],
  ]
  for (const [label, patch, bucket] of cases) {
    it(`${label} はセル1の5分類合算・5分類のみチェックの両方で FAIL`, () => {
      const games = balancedMirror(100)
      games[1] = { ...games[1], ...patch }
      const st = stats(games)
      expect(st.reasons[bucket]).toBe(1)
      expect(st.reasons.Draw ?? 0).toBe(0)
      const checks = checksFor("ferro_cogs", cellDef(1, 200), st, games)
      expect(byName(checks, "5分類").value).toBe("199/200")
      expect(byName(checks, "5分類").pass).toBe(false)
      expect(byName(checks, "決着理由が5分類のみ").pass).toBe(false)
      expect(allPass(checks)).toBe(false)
    })
  }
})

describe("M14-A2 再監査: 実局 seed の重複・席対の一致", () => {
  it("基準: 均衡したミラーセルは seed 重複なし・席対一致で PASS（非対セルは seed 数 === n で PASS）", () => {
    const games = balancedMirror(100)
    const check = byName(checksFor("ferro_cogs", cellDef(1, 200), stats(games), games), "実局 seed")
    expect(check.name).toBe("実局 seed 重複なし・席対一致（100 seed）")
    expect(check.pass).toBe(true)
    const solo = Array.from({ length: 50 }, (_, i) => game(7000 + i, "A", "A", "CapitalFall", 7))
    const unpairedDef = { ...cellDef(4, 50), paired: false }
    const soloCheck = byName(checksFor("ferro_cogs", unpairedDef, stats(solo), solo), "実局 seed")
    expect(soloCheck.name).toBe("実局 seed 重複なし（50 seed）")
    expect(soloCheck.pass).toBe(true)
    const dupSolo = solo.map((g, i) => (i === 1 ? { ...g, seed: solo[0].seed } : g))
    expect(byName(checksFor("ferro_cogs", unpairedDef, stats(dupSolo), dupSolo), "実局 seed").pass).toBe(false)
  })

  it("同じ seed を A 席で 2 回使い、総数・席数だけ合わせたデータは FAIL", () => {
    const games = balancedMirror(100)
    // seed 1001 の x=A 局を seed 1000 に差し替える（x=A 100 局・x=B 100 局・合計 200 局のまま）。
    const idx = games.findIndex((g) => g.seed === 1001 && g.xSeat === "A")
    games[idx] = { ...games[idx], seed: 1000 }
    const st = stats(games)
    expect(st.xSeatCounts).toEqual({ A: 100, B: 100 })
    const checks = checksFor("ferro_cogs", cellDef(1, 200), st, games)
    expect(byName(checks, "席交換").pass).toBe(true)
    expect(byName(checks, "通常決着 N").pass).toBe(true)
    expect(byName(checks, "実局 seed").pass).toBe(false)
    expect(allPass(checks)).toBe(false)
  })

  it("A 席と B 席で seed 集合が異なる（seed 数は揃う）データは FAIL", () => {
    // x=A は 1000〜1099、x=B は 1001〜1100（各 100 seed・合計 200 局）。
    const games: IslandGame[] = []
    for (let i = 0; i < 100; i++) {
      games.push(game(1000 + i, "A", i % 2 === 0 ? "A" : "B", REASONS[i % 3], 7))
      games.push(game(1001 + i, "B", i % 2 === 0 ? "B" : "A", REASONS[i % 3], 8))
    }
    const st = stats(games)
    expect(st.xSeatCounts).toEqual({ A: 100, B: 100 })
    const check = byName(checksFor("ferro_cogs", cellDef(2, 200), st, games), "実局 seed")
    expect(check.value).toBe("101（A 100 / B 100）")
    expect(check.pass).toBe(false)
  })
})

describe("M14-A2 Major 1: ミラーセルの席交換と A席スコアゲート", () => {
  it("x=A / x=B の局数が揃わない（席交換なしの連番）と席交換チェックが FAIL", () => {
    const unpaired = Array.from({ length: 200 }, (_, i) => game(2000 + i, "A", i % 2 === 0 ? "A" : "B", REASONS[i % 3], 7))
    const st = stats(unpaired)
    expect(st.xSeatCounts).toEqual({ A: 200, B: 0 })
    for (const cell of [1, 2, 3, 4]) {
      const checks = checksFor("ferro_cogs", cellDef(cell, 200), st, unpaired)
      expect(byName(checks, "席交換").pass, `セル${cell}`).toBe(false)
    }
  })

  it("合計局数が def.n と違えば、x=A === x=B でも席交換チェックが FAIL", () => {
    const games = balancedMirror(90)
    const checks = checksFor("ferro_cogs", cellDef(2, 200), stats(games), games)
    expect(byName(checks, "席交換").pass).toBe(false)
  })

  it("セル1・2 は x スコアではなく A席スコアで判定する: x は 50% でも A席が 60% なら FAIL", () => {
    // x=A の局は A 勝 60%、x=B の局は B 勝 40%（= A 勝 60%）→ xScore 平均 50%、A席スコア 60%。
    const games: IslandGame[] = []
    for (let i = 0; i < 250; i++) {
      const winnerA = i % 5 < 3 ? "A" : "B"
      games.push(game(3000 + i, "A", winnerA, REASONS[i % 3], 7))
      games.push(game(3000 + i, "B", winnerA, REASONS[(i + 1) % 3], 8))
    }
    const st = stats(games)
    expect(st.s).toBeCloseTo(0.5, 10)
    expect(st.seatAScore).toBeCloseTo(0.6, 10)
    expect(st.winsA).toBe(300)
    expect(st.winsB).toBe(200)
    for (const cell of [1, 2]) {
      const checks = checksFor("ferro_cogs", cellDef(cell, 500), st, games)
      expect(byName(checks, "席交換").pass).toBe(true)
      expect(byName(checks, "A席スコア 45.0").pass, `セル${cell}`).toBe(false)
    }
    // セル3 は従来どおり x スコア（50%）で判定するので PASS
    expect(byName(checksFor("ferro_cogs", { ...cellDef(3, 500), expectedInfoRegime: { x: FULL, y: FULL } }, st, games), "特化文明スコア").pass).toBe(true)
  })

  it("A席スコアの点推定が 45〜55% でも、小標本で 95%CI が [35%, 65%] をはみ出せば FAIL", () => {
    const games = balancedMirror(10) // N=20、A席 50%、CI 半幅 ≈ 22.5pt
    const st = stats(games)
    expect(st.seatAScore).toBe(0.5)
    expect(st.seatACiLo).toBeLessThan(0.35)
    const checks = checksFor("ferro_cogs", cellDef(2, 20), st, games)
    expect(byName(checks, "A席スコア 45.0").pass).toBe(true)
    expect(byName(checks, "A席スコア 95%CI").pass).toBe(false)
  })

  it("A席スコアの CI は勝 1・分 0.5・負 0 の標本標準偏差による正規近似", () => {
    const ci = meanCi([1, 0, 0.5, 1])
    expect(ci.mean).toBe(0.625)
    const sd = Math.sqrt(((0.375 ** 2) * 2 + 0.625 ** 2 + 0.125 ** 2) / 3)
    expect(ci.sd).toBeCloseTo(sd, 12)
    expect(ci.lo).toBeCloseTo(0.625 - (1.96 * sd) / 2, 12)
    expect(ci.hi).toBeCloseTo(0.625 + (1.96 * sd) / 2, 12)
  })
})

describe("M14-A2: シード範囲の分離と派生シード衝突の検査", () => {
  const SEARCH = { name: "探索", start: 20271500, span: 5000 }
  const V1 = { name: "廃止 v1", start: 20291500, span: 5000 }
  const V2 = { name: "v2", start: 20331500, span: 5000 }
  const PARITY = { name: "パリティ", start: 20311500, span: 1000 }

  it("探索・廃止 v1・v2・パリティは互いに素で、派生探索シードの衝突は 0 件", () => {
    expect(findRangeOverlap([SEARCH, V1, V2, PARITY])).toBeNull()
    const groups = [
      { range: SEARCH, salt: 0x5ea4c401 },
      { range: V1, salt: 0x401d0e7 },
      { range: V2, salt: 0x401d0e9 },
      { range: PARITY, salt: 0x7a11 },
    ]
    expect(countDerivedSeedCollisions(groups, deriveSearchSeed)).toBe(0)
  })

  it("重なりと衝突を検出する", () => {
    expect(findRangeOverlap([SEARCH, { name: "重複", start: 20276499, span: 2 }])).toContain("重複")
    expect(countDerivedSeedCollisions([{ range: V2, salt: 1 }, { range: V2, salt: 1 }], deriveSearchSeed)).toBe(5000)
  })
})
