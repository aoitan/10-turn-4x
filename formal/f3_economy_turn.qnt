// M3 F3: 経済（先着ボーナス・安定生産・二重収穫防止）・手番末の自動回復・首都陥落・経済勝利・10ターン正式 VP 決着
// （M3-02・M3-03・M3-05・D-04・D-06・D-12・C-02・C-04）。
//
// 1 Quintステップ = 1つの操作（1歩移動 StepMove / 近接攻撃 MeleeAttack / 手番終了 EndPlayerTurn / 決着後の stayFinished）。
// 移動と攻撃は F1（formal/f1_turn_movement.qnt）と同じ規則（移動力2・往復禁止・移動後の攻撃可・撃破で進入・反撃）。
// ただし各勢力の部隊数が行動枠（SLOTS_PER_TURN = 2）以下なので行動枠は省く。道路の生成は F2 の責務なので、
// 道路・航路は盤面の定数 roads（このモデルでは海の航路マスだけ）とし、通行回数は持たない。
//
// ADR-M3-01: 盤面は木（閉路なし）に限り、補給接続は foldl の BFS を使わずに閉形式で書く。
//   木では首都から各マスへの経路が1本に決まるので、盤面の定数 supplyPath[p][t]（首都 p から t までの経路上のマス）を使い、
//   「t が自領で、経路上のマスがすべて通過可能（M3-04）」をそのまま論理式にする。経路表の正しさは run テストで確かめる。
//   これにより TLC 全探索・weakFair 時相・負例に加えて Apalache の有界検査（--max-steps=3）も行える。
//
// EndPlayerTurn の解決順序（M3-05）:
//   ① 領有確定＋先着ボーナス（新規領有かつ未収穫の陸マスへ +1、収穫済みにする）
//   ② 両勢力の補給接続の再計算
//   ③ 首都陥落（決着ならここで終了。安定生産・回復を行わない）
//   ④ 安定生産（手番勢力の未収穫の自国陸マスへ 接続 +2 / 飛び地 +1、収穫済みにする）
//   ⑤ 自動回復（手番勢力の生存部隊で、接続自国領にいて HP が初期値未満なら +1、上限は初期 HP）
//   ⑥ 経済勝利（両勢力を判定。同時達成は Draw、D-06）
//   ⑦ B の手番かつ turn >= MAX_TURNS なら正式 VP 決着（VP → 接続領土数 → 所持資金 → Draw）
//   ⑧ 未決着なら手番交代。B の手番の後は turn + 1 とし、全マスの収穫済みを解除する
//
// 解釈（要確認・報告書に記載）: ④の安定生産も収穫済みにする。M3-02 の「同ターン中に奪取されても再収穫および
// ターン末安定生産をともに 0」と P-07 ①（同じターンに先着と安定生産の両方を得たマスはない）を両立させるため。
//
// モジュール:
//   f3_economy_rules     状態を持たない規則（型・盤面・通過可能・閉形式の補給接続・VP）
//   f3_economy_machine   状態機械・不変条件 P-06・P-07・P-11・P-12・時相性質・負例専用の壊れた遷移
//   f3_economy_main      7マスの木（航路1マス）・4部隊・3ターンのインスタンスと run テスト
//   f3_economy_ten_turns 4ノード直線・2部隊・10ターンのインスタンスと run テスト
//   Witness は formal/witnesses/f3_witnesses.qnt が TRACK_HISTORY = true で同じ盤面を使う。

module f3_economy_rules {
  import f1_turn_types.* from "./f1_turn_types"

  // 決着の理由。winner が Draw のときも、どの規則で決まったかを示す。
  type VictoryReason = NoReason | CapitalFall | EconomicVictory | VpVictory

  // 部隊。mp は手番中だけ意味を持つ（手番外は 0）。turnStartPos は手番開始時の位置（往復禁止に使う）。
  // 消滅した部隊は pos・turnStartPos が OFF_BOARD、hp・mp が 0。
  type EcoUnit = { owner: PlayerId, pos: TileId, hp: int, mp: int, turnStartPos: TileId }

  // マス。harvested は「このターン（A・B 共通）に先着ボーナスか安定生産を得た」（M3-02）。
  type EcoTile = { owner: Owner, harvested: bool }

  // 1ターン内の収入台帳の1項目（P-07 の補助）。
  type LedgerEntry = { first: int, stable: int }

  type EcoBoard = {
    graph: HexGraph,
    // 道路・航路（全勢力で共有、M3-01）。F3 では定数。
    roads: Set[TileId],
    capitals: PlayerId -> TileId,
    territory: TileId -> Owner,
    placement: UnitId -> TileId,
    // 木の盤面で、首都 p からマス t までの経路上のマス（両端を含む）。
    supplyPath: PlayerId -> (TileId -> Set[TileId]),
  }

  // RuleConfig（M3-03、2倍整数スケール）。経済勝利の閾値はインスタンスごとの const。
  pure val CONNECTED_INCOME = 2
  pure val ENCLAVE_INCOME = 1
  pure val FIRST_ARRIVAL_INCOME = 1
  pure val HEAL_AMOUNT = 1
  pure val VP_CONNECTED = 4
  pure val VP_ENCLAVE = 2
  pure val VP_TREASURY = 1
  pure val VP_DEFEAT = 4

  // 7マスの木（main）。2 は海の航路（中立のまま、通過は可・領有はしない、C-02）。
  //   6 - 0(A首都) - 1 - 2(海・航路) - 3(B) - 4(B首都)
  //                       |
  //                       5(B)
  // B の 5 は航路 2 経由でだけ首都 4 とつながる。A の部隊が 2 に留まると B の 5 は飛び地になる（W3-05 の同時経済勝利に使う）。
  pure val ECO_TREE7: EcoBoard = {
    graph: {
      tiles: 0.to(6),
      edges: Set((0, 6), (0, 1), (1, 2), (2, 3), (3, 4), (2, 5)),
      terrain: Map(0 -> Land, 1 -> Land, 2 -> Sea, 3 -> Land, 4 -> Land, 5 -> Land, 6 -> Land),
    },
    roads: Set(2),
    capitals: Map("A" -> 0, "B" -> 4),
    territory: Map(0 -> Some("A"), 1 -> None, 2 -> None, 3 -> Some("B"), 4 -> Some("B"), 5 -> Some("B"), 6 -> None),
    placement: Map("A0" -> 0, "A1" -> 1, "B0" -> 4, "B1" -> 3),
    supplyPath: Map(
      "A" -> Map(
        0 -> Set(0), 1 -> Set(0, 1), 2 -> Set(0, 1, 2), 3 -> Set(0, 1, 2, 3), 4 -> Set(0, 1, 2, 3, 4),
        5 -> Set(0, 1, 2, 5), 6 -> Set(0, 6)
      ),
      "B" -> Map(
        0 -> Set(4, 3, 2, 1, 0), 1 -> Set(4, 3, 2, 1), 2 -> Set(4, 3, 2), 3 -> Set(4, 3), 4 -> Set(4),
        5 -> Set(4, 3, 2, 5), 6 -> Set(4, 3, 2, 1, 0, 6)
      ),
    ),
  }

  // 4ノード直線（ten_turns）。0(A首都) - 1 - 2 - 3(B首都)。
  pure val ECO_LINE4: EcoBoard = {
    graph: {
      tiles: 0.to(3),
      edges: Set((0, 1), (1, 2), (2, 3)),
      terrain: Map(0 -> Land, 1 -> Land, 2 -> Land, 3 -> Land),
    },
    roads: Set(),
    capitals: Map("A" -> 0, "B" -> 3),
    territory: Map(0 -> Some("A"), 1 -> None, 2 -> None, 3 -> Some("B")),
    placement: Map("A0" -> 0, "B0" -> 3),
    supplyPath: Map(
      "A" -> Map(0 -> Set(0), 1 -> Set(0, 1), 2 -> Set(0, 1, 2), 3 -> Set(0, 1, 2, 3)),
      "B" -> Map(0 -> Set(3, 2, 1, 0), 1 -> Set(3, 2, 1), 2 -> Set(3, 2), 3 -> Set(3)),
    ),
  }

  pure def isLandTile(b: EcoBoard, t: TileId): bool = b.graph.terrain.get(t) == Land
  // F3 の盤面に山はない。陸と海（航路）に進入できる。
  pure def isEnterableTile(b: EcoBoard, t: TileId): bool = b.graph.tiles.contains(t) and b.graph.terrain.get(t) != Mountain

  pure def alive(u: EcoUnit): bool = u.pos != OFF_BOARD
  pure def removedUnit(u: EcoUnit): EcoUnit = { ...u, pos: OFF_BOARD, hp: 0, mp: 0, turnStartPos: OFF_BOARD }
  pure def restUnit(u: EcoUnit): EcoUnit = { ...u, mp: 0, turnStartPos: u.pos }
  pure def startUnit(u: EcoUnit): EcoUnit = if (alive(u)) { ...u, mp: MOVE_LIMIT, turnStartPos: u.pos } else u

  // M3-04 / C-01: 勢力 p の補給が通れるマス（敵部隊がいない、かつ自領か中立の道路・航路）。
  pure def passable(b: EcoBoard, ids: Set[UnitId], ts: TileId -> EcoTile, us: UnitId -> EcoUnit, p: PlayerId, t: TileId): bool = and {
    not(ids.exists(id => us.get(id).owner != p and us.get(id).pos == t)),
    or { ts.get(t).owner == Some(p), and { ts.get(t).owner == None, b.roads.contains(t) } },
  }

  // 閉形式の補給接続（ADR-M3-01）: 自領 t への経路上のマスがすべて通過可能。
  pure def connectedOf(b: EcoBoard, ids: Set[UnitId], ts: TileId -> EcoTile, us: UnitId -> EcoUnit): PlayerId -> Set[TileId] =
    PLAYERS.mapBy(p => b.graph.tiles.filter(t => and {
      ts.get(t).owner == Some(p),
      b.supplyPath.get(p).get(t).forall(u => passable(b, ids, ts, us, p, u)),
    }))

  pure def ownedLand(b: EcoBoard, ts: TileId -> EcoTile, p: PlayerId): Set[TileId] =
    b.graph.tiles.filter(t => isLandTile(b, t) and ts.get(t).owner == Some(p))

  // 10T の正式 VP（M3-03）: 接続領土×4 ＋ 飛び地×2 ＋ 資金×1 ＋ 撃破数×4。
  pure def vpOf(b: EcoBoard, ts: TileId -> EcoTile, conn: PlayerId -> Set[TileId], tr: PlayerId -> int, df: PlayerId -> int, p: PlayerId): int = {
    val c = conn.get(p).size()
    val enclaves = ownedLand(b, ts, p).size() - c
    VP_CONNECTED * c + VP_ENCLAVE * enclaves + VP_TREASURY * tr.get(p) + VP_DEFEAT * df.get(p)
  }

  // VP → 接続領土数 → 所持資金 → Draw（D-12）。
  pure def vpWinner(b: EcoBoard, ts: TileId -> EcoTile, conn: PlayerId -> Set[TileId], tr: PlayerId -> int, df: PlayerId -> int): Winner = {
    val va = vpOf(b, ts, conn, tr, df, "A")
    val vb = vpOf(b, ts, conn, tr, df, "B")
    val ca = conn.get("A").size()
    val cb = conn.get("B").size()
    if (va > vb) WinnerA else if (vb > va) WinnerB
    else if (ca > cb) WinnerA else if (cb > ca) WinnerB
    else if (tr.get("A") > tr.get("B")) WinnerA else if (tr.get("B") > tr.get("A")) WinnerB
    else Draw
  }

  // 首都の領有だけで決める。両首都陥落は Draw（V3-07 / D-06）。
  pure def capitalWinner(b: EcoBoard, ts: TileId -> EcoTile): Winner = {
    val aFell = ts.get(b.capitals.get("A")).owner == Some("B")
    val bFell = ts.get(b.capitals.get("B")).owner == Some("A")
    if (aFell and bFell) Draw else if (bFell) WinnerA else if (aFell) WinnerB else NoWinner
  }

  pure def sumOver(s: Set[TileId], f: TileId => int): int = s.fold(0, (acc, t) => acc + f(t))
}

module f3_economy_machine {
  import f1_turn_types.* from "./f1_turn_types"
  import f3_economy_rules.*

  const BOARD: EcoBoard
  const UNITS: Set[UnitId]
  const MAX_TURNS: int
  const ECONOMIC_TILES: int
  const ECONOMIC_TREASURY: int
  // true なら Witness 用の直近の精算記録（lastSettlement）を残す。false なら固定値にして状態数を抑える（TLC 全探索用）。
  const TRACK_HISTORY: bool

  // 手番終了1回分の精算の記録（Witness の補助、規則の判定には使わない）。
  type Settlement = {
    player: PlayerId,
    // ①で新たに領有したマス（所有者が変わったマス）。
    captured: Set[TileId],
    // この精算より前に、同じターンで得た先着ボーナスの合計（マスごと）。
    priorFirst: TileId -> int,
    first: TileId -> int,
    stable: TileId -> int,
    heal: UnitId -> int,
    treasuryBefore: int,
  }

  // P-11 の比較用: 決着した時点の観測項目。
  type Snapshot = {
    turn: int,
    activePlayer: PlayerId,
    status: GameStatus,
    winner: Winner,
    victoryReason: VictoryReason,
    units: UnitId -> EcoUnit,
    tiles: TileId -> EcoTile,
    treasury: PlayerId -> int,
    defeats: PlayerId -> int,
  }

  var turn: int
  var activePlayer: PlayerId
  var status: GameStatus
  var winner: Winner
  var victoryReason: VictoryReason
  var units: UnitId -> EcoUnit
  var tiles: TileId -> EcoTile
  var treasury: PlayerId -> int
  // 勢力 p が撃破した敵部隊の数（反撃による撃破を含む）。
  var defeats: PlayerId -> int
  // 補給接続（M3-04）。毎操作の後に閉形式で再計算する。
  var connected: PlayerId -> Set[TileId]

  // --- 検査用の補助変数（規則の判定には使わない） ---
  // P-06: このターンにマスへ先着ボーナスを与えた回数。
  var firstArrivalCountThisTurn: TileId -> int
  // P-07: このターンの収入台帳（勢力・マスごとの先着額と安定生産額の累計）。B の手番終了で次ターンへ進むときに空にする。
  var turnIncomeLedger: PlayerId -> (TileId -> LedgerEntry)
  // P-07: このターンの開始時の所持資金。
  var turnStartTreasury: PlayerId -> int
  // P-11: 直近の進行中の操作の後（決着した操作を含む）の観測項目。決着後は書き換えない。
  var frozen: Snapshot
  // Witness 用: 直前のステップが手番終了ならその精算、それ以外は空の記録。
  var lastSettlement: Settlement

  pure val ZERO_LEDGER: LedgerEntry = { first: 0, stable: 0 }

  def emptyLedger: PlayerId -> (TileId -> LedgerEntry) = PLAYERS.mapBy(p => BOARD.graph.tiles.mapBy(t => ZERO_LEDGER))
  def zeroTiles: TileId -> int = BOARD.graph.tiles.mapBy(t => 0)
  def emptySettlement: Settlement = {
    player: "A", captured: Set(), priorFirst: zeroTiles, first: zeroTiles, stable: zeroTiles,
    heal: UNITS.mapBy(id => 0), treasuryBefore: 0,
  }

  def connOf(ts: TileId -> EcoTile, us: UnitId -> EcoUnit): PlayerId -> Set[TileId] = connectedOf(BOARD, UNITS, ts, us)

  def snapshotOf(t: int, a: PlayerId, st: GameStatus, w: Winner, r: VictoryReason,
    us: UnitId -> EcoUnit, ts: TileId -> EcoTile, tr: PlayerId -> int, df: PlayerId -> int): Snapshot =
    { turn: t, activePlayer: a, status: st, winner: w, victoryReason: r, units: us, tiles: ts, treasury: tr, defeats: df }

  pure def initialUnitsOf(b: EcoBoard, ids: Set[UnitId]): UnitId -> EcoUnit = ids.mapBy(id => {
    val u = { owner: playerOf(id), pos: b.placement.get(id), hp: INITIAL_HP, mp: 0, turnStartPos: b.placement.get(id) }
    if (playerOf(id) == "A") startUnit(u) else u
  })

  pure def initialTilesOf(b: EcoBoard): TileId -> EcoTile = b.graph.tiles.mapBy(t => { owner: b.territory.get(t), harvested: false })

  action init = {
    val us = initialUnitsOf(BOARD, UNITS)
    val ts = initialTilesOf(BOARD)
    val tr = PLAYERS.mapBy(p => 0)
    all {
      turn' = 1,
      activePlayer' = "A",
      status' = Playing,
      winner' = NoWinner,
      victoryReason' = NoReason,
      units' = us,
      tiles' = ts,
      treasury' = tr,
      defeats' = tr,
      connected' = connOf(ts, us),
      firstArrivalCountThisTurn' = zeroTiles,
      turnIncomeLedger' = emptyLedger,
      turnStartTreasury' = tr,
      frozen' = snapshotOf(1, "A", Playing, NoWinner, NoReason, us, ts, tr, tr),
      lastSettlement' = emptySettlement,
    }
  }

  // 手番中の操作（移動・攻撃）の共通部分: 補給接続を再計算し、経済の補助変数は変えない。
  action commitInTurn(us: UnitId -> EcoUnit, df: PlayerId -> int): bool = all {
    turn' = turn,
    activePlayer' = activePlayer,
    status' = status,
    winner' = winner,
    victoryReason' = victoryReason,
    units' = us,
    tiles' = tiles,
    treasury' = treasury,
    defeats' = df,
    connected' = connOf(tiles, us),
    firstArrivalCountThisTurn' = firstArrivalCountThisTurn,
    turnIncomeLedger' = turnIncomeLedger,
    turnStartTreasury' = turnStartTreasury,
    frozen' = snapshotOf(turn, activePlayer, status, winner, victoryReason, us, tiles, treasury, df),
    lastSettlement' = emptySettlement,
  }

  def occupied(t: TileId): bool = UNITS.exists(id => units.get(id).pos == t)
  def enemyAt(p: PlayerId, t: TileId): bool = UNITS.exists(id => units.get(id).owner != p and units.get(id).pos == t)

  def canCommand(id: UnitId): bool = and {
    status == Playing,
    units.get(id).owner == activePlayer,
    alive(units.get(id)),
    units.get(id).mp >= 1,
  }

  // 1歩の移動（F1 と同じ: 隣接・進入可・非占有・往復禁止）。領有は手番終了で確定する。
  def canStepMove(id: UnitId, dst: TileId): bool = and {
    canCommand(id),
    isAdjacent(BOARD.graph, units.get(id).pos, dst),
    isEnterableTile(BOARD, dst),
    not(occupied(dst)),
    dst != units.get(id).turnStartPos,
  }

  action stepMoveWith(id: UnitId, dst: TileId): bool = all {
    canStepMove(id, dst),
    {
      nondet us = Set(units.set(id, { ...units.get(id), pos: dst, mp: units.get(id).mp - 1 })).oneOf()
      commitInTurn(us, defeats)
    },
  }

  action StepMove = {
    nondet id = UNITS.oneOf()
    nondet dst = BOARD.graph.tiles.oneOf()
    stepMoveWith(id, dst)
  }

  // 近接攻撃（F1 と同じ）: 攻撃側が先制 ATK。防御側が生き残れば反撃 ATK。撃破したときだけ攻撃側が進入する。攻撃で移動力を使い切る。
  def canMeleeAttack(id: UnitId, target: TileId): bool = and {
    canCommand(id),
    isAdjacent(BOARD.graph, units.get(id).pos, target),
    enemyAt(activePlayer, target),
  }

  action meleeAttackWith(id: UnitId, target: TileId): bool = {
    val a = units.get(id)
    val defHp = UNITS.fold(0, (acc, d) => if (units.get(d).owner != a.owner and units.get(d).pos == target) units.get(d).hp else acc)
    val killed = defHp <= ATK
    val attackerDies = not(killed) and a.hp <= ATK
    nondet us = Set(UNITS.mapBy(d =>
      if (d == id) {
        if (killed) { ...a, pos: target, mp: 0 }
        else if (attackerDies) removedUnit(a)
        else { ...a, hp: a.hp - ATK, mp: 0 }
      }
      else if (units.get(d).owner != a.owner and units.get(d).pos == target) {
        if (killed) removedUnit(units.get(d)) else { ...units.get(d), hp: defHp - ATK }
      }
      else units.get(d))).oneOf()
    val df =
      if (killed) defeats.set(a.owner, defeats.get(a.owner) + 1)
      else if (attackerDies) defeats.set(opponent(a.owner), defeats.get(opponent(a.owner)) + 1)
      else defeats
    all { canMeleeAttack(id, target), commitInTurn(us, df) }
  }

  action MeleeAttack = {
    nondet id = UNITS.oneOf()
    nondet target = BOARD.graph.tiles.oneOf()
    meleeAttackWith(id, target)
  }

  // 陸マス（盤面の定数）。
  def LANDS: Set[TileId] = BOARD.graph.tiles.filter(t => isLandTile(BOARD, t))

  // 手番終了（M3-05 の①〜⑧）。ignoreHarvest は負例（二重収穫）専用、stallAtLimit は負例（10T で終了しない）専用。
  // 中間の集合・map は単一要素集合の nondet で束縛する（TLC は LET を参照のたびに評価し直すため。値は1通りなので意味は val と同じ）。
  action endWith(ignoreHarvest: bool, stallAtLimit: bool): bool = {
    val p = activePlayer
    val q = opponent(p)
    val lands = LANDS
    // ① 領有確定＋先着ボーナス
    nondet stationed = Set(lands.filter(t => UNITS.exists(id => units.get(id).owner == p and units.get(id).pos == t))).oneOf()
    nondet captured = Set(stationed.filter(t => tiles.get(t).owner != Some(p))).oneOf()
    nondet firstTiles = Set(captured.filter(t => ignoreHarvest or not(tiles.get(t).harvested))).oneOf()
    nondet ts1 = Set(tiles.keys().mapBy(t =>
      if (stationed.contains(t)) { owner: Some(p), harvested: tiles.get(t).harvested or firstTiles.contains(t) }
      else tiles.get(t))).oneOf()
    val tr1 = treasury.get(p) + FIRST_ARRIVAL_INCOME * firstTiles.size()
    // ② 補給接続の再計算
    nondet conn = Set(connOf(ts1, units)).oneOf()
    // ③ 首都陥落
    val capWin = capitalWinner(BOARD, ts1)
    val capFell = capWin != NoWinner
    // ④ 安定生産（③で決着したら行わない）
    nondet stableTiles = Set(
      if (capFell) Set()
      else lands.filter(t => ts1.get(t).owner == Some(p) and (ignoreHarvest or not(ts1.get(t).harvested)))).oneOf()
    nondet stableConn = Set(stableTiles.filter(t => conn.get(p).contains(t))).oneOf()
    nondet stableEnc = Set(stableTiles.exclude(stableConn)).oneOf()
    val tr2 = tr1 + CONNECTED_INCOME * stableConn.size() + ENCLAVE_INCOME * stableEnc.size()
    nondet ts2 = Set(ts1.keys().mapBy(t => if (stableTiles.contains(t)) { ...ts1.get(t), harvested: true } else ts1.get(t))).oneOf()
    nondet tr = Set(treasury.set(p, tr2)).oneOf()
    // ⑤ 自動回復（③で決着したら行わない）
    nondet healed = Set(UNITS.filter(id => and {
      not(capFell), units.get(id).owner == p, alive(units.get(id)),
      conn.get(p).contains(units.get(id).pos), units.get(id).hp < INITIAL_HP,
    })).oneOf()
    nondet us5 = Set(UNITS.mapBy(id =>
      if (healed.contains(id)) {
        val h = units.get(id).hp + HEAL_AMOUNT
        { ...units.get(id), hp: if (h > INITIAL_HP) INITIAL_HP else h }
      }
      else units.get(id))).oneOf()
    // ⑥ 経済勝利（両勢力、同時達成は Draw）
    val ecoA = conn.get("A").size() >= ECONOMIC_TILES and tr.get("A") >= ECONOMIC_TREASURY
    val ecoB = conn.get("B").size() >= ECONOMIC_TILES and tr.get("B") >= ECONOMIC_TREASURY
    val ecoWin = if (ecoA and ecoB) Draw else if (ecoA) WinnerA else if (ecoB) WinnerB else NoWinner
    // ⑦ 10T の正式 VP 決着
    val atLimit = p == "B" and turn >= MAX_TURNS
    val vpDecided = not(capFell) and ecoWin == NoWinner and atLimit and not(stallAtLimit)
    val isOver = capFell or ecoWin != NoWinner or vpDecided
    val stalled = not(isOver) and atLimit and stallAtLimit
    val w = if (capFell) capWin else if (ecoWin != NoWinner) ecoWin else if (vpDecided) vpWinner(BOARD, ts2, conn, tr, defeats) else NoWinner
    val reason = if (capFell) CapitalFall else if (ecoWin != NoWinner) EconomicVictory else if (vpDecided) VpVictory else NoReason
    // ⑧ 手番交代（B の手番の後は turn + 1 と収穫済みの解除）
    val newTurn = not(isOver) and p == "B" and not(stalled)
    nondet finalTiles = Set(if (newTurn) ts2.keys().mapBy(t => { ...ts2.get(t), harvested: false }) else ts2).oneOf()
    nondet finalUnits = Set(
      if (isOver or stalled) UNITS.mapBy(id => restUnit(us5.get(id)))
      else UNITS.mapBy(id => if (us5.get(id).owner == q) startUnit(us5.get(id)) else restUnit(us5.get(id)))).oneOf()
    val finalTurn = if (newTurn) turn + 1 else turn
    val finalActive = if (isOver or stalled) p else q
    val finalStatus = if (isOver) Finished else Playing
    // 補助変数
    val ledgerNow = turnIncomeLedger.set(p, BOARD.graph.tiles.mapBy(t => {
      val e = turnIncomeLedger.get(p).get(t)
      {
        first: e.first + (if (firstTiles.contains(t)) FIRST_ARRIVAL_INCOME else 0),
        stable: e.stable + (if (stableConn.contains(t)) CONNECTED_INCOME else if (stableEnc.contains(t)) ENCLAVE_INCOME else 0),
      }
    }))
    val countNow = BOARD.graph.tiles.mapBy(t => firstArrivalCountThisTurn.get(t) + (if (firstTiles.contains(t)) 1 else 0))
    val settlement =
      if (TRACK_HISTORY) {
        player: p,
        captured: captured,
        priorFirst: BOARD.graph.tiles.mapBy(t => PLAYERS.fold(0, (acc, r) => acc + turnIncomeLedger.get(r).get(t).first)),
        first: BOARD.graph.tiles.mapBy(t => if (firstTiles.contains(t)) FIRST_ARRIVAL_INCOME else 0),
        stable: BOARD.graph.tiles.mapBy(t => if (stableConn.contains(t)) CONNECTED_INCOME else if (stableEnc.contains(t)) ENCLAVE_INCOME else 0),
        heal: UNITS.mapBy(id => us5.get(id).hp - units.get(id).hp),
        treasuryBefore: treasury.get(p),
      }
      else emptySettlement
    all {
      status == Playing,
      if (stalled) all {
        // 負例: 10T の B 手番末で終了も手番交代もしない（停留）。状態を何も変えない。
        turn' = turn, activePlayer' = activePlayer, status' = status, winner' = winner, victoryReason' = victoryReason,
        units' = units, tiles' = tiles, treasury' = treasury, defeats' = defeats, connected' = connected,
        firstArrivalCountThisTurn' = firstArrivalCountThisTurn, turnIncomeLedger' = turnIncomeLedger,
        turnStartTreasury' = turnStartTreasury, frozen' = frozen, lastSettlement' = lastSettlement,
      } else all {
        turn' = finalTurn,
        activePlayer' = finalActive,
        status' = finalStatus,
        winner' = w,
        victoryReason' = reason,
        units' = finalUnits,
        tiles' = finalTiles,
        treasury' = tr,
        defeats' = defeats,
        connected' = connOf(finalTiles, finalUnits),
        firstArrivalCountThisTurn' = if (newTurn) zeroTiles else countNow,
        turnIncomeLedger' = if (newTurn) emptyLedger else ledgerNow,
        turnStartTreasury' = if (newTurn) tr else turnStartTreasury,
        frozen' = snapshotOf(finalTurn, finalActive, finalStatus, w, reason, finalUnits, finalTiles, tr, defeats),
        lastSettlement' = settlement,
      },
    }
  }

  action EndPlayerTurn = endWith(false, false)

  // 決着後は何も変えない。
  action stayFinished = all {
    status == Finished,
    turn' = turn, activePlayer' = activePlayer, status' = status, winner' = winner, victoryReason' = victoryReason,
    units' = units, tiles' = tiles, treasury' = treasury, defeats' = defeats, connected' = connected,
    firstArrivalCountThisTurn' = firstArrivalCountThisTurn, turnIncomeLedger' = turnIncomeLedger,
    turnStartTreasury' = turnStartTreasury, frozen' = frozen, lastSettlement' = emptySettlement,
  }

  action step = any { StepMove, MeleeAttack, EndPlayerTurn, stayFinished }

  // ===== 負例専用の壊れた遷移（検査が空虚でないことを TLC で確かめる） =====

  // 収穫済みを無視して、同じターンに先着ボーナスや安定生産を重ねてしまう（M3-02 違反）→ P-06 / P-07。
  action stepDoubleHarvestInSameTurn = any { StepMove, MeleeAttack, endWith(true, false), stayFinished }

  // 決着後に資金と HP を書き換えてしまう → P-11。
  action thawEconomicAfterFinish = all {
    status == Finished,
    turn' = turn, activePlayer' = activePlayer, status' = status, winner' = winner, victoryReason' = victoryReason,
    units' = UNITS.mapBy(id => if (alive(units.get(id)) and units.get(id).hp < INITIAL_HP) { ...units.get(id), hp: units.get(id).hp + 1 } else units.get(id)),
    tiles' = tiles,
    treasury' = PLAYERS.mapBy(p => treasury.get(p) + 1),
    defeats' = defeats, connected' = connected,
    firstArrivalCountThisTurn' = firstArrivalCountThisTurn, turnIncomeLedger' = turnIncomeLedger,
    turnStartTreasury' = turnStartTreasury, frozen' = frozen, lastSettlement' = emptySettlement,
  }
  action stepThawEconomicAfterFinish = any { StepMove, MeleeAttack, EndPlayerTurn, thawEconomicAfterFinish }

  // 10T の B 手番末で終了せず停留してしまう（D-12 違反）→ 時相性質 P-12。
  action stepStallBeforeMaxTurns = any { StepMove, MeleeAttack, endWith(false, true), stayFinished }

  // ===== 不変条件 =====

  // P-06: 同じターンに同じマスへ先着ボーナスを与えるのは高々1回。与えたマスは収穫済み。
  val invP06_FirstArrivalAtMostOncePerTurn = BOARD.graph.tiles.forall(t => and {
    firstArrivalCountThisTurn.get(t) <= 1,
    firstArrivalCountThisTurn.get(t) >= 1 implies tiles.get(t).harvested,
  })

  pure def entryOf(l: PlayerId -> (TileId -> LedgerEntry), p: PlayerId, t: TileId): LedgerEntry = l.get(p).get(t)

  // P-07: ① 同じターンに先着と安定生産の両方を得たマスはなく、どのマスも収入は高々1回（勢力をまたいでも）。
  //       ② 所持資金はターン開始時の資金と台帳の合計にちょうど一致する（資金は件数×単価で、台帳はマスごとに、別々に計算している）。
  //       ③ 台帳の額は規則の単価（先着 1、安定 接続 2 / 飛び地 1）だけで、収入を得たマスは収穫済みの陸。
  val invP07_LedgerMatchesTreasury = and {
    BOARD.graph.tiles.forall(t => {
      val firsts = PLAYERS.filter(p => entryOf(turnIncomeLedger, p, t).first > 0)
      val stables = PLAYERS.filter(p => entryOf(turnIncomeLedger, p, t).stable > 0)
      and {
        not(firsts.size() > 0 and stables.size() > 0),
        firsts.size() + stables.size() <= 1,
        PLAYERS.forall(p => and {
          Set(0, FIRST_ARRIVAL_INCOME).contains(entryOf(turnIncomeLedger, p, t).first),
          Set(0, CONNECTED_INCOME, ENCLAVE_INCOME).contains(entryOf(turnIncomeLedger, p, t).stable),
        }),
        (firsts.size() + stables.size() > 0) implies and { isLandTile(BOARD, t), tiles.get(t).harvested },
      }
    }),
    PLAYERS.forall(p =>
      treasury.get(p) == turnStartTreasury.get(p) + sumOver(BOARD.graph.tiles, t => entryOf(turnIncomeLedger, p, t).first + entryOf(turnIncomeLedger, p, t).stable)),
  }

  def currentSnapshot: Snapshot = snapshotOf(turn, activePlayer, status, winner, victoryReason, units, tiles, treasury, defeats)

  // P-11: 決着後は、決着した時点の観測項目（資金・マス・部隊・ターン・状態・勝者・理由）から何も変わらない。
  val invP11_FrozenAfterFinish = status == Finished implies currentSnapshot == frozen

  // P-12（有界部分）: ターンは 1..MAX_TURNS。決着の有無と勝者・理由が整合する。
  val invP12_TurnBounded = and {
    1 <= turn, turn <= MAX_TURNS,
    (status == Playing) iff (winner == NoWinner),
    (status == Playing) iff (victoryReason == NoReason),
    winner != TimeUp,
  }

  // 部隊・マス・補給接続の整合（HP 上限・消滅・重なりなし・移動力、海と非陸マスの非領有、接続は自領）。
  val invUnitsAndTilesConsistent = and {
    UNITS.forall(id => {
      val u = units.get(id)
      and {
        u.owner == playerOf(id),
        if (alive(u)) and { 1 <= u.hp, u.hp <= INITIAL_HP, isEnterableTile(BOARD, u.pos) }
        else and { u.hp == 0, u.mp == 0, u.turnStartPos == OFF_BOARD },
        if (status == Playing and u.owner == activePlayer and alive(u)) and { 0 <= u.mp, u.mp <= MOVE_LIMIT }
        else and { u.mp == 0, u.turnStartPos == u.pos },
      }
    }),
    UNITS.forall(a => UNITS.forall(b => (a != b and alive(units.get(a))) implies units.get(a).pos != units.get(b).pos)),
    BOARD.graph.tiles.forall(t => not(isLandTile(BOARD, t)) implies tiles.get(t).owner == None),
    PLAYERS.forall(p => connected.get(p).forall(t => tiles.get(t).owner == Some(p))),
    PLAYERS.forall(p => treasury.get(p) >= 0 and defeats.get(p) >= 0),
  }

  val allInvariants = and {
    invP06_FirstArrivalAtMostOncePerTurn, invP07_LedgerMatchesTreasury, invP11_FrozenAfterFinish,
    invP12_TurnBounded, invUnitsAndTilesConsistent,
  }

  // ===== 時相性質（TLC） =====

  val vars = (
    turn, activePlayer, status, winner, victoryReason, units, tiles, treasury, defeats, connected,
    firstArrivalCountThisTurn, turnIncomeLedger, turnStartTreasury, frozen, lastSettlement,
  )

  // 手番終了の精算を、台帳・lastSettlement を使わず、生の前状態（tiles・units・treasury）だけから endWith とは別に計算する
  // （M3-A01-S02）。B の手番末に台帳と先着回数が空になり、資金が次ターンの基準額になっても、精算前後の資金差分をここで照合する。
  //   先着: 手番の勢力の生存部隊がいる陸マスのうち、前状態で手番の勢力の領有ではなく、かつ未収穫のマス
  //   首都陥落: 手番終了後の領有で、どちらかの首都が相手の領有になる（このとき安定生産はない）
  //   安定生産: 手番終了後に手番の勢力の領有で、前状態で未収穫、かつ先着でない陸マス（接続 +2・飛び地 +1。区分は次状態の補給接続）
  val endStationed: Set[TileId] = LANDS.filter(t => UNITS.exists(id => units.get(id).owner == activePlayer and alive(units.get(id)) and units.get(id).pos == t))
  val endFirst: Set[TileId] = endStationed.filter(t => tiles.get(t).owner != Some(activePlayer) and not(tiles.get(t).harvested))
  val endOwnerAfter: TileId -> Owner = tiles.keys().mapBy(t => if (endStationed.contains(t)) Some(activePlayer) else tiles.get(t).owner)
  val endCapitalFalls: bool = PLAYERS.exists(r => endOwnerAfter.get(BOARD.capitals.get(r)) == Some(opponent(r)))
  val endStable: Set[TileId] =
    if (endCapitalFalls) Set()
    else LANDS.filter(t => and { endOwnerAfter.get(t) == Some(activePlayer), not(tiles.get(t).harvested), not(endFirst.contains(t)) })
  def endIncome(connAfter: Set[TileId]): int =
    FIRST_ARRIVAL_INCOME * endFirst.size() + sumOver(endStable, t => if (connAfter.contains(t)) CONNECTED_INCOME else ENCLAVE_INCOME)
  val harvestNow: TileId -> bool = tiles.keys().mapBy(t => tiles.get(t).harvested)
  val harvestAfterEnd: TileId -> bool = tiles.keys().mapBy(t => tiles.get(t).harvested or endFirst.contains(t) or endStable.contains(t))
  val noHarvest: TileId -> bool = tiles.keys().mapBy(t => false)
  val ownerNow: TileId -> Owner = tiles.keys().mapBy(t => tiles.get(t).owner)

  // P-12: 公平性（weakFair）のもとで、必ず決着する。
  temporal propP12_EventuallyFinished = step.weakFair(vars).implies(eventually(status == Finished))
  // 負例専用: 停留する step でも同じ性質を主張する（TLC が違反を見つけることが期待結果）。
  temporal propP12_EventuallyFinishedStall = stepStallBeforeMaxTurns.weakFair(vars).implies(eventually(status == Finished))
  // P-12: MAX_TURNS の B 手番は、手番交代せず（＝決着して）終わる。P-11: 決着後は観測項目が変わらない。
  // P-06・P-07（M3-A01-S02）: 同じ手番の中のステップでは領有・収穫済み・資金が変わらない。手番終了（手番交代・決着）では、
  //   資金の増分が生の前状態から計算した精算の合計と厳密に一致し、相手の資金は変わらない。同じターンの中の手番終了（A の手番終了・
  //   決着した B の手番終了）では、精算で収入を得たマスと既存の収穫済みだけが収穫済みになり、ターンが進む手番終了では全マスが未収穫。
  //   ターンが進むときは、次ターンの基準額 turnStartTreasury が精算後の資金と一致する（余分な加算がない）。
  temporal propP11P12_Transitions = always(and {
    (status == Playing and activePlayer == "B" and turn >= MAX_TURNS and next(activePlayer) != activePlayer) implies false,
    (status == Playing and next(status) == Playing) implies next(turn) <= MAX_TURNS,
    (status == Playing and next(status) == Playing and next(activePlayer) == activePlayer)
      implies and { next(treasury) == treasury, next(harvestNow) == harvestNow, next(ownerNow) == ownerNow },
    (status == Playing and (next(status) == Finished or next(activePlayer) != activePlayer))
      implies and {
        next(ownerNow) == endOwnerAfter,
        next(treasury) == treasury.set(activePlayer, treasury.get(activePlayer) + endIncome(next(connected).get(activePlayer))),
        next(harvestNow) == (if (next(turn) == turn) harvestAfterEnd else noHarvest),
        next(turn) != turn implies next(turnStartTreasury) == next(treasury),
      },
    status == Finished implies and {
      next(turn) == turn, next(status) == status, next(winner) == winner, next(victoryReason) == victoryReason,
      next(units) == units, next(tiles) == tiles, next(treasury) == treasury, next(defeats) == defeats,
    },
  }.orKeep(vars))
}

// 7マスの木（航路1マス）・4部隊・3ターン。経済勝利は 接続3マス・資金8。
module f3_economy_main {
  import f1_turn_types.* from "./f1_turn_types"
  import f3_economy_rules.*
  import f3_economy_machine(
    BOARD = ECO_TREE7, UNITS = Set("A0", "A1", "B0", "B1"), MAX_TURNS = 3,
    ECONOMIC_TILES = 3, ECONOMIC_TREASURY = 8, TRACK_HISTORY = false,
  ).*

  def ownerOf(t: TileId): Owner = tiles.get(t).owner
  def hpOf(id: UnitId): int = units.get(id).hp
  def posOf(id: UnitId): TileId = units.get(id).pos

  // 経路表 supplyPath が木の経路と一致する: 首都は {首都}、それ以外のマス t は、隣接するマス n の経路に t を足したものに等しい
  // （n は t より首都に1つ近い）。辺の数が マス数 - 1 で、全マスが首都から届くので盤面は木。
  pure def pathTableIsTree(b: EcoBoard): bool = and {
    b.graph.edges.size() == b.graph.tiles.size() - 1,
    PLAYERS.forall(p => b.graph.tiles.forall(t => {
      val path = b.supplyPath.get(p).get(t)
      if (t == b.capitals.get(p)) path == Set(t)
      else b.graph.tiles.exists(n => and {
        isAdjacent(b.graph, n, t),
        b.supplyPath.get(p).get(n) == path.exclude(Set(t)),
        b.supplyPath.get(p).get(n).size() == path.size() - 1,
        not(b.supplyPath.get(p).get(n).contains(t)),
      })
    })),
  }

  run boardTreeTest = all {
    assert(pathTableIsTree(ECO_TREE7)),
    assert(pathTableIsTree(ECO_LINE4)),
  }

  run initialTest = init.expect(and {
    connected.get("A") == Set(0), connected.get("B") == Set(3, 4, 5),
    treasury == Map("A" -> 0, "B" -> 0), units.get("A0").mp == MOVE_LIMIT, units.get("B0").mp == 0, allInvariants,
  })

  // 先着ボーナスと安定生産: A0 が 6、A1 が 1 に留まって手番終了 → 6・1 は先着 +1 ずつ、首都 0 は接続 +2。
  run firstArrivalAndStableTest =
    init.then(stepMoveWith("A0", 6)).then(EndPlayerTurn)
      .expect(and {
        ownerOf(6) == Some("A"), ownerOf(1) == Some("A"), treasury.get("A") == 4,
        turnIncomeLedger.get("A").get(6) == { first: 1, stable: 0 },
        turnIncomeLedger.get("A").get(0) == { first: 0, stable: 2 },
        connected.get("A") == Set(0, 1, 6), activePlayer == "B", allInvariants,
      })

  // W3-04 の形: A が 2ターン目の手番末に接続3マス・資金10で経済勝利。
  run economicVictoryTest =
    init.then(stepMoveWith("A0", 6)).then(EndPlayerTurn).then(EndPlayerTurn).then(EndPlayerTurn)
      .expect(and {
        status == Finished, winner == WinnerA, victoryReason == EconomicVictory,
        treasury == Map("A" -> 10, "B" -> 6), allInvariants,
      })
      .then(stayFinished).expect(and { treasury == Map("A" -> 10, "B" -> 6), allInvariants })

  // W3-05 の形: A1 が航路 2 に留まって B の 5 を飛び地にし、3ターン目に退くと両者が同時に経済勝利 → Draw。
  run simultaneousEconomicDrawTest =
    init.then(stepMoveWith("A0", 6)).then(stepMoveWith("A1", 2)).then(EndPlayerTurn)
      .expect(and { connected.get("B") == Set(3, 4), treasury.get("A") == 3, allInvariants })
      .then(EndPlayerTurn).expect(and { treasury.get("B") == 5, allInvariants })
      .then(EndPlayerTurn).then(EndPlayerTurn).expect(and { treasury == Map("A" -> 7, "B" -> 10), status == Playing, allInvariants })
      .then(stepMoveWith("A1", 1)).expect(connected.get("B") == Set(3, 4, 5))
      .then(EndPlayerTurn)
      .expect(and { status == Finished, winner == Draw, victoryReason == EconomicVictory, treasury == Map("A" -> 12, "B" -> 10), allInvariants })

  // W3-02 の形: 同じ手番末に「新規領有（先着 +1・安定 0）」「既存の接続領土（+2）」「既存の飛び地（+1）」を精算する。
  run mixedSettlementTest =
    init.then(stepMoveWith("A1", 2)).then(stepMoveWith("A1", 5)).then(EndPlayerTurn)
      .expect(and { ownerOf(5) == Some("A"), connected.get("A") == Set(0), treasury.get("A") == 3, allInvariants })
      .then(EndPlayerTurn).then(stepMoveWith("A0", 6)).then(EndPlayerTurn)
      .expect(and {
        treasury.get("A") == 7,
        turnIncomeLedger.get("A").get(6) == { first: 1, stable: 0 },
        turnIncomeLedger.get("A").get(0) == { first: 0, stable: 2 },
        turnIncomeLedger.get("A").get(5) == { first: 0, stable: 1 },
        allInvariants,
      })

  // W3-03 の形: 接続自国領の負傷部隊は +1 回復し、飛び地の負傷部隊は回復しない。
  run healConnectedNotEnclaveTest =
    init.then(stepMoveWith("A1", 2)).then(meleeAttackWith("A1", 3))
      .expect(and { hpOf("A1") == 2, hpOf("B1") == 2, posOf("A1") == 2, allInvariants })
      .then(EndPlayerTurn).expect(hpOf("A1") == 2)
      .then(EndPlayerTurn).expect(hpOf("B1") == 3)
      .then(stepMoveWith("A0", 1)).then(stepMoveWith("A1", 5)).then(EndPlayerTurn)
      .expect(and { connected.get("A").contains(5), hpOf("A1") == 3, allInvariants })
      .then(stepMoveWith("B1", 2)).then(meleeAttackWith("B1", 1))
      .expect(and { hpOf("A0") == 2, hpOf("B1") == 1, not(connected.get("A").contains(5)), allInvariants })
      .then(EndPlayerTurn).then(EndPlayerTurn)
      .expect(and { hpOf("A0") == 3, hpOf("A1") == 3, ownerOf(5) == Some("A"), allInvariants })

  // W3-01 の形: A が中立の 1 を先着収穫したターンに、B が A0 を撃破して 1 へ進入し奪い返しても、B の先着も安定生産も 0。
  run sameTurnRecaptureTest =
    init.then(stepMoveWith("A1", 2)).then(meleeAttackWith("A1", 3)).then(EndPlayerTurn)
      .then(meleeAttackWith("B1", 2)).expect(and { posOf("B1") == 2, posOf("A1") == OFF_BOARD, defeats.get("B") == 1, allInvariants })
      .then(stepMoveWith("B0", 3)).then(EndPlayerTurn)
      .then(stepMoveWith("A0", 1)).then(EndPlayerTurn)
      .expect(and { ownerOf(1) == Some("A"), firstArrivalCountThisTurn.get(1) == 1, turnIncomeLedger.get("A").get(1).first == 1, allInvariants })
      .then(meleeAttackWith("B1", 1)).expect(and { posOf("B1") == OFF_BOARD, hpOf("A0") == 2, defeats.get("A") == 1 })
      .then(stepMoveWith("B0", 2)).then(meleeAttackWith("B0", 1)).expect(and { posOf("B0") == 1, posOf("A0") == OFF_BOARD })
      .then(EndPlayerTurn)
      .expect(and {
        ownerOf(1) == Some("B"), turnIncomeLedger.get("B").get(1) == ZERO_LEDGER, turnIncomeLedger.get("A").get(1).first == 1,
        firstArrivalCountThisTurn.get(1) == 1,
        status == Finished, winner == WinnerB, victoryReason == EconomicVictory, treasury.get("B") == 12, allInvariants,
      })

  // 首都陥落: 決着したら安定生産・回復を行わない（M3-05 ③）。B1 が A 首都 0 に留まって手番終了。
  run capitalFallStopsEconomyTest =
    init.then(stepMoveWith("A0", 6)).then(stepMoveWith("A1", 2)).then(meleeAttackWith("A1", 3)).then(EndPlayerTurn)
      .then(meleeAttackWith("B1", 2)).then(EndPlayerTurn).then(EndPlayerTurn)
      .expect(and { treasury.get("B") == 6, hpOf("B1") == 2, allInvariants })
      .then(stepMoveWith("B1", 1)).then(stepMoveWith("B1", 0)).then(EndPlayerTurn)
      .expect(and {
        status == Finished, winner == WinnerB, victoryReason == CapitalFall,
        // 0 は同じターンに A が安定生産済みなので先着 0。④ の安定生産（決着しなければ 3・4・5 で +6）と ⑤ の回復は行わない。
        ownerOf(0) == Some("B"), ownerOf(1) == None, treasury.get("B") == 6, hpOf("B1") == 2,
        turnIncomeLedger.get("B") == BOARD.graph.tiles.mapBy(t => ZERO_LEDGER), allInvariants,
      })

  // 3ターン目の B 手番末で正式 VP 決着（A1 が航路に留まり続ける）。A: 4×1 + 6 = 10、B: 4×2 + 2×1 + 15 = 25。
  run turnLimitVpTest =
    init.then(stepMoveWith("A1", 2)).then(EndPlayerTurn).then(EndPlayerTurn).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(EndPlayerTurn)
      .expect(and { turn == 3, activePlayer == "B", status == Playing })
      .then(EndPlayerTurn)
      .expect(and {
        status == Finished, winner == WinnerB, victoryReason == VpVictory, turn == 3,
        treasury == Map("A" -> 6, "B" -> 15),
        vpOf(BOARD, tiles, connected, treasury, defeats, "A") == 10, vpOf(BOARD, tiles, connected, treasury, defeats, "B") == 25,
        allInvariants,
      })

  // 往復禁止と攻撃後の移動不可。
  run noRevisitTest = init.then(stepMoveWith("A0", 6)).then(stepMoveWith("A0", 0).fail())
  run noMoveAfterAttackTest = init.then(stepMoveWith("A1", 2)).then(meleeAttackWith("A1", 3)).then(stepMoveWith("A1", 1).fail())

  // VP のタイブレーク（VP → 接続領土数 → 資金 → Draw）。
  pure def tilesOwnedBy(a: Set[TileId], b: Set[TileId]): TileId -> EcoTile =
    ECO_TREE7.graph.tiles.mapBy(t => { owner: if (a.contains(t)) Some("A") else if (b.contains(t)) Some("B") else None, harvested: false })

  run vpTieBreakTest = {
    val b = ECO_TREE7
    val z = Map("A" -> 0, "B" -> 0)
    all {
      // VP 13 対 13（A: 4 + 9、B: 接続2×4 + 飛び地1×2 + 3）→ 接続領土 1 < 2 で B。
      assert(vpWinner(b, tilesOwnedBy(Set(0), Set(3, 4, 5)), Map("A" -> Set(0), "B" -> Set(3, 4)), Map("A" -> 9, "B" -> 3), z) == WinnerB),
      // VP 8 対 8（A: 接続2×4、B: 4 + 飛び地2 + 2）→ 接続領土 2 > 1 で A（資金は B が多くても接続が先）。
      assert(vpWinner(b, tilesOwnedBy(Set(0, 1), Set(3, 4)), Map("A" -> Set(0, 1), "B" -> Set(4)), Map("A" -> 0, "B" -> 2), z) == WinnerA),
      // VP 12 対 12（A: 4 + 資金4 + 撃破1×4、B: 4 + 資金8）・接続 1 対 1 → 資金 8 > 4 で B。
      assert(vpWinner(b, tilesOwnedBy(Set(0), Set(4)), Map("A" -> Set(0), "B" -> Set(4)), Map("A" -> 4, "B" -> 8), Map("A" -> 1, "B" -> 0)) == WinnerB),
      // すべて同じなら Draw。
      assert(vpWinner(b, tilesOwnedBy(Set(0), Set(4)), Map("A" -> Set(0), "B" -> Set(4)), Map("A" -> 4, "B" -> 4), z) == Draw),
      // VP の内訳: 接続×4 + 飛び地×2 + 資金×1 + 撃破×4。
      assert(vpOf(b, tilesOwnedBy(Set(0, 1, 6), Set(4)), Map("A" -> Set(0, 6), "B" -> Set(4)), Map("A" -> 5, "B" -> 0), Map("A" -> 2, "B" -> 0), "A")
        == 4 * 2 + 2 * 1 + 5 + 4 * 2),
    }
  }

  // ===== 負例: 壊れた遷移を不変条件が拒否する =====

  // 収穫済みの無視: 新規領有の 1・6 に先着と安定生産の両方が入る（P-07 ①）。
  run doubleHarvestIsRejectedTest =
    init.then(stepMoveWith("A0", 6)).then(endWith(true, false))
      .expect(and { not(invP07_LedgerMatchesTreasury), invP06_FirstArrivalAtMostOncePerTurn })
  run thawIsRejectedTest =
    init.then(stepMoveWith("A0", 6)).then(EndPlayerTurn).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(thawEconomicAfterFinish).expect(and { not(invP11_FrozenAfterFinish), invP06_FirstArrivalAtMostOncePerTurn })
}

// 4ノード直線・2部隊・10ターン。経済勝利は 接続3マス・資金30（起きることも起きないこともある）。
module f3_economy_ten_turns {
  import f1_turn_types.* from "./f1_turn_types"
  import f3_economy_rules.*
  import f3_economy_machine(
    BOARD = ECO_LINE4, UNITS = Set("A0", "B0"), MAX_TURNS = 10,
    ECONOMIC_TILES = 3, ECONOMIC_TREASURY = 30, TRACK_HISTORY = false,
  ).*

  run initialTest = init.expect(and { connected == Map("A" -> Set(0), "B" -> Set(3)), allInvariants })

  // W3-06 の形: 何もせずに10ターン → 両者同じ VP・接続・資金で Draw（VpVictory）。
  run tenTurnsVpDrawTest =
    init.then(20.reps(_ => EndPlayerTurn))
      .expect(and {
        status == Finished, winner == Draw, victoryReason == VpVictory, turn == 10,
        treasury == Map("A" -> 20, "B" -> 20), allInvariants,
      })

  // 9ターン経過後の A 手番末では決着しない（B 手番末で決着する）。
  run notBeforeBTest =
    init.then(19.reps(_ => EndPlayerTurn)).expect(and { status == Playing, turn == 10, activePlayer == "B", allInvariants })

  // A0 が 1 を取ると VP で A が勝つ。
  run tenTurnsVpWinTest =
    init.then(stepMoveWith("A0", 1)).then(20.reps(_ => EndPlayerTurn))
      .expect(and { status == Finished, winner == WinnerA, victoryReason == VpVictory, treasury == Map("A" -> 39, "B" -> 20), allInvariants })

  // 停留の負例: 10T の B 手番末で終わらず、何も変わらない。
  run stallTest =
    init.then(19.reps(_ => EndPlayerTurn)).then(endWith(false, true))
      .expect(and { status == Playing, turn == 10, activePlayer == "B", allInvariants })
}
