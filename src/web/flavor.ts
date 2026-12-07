// M11: 古代地中海モチーフのフレーバーテキスト・ルールガイド・勝利エピローグ（完全純粋モジュール）。
// DOM・ブラウザAPI・時刻・乱数には一切依存しない。
import type { CivilizationId } from "../core/civilizations.ts"
import type { FacilityType, PlayerId, TechId, VictoryReason, Winner } from "../core/types.ts"

export interface CivilizationFlavor {
  readonly title: string
  readonly emblem: string
  readonly tagline: string
  readonly lore: string
  readonly strategyHint: string
}

export const CIVILIZATION_FLAVOR: Readonly<Record<CivilizationId, CivilizationFlavor>> = Object.freeze({
  none: Object.freeze({
    title: "自由都市同盟",
    emblem: "⚖",
    tagline: "均衡と適応の王道ポリス",
    lore: "特定の教義に偏らず、交易・軍事・学芸のすべてを状況に応じて編み上げる柔軟な地中海都市同盟。",
    strategyHint: "序盤は鉄と遺跡を確保しつつ、相手の動きを見て経済・科学・制覇を自在に切り替えられます。",
  }),
  military: Object.freeze({
    title: "スパルタ重装都市",
    emblem: "⚔",
    tagline: "開戦即応・遠距離戦と城砦の先駆者",
    lore: "青銅の槍と石積みの防壁で鍛え抜かれた軍事都市。開戦初手から戦闘技術を体得し、遠距離斉射で前線を制圧する。",
    strategyHint: "初期から「長距離攻撃」と「防衛施設」が可能。丘や森を背に有利な消耗戦から首都陥落を狙えます。",
  }),
  economic: Object.freeze({
    title: "フェニキア交易港",
    emblem: "⚱",
    tagline: "黄金の航路で覇権を購う海上商都",
    lore: "紫貝の染料と杉材の船団で東地中海の富を集積する大商都。通常より少ない国庫（90→84）で繁栄の頂点へ達する。",
    strategyHint: "自力開拓の接続領土8マスと経済施設を重ね、資金84到達の経済勝利ロックインを最速で狙えます。",
  }),
  science: Object.freeze({
    title: "アレクサンドリア学芸都市",
    emblem: "☀",
    tagline: "灯台と大図書館が拓く新時代",
    lore: "パピルスの巻物と天体観測儀が集う知の都。先行2系統から「中世」へ至る学問的飛躍のコストが軽減（36→32）される。",
    strategyHint: "鉱石マスと科学施設で科学を伸ばし、技術伝播を逆手に取りつつ中世32で一気に科学勝利を掴めます。",
  }),
  scout: Object.freeze({
    title: "クレタ先遣航路団",
    emblem: "👁",
    tagline: "未知の霧を読み切る地中海の先駆者",
    lore: "俊足の斥候船と灯火の連絡網を駆使し、毎手番の最初の1歩目で周囲の地形・遺跡・敵影を鋭く見抜く偵察都市。",
    strategyHint: "各手番最初の1歩で隣接マスまで霧が晴れるため、遺跡3択や鉱石・敵補給線の急所を先んじて押さえられます。",
  }),
})

export interface RuinsFlavor {
  readonly emblem: string
  readonly tribeTitle: string
  readonly story: string
}

export const RUINS_FLAVOR: Readonly<Record<string, RuinsFlavor>> = Object.freeze({
  classic_ruins_cache: Object.freeze({
    emblem: "🏺",
    tribeTitle: "古代王墓の遺物",
    story: "崩れた大理石の回廊から、かつての海洋王国の蔵書と金貨が発見された。",
  }),
  tribe_merchant: Object.freeze({
    emblem: "🪙",
    tribeTitle: "琥珀交易の隊商部族",
    story: "内陸のキャラバンを束ねる商人衆が、通り道の安全保障と引き換えに莫大な金貨を差し出した。",
  }),
  tribe_scholars: Object.freeze({
    emblem: "📜",
    tribeTitle: "星読みの隠者学派",
    story: "古い円形神殿で暦と測量術を護り続けていた賢者たちが、その秘伝書を惜しみなく託した。",
  }),
  tribe_vanguard: Object.freeze({
    emblem: "🛡",
    tribeTitle: "山岳の傭兵氏族",
    story: "武勇を尊ぶ部族の鍛冶師と薬草師が前線に駆けつけ、傷ついた部隊を癒やし軍資金を献じた。",
  }),
  tribe_balanced: Object.freeze({
    emblem: "🫒",
    tribeTitle: "オリーブ山の自治村落",
    story: "豊かな段々畑と石造の書庫を保つ古き共同体が、同盟の証として富と知恵の両方を分け与えた。",
  }),
  tribe_expedition: Object.freeze({
    emblem: "⛺",
    tribeTitle: "海峡の案内人部族",
    story: "地中海の風と獣道を知り尽くした先導者たちが、野営の補給品と交易銀貨を提供した。",
  }),
})

export interface TechFlavor {
  readonly epithet: string
  readonly lore: string
  readonly tacticalNote: string
}

export const TECH_FLAVOR: Readonly<Record<TechId, TechFlavor>> = Object.freeze({
  Combat: Object.freeze({
    epithet: "青銅弩砲と城砦術",
    lore: "射程を伸ばす捻じりバネ式投射機と石積みの防塁が戦場を変える。",
    tacticalNote: "歩く前の距離2長距離攻撃・防衛施設建設・首都自動防衛を解禁",
  }),
  Navigation: Object.freeze({
    epithet: "三段櫂船と星座航法",
    lore: "松脂で防水した船体と北極星を頼りに、内海の波濤を道へと変える。",
    tacticalNote: "海への進入・海上戦闘・2回通行で海上航路（接続橋）を構築",
  }),
  Domestic: Object.freeze({
    epithet: "灌漑水路と測量課税",
    lore: "石造の水道橋と土地台帳が都市の工房・書庫の生産力を底上げする。",
    tacticalNote: "すべての接続済み経済・科学施設の毎ターン産出 +1",
  }),
  Medieval: Object.freeze({
    epithet: "次代への黎明",
    lore: "古典世界の知と富を束ね、新しい時代の幕を開ける国家的大事業。",
    tacticalNote: "先行3系統のうち2つを取得後に解禁すると科学勝利（B手番末判定・伝播なし）",
  }),
})

export interface FacilityFlavor {
  readonly title: string
  readonly tacticalNote: string
}

export const FACILITY_FLAVOR: Readonly<Record<FacilityType, FacilityFlavor>> = Object.freeze({
  Economic: Object.freeze({
    title: "経済施設（市場・交易倉）",
    tacticalNote: "接続時毎ターン資金+2（内政+1）・占領されても相手が利用可",
  }),
  Science: Object.freeze({
    title: "科学施設（書庫・観測所）",
    tacticalNote: "接続時毎ターン科学+2（内政+1）・占領されても相手が利用可",
  }),
  Defense: Object.freeze({
    title: "防衛施設（石造城塞）",
    tacticalNote: "要戦闘技術。先制/射撃ダメージ軽減(-1)＋長距離反撃付与（占領で破壊）",
  }),
})

export interface RuleGuideSection {
  readonly title: string
  readonly badge: string
  readonly items: readonly string[]
}

export const RULE_GUIDE_SECTIONS: readonly RuleGuideSection[] = Object.freeze([
  Object.freeze({
    badge: "VICTORY",
    title: "4つの決着（最大10ターン）",
    items: [
      "軍事制覇：相手の首都に部隊を留めて手番を終えると、その場で即時勝利。",
      "科学勝利：先行3技術（戦闘・航海・内政）のうち2つ＋「中世」解禁（B手番末に判定）。",
      "経済勝利：自力で初回領有した接続領土8以上かつ所持資金90以上（経済文明は84、B手番末に判定）。",
      "10ターン決着：未決着なら領土・資金・施設・技術・撃破・遺跡の総合VPで勝敗を決定。",
    ],
  }),
  Object.freeze({
    badge: "TURN",
    title: "手番と行動枠",
    items: [
      "1手番に行動できる部隊数には上限（初期3枠、所持資金12・24ごとに+1枠）があります。",
      "1部隊は1手番に最大3歩移動できます。途中で止めて別部隊へ切り替えることも可能です。",
      "領有と首都陥落は「手番終了時に滞在しているマス」だけで確定します（通過マスは領有しない）。",
      "施設建設・長距離攻撃は「まだ歩いていない部隊」だけが実行できます（撃破以外で回復・徴兵を活用）。",
    ],
  }),
  Object.freeze({
    badge: "TERRAIN",
    title: "地形・道路・資源・遺跡",
    items: [
      "森は防御時に先制ダメージ-1、丘は動かず滞在後の先制/射撃+1。山は進入不可。",
      "同じマスを累計2回通ると「道路」（海は「航路」）になり、中立でも首都の補給線をつなぎます。",
      "⚒鉄（6×6初期側）は本国接続で徴兵費-2。◈鉱石（外周）は先着科学+2・毎ターン科学+1。",
      "☆遺跡は初領有時に部族報酬3候補から1つを選べます（行動枠0）。",
    ],
  }),
  Object.freeze({
    badge: "FOG & TECH",
    title: "戦場の霧と技術伝播",
    items: [
      "未探索（暗い霧）の先1マス外の敵部隊は見えますが、地形・防衛施設・敵国庫は秘匿されます。",
      "探索済み・視界外は最後に見た状態の「記憶」として淡色で表示されます。",
      "先行技術（戦闘・航海・内政）が解禁されると、2ターン後の相手手番開始時に自動伝播します（中世は除く）。",
    ],
  }),
])

export interface VictoryEpilogue {
  readonly title: string
  readonly subtitle: string
  readonly body: string
}

export function formatVictoryEpilogue(
  winner: Winner,
  victoryReason: VictoryReason,
  civilizations: Readonly<Record<PlayerId, CivilizationId>>,
): VictoryEpilogue {
  if (winner === "Draw" || victoryReason === "Draw") {
    return {
      title: "歴史は均衡を刻んだ（引き分け）",
      subtitle: "二大勢力は一歩も譲らず、古代地中海の覇権は次代へと委ねられた",
      body: `東方の「${CIVILIZATION_FLAVOR[civilizations.A].title}」と西方の「${CIVILIZATION_FLAVOR[civilizations.B].title}」は、10ターンの攻防の末に完全な均衡へ至った。商船と軍旗が交錯する海峡の向こうに、次の時代の夜明けが待っている。`,
    }
  }
  const winPlayer: PlayerId = winner === "WinnerA" ? "A" : "B"
  const losePlayer: PlayerId = winPlayer === "A" ? "B" : "A"
  const winCiv = CIVILIZATION_FLAVOR[civilizations[winPlayer]]
  const loseCiv = CIVILIZATION_FLAVOR[civilizations[losePlayer]]
  const winLabel = `勢力${winPlayer}「${winCiv.title}」`
  const loseLabel = `勢力${losePlayer}「${loseCiv.title}」`

  switch (victoryReason) {
    case "CapitalFall":
      return {
        title: `${winLabel}、敵都を制圧！`,
        subtitle: "軍事制覇による完全勝利",
        body: `${winCiv.title}の精鋭はついに${loseLabel}の首都城門を突破し、その王旗を掲げた。補給線を断ち、前線の要衝を押さえ切った電撃の勝利は、地中海世界の勢力図を一夜で塗り替えた。`,
      }
    case "ScienceVictory":
      return {
        title: `${winLabel}、新時代の知を拓く！`,
        subtitle: "「中世」到達による科学勝利",
        body: `${winCiv.title}の書庫と職人たちは古代の英知を結集し、${loseLabel}に先んじて中世の扉を押し開いた。航海術・測量・築城のすべてを統合したその文明は、戦わずして時代の覇者となった。`,
      }
    case "EconomicVictory":
      return {
        title: `${winLabel}、空前の繁栄を達成！`,
        subtitle: "連結領土と国庫による経済勝利",
        body: `途切れぬ街道と航路網、満ち溢れる黄金の国庫——${winCiv.title}は安定した8本以上の接続領土と盤石な財政を築き上げた。${loseLabel}もその商圏と繁栄の前に覇権を認めるほかなかった。`,
      }
    case "VpVictory":
    case "None":
      return {
        title: `${winLabel}、十年の歴史を制す！`,
        subtitle: "総合VP（文明の到達点）による判定勝利",
        body: `10ターンの激戦を終え、開拓した領土、築いた施設、蓄えた富と科学、そして軍功のすべてが計量された。${winCiv.title}の総合力は${loseLabel}を上回り、古代地中海における主導権を確立した。`,
      }
  }
}
