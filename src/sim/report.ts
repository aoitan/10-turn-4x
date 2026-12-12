// M7a-01・M7a-04: 掃引結果の Markdown レポート生成。
// ①冒頭前提・②全比較表の各行／見出し・③全抽出リプレイの 3 箇所すべてに、情報前提（infoRegime）と fogEnabled を明記する。
// 純粋な文字列整形だけ。IO・時刻・乱数に依存しない。
import { formatCommandShort } from "./actions.ts"
import type { BalanceSweepSuite } from "./sweep.ts"
import { BALANCE_SWEEP_VARIANTS, DEFAULT_SWEEP_SEARCH_SEED, SWEEP_GROUP_IDS } from "./sweep.ts"
import { CUSTOM_GROUP_ID, formatInfoRegimeJa } from "./types.ts"
import type { ExtractedReplay, InfoRegime, VariantSweepSummary } from "./types.ts"

const REGIME_ORDER: readonly InfoRegime[] = ["full_info_ignores_fog", "observation_only_fog_on", "observation_only_fog_off", "imperfect_info_fog_on"]
const REPLAY_EXCERPT = 12

const pct = (rate: number): string => `${(rate * 100).toFixed(0)}%`
const fix1 = (value: number): string => value.toFixed(1)
const fogText = (fogEnabled: boolean): string => `fogEnabled=${fogEnabled}`
const regimeCell = (regime: InfoRegime): string => `${formatInfoRegimeJa(regime)}（${regime}）`

function reasonsText(summary: VariantSweepSummary): string {
  const entries = Object.entries(summary.victoryReasons).sort((x, y) => (y[1] ?? 0) - (x[1] ?? 0) || (x[0] < y[0] ? -1 : 1))
  return entries.map(([reason, n]) => `${reason}:${n}`).join(" / ") || "-"
}

const TABLE_HEADER =
  "| 情報前提 (infoRegime) | 霧設定 (fogEnabled) | 条件 | 局数 | A勝率 | B勝率 | 分 | 勝利理由内訳 | 平均ターン(最短) | 平均VP A/B(差A−B) | 中世解禁率 | 戦闘/航海/内政解禁率 | 施設 | 徴兵 | 不発 | 追加研究 | 遺跡探索 |"
const TABLE_SEPARATOR = "| --- | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |"

function visualizeControlChars(text: string): string {
  let out = ""
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code >= 0x20 && code !== 0x7f) {
      out += text[i]!
      continue
    }
    switch (code) {
      case 0x08:
        out += "\\b"
        break
      case 0x09:
        out += "\\t"
        break
      case 0x0a:
        out += "\\n"
        break
      case 0x0b:
        out += "\\v"
        break
      case 0x0c:
        out += "\\f"
        break
      case 0x0d:
        out += "\\r"
        break
      default:
        out += `\\x${code.toString(16).padStart(2, "0")}`
    }
  }
  return out
}

function escapeMarkdownText(text: string): string {
  return visualizeControlChars(text).replace(/[\\<>`|~]/g, "\\$&")
}

function tableRow(s: VariantSweepSummary): string {
  const r = s.techUnlockRates
  return [
    regimeCell(s.infoRegime),
    fogText(s.fogEnabled),
    `${escapeMarkdownText(s.variant.id)}（${escapeMarkdownText(s.variant.label)}）`,
    String(s.games),
    `${pct(s.winRateA)}（${s.winsA}）`,
    `${pct(s.winRateB)}（${s.winsB}）`,
    `${s.draws}`,
    reasonsText(s),
    `${fix1(s.avgTurns)}（${s.minTurns}）`,
    `${fix1(s.avgVpA)} / ${fix1(s.avgVpB)}（${s.avgVpDiffA >= 0 ? "+" : ""}${fix1(s.avgVpDiffA)}）`,
    pct(r.Medieval),
    `${pct(r.Combat)} / ${pct(r.Navigation)} / ${pct(r.Domestic)}`,
    fix1(s.avgFacilitiesBuilt),
    fix1(s.avgRecruits),
    fix1(s.avgRecruitMisfires),
    fix1(s.avgResearches),
    fix1(s.avgRuinsExplored),
  ].reduce((line, cell) => `${line} ${cell} |`, "|")
}

function summariesOf(suite: BalanceSweepSuite, regime: InfoRegime, group: string): VariantSweepSummary[] {
  return suite.summaries.filter((s) => s.infoRegime === regime && (s.variant.id === "baseline" || s.variant.group === group))
}

/** 基準以外の条件（v.id !== "baseline"）が属するグループ（カスタム条件の group: "baseline" も含む）。既定の掃引グループを先に、--variants などのカスタムグループを出現順に続ける（全条件が表に出る）。 */
function activeGroups(suite: BalanceSweepSuite): string[] {
  const present = new Set(suite.variants.filter((v) => v.id !== "baseline").map((v) => v.group))
  const known = SWEEP_GROUP_IDS.filter((g) => present.has(g))
  const custom = [...present].filter((g) => !(SWEEP_GROUP_IDS as readonly string[]).includes(g))
  const groups = [...known, ...custom]
  return groups.length > 0 ? groups : ["baseline"]
}

function activeRegimes(suite: BalanceSweepSuite): InfoRegime[] {
  return REGIME_ORDER.filter((r) => suite.summaries.some((s) => s.infoRegime === r))
}

function regimeFog(suite: BalanceSweepSuite, regime: InfoRegime): string {
  const flags = [...new Set(suite.summaries.filter((s) => s.infoRegime === regime).map((s) => s.fogEnabled))]
  return flags.map(fogText).join(" / ")
}

function fogOffNote(suite: BalanceSweepSuite): string {
  const fogOffCount = suite.variants.filter((v) => !v.fogEnabled).length
  return fogOffCount === 0 ? "（今回の掃引条件はすべて fogEnabled=true なので該当しない）" : `（今回は fogEnabled=false の ${fogOffCount} 条件に適用）`
}

function introSection(suite: BalanceSweepSuite): string {
  const regimes = activeRegimes(suite)
  const lines: string[] = [
    "## 前提",
    "",
    "このレポートは `src/sim/` のオフライン探索シミュレータ（M7a）が実測した、ルール値掃引の比較である。`DEFAULT_RULE_CONFIG` は変更していない。",
    "",
    "### 探索エンジンと情報前提（InfoRegime）",
    "",
    "| 探索エンジン | 情報前提 (infoRegime) | 霧設定 (fogEnabled) | 局数/条件 |",
    "| --- | --- | --- | ---: |",
  ]
  for (const regime of regimes) {
    const engine =
      regime === "full_info_ignores_fog"
        ? "mcts-fullinfo（UCT-MCTS、A・B とも）"
        : regime === "imperfect_info_fog_on"
          ? "ismcts（SO-ISMCTS・観測のみ、A・B とも）"
          : "noisy-heuristic（観測射影の上位 5 手を Softmax サンプリング、A・B とも）"
    const games = regime === "full_info_ignores_fog" ? suite.mctsGames : regime === "imperfect_info_fog_on" ? (suite.ismctsGames ?? 0) : suite.noisyGames
    lines.push(`| ${engine} | ${regimeCell(regime)} | ${regimeFog(suite, regime)} | ${games} |`)
  }
  lines.push(
    "",
    `- ${formatInfoRegimeJa("full_info_ignores_fog")}: 霧設定（fogEnabled）に関わらず EngineState をそのまま探索する。相手の位置・経済も見えるため、霧の下では実際のプレイヤーが使えない情報を使う。`,
    `- ${formatInfoRegimeJa("observation_only_fog_on")}: fogEnabled=true のとき観測射影だけで判断する。`,
    `- ${formatInfoRegimeJa("observation_only_fog_off")}: fogEnabled=false の公開盤面で観測射影を使う${fogOffNote(suite)}。`,
    ...(regimes.includes("imperfect_info_fog_on")
      ? [`- ${formatInfoRegimeJa("imperfect_info_fog_on")}: fogEnabled=true のとき観測射影だけから未探索マス・非公開情報を仮想化（決定論化）して探索する。`]
      : []),
    "",
    "### 注意",
    "",
    `- 霧無視の MCTS（${formatInfoRegimeJa("full_info_ignores_fog")}）で見つかった勝ち筋が、霧あり観測探索（${formatInfoRegimeJa("observation_only_fog_on")}）でも再現するとは限らない。両者の差は「霧がなければ使える情報」の差を含むので、全情報側の結果をそのまま霧ありのバランス根拠にしない。`,
    "- 局数が少ないため、勝率差は統計的に有意とは言えない。傾向の確認と注目局の抽出に使う。",
    "- 各エンジンは A・B とも同じ方針（ミラー）で、A 勝率は先手有利とルール値の影響が混ざる。同一シード群を全条件で共有する。",
    "",
    "### 実行条件",
    "",
    `- 盤面: ${suite.boardId}${suite.boardId === "grid7x7_hex" ? "（49 マス・陸 38・資源 6・遺跡 3）" : ""}`,
    `- 条件グループ: ${escapeMarkdownText(suite.group)}（${suite.variants.map((v) => escapeMarkdownText(v.id)).join(", ")}）`,
    `- シード群: ${suite.baseSeed} から連番（mcts-fullinfo ${suite.mctsGames} 局・noisy-heuristic ${suite.noisyGames} 局${suite.ismctsGames !== undefined && suite.ismctsGames > 0 ? `・ismcts ${suite.ismctsGames} 局` : ""}）`,
    `- MCTS: 1 手あたり ${suite.iterations} イテレーション・ロールアウト最大 ${suite.rolloutSteps} 手`,
  )
  if (suite.elapsedMs !== undefined) lines.push(`- 所要時間: ${(suite.elapsedMs / 1000).toFixed(1)} 秒`)
  return lines.join("\n")
}

function tableSection(suite: BalanceSweepSuite, regime: InfoRegime, group: string): string {
  const rows = summariesOf(suite, regime, group)
  const baseNote = rows.some((r) => r.variant.id === "baseline") ? "先頭行が基準。" : "（この情報前提には baseline 行なし）。"
  return [
    `## 比較表: ${escapeMarkdownText(group)} — ${formatInfoRegimeJa(regime)}（${regimeFog(suite, regime)}）`,
    "",
    `情報前提 (infoRegime): ${regime} ／ 霧設定: ${regimeFog(suite, regime)}。${baseNote}`,
    "",
    TABLE_HEADER,
    TABLE_SEPARATOR,
    ...rows.map(tableRow),
  ].join("\n")
}

function deltaSection(suite: BalanceSweepSuite, regime: InfoRegime): string {
  const rows = suite.summaries.filter((s) => s.infoRegime === regime)
  const base = rows.find((s) => s.variant.id === "baseline")
  const lines = [
    `## 比較表（基準との差分）— ${formatInfoRegimeJa(regime)}（${regimeFog(suite, regime)}）`,
    "",
    `情報前提 (infoRegime): ${regime} ／ 霧設定: ${regimeFog(suite, regime)}。差は「条件 − 基準」。`,
    "",
    "| 情報前提 (infoRegime) | 霧設定 (fogEnabled) | 条件 | A勝率差(pt) | 引分率差(pt) | 平均ターン差 | 平均VP差(A−B)の差 | 不発差 |",
    "| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |",
  ]
  if (base !== undefined) {
    for (const s of rows.filter((r) => r.variant.id !== "baseline")) {
      const d = (x: number): string => `${x >= 0 ? "+" : ""}${x.toFixed(1)}`
      lines.push(
        `| ${regimeCell(regime)} | ${fogText(s.fogEnabled)} | ${escapeMarkdownText(s.variant.id)} | ${d((s.winRateA - base.winRateA) * 100)} | ${d((s.drawRate - base.drawRate) * 100)} | ${d(s.avgTurns - base.avgTurns)} | ${d(s.avgVpDiffA - base.avgVpDiffA)} | ${d(s.avgRecruitMisfires - base.avgRecruitMisfires)} |`,
      )
    }
  }
  return lines.join("\n")
}

function commandExcerpt(replay: ExtractedReplay): string {
  const head = replay.commands.slice(0, REPLAY_EXCERPT).map(formatCommandShort).join(" → ")
  return `${head}${replay.commands.length > REPLAY_EXCERPT ? " → …" : ""}`
}

const SAFE_SHELL_ARG = /^[A-Za-z0-9_.,/:=@+-]+$/

function hasControlChar(arg: string): boolean {
  for (let i = 0; i < arg.length; i++) {
    const code = arg.charCodeAt(i)
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

function escapeAnsiCChar(ch: string, code: number): string {
  switch (code) {
    case 0x5c:
      return "\\\\"
    case 0x27:
      return "\\'"
    case 0x08:
      return "\\b"
    case 0x09:
      return "\\t"
    case 0x0a:
      return "\\n"
    case 0x0b:
      return "\\v"
    case 0x0c:
      return "\\f"
    case 0x0d:
      return "\\r"
    default:
      return code < 0x20 || code === 0x7f ? `\\${code.toString(8).padStart(3, "0")}` : ch
  }
}

function quoteShellArg(arg: string): string {
  if (arg.length > 0 && SAFE_SHELL_ARG.test(arg)) return arg
  if (!hasControlChar(arg)) return `'${arg.replace(/'/g, "'\\''")}'`
  let body = ""
  for (let i = 0; i < arg.length; i++) {
    body += escapeAnsiCChar(arg[i]!, arg.charCodeAt(i))
  }
  return `$'${body}'`
}

function formatMarkdownCodeSpan(code: string): string {
  let maxTicks = 0
  for (const m of code.matchAll(/`+/g)) {
    if (m[0].length > maxTicks) maxTicks = m[0].length
  }
  const fence = "`".repeat(maxTicks + 1)
  const needsPad = /[^ ]/.test(code) && (maxTicks > 0 || (code.startsWith(" ") && code.endsWith(" ")))
  return needsPad ? `${fence} ${code} ${fence}` : `${fence}${code}${fence}`
}

function replayBlock(replay: ExtractedReplay, suite: BalanceSweepSuite): string {
  const full = replay.policyA === "mcts-fullinfo" || replay.policyB === "mcts-fullinfo" || replay.infoRegime === "full_info_ignores_fog"
  const imperfect = replay.policyA === "ismcts" || replay.policyB === "ismcts" || replay.infoRegime === "imperfect_info_fog_on"
  const gamesArgs = imperfect ? "--mcts-games 0 --noisy-games 0 --ismcts-games 1" : full ? "--mcts-games 1 --noisy-games 0" : "--mcts-games 0 --noisy-games 1"
  const profileArgs =
    replay.profileA === undefined && replay.profileB === undefined
      ? []
      : replay.profileA === replay.profileB
        ? [`--profile ${replay.profileA}`]
        : [...(replay.profileA !== undefined ? [`--profile-a ${replay.profileA}`] : []), ...(replay.profileB !== undefined ? [`--profile-b ${replay.profileB}`] : [])]
  // 出所は ID の一致だけで判定しない。--variants 経由のスイートなら、組み込みと同じ ID でもカスタム条件。
  const isCustomVariant =
    replay.variantId !== "baseline" &&
    (suite.group === CUSTOM_GROUP_ID || suite.variantsPath !== undefined || !BALANCE_SWEEP_VARIANTS.some((v) => v.id === replay.variantId))
  const variantsArg = suite.variantsPath !== undefined ? quoteShellArg(suite.variantsPath) : "<variants.json>"
  const repro = [
    "npm run sim:balance --",
    `--board ${quoteShellArg(replay.boardId)}`,
    // カスタム条件（--variants JSON）は、同じ JSON ファイルを渡して条件 ID で絞る。
    ...(isCustomVariant ? [`--variants ${variantsArg}`] : []),
    `--variant ${quoteShellArg(replay.variantId)}`,
    `--seed ${replay.seed}`,
    gamesArgs,
    ...profileArgs,
    ...(imperfect || replay.searchSeed !== undefined ? [`--search-seed ${replay.searchSeed ?? DEFAULT_SWEEP_SEARCH_SEED}`] : []),
    `--iterations ${suite.iterations}`,
    `--rollout-steps ${suite.rolloutSteps}`,
  ].join(" ")
  return [
    `### ${escapeMarkdownText(replay.variantId)} — ${replay.title}［${formatInfoRegimeJa(replay.infoRegime)}・${fogText(replay.fogEnabled)}］`,
    "",
    `- variantId: ${formatMarkdownCodeSpan(visualizeControlChars(replay.variantId))}`,
    `- configOverrides: ${formatMarkdownCodeSpan(JSON.stringify(replay.configOverrides))}`,
    `- fogEnabled: ${replay.fogEnabled}`,
    `- infoRegime: ${regimeCell(replay.infoRegime)}`,
    `- seed: ${replay.seed}（盤面 ${replay.boardId}）`,
    `- 結果: winner=${replay.winner} / victoryReason=${replay.victoryReason} / ${replay.turns} ターン / VP A ${replay.vpA} : B ${replay.vpB}`,
    `- コマンド列抜粋（先頭 ${Math.min(REPLAY_EXCERPT, replay.commands.length)} / 全 ${replay.commands.length} 件）: ${commandExcerpt(replay)}`,
    `- 再現コマンド: ${formatMarkdownCodeSpan(repro)}`,
  ].join("\n")
}

function replaySection(suite: BalanceSweepSuite): string {
  const lines = [
    "## 注目リプレイ",
    "",
    `各条件・各情報前提の最短勝利局・最大 VP 差局・少数勝利種別局。すべてに情報前提（${REGIME_ORDER.filter((r) => (r !== "observation_only_fog_off" && r !== "imperfect_info_fog_on") || suite.summaries.some((s) => s.infoRegime === r)).map(formatInfoRegimeJa).join(" / ")}）と fogEnabled を併記する。`,
  ]
  const blocks: string[] = []
  for (const regime of activeRegimes(suite)) {
    for (const s of suite.summaries.filter((x) => x.infoRegime === regime)) {
      for (const replay of s.replays) blocks.push(replayBlock(replay, suite))
    }
  }
  return [...lines, "", ...blocks.flatMap((b) => [b, ""])].join("\n").trimEnd()
}

/** 掃引結果の Markdown。同一入力に対して常に同一の文字列を返す。 */
export function formatBalanceSweepMarkdown(suite: BalanceSweepSuite): string {
  const parts: string[] = ["# M7a ルール値比較つきモンテカルロ探索 掃引レポート", "", introSection(suite)]
  for (const regime of activeRegimes(suite)) {
    for (const group of activeGroups(suite)) parts.push("", tableSection(suite, regime, group))
  }
  for (const regime of activeRegimes(suite)) {
    if (suite.summaries.some((s) => s.infoRegime === regime && s.variant.id !== "baseline")) parts.push("", deltaSection(suite, regime))
  }
  parts.push("", replaySection(suite), "")
  return parts.join("\n")
}
