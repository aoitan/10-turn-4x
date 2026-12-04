// 故意に M5c（F7）の遺跡の選択式報酬・選択フェーズの観測秘匿・イベントフィルタの規則を壊したエンジン（ミューテーション）。
// 照合が不一致を検出できることを確かめるためだけに使う。src/core は変えず、F7EngineAdapter の1か所（endPlayerTurn・chooseRuinsReward・
// stepUnit の結果、projectObservation の結果、projectEventsForPlayer の結果のどれか1つ）だけを壊す。
// - 選択フェーズの遷移を壊すもの: 操作の結果の状態（phase・pendingRuinsChoices・remainingSlots・資金）を書き換えるか、設定を1回だけ差し替えて
//   呼ぶ（evidence は f7Phase・pendingRuinsChoices・remainingSlots などの差分）。
// - 選択フェーズ中の拒否を壊すもの: 本来拒否する操作を通す・本来通す操作を拒否する（evidence は許可される操作の集合の食い違い）。
// - 観測を壊すもの: projectObservation の phase・pendingRuinsChoice を書き換える（evidence は observation の選択フェーズの部分の差分）。
// - イベントフィルタを壊すもの: projectEventsForPlayer の結果に伏せるべき提示を戻す・決着時に遺跡のイベントを伏せる。
import type { CommandResult, EngineState } from "../../../src/core/engine.ts"
import type { GameEvent } from "../../../src/core/events.ts"
import type { ObservationViewer, PlayerObservation } from "../../../src/core/observation.ts"
import type { PlayerId, TileId } from "../../../src/core/types.ts"
import { withTemporaryConfig } from "../f5-replay-runner.ts"
import { CORE_F7_ENGINE } from "../f7-replay-runner.ts"
import type { F7EngineAdapter } from "../f7-replay-runner.ts"

export interface F7EngineMutation {
  readonly id: string
  readonly label: string
  readonly engine: F7EngineAdapter
  /** 差分の経路（または不一致の理由）に現れなければならない文字列。 */
  readonly evidence: string
}

const E = CORE_F7_ENGINE
const CHOICE = "RuinsRewardChoice"
const foggyPlaying = (s: EngineState): boolean => s.config.fogEnabled && s.status === "Playing"
const isOpponent = (s: EngineState, v: ObservationViewer): boolean => v !== "God" && v !== s.activePlayer
const reject = (state: EngineState, detail: string): CommandResult => ({ ok: false, state, reason: "WrongPhase", detail, events: [] })

/** 受け付けた結果の状態だけを書き換える。 */
const mapAccepted = (r: CommandResult, f: (s: EngineState) => EngineState): CommandResult => (r.ok ? { ...r, state: f(r.state) } : r)

type ObsFn = (obs: PlayerObservation, state: EngineState, viewer: ObservationViewer) => PlayerObservation
const observationMutant = (fn: ObsFn): F7EngineAdapter => ({ ...E, projectObservation: (s, v) => fn(E.projectObservation(s, v), s, v) })

type EventFn = (kept: readonly GameEvent[], events: readonly GameEvent[], viewer: ObservationViewer, before: EngineState, after: EngineState) => readonly GameEvent[]
const eventMutant = (fn: EventFn): F7EngineAdapter => ({
  ...E,
  projectEventsForPlayer: (events, viewer, before, after) => fn(E.projectEventsForPlayer(events, viewer, before, after), events, viewer, before, after),
})

/** 手番の勢力の生存部隊が立つ、相手領の探索済みの遺跡（再領有の対象）。 */
function recapturedRuins(s: EngineState): TileId[] {
  const p = s.activePlayer
  const { graph } = s.board
  return Object.values(s.units)
    .filter((u) => u.owner === p && u.hp > 0 && graph.getTerrain(u.pos) === "Land" && graph.getLandFeature(u.pos) === "Ruins")
    .map((u) => u.pos)
    .filter((t) => s.tiles[t]?.ruinsExplored === true && s.tiles[t]?.owner !== p)
}

export const F7_ENGINE_MUTATIONS: readonly F7EngineMutation[] = [
  // ---- 観測の秘匿（M5c-03） ----
  {
    id: "leaksPhaseToOpponent",
    label: "霧ありの進行中、相手側の observation.phase に RuinsRewardChoice を露出してしまう",
    engine: observationMutant((obs, s, v) => (foggyPlaying(s) && isOpponent(s, v) && s.phase === CHOICE ? { ...obs, phase: CHOICE } : obs)),
    evidence: ".phase",
  },
  {
    id: "leaksPendingChoiceToOpponent",
    label: "霧ありの進行中、相手側の observation.pendingRuinsChoice を null にせず露出してしまう",
    engine: observationMutant((obs, s, v) =>
      foggyPlaying(s) && isOpponent(s, v) && s.pendingRuinsChoices.length > 0 ? { ...obs, pendingRuinsChoice: s.pendingRuinsChoices[0]! } : obs),
    evidence: "hasPendingChoice",
  },
  {
    id: "hidesChoiceFromActivePlayer",
    label: "手番側の observation.pendingRuinsChoice を null にしてしまう（自分の候補が見えない）",
    engine: observationMutant((obs, s, v) => (v === s.activePlayer && s.phase === CHOICE ? { ...obs, pendingRuinsChoice: null } : obs)),
    evidence: "hasPendingChoice",
  },
  {
    id: "activePhaseMaskedAsPlayerTurn",
    label: "手番側の observation.phase まで PlayerTurn に誤ってマスクしてしまう",
    engine: observationMutant((obs, s, v) => (v === s.activePlayer && s.phase === CHOICE ? { ...obs, phase: "PlayerTurn" } : obs)),
    evidence: ".phase",
  },
  {
    id: "noFogHidesPhase",
    label: "霧なし（fogEnabled = false）なのに相手側の phase・pendingRuinsChoice を秘匿してしまう",
    engine: observationMutant((obs, s, v) =>
      !s.config.fogEnabled && s.status === "Playing" && isOpponent(s, v) && s.phase === CHOICE ? { ...obs, phase: "PlayerTurn", pendingRuinsChoice: null } : obs),
    evidence: ".phase",
  },
  {
    id: "pendingTileShowsQueueTail",
    label: "手番側の観測にキューの先頭ではなく末尾の遺跡を載せてしまう",
    engine: observationMutant((obs, s, v) =>
      v === s.activePlayer && s.pendingRuinsChoices.length > 1 ? { ...obs, pendingRuinsChoice: s.pendingRuinsChoices.at(-1)! } : obs),
    evidence: "pendingTile",
  },
  // ---- 行動枠0（M5c-01） ----
  {
    id: "consumesSlotOnChoice",
    label: "chooseRuinsReward で remainingSlots を1消費してしまう",
    engine: {
      ...E,
      chooseRuinsReward: (s, i) => mapAccepted(E.chooseRuinsReward(s, i), (n) => (n.phase === CHOICE ? { ...n, remainingSlots: n.remainingSlots - 1 } : n)),
    },
    evidence: "remainingSlots",
  },
  {
    id: "rejectsZeroSlotChoice",
    label: "remainingSlots === 0 のとき報酬選択を拒否してしまう（選択フェーズから抜けられない）",
    engine: { ...E, chooseRuinsReward: (s, i) => (s.remainingSlots === 0 ? reject(s, "行動枠が足りない") : E.chooseRuinsReward(s, i)) },
    evidence: "ChooseRuinsReward 0",
  },
  // ---- 選択フェーズ中の他操作の拒否（M5c-01） ----
  {
    id: "allowsEndTurnInChoice",
    label: "RuinsRewardChoice 中に EndPlayerTurn を受け付けてしまう",
    engine: {
      ...E,
      endPlayerTurn: (s) => (s.phase === CHOICE ? E.endPlayerTurn({ ...s, phase: "PlayerTurn", pendingRuinsChoices: [] }) : E.endPlayerTurn(s)),
    },
    evidence: "EndPlayerTurn",
  },
  {
    id: "allowsStepMoveInChoice",
    label: "RuinsRewardChoice 中に StepMove を受け付けてしまう",
    engine: {
      ...E,
      stepUnit: (s, id, t) => (s.phase === CHOICE ? mapAccepted(E.stepUnit({ ...s, phase: "PlayerTurn" }, id, t), (n) => ({ ...n, phase: CHOICE })) : E.stepUnit(s, id, t)),
    },
    evidence: "StepMove",
  },
  // ---- 選択フェーズへの遷移とキュー（M5c-01・M5c-02） ----
  {
    id: "immediateRewardInsteadOfChoice",
    label: "ruinsChoiceEnabled = true でも選択フェーズに入らず、手番終了で即時に報酬を与えてしまう",
    engine: { ...E, endPlayerTurn: (s) => withTemporaryConfig(s, { ruinsChoiceEnabled: false }, (t) => E.endPlayerTurn(t)) },
    evidence: "f7Phase",
  },
  {
    id: "noChoiceConfigStillEntersPhase",
    label: "ruinsChoiceEnabled = false でも未探索の遺跡の初回領有で選択フェーズに入ってしまう",
    engine: {
      ...E,
      endPlayerTurn: (s) => (s.config.ruinsChoiceEnabled ? E.endPlayerTurn(s) : withTemporaryConfig(s, { ruinsChoiceEnabled: true }, (t) => E.endPlayerTurn(t))),
    },
    evidence: "f7Phase",
  },
  {
    id: "doubleRuinsReward",
    label: "同じ遺跡をキューに2回積んでしまう（二重提示・二重報酬）",
    engine: {
      ...E,
      endPlayerTurn: (s) => mapAccepted(E.endPlayerTurn(s), (n) => (n.phase === CHOICE ? { ...n, pendingRuinsChoices: [...n.pendingRuinsChoices, ...n.pendingRuinsChoices] } : n)),
    },
    evidence: "pendingRuinsChoices",
  },
  {
    id: "wrongMultiQueueOrder",
    label: "2遺跡のキューを部隊 ID の降順に積んでしまう",
    engine: {
      ...E,
      endPlayerTurn: (s) => mapAccepted(E.endPlayerTurn(s), (n) => (n.pendingRuinsChoices.length > 1 ? { ...n, pendingRuinsChoices: [...n.pendingRuinsChoices].reverse() } : n)),
    },
    evidence: "pendingRuinsChoices",
  },
  {
    id: "earlyTurnEndBeforeQueueEmpty",
    label: "キューが残るのに1件目の選択で ②〜⑧ と手番交代を走らせてしまう（残りの遺跡を捨てる）",
    engine: {
      ...E,
      chooseRuinsReward: (s, i) => (s.pendingRuinsChoices.length > 1 ? E.chooseRuinsReward({ ...s, pendingRuinsChoices: s.pendingRuinsChoices.slice(0, 1) }, i) : E.chooseRuinsReward(s, i)),
    },
    evidence: "f7Phase",
  },
  {
    id: "recaptureOffersRuinsAgain",
    label: "探索済み（ruinsExplored = true）の遺跡を奪い返したときにも、未探索として再提示してしまう",
    engine: {
      ...E,
      endPlayerTurn: (s) => {
        const again = s.config.ruinsChoiceEnabled ? recapturedRuins(s) : []
        if (again.length === 0) return E.endPlayerTurn(s)
        const tiles = { ...s.tiles }
        for (const t of again) tiles[t] = { ...tiles[t]!, ruinsExplored: false }
        return E.endPlayerTurn({ ...s, tiles })
      },
    },
    evidence: "f7Phase",
  },
  {
    id: "choiceIgnoresRewardTreasury",
    label: "報酬選択で候補の資金を加えない（探索済み化と探索数だけ進める）",
    engine: {
      ...E,
      chooseRuinsReward: (s, i) => {
        const option = s.pendingRuinsChoices[0]?.candidates[i]
        const p = s.activePlayer
        if (s.phase !== CHOICE || option === undefined) return E.chooseRuinsReward(s, i)
        const before = { ...s, treasury: { ...s.treasury, [p]: s.treasury[p] - (option.effects.treasury ?? 0) } }
        return E.chooseRuinsReward(before, i)
      },
    },
    evidence: "treasury",
  },
  // ---- イベントフィルタ（M5c-03） ----
  {
    id: "eventsLeakRuinsOffered",
    label: "霧ありの進行中、projectEventsForPlayer が相手の RuinsRewardOffered（候補・選択フェーズ）を残してしまう",
    engine: eventMutant((kept, events) => [...kept, ...events.filter((e) => e.kind === "RuinsRewardOffered" && !kept.includes(e))]),
    evidence: "RuinsRewardOffered",
  },
  {
    id: "finishHidesChoiceOrRuinsLog",
    label: "決着時（全公開）にも相手の遺跡のイベント（RuinsExplored・RuinsRewardOffered）を伏せたままにする",
    engine: eventMutant((kept, _events, viewer, _before, after) =>
      after.status === "Finished" && viewer !== "God"
        ? kept.filter((e) => !((e.kind === "RuinsExplored" || e.kind === "RuinsRewardOffered") && e.player !== (viewer as PlayerId)))
        : kept),
    evidence: "イベントフィルタ",
  },
]
