// 1 条件（＝表の 1 行・1 セル）ぶんの試合を回し、局ごとの最小記録を返す。worker からも本体からも呼べる。
// 集計と表の整形は各スクリプト側で行う（局の順序を保つので、逐次版と同じ結果になる）。
const R = new URL("../../../src", import.meta.url).pathname
const { playSimMatch } = await import(`${R}/sim/policies.ts`)
const { applyAiCommand, createVariantConfig } = await import(`${R}/sim/actions.ts`)
const { createInitialState } = await import(`${R}/core/engine.ts`)
const { getSimBoardPreset } = await import(`${R}/sim/experimental-boards.ts`)

type Side = "A" | "B"
type AnyState = any

/** 文明ボーナス（初期状態の書き換え）。名前で指定する（worker に関数は渡せないため）。 */
export const CIVS: Record<string, (s: AnyState, p: Side) => AnyState> = {
  無印: (s) => s,
  商業_資金8: (s, p) => ({ ...s, treasury: { ...s.treasury, [p]: s.treasury[p] + 8 } }),
  学術_科学5: (s, p) => ({ ...s, science: { ...s.science, [p]: s.science[p] + 5 } }),
  精鋭_HP1: (s, p) => ({
    ...s,
    units: Object.fromEntries(Object.entries(s.units).map(([id, u]: [string, any]) => [id, u.owner === p ? { ...u, hp: u.hp + 1 } : u])),
  }),
}

export interface CellSpec {
  readonly board: string
  readonly overrides: Record<string, unknown>
  readonly n: number
  readonly seedBase?: number
  /** 局の番号の開始（並列化で条件を塊に分けるときに使う）。シードと mix の割り振りは局の番号で決まる。 */
  readonly start?: number
  readonly policyA?: "heuristic" | "noisy-heuristic" | "mcts-fullinfo" | "ismcts"
  readonly policyB?: "heuristic" | "noisy-heuristic" | "mcts-fullinfo" | "ismcts"
  /** 両者同じ性格。"mix" は偶数局で A、奇数局で B を攻撃型にし、相手はバランス型。 */
  readonly profile?: "balanced" | "aggressive" | "science" | "economic" | "mix"
  readonly civA?: string
  readonly civB?: string
  /** 指定すると、局の番号から導出した独立の探索シード（実局 seed と切り離す）を playSimMatch に渡す。未指定なら従来どおり。 */
  readonly searchSeedBase?: number
  /** 撃破数と「敵首都の隣まで行けたか」を測る（棋譜を再生するので遅い）。 */
  readonly track?: boolean
}

export interface GameRecord {
  readonly winner: string
  readonly reason: string
  readonly turns: number
  readonly attacks: number
  /** mix のとき、攻撃型だった側（A/B）。 */
  readonly aggSide: Side | null
  readonly bothMedieval: boolean
  readonly kills: number
  readonly nearFoeCapital: boolean
}

export function runCell(spec: CellSpec): GameRecord[] {
  const seedBase = spec.seedBase ?? 20261205
  const profile = spec.profile ?? "balanced"
  const variant = { id: "cell", group: "baseline", label: "cell", description: "", fogEnabled: true, configOverrides: spec.overrides }
  const civA = CIVS[spec.civA ?? "無印"]
  const civB = CIVS[spec.civB ?? "無印"]
  if (civA === undefined || civB === undefined) throw new Error(`未知の文明: ${spec.civA} / ${spec.civB}`)
  const preset = getSimBoardPreset(spec.board)
  const out: GameRecord[] = []
  const start = spec.start ?? 0
  for (let i = start; i < start + spec.n; i++) {
    const seed = seedBase + i
    const aggA = i % 2 === 0
    const profileA = profile === "mix" ? (aggA ? "aggressive" : "balanced") : profile
    const profileB = profile === "mix" ? (aggA ? "balanced" : "aggressive") : profile
    const r = playSimMatch({
      boardId: spec.board,
      variant,
      seed,
      ...(spec.searchSeedBase !== undefined ? { searchSeed: (Math.imul(i + 1, 0x9e3779b1) ^ spec.searchSeedBase) >>> 0 } : {}),
      policyA: spec.policyA ?? "noisy-heuristic",
      policyB: spec.policyB ?? "noisy-heuristic",
      profileA,
      profileB,
      transformInitialState: spec.civA || spec.civB ? (s: AnyState) => civB(civA(s, "A"), "B") : undefined,
    })
    let kills = 0
    let near = false
    if (spec.track) {
      let s = createInitialState(spec.board, createVariantConfig(spec.overrides, true, seed), preset)
      if (spec.civA || spec.civB) s = civB(civA(s, "A"), "B")
      for (const cmd of r.commands) {
        s = applyAiCommand(s, cmd).state
        if (near) continue
        for (const [id, u] of Object.entries(s.units) as [string, any][]) {
          if (u.hp <= 0) continue
          const foeCapital = id.startsWith("A") ? preset.capitals.B : preset.capitals.A
          if (u.pos === foeCapital || preset.graph.isAdjacent(u.pos, foeCapital)) {
            near = true
            break
          }
        }
      }
      kills = s.defeatedEnemyCount.A + s.defeatedEnemyCount.B
    }
    out.push({
      winner: r.winner,
      reason: r.victoryReason,
      turns: r.turns,
      attacks: r.commands.filter((c: any) => c.kind === "MeleeAttack" || c.kind === "RangedAttack").length,
      aggSide: profile === "mix" ? (aggA ? "A" : "B") : null,
      bothMedieval: r.techsUnlocked.A.includes("Medieval") && r.techsUnlocked.B.includes("Medieval"),
      kills,
      nearFoeCapital: near,
    })
  }
  return out
}

/** 局の記録を、逐次版と同じ順（局の順）で集計する。reasons はキーの初出順を保つ。 */
export function summarize(games: readonly GameRecord[]) {
  const reasons: Record<string, number> = {}
  let aWin = 0, turns = 0, attacks = 0, kills = 0, near = 0, aggWin = 0, bothMedieval = 0
  for (const g of games) {
    reasons[g.reason] = (reasons[g.reason] ?? 0) + 1
    if (g.winner === "WinnerA") aWin++
    turns += g.turns
    attacks += g.attacks
    kills += g.kills
    if (g.nearFoeCapital) near++
    if (g.aggSide !== null && g.winner === `Winner${g.aggSide}`) aggWin++
    if (g.bothMedieval) bothMedieval++
  }
  const n = games.length
  const pct = (k: string) => `${((100 * (reasons[k] ?? 0)) / n).toFixed(0)}%`
  return { n, reasons, aWin, turns, attacks, kills, near, aggWin, bothMedieval, pct }
}
