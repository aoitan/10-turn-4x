// F4 の照合で実際に起きた主要事象の集計（空振りの防止）。再生に成功したステップの、モデルの状態・要約と、
// 同じステップでエンジンが出したイベント（状態・要約がモデルと完全一致したもの）から数える。
import { eventsOfKind } from "../../src/core/events.ts"
import { F4_BOARD, f4RuleConfig } from "./f4-model.ts"
import type { F4ReplayResult } from "./f4-replay-runner.ts"

const CONFIG = f4RuleConfig(2)
const feature = (t: number): string => F4_BOARD.graph.getLandFeature(t)

/** 1本のトレースで起きた事象の名前（重複なし）。 */
export function f4CoverageOf(result: F4ReplayResult): string[] {
  const events = new Set<string>()
  result.steps.forEach(({ step, state, summary, events: engineEvents }, i) => {
    events.add(step.action)
    const prev = result.steps[i - 1]?.state
    for (const c of eventsOfKind(engineEvents, "MeleeCombatResolved")) {
      const crit = c.isCritical === true
      events.add(crit ? "会心あり" : "会心なし")
      const hill = c.hillBonus ?? 0
      const forest = c.forestReduction ?? 0
      const defense = c.defenseReduction ?? 0
      if (hill > 0) events.add("丘+1")
      if (forest > 0) events.add("森-1")
      if (defense > 0) events.add("防衛施設-1")
      const raw = CONFIG.attackPower + hill + (crit ? CONFIG.critBonusDamage : 0) - forest - defense
      if (defense > 0 && raw < 1 && c.attackerDamageDealt === 1) events.add("防衛施設で最低1")
      if (c.defenderDied && c.attackerEntered) events.add("撃破進入")
      if (c.attackerDied) events.add("反撃撃破")
    }
    if (eventsOfKind(engineEvents, "FacilityDestroyed").some((e) => e.facility === "Defense")) events.add("防衛施設の破壊")
    if (eventsOfKind(engineEvents, "UnitRecruited").length > 0) events.add("徴兵の出現")
    if (eventsOfKind(engineEvents, "RecruitMisfired").length > 0) events.add("徴兵の不発")
    if (eventsOfKind(engineEvents, "RuinsExplored").length > 0) events.add("遺跡の探索")
    if (eventsOfKind(engineEvents, "FirstArrivalIncomeGranted").length > 0) events.add("先着")
    if (eventsOfKind(engineEvents, "UnitAutoHealed").length > 0) events.add("自動回復")
    if (step.action === "EndPlayerTurn") {
      const stable = [...summary.stableConnected, ...summary.stableEnclave]
      if (summary.stableConnected.length > 0) events.add("接続の安定生産")
      if (summary.stableEnclave.length > 0) events.add("飛び地の安定生産")
      if (stable.some((t) => state.tiles[String(t)]?.economicFacility)) events.add("経済施設の生産")
      if (stable.some((t) => state.tiles[String(t)]?.scienceFacility)) events.add("科学施設の生産")
      if (summary.stableConnected.includes(F4_BOARD.capitals[summary.player as "A" | "B"])) events.add("首都の科学")
      if ([...summary.firstArrival, ...stable].some((t) => feature(t) === "Resource")) {
        events.add("資源の資金")
        events.add("資源の科学")
      }
      if (state.status === "Playing" && state.maxSlotsThisTurn > CONFIG.slotsPerTurn) events.add("行動枠の閾値増加")
    }
    if (prev?.status === "Playing" && state.status === "Finished") events.add(`決着:${state.victoryReason}`)
  })
  return [...events]
}
