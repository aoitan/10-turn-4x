// F6 の照合で実際に起きた霧の事象の集計（空振りの防止）。再生に成功したステップの、モデルの状態（観測18項目・霧・両勢力の観測射影）と、
// 同じステップでエンジンが出したイベント（状態・観測がモデルと完全一致したもの）から数える。
import { eventsOfKind } from "../../src/core/events.ts"
import { PLAYER_IDS, otherPlayer } from "../../src/core/types.ts"
import type { PlayerId } from "../../src/core/types.ts"
import { F6_BOARD, F6_UNIT_IDS } from "./f6-model.ts"
import type { F6ReplayResult } from "./f6-replay-runner.ts"
import type { F6State } from "./f6-state-projection.ts"
import { diffF6 } from "./f6-state-projection.ts"

const { graph } = F6_BOARD
const TILES = graph.tileIds
const same = (a: unknown, b: unknown): boolean => diffF6(a, b).length === 0
const vis = (s: F6State, p: string, t: number): string | undefined => s.observation[p]?.tiles[String(t)]?.visibility
const stale = (s: F6State, p: string, t: number): boolean =>
  vis(s, p, t) === "Explored" && !same(s.observation[p]?.tiles[String(t)]?.tile, s.tiles[String(t)])
const allOpen = (s: F6State): boolean =>
  PLAYER_IDS.every((p) => TILES.every((t) => vis(s, p, t) === "Visible") && PLAYER_IDS.every((q) => s.observation[p]?.economy[q]?.shown === true) &&
    same(s.observation[p]?.vp, s.vpBreakdown))
const enemyOf = (id: string, p: string): boolean => !id.startsWith(p)

/** 空振りの防止で必ず起きていなければならない事象（tests/mbt/f6-conformance.test.ts の f6CoverageTest）。 */
export const F6_REQUIRED_EVENTS = [
  "StepMove", "MeleeAttack", "RangedAttack", "BuildFacility", "Recruit", "UnlockTech", "AdditionalResearch", "EndPlayerTurn", "stayFinished",
  "通過時非周囲公開", "手番終了周囲公開", "海上の未移動部隊の周囲公開", "再暗転＋旧スナップショット保持", "再接近更新",
  "未探索タイル上の1歩外敵視認", "1歩外敵の離脱非視認", "歩行前長距離ターゲットと視認整合",
  "進行中相手経済秘匿", "ADR-M5a-01 複合手番:A", "ADR-M5a-01 複合手番:B", "複合手番中の相手観測不変:A", "複合手番中の相手観測不変:B",
  "科学勝利全公開", "VP決着全公開", "霧なし全公開境界", "イベントフィルタで相手の行為を伏せた",
] as const
/** Witness を除いた固定セット（f6_mbt と補完トレース）でも起きていなければならない事象。補完モデルが霧なしも含むので全項目。 */
export const F6_PINNED_REQUIRED_EVENTS = F6_REQUIRED_EVENTS

/** 1本のトレースで起きた事象の名前（重複なし）。 */
export function f6CoverageOf(result: F6ReplayResult): string[] {
  const events = new Set<string>()
  const everVisible: Record<string, Set<number>> = { A: new Set(), B: new Set() }
  /** 手番（ターン・勢力）ごとの経済操作の記録（ADR-M5a-01 の複合手番）。 */
  const turns = new Map<string, { research: boolean; misfire: boolean; unlock: boolean; opponentSame: boolean }>()
  result.steps.forEach(({ step, state, events: engineEvents, hiddenEvents }, i) => {
    events.add(step.action)
    for (const p of PLAYER_IDS) for (const t of TILES) if (vis(state, p, t) === "Visible" && state.status === "Playing") everVisible[p]?.add(t)
    if (Object.values(hiddenEvents).some((n) => n > 0)) events.add("イベントフィルタで相手の行為を伏せた")
    for (const p of PLAYER_IDS) {
      const o = state.observation[p]
      if (state.status === "Playing" && result.fogEnabled) {
        if (F6_UNIT_IDS.some((id) => enemyOf(id, p) && o?.units[id]?.seen === true && vis(state, p, o.units[id]?.pos ?? -1) === "Unexplored")) {
          events.add("未探索タイル上の1歩外敵視認")
        }
        if (TILES.some((t) => everVisible[p]?.has(t) && stale(state, p, t))) events.add("再暗転＋旧スナップショット保持")
        // 未移動の部隊は自領の陸か海にしかいないので、自領の周囲で覆えない視界は海上の未移動部隊だけが開く。
        const ownLand = TILES.filter((t) => graph.getTerrain(t) === "Land" && state.tiles[String(t)]?.owner === p)
        const near = new Set([...ownLand, ...ownLand.flatMap((t) => graph.neighbors(t))])
        if (Object.values(state.units).some((u) => u.owner === p && u.hp > 0 && !u.hasMovedThisTurn && graph.getTerrain(u.pos) === "Sea" &&
          graph.neighbors(u.pos).some((n) => !near.has(n) && vis(state, p, n) === "Visible"))) {
          events.add("海上の未移動部隊の周囲公開")
        }
      }
    }
    if (!result.fogEnabled && state.status === "Playing" && PLAYER_IDS.every((p) => TILES.every((t) => vis(state, p, t) === "Visible")) &&
      PLAYER_IDS.some((q) => state.observation[otherPlayer(q)]?.economy[q]?.shown === true &&
        (state.treasury[q] !== result.steps[0]?.state.treasury[q] || state.science[q] !== result.steps[0]?.state.science[q]))) {
      events.add("霧なし全公開境界")
    }
    const prev = result.steps[i - 1]?.state
    if (prev === undefined) return
    const actor = prev.activePlayer as PlayerId
    const opp = otherPlayer(actor)
    if (result.fogEnabled && state.status === "Playing") {
      if (step.action === "StepMove" && vis(prev, actor, step.to) !== "Visible" && vis(state, actor, step.to) === "Visible" &&
        graph.neighbors(step.to).some((n) => vis(state, actor, n) === "Unexplored")) {
        events.add("通過時非周囲公開")
      }
      if (step.action === "EndPlayerTurn" && (state.explored[actor]?.length ?? 0) > (prev.explored[actor]?.length ?? 0)) events.add("手番終了周囲公開")
      for (const p of PLAYER_IDS) {
        if (TILES.some((t) => stale(prev, p, t) && vis(state, p, t) === "Visible" && same(state.observation[p]?.tiles[String(t)]?.tile, state.tiles[String(t)]))) {
          events.add("再接近更新")
        }
        if (F6_UNIT_IDS.some((id) => enemyOf(id, p) && prev.observation[p]?.units[id]?.seen === true && (state.units[id]?.hp ?? 0) > 0 &&
          state.observation[p]?.units[id]?.seen === false)) {
          events.add("1歩外敵の離脱非視認")
        }
      }
      const changed = state.treasury[actor] !== prev.treasury[actor] || state.science[actor] !== prev.science[actor]
      if (changed && state.observation[opp]?.economy[actor]?.shown === false && same(prev.observation[opp], state.observation[opp]) &&
        ["AdditionalResearch", "UnlockTech", "Recruit"].includes(step.action)) {
        events.add("進行中相手経済秘匿")
      }
      if (["AdditionalResearch", "UnlockTech", "Recruit"].includes(step.action) && prev.turn === state.turn && prev.activePlayer === state.activePlayer) {
        const key = `${state.turn}:${actor}`
        const rec = turns.get(key) ?? { research: false, misfire: false, unlock: false, opponentSame: true }
        if (step.action === "AdditionalResearch") rec.research = true
        if (step.action === "UnlockTech") rec.unlock = true
        if (eventsOfKind(engineEvents, "RecruitMisfired").length > 0) rec.misfire = true
        if (!same(prev.observation[opp], state.observation[opp])) rec.opponentSame = false
        turns.set(key, rec)
        if (rec.research && rec.misfire && rec.unlock) {
          events.add(`ADR-M5a-01 複合手番:${actor}`)
          if (rec.opponentSame) events.add(`複合手番中の相手観測不変:${actor}`)
        }
      }
    }
    if (step.action === "RangedAttack" && result.fogEnabled && prev.status === "Playing") {
      const o = prev.observation[actor]
      if (F6_UNIT_IDS.some((id) => enemyOf(id, actor) && o?.units[id]?.seen === true && o.units[id]?.pos === step.target)) {
        events.add("歩行前長距離ターゲットと視認整合")
      }
    }
    if (prev.status === "Playing" && state.status === "Finished" && allOpen(state)) {
      if (state.victoryReason === "ScienceVictory") events.add("科学勝利全公開")
      if (state.victoryReason === "VpVictory" || (state.victoryReason === "DrawResult" && state.turn === result.maxTurns)) events.add("VP決着全公開")
      if (state.victoryReason === "CapitalFall") events.add("首都陥落全公開")
    }
  })
  return [...events]
}
