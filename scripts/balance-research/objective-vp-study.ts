// Issue #9: お題の加算 VP の比較（お題を狙う AI と、拡張だけの AI を同じシードで比べる）。
//
// 使い方（リポジトリの根から。Node 24。逐次実行）:
//   node scripts/balance-research/objective-vp-study.ts                         # 標準（astral_sanctuary、100 seed × 2席 = N=200、VP 候補 8,12,16,20）
//   node scripts/balance-research/objective-vp-study.ts --seeds 50 --vp 12      # 現行値だけ・N=100
//   node scripts/balance-research/objective-vp-study.ts --check-islands ferro_cogs,spore_veins   # 参考島の現行値の表を足す（既定でこの2島）
//   node scripts/balance-research/objective-vp-study.ts --verify                # 対局ループが playSimMatch と同じ棋譜になることだけ確かめる
//   node scripts/balance-research/objective-vp-study.ts --out scripts/balance-research/results/issue-9-objective-vp.md --json scripts/balance-research/results/issue-9-objective-vp.json
//
// 情報前提（InfoRegime）: observation_only_fog_on（霧あり・観測射影のみ）。noisy-heuristic 同士（balanced）、無印文明。
//
// 標準の対戦条件（#7 / M17-D02）: 評価対象 x を A 席 / B 席に置く M14 型の席交換対。
//   searchSeed = deriveSearchSeed(SEARCH_SALT, seed)、x=B の局は swapSearchStreams: true。
//
// 比べ方（お題固定）:
//   - 腕 P（お題を狙う）: x は pursueObjective: true。腕 N（拡張だけ）: x は pursueObjective: false。相手はどちらも false。
//   - T3 の抽選はそのまま行い（ゲーム内の乱数の消費は現行と同じ）、x に提示された候補だけを対象のお題 1 枚に差し替える。
//     x は必ず対象のお題を選ぶ。相手の候補は差し替えない（相手は現行プールから通常どおり選ぶ）。
//   - VP 候補は、そのお題 ID のカード（x と相手の両方）の加算 VP を書き換えて試す（objectives.ts の個別 vpBonus と同じ効果）。
//     AI の狙う強さ（加算 VP / 12 倍）もこれに連動する。
//   - 差し替えはこのスクリプトの対局ループの中だけで行い、src/ には手を入れない。対局ループは playSimMatch の
//     noisy-heuristic 経路と同じ手順で、差し替えなしなら playSimMatch と棋譜が一致することを毎回の実行の先頭で確かめる。
//
// 集計: 各お題 × VP 候補で、同じシード・同じ席の P と N の対を比べる。
//   達成率 = P で x のお題が達成された割合。加算VP = P での x のお題 VP の平均（達成しなかった局は 0）。
//   拡張だけとのVP差 = （P の x の VP 合計）−（N の x の VP 合計）の対ごとの差の平均・中央値。
//   勝率の差 = P の x の勝率 − N の x の勝率（pt）。95%CI は対ごとの差の正規近似。
//
// 自動決定（各お題）:
//   合格 = P の勝率 ≤ 65% かつ 勝率の差 ≤ +12pt かつ（勝率の差 ≥ +2pt または 達成局の平均VP差 > 0）。
//   現行 12 が合格なら「このまま」。12 が不合格で合格の候補があれば、12 に最も近い合格候補（同距離なら小さい方）を採る。
//   どの候補も合格しなければ「このまま」（加算 VP では調整できない）として理由を添える。
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import type { AiCommand, AiDecision, AiDecisionContext, AiProfile } from "../../src/core/ai.ts"
import { stepAiPlayer } from "../../src/core/ai-runner.ts"
import { applyCommand, createInitialStateFromIsland, endPlayerTurn } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { getCoreIslandManifest } from "../../src/core/islands/index.ts"
import type { IslandId } from "../../src/core/islands/index.ts"
import { DEFAULT_OBJECTIVE_POOL, instantiateObjectiveCard } from "../../src/core/objectives.ts"
import { initRngState } from "../../src/core/rng.ts"
import type { ObjectiveCard, ObjectiveId, PlayerId, TileId, VictoryReason } from "../../src/core/types.ts"
import { decideNoisyHeuristicCommand, MAX_TOTAL_STEPS, playSimMatch } from "../../src/sim/policies.ts"
import type { RuleSweepVariant, SimIslandSpec } from "../../src/sim/types.ts"
import { deriveSearchSeed } from "./lib/m14-balance-stats.ts"

/** Issue #9 の新規帯（#27 の 20400000〜・#7 の 20410000〜20412199・#8 の 20420000〜 と重ならない）。 */
export const DEFAULT_BASE_SEED = 20430000
export const DEFAULT_SEEDS = 100
export const DEFAULT_SEARCH_SALT = 0x9b1e0009
export const DEFAULT_VP_CANDIDATES = [8, 12, 16, 20] as const
export const CURRENT_VP = 12
export const OBJECTIVE_IDS = ["defeat", "reach", "capture", "elite_few"] as const satisfies readonly ObjectiveId[]
const PROFILE: AiProfile = "balanced"
const VERIFY_SEEDS = 6

// policies.ts の独立ストリームのマスク（非公開定数の写し。--verify と毎回の先頭検査で一致を確かめる）。
const AI_STREAM_MASK_A = 0x9e3779b9
const AI_STREAM_MASK_B = 0x85ebca6b

const OBJECTIVE_LABELS: Readonly<Record<string, string>> = { defeat: "撃破", reach: "到達", capture: "奪取", elite_few: "少数精鋭" }

const VERIFY_VARIANT: RuleSweepVariant = Object.freeze({
  id: "issue9-verify",
  group: "custom",
  label: "issue9 verify",
  description: "島マニフェスト標準ルール（霧あり）",
  fogEnabled: true,
  configOverrides: {},
})

export interface MatchSpec {
  readonly island: SimIslandSpec
  readonly seed: number
  readonly subject: PlayerId
  readonly pursue: boolean
  /** x に提示する候補を差し替えるお題（null なら差し替えない）。 */
  readonly forced: ObjectiveId | null
  /** お題 ID ごとの加算 VP の上書き（両勢力のカードに効く）。 */
  readonly vpOverride: Readonly<Partial<Record<string, number>>>
  readonly searchSalt: number
}

export interface MatchOutcome {
  readonly winner: EngineState["winner"]
  readonly victoryReason: VictoryReason
  readonly turns: number
  readonly xVp: number
  readonly oppVp: number
  readonly xChosen: string | null
  readonly xCompleted: boolean
  readonly xObjectiveVp: number
  readonly oppObjectiveVp: number
  readonly commands: readonly AiCommand[]
}

function applyAi(state: EngineState, command: AiCommand) {
  return command.kind === "EndPlayerTurn" ? endPlayerTurn(state) : applyCommand(state, command)
}

function closingCommand(state: EngineState): AiCommand {
  if (state.phase === "RuinsRewardChoice") return { kind: "ChooseRuinsReward", choiceIndex: 0 }
  if (state.phase === "ObjectiveChoice") return { kind: "ChooseObjective", choiceIndex: 0 }
  return { kind: "EndPlayerTurn" }
}

/** T3 の提示候補を差し替える（x は対象お題 1 枚、加算 VP の上書きは両勢力）。 */
function rewriteObjectiveChoice(state: EngineState, spec: MatchSpec): EngineState {
  const pending = state.pendingObjectiveChoice
  if (state.phase !== "ObjectiveChoice" || pending === undefined || pending === null) return state
  let candidates: readonly ObjectiveCard[] = pending.candidates
  if (spec.forced !== null && pending.player === spec.subject) {
    const def = DEFAULT_OBJECTIVE_POOL.find((d) => d.id === spec.forced)
    if (def === undefined) throw new RangeError(`不明なお題: ${spec.forced}`)
    candidates = [instantiateObjectiveCard(def, state.board, pending.player, state.config)]
  }
  const withVp = candidates.map((c) => {
    const vp = spec.vpOverride[c.id]
    return vp === undefined || vp === c.vpBonus ? c : Object.freeze({ ...c, vpBonus: vp })
  })
  if (withVp.length === pending.candidates.length && withVp.every((c, i) => c === pending.candidates[i])) return state
  return Object.freeze({
    ...state,
    pendingObjectiveChoice: Object.freeze({ ...pending, candidates: Object.freeze(withVp) }),
  }) as EngineState
}

/**
 * playSimMatch の noisy-heuristic 経路（独立ストリーム・searchSeed 指定）と同じ手順の対局ループ。
 * 違いは ObjectiveChoice の局面で rewriteObjectiveChoice を挟むことだけ。
 */
export function playObjectiveMatch(spec: MatchSpec): MatchOutcome {
  const { island, seed, subject } = spec
  let state = createInitialStateFromIsland(island.manifest, { civA: island.civA, civB: island.civB, rngSeed: seed })
  const searchSeed = deriveSearchSeed(spec.searchSalt, seed)
  const swap = subject === "B"
  const aiRng: Record<PlayerId, number> = {
    A: initRngState((searchSeed ^ (swap ? AI_STREAM_MASK_B : AI_STREAM_MASK_A)) >>> 0),
    B: initRngState((searchSeed ^ (swap ? AI_STREAM_MASK_A : AI_STREAM_MASK_B)) >>> 0),
  }
  const noisyDecide =
    (player: PlayerId) =>
    (context: AiDecisionContext, profile: AiProfile): AiDecision => {
      const out = decideNoisyHeuristicCommand(context, profile, aiRng[player])
      aiRng[player] = out.nextRngState
      return out.decision
    }
  const commands: AiCommand[] = []
  let blocked: readonly TileId[] = []
  let blockedKey = ""
  while (state.status === "Playing" && commands.length < MAX_TOTAL_STEPS) {
    state = rewriteObjectiveChoice(state, spec)
    const player = state.activePlayer
    const key = `${state.turn}${player}`
    if (key !== blockedKey) {
      blocked = []
      blockedKey = key
    }
    const out = stepAiPlayer(state, {
      profile: PROFILE,
      blockedUnexploredTiles: blocked,
      decide: noisyDecide(player),
      ...(spec.pursue && player === subject ? { pursueObjective: true } : {}),
    })
    if (!out.advanced || out.decision === null) break
    blocked = out.blockedUnexploredTiles
    commands.push(out.decision.command)
    state = out.state
  }
  if (state.status === "Playing") {
    const remainingTurns = Math.max(1, state.config.maxTurns - state.turn + 1)
    const hardLimit = commands.length + Math.max(64, remainingTurns * 2 + state.pendingRuinsChoices.length + 16)
    while (state.status === "Playing" && commands.length < hardLimit) {
      state = rewriteObjectiveChoice(state, spec)
      const command = closingCommand(state)
      const result = applyAi(state, command)
      if (!result.ok) throw new Error(`強制終了の手が拒否された: ${result.reason}`)
      commands.push(command)
      state = result.state
    }
  }
  if (state.status !== "Finished") throw new Error("未決着の局が残った")
  const opp: PlayerId = subject === "A" ? "B" : "A"
  return {
    winner: state.winner,
    victoryReason: state.victoryReason,
    turns: state.turn,
    xVp: state.vpBreakdown?.[subject].total ?? 0,
    oppVp: state.vpBreakdown?.[opp].total ?? 0,
    xChosen: state.objectives?.[subject].chosen?.id ?? null,
    xCompleted: state.objectives?.[subject].completed ?? false,
    xObjectiveVp: state.vpBreakdown?.[subject].objectives ?? 0,
    oppObjectiveVp: state.vpBreakdown?.[opp].objectives ?? 0,
    commands,
  }
}

/** 差し替えなしのループが playSimMatch と同じ棋譜・勝者になるか（狙う／狙わない × 両席）。 */
export function verifyLoopMatchesPlaySimMatch(island: SimIslandSpec, baseSeed: number, seeds: number, searchSalt: number): string[] {
  const lines: string[] = []
  for (let i = 0; i < seeds; i++) {
    const seed = baseSeed + i
    for (const subject of ["A", "B"] as const) {
      for (const pursue of [false, true]) {
        const mine = playObjectiveMatch({ island, seed, subject, pursue, forced: null, vpOverride: {}, searchSalt })
        const ref = playSimMatch({
          island,
          variant: VERIFY_VARIANT,
          seed,
          policyA: "noisy-heuristic",
          policyB: "noisy-heuristic",
          profileA: PROFILE,
          profileB: PROFILE,
          searchSeed: deriveSearchSeed(searchSalt, seed),
          swapSearchStreams: subject === "B",
          collectStats: true,
          ...(pursue ? { heuristicPursueObjective: { [subject]: true } } : {}),
        })
        if (ref.infoRegime !== "observation_only_fog_on") throw new Error(`情報前提が違う: ${ref.infoRegime}`)
        const same = JSON.stringify(ref.commands) === JSON.stringify(mine.commands) && ref.winner === mine.winner
        if (!same) throw new Error(`対局ループが playSimMatch と一致しない: seed=${seed} x=${subject} pursue=${pursue}`)
        lines.push(`seed=${seed} x=${subject} pursue=${pursue}: 一致（${mine.commands.length}手・${mine.winner}）`)
      }
    }
  }
  return lines
}

// ---- 集計 ----

export interface ArmGame {
  readonly seed: number
  readonly subject: PlayerId
  readonly p: MatchOutcome
  readonly n: MatchOutcome
}

export interface CellSummary {
  readonly islandId: IslandId
  readonly objective: string
  readonly vp: number
  readonly games: number
  readonly forcedOk: number
  /** T3 の選択前に決着した局（x のお題なし）。 */
  readonly preT3: number
  readonly achievePct: number
  readonly achievePctN: number
  readonly avgObjectiveVp: number
  readonly vpDiffMean: number
  readonly vpDiffMedian: number
  readonly vpDiffMeanAchieved: number | null
  readonly winPctP: number
  readonly winPctN: number
  readonly winDiffPt: number
  readonly winDiffCi95: readonly [number, number]
  readonly scorePctP: number
  readonly reasonsP: Readonly<Record<string, number>>
  readonly reasonsN: Readonly<Record<string, number>>
  readonly samples: readonly { seed: number; subject: PlayerId; pWin: boolean; nWin: boolean; achieved: boolean; vpDiff: number }[]
}

const won = (o: MatchOutcome, x: PlayerId): boolean => o.winner === (x === "A" ? "WinnerA" : "WinnerB")
const isDraw = (o: MatchOutcome): boolean => o.winner === "Draw" || o.winner === "NoWinner"
const round1 = (v: number): number => Math.round(v * 10) / 10
const mean = (xs: readonly number[]): number => (xs.length === 0 ? 0 : xs.reduce((s, v) => s + v, 0) / xs.length)
function median(xs: readonly number[]): number {
  if (xs.length === 0) return 0
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2
}

export function runCell(
  island: SimIslandSpec,
  objective: ObjectiveId | null,
  vp: number,
  baseSeed: number,
  seeds: number,
  searchSalt: number,
): CellSummary {
  const vpOverride: Partial<Record<string, number>> = objective === null ? {} : { [objective]: vp }
  const games: ArmGame[] = []
  for (let i = 0; i < seeds; i++) {
    const seed = baseSeed + i
    for (const subject of ["A", "B"] as const) {
      const base = { island, seed, subject, forced: objective, vpOverride, searchSalt }
      games.push({ seed, subject, p: playObjectiveMatch({ ...base, pursue: true }), n: playObjectiveMatch({ ...base, pursue: false }) })
    }
  }
  // T3 の選択前に決着した局は x のお題がない（両腕とも同じ棋譜）。それ以外で対象と違うお題になっていたら固定の失敗。
  const forcedOk = games.filter((g) => objective === null || (g.p.xChosen === objective && g.n.xChosen === objective)).length
  const preT3 = games.filter((g) => g.p.xChosen === null && g.n.xChosen === null).length
  if (objective !== null && forcedOk + preT3 !== games.length) throw new Error(`お題の固定に失敗した局がある: ${objective} ${forcedOk}/${games.length}`)
  const vpDiffs = games.map((g) => g.p.xVp - g.n.xVp)
  const achievedDiffs = games.filter((g) => g.p.xCompleted).map((g) => g.p.xVp - g.n.xVp)
  const winDiffs = games.map((g) => (won(g.p, g.subject) ? 1 : 0) - (won(g.n, g.subject) ? 1 : 0))
  const dMean = mean(winDiffs)
  const dSd = Math.sqrt(mean(winDiffs.map((d) => (d - dMean) ** 2)) * (winDiffs.length / Math.max(1, winDiffs.length - 1)))
  const half = (1.96 * dSd) / Math.sqrt(winDiffs.length)
  const reasons = (pick: (g: ArmGame) => MatchOutcome): Record<string, number> => {
    const r: Record<string, number> = {}
    for (const g of games) {
      const o = pick(g)
      const k = o.winner === (g.subject === "A" ? "WinnerA" : "WinnerB") ? `x:${o.victoryReason}` : isDraw(o) ? "draw" : `opp:${o.victoryReason}`
      r[k] = (r[k] ?? 0) + 1
    }
    return r
  }
  return {
    islandId: island.manifest.islandId as IslandId,
    objective: objective ?? "natural",
    vp,
    games: games.length,
    forcedOk,
    preT3,
    achievePct: round1((100 * games.filter((g) => g.p.xCompleted).length) / games.length),
    achievePctN: round1((100 * games.filter((g) => g.n.xCompleted).length) / games.length),
    avgObjectiveVp: round1(mean(games.map((g) => g.p.xObjectiveVp))),
    vpDiffMean: round1(mean(vpDiffs)),
    vpDiffMedian: round1(median(vpDiffs)),
    vpDiffMeanAchieved: achievedDiffs.length === 0 ? null : round1(mean(achievedDiffs)),
    winPctP: round1((100 * games.filter((g) => won(g.p, g.subject)).length) / games.length),
    winPctN: round1((100 * games.filter((g) => won(g.n, g.subject)).length) / games.length),
    winDiffPt: round1(100 * dMean),
    winDiffCi95: [round1(100 * (dMean - half)), round1(100 * (dMean + half))],
    scorePctP: round1((100 * mean(games.map((g) => (won(g.p, g.subject) ? 1 : isDraw(g.p) ? 0.5 : 0)))) / 1),
    reasonsP: reasons((g) => g.p),
    reasonsN: reasons((g) => g.n),
    samples: games.map((g, i) => ({
      seed: g.seed,
      subject: g.subject,
      pWin: won(g.p, g.subject),
      nWin: won(g.n, g.subject),
      achieved: g.p.xCompleted,
      vpDiff: vpDiffs[i],
    })),
  }
}

// ---- 自動決定 ----

export const WIN_DIFF_MIN = 2
export const WIN_DIFF_MAX = 12
export const WIN_RATE_MAX = 65

export function passes(c: CellSummary): boolean {
  return c.winPctP <= WIN_RATE_MAX && c.winDiffPt <= WIN_DIFF_MAX && (c.winDiffPt >= WIN_DIFF_MIN || (c.vpDiffMeanAchieved ?? 0) > 0)
}

export interface Decision {
  readonly objective: string
  readonly adopted: number
  readonly verdict: "上げる" | "下げる" | "このまま"
  readonly reason: string
}

function describe(c: CellSummary): string {
  return `勝率の差 ${c.winDiffPt >= 0 ? "+" : ""}${c.winDiffPt}pt・P勝率 ${c.winPctP}%・達成局の平均VP差 ${c.vpDiffMeanAchieved ?? "—"}`
}

export function decide(objective: string, cells: readonly CellSummary[]): Decision {
  const current = cells.find((c) => c.vp === CURRENT_VP)
  if (current === undefined) throw new Error(`現行 ${CURRENT_VP} の計測がない: ${objective}`)
  if (passes(current)) return { objective, adopted: CURRENT_VP, verdict: "このまま", reason: `現行12で基準内（${describe(current)}）` }
  const ok = cells.filter(passes).sort((a, b) => Math.abs(a.vp - CURRENT_VP) - Math.abs(b.vp - CURRENT_VP) || a.vp - b.vp)
  if (ok.length === 0) {
    return {
      objective,
      adopted: CURRENT_VP,
      verdict: "このまま",
      reason: `どの候補も基準外で加算VPでは調整できない（12: ${describe(current)}）`,
    }
  }
  const pick = ok[0]
  return {
    objective,
    adopted: pick.vp,
    verdict: pick.vp > CURRENT_VP ? "上げる" : "下げる",
    reason: `12は基準外（${describe(current)}）、${pick.vp}で基準内（${describe(pick)}）`,
  }
}

// ---- 出力 ----

function fmtSigned(v: number): string {
  return `${v >= 0 ? "+" : ""}${v}`
}

function tableHeader(): string[] {
  return [
    "| お題 | 加算VP | N | 達成率（狙う） | 達成率（拡張だけ） | 加算VP（平均） | 拡張だけとのVP差 平均 / 中央値 | 達成局の平均VP差 | 勝率 狙う / 拡張だけ | 勝率の差［95%CI］ |",
    "|---|---|---|---|---|---|---|---|---|---|",
  ]
}

function tableRow(c: CellSummary): string {
  return `| ${OBJECTIVE_LABELS[c.objective] ?? "現行プール（自然選択）"}（\`${c.objective}\`） | ${c.vp} | ${c.games} | ${c.achievePct}% | ${c.achievePctN}% | ${c.avgObjectiveVp} | ${fmtSigned(c.vpDiffMean)} / ${fmtSigned(c.vpDiffMedian)} | ${c.vpDiffMeanAchieved === null ? "—" : fmtSigned(c.vpDiffMeanAchieved)} | ${c.winPctP}% / ${c.winPctN}% | ${fmtSigned(c.winDiffPt)}pt［${c.winDiffCi95[0]}, ${c.winDiffCi95[1]}］ |`
}

interface CliOptions {
  island: IslandId
  checkIslands: IslandId[]
  seeds: number
  baseSeed: number
  vps: number[]
  objectives: ObjectiveId[]
  searchSalt: number
  verify: boolean
  out?: string
  json?: string
}

function parseArgs(argv: readonly string[]): CliOptions {
  const o: CliOptions = {
    island: "astral_sanctuary",
    checkIslands: ["ferro_cogs", "spore_veins"],
    seeds: DEFAULT_SEEDS,
    baseSeed: DEFAULT_BASE_SEED,
    vps: [...DEFAULT_VP_CANDIDATES],
    objectives: [...OBJECTIVE_IDS],
    searchSalt: DEFAULT_SEARCH_SALT,
    verify: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const next = (): string => {
      const v = argv[++i]
      if (v === undefined) throw new RangeError(`${a} の値がない`)
      return v
    }
    if (a === "--island") o.island = next() as IslandId
    else if (a === "--check-islands") o.checkIslands = next().split(",").filter((s) => s !== "" && s !== "none") as IslandId[]
    else if (a === "--seeds") o.seeds = Number(next())
    else if (a === "--seed") o.baseSeed = Number(next())
    else if (a === "--vp") o.vps = next().split(",").map(Number)
    else if (a === "--objectives") o.objectives = next().split(",") as ObjectiveId[]
    else if (a === "--search-salt") o.searchSalt = Number(next())
    else if (a === "--verify") o.verify = true
    else if (a === "--out") o.out = next()
    else if (a === "--json") o.json = next()
    else throw new RangeError(`不明な引数: ${a}`)
  }
  if (!o.vps.includes(CURRENT_VP)) o.vps.push(CURRENT_VP)
  o.vps.sort((a, b) => a - b)
  return o
}

function islandSpec(islandId: IslandId): SimIslandSpec {
  const manifest = getCoreIslandManifest(islandId)
  const civ = Object.keys(manifest.ruleset.civilizations)[0]
  if (manifest.ruleset.baseConfig.fogEnabled !== true) throw new Error(`${islandId} は霧なし`)
  if (manifest.ruleset.baseConfig.objectivesEnabled !== true) throw new Error(`${islandId} はお題なし`)
  return { manifest, civA: civ, civB: civ }
}

function main(): void {
  const opts = parseArgs(process.argv.slice(2))
  const started = Date.now()
  const main = islandSpec(opts.island)
  const verifyLines = verifyLoopMatchesPlaySimMatch(main, opts.baseSeed, opts.verify ? 20 : VERIFY_SEEDS, opts.searchSalt)
  if (opts.verify) {
    console.log(verifyLines.join("\n"))
    console.log(`対局ループは playSimMatch と一致（${verifyLines.length}局）`)
    return
  }
  const lines: string[] = []
  lines.push("# Issue #9 お題の加算 VP 比較")
  lines.push("")
  lines.push("情報前提: 観測のみ（`observation_only_fog_on`、霧あり遵守・非チート）。`noisy-heuristic` 同士（`balanced`）、無印文明。")
  lines.push(
    `シード: ${opts.baseSeed}〜${opts.baseSeed + opts.seeds - 1}（${opts.seeds} seed × 2席 = N=${opts.seeds * 2}）、M14 型席交換（\`searchSeed = deriveSearchSeed(0x${opts.searchSalt.toString(16)}, seed)\`、x=B の局は \`swapSearchStreams: true\`）。`,
  )
  lines.push("N には T3 の選択前に決着した局（両腕で同じ棋譜、x のお題なし）を含む。件数は JSON の `preT3`。")
  lines.push(`対局ループの一致確認: 差し替えなしで playSimMatch と棋譜一致（${verifyLines.length}局）。`)
  lines.push("")

  const mainCells: CellSummary[] = []
  const natural = runCell(main, null, CURRENT_VP, opts.baseSeed, opts.seeds, opts.searchSalt)
  for (const obj of opts.objectives) {
    for (const vp of opts.vps) {
      mainCells.push(runCell(main, obj, vp, opts.baseSeed, opts.seeds, opts.searchSalt))
      console.error(`${opts.island} ${obj} vp=${vp} 完了（${Math.round((Date.now() - started) / 1000)}s）`)
    }
  }
  lines.push(`## ${opts.island}: 現行（加算VP ${CURRENT_VP}）`)
  lines.push("")
  lines.push(...tableHeader())
  for (const c of mainCells.filter((c) => c.vp === CURRENT_VP)) lines.push(tableRow(c))
  lines.push(tableRow(natural))
  lines.push("")
  lines.push(`## ${opts.island}: VP 候補の比較（同じシード）`)
  lines.push("")
  lines.push(...tableHeader())
  for (const c of mainCells) lines.push(tableRow(c))
  lines.push("")
  const decisions = opts.objectives.map((obj) => decide(obj, mainCells.filter((c) => c.objective === obj)))
  lines.push("## 自動決定")
  lines.push("")
  lines.push(`基準: P 勝率 ≤ ${WIN_RATE_MAX}% かつ 勝率の差 ≤ +${WIN_DIFF_MAX}pt かつ（勝率の差 ≥ +${WIN_DIFF_MIN}pt または 達成局の平均VP差 > 0）。`)
  lines.push("")
  lines.push("| お題 | 判定 | 採択値 | 理由 |")
  lines.push("|---|---|---|---|")
  for (const d of decisions) lines.push(`| ${OBJECTIVE_LABELS[d.objective]}（\`${d.objective}\`） | ${d.verdict} | ${d.adopted} | ${d.reason} |`)
  lines.push("")

  const checkCells: CellSummary[] = []
  for (const id of opts.checkIslands) {
    const spec = islandSpec(id)
    lines.push(`## 参考: ${id}（現行 ${CURRENT_VP}）`)
    lines.push("")
    lines.push(...tableHeader())
    for (const obj of opts.objectives) {
      const c = runCell(spec, obj, CURRENT_VP, opts.baseSeed, opts.seeds, opts.searchSalt)
      checkCells.push(c)
      lines.push(tableRow(c))
      console.error(`${id} ${obj} 完了（${Math.round((Date.now() - started) / 1000)}s）`)
    }
    lines.push("")
  }

  // 手動試遊の推奨シード: 現行 12 で、x=A の局のうち「狙う」で達成して勝ち、「拡張だけ」で負けた局（なければ達成した局）。
  lines.push("## 手動比較の推奨シード（現行 12、x=A）")
  lines.push("")
  lines.push("| お題 | シード | 狙う: 達成 / 勝敗 | 拡張だけ: 勝敗 | VP差 |")
  lines.push("|---|---|---|---|---|")
  for (const obj of opts.objectives) {
    const c = mainCells.find((m) => m.objective === obj && m.vp === CURRENT_VP)
    if (c === undefined) continue
    const a = c.samples.filter((s) => s.subject === "A")
    const pick = a.find((s) => s.achieved && s.pWin && !s.nWin) ?? a.find((s) => s.achieved) ?? a[0]
    lines.push(
      `| ${OBJECTIVE_LABELS[obj]} | ${pick.seed} | ${pick.achieved ? "達成" : "未達"} / ${pick.pWin ? "勝ち" : "負け・引分"} | ${pick.nWin ? "勝ち" : "負け・引分"} | ${fmtSigned(pick.vpDiff)} |`,
    )
  }
  lines.push("")
  lines.push(`所要: ${Math.round((Date.now() - started) / 1000)}s`)
  const text = lines.join("\n") + "\n"
  console.log(text)
  if (opts.out !== undefined) {
    mkdirSync(dirname(resolve(opts.out)), { recursive: true })
    writeFileSync(resolve(opts.out), text)
  }
  if (opts.json !== undefined) {
    const strip = (c: CellSummary) => ({ ...c, samples: undefined })
    mkdirSync(dirname(resolve(opts.json)), { recursive: true })
    writeFileSync(
      resolve(opts.json),
      JSON.stringify(
        { options: opts, infoRegime: "observation_only_fog_on", natural: strip(natural), cells: mainCells.map(strip), checks: checkCells.map(strip), decisions },
        null,
        2,
      ) + "\n",
    )
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) main()
