// 試作パラメータ。ロジック側にマジックナンバーを直書きせず、ここから受け取る（計画書 §3.2 判断4）。
// HP と攻撃力は2倍整数スケール（HP4＝表示2、攻撃2＝表示1、決定 #8）。
import type { TileId } from "./types.ts"

export interface RuleConfig {
  /** 部隊の初期HP（2倍整数スケール）。 */
  readonly initialHp: number
  /** 近接・競合1回で与えるダメージ（2倍整数スケール、防御ボーナスなし）。 */
  readonly attackPower: number
  /** 1ターンの行動枠数（決定 #11：ルール確認版は2枠）。 */
  readonly slotsPerTurn: number
  /** 1時代のターン数（D-12）。 */
  readonly maxTurns: number
  /** 累計通行回数がこの値に達したマスを道路にする。 */
  readonly roadThreshold: number
  /** 海への進入を許すか（決定 #12：通常は不可、航路の検証時だけ解禁）。 */
  readonly seaPassable: boolean
  /** 通常行動で動けるマス数の上限。 */
  readonly maxMoveSteps: number
  /** 消滅した部隊の位置。 */
  readonly offBoardTileId: TileId
}

export const DEFAULT_RULE_CONFIG: RuleConfig = Object.freeze({
  initialHp: 4,
  attackPower: 2,
  slotsPerTurn: 2,
  maxTurns: 10,
  roadThreshold: 2,
  seaPassable: false,
  maxMoveSteps: 2,
  offBoardTileId: -1,
})

const POSITIVE_INTEGER_KEYS = [
  "initialHp",
  "attackPower",
  "slotsPerTurn",
  "maxTurns",
  "roadThreshold",
  "maxMoveSteps",
] as const

/** 既定値に上書きを重ねた、凍結済みの設定を返す。不正な値は RangeError。 */
export function createRuleConfig(overrides: Partial<RuleConfig> = {}): RuleConfig {
  const merged: RuleConfig = { ...DEFAULT_RULE_CONFIG }
  const writable = merged as { -readonly [K in keyof RuleConfig]: RuleConfig[K] }
  for (const key of Object.keys(overrides) as (keyof RuleConfig)[]) {
    const value = overrides[key]
    if (value !== undefined) (writable[key] as RuleConfig[typeof key]) = value
  }
  for (const key of POSITIVE_INTEGER_KEYS) {
    if (!Number.isInteger(merged[key]) || merged[key] < 1) {
      throw new RangeError(`RuleConfig.${key} は1以上の整数でなければならない: ${String(merged[key])}`)
    }
  }
  if (!Number.isInteger(merged.offBoardTileId) || merged.offBoardTileId >= 0) {
    throw new RangeError(`RuleConfig.offBoardTileId は負の整数でなければならない: ${String(merged.offBoardTileId)}`)
  }
  return Object.freeze(merged)
}
