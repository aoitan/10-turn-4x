// Issue #19: メタの自動対戦。仮5能力から3つを装備する全10ビルドの総当たり相性表（Stage 1）と、
// その表を使った15世代のメタ進化（Stage 2）で、「一つに固まる」か「回り続ける」かを見る。
//
// 使い方（リポジトリの根から。Node 24）:
//   node scripts/balance-research/meta-evolution.ts                                  # 標準（下記の既定値）
//   node scripts/balance-research/meta-evolution.ts --seeds 1 --iterations 16       # 試運転
//   node scripts/balance-research/meta-evolution.ts --out scripts/balance-research/results/issue-19-meta-evolution.md
//   node scripts/balance-research/meta-evolution.ts --matrix scripts/balance-research/results/issue-19-meta-evolution.json  # Stage 2 だけ再計算
//
// 情報前提（InfoRegime）: 両席とも imperfect_info_fog_on（src/core/ismcts-ai.ts の霧を守る ISMCTS。観測射影と決定論化だけで探索し、
// 相手の位置・経済を直接見ない）。研究用の全情報 MCTS（mcts-fullinfo）は使わない。島の Ruleset の霧設定（霧あり）に従う。
// 島: astral_sanctuary（無印 astral_none）。ビルド = 装備3能力（文明能力以外は同じ）。
// 対局ループは issue6-ismcts-browser-bench.ts と同じ（ブラウザの advanceAiStep と同じ締め方）で、両席が stepIsmctsAiPlayer。
// 席: 各組で同じ seed を A/B 入れ替えて 2 局（M14 型の席交換対）。スコア = 勝ち1・引分0.5（行ビルド側）。
// 対角（同じビルドのミラー）は定義により 0.5 とし、対局しない。M[j][i] = 1 − M[i][j]。
// 新規シード帯: 20470000〜（〜20469999 の既存帯と重ならない）。
//
// Stage 2（決定論。乱数は使わない既定と、--draws を指定したときの Mulberry32 抽選の2通り）:
//   x(0) = 各 1/10。各世代 t で、相手分布 q = 直近 HISTORY_WINDOW 世代（x(t−2..t)）の平均。
//   適応度 f_i = Σ_j M[i][j]·q_j（期待値。--draws K なら q から K 人を抽選した相手との平均）。
//   x_i(t+1) ∝ x_i(t)·exp(η·(f_i − Σ_k x_k f_k))（softmax 乗算更新 = 離散 replicator）。最後に合計 1 へ正規化。
import { spawn } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { cpus } from "node:os"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { MAX_AI_STEPS_PER_TURN } from "../../src/core/ai-runner.ts"
import { CIV_ABILITY_IDS } from "../../src/core/civ-abilities.ts"
import type { CivAbilityId } from "../../src/core/civ-abilities.ts"
import { applyCommand, createInitialStateFromIsland, endPlayerTurn } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { getCoreIslandManifest } from "../../src/core/islands/index.ts"
import type { IslandId } from "../../src/core/islands/index.ts"
import { stepIsmctsAiPlayer } from "../../src/core/ismcts-ai.ts"
import { initRngState, nextRngUint32 } from "../../src/core/rng.ts"
import type { PlayerId, TileId, UnitId } from "../../src/core/types.ts"

export const INFO_REGIME = "imperfect_info_fog_on"
export const DEFAULT_BASE_SEED = 20470000
/**
 * 予備計測（1 seed × 2席 × 45組 = 90局、16反復、8並列、seed 20479000）で約 123 秒（両席 ISMCTS なので 1局 ≈ 11 CPU 秒）。
 * 2〜3分に収めると各組 2局になり相性表として粗すぎるため、Issue の下限 4 seed × 2席 = 各組 8局（計 360局。本計測で 641 秒）に固定する。
 */
export const DEFAULT_SEEDS = 4
/** #6 の採択は 40 反復だが、総当たり 360 局を数分に収めるため実用下限の 16 反復を使う（#6 で対 heuristic 72.5%）。 */
export const DEFAULT_ITERATIONS = 16
export const ISLAND: { readonly id: IslandId; readonly civ: string } = { id: "astral_sanctuary", civ: "astral_none" }
export const GENERATIONS = 15
export const HISTORY_WINDOW = 3
/** 乗算更新の学習率（実行前に固定）。感度は 2・8 も併記する。 */
export const DEFAULT_ETA = 4
const MAX_TOTAL_STEPS = 400

const ABILITY_CODE: Readonly<Record<CivAbilityId, string>> = {
  pioneer_march: "P",
  forest_breaker: "F",
  guild_charter: "G",
  arcane_archive: "A",
  field_logistics: "L",
}

export interface Build {
  readonly id: string
  readonly abilities: readonly CivAbilityId[]
}

/** CIV_ABILITY_IDS の正規順で C(5,3)=10 ビルドを辞書順に列挙する。id は build-code と同じ1文字略号の連結。 */
export function enumerateBuilds(ids: readonly CivAbilityId[] = CIV_ABILITY_IDS, size = 3): readonly Build[] {
  const out: Build[] = []
  const pick = (start: number, acc: CivAbilityId[]): void => {
    if (acc.length === size) {
      out.push({ id: acc.map((a) => ABILITY_CODE[a]).join(""), abilities: [...acc] })
      return
    }
    for (let i = start; i < ids.length; i++) pick(i + 1, [...acc, ids[i] as CivAbilityId])
  }
  pick(0, [])
  return out
}

// ---- Stage 1: 対局 ----

interface GameRecord {
  readonly row: number
  readonly col: number
  readonly seed: number
  readonly rowSeat: PlayerId
  readonly winner: string
  readonly victoryReason: string
  readonly turns: number
  readonly score: number
}

function closing(state: EngineState): ReturnType<typeof applyCommand> {
  if (state.phase === "RuinsRewardChoice") return applyCommand(state, { kind: "ChooseRuinsReward", choiceIndex: 0 })
  if (state.phase === "ObjectiveChoice") return applyCommand(state, { kind: "ChooseObjective", choiceIndex: 0 })
  return endPlayerTurn(state)
}

/** 行ビルドを rowSeat、列ビルドを反対席に置いて、両席 ISMCTS（霧遵守）で 1 局。 */
export function playMetaGame(rowBuild: Build, colBuild: Build, seed: number, rowSeat: PlayerId, iterations: number): Omit<GameRecord, "row" | "col"> {
  const abilitiesA = rowSeat === "A" ? rowBuild.abilities : colBuild.abilities
  const abilitiesB = rowSeat === "A" ? colBuild.abilities : rowBuild.abilities
  let state = createInitialStateFromIsland(getCoreIslandManifest(ISLAND.id), { civA: ISLAND.civ, civB: ISLAND.civ, rngSeed: seed, abilitiesA, abilitiesB })
  let steps = 0
  let turnKey = ""
  let stepsThisTurn = 0
  let blocked: readonly TileId[] = []
  let scout: UnitId | null = null
  while (state.status === "Playing" && steps < MAX_TOTAL_STEPS) {
    const key = `${state.turn}${state.activePlayer}`
    if (key !== turnKey) {
      turnKey = key
      stepsThisTurn = 0
      blocked = []
      scout = null
    }
    if (stepsThisTurn >= MAX_AI_STEPS_PER_TURN) {
      const r = closing(state)
      if (!r.ok) throw new Error(`手番の締めが拒否された: ${r.reason}`)
      state = r.state
      steps++
      continue
    }
    const out = stepIsmctsAiPlayer(state, { iterations, blockedUnexploredTiles: blocked, scoutFirstStepUnitId: scout, decisionIndex: steps })
    if (!out.advanced) break
    state = out.state
    blocked = out.blockedUnexploredTiles
    scout = out.scoutFirstStepUnitId
    steps++
    stepsThisTurn++
  }
  let guard = 0
  while (state.status === "Playing") {
    const r = closing(state)
    if (!r.ok) throw new Error(`強制終了の手が拒否された: ${r.reason}`)
    state = r.state
    if (++guard > 200) throw new Error("強制終了でも決着しない")
  }
  const won = (rowSeat === "A" && state.winner === "WinnerA") || (rowSeat === "B" && state.winner === "WinnerB")
  const score = won ? 1 : state.winner === "Draw" ? 0.5 : 0
  return { seed, rowSeat, winner: state.winner, victoryReason: state.victoryReason, turns: state.turn, score }
}

/** 対局記録から 10×10 のスコア表を作る（対角 0.5、M[j][i] = 1 − M[i][j]）。 */
export function buildMatrix(n: number, games: readonly GameRecord[]): number[][] {
  const sum = Array.from({ length: n }, () => new Array<number>(n).fill(0))
  const cnt = Array.from({ length: n }, () => new Array<number>(n).fill(0))
  for (const g of games) {
    ;(sum[g.row] as number[])[g.col] = ((sum[g.row] as number[])[g.col] as number) + g.score
    ;(cnt[g.row] as number[])[g.col] = ((cnt[g.row] as number[])[g.col] as number) + 1
    ;(sum[g.col] as number[])[g.row] = ((sum[g.col] as number[])[g.row] as number) + (1 - g.score)
    ;(cnt[g.col] as number[])[g.row] = ((cnt[g.col] as number[])[g.row] as number) + 1
  }
  return sum.map((r, i) => r.map((s, j) => (i === j ? 0.5 : (cnt[i] as number[])[j] === 0 ? 0.5 : s / ((cnt[i] as number[])[j] as number))))
}

// ---- Stage 2: メタ進化（純粋・決定論） ----

export interface EvolutionOptions {
  readonly generations?: number
  readonly eta?: number
  readonly window?: number
  readonly initial?: readonly number[]
  /** 0 なら期待値。>0 なら各ビルドが q から draws 人の相手を Mulberry32 で引く。 */
  readonly draws?: number
  readonly seed?: number
}

const normalize = (v: readonly number[]): number[] => {
  const s = v.reduce((a, b) => a + b, 0)
  return v.map((x) => x / s)
}

/** 1世代の更新。history は古い順の分布列（最後が現世代）。 */
export function evolveStep(
  matrix: readonly (readonly number[])[],
  history: readonly (readonly number[])[],
  opts: { readonly eta: number; readonly window: number; readonly draws: number; readonly rngState: number },
): { readonly next: number[]; readonly fitness: number[]; readonly rngState: number } {
  const n = matrix.length
  const current = history[history.length - 1] as readonly number[]
  const recent = history.slice(-opts.window)
  const q = Array.from({ length: n }, (_, j) => recent.reduce((a, h) => a + (h[j] as number), 0) / recent.length)
  let rng = opts.rngState
  const fitness = matrix.map((row) => {
    if (opts.draws <= 0) return row.reduce((a, m, j) => a + m * (q[j] as number), 0)
    let total = 0
    for (let k = 0; k < opts.draws; k++) {
      const r = nextRngUint32(rng)
      rng = r.nextState
      const u = r.value / 2 ** 32
      let acc = 0
      let pick = n - 1
      for (let j = 0; j < n; j++) {
        acc += q[j] as number
        if (u < acc) {
          pick = j
          break
        }
      }
      total += row[pick] as number
    }
    return total / opts.draws
  })
  const mean = fitness.reduce((a, f, i) => a + f * (current[i] as number), 0)
  const next = normalize(current.map((x, i) => x * Math.exp(opts.eta * ((fitness[i] as number) - mean))))
  return { next, fitness, rngState: rng }
}

export interface EvolutionResult {
  /** shares[0] は初期分布、shares[g] は g 世代後（長さ generations+1）。 */
  readonly shares: readonly (readonly number[])[]
  readonly fitness: readonly (readonly number[])[]
}

export function runEvolution(matrix: readonly (readonly number[])[], options: EvolutionOptions = {}): EvolutionResult {
  const n = matrix.length
  const generations = options.generations ?? GENERATIONS
  const eta = options.eta ?? DEFAULT_ETA
  const window = options.window ?? HISTORY_WINDOW
  const draws = options.draws ?? 0
  let rngState = initRngState(options.seed ?? DEFAULT_BASE_SEED)
  const shares: number[][] = [normalize(options.initial ?? new Array<number>(n).fill(1))]
  const fitness: number[][] = []
  for (let g = 0; g < generations; g++) {
    const step = evolveStep(matrix, shares, { eta, window, draws, rngState })
    rngState = step.rngState
    shares.push(step.next)
    fitness.push(step.fitness)
  }
  return { shares, fitness }
}

export type MetaVerdict = "converge" | "cycle" | "coexist"

export interface MetaMetrics {
  readonly leaders: readonly number[]
  readonly leaderChanges: number
  readonly finalTop1: number
  readonly finalTop3: number
  readonly maxShare: number
  readonly minShare: number
  readonly maxShareBuild: number
  readonly lateLeaderChanges: number
  readonly lateL1Drift: number
  readonly verdict: MetaVerdict
  readonly verdictLine: string
}

/** 判定規則（実行前に固定）。late = 最後の LATE_GENERATIONS 世代。 */
export const VERDICT_RULE = Object.freeze({ lateGenerations: 5, convergeTop1Min: 0.5, cycleLeaderChangesMin: 2 })

const argmax = (v: readonly number[]): number => v.reduce((best, x, i) => (x > (v[best] as number) ? i : best), 0)

/**
 * 「一つに固まる」= 最終世代の1位シェア ≥ 50% かつ 後半5世代で1位が変わらない。
 * 「回り続ける」= 1位の入れ替わりが2回以上あり、後半5世代にも入れ替わりがある。
 * どちらでもなければ「共存で止まる」（1位が過半に届かないまま入れ替わりが止まる）。
 */
export function classifyMeta(shares: readonly (readonly number[])[]): MetaMetrics {
  // 初期の均等分布は1位が定義できないので、1世代目以降で1位を数える。
  const evolved = shares.slice(1)
  const leaders = evolved.map(argmax)
  let leaderChanges = 0
  for (let i = 1; i < leaders.length; i++) if (leaders[i] !== leaders[i - 1]) leaderChanges++
  const late = VERDICT_RULE.lateGenerations
  let lateLeaderChanges = 0
  for (let i = Math.max(1, leaders.length - late); i < leaders.length; i++) if (leaders[i] !== leaders[i - 1]) lateLeaderChanges++
  const final = shares[shares.length - 1] as readonly number[]
  const sorted = [...final].sort((a, b) => b - a)
  const finalTop1 = sorted[0] as number
  const finalTop3 = (sorted[0] as number) + (sorted[1] as number) + (sorted[2] as number)
  let maxShare = 0
  let maxShareBuild = 0
  let minShare = 1
  for (const s of evolved) {
    for (let i = 0; i < s.length; i++) {
      if ((s[i] as number) > maxShare) {
        maxShare = s[i] as number
        maxShareBuild = i
      }
      if ((s[i] as number) < minShare) minShare = s[i] as number
    }
  }
  const lateStart = shares[Math.max(0, shares.length - 1 - late)] as readonly number[]
  const lateL1Drift = final.reduce((a, x, i) => a + Math.abs(x - (lateStart[i] as number)), 0)
  let verdict: MetaVerdict
  if (finalTop1 >= VERDICT_RULE.convergeTop1Min && lateLeaderChanges === 0) verdict = "converge"
  else if (leaderChanges >= VERDICT_RULE.cycleLeaderChangesMin && lateLeaderChanges > 0) verdict = "cycle"
  else verdict = "coexist"
  const verdictLine = verdict === "converge" ? "一つに固まる" : verdict === "cycle" ? "回り続ける" : "共存で止まる（一つに固まらず、回り続けもしない）"
  return { leaders, leaderChanges, finalTop1, finalTop3, maxShare, minShare, maxShareBuild, lateLeaderChanges, lateL1Drift, verdict, verdictLine }
}

// ---- 出力 ----

const pct = (x: number): string => (100 * x).toFixed(1)

export interface MetaReport {
  readonly infoRegime: string
  readonly island: IslandId
  readonly iterations: number
  readonly baseSeed: number
  readonly seeds: number
  readonly gamesPerPair: number
  readonly totalGames: number
  readonly commit: string
  readonly command: string
  readonly elapsedSec: number | null
  readonly builds: readonly Build[]
  readonly matrix: readonly (readonly number[])[]
  readonly reasons: Readonly<Record<string, number>>
  readonly eta: number
  readonly evolution: EvolutionResult
  readonly metrics: MetaMetrics
  readonly sensitivity: readonly { readonly label: string; readonly metrics: MetaMetrics; readonly final: readonly number[] }[]
}

export function analyze(builds: readonly Build[], matrix: readonly (readonly number[])[], eta: number, seed: number) {
  const evolution = runEvolution(matrix, { eta })
  const metrics = classifyMeta(evolution.shares)
  const variants: { label: string; opts: EvolutionOptions }[] = [
    { label: "η=2", opts: { eta: 2 } },
    { label: "η=8", opts: { eta: 8 } },
    { label: "窓=1（現世代だけ）", opts: { eta, window: 1 } },
    { label: `抽選 20人/世代（seed ${seed}）`, opts: { eta, draws: 20, seed } },
  ]
  const sensitivity = variants.map((v) => {
    const r = runEvolution(matrix, v.opts)
    return { label: v.label, metrics: classifyMeta(r.shares), final: r.shares[r.shares.length - 1] as readonly number[] }
  })
  void builds
  return { evolution, metrics, sensitivity }
}

export function formatMarkdown(r: MetaReport): string {
  const ids = r.builds.map((b) => b.id)
  const L: string[] = []
  L.push("# Issue #19 メタの自動対戦（10ビルド総当たり＋15世代メタ進化）")
  L.push("")
  L.push(`情報前提: 両席 ${r.infoRegime}（霧を守る ISMCTS ${r.iterations} 反復）。全情報 MCTS は不使用。`)
  L.push(`島: ${r.island}（無印 astral_none）。シード: ${r.baseSeed}〜${r.baseSeed + r.seeds - 1}（${r.seeds} seed × 2席 = 各組 ${r.gamesPerPair} 局、45組で計 ${r.totalGames} 局）。対角はミラーで 0.5 と定義（対局しない）。`)
  L.push(`実行コミット: ${r.commit}${r.elapsedSec === null ? "" : `。Stage 1 所要 ${r.elapsedSec.toFixed(0)} 秒`}。`)
  L.push("ビルド略号: P=pioneer_march（開拓の歩み）・F=forest_breaker（森裂き）・G=guild_charter（商業特許状）・A=arcane_archive（古書院）・L=field_logistics（野戦兵站）。")
  L.push("")
  L.push(`## 結論: ${r.metrics.verdictLine}`)
  L.push("")
  const fin = r.evolution.shares[r.evolution.shares.length - 1] as readonly number[]
  const order = fin.map((s, i) => [s, i] as const).sort((a, b) => b[0] - a[0])
  L.push(`15世代後の1位 ${ids[order[0]?.[1] ?? 0]}（${pct(r.metrics.finalTop1)}%）、上位3位 ${order.slice(0, 3).map(([, i]) => ids[i]).join("・")} で ${pct(r.metrics.finalTop3)}%。1位の入れ替わり ${r.metrics.leaderChanges} 回（後半5世代 ${r.metrics.lateLeaderChanges} 回）。`)
  L.push(`判定規則（実行前に固定）: 最終1位 ≥ ${VERDICT_RULE.convergeTop1Min * 100}% かつ後半${VERDICT_RULE.lateGenerations}世代で1位不変 → 一つに固まる／1位入れ替わり ≥ ${VERDICT_RULE.cycleLeaderChangesMin} 回かつ後半にも入れ替わり → 回り続ける／どちらでもない → 共存で止まる。`)
  L.push("")
  L.push("## Stage 1: 10×10 相性表（行ビルドのスコア%、勝ち1・引分0.5）")
  L.push("")
  L.push(`| 行＼列 | ${ids.join(" | ")} | 平均 |`)
  L.push(`| --- | ${ids.map(() => "---:").join(" | ")} | ---: |`)
  r.matrix.forEach((row, i) => {
    const avg = row.reduce((a, m, j) => (i === j ? a : a + m), 0) / (row.length - 1)
    L.push(`| ${ids[i]} | ${row.map((m, j) => (i === j ? "—" : pct(m))).join(" | ")} | ${pct(avg)} |`)
  })
  L.push("")
  L.push(`平均 = 対角を除く9組の単純平均。各セルは ${r.gamesPerPair} 局なので 1 局 = ${(100 / r.gamesPerPair).toFixed(1)} 点刻み、標準誤差は最大で約 ${(50 / Math.sqrt(r.gamesPerPair)).toFixed(0)} 点。`)
  L.push("")
  L.push(`決着の内訳（全 ${r.totalGames} 局）: ${Object.entries(r.reasons).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k} ${v}`).join(" / ")}`)
  L.push("")
  L.push(`## Stage 2: 15世代のシェア推移（%、η=${r.eta}、相手 = 直近${HISTORY_WINDOW}世代平均、期待値更新）`)
  L.push("")
  L.push(`| 世代 | ${ids.join(" | ")} | 1位 | 上位1 | 上位3 |`)
  L.push(`| ---: | ${ids.map(() => "---:").join(" | ")} | --- | ---: | ---: |`)
  r.evolution.shares.forEach((s, g) => {
    const sorted = [...s].sort((a, b) => b - a)
    const lead = g === 0 ? "—" : (ids[argmax(s)] as string)
    L.push(`| ${g} | ${s.map(pct).join(" | ")} | ${lead} | ${pct(sorted[0] as number)} | ${pct((sorted[0] as number) + (sorted[1] as number) + (sorted[2] as number))} |`)
  })
  L.push("")
  L.push(`最大シェア ${pct(r.metrics.maxShare)}%（${ids[r.metrics.maxShareBuild]}）、最小シェア ${pct(r.metrics.minShare)}%（1〜15世代）。後半5世代の分布の変化量（L1）${r.metrics.lateL1Drift.toFixed(3)}。`)
  L.push("")
  L.push("## 感度（同じ相性表で更新規則だけ変える）")
  L.push("")
  L.push("| 条件 | 判定 | 最終1位 | 上位1 | 上位3 | 1位入替 | 後半入替 |")
  L.push("| --- | --- | --- | ---: | ---: | ---: | ---: |")
  for (const s of [{ label: `既定 η=${r.eta}`, metrics: r.metrics, final: fin }, ...r.sensitivity]) {
    L.push(`| ${s.label} | ${s.metrics.verdictLine} | ${ids[argmax(s.final)]} | ${pct(s.metrics.finalTop1)} | ${pct(s.metrics.finalTop3)} | ${s.metrics.leaderChanges} | ${s.metrics.lateLeaderChanges} |`)
  }
  L.push("")
  L.push(`再現: \`${r.command}\``)
  return `${L.join("\n")}\n`
}

// ---- CLI ----

function argValue(args: readonly string[], name: string): string | undefined {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}

async function runChild(script: string, args: readonly string[]): Promise<GameRecord[]> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [script, ...args], { stdio: ["ignore", "pipe", "inherit"] })
    let out = ""
    child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString("utf8")))
    child.on("error", reject)
    child.on("close", (code) => (code === 0 ? resolvePromise(JSON.parse(out) as GameRecord[]) : reject(new Error(`子プロセスが失敗: ${code}`))))
  })
}

async function commitOf(): Promise<string> {
  return new Promise((res) => {
    const c = spawn("git", ["rev-parse", "--short", "HEAD"], { stdio: ["ignore", "pipe", "ignore"] })
    let out = ""
    c.stdout.on("data", (d: Buffer) => (out += d.toString("utf8")))
    c.on("close", () => res(out.trim() || "unknown"))
    c.on("error", () => res("unknown"))
  })
}

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const seeds = Number(argValue(args, "--seeds") ?? DEFAULT_SEEDS)
  const baseSeed = Number(argValue(args, "--base-seed") ?? DEFAULT_BASE_SEED)
  const iterations = Number(argValue(args, "--iterations") ?? DEFAULT_ITERATIONS)
  const jobs = Number(argValue(args, "--jobs") ?? Math.max(1, cpus().length - 2))
  const eta = Number(argValue(args, "--eta") ?? DEFAULT_ETA)
  const out = argValue(args, "--out")
  const matrixFile = argValue(args, "--matrix")
  const builds = enumerateBuilds()

  // 子プロセス: 1組（行・列・行の席）を seeds 局回して JSON を stdout へ。
  const cell = argValue(args, "--cell")
  if (cell !== undefined) {
    const [row, col, seat] = cell.split(":") as [string, string, PlayerId]
    const games: GameRecord[] = []
    for (let s = 0; s < seeds; s++) {
      const g = playMetaGame(builds[Number(row)] as Build, builds[Number(col)] as Build, baseSeed + s, seat, iterations)
      games.push({ row: Number(row), col: Number(col), ...g })
    }
    process.stdout.write(JSON.stringify(games))
    return
  }

  const command = ["node scripts/balance-research/meta-evolution.ts", ...args].join(" ")
  let games: GameRecord[]
  let elapsedSec: number | null = null
  let commit: string
  let meta = { seeds, baseSeed, iterations }
  if (matrixFile !== undefined) {
    const prev = JSON.parse(readFileSync(resolve(matrixFile), "utf8")) as { games: GameRecord[]; seeds: number; baseSeed: number; iterations: number; commit: string }
    games = prev.games
    commit = prev.commit
    meta = { seeds: prev.seeds, baseSeed: prev.baseSeed, iterations: prev.iterations }
  } else {
    commit = await commitOf()
    const script = fileURLToPath(import.meta.url)
    const tasks: { row: number; col: number; seat: PlayerId }[] = []
    for (let i = 0; i < builds.length; i++) for (let j = i + 1; j < builds.length; j++) for (const seat of ["A", "B"] as const) tasks.push({ row: i, col: j, seat })
    const results: GameRecord[][] = new Array(tasks.length)
    let next = 0
    let done = 0
    const started = performance.now()
    await Promise.all(
      Array.from({ length: Math.max(1, Math.min(jobs, tasks.length)) }, async () => {
        while (next < tasks.length) {
          const index = next++
          const t = tasks[index] as (typeof tasks)[number]
          results[index] = await runChild(script, ["--cell", `${t.row}:${t.col}:${t.seat}`, "--seeds", String(seeds), "--base-seed", String(baseSeed), "--iterations", String(iterations)])
          done++
          process.stderr.write(`\r  ${done}/${tasks.length} 条件（${((performance.now() - started) / 1000).toFixed(0)} 秒）`)
        }
      }),
    )
    process.stderr.write("\n")
    elapsedSec = (performance.now() - started) / 1000
    games = results.flat()
  }
  const matrix = buildMatrix(builds.length, games)
  const reasons: Record<string, number> = {}
  for (const g of games) reasons[g.victoryReason] = (reasons[g.victoryReason] ?? 0) + 1
  const { evolution, metrics, sensitivity } = analyze(builds, matrix, eta, meta.baseSeed)
  const report: MetaReport = {
    infoRegime: INFO_REGIME,
    island: ISLAND.id,
    iterations: meta.iterations,
    baseSeed: meta.baseSeed,
    seeds: meta.seeds,
    gamesPerPair: meta.seeds * 2,
    totalGames: games.length,
    commit,
    command,
    elapsedSec,
    builds,
    matrix,
    reasons,
    eta,
    evolution,
    metrics,
    sensitivity,
  }
  const md = formatMarkdown(report)
  process.stdout.write(md)
  if (out !== undefined) {
    const path = resolve(out)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, md)
    writeFileSync(path.replace(/\.md$/, ".json"), `${JSON.stringify({ ...report, games }, null, 2)}\n`)
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main()
}
