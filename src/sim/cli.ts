// M7a-04: npm run sim:balance の CLI。IO（node:fs / node:path / process）はこのファイルだけに置く。
// 使い方: npm run sim:balance -- [--group all|baseline|resource|ruins|econ-treasury|econ-tiles] [--variant <id>] [--board <SimBoardId>]
//   [--variants <json-path>]（カスタム条件の配列 { id, label, description?, group?, fogEnabled?, configOverrides }。基準が先頭に付く）
//   [--mcts-games <n>] [--noisy-games <n>] [--ismcts-games <n>] [--iterations <n>] [--rollout-steps <n>] [--seed <n>] [--search-seed <n>] [--out <path>]
//   [--profile <p> | --profile-a <p> --profile-b <p>]（noisy-heuristic・ismcts に有効。p は balanced|aggressive|science|economic）
//   [--island <islandId> [--civ-a <civId>] [--civ-b <civId>]]（M14: 島マニフェストで対局。文明の既定は島の Ruleset の先頭の文明）
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { AI_PROFILES } from "../core/ai.ts"
import type { AiProfile } from "../core/ai.ts"
import { validatePlayerAbilities } from "../core/civ-abilities.ts"
import type { CivAbilityId } from "../core/civ-abilities.ts"
import { ISLAND_IDS, getCoreIslandManifest } from "../core/islands/index.ts"
import { SIM_BOARD_IDS } from "./experimental-boards.ts"
import type { SimBoardId } from "./experimental-boards.ts"
import { formatBalanceSweepMarkdown } from "./report.ts"
import { BALANCE_SWEEP_VARIANTS, DEFAULT_SWEEP_OPTIONS, SWEEP_GROUP_IDS, parseSweepVariants, runBalanceSweep } from "./sweep.ts"
import type { BalanceSweepOptions } from "./sweep.ts"
import type { RuleSweepVariant, SimIslandSpec, SweepGroupId } from "./types.ts"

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

/** --variants の JSON ファイルを読んで検証する。不備は理由つきで終了コード 2。 */
function loadVariants(path: string): RuleSweepVariant[] {
  let text: string
  try {
    text = readFileSync(path, "utf8")
  } catch (e) {
    return fail(`--variants のファイルを読めない: ${path}（${e instanceof Error ? e.message : String(e)}）`)
  }
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch (e) {
    return fail(`--variants の JSON が不正: ${path}（${e instanceof Error ? e.message : String(e)}）`)
  }
  try {
    return parseSweepVariants(json)
  } catch (e) {
    return fail(`--variants の内容が不正: ${path}\n  ${e instanceof Error ? e.message : String(e)}`)
  }
}

function parseProfile(flag: string, value: string | undefined): AiProfile {
  if (value === undefined || !AI_PROFILES.includes(value as AiProfile)) {
    fail(`${flag} が不正: ${String(value)}（${AI_PROFILES.join(", ")}）`)
  }
  return value as AiProfile
}

function parseArgs(argv: readonly string[]): CliArgs {
  let { boardId, group, mctsGames, noisyGames, iterations, rolloutSteps, baseSeed } = DEFAULT_SWEEP_OPTIONS
  let ismctsGames = 0
  let variantId: string | undefined
  let variantsPath: string | undefined
  let profileA: AiProfile | undefined
  let profileB: AiProfile | undefined
  let searchSeed: number | undefined
  let islandId: string | undefined
  let civA: string | undefined
  let civB: string | undefined
  let abilitiesA: readonly CivAbilityId[] | undefined
  let abilitiesB: readonly CivAbilityId[] | undefined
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
        variantId = value
        break
      case "--variants":
        if (value === undefined) fail("--variants には JSON ファイルのパスが必要")
        variantsPath = value
        break
      case "--board":
        if (!SIM_BOARD_IDS.includes(value as SimBoardId)) fail(`--board が不正: ${String(value)}（${SIM_BOARD_IDS.join(", ")}）`)
        boardId = value as SimBoardId
        break
      case "--mcts-games":
        mctsGames = parseInteger(flag, value, 0)
        break
      case "--noisy-games":
        noisyGames = parseInteger(flag, value, 0)
        break
      case "--ismcts-games":
        ismctsGames = parseInteger(flag, value, 0)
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
      case "--search-seed":
        searchSeed = parseInteger(flag, value, 0)
        break
      case "--profile": {
        const p = parseProfile(flag, value)
        profileA = p
        profileB = p
        break
      }
      case "--profile-a":
        profileA = parseProfile(flag, value)
        break
      case "--profile-b":
        profileB = parseProfile(flag, value)
        break
      case "--island":
        if (!ISLAND_IDS.includes(value as (typeof ISLAND_IDS)[number])) fail(`--island が不正: ${String(value)}（${ISLAND_IDS.join(", ")}）`)
        islandId = value
        break
      case "--civ-a":
        if (value === undefined) fail("--civ-a には文明 ID が必要")
        civA = value
        break
      case "--civ-b":
        if (value === undefined) fail("--civ-b には文明 ID が必要")
        civB = value
        break
      case "--abilities-a":
        if (value === undefined) fail("--abilities-a にはカンマ区切りの能力 ID が必要")
        try {
          abilitiesA = value.trim() === "" ? [] : validatePlayerAbilities(value.split(",").map((s) => s.trim()))
        } catch (e) {
          fail(`--abilities-a が不正: ${e instanceof Error ? e.message : String(e)}`)
        }
        break
      case "--abilities-b":
        if (value === undefined) fail("--abilities-b にはカンマ区切りの能力 ID が必要")
        try {
          abilitiesB = value.trim() === "" ? [] : validatePlayerAbilities(value.split(",").map((s) => s.trim()))
        } catch (e) {
          fail(`--abilities-b が不正: ${e instanceof Error ? e.message : String(e)}`)
        }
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
  // --variant は引数の順序に依存しないよう、全引数を読んだあとで検証する（--variants があればその中の ID）。
  const variants = variantsPath === undefined ? undefined : loadVariants(variantsPath)
  if (variantId !== undefined) {
    const known = variants ?? BALANCE_SWEEP_VARIANTS
    if (!known.some((v) => v.id === variantId)) fail(`--variant が不正: ${variantId}`)
  }
  let island: SimIslandSpec | undefined
  if (islandId === undefined) {
    if (civA !== undefined || civB !== undefined) fail("--civ-a / --civ-b は --island と一緒に指定する")
    if (abilitiesA !== undefined || abilitiesB !== undefined) fail("--abilities-a / --abilities-b は --island と一緒に指定する")
  } else {
    const manifest = getCoreIslandManifest(islandId)
    const civIds = Object.keys(manifest.ruleset.civilizations)
    for (const [flag, civ] of [["--civ-a", civA], ["--civ-b", civB]] as const) {
      if (civ !== undefined && !civIds.includes(civ)) fail(`${flag} が不正: ${civ}（${civIds.join(", ")}）`)
    }
    island = {
      manifest,
      civA: civA ?? civIds[0],
      civB: civB ?? civIds[0],
      ...(abilitiesA !== undefined && abilitiesA.length > 0 ? { abilitiesA } : {}),
      ...(abilitiesB !== undefined && abilitiesB.length > 0 ? { abilitiesB } : {}),
    }
    boardId = (manifest.scenario.boardLabel ?? boardId) as SimBoardId
  }
  return {
    options: {
      boardId,
      ...(island !== undefined ? { island } : {}),
      group,
      variantId,
      variants,
      variantsPath,
      mctsGames,
      noisyGames,
      ismctsGames,
      iterations,
      rolloutSteps,
      baseSeed,
      profileA,
      profileB,
      searchSeed,
    },
    out,
  }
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
