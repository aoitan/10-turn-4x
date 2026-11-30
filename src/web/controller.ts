// 画面の状態遷移（純粋ロジック）。DOM に触れず、エンジンの公開操作だけを呼ぶ。
// 1操作 = エンジンの1操作（stepUnit / attackUnit / endPlayerTurn）。画面は結果を描くだけ。
import {
  additionalResearch,
  attackUnit,
  buildFacility,
  canBuildFacility,
  createInitialState,
  endPlayerTurn,
  getAvailableAttacks,
  getAvailableMoves,
  getAvailableRangedTargets,
  getAvailableRecruitTiles,
  rangedAttackUnit,
  recruitUnit,
  stepUnit,
  unlockTech,
  validateAdditionalResearch,
  validateUnlockTech,
} from "../core/engine.ts"
import type { CommandResult, EngineState } from "../core/engine.ts"
import type { GameEvent } from "../core/events.ts"
import { getBoardPreset } from "../core/map-graph.ts"
import { DEFAULT_RULE_CONFIG, createRuleConfig, getTechCost } from "../core/ruleset.ts"
import type { RuleConfig } from "../core/ruleset.ts"
import { countConnectedAndEnclave } from "../core/supply.ts"
import type { BoardId, FacilityType, PlayerId, TechId, TileId, UnitId, VpBreakdown } from "../core/types.ts"
import { FACILITY_TYPES, PLAYER_IDS, SPREADABLE_TECHS, TECH_IDS, sortedUnitIds } from "../core/types.ts"
import { unitAt } from "../core/validation.ts"
import { computeVpBreakdown, countOwnedFacilities } from "../core/victory.ts"
import { predictRangedDamage } from "./board.ts"
import { interpretBoardKey, moveHexCursor } from "./keyboard.ts"
import type { Direction } from "./keyboard.ts"
import { formatCommandRejection, formatEventMessage, formatSystemMessage } from "./messages.ts"
import type { SystemMessage, UiHint } from "./messages.ts"

/** 画面から切り替えられる固定盤面。既定は 4×5。7×7 は M3 の内海・半島型。 */
export const SELECTABLE_BOARDS = ["grid4x5_hex", "grid2x4_hex", "grid3x3_hex", "grid7x7_hex"] as const satisfies readonly BoardId[]

export type LogTone = "system" | "event" | "rejection"

export interface LogEntry {
  readonly tone: LogTone
  readonly turn: number
  /** 手番の勢力。画面の操作の記録は null。 */
  readonly player: PlayerId | null
  readonly text: string
}

export interface AppState {
  readonly boardId: BoardId
  readonly game: EngineState
  readonly selectedUnitId: UnitId | null
  /** キーボードカーソルのあるマス。 */
  readonly cursorTile: TileId
  /** 不正な操作もそのままエンジンへ渡して、拒否文言を確認するモード。 */
  readonly uncheckedMode: boolean
  /** 海へ進入可（航路テスト）。true のとき RuleConfig.seaPassable を true にして開始する。 */
  readonly seaPassable: boolean
  /** 徴兵の配置先マスを選んでいる最中（候補が2マス以上のとき）。 */
  readonly recruiting: boolean
  readonly log: readonly LogEntry[]
  /** 直前の操作でエンジンが拒否した理由（表示用の文）。 */
  readonly lastRejection: string | null
  /** エンジンへ渡さずに止めたときの案内。 */
  readonly hint: UiHint | null
}

export interface AvailableActions {
  readonly endTurn: boolean
  readonly deselect: boolean
  readonly canControlBoard: boolean
  /** 施設ごとの建設ボタンの活性。通常は選択中の部隊で建設できるとき、無制限モードは進行中なら常に true。 */
  readonly canBuild: Readonly<Record<FacilityType, boolean>>
  readonly canRecruit: boolean
  /** 徴兵の配置候補（首都優先・ID 昇順）。 */
  readonly recruitCandidates: readonly TileId[]
  /** 候補がなく、徴兵すると不発になる（資金と行動枠は足りている）。 */
  readonly recruitMisfireReady: boolean
  /** 技術ごとの状態（技術パネル用）。 */
  readonly techs: Readonly<Record<TechId, TechStatus>>
  /** 追加研究ボタンの活性。通常は検証結果、無制限モードは進行中なら常に true。 */
  readonly canAdditionalResearch: boolean
}

/** 手番の勢力から見た技術1つの状態。 */
export interface TechStatus {
  readonly unlocked: boolean
  readonly cost: number
  /** 解禁ボタンの活性。通常は検証結果、無制限モードは進行中なら常に true（未取得でも取得済みでも）。 */
  readonly canUnlock: boolean
  /** 前提技術を満たしている（中世のみ意味がある。他は常に true）。 */
  readonly prereqMet: boolean
  /** 世界初の解禁ターン。誰も解禁していなければ null。 */
  readonly firstUnlockedTurn: number | null
  /** 手番の勢力に伝播するターン。伝播しない（取得済み・未解禁・中世）なら null。 */
  readonly spreadTurn: number | null
  readonly spreadTurnsRemaining: number | null
}

/** 既定設定（M4b）に、海へ進入可かどうかだけを重ねた設定。 */
export function configForState(seaPassable: boolean): RuleConfig {
  return seaPassable ? createRuleConfig({ seaPassable: true }) : DEFAULT_RULE_CONFIG
}

export function availableActions(state: AppState): AvailableActions {
  const { game } = state
  const playing = game.status === "Playing"
  const selected = state.selectedUnitId
  const canBuild = Object.fromEntries(
    FACILITY_TYPES.map((facility) => [
      facility,
      playing && (state.uncheckedMode || (selected !== null && canBuildFacility(game, selected, facility))),
    ]),
  ) as Record<FacilityType, boolean>
  const recruitCandidates = playing ? getAvailableRecruitTiles(game) : []
  const affordable = playing && game.remainingSlots >= 1 && game.treasury[game.activePlayer] >= game.config.recruitCost
  const player = game.activePlayer
  const techs = Object.fromEntries(
    TECH_IDS.map((tech): [TechId, TechStatus] => {
      const unlocked = game.techs[player].includes(tech)
      const first = game.techFirstUnlockedTurn[tech]
      const spreads = !unlocked && first !== null && (SPREADABLE_TECHS as readonly TechId[]).includes(tech)
      const spreadTurn = spreads ? first + game.config.techSpreadDelayTurns : null
      const owned = SPREADABLE_TECHS.filter((t) => game.techs[player].includes(t)).length
      return [
        tech,
        {
          unlocked,
          cost: getTechCost(game.config, tech),
          canUnlock: playing && (state.uncheckedMode || validateUnlockTech(game, tech).ok),
          prereqMet: tech !== "Medieval" || owned >= game.config.medievalRequiredTechs,
          firstUnlockedTurn: first,
          spreadTurn,
          spreadTurnsRemaining: spreadTurn === null ? null : Math.max(0, spreadTurn - game.turn),
        },
      ]
    }),
  ) as Record<TechId, TechStatus>
  return {
    endTurn: playing,
    techs,
    canAdditionalResearch: playing && (state.uncheckedMode || validateAdditionalResearch(game).ok),
    deselect: playing && (state.selectedUnitId !== null || state.recruiting),
    canControlBoard: playing,
    canBuild,
    canRecruit: playing && (state.uncheckedMode || affordable),
    recruitCandidates,
    recruitMisfireReady: affordable && recruitCandidates.length === 0,
  }
}

/** 手番の勢力の最初の生存部隊のマス（動的ユニット込み）。いなければ現在位置。 */
function firstUnitTile(game: EngineState, fallback: TileId): TileId {
  const id = sortedUnitIds(game.units).find((u) => game.units[u].owner === game.activePlayer && game.units[u].hp > 0)
  return id === undefined ? fallback : game.units[id].pos
}

function systemEntry(game: EngineState, message: SystemMessage): LogEntry {
  return { tone: "system", turn: game.turn, player: null, text: formatSystemMessage(message) }
}

function startGame(
  boardId: BoardId,
  unchecked: boolean,
  seaPassable: boolean,
  message: (label: string) => SystemMessage,
): AppState {
  const game = createInitialState(boardId, configForState(seaPassable))
  const { label } = getBoardPreset(boardId)
  return {
    boardId,
    game,
    selectedUnitId: null,
    cursorTile: firstUnitTile(game, 0),
    uncheckedMode: unchecked,
    seaPassable,
    recruiting: false,
    log: [systemEntry(game, message(label))],
    lastRejection: null,
    hint: null,
  }
}

/** 記録を持たない開始状態。 */
export function createAppState(boardId: BoardId = "grid4x5_hex", seaPassable = false): AppState {
  const game = createInitialState(boardId, configForState(seaPassable))
  return {
    boardId,
    game,
    selectedUnitId: null,
    cursorTile: firstUnitTile(game, 0),
    uncheckedMode: false,
    seaPassable,
    recruiting: false,
    log: [],
    lastRejection: null,
    hint: null,
  }
}

/** 盤面を選んで最初から始める。検証モードと海進入の設定は保つ。 */
export function selectBoard(state: AppState, boardId: BoardId): AppState {
  return startGame(boardId, state.uncheckedMode, state.seaPassable, (label) => ({ kind: "BoardSelected", label }))
}

/** 同じ盤面を最初からやり直す。 */
export function restartGame(state: AppState): AppState {
  return startGame(state.boardId, state.uncheckedMode, state.seaPassable, (label) => ({ kind: "GameRestarted", label }))
}

/** 海へ進入可（航路テスト）を切り替え、同じ盤面を新しい設定で最初から始める。 */
export function toggleSeaPassable(state: AppState): AppState {
  const enabled = !state.seaPassable
  return startGame(state.boardId, state.uncheckedMode, enabled, (label) => ({ kind: "SeaModeChanged", enabled, label }))
}

export function toggleUncheckedMode(state: AppState): AppState {
  return { ...state, uncheckedMode: !state.uncheckedMode, recruiting: false, lastRejection: null, hint: null }
}

export function moveCursor(state: AppState, direction: Direction): AppState {
  return { ...state, cursorTile: moveHexCursor(state.game.board.graph, state.cursorTile, direction) }
}

/** カーソルを指定のマスへ合わせる（Tab などで DOM フォーカスが先に動いたとき）。盤面にないマスや同じマスなら何もしない。 */
export function setCursorTile(state: AppState, tileId: TileId): AppState {
  if (tileId === state.cursorTile || !state.game.board.graph.tileIds.includes(tileId)) return state
  return { ...state, cursorTile: tileId }
}

export interface TileDetailRow {
  readonly label: string
  readonly value: string
}

export interface TileDetail {
  readonly title: string
  readonly rows: readonly TileDetailRow[]
}

const DETAIL_TERRAIN = { Land: "陸", Sea: "海", Mountain: "山" } as const
const DETAIL_FEATURE = { Plain: "平地", Forest: "森", Hill: "丘", Resource: "資源", Ruins: "遺跡" } as const
const DETAIL_FACILITY = { Economic: "経済施設", Science: "科学施設", Defense: "防衛施設" } as const

/** カーソルのマスの詳細（通常サイズの本文で読む用）。状態は読むだけで、規則はここで再実装しない。 */
export function describeTileDetail(game: EngineState, tileId: TileId, selectedUnitId: UnitId | null = null): TileDetail {
  const { graph } = game.board
  const tile = game.tiles[tileId]
  const terrain = graph.getTerrain(tileId)
  const isLand = terrain === "Land"
  const owner = tile?.owner ?? null
  const capital = PLAYER_IDS.find((player) => game.board.capitals[player] === tileId)
  const rows: TileDetailRow[] = [
    { label: "地形", value: `${DETAIL_TERRAIN[terrain]}${isLand ? `（${DETAIL_FEATURE[tile?.feature ?? "Plain"]}）` : ""}${capital === undefined ? "" : `・勢力${capital}の首都`}` },
    { label: "所有者", value: owner === null ? "領有なし" : `勢力${owner}` },
  ]
  if (isLand) {
    const supply = owner === null ? "未支配" : game.connectedTiles[owner].includes(tileId) ? "本国接続" : "飛び地（補給が届いていない）"
    rows.push({ label: "補給状態", value: supply })
  }
  rows.push({ label: "通行", value: `${tile?.traffic ?? 0}回・${tile?.hasRoad === true ? (terrain === "Sea" ? "航路あり" : "道路あり") : terrain === "Sea" ? "航路なし" : "道路なし"}` })
  if (isLand) {
    rows.push({ label: "収穫", value: tile?.harvestedThisTurn === true ? "今ターン収穫済み" : "未収穫" })
    const facilities = FACILITY_TYPES.filter((f) => tile?.facilities.includes(f) === true)
    rows.push({ label: "施設", value: facilities.length === 0 ? "なし" : facilities.map((f) => DETAIL_FACILITY[f]).join("・") })
    if (tile?.feature === "Ruins") rows.push({ label: "遺跡", value: tile.ruinsExplored ? "探索済み" : "未探索" })
  }
  const unit = unitAt(game, tileId)
  if (unit === undefined) rows.push({ label: "部隊", value: "なし" })
  else {
    const state = unit.newlyRecruited ? "今ターン徴兵（行動できない）" : unit.actedThisTurn ? "行動済" : "未行動"
    rows.push({ label: "部隊", value: `${unit.id}（勢力${unit.owner}、HP${unit.hp}、移動力${unit.mp}、${state}）` })
    if (terrain === "Sea") rows.push({ label: "海上", value: `部隊が海上にいる（${tile?.hasRoad === true ? "航路化済み。" : ""}進入には航海技術または航路テストが必要）` })
  }
  if (selectedUnitId !== null && Object.hasOwn(game.units, selectedUnitId) && getAvailableRangedTargets(game, selectedUnitId).includes(tileId)) {
    rows.push({ label: "長距離攻撃", value: `${selectedUnitId}から射撃できる（予測先制ダメージ${predictRangedDamage(game, selectedUnitId, tileId)}。進入なし）` })
  }
  return { title: `マス#${tileId}`, rows }
}

/** 選択を解除する（Esc）。 */
export function deselectUnit(state: AppState): AppState {
  return state.selectedUnitId === null && !state.recruiting
    ? state
    : { ...state, selectedUnitId: null, recruiting: false, hint: null, lastRejection: null }
}

function eventEntries(events: readonly GameEvent[]): LogEntry[] {
  return events.map((event) => ({
    tone: "event",
    turn: event.turn,
    player: "player" in event ? event.player : "owner" in event ? event.owner : null,
    text: formatEventMessage(event),
  }))
}

/** エンジンの結果を取り込む。拒否なら状態は進めず、理由を表示用に持つ。 */
function applyResult(state: AppState, result: CommandResult): AppState {
  if (!result.ok) {
    const text = formatCommandRejection(result.reason, result.detail)
    const entry: LogEntry = { tone: "rejection", turn: state.game.turn, player: state.game.activePlayer, text }
    return { ...state, lastRejection: text, hint: null, log: [...state.log, entry] }
  }
  return {
    ...state,
    game: result.state,
    log: [...state.log, ...eventEntries(result.events)],
    lastRejection: null,
    hint: null,
  }
}

/** 行動の後、部隊が生存し移動力が残っていれば選択を保つ。 */
function keepSelection(game: EngineState, unitId: UnitId): UnitId | null {
  const unit = game.units[unitId]
  return game.status === "Playing" && unit.hp > 0 && unit.mp > 0 ? unitId : null
}

/** クリック・Enter・Space によるマスの操作。 */
export function clickOrActivateTile(state: AppState, tileId: TileId): AppState {
  const moved: AppState = { ...state, cursorTile: tileId }
  const { game } = state
  if (game.status === "Finished") {
    return { ...moved, selectedUnitId: null, recruiting: false, lastRejection: null, hint: { kind: "Locked" } }
  }

  // 徴兵の配置先を選んでいる間は、マスの操作を配置として扱う。
  if (state.recruiting) {
    if (!state.uncheckedMode && !getAvailableRecruitTiles(game).includes(tileId)) {
      return { ...moved, lastRejection: null, hint: { kind: "RecruitNotCandidate", tile: tileId } }
    }
    return { ...applyResult(moved, recruitUnit(game, tileId)), recruiting: false }
  }

  const occupant = unitAt(game, tileId)
  const ownOccupant = occupant !== undefined && occupant.owner === game.activePlayer ? occupant : undefined
  const selectedId = state.selectedUnitId

  if (selectedId === null) {
    if (ownOccupant !== undefined) return { ...moved, selectedUnitId: ownOccupant.id, lastRejection: null, hint: null }
    if (state.uncheckedMode && occupant !== undefined) {
      // 手番外の部隊を動かそうとした扱いにして、エンジンの拒否文言を確かめる。
      return applyResult(moved, stepUnit(game, occupant.id, tileId))
    }
    const hint: UiHint = occupant === undefined ? { kind: "NoUnitAtTile", tile: tileId } : { kind: "SelectOwnUnit" }
    return { ...moved, lastRejection: null, hint }
  }

  const selected = game.units[selectedId]
  if (tileId === selected.pos) return { ...moved, selectedUnitId: null, lastRejection: null, hint: null }
  if (ownOccupant !== undefined) return { ...moved, selectedUnitId: ownOccupant.id, lastRejection: null, hint: null }

  const isAttack = occupant !== undefined && occupant.owner !== game.activePlayer
  // 敵のマスは、隣接なら近接、距離2などなら長距離。通常モードは候補にあるものだけ、無制限モードは隣接以外を長距離として試す。
  const ranged = isAttack && (state.uncheckedMode ? !game.board.graph.neighbors(selected.pos).includes(tileId) : getAvailableRangedTargets(game, selectedId).includes(tileId))
  if (!state.uncheckedMode) {
    const candidates = ranged ? [tileId] : isAttack ? getAvailableAttacks(game, selectedId) : getAvailableMoves(game, selectedId)
    if (!candidates.includes(tileId)) return { ...moved, lastRejection: null, hint: { kind: "NotReachable", tile: tileId } }
  }
  const command = ranged
    ? rangedAttackUnit(game, selectedId, tileId)
    : isAttack
      ? attackUnit(game, selectedId, tileId)
      : stepUnit(game, selectedId, tileId)
  const next = applyResult(moved, command)
  return next.game === game ? next : { ...next, selectedUnitId: keepSelection(next.game, selectedId) }
}

/** 決着したら選択と徴兵選択待ちを外す。 */
function settle(next: AppState): AppState {
  return next.game.status === "Finished" ? { ...next, selectedUnitId: null, recruiting: false } : next
}

/** 技術の解禁（行動枠は使わない）。結果の判定はエンジンに任せる。中世で科学勝利になれば決着する。 */
export function unlockTechForActivePlayer(state: AppState, tech: TechId): AppState {
  return settle(applyResult(state, unlockTech(state.game, tech)))
}

/** 追加研究（行動枠1と資金を使い、科学を得る。ファンブルは半減）。 */
export function triggerAdditionalResearch(state: AppState): AppState {
  return settle(applyResult(state, additionalResearch(state.game)))
}

/** 手番終了。次の手番の最初の部隊へカーソルを移す。 */
export function endCurrentTurn(state: AppState): AppState {
  if (state.game.status === "Finished") return state
  const next = applyResult(state, endPlayerTurn(state.game))
  if (next.game === state.game) return next
  return { ...next, selectedUnitId: null, recruiting: false, cursorTile: firstUnitTile(next.game, state.cursorTile) }
}

/** 建設する部隊: 選択中の部隊。無制限モードでは、カーソル上の部隊、なければ手番の先頭の生存部隊。 */
function buildTarget(state: AppState): UnitId | null {
  if (state.selectedUnitId !== null) return state.selectedUnitId
  if (!state.uncheckedMode) return null
  const underCursor = unitAt(state.game, state.cursorTile)
  if (underCursor !== undefined) return underCursor.id
  const { game } = state
  return sortedUnitIds(game.units).find((id) => game.units[id].owner === game.activePlayer && game.units[id].hp > 0) ?? null
}

/** 施設の建設（D-08）。結果の判定はエンジンに任せ、画面は対象の部隊を決めて渡すだけ。 */
export function buildFacilityForSelection(state: AppState, facility: FacilityType): AppState {
  const { game } = state
  if (game.status === "Finished") return { ...state, selectedUnitId: null, recruiting: false, lastRejection: null, hint: { kind: "Locked" } }
  const unitId = buildTarget(state)
  if (unitId === null) return { ...state, recruiting: false, lastRejection: null, hint: { kind: "BuildNeedUnit" } }
  const next = applyResult({ ...state, recruiting: false }, buildFacility(game, unitId, facility))
  return next.game === game ? next : { ...next, selectedUnitId: keepSelection(next.game, unitId) }
}

/**
 * 徴兵（D-09）。候補が0または1マスなら即実行（0マスは不発）。2マス以上なら配置先の選択待ちにし、
 * 選択待ちでもう一度押すと先頭候補（首都優先）へ配置する。
 */
export function triggerRecruit(state: AppState): AppState {
  const { game } = state
  if (game.status === "Finished") return { ...state, selectedUnitId: null, recruiting: false, lastRejection: null, hint: { kind: "Locked" } }
  const candidates = getAvailableRecruitTiles(game)
  if (candidates.length >= 2 && !state.recruiting) {
    return { ...state, recruiting: true, lastRejection: null, hint: { kind: "RecruitChoose", tiles: candidates } }
  }
  return { ...applyResult(state, recruitUnit(game, candidates[0])), recruiting: false }
}

export interface KeyResult {
  readonly state: AppState
  readonly handled: boolean
}

/**
 * キー入力を盤面の操作へ反映する。DOM から切り離したハンドラ本体。
 * tagName はフォーカス中の要素のタグ名。フォーム要素の入力は奪わない。
 * focusedTileId は DOM フォーカスのある盤面マス（なければ null で、state.cursorTile を起点にする）。
 */
export function applyBoardKey(state: AppState, key: string, tagName?: string, focusedTileId: TileId | null = null): KeyResult {
  const action = interpretBoardKey(tagName, key)
  if (action === null) return { state, handled: false }
  // 盤面のマスに DOM フォーカスがあるときは、カーソルをそのマスへ合わせてから操作する（Tab 移動との不一致を防ぐ）。
  const origin: AppState = focusedTileId === null ? state : { ...state, cursorTile: focusedTileId }
  switch (action.kind) {
    case "Move":
      return { state: moveCursor(origin, action.direction), handled: true }
    case "Activate":
      return { state: clickOrActivateTile(origin, origin.cursorTile), handled: true }
    case "Deselect":
      return { state: deselectUnit(state), handled: true }
  }
}

/** 経済勝利の進捗（接続領土と所持資金が、それぞれ必要数にどこまで届いたか）。 */
export interface EconomyProgress {
  readonly connected: number
  readonly connectedTarget: number
  readonly treasury: number
  readonly treasuryTarget: number
  /** 両方の条件を満たしている。 */
  readonly achieved: boolean
}

/** 勢力ごとの状態パネルの内容（M3）。数値はすべて src/core の公開関数と状態から求め、ここでは再実装しない。 */
export interface EconomyHudRow {
  readonly player: PlayerId
  readonly treasury: number
  /** 接続した自領の陸マス数。 */
  readonly connectedTiles: number
  /** 飛び地の陸マス数。 */
  readonly enclaveTiles: number
  readonly defeatedEnemies: number
  /** 科学（M4a-07）。 */
  readonly science: number
  /** 解禁済みの技術（TECH_IDS の順）。 */
  readonly unlockedTechs: readonly TechId[]
  /** 領有する陸マスの施設の数。 */
  readonly facilities: number
  /** 探索した遺跡の数。 */
  readonly exploredRuins: number
  /** 今の手番の行動枠の上限と残り（手番側の勢力に意味がある）。 */
  readonly maxSlotsThisTurn: number
  readonly remainingSlots: number
  /** 決定論 RNG（会心判定）の初期シード。 */
  readonly rngSeed: number
  readonly progress: EconomyProgress
  /** 進行中は見込み、決着後は決着時の確定値。 */
  readonly vp: VpBreakdown
}

export interface EconomyHud {
  readonly rows: Readonly<Record<PlayerId, EconomyHudRow>>
  /** true なら vp は決着時の確定値。 */
  readonly final: boolean
  /** 手番の勢力（行動枠はこの勢力にだけ意味がある）。 */
  readonly activePlayer: PlayerId
}

/** 資金・接続/飛び地・経済勝利進捗・撃破数・VP 内訳の表示用データ。状態は読むだけ。 */
export function buildEconomyHud(game: EngineState): EconomyHud {
  const vp = game.vpBreakdown ?? computeVpBreakdown(game.tiles, game.connectedTiles, game.treasury, game.defeatedEnemyCount, game.config, game)
  const row = (player: PlayerId): EconomyHudRow => {
    const { connected, enclave } = countConnectedAndEnclave(game.tiles, game.connectedTiles[player], player)
    const progress: EconomyProgress = {
      connected: game.connectedTiles[player].length,
      connectedTarget: game.config.economicVictoryTiles,
      treasury: game.treasury[player],
      treasuryTarget: game.config.economicVictoryTreasury,
      achieved:
        game.connectedTiles[player].length >= game.config.economicVictoryTiles &&
        game.treasury[player] >= game.config.economicVictoryTreasury,
    }
    return {
      player,
      treasury: game.treasury[player],
      connectedTiles: connected,
      enclaveTiles: enclave,
      defeatedEnemies: game.defeatedEnemyCount[player],
      science: game.science[player],
      unlockedTechs: game.techs[player],
      facilities: countOwnedFacilities(game.tiles, player),
      exploredRuins: game.exploredRuinsCount[player],
      maxSlotsThisTurn: game.maxSlotsThisTurn,
      remainingSlots: game.remainingSlots,
      rngSeed: game.config.rngSeed,
      progress,
      vp: vp[player],
    }
  }
  return { rows: { A: row("A"), B: row("B") }, final: game.vpBreakdown !== null, activePlayer: game.activePlayer }
}
