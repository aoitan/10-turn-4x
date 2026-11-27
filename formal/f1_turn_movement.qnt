// v0.3 F1: 交互の逐次ターン・1歩ずつの移動（移動力2）・行動枠2・手番終了時の滞在マス領有・近接・首都陥落。
//
// 1 Quintステップ = 1つの操作（StepMove / MeleeAttack / EndPlayerTurn / 決着後の stayFinished）。
// 1プレイヤー手番は 1〜(SLOTS_PER_TURN × MOVE_LIMIT + 1) ステップ、1ゲームターン = A手番 + B手番。
// 通行回数と道路化フラグは記録するだけで、補給・経済の効果は持たない（M3）。
//
// モジュール:
//   f1_turn_rules      状態を持たない規則（後続のTSエンジンの resolver に対応）
//   f1_turn_machine    状態機械・不変条件・遷移性質（盤面・ターン上限・操作できる部隊は const）
//   f1_turn_helpers    run テスト用の盤面組み立て
//   f1_turn_ten_turns  10ターン時間切れ（D-12）用の縮約インスタンスと run テスト
//   f1_turn_movement   主インスタンス（2×4ヘクス・2ターン）と run テスト

module f1_turn_rules {
  import f1_turn_types.* from "./f1_turn_types"

  type ActionKind = NoAction | StepMoveAction | MeleeAttackAction | EndPlayerTurnAction | StayFinishedAction

  // 直近の1ステップの要約（検査用）。pre* は遷移前の値の写しで、遷移結果から計算しない。
  // 不変条件はこの写しと現在の状態を比べる。遷移性質（propTurnTransitions）とJSチェッカーは要約を使わない。
  type ActionSummary = {
    kind: ActionKind,
    player: PlayerId,
    unit: UnitId,
    fromTile: TileId,
    toTile: TileId,
    dealt: int,
    taken: int,
    killed: bool,
    preTurn: int,
    preActivePlayer: PlayerId,
    preRemainingSlots: int,
    preUnits: UnitId -> TurnUnit,
    preTiles: TileId -> TileState,
  }

  pure val NO_UNIT: UnitId = "-"

  pure def isAlive(u: TurnUnit): bool = u.hp > 0
  pure def isAt(u: TurnUnit, t: TileId): bool = u.isAlive() and u.pos == t
  pure def isOccupied(us: UnitId -> TurnUnit, t: TileId): bool = UNIT_IDS.exists(id => isAt(us.get(id), t))
  pure def isEnemyAt(us: UnitId -> TurnUnit, p: PlayerId, id: UnitId, t: TileId): bool =
    us.get(id).owner != p and isAt(us.get(id), t)
  pure def hasEnemyAt(us: UnitId -> TurnUnit, p: PlayerId, t: TileId): bool = UNIT_IDS.exists(id => isEnemyAt(us, p, id, t))
  pure def winnerOf(p: PlayerId): Winner = if (p == "A") WinnerA else WinnerB

  // 消滅した部隊は、同じ盤面を1つの状態にそろえるため全項目を最小値にする。
  pure def removed(u: TurnUnit): TurnUnit = {
    ...u, pos: OFF_BOARD, hp: 0, mp: 0, actedThisTurn: false, hasMovedThisTurn: false,
    visitedThisTurn: Set(), stationedAtTurnStart: OFF_BOARD,
  }

  // 手番外の部隊。手番中だけの項目を最小化する（状態数の抑制）。stationedAtTurnStart は維持する。
  pure def restUnit(u: TurnUnit): TurnUnit =
    if (u.isAlive()) { ...u, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: Set() } else u

  // 自手番の開始（V3-08: stationedAtTurnStart をこの時点の位置にする）。
  pure def startUnit(u: TurnUnit): TurnUnit =
    if (u.isAlive()) {
      ...u, mp: MOVE_LIMIT, actedThisTurn: false, hasMovedThisTurn: false,
      visitedThisTurn: Set(u.pos), stationedAtTurnStart: u.pos,
    } else u

  // 通行回数の上限なし（TRAFFIC_CAP にこの値を渡すと頭打ちしない）。
  pure val NO_TRAFFIC_CAP = 0

  // 通行回数を cap で頭打ちにする（cap = NO_TRAFFIC_CAP なら頭打ちしない）。
  // cap = ROAD_THRESHOLD なら、道路化の判定（traffic >= ROAD_THRESHOLD）は頭打ちしない場合と同じになる（ADR-V3-M1-01）。
  pure def capTraffic(n: int, cap: int): int = if (cap > NO_TRAFFIC_CAP and n > cap) cap else n

  // 実際の進入だけが通行回数を +1 する（#7）。cap は capTraffic を参照。
  pure def enteredTileUpTo(ts: TileId -> TileState, t: TileId, cap: int): TileId -> TileState = {
    val n = capTraffic(ts.get(t).traffic + 1, cap)
    ts.set(t, { ...ts.get(t), traffic: n, hasRoad: n >= ROAD_THRESHOLD })
  }

  pure def enteredTile(ts: TileId -> TileState, t: TileId): TileId -> TileState = enteredTileUpTo(ts, t, NO_TRAFFIC_CAP)

  // 手番の勢力の生存部隊で、移動力が残り、初めて行動するなら行動枠が残っている（V3-04・V3-Q1）。
  pure def canCommand(us: UnitId -> TurnUnit, active: PlayerId, remaining: int, id: UnitId): bool = and {
    us.get(id).owner == active,
    us.get(id).isAlive(),
    us.get(id).mp >= 1,
    us.get(id).actedThisTurn or remaining >= 1,
  }

  // 行動枠は、その部隊が最初に行動したときだけ1つ消費する（V3-Q1）。
  pure def slotsAfter(us: UnitId -> TurnUnit, remaining: int, id: UnitId): int =
    if (us.get(id).actedThisTurn) remaining else remaining - 1

  // 隣接する通行可能・非占有のマスで、この手番に訪問していない（V3-Q3 往復禁止）。
  pure def canStepMove(g: HexGraph, us: UnitId -> TurnUnit, active: PlayerId, remaining: int, id: UnitId, dst: TileId): bool = and {
    canCommand(us, active, remaining, id),
    isValidStep(g, us.get(id).pos, dst),
    not(isOccupied(us, dst)),
    not(us.get(id).visitedThisTurn.contains(dst)),
  }

  pure def movedUnit(u: TurnUnit, dst: TileId): TurnUnit = {
    ...u, pos: dst, mp: u.mp - 1, actedThisTurn: true, hasMovedThisTurn: true,
    visitedThisTurn: u.visitedThisTurn.union(Set(dst)),
  }

  pure def canMeleeAttack(g: HexGraph, us: UnitId -> TurnUnit, active: PlayerId, remaining: int, id: UnitId, target: TileId): bool = and {
    canCommand(us, active, remaining, id),
    isAdjacent(g, us.get(id).pos, target),
    hasEnemyAt(us, active, target),
  }

  type AttackResult = { units: UnitId -> TurnUnit, tiles: TileId -> TileState, killed: bool, dealt: int, taken: int }

  // 近接（#2）: 攻撃側が先制 ATK。防御側が生き残れば反撃 ATK。撃破したときだけ攻撃側が進入する。
  // 不発なら攻撃側は今のマス（1歩後なら1歩目のマス、V3-Q2）に留まり、攻撃先の通行回数は増えない。
  // 領有は変えない（V3-05: 手番終了時に確定）。
  pure def attackResult(us: UnitId -> TurnUnit, ts: TileId -> TileState, id: UnitId, target: TileId, cap: int): AttackResult = {
    val a = us.get(id)
    val defHp = UNIT_IDS.fold(0, (acc, d) => if (isEnemyAt(us, a.owner, d, target)) us.get(d).hp else acc)
    val killed = defHp <= ATK
    val attackerHp = if (killed) a.hp else a.hp - ATK
    {
      units: UNIT_IDS.mapBy(d =>
        if (d == id) {
          if (killed) {
            ...a, pos: target, mp: 0, actedThisTurn: true, hasMovedThisTurn: true,
            visitedThisTurn: a.visitedThisTurn.union(Set(target)),
          }
          else if (attackerHp <= 0) removed(a)
          else { ...a, hp: attackerHp, mp: 0, actedThisTurn: true }
        }
        else if (isEnemyAt(us, a.owner, d, target)) {
          if (killed) removed(us.get(d)) else { ...us.get(d), hp: defHp - ATK }
        }
        else us.get(d)),
      tiles: if (killed) enteredTileUpTo(ts, target, cap) else ts,
      killed: killed,
      dealt: ATK,
      taken: if (killed) 0 else ATK,
    }
  }

  // 手番終了の領有確定: 手番の勢力の生存部隊が滞在する陸マスだけを、その勢力の領有にする（V3-05）。
  pure def captured(g: HexGraph, us: UnitId -> TurnUnit, ts: TileId -> TileState, p: PlayerId): TileId -> TileState =
    ts.keys().mapBy(t =>
      if (isPassable(g, t) and UNIT_IDS.exists(id => us.get(id).owner == p and isAt(us.get(id), t)))
        { ...ts.get(t), owner: Some(p) }
      else ts.get(t))

  // 首都の領有だけで決める。両首都陥落は引き分け（V3-07 / D-06）。
  pure def decide(b: HexBoard, ts: TileId -> TileState): Winner = {
    val aFell = ts.get(b.capitals.get("A")).owner == Some("B")
    val bFell = ts.get(b.capitals.get("B")).owner == Some("A")
    if (aFell and bFell) Draw else if (bFell) WinnerA else if (aFell) WinnerB else NoWinner
  }

  pure def initialUnits(b: HexBoard): UnitId -> TurnUnit = UNIT_IDS.mapBy(id => {
    val u = {
      owner: playerOf(id), pos: b.placement.get(id), hp: INITIAL_HP, mp: 0, actedThisTurn: false,
      hasMovedThisTurn: false, visitedThisTurn: Set(), stationedAtTurnStart: b.placement.get(id),
    }
    if (playerOf(id) == "A") startUnit(u) else u
  })

  pure def initialTiles(b: HexBoard): TileId -> TileState =
    b.graph.tiles.mapBy(t => { owner: b.territory.get(t), traffic: 0, hasRoad: false })

  pure def summary(
    kind: ActionKind, unit: UnitId, fromTile: TileId, toTile: TileId, dealt: int, taken: int, killed: bool,
    turn: int, active: PlayerId, remaining: int, us: UnitId -> TurnUnit, ts: TileId -> TileState
  ): ActionSummary = {
    kind: kind, player: active, unit: unit, fromTile: fromTile, toTile: toTile, dealt: dealt, taken: taken, killed: killed,
    preTurn: turn, preActivePlayer: active, preRemainingSlots: remaining, preUnits: us, preTiles: ts,
  }
}

module f1_turn_machine {
  import f1_turn_types.* from "./f1_turn_types"
  import f1_turn_rules.*

  const BOARD: HexBoard
  const MAX_TURNS: int
  // 操作できる部隊。状態数を抑えた設定で絞る（通常は UNIT_IDS）。
  const PLOTTABLE: Set[UnitId]
  // true なら lastAction に遷移前の写し（pre*）と操作の詳細を残し、不変条件で遷移前後を比べる。
  // false なら種別と手番の勢力だけを残す（状態数の抑制、ADR-V3-M1-01）。遷移の正しさは propTurnTransitions で調べる。
  const TRACK_SNAPSHOT: bool
  // 通行回数の頭打ち（NO_TRAFFIC_CAP なら頭打ちしない）。縮約設定では ROAD_THRESHOLD にする（ADR-V3-M1-01）。
  const TRAFFIC_CAP: int

  // 決着後に変わってはならない観測項目のすべて（P-11）。
  type Snapshot = {
    turn: int,
    activePlayer: PlayerId,
    phase: Phase,
    remainingSlots: int,
    status: GameStatus,
    winner: Winner,
    units: UnitId -> TurnUnit,
    tiles: TileId -> TileState,
  }

  var turn: int
  var activePlayer: PlayerId
  var phase: Phase
  var remainingSlots: int
  var status: GameStatus
  var winner: Winner
  var units: UnitId -> TurnUnit
  var tiles: TileId -> TileState

  // --- 検査用の補助変数（規則の判定には使わない） ---
  var lastAction: ActionSummary
  // 決着した瞬間の写し。決着前は空集合。
  var frozen: Set[Snapshot]
  // 決着後に実行したステップ数（POST_FINISH_CAP で飽和）。
  var postFinishSteps: int

  pure val POST_FINISH_CAP = 1

  val currentSnapshot: Snapshot = {
    turn: turn, activePlayer: activePlayer, phase: phase, remainingSlots: remainingSlots,
    status: status, winner: winner, units: units, tiles: tiles,
  }

  // TRACK_SNAPSHOT = false のときに pre* へ入れる固定値。
  pure val BLANK_UNITS: UnitId -> TurnUnit = UNIT_IDS.mapBy(id => {
    owner: playerOf(id), pos: OFF_BOARD, hp: 0, mp: 0, actedThisTurn: false, hasMovedThisTurn: false,
    visitedThisTurn: Set(), stationedAtTurnStart: OFF_BOARD,
  })
  pure val BLANK_TILES: TileId -> TileState = Map()

  // 要約を作る。TRACK_SNAPSHOT = false なら種別と手番の勢力だけを残し、ほかは固定値にする。
  def record(
    kind: ActionKind, unit: UnitId, fromTile: TileId, toTile: TileId, dealt: int, taken: int, killed: bool,
    t: int, active: PlayerId, remaining: int, us: UnitId -> TurnUnit, ts: TileId -> TileState
  ): ActionSummary =
    if (TRACK_SNAPSHOT) summary(kind, unit, fromTile, toTile, dealt, taken, killed, t, active, remaining, us, ts)
    else summary(kind, NO_UNIT, OFF_BOARD, OFF_BOARD, 0, 0, false, 0, active, 0, BLANK_UNITS, BLANK_TILES)

  action initWith(us: UnitId -> TurnUnit, ts: TileId -> TileState): bool = all {
    turn' = 1,
    activePlayer' = "A",
    phase' = PlayerTurn,
    remainingSlots' = SLOTS_PER_TURN,
    status' = Playing,
    winner' = NoWinner,
    units' = us,
    tiles' = ts,
    lastAction' = record(NoAction, NO_UNIT, OFF_BOARD, OFF_BOARD, 0, 0, false, 1, "A", SLOTS_PER_TURN, us, ts),
    frozen' = Set(),
    postFinishSteps' = 0,
  }

  action init = initWith(initialUnits(BOARD), initialTiles(BOARD))

  // 手番中の操作の共通部分。領有・手番・ターンは変えない。
  action applyInTurn(newUnits: UnitId -> TurnUnit, newTiles: TileId -> TileState, newSlots: int, s: ActionSummary): bool = all {
    turn' = turn,
    activePlayer' = activePlayer,
    phase' = phase,
    remainingSlots' = newSlots,
    status' = status,
    winner' = winner,
    units' = newUnits,
    tiles' = newTiles,
    lastAction' = s,
    frozen' = frozen,
    postFinishSteps' = postFinishSteps,
  }

  // 1歩の移動。到着マスの通行回数だけを +1 し、領有は変えない（V3-05）。
  action stepMoveWith(id: UnitId, dst: TileId): bool = all {
    status == Playing,
    phase == PlayerTurn,
    PLOTTABLE.contains(id),
    canStepMove(BOARD.graph, units, activePlayer, remainingSlots, id, dst),
    applyInTurn(
      units.set(id, movedUnit(units.get(id), dst)),
      enteredTileUpTo(tiles, dst, TRAFFIC_CAP),
      slotsAfter(units, remainingSlots, id),
      record(StepMoveAction, id, units.get(id).pos, dst, 0, 0, false, turn, activePlayer, remainingSlots, units, tiles),
    ),
  }

  action StepMove = {
    nondet id = PLOTTABLE.oneOf()
    nondet dst = BOARD.graph.tiles.oneOf()
    stepMoveWith(id, dst)
  }

  action meleeAttackWith(id: UnitId, target: TileId): bool = all {
    status == Playing,
    phase == PlayerTurn,
    PLOTTABLE.contains(id),
    canMeleeAttack(BOARD.graph, units, activePlayer, remainingSlots, id, target),
    {
      val r = attackResult(units, tiles, id, target, TRAFFIC_CAP)
      applyInTurn(
        r.units,
        r.tiles,
        slotsAfter(units, remainingSlots, id),
        record(MeleeAttackAction, id, units.get(id).pos, target, r.dealt, r.taken, r.killed, turn, activePlayer, remainingSlots, units, tiles),
      )
    },
  }

  action MeleeAttack = {
    nondet id = PLOTTABLE.oneOf()
    nondet target = BOARD.graph.tiles.oneOf()
    meleeAttackWith(id, target)
  }

  // 手番終了: 滞在マスの領有確定 → 首都による決着 → 時間切れ（D-12）→ 相手の手番開始。
  action EndPlayerTurn = {
    val ts = captured(BOARD.graph, units, tiles, activePlayer)
    val decided = decide(BOARD, ts)
    val isDecided = decided != NoWinner
    val isTimeUp = not(isDecided) and activePlayer == "B" and turn >= MAX_TURNS
    val isOver = isDecided or isTimeUp
    val nextPlayer = opponent(activePlayer)
    val nextUnits =
      if (isOver) UNIT_IDS.mapBy(id => restUnit(units.get(id)))
      else UNIT_IDS.mapBy(id => if (units.get(id).owner == nextPlayer) startUnit(units.get(id)) else restUnit(units.get(id)))
    val nextTurn = if (not(isOver) and activePlayer == "B") turn + 1 else turn
    val nextActive = if (isOver) activePlayer else nextPlayer
    val nextWinner = if (isDecided) decided else if (isTimeUp) TimeUp else NoWinner
    all {
      status == Playing,
      phase == PlayerTurn,
      turn' = nextTurn,
      activePlayer' = nextActive,
      phase' = if (isOver) GameOver else PlayerTurn,
      remainingSlots' = if (isOver) 0 else SLOTS_PER_TURN,
      status' = if (isOver) Finished else Playing,
      winner' = nextWinner,
      units' = nextUnits,
      tiles' = ts,
      lastAction' = record(EndPlayerTurnAction, NO_UNIT, OFF_BOARD, OFF_BOARD, 0, 0, false, turn, activePlayer, remainingSlots, units, tiles),
      frozen' =
        if (isOver) Set({
          turn: nextTurn, activePlayer: nextActive, phase: GameOver, remainingSlots: 0,
          status: Finished, winner: nextWinner, units: nextUnits, tiles: ts,
        })
        else frozen,
      postFinishSteps' = postFinishSteps,
    }
  }

  // 決着後は観測項目を何も変えない（P-11）。変えるのは検査用の要約と postFinishSteps だけ。
  action stayFinished = stayFinishedWith(units, tiles)

  // 負例専用: 決着後に部隊・タイルを書き換える。
  action stayFinishedWith(newUnits: UnitId -> TurnUnit, newTiles: TileId -> TileState): bool = all {
    status == Finished,
    turn' = turn,
    activePlayer' = activePlayer,
    phase' = phase,
    remainingSlots' = remainingSlots,
    status' = status,
    winner' = winner,
    units' = newUnits,
    tiles' = newTiles,
    lastAction' = record(StayFinishedAction, NO_UNIT, OFF_BOARD, OFF_BOARD, 0, 0, false, turn, activePlayer, remainingSlots, units, tiles),
    frozen' = frozen,
    postFinishSteps' = if (postFinishSteps < POST_FINISH_CAP) postFinishSteps + 1 else postFinishSteps,
  }

  action step = any { StepMove, MeleeAttack, EndPlayerTurn, stayFinished }

  // ===== 負例専用の壊れた遷移（検査が空虚でないことを TLC で確かめる） =====

  // 移動の時点で到着マスを領有してしまう（V3-05 違反）。
  action stepMoveCapturing(id: UnitId, dst: TileId): bool = all {
    status == Playing,
    phase == PlayerTurn,
    PLOTTABLE.contains(id),
    canStepMove(BOARD.graph, units, activePlayer, remainingSlots, id, dst),
    {
      val ts = enteredTileUpTo(tiles, dst, TRAFFIC_CAP)
      applyInTurn(
        units.set(id, movedUnit(units.get(id), dst)),
        ts.set(dst, { ...ts.get(dst), owner: Some(activePlayer) }),
        slotsAfter(units, remainingSlots, id),
        record(StepMoveAction, id, units.get(id).pos, dst, 0, 0, false, turn, activePlayer, remainingSlots, units, tiles),
      )
    },
  }

  action StepMoveCapturing = {
    nondet id = PLOTTABLE.oneOf()
    nondet dst = BOARD.graph.tiles.oneOf()
    stepMoveCapturing(id, dst)
  }

  // 訪問済みのマスへ戻れてしまう（V3-Q3 違反）。再訪ガードだけを外し、訪問記録の更新は正規の移動と同じに保つ
  // （最初の違反が実際の再訪で起きるようにし、ガードの欠落だけを切り分ける）。
  action stepMoveRevisiting(id: UnitId, dst: TileId): bool = all {
    status == Playing,
    phase == PlayerTurn,
    PLOTTABLE.contains(id),
    canCommand(units, activePlayer, remainingSlots, id),
    isValidStep(BOARD.graph, units.get(id).pos, dst),
    not(isOccupied(units, dst)),
    applyInTurn(
      units.set(id, movedUnit(units.get(id), dst)),
      enteredTileUpTo(tiles, dst, TRAFFIC_CAP),
      slotsAfter(units, remainingSlots, id),
      record(StepMoveAction, id, units.get(id).pos, dst, 0, 0, false, turn, activePlayer, remainingSlots, units, tiles),
    ),
  }

  action StepMoveRevisiting = {
    nondet id = PLOTTABLE.oneOf()
    nondet dst = BOARD.graph.tiles.oneOf()
    stepMoveRevisiting(id, dst)
  }

  // 決着後に生存部隊1体の MP だけが戻ってしまう（P-11 違反）。タイル（通行回数・領有）には触れない。
  // P-02 も Finished では mp == 0 を求めるため、この負例は P-02 と P-11 の両方を破る（V3-A01-R1-m01）。
  // TLC の負例検査（stepThawFinished）は P-11 と時相 propTurnTransitions を指定し、P-11 の検出能力を確かめる。
  // P-11 だけを破る分離は stayFinishedCorruptStationedWith と corruptStationedAfterFinishIsRejectedTest が担う。
  action stayFinishedThawingWith(id: UnitId): bool = all {
    units.get(id).isAlive(),
    stayFinishedWith(units.set(id, { ...units.get(id), mp: MOVE_LIMIT }), tiles),
  }

  action stayFinishedThawing = {
    nondet id = UNIT_IDS.oneOf()
    stayFinishedThawingWith(id)
  }

  // 決着後に生存部隊1体の手番開始位置だけを別の陸マスへ書き換える（P-11 だけの違反、V3-A01-R1-m01）。
  // 位置・MP・行動フラグ・訪問記録・タイルは変えないので、P-11 以外の11個の不変条件は保たれる。
  action stayFinishedCorruptStationedWith(id: UnitId, t: TileId): bool = all {
    units.get(id).isAlive(),
    isPassable(BOARD.graph, t),
    t != units.get(id).stationedAtTurnStart,
    stayFinishedWith(units.set(id, { ...units.get(id), stationedAtTurnStart: t }), tiles),
  }

  action stepCaptureOnMove = any { StepMoveCapturing, MeleeAttack, EndPlayerTurn, stayFinished }
  action stepRevisit = any { StepMoveRevisiting, MeleeAttack, EndPlayerTurn, stayFinished }
  action stepThawFinished = any { StepMove, MeleeAttack, EndPlayerTurn, stayFinishedThawing }

  // ===== 不変条件 =====
  // 手番中のステップの判定は、要約の写し（pre*）と現在の状態の比較で行う。
  // 写しを残さない設定（TRACK_SNAPSHOT = false）では写しを使う部分を検査せず、遷移性質 propTurnTransitions に任せる。

  val la = lastAction
  val inTurnStep = TRACK_SNAPSHOT and (la.kind == StepMoveAction or la.kind == MeleeAttackAction)
  val afterEnd = TRACK_SNAPSHOT and la.kind == EndPlayerTurnAction

  def preUnit(id: UnitId): TurnUnit = la.preUnits.get(id)

  // P-01: 1マスに生存部隊は高々1体。
  val invP01_NoStacking = UNIT_IDS.forall(a => UNIT_IDS.forall(b =>
    (a != b and units.get(a).isAlive() and units.get(b).isAlive()) implies units.get(a).pos != units.get(b).pos
  ))

  // P-02: 行動枠・移動力の範囲と、手番外・消滅後の一時状態の最小化。
  val invP02_SlotAndMpBounds = and {
    0 <= remainingSlots,
    remainingSlots <= SLOTS_PER_TURN,
    UNIT_IDS.forall(id => 0 <= units.get(id).mp and units.get(id).mp <= MOVE_LIMIT),
    UNIT_IDS.filter(id => units.get(id).owner == activePlayer and units.get(id).actedThisTurn).size()
      <= SLOTS_PER_TURN - remainingSlots,
    UNIT_IDS.forall(id => {
      val u = units.get(id)
      and {
        (status == Finished or u.owner != activePlayer or not(u.isAlive())) implies and {
          u.mp == 0, not(u.actedThisTurn), not(u.hasMovedThisTurn), u.visitedThisTurn == Set(),
        },
        u.hasMovedThisTurn implies u.actedThisTurn,
        // 未行動の手番の部隊は移動力が満タン。行動した部隊は移動力を使っている。
        (status == Playing and u.owner == activePlayer and u.isAlive()) implies (u.actedThisTurn iff u.mp < MOVE_LIMIT),
      }
    }),
  }

  // P-03: 手番中のステップ（移動・攻撃）では領有が変わらない。手番終了では、手番の勢力の生存部隊が
  // 滞在していたマスだけが手番の勢力の領有になり、そのマスはすべて手番の勢力の領有になる（V3-05）。
  val invP03_OwnerOnlyUpdatedAtTurnEnd = and {
    inTurnStep implies tiles.keys().forall(t => tiles.get(t).owner == la.preTiles.get(t).owner),
    afterEnd implies tiles.keys().forall(t =>
      tiles.get(t).owner != la.preTiles.get(t).owner implies and {
        tiles.get(t).owner == Some(la.preActivePlayer),
        UNIT_IDS.exists(id => preUnit(id).owner == la.preActivePlayer and isAt(preUnit(id), t)),
      }),
    afterEnd implies UNIT_IDS.forall(id =>
      (preUnit(id).owner == la.preActivePlayer and preUnit(id).isAlive())
        implies tiles.get(preUnit(id).pos).owner == Some(la.preActivePlayer)),
    (TRACK_SNAPSHOT and la.kind == StayFinishedAction) implies tiles == la.preTiles,
  }

  // P-05（#5）: 進行中は首都を敵に領有されていない。空の敵首都を通過しただけで手番終了しても、
  // その首都の領有は変わらず、手番の勢力の勝ちにならない。移動・攻撃のステップでは決着しない。
  val invP05_EmptyCapitalPassDoesNotWin = and {
    status == Playing implies PLAYERS.forall(p => tiles.get(BOARD.capitals.get(p)).owner != Some(opponent(p))),
    afterEnd implies {
      val p = la.preActivePlayer
      val cap = BOARD.capitals.get(opponent(p))
      val passed = UNIT_IDS.exists(id => and {
        preUnit(id).owner == p,
        preUnit(id).isAlive(),
        preUnit(id).visitedThisTurn.contains(cap),
        preUnit(id).pos != cap,
      })
      val holds = UNIT_IDS.exists(id => preUnit(id).owner == p and isAt(preUnit(id), cap))
      (passed and not(holds)) implies and {
        tiles.get(cap).owner == la.preTiles.get(cap).owner,
        winner != winnerOf(p),
        winner != Draw,
      }
    },
    (la.kind == StepMoveAction or la.kind == MeleeAttackAction) implies status == Playing,
  }

  // P-06（V3-Q3）: 同一手番で訪問済みのマスへ戻らない。訪問記録・移動済みフラグは実際の位置と整合する。
  val invP06_NoRevisitWithinTurn = and {
    status == Playing implies UNIT_IDS.forall(id => {
      val u = units.get(id)
      (u.owner == activePlayer and u.isAlive()) implies and {
        u.visitedThisTurn.contains(u.pos),
        u.visitedThisTurn.contains(u.stationedAtTurnStart),
        u.hasMovedThisTurn iff u.pos != u.stationedAtTurnStart,
        u.hasMovedThisTurn iff u.visitedThisTurn.size() > 1,
        u.visitedThisTurn.size() + u.mp <= 1 + MOVE_LIMIT,
      }
    }),
    inTurnStep implies UNIT_IDS.forall(id =>
      (units.get(id).isAlive() and units.get(id).pos != preUnit(id).pos)
        implies not(preUnit(id).visitedThisTurn.contains(units.get(id).pos))),
  }

  // P-07（#7）: 1ステップの通行回数の増分は、そのマスへ実際に位置を変えて入った生存部隊の数
  // （移動 +1、撃破進入 +1、不発の攻撃先 +0、手番終了・決着後 0）。道路は通行回数だけで決まる。
  val invP07_TrafficAndRoadConsistency = and {
    tiles.keys().forall(t => tiles.get(t).hasRoad == (tiles.get(t).traffic >= ROAD_THRESHOLD)),
    (TRACK_SNAPSHOT and la.kind != NoAction) implies tiles.keys().forall(t =>
      tiles.get(t).traffic - la.preTiles.get(t).traffic == UNIT_IDS.filter(id => and {
        isAt(units.get(id), t),
        preUnit(id).pos != t,
      }).size()),
  }

  // P-10: 海は非占有・中立・通行0・道路なし。
  val invP10_SeaImpassableAndUnowned = BOARD.graph.tiles.forall(t =>
    BOARD.graph.terrain.get(t) != Land implies and {
      tiles.get(t).owner == None,
      tiles.get(t).traffic == 0,
      not(tiles.get(t).hasRoad),
      UNIT_IDS.forall(id => not(isAt(units.get(id), t))),
    })

  // P-11: 決着後は GameOver・残り枠0で、決着時の写しと観測項目がすべて一致する。
  val invP11_FinishedIsFrozen =
    if (status == Finished) and {
      frozen == Set(currentSnapshot),
      phase == GameOver,
      remainingSlots == 0,
      winner != NoWinner,
    } else and {
      frozen == Set(),
      postFinishSteps == 0,
      winner == NoWinner,
      phase == PlayerTurn,
    }

  // 決着は首都の領有と時間切れだけで決まる（D-06/V3-07 の引き分け、D-12 を含む）。
  val invWinnerMatchesCapitals = {
    val aFell = tiles.get(BOARD.capitals.get("A")).owner == Some("B")
    val bFell = tiles.get(BOARD.capitals.get("B")).owner == Some("A")
    and {
      (winner == Draw) iff (aFell and bFell),
      (winner == WinnerA) iff (bFell and not(aFell)),
      (winner == WinnerB) iff (aFell and not(bFell)),
      winner == TimeUp implies (turn == MAX_TURNS and activePlayer == "B"),
      1 <= turn,
      turn <= MAX_TURNS,
    }
  }

  val invHpRange = UNIT_IDS.forall(id => and {
    Set(0, 2, 4).contains(units.get(id).hp),
    units.get(id).isAlive() iff units.get(id).pos != OFF_BOARD,
    units.get(id).isAlive() implies isPassable(BOARD.graph, units.get(id).pos),
    units.get(id).owner == playerOf(id),
  })

  val invTrafficNonNegative = tiles.keys().forall(t => tiles.get(t).traffic >= 0)

  // 移動していない生存部隊は自勢力の領有マスにいる（手番終了で確定した領有を相手は上書きできない）。
  val invUnitStandsOnOwnLand = status == Playing implies UNIT_IDS.forall(id => {
    val u = units.get(id)
    (u.isAlive() and not(u.hasMovedThisTurn)) implies tiles.get(u.pos).owner == Some(u.owner)
  })

  // ===== 遷移の性質（TLC。要約 lastAction を使わず、遷移前後の状態だけで判定する） =====

  val allVars = (turn, activePlayer, phase, remainingSlots, status, winner, units, tiles, lastAction, frozen, postFinishSteps)

  // 遷移前後の観測項目だけで判定する（要約 lastAction・補助変数は使わない）。
  //   1. 同じ手番の中のステップでは領有が変わらない（V3-05）。
  //   2. 手番の切り替わり・決着では、手番の勢力の生存部隊がいたマスだけが手番の勢力の領有になる。
  //   3. 通行回数の増分は、実際に位置を変えてそのマスへ入った生存部隊の数（#7）。
  //   4. 同じ手番の中で、訪問済みマスへ戻らない（V3-Q3）。
  //   5. 決着後は観測項目を何も変えない（P-11）。
  // Quint では next(...) の値のフィールドを参照できず、ラムダの中でも使えないため、
  // 位置・領有・通行回数を値の写像にした val の next を、pure def に丸ごと渡して比べる。

  // 生存部隊の位置（消滅は OFF_BOARD）。
  val posMap: UnitId -> TileId = UNIT_IDS.mapBy(id => if (units.get(id).isAlive()) units.get(id).pos else OFF_BOARD)
  val ownerMap: TileId -> Owner = tiles.keys().mapBy(t => tiles.get(t).owner)
  val trafficMap: TileId -> int = tiles.keys().mapBy(t => tiles.get(t).traffic)
  val visitedMap: UnitId -> Set[TileId] = UNIT_IDS.mapBy(id => units.get(id).visitedThisTurn)

  // 手番の勢力の生存部隊がいる陸マスを手番の勢力の領有にした写像（captured とは別に書く）。
  val ownersAfterEnd: TileId -> Owner = ownerMap.keys().mapBy(t =>
    if (isPassable(BOARD.graph, t) and UNIT_IDS.exists(id => units.get(id).owner == activePlayer and posMap.get(id) == t))
      Some(activePlayer)
    else ownerMap.get(t))

  // 通行回数に、位置を変えてそのマスへ入った部隊の数を足す。
  // TRAFFIC_CAP で頭打ちにする（頭打ちしない設定では TS エンジンと同じ増分）。
  pure def plusEntries(traffic: TileId -> int, pre: UnitId -> TileId, post: UnitId -> TileId, cap: int): TileId -> int =
    traffic.keys().mapBy(t => capTraffic(traffic.get(t) + UNIT_IDS.filter(id => post.get(id) == t and pre.get(id) != t).size(), cap))

  // 位置が変わった生存部隊は、遷移前に訪問していないマスにいる。
  pure def noRevisit(visited: UnitId -> Set[TileId], pre: UnitId -> TileId, post: UnitId -> TileId): bool =
    UNIT_IDS.forall(id => (post.get(id) != OFF_BOARD and post.get(id) != pre.get(id)) implies not(visited.get(id).contains(post.get(id))))

  temporal propTurnTransitions = always(and {
    (status == Playing and next(status) == Playing and next(turn) == turn and next(activePlayer) == activePlayer)
      implies and {
        next(ownerMap) == ownerMap,
        noRevisit(visitedMap, posMap, next(posMap)),
      },
    (status == Playing and not(and { next(status) == Playing, next(turn) == turn, next(activePlayer) == activePlayer }))
      implies next(ownerMap) == ownersAfterEnd,
    next(trafficMap) == plusEntries(trafficMap, posMap, next(posMap), TRAFFIC_CAP),
    status == Finished implies and {
      next(turn) == turn,
      next(activePlayer) == activePlayer,
      next(phase) == phase,
      next(remainingSlots) == remainingSlots,
      next(status) == status,
      next(winner) == winner,
      next(units) == units,
      next(tiles) == tiles,
    },
  }.orKeep(allVars))
}

module f1_turn_helpers {
  import f1_turn_types.* from "./f1_turn_types"
  import f1_turn_rules.*

  pure val GONE: (TileId, int) = (OFF_BOARD, 0)

  // A0・A1・B0・B1 の (位置, HP) から部隊を作る。A が手番の開始状態。
  pure def placed(a0: (TileId, int), a1: (TileId, int), b0: (TileId, int), b1: (TileId, int)): UnitId -> TurnUnit = {
    val spec = Map("A0" -> a0, "A1" -> a1, "B0" -> b0, "B1" -> b1)
    UNIT_IDS.mapBy(id => {
      val pos = spec.get(id)._1
      val hp = spec.get(id)._2
      val u = {
        owner: playerOf(id), pos: pos, hp: hp, mp: 0, actedThisTurn: false, hasMovedThisTurn: false,
        visitedThisTurn: Set(), stationedAtTurnStart: pos,
      }
      if (hp <= 0) removed(u) else if (playerOf(id) == "A") startUnit(u) else u
    })
  }

  // 生存部隊の位置をその勢力の領有にした盤面（それ以外は初期領有）。
  pure def tilesFor(b: HexBoard, us: UnitId -> TurnUnit): TileId -> TileState =
    captured(b.graph, us, captured(b.graph, us, initialTiles(b), "A"), "B")
}

// 10ターン時間切れ（D-12）用の縮約（ADR-V3-M1-01、Option A+B）。操作できる部隊を A0・B0 に絞り、
// 遷移前の写しを残さず（TRACK_SNAPSHOT = false）、通行回数を道路化の閾値で頭打ちにする（TRAFFIC_CAP = ROAD_THRESHOLD）。
module f1_turn_ten_turns {
  import f1_turn_types.* from "./f1_turn_types"
  import f1_turn_rules.*
  import f1_turn_helpers.*
  import f1_turn_machine(
    BOARD = BOARD_2X4_HEX, MAX_TURNS = 10, PLOTTABLE = Set("A0", "B0"), TRACK_SNAPSHOT = false, TRAFFIC_CAP = ROAD_THRESHOLD
  ).*

  val allInvariants = and {
    invP01_NoStacking, invP02_SlotAndMpBounds, invP03_OwnerOnlyUpdatedAtTurnEnd, invP05_EmptyCapitalPassDoesNotWin,
    invP06_NoRevisitWithinTurn, invP07_TrafficAndRoadConsistency, invP10_SeaImpassableAndUnowned, invP11_FinishedIsFrozen,
    invWinnerMatchesCapitals, invHpRange, invTrafficNonNegative, invUnitStandsOnOwnLand,
  }

  // 両勢力が20回手番を終えると、10ターン目のB手番終了で時間切れになる。
  run timeUpAfterTenTurnsTest =
    init.then(19.reps(_ => EndPlayerTurn))
      .expect(and { turn == 10, activePlayer == "B", status == Playing, allInvariants })
      .then(EndPlayerTurn)
      .expect(and {
        status == Finished, winner == TimeUp, phase == GameOver, remainingSlots == 0, turn == 10, allInvariants,
      })
      .then(stayFinished)
      .expect(and { frozen == Set(currentSnapshot), postFinishSteps == 1, allInvariants })
      .then(stayFinished)
      .expect(and { postFinishSteps == 1, allInvariants })

  // 負例: 時間切れの後は、移動・攻撃・手番終了のどれもできない。
  run noMoveAfterTimeUpTest = init.then(20.reps(_ => EndPlayerTurn)).then(stepMoveWith("A0", 6).fail())
  run noEndAfterTimeUpTest = init.then(20.reps(_ => EndPlayerTurn)).then(EndPlayerTurn.fail())

  // 負例: 9ターン目では時間切れにならない。
  run noTimeUpBeforeLastTurnTest =
    init.then(18.reps(_ => EndPlayerTurn)).expect(and { turn == 10, activePlayer == "A", status == Playing })

  // 負例: 縮約では A1・B1 を操作できない。
  run unplottableUnitCannotActTest = init.then(stepMoveWith("A1", 1).fail())
  run plottableUnitCanActTest = init.then(stepMoveWith("A0", 6)).expect(allInvariants)

  // Option A: 要約には種別と手番の勢力だけが残り、遷移前の写しは固定値。
  run snapshotNotTrackedTest = init.then(stepMoveWith("A0", 6)).expect(and {
    lastAction.kind == StepMoveAction, lastAction.player == "A", lastAction.unit == NO_UNIT,
    lastAction.preUnits == BLANK_UNITS, lastAction.preTiles == BLANK_TILES, allInvariants,
  })

  // Option B: A0 が 3↔6 を往復すると、マス6の通行回数は閾値2で頭打ちになり、道路化は保たれる。
  run trafficCappedAtThresholdTest =
    init
      .then(stepMoveWith("A0", 6)).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(stepMoveWith("A0", 3)).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(stepMoveWith("A0", 6))
      .expect(and { tiles.get(6).traffic == 2, tiles.get(6).hasRoad, allInvariants })
      .then(EndPlayerTurn).then(EndPlayerTurn)
      .then(stepMoveWith("A0", 3)).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(stepMoveWith("A0", 6))
      .expect(and { tiles.get(6).traffic == 2, tiles.get(6).hasRoad, tiles.get(3).traffic == 2, allInvariants })

  // 頭打ちの純粋関数: 閾値までは通常の増分と同じで、道路化の判定は変わらない。
  run capTrafficTest = all {
    assert(capTraffic(1, ROAD_THRESHOLD) == 1),
    assert(capTraffic(2, ROAD_THRESHOLD) == 2),
    assert(capTraffic(3, ROAD_THRESHOLD) == 2),
    assert(capTraffic(7, NO_TRAFFIC_CAP) == 7),
    assert(0.to(6).forall(n => (capTraffic(n, ROAD_THRESHOLD) >= ROAD_THRESHOLD) iff (n >= ROAD_THRESHOLD))),
  }
}

// 主設定: 2×4ヘクス・2ターン・全部隊を操作できる。
module f1_turn_movement {
  import f1_turn_types.* from "./f1_turn_types"
  import f1_turn_rules.*
  import f1_turn_helpers.*
  import f1_turn_machine(
    BOARD = BOARD_2X4_HEX, MAX_TURNS = 2, PLOTTABLE = UNIT_IDS, TRACK_SNAPSHOT = true, TRAFFIC_CAP = NO_TRAFFIC_CAP
  ).*

  val allInvariants = and {
    invP01_NoStacking, invP02_SlotAndMpBounds, invP03_OwnerOnlyUpdatedAtTurnEnd, invP05_EmptyCapitalPassDoesNotWin,
    invP06_NoRevisitWithinTurn, invP07_TrafficAndRoadConsistency, invP10_SeaImpassableAndUnowned, invP11_FinishedIsFrozen,
    invWinnerMatchesCapitals, invHpRange, invTrafficNonNegative, invUnitStandsOnOwnLand,
  }

  def ownerOf(t: TileId): Owner = tiles.get(t).owner
  def trafficOf(t: TileId): int = tiles.get(t).traffic
  def posOf(id: UnitId): TileId = units.get(id).pos
  def hpOf(id: UnitId): int = units.get(id).hp

  // ===== 初期状態 =====

  run initialStateTest = init.expect(and {
    turn == 1, activePlayer == "A", phase == PlayerTurn, remainingSlots == 2, status == Playing, winner == NoWinner,
    posOf("A0") == 3, posOf("A1") == 2, posOf("B0") == 4, posOf("B1") == 5,
    UNIT_IDS.forall(id => hpOf(id) == INITIAL_HP),
    units.get("A0").mp == 2, units.get("A0").visitedThisTurn == Set(3), units.get("A0").stationedAtTurnStart == 3,
    units.get("B0").mp == 0, units.get("B0").visitedThisTurn == Set(), units.get("B0").stationedAtTurnStart == 4,
    ownerOf(2) == Some("A"), ownerOf(3) == Some("A"), ownerOf(4) == Some("B"), ownerOf(5) == Some("B"),
    ownerOf(1) == None, ownerOf(6) == None,
    allInvariants,
  })

  // ===== StepMove =====

  // 1歩目で行動枠を1つ使い、到着マスの通行回数だけ +1。領有は変えない（V3-05）。
  run stepMoveTest = init.then(stepMoveWith("A1", 1)).expect(and {
    posOf("A1") == 1, units.get("A1").mp == 1, units.get("A1").actedThisTurn, units.get("A1").hasMovedThisTurn,
    units.get("A1").visitedThisTurn == Set(2, 1), remainingSlots == 1,
    trafficOf(1) == 1, trafficOf(2) == 0, ownerOf(1) == None, ownerOf(2) == Some("A"),
    allInvariants,
  })

  // W-01 の形: 1歩で止めて手番終了すると到着マスを領有する。離れたマスの領有は残る。
  run stepStopCaptureTest = init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn).expect(and {
    ownerOf(1) == Some("A"), ownerOf(2) == Some("A"), activePlayer == "B", remainingSlots == 2, turn == 1,
    units.get("A1").mp == 0, units.get("A1").visitedThisTurn == Set(), units.get("A1").stationedAtTurnStart == 2,
    units.get("B0").mp == 2, units.get("B0").visitedThisTurn == Set(4), units.get("B0").stationedAtTurnStart == 4,
    allInvariants,
  })

  // W-02 の形: B0 が 4→1（中立）→5 と抜けると、1 は中立のまま通行1、到着の5だけがB。
  run twoStepPassNonCaptureTest =
    init.then(EndPlayerTurn).then(stepMoveWith("B1", 6)).then(stepMoveWith("B0", 1)).then(stepMoveWith("B0", 5))
      .expect(and { ownerOf(1) == None, trafficOf(1) == 1, units.get("B0").mp == 0, remainingSlots == 0, allInvariants })
      .then(EndPlayerTurn)
      .expect(and {
        ownerOf(1) == None, ownerOf(5) == Some("B"), ownerOf(6) == Some("B"), ownerOf(4) == Some("B"),
        turn == 2, activePlayer == "A", allInvariants,
      })

  // V3-Q1: 1歩後に別部隊へ切り替えても、元の部隊は残り1MPで2歩目を歩ける。行動枠は部隊ごとに1つ。
  run switchUnitsTest =
    init.then(stepMoveWith("A0", 6)).expect(remainingSlots == 1)
      .then(stepMoveWith("A1", 1)).expect(remainingSlots == 0)
      .then(stepMoveWith("A0", 2)).expect(and {
        remainingSlots == 0, posOf("A0") == 2, units.get("A0").mp == 0, posOf("A1") == 1, allInvariants,
      })

  // V3-Q2 / W-04 の形: 1歩目の後の攻撃が不発なら、1歩目のマスに留まる。攻撃先の通行回数は +0。
  run stepThenAttackFailTest = init.then(stepMoveWith("A1", 1)).then(meleeAttackWith("A1", 5)).expect(and {
    posOf("A1") == 1, hpOf("A1") == 2, units.get("A1").mp == 0, posOf("B1") == 5, hpOf("B1") == 2,
    trafficOf(1) == 1, trafficOf(5) == 0, ownerOf(5) == Some("B"), ownerOf(1) == None,
    lastAction.killed == false, allInvariants,
  })

  // W-05 の形: 撃破すると無傷で進入し、通行 +1。領有は手番終了で確定する。
  run attackKillAdvanceTest =
    init.then(stepMoveWith("A1", 1)).then(meleeAttackWith("A1", 5)).then(EndPlayerTurn)
      .then(meleeAttackWith("B1", 1))
      .expect(and {
        posOf("B1") == 1, hpOf("B1") == 2, hpOf("A1") == 0, posOf("A1") == OFF_BOARD,
        trafficOf(1) == 2, units.get("B1").mp == 0, ownerOf(1) == Some("A"), allInvariants,
      })
      .then(EndPlayerTurn)
      .expect(and { ownerOf(1) == Some("B"), ownerOf(5) == Some("B"), allInvariants })

  // 反撃で攻撃側が消滅する（HP2で HP4 を攻撃）。両者の位置と通行回数は変わらない。
  run counterKillsAttackerTest =
    initWith(placed((3, 4), (1, 2), (4, 4), (5, 4)), tilesFor(BOARD_2X4_HEX, placed((3, 4), (1, 2), (4, 4), (5, 4))))
      .then(meleeAttackWith("A1", 5))
      .expect(and {
        hpOf("A1") == 0, posOf("A1") == OFF_BOARD, hpOf("B1") == 2, posOf("B1") == 5, trafficOf(5) == 0,
        remainingSlots == 1, allInvariants,
      })

  // #5 / W-06 の形: 空の敵首都4を通過して5へ抜けて手番終了しても決着しない。
  run emptyCapitalPassTest =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 6)).then(stepMoveWith("B0", 5)).then(stepMoveWith("B0", 2)).then(EndPlayerTurn)
      .then(stepMoveWith("A1", 4)).expect(and { status == Playing, ownerOf(4) == Some("B"), allInvariants })
      .then(stepMoveWith("A1", 5)).then(EndPlayerTurn)
      .expect(and {
        status == Playing, winner == NoWinner, ownerOf(4) == Some("B"), ownerOf(5) == Some("A"), allInvariants,
      })

  // W-07 の形: 敵首都に留まって手番終了すると陥落で決着し、その後は何も変わらない（P-11）。
  run capitalFallFrozenTest =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 6)).then(stepMoveWith("B0", 5)).then(stepMoveWith("B0", 2)).then(EndPlayerTurn)
      .then(stepMoveWith("A1", 4)).then(EndPlayerTurn)
      .expect(and {
        status == Finished, winner == WinnerA, phase == GameOver, remainingSlots == 0, ownerOf(4) == Some("A"),
        frozen == Set(currentSnapshot), postFinishSteps == 0, allInvariants,
      })
      .then(stayFinished)
      .expect(and { frozen == Set(currentSnapshot), postFinishSteps == 1, allInvariants })
      .then(stepMoveWith("A0", 6).fail())

  // W-08 の形: 2の2回目の進入で通行2・道路化。
  run roadBuiltTest =
    init.then(stepMoveWith("A1", 6)).then(stepMoveWith("A0", 2)).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(stepMoveWith("A0", 3)).then(stepMoveWith("A1", 2))
      .expect(and { trafficOf(2) == 2, tiles.get(2).hasRoad, not(tiles.get(3).hasRoad), allInvariants })

  // D-06 / V3-07: 両首都が陥落していれば引き分け（逐次制では同時成立しないので純粋関数で確かめる）。
  run drawWhenBothCapitalsFallTest = all {
    val ts = initialTiles(BOARD_2X4_HEX)
    val both = ts.set(3, { ...ts.get(3), owner: Some("B") }).set(4, { ...ts.get(4), owner: Some("A") })
    and {
      assert(decide(BOARD_2X4_HEX, both) == Draw),
      assert(decide(BOARD_2X4_HEX, ts.set(4, { ...ts.get(4), owner: Some("A") })) == WinnerA),
      assert(decide(BOARD_2X4_HEX, ts.set(3, { ...ts.get(3), owner: Some("B") })) == WinnerB),
      assert(decide(BOARD_2X4_HEX, ts) == NoWinner),
    }
  }

  // ===== 負例: 不正な操作はできない =====

  run cannotMoveIntoSeaTest = init.then(stepMoveWith("A0", 7).fail())
  run cannotMoveNonAdjacentTest = init.then(stepMoveWith("A1", 4).fail())
  run cannotStackOnFriendTest = init.then(stepMoveWith("A0", 2).fail())
  run cannotMoveOntoEnemyTest = init.then(stepMoveWith("A1", 1)).then(stepMoveWith("A1", 5).fail())
  run cannotMoveOffBoardTest = init.then(stepMoveWith("A1", OFF_BOARD).fail())
  run cannotMoveOpponentUnitTest = init.then(stepMoveWith("B1", 6).fail())
  // V3-Q3: 往復禁止。
  run cannotRevisitTest = init.then(stepMoveWith("A1", 1)).then(stepMoveWith("A1", 2).fail())
  run cannotReturnToStartTest =
    init.then(EndPlayerTurn).then(stepMoveWith("B1", 6)).then(stepMoveWith("B1", 5).fail())

  // 移動力2を使い切ると3歩目は歩けない（B1 不在の盤面: A1 が 2→1→5、5→6 は不可）。
  pure val OPEN_UNITS = placed((3, 4), (2, 4), (4, 4), GONE)
  run cannotStepThirdTimeTest =
    initWith(OPEN_UNITS, tilesFor(BOARD_2X4_HEX, OPEN_UNITS))
      .then(stepMoveWith("A1", 1)).then(stepMoveWith("A1", 5)).expect(and { units.get("A1").mp == 0, allInvariants })
      .then(stepMoveWith("A1", 6).fail())

  // 攻撃後は移動できない（mp = 0）。
  run cannotMoveAfterAttackTest =
    init.then(stepMoveWith("A1", 1)).then(meleeAttackWith("A1", 5)).then(stepMoveWith("A1", 2).fail())
  // 味方・空マス・隣接しない敵は攻撃できない。
  run cannotAttackFriendTest = init.then(meleeAttackWith("A0", 2).fail())
  run cannotAttackEmptyTest = init.then(meleeAttackWith("A1", 1).fail())
  run cannotAttackNonAdjacentTest = init.then(meleeAttackWith("A1", 4).fail())
  run cannotAttackInOpponentTurnTest = init.then(meleeAttackWith("B1", 6).fail())

  // 行動枠: 2部隊が行動した後も、行動済みの部隊は残りMPで動ける。未行動の部隊は残り枠0では動けない。
  run noSlotForThirdUnitTest = all {
    // 仮に A 部隊が3体いても、残り枠0なら未行動の部隊は操作できない（規則の純粋関数で確かめる）。
    val us = placed((3, 4), (2, 4), (4, 4), (5, 4))
    and {
      assert(not(canCommand(us, "A", 0, "A0"))),
      assert(canCommand({ us.set("A0", { ...us.get("A0"), actedThisTurn: true, mp: 1 }) }, "A", 0, "A0")),
      assert(not(canCommand({ us.set("A0", { ...us.get("A0"), actedThisTurn: true, mp: 0 }) }, "A", 2, "A0"))),
    }
  }

  // ===== 負例: 壊れた遷移を不変条件が拒否する（不変条件が空虚でない） =====

  run captureOnMoveIsRejectedTest = init.then(stepMoveCapturing("A1", 1)).expect(and {
    ownerOf(1) == Some("A"),
    not(invP03_OwnerOnlyUpdatedAtTurnEnd),
  })

  // 負例の遷移は再訪ガードだけを外し、訪問記録の更新は保つ（初回の移動では P-06 を破らない）。
  run revisitIsRejectedTest =
    init.then(stepMoveRevisiting("A1", 1))
      .expect(and { units.get("A1").visitedThisTurn == Set(2, 1), invP06_NoRevisitWithinTurn, allInvariants })
      .then(stepMoveRevisiting("A1", 2))
      .expect(and { posOf("A1") == 2, not(invP06_NoRevisitWithinTurn) })

  run thawAfterFinishIsRejectedTest =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 6)).then(stepMoveWith("B0", 5)).then(stepMoveWith("B0", 2)).then(EndPlayerTurn)
      .then(stepMoveWith("A1", 4)).then(EndPlayerTurn)
      .then(stayFinishedThawingWith("A1"))
      // 決着後に1部隊の MP だけが変わる。タイルは変えないので P-03・P-07 は保たれる。
      // P-02 は Finished で mp == 0 を求めるので P-02 も破れる（P-02 と P-11 の重なり、V3-A01-R1-m01）。残る10個は成立する。
      .expect(and {
        status == Finished, units.get("A1").mp == MOVE_LIMIT,
        not(invP11_FinishedIsFrozen), not(invP02_SlotAndMpBounds),
        invP01_NoStacking, invP03_OwnerOnlyUpdatedAtTurnEnd, invP05_EmptyCapitalPassDoesNotWin,
        invP06_NoRevisitWithinTurn, invP07_TrafficAndRoadConsistency, invP10_SeaImpassableAndUnowned,
        invWinnerMatchesCapitals, invHpRange, invTrafficNonNegative, invUnitStandsOnOwnLand,
      })

  // P-11 単独の分離（V3-A01-R1-m01）: 決着後に生存部隊1体の stationedAtTurnStart だけを隣接する陸マスへ変える。
  // 手番開始位置は P-02・P-06（進行中のみ）・P-03・P-07 のどれも決着後には参照しないので、12個のうち P-11 だけが破れる。
  run corruptStationedAfterFinishIsRejectedTest =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 6)).then(stepMoveWith("B0", 5)).then(stepMoveWith("B0", 2)).then(EndPlayerTurn)
      .then(stepMoveWith("A1", 4)).then(EndPlayerTurn)
      .expect(and { status == Finished, units.get("A1").stationedAtTurnStart == 1, allInvariants })
      .then(stayFinishedCorruptStationedWith("A1", 5))
      .expect(and {
        status == Finished, units.get("A1").stationedAtTurnStart == 5, posOf("A1") == 4, units.get("A1").mp == 0,
        not(invP11_FinishedIsFrozen),
        invP01_NoStacking, invP02_SlotAndMpBounds, invP03_OwnerOnlyUpdatedAtTurnEnd, invP05_EmptyCapitalPassDoesNotWin,
        invP06_NoRevisitWithinTurn, invP07_TrafficAndRoadConsistency, invP10_SeaImpassableAndUnowned,
        invWinnerMatchesCapitals, invHpRange, invTrafficNonNegative, invUnitStandsOnOwnLand,
      })

  // 通行回数の偽装（進入なしに +1）は P-07 が拒否する。
  run trafficWithoutEntryIsRejectedTest =
    init.then(stepMoveWith("A1", 1))
      .then(applyInTurn(units, enteredTile(tiles, 6), remainingSlots,
        summary(StepMoveAction, "A0", 3, 6, 0, 0, false, turn, activePlayer, remainingSlots, units, tiles)))
      .expect(not(invP07_TrafficAndRoadConsistency))

  // 空の敵首都の通過で陥落させる偽の状態は P-05 が拒否する。
  run passCaptureIsRejectedTest =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 6)).then(stepMoveWith("B0", 5)).then(stepMoveWith("B0", 2)).then(EndPlayerTurn)
      .then(stepMoveWith("A1", 4)).then(stepMoveWith("A1", 5))
      .then(applyInTurn(units, tiles.set(4, { ...tiles.get(4), owner: Some("A") }), remainingSlots, lastAction))
      .expect(and { not(invP05_EmptyCapitalPassDoesNotWin), not(invWinnerMatchesCapitals) })
}
