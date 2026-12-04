// F7 の照合で実際に起きた選択フェーズの事象の集計（空振りの防止）。再生に成功したステップの、モデルの状態（観測18項目・霧・両勢力の観測・
// 選択フェーズの2変数）と、同じステップでエンジンが出したイベント（状態・観測がモデルと完全一致したもの）から数える。
// 同じトレースの中の同じ事象は1回と数える（重複除外）。
import { eventsOfKind } from "../../src/core/events.ts"
import { PLAYER_IDS, otherPlayer } from "../../src/core/types.ts"
import type { PlayerId } from "../../src/core/types.ts"
import { F7_BOARD } from "./f7-model.ts"
import type { F7ReplayResult } from "./f7-replay-runner.ts"
import type { F7State } from "./f7-state-projection.ts"
import { diffF7 } from "./f7-state-projection.ts"

const { graph } = F7_BOARD
const TILES = graph.tileIds
const CHOICE = "F7RuinsRewardChoice"
const same = (a: unknown, b: unknown): boolean => diffF7(a, b).length === 0
const allOpen = (s: F7State): boolean =>
  PLAYER_IDS.every((p) => {
    const o = s.observation[p]
    return TILES.every((t) => o?.tiles[String(t)]?.visibility === "Visible") && PLAYER_IDS.every((q) => o?.economy[q]?.shown === true) &&
      same(o?.vp, s.vpBreakdown) && o?.phase === "F7GameOver"
  })

/** 空振りの防止で必ず起きていなければならない事象（tests/mbt/f7-conformance.test.ts の f7CoverageTest）。 */
export const F7_REQUIRED_EVENTS = [
  "StepMove", "MeleeAttack", "RangedAttack", "BuildFacility", "Recruit", "UnlockTech", "AdditionalResearch", "EndPlayerTurn",
  "ChooseRuinsReward", "stayFinished",
  "RuinsRewardOffered", "選択による RuinsExplored", "選択フェーズ中の他操作の拒否", "2遺跡の昇順連続選択", "キュー残ありの選択で手番継続",
  "行動枠0の選択", "相手側の phase・保留の秘匿", "イベントフィルタで相手の提示を伏せた", "探索済み遺跡の再領有（再提示なし）",
  "選択の完遂で手番交代", "選択の完遂での自動回復", "選択の後の決着と全公開", "技術・徴兵と選択フェーズの混在", "選択なしの即時探索", "霧なしで相手側にも phase を公開",
] as const
/** Witness を除いた固定セット（f7_mbt と補完トレース）でも起きていなければならない事象。補完モデルが霧なし・選択なしも含むので全項目。 */
export const F7_PINNED_REQUIRED_EVENTS = F7_REQUIRED_EVENTS

/** 1本のトレースで起きた事象の名前（重複なし）。 */
export function f7CoverageOf(result: F7ReplayResult): string[] {
  const events = new Set<string>()
  /** 手番（ターン・勢力）ごとに、解禁か徴兵をしたか。 */
  const econ = new Set<string>()
  result.steps.forEach(({ step, state, events: engineEvents, hiddenEvents, permissionsChecked }, i) => {
    events.add(step.action)
    const prev = result.steps[i - 1]?.state
    if (eventsOfKind(engineEvents, "RuinsRewardOffered").length > 0) events.add("RuinsRewardOffered")
    if (step.action === "ChooseRuinsReward" && eventsOfKind(engineEvents, "RuinsExplored").some((e) => e.rewardId !== undefined)) {
      events.add("選択による RuinsExplored")
    }
    if (state.status === "Playing" && state.f7Phase === CHOICE) {
      const opp = state.observation[otherPlayer(state.activePlayer as PlayerId)]
      if (result.fogEnabled && opp?.phase === "F7PlayerTurn" && !opp.hasPendingChoice && opp.pendingTile === -1) events.add("相手側の phase・保留の秘匿")
      if (!result.fogEnabled && opp?.phase === CHOICE && opp.hasPendingChoice) events.add("霧なしで相手側にも phase を公開")
    }
    if (prev === undefined) return
    const actor = prev.activePlayer as PlayerId
    const key = `${prev.turn}:${actor}`
    if ((step.action === "UnlockTech" || step.action === "Recruit") && prev.status === "Playing") econ.add(key)
    if (prev.f7Phase === CHOICE && permissionsChecked) events.add("選択フェーズ中の他操作の拒否")
    if (step.action === "EndPlayerTurn" && state.f7Phase === CHOICE) {
      if (result.fogEnabled && (hiddenEvents[otherPlayer(actor)] ?? 0) > 0) events.add("イベントフィルタで相手の提示を伏せた")
      if (econ.has(key)) events.add("技術・徴兵と選択フェーズの混在")
    }
    if (step.action === "ChooseRuinsReward") {
      if (prev.remainingSlots === 0) events.add("行動枠0の選択")
      if (state.f7Phase === CHOICE) {
        if (state.activePlayer === prev.activePlayer && state.remainingSlots === prev.remainingSlots) events.add("キュー残ありの選択で手番継続")
        const first = prev.pendingRuinsChoices[0]
        const second = state.pendingRuinsChoices[0]
        const next = result.steps[i + 1]
        if (prev.pendingRuinsChoices.length === 2 && first !== undefined && second !== undefined && first.unitId < second.unitId &&
          next?.step.action === "ChooseRuinsReward" && next.state.f7Phase !== CHOICE) {
          events.add("2遺跡の昇順連続選択")
        }
      } else {
        if (state.status === "Playing" && state.activePlayer !== prev.activePlayer) events.add("選択の完遂で手番交代")
        if (eventsOfKind(engineEvents, "UnitAutoHealed").length > 0) events.add("選択の完遂での自動回復")
        if (state.status === "Finished" && allOpen(state)) events.add("選択の後の決着と全公開")
      }
    }
    if (step.action === "EndPlayerTurn") {
      const recaptured = eventsOfKind(engineEvents, "TilesCapturedAtTurnEnd").some((e) =>
        graph.getLandFeature(e.tileId) === "Ruins" && prev.tiles[String(e.tileId)]?.ruinsExplored === true)
      if (recaptured && eventsOfKind(engineEvents, "RuinsRewardOffered").length === 0 && state.f7Phase !== CHOICE) {
        events.add("探索済み遺跡の再領有（再提示なし）")
      }
      if (!result.choiceEnabled && eventsOfKind(engineEvents, "RuinsExplored").length > 0 && state.f7Phase !== CHOICE) events.add("選択なしの即時探索")
    }
  })
  return [...events]
}
