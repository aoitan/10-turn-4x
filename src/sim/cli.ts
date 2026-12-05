// M7a-04: npm run sim:balance の CLI。IO（node:fs / node:path / process）はこのファイルだけに置く。
// 使い方: npm run sim:balance -- [--group all|baseline|resource|ruins|econ-treasury|econ-tiles] [--variant <id>] [--board <BoardId>]
//   [--mcts-games <n>] [--noisy-games <n>] [--iterations <n>] [--rollout-steps <n>] [--seed <n>] [--out <path>]
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { BOARD_IDS } from "../core/types.ts"
import type { BoardId } from "../core/types.ts"
import { formatBalanceSweepMarkdown } from "./report.ts"
import { BALANCE_SWEEP_VARIANTS, DEFAULT_SWEEP_OPTIONS, SWEEP_GROUP_IDS, runBalanceSweep } from "./sweep.ts"
import type { BalanceSweepOptions } from "./sweep.ts"
import type { SweepGroupId } from "./types.ts"

interface CliArgs {
  readonly options: BalanceSweepOptions
  readonly out: string | null
}

function fail(message: string): never {
  process.stderr.write(`sim:balance: ${message}\n`)
  process.exit(2)
}

function parseInteger(flag: string, value: string | undefined, min: number): number {
  const n = Number(value)
  if (value === undefined || !Number.isInteger(n) || n < min) fail(`${flag} には ${min} 以上の整数が必要: ${String(value)}`)
  return n
}

function parseArgs(argv: readonly string[]): CliArgs {
  let { boardId, group, mctsGames, noisyGames, iterations, rolloutSteps, baseSeed } = DEFAULT_SWEEP_OPTIONS
  let variantId: string | undefined
  let out: string | null = null
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]
    const value = argv[i + 1]
    switch (flag) {
      case "--group":
        if (value !== "all" && !SWEEP_GROUP_IDS.includes(value as SweepGroupId)) fail(`--group が不正: ${String(value)}`)
        group = value as SweepGroupId | "all"
        break
      case "--variant":
        if (!BALANCE_SWEEP_VARIANTS.some((v) => v.id === value)) fail(`--variant が不正: ${String(value)}`)
        variantId = value
        break
      case "--board":
        if (!BOARD_IDS.includes(value as BoardId)) fail(`--board が不正: ${String(value)}`)
        boardId = value as BoardId
        break
      case "--mcts-games":
        mctsGames = parseInteger(flag, value, 0)
        break
      case "--noisy-games":
        noisyGames = parseInteger(flag, value, 0)
        break
      case "--iterations":
        iterations = parseInteger(flag, value, 1)
        break
      case "--rollout-steps":
        rolloutSteps = parseInteger(flag, value, 1)
        break
      case "--seed":
        baseSeed = parseInteger(flag, value, 0)
        break
      case "--out":
        if (value === undefined) fail("--out にはパスが必要")
        out = value
        break
      default:
        fail(`不明な引数: ${String(flag)}`)
    }
    i++
  }
  return { options: { boardId, group, variantId, mctsGames, noisyGames, iterations, rolloutSteps, baseSeed }, out }
}

function main(): void {
  const { options, out } = parseArgs(process.argv.slice(2))
  const started = process.hrtime.bigint()
  const suite = runBalanceSweep({ ...options, onProgress: (m) => process.stderr.write(`  ${m}\n`) })
  const elapsedMs = Number((process.hrtime.bigint() - started) / 1_000_000n)
  const markdown = formatBalanceSweepMarkdown({ ...suite, elapsedMs })
  if (out === null) {
    process.stdout.write(markdown)
  } else {
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, markdown, "utf8")
    process.stderr.write(`sim:balance: ${out} に出力（${(elapsedMs / 1000).toFixed(1)} 秒）\n`)
  }
}

main()
