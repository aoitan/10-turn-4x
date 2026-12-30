// M14-WP6: 2ステップ導入（Step 1 群島セレクト・Step 2 島セットアップ）および M16（Issue #5）マイ文明・ドロップ・図鑑の HTML を作る純粋関数。
// DOM・時刻・乱数に依存しない。画面への差し込みとイベント配線は main.ts が行う。
import {
  CIV_ABILITIES,
  CIV_ABILITY_BY_ID,
  MAX_EQUIPPED_ABILITIES,
  MAX_INVENTORY_ABILITIES,
  countDiscoveredCodex,
  getEquippedAbilityIds,
  getIslandDropBiasSummary,
} from "../core/civ-abilities.ts"
import type { DropVictoryReason, OwnedAbilityItem, PlayerProfile } from "../core/civ-abilities.ts"
import {
  ACHIEVEMENTS,
  HIGH_SCORE_VP,
  MAX_LEADERBOARD_ENTRIES,
  getAchievementCount,
  getAchievementDefinition,
  hasConqueredAllIslands,
  isAchievementUnlocked,
  rankLeaderboard,
} from "../core/profile-records.ts"
import type { AchievementId, MatchRecord, RecordMatchOutcome } from "../core/profile-records.ts"
import { BOARD_ARCHETYPES, BOARD_ARCHETYPE_IDS } from "../core/board-generator.ts"
import type { BoardArchetypeId, BoardStructureReport } from "../core/board-generator.ts"
import { renderIslandPreviewSvg, resolveAssetSlotHref } from "./asset-pack.ts"
import { ARCHIPELAGO_ISLAND_IDS, ARCHIVE_ISLAND_IDS, getIslandFlavor, isFlavorIslandId } from "./flavors/index.ts"
import type { FlavorIslandId, IslandFlavorDefinition } from "./flavors/index.ts"

const VICTORY_REASON_SHORT: Readonly<Record<DropVictoryReason, string>> = {
  CapitalFall: "首都陥落",
  ScienceVictory: "科学勝利",
  EconomicVictory: "経済勝利",
  VpVictory: "VP判定",
}

function islandTitleOf(islandId: string): string {
  return isFlavorIslandId(islandId) ? getIslandFlavor(islandId).title : islandId
}

const MODE_ORDER = ["human-vs-ai", "human-vs-human", "ai-vs-human", "ai-vs-ai"] as const
const MODE_PILL_LABEL: Readonly<Record<(typeof MODE_ORDER)[number], string>> = {
  "human-vs-ai": "1人プレイ（vs AI・おすすめ）",
  "human-vs-human": "2人対戦（ローカル交代）",
  "ai-vs-human": "AIが先手（あなたは勢力B）",
  "ai-vs-ai": "AI観戦モード",
}

export const escapeHtml = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

/** 島カード用のテーマ変数（カードごとにその島の配色で見せる）。 */
function cardThemeStyle(flavor: IslandFlavorDefinition): string {
  const t = flavor.themeTokens
  return `--ic-bg:${t.card};--ic-bg2:${t.card2};--ic-accent:${t.accentBright};--ic-text:${t.text};--ic-muted:${t.muted};--ic-border:${t.border}`
}

/** 島カード1枚（button）。キービジュアル・島名・英語副題・キャッチコピー・特徴タグ・基準差分・所要時間を含む。 */
export function renderIslandCardHtml(islandId: FlavorIslandId, options: { readonly archive?: boolean; readonly selected?: boolean } = {}): string {
  const f = getIslandFlavor(islandId)
  const tags = f.featureTags.map((tag) => `<span class="island-tag">${escapeHtml(tag)}</span>`).join("")
  const visual = `<span class="island-visual">${renderIslandPreviewSvg(islandId)}</span>`
  const badgeHref = resolveAssetSlotHref(islandId, "icon.island_badge")
  const badgeHtml =
    badgeHref !== null
      ? `<img class="island-badge-img" src="${escapeHtml(badgeHref)}" alt="" width="24" height="24"/>`
      : escapeHtml(f.badge)
  const biasList = getIslandDropBiasSummary(islandId)
  const dropHintHtml =
    biasList.length === 0
      ? ""
      : `<span class="island-drop-hint">落ちやすい能力: ${escapeHtml(biasList.map((a) => `${a.emblem}${a.name}`).join("・"))}</span>`
  const body =
    `<span class="island-name">${badgeHtml} ${escapeHtml(f.title)}</span>` +
    `<span class="island-en">${escapeHtml(f.englishTitle)}</span>` +
    `<span class="island-tagline">${escapeHtml(f.tagline)}</span>` +
    `<span class="island-tags">${tags}</span>` +
    `<span class="island-diff">${escapeHtml(f.ruleSummary)}</span>` +
    dropHintHtml +
    `<span class="island-time">${escapeHtml(f.estimatedTime)}</span>` +
    `<span class="island-cta">この島で戦う ▶</span>`
  const archive = options.archive === true
  return (
    `<button type="button" class="island-card${archive ? " archive" : ""}" data-island-id="${islandId}" data-archive="${archive}" ` +
    `aria-pressed="${options.selected === true}" aria-label="${escapeHtml(`${f.title}（${f.englishTitle}）を選ぶ`)}" style="${cardThemeStyle(f)}">` +
    (archive ? `${visual}<span class="island-body">${body}</span>` : `${visual}${body}`) +
    `</button>`
  )
}

/** Step 1: 3つの浮島カード（既定の群島）。 */
export function renderIslandCardsHtml(selected: FlavorIslandId | null = null): string {
  return ARCHIPELAGO_ISLAND_IDS.map((id) => renderIslandCardHtml(id, { selected: id === selected })).join("")
}

/** Step 1: 互換アーカイブ（古典地中海 M10 基準）への切替カード。 */
export function renderArchiveCardsHtml(selected: FlavorIslandId | null = null): string {
  return ARCHIVE_ISLAND_IDS.map((id) => renderIslandCardHtml(id, { archive: true, selected: id === selected })).join("")
}

/** Step 2: 選択島の文明カード。その島のフレーバーに定義された文明だけを並べる（別島の文明は混在しない）。 */
export function renderCivCardsHtml(islandId: FlavorIslandId, selectedCivId: string): string {
  const f = getIslandFlavor(islandId)
  return Object.entries(f.civilizations)
    .map(([civId, civ]) => {
      return (
        `<button type="button" class="civ-card" data-civ-id="${escapeHtml(civId)}" aria-pressed="${civId === selectedCivId}" title="${escapeHtml(`${civ.lore} ／ ${civ.strategyHint}`)}">` +
        `<span class="civ-card-title"><span class="civ-emblem">${escapeHtml(civ.emblem)}</span>${escapeHtml(civ.title)}</span>` +
        `<span class="civ-card-desc">${escapeHtml(civ.tagline)}</span>` +
        `<span class="civ-card-sub">${escapeHtml(civ.strategyHint)}</span>` +
        `</button>`
      )
    })
    .join("")
}

/** Step 2: 対戦モードのピル（既定は human-vs-ai）。 */
export function renderMatchModePillsHtml(selectedMode: string): string {
  return MODE_ORDER.map((mode) => `<button type="button" data-setup-mode="${mode}" aria-pressed="${mode === selectedMode}">${escapeHtml(MODE_PILL_LABEL[mode])}</button>`).join("")
}

/** Step 2: 盤面の選択（Issue #12）に渡す表示用の値。 */
export interface BoardSetupView {
  readonly mode: "fixed" | "generated"
  readonly archetypeId: BoardArchetypeId
  readonly seed: number
  /** 生成盤面の構造（固定盤面では null）。 */
  readonly structure: BoardStructureReport | null
}

/**
 * Step 2: 「固定6×6盤面／生成盤面」の切替ピル、島の型の選択、シードの表示・手入力・再抽選ボタン。
 * 固定盤面のときは型とシードの欄を無効にする（値は保持し、生成盤面へ戻したとき同じ盤面になる）。
 */
export function renderBoardSetupHtml(view: BoardSetupView): string {
  const generated = view.mode === "generated"
  const pills =
    `<div class="mode-pill-group" role="group" aria-label="盤面の種類">` +
    `<button type="button" data-board-mode="fixed" aria-pressed="${!generated}">固定6×6盤面</button>` +
    `<button type="button" data-board-mode="generated" aria-pressed="${generated}">生成盤面</button>` +
    `</div>`
  const disabled = generated ? "" : " disabled"
  const options = BOARD_ARCHETYPE_IDS.map(
    (id) => `<option value="${id}"${id === view.archetypeId ? " selected" : ""}>${escapeHtml(BOARD_ARCHETYPES[id].label)}</option>`,
  ).join("")
  const controls =
    `<div class="build-share-row board-gen-row">` +
    `<label>島の型 <select id="board-archetype"${disabled}>${options}</select></label>` +
    `<label>シード <input id="board-seed-input" type="text" inputmode="numeric" autocomplete="off" spellcheck="false" value="${view.seed}"${disabled} /></label>` +
    `<button type="button" id="board-seed-apply"${disabled}>このシードで生成</button>` +
    `<button type="button" id="board-seed-reroll"${disabled}>再抽選</button>` +
    `</div>`
  const st = view.structure
  const summary = generated
    ? `<p class="board-gen-summary" id="board-gen-summary">${escapeHtml(BOARD_ARCHETYPES[view.archetypeId].summary)}` +
      (st === null
        ? ""
        : escapeHtml(
            ` ／ ${st.rows}行×${st.cols}列・陸${st.landTiles}・海${st.seaTiles}・山${st.mountainTiles}・首都間${String(st.capitalDistance)}歩（陸路${String(st.landCapitalDistance)}歩）・遺跡${st.ruins}・資源${st.resources}`,
          )) +
      `</p>`
    : `<p class="board-gen-summary" id="board-gen-summary">島ごとに調整済みの点対称 6×6 盤面で遊ぶ。</p>`
  return pills + controls + summary
}

/** シード欄の手入力を解釈する（10進の 0〜4294967295 だけ。前後の空白は無視、それ以外は null）。 */
export function parseBoardSeedInput(text: string): number | null {
  const t = text.trim()
  if (!/^\d{1,10}$/.test(t)) return null
  const n = Number(t)
  return n <= 0xffffffff ? n : null
}

/** Step 2 の見出し（島名・英語副題・キャッチコピー・ルール差分）。 */
export function describeIslandSetupHead(islandId: FlavorIslandId): { readonly title: string; readonly sub: string } {
  const f = getIslandFlavor(islandId)
  return { title: `${f.badge} ${f.title}`, sub: `${f.englishTitle} ／ ${f.tagline} ／ ${f.ruleSummary}` }
}

/** リザルト画面のドロップ状態（1試合1回）。 */
export type ResultDropViewState =
  | { readonly status: "none" }
  | { readonly status: "added"; readonly item: OwnedAbilityItem; readonly isNewToCodex: boolean; readonly equippedNow: boolean }
  | { readonly status: "overflow"; readonly pendingItem: OwnedAbilityItem; readonly isNewToCodex: boolean }
  | { readonly status: "resolved"; readonly item: OwnedAbilityItem; readonly kept: boolean; readonly isNewToCodex: boolean }

/** 手持ち満杯で破棄／入れ替えを選んでいないドロップがあるか（M16-A01-m03。選ぶまで次の試合を始めない）。 */
export function hasPendingOverflowDrop(dropState: ResultDropViewState): boolean {
  return dropState.status === "overflow"
}

/** 次の試合へ向けてドロップ表示を片づける。未選択の満杯ドロップ（overflow）だけは選択まで保持する（M16-A01-m03）。 */
export function carryOverResultDropState(dropState: ResultDropViewState): ResultDropViewState {
  return hasPendingOverflowDrop(dropState) ? dropState : { status: "none" }
}

/** Step 2: 育てる白紙の文明パネル（装備3・手持ち5・島のドロップ偏り・図鑑ボタン・島5文明切替）。 */
export function renderMyCivPanelHtml(
  profile: PlayerProfile,
  islandId: FlavorIslandId,
  useCustomCiv: boolean,
  pendingDrop: ResultDropViewState = { status: "none" },
): string {
  const civ = profile.civilization
  const equippedIds = getEquippedAbilityIds(profile)
  const equippedSet = new Set(civ.equippedUids)
  const bias = getIslandDropBiasSummary(islandId)
  const discovered = countDiscoveredCodex(profile)
  const biasText =
    bias.length === 0 ? "全能力ほぼ均等（勝ち方で傾向あり）" : bias.map((a) => `${a.emblem}${a.name}`).join("・")
  const slotsHtml = Array.from({ length: MAX_EQUIPPED_ABILITIES }, (_, i) => {
    const uid = civ.equippedUids[i]
    const item = uid === undefined ? undefined : civ.inventory.find((x) => x.uid === uid)
    if (item === undefined) {
      return `<span class="my-civ-slot empty">装備枠 ${i + 1}: 空</span>`
    }
    const ab = CIV_ABILITY_BY_ID[item.abilityId]
    return `<span class="my-civ-slot filled" data-equipped-uid="${escapeHtml(item.uid)}">${escapeHtml(`${ab.emblem} ${ab.name}（${ab.shortEffect}）`)}</span>`
  }).join("")
  const invHtml =
    civ.inventory.length === 0
      ? `<p class="note" style="margin:6px 0 0;">手持ちの能力はまだありません。1人プレイで勝利すると能力が1つドロップします（最初は白紙の文明で出陣）。</p>`
      : `<div class="my-civ-inventory" role="group" aria-label="手持ちの文明能力">` +
        civ.inventory
          .map((item) => {
            const ab = CIV_ABILITY_BY_ID[item.abilityId]
            const isEquipped = equippedSet.has(item.uid)
            const dupBlocked = !isEquipped && equippedIds.includes(item.abilityId)
            const fullBlocked = !isEquipped && civ.equippedUids.length >= MAX_EQUIPPED_ABILITIES
            const disabled = !useCustomCiv || dupBlocked || fullBlocked
            const tag = isEquipped ? "装備中" : dupBlocked ? "同能力装備中" : fullBlocked ? "枠満杯" : "クリックで装備"
            return (
              `<button type="button" class="civ-card ability-card${isEquipped ? " equipped" : ""}" data-ability-uid="${escapeHtml(item.uid)}" ` +
              `aria-pressed="${isEquipped}"${disabled ? " disabled" : ""} title="${escapeHtml(ab.description)}">` +
              `<span class="civ-card-title"><span class="civ-emblem">${escapeHtml(ab.emblem)}</span>${escapeHtml(ab.name)}</span>` +
              `<span class="civ-card-desc">${escapeHtml(ab.shortEffect)}</span>` +
              `<span class="civ-card-sub">${escapeHtml(`${tag} ／ ${islandTitleOf(item.obtainedIslandId)}・${VICTORY_REASON_SHORT[item.obtainedVictoryReason]}`)}</span>` +
              `</button>`
            )
          })
          .join("") +
        `</div>`
  // M16-A01-m03: 結果画面を閉じても、満杯で保留中のドロップはここで選び直せる（選ぶまで出陣ボタンは使えない）。
  const pendingHtml = hasPendingOverflowDrop(pendingDrop)
    ? `<div class="my-civ-pending" id="setup-pending-drop" role="group" aria-label="保留中のドロップ">` +
      `<p class="note" style="margin:0 0 6px;"><strong>保留中のドロップを選んでください。</strong>選ぶまで次の試合は始められません。</p>` +
      renderResultDropHtml(pendingDrop, profile) +
      `</div>`
    : ""
  return (
    pendingHtml +
    `<div class="my-civ-head">` +
    `<strong>${escapeHtml(civ.name)}（装備 ${civ.equippedUids.length}/${MAX_EQUIPPED_ABILITIES}・手持ち ${civ.inventory.length}/${MAX_INVENTORY_ABILITIES}）</strong>` +
    `<span class="my-civ-actions">` +
    `<button type="button" id="setup-open-codex">図鑑（${discovered}/${CIV_ABILITIES.length}）</button>` +
    `<button type="button" id="setup-toggle-civ-mode" aria-pressed="${useCustomCiv}">${useCustomCiv ? "島の5文明を使う" : "育てる文明に戻す"}</button>` +
    `</span>` +
    `</div>` +
    `<p class="note" style="margin:4px 0 6px;">この島で落ちやすい能力: ${escapeHtml(biasText)}（勝利時のみドロップ／VP判定は汎用寄り）</p>` +
    `<div class="my-civ-slots">${slotsHtml}</div>` +
    invHtml
  )
}

/** リザルト画面: 勝利時のドロップ・即装備・手持ち満杯時の破棄/入替 UI。 */
export function renderResultDropHtml(dropState: ResultDropViewState, profile: PlayerProfile): string {
  if (dropState.status === "none") return ""
  const item = dropState.status === "overflow" ? dropState.pendingItem : dropState.item
  const ab = CIV_ABILITY_BY_ID[item.abilityId]
  const newBadge = dropState.isNewToCodex ? `<span class="drop-new-badge">図鑑 NEW!</span>` : ""
  const origin = `${islandTitleOf(item.obtainedIslandId)} / ${VICTORY_REASON_SHORT[item.obtainedVictoryReason]}`
  const cardHtml =
    `<div class="result-drop-card">` +
    `<div class="result-drop-head"><strong>🎁 獲得能力: ${escapeHtml(`${ab.emblem} ${ab.name}`)}</strong>${newBadge}</div>` +
    `<p class="result-drop-desc">${escapeHtml(ab.shortEffect)} — ${escapeHtml(ab.description)}（${escapeHtml(origin)}）</p>` +
    `</div>`
  if (dropState.status === "added") {
    const equippedIds = getEquippedAbilityIds(profile)
    const canEquipNow =
      !dropState.equippedNow &&
      profile.civilization.equippedUids.length < MAX_EQUIPPED_ABILITIES &&
      !equippedIds.includes(item.abilityId)
    const btnHtml = dropState.equippedNow
      ? `<span class="note">次の試合用に装備しました。</span>`
      : canEquipNow
        ? `<button type="button" class="primary-btn" data-drop-equip="${escapeHtml(item.uid)}">次の試合用に装備する</button>`
        : `<span class="note">手持ちに追加しました（次の試合のセットアップで装備を入れ替えられます）。</span>`
    return `<div class="result-drop-box"><h3>勝利ドロップ</h3>${cardHtml}<div class="result-drop-actions">${btnHtml}</div></div>`
  }
  if (dropState.status === "overflow") {
    const replaceButtons = profile.civilization.inventory
      .map((owned) => {
        const ownedAb = CIV_ABILITY_BY_ID[owned.abilityId]
        const eq = profile.civilization.equippedUids.includes(owned.uid) ? "［装備中］" : ""
        return (
          `<button type="button" class="drop-replace-btn" data-drop-replace="${escapeHtml(owned.uid)}">` +
          `「${escapeHtml(ownedAb.emblem + ownedAb.name)}」${eq}を捨てて受け取る</button>`
        )
      })
      .join("")
    return (
      `<div class="result-drop-box">` +
      `<h3>勝利ドロップ（手持ち満杯 ${MAX_INVENTORY_ABILITIES}/${MAX_INVENTORY_ABILITIES}）</h3>` +
      cardHtml +
      `<p class="note" style="margin:6px 0;">手持ちが満杯です。捨てる能力を1つ選んでください（捨てた能力も図鑑に残ります）。</p>` +
      `<div class="result-drop-actions">` +
      `<button type="button" data-drop-discard-new="true">今回の「${escapeHtml(ab.name)}」を捨てる</button>` +
      replaceButtons +
      `</div></div>`
    )
  }
  const msg = dropState.kept
    ? `「${ab.name}」を手持ちに迎えました（捨てた能力も図鑑に残っています）。`
    : `「${ab.name}」を捨てました（図鑑には記録済みです）。`
  return `<div class="result-drop-box"><h3>勝利ドロップ</h3>${cardHtml}<p class="note" style="margin:6px 0 0;">${escapeHtml(msg)}</p></div>`
}

/** 図鑑モーダルの中身（全5能力: 発見済み・累計入手回数・拾った島・拾った勝ち方）。 */
export function renderCodexModalHtml(profile: PlayerProfile): string {
  const discovered = countDiscoveredCodex(profile)
  const rows = CIV_ABILITIES.map((ab) => {
    const entry = profile.civilization.codex[ab.id]
    if (!entry.discovered) {
      return (
        `<div class="codex-item locked">` +
        `<div class="codex-head"><strong>❓ 未発見</strong><span class="note">入手 0回</span></div>` +
        `<p class="note" style="margin:4px 0 0;">1人プレイで勝利してドロップさせると解放されます。</p>` +
        `</div>`
      )
    }
    const islands = entry.foundIslands.length === 0 ? "—" : entry.foundIslands.map(islandTitleOf).join("・")
    const victories = entry.foundVictories.length === 0 ? "—" : entry.foundVictories.map((r) => VICTORY_REASON_SHORT[r]).join("・")
    return (
      `<div class="codex-item discovered">` +
      `<div class="codex-head"><strong>${escapeHtml(`${ab.emblem} ${ab.name}`)}</strong><span>入手 ${entry.obtainedCount}回</span></div>` +
      `<p style="margin:4px 0;">${escapeHtml(ab.shortEffect)} — ${escapeHtml(ab.description)}</p>` +
      `<p class="note" style="margin:0;">拾った島: ${escapeHtml(islands)} ／ 拾った勝ち方: ${escapeHtml(victories)}</p>` +
      `</div>`
    )
  }).join("")
  return (
    `<p class="note" style="margin:0 0 8px;">発見 ${discovered} / ${CIV_ABILITIES.length} ｜ 累計ドロップ ${profile.civilization.totalDrops}回（捨てた能力も図鑑に残ります）</p>` +
    `<div class="codex-list">${rows}</div>`
  )
}

// ---- Issue #17: 実績・リーダーボード（自分のローカル記録のみ） ----

const RESULT_KIND_LABEL: Readonly<Record<MatchRecord["result"], string>> = { win: "勝利", loss: "敗北", draw: "引き分け" }
const REASON_LABEL: Readonly<Record<string, string>> = {
  CapitalFall: "首都陥落",
  ScienceVictory: "科学勝利",
  EconomicVictory: "経済勝利",
  VpVictory: "VP判定",
  Draw: "引き分け",
  None: "—",
}
const OBJECTIVE_LABEL: Readonly<Record<string, string>> = { defeat: "撃破", reach: "到達", capture: "奪取", elite_few: "少数精鋭" }

function achievementTitleOf(id: AchievementId): string {
  return getAchievementDefinition(id)?.title ?? id
}

/** 結果モーダル内の「自己ベスト順位」「今回新しく解除した実績」。 */
export function renderResultRecordHtml(outcome: RecordMatchOutcome | null): string {
  if (outcome === null || !outcome.recorded) return ""
  const rankText = outcome.overallRank === null ? `圏外（上位${MAX_LEADERBOARD_ENTRIES}件まで）` : `全島 ${outcome.overallRank}位`
  const islandText = outcome.islandRank === null ? "圏外" : `${islandTitleOf(outcome.record.islandId)} ${outcome.islandRank}位`
  const best = outcome.isPersonalBest ? `<span class="record-badge">自己ベスト更新！</span>` : ""
  const unlocked =
    outcome.newlyUnlocked.length === 0
      ? `<p class="note" style="margin:6px 0 0;">今回新しく解除した実績はありません。</p>`
      : `<ul class="record-unlocked">${outcome.newlyUnlocked.map((id) => `<li>🏆 ${escapeHtml(achievementTitleOf(id))}<span class="note"> — ${escapeHtml(getAchievementDefinition(id)?.description ?? "")}</span></li>`).join("")}</ul>`
  return (
    `<div class="result-record-box"><h3>今回の記録</h3>` +
    `<p style="margin:0;"><strong>VP ${outcome.record.vp}</strong>（${escapeHtml(RESULT_KIND_LABEL[outcome.record.result])}）${best}</p>` +
    `<p class="note" style="margin:4px 0 0;">自己ベスト順位: ${escapeHtml(rankText)} ／ ${escapeHtml(islandText)}</p>` +
    `<h4 style="margin:8px 0 2px;">新しく解除した実績</h4>${unlocked}</div>`
  )
}

/** 実績・リーダーボードモーダルの本文。islandFilter が null なら全島。 */
export function renderRecordsModalHtml(profile: PlayerProfile, islandFilter: string | null): string {
  const records = profile.records
  const unlockedCount = ACHIEVEMENTS.filter((a) => isAchievementUnlocked(records, a.id)).length
  const rows = ACHIEVEMENTS.map((a) => {
    const count = getAchievementCount(records, a.id)
    const unlocked = count > 0
    const extra =
      a.group === "objective" ? ` ／ 最高VP ${records.objectiveStats[a.id.slice("objective_".length) as keyof typeof records.objectiveStats]?.bestVp ?? 0}` : ""
    return (
      `<div class="codex-item ${unlocked ? "discovered" : "locked"}" data-achievement="${escapeHtml(a.id)}">` +
      `<div class="codex-head"><strong>${unlocked ? "🏆" : "🔒"} ${escapeHtml(a.title)}</strong><span>${unlocked ? `解除済み ・ ${count}回${escapeHtml(extra)}` : "未解除"}</span></div>` +
      `<p class="note" style="margin:4px 0 0;">${escapeHtml(a.description)}</p>` +
      `</div>`
    )
  }).join("")
  const conquered = hasConqueredAllIslands(records) ? "　🎖 3群島制覇！" : ""
  const filters: readonly (readonly [string | null, string])[] = [
    [null, "全島"],
    ...[...ARCHIPELAGO_ISLAND_IDS, ...ARCHIVE_ISLAND_IDS].map((id) => [id, islandTitleOf(id)] as const),
  ]
  const filterHtml = filters
    .map(([id, label]) => `<button type="button" data-records-island="${escapeHtml(id ?? "")}" aria-pressed="${id === islandFilter}">${escapeHtml(label)}</button>`)
    .join("")
  const board = rankLeaderboard(records.matches, islandFilter === null ? {} : { islandId: islandFilter })
  const boardHtml =
    board.length === 0
      ? `<p class="note">まだ記録がありません。1人プレイで決着させるとここに並びます。</p>`
      : `<ol class="leaderboard-list">${board
          .map(({ rank, record }) => {
            const obj = record.objectiveId === null ? "" : ` ／ お題:${OBJECTIVE_LABEL[record.objectiveId] ?? record.objectiveId}`
            const when = record.playedAt === undefined ? "" : ` ／ ${record.playedAt}`
            return (
              `<li class="codex-item" data-record-id="${record.recordId}">` +
              `<div class="codex-head"><strong>${rank}位　VP ${record.vp}</strong><span>${escapeHtml(RESULT_KIND_LABEL[record.result])}（${escapeHtml(REASON_LABEL[record.victoryReason] ?? record.victoryReason)}）</span></div>` +
              `<p class="note" style="margin:4px 0 0;">${escapeHtml(islandTitleOf(record.islandId))} ／ ${escapeHtml(record.civName || record.civId)} ／ ${record.turns}ターン${escapeHtml(obj)}${escapeHtml(when)} ／ #${record.recordId}</p>` +
              `</li>`
            )
          })
          .join("")}</ol>`
  return (
    `<section aria-labelledby="records-ach-title"><h3 id="records-ach-title">実績（${unlockedCount} / ${ACHIEVEMENTS.length}）${escapeHtml(conquered)}</h3>` +
    `<p class="note" style="margin:0 0 6px;">高得点は総合VP ${HIGH_SCORE_VP} 以上。記録はこの端末にだけ保存され、1人プレイの決着で更新されます。</p>` +
    `<div class="codex-list">${rows}</div></section>` +
    `<section aria-labelledby="records-board-title" style="margin-top:14px;"><h3 id="records-board-title">リーダーボード（上位${MAX_LEADERBOARD_ENTRIES}件）</h3>` +
    `<div class="actions" role="group" aria-label="島で絞り込む">${filterHtml}</div>${boardHtml}</section>`
  )
}

export interface ToastTransitionSnapshot {
  readonly viewer: string | null
  readonly count: number
  readonly lastSignature: string
}

/**
 * 視点切替・画面切替・表示ログ変化に応じて1行トーストを更新・消去・維持する純粋判定（Sol #5）。
 * 視点変更や、ログ件数が同じで末尾文言だけが変わる場合は旧視点トーストを消去する。
 */
export function resolveToastTransition(
  prev: ToastTransitionSnapshot,
  next: { readonly viewer: string; readonly count: number; readonly lastSignature: string; readonly playing: boolean },
): "clear" | "show" | "keep" {
  if (prev.viewer !== null && prev.viewer !== next.viewer) return "clear"
  if (!next.playing || next.count === 0) return "clear"
  if (next.count < prev.count) return "clear"
  if (next.count === prev.count) return next.lastSignature !== prev.lastSignature ? "clear" : "keep"
  return "show"
}
