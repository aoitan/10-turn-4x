// Issue #10: 意思決定モデル（systemone API）を対戦相手に座らせ、heuristic(balanced) と対戦させる計測。
//
// 使い方（リポジトリの根から。Node 24）:
//   SYSTEMONE_URL=<ベースURL> SYSTEMONE_MODEL=<モデル名> node scripts/balance-research/systemone-bench.ts
//     # 標準: astral_sanctuary（6×6）・10 seed × 2席 = 20局 × 粒度 a / b
//   ... systemone-bench.ts --granularity a --seeds 1          # 試運転（粒度 a だけ 2 局）
//   ... systemone-bench.ts --out scripts/balance-research/results/issue-10-systemone-<モデル>.md
//   node scripts/balance-research/systemone-bench.ts --mock --seeds 1   # サーバーなしの配線確認（内蔵の擬似応答。結果は計測値ではない）
//
// オプション: --seeds N（既定 10）・--base-seed S（既定 20480000）・--granularity a,b・--island <IslandId>（既定 astral_sanctuary）・
//   --permutations K（既定 2: 元順＋逆順）・--max-choices M（既定 24）・--timeout-ms T（既定 60000）・--label <表のモデル列>（既定 SYSTEMONE_MODEL）・
//   --out <path>・--mock
//
// 情報前提（InfoRegime）: systemone 席は observation_only_fog_on（霧あり・観測射影のみ。state・instructions・criteria は
// sanitizeAiDecisionContext 済みの観測から作る）。相手席 heuristic(balanced) も observation_only_fog_on。全情報 MCTS は使わない。
// 席: 同じ seed でモデルを A と B の両方に置く。スコア = 勝ち1・引分0.5（モデル側）。局は直列に回す（推論サーバーの負荷を揃える）。
// 時間: モデル席の 1 判断（全並び順・2 段フォールバック込み）の performance.now() 差。粒度 b は手番ごとの 1 判断。
// 新規シード帯: 20480000〜（既存帯と重ならない）。
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { ISLAND_IDS } from "../../src/core/islands/index.ts"
import type { IslandId } from "../../src/core/islands/index.ts"
import type { PlayerId } from "../../src/core/types.ts"
import { createSystemOneStats, requireSystemOneEnvOrExit, summarizeStats } from "./lib/systemone-adapter.ts"
import type { FetchLike, Granularity, SystemOneEnv, SystemOneStats } from "./lib/systemone-adapter.ts"
import { playSystemOneMatch } from "./lib/systemone-match.ts"
import type { SystemOneGameRecord } from "./lib/systemone-match.ts"

export const DEFAULT_BASE_SEED = 20480000
export const DEFAULT_SEEDS = 10
export const INFO_REGIME = "observation_only_fog_on"

const CIV_OF: Readonly<Record<string, string>> = {
  astral_sanctuary: "astral_none",
  spore_veins: "spore_none",
  ferro_cogs: "ferro_none",
  classic_mediterranean: "none",
}

const GRANULARITY_LABEL: Readonly<Record<Granularity, string>> = { a: "1行動ごと", b: "手番まとめ" }

export interface CellResult {
  readonly label: string
  readonly granularity: Granularity
  readonly games: readonly SystemOneGameRecord[]
  readonly stats: SystemOneStats
}

/** 決着の内訳（勝・負・分 × 決着理由）。 */
export function outcomeBreakdown(games: readonly SystemOneGameRecord[]): string {
  const counts = new Map<string, number>()
  for (const g of games) {
    const head = g.score === 1 ? "勝" : g.score === 0 ? "負" : "分"
    const label = `${head}:${g.victoryReason}`
    counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  return [...counts.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => `${k} ${v}`).join("・")
}

export function formatRow(cell: CellResult): string {
  const n = cell.games.length
  const score = n === 0 ? Number.NaN : (100 * cell.games.reduce((a, g) => a + g.score, 0)) / n
  const targeted = cell.games.filter((g) => g.targetedEnemyCapital).length
  const { meanMs, agreementRate } = summarizeStats(cell.stats)
  const agree = agreementRate === null ? "—（1順のみ）" : `${(100 * agreementRate).toFixed(1)}%（${cell.stats.permutationAgreements}/${cell.stats.permutedQuestions}問）`
  return `| ${cell.label} | ${GRANULARITY_LABEL[cell.granularity]} | ${n} | ${score.toFixed(1)}% | ${outcomeBreakdown(cell.games)} | ${targeted}/${n} | ${meanMs.toFixed(0)}ms | ${agree} |`
}

export function formatMarkdown(cells: readonly CellResult[], meta: { island: string; seeds: number; baseSeed: number; permutations: number; maxChoices: number; command: string; mock: boolean }): string {
  const lines: string[] = []
  lines.push("# Issue #10 意思決定モデル（systemone）対 heuristic(balanced)")
  lines.push("")
  lines.push(`情報前提: systemone 席 ${INFO_REGIME}（霧あり・sanitizeAiDecisionContext 済みの観測のみ） / 相手 heuristic(balanced) ${INFO_REGIME}。全情報 MCTS は不使用。`)
  if (meta.mock) lines.push("**注意: --mock（内蔵の擬似応答）で回した配線確認であり、モデルの計測値ではない。**")
  lines.push(`島: ${meta.island}（6×6）。シード: ${meta.baseSeed}〜${meta.baseSeed + meta.seeds - 1}（${meta.seeds} seed × 2席 = 各 ${meta.seeds * 2} 局）。無印文明・能力なし。`)
  lines.push(`並び替え: ${meta.permutations} 順（元順${meta.permutations >= 2 ? "・逆順" : ""}${meta.permutations >= 3 ? "・回転" : ""}）の確率を平均。粒度 a の選択肢上限 ${meta.maxChoices}（超えたら主体→手の 2 段）。`)
  lines.push("「敵首都を狙った局」: モデル席の部隊が敵首都に隣接（または到達）したか、敵首都へ近づく海マスに進入した手番が 1 回以上あった局。")
  lines.push("")
  lines.push("| モデル | 粒度 | 局数 | 勝率 | 決着の内訳 | 敵首都を狙った局 | 1手の平均時間 | 並び替えで同じ手を選ぶ割合 |")
  lines.push("| --- | --- | --- | --- | --- | --- | --- | --- |")
  for (const c of cells) lines.push(formatRow(c))
  lines.push("")
  lines.push("## 補足の計数")
  lines.push("")
  lines.push("| 粒度 | 判断 | 問い | HTTP | 無効応答 | フォールバック | 2段 | 切り詰め | 未探索の聞き直し | エンジン拒否 | 打ち切り局 | A席勝率 | B席勝率 |")
  lines.push("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |")
  for (const c of cells) {
    const seat = (p: PlayerId): string => {
      const g = c.games.filter((x) => x.modelSeat === p)
      return g.length === 0 ? "—" : `${((100 * g.reduce((a, x) => a + x.score, 0)) / g.length).toFixed(0)}%`
    }
    const s = c.stats
    const sum = (f: (g: SystemOneGameRecord) => number): number => c.games.reduce((a, g) => a + f(g), 0)
    lines.push(
      `| ${GRANULARITY_LABEL[c.granularity]} | ${s.decisions} | ${s.questions} | ${s.httpCalls} | ${s.invalidResponses} | ${s.fallbacks} | ${s.twoStageDecisions} | ${s.truncatedQuestions} | ${sum((g) => g.unexploredRetries)} | ${sum((g) => g.engineRejections)} | ${c.games.filter((g) => g.truncated).length} | ${seat("A")} | ${seat("B")} |`,
    )
  }
  lines.push("")
  lines.push(`実行: \`${meta.command}\``)
  return `${lines.join("\n")}\n`
}

/** サーバーなしの配線確認用の擬似応答（criteria の先頭ほど少し高い確率。先頭偏りのあるモデルの真似）。 */
export const mockFetch: FetchLike = async (_url, init) => {
  const req = JSON.parse(init.body) as { model: string; questions: { action: { criteria: Record<string, string> } } }
  const keys = Object.keys(req.questions.action.criteria)
  const weights = keys.map((_, i) => 1 / (i + 2))
  const total = weights.reduce((a, b) => a + b, 0)
  const probabilities: Record<string, number> = {}
  keys.forEach((k, i) => (probabilities[k] = (weights[i] as number) / total))
  return {
    ok: true,
    status: 200,
    json: async () => ({ model: req.model, answers: { action: { type: "choice", choice: keys[0], probabilities, confidence: (weights[0] as number) / total } } }),
  }
}

function argValue(args: readonly string[], name: string): string | undefined {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}

function positiveInt(v: string | undefined, fallback: number, name: string): number {
  if (v === undefined) return fallback
  const n = Number(v)
  if (!Number.isInteger(n) || n < 1) throw new Error(`${name} は 1 以上の整数: ${v}`)
  return n
}

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const mock = args.includes("--mock")
  const env: SystemOneEnv = mock ? { url: "http://mock.invalid", model: "mock" } : requireSystemOneEnvOrExit()
  const seeds = positiveInt(argValue(args, "--seeds"), DEFAULT_SEEDS, "--seeds")
  const baseSeed = positiveInt(argValue(args, "--base-seed"), DEFAULT_BASE_SEED, "--base-seed")
  const permutations = positiveInt(argValue(args, "--permutations"), 2, "--permutations")
  const maxChoices = positiveInt(argValue(args, "--max-choices"), 24, "--max-choices")
  const timeoutMs = positiveInt(argValue(args, "--timeout-ms"), 60000, "--timeout-ms")
  const island = (argValue(args, "--island") ?? "astral_sanctuary") as IslandId
  if (!(ISLAND_IDS as readonly string[]).includes(island)) throw new Error(`未知の島: ${island}`)
  const civ = CIV_OF[island] ?? "astral_none"
  const grans = (argValue(args, "--granularity") ?? "a,b").split(",").map((g) => g.trim())
  if (grans.some((g) => g !== "a" && g !== "b")) throw new Error(`--granularity は a,b の組み合わせ: ${grans.join(",")}`)
  const label = argValue(args, "--label") ?? env.model
  const out = argValue(args, "--out")

  const cells: CellResult[] = []
  for (const g of grans as Granularity[]) {
    const stats = createSystemOneStats()
    const games: SystemOneGameRecord[] = []
    for (let i = 0; i < seeds; i++) {
      for (const seat of ["A", "B"] as const) {
        const seed = baseSeed + i
        const rec = await playSystemOneMatch({
          islandId: island,
          civ,
          seed,
          modelSeat: seat,
          granularity: g,
          decide: { env, permutations, maxChoices, timeoutMs, stats, ...(mock ? { fetchImpl: mockFetch } : {}) },
        })
        games.push(rec)
        process.stderr.write(`[${g}] seed=${seed} seat=${seat} → ${rec.winner}/${rec.victoryReason} T${rec.turns}${rec.targetedEnemyCapital ? " 首都狙い" : ""}\n`)
      }
    }
    cells.push({ label, granularity: g, games, stats })
  }
  const md = formatMarkdown(cells, {
    island,
    seeds,
    baseSeed,
    permutations,
    maxChoices,
    mock,
    command: `node scripts/balance-research/systemone-bench.ts ${args.join(" ")}`.trim(),
  })
  process.stdout.write(md)
  if (out !== undefined) {
    const path = resolve(out)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, md)
    process.stderr.write(`書き出し: ${path}\n`)
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e: unknown) => {
    process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`)
    process.exit(1)
  })
}
