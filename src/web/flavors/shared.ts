// 島フレーバー間で共有する純粋ヘルパー（勝利エピローグの共通骨格・文明ラベルの安全な引き当て）。
import type { PlayerId, VictoryReason, Winner } from "../../core/types.ts"
import type { CivilizationLabel, VictoryEpilogueText } from "./types.ts"

export interface EpilogueScript {
  readonly drawTitle: string
  readonly drawSubtitle: string
  /** {A} {B} を文明名に置換する。 */
  readonly drawBody: string
  readonly capital: { readonly subtitle: string; readonly body: string }
  readonly science: { readonly subtitle: string; readonly body: string }
  readonly economic: { readonly subtitle: string; readonly body: string }
  readonly vp: { readonly subtitle: string; readonly body: string }
  /** 勝者の見出しの動詞句（{win} は勝者ラベル）。 */
  readonly headlines: {
    readonly capital: string
    readonly science: string
    readonly economic: string
    readonly vp: string
  }
}

const civTitle = (civs: Readonly<Record<string, CivilizationLabel>>, id: string): string => civs[id]?.title ?? id

const fill = (template: string, values: Readonly<Record<string, string>>): string =>
  template.replace(/\{(\w+)\}/g, (_m, key: string) => values[key] ?? "")

/** 島ごとの台本から formatVictoryEpilogue を作る。 */
export function createEpilogueFormatter(
  civilizations: Readonly<Record<string, CivilizationLabel>>,
  script: EpilogueScript,
): (winner: Winner, reason: VictoryReason, civs: Readonly<Record<PlayerId, string>>) => VictoryEpilogueText {
  return (winner, reason, civs) => {
    if (winner === "Draw" || reason === "Draw") {
      return {
        title: script.drawTitle,
        subtitle: script.drawSubtitle,
        body: fill(script.drawBody, { A: civTitle(civilizations, civs.A), B: civTitle(civilizations, civs.B) }),
      }
    }
    const winPlayer: PlayerId = winner === "WinnerA" ? "A" : "B"
    const losePlayer: PlayerId = winPlayer === "A" ? "B" : "A"
    const win = civTitle(civilizations, civs[winPlayer])
    const lose = civTitle(civilizations, civs[losePlayer])
    const values = { win, lose, winLabel: `勢力${winPlayer}「${win}」`, loseLabel: `勢力${losePlayer}「${lose}」` }
    const pick = (key: "capital" | "science" | "economic" | "vp"): VictoryEpilogueText => ({
      title: fill(script.headlines[key], values),
      subtitle: script[key].subtitle,
      body: fill(script[key].body, values),
    })
    switch (reason) {
      case "CapitalFall":
        return pick("capital")
      case "ScienceVictory":
        return pick("science")
      case "EconomicVictory":
        return pick("economic")
      case "VpVictory":
      case "None":
        return pick("vp")
    }
  }
}
