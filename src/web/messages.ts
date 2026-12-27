// 画面に出す文言をここに集約する。文体は「事実だけを短く」。用語は docs/glossary.md に従う。
// 他のファイルに文言ロジックを散らさない。
import { CIV_ABILITY_BY_ID, isCivAbilityId } from "../core/civ-abilities.ts"
import type { GameEvent, UnitDefeatedEvent } from "../core/events.ts"
import { getEconomicVictoryTreasury } from "../core/engine.ts"
import type { EngineState, ResourceVariant } from "../core/engine.ts"
import type { BoardZoom } from "./controller.ts"
import { factionSources } from "../core/effect-sources.ts"
import type { BreakdownEntry, EffectSource, EffectSpec, FactionEmblem } from "../core/effects.ts"
import { projectObservation } from "../core/observation.ts"
import type { ObservationViewer, PlayerObservation } from "../core/observation.ts"
import { ISLAND_FLAVORS, getIslandFlavor, isFlavorIslandId } from "./flavors/index.ts"
import { RUINS_FLAVOR } from "./flavor.ts"
import type { RuinsFlavor } from "./flavor.ts"
import { CLASSIC_RUINS_OPTION_ID, getRuinsRewardPool } from "../core/ruins.ts"
import type {
  CommandRejectionReason,
  FacilityType,
  ObjectiveEvaluationTiming,
  PendingObjectiveChoice,
  PendingRuinsChoice,
  PlayerId,
  RuinsRewardOption,
  TechId,
  TileId,
  VictoryReason,
  VpBreakdown,
  Winner,
} from "../core/types.ts"
import { PLAYER_IDS } from "../core/types.ts"

/** 遺跡報酬IDの日本語名称。全島のフレーバー（tribeTitle）と旧プール（tribe_*）を網羅する。 */
export const RUINS_REWARD_LABELS: Readonly<Record<string, string>> = Object.fromEntries([
  ...Object.values(ISLAND_FLAVORS).flatMap((island) => Object.entries(island.ruins).map(([id, f]) => [id, f.tribeTitle] as const)),
  ...Object.entries(RUINS_FLAVOR).map(([id, f]) => [id, f.tribeTitle] as const),
  ...getRuinsRewardPool({ ruinsExploreTreasury: 0, ruinsExploreScience: 0, ruinsTribePoolEnabled: true }).map((o) => [o.id, o.label] as const),
  [CLASSIC_RUINS_OPTION_ID, "古代の遺物"],
])

/** 遺跡報酬IDのフレーバー（島指定を優先 → 全島 → 旧辞書）。 */
export function resolveRuinsFlavor(rewardId: string, islandId?: string | null): RuinsFlavor | undefined {
  if (isFlavorIslandId(islandId) && Object.hasOwn(getIslandFlavor(islandId).ruins, rewardId)) return getIslandFlavor(islandId).ruins[rewardId]
  for (const island of Object.values(ISLAND_FLAVORS)) {
    if (Object.hasOwn(island.ruins, rewardId)) return island.ruins[rewardId]
  }
  return Object.hasOwn(RUINS_FLAVOR, rewardId) ? RUINS_FLAVOR[rewardId] : undefined
}

/** 遺跡候補の表示名。labelKey（`xxx.ruins.yyy`）や生の rewardId は返さない。 */
export function formatRuinsOptionLabel(option: { readonly id: string; readonly label: string }, islandId?: string | null): string {
  if (option.label !== "" && !option.label.includes(".")) return option.label
  return (
    resolveRuinsFlavor(option.id, islandId)?.tribeTitle ??
    (Object.hasOwn(RUINS_REWARD_LABELS, option.id) ? RUINS_REWARD_LABELS[option.id] : undefined) ??
    "遺跡の恵み"
  )
}

/** 想定外の値が来たら実行時にも例外にする。switch の網羅を型で保証するために使う。 */
export function assertNever(value: never): never {
  throw new Error(`未対応の値: ${JSON.stringify(value)}`)
}

/** 遺跡報酬の候補の効果の文（例: 資金 +4・科学 +4）。戦支度有効時は回復枠に満タン時効果も添える。 */
export function formatRuinsOptionEffects(
  option: RuinsRewardOption,
  warPrepBonus = 0,
  unitIsFullHp?: boolean,
): string {
  const parts: string[] = []
  const { treasury = 0, science = 0, heal = 0 } = option.effects
  if (treasury > 0) parts.push(`資金 +${treasury}`)
  if (science > 0) parts.push(`科学 +${science}`)
  if (heal > 0) {
    if (warPrepBonus > 0) {
      parts.push(
        unitIsFullHp === true
          ? `戦支度（満タンのため次攻撃+${warPrepBonus}）`
          : `戦支度（負傷時 HP+${heal} / 満タン時 次攻撃+${warPrepBonus}）`,
      )
    } else {
      parts.push(`回復 +${heal}`)
    }
  }
  return parts.length === 0 ? "効果なし" : parts.join("・")
}

/** 選択待ちの遺跡の案内文（どの部隊がどの遺跡マスで探索したか）。 */
export function formatRuinsChoicePrompt(pending: PendingRuinsChoice, player: PlayerId): string {
  return `${formatPlayer(player)}の${pending.unitId}が${formatTile(pending.tileId)}の遺跡を探索した。報酬を1つ選ぶ（行動枠は使わない）`
}

/** 選択待ちのお題の案内文。 */
export function formatObjectiveChoicePrompt(pending: PendingObjectiveChoice): string {
  return `${formatPlayer(pending.player)}のお題を${pending.candidates.length}枚から1枚選ぶ（行動枠は使わない。選ばなかった1枚は相手に見せず捨てる）`
}

/** お題の判定タイミングの表示名。 */
export function formatObjectiveTimingLabel(timing: ObjectiveEvaluationTiming): string {
  return timing === "once" ? "途中達成で確定" : "決着時に判定"
}

export const formatPlayer =(player: PlayerId): string => `勢力${player}`
export const formatTile = (tile: TileId): string => `マス${tile}`

const REJECTION_TEXT: Readonly<Record<CommandRejectionReason, string>> = {
  GameFinished: "決着済みのため操作できない",
  WrongPhase: "操作できるフェーズではない",
  NotOwnUnit: "手番の勢力の部隊ではない",
  UnitDefeated: "消滅した部隊は操作できない",
  NoActionSlot: "行動枠が残っていない",
  NoMovementPoints: "移動力が残っていない",
  AlreadyAttacked: "この手番に攻撃済み（攻撃で移動力を使い切る）",
  InvalidTileId: "盤面にないマス",
  NotAdjacent: "隣接していないマス",
  ImpassableTerrain: "進入できない地形（海または山）",
  FriendlyOccupied: "味方の部隊がいるマス",
  EnemyOccupied: "敵の部隊がいるマス（移動ではなく攻撃）",
  NoEnemyAtTarget: "攻撃先に敵がいない",
  RevisitInSameTurn: "この手番に訪問済みのマス（往復は不可）",
  MovedBeforeBuild: "歩く前の部隊だけが建設できる",
  NotOwnedLandForBuild: "自国の陸マスでないため建設できない",
  FacilityAlreadyBuilt: "同じ種類の施設が建設済み",
  InsufficientTreasury: "所持資金が足りない",
  InvalidRecruitTile: "徴兵できないマス",
  NewlyRecruited: "徴兵されたばかりの部隊はこの手番に行動できない",
  TechDisabled: "技術が無効なルール設定",
  TechAlreadyUnlocked: "取得済みの技術",
  TechPrerequisiteNotMet: "前提技術が足りない",
  InsufficientScience: "科学が足りない",
  DefenseTechRequired: "防衛施設には戦闘技術が必要",
  RangedTechRequired: "長距離攻撃には戦闘技術が必要",
  MovedBeforeRangedAttack: "歩く前の部隊だけが長距離攻撃できる",
  NotInRangedRange: "長距離攻撃の射程（距離2）外",
  InvalidRuinsChoice: "選べない遺跡報酬の候補",
  InvalidObjectiveChoice: "選べないお題の候補",
}

/** 拒否理由の短い文言（docs/glossary.md の拒否理由の表と一致させる）。 */
export function formatRejectionReason(reason: CommandRejectionReason): string {
  switch (reason) {
    case "GameFinished":
    case "WrongPhase":
    case "NotOwnUnit":
    case "UnitDefeated":
    case "NoActionSlot":
    case "NoMovementPoints":
    case "AlreadyAttacked":
    case "InvalidTileId":
    case "NotAdjacent":
    case "ImpassableTerrain":
    case "FriendlyOccupied":
    case "EnemyOccupied":
    case "NoEnemyAtTarget":
    case "RevisitInSameTurn":
    case "MovedBeforeBuild":
    case "NotOwnedLandForBuild":
    case "FacilityAlreadyBuilt":
    case "InsufficientTreasury":
    case "InvalidRecruitTile":
    case "NewlyRecruited":
    case "TechDisabled":
    case "TechAlreadyUnlocked":
    case "TechPrerequisiteNotMet":
    case "InsufficientScience":
    case "DefenseTechRequired":
    case "RangedTechRequired":
    case "MovedBeforeRangedAttack":
    case "NotInRangedRange":
    case "InvalidRuinsChoice":
    case "InvalidObjectiveChoice":
      return REJECTION_TEXT[reason]
    default:
      return assertNever(reason)
  }
}

/** 画面とログに出す拒否文。detail は開発者向けの事実の補足として括弧で添える。 */
export function formatCommandRejection(reason: CommandRejectionReason, detail?: string): string {
  const suffix = detail === undefined || detail === "" ? "" : `（${detail}）`
  return `操作を拒否: ${formatRejectionReason(reason)}${suffix}`
}

/** 決着の表示（勝者だけ。理由は formatVictoryReason で添える）。 */
export function formatWinner(winner: Winner): string {
  switch (winner) {
    case "NoWinner":
      return "未決着"
    case "WinnerA":
      return "勢力Aの勝利"
    case "WinnerB":
      return "勢力Bの勝利"
    case "Draw":
      return "引き分け"
    default:
      return assertNever(winner)
  }
}

const FACILITY_TEXT = { Economic: "経済施設", Science: "科学施設", Defense: "防衛施設" } as const

/** 建設ボタンの文言。例: 経済施設(6)。費用は設定から渡す。 */
export function formatBuildButtonLabel(facility: FacilityType, cost: number): string {
  return `${FACILITY_TEXT[facility]}(${cost})`
}

/** 徴兵ボタンの文言。候補が複数なら候補数、候補がなく実行できるなら満杯（不発還元）を添える。 */
export function formatRecruitButtonLabel(cost: number, candidates: readonly TileId[], misfireReady: boolean): string {
  const note = candidates.length >= 2 ? `・候補${candidates.length}マス` : misfireReady ? "・満杯(不発還元)" : ""
  return `徴兵(${cost})${note}`
}

/** 徴兵ボタン近くの案内。配置先が満杯で押すと不発還元になるときだけ文を返し、そうでなければ空。 */
export function formatRecruitMisfireNote(misfireReady: boolean, treasuryBonus: number, scienceBonus: number): string {
  return misfireReady ? `配置先が満杯です（押すと費用0・行動枠1で資金+${treasuryBonus}・科学+${scienceBonus}の不発還元を得ます）` : ""
}

const TECH_TEXT = { Combat: "戦闘", Navigation: "航海", Domestic: "内政", Medieval: "中世" } as const satisfies Record<TechId, string>

/** 技術の日本語名（戦闘・航海・内政・中世）。 */
export function formatTechName(tech: TechId): string {
  if (!Object.hasOwn(TECH_TEXT, tech)) return assertNever(tech as never)
  return TECH_TEXT[tech]
}

const DEFEAT_CAUSE_TEXT = {
  MeleeFirstStrike: "近接戦闘の先制ダメージ",
  MeleeCounter: "近接戦闘の反撃ダメージ",
  RangedFirstStrike: "長距離先制ダメージ",
  RangedCounter: "防衛施設の長距離反撃ダメージ",
} as const satisfies Record<UnitDefeatedEvent["cause"], string>

/** 決着の理由。引き分けは「首都の同時陥落・経済の同時達成・VP の完全同点」のどれでも同じ理由にそろえる（M3-05）。 */
export function formatVictoryReason(reason: VictoryReason): string {
  switch (reason) {
    case "None":
      return ""
    case "CapitalFall":
      return "首都陥落"
    case "Draw":
      return "同時達成または完全同点"
    case "EconomicVictory":
      return "経済勝利"
    case "VpVictory":
      return "10ターン終了時の得点勝利"
    case "ScienceVictory":
      return "科学勝利"
    default:
      return assertNever(reason)
  }
}

/**
 * VP の内訳を1行にする。例: VP合計29（接続16・飛地2・資金7・撃破4）。
 * 施設・科学・遺跡（M4a）は非ゼロのときだけ追記し、ゼロなら M3 と同じ表記にそろえる。
 */
export function formatVpBreakdown(vp: VpBreakdown): string {
  const extras = [
    ...(vp.facilities !== 0 ? [`施設${vp.facilities}`] : []),
    ...(vp.science !== 0 ? [`科学${vp.science}`] : []),
    ...(vp.ruinsExplored !== 0 ? [`遺跡${vp.ruinsExplored}`] : []),
    ...(vp.techs !== 0 ? [`技術${vp.techs}`] : []),
    ...(vp.objectives !== undefined && vp.objectives !== 0 ? [`お題${vp.objectives}`] : []),
  ]
  const tail = extras.length === 0 ? "" : `・${extras.join("・")}`
  return `VP合計${vp.total}（接続${vp.connectedTiles}・飛地${vp.enclaveTiles}・資金${vp.treasury}・撃破${vp.defeatedEnemies}${tail}）`
}

/** VP の内訳を、ゼロの項目も含めてすべて並べる（状態パネル用）。お題有効時はお題も表示する。 */
export function formatVpBreakdownFull(vp: VpBreakdown): string {
  const objectiveTail = vp.objectives === undefined ? "" : `・お題${vp.objectives}`
  return (
    `VP合計${vp.total}（接続${vp.connectedTiles}・飛地${vp.enclaveTiles}・資金${vp.treasury}・撃破${vp.defeatedEnemies}` +
    `・施設${vp.facilities}・科学${vp.science}・遺跡${vp.ruinsExplored}・技術${vp.techs}${objectiveTail}）`
  )
}

/** 経済勝利の進捗。例: 接続 3 / 8・資金 12 / 36（excludeCaptured 時は「自力接続」）。 */
export function formatEconomyProgress(progress: {
  readonly connected: number
  readonly connectedTarget: number
  readonly treasury: number
  readonly treasuryTarget: number
  readonly excludeCaptured?: boolean
}): string {
  const prefix = progress.excludeCaptured === true ? "自力接続" : "接続"
  return `${prefix} ${progress.connected} / ${progress.connectedTarget}・資金 ${progress.treasury} / ${progress.treasuryTarget}`
}

/** B 手番末まとめ判定（roundEndVictory）での条件達成・判定待ち文言。 */
export function formatPendingRoundEndLabel(reason: "ScienceVictory" | "EconomicVictory", lockedIn?: boolean): string {
  if (reason === "ScienceVictory") return "科学勝利条件達成（B手番末待ち）"
  return lockedIn ? "経済勝利条件達成・ロックイン済（B手番末待ち）" : "経済勝利条件達成（B手番末待ち）"
}

/** 10ターン決着の決め手（VP合計 → 接続領土数 → 所持資金）。VP 勝利と VP 完全同点のときだけ書く。 */
function formatTieBreak(event: Extract<GameEvent, { readonly kind: "GameEnded" }>): string {
  const { vpBreakdown, connectedCounts, treasury } = event
  if (vpBreakdown === undefined) return ""
  if (event.victoryReason === "VpVictory") {
    if (vpBreakdown.A.total !== vpBreakdown.B.total) return "決め手: VP合計"
    if (connectedCounts !== undefined && connectedCounts.A !== connectedCounts.B) return "決め手: 接続領土数（VP同点）"
    return "決め手: 所持資金（VP・接続領土数が同点）"
  }
  if (event.victoryReason === "Draw" && vpBreakdown.A.total === vpBreakdown.B.total) {
    const sameConnected = connectedCounts === undefined || connectedCounts.A === connectedCounts.B
    const sameTreasury = treasury === undefined || treasury.A === treasury.B
    if (sameConnected && sameTreasury) return "完全同点（VP・接続領土数・所持資金がすべて同じ）"
  }
  return ""
}

function formatVpDetail(event: Extract<GameEvent, { readonly kind: "GameEnded" }>): string {
  const { vpBreakdown } = event
  if (vpBreakdown === undefined) return ""
  const tie = formatTieBreak(event)
  return `。内訳 A:${formatVpBreakdown(vpBreakdown.A)} / B:${formatVpBreakdown(vpBreakdown.B)}${tie === "" ? "" : `。${tie}`}`
}

/** 近接戦闘の会心・地形・施設の補正を、非ゼロのときだけ括弧書きにする。 */
function formatMeleeModifiers(event: Extract<GameEvent, { readonly kind: "MeleeCombatResolved" }>): string {
  const parts = [
    ...(event.isCritical === true ? ["会心"] : []),
    ...(event.hillBonus !== undefined && event.hillBonus !== 0 ? [`丘+${event.hillBonus}`] : []),
    ...(event.warPrepBonus !== undefined && event.warPrepBonus > 0 ? [`戦支度+${event.warPrepBonus}`] : []),
    ...(event.forestReduction !== undefined && event.forestReduction !== 0 ? [`森-${event.forestReduction}`] : []),
    ...(event.defenseReduction !== undefined && event.defenseReduction !== 0 ? [`防衛施設-${event.defenseReduction}`] : []),
  ]
  return parts.length === 0 ? "" : `（${parts.join("・")}）`
}

/** 科学の増分を、正のときだけ「、科学+n（科学m）」にする。 */
function formatScienceGain(amount: number | undefined, total: number | undefined): string {
  if (amount === undefined || amount <= 0) return ""
  return `、科学+${amount}${total === undefined ? "" : `（科学${total}）`}`
}

/** 1つのイベントを事実だけの短い文にする。 */
export function formatEventMessage(event: GameEvent): string {
  switch (event.kind) {
    case "UnitStepped":
      return (
        `移動: ${event.unitId}（${formatPlayer(event.owner)}）が${formatTile(event.from)}から` +
        `${formatTile(event.to)}へ1歩。通行回数${event.newTraffic}`
      )
    case "MeleeCombatResolved": {
      const attack =
        `近接戦闘: ${event.attackerId}が${formatTile(event.targetTile)}の${event.defenderId}を攻撃。` +
        `先制ダメージ${event.attackerDamageDealt}${formatMeleeModifiers(event)}。`
      if (event.defenderDied) {
        const enter = event.attackerEntered ? `${event.attackerId}が${formatTile(event.targetTile)}へ進入` : "進入なし"
        return `${attack}反撃なし（${event.defenderId}が撃破された）。${enter}`
      }
      const counter = `反撃ダメージ${event.defenderCounterDamage}。`
      return event.attackerDied
        ? `${attack}${counter}${event.attackerId}が撃破された`
        : `${attack}${counter}双方生存。${event.attackerId}は元のマスに残る`
    }
    case "RoadBuilt":
      return `道路化: ${formatTile(event.tileId)}が道路になった（通行回数${event.newTraffic}）`
    case "UnitDefeated":
      return (
        `撃破: ${event.unitId}（${formatPlayer(event.owner)}）が${formatTile(event.atTile)}で消滅` +
        `（原因: ${DEFEAT_CAUSE_TEXT[event.cause]}）`
      )
    case "TilesCapturedAtTurnEnd":
      return event.captured
        ? `占領: ${formatPlayer(event.player)}が${formatTile(event.tileId)}を領有（${
            event.previousOwner === null ? "中立" : formatPlayer(event.previousOwner)
          }の領有から奪取。${event.unitId}が滞在）`
        : `開拓: ${formatPlayer(event.player)}が${formatTile(event.tileId)}を領有（中立から。${event.unitId}が滞在）`
    case "FirstArrivalIncomeGranted":
      return `先着ボーナス: ${formatPlayer(event.player)}が${formatTile(event.tileId)}で+${event.amount}${formatScienceGain(event.scienceAmount, event.newScience)}（所持資金${event.newTreasury}。${event.unitId}が先着）`
    case "StableProductionCollected":
      return `安定生産: ${formatPlayer(event.player)}が接続${event.connectedCount}・飛び地${event.enclaveCount}から+${event.totalAmount}${formatScienceGain(event.scienceAmount, event.newScience)}（所持資金${event.newTreasury}）`
    case "UnitAutoHealed":
      return `自動回復: ${event.unitId}（${formatPlayer(event.owner)}）が${formatTile(event.tileId)}でHP+${event.amount}（HP${event.newHp}）`
    case "FacilityBuilt":
      return `建設: ${formatPlayer(event.player)}が${formatTile(event.tileId)}に${FACILITY_TEXT[event.facility]}（${event.unitId}。費用${event.cost}・所持資金${event.newTreasury}）`
    case "FacilityDestroyed":
      return `施設破壊: ${formatTile(event.tileId)}の${FACILITY_TEXT[event.facility]}が占領で破壊された（${formatPlayer(event.previousOwner)}→${formatPlayer(event.newOwner)}）`
    case "UnitRecruited":
      return `徴兵: ${formatPlayer(event.player)}が${formatTile(event.tileId)}に${event.unitId}を配置（費用${event.cost}・所持資金${event.newTreasury}）`
    case "RecruitMisfired":
      return `徴兵不発: ${formatPlayer(event.player)}の配置先がなく、資金+${event.treasuryBonus}・科学+${event.scienceBonus}（所持資金${event.newTreasury}・科学${event.newScience}）`
    case "RuinsExplored": {
      const rewardName =
        event.rewardId === undefined
          ? undefined
          : (Object.hasOwn(RUINS_REWARD_LABELS, event.rewardId)
              ? RUINS_REWARD_LABELS[event.rewardId]
              : resolveRuinsFlavor(event.rewardId)?.tribeTitle)
      const rewardLabel = rewardName === undefined ? "" : `・報酬:${rewardName}`
      const warPrepText = event.warPrepGranted !== undefined && event.warPrepGranted > 0 ? `・戦支度（次攻撃+${event.warPrepGranted}）` : ""
      return `遺跡探索: ${formatPlayer(event.player)}が${formatTile(event.tileId)}で資金+${event.treasuryBonus}・科学+${event.scienceBonus}（所持資金${event.newTreasury}・科学${event.newScience}。${event.unitId}が探索${rewardLabel}${warPrepText}）`
    }
    case "RuinsRewardOffered":
      return `遺跡報酬の提示: ${formatPlayer(event.player)}の${event.unitId}が${formatTile(event.tileId)}の遺跡を見つけ、候補${event.candidates.length}件から選ぶ（${event.candidates.map((c) => `${formatRuinsOptionLabel(c)} ${formatRuinsOptionEffects(c)}`).join("／") || "候補なし"}）`
    case "ObjectiveOffered":
      return `お題提示: ${formatPlayer(event.player)}に候補${event.candidates.length}枚を提示（${event.candidates.map((c) => c.title).join("／")}）`
    case "ObjectiveChosen": {
      const discardText = event.discarded === null ? "" : `。非公開で捨てたお題: ${event.discarded.title}`
      return `お題選択: ${formatPlayer(event.player)}が「${event.chosen.title}」を選択（+${event.chosen.vpBonus}VP${discardText}）`
    }
    case "ObjectiveCompleted":
      return `お題達成: ${formatPlayer(event.player)}が「${event.title}」を達成（+${event.vpBonus}VP）`
    case "RangedCombatResolved": {
      const mods = [
        ...(event.hillBonus !== 0 ? [`丘+${event.hillBonus}`] : []),
        ...(event.warPrepBonus !== undefined && event.warPrepBonus > 0 ? [`戦支度+${event.warPrepBonus}`] : []),
        ...(event.forestReduction !== 0 ? [`森-${event.forestReduction}`] : []),
        ...(event.defenseReduction !== 0 ? [`防衛施設-${event.defenseReduction}`] : []),
      ]
      const modText = mods.length === 0 ? "" : `（${mods.join("・")}）`
      const head =
        `長距離攻撃: ${event.attackerId}が${formatTile(event.fromTile)}から${formatTile(event.targetTile)}の${event.defenderId}を射撃。` +
        `先制ダメージ${event.attackerDamageDealt}${modText}。`
      if (event.defenderDied) return `${head}反撃なし（${event.defenderId}が撃破された）。進入なし`
      if (event.defenderCounterDamage === 0) return `${head}反撃なし。双方生存。進入なし`
      const counterMods = [
        ...(event.attackerForestReduction !== 0 ? [`森-${event.attackerForestReduction}`] : []),
        ...(event.attackerDefenseReduction !== 0 ? [`防衛施設-${event.attackerDefenseReduction}`] : []),
      ]
      const counter = `長距離反撃ダメージ${event.defenderCounterDamage}${counterMods.length === 0 ? "" : `（${counterMods.join("・")}）`}。`
      return event.attackerDied ? `${head}${counter}${event.attackerId}が撃破された。進入なし` : `${head}${counter}双方生存。進入なし`
    }
    case "TechUnlocked":
      return (
        `技術取得: ${formatPlayer(event.player)}が${formatTechName(event.tech)}を取得（費用${event.cost}・残り科学${event.newScience}）` +
        (event.capitalDefenseGranted ? "。首都に防衛施設を自動付与" : "")
      )
    case "TechSpread":
      return (
        `技術伝播: ${formatPlayer(event.player)}に${formatTechName(event.tech)}が伝わった（ターン${event.firstUnlockedTurn}に世界初解禁）` +
        (event.capitalDefenseGranted ? "。首都に防衛施設を自動付与" : "")
      )
    case "AdditionalResearchCompleted":
      return `追加研究: ${formatPlayer(event.player)}が科学+${event.scienceGained}${event.isFumble ? "、失敗（半減）" : ""}（費用${event.cost}・所持資金${event.newTreasury}・科学${event.newScience}）`
    case "PlayerTurnEnded":
      return `手番終了: ${formatPlayer(event.player)}`
    case "TurnAdvanced":
      return `ターン${event.nextTurn}の${formatPlayer(event.nextPlayer)}の手番に進む`
    case "GameEnded": {
      const reason = formatVictoryReason(event.victoryReason)
      const connected =
        event.connectedCounts === undefined ? "" : `。接続領土 A:${event.connectedCounts.A} / B:${event.connectedCounts.B}`
      const treasury = event.treasury === undefined ? "" : `。所持資金 A:${event.treasury.A} / B:${event.treasury.B}`
      const vp = event.vpBreakdown === undefined ? "" : `。VP A:${event.vpBreakdown.A.total} / B:${event.vpBreakdown.B.total}${formatVpDetail(event)}`
      return (
        `決着: ${formatWinner(event.winner)}` +
        (reason === "" ? "" : `（${reason}）`) +
        `。領土数 A:${event.territoryCounts.A} / B:${event.territoryCounts.B}${connected}${treasury}${vp}`
      )
    }
    default:
      return assertNever(event)
  }
}

/** 画面の案内（エンジンへ渡さずに止めたとき、決着後の操作ロックなど）。 */
export type UiHint =
  | { readonly kind: "SelectOwnUnit" }
  | { readonly kind: "NoUnitAtTile"; readonly tile: TileId }
  | { readonly kind: "NotReachable"; readonly tile: TileId }
  | { readonly kind: "Locked" }
  /** 建設ボタンを押したが、建設する部隊が選ばれていない。 */
  | { readonly kind: "BuildNeedUnit" }
  /** 徴兵の候補マスが複数ある。マスを選ばせる。 */
  | { readonly kind: "RecruitChoose"; readonly tiles: readonly TileId[] }
  | { readonly kind: "RecruitNotCandidate"; readonly tile: TileId }
  /** 候補マスがなく、徴兵すると不発になる。 */
  | { readonly kind: "RecruitMisfireReady" }
  /** 遺跡報酬の選択待ちで、盤面や通常ボタンを操作しようとした。 */
  | { readonly kind: "RuinsChoicePending" }
  /** 遺跡報酬の候補番号が不正、または選択フェーズ外で選ぼうとした。 */
  | { readonly kind: "RuinsChoiceInvalid" }
  /** お題の選択待ちで、盤面や通常ボタンを操作しようとした。 */
  | { readonly kind: "ObjectiveChoicePending" }
  /** お題の候補番号が不正、または選択フェーズ外で選ぼうとした。 */
  | { readonly kind: "ObjectiveChoiceInvalid" }

export function formatInputHint(hint: UiHint): string {
  switch (hint.kind) {
    case "SelectOwnUnit":
      return "動かす自軍部隊のマスを選ぶ（Enter / Space / クリック）"
    case "NoUnitAtTile":
      return `${formatTile(hint.tile)}に手番の勢力の部隊はいない。先に自軍部隊を選ぶ`
    case "NotReachable":
      return `${formatTile(hint.tile)}へは1歩で動けず、近接攻撃も長距離攻撃もできない（確認するには無制限入力テストモード）`
    case "Locked":
      return "決着済みのため盤面は操作できない。最初からやり直す"
    case "BuildNeedUnit":
      return "建設する自軍部隊（まだ歩いていない部隊）を先に選ぶ。建設先は部隊のいる自国の陸マス"
    case "RecruitChoose":
      return `徴兵の配置先を選ぶ（${hint.tiles.map(formatTile).join("・")}。もう一度「徴兵」で先頭の${formatTile(hint.tiles[0] ?? 0)}、Esc で取りやめ）`
    case "RecruitNotCandidate":
      return `${formatTile(hint.tile)}は徴兵の候補ではない（募の印があるマスを選ぶ。確認するには無制限入力テストモード）`
    case "RecruitMisfireReady":
      return "配置先がないため、徴兵は不発（資金と科学の小ボーナスになる）"
    case "RuinsChoicePending":
      return "遺跡の探索報酬を選んでいる最中。先に候補から1つ選ぶ（行動枠は使わない）"
    case "RuinsChoiceInvalid":
      return "選べない遺跡報酬の候補（今は選べない。確認するには無制限入力テストモード）"
    case "ObjectiveChoicePending":
      return "お題を選んでいる最中。先に2枚から1枚を選ぶ（行動枠は使わない）"
    case "ObjectiveChoiceInvalid":
      return "選べないお題の候補（今は選べない。確認するには無制限入力テストモード）"
    default:
      return assertNever(hint)
  }
}

/** 資源バリエーション別の表示定義（SVG 記号・名称・効果説明）。 */
const RESOURCE_VARIANT_META: Readonly<Record<ResourceVariant, { readonly svgLabel: string; readonly name: string; readonly effect: string }>> = {
  grain: { svgLabel: "◆麦", name: "麦", effect: "先着資金+1・安定資金 接続+2 / 飛地+1" },
  ore1: { svgLabel: "◈鉱石", name: "鉱石", effect: "先着科学+1・安定科学+1（資金上乗せ0）" },
  ore2: { svgLabel: "◈鉱石", name: "鉱石+", effect: "先着科学+1・安定科学 接続+2 / 飛地+1（資金上乗せ0）" },
  ore_front: { svgLabel: "◈鉱石", name: "鉱石", effect: "先着科学+2・安定科学+1（資金上乗せ0）" },
  iron_recruit: { svgLabel: "⚒鉄", name: "鉄(徴兵)", effect: "接続で徴兵費-2・先着資金+1・接続資金+1" },
  iron_recruit_0t: { svgLabel: "⚒鉄", name: "鉄", effect: "接続で徴兵費-2（資金上乗せ0）" },
  iron_heal: { svgLabel: "⚒鉄", name: "鉄(回復)", effect: "接続で自動回復+1・先着資金+1・接続資金+1" },
  iron_heal_0t: { svgLabel: "⚒鉄", name: "鉄(回復)", effect: "接続で自動回復+1（資金上乗せ0）" },
  iron_atk: { svgLabel: "⚒鉄", name: "鉄(攻撃)", effect: "接続で近接攻撃力+1（資金上乗せ0）" },
  iron_fac_0t: { svgLabel: "⚒鉄", name: "鉄(建設)", effect: "接続で施設建設費-2（資金上乗せ0）" },
  iron_rec_sci: { svgLabel: "⚒鉄", name: "鉄・鉱", effect: "接続で徴兵費-2・接続科学+1（資金上乗せ0）" },
}

export function formatResourceVariantSvgLabel(variant: ResourceVariant | undefined): string {
  return variant === undefined ? "◆資源" : RESOURCE_VARIANT_META[variant].svgLabel
}

export function formatResourceVariantName(variant: ResourceVariant): string {
  return RESOURCE_VARIANT_META[variant].name
}

export function formatResourceVariantEffect(variant: ResourceVariant): string {
  return RESOURCE_VARIANT_META[variant].effect
}

/** 画面の操作の記録（盤面の選択ややり直し）。 */
export type SystemMessage =
  | { readonly kind: "BoardSelected"; readonly label: string }
  | { readonly kind: "GameRestarted"; readonly label: string }
  | { readonly kind: "SeaModeChanged"; readonly enabled: boolean; readonly label: string }
  | { readonly kind: "FogModeChanged"; readonly enabled: boolean; readonly label: string }
  | { readonly kind: "MatchModeChanged"; readonly mode: MatchModeId }
  | { readonly kind: "CivilizationChanged"; readonly player: PlayerId; readonly civName: string; readonly label: string }
  | { readonly kind: "IslandSelected"; readonly label: string }
  | { readonly kind: "IslandMatchStarted"; readonly label: string }

/** 対戦モードの ID（controller.ts の MatchMode と同じ値。循環 import を避けて文字列で持つ）。 */
export type MatchModeId = "human-vs-human" | "human-vs-ai" | "ai-vs-human" | "ai-vs-ai"

const MATCH_MODE_LABEL: Readonly<Record<MatchModeId, string>> = {
  "human-vs-human": "人間 vs 人間",
  "human-vs-ai": "人間（勢力A） vs AI（勢力B）",
  "ai-vs-human": "AI（勢力A） vs 人間（勢力B）",
  "ai-vs-ai": "AI vs AI（観戦）",
}

const AI_PROFILE_LABEL: Readonly<Record<string, string>> = {
  balanced: "バランス",
  aggressive: "攻撃重視",
  science: "科学重視",
  economic: "経済重視",
  naval: "海路奇襲",
  naval_hybrid: "海路＋陸路拡張",
}

export function formatMatchModeLabel(mode: MatchModeId): string {
  return MATCH_MODE_LABEL[mode]
}

export interface AiStatusInput {
  readonly matchMode: MatchModeId
  readonly profile: string
  /** 対戦相手 AI の方式（Issue #6）。省略時は heuristic として表示しない。 */
  readonly engine?: "heuristic" | "ismcts"
  /** 今 AI が手番なら、その勢力。 */
  readonly thinkingPlayer: PlayerId | null
  /** 直前の AI の判断。reason と score が null のときは非公開。 */
  readonly last: { readonly player: PlayerId; readonly reason: string | null; readonly score: number | null; readonly fallback: boolean } | null
}

/** AI 状態表示欄（#ai-status）の文言。reason が null の入力では、思考理由・選んだ手に当たる情報を一切含めない。 */
export function formatAiStatusText(input: AiStatusInput): string {
  const head = `対戦: ${MATCH_MODE_LABEL[input.matchMode]}`
  if (input.matchMode === "human-vs-human" && input.last === null) return head
  const engine = input.engine === "ismcts" ? "・ISMCTS" : input.engine === "heuristic" ? "・Heuristic" : ""
  const profile = `AI: ${AI_PROFILE_LABEL[input.profile] ?? input.profile}${engine}`
  if (input.last === null || input.last.reason === null) {
    return input.thinkingPlayer === null ? `${head} ｜ ${profile}` : `${head} ｜ ${profile} ｜ AI（勢力${input.thinkingPlayer}）思考・行動中`
  }
  const state = input.thinkingPlayer === null ? "" : ` ｜ AI（勢力${input.thinkingPlayer}）思考・行動中`
  const score = input.last.score === null ? "" : `（評価${input.last.score}）`
  return `${head} ｜ ${profile}${state} ｜ 直前のAI（勢力${input.last.player}）: ${input.last.reason}${score}${input.last.fallback ? "［フォールバック］" : ""}`
}

export function formatSystemMessage(message: SystemMessage): string {
  switch (message.kind) {
    case "MatchModeChanged":
      return `対戦モードを「${MATCH_MODE_LABEL[message.mode]}」にした（盤面はそのまま）`
    case "BoardSelected":
      return `盤面「${message.label}」を選んだ。最初から始める`
    case "GameRestarted":
      return `盤面「${message.label}」を最初からやり直し`
    case "SeaModeChanged":
      return message.enabled
        ? `海へ進入可（航路テスト）にして、盤面「${message.label}」を最初から始める`
        : `海は進入不可に戻して、盤面「${message.label}」を最初から始める`
    case "FogModeChanged":
      return message.enabled
        ? `戦場の霧を入れて、盤面「${message.label}」を最初から始める`
        : `戦場の霧を切って（全公開）、盤面「${message.label}」を最初から始める`
    case "CivilizationChanged":
      return `${formatPlayer(message.player)}の文明を「${message.civName}」にして、盤面「${message.label}」を最初から始める`
    case "IslandSelected":
      return `島「${message.label}」を選んだ（文明は無印へ戻した）`
    case "IslandMatchStarted":
      return `島「${message.label}」で出陣した。最初から始める`
    default:
      return assertNever(message)
  }
}

/**
 * 画面上部の1行表示: ターン・手番・行動枠・決着・領土数・科学。観測射影 projectObservation(state, viewer) だけを読む。
 * viewer を省略すると全公開（God。テスト・デバッグ用）。霧ありで相手手番を観測するときは「残り行動枠: 非公開」、
 * 相手の科学は「?」、相手の領土数は確認済みのマスだけを数えて「(確認済)」を添える。
 */
export function formatGameStatusSummary(state: EngineState, viewer: ObservationViewer = "God"): string {
  const obs = projectObservation(state, viewer)
  const publicView = viewer === "God" || !obs.fogEnabled || obs.status === "Finished"
  const territory: Record<PlayerId, number> = { A: 0, B: 0 }
  for (const tile of Object.values(obs.tiles)) {
    const owner = tile.snapshot?.owner
    if (owner !== null && owner !== undefined && tile.terrain === "Land") territory[owner] += 1
  }
  const reason = formatVictoryReason(obs.victoryReason)
  const pendingRoundEnd: string[] = []
  if (obs.status === "Playing" && state.config.roundEndVictory) {
    for (const p of PLAYER_IDS) {
      if (obs.techs[p].includes("Medieval")) {
        pendingRoundEnd.push(`${p}:科学`)
        continue
      }
      const eco = obs.economy[p]
      if (!eco.shown) continue
      const locked = p === "A" && obs.roundEndLockedEconA === true
      const econCount = obs.economicConnectedCounts[p] ?? eco.connectedTiles.length
      if (locked || (econCount >= state.config.economicVictoryTiles && eco.treasury >= getEconomicVictoryTreasury(state.config, p, observedFactionSourcesOf(state, obs, p)))) {
        pendingRoundEnd.push(`${p}:経済`)
      }
    }
  }
  const decision =
    obs.status === "Finished"
      ? `決着: ${formatWinner(obs.winner)}${reason === "" ? "" : `（${reason}）`}`
      : pendingRoundEnd.length === 0
        ? "決着: なし"
        : `決着: なし（B手番末判定待ち: ${pendingRoundEnd.join("・")}）`
  const slots = obs.remainingSlots === null || obs.maxSlotsThisTurn === null ? "残り行動枠: 非公開" : `行動枠${obs.remainingSlots}/${obs.maxSlotsThisTurn}`
  const turn =
    obs.status === "Finished"
      ? `ターン${obs.turn}/${state.config.maxTurns}`
      : `ターン${obs.turn}/${state.config.maxTurns} ｜ ${formatPlayer(obs.activePlayer)}の手番 ｜ ${slots}`
  const area = (p: PlayerId): string => `${p}:${territory[p]}${publicView || p === viewer ? "" : "(確認済)"}`
  const science = (p: PlayerId): string => {
    const economy = obs.economy[p]
    return `${p}:${economy.shown ? economy.science : "?"}`
  }
  return `${turn} ｜ ${decision} ｜ 領土数 ${area("A")} ${area("B")} ｜ 科学 ${science("A")} ${science("B")}`
}

export interface KeyGuideRow {
  readonly keys: string
  readonly action: string
}

/** キー操作の案内（画面と凡例で共通）。 */
export const KEY_GUIDE: readonly KeyGuideRow[] = [
  { keys: "矢印 / WASD", action: "カーソルを上下左右へ（上下は斜め2方向のうち左側）" },
  { keys: "Q E Z C", action: "カーソルを左上・右上・左下・右下へ（QEZC）" },
  { keys: "Enter / Space", action: "選択・1歩移動・攻撃" },
  { keys: "Esc", action: "選択解除（1歩だけで止める・別の部隊へ切り替える）" },
]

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

/** 「ターン3 勢力B」。解決ログの見出し。手番に属さない記録はターンだけ。 */
export const formatLogLabel = (turn: number, player: PlayerId | null): string =>
  player === null ? `ターン${turn}` : `ターン${turn} ${formatPlayer(player)}`

/** 「ターン2 勢力Aの手番」。 */
export const formatPlayerTurnLabel = (turn: number, player: PlayerId): string => `ターン${turn} ${formatPlayer(player)}の手番`

/** 技術ボタンの文言。例: 戦闘(6)。取得済みは「取得済」、伝播予定があれば「ターンnに伝播」を添える。 */
export function formatTechButtonLabel(tech: TechId, cost: number, unlocked: boolean, spreadTurn: number | null): string {
  if (unlocked) return `${formatTechName(tech)}（取得済）`
  return `${formatTechName(tech)}(${cost})${spreadTurn === null ? "" : `・ターン${spreadTurn}に伝播`}`
}

/** 追加研究ボタンの文言。例: 追加研究(4)。 */
export const formatResearchButtonLabel = (cost: number): string => `追加研究(${cost})`

/** 盤面の縮尺の状態文。全体フィットは、計測できれば実効倍率も添える。 */
export function formatBoardZoomStatus(zoom: BoardZoom, effectivePercent?: number): string {
  if (zoom !== "fit") return `縮尺: ${zoom}%`
  return effectivePercent === undefined ? "縮尺: 全体フィット" : `縮尺: 全体フィット（約${effectivePercent}%）`
}

// ---- 島フレーバー参照の文言ヘルパー（M14-WP6）。既存の formatXxx は互換のためそのまま残す。 ----

const flavorOf = (islandId: string | null | undefined) => getIslandFlavor(isFlavorIslandId(islandId) ? islandId : "classic_mediterranean")

/**
 * 観測者から見える勢力 player の効果発生元（文明＋観測できる紋章）。自軍の紋章は常に、相手の紋章は公開されているときだけ含める。
 * 島の状態（rulesetDef あり）だけが文明効果を持つ。互換経路では空。真状態の紋章（factionEmblems）は読まない。
 */
export function observedFactionSourcesOf(state: EngineState, obs: PlayerObservation, player: PlayerId): EffectSource[] {
  if (state.rulesetDef === undefined) return []
  const own = obs.viewer === "God" ? player === "A" : player === obs.viewer
  const emblems: readonly FactionEmblem[] = own ? obs.ownEmblems : (obs.opponentEmblems ?? [])
  return factionSources(
    {
      config: state.config,
      rulesetDef: state.rulesetDef,
      civilizationIds: state.civilizationIds,
      playerAbilities: state.playerAbilities,
      factionEmblems: { A: [], B: [] },
    },
    player,
    emblems,
  )
}

/** 島の技術名（戦闘・航海・内政・終端）。島未指定は互換の「戦闘・航海・内政・中世」。 */
export function formatIslandTechName(islandId: string | null | undefined, tech: TechId): string {
  return flavorOf(islandId).techLabels[tech].title
}

/** 島の施設名。 */
export function formatIslandFacilityName(islandId: string | null | undefined, facility: FacilityType): string {
  return flavorOf(islandId).facilityLabels[facility].title
}

/** 島の資源スロット名。未知のスロットは「資源」。 */
export function formatResourceSlotName(islandId: string | null | undefined, slotId: string | null | undefined): string {
  if (slotId === null || slotId === undefined) return "資源"
  return flavorOf(islandId).resourceLabels[slotId]?.name ?? "資源"
}

/** 島の資源スロットの効果説明。 */
export function formatResourceSlotDesc(islandId: string | null | undefined, slotId: string | null | undefined): string {
  if (slotId === null || slotId === undefined) return ""
  return flavorOf(islandId).resourceLabels[slotId]?.desc ?? ""
}

/** 永続紋章名。未知の紋章 ID は ID のまま。 */
export function formatEmblemName(islandId: string | null | undefined, emblemId: string): string {
  const label = flavorOf(islandId).emblems[emblemId]
  return label === undefined ? emblemId : `${label.emblem}${label.title}`
}

const KEYWORD_ABILITY_TEXT: Readonly<Record<string, (e: EffectSpec) => string | null>> = {
  TerrainRegenerate: (e) => (e.kind === "TerrainRegenerate" ? `${e.feature === "Forest" ? "森" : e.feature === "Hill" ? "丘" : "地形"}再生+${e.amount}` : null),
  CaptureHeal: (e) => (e.kind === "CaptureHeal" ? `領有回復+${e.amount}` : null),
  IgnoreTerrainDefense: (e) => (e.kind === "IgnoreTerrainDefense" ? `地形防御無視${e.amount}` : null),
  FirstStepScout: () => "初動偵察",
  InitialTech: (e) => (e.kind === "InitialTech" ? `初期技術:${formatTechName(e.tech)}` : null),
  CombatAtkMod: (e) => (e.kind === "CombatAtkMod" ? `攻撃+${e.delta}` : null),
  CombatDefMod: (e) => (e.kind === "CombatDefMod" ? `防御+${e.delta}` : null),
  AutoHealMod: (e) => (e.kind === "AutoHealMod" ? `回復+${e.delta}` : null),
}

/** 部隊のキーワード能力・常在効果の短い表記（コンテキストドックのチップ用）。表示できない効果は null。 */
export function formatKeywordAbility(effect: EffectSpec): string | null {
  return KEYWORD_ABILITY_TEXT[effect.kind]?.(effect) ?? null
}

const BREAKDOWN_LAYER_TEXT: Readonly<Record<BreakdownEntry["layer"], string>> = { 1: "基礎", 2: "上書き", 3: "修飾", 4: "下限" }
const BREAKDOWN_SOURCE_TEXT: Readonly<Record<string, string>> = {
  base: "基礎値",
  terrain: "地形",
  feature: "特徴",
  resource: "資源",
  facility: "施設",
  unit: "部隊",
  civ: "文明",
  emblem: "紋章",
  tech: "技術",
  clamp: "下限",
}
const BREAKDOWN_STATUS_TEXT: Readonly<Record<string, string>> = { suppressed: "（非累積で無効）", overridden: "（上書きされた）", clamped: "（下限で補正）" }

/** BreakdownEntry の発生元名。島の資源・紋章・文明は島フレーバーの名称へ、それ以外は labelKey の末尾を使う。 */
function breakdownSourceName(entry: BreakdownEntry, islandId: string | null | undefined): string {
  const flavor = flavorOf(islandId)
  const tail = entry.labelKey.split(".").at(-1) ?? entry.labelKey
  const id = entry.sourceId.split(":")
  const key = id.length >= 3 ? (id[2] ?? tail) : (id[1] ?? tail)
  if (entry.sourceKind === "resource") return flavor.resourceLabels[key]?.name ?? flavor.resourceLabels[tail]?.name ?? "資源"
  if (entry.sourceKind === "emblem") {
    const label = flavor.emblems[key]
    return label === undefined ? `紋章(${key})` : `${label.emblem}${label.title}`
  }
  if (entry.sourceKind === "civ") {
    if (entry.sourceId.startsWith("ability:") && isCivAbilityId(key)) return CIV_ABILITY_BY_ID[key].name
    return flavor.civilizations[key]?.title ?? "文明"
  }
  if (entry.sourceKind === "unit" && entry.labelKey === "unit.war_prep") return "戦支度"
  if (entry.sourceKind === "facility") {
    const f = (["Economic", "Science", "Defense"] as const).find((name) => entry.sourceId.includes(name) || entry.labelKey.includes(name.toLowerCase()))
    return f === undefined ? "施設" : flavor.facilityLabels[f].title
  }
  if (entry.sourceKind === "feature" || entry.sourceKind === "terrain") {
    const f = (["Forest", "Hill", "Plain", "Resource", "Ruins"] as const).find((name) => entry.sourceId.includes(name) || entry.labelKey.includes(name))
    return f === undefined ? BREAKDOWN_SOURCE_TEXT[entry.sourceKind] ?? entry.sourceKind : flavor.featureLabels[f].name
  }
  return BREAKDOWN_SOURCE_TEXT[entry.sourceKind] ?? entry.sourceKind
}

/** BreakdownEntry の1行表示。例: 「修飾 星晶鉱 -1」「基礎 基礎値 +3」。 */
export function formatBreakdownEntry(entry: BreakdownEntry, islandId?: string | null): string {
  const sign = entry.delta > 0 ? `+${entry.delta}` : String(entry.delta)
  const status = entry.status === undefined || entry.status === "applied" ? "" : (BREAKDOWN_STATUS_TEXT[entry.status] ?? "")
  return `${BREAKDOWN_LAYER_TEXT[entry.layer]} ${breakdownSourceName(entry, islandId)} ${sign}${status}`
}

/** BreakdownEntry 列の表示行（適用外の項目も理由つきで残す）。 */
export function formatBreakdownLines(entries: readonly BreakdownEntry[], islandId?: string | null): readonly string[] {
  return entries.map((entry) => formatBreakdownEntry(entry, islandId))
}
