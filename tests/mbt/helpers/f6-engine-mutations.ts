// 故意に M5a（F6）の霧・観測射影の規則を壊したエンジン（ミューテーション）。照合が不一致を検出できることを確かめるためだけに使う。
// src/core は変えず、F6EngineAdapter の1か所（霧の記憶 EngineState.fog の同期・初期の霧・projectObservation の結果・
// 設定の fogEnabled・projectEventsForPlayer の結果）だけを壊す。
// - 視界の規則を壊すもの: 壊した視界で state.fog を同期し直し、観測射影も同じ壊れた視界で作る（実装では1つの関数が両方に効くため）。
// - 霧の同期・初期の霧を壊すもの: 操作の結果の state.fog を、壊した規則で同期し直したものに置き換える（evidence は explored・snapshots の差分）。
// - 観測射影を壊すもの: projectObservation の結果を書き換える（evidence は observation の差分か、射影エラー・拡張検査の理由）。
// - イベントフィルタを壊すもの: projectEventsForPlayer の結果に伏せるべきイベントを戻す（evidence は「イベントフィルタ」）。
import type { CommandResult, EngineState } from "../../../src/core/engine.ts"
import type { GameEvent } from "../../../src/core/events.ts"
import { isEventObservableBy, isFogMaskedView, projectEventBatchForViewer, projectObservation, renumberVisibleSeq, snapshotOfTile } from "../../../src/core/observation.ts"
import type { FogPlayerMemory, FogState, ObservationViewer, ObservedTile, ObservedUnit, PlayerObservation, TileSnapshot } from "../../../src/core/observation.ts"
import { createRuleConfig } from "../../../src/core/ruleset.ts"
import { PLAYER_IDS, otherPlayer } from "../../../src/core/types.ts"
import type { PlayerId, TileId, UnitId } from "../../../src/core/types.ts"
import { computeVpBreakdown } from "../../../src/core/victory.ts"
import { CORE_F6_ENGINE } from "../f6-replay-runner.ts"
import type { F6EngineAdapter } from "../f6-replay-runner.ts"

export interface F6EngineMutation {
  readonly id: string
  readonly label: string
  readonly engine: F6EngineAdapter
  /** 差分の経路（または不一致の理由）に現れなければならない文字列。 */
  readonly evidence: string
}

const E = CORE_F6_ENGINE

// ---- 霧の記憶（state.fog）を壊す ----

/** 壊した視界の規則（formal visibleFromMaps の ①〜③ のどれかを変える）。 */
interface VisRule {
  /** 移動済みの部隊も今のマスの周囲1マスを開ける（M5a-03 違反、formal FOG_BUG = PassRevealsNeighbors）。 */
  readonly passReveals?: boolean
  /** 移動済みの部隊の通過マス visitedThisTurn を視界に入れない。 */
  readonly noVisited?: boolean
  /** 自軍の陸マスの隣接1マスを視界に入れない。 */
  readonly noLandNeighbors?: boolean
  /** 未移動の部隊の隣接1マスを視界に入れない。 */
  readonly noUnitNeighbors?: boolean
}
/** 壊した同期の規則（formal fogSync）。 */
interface SyncRule {
  /** 視界外の探索済みマスのスナップショットも真の値で上書きする（formal FOG_BUG = LeaksSnapshot）。 */
  readonly leakSnapshot?: boolean
  /** 視界に入ったマスでも、記憶のあるスナップショットを更新しない。 */
  readonly noRefresh?: boolean
  /** 探索済みを「今の視界と両首都」に作り直す（視界外の探索済みが消える）。 */
  readonly shrink?: boolean
}

const neighborhood = (state: EngineState, ts: Iterable<TileId>): Set<TileId> => {
  const out = new Set<TileId>()
  for (const t of ts) {
    out.add(t)
    for (const n of state.board.graph.neighbors(t)) out.add(n)
  }
  return out
}

function visibleWith(state: EngineState, p: PlayerId, rule: VisRule): Set<TileId> {
  const { graph } = state.board
  if (state.status === "Finished" || !state.config.fogEnabled) return new Set(graph.tileIds)
  const lands = graph.tileIds.filter((t) => graph.getTerrain(t) === "Land" && state.tiles[t]?.owner === p)
  const out = rule.noLandNeighbors ? new Set(lands) : neighborhood(state, lands)
  for (const u of Object.values(state.units)) {
    if (u.owner !== p || u.hp <= 0) continue
    if (u.hasMovedThisTurn && !rule.passReveals) {
      if (!rule.noVisited) for (const t of u.visitedThisTurn) out.add(t)
    } else {
      for (const t of rule.noUnitNeighbors ? [u.pos] : neighborhood(state, [u.pos])) out.add(t)
    }
  }
  return out
}

function memoryOf(explored: Iterable<TileId>, snapshotOf: (t: TileId) => TileSnapshot): FogPlayerMemory {
  const exploredTiles = [...new Set(explored)].sort((a, b) => a - b)
  return { exploredTiles, snapshots: Object.fromEntries(exploredTiles.map((t) => [t, snapshotOf(t)])) }
}

function syncWith(prev: FogState | null, state: EngineState, rule: VisRule, sync: SyncRule, keep?: PlayerId): FogState {
  const capitals = PLAYER_IDS.map((p) => state.board.capitals[p])
  const fog = {} as Record<PlayerId, FogPlayerMemory>
  for (const p of PLAYER_IDS) {
    const before = prev?.[p]
    if (keep === p && before !== undefined) {
      fog[p] = before
      continue
    }
    const vis = visibleWith(state, p, rule)
    const base = before === undefined || sync.shrink ? capitals : before.exploredTiles
    fog[p] = memoryOf([...base, ...vis], (t) => {
      const kept = before?.snapshots[t]
      if (sync.leakSnapshot || kept === undefined) return snapshotOfTile(state.tiles[t])
      if (sync.noRefresh) return kept
      return vis.has(t) ? snapshotOfTile(state.tiles[t]) : kept
    })
  }
  return fog
}

type Command = "stepUnit" | "attackUnit" | "rangedAttackUnit" | "buildFacility" | "recruitUnit" | "unlockTech" | "additionalResearch" | "endPlayerTurn"
const COMMANDS: readonly Command[] = [
  "stepUnit", "attackUnit", "rangedAttackUnit", "buildFacility", "recruitUnit", "unlockTech", "additionalResearch", "endPlayerTurn",
]

/** 操作の結果の霧を fogOf(遷移前の霧, 遷移後の状態, 操作) に置き換える。初期の霧は initOf（省略時は fogOf(null, ...)）。 */
function fogMutant(
  fogOf: (prev: FogState | null, after: EngineState, command: Command | "init", before: EngineState | null) => FogState,
): F6EngineAdapter {
  const wrap = (command: Command) =>
    (state: EngineState, ...args: unknown[]): CommandResult => {
      const r = (E[command] as (s: EngineState, ...a: unknown[]) => CommandResult)(state, ...args)
      return r.ok ? { ...r, state: { ...r.state, fog: fogOf(state.fog, r.state, command, state) } } : r
    }
  const out: Record<string, unknown> = {
    ...E,
    createInitialState: (config: Parameters<F6EngineAdapter["createInitialState"]>[0]) => {
      const s = E.createInitialState(config)
      return { ...s, fog: fogOf(null, s, "init", null) }
    },
  }
  for (const command of COMMANDS) out[command] = wrap(command)
  return out as unknown as F6EngineAdapter
}
const fogRule = (rule: VisRule, sync: SyncRule = {}): F6EngineAdapter => fogMutant((prev, after) => syncWith(prev, after, rule, sync))

/**
 * 視界の規則（src/core の computeVisibleTiles に当たる1か所）を壊す: 実装では同じ関数が霧の同期と観測射影の両方に効くので、
 * 壊した視界で霧を同期し、観測射影の Visible・1歩外の部隊・視界の配列も壊した視界から作る（Explored のマスは壊れた霧の記憶）。
 */
function visibilityRule(rule: VisRule): F6EngineAdapter {
  const base = fogRule(rule)
  return {
    ...base,
    projectObservation: (state: EngineState, viewer: ObservationViewer) => {
      const obs = projectObservation(state, viewer)
      if (viewer === "God" || !foggyPlaying(state)) return obs
      const vis = visibleWith(state, viewer, rule)
      const sight = neighborhood(state, vis)
      const memory = state.fog[viewer]
      const tiles: Record<TileId, ObservedTile> = {}
      for (const t of state.board.graph.tileIds) {
        const kept = memory.snapshots[t]
        tiles[t] = vis.has(t) ? visibleTile(state, t)
          : kept !== undefined ? { ...visibleTile(state, t), visibility: "Explored", snapshot: kept }
          : { id: t, visibility: "Unexplored", terrain: null, feature: null, capitalOf: null, snapshot: null }
      }
      const units: Record<UnitId, ObservedUnit> = {}
      for (const u of Object.values(state.units)) if (u.hp > 0 && (u.owner === viewer || sight.has(u.pos))) units[u.id] = observedUnit(state, u.id, viewer, vis)
      const asc = (ts: Iterable<TileId>): TileId[] => [...ts].sort((a, b) => a - b)
      return { ...obs, tiles, units, visibleTiles: asc(vis), unitSightTiles: asc(sight) }
    },
  }
}

// ---- 観測射影（projectObservation）を壊す ----

type ObsEdit = (obs: PlayerObservation, state: EngineState, p: PlayerId) => PlayerObservation

/** 勢力の観測（God 以外）だけを書き換える。 */
const observationMutant = (edit: ObsEdit): F6EngineAdapter => ({
  ...E,
  projectObservation: (state: EngineState, viewer: ObservationViewer) => {
    const obs = projectObservation(state, viewer)
    return viewer === "God" ? obs : edit(obs, state, viewer)
  },
})
const foggyPlaying = (state: EngineState): boolean => state.config.fogEnabled && state.status === "Playing"
const capitalOf = (state: EngineState, t: TileId): PlayerId | null => PLAYER_IDS.find((p) => state.board.capitals[p] === t) ?? null
const visibleTile = (state: EngineState, t: TileId): ObservedTile => ({
  id: t, visibility: "Visible", terrain: state.tiles[t].terrain, feature: state.tiles[t].feature, capitalOf: capitalOf(state, t),
  snapshot: snapshotOfTile(state.tiles[t]),
})
/**
 * 部隊を観測の形にする。徴兵直後フラグは src/core と同じ規則で、霧ありの進行中に視界（visible）外の敵部隊なら null（M5a-T04-fix1 S01）。
 * visible を省略したときは、その時点の正しい観測射影の visibleTiles を使う。
 */
const observedUnit = (state: EngineState, id: UnitId, viewer?: PlayerId, visible?: ReadonlySet<TileId>): ObservedUnit => {
  const u = state.units[id]
  const vis = visible ?? (viewer === undefined ? undefined : new Set(projectObservation(state, viewer).visibleTiles))
  const hidden = viewer !== undefined && vis !== undefined && foggyPlaying(state) && u.owner !== viewer && !vis.has(u.pos)
  return { id, owner: u.owner, pos: u.pos, hp: u.hp, newlyRecruited: hidden ? null : u.newlyRecruited }
}
/** 相手の経済の秘匿の値の1項目だけに真の値を入れる。 */
const leakEconomyField = (field: "treasury" | "science" | "connectedTiles"): ObsEdit => (obs, state, p) => {
  const q = otherPlayer(p)
  if (obs.economy[q].shown) return obs
  const value = field === "connectedTiles" ? [...state.connectedTiles[q]] : state[field][q]
  return { ...obs, economy: { ...obs.economy, [q]: { ...obs.economy[q], [field]: value } } } as PlayerObservation
}
const hideEconomy = (obs: PlayerObservation, p: PlayerId): PlayerObservation => ({
  ...obs,
  economy: {
    ...obs.economy,
    [otherPlayer(p)]: { shown: false, treasury: null, science: null, connectedTiles: [], exploredRuinsCount: null },
  },
})

// ---- イベントフィルタ（projectEventsForPlayer）を壊す ----

const eventMutant = (leakKinds: readonly string[]): F6EngineAdapter => ({
  ...E,
  projectEventsForPlayer: (events, viewer, before, after) => {
    // 正しい閲覧者向けイベントは projectEventBatchForViewer の可視イベント列（コンパクト）にあり、isEventObservableBy が true の
    // 要素へ先頭から順に対応する（seq は可視イベントだけの連番に付け直されるので seq では対応づけない。M14-A1-M1）。
    // 伏せるべき種別の元イベントを同じ位置へ戻し、霧ありの進行中は実装と同じく可視イベントだけから 0 始まりの seq を付け直す
    // （seq の形では見分けられず、内容の漏れだけで検出されること）。
    const shown = projectEventBatchForViewer(events, viewer, before, after)
    let k = 0
    const leaked = events.flatMap((e) =>
      isEventObservableBy(e, viewer, before, after) ? [shown[k++]] : leakKinds.includes(e.kind) ? [e] : [])
    return isFogMaskedView(viewer, before, after) ? renumberVisibleSeq(leaked) : leaked
  },
})

/**
 * 可視イベントの選別・内容は正しいまま、霧ありの進行中も生の seq（伏せたイベントの件数で段差ができる）を残すフィルタ（M14-A1-M1）。
 */
const rawSeqEventMutant: F6EngineAdapter = {
  ...E,
  projectEventsForPlayer: (events, viewer, before, after) => {
    const shown = projectEventBatchForViewer(events, viewer, before, after)
    let k = 0
    return events.flatMap((e) =>
      isEventObservableBy(e, viewer, before, after) ? [Object.freeze({ ...shown[k++], seq: e.seq }) as GameEvent] : [])
  },
}

export const F6_ENGINE_MUTATIONS: readonly F6EngineMutation[] = [
  // ---- 視界の規則（M5a-03）: 霧の記憶 state.fog ----
  {
    id: "passRevealsNeighbors",
    label: "移動済みの部隊（hasMovedThisTurn）も今のマスの周囲1マスまで visible に開いてしまう（通過周囲公開の漏れ）",
    engine: visibilityRule({ passReveals: true }),
    evidence: "explored",
  },
  {
    id: "passVisitedMissing",
    label: "移動済みの部隊の通過マス（visitedThisTurn）を visible に含め忘れる",
    engine: visibilityRule({ noVisited: true }),
    evidence: "explored",
  },
  {
    id: "ownLandNeighborsMissing",
    label: "自軍の領有する陸マスの隣接1マスを visible に含め忘れる",
    engine: visibilityRule({ noLandNeighbors: true }),
    evidence: "visibility",
  },
  {
    id: "unmovedNeighborsMissing",
    label: "未移動の部隊の隣接1マスを visible に含め忘れる（この盤面では海上で未移動の部隊だけが自領の周囲の外を開く。seaStep で検出）",
    engine: visibilityRule({ noUnitNeighbors: true }),
    evidence: "observation.A.tiles.11.visibility",
  },
  {
    id: "endTurnNoReveal",
    label: "手番終了で滞在マスの周囲1マスが開かない（手番終了の後に手番の勢力の霧を同期しない）",
    engine: fogMutant((prev, after, command, before) =>
      syncWith(prev, after, {}, {}, command === "endPlayerTurn" && after.status === "Playing" && before !== null ? before.activePlayer : undefined)),
    evidence: "explored",
  },
  {
    id: "noSyncAfterMove",
    label: "移動の後に syncFogState を呼ばず、新しい視界が fog.exploredTiles・fog.snapshots に反映されない",
    engine: fogMutant((prev, after, command) => (command === "stepUnit" && prev !== null ? prev : syncWith(prev, after, {}, {}))),
    evidence: "snapshots",
  },
  // ---- 初期探索（M5a-04） ----
  {
    id: "initialMissingEnemyCapital",
    label: "初期の探索済みに相手の首都を含め忘れる（M5a-04 違反）",
    engine: fogMutant((prev, after) => {
      const fog = syncWith(prev, after, {}, {})
      if (prev !== null) return fog
      const out = {} as Record<PlayerId, FogPlayerMemory>
      for (const p of PLAYER_IDS) {
        const cap = after.board.capitals[otherPlayer(p)]
        const vis = visibleWith(after, p, {})
        out[p] = vis.has(cap) ? fog[p] : memoryOf(fog[p].exploredTiles.filter((t) => t !== cap), (t) => fog[p].snapshots[t] as TileSnapshot)
      }
      return out
    }),
    evidence: "explored",
  },
  {
    id: "initialEnemyCapitalVisible",
    label: "相手の首都を visible として扱い、そこから1歩外の敵部隊（B0・B1）を観測に漏らす（M5a-04 違反）",
    engine: observationMutant((obs, state, p) => {
      if (!foggyPlaying(state)) return obs
      const cap = state.board.capitals[otherPlayer(p)]
      const ring = neighborhood(state, [cap])
      const units = { ...obs.units }
      for (const u of Object.values(state.units)) if (u.owner !== p && u.hp > 0 && ring.has(u.pos)) units[u.id] = observedUnit(state, u.id, p, new Set([...obs.visibleTiles, cap]))
      return { ...obs, tiles: { ...obs.tiles, [cap]: visibleTile(state, cap) }, units }
    }),
    evidence: "observation.A.units.B0",
  },
  // ---- 再暗転とスナップショット（D-10・M5a-03） ----
  {
    id: "redarkSnapshotLeaks",
    label: "再暗転（Explored かつ視界外）マスのスナップショットが、視界外の変化（収穫・占領）で即時に上書きされる（情報漏洩）",
    engine: fogRule({}, { leakSnapshot: true }),
    evidence: "snapshots",
  },
  {
    id: "revisitSnapshotNotRefreshed",
    label: "再び Visible になってもスナップショットが古いまま更新されない",
    engine: fogRule({}, { noRefresh: true }),
    evidence: "snapshots",
  },
  {
    id: "exploredShrinks",
    label: "探索済み exploredTiles から視界外のマスを削除してしまう（探索の単調性違反）",
    engine: fogRule({}, { shrink: true }),
    evidence: "explored",
  },
  {
    id: "exploredShowsTruth",
    label: "観測射影で Explored のマスに記憶ではなく真の値を返す（再暗転マスの変化の漏洩）",
    engine: observationMutant((obs, state) => {
      if (!foggyPlaying(state)) return obs
      const tiles = { ...obs.tiles }
      for (const [k, t] of Object.entries(obs.tiles)) if (t.visibility === "Explored") tiles[Number(k)] = { ...t, snapshot: snapshotOfTile(state.tiles[Number(k)]) }
      return { ...obs, tiles }
    }),
    evidence: ".tile.",
  },
  {
    id: "unexploredLeaksTerrain",
    label: "Unexplored のマスの観測で terrain・feature を null 以外に漏らす",
    engine: observationMutant((obs, state) => {
      const tiles = { ...obs.tiles }
      for (const [k, t] of Object.entries(obs.tiles)) {
        if (t.visibility === "Unexplored") tiles[Number(k)] = { ...t, terrain: state.tiles[Number(k)].terrain, feature: state.tiles[Number(k)].feature }
      }
      return { ...obs, tiles }
    }),
    evidence: "Unexplored なのに terrain",
  },
  // ---- 1歩外の部隊視認（M5a-03・P6-05） ----
  {
    id: "hideOneStepRingEnemy",
    label: "1歩外（unitSightTiles のうち visibleTiles の外、未探索マスを含む）の生存敵部隊を隠してしまう",
    engine: observationMutant((obs, _state, p) => ({
      ...obs,
      units: Object.fromEntries(Object.entries(obs.units).filter(([, u]) => u.owner === p || obs.visibleTiles.includes(u.pos))),
    })),
    evidence: ".units.",
  },
  {
    id: "leakFarEnemy",
    label: "unitSightTiles より遠い（2歩以上外の未視認）敵部隊を観測 units に漏らしてしまう",
    engine: observationMutant((obs, state, p) => {
      if (!foggyPlaying(state)) return obs
      const units = { ...obs.units }
      for (const u of Object.values(state.units)) if (u.owner !== p && u.hp > 0) units[u.id] = observedUnit(state, u.id, p)
      return { ...obs, units }
    }),
    evidence: "observation.A.units.B",
  },
  {
    id: "keepDeadEnemy",
    label: "消滅済みの敵部隊（hp === 0）を観測 units に残してしまう",
    engine: observationMutant((obs, state, p) => {
      const units = { ...obs.units }
      for (const u of Object.values(state.units)) if (u.owner !== p && u.hp <= 0) units[u.id] = observedUnit(state, u.id, p)
      return { ...obs, units }
    }),
    evidence: ".seen",
  },
  // ---- 経済・VP の秘匿（M5a-05・P6-06） ----
  {
    id: "leakTreasury",
    label: "進行中に相手勢力の treasury を秘匿せず公開してしまう",
    engine: observationMutant(leakEconomyField("treasury")),
    evidence: "treasury",
  },
  {
    id: "leakScience",
    label: "進行中に相手勢力の science を秘匿せず公開してしまう",
    engine: observationMutant(leakEconomyField("science")),
    evidence: "science",
  },
  {
    id: "leakConnectedTiles",
    label: "進行中に相手勢力の connectedTiles を秘匿せず公開してしまう",
    engine: observationMutant(leakEconomyField("connectedTiles")),
    evidence: "connectedTiles",
  },
  {
    id: "leakVpWhilePlaying",
    label: "進行中に vpBreakdown（その時点の VP 内訳）を秘匿せず公開してしまう",
    engine: observationMutant((obs, state) => {
      if (!foggyPlaying(state)) return obs
      const vp = computeVpBreakdown(state.tiles, state.connectedTiles, state.treasury, state.defeatedEnemyCount, state.config, {
        science: state.science, exploredRuinsCount: state.exploredRuinsCount, techs: state.techs,
      })
      return { ...obs, vpBreakdown: vp }
    }),
    evidence: ".vp",
  },
  {
    id: "enemySlotsShown",
    label: "霧ありの進行中に相手手番の remainingSlots・maxSlotsThisTurn を公開してしまう（手番開始の資金帯の漏洩）",
    engine: observationMutant((obs, state) => ({ ...obs, remainingSlots: state.remainingSlots, maxSlotsThisTurn: state.maxSlotsThisTurn })),
    evidence: "remainingSlots",
  },
  // ---- 決着時の全公開（M5a-05・P6-08） ----
  {
    id: "finishKeepsFog",
    label: "決着（ScienceVictory・CapitalFall・VpVictory）後も全マスを Visible にしない",
    engine: observationMutant((obs, state, p) =>
      state.status === "Finished" && state.config.fogEnabled ? { ...obs, tiles: projectObservation({ ...state, status: "Playing" }, p).tiles } : obs),
    evidence: "visibility",
  },
  {
    id: "finishHidesEconomy",
    label: "決着後も相手の経済と vpBreakdown を秘匿したままにする",
    engine: observationMutant((obs, state, p) =>
      state.status === "Finished" && state.config.fogEnabled ? { ...hideEconomy(obs, p), vpBreakdown: null } : obs),
    evidence: "economy",
  },
  // ---- 霧なしの境界（M5a-06） ----
  {
    id: "noFogHidesEconomy",
    label: "fogEnabled = false なのに相手の経済を隠す",
    engine: observationMutant((obs, state, p) => (!state.config.fogEnabled && state.status === "Playing" ? hideEconomy(obs, p) : obs)),
    evidence: "economy",
  },
  {
    id: "fogEnabledIgnored",
    label: "設定の fogEnabled = false を無視して霧ありで始める（一部のマスが Unexplored・Explored のまま）",
    engine: { ...E, createInitialState: (config) => E.createInitialState(createRuleConfig({ ...config, fogEnabled: true })) },
    evidence: "explored",
  },
  // ---- イベントフィルタ（M5a-05） ----
  {
    id: "eventsLeakEnemyMove",
    label: "projectEventsForPlayer が視界外の相手の移動（UnitStepped の移動先・通行量）を残してしまう",
    engine: eventMutant(["UnitStepped"]),
    evidence: "イベントフィルタ",
  },
  {
    id: "eventsLeakEconomy",
    label: "projectEventsForPlayer が相手の解禁・追加研究（科学・資金の数値）を残してしまう",
    engine: eventMutant(["TechUnlocked", "AdditionalResearchCompleted"]),
    evidence: "イベントフィルタ",
  },
  {
    id: "eventsKeepRawSeq",
    label: "霧ありの進行中、projectEventsForPlayer が可視イベントに生の seq を残し、伏せたイベントの件数を seq の段差で漏らす（M14-A1-M1）",
    engine: rawSeqEventMutant,
    evidence: "公開 seq",
  },
]
