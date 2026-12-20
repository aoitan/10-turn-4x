// 海路全軍突撃（naval）と 隘路1体陸路拡張＋海路突撃（naval_hybrid）の 3島 A/B 比較シミュレーション。
//
// 使い方（リポジトリの根から。Node 24）:
//   node scripts/balance-research/naval-hybrid-ab.ts
//   node scripts/balance-research/naval-hybrid-ab.ts --seeds 40 --seed 20261220
//   node scripts/balance-research/naval-hybrid-ab.ts --islands astral_sanctuary,spore_veins,ferro_cogs --opponents economic,balanced
//   node scripts/balance-research/naval-hybrid-ab.ts --out scripts/balance-research/results/naval-hybrid-ab.md
//
// 情報前提（InfoRegime）:
//   既定は noisy-heuristic 同士（observation_only_fog_on: 霧あり遵守・観測射影のみ）。
//   各対戦は同一シード群に対して席交換の対（subject=A / subject=B の 2 局）で実行する。
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { AI_PROFILES } from "../../src/core/ai.ts"
import type { AiProfile } from "../../src/core/ai.ts"
import { replayRecord } from "../../src/core/engine.ts"
import { getCoreIslandManifest, ISLAND_IDS } from "../../src/core/islands/index.ts"
import type { IslandId } from "../../src/core/islands/index.ts"
import type { PlayerId, VictoryReason } from "../../src/core/types.ts"
import { playSimMatch, resolvePolicyInfoRegime, toSimReplayRecord } from "../../src/sim/policies.ts"
import { formatInfoRegimeJa } from "../../src/sim/types.ts"
import type { InfoRegime, RuleSweepVariant, SimIslandSpec } from "../../src/sim/types.ts"

export const DEFAULT_ISLANDS = ["astral_sanctuary", "spore_veins", "ferro_cogs"] as const satisfies readonly IslandId[]
export const DEFAULT_OPPONENTS = ["economic", "balanced"] as const satisfies readonly AiProfile[]
export const DEFAULT_BASE_SEED = 20261220
export const DEFAULT_SEEDS = 40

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
}

export interface NavalHybridAbReport {
  readonly options: NavalHybridAbOptions
  readonly infoRegime: InfoRegime
  readonly elapsedMs: number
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

function runSeatSwappedMatchup(
  island: SimIslandSpec,
  subject: AiProfile,
  opponent: AiProfile,
  policy: ObservationPolicy,
  baseSeed: number,
  seedCount: number,
): MatchupSummary {
  let wins = 0
  let draws = 0
  let losses = 0
  let seatAWins = 0
  let seatBWins = 0
  let vpSum = 0
  let oppVpSum = 0
  let connectedSum = 0
  let treasurySum = 0
  let ruinsSum = 0
  let attackSum = 0
  let defeatsSum = 0
  let turnsSum = 0
  const reasons = emptyReasons()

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
      })
      const expectedWinner = subjectSeat === "A" ? "WinnerA" : "WinnerB"
      if (res.winner === expectedWinner) {
        wins++
        if (subjectSeat === "A") seatAWins++
        else seatBWins++
      } else if (res.winner === "Draw" || res.winner === "NoWinner") {
        draws++
      } else {
        losses++
      }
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
  }
}

export function runNavalHybridAb(options: NavalHybridAbOptions): NavalHybridAbReport {
  const startedAt = Date.now()
  const islands: IslandAbReport[] = []
  let infoRegime: InfoRegime = resolvePolicyInfoRegime(options.policy, true)

  for (const islandId of options.islands) {
    const manifest = getCoreIslandManifest(islandId)
    const civIds = Object.keys(manifest.ruleset.civilizations)
    const civA = options.civA ?? civIds[0]
    const civB = options.civB ?? civIds[0]
    if (!civIds.includes(civA)) throw new RangeError(`不明な文明 ID (civA): ${civA}（${islandId}: ${civIds.join(", ")}）`)
    if (!civIds.includes(civB)) throw new RangeError(`不明な文明 ID (civB): ${civB}（${islandId}: ${civIds.join(", ")}）`)
    const island: SimIslandSpec = { manifest, civA, civB }
    infoRegime = resolvePolicyInfoRegime(options.policy, manifest.ruleset.baseConfig.fogEnabled)

    const vsOpponents = options.opponents.map((opponent) => ({
      opponent,
      naval: runSeatSwappedMatchup(island, "naval", opponent, options.policy, options.baseSeed, options.seeds),
      hybrid: runSeatSwappedMatchup(island, "naval_hybrid", opponent, options.policy, options.baseSeed, options.seeds),
    }))
    const direct = runSeatSwappedMatchup(island, "naval_hybrid", "naval", options.policy, options.baseSeed, options.seeds)

    islands.push({
      islandId,
      islandName: ISLAND_LABELS[islandId],
      civA: island.civA,
      civB: island.civB,
      vsOpponents,
      direct,
    })
  }

  return {
    options,
    infoRegime,
    elapsedMs: Date.now() - startedAt,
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

export function formatNavalHybridAbMarkdown(report: NavalHybridAbReport): string {
  const { options, infoRegime, elapsedMs } = report
  const seedEnd = options.baseSeed + options.seeds - 1
  const gamesPerCell = options.seeds * 2
  const lines: string[] = [
    "# 海路AI（naval）vs 陸海ハイブリッドAI（naval_hybrid）A/B 比較",
    "",
    `- 情報前提: ${formatInfoRegimeJa(infoRegime)}（\`${infoRegime}\`）`,
    `- ポリシー: \`${options.policy}\``,
    `- シード範囲: \`${options.baseSeed}..${seedEnd}\`（${options.seeds} シード × 席交換 2 局 = 各セル ${gamesPerCell} 局）`,
    `- 対象島: ${options.islands.map((id) => `\`${id}\``).join(", ")}`,
    `- 対戦相手: ${options.opponents.map((p) => `\`${p}\``).join(", ")} + 直接対決（\`naval_hybrid\` vs \`naval\`）`,
    `- 所要時間: ${(elapsedMs / 1000).toFixed(2)} 秒`,
    "",
  ]

  for (const island of report.islands) {
    lines.push(`## ${island.islandName}（\`${island.islandId}\` / ${island.civA} vs ${island.civB}）`)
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

  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]
    if (flag === "--help" || flag === "-h") {
      return {
        options: { islands, opponents, seeds, baseSeed, policy, civA, civB },
        out,
        help: true,
      }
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
      default:
        fail(`不明な引数: ${flag}`)
    }
  }

  return {
    options: { islands, opponents, seeds, baseSeed, policy, civA, civB },
    out,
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
    "  --out <path>                     Markdown レポートの保存先",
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
  process.stdout.write(`${md}\n`)
}

const isEntry = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isEntry) main()
