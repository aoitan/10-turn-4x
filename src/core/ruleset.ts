// 試作パラメータ。ロジック側にマジックナンバーを直書きせず、ここから受け取る。
// HP と攻撃力は2倍整数スケール（HP4＝表示2、攻撃2＝表示1、決定 #8）。
import type { TileId } from "./types.ts"

export interface RuleConfig {
  /** 部隊の初期HP（2倍整数スケール）。 */
  readonly initialHp: number
  /** 近接攻撃1回で与えるダメージ（2倍整数スケール）。 */
  readonly attackPower: number
  /** 1手番の行動枠数（V3-04）。 */
  readonly slotsPerTurn: number
  /** 1部隊が1手番で使える移動力（V3-04）。 */
  readonly moveLimit: number
  /** 1時代のターン数（D-12）。 */
  readonly maxTurns: number
  /** 累計通行回数がこの値に達したマスを道路にする。 */
  readonly roadThreshold: number
  /** 海への進入を許すか（V3-01：通常は不可）。 */
  readonly seaPassable: boolean
  /** 消滅した部隊の位置。 */
  readonly offBoardTileId: TileId
}

export const DEFAULT_RULE_CONFIG: RuleConfig = Object.freeze({
  initialHp: 4,
  attackPower: 2,
  slotsPerTurn: 2,
  moveLimit: 2,
  maxTurns: 10,
  roadThreshold: 2,
  seaPassable: false,
  offBoardTileId: -1,
})

const POSITIVE_INTEGER_KEYS = [
  "initialHp",
  "attackPower",
  "slotsPerTurn",
  "moveLimit",
  "maxTurns",
  "roadThreshold",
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
  if (typeof merged.seaPassable !== "boolean") {
    throw new RangeError(`RuleConfig.seaPassable は真偽値でなければならない: ${String(merged.seaPassable)}`)
  }
  if (!Number.isInteger(merged.offBoardTileId) || merged.offBoardTileId >= 0) {
    throw new RangeError(`RuleConfig.offBoardTileId は負の整数でなければならない: ${String(merged.offBoardTileId)}`)
  }
  return Object.freeze(merged)
}
