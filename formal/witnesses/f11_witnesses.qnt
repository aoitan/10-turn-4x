// M16 F11 の到達必須 Witness。
// 各 not_W11_xx は目標の否定であり、TLC が反例（目標到達トレース）を返す。

module f11_witnesses_war_prep {
  import f11_war_prep_machine.* from "../f11_war_prep_and_abilities"

  // W11-01: HP満タンの遺跡報酬を2回（別の手番終了で）獲得しても戦支度は非累積（上限1）のまま、手番交代を経ても保持される。
  val W11_01_nonStackingPersists = and {
    lastAction == "EndTurnB",
    active == "A",
    turn == 3,
    warPrepA == 1,
    ruinsGrantCount >= 2,
  }
  val not_W11_01 = not(W11_01_nonStackingPersists)

  // W11-02: 森裂き（IgnoreTerrainDefense）＋戦支度+1で森の敵に4ダメージを与え一撃撃破し、戦支度を消費する。
  val W11_02_forestBreakerWarPrepKill = and {
    lastAction == "MeleeA",
    forestBreakerA,
    targetForest,
    lastWarPrepUsed == 1,
    lastFirstDamage == 4,
    hpB == 0,
    warPrepA == 0,
  }
  val not_W11_02 = not(W11_02_forestBreakerWarPrepKill)

  // W11-03: 戦支度を持つ防御側（B）の反撃では戦支度が発動も消費もしない。
  val W11_03_defenseKeepsWarPrep = and {
    lastAction == "MeleeA",
    targetForest,
    not(forestBreakerA),
    lastWarPrepUsed == 0,
    hpB == 2,
    lastCounterDamage == 3,
    warPrepB == 1,
  }
  val not_W11_03 = not(W11_03_defenseKeepsWarPrep)

  // W11-04: 長距離攻撃でも戦支度が発動・消費される（反撃なし）。遺跡で得た戦支度を、手番交代後の長距離攻撃で使う。
  val W11_04_rangedConsumesWarPrep = and {
    lastAction == "RangedA",
    layout == "range2",
    lastWarPrepUsed == 1,
    warPrepA == 0,
    lastCounterDamage == 0,
  }
  val not_W11_04 = not(W11_04_rangedConsumesWarPrep)
}

module f11_witnesses_fog {
  import f11_fog_machine.* from "../f11_war_prep_and_abilities"

  // W11-05: 視界内の敵でも進行中は非干渉で obs1 == obs2、決着後に真の敵戦支度が開示される。
  // 同じ条件で A の forest_breaker の有無（w3）により森の標的への予測先制が1異なる（公開能力の反映）。
  val W11_05_visibleEnemyFogReveal = and {
    stepPhase == "FinishedReveal",
    w1.bVisible,
    w1.aForestBreaker,
    w1.targetForest,
    w1.bWarPrep != w2.bWarPrep,
    obs1.enemyWarPrepShown != obs2.enemyWarPrepShown,
    obs1.predictedFirstDmgByA == obs3.predictedFirstDmgByA + 1,
  }
  val not_W11_05 = not(W11_05_visibleEnemyFogReveal)
}
