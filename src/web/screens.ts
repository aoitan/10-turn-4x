// M14-WP6: 2ステップ導入（Step 1 群島セレクト・Step 2 島セットアップ）の HTML を作る純粋関数。DOM・時刻・乱数に依存しない。
// 画面への差し込みとイベント配線は main.ts が行う。入力は島フレーバー定義（純粋データ）だけ。
import { renderIslandPreviewSvg, resolveAssetSlotHref } from "./asset-pack.ts"
import { ARCHIPELAGO_ISLAND_IDS, ARCHIVE_ISLAND_IDS, getIslandFlavor } from "./flavors/index.ts"
import type { FlavorIslandId, IslandFlavorDefinition } from "./flavors/index.ts"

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
  const body =
    `<span class="island-name">${badgeHtml} ${escapeHtml(f.title)}</span>` +
    `<span class="island-en">${escapeHtml(f.englishTitle)}</span>` +
    `<span class="island-tagline">${escapeHtml(f.tagline)}</span>` +
    `<span class="island-tags">${tags}</span>` +
    `<span class="island-diff">${escapeHtml(f.ruleSummary)}</span>` +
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

/** Step 2 の見出し（島名・英語副題・キャッチコピー・ルール差分）。 */
export function describeIslandSetupHead(islandId: FlavorIslandId): { readonly title: string; readonly sub: string } {
  const f = getIslandFlavor(islandId)
  return { title: `${f.badge} ${f.title}`, sub: `${f.englishTitle} ／ ${f.tagline} ／ ${f.ruleSummary}` }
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
