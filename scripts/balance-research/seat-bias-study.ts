// Issue #7: 席の偏りの確認。ミラー対戦の A 席の偏りが「小さい N」「方針（決定論の heuristic）」「先手」「初期位置」の
// どれから来るかを切り分ける。
//
// 使い方（リポジトリの根から。Node 24。逐次実行で 1 局およそ 10ms）:
//   node scripts/balance-research/seat-bias-study.ts                      # 本計測（条件 ①〜⑥）
//   node scripts/balance-research/seat-bias-study.ts --verify             # 前提の確認（入替盤面の対称性・自前ループ ≡ playSimMatch・塩の整合）
//   node scripts/balance-research/seat-bias-study.ts --only 2,4           # 条件群を絞る（1〜6）
//   過去コードでの再現（12/18 当時 = 5a8acca。作業ツリーは触らない）:
//     mkdir -p /tmp/issue7-legacy && git archive 5a8acca src | tar -x -C /tmp/issue7-legacy
//     node scripts/balance-research/seat-bias-study.ts --legacy-root /tmp/issue7-legacy --legacy-commit 5a8acca
//   node scripts/balance-research/seat-bias-study.ts --out scripts/balance-research/results/seat-bias-study.md --json scripts/balance-research/results/seat-bias-study.json
//
// 情報前提（InfoRegime）: observation_only_fog_on（霧あり・観測射影 buildAiDecisionContext だけで判断）。全局で実測値を検査する。
// 島: astral_sanctuary / spore_veins / ferro_cogs。文明: 両席とも無印（効果なしの文明）。プロファイル: balanced。
//
// 盤面:
//   - normal  : 島の Scenario のまま（A の首都 2・上側、B の首都 33・下側。A が先手）。
//   - swapped : 首都・初期部隊・初期領有（＝ tileFirstOwner の初期値）を A と B で入れ替えた Scenario（swapStartPositions）。
//               A は下側から始めるが、手番は従来どおり A が先手。3 島とも盤面は点対称（t ↔ 35−t）なので、
//               swapped は normal を 180° 回したのと同じ局面で、違うのは「どちらの席がタイル番号の小さい側にいるか」だけ。
//   両席が同じ AI のミラーでは席交換しても同じ試合になるので、先手と初期位置は normal / swapped の比較で分ける:
//     偏りが A 席に付いたまま → 先手、偏りが向きごと反転 → 初期位置（タイル番号の向き）。
//
// 探索乱数:
//   - shared   : playSimMatch の既定（searchSeed なし。seed ^ 0x9e3779b9 の単一ストリームを両席で共有）。12/18・Issue #27 と同じ。
//   - seatswap : M14 と同じ席交換の対。各 seed を 2 局（swapSearchStreams なし / あり）回し、searchSeed = deriveSearchSeed(SEAT_SWAP_SALT, seed)。
//                ミラーでも 2 局は別の乱数割当になる（heuristic は探索乱数を使わないので同一局になる）。
// 同点崩しの塩（tieBreakSalt）: heuristic は playSimMatch の heuristicTieBreakSalt（aiTieBreakSaltOf(seed, 席)）。
//   playSimMatch は noisy-heuristic の席に塩を渡さないので、noisy の塩あり腕だけ自前ループ（playNoisySalted）で回す。
//   自前ループが塩なしで playSimMatch と同一棋譜になることを --verify で確認する。
//
// シード帯（M10 20261400 帯・M14 帯・Issue #27 の 20400000〜20402099 と重複しない新規帯）:
//   ① 再現        : 20410000 + i（i < 40）
//   ②③④⑤ 共通  : 20411000 + i（i < 200。③の N=400 だけ i < 400）。normal / swapped・方針・塩の腕は同じ seed を使う（対応のある比較）
//   ③' 席交換対   : 20412000 + i（i < 200、各 seed × 2 局 = N=400）
// 条件群: ① 再現 N=40 / ② heuristic N=200 / ③ noisy N=200・400・席交換対 / ④ 入替盤面 / ⑤ 同点崩しの塩 /
//   ⑥ 参考: noisy の A 席優勢への M16 戦支度（warPrepAttackBonus）・M15 お題（objectivesEnabled）の寄与（patchRuleset で baseConfig を差し替え）
import { execSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import type { AiCommand, AiDecision, AiDecisionContext, AiProfile } from "../../src/core/ai.ts"
import { aiTieBreakSaltOf, stepAiPlayer } from "../../src/core/ai-runner.ts"
import { applyCommand, createInitialStateFromIsland, endPlayerTurn } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import { computeDefinitionRevision } from "../../src/core/extension-types.ts"
import type { CoreIslandManifest, InitialUnitId, RulesetDefinition, ScenarioDefinition } from "../../src/core/extension-types.ts"
import { getCoreIslandManifest } from "../../src/core/islands/index.ts"
import type { IslandId } from "../../src/core/islands/index.ts"
import { initRngState } from "../../src/core/rng.ts"
import type { PlayerId, VictoryReason } from "../../src/core/types.ts"
import { decideNoisyHeuristicCommand, MAX_TOTAL_STEPS, playSimMatch } from "../../src/sim/policies.ts"
import type { RuleSweepVariant, SimMatchResult } from "../../src/sim/types.ts"
import { deriveSearchSeed } from "./lib/m14-balance-stats.ts"

export const INFO_REGIME = "observation_only_fog_on"
export const ISLANDS = ["astral_sanctuary", "spore_veins", "ferro_cogs"] as const satisfies readonly IslandId[]
export type StudyIsland = (typeof ISLANDS)[number]
export const SEED_BASE = { reproduce: 20410000, main: 20411000, seatSwap: 20412000 } as const
/** 席交換対の searchSeed 導出ソルト（M14 の探索・ホールドアウト・パリティのソルトと別）。 */
export const SEAT_SWAP_SALT = 0x5ea7b1a5
const PROFILE: AiProfile = "balanced"
const AI_STREAM_MASK_A = 0x9e3779b9
const REASONS: readonly VictoryReason[] = ["CapitalFall", "ScienceVictory", "EconomicVictory", "VpVictory", "Draw"]
const REASON_LABEL: Readonly<Record<string, string>> = { CapitalFall: "陥", ScienceVictory: "科", EconomicVictory: "経", VpVictory: "VP", Draw: "分" }

export type Policy = "heuristic" | "noisy-heuristic"
export type Board = "normal" | "swapped"
export type Stream = "shared" | "seatswap"

const VARIANT: RuleSweepVariant = Object.freeze({
  id: "issue7-seat-bias",
  group: "custom",
  label: "issue7 seat bias",
  description: "島マニフェスト標準ルール（霧あり）",
  fogEnabled: true,
  configOverrides: {},
})

// ---- 初期位置入替盤面 ----

/**
 * Scenario の A と B の開始条件（首都・初期部隊 A0↔B0 / A1↔B1・初期領有）を入れ替えた Scenario を返す純粋関数。
 * 初期領有は createInitialState で tileFirstOwner の初期値にもなるので、これも入れ替わる。地形・特徴・資源スロット・初期道路は変えない。
 * revision は内容ハッシュを付け直す（島の検証器が一致を要求するため）。
 */
export function swapStartPositions(scenario: ScenarioDefinition): ScenarioDefinition {
  const u = scenario.initialUnits
  const initialUnits: Record<InitialUnitId, number> = { A0: u.B0, A1: u.B1, B0: u.A0, B1: u.A1 }
  const { revision: _rev, ...rest } = scenario
  const body: Omit<ScenarioDefinition, "revision"> = {
    ...rest,
    id: `${scenario.id}__start_swapped`,
    capitals: { A: scenario.capitals.B, B: scenario.capitals.A },
    initialUnits,
    ...(scenario.initialOwners !== undefined
      ? { initialOwners: { A: [...(scenario.initialOwners.B ?? [])], B: [...(scenario.initialOwners.A ?? [])] } }
      : {}),
  }
  return Object.freeze({ ...body, revision: computeDefinitionRevision(body) })
}

/** 要因切り分け用の Ruleset 差し替え（⑥のみ。M16 の戦支度・M15 のお題を切る）。 */
export interface RulesetPatch {
  readonly warPrepAttackBonus?: number
  readonly objectivesEnabled?: boolean
}

/** Ruleset の baseConfig を差し替え、revision を付け直した Ruleset を返す純粋関数。 */
export function patchRuleset(ruleset: RulesetDefinition, patch: RulesetPatch): RulesetDefinition {
  const { revision: _rev, ...rest } = ruleset
  const body = { ...rest, baseConfig: { ...ruleset.baseConfig, ...patch } }
  return Object.freeze({ ...body, revision: computeDefinitionRevision(body) })
}

const manifestCache = new Map<string, CoreIslandManifest>()
export function manifestOf(island: StudyIsland, board: Board, patch?: RulesetPatch): CoreIslandManifest {
  const key = `${island}/${board}/${JSON.stringify(patch ?? {})}`
  const cached = manifestCache.get(key)
  if (cached !== undefined) return cached
  const base = getCoreIslandManifest(island)
  const m = Object.freeze({
    ...base,
    ...(patch !== undefined ? { ruleset: patchRuleset(base.ruleset, patch) } : {}),
    ...(board === "swapped" ? { scenario: swapStartPositions(base.scenario) } : {}),
  })
  manifestCache.set(key, m)
  return m
}

/** 無印（効果なし）の文明 ID。島ごとに 1 つだけあることを前提にする。 */
export function plainCivOf(manifest: CoreIslandManifest): string {
  const ids = Object.values(manifest.ruleset.civilizations).filter((c) => c.effects.length === 0).map((c) => c.id)
  if (ids.length !== 1) throw new Error(`${manifest.islandId}: 無印文明が 1 つでない（${ids.join(",")}）`)
  return ids[0]
}

// ---- 1 局 ----

export interface Game {
  readonly seed: number
  readonly winner: EngineState["winner"]
  readonly reason: VictoryReason
  readonly turns: number
  readonly hash: string
  readonly infoRegime: string
}

const hashCommands = (commands: readonly AiCommand[]): string => createHash("sha256").update(JSON.stringify(commands)).digest("hex").slice(0, 16)

function closingCommand(state: EngineState): AiCommand {
  if (state.phase === "RuinsRewardChoice") return { kind: "ChooseRuinsReward", choiceIndex: 0 }
  if (state.phase === "ObjectiveChoice") return { kind: "ChooseObjective", choiceIndex: 0 }
  return { kind: "EndPlayerTurn" }
}

/**
 * noisy-heuristic ミラーを、playSimMatch の単一共有ストリームと同じ手順で回す自前ループ。salt 指定時だけ、各席に
 * aiTieBreakSaltOf(seed, 席) の同点崩しの塩を渡す（playSimMatch は noisy 席に塩を渡さないため）。salt=false なら playSimMatch と同一棋譜（--verify）。
 * policy="heuristic" は --verify 専用（塩ありで playSimMatch の heuristicTieBreakSalt と同一棋譜になることの確認）。
 */
export function playNoisySalted(
  manifest: CoreIslandManifest,
  seed: number,
  salt: boolean,
  policy: Policy = "noisy-heuristic",
): { readonly state: EngineState; readonly commands: readonly AiCommand[] } {
  const civ = plainCivOf(manifest)
  let state = createInitialStateFromIsland(manifest, { civA: civ, civB: civ, rngSeed: seed })
  let rng = initRngState((seed ^ AI_STREAM_MASK_A) >>> 0)
  const commands: AiCommand[] = []
  let blocked: readonly number[] = []
  let blockedKey = ""
  const decide = (context: AiDecisionContext, profile: AiProfile): AiDecision => {
    const out = decideNoisyHeuristicCommand(context, profile, rng)
    rng = out.nextRngState
    return out.decision
  }
  while (state.status === "Playing" && commands.length < MAX_TOTAL_STEPS) {
    const player = state.activePlayer
    const key = `${state.turn}${player}`
    if (key !== blockedKey) {
      blocked = []
      blockedKey = key
    }
    const out = stepAiPlayer(state, {
      profile: PROFILE,
      blockedUnexploredTiles: blocked,
      ...(policy === "noisy-heuristic" ? { decide } : {}),
      ...(salt ? { tieBreakSalt: aiTieBreakSaltOf(seed, player) } : {}),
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
      const c = closingCommand(state)
      const r = c.kind === "EndPlayerTurn" ? endPlayerTurn(state) : applyCommand(state, c)
      if (!r.ok) throw new Error(`強制終了の手が拒否された: ${r.reason}`)
      commands.push(c)
      state = r.state
    }
  }
  if (state.status !== "Finished") throw new Error("未決着の局が残った")
  return { state, commands }
}

export interface Condition {
  readonly id: string
  /** 0 は --legacy-root（過去コミットのコードで回した参考行）。 */
  readonly group: 0 | 1 | 2 | 3 | 4 | 5 | 6
  readonly island: StudyIsland
  readonly policy: Policy
  readonly board: Board
  readonly stream: Stream
  readonly salt: boolean
  readonly seedStart: number
  /** seed の個数（seatswap は 1 seed あたり 2 局なので局数 N = 2 × seeds）。 */
  readonly seeds: number
  readonly patch?: RulesetPatch
}

export const gamesOf = (c: Condition): number => (c.stream === "seatswap" ? c.seeds * 2 : c.seeds)

function simOptions(c: Condition, seed: number, swap: boolean) {
  const manifest = manifestOf(c.island, c.board, c.patch)
  const civ = plainCivOf(manifest)
  return {
    island: { manifest, civA: civ, civB: civ },
    variant: VARIANT,
    seed,
    policyA: c.policy,
    policyB: c.policy,
    profileA: PROFILE,
    profileB: PROFILE,
    collectStats: true,
    ...(c.stream === "seatswap" ? { searchSeed: deriveSearchSeed(SEAT_SWAP_SALT, seed), swapSearchStreams: swap } : {}),
    ...(c.salt && c.policy === "heuristic" ? { heuristicTieBreakSalt: true } : {}),
  } as const
}

function toGame(r: SimMatchResult): Game {
  const ir = r.seatInfoRegimes
  if (r.infoRegime !== INFO_REGIME || ir?.A !== INFO_REGIME || ir?.B !== INFO_REGIME) {
    throw new Error(`情報前提が ${INFO_REGIME} でない: ${r.infoRegime} A=${ir?.A} B=${ir?.B}`)
  }
  if (!r.fogEnabled) throw new Error("霧なしの局が混ざった")
  return { seed: r.seed, winner: r.winner, reason: r.victoryReason, turns: r.turns, hash: hashCommands(r.commands), infoRegime: r.infoRegime }
}

export function runCondition(c: Condition): Game[] {
  const games: Game[] = []
  for (let i = 0; i < c.seeds; i++) {
    const seed = c.seedStart + i
    if (c.salt && c.policy === "noisy-heuristic") {
      if (c.stream !== "shared") throw new Error("noisy の塩あり腕は shared ストリームだけ")
      const { state, commands } = playNoisySalted(manifestOf(c.island, c.board, c.patch), seed, true)
      if (!state.config.fogEnabled) throw new Error("霧なしの局が混ざった")
      games.push({ seed, winner: state.winner, reason: state.victoryReason, turns: state.turn, hash: hashCommands(commands), infoRegime: INFO_REGIME })
      continue
    }
    games.push(toGame(playSimMatch(simOptions(c, seed, false))))
    if (c.stream === "seatswap") games.push(toGame(playSimMatch(simOptions(c, seed, true))))
  }
  return games
}

// ---- 集計 ----

export interface Summary {
  readonly n: number
  readonly winsA: number
  readonly winsB: number
  readonly draws: number
  /** A 席スコア（勝 1・分 0.5・負 0）の平均と正規近似 95%CI（%）。 */
  readonly score: number
  readonly ciLo: number
  readonly ciHi: number
  readonly reasons: Readonly<Record<string, number>>
  readonly avgTurns: number
  readonly unique: number
}

export function summarize(games: readonly Game[]): Summary {
  const xs: number[] = games.map((g) => (g.winner === "WinnerA" ? 1 : g.winner === "WinnerB" ? 0 : 0.5))
  const n = xs.length
  const mean = xs.reduce((a, b) => a + b, 0) / n
  const sd = n > 1 ? Math.sqrt(xs.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1)) : 0
  const half = (1.96 * sd) / Math.sqrt(n)
  const reasons: Record<string, number> = Object.fromEntries(REASONS.map((r) => [r, 0]))
  for (const g of games) reasons[g.reason] = (reasons[g.reason] ?? 0) + 1
  return {
    n,
    winsA: games.filter((g) => g.winner === "WinnerA").length,
    winsB: games.filter((g) => g.winner === "WinnerB").length,
    draws: games.filter((g) => g.winner !== "WinnerA" && g.winner !== "WinnerB").length,
    score: mean * 100,
    ciLo: (mean - half) * 100,
    ciHi: (mean + half) * 100,
    reasons,
    avgTurns: games.reduce((a, g) => a + g.turns, 0) / n,
    unique: new Set(games.map((g) => g.hash)).size,
  }
}

// ---- 条件 ----

export function plannedConditions(): Condition[] {
  const out: Condition[] = []
  const add = (group: Condition["group"], island: StudyIsland, policy: Policy, board: Board, seeds: number, extra: Partial<Condition> = {}): void => {
    const stream = extra.stream ?? "shared"
    const salt = extra.salt ?? false
    const seedStart = extra.seedStart ?? SEED_BASE.main
    const patch = extra.patch
    const id = `${group}:${island}:${policy}:${board}:${stream}${salt ? ":salt" : ""}${patch !== undefined ? `:${JSON.stringify(patch)}` : ""}:N${stream === "seatswap" ? seeds * 2 : seeds}`
    out.push({ id, group, island, policy, board, stream, salt, seedStart, seeds, ...(patch !== undefined ? { patch } : {}) })
  }
  // ① 再現（N=40）
  for (const island of ["astral_sanctuary", "spore_veins"] as const) add(1, island, "heuristic", "normal", 40, { seedStart: SEED_BASE.reproduce })
  // ② 増量（N=200）
  for (const island of ISLANDS) add(2, island, "heuristic", "normal", 200)
  // ③ 方針比較（N=200・N=400）と M14 型の席交換対（N=400）
  for (const island of ISLANDS) {
    add(3, island, "noisy-heuristic", "normal", 200)
    add(3, island, "noisy-heuristic", "normal", 400)
    add(3, island, "noisy-heuristic", "normal", 200, { stream: "seatswap", seedStart: SEED_BASE.seatSwap })
  }
  // ④ 先手 vs 初期位置（入替盤面、N=200）
  for (const island of ISLANDS) {
    add(4, island, "heuristic", "swapped", 200)
    add(4, island, "noisy-heuristic", "swapped", 200)
  }
  // ⑤ 参考: 同点崩しの塩（N=200、通常・入替）
  for (const island of ISLANDS) {
    for (const board of ["normal", "swapped"] as const) {
      add(5, island, "heuristic", board, 200, { salt: true })
      add(5, island, "noisy-heuristic", board, 200, { salt: true })
    }
  }
  // ⑥ 参考: 現行の noisy の A 席優勢に、M16 の戦支度（warPrepAttackBonus=1）と M15 のお題がどれだけ効いているか（N=400、③の N=400 と同じ seed）
  for (const island of ISLANDS) {
    for (const patch of [{ warPrepAttackBonus: 0 }, { objectivesEnabled: false }, { warPrepAttackBonus: 0, objectivesEnabled: false }]) {
      add(6, island, "noisy-heuristic", "normal", 400, { patch })
    }
  }
  return out
}

// ---- 過去コミットのコードでの再現（--legacy-root） ----

/**
 * `git archive <commit> src | tar -x -C <dir>` で展開した過去のコード（作業ツリーは触らない）を動的に読み込み、
 * heuristic / noisy-heuristic ミラーを通常・入替盤面で回す。12/18 の計測（M15 のお題・M16 の戦支度より前）を再現するための参考行。
 * 過去のコードには heuristicTieBreakSalt・席交換対の指定が無いことがあるので、共有乱数・塩なしだけを回す。
 */
export async function runLegacy(root: string): Promise<Row[]> {
  const islands = (await import(resolve(root, "src/core/islands/index.ts"))) as { getCoreIslandManifest: (id: string) => CoreIslandManifest }
  const ext = (await import(resolve(root, "src/core/extension-types.ts"))) as { computeDefinitionRevision: (d: object) => string }
  const sim = (await import(resolve(root, "src/sim/policies.ts"))) as { playSimMatch: (o: Record<string, unknown>) => SimMatchResult }
  const legacySwap = (sc: ScenarioDefinition): ScenarioDefinition => {
    const body = swapStartPositions(sc)
    const { revision: _r, ...rest } = body
    return { ...rest, revision: ext.computeDefinitionRevision(rest) }
  }
  const rows: Row[] = []
  const specs: { group: Condition["group"]; policy: Policy; board: Board; seedStart: number; seeds: number; islands: readonly StudyIsland[] }[] = [
    { group: 0, policy: "heuristic", board: "normal", seedStart: SEED_BASE.reproduce, seeds: 40, islands: ["astral_sanctuary", "spore_veins"] },
    ...(["heuristic", "noisy-heuristic"] as const).flatMap((policy) =>
      (["normal", "swapped"] as const).map((board) => ({ group: 0 as const, policy, board, seedStart: SEED_BASE.main, seeds: 200, islands: ISLANDS })),
    ),
  ]
  for (const spec of specs) {
    for (const island of spec.islands) {
      const base = islands.getCoreIslandManifest(island)
      const manifest = spec.board === "normal" ? base : { ...base, scenario: legacySwap(base.scenario) }
      const civ = plainCivOf(manifest)
      const games: Game[] = []
      for (let i = 0; i < spec.seeds; i++) {
        const r = sim.playSimMatch({
          island: { manifest, civA: civ, civB: civ },
          variant: VARIANT,
          seed: spec.seedStart + i,
          policyA: spec.policy,
          policyB: spec.policy,
          profileA: PROFILE,
          profileB: PROFILE,
        })
        if (r.infoRegime !== INFO_REGIME || !r.fogEnabled) throw new Error(`情報前提が ${INFO_REGIME} でない: ${r.infoRegime}`)
        games.push({ seed: r.seed, winner: r.winner, reason: r.victoryReason, turns: r.turns, hash: hashCommands(r.commands), infoRegime: r.infoRegime })
      }
      const condition: Condition = { id: `0:legacy:${island}:${spec.policy}:${spec.board}`, group: 0, island, policy: spec.policy, board: spec.board, stream: "shared", salt: false, seedStart: spec.seedStart, seeds: spec.seeds }
      rows.push({ condition, summary: summarize(games) })
    }
  }
  return rows
}

// ---- 前提の確認 ----

export function verifyPremises(seeds: number): string[] {
  const lines: string[] = []
  const eq = (a: readonly AiCommand[], b: readonly AiCommand[]): boolean => JSON.stringify(a) === JSON.stringify(b)
  for (const island of ISLANDS) {
    const normal = manifestOf(island, "normal")
    const swapped = manifestOf(island, "swapped")
    const sc = normal.scenario
    const g = sc.graph
    if (g.kind !== "hex") throw new Error(`${island}: hex 盤面を前提にしている`)
    const size = g.rows * g.cols
    const mirror = (t: number): number => size - 1 - t
    // 盤面の点対称（地形・特徴・資源スロット・初期道路・隣接）。
    const s0 = createInitialStateFromIsland(normal, { civA: plainCivOf(normal), civB: plainCivOf(normal), rngSeed: SEED_BASE.main })
    const graph = s0.board.graph
    let asym = 0
    for (let t = 0; t < size; t++) {
      if (g.terrain[t] !== g.terrain[mirror(t)]) asym++
      if ((g.landFeatures?.[t] ?? "Plain") !== (g.landFeatures?.[mirror(t)] ?? "Plain")) asym++
      if ((sc.resourceSlots[t] ?? null) !== (sc.resourceSlots[mirror(t)] ?? null)) asym++
      const nb = graph.neighbors(t).map(mirror).sort((a, b) => a - b)
      if (JSON.stringify(nb) !== JSON.stringify(graph.neighbors(mirror(t)))) asym++
    }
    const roads = new Map(sc.initialRoads.map((r) => [r.tileId, r.traffic]))
    for (const [t, tr] of roads) if (roads.get(mirror(t)) !== tr) asym++
    // 入替盤面の開始条件 = 通常盤面の開始条件を点対称に写したもの。
    const ss = swapped.scenario
    const startMirrored =
      ss.capitals.A === mirror(sc.capitals.A) &&
      ss.capitals.B === mirror(sc.capitals.B) &&
      (["A0", "A1", "B0", "B1"] as const).every((id) => ss.initialUnits[id] === mirror(sc.initialUnits[id])) &&
      (["A", "B"] as const).every(
        (p) => JSON.stringify([...(ss.initialOwners?.[p] ?? [])].sort((a, b) => a - b)) === JSON.stringify((sc.initialOwners?.[p] ?? []).map(mirror).sort((a, b) => a - b)),
      )
    const t1 = createInitialStateFromIsland(swapped, { civA: plainCivOf(swapped), civB: plainCivOf(swapped), rngSeed: SEED_BASE.main })
    const firstOwnerSwapped =
      s0.tileFirstOwner === undefined
        ? t1.tileFirstOwner === undefined
        : Object.entries(s0.tileFirstOwner).every(([t, p]) => t1.tileFirstOwner?.[mirror(Number(t))] === p)
    lines.push(
      `${island}: 点対称の不一致 ${asym} 件、入替盤面の開始条件=通常の点対称像 ${startMirrored}、tileFirstOwner も点対称像 ${firstOwnerSwapped}（${s0.tileFirstOwner === undefined ? "この島では未使用" : "使用"}）、先手 ${t1.activePlayer}`,
    )
    // 自前ループ（塩なし）≡ playSimMatch（noisy・shared）、塩ありの noisy が棋譜を変えること。
    let loopSame = 0
    let saltChanges = 0
    let heurSaltSame = 0
    let heurLoopSame = 0
    for (let i = 0; i < seeds; i++) {
      const seed = SEED_BASE.main + i
      const c: Condition = { id: "v", group: 3, island, policy: "noisy-heuristic", board: "normal", stream: "shared", salt: false, seedStart: seed, seeds: 1 }
      const ref = playSimMatch(simOptions(c, seed, false))
      const mine = playNoisySalted(normal, seed, false)
      if (eq(ref.commands, mine.commands)) loopSame++
      if (!eq(mine.commands, playNoisySalted(normal, seed, true).commands)) saltChanges++
      // heuristicTieBreakSalt は noisy 席に効かない（playSimMatch の仕様）ことの確認。
      const refSaltFlag = playSimMatch({ ...simOptions(c, seed, false), heuristicTieBreakSalt: true })
      if (eq(ref.commands, refSaltFlag.commands)) heurSaltSame++
      // 自前ループの塩（aiTieBreakSaltOf）が playSimMatch の heuristicTieBreakSalt と同じ塩であること（heuristic で比較）。
      const hc: Condition = { ...c, policy: "heuristic", salt: true }
      if (eq(playSimMatch(simOptions(hc, seed, false)).commands, playNoisySalted(normal, seed, true, "heuristic").commands)) heurLoopSame++
    }
    lines.push(
      `${island}: 自前ループ（塩なし）≡ playSimMatch ${loopSame}/${seeds}、noisy に塩を渡すと棋譜が変わる ${saltChanges}/${seeds}、playSimMatch の heuristicTieBreakSalt は noisy 席で無効 ${heurSaltSame}/${seeds}、heuristic＋塩で自前ループ ≡ playSimMatch(heuristicTieBreakSalt) ${heurLoopSame}/${seeds}`,
    )
  }
  return lines
}

// ---- 出力 ----

const BOARD_LABEL: Readonly<Record<Board, string>> = { normal: "通常", swapped: "初期位置入替" }
const patchLabel = (p: RulesetPatch | undefined): string => {
  if (p === undefined) return ""
  const parts: string[] = []
  if (p.warPrepAttackBonus !== undefined) parts.push(`戦支度${p.warPrepAttackBonus}`)
  if (p.objectivesEnabled === false) parts.push("お題なし")
  return `（${parts.join("・")}）`
}
const streamLabel = (c: Condition): string =>
  `${c.stream === "shared" ? "共有乱数" : "席交換対（M14型）"}${c.salt ? "・塩あり" : ""}`
const seedRange = (c: Condition): string => `${c.seedStart}〜${c.seedStart + c.seeds - 1}${c.stream === "seatswap" ? "（×2局）" : ""}`
const reasonsCell = (s: Summary): string =>
  REASONS.filter((r) => (s.reasons[r] ?? 0) > 0)
    .map((r) => `${REASON_LABEL[r]}${s.reasons[r]}`)
    .join(" ") || "-"

export interface Row {
  readonly condition: Condition
  readonly summary: Summary
}

export function formatRows(rows: readonly Row[], commit: string): string[] {
  const out: string[] = []
  out.push("| # | 島 | 方針 | 盤面 | N | A席スコア | 95%CI | 決着内訳 | 平均ターン | ユニーク棋譜数 | 探索乱数・塩 | シード | 情報前提 | コミット |")
  out.push("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|")
  for (const { condition: c, summary: s } of rows) {
    out.push(
      `| ${c.group} | ${c.island} | ${c.policy} | ${BOARD_LABEL[c.board]}${patchLabel(c.patch)} | ${s.n} | ${s.score.toFixed(1)}% | [${s.ciLo.toFixed(1)}, ${s.ciHi.toFixed(1)}] | ${reasonsCell(s)} | ${s.avgTurns.toFixed(2)} | ${s.unique}/${s.n} | ${streamLabel(c)} | ${seedRange(c)} | \`${INFO_REGIME}\` | ${commit} |`,
    )
  }
  return out
}

/** 実行コミット（短縮）と注記。src/ に未コミット変更があれば注記する（計測スクリプト自体の未コミットは注記だけ）。 */
function commitOf(): { readonly short: string; readonly note: string } {
  try {
    const head = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim()
    const srcDirty = execSync("git status --porcelain -- src", { encoding: "utf8" }).trim().length > 0
    const scriptsDirty = execSync("git status --porcelain -- scripts", { encoding: "utf8" }).trim().length > 0
    const note = srcDirty ? "（src/ に未コミット変更あり）" : scriptsDirty ? "（src/ は HEAD と同一。scripts/ に未コミットの変更あり）" : ""
    return { short: srcDirty ? `${head}+dirty` : head, note }
  } catch {
    return { short: "unknown", note: "" }
  }
}

async function main(argv: readonly string[]): Promise<void> {
  const argOf = (f: string): string | undefined => {
    const i = argv.indexOf(f)
    return i >= 0 ? argv[i + 1] : undefined
  }
  console.log(`情報前提: ${INFO_REGIME}`)
  if (argv.includes("--verify")) {
    for (const l of verifyPremises(Number(argOf("--seeds") ?? 20))) console.log(l)
    return
  }
  const legacyRoot = argOf("--legacy-root")
  const legacyCommit = argOf("--legacy-commit") ?? "（--legacy-commit 未指定）"
  const only = argOf("--only")?.split(",").map(Number)
  const conditions = plannedConditions().filter((c) => only === undefined || only.includes(c.group))
  const started = Date.now()
  const rows: Row[] =
    legacyRoot !== undefined
      ? await runLegacy(legacyRoot)
      : conditions.map((c) => {
          const summary = summarize(runCondition(c))
          console.error(`${c.id} A=${summary.score.toFixed(1)}% uniq=${summary.unique}/${summary.n}`)
          return { condition: c, summary }
        })
  const head = commitOf()
  const commit = legacyRoot !== undefined ? legacyCommit : head.short
  const commitNote = legacyRoot !== undefined ? `${legacyCommit}（${legacyRoot} に git archive で展開したコード。計測スクリプトは ${head.short}${head.note}）` : `${head.short}${head.note}`
  const md = [
    `# Issue #7 席の偏り（seat-bias-study${legacyRoot !== undefined ? "・過去コード" : ""}）`,
    "",
    `- 情報前提: \`${INFO_REGIME}\`（全局で実測値を検査）／文明: 両席とも無印／プロファイル: balanced`,
    `- 実行コミット: ${commitNote}／所要: ${((Date.now() - started) / 1000).toFixed(1)} 秒`,
    `- 決着内訳: 陥=首都陥落 科=科学 経=経済 VP=VP判定 分=引分`,
    "",
    ...formatRows(rows, commit),
    "",
  ].join("\n")
  console.log(md)
  const outPath = argOf("--out")
  if (outPath !== undefined) {
    mkdirSync(dirname(resolve(outPath)), { recursive: true })
    writeFileSync(resolve(outPath), md)
  }
  const jsonPath = argOf("--json")
  if (jsonPath !== undefined) {
    mkdirSync(dirname(resolve(jsonPath)), { recursive: true })
    writeFileSync(resolve(jsonPath), `${JSON.stringify({ infoRegime: INFO_REGIME, commit, rows }, null, 2)}\n`)
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2))
