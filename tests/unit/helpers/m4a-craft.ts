// M4a-T02c: 7×7 ヘクス（grid7x7_hex）の実戦シナリオ用の補助。状態の一部を書き換え、補給接続を再計算する。
import { createInitialState } from "../../../src/core/engine.ts"
import type { CommandResult, EngineState } from "../../../src/core/engine.ts"
import type { GameEvent } from "../../../src/core/events.ts"
import { M4A_RULE_CONFIG, createRuleConfig } from "../../../src/core/ruleset.ts"
import type { RuleConfig } from "../../../src/core/ruleset.ts"
import { recomputeAllSupply } from "../../../src/core/supply.ts"
import type { FacilityType, PlayerId, TileId, TileState, TurnUnit, UnitId } from "../../../src/core/types.ts"

/** 7×7 の既定盤面で、M4a 互換の設定（M4A_RULE_CONFIG）を一部だけ上書きした初期状態。M4a の回帰に使う。 */
export const init7 = (overrides: Partial<RuleConfig> = {}): EngineState =>
  createInitialState("grid7x7_hex", createRuleConfig({ ...M4A_RULE_CONFIG, ...overrides }))

export interface UnitPatch {
  readonly pos?: TileId
  readonly hp?: number
  readonly stationedAtTurnStart?: TileId
}

export interface Patch {
  readonly owners?: Readonly<Record<TileId, PlayerId | null>>
  readonly facilities?: Readonly<Record<TileId, readonly FacilityType[]>>
  readonly ruinsExplored?: readonly TileId[]
  readonly units?: Readonly<Record<UnitId, UnitPatch>>
  readonly treasury?: Partial<Record<PlayerId, number>>
  readonly science?: Partial<Record<PlayerId, number>>
  readonly exploredRuinsCount?: Partial<Record<PlayerId, number>>
  readonly remainingSlots?: number
}

/** 書き換えた状態（凍結しない）。手番中の部隊は手番開始の形にそろえ、補給接続は再計算する。 */
export function craft(base: EngineState, patch: Patch): EngineState {
  const tiles: Record<TileId, TileState> = {}
  for (const tile of Object.values(base.tiles)) {
    const owner = patch.owners !== undefined && Object.hasOwn(patch.owners, tile.id) ? patch.owners[tile.id] : tile.owner
    tiles[tile.id] = {
      ...tile,
      owner: owner ?? null,
      facilities: patch.facilities?.[tile.id] ?? tile.facilities,
      ruinsExplored: patch.ruinsExplored?.includes(tile.id) ?? tile.ruinsExplored,
    }
  }
  const units: Record<UnitId, TurnUnit> = {}
  const ids = new Set([...Object.keys(base.units), ...Object.keys(patch.units ?? {})])
  for (const id of ids) {
    const prev: TurnUnit = base.units[id] ?? {
      id,
      owner: id.startsWith("A") ? "A" : "B",
      pos: -1,
      hp: base.config.initialHp,
      mp: 0,
      actedThisTurn: false,
      hasMovedThisTurn: false,
      visitedThisTurn: [],
      stationedAtTurnStart: -1,
      newlyRecruited: false,
    }
    const p = patch.units?.[id] ?? {}
    const pos = p.pos ?? prev.pos
    const hp = p.hp ?? prev.hp
    const mine = prev.owner === base.activePlayer && hp > 0
    units[id] = {
      ...prev,
      pos: hp > 0 ? pos : -1,
      hp,
      mp: mine ? base.config.moveLimit : 0,
      actedThisTurn: false,
      hasMovedThisTurn: false,
      visitedThisTurn: mine ? [pos] : [],
      stationedAtTurnStart: p.stationedAtTurnStart ?? (hp > 0 ? pos : -1),
      newlyRecruited: false,
    }
  }
  return {
    ...base,
    tiles,
    units,
    treasury: { ...base.treasury, ...patch.treasury },
    science: { ...base.science, ...patch.science },
    exploredRuinsCount: { ...base.exploredRuinsCount, ...patch.exploredRuinsCount },
    remainingSlots: patch.remainingSlots ?? base.remainingSlots,
    connectedTiles: recomputeAllSupply(base.board.graph, tiles, units, base.board.capitals),
  }
}

export function ok(result: CommandResult): { state: EngineState; events: readonly GameEvent[] } {
  if (!result.ok) throw new Error(`拒否された: ${result.reason} ${result.detail ?? ""}`)
  return result
}

export const reasonOf = (result: CommandResult): string | null => (result.ok ? null : result.reason)
