// M5c: 遺跡の選択式報酬の純粋関数（docs/decisions/decision-log.md §12 M5c-01・M5c-02、formal/f7_ruins_choice.qnt）。
// 候補プール・抽選・効果の適用だけを持つ。乱数は決定論 PRNG（rng.ts の Mulberry32）だけを使い、プールが候補数以下なら消費しない。
// DOM・IO・時刻に依存しない。入力は書き換えない。
import { nextRngUint32 } from "./rng.ts"
import type { RuleConfig } from "./ruleset.ts"
import type { PlayerId, RuinsRewardEffects, RuinsRewardOption, TurnUnit, UnitId } from "./types.ts"

/** 今回の唯一の候補（従来の遺跡報酬と同値）。 */
export const CLASSIC_RUINS_OPTION_ID = "classic_ruins_cache"

/** 実験用 5 種部族報酬プール（ruinsTribePoolEnabled=true のときだけ使用）。 */
const TRIBE_RUINS_POOL: readonly RuinsRewardOption[] = Object.freeze([
  Object.freeze({
    id: "tribe_merchant",
    label: "交易商人の貢物",
    effects: Object.freeze({ treasury: 8 }),
    tags: Object.freeze(["economy"]),
    tier: 1,
  }),
  Object.freeze({
    id: "tribe_scholars",
    label: "古文書庫の賢者",
    effects: Object.freeze({ science: 8 }),
    tags: Object.freeze(["science"]),
    tier: 1,
  }),
  Object.freeze({
    id: "tribe_vanguard",
    label: "辺境戦士の鼓舞",
    effects: Object.freeze({ treasury: 4, heal: 4 }),
    tags: Object.freeze(["combat"]),
    tier: 1,
  }),
  Object.freeze({
    id: "tribe_balanced",
    label: "友好部族の歓迎",
    effects: Object.freeze({ treasury: 4, science: 4 }),
    tags: Object.freeze(["economy", "science"]),
    tier: 1,
  }),
  Object.freeze({
    id: "tribe_expedition",
    label: "案内人の物資支援",
    effects: Object.freeze({ treasury: 6, heal: 2 }),
    tags: Object.freeze(["economy", "combat"]),
    tier: 1,
  }),
])

/** 遺跡報酬の候補プール（既定は1種 CLASSIC_RUINS_OPTION_ID。ruinsTribePoolEnabled=true 時は凍結済み5種プール）。 */
export function getRuinsRewardPool(
  config: Pick<RuleConfig, "ruinsExploreTreasury" | "ruinsExploreScience"> & Partial<Pick<RuleConfig, "ruinsTribePoolEnabled">>,
): readonly RuinsRewardOption[] {
  if (config.ruinsTribePoolEnabled === true) return TRIBE_RUINS_POOL
  return Object.freeze([
    Object.freeze({
      id: CLASSIC_RUINS_OPTION_ID,
      label: "古代の遺物",
      effects: Object.freeze({ treasury: config.ruinsExploreTreasury, science: config.ruinsExploreScience }),
      tags: Object.freeze(["economy", "science"]),
      tier: 1,
    }),
  ])
}

/**
 * プールから count 件の候補を選ぶ。pool.length <= count なら乱数を進めずプールの先頭 count 件をそのまま返す（M5c-02）。
 * pool.length > count なら Mulberry32 をちょうど count 回進め、残りの候補から value % 残数 番目を1件ずつ重複なしに取る。
 */
export function drawRuinsCandidates(
  pool: readonly RuinsRewardOption[],
  count: number,
  rngState: number,
): { readonly candidates: readonly RuinsRewardOption[]; readonly nextRngState: number } {
  if (pool.length <= count) return { candidates: pool.slice(0, count), nextRngState: rngState }
  const remaining = [...pool]
  const candidates: RuinsRewardOption[] = []
  let state = rngState
  for (let i = 0; i < count; i++) {
    const { value, nextState } = nextRngUint32(state)
    state = nextState
    candidates.push(remaining.splice(value % remaining.length, 1)[0])
  }
  return { candidates, nextRngState: state }
}

/** 効果の非負整数値（未設定・不正値は 0）。 */
function amountOf(effects: RuinsRewardEffects | undefined, key: keyof RuinsRewardEffects): number {
  const value = effects?.[key]
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
}

export interface RuinsRewardTarget {
  readonly treasury: Readonly<Record<PlayerId, number>>
  readonly science: Readonly<Record<PlayerId, number>>
  readonly units: Readonly<Record<UnitId, TurnUnit>>
}

export interface RuinsRewardApplied extends RuinsRewardTarget {
  /** 実際に適用した値（回復は上限で切り詰めた量）。 */
  readonly applied: { readonly treasury: number; readonly science: number; readonly heal: number }
}

/**
 * 候補の効果を適用する: 勢力 player の資金・科学を加え、探索した部隊 unitId が生存していれば上限 initialHp まで回復する。
 * 入力は書き換えず、新しい表と適用した値を返す。
 */
export function applyRuinsRewardOption(
  target: RuinsRewardTarget,
  player: PlayerId,
  unitId: UnitId,
  option: RuinsRewardOption,
  config: Pick<RuleConfig, "initialHp">,
): RuinsRewardApplied {
  const treasury = amountOf(option.effects, "treasury")
  const science = amountOf(option.effects, "science")
  const healRequested = amountOf(option.effects, "heal")
  const unit = Object.hasOwn(target.units, unitId) ? target.units[unitId] : undefined
  const heal = unit !== undefined && unit.hp > 0 ? Math.max(0, Math.min(healRequested, config.initialHp - unit.hp)) : 0
  return {
    treasury: { ...target.treasury, [player]: target.treasury[player] + treasury },
    science: { ...target.science, [player]: target.science[player] + science },
    units: heal > 0 && unit !== undefined ? { ...target.units, [unitId]: { ...unit, hp: unit.hp + heal } } : target.units,
    applied: { treasury, science, heal },
  }
}
