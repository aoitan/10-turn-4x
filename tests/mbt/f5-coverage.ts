// F5 の照合で実際に起きた主要事象の集計（空振りの防止）。再生に成功したステップの、モデルの状態・要約と、
// 同じステップでエンジンが出したイベント（状態・要約がモデルと完全一致したもの）から数える。
import { eventsOfKind } from "../../src/core/events.ts"
import { F5_BOARD, f5RuleConfig } from "./f5-model.ts"
import type { F5ReplayResult } from "./f5-replay-runner.ts"
import type { F5State } from "./f5-state-projection.ts"

const CONFIG = f5RuleConfig(3)
const { graph } = F5_BOARD
const isMountain = (t: number): boolean => graph.getTerrain(t) === "Mountain"
const isSea = (t: number): boolean => graph.hasTile(t) && graph.getTerrain(t) === "Sea"
/** 山越し: 距離2で、共通の隣接マスがすべて山。 */
const overMountainOnly = (a: number, b: number): boolean => {
  const mids = graph.neighbors(a).filter((m) => graph.isAdjacent(m, b))
  return graph.isDistanceTwo(a, b) && mids.length > 0 && mids.every(isMountain)
}
const isReady = (u: F5State["units"][string]): boolean => u.hp > 0 && !u.actedThisTurn && !u.hasMovedThisTurn && u.mp === CONFIG.moveLimit

/** 戦闘技術がないために、防衛施設の建設（首都以外の自国陸マスの歩く前の部隊・資金・行動枠）が拒否される状態か。 */
function defenseBlocked(s: F5State): boolean {
  const p = s.activePlayer
  if (s.status !== "Playing" || (s.techs[p] ?? []).includes("Combat") || s.remainingSlots < 1 || (s.treasury[p] ?? 0) < CONFIG.defenseFacilityCost) return false
  return Object.values(s.units).some((u) => {
    const tile = s.tiles[String(u.pos)]
    return u.owner === p && isReady(u) && graph.getTerrain(u.pos) === "Land" && u.pos !== F5_BOARD.capitals[p as "A" | "B"] &&
      tile?.owner === p && !tile.defenseFacility
  })
}

/** 戦闘技術がないために、長距離攻撃（歩く前の部隊の距離2に敵）が拒否される状態か。 */
function rangedBlocked(s: F5State): boolean {
  const p = s.activePlayer
  if (s.status !== "Playing" || (s.techs[p] ?? []).includes("Combat") || s.remainingSlots < 1) return false
  const enemies = Object.values(s.units).filter((u) => u.owner !== p && u.hp > 0)
  return Object.values(s.units).some((u) => u.owner === p && isReady(u) && enemies.some((e) => graph.isDistanceTwo(u.pos, e.pos)))
}

/** 空振りの防止で必ず起きていなければならない事象（tests/mbt/f5-conformance.test.ts の f5CoverageTest・f5PinnedCoverageTest）。 */
export const F5_REQUIRED_EVENTS = [
  "StepMove", "MeleeAttack", "RangedAttack", "BuildFacility", "Recruit", "UnlockTech", "AdditionalResearch", "EndPlayerTurn", "stayFinished",
  "会心あり", "会心なし",
  "Combat 解禁", "Combat 解禁で首都の自動防衛", "防衛施設の建設（戦闘技術あり）", "未解禁で防衛施設の建設を拒否", "未解禁で長距離攻撃を拒否",
  "山越しの長距離攻撃", "丘から長距離 +1", "防衛施設の長距離反撃", "致死の長距離反撃", "長距離の最低1保証", "長距離の撃破（進入なし）",
  "Navigation 解禁", "海への進入", "海の航路化",
  "Domestic 解禁", "内政で経済施設 +1", "内政で科学施設 +1",
  "技術伝播（2ターン後）", "Combat 伝播で首都の自動防衛",
  "追加研究の通常 +4", "追加研究のファンブル +2",
  "Medieval で即時 ScienceVictory", "技術 VP の計上",
  "決着:VpVictory", "決着:ScienceVictory",
] as const

/** 1本のトレースで起きた事象の名前（重複なし）。 */
export function f5CoverageOf(result: F5ReplayResult): string[] {
  const events = new Set<string>()
  result.steps.forEach(({ step, state, events: engineEvents }, i) => {
    events.add(step.action)
    const prev = result.steps[i - 1]?.state
    if (prev !== undefined && defenseBlocked(prev)) events.add("未解禁で防衛施設の建設を拒否")
    if (prev !== undefined && rangedBlocked(prev)) events.add("未解禁で長距離攻撃を拒否")
    for (const c of eventsOfKind(engineEvents, "MeleeCombatResolved")) events.add(c.isCritical === true ? "会心あり" : "会心なし")
    for (const r of eventsOfKind(engineEvents, "RangedCombatResolved")) {
      if (overMountainOnly(r.fromTile, r.targetTile)) events.add("山越しの長距離攻撃")
      if (r.hillBonus > 0) events.add("丘から長距離 +1")
      if (r.defenderCounterDamage > 0 && r.defenseReduction > 0) events.add("防衛施設の長距離反撃")
      if (r.attackerDied) events.add("致死の長距離反撃")
      if (CONFIG.rangedAttackPower + r.hillBonus - r.forestReduction - r.defenseReduction < 1 && r.attackerDamageDealt === 1) events.add("長距離の最低1保証")
      if (r.defenderDied && state.units[r.attackerId]?.pos === r.fromTile && prev?.tiles[String(r.targetTile)]?.traffic === state.tiles[String(r.targetTile)]?.traffic) {
        events.add("長距離の撃破（進入なし）")
      }
    }
    for (const u of eventsOfKind(engineEvents, "TechUnlocked")) {
      events.add(`${u.tech} 解禁`)
      if (u.tech === "Combat" && u.capitalDefenseGranted) events.add("Combat 解禁で首都の自動防衛")
      if (u.tech === "Medieval" && state.status === "Finished" && state.victoryReason === "ScienceVictory") events.add("Medieval で即時 ScienceVictory")
    }
    for (const b of eventsOfKind(engineEvents, "FacilityBuilt")) {
      if (b.facility === "Defense" && prev !== undefined && (prev.techs[b.player] ?? []).includes("Combat")) events.add("防衛施設の建設（戦闘技術あり）")
    }
    for (const m of eventsOfKind(engineEvents, "UnitStepped")) if (isSea(m.to)) events.add("海への進入")
    if (prev !== undefined && graph.tileIds.some((t) => isSea(t) && !prev.tiles[String(t)]?.hasRoad && state.tiles[String(t)]?.hasRoad)) events.add("海の航路化")
    for (const r of eventsOfKind(engineEvents, "AdditionalResearchCompleted")) {
      events.add(r.isFumble ? "追加研究のファンブル +2" : "追加研究の通常 +4")
    }
    for (const s of eventsOfKind(engineEvents, "TechSpread")) {
      if (state.turn >= s.firstUnlockedTurn + CONFIG.techSpreadDelayTurns) events.add("技術伝播（2ターン後）")
      if (s.tech === "Combat" && s.capitalDefenseGranted) events.add("Combat 伝播で首都の自動防衛")
    }
    if (step.action === "EndPlayerTurn" && prev !== undefined) {
      const p = prev.activePlayer
      if ((prev.techs[p] ?? []).includes("Domestic")) {
        for (const e of eventsOfKind(engineEvents, "StableProductionCollected")) {
          const stable = [...e.connectedTileIds, ...e.enclaveTileIds]
          if (stable.some((t) => prev.tiles[String(t)]?.economicFacility)) events.add("内政で経済施設 +1")
          if (stable.some((t) => prev.tiles[String(t)]?.scienceFacility)) events.add("内政で科学施設 +1")
        }
      }
    }
    if (prev?.status === "Playing" && state.status === "Finished") {
      events.add(`決着:${state.victoryReason}`)
      if (Object.values(state.vpBreakdown ?? {}).some((vp) => vp.techs > 0)) events.add("技術 VP の計上")
    }
  })
  return [...events]
}
