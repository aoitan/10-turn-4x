// M5c F7（formal/f7_ruins_choice.qnt）の定数を TS 側に写したものと、.qnt のソースから f7_machine の定数を読み出す小さなパーサー。
// 値がソースと一致することは tests/mbt/f7-model.test.ts で確かめる。
//
// - 盤面は BOARD_2X6_F5（F7_BOARD = F5_BOARD）と、首都陥落と遺跡踏破の順序用の BOARD_F7_FALL（同じグラフ・首都で、初期の領有と配置だけが違う）。
// - F7_MODEL_CONFIG（formal）は F6_MODEL_CONFIG（= F5_MODEL_CONFIG）そのもの。霧の有無・選択の有無・候補数は機械の定数
//   FOG_ENABLED・RUINS_CHOICE_ENABLED・RUINS_CANDIDATE_COUNT。TS では f6RuleConfig（F5 の照合設定＋霧）に ruinsChoiceEnabled と
//   ruinsCandidateCount = 1 を重ねた RuleConfig にする（DEFAULT_RULE_CONFIG の選択あり・候補数1と同じ）。
// - 観測の選択フェーズの部分（F7PhaseView）の HIDDEN_PHASE_VIEW は、霧ありの進行中の相手側の正規化（M5c-03）。
import type { BoardPreset } from "../../src/core/map-graph.ts"
import { createRuleConfig } from "../../src/core/ruleset.ts"
import type { RuleConfig } from "../../src/core/ruleset.ts"
import type { PlayerId, TechId, TileId } from "../../src/core/types.ts"
import { F5_BOARD, F5_PLAYERS, F5_TECH_IDS, F5_UNIT_IDS } from "./f5-model.ts"
import { f6RuleConfig } from "./f6-model.ts"

export const F7_BOARD = F5_BOARD
export const F7_UNIT_IDS = F5_UNIT_IDS
export const F7_PLAYERS = F5_PLAYERS
export const F7_TECH_IDS = F5_TECH_IDS
/** 形式モデルの F7Phase（宣言順）。TS の Phase に "F7" を前置したもの。 */
export const F7_PHASES = ["F7PlayerTurn", "F7RuinsRewardChoice", "F7GameOver"] as const

/** formal BOARD_F7_FALL: A は首都 0・1・8・10（A0@10・A1@8）、B は首都 11・4・7（B0@4・B1@7）。 */
const FALL_TERRITORY: Readonly<Record<number, PlayerId | null>> = {
  0: "A", 1: "A", 2: null, 3: null, 4: "B", 5: null, 6: null, 7: "B", 8: "A", 9: null, 10: "A", 11: "B",
}
export const BOARD_F7_FALL: BoardPreset = Object.freeze({
  ...F5_BOARD,
  label: "MBT 用 2×6・首都陥落と遺跡踏破（formal BOARD_F7_FALL）",
  initialOwners: new Map(Array.from({ length: 12 }, (_, id): [TileId, PlayerId | null] => [id, FALL_TERRITORY[id] ?? null])),
  initialUnits: Object.freeze({ A0: 10, A1: 8, B0: 4, B1: 7 }),
})

export type F7BoardName = "BOARD_2X6_F5" | "BOARD_F7_FALL"
export function f7BoardOf(name: F7BoardName): BoardPreset {
  return name === "BOARD_F7_FALL" ? BOARD_F7_FALL : F7_BOARD
}

/** 候補（モデルの F7RuinsOption の形。M5c-02: プール1種・候補数1で、従来の遺跡報酬と同じ値）。 */
export type F7Option = { readonly id: string; readonly treasury: number; readonly science: number; readonly heal: number }
export const F7_CANDIDATES: readonly F7Option[] = Object.freeze([Object.freeze({ id: "classic_ruins_cache", treasury: 4, science: 4, heal: 0 })])

/** 観測の選択フェーズの部分（formal F7PhaseView）。 */
export type F7PhaseView = {
  readonly phase: string
  readonly hasPendingChoice: boolean
  readonly pendingTile: number
  readonly candidateCount: number
  readonly candidates: readonly F7Option[]
}
export const F7_HIDDEN_PHASE_VIEW: F7PhaseView = Object.freeze({
  phase: "F7PlayerTurn", hasPendingChoice: false, pendingTile: -1, candidateCount: 0, candidates: Object.freeze([]) as readonly F7Option[],
})

/** インスタンスの RuleConfig（F6 の照合設定＋選択の有無・候補数1）。会心・ファンブルは照合時に1回ずつ差し替えるので 0。 */
export function f7RuleConfig(maxTurns: number, fogEnabled: boolean, choiceEnabled: boolean): RuleConfig {
  return createRuleConfig({ ...f6RuleConfig(maxTurns, fogEnabled), ruinsChoiceEnabled: choiceEnabled, ruinsCandidateCount: 1 })
}

/** f7_mbt（MAX_TURNS = 3・霧あり・選択あり）の RuleConfig。 */
export const F7_MODEL_CONFIG: RuleConfig = f7RuleConfig(3, true, true)

export interface F7Instance {
  /** モジュールを定義しているファイル（リポジトリ相対）。 */
  readonly source: string
  readonly board: F7BoardName
  readonly maxTurns: number
  readonly plottable: readonly string[]
  readonly recruiters: readonly string[]
  readonly unlockers: readonly string[]
  readonly unlockable: readonly TechId[]
  readonly researchers: readonly string[]
  readonly allowCrit: boolean
  readonly allowFumble: boolean
  readonly fogEnabled: boolean
  readonly choiceEnabled: boolean
  readonly trackHistory: boolean
}

const ALL = {
  board: "BOARD_2X6_F5", maxTurns: 3, plottable: F7_UNIT_IDS, recruiters: F7_PLAYERS, unlockers: F7_PLAYERS, unlockable: F7_TECH_IDS,
  researchers: F7_PLAYERS, allowCrit: true, allowFumble: true, trackHistory: false,
} as const
const WITNESS = {
  source: "formal/witnesses/f7_witnesses.qnt", maxTurns: 3, recruiters: [], unlockers: [], unlockable: [], allowCrit: false,
  allowFumble: false, fogEnabled: true, trackHistory: true,
} as const
const GUIDED = { source: "tests/mbt/models/f7_ruins_choice_mbt.qnt", ...ALL } as const

/**
 * TS と照合する f7_machine のインスタンス（どれも TRACK_SNAPSHOT = true・TRAFFIC_CAP = NO_TRAFFIC_CAP・CFG = F7_MODEL_CONFIG・
 * RUINS_CANDIDATE_COUNT = 1）。値はソースと、独立チェッカー scripts/f7-ruins-choice-witness.mjs の F7_INSTANCES（formal のものだけ）に
 * 一致することをテストで確かめる。TLC 全探索用のインスタンス（f7_choice_move など）は MBT のトレースを出さないので照合の対象外。
 */
export const F7_INSTANCES = {
  f7_mbt: { source: "formal/f7_ruins_choice.qnt", ...ALL, fogEnabled: true, choiceEnabled: true },
  f7_witnesses_main: { ...WITNESS, board: "BOARD_2X6_F5", plottable: ["A0", "A1"], researchers: ["A"], choiceEnabled: true },
  f7_witnesses_fall: { ...WITNESS, board: "BOARD_F7_FALL", plottable: ["B0", "B1"], researchers: [], choiceEnabled: true },
  f7_witnesses_nochoice: { ...WITNESS, board: "BOARD_2X6_F5", plottable: ["A1", "B1"], researchers: [], choiceEnabled: false },
  f7_choice_mbt: { ...GUIDED, fogEnabled: true, choiceEnabled: true },
  f7_choice_mbt_nofog: { ...GUIDED, fogEnabled: false, choiceEnabled: true },
  f7_choice_mbt_nochoice: { ...GUIDED, fogEnabled: true, choiceEnabled: false },
} as const satisfies Readonly<Record<string, F7Instance>>
export type F7InstanceName = keyof typeof F7_INSTANCES

/** モジュール `module` が f7_machine に渡す定数（`KEY = 値` の生テキスト）。 */
export function f7MachineParamsOf(text: string, module: string): Record<string, string> {
  const start = text.indexOf(`module ${module} {`)
  if (start < 0) throw new Error(`module ${module} がありません`)
  const open = text.indexOf("import f7_machine(", start)
  const close = text.indexOf(").*", open)
  if (open < 0 || close < 0) throw new Error(`module ${module} に import f7_machine(...) がありません`)
  const body = text.slice(open + "import f7_machine(".length, close)
  const out: Record<string, string> = {}
  for (const m of body.matchAll(/(\w+)\s*=\s*(Set\([^)]*\)|[\w"]+)/g)) out[m[1] as string] = m[2] as string
  return out
}
