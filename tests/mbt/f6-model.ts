// M5a F6（formal/f6_hybrid_fog.qnt）の定数を TS 側に写したものと、.qnt のソースから f6_machine の定数を読み出す小さなパーサー。
// 値がソースと一致することは tests/mbt/f6-model.test.ts で確かめる。
//
// - 盤面は F5 と同じ BOARD_2X6_F5（F6_BOARD = F5_BOARD）。部隊 ID 枠・技術 ID も F5 と同じ。
// - F6_MODEL_CONFIG（formal）は F5_MODEL_CONFIG そのもので、霧の有無は機械の定数 FOG_ENABLED（既定 true = M5A_RULE_CONFIG.fogEnabled）。遺跡の選択（M5c）は F6 にないので ruinsChoiceEnabled = false（M5A_RULE_CONFIG 基準）で照合する。
//   TS では f5RuleConfig（M4B_RULE_CONFIG 基準・霧なし）に fogEnabled を重ねた RuleConfig にする。
// - 観測射影の HIDDEN_TILE・HIDDEN_UNIT・HIDDEN_ECONOMY は、TS の PlayerObservation（Unexplored は null、見えない部隊はキーなし、
//   秘匿経済は null）をモデルの表現に写すときの値。
import { createRuleConfig } from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import type { TechId } from "../../src/core/types.ts"
import { F5_BOARD, F5_PLAYERS, F5_TECH_IDS, F5_UNIT_IDS, f5RuleConfig } from "./f5-model.ts"
import type { F5Tile } from "./f5-state-projection.ts"

export const F6_BOARD = F5_BOARD
export const F6_UNIT_IDS = F5_UNIT_IDS
export const F6_PLAYERS = F5_PLAYERS
export const F6_TECH_IDS = F5_TECH_IDS
/** 形式モデルの Visibility（宣言順）。 */
export const F6_VISIBILITIES = ["Unexplored", "Explored", "Visible"] as const

export const F6_HIDDEN_TILE: F5Tile = Object.freeze({
  owner: null, traffic: 0, hasRoad: false, harvestedThisTurn: false, ruinsExplored: false, economicFacility: false, scienceFacility: false,
  defenseFacility: false,
})
export const F6_HIDDEN_UNIT = Object.freeze({ seen: false, pos: -1, hp: 0 })
export const F6_HIDDEN_ECONOMY = Object.freeze({
  shown: false, treasury: 0, science: 0, connectedTiles: Object.freeze([]) as readonly number[], exploredRuinsCount: 0,
})

/** インスタンスの RuleConfig（F5 の照合設定＋霧の有無）。会心・ファンブルは照合時に1回ずつ差し替えるので 0。 */
export function f6RuleConfig(maxTurns: number, fogEnabled: boolean): RuleConfig {
  return createRuleConfig({ ...f5RuleConfig(maxTurns), fogEnabled })
}

/** f6_mbt（MAX_TURNS = 3・霧あり）の RuleConfig。 */
export const F6_MODEL_CONFIG: RuleConfig = f6RuleConfig(3, true)
/** 霧なしの比較インスタンス（FOG_ENABLED = false）の RuleConfig。F5 の照合設定と同じ。 */
export const F6_MODEL_CONFIG_NO_FOG: RuleConfig = f6RuleConfig(3, false)

export interface F6Instance {
  /** モジュールを定義しているファイル（リポジトリ相対）。 */
  readonly source: string
  readonly maxTurns: number
  readonly plottable: readonly string[]
  readonly recruiters: readonly string[]
  readonly unlockers: readonly string[]
  readonly unlockable: readonly TechId[]
  readonly researchers: readonly string[]
  readonly allowCrit: boolean
  readonly allowFumble: boolean
  readonly fogEnabled: boolean
}

const ALL = {
  plottable: F6_UNIT_IDS, recruiters: F6_PLAYERS, unlockers: F6_PLAYERS, unlockable: F6_TECH_IDS, researchers: F6_PLAYERS,
} as const
const WITNESS = {
  source: "formal/witnesses/f6_witnesses.qnt", maxTurns: 3, plottable: ["A1", "B1"], recruiters: [], unlockers: F6_PLAYERS,
  unlockable: F6_TECH_IDS, researchers: F6_PLAYERS, allowCrit: false, allowFumble: false,
} as const
const GUIDED = { source: "tests/mbt/models/f6_fog_mbt.qnt", maxTurns: 3, ...ALL, allowCrit: true, allowFumble: true } as const

/**
 * TS と照合する f6_machine のインスタンス（どれも BOARD_2X6_F5・CFG = F6_MODEL_CONFIG・TRACK_SNAPSHOT = true・TRAFFIC_CAP = NO_TRAFFIC_CAP・
 * FOG_BUG = NoBug）。値はソースと、独立チェッカー scripts/f6-hybrid-fog-witness.mjs の F6_INSTANCES に一致することをテストで確かめる。
 * TLC 全探索用のインスタンス（f6_fog_move など）は通行回数を頭打ちしないが MBT のトレースを出さないので照合の対象外。
 */
export const F6_INSTANCES = {
  f6_mbt: { source: "formal/f6_hybrid_fog.qnt", maxTurns: 3, ...ALL, allowCrit: true, allowFumble: true, fogEnabled: true },
  f6_witnesses_fog: { ...WITNESS, fogEnabled: true },
  f6_witnesses_nofog: { ...WITNESS, fogEnabled: false },
  f6_fog_mbt: { ...GUIDED, fogEnabled: true },
  f6_fog_mbt_nofog: { ...GUIDED, fogEnabled: false },
} as const satisfies Readonly<Record<string, F6Instance>>
export type F6InstanceName = keyof typeof F6_INSTANCES

/** モジュール `module` が f6_machine に渡す定数（`KEY = 値` の生テキスト）。 */
export function f6MachineParamsOf(text: string, module: string): Record<string, string> {
  const start = text.indexOf(`module ${module} {`)
  if (start < 0) throw new Error(`module ${module} がありません`)
  const open = text.indexOf("import f6_machine(", start)
  const close = text.indexOf(").*", open)
  if (open < 0 || close < 0) throw new Error(`module ${module} に import f6_machine(...) がありません`)
  const body = text.slice(open + "import f6_machine(".length, close)
  const out: Record<string, string> = {}
  for (const m of body.matchAll(/(\w+)\s*=\s*(Set\([^)]*\)|[\w"]+)/g)) out[m[1] as string] = m[2] as string
  return out
}
