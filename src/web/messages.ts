// 画面に出す文言をここに集約する（T04 厳守ルール3）。
// 文体は「事実だけを短く」。用語は docs/glossary.md に従う。他のファイルに文言ロジックを散らさない。
import type { PlayerPlotRejection } from "../core/engine.ts"
import type { EngineState } from "../core/engine.ts"
import type { ConflictResolvedEvent, DefeatCause, GameEvent, MoveKindTag, SlotStepSummary } from "../core/events.ts"
import type { PlayerId, Phase, PlotRejectionReason, SkipReason, SlotCommand, TileId, UnitId, Winner } from "../core/types.ts"
import { countTerritory } from "../core/victory.ts"
import type { InputHint } from "./plot-input.ts"

/** 想定外の値が来たら実行時にも例外にする。switch の網羅を型で保証するために使う。 */
export function assertNever(value: never): never {
  throw new Error(`未対応の値: ${JSON.stringify(value)}`)
}

export const formatPlayer = (player: PlayerId): string => `勢力${player}`
export const formatTile = (tile: TileId): string => `マス${tile}`

/** 出発元がわかれば「マス1→2→3」、わからなければ「経路 マス2→3」。 */
export function formatRoute(start: TileId | undefined, path: readonly TileId[]): string {
  if (start === undefined) return path.length === 0 ? "経路なし" : `経路 マス${path.join("→")}`
  return `マス${[start, ...path].join("→")}`
}

const SKIP_REASON_TEXT: Readonly<Record<SkipReason, string>> = {
  NotOwnUnit: "自勢力の部隊ではない",
  UnitDead: "部隊が消滅している",
  AlreadyActed: "今ターンは既に行動済み",
  InvalidPath: "経路が無効",
  FriendAtDestination: "到着マスに味方部隊がいる",
  EnemyOnWaypoint: "途中マスに敵部隊がいる（枠開始時の位置で判定）",
}

/** 予約の失効理由（D-02）。 */
export function formatSkipReason(reason: SkipReason): string {
  switch (reason) {
    case "NotOwnUnit":
    case "UnitDead":
    case "AlreadyActed":
    case "InvalidPath":
    case "FriendAtDestination":
    case "EnemyOnWaypoint":
      return SKIP_REASON_TEXT[reason]
    default:
      return assertNever(reason)
  }
}

const PLOT_REJECTION_TEXT: Readonly<Record<PlotRejectionReason, string>> = {
  GameFinished: "決着済みのため予約できない",
  WrongPhase: "予約できるフェーズではない（予約はプロット中だけ）",
  WrongSlotCount: "行動枠の数と予約の枠数が合わない",
  DuplicateUnitInTurn: "同じ部隊を1ターンに2回以上予約している（1部隊1ターン1コマンド）",
  NotOwnUnit: "自勢力の部隊ではない",
  UnitDead: "消滅した部隊は予約できない",
  InvalidPathLength: "経路の長さが不正（1〜2マス）",
  NonAdjacentStep: "隣接していないマスへの移動",
  ImpassableTerrain: "進入できない地形（山、または海）",
  RoundTripPath: "出発元へ戻る経路は不可（往復）",
  InvalidTileId: "盤面にないマスが含まれる",
}

/** 予約の拒否理由。detail は開発者向けの事実の補足として括弧で添える。 */
export function formatPlotRejection(rejection: PlayerPlotRejection): string {
  const { player, reason, detail } = rejection
  let text: string
  switch (reason) {
    case "GameFinished":
    case "WrongPhase":
    case "WrongSlotCount":
    case "DuplicateUnitInTurn":
    case "NotOwnUnit":
    case "UnitDead":
    case "InvalidPathLength":
    case "NonAdjacentStep":
    case "ImpassableTerrain":
    case "RoundTripPath":
    case "InvalidTileId":
      text = PLOT_REJECTION_TEXT[reason]
      break
    default:
      return assertNever(reason)
  }
  const suffix = detail === undefined || detail === "" ? "" : `（${detail}）`
  return `予約を拒否: ${formatPlayer(player)} — ${text}${suffix}`
}

/** 決着の表示。時間切れは勝敗を出さない（D-12）。 */
export function formatWinner(winner: Winner): string {
  switch (winner) {
    case "NoWinner":
      return "未決着"
    case "WinnerA":
      return "勢力Aの勝利（首都陥落）"
    case "WinnerB":
      return "勢力Bの勝利（首都陥落）"
    case "Draw":
      return "引き分け（両首都が同時に陥落）"
    case "TimeUp":
      return "時間切れ（勝敗なし）"
    default:
      return assertNever(winner)
  }
}

const DEFEAT_CAUSE_TEXT = (cause: DefeatCause): string => {
  switch (cause) {
    case "Conflict":
      return "同着競合・すれ違いの同時ダメージ"
    case "MeleeFirstStrike":
      return "近接戦闘の先制ダメージ"
    case "MeleeCounter":
      return "近接戦闘の反撃ダメージ"
    default:
      return assertNever(cause)
  }
}

const MOVE_KIND_TEXT = (kind: MoveKindTag): string => {
  switch (kind) {
    case "Uncontested":
      return "無競合"
    case "DependentVacated":
      return "敵が空けたマスへ進入"
    default:
      return assertNever(kind)
  }
}

interface RouteInfo {
  readonly start: TileId
  readonly path: readonly TileId[]
}

/** 枠の要約から、部隊の予約経路（出発元つき）を引く。 */
function findRoute(summary: SlotStepSummary | undefined, unitId: UnitId): RouteInfo | undefined {
  if (summary === undefined) return undefined
  const unit = summary.lastPreSlotUnits[unitId]
  if (unit === undefined) return undefined
  for (const command of Object.values(summary.lastCommands) as SlotCommand[]) {
    if (command.type === "Move" && command.unitId === unitId) return { start: unit.pos, path: command.path }
  }
  return undefined
}

const lastOf = (path: readonly TileId[]): TileId | undefined => path[path.length - 1]

function formatConflict(event: ConflictResolvedEvent, summary: SlotStepSummary | undefined): string {
  const [first, second] = event.unitIds
  const routes = event.unitIds.map((id) => ({ id, route: findRoute(summary, id) }))
  const describe = (id: UnitId, route: RouteInfo | undefined): string =>
    route === undefined ? id : `${id}（${formatRoute(route.start, route.path)}）`
  const names = routes.map(({ id, route }) => describe(id, route))

  let head: string
  if (event.conflictType === "SameDestination") {
    head = `同着競合: ${names.join("と")}が${formatTile(event.targetTile)}へ同時に進入しようとした`
  } else {
    const [r1, r2] = routes.map(({ route }) => route)
    let kind = ""
    if (r1 !== undefined && r2 !== undefined) {
      const isSwap = lastOf(r1.path) === r2.start && lastOf(r2.path) === r1.start
      kind = isSwap ? "（位置の交換）" : "（同じ辺の逆向き通行）"
    }
    head = `正面すれ違い${kind}: ${names.join("と")}が正面で衝突`
  }

  const winner = event.winnerUnitId
  let result: string
  switch (event.outcome) {
    case "BothPushedBack":
      result = "双方とも生存し、押し戻し。それぞれ出発元に戻る。通行回数は変わらない"
      break
    case "SoleSurvivorEntered":
      result = `${winner ?? "勝者"}のみ生存し、${formatTile(event.targetTile)}へ進入`
      break
    case "SoleSurvivorBlockedByD11":
      result =
        `${winner ?? "勝者"}のみ生存。行き先の${formatTile(event.targetTile)}に` +
        `${event.blockedByUnitId ?? "第三の部隊"}が残っているため出発元に残る（D-11）。通行回数は変わらない`
      break
    case "MutualKill":
      result = "相打ち。双方とも消滅。領有・通行回数は変わらない"
      break
    default:
      return assertNever(event.outcome)
  }

  const damage = [first, second]
    .filter((id): id is UnitId => id !== undefined)
    .map((id) => `${id} ${event.damageDealt[id] ?? 0}`)
    .join(" / ")
  return `${head}。${result}。与えたダメージ: ${damage}`
}

/**
 * 1つのイベントを事実だけの短い文にする。
 * summary は同じ枠の SlotResolved の要約。あれば、競合の経路（交換か同じ辺の逆向きか）や失効した予約の出発元を補う。
 */
export function formatEventMessage(event: GameEvent, summary?: SlotStepSummary): string {
  switch (event.kind) {
    case "CommandSkipped": {
      const start = summary?.lastPreSlotUnits[event.unitId]?.pos
      return (
        `予約の失効: ${formatPlayer(event.player)}の${event.unitId}（${formatRoute(start, event.path)}）` +
        ` — 理由: ${formatSkipReason(event.reason)}`
      )
    }
    case "ConflictResolved":
      return formatConflict(event, summary)
    case "MeleeResolved": {
      const lead = event.isSecondCombatD13 ? "第2戦闘（D-13、第1戦闘後の残HPで解決）: " : ""
      const attack =
        `近接戦闘: 攻撃側${event.attackerId}が防衛側${event.defenderId}のいる${formatTile(event.targetTile)}へ攻撃。` +
        `先制ダメージ${event.attackerDamageDealt}。`
      let outcome: string
      if (event.defenderDied) {
        outcome = `反撃なし（${event.defenderId}が撃破された）。`
        outcome += event.attackerEntered ? `${event.attackerId}が${formatTile(event.targetTile)}へ進入` : "進入なし"
      } else {
        outcome = `反撃ダメージ${event.defenderCounterDamage}。`
        outcome += event.attackerDied
          ? `${event.attackerId}が撃破された`
          : `双方生存。${event.attackerId}は進入できず元のマスに戻る`
      }
      return `${lead}${attack}${outcome}`
    }
    case "MoveResolved":
      return (
        `移動: ${event.unitId}（${formatPlayer(event.owner)}）が${formatRoute(event.from, event.path)}へ進入` +
        `（${MOVE_KIND_TEXT(event.kindTag)}）`
      )
    case "TrafficIncremented":
      return `通行回数: ${formatTile(event.tileId)}が${event.newTraffic}回（${event.causedByUnitId}の通行）`
    case "RoadBuilt":
      return `道路化: ${formatTile(event.tileId)}が道路になった（通行回数${event.newTraffic}）`
    case "TileClaimed":
      return event.captured
        ? `占領: ${formatPlayer(event.newOwner)}が${formatTile(event.tileId)}を領有（${
            event.previousOwner === null ? "中立" : formatPlayer(event.previousOwner)
          }の領有から奪取）`
        : `開拓: ${formatPlayer(event.newOwner)}が${formatTile(event.tileId)}を領有（中立から）`
    case "UnitDefeated":
      return (
        `撃破: ${event.unitId}（${formatPlayer(event.owner)}）が${formatTile(event.atTile)}で消滅` +
        `（原因: ${DEFEAT_CAUSE_TEXT(event.cause)}）`
      )
    case "CapitalCaptured":
      return (
        `首都陥落: ${formatPlayer(event.capitalOf)}の首都（${formatTile(event.tileId)}）を` +
        `${formatPlayer(event.capturedBy)}が占領`
      )
    case "SlotResolved": {
      const s = event.summary
      return (
        `枠${event.slot}の解決完了（進入${s.settledMoves.length}件、失効${s.skippedCommands.length}件、` +
        `近接${s.meleeCount}回）`
      )
    }
    case "TurnEnded":
      return event.timedOut || event.nextTurn === null
        ? `ターン${event.turn}終了。最終ターンのため時間切れ`
        : `ターン${event.turn}終了。ターン${event.nextTurn}へ進む`
    case "GameFinished":
      return (
        `決着: ${formatWinner(event.winner)}。領土数 A:${event.territoryCounts.A} / B:${event.territoryCounts.B}` +
        (event.winner === "TimeUp" ? "（D-12: 勝敗は出さない）" : "")
      )
    default:
      return assertNever(event)
  }
}

/** 予約入力で受け付けなかった理由や、次の操作の案内。 */
export function formatInputHint(hint: InputHint): string {
  switch (hint.kind) {
    case "NotPlotting":
      return "予約入力のフェーズではないため、予約は変更できない"
    case "NoActiveSlot":
      return "先に枠を選ぶ（または部隊のいるマスをクリックする）"
    case "SelectUnitFirst":
      return "先に部隊のいるマスをクリックして、動かす部隊を選ぶ"
    case "NotOwnUnit":
      return `${hint.unitId}は${formatPlayer(hint.player)}の枠では選べない（自勢力の部隊ではない）`
    case "UnitAlreadyAssigned":
      return `${hint.unitId}は枠${hint.slot}に予約済み（1部隊1ターン1コマンド）`
    case "NotAdjacent":
      return `${formatTile(hint.tile)}は直前のマスと隣接していない`
    case "Impassable":
      return `${formatTile(hint.tile)}は進入できない地形（海または山）`
    case "RoundTrip":
      return `${formatTile(hint.tile)}は出発元へ戻る経路になるため入れられない（往復は不可）`
    case "PathFull":
      return "経路は最大の長さに達しているため、これ以上は足せない"
    case "NoEmptySlot":
      return `${formatPlayer(hint.player)}に空き枠がない。枠をクリアしてから選ぶ`
    default:
      return assertNever(hint)
  }
}

/** 画面の操作の記録（盤面の選択ややり直し、予約の確定）。 */
export type SystemMessage =
  | { readonly kind: "BoardSelected"; readonly label: string }
  | { readonly kind: "GameRestarted"; readonly label: string }
  | { readonly kind: "PlotsConfirmed" }

export function formatSystemMessage(message: SystemMessage): string {
  switch (message.kind) {
    case "BoardSelected":
      return `盤面「${message.label}」を選んだ。最初から始める`
    case "GameRestarted":
      return `盤面「${message.label}」を最初からやり直し`
    case "PlotsConfirmed":
      return "両勢力の予約を確定した。枠1から1枠ずつ解決する"
    default:
      return assertNever(message)
  }
}

function formatPhase(phase: Phase, slot: number): string {
  switch (phase) {
    case "Plotting":
      return "予約入力"
    case "ResolvingSlot":
      return `枠${slot}の解決待ち`
    case "EndingTurn":
      return "ターン終了待ち"
    case "GameOver":
      return "決着済み"
    default:
      return assertNever(phase)
  }
}

/** 画面上部の1行表示: ターン・フェーズ・枠・決着・領土数。 */
export function formatGameStatusSummary(state: EngineState): string {
  const territory = countTerritory(state.tiles)
  const decision = state.status === "Finished" ? `決着: ${formatWinner(state.winner)}` : "決着: なし"
  return (
    `ターン${state.turn}/${state.context.config.maxTurns} ｜ ${formatPhase(state.phase, state.slot)} ｜ ` +
    `${decision} ｜ 領土数 A:${territory.A} B:${territory.B}`
  )
}

/** 作業後メモ（§3.3 完成条件5）。入力欄の内容。 */
export interface WorkMemo {
  /** 作ったもの。 */
  readonly made: string
  /** ペインと具体的な場面。 */
  readonly pain: string
  /** 試した改善。 */
  readonly tried: string
  /** 結果または次回確認すること。 */
  readonly result: string
}

export const EMPTY_MEMO: WorkMemo = Object.freeze({ made: "", pain: "", tried: "", result: "" })

export const MEMO_FIELDS: readonly { readonly key: keyof WorkMemo; readonly label: string }[] = [
  { key: "made", label: "作ったもの" },
  { key: "pain", label: "ペインと具体的な場面" },
  { key: "tried", label: "試した改善" },
  { key: "result", label: "結果または次回確認すること" },
]

/** 作業後メモを、コピーして貼れる Markdown にまとめる。未記入の欄は「（未記入）」。 */
export function formatMemoMarkdown(memo: WorkMemo): string {
  const sections = MEMO_FIELDS.map(({ key, label }) => {
    const body = memo[key].trim()
    return `### ${label}\n${body === "" ? "（未記入）" : body.replace(/[ \t]+$/gm, "")}\n`
  })
  return `## 作業後メモ\n\n${sections.join("\n")}`
}

/** 予約パネルの1枠の表示。待機、または「部隊: 出発元→経路」。 */
export function formatSlotCommand(command: SlotCommand, start?: TileId): string {
  switch (command.type) {
    case "NoCommand":
      return "待機"
    case "Move":
      return `${command.unitId}: ${formatRoute(start, command.path)}`
    default:
      return assertNever(command)
  }
}

/** 「勢力A 枠1」。予約パネルの見出し。 */
export const formatSlotLabel = (player: PlayerId, slot: number): string => `${formatPlayer(player)} 枠${slot}`

/** 解決ログの見出し。枠に属さない記録はターンだけ。 */
export const formatLogLabel = (turn: number, slot: number | null): string =>
  slot === null ? `ターン${turn}` : `ターン${turn} 枠${slot}`
