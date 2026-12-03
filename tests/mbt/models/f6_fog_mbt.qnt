// M5a-T03 の補完トレース用（formal/f6_hybrid_fog.qnt・formal/f5_tech_ranged.qnt は変えずに import する）。
//
// f6_mbt の素のランダム実行では、移動・近接・長距離の nondet（部隊 × 全マス）がほとんど外れて手番終了・解禁・追加研究に偏り、
// 通過中の非公開→手番終了の公開・再暗転と旧スナップショット→再接近での更新・未探索マス上の1歩外の敵の視認と離脱・歩く前の長距離攻撃、
// そして ADR-M5a-01 で TLC 全探索から外した「同一手番の追加研究・徴兵不発・解禁の混在（両勢力）」が起きにくい。
// そこで、機械の操作（stepMoveWith・meleeAttackWith・rangedAttackWith・buildWith・recruitAct・unlockWith・researchWith・EndPlayerTurn・
// stayFinished）をそのまま使い、nondet の値域だけを絞ったガイド付き step を定義する。f6_mbt と同じ定数の f6_machine を import するので、
// どの step も f6_mbt の step の部分関係であり、生成したトレースは f6_mbt で到達可能（TS コアとの照合にそのまま使える）。
//
// モジュール:
//   f6_fog_mbt        f6_mbt と同じ定数（霧あり）。台本 step 4本と探索 step 1本。
//     - redarkStep:    通過中は周囲を開かない → 手番終了で開く → 自領 8 が再暗転し、視界外で B が占領しても旧スナップショットのまま →
//                      再接近（手番終了）で最新へ更新 → T3 の VP 決着で全公開（f6_mbt の redarkenTest と同じ手順）。
//     - sightStep:     戦闘技術 → B1 が未探索の 3 に来て1歩外で見える → 丘 1 の A1 が歩く前に距離2の 3 を撃つ → B1 が 4 へ離れて見えなくなる
//                      （f6_mbt の unitSightTest と同じ手順）。
//     - seaStep:       航海技術 → A1 が 8・4 を経て T3 に海 5 へ出る → B の T3 の手番中、海上で未移動の A1 の周囲（B の首都 11・10）が
//                      A の視界に入る（未移動部隊の隣接1マスの規則が、自領の周囲で覆えずに効く唯一の場面）。
//     - compositeStep: ADR-M5a-01 の補完。T1 の A と B がそれぞれ同じ手番で 徴兵（首都と隣接がふさがって不発）→ 追加研究（A は通常、
//                      B はファンブル）→ 技術の解禁（A は戦闘と航海、B は戦闘と内政。戦闘は首都の自動防衛を伴う）を混ぜる。T2 の A が
//                      中世技術を解禁して即時 ScienceVictory（決着の全公開）。
//     - skirmishStep:  実行できる引数だけに絞った移動・近接・長距離・建設・解禁・追加研究・徴兵を無作為に選ぶ（手番終了は攻撃も移動もできないときだけ）。
//   f6_fog_mbt_nofog  同じ定数で FOG_ENABLED = false（霧なしの比較インスタンス、M5a-06 の境界）。機械の step をそのまま使う。
// mbt::actionTaken は PlanMove などの名前になるので、照合側（tests/mbt/f5-replay-runner.ts の ACTION_ALIASES）が機械の操作名へ読み替える。
// nondet の名前（id・dst・target・crit・kind・tech・fumble）は機械と同じにして、照合側が同じ読み方で引数を取り出せるようにする。
module f6_fog_mbt {
  import f5_types.* from "../../../formal/f5_tech_ranged"
  import f5_rules.* from "../../../formal/f5_tech_ranged"
  import f6_types.* from "../../../formal/f6_hybrid_fog"
  import f6_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 3, PLOTTABLE = UNIT_IDS, RECRUITERS = PLAYERS, UNLOCKERS = PLAYERS, UNLOCKABLE = TECH_IDS,
    RESEARCHERS = PLAYERS, TRACK_SNAPSHOT = true, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = true,
    ALLOW_FUMBLE = true, CFG = F6_MODEL_CONFIG, FOG_ENABLED = true, FOG_BUG = NoBug,
  ).* from "../../../formal/f6_hybrid_fog"

  // ===== 台本 =====

  // 台本の1手。kind は "move" | "ranged" | "recruit" | "unlock" | "research" | "end"。
  type Plan = { kind: str, unit: UnitId, tile: TileId, tech: TechId, fumble: bool }

  pure val END_PLAN: Plan = { kind: "end", unit: NO_UNIT, tile: OFF_BOARD, tech: NO_TECH, fumble: false }
  pure def mv(u: UnitId, t: TileId): Plan = { ...END_PLAN, kind: "move", unit: u, tile: t }
  pure def rg(u: UnitId, t: TileId): Plan = { ...END_PLAN, kind: "ranged", unit: u, tile: t }
  pure def ul(tech: TechId): Plan = { ...END_PLAN, kind: "unlock", tech: tech }
  pure def rs(fumble: bool): Plan = { ...END_PLAN, kind: "research", fumble: fumble }
  pure val RC: Plan = { ...END_PLAN, kind: "recruit" }

  def has(p: PlayerId, tech: TechId): bool = techs.get(p).contains(tech)
  def at(id: UnitId, t: TileId): bool = isAt(units.get(id), t)
  def ready(id: UnitId): bool = isReady(units.get(id))
  def on(t: int, p: PlayerId): bool = turn == t and activePlayer == p

  // 再暗転: T1 A: A1 1→7→8（8 は通過マスとして晴れるが 3・9 は開かない）→ 手番終了で 8 の周囲が開く。T1 B: B1 10→4→3。
  //   T2 A: A1 8→7→1（8 は A の自領のまま視界外へ）。T2 B: B1 3→8 → 手番終了で 8 を占領（A のスナップショットは旧所有者 A のまま）。
  //   T3 A: A1 1→7 → 手番終了で 8 が再び Visible になり、所有者 B へ更新される。以後は手番終了だけで、T3 の B 手番末に VP 決着。
  def planRedark: Plan =
    if (on(1, "A")) { if (at("A1", 1) and ready("A1")) mv("A1", 7) else if (at("A1", 7)) mv("A1", 8) else END_PLAN }
    else if (on(1, "B")) { if (at("B1", 10)) mv("B1", 4) else if (at("B1", 4)) mv("B1", 3) else END_PLAN }
    else if (on(2, "A")) { if (at("A1", 8) and ready("A1")) mv("A1", 7) else if (at("A1", 7) and not(ready("A1"))) mv("A1", 1) else END_PLAN }
    else if (on(2, "B")) { if (at("B1", 3) and ready("B1")) mv("B1", 8) else END_PLAN }
    else if (on(3, "A")) { if (at("A1", 1) and ready("A1")) mv("A1", 7) else END_PLAN }
    else END_PLAN

  // 1歩外の視認と歩く前の長距離: T1 A: 戦闘技術（首都 0 に防衛施設）。T1 B: B1 10→4→3（A の未探索マス 3 の上で見える）。
  //   T2 A: 丘 1 の A1 が山 2 越しに 3 を撃つ（B1 は HP1）。T2 B: B1 3→4（A から見えなくなる）。以後は手番終了だけ。
  def planSight: Plan =
    if (on(1, "A")) { if (not(has("A", "Combat"))) ul("Combat") else END_PLAN }
    else if (on(1, "B")) { if (at("B1", 10)) mv("B1", 4) else if (at("B1", 4)) mv("B1", 3) else END_PLAN }
    else if (on(2, "A")) { if (ready("A1") and at("A1", 1) and at("B1", 3)) rg("A1", 3) else END_PLAN }
    else if (on(2, "B")) { if (at("B1", 3) and ready("B1")) mv("B1", 4) else END_PLAN }
    else END_PLAN

  // 海上の未移動部隊の視界（M5a-03 の ②）: 未移動の部隊は自領の陸か海にしかいない（P5-03）ので、自領の周囲で覆えないのは海上の部隊だけ。
  //   T1 A: 航海技術 → A1 1→7→8。T2 A: A1 8→3→4。T3 A: A1 4→海 5 → 手番終了。B の T3 の手番中、A1 は海 5 で未移動になり、
  //   その周囲（B の首都 11 と 10）が A の視界に入る（自領の周囲には入らないマス）。B は手番終了だけで、T3 の B 手番末に VP 決着。
  def planSea: Plan =
    if (on(1, "A")) {
      if (not(has("A", "Navigation"))) ul("Navigation") else if (at("A1", 1) and ready("A1")) mv("A1", 7) else if (at("A1", 7)) mv("A1", 8) else END_PLAN
    }
    else if (on(2, "A")) { if (at("A1", 8) and ready("A1")) mv("A1", 3) else if (at("A1", 3)) mv("A1", 4) else END_PLAN }
    else if (on(3, "A")) { if (at("A1", 4) and ready("A1")) mv("A1", 5) else END_PLAN }
    else END_PLAN

  // ADR-M5a-01 の複合手番（行動枠は初期資金 4 で3枠）:
  //   T1 A: 徴兵（首都 0 と隣接 1 がふさがり不発。資金 +2・科学 +2）→ 追加研究（通常 +4）→ 戦闘技術（首都の自動防衛）→ 航海技術。
  //   T1 B: 徴兵（首都 11 と隣接 10 がふさがり不発）→ 追加研究（ファンブル +2）→ 戦闘技術（首都の自動防衛）→ 内政技術。
  //   T2 A: 先行2系統がそろったので中世技術を解禁し、即時 ScienceVictory（科学が足りなければ追加研究してから）。
  def planComposite(p: PlayerId, fumble: bool, second: TechId): Plan =
    if (remainingSlots == maxSlotsThisTurn) RC
    else if (remainingSlots == maxSlotsThisTurn - 1) rs(fumble)
    else if (not(has(p, "Combat"))) ul("Combat")
    else if (not(has(p, second))) ul(second)
    else END_PLAN
  def planCompositeAll: Plan =
    if (on(1, "A")) planComposite("A", false, "Navigation")
    else if (on(1, "B")) planComposite("B", true, "Domestic")
    else if (on(2, "A")) { if (science.get("A") < CFG.medievalTechCost) rs(false) else ul("Medieval") }
    else END_PLAN

  // 台本の1手を、値域1点の nondet（機械と同じ名前）で実行する。
  action PlanMove(p: Plan): bool = all {
    p.kind == "move",
    { nondet id = Set(p.unit).oneOf() nondet dst = Set(p.tile).oneOf() stepMoveWith(id, dst) },
  }
  action PlanRanged(p: Plan): bool = all {
    p.kind == "ranged",
    { nondet id = Set(p.unit).oneOf() nondet target = Set(p.tile).oneOf() rangedAttackWith(id, target) },
  }
  action PlanRecruit(p: Plan): bool = all { p.kind == "recruit", recruitAct }
  action PlanUnlock(p: Plan): bool = all { p.kind == "unlock", { nondet tech = Set(p.tech).oneOf() unlockWith(tech) } }
  action PlanResearch(p: Plan): bool = all { p.kind == "research", { nondet fumble = Set(p.fumble).oneOf() researchWith(fumble) } }
  action PlanEnd(p: Plan): bool = all { p.kind == "end", EndPlayerTurn }

  // 台本の各操作は進行中だけ有効（機械の操作の前提）で、決着後は stayFinished だけが有効になる。
  action scripted(p: Plan): bool = any { PlanMove(p), PlanRanged(p), PlanRecruit(p), PlanUnlock(p), PlanResearch(p), PlanEnd(p), stayFinished }

  action redarkStep = scripted(planRedark)
  action sightStep = scripted(planSight)
  action seaStep = scripted(planSea)
  action compositeStep = scripted(planCompositeAll)

  // ===== 探索 step（無作為） =====

  def movable(id: UnitId, dst: TileId): bool =
    and { canAct(id), canStepMove(CFG, G, techs.get(activePlayer), units, activePlayer, remainingSlots, id, dst) }
  def meleeable(id: UnitId, target: TileId): bool =
    and { canAct(id), canMeleeAttack(CFG, G, techs.get(activePlayer), units, activePlayer, remainingSlots, id, target) }
  def rangeable(id: UnitId, target: TileId): bool = and {
    canAct(id), units.get(id).owner == activePlayer, isReady(units.get(id)), remainingSlots >= 1,
    not(CFG.rangedRequiresCombatTech) or techs.get(activePlayer).contains("Combat"),
    atRange2(ADJ, units.get(id).pos, target), hasEnemyAt(units, activePlayer, target),
  }
  def buildable(id: UnitId, k: FacilityKind): bool = and {
    canAct(id), units.get(id).owner == activePlayer, isReady(units.get(id)), remainingSlots >= 1,
    k != DefenseFacility or not(CFG.defenseRequiresCombatTech) or techs.get(activePlayer).contains("Combat"),
    LANDS.contains(units.get(id).pos), tiles.get(units.get(id).pos).owner == Some(activePlayer),
    not(hasFacility(tiles.get(units.get(id).pos), k)), treasury.get(activePlayer) >= facilityCost(CFG, k),
  }
  def unlockable(tech: TechId): bool = and {
    status == Playing, not(techs.get(activePlayer).contains(tech)), science.get(activePlayer) >= techCost(CFG, tech),
    tech != "Medieval" or prereqCount(techs.get(activePlayer)) >= CFG.medievalRequiredTechs,
  }
  def attackAvailable: bool = PLOTTABLE.exists(id => G.tiles.exists(t => meleeable(id, t) or rangeable(id, t)))
  def moveAvailable: bool = PLOTTABLE.exists(id => G.tiles.exists(t => movable(id, t)))

  action SkirmishMove = {
    nondet id = PLOTTABLE.filter(id => G.tiles.exists(t => movable(id, t))).oneOf()
    nondet dst = G.tiles.filter(t => movable(id, t)).oneOf()
    stepMoveWith(id, dst)
  }
  action SkirmishMelee = {
    nondet id = PLOTTABLE.filter(id => G.tiles.exists(t => meleeable(id, t))).oneOf()
    nondet target = G.tiles.filter(t => meleeable(id, t)).oneOf()
    nondet crit = critChoices.oneOf()
    meleeAttackWith(id, target, crit)
  }
  action SkirmishRanged = {
    nondet id = PLOTTABLE.filter(id => G.tiles.exists(t => rangeable(id, t))).oneOf()
    nondet target = G.tiles.filter(t => rangeable(id, t)).oneOf()
    rangedAttackWith(id, target)
  }
  action SkirmishBuild = {
    nondet id = PLOTTABLE.filter(id => FACILITY_KINDS.exists(k => buildable(id, k))).oneOf()
    nondet kind = FACILITY_KINDS.filter(k => buildable(id, k)).oneOf()
    buildWith(id, kind)
  }
  action SkirmishUnlock = {
    nondet tech = TECH_IDS.filter(t => unlockable(t)).oneOf()
    unlockWith(tech)
  }
  action SkirmishResearch = {
    nondet fumble = fumbleChoices.oneOf()
    researchWith(fumble)
  }
  action SkirmishEnd = all { not(attackAvailable), not(moveAvailable), EndPlayerTurn }

  action skirmishStep = any {
    SkirmishMove, SkirmishMelee, SkirmishRanged, SkirmishBuild, SkirmishUnlock, SkirmishResearch, Recruit, SkirmishEnd, stayFinished,
  }
}

// 霧なしの比較インスタンス（FOG_ENABLED = false）。f6_mbt と同じ定数で、機械の step（全操作）をそのまま使う。
module f6_fog_mbt_nofog {
  import f5_types.* from "../../../formal/f5_tech_ranged"
  import f5_rules.* from "../../../formal/f5_tech_ranged"
  import f6_types.* from "../../../formal/f6_hybrid_fog"
  import f6_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 3, PLOTTABLE = UNIT_IDS, RECRUITERS = PLAYERS, UNLOCKERS = PLAYERS, UNLOCKABLE = TECH_IDS,
    RESEARCHERS = PLAYERS, TRACK_SNAPSHOT = true, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = true,
    ALLOW_FUMBLE = true, CFG = F6_MODEL_CONFIG, FOG_ENABLED = false, FOG_BUG = NoBug,
  ).* from "../../../formal/f6_hybrid_fog"
}
