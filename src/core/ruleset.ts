// 試作パラメータ。ロジック側にマジックナンバーを直書きせず、ここから受け取る。
// HP と攻撃力は2倍整数スケール（HP4＝表示2、攻撃2＝表示1、決定 #8）。
import { resolveVictoryThresholdBreakdown } from "./effects.ts"
import type { EffectSource, LayeredResolution } from "./effects.ts"
import { TECH_IDS } from "./types.ts"
import type { FacilityType, PlayerId, TechId, TileId } from "./types.ts"

/** Q6・M9 実験用の資源マスバリエーション。 */
export const RESOURCE_VARIANTS = Object.freeze([
  "grain",
  "ore1",
  "ore2",
  "iron_recruit",
  "iron_heal",
  "iron_atk",
  "iron_recruit_0t",
  "iron_heal_0t",
  "iron_fac_0t",
  "ore_front",
  "iron_rec_sci",
] as const)
export type ResourceVariant = (typeof RESOURCE_VARIANTS)[number]

/** M9/M10 実験用の勢力別偵察視界モード（standard が従来の本番既定）。 */
export const SCOUT_VISION_MODES = Object.freeze(["standard", "first_step", "first_step_once", "every_step", "range2"] as const)
export type ScoutVisionMode = (typeof SCOUT_VISION_MODES)[number]

export interface RuleConfig {
  /** 部隊の初期HP（2倍整数スケール）。 */
  readonly initialHp: number
  /** 近接攻撃1回で与えるダメージ（2倍整数スケール）。 */
  readonly attackPower: number
  /** 1手番の行動枠数（V3-04）。 */
  readonly slotsPerTurn: number
  /** 1部隊が1手番で使える移動力（V3-04）。 */
  readonly moveLimit: number
  /** 1時代のターン数（D-12）。 */
  readonly maxTurns: number
  /** 累計通行回数がこの値に達したマスを道路にする。 */
  readonly roadThreshold: number
  /** 海への進入を許すか（V3-01：通常は不可）。 */
  readonly seaPassable: boolean
  /** 消滅した部隊の位置。 */
  readonly offBoardTileId: TileId
  /** 初期国庫（2倍整数スケール）。 */
  readonly initialTreasury: number
  /** 補給接続した自領1マスあたりの収入。 */
  readonly connectedIncome: number
  /** 飛び地1マスあたりの収入。 */
  readonly enclaveIncome: number
  /** 初到達ボーナス収入。 */
  readonly firstArrivalIncome: number
  /** 自動回復量（2倍整数スケール）。 */
  readonly healAmount: number
  /** 経済勝利に必要な接続マス数。 */
  readonly economicVictoryTiles: number
  /** 経済勝利に必要な国庫。 */
  readonly economicVictoryTreasury: number
  readonly vpPerConnectedTile: number
  readonly vpPerEnclaveTile: number
  readonly vpPerTreasury: number
  readonly vpPerDefeat: number
  // ---- M4a ----
  /** 手番開始時の所持資金がこの値以上になるごとに行動枠 +1（昇順）。 */
  readonly treasurySlotThresholds: readonly number[]
  readonly initialScience: number
  /** 接続中の自軍首都の手番末科学基礎産出。 */
  readonly capitalScienceIncome: number
  readonly forestDefenseReduction: number
  readonly hillAttackBonus: number
  readonly defenseFacilityReduction: number
  /** 近接先制クリティカル確率（0〜100）。 */
  readonly critRatePercent: number
  readonly critBonusDamage: number
  /** 決定論 PRNG の初期シード（非負整数）。 */
  readonly rngSeed: number
  readonly resourceFirstArrivalTreasury: number
  readonly resourceBonusTreasury: number
  readonly resourceEnclaveBonusTreasury: number
  readonly resourceFirstArrivalScience: number
  readonly resourceScienceConnected: number
  readonly resourceScienceEnclave: number
  readonly ruinsExploreTreasury: number
  readonly ruinsExploreScience: number
  readonly economicFacilityCost: number
  readonly scienceFacilityCost: number
  readonly defenseFacilityCost: number
  readonly economicFacilityIncome: number
  readonly economicFacilityEnclaveIncome: number
  readonly scienceFacilityOutput: number
  readonly scienceFacilityEnclaveOutput: number
  readonly recruitCost: number
  readonly recruitMisfireTreasuryBonus: number
  readonly recruitMisfireScienceBonus: number
  readonly vpPerFacility: number
  readonly vpPerScience: number
  readonly vpPerRuins: number
  // ---- M4b ----
  readonly techEnabled: boolean
  readonly defenseRequiresCombatTech: boolean
  readonly rangedRequiresCombatTech: boolean
  readonly combatTechCost: number
  readonly navigationTechCost: number
  readonly domesticTechCost: number
  readonly medievalTechCost: number
  /** Medieval 解禁に必要な取得済み技術数（0..3）。 */
  readonly medievalRequiredTechs: number
  readonly techSpreadDelayTurns: number
  readonly domesticFacilityBonus: number
  readonly additionalResearchCost: number
  readonly additionalResearchSuccessScience: number
  readonly additionalResearchFumbleScience: number
  readonly researchFumbleRatePercent: number
  readonly rangedAttackPower: number
  readonly rangedCounterPower: number
  readonly vpPerTech: number
  // ---- M5a ----
  /** ハイブリッド霧（M5a-02〜M5a-05）を有効にするか。false なら観測射影は常に全公開（M5a-06）。 */
  readonly fogEnabled: boolean
  // ---- M5c ----
  /** 遺跡の初回領有で報酬選択フェーズ（RuinsRewardChoice）に入るか（M5c-01）。false なら従来どおり即時適用。 */
  readonly ruinsChoiceEnabled: boolean
  /** 実験: 科学・経済勝利をラウンド末（B の手番終了）にまとめて判定する。中世の解禁は即時決着しない。同時達成は VP で決める。{@link createRuleConfig} で undefined は省略扱い、非 boolean は RangeError。 */
  readonly roundEndVictory: boolean
  /** 実験: 首都陥落も B の手番終了でだけ判定する（A が奪った首都を B は自分の手番で取り返せる）。{@link createRuleConfig} で undefined は省略扱い、非 boolean は RangeError。 */
  readonly roundEndCapitalFall: boolean
  /** 実験: roundEndVictory 下で、A 手番末に経済勝利条件を満たした事実を同ラウンド B 手番終了まで維持する。{@link createRuleConfig} で undefined は省略扱い、非 boolean は RangeError。 */
  readonly roundEndEconomicLockIn: boolean
  /** 実験: roundEndVictory の同時達成 VP 比較時に、中世取得コスト分の消費科学 VP を戻して比較する。{@link createRuleConfig} で undefined は省略扱い、非 boolean は RangeError。 */
  readonly roundEndRefundScienceVp: boolean
  /** 実験: roundEndVictory で同ラウンド両者達成なら VP 差に関わらず Draw にする。{@link createRuleConfig} で undefined は省略扱い、非 boolean は RangeError。 */
  readonly roundEndSimultaneousDraw: boolean
  /** 実験: 相手が先に領有した占領敵地マスを経済勝利の接続マス数から除外し、自力初領有マスのみを数える。{@link createRuleConfig} で undefined は省略扱い、非 boolean は RangeError。 */
  readonly economicExcludeCapturedTiles: boolean
  /** 遺跡で提示する候補数（1以上の整数、M5c-02）。プールがこれ以下なら抽選せず乱数を消費しない。 */
  readonly ruinsCandidateCount: number
  /** 実験: 遺跡選択の候補プールを 5 種部族報酬（三択研究用）へ切り替える。{@link createRuleConfig} で undefined は省略扱い、非 boolean は RangeError。 */
  readonly ruinsTribePoolEnabled: boolean
  /** 実験: 資源マスの TileId ごとのバリエーション（空オブジェクトなら従来の均一資源）。 */
  readonly resourceVariants: Readonly<Record<TileId, ResourceVariant>>
  /** 実験(M9): 勢力別の経済勝利必要資金の割引量（既定 A:0, B:0、非負整数）。 */
  readonly playerEconomicTreasuryDiscount: Readonly<Record<PlayerId, number>>
  /** 実験(M9): 勢力別の中世技術解禁コストの割引量（既定 A:0, B:0、非負整数）。 */
  readonly playerMedievalCostDiscount: Readonly<Record<PlayerId, number>>
  /** 実験(M9/M10): 勢力別の霧視界拡張モード（既定 standard / first_step / first_step_once / every_step / range2）。 */
  readonly playerScoutVisionMode: Readonly<Record<PlayerId, ScoutVisionMode>>
  /** M9: 勢力別の初期所持技術（既定 A:[], B:[]。研究元扱いせず techFirstUnlockedTurn=null のまま）。 */
  readonly playerInitialTechs: Readonly<Record<PlayerId, readonly TechId[]>>
  /** M9: true かつ resourceVariants が空オブジェクトなら、盤面の defaultResourceVariants を createInitialState で適用する。 */
  readonly useBoardDefaultResourceVariants: boolean
  // ---- M15: お題システム ----
  /** お題システムを有効にするか（false の旧プリセットでは抽選・判定・VP 加算を行わない）。 */
  readonly objectivesEnabled: boolean
  /** お題を抽選・選択するターン番号（既定 3。各勢力の手番開始時に2枚引いて1枚選ぶ）。 */
  readonly objectiveDrawTurn: number
  /** お題抽選時に提示する候補枚数（既定 2）。 */
  readonly objectiveCandidateCount: number
  /** お題達成時の既定加算 VP（#9 のバランス検証で差し替えやすいパラメータ。仮値 12）。 */
  readonly objectiveVpBonus: number
  // ---- M16: 戦支度（Issue #5） ----
  /** 遺跡の回復付き報酬を満タン部隊で取ったときに付与する次攻撃（先制）ダメージ加算。0 なら従来の回復のみ。 */
  readonly warPrepAttackBonus: number
  // ---- M17: 報酬に応じたお題（Issue #18・M17-D04） ----
  /** T3 のお題抽選を、それまでに遺跡で選んだ報酬（と戦支度の付与）に連動させるか。false なら M15 と同じ抽選・乱数消費。 */
  readonly objectivesByRuinsReward: boolean
}

/** M4a の値を保つプリセット。M4b のルール切替フラグはすべて無効（false / 0）。 */
export const M4A_RULE_CONFIG: RuleConfig = Object.freeze({
  initialHp: 4,
  attackPower: 2,
  slotsPerTurn: 3,
  moveLimit: 2,
  maxTurns: 10,
  roadThreshold: 2,
  seaPassable: false,
  offBoardTileId: -1,
  initialTreasury: 0,
  connectedIncome: 2,
  enclaveIncome: 1,
  firstArrivalIncome: 1,
  healAmount: 1,
  economicVictoryTiles: 8,
  economicVictoryTreasury: 36,
  vpPerConnectedTile: 4,
  vpPerEnclaveTile: 2,
  vpPerTreasury: 1,
  vpPerDefeat: 4,
  treasurySlotThresholds: Object.freeze([12, 24]),
  initialScience: 0,
  capitalScienceIncome: 1,
  forestDefenseReduction: 1,
  hillAttackBonus: 1,
  defenseFacilityReduction: 1,
  critRatePercent: 15,
  critBonusDamage: 1,
  rngSeed: 20261129,
  resourceFirstArrivalTreasury: 1,
  resourceBonusTreasury: 2,
  resourceEnclaveBonusTreasury: 1,
  resourceFirstArrivalScience: 1,
  resourceScienceConnected: 2,
  resourceScienceEnclave: 1,
  ruinsExploreTreasury: 4,
  ruinsExploreScience: 4,
  economicFacilityCost: 6,
  scienceFacilityCost: 6,
  defenseFacilityCost: 6,
  economicFacilityIncome: 2,
  economicFacilityEnclaveIncome: 1,
  scienceFacilityOutput: 2,
  scienceFacilityEnclaveOutput: 1,
  recruitCost: 8,
  recruitMisfireTreasuryBonus: 2,
  recruitMisfireScienceBonus: 2,
  vpPerFacility: 3,
  vpPerScience: 1,
  vpPerRuins: 3,
  techEnabled: false,
  defenseRequiresCombatTech: false,
  rangedRequiresCombatTech: false,
  combatTechCost: 6,
  navigationTechCost: 6,
  domesticTechCost: 6,
  medievalTechCost: 10,
  medievalRequiredTechs: 2,
  techSpreadDelayTurns: 2,
  domesticFacilityBonus: 0,
  additionalResearchCost: 4,
  additionalResearchSuccessScience: 4,
  additionalResearchFumbleScience: 2,
  researchFumbleRatePercent: 0,
  rangedAttackPower: 2,
  rangedCounterPower: 2,
  vpPerTech: 0,
  fogEnabled: false,
  ruinsChoiceEnabled: false,
  ruinsCandidateCount: 1,
  roundEndVictory: false,
  roundEndCapitalFall: false,
  roundEndEconomicLockIn: false,
  roundEndRefundScienceVp: false,
  roundEndSimultaneousDraw: false,
  economicExcludeCapturedTiles: false,
  ruinsTribePoolEnabled: false,
  resourceVariants: Object.freeze({}),
  playerEconomicTreasuryDiscount: Object.freeze({ A: 0, B: 0 }),
  playerMedievalCostDiscount: Object.freeze({ A: 0, B: 0 }),
  playerScoutVisionMode: Object.freeze({ A: "standard", B: "standard" }),
  playerInitialTechs: Object.freeze({ A: Object.freeze([] as readonly TechId[]), B: Object.freeze([] as readonly TechId[]) }),
  useBoardDefaultResourceVariants: false,
  objectivesEnabled: false,
  objectiveDrawTurn: 3,
  objectiveCandidateCount: 2,
  objectiveVpBonus: 12,
  warPrepAttackBonus: 0,
  objectivesByRuinsReward: false,
})

/** M4b の値を保つプリセット（霧なし）。M4a の値に、技術ツリー・追加研究のファンブル・内政加算・技術 VP・戦闘技術の要件を有効にしたもの。 */
export const M4B_RULE_CONFIG: RuleConfig = Object.freeze({
  ...M4A_RULE_CONFIG,
  techEnabled: true,
  defenseRequiresCombatTech: true,
  rangedRequiresCombatTech: true,
  domesticFacilityBonus: 1,
  researchFumbleRatePercent: 15,
  vpPerTech: 5,
  fogEnabled: false,
})

/** M5a の値を保つプリセット（F6 / M5a の後方互換基準）。M4b の値にハイブリッド霧を有効にし、遺跡の選択はしない（M5c-02）。 */
export const M5A_RULE_CONFIG: RuleConfig = Object.freeze({
  ...M4B_RULE_CONFIG,
  fogEnabled: true,
  ruinsChoiceEnabled: false,
  ruinsCandidateCount: 1,
})

/** M5c の値を保つプリセット（M8 前の後方互換基準）。M5a に遺跡の選択式報酬（候補数 1）を有効にしたもの。 */
export const M5C_RULE_CONFIG: RuleConfig = Object.freeze({
  ...M5A_RULE_CONFIG,
  ruinsChoiceEnabled: true,
  ruinsCandidateCount: 1,
})

/** M8 の本番採択規則（Q1〜Q6 バランス研究結果を反映）。 */
export const M8_RULE_CONFIG: RuleConfig = Object.freeze({
  ...M5C_RULE_CONFIG,
  moveLimit: 3,
  attackPower: 3,
  medievalTechCost: 36,
  economicVictoryTreasury: 80,
  additionalResearchCost: 6,
  additionalResearchSuccessScience: 2,
  additionalResearchFumbleScience: 1,
  resourceFirstArrivalScience: 0,
  resourceScienceConnected: 0,
  resourceScienceEnclave: 0,
  ruinsCandidateCount: 3,
  ruinsTribePoolEnabled: true,
  roundEndVictory: true,
  roundEndEconomicLockIn: true,
  roundEndRefundScienceVp: true,
  economicExcludeCapturedTiles: true,
})

/** M9 の本番採択規則（M8 に加え、盤面既定の資源バリエーション適用を有効化）。 */
export const M9_RULE_CONFIG: RuleConfig = Object.freeze({
  ...M8_RULE_CONFIG,
  useBoardDefaultResourceVariants: true,
})

/** M10 の本番採択規則（M9 に加え、経済勝利の必要資金を 80 → 90 へ引き上げ）。凍結済み。 */
export const M10_RULE_CONFIG: RuleConfig = Object.freeze({
  ...M9_RULE_CONFIG,
  economicVictoryTreasury: 90,
})

/** M15 の本番採択規則（M10 に加え、T3 お題システムを有効化。仮加算 VP = 12）。凍結済み。 */
export const M15_RULE_CONFIG: RuleConfig = Object.freeze({
  ...M10_RULE_CONFIG,
  objectivesEnabled: true,
  objectiveDrawTurn: 3,
  objectiveCandidateCount: 2,
  objectiveVpBonus: 12,
})

/** M16 の本番採択規則（M15 に加え、遺跡の回復枠を「戦支度（満タン時は初撃+1）」へ置き換え）。 */
export const M16_RULE_CONFIG: RuleConfig = Object.freeze({
  ...M15_RULE_CONFIG,
  warPrepAttackBonus: 1,
})

/** M17 の本番採択規則（M16 に加え、T3 のお題抽選を遺跡で選んだ報酬に連動させる。Issue #18・M17-D04）。 */
export const M17_RULE_CONFIG: RuleConfig = Object.freeze({
  ...M16_RULE_CONFIG,
  objectivesByRuinsReward: true,
})

/** 既定値（M17）。 */
export const DEFAULT_RULE_CONFIG: RuleConfig = M17_RULE_CONFIG

/** M3 後方互換用のプリセット。M4a の追加効果をすべて無効（0）にし、行動枠は2。 */
export const M3_RULE_CONFIG: RuleConfig = Object.freeze({
  ...M4A_RULE_CONFIG,
  slotsPerTurn: 2,
  treasurySlotThresholds: Object.freeze([]),
  initialScience: 0,
  capitalScienceIncome: 0,
  forestDefenseReduction: 0,
  hillAttackBonus: 0,
  defenseFacilityReduction: 0,
  critRatePercent: 0,
  critBonusDamage: 0,
  resourceFirstArrivalTreasury: 0,
  resourceBonusTreasury: 0,
  resourceEnclaveBonusTreasury: 0,
  resourceFirstArrivalScience: 0,
  resourceScienceConnected: 0,
  resourceScienceEnclave: 0,
  ruinsExploreTreasury: 0,
  ruinsExploreScience: 0,
  economicFacilityIncome: 0,
  economicFacilityEnclaveIncome: 0,
  scienceFacilityOutput: 0,
  scienceFacilityEnclaveOutput: 0,
  recruitMisfireTreasuryBonus: 0,
  recruitMisfireScienceBonus: 0,
  vpPerFacility: 0,
  vpPerScience: 0,
  vpPerRuins: 0,
})

/** 施設種別ごとの建設コスト。 */
export function getFacilityCost(
  config: Pick<RuleConfig, "economicFacilityCost" | "scienceFacilityCost" | "defenseFacilityCost">,
  facility: FacilityType,
): number {
  switch (facility) {
    case "Economic":
      return config.economicFacilityCost
    case "Science":
      return config.scienceFacilityCost
    case "Defense":
      return config.defenseFacilityCost
  }
}

/** 旧 M9 の勢力別割引（RuleConfig の数値）を文明由来の VictoryThresholdMod として表す（stackKey は M10 文明の写像と同じ）。 */
function legacyDiscountSources(
  target: "econTreasury" | "finalTechCost",
  discount: number,
): readonly EffectSource[] {
  if (discount === 0) return []
  return [
    {
      sourceKind: "civ",
      sourceId: "civ:config",
      labelKey: "civ.config",
      effects: [{ kind: "VictoryThresholdMod", target, delta: -discount, stackKey: target === "econTreasury" ? "civ_economic" : "civ_science" }],
    },
  ]
}

/**
 * 技術ごとの習得コスト（player 指定時は M9 の勢力別中世コスト割引を反映）。中世は VictoryThresholdMod(finalTechCost) を
 * 4 レイヤーで解決し、下限 0（L4）。extraSources は島の文明・紋章の発生元。
 */
export function getTechCost(
  config: Pick<RuleConfig, "combatTechCost" | "navigationTechCost" | "domesticTechCost" | "medievalTechCost"> &
    Partial<Pick<RuleConfig, "playerMedievalCostDiscount">>,
  tech: TechId,
  player?: PlayerId,
  extraSources: readonly EffectSource[] = [],
): number {
  switch (tech) {
    case "Combat":
      return config.combatTechCost
    case "Navigation":
      return config.navigationTechCost
    case "Domestic":
      return config.domesticTechCost
    case "Medieval": {
      const discount = player === undefined ? 0 : (config.playerMedievalCostDiscount?.[player] ?? 0)
      const sources = player === undefined ? [] : [...legacyDiscountSources("finalTechCost", discount), ...extraSources]
      return resolveVictoryThresholdBreakdown({ target: "finalTechCost", base: config.medievalTechCost, sources }).value
    }
  }
}

/** 勢力ごとの経済勝利に必要な国庫閾値（M9 の勢力別割引と島の文明・紋章の VictoryThresholdMod を 4 レイヤーで反映、下限 0）。 */
export function getEconomicVictoryTreasury(
  config: Pick<RuleConfig, "economicVictoryTreasury"> & Partial<Pick<RuleConfig, "playerEconomicTreasuryDiscount">>,
  player: PlayerId,
  extraSources: readonly EffectSource[] = [],
): number {
  return getEconomicVictoryTreasuryBreakdown(config, player, extraSources).value
}

/** getEconomicVictoryTreasury の内訳つき版（HUD・テスト用）。 */
export function getEconomicVictoryTreasuryBreakdown(
  config: Pick<RuleConfig, "economicVictoryTreasury"> & Partial<Pick<RuleConfig, "playerEconomicTreasuryDiscount">>,
  player: PlayerId,
  extraSources: readonly EffectSource[] = [],
): LayeredResolution {
  const sources = [...legacyDiscountSources("econTreasury", config.playerEconomicTreasuryDiscount?.[player] ?? 0), ...extraSources]
  return resolveVictoryThresholdBreakdown({ target: "econTreasury", base: config.economicVictoryTreasury, sources })
}

const POSITIVE_INTEGER_KEYS = [
  "initialHp",
  "attackPower",
  "slotsPerTurn",
  "moveLimit",
  "maxTurns",
  "roadThreshold",
  "economicVictoryTiles",
  "economicVictoryTreasury",
  "rangedAttackPower",
  "rangedCounterPower",
  "ruinsCandidateCount",
  "objectiveDrawTurn",
  "objectiveCandidateCount",
] as const

const NON_NEGATIVE_INTEGER_KEYS = [
  "initialTreasury",
  "connectedIncome",
  "enclaveIncome",
  "firstArrivalIncome",
  "healAmount",
  "vpPerConnectedTile",
  "vpPerEnclaveTile",
  "vpPerTreasury",
  "vpPerDefeat",
  "initialScience",
  "capitalScienceIncome",
  "forestDefenseReduction",
  "hillAttackBonus",
  "defenseFacilityReduction",
  "critBonusDamage",
  "rngSeed",
  "resourceFirstArrivalTreasury",
  "resourceBonusTreasury",
  "resourceEnclaveBonusTreasury",
  "resourceFirstArrivalScience",
  "resourceScienceConnected",
  "resourceScienceEnclave",
  "ruinsExploreTreasury",
  "ruinsExploreScience",
  "economicFacilityCost",
  "scienceFacilityCost",
  "defenseFacilityCost",
  "economicFacilityIncome",
  "economicFacilityEnclaveIncome",
  "scienceFacilityOutput",
  "scienceFacilityEnclaveOutput",
  "recruitCost",
  "recruitMisfireTreasuryBonus",
  "recruitMisfireScienceBonus",
  "vpPerFacility",
  "vpPerScience",
  "vpPerRuins",
  "combatTechCost",
  "navigationTechCost",
  "domesticTechCost",
  "medievalTechCost",
  "techSpreadDelayTurns",
  "domesticFacilityBonus",
  "additionalResearchCost",
  "additionalResearchSuccessScience",
  "additionalResearchFumbleScience",
  "vpPerTech",
  "objectiveVpBonus",
  "warPrepAttackBonus",
] as const

const BOOLEAN_KEYS = [
  "techEnabled",
  "defenseRequiresCombatTech",
  "rangedRequiresCombatTech",
  "fogEnabled",
  "ruinsChoiceEnabled",
  "roundEndVictory",
  "roundEndCapitalFall",
  "roundEndEconomicLockIn",
  "roundEndRefundScienceVp",
  "roundEndSimultaneousDraw",
  "economicExcludeCapturedTiles",
  "ruinsTribePoolEnabled",
  "useBoardDefaultResourceVariants",
  "objectivesEnabled",
  "objectivesByRuinsReward",
] as const

function normalizePlayerRecord<T>(
  value: unknown,
  fieldName: string,
  fallback: T,
  parseEntry: (rawEntry: unknown, player: PlayerId) => T,
): Readonly<Record<PlayerId, T>> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new RangeError(`RuleConfig.${fieldName} はオブジェクトでなければならない: ${formatInvalidValue(value)}`)
  }
  for (const key of Object.keys(value)) {
    if (key !== "A" && key !== "B") {
      throw new RangeError(`RuleConfig.${fieldName} のキーは A または B でなければならない: ${key}`)
    }
  }
  const raw = value as Record<string, unknown>
  const out: Record<PlayerId, T> = { A: fallback, B: fallback }
  for (const p of ["A", "B"] as const) {
    const entry = raw[p]
    if (entry !== undefined) out[p] = parseEntry(entry, p)
  }
  return Object.freeze(out)
}

function normalizePlayerDiscountMap(value: unknown, fieldName: string): Readonly<Record<PlayerId, number>> {
  return normalizePlayerRecord(value, fieldName, 0, (v, p) => {
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0) {
      throw new RangeError(`RuleConfig.${fieldName}.${p} は0以上の整数でなければならない: ${formatInvalidValue(v)}`)
    }
    return v
  })
}

const VALID_SCOUT_MODES: ReadonlySet<string> = new Set(SCOUT_VISION_MODES)

function normalizeScoutVisionMap(value: unknown): Readonly<Record<PlayerId, ScoutVisionMode>> {
  return normalizePlayerRecord(value, "playerScoutVisionMode", "standard", (v, p) => {
    if (typeof v !== "string" || !VALID_SCOUT_MODES.has(v)) {
      throw new RangeError(`RuleConfig.playerScoutVisionMode.${p} は既知の視界モードでなければならない: ${formatInvalidValue(v)}`)
    }
    return v as ScoutVisionMode
  })
}

const VALID_TECH_IDS: ReadonlySet<string> = new Set(TECH_IDS)
const EMPTY_TECHS: readonly TechId[] = Object.freeze([])

function normalizePlayerInitialTechs(value: unknown): Readonly<Record<PlayerId, readonly TechId[]>> {
  return normalizePlayerRecord(value, "playerInitialTechs", EMPTY_TECHS, (v, p) => {
    if (!Array.isArray(v)) {
      throw new RangeError(`RuleConfig.playerInitialTechs.${p} は配列でなければならない: ${formatInvalidValue(v)}`)
    }
    const picked = new Set<TechId>()
    for (const item of v) {
      if (typeof item !== "string" || !VALID_TECH_IDS.has(item)) {
        throw new RangeError(`RuleConfig.playerInitialTechs.${p} に未知の技術 ID がある: ${formatInvalidValue(item)}`)
      }
      picked.add(item as TechId)
    }
    return Object.freeze(TECH_IDS.filter((t) => picked.has(t)))
  })
}

function formatInvalidValue(value: unknown): string {
  try {
    return String(value)
  } catch {
    return Object.prototype.toString.call(value)
  }
}

/**
 * 既定値に上書きを重ねた、凍結済みの設定を返す。不正な値は RangeError。
 * Partial<RuleConfig> で値が undefined のキーは省略扱いとして既定値を継承する。
 * それ以外の非 boolean・範囲外の値は RangeError で拒否する（roundEndVictory / roundEndCapitalFall も含む既存の全フラグ共通仕様）。
 */
export function createRuleConfig(overrides: Partial<RuleConfig> = {}): RuleConfig {
  const merged: RuleConfig = { ...DEFAULT_RULE_CONFIG }
  const writable = merged as { -readonly [K in keyof RuleConfig]: RuleConfig[K] }
  for (const key of Object.keys(overrides) as (keyof RuleConfig)[]) {
    const value = overrides[key]
    if (value !== undefined) (writable[key] as RuleConfig[typeof key]) = value
  }
  for (const key of POSITIVE_INTEGER_KEYS) {
    if (!Number.isInteger(merged[key]) || merged[key] < 1) {
      throw new RangeError(`RuleConfig.${key} は1以上の整数でなければならない: ${formatInvalidValue(merged[key])}`)
    }
  }
  for (const key of NON_NEGATIVE_INTEGER_KEYS) {
    if (!Number.isInteger(merged[key]) || merged[key] < 0) {
      throw new RangeError(`RuleConfig.${key} は0以上の整数でなければならない: ${formatInvalidValue(merged[key])}`)
    }
  }
  if (!Number.isInteger(merged.critRatePercent) || merged.critRatePercent < 0 || merged.critRatePercent > 100) {
    throw new RangeError(`RuleConfig.critRatePercent は0〜100の整数でなければならない: ${formatInvalidValue(merged.critRatePercent)}`)
  }
  if (
    !Number.isInteger(merged.researchFumbleRatePercent) ||
    merged.researchFumbleRatePercent < 0 ||
    merged.researchFumbleRatePercent > 100
  ) {
    throw new RangeError(
      `RuleConfig.researchFumbleRatePercent は0〜100の整数でなければならない: ${formatInvalidValue(merged.researchFumbleRatePercent)}`,
    )
  }
  if (!Number.isInteger(merged.medievalRequiredTechs) || merged.medievalRequiredTechs < 0 || merged.medievalRequiredTechs > 3) {
    throw new RangeError(`RuleConfig.medievalRequiredTechs は0〜3の整数でなければならない: ${formatInvalidValue(merged.medievalRequiredTechs)}`)
  }
  for (const key of BOOLEAN_KEYS) {
    if (typeof merged[key] !== "boolean") {
      throw new RangeError(`RuleConfig.${key} は真偽値でなければならない: ${formatInvalidValue(merged[key])}`)
    }
  }
  const thresholds = merged.treasurySlotThresholds
  if (!Array.isArray(thresholds)) {
    throw new RangeError(`RuleConfig.treasurySlotThresholds は配列でなければならない: ${formatInvalidValue(thresholds)}`)
  }
  thresholds.forEach((value, i) => {
    if (!Number.isInteger(value) || value < 0 || (i > 0 && value <= thresholds[i - 1])) {
      throw new RangeError(
        `RuleConfig.treasurySlotThresholds は0以上の整数の厳密な昇順でなければならない: [${thresholds.map(formatInvalidValue).join(", ")}]`,
      )
    }
  })
  writable.treasurySlotThresholds = Object.freeze([...thresholds])
  if (typeof merged.seaPassable !== "boolean") {
    throw new RangeError(`RuleConfig.seaPassable は真偽値でなければならない: ${formatInvalidValue(merged.seaPassable)}`)
  }
  if (!Number.isInteger(merged.offBoardTileId) || merged.offBoardTileId >= 0) {
    throw new RangeError(`RuleConfig.offBoardTileId は負の整数でなければならない: ${formatInvalidValue(merged.offBoardTileId)}`)
  }
  const rv = merged.resourceVariants
  if (rv === null || typeof rv !== "object" || Array.isArray(rv)) {
    throw new RangeError(`RuleConfig.resourceVariants はオブジェクトでなければならない: ${formatInvalidValue(rv)}`)
  }
  const cleanVariants: Record<TileId, ResourceVariant> = {}
  const tileKeyRe = /^(0|[1-9]\d*)$/
  const validVariants: ReadonlySet<string> = new Set(RESOURCE_VARIANTS)
  for (const key of Object.keys(rv)) {
    if (!tileKeyRe.test(key)) {
      throw new RangeError(`RuleConfig.resourceVariants のキーは0以上の整数でなければならない: ${key}`)
    }
    const variant = (rv as Record<string, unknown>)[key]
    if (typeof variant !== "string" || !validVariants.has(variant)) {
      throw new RangeError(
        `RuleConfig.resourceVariants[${key}] は既知の資源バリエーションでなければならない: ${formatInvalidValue(variant)}`,
      )
    }
    cleanVariants[Number(key) as TileId] = variant as ResourceVariant
  }
  writable.resourceVariants = Object.freeze(cleanVariants)
  writable.playerEconomicTreasuryDiscount = normalizePlayerDiscountMap(
    merged.playerEconomicTreasuryDiscount,
    "playerEconomicTreasuryDiscount",
  )
  writable.playerMedievalCostDiscount = normalizePlayerDiscountMap(
    merged.playerMedievalCostDiscount,
    "playerMedievalCostDiscount",
  )
  writable.playerScoutVisionMode = normalizeScoutVisionMap(merged.playerScoutVisionMode)
  writable.playerInitialTechs = normalizePlayerInitialTechs(merged.playerInitialTechs)
  return Object.freeze(merged)
}

export { buildRulesetFromRuleConfig } from "./islands/classic-compat.ts"
