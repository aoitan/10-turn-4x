// Issue #10: 意思決定モデル（systemone API: SemIf・Laya・Clef flash など）を対戦相手の席に座らせるアダプタ。
//
// 霧の境界:
//   - このモジュールは EngineState を一切受け取らない・import しない。入力は AiDecisionContext（buildAiDecisionContext の結果）だけで、
//     入口で必ず sanitizeAiDecisionContext を通し、以後は sanitized だけを参照する。
//   - systemone へ送る state は sanitized.observation からの「許可リスト」方式で組み立てる。相手の資金・科学・接続マス・遺跡探索数・
//     紋章（報酬履歴）・お題（捨てお題を含む）・戦支度・見えない部隊・未探索マスの地形/特徴/資源は、観測で秘匿されているかに関わらず読まない。
//   - 自軍のお題も「選んだもの」だけを渡し、捨てたお題（discarded）は渡さない。
//   - criteria（選択肢）は enumerateObservationLegalCommands（観測上の合法手）か、観測だけで動く heuristic プロファイルの方針から作る。
//     未探索マスへの手の説明には地形を書かない（「未探索」とだけ書く）。
//
// 粒度:
//   - a（1行動ごと）: 観測上の合法手をそのまま criteria にする。上限（既定 24 件）を超えたら「①行動主体（部隊／部隊以外）を選ぶ →
//     ②その主体の手を選ぶ」の 2 段で聞く。
//   - b（手番まとめ）: heuristic の各プロファイル（観測だけで判断する decideAiCommand 系）で手番の残りを進める方針と「すぐ手番を終える」を
//     候補プランにして 1 回だけ聞く。説明には各プロファイルの上位行動（rankAiCandidates の上位、観測情報のみ）を載せる。
//     遺跡報酬・お題の選択フェーズは粒度 b でも 1 行動として聞く。
//
// 反則率ゼロ: 返答の choice / probabilities は、渡した criteria のキーに含まれるものしか採らない。応答が壊れていたら、その並び順の
// 結果を捨てて数え、全順で壊れていたら観測 heuristic（balanced）の手（合法手集合に含まれるとき）か手番終了へフォールバックする。
//
// 並び替え: 同じ選択肢を複数の順（元順・逆順・回転）で問い合わせ、順ごとに合法キーへ正規化した確率を平均して最大の手を選ぶ。
// 順ごとの最大の手がすべて一致したかを数え、「並び替えで同じ手を選ぶ割合」として出す。
//
// 接続先とモデル名は環境変数 SYSTEMONE_URL・SYSTEMONE_MODEL だけから読む（ホスト名・トークンをコードに書かない）。
import { AI_PROFILES, rankAiCandidates } from "../../../src/core/ai.ts"
import type { AiCommand, AiDecisionContext, AiProfile } from "../../../src/core/ai.ts"
import { sanitizeAiDecisionContext } from "../../../src/core/ismcts/determinize.ts"
import type { SanitizedAiDecisionContext } from "../../../src/core/ismcts/determinize.ts"
import { enumerateObservationLegalCommands } from "../../../src/core/ismcts/ismcts.ts"
import { getEconomicVictoryTreasury } from "../../../src/core/ruleset.ts"
import type { TileId } from "../../../src/core/types.ts"
import { otherPlayer } from "../../../src/core/types.ts"

// ---- 環境変数 ----

export interface SystemOneEnv {
  /** 末尾のスラッシュを除いたベース URL（`${url}/v1/systemone` を叩く）。 */
  readonly url: string
  readonly model: string
}

export class SystemOneConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "SystemOneConfigError"
  }
}

/** SYSTEMONE_URL・SYSTEMONE_MODEL を読む。未設定・空なら SystemOneConfigError（不足した変数名と設定例を含む）。 */
export function readSystemOneEnv(env: Readonly<Record<string, string | undefined>> = process.env): SystemOneEnv {
  const url = env.SYSTEMONE_URL?.trim() ?? ""
  const model = env.SYSTEMONE_MODEL?.trim() ?? ""
  const missing = [...(url === "" ? ["SYSTEMONE_URL"] : []), ...(model === "" ? ["SYSTEMONE_MODEL"] : [])]
  if (missing.length > 0) {
    throw new SystemOneConfigError(
      `環境変数 ${missing.join("・")} が未設定です。systemone API のベース URL とモデル名を渡してください` +
        `（例: SYSTEMONE_URL=http://<host>:<port> SYSTEMONE_MODEL=<model> node scripts/balance-research/systemone-bench.ts）。`,
    )
  }
  if (!/^https?:\/\//.test(url)) throw new SystemOneConfigError(`SYSTEMONE_URL は http:// か https:// で始めてください（受け取った値の先頭: ${url.slice(0, 8)}…）。`)
  return { url: url.replace(/\/+$/, ""), model }
}

/** CLI 用: 環境変数を読み、未設定なら標準エラーへ理由を出して終了コード 2 で即終了する。 */
export function requireSystemOneEnvOrExit(env: Readonly<Record<string, string | undefined>> = process.env): SystemOneEnv {
  try {
    return readSystemOneEnv(env)
  } catch (e) {
    if (e instanceof SystemOneConfigError) {
      process.stderr.write(`${e.message}\n`)
      process.exit(2)
    }
    throw e
  }
}

// ---- API の型 ----

export interface SystemOneQuestion {
  readonly type: "choice"
  readonly instructions: string
  /** キー → 説明。JSON のキー順が提示順になる。 */
  readonly criteria: Readonly<Record<string, string>>
}

export interface SystemOneRequest {
  readonly model: string
  readonly state: Readonly<Record<string, unknown>>
  readonly questions: { readonly action: SystemOneQuestion }
}

export type Granularity = "a" | "b"

/** 粒度 b の候補プラン: heuristic プロファイルで手番の残りを進めるか、すぐ手番を終える。 */
export type SystemOnePlan = { readonly kind: "profile"; readonly profile: AiProfile } | { readonly kind: "end_turn" }

export interface ChoiceOption {
  readonly key: string
  readonly description: string
  /** 粒度 a・選択フェーズの手。 */
  readonly command?: AiCommand
  /** 粒度 b の方針。 */
  readonly plan?: SystemOnePlan
  /** 2 段フォールバックの 1 段目の行動主体（`global` か部隊 ID）。 */
  readonly group?: string
}

export type QuestionStage = "action" | "actor" | "actor-action" | "plan" | "choice-phase"

export interface BuiltQuestion {
  readonly stage: QuestionStage
  /** 元順の選択肢。request.questions.action.criteria は options.order に従って並べた順。 */
  readonly choices: readonly ChoiceOption[]
  readonly request: SystemOneRequest
  /** 上限超過で選択肢を切り詰めたか（2 段でも上限を超える主体のみ。手番終了は常に残す）。 */
  readonly truncated: boolean
}

export interface BuildOptions {
  readonly model: string
  /** 1 問あたりの選択肢の上限（既定 24）。粒度 a でこれを超えたら 2 段で聞く。 */
  readonly maxChoices?: number
  /** 提示順（元順のインデックスの並び）。省略時は元順。 */
  readonly order?: readonly number[]
  /** 2 段目: 1 段目で選んだ行動主体（`global` か部隊 ID）。 */
  readonly actor?: string
}

export const DEFAULT_MAX_CHOICES = 24
export const GLOBAL_ACTOR = "global"

// ---- 観測からの state ----

const byNumber = (a: number, b: number): number => a - b

/** 公開トポロジー上の最短距離（地形を見ない。全マスの隣接だけ）。 */
function topologyDistances(s: SanitizedAiDecisionContext, from: TileId): ReadonlyMap<TileId, number> {
  const dist = new Map<TileId, number>([[from, 0]])
  const queue: TileId[] = [from]
  for (let i = 0; i < queue.length; i++) {
    const t = queue[i] as TileId
    for (const n of s.topology.neighborsByTile[t] ?? []) {
      if (dist.has(n)) continue
      dist.set(n, (dist.get(t) ?? 0) + 1)
      queue.push(n)
    }
  }
  return dist
}

/**
 * systemone に渡す state。観測からの許可リストで組み立てる（相手の経済・紋章・お題・戦支度、見えない部隊、未探索マスの中身を含めない）。
 */
export function buildObservationState(sanitized: SanitizedAiDecisionContext): Record<string, unknown> {
  const s = sanitized
  const obs = s.observation
  const me = s.player
  const enemy = otherPlayer(me)
  const myEconomy = obs.economy[me]
  const enemyCapital = s.topology.capitals[enemy]
  const toEnemyCapital = topologyDistances(s, enemyCapital)

  const knownTiles: Record<string, unknown>[] = []
  let unexplored = 0
  for (const t of [...s.topology.tileIds].sort(byNumber)) {
    const tile = obs.tiles[t]
    if (tile === undefined || tile.visibility === "Unexplored" || tile.terrain === null) {
      unexplored += 1
      continue
    }
    knownTiles.push({
      id: t,
      seen: tile.visibility === "Visible" ? "now" : "memory",
      terrain: tile.terrain,
      ...(tile.feature !== null ? { feature: tile.feature } : {}),
      ...(tile.capitalOf !== null ? { capitalOf: tile.capitalOf === me ? "me" : "enemy" } : {}),
      ...(tile.snapshot !== null && tile.snapshot.owner !== null ? { owner: tile.snapshot.owner === me ? "me" : "enemy" } : {}),
      ...(tile.snapshot?.hasRoad === true ? { road: true } : {}),
      ...(tile.snapshot !== null && tile.snapshot.facilities.length > 0 ? { facilities: [...tile.snapshot.facilities] } : {}),
      ...(tile.feature === "Ruins" && tile.snapshot !== null ? { ruinsExplored: tile.snapshot.ruinsExplored } : {}),
      distToEnemyCapital: toEnemyCapital.get(t) ?? null,
    })
  }

  const ownUnits = Object.keys(s.ownUnits)
    .sort()
    .map((id) => s.ownUnits[id])
    .filter((u) => u !== undefined && u.hp > 0)
    .map((u) => ({
      id: u.id,
      tile: u.pos,
      hp: u.hp,
      mp: u.mp,
      acted: u.actedThisTurn,
      moved: u.hasMovedThisTurn,
      justRecruited: u.newlyRecruited,
      distToEnemyCapital: toEnemyCapital.get(u.pos) ?? null,
      ...((u.warPrepBonus ?? 0) > 0 ? { warPrepBonus: u.warPrepBonus } : {}),
    }))
  // 見える敵部隊だけ（観測の units に載っているもの）。位置と HP だけを渡し、戦支度・徴兵直後などの付帯情報は渡さない。
  const visibleEnemyUnits = Object.values(obs.units)
    .filter((u) => u.owner === enemy && u.hp > 0)
    .sort((a, b) => a.pos - b.pos)
    .map((u) => ({ id: u.id, tile: u.pos, hp: u.hp }))

  const own = obs.ownObjective ?? null
  return {
    turn: obs.turn,
    maxTurns: s.config.maxTurns,
    me,
    phase: obs.phase,
    myCapital: s.topology.capitals[me],
    enemyCapital,
    me_status: {
      treasury: myEconomy.treasury,
      science: myEconomy.science,
      techs: [...obs.techs[me]],
      remainingSlots: obs.remainingSlots,
      maxSlotsThisTurn: obs.maxSlotsThisTurn,
      connectedTiles: myEconomy.connectedTiles.length,
      economicConnectedTiles: obs.economicConnectedCounts[me],
      defeatedEnemies: obs.defeatedEnemyCount[me],
      ...(own !== null && own.chosen !== null ? { objective: { title: own.chosen.title, summary: own.chosen.summary, completed: own.completed } } : {}),
    },
    // 相手について渡すのは公開情報（取得済み技術と撃破数）だけ。資金・科学・接続・報酬履歴・お題は渡さない。
    enemy_public: {
      techs: [...obs.techs[enemy]],
      defeatedEnemies: obs.defeatedEnemyCount[enemy],
    },
    board: { knownTiles, unexploredTileCount: unexplored },
    myUnits: ownUnits,
    visibleEnemyUnits,
  }
}

/** 勝ち方の一行（公開設定だけから作る）。 */
export function buildInstructions(sanitized: SanitizedAiDecisionContext, stage: QuestionStage): string {
  const c = sanitized.config
  const me = sanitized.player
  const win =
    `勝ち方: 敵首都を占領すれば即勝利。接続 ${c.economicVictoryTiles} マスと国庫 ${getEconomicVictoryTreasury(c, me)} で経済勝利、` +
    `中世（Medieval）解禁で科学勝利。${c.maxTurns} ターン終了時は VP で決まる。あなたは勢力 ${me}。`
  const ask: Readonly<Record<QuestionStage, string>> = {
    action: "今打つべき手を選べ。",
    actor: "次に動かす主体を選べ（部隊か、研究・徴兵などの全体行動）。",
    "actor-action": "選んだ主体の手を選べ。",
    plan: "この手番の残りをどの方針で進めるか選べ。",
    "choice-phase": "提示された候補から1つ選べ。",
  }
  return `${win} ${ask[stage]}`
}

// ---- 選択肢 ----

/** 手の安定キー（criteria のキー）。 */
export function commandKey(cmd: AiCommand): string {
  switch (cmd.kind) {
    case "StepMove":
      return `move_${cmd.unitId}_to_${cmd.toTile}`
    case "MeleeAttack":
      return `melee_${cmd.unitId}_at_${cmd.targetTile}`
    case "RangedAttack":
      return `ranged_${cmd.unitId}_at_${cmd.targetTile}`
    case "BuildFacility":
      return `build_${cmd.unitId}_${cmd.facility}`
    case "Recruit":
      return cmd.targetTile === undefined ? "recruit" : `recruit_at_${cmd.targetTile}`
    case "UnlockTech":
      return `tech_${cmd.tech}`
    case "AdditionalResearch":
      return "research_extra"
    case "ChooseRuinsReward":
      return `ruins_${cmd.choiceIndex}`
    case "ChooseObjective":
      return `objective_${cmd.choiceIndex}`
    case "EndPlayerTurn":
      return "end_turn"
  }
}

function actorOf(cmd: AiCommand): string {
  return "unitId" in cmd ? cmd.unitId : GLOBAL_ACTOR
}

/** 手の説明（観測だけから。未探索マスは地形を書かない）。 */
export function describeCommand(cmd: AiCommand, sanitized: SanitizedAiDecisionContext): string {
  const obs = sanitized.observation
  const me = sanitized.player
  const enemyCapital = sanitized.topology.capitals[otherPlayer(me)]
  const dist = topologyDistances(sanitized, enemyCapital)
  const tileText = (t: TileId): string => {
    const tile = obs.tiles[t]
    const parts = [`マス${t}`]
    if (tile === undefined || tile.visibility === "Unexplored" || tile.terrain === null) parts.push("未探索")
    else {
      parts.push(tile.terrain === "Sea" ? "海" : tile.terrain === "Mountain" ? "山" : `陸/${tile.feature ?? "?"}`)
      if (tile.capitalOf !== null) parts.push(tile.capitalOf === me ? "自首都" : "敵首都")
      if (tile.snapshot?.owner != null) parts.push(tile.snapshot.owner === me ? "自領" : "敵領")
    }
    parts.push(`敵首都まで${dist.get(t) ?? "?"}`)
    return parts.join("・")
  }
  switch (cmd.kind) {
    case "StepMove":
      return `部隊${cmd.unitId}が${tileText(cmd.toTile)}へ1歩進む`
    case "MeleeAttack":
      return `部隊${cmd.unitId}が${tileText(cmd.targetTile)}の敵を近接攻撃する`
    case "RangedAttack":
      return `部隊${cmd.unitId}が${tileText(cmd.targetTile)}の敵を遠隔攻撃する`
    case "BuildFacility":
      return `部隊${cmd.unitId}のいる自領に${cmd.facility === "Economic" ? "経済" : cmd.facility === "Science" ? "科学" : "防衛"}施設を建てる`
    case "Recruit":
      return cmd.targetTile === undefined ? "首都で徴兵する" : `${tileText(cmd.targetTile)}で徴兵する`
    case "UnlockTech":
      return `技術 ${cmd.tech} を解禁する`
    case "AdditionalResearch":
      return "資金を払って追加研究する"
    case "ChooseRuinsReward": {
      const option = obs.pendingRuinsChoice?.candidates[cmd.choiceIndex]
      return `遺跡報酬「${option?.label ?? `候補${cmd.choiceIndex}`}」を選ぶ`
    }
    case "ChooseObjective": {
      const card = obs.pendingObjectiveChoice?.candidates[cmd.choiceIndex]
      return card === undefined ? `お題候補${cmd.choiceIndex}を選ぶ` : `お題「${card.title}」（${card.summary}、+${card.vpBonus}VP）を選ぶ`
    }
    case "EndPlayerTurn":
      return "手番を終える"
  }
}

const PROFILE_LABEL: Readonly<Record<AiProfile, string>> = {
  balanced: "均衡",
  aggressive: "攻撃（敵首都を狙う）",
  science: "科学",
  economic: "経済",
  naval: "海軍",
  naval_hybrid: "海軍＋陸",
}

function asAiContext(s: SanitizedAiDecisionContext): AiDecisionContext {
  return s
}

/** 粒度 b の候補プラン（観測 heuristic の各プロファイル＋すぐ手番終了）。 */
export function buildPlanChoices(sanitized: SanitizedAiDecisionContext, topActions = 3): ChoiceOption[] {
  const out: ChoiceOption[] = []
  for (const profile of AI_PROFILES) {
    const ranked = rankAiCandidates(asAiContext(sanitized), profile).slice(0, topActions)
    const tops = ranked.map((d) => describeCommand(d.command, sanitized)).join(" / ")
    out.push({
      key: `plan_${profile}`,
      description: `${PROFILE_LABEL[profile]}方針で手番の残りを進める（今の上位手: ${tops}）`,
      plan: { kind: "profile", profile },
    })
  }
  out.push({ key: "plan_end_turn", description: "何もせずすぐ手番を終える", plan: { kind: "end_turn" } })
  return out
}

function commandChoices(sanitized: SanitizedAiDecisionContext, legal: readonly AiCommand[]): ChoiceOption[] {
  return legal.map((command) => ({ key: commandKey(command), description: describeCommand(command, sanitized), command }))
}

function actorChoices(sanitized: SanitizedAiDecisionContext, legal: readonly AiCommand[]): ChoiceOption[] {
  const groups = new Map<string, AiCommand[]>()
  for (const c of legal) {
    const a = actorOf(c)
    groups.set(a, [...(groups.get(a) ?? []), c])
  }
  const actors = [...groups.keys()].sort((x, y) => (x === GLOBAL_ACTOR ? 1 : y === GLOBAL_ACTOR ? -1 : x < y ? -1 : x > y ? 1 : 0))
  return actors.map((actor) => {
    const cmds = groups.get(actor) ?? []
    if (actor === GLOBAL_ACTOR) {
      return { key: "actor_global", group: actor, description: `部隊以外の行動（研究・徴兵・手番終了など）${cmds.length}件` }
    }
    const u = sanitized.ownUnits[actor]
    const kinds = [...new Set(cmds.map((c) => c.kind))].join("・")
    return {
      key: `actor_${actor}`,
      group: actor,
      description: `部隊${actor}（マス${u?.pos ?? "?"}・HP${u?.hp ?? "?"}・移動力${u?.mp ?? "?"}）を動かす: ${cmds.length}件（${kinds}）`,
    }
  })
}

function truncateKeepingEnd(choices: readonly ChoiceOption[], max: number): { choices: ChoiceOption[]; truncated: boolean } {
  if (choices.length <= max) return { choices: [...choices], truncated: false }
  const end = choices.find((c) => c.key === "end_turn")
  const rest = choices.filter((c) => c.key !== "end_turn").slice(0, end === undefined ? max : max - 1)
  return { choices: end === undefined ? rest : [...rest, end], truncated: true }
}

function orderedCriteria(choices: readonly ChoiceOption[], order: readonly number[] | undefined): Record<string, string> {
  const idx = order ?? choices.map((_, i) => i)
  if (idx.length !== choices.length || new Set(idx).size !== choices.length || idx.some((i) => i < 0 || i >= choices.length)) {
    throw new RangeError(`並び順 ${JSON.stringify(idx)} は選択肢 ${choices.length} 件の置換ではない`)
  }
  const criteria: Record<string, string> = {}
  for (const i of idx) {
    const c = choices[i] as ChoiceOption
    criteria[c.key] = c.description
  }
  return criteria
}

/**
 * systemone への 1 問を組み立てる。sanitizedContext は AiDecisionContext でもよい（入口で必ずサニタイズする）。
 * - 選択フェーズ（遺跡報酬・お題）は粒度に関わらず候補をそのまま聞く。
 * - 粒度 a: 観測上の合法手。上限超過なら actor 未指定で 1 段目（主体）、actor 指定で 2 段目（主体の手）。
 * - 粒度 b: プラン候補。
 */
export function buildSystemOneRequest(
  sanitizedContext: AiDecisionContext | SanitizedAiDecisionContext,
  granularity: Granularity,
  options: BuildOptions,
): BuiltQuestion {
  const s = sanitizeAiDecisionContext(sanitizedContext)
  const max = Math.max(2, options.maxChoices ?? DEFAULT_MAX_CHOICES)
  const legal = enumerateObservationLegalCommands(s)
  const phase = s.observation.phase
  let stage: QuestionStage
  let choices: ChoiceOption[]
  let truncated = false
  if (phase === "RuinsRewardChoice" || phase === "ObjectiveChoice") {
    stage = "choice-phase"
    choices = commandChoices(s, legal)
  } else if (granularity === "b") {
    stage = "plan"
    choices = buildPlanChoices(s)
  } else if (options.actor !== undefined) {
    stage = "actor-action"
    const r = truncateKeepingEnd(commandChoices(s, legal.filter((c) => actorOf(c) === options.actor)), max)
    choices = r.choices
    truncated = r.truncated
  } else if (legal.length <= max) {
    stage = "action"
    choices = commandChoices(s, legal)
  } else {
    stage = "actor"
    const r = truncateKeepingEnd(actorChoices(s, legal), max)
    choices = r.choices
    truncated = r.truncated
  }
  const request: SystemOneRequest = {
    model: options.model,
    state: buildObservationState(s),
    questions: { action: { type: "choice", instructions: buildInstructions(s, stage), criteria: orderedCriteria(choices, options.order) } },
  }
  return { stage, choices, request, truncated }
}

// ---- 並び順 ----

/** 問い合わせる並び順。1 = 元順、2 = 元順＋逆順、3 以上は回転を足す。 */
export function permutationOrders(n: number, count: number): number[][] {
  const base = Array.from({ length: n }, (_, i) => i)
  const out: number[][] = [base]
  if (count >= 2 && n >= 2) out.push([...base].reverse())
  for (let k = 1; out.length < count && k < n; k++) {
    const rot = [...base.slice(k), ...base.slice(0, k)]
    if (!out.some((o) => o.every((v, i) => v === rot[i]))) out.push(rot)
  }
  return out
}

// ---- 問い合わせ ----

export type FetchLike = (input: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{
  readonly ok: boolean
  readonly status: number
  json(): Promise<unknown>
}>

/** 対局を通した計測値（decideViaSystemOne が加算する）。 */
export interface SystemOneStats {
  /** 盤面上の判断の回数（2 段は 1 回と数える）。 */
  decisions: number
  /** 投げた問い（1 段・2 段目それぞれ 1 問）。 */
  questions: number
  httpCalls: number
  /** 並び替えを 2 順以上で聞いた問いの数と、そのうち全順の最大の手が一致した数。 */
  permutedQuestions: number
  permutationAgreements: number
  /** HTTP エラー・タイムアウト・壊れた応答・criteria 外のキーだけの応答（順ごと）。 */
  invalidResponses: number
  /** 全順で有効な応答が得られず heuristic / 手番終了へ逃がした判断。 */
  fallbacks: number
  twoStageDecisions: number
  truncatedQuestions: number
  /** 判断ごとの所要時間（ms、全順・全段込み）。 */
  decisionMs: number[]
}

export function createSystemOneStats(): SystemOneStats {
  return {
    decisions: 0,
    questions: 0,
    httpCalls: 0,
    permutedQuestions: 0,
    permutationAgreements: 0,
    invalidResponses: 0,
    fallbacks: 0,
    twoStageDecisions: 0,
    truncatedQuestions: 0,
    decisionMs: [],
  }
}

export interface DecideOptions {
  readonly env: SystemOneEnv
  /** 既定は globalThis.fetch。テストではモックを渡す。 */
  readonly fetchImpl?: FetchLike
  /** 並び替えの順の数（既定 2: 元順＋逆順）。 */
  readonly permutations?: number
  readonly maxChoices?: number
  /** 1 リクエストのタイムアウト（ms、既定 60000）。 */
  readonly timeoutMs?: number
  readonly stats?: SystemOneStats
  readonly nowMs?: () => number
}

export type SystemOneDecision =
  | { readonly kind: "command"; readonly command: AiCommand; readonly key: string; readonly fallback: boolean }
  | { readonly kind: "plan"; readonly plan: SystemOnePlan; readonly key: string; readonly fallback: boolean }

export interface QuestionResult {
  /** 平均確率が最大のキー（null は全順で無効）。 */
  readonly key: string | null
  readonly averaged: Readonly<Record<string, number>>
  /** 順ごとの最大のキー（無効な順は null）。 */
  readonly perOrderArgmax: readonly (string | null)[]
  /** 2 順以上が有効で全一致なら true、不一致なら false、比べられなければ null。 */
  readonly agreement: boolean | null
}

/** 応答から、渡したキーだけに正規化した確率を取り出す（無効なら null）。 */
export function extractProbabilities(response: unknown, keys: readonly string[]): Record<string, number> | null {
  if (typeof response !== "object" || response === null) return null
  const action = (response as { answers?: { action?: unknown } }).answers?.action
  if (typeof action !== "object" || action === null) return null
  const probs = (action as { probabilities?: unknown }).probabilities
  const out: Record<string, number> = {}
  let sum = 0
  if (typeof probs === "object" && probs !== null) {
    for (const k of keys) {
      const v = (probs as Record<string, unknown>)[k]
      if (typeof v === "number" && Number.isFinite(v) && v > 0) {
        out[k] = v
        sum += v
      }
    }
  }
  if (sum > 0) {
    for (const k of Object.keys(out)) out[k] = (out[k] as number) / sum
    return out
  }
  // probabilities が使えなければ choice（渡したキーのときだけ）を確率 1 とみなす。
  const choice = (action as { choice?: unknown }).choice
  if (typeof choice === "string" && keys.includes(choice)) return { [choice]: 1 }
  return null
}

function argmax(probs: Readonly<Record<string, number>>, keysInOriginalOrder: readonly string[]): string | null {
  let best: string | null = null
  let bestP = -1
  for (const k of keysInOriginalOrder) {
    const p = probs[k] ?? 0
    if (p > bestP) {
      best = k
      bestP = p
    }
  }
  return bestP > 0 ? best : null
}

async function postSystemOne(request: SystemOneRequest, options: DecideOptions): Promise<unknown> {
  const fetchImpl: FetchLike = options.fetchImpl ?? (globalThis.fetch as unknown as FetchLike)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 60000)
  try {
    const res = await fetchImpl(`${options.env.url}/v1/systemone`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
      signal: controller.signal,
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

/** 1 問を複数の並び順で聞き、確率を平均する。 */
export async function askWithPermutations(
  context: AiDecisionContext | SanitizedAiDecisionContext,
  granularity: Granularity,
  options: DecideOptions,
  actor?: string,
): Promise<{ readonly question: BuiltQuestion; readonly result: QuestionResult }> {
  const stats = options.stats
  const base = buildSystemOneRequest(context, granularity, {
    model: options.env.model,
    ...(options.maxChoices !== undefined ? { maxChoices: options.maxChoices } : {}),
    ...(actor !== undefined ? { actor } : {}),
  })
  const keys = base.choices.map((c) => c.key)
  const orders = permutationOrders(base.choices.length, Math.max(1, options.permutations ?? 2))
  const sum: Record<string, number> = {}
  const perOrderArgmax: (string | null)[] = []
  let valid = 0
  for (const order of orders) {
    const q = buildSystemOneRequest(context, granularity, {
      model: options.env.model,
      order,
      ...(options.maxChoices !== undefined ? { maxChoices: options.maxChoices } : {}),
      ...(actor !== undefined ? { actor } : {}),
    })
    let probs: Record<string, number> | null = null
    if (stats) stats.httpCalls += 1
    try {
      probs = extractProbabilities(await postSystemOne(q.request, options), keys)
    } catch {
      probs = null
    }
    if (probs === null) {
      if (stats) stats.invalidResponses += 1
      perOrderArgmax.push(null)
      continue
    }
    valid += 1
    for (const k of keys) sum[k] = (sum[k] ?? 0) + (probs[k] ?? 0)
    perOrderArgmax.push(argmax(probs, keys))
  }
  const averaged: Record<string, number> = {}
  if (valid > 0) for (const k of keys) averaged[k] = (sum[k] ?? 0) / valid
  const validArg = perOrderArgmax.filter((k): k is string => k !== null)
  const agreement = validArg.length >= 2 ? validArg.every((k) => k === validArg[0]) : null
  if (stats) {
    stats.questions += 1
    if (base.truncated) stats.truncatedQuestions += 1
    if (agreement !== null) {
      stats.permutedQuestions += 1
      if (agreement) stats.permutationAgreements += 1
    }
  }
  return { question: base, result: { key: valid > 0 ? argmax(averaged, keys) : null, averaged, perOrderArgmax, agreement } }
}

/** 応答が全順で使えなかったときの手: 観測 heuristic（balanced）の手が合法手集合にあればそれ、なければ手番終了か先頭。 */
function fallbackCommand(s: SanitizedAiDecisionContext, legal: readonly AiCommand[]): AiCommand {
  const keys = new Set(legal.map(commandKey))
  const h = rankAiCandidates(asAiContext(s), "balanced")[0]?.command
  if (h !== undefined && keys.has(commandKey(h))) return h
  return legal.find((c) => c.kind === "EndPlayerTurn") ?? (legal[0] as AiCommand)
}

/**
 * systemone に手を選ばせる。粒度 a（と選択フェーズ）は合法手、粒度 b は方針を返す。
 * 返す手・方針は必ず渡した criteria のキーに対応するもの（応答の未知キーは無視する）。
 */
export async function decideViaSystemOne(
  context: AiDecisionContext | SanitizedAiDecisionContext,
  granularity: Granularity,
  options: DecideOptions,
): Promise<SystemOneDecision> {
  const now = options.nowMs ?? (() => performance.now())
  const t0 = now()
  const stats = options.stats
  const s = sanitizeAiDecisionContext(context)
  const legal = enumerateObservationLegalCommands(s)
  const finish = (d: SystemOneDecision): SystemOneDecision => {
    if (stats) {
      stats.decisions += 1
      stats.decisionMs.push(now() - t0)
      if (d.fallback) stats.fallbacks += 1
    }
    return d
  }
  if (legal.length === 0) throw new Error("観測上の合法手がない（手番側でないか決着済み）")

  const first = await askWithPermutations(s, granularity, options)
  const pick = (q: BuiltQuestion, key: string | null): ChoiceOption | undefined =>
    key === null ? undefined : q.choices.find((c) => c.key === key)
  const chosen = pick(first.question, first.result.key)

  if (first.question.stage === "plan") {
    if (chosen?.plan !== undefined) return finish({ kind: "plan", plan: chosen.plan, key: chosen.key, fallback: false })
    return finish({ kind: "plan", plan: { kind: "profile", profile: "balanced" }, key: "plan_balanced", fallback: true })
  }
  if (first.question.stage === "actor") {
    if (stats) stats.twoStageDecisions += 1
    if (chosen?.group !== undefined) {
      const second = await askWithPermutations(s, granularity, options, chosen.group)
      const c2 = pick(second.question, second.result.key)
      if (c2?.command !== undefined) return finish({ kind: "command", command: c2.command, key: c2.key, fallback: false })
    }
    const fb = fallbackCommand(s, legal)
    return finish({ kind: "command", command: fb, key: commandKey(fb), fallback: true })
  }
  if (chosen?.command !== undefined) return finish({ kind: "command", command: chosen.command, key: chosen.key, fallback: false })
  const fb = fallbackCommand(s, legal)
  return finish({ kind: "command", command: fb, key: commandKey(fb), fallback: true })
}

/** 計測値の要約（ベンチの表に使う）。 */
export function summarizeStats(stats: SystemOneStats): { meanMs: number; agreementRate: number | null } {
  const ms = stats.decisionMs
  return {
    meanMs: ms.length === 0 ? Number.NaN : ms.reduce((a, b) => a + b, 0) / ms.length,
    agreementRate: stats.permutedQuestions === 0 ? null : stats.permutationAgreements / stats.permutedQuestions,
  }
}

