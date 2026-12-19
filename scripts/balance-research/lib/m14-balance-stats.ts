// M14-WP5 / M14-A2: 島バランス検証の集計・判定の純粋ロジック（m14-island-balance.ts の CLI と単体テストが共有する）。
// IO・worker・乱数に依存しない。入力は worker が返した局の記録（IslandGame）だけ。
//
// M14-A2 Minor 1: 強制終了局（forced）は通常集計（n・S・CI・A席スコア・決着内訳・平均T）から外し、forcedCloseCount として別集計する。
//   席割当・seed・InfoRegime・totalGames は強制終了局を含む全実行局から数える。セル1の決着数は5分類（OFFICIAL_OUTCOMES）を明示合算する。
// M14-A2 Major 1: セル1・2（ミラー）も席交換の対（同一 seed を x=A / x=B）で回し、合否は A席スコア（seatAScore）と その95%CIで判定する。
import type { Contestant, IslandGame } from "./m14-island-worker.ts"

export const ISLANDS = ["ferro_cogs", "spore_veins"] as const
export type IslandId = (typeof ISLANDS)[number]

/** 正式な5種の決着分類（ロードマップ §4.3 セル1）。これ以外の理由や強制終了局が混ざればセル1は FAIL。 */
export const OFFICIAL_OUTCOMES = ["CapitalFall", "ScienceVictory", "EconomicVictory", "VpVictory", "Draw"] as const
export type OfficialOutcome = (typeof OFFICIAL_OUTCOMES)[number]
export const INSTANT = ["CapitalFall", "ScienceVictory", "EconomicVictory"] as const

/** 平均決着ターンの許容範囲（ロードマップ §4.3 セル1）。 */
export const TURN_RANGE: Record<IslandId, readonly [number, number]> = { ferro_cogs: [6.5, 9.5], spore_veins: [6.0, 9.0] }

export interface CellDef {
  readonly cell: number
  readonly key: string
  readonly label: string
  readonly x: Contestant
  readonly y: Contestant
  /** 席交換の対（同一 seed を x=A / x=B の両方で回す）。M14-A2 以降は全セル true。 */
  readonly paired: boolean
  readonly n: number
  readonly expectedInfoRegime: { readonly x: string; readonly y: string }
}

export interface CellStats {
  /** 通常決着局（forced でない局）の数。以下 s〜meanTurnsByReason はすべて通常決着局だけから計算する。 */
  readonly n: number
  readonly s: number
  readonly sd: number
  readonly ciLo: number
  readonly ciHi: number
  /** A席から見たスコア（勝 1・分 0.5・負 0）の平均と標本標準偏差・正規近似95%CI。 */
  readonly seatAScore: number
  readonly seatASd: number
  readonly seatACiLo: number
  readonly seatACiHi: number
  readonly winsX: number
  readonly winsY: number
  readonly winsA: number
  readonly winsB: number
  readonly draws: number
  /** 強制終了局の数（通常集計とは分離）。 */
  readonly forcedCloseCount: number
  readonly reasons: Record<string, number>
  readonly meanTurns: number
  /** 決着理由ごとの平均決着ターン（どの勝ち筋が試合を短くしているかの診断用）。 */
  readonly meanTurnsByReason: Record<string, number>
  /** 以下は強制終了局を含む全実行局から数える。 */
  readonly infoRegimes: Record<string, number>
  readonly seeds: { readonly min: number; readonly max: number; readonly count: number }
  readonly xSeatCounts: { readonly A: number; readonly B: number }
  readonly totalGames: number
}

/**
 * 決着分類。M14-A2 再監査: 勝者と理由の整合を正規化前に検査する。勝者 Draw は理由 Draw のときだけ Draw とし、
 * それ以外（理由 None・VpVictory 等）は InvalidDraw(理由)、勝者 A/B で理由 Draw は InvalidWin(勝者:Draw) として分類外に落とす
 * （5分類合算・5分類のみの両チェックで FAIL になる）。
 */
export function outcomeOf(g: IslandGame): string {
  if (g.winner === "Draw") return g.reason === "Draw" ? "Draw" : `InvalidDraw(${g.reason})`
  if (g.reason === "Draw") return `InvalidWin(${g.winner}:Draw)`
  return g.reason
}

const seatAScoreOf = (g: IslandGame): number => (g.winner === "A" ? 1 : g.winner === "Draw" ? 0.5 : 0)

/** 平均・標本標準偏差・正規近似95%CI（空なら全て 0。NaN を出さない）。 */
export function meanCi(values: readonly number[]): { mean: number; sd: number; lo: number; hi: number } {
  const n = values.length
  if (n === 0) return { mean: 0, sd: 0, lo: 0, hi: 0 }
  const mean = values.reduce((a, b) => a + b, 0) / n
  const sd = n > 1 ? Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : 0
  const half = (1.96 * sd) / Math.sqrt(n)
  return { mean, sd, lo: mean - half, hi: mean + half }
}

export function stats(games: readonly IslandGame[]): CellStats {
  const regular = games.filter((g) => !g.forced)
  const forcedCloseCount = games.length - regular.length
  const n = regular.length
  const x = meanCi(regular.map((g) => g.xScore))
  const a = meanCi(regular.map(seatAScoreOf))
  const reasons: Record<string, number> = {}
  for (const g of regular) reasons[outcomeOf(g)] = (reasons[outcomeOf(g)] ?? 0) + 1
  const meanTurnsByReason: Record<string, number> = {}
  for (const r of Object.keys(reasons)) {
    const gs = regular.filter((g) => outcomeOf(g) === r)
    meanTurnsByReason[r] = gs.reduce((acc, g) => acc + g.turns, 0) / gs.length
  }
  const infoRegimes: Record<string, number> = {}
  for (const g of games) {
    const ir = `A=${g.infoRegimeA}/B=${g.infoRegimeB}/fog=${g.fogEnabled}`
    infoRegimes[ir] = (infoRegimes[ir] ?? 0) + 1
  }
  const seeds = games.map((g) => g.seed)
  return {
    n,
    s: x.mean,
    sd: x.sd,
    ciLo: x.lo,
    ciHi: x.hi,
    seatAScore: a.mean,
    seatASd: a.sd,
    seatACiLo: a.lo,
    seatACiHi: a.hi,
    winsX: regular.filter((g) => g.xScore === 1).length,
    winsY: regular.filter((g) => g.xScore === 0).length,
    winsA: regular.filter((g) => g.winner === "A").length,
    winsB: regular.filter((g) => g.winner === "B").length,
    draws: regular.filter((g) => g.winner === "Draw").length,
    forcedCloseCount,
    reasons,
    meanTurns: n === 0 ? 0 : regular.reduce((acc, g) => acc + g.turns, 0) / n,
    meanTurnsByReason,
    infoRegimes,
    seeds: seeds.length === 0 ? { min: 0, max: 0, count: 0 } : { min: Math.min(...seeds), max: Math.max(...seeds), count: new Set(seeds).size },
    xSeatCounts: { A: games.filter((g) => g.xSeat === "A").length, B: games.filter((g) => g.xSeat === "B").length },
    totalGames: games.length,
  }
}

export interface Check {
  readonly name: string
  readonly value: string
  readonly pass: boolean
}

export const pct1 = (x: number): string => `${(100 * x).toFixed(1)}%`

const isOfficial = (r: string): boolean => (OFFICIAL_OUTCOMES as readonly string[]).includes(r)

export function checksFor(island: IslandId, def: CellDef, st: CellStats, games: readonly IslandGame[]): Check[] {
  const checks: Check[] = []
  // 席別 InfoRegime の実測が期待どおり（x/y の席に応じて）
  const regimeOk = games.every((g) => {
    const xr = g.xSeat === "A" ? g.infoRegimeA : g.infoRegimeB
    const yr = g.xSeat === "A" ? g.infoRegimeB : g.infoRegimeA
    return xr === def.expectedInfoRegime.x && yr === def.expectedInfoRegime.y && g.fogEnabled
  })
  checks.push({ name: "InfoRegime・fogEnabled=true が全局で期待どおり", value: `${def.expectedInfoRegime.x} / ${def.expectedInfoRegime.y}`, pass: regimeOk })
  checks.push({ name: "forcedCloseCount === 0", value: String(st.forcedCloseCount), pass: st.forcedCloseCount === 0 })
  checks.push({ name: `通常決着 N === ${def.n}`, value: `${st.n}/${def.n}`, pass: st.n === def.n })
  // M14-A2 再監査: 実局 seed の重複がなく、席交換の対（x=A / x=B）が同じ seed 集合で揃っているか。
  const expectedSeeds = def.paired ? def.n / 2 : def.n
  if (def.paired) {
    const seedsA = new Set(games.filter((g) => g.xSeat === "A").map((g) => g.seed))
    const seedsB = new Set(games.filter((g) => g.xSeat === "B").map((g) => g.seed))
    const pairOk =
      st.seeds.count === expectedSeeds && seedsA.size === expectedSeeds && seedsB.size === expectedSeeds && [...seedsA].every((s) => seedsB.has(s))
    checks.push({ name: `実局 seed 重複なし・席対一致（${expectedSeeds} seed）`, value: `${st.seeds.count}（A ${seedsA.size} / B ${seedsB.size}）`, pass: pairOk })
  } else {
    checks.push({ name: `実局 seed 重複なし（${expectedSeeds} seed）`, value: `${st.seeds.count}/${expectedSeeds}`, pass: st.seeds.count === expectedSeeds })
  }
  const xs = st.xSeatCounts
  checks.push({
    name: `席交換 x=A 局数 === x=B 局数、合計 === ${def.n}`,
    value: `A ${xs.A} / B ${xs.B}`,
    pass: xs.A === xs.B && xs.A + xs.B === def.n,
  })
  if (def.cell === 1 || def.cell === 2) {
    const min = def.cell === 1 ? 100 : 500
    checks.push({ name: `N >= ${min}`, value: String(st.n), pass: st.n >= min })
    checks.push({ name: "A席スコア 45.0〜55.0%", value: pct1(st.seatAScore), pass: st.seatAScore >= 0.45 && st.seatAScore <= 0.55 })
    checks.push({
      name: "A席スコア 95%CI ⊂ [35%, 65%]",
      value: `[${pct1(st.seatACiLo)}, ${pct1(st.seatACiHi)}]`,
      pass: st.seatACiLo >= 0.35 && st.seatACiHi <= 0.65,
    })
  }
  if (def.cell === 1) {
    const N = st.n
    const inst = INSTANT.map((r) => st.reasons[r] ?? 0)
    const instTotal = inst.reduce((acc, b) => acc + b, 0)
    INSTANT.forEach((r, i) => {
      checks.push({ name: `${r} >= 12%（全決着局分母）`, value: N === 0 ? "-" : pct1(inst[i] / N), pass: N > 0 && inst[i] / N >= 0.12 })
      checks.push({ name: `${r} >= 15%（即時3種計分母）`, value: instTotal === 0 ? "-" : pct1(inst[i] / instTotal), pass: instTotal > 0 && inst[i] / instTotal >= 0.15 })
    })
    const vpDraw = (st.reasons.VpVictory ?? 0) + (st.reasons.Draw ?? 0)
    checks.push({ name: "VpVictory + Draw <= 40%", value: N === 0 ? "-" : pct1(vpDraw / N), pass: N > 0 && vpDraw / N <= 0.4 })
    const [lo, hi] = TURN_RANGE[island]
    checks.push({ name: `平均決着ターン ${lo}〜${hi}T`, value: st.meanTurns.toFixed(2), pass: N > 0 && st.meanTurns >= lo && st.meanTurns <= hi })
    const officialTotal = OFFICIAL_OUTCOMES.reduce((acc, r) => acc + (st.reasons[r] ?? 0), 0)
    const extra = Object.keys(st.reasons).filter((r) => !isOfficial(r))
    checks.push({ name: `5分類（${OFFICIAL_OUTCOMES.join("・")}）合算 === ${def.n}`, value: `${officialTotal}/${def.n}`, pass: officialTotal === def.n })
    checks.push({ name: "決着理由が5分類のみ", value: extra.length === 0 ? "5分類のみ" : `分類外: ${extra.join("・")}`, pass: extra.length === 0 })
  }
  if (def.cell === 3) {
    checks.push({ name: "N >= 100", value: String(st.n), pass: st.n >= 100 })
    checks.push({ name: "特化文明スコア 45.0〜55.0%（点推定）", value: pct1(st.s), pass: st.s >= 0.45 && st.s <= 0.55 })
  }
  if (def.cell === 4) {
    checks.push({ name: "N >= 40", value: String(st.n), pass: st.n >= 40 })
    checks.push({ name: "ismcts スコア >= 50.0%（点推定）", value: pct1(st.s), pass: st.s >= 0.5 })
  }
  return checks
}

// ---- シード範囲 ----

/** 局 seed とソルトから探索シードを導出する（対局 seed の乱数列とは別系列）。 */
export function deriveSearchSeed(salt: number, seed: number): number {
  return (Math.imul(seed >>> 0, 0x9e3779b1) ^ salt) >>> 0
}

export interface SeedRange {
  readonly name: string
  readonly start: number
  readonly span: number
}

export const rangeEnd = (r: SeedRange): number => r.start + r.span

export function inRange(seed: number, range: SeedRange): boolean {
  return seed >= range.start && seed < rangeEnd(range)
}

/** 全範囲が互いに素なら null、重なりがあれば最初の重なりの説明を返す。 */
export function findRangeOverlap(ranges: readonly SeedRange[]): string | null {
  for (let i = 0; i < ranges.length; i++) {
    for (let j = i + 1; j < ranges.length; j++) {
      const a = ranges[i]
      const b = ranges[j]
      if (a.start < rangeEnd(b) && b.start < rangeEnd(a)) return `${a.name}（${a.start}〜${rangeEnd(a) - 1}）と ${b.name}（${b.start}〜${rangeEnd(b) - 1}）が重なる`
    }
  }
  return null
}

/** 範囲×ソルトから導出した探索シードの、範囲内・範囲間の衝突件数（同一の導出シードが 2 回以上現れた件数）。 */
export function countDerivedSeedCollisions(
  groups: readonly { readonly range: SeedRange; readonly salt: number }[],
  derive: (salt: number, seed: number) => number,
): number {
  const seen = new Set<number>()
  let collisions = 0
  for (const { range, salt } of groups) {
    for (let s = range.start; s < rangeEnd(range); s++) {
      const d = derive(salt, s)
      if (seen.has(d)) collisions++
      else seen.add(d)
    }
  }
  return collisions
}
