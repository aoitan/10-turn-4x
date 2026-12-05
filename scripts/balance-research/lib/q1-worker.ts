// Q1 仮説切り分け用 worker / 1 チャンク実行モジュール。
// MCTS（40 iter）の実行と棋譜リプレイによる 3 仮説（同時達成 VP 非対称・B 手番妨害・霧有無）の分解計測を行う。
import { parentPort } from "node:worker_threads"
import { createInitialState } from "../../../src/core/engine.ts"
import type { EngineState } from "../../../src/core/engine.ts"
import { computeVpBreakdown } from "../../../src/core/victory.ts"
import type { PlayerId } from "../../../src/core/types.ts"
import { applyAiCommand, createVariantConfig } from "../../../src/sim/actions.ts"
import { getSimBoardPreset } from "../../../src/sim/experimental-boards.ts"
import { playSimMatch } from "../../../src/sim/policies.ts"
import type { SimPolicyName } from "../../../src/sim/types.ts"

export type TimingModeId = "immediate" | "round_end_victory" | "round_end_both"

export interface Q1TaskSpec {
  readonly cellIndex: number
  readonly timing: TimingModeId
  readonly policy: SimPolicyName
  readonly fogEnabled: boolean
  readonly overrides: Record<string, unknown>
  readonly start: number
  readonly n: number
  readonly seedBase: number
}

export type SimultaneousPairKind = "sci_x_sci" | "econ_x_econ" | "sci_x_econ" | "econ_x_sci"

export interface Q1GameTrace {
  readonly winner: string
  readonly reason: string
  readonly turns: number
  // 仮説①: roundEndVictory の B 手番末で両者同時達成したか
  readonly bothAchieved: boolean
  readonly simPair: SimultaneousPairKind | null
  readonly simWinner: string | null
  readonly simVpA: number
  readonly simVpB: number
  readonly simRefundWinner: string | null
  // 仮説②: A 手番末に達成していた条件を直後の B 手番で崩された／追いつかれたか
  readonly aMetSciBeforeB: boolean
  readonly aMetEconBeforeB: boolean
  readonly aMetCapBeforeB: boolean
  readonly bDisruptedAEcon: boolean
  readonly bRecapturedACap: boolean
  readonly bCaughtUpSameRound: boolean
  // 補足: A/B それぞれの先手/後手到達実績
  readonly aEverAchievedAtAEnd: boolean
  readonly bEverAchievedAtBEnd: boolean
}

function roundEndAchievement(state: EngineState, p: PlayerId): "sci" | "econ" | null {
  if (state.techs[p].includes("Medieval")) return "sci"
  if (state.connectedTiles[p].length >= state.config.economicVictoryTiles && state.treasury[p] >= state.config.economicVictoryTreasury) {
    return "econ"
  }
  return null
}

function classifyPair(a: "sci" | "econ", b: "sci" | "econ"): SimultaneousPairKind {
  if (a === "sci" && b === "sci") return "sci_x_sci"
  if (a === "econ" && b === "econ") return "econ_x_econ"
  if (a === "sci" && b === "econ") return "sci_x_econ"
  return "econ_x_sci"
}

export function runQ1Chunk(spec: Q1TaskSpec): Q1GameTrace[] {
  const preset = getSimBoardPreset("grid6x6_hex")
  const variant = {
    id: `q1-${spec.timing}-${spec.policy}-fog${spec.fogEnabled ? "1" : "0"}`,
    group: "q1",
    label: spec.timing,
    description: "",
    fogEnabled: spec.fogEnabled,
    configOverrides: spec.overrides,
  }
  const out: Q1GameTrace[] = []
  for (let i = spec.start; i < spec.start + spec.n; i++) {
    const seed = spec.seedBase + i
    const r = playSimMatch({
      boardId: "grid6x6_hex",
      variant,
      seed,
      policyA: spec.policy,
      policyB: spec.policy,
      profileA: "balanced",
      profileB: "balanced",
    })

    let s = createInitialState("grid6x6_hex", createVariantConfig(spec.overrides, spec.fogEnabled, seed), preset)
    let aSnap: { turn: number; sci: boolean; econ: boolean; cap: boolean } | null = null
    let aMetSciBeforeB = false
    let aMetEconBeforeB = false
    let aMetCapBeforeB = false
    let bDisruptedAEcon = false
    let bRecapturedACap = false
    let bCaughtUpSameRound = false
    let aEverAchievedAtAEnd = false
    let bEverAchievedAtBEnd = false

    let bothAchieved = false
    let simPair: SimultaneousPairKind | null = null
    let simWinner: string | null = null
    let simVpA = 0
    let simVpB = 0
    let simRefundWinner: string | null = null

    for (const cmd of r.commands) {
      const prevActive = s.activePlayer
      const prevTurn = s.turn
      s = applyAiCommand(s, cmd).state

      // A の手番が終了して B へ交代した直後（確定済み状態）
      if (prevActive === "A" && s.activePlayer === "B") {
        const sci = s.techs.A.includes("Medieval")
        const econ =
          s.connectedTiles.A.length >= s.config.economicVictoryTiles && s.treasury.A >= s.config.economicVictoryTreasury
        const cap = s.tiles[preset.capitals.B]?.owner === "A"
        aSnap = { turn: prevTurn, sci, econ, cap }
        if (sci) aMetSciBeforeB = true
        if (econ) aMetEconBeforeB = true
        if (cap) aMetCapBeforeB = true
        if (sci || econ || cap) aEverAchievedAtAEnd = true
      }

      // B の手番終了（A へ交代、または B 手番中に/末に決着）
      if (prevActive === "B" && (s.activePlayer === "A" || s.status === "Finished")) {
        const ra = roundEndAchievement(s, "A")
        const rb = roundEndAchievement(s, "B")
        const bCap = s.tiles[preset.capitals.A]?.owner === "B"
        if (rb !== null || bCap) bEverAchievedAtBEnd = true

        if (aSnap !== null && aSnap.turn === prevTurn) {
          if (aSnap.econ && ra !== "econ" && !s.techs.A.includes("Medieval")) {
            bDisruptedAEcon = true
          }
          if (aSnap.cap && s.tiles[preset.capitals.B]?.owner !== "A") {
            bRecapturedACap = true
          }
          if ((aSnap.sci || aSnap.econ) && (rb !== null || bCap)) {
            bCaughtUpSameRound = true
          }
        }

        if (
          s.status === "Finished" &&
          s.config.roundEndVictory &&
          s.victoryReason !== "VpVictory" &&
          s.victoryReason !== "CapitalFall" &&
          ra !== null &&
          rb !== null
        ) {
          bothAchieved = true
          simPair = classifyPair(ra, rb)
          simWinner = s.winner
          const extras = { science: s.science, exploredRuinsCount: s.exploredRuinsCount, techs: s.techs }
          const vp = computeVpBreakdown(s.tiles, s.connectedTiles, s.treasury, s.defeatedEnemyCount, s.config, extras)
          simVpA = vp.A.total
          simVpB = vp.B.total
          // 反実仮想: 中世解禁時に消費した科学（medievalTechCost）を VP 加算へ戻す
          const refundSci = {
            A: s.science.A + (s.techs.A.includes("Medieval") ? s.config.medievalTechCost : 0),
            B: s.science.B + (s.techs.B.includes("Medieval") ? s.config.medievalTechCost : 0),
          }
          const vpRefund = computeVpBreakdown(s.tiles, s.connectedTiles, s.treasury, s.defeatedEnemyCount, s.config, {
            ...extras,
            science: refundSci,
          })
          simRefundWinner =
            vpRefund.A.total > vpRefund.B.total ? "WinnerA" : vpRefund.B.total > vpRefund.A.total ? "WinnerB" : "Draw"
        }
      }
    }

    if (s.winner !== r.winner || s.victoryReason !== r.victoryReason) {
      throw new Error(`再構成不一致 seed=${seed}: ${s.winner}/${s.victoryReason} !== ${r.winner}/${r.victoryReason}`)
    }

    out.push({
      winner: r.winner,
      reason: r.victoryReason,
      turns: r.turns,
      bothAchieved,
      simPair,
      simWinner,
      simVpA,
      simVpB,
      simRefundWinner,
      aMetSciBeforeB,
      aMetEconBeforeB,
      aMetCapBeforeB,
      bDisruptedAEcon,
      bRecapturedACap,
      bCaughtUpSameRound,
      aEverAchievedAtAEnd,
      bEverAchievedAtBEnd,
    })
  }
  return out
}

if (parentPort !== null) {
  parentPort.on("message", ({ index, spec }: { index: number; spec: Q1TaskSpec }) => {
    parentPort!.postMessage({ index, games: runQ1Chunk(spec) })
  })
}
