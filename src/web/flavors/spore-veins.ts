// 島3『胞子回廊の菌糸島（Mycelial Spore-Veins）』。WP-5 確定値（M14-D08）に合わせた記述（仕様 archipelago-flavor-and-islands.md §6）。
// 毒胞子 IgnoreTerrainDefense 1 / 経済 接続9・資金100 / 森再生+1・CaptureHeal+1・胞子森は道1回 / 変異三択5種＋永続紋章。
import { createEpilogueFormatter } from "./shared.ts"
import type { CivilizationLabel, IslandFlavorDefinition } from "./types.ts"

const label = (name: string, shortLabel: string, emblem: string, desc: string) => Object.freeze({ name, shortLabel, emblem, desc })
const civ = (title: string, emblem: string, tagline: string, lore: string, strategyHint: string): CivilizationLabel =>
  Object.freeze({ title, emblem, tagline, lore, strategyHint })

const civilizations: Readonly<Record<string, CivilizationLabel>> = Object.freeze({
  spore_none: civ(
    "原生胞子群",
    "🍄",
    "基礎的な共生特性のみを持つ標準生態系",
    "特別な変異を持たない標準の生態系。ただし島のユニット共通の能力（森での再生・領有での回復）は備えている。",
    "胞子の森で傷を癒やしながら菌糸脈（道路）を伸ばし、遺跡の変異三択で永続紋章を育てましょう。",
  ),
  spore_military: civ(
    "毒胞子氏族",
    "☠",
    "毒胞子で森や丘の守りを溶かす戦闘菌群",
    "毒胞子で森や丘の守りを溶かして攻め込む戦闘菌群。地形・特徴由来の防御軽減を最大1相殺する。",
    "森や丘に籠もる敵の防御を1削れます。施設・資源・紋章の防御は残るので、見えている軽減を数えて仕掛けましょう。",
  ),
  spore_economic: civ(
    "養分脈氏族",
    "💠",
    "菌糸網からの養分集積が早い",
    "菌糸網を通じて養分（資金）を集める氏族。経済勝利に必要な資金が軽い（100→94）。",
    "胞子森は1回通るだけで菌糸脈になります。接続領土9マスと資金94を目指して一気に伸ばしましょう。",
  ),
  spore_science: civ(
    "発光菌床氏族",
    "💡",
    "集合知「大開花時代」への進化が早い",
    "発光する菌床で集合知を育てる氏族。大開花時代のコストが軽減（36→32）される。",
    "光胞子嚢と神経菌節で科学を伸ばし、大開花時代32で科学勝利を掴めます。",
  ),
  spore_scout: civ(
    "胞子跳躍氏族",
    "👁",
    "初手移動時に周囲の胞子霧を晴らす探索菌群",
    "最初の1歩で周囲の胞子霧を晴らして跳ぶ探索菌群。",
    "各手番最初の1歩で隣接マスまで霧が晴れるため、遺跡の菌核や敵の急所を先んじて押さえられます。",
  ),
})

export const SPORE_VEINS_FLAVOR: IslandFlavorDefinition = Object.freeze({
  islandId: "spore_veins",
  title: "胞子回廊の菌糸島",
  englishTitle: "Mycelial Spore-Veins",
  tagline: "森で癒え、菌糸脈で伸びる。変異三択で永続紋章を育てる生きた地形網の4X。",
  badge: "🍄",
  featureTags: ["変異紋章ビルド", "森で再生", "菌糸脈の道路網"],
  ruleSummary: "森再生+1・領有で回復+1・胞子森は道1回・経済は接続9＆資金100・変異三択5種（永続紋章は最大3）。",
  estimatedTime: "10ターン / 約5分",
  themeTokens: Object.freeze({
    bg: "#0c1821",
    bgDeep: "#07111a",
    card: "#132a27",
    card2: "#1b3a36",
    accent: "#2dd4bf",
    accentBright: "#e879f9",
    border: "#1f5a52",
    text: "#d7f5ef",
    muted: "#7fb5ac",
    seaFrame: "#0f3a3a",
    danger: "#f43f5e",
    colorScheme: "dark",
  }),
  boardPalette: Object.freeze({
    terrain: Object.freeze({
      Plain: "#2f5a4a",
      Forest: "#1f7a6a",
      Hill: "#8a6a2c",
      Resource: "#c8932a",
      ResourceIron: "#6f6a8f",
      ResourceOre: "#8a4fa3",
      Ruins: "#7a4a8f",
      RuinsExplored: "#4a5a58",
      Sea: "#154a52",
      Mountain: "#4a4466",
    }),
    memoryFill: Object.freeze({
      Plain: "#27443a",
      Forest: "#1d5a50",
      Hill: "#6a5428",
      Resource: "#8f6c2a",
      ResourceIron: "#55527a",
      ResourceOre: "#6a4a7a",
      Ruins: "#5a4468",
      RuinsExplored: "#3d4846",
      Sea: "#173a40",
      Mountain: "#3d3a52",
    }),
  }),
  terrainLabels: Object.freeze({
    Land: label("苔原", "陸", "⛰", "黒苔と胞子脈に覆われた生体の大地。"),
    Sea: label("粘液の淵", "淵", "〜", "発光する粘液の淵。航海技術があれば進入でき、2回通ると航路になる。"),
    Mountain: label("菌傘の岩峰", "峰", "▲", "進入できない巨大菌傘の岩峰。"),
  }),
  featureLabels: Object.freeze({
    Plain: label("苔原", "陸", "🌱", "特徴のない苔の平地。"),
    Forest: label("発光胞子林", "胞林", "♣", "防御時に先制ダメージ-1。手番末に滞在するとHP+1、1回通るだけで菌糸脈（道路）になる。"),
    Hill: label("菌核丘陵", "丘", "△", "動かず滞在すると先制・射撃+1。"),
    Resource: label("胞子の資源", "資源", "◆", "接続すると恩恵がある。"),
    Ruins: label("古菌核の繭", "菌核", "☆", "初領有で変異三択の3候補から1つを選べる（永続紋章を獲得）。"),
    RuinsExplored: label("開殻した菌核", "菌核済", "☆", "変異を授け終えた空の菌核。"),
  }),
  resourceLabels: Object.freeze({
    spore_nectar: label("蜜露茸", "◆蜜露", "🍯", "接続で資金+2（飛地+1）・接続領の自軍部隊の回復+1。"),
    spore_chitin: label("甲殻菌床", "⚒甲殻", "🛡", "接続で徴兵費-2・自軍の全防御部隊のダメージ-1。"),
    spore_sac: label("光胞子嚢", "◈光胞", "◈", "先着科学+2・接続で科学+1。"),
    Resource: label("蜜露茸", "◆蜜露", "🍯", "接続すると資金が増える。"),
  }),
  facilityLabels: Object.freeze({
    Economic: Object.freeze({ title: "養分嚢", shortLabel: "養", tacticalNote: "接続時 毎ターン資金+2（内政+1）。占領されても相手が利用できる。" }),
    Science: Object.freeze({ title: "神経菌節", shortLabel: "神", tacticalNote: "接続時 毎ターン科学+2（内政+1）。占領されても相手が利用できる。" }),
    Defense: Object.freeze({ title: "棘壁菌膜", shortLabel: "棘", tacticalNote: "要戦闘技術。先制・射撃ダメージ-1と長距離反撃を付与（占領で破壊）。" }),
  }),
  techLabels: Object.freeze({
    Combat: Object.freeze({
      title: "棘射胞子",
      epithet: "棘射胞子と菌膜築成",
      lore: "棘を撃ち出す胞子嚢と、棘壁菌膜を育てる築成術が戦場を変える。",
      tacticalNote: "歩く前の距離2長距離攻撃・棘壁菌膜の建設・首都自動防衛を解禁",
    }),
    Navigation: Object.freeze({
      title: "粘液渡り",
      epithet: "粘液の淵を渡る菌糸橋",
      lore: "菌糸を淵へ伸ばして橋とする技術。粘液の淵が航路へ変わる。",
      tacticalNote: "淵（海）への進入・海上戦闘・2回通行で航路を構築",
    }),
    Domestic: Object.freeze({
      title: "共生内政",
      epithet: "菌糸網の共生管理",
      lore: "菌糸網を介して養分と情報を循環させ、施設の生産力を底上げする。",
      tacticalNote: "すべての接続済み経済・科学施設の毎ターン産出 +1",
    }),
    Medieval: Object.freeze({
      title: "大開花時代",
      epithet: "大開花時代への胞子散布",
      lore: "島全体の菌糸が一斉に花を咲かせ、集合知の新時代を開く大事業。",
      tacticalNote: "先行3系統のうち2つを取得後に解禁すると科学勝利（B手番末判定・伝播なし）",
    }),
  }),
  civilizations,
  ruins: Object.freeze({
    spore_shell: Object.freeze({ emblem: "🐚", tribeTitle: "硬殻共生株", story: "古菌核が硬い殻の共生体を授け、勢力全体の防御がわずかに固くなった。" }),
    spore_pulse: Object.freeze({ emblem: "💓", tribeTitle: "速脈共生株", story: "脈打つ菌核が速脈の共生体を宿し、勢力の部隊は手番末にさらに癒えるようになった。" }),
    spore_crystal: Object.freeze({ emblem: "💎", tribeTitle: "結晶胞子株", story: "結晶化した胞子が首都へ根を張り、接続している間は科学が静かに滲み出る。" }),
    spore_root: Object.freeze({ emblem: "🌿", tribeTitle: "貪食根系株", story: "貪食の根が新しい土地を求めて伸び、初めて踏む土地から養分を吸い上げる。" }),
    spore_fang: Object.freeze({ emblem: "🦷", tribeTitle: "棘牙変異株", story: "棘牙の変異が全部隊の牙を研ぎ、先制の一撃が鋭くなった。" }),
  }),
  emblems: Object.freeze({
    emblem_shell: Object.freeze({ emblem: "🐚", title: "硬殻の紋章", desc: "自勢力の防御側ダメージ-1（永続）。" }),
    emblem_pulse: Object.freeze({ emblem: "💓", title: "速脈の紋章", desc: "自勢力の部隊の手番末回復+1（永続）。" }),
    emblem_spore_sci: Object.freeze({ emblem: "💎", title: "結晶の紋章", desc: "首都が接続している手番末に科学+1（永続）。" }),
    emblem_root: Object.freeze({ emblem: "🌿", title: "貪食の紋章", desc: "初めて領有する土地ごとに資金+1（永続）。" }),
    emblem_fang: Object.freeze({ emblem: "🦷", title: "棘牙の紋章", desc: "自勢力の先制ダメージ+1（永続）。" }),
  }),
  ruleGuideSections: Object.freeze([
    Object.freeze({
      badge: "VICTORY",
      title: "4つの決着（最大10ターン）",
      items: [
        "軍事制覇：相手の母菌株の玉座（首都）に部隊を留めて手番を終えると、その場で即時勝利。",
        "科学勝利：先行3技術のうち2つ＋「大開花時代」解禁（B手番末に判定）。",
        "経済勝利：自力で初回領有した接続領土9以上かつ所持資金100以上（養分脈氏族は94、B手番末に判定）。",
        "10ターン決着：未決着なら領土・資金・施設・技術・撃破・遺跡の総合VPで勝敗を決定。",
      ],
    }),
    Object.freeze({
      badge: "TURN",
      title: "手番と行動枠・回復",
      items: [
        "胞子の森の上で手番を終えると、補給の有無に関わらずHP+1（森再生）。",
        "手番中に新たに自軍の領土へ変えたマスにつき、その部隊はHP+1（領有回復。1手番1部隊1回）。",
        "領有と首都陥落は「手番終了時に滞在しているマス」だけで確定します。首都陥落で即決着すると回復は走りません。",
        "施設建設・長距離攻撃は「まだ歩いていない部隊」だけが実行できます。",
      ],
    }),
    Object.freeze({
      badge: "TERRAIN",
      title: "胞子森・菌糸脈・資源・菌核",
      items: [
        "胞子森は防御時に先制ダメージ-1。1回通るだけで菌糸脈（道路）になり、補給線を伸ばせます。",
        "◆蜜露茸は資金+2と接続領の回復+1、⚒甲殻菌床は徴兵費-2と全防御部隊のダメージ-1、◈光胞子嚢は科学を伸ばします。",
        "☆古菌核は初領有時に、変異三択5種のうち3候補から1つを選び、永続紋章を得ます（最大3個。重複・超過は代替ボーナス）。",
        "5つの紋章：硬殻・速脈・結晶・貪食・棘牙。ビルドの方向性を決めましょう。",
      ],
    }),
    Object.freeze({
      badge: "FOG & TECH",
      title: "戦場の霧と技術伝播",
      items: [
        "未探索（霧）の先1マス外の敵部隊は見えますが、地形・防衛施設・敵国庫・敵の紋章は秘匿されます。",
        "探索済み・視界外は最後に見た状態の「記憶」として淡色で表示されます。",
        "先行技術が解禁されると、2ターン後の相手手番開始時に自動伝播します（大開花時代は除く）。",
      ],
    }),
  ]),
  formatVictoryEpilogue: createEpilogueFormatter(civilizations, {
    drawTitle: "菌糸は絡み合ったまま静まった（引き分け）",
    drawSubtitle: "二つの株は一歩も譲らず、大開花は次の胞子期へ持ち越された",
    drawBody: "「{A}」と「{B}」は10ターンの攻防の末に完全な均衡へ至った。回廊を満たす淡い光だけが、次の胞子期を静かに待っている。",
    headlines: {
      capital: "{winLabel}、敵の玉座を呑み込む！",
      science: "{winLabel}、大開花を咲かせる！",
      economic: "{winLabel}、養分の網を張り巡らす！",
      vp: "{winLabel}、十年の胞子期を制す！",
    },
    capital: {
      subtitle: "軍事制覇による完全勝利",
      body: "{win}の共生兵は菌糸脈を駆け抜け、{loseLabel}の玉座に勝利の胞子を撒いた。補給の脈を断たれた巣は沈黙し、回廊の勢力図は塗り替わった。",
    },
    science: {
      subtitle: "「大開花時代」到達による科学勝利",
      body: "{win}の菌床は集合知を結び、{loseLabel}に先んじて島全体を花で満たした。光る胞子が夜空へ舞い上がり、新しい生態の時代が幕を開けた。",
    },
    economic: {
      subtitle: "連結領土と国庫による経済勝利",
      body: "途切れぬ菌糸脈と満ちる養分——{win}は接続領土と盤石な蓄えを築いた。{loseLabel}もその網の前に覇権を認めるほかなかった。",
    },
    vp: {
      subtitle: "総合VP（生態の到達点）による判定勝利",
      body: "10ターンの攻防を終え、領土、施設、蓄えた富と知、紋章と軍功が計量された。{win}の総合力は{loseLabel}を上回り、胞子回廊の主導権を確立した。",
    },
  }),
  audioPreset: "spore",
})
