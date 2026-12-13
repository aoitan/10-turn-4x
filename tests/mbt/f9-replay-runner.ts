// M14-WP2 F9: ITF トレースを TypeScript の効果エンジンで1ステップずつ再生し、モデルの状態と完全一致するかを調べる。
// 系統ごとのアダプター（CORE_F9）は src/core の実装をそのまま呼ぶ。意図的変異（F9_TS_MUTANTS）はアダプターだけを差し替え、
// 実装ファイルは一切書き換えない（scripts/m14-f9-mutations.mjs と tests/mbt/f9-conformance.test.ts が共有する）。
import {
  applyCommand,
  applyRuinsRewardOption,
  chooseRuinsReward,
  createInitialStateFromIsland,
  drawRuinsCandidates,
  endPlayerTurn,
  projectObservation,
  resolveEconomicVictoryTreasuryFor,
} from "../../src/core/engine.ts"
import type { CommandResult, EngineState } from "../../src/core/engine.ts"
import type { GameEvent } from "../../src/core/events.ts"
import { connectedEmpireSources, factionSources } from "../../src/core/effect-sources.ts"
import {
  clampHp,
  resolveAutoHealBreakdown,
  resolveCombatDamageBreakdown,
  resolveNumericWithLayers,
  resolveRecruitCostBreakdown,
  resolveRoadThreshold,
  resolveStableYieldBreakdown,
  resolveVictoryThresholdBreakdown,
} from "../../src/core/effects.ts"
import type { EffectSource, EffectSpec, FactionEmblem, LayeredResolution, ModifierInput, OverrideInput } from "../../src/core/effects.ts"
import { projectPublicRuleset } from "../../src/core/extension-types.ts"
import { predictObservedMeleeCombat } from "../../src/core/observation.ts"
import { freezeState } from "../../src/core/resolver.ts"
import { nextRngUint32 } from "../../src/core/rng.ts"
import { ruinsOptionFromDefinition } from "../../src/core/ruins.ts"
import { getTechCost } from "../../src/core/ruleset.ts"
import type { TurnUnit } from "../../src/core/types.ts"
import { makeIslandManifest, makeIslandRuleset, makeIslandScenario } from "../unit/helpers/m14-island-fixtures.ts"
import {
  F9_COMPOSE_INSTANCES,
  F9_EMBLEM_INITIAL_HP,
  F9_EMBLEM_POOL,
  F9_EMBLEM_RNG_SEED,
  F9_FALLBACK,
  F9_FOG,
  F9_INSTANCE_LANE,
  F9_MANIFEST,
  F9_MAX_HP,
  F9_NONE,
} from "./f9-model.ts"
import type { F9ComposeInstance, F9Lane } from "./f9-model.ts"
import {
  decodeCiv,
  decodeCompose,
  decodeEmblem,
  decodeFog,
  decodeTurnend,
  diffValues,
  observedOf,
  projectResolution,
  projectTurnendEvents,
  projectTurnendState,
} from "./f9-state-projection.ts"
import type {
  F9CivState,
  F9ComposeState,
  F9Difference,
  F9EmblemState,
  F9Ev,
  F9FogState,
  F9Pred,
  F9TileRes,
  F9Trace,
  F9TurnendObserved,
  F9TurnendState,
} from "./f9-state-projection.ts"

// ===== ① 効果合成 =====

/** 発生元の並び（canonical: 表の順。reversed: 発生元も効果も逆順。rotated: 1つずらす）。effectIndex は key 添字で固定。 */
export type F9SourceOrder = "canonical" | "reversed" | "rotated"

function effectFor(inst: F9ComposeInstance, key: string, v: number): EffectSpec {
  switch (inst.category) {
    case "combat":
      return { kind: "CombatAtkMod", delta: v, appliesTo: "all_first", condition: "always", scope: "faction", stackKey: key }
    case "cost":
      return { kind: "ConnectedCostDiscount", target: "recruit", discount: 0 - v, stackKey: key }
    case "threshold":
      return { kind: "VictoryThresholdMod", target: "econTreasury", delta: v, stackKey: key }
    case "yield":
      return { kind: "YieldMod", currency: "treasury", connected: v, enclave: 0, scope: "tile", stackKey: key }
    case "heal":
      return { kind: "AutoHealMod", delta: v, scope: "connectedEmpire", stackKey: key }
    case "road":
      return { kind: "RoadThresholdOverride", threshold: v, stackKey: key }
  }
}

/** モデルの slot 表（mods / ovrs）から、タイル t の発生元（EffectSource[]）を組み立てる。 */
export function sourcesFor(inst: F9ComposeInstance, m: F9ComposeState, tile: number, order: F9SourceOrder): EffectSource[] {
  const K = inst.keys.length
  const values = inst.category === "road" ? m.ovrs : m.mods
  const out: EffectSource[] = []
  inst.origins.forEach((origin, oi) => {
    if (origin.tile !== tile) return
    const keys = inst.keys.map((key, k) => ({ key, k, v: values[oi * K + k]! })).filter((x) => x.v !== F9_NONE)
    if (keys.length === 0) return
    const ordered = order === "reversed" ? [...keys].reverse() : keys
    out.push({
      sourceKind: origin.sourceKind,
      sourceId: origin.sourceId,
      labelKey: `label.${origin.sourceId}`,
      effects: ordered.map((x) => effectFor(inst, x.key, x.v)),
      effectIndices: ordered.map((x) => x.k),
    })
  })
  if (order === "reversed") return out.reverse()
  if (order === "rotated" && out.length > 1) return [...out.slice(1), out[0]!]
  return out
}

export interface F9ComposeAdapter {
  /** タイル t の解決（L1〜L4）。 */
  readonly resolve: (inst: F9ComposeInstance, m: F9ComposeState, tile: number, order: F9SourceOrder) => LayeredResolution
}

export const CORE_COMPOSE: F9ComposeAdapter = {
  resolve(inst, m, tile, order) {
    const sources = sourcesFor(inst, m, tile, order)
    const base = m.base[tile]!
    switch (inst.category) {
      case "combat":
        return resolveCombatDamageBreakdown({
          strike: "melee_first",
          basePower: base,
          attacker: { sources, stationedAtTurnStart: false, standingFeature: null },
          defender: { sources: [], stationedAtTurnStart: false, standingFeature: null },
        })
      case "cost":
        return resolveRecruitCostBreakdown(base, sources)
      case "threshold":
        return resolveVictoryThresholdBreakdown({ target: "econTreasury", base, sources })
      case "yield":
        return resolveStableYieldBreakdown({
          currency: "treasury",
          connected: true,
          base: [{ sourceKind: "base", sourceId: "base", labelKey: "base.yield", value: base }],
          sources,
        })
      case "heal":
        return resolveAutoHealBreakdown(base, sources)
      case "road":
        return resolveRoadThreshold(base, sources)
    }
  },
}

const CLAMP_MIN: Record<F9ComposeInstance["category"], number> = { combat: 1, cost: 0, threshold: 0, yield: 0, heal: 0, road: 1 }

/** 変異の共通部品: 発生元を L2/L3 の入力に平らに展開する（groupKey を与えれば非累積の範囲を変えられる）。 */
function flatInputs(inst: F9ComposeInstance, sources: readonly EffectSource[], groupKey: (sourceId: string, key: string) => string | undefined) {
  const modifiers: ModifierInput[] = []
  const overrides: OverrideInput[] = []
  for (const s of sources) {
    s.effects.forEach((e, i) => {
      const effectIndex = s.effectIndices?.[i] ?? i
      const origin = { sourceKind: s.sourceKind, sourceId: s.sourceId, labelKey: s.labelKey }
      const key = "stackKey" in e ? e.stackKey : ""
      const g = groupKey(s.sourceId, key)
      if (e.kind === "RoadThresholdOverride") overrides.push({ ...origin, stackKey: key, value: e.threshold, effectIndex })
      else {
        const delta = e.kind === "ConnectedCostDiscount" ? 0 - e.discount : e.kind === "YieldMod" ? e.connected : "delta" in e ? e.delta : 0
        modifiers.push({ ...origin, stackKey: key, delta, effectIndex, ...(g === undefined ? {} : { groupKey: g }) })
      }
    })
  }
  return { modifiers, overrides, clamp: { min: CLAMP_MIN[inst.category] } }
}

/** 変異 TS-M1: stackKey 二重加算（同一キーを発生元ごとの別群として全加算する）。 */
export const MUTANT_COMPOSE_DOUBLE_COUNT: F9ComposeAdapter = {
  resolve(inst, m, tile, order) {
    const sources = sourcesFor(inst, m, tile, order)
    return resolveNumericWithLayers({ base: m.base[tile]!, ...flatInputs(inst, sources, (id, key) => `${id}|${key}`) })
  },
}

/** 変異 TS-M4: L4 クランプ欠落（下限への丸めをしない）。 */
export const MUTANT_COMPOSE_NO_CLAMP: F9ComposeAdapter = {
  resolve(inst, m, tile, order) {
    const sources = sourcesFor(inst, m, tile, order)
    const { modifiers, overrides } = flatInputs(inst, sources, () => undefined)
    return resolveNumericWithLayers({ base: m.base[tile]!, modifiers, overrides })
  },
}

/** 変異 TS-M6: タイル単位評価を勢力単位にする（同種資源2マスの同一 stackKey を除重して産出が半減する）。 */
export const MUTANT_COMPOSE_FACTION_DEDUP: F9ComposeAdapter = {
  resolve(inst, m, tile, order) {
    if (inst.category !== "yield") return CORE_COMPOSE.resolve(inst, m, tile, order)
    // 全タイルの発生元をまとめて1回だけ解決し、タイル 0 に計上する（タイル 1 は基礎値だけ）。
    const all = Array.from({ length: inst.tileCount }, (_, t) => sourcesFor(inst, m, t, order)).flat()
    const sources = tile === 0 ? all : []
    return resolveStableYieldBreakdown({
      currency: "treasury",
      connected: true,
      base: [{ sourceKind: "base", sourceId: "base", labelKey: "base.yield", value: m.base[tile]! }],
      sources,
    })
  },
}

// ===== ② 紋章 =====

export interface F9EmblemTs {
  readonly emblems: readonly FactionEmblem[]
  readonly treasury: number
  readonly science: number
  readonly actorHp: number
  readonly rngState: number
  readonly rngCalls: number
}
export interface F9EmblemAdapter {
  readonly choose: (s: F9EmblemTs, card: number) => { readonly next: F9EmblemTs; readonly granted: string; readonly fallback: boolean; readonly drawOk: string | null }
}

const actorUnit = (hp: number): TurnUnit => ({
  id: "A0", owner: "A", pos: 0, hp, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [], stationedAtTurnStart: 0, newlyRecruited: false,
})

/** 抽選の契約（§4.2-4）: プール5件 > 提示3件なら Mulberry32 をちょうど3回進め、重複なし3件。プールは削らない。 */
function checkDraw(rngState: number): { next: number; problem: string | null } {
  const pool = F9_EMBLEM_POOL.map(ruinsOptionFromDefinition)
  const drawn = drawRuinsCandidates(pool, 3, rngState)
  let expected = rngState
  for (let i = 0; i < 3; i++) expected = nextRngUint32(expected).nextState
  const ids = drawn.candidates.map((c) => c.id)
  if (drawn.nextRngState !== expected) return { next: drawn.nextRngState, problem: "Mulberry32 の消費が3回ではありません" }
  if (new Set(ids).size !== 3) return { next: drawn.nextRngState, problem: `候補が重複なし3件ではありません: ${ids.join(",")}` }
  if (pool.length !== F9_EMBLEM_POOL.length) return { next: drawn.nextRngState, problem: "プール長が変わりました" }
  return { next: drawn.nextRngState, problem: null }
}

function applyCard(s: F9EmblemTs, card: number, owned: readonly FactionEmblem[]) {
  const option = ruinsOptionFromDefinition(F9_EMBLEM_POOL[card]!)
  const applied = applyRuinsRewardOption(
    { treasury: { A: s.treasury, B: 0 }, science: { A: s.science, B: 0 }, units: { A0: actorUnit(s.actorHp) } },
    "A",
    "A0",
    option,
    { initialHp: F9_MAX_HP },
    { factionEmblems: { A: owned, B: [] }, fallback: F9_FALLBACK },
  )
  return applied
}

export const CORE_EMBLEM: F9EmblemAdapter = {
  choose(s, card) {
    const draw = checkDraw(s.rngState)
    const applied = applyCard(s, card, s.emblems)
    return {
      next: {
        emblems: applied.factionEmblems?.A ?? s.emblems,
        treasury: applied.treasury.A,
        science: applied.science.A,
        actorHp: applied.units.A0!.hp,
        rngState: draw.next,
        rngCalls: s.rngCalls + 3,
      },
      granted: applied.applied.emblemGranted ?? "",
      fallback: applied.applied.fallbackApplied === true,
      drawOk: draw.problem,
    }
  },
}

/** 変異 TS-M2: 紋章4個目を許す（所持3個のときだけ判定に2個しか見せず、実装の上限判定をすり抜ける）。 */
export const MUTANT_EMBLEM_FOURTH: F9EmblemAdapter = {
  choose(s, card) {
    const draw = checkDraw(s.rngState)
    const def = F9_EMBLEM_POOL[card]!
    const emblemId = def.effects.find((e) => e.kind === "GrantFactionEmblem")
    const isNew = emblemId !== undefined && emblemId.kind === "GrantFactionEmblem" && !s.emblems.some((e) => e.emblemId === emblemId.emblemId)
    const visible = s.emblems.length === 3 && isNew ? s.emblems.slice(0, 2) : s.emblems
    const applied = applyCard(s, card, visible)
    const after = applied.factionEmblems?.A ?? visible
    const emblems = visible === s.emblems ? after : [...s.emblems, ...after.slice(2)]
    return {
      next: { emblems, treasury: applied.treasury.A, science: applied.science.A, actorHp: applied.units.A0!.hp, rngState: draw.next, rngCalls: s.rngCalls + 3 },
      granted: applied.applied.emblemGranted ?? "",
      fallback: applied.applied.fallbackApplied === true,
      drawOk: draw.problem,
    }
  },
}

// ===== 手番末 =====

export interface F9TurnendAdapter {
  readonly endTurn: (s: EngineState) => { readonly state: EngineState; readonly events: readonly GameEvent[] }
  readonly choose: (s: EngineState, choice: number) => { readonly state: EngineState; readonly events: readonly GameEvent[] }
  /** モデルの Idle（手番の終わり・決着後に何もしない遷移）に対応する実装側の状態（省略時は CORE_TURNEND と同じく状態をそのまま返す）。 */
  readonly idle?: (s: EngineState) => EngineState
  /** 決着後に通常コマンドを試行した結果（省略時は CORE_TURNEND と同じく実エンジン。GameFinished で拒否され状態は変わらないはず）。 */
  readonly attempt?: (s: EngineState, cmd: F9PostFinishProbe) => CommandResult
}

/** 決着後に試す通常コマンド（M14-A1-M5）。 */
export type F9PostFinishProbe =
  | { readonly kind: "EndPlayerTurn" }
  | { readonly kind: "ChooseRuinsReward"; readonly choiceIndex: number }
  | { readonly kind: "StepMove"; readonly unitId: string; readonly toTile: number }

const okResult = (r: ReturnType<typeof endPlayerTurn>, what: string) => {
  if (!r.ok) throw new Error(`${what} が拒否されました: ${r.reason}${r.detail === undefined ? "" : ` ${r.detail}`}`)
  return { state: r.state, events: r.events }
}

function attemptCore(s: EngineState, cmd: F9PostFinishProbe): CommandResult {
  if (cmd.kind === "EndPlayerTurn") return endPlayerTurn(s)
  if (cmd.kind === "ChooseRuinsReward") return chooseRuinsReward(s, cmd.choiceIndex)
  return applyCommand(s, cmd)
}

export const CORE_TURNEND: F9TurnendAdapter = {
  endTurn: (s) => okResult(endPlayerTurn(s), "endPlayerTurn"),
  choose: (s, c) => okResult(chooseRuinsReward(s, c), "chooseRuinsReward"),
  idle: (s) => s,
  attempt: attemptCore,
}

/**
 * 変異 TS-M7: 決着後の手番終了を受理し、部隊 A0 の HP を有効範囲内で 1 書き換える（4 なら 3、それ以外は +1）。
 * F9 の invFrozenAfterFinish（FM11）の TS 側の対。再生では、決着後の通常コマンドが GameFinished で拒否され状態が変わらないことで検出する。
 */
export const MUTANT_TURNEND_MUTATES_FINISHED: F9TurnendAdapter = {
  ...CORE_TURNEND,
  attempt: (s, cmd) => {
    if (cmd.kind !== "EndPlayerTurn" || s.status !== "Finished") return attemptCore(s, cmd)
    const a0 = s.units.A0!
    const hp = a0.hp < s.config.initialHp ? a0.hp + 1 : a0.hp - 1
    return { ok: true, state: freezeState({ ...s, units: { ...s.units, A0: { ...a0, hp } } }), events: [] }
  },
}

/** 盤面グラフ（クロージャ）を除いた、決着後の状態比較用の表現。 */
const frozenView = (s: EngineState): unknown => JSON.parse(JSON.stringify({ ...s, board: { boardId: s.board.boardId, capitals: s.board.capitals } }))

/**
 * 決着後（M14-A1-M5）: 決着時点の実装側の状態 finished と現在 s が完全一致し、通常コマンド（手番終了・遺跡選択・全 A 部隊の
 * 隣接マスへの1歩）がすべて GameFinished で拒否され、拒否後も状態が変わらないことを確かめる。
 */
function expectFrozenAfterFinish(adapter: F9TurnendAdapter, finished: EngineState, s: EngineState): void {
  expectSame(frozenView(finished), frozenView(s), "finishedState")
  const attempt = adapter.attempt ?? attemptCore
  const probes: F9PostFinishProbe[] = [{ kind: "EndPlayerTurn" }, { kind: "ChooseRuinsReward", choiceIndex: 0 }]
  for (const id of Object.keys(s.units).sort()) {
    const u = s.units[id]!
    if (u.owner !== "A" || u.hp <= 0) continue
    for (const n of s.board.graph.neighbors(u.pos)) probes.push({ kind: "StepMove", unitId: id, toTile: n })
  }
  for (const probe of probes) {
    const r = attempt(s, probe)
    const path = `afterFinish.${probe.kind}${probe.kind === "StepMove" ? `(${probe.unitId}->${probe.toTile})` : ""}`
    expectSame({ ok: false, reason: "GameFinished" }, { ok: r.ok, reason: r.ok ? null : r.reason }, path)
    expectSame(frozenView(s), frozenView(r.state), `${path}.state`)
    expectSame(0, r.events.length, `${path}.events`)
  }
}

/**
 * 変異 TS-M5: ⑤ の段階順序を逆転する実装（TerrainRegenerate を先に、接続回復を後に適用する）。実エンジンの ⑤ 直前の HP
 * （結果の HP から ⑤ の回復量を引いた値）から、逆順で上限付き加算をやり直し、イベント列と HP を作り直す。
 * 上限付き非負加算なので終端 HP は一致しうる。検出は段階別イベント（sourceKind・発火順・適用量）で行う。
 */
function invertRecoveryOrder(r: { state: EngineState; events: readonly GameEvent[] }): { state: EngineState; events: readonly GameEvent[] } {
  const produced = r.events.findIndex((e) => e.kind === "StableProductionCollected" && e.player === "A")
  if (produced < 0) return r // ③ で決着した、または ⑤ まで進んでいない
  const isStage5 = (e: GameEvent): e is Extract<GameEvent, { kind: "UnitAutoHealed" }> =>
    e.kind === "UnitAutoHealed" && (e.sourceKind === "connected_heal" || e.sourceKind === "terrain_regenerate")
  const stage5 = r.events.filter(isStage5)
  const { config } = r.state
  const max = config.initialHp
  const connected = r.state.connectedTiles.A
  const ctx = { config, rulesetDef: r.state.rulesetDef }
  // 実装と同じ発生元から ⑤ の1回分の量を求める（接続回復は healAmount + AutoHealMod、森再生は TerrainRegenerate）。
  const connectedStep = resolveAutoHealBreakdown(config.healAmount, connectedEmpireSources(r.state.tiles, connected, ctx)).value
  const regenOf = (tileId: number): number => {
    const tile = r.state.tiles[tileId]!
    if (tile.terrain !== "Land") return 0
    return (r.state.rulesetDef?.unitArchetypes["default"]?.effects ?? []).reduce(
      (sum, e) => (e.kind === "TerrainRegenerate" && e.feature === tile.feature ? sum + e.amount : sum), 0)
  }
  const units = { ...r.state.units }
  const rebuilt: GameEvent[] = []
  const template = { kind: "UnitAutoHealed" as const, seq: 0, turn: r.state.turn, owner: "A" as const }
  const ids = Object.keys(units).filter((id) => units[id]!.owner === "A").sort()
  // ⑤ 直前の HP（実エンジンの ⑤ の回復量を差し戻す）。
  const before = new Map(ids.map((id) => [id, units[id]!.hp - stage5.filter((e) => e.unitId === id).reduce((s, e) => s + e.amount, 0)]))
  const hp = new Map(before)
  const apply = (id: string, amount: number, sourceKind: "connected_heal" | "terrain_regenerate") => {
    const cur = hp.get(id)!
    if (cur <= 0 || cur >= max || amount <= 0) return
    const nh = Math.min(max, cur + amount)
    rebuilt.push({ ...template, unitId: id, tileId: units[id]!.pos, amount: nh - cur, newHp: nh, sourceKind })
    hp.set(id, nh)
  }
  for (const id of ids) apply(id, regenOf(units[id]!.pos), "terrain_regenerate")
  for (const id of ids) {
    const pos = units[id]!.pos
    if (connected.includes(pos) && r.state.tiles[pos]!.owner === "A") apply(id, connectedStep, "connected_heal")
  }
  for (const id of ids) units[id] = { ...units[id]!, hp: hp.get(id)! }
  const rest = r.events.filter((e) => !isStage5(e))
  const at = rest.findIndex((e) => e.kind === "StableProductionCollected" && e.player === "A") + 1
  const events = [...rest.slice(0, at), ...rebuilt, ...rest.slice(at)]
  return { state: freezeState({ ...r.state, units }), events }
}

export const MUTANT_TURNEND_ORDER_INVERSION: F9TurnendAdapter = {
  endTurn: (s) => invertRecoveryOrder(CORE_TURNEND.endTurn(s)),
  choose: (s, c) => invertRecoveryOrder(CORE_TURNEND.choose(s, c)),
}

/** モデルの初期状態（A0〜A2 の位置・HP）から TS の状態を作る。A2 は徴兵済み部隊として A0 を写して置く。 */
export function turnendStateFrom(m: F9TurnendState): EngineState {
  const s0 = createInitialStateFromIsland(F9_MANIFEST, { civA: "none", civB: "none" })
  const units: Record<string, TurnUnit> = { ...s0.units }
  for (const u of m.units) {
    const base = s0.units[u.id] ?? { ...s0.units.A0!, id: u.id }
    units[u.id] = { ...base, id: u.id, pos: u.pos, hp: u.hp, stationedAtTurnStart: u.pos }
  }
  const tiles = { ...s0.tiles }
  m.owner.forEach((owner, t) => {
    tiles[t] = { ...tiles[t]!, owner: owner === "N" ? null : (owner as "A" | "B") }
  })
  return freezeState({ ...s0, units, tiles })
}

// ===== ③ 文明 =====

export interface F9CivAdapter {
  readonly observe: (civA: string, civB: string) => Omit<F9CivState, "civ">
}

export const CORE_CIV: F9CivAdapter = {
  observe(civA, civB) {
    const s = createInitialStateFromIsland(F9_MANIFEST, { civA, civB })
    const players = ["A", "B"] as const
    return {
      econ: players.map((p) => resolveEconomicVictoryTreasuryFor(s, p).value),
      medieval: players.map((p) => getTechCost(s.config, "Medieval", p, factionSources(s, p))),
      techs: players.map((p) => [...s.techs[p]]),
      scout: players.map((p) => s.config.playerScoutVisionMode[p]),
    }
  },
}

// ===== ④ 霧 =====

const SHELL: FactionEmblem = {
  emblemId: "emblem_shell",
  labelKey: "emblem.shell",
  effect: { kind: "CombatDefMod", delta: 1, scope: "faction", appliesTo: "all", stackKey: "emblem_shell" },
}
const FANG: FactionEmblem = {
  emblemId: "emblem_fang",
  labelKey: "emblem.fang",
  effect: { kind: "CombatAtkMod", delta: 1, appliesTo: "all_first", scope: "faction", stackKey: "emblem_fang" },
}

/** 小型浮島で、公開（B1 の HP・A の棘牙紋章）と非公開（B の硬殻紋章・霧の奥の甲殻菌床の接続）を与えた真状態を作る。 */
export function fogStateFor(pub: F9FogState["pub"], h: F9FogState["hidden1"]): EngineState {
  const ruleset = makeIslandRuleset()
  const scenario = makeIslandScenario({ resourceSlots: { 2: "nectar", 13: h.chitin ? "chitin" : "nectar" } })
  let s = createInitialStateFromIsland(makeIslandManifest({ ruleset, scenario }), { civA: "none", civB: "none" })
  const t = F9_FOG.defenderTile
  s = freezeState({ ...s, units: { ...s.units, B1: { ...s.units.B1!, pos: t, stationedAtTurnStart: t, hp: pub.defHp } } })
  const owner = h.chitin ? ("B" as const) : null
  s = freezeState({ ...s, tiles: { ...s.tiles, 13: { ...s.tiles[13]!, owner }, 14: { ...s.tiles[14]!, owner } } })
  return freezeState({
    ...s,
    factionEmblems: { A: pub.ownFang ? [FANG] : [], B: h.shell ? [SHELL] : [] },
    connectedTiles: { A: s.connectedTiles.A, B: h.chitin ? [11, 13, 14, 15] : [11, 15] },
  })
}

export interface F9FogAdapter {
  /** 予測（UI・限定情報 AI）: 観測＋公開 Ruleset だけを入力にする。 */
  readonly predict: (s: EngineState) => { readonly pred: F9Pred; readonly observation: unknown }
  /** 実行（真状態）: 非公開の効果も評価した先制ダメージ。 */
  readonly truth: (s: EngineState) => number
}

const predOf = (r: ReturnType<typeof predictObservedMeleeCombat>): F9Pred => {
  if (r === null) throw new Error("近接予測が null です")
  return { first: r.firstStrike.value, killed: r.defenderKilled, counter: r.counter?.value ?? F9_NONE, uncertain: r.hasHiddenUncertainty }
}

export const CORE_FOG: F9FogAdapter = {
  predict(s) {
    const o = projectObservation(s, "A")
    return { pred: predOf(predictObservedMeleeCombat(o, projectPublicRuleset(s.rulesetDef!), F9_FOG.attacker, F9_FOG.defenderTile)), observation: o }
  },
  truth(s) {
    const o = projectObservation(s, "God")
    return predOf(predictObservedMeleeCombat(o, projectPublicRuleset(s.rulesetDef!), F9_FOG.attacker, F9_FOG.defenderTile)).first
  },
}

/** 変異 TS-M3: 霧漏洩（予測が真状態の観測 God を読む）。 */
export const MUTANT_FOG_LEAK: F9FogAdapter = {
  predict(s) {
    const o = projectObservation(s, "A")
    const leaked = projectObservation(s, "God")
    return { pred: predOf(predictObservedMeleeCombat(leaked, projectPublicRuleset(s.rulesetDef!), F9_FOG.attacker, F9_FOG.defenderTile)), observation: o }
  },
  truth: CORE_FOG.truth,
}

// ===== 再生 =====

export interface F9Adapters {
  readonly compose: F9ComposeAdapter
  readonly emblem: F9EmblemAdapter
  readonly turnend: F9TurnendAdapter
  readonly civ: F9CivAdapter
  readonly fog: F9FogAdapter
}

export const CORE_F9: F9Adapters = { compose: CORE_COMPOSE, emblem: CORE_EMBLEM, turnend: CORE_TURNEND, civ: CORE_CIV, fog: CORE_FOG }

export interface F9StepRecord {
  readonly index: number
  readonly action: string
  readonly model: unknown
}
export interface F9Mismatch {
  readonly stepIndex: number
  readonly action: string
  readonly differences: readonly F9Difference[]
  readonly error?: string
}
export interface F9ReplayResult {
  readonly name: string
  readonly instance: string
  readonly lane: F9Lane
  readonly ok: boolean
  readonly totalSteps: number
  readonly comparedSteps: number
  readonly steps: readonly F9StepRecord[]
  readonly mismatch?: F9Mismatch
  /** 手番末: 終端 HP だけを比べたら一致したか（回復順序の変異が HP では検出できないことの記録）。 */
  readonly finalHpMatched?: boolean
}

class Mismatch extends Error {
  readonly differences: F9Difference[]
  constructor(differences: F9Difference[]) {
    super(differences.slice(0, 3).map((d) => `${d.path}: want=${JSON.stringify(d.expected)} got=${JSON.stringify(d.actual)}`).join("; "))
    this.differences = differences
  }
}
const expectSame = (expected: unknown, actual: unknown, path: string): void => {
  const d = diffValues(expected, actual, path)
  if (d.length > 0) throw new Mismatch(d)
}

function replayCompose(inst: F9ComposeInstance, m: F9ComposeState, adapter: F9ComposeAdapter): void {
  const res: F9TileRes[] = []
  for (let t = 0; t < inst.tileCount; t++) {
    const canonical = adapter.resolve(inst, m, t, "canonical")
    // 入力順の入れ替え（発生元・効果の逆順、巡回）で、値と内訳 BreakdownEntry[] が完全一致すること（§5.3 同値競合）。
    for (const order of ["reversed", "rotated"] as const) {
      expectSame(canonical, adapter.resolve(inst, m, t, order), `res[${t}].${order}`)
    }
    res.push(projectResolution(inst, t, m.base[t]!, canonical))
  }
  expectSame(m.res, res, "res")
  expectSame(m.total, res.reduce((s, r) => s + r.value, 0), "total")
  const hpAfter = inst.category === "heal" ? clampHp(m.hp + res[0]!.value, inst.maxHp) : m.hp
  expectSame(m.hpAfter, hpAfter, "hpAfter")
}

function runSteps<S>(trace: F9Trace, instance: string, lane: F9Lane, decode: (i: number) => S, body: (i: number, model: S, prev: S | null) => void): F9ReplayResult {
  const steps: F9StepRecord[] = []
  let prev: S | null = null
  for (let i = 0; i < trace.states.length; i++) {
    const model = decode(i)
    const action = trace.states[i]!.actionTaken ?? (i === 0 ? "init" : "step")
    steps.push({ index: i, action, model })
    try {
      body(i, model, prev)
    } catch (error) {
      const differences = error instanceof Mismatch ? error.differences : []
      return {
        name: trace.name, instance, lane, ok: false, totalSteps: trace.states.length, comparedSteps: i, steps,
        mismatch: { stepIndex: i, action, differences, ...(error instanceof Mismatch ? {} : { error: error instanceof Error ? error.message : String(error) }) },
      }
    }
    prev = model
  }
  return { name: trace.name, instance, lane, ok: true, totalSteps: trace.states.length, comparedSteps: trace.states.length, steps }
}

export function replayF9Trace(trace: F9Trace, opts: { readonly instance: string; readonly adapters?: Partial<F9Adapters> }): F9ReplayResult {
  const a: F9Adapters = { ...CORE_F9, ...opts.adapters }
  const lane = F9_INSTANCE_LANE[opts.instance]
  if (lane === undefined) throw new Error(`未知の F9 インスタンス: ${opts.instance}`)
  const at = (i: number) => trace.states[i]!

  if (lane === "compose") {
    const inst = F9_COMPOSE_INSTANCES[opts.instance]!
    return runSteps(trace, opts.instance, lane, (i) => decodeCompose(at(i)), (_i, m) => replayCompose(inst, m, a.compose))
  }

  if (lane === "emblem") {
    let ts: F9EmblemTs = { emblems: [], treasury: 0, science: 0, actorHp: F9_EMBLEM_INITIAL_HP, rngState: F9_EMBLEM_RNG_SEED >>> 0, rngCalls: 0 }
    const view = (s: F9EmblemTs) => ({ emblems: s.emblems.map((e) => e.emblemId), treasury: s.treasury, science: s.science, actorHp: s.actorHp, rngCalls: s.rngCalls })
    return runSteps(trace, opts.instance, lane, (i) => decodeEmblem(at(i)), (i, m: F9EmblemState, prev) => {
      if (i === 0 || prev === null || m.choices === prev.choices) {
        expectSame({ emblems: m.emblems, treasury: m.treasury, science: m.science, actorHp: m.actorHp, rngCalls: m.rngCalls }, view(ts), "state")
        return
      }
      const r = a.emblem.choose(ts, m.last.card)
      if (r.drawOk !== null) throw new Error(r.drawOk)
      ts = r.next
      expectSame({ emblems: m.emblems, treasury: m.treasury, science: m.science, actorHp: m.actorHp, rngCalls: m.rngCalls }, view(ts), "state")
      expectSame({ granted: m.last.granted, fallback: m.last.fallback }, { granted: r.granted, fallback: r.fallback }, "last")
      expectSame(m.poolLen, F9_EMBLEM_POOL.length, "poolLen")
    })
  }

  if (lane === "turnend") {
    let s: EngineState | null = null
    let finished: EngineState | null = null
    let log: F9Ev[] = []
    let finalHpMatched = true
    const result = runSteps(trace, opts.instance, lane, (i) => decodeTurnend(at(i)), (i, m: F9TurnendState) => {
      let observed: F9TurnendObserved
      if (i === 0) {
        s = turnendStateFrom(m)
        observed = projectTurnendState(s, [])
      } else if (m.lastAction.kind === "Idle") {
        // M14-A1-M5: Idle も実装側の遷移（何もしない）を通し、状態を再射影する（決着後は下で全状態の完全一致も確かめる）。
        s = (a.turnend.idle ?? ((x: EngineState) => x))(s!)
        observed = projectTurnendState(s, [])
      } else {
        const r: { state: EngineState; events: readonly GameEvent[] } =
          m.lastAction.kind === "EndPlayerTurn" ? a.turnend.endTurn(s!) : a.turnend.choose(s!, m.lastAction.choice)
        const before: EngineState = s!
        s = r.state
        const evs = projectTurnendEvents(r.events, (id) => before.units[id]?.hp ?? -1)
        log = [...log, ...evs]
        observed = projectTurnendState(s, evs)
      }
      finalHpMatched = finalHpMatched && JSON.stringify(observed.units) === JSON.stringify(m.units)
      expectSame(observedOf(m), observed, "state")
      expectSame(m.turnLog, log, "turnLog")
      // M14-A1-M5: 決着後（決着した遷移と、その後のすべての Idle）は、決着時点の実装側の全状態と完全一致し、通常コマンドを拒否する。
      if (m.status === "Finished") {
        expectSame("Finished", s!.status, "status")
        finished ??= s
        expectFrozenAfterFinish(a.turnend, finished, s!)
      }
    })
    return { ...result, finalHpMatched }
  }

  if (lane === "civ") {
    return runSteps(trace, opts.instance, lane, (i) => decodeCiv(at(i)), (_i, m: F9CivState) => {
      expectSame({ econ: m.econ, medieval: m.medieval, techs: m.techs, scout: m.scout }, a.civ.observe(m.civ[0]!, m.civ[1]!), "civ")
    })
  }

  return runSteps(trace, opts.instance, lane, (i) => decodeFog(at(i)), (_i, m: F9FogState) => {
    const s1 = fogStateFor(m.pub, m.hidden1)
    const s2 = fogStateFor(m.pub, m.hidden2)
    const p1 = a.fog.predict(s1)
    const p2 = a.fog.predict(s2)
    // 公開観測（PlayerObservation）と公開 Ruleset が完全一致する前提（§4.4.1）。
    expectSame(p1.observation, p2.observation, "observation")
    expectSame([m.truth1, m.truth2], [a.fog.truth(s1), a.fog.truth(s2)], "truth")
    if (m.phase === "Predicted") expectSame([m.pred1, m.pred2], [p1.pred, p2.pred], "pred")
  })
}

// ===== TS 側の意図的変異（scripts/m14-f9-mutations.mjs・f9-conformance.test.ts） =====

export interface F9TsMutant {
  readonly id: string
  readonly description: string
  readonly adapters: Partial<F9Adapters>
  /** 検出に使う固定 Witness（tests/mbt/fixtures/m14-f9-witnesses/）。 */
  readonly witness: string
}

export const F9_TS_MUTANTS: readonly F9TsMutant[] = Object.freeze([
  { id: "TS-M1-stackkey-double-count", description: "stackKey 二重加算（同一キーを発生元ごとに全加算）", adapters: { compose: MUTANT_COMPOSE_DOUBLE_COUNT }, witness: "W9-01" },
  { id: "TS-M2-fourth-emblem", description: "紋章4個目を許可（上限3の判定をすり抜ける）", adapters: { emblem: MUTANT_EMBLEM_FOURTH }, witness: "W9-07" },
  { id: "TS-M3-fog-leak", description: "霧漏洩（予測が真状態 God の観測を読む）", adapters: { fog: MUTANT_FOG_LEAK }, witness: "W9-18" },
  { id: "TS-M4-missing-l4-clamp", description: "L4 クランプ欠落（戦闘ダメージ >= 1 の丸めをしない）", adapters: { compose: MUTANT_COMPOSE_NO_CLAMP }, witness: "W9-05" },
  { id: "TS-M5-recovery-order-inversion", description: "⑤ 段階順序の逆転（TerrainRegenerate → 接続回復）", adapters: { turnend: MUTANT_TURNEND_ORDER_INVERSION }, witness: "W9-12" },
  { id: "TS-M6-faction-level-yield-dedup", description: "同種資源2マスを勢力単位で除重（産出半減）", adapters: { compose: MUTANT_COMPOSE_FACTION_DEDUP }, witness: "W9-02" },
  { id: "TS-M7-mutates-finished-state", description: "決着後の手番終了を受理し部隊 A0 の HP を 1 書き換える（決着後凍結の破れ）", adapters: { turnend: MUTANT_TURNEND_MUTATES_FINISHED }, witness: "W9-13" },
])
