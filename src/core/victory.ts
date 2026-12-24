// 勝敗判定（M3-05）。手番終了時に ③首都陥落 → ⑥経済勝利 → ⑦10T の正式 VP 決着 の順で使う。
// 引き分けは勝者 Draw・理由 Draw にそろえる（首都の同時陥落・経済の同時達成・VP の完全同点）。
import type { EffectSource } from "./effects.ts"
import { getEconomicVictoryTreasury } from "./ruleset.ts"
import type { RuleConfig } from "./ruleset.ts"
import { countConnectedAndEnclave } from "./supply.ts"
import type { GameStatus, PlayerId, TechId, TileId, TileState, VictoryReason, VpBreakdown, Winner } from "./types.ts"

type TileTable = Readonly<Record<TileId, TileState>>
type ConnectedTiles = Readonly<Record<PlayerId, readonly TileId[]>>
type Treasury = Readonly<Record<PlayerId, number>>

/** VP の M4a・M4b・M15 加点に使う勢力ごとの値（省略時は 0）。 */
export interface VpExtras {
  readonly science: Readonly<Record<PlayerId, number>>
  readonly exploredRuinsCount: Readonly<Record<PlayerId, number>>
  /** 取得技術（M4b-06。中世も含む）。省略時は 0 個。 */
  readonly techs?: Readonly<Record<PlayerId, readonly TechId[]>>
  /** お題達成の加算 VP（M15）。指定時または objectivesEnabled=true 時に VpBreakdown.objectives へ出力する。 */
  readonly objectives?: Readonly<Record<PlayerId, number | { readonly vpBonusAwarded: number }>>
}

const NO_EXTRAS: VpExtras = Object.freeze({
  science: Object.freeze({ A: 0, B: 0 }),
  exploredRuinsCount: Object.freeze({ A: 0, B: 0 }),
})

type VpConfig = Pick<RuleConfig, "vpPerConnectedTile" | "vpPerEnclaveTile" | "vpPerTreasury" | "vpPerDefeat"> &
  Partial<Pick<RuleConfig, "vpPerFacility" | "vpPerScience" | "vpPerRuins" | "vpPerTech" | "objectivesEnabled">>

/** 勢力が領有する陸マスの施設の数（formal facilitiesOf）。 */
export function countOwnedFacilities(tiles: TileTable, player: PlayerId): number {
  let count = 0
  for (const tile of Object.values(tiles)) {
    if (tile.owner === player && tile.terrain === "Land") count += tile.facilities.length
  }
  return count
}

export interface VictoryOutcome {
  readonly status: GameStatus
  readonly winner: Winner
  readonly victoryReason: VictoryReason
}

const ONGOING: VictoryOutcome = Object.freeze({ status: "Playing", winner: "NoWinner", victoryReason: "None" })

/**
 * ③ 首都陥落の判定。自分の首都が相手に領有されたら陥落。
 * 両方が陥落していれば引き分け（V3-07 / D-06）。
 */
export function evaluateCapitalFall(
  tiles: TileTable,
  capitals: Readonly<Record<PlayerId, TileId>>,
): VictoryOutcome {
  const aFell = tiles[capitals.A]?.owner === "B"
  const bFell = tiles[capitals.B]?.owner === "A"
  if (aFell && bFell) return { status: "Finished", winner: "Draw", victoryReason: "Draw" }
  if (bFell) return { status: "Finished", winner: "WinnerA", victoryReason: "CapitalFall" }
  if (aFell) return { status: "Finished", winner: "WinnerB", victoryReason: "CapitalFall" }
  return ONGOING
}

/**
 * ⑥ 経済勝利用の補給接続マスを抽出する（M8: economicExcludeCapturedTiles 時は初回領有が自勢力のマスだけを残す）。
 * 安定生産・VP 計算には全 connectedTiles を使い、経済勝利判定と HUD 進捗表示だけがこの関数を参照する。
 */
export function filterEconomicConnectedTiles(
  connectedTiles: readonly TileId[],
  player: PlayerId,
  config: Pick<RuleConfig, "economicExcludeCapturedTiles">,
  tileFirstOwner?: Readonly<Record<TileId, PlayerId>>,
): readonly TileId[] {
  if (!config.economicExcludeCapturedTiles) return connectedTiles
  return connectedTiles.filter((t) => tileFirstOwner?.[t] === player)
}

/**
 * ⑥ 経済勝利（M3-05）。接続マス数が economicVictoryTiles 以上、かつ国庫が economicVictoryTreasury 以上で達成。
 * 両勢力を判定し、同時達成は引き分け（D-06）。
 */
export function evaluateEconomicVictory(
  connectedTiles: ConnectedTiles,
  treasury: Treasury,
  config: Pick<RuleConfig, "economicVictoryTiles" | "economicVictoryTreasury"> & Partial<Pick<RuleConfig, "playerEconomicTreasuryDiscount">>,
  /** M14: 勢力ごとの VictoryThresholdMod の発生元（島の文明・紋章）。 */
  thresholdSources?: Readonly<Record<PlayerId, readonly EffectSource[]>>,
): VictoryOutcome {
  const met = (p: PlayerId): boolean =>
    connectedTiles[p].length >= config.economicVictoryTiles && treasury[p] >= getEconomicVictoryTreasury(config, p, thresholdSources?.[p])
  const aMet = met("A")
  const bMet = met("B")
  if (aMet && bMet) return { status: "Finished", winner: "Draw", victoryReason: "Draw" }
  if (aMet) return { status: "Finished", winner: "WinnerA", victoryReason: "EconomicVictory" }
  if (bMet) return { status: "Finished", winner: "WinnerB", victoryReason: "EconomicVictory" }
  return ONGOING
}

/**
 * 正式 VP の内訳（M3-03・M4a-07、formal vpRecordOf）。接続自領×vpPerConnectedTile ＋ 飛び地×vpPerEnclaveTile ＋ 国庫×vpPerTreasury
 * ＋ 撃破数×vpPerDefeat ＋ 施設数×vpPerFacility ＋ 科学×vpPerScience ＋ 遺跡探索数×vpPerRuins ＋ 取得技術数×vpPerTech（M4b-06）。
 * 飛び地は「領有する陸マスのうち connectedTiles に含まれないもの」。
 */
export function computeVpBreakdown(
  tiles: TileTable,
  connectedTiles: ConnectedTiles,
  treasury: Treasury,
  defeatedEnemyCount: Readonly<Record<PlayerId, number>>,
  config: VpConfig,
  extras: VpExtras = NO_EXTRAS,
): Readonly<Record<PlayerId, VpBreakdown>> {
  const of = (p: PlayerId): VpBreakdown => {
    const { connected, enclave } = countConnectedAndEnclave(tiles, connectedTiles[p], p)
    const includeObjectives = extras.objectives !== undefined || config.objectivesEnabled === true
    const rawObjective = extras.objectives?.[p]
    const objectivesVp = typeof rawObjective === "number" ? rawObjective : (rawObjective?.vpBonusAwarded ?? 0)
    const breakdown = {
      connectedTiles: connected * config.vpPerConnectedTile,
      enclaveTiles: enclave * config.vpPerEnclaveTile,
      treasury: treasury[p] * config.vpPerTreasury,
      defeatedEnemies: defeatedEnemyCount[p] * config.vpPerDefeat,
      facilities: countOwnedFacilities(tiles, p) * (config.vpPerFacility ?? 0),
      science: extras.science[p] * (config.vpPerScience ?? 0),
      ruinsExplored: extras.exploredRuinsCount[p] * (config.vpPerRuins ?? 0),
      techs: (extras.techs?.[p].length ?? 0) * (config.vpPerTech ?? 0),
      ...(includeObjectives ? { objectives: objectivesVp } : {}),
    }
    const total =
      breakdown.connectedTiles +
      breakdown.enclaveTiles +
      breakdown.treasury +
      breakdown.defeatedEnemies +
      breakdown.facilities +
      breakdown.science +
      breakdown.ruinsExplored +
      breakdown.techs +
      (includeObjectives ? objectivesVp : 0)
    return { ...breakdown, total }
  }
  return { A: of("A"), B: of("B") }
}

/** 大きい方の勢力。同じなら null。 */
function larger(a: number, b: number): Winner | null {
  if (a > b) return "WinnerA"
  if (b > a) return "WinnerB"
  return null
}

/**
 * ⑦ 10T の正式 VP 決着（D-12 / M3-05）。B の手番かつ turn >= maxTurns のときだけ判定する。
 * VP 合計 → 接続領土数 → 所持資金 の順に多い側が VpVictory。すべて同じなら引き分け。
 */
export function evaluateTurnLimitVp(
  tiles: TileTable,
  connectedTiles: ConnectedTiles,
  treasury: Treasury,
  defeatedEnemyCount: Readonly<Record<PlayerId, number>>,
  activePlayer: PlayerId,
  turn: number,
  config: VpConfig & Pick<RuleConfig, "maxTurns">,
  extras: VpExtras = NO_EXTRAS,
): VictoryOutcome {
  if (activePlayer !== "B" || turn < config.maxTurns) return ONGOING
  const vp = computeVpBreakdown(tiles, connectedTiles, treasury, defeatedEnemyCount, config, extras)
  const winner =
    larger(vp.A.total, vp.B.total) ??
    larger(connectedTiles.A.length, connectedTiles.B.length) ??
    larger(treasury.A, treasury.B)
  return winner === null
    ? { status: "Finished", winner: "Draw", victoryReason: "Draw" }
    : { status: "Finished", winner, victoryReason: "VpVictory" }
}

/** 勢力ごとの領有マス数。 */
export function countOwnedTiles(tiles: TileTable): Record<PlayerId, number> {
  const counts: Record<PlayerId, number> = { A: 0, B: 0 }
  for (const tile of Object.values(tiles)) {
    if (tile.owner !== null) counts[tile.owner] += 1
  }
  return counts
}

export function isFinished(state: { readonly status: GameStatus }): boolean {
  return state.status === "Finished"
}

/** 決着済みの状態に操作しようとしたときのエラー（P-11）。 */
export class GameFinishedError extends Error {
  readonly winner: Winner
  readonly turn: number

  constructor(state: { readonly winner: Winner; readonly turn: number }) {
    super(`ゲームは決着済み（${state.winner}、ターン${state.turn}）のため操作できない`)
    this.name = "GameFinishedError"
    this.winner = state.winner
    this.turn = state.turn
  }
}

/** 決着後の操作を拒否する。進行中なら何もしない。状態は書き換えない。 */
export function assertNotFinished(state: {
  readonly status: GameStatus
  readonly winner: Winner
  readonly turn: number
}): void {
  if (isFinished(state)) throw new GameFinishedError(state)
}
