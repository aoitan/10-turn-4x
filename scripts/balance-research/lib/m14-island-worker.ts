// M14-WP5: 島2・島3 バランス検証用 worker（m14-island-balance.ts から起動）。
// 1 タスク = 同一セル・同一席割り当ての連続シード。島マニフェスト（必要なら探索用パッチ適用後）で playSimMatch を回し、
// 局ごとの勝敗・決着理由・ターン・強制終了の有無と、メカニズム計測（橋梁・森再生・初領有回復・紋章）を返す。
// メカニズム計測は記録したコマンド列を同じ島で applyAiCommand により再生してイベント列から数える（探索結果には影響しない）。
import { parentPort } from "node:worker_threads"
import type { AiCommand, AiProfile } from "../../../src/core/ai.ts"
import { createInitialStateFromIsland } from "../../../src/core/engine.ts"
import type { EngineState } from "../../../src/core/engine.ts"
import type { CivilizationDefinition, CoreIslandManifest, RulesetDefinition } from "../../../src/core/extension-types.ts"
import { DEFAULT_UNIT_ARCHETYPE_ID } from "../../../src/core/extension-types.ts"
import { buildRulesetFromRuleConfig } from "../../../src/core/islands/classic-compat.ts"
import { sealRuleset } from "../../../src/core/islands/classic-mediterranean.ts"
import { getCoreIslandManifest } from "../../../src/core/islands/index.ts"
import { createRuleConfig } from "../../../src/core/ruleset.ts"
import type { RuleConfig } from "../../../src/core/ruleset.ts"
import { applyAiCommand } from "../../../src/sim/actions.ts"
import { playSimMatch } from "../../../src/sim/policies.ts"
import type { InfoRegime, SimPolicyName } from "../../../src/sim/types.ts"
import { deriveSearchSeed } from "./m14-balance-stats.ts"

/**
 * 探索（search）フェーズ専用のパラメータ・パッチ。ホールドアウトでは常に null（ロック済みのソースをそのまま使う）。
 * タイル仕様（buildLegacyTileSpecs）に効くキー（森・丘・防衛施設・資源の値）は対象外にし、ユニット基本値は
 * baseConfig と既定アーキタイプの両方へ同値で写す。技術コストは baseConfig から techOverrides を再導出する。
 */
export interface IslandPatch {
  readonly config?: Partial<Pick<RuleConfig, TunableKey>>
  /** 文明 ID → effects の全置換（同じ効果語彙・Mod 上限 2 の範囲で数値だけを変える用途）。 */
  readonly civEffects?: Readonly<Record<string, CivilizationDefinition["effects"]>>
}

export const TUNABLE_KEYS = [
  "initialHp",
  "attackPower",
  "moveLimit",
  "rangedAttackPower",
  "rangedCounterPower",
  "recruitCost",
  "roadThreshold",
  "economicFacilityCost",
  "scienceFacilityCost",
  "defenseFacilityCost",
  "economicFacilityIncome",
  "scienceFacilityOutput",
  "economicVictoryTiles",
  "economicVictoryTreasury",
  "medievalTechCost",
  "combatTechCost",
  "navigationTechCost",
  "domesticTechCost",
  "connectedIncome",
  "capitalScienceIncome",
  "vpPerConnectedTile",
  "vpPerTech",
  "healAmount",
  "treasurySlotThresholds",
] as const
export type TunableKey = (typeof TUNABLE_KEYS)[number]

export function applyIslandPatch(manifest: CoreIslandManifest, patch: IslandPatch | null): CoreIslandManifest {
  if (patch === null) return manifest
  const r = manifest.ruleset
  for (const key of Object.keys(patch.config ?? {})) {
    if (!(TUNABLE_KEYS as readonly string[]).includes(key)) throw new RangeError(`調整対象外のキー: ${key}`)
  }
  const baseConfig = createRuleConfig({ ...r.baseConfig, ...(patch.config ?? {}) })
  const arch = r.unitArchetypes[DEFAULT_UNIT_ARCHETYPE_ID]
  const civilizations: Record<string, CivilizationDefinition> = { ...r.civilizations }
  for (const [id, effects] of Object.entries(patch.civEffects ?? {})) {
    if (civilizations[id] === undefined) throw new RangeError(`未知の文明: ${id}`)
    civilizations[id] = { ...civilizations[id], effects }
  }
  const { revision: _rev, ...body } = r
  const ruleset: RulesetDefinition = sealRuleset({
    ...body,
    baseConfig,
    unitArchetypes: {
      ...r.unitArchetypes,
      [DEFAULT_UNIT_ARCHETYPE_ID]: {
        ...arch,
        maxHp: baseConfig.initialHp,
        attackPower: baseConfig.attackPower,
        moveLimit: baseConfig.moveLimit,
        rangedAttackPower: baseConfig.rangedAttackPower,
        rangedCounterPower: baseConfig.rangedCounterPower,
        recruitCost: baseConfig.recruitCost,
      },
    },
    civilizations,
    techOverrides: buildRulesetFromRuleConfig(baseConfig).techOverrides,
  })
  return Object.freeze({ ...manifest, ruleset })
}

export interface Contestant {
  readonly policy: SimPolicyName
  readonly civ: string
  readonly profile?: AiProfile
}

export interface IslandTask {
  readonly islandId: string
  readonly patch: IslandPatch | null
  readonly x: Contestant
  readonly y: Contestant
  readonly xSeat: "A" | "B"
  /** この塊で回す実局 seed（呼び出し側で探索／ホールドアウト範囲から確定済み）。 */
  readonly seeds: readonly number[]
  /** 探索乱数のソルト（局 seed から独立ストリームを導出する）。 */
  readonly searchSalt: number
  readonly mctsIterations?: number
  readonly ismctsIterations?: number
  readonly bridgeTiles: readonly number[]
}

export interface IslandGame {
  readonly seed: number
  readonly xSeat: "A" | "B"
  /** A/B 勝敗（Draw 含む）。 */
  readonly winner: "A" | "B" | "Draw"
  /** x 側のスコア（勝 1・分 0.5・負 0）。 */
  readonly xScore: number
  readonly reason: string
  readonly turns: number
  readonly forced: boolean
  readonly infoRegimeA: InfoRegime
  readonly infoRegimeB: InfoRegime
  readonly fogEnabled: boolean
  readonly mech: MechanismCounts
}

export interface MechanismCounts {
  /** 勝者部隊が橋梁マスへ進入した回数（Draw なら 0）。 */
  readonly winnerBridgeSteps: number
  /** 終局時、橋梁マスが勝者の補給接続領に含まれていたか。 */
  readonly winnerBridgeConnected: boolean
  /** 全部隊の橋梁マス進入回数。 */
  readonly bridgeStepsTotal: number
  readonly captureHealEvents: number
  readonly terrainRegenEvents: number
  readonly winnerCaptureHeal: number
  readonly winnerTerrainRegen: number
  readonly emblemsGranted: number
  readonly emblemFallbacks: number
  /** 終局時の紋章所持数の最大（A/B のうち）。 */
  readonly maxEmblems: number
  readonly winnerEmblems: number
}

// 探索シードの導出は純粋モジュール（m14-balance-stats.ts）に置き、message リスナーを持つこの worker を他の worker から import しなくて済むようにする。
export { deriveSearchSeed } from "./m14-balance-stats.ts"

function measure(manifest: CoreIslandManifest, civA: string, civB: string, seed: number, commands: readonly AiCommand[], bridgeTiles: readonly number[], winner: "A" | "B" | "Draw"): MechanismCounts {
  let state: EngineState = createInitialStateFromIsland(manifest, { civA, civB, rngSeed: seed })
  let winnerBridgeSteps = 0
  let bridgeStepsTotal = 0
  let captureHealEvents = 0
  let terrainRegenEvents = 0
  let winnerCaptureHeal = 0
  let winnerTerrainRegen = 0
  let emblemsGranted = 0
  let emblemFallbacks = 0
  for (const command of commands) {
    const res = applyAiCommand(state, command)
    if (!res.ok) throw new Error(`再生でコマンドが拒否された（seed ${seed}）: ${res.reason}`)
    for (const e of res.events as unknown as readonly Record<string, unknown>[]) {
      if (e.kind === "UnitStepped" && bridgeTiles.includes(e.to as number)) {
        bridgeStepsTotal++
        if (e.owner === winner) winnerBridgeSteps++
      } else if (e.kind === "UnitAutoHealed") {
        if (e.sourceKind === "capture_heal") {
          captureHealEvents++
          if (e.owner === winner) winnerCaptureHeal++
        } else if (e.sourceKind === "terrain_regenerate") {
          terrainRegenEvents++
          if (e.owner === winner) winnerTerrainRegen++
        }
      } else if (e.kind === "RuinsExplored") {
        if (typeof e.emblemGranted === "string") emblemsGranted++
        if (e.fallbackApplied === true) emblemFallbacks++
      }
    }
    state = res.state
  }
  const connected = (state.connectedTiles as unknown as Record<string, readonly number[]>)
  const winnerBridgeConnected = winner !== "Draw" && bridgeTiles.some((t) => (connected[winner] ?? []).includes(t))
  const emblems = state.factionEmblems ?? { A: [], B: [] }
  return {
    winnerBridgeSteps,
    winnerBridgeConnected,
    bridgeStepsTotal,
    captureHealEvents,
    terrainRegenEvents,
    winnerCaptureHeal,
    winnerTerrainRegen,
    emblemsGranted,
    emblemFallbacks,
    maxEmblems: Math.max(emblems.A.length, emblems.B.length),
    winnerEmblems: winner === "Draw" ? 0 : emblems[winner].length,
  }
}

export function runIslandTask(task: IslandTask): IslandGame[] {
  const manifest = applyIslandPatch(getCoreIslandManifest(task.islandId), task.patch)
  const seatA = task.xSeat === "A" ? task.x : task.y
  const seatB = task.xSeat === "A" ? task.y : task.x
  const variant = { id: `m14-${task.islandId}`, group: "custom", label: task.islandId, description: "", fogEnabled: true, configOverrides: {} }
  const out: IslandGame[] = []
  for (const seed of task.seeds) {
    const r = playSimMatch({
      island: { manifest, civA: seatA.civ, civB: seatB.civ },
      variant,
      seed,
      searchSeed: deriveSearchSeed(task.searchSalt, seed),
      // M14-A2 Major 1: x=B の局は A/B の探索ストリームを入れ替え、同一 seed の x=A 局と別割当の正当な席交換にする（ミラーセルでも同一局にならない）。
      swapSearchStreams: task.xSeat === "B",
      policyA: seatA.policy,
      policyB: seatB.policy,
      ...(seatA.profile !== undefined ? { profileA: seatA.profile } : {}),
      ...(seatB.profile !== undefined ? { profileB: seatB.profile } : {}),
      mctsOptions: task.mctsIterations !== undefined ? { iterations: task.mctsIterations } : {},
      ismctsOptions: task.ismctsIterations !== undefined ? { iterations: task.ismctsIterations } : {},
      collectStats: true,
    })
    const winner = r.winner === "WinnerA" ? "A" : r.winner === "WinnerB" ? "B" : "Draw"
    const xScore = winner === "Draw" ? 0.5 : winner === task.xSeat ? 1 : 0
    out.push({
      seed,
      xSeat: task.xSeat,
      winner,
      xScore,
      reason: r.victoryReason,
      turns: r.turns,
      forced: (r.forcedClosingSteps ?? 0) > 0,
      infoRegimeA: r.seatInfoRegimes!.A,
      infoRegimeB: r.seatInfoRegimes!.B,
      fogEnabled: r.fogEnabled,
      mech: measure(manifest, seatA.civ, seatB.civ, seed, r.commands, task.bridgeTiles, winner),
    })
  }
  return out
}

parentPort?.on("message", ({ index, task }: { index: number; task: IslandTask }) => {
  try {
    parentPort!.postMessage({ index, games: runIslandTask(task) })
  } catch (e) {
    parentPort!.postMessage({ index, error: e instanceof Error ? `${e.message}\n${e.stack}` : String(e) })
  }
})
