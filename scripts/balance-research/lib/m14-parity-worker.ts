// M14-A2: 島1『星冠の白亜神域』(astral_sanctuary) と M10 旧経路の決定論パリティ用 worker（m14-island-balance.ts --phase parity から起動）。
// 4 部構成（いずれも旧経路と島1の両方で同じ条件の対局を回し、比較キーの完全一致を数える）:
//   Part 1: M10 保存実績セル1（mcts-fullinfo・none vs none・seedBase 20261400・N=120・席交換なし・searchSeed なし）
//   Part 2: M10 保存実績セル2（heuristic / rotate・mil_combat vs none・seedBase 20261400・N=600・席交換あり）
//           旧経路の局設定は scripts/balance-research/lib/m10-game-setup.ts の m10GameSetup（m10-worker.ts runM10Chunk と同一）をそのまま使う。
//   Part 3: 25 文明組合せ mcts-fullinfo 自己対局（PARITY_SEED_START、iterations=20、searchSeed あり）
//   Part 4: 25 文明組合せ noisy-heuristic 独立自己対局の直接比較と、旧コマンド列の両エンジン再生（状態ダイジェスト）
import { parentPort } from "node:worker_threads"
import { applyCivilizationsToConfig } from "../../../src/core/civilizations.ts"
import type { CivilizationId } from "../../../src/core/civilizations.ts"
import { createInitialState, createInitialStateFromIsland } from "../../../src/core/engine.ts"
import type { EngineState } from "../../../src/core/engine.ts"
import { ASTRAL_CIVILIZATION_OF_CLASSIC } from "../../../src/core/islands/astral-sanctuary.ts"
import { getCoreIslandManifest } from "../../../src/core/islands/index.ts"
import { M10_RULE_CONFIG } from "../../../src/core/ruleset.ts"
import { applyAiCommand, createVariantConfig } from "../../../src/sim/actions.ts"
import { getSimBoardPreset } from "../../../src/sim/experimental-boards.ts"
import { playSimMatch } from "../../../src/sim/policies.ts"
import type { SimMatchResult } from "../../../src/sim/types.ts"
import { m10GameSetup } from "./m10-game-setup.ts"
import type { M10StudyCiv, M10TaskSpec } from "./m10-game-setup.ts"
import { deriveSearchSeed } from "./m14-balance-stats.ts"

/** M10 の研究用文明 ID → 島1 の文明 ID（M10 の保存実績セルで使う 2 種のみ）。 */
const ASTRAL_OF_M10_STUDY: Partial<Record<M10StudyCiv, string>> = {
  none: ASTRAL_CIVILIZATION_OF_CLASSIC.none,
  mil_combat: ASTRAL_CIVILIZATION_OF_CLASSIC.military,
}

/** M10 保存実績の採択構成（m10-phase-a.ts --finalize 既定: 接続8・資金90・伝播2T・中世36、seedBase 20261400）。 */
export const M10_SAVED_SEED_BASE = 20261400
const M10_SAVED_BASE = { boardId: "grid6x6_hex", economicVictoryTiles: 8, economicVictoryTreasury: 90, techSpreadDelayTurns: 2, medievalTechCost: 36, seedBase: M10_SAVED_SEED_BASE } as const
export const M10_CELL1_SPEC: M10TaskSpec = {
  ...M10_SAVED_BASE,
  cellIndex: 0,
  civA: "none",
  civB: "none",
  policy: "mcts-fullinfo",
  profileSchedule: "balanced",
  seatSwap: false,
  start: 0,
  n: 120,
}
export const M10_CELL2_SPEC: M10TaskSpec = {
  ...M10_SAVED_BASE,
  cellIndex: 0,
  civA: "mil_combat",
  civB: "none",
  policy: "heuristic",
  profileSchedule: "rotate",
  seatSwap: true,
  start: 0,
  n: 600,
}

export type ParityTask =
  | { readonly kind: "m10"; readonly part: 1 | 2; readonly indices: readonly number[] }
  | { readonly kind: "mcts25"; readonly a: CivilizationId; readonly b: CivilizationId; readonly seed: number }
  | { readonly kind: "noisy25"; readonly a: CivilizationId; readonly b: CivilizationId; readonly seeds: readonly number[] }

/** 1 局の比較結果（旧経路の結果を集計の正とし、島1 との一致を match に持つ）。 */
export interface ParityGame {
  readonly part: 1 | 2 | 3 | 4
  readonly label: string
  readonly index: number
  readonly seed: number
  readonly swapped: boolean
  readonly winner: string
  readonly reason: string
  readonly turns: number
  readonly vpA: number
  readonly vpB: number
  readonly commands: number
  /** 旧経路と島1 の対局結果（勝者・理由・ターン・VP・全コマンド列・終局技術・霧設定）が完全一致したか。 */
  readonly match: boolean
  /** 島1 側の勝者・理由（不一致時の診断と、島1 側の保存値照合用）。 */
  readonly islandWinner: string
  readonly islandReason: string
  /** Part 4 のみ: 旧コマンド列の両エンジン再生で不一致があれば説明（一致なら null）。 */
  readonly replayDiverged?: string | null
  readonly replayCommands?: number
}

const comparable = (r: SimMatchResult): string =>
  JSON.stringify({ w: r.winner, v: r.victoryReason, t: r.turns, a: r.vpA, b: r.vpB, c: r.commands, tech: r.techsUnlocked, fog: r.fogEnabled })

const islandVariant = { id: "astral", group: "custom", label: "astral", description: "", fogEnabled: true, configOverrides: {} }

const classicVariantOf = (a: CivilizationId, b: CivilizationId) => ({
  id: "m10",
  group: "custom",
  label: "M10_RULE_CONFIG",
  description: "",
  fogEnabled: true,
  configOverrides: applyCivilizationsToConfig(M10_RULE_CONFIG, { A: a, B: b }),
})

/**
 * 島経路だけが持つ表現上のキー（ユニットの archetypeId、タイルの resourceSlotId、遺跡候補の instantEffects、UnitAutoHealed の sourceKind）。
 * いずれも旧経路では暗黙で、ルール結果は状態の他の値とイベントに現れる。
 */
export const ISLAND_ONLY_KEYS = new Set(["archetypeId", "resourceSlotId", "instantEffects", "sourceKind"])
function normalizedJson(value: unknown): string {
  return JSON.stringify(value, (k, v) => (ISLAND_ONLY_KEYS.has(k) ? undefined : v))
}

/** 定義参照・文明 ID・盤面プリセット・config・島経路のみの表現キーを除いた状態ダイジェスト（ルール結果の比較用）。 */
function stateDigest(s: EngineState): string {
  return normalizedJson({
    turn: s.turn,
    activePlayer: s.activePlayer,
    phase: s.phase,
    remainingSlots: s.remainingSlots,
    maxSlotsThisTurn: s.maxSlotsThisTurn,
    status: s.status,
    winner: s.winner,
    victoryReason: s.victoryReason,
    units: s.units,
    tiles: s.tiles,
    treasury: s.treasury,
    science: s.science,
    exploredRuinsCount: s.exploredRuinsCount,
    nextUnitSeq: s.nextUnitSeq,
    rngState: s.rngState,
    connectedTiles: s.connectedTiles,
    defeatedEnemyCount: s.defeatedEnemyCount,
    vp: s.vpBreakdown === null ? null : { A: s.vpBreakdown.A.total, B: s.vpBreakdown.B.total },
    techs: s.techs,
    techFirstUnlockedTurn: s.techFirstUnlockedTurn,
    nextSeq: s.nextSeq,
    fog: s.fog,
    pendingRuinsChoices: s.pendingRuinsChoices,
  })
}

function gameOf(part: 1 | 2 | 3 | 4, label: string, index: number, seed: number, swapped: boolean, legacy: SimMatchResult, island: SimMatchResult): ParityGame {
  return {
    part,
    label,
    index,
    seed,
    swapped,
    winner: legacy.winner,
    reason: legacy.victoryReason,
    turns: legacy.turns,
    vpA: legacy.vpA,
    vpB: legacy.vpB,
    commands: legacy.commands.length,
    match: comparable(legacy) === comparable(island),
    islandWinner: island.winner,
    islandReason: island.victoryReason,
  }
}

function runM10Part(part: 1 | 2, indices: readonly number[]): ParityGame[] {
  const spec = part === 1 ? M10_CELL1_SPEC : M10_CELL2_SPEC
  const astral = getCoreIslandManifest("astral_sanctuary")
  return indices.map((i) => {
    const g = m10GameSetup(spec, i)
    const civA = ASTRAL_OF_M10_STUDY[g.effA]
    const civB = ASTRAL_OF_M10_STUDY[g.effB]
    if (civA === undefined || civB === undefined) throw new Error(`島1 に対応しない M10 文明: ${g.effA} / ${g.effB}`)
    // m10-worker.ts runM10Chunk と同じ呼び出し（searchSeed・mctsOptions なし）。
    const common = { seed: g.seed, policyA: spec.policy, policyB: spec.policy, profileA: g.profileA, profileB: g.profileB }
    const legacy = playSimMatch({ ...common, boardId: spec.boardId, variant: g.variant })
    const island = playSimMatch({ ...common, island: { manifest: astral, civA, civB }, variant: islandVariant })
    return gameOf(part, `${g.effA}×${g.effB} ${g.profileA}/${g.profileB}`, i, g.seed, g.swapped, legacy, island)
  })
}

function runMcts25(a: CivilizationId, b: CivilizationId, seed: number): ParityGame[] {
  const astral = getCoreIslandManifest("astral_sanctuary")
  const civA = ASTRAL_CIVILIZATION_OF_CLASSIC[a]
  const civB = ASTRAL_CIVILIZATION_OF_CLASSIC[b]
  const common = { seed, searchSeed: deriveSearchSeed(0x7a11, seed), policyA: "mcts-fullinfo" as const, policyB: "mcts-fullinfo" as const, mctsOptions: { iterations: 20 } }
  const legacy = playSimMatch({ ...common, boardId: "grid6x6_hex", variant: classicVariantOf(a, b) })
  const island = playSimMatch({ ...common, island: { manifest: astral, civA, civB }, variant: islandVariant })
  return [gameOf(3, `${a}×${b}`, 0, seed, false, legacy, island)]
}

function runNoisy25(a: CivilizationId, b: CivilizationId, seeds: readonly number[]): ParityGame[] {
  const astral = getCoreIslandManifest("astral_sanctuary")
  const civA = ASTRAL_CIVILIZATION_OF_CLASSIC[a]
  const civB = ASTRAL_CIVILIZATION_OF_CLASSIC[b]
  const classicVariant = classicVariantOf(a, b)
  return seeds.map((seed, idx) => {
    const common = { seed, searchSeed: deriveSearchSeed(0x7a11, seed), policyA: "noisy-heuristic" as const, policyB: "noisy-heuristic" as const }
    const legacy = playSimMatch({ ...common, boardId: "grid6x6_hex", variant: classicVariant })
    const direct = playSimMatch({ ...common, island: { manifest: astral, civA, civB }, variant: islandVariant })
    let ls: EngineState = createInitialState("grid6x6_hex", createVariantConfig(classicVariant.configOverrides, true, seed), getSimBoardPreset("grid6x6_hex"))
    let is: EngineState = createInitialStateFromIsland(astral, { civA, civB, rngSeed: seed })
    let diverged: string | null = stateDigest(ls) === stateDigest(is) ? null : "初期状態"
    let replayCommands = 0
    for (let k = 0; k < legacy.commands.length && diverged === null; k++) {
      const lr = applyAiCommand(ls, legacy.commands[k])
      const ir = applyAiCommand(is, legacy.commands[k])
      replayCommands++
      if (!lr.ok || !ir.ok) {
        diverged = `コマンド ${k} の受理（旧 ${lr.ok ? "受理" : lr.reason} / 島1 ${ir.ok ? "受理" : ir.reason}）`
        break
      }
      if (normalizedJson(lr.events) !== normalizedJson(ir.events)) diverged = `コマンド ${k} のイベント列`
      else if (stateDigest(lr.state) !== stateDigest(ir.state)) diverged = `コマンド ${k} 後の状態`
      ls = lr.state
      is = ir.state
    }
    if (diverged === null && (ls.status !== "Finished" || ls.winner !== legacy.winner || ls.victoryReason !== legacy.victoryReason || ls.turn !== legacy.turns)) {
      diverged = "終局状態が旧経路の対局結果と不一致"
    }
    return { ...gameOf(4, `${a}×${b}`, idx, seed, false, legacy, direct), replayDiverged: diverged, replayCommands }
  })
}

export function runParityTask(task: ParityTask): ParityGame[] {
  if (task.kind === "m10") return runM10Part(task.part, task.indices)
  if (task.kind === "mcts25") return runMcts25(task.a, task.b, task.seed)
  return runNoisy25(task.a, task.b, task.seeds)
}

parentPort?.on("message", ({ index, task }: { index: number; task: ParityTask }) => {
  try {
    parentPort!.postMessage({ index, games: runParityTask(task) })
  } catch (e) {
    parentPort!.postMessage({ index, error: e instanceof Error ? `${e.message}\n${e.stack}` : String(e) })
  }
})
