// M5c F7: 遺跡の選択式報酬フレームワーク（RuinsRewardChoice フェーズ・行動枠0・複数遺跡キュー・霧の下での phase と保留の秘匿）を、
// F6（ハイブリッド霧・観測射影、M5a）に重ねたモデル（docs/decisions/decision-log.md §12 の M5c-01〜M5c-06、docs/m5c-ruins-choice-plan.md）。
//
// コアの型・盤面・規則（f5_types・f5_rules）は import し、霧の型と純粋関数は F6 の f6_types を f7_types に写す（F6 のファイルを import すると
// その全インスタンスまで型表に入り TLA+ 変換が文字列長の上限を超えるため）。M1〜M5a の 18 本の .qnt は変更しない（SHA-256 は不変）。
// 状態機械 f7_machine は F6 の f6_machine と同じ遷移（観測18項目＋霧の1次変数3つ）に、選択フェーズの1次変数 f7Phase・pendingRuinsChoices を
// 加えたもの。Quint の action は遷移後の変数を読めないので、F6 の機械を import せず、遷移を写して選択フェーズの割り当てを足した。
//
// 選択フェーズの規則（M5c-01〜M5c-03）:
//   EndPlayerTurn は f7Phase = F7PlayerTurn のときだけ。① 領有確定（滞在陸マスの領有・防衛施設の占領破壊・先着収入）で、未探索の遺跡の
//   初回領有が1件以上あり RUINS_CHOICE_ENABLED = true なら、その遺跡は探索済みにせず報酬も加えず、部隊 ID の標準順（A0, A1, A2, B0, B1, B2）で
//   pendingRuinsChoices に { unitId, tileId, candidates } を積み、f7Phase = F7RuinsRewardChoice として ②〜⑧ を保留する（行動枠・手番は変えない）。
//   RUINS_CHOICE_ENABLED = false なら F6 と同じく即時に探索済み・報酬加算・探索数 +1 し、そのまま ②〜⑧ へ進む。
//   ChooseRuinsReward(choiceIndex) は F7RuinsRewardChoice かつキューが空でなく 0 <= choiceIndex < 先頭の候補数のときだけ。行動枠は消費しない
//   （残り0でも選べる）。先頭の遺跡を探索済みにし、探索数 +1、選んだ候補の資金・科学・回復（対象の部隊）を加える。キューが残れば待機、空になった
//   瞬間に保留していた ② 補給再計算 → ③ 首都陥落 → ④ 安定生産 → ⑤ 回復 → ⑥ 経済勝利 → ⑦ ターン末 VP → ⑧ 手番交代（技術伝播・次手番の行動枠）を
//   完遂し、f7Phase を F7PlayerTurn（未決着）か F7GameOver（決着）に戻す。F7RuinsRewardChoice の間は ChooseRuinsReward 以外の全操作を拒否する。
//   候補プールは今回1種（classic_ruins_cache: 資金 = ruinsT、科学 = ruinsS、回復 0）、候補数 RUINS_CANDIDATE_COUNT = 1（M5c-02。抽選は
//   プールが候補数以下なら全件をそのまま並べる）。よって選択ありの「① → 選択 → ②〜⑧」の合成は、F6 の手番終了と同じコアの結果になる。
//   観測（M5c-03）: F7Observation は F6 の観測に phase・hasPendingChoice・pendingTile・candidateCount・candidates を加えたもの。霧ありの進行中、
//   相手側（viewer != activePlayer）は F7PlayerTurn・保留なし・OFF_BOARD・0・空に正規化する。手番側と霧なし・決着後は真の値を公開する。
//
// 1 Quintステップ = 1つの操作（F6 と同じ。① の領有確定と各報酬選択はそれぞれ1ステップ）。性質:
//   P7-01 フェーズ排他・行動枠0 / P7-02 キューの整合（未探索・重複なし・標準順・単調）/ P7-03 霧秘匿 は不変条件、
//   P7-04 は F6 の全不変条件（P6-01・P6-02・P6-04〜P6-08。P6-07 は F5 の P5-01〜P5-11 を写したもの）を同時に満たすこと。
//   propF7Transitions（時相性質）は、F5 の遷移規則（transitionOk）と、選択フェーズの遷移（① の領有確定・中間の選択・最後の選択＋②〜⑧）を
//   生の前後状態で計算し直して比べ、霧の探索単調性・スナップショットの非漏洩・観測の非干渉（phase の秘匿を含む）も検査する。
//   意図的バグ（F7Bug）の4種は、どれも propF7Transitions 単独で検出できるようにしてある（M4b-A01 S02 の教訓）。
//
// ADR-M3-01 と同じく、F7 は BFS（foldl）を含むので Apalache の有界 SMT 検査は行わない。全状態網羅・負例・Witness は TLC
// （scripts/formal-checks.mjs 経由で直列）で行う。
//
// モジュール:
//   f7_types            霧の型と純粋関数（F6 の f6_types の写し）・選択フェーズの型（F7Phase・F7RuinsOption・F7PendingRuinsChoice・F7Observation）・候補・観測の正規化・BOARD_F7_FALL
//   f7_rules            状態を持たない型と遷移の検査（captureOk・chooseOk・endOk・fogTransition7Ok など。インスタンスごとに複製しない）
//   f7_machine          状態機械（F6 の遷移＋選択フェーズ）・不変条件 P7-01〜P7-04・時相性質 propF7Transitions
//   f7_mbt              3ターン・全6部隊・全操作（MBT・シミュレーション・規則の run テスト。TLC 全探索はしない。M5c-T03 の基準）
//   f7_choice_move      2ターン・A1/B1・移動と近接（単一遺跡の選択・相手側の phase 秘匿）（TLC 全探索）
//   f7_choice_multi     2ターン・A0/A1・A の追加研究（同一手番の2遺跡キュー・残り行動枠0での選択）（TLC 全探索）
//   f7_capital_fall     2ターン・BOARD_F7_FALL・B0/B1（首都陥落と遺跡踏破が同じ手番終了で重なる順序・決着時の全公開）（TLC 全探索）
//   f7_ruins_recapture  3ターン・A1/B1（探索済み遺跡の再領有では再提示・再報酬しない）（TLC 全探索）
//   f7_no_choice        2ターン・A1/B1・RUINS_CHOICE_ENABLED = false（後方互換: 即時報酬・即交代）（TLC 全探索）
//   f7_no_fog           2ターン・A1/B1・霧なし（相手にも phase と候補を公開する境界）（TLC 全探索）
//   負例は専用モジュールを作らず、f7_machine の stepF7…（各操作に F7Bug を1つ入れた壊れたステップ）を f7_choice_move・f7_choice_multi の
//   TLC の --step に渡す（インスタンスのモジュールを増やすと、Quint の型表がインスタンスごとに複製され TLA+ 変換が文字列長の上限を超えるため）。
//   Witness は formal/witnesses/f7_witnesses.qnt（TRACK_HISTORY = true）が同じ機械を使う。

module f7_types {
  import f5_types.* from "./f5_tech_ranged"
  import f5_rules.* from "./f5_tech_ranged"

  // ---- F6（formal/f6_hybrid_fog.qnt の f6_types）の霧の型と純粋関数の写し ----
  // f6_hybrid_fog.qnt を import すると、その全インスタンス（と F5 の全インスタンス）の式が Quint の型表に入り、TLA+ 変換の JSON が
  // JavaScript の文字列長の上限を超える。そこで F6 のファイルは変更せず、霧に要る定義だけを同じ名前・同じ中身でここに写す。

  // 3段階の可視性（M5a-02）。
  type Visibility = Unexplored | Explored | Visible
  // スナップショット（TileSnapshot: owner・traffic・hasRoad・harvestedThisTurn・ruinsExplored・3施設）。F5 のマスと同じ項目。
  type F6TileSnapshot = F5Tile
  // 観測射影の1マス。Unexplored の tile は HIDDEN_TILE（観測では参照されない）。
  type F6ObservedTile = { visibility: Visibility, tile: F6TileSnapshot }
  // 観測射影の1部隊（勢力は ID から決まる）。見えない部隊は HIDDEN_UNIT。
  type F6ObservedUnit = { seen: bool, pos: TileId, hp: int }
  // 観測射影の1勢力の経済。秘匿なら HIDDEN_ECONOMY。
  type F6EconomyView = { shown: bool, treasury: int, science: int, connectedTiles: Set[TileId], exploredRuinsCount: int }
  // 勢力 p の観測射影 PlayerObservation（M5b の AI が参照してよい唯一の情報）。techs・techFirstUnlockedTurn・defeatedEnemyCount・
  // ターン・手番は公開情報なのでここには写さない（M5a-05）。
  type F6Observation = {
    tiles: TileId -> F6ObservedTile,
    units: UnitId -> F6ObservedUnit,
    economy: PlayerId -> F6EconomyView,
    vp: VpState,
  }
  pure val HIDDEN_TILE: F6TileSnapshot = {
    owner: None, traffic: 0, hasRoad: false, harvestedThisTurn: false, ruinsExplored: false,
    economicFacility: false, scienceFacility: false, defenseFacility: false,
  }
  pure val HIDDEN_UNIT: F6ObservedUnit = { seen: false, pos: OFF_BOARD, hp: 0 }
  pure val HIDDEN_ECONOMY: F6EconomyView = { shown: false, treasury: 0, science: 0, connectedTiles: Set(), exploredRuinsCount: 0 }
  // 形式モデルの検査用の設定。コアは F5_MODEL_CONFIG と同じ（霧の有無は機械の定数 FOG_ENABLED、既定 true = DEFAULT_RULE_CONFIG.fogEnabled）。
  pure val F6_MODEL_CONFIG: F5Config = F5_MODEL_CONFIG

  // マスの集合とその隣接1マス。
  pure def neighborhoodOf(g: HexGraph, ts: Set[TileId]): Set[TileId] = ts.union(g.tiles.filter(n => ts.exists(t => isAdjacent(g, t, n))))

  // 視界の本体（M5a-03）。部隊・マスの値を写像で受け取るので、時相性質の遷移後の値（next(posMap) など）にもそのまま使える。
  //   pos は生存部隊の位置（消滅した部隊は OFF_BOARD）。public（決着後）か霧なしなら全マス。
  //   passReveals = true は負例専用（移動済みの部隊も今のマスの周囲1マスを開ける）。
  pure def visibleFromMaps(
    g: HexGraph, lands: Set[TileId], owner: TileId -> Owner, pos: UnitId -> TileId, moved: UnitId -> bool,
    visited: UnitId -> Set[TileId], finished: bool, fogEnabled: bool, passReveals: bool, p: PlayerId
  ): Set[TileId] =
    if (finished or not(fogEnabled)) g.tiles
    else {
      val alive = UNIT_IDS.filter(id => playerOf(id) == p and pos.get(id) != OFF_BOARD)
      val around = lands.filter(t => owner.get(t) == Some(p)).union(alive.filter(id => passReveals or not(moved.get(id))).map(id => pos.get(id)))
      neighborhoodOf(g, around).union(alive.filter(id => moved.get(id)).map(id => visited.get(id)).flatten())
    }

  pure def unitPosMap(us: UnitId -> F5Unit): UnitId -> TileId = UNIT_IDS.mapBy(id => if (isAlive(us.get(id))) us.get(id).pos else OFF_BOARD)

  // visibleTiles(state, p)（M5a-03）。
  pure def visibleTilesOf(
    g: HexGraph, lands: Set[TileId], ts: TileId -> F5Tile, us: UnitId -> F5Unit, st: GameStatus, p: PlayerId, fogEnabled: bool
  ): Set[TileId] =
    visibleFromMaps(g, lands, ts.keys().mapBy(t => ts.get(t).owner), unitPosMap(us), UNIT_IDS.mapBy(id => us.get(id).hasMovedThisTurn),
      UNIT_IDS.mapBy(id => us.get(id).visitedThisTurn), st == Finished, fogEnabled, false, p)

  // unitSightTiles(state, p) = visibleTiles(p) とその隣接1マス（1歩外）。
  pure def unitSightOf(g: HexGraph, vis: Set[TileId]): Set[TileId] = neighborhoodOf(g, vis)

  // 勢力 q の経済の公開値。
  pure def economyOf(
    tr: PlayerId -> int, sc: PlayerId -> int, conn: PlayerId -> Set[TileId], ru: PlayerId -> int, q: PlayerId
  ): F6EconomyView =
    { shown: true, treasury: tr.get(q), science: sc.get(q), connectedTiles: conn.get(q), exploredRuinsCount: ru.get(q) }

  // 観測射影 observe(p)（M5a-05）。public は「霧なしか決着後」。leakUnits・leakEconomy は負例専用。
  pure def observationOf(
    g: HexGraph, ts: TileId -> F5Tile, us: UnitId -> F5Unit, vis: Set[TileId], ex: Set[TileId], sn: TileId -> F6TileSnapshot,
    p: PlayerId, public: bool, leakUnits: bool, leakEconomy: bool, tr: PlayerId -> int, sc: PlayerId -> int,
    conn: PlayerId -> Set[TileId], ru: PlayerId -> int, vp: VpState
  ): F6Observation = {
    val sight = unitSightOf(g, vis)
    {
      tiles: g.tiles.mapBy(t =>
        if (vis.contains(t)) { visibility: Visible, tile: ts.get(t) }
        else if (ex.contains(t)) { visibility: Explored, tile: sn.get(t) }
        else { visibility: Unexplored, tile: HIDDEN_TILE }),
      units: UNIT_IDS.mapBy(id => {
        val u = us.get(id)
        if (and { isAlive(u), or { u.owner == p, public, leakUnits, sight.contains(u.pos) } }) { seen: true, pos: u.pos, hp: u.hp }
        else HIDDEN_UNIT
      }),
      economy: PLAYERS.mapBy(q => if (q == p or public or leakEconomy) economyOf(tr, sc, conn, ru, q) else HIDDEN_ECONOMY),
      vp: if (public) vp else NoVp,
    }
  }

  // 選択フェーズ（M5c-01。F5 の phase（PlayerTurn | GameOver）とは別の1次変数）。
  type F7Phase = F7PlayerTurn | F7RuinsRewardChoice | F7GameOver
  // 遺跡の報酬の候補（M5c-02。effects を資金・科学・回復の3項目に固定した形）。
  type F7RuinsOption = { id: str, treasury: int, science: int, heal: int }
  // 保留中の遺跡の報酬選択（M5c-01）。
  type F7PendingRuinsChoice = { unitId: UnitId, tileId: TileId, candidates: List[F7RuinsOption] }
  // 観測の選択フェーズの部分（M5c-03）。
  type F7PhaseView = { phase: F7Phase, hasPendingChoice: bool, pendingTile: TileId, candidateCount: int, candidates: List[F7RuinsOption] }
  // 勢力 p の観測射影（F6 の観測＋選択フェーズの部分）。
  type F7Observation = {
    tiles: TileId -> F6ObservedTile,
    units: UnitId -> F6ObservedUnit,
    economy: PlayerId -> F6EconomyView,
    vp: VpState,
    phase: F7Phase,
    hasPendingChoice: bool,
    pendingTile: TileId,
    candidateCount: int,
    candidates: List[F7RuinsOption],
  }
  // 負例専用の壊れた選択フェーズ（NoF7Bug が正しい規則。f7_machine の各操作の引数 bug で渡す）。
  //   LeaksPhaseToOpponent: 霧ありの進行中に相手側の観測へ真の phase・保留を載せる。AllowsOtherActionInChoice: 選択フェーズ中も通常の操作と
  //   手番終了を通す。DoubleRuinsReward: 同じ遺跡をキューに2回積む（二重提示・二重報酬）。ConsumesSlotOnChoice: 選択に行動枠1を要求して消費する。
  type F7Bug = NoF7Bug | LeaksPhaseToOpponent | AllowsOtherActionInChoice | DoubleRuinsReward | ConsumesSlotOnChoice
  // 直近の1ステップの種別（検査用の補助変数 choiceLog）。
  type F7StepKind = F7InitStep | F7CoreStep | F7CaptureStep | F7ChooseStep
  // 検査用: 直近のステップの種別と、選択フェーズに入ったときの残り行動枠（選択フェーズ以外は NO_SLOTS）。
  type F7ChoiceLog = { step: F7StepKind, entrySlots: int }
  // Witness 用: 1回の選択フェーズの記録（入ったときの行動枠・キューの部隊とマス・選んだ順・手番交代したか）。
  type F7RunRecord = {
    player: PlayerId, entrySlots: int, units: List[UnitId], tiles: List[TileId], chosen: List[TileId], handedOver: bool,
  }
  type F7History = { current: F7RunRecord, completed: Set[F7RunRecord] }

  // 1回の同期で作る霧と観測の値。
  type F7FogStep = {
    vis: PlayerId -> Set[TileId],
    ex: PlayerId -> Set[TileId],
    sn: PlayerId -> (TileId -> F6TileSnapshot),
    ob: PlayerId -> F7Observation,
  }

  pure val NO_SLOTS: int = -1
  // 部隊 ID の標準順（sortedUnitIds）。
  pure val UNIT_ORDER: List[UnitId] = List("A0", "A1", "A2", "B0", "B1", "B2")
  pure def unitRank(id: UnitId): int =
    if (id == "A0") 0 else if (id == "A1") 1 else if (id == "A2") 2 else if (id == "B0") 3 else if (id == "B1") 4 else 5
  pure val CLASSIC_RUINS_CACHE: str = "classic_ruins_cache"

  // 候補プール（M5c-02。今回は1種で、従来の遺跡報酬と同じ値）。
  pure def ruinsRewardPoolOf(cfg: F5Config): List[F7RuinsOption] =
    List({ id: CLASSIC_RUINS_CACHE, treasury: cfg.ruinsT, science: cfg.ruinsS, heal: 0 })
  // drawRuinsCandidates（M5c-02）: プールが候補数以下なら全件をそのまま（乱数を消費しない）。超える場合の抽選は TS コア側（今回は起きない）。
  pure def drawRuinsCandidates(pool: List[F7RuinsOption], count: int): List[F7RuinsOption] =
    if (pool.length() <= count) pool else pool.slice(0, count)

  pure val HIDDEN_PHASE_VIEW: F7PhaseView = {
    phase: F7PlayerTurn, hasPendingChoice: false, pendingTile: OFF_BOARD, candidateCount: 0, candidates: List(),
  }
  // 真の選択フェーズの値（キューの先頭1件）。
  pure def truePhaseViewOf(ph7: F7Phase, pend: List[F7PendingRuinsChoice]): F7PhaseView =
    if (pend.length() > 0) {
      phase: ph7, hasPendingChoice: true, pendingTile: pend[0].tileId, candidateCount: pend[0].candidates.length(),
      candidates: pend[0].candidates,
    }
    else { phase: ph7, hasPendingChoice: false, pendingTile: OFF_BOARD, candidateCount: 0, candidates: List() }
  // viewer の観測の選択フェーズの部分（M5c-03）。霧ありの進行中の相手側は正規化して秘匿する。leak = true は負例専用。
  pure def phaseViewOf(
    fog: bool, st: GameStatus, active: PlayerId, ph7: F7Phase, pend: List[F7PendingRuinsChoice], viewer: PlayerId, leak: bool
  ): F7PhaseView =
    if (and { fog, st == Playing, viewer != active, not(leak) }) HIDDEN_PHASE_VIEW else truePhaseViewOf(ph7, pend)
  pure def f7ObservationOf(o: F6Observation, v: F7PhaseView): F7Observation = {
    tiles: o.tiles, units: o.units, economy: o.economy, vp: o.vp, phase: v.phase, hasPendingChoice: v.hasPendingChoice,
    pendingTile: v.pendingTile, candidateCount: v.candidateCount, candidates: v.candidates,
  }
  pure def phaseViewOfObservation(o: F7Observation): F7PhaseView = {
    phase: o.phase, hasPendingChoice: o.hasPendingChoice, pendingTile: o.pendingTile, candidateCount: o.candidateCount,
    candidates: o.candidates,
  }

  // ① で領有した未探索の遺跡 ruins に立つ勢力 p の生存部隊を、部隊 ID の標準順に並べたキュー。
  pure def ruinsQueueOf(us: UnitId -> F5Unit, p: PlayerId, ruins: Set[TileId], cands: List[F7RuinsOption]): List[F7PendingRuinsChoice] =
    UNIT_ORDER.foldl(List(), (acc, id) => {
      val u = us.get(id)
      if (and { u.owner == p, isAlive(u), ruins.contains(u.pos) }) acc.append({ unitId: id, tileId: u.pos, candidates: cands }) else acc
    })
  pure def unitsOfQueue(pend: List[F7PendingRuinsChoice]): List[UnitId] = pend.foldl(List(), (acc, e) => acc.append(e.unitId))
  pure def tilesOfQueue(pend: List[F7PendingRuinsChoice]): List[TileId] = pend.foldl(List(), (acc, e) => acc.append(e.tileId))

  // 首都陥落と遺跡踏破の順序（W7-04・f7_capital_fall）用の盤面: BOARD_2X6_F5 と同じグラフ・地形・遺跡で、初期の領有と配置だけを変える。
  //   A: 首都 0・1・8・10（A0@10・A1@8）、B: 首都 11・4・7（B0@4・B1@7）。A の首都 0 と 1 が空いているので、B1 は 7→1→0 の1手番で
  //   A 首都に立ち、同じ手番に B0 が 4→3 で未探索の遺跡 3 に立てる。
  pure val BOARD_F7_FALL: F5Board = {
    ...BOARD_2X6_F5,
    territory: Map(
      0 -> Some("A"), 1 -> Some("A"), 2 -> None, 3 -> None, 4 -> Some("B"), 5 -> None,
      6 -> None, 7 -> Some("B"), 8 -> Some("A"), 9 -> None, 10 -> Some("A"), 11 -> Some("B")
    ),
    placement: Map("A0" -> 10, "A1" -> 8, "B0" -> 4, "B1" -> 7),
  }

  // 形式モデルの検査用の設定（F6_MODEL_CONFIG = F5_MODEL_CONFIG と同じ。選択の有無・候補数は機械の定数）。
  pure val F7_MODEL_CONFIG: F5Config = F6_MODEL_CONFIG

  pure val EMPTY_RUN: F7RunRecord = { player: "A", entrySlots: NO_SLOTS, units: List(), tiles: List(), chosen: List(), handedOver: false }
  pure val EMPTY_F7_HISTORY: F7History = { current: EMPTY_RUN, completed: Set() }
  pure val INIT_LOG: F7ChoiceLog = { step: F7InitStep, entrySlots: NO_SLOTS }
}

module f7_rules {
  import f5_types.* from "./f5_tech_ranged"
  import f5_rules.* from "./f5_tech_ranged"
  import f7_types.*

  // 状態を持たない型・定数・遷移の検査（時相性質 propF7Transitions の本体）。f7_machine から分けて、インスタンスごとに複製されないようにする
  // （Quint の型表は全インスタンスの式ごとに作られ、TLA+ 変換の JSON が JavaScript の文字列長の上限を超えるため）。

  // 直近の1ステップの要約（F6 と同じ形）。
  type F5Summary = {
    kind: ActionKind,
    player: PlayerId,
    unit: UnitId,
    fromTile: TileId,
    toTile: TileId,
    facility: FacilityKind,
    recruit: RecruitOutcome,
    tech: TechId,
    crit: bool,
    fumble: bool,
    dealt: int,
    taken: int,
    killed: bool,
    preAttacker: F5Unit,
    preDefenderHp: int,
    preTargetDefense: bool,
    captured: Set[TileId],
    firstArrival: Set[TileId],
    stableConnected: Set[TileId],
    stableEnclave: Set[TileId],
    healed: Set[UnitId],
    ruinsExplored: Set[TileId],
    defenseDestroyed: Set[TileId],
    spread: Set[TechId],
    capitalDefenseGranted: bool,
  }

  // 観測18項目のすべて。
  type F5Snapshot = {
    turn: int,
    activePlayer: PlayerId,
    phase: Phase,
    remainingSlots: int,
    maxSlotsThisTurn: int,
    status: GameStatus,
    winner: Winner,
    victoryReason: VictoryReason,
    units: UnitId -> F5Unit,
    tiles: TileId -> F5Tile,
    treasury: PlayerId -> int,
    science: PlayerId -> int,
    exploredRuinsCount: PlayerId -> int,
    connectedTiles: PlayerId -> Set[TileId],
    defeatedEnemyCount: PlayerId -> int,
    vpBreakdown: VpState,
    techs: PlayerId -> Set[TechId],
    techFirstUnlockedTurn: TechId -> int,
  }

  // 規則を前後状態の比較で検査するときに使う定数の束。
  type F5Static = {
    cfg: F5Config,
    g: HexGraph,
    adj: TileId -> Set[TileId],
    caps: PlayerId -> TileId,
    lands: Set[TileId],
    maxTurns: int,
    plottable: Set[UnitId],
    recruiters: Set[PlayerId],
    unlockers: Set[PlayerId],
    unlockable: Set[TechId],
    researchers: Set[PlayerId],
    allowCrit: bool,
    allowFumble: bool,
    trafficCap: int,
  }

  pure val ZERO_BY_PLAYER: PlayerId -> int = PLAYERS.mapBy(p => 0)
  pure val EMPTY_TECHS: PlayerId -> Set[TechId] = PLAYERS.mapBy(p => Set())
  pure val NO_FIRST_UNLOCK: TechId -> int = TECH_IDS.mapBy(t => NO_TURN)
  pure val BLANK_UNIT: F5Unit = {
    owner: "A", pos: OFF_BOARD, hp: 0, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: Set(),
    stationedAtTurnStart: OFF_BOARD, newlyRecruited: false, deployed: false,
  }

  pure def blankSummary(kind: ActionKind, player: PlayerId): F5Summary = {
    kind: kind, player: player, unit: NO_UNIT, fromTile: OFF_BOARD, toTile: OFF_BOARD, facility: NoFacility, recruit: NoRecruit,
    tech: NO_TECH, crit: false, fumble: false, dealt: 0, taken: 0, killed: false, preAttacker: BLANK_UNIT, preDefenderHp: 0,
    preTargetDefense: false, captured: Set(), firstArrival: Set(), stableConnected: Set(), stableEnclave: Set(), healed: Set(),
    ruinsExplored: Set(), defenseDestroyed: Set(), spread: Set(), capitalDefenseGranted: false,
  }

  pure def snapPosOf(s: F5Snapshot, id: UnitId): TileId = if (isAlive(s.units.get(id))) s.units.get(id).pos else OFF_BOARD
  pure def ownerMapOf(s: F5Snapshot): TileId -> Owner = s.tiles.keys().mapBy(t => s.tiles.get(t).owner)
  pure def trafficMapOf(s: F5Snapshot): TileId -> int = s.tiles.keys().mapBy(t => s.tiles.get(t).traffic)
  pure def addedFacilityCost(cfg: F5Config, b: F5Tile, ecoA: bool, sciA: bool, defA: bool): int =
    (if (ecoA and not(b.economicFacility)) cfg.ecoCost else 0)
      + (if (sciA and not(b.scienceFacility)) cfg.sciCost else 0)
      + (if (defA and not(b.defenseFacility)) cfg.defCost else 0)

  // 1回の戦闘の結果（F6 と同じ）。
  pure def attackResultOk(
    k: F5Static, b: F5Snapshot, aUnits: UnitId -> F5Unit, aTraffic: TileId -> int, p: PlayerId, id: UnitId, d: UnitId
  ): bool = {
    val u = b.units.get(id)
    val v = b.units.get(d)
    val t = v.pos
    val tDef = b.tiles.get(t).defenseFacility
    val others = UNIT_IDS.forall(x => (x != id and x != d) implies aUnits.get(x) == b.units.get(x))
    val trafficB = trafficMapOf(b)
    val melee = and {
      isAdjacent(k.g, u.pos, t), u.mp >= 1, canEnter(k.cfg, k.g, b.techs.get(p), t),
      (if (k.allowCrit) Set(false, true) else Set(false)).exists(crit => {
        val dealt = firstStrikeDamage(k.cfg, k.g, u, t, tDef, crit)
        if (v.hp <= dealt) and {
          aUnits.get(d) == removed(v),
          aUnits.get(id) == {
            ...u, pos: t, mp: 0, actedThisTurn: true, hasMovedThisTurn: true, visitedThisTurn: u.visitedThisTurn.union(Set(t)),
          },
          aTraffic == trafficB.set(t, capTraffic(b.tiles.get(t).traffic + 1, k.trafficCap)),
        }
        else and {
          aUnits.get(d) == { ...v, hp: v.hp - dealt },
          aTraffic == trafficB,
          aUnits.get(id) == (if (u.hp <= ATK) removed(u) else { ...u, hp: u.hp - ATK, mp: 0, actedThisTurn: true }),
        }
      }),
    }
    val ranged = and {
      atRange2(k.adj, u.pos, t), isReady(u), not(k.cfg.rangedRequiresCombatTech) or b.techs.get(p).contains("Combat"),
      aTraffic == trafficB,
      {
        val dealt = rangedDamage(k.cfg, k.g, u, t, tDef)
        val c = rangedCounterDamage(k.cfg, k.g, b.tiles.get(u.pos).defenseFacility, u.pos)
        if (v.hp <= dealt) and { aUnits.get(d) == removed(v), aUnits.get(id) == { ...u, mp: 0, actedThisTurn: true } }
        else and {
          aUnits.get(d) == { ...v, hp: v.hp - dealt },
          aUnits.get(id) ==
            (if (not(tDef)) { ...u, mp: 0, actedThisTurn: true }
            else if (u.hp <= c) removed(u)
            else { ...u, hp: u.hp - c, mp: 0, actedThisTurn: true }),
        }
      },
    }
    and { others, melee or ranged }
  }

  pure def combatOk(
    k: F5Static, b: F5Snapshot, aUnits: UnitId -> F5Unit, aHp: UnitId -> int, aTraffic: TileId -> int, p: PlayerId
  ): bool = {
    val hitCount = UNIT_IDS.filter(d => and { playerOf(d) != p, isAlive(b.units.get(d)), aHp.get(d) < b.units.get(d).hp }).size()
    if (hitCount == 0) and {
      UNIT_IDS.forall(d => playerOf(d) != p implies aUnits.get(d) == b.units.get(d)),
      UNIT_IDS.forall(id => (playerOf(id) == p and isAlive(b.units.get(id))) implies aHp.get(id) == b.units.get(id).hp),
    }
    else and {
      hitCount == 1,
      UNIT_IDS.forall(d => and { playerOf(d) != p, isAlive(b.units.get(d)), aHp.get(d) < b.units.get(d).hp } implies
        k.plottable.exists(id => and {
          playerOf(id) == p, isAlive(b.units.get(id)), aUnits.get(id) != b.units.get(id),
          attackResultOk(k, b, aUnits, aTraffic, p, id, d),
        })),
    }
  }

  // 手番中のステップの検査（F6 の inTurnOk と同じ）。
  pure def inTurnOk(
    k: F5Static, b: F5Snapshot, aSlots: int, aMaxSlots: int, aUnits: UnitId -> F5Unit, aTiles: TileId -> F5Tile,
    aTr: PlayerId -> int, aSc: PlayerId -> int, aRu: PlayerId -> int, aTechs: PlayerId -> Set[TechId], aFirst: TechId -> int,
    aHp: UnitId -> int, aDep: UnitId -> bool, aOwner: TileId -> Owner, aTraffic: TileId -> int, aHarvest: TileId -> bool,
    aRuinsMap: TileId -> bool, aEco: TileId -> bool, aSci: TileId -> bool, aDef: TileId -> bool, aFac: TileId -> int,
    aPos: UnitId -> TileId
  ): bool = {
    val p = b.activePlayer
    val q = opponent(p)
    val cap = k.caps.get(p)
    val gained = aTechs.get(p).exclude(b.techs.get(p))
    val unlockCost = gained.fold(0, (acc, t) => acc + techCost(k.cfg, t))
    val grantOk = and { gained.contains("Combat"), b.tiles.get(cap).owner == Some(p), not(b.tiles.get(cap).defenseFacility) }
    val tileIds = b.tiles.keys()
    val built = tileIds.filter(t => aFac.get(t) > facilityCount(b.tiles.get(t)))
    val fresh = UNIT_IDS.filter(id => aDep.get(id) and not(b.units.get(id).deployed))
    val unitsSame = aUnits == b.units
    val quiet = and { unitsSame, aSlots == b.remainingSlots - 1, gained == Set(), built == Set() }
    val ready = k.lands.filter(t => k.plottable.exists(id => and {
      b.units.get(id).owner == p, isAt(b.units.get(id), t), isReady(b.units.get(id)),
    }))
    val free = recruitCandidates(k.g, k.caps, b.tiles, b.units, b.connectedTiles, p)
    val misfireOk = and {
      k.recruiters.contains(p), free == Set(), b.treasury.get(p) >= k.cfg.recruitCost,
      aTr.get(p) == b.treasury.get(p) + k.cfg.misfireT, aSc.get(p) == b.science.get(p) + k.cfg.misfireS,
    }
    val researchOk = and {
      k.cfg.techEnabled, k.researchers.contains(p), b.treasury.get(p) >= k.cfg.additionalResearchCost,
      aTr.get(p) == b.treasury.get(p) - k.cfg.additionalResearchCost,
      or {
        aSc.get(p) == b.science.get(p) + k.cfg.additionalResearchSuccessScience,
        and { k.allowFumble, aSc.get(p) == b.science.get(p) + k.cfg.additionalResearchFumbleScience },
      },
    }
    and {
      aOwner == ownerMapOf(b),
      b.tiles.keys().forall(t => and {
        aHarvest.get(t) == b.tiles.get(t).harvestedThisTurn, aRuinsMap.get(t) == b.tiles.get(t).ruinsExplored,
        b.tiles.get(t).economicFacility implies aEco.get(t),
        b.tiles.get(t).scienceFacility implies aSci.get(t),
        b.tiles.get(t).defenseFacility implies aDef.get(t),
      }),
      aRu == b.exploredRuinsCount,
      aMaxSlots == b.maxSlotsThisTurn,
      UNIT_IDS.forall(id => b.units.get(id).deployed implies aHp.get(id) <= b.units.get(id).hp),
      combatOk(k, b, aUnits, aHp, aTraffic, p),
      UNIT_IDS.forall(id => and {
        b.units.get(id).deployed, isAlive(b.units.get(id)), aPos.get(id) != OFF_BOARD, aPos.get(id) != b.units.get(id).pos,
      } implies canEnter(k.cfg, k.g, b.techs.get(p), aPos.get(id))),
      aTechs.get(q) == b.techs.get(q),
      b.techs.get(p).subseteq(aTechs.get(p)),
      gained.size() <= 1,
      gained.forall(t => and { k.cfg.techEnabled, k.unlockers.contains(p), k.unlockable.contains(t), t != "Medieval" }),
      aFirst == TECH_IDS.mapBy(t =>
        if (gained.contains(t) and b.techFirstUnlockedTurn.get(t) == NO_TURN) b.turn else b.techFirstUnlockedTurn.get(t)),
      aTr.get(q) == b.treasury.get(q),
      aSc.get(q) == b.science.get(q),
      if (gained != Set()) and {
        unitsSame,
        aSlots == b.remainingSlots,
        aTr == b.treasury,
        b.science.get(p) >= unlockCost,
        aSc.get(p) == b.science.get(p) - unlockCost,
        built == (if (grantOk) Set(cap) else Set()),
        grantOk implies aTiles.get(cap) == { ...b.tiles.get(cap), defenseFacility: true },
      }
      else if (quiet) or { misfireOk, researchOk }
      else and {
        built.size() <= 1,
        tileIds.forall(t => (aFac.get(t) > facilityCount(b.tiles.get(t))) implies and {
          ready.contains(t), b.tiles.get(t).owner == Some(p), aFac.get(t) == facilityCount(b.tiles.get(t)) + 1,
          aSlots == b.remainingSlots - 1,
          (aDef.get(t) and not(b.tiles.get(t).defenseFacility) and k.cfg.defenseRequiresCombatTech) implies b.techs.get(p).contains("Combat"),
        }),
        fresh.size() <= 1,
        UNIT_IDS.forall(id => (aDep.get(id) and not(b.units.get(id).deployed)) implies and {
          k.recruiters.contains(p), playerOf(id) == p, free != Set(), aSlots == b.remainingSlots - 1,
          {
            val t = if (free.contains(cap)) cap else minOf(free)
            aUnits.get(id) == {
              owner: p, pos: t, hp: INITIAL_HP, mp: 0, actedThisTurn: true, hasMovedThisTurn: false, visitedThisTurn: Set(t),
              stationedAtTurnStart: t, newlyRecruited: true, deployed: true,
            }
          },
        }),
        aTr.get(p) == b.treasury.get(p)
          - sumOver(tileIds, t => addedFacilityCost(k.cfg, b.tiles.get(t), aEco.get(t), aSci.get(t), aDef.get(t)))
          - (if (fresh != Set()) k.cfg.recruitCost else 0),
        aSc.get(p) == b.science.get(p),
      },
    }
  }

  // 中世技術の解禁による即時決着（F6 と同じ）。
  pure def scienceFinishOk(
    k: F5Static, b: F5Snapshot, aTurn: int, aActive: PlayerId, aWinner: Winner, aReason: VictoryReason, aTiles: TileId -> F5Tile,
    aTr: PlayerId -> int, aSc: PlayerId -> int, aTechs: PlayerId -> Set[TechId], aFirst: TechId -> int, aHp: UnitId -> int,
    aPos: UnitId -> TileId
  ): bool = {
    val p = b.activePlayer
    and {
      aTechs == b.techs.set(p, b.techs.get(p).union(Set("Medieval"))),
      not(b.techs.get(p).contains("Medieval")),
      k.cfg.techEnabled, k.unlockers.contains(p), k.unlockable.contains("Medieval"),
      prereqCount(b.techs.get(p)) >= k.cfg.medievalRequiredTechs,
      b.science.get(p) >= k.cfg.medievalTechCost,
      aSc == b.science.set(p, b.science.get(p) - k.cfg.medievalTechCost),
      aTr == b.treasury,
      aTiles == b.tiles,
      aTurn == b.turn,
      aActive == p,
      aWinner == winnerOf(p),
      aReason == ScienceVictory,
      UNIT_IDS.forall(id => and { aPos.get(id) == snapPosOf(b, id), aHp.get(id) == b.units.get(id).hp }),
      aFirst == (if (b.techFirstUnlockedTurn.get("Medieval") == NO_TURN) b.techFirstUnlockedTurn.set("Medieval", b.turn) else b.techFirstUnlockedTurn),
    }
  }

  // ① 領有確定で取るマス（b の手番の勢力の生存部隊がいる陸マスのうち、その勢力の領有でないもの）。
  pure def capturedOf(k: F5Static, b: F5Snapshot): Set[TileId] = {
    val p = b.activePlayer
    k.lands.filter(t => and { b.tiles.get(t).owner != Some(p), UNIT_IDS.exists(id => b.units.get(id).owner == p and snapPosOf(b, id) == t) })
  }
  // ① で初回領有する未探索の遺跡。
  pure def ruinsCapturedOf(k: F5Static, b: F5Snapshot): Set[TileId] =
    capturedOf(k, b).filter(t => and { k.g.feature.get(t) == Ruins, not(b.tiles.get(t).ruinsExplored) })

  // 手番の切り替わり・決着（中世以外）の検査（F6 の endOk と同じ）。
  pure def endOk(
    k: F5Static, b: F5Snapshot, aTurn: int, aActive: PlayerId, aStatus: GameStatus, aReason: VictoryReason, aSlots: int,
    aMaxSlots: int, aTr: PlayerId -> int, aSc: PlayerId -> int, aRu: PlayerId -> int, aConn: PlayerId -> Set[TileId],
    aTechs: PlayerId -> Set[TechId], aFirst: TechId -> int, aFresh: UnitId -> bool, aOwner: TileId -> Owner,
    aTraffic: TileId -> int, aHarvest: TileId -> bool, aRuinsMap: TileId -> bool, aEco: TileId -> bool, aSci: TileId -> bool,
    aDef: TileId -> bool
  ): bool = {
    val p = b.activePlayer
    val q = opponent(p)
    val stationed = k.lands.filter(t => UNIT_IDS.exists(id => b.units.get(id).owner == p and snapPosOf(b, id) == t))
    val captured = stationed.filter(t => b.tiles.get(t).owner != Some(p))
    val ownersAfter = ownerMapOf(b).keys().mapBy(t => if (stationed.contains(t)) Some(p) else b.tiles.get(t).owner)
    val first = captured.filter(t => not(b.tiles.get(t).harvestedThisTurn))
    val ruins = captured.filter(t => and { k.g.feature.get(t) == Ruins, not(b.tiles.get(t).ruinsExplored) })
    val destroyed = captured.filter(t => and { b.tiles.get(t).defenseFacility, b.tiles.get(t).owner == Some(q) })
    val capFalls = PLAYERS.exists(r => ownersAfter.get(k.caps.get(r)) == Some(opponent(r)))
    val stable =
      if (capFalls) Set()
      else k.lands.filter(t => and { ownersAfter.get(t) == Some(p), not(b.tiles.get(t).harvestedThisTurn), not(first.contains(t)) })
    val bonus = if (b.techs.get(p).contains("Domestic")) k.cfg.domesticFacilityBonus else 0
    val connAfter = aConn.get(p)
    val trIncome =
      sumOver(first, t => k.cfg.firstArrivalIncome + (if (k.g.feature.get(t) == Resource) k.cfg.resFirstT else 0))
        + k.cfg.ruinsT * ruins.size()
        + sumOver(stable, t => {
          val c = connAfter.contains(t)
          (if (c) k.cfg.connectedIncome else k.cfg.enclaveIncome)
            + (if (k.g.feature.get(t) == Resource) { if (c) k.cfg.resConnT else k.cfg.resEncT } else 0)
            + (if (b.tiles.get(t).economicFacility) { (if (c) k.cfg.ecoConn else k.cfg.ecoEnc) + bonus } else 0)
        })
    val scIncome =
      sumOver(first, t => if (k.g.feature.get(t) == Resource) k.cfg.resFirstS else 0)
        + k.cfg.ruinsS * ruins.size()
        + sumOver(stable, t => {
          val c = connAfter.contains(t)
          (if (c and t == k.caps.get(p)) k.cfg.capitalScience else 0)
            + (if (k.g.feature.get(t) == Resource) { if (c) k.cfg.resConnS else k.cfg.resEncS } else 0)
            + (if (b.tiles.get(t).scienceFacility) { (if (c) k.cfg.sciConn else k.cfg.sciEnc) + bonus } else 0)
        })
    val playing = aStatus == Playing
    val nextTurn = if (playing and p == "B") b.turn + 1 else b.turn
    val spread = if (playing) spreadOf(k.cfg, b.techs.get(q), b.techFirstUnlockedTurn, nextTurn, k.cfg.techSpreadDelayTurns) else Set()
    val qCap = k.caps.get(q)
    val spreadGrant = and { spread.contains("Combat"), ownersAfter.get(qCap) == Some(q), not(b.tiles.get(qCap).defenseFacility) }
    and {
      aOwner == ownersAfter,
      b.tiles.keys().forall(t => and {
        aDef.get(t) == ((b.tiles.get(t).defenseFacility and not(destroyed.contains(t))) or (spreadGrant and t == qCap)),
        aEco.get(t) == b.tiles.get(t).economicFacility,
        aSci.get(t) == b.tiles.get(t).scienceFacility,
        aRuinsMap.get(t) == (b.tiles.get(t).ruinsExplored or ruins.contains(t)),
        aTraffic.get(t) == b.tiles.get(t).traffic,
        aHarvest.get(t) == (if (aTurn == b.turn) (b.tiles.get(t).harvestedThisTurn or first.contains(t) or stable.contains(t)) else false),
      }),
      aRu == b.exploredRuinsCount.set(p, b.exploredRuinsCount.get(p) + ruins.size()),
      aTr == b.treasury.set(p, b.treasury.get(p) + trIncome),
      aSc == b.science.set(p, b.science.get(p) + scIncome),
      aFirst == b.techFirstUnlockedTurn,
      aTechs == (if (playing) b.techs.set(q, b.techs.get(q).union(spread)) else b.techs),
      aReason != ScienceVictory,
      playing implies and {
        aActive == q,
        aTurn == nextTurn,
        aMaxSlots == slotsFor(k.cfg, aTr.get(q)),
        aSlots == aMaxSlots,
        UNIT_IDS.forall(id => playerOf(id) == q implies not(aFresh.get(id))),
      },
    }
  }

  // F5 の遷移規則（F6 の transitionOk と同じ）。
  pure def transitionOk(
    k: F5Static, b: F5Snapshot, aTurn: int, aActive: PlayerId, aPhase: Phase, aSlots: int, aMaxSlots: int, aStatus: GameStatus,
    aWinner: Winner, aReason: VictoryReason, aUnits: UnitId -> F5Unit, aTiles: TileId -> F5Tile, aTr: PlayerId -> int,
    aSc: PlayerId -> int, aRu: PlayerId -> int, aConn: PlayerId -> Set[TileId], aDf: PlayerId -> int, aVp: VpState,
    aTechs: PlayerId -> Set[TechId], aFirst: TechId -> int, aHp: UnitId -> int, aPos: UnitId -> TileId, aDep: UnitId -> bool,
    aFresh: UnitId -> bool, aOwner: TileId -> Owner, aTraffic: TileId -> int, aHarvest: TileId -> bool, aRuinsMap: TileId -> bool,
    aEco: TileId -> bool, aSci: TileId -> bool, aDef: TileId -> bool, aFac: TileId -> int
  ): bool = {
    val inTurn = and { b.status == Playing, aStatus == Playing, aTurn == b.turn, aActive == b.activePlayer }
    and {
      inTurn implies inTurnOk(k, b, aSlots, aMaxSlots, aUnits, aTiles, aTr, aSc, aRu, aTechs, aFirst, aHp, aDep, aOwner, aTraffic,
        aHarvest, aRuinsMap, aEco, aSci, aDef, aFac, aPos),
      (b.status == Playing and not(inTurn)) implies
        (if (aStatus == Finished and aTechs != b.techs)
          scienceFinishOk(k, b, aTurn, aActive, aWinner, aReason, aTiles, aTr, aSc, aTechs, aFirst, aHp, aPos)
        else
          endOk(k, b, aTurn, aActive, aStatus, aReason, aSlots, aMaxSlots, aTr, aSc, aRu, aConn, aTechs, aFirst, aFresh, aOwner,
            aTraffic, aHarvest, aRuinsMap, aEco, aSci, aDef)),
      (b.status == Playing and b.activePlayer == "B" and b.turn >= k.maxTurns) implies aActive == "B",
      b.status == Finished implies and {
        aTurn == b.turn, aActive == b.activePlayer, aPhase == b.phase, aSlots == b.remainingSlots, aMaxSlots == b.maxSlotsThisTurn,
        aStatus == b.status, aWinner == b.winner, aReason == b.victoryReason, aUnits == b.units, aTiles == b.tiles,
        aTr == b.treasury, aSc == b.science, aRu == b.exploredRuinsCount, aConn == b.connectedTiles, aDf == b.defeatedEnemyCount,
        aVp == b.vpBreakdown, aTechs == b.techs, aFirst == b.techFirstUnlockedTurn,
      },
    }
  }

  // ===== 選択フェーズの遷移の検査（P7-01・P7-02 の時相部分） =====

  // ① 領有確定だけのステップ（選択フェーズへ入る）の期待値: 領有・先着の収穫済み・防衛施設の占領破壊・先着収入だけが変わり、遺跡は未探索のまま、
  // 探索数・接続・部隊・行動枠・手番・ターンは変わらない。キューは未探索の遺跡に立つ部隊を ID の標準順に並べたもの。
  pure def captureOk(
    k: F5Static, cands: List[F7RuinsOption], b: F5Snapshot, aTurn: int, aActive: PlayerId, aPhase: Phase, aSlots: int,
    aMaxSlots: int, aStatus: GameStatus, aWinner: Winner, aReason: VictoryReason, aUnits: UnitId -> F5Unit, aTiles: TileId -> F5Tile,
    aTr: PlayerId -> int, aSc: PlayerId -> int, aRu: PlayerId -> int, aConn: PlayerId -> Set[TileId], aDf: PlayerId -> int,
    aVp: VpState, aTechs: PlayerId -> Set[TechId], aFirst: TechId -> int, aPend: List[F7PendingRuinsChoice]
  ): bool = {
    val p = b.activePlayer
    val q = opponent(p)
    val captured = capturedOf(k, b)
    val first = captured.filter(t => not(b.tiles.get(t).harvestedThisTurn))
    val ruins = ruinsCapturedOf(k, b)
    val destroyed = captured.filter(t => and { b.tiles.get(t).defenseFacility, b.tiles.get(t).owner == Some(q) })
    val wantTiles = b.tiles.keys().mapBy(t =>
      if (captured.contains(t)) {
        ...b.tiles.get(t), owner: Some(p), harvestedThisTurn: b.tiles.get(t).harvestedThisTurn or first.contains(t),
        defenseFacility: b.tiles.get(t).defenseFacility and not(destroyed.contains(t)),
      }
      else b.tiles.get(t))
    val firstT = sumOver(first, t => k.cfg.firstArrivalIncome + (if (k.g.feature.get(t) == Resource) k.cfg.resFirstT else 0))
    val firstS = sumOver(first, t => if (k.g.feature.get(t) == Resource) k.cfg.resFirstS else 0)
    and {
      b.status == Playing,
      ruins != Set(),
      aTurn == b.turn, aActive == p, aPhase == b.phase, aStatus == Playing, aWinner == b.winner, aReason == b.victoryReason,
      aSlots == b.remainingSlots, aMaxSlots == b.maxSlotsThisTurn,
      aUnits == b.units,
      aTiles == wantTiles,
      aTr == b.treasury.set(p, b.treasury.get(p) + firstT),
      aSc == b.science.set(p, b.science.get(p) + firstS),
      aRu == b.exploredRuinsCount,
      aConn == b.connectedTiles,
      aDf == b.defeatedEnemyCount,
      aVp == b.vpBreakdown,
      aTechs == b.techs,
      aFirst == b.techFirstUnlockedTurn,
      aPend == ruinsQueueOf(b.units, p, ruins, cands),
    }
  }

  // キュー先頭の遺跡に候補 opt を適用した状態（探索済み化・探索数 +1・資金と科学・回復）。
  pure def appliedChoiceOf(b: F5Snapshot, hd: F7PendingRuinsChoice, opt: F7RuinsOption): F5Snapshot = {
    val p = b.activePlayer
    val u = b.units.get(hd.unitId)
    val hp = if (u.hp + opt.heal > INITIAL_HP) INITIAL_HP else u.hp + opt.heal
    {
      ...b,
      tiles: b.tiles.set(hd.tileId, { ...b.tiles.get(hd.tileId), ruinsExplored: true }),
      treasury: b.treasury.set(p, b.treasury.get(p) + opt.treasury),
      science: b.science.set(p, b.science.get(p) + opt.science),
      exploredRuinsCount: b.exploredRuinsCount.set(p, b.exploredRuinsCount.get(p) + 1),
      units: if (isAlive(u) and opt.heal > 0) b.units.set(hd.unitId, { ...u, hp: hp }) else b.units,
    }
  }

  // 選択フェーズからの遷移: ChooseRuinsReward だけ（行動枠0）。キューが残れば先頭を外して待機（行動枠・手番・接続は不変）、
  // 最後の1件なら ②〜⑧ を完遂する（選択を適用した状態から endOk で計算し直す）。
  pure def chooseOk(
    k: F5Static, b: F5Snapshot, bPend: List[F7PendingRuinsChoice], aTurn: int, aActive: PlayerId, aPhase: Phase, aSlots: int,
    aMaxSlots: int, aStatus: GameStatus, aWinner: Winner, aReason: VictoryReason, aUnits: UnitId -> F5Unit, aTiles: TileId -> F5Tile,
    aTr: PlayerId -> int, aSc: PlayerId -> int, aRu: PlayerId -> int, aConn: PlayerId -> Set[TileId], aDf: PlayerId -> int,
    aVp: VpState, aTechs: PlayerId -> Set[TechId], aFirst: TechId -> int, aFresh: UnitId -> bool, aOwner: TileId -> Owner,
    aTraffic: TileId -> int, aHarvest: TileId -> bool, aRuinsMap: TileId -> bool, aEco: TileId -> bool, aSci: TileId -> bool,
    aDef: TileId -> bool, aPh7: F7Phase, aPend: List[F7PendingRuinsChoice]
  ): bool = and {
    b.status == Playing,
    bPend.length() > 0,
    if (bPend.length() == 0) false else {
      val hd = bPend[0]
      hd.candidates.indices().exists(i => {
        val b2 = appliedChoiceOf(b, hd, hd.candidates[i])
        if (bPend.length() > 1) and {
          aPh7 == F7RuinsRewardChoice,
          aPend == bPend.slice(1, bPend.length()),
          aTurn == b.turn, aActive == b.activePlayer, aPhase == b.phase, aSlots == b.remainingSlots, aMaxSlots == b.maxSlotsThisTurn,
          aStatus == Playing, aWinner == b.winner, aReason == b.victoryReason,
          aUnits == b2.units, aTiles == b2.tiles, aTr == b2.treasury, aSc == b2.science, aRu == b2.exploredRuinsCount,
          aConn == b.connectedTiles, aDf == b.defeatedEnemyCount, aVp == b.vpBreakdown, aTechs == b.techs, aFirst == b.techFirstUnlockedTurn,
        }
        else and {
          aPend == List(),
          aPh7 == (if (aStatus == Finished) F7GameOver else F7PlayerTurn),
          not(aStatus == Playing and aTurn == b.turn and aActive == b.activePlayer),
          aDf == b.defeatedEnemyCount,
          (b.activePlayer == "B" and b.turn >= k.maxTurns) implies aActive == "B",
          endOk(k, b2, aTurn, aActive, aStatus, aReason, aSlots, aMaxSlots, aTr, aSc, aRu, aConn, aTechs, aFirst, aFresh, aOwner,
            aTraffic, aHarvest, aRuinsMap, aEco, aSci, aDef),
        }
      })
    },
  }

  // 1つの遷移の検査（propF7Transitions のコアと選択フェーズの部分）。
  //   1. 選択フェーズからは chooseOk だけ。2. 選択フェーズへ入るのは ① の領有確定だけ（captureOk、選択ありのときだけ）。
  //   3. それ以外は F5 の遷移規則（transitionOk）で、選択フェーズは F7PlayerTurn（決着なら F7GameOver）・キューは空のまま。
  //      選択ありの手番終了（中世の科学勝利以外で手番の勢力かターンが変わるか決着する遷移）で、未探索の遺跡を初回領有して即時報酬にしてはならない。
  pure def transition7Ok(
    k: F5Static, choiceEnabled: bool, cands: List[F7RuinsOption], b: F5Snapshot, bPh7: F7Phase, bPend: List[F7PendingRuinsChoice],
    aTurn: int, aActive: PlayerId, aPhase: Phase, aSlots: int, aMaxSlots: int, aStatus: GameStatus, aWinner: Winner,
    aReason: VictoryReason, aUnits: UnitId -> F5Unit, aTiles: TileId -> F5Tile, aTr: PlayerId -> int, aSc: PlayerId -> int,
    aRu: PlayerId -> int, aConn: PlayerId -> Set[TileId], aDf: PlayerId -> int, aVp: VpState, aTechs: PlayerId -> Set[TechId],
    aFirst: TechId -> int, aHp: UnitId -> int, aPos: UnitId -> TileId, aDep: UnitId -> bool, aFresh: UnitId -> bool,
    aOwner: TileId -> Owner, aTraffic: TileId -> int, aHarvest: TileId -> bool, aRuinsMap: TileId -> bool, aEco: TileId -> bool,
    aSci: TileId -> bool, aDef: TileId -> bool, aFac: TileId -> int, aPh7: F7Phase, aPend: List[F7PendingRuinsChoice]
  ): bool =
    if (b.status == Playing and bPh7 == F7RuinsRewardChoice)
      chooseOk(k, b, bPend, aTurn, aActive, aPhase, aSlots, aMaxSlots, aStatus, aWinner, aReason, aUnits, aTiles, aTr, aSc, aRu, aConn,
        aDf, aVp, aTechs, aFirst, aFresh, aOwner, aTraffic, aHarvest, aRuinsMap, aEco, aSci, aDef, aPh7, aPend)
    else if (aPh7 == F7RuinsRewardChoice)
      and {
        choiceEnabled,
        bPh7 == F7PlayerTurn,
        captureOk(k, cands, b, aTurn, aActive, aPhase, aSlots, aMaxSlots, aStatus, aWinner, aReason, aUnits, aTiles, aTr, aSc, aRu,
          aConn, aDf, aVp, aTechs, aFirst, aPend),
      }
    else {
      val inTurn = and { b.status == Playing, aStatus == Playing, aTurn == b.turn, aActive == b.activePlayer }
      val endStep = and { b.status == Playing, not(inTurn), not(aStatus == Finished and aTechs != b.techs) }
      and {
        transitionOk(k, b, aTurn, aActive, aPhase, aSlots, aMaxSlots, aStatus, aWinner, aReason, aUnits, aTiles, aTr, aSc, aRu, aConn,
          aDf, aVp, aTechs, aFirst, aHp, aPos, aDep, aFresh, aOwner, aTraffic, aHarvest, aRuinsMap, aEco, aSci, aDef, aFac),
        aPend == List(),
        aPh7 == (if (aStatus == Finished) F7GameOver else F7PlayerTurn),
        (endStep and choiceEnabled) implies ruinsCapturedOf(k, b) == Set(),
      }
    }

  // 1つの遷移の霧と観測の検査。b は遷移前の観測18項目、bEx・bSn・bOb は遷移前の霧と観測、bView は遷移前の正しい選択フェーズの観測。
  //   1. P6-03 探索単調性・スナップショット（F6 と同じ）。2. 観測の可視性・部隊・経済の公開（F6 と同じ）。
  //   3. P7-03: 観測の選択フェーズの部分は、遷移後の値から正しい正規化で計算し直した値と一致する（相手側は秘匿）。
  //   4. 非干渉: 進行中のまま、p の視界とその上のマス・p の部隊と p から見える部隊・p の経済・p の explored・p の選択フェーズの観測
  //      （相手側なら常に正規化値）が変わらなければ observe(p) は1ビットも変わらない（相手の遺跡踏破・保留・報酬は相手側に漏れない）。
  //   5. 決着後は霧・観測を変えない。
  pure def fogTransition7Ok(
    k: F5Static, fog: bool, b: F5Snapshot, bEx: PlayerId -> Set[TileId], bSn: PlayerId -> (TileId -> F6TileSnapshot),
    bOb: PlayerId -> F7Observation, bView: PlayerId -> F7PhaseView, aStatus: GameStatus, aTiles: TileId -> F5Tile,
    aTr: PlayerId -> int, aSc: PlayerId -> int, aRu: PlayerId -> int, aConn: PlayerId -> Set[TileId], aPos: UnitId -> TileId,
    aHp: UnitId -> int, aMoved: UnitId -> bool, aVisited: UnitId -> Set[TileId], aOwner: TileId -> Owner,
    aEx: PlayerId -> Set[TileId], aSn: PlayerId -> (TileId -> F6TileSnapshot), aOb: PlayerId -> F7Observation,
    aObsVis: PlayerId -> (TileId -> Visibility), aObsSeen: PlayerId -> (UnitId -> bool), aObsPos: PlayerId -> (UnitId -> TileId),
    aObsHp: PlayerId -> (UnitId -> int), aObsShown: PlayerId -> (PlayerId -> bool), aObsView: PlayerId -> F7PhaseView,
    aView: PlayerId -> F7PhaseView
  ): bool = {
    val aFinished = aStatus == Finished
    PLAYERS.forall(p => {
      val bVis = visibleTilesOf(k.g, k.lands, b.tiles, b.units, b.status, p, fog)
      val aVis = visibleFromMaps(k.g, k.lands, aOwner, aPos, aMoved, aVisited, aFinished, fog, false, p)
      val bSight = unitSightOf(k.g, bVis)
      val aSight = unitSightOf(k.g, aVis)
      val viewSame = and {
        b.status == Playing,
        aStatus == Playing,
        aVis == bVis,
        aVis.forall(t => aTiles.get(t) == b.tiles.get(t)),
        UNIT_IDS.forall(id => (playerOf(id) == p or bSight.contains(snapPosOf(b, id)) or aSight.contains(aPos.get(id))) implies
          and { aPos.get(id) == snapPosOf(b, id), aHp.get(id) == b.units.get(id).hp }),
        PLAYERS.forall(q => (q == p or not(fog)) implies and {
          aTr.get(q) == b.treasury.get(q), aSc.get(q) == b.science.get(q), aRu.get(q) == b.exploredRuinsCount.get(q),
          aConn.get(q) == b.connectedTiles.get(q),
        }),
        aEx.get(p) == bEx.get(p),
        aView.get(p) == bView.get(p),
      }
      and {
        bEx.get(p).subseteq(aEx.get(p)),
        aEx.get(p) == bEx.get(p).union(aVis),
        aSn.get(p).keys() == aEx.get(p),
        aVis.forall(t => aSn.get(p).get(t) == aTiles.get(t)),
        bEx.get(p).exclude(aVis).forall(t => aSn.get(p).get(t) == bSn.get(p).get(t)),
        k.g.tiles.forall(t => aObsVis.get(p).get(t) ==
          (if (aVis.contains(t)) Visible else if (aEx.get(p).contains(t)) Explored else Unexplored)),
        UNIT_IDS.forall(id => {
          val see = and { aPos.get(id) != OFF_BOARD, playerOf(id) == p or aSight.contains(aPos.get(id)) }
          and {
            aObsSeen.get(p).get(id) == see,
            see implies and { aObsPos.get(p).get(id) == aPos.get(id), aObsHp.get(p).get(id) == aHp.get(id) },
          }
        }),
        PLAYERS.forall(q => aObsShown.get(p).get(q) == (q == p or not(fog) or aFinished)),
        aObsView.get(p) == aView.get(p),
        viewSame implies aOb.get(p) == bOb.get(p),
        b.status == Finished implies and { aEx.get(p) == bEx.get(p), aSn.get(p) == bSn.get(p), aOb.get(p) == bOb.get(p) },
      }
    })
  }

}

module f7_machine {
  import f5_types.* from "./f5_tech_ranged"
  import f5_rules.* from "./f5_tech_ranged"
  import f7_types.*
  import f7_rules.*

  const BOARD: F5Board
  const MAX_TURNS: int
  // 操作できる部隊（移動・近接・長距離・建設に効く）。
  const PLOTTABLE: Set[UnitId]
  // 徴兵できる勢力。
  const RECRUITERS: Set[PlayerId]
  // UnlockTech を行える勢力と、行える技術。
  const UNLOCKERS: Set[PlayerId]
  const UNLOCKABLE: Set[TechId]
  // AdditionalResearch を行える勢力。
  const RESEARCHERS: Set[PlayerId]
  // true なら lastAction に操作と精算の詳細を残す。false なら種別と手番の勢力だけ。
  const TRACK_SNAPSHOT: bool
  // true なら Witness 用の選択フェーズの履歴（history、F7History）を残す。false なら固定値（TLC 全探索用）。
  const TRACK_HISTORY: bool
  const TRAFFIC_CAP: int
  const ALLOW_CRIT: bool
  const ALLOW_FUMBLE: bool
  const CFG: F5Config
  // 霧の有効・無効（RuleConfig.fogEnabled）。
  const FOG_ENABLED: bool
  // 遺跡の選択式報酬（RuleConfig.ruinsChoiceEnabled、M5c-02）。false なら F6 と同じ即時報酬（後方互換）。
  const RUINS_CHOICE_ENABLED: bool
  // 候補数（RuleConfig.ruinsCandidateCount、既定 1）。
  const RUINS_CANDIDATE_COUNT: int

  // ===== 観測項目（TS EngineState と1対1） =====
  var turn: int
  var activePlayer: PlayerId
  var phase: Phase
  var remainingSlots: int
  var maxSlotsThisTurn: int
  var status: GameStatus
  var winner: Winner
  var victoryReason: VictoryReason
  var units: UnitId -> F5Unit
  var tiles: TileId -> F5Tile
  var treasury: PlayerId -> int
  var science: PlayerId -> int
  var exploredRuinsCount: PlayerId -> int
  var connectedTiles: PlayerId -> Set[TileId]
  var defeatedEnemyCount: PlayerId -> int
  var vpBreakdown: VpState
  var techs: PlayerId -> Set[TechId]
  var techFirstUnlockedTurn: TechId -> int

  // ===== 霧（F6 と同じ1次変数。observation は F7Observation） =====
  var explored: PlayerId -> Set[TileId]
  var snapshots: PlayerId -> (TileId -> F6TileSnapshot)
  var observation: PlayerId -> F7Observation

  // ===== 選択フェーズ（M5c-01。1次変数） =====
  var f7Phase: F7Phase
  var pendingRuinsChoices: List[F7PendingRuinsChoice]

  // ===== 検査用の補助変数（規則の判定には使わない） =====
  var lastAction: F5Summary
  var frozen: Set[F5Snapshot]
  var history: F7History
  var choiceLog: F7ChoiceLog

  val G: HexGraph = BOARD.graph
  val ADJ: TileId -> Set[TileId] = adjacencyOf(BOARD.graph)
  val LANDS: Set[TileId] = BOARD.graph.tiles.filter(t => isPassable(BOARD.graph, t))
  val SEAS: Set[TileId] = BOARD.graph.tiles.filter(t => isSeaTile(BOARD.graph, t))
  val MOUNTAINS: Set[TileId] = BOARD.graph.tiles.filter(t => isMountainTile(BOARD.graph, t))
  val K: F5Static = {
    cfg: CFG, g: BOARD.graph, adj: adjacencyOf(BOARD.graph), caps: BOARD.capitals,
    lands: BOARD.graph.tiles.filter(t => isPassable(BOARD.graph, t)), maxTurns: MAX_TURNS, plottable: PLOTTABLE,
    recruiters: RECRUITERS, unlockers: UNLOCKERS, unlockable: UNLOCKABLE, researchers: RESEARCHERS, allowCrit: ALLOW_CRIT,
    allowFumble: ALLOW_FUMBLE, trafficCap: TRAFFIC_CAP,
  }
  // 今回の候補（プールが候補数以下なので全件）。
  val CANDIDATES: List[F7RuinsOption] = drawRuinsCandidates(ruinsRewardPoolOf(CFG), RUINS_CANDIDATE_COUNT)

  def connOf(ts: TileId -> F5Tile, us: UnitId -> F5Unit): PlayerId -> Set[TileId] = connectedOf(G, ADJ, BOARD.capitals, ts, us)

  def rec(s: F5Summary): F5Summary = if (TRACK_SNAPSHOT) s else blankSummary(s.kind, s.player)
  def critChoices: Set[bool] = if (ALLOW_CRIT) Set(false, true) else Set(false)
  def fumbleChoices: Set[bool] = if (ALLOW_FUMBLE) Set(false, true) else Set(false)

  def snapshotOf(
    t: int, a: PlayerId, ph: Phase, slots: int, maxSlots: int, st: GameStatus, w: Winner, r: VictoryReason, us: UnitId -> F5Unit,
    ts: TileId -> F5Tile, tr: PlayerId -> int, sc: PlayerId -> int, ru: PlayerId -> int, conn: PlayerId -> Set[TileId],
    df: PlayerId -> int, vp: VpState, tc: PlayerId -> Set[TechId], first: TechId -> int
  ): F5Snapshot = {
    turn: t, activePlayer: a, phase: ph, remainingSlots: slots, maxSlotsThisTurn: maxSlots, status: st, winner: w, victoryReason: r,
    units: us, tiles: ts, treasury: tr, science: sc, exploredRuinsCount: ru, connectedTiles: conn, defeatedEnemyCount: df,
    vpBreakdown: vp, techs: tc, techFirstUnlockedTurn: first,
  }

  val currentSnapshot: F5Snapshot = snapshotOf(
    turn, activePlayer, phase, remainingSlots, maxSlotsThisTurn, status, winner, victoryReason, units, tiles, treasury, science,
    exploredRuinsCount, connectedTiles, defeatedEnemyCount, vpBreakdown, techs, techFirstUnlockedTurn,
  )

  // 通常の操作と手番終了を受け付けるフェーズ（AllowsOtherActionInChoice は負例専用で、選択フェーズ中も通してしまう）。
  def inPlayPhase(bug: F7Bug): bool = f7Phase == F7PlayerTurn or bug == AllowsOtherActionInChoice
  // 選択の行動枠の条件（正しい規則では常に true。ConsumesSlotOnChoice は負例専用で行動枠1を要求する）。
  pure def chooseSlotGuard(bug: F7Bug, slots: int): bool = bug != ConsumesSlotOnChoice or slots >= 1
  // 両首都（M5a-04）。
  val CAPITALS: Set[TileId] = PLAYERS.map(p => BOARD.capitals.get(p))

  // ===== 霧と観測の同期（F6 の syncFog に選択フェーズの観測を加えたもの） =====

  // 遷移後の盤面 ts・部隊 us・状態 st・手番 active・選択フェーズ ph7・キュー pend と、同期前の探索済み baseEx・スナップショット baseSn から
  // 霧と観測の値を作る。inStep = false（初期状態）では負例の漏れ（LeaksPhaseToOpponent）を入れない。
  def fogStep7(
    us: UnitId -> F5Unit, ts: TileId -> F5Tile, st: GameStatus, tr: PlayerId -> int, sc: PlayerId -> int, ru: PlayerId -> int,
    conn: PlayerId -> Set[TileId], vp: VpState, baseEx: PlayerId -> Set[TileId], baseSn: PlayerId -> (TileId -> F6TileSnapshot),
    active: PlayerId, ph7: F7Phase, pend: List[F7PendingRuinsChoice], leak: bool
  ): F7FogStep = {
    val vis = PLAYERS.mapBy(p => visibleFromMaps(G, LANDS, ts.keys().mapBy(t => ts.get(t).owner), unitPosMap(us),
      UNIT_IDS.mapBy(id => us.get(id).hasMovedThisTurn), UNIT_IDS.mapBy(id => us.get(id).visitedThisTurn), st == Finished,
      FOG_ENABLED, false, p))
    val ex = PLAYERS.mapBy(p => baseEx.get(p).union(vis.get(p)))
    val sn = PLAYERS.mapBy(p => ex.get(p).mapBy(t => if (vis.get(p).contains(t)) ts.get(t) else baseSn.get(p).get(t)))
    val public = not(FOG_ENABLED) or st == Finished
    {
      vis: vis,
      ex: ex,
      sn: sn,
      ob: PLAYERS.mapBy(p => f7ObservationOf(
        observationOf(G, ts, us, vis.get(p), ex.get(p), sn.get(p), p, public, false, false, tr, sc, conn, ru, vp),
        phaseViewOf(FOG_ENABLED, st, active, ph7, pend, p, leak))),
    }
  }

  // 毎操作の後の同期: 霧・観測・選択フェーズ・補助変数（history・choiceLog）を書く。
  action sync7(
    bug: F7Bug,
    us: UnitId -> F5Unit, ts: TileId -> F5Tile, st: GameStatus, tr: PlayerId -> int, sc: PlayerId -> int, ru: PlayerId -> int,
    conn: PlayerId -> Set[TileId], vp: VpState, active: PlayerId, ph7: F7Phase, pend: List[F7PendingRuinsChoice], h: F7History,
    log: F7ChoiceLog
  ): bool = {
    val f = fogStep7(us, ts, st, tr, sc, ru, conn, vp, explored, snapshots, active, ph7, pend, bug == LeaksPhaseToOpponent)
    all {
      explored' = f.ex,
      snapshots' = f.sn,
      observation' = f.ob,
      f7Phase' = ph7,
      pendingRuinsChoices' = pend,
      history' = if (TRACK_HISTORY) h else EMPTY_F7_HISTORY,
      choiceLog' = log,
    }
  }

  action init = {
    val us = initialF5Units(BOARD)
    val ts = initialF5Tiles(BOARD)
    val slots = slotsFor(CFG, CFG.initialTreasury)
    nondet conn = Set(connOf(ts, us)).oneOf()
    val f = fogStep7(us, ts, Playing, PLAYERS.mapBy(p => CFG.initialTreasury), PLAYERS.mapBy(p => CFG.initialScience), ZERO_BY_PLAYER,
      conn, NoVp, PLAYERS.mapBy(p => CAPITALS), PLAYERS.mapBy(p => CAPITALS.mapBy(t => ts.get(t))), "A", F7PlayerTurn, List(), false)
    all {
      turn' = 1,
      activePlayer' = "A",
      phase' = PlayerTurn,
      remainingSlots' = slots,
      maxSlotsThisTurn' = slots,
      status' = Playing,
      winner' = NoWinner,
      victoryReason' = NoReason,
      units' = us,
      tiles' = ts,
      treasury' = PLAYERS.mapBy(p => CFG.initialTreasury),
      science' = PLAYERS.mapBy(p => CFG.initialScience),
      exploredRuinsCount' = ZERO_BY_PLAYER,
      connectedTiles' = conn,
      defeatedEnemyCount' = ZERO_BY_PLAYER,
      vpBreakdown' = NoVp,
      techs' = EMPTY_TECHS,
      techFirstUnlockedTurn' = NO_FIRST_UNLOCK,
      lastAction' = rec(blankSummary(NoAction, "A")),
      frozen' = Set(),
      explored' = f.ex,
      snapshots' = f.sn,
      observation' = f.ob,
      f7Phase' = F7PlayerTurn,
      pendingRuinsChoices' = List(),
      history' = EMPTY_F7_HISTORY,
      choiceLog' = INIT_LOG,
    }
  }

  // 通常の操作（手番中）の choiceLog。
  def coreLog: F7ChoiceLog = { step: F7CoreStep, entrySlots: choiceLog.entrySlots }

  // 手番中の操作の共通部分。領有・手番・ターン・決着・遺跡の探索数・選択フェーズは変えない。
  action commitInTurn(
    bug: F7Bug,
    us: UnitId -> F5Unit, ts: TileId -> F5Tile, conn: PlayerId -> Set[TileId], slots: int, tr: PlayerId -> int,
    sc: PlayerId -> int, df: PlayerId -> int, tc: PlayerId -> Set[TechId], first: TechId -> int, s: F5Summary
  ): bool = all {
    turn' = turn,
    activePlayer' = activePlayer,
    phase' = phase,
    remainingSlots' = slots,
    maxSlotsThisTurn' = maxSlotsThisTurn,
    status' = status,
    winner' = winner,
    victoryReason' = victoryReason,
    units' = us,
    tiles' = ts,
    treasury' = tr,
    science' = sc,
    exploredRuinsCount' = exploredRuinsCount,
    connectedTiles' = conn,
    defeatedEnemyCount' = df,
    vpBreakdown' = vpBreakdown,
    techs' = tc,
    techFirstUnlockedTurn' = first,
    lastAction' = rec(s),
    frozen' = frozen,
    sync7(bug, us, ts, status, tr, sc, exploredRuinsCount, conn, vpBreakdown, activePlayer, f7Phase, pendingRuinsChoices, history, coreLog),
  }

  def canAct(bug: F7Bug, id: UnitId): bool = and { status == Playing, phase == PlayerTurn, inPlayPhase(bug), PLOTTABLE.contains(id) }

  // 1歩の移動（F6 と同じ）。
  action stepMoveB(bug: F7Bug, id: UnitId, dst: TileId): bool = all {
    canAct(bug, id),
    canStepMove(CFG, G, techs.get(activePlayer), units, activePlayer, remainingSlots, id, dst),
    {
      nondet us = Set(units.set(id, movedUnit(units.get(id), dst))).oneOf()
      nondet ts = Set(enteredF5(tiles, dst, TRAFFIC_CAP)).oneOf()
      nondet conn = Set(connOf(ts, us)).oneOf()
      commitInTurn(bug, us, ts, conn, slotsAfter(units, remainingSlots, id), treasury, science, defeatedEnemyCount, techs,
        techFirstUnlockedTurn, { ...blankSummary(StepMoveAction, activePlayer), unit: id, fromTile: units.get(id).pos, toTile: dst })
    },
  }

  action stepMoveWith(id: UnitId, dst: TileId): bool = stepMoveB(NoF7Bug, id, dst)
  action stepMoveAny(bug: F7Bug): bool = {
    nondet id = PLOTTABLE.oneOf()
    nondet dst = G.tiles.oneOf()
    stepMoveB(bug, id, dst)
  }
  action StepMove = stepMoveAny(NoF7Bug)

  // 近接攻撃（F6 と同じ）。
  action meleeB(bug: F7Bug, id: UnitId, target: TileId, crit: bool): bool = all {
    canAct(bug, id),
    canMeleeAttack(CFG, G, techs.get(activePlayer), units, activePlayer, remainingSlots, id, target),
    critChoices.contains(crit),
    {
      nondet a = Set(units.get(id)).oneOf()
      nondet defHp = Set(UNIT_IDS.fold(0, (acc, d) => if (isEnemyAt(units, a.owner, d, target)) units.get(d).hp else acc)).oneOf()
      nondet dealt = Set(firstStrikeDamage(CFG, G, a, target, tiles.get(target).defenseFacility, crit)).oneOf()
      val killed = defHp <= dealt
      val attackerDies = not(killed) and a.hp <= ATK
      nondet us = Set(UNIT_IDS.mapBy(d =>
        if (d == id) {
          if (killed) {
            ...a, pos: target, mp: 0, actedThisTurn: true, hasMovedThisTurn: true, visitedThisTurn: a.visitedThisTurn.union(Set(target)),
          }
          else if (attackerDies) removed(a)
          else { ...a, hp: if (a.hp - ATK < 1) 1 else a.hp - ATK, mp: 0, actedThisTurn: true }
        }
        else if (isEnemyAt(units, a.owner, d, target)) {
          if (killed) removed(units.get(d)) else { ...units.get(d), hp: defHp - dealt }
        }
        else units.get(d))).oneOf()
      nondet ts = Set(if (killed) enteredF5(tiles, target, TRAFFIC_CAP) else tiles).oneOf()
      nondet conn = Set(connOf(ts, us)).oneOf()
      val df =
        if (killed) defeatedEnemyCount.set(a.owner, defeatedEnemyCount.get(a.owner) + 1)
        else if (attackerDies) defeatedEnemyCount.set(opponent(a.owner), defeatedEnemyCount.get(opponent(a.owner)) + 1)
        else defeatedEnemyCount
      commitInTurn(bug, us, ts, conn, slotsAfter(units, remainingSlots, id), treasury, science, df, techs, techFirstUnlockedTurn, {
        ...blankSummary(MeleeAttackAction, activePlayer), unit: id, fromTile: a.pos, toTile: target, crit: crit, dealt: dealt,
        taken: if (killed) 0 else ATK, killed: killed, preAttacker: a, preDefenderHp: defHp,
        preTargetDefense: tiles.get(target).defenseFacility,
      })
    },
  }

  action meleeAttackWith(id: UnitId, target: TileId, crit: bool): bool = meleeB(NoF7Bug, id, target, crit)
  action meleeAny(bug: F7Bug): bool = {
    nondet id = PLOTTABLE.oneOf()
    nondet target = G.tiles.oneOf()
    nondet crit = critChoices.oneOf()
    meleeB(bug, id, target, crit)
  }
  action MeleeAttack = meleeAny(NoF7Bug)

  // 長距離攻撃（F6 と同じ）。
  action rangedB(bug: F7Bug, id: UnitId, target: TileId): bool = {
    val u = units.get(id)
    val p = activePlayer
    all {
      canAct(bug, id),
      u.owner == p,
      isAlive(u),
      isReady(u),
      remainingSlots >= 1,
      not(CFG.rangedRequiresCombatTech) or techs.get(p).contains("Combat"),
      atRange2(ADJ, u.pos, target),
      hasEnemyAt(units, p, target),
      {
        nondet defHp = Set(UNIT_IDS.fold(0, (acc, d) => if (isEnemyAt(units, p, d, target)) units.get(d).hp else acc)).oneOf()
        val tDef = tiles.get(target).defenseFacility
        nondet dealt = Set(rangedDamage(CFG, G, u, target, tDef)).oneOf()
        val killed = defHp <= dealt
        val counterOn = not(killed) and tDef
        val counter = if (counterOn) rangedCounterDamage(CFG, G, tiles.get(u.pos).defenseFacility, u.pos) else 0
        val attackerDies = counterOn and u.hp <= counter
        nondet us = Set(UNIT_IDS.mapBy(d =>
          if (d == id) {
            if (attackerDies) removed(u)
            else { ...u, hp: if (u.hp - counter < 1) 1 else u.hp - counter, mp: 0, actedThisTurn: true }
          }
          else if (isEnemyAt(units, p, d, target)) {
            if (killed) removed(units.get(d)) else { ...units.get(d), hp: defHp - dealt }
          }
          else units.get(d))).oneOf()
        nondet conn = Set(connOf(tiles, us)).oneOf()
        val df =
          if (killed) defeatedEnemyCount.set(p, defeatedEnemyCount.get(p) + 1)
          else if (attackerDies) defeatedEnemyCount.set(opponent(p), defeatedEnemyCount.get(opponent(p)) + 1)
          else defeatedEnemyCount
        commitInTurn(bug, us, tiles, conn, slotsAfter(units, remainingSlots, id), treasury, science, df, techs, techFirstUnlockedTurn, {
          ...blankSummary(RangedAttackAction, p), unit: id, fromTile: u.pos, toTile: target, dealt: dealt, taken: counter,
          killed: killed, preAttacker: u, preDefenderHp: defHp, preTargetDefense: tDef,
        })
      },
    }
  }

  action rangedAttackWith(id: UnitId, target: TileId): bool = rangedB(NoF7Bug, id, target)
  action rangedAny(bug: F7Bug): bool = {
    nondet id = PLOTTABLE.oneOf()
    nondet target = G.tiles.oneOf()
    rangedB(bug, id, target)
  }
  action RangedAttack = rangedAny(NoF7Bug)

  // 施設の建設（F6 と同じ）。
  action buildB(bug: F7Bug, id: UnitId, kind: FacilityKind): bool = {
    val u = units.get(id)
    val t = u.pos
    val p = activePlayer
    all {
      canAct(bug, id),
      kind != NoFacility,
      u.owner == p,
      isAlive(u),
      isReady(u),
      remainingSlots >= 1,
      kind != DefenseFacility or not(CFG.defenseRequiresCombatTech) or techs.get(p).contains("Combat"),
      LANDS.contains(t),
      tiles.get(t).owner == Some(p),
      not(hasFacility(tiles.get(t), kind)),
      treasury.get(p) >= facilityCost(CFG, kind),
      {
        nondet us = Set(units.set(id, { ...u, mp: 0, actedThisTurn: true })).oneOf()
        nondet ts = Set(tiles.set(t, withFacility(tiles.get(t), kind))).oneOf()
        nondet conn = Set(connOf(ts, us)).oneOf()
        commitInTurn(bug, us, ts, conn, slotsAfter(units, remainingSlots, id),
          treasury.set(p, treasury.get(p) - facilityCost(CFG, kind)), science, defeatedEnemyCount, techs, techFirstUnlockedTurn,
          { ...blankSummary(BuildFacilityAction, p), unit: id, fromTile: t, toTile: t, facility: kind })
      },
    }
  }

  action buildWith(id: UnitId, kind: FacilityKind): bool = buildB(NoF7Bug, id, kind)
  action buildAny(bug: F7Bug): bool = {
    nondet id = PLOTTABLE.oneOf()
    nondet kind = FACILITY_KINDS.oneOf()
    buildB(bug, id, kind)
  }
  action BuildFacility = buildAny(NoF7Bug)

  // 徴兵（F6 と同じ）。
  action misfireWith(bug: F7Bug, p: PlayerId): bool = commitInTurn(bug, units, tiles, connectedTiles, remainingSlots - 1,
    treasury.set(p, treasury.get(p) + CFG.misfireT), science.set(p, science.get(p) + CFG.misfireS), defeatedEnemyCount, techs,
    techFirstUnlockedTurn, { ...blankSummary(RecruitAction, p), recruit: RecruitMisfired })

  action placeRecruitWith(bug: F7Bug, p: PlayerId, cands: Set[TileId], reserve: Set[UnitId]): bool = all {
    reserve != Set(),
    {
      nondet rid = reserve.oneOf()
      val t = recruitTileOf(BOARD.capitals, p, cands)
      val fresh = {
        owner: p, pos: t, hp: INITIAL_HP, mp: 0, actedThisTurn: true, hasMovedThisTurn: false, visitedThisTurn: Set(t),
        stationedAtTurnStart: t, newlyRecruited: true, deployed: true,
      }
      nondet us = Set(units.set(rid, fresh)).oneOf()
      nondet conn = Set(connOf(tiles, us)).oneOf()
      commitInTurn(bug, us, tiles, conn, remainingSlots - 1, treasury.set(p, treasury.get(p) - CFG.recruitCost), science,
        defeatedEnemyCount, techs, techFirstUnlockedTurn, { ...blankSummary(RecruitAction, p), unit: rid, toTile: t, recruit: RecruitPlaced })
    },
  }

  action recruitB(bug: F7Bug): bool = {
    val p = activePlayer
    all {
      status == Playing,
      phase == PlayerTurn,
      inPlayPhase(bug),
      RECRUITERS.contains(p),
      remainingSlots >= 1,
      treasury.get(p) >= CFG.recruitCost,
      {
        nondet cands = Set(recruitCandidates(G, BOARD.capitals, tiles, units, connectedTiles, p)).oneOf()
        nondet reserve = Set(reserveOf(units, p)).oneOf()
        if (cands == Set()) misfireWith(bug, p) else placeRecruitWith(bug, p, cands, reserve)
      },
    }
  }
  action Recruit = recruitB(NoF7Bug)

  // 中世技術の解禁による即時の科学勝利（F6 と同じ）。選択フェーズは F7GameOver。
  action finishScience(bug: F7Bug, p: PlayerId, ts: TileId -> F5Tile, sc: PlayerId -> int, tc: PlayerId -> Set[TechId], first: TechId -> int, s: F5Summary): bool = {
    val finalUnits = UNIT_IDS.mapBy(id => restUnit(units.get(id)))
    val vp = VpOf(PLAYERS.mapBy(r => vpRecordOf(CFG, LANDS, ts, connectedTiles, treasury, sc, exploredRuinsCount, defeatedEnemyCount, tc, r)))
    val w = winnerOf(p)
    all {
      turn' = turn,
      activePlayer' = activePlayer,
      phase' = GameOver,
      remainingSlots' = 0,
      maxSlotsThisTurn' = 0,
      status' = Finished,
      winner' = w,
      victoryReason' = ScienceVictory,
      units' = finalUnits,
      tiles' = ts,
      treasury' = treasury,
      science' = sc,
      exploredRuinsCount' = exploredRuinsCount,
      connectedTiles' = connectedTiles,
      defeatedEnemyCount' = defeatedEnemyCount,
      vpBreakdown' = vp,
      techs' = tc,
      techFirstUnlockedTurn' = first,
      lastAction' = rec(s),
      frozen' = Set(snapshotOf(turn, activePlayer, GameOver, 0, 0, Finished, w, ScienceVictory, finalUnits, ts, treasury, sc,
        exploredRuinsCount, connectedTiles, defeatedEnemyCount, vp, tc, first)),
      sync7(bug, finalUnits, ts, Finished, treasury, sc, exploredRuinsCount, connectedTiles, vp, activePlayer, F7GameOver, List(), history,
        { step: F7CoreStep, entrySlots: NO_SLOTS }),
    }
  }

  // 技術の解禁（F6 と同じ）。
  action unlockB(bug: F7Bug, tech: TechId): bool = {
    val p = activePlayer
    val owned = techs.get(p)
    val cost = techCost(CFG, tech)
    val tc = techs.set(p, owned.union(Set(tech)))
    val first = if (techFirstUnlockedTurn.get(tech) == NO_TURN) techFirstUnlockedTurn.set(tech, turn) else techFirstUnlockedTurn
    val sc = science.set(p, science.get(p) - cost)
    val cap = BOARD.capitals.get(p)
    val grant = and { tech == "Combat", tiles.get(cap).owner == Some(p), not(tiles.get(cap).defenseFacility) }
    val ts = if (grant) tiles.set(cap, { ...tiles.get(cap), defenseFacility: true }) else tiles
    val s = { ...blankSummary(UnlockTechAction, p), tech: tech, capitalDefenseGranted: grant }
    all {
      status == Playing,
      phase == PlayerTurn,
      inPlayPhase(bug),
      CFG.techEnabled,
      UNLOCKERS.contains(p),
      UNLOCKABLE.contains(tech),
      TECH_IDS.contains(tech),
      not(owned.contains(tech)),
      science.get(p) >= cost,
      tech != "Medieval" or prereqCount(owned) >= CFG.medievalRequiredTechs,
      if (tech == "Medieval") finishScience(bug, p, ts, sc, tc, first, s)
      else commitInTurn(bug, units, ts, connectedTiles, remainingSlots, treasury, sc, defeatedEnemyCount, tc, first, s),
    }
  }

  action unlockWith(tech: TechId): bool = unlockB(NoF7Bug, tech)
  action unlockAny(bug: F7Bug): bool = {
    nondet tech = UNLOCKABLE.oneOf()
    unlockB(bug, tech)
  }
  action UnlockTech = unlockAny(NoF7Bug)

  // 追加研究（F6 と同じ）。
  action researchB(bug: F7Bug, fumble: bool): bool = {
    val p = activePlayer
    val gain = if (fumble) CFG.additionalResearchFumbleScience else CFG.additionalResearchSuccessScience
    all {
      status == Playing,
      phase == PlayerTurn,
      inPlayPhase(bug),
      CFG.techEnabled,
      RESEARCHERS.contains(p),
      fumbleChoices.contains(fumble),
      remainingSlots >= 1,
      treasury.get(p) >= CFG.additionalResearchCost,
      commitInTurn(bug, units, tiles, connectedTiles, remainingSlots - 1, treasury.set(p, treasury.get(p) - CFG.additionalResearchCost),
        science.set(p, science.get(p) + gain), defeatedEnemyCount, techs, techFirstUnlockedTurn,
        { ...blankSummary(AdditionalResearchAction, p), fumble: fumble, dealt: gain }),
    }
  }

  action researchWith(fumble: bool): bool = researchB(NoF7Bug, fumble)
  action researchAny(bug: F7Bug): bool = {
    nondet fumble = fumbleChoices.oneOf()
    researchB(bug, fumble)
  }
  action AdditionalResearch = researchAny(NoF7Bug)

  // 手番終了の後半（② 補給再計算 → ③ 首都陥落 → ④ 安定生産 → ⑤ 回復 → ⑥ 経済勝利 → ⑦ ターン末 VP → ⑧ 手番交代）。
  // ts1・tr0・sc0・ru・us0 は ① の後（選択ありなら報酬の選択の後）の値。captured〜ruinsTiles は要約（lastAction）用。
  // closeRun = true は最後の報酬選択（Witness の履歴に選択フェーズの記録を閉じる。chosenTile はその選択のマス）。
  action completeTurn(
    bug: F7Bug,
    ts1: TileId -> F5Tile, tr0: PlayerId -> int, sc0: PlayerId -> int, ru: PlayerId -> int, us0: UnitId -> F5Unit,
    capturedTiles: Set[TileId], firstTiles: Set[TileId], ruinsTiles: Set[TileId], destroyed: Set[TileId], closeRun: bool,
    chosenTile: TileId, logStep: F7StepKind
  ): bool = {
    nondet p = Set(activePlayer).oneOf()
    nondet q = Set(opponent(p)).oneOf()
    // ② 両勢力の補給接続の再計算
    nondet conn = Set(connOf(ts1, us0)).oneOf()
    // ③ 首都陥落
    nondet capWin = Set(capitalOutcome(BOARD, ts1)).oneOf()
    nondet capFell = Set(capWin != NoWinner).oneOf()
    // ④ 安定生産（③で決着したら行わない）
    nondet domestic = Set(techs.get(p).contains("Domestic")).oneOf()
    nondet stableTiles = Set(if (capFell) Set() else LANDS.filter(t => ts1.get(t).owner == Some(p) and not(ts1.get(t).harvestedThisTurn))).oneOf()
    nondet stableConn = Set(stableTiles.intersect(conn.get(p))).oneOf()
    nondet stableEnc = Set(stableTiles.exclude(stableConn)).oneOf()
    nondet cap = Set(BOARD.capitals.get(p)).oneOf()
    nondet tr = Set(tr0.set(p, tr0.get(p) + sumOver(stableTiles, t => stableTreasuryOf(CFG, G, ts1.get(t), t, stableConn.contains(t), domestic)))).oneOf()
    nondet sc = Set(sc0.set(p, sc0.get(p) + sumOver(stableTiles, t => stableScienceOf(CFG, G, ts1.get(t), t, stableConn.contains(t), t == cap, domestic)))).oneOf()
    nondet ts2 = Set(ts1.keys().mapBy(t => if (stableTiles.contains(t)) { ...ts1.get(t), harvestedThisTurn: true } else ts1.get(t))).oneOf()
    // ⑤ 自動回復（③で決着したら行わない）
    nondet healed = Set(
      if (capFell) Set()
      else UNIT_IDS.filter(id => and {
        us0.get(id).owner == p, isAlive(us0.get(id)), us0.get(id).hp < INITIAL_HP, conn.get(p).contains(us0.get(id).pos),
      })).oneOf()
    nondet us5 = Set(UNIT_IDS.mapBy(id =>
      if (healed.contains(id)) {
        val h = us0.get(id).hp + CFG.healAmount
        { ...us0.get(id), hp: if (h > INITIAL_HP) INITIAL_HP else h }
      }
      else us0.get(id))).oneOf()
    // ⑥ 経済勝利
    nondet ecoA = Set(conn.get("A").size() >= CFG.economicTiles and tr.get("A") >= CFG.economicTreasury).oneOf()
    nondet ecoB = Set(conn.get("B").size() >= CFG.economicTiles and tr.get("B") >= CFG.economicTreasury).oneOf()
    nondet ecoWin = Set(if (capFell) NoWinner else if (ecoA and ecoB) Draw else if (ecoA) WinnerA else if (ecoB) WinnerB else NoWinner).oneOf()
    // ⑦ 最終ターンの正式 VP 決着
    nondet atLimit = Set(p == "B" and turn >= MAX_TURNS).oneOf()
    nondet vpDecided = Set(not(capFell) and ecoWin == NoWinner and atLimit).oneOf()
    nondet isOver = Set(capFell or ecoWin != NoWinner or vpDecided).oneOf()
    nondet vp = Set(if (isOver) PLAYERS.mapBy(r => vpRecordOf(CFG, LANDS, ts2, conn, tr, sc, ru, defeatedEnemyCount, techs, r))
      else PLAYERS.mapBy(r => ZERO_VP)).oneOf()
    nondet w = Set(if (capFell) capWin else if (ecoWin != NoWinner) ecoWin else if (vpDecided) vpWinnerOf(vp, conn, tr) else NoWinner).oneOf()
    nondet reason = Set(
      if (w == Draw) DrawResult else if (capFell) CapitalFall else if (ecoWin != NoWinner) EconomicVictory
      else if (vpDecided) VpVictory else NoReason).oneOf()
    // ⑧ 手番交代＋次の勢力の手番開始の技術伝播
    nondet newTurn = Set(not(isOver) and p == "B").oneOf()
    nondet finalTurn = Set(if (newTurn) turn + 1 else turn).oneOf()
    nondet spread = Set(if (isOver) Set() else spreadOf(CFG, techs.get(q), techFirstUnlockedTurn, finalTurn, CFG.techSpreadDelayTurns)).oneOf()
    nondet qCap = Set(BOARD.capitals.get(q)).oneOf()
    nondet spreadGrant = Set(and { spread.contains("Combat"), ts2.get(qCap).owner == Some(q), not(ts2.get(qCap).defenseFacility) }).oneOf()
    nondet finalTiles = Set(ts2.keys().mapBy(t => {
      val base = if (newTurn) { ...ts2.get(t), harvestedThisTurn: false } else ts2.get(t)
      if (spreadGrant and t == qCap) { ...base, defenseFacility: true } else base
    })).oneOf()
    nondet finalUnits = Set(
      if (isOver) UNIT_IDS.mapBy(id => restUnit(us5.get(id)))
      else UNIT_IDS.mapBy(id => if (us5.get(id).owner == q) startUnit(us5.get(id)) else restUnit(us5.get(id)))).oneOf()
    nondet finalTechs = Set(if (isOver) techs else techs.set(q, techs.get(q).union(spread))).oneOf()
    nondet finalActive = Set(if (isOver) p else q).oneOf()
    nondet finalPhase = Set(if (isOver) GameOver else PlayerTurn).oneOf()
    nondet finalSlots = Set(if (isOver) 0 else slotsFor(CFG, tr.get(q))).oneOf()
    nondet finalStatus = Set(if (isOver) Finished else Playing).oneOf()
    nondet finalVp = Set(if (isOver) VpOf(vp) else NoVp).oneOf()
    nondet rr = Set(history.current).oneOf()
    nondet closed = Set({ ...rr, chosen: rr.chosen.append(chosenTile), handedOver: finalActive != p }).oneOf()
    nondet h = Set(if (closeRun) { current: EMPTY_RUN, completed: history.completed.union(Set(closed)) } else history).oneOf()
    all {
      turn' = finalTurn,
      activePlayer' = finalActive,
      phase' = finalPhase,
      remainingSlots' = finalSlots,
      maxSlotsThisTurn' = finalSlots,
      status' = finalStatus,
      winner' = w,
      victoryReason' = reason,
      units' = finalUnits,
      tiles' = finalTiles,
      treasury' = tr,
      science' = sc,
      exploredRuinsCount' = ru,
      connectedTiles' = conn,
      defeatedEnemyCount' = defeatedEnemyCount,
      vpBreakdown' = finalVp,
      techs' = finalTechs,
      techFirstUnlockedTurn' = techFirstUnlockedTurn,
      lastAction' = rec({
        ...blankSummary(EndPlayerTurnAction, p), captured: capturedTiles, firstArrival: firstTiles, stableConnected: stableConn,
        stableEnclave: stableEnc, healed: healed, ruinsExplored: ruinsTiles, defenseDestroyed: destroyed, spread: spread,
        capitalDefenseGranted: spreadGrant,
      }),
      frozen' =
        if (isOver) Set(snapshotOf(finalTurn, finalActive, finalPhase, finalSlots, finalSlots, finalStatus, w, reason, finalUnits,
          finalTiles, tr, sc, ru, conn, defeatedEnemyCount, finalVp, finalTechs, techFirstUnlockedTurn))
        else frozen,
      sync7(bug, finalUnits, finalTiles, finalStatus, tr, sc, ru, conn, finalVp, finalActive, if (isOver) F7GameOver else F7PlayerTurn,
        List(), h, { step: logStep, entrySlots: NO_SLOTS }),
    }
  }

  // 手番終了（M5c-01）。① 領有確定の後、選択ありで未探索の遺跡の初回領有があれば選択フェーズへ（②〜⑧ を保留）、
  // それ以外は F6 と同じく即時に遺跡の報酬を加えて ②〜⑧ を完遂する。
  action endB(bug: F7Bug): bool = {
    nondet p = Set(activePlayer).oneOf()
    nondet q = Set(opponent(p)).oneOf()
    // ① 領有確定＋先着ボーナス＋防衛施設の占領破壊（陸マスだけ）と、初回領有の未探索の遺跡
    nondet stationed = Set(LANDS.filter(t => UNIT_IDS.exists(id => units.get(id).owner == p and isAt(units.get(id), t)))).oneOf()
    nondet capturedTiles = Set(stationed.filter(t => tiles.get(t).owner != Some(p))).oneOf()
    nondet firstTiles = Set(capturedTiles.filter(t => not(tiles.get(t).harvestedThisTurn))).oneOf()
    nondet ruinsTiles = Set(capturedTiles.filter(t => G.feature.get(t) == Ruins and not(tiles.get(t).ruinsExplored))).oneOf()
    nondet destroyed = Set(capturedTiles.filter(t => tiles.get(t).defenseFacility and tiles.get(t).owner == Some(q))).oneOf()
    nondet defer = Set(RUINS_CHOICE_ENABLED and ruinsTiles != Set()).oneOf()
    nondet explore = Set(if (defer) Set() else ruinsTiles).oneOf()
    nondet ts1 = Set(tiles.keys().mapBy(t =>
      if (capturedTiles.contains(t)) {
        ...tiles.get(t), owner: Some(p), harvestedThisTurn: tiles.get(t).harvestedThisTurn or firstTiles.contains(t),
        ruinsExplored: tiles.get(t).ruinsExplored or explore.contains(t),
        defenseFacility: tiles.get(t).defenseFacility and not(destroyed.contains(t)),
      }
      else tiles.get(t))).oneOf()
    nondet tr1 = Set(treasury.set(p, treasury.get(p) + sumOver(firstTiles, t => firstTreasuryOf(CFG, G, t)) + CFG.ruinsT * explore.size())).oneOf()
    nondet sc1 = Set(science.set(p, science.get(p) + sumOver(firstTiles, t => firstScienceOf(CFG, G, t)) + CFG.ruinsS * explore.size())).oneOf()
    nondet ru1 = Set(exploredRuinsCount.set(p, exploredRuinsCount.get(p) + explore.size())).oneOf()
    nondet queue0 = Set(ruinsQueueOf(units, p, ruinsTiles, CANDIDATES)).oneOf()
    nondet queue = Set(if (bug == DoubleRuinsReward) queue0.concat(queue0) else queue0).oneOf()
    nondet rr = Set({ ...EMPTY_RUN, player: p, entrySlots: remainingSlots, units: unitsOfQueue(queue), tiles: tilesOfQueue(queue) }).oneOf()
    all {
      status == Playing,
      phase == PlayerTurn,
      inPlayPhase(bug),
      if (defer) all {
        turn' = turn,
        activePlayer' = activePlayer,
        phase' = phase,
        remainingSlots' = remainingSlots,
        maxSlotsThisTurn' = maxSlotsThisTurn,
        status' = status,
        winner' = winner,
        victoryReason' = victoryReason,
        units' = units,
        tiles' = ts1,
        treasury' = tr1,
        science' = sc1,
        exploredRuinsCount' = exploredRuinsCount,
        connectedTiles' = connectedTiles,
        defeatedEnemyCount' = defeatedEnemyCount,
        vpBreakdown' = vpBreakdown,
        techs' = techs,
        techFirstUnlockedTurn' = techFirstUnlockedTurn,
        lastAction' = rec({ ...blankSummary(NoAction, p), captured: capturedTiles, firstArrival: firstTiles, defenseDestroyed: destroyed }),
        frozen' = frozen,
        sync7(bug, units, ts1, Playing, tr1, sc1, exploredRuinsCount, connectedTiles, vpBreakdown, p, F7RuinsRewardChoice, queue,
          { ...history, current: rr }, { step: F7CaptureStep, entrySlots: remainingSlots }),
      }
      else completeTurn(bug, ts1, tr1, sc1, ru1, units, capturedTiles, firstTiles, explore, destroyed, false, OFF_BOARD, F7CoreStep),
    }
  }

  action EndPlayerTurn = endB(NoF7Bug)

  // 遺跡の報酬選択の適用（キューが空でなく choiceIndex が範囲内であることは chooseWith が先に確かめる）。
  action chooseApply(bug: F7Bug, choiceIndex: int): bool = {
    nondet p = Set(activePlayer).oneOf()
    nondet hd = Set(pendingRuinsChoices[0]).oneOf()
    nondet rest = Set(pendingRuinsChoices.slice(1, pendingRuinsChoices.length())).oneOf()
    nondet opt = Set(hd.candidates[choiceIndex]).oneOf()
    nondet ts1 = Set(tiles.set(hd.tileId, { ...tiles.get(hd.tileId), ruinsExplored: true })).oneOf()
    nondet tr1 = Set(treasury.set(p, treasury.get(p) + opt.treasury)).oneOf()
    nondet sc1 = Set(science.set(p, science.get(p) + opt.science)).oneOf()
    nondet ru1 = Set(exploredRuinsCount.set(p, exploredRuinsCount.get(p) + 1)).oneOf()
    nondet hu = Set(units.get(hd.unitId)).oneOf()
    nondet healedHp = Set(if (hu.hp + opt.heal > INITIAL_HP) INITIAL_HP else hu.hp + opt.heal).oneOf()
    nondet us1 = Set(if (isAlive(hu) and opt.heal > 0) units.set(hd.unitId, { ...hu, hp: healedHp }) else units).oneOf()
    nondet slots1 = Set(if (bug == ConsumesSlotOnChoice) remainingSlots - 1 else remainingSlots).oneOf()
    nondet rr = Set(history.current).oneOf()
    all {
      chooseSlotGuard(bug, remainingSlots),
      if (rest.length() > 0) all {
        turn' = turn,
        activePlayer' = activePlayer,
        phase' = phase,
        remainingSlots' = slots1,
        maxSlotsThisTurn' = maxSlotsThisTurn,
        status' = status,
        winner' = winner,
        victoryReason' = victoryReason,
        units' = us1,
        tiles' = ts1,
        treasury' = tr1,
        science' = sc1,
        exploredRuinsCount' = ru1,
        connectedTiles' = connectedTiles,
        defeatedEnemyCount' = defeatedEnemyCount,
        vpBreakdown' = vpBreakdown,
        techs' = techs,
        techFirstUnlockedTurn' = techFirstUnlockedTurn,
        lastAction' = rec({ ...blankSummary(NoAction, p), ruinsExplored: Set(hd.tileId) }),
        frozen' = frozen,
        sync7(bug, us1, ts1, Playing, tr1, sc1, ru1, connectedTiles, vpBreakdown, p, F7RuinsRewardChoice, rest,
          { ...history, current: { ...rr, chosen: rr.chosen.append(hd.tileId) } }, { step: F7ChooseStep, entrySlots: choiceLog.entrySlots }),
      }
      else completeTurn(bug, ts1, tr1, sc1, ru1, us1, Set(), Set(), Set(), Set(), true, hd.tileId, F7ChooseStep),
    }
  }

  // 遺跡の報酬選択（M5c-01）。行動枠0（ConsumesSlotOnChoice は負例専用）。キューの先頭と候補の添字を、参照する前に確かめる。
  action chooseB(bug: F7Bug, choiceIndex: int): bool = all {
    status == Playing,
    f7Phase == F7RuinsRewardChoice,
    pendingRuinsChoices.length() > 0,
    0 <= choiceIndex,
    if (pendingRuinsChoices.length() > 0) choiceIndex < pendingRuinsChoices[0].candidates.length() else false,
    chooseApply(bug, choiceIndex),
  }
  action chooseWith(choiceIndex: int): bool = chooseB(NoF7Bug, choiceIndex)

  action chooseAny(bug: F7Bug): bool = {
    nondet choiceIndex = 0.to(RUINS_CANDIDATE_COUNT - 1).oneOf()
    chooseB(bug, choiceIndex)
  }
  action ChooseRuinsReward = chooseAny(NoF7Bug)

  // 決着後は観測項目も霧も選択フェーズも何も変えない（P5-11）。
  action stayFinished = all {
    status == Finished,
    turn' = turn,
    activePlayer' = activePlayer,
    phase' = phase,
    remainingSlots' = remainingSlots,
    maxSlotsThisTurn' = maxSlotsThisTurn,
    status' = status,
    winner' = winner,
    victoryReason' = victoryReason,
    units' = units,
    tiles' = tiles,
    treasury' = treasury,
    science' = science,
    exploredRuinsCount' = exploredRuinsCount,
    connectedTiles' = connectedTiles,
    defeatedEnemyCount' = defeatedEnemyCount,
    vpBreakdown' = vpBreakdown,
    techs' = techs,
    techFirstUnlockedTurn' = techFirstUnlockedTurn,
    lastAction' = rec(blankSummary(StayFinishedAction, activePlayer)),
    frozen' = frozen,
    history' = history,
    explored' = explored,
    snapshots' = snapshots,
    observation' = observation,
    f7Phase' = f7Phase,
    pendingRuinsChoices' = pendingRuinsChoices,
    choiceLog' = choiceLog,
  }

  // 1ステップ（bug = NoF7Bug が正しい規則）。負例の壊れたステップ stepF7…（TLC の --step に渡す）は、同じ操作に F7Bug を1つ入れたもの。
  action stepB(bug: F7Bug): bool = any {
    stepMoveAny(bug), meleeAny(bug), rangedAny(bug), buildAny(bug), recruitB(bug), unlockAny(bug), researchAny(bug), endB(bug),
    chooseAny(bug), stayFinished,
  }
  action step = stepB(NoF7Bug)
  action stepF7LeaksPhaseToOpponent = stepB(LeaksPhaseToOpponent)
  action stepF7AllowsOtherActionInChoice = stepB(AllowsOtherActionInChoice)
  action stepF7DoubleRuinsReward = stepB(DoubleRuinsReward)
  action stepF7ConsumesSlotOnChoice = stepB(ConsumesSlotOnChoice)

  // ===== コア規則の不変条件（F6 の P5-01〜P5-11 の写し。P7-04 の部品） =====
  // 選択フェーズ（③ 首都陥落の判定を保留している間）は、首都が落ちていても進行中でよい（P5-09 の写しだけを変える）。

  val la = lastAction
  val afterEnd = TRACK_SNAPSHOT and la.kind == EndPlayerTurnAction
  val inChoice: bool = f7Phase == F7RuinsRewardChoice

  def meetsEconomic(p: PlayerId): bool =
    connectedTiles.get(p).size() >= CFG.economicTiles and treasury.get(p) >= CFG.economicTreasury
  val maxSlotsBound: int = CFG.slotsPerTurn + CFG.slotThresholds.size()
  val UNIT_TILES: Set[TileId] = LANDS.union(SEAS)

  val invF7Core_P01_NoStacking = UNIT_IDS.forall(a => UNIT_IDS.forall(b =>
    (a != b and isAlive(units.get(a)) and isAlive(units.get(b))) implies units.get(a).pos != units.get(b).pos))

  val invF7Core_P02_SlotsAndMp = and {
    0 <= remainingSlots,
    remainingSlots <= maxSlotsThisTurn,
    status == Playing implies and { CFG.slotsPerTurn <= maxSlotsThisTurn, maxSlotsThisTurn <= maxSlotsBound },
    status == Finished implies maxSlotsThisTurn == 0,
    UNIT_IDS.forall(id => 0 <= units.get(id).mp and units.get(id).mp <= MOVE_LIMIT),
    UNIT_IDS.filter(id => units.get(id).owner == activePlayer and units.get(id).actedThisTurn).size() <= maxSlotsThisTurn - remainingSlots,
    UNIT_IDS.forall(id => {
      val u = units.get(id)
      and {
        (status == Finished or u.owner != activePlayer or not(isAlive(u))) implies and {
          u.mp == 0, not(u.actedThisTurn), not(u.hasMovedThisTurn), u.visitedThisTurn == Set(),
        },
        u.hasMovedThisTurn implies u.actedThisTurn,
        u.newlyRecruited implies and { isAlive(u), u.deployed, not(u.hasMovedThisTurn) },
        (status == Playing and u.owner == activePlayer and u.newlyRecruited) implies and { u.mp == 0, u.actedThisTurn },
        (status == Playing and u.newlyRecruited and u.owner != activePlayer) implies u.pos == u.stationedAtTurnStart,
        (status == Playing and u.owner == activePlayer and isAlive(u)) implies and {
          u.actedThisTurn iff u.mp < MOVE_LIMIT,
          u.visitedThisTurn.contains(u.pos),
          u.visitedThisTurn.contains(u.stationedAtTurnStart),
          u.hasMovedThisTurn iff u.pos != u.stationedAtTurnStart,
          u.visitedThisTurn.size() + u.mp <= 1 + MOVE_LIMIT,
        },
      }
    }),
  }

  val invF7Core_P03_UnitsAndOwnership = and {
    UNIT_IDS.forall(id => {
      val u = units.get(id)
      and {
        u.owner == playerOf(id),
        isAlive(u) iff u.pos != OFF_BOARD,
        isAlive(u) implies and { u.deployed, UNIT_TILES.contains(u.pos), UNIT_TILES.contains(u.stationedAtTurnStart) },
        not(isAlive(u)) implies and { u.stationedAtTurnStart == OFF_BOARD, not(u.newlyRecruited) },
        not(u.deployed) implies and { u.hp == 0, not(BOARD.placement.keys().contains(id)) },
      }
    }),
    PLAYERS.forall(p => UNIT_IDS.filter(id => playerOf(id) == p and units.get(id).deployed).size() <= MAX_UNITS_PER_PLAYER),
    status == Playing implies UNIT_IDS.forall(id => {
      val u = units.get(id)
      (isAlive(u) and not(u.hasMovedThisTurn) and LANDS.contains(u.pos)) implies tiles.get(u.pos).owner == Some(u.owner)
    }),
    afterEnd implies la.captured.forall(t => and { LANDS.contains(t), tiles.get(t).owner == Some(la.player) }),
  }

  val invF7Core_P04_RoadConsistency = tiles.keys().forall(t => and {
    tiles.get(t).traffic >= 0,
    tiles.get(t).hasRoad == (tiles.get(t).traffic >= ROAD_THRESHOLD),
  })

  def p05Pass(p: PlayerId, t: TileId): bool = and {
    UNIT_IDS.forall(id => isAt(units.get(id), t) implies units.get(id).owner == p),
    or { tiles.get(t).owner == Some(p), and { tiles.get(t).owner == None, tiles.get(t).hasRoad } },
  }

  // P5-05 の写し。選択フェーズ中は ② 補給再計算を保留しているので、接続は ① の前の値のまま（ここでは検査しない）。
  val invF7Core_P05_SupplyClosure = not(inChoice) implies PLAYERS.forall(p =>
    connectedTiles.get(p) == closureByWarshall(G.tiles, ADJ, G.tiles.filter(t => p05Pass(p, t)), BOARD.capitals.get(p))
      .filter(t => tiles.get(t).owner == Some(p)))

  val invF7Core_P06_TechState = and {
    PLAYERS.forall(p => techs.get(p).subseteq(TECH_IDS)),
    techFirstUnlockedTurn.keys() == TECH_IDS,
    TECH_IDS.forall(t => (techFirstUnlockedTurn.get(t) != NO_TURN) iff PLAYERS.exists(p => techs.get(p).contains(t))),
    TECH_IDS.forall(t => techFirstUnlockedTurn.get(t) != NO_TURN implies and { 1 <= techFirstUnlockedTurn.get(t), techFirstUnlockedTurn.get(t) <= turn }),
    not(CFG.techEnabled) implies PLAYERS.forall(p => techs.get(p) == Set()),
    PLAYERS.forall(p => techs.get(p).contains("Medieval") implies and {
      prereqCount(techs.get(p)) >= CFG.medievalRequiredTechs,
      status == Finished,
      victoryReason == ScienceVictory,
      winner == winnerOf(p),
      not(techs.get(opponent(p)).contains("Medieval")),
    }),
    (status == Playing and CFG.techEnabled) implies EARLY_TECHS.forall(t =>
      (techFirstUnlockedTurn.get(t) != NO_TURN and turn >= techFirstUnlockedTurn.get(t) + CFG.techSpreadDelayTurns)
        implies techs.get(activePlayer).contains(t)),
    (TRACK_SNAPSHOT and la.kind == UnlockTechAction) implies and {
      techs.get(la.player).contains(la.tech),
      la.capitalDefenseGranted implies and { la.tech == "Combat", tiles.get(BOARD.capitals.get(la.player)).defenseFacility },
    },
    afterEnd implies and {
      la.spread.subseteq(EARLY_TECHS),
      status == Playing implies la.spread.subseteq(techs.get(activePlayer)),
      la.capitalDefenseGranted implies and { la.spread.contains("Combat"), tiles.get(BOARD.capitals.get(activePlayer)).defenseFacility },
    },
  }

  val invF7Core_P07_FacilitiesAndRanged = and {
    tiles.keys().forall(t => facilityCount(tiles.get(t)) > 0 implies and { LANDS.contains(t), tiles.get(t).owner != None }),
    CFG.defenseRequiresCombatTech implies LANDS.forall(t => tiles.get(t).defenseFacility implies
      PLAYERS.exists(p => and { tiles.get(t).owner == Some(p), techs.get(p).contains("Combat") })),
    PLAYERS.forall(p => (techs.get(p).contains("Combat") and tiles.get(BOARD.capitals.get(p)).owner == Some(p))
      implies tiles.get(BOARD.capitals.get(p)).defenseFacility),
    (TRACK_SNAPSHOT and la.kind == BuildFacilityAction) implies {
      val u = units.get(la.unit)
      and {
        la.facility != NoFacility,
        u.owner == la.player,
        isAlive(u),
        u.pos == la.toTile,
        not(u.hasMovedThisTurn),
        u.pos == u.stationedAtTurnStart,
        u.visitedThisTurn == Set(u.pos),
        u.mp == 0,
        u.actedThisTurn,
        hasFacility(tiles.get(la.toTile), la.facility),
        tiles.get(la.toTile).owner == Some(la.player),
        (la.facility == DefenseFacility and CFG.defenseRequiresCombatTech) implies techs.get(la.player).contains("Combat"),
      }
    },
    (TRACK_SNAPSHOT and la.kind == RangedAttackAction) implies {
      val a = la.preAttacker
      val u = units.get(la.unit)
      and {
        a.owner == la.player,
        isAlive(a),
        not(a.actedThisTurn),
        not(a.hasMovedThisTurn),
        a.mp == MOVE_LIMIT,
        CFG.rangedRequiresCombatTech implies techs.get(la.player).contains("Combat"),
        atRange2(ADJ, a.pos, la.toTile),
        la.fromTile == a.pos,
        not(la.crit),
        isAlive(u) implies and { u.pos == a.pos, u.mp == 0, u.actedThisTurn, not(u.hasMovedThisTurn), u.visitedThisTurn == a.visitedThisTurn },
        la.killed implies not(isOccupied(units, la.toTile)),
      }
    },
  }

  val invF7Core_P08_HpAndCombat = and {
    UNIT_IDS.forall(id => and { 0 <= units.get(id).hp, units.get(id).hp <= INITIAL_HP }),
    (TRACK_SNAPSHOT and la.kind == MeleeAttackAction) implies {
      val a = la.preAttacker
      val raw = ATK + (if (a.pos == a.stationedAtTurnStart and G.feature.get(a.pos) == Hill) CFG.hillBonus else 0)
        + (if (la.crit) CFG.critBonus else 0) - (if (G.feature.get(la.toTile) == Forest) CFG.forestReduce else 0)
        - (if (la.preTargetDefense) CFG.defenseReduce else 0)
      val want = if (raw < 1) 1 else raw
      and {
        ALLOW_CRIT or not(la.crit),
        la.dealt == want,
        la.killed iff la.preDefenderHp <= want,
        la.taken == (if (la.killed) 0 else ATK),
        la.killed implies units.get(la.unit).pos == la.toTile,
        not(la.killed) implies UNIT_IDS.exists(d => and {
          units.get(d).owner != la.player, isAt(units.get(d), la.toTile), units.get(d).hp == la.preDefenderHp - want,
        }),
        (not(la.killed) and a.hp > ATK) implies units.get(la.unit).hp == a.hp - ATK,
        (not(la.killed) and a.hp <= ATK) implies isRemoved(units.get(la.unit)),
      }
    },
    (TRACK_SNAPSHOT and la.kind == RangedAttackAction) implies {
      val a = la.preAttacker
      val raw = CFG.rangedAttackPower + (if (a.pos == a.stationedAtTurnStart and G.feature.get(a.pos) == Hill) CFG.hillBonus else 0)
        - (if (G.feature.get(la.toTile) == Forest) CFG.forestReduce else 0) - (if (la.preTargetDefense) CFG.defenseReduce else 0)
      val want = if (raw < 1) 1 else raw
      val counterOn = not(la.killed) and la.preTargetDefense
      val craw = CFG.rangedCounterPower - (if (G.feature.get(a.pos) == Forest) CFG.forestReduce else 0)
        - (if (tiles.get(a.pos).defenseFacility) CFG.defenseReduce else 0)
      val c = if (craw < 1) 1 else craw
      and {
        not(la.crit),
        la.dealt == want,
        la.killed iff la.preDefenderHp <= want,
        la.taken == (if (counterOn) c else 0),
        not(la.killed) implies UNIT_IDS.exists(d => and {
          units.get(d).owner != la.player, isAt(units.get(d), la.toTile), units.get(d).hp == la.preDefenderHp - want,
        }),
        not(counterOn) implies units.get(la.unit).hp == a.hp,
        (counterOn and a.hp > c) implies and { units.get(la.unit).hp == a.hp - c, units.get(la.unit).pos == a.pos },
        (counterOn and a.hp <= c) implies isRemoved(units.get(la.unit)),
      }
    },
    afterEnd implies la.healed.forall(id => and {
      units.get(id).owner == la.player, isAlive(units.get(id)), connectedTiles.get(la.player).contains(units.get(id).pos),
    }),
  }

  def vpNow: PlayerId -> VpRecord =
    PLAYERS.mapBy(r => vpRecordOf(CFG, LANDS, tiles, connectedTiles, treasury, science, exploredRuinsCount, defeatedEnemyCount, techs, r))

  // P5-09 の写し。選択フェーズ中（③ を保留）は、首都が落ちていても進行中でよい。
  val invF7Core_P09_VictoryAndVp = {
    val capW = capitalOutcome(BOARD, tiles)
    val ecoA = meetsEconomic("A")
    val ecoB = meetsEconomic("B")
    val ecoW = if (ecoA and ecoB) Draw else if (ecoA) WinnerA else if (ecoB) WinnerB else NoWinner
    val sciW = if (techs.get("A").contains("Medieval")) WinnerA else if (techs.get("B").contains("Medieval")) WinnerB else NoWinner
    and {
      PLAYERS.forall(p => defeatedEnemyCount.get(p) ==
        UNIT_IDS.filter(id => playerOf(id) != p and units.get(id).deployed and not(isAlive(units.get(id)))).size()),
      (status == Playing) iff (vpBreakdown == NoVp),
      status == Finished implies vpBreakdown == VpOf(vpNow),
      (winner == Draw) iff (victoryReason == DrawResult),
      (status == Playing and not(inChoice)) implies capW == NoWinner,
      status == Playing implies sciW == NoWinner,
      (afterEnd and status == Playing) implies ecoW == NoWinner,
      (victoryReason == ScienceVictory) iff (sciW != NoWinner),
      status == Finished implies and {
        capW != NoWinner implies winner == capW,
        victoryReason == CapitalFall implies capW == winner,
        victoryReason == EconomicVictory implies and { capW == NoWinner, ecoW == winner },
        victoryReason == ScienceVictory implies and { capW == NoWinner, sciW == winner },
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

  val invF7Core_P10_TerrainAndNavigation = and {
    MOUNTAINS.forall(t => and {
      tiles.get(t).owner == None, tiles.get(t).traffic == 0, not(tiles.get(t).hasRoad), not(tiles.get(t).harvestedThisTurn),
      facilityCount(tiles.get(t)) == 0, not(tiles.get(t).ruinsExplored), UNIT_IDS.forall(id => not(isAt(units.get(id), t))),
    }),
    SEAS.forall(t => and {
      tiles.get(t).owner == None, not(tiles.get(t).harvestedThisTurn), facilityCount(tiles.get(t)) == 0, not(tiles.get(t).ruinsExplored),
      UNIT_IDS.forall(id => isAt(units.get(id), t) implies (CFG.seaPassable or techs.get(units.get(id).owner).contains("Navigation"))),
    }),
    G.tiles.forall(t => tiles.get(t).ruinsExplored implies and { G.feature.get(t) == Ruins, tiles.get(t).owner != None }),
    exploredRuinsCount.get("A") + exploredRuinsCount.get("B") == G.tiles.filter(t => tiles.get(t).ruinsExplored).size(),
    PLAYERS.forall(p => and { exploredRuinsCount.get(p) >= 0, science.get(p) >= 0, treasury.get(p) >= 0 }),
    afterEnd implies la.ruinsExplored.forall(t => and { G.feature.get(t) == Ruins, la.captured.contains(t), tiles.get(t).ruinsExplored }),
  }

  val invF7Core_P11_FinishedFrozen = and {
    if (status == Finished) and { frozen == Set(currentSnapshot), phase == GameOver, remainingSlots == 0 }
    else and { frozen == Set(), phase == PlayerTurn },
    1 <= turn,
    turn <= MAX_TURNS,
    (status == Playing) iff (winner == NoWinner),
    (status == Playing) iff (victoryReason == NoReason),
  }

  val invF7Core_Rules = and {
    invF7Core_P01_NoStacking, invF7Core_P02_SlotsAndMp, invF7Core_P03_UnitsAndOwnership, invF7Core_P04_RoadConsistency,
    invF7Core_P05_SupplyClosure, invF7Core_P06_TechState, invF7Core_P07_FacilitiesAndRanged, invF7Core_P08_HpAndCombat,
    invF7Core_P09_VictoryAndVp, invF7Core_P10_TerrainAndNavigation, invF7Core_P11_FinishedFrozen,
  }

  // ===== 霧の不変条件（F6 の P6-01・P6-02・P6-04〜P6-06・P6-08 の写し） =====

  def visNow(p: PlayerId): Set[TileId] = visibleTilesOf(G, LANDS, tiles, units, status, p, FOG_ENABLED)
  def sightNow(p: PlayerId): Set[TileId] = unitSightOf(G, visNow(p))
  def obsVis(p: PlayerId, t: TileId): Visibility = observation.get(p).tiles.get(t).visibility
  val publicNow: bool = not(FOG_ENABLED) or status == Finished

  val invF7Fog_P01_Visibility = PLAYERS.forall(p => and {
    observation.get(p).tiles.keys() == G.tiles,
    explored.get(p).subseteq(G.tiles),
    CAPITALS.subseteq(explored.get(p)),
    visNow(p).subseteq(explored.get(p)),
    G.tiles.forall(t => obsVis(p, t) == (if (visNow(p).contains(t)) Visible else if (explored.get(p).contains(t)) Explored else Unexplored)),
    status == Finished implies explored.get(p) == G.tiles,
  })

  val invF7Fog_P02_Snapshots = PLAYERS.forall(p => and {
    snapshots.get(p).keys() == explored.get(p),
    visNow(p).forall(t => snapshots.get(p).get(t) == tiles.get(t)),
    G.tiles.forall(t => observation.get(p).tiles.get(t).tile ==
      (if (visNow(p).contains(t)) tiles.get(t) else if (explored.get(p).contains(t)) snapshots.get(p).get(t) else HIDDEN_TILE)),
  })

  val invF7Fog_P04_PassNoReveal = PLAYERS.forall(p => {
    val mine = UNIT_IDS.filter(id => and { units.get(id).owner == p, isAlive(units.get(id)) })
    val moved = mine.filter(id => units.get(id).hasMovedThisTurn)
    val around = neighborhoodOf(G, LANDS.filter(t => tiles.get(t).owner == Some(p))
      .union(mine.filter(id => not(units.get(id).hasMovedThisTurn)).map(id => units.get(id).pos)))
    val sources = around.union(moved.map(id => units.get(id).visitedThisTurn).flatten())
    and {
      sources.forall(t => obsVis(p, t) == Visible),
      (FOG_ENABLED and status == Playing) implies moved.forall(id =>
        neighbors(G, units.get(id).pos).forall(n => not(sources.contains(n)) implies obsVis(p, n) != Visible)),
    }
  })

  val invF7Fog_P05_UnitSight = PLAYERS.forall(p => and {
    observation.get(p).units.keys() == UNIT_IDS,
    UNIT_IDS.forall(id => {
      val u = units.get(id)
      observation.get(p).units.get(id) ==
        (if (and { isAlive(u), u.owner == p or sightNow(p).contains(u.pos) }) { seen: true, pos: u.pos, hp: u.hp } else HIDDEN_UNIT)
    }),
    UNIT_IDS.forall(a => UNIT_IDS.forall(d => and {
      units.get(a).owner == p, isAlive(units.get(a)), not(units.get(a).hasMovedThisTurn),
      units.get(d).owner != p, isAlive(units.get(d)), atRange2(ADJ, units.get(a).pos, units.get(d).pos),
    } implies observation.get(p).units.get(d).seen)),
  })

  val invF7Fog_P06_Secrecy = PLAYERS.forall(p => and {
    observation.get(p).economy.keys() == PLAYERS,
    PLAYERS.forall(q => observation.get(p).economy.get(q) ==
      (if (q == p or publicNow) economyOf(treasury, science, connectedTiles, exploredRuinsCount, q) else HIDDEN_ECONOMY)),
    observation.get(p).vp == (if (publicNow) vpBreakdown else NoVp),
  })

  val invF7Fog_P08_FinishedReveal = status == Finished implies PLAYERS.forall(p => and {
    explored.get(p) == G.tiles,
    G.tiles.forall(t => observation.get(p).tiles.get(t) == { visibility: Visible, tile: tiles.get(t) }),
    PLAYERS.forall(q => observation.get(p).economy.get(q).shown),
    observation.get(p).vp == vpBreakdown,
    UNIT_IDS.forall(id => isAlive(units.get(id)) implies observation.get(p).units.get(id).seen),
    observation.get(p).phase == F7GameOver,
  })

  // ===== 選択フェーズの不変条件 P7-01〜P7-03 =====

  val pendingTileSet: Set[TileId] = pendingRuinsChoices.indices().map(i => pendingRuinsChoices[i].tileId)

  // P7-01（フェーズ排他・行動枠0）: F7RuinsRewardChoice ⇔ キューが空でない、Finished ⇔ F7GameOver。選択フェーズは選択ありの進行中だけで、
  // 直近のステップは ① の領有確定か報酬選択（通常の操作は挟まらない）、残り行動枠は選択フェーズに入ったときのまま、
  // 選択の行動枠は0（残り行動枠は選択の間も変わらない）。
  val invF7_P01_PhaseExclusive = and {
    inChoice iff (pendingRuinsChoices.length() > 0),
    (status == Finished) iff (f7Phase == F7GameOver),
    inChoice implies and {
      status == Playing,
      RUINS_CHOICE_ENABLED,
      choiceLog.step == F7CaptureStep or choiceLog.step == F7ChooseStep,
      remainingSlots == choiceLog.entrySlots,
    },
    not(inChoice) implies choiceLog.entrySlots == NO_SLOTS,
  }

  // P7-02（キューの整合・二重報酬禁止）: キューの遺跡マスは重複せず、どれも未探索の遺跡で手番の勢力が領有し、その勢力の生存部隊が立っている。
  // 部隊は ID の標準順で、候補は今回の候補（CANDIDATES）。選択なしならキューは常に空。
  val invF7_P02_RuinsQueue = and {
    pendingTileSet.size() == pendingRuinsChoices.length(),
    pendingRuinsChoices.indices().forall(i => {
      val e = pendingRuinsChoices[i]
      val u = units.get(e.unitId)
      and {
        G.feature.get(e.tileId) == Ruins,
        not(tiles.get(e.tileId).ruinsExplored),
        tiles.get(e.tileId).owner == Some(activePlayer),
        u.owner == activePlayer,
        isAt(u, e.tileId),
        e.candidates == CANDIDATES,
        pendingRuinsChoices.indices().forall(j => i < j implies unitRank(e.unitId) < unitRank(pendingRuinsChoices[j].unitId)),
      }
    }),
    not(RUINS_CHOICE_ENABLED) implies pendingRuinsChoices.length() == 0,
  }

  // P7-03（霧秘匿）: 各勢力の観測の選択フェーズの部分は、正しい正規化（phaseViewOf）とちょうど一致する。霧ありの進行中、相手側は
  // F7PlayerTurn・保留なし・OFF_BOARD・候補0。
  val invF7_P03_PhaseSecrecy = PLAYERS.forall(p => and {
    phaseViewOfObservation(observation.get(p)) == phaseViewOf(FOG_ENABLED, status, activePlayer, f7Phase, pendingRuinsChoices, p, false),
    (FOG_ENABLED and status == Playing and p != activePlayer) implies and {
      observation.get(p).phase == F7PlayerTurn,
      not(observation.get(p).hasPendingChoice),
      observation.get(p).pendingTile == OFF_BOARD,
      observation.get(p).candidateCount == 0,
    },
  })

  // P7-04: F6 の全性質（コア規則・視界・スナップショット・通過非周囲公開・1歩外の視認・経済の秘匿・決着時の全公開）。
  val invF7_P04_F6Properties = and {
    invF7Core_Rules, invF7Fog_P01_Visibility, invF7Fog_P02_Snapshots, invF7Fog_P04_PassNoReveal, invF7Fog_P05_UnitSight,
    invF7Fog_P06_Secrecy, invF7Fog_P08_FinishedReveal,
  }

  val allInvariants = and { invF7_P01_PhaseExclusive, invF7_P02_RuinsQueue, invF7_P03_PhaseSecrecy, invF7_P04_F6Properties }

  // ===== 時相性質（要約 lastAction・history・choiceLog を使わず、生の前後の値だけで判定する） =====

  val vars = (
    turn, activePlayer, phase, remainingSlots, maxSlotsThisTurn, status, winner, victoryReason, units, tiles, treasury, science,
    exploredRuinsCount, connectedTiles, defeatedEnemyCount, vpBreakdown, techs, techFirstUnlockedTurn, explored, snapshots, observation,
    f7Phase, pendingRuinsChoices, lastAction, frozen, history, choiceLog,
  )

  val hpMap: UnitId -> int = UNIT_IDS.mapBy(id => units.get(id).hp)
  val posMap: UnitId -> TileId = UNIT_IDS.mapBy(id => if (isAlive(units.get(id))) units.get(id).pos else OFF_BOARD)
  val deployedMap: UnitId -> bool = UNIT_IDS.mapBy(id => units.get(id).deployed)
  val freshMap: UnitId -> bool = UNIT_IDS.mapBy(id => units.get(id).newlyRecruited)
  val ownerMap: TileId -> Owner = tiles.keys().mapBy(t => tiles.get(t).owner)
  val trafficMap: TileId -> int = tiles.keys().mapBy(t => tiles.get(t).traffic)
  val harvestMap: TileId -> bool = tiles.keys().mapBy(t => tiles.get(t).harvestedThisTurn)
  val ruinsMap: TileId -> bool = tiles.keys().mapBy(t => tiles.get(t).ruinsExplored)
  val ecoMap: TileId -> bool = tiles.keys().mapBy(t => tiles.get(t).economicFacility)
  val sciMap: TileId -> bool = tiles.keys().mapBy(t => tiles.get(t).scienceFacility)
  val defMap: TileId -> bool = tiles.keys().mapBy(t => tiles.get(t).defenseFacility)
  val facMap: TileId -> int = tiles.keys().mapBy(t => facilityCount(tiles.get(t)))

  // ===== 霧と観測の時相性質（F6 の fogTransitionOk に、観測の選択フェーズの部分を加えたもの） =====

  val movedMap: UnitId -> bool = UNIT_IDS.mapBy(id => units.get(id).hasMovedThisTurn)
  val visitedMap: UnitId -> Set[TileId] = UNIT_IDS.mapBy(id => units.get(id).visitedThisTurn)
  val obsVisMap: PlayerId -> (TileId -> Visibility) = PLAYERS.mapBy(p => G.tiles.mapBy(t => observation.get(p).tiles.get(t).visibility))
  val obsSeenMap: PlayerId -> (UnitId -> bool) = PLAYERS.mapBy(p => UNIT_IDS.mapBy(id => observation.get(p).units.get(id).seen))
  val obsPosMap: PlayerId -> (UnitId -> TileId) = PLAYERS.mapBy(p => UNIT_IDS.mapBy(id => observation.get(p).units.get(id).pos))
  val obsHpMap: PlayerId -> (UnitId -> int) = PLAYERS.mapBy(p => UNIT_IDS.mapBy(id => observation.get(p).units.get(id).hp))
  val obsShownMap: PlayerId -> (PlayerId -> bool) = PLAYERS.mapBy(p => PLAYERS.mapBy(q => observation.get(p).economy.get(q).shown))
  // 観測の選択フェーズの部分（観測から取り出した値）と、正しい正規化で計算し直した値。
  val obsPhaseViewMap: PlayerId -> F7PhaseView = PLAYERS.mapBy(p => phaseViewOfObservation(observation.get(p)))
  val truePhaseViewMap: PlayerId -> F7PhaseView =
    PLAYERS.mapBy(p => phaseViewOf(FOG_ENABLED, status, activePlayer, f7Phase, pendingRuinsChoices, p, false))

  // F5 の遷移規則・選択フェーズの遷移（transition7Ok）と、霧と観測の検査（fogTransition7Ok）を、生の前後状態だけで判定する。
  temporal propF7Transitions = always(orKeep(and {
    transition7Ok(K, RUINS_CHOICE_ENABLED, CANDIDATES, currentSnapshot, f7Phase, pendingRuinsChoices,
      next(turn), next(activePlayer), next(phase), next(remainingSlots), next(maxSlotsThisTurn), next(status), next(winner),
      next(victoryReason), next(units), next(tiles), next(treasury), next(science), next(exploredRuinsCount), next(connectedTiles),
      next(defeatedEnemyCount), next(vpBreakdown), next(techs), next(techFirstUnlockedTurn), next(hpMap), next(posMap),
      next(deployedMap), next(freshMap), next(ownerMap), next(trafficMap), next(harvestMap), next(ruinsMap), next(ecoMap),
      next(sciMap), next(defMap), next(facMap), next(f7Phase), next(pendingRuinsChoices)),
    fogTransition7Ok(K, FOG_ENABLED, currentSnapshot, explored, snapshots, observation, truePhaseViewMap, next(status), next(tiles),
      next(treasury), next(science), next(exploredRuinsCount), next(connectedTiles), next(posMap), next(hpMap), next(movedMap),
      next(visitedMap), next(ownerMap), next(explored), next(snapshots), next(observation), next(obsVisMap), next(obsSeenMap),
      next(obsPosMap), next(obsHpMap), next(obsShownMap), next(obsPhaseViewMap), next(truePhaseViewMap)),
  }, vars))
}

// MBT・シミュレーション用（TLC の全探索はしない）: 2×6・3ターン・全6部隊・全操作・霧あり・選択あり。
// quint run --mbt のトレース生成（formal:simulate:f7・M5c-T03）と、選択フェーズの規則の run テストの大半はこのインスタンスで行う。
module f7_mbt {
  import f5_types.* from "./f5_tech_ranged"
  import f5_rules.* from "./f5_tech_ranged"
  import f7_types.*
  import f7_rules.*
  import f7_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 3, PLOTTABLE = UNIT_IDS, RECRUITERS = PLAYERS, UNLOCKERS = PLAYERS, UNLOCKABLE = TECH_IDS,
    RESEARCHERS = PLAYERS, TRACK_SNAPSHOT = true, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = true,
    ALLOW_FUMBLE = true, CFG = F7_MODEL_CONFIG, FOG_ENABLED = true, RUINS_CHOICE_ENABLED = true, RUINS_CANDIDATE_COUNT = 1,
  ).*

  // 候補（M5c-02）: プール1種・候補数1で、従来の遺跡報酬と同じ値。
  run candidatesTest = init.expect(and {
    CANDIDATES == List({ id: "classic_ruins_cache", treasury: 4, science: 4, heal: 0 }),
    drawRuinsCandidates(ruinsRewardPoolOf(F7_MODEL_CONFIG), 3) == ruinsRewardPoolOf(F7_MODEL_CONFIG),
    f7Phase == F7PlayerTurn, pendingRuinsChoices == List(), allInvariants,
  })

  // 単一遺跡: A1 が 1→7→8 で手番終了 → 選択フェーズ（8 は未探索・報酬なし・手番は A のまま）。相手 B の観測は F7PlayerTurn に正規化。
  // 選択で 8 を探索済みにして +4/+4、②〜⑧ を完遂して B の手番になる。
  run singleChoiceTest =
    init.then(stepMoveWith("A1", 7)).then(stepMoveWith("A1", 8)).then(EndPlayerTurn)
      .expect(and {
        f7Phase == F7RuinsRewardChoice, pendingRuinsChoices == List({ unitId: "A1", tileId: 8, candidates: CANDIDATES }),
        activePlayer == "A", not(tiles.get(8).ruinsExplored), tiles.get(8).owner == Some("A"), exploredRuinsCount.get("A") == 0,
        observation.get("A").phase == F7RuinsRewardChoice, observation.get("A").pendingTile == 8,
        observation.get("B").phase == F7PlayerTurn, not(observation.get("B").hasPendingChoice), allInvariants,
      })
      .then(chooseWith(0))
      .expect(and {
        f7Phase == F7PlayerTurn, pendingRuinsChoices == List(), activePlayer == "B", tiles.get(8).ruinsExplored,
        exploredRuinsCount.get("A") == 1, allInvariants,
      })

  // 選択フェーズ中は ChooseRuinsReward 以外を拒否する（移動・追加研究・手番終了・範囲外の候補）。A1 は 7→8 で移動力1を残している。
  run otherActionsRejectedTest =
    init.then(stepMoveWith("A1", 7)).then(EndPlayerTurn).then(EndPlayerTurn).then(stepMoveWith("A1", 8)).then(EndPlayerTurn)
      .expect(and { f7Phase == F7RuinsRewardChoice, units.get("A1").mp == 1, allInvariants })
      .then(any { stepMoveWith("A1", 3), researchWith(false), EndPlayerTurn, chooseWith(1) }.fail())
  run onlyChooseAcceptedTest =
    init.then(stepMoveWith("A1", 7)).then(EndPlayerTurn).then(EndPlayerTurn).then(stepMoveWith("A1", 8)).then(EndPlayerTurn)
      .then(chooseWith(0)).expect(and { activePlayer == "B", allInvariants })

  // 残り行動枠0（A1 の移動・A0 の移動・追加研究）でも選択でき、行動枠は消費しない。
  run zeroSlotChoiceTest =
    init.then(stepMoveWith("A1", 7)).then(stepMoveWith("A1", 8)).then(stepMoveWith("A0", 1)).then(researchWith(false))
      .expect(remainingSlots == 0)
      .then(EndPlayerTurn).expect(and { f7Phase == F7RuinsRewardChoice, remainingSlots == 0, allInvariants })
      .then(chooseWith(0)).expect(and { f7Phase == F7PlayerTurn, activePlayer == "B", allInvariants })

  // 同一手番の2遺跡: A1@3・A0@8 → キューは部隊 ID の標準順（A0@8 → A1@3）。1件目の選択の後も手番は A・行動枠不変で、2件目で完遂する。
  run multiRuinsQueueTest =
    init.then(stepMoveWith("A1", 7)).then(stepMoveWith("A0", 1)).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(stepMoveWith("A1", 8)).then(stepMoveWith("A1", 3)).then(stepMoveWith("A0", 7)).then(stepMoveWith("A0", 8)).then(EndPlayerTurn)
      .expect(and {
        tilesOfQueue(pendingRuinsChoices) == List(8, 3), unitsOfQueue(pendingRuinsChoices) == List("A0", "A1"), allInvariants,
      })
      .then(chooseWith(0))
      .expect(and { tilesOfQueue(pendingRuinsChoices) == List(3), activePlayer == "A", tiles.get(8).ruinsExplored, allInvariants })
      .then(chooseWith(0))
      // 2件目の選択で ②〜⑧ を完遂する。この経路では ⑥ で A の経済勝利（接続5マス・資金29）になり、F7GameOver・全公開になる。
      .expect(and {
        f7Phase == F7GameOver, status == Finished, victoryReason == EconomicVictory, exploredRuinsCount.get("A") == 2,
        observation.get("B").economy.get("A").shown, allInvariants,
      })

  // 3T の正式 VP 決着（何もしない）でも F7GameOver・全公開。
  run turnLimitTest =
    init.then(6.reps(_ => EndPlayerTurn)).expect(and { status == Finished, f7Phase == F7GameOver, allInvariants })
}

// ===== TLC 全探索のインスタンス（目的別に分けて、それぞれ数十秒〜数分で全到達状態を網羅する。ADR-M4a-01 と同じ方針） =====

// 2ターン・A1/B1・移動と近接だけ。単一遺跡の選択フェーズ（A の 8・B の 3）と、相手側の phase・保留の秘匿を網羅する。
module f7_choice_move {
  import f5_types.* from "./f5_tech_ranged"
  import f5_rules.* from "./f5_tech_ranged"
  import f7_types.*
  import f7_rules.*
  import f7_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 2, PLOTTABLE = Set("A1", "B1"), RECRUITERS = Set(), UNLOCKERS = Set(), UNLOCKABLE = Set(),
    RESEARCHERS = Set(), TRACK_SNAPSHOT = true, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = false,
    ALLOW_FUMBLE = false, CFG = F7_MODEL_CONFIG, FOG_ENABLED = true, RUINS_CHOICE_ENABLED = true, RUINS_CANDIDATE_COUNT = 1,
  ).*

  run bChoiceHiddenTest =
    init.then(EndPlayerTurn).then(stepMoveWith("B1", 4)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn)
      .expect(and {
        f7Phase == F7RuinsRewardChoice, activePlayer == "B", observation.get("A").phase == F7PlayerTurn,
        observation.get("B").pendingTile == 3, allInvariants,
      })

  // 負例 stepF7LeaksPhaseToOpponent: 霧ありの進行中に相手側の観測へ真の phase・保留を載せる → invF7_P03・propF7Transitions。
  run leaksPhaseIsRejectedTest =
    init.then(stepMoveWith("A1", 7)).then(stepMoveWith("A1", 8)).expect(invF7_P03_PhaseSecrecy)
      .then(endB(LeaksPhaseToOpponent))
      .expect(and { observation.get("B").phase == F7RuinsRewardChoice, observation.get("B").pendingTile == 8, not(invF7_P03_PhaseSecrecy) })

  // 負例 stepF7AllowsOtherActionInChoice: 選択フェーズ中も通常の操作を通す → invF7_P01（と P7-02）・propF7Transitions。
  run otherActionIsRejectedTest =
    init.then(stepMoveWith("A1", 7)).then(EndPlayerTurn).then(EndPlayerTurn).then(stepMoveWith("A1", 8)).then(EndPlayerTurn)
      .expect(and { f7Phase == F7RuinsRewardChoice, invF7_P01_PhaseExclusive })
      .then(stepMoveB(AllowsOtherActionInChoice, "A1", 3))
      .expect(and { f7Phase == F7RuinsRewardChoice, not(invF7_P01_PhaseExclusive), not(invF7_P02_RuinsQueue) })

  // 負例 stepF7DoubleRuinsReward: 同じ遺跡をキューに2回積む → invF7_P02・propF7Transitions。
  run doubleRewardIsRejectedTest =
    init.then(stepMoveWith("A1", 7)).then(stepMoveWith("A1", 8)).then(endB(DoubleRuinsReward))
      .expect(and { pendingRuinsChoices.length() == 2, not(invF7_P02_RuinsQueue) })
}

// 2ターン・A0/A1・A の追加研究。同一手番の2遺跡キュー（A0@8・A1@3 の標準順）と、残り行動枠0での選択を網羅する。
module f7_choice_multi {
  import f5_types.* from "./f5_tech_ranged"
  import f5_rules.* from "./f5_tech_ranged"
  import f7_types.*
  import f7_rules.*
  import f7_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 2, PLOTTABLE = Set("A0", "A1"), RECRUITERS = Set(), UNLOCKERS = Set(), UNLOCKABLE = Set(),
    RESEARCHERS = Set("A"), TRACK_SNAPSHOT = true, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = false,
    ALLOW_FUMBLE = false, CFG = F7_MODEL_CONFIG, FOG_ENABLED = true, RUINS_CHOICE_ENABLED = true, RUINS_CANDIDATE_COUNT = 1,
  ).*

  run multiSlotsKeptTest =
    init.then(stepMoveWith("A1", 7)).then(stepMoveWith("A0", 1)).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(stepMoveWith("A1", 8)).then(stepMoveWith("A1", 3)).then(stepMoveWith("A0", 7)).then(stepMoveWith("A0", 8))
      .then(researchWith(false)).then(EndPlayerTurn)
      .expect(and { remainingSlots == 1, pendingRuinsChoices.length() == 2, allInvariants })
      .then(chooseWith(0)).expect(and { remainingSlots == 1, f7Phase == F7RuinsRewardChoice, allInvariants })
      .then(chooseWith(0)).expect(and { f7Phase != F7RuinsRewardChoice, pendingRuinsChoices == List(), allInvariants })

  // 負例 stepF7ConsumesSlotOnChoice: 選択に行動枠1を要求して消費する → 2遺跡キューの1件目の選択で invF7_P01（行動枠が選択フェーズに入ったときと違う）・
  // propF7Transitions。残り行動枠0で選択フェーズに入ると選べない（選択フェーズで止まる）。
  run consumesSlotIsRejectedTest =
    init.then(stepMoveWith("A1", 7)).then(stepMoveWith("A0", 1)).then(EndPlayerTurn).then(EndPlayerTurn)
      .then(stepMoveWith("A1", 8)).then(stepMoveWith("A1", 3)).then(stepMoveWith("A0", 7)).then(stepMoveWith("A0", 8)).then(EndPlayerTurn)
      .expect(and { remainingSlots >= 1, invF7_P01_PhaseExclusive })
      .then(chooseB(ConsumesSlotOnChoice, 0))
      .expect(and { f7Phase == F7RuinsRewardChoice, not(invF7_P01_PhaseExclusive) })
  run consumesSlotStuckTest =
    init.then(stepMoveWith("A1", 7)).then(stepMoveWith("A1", 8)).then(stepMoveWith("A0", 1)).then(researchWith(false)).then(EndPlayerTurn)
      .expect(and { f7Phase == F7RuinsRewardChoice, remainingSlots == 0 })
      .then(chooseB(ConsumesSlotOnChoice, 0).fail())
}

// 2ターン・BOARD_F7_FALL・B0/B1。B1 が A 首都 0 に、B0 が遺跡 3 に同じ手番で立つと、選択フェーズの間は首都陥落を保留し（進行中）、
// 報酬選択の後に ③ で CapitalFall・F7GameOver・全公開になる順序を網羅する。
module f7_capital_fall {
  import f5_types.* from "./f5_tech_ranged"
  import f5_rules.* from "./f5_tech_ranged"
  import f7_types.*
  import f7_rules.*
  import f7_machine(
    BOARD = BOARD_F7_FALL, MAX_TURNS = 2, PLOTTABLE = Set("B0", "B1"), RECRUITERS = Set(), UNLOCKERS = Set(), UNLOCKABLE = Set(),
    RESEARCHERS = Set(), TRACK_SNAPSHOT = true, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = false,
    ALLOW_FUMBLE = false, CFG = F7_MODEL_CONFIG, FOG_ENABLED = true, RUINS_CHOICE_ENABLED = true, RUINS_CANDIDATE_COUNT = 1,
  ).*

  run capitalFallAfterChoiceTest =
    init.then(EndPlayerTurn).then(stepMoveWith("B1", 1)).then(stepMoveWith("B1", 0)).then(stepMoveWith("B0", 3)).then(EndPlayerTurn)
      .expect(and {
        f7Phase == F7RuinsRewardChoice, status == Playing, tiles.get(0).owner == Some("B"), capitalOutcome(BOARD, tiles) == WinnerB,
        observation.get("A").phase == F7PlayerTurn, allInvariants,
      })
      .then(chooseWith(0))
      .expect(and {
        status == Finished, victoryReason == CapitalFall, winner == WinnerB, f7Phase == F7GameOver, tiles.get(3).ruinsExplored,
        observation.get("A").phase == F7GameOver, observation.get("A").economy.get("B").shown, allInvariants,
      })
}

// 3ターン・A1/B1・移動と近接だけ。探索済みの遺跡を相手に奪われ、取り返しても再提示・再報酬しない（1遺跡1回）ことを網羅する。
module f7_ruins_recapture {
  import f5_types.* from "./f5_tech_ranged"
  import f5_rules.* from "./f5_tech_ranged"
  import f7_types.*
  import f7_rules.*
  import f7_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 3, PLOTTABLE = Set("A1", "B1"), RECRUITERS = Set(), UNLOCKERS = Set(), UNLOCKABLE = Set(),
    RESEARCHERS = Set(), TRACK_SNAPSHOT = false, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = false,
    ALLOW_FUMBLE = false, CFG = F7_MODEL_CONFIG, FOG_ENABLED = true, RUINS_CHOICE_ENABLED = true, RUINS_CANDIDATE_COUNT = 1,
  ).*

  run recaptureNoRewardTest =
    init.then(stepMoveWith("A1", 7)).then(stepMoveWith("A1", 8)).then(EndPlayerTurn).then(chooseWith(0))
      .then(stepMoveWith("B1", 4)).then(stepMoveWith("B1", 3)).then(EndPlayerTurn).then(chooseWith(0))
      .then(stepMoveWith("A1", 7)).then(EndPlayerTurn)
      .then(stepMoveWith("B1", 8)).then(EndPlayerTurn)
      .expect(and { tiles.get(8).owner == Some("B"), f7Phase == F7PlayerTurn, exploredRuinsCount == Map("A" -> 1, "B" -> 1), allInvariants })
}

// 2ターン・A1/B1・RUINS_CHOICE_ENABLED = false（M5A_RULE_CONFIG 相当の後方互換）。即時報酬・即交代で、選択フェーズに入らない。
module f7_no_choice {
  import f5_types.* from "./f5_tech_ranged"
  import f5_rules.* from "./f5_tech_ranged"
  import f7_types.*
  import f7_rules.*
  import f7_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 2, PLOTTABLE = Set("A1", "B1"), RECRUITERS = Set(), UNLOCKERS = Set(), UNLOCKABLE = Set(),
    RESEARCHERS = Set(), TRACK_SNAPSHOT = true, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = false,
    ALLOW_FUMBLE = false, CFG = F7_MODEL_CONFIG, FOG_ENABLED = true, RUINS_CHOICE_ENABLED = false, RUINS_CANDIDATE_COUNT = 1,
  ).*

  run immediateRewardTest =
    init.then(stepMoveWith("A1", 7)).then(stepMoveWith("A1", 8)).then(EndPlayerTurn)
      .expect(and {
        f7Phase == F7PlayerTurn, pendingRuinsChoices == List(), activePlayer == "B", tiles.get(8).ruinsExplored,
        exploredRuinsCount.get("A") == 1, lastAction.ruinsExplored == Set(8), allInvariants,
      })
      .then(chooseWith(0).fail())
}

// 2ターン・A1/B1・霧なし（FOG_ENABLED = false）。相手側にも phase と候補を公開する境界を網羅する。
module f7_no_fog {
  import f5_types.* from "./f5_tech_ranged"
  import f5_rules.* from "./f5_tech_ranged"
  import f7_types.*
  import f7_rules.*
  import f7_machine(
    BOARD = BOARD_2X6_F5, MAX_TURNS = 2, PLOTTABLE = Set("A1", "B1"), RECRUITERS = Set(), UNLOCKERS = Set(), UNLOCKABLE = Set(),
    RESEARCHERS = Set(), TRACK_SNAPSHOT = true, TRACK_HISTORY = false, TRAFFIC_CAP = NO_TRAFFIC_CAP, ALLOW_CRIT = false,
    ALLOW_FUMBLE = false, CFG = F7_MODEL_CONFIG, FOG_ENABLED = false, RUINS_CHOICE_ENABLED = true, RUINS_CANDIDATE_COUNT = 1,
  ).*

  run publicPhaseTest =
    init.then(stepMoveWith("A1", 7)).then(stepMoveWith("A1", 8)).then(EndPlayerTurn)
      .expect(and { observation.get("B").phase == F7RuinsRewardChoice, observation.get("B").pendingTile == 8, allInvariants })
}
