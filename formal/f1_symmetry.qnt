// P-08（処理順序に依存しないこと）を、経路の深さに依存せずに調べる。
//
// 初期状態で「1マス1部隊を満たす任意の盤面」と「両勢力の任意のコマンド」を選び、
// resolveSlot を1回だけ計算して、勢力を入れ替えた計算と比べる。step は何も変えないので、
// Apalacheは --max-steps=0 で足りる。
//
// f1_machine の到達状態はこの盤面の範囲に含まれる:
//   1マス1部隊（invP01）、HPは0・2・4（invHpRange）、海は中立で通行回数0（invP10）、
//   道路は通行回数2以上（invTrafficOnlyFromEntry）。これらはTLCで全探索済み。
//   通行回数は下の境界（invP08_TrafficWithinRange でTLCが全探索済み）。
// 到達しない盤面と失効する命令も含むため、この範囲では invP08_PlayerSymmetry より広い。
//
// invP08_AnyBoard（--max-steps=0）の前提の境界（A01-04）:
//   盤面は LINE7 と BOARD_2X4 だけ。部隊は4部隊（A0・A1・B0・B1）。陸マスの通行回数は 0..12。
//   比較対象は状態射影（units・tiles・acted・status・winner）だけ。イベント要約の対称性は、
//   TLC 側の invP08_EventSymmetry（f1_machine の到達状態の全探索）で調べる。
//   上限12（P08_MAX_TRAFFIC）は、この入力定義と invP08_TrafficWithinRange（TLCの全探索）が用いる安全な許容上限
//   （検査上限）で、単一マスの到達最大値ではない。LINE7 3T、BOARD_2X4 2T、10T縮約 f1_ten_turns の全到達状態が
//   許容上限 0..12 に収まることを invP08_TrafficWithinRange で確認した。単一マスの到達最大値は、TSエンジンで
//   全合法予約を列挙した実測で 一列3T: 5、2×4 2T: 4、10T縮約: 10（tests/unit/p08-boundary.test.ts）。
//   4部隊全予約の通常10Tの LINE7 は許容上限を超える。T10 枠1後に13、枠2後に14 に到達し得る（A01監査の例）。
//   より早く超える予約もあり、T7 枠2後に13、T10 枠2後に19 に届く（tests/unit/p08-boundary.test.ts）。
//   通常10Tや新しい盤面へ広げるときは、枠前の入力の通行回数の上限を再確認する。
module f1_symmetry_machine {
  import core_types.* from "./core_types"
  import f1_rules.* from "./f1_slot_movement"
  import f1_boards.* from "./f1_slot_movement"

  const BOARD: BoardConfig
  const LAND: Set[TileId]

  var st: BoardState
  var cmds: PlayerId -> SlotCommand

  pure val OWNERS: Set[Owner] = Set(None, Some("A"), Some("B"))

  // 位置に合わない経路や相手の部隊を含む命令も選ぶ（失効の対称性も調べるため）。
  pure val COMMANDS: Set[SlotCommand] =
    tuples(UNIT_IDS, BOARD.routes).map(((id, r)) => Move({ unit: id, path: r.path }))
      .union(Set(NoCommand))

  action init = {
    nondet pos = UNIT_IDS.setOfMaps(LAND.union(Set(OFF_BOARD))).oneOf()
    nondet hp = UNIT_IDS.setOfMaps(Set(2, 4)).oneOf()
    nondet owners = LAND.setOfMaps(OWNERS).oneOf()
    nondet traffic = LAND.setOfMaps(0.to(P08_MAX_TRAFFIC)).oneOf()
    nondet acted = UNIT_IDS.powerset().oneOf()
    nondet a = COMMANDS.oneOf()
    nondet b = COMMANDS.oneOf()
    all {
      UNIT_IDS.forall(i => UNIT_IDS.forall(j =>
        (i != j and pos.get(i) != OFF_BOARD) implies pos.get(i) != pos.get(j))),
      st' = {
        units: UNIT_IDS.mapBy(id => {
          owner: playerOf(id),
          pos: pos.get(id),
          hp: if (pos.get(id) == OFF_BOARD) 0 else hp.get(id),
        }),
        tiles: BOARD.graph.tiles.mapBy(t =>
          if (LAND.contains(t))
            { owner: owners.get(t), traffic: traffic.get(t), hasRoad: traffic.get(t) >= ROAD_THRESHOLD }
          else { owner: None, traffic: 0, hasRoad: false }),
        acted: acted,
      },
      cmds' = Map("A" -> a, "B" -> b),
    }
  }

  action step = all {
    st' = st,
    cmds' = cmds,
  }

  val outcomeOriginal: SlotResult = resolveSlot(BOARD, st, 1, cmds)

  val outcomeSwapped: SlotResult = {
    val cfg = swapConfig(BOARD)
    val swappedSt = swapState(st)
    val swappedCmds = swapCommands(cmds)
    val raw = resolveSlot(cfg, swappedSt, 1, swappedCmds)
    swapResult(raw)
  }

  val invP08_AnyBoard = {
    val before = outcomeOriginal
    val after = outcomeSwapped
    and {
      after.units == before.units,
      after.tiles == before.tiles,
      after.acted == before.acted,
      after.status == before.status,
      after.winner == before.winner,
    }
  }
}

module f1_symmetry {
  import f1_boards.* from "./f1_slot_movement"
  import f1_symmetry_machine(BOARD = LINE7, LAND = 1.to(5)).*
}

module f1_symmetry_2x4 {
  import f1_boards.* from "./f1_slot_movement"
  import f1_symmetry_machine(BOARD = BOARD_2X4, LAND = 1.to(6)).*
}
