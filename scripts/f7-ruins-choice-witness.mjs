// M5c F7（遺跡の選択式報酬フレームワーク・行動枠0・霧秘匿、BOARD_2X6_F5 と BOARD_F7_FALL）の Witness 反例 ITF を、Quint の式を使わずに確かめる。
//
// 生 ITF を scripts/itf-strict.mjs で厳格にデコードし（重複キー・異型キー・未知タグ・余分な項目を拒否）、各状態の
// 観測18項目（F5 と同じ）・霧の1次変数3つ（explored・snapshots・observation）・選択フェーズの1次変数2つ（f7Phase・pendingRuinsChoices）を欠けなく読む。
//   1. コア: 選択フェーズを通らない遷移は、F5 の独立チェッカー（scripts/f5-tech-ranged-witness.mjs の classifyF5Transitions、全操作の f5_mbt）で
//      分類し、インスタンスで許される操作だけであることを確かめる。選択ありのインスタンスで、手番終了が未探索の遺跡を即時に探索済みにしたら拒否する。
//   2. 選択フェーズ（M5c-01）: ① 領有確定だけのステップ（領有・先着の収穫・防衛施設の占領破壊・先着収入。遺跡は未探索のまま・行動枠と手番は不変）と、
//      キュー（部隊 ID の標準順）をこのファイルの規則で計算し直して比べる。選択フェーズからは ChooseRuinsReward だけ（行動枠0）を受け付け、
//      キューが残る選択は「先頭の遺跡の探索済み化・探索数 +1・候補の効果」と一致すること、最後の選択は ②〜⑧（F5 チェッカーの手番終了の後続）と
//      一致し、さらに ① の前の状態からの F5 の手番終了とも一致する（候補1種＝従来の遺跡報酬なので、選択ありの合成は F6 と同じ結果）ことを求める。
//   3. 霧と観測: 各状態の霧を F6 のチェッカーの同期規則（syncF6Fog）で前の状態の霧とコアから計算し直し、観測の選択フェーズの部分
//      （phase・hasPendingChoice・pendingTile・candidateCount・candidates。霧ありの進行中の相手側は正規化して秘匿、M5c-03）を足して、1ビットでも違えば拒否する。
//   4. Witness: 計算し直した遷移・霧・観測から、W7-01〜W7-05 の事象を確かめる。
// モデルの検査用の補助変数（lastAction・frozen・history・choiceLog）は、あることだけを確かめ、中身は判定に使わない。

import { classifyF5Transitions, f5ConnectedTilesOf, f5Successors, F5_BOARD, F5_CFG, F5_OBSERVED_VARIABLES, initialF5State } from "./f5-tech-ranged-witness.mjs"
import { initialF6Fog, syncF6Fog } from "./f6-hybrid-fog-witness.mjs"
import { exactObject, expectKeys, isPlainObject, itfBool, itfEnum, itfInt, itfMap, itfOwner, itfSet, itfStr, itfTagged, itfUnit, mapValues, parseStrictItfJson, variable } from "./itf-strict.mjs"

/**
 * @typedef {{ id: string, treasury: number, science: number, heal: number }} RuinsOption
 * @typedef {{ unitId: string, tileId: number, candidates: RuinsOption[] }} PendingChoice
 * @typedef {{ phase: string, pending: PendingChoice[] }} Choice
 * @typedef {{ phase: string, hasPendingChoice: boolean, pendingTile: number, candidateCount: number, candidates: RuinsOption[] }} PhaseView
 * @typedef {{ core: any, fog: any, choice: Choice }} F7State
 * @typedef {{ name: string, board: string, maxTurns: number, plottable: string[], recruiters: string[], unlockers: string[], unlockable: string[],
 *   researchers: string[], allowCrit: boolean, allowFumble: boolean, fogEnabled: boolean, choiceEnabled: boolean }} F7Instance
 */

const PLAYERS = ["A", "B"]
const UNIT_IDS = ["A0", "A1", "A2", "B0", "B1", "B2"]
const TECH_IDS = ["Combat", "Domestic", "Medieval", "Navigation"]
const OFF_BOARD = -1
const INITIAL_HP = 4
const MOVE_LIMIT = 2
const CFG = F5_CFG
const BOARD = F5_BOARD
const ALL_TILES = [...BOARD.tileIds]
const VISIBILITIES = ["Unexplored", "Explored", "Visible"]
const UNIT_FIELDS = ["actedThisTurn", "deployed", "hasMovedThisTurn", "hp", "mp", "newlyRecruited", "owner", "pos", "stationedAtTurnStart", "visitedThisTurn"]
const TILE_FIELDS = ["defenseFacility", "economicFacility", "harvestedThisTurn", "hasRoad", "owner", "ruinsExplored", "scienceFacility", "traffic"]
const VP_FIELDS = ["connectedTiles", "defeatedEnemies", "enclaveTiles", "facilities", "ruins", "science", "techs", "total", "treasury"]
const OPTION_FIELDS = ["heal", "id", "science", "treasury"]
const PHASES = ["PlayerTurn", "GameOver"]
const STATUSES = ["Playing", "Finished"]
const WINNERS = ["NoWinner", "WinnerA", "WinnerB", "Draw"]
const REASONS = ["NoReason", "CapitalFall", "EconomicVictory", "VpVictory", "ScienceVictory", "DrawResult"]
const F7_PHASES = ["F7PlayerTurn", "F7RuinsRewardChoice", "F7GameOver"]
const CHOICE = "F7RuinsRewardChoice"
/** コアの遷移の分類に使う F5 のインスタンス（全6部隊・全操作・3ターン）。F7 のインスタンスの制限はこのファイルで確かめる。 */
const CORE_INSTANCE = "f5_mbt"

/** 観測18項目（F5 と同じ）。 */
export const F7_OBSERVED_VARIABLES = Object.freeze([...F5_OBSERVED_VARIABLES])
/** 霧の1次変数。 */
export const F7_FOG_VARIABLES = Object.freeze(["explored", "snapshots", "observation"])
/** 選択フェーズの1次変数。 */
export const F7_CHOICE_VARIABLES = Object.freeze(["f7Phase", "pendingRuinsChoices"])
/** 検査用の補助変数（あることだけを確かめ、読まない）。 */
export const F7_AUXILIARY_VARIABLES = Object.freeze(["lastAction", "frozen", "history", "choiceLog"])
/** 今回の候補（M5c-02: プール1種 classic_ruins_cache・候補数1。従来の遺跡報酬と同じ値）。 */
export const F7_CANDIDATES = Object.freeze([Object.freeze({ id: "classic_ruins_cache", treasury: CFG.ruinsT, science: CFG.ruinsS, heal: 0 })])

// formal/f7_ruins_choice.qnt の BOARD_F7_FALL（BOARD_2X6_F5 と同じグラフで、初期の領有と配置だけを変える）。
const FALL_TERRITORY = /** @type {Record<number, string>} */ ({ 0: "A", 1: "A", 4: "B", 7: "B", 8: "A", 10: "A", 11: "B" })
const FALL_PLACEMENT = /** @type {Record<string, number>} */ ({ A0: 10, A1: 8, B0: 4, B1: 7 })

const MAIN = { maxTurns: 3, recruiters: [], unlockers: [], unlockable: [], allowCrit: false, allowFumble: false, fogEnabled: true }
/** F7 の Witness と MBT のインスタンス（formal/f7_ruins_choice.qnt・formal/witnesses/f7_witnesses.qnt の f7_machine の定数と同じ。単体テストで照合する）。 @type {Readonly<Record<string, F7Instance>>} */
export const F7_INSTANCES = Object.freeze({
  f7_witnesses_main: { name: "f7_witnesses_main", board: "BOARD_2X6_F5", ...MAIN, plottable: ["A0", "A1"], researchers: ["A"], choiceEnabled: true },
  f7_witnesses_fall: { name: "f7_witnesses_fall", board: "BOARD_F7_FALL", ...MAIN, plottable: ["B0", "B1"], researchers: [], choiceEnabled: true },
  f7_witnesses_nochoice: { name: "f7_witnesses_nochoice", board: "BOARD_2X6_F5", ...MAIN, plottable: ["A1", "B1"], researchers: [], choiceEnabled: false },
  // M5c-T03 の MBT 照合（formal/f7_ruins_choice.qnt の f7_mbt）。
  f7_mbt: {
    name: "f7_mbt", board: "BOARD_2X6_F5", maxTurns: 3, plottable: UNIT_IDS, recruiters: PLAYERS, unlockers: PLAYERS, unlockable: TECH_IDS,
    researchers: PLAYERS, allowCrit: true, allowFumble: true, fogEnabled: true, choiceEnabled: true,
  },
})

export const F7_WITNESS_NAMES = Object.freeze(["W7-01", "W7-02", "W7-03", "W7-04", "W7-05"])

/** Witness ごとのインスタンス。 @type {Readonly<Record<string, string>>} */
export const F7_WITNESS_INSTANCE = Object.freeze({
  "W7-01": "f7_witnesses_main", "W7-02": "f7_witnesses_main", "W7-03": "f7_witnesses_main", "W7-04": "f7_witnesses_fall",
  "W7-05": "f7_witnesses_nochoice",
})

/** @param {string} key */
function instanceOf(key) {
  const inst = F7_INSTANCES[key]
  if (!inst) throw new Error(`インスタンス ${key} は定義されていません`)
  return inst
}

// ---- 小道具 ----

/** @param {string} id */
const playerOf = (id) => id.slice(0, 1)
/** @param {string} p */
const opponent = (p) => (p === "A" ? "B" : "A")
/** @param {any} u */
const isAlive = (u) => u.hp > 0
/** @param {string} id */
const unitRank = (id) => UNIT_IDS.indexOf(id)
/** キーを並べた正規化（比較用）。 @param {unknown} x @returns {unknown} */
function canon(x) {
  if (Array.isArray(x)) return x.map(canon)
  if (isPlainObject(x)) return Object.fromEntries(Object.keys(x).sort().map((k) => [k, canon(x[k])]))
  return x
}
/** @param {unknown} a @param {unknown} b */
const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b))
/** @template T @param {T} x @returns {T} */
const clone = (x) => structuredClone(x)
/** 決着の有無に合わせた、選択フェーズ以外の値。 @param {any} core @returns {Choice} */
const idleChoice = (core) => ({ phase: core.status === "Finished" ? "F7GameOver" : "F7PlayerTurn", pending: [] })

// ---- 選択フェーズの規則（M5c-01〜M5c-03） ----

/**
 * 観測の選択フェーズの部分（M5c-03）。霧ありの進行中の相手側（viewer != activePlayer）は F7PlayerTurn・保留なし・OFF_BOARD・0・空に正規化する。
 * @param {any} core @param {Choice} choice @param {string} viewer @param {boolean} fogEnabled @returns {PhaseView}
 */
export function f7PhaseViewOf(core, choice, viewer, fogEnabled) {
  if (fogEnabled && core.status === "Playing" && viewer !== core.activePlayer) {
    return { phase: "F7PlayerTurn", hasPendingChoice: false, pendingTile: OFF_BOARD, candidateCount: 0, candidates: [] }
  }
  const head = choice.pending[0]
  if (head === undefined) return { phase: choice.phase, hasPendingChoice: false, pendingTile: OFF_BOARD, candidateCount: 0, candidates: [] }
  return { phase: choice.phase, hasPendingChoice: true, pendingTile: head.tileId, candidateCount: head.candidates.length, candidates: clone(head.candidates) }
}

/** F6 の霧の同期に、観測の選択フェーズの部分を足す。 @param {any} fog6 @param {any} core @param {Choice} choice @param {boolean} fogEnabled */
function withPhaseViews(fog6, core, choice, fogEnabled) {
  return {
    ...fog6,
    observation: Object.fromEntries(PLAYERS.map((p) => [p, { ...fog6.observation[p], ...f7PhaseViewOf(core, choice, p, fogEnabled) }])),
  }
}

/** @param {any} prevFog @param {any} core @param {Choice} choice @param {boolean} fogEnabled */
const syncF7 = (prevFog, core, choice, fogEnabled) => withPhaseViews(syncF6Fog(prevFog, core, fogEnabled), core, choice, fogEnabled)

/** 盤面に合わせた初期のコア（BOARD_F7_FALL は初期の領有と配置だけを置き換え、補給接続を計算し直す）。 @param {F7Instance} inst */
function initialCore(inst) {
  const core = initialF5State(CORE_INSTANCE)
  if (inst.board === "BOARD_2X6_F5") return core
  for (const t of ALL_TILES) core.tiles[t] = { ...core.tiles[t], owner: FALL_TERRITORY[t] ?? null }
  for (const [id, pos] of Object.entries(FALL_PLACEMENT)) {
    const u = { ...core.units[id], pos, hp: INITIAL_HP, mp: 0, actedThisTurn: false, hasMovedThisTurn: false, visitedThisTurn: [], stationedAtTurnStart: pos, newlyRecruited: false, deployed: true }
    core.units[id] = playerOf(id) === "A" ? { ...u, mp: MOVE_LIMIT, visitedThisTurn: [pos] } : u
  }
  core.connectedTiles = Object.fromEntries(PLAYERS.map((p) => [p, f5ConnectedTilesOf(core, p)]))
  return core
}

/** formal/f7_ruins_choice.qnt の init と同じ状態。 @param {string} instanceKey @returns {F7State} */
export function initialF7State(instanceKey) {
  const inst = instanceOf(instanceKey)
  const core = initialCore(inst)
  const choice = { phase: "F7PlayerTurn", pending: [] }
  return { core, fog: withPhaseViews(initialF6Fog(core, inst.fogEnabled), core, choice, inst.fogEnabled), choice }
}

/**
 * ① 領有確定（手番の勢力の生存部隊がいる陸マスのうち、その勢力の領有でないものを取る）と、初回領有の未探索の遺跡。
 * @param {any} core
 */
function captureOf(core) {
  const p = core.activePlayer
  const q = opponent(p)
  const stationed = BOARD.land.filter((t) => UNIT_IDS.some((id) => core.units[id].owner === p && isAlive(core.units[id]) && core.units[id].pos === t))
  const captured = stationed.filter((t) => core.tiles[t].owner !== p)
  const first = captured.filter((t) => !core.tiles[t].harvestedThisTurn)
  const ruins = captured.filter((t) => BOARD.feature[t] === "Ruins" && !core.tiles[t].ruinsExplored)
  const destroyed = captured.filter((t) => core.tiles[t].defenseFacility && core.tiles[t].owner === q)
  const next = clone(core)
  for (const t of captured) {
    next.tiles[t] = { ...core.tiles[t], owner: p, harvestedThisTurn: core.tiles[t].harvestedThisTurn || first.includes(t), defenseFacility: core.tiles[t].defenseFacility && !destroyed.includes(t) }
  }
  next.treasury[p] += first.reduce((acc, t) => acc + CFG.firstArrivalIncome + (BOARD.feature[t] === "Resource" ? CFG.resFirstT : 0), 0)
  next.science[p] += first.reduce((acc, t) => acc + (BOARD.feature[t] === "Resource" ? CFG.resFirstS : 0), 0)
  /** @type {PendingChoice[]} */
  const pending = UNIT_IDS.filter((id) => core.units[id].owner === p && isAlive(core.units[id]) && ruins.includes(core.units[id].pos))
    .map((id) => ({ unitId: id, tileId: core.units[id].pos, candidates: clone(/** @type {RuinsOption[]} */ ([...F7_CANDIDATES])) }))
  return { ruins, next, pending }
}

/** キューの先頭の遺跡に候補 opt を適用する（探索済み化・探索数 +1・資金・科学・回復）。 @param {any} core @param {PendingChoice} head @param {RuinsOption} opt */
function applyChoice(core, head, opt) {
  const p = core.activePlayer
  const next = clone(core)
  next.tiles[head.tileId] = { ...core.tiles[head.tileId], ruinsExplored: true }
  next.treasury[p] += opt.treasury
  next.science[p] += opt.science
  next.exploredRuinsCount[p] += 1
  const u = core.units[head.unitId]
  if (isAlive(u) && opt.heal > 0) next.units[head.unitId] = { ...u, hp: Math.min(INITIAL_HP, u.hp + opt.heal) }
  return next
}

/** ②〜⑧（F5 チェッカーの手番終了の後続）。 @param {any} core */
function completeTurnOf(core) {
  const ends = /** @type {{ transition: any, next: any }[]} */ (f5Successors(CORE_INSTANCE, core)).filter((c) => c.transition.kind === "end")
  if (ends.length !== 1) throw new Error(`手番終了の後半（②〜⑧）を1つに決められません（${ends.length} 個）`)
  return /** @type {{ transition: any, next: any }} */ (ends[0])
}

/**
 * 遷移がインスタンスで許される操作か（PLOTTABLE・RECRUITERS・UNLOCKERS・UNLOCKABLE・RESEARCHERS・会心・ファンブル）。
 * @param {F7Instance} inst @param {any} t
 */
function allowed(inst, t) {
  if (t.kind === "move" || t.kind === "build" || t.kind === "ranged") return inst.plottable.includes(t.unit)
  if (t.kind === "attack") return inst.plottable.includes(t.unit) && (inst.allowCrit || t.crit !== true)
  if (t.kind === "recruit") return inst.recruiters.includes(t.player)
  if (t.kind === "unlock") return inst.unlockers.includes(t.player) && inst.unlockable.includes(t.tech)
  if (t.kind === "research") return inst.researchers.includes(t.player) && (inst.allowFumble || !t.fumble)
  return true
}

/**
 * 規則どおりの次の状態をすべて作る（単体テストの状態列作りに使う）。選択フェーズ中は ChooseRuinsReward だけ。
 * @param {string} instanceKey @param {F7State} prev @returns {{ transition: any, next: F7State }[]}
 */
export function f7Successors(instanceKey, prev) {
  const inst = instanceOf(instanceKey)
  const sync = (/** @type {any} */ core, /** @type {Choice} */ choice) => ({ core, fog: syncF7(prev.fog, core, choice, inst.fogEnabled), choice })
  if (prev.core.status === "Playing" && prev.choice.phase === CHOICE) {
    const head = /** @type {PendingChoice} */ (prev.choice.pending[0])
    const rest = prev.choice.pending.slice(1)
    const player = prev.core.activePlayer
    return head.candidates.map((opt, choiceIndex) => {
      const applied = applyChoice(prev.core, head, opt)
      const base = { kind: "choose", player, unit: head.unitId, tile: head.tileId, choiceIndex }
      if (rest.length > 0) return { transition: { ...base, final: false }, next: sync(applied, { phase: CHOICE, pending: clone(rest) }) }
      const end = completeTurnOf(applied)
      return { transition: { ...base, final: true, settlement: end.transition.settlement }, next: sync(end.next, idleChoice(end.next)) }
    })
  }
  return /** @type {{ transition: any, next: any }[]} */ (f5Successors(CORE_INSTANCE, prev.core))
    .filter(({ transition }) => allowed(inst, transition))
    .map(({ transition, next }) => {
      if (transition.kind === "end" && inst.choiceEnabled) {
        const cap = captureOf(prev.core)
        if (cap.ruins.length > 0) {
          return {
            transition: { kind: "capture", player: prev.core.activePlayer, tiles: cap.pending.map((e) => e.tileId), units: cap.pending.map((e) => e.unitId) },
            next: sync(cap.next, { phase: CHOICE, pending: cap.pending }),
          }
        }
      }
      return { transition, next: sync(next, idleChoice(next)) }
    })
}

// ---- デコード ----

/** 状態の変数名（末尾名）が27変数ちょうどであることを確かめる。 @param {Record<string, any>} state @param {string} where */
function checkVariableSet(state, where) {
  if (!isPlainObject(state)) throw new Error(`${where} がオブジェクトではありません`)
  const locals = Object.keys(state).filter((k) => k !== "#meta" && !k.startsWith("mbt::")).map((k) => k.split("::").at(-1))
  const want = [...F7_OBSERVED_VARIABLES, ...F7_FOG_VARIABLES, ...F7_CHOICE_VARIABLES, ...F7_AUXILIARY_VARIABLES].sort()
  if (JSON.stringify([...locals].sort()) !== JSON.stringify(want)) {
    throw new Error(`${where} の変数 ${JSON.stringify([...locals].sort())} が F7 の27変数 ${JSON.stringify(want)} と一致しません`)
  }
}

/** @param {number[]} xs */
const sortedUnique = (xs) => [...new Set(xs)].sort((a, b) => a - b)

/** @param {unknown} raw @param {string} at */
function decodeTile(raw, at) {
  const t = exactObject(raw, TILE_FIELDS, at)
  return {
    owner: itfOwner(t.owner, `${at}.owner`), traffic: itfInt(t.traffic, `${at}.traffic`), hasRoad: itfBool(t.hasRoad, `${at}.hasRoad`),
    harvestedThisTurn: itfBool(t.harvestedThisTurn, `${at}.harvestedThisTurn`), ruinsExplored: itfBool(t.ruinsExplored, `${at}.ruinsExplored`),
    economicFacility: itfBool(t.economicFacility, `${at}.economicFacility`), scienceFacility: itfBool(t.scienceFacility, `${at}.scienceFacility`),
    defenseFacility: itfBool(t.defenseFacility, `${at}.defenseFacility`),
  }
}

/** @param {unknown} raw @param {string} at */
function decodeUnit(raw, at) {
  const u = exactObject(raw, UNIT_FIELDS, at)
  return {
    owner: itfStr(u.owner, `${at}.owner`), pos: itfInt(u.pos, `${at}.pos`), hp: itfInt(u.hp, `${at}.hp`), mp: itfInt(u.mp, `${at}.mp`),
    actedThisTurn: itfBool(u.actedThisTurn, `${at}.actedThisTurn`), hasMovedThisTurn: itfBool(u.hasMovedThisTurn, `${at}.hasMovedThisTurn`),
    visitedThisTurn: sortedUnique(itfSet(u.visitedThisTurn, itfInt, `${at}.visitedThisTurn`)),
    stationedAtTurnStart: itfInt(u.stationedAtTurnStart, `${at}.stationedAtTurnStart`),
    newlyRecruited: itfBool(u.newlyRecruited, `${at}.newlyRecruited`), deployed: itfBool(u.deployed, `${at}.deployed`),
  }
}

/** @param {unknown} raw @param {string} at @returns {Record<string, any> | null} */
function decodeVp(raw, at) {
  const { tag, value } = itfTagged(raw, at)
  if (tag === "NoVp") { itfUnit(value, `${at}.value`); return null }
  if (tag !== "VpOf") throw new Error(`${at} のタグ ${tag} が NoVp / VpOf ではありません`)
  const byPlayer = itfMap(value, itfStr, `${at}.value`)
  expectKeys(byPlayer, PLAYERS, `${at}.value`)
  return mapValues(byPlayer, (r, p) => {
    const rec = exactObject(r, VP_FIELDS, `${at}.${p}`)
    return Object.fromEntries(VP_FIELDS.map((f) => [f, itfInt(rec[f], `${at}.${p}.${f}`)]))
  })
}

/** ITF の配列（Quint の List）。 @template T @param {unknown} raw @param {(item: unknown, at: string) => T} decodeItem @param {string} at @returns {T[]} */
function itfList(raw, decodeItem, at) {
  if (!Array.isArray(raw)) throw new Error(`${at} が配列（List）ではありません`)
  return raw.map((item, i) => decodeItem(item, `${at}[${i}]`))
}

/** @param {unknown} raw @param {string} at @returns {RuinsOption} */
function decodeOption(raw, at) {
  const o = exactObject(raw, OPTION_FIELDS, at)
  return { id: itfStr(o.id, `${at}.id`), treasury: itfInt(o.treasury, `${at}.treasury`), science: itfInt(o.science, `${at}.science`), heal: itfInt(o.heal, `${at}.heal`) }
}

/** @param {unknown} raw @param {string} at @returns {PendingChoice} */
function decodePending(raw, at) {
  const e = exactObject(raw, ["candidates", "tileId", "unitId"], at)
  return { unitId: itfStr(e.unitId, `${at}.unitId`), tileId: itfInt(e.tileId, `${at}.tileId`), candidates: itfList(e.candidates, decodeOption, `${at}.candidates`) }
}

/** @param {Record<string, any>} state @param {string} name */
function byPlayerOf(state, name) {
  const m = itfMap(variable(state, name), itfStr, name)
  expectKeys(m, PLAYERS, name)
  return m
}

/** 観測18項目（F5 チェッカーと同じ表現）。 @param {Record<string, any>} state */
function decodeCore(state) {
  const units = itfMap(variable(state, "units"), itfStr, "units")
  const tiles = itfMap(variable(state, "tiles"), itfInt, "tiles")
  expectKeys(units, UNIT_IDS, "units")
  expectKeys(tiles, ALL_TILES.map(String), "tiles")
  const first = itfMap(variable(state, "techFirstUnlockedTurn"), itfStr, "techFirstUnlockedTurn")
  expectKeys(first, TECH_IDS, "techFirstUnlockedTurn")
  const ints = (/** @type {string} */ name) => mapValues(byPlayerOf(state, name), (raw, p) => itfInt(raw, `${name}.${p}`))
  return {
    turn: itfInt(variable(state, "turn"), "turn"),
    activePlayer: itfStr(variable(state, "activePlayer"), "activePlayer"),
    phase: itfEnum(variable(state, "phase"), PHASES, "phase"),
    remainingSlots: itfInt(variable(state, "remainingSlots"), "remainingSlots"),
    maxSlotsThisTurn: itfInt(variable(state, "maxSlotsThisTurn"), "maxSlotsThisTurn"),
    status: itfEnum(variable(state, "status"), STATUSES, "status"),
    winner: itfEnum(variable(state, "winner"), WINNERS, "winner"),
    victoryReason: itfEnum(variable(state, "victoryReason"), REASONS, "victoryReason"),
    units: mapValues(units, (raw, id) => decodeUnit(raw, `units.${id}`)),
    tiles: mapValues(tiles, (raw, id) => decodeTile(raw, `tiles.${id}`)),
    treasury: ints("treasury"),
    science: ints("science"),
    exploredRuinsCount: ints("exploredRuinsCount"),
    connectedTiles: mapValues(byPlayerOf(state, "connectedTiles"), (raw, p) => sortedUnique(itfSet(raw, itfInt, `connectedTiles.${p}`))),
    defeatedEnemyCount: ints("defeatedEnemyCount"),
    vpBreakdown: decodeVp(variable(state, "vpBreakdown"), "vpBreakdown"),
    techs: mapValues(byPlayerOf(state, "techs"), (raw, p) => [...itfSet(raw, itfStr, `techs.${p}`)].sort()),
    techFirstUnlockedTurn: mapValues(first, (raw, t) => itfInt(raw, `techFirstUnlockedTurn.${t}`)),
  }
}

/** @param {unknown} raw @param {string} at */
function decodeObservation(raw, at) {
  const o = exactObject(raw, ["candidateCount", "candidates", "economy", "hasPendingChoice", "pendingTile", "phase", "tiles", "units", "vp"], at)
  const tiles = itfMap(o.tiles, itfInt, `${at}.tiles`)
  expectKeys(tiles, ALL_TILES.map(String), `${at}.tiles`)
  const units = itfMap(o.units, itfStr, `${at}.units`)
  expectKeys(units, UNIT_IDS, `${at}.units`)
  const economy = itfMap(o.economy, itfStr, `${at}.economy`)
  expectKeys(economy, PLAYERS, `${at}.economy`)
  return {
    tiles: mapValues(tiles, (r, t) => {
      const w = `${at}.tiles.${t}`
      const ot = exactObject(r, ["tile", "visibility"], w)
      return { visibility: itfEnum(ot.visibility, VISIBILITIES, `${w}.visibility`), tile: decodeTile(ot.tile, `${w}.tile`) }
    }),
    units: mapValues(units, (r, id) => {
      const w = `${at}.units.${id}`
      const ou = exactObject(r, ["hp", "pos", "seen"], w)
      return { seen: itfBool(ou.seen, `${w}.seen`), pos: itfInt(ou.pos, `${w}.pos`), hp: itfInt(ou.hp, `${w}.hp`) }
    }),
    economy: mapValues(economy, (r, q) => {
      const w = `${at}.economy.${q}`
      const e = exactObject(r, ["connectedTiles", "exploredRuinsCount", "science", "shown", "treasury"], w)
      return {
        shown: itfBool(e.shown, `${w}.shown`), treasury: itfInt(e.treasury, `${w}.treasury`), science: itfInt(e.science, `${w}.science`),
        connectedTiles: sortedUnique(itfSet(e.connectedTiles, itfInt, `${w}.connectedTiles`)), exploredRuinsCount: itfInt(e.exploredRuinsCount, `${w}.exploredRuinsCount`),
      }
    }),
    vp: decodeVp(o.vp, `${at}.vp`),
    phase: itfEnum(o.phase, F7_PHASES, `${at}.phase`),
    hasPendingChoice: itfBool(o.hasPendingChoice, `${at}.hasPendingChoice`),
    pendingTile: itfInt(o.pendingTile, `${at}.pendingTile`),
    candidateCount: itfInt(o.candidateCount, `${at}.candidateCount`),
    candidates: itfList(o.candidates, decodeOption, `${at}.candidates`),
  }
}

/** @param {Record<string, any>} state */
function decodeFog(state) {
  return {
    explored: mapValues(byPlayerOf(state, "explored"), (raw, p) => sortedUnique(itfSet(raw, itfInt, `explored.${p}`))),
    snapshots: mapValues(byPlayerOf(state, "snapshots"), (raw, p) => mapValues(itfMap(raw, itfInt, `snapshots.${p}`), (r, t) => decodeTile(r, `snapshots.${p}.${t}`))),
    observation: mapValues(byPlayerOf(state, "observation"), (raw, p) => decodeObservation(raw, `observation.${p}`)),
  }
}

/** @param {Record<string, any>} state @returns {Choice} */
function decodeChoice(state) {
  return {
    phase: itfEnum(variable(state, "f7Phase"), F7_PHASES, "f7Phase"),
    pending: itfList(variable(state, "pendingRuinsChoices"), decodePending, "pendingRuinsChoices"),
  }
}

/** @param {Record<string, any>} state @param {number} index @returns {F7State} */
function decodeState(state, index) {
  checkVariableSet(state, `状態${index}`)
  return { core: decodeCore(state), fog: decodeFog(state), choice: decodeChoice(state) }
}

/** F5 チェッカーへ渡す形（観測18項目＋F5 の補助3変数の名前だけ）に写す。 @param {Record<string, any>} state */
function asF5State(state) {
  /** @type {Record<string, any>} */
  const out = {}
  for (const name of F7_OBSERVED_VARIABLES) out[`f7::f5_machine::${name}`] = variable(state, name)
  for (const name of ["lastAction", "frozen", "history"]) out[`f7::f5_machine::${name}`] = null
  return out
}

/** 1状態の選択フェーズの整合（P7-01・P7-02 の1状態部分）。 @param {F7Instance} inst @param {F7State} s @param {string} where */
function validateChoice(inst, s, where) {
  const { core, choice } = s
  const inChoice = choice.phase === CHOICE
  if (inChoice !== (choice.pending.length > 0)) throw new Error(`${where}: 選択フェーズ（f7Phase = ${choice.phase}）とキュー（pendingRuinsChoices ${choice.pending.length} 件）が食い違います`)
  if ((core.status === "Finished") !== (choice.phase === "F7GameOver")) throw new Error(`${where}: 決着（${core.status}）と f7Phase（${choice.phase}）が食い違います`)
  if (inChoice && !inst.choiceEnabled) throw new Error(`${where}: 選択なしのインスタンスで選択フェーズに入っています`)
  const tiles = choice.pending.map((e) => e.tileId)
  if (new Set(tiles).size !== tiles.length) throw new Error(`${where}: キュー（pendingRuinsChoices）に同じ遺跡マスが2回あります（二重提示）: ${tiles.join(",")}`)
}

/** 霧と観測を、計算し直した値と比べる（explored → snapshots → observation の順）。 @param {any} got @param {any} want @param {string} where */
function compareFog(got, want, where) {
  for (const name of ["explored", "snapshots", "observation"]) {
    for (const p of PLAYERS) {
      if (!same(got[name][p], want[name][p])) {
        throw new Error(`${where}: ${name}（${p}）が霧と観測の同期規則（M5a-02〜M5a-05・M5c-03）と一致しません: ${JSON.stringify(canon(got[name][p]))} ≠ ${JSON.stringify(canon(want[name][p]))}`)
      }
    }
  }
}

/**
 * 1つの遷移を分類する（コアと選択フェーズ）。霧と観測は呼び出し側で比べる。
 * @param {F7Instance} inst @param {Record<string, any>[]} raw @param {F7State[]} decoded @param {number} i @param {{ start: number }} seg
 */
function classifyStep(inst, raw, decoded, i, seg) {
  const b = /** @type {F7State} */ (decoded[i])
  const a = /** @type {F7State} */ (decoded[i + 1])
  const where = `状態${i}→${i + 1}`
  if (b.core.status === "Playing" && b.choice.phase === CHOICE) {
    const head = /** @type {PendingChoice} */ (b.choice.pending[0])
    const rest = b.choice.pending.slice(1)
    for (const [choiceIndex, opt] of head.candidates.entries()) {
      const applied = applyChoice(b.core, head, opt)
      const base = { kind: "choose", index: i, player: b.core.activePlayer, unit: head.unitId, tile: head.tileId, choiceIndex }
      if (rest.length > 0) {
        if (same(a.core, applied) && same(a.choice, { phase: CHOICE, pending: rest })) return { ...base, final: false }
        continue
      }
      const end = completeTurnOf(applied)
      if (!same(a.core, end.next) || !same(a.choice, idleChoice(end.next))) continue
      // ① の前の状態からの F5 の手番終了とも一致する（候補1種＝従来の遺跡報酬なので、選択ありの合成は F6 と同じ）。
      const [whole] = classifyF5Transitions([asF5State(/** @type {Record<string, any>} */ (raw[seg.start])), asF5State(/** @type {Record<string, any>} */ (raw[i + 1]))], CORE_INSTANCE)
      if (whole?.kind !== "end") throw new Error(`${where}: 選択フェーズの合成（状態${seg.start}→${i + 1}）が F5 の手番終了になりません`)
      return { ...base, final: true, settlement: end.transition.settlement }
    }
    throw new Error(`${where}: 選択フェーズからの遷移は ChooseRuinsReward（行動枠0）だけですが、規則どおりの報酬選択で説明できません`)
  }
  if (a.choice.phase === CHOICE) {
    if (!inst.choiceEnabled) throw new Error(`${where}: 選択なしのインスタンスで選択フェーズに入っています`)
    if (b.core.status !== "Playing" || b.choice.phase !== "F7PlayerTurn") throw new Error(`${where}: 選択フェーズへ入れるのは進行中の F7PlayerTurn からだけです`)
    const cap = captureOf(b.core)
    if (cap.ruins.length === 0) throw new Error(`${where}: 未探索の遺跡の初回領有がないのに選択フェーズへ入っています`)
    if (!same(a.core, cap.next)) throw new Error(`${where}: ① 領有確定（選択フェーズへの遷移）で説明できません（遺跡は未探索のまま・行動枠と手番は不変のはず）`)
    if (!same(a.choice.pending, cap.pending)) {
      throw new Error(`${where}: pendingRuinsChoices（キュー）が部隊 ID の標準順の ${JSON.stringify(cap.pending.map((e) => [e.unitId, e.tileId]))} と一致しません: ${JSON.stringify(a.choice.pending.map((e) => [e.unitId, e.tileId]))}`)
    }
    seg.start = i
    return { kind: "capture", index: i, player: b.core.activePlayer, tiles: cap.pending.map((e) => e.tileId), units: cap.pending.map((e) => e.unitId) }
  }
  const [t] = /** @type {any[]} */ (classifyF5Transitions([asF5State(/** @type {Record<string, any>} */ (raw[i])), asF5State(/** @type {Record<string, any>} */ (raw[i + 1]))], CORE_INSTANCE))
  if (!allowed(inst, t)) throw new Error(`${where}: ${t.kind}（${t.unit ?? t.player}${t.tech ? ` ${t.tech}` : ""}）はインスタンス ${inst.name} で許されない操作です`)
  if (t.kind === "end" && inst.choiceEnabled && t.settlement.ruins.length > 0) {
    throw new Error(`${where}: 選択ありなのに、手番終了で未探索の遺跡（${t.settlement.ruins.join(",")}）を即時に探索済みにしています（選択フェーズを経ていません）`)
  }
  if (!same(a.choice, idleChoice(a.core))) throw new Error(`${where}: f7Phase・pendingRuinsChoices が ${JSON.stringify(idleChoice(a.core))} ではありません`)
  return { ...t, index: i }
}

/**
 * 状態列を確かめ、遷移の分類を返す。状態0は初期状態（コア・霧・観測・選択フェーズ）と一致すること。
 * @param {F7Instance} inst @param {Record<string, any>[]} states @returns {{ decoded: F7State[], transitions: any[] }}
 */
function verifyTrace(inst, states) {
  const decoded = states.map((s, i) => decodeState(s, i))
  decoded.forEach((s, i) => validateChoice(inst, s, `状態${i}`))
  const first = /** @type {F7State} */ (decoded[0])
  const init = initialF7State(inst.name)
  if (!same(first.choice, init.choice)) throw new Error("状態0の選択フェーズが初期状態（F7PlayerTurn・キューは空）と一致しません")
  if (!same(first.core, init.core)) throw new Error("状態0のコアが F7 の初期状態と一致しません")
  compareFog(first.fog, init.fog, "状態0（初期の霧 M5a-04）")
  const seg = { start: -1 }
  const transitions = decoded.slice(1).map((s, i) => {
    const t = classifyStep(inst, states, decoded, i, seg)
    compareFog(s.fog, syncF7(/** @type {F7State} */ (decoded[i]).fog, s.core, s.choice, inst.fogEnabled), `状態${i + 1}`)
    return t
  })
  return { decoded, transitions }
}

/** 連続する状態どうしの差から各ステップを分類し、霧と選択フェーズを確かめる（状態0の初期一致も求める）。 @param {Record<string, any>[]} states @param {string} instanceKey */
export function classifyF7Transitions(states, instanceKey) {
  return verifyTrace(instanceOf(instanceKey), states).transitions
}

// ---- Witness の判定（計算し直した遷移と、確かめた霧・観測だけを使う） ----

/** @typedef {{ inst: F7Instance, states: F7State[], transitions: any[] }} Ctx */

/** @param {Ctx} ctx @param {number} i @returns {F7State} */
const at = (ctx, i) => /** @type {F7State} */ (ctx.states[i])
/** 決着後の全公開（全マス Visible で真の値・両勢力の経済と VP・選択フェーズは F7GameOver）。 @param {F7State} s */
const allPublic = (s) => PLAYERS.every((p) => {
  const o = s.fog.observation[p]
  return ALL_TILES.every((t) => o.tiles[t]?.visibility === "Visible" && same(o.tiles[t]?.tile, s.core.tiles[t])) &&
    PLAYERS.every((q) => o.economy[q]?.shown && o.economy[q]?.treasury === s.core.treasury[q] && o.economy[q]?.science === s.core.science[q]) &&
    s.core.vpBreakdown !== null && same(o.vp, s.core.vpBreakdown) && o.phase === "F7GameOver" &&
    UNIT_IDS.every((id) => !isAlive(s.core.units[id]) || o.units[id]?.seen === true)
})

/** @type {Record<string, (ctx: Ctx) => boolean>} */
const WITNESSES = {
  // 残り行動枠0で単一遺跡の初回領有から選択フェーズに入り、次のステップの ChooseRuinsReward(0) で遺跡を探索済みにして手番交代まで完了する。
  "W7-01": (ctx) => ctx.transitions.some((c, i) => {
    const entered = at(ctx, i + 1)
    const chosen = ctx.transitions[i + 1]
    if (c.kind !== "capture" || entered.core.remainingSlots !== 0 || entered.choice.pending.length !== 1) return false
    if (chosen?.kind !== "choose" || !chosen.final || chosen.choiceIndex !== 0) return false
    const done = at(ctx, i + 2)
    return done.core.status === "Playing" && done.core.activePlayer === opponent(c.player) && done.core.tiles[chosen.tile]?.ruinsExplored === true
  }),
  // 同一手番に2部隊が別々の未探索の遺跡を踏破し、キュー2件が部隊 ID の標準順で、行動枠を変えずに連続して選ばれ、手番終了の後半まで完了する。
  "W7-02": (ctx) => ctx.transitions.some((c, i) => {
    const entered = at(ctx, i + 1)
    const pend = entered.choice.pending
    if (c.kind !== "capture" || pend.length !== 2) return false
    const [e0, e1] = /** @type {[PendingChoice, PendingChoice]} */ (pend)
    if (e0.tileId === e1.tileId || unitRank(e0.unitId) >= unitRank(e1.unitId)) return false
    const mid = ctx.transitions[i + 1]
    const last = ctx.transitions[i + 2]
    return mid?.kind === "choose" && !mid.final && mid.tile === e0.tileId && at(ctx, i + 2).core.remainingSlots === entered.core.remainingSlots &&
      last?.kind === "choose" && last.final && last.tile === e1.tileId && at(ctx, i + 3).choice.phase !== CHOICE
  }),
  // 霧ありの進行中、手番側が選択フェーズに入った状態で、手番側の観測は F7RuinsRewardChoice（先頭の遺跡と候補つき）、相手側は F7PlayerTurn・保留なし。
  "W7-03": (ctx) => ctx.inst.fogEnabled && ctx.states.some((s) => {
    if (s.core.status !== "Playing" || s.choice.phase !== CHOICE) return false
    const me = s.fog.observation[s.core.activePlayer]
    const them = s.fog.observation[opponent(s.core.activePlayer)]
    return me.phase === CHOICE && me.hasPendingChoice && me.pendingTile === s.choice.pending[0]?.tileId && me.candidateCount >= 1 &&
      them.phase === "F7PlayerTurn" && !them.hasPendingChoice && them.pendingTile === OFF_BOARD && them.candidateCount === 0 && them.candidates.length === 0
  }),
  // 首都陥落と遺跡踏破が同じ手番終了で重なり（選択フェーズの間は首都が落ちたまま進行中）、報酬選択の後に CapitalFall・F7GameOver・全公開になる。
  "W7-04": (ctx) => ctx.transitions.some((c, i) => {
    if (c.kind !== "choose" || !c.final) return false
    const b = at(ctx, i)
    const a = at(ctx, i + 1)
    const fallen = PLAYERS.some((p) => b.core.tiles[BOARD.capitals[p] ?? -1]?.owner === opponent(p))
    return fallen && b.core.status === "Playing" && a.core.status === "Finished" && a.core.victoryReason === "CapitalFall" && a.choice.phase === "F7GameOver" && allPublic(a)
  }),
  // 選択なしでは、未探索の遺跡を初回領有した手番終了で即時に探索済み・報酬加算・手番交代し、選択フェーズに入らない。
  "W7-05": (ctx) => !ctx.inst.choiceEnabled && ctx.transitions.some((t, i) => {
    const a = at(ctx, i + 1)
    return t.kind === "end" && t.settlement.ruins.length > 0 && a.core.status === "Playing" && a.core.activePlayer === opponent(t.player) &&
      t.settlement.ruins.every((/** @type {number} */ r) => a.core.tiles[r]?.ruinsExplored) && same(a.choice, idleChoice(a.core))
  }),
}

/**
 * 反例で Witness の事象が起きていなければ例外にする。成功時は状態列の説明を返す。
 * @param {string} name @param {Record<string, any>[]} states
 */
export function checkF7Witness(name, states) {
  const check = WITNESSES[name]
  const key = F7_WITNESS_INSTANCE[name]
  if (!check || !key) throw new Error(`${name} は定義されていません`)
  if (!Array.isArray(states) || states.length === 0) throw new Error("状態がありません")
  const inst = instanceOf(key)
  const { decoded, transitions } = verifyTrace(inst, states)
  if (!check({ inst, states: decoded, transitions })) throw new Error(`${name} の事象が反例の状態遷移で確認できません`)
  return describe(inst, decoded, transitions)
}

/** 生 ITF テキスト版（重複メンバーを JSON.parse の上書きより前に拒否してから確かめる）。 @param {string} name @param {string} text */
export function checkF7WitnessText(name, text) {
  return checkF7Witness(name, parseStrictItfJson(text, name).states)
}

/** 状態列で起きたことを1行で書く。 @param {Record<string, any>[]} states @param {string} instanceKey */
export function describeF7Trace(states, instanceKey) {
  const inst = instanceOf(instanceKey)
  const { decoded, transitions } = verifyTrace(inst, states)
  return describe(inst, decoded, transitions)
}

/** @param {F7Instance} inst @param {F7State[]} decoded @param {any[]} transitions */
function describe(inst, decoded, transitions) {
  const last = /** @type {F7State} */ (decoded.at(-1))
  const steps = transitions.map((t) => {
    if (t.kind === "move") return `${t.unit} ${t.from}→${t.to}`
    if (t.kind === "attack") return `攻撃 ${t.unit}→${t.to}（${t.dealt}${t.killed ? "・撃破" : ""}）`
    if (t.kind === "ranged") return `射撃 ${t.unit}@${t.from}→${t.to}（${t.dealt}${t.killed ? "・撃破" : ""}）`
    if (t.kind === "build") return `建設 ${t.unit}@${t.tile} ${t.facility}`
    if (t.kind === "recruit") return t.outcome === "placed" ? `徴兵 ${t.unit}@${t.tile}` : "徴兵不発"
    if (t.kind === "unlock") return `解禁(${t.player}) ${t.tech}${t.victory ? "・科学勝利" : ""}`
    if (t.kind === "research") return `追加研究(${t.player}) +${t.gained}`
    if (t.kind === "end") return `手番終了(${t.player})${t.settlement.ruins.length > 0 ? `・即時探索 ${t.settlement.ruins.join(",")}` : ""}`
    if (t.kind === "capture") return `領有確定(${t.player})→選択 [${t.units.map((/** @type {string} */ u, /** @type {number} */ k) => `${u}@${t.tiles[k]}`).join(", ")}]`
    if (t.kind === "choose") return `報酬選択(${t.player}) ${t.tile}#${t.choiceIndex}${t.final ? "・手番終了完遂" : ""}`
    return `決着後(${t.player})`
  })
  return `反例${decoded.length}状態（${inst.name}・${inst.board}・${inst.choiceEnabled ? "選択あり" : "選択なし"}・${inst.fogEnabled ? "霧あり" : "霧なし"}）、` +
    `T${last.core.turn} ${last.core.status}/${last.core.victoryReason}・${last.choice.phase}、${steps.join(" / ") || "遷移なし"}`
}
