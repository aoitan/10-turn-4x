// T02c: 配置・配列・プロット順・プレイヤーID・部隊IDの順列に対して、解決結果が変わらないこと。
// 入力の並べ方（オブジェクトのキー順・配列順・同じ勢力の部隊の呼び名）が結果を左右しないことを、全コマンド組で確かめる。
import { describe, expect, it } from "vitest"
import { resolveFullTurn, swapPlayersState } from "../../src/core/engine.ts"
import type { EngineState } from "../../src/core/engine.ts"
import type { GameEvent } from "../../src/core/events.ts"
import { getBoardPreset } from "../../src/core/map-graph.ts"
import { BOARD_IDS, UNIT_IDS } from "../../src/core/types.ts"
import type { BoardId, SlotCommand, TileState, TurnPlot, UnitId, UnitState } from "../../src/core/types.ts"
import { validateTurnPlot } from "../../src/core/validation.ts"
import {
  GONE,
  NO,
  candidateCommands,
  contextOf,
  createLcg,
  go,
  initialUnitsOf,
  placed,
  plan,
  plottingState,
  swapContext,
  swapIds,
  swapTiles,
  swapUnits,
  swapWinner,
  swapCommand,
} from "./helpers/core-fixtures.ts"

type Units = Record<UnitId, UnitState>

function play(state: EngineState, plots: TurnPlot): { state: EngineState; events: readonly GameEvent[] } {
  const result = resolveFullTurn(state, plots)
  if (!result.ok) throw new Error(`拒否された: ${JSON.stringify(result.rejections)}`)
  return result
}

/** 枠2は、枠1と別の部隊のコマンドを固定の疑似乱数で選ぶ（1部隊1ターン1コマンド）。 */
function twoSlotPlots(state: EngineState, a1: SlotCommand, b1: SlotCommand, pick: () => number): TurnPlot {
  const second = (player: "A" | "B", first: SlotCommand): SlotCommand => {
    const used = first.type === "Move" ? first.unitId : null
    const pool = candidateCommands(state.context, state.units, player).filter(
      (c) => c.type === "NoCommand" || c.unitId !== used,
    )
    return pool[Math.floor(pick() * pool.length)]
  }
  return plan([a1, second("A", a1)], [b1, second("B", b1)])
}

/** 初期配置（HP 4 と 2）と、乱闘になりやすい配置から、検査する状態の一覧を作る。 */
function scenarios(boardId: BoardId): { name: string; state: EngineState }[] {
  const context = contextOf(boardId)
  const list = [4, 2].map((hp) => ({
    name: `${boardId} 初期配置 HP${hp}`,
    state: plottingState(context, initialUnitsOf(context.board, hp)),
  }))
  if (boardId === "linear7") {
    list.push({ name: "linear7 中央の乱戦", state: plottingState(context, placed([2, 4], [3, 4], [4, 2], GONE)) })
  }
  if (boardId === "grid2x4_square4" || boardId === "grid2x4_hex") {
    list.push({ name: `${boardId} 中央の乱戦`, state: plottingState(context, placed([6, 4], [2, 4], [4, 4], [5, 2])) })
  }
  return list
}

/** 同じ勢力の部隊の呼び名だけを入れ替える（A0↔A1、B0↔B1）。 */
const relabel = (id: UnitId, ...pairs: readonly (readonly [UnitId, UnitId])[]): UnitId => {
  for (const [x, y] of pairs) {
    if (id === x) return y
    if (id === y) return x
  }
  return id
}

describe("core/permutation: 入力の並べ方に依存しない（P-08）", () => {
  it("keyOrderIndependentTest: 予約のキー順（B→A）・部隊表のキー順・行動済みの並びを変えても、状態もイベント列も同じ", () => {
    for (const boardId of BOARD_IDS) {
      for (const { name, state } of scenarios(boardId)) {
        const pick = createLcg(7)
        const acted = state.actedThisTurn
        const reversedUnits = Object.fromEntries([...UNIT_IDS].reverse().map((id) => [id, state.units[id]])) as Units
        const shuffled: EngineState = { ...state, units: reversedUnits, actedThisTurn: [...acted].reverse() }
        for (const a of candidateCommands(state.context, state.units, "A")) {
          for (const b of candidateCommands(state.context, state.units, "B")) {
            const plots = twoSlotPlots(state, a, b, pick)
            const reversedKeys: TurnPlot = { B: plots.B, A: plots.A }
            const base = play(state, plots)
            const other = play(shuffled, reversedKeys)
            expect(other.state, name).toEqual(base.state)
            expect(other.events, name).toEqual(base.events)
          }
        }
      }
    }
  })

  it("rejectionIndependentOfPlayerOrderTest: 検証は勢力の処理順に依存せず、片方の不備がもう片方の判定を変えない（P-02）", () => {
    const context = contextOf("linear7")
    const state = plottingState(context, initialUnitsOf(context.board))
    const bad = [go("A0", [2]), go("A0", [2])]
    const good = [go("B0", [4]), NO]
    expect(validateTurnPlot(state, "A", bad)).toMatchObject({ ok: false, reason: "DuplicateUnitInTurn" })
    expect(validateTurnPlot(state, "B", good)).toEqual({ ok: true })
    // 勢力を逆にした予約の取り違え（A の予約を B として出す）は NotOwnUnit。
    expect(validateTurnPlot(state, "B", [go("A0", [2]), NO])).toMatchObject({ ok: false, reason: "NotOwnUnit" })
    expect(validateTurnPlot(state, "A", good)).toMatchObject({ ok: false, reason: "NotOwnUnit" })
    // 勢力ごとの結果は、もう片方の予約を変えても変わらない。
    for (const other of [bad, good, [NO, NO]]) {
      expect(validateTurnPlot(state, "A", [NO, NO])).toEqual({ ok: true })
      expect(validateTurnPlot(state, "B", other).ok).toBe(other !== bad)
    }
  })
})

describe("core/permutation: 同じ勢力の部隊の呼び名の入れ替え", () => {
  // 部隊の呼び名（A0 と A1）は、入れ替えても結果が同じ呼び名の入れ替えになる。配列の並びは UNIT_IDS 順なので、集合として比べる。
  const canonical = (value: unknown, pairs: readonly (readonly [UnitId, UnitId])[]): unknown => {
    if (typeof value === "string") return (UNIT_IDS as readonly string[]).includes(value) ? relabel(value as UnitId, ...pairs) : value
    if (Array.isArray(value)) {
      return value.map((v) => canonical(v, pairs)).sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y)))
    }
    if (typeof value === "object" && value !== null) {
      return Object.fromEntries(
        Object.entries(value)
          .map(([k, v]): [string, unknown] => [
            (UNIT_IDS as readonly string[]).includes(k) ? relabel(k as UnitId, ...pairs) : k,
            canonical(v, pairs),
          ])
          .sort(([x], [y]) => x.localeCompare(y)),
      )
    }
    return value
  }
  const withoutSeq = (events: readonly GameEvent[], pairs: readonly (readonly [UnitId, UnitId])[]): unknown[] =>
    events
      .map((e) => canonical({ ...e, seq: 0 }, pairs))
      .sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y)))

  const relabelState = (state: EngineState, pairs: readonly (readonly [UnitId, UnitId])[]): EngineState => ({
    ...state,
    units: Object.fromEntries(
      UNIT_IDS.map((id) => {
        const source = state.units[relabel(id, ...pairs)]
        return [id, { ...source, id }]
      }),
    ) as Units,
  })
  const relabelCommand = (c: SlotCommand, pairs: readonly (readonly [UnitId, UnitId])[]): SlotCommand =>
    c.type === "NoCommand" ? c : { ...c, unitId: relabel(c.unitId, ...pairs) }

  const PAIRINGS: readonly (readonly (readonly [UnitId, UnitId])[])[] = [
    [["A0", "A1"]],
    [["B0", "B1"]],
    [["A0", "A1"], ["B0", "B1"]],
  ]

  it("unitRelabelTest: 同じ勢力の2部隊の呼び名を入れ替えて同じ配置・同じ予約で解決すると、結果も呼び名の入れ替えだけ違う", () => {
    for (const boardId of BOARD_IDS) {
      for (const { name, state } of scenarios(boardId)) {
        for (const pairs of PAIRINGS) {
          const relabeled = relabelState(state, pairs)
          expect(relabeled.units, name).not.toEqual(state.units)
          const pick = createLcg(11)
          for (const a of candidateCommands(state.context, state.units, "A")) {
            for (const b of candidateCommands(state.context, state.units, "B")) {
              const plots = twoSlotPlots(state, a, b, pick)
              const mapped: TurnPlot = {
                A: plots.A.map((c) => relabelCommand(c, pairs)),
                B: plots.B.map((c) => relabelCommand(c, pairs)),
              }
              const base = play(state, plots)
              const other = play(relabeled, mapped)
              // 状態: 呼び名を戻して同じ。
              expect(relabelState(other.state, pairs).units, name).toEqual(base.state.units)
              expect(other.state.tiles, name).toEqual(base.state.tiles)
              expect([other.state.status, other.state.winner, other.state.turn, other.state.phase], name).toEqual([
                base.state.status,
                base.state.winner,
                base.state.turn,
                base.state.phase,
              ])
              // イベント: 並びを問わない集合として、呼び名の入れ替えだけ違う。
              expect(withoutSeq(other.events, pairs), name).toEqual(withoutSeq(base.events, []))
            }
          }
        }
      }
    }
  })

  it("unitRelabelEventsAreNotVacuousTest: 呼び名の入れ替えの比較は、イベントが空でも通る形になっていない（対照）", () => {
    const context = contextOf("linear7")
    const state = plottingState(context, initialUnitsOf(context.board))
    const moved = play(state, plan([go("A1", [3]), NO], [NO, NO]))
    const pairs = [["A0", "A1"] as const]
    expect(moved.events.length).toBeGreaterThan(0)
    // 呼び名を入れ替えないままの比較は、動いた部隊の違いで食い違う。
    expect(withoutSeq(moved.events, [])).not.toEqual(withoutSeq(moved.events, pairs))
  })
})

describe("core/permutation: 勢力 A と B の入れ替え（P-08、1ターン全体）", () => {
  const SYMMETRIC_BOARDS: readonly BoardId[] = ["linear7", "grid2x4_square4", "grid2x4_hex", "grid3x3_square4"]
  const ASYMMETRIC_BOARDS: readonly BoardId[] = ["grid3x3_hex", "cross5"]

  it("swapPlayersWholeTurnTest: 対称な盤面では、全コマンド組の1ターンを、入れ替えてから解決しても解決してから入れ替えても同じ", () => {
    for (const boardId of SYMMETRIC_BOARDS) {
      const mirrorMap = getBoardPreset(boardId).mirrorMap
      if (mirrorMap === null) throw new Error(`${boardId} に mirrorMap がない`)
      for (const { name, state } of scenarios(boardId)) {
        const pick = createLcg(13)
        for (const a of candidateCommands(state.context, state.units, "A")) {
          for (const b of candidateCommands(state.context, state.units, "B")) {
            const plots = twoSlotPlots(state, a, b, pick)
            const swappedPlots: TurnPlot = { A: plots.B.map((c) => mirrorCommand(c, mirrorMap)), B: plots.A.map((c) => mirrorCommand(c, mirrorMap)) }
            const resolvedThenSwapped = swapPlayersState(play(state, plots).state, mirrorMap)
            const swappedThenResolved = play(swapPlayersState(state, mirrorMap), swappedPlots).state
            expect(swappedThenResolved, name).toEqual(resolvedThenSwapped)
          }
        }
      }
    }
  })

  it("swapPlayersNamesOnlyWholeTurnTest: 対称写像のない盤面でも、位置を変えず呼び名・首都・勝者だけを入れ替えると、1ターンの結果が対称（3x3ヘクス・十字）", () => {
    for (const boardId of ASYMMETRIC_BOARDS) {
      for (const { name, state } of scenarios(boardId)) {
        const swappedState: EngineState = {
          ...state,
          units: swapUnits(state.units),
          tiles: swapTiles(state.tiles) as Record<number, TileState>,
          context: swapContext(state.context),
        }
        const pick = createLcg(17)
        for (const a of candidateCommands(state.context, state.units, "A")) {
          for (const b of candidateCommands(state.context, state.units, "B")) {
            const plots = twoSlotPlots(state, a, b, pick)
            const swappedPlots: TurnPlot = {
              A: plots.B.map(swapCommand),
              B: plots.A.map(swapCommand),
            }
            const r = play(state, plots).state
            const s = play(swappedState, swappedPlots).state
            expect(swapUnits(s.units), name).toEqual(r.units)
            expect(swapTiles(s.tiles), name).toEqual(r.tiles)
            expect(swapIds(s.actedThisTurn), name).toEqual(r.actedThisTurn)
            expect([s.status, swapWinner(s.winner), s.turn, s.phase], name).toEqual([r.status, r.winner, r.turn, r.phase])
          }
        }
      }
    }
  })
})

function mirrorCommand(command: SlotCommand, mirrorMap: ReadonlyMap<number, number>): SlotCommand {
  if (command.type === "NoCommand") return command
  const swapped = swapCommand(command)
  if (swapped.type === "NoCommand") return swapped
  return { ...swapped, path: swapped.path.map((tile) => mirrorMap.get(tile) as number) }
}
