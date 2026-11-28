// M3 F0: F1（交互逐次ターン・行動枠2・移動力2・近接・撃破進入・撃破数）＋ F2（通行2回の共有道路・首都からの BFS 補給接続・
// 敵遮断/再接続）＋ F3（EndPlayerTurn の8段階・先着 +1 と harvestedThisTurn の1ターン1回制限・安定生産 +2/+1・
// 接続自領の自動回復 +1・経済勝利・10T 正式 VP 決着・D-06 Draw・P-11 凍結）を BOARD_2X4_HEX 上で統合したモデル。
//
// 1 Quintステップ = 1つの操作（StepMove / MeleeAttack / EndPlayerTurn / 決着後の stayFinished）。
// 状態変数13個は TS コア（src/core の EngineState）の観測項目と1対1に対応し、MBT（tests/mbt）でダミー除外なしに全項目を比べる。
//
// ADR-M3-01: F0 は BFS（foldl）を含むので Apalache の有界 SMT 検査は行わない。Apalache は型検査と TLA+ 変換だけに使い、
// 全状態網羅・負例・Witness は TLC（tlc2.TLC）で行う。TLC 向けの高速化（M3-T01a / M3-T01b の実測による）:
//   - BFS は reach と pass の上で量化する TLC 最速形（reach ∪ { u ∈ pass | reach に隣接 }）。隣接は盤面定数の表 ADJ を引く。
//   - 重い中間値（滞在・領有・補給接続・生産・回復）は単一要素集合の nondet で1回だけ評価する
//     （Quint の val は TLA+ の LET になり、関数構築子の中から参照すると参照のたびに評価し直されるため）。
//   - P-05 は冪集合を使わず、BFS と別の方法（隣接関係の推移閉包、Warshall 法）で求めた閉包と比べる。
//
// EndPlayerTurn の解決順序（M3-05、TS の resolveEndPlayerTurn と同じ）:
//   ① 領有確定＋先着ボーナス → ② 両勢力の補給接続の再計算 → ③ 首都陥落（決着ならここで終了。生産・回復しない）
//   → ④ 安定生産（未収穫の自国陸マス、接続 +2 / 飛び地 +1。収穫済みにする）→ ⑤ 接続自国領での自動回復（+1、上限は初期HP）
//   → ⑥ 経済勝利（両勢力。同時達成は Draw）→ ⑦ B 手番かつ turn >= MAX_TURNS なら正式 VP 決着（VP → 接続領土数 → 資金 → Draw）
//   → ⑧ 未決着なら手番交代（B の後は turn + 1、全マスの収穫済みを解除）。
//
// P-08・P-09 は v0.2 の性質（処理順非依存・同着相打ち）が v0.3 で前提解消となった番号を、M3 の F0 で
// 「P-08 自動回復」「P-09 決着・VP 内訳・撃破数の整合」として使う（docs/handoffs/tasks/M3-T03-report.md に記載）。
//
// モジュール:
//   f0_mvp_rules      状態を持たない規則（型・盤面の隣接表・補給通過・BFS・独立な閉包・VP）
//   f0_mvp_machine    状態機械・不変条件 P-01〜P-12・時相性質・負例専用の壊れた遷移
//   f0_mvp_main       2×4・2ターン・4部隊・遷移前の写しあり（TLC 全探索・MBT トレース生成）
//   f0_mvp_ten_turns  2×4・10ターン・A0 だけ操作・写しなし・通行回数を閾値で頭打ち（TLC 全探索と weakFair 時相）
//   Witness は formal/witnesses/f0_witnesses.qnt（TRACK_HISTORY = true）が同じ機械を使う。

module f0_mvp_rules {
  import f1_turn_types.* from "./f1_turn_types"
  import f1_turn_rules.* from "./f1_turn_movement"

  // マス。harvestedThisTurn は「このターン（A・B 共通）に先着ボーナスか安定生産を得た」（M3-02）。
  type F0Tile = { owner: Owner, traffic: int, hasRoad: bool, harvestedThisTurn: bool }

  // 決着の理由（TS の VictoryReason と1対1: NoReason = "None"、DrawResult = "Draw"）。引き分けはどの規則でも DrawResult。
  type VictoryReason = NoReason | CapitalFall | EconomicVictory | VpVictory | DrawResult

  // VP の内訳（TS の VpBreakdown と同じ項目名）。決着するまでは NoVp。
  type VpRecord = { connectedTiles: int, enclaveTiles: int, treasury: int, defeatedEnemies: int, total: int }
  type VpState = NoVp | VpOf(PlayerId -> VpRecord)

  // RuleConfig（M3-03、2倍整数スケール）。経済勝利の閾値はインスタンスごとの const。
  pure val CONNECTED_INCOME = 2
  pure val ENCLAVE_INCOME = 1
  pure val FIRST_ARRIVAL_INCOME = 1
  pure val HEAL_AMOUNT = 1
  pure val VP_CONNECTED = 4
  pure val VP_ENCLAVE = 2
  pure val VP_TREASURY = 1
  pure val VP_DEFEAT = 4

  pure def initialF0Tiles(b: HexBoard): TileId -> F0Tile =
    b.graph.tiles.mapBy(t => { owner: b.territory.get(t), traffic: 0, hasRoad: false, harvestedThisTurn: false })

  // 実際の進入だけが通行回数を +1 する（#7）。cap は f1_turn_rules.capTraffic を参照。
  pure def enteredF0(ts: TileId -> F0Tile, t: TileId, cap: int): TileId -> F0Tile = {
    val n = capTraffic(ts.get(t).traffic + 1, cap)
    ts.set(t, { ...ts.get(t), traffic: n, hasRoad: n >= ROAD_THRESHOLD })
  }

  pure def adjacencyOf(g: HexGraph): TileId -> Set[TileId] = g.tiles.mapBy(t => neighbors(g, t))

  // M3-04 / C-01: 勢力 p の補給が通れるマス（敵の生存部隊がいない、かつ自領か中立の道路）。
  pure def supplyPassable(ts: TileId -> F0Tile, us: UnitId -> TurnUnit, p: PlayerId, t: TileId): bool = and {
    not(hasEnemyAt(us, p, t)),
    or { ts.get(t).owner == Some(p), and { ts.get(t).owner == None, ts.get(t).hasRoad } },
  }

  // TLC 最速形の有界 BFS: 首都（通れるときだけ）から、通れる隣接マスへタイル数 - 1 回だけ広げる。
  pure def bfsBy(adj: TileId -> Set[TileId], n: int, cap: TileId, pass: Set[TileId]): Set[TileId] = {
    val start = if (pass.contains(cap)) Set(cap) else Set()
    range(1, n).foldl(start, (reach, _) => reach.union(pass.filter(u => reach.exists(t => adj.get(t).contains(u)))))
  }

  // 補給接続（M3-04）: 首都から通れるマスだけで届く自領。初期状態と毎操作の後に再計算する（I-03 案A）。
  pure def connectedOf(
    g: HexGraph, adj: TileId -> Set[TileId], caps: PlayerId -> TileId, ts: TileId -> F0Tile, us: UnitId -> TurnUnit
  ): PlayerId -> Set[TileId] =
    PLAYERS.mapBy(p => bfsBy(adj, g.tiles.size(), caps.get(p), g.tiles.filter(t => supplyPassable(ts, us, p, t)))
      .filter(t => ts.get(t).owner == Some(p)))

  // P-05 の独立な基準: 通れるマスの上の隣接関係の推移閉包（Warshall 法、BFS とは別の計算）で首都から届くマス。
  pure def closureByWarshall(tiles: Set[TileId], adj: TileId -> Set[TileId], pass: Set[TileId], cap: TileId): Set[TileId] = {
    val pairs = tuples(pass, pass)
    val rel0 = pairs.filter(((a, b)) => a == b or adj.get(a).contains(b))
    val rel = tiles.fold(rel0, (r, k) => r.union(pairs.filter(((i, j)) => r.contains((i, k)) and r.contains((k, j)))))
    pass.filter(t => rel.contains((cap, t)))
  }

  pure def ownedLandOf(lands: Set[TileId], ts: TileId -> F0Tile, p: PlayerId): Set[TileId] =
    lands.filter(t => ts.get(t).owner == Some(p))

  // 正式 VP（M3-03）: 接続領土×4 ＋ 飛び地×2 ＋ 資金×1 ＋ 撃破数×4。
  pure def vpRecordOf(
    lands: Set[TileId], ts: TileId -> F0Tile, conn: PlayerId -> Set[TileId], tr: PlayerId -> int, df: PlayerId -> int, p: PlayerId
  ): VpRecord = {
    val c = conn.get(p).size()
    val e = ownedLandOf(lands, ts, p).size() - c
    {
      connectedTiles: VP_CONNECTED * c,
      enclaveTiles: VP_ENCLAVE * e,
      treasury: VP_TREASURY * tr.get(p),
      defeatedEnemies: VP_DEFEAT * df.get(p),
      total: VP_CONNECTED * c + VP_ENCLAVE * e + VP_TREASURY * tr.get(p) + VP_DEFEAT * df.get(p),
    }
  }

  // VP → 接続領土数 → 所持資金 → Draw（D-12）。
  pure def vpWinnerOf(vp: PlayerId -> VpRecord, conn: PlayerId -> Set[TileId], tr: PlayerId -> int): Winner = {
    val va = vp.get("A").total
    val vb = vp.get("B").total
    val ca = conn.get("A").size()
    val cb = conn.get("B").size()
    if (va > vb) WinnerA else if (vb > va) WinnerB
    else if (ca > cb) WinnerA else if (cb > ca) WinnerB
    else if (tr.get("A") > tr.get("B")) WinnerA else if (tr.get("B") > tr.get("A")) WinnerB
    else Draw
  }

  // 首都の領有だけで決める。両首都陥落は Draw（V3-07 / D-06）。
  pure def capitalOutcome(b: HexBoard, ts: TileId -> F0Tile): Winner = {
    val aFell = ts.get(b.capitals.get("A")).owner == Some("B")
    val bFell = ts.get(b.capitals.get("B")).owner == Some("A")
    if (aFell and bFell) Draw else if (bFell) WinnerA else if (aFell) WinnerB else NoWinner
  }

  pure def sumOver(s: Set[TileId], f: TileId => int): int = s.fold(0, (acc, t) => acc + f(t))
}

module f0_mvp_machine {
  import f1_turn_types.* from "./f1_turn_types"
  import f1_turn_rules.* from "./f1_turn_movement"
  import f0_mvp_rules.*

  const BOARD: HexBoard
  const MAX_TURNS: int
  // 操作できる部隊（通常は UNIT_IDS。10T の縮約では A0 だけ、Witness W0-08 では A0・B0）。
  const PLOTTABLE: Set[UnitId]
  // true なら lastAction に遷移前の写し（pre*）と操作・精算の詳細を残し、不変条件で遷移前後を比べる。
  // false なら種別と手番の勢力だけを残す（状態数の抑制）。遷移の正しさは時相性質 propF0Transitions で調べる。
  const TRACK_SNAPSHOT: bool
  // true なら Witness 用の履歴（history）を残す。false なら固定値（TLC 全探索用）。
  const TRACK_HISTORY: bool
  // 通行回数の頭打ち（NO_TRAFFIC_CAP なら頭打ちしない。TS と比べるインスタンスは必ず NO_TRAFFIC_CAP）。
  const TRAFFIC_CAP: int
  const ECONOMIC_TILES: int
  const ECONOMIC_TREASURY: int

  // 直近の1ステップの要約（検査用）。pre* は遷移前の値の写し。精算の集合は手番終了でだけ埋まる。
  type F0Summary = {
    kind: ActionKind,
    player: PlayerId,
    unit: UnitId,
    fromTile: TileId,
    toTile: TileId,
    dealt: int,
    taken: int,
    killed: bool,
    roadBuilt: Set[TileId],
    captured: Set[TileId],
    firstArrival: Set[TileId],
    stableConnected: Set[TileId],
    stableEnclave: Set[TileId],
    healed: Set[UnitId],
    preTurn: int,
    preActivePlayer: PlayerId,
    preRemainingSlots: int,
    preUnits: UnitId -> TurnUnit,
    preTiles: TileId -> F0Tile,
    preTreasury: PlayerId -> int,
    preDefeated: PlayerId -> int,
  }

  // 決着後に変わってはならない観測項目のすべて（P-11）。
  type F0Snapshot = {
    turn: int,
    activePlayer: PlayerId,
    phase: Phase,
    remainingSlots: int,
    status: GameStatus,
    winner: Winner,
    victoryReason: VictoryReason,
    units: UnitId -> TurnUnit,
    tiles: TileId -> F0Tile,
    treasury: PlayerId -> int,
    connectedTiles: PlayerId -> Set[TileId],
    defeatedEnemyCount: PlayerId -> int,
    vpBreakdown: VpState,
  }

  // Witness 用の履歴（規則の判定には使わない）。
  type F0History = {
    // 接続から切れて飛び地になった自領（領有を失うと消える）。
    cut: PlayerId -> Set[TileId],
    // そのうち、飛び地の安定生産（+1）を得たマス。
    cutIncome: PlayerId -> Set[TileId],
    // この手番に撃破して進入した部隊（手番終了で空にする）。
    killEnter: Set[UnitId],
    // 直前のステップが手番終了で、その手番に撃破進入があった。
    endedAfterKill: bool,
  }

  // ===== 観測項目（TS の EngineState と1対1） =====
  var turn: int
  var activePlayer: PlayerId
  var phase: Phase
  var remainingSlots: int
  var status: GameStatus
  var winner: Winner
  var victoryReason: VictoryReason
  var units: UnitId -> TurnUnit
  var tiles: TileId -> F0Tile
  var treasury: PlayerId -> int
  var connectedTiles: PlayerId -> Set[TileId]
  var defeatedEnemyCount: PlayerId -> int
  var vpBreakdown: VpState

  // ===== 検査用の補助変数（規則の判定には使わない） =====
  var lastAction: F0Summary
  // 決着した瞬間の写し。決着前は空集合。
  var frozen: Set[F0Snapshot]
  var history: F0History

  // 盤面の定数（TLC は起動時に1回だけ評価する）。
  val ADJ: TileId -> Set[TileId] = adjacencyOf(BOARD.graph)
  val LANDS: Set[TileId] = BOARD.graph.tiles.filter(t => isPassable(BOARD.graph, t))

  pure val ZERO_BY_PLAYER: PlayerId -> int = PLAYERS.mapBy(p => 0)
  pure val EMPTY_BY_PLAYER: PlayerId -> Set[TileId] = PLAYERS.mapBy(p => Set())
  pure val EMPTY_HISTORY: F0History = { cut: EMPTY_BY_PLAYER, cutIncome: EMPTY_BY_PLAYER, killEnter: Set(), endedAfterKill: false }
  pure val BLANK_F0_UNITS: UnitId -> TurnUnit = UNIT_IDS.mapBy(id => {
    owner: playerOf(id), pos: OFF_BOARD, hp: 0, mp: 0, actedThisTurn: false, hasMovedThisTurn: false,
    visitedThisTurn: Set(), stationedAtTurnStart: OFF_BOARD,
  })

  def connOf(ts: TileId -> F0Tile, us: UnitId -> TurnUnit): PlayerId -> Set[TileId] =
    connectedOf(BOARD.graph, ADJ, BOARD.capitals, ts, us)

  // 要約の土台: 遷移前の写しを現在の状態から取る（操作の action の中で呼ぶ）。
  def summaryBase(kind: ActionKind): F0Summary = {
    kind: kind, player: activePlayer, unit: NO_UNIT, fromTile: OFF_BOARD, toTile: OFF_BOARD, dealt: 0, taken: 0, killed: false,
    roadBuilt: Set(), captured: Set(), firstArrival: Set(), stableConnected: Set(), stableEnclave: Set(), healed: Set(),
    preTurn: turn, preActivePlayer: activePlayer, preRemainingSlots: remainingSlots, preUnits: units, preTiles: tiles,
    preTreasury: treasury, preDefeated: defeatedEnemyCount,
  }

  // TRACK_SNAPSHOT = false のときの要約（種別と手番の勢力だけ）。
  pure def blankSummary(kind: ActionKind, player: PlayerId): F0Summary = {
    kind: kind, player: player, unit: NO_UNIT, fromTile: OFF_BOARD, toTile: OFF_BOARD, dealt: 0, taken: 0, killed: false,
    roadBuilt: Set(), captured: Set(), firstArrival: Set(), stableConnected: Set(), stableEnclave: Set(), healed: Set(),
    preTurn: 0, preActivePlayer: player, preRemainingSlots: 0, preUnits: BLANK_F0_UNITS, preTiles: Map(),
    preTreasury: ZERO_BY_PLAYER, preDefeated: ZERO_BY_PLAYER,
  }

  def rec(s: F0Summary): F0Summary = if (TRACK_SNAPSHOT) s else blankSummary(s.kind, s.player)

  pure def ownedIn(ts: TileId -> F0Tile, p: PlayerId, s: Set[TileId]): Set[TileId] = s.filter(t => ts.get(t).owner == Some(p))

  // 履歴の更新（TRACK_HISTORY = false なら固定値）。connectedTiles は遷移前の接続、conn・ts は遷移後。
  // 遮断（cut）として数えるのは手番中のステップ（ended = false）で接続から外れた自領だけ。手番中に自軍の補給を塞げるのは
  // 敵部隊の進入だけなので、これは「敵進入による遮断」になる（手番終了の領有変化による切断は数えない）。
  def historyAfter(
    ts: TileId -> F0Tile, conn: PlayerId -> Set[TileId], enclaveIncome: PlayerId -> Set[TileId], kills: Set[UnitId], ended: bool
  ): F0History =
    if (TRACK_HISTORY) {
      val newlyCut = if (ended) EMPTY_BY_PLAYER else PLAYERS.mapBy(p => connectedTiles.get(p).exclude(conn.get(p)))
      val cutNow = PLAYERS.mapBy(p => ownedIn(ts, p, history.cut.get(p).union(newlyCut.get(p))))
      {
        cut: cutNow,
        cutIncome: PLAYERS.mapBy(p => ownedIn(ts, p, history.cutIncome.get(p).union(enclaveIncome.get(p).intersect(cutNow.get(p))))),
        killEnter: if (ended) Set() else history.killEnter.union(kills),
        endedAfterKill: ended and history.killEnter != Set(),
      }
    } else EMPTY_HISTORY

  def snapshotOf(
    t: int, a: PlayerId, ph: Phase, slots: int, st: GameStatus, w: Winner, r: VictoryReason, us: UnitId -> TurnUnit,
    ts: TileId -> F0Tile, tr: PlayerId -> int, conn: PlayerId -> Set[TileId], df: PlayerId -> int, vp: VpState
  ): F0Snapshot = {
    turn: t, activePlayer: a, phase: ph, remainingSlots: slots, status: st, winner: w, victoryReason: r, units: us,
    tiles: ts, treasury: tr, connectedTiles: conn, defeatedEnemyCount: df, vpBreakdown: vp,
  }

  val currentSnapshot: F0Snapshot = snapshotOf(
    turn, activePlayer, phase, remainingSlots, status, winner, victoryReason, units, tiles, treasury, connectedTiles,
    defeatedEnemyCount, vpBreakdown,
  )

  action init = {
    val us = initialUnits(BOARD)
    val ts = initialF0Tiles(BOARD)
    nondet conn = Set(connOf(ts, us)).oneOf()
    val initSummary = {
      kind: NoAction, player: "A", unit: NO_UNIT, fromTile: OFF_BOARD, toTile: OFF_BOARD, dealt: 0, taken: 0, killed: false,
      roadBuilt: Set(), captured: Set(), firstArrival: Set(), stableConnected: Set(), stableEnclave: Set(), healed: Set(),
      preTurn: 1, preActivePlayer: "A", preRemainingSlots: SLOTS_PER_TURN, preUnits: us, preTiles: ts,
      preTreasury: ZERO_BY_PLAYER, preDefeated: ZERO_BY_PLAYER,
    }
    all {
      turn' = 1,
      activePlayer' = "A",
      phase' = PlayerTurn,
      remainingSlots' = SLOTS_PER_TURN,
      status' = Playing,
      winner' = NoWinner,
      victoryReason' = NoReason,
      units' = us,
      tiles' = ts,
      treasury' = ZERO_BY_PLAYER,
      connectedTiles' = conn,
      defeatedEnemyCount' = ZERO_BY_PLAYER,
      vpBreakdown' = NoVp,
      lastAction' = rec(initSummary),
      frozen' = Set(),
      history' = EMPTY_HISTORY,
    }
  }

  // 手番中の操作（移動・攻撃）の共通部分。領有・手番・ターン・資金は変えず、補給接続だけを再計算する。
  action commitInTurn(
    us: UnitId -> TurnUnit, ts: TileId -> F0Tile, conn: PlayerId -> Set[TileId], slots: int, df: PlayerId -> int,
    kills: Set[UnitId], s: F0Summary
  ): bool = all {
    turn' = turn,
    activePlayer' = activePlayer,
    phase' = phase,
    remainingSlots' = slots,
    status' = status,
    winner' = winner,
    victoryReason' = victoryReason,
    units' = us,
    tiles' = ts,
    treasury' = treasury,
    connectedTiles' = conn,
    defeatedEnemyCount' = df,
    vpBreakdown' = vpBreakdown,
    lastAction' = rec(s),
    frozen' = frozen,
    history' = historyAfter(ts, conn, EMPTY_BY_PLAYER, kills, false),
  }

  def canAct(id: UnitId): bool = and { status == Playing, phase == PlayerTurn, PLOTTABLE.contains(id) }

  pure def roadsBuilt(before: TileId -> F0Tile, after: TileId -> F0Tile): Set[TileId] =
    after.keys().filter(t => after.get(t).hasRoad and not(before.get(t).hasRoad))

  // 1歩の移動（F1）。到着マスの通行回数だけを +1 し、領有は変えない（V3-05）。補給接続は直後に再計算する（I-03）。
  // capture = true は負例専用（到着した陸マスをその場で領有してしまう、V3-05 違反）。
  action moveWith(id: UnitId, dst: TileId, capture: bool, ignoreBlockade: bool): bool = all {
    canAct(id),
    canStepMove(BOARD.graph, units, activePlayer, remainingSlots, id, dst),
    {
      nondet us = Set(units.set(id, movedUnit(units.get(id), dst))).oneOf()
      nondet entered = Set(enteredF0(tiles, dst, TRAFFIC_CAP)).oneOf()
      nondet ts = Set(if (capture) entered.set(dst, { ...entered.get(dst), owner: Some(activePlayer) }) else entered).oneOf()
      // 負例専用: 敵部隊の遮断を無視した補給接続（C-01 違反）。部隊を誰もいない位置に置いて計算する。
      nondet conn = Set(if (ignoreBlockade) connOf(ts, BLANK_F0_UNITS) else connOf(ts, us)).oneOf()
      commitInTurn(us, ts, conn, slotsAfter(units, remainingSlots, id), defeatedEnemyCount, Set(), {
        ...summaryBase(StepMoveAction), unit: id, fromTile: units.get(id).pos, toTile: dst, roadBuilt: roadsBuilt(tiles, ts),
      })
    },
  }

  action stepMoveWith(id: UnitId, dst: TileId): bool = moveWith(id, dst, false, false)

  action StepMove = {
    nondet id = PLOTTABLE.oneOf()
    nondet dst = BOARD.graph.tiles.oneOf()
    stepMoveWith(id, dst)
  }

  // 近接攻撃（F1 #2）: 攻撃側が先制 ATK。防御側が生き残れば反撃 ATK。撃破したときだけ攻撃側が進入する。
  // 撃破数は倒した側に数える（先制撃破は攻撃側、反撃撃破は防御側、M3-03）。
  action meleeAttackWith(id: UnitId, target: TileId): bool = all {
    canAct(id),
    canMeleeAttack(BOARD.graph, units, activePlayer, remainingSlots, id, target),
    {
      nondet a = Set(units.get(id)).oneOf()
      nondet defHp = Set(UNIT_IDS.fold(0, (acc, d) => if (isEnemyAt(units, a.owner, d, target)) units.get(d).hp else acc)).oneOf()
      nondet killed = Set(defHp <= ATK).oneOf()
      nondet attackerDies = Set(not(killed) and a.hp <= ATK).oneOf()
      nondet us = Set(UNIT_IDS.mapBy(d =>
        if (d == id) {
          if (killed) {
            ...a, pos: target, mp: 0, actedThisTurn: true, hasMovedThisTurn: true, visitedThisTurn: a.visitedThisTurn.union(Set(target)),
          }
          else if (attackerDies) removed(a)
          else { ...a, hp: a.hp - ATK, mp: 0, actedThisTurn: true }
        }
        else if (isEnemyAt(units, a.owner, d, target)) {
          if (killed) removed(units.get(d)) else { ...units.get(d), hp: defHp - ATK }
        }
        else units.get(d))).oneOf()
      nondet ts = Set(if (killed) enteredF0(tiles, target, TRAFFIC_CAP) else tiles).oneOf()
      nondet conn = Set(connOf(ts, us)).oneOf()
      val df =
        if (killed) defeatedEnemyCount.set(a.owner, defeatedEnemyCount.get(a.owner) + 1)
        else if (attackerDies) defeatedEnemyCount.set(opponent(a.owner), defeatedEnemyCount.get(opponent(a.owner)) + 1)
        else defeatedEnemyCount
      commitInTurn(us, ts, conn, slotsAfter(units, remainingSlots, id), df, if (killed) Set(id) else Set(), {
        ...summaryBase(MeleeAttackAction), unit: id, fromTile: a.pos, toTile: target, dealt: ATK,
        taken: if (killed) 0 else ATK, killed: killed, roadBuilt: roadsBuilt(tiles, ts),
      })
    },
  }

  action MeleeAttack = {
    nondet id = PLOTTABLE.oneOf()
    nondet target = BOARD.graph.tiles.oneOf()
    meleeAttackWith(id, target)
  }

  // 手番終了（M3-05 の①〜⑧）。ignoreHarvest は負例（二重収穫）専用、stallAtLimit は負例（10T で終わらない）専用。
  action endWith(ignoreHarvest: bool, stallAtLimit: bool): bool = {
    val p = activePlayer
    val q = opponent(p)
    // ① 領有確定＋先着ボーナス（手番の勢力の生存部隊が滞在する陸マス。新規領有かつ未収穫なら +1・収穫済み）
    nondet stationed = Set(LANDS.filter(t => UNIT_IDS.exists(id => units.get(id).owner == p and isAt(units.get(id), t)))).oneOf()
    nondet capturedTiles = Set(stationed.filter(t => tiles.get(t).owner != Some(p))).oneOf()
    nondet firstTiles = Set(capturedTiles.filter(t => ignoreHarvest or not(tiles.get(t).harvestedThisTurn))).oneOf()
    nondet ts1 = Set(tiles.keys().mapBy(t =>
      if (capturedTiles.contains(t))
        { ...tiles.get(t), owner: Some(p), harvestedThisTurn: tiles.get(t).harvestedThisTurn or firstTiles.contains(t) }
      else tiles.get(t))).oneOf()
    // ② 両勢力の補給接続の再計算（手番終了では部隊は動かないので、これが最終状態の接続になる）
    nondet conn = Set(connOf(ts1, units)).oneOf()
    // ③ 首都陥落
    nondet capWin = Set(capitalOutcome(BOARD, ts1)).oneOf()
    val capFell = capWin != NoWinner
    // ④ 安定生産（③で決着したら行わない）
    nondet stableTiles = Set(
      if (capFell) Set()
      else LANDS.filter(t => ts1.get(t).owner == Some(p) and (ignoreHarvest or not(ts1.get(t).harvestedThisTurn)))).oneOf()
    nondet stableConn = Set(stableTiles.intersect(conn.get(p))).oneOf()
    nondet stableEnc = Set(stableTiles.exclude(stableConn)).oneOf()
    nondet tr = Set(treasury.set(p, treasury.get(p) + FIRST_ARRIVAL_INCOME * firstTiles.size()
      + CONNECTED_INCOME * stableConn.size() + ENCLAVE_INCOME * stableEnc.size())).oneOf()
    nondet ts2 = Set(ts1.keys().mapBy(t => if (stableTiles.contains(t)) { ...ts1.get(t), harvestedThisTurn: true } else ts1.get(t))).oneOf()
    // ⑤ 自動回復（③で決着したら行わない）
    nondet healed = Set(
      if (capFell) Set()
      else UNIT_IDS.filter(id => and {
        units.get(id).owner == p, isAlive(units.get(id)), units.get(id).hp < INITIAL_HP, conn.get(p).contains(units.get(id).pos),
      })).oneOf()
    nondet us5 = Set(UNIT_IDS.mapBy(id =>
      if (healed.contains(id)) {
        val h = units.get(id).hp + HEAL_AMOUNT
        { ...units.get(id), hp: if (h > INITIAL_HP) INITIAL_HP else h }
      }
      else units.get(id))).oneOf()
    // ⑥ 経済勝利（両勢力、同時達成は Draw）
    val ecoA = conn.get("A").size() >= ECONOMIC_TILES and tr.get("A") >= ECONOMIC_TREASURY
    val ecoB = conn.get("B").size() >= ECONOMIC_TILES and tr.get("B") >= ECONOMIC_TREASURY
    nondet ecoWin = Set(if (capFell) NoWinner else if (ecoA and ecoB) Draw else if (ecoA) WinnerA else if (ecoB) WinnerB else NoWinner).oneOf()
    // ⑦ 10T の正式 VP 決着
    val atLimit = p == "B" and turn >= MAX_TURNS
    val vpDecided = not(capFell) and ecoWin == NoWinner and atLimit and not(stallAtLimit)
    val isOver = capFell or ecoWin != NoWinner or vpDecided
    val stalled = not(isOver) and atLimit and stallAtLimit
    nondet vp = Set(if (isOver) PLAYERS.mapBy(r => vpRecordOf(LANDS, ts2, conn, tr, defeatedEnemyCount, r))
      else PLAYERS.mapBy(r => { connectedTiles: 0, enclaveTiles: 0, treasury: 0, defeatedEnemies: 0, total: 0 })).oneOf()
    nondet w = Set(
      if (capFell) capWin else if (ecoWin != NoWinner) ecoWin else if (vpDecided) vpWinnerOf(vp, conn, tr) else NoWinner).oneOf()
    val reason =
      if (w == Draw) DrawResult else if (capFell) CapitalFall else if (ecoWin != NoWinner) EconomicVictory
      else if (vpDecided) VpVictory else NoReason
    // ⑧ 手番交代（B の手番の後は turn + 1 と収穫済みの解除）
    val newTurn = not(isOver) and p == "B"
    nondet finalTiles = Set(if (newTurn) ts2.keys().mapBy(t => { ...ts2.get(t), harvestedThisTurn: false }) else ts2).oneOf()
    nondet finalUnits = Set(
      if (isOver) UNIT_IDS.mapBy(id => restUnit(us5.get(id)))
      else UNIT_IDS.mapBy(id => if (us5.get(id).owner == q) startUnit(us5.get(id)) else restUnit(us5.get(id)))).oneOf()
    val finalTurn = if (newTurn) turn + 1 else turn
    val finalActive = if (isOver) p else q
    val finalPhase = if (isOver) GameOver else PlayerTurn
    val finalSlots = if (isOver) 0 else SLOTS_PER_TURN
    val finalStatus = if (isOver) Finished else Playing
    val finalVp = if (isOver) VpOf(vp) else NoVp
    all {
      status == Playing,
      phase == PlayerTurn,
      if (stalled) all {
        // 負例: 10T の B 手番末で終了も手番交代もしない（停留）。状態を何も変えない。
        turn' = turn, activePlayer' = activePlayer, phase' = phase, remainingSlots' = remainingSlots, status' = status,
        winner' = winner, victoryReason' = victoryReason, units' = units, tiles' = tiles, treasury' = treasury,
        connectedTiles' = connectedTiles, defeatedEnemyCount' = defeatedEnemyCount, vpBreakdown' = vpBreakdown,
        lastAction' = lastAction, frozen' = frozen, history' = history,
      } else all {
        turn' = finalTurn,
        activePlayer' = finalActive,
        phase' = finalPhase,
        remainingSlots' = finalSlots,
        status' = finalStatus,
        winner' = w,
        victoryReason' = reason,
        units' = finalUnits,
        tiles' = finalTiles,
        treasury' = tr,
        connectedTiles' = conn,
        defeatedEnemyCount' = defeatedEnemyCount,
        vpBreakdown' = finalVp,
        lastAction' = rec({
          ...summaryBase(EndPlayerTurnAction), captured: capturedTiles, firstArrival: firstTiles,
          stableConnected: stableConn, stableEnclave: stableEnc, healed: healed,
        }),
        frozen' =
          if (isOver) Set(snapshotOf(finalTurn, finalActive, finalPhase, finalSlots, finalStatus, w, reason, finalUnits,
            finalTiles, tr, conn, defeatedEnemyCount, finalVp))
          else frozen,
        history' = historyAfter(finalTiles, conn, EMPTY_BY_PLAYER.set(p, stableEnc), Set(), true),
      },
    }
  }

  action EndPlayerTurn = endWith(false, false)

  // 決着後は観測項目を何も変えない（P-11）。変えるのは検査用の要約だけ。thaw は負例専用（資金を書き換えてしまう）。
  action stayWith(thaw: bool): bool = all {
    status == Finished,
    turn' = turn,
    activePlayer' = activePlayer,
    phase' = phase,
    remainingSlots' = remainingSlots,
    status' = status,
    winner' = winner,
    victoryReason' = victoryReason,
    units' = units,
    tiles' = tiles,
    treasury' = if (thaw) PLAYERS.mapBy(p => treasury.get(p) + 1) else treasury,
    connectedTiles' = connectedTiles,
    defeatedEnemyCount' = defeatedEnemyCount,
    vpBreakdown' = vpBreakdown,
    lastAction' = rec(summaryBase(StayFinishedAction)),
    frozen' = frozen,
    history' = historyAfter(tiles, connectedTiles, EMPTY_BY_PLAYER, Set(), false),
  }

  action stayFinished = stayWith(false)

  action step = any { StepMove, MeleeAttack, EndPlayerTurn, stayFinished }

  // ===== 負例専用の壊れた遷移（検査が空虚でないことを TLC で確かめる） =====

  // 即時領有: 移動した時点で到着マスを領有してしまう（V3-05 違反）→ P-03。
  action StepMoveCapturing = {
    nondet id = PLOTTABLE.oneOf()
    nondet dst = BOARD.graph.tiles.oneOf()
    moveWith(id, dst, true, false)
  }
  action stepCaptureOnMove = any { StepMoveCapturing, MeleeAttack, EndPlayerTurn, stayFinished }

  // 同ターン再収穫: 収穫済みを無視して先着と安定生産を重ねてしまう（M3-02 違反）→ P-06 / P-07。
  action stepDoubleHarvest = any { StepMove, MeleeAttack, endWith(true, false), stayFinished }

  // 決着後状態変更: 決着後に資金を書き換えてしまう → P-11。
  action stepThawFinished = any { StepMove, MeleeAttack, EndPlayerTurn, stayWith(true) }

  // 敵遮断の無視: 移動後の補給接続で敵部隊の遮断を無視してしまう（C-01 違反）→ P-05。
  action StepMoveIgnoringBlockade = {
    nondet id = PLOTTABLE.oneOf()
    nondet dst = BOARD.graph.tiles.oneOf()
    moveWith(id, dst, false, true)
  }
  action stepIgnoreBlockade = any { StepMoveIgnoringBlockade, MeleeAttack, EndPlayerTurn, stayFinished }

  // 10T 停留: 10T の B 手番末で終了しない（D-12 違反）→ 時相 P-12。
  action stepStallAtLimit = any { StepMove, MeleeAttack, endWith(false, true), stayFinished }

  // ===== 不変条件 =====
  // 手番中のステップの判定は、要約の写し（pre*）と現在の状態の比較で行う。
  // 写しを残さない設定（TRACK_SNAPSHOT = false）では写しを使う部分を検査せず、時相性質 propF0Transitions に任せる。

  val la = lastAction
  val inTurnStep = TRACK_SNAPSHOT and (la.kind == StepMoveAction or la.kind == MeleeAttackAction)
  val afterEnd = TRACK_SNAPSHOT and la.kind == EndPlayerTurnAction
  val afterStay = TRACK_SNAPSHOT and la.kind == StayFinishedAction
  def preUnit(id: UnitId): TurnUnit = la.preUnits.get(id)

  def capitalFallen(ts: TileId -> F0Tile): bool = capitalOutcome(BOARD, ts) != NoWinner
  def meetsEconomic(p: PlayerId): bool = connectedTiles.get(p).size() >= ECONOMIC_TILES and treasury.get(p) >= ECONOMIC_TREASURY

  // P-01: 1マスに生存部隊は高々1体。
  val invF0_P01_NoStacking = UNIT_IDS.forall(a => UNIT_IDS.forall(b =>
    (a != b and isAlive(units.get(a)) and isAlive(units.get(b))) implies units.get(a).pos != units.get(b).pos))

  // P-02: 行動枠・移動力の範囲と、手番外・消滅後の一時状態の最小化（F1 の P-02）。
  val invF0_P02_SlotsAndMp = and {
    0 <= remainingSlots,
    remainingSlots <= SLOTS_PER_TURN,
    UNIT_IDS.forall(id => 0 <= units.get(id).mp and units.get(id).mp <= MOVE_LIMIT),
    UNIT_IDS.filter(id => units.get(id).owner == activePlayer and units.get(id).actedThisTurn).size() <= SLOTS_PER_TURN - remainingSlots,
    UNIT_IDS.forall(id => {
      val u = units.get(id)
      and {
        (status == Finished or u.owner != activePlayer or not(isAlive(u))) implies and {
          u.mp == 0, not(u.actedThisTurn), not(u.hasMovedThisTurn), u.visitedThisTurn == Set(),
        },
        u.hasMovedThisTurn implies u.actedThisTurn,
        (status == Playing and u.owner == activePlayer and isAlive(u)) implies and {
          u.actedThisTurn iff u.mp < MOVE_LIMIT,
          u.visitedThisTurn.contains(u.pos),
          u.visitedThisTurn.contains(u.stationedAtTurnStart),
          u.hasMovedThisTurn iff u.pos != u.stationedAtTurnStart,
          u.visitedThisTurn.size() + u.mp <= 1 + MOVE_LIMIT,
        },
      }
    }),
    // 手番中のステップで、位置が変わった生存部隊は遷移前に訪問していないマスにいる（V3-Q3 往復禁止）。
    inTurnStep implies UNIT_IDS.forall(id =>
      (isAlive(units.get(id)) and units.get(id).pos != preUnit(id).pos) implies not(preUnit(id).visitedThisTurn.contains(units.get(id).pos))),
  }

  // P-03: 手番中のステップでは領有が変わらない。手番終了では、手番の勢力の生存部隊が滞在していた陸マスだけが
  // 手番の勢力の領有になり、そのマスはすべて手番の勢力の領有になる（V3-05）。移動していない生存部隊は自領にいる。
  val invF0_P03_OwnerOnlyAtTurnEnd = and {
    status == Playing implies UNIT_IDS.forall(id => {
      val u = units.get(id)
      (isAlive(u) and not(u.hasMovedThisTurn)) implies tiles.get(u.pos).owner == Some(u.owner)
    }),
    inTurnStep implies tiles.keys().forall(t => tiles.get(t).owner == la.preTiles.get(t).owner),
    afterEnd implies and {
      tiles.keys().forall(t => tiles.get(t).owner != la.preTiles.get(t).owner implies and {
        tiles.get(t).owner == Some(la.preActivePlayer),
        UNIT_IDS.exists(id => preUnit(id).owner == la.preActivePlayer and isAt(preUnit(id), t)),
      }),
      UNIT_IDS.forall(id => (preUnit(id).owner == la.preActivePlayer and isAlive(preUnit(id))) implies
        tiles.get(preUnit(id).pos).owner == Some(la.preActivePlayer)),
      la.captured == tiles.keys().filter(t => tiles.get(t).owner != la.preTiles.get(t).owner),
    },
    afterStay implies tiles == la.preTiles,
  }

  // P-04: 道路は通行回数が閾値に達したマスとちょうど一致する。1ステップの通行回数の増分は、そのマスへ実際に位置を
  // 変えて入った生存部隊の数（移動 +1、撃破進入 +1、不発の攻撃先 +0、手番終了・決着後 0）。道路は消えない。
  val invF0_P04_RoadConsistency = and {
    tiles.keys().forall(t => and {
      tiles.get(t).traffic >= 0,
      tiles.get(t).hasRoad == (tiles.get(t).traffic >= ROAD_THRESHOLD),
    }),
    (TRACK_SNAPSHOT and la.kind != NoAction) implies and {
      tiles.keys().forall(t =>
        tiles.get(t).traffic - la.preTiles.get(t).traffic == UNIT_IDS.filter(id => isAt(units.get(id), t) and preUnit(id).pos != t).size()),
      tiles.keys().forall(t => la.preTiles.get(t).hasRoad implies tiles.get(t).hasRoad),
      la.roadBuilt == tiles.keys().filter(t => tiles.get(t).hasRoad and not(la.preTiles.get(t).hasRoad)),
    },
  }

  // C-01 の通過可能条件を、規則の supplyPassable とは別に書き直したもの（P-05 の独立な基準）。
  def p05Pass(p: PlayerId, t: TileId): bool = and {
    UNIT_IDS.forall(id => isAt(units.get(id), t) implies units.get(id).owner == p),
    or { tiles.get(t).owner == Some(p), and { tiles.get(t).owner == None, tiles.get(t).hasRoad } },
  }

  // P-05: 補給接続は、BFS と独立な推移閉包（Warshall 法）で首都から届く自領とちょうど一致する（非漏れ・連結）。
  val invF0_P05_SupplyClosure = PLAYERS.forall(p =>
    connectedTiles.get(p) == ownedIn(tiles, p, closureByWarshall(BOARD.graph.tiles, ADJ, BOARD.graph.tiles.filter(t => p05Pass(p, t)), BOARD.capitals.get(p))))

  pure def stableOf(s: F0Summary): Set[TileId] = s.stableConnected.union(s.stableEnclave)

  // P-06: 先着ボーナスは同じターンに同じマスへ高々1回（M3-02）。A の手番中は収穫済みのマスがない（B の手番終了で解除）。
  // 収穫済みは領有された陸だけ。手番終了の先着は「新規領有かつ未収穫」、安定生産は「未収穫」のマスだけで、両者は重ならない。
  val invF0_P06_FirstArrivalOnce = and {
    (status == Playing and activePlayer == "A") implies tiles.keys().forall(t => not(tiles.get(t).harvestedThisTurn)),
    tiles.keys().forall(t => tiles.get(t).harvestedThisTurn implies and { LANDS.contains(t), tiles.get(t).owner != None }),
    inTurnStep implies tiles.keys().forall(t => tiles.get(t).harvestedThisTurn == la.preTiles.get(t).harvestedThisTurn),
    afterEnd implies and {
      la.firstArrival.subseteq(la.captured),
      la.firstArrival.forall(t => LANDS.contains(t) and not(la.preTiles.get(t).harvestedThisTurn)),
      la.captured.exclude(la.firstArrival).forall(t => la.preTiles.get(t).harvestedThisTurn),
      stableOf(la).forall(t => not(la.preTiles.get(t).harvestedThisTurn)),
      la.firstArrival.intersect(stableOf(la)) == Set(),
      // 同じターンの中（A の手番終了、または決着した B の手番終了）では、収穫済みは解除されず、この精算で収入を得たマス
      // （先着・接続の安定生産・飛び地の安定生産）はすべて収穫済みになり、それ以外のマスは変わらない（M3-A01-S02）。
      turn == la.preTurn implies tiles.keys().forall(t =>
        tiles.get(t).harvestedThisTurn == (la.preTiles.get(t).harvestedThisTurn or la.firstArrival.contains(t) or stableOf(la).contains(t))),
      // ターンが進む手番終了（未決着の B の手番終了）では、全マスの収穫済みが解除される。
      turn != la.preTurn implies tiles.keys().forall(t => not(tiles.get(t).harvestedThisTurn)),
    },
  }

  // P-07: 資金の増分は精算の台帳（マスごとの先着・安定生産の額の合計）とちょうど一致する（資金は件数×単価で、台帳はマスごとに
  // 別々に計算する）。安定生産は「接続 +2 / 飛び地 +1」の区分が補給接続と一致し、未収穫の自国陸マスを漏れなく精算する。
  val invF0_P07_LedgerMatchesTreasury = and {
    PLAYERS.forall(p => treasury.get(p) >= 0),
    (inTurnStep or afterStay) implies treasury == la.preTreasury,
    afterEnd implies {
      val p = la.preActivePlayer
      and {
        treasury.get(p) == la.preTreasury.get(p) + sumOver(BOARD.graph.tiles, t =>
          (if (la.firstArrival.contains(t)) FIRST_ARRIVAL_INCOME else 0)
            + (if (la.stableConnected.contains(t)) CONNECTED_INCOME else if (la.stableEnclave.contains(t)) ENCLAVE_INCOME else 0)),
        treasury.get(opponent(p)) == la.preTreasury.get(opponent(p)),
        la.stableConnected.subseteq(connectedTiles.get(p)),
        la.stableEnclave.intersect(connectedTiles.get(p)) == Set(),
        stableOf(la) == (
          if (capitalFallen(tiles)) Set()
          else LANDS.filter(t => and {
            tiles.get(t).owner == Some(p), not(la.preTiles.get(t).harvestedThisTurn), not(la.firstArrival.contains(t)),
          })),
      }
    },
  }

  // P-08（M3-03）: 自動回復は、首都陥落で決着しなかった手番終了で、手番の勢力の生存部隊のうち接続自国領にいる負傷部隊だけに
  // +1（上限は初期 HP）。飛び地・相手の部隊は回復しない。手番中のステップで HP は増えない。
  val invF0_P08_AutoHeal = and {
    UNIT_IDS.forall(id => and {
      0 <= units.get(id).hp, units.get(id).hp <= INITIAL_HP,
      isAlive(units.get(id)) iff units.get(id).pos != OFF_BOARD,
      isAlive(units.get(id)) implies isPassable(BOARD.graph, units.get(id).pos),
      not(isAlive(units.get(id))) implies units.get(id).stationedAtTurnStart == OFF_BOARD,
      units.get(id).owner == playerOf(id),
    }),
    inTurnStep implies UNIT_IDS.forall(id => units.get(id).hp <= preUnit(id).hp),
    afterEnd implies {
      val p = la.preActivePlayer
      and {
        la.healed == (
          if (capitalFallen(tiles)) Set()
          else UNIT_IDS.filter(id => and {
            preUnit(id).owner == p, isAlive(preUnit(id)), preUnit(id).hp < INITIAL_HP, connectedTiles.get(p).contains(preUnit(id).pos),
          })),
        UNIT_IDS.forall(id => units.get(id).hp == (
          if (la.healed.contains(id)) { if (preUnit(id).hp + HEAL_AMOUNT > INITIAL_HP) INITIAL_HP else preUnit(id).hp + HEAL_AMOUNT }
          else preUnit(id).hp)),
      }
    },
  }

  def vpNow: PlayerId -> VpRecord = PLAYERS.mapBy(r => vpRecordOf(LANDS, tiles, connectedTiles, treasury, defeatedEnemyCount, r))

  // P-09（M3-03・M3-05・D-06・D-12）: 決着の理由と勝者・VP 内訳・撃破数の整合。
  //   撃破数は倒された相手の部隊の数と一致する（先制撃破・反撃撃破のどちらも倒した側に数える）。
  //   首都陥落・経済勝利・10T VP のどれで決まったかが状態と一致し、引き分けは理由 DrawResult。VP 内訳は決着時だけ持つ。
  val invF0_P09_VictoryAndVp = {
    val capW = capitalOutcome(BOARD, tiles)
    val ecoA = meetsEconomic("A")
    val ecoB = meetsEconomic("B")
    val ecoW = if (ecoA and ecoB) Draw else if (ecoA) WinnerA else if (ecoB) WinnerB else NoWinner
    and {
      PLAYERS.forall(p => defeatedEnemyCount.get(p) == UNIT_IDS.filter(id => playerOf(id) != p and not(isAlive(units.get(id)))).size()),
      (status == Playing) iff (vpBreakdown == NoVp),
      status == Finished implies vpBreakdown == VpOf(vpNow),
      (winner == Draw) iff (victoryReason == DrawResult),
      status == Playing implies capW == NoWinner,
      (afterEnd and status == Playing) implies ecoW == NoWinner,
      status == Finished implies and {
        capW != NoWinner implies winner == capW,
        victoryReason == CapitalFall implies capW == winner,
        victoryReason == EconomicVictory implies and { capW == NoWinner, ecoW == winner },
        victoryReason == VpVictory implies and {
          capW == NoWinner, ecoW == NoWinner, turn == MAX_TURNS, activePlayer == "B", vpWinnerOf(vpNow, connectedTiles, treasury) == winner,
        },
        victoryReason == DrawResult implies or {
          capW == Draw,
          and { capW == NoWinner, ecoW == Draw },
          and { capW == NoWinner, ecoW == NoWinner, turn == MAX_TURNS, activePlayer == "B", vpWinnerOf(vpNow, connectedTiles, treasury) == Draw },
        },
      },
    }
  }

  // P-10: 海は非占有・中立・通行0・道路なし・未収穫。
  val invF0_P10_SeaUnowned = BOARD.graph.tiles.forall(t =>
    not(LANDS.contains(t)) implies and {
      tiles.get(t).owner == None,
      tiles.get(t).traffic == 0,
      not(tiles.get(t).hasRoad),
      not(tiles.get(t).harvestedThisTurn),
      UNIT_IDS.forall(id => not(isAt(units.get(id), t))),
    })

  // P-11: 決着後は GameOver・残り枠0で、決着時の写しと観測13項目がすべて一致する。
  val invF0_P11_FinishedFrozen = and {
    if (status == Finished) and { frozen == Set(currentSnapshot), phase == GameOver, remainingSlots == 0 }
    else and { frozen == Set(), phase == PlayerTurn },
    afterStay implies and {
      units == la.preUnits, tiles == la.preTiles, treasury == la.preTreasury, defeatedEnemyCount == la.preDefeated,
      turn == la.preTurn, activePlayer == la.preActivePlayer, remainingSlots == la.preRemainingSlots,
    },
  }

  // P-12: ターンは 1..MAX_TURNS。進行中と決着の整合。F0 に時間切れ（TimeUp）はない（10T は正式 VP 決着）。
  val invF0_P12_TurnBounded = and {
    1 <= turn,
    turn <= MAX_TURNS,
    (status == Playing) iff (winner == NoWinner),
    (status == Playing) iff (victoryReason == NoReason),
    winner != TimeUp,
  }

  val allInvariants = and {
    invF0_P01_NoStacking, invF0_P02_SlotsAndMp, invF0_P03_OwnerOnlyAtTurnEnd, invF0_P04_RoadConsistency,
    invF0_P05_SupplyClosure, invF0_P06_FirstArrivalOnce, invF0_P07_LedgerMatchesTreasury, invF0_P08_AutoHeal,
    invF0_P09_VictoryAndVp, invF0_P10_SeaUnowned, invF0_P11_FinishedFrozen, invF0_P12_TurnBounded,
  }

  // ===== 時相性質（TLC。要約 lastAction を使わず、遷移前後の観測項目だけで判定する） =====

  val vars = (
    turn, activePlayer, phase, remainingSlots, status, winner, victoryReason, units, tiles, treasury, connectedTiles,
    defeatedEnemyCount, vpBreakdown, lastAction, frozen, history,
  )

  val posMap: UnitId -> TileId = UNIT_IDS.mapBy(id => if (isAlive(units.get(id))) units.get(id).pos else OFF_BOARD)
  val ownerMap: TileId -> Owner = tiles.keys().mapBy(t => tiles.get(t).owner)
  val harvestMap: TileId -> bool = tiles.keys().mapBy(t => tiles.get(t).harvestedThisTurn)
  val hpMap: UnitId -> int = UNIT_IDS.mapBy(id => units.get(id).hp)
  // 手番の勢力の生存部隊がいる陸マスを手番の勢力の領有にした写像（endWith とは別に書く）。
  val ownersAfterEnd: TileId -> Owner = ownerMap.keys().mapBy(t =>
    if (LANDS.contains(t) and UNIT_IDS.exists(id => units.get(id).owner == activePlayer and posMap.get(id) == t)) Some(activePlayer)
    else ownerMap.get(t))

  // 手番終了の精算を、要約 lastAction の写しを使わず、生の前状態（tiles・units・treasury）だけから endWith とは別に計算する
  // （M3-A01-S02。写しなしの 10T 縮約でも有効）。安定生産の接続／飛び地の区分だけは次状態の補給接続を使う。
  //   先着: 手番の勢力の生存部隊がいる陸マスのうち、前状態で手番の勢力の領有ではなく、かつ未収穫のマス
  //   首都陥落: 手番終了後の領有で、どちらかの首都が相手の領有になる（このとき安定生産はない）
  //   安定生産: 手番終了後に手番の勢力の領有で、前状態で未収穫、かつ先着でない陸マス（接続 +2・飛び地 +1）
  val endFirst: Set[TileId] = LANDS.filter(t => and {
    UNIT_IDS.exists(id => units.get(id).owner == activePlayer and posMap.get(id) == t),
    tiles.get(t).owner != Some(activePlayer),
    not(tiles.get(t).harvestedThisTurn),
  })
  val endCapitalFalls: bool = PLAYERS.exists(r => ownersAfterEnd.get(BOARD.capitals.get(r)) == Some(opponent(r)))
  val endStable: Set[TileId] =
    if (endCapitalFalls) Set()
    else LANDS.filter(t => and { ownersAfterEnd.get(t) == Some(activePlayer), not(tiles.get(t).harvestedThisTurn), not(endFirst.contains(t)) })
  def endIncome(connAfter: Set[TileId]): int =
    FIRST_ARRIVAL_INCOME * endFirst.size() + sumOver(endStable, t => if (connAfter.contains(t)) CONNECTED_INCOME else ENCLAVE_INCOME)
  val harvestAfterEnd: TileId -> bool = harvestMap.keys().mapBy(t => harvestMap.get(t) or endFirst.contains(t) or endStable.contains(t))
  val noHarvest: TileId -> bool = harvestMap.keys().mapBy(t => false)

  pure def noIncrease(before: UnitId -> int, after: UnitId -> int): bool = before.keys().forall(id => after.get(id) <= before.get(id))
  pure def nonDecreasing(before: PlayerId -> int, after: PlayerId -> int): bool = before.keys().forall(p => after.get(p) >= before.get(p))
  pure def keepsHarvest(before: TileId -> bool, after: TileId -> bool): bool = before.keys().forall(t => before.get(t) implies after.get(t))

  //   1. 同じ手番の中のステップでは、領有・収穫済み・資金が変わらず、HP は増えない。
  //   2. 手番の切り替わり・決着では、手番の勢力の生存部隊がいた陸マスだけが手番の勢力の領有になり、資金は減らない。
  //      資金の増分は、生の前状態から計算した精算（endFirst・endStable、接続 +2 / 飛び地 +1）の合計と厳密に一致し、相手の資金は変わらない。
  //      同じターンの中の手番終了（A の手番終了・決着した B の手番終了）では、既存の収穫済みが残り、精算で収入を得たマスが
  //      収穫済みになり、それ以外は変わらない。ターンが進む手番終了（未決着の B の手番終了）では、全マスの収穫済みが解除される。
  //   3. 10T（MAX_TURNS）の B 手番は、手番交代せず決着して終わる。
  //   4. 決着後は観測13項目を何も変えない（P-11）。
  temporal propF0Transitions = always(and {
    (status == Playing and next(status) == Playing and next(turn) == turn and next(activePlayer) == activePlayer)
      implies and {
        next(ownerMap) == ownerMap, next(harvestMap) == harvestMap, next(treasury) == treasury, noIncrease(hpMap, next(hpMap)),
      },
    (status == Playing and not(and { next(status) == Playing, next(turn) == turn, next(activePlayer) == activePlayer }))
      implies and {
        next(ownerMap) == ownersAfterEnd,
        nonDecreasing(treasury, next(treasury)),
        next(treasury) == treasury.set(activePlayer, treasury.get(activePlayer) + endIncome(next(connectedTiles).get(activePlayer))),
        next(turn) == turn implies keepsHarvest(harvestMap, next(harvestMap)),
        next(harvestMap) == (if (next(turn) == turn) harvestAfterEnd else noHarvest),
      },
    (status == Playing and activePlayer == "B" and turn >= MAX_TURNS) implies next(activePlayer) == "B",
    status == Finished implies and {
      next(turn) == turn, next(activePlayer) == activePlayer, next(phase) == phase, next(remainingSlots) == remainingSlots,
      next(status) == status, next(winner) == winner, next(victoryReason) == victoryReason, next(units) == units,
      next(tiles) == tiles, next(treasury) == treasury, next(connectedTiles) == connectedTiles,
      next(defeatedEnemyCount) == defeatedEnemyCount, next(vpBreakdown) == vpBreakdown,
    },
  }.orKeep(vars))

  // P-12: 公平性（weakFair）のもとで、必ず決着する。
  temporal propF0_P12_EventuallyFinished = step.weakFair(vars).implies(eventually(status == Finished))
  // 負例専用: 停留する step でも同じ性質を主張する（TLC が違反を見つけることが期待結果）。
  temporal propF0_P12_EventuallyFinishedStall = stepStallAtLimit.weakFair(vars).implies(eventually(status == Finished))
}

// 主設定: 2×4ヘクス・2ターン・4部隊すべて操作・遷移前の写しあり・頭打ちなし。経済勝利は 接続4マス・資金6。
// 首都陥落・道路接続・先着/安定生産・遮断と飛び地生産・奪還・回復・経済勝利・2T の VP 決着のすべてに届く。
// MAX_TURNS = 3 は TLC で3分経っても深さ16・待ち行列151万で増え続けたため、10分以内に収まる 2 にした（M3-T03 実測）。
// 遮断→飛び地の安定 +1→奪還→接続の安定 +2（3ターン目に届く）は、Witness W0-03（MAX_TURNS = 3）で確かめる。
module f0_mvp_main {
  import f1_turn_types.* from "./f1_turn_types"
  import f1_turn_rules.* from "./f1_turn_movement"
  import f0_mvp_rules.*
  import f0_mvp_machine(
    BOARD = BOARD_2X4_HEX, MAX_TURNS = 2, PLOTTABLE = UNIT_IDS, TRACK_SNAPSHOT = true, TRACK_HISTORY = false,
    TRAFFIC_CAP = NO_TRAFFIC_CAP, ECONOMIC_TILES = 4, ECONOMIC_TREASURY = 6,
  ).*

  def ownerOf(t: TileId): Owner = tiles.get(t).owner
  def hpOf(id: UnitId): int = units.get(id).hp
  def posOf(id: UnitId): TileId = units.get(id).pos

  // 盤面の隣接表が odd-r の6近傍と一致し、BFS と独立な閉包が同じ集合を返す。
  run boardAndClosureTest = all {
    assert(BOARD_2X4_HEX.graph.tiles.forall(t => ADJ.get(t) == oddRNeighbors(BOARD_2X4_HEX, t))),
    assert(bfsBy(ADJ, 8, 3, Set(2, 3, 5)) == Set(2, 3, 5)),
    assert(closureByWarshall(0.to(7), ADJ, Set(2, 3, 5), 3) == Set(2, 3, 5)),
    // 1・5 は首都3と隣接しない（孤立部分は届かない）。
    assert(bfsBy(ADJ, 8, 3, Set(1, 3, 5)) == Set(3)),
    assert(closureByWarshall(0.to(7), ADJ, Set(1, 3, 5), 3) == Set(3)),
    // 首都が通れないなら空集合。
    assert(bfsBy(ADJ, 8, 3, Set(1, 2)) == Set()),
    assert(closureByWarshall(0.to(7), ADJ, Set(1, 2), 3) == Set()),
    // 6段の鎖（3-6-5-1-... は盤面にないので、3-2-1-4 の3段）も届く。
    assert(bfsBy(ADJ, 8, 3, Set(1, 2, 3, 4)) == Set(1, 2, 3, 4)),
    assert(closureByWarshall(0.to(7), ADJ, Set(1, 2, 3, 4), 3) == Set(1, 2, 3, 4)),
  }

  run initialTest = init.expect(and {
    connectedTiles == Map("A" -> Set(2, 3), "B" -> Set(4, 5)),
    treasury == Map("A" -> 0, "B" -> 0), vpBreakdown == NoVp, units.get("A0").mp == MOVE_LIMIT, units.get("B0").mp == 0,
    allInvariants,
  })

  // W0-01 の形: A1 が1歩で 1 に止まり手番終了 → 1 を先着 +1 で領有し、2 経由で接続を保つ。2・3 は安定 +2。
  run oneStepCaptureTest =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .expect(and {
        ownerOf(1) == Some("A"), tiles.get(1).harvestedThisTurn, treasury.get("A") == 5,
        lastAction.firstArrival == Set(1), lastAction.stableConnected == Set(2, 3), lastAction.stableEnclave == Set(),
        connectedTiles.get("A") == Set(1, 2, 3), activePlayer == "B", allInvariants,
      })

  // W0-06 の形: A0 が 6、A1 が 1 に止まる → 接続4マス・資金6で即時の経済勝利。
  run economicVictoryTest =
    init.then(stepMoveWith("A0", 6)).then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .expect(and {
        status == Finished, winner == WinnerA, victoryReason == EconomicVictory, treasury == Map("A" -> 6, "B" -> 0),
        connectedTiles.get("A") == Set(1, 2, 3, 6),
        vpBreakdown == VpOf(Map(
          "A" -> { connectedTiles: 16, enclaveTiles: 0, treasury: 6, defeatedEnemies: 0, total: 22 },
          "B" -> { connectedTiles: 8, enclaveTiles: 0, treasury: 0, defeatedEnemies: 0, total: 8 },
        )),
        allInvariants,
      })
      .then(stayFinished).expect(and { treasury == Map("A" -> 6, "B" -> 0), allInvariants })

  // W0-04 の形: A が先着収穫した 1 を、同じターンに B が A1 を撃破して奪っても、B の先着も安定生産も 0。
  run sameTurnRecaptureTest =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(meleeAttackWith("B0", 1)).expect(and { hpOf("A1") == 2, hpOf("B0") == 2, allInvariants })
      .then(meleeAttackWith("B1", 1)).expect(and { posOf("B1") == 1, posOf("A1") == OFF_BOARD, defeatedEnemyCount.get("B") == 1, allInvariants })
      .then(EndPlayerTurn)
      .expect(and {
        ownerOf(1) == Some("B"), lastAction.captured == Set(1), lastAction.firstArrival == Set(),
        not(lastAction.stableConnected.contains(1)), not(lastAction.stableEnclave.contains(1)),
        // B の安定生産は 4・5（接続 +2 ずつ）。B0 は首都 4 で回復 +1。
        treasury.get("B") == 4, lastAction.healed == Set("B0"), hpOf("B0") == 3, turn == 2, allInvariants,
      })

  // W0-05 の形: 撃破進入と撃破数、接続自領での自動回復。A0 が 6 から B1 を攻撃（不発・反撃）、A1 が撃破して 5 へ進入。
  run killEnterAndHealTest =
    init.then(stepMoveWith("A0", 6)).then(meleeAttackWith("A0", 5))
      .expect(and { hpOf("A0") == 2, hpOf("B1") == 2, posOf("A0") == 6, allInvariants })
      .then(meleeAttackWith("A1", 5))
      .expect(and { posOf("A1") == 5, posOf("B1") == OFF_BOARD, defeatedEnemyCount.get("A") == 1, tiles.get(5).traffic == 1, allInvariants })
      .then(EndPlayerTurn)
      .expect(and {
        ownerOf(5) == Some("A"), ownerOf(6) == Some("A"), lastAction.healed == Set("A0"), hpOf("A0") == 3,
        connectedTiles.get("A") == Set(2, 3, 5, 6), lastAction.firstArrival == Set(5, 6), treasury.get("A") == 6,
        // ⑤ の回復の後に ⑥ で経済勝利（接続4マス・資金6）。
        status == Finished, victoryReason == EconomicVictory, allInvariants,
      })

  // W0-02 の形: 6 を B1 と A0 が通過して中立のまま道路化し、A 首都 3 から 6 を経て 5・1 へ補給が届く。
  run neutralRoadConnectsTest =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 6)).then(stepMoveWith("B1", 2)).then(EndPlayerTurn)
      .expect(and { ownerOf(2) == Some("B"), connectedTiles.get("A") == Set(3), allInvariants })
      .then(stepMoveWith("A0", 6)).expect(and { tiles.get(6).hasRoad, ownerOf(6) == None, lastAction.roadBuilt == Set(6), allInvariants })
      .then(stepMoveWith("A0", 5)).then(EndPlayerTurn)
      .expect(and {
        ownerOf(6) == None, tiles.get(6).hasRoad, ownerOf(5) == Some("A"), connectedTiles.get("A") == Set(1, 3, 5),
        lastAction.stableConnected == Set(1, 3), lastAction.firstArrival == Set(5), status == Playing, allInvariants,
      })

  // W0-03 の前半: B1 が 2 に入って A の 1 を飛び地にし（A の安定 +1）、次の A 手番で 2 を奪還すると 1 は接続に戻る。
  // 奪還した手番末の 1 は同じターンにまだ収穫していないので接続の安定 +2（飛び地 +1 の後の +2 は W0-03 で3ターン目に確かめる）。
  run cutAndReconnectTest =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 2)).expect(and { connectedTiles.get("A") == Set(3), ownerOf(1) == Some("A"), allInvariants })
      .then(EndPlayerTurn)
      .expect(and { ownerOf(2) == Some("B"), connectedTiles.get("A") == Set(3), allInvariants })
      .then(meleeAttackWith("A1", 2)).then(meleeAttackWith("A0", 2))
      .expect(and { posOf("A0") == 2, posOf("B1") == OFF_BOARD, connectedTiles.get("A") == Set(3), allInvariants })
      .then(EndPlayerTurn)
      .expect(and {
        connectedTiles.get("A") == Set(1, 2, 3), lastAction.stableConnected == Set(1, 3), lastAction.firstArrival == Set(2),
        status == Playing, allInvariants,
      })

  // 飛び地の安定生産: 2 を B が持ったまま A が手番を終えると、1 は飛び地の +1、3 は接続の +2。
  run enclaveIncomeTest =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 2)).then(EndPlayerTurn).then(EndPlayerTurn)
      .expect(and { lastAction.stableEnclave == Set(1), lastAction.stableConnected == Set(3), treasury.get("A") == 8, allInvariants })

  // W0-07 の形: 首都陥落で決着したら安定生産・回復を行わない（M3-05 ③）。A が首都 3 を空け、B1 が 6 経由で 3 に入って手番終了。
  run capitalFallTest =
    init.then(stepMoveWith("A1", 1)).then(stepMoveWith("A0", 2)).then(EndPlayerTurn)
      .expect(and { treasury.get("A") == 5, connectedTiles.get("A") == Set(1, 2, 3), allInvariants })
      .then(stepMoveWith("B1", 6)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn)
      .expect(and {
        status == Finished, winner == WinnerB, victoryReason == CapitalFall, ownerOf(3) == Some("B"), ownerOf(6) == None,
        // 3 は同じターンに A が安定生産済みなので先着 0。④ の安定生産（4・5 で +4）と ⑤ の回復は行わない。
        lastAction.captured == Set(3), lastAction.firstArrival == Set(), lastAction.stableConnected == Set(),
        lastAction.stableEnclave == Set(), lastAction.healed == Set(), treasury.get("B") == 0, allInvariants,
      })
      .then(stayFinished).expect(and { status == Finished, treasury.get("B") == 0, lastAction.kind == StayFinishedAction, allInvariants })

  // 2ターン目の B 手番末で正式 VP 決着（何もしない）。両者同じ VP・接続・資金で Draw。
  run turnLimitDrawTest =
    init.then(4.reps(_ => EndPlayerTurn))
      .expect(and {
        status == Finished, winner == Draw, victoryReason == DrawResult, turn == 2, treasury == Map("A" -> 8, "B" -> 8), allInvariants,
      })

  // 往復禁止・攻撃後の移動不可・決着後の操作不可。
  run noRevisitTest = init.then(stepMoveWith("A0", 6)).then(stepMoveWith("A0", 3).fail())
  run noMoveAfterAttackTest = init.then(meleeAttackWith("A1", 5)).then(stepMoveWith("A1", 1).fail())
  run noActionAfterFinishTest =
    init.then(stepMoveWith("A0", 6)).then(stepMoveWith("A1", 1)).then(EndPlayerTurn).then(EndPlayerTurn.fail())

  // ===== 負例: 壊れた遷移を不変条件が拒否する =====
  run captureOnMoveIsRejectedTest =
    init.then(moveWith("A1", 1, true, false)).expect(and { ownerOf(1) == Some("A"), not(invF0_P03_OwnerOnlyAtTurnEnd), invF0_P01_NoStacking })
  run doubleHarvestIsRejectedTest =
    init.then(stepMoveWith("A1", 1)).then(endWith(true, false))
      .expect(and { lastAction.firstArrival == Set(1), lastAction.stableConnected.contains(1), not(invF0_P06_FirstArrivalOnce) })
  run thawIsRejectedTest =
    init.then(stepMoveWith("A0", 6)).then(stepMoveWith("A1", 1)).then(EndPlayerTurn).then(stayWith(true))
      .expect(and { not(invF0_P11_FinishedFrozen), invF0_P01_NoStacking })
  run ignoreBlockadeIsRejectedTest =
    init.then(stepMoveWith("A1", 1)).then(EndPlayerTurn).then(moveWith("B1", 2, false, true))
      .expect(and { connectedTiles.get("A").contains(1), not(invF0_P05_SupplyClosure), invF0_P03_OwnerOnlyAtTurnEnd })
}

// 10ターン・正式 VP 決着の縮約（ADR-V3-M1-01 と同じ Option A+B に、操作できる部隊の絞り込みを加える）。
// 遷移前の写しを残さず（TRACK_SNAPSHOT = false）、通行回数を道路化の閾値で頭打ちにし（TRAFFIC_CAP = ROAD_THRESHOLD）、
// 操作できる部隊を A0 だけにする（B は毎手番すぐ手番を終える。B の部隊は盤上に残り、攻撃・反撃・遮断の相手になる）。
// 経済勝利は 接続5マス・資金40。遷移の正しさは時相性質 propF0Transitions、決着の必然は weakFair 付き propF0_P12_EventuallyFinished で網羅する。
// PLOTTABLE = Set("A0", "B0") は M3-T03 の実測で、時相性質（weakFair）込みで7分経っても深さ26・120万 distinct・待ち行列増加中、
// 時相 weakFair を外しても4分で深さ28・240万 distinct・待ち行列93万で増え続け、10分以内に収まらなかった（資金が経路ごとに違うため）。
// PLOTTABLE = Set("A0", "A1")（B は受け身）も、weakFair 込みで2分で深さ18・55万 distinct・待ち行列26万と増え続けた。
// PLOTTABLE = Set("A0") は 14,579 distinct・深さ36・待ち行列0で約3秒に完走した。
// 10T の VP 決着の TS 照合は、A0・B0 を操作する Witness W0-08（f0_witnesses_ten、最短反例を TLC の幅優先で探す）で行う。
module f0_mvp_ten_turns {
  import f1_turn_types.* from "./f1_turn_types"
  import f1_turn_rules.* from "./f1_turn_movement"
  import f0_mvp_rules.*
  import f0_mvp_machine(
    BOARD = BOARD_2X4_HEX, MAX_TURNS = 10, PLOTTABLE = Set("A0"), TRACK_SNAPSHOT = false, TRACK_HISTORY = false,
    TRAFFIC_CAP = ROAD_THRESHOLD, ECONOMIC_TILES = 5, ECONOMIC_TREASURY = 40,
  ).*

  run initialTest = init.expect(and { connectedTiles == Map("A" -> Set(2, 3), "B" -> Set(4, 5)), allInvariants })

  // 何もせずに10ターン → 両者同じ VP・接続・資金で Draw（理由 DrawResult）。
  run tenTurnsDrawTest =
    init.then(20.reps(_ => EndPlayerTurn))
      .expect(and {
        status == Finished, winner == Draw, victoryReason == DrawResult, turn == 10, treasury == Map("A" -> 40, "B" -> 40),
        allInvariants,
      })

  // 10ターン目の A 手番末では決着しない（B 手番末で決着する）。
  run notBeforeBTest =
    init.then(19.reps(_ => EndPlayerTurn)).expect(and { status == Playing, turn == 10, activePlayer == "B", allInvariants })

  // A0 が 6 を取ると VP で A が勝つ（A: 接続3×4 + 資金。資金は1T目 +1 +4、以降 +6 ずつ）。
  run tenTurnsVpWinTest =
    init.then(stepMoveWith("A0", 6)).then(20.reps(_ => EndPlayerTurn))
      .expect(and { status == Finished, winner == WinnerA, victoryReason == VpVictory, treasury == Map("A" -> 59, "B" -> 40), allInvariants })

  // 縮約: A1・B0・B1 は操作できず、要約には種別と勢力だけが残る。
  run unplottableTest = init.then(stepMoveWith("A1", 1).fail())
  run unplottableBTest = init.then(EndPlayerTurn).then(stepMoveWith("B0", 1).fail())
  run snapshotNotTrackedTest = init.then(stepMoveWith("A0", 6))
    .expect(and { lastAction.kind == StepMoveAction, lastAction.unit == NO_UNIT, lastAction.preTiles == Map(), allInvariants })

  // 停留の負例: 10T の B 手番末で終わらず、何も変わらない。
  run stallTest =
    init.then(19.reps(_ => EndPlayerTurn)).then(endWith(false, true))
      .expect(and { status == Playing, turn == 10, activePlayer == "B", allInvariants })
}
