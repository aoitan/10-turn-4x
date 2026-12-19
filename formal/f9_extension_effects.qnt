// M14-WP2 F9: 拡張効果合成モデル（docs/spec/extension-architecture-and-effects.md §4.1〜§4.4・§5.1.1・§5.3）。
//
// 凍結済みの F0〜F8（formal/f0_*〜f8_*・formal/witnesses/f0_*〜f8_*）は import も変更もしない。F9 は効果システムの代数則と
// 手番末の段階順序だけを、有限の抽象モデルで自己完結に定義する（盤面の移動・戦闘・技術は F0〜F8 の保証範囲）。
//
// 状態変数は整数・真偽値・文字列・レコード・リストだけで構成する（TLC の -dumpTrace json から ITF へ損失なく戻すため）。
// 文字列の大小比較が Quint にないため、sourceId の UTF-16 コード単位順は Origin.idRank に前計算し、MBT 側で実際の順序と照合する。
//
// 4 系統（§5.1.1）とインスタンス（すべて TLC 全探索。--mbt トレースも同じインスタンスから生成する）:
//   ① 効果合成と L2/L3/L4: f9_compose_combat / f9_compose_keys / f9_compose_cost / f9_compose_threshold / f9_compose_yield / f9_compose_heal / f9_compose_road
//   ② 紋章・三択・PRNG:     f9_emblem（紋章上限3・重複・代替ボーナス・PRNG 3回・プール長5）
//      手番末の段階順序:     f9_turnend（① 領有確定＋CaptureHeal → 遺跡保留 → ② 補給 → ③ 首都陥落で打ち切り → ④ 生産 → ⑤ 接続回復 → ⑤ TerrainRegenerate）
//   ③ M9/M10 の非対称補正: f9_civ（経済 -6・科学 -4・初期技術・偵察初回1歩）
//   ④ 霧の非干渉:          f9_fog（公開観測が同一の2状態の予測一致）
// 正例 Witness は formal/witnesses/f9_witnesses.qnt、意図的変異は scripts/m14-f9-mutations.mjs。

module f9_types {
  pure val NONE = -99

  /** 効果の発生元。kindRank は SOURCE_KINDS の添字（base 0 … tech 8）、idRank はインスタンス内の sourceId のコード単位順。 */
  type Origin = { sourceKind: str, sourceId: str, kindRank: int, idRank: int, tile: int }

  /** 1グループ（タイル単位評価のタイル、またはタイル非依存の 0）の解決結果。slot は origin * |KEYS| + key。 */
  type TileRes = {
    tile: int,
    base: int,
    l2Winner: int,
    l2Value: int,
    applied: List[int],
    suppressed: List[int],
    ovrSuppressed: List[int],
    raw: int,
    value: int,
    clampDelta: int,
  }

  pure def absInt(x: int): int = if (x < 0) 0 - x else x
  pure def maxInt(a: int, b: int): int = if (a > b) a else b
  pure def minInt(a: int, b: int): int = if (a < b) a else b

  pure def countPresent(l: List[int]): int = l.foldl(0, (n, v) => if (v != NONE) n + 1 else n)
  pure def reverseOf(n: int): List[int] = range(0, n).foldl(List(), (acc, i) => acc.append(n - 1 - i))
  pure def rotateOf(n: int): List[int] = range(0, n).foldl(List(), (acc, i) => acc.append((i + 1) % n))
  pure def countIf(l: List[str], s: str): int = l.foldl(0, (n, v) => if (v == s) n + 1 else n)
}

// ============================================================================================
// ① 効果合成（L1 基礎値 → L2 上書き min → L3 stackKey 非累積・異種全加算 → L4 クランプ）
// ============================================================================================
module f9_compose_machine {
  import f9_types.*

  /** "combat" | "cost" | "threshold" | "yield" | "heal" | "road"（MBT が TS の解決関数を選ぶ）。 */
  const CATEGORY: str
  const ORIGINS: List[Origin]
  const KEYS: List[str]
  const DELTAS: Set[int]
  const MAX_MODS: int
  const OVR_VALUES: Set[int]
  const MAX_OVRS: int
  const BASES: Set[int]
  const TILE_COUNT: int
  const CLAMP_MIN: int
  const HPS: Set[int]
  const MAX_HP: int

  val K = KEYS.length()
  val NSLOTS = ORIGINS.length() * K
  val FORWARD = range(0, NSLOTS)
  val REVERSED = reverseOf(NSLOTS)
  val ROTATED = rotateOf(NSLOTS)

  /** 加減算修飾（L3）の値。slot ごとに delta、なければ NONE。 */
  var mods: List[int]
  /** 上書き（L2）の値。slot ごとに value、なければ NONE。 */
  var ovrs: List[int]
  /** タイル（グループ）ごとの L1 基礎値。 */
  var base: List[int]
  var hp: int
  var res: List[TileRes]
  var total: int
  var hpAfter: int
  var lastAction: { kind: str, slot: int, value: int }

  def originOf(s: int): Origin = ORIGINS[s / K]
  def keyOf(s: int): int = s % K
  def tileOf(s: int): int = originOf(s).tile

  /** L3 の代表の全順序: |delta| 最大 → 符号付き delta 最大 → sourceKind 優先順 → sourceId 順 →（同一発生元内は key 添字＝effectIndex）。 */
  def betterMod(m: List[int], a: int, b: int): bool = {
    val da = m[a]
    val db = m[b]
    if (absInt(da) != absInt(db)) absInt(da) > absInt(db)
    else if (da != db) da > db
    else if (originOf(a).kindRank != originOf(b).kindRank) originOf(a).kindRank < originOf(b).kindRank
    else if (originOf(a).idRank != originOf(b).idRank) originOf(a).idRank < originOf(b).idRank
    else keyOf(a) < keyOf(b)
  }

  /** L2 の代表: 値最小 → sourceKind 優先順 → sourceId 順 → effectIndex。 */
  def betterOvr(o: List[int], a: int, b: int): bool = {
    if (o[a] != o[b]) o[a] < o[b]
    else if (originOf(a).kindRank != originOf(b).kindRank) originOf(a).kindRank < originOf(b).kindRank
    else if (originOf(a).idRank != originOf(b).idRank) originOf(a).idRank < originOf(b).idRank
    else keyOf(a) < keyOf(b)
  }

  def inGroup(m: List[int], s: int, t: int, k: int): bool = and { m[s] != NONE, tileOf(s) == t, keyOf(s) == k }
  def ovrInTile(o: List[int], s: int, t: int): bool = and { o[s] != NONE, tileOf(s) == t }

  // ---- 実装（評価順 ord に沿った畳み込み。全順序が厳密なら ord に依存しない） ----

  def winnerImpl(m: List[int], ord: List[int], t: int, k: int): int =
    ord.foldl(-1, (best, s) => if (inGroup(m, s, t, k) and (best == -1 or betterMod(m, s, best))) s else best)

  def ovrWinnerImpl(o: List[int], ord: List[int], t: int): int =
    ord.foldl(-1, (best, s) => if (ovrInTile(o, s, t) and (best == -1 or betterOvr(o, s, best))) s else best)

  def resolveTileImpl(m: List[int], o: List[int], b: List[int], ord: List[int], t: int): TileRes = {
    val winners = range(0, K).foldl(List(), (acc, k) => {
      val w = winnerImpl(m, ord, t, k)
      if (w == -1) acc else acc.append(w)
    })
    val applied = FORWARD.select(s => winners.indices().exists(i => winners[i] == s))
    val suppressed = FORWARD.select(s => and { m[s] != NONE, tileOf(s) == t, not(winners.indices().exists(i => winners[i] == s)) })
    val ow = ovrWinnerImpl(o, ord, t)
    val l1 = b[t]
    val afterL2 = if (ow == -1) l1 else o[ow]
    val raw = applied.foldl(afterL2, (acc, s) => acc + m[s])
    val value = maxInt(CLAMP_MIN, raw)
    {
      tile: t,
      base: l1,
      l2Winner: ow,
      l2Value: if (ow == -1) NONE else o[ow],
      applied: applied,
      suppressed: suppressed,
      ovrSuppressed: FORWARD.select(s => and { ovrInTile(o, s, t), s != ow }),
      raw: raw,
      value: value,
      clampDelta: value - raw,
    }
  }

  def resolveImpl(m: List[int], o: List[int], b: List[int], ord: List[int]): List[TileRes] =
    range(0, TILE_COUNT).foldl(List(), (acc, t) => acc.append(resolveTileImpl(m, o, b, ord, t)))

  def totalOf(r: List[TileRes]): int = r.foldl(0, (acc, x) => acc + x.value)

  /** ⑤ 回復の HP（L4: 0..maxHp）。回復量そのものは value（L4 >= 0）。 */
  def hpAfterOf(h: int, r: List[TileRes]): int = if (CATEGORY == "heal") minInt(MAX_HP, maxInt(0, h + r[0].value)) else h

  // ---- 仕様（宣言的な定義。不変条件だけが参照する） ----

  def specWinner(m: List[int], t: int, k: int): int = {
    val members = FORWARD.select(s => inGroup(m, s, t, k))
    members.foldl(-1, (acc, s) => if (members.indices().forall(i => members[i] == s or betterMod(m, s, members[i]))) s else acc)
  }

  def specRaw(m: List[int], o: List[int], b: List[int], t: int): int = {
    val ovrVals = FORWARD.select(s => ovrInTile(o, s, t))
    val afterL2 = if (ovrVals.length() == 0) b[t] else ovrVals.foldl(1000, (acc, s) => minInt(acc, o[s]))
    range(0, K).foldl(afterL2, (acc, k) => {
      val w = specWinner(m, t, k)
      if (w == -1) acc else acc + m[w]
    })
  }

  action recompute(m: List[int], o: List[int], b: List[int], h: int, kind: str, slot: int, value: int): bool = {
    val r = resolveImpl(m, o, b, FORWARD)
    all {
      mods' = m,
      ovrs' = o,
      base' = b,
      hp' = h,
      res' = r,
      total' = totalOf(r),
      hpAfter' = hpAfterOf(h, r),
      lastAction' = { kind: kind, slot: slot, value: value },
    }
  }

  action init = {
    nondet b0 = BASES.oneOf()
    nondet h = HPS.oneOf()
    val m = range(0, NSLOTS).foldl(List(), (acc, _i) => acc.append(NONE))
    val b = range(0, TILE_COUNT).foldl(List(), (acc, _t) => acc.append(b0))
    val r = resolveImpl(m, m, b, FORWARD)
    // TLA+ 変換は init と step で同じ action を共有できない（QNT409）ため、recompute と同じ代入をここに書く。
    all {
      mods' = m,
      ovrs' = m,
      base' = b,
      hp' = h,
      res' = r,
      total' = totalOf(r),
      hpAfter' = hpAfterOf(h, r),
      lastAction' = { kind: "Init", slot: -1, value: NONE },
    }
  }

  action addMod = {
    nondet s = 0.to(NSLOTS - 1).oneOf()
    nondet d = DELTAS.oneOf()
    all {
      countPresent(mods) < MAX_MODS,
      mods[s] == NONE,
      recompute(mods.replaceAt(s, d), ovrs, base, hp, "AddMod", s, d),
    }
  }

  action addOverride = {
    nondet s = 0.to(NSLOTS - 1).oneOf()
    nondet v = OVR_VALUES.oneOf()
    all {
      countPresent(ovrs) < MAX_OVRS,
      ovrs[s] == NONE,
      recompute(mods, ovrs.replaceAt(s, v), base, hp, "AddOverride", s, v),
    }
  }

  action idle = all {
    countPresent(mods) >= MAX_MODS,
    countPresent(ovrs) >= MAX_OVRS,
    recompute(mods, ovrs, base, hp, "Idle", -1, NONE),
  }

  action step = any { addMod, addOverride, idle }

  // ---- 不変条件 ----

  /** 値域・同時キー数の上限（§5.1.1）。 */
  val invBounds = and {
    countPresent(mods) <= MAX_MODS,
    countPresent(ovrs) <= MAX_OVRS,
    mods.indices().forall(s => mods[s] == NONE or DELTAS.contains(mods[s])),
    ovrs.indices().forall(s => ovrs[s] == NONE or OVR_VALUES.contains(ovrs[s])),
  }

  /** L3: 同一 stackKey（タイル単位評価ではタイル内）の applied は高々1件（二重加算しない）。 */
  val invL3AtMostOnePerKey = res.indices().forall(t =>
    range(0, K).foldl(true, (ok, k) => ok and res[t].applied.select(s => keyOf(s) == k).length() <= 1))

  /** L3: 実装の代表・合計が宣言的仕様（全順序の最大元・異種キー全加算）と一致する。 */
  val invL3MatchesSpec = res.indices().forall(t => and {
    res[t].raw == specRaw(mods, ovrs, base, t),
    range(0, K).foldl(true, (ok, k) => {
      val w = specWinner(mods, t, k)
      ok and (if (w == -1) res[t].applied.select(s => keyOf(s) == k).length() == 0 else res[t].applied.select(s => keyOf(s) == k) == List(w))
    }),
    res[t].applied.length() + res[t].suppressed.length() == FORWARD.select(s => and { mods[s] != NONE, tileOf(s) == t }).length(),
  })

  /** 評価順（正順・逆順・巡回）を入れ替えても代表・内訳・値が完全一致する（入力順非依存）。 */
  val invPermutationInvariant = and {
    resolveImpl(mods, ovrs, base, REVERSED) == res,
    resolveImpl(mods, ovrs, base, ROTATED) == res,
  }

  /** L2: Override 0件なら L1 を維持、1件以上なら最小値で置換。 */
  val invL2Override = res.indices().forall(t => {
    val present = FORWARD.select(s => ovrInTile(ovrs, s, t))
    val l3 = res[t].applied.foldl(0, (acc, s) => acc + mods[s])
    if (present.length() == 0) and { res[t].l2Winner == -1, res[t].l2Value == NONE, res[t].raw - l3 == base[t] }
    else and { res[t].l2Value == present.foldl(1000, (acc, s) => minInt(acc, ovrs[s])), res[t].raw - l3 == res[t].l2Value }
  })

  /** L4: クランプ（戦闘 >= 1・コスト/閾値/産出/回復量 >= 0・道路 >= 1）と HP 範囲。 */
  val invL4Clamp = and {
    res.indices().forall(t => and {
      res[t].value >= CLAMP_MIN,
      res[t].value == maxInt(CLAMP_MIN, res[t].raw),
      res[t].clampDelta == res[t].value - res[t].raw,
    }),
    CATEGORY != "combat" or res.indices().forall(t => res[t].value >= 1),
    CATEGORY != "road" or res.indices().forall(t => res[t].value >= 1),
    CATEGORY != "cost" or res.indices().forall(t => res[t].value >= 0),
    CATEGORY != "threshold" or res.indices().forall(t => res[t].value >= 0),
    CATEGORY != "heal" or and { 0 <= hpAfter, hpAfter <= MAX_HP },
  }

  /** タイル単位評価: 同種資源2マスはタイルごとに産出し、合計はタイル値の和（勢力単位の除重をしない）。 */
  val invPerTileTotal = total == res.foldl(0, (acc, x) => acc + x.value)

  val allInvariants = and {
    invBounds,
    invL3AtMostOnePerKey,
    invL3MatchesSpec,
    invPermutationInvariant,
    invL2Override,
    invL4Clamp,
    invPerTileTotal,
  }
}

// 発生元の表（idRank はインスタンス内 sourceId のコード単位順。MBT が実際の順序と照合する）。
module f9_origins {
  import f9_types.*

  // 戦闘（CombatAtkMod、-2..+4）: 地形（丘）・同種資源2マス（sourceId の辞書順で代表が決まる）・紋章。
  pure val COMBAT_ORIGINS: List[Origin] = List(
    { sourceKind: "feature", sourceId: "tile:1:feature:Hill", kindRank: 2, idRank: 1, tile: 0 },
    { sourceKind: "resource", sourceId: "tile:2:ore", kindRank: 3, idRank: 2, tile: 0 },
    { sourceKind: "resource", sourceId: "tile:5:ore", kindRank: 3, idRank: 3, tile: 0 },
    { sourceKind: "emblem", sourceId: "emblem:emblem_fang", kindRank: 7, idRank: 0, tile: 0 },
  )
  // 徴兵コスト（ConnectedCostDiscount、コスト差分 -8..+4）: 同種資源2マス・文明。
  pure val COST_ORIGINS: List[Origin] = List(
    { sourceKind: "resource", sourceId: "tile:2:iron", kindRank: 3, idRank: 1, tile: 0 },
    { sourceKind: "resource", sourceId: "tile:5:iron", kindRank: 3, idRank: 2, tile: 0 },
    { sourceKind: "civ", sourceId: "civ:industrial", kindRank: 6, idRank: 0, tile: 0 },
  )
  // 勝利閾値（VictoryThresholdMod、-8..+4）: 文明・紋章・技術。
  pure val THRESHOLD_ORIGINS: List[Origin] = List(
    { sourceKind: "civ", sourceId: "civ:economic", kindRank: 6, idRank: 0, tile: 0 },
    { sourceKind: "emblem", sourceId: "emblem:emblem_gold", kindRank: 7, idRank: 1, tile: 0 },
    { sourceKind: "tech", sourceId: "tech:Domestic", kindRank: 8, idRank: 2, tile: 0 },
  )
  // 安定産出（YieldMod scope tile、0..+4）: 同種資源2マス（別タイル）と同じタイルの施設。タイル単位評価（TILE_COUNT 2）。
  pure val YIELD_ORIGINS: List[Origin] = List(
    { sourceKind: "resource", sourceId: "tile:2:nectar", kindRank: 3, idRank: 1, tile: 0 },
    { sourceKind: "facility", sourceId: "tile:2:facility:Economic", kindRank: 4, idRank: 0, tile: 0 },
    { sourceKind: "resource", sourceId: "tile:5:nectar", kindRank: 3, idRank: 2, tile: 1 },
  )
  // 接続回復（AutoHealMod、0..+6）: 接続資源・ユニット種・紋章。
  pure val HEAL_ORIGINS: List[Origin] = List(
    { sourceKind: "resource", sourceId: "tile:2:nectar", kindRank: 3, idRank: 1, tile: 0 },
    { sourceKind: "unit", sourceId: "unit:default", kindRank: 5, idRank: 2, tile: 0 },
    { sourceKind: "emblem", sourceId: "emblem:emblem_pulse", kindRank: 7, idRank: 0, tile: 0 },
  )
  // 道路閾値（RoadThresholdOverride、1..3）: 同じタイルの特徴・資源・施設。
  pure val ROAD_ORIGINS: List[Origin] = List(
    { sourceKind: "feature", sourceId: "tile:3:feature:Forest", kindRank: 2, idRank: 1, tile: 0 },
    { sourceKind: "resource", sourceId: "tile:3:spore", kindRank: 3, idRank: 2, tile: 0 },
    { sourceKind: "facility", sourceId: "tile:3:facility:Economic", kindRank: 4, idRank: 0, tile: 0 },
  )
  pure val TWO_KEYS: List[str] = List("key_a", "key_b")
  // 異種キー4本の同時有効（§5.1.1「同時に有効な異種キー最大4」）: 資源と文明の2発生元 × キー4。
  pure val KEYS_ORIGINS: List[Origin] = List(
    { sourceKind: "resource", sourceId: "tile:2:ore", kindRank: 3, idRank: 1, tile: 0 },
    { sourceKind: "civ", sourceId: "civ:military", kindRank: 6, idRank: 0, tile: 0 },
  )
  pure val FOUR_KEYS: List[str] = List("key_a", "key_b", "key_c", "key_d")
}

module f9_compose_combat {
  import f9_origins.*
  import f9_compose_machine(
    CATEGORY = "combat", ORIGINS = COMBAT_ORIGINS, KEYS = TWO_KEYS, DELTAS = (-2).to(4), MAX_MODS = 3,
    OVR_VALUES = Set(), MAX_OVRS = 0, BASES = Set(1, 3), TILE_COUNT = 1, CLAMP_MIN = 1, HPS = Set(0), MAX_HP = 4,
  ).*
}

module f9_compose_keys {
  import f9_origins.*
  import f9_compose_machine(
    CATEGORY = "combat", ORIGINS = KEYS_ORIGINS, KEYS = FOUR_KEYS, DELTAS = (-2).to(4), MAX_MODS = 4,
    OVR_VALUES = Set(), MAX_OVRS = 0, BASES = Set(1), TILE_COUNT = 1, CLAMP_MIN = 1, HPS = Set(0), MAX_HP = 4,
  ).*
}

module f9_compose_cost {
  import f9_origins.*
  import f9_compose_machine(
    CATEGORY = "cost", ORIGINS = COST_ORIGINS, KEYS = TWO_KEYS, DELTAS = (-8).to(4), MAX_MODS = 3,
    OVR_VALUES = Set(), MAX_OVRS = 0, BASES = Set(2, 8), TILE_COUNT = 1, CLAMP_MIN = 0, HPS = Set(0), MAX_HP = 4,
  ).*
}

module f9_compose_threshold {
  import f9_origins.*
  import f9_compose_machine(
    CATEGORY = "threshold", ORIGINS = THRESHOLD_ORIGINS, KEYS = TWO_KEYS, DELTAS = (-8).to(4), MAX_MODS = 3,
    OVR_VALUES = Set(), MAX_OVRS = 0, BASES = Set(1, 6), TILE_COUNT = 1, CLAMP_MIN = 0, HPS = Set(0), MAX_HP = 4,
  ).*
}

module f9_compose_yield {
  import f9_origins.*
  import f9_compose_machine(
    CATEGORY = "yield", ORIGINS = YIELD_ORIGINS, KEYS = TWO_KEYS, DELTAS = 0.to(4), MAX_MODS = 3,
    OVR_VALUES = Set(), MAX_OVRS = 0, BASES = Set(1), TILE_COUNT = 2, CLAMP_MIN = 0, HPS = Set(0), MAX_HP = 4,
  ).*
}

module f9_compose_heal {
  import f9_origins.*
  import f9_compose_machine(
    CATEGORY = "heal", ORIGINS = HEAL_ORIGINS, KEYS = TWO_KEYS, DELTAS = 0.to(6), MAX_MODS = 3,
    OVR_VALUES = Set(), MAX_OVRS = 0, BASES = Set(1), TILE_COUNT = 1, CLAMP_MIN = 0, HPS = 1.to(4), MAX_HP = 4,
  ).*
}

module f9_compose_road {
  import f9_origins.*
  import f9_compose_machine(
    CATEGORY = "road", ORIGINS = ROAD_ORIGINS, KEYS = TWO_KEYS, DELTAS = Set(), MAX_MODS = 0,
    OVR_VALUES = 1.to(3), MAX_OVRS = 3, BASES = 1.to(3), TILE_COUNT = 1, CLAMP_MIN = 1, HPS = Set(0), MAX_HP = 4,
  ).*
}

// ============================================================================================
// ② 紋章上限3・重複取得・代替ボーナス・PRNG 消費回数・プール長（§4.2 真理値表）
// ============================================================================================
module f9_emblem_machine {
  import f9_types.*

  const MAX_CHOICES: int

  type Card = { id: str, treasury: int, science: int, heal: int, emblem: str }

  /** 三択プール5件（宣言順の効果）。emblem が "" なら紋章なし。tests/mbt/f9-model.ts の F9_EMBLEM_POOL と一致させる。 */
  pure val POOL: List[Card] = List(
    { id: "emblem_shell", treasury: 0, science: 0, heal: 0, emblem: "emblem_shell" },
    { id: "emblem_fang", treasury: 2, science: 0, heal: 0, emblem: "emblem_fang" },
    { id: "emblem_crystal", treasury: 0, science: 0, heal: 0, emblem: "emblem_crystal" },
    { id: "emblem_spike", treasury: 0, science: 1, heal: 0, emblem: "emblem_spike" },
    { id: "sage", treasury: 0, science: 6, heal: 2, emblem: "" },
  )
  pure val CANDIDATE_COUNT = 3
  pure val FALLBACK_TREASURY = 4
  pure val FALLBACK_SCIENCE = 4
  pure val MAX_EMBLEMS = 3
  pure val MAX_HP = 4
  pure val INITIAL_HP = 1

  var emblems: List[str]
  var treasury: int
  var science: int
  var actorHp: int
  var rngCalls: int
  var poolLen: int
  var choices: int
  /** row: 真理値表の行（0: 追加、1: 0〜2個で重複、2: 3個で新規、3: 3個で重複、-1: 紋章なしカード）。 */
  var last: { card: int, granted: str, fallback: bool, row: int, ownedBefore: int, dupBefore: bool }
  var rowsSeen: List[bool]

  pure def hasEmblem(es: List[str], e: str): bool = es.indices().exists(i => es[i] == e)

  action init = all {
    emblems' = List(),
    treasury' = 0,
    science' = 0,
    actorHp' = INITIAL_HP,
    rngCalls' = 0,
    poolLen' = POOL.length(),
    choices' = 0,
    last' = { card: -1, granted: "", fallback: false, row: -1, ownedBefore: 0, dupBefore: false },
    rowsSeen' = List(false, false, false, false),
  }

  /** 遺跡1件の三択（抽選で Mulberry32 を CANDIDATE_COUNT 回進め、プールは削らない）→ 選んだカードを宣言順に適用。 */
  action choose = {
    nondet c = 0.to(POOL.length() - 1).oneOf()
    val card = POOL[c]
    val owned = emblems.length()
    val dup = card.emblem != "" and hasEmblem(emblems, card.emblem)
    val isEmblem = card.emblem != ""
    val overflow = isEmblem and (owned >= MAX_EMBLEMS or dup)
    val row = if (not(isEmblem)) -1 else if (owned < MAX_EMBLEMS and not(dup)) 0 else if (owned < MAX_EMBLEMS) 1 else if (not(dup)) 2 else 3
    all {
      choices < MAX_CHOICES,
      emblems' = if (isEmblem and not(overflow)) emblems.append(card.emblem) else emblems,
      treasury' = treasury + card.treasury + (if (overflow) FALLBACK_TREASURY else 0),
      science' = science + card.science + (if (overflow) FALLBACK_SCIENCE else 0),
      actorHp' = minInt(MAX_HP, actorHp + card.heal),
      rngCalls' = rngCalls + CANDIDATE_COUNT,
      poolLen' = poolLen,
      choices' = choices + 1,
      last' = { card: c, granted: if (isEmblem and not(overflow)) card.emblem else "", fallback: overflow, row: row, ownedBefore: owned, dupBefore: dup },
      rowsSeen' = if (row >= 0) rowsSeen.replaceAt(row, true) else rowsSeen,
    }
  }

  action idle = all {
    choices >= MAX_CHOICES,
    emblems' = emblems, treasury' = treasury, science' = science, actorHp' = actorHp, rngCalls' = rngCalls,
    poolLen' = poolLen, choices' = choices, last' = last, rowsSeen' = rowsSeen,
  }

  action step = any { choose, idle }

  /** 実行時不変条件: 紋章は1勢力3個まで、同じ紋章を2個持たない。 */
  val invEmblemCap = and {
    emblems.length() <= MAX_EMBLEMS,
    emblems.indices().forall(i => emblems.indices().forall(j => i == j or emblems[i] != emblems[j])),
  }
  /** 紋章処理は抽選・プール長・提示数・PRNG 消費回数に影響しない。 */
  val invPrngAndPool = and { rngCalls == CANDIDATE_COUNT * choices, poolLen == POOL.length() }
  /** 真理値表（§4.2）: 紋章カードで所持 >= 3 または重複なら紋章を足さず代替ボーナス、それ以外は追加して代替なし。 */
  val invFallbackTruthTable = last.card == -1 or {
    val card = POOL[last.card]
    if (card.emblem == "") and { not(last.fallback), last.granted == "", last.row == -1 }
    else if (last.ownedBefore >= MAX_EMBLEMS or last.dupBefore) and { last.fallback, last.granted == "" }
    else and { not(last.fallback), last.granted == card.emblem }
  }
  val invHpRange = and { 0 <= actorHp, actorHp <= MAX_HP }
  val allInvariants = and { invEmblemCap, invPrngAndPool, invFallbackTruthTable, invHpRange }
}

module f9_emblem {
  import f9_emblem_machine(MAX_CHOICES = 6).*
}

// ============================================================================================
// 手番末の段階順序（§4.3 回復順序・§5.3 CaptureHeal・複数遺跡キュー）
// ============================================================================================
module f9_turnend_machine {
  import f9_types.*

  // 盤面（tests/mbt/f9-model.ts の F9_TURNEND_SCENARIO と一致させる）:
  //   0 A首都(平地) ─ 1 森(A) ─ 3 平地(中立) ─ 4 遺跡(中立) ─ 6 平地(B) ─ 7 B首都 ─ 8 平地(B, B0) ─ 9 平地(B, B1)
  //   0 ─ 2 蜜露茸(A, AutoHealMod +1 接続領) ─ 3、3 ─ 5 遺跡(中立) ─ 6、3 ─ 10 海、7 ─ 9、8 ─ 9
  pure val NTILES = 11
  pure val SEA = 10
  pure val FOREST = 1
  pure val CAPITAL_A = 0
  pure val CAPITAL_B = 7
  pure val RUINS: Set[int] = Set(4, 5)
  pure val ADJ: List[Set[int]] = List(
    Set(1, 2), Set(0, 3), Set(0, 3), Set(1, 2, 4, 5, 10), Set(3, 6), Set(3, 6), Set(4, 5, 7), Set(6, 8, 9), Set(7, 9), Set(7, 8), Set(3),
  )
  pure val INITIAL_OWNER: List[str] = List("A", "A", "A", "N", "N", "N", "B", "B", "B", "B", "N")
  pure val UNIT_IDS: List[str] = List("A0", "A1", "A2")
  /** A 部隊の置き場（森の自領・中立・遺跡2・敵領・B首都・海）。B0・B1 は 8・9 に固定。 */
  pure val POSITIONS: Set[int] = Set(1, 3, 4, 5, 6, 7, 10)
  pure val HPS: Set[int] = 1.to(4)
  pure val MAX_HP = 4
  pure val HEAL_AMOUNT = 1
  pure val NECTAR_AUTO_HEAL = 1
  pure val NECTAR_TILE = 2
  pure val CAPTURE_HEAL = 1
  pure val FOREST_REGEN = 1
  pure val MAX_EMBLEMS = 3
  pure val FALLBACK_TREASURY = 4
  pure val FALLBACK_SCIENCE = 4

  type Unit = { id: str, pos: int, hp: int }
  type Pending = { unit: int, tile: int }
  type Card = { id: str, treasury: int, science: int, heal: int, emblem: str }
  /** stage: capture / ruins_offer / capture_heal / ruins / game_end / production / connected_heal / terrain_regenerate。 */
  type Ev = { stage: str, unit: str, tile: int, amount: int, prev: str, treasury: int, science: int, emblem: str, fallback: bool }
  type Work = { units: List[Unit], owner: List[str], pending: List[Pending], events: List[Ev] }
  /**
   * 決着（status Finished）に到達した時点のゲーム状態の写し（M14-A1-M5）。valid は決着済みか。手番出力の stepEvents と
   * 行為の記録 lastAction 以外の全状態（部隊の位置・HP、領有、探索済み、遺跡キュー、紋章、フェーズ、状態、手番ログ）を持つ。
   */
  type Snapshot = {
    valid: bool, units: List[Unit], owner: List[str], explored: List[bool], pending: List[Pending], emblems: List[str],
    phase: str, status: str, turnLog: List[Ev],
  }
  pure val NO_SNAPSHOT: Snapshot = {
    valid: false, units: List(), owner: List(), explored: List(), pending: List(), emblems: List(), phase: "", status: "", turnLog: List(),
  }
  /** 遷移後の状態が決着していれば、その写しを記録する（決着前は NO_SNAPSHOT のまま）。 */
  pure def snapshotIfFinished(
    prev: Snapshot, units: List[Unit], owner: List[str], explored: List[bool], pending: List[Pending], emblems: List[str],
    phase: str, status: str, turnLog: List[Ev],
  ): Snapshot =
    if (prev.valid or status != "Finished") prev
    else { valid: true, units: units, owner: owner, explored: explored, pending: pending, emblems: emblems, phase: phase, status: status, turnLog: turnLog }

  /** 三択プール3件（プール長 = 提示数なので Mulberry32 を消費せず先頭3件を提示する）。 */
  pure val CARDS: List[Card] = List(
    { id: "ruins_treasure", treasury: 3, science: 0, heal: 0, emblem: "" },
    { id: "ruins_sage", treasury: 0, science: 1, heal: 2, emblem: "" },
    { id: "ruins_shell", treasury: 0, science: 0, heal: 0, emblem: "emblem_shell" },
  )

  var units: List[Unit]
  var owner: List[str]
  var explored: List[bool]
  var pending: List[Pending]
  var emblems: List[str]
  var phase: str
  var status: str
  var stepEvents: List[Ev]
  var turnLog: List[Ev]
  var lastAction: { kind: str, choice: int }
  var actionsAfterFinish: int
  /** 決着時点の全状態の写し（決着前は NO_SNAPSHOT）。決着後のあらゆる遷移でこの写しと現在状態が完全一致することを検査する。 */
  var finishedSnapshot: Snapshot

  pure def ev(stage: str, unit: str, tile: int, amount: int): Ev =
    { stage: stage, unit: unit, tile: tile, amount: amount, prev: "", treasury: 0, science: 0, emblem: "", fallback: false }

  pure def isLand(t: int): bool = t != SEA

  /** ① 領有確定（sortedUnitIds 順）: 未領有の陸マスを領有し、未探索遺跡は保留キューへ、CaptureHeal を1回だけ。 */
  pure def captureStep(w: Work, i: int, explored: List[bool]): Work = {
    val u = w.units[i]
    val t = u.pos
    if (not(isLand(t)) or w.owner[t] == "A" or u.hp <= 0) w
    else {
      val prevOwner = w.owner[t]
      // capture の amount は領有確定の直前の HP（CaptureHeal が発火すべきかを不変条件で確かめるため）。
      val capEv = { ...ev("capture", u.id, t, u.hp), prev: prevOwner }
      val isRuins = RUINS.contains(t) and not(explored[t])
      val offer = if (isRuins) List(ev("ruins_offer", u.id, t, 0)) else List()
      val healed = minInt(MAX_HP, u.hp + CAPTURE_HEAL)
      val heal = if (healed > u.hp) List({ ...ev("capture_heal", u.id, t, healed - u.hp), prev: prevOwner }) else List()
      {
        units: w.units.replaceAt(i, { ...u, hp: healed }),
        owner: w.owner.replaceAt(t, "A"),
        pending: if (isRuins) w.pending.append({ unit: i, tile: t }) else w.pending,
        events: w.events.append(capEv).concat(offer).concat(heal),
      }
    }
  }

  /** ② 補給: A 首都から A 領の陸マスをたどる（B 部隊は 8・9 にいて A 領にはならない）。 */
  pure def connectedOf(ow: List[str]): Set[int] = {
    val passable = 0.to(NTILES - 1).filter(t => isLand(t) and ow[t] == "A")
    val start = if (passable.contains(CAPITAL_A)) Set(CAPITAL_A) else Set()
    range(0, NTILES).foldl(start, (reach, _i) => reach.union(passable.filter(t => reach.exists(r => ADJ[r].contains(t)))))
  }

  /** ②〜⑤（最後の遺跡選択の後に1回だけ）。③ で首都陥落なら即時決着し、④・⑤ は一切実行しない。 */
  pure def finalize(us: List[Unit], ow: List[str], events: List[Ev]): { units: List[Unit], events: List[Ev], phase: str, status: str } = {
    val conn = connectedOf(ow)
    // ③ 首都陥落の判定（B 首都が B 領でなくなった）と、成立時の即時決着リターン（④・⑤ を実行しない）。
    val fell = ow[CAPITAL_B] != "B"
    val halted = fell
    val afterFall = if (fell) events.append(ev("game_end", "", CAPITAL_B, 0)) else events
    if (halted) {
      { units: us, events: afterFall, phase: "GameOver", status: "Finished" }
    } else {
      val produced = afterFall.append(ev("production", "", CAPITAL_A, 0))
      // ⑤-1: 接続自領で healAmount + AutoHealMod（接続領の蜜露茸 +1）。
      val step = HEAL_AMOUNT + (if (conn.contains(NECTAR_TILE)) NECTAR_AUTO_HEAL else 0)
      val afterConnected = range(0, us.length()).foldl({ units: us, events: produced }, (acc, i) => {
        val u = acc.units[i]
        if (u.hp > 0 and u.hp < MAX_HP and conn.contains(u.pos) and ow[u.pos] == "A") {
          val nh = minInt(MAX_HP, u.hp + step)
          { units: acc.units.replaceAt(i, { ...u, hp: nh }), events: acc.events.append(ev("connected_heal", u.id, u.pos, nh - u.hp)) }
        } else acc
      })
      // ⑤-2: TerrainRegenerate（森の上なら補給に関わらず +1）。
      val afterRegen = range(0, us.length()).foldl(afterConnected, (acc, i) => {
        val u = acc.units[i]
        if (u.hp > 0 and u.hp < MAX_HP and u.pos == FOREST) {
          val nh = minInt(MAX_HP, u.hp + FOREST_REGEN)
          { units: acc.units.replaceAt(i, { ...u, hp: nh }), events: acc.events.append(ev("terrain_regenerate", u.id, u.pos, nh - u.hp)) }
        } else acc
      })
      { units: afterRegen.units, events: afterRegen.events, phase: if (fell) "GameOver" else "Settled", status: if (fell) "Finished" else "Playing" }
    }
  }

  action init = {
    nondet p0 = POSITIONS.oneOf()
    nondet p1 = POSITIONS.oneOf()
    nondet p2 = POSITIONS.oneOf()
    nondet h0 = HPS.oneOf()
    nondet h1 = HPS.oneOf()
    nondet h2 = HPS.oneOf()
    all {
      p0 != p1, p0 != p2, p1 != p2,
      units' = List({ id: "A0", pos: p0, hp: h0 }, { id: "A1", pos: p1, hp: h1 }, { id: "A2", pos: p2, hp: h2 }),
      owner' = INITIAL_OWNER,
      explored' = range(0, NTILES).foldl(List(), (acc, _t) => acc.append(false)),
      pending' = List(),
      emblems' = List(),
      phase' = "PlayerTurn",
      status' = "Playing",
      stepEvents' = List(),
      turnLog' = List(),
      lastAction' = { kind: "Init", choice: -1 },
      actionsAfterFinish' = 0,
      finishedSnapshot' = NO_SNAPSHOT,
    }
  }

  action endPlayerTurn = {
    val w = range(0, units.length()).foldl({ units: units, owner: owner, pending: List(), events: List() }, (acc, i) => captureStep(acc, i, explored))
    all {
      phase == "PlayerTurn",
      explored' = explored,
      emblems' = emblems,
      lastAction' = { kind: "EndPlayerTurn", choice: -1 },
      actionsAfterFinish' = actionsAfterFinish + (if (status == "Finished") 1 else 0),
      owner' = w.owner,
      if (w.pending.length() > 0) all {
        units' = w.units,
        pending' = w.pending,
        phase' = "RuinsChoice",
        status' = status,
        stepEvents' = w.events,
        turnLog' = turnLog.concat(w.events),
        finishedSnapshot' = snapshotIfFinished(finishedSnapshot, w.units, w.owner, explored, w.pending, emblems, "RuinsChoice", status, turnLog.concat(w.events)),
      } else {
        val f = finalize(w.units, w.owner, w.events)
        all {
          units' = f.units,
          pending' = List(),
          phase' = f.phase,
          status' = f.status,
          stepEvents' = f.events,
          turnLog' = turnLog.concat(f.events),
          finishedSnapshot' = snapshotIfFinished(finishedSnapshot, f.units, w.owner, explored, List(), emblems, f.phase, f.status, turnLog.concat(f.events)),
        }
      },
    }
  }

  action chooseRuinsReward = {
    nondet c = 0.to(CARDS.length() - 1).oneOf()
    val hd = pending[0]
    val rest = pending.slice(1, pending.length())
    val card = CARDS[c]
    val u = units[hd.unit]
    val isEmblem = card.emblem != ""
    val overflow = isEmblem and (emblems.length() >= MAX_EMBLEMS or emblems.indices().exists(i => emblems[i] == card.emblem))
    val tr = card.treasury + (if (overflow) FALLBACK_TREASURY else 0)
    val sc = card.science + (if (overflow) FALLBACK_SCIENCE else 0)
    val nh = if (u.hp > 0) minInt(MAX_HP, u.hp + card.heal) else u.hp
    val us = units.replaceAt(hd.unit, { ...u, hp: nh })
    val ruinsEv = { ...ev("ruins", u.id, hd.tile, 0), treasury: tr, science: sc, emblem: if (isEmblem and not(overflow)) card.emblem else "", fallback: overflow }
    val newEmblems = if (isEmblem and not(overflow)) emblems.append(card.emblem) else emblems
    all {
      phase == "RuinsChoice",
      pending.length() > 0,
      explored' = explored.replaceAt(hd.tile, true),
      emblems' = newEmblems,
      owner' = owner,
      lastAction' = { kind: "ChooseRuinsReward", choice: c },
      actionsAfterFinish' = actionsAfterFinish + (if (status == "Finished") 1 else 0),
      if (rest.length() > 0) all {
        units' = us,
        pending' = rest,
        phase' = "RuinsChoice",
        status' = status,
        stepEvents' = List(ruinsEv),
        turnLog' = turnLog.append(ruinsEv),
        finishedSnapshot' = snapshotIfFinished(finishedSnapshot, us, owner, explored.replaceAt(hd.tile, true), rest, newEmblems, "RuinsChoice", status, turnLog.append(ruinsEv)),
      } else {
        val f = finalize(us, owner, List(ruinsEv))
        all {
          units' = f.units,
          pending' = List(),
          phase' = f.phase,
          status' = f.status,
          stepEvents' = f.events,
          turnLog' = turnLog.concat(f.events),
          finishedSnapshot' = snapshotIfFinished(finishedSnapshot, f.units, owner, explored.replaceAt(hd.tile, true), List(), newEmblems, f.phase, f.status, turnLog.concat(f.events)),
        }
      },
    }
  }

  /** 手番の終わり（Settled）・決着後（GameOver）は状態を一切変えない（決着後完全凍結）。 */
  action idle = all {
    phase == "Settled" or phase == "GameOver",
    units' = units, owner' = owner, explored' = explored, pending' = pending, emblems' = emblems, phase' = phase, status' = status,
    stepEvents' = List(), turnLog' = turnLog, lastAction' = { kind: "Idle", choice: -1 }, actionsAfterFinish' = actionsAfterFinish,
    finishedSnapshot' = finishedSnapshot,
  }

  action step = any { endPlayerTurn, chooseRuinsReward, idle }

  // ---- 不変条件 ----

  pure def stageRank(s: str): int =
    if (s == "capture" or s == "ruins_offer" or s == "capture_heal") 1
    else if (s == "ruins") 2
    else if (s == "game_end") 3
    else if (s == "production") 4
    else if (s == "connected_heal") 5
    else if (s == "terrain_regenerate") 6
    else 0

  pure def stagesOf(log: List[Ev]): List[str] = log.foldl(List(), (acc, e) => acc.append(e.stage))
  pure def countStageUnit(log: List[Ev], s: str, u: str): int = log.foldl(0, (n, e) => if (e.stage == s and e.unit == u) n + 1 else n)

  val invNoStack = units.indices().forall(i => units.indices().forall(j => i == j or units[i].pos != units[j].pos))
  val invHpRange = units.indices().forall(i => and { 1 <= units[i].hp, units[i].hp <= MAX_HP })
  val invSeaNeverOwned = owner[SEA] == "N"
  val invEmblemCap = and {
    emblems.length() <= MAX_EMBLEMS,
    emblems.indices().forall(i => emblems.indices().forall(j => i == j or emblems[i] != emblems[j])),
  }
  /** 段階順序: ①（領有・CaptureHeal・遺跡提示）→ 遺跡選択 → ③ 決着 → ④ 生産 → ⑤ 接続回復 → ⑤ 森再生 の順にしか並ばない。 */
  val invStageOrder = turnLog.indices().forall(i => turnLog.indices().forall(j => i >= j or stageRank(turnLog[i].stage) <= stageRank(turnLog[j].stage)))
  /** ③ 首都陥落で決着した手番は ④・⑤ を一切実行しない。 */
  val invHaltAfterCapitalFall = countIf(stagesOf(turnLog), "game_end") == 0 or and {
    countIf(stagesOf(turnLog), "production") == 0,
    countIf(stagesOf(turnLog), "connected_heal") == 0,
    countIf(stagesOf(turnLog), "terrain_regenerate") == 0,
  }
  /** 遺跡選択待ちの間は ②〜⑤ が未実行。 */
  val invNoFinalizeWhilePending = phase != "RuinsChoice" or and {
    pending.length() > 0,
    countIf(stagesOf(turnLog), "production") == 0,
    countIf(stagesOf(turnLog), "game_end") == 0,
    countIf(stagesOf(turnLog), "connected_heal") == 0,
  }
  /** 0連鎖・各段階1回: CaptureHeal・接続回復・森再生は1手番1部隊1回、生産は1回、決着も1回。 */
  val invOncePerStage = and {
    UNIT_IDS.indices().forall(i => and {
      countStageUnit(turnLog, "capture_heal", UNIT_IDS[i]) <= 1,
      countStageUnit(turnLog, "connected_heal", UNIT_IDS[i]) <= 1,
      countStageUnit(turnLog, "terrain_regenerate", UNIT_IDS[i]) <= 1,
      countStageUnit(turnLog, "ruins", UNIT_IDS[i]) <= 1,
    }),
    countIf(stagesOf(turnLog), "production") <= 1,
    countIf(stagesOf(turnLog), "game_end") <= 1,
  }
  /** CaptureHeal はそのマスを新たに自領へ変えた部隊にだけ発火する（中立・敵領奪取を問わず）。 */
  val invCaptureHealOnlyOnCapture = turnLog.indices().forall(i => turnLog[i].stage != "capture_heal" or
    turnLog.indices().exists(j => and { j < i, turnLog[j].stage == "capture", turnLog[j].unit == turnLog[i].unit, turnLog[j].prev != "A" }))
  /** CaptureHeal は新たに自領へ変えたマス（中立・敵領奪取を問わず）で、HP が上限未満の部隊に必ず1回発火する。 */
  val invCaptureHealFires = turnLog.indices().forall(i => or {
    turnLog[i].stage != "capture",
    turnLog[i].amount >= MAX_HP,
    turnLog.indices().exists(j => and { j > i, turnLog[j].stage == "capture_heal", turnLog[j].unit == turnLog[i].unit, turnLog[j].prev == turnLog[i].prev }),
  })
  /** ③ B 首都を奪った手番は、②〜⑤ に到達した時点で必ず決着している（首都陥落判定の欠落を検出する）。 */
  val invCapitalFallDecides = (phase != "Settled" and phase != "GameOver") or owner[CAPITAL_B] == "B" or and { status == "Finished", phase == "GameOver" }
  /** 遺跡キューは sortedUnitIds 昇順で処理する。 */
  val invQueueOrder = and {
    pending.indices().forall(i => pending.indices().forall(j => i >= j or pending[i].unit < pending[j].unit)),
    turnLog.indices().forall(i => turnLog.indices().forall(j => i >= j or turnLog[i].stage != "ruins" or turnLog[j].stage != "ruins" or turnLog[i].unit != turnLog[j].unit)),
  }
  /**
   * 決着後完全凍結・有限停止（M14-A1-M5）。決着後は idle しか有効でなく（actionsAfterFinish == 0）、決着時点で記録した全状態の写し
   * finishedSnapshot と現在状態（部隊の位置・HP、領有、探索済み、遺跡キュー、紋章、フェーズ、状態、手番ログ）が完全一致する。
   * 決着前は写しを持たない。
   */
  val invFrozenAfterFinish = and {
    actionsAfterFinish == 0,
    status != "Finished" or and { phase == "GameOver", pending.length() == 0 },
    turnLog.length() <= 20,
    if (status == "Finished") finishedSnapshot == {
      valid: true, units: units, owner: owner, explored: explored, pending: pending, emblems: emblems, phase: phase, status: status, turnLog: turnLog,
    } else finishedSnapshot == NO_SNAPSHOT,
  }

  val allInvariants = and {
    invNoStack, invHpRange, invSeaNeverOwned, invEmblemCap, invStageOrder, invHaltAfterCapitalFall,
    invNoFinalizeWhilePending, invOncePerStage, invCaptureHealOnlyOnCapture, invCaptureHealFires, invCapitalFallDecides,
    invQueueOrder, invFrozenAfterFinish,
  }
}

module f9_turnend {
  import f9_turnend_machine.*
}

// ============================================================================================
// ③ M9/M10 の非対称補正（経済 -6・科学 -4・初期技術・偵察初回1歩）
// ============================================================================================
module f9_civ_machine {
  import f9_types.*

  /** tests/mbt/f9-model.ts の F9_CIV_RULESET（baseConfig.economicVictoryTreasury・medievalTechCost）と一致させる。 */
  pure val ECON_BASE = 90
  pure val MEDIEVAL_BASE = 36
  pure val CIV_IDS: List[str] = List("none", "economic", "science", "military", "scout")
  pure def econDelta(c: str): int = if (c == "economic") -6 else 0
  pure def medievalDelta(c: str): int = if (c == "science") -4 else 0
  pure def initialTechs(c: str): List[str] = if (c == "military") List("Combat") else List()
  pure def scoutMode(c: str): str = if (c == "scout") "first_step_once" else "standard"

  var civ: List[str]
  var econ: List[int]
  var medieval: List[int]
  var techs: List[List[str]]
  var scout: List[str]

  action init = {
    nondet a = 0.to(CIV_IDS.length() - 1).oneOf()
    nondet b = 0.to(CIV_IDS.length() - 1).oneOf()
    val cs = List(CIV_IDS[a], CIV_IDS[b])
    all {
      civ' = cs,
      econ' = cs.foldl(List(), (acc, c) => acc.append(maxInt(0, ECON_BASE + econDelta(c)))),
      medieval' = cs.foldl(List(), (acc, c) => acc.append(maxInt(0, MEDIEVAL_BASE + medievalDelta(c)))),
      techs' = cs.foldl(List(), (acc, c) => acc.append(initialTechs(c))),
      scout' = cs.foldl(List(), (acc, c) => acc.append(scoutMode(c))),
    }
  }

  action step = all { civ' = civ, econ' = econ, medieval' = medieval, techs' = techs, scout' = scout }

  /** 片方の文明の補正は相手へ波及しない（非対称）。実行時閾値は L4 で >= 0。 */
  val invAsymmetry = range(0, 2).foldl(true, (ok, p) => ok and and {
    econ[p] == maxInt(0, ECON_BASE + econDelta(civ[p])),
    medieval[p] == maxInt(0, MEDIEVAL_BASE + medievalDelta(civ[p])),
    techs[p] == initialTechs(civ[p]),
    scout[p] == scoutMode(civ[p]),
    econ[p] >= 0,
    medieval[p] >= 0,
  })
  val allInvariants = invAsymmetry
}

module f9_civ {
  import f9_civ_machine.*
}

// ============================================================================================
// ④ 霧の非干渉（§4.4.1）: 公開観測が同一の2状態で、予測（UI・限定情報 AI）が完全一致する
// ============================================================================================
module f9_fog_machine {
  import f9_types.*

  // A1（マス5）が霧の縁の B1（マス9、遺跡）を近接攻撃する予測（tests/unit/helpers/m14-island-fixtures.ts の小型浮島）。
  // 公開: B1 の HP・A の自軍紋章（棘牙 +1 攻撃）。非公開: B の紋章（硬殻 +1 防御）・霧の奥の甲殻菌床の接続（+1 防御）。
  pure val ATTACK = 3
  pure val COUNTER_ATTACK = 3
  pure val UNCERTAIN = true

  type Hidden = { shell: bool, chitin: bool }
  type Public = { defHp: int, ownFang: bool }
  type Obs = { defHp: int, ownFang: bool, opponentEmblemsVisible: bool }
  type Pred = { first: int, killed: bool, counter: int, uncertain: bool }

  var pub: Public
  var hidden1: Hidden
  var hidden2: Hidden
  var obs1: Obs
  var obs2: Obs
  var pred1: Pred
  var pred2: Pred
  var truth1: int
  var truth2: int
  var phase: str

  pure def project(p: Public, _h: Hidden): Obs = { defHp: p.defHp, ownFang: p.ownFang, opponentEmblemsVisible: false }
  /** 予測は観測（＋公開 Ruleset の定数）だけから計算する。 */
  pure def predict(o: Obs): Pred = {
    val first = maxInt(1, ATTACK + (if (o.ownFang) 1 else 0))
    val killed = first >= o.defHp
    { first: first, killed: killed, counter: if (killed) NONE else COUNTER_ATTACK, uncertain: UNCERTAIN }
  }
  /** 実行（真状態）: 非公開の防御効果も評価する（異種 stackKey なので全加算、L4 >= 1）。 */
  pure def execute(p: Public, h: Hidden): int =
    maxInt(1, ATTACK + (if (p.ownFang) 1 else 0) - (if (h.shell) 1 else 0) - (if (h.chitin) 1 else 0))

  pure val HIDDENS: Set[Hidden] = Set(
    { shell: false, chitin: false }, { shell: true, chitin: false }, { shell: false, chitin: true }, { shell: true, chitin: true },
  )
  pure val NO_PRED: Pred = { first: NONE, killed: false, counter: NONE, uncertain: false }

  action init = {
    nondet hp = 1.to(4).oneOf()
    nondet fang = Set(false, true).oneOf()
    nondet h1 = HIDDENS.oneOf()
    nondet h2 = HIDDENS.oneOf()
    val p = { defHp: hp, ownFang: fang }
    all {
      pub' = p, hidden1' = h1, hidden2' = h2,
      obs1' = project(p, h1), obs2' = project(p, h2),
      pred1' = NO_PRED, pred2' = NO_PRED,
      truth1' = execute(p, h1), truth2' = execute(p, h2),
      phase' = "Observed",
    }
  }

  action predictBoth = all {
    phase == "Observed",
    pred1' = predict(obs1), pred2' = predict(obs2),
    pub' = pub, hidden1' = hidden1, hidden2' = hidden2, obs1' = obs1, obs2' = obs2, truth1' = truth1, truth2' = truth2,
    phase' = "Predicted",
  }

  action idle = all {
    phase == "Predicted",
    pub' = pub, hidden1' = hidden1, hidden2' = hidden2, obs1' = obs1, obs2' = obs2,
    pred1' = pred1, pred2' = pred2, truth1' = truth1, truth2' = truth2, phase' = phase,
  }

  action step = any { predictBoth, idle }

  /** 公開観測が同一なら予測（数値・撃破・反撃・不確実フラグ）は完全一致する。 */
  val invFogNonInterference = obs1 != obs2 or pred1 == pred2
  /** 観測は非公開の差に依存しない（射影が同じ公開状態から同じ観測を作る）。 */
  val invObservationIgnoresHidden = and { obs1 == project(pub, hidden1), obs1 == obs2, not(obs1.opponentEmblemsVisible) }
  /** 予測は L4（>= 1）を満たす。 */
  val invPredClamp = phase != "Predicted" or and { pred1.first >= 1, pred2.first >= 1, truth1 >= 1, truth2 >= 1 }
  val allInvariants = and { invFogNonInterference, invObservationIgnoresHidden, invPredClamp }
}

module f9_fog {
  import f9_fog_machine.*
}

// ============================================================================================
// quint test 用の決定論テスト（npm run formal:test:f9）。純関数（解決・段階順序・予測）を固定入力で確かめる。
// ============================================================================================
module f9_tests_compose {
  import f9_types.*
  import f9_origins.*
  import f9_compose_machine(
    CATEGORY = "combat", ORIGINS = COMBAT_ORIGINS, KEYS = TWO_KEYS, DELTAS = (-2).to(4), MAX_MODS = 3,
    OVR_VALUES = Set(), MAX_OVRS = 0, BASES = Set(1, 3), TILE_COUNT = 1, CLAMP_MIN = 1, HPS = Set(0), MAX_HP = 4,
  ).*

  pure val EMPTY8: List[int] = List(NONE, NONE, NONE, NONE, NONE, NONE, NONE, NONE)
  // key_a に 丘 -2・tile:2:ore +2・tile:5:ore +2（|delta| 同値・符号混在・同種資源2マス）。
  pure val CONFLICT: List[int] = EMPTY8.replaceAt(0, -2).replaceAt(2, 2).replaceAt(4, 2)

  run equalAbsRepresentativeTest = {
    val r = resolveImpl(CONFLICT, EMPTY8, List(3), FORWARD)[0]
    all { assert(r.applied == List(2)), assert(r.suppressed == List(0, 4)), assert(r.raw == 5), assert(r.value == 5) }
  }
  run permutationInvariantTest = all {
    assert(resolveImpl(CONFLICT, EMPTY8, List(3), REVERSED) == resolveImpl(CONFLICT, EMPTY8, List(3), FORWARD)),
    assert(resolveImpl(CONFLICT, EMPTY8, List(3), ROTATED) == resolveImpl(CONFLICT, EMPTY8, List(3), FORWARD)),
  }
  run crossKeyAdditiveTest = {
    val m = EMPTY8.replaceAt(2, 2).replaceAt(3, 1).replaceAt(7, 1)
    val r = resolveImpl(m, EMPTY8, List(3), FORWARD)[0]
    all { assert(r.applied == List(2, 3)), assert(r.suppressed == List(7)), assert(r.raw == 6) }
  }
  run combatClampTest = {
    val r = resolveImpl(EMPTY8.replaceAt(0, -2), EMPTY8, List(1), FORWARD)[0]
    all { assert(r.raw == -1), assert(r.value == 1), assert(r.clampDelta == 2) }
  }
}

module f9_tests_road {
  import f9_types.*
  import f9_origins.*
  import f9_compose_machine(
    CATEGORY = "road", ORIGINS = ROAD_ORIGINS, KEYS = TWO_KEYS, DELTAS = Set(), MAX_MODS = 0,
    OVR_VALUES = 1.to(3), MAX_OVRS = 3, BASES = 1.to(3), TILE_COUNT = 1, CLAMP_MIN = 1, HPS = Set(0), MAX_HP = 4,
  ).*

  pure val EMPTY6: List[int] = List(NONE, NONE, NONE, NONE, NONE, NONE)

  run noOverrideKeepsBaseTest = {
    val r = resolveImpl(EMPTY6, EMPTY6, List(2), FORWARD)[0]
    all { assert(r.l2Winner == -1), assert(r.value == 2) }
  }
  run overrideReplacesUpTest = assert(resolveImpl(EMPTY6, EMPTY6.replaceAt(2, 3), List(1), FORWARD)[0].value == 3)
  run overrideMinConflictTest = {
    // 特徴（kindRank 2）と資源（3）が同値 1、施設が 2 → 代表は特徴（slot 0）。
    val r = resolveImpl(EMPTY6, EMPTY6.replaceAt(0, 1).replaceAt(2, 1).replaceAt(4, 2), List(3), FORWARD)[0]
    all { assert(r.l2Winner == 0), assert(r.l2Value == 1), assert(r.ovrSuppressed == List(2, 4)), assert(r.value == 1) }
  }
}

module f9_tests_turnend {
  import f9_types.*
  import f9_turnend_machine.*

  pure val U3: List[Unit] = List({ id: "A0", pos: 4, hp: 1 }, { id: "A1", pos: 1, hp: 1 }, { id: "A2", pos: 10, hp: 2 })

  run captureAndQueueTest = {
    val w = range(0, 3).foldl({ units: U3, owner: INITIAL_OWNER, pending: List(), events: List() }, (acc, i) => captureStep(acc, i, INITIAL_OWNER.foldl(List(), (l, _o) => l.append(false))))
    all {
      assert(w.pending == List({ unit: 0, tile: 4 })),
      assert(w.units[0].hp == 2),
      assert(w.owner[4] == "A"),
      assert(w.owner[SEA] == "N"),
      assert(w.events.foldl(List(), (l, e) => l.append(e.stage)) == List("capture", "ruins_offer", "capture_heal")),
    }
  }
  run finalizeOrderTest = {
    val f = finalize(U3, INITIAL_OWNER, List())
    all {
      assert(f.phase == "Settled"),
      assert(f.events.foldl(List(), (l, e) => l.append(e.stage)) == List("production", "connected_heal", "terrain_regenerate")),
      assert(f.units[1].hp == MAX_HP),
    }
  }
  run capitalFallHaltsTest = {
    val f = finalize(U3, INITIAL_OWNER.replaceAt(CAPITAL_B, "A"), List())
    all { assert(f.phase == "GameOver"), assert(f.events.foldl(List(), (l, e) => l.append(e.stage)) == List("game_end")), assert(f.units == U3) }
  }
  run connectedOfTest = all {
    assert(connectedOf(INITIAL_OWNER) == Set(0, 1, 2)),
    assert(connectedOf(INITIAL_OWNER.replaceAt(4, "A")) == Set(0, 1, 2)),
    assert(connectedOf(INITIAL_OWNER.replaceAt(3, "A").replaceAt(4, "A")) == Set(0, 1, 2, 3, 4)),
  }
}

module f9_tests_fog {
  import f9_types.*
  import f9_fog_machine.*

  run predictionIgnoresHiddenTest = {
    val p = { defHp: 4, ownFang: true }
    val h1 = { shell: false, chitin: false }
    val h2 = { shell: true, chitin: true }
    all {
      assert(project(p, h1) == project(p, h2)),
      assert(predict(project(p, h1)) == predict(project(p, h2))),
      assert(execute(p, h1) == 4),
      assert(execute(p, h2) == 2),
      assert(predict(project(p, h1)).killed),
    }
  }
}
