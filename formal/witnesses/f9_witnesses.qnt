// M14-WP2 F9 の到達必須 Witness（docs/spec/extension-architecture-and-effects.md §5.3）。
// 各 not_W9_xx は「目標の否定」で、TLC が最短反例＝目標に到達するトレースを返す（scripts/run-m14-f9-quint-suite.mjs）。
// 反例は scripts/f9-checks.mjs の独立チェッカーが ITF から目標を再確認し、tests/mbt/fixtures/m14-f9-witnesses/ に固定して
// tests/mbt/f9-conformance.test.ts が TypeScript エンジンで再生する。

// ---- ① 効果合成 ----

module f9_witnesses_combat {
  import f9_types.* from "../f9_extension_effects"
  import f9_origins.* from "../f9_extension_effects"
  import f9_compose_machine(
    CATEGORY = "combat", ORIGINS = COMBAT_ORIGINS, KEYS = TWO_KEYS, DELTAS = (-2).to(4), MAX_MODS = 3,
    OVR_VALUES = Set(), MAX_OVRS = 0, BASES = Set(1, 3), TILE_COUNT = 1, CLAMP_MIN = 1, HPS = Set(0), MAX_HP = 4,
  ).* from "../f9_extension_effects"

  /** W9-01: 同一 stackKey に |delta| 同値の3件（符号混在、同種資源2マスは同値）。代表は tile:2（sourceId 順）。 */
  val W9_01_equalAbsConflict = range(0, K).foldl(false, (found, k) => found or {
    val members = FORWARD.select(s => and { mods[s] != NONE, keyOf(s) == k })
    val ore2 = 1 * K + k
    val ore5 = 2 * K + k
    and {
      members.length() == 3,
      members.indices().forall(i => absInt(mods[members[i]]) == absInt(mods[ore2])),
      mods[ore2] != NONE,
      mods[ore2] > 0,
      mods[ore2] == mods[ore5],
      members.indices().exists(i => mods[members[i]] < 0),
      res[0].applied.indices().exists(i => res[0].applied[i] == ore2),
      not(res[0].applied.indices().exists(i => res[0].applied[i] == ore5)),
    }
  })
  val not_W9_01 = not(W9_01_equalAbsConflict)

  /** W9-05: L4 クランプ（戦闘ダメージ >= 1）が発動する。 */
  val W9_05_combatClamp = and { res[0].raw <= 0, res[0].value == 1, res[0].clampDelta == 1 - res[0].raw }
  val not_W9_05 = not(W9_05_combatClamp)
}

module f9_witnesses_yield {
  import f9_types.* from "../f9_extension_effects"
  import f9_origins.* from "../f9_extension_effects"
  import f9_compose_machine(
    CATEGORY = "yield", ORIGINS = YIELD_ORIGINS, KEYS = TWO_KEYS, DELTAS = 0.to(4), MAX_MODS = 3,
    OVR_VALUES = Set(), MAX_OVRS = 0, BASES = Set(1), TILE_COUNT = 2, CLAMP_MIN = 0, HPS = Set(0), MAX_HP = 4,
  ).* from "../f9_extension_effects"

  /** W9-02: 同種資源2マス（tile:2 と tile:5 の nectar、同じ key_a・同値）がタイル単位で各々産出する。 */
  val W9_02_sameSlotTwoTiles = and {
    mods[0] != NONE,
    mods[0] > 0,
    mods[0] == mods[4],
    res[0].applied.indices().exists(i => res[0].applied[i] == 0),
    res[1].applied.indices().exists(i => res[1].applied[i] == 4),
    total == res[0].value + res[1].value,
  }
  val not_W9_02 = not(W9_02_sameSlotTwoTiles)
}

module f9_witnesses_road {
  import f9_types.* from "../f9_extension_effects"
  import f9_origins.* from "../f9_extension_effects"
  import f9_compose_machine(
    CATEGORY = "road", ORIGINS = ROAD_ORIGINS, KEYS = TWO_KEYS, DELTAS = Set(), MAX_MODS = 0,
    OVR_VALUES = 1.to(3), MAX_OVRS = 3, BASES = 1.to(3), TILE_COUNT = 1, CLAMP_MIN = 1, HPS = Set(0), MAX_HP = 4,
  ).* from "../f9_extension_effects"

  /** W9-03: L2 上書き3件の競合（最小値が同値2件）。代表は全順序で一意、残りは suppressed。 */
  val W9_03_overrideConflict = {
    val present = FORWARD.select(s => ovrs[s] != NONE)
    val mn = present.foldl(1000, (acc, s) => minInt(acc, ovrs[s]))
    and {
      present.length() == 3,
      present.select(s => ovrs[s] == mn).length() >= 2,
      res[0].l2Value == mn,
      res[0].ovrSuppressed.length() == 2,
    }
  }
  val not_W9_03 = not(W9_03_overrideConflict)

  /** W9-04: 上書き1件が L1 より大きい値で置換（基礎 1 → 上書き 3）。 */
  val W9_04_overrideReplacesUp = and { base[0] == 1, countPresent(ovrs) == 1, res[0].value == 3 }
  val not_W9_04 = not(W9_04_overrideReplacesUp)
}

module f9_witnesses_heal {
  import f9_types.* from "../f9_extension_effects"
  import f9_origins.* from "../f9_extension_effects"
  import f9_compose_machine(
    CATEGORY = "heal", ORIGINS = HEAL_ORIGINS, KEYS = TWO_KEYS, DELTAS = 0.to(6), MAX_MODS = 3,
    OVR_VALUES = Set(), MAX_OVRS = 0, BASES = Set(1), TILE_COUNT = 1, CLAMP_MIN = 0, HPS = 1.to(4), MAX_HP = 4,
  ).* from "../f9_extension_effects"

  /** W9-06: 回復が maxHp を超える分を L4 で切り詰める。 */
  val W9_06_healCapped = and { hp < MAX_HP, hp + res[0].value > MAX_HP, hpAfter == MAX_HP }
  val not_W9_06 = not(W9_06_healCapped)
}

// ---- ② 紋章・三択・PRNG ----

module f9_witnesses_emblem {
  import f9_types.* from "../f9_extension_effects"
  import f9_emblem_machine(MAX_CHOICES = 6).* from "../f9_extension_effects"

  /** W9-07: 紋章3個所持で4個目（新規 ID）を選ぶ → 追加せず代替ボーナス。PRNG 3回/選択・プール長5は不変。 */
  val W9_07_fourthEmblemFallback = and { last.row == 2, emblems.length() == 3, last.fallback, rngCalls == 3 * choices, poolLen == 5 }
  val not_W9_07 = not(W9_07_fourthEmblemFallback)

  /** W9-08: 0〜2個で同一 emblemId を再取得 → 代替ボーナス。 */
  val W9_08_duplicateFallback = and { last.row == 1, last.fallback, emblems.length() < 3 }
  val not_W9_08 = not(W9_08_duplicateFallback)

  /** W9-09: 真理値表 §4.2 の全4行に到達する。 */
  val W9_09_allTruthTableRows = rowsSeen == List(true, true, true, true)
  val not_W9_09 = not(W9_09_allTruthTableRows)
}

// ---- 手番末の段階順序 ----

module f9_witnesses_turnend {
  import f9_types.* from "../f9_extension_effects"
  import f9_turnend_machine.* from "../f9_extension_effects"

  pure def hasStage(log: List[Ev], s: str): bool = log.indices().exists(i => log[i].stage == s)
  pure def stageCount(log: List[Ev], s: str): int = log.foldl(0, (n, e) => if (e.stage == s) n + 1 else n)
  pure def inOrder(log: List[Ev], want: List[str]): bool = log.foldl(0, (k, e) => if (k < want.length() and e.stage == want[k]) k + 1 else k) == want.length()

  /** W9-10: CaptureHeal（中立地の新規領有、遺跡保留なし）。 */
  val W9_10_captureHealNeutral = and { turnLog.indices().exists(i => turnLog[i].stage == "capture_heal" and turnLog[i].prev == "N"), phase == "Settled" }
  val not_W9_10 = not(W9_10_captureHealNeutral)

  /** W9-11: CaptureHeal（敵領奪取）。 */
  val W9_11_captureHealEnemy = and { turnLog.indices().exists(i => turnLog[i].stage == "capture_heal" and turnLog[i].prev == "B"), phase == "Settled" }
  val not_W9_11 = not(W9_11_captureHealEnemy)

  /** W9-12: CaptureHeal → 遺跡選択（保留から再開）→ ④ 生産 → ⑤ 接続回復 → ⑤ TerrainRegenerate。 */
  val W9_12_recoveryOrder = inOrder(turnLog, List("capture_heal", "ruins", "production", "connected_heal", "terrain_regenerate"))
  val not_W9_12 = not(W9_12_recoveryOrder)

  /** W9-13: ③ 首都陥落で即時決着。森の接続自領にいる要回復部隊がいても ④・⑤ は走らない。 */
  val W9_13_capitalFallHalts = and {
    status == "Finished",
    phase == "GameOver",
    units.indices().exists(i => units[i].pos == FOREST and units[i].hp < MAX_HP),
    not(hasStage(turnLog, "production")),
    not(hasStage(turnLog, "connected_heal")),
    not(hasStage(turnLog, "terrain_regenerate")),
  }
  val not_W9_13 = not(W9_13_capitalFallHalts)

  /** W9-14: 複数遺跡キュー（継続局）: 昇順に2件選択し、②〜⑤ は最後の選択後に1回だけ。 */
  val W9_14_multiRuinsContinue = and { stageCount(turnLog, "ruins") == 2, phase == "Settled", stageCount(turnLog, "production") == 1 }
  val not_W9_14 = not(W9_14_multiRuinsContinue)

  /** W9-15: 複数遺跡キュー（首都陥落局）: 2件選択の後 ③ で即時決着し、④・⑤・TerrainRegenerate は走らない。 */
  val W9_15_multiRuinsCapitalFall = and {
    stageCount(turnLog, "ruins") == 2,
    phase == "GameOver",
    not(hasStage(turnLog, "production")),
    not(hasStage(turnLog, "connected_heal")),
    not(hasStage(turnLog, "terrain_regenerate")),
  }
  val not_W9_15 = not(W9_15_multiRuinsCapitalFall)
}

// ---- ③ M9/M10 の非対称補正 ----

module f9_witnesses_civ {
  import f9_types.* from "../f9_extension_effects"
  import f9_civ_machine.* from "../f9_extension_effects"

  /** W9-16: A 経済文明（経済勝利資金 90 → 84）・B 科学文明（終端技術 36 → 32）。相手には波及しない。 */
  val W9_16_econScienceAsymmetry = and {
    civ == List("economic", "science"),
    econ == List(ECON_BASE - 6, ECON_BASE),
    medieval == List(MEDIEVAL_BASE, MEDIEVAL_BASE - 4),
  }
  val not_W9_16 = not(W9_16_econScienceAsymmetry)

  /** W9-17: A 軍事文明（初期技術 Combat）・B 偵察文明（first_step_once）。 */
  val W9_17_techScoutAsymmetry = and {
    civ == List("military", "scout"),
    techs == List(List("Combat"), List()),
    scout == List("standard", "first_step_once"),
  }
  val not_W9_17 = not(W9_17_techScoutAsymmetry)
}

// ---- ④ 霧の非干渉 ----

module f9_witnesses_fog {
  import f9_types.* from "../f9_extension_effects"
  import f9_fog_machine.* from "../f9_extension_effects"

  /** W9-18: 非公開の差で実ダメージは異なるが、公開観測と予測は完全一致する2状態。 */
  val W9_18_fogPair = and { phase == "Predicted", obs1 == obs2, pred1 == pred2, truth1 != truth2 }
  val not_W9_18 = not(W9_18_fogPair)
}
