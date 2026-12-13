// M7a-04: grid7x7_hex 上のルール値掃引（基準＋4 軸）と統計・注目局の抽出。
// 同一のシード群（baseSeed + 0..n-1）を全条件・全探索エンジンで使い、横並び比較にする。IO・時刻・乱数に依存しない。
import type { AiProfile } from "../core/ai.ts"
import { DEFAULT_RULE_CONFIG, createRuleConfig } from "../core/ruleset.ts"
import type { RuleConfig } from "../core/ruleset.ts"
import type { TechId, VictoryReason } from "../core/types.ts"
import { TECH_IDS } from "../core/types.ts"
import type { SimBoardId } from "./experimental-boards.ts"
import { DEFAULT_MCTS_ITERATIONS, DEFAULT_MCTS_ROLLOUT_STEPS } from "./mcts.ts"
import { playSimMatch, resolvePolicyInfoRegime } from "./policies.ts"
import { CUSTOM_GROUP_ID } from "./types.ts"
import type { ExtractedReplay, InfoRegime, ReplayKind, RuleSweepVariant, SimIslandSpec, SimMatchResult, SweepGroupId, VariantSweepSummary } from "./types.ts"

const variant = (
  id: string,
  group: SweepGroupId,
  label: string,
  description: string,
  configOverrides: RuleSweepVariant["configOverrides"],
): RuleSweepVariant => ({ id, group, label, description, fogEnabled: true, configOverrides })

/** 基準＋4 軸の 10 条件（DEFAULT_RULE_CONFIG 基準・霧あり）。 */
export const BALANCE_SWEEP_VARIANTS: readonly RuleSweepVariant[] = Object.freeze([
  variant("baseline", "baseline", "基準（現行 DEFAULT_RULE_CONFIG）", "資源ボーナス 2／飛び地 1、遺跡 資金+4・科学+4、経済勝利 資金 36・接続 8", {}),
  variant("resource-bonus-1", "resource", "資源資金ボーナス +1", "resourceBonusTreasury 1・resourceEnclaveBonusTreasury 1", {
    resourceBonusTreasury: 1,
    resourceEnclaveBonusTreasury: 1,
  }),
  variant("resource-bonus-0", "resource", "資源資金ボーナス 0", "resourceBonusTreasury 0・resourceEnclaveBonusTreasury 0", {
    resourceBonusTreasury: 0,
    resourceEnclaveBonusTreasury: 0,
  }),
  variant("ruins-treasury-only", "ruins", "遺跡 資金のみ", "ruinsExploreTreasury 4・ruinsExploreScience 0", { ruinsExploreTreasury: 4, ruinsExploreScience: 0 }),
  variant("ruins-science-only", "ruins", "遺跡 科学のみ", "ruinsExploreTreasury 0・ruinsExploreScience 4", { ruinsExploreTreasury: 0, ruinsExploreScience: 4 }),
  variant("ruins-none", "ruins", "遺跡 報酬なし", "ruinsExploreTreasury 0・ruinsExploreScience 0", { ruinsExploreTreasury: 0, ruinsExploreScience: 0 }),
  variant("econ-treasury-48", "econ-treasury", "経済勝利 資金 48", "economicVictoryTreasury 48", { economicVictoryTreasury: 48 }),
  variant("econ-treasury-60", "econ-treasury", "経済勝利 資金 60", "economicVictoryTreasury 60", { economicVictoryTreasury: 60 }),
  variant("econ-tiles-12", "econ-tiles", "経済勝利 接続 12 マス（陸 32%）", "economicVictoryTiles 12", { economicVictoryTiles: 12 }),
  variant("econ-tiles-16", "econ-tiles", "経済勝利 接続 16 マス（陸 42%）", "economicVictoryTiles 16", { economicVictoryTiles: 16 }),
])

export const SWEEP_GROUP_IDS = ["baseline", "resource", "ruins", "econ-treasury", "econ-tiles"] as const satisfies readonly SweepGroupId[]
export const DEFAULT_BASE_SEED = 20261205
/** ismcts 掃引の探索シード元の既定（対局 seed とは無関係）。 */
export const DEFAULT_SWEEP_SEARCH_SEED = 0x517cc1b7

export interface BalanceSweepOptions {
  readonly boardId: SimBoardId
  /** M14: 指定すると島マニフェストで各局を始める（boardId は表示用。条件の configOverrides は使わない）。 */
  readonly island?: SimIslandSpec
  readonly group: SweepGroupId | "all"
  /** 指定すると、その条件（と基準）だけを実行する。 */
  readonly variantId?: string
  /**
   * カスタム条件（--variants JSON）。指定すると既定の 10 条件の代わりに、基準＋この条件を実行する。
   * group は無視され、スイートの group は "custom" になる。variantId はこの配列から選ぶ。
   */
  readonly variants?: readonly RuleSweepVariant[]
  /** --variants で渡した JSON のパス。再現コマンドにそのまま出す（プログラム呼び出しでは未指定）。 */
  readonly variantsPath?: string
  readonly mctsGames: number
  readonly noisyGames: number
  /** ismcts 同士の局数（既定 0）。霧あり条件（fogEnabled=true）だけで回す。 */
  readonly ismctsGames?: number
  readonly iterations: number
  readonly rolloutSteps: number
  readonly baseSeed: number
  readonly profileA?: AiProfile
  readonly profileB?: AiProfile
  /** 探索シードの元。局 idx に対し searchSeed + idx を渡す。ismcts 掃引では未指定でも DEFAULT_SWEEP_SEARCH_SEED。 */
  readonly searchSeed?: number
  readonly onProgress?: (message: string) => void
}

export interface BalanceSweepSuite {
  readonly boardId: SimBoardId
  readonly group: SweepGroupId | "all" | typeof CUSTOM_GROUP_ID
  readonly baseSeed: number
  readonly variantsPath?: string
  readonly mctsGames: number
  readonly noisyGames: number
  /** 0 を超えるときだけ設定する（既定出力を変えない）。 */
  readonly ismctsGames?: number
  /** 明示指定されたプロファイル（指定時のみ。再現コマンドの復元用）。 */
  readonly profileA?: AiProfile
  readonly profileB?: AiProfile
  /** 探索シードの元（ismcts 掃引または --search-seed 明示時のみ）。 */
  readonly searchSeed?: number
  readonly iterations: number
  readonly rolloutSteps: number
  /** 実行した条件（基準が先頭）。 */
  readonly variants: readonly RuleSweepVariant[]
  /** 情報前提ごと（全情報 MCTS → 観測のみ）、条件順。 */
  readonly summaries: readonly VariantSweepSummary[]
  /** CLI が計測した所要時間（ミリ秒）。純粋モジュールでは計測しない。 */
  readonly elapsedMs?: number
}

export const DEFAULT_SWEEP_OPTIONS: Required<
  Omit<BalanceSweepOptions, "variantId" | "variants" | "variantsPath" | "ismctsGames" | "profileA" | "profileB" | "searchSeed" | "onProgress" | "island">
> = Object.freeze({
  boardId: "grid7x7_hex",
  group: "all",
  mctsGames: 4,
  noisyGames: 24,
  iterations: DEFAULT_MCTS_ITERATIONS,
  rolloutSteps: DEFAULT_MCTS_ROLLOUT_STEPS,
  baseSeed: DEFAULT_BASE_SEED,
})

/** 実行対象の条件。基準は常に先頭に置く。 */
export function selectVariants(group: SweepGroupId | "all", variantId?: string): readonly RuleSweepVariant[] {
  const baseline = BALANCE_SWEEP_VARIANTS[0]
  const rest = BALANCE_SWEEP_VARIANTS.filter((v) => v.id !== baseline.id)
  const picked = variantId !== undefined ? rest.filter((v) => v.id === variantId) : group === "all" ? rest : rest.filter((v) => v.group === group)
  return [baseline, ...picked]
}

const BASELINE_VARIANT_ID = BALANCE_SWEEP_VARIANTS[0].id
const RULE_CONFIG_KEYS: ReadonlySet<string> = new Set(Object.keys(DEFAULT_RULE_CONFIG))

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

/**
 * --variants の JSON（パース済みの値）を掃引条件へ検証・正規化する。不正なら、どの要素のどこが悪いかを書いた Error を投げる。
 * 必須: id（非空・重複なし・"baseline" は予約）/ label / configOverrides（RuleConfig の既知キーで createRuleConfig を通る値）。
 * 省略可: description（既定 ""）/ group（既定 "custom"）/ fogEnabled（既定 true）。基準条件は掃引側が先頭に足す。
 */
export function parseSweepVariants(input: unknown): RuleSweepVariant[] {
  if (!Array.isArray(input)) throw new Error("variants は条件オブジェクトの配列でなければならない")
  if (input.length === 0) throw new Error("variants は 1 件以上の条件が必要（空配列は不可）")
  const seen = new Set<string>()
  return input.map((raw: unknown, index: number): RuleSweepVariant => {
    const at = `variants[${index}]`
    if (!isRecord(raw)) throw new Error(`${at} はオブジェクトでなければならない`)
    const { id, label, description, group, fogEnabled, configOverrides } = raw
    if (typeof id !== "string" || id.trim() === "") throw new Error(`${at}.id は空でない文字列が必要`)
    if (id === BASELINE_VARIANT_ID) throw new Error(`${at}.id に "${BASELINE_VARIANT_ID}" は使えない（基準条件の予約 ID）`)
    if (seen.has(id)) throw new Error(`${at}.id が重複している: ${id}`)
    seen.add(id)
    if (typeof label !== "string" || label.trim() === "") throw new Error(`${at}（${id}）.label は空でない文字列が必要`)
    if (description !== undefined && typeof description !== "string") throw new Error(`${at}（${id}）.description は文字列でなければならない`)
    if (group !== undefined && (typeof group !== "string" || group.trim() === "")) throw new Error(`${at}（${id}）.group は空でない文字列でなければならない`)
    if (fogEnabled !== undefined && typeof fogEnabled !== "boolean") throw new Error(`${at}（${id}）.fogEnabled は真偽値でなければならない`)
    if (!isRecord(configOverrides)) throw new Error(`${at}（${id}）.configOverrides はオブジェクトが必要`)
    for (const key of Object.keys(configOverrides)) {
      if (!RULE_CONFIG_KEYS.has(key)) throw new Error(`${at}（${id}）.configOverrides に未知のルール値がある: ${key}`)
    }
    try {
      createRuleConfig({ ...(configOverrides as Partial<RuleConfig>), fogEnabled: fogEnabled ?? true })
    } catch (e) {
      throw new Error(`${at}（${id}）.configOverrides が不正: ${e instanceof Error ? e.message : String(e)}`)
    }
    return {
      id,
      group: group ?? CUSTOM_GROUP_ID,
      label,
      description: description ?? "",
      fogEnabled: fogEnabled ?? true,
      configOverrides: configOverrides as Partial<RuleConfig>,
    }
  })
}

const mean = (xs: readonly number[]): number => (xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length)
const isDecisive = (m: SimMatchResult): boolean => m.winner === "WinnerA" || m.winner === "WinnerB"

function toReplay(kind: ReplayKind, title: string, m: SimMatchResult): ExtractedReplay {
  return {
    kind,
    title,
    seed: m.seed,
    boardId: m.boardId,
    variantId: m.variantId,
    configOverrides: m.configOverrides,
    fogEnabled: m.fogEnabled,
    infoRegime: m.infoRegime,
    policyA: m.policyA,
    policyB: m.policyB,
    ...(m.profileA !== undefined ? { profileA: m.profileA } : {}),
    ...(m.profileB !== undefined ? { profileB: m.profileB } : {}),
    ...(m.searchSeed !== undefined ? { searchSeed: m.searchSeed } : {}),
    winner: m.winner,
    victoryReason: m.victoryReason,
    turns: m.turns,
    vpA: m.vpA,
    vpB: m.vpB,
    commands: m.commands,
  }
}

/** 最短勝利局・最大 VP 差局・少数勝利種別局を抽出する（同点はシード昇順）。 */
export function extractReplays(matches: readonly SimMatchResult[]): ExtractedReplay[] {
  const out: ExtractedReplay[] = []
  const bySeed = [...matches].sort((a, b) => a.seed - b.seed)
  const decisive = bySeed.filter(isDecisive)
  if (decisive.length > 0) {
    const shortest = decisive.reduce((best, m) => (m.turns < best.turns ? m : best))
    out.push(toReplay("shortest-win", `最短勝利局（${shortest.turns} ターン）`, shortest))
  }
  if (bySeed.length > 0) {
    const widest = bySeed.reduce((best, m) => (Math.abs(m.vpA - m.vpB) > Math.abs(best.vpA - best.vpB) ? m : best))
    out.push(toReplay("largest-vp-gap", `最大 VP 差局（|A−B| = ${Math.abs(widest.vpA - widest.vpB)}）`, widest))
  }
  const counts = new Map<VictoryReason, number>()
  for (const m of decisive) counts.set(m.victoryReason, (counts.get(m.victoryReason) ?? 0) + 1)
  if (counts.size >= 2) {
    const rarest = [...counts.entries()].sort((x, y) => x[1] - y[1] || (x[0] < y[0] ? -1 : 1))[0][0]
    const pick = decisive.filter((m) => m.victoryReason === rarest).reduce((best, m) => (m.turns < best.turns ? m : best))
    out.push(toReplay("notable-win-reason", `少数勝利種別局（${rarest}・${counts.get(rarest)} 局）`, pick))
  }
  return out
}

/** 実行する条件。カスタム条件があれば基準＋カスタム（variantId で絞れる）、なければ既定の掃引。 */
function selectRunVariants(options: BalanceSweepOptions): readonly RuleSweepVariant[] {
  if (options.variants === undefined) return selectVariants(options.group, options.variantId)
  const picked = options.variantId !== undefined ? options.variants.filter((v) => v.id === options.variantId) : options.variants
  return [BALANCE_SWEEP_VARIANTS[0], ...picked]
}

/** 同一条件・同一情報前提の試合群を集計する。 */
export function summarizeMatches(variantDef: RuleSweepVariant, infoRegime: InfoRegime, matches: readonly SimMatchResult[]): VariantSweepSummary {
  const games = matches.length
  const winsA = matches.filter((m) => m.winner === "WinnerA").length
  const winsB = matches.filter((m) => m.winner === "WinnerB").length
  const draws = games - winsA - winsB
  const victoryReasons: Partial<Record<VictoryReason, number>> = {}
  for (const m of matches) victoryReasons[m.victoryReason] = (victoryReasons[m.victoryReason] ?? 0) + 1
  const rate = (n: number): number => (games === 0 ? 0 : n / games)
  const techUnlockRates = Object.fromEntries(
    TECH_IDS.map((tech: TechId): [TechId, number] => {
      const count = matches.reduce((sum, m) => sum + (m.techsUnlocked.A.includes(tech) ? 1 : 0) + (m.techsUnlocked.B.includes(tech) ? 1 : 0), 0)
      return [tech, games === 0 ? 0 : count / (games * 2)]
    }),
  ) as Record<TechId, number>
  return {
    variant: variantDef,
    infoRegime,
    fogEnabled: variantDef.fogEnabled,
    games,
    winsA,
    winsB,
    draws,
    winRateA: rate(winsA),
    winRateB: rate(winsB),
    drawRate: rate(draws),
    victoryReasons,
    avgTurns: mean(matches.map((m) => m.turns)),
    minTurns: games === 0 ? 0 : Math.min(...matches.map((m) => m.turns)),
    avgVpA: mean(matches.map((m) => m.vpA)),
    avgVpB: mean(matches.map((m) => m.vpB)),
    avgVpDiffA: mean(matches.map((m) => m.vpA - m.vpB)),
    techUnlockRates,
    avgFacilitiesBuilt: mean(matches.map((m) => m.facilitiesBuilt)),
    avgRecruits: mean(matches.map((m) => m.recruitCount)),
    avgRecruitMisfires: mean(matches.map((m) => m.recruitMisfireCount)),
    avgResearches: mean(matches.map((m) => m.researchCount)),
    avgRuinsExplored: mean(matches.map((m) => m.ruinsExplored)),
    replays: extractReplays(matches),
  }
}

/** 掃引を実行する。mcts-fullinfo 同士（霧無視）と noisy-heuristic 同士（霧遵守）の 2 つの情報前提で、同一シード群を回す。 */
export function runBalanceSweep(options: BalanceSweepOptions): BalanceSweepSuite {
  const variants = selectRunVariants(options)
  const summaries: VariantSweepSummary[] = []
  const seeds = (n: number): number[] => Array.from({ length: n }, (_, i) => options.baseSeed + i)
  // 従来方式（mcts / noisy）は --search-seed 明示時だけ独立探索シードを渡す（未指定は M2 HEAD 互換）。
  const explicitSearch = (idx: number): { searchSeed?: number } =>
    options.searchSeed === undefined ? {} : { searchSeed: (options.searchSeed + idx) >>> 0 }
  const mctsOptions = { iterations: options.iterations, maxRolloutSteps: options.rolloutSteps }
  if (options.mctsGames > 0) {
    for (const v of variants) {
      options.onProgress?.(`mcts-fullinfo ${v.id}`)
      const matches = seeds(options.mctsGames).map((seed, idx) =>
        playSimMatch({
          boardId: options.boardId,
          ...(options.island !== undefined ? { island: options.island } : {}),
          variant: v,
          seed,
          ...explicitSearch(idx),
          policyA: "mcts-fullinfo",
          policyB: "mcts-fullinfo",
          mctsOptions,
          ...(options.profileA !== undefined ? { profileA: options.profileA } : {}),
          ...(options.profileB !== undefined ? { profileB: options.profileB } : {}),
        }),
      )
      summaries.push(summarizeMatches(v, "full_info_ignores_fog", matches))
    }
  }
  if (options.noisyGames > 0) {
    for (const v of variants) {
      options.onProgress?.(`noisy-heuristic ${v.id}`)
      const matches = seeds(options.noisyGames).map((seed, idx) =>
        playSimMatch({
          boardId: options.boardId,
          ...(options.island !== undefined ? { island: options.island } : {}),
          variant: v,
          seed,
          ...explicitSearch(idx),
          policyA: "noisy-heuristic",
          policyB: "noisy-heuristic",
          profileA: options.profileA,
          profileB: options.profileB,
        }),
      )
      summaries.push(summarizeMatches(v, resolvePolicyInfoRegime("noisy-heuristic", v.fogEnabled), matches))
    }
  }
  const ismctsGames = options.ismctsGames ?? 0
  if (ismctsGames > 0) {
    for (const v of variants) {
      if (!v.fogEnabled) continue
      options.onProgress?.(`ismcts ${v.id}`)
      const matches = seeds(ismctsGames).map((seed, idx) =>
        playSimMatch({
          boardId: options.boardId,
          ...(options.island !== undefined ? { island: options.island } : {}),
          variant: v,
          seed,
          searchSeed: ((options.searchSeed ?? DEFAULT_SWEEP_SEARCH_SEED) + idx) >>> 0,
          policyA: "ismcts",
          policyB: "ismcts",
          profileA: options.profileA,
          profileB: options.profileB,
          ismctsOptions: { iterations: options.iterations, maxRolloutSteps: options.rolloutSteps },
        }),
      )
      summaries.push(summarizeMatches(v, resolvePolicyInfoRegime("ismcts", v.fogEnabled), matches))
    }
  }
  return {
    boardId: options.boardId,
    group: options.variants === undefined ? options.group : CUSTOM_GROUP_ID,
    baseSeed: options.baseSeed,
    variantsPath: options.variantsPath,
    mctsGames: options.mctsGames,
    noisyGames: options.noisyGames,
    ...(ismctsGames > 0 ? { ismctsGames } : {}),
    ...(options.profileA !== undefined ? { profileA: options.profileA } : {}),
    ...(options.profileB !== undefined ? { profileB: options.profileB } : {}),
    ...(ismctsGames > 0 || options.searchSeed !== undefined ? { searchSeed: options.searchSeed ?? DEFAULT_SWEEP_SEARCH_SEED } : {}),
    iterations: options.iterations,
    rolloutSteps: options.rolloutSteps,
    variants,
    summaries,
  }
}
