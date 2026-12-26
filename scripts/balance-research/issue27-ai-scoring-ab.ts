// Issue #27: AI の採点式（M10 互換の旧式経路 / 汎用評価経路）を一本化するかを決める A/B 計測。
//
// 使い方（リポジトリの根から。Node 24）:
//   node scripts/balance-research/issue27-ai-scoring-ab.ts                 # 本計測（N=40 / 200 / 200）
//   node scripts/balance-research/issue27-ai-scoring-ab.ts --pilot         # 予備実験（N=10 / 20 / 20）
//   node scripts/balance-research/issue27-ai-scoring-ab.ts --verify        # 比較の前提（経路の切替が効くこと・旧式再現の等価性）の確認
//   node scripts/balance-research/issue27-ai-scoring-ab.ts --out scripts/balance-research/results/issue27-ai-scoring-ab.md
//
// 情報前提（InfoRegime）: observation_only_fog_on（霧あり・観測射影 buildAiDecisionContext だけで判断）。
// 島: astral_sanctuary / classic_mediterranean（どちらも拡張効果なし＝ M10 互換の採点経路の対象）。文明: 両席とも無印。
//
// 2 案は ai.ts にフラグを入れず、AI に渡す観測コンテキストの差し替えだけで作る（コードの状態に依存せず同じ結果を再現する）:
//   - legacy（旧式経路）: ctx.ruleset を渡さない。buildView の ruleset が null になり、M10 の評価式で採点する。
//       ruleset を渡して hasExtendedScoringEffects=false で null に落ちる従来経路と、同一の手を返すことを --verify で確認する
//       （無印文明・M10 互換のタイル種表なので効果解決も変わらない）。
//   - generic（汎用評価経路）: ctx.ruleset に、誰も装備しない探針文明（非標準効果を 1 つ持つ）を足す。
//       hasExtendedScoringEffects が true になり、ctx.ruleset で採点する。探針文明は civilizationIds に現れないので効果解決には使われない。
//       一本化後（M17-D01）は既定でこの経路になるため、探針は無害な no-op になり、既定の文脈と同じ手を返す（--verify で確認）。
//
// シード帯（既存の M10 20261400 帯・M14 帯・naval 20261220 帯と重複しない新規帯）:
//   1. heuristic(balanced) ミラー       : 20400000 + i（i < N1）
//   2. noisy-heuristic(balanced) ミラー : 20401000 + i（i < N2。ミラーは席交換しても同一局になるので N2 個の別 seed）
//   3. 直接対決 noisy(balanced)          : 20402000 + i（i < N3/2、各 seed で generic=A / generic=B の席交換）
// 乱数: ゲーム内乱数は rngSeed = seed、AI の探索乱数は playSimMatch と同じ単一ストリーム（seed ^ 0x9e3779b9、両席で共有）。
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { decideAiCommand, hasExtendedScoringEffects } from "../../src/core/ai.ts"
import type { AiCommand, AiDecision, AiDecisionContext, AiProfile } from "../../src/core/ai.ts"
import { buildAiDecisionContext, stepAiPlayer } from "../../src/core/ai-runner.ts"
import { createInitialStateFromIsland, endPlayerTurn, applyCommand } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import type { PublicRulesetView } from "../../src/core/extension-types.ts"
import { getCoreIslandManifest } from "../../src/core/islands/index.ts"
import type { IslandId } from "../../src/core/islands/index.ts"
import { initRngState } from "../../src/core/rng.ts"
import type { PlayerId, VictoryReason } from "../../src/core/types.ts"
import { decideNoisyHeuristicCommand, MAX_TOTAL_STEPS, playSimMatch } from "../../src/sim/policies.ts"
import type { RuleSweepVariant } from "../../src/sim/types.ts"

export const INFO_REGIME = "observation_only_fog_on"
export const ISLANDS = ["astral_sanctuary", "classic_mediterranean"] as const satisfies readonly IslandId[]
export const SEED_BASE = { heuristicMirror: 20400000, noisyMirror: 20401000, direct: 20402000 } as const
const AI_STREAM_MASK_A = 0x9e3779b9
const PROFILE: AiProfile = "balanced"
const PROBE_CIV_ID = "__issue27_generic_probe"

export type Arm = "legacy" | "generic"
type Policy = "heuristic" | "noisy-heuristic"

const REASONS: readonly VictoryReason[] = ["CapitalFall", "ScienceVictory", "EconomicVictory", "VpVictory", "Draw"]

// ---- 2 案の文脈 ----

const probeCache = new WeakMap<PublicRulesetView, PublicRulesetView>()
function withProbeCivilization(ruleset: PublicRulesetView): PublicRulesetView {
  const cached = probeCache.get(ruleset)
  if (cached !== undefined) return cached
  const probe = {
    id: PROBE_CIV_ID,
    labelKey: "issue27.probe",
    effects: [{ kind: "AutoHealMod", delta: 1, scope: "connectedEmpire", stackKey: "issue27-probe" }],
  }
  const out = { ...ruleset, civilizations: { ...ruleset.civilizations, [PROBE_CIV_ID]: probe } } as unknown as PublicRulesetView
  probeCache.set(ruleset, out)
  return out
}

export function armContext(ctx: AiDecisionContext, arm: Arm): AiDecisionContext {
  if (ctx.ruleset === undefined) throw new Error("島の状態ではない（ruleset なし）")
  if (arm === "generic") return { ...ctx, ruleset: withProbeCivilization(ctx.ruleset) }
  const { ruleset: _omit, ...rest } = ctx
  return rest
}

// ---- 1 局 ----

export interface GameResult {
  readonly seed: number
  readonly winner: EngineState["winner"]
  readonly reason: VictoryReason
  readonly turns: number
  readonly commands: readonly AiCommand[]
  readonly forced: number
  /** heuristic ミラーのみ: この局の各判断点で、もう一方の案が同じ手を選んだか。 */
  readonly agree?: number
  readonly decisions?: number
}

function closingCommand(state: EngineState): AiCommand {
  if (state.phase === "RuinsRewardChoice") return { kind: "ChooseRuinsReward", choiceIndex: 0 }
  if (state.phase === "ObjectiveChoice") return { kind: "ChooseObjective", choiceIndex: 0 }
  return { kind: "EndPlayerTurn" }
}

function apply(state: EngineState, command: AiCommand): EngineState {
  const r = command.kind === "EndPlayerTurn" ? endPlayerTurn(state) : applyCommand(state, command)
  if (!r.ok) throw new Error(`強制終了の手が拒否された: ${r.reason}`)
  return r.state
}

function sameCommand(a: AiCommand, b: AiCommand): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/**
 * playSimMatch と同じ手順（stepAiPlayer・MAX_TOTAL_STEPS・強制終了ループ・単一の探索ストリーム）で 1 局を回す。
 * arms[p] が undefined の席は文脈を差し替えない（既定の文脈＝現行コードの経路）。
 */
export function playGame(
  islandId: IslandId,
  seed: number,
  policy: Policy,
  arms: Readonly<Record<PlayerId, Arm | undefined>>,
  measureAgreement = false,
): GameResult {
  const manifest = getCoreIslandManifest(islandId)
  const civ = Object.keys(manifest.ruleset.civilizations)[0]
  let state = createInitialStateFromIsland(manifest, { civA: civ, civB: civ, rngSeed: seed })
  let rng = initRngState((seed ^ AI_STREAM_MASK_A) >>> 0)
  const commands: AiCommand[] = []
  let blocked: readonly number[] = []
  let blockedKey = ""
  let agree = 0
  let decisions = 0
  while (state.status === "Playing" && commands.length < MAX_TOTAL_STEPS) {
    const player = state.activePlayer
    const key = `${state.turn}${player}`
    if (key !== blockedKey) {
      blocked = []
      blockedKey = key
    }
    const arm = arms[player]
    const decide = (context: AiDecisionContext, profile: AiProfile): AiDecision => {
      const c = arm === undefined ? context : armContext(context, arm)
      if (policy === "heuristic") {
        const d = decideAiCommand(c, profile)
        if (measureAgreement && arm !== undefined) {
          const other = decideAiCommand(armContext(context, arm === "legacy" ? "generic" : "legacy"), profile)
          decisions++
          if (sameCommand(d.command, other.command)) agree++
        }
        return d
      }
      const out = decideNoisyHeuristicCommand(c, profile, rng)
      rng = out.nextRngState
      return out.decision
    }
    const out = stepAiPlayer(state, { profile: PROFILE, blockedUnexploredTiles: blocked, decide })
    if (!out.advanced || out.decision === null) break
    blocked = out.blockedUnexploredTiles
    commands.push(out.decision.command)
    state = out.state
  }
  let forced = 0
  if (state.status === "Playing") {
    const remainingTurns = Math.max(1, state.config.maxTurns - state.turn + 1)
    const hardLimit = commands.length + Math.max(64, remainingTurns * 2 + state.pendingRuinsChoices.length + 16)
    while (state.status === "Playing" && commands.length < hardLimit) {
      const c = closingCommand(state)
      state = apply(state, c)
      commands.push(c)
      forced++
    }
  }
  if (state.status !== "Finished") throw new Error("未決着の局が残った")
  return {
    seed,
    winner: state.winner,
    reason: state.victoryReason,
    turns: state.turn,
    commands,
    forced,
    ...(measureAgreement ? { agree, decisions } : {}),
  }
}

// ---- 集計 ----

export interface Summary {
  readonly n: number
  /** 主体（ミラーなら A 席、直接対決なら generic）のスコア（勝 1・分 0.5・負 0）の平均・正規近似 95%CI（%）。 */
  readonly score: number
  readonly ciLo: number
  readonly ciHi: number
  readonly reasons: Readonly<Record<VictoryReason, number>>
  readonly avgTurns: number
  readonly forcedGames: number
}

function summarize(games: readonly GameResult[], subjectSeat: (i: number) => PlayerId): Summary {
  const xs: number[] = games.map((g, i) => {
    const s = subjectSeat(i)
    if (g.winner === (s === "A" ? "WinnerA" : "WinnerB")) return 1
    if (g.winner === "Draw" || g.winner === "NoWinner") return 0.5
    return 0
  })
  const n = xs.length
  const mean = xs.reduce((a, b) => a + b, 0) / n
  const sd = n > 1 ? Math.sqrt(xs.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1)) : 0
  const half = (1.96 * sd) / Math.sqrt(n)
  const reasons = { None: 0, CapitalFall: 0, ScienceVictory: 0, EconomicVictory: 0, VpVictory: 0, Draw: 0 } as Record<VictoryReason, number>
  for (const g of games) reasons[g.reason]++
  return {
    n,
    score: mean * 100,
    ciLo: (mean - half) * 100,
    ciHi: (mean + half) * 100,
    reasons,
    avgTurns: games.reduce((a, g) => a + g.turns, 0) / n,
    forcedGames: games.filter((g) => g.forced > 0).length,
  }
}

/** 決着内訳の多様性: 5% 以上を占める決着の種類数と最大占有率（%）。 */
export function diversity(s: Summary): { readonly kinds: number; readonly maxShare: number } {
  const shares = REASONS.map((r) => (s.reasons[r] / s.n) * 100)
  return { kinds: shares.filter((x) => x >= 5).length, maxShare: Math.max(...shares) }
}

export interface IslandReport {
  readonly islandId: IslandId
  readonly heuristic: {
    readonly n: number
    readonly decisionAgreementLegacyTraj: number
    readonly decisionAgreementGenericTraj: number
    readonly decisionsLegacyTraj: number
    readonly decisionsGenericTraj: number
    readonly resultAgreement: number
    readonly identicalGames: number
    readonly legacy: Summary
    readonly generic: Summary
  }
  readonly noisyMirror: { readonly legacy: Summary; readonly generic: Summary }
  /** direct の ciLo/ciHi は独立 N 局の参考値。pairCiLo/pairCiHi が同一シードの席交換ペア平均（N/2 組）による 95%CI（本命）。 */
  readonly direct: Summary & { readonly genericSeatA: number; readonly genericSeatB: number; readonly pairs: number; readonly pairCiLo: number; readonly pairCiHi: number }
}

/** 同一シードの席交換ペア（連続 2 局）ごとに generic のスコア平均を取り、その平均の正規近似 95%CI（%）を返す。 */
function pairedCi(games: readonly GameResult[], seats: readonly PlayerId[]): { readonly pairs: number; readonly lo: number; readonly hi: number } {
  const score = (g: GameResult, s: PlayerId): number => {
    if (g.winner === (s === "A" ? "WinnerA" : "WinnerB")) return 1
    if (g.winner === "Draw" || g.winner === "NoWinner") return 0.5
    return 0
  }
  const xs: number[] = []
  for (let i = 0; i + 1 < games.length; i += 2) xs.push((score(games[i], seats[i]) + score(games[i + 1], seats[i + 1])) / 2)
  const n = xs.length
  const mean = xs.reduce((a, b) => a + b, 0) / n
  const sd = n > 1 ? Math.sqrt(xs.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1)) : 0
  const half = (1.96 * sd) / Math.sqrt(n)
  return { pairs: n, lo: (mean - half) * 100, hi: (mean + half) * 100 }
}

export function runIsland(islandId: IslandId, n1: number, n2: number, n3: number): IslandReport {
  // 1. heuristic ミラー（判断一致率・最終結果一致率）
  const hl: GameResult[] = []
  const hg: GameResult[] = []
  for (let i = 0; i < n1; i++) {
    const seed = SEED_BASE.heuristicMirror + i
    hl.push(playGame(islandId, seed, "heuristic", { A: "legacy", B: "legacy" }, true))
    hg.push(playGame(islandId, seed, "heuristic", { A: "generic", B: "generic" }, true))
  }
  const sum = (gs: readonly GameResult[], k: "agree" | "decisions"): number => gs.reduce((a, g) => a + (g[k] ?? 0), 0)
  const resultSame = hl.filter((g, i) => g.winner === hg[i].winner && g.reason === hg[i].reason).length
  const identical = hl.filter((g, i) => g.commands.length === hg[i].commands.length && g.commands.every((c, j) => sameCommand(c, hg[i].commands[j]))).length

  // 2. noisy ミラー
  const nl: GameResult[] = []
  const ng: GameResult[] = []
  for (let i = 0; i < n2; i++) {
    const seed = SEED_BASE.noisyMirror + i
    nl.push(playGame(islandId, seed, "noisy-heuristic", { A: "legacy", B: "legacy" }))
    ng.push(playGame(islandId, seed, "noisy-heuristic", { A: "generic", B: "generic" }))
  }

  // 3. 直接対決（generic vs legacy、席交換）
  const dg: GameResult[] = []
  const seats: PlayerId[] = []
  for (let i = 0; i < Math.floor(n3 / 2); i++) {
    const seed = SEED_BASE.direct + i
    dg.push(playGame(islandId, seed, "noisy-heuristic", { A: "generic", B: "legacy" }))
    seats.push("A")
    dg.push(playGame(islandId, seed, "noisy-heuristic", { A: "legacy", B: "generic" }))
    seats.push("B")
  }
  const direct = summarize(dg, (i) => seats[i])
  const paired = pairedCi(dg, seats)
  const winsAt = (seat: PlayerId): number =>
    dg.filter((g, i) => seats[i] === seat && g.winner === (seat === "A" ? "WinnerA" : "WinnerB")).length

  return {
    islandId,
    heuristic: {
      n: n1,
      decisionAgreementLegacyTraj: (sum(hl, "agree") / Math.max(1, sum(hl, "decisions"))) * 100,
      decisionAgreementGenericTraj: (sum(hg, "agree") / Math.max(1, sum(hg, "decisions"))) * 100,
      decisionsLegacyTraj: sum(hl, "decisions"),
      decisionsGenericTraj: sum(hg, "decisions"),
      resultAgreement: (resultSame / n1) * 100,
      identicalGames: identical,
      legacy: summarize(hl, () => "A"),
      generic: summarize(hg, () => "A"),
    },
    noisyMirror: { legacy: summarize(nl, () => "A"), generic: summarize(ng, () => "A") },
    direct: { ...direct, genericSeatA: winsAt("A"), genericSeatB: winsAt("B"), pairs: paired.pairs, pairCiLo: paired.lo, pairCiHi: paired.hi },
  }
}

// ---- 採択 ----

export interface Verdict {
  readonly unify: boolean
  readonly checks: readonly { readonly label: string; readonly pass: boolean }[]
}

/**
 * 自動採択基準（Issue #27）: 両島で
 *   (a) generic の noisy ミラー A 席スコアが 45.0〜55.0%
 *   (b) 決着内訳の多様性が大きく劣化しない（5% 以上の決着種類数が legacy より減らず、最大占有率の増加が 15pt 以下）
 *   (c) 直接対決の generic スコアが 47.0% 以上
 * をすべて満たせば一本化、そうでなければ旧式残置。
 */
export function decide(reports: readonly IslandReport[]): Verdict {
  const checks: { label: string; pass: boolean }[] = []
  for (const r of reports) {
    const g = r.noisyMirror.generic
    checks.push({ label: `${r.islandId}: generic ミラー A席 ${g.score.toFixed(1)}% ∈ [45.0, 55.0]`, pass: g.score >= 45 && g.score <= 55 })
    const dl = diversity(r.noisyMirror.legacy)
    const dgn = diversity(g)
    checks.push({
      label: `${r.islandId}: 決着多様性 種類数 ${dgn.kinds}≥${dl.kinds}・最大占有率 ${dgn.maxShare.toFixed(1)}%≤${(dl.maxShare + 15).toFixed(1)}%`,
      pass: dgn.kinds >= dl.kinds && dgn.maxShare <= dl.maxShare + 15,
    })
    checks.push({ label: `${r.islandId}: 直接対決 generic ${r.direct.score.toFixed(1)}% ≥ 47.0`, pass: r.direct.score >= 47 })
  }
  return { unify: checks.every((c) => c.pass), checks }
}

// ---- 前提の確認（--verify） ----

const VERIFY_VARIANT: RuleSweepVariant = Object.freeze({
  id: "issue27-verify",
  group: "custom",
  label: "issue27 verify",
  description: "島マニフェスト標準ルール（霧あり）",
  fogEnabled: true,
  configOverrides: {},
})

export function verifyPremises(seeds: number): string[] {
  const lines: string[] = []
  for (const islandId of ISLANDS) {
    const manifest = getCoreIslandManifest(islandId)
    const civ = Object.keys(manifest.ruleset.civilizations)[0]
    const s0 = createInitialStateFromIsland(manifest, { civA: civ, civB: civ, rngSeed: SEED_BASE.direct })
    const ctx = buildAiDecisionContext(s0, "A")
    const base = hasExtendedScoringEffects(ctx.ruleset!, ctx.config, ctx.observation)
    const probed = hasExtendedScoringEffects(armContext(ctx, "generic").ruleset!, ctx.config, ctx.observation)
    lines.push(`${islandId}: hasExtendedScoringEffects 既定=${base} 探針=${probed}`)
    // 自前ループが playSimMatch と同一の棋譜を返すこと（既定の文脈・noisy）。
    let loopSame = 0
    // legacy（ruleset 省略）が現行コードの既定の文脈と同一の棋譜を返すこと（一本化前のコードでのみ意味がある）。
    let legacySame = 0
    // generic（探針）が既定の文脈と同一の棋譜を返すこと（一本化後のコードでのみ成立するはず）。
    let genericSame = 0
    for (let i = 0; i < seeds; i++) {
      const seed = SEED_BASE.direct + i
      const ref = playSimMatch({ island: { manifest, civA: civ, civB: civ }, variant: VERIFY_VARIANT, seed, policyA: "noisy-heuristic", policyB: "noisy-heuristic", profileA: PROFILE, profileB: PROFILE })
      const mine = playGame(islandId, seed, "noisy-heuristic", { A: undefined, B: undefined })
      const legacy = playGame(islandId, seed, "noisy-heuristic", { A: "legacy", B: "legacy" })
      const generic = playGame(islandId, seed, "noisy-heuristic", { A: "generic", B: "generic" })
      const eq = (a: readonly AiCommand[], b: readonly AiCommand[]): boolean => JSON.stringify(a) === JSON.stringify(b)
      if (eq(ref.commands, mine.commands)) loopSame++
      if (eq(mine.commands, legacy.commands)) legacySame++
      if (eq(mine.commands, generic.commands)) genericSame++
    }
    lines.push(`${islandId}: 自前ループ≡playSimMatch ${loopSame}/${seeds}、legacy≡既定 ${legacySame}/${seeds}、generic≡既定 ${genericSame}/${seeds}`)
  }
  return lines
}

// ---- 出力 ----

const pct = (x: number): string => `${x.toFixed(1)}%`
const ci = (s: Summary): string => `[${s.ciLo.toFixed(1)}, ${s.ciHi.toFixed(1)}]`
const reasonsCell = (s: Summary): string => REASONS.map((r) => `${s.reasons[r]}`).join(" / ")

export function formatMarkdown(reports: readonly IslandReport[], verdict: Verdict, n: readonly [number, number, number], elapsedMs: number): string {
  const out: string[] = []
  out.push(`# Issue #27 AI 採点式 A/B（legacy＝M10 互換評価式 / generic＝汎用評価経路）`)
  out.push("")
  out.push(`- 情報前提: \`${INFO_REGIME}\`（霧あり・観測射影のみ）`)
  out.push(`- 島: ${ISLANDS.join(", ")}／文明: 両席とも無印／プロファイル: balanced`)
  out.push(`- 局数: heuristic ミラー N=${n[0]}（各案）、noisy ミラー N=${n[1]}（各案）、直接対決 N=${n[2]}（${n[2] / 2} seed × 2席）`)
  out.push(`- シード: heuristic ${SEED_BASE.heuristicMirror}〜${SEED_BASE.heuristicMirror + n[0] - 1}、noisy ミラー ${SEED_BASE.noisyMirror}〜${SEED_BASE.noisyMirror + n[1] - 1}、直接対決 ${SEED_BASE.direct}〜${SEED_BASE.direct + n[2] / 2 - 1}`)
  out.push(`- 所要: ${(elapsedMs / 1000).toFixed(1)} 秒`)
  out.push("")
  out.push("## 1. heuristic(balanced) ミラー（判断一致率）")
  out.push("")
  out.push("| 島 | 判断一致率（legacy 軌跡） | 判断一致率（generic 軌跡） | 最終結果一致率 | 全手一致局 | legacy A席 | generic A席 |")
  out.push("|---|---|---|---|---|---|---|")
  for (const r of reports) {
    const h = r.heuristic
    out.push(`| ${r.islandId} | ${pct(h.decisionAgreementLegacyTraj)}（${h.decisionsLegacyTraj}判断） | ${pct(h.decisionAgreementGenericTraj)}（${h.decisionsGenericTraj}判断） | ${pct(h.resultAgreement)} | ${h.identicalGames}/${h.n} | ${pct(h.legacy.score)} | ${pct(h.generic.score)} |`)
  }
  out.push("")
  out.push("## 2. noisy-heuristic(balanced) ミラー")
  out.push("")
  out.push("決着内訳は 首都陥落 / 科学 / 経済 / VP / 引分。")
  out.push("")
  out.push("| 島 | 案 | N | A席スコア | 95%CI | 決着内訳 | 平均ターン | 強制終了局 |")
  out.push("|---|---|---|---|---|---|---|---|")
  for (const r of reports) {
    for (const arm of ["legacy", "generic"] as const) {
      const s = r.noisyMirror[arm]
      out.push(`| ${r.islandId} | ${arm} | ${s.n} | ${pct(s.score)} | ${ci(s)} | ${reasonsCell(s)} | ${s.avgTurns.toFixed(2)} | ${s.forcedGames} |`)
    }
  }
  out.push("")
  out.push("## 3. 直接対決（generic vs legacy、noisy-heuristic(balanced)、席交換）")
  out.push("")
  out.push("| 島 | N | generic 勝率 | generic スコア | 95%CI（席交換ペア平均） | 95%CI（独立N局・参考） | generic 勝（A席/B席） | 決着内訳 | 平均ターン |")
  out.push("|---|---|---|---|---|---|---|---|---|")
  for (const r of reports) {
    const d = r.direct
    const wins = d.genericSeatA + d.genericSeatB
    out.push(`| ${r.islandId} | ${d.n} | ${pct((wins / d.n) * 100)} | ${pct(d.score)} | [${d.pairCiLo.toFixed(1)}, ${d.pairCiHi.toFixed(1)}]（${d.pairs}組） | ${ci(d)} | ${d.genericSeatA}/${d.genericSeatB} | ${reasonsCell(d)} | ${d.avgTurns.toFixed(2)} |`)
  }
  out.push("")
  out.push(`## 採択: ${verdict.unify ? "一本化" : "旧式残置"}`)
  out.push("")
  for (const c of verdict.checks) out.push(`- ${c.pass ? "PASS" : "FAIL"} ${c.label}`)
  out.push("")
  return out.join("\n")
}

function main(argv: readonly string[]): void {
  const has = (f: string): boolean => argv.includes(f)
  const argOf = (f: string): string | undefined => {
    const i = argv.indexOf(f)
    return i >= 0 ? argv[i + 1] : undefined
  }
  if (has("--verify")) {
    const n = Number(argOf("--seeds") ?? 20)
    console.log(`情報前提: ${INFO_REGIME}`)
    for (const l of verifyPremises(n)) console.log(l)
    return
  }
  const n: [number, number, number] = has("--pilot") ? [10, 20, 20] : [40, 200, 200]
  const started = Date.now()
  const reports = ISLANDS.map((id) => runIsland(id, n[0], n[1], n[2]))
  const verdict = decide(reports)
  const md = formatMarkdown(reports, verdict, n, Date.now() - started)
  console.log(md)
  const outPath = argOf("--out")
  if (outPath !== undefined) {
    const p = resolve(outPath)
    mkdirSync(dirname(p), { recursive: true })
    writeFileSync(p, md)
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2))
