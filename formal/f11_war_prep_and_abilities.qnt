// M16 F11（案A: 対局ルール中心）: 戦支度（warPrepBonus）の状態遷移と、戦支度・装備能力（playerAbilities）の霧非干渉モデル。
// 凍結された F0〜F8 および既存 F9・F10 には触れず、M16（Issue #5）固有の性質を独立に全探索検証する。
//
// 状態変数は整数・真偽値・文字列・レコード・リストのみで構成する（TLC JSON → ITF 変換を損失なく行うため）。
// 検証対象:
//   1. f11_war_prep_machine: 回復/戦支度の排他分岐・非累積上限1・自発攻撃（近接/長距離）でのみ発動/消費・
//      防御/反撃での非発動/非消費・ターン跨ぎ保持・撃破時消滅・forest_breaker（IgnoreTerrainDefense）合成。
//      手番（active）・行動済み（actedA/actedB）・配置（layout）を明示し、1手番1攻撃・手番交代での行動権の回復・
//      遺跡報酬が手番終了時（未探索の遺跡に立つ部隊の領有確定、resolveEndPlayerTurn ①）に選ばれて手番が交代することを
//      TS エンジンの規則（validation.ts・resolver.ts）に揃える。
//      撃破（hpA == 0 or hpB == 0）は厳格な終端で、終端では idle だけが有効（M16-A01-M02）。
//   2. f11_fog_machine: 進行中の敵戦支度秘匿・敵部隊の可視性と戦支度表示の分離・非視界の攻撃元イベントでの
//      warPrepBonus キー欠落・遺跡イベントの本人限定・公開装備能力（forest_breaker）の予測差・決着後開示（M16-A01-M03）。

// ===== 1. 戦支度の状態遷移と戦闘適用（+ forest_breaker 合成） =====
module f11_war_prep_machine {
  pure val MAX_HP = 4
  pure val BASE_MELEE = 3
  pure val BASE_RANGED = 2
  pure val FOREST_DEF = 1
  pure val RUINS_HEAL = 2
  pure val WAR_PREP_BONUS = 1
  pure val MAX_STEPS = 6
  pure val MAX_TURN = 3

  var turn: int
  var stepCount: int
  // 手番の勢力（"A" | "B"）。TS の activePlayer。
  var active: str
  // A0 がこの手番に攻撃済み（TS actedThisTurn。攻撃後は mp 0 で、同じ手番に再攻撃・遺跡への進入はできない）。
  var actedA: bool
  // B0 がこの手番に攻撃済み。
  var actedB: bool
  // 配置: "adjacent"（A0 #8・B0 #7 が隣接、近接のみ）| "range2"（A0 #0・B0 #7 が距離2、A の長距離のみ）。
  var layout: str
  var hpA: int
  var hpB: int
  var warPrepA: int
  var warPrepB: int
  var forestBreakerA: bool
  var targetForest: bool
  var ruinsGrantCount: int
  var lastAction: str
  var lastHeal: int
  var lastWarPrepGranted: int
  var lastFirstDamage: int
  var lastCounterDamage: int
  var lastWarPrepUsed: int
  var lastAtkWarPrepBefore: int
  var lastDefWarPrepBefore: int

  pure def minInt(a: int, b: int): int = if (a < b) a else b
  pure def maxInt(a: int, b: int): int = if (a > b) a else b

  // 実行中（撃破・手数上限・ターン上限のいずれでもない）。実行アクションはすべてこれを要求し、終端では idle だけが有効。
  val running = stepCount < MAX_STEPS and turn <= MAX_TURN and hpA > 0 and hpB > 0
  val defeated = hpA == 0 or hpB == 0

  action initWith(initHpA: int, initWpB: int, initBreaker: bool, initForest: bool, initLayout: str): bool = all {
    turn' = 1,
    stepCount' = 0,
    active' = "A",
    actedA' = false,
    actedB' = false,
    layout' = initLayout,
    hpA' = initHpA,
    hpB' = MAX_HP,
    warPrepA' = 0,
    warPrepB' = initWpB,
    forestBreakerA' = initBreaker,
    targetForest' = initForest,
    ruinsGrantCount' = 0,
    lastAction' = "Init",
    lastHeal' = 0,
    lastWarPrepGranted' = 0,
    lastFirstDamage' = 0,
    lastCounterDamage' = 0,
    lastWarPrepUsed' = 0,
    lastAtkWarPrepBefore' = 0,
    lastDefWarPrepBefore' = 0,
  }

  action init = all {
    nondet initHpA = Set(2, 4).oneOf()
    nondet initWpB = Set(0, 1).oneOf()
    nondet initBreaker = Set(false, true).oneOf()
    nondet initForest = Set(false, true).oneOf()
    nondet initLayout = Set("adjacent", "range2").oneOf()
    initWith(initHpA, initWpB, initBreaker, initForest, initLayout)
  }

  // 回復付き遺跡の報酬選択を伴う A の手番終了（A0 がこの手番に未探索の遺跡へ進入し、攻撃していない）:
  // 負傷中なら回復のみ、HP満タンなら非累積で戦支度+1付与のみ。選択で手番終了が完遂し、B の手番になる。
  action ruinsHealChoiceA = all {
    running,
    active == "A",
    not(actedA),
    val wounded = hpA < MAX_HP
    val nextHp = if (wounded) minInt(MAX_HP, hpA + RUINS_HEAL) else hpA
    all {
      turn' = turn,
      stepCount' = stepCount + 1,
      active' = "B",
      actedA' = actedA,
      actedB' = false,
      layout' = layout,
      hpA' = nextHp,
      hpB' = hpB,
      warPrepA' = if (wounded) warPrepA else WAR_PREP_BONUS,
      warPrepB' = warPrepB,
      forestBreakerA' = forestBreakerA,
      targetForest' = targetForest,
      ruinsGrantCount' = if (wounded) ruinsGrantCount else ruinsGrantCount + 1,
      lastAction' = if (wounded) "RuinsWounded" else "RuinsFullHp",
      lastHeal' = nextHp - hpA,
      lastWarPrepGranted' = if (wounded) 0 else WAR_PREP_BONUS,
      lastFirstDamage' = 0,
      lastCounterDamage' = 0,
      lastWarPrepUsed' = 0,
      lastAtkWarPrepBefore' = warPrepA,
      lastDefWarPrepBefore' = warPrepB,
    }
  }

  // 手番終了（TS endPlayerTurn）。A → B は同じターン、B → A はターンを進め A の行動権を回復する。戦支度はターン跨ぎで保持される。
  action endTurn = all {
    running,
    val toB = active == "A"
    all {
      turn' = if (toB) turn else turn + 1,
      stepCount' = stepCount + 1,
      active' = if (toB) "B" else "A",
      actedA' = if (toB) actedA else false,
      actedB' = if (toB) false else actedB,
      layout' = layout,
      hpA' = hpA,
      hpB' = hpB,
      warPrepA' = warPrepA,
      warPrepB' = warPrepB,
      forestBreakerA' = forestBreakerA,
      targetForest' = targetForest,
      ruinsGrantCount' = ruinsGrantCount,
      lastAction' = if (toB) "EndTurnA" else "EndTurnB",
      lastHeal' = 0,
      lastWarPrepGranted' = 0,
      lastFirstDamage' = 0,
      lastCounterDamage' = 0,
      lastWarPrepUsed' = 0,
      lastAtkWarPrepBefore' = warPrepA,
      lastDefWarPrepBefore' = warPrepB,
    }
  }

  // A の近接攻撃（隣接配置・A の手番・未攻撃）: 先制にのみ warPrepA を加算し消費。B の戦支度は反撃で発動も消費もしない。
  action meleeAttackA = all {
    running,
    active == "A",
    not(actedA),
    layout == "adjacent",
    val effDef = if (targetForest and not(forestBreakerA)) FOREST_DEF else 0
    val dmg = maxInt(1, BASE_MELEE + warPrepA - effDef)
    val newHpB = maxInt(0, hpB - dmg)
    val counter = if (newHpB > 0) BASE_MELEE else 0
    val newHpA = maxInt(0, hpA - counter)
    all {
      turn' = turn,
      stepCount' = stepCount + 1,
      active' = active,
      actedA' = true,
      actedB' = actedB,
      layout' = layout,
      hpA' = newHpA,
      hpB' = newHpB,
      warPrepA' = 0,
      warPrepB' = if (newHpB > 0) warPrepB else 0,
      forestBreakerA' = forestBreakerA,
      targetForest' = targetForest,
      ruinsGrantCount' = ruinsGrantCount,
      lastAction' = "MeleeA",
      lastHeal' = 0,
      lastWarPrepGranted' = 0,
      lastFirstDamage' = dmg,
      lastCounterDamage' = counter,
      lastWarPrepUsed' = warPrepA,
      lastAtkWarPrepBefore' = warPrepA,
      lastDefWarPrepBefore' = warPrepB,
    }
  }

  // A の長距離攻撃（距離2配置・A の手番・未攻撃・未移動）: 先制にのみ warPrepA を加算し消費（防衛施設なしなので反撃なし）。
  action rangedAttackA = all {
    running,
    active == "A",
    not(actedA),
    layout == "range2",
    val effDef = if (targetForest and not(forestBreakerA)) FOREST_DEF else 0
    val dmg = maxInt(1, BASE_RANGED + warPrepA - effDef)
    val newHpB = maxInt(0, hpB - dmg)
    all {
      turn' = turn,
      stepCount' = stepCount + 1,
      active' = active,
      actedA' = true,
      actedB' = actedB,
      layout' = layout,
      hpA' = hpA,
      hpB' = newHpB,
      warPrepA' = 0,
      warPrepB' = if (newHpB > 0) warPrepB else 0,
      forestBreakerA' = forestBreakerA,
      targetForest' = targetForest,
      ruinsGrantCount' = ruinsGrantCount,
      lastAction' = "RangedA",
      lastHeal' = 0,
      lastWarPrepGranted' = 0,
      lastFirstDamage' = dmg,
      lastCounterDamage' = 0,
      lastWarPrepUsed' = warPrepA,
      lastAtkWarPrepBefore' = warPrepA,
      lastDefWarPrepBefore' = warPrepB,
    }
  }

  // B の近接攻撃（隣接配置・B の手番・未攻撃。A は平地で防御）: B の戦支度のみ消費し、生存した A の戦支度は反撃で発動も消費もしない。
  action enemyMeleeAttackB = all {
    running,
    active == "B",
    not(actedB),
    layout == "adjacent",
    val dmg = BASE_MELEE + warPrepB
    val newHpA = maxInt(0, hpA - dmg)
    val counter = if (newHpA > 0) BASE_MELEE else 0
    val newHpB = maxInt(0, hpB - counter)
    all {
      turn' = turn,
      stepCount' = stepCount + 1,
      active' = active,
      actedA' = actedA,
      actedB' = true,
      layout' = layout,
      hpA' = newHpA,
      hpB' = newHpB,
      warPrepA' = if (newHpA > 0) warPrepA else 0,
      warPrepB' = 0,
      forestBreakerA' = forestBreakerA,
      targetForest' = targetForest,
      ruinsGrantCount' = ruinsGrantCount,
      lastAction' = "EnemyMeleeB",
      lastHeal' = 0,
      lastWarPrepGranted' = 0,
      lastFirstDamage' = dmg,
      lastCounterDamage' = counter,
      lastWarPrepUsed' = warPrepB,
      lastAtkWarPrepBefore' = warPrepB,
      lastDefWarPrepBefore' = warPrepA,
    }
  }

  // 終端（撃破・手数上限・ターン上限）の stutter。終端でだけ有効で、状態を変えない。
  action idle = all {
    not(running),
    turn' = turn,
    stepCount' = stepCount,
    active' = active,
    actedA' = actedA,
    actedB' = actedB,
    layout' = layout,
    hpA' = hpA,
    hpB' = hpB,
    warPrepA' = warPrepA,
    warPrepB' = warPrepB,
    forestBreakerA' = forestBreakerA,
    targetForest' = targetForest,
    ruinsGrantCount' = ruinsGrantCount,
    lastAction' = "Idle",
    lastHeal' = 0,
    lastWarPrepGranted' = 0,
    lastFirstDamage' = lastFirstDamage,
    lastCounterDamage' = lastCounterDamage,
    lastWarPrepUsed' = lastWarPrepUsed,
    lastAtkWarPrepBefore' = lastAtkWarPrepBefore,
    lastDefWarPrepBefore' = lastDefWarPrepBefore,
  }

  action step = any {
    ruinsHealChoiceA,
    endTurn,
    meleeAttackA,
    rangedAttackA,
    enemyMeleeAttackB,
    idle,
  }

  val invWarPrepBounded =
    0 <= warPrepA and warPrepA <= 1 and 0 <= warPrepB and warPrepB <= 1
  val invHealWarPrepExclusive =
    not(lastHeal > 0 and lastWarPrepGranted > 0)
  val invWoundedNeverGrantsWarPrep =
    lastAction != "RuinsWounded" or (lastHeal > 0 and lastWarPrepGranted == 0)
  val invFullHpNeverHealsAndGrants =
    lastAction != "RuinsFullHp" or (lastHeal == 0 and lastWarPrepGranted == 1 and warPrepA == 1)
  val invInitiatedAttackConsumes =
    (lastAction != "MeleeA" and lastAction != "RangedA") or warPrepA == 0
  val invEnemyInitiatedAttackConsumes =
    lastAction != "EnemyMeleeB" or warPrepB == 0
  val invDefenseNeverTriggersOrConsumes = and {
    (lastAction != "MeleeA" or hpB == 0) or (lastCounterDamage == BASE_MELEE and warPrepB == lastDefWarPrepBefore),
    (lastAction != "EnemyMeleeB" or hpA == 0) or (lastCounterDamage == BASE_MELEE and warPrepA == lastDefWarPrepBefore),
  }
  val invTurnEndPreservesWarPrep =
    (lastAction != "EndTurnA" and lastAction != "EndTurnB") or (warPrepA == lastAtkWarPrepBefore and warPrepB == lastDefWarPrepBefore)
  val invDeadHasNoWarPrep =
    (hpA > 0 or warPrepA == 0) and (hpB > 0 or warPrepB == 0)
  // M16-A01-M02: 撃破は終端。撃破状態に至った直後は攻撃、その後は Idle だけ（遺跡報酬・手番交代は撃破後に起きない）。
  val invDefeatIsTerminal =
    not(defeated) or lastAction == "MeleeA" or lastAction == "RangedA" or lastAction == "EnemyMeleeB" or lastAction == "Idle"
  // 攻撃は手番側だけが行い、その手番の行動済みになる（1手番1攻撃）。
  val invAttackOwnTurnOnce = and {
    (lastAction != "MeleeA" and lastAction != "RangedA") or (active == "A" and actedA),
    lastAction != "EnemyMeleeB" or (active == "B" and actedB),
  }
  // 遺跡報酬は A の未攻撃の手番の終了時にだけ選ばれ、選択で B の手番へ交代する。
  val invRuinsAtTurnEnd =
    (lastAction != "RuinsWounded" and lastAction != "RuinsFullHp") or (active == "B" and not(actedA) and not(actedB))
  // 長距離攻撃は距離2配置、近接攻撃は隣接配置でだけ起きる。
  val invAttackLayout = and {
    lastAction != "RangedA" or layout == "range2",
    (lastAction != "MeleeA" and lastAction != "EnemyMeleeB") or layout == "adjacent",
  }
  // B → A の手番交代で A の行動権が戻り、A → B で B の行動権が戻る。
  val invTurnHandoverResets = and {
    lastAction != "EndTurnB" or (active == "A" and not(actedA)),
    lastAction != "EndTurnA" or (active == "B" and not(actedB)),
  }

  val allInvariants = and {
    invWarPrepBounded,
    invHealWarPrepExclusive,
    invWoundedNeverGrantsWarPrep,
    invFullHpNeverHealsAndGrants,
    invInitiatedAttackConsumes,
    invEnemyInitiatedAttackConsumes,
    invDefenseNeverTriggersOrConsumes,
    invTurnEndPreservesWarPrep,
    invDeadHasNoWarPrep,
    invDefeatIsTerminal,
    invAttackOwnTurnOnce,
    invRuinsAtTurnEnd,
    invAttackLayout,
    invTurnHandoverResets,
  }
}

// ===== 2. 戦支度と装備能力（playerAbilities）の霧非干渉 =====
// w1 と w2 は秘匿値（B の戦支度）だけが異なる二世界、w3 は w1 と公開装備能力（A の forest_breaker）だけが異なる世界。
module f11_fog_machine {
  type World = {
    aWarPrep: int,
    bWarPrep: int,
    // B0 が A の視界内にいるか（観測に敵部隊が載るか）。
    bVisible: bool,
    aForestBreaker: bool,
    bForestBreaker: bool,
    targetForest: bool,
    // B の攻撃元マスが A から見えるか（戦闘イベントの攻撃側内訳を出すか）。
    attackerSeen: bool,
    // 遺跡報酬を選んだ勢力（"A" | "B"）。
    ruinsActor: str,
  }

  type ObsForA = {
    ownWarPrepShown: int,
    // 観測に敵部隊（B0）が載っているか（M16-A01-M03: 「欠落」と「表示かつ戦支度非表示」を区別する）。
    enemyUnitPresent: bool,
    enemyWarPrepShown: int,
    ruinsEventVisibleToA: bool,
    predictedFirstDmgByA: int,
    predictedCounterDmgByB: int,
    // B の近接攻撃の射影イベントが warPrepBonus キーを持つか（実イベントは戦支度 > 0 のときだけキーを持つ。非視界なら常に欠落）。
    projectedEnemyAttackWarPrepKeyPresent: bool,
    // 同イベントの warPrepBonus（欠落は 0）。
    projectedEnemyAttackWarPrep: int,
  }

  var finished: bool
  var w1: World
  var w2: World
  var w3: World
  var obs1: ObsForA
  var obs2: ObsForA
  var obs3: ObsForA
  var stepPhase: str // "PlayingDiff" | "FinishedReveal"

  pure def projectForA(w: World, isFinished: bool): ObsForA = {
    val effDef = if (w.targetForest and not(w.aForestBreaker)) 1 else 0
    val predFirst = 3 + w.aWarPrep - effDef
    val predCounter = if (predFirst >= 4) 0 else 3
    val attackShown = isFinished or w.attackerSeen
    {
      ownWarPrepShown: w.aWarPrep,
      enemyUnitPresent: isFinished or w.bVisible,
      enemyWarPrepShown: if (isFinished) w.bWarPrep else 0,
      ruinsEventVisibleToA: isFinished or w.ruinsActor == "A",
      predictedFirstDmgByA: predFirst,
      predictedCounterDmgByB: predCounter,
      projectedEnemyAttackWarPrepKeyPresent: attackShown and w.bWarPrep > 0,
      projectedEnemyAttackWarPrep: if (attackShown) w.bWarPrep else 0,
    }
  }

  // 攻撃元が見えたときに戦闘イベントから公開される部分を除いた観測（霧非干渉の比較用）。
  pure def withoutSeenAttack(o: ObsForA): ObsForA =
    o.with("projectedEnemyAttackWarPrepKeyPresent", false).with("projectedEnemyAttackWarPrep", 0)

  action init = all {
    nondet aWp = Set(0, 1).oneOf()
    nondet bWp1 = Set(0, 1).oneOf()
    nondet bWp2 = Set(0, 1).oneOf()
    nondet bVis = Set(false, true).oneOf()
    nondet aBr = Set(false, true).oneOf()
    nondet bBr = Set(false, true).oneOf()
    nondet tFor = Set(false, true).oneOf()
    nondet seen = Set(false, true).oneOf()
    nondet actor = Set("A", "B").oneOf()
    all {
      val nw1: World = {
        aWarPrep: aWp, bWarPrep: bWp1, bVisible: bVis,
        aForestBreaker: aBr, bForestBreaker: bBr, targetForest: tFor, attackerSeen: seen, ruinsActor: actor,
      }
      val nw2: World = nw1.with("bWarPrep", bWp2)
      val nw3: World = nw1.with("aForestBreaker", not(aBr))
      all {
        finished' = false,
        stepPhase' = "PlayingDiff",
        w1' = nw1,
        w2' = nw2,
        w3' = nw3,
        obs1' = projectForA(nw1, false),
        obs2' = projectForA(nw2, false),
        obs3' = projectForA(nw3, false),
      }
    }
  }

  // 決着時: 全公開となり、敵の戦支度・遺跡イベント・非視界の戦闘イベントの warPrepBonus が開示される。
  action revealOnFinish = all {
    not(finished),
    finished' = true,
    stepPhase' = "FinishedReveal",
    w1' = w1,
    w2' = w2,
    w3' = w3,
    obs1' = projectForA(w1, true),
    obs2' = projectForA(w2, true),
    obs3' = projectForA(w3, true),
  }

  action idle = all {
    finished,
    finished' = finished,
    stepPhase' = stepPhase,
    w1' = w1,
    w2' = w2,
    w3' = w3,
    obs1' = obs1,
    obs2' = obs2,
    obs3' = obs3,
  }

  action step = any {
    revealOnFinish,
    idle,
  }

  // 世界の作り方: w2 は w1 と B の戦支度だけ、w3 は w1 と A の forest_breaker だけが異なる。
  val invWorldsDifferOnlyInIntendedField =
    w2 == w1.with("bWarPrep", w2.bWarPrep) and w3 == w1.with("aForestBreaker", not(w1.aForestBreaker))
  val invPlayingEnemyWarPrepHidden =
    finished or (obs1.enemyWarPrepShown == 0 and obs2.enemyWarPrepShown == 0)
  // 敵部隊の有無は視界（決着後は全公開）だけで決まり、戦支度の値に依らない。
  val invEnemyPresenceFollowsVisibility =
    obs1.enemyUnitPresent == (finished or w1.bVisible) and obs2.enemyUnitPresent == (finished or w2.bVisible)
  // 進行中、攻撃元が見えないなら観測は完全一致。見えた攻撃のイベントを除けば常に一致。
  val invPlayingNonInterference =
    finished or w1.attackerSeen or obs1 == obs2
  val invPlayingNonInterferenceExceptSeenAttack =
    finished or withoutSeenAttack(obs1) == withoutSeenAttack(obs2)
  // M16-A01-M01: 非視界の攻撃元の戦闘イベントは、戦支度の有無にかかわらず warPrepBonus キーを持たない。
  val invUnseenEnemyAttackOmitsWarPrep =
    finished or w1.attackerSeen or and {
      not(obs1.projectedEnemyAttackWarPrepKeyPresent), obs1.projectedEnemyAttackWarPrep == 0,
      not(obs2.projectedEnemyAttackWarPrepKeyPresent), obs2.projectedEnemyAttackWarPrep == 0,
    }
  val invShownEnemyAttackCarriesTrueWarPrep =
    not(finished or w1.attackerSeen) or and {
      obs1.projectedEnemyAttackWarPrep == w1.bWarPrep, obs1.projectedEnemyAttackWarPrepKeyPresent == (w1.bWarPrep > 0),
      obs2.projectedEnemyAttackWarPrep == w2.bWarPrep, obs2.projectedEnemyAttackWarPrepKeyPresent == (w2.bWarPrep > 0),
    }
  // 遺跡報酬のイベントは進行中は本人だけが見る（決着後は全公開）。
  val invRuinsEventOwnOnly =
    obs1.ruinsEventVisibleToA == (finished or w1.ruinsActor == "A") and obs2.ruinsEventVisibleToA == (finished or w2.ruinsActor == "A")
  val invOwnWarPrepAlwaysVisible =
    obs1.ownWarPrepShown == w1.aWarPrep and obs2.ownWarPrepShown == w2.aWarPrep
  // 公開能力 forest_breaker の反映: 森の標的では有無で予測先制が1だけ異なり（持つ側が高い）、森以外では差がない。
  val invPublicAbilityReflected =
    obs1.predictedFirstDmgByA - obs3.predictedFirstDmgByA ==
      (if (not(w1.targetForest)) 0 else if (w1.aForestBreaker) 1 else -1)
  val invFinishedRevealsTrueWarPrep =
    not(finished) or (obs1.enemyWarPrepShown == w1.bWarPrep and obs2.enemyWarPrepShown == w2.bWarPrep)

  val allInvariants = and {
    invWorldsDifferOnlyInIntendedField,
    invPlayingEnemyWarPrepHidden,
    invEnemyPresenceFollowsVisibility,
    invPlayingNonInterference,
    invPlayingNonInterferenceExceptSeenAttack,
    invUnseenEnemyAttackOmitsWarPrep,
    invShownEnemyAttackCarriesTrueWarPrep,
    invRuinsEventOwnOnly,
    invOwnWarPrepAlwaysVisible,
    invPublicAbilityReflected,
    invFinishedRevealsTrueWarPrep,
  }
}

// ===== テスト（quint test） =====
// エイリアス付き import（as x）は TLC の TLA+ 展開で未初期化変数を生むため、各マシンをエイリアスなしで分割する。
module f11_tests_war_prep {
  import f11_war_prep_machine.*
  run warPrepGrantCapTurnEndConsumeTest = {
    initWith(4, 0, false, false, "adjacent")
      .then(all { assert(hpA == 4 and warPrepA == 0), ruinsHealChoiceA })
      .then(all { assert(lastAction == "RuinsFullHp" and lastHeal == 0 and lastWarPrepGranted == 1 and warPrepA == 1 and active == "B"), endTurn })
      .then(all { assert(lastAction == "EndTurnB" and active == "A" and turn == 2), ruinsHealChoiceA })
      .then(all { assert(warPrepA == 1 and ruinsGrantCount == 2 and active == "B"), endTurn })
      .then(all { assert(lastAction == "EndTurnB" and active == "A" and turn == 3 and warPrepA == 1), meleeAttackA })
      .expect(lastAction == "MeleeA" and warPrepA == 0 and lastWarPrepUsed == 1 and actedA and allInvariants)
  }

  // 撃破後は終端: 遺跡報酬・手番交代・再攻撃は無効で、idle だけが有効。
  run defeatIsTerminalTest = {
    initWith(4, 0, true, true, "adjacent")
      .then(ruinsHealChoiceA)
      .then(endTurn)
      .then(meleeAttackA)
      .then(all { assert(hpB == 0 and not(running)), idle })
      .expect(lastAction == "Idle" and hpB == 0 and allInvariants)
  }
  run noRuinsAfterDefeatTest = {
    initWith(4, 0, true, true, "adjacent")
      .then(ruinsHealChoiceA)
      .then(endTurn)
      .then(meleeAttackA)
      .then(ruinsHealChoiceA)
      .fail()
  }
  run noEndTurnAfterDefeatTest = {
    initWith(4, 0, true, true, "adjacent")
      .then(ruinsHealChoiceA)
      .then(endTurn)
      .then(meleeAttackA)
      .then(endTurn)
      .fail()
  }
  run noSecondAttackInTurnTest = {
    initWith(4, 0, false, false, "adjacent")
      .then(meleeAttackA)
      .then(meleeAttackA)
      .fail()
  }
  // 遺跡報酬の選択で手番が B へ移るので、同じ手番の A の攻撃は続けられない。
  run noAttackAfterRuinsInSameTurnTest = {
    initWith(4, 0, false, false, "range2")
      .then(ruinsHealChoiceA)
      .then(rangedAttackA)
      .fail()
  }
  // 攻撃済みの手番の終了では遺跡報酬を選ばない（攻撃後は mp 0 で遺跡へ進入できない）。
  run noRuinsAfterAttackTest = {
    initWith(4, 1, false, false, "adjacent")
      .then(meleeAttackA)
      .then(ruinsHealChoiceA)
      .fail()
  }
}

module f11_tests_fog {
  import f11_fog_machine.*
  run fogWarPrepNonInterferenceTest = {
    init
      .then(all { assert(withoutSeenAttack(obs1) == withoutSeenAttack(obs2) and obs1.enemyWarPrepShown == 0), revealOnFinish })
      .expect(finished and obs1.enemyWarPrepShown == w1.bWarPrep and obs2.enemyWarPrepShown == w2.bWarPrep and allInvariants)
  }
}
