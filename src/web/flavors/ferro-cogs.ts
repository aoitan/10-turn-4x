// 島2『黒煙の歯車要塞島（Ferro-Cogs Bastion）』。WP-5 確定値（M14-D07）に合わせた記述（仕様 archipelago-flavor-and-islands.md §5）。
// HP7 / ATK4 / 移動3 / 鉄橋 / 道1回 / 施設 5・6・3 / 経済 接続7・資金136 / 大機関時代 38。
import { createEpilogueFormatter } from "./shared.ts"
import type { CivilizationLabel, IslandFlavorDefinition } from "./types.ts"

const label = (name: string, shortLabel: string, emblem: string, desc: string) => Object.freeze({ name, shortLabel, emblem, desc })
const civ = (title: string, emblem: string, tagline: string, lore: string, strategyHint: string): CivilizationLabel =>
  Object.freeze({ title, emblem, tagline, lore, strategyHint })

const civilizations: Readonly<Record<string, CivilizationLabel>> = Object.freeze({
  ferro_none: civ(
    "連合工区",
    "⚙",
    "均衡型の標準工業都市",
    "特定の工学に偏らず、鉄路・砲台・研究棟を状況に応じて組み上げる標準的な工業都市連合。",
    "鉄橋2本のチョークポイントを意識しつつ、安価な施設（5/6/3）で前線の補給線を築きましょう。",
  ),
  ferro_military: civ(
    "重砲工廠",
    "💣",
    "砲撃戦術と要塞術を最初から備える軍需都市",
    "巨大な蒸気鍛造機が唸る軍需都市。開戦の初手から戦闘技術（砲撃・装甲トーチカ）を体得している。",
    "初期から長距離砲撃と装甲トーチカが使えます。HP7の重装部隊で鉄橋を押さえ、消耗戦を有利に運びましょう。",
  ),
  ferro_economic: civ(
    "鉄路商会",
    "🚂",
    "路線網から財を築く商業ギルド",
    "鉄路と貨物便で財を築く商業ギルド。経済勝利に必要な資金が軽い（136→128）。",
    "道1回で鉄路化する補給線を伸ばし、接続領土7マスと資金128を揃えれば経済勝利ロックインです。",
  ),
  ferro_science: civ(
    "蒸気研究院",
    "🔬",
    "最終機関技術「大機関時代」への飛躍が早い",
    "ボイラー観測棟で蒸気の理論を究める研究院。大機関時代のコストが軽減（38→36）される。",
    "高圧鉱脈とボイラー実験棟で科学を伸ばし、大機関時代36を取れば科学勝利に届きます。",
  ),
  ferro_scout: civ(
    "信号塔守備隊",
    "🗼",
    "信号網で視界と研究成果を伝える守備隊",
    "信号塔の灯火で各手番の初動視界を広げ、信号網で研究成果を共有する守備隊。大機関時代のコストが信号網分だけ軽くなる（38→34）。",
    "最初の1歩で霧を晴らして敵の動きを読み、信号網ぶん安い大機関時代34で科学勝利も狙えます。",
  ),
})

export const FERRO_COGS_FLAVOR: IslandFlavorDefinition = Object.freeze({
  islandId: "ferro_cogs",
  title: "黒煙の歯車要塞島",
  englishTitle: "Ferro-Cogs Bastion",
  tagline: "鉄橋のチョークポイントで重装部隊が押し合う、陣地戦と補給線の4X。",
  badge: "⚙",
  featureTags: ["陣地戦・消耗戦", "鉄橋と補給線", "重装HP7"],
  ruleSummary: "重装ユニット（HP7/ATK4/移動3）・道は1回で鉄路化・施設 5/6/3・経済は接続7＆資金136・大機関時代コスト38。",
  estimatedTime: "10ターン / 約5分",
  themeTokens: Object.freeze({
    bg: "#1c2026",
    bgDeep: "#12151a",
    card: "#262b33",
    card2: "#323944",
    accent: "#c99a3e",
    accentBright: "#e6b85c",
    border: "#4a4f58",
    text: "#ece8dd",
    muted: "#9a968c",
    seaFrame: "#3a2a22",
    danger: "#d4603f",
    colorScheme: "dark",
  }),
  boardPalette: Object.freeze({
    terrain: Object.freeze({
      Plain: "#b9b4a6",
      Forest: "#8a8f7a",
      Hill: "#b79a77",
      Resource: "#d9c27a",
      ResourceIron: "#b9a49a",
      ResourceOre: "#9fc1c9",
      Ruins: "#c9bda4",
      RuinsExplored: "#aaa597",
      Sea: "#5b6a78",
      Mountain: "#7c828b",
    }),
    memoryFill: Object.freeze({
      Plain: "#9c9a90",
      Forest: "#7f8478",
      Hill: "#9c8a72",
      Resource: "#b5a678",
      ResourceIron: "#9c8f88",
      ResourceOre: "#8aa2a8",
      Ruins: "#a8a092",
      RuinsExplored: "#96928a",
      Sea: "#566068",
      Mountain: "#6f747b",
    }),
  }),
  terrainLabels: Object.freeze({
    Land: label("鉄板舗装の平地", "陸", "⛰", "リベット打ちの鉄板が敷かれた工区。鉄橋もこの陸地として歩いて渡る。"),
    Sea: label("噴気裂け目", "裂", "〜", "蒸気の噴き出す峡谷。航海技術があれば進入でき、2回通ると蒸気橋（航路）になる。"),
    Mountain: label("鉄壁の絶壁", "壁", "▲", "進入できない鉄骨と岩の絶壁。"),
  }),
  featureLabels: Object.freeze({
    Plain: label("鉄板舗装", "陸", "▦", "特徴のない鉄板の平地。"),
    Forest: label("煤けた鉄樹林", "鉄樹", "♣", "防御時に先制ダメージ-1。"),
    Hill: label("鉱滓のボタ山", "丘", "△", "動かず滞在すると先制・射撃+1。"),
    Resource: label("工業資源", "資源", "◆", "接続すると恩恵がある。"),
    Ruins: label("旧世代工房", "工房", "☆", "初領有で工業三択の3候補から1つを選べる。"),
    RuinsExplored: label("開かれた旧工房跡", "工房済", "☆", "設計図や金庫を回収した工房跡。"),
  }),
  resourceLabels: Object.freeze({
    coal_pit: label("石炭坑", "◆石炭", "🪨", "接続で毎ターン資金+1。"),
    heavy_furnace: label("重鋼炉", "⚒重鋼", "⚒", "接続で徴兵費-2。"),
    pressure_vein: label("高圧鉱脈", "◈高圧", "◈", "接続で毎ターン科学+1。"),
    Resource: label("石炭坑", "◆石炭", "🪨", "接続すると資金が増える。"),
  }),
  facilityLabels: Object.freeze({
    Economic: Object.freeze({ title: "蒸気市場", shortLabel: "市", tacticalNote: "建設費5。接続時 毎ターン資金+1。占領されても相手が利用できる。" }),
    Science: Object.freeze({ title: "ボイラー実験棟", shortLabel: "実", tacticalNote: "建設費6。接続時 毎ターン科学+1。占領されても相手が利用できる。" }),
    Defense: Object.freeze({ title: "装甲トーチカ", shortLabel: "砲", tacticalNote: "建設費3。要戦闘技術。先制・射撃ダメージ-1と長距離反撃を付与（占領で破壊）。" }),
  }),
  techLabels: Object.freeze({
    Combat: Object.freeze({
      title: "砲撃工学",
      epithet: "蒸気砲と装甲築城",
      lore: "蒸気圧で砲弾を撃ち出す砲撃工学と、装甲トーチカの築城術が陣地戦を変える。",
      tacticalNote: "歩く前の距離2長距離攻撃・装甲トーチカ建設・首都自動防衛を解禁",
    }),
    Navigation: Object.freeze({
      title: "蒸気橋梁",
      epithet: "蒸気橋と峡谷渡河",
      lore: "蒸気の力で峡谷に橋を架ける技術。噴気裂け目が航路へ変わる。",
      tacticalNote: "裂け目（海）への進入・2回通行で航路（蒸気橋）を構築",
    }),
    Domestic: Object.freeze({
      title: "工区整備",
      epithet: "工区整備と配電網",
      lore: "配電網と工区の整備が、市場と実験棟の生産力を底上げする。",
      tacticalNote: "すべての接続済み経済・科学施設の毎ターン産出 +1",
    }),
    Medieval: Object.freeze({
      title: "大機関時代",
      epithet: "大機関時代への点火",
      lore: "島中枢の大機関を完全稼働させ、工業の新時代へ点火する国家的大事業。",
      tacticalNote: "先行3系統のうち2つを取得後に解禁すると科学勝利（コスト38・B手番末判定・伝播なし）",
    }),
  }),
  civilizations,
  ruins: Object.freeze({
    ferro_old_vault: Object.freeze({ emblem: "🗝", tribeTitle: "旧式金庫の配当", story: "旧世代工房の地下で眠っていた金庫が開き、積み上がった配当金が回収された。" }),
    ferro_blueprint: Object.freeze({ emblem: "📐", tribeTitle: "設計図の回収", story: "埃をかぶった製図棚から、失われた機関の設計図一式が見つかった。" }),
    ferro_field_repair: Object.freeze({ emblem: "🔧", tribeTitle: "野戦整備班", story: "旧工房の整備班が駆けつけ、傷ついた部隊を修理し運用資金を提供した。" }),
    ferro_guild_aid: Object.freeze({ emblem: "🤝", tribeTitle: "合同組合の支援", story: "工区の合同組合が資金と技術者を送り、研究と財政を同時に支えた。" }),
    ferro_emergency_freight: Object.freeze({ emblem: "🚂", tribeTitle: "緊急貨物便", story: "鉄路を駆ける緊急貨物便が物資と整備士を運び、前線を立て直した。" }),
  }),
  emblems: Object.freeze({}),
  ruleGuideSections: Object.freeze([
    Object.freeze({
      badge: "VICTORY",
      title: "4つの決着（最大10ターン）",
      items: [
        "軍事制覇：相手の時計塔（首都）に部隊を留めて手番を終えると、その場で即時勝利。",
        "科学勝利：先行3技術のうち2つ＋「大機関時代」（コスト38）解禁（B手番末に判定）。",
        "経済勝利：自力で初回領有した接続領土7以上かつ所持資金136以上（鉄路商会は128、B手番末に判定）。",
        "10ターン決着：未決着なら領土・資金・施設・技術・撃破・遺跡の総合VPで勝敗を決定。",
      ],
    }),
    Object.freeze({
      badge: "TURN",
      title: "手番と行動枠",
      items: [
        "重装部隊はHP7・攻撃4・移動3。1撃では落ちにくく、2撃が必要です。",
        "領有と首都陥落は「手番終了時に滞在しているマス」だけで確定します（通過マスは領有しない）。",
        "施設の建設費は 蒸気市場5／ボイラー実験棟6／装甲トーチカ3。産出は1ずつです。",
        "首都を空けると、鉄橋や側道からの急襲で陥落します。守備兵を残しましょう。",
      ],
    }),
    Object.freeze({
      badge: "TERRAIN",
      title: "鉄橋・道路・資源・工房",
      items: [
        "中央の噴気裂け目は進入不可。2本の鉄橋（初期から道路）だけが陸路のチョークポイントです。",
        "道は1回通るだけで鉄路化します。中立でも首都の補給線をつなぎます。",
        "⚒重鋼炉は本国接続で徴兵費-2、◆石炭坑は資金+1、◈高圧鉱脈は科学+1。",
        "☆旧世代工房は初領有時に、工業三択5種のうち3候補から1つを選べます（行動枠0）。",
      ],
    }),
    Object.freeze({
      badge: "FOG & TECH",
      title: "戦場の霧と技術伝播",
      items: [
        "未探索（霧）の先1マス外の敵部隊は見えますが、地形・防衛施設・敵国庫は秘匿されます。",
        "探索済み・視界外は最後に見た状態の「記憶」として淡色で表示されます。",
        "先行技術が解禁されると、2ターン後の相手手番開始時に自動伝播します（大機関時代は除く）。",
      ],
    }),
  ]),
  formatVictoryEpilogue: createEpilogueFormatter(civilizations, {
    drawTitle: "歯車は噛み合ったまま止まった（引き分け）",
    drawSubtitle: "二つの要塞は一歩も譲らず、大機関は次代へ持ち越された",
    drawBody: "「{A}」と「{B}」は10ターンの押し合いの末に完全な均衡へ至った。黒煙の立ちこめる鉄橋の上で、二つの旗だけが静かに揺れている。",
    headlines: {
      capital: "{winLabel}、敵の要塞本部を陥落！",
      science: "{winLabel}、大機関を点火する！",
      economic: "{winLabel}、鉄路の富を築き上げる！",
      vp: "{winLabel}、十年の工区戦を制す！",
    },
    capital: {
      subtitle: "軍事制覇による完全勝利",
      body: "{win}の重装部隊は鉄橋を押し切り、{loseLabel}の時計塔に勝利の旗を立てた。補給線を断たれた要塞は沈黙し、黒煙の向こうで勢力図は塗り替わった。",
    },
    science: {
      subtitle: "「大機関時代」到達による科学勝利",
      body: "{win}の研究棟は蒸気と理論を統合し、{loseLabel}に先んじて大機関へ火を入れた。島の中枢が唸りを上げ、工業の新時代が幕を開けた。",
    },
    economic: {
      subtitle: "連結領土と国庫による経済勝利",
      body: "途切れぬ鉄路と満ち溢れる資金——{win}は接続領土と盤石な財政を築いた。{loseLabel}もその路線網と貨物の流れの前に覇権を認めるほかなかった。",
    },
    vp: {
      subtitle: "総合VP（工区の到達点）による判定勝利",
      body: "10ターンの消耗戦を終え、領土、施設、蓄えた富と科学、撃破の軍功が計量された。{win}の総合力は{loseLabel}を上回り、要塞島の主導権を確立した。",
    },
  }),
  audioPreset: "ferro",
})
