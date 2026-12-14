// 島1『星冠の白亜神域（Aeterna Astral Sanctuary）』。M10 ルールの無劣化再現＋世界観の全面差し替え（仕様 archipelago-flavor-and-islands.md §4）。
import { createEpilogueFormatter } from "./shared.ts"
import type { CivilizationLabel, IslandFlavorDefinition } from "./types.ts"

const label = (name: string, shortLabel: string, emblem: string, desc: string) => Object.freeze({ name, shortLabel, emblem, desc })
const civ = (title: string, emblem: string, tagline: string, lore: string, strategyHint: string): CivilizationLabel =>
  Object.freeze({ title, emblem, tagline, lore, strategyHint })

const civilizations: Readonly<Record<string, CivilizationLabel>> = Object.freeze({
  astral_none: civ(
    "白亜自由都市盟",
    "⚖",
    "星辰に偏らぬ天空ポリスの連合",
    "特定の教義に偏らず、交易・武力・星読みのすべてを状況に応じて編み上げる、雲海の上の自由都市連合。",
    "序盤は星鉄と星晶鉱を確保しつつ、相手の動きを見て経済・科学・制覇を自在に切り替えられます。",
  ),
  astral_military: civ(
    "星槍衛団",
    "⚔",
    "開戦即応・星銅の投槍と白亜の城壁",
    "白亜の城壁と星銅の投槍を操る守護騎士団。開戦の初手から戦闘技術を体得し、投槍の斉射で前線を制圧する。",
    "初期から「長距離攻撃」と「防衛施設」が可能。丘や月桂樹叢を背に、有利な消耗戦から神殿の陥落を狙えます。",
  ),
  astral_economic: civ(
    "天秤星港",
    "⚱",
    "雲海交易路と星貨の流通を司る商都",
    "雲海の交易路と星貨の流通を握る商業都市。通常より少ない国庫（90→84）で繁栄の頂点へ達する。",
    "接続領土8マスと天秤の市場を重ね、資金84到達の経済勝利ロックインを最速で狙えます。",
  ),
  astral_science: civ(
    "星盤天文院",
    "☀",
    "巨大な星盤が開く星暦時代",
    "巨大な星盤と星晶レンズで新時代を観測する学府。「星暦時代」へ至る学問的飛躍のコストが軽減（36→32）される。",
    "星晶鉱と星盤書庫で科学を伸ばし、技術伝播を逆手に取りつつ星暦32で一気に科学勝利を掴めます。",
  ),
  astral_scout: civ(
    "雲翼先遣隊",
    "👁",
    "雲海の気流を読み、霧の先を先視する斥候団",
    "雲海の気流を読み、各手番の最初の1歩で周囲の地形・遺跡・敵影を鋭く見抜く斥候団。",
    "最初の1歩で隣接マスまで霧が晴れるため、神殿跡の三択や星晶鉱・敵補給線の急所を先んじて押さえられます。",
  ),
})

export const ASTRAL_SANCTUARY_FLAVOR: IslandFlavorDefinition = Object.freeze({
  islandId: "astral_sanctuary",
  title: "星冠の白亜神域",
  englishTitle: "Aeterna Astral Sanctuary",
  tagline: "雲海の上、白亜の神殿が星辰の覇権を競う王道の10ターン。",
  badge: "✦",
  featureTags: ["王道バランス", "3勝ち筋が拮抗", "星暦時代"],
  ruleSummary: "M10 ルールを無劣化で再現（経済 接続8・資金90／星暦時代コスト36）。表現だけが白亜と星海の新世界になる。",
  estimatedTime: "10ターン / 約5分",
  themeTokens: Object.freeze({
    bg: "#10243b",
    bgDeep: "#0a1626",
    card: "#1b3554",
    card2: "#24456b",
    accent: "#d4a64a",
    accentBright: "#f0c96b",
    border: "#3a5d86",
    text: "#f4efe4",
    muted: "#a9b7c9",
    seaFrame: "#274a73",
    danger: "#e25b5b",
    colorScheme: "dark",
  }),
  boardPalette: Object.freeze({
    terrain: Object.freeze({
      Plain: "#f1ecdc",
      Forest: "#a9cfae",
      Hill: "#e3d3b0",
      Resource: "#f3deaa",
      ResourceIron: "#cfd8e6",
      ResourceOre: "#c3d6f7",
      Ruins: "#e4dcf3",
      RuinsExplored: "#dedacd",
      Sea: "#9fc4ec",
      Mountain: "#dfe3ea",
    }),
    memoryFill: Object.freeze({
      Plain: "#d9d6c9",
      Forest: "#9db7a1",
      Hill: "#cbbfa4",
      Resource: "#dcd2b0",
      ResourceIron: "#c4cbd6",
      ResourceOre: "#bccbe3",
      Ruins: "#d6d1e0",
      RuinsExplored: "#d2cfc6",
      Sea: "#a9bcd2",
      Mountain: "#cbced4",
    }),
  }),
  terrainLabels: Object.freeze({
    Land: label("白亜の浮島", "陸", "⛰", "星図が刻まれた白亜の大地。"),
    Sea: label("星雲の淵", "海", "〜", "雲海の淵。航海術があれば渡れ、2回通ると航路になる。"),
    Mountain: label("白亜の尖峰", "山", "▲", "進入できない大理石の峰。"),
  }),
  featureLabels: Object.freeze({
    Plain: label("白亜の草原", "陸", "🌾", "特徴のない白亜の草原。"),
    Forest: label("銀葉の月桂樹叢", "森", "♣", "防御時に先制ダメージ-1。"),
    Hill: label("大理石の段丘", "丘", "△", "動かず滞在すると先制・射撃+1。"),
    Resource: label("星の資源", "資源", "◆", "接続すると恩恵がある。"),
    Ruins: label("崩れた星辰神殿", "遺跡", "☆", "初領有で星の継承者5部族のうち3候補から1つを選べる。"),
    RuinsExplored: label("鎮まった神殿跡", "遺跡済", "☆", "継承者から報酬を受け取った神殿跡。"),
  }),
  resourceLabels: Object.freeze({
    Resource: label("星麦", "◆星麦", "🌾", "黄金の星麦。接続すると資金が増える。"),
    iron_recruit_0t: label("星鉄", "⚒星鉄", "⚒", "鍛造された星鉄。接続で徴兵費-2。"),
    ore_front: label("星晶鉱", "◈星晶", "◈", "青く光る星晶鉱。先着科学+2・安定科学+1。"),
    grain: label("星麦", "◆星麦", "🌾", "先着資金・安定資金の恩恵。"),
    ore1: label("星晶鉱", "◈星晶", "◈", "先着科学+1・安定科学+1"),
    ore2: label("星晶鉱+", "◈星晶", "◈", "安定科学 接続+2 / 飛地+1"),
    iron_recruit: label("星鉄(徴兵)", "⚒星鉄", "⚒", "接続で徴兵費-2・資金+1"),
    iron_heal: label("星鉄(回復)", "⚒星鉄", "⚒", "接続で自動回復+1・資金+1"),
    iron_heal_0t: label("星鉄(回復)", "⚒星鉄", "⚒", "接続で自動回復+1"),
    iron_atk: label("星鉄(攻撃)", "⚒星鉄", "⚒", "接続で近接攻撃力+1"),
    iron_fac_0t: label("星鉄(建設)", "⚒星鉄", "⚒", "接続で施設建設費-2"),
    iron_rec_sci: label("星鉄・星晶", "⚒星鉄", "⚒", "接続で徴兵費-2・接続科学+1"),
  }),
  facilityLabels: Object.freeze({
    Economic: Object.freeze({ title: "天秤の市場", shortLabel: "市", tacticalNote: "接続時 毎ターン資金+2（内政+1）。占領されても相手が利用できる。" }),
    Science: Object.freeze({ title: "星盤書庫", shortLabel: "星", tacticalNote: "接続時 毎ターン科学+2（内政+1）。占領されても相手が利用できる。" }),
    Defense: Object.freeze({ title: "白亜の星堡", shortLabel: "堡", tacticalNote: "要戦闘技術。先制・射撃ダメージ-1と長距離反撃を付与（占領で破壊）。" }),
  }),
  techLabels: Object.freeze({
    Combat: Object.freeze({
      title: "星槍術",
      epithet: "星銅の投槍と星堡築城術",
      lore: "星銅の投槍を雲海へ投じる術と、白亜の星堡を築く石工術が戦場を変える。",
      tacticalNote: "歩く前の距離2長距離攻撃・防衛施設建設・首都自動防衛を解禁",
    }),
    Navigation: Object.freeze({
      title: "雲海航法",
      epithet: "雲帆船と星座航法",
      lore: "雲帆の舟と星座を頼りに、雲海の淵を道へと変える。",
      tacticalNote: "海への進入・海上戦闘・2回通行で航路（接続橋）を構築",
    }),
    Domestic: Object.freeze({
      title: "星図内政",
      epithet: "星図測量と神域の課税",
      lore: "星図に基づく測量と徴税が、市場と書庫の生産力を底上げする。",
      tacticalNote: "すべての接続済み経済・科学施設の毎ターン産出 +1",
    }),
    Medieval: Object.freeze({
      title: "星暦時代",
      epithet: "星暦時代への扉",
      lore: "星辰の周期を束ね、新しい時代「星暦」の扉を開く国家的大事業。",
      tacticalNote: "先行3系統のうち2つを取得後に解禁すると科学勝利（B手番末判定・伝播なし）",
    }),
  }),
  civilizations,
  ruins: Object.freeze({
    classic_ruins_cache: Object.freeze({ emblem: "🏺", tribeTitle: "星辰神殿の遺物", story: "崩れた大理石の柱廊から、天空の観測者たちの星図と星貨が見つかった。" }),
    tribe_merchant: Object.freeze({ emblem: "🪙", tribeTitle: "星商の隊商", story: "雲海を渡る商人衆が、航路の安全と引き換えに星貨の山を差し出した。" }),
    tribe_scholars: Object.freeze({ emblem: "📜", tribeTitle: "星読の修道士", story: "星盤の暦を守り続けた修道士たちが、秘伝の観測録を惜しみなく託した。" }),
    tribe_vanguard: Object.freeze({ emblem: "🛡", tribeTitle: "星鍛冶の衛士", story: "星鉄を鍛える衛士たちが前線に駆けつけ、傷ついた部隊を癒やし軍資金を献じた。" }),
    tribe_balanced: Object.freeze({ emblem: "🌿", tribeTitle: "月桂の隠れ里", story: "月桂樹に囲まれた里が、同盟の証として富と知恵の両方を分け与えた。" }),
    tribe_expedition: Object.freeze({ emblem: "⛵", tribeTitle: "雲海の水先人", story: "雲海の気流を知り尽くした水先人たちが、野営の補給品と星銀貨を提供した。" }),
  }),
  emblems: Object.freeze({}),
  ruleGuideSections: Object.freeze([
    Object.freeze({
      badge: "VICTORY",
      title: "4つの決着（最大10ターン）",
      items: [
        "軍事制覇：相手の神殿（首都）に部隊を留めて手番を終えると、その場で即時勝利。",
        "科学勝利：先行3技術（星槍術・雲海航法・星図内政）のうち2つ＋「星暦時代」解禁（B手番末に判定）。",
        "経済勝利：自力で初回領有した接続領土8以上かつ所持資金90以上（天秤星港は84、B手番末に判定）。",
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
        "施設建設・長距離攻撃は「まだ歩いていない部隊」だけが実行できます。",
      ],
    }),
    Object.freeze({
      badge: "TERRAIN",
      title: "地形・道路・資源・遺跡",
      items: [
        "月桂樹叢は防御時に先制ダメージ-1、段丘は動かず滞在した後の先制・射撃+1。白亜の尖峰は進入不可。",
        "同じマスを累計2回通ると「道路」（雲海の淵は「航路」）になり、中立でも首都の補給線をつなぎます。",
        "⚒星鉄は本国接続で徴兵費-2。◈星晶鉱は先着科学+2・毎ターン科学+1。",
        "☆星辰神殿は初領有時に、星の継承者5部族のうち3候補から1つを選べます（行動枠0）。",
      ],
    }),
    Object.freeze({
      badge: "FOG & TECH",
      title: "戦場の霧と技術伝播",
      items: [
        "未探索（霧）の先1マス外の敵部隊は見えますが、地形・防衛施設・敵国庫は秘匿されます。",
        "探索済み・視界外は最後に見た状態の「記憶」として淡色で表示されます。",
        "先行技術が解禁されると、2ターン後の相手手番開始時に自動伝播します（星暦時代は除く）。",
      ],
    }),
  ]),
  formatVictoryEpilogue: createEpilogueFormatter(civilizations, {
    drawTitle: "星辰は均衡を刻んだ（引き分け）",
    drawSubtitle: "二つの神域は一歩も譲らず、星暦への扉は次代へ委ねられた",
    drawBody: "「{A}」と「{B}」は10ターンの攻防の末に完全な均衡へ至った。雲海の向こうで星盤がゆっくりと回り、次の星辰の巡りを告げている。",
    headlines: {
      capital: "{winLabel}、敵の神殿を制圧！",
      science: "{winLabel}、星暦の扉を開く！",
      economic: "{winLabel}、星貨の繁栄を極める！",
      vp: "{winLabel}、十年の星巡りを制す！",
    },
    capital: {
      subtitle: "軍事制覇による完全勝利",
      body: "{win}の精鋭はついに{loseLabel}の神殿へ踏み入り、星冠の旗を掲げた。補給線を断ち、要衝を押さえ切った電撃の勝利は、雲海の勢力図を一夜で塗り替えた。",
    },
    science: {
      subtitle: "「星暦時代」到達による科学勝利",
      body: "{win}の星盤と職人たちは星辰の叡智を結集し、{loseLabel}に先んじて星暦の扉を押し開いた。戦わずして時代の覇者となった文明は、新しい天球儀を空へ掲げた。",
    },
    economic: {
      subtitle: "連結領土と国庫による経済勝利",
      body: "途切れぬ街道と雲海航路、満ち溢れる星貨——{win}は安定した接続領土と盤石な財政を築き上げた。{loseLabel}もその商圏の前に覇権を認めるほかなかった。",
    },
    vp: {
      subtitle: "総合VP（文明の到達点）による判定勝利",
      body: "10ターンの激戦を終え、開拓した領土、築いた施設、蓄えた富と星の知、そして軍功のすべてが計量された。{win}の総合力は{loseLabel}を上回り、神域の主導権を確立した。",
    },
  }),
  audioPreset: "astral",
})
