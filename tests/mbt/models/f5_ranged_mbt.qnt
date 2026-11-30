// M4b-T03 の補完トレース用（formal/f5_tech_ranged.qnt は変えずに import する）。
//
// f5_mbt の素のランダム実行では、StepMove・MeleeAttack・RangedAttack の nondet（部隊 × 全マス）がほとんど外れて手番終了・解禁・追加研究に偏り、
// 戦闘（特に長距離反撃・致死反撃）・航路化・内政の +1・中世の科学勝利が起きにくい（M4b-T01-report.md §8: 600本で長距離 31 回）。
// そこで、機械の操作（stepMoveWith・meleeAttackWith・rangedAttackWith・buildWith・recruitAct・unlockWith・researchWith・EndPlayerTurn・stayFinished）を
// そのまま使い、nondet の値域だけを絞ったガイド付き step を定義する。f5_mbt と同じ定数の f5_machine を import するので、どの step も f5_mbt の
// step の部分関係であり、生成したトレースは f5_mbt で到達可能（TS コアとの照合にそのまま使える）。
//
// 2種類の step を置く:
//   - 台本 step（lethalStep・counterStep・minDamageStep・navigationStep・domesticStep・spreadStep・medievalStep）: 状態から次の1手を決める台本 plan* を
//     持ち、その1手だけを値域1点の nondet で実行する（決定的。M4b の事象を確実に1回ずつ起こす）。台本が尽きたら手番終了、決着後は stayFinished。
//   - 探索 step（skirmishStep）: 実行できる引数だけに絞った移動・近接・長距離・建設・解禁・追加研究・徴兵を無作為に選ぶ。手番終了は、
//     攻撃も移動もできないときだけ。
// mbt::actionTaken は PlanMove などの名前になるので、照合側（tests/mbt/f5-replay-runner.ts）が機械の操作名へ読み替える。
// nondet の名前（id・dst・target・crit・kind・tech・fumble）は機械と同じにして、照合側が同じ読み方で引数を取り出せるようにする。
module f5_ranged_mbt {
  import f5_types.* from "../../../formal/f5_tech_ranged"
  import f5_rules.* from "../../../formal/f5_tech_ranged"
  import f5_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 3, PLOTTABLE = UNIT_IDS, RECRUITERS = PLAYERS, UNLOCKERS = PLAYERS, UNLOCKABLE = TECH_IDS,
    RESEARCHERS = PLAYERS, TRACK_SNAPSHOT = true, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = true,
    ALLOW_FUMBLE = true, CFG = F5_MODEL_CONFIG,
  ).* from "../../../formal/f5_tech_ranged"

  // ===== 台本 =====

  // 台本の1手。kind は "move" | "melee" | "ranged" | "build" | "unlock" | "research" | "end"。
  type Plan = { kind: str, unit: UnitId, tile: TileId, facility: FacilityKind, tech: TechId, fumble: bool }

  pure val END_PLAN: Plan = { kind: "end", unit: NO_UNIT, tile: OFF_BOARD, facility: NoFacility, tech: NO_TECH, fumble: false }
  pure def mv(u: UnitId, t: TileId): Plan = { ...END_PLAN, kind: "move", unit: u, tile: t }
  pure def rg(u: UnitId, t: TileId): Plan = { ...END_PLAN, kind: "ranged", unit: u, tile: t }
  pure def bd(u: UnitId, k: FacilityKind): Plan = { ...END_PLAN, kind: "build", unit: u, facility: k }
  pure def ul(tech: TechId): Plan = { ...END_PLAN, kind: "unlock", tech: tech }
  pure def rs(fumble: bool): Plan = { ...END_PLAN, kind: "research", fumble: fumble }

  def has(p: PlayerId, tech: TechId): bool = techs.get(p).contains(tech)
  def at(id: UnitId, t: TileId): bool = isAt(units.get(id), t)
  def ready(id: UnitId): bool = isReady(units.get(id))
  def on(t: int, p: PlayerId): bool = turn == t and activePlayer == p

  // 致死の長距離反撃（f5_mbt の lethalRangedCounterTest と同じ手順）:
  //   T1 A: 戦闘技術（首都 0 に防衛施設）→ 丘 1 の A1 が防衛施設を建てる。T1 B: B1 10→4→3（遺跡を探索）。
  //   T2 A: 丘 1 の A1 が山 2 越しに 3 を撃つ（+1 で 3、B1 は HP1）。
  //   T2 B: 戦闘技術がない状態（防衛施設の建設・長距離攻撃の拒否境界）から戦闘技術を解禁し、B1 が防衛施設のある 1 を撃つ（先制1・反撃2 で B1 消滅）。
  //   以後は手番終了だけ。T3 の B 手番末に技術 VP（両者とも戦闘技術）を含む正式 VP 決着。
  def planLethal: Plan =
    if (on(1, "A")) { if (not(has("A", "Combat"))) ul("Combat") else if (not(tiles.get(1).defenseFacility)) bd("A1", DefenseFacility) else END_PLAN }
    else if (on(1, "B")) { if (at("B1", 10)) mv("B1", 4) else if (at("B1", 4)) mv("B1", 3) else END_PLAN }
    else if (on(2, "A")) { if (ready("A1") and at("B1", 3)) rg("A1", 3) else END_PLAN }
    else if (on(2, "B")) { if (not(has("B", "Combat"))) ul("Combat") else if (ready("B1") and at("A1", 1)) rg("B1", 1) else END_PLAN }
    else END_PLAN

  // 防衛施設の長距離反撃（双方被弾）と長距離の撃破（進入なし）: f5_mbt の rangedCounterTest の後に、T3 A の A1 が HP2 の B1 を撃破する。
  def planCounter: Plan =
    if (on(1, "A")) { if (not(has("A", "Combat"))) ul("Combat") else if (not(tiles.get(1).defenseFacility)) bd("A1", DefenseFacility) else END_PLAN }
    else if (on(1, "B")) { if (at("B1", 10)) mv("B1", 4) else if (at("B1", 4)) mv("B1", 3) else END_PLAN }
    else if (on(2, "B")) { if (not(has("B", "Combat"))) ul("Combat") else if (ready("B1") and at("A1", 1)) rg("B1", 1) else END_PLAN }
    else if (on(3, "A")) { if (ready("A1") and at("B1", 3)) rg("A1", 3) else END_PLAN }
    else END_PLAN

  // 長距離の最低1ダメージ: B1 が森 4 に防衛施設を建て、丘でない 8 の A1 が撃つ（2 − 森 1 − 防衛施設 1 = 0 → 最低 1、反撃 2）。
  //   T1 A: 戦闘技術 → A1 1→7→8。T1 B: 戦闘技術 → B1 10→4。T2 B: 4 の B1 が防衛施設。T3 A: 8 の A1 が 4 を撃つ。
  def planMinDamage: Plan =
    if (on(1, "A")) {
      if (not(has("A", "Combat"))) ul("Combat") else if (at("A1", 1) and ready("A1")) mv("A1", 7) else if (at("A1", 7)) mv("A1", 8) else END_PLAN
    }
    else if (on(1, "B")) { if (not(has("B", "Combat"))) ul("Combat") else if (at("B1", 10) and ready("B1")) mv("B1", 4) else END_PLAN }
    else if (on(2, "B")) { if (at("B1", 4) and not(tiles.get(4).defenseFacility)) bd("B1", DefenseFacility) else END_PLAN }
    else if (on(3, "A")) { if (ready("A1") and at("A1", 8) and at("B1", 4)) rg("A1", 4) else END_PLAN }
    else END_PLAN

  // 航海: 解禁 → A0 0→6（海）→7、A1 1→0→6（海 6 の通行が累計2回で航路）。7 は航路 6 経由で首都に補給接続する。
  // T2 A: 海 6 の A1 が 5 へは行けない（隣接しない）ので 6→1 へ戻る。航海技術は T3 の B へ伝播する。
  def planNavigation: Plan =
    if (on(1, "A")) {
      if (not(has("A", "Navigation"))) ul("Navigation")
      else if (at("A0", 0) and ready("A0")) mv("A0", 6)
      else if (at("A0", 6)) mv("A0", 7)
      else if (at("A1", 1) and ready("A1") and at("A0", 7)) mv("A1", 0)
      else if (at("A1", 0) and units.get("A1").mp == 1) mv("A1", 6)
      else END_PLAN
    }
    else if (on(2, "A")) { if (at("A1", 6) and ready("A1")) mv("A1", 1) else END_PLAN }
    else END_PLAN

  // 内政: T1 A の A1 が経済施設 → 内政技術 → 手番終了で経済施設 +1。T2 A の A0 が首都に科学施設 → 手番終了で科学施設 +1。
  // 内政技術は T3 の B の手番開始で伝播する（世界初解禁 T1 + 2）。
  def planDomestic: Plan =
    if (on(1, "A")) {
      if (not(tiles.get(1).economicFacility)) bd("A1", EconomicFacility) else if (not(has("A", "Domestic"))) ul("Domestic") else END_PLAN
    }
    else if (on(2, "A")) { if (not(tiles.get(0).scienceFacility)) bd("A0", ScienceFacility) else END_PLAN }
    else END_PLAN

  // 伝播: A が T1 に戦闘技術を解禁し、以後は手番終了だけ。T3 の B の手番開始で B に伝播し、B の首都 11 に防衛施設が付く。
  // T3 の B 手番末に、技術 VP（両者とも戦闘技術）と首都の防衛施設の施設 VP を含む正式 VP 決着。
  def planSpread: Plan = if (on(1, "A") and not(has("A", "Combat"))) ul("Combat") else END_PLAN

  // 中世の科学勝利: T1 A は追加研究（通常 +4）→ 戦闘技術 → 航海技術。T2 A は追加研究（ファンブル +2）→ 中世技術で即時 ScienceVictory。
  def planMedieval: Plan =
    if (on(1, "A")) {
      if (techs.get("A") == Set() and remainingSlots == maxSlotsThisTurn) rs(false)
      else if (not(has("A", "Combat"))) ul("Combat")
      else if (not(has("A", "Navigation"))) ul("Navigation")
      else END_PLAN
    }
    else if (on(2, "A")) { if (science.get("A") < CFG.medievalTechCost) rs(true) else ul("Medieval") }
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
  action PlanBuild(p: Plan): bool = all {
    p.kind == "build",
    { nondet id = Set(p.unit).oneOf() nondet kind = Set(p.facility).oneOf() buildWith(id, kind) },
  }
  action PlanUnlock(p: Plan): bool = all { p.kind == "unlock", { nondet tech = Set(p.tech).oneOf() unlockWith(tech) } }
  action PlanResearch(p: Plan): bool = all { p.kind == "research", { nondet fumble = Set(p.fumble).oneOf() researchWith(fumble) } }
  action PlanEnd(p: Plan): bool = all { p.kind == "end", EndPlayerTurn }

  // 台本の各操作は進行中だけ有効（機械の操作の前提）で、決着後は stayFinished だけが有効になる。
  action scripted(p: Plan): bool = any { PlanMove(p), PlanRanged(p), PlanBuild(p), PlanUnlock(p), PlanResearch(p), PlanEnd(p), stayFinished }

  action lethalStep = scripted(planLethal)
  action counterStep = scripted(planCounter)
  action minDamageStep = scripted(planMinDamage)
  action navigationStep = scripted(planNavigation)
  action domesticStep = scripted(planDomestic)
  action spreadStep = scripted(planSpread)
  action medievalStep = scripted(planMedieval)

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
