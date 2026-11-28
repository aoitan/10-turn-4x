// T02c: ランダム合法プレイの駆動と、状態・遷移の不変条件チェック（fast-check の property テスト用）。
import { attackUnit, endPlayerTurn, getAvailableAttacks, getAvailableMoves, stepUnit } from "../../../src/core/engine.ts"
import type { CommandResult, EngineState } from "../../../src/core/engine.ts"
import { recomputeAllSupply } from "../../../src/core/supply.ts"
import { UNIT_IDS } from "../../../src/core/types.ts"
import type { TileId, UnitId } from "../../../src/core/types.ts"

export type PlayCommand =
  | { readonly kind: "step"; readonly unitId: UnitId; readonly tile: TileId }
  | { readonly kind: "attack"; readonly unitId: UnitId; readonly tile: TileId }
  | { readonly kind: "end" }

/** 手番の勢力が今打てる合法手。手番終了は常に含め、2つ入れて手番が進みやすくする。 */
export function legalCommands(state: EngineState): PlayCommand[] {
  const commands: PlayCommand[] = []
  for (const unitId of UNIT_IDS) {
    for (const tile of getAvailableMoves(state, unitId)) commands.push({ kind: "step", unitId, tile })
    for (const tile of getAvailableAttacks(state, unitId)) commands.push({ kind: "attack", unitId, tile })
  }
  commands.push({ kind: "end" }, { kind: "end" })
  return commands
}

export function run(state: EngineState, command: PlayCommand): CommandResult {
  if (command.kind === "step") return stepUnit(state, command.unitId, command.tile)
  if (command.kind === "attack") return attackUnit(state, command.unitId, command.tile)
  return endPlayerTurn(state)
}

export interface Step {
  readonly before: EngineState
  readonly command: PlayCommand
  readonly result: CommandResult
  /** 実行前の状態の JSON（入力が書き換えられていないかの確認用）。 */
  readonly beforeJson: string
}

/** 状態の可変部分（盤面プリセットは固定なので除く）の JSON。 */
export const snapshot = (s: EngineState): string =>
  JSON.stringify({ ...s, board: undefined, config: s.config })

/** choices の各値で合法手を選び、決着か手が尽きるまで進める。負の値は手番終了を選ぶ。 */
export function playRandom(initial: EngineState, choices: readonly number[]): Step[] {
  const steps: Step[] = []
  let state = initial
  for (const choice of choices) {
    if (state.status === "Finished") break
    const legal = legalCommands(state)
    const command = choice < 0 ? { kind: "end" as const } : legal[choice % legal.length]
    const result = run(state, command)
    steps.push({ before: state, command, result, beforeJson: snapshot(state) })
    state = result.state
  }
  return steps
}

/** 状態そのものの不変条件。違反の説明を返す（空なら満たす）。 */
export function stateViolations(s: EngineState): string[] {
  const out: string[] = []
  const { config, board } = s
  const alive = UNIT_IDS.map((id) => s.units[id]).filter((u) => u.hp > 0)

  // P-01: 生存部隊は同じマスに重ならず、通行できるマスにいる。
  const positions = alive.map((u) => u.pos)
  if (new Set(positions).size !== positions.length) out.push(`P-01 部隊が重なる: ${positions}`)
  for (const u of alive) {
    if (!board.graph.isPassable(u.pos, config)) out.push(`P-01 ${u.id} が進入不可マス ${u.pos} にいる`)
  }
  for (const id of UNIT_IDS) {
    const u = s.units[id]
    if (u.hp < 0 || u.hp > config.initialHp) out.push(`${id} の hp が範囲外: ${u.hp}`)
    if (u.hp === 0 && (u.pos !== config.offBoardTileId || u.mp !== 0 || u.visitedThisTurn.length > 0 || u.actedThisTurn)) {
      out.push(`${id} が消滅状態として正規化されていない`)
    }
  }

  // P-02: 行動枠と移動力の上限、1部隊1手番の行動は枠1つ。
  if (s.remainingSlots < 0 || s.remainingSlots > config.slotsPerTurn) out.push(`P-02 remainingSlots 範囲外: ${s.remainingSlots}`)
  const mine = alive.filter((u) => u.owner === s.activePlayer)
  if (s.status === "Playing") {
    const acted = mine.filter((u) => u.actedThisTurn).length
    // 行動済みの部隊が倒れても枠は戻らないので、行動済み数は消費枠以下。
    if (acted > config.slotsPerTurn - s.remainingSlots) out.push(`P-02 行動済み ${acted} が消費枠を超える`)
  }
  for (const u of alive) {
    if (u.mp < 0 || u.mp > config.moveLimit) out.push(`P-02 ${u.id} の mp 範囲外: ${u.mp}`)
    if (u.owner !== s.activePlayer || s.status === "Finished") {
      if (u.mp !== 0 || u.actedThisTurn || u.hasMovedThisTurn || u.visitedThisTurn.length > 0) {
        out.push(`${u.id} は手番外なのに手番中の状態を持つ`)
      }
    } else {
      // P-06: 同じ手番に同じマスを2度訪れない。訪問は開始マスから始まり、歩数 + 1 以下。
      if (new Set(u.visitedThisTurn).size !== u.visitedThisTurn.length) out.push(`P-06 ${u.id} の訪問が重複: ${u.visitedThisTurn}`)
      if (u.visitedThisTurn[0] !== u.stationedAtTurnStart) out.push(`V3-08 ${u.id} の訪問の先頭が手番開始マスでない`)
      if (u.visitedThisTurn.length > config.moveLimit + 1) out.push(`P-02 ${u.id} の訪問が多すぎる`)
      if (u.visitedThisTurn[u.visitedThisTurn.length - 1] !== u.pos) out.push(`${u.id} の訪問の末尾が現在位置でない`)
      if (u.hasMovedThisTurn !== u.visitedThisTurn.length > 1) out.push(`V3-09 ${u.id} の hasMovedThisTurn が訪問と食い違う`)
    }
  }

  // P-10: 海・山は常に領有されない（seaPassable でも海は中立）。通行不可マスは通行回数・道路も 0/false。
  for (const tile of Object.values(s.tiles)) {
    if (tile.terrain !== "Land" && tile.owner !== null) {
      out.push(`P-10 非陸マス ${tile.id}（${tile.terrain}）が領有されている`)
    }
    if (!board.graph.isPassable(tile.id, config)) {
      if (tile.owner !== null || tile.traffic !== 0 || tile.hasRoad) out.push(`P-10 通行不可マス ${tile.id} に状態がある`)
    }
    // 道路は通行回数が閾値以上のときだけ（P-07 系）。
    if (tile.hasRoad !== tile.traffic >= config.roadThreshold) out.push(`道路と通行回数が食い違う: ${tile.id}`)
  }

  // 決着の整合。
  const finished = s.status === "Finished"
  if (finished !== (s.phase === "GameOver") || finished !== (s.winner !== "NoWinner") || finished !== (s.victoryReason !== "None")) {
    out.push(`決着の項目が食い違う: ${s.status}/${s.phase}/${s.winner}/${s.victoryReason}`)
  }
  if (s.turn < 1 || s.turn > config.maxTurns) out.push(`turn が範囲外: ${s.turn}`)
  if (finished && s.remainingSlots !== 0) out.push("決着後に行動枠が残っている")
  if (s.victoryReason === "VpVictory" && !(s.turn === config.maxTurns && s.activePlayer === "B")) out.push("VP 決着の時点が違う")
  // M3: 決着時だけ VP 内訳を持つ。国庫・撃破数は負にならない。
  if (finished !== (s.vpBreakdown !== null)) out.push("VP 内訳の有無が決着と食い違う")
  for (const p of ["A", "B"] as const) {
    if (s.treasury[p] < 0 || s.defeatedEnemyCount[p] < 0) out.push(`${p} の国庫か撃破数が負`)
  }
  // M3-04: 補給接続は毎操作の後に再計算されている。
  const supply = recomputeAllSupply(board.graph, s.tiles, s.units, board.capitals)
  if (JSON.stringify(supply) !== JSON.stringify(s.connectedTiles)) out.push("M3-04 connectedTiles が再計算と食い違う")
  return out
}

/** 1操作ぶんの遷移の不変条件。 */
export function transitionViolations(step: Step): string[] {
  const { before, command, result, beforeJson } = step
  const out: string[] = []
  const after = result.state
  if (snapshot(before) !== beforeJson) out.push("P-07 入力の状態が書き換えられた")

  if (!result.ok) {
    if (after !== before) out.push("拒否なのに状態が入力と別物")
    if (result.events.length !== 0) out.push("拒否なのにイベントが出た")
    return out
  }

  if (!Object.isFrozen(after) || !Object.isFrozen(after.units) || !Object.isFrozen(after.tiles)) out.push("結果が凍結されていない")
  // イベントの seq は通し番号。
  result.events.forEach((e, i) => {
    if (e.seq !== before.nextSeq + i) out.push(`seq が連続しない: ${e.seq}`)
  })
  if (after.nextSeq !== before.nextSeq + result.events.length) out.push("nextSeq がイベント数と合わない")

  const ids = Object.keys(before.tiles).map(Number)
  const ownerChanged = ids.filter((t) => before.tiles[t].owner !== after.tiles[t].owner)
  const trafficDelta = (t: TileId) => after.tiles[t].traffic - before.tiles[t].traffic
  for (const t of ids) if (trafficDelta(t) < 0) out.push(`通行回数が減った: ${t}`)

  // M3: 撃破数は撃破が起きた操作でだけ、倒した側に +1（先制・反撃とも）。
  const defeatsDelta = (["A", "B"] as const).map((p) => after.defeatedEnemyCount[p] - before.defeatedEnemyCount[p])
  const kills = result.events.filter((e) => e.kind === "UnitDefeated")
  if (defeatsDelta[0] + defeatsDelta[1] !== kills.length) out.push("撃破数の増分が撃破イベント数と合わない")
  for (const kill of kills) {
    const victor = kill.owner === "A" ? 1 : 0
    if (defeatsDelta[victor] !== 1) out.push(`撃破数が倒した側に数えられていない: ${kill.unitId}`)
  }

  if (command.kind === "end") {
    // M3-02 / P-07: 手番勢力の国庫の増分は、先着と安定生産のイベントの合計。相手の国庫は変わらない。
    // 同じマスが同じ手番終了で先着と安定生産の両方を得ることはなく、収穫済みのマスは収入を得ない。
    const p = before.activePlayer
    const q = p === "A" ? "B" : "A"
    const first = result.events.filter((e) => e.kind === "FirstArrivalIncomeGranted")
    const stable = result.events.filter((e) => e.kind === "StableProductionCollected")
    const income = first.reduce((acc, e) => acc + e.amount, 0) + stable.reduce((acc, e) => acc + e.totalAmount, 0)
    if (after.treasury[p] - before.treasury[p] !== income) out.push("P-07 国庫の増分が収入イベントの合計と合わない")
    if (after.treasury[q] !== before.treasury[q]) out.push("手番外の勢力の国庫が変わった")
    const firstTiles = first.map((e) => e.tileId)
    const stableTiles = stable.flatMap((e) => [...e.connectedTileIds, ...e.enclaveTileIds])
    for (const t of [...firstTiles, ...stableTiles]) {
      if (before.tiles[t].harvestedThisTurn) out.push(`P-07 収穫済みのマス ${t} が収入を得た`)
    }
    if (new Set([...firstTiles, ...stableTiles]).size !== firstTiles.length + stableTiles.length) out.push("P-07 同じマスが二重に収入を得た")
    // M3-03: 回復は手番勢力の生存部隊だけ、上限 initialHp。
    for (const id of UNIT_IDS) {
      const delta = after.units[id].hp - before.units[id].hp
      if (delta > 0 && (before.units[id].owner !== p || after.units[id].hp > before.config.initialHp)) out.push(`${id} の回復が規則外`)
    }
    // P-03: 領有が変わるのは、手番の勢力の生存部隊が滞在する陸マスだけ。しかもその勢力のものになる（海・山は中立のまま）。
    const allStations = UNIT_IDS.map((id) => before.units[id])
      .filter((u) => u.hp > 0 && u.owner === before.activePlayer)
      .map((u) => u.pos)
    const stations = new Set(allStations.filter((pos) => before.board.graph.getTerrain(pos) === "Land"))
    for (const t of ownerChanged) {
      if (!stations.has(t) || after.tiles[t].owner !== before.activePlayer) out.push(`P-03 滞在していないマス ${t} の領有が変わった`)
    }
    for (const t of stations) {
      if (after.tiles[t].owner !== before.activePlayer) out.push(`P-03 滞在陸マス ${t} が領有されていない`)
    }
    for (const t of allStations) {
      if (before.board.graph.getTerrain(t) !== "Land" && after.tiles[t].owner !== null) {
        out.push(`P-10 海・山マス ${t} が領有された`)
      }
    }
    for (const t of ids) if (trafficDelta(t) !== 0) out.push("手番終了で通行回数が変わった")
    if (after.status === "Playing") {
      if (after.activePlayer === before.activePlayer) out.push("手番が交代していない")
      if (after.remainingSlots !== before.config.slotsPerTurn) out.push("次の手番の行動枠が満タンでない")
      if (before.activePlayer === "A" ? after.turn !== before.turn : after.turn !== before.turn + 1) out.push("turn の進み方が違う")
      // V3-08: 次の手番の勢力の部隊は、開始位置を stationedAtTurnStart に固定する。
      for (const id of UNIT_IDS) {
        const u = after.units[id]
        if (u.hp > 0 && u.owner === after.activePlayer) {
          if (u.stationedAtTurnStart !== u.pos || u.mp !== after.config.moveLimit || u.visitedThisTurn.join() !== String(u.pos)) {
            out.push(`V3-08 ${id} の手番開始状態が違う`)
          }
        }
      }
    }
    return out
  }

  // 手番中の操作では国庫・収穫済みは変わらない（経済の精算は手番終了だけ）。
  if (JSON.stringify(after.treasury) !== JSON.stringify(before.treasury)) out.push("手番中に国庫が変わった")
  for (const t of ids) if (after.tiles[t].harvestedThisTurn !== before.tiles[t].harvestedThisTurn) out.push("手番中に収穫済みが変わった")

  // 手番中の操作: 領有は絶対に変わらない（P-03 / V3-05）。行動枠は未行動の部隊が初めて動くときだけ減る（P-02 / V3-Q1）。
  if (ownerChanged.length > 0) out.push(`P-03 手番中に領有が変わった: ${ownerChanged}`)
  const actor = before.units[command.unitId]
  const slotCost = actor.actedThisTurn ? 0 : 1
  if (after.remainingSlots !== before.remainingSlots - slotCost) out.push("P-02 行動枠の消費が違う")
  if (after.turn !== before.turn || after.activePlayer !== before.activePlayer) out.push("手番中にターンが進んだ")

  const changedTraffic = ids.filter((t) => trafficDelta(t) !== 0)
  if (command.kind === "step") {
    if (after.units[command.unitId].pos !== command.tile) out.push("移動後の位置が違う")
    if (changedTraffic.join() !== String(command.tile) || trafficDelta(command.tile) !== 1) out.push("移動の通行回数は到着マスだけ +1")
    if (after.units[command.unitId].mp !== actor.mp - 1) out.push("移動で mp が 1 減らない")
  } else {
    const defender = Object.values(before.units).find((u) => u.hp > 0 && u.pos === command.tile)
    const defenderGone = defender !== undefined && after.units[defender.id].hp <= 0
    const attackerNow = after.units[command.unitId]
    if (defenderGone && attackerNow.hp > 0) {
      // 撃破: 進入して通行 +1、hasMoved。
      if (attackerNow.pos !== command.tile || changedTraffic.join() !== String(command.tile) || !attackerNow.hasMovedThisTurn) {
        out.push("撃破時の進入が違う")
      }
    } else {
      // P-07: 撃破しなければ進入せず、通行回数は変わらない。
      if (changedTraffic.length !== 0) out.push("P-07 撃破失敗なのに通行回数が変わった")
      if (attackerNow.hp > 0 && attackerNow.pos !== actor.pos) out.push("P-07 撃破失敗なのに移動した")
      // 反撃で消滅した部隊は removed で全項目を最小値にそろえる（formal removed）ので、生き残ったときだけ比べる。
      if (attackerNow.hp > 0 && attackerNow.hasMovedThisTurn !== actor.hasMovedThisTurn) out.push("V3-09 撃破失敗で hasMoved が変わった")
    }
    if (attackerNow.hp > 0 && attackerNow.mp !== 0) out.push("攻撃後の mp が 0 でない")
  }
  return out
}
