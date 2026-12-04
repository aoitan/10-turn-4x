// M5c-T03 の補完トレース用（formal/f7_ruins_choice.qnt・formal/f5_tech_ranged.qnt は変えずに import する）。quint run --mbt 専用
// （TLC・TLA+ 変換はしない。ADR-M5c-01: インスタンスを足すと型表が TLA+ 変換の上限に近づくため、このファイルのインスタンスは3つに抑える）。
//
// f7_mbt の素のランダム実行では、移動の nondet（部隊 × 全マス）がほとんど外れて手番終了・解禁・追加研究に偏り、遺跡の初回領有から
// 選択フェーズに入る場面、とくに同一手番の2遺跡の連続選択・残り行動枠0での選択・相手側の phase と保留の秘匿・探索済みの遺跡の再領有・
// 技術や徴兵と選択フェーズの混在・選択の後の決着が起きにくい。そこで、機械の操作（stepMoveWith・meleeAttackWith・rangedAttackWith・
// buildWith・Recruit・unlockWith・researchWith・EndPlayerTurn・chooseWith・stayFinished）をそのまま使い、nondet の値域だけを絞った
// ガイド付き step を定義する。f7_mbt と同じ定数の f7_machine を import するので、どの step も f7_mbt の step の部分関係であり、
// 生成したトレースは f7_mbt で到達可能（TS コアとの照合にそのまま使える）。
//
// モジュール:
//   f7_choice_mbt           f7_mbt と同じ定数（霧あり・選択あり）。台本 step 3本と探索 step 1本。
//     - multiStep:     T1 A: A1 1→7・A0 0→1。T2 A: A1 7→8→3・A0 1→7→8、資金があれば追加研究で行動枠を使い切ってから手番終了 →
//                      キューは部隊 ID の標準順（A0@8 → A1@3）。1件目の選択の後も手番は A・行動枠不変、2件目で ②〜⑧ を完遂する
//                      （この経路では ⑥ で A の経済勝利になり、選択の後の決着で全公開になる）。
//     - recaptureStep: T1 A: A1 1→7→8 で遺跡 8 を選択。T1 B: B1 10→4→3 で遺跡 3 を選択（霧ありで A からは B の選択フェーズが見えない）。
//                      T2 A: A1 8→7。T2 B: B1 3→8 で探索済みの遺跡 8 を奪う（再提示・再報酬なし）。以後は手番終了だけで T3 の VP 決着。
//     - mixedStep:     T1 の A と B がそれぞれ 徴兵（首都と隣接がふさがって不発）→ 戦闘技術の解禁（首都の自動防衛）→ 2歩で遺跡へ →
//                      行動枠0で手番終了 → 選択フェーズ → 報酬選択（技術・徴兵と選択フェーズの同一手番の混在・行動枠0の選択）。
//                      T2 A: A1 が 8 から 3 の B1 を近接攻撃（会心なし）。以後は手番終了だけで T3 の VP 決着。
//     - skirmishStep:  実行できる引数だけに絞った移動・近接・長距離・建設・解禁・追加研究・徴兵・報酬選択を無作為に選ぶ（手番終了は
//                      攻撃も移動もできないときだけ）。
//   f7_choice_mbt_nofog     同じ定数で FOG_ENABLED = false（霧なしの境界）。台本 publicStep（A1 1→7→8 で選択フェーズ。相手側にも phase と
//                           候補が公開される）と、機械の step。
//   f7_choice_mbt_nochoice  同じ定数で RUINS_CHOICE_ENABLED = false（選択なしの後方互換の境界）。台本 immediateStep（recaptureStep と同じ
//                           移動で、遺跡は手番終了で即時に探索済み・報酬加算・手番交代）と、機械の step。
// mbt::actionTaken は PlanMove・SkirmishChoose などの名前になるので、照合側（tests/mbt/f5-replay-runner.ts の ACTION_ALIASES と
// tests/mbt/f7-replay-runner.ts の F7_ACTION_ALIASES）が機械の操作名へ読み替える。nondet の名前（id・dst・target・crit・kind・tech・
// fumble・choiceIndex）は機械と同じにして、照合側が同じ読み方で引数を取り出せるようにする。
module f7_choice_mbt {
  import f5_types.* from "../../../formal/f5_tech_ranged"
  import f5_rules.* from "../../../formal/f5_tech_ranged"
  import f7_types.* from "../../../formal/f7_ruins_choice"
  import f7_rules.* from "../../../formal/f7_ruins_choice"
  import f7_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 3, PLOTTABLE = UNIT_IDS, RECRUITERS = PLAYERS, UNLOCKERS = PLAYERS, UNLOCKABLE = TECH_IDS,
    RESEARCHERS = PLAYERS, TRACK_SNAPSHOT = true, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = true,
    ALLOW_FUMBLE = true, CFG = F7_MODEL_CONFIG, FOG_ENABLED = true, RUINS_CHOICE_ENABLED = true, RUINS_CANDIDATE_COUNT = 1,
  ).* from "../../../formal/f7_ruins_choice"

  // ===== 台本 =====

  // 台本の1手。kind は "move" | "melee" | "recruit" | "unlock" | "research" | "end"。
  type Plan = { kind: str, unit: UnitId, tile: TileId, tech: TechId, fumble: bool }

  pure val END_PLAN: Plan = { kind: "end", unit: NO_UNIT, tile: OFF_BOARD, tech: NO_TECH, fumble: false }
  pure def mv(u: UnitId, t: TileId): Plan = { ...END_PLAN, kind: "move", unit: u, tile: t }
  pure def ml(u: UnitId, t: TileId): Plan = { ...END_PLAN, kind: "melee", unit: u, tile: t }
  pure def ul(tech: TechId): Plan = { ...END_PLAN, kind: "unlock", tech: tech }
  pure def rs(fumble: bool): Plan = { ...END_PLAN, kind: "research", fumble: fumble }
  pure val RC: Plan = { ...END_PLAN, kind: "recruit" }

  def has(p: PlayerId, tech: TechId): bool = techs.get(p).contains(tech)
  def at(id: UnitId, t: TileId): bool = isAt(units.get(id), t)
  def ready(id: UnitId): bool = isReady(units.get(id))
  def on(t: int, p: PlayerId): bool = turn == t and activePlayer == p
  def slot: bool = remainingSlots >= 1
  // 移動は、行動枠が残り、目的地が空いていて、部隊に移動力が残るときだけ（台本の手が無効で行き詰まらないように）。
  def canMv(id: UnitId, t: TileId): bool = canStepMove(CFG, G, techs.get(activePlayer), units, activePlayer, remainingSlots, id, t)
  def step2(id: UnitId, from: TileId, mid: TileId, dest: TileId): Plan =
    if (at(id, from) and canMv(id, mid)) mv(id, mid) else if (at(id, mid) and canMv(id, dest)) mv(id, dest) else END_PLAN
  def researchable(p: PlayerId): bool = and { slot, treasury.get(p) >= CFG.additionalResearchCost }

  // 同一手番の2遺跡（キューの標準順・行動枠を使い切ってからの連続選択・選択の後の決着）。
  def planMulti: Plan =
    if (on(1, "A")) {
      if (at("A1", 1) and canMv("A1", 7)) mv("A1", 7) else if (at("A0", 0) and canMv("A0", 1)) mv("A0", 1) else END_PLAN
    }
    else if (on(2, "A")) {
      if (at("A1", 7) and canMv("A1", 8)) mv("A1", 8)
      else if (at("A1", 8) and canMv("A1", 3)) mv("A1", 3)
      else if (at("A0", 1) and canMv("A0", 7)) mv("A0", 7)
      else if (at("A0", 7) and canMv("A0", 8)) mv("A0", 8)
      else if (at("A0", 8) and at("A1", 3) and researchable("A")) rs(false)
      else END_PLAN
    }
    else END_PLAN

  // 探索済みの遺跡の再領有（相手側の秘匿・再提示なし）。
  def planRecapture: Plan =
    if (on(1, "A")) step2("A1", 1, 7, 8)
    else if (on(1, "B")) step2("B1", 10, 4, 3)
    else if (on(2, "A")) { if (at("A1", 8) and canMv("A1", 7)) mv("A1", 7) else END_PLAN }
    else if (on(2, "B")) { if (at("B1", 3) and canMv("B1", 8)) mv("B1", 8) else END_PLAN }
    else END_PLAN

  // 技術・徴兵と選択フェーズの混在（行動枠0の選択）。
  def planMixedTurn(p: PlayerId, id: UnitId, from: TileId, mid: TileId, dest: TileId): Plan =
    if (remainingSlots == maxSlotsThisTurn and slot and treasury.get(p) >= CFG.recruitCost) RC
    else if (not(has(p, "Combat")) and science.get(p) >= techCost(CFG, "Combat")) ul("Combat")
    else step2(id, from, mid, dest)
  def planMixed: Plan =
    if (on(1, "A")) planMixedTurn("A", "A1", 1, 7, 8)
    else if (on(1, "B")) planMixedTurn("B", "B1", 10, 4, 3)
    else if (on(2, "A")) {
      if (and { at("A1", 8), at("B1", 3), canAct(NoF7Bug, "A1"),
        canMeleeAttack(CFG, G, techs.get(activePlayer), units, activePlayer, remainingSlots, "A1", 3) }) ml("A1", 3)
      else END_PLAN
    }
    else END_PLAN

  // 台本の1手を、値域1点の nondet（機械と同じ名前）で実行する。
  action PlanMove(p: Plan): bool = all {
    p.kind == "move",
    { nondet id = Set(p.unit).oneOf() nondet dst = Set(p.tile).oneOf() stepMoveWith(id, dst) },
  }
  action PlanMelee(p: Plan): bool = all {
    p.kind == "melee",
    { nondet id = Set(p.unit).oneOf() nondet target = Set(p.tile).oneOf() nondet crit = Set(false).oneOf() meleeAttackWith(id, target, crit) },
  }
  action PlanRecruit(p: Plan): bool = all { p.kind == "recruit", Recruit }
  action PlanUnlock(p: Plan): bool = all { p.kind == "unlock", { nondet tech = Set(p.tech).oneOf() unlockWith(tech) } }
  action PlanResearch(p: Plan): bool = all { p.kind == "research", { nondet fumble = Set(p.fumble).oneOf() researchWith(fumble) } }
  action PlanEnd(p: Plan): bool = all { p.kind == "end", EndPlayerTurn }
  // 選択フェーズでは、台本に関係なく候補0を選ぶ（選択フェーズでは他の操作がすべて拒否されるので、これだけが有効になる）。
  action PlanChoose = all { f7Phase == F7RuinsRewardChoice, { nondet choiceIndex = Set(0).oneOf() chooseWith(choiceIndex) } }

  // 台本の各操作は進行中だけ有効（機械の操作の前提）で、決着後は stayFinished だけが有効になる。
  action scripted(p: Plan): bool = any {
    PlanMove(p), PlanMelee(p), PlanRecruit(p), PlanUnlock(p), PlanResearch(p), PlanEnd(p), PlanChoose, stayFinished,
  }

  action multiStep = scripted(planMulti)
  action recaptureStep = scripted(planRecapture)
  action mixedStep = scripted(planMixed)

  // ===== 探索 step（無作為） =====

  def movable(id: UnitId, dst: TileId): bool = and { canAct(NoF7Bug, id), canMv(id, dst) }
  def meleeable(id: UnitId, target: TileId): bool =
    and { canAct(NoF7Bug, id), canMeleeAttack(CFG, G, techs.get(activePlayer), units, activePlayer, remainingSlots, id, target) }
  def rangeable(id: UnitId, target: TileId): bool = and {
    canAct(NoF7Bug, id), units.get(id).owner == activePlayer, isReady(units.get(id)), slot,
    not(CFG.rangedRequiresCombatTech) or techs.get(activePlayer).contains("Combat"),
    atRange2(ADJ, units.get(id).pos, target), hasEnemyAt(units, activePlayer, target),
  }
  def buildable(id: UnitId, k: FacilityKind): bool = and {
    canAct(NoF7Bug, id), units.get(id).owner == activePlayer, isReady(units.get(id)), slot,
    k != DefenseFacility or not(CFG.defenseRequiresCombatTech) or techs.get(activePlayer).contains("Combat"),
    LANDS.contains(units.get(id).pos), tiles.get(units.get(id).pos).owner == Some(activePlayer),
    not(hasFacility(tiles.get(units.get(id).pos), k)), treasury.get(activePlayer) >= facilityCost(CFG, k),
  }
  def unlockable(tech: TechId): bool = and {
    status == Playing, f7Phase == F7PlayerTurn, not(techs.get(activePlayer).contains(tech)),
    science.get(activePlayer) >= techCost(CFG, tech),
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
  action SkirmishRecruit = Recruit
  action SkirmishChoose = all { f7Phase == F7RuinsRewardChoice, { nondet choiceIndex = Set(0).oneOf() chooseWith(choiceIndex) } }
  action SkirmishEnd = all { not(attackAvailable), not(moveAvailable), EndPlayerTurn }

  action skirmishStep = any {
    SkirmishMove, SkirmishMelee, SkirmishRanged, SkirmishBuild, SkirmishUnlock, SkirmishResearch, SkirmishRecruit, SkirmishChoose,
    SkirmishEnd, stayFinished,
  }
}

// 霧なしの比較インスタンス（FOG_ENABLED = false）。f7_mbt と同じ定数で、台本 publicStep と機械の step（全操作）を使う。
module f7_choice_mbt_nofog {
  import f5_types.* from "../../../formal/f5_tech_ranged"
  import f5_rules.* from "../../../formal/f5_tech_ranged"
  import f7_types.* from "../../../formal/f7_ruins_choice"
  import f7_rules.* from "../../../formal/f7_ruins_choice"
  import f7_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 3, PLOTTABLE = UNIT_IDS, RECRUITERS = PLAYERS, UNLOCKERS = PLAYERS, UNLOCKABLE = TECH_IDS,
    RESEARCHERS = PLAYERS, TRACK_SNAPSHOT = true, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = true,
    ALLOW_FUMBLE = true, CFG = F7_MODEL_CONFIG, FOG_ENABLED = false, RUINS_CHOICE_ENABLED = true, RUINS_CANDIDATE_COUNT = 1,
  ).* from "../../../formal/f7_ruins_choice"

  def at(id: UnitId, t: TileId): bool = isAt(units.get(id), t)
  def canMv(id: UnitId, t: TileId): bool = canStepMove(CFG, G, techs.get(activePlayer), units, activePlayer, remainingSlots, id, t)

  // T1 A: A1 1→7→8 で選択フェーズ（相手 B の観測にも F7RuinsRewardChoice と候補が載る）→ 選択。以後は手番終了だけで T3 の VP 決着。
  action PlanMove = all {
    turn == 1, activePlayer == "A",
    {
      nondet id = Set("A1").oneOf()
      nondet dst = Set(if (at("A1", 1)) 7 else 8).oneOf()
      all { at("A1", 1) or at("A1", 7), canMv(id, dst), stepMoveWith(id, dst) }
    },
  }
  action PlanChoose = all { f7Phase == F7RuinsRewardChoice, { nondet choiceIndex = Set(0).oneOf() chooseWith(choiceIndex) } }
  action PlanEnd = all {
    not(turn == 1 and activePlayer == "A" and ((at("A1", 1) and canMv("A1", 7)) or (at("A1", 7) and canMv("A1", 8)))),
    EndPlayerTurn,
  }
  action publicStep = any { PlanMove, PlanChoose, PlanEnd, stayFinished }
}

// 選択なしの比較インスタンス（RUINS_CHOICE_ENABLED = false、M5A_RULE_CONFIG 相当の後方互換）。台本 immediateStep と機械の step を使う。
module f7_choice_mbt_nochoice {
  import f5_types.* from "../../../formal/f5_tech_ranged"
  import f5_rules.* from "../../../formal/f5_tech_ranged"
  import f7_types.* from "../../../formal/f7_ruins_choice"
  import f7_rules.* from "../../../formal/f7_ruins_choice"
  import f7_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 3, PLOTTABLE = UNIT_IDS, RECRUITERS = PLAYERS, UNLOCKERS = PLAYERS, UNLOCKABLE = TECH_IDS,
    RESEARCHERS = PLAYERS, TRACK_SNAPSHOT = true, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = true,
    ALLOW_FUMBLE = true, CFG = F7_MODEL_CONFIG, FOG_ENABLED = true, RUINS_CHOICE_ENABLED = false, RUINS_CANDIDATE_COUNT = 1,
  ).* from "../../../formal/f7_ruins_choice"

  def at(id: UnitId, t: TileId): bool = isAt(units.get(id), t)
  def on(t: int, p: PlayerId): bool = turn == t and activePlayer == p
  def canMv(id: UnitId, t: TileId): bool = canStepMove(CFG, G, techs.get(activePlayer), units, activePlayer, remainingSlots, id, t)

  // recaptureStep と同じ移動（T1 A: A1 1→7→8、T1 B: B1 10→4→3、T2 A: A1 8→7、T2 B: B1 3→8）。遺跡は手番終了で即時に探索済みになる。
  type Mv = { ok: bool, unit: UnitId, tile: TileId }
  pure val NO_MV: Mv = { ok: false, unit: NO_UNIT, tile: OFF_BOARD }
  def tryMv(id: UnitId, from: TileId, dest: TileId): Mv = if (at(id, from) and canMv(id, dest)) { ok: true, unit: id, tile: dest } else NO_MV
  def orElse(a: Mv, b: Mv): Mv = if (a.ok) a else b
  def plan: Mv =
    if (on(1, "A")) orElse(tryMv("A1", 1, 7), tryMv("A1", 7, 8))
    else if (on(1, "B")) orElse(tryMv("B1", 10, 4), tryMv("B1", 4, 3))
    else if (on(2, "A")) tryMv("A1", 8, 7)
    else if (on(2, "B")) tryMv("B1", 3, 8)
    else NO_MV

  action PlanMove = all { plan.ok, { nondet id = Set(plan.unit).oneOf() nondet dst = Set(plan.tile).oneOf() stepMoveWith(id, dst) } }
  action PlanEnd = all { not(plan.ok), EndPlayerTurn }
  action immediateStep = any { PlanMove, PlanEnd, stayFinished }
}
