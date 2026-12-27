// Issue #18: 報酬に応じたお題（M17-D04）の抽選方式の比較。
//
// 使い方（リポジトリの根から。Node 24。逐次実行）:
//   node scripts/balance-research/issue18-ruins-objective-ab.ts                    # 標準（astral_sanctuary・spore_veins、100 seed × 2席 = 各 N=200）
//   node scripts/balance-research/issue18-ruins-objective-ab.ts --seeds 20         # 試運転
//   node scripts/balance-research/issue18-ruins-objective-ab.ts --out scripts/balance-research/results/issue-18-ruins-objective-ab.md
//
// 情報前提（InfoRegime）: observation_only_fog_on（霧あり・観測射影のみ）。両席 noisy-heuristic（balanced）、無印文明、お題を狙う指定なし。
// 標準の対戦条件（#7 / M17-D02）: 各シードを2局。searchSeed = deriveSearchSeed(SEARCH_SALT, seed)、2局目は swapSearchStreams。
//
// 腕:
//   C（従来）: objectivesByRuinsReward=false（M15 と同じ抽選）。島の Ruleset の baseConfig だけを書き換えて封印し直す。
//   採択案: objectivesByRuinsReward=true（src/core/objectives.ts の drawObjectiveCandidatesForRewards）。
//   不採用案のコードは採択後に削除した（結果は docs/reports/issue-18-ruins-objective-report.md に要約）。
//
// 集計（島ごと）: 対局の手を初期状態から再生し、ObjectiveOffered の候補と抽選時の連動お題を拾う。
//   出現の多様性 = 提示された候補に占める4お題の割合と、その分散（小さいほど偏りが少ない）。
//   達成率 = お題を選んだ勢力のうち達成した割合（両席）。連動率 = 連動お題がある抽選のうち、候補に連動お題が入った割合。
//   A席スコア = 勝ち1・引分0.5。#7 の席交換対の基準線（astral 56.5%・spore 57.5%）との差を「席の偏りの乖離」とする。
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import type { AiCommand } from "../../src/core/ai.ts"
import { applyCommand, createInitialStateFromIsland, endPlayerTurn } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import type { CoreIslandManifest } from "../../src/core/extension-types.ts"
import { sealRuleset } from "../../src/core/islands/classic-mediterranean.ts"
import { getCoreIslandManifest } from "../../src/core/islands/index.ts"
import { chosenRuinsRewardsOf, linkedObjectiveIdsOf } from "../../src/core/objectives.ts"
import type { ChosenRuinsReward, PlayerId } from "../../src/core/types.ts"
import { playSimMatch } from "../../src/sim/policies.ts"
import type { RuleSweepVariant, SimIslandSpec } from "../../src/sim/types.ts"
import { deriveSearchSeed } from "./lib/m14-balance-stats.ts"

/** Issue #18 の新規帯（〜20439999 の既存帯と重ならない）。 */
export const DEFAULT_BASE_SEED = 20440000
export const DEFAULT_SEEDS = 100
export const DEFAULT_SEARCH_SALT = 0x9b1e0018
const OBJECTIVE_IDS = ["defeat", "reach", "capture", "elite_few"] as const
const ISLANDS = [
  { id: "astral_sanctuary", civ: "astral_none", seatBaseline: 56.5 },
  { id: "spore_veins", civ: "spore_none", seatBaseline: 57.5 },
] as const

/** 自動決定の基準（実行前に固定）。 */
export const DECISION_RULE = Object.freeze({
  /** 席の偏りの乖離が、従来 C の乖離 + この値（pt）以内であること（両島）。 */
  seatTolerancePt: 5,
  /** 提示に占める各お題の割合の下限（%、両島）。どのお題も消えないこと。 */
  minSharePct: 10,
  /** 達成率（両島平均）の差がこの値（pt）以上なら達成率で決める。未満なら分散の小さい方。 */
  achievementGapPt: 2,
})

const VARIANT: RuleSweepVariant = Object.freeze({
  id: "issue18",
  group: "custom",
  label: "issue18",
  description: "島マニフェスト標準ルール（霧あり）",
  fogEnabled: true,
  configOverrides: {},
})

export type ArmId = "C" | "linked"

function manifestFor(arm: ArmId, base: CoreIslandManifest): CoreIslandManifest {
  const enabled = arm !== "C"
  if (base.ruleset.baseConfig.objectivesByRuinsReward === enabled) return base
  const { revision: _r, ...body } = base.ruleset
  return Object.freeze({ ...base, ruleset: sealRuleset({ ...body, baseConfig: Object.freeze({ ...body.baseConfig, objectivesByRuinsReward: enabled }) }) })
}

interface DrawRecord {
  readonly player: PlayerId
  readonly offered: readonly string[]
  readonly linked: readonly string[]
}

export interface GameRecord {
  readonly seed: number
  readonly swap: boolean
  readonly aScore: number
  readonly draws: readonly DrawRecord[]
  readonly chosen: Readonly<Record<PlayerId, { chosenId: string | null; completed: boolean }>>
}

/** 対局の手を再生して、各抽選の候補と連動お題を拾う（棋譜の決定論再現も兼ねる）。 */
function replayDraws(island: SimIslandSpec, seed: number, commands: readonly AiCommand[]): DrawRecord[] {
  let state: EngineState = createInitialStateFromIsland(island.manifest, { civA: island.civA, civB: island.civB, rngSeed: seed })
  const draws: DrawRecord[] = []
  // 履歴はイベントから組み立てる（C は状態に記録しないため。採択案ではエンジンの記録と一致することを確かめる）。
  const history: Record<PlayerId, ChosenRuinsReward[]> = { A: [], B: [] }
  for (const command of commands) {
    const r = command.kind === "EndPlayerTurn" ? endPlayerTurn(state) : applyCommand(state, command)
    if (!r.ok) throw new Error(`再生で手が拒否された: seed=${seed} ${r.reason}`)
    state = r.state
    for (const e of r.events) {
      if (e.kind === "RuinsExplored" && e.rewardId !== undefined) {
        history[e.player].push({ rewardId: e.rewardId, warPrepGranted: (e.warPrepGranted ?? 0) > 0 })
      }
      if (e.kind !== "ObjectiveOffered") continue
      const linked = linkedObjectiveIdsOf(history[e.player])
      draws.push({ player: e.player, offered: e.candidates.map((c) => c.id), linked: [...linked] })
    }
    if (state.config.objectivesByRuinsReward) {
      for (const p of ["A", "B"] as const) {
        if (JSON.stringify(chosenRuinsRewardsOf(state.chosenRuinsRewards, p)) !== JSON.stringify(history[p])) {
          throw new Error(`エンジンの報酬履歴がイベントと一致しない: seed=${seed} ${p}`)
        }
      }
    }
  }
  return draws
}

export function playArmGame(arm: ArmId, islandId: string, civ: string, seed: number, swap: boolean, salt: number): GameRecord {
  const island: SimIslandSpec = { manifest: manifestFor(arm, getCoreIslandManifest(islandId)), civA: civ, civB: civ }
  const result = playSimMatch({
    island,
    variant: VARIANT,
    seed,
    policyA: "noisy-heuristic",
    policyB: "noisy-heuristic",
    profileA: "balanced",
    profileB: "balanced",
    searchSeed: deriveSearchSeed(salt, seed),
    swapSearchStreams: swap,
    collectStats: true,
  })
  if (result.infoRegime !== "observation_only_fog_on") throw new Error(`情報前提が違う: ${result.infoRegime}`)
  const summary = result.objectivesSummary
  return {
    seed,
    swap,
    aScore: result.winner === "WinnerA" ? 1 : result.winner === "WinnerB" ? 0 : 0.5,
    draws: replayDraws(island, seed, result.commands),
    chosen: {
      A: { chosenId: summary?.A.chosenId ?? null, completed: summary?.A.completed ?? false },
      B: { chosenId: summary?.B.chosenId ?? null, completed: summary?.B.completed ?? false },
    },
  }
}

export interface ArmSummary {
  readonly arm: ArmId
  readonly islandId: string
  readonly games: number
  readonly aScorePct: number
  readonly aScoreCi95: readonly [number, number]
  readonly seatDeviationPt: number
  readonly sharePct: Readonly<Record<string, number>>
  readonly shareVariance: number
  readonly chosenPct: Readonly<Record<string, number>>
  readonly achievementPct: number
  readonly achievementByObjective: Readonly<Record<string, string>>
  readonly drawsWithLinked: number
  readonly linkedHitPct: number
  readonly chosenLinkedPct: number
}

export function summarize(arm: ArmId, islandId: string, seatBaseline: number, games: readonly GameRecord[]): ArmSummary {
  const n = games.length
  const mean = games.reduce((s, g) => s + g.aScore, 0) / n
  const sd = Math.sqrt(games.reduce((s, g) => s + (g.aScore - mean) ** 2, 0) / Math.max(1, n - 1))
  const half = (1.96 * sd) / Math.sqrt(n)
  const offered = games.flatMap((g) => g.draws.flatMap((d) => d.offered))
  const sharePct = Object.fromEntries(OBJECTIVE_IDS.map((id) => [id, (100 * offered.filter((o) => o === id).length) / Math.max(1, offered.length)]))
  const shares = OBJECTIVE_IDS.map((id) => sharePct[id])
  const shareMean = shares.reduce((a, b) => a + b, 0) / shares.length
  const shareVariance = shares.reduce((s, v) => s + (v - shareMean) ** 2, 0) / shares.length
  const picks = games.flatMap((g) => (["A", "B"] as const).map((p) => g.chosen[p])).filter((c) => c.chosenId !== null)
  const chosenPct = Object.fromEntries(OBJECTIVE_IDS.map((id) => [id, (100 * picks.filter((c) => c.chosenId === id).length) / Math.max(1, picks.length)]))
  const achievementByObjective = Object.fromEntries(
    OBJECTIVE_IDS.map((id) => {
      const of = picks.filter((c) => c.chosenId === id)
      return [id, `${of.filter((c) => c.completed).length}/${of.length}`]
    }),
  )
  const linkedDraws = games.flatMap((g) => g.draws).filter((d) => d.linked.length > 0)
  const chosenLinked = games.flatMap((g) =>
    g.draws.filter((d) => d.linked.length > 0).map((d) => g.chosen[d.player].chosenId).filter((id): id is string => id !== null),
  )
  const linkedOf = games.flatMap((g) => g.draws.filter((d) => d.linked.length > 0).map((d) => ({ d, id: g.chosen[d.player].chosenId })))
  return {
    arm,
    islandId,
    games: n,
    aScorePct: 100 * mean,
    aScoreCi95: [100 * (mean - half), 100 * (mean + half)],
    seatDeviationPt: 100 * mean - seatBaseline,
    sharePct,
    shareVariance,
    chosenPct,
    achievementPct: (100 * picks.filter((c) => c.completed).length) / Math.max(1, picks.length),
    achievementByObjective,
    drawsWithLinked: linkedDraws.length,
    linkedHitPct: (100 * linkedDraws.filter((d) => d.offered.some((o) => d.linked.includes(o))).length) / Math.max(1, linkedDraws.length),
    chosenLinkedPct:
      (100 * linkedOf.filter(({ d, id }) => id !== null && d.linked.includes(id)).length) / Math.max(1, chosenLinked.length),
  }
}

interface Options {
  readonly seeds: number
  readonly baseSeed: number
  readonly salt: number
  readonly out?: string
}

function parseArgs(argv: readonly string[]): Options {
  let seeds = DEFAULT_SEEDS
  let baseSeed = DEFAULT_BASE_SEED
  let out: string | undefined
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--seeds") seeds = Number(argv[++i])
    else if (argv[i] === "--base-seed") baseSeed = Number(argv[++i])
    else if (argv[i] === "--out") out = argv[++i]
    else throw new RangeError(`不明な引数: ${argv[i]}`)
  }
  return { seeds, baseSeed, salt: DEFAULT_SEARCH_SALT, ...(out !== undefined ? { out } : {}) }
}

const fmt = (v: number): string => v.toFixed(1)
const fmtSigned = (v: number): string => `${v >= 0 ? "+" : ""}${v.toFixed(1)}`

function main(): void {
  const opts = parseArgs(process.argv.slice(2))
  const started = Date.now()
  const arms: readonly ArmId[] = ["C", "linked"]
  const summaries: ArmSummary[] = []
  for (const island of ISLANDS) {
    for (const arm of arms) {
      const games: GameRecord[] = []
      for (let i = 0; i < opts.seeds; i++) {
        for (const swap of [false, true]) games.push(playArmGame(arm, island.id, island.civ, opts.baseSeed + i, swap, opts.salt))
      }
      summaries.push(summarize(arm, island.id, island.seatBaseline, games))
    }
  }
  const lines: string[] = []
  lines.push("# Issue #18 報酬に応じたお題の比較")
  lines.push("")
  lines.push(
    `情報前提 \`observation_only_fog_on\`・両席 noisy-heuristic（balanced）・無印文明・シード ${opts.baseSeed}〜${opts.baseSeed + opts.seeds - 1}（各2局、席交換対）・探索塩 0x${opts.salt.toString(16)}`,
  )
  lines.push("")
  lines.push("| 島 | 腕 | N | A席スコア | 95%CI | #7基準との差 | 撃破/到達/奪取/少数精鋭（提示%） | 分散 | 選択%（同順） | 達成率 | 達成（同順） | 連動抽選 | 連動提示率 | 連動選択率 |")
  lines.push("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|")
  for (const s of summaries) {
    lines.push(
      `| ${s.islandId} | ${s.arm} | ${s.games} | ${fmt(s.aScorePct)}% | [${fmt(s.aScoreCi95[0])}, ${fmt(s.aScoreCi95[1])}] | ${fmtSigned(s.seatDeviationPt)}pt | ${OBJECTIVE_IDS.map((id) => fmt(s.sharePct[id])).join(" / ")} | ${fmt(s.shareVariance)} | ${OBJECTIVE_IDS.map((id) => fmt(s.chosenPct[id])).join(" / ")} | ${fmt(s.achievementPct)}% | ${OBJECTIVE_IDS.map((id) => s.achievementByObjective[id]).join(" / ")} | ${s.drawsWithLinked} | ${fmt(s.linkedHitPct)}% | ${fmt(s.chosenLinkedPct)}% |`,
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
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) main()
