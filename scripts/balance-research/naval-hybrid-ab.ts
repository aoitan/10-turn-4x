// 海路全軍突撃（naval）と 隘路1体陸路拡張＋海路突撃（naval_hybrid）の 3島 A/B 比較シミュレーション。
//
// 使い方（リポジトリの根から。Node 24。逐次実行で 1 局およそ 10〜15ms）:
//   node scripts/balance-research/naval-hybrid-ab.ts                                   # Issue #8 標準（20420000〜、200 seed × 2席 = N=400、M14 型席交換）
//   node scripts/balance-research/naval-hybrid-ab.ts --seeds 40 --seed 20261220 --stream shared   # 12/20（b18b99b）の N=80 比較の再現
//   node scripts/balance-research/naval-hybrid-ab.ts --islands astral_sanctuary,spore_veins,ferro_cogs --opponents economic,balanced
//   node scripts/balance-research/naval-hybrid-ab.ts --out scripts/balance-research/results/issue-8-naval-hybrid.md --json scripts/balance-research/results/issue-8-naval-hybrid.json
//
// 情報前提（InfoRegime）:
//   既定は noisy-heuristic 同士（observation_only_fog_on: 霧あり遵守・観測射影のみ）。全局で result.infoRegime と席別の seatInfoRegimes を検査する。
//   各対戦は同一シード群に対して席交換の対（評価対象 x を A 席 / B 席に置く 2 局）で実行し、x のスコアで判定する。
//
// 探索乱数（--stream）:
//   - m14（既定。#7 / M17-D02 の標準）: searchSeed = deriveSearchSeed(--search-salt, seed)。x=B の局は swapSearchStreams: true。
//   - shared（旧既定）: searchSeed なし（seed ^ 0x9e3779b9 の単一ストリームを両席で共有）。12/20 の比較と同じ。
//
// 首都陥落の経路（海路／陸路）の判定ルール（決定論。棋譜の再生から求める）:
//   決着が CapitalFall の局で、終局状態で敗者の首都マスに立っている勝者の部隊（＝手番終了の領有①で首都を奪った部隊）を「陥落部隊」とする。
//   陥落部隊のうち 1 体でも、出現（初期配置・徴兵）から終局までのいずれかの局面で海マス（terrain === "Sea"）に滞在していれば「海路」、
//   1 体もいなければ「陸路」。補助指標として、陥落部隊が首都マスへ入った最後の StepMove の出発マスが海なら「海から直接上陸」と数える。
//
// 航海術（Navigation）の解禁ターン: 評価対象 x の techs に Navigation が初めて入った局面の turn（自分の UnlockTech と、技術伝播 TechSpread の両方を含む）。
//   未獲得の局は平均から除き、獲得率と、自分の研究（UnlockTech）で獲得した局数を併記する。
//
// 基準ミラー: 同じシード・同じ席交換で balanced ミラー（無印同士）を回し、A 席スコアを添える（先手優位を含むベースライン。--no-mirror で省略）。
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { AI_PROFILES } from "../../src/core/ai.ts"
import type { AiProfile } from "../../src/core/ai.ts"
import { replayRecord } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/validation.ts"
import { getCoreIslandManifest, ISLAND_IDS } from "../../src/core/islands/index.ts"
import type { IslandId } from "../../src/core/islands/index.ts"
import type { PlayerId, VictoryReason } from "../../src/core/types.ts"
import { playSimMatch, resolvePolicyInfoRegime, toSimReplayRecord } from "../../src/sim/policies.ts"
import { formatInfoRegimeJa } from "../../src/sim/types.ts"
import type { InfoRegime, RuleSweepVariant, SimIslandSpec, SimMatchResult } from "../../src/sim/types.ts"
import { deriveSearchSeed } from "./lib/m14-balance-stats.ts"

export const DEFAULT_ISLANDS = ["astral_sanctuary", "spore_veins", "ferro_cogs"] as const satisfies readonly IslandId[]
export const DEFAULT_OPPONENTS = ["economic", "balanced"] as const satisfies readonly AiProfile[]
/** Issue #8 の新規帯（M10・M14・#27 の 20400000〜20402099・#7 の 20410000〜20412199・旧 naval の 20261220〜 と重ならない）。 */
export const DEFAULT_BASE_SEED = 20420000
/** #7 の標準: 200 seed × 2 席 = N=400。 */
export const DEFAULT_SEEDS = 200
/** Issue #8 の探索乱数ソルト（deriveSearchSeed 用）。 */
export const DEFAULT_SEARCH_SALT = 0x8a7a1b08
/** 12/20（b18b99b）の比較で使った旧既定。 */
export const LEGACY_BASE_SEED = 20261220
export const LEGACY_SEEDS = 40

export type SearchStreamMode = "m14" | "shared"

const ISLAND_LABELS: Readonly<Record<IslandId, string>> = Object.freeze({
  classic_mediterranean: "クラシック地中海（互換）",
  astral_sanctuary: "星冠の白亜神域",
  ferro_cogs: "黒煙の歯車要塞島",
  spore_veins: "胞子回廊の菌糸島",
})

type ObservationPolicy = "noisy-heuristic" | "heuristic"

export interface NavalHybridAbOptions {
  readonly islands: readonly IslandId[]
  readonly opponents: readonly AiProfile[]
  readonly seeds: number
  readonly baseSeed: number
  readonly policy: ObservationPolicy
  readonly civA?: string
  readonly civB?: string
  /** 探索乱数（省略時 m14 = #7 標準の席交換対）。 */
  readonly stream?: SearchStreamMode
  /** m14 のときの deriveSearchSeed ソルト（省略時 DEFAULT_SEARCH_SALT）。 */
  readonly searchSalt?: number
  /** balanced ミラーの基準線も回す（省略時 false。CLI は既定 true）。 */
  readonly mirror?: boolean
}

/** 決着別の局数（勝った側で分ける。x = 評価対象、opp = 相手）。 */
export interface OutcomeSplit {
  readonly x: number
  readonly opp: number
}

export interface CapitalFallRoutes {
  readonly sea: OutcomeSplit
  readonly land: OutcomeSplit
  /** 海路のうち、首都へ入った最後の一歩が海マスから（海から直接上陸）。 */
  readonly directLanding: OutcomeSplit
}

export interface MatchupSummary {
  readonly islandId: IslandId
  readonly islandName: string
  readonly civA: string
  readonly civB: string
  readonly subject: AiProfile
  readonly opponent: AiProfile
  readonly games: number
  readonly wins: number
  readonly draws: number
  readonly losses: number
  readonly seatAWins: number
  readonly seatBWins: number
  readonly winRatePct: number
  readonly scorePct: number
  readonly avgVp: number
  readonly avgOppVp: number
  readonly avgConnectedTiles: number
  readonly avgTreasury: number
  readonly avgRuins: number
  readonly avgAttacks: number
  readonly avgDefeats: number
  readonly avgTurns: number
  readonly reasons: Readonly<Record<VictoryReason, number>>
  /** x のスコアの 95%CI（正規近似、%）。 */
  readonly scoreCi95: readonly [number, number]
  /** A 席のスコア（%）。ミラーの基準線に使う。 */
  readonly seatAScorePct: number
  readonly capitalFall: CapitalFallRoutes
  readonly science: OutcomeSplit
  readonly economic: OutcomeSplit
  readonly vp: OutcomeSplit
  /** x が Navigation を獲得した局数（UnlockTech・伝播の両方）。 */
  readonly navAcquiredGames: number
  /** うち x 自身の UnlockTech で獲得した局数。 */
  readonly navSelfUnlockGames: number
  /** 獲得局の平均獲得ターン（獲得局なしは null）。 */
  readonly avgNavTurn: number | null
  /** 相手側の獲得局数と平均獲得ターン（参考）。 */
  readonly oppNavAcquiredGames: number
  readonly oppAvgNavTurn: number | null
}

export interface IslandAbReport {
  readonly islandId: IslandId
  readonly islandName: string
  readonly civA: string
  readonly civB: string
  readonly vsOpponents: readonly {
    readonly opponent: AiProfile
    readonly naval: MatchupSummary
    readonly hybrid: MatchupSummary
  }[]
  readonly direct: MatchupSummary
  readonly mirror: MatchupSummary | null
}

export interface NavalHybridAbReport {
  readonly options: NavalHybridAbOptions
  readonly infoRegime: InfoRegime
  readonly elapsedMs: number
  readonly stream: SearchStreamMode
  readonly searchSalt: number
  readonly islands: readonly IslandAbReport[]
}

const AB_VARIANT: RuleSweepVariant = Object.freeze({
  id: "naval-hybrid-ab",
  group: "custom",
  label: "naval vs naval_hybrid A/B",
  description: "島マニフェスト標準ルール（霧あり）",
  fogEnabled: true,
  configOverrides: {},
})

function emptyReasons(): Record<VictoryReason, number> {
  return { None: 0, CapitalFall: 0, ScienceVictory: 0, EconomicVictory: 0, VpVictory: 0, Draw: 0 }
}

const emptySplit = (): { x: number; opp: number } => ({ x: 0, opp: 0 })

export interface GameRouteAnalysis {
  /** 首都陥落の局で、陥落部隊が海を経由したか（陥落以外は null）。 */
  readonly capitalRoute: "sea" | "land" | null
  readonly directLanding: boolean
  /** 勢力ごとの Navigation 獲得ターン（未獲得は null）と、自分の UnlockTech で獲得したか。 */
  readonly navTurn: Readonly<Record<PlayerId, number | null>>
  readonly navSelfUnlock: Readonly<Record<PlayerId, boolean>>
}

const isSeaTile = (state: EngineState, tile: number): boolean => state.tiles[tile]?.terrain === "Sea"

/**
 * 棋譜の全局面（states[0] = 初期、states[i+1] = commands[i] の適用後）から、首都陥落の経路と Navigation の獲得ターンを求める。
 * 判定ルールはファイル先頭のコメントを参照。
 */
export function analyzeGameRoutes(states: readonly EngineState[], commands: SimMatchResult["commands"]): GameRouteAnalysis {
  const everOnSea = new Set<string>()
  const navTurn: Record<PlayerId, number | null> = { A: null, B: null }
  const navSelfUnlock: Record<PlayerId, boolean> = { A: false, B: false }
  states.forEach((st, i) => {
    for (const unit of Object.values(st.units)) {
      if (isSeaTile(st, unit.pos)) everOnSea.add(unit.id)
    }
    for (const p of ["A", "B"] as const) {
      if (navTurn[p] !== null || !st.techs[p].includes("Navigation")) continue
      navTurn[p] = st.turn
      const cmd = i > 0 ? commands[i - 1] : undefined
      navSelfUnlock[p] = cmd?.kind === "UnlockTech" && cmd.tech === "Navigation" && states[i - 1].activePlayer === p
    }
  })
  const final = states[states.length - 1]
  if (final.victoryReason !== "CapitalFall") return { capitalRoute: null, directLanding: false, navTurn, navSelfUnlock }
  const winner: PlayerId = final.winner === "WinnerA" ? "A" : "B"
  const loser: PlayerId = winner === "A" ? "B" : "A"
  const capital = final.board.capitals[loser]
  const capturers = Object.values(final.units).filter((u) => u.owner === winner && u.pos === capital)
  if (capturers.length === 0) throw new Error(`首都陥落なのに首都 ${capital} に ${winner} の部隊がいない`)
  const sea = capturers.some((u) => everOnSea.has(u.id))
  let directLanding = false
  for (const u of capturers) {
    for (let i = commands.length - 1; i >= 0; i--) {
      const cmd = commands[i]
      if (cmd.kind === "StepMove" && cmd.unitId === u.id && cmd.toTile === capital) {
        const from = states[i].units[u.id]?.pos
        if (from !== undefined && isSeaTile(states[i], from)) directLanding = true
        break
      }
    }
  }
  return { capitalRoute: sea ? "sea" : "land", directLanding: sea && directLanding, navTurn, navSelfUnlock }
}

function ci95(scores: readonly number[]): readonly [number, number] {
  const n = scores.length
  const mean = scores.reduce((a, b) => a + b, 0) / n
  const variance = n > 1 ? scores.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1) : 0
  const half = 1.96 * Math.sqrt(variance / n)
  return [(mean - half) * 100, (mean + half) * 100]
}

interface MatchupRunOptions {
  readonly policy: ObservationPolicy
  readonly baseSeed: number
  readonly seedCount: number
  readonly stream: SearchStreamMode
  readonly searchSalt: number
}

function runSeatSwappedMatchup(island: SimIslandSpec, subject: AiProfile, opponent: AiProfile, run: MatchupRunOptions): MatchupSummary {
  const { policy, baseSeed, seedCount } = run
  let wins = 0
  let draws = 0
  let losses = 0
  let seatAWins = 0
  let seatBWins = 0
  let seatAScoreSum = 0
  let vpSum = 0
  let oppVpSum = 0
  let connectedSum = 0
  let treasurySum = 0
  let ruinsSum = 0
  let attackSum = 0
  let defeatsSum = 0
  let turnsSum = 0
  const reasons = emptyReasons()
  const scores: number[] = []
  const capSea = emptySplit()
  const capLand = emptySplit()
  const capDirect = emptySplit()
  const science = emptySplit()
  const economic = emptySplit()
  const vp = emptySplit()
  let navAcquired = 0
  let navSelf = 0
  let navTurnSum = 0
  let oppNavAcquired = 0
  let oppNavTurnSum = 0

  const seats: readonly PlayerId[] = ["A", "B"]
  const games = seedCount * seats.length

  for (let i = 0; i < seedCount; i++) {
    const seed = baseSeed + i
    for (const subjectSeat of seats) {
      const oppSeat: PlayerId = subjectSeat === "A" ? "B" : "A"
      const profileA = subjectSeat === "A" ? subject : opponent
      const profileB = subjectSeat === "B" ? subject : opponent
      const res = playSimMatch({
        island,
        variant: AB_VARIANT,
        seed,
        policyA: policy,
        policyB: policy,
        profileA,
        profileB,
        collectStats: true,
        ...(run.stream === "m14"
          ? { searchSeed: deriveSearchSeed(run.searchSalt, seed), swapSearchStreams: subjectSeat === "B" }
          : {}),
      })
      if (
        res.infoRegime !== "observation_only_fog_on" ||
        res.seatInfoRegimes?.A !== "observation_only_fog_on" ||
        res.seatInfoRegimes?.B !== "observation_only_fog_on"
      ) {
        throw new Error(`情報前提が observation_only_fog_on でない: seed=${seed} ${res.infoRegime} ${JSON.stringify(res.seatInfoRegimes)}`)
      }
      const expectedWinner = subjectSeat === "A" ? "WinnerA" : "WinnerB"
      const xWon = res.winner === expectedWinner
      const isDraw = res.winner === "Draw" || res.winner === "NoWinner"
      if (xWon) {
        wins++
        if (subjectSeat === "A") seatAWins++
        else seatBWins++
        scores.push(1)
      } else if (isDraw) {
        draws++
        scores.push(0.5)
      } else {
        losses++
        scores.push(0)
      }
      seatAScoreSum += res.winner === "WinnerA" ? 1 : isDraw ? 0.5 : 0
      reasons[res.victoryReason] = (reasons[res.victoryReason] ?? 0) + 1
      vpSum += subjectSeat === "A" ? res.vpA : res.vpB
      oppVpSum += oppSeat === "A" ? res.vpA : res.vpB
      turnsSum += res.turns

      // 終局状態の領土・資金・遺跡・撃破数、および攻撃コマンド数をリプレイから集計する。
      const replay = replayRecord(toSimReplayRecord(res, island), getCoreIslandManifest)
      const finalState = replay.state
      connectedSum += finalState.connectedTiles[subjectSeat].length
      treasurySum += finalState.treasury[subjectSeat]
      ruinsSum += finalState.exploredRuinsCount[subjectSeat]
      defeatsSum += finalState.defeatedEnemyCount[subjectSeat]

      for (const cmd of res.commands) {
        if (cmd.kind === "MeleeAttack" || cmd.kind === "RangedAttack") attackSum++
      }

      const routes = analyzeGameRoutes(replay.states, res.commands)
      const side: "x" | "opp" = xWon ? "x" : "opp"
      if (!isDraw) {
        if (res.victoryReason === "CapitalFall") {
          if (routes.capitalRoute === "sea") capSea[side]++
          else capLand[side]++
          if (routes.directLanding) capDirect[side]++
        } else if (res.victoryReason === "ScienceVictory") science[side]++
        else if (res.victoryReason === "EconomicVictory") economic[side]++
        else if (res.victoryReason === "VpVictory") vp[side]++
      }
      const xNav = routes.navTurn[subjectSeat]
      if (xNav !== null) {
        navAcquired++
        navTurnSum += xNav
        if (routes.navSelfUnlock[subjectSeat]) navSelf++
      }
      const oNav = routes.navTurn[oppSeat]
      if (oNav !== null) {
        oppNavAcquired++
        oppNavTurnSum += oNav
      }
    }
  }

  const islandId = island.manifest.islandId as IslandId
  return {
    islandId,
    islandName: ISLAND_LABELS[islandId],
    civA: island.civA,
    civB: island.civB,
    subject,
    opponent,
    games,
    wins,
    draws,
    losses,
    seatAWins,
    seatBWins,
    winRatePct: (wins / games) * 100,
    scorePct: ((wins + draws * 0.5) / games) * 100,
    avgVp: vpSum / games,
    avgOppVp: oppVpSum / games,
    avgConnectedTiles: connectedSum / games,
    avgTreasury: treasurySum / games,
    avgRuins: ruinsSum / games,
    avgAttacks: attackSum / games,
    avgDefeats: defeatsSum / games,
    avgTurns: turnsSum / games,
    reasons,
    scoreCi95: ci95(scores),
    seatAScorePct: (seatAScoreSum / games) * 100,
    capitalFall: { sea: capSea, land: capLand, directLanding: capDirect },
    science,
    economic,
    vp,
    navAcquiredGames: navAcquired,
    navSelfUnlockGames: navSelf,
    avgNavTurn: navAcquired > 0 ? navTurnSum / navAcquired : null,
    oppNavAcquiredGames: oppNavAcquired,
    oppAvgNavTurn: oppNavAcquired > 0 ? oppNavTurnSum / oppNavAcquired : null,
  }
}

export function runNavalHybridAb(options: NavalHybridAbOptions): NavalHybridAbReport {
  const startedAt = Date.now()
  const islands: IslandAbReport[] = []
  let infoRegime: InfoRegime = resolvePolicyInfoRegime(options.policy, true)
  const stream: SearchStreamMode = options.stream ?? "m14"
  const searchSalt = options.searchSalt ?? DEFAULT_SEARCH_SALT

  for (const islandId of options.islands) {
    const manifest = getCoreIslandManifest(islandId)
    const civIds = Object.keys(manifest.ruleset.civilizations)
    const civA = options.civA ?? civIds[0]
    const civB = options.civB ?? civIds[0]
    if (!civIds.includes(civA)) throw new RangeError(`不明な文明 ID (civA): ${civA}（${islandId}: ${civIds.join(", ")}）`)
    if (!civIds.includes(civB)) throw new RangeError(`不明な文明 ID (civB): ${civB}（${islandId}: ${civIds.join(", ")}）`)
    const island: SimIslandSpec = { manifest, civA, civB }
    infoRegime = resolvePolicyInfoRegime(options.policy, manifest.ruleset.baseConfig.fogEnabled)

    const run: MatchupRunOptions = { policy: options.policy, baseSeed: options.baseSeed, seedCount: options.seeds, stream, searchSalt }
    const vsOpponents = options.opponents.map((opponent) => ({
      opponent,
      naval: runSeatSwappedMatchup(island, "naval", opponent, run),
      hybrid: runSeatSwappedMatchup(island, "naval_hybrid", opponent, run),
    }))
    const direct = runSeatSwappedMatchup(island, "naval_hybrid", "naval", run)
    const mirror = options.mirror === true ? runSeatSwappedMatchup(island, "balanced", "balanced", run) : null

    islands.push({
      islandId,
      islandName: ISLAND_LABELS[islandId],
      civA: island.civA,
      civB: island.civB,
      vsOpponents,
      direct,
      mirror,
    })
  }

  return {
    options,
    infoRegime,
    elapsedMs: Date.now() - startedAt,
    stream,
    searchSalt,
    islands,
  }
}

const fmt1 = (n: number): string => n.toFixed(1)
const fmtDelta = (n: number): string => `${n >= 0 ? "+" : ""}${n.toFixed(1)}`

function formatReasons(r: Readonly<Record<VictoryReason, number>>): string {
  const parts = [`首${r.CapitalFall}`, `科${r.ScienceVictory}`, `経${r.EconomicVictory}`, `VP${r.VpVictory}`]
  if (r.Draw > 0) parts.push(`分${r.Draw}`)
  if (r.None > 0) parts.push(`未${r.None}`)
  return parts.join("/")
}

const fmtSplit = (s: OutcomeSplit): string => `${s.x}／${s.opp}`

function formatNavTurn(m: MatchupSummary): string {
  if (m.avgNavTurn === null) return `—（獲得 0/${m.games}）`
  const rate = (m.navAcquiredGames / m.games) * 100
  return `${m.avgNavTurn.toFixed(2)}（獲得 ${fmt1(rate)}%、自研究 ${m.navSelfUnlockGames}）`
}

/** Issue #8 の集計表の1行（A = 相手、B = 評価対象 x。席ではない）。 */
function issue8Row(m: MatchupSummary): string {
  const cf = m.capitalFall
  return `| \`${m.islandId}\` | \`${m.opponent}\` | \`${m.subject}\` | ${m.games} | ${fmt1(m.scorePct)}%［${fmt1(m.scoreCi95[0])}, ${fmt1(m.scoreCi95[1])}］(${m.wins}-${m.draws}-${m.losses}) | B ${cf.sea.x}／${cf.land.x}・A ${cf.sea.opp}／${cf.land.opp} | ${fmtSplit(m.science)} | ${fmtSplit(m.economic)} | ${fmtSplit(m.vp)} | ${m.avgTurns.toFixed(2)} | ${formatNavTurn(m)} |`
}

export function formatIssue8Table(report: NavalHybridAbReport): string[] {
  const lines: string[] = [
    "| 島 | A | B | N | Bの勝率（スコア［95%CI］、W-D-L） | 首都陥落（海路／陸路） | 科学 | 経済 | VP判定 | 平均ターン | 航海術の解禁ターン（B） |",
    "| --- | --- | --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | --- |",
  ]
  for (const island of report.islands) {
    for (const pair of island.vsOpponents) {
      lines.push(issue8Row(pair.naval))
      lines.push(issue8Row(pair.hybrid))
    }
  }
  for (const island of report.islands) lines.push(issue8Row(island.direct))
  return lines
}

export function formatNavalHybridAbMarkdown(report: NavalHybridAbReport): string {
  const { options, infoRegime, elapsedMs } = report
  const seedEnd = options.baseSeed + options.seeds - 1
  const gamesPerCell = options.seeds * 2
  const streamLabel =
    report.stream === "m14"
      ? `M14 型席交換（\`searchSeed = deriveSearchSeed(0x${report.searchSalt.toString(16)}, seed)\`、x=B の局は \`swapSearchStreams: true\`）`
      : "共有乱数（searchSeed なし、`seed ^ 0x9e3779b9` の単一ストリームを両席で共有。12/20 互換）"
  const lines: string[] = [
    "# 海路AI（naval）vs 陸海ハイブリッドAI（naval_hybrid）A/B 比較",
    "",
    `- 情報前提: ${formatInfoRegimeJa(infoRegime)}（\`${infoRegime}\`）。全局で infoRegime・席別 seatInfoRegimes を検査済み`,
    `- ポリシー: \`${options.policy}\`（両席）。文明: 各島の先頭文明（無印）`,
    `- 探索乱数: ${streamLabel}`,
    `- シード範囲: \`${options.baseSeed}..${seedEnd}\`（${options.seeds} シード × 席交換 2 局 = 各セル ${gamesPerCell} 局）`,
    `- 対象島: ${options.islands.map((id) => `\`${id}\``).join(", ")}`,
    `- 対戦相手: ${options.opponents.map((p) => `\`${p}\``).join(", ")} + 直接対決（\`naval_hybrid\` vs \`naval\`）`,
    `- 所要時間: ${(elapsedMs / 1000).toFixed(2)} 秒`,
    "",
    "## Issue #8 集計表",
    "",
    "A = 相手、B = 評価対象（席ではない。B を A 席・B 席の両方に置いた席交換対で、B のスコアを示す）。",
    "首都陥落は「B が落とした 海路／陸路・A が落とした 海路／陸路」。科学・経済・VP判定は「B の勝ち／A の勝ち」の局数。",
    "海路 = 陥落部隊（終局時に敗者の首都に立つ勝者の部隊）のうち1体でも試合中に海マスに滞在した。陸路 = 1体も海マスに入っていない。",
    "航海術の解禁ターンは B が Navigation を獲得した局の平均（伝播を含む）。括弧内は獲得率と、自分の UnlockTech で獲得した局数。",
    "",
    ...formatIssue8Table(report),
    "",
  ]
  const mirrors = report.islands.filter((i) => i.mirror !== null)
  if (mirrors.length > 0) {
    lines.push("### 基準ミラー（`balanced` 同士・無印、同じシード・同じ席交換）")
    lines.push("")
    lines.push("| 島 | N | A席スコア | 決着内訳 | 平均ターン |")
    lines.push("| --- | ---: | ---: | --- | ---: |")
    for (const island of mirrors) {
      const m = island.mirror as MatchupSummary
      lines.push(`| \`${island.islandId}\` | ${m.games} | ${fmt1(m.seatAScorePct)}% | ${formatReasons(m.reasons)} | ${m.avgTurns.toFixed(2)} |`)
    }
    lines.push("")
  }
  lines.push("### 海から直接上陸（陥落部隊の首都への最後の一歩が海マスから）")
  lines.push("")
  for (const island of report.islands) {
    const parts = [...island.vsOpponents.flatMap((p) => [p.naval, p.hybrid]), island.direct].map(
      (m) => `\`${m.subject}\` vs \`${m.opponent}\` B ${m.capitalFall.directLanding.x}/${m.capitalFall.sea.x}・A ${m.capitalFall.directLanding.opp}/${m.capitalFall.sea.opp}`,
    )
    lines.push(`- \`${island.islandId}\`: ${parts.join("、")}（直接上陸／海路陥落）`)
  }
  lines.push("")
  lines.push("## 島ごとの詳細")
  lines.push("")

  for (const island of report.islands) {
    lines.push(`### ${island.islandName}（\`${island.islandId}\` / ${island.civA} vs ${island.civB}）`)
    lines.push("")
    lines.push("| 対戦 | 主体 | 勝率 (W-D-L) | 先手A/後手B勝 | 平均VP | 接続領土 | 終局資金 | 遺跡 | 攻撃数(両軍) | 撃破 | 決着内訳 |")
    lines.push("| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |")

    const pushRow = (label: string, m: MatchupSummary): void => {
      lines.push(
        `| ${label} | \`${m.subject}\` | ${fmt1(m.winRatePct)}% (${m.wins}-${m.draws}-${m.losses}) | ${m.seatAWins}/${m.seatBWins} | ${fmt1(m.avgVp)} | ${fmt1(m.avgConnectedTiles)} | ${fmt1(m.avgTreasury)} | ${fmt1(m.avgRuins)} | ${fmt1(m.avgAttacks)} | ${fmt1(m.avgDefeats)} | ${formatReasons(m.reasons)} |`,
      )
    }

    for (const pair of island.vsOpponents) {
      pushRow(`vs \`${pair.opponent}\``, pair.naval)
      pushRow(`vs \`${pair.opponent}\``, pair.hybrid)
    }
    pushRow("直接対決 vs `naval`", island.direct)
    lines.push("")
    lines.push(
      "（先手A/後手B勝 = 評価対象が A 席・B 席にいたときの勝ち数。相手の Navigation 獲得: " +
        [...island.vsOpponents.flatMap((p) => [p.naval, p.hybrid]), island.direct]
          .map((m) => `\`${m.opponent}\`(対 \`${m.subject}\`) ${m.oppNavAcquiredGames}/${m.games}${m.oppAvgNavTurn === null ? "" : `・平均T${m.oppAvgNavTurn.toFixed(2)}`}`)
          .join("、") +
        "）",
    )
    lines.push("")

    lines.push("差分（`naval` → `naval_hybrid`）:")
    for (const pair of island.vsOpponents) {
      const dw = pair.hybrid.winRatePct - pair.naval.winRatePct
      const dvp = pair.hybrid.avgVp - pair.naval.avgVp
      const dconn = pair.hybrid.avgConnectedTiles - pair.naval.avgConnectedTiles
      const dtr = pair.hybrid.avgTreasury - pair.naval.avgTreasury
      const datk = pair.hybrid.avgAttacks - pair.naval.avgAttacks
      lines.push(
        `- vs \`${pair.opponent}\`: 勝率 ${fmtDelta(dw)} pt、VP ${fmtDelta(dvp)}、接続領土 ${fmtDelta(dconn)}、終局資金 ${fmtDelta(dtr)}、両軍攻撃数 ${fmtDelta(datk)}`,
      )
    }
    lines.push(
      `- 直接対決（\`naval_hybrid\` 視点）: 勝率 ${fmt1(island.direct.winRatePct)}%（スコア ${fmt1(island.direct.scorePct)}%、W${island.direct.wins}-D${island.direct.draws}-L${island.direct.losses}）`,
    )
    lines.push("")
  }

  return lines.join("\n")
}

interface CliArgs {
  readonly options: NavalHybridAbOptions
  readonly out: string | null
  readonly json: string | null
  readonly help: boolean
}

function fail(message: string): never {
  process.stderr.write(`naval-hybrid-ab: ${message}\n`)
  process.exit(2)
}

function parseIntArg(flag: string, value: string | undefined, min: number): number {
  const n = Number(value)
  if (value === undefined || !Number.isInteger(n) || n < min) {
    fail(`${flag} には ${min} 以上の整数が必要: ${String(value)}`)
  }
  return n
}

function parseArgs(argv: readonly string[]): CliArgs {
  let islands: IslandId[] = [...DEFAULT_ISLANDS]
  let opponents: AiProfile[] = [...DEFAULT_OPPONENTS]
  let seeds = DEFAULT_SEEDS
  let baseSeed = DEFAULT_BASE_SEED
  let policy: ObservationPolicy = "noisy-heuristic"
  let civA: string | undefined
  let civB: string | undefined
  let out: string | null = null
  let json: string | null = null
  let stream: SearchStreamMode = "m14"
  let searchSalt = DEFAULT_SEARCH_SALT
  let mirror = true

  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]
    if (flag === "--help" || flag === "-h") {
      return {
        options: { islands, opponents, seeds, baseSeed, policy, civA, civB, stream, searchSalt, mirror },
        out,
        json,
        help: true,
      }
    }
    if (flag === "--no-mirror") {
      mirror = false
      continue
    }
    const value = argv[++i]
    switch (flag) {
      case "--islands":
        if (value === undefined) fail("--islands にはカンマ区切りの島 ID または all が必要")
        if (value === "all") {
          islands = [...DEFAULT_ISLANDS]
        } else {
          const parsed = value.split(",").map((s) => s.trim()).filter(Boolean)
          if (parsed.length === 0) fail("--islands が空")
          for (const id of parsed) {
            if (!(ISLAND_IDS as readonly string[]).includes(id)) {
              fail(`不明な島 ID: ${id}（候補: ${ISLAND_IDS.join(", ")}）`)
            }
          }
          islands = parsed as IslandId[]
        }
        break
      case "--opponents":
        if (value === undefined) fail("--opponents にはカンマ区切りの AI プロファイルが必要")
        {
          const parsed = value.split(",").map((s) => s.trim()).filter(Boolean)
          if (parsed.length === 0) fail("--opponents が空")
          for (const p of parsed) {
            if (!(AI_PROFILES as readonly string[]).includes(p)) {
              fail(`不明なプロファイル: ${p}（候補: ${AI_PROFILES.join(", ")}）`)
            }
          }
          opponents = parsed as AiProfile[]
        }
        break
      case "--seeds":
        seeds = parseIntArg(flag, value, 1)
        break
      case "--seed":
        baseSeed = parseIntArg(flag, value, 0)
        break
      case "--policy":
        if (value !== "noisy-heuristic" && value !== "heuristic") {
          fail(`--policy は noisy-heuristic または heuristic: ${String(value)}`)
        }
        policy = value
        break
      case "--civ-a":
        if (!value) fail("--civ-a には文明 ID が必要")
        civA = value
        break
      case "--civ-b":
        if (!value) fail("--civ-b には文明 ID が必要")
        civB = value
        break
      case "--out":
        if (!value) fail("--out には出力パスが必要")
        out = value
        break
      case "--json":
        if (!value) fail("--json には出力パスが必要")
        json = value
        break
      case "--stream":
        if (value !== "m14" && value !== "shared") fail(`--stream は m14 または shared: ${String(value)}`)
        stream = value
        break
      case "--search-salt":
        if (value === undefined || !/^(0x[0-9a-fA-F]+|\d+)$/.test(value)) fail(`--search-salt には整数（10進か0x16進）が必要: ${String(value)}`)
        searchSalt = Number(value) >>> 0
        break
      default:
        fail(`不明な引数: ${flag}`)
    }
  }

  return {
    options: { islands, opponents, seeds, baseSeed, policy, civA, civB, stream, searchSalt, mirror },
    out,
    json,
    help: false,
  }
}

function usage(): string {
  return [
    "使い方: node scripts/balance-research/naval-hybrid-ab.ts [オプション]",
    "",
    "オプション:",
    `  --islands <csv|all>              対象島（既定: ${DEFAULT_ISLANDS.join(",")}）`,
    `  --opponents <csv>                比較相手の AI プロファイル（既定: ${DEFAULT_OPPONENTS.join(",")}）`,
    `  --seeds <n>                      シード数。各セルは席交換の対で 2*n 局（既定: ${DEFAULT_SEEDS}）`,
    `  --seed <n>                       開始シード（既定: ${DEFAULT_BASE_SEED}）`,
    "  --policy <noisy-heuristic|heuristic> 観測専用ポリシー（既定: noisy-heuristic）",
    "  --civ-a <id> / --civ-b <id>      文明 ID の上書き（省略時は各島の先頭文明）",
    "  --stream <m14|shared>            探索乱数（既定 m14 = #7 標準の席交換対。shared は 12/20 互換）",
    `  --search-salt <n>                m14 の deriveSearchSeed ソルト（既定: 0x${DEFAULT_SEARCH_SALT.toString(16)}）`,
    "  --no-mirror                      balanced ミラーの基準線を回さない",
    "  --out <path>                     Markdown レポートの保存先",
    "  --json <path>                    集計の JSON の保存先",
    `  12/20 の比較の再現: --seed ${LEGACY_BASE_SEED} --seeds ${LEGACY_SEEDS} --stream shared --no-mirror`,
    "  -h, --help                       このヘルプを表示",
  ].join("\n")
}

function main(): void {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    process.stdout.write(`${usage()}\n`)
    return
  }
  const report = runNavalHybridAb(args.options)
  const md = formatNavalHybridAbMarkdown(report)
  if (args.out !== null) {
    mkdirSync(dirname(args.out), { recursive: true })
    writeFileSync(args.out, `${md}\n`, "utf8")
  }
  if (args.json !== null) {
    mkdirSync(dirname(args.json), { recursive: true })
    writeFileSync(args.json, `${JSON.stringify(report, null, 2)}\n`, "utf8")
  }
  process.stdout.write(`${md}\n`)
}

const isEntry = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isEntry) main()
